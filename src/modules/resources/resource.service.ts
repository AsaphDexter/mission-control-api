import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  InvalidResourceInputError,
  ResourceCategoryUnavailableError,
  ResourceConflictError,
  ResourceNotFoundError,
  ResourceRevisionConflictError,
  ResourceRevisionNotFoundError,
} from "./resource.errors.js";

export interface CreateResourceInput {
  categoryId: string;
  title: string;
  summary: string;
  bodyMarkdown: string;
  externalUrl?: string | null;
}

export interface UpdateResourceRevisionInput {
  categoryId?: string;
  title?: string;
  summary?: string;
  bodyMarkdown?: string;
  externalUrl?: string | null;
}

export interface ReviewResourceRevisionInput {
  decision: "APPROVE" | "REQUEST_CHANGES";
  feedback?: string;
}

export interface CreateResourceContext {
  userId: string;
  actorRoleSnapshot: string | null;
  requestId: string;
}

export interface ResourceServiceDependencies {
  prisma: PrismaClient;
}

function normaliseRequiredText(value: string, field: string, maximumLength?: number): string {
  const normalised = value.trim();

  if (!normalised) {
    throw new InvalidResourceInputError(`${field} cannot be empty.`);
  }

  if (maximumLength !== undefined && normalised.length > maximumLength) {
    throw new InvalidResourceInputError(`${field} cannot exceed ${maximumLength} characters.`);
  }

  return normalised;
}

function normaliseMarkdownBody(bodyMarkdown: string): string {
  if (!bodyMarkdown.trim()) {
    throw new InvalidResourceInputError("Resource body cannot be empty.");
  }

  return bodyMarkdown;
}

function normaliseExternalUrl(externalUrl: string | null | undefined): string | null {
  if (externalUrl == null || externalUrl.trim() === "") {
    return null;
  }

  const normalised = externalUrl.trim();

  if (normalised.length > 2048) {
    throw new InvalidResourceInputError("External URL cannot exceed 2048 characters.");
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(normalised);
  } catch {
    throw new InvalidResourceInputError("External URL must be a valid absolute URL.");
  }

  if (
    !["http:", "https:"].includes(parsedUrl.protocol) ||
    parsedUrl.username.length > 0 ||
    parsedUrl.password.length > 0
  ) {
    throw new InvalidResourceInputError(
      "External URL must use HTTP or HTTPS and cannot contain embedded credentials.",
    );
  }

  return normalised;
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export async function createResource(
  input: CreateResourceInput,
  context: CreateResourceContext,
  dependencies: ResourceServiceDependencies,
) {
  const title = normaliseRequiredText(input.title, "Resource title", 200);
  const summary = normaliseRequiredText(input.summary, "Resource summary", 500);
  const bodyMarkdown = normaliseMarkdownBody(input.bodyMarkdown);
  const externalUrl = normaliseExternalUrl(input.externalUrl);

  return dependencies.prisma.$transaction(async (transaction) => {
    const category = await transaction.resourceCategory.findFirst({
      where: {
        id: input.categoryId,
        is_active: true,
      },
      select: {
        id: true,
        name: true,
        slug: true,
      },
    });

    if (!category) {
      throw new ResourceCategoryUnavailableError();
    }

    const resource = await transaction.resource.create({
      data: {
        created_by: context.userId,
      },
    });

    const revision = await transaction.resourceRevision.create({
      data: {
        resource_id: resource.id,
        revision_number: 1,
        category_id: category.id,
        title,
        summary,
        body_markdown: bodyMarkdown,
        external_url: externalUrl,
        status: "DRAFT",
        created_by: context.userId,
      },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "RESOURCE_CREATED",
        entity_type: "RESOURCE",
        entity_id: resource.id,
        request_id: context.requestId,
        after_data: {
          revisionId: revision.id,
          revisionNumber: revision.revision_number,
          title: revision.title,
          categoryId: category.id,
          status: revision.status,
        },
      },
    });

    return {
      resource,
      revision,
    };
  });
}

export async function updateResourceRevision(
  resourceId: string,
  revisionId: string,
  input: UpdateResourceRevisionInput,
  context: CreateResourceContext,
  dependencies: ResourceServiceDependencies,
) {
  const hasChanges = Object.values(input).some((value) => value !== undefined);

  if (!hasChanges) {
    throw new InvalidResourceInputError("At least one resource revision field must be provided.");
  }

  const title =
    input.title === undefined
      ? undefined
      : normaliseRequiredText(input.title, "Resource title", 200);

  const summary =
    input.summary === undefined
      ? undefined
      : normaliseRequiredText(input.summary, "Resource summary", 500);

  const bodyMarkdown =
    input.bodyMarkdown === undefined ? undefined : normaliseMarkdownBody(input.bodyMarkdown);

  const externalUrl =
    input.externalUrl === undefined ? undefined : normaliseExternalUrl(input.externalUrl);

  return dependencies.prisma.$transaction(async (transaction) => {
    const resource = await transaction.resource.findUnique({
      where: {
        id: resourceId,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    if (!resource || resource.created_by !== context.userId) {
      throw new ResourceRevisionNotFoundError();
    }

    if (resource.archived_at !== null) {
      throw new ResourceRevisionConflictError("An archived resource cannot be edited.");
    }

    const revision = await transaction.resourceRevision.findFirst({
      where: {
        id: revisionId,
        resource_id: resourceId,
      },
      select: {
        id: true,
        resource_id: true,
        revision_number: true,
        category_id: true,
        title: true,
        summary: true,
        body_markdown: true,
        external_url: true,
        status: true,
      },
    });

    if (!revision) {
      throw new ResourceRevisionNotFoundError();
    }

    if (!["DRAFT", "CHANGES_REQUESTED"].includes(revision.status)) {
      throw new ResourceRevisionConflictError(
        "Only draft or changes-requested revisions can be edited.",
      );
    }

    let categoryId: string | undefined;

    if (input.categoryId !== undefined) {
      const category = await transaction.resourceCategory.findFirst({
        where: {
          id: input.categoryId,
          is_active: true,
        },
        select: {
          id: true,
        },
      });

      if (!category) {
        throw new ResourceCategoryUnavailableError();
      }

      categoryId = category.id;
    }

    const newStatus = revision.status === "CHANGES_REQUESTED" ? "DRAFT" : revision.status;

    const data = {
      ...(categoryId !== undefined ? { category_id: categoryId } : {}),
      ...(title !== undefined ? { title } : {}),
      ...(summary !== undefined ? { summary } : {}),
      ...(bodyMarkdown !== undefined ? { body_markdown: bodyMarkdown } : {}),
      ...(externalUrl !== undefined ? { external_url: externalUrl } : {}),
      ...(newStatus !== revision.status
        ? {
            status: "DRAFT" as const,
            submitted_at: null,
          }
        : {}),
    };

    // Conditional update prevents overwriting a revision that changed
    // status or content after it was read.
    const updateResult = await transaction.resourceRevision.updateMany({
      where: {
        id: revision.id,
        resource_id: resourceId,
        revision_number: revision.revision_number,
        category_id: revision.category_id,
        title: revision.title,
        summary: revision.summary,
        body_markdown: revision.body_markdown,
        external_url: revision.external_url,
        status: revision.status,
      },
      data,
    });

    if (updateResult.count !== 1) {
      throw new ResourceRevisionConflictError(
        "The revision changed while the update was being processed. Reload it and try again.",
      );
    }

    const updatedRevision = await transaction.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    if (!updatedRevision) {
      throw new ResourceRevisionNotFoundError();
    }

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "RESOURCE_REVISION_UPDATED",
        entity_type: "RESOURCE_REVISION",
        entity_id: revision.id,
        request_id: context.requestId,
        before_data: {
          revisionNumber: revision.revision_number,
          categoryId: revision.category_id,
          title: revision.title,
          summary: revision.summary,
          bodyMarkdown: revision.body_markdown,
          externalUrl: revision.external_url,
          status: revision.status,
        },
        after_data: {
          revisionNumber: updatedRevision.revision_number,
          categoryId: updatedRevision.category_id,
          title: updatedRevision.title,
          summary: updatedRevision.summary,
          bodyMarkdown: updatedRevision.body_markdown,
          externalUrl: updatedRevision.external_url,
          status: updatedRevision.status,
        },
      },
    });

    return updatedRevision;
  });
}

export async function createResourceRevision(
  resourceId: string,
  context: CreateResourceContext,
  dependencies: ResourceServiceDependencies,
) {
  return dependencies.prisma.$transaction(async (transaction) => {
    const resource = await transaction.resource.findUnique({
      where: {
        id: resourceId,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    if (!resource || resource.created_by !== context.userId) {
      throw new ResourceRevisionNotFoundError();
    }

    if (resource.archived_at !== null) {
      throw new ResourceRevisionConflictError(
        "An archived resource cannot receive a new revision.",
      );
    }

    const workingRevision = await transaction.resourceRevision.findFirst({
      where: {
        resource_id: resourceId,
        status: {
          in: ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "APPROVED"],
        },
      },
      select: {
        id: true,
        status: true,
      },
    });

    if (workingRevision) {
      throw new ResourceRevisionConflictError(
        "This resource already has a working revision. Complete or resolve it before creating another.",
      );
    }

    const publishedRevision = await transaction.resourceRevision.findFirst({
      where: {
        resource_id: resourceId,
        status: "PUBLISHED",
      },
      orderBy: {
        revision_number: "desc",
      },
      select: {
        id: true,
        revision_number: true,
        category_id: true,
        title: true,
        summary: true,
        body_markdown: true,
        external_url: true,
      },
    });

    if (!publishedRevision) {
      throw new ResourceRevisionConflictError(
        "A published revision is required before creating a new revision.",
      );
    }

    const revisionNumbers = await transaction.resourceRevision.aggregate({
      where: {
        resource_id: resourceId,
      },
      _max: {
        revision_number: true,
      },
    });

    const nextRevisionNumber = (revisionNumbers._max.revision_number ?? 0) + 1;

    // Catch unique-constraint violations only from the revision insert.
    const revision = await (async () => {
      try {
        return await transaction.resourceRevision.create({
          data: {
            resource_id: resourceId,
            revision_number: nextRevisionNumber,
            category_id: publishedRevision.category_id,
            title: publishedRevision.title,
            summary: publishedRevision.summary,
            body_markdown: publishedRevision.body_markdown,
            external_url: publishedRevision.external_url,
            status: "DRAFT",
            created_by: context.userId,
          },
          include: {
            category: {
              select: {
                id: true,
                name: true,
                slug: true,
              },
            },
          },
        });
      } catch (error) {
        if (isUniqueConstraintViolation(error)) {
          throw new ResourceRevisionConflictError(
            "A revision already exists in this state. Reload the resource and try again.",
          );
        }

        throw error;
      }
    })();

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "RESOURCE_REVISION_CREATED",
        entity_type: "RESOURCE_REVISION",
        entity_id: revision.id,
        request_id: context.requestId,
        after_data: {
          resourceId,
          sourceRevisionId: publishedRevision.id,
          revisionId: revision.id,
          revisionNumber: revision.revision_number,
          categoryId: revision.category_id,
          title: revision.title,
          status: revision.status,
        },
      },
    });

    return revision;
  });
}

export async function submitResourceRevision(
  resourceId: string,
  revisionId: string,
  context: CreateResourceContext,
  dependencies: ResourceServiceDependencies,
) {
  return dependencies.prisma.$transaction(async (transaction) => {
    const resource = await transaction.resource.findUnique({
      where: {
        id: resourceId,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    if (!resource || resource.created_by !== context.userId) {
      throw new ResourceRevisionNotFoundError();
    }

    if (resource.archived_at !== null) {
      throw new ResourceRevisionConflictError(
        "An archived resource cannot be submitted for review.",
      );
    }

    const revision = await transaction.resourceRevision.findFirst({
      where: {
        id: revisionId,
        resource_id: resourceId,
      },
      select: {
        id: true,
        resource_id: true,
        revision_number: true,
        category_id: true,
        title: true,
        summary: true,
        body_markdown: true,
        external_url: true,
        status: true,
        submitted_at: true,
      },
    });

    if (!revision) {
      throw new ResourceRevisionNotFoundError();
    }

    if (revision.status !== "DRAFT" || revision.submitted_at !== null) {
      throw new ResourceRevisionConflictError(
        "Only unsubmitted draft revisions can be submitted for review.",
      );
    }

    const submittedAt = new Date();

    // Compare-and-swap prevents submission against a revision
    // whose content or lifecycle state changed after it was read.
    const updateResult = await transaction.resourceRevision.updateMany({
      where: {
        id: revision.id,
        resource_id: resourceId,
        revision_number: revision.revision_number,
        category_id: revision.category_id,
        title: revision.title,
        summary: revision.summary,
        body_markdown: revision.body_markdown,
        external_url: revision.external_url,
        status: "DRAFT",
        submitted_at: null,
      },
      data: {
        status: "PENDING_REVIEW",
        submitted_at: submittedAt,
      },
    });

    if (updateResult.count !== 1) {
      throw new ResourceRevisionConflictError(
        "The revision changed before it could be submitted. Reload it and try again.",
      );
    }

    const submittedRevision = await transaction.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    if (!submittedRevision) {
      throw new ResourceRevisionNotFoundError();
    }

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "RESOURCE_REVISION_SUBMITTED",
        entity_type: "RESOURCE_REVISION",
        entity_id: revision.id,
        request_id: context.requestId,
        before_data: {
          revisionNumber: revision.revision_number,
          categoryId: revision.category_id,
          title: revision.title,
          summary: revision.summary,
          bodyMarkdown: revision.body_markdown,
          externalUrl: revision.external_url,
          status: revision.status,
          submittedAt: null,
        },
        after_data: {
          revisionNumber: submittedRevision.revision_number,
          categoryId: submittedRevision.category_id,
          title: submittedRevision.title,
          summary: submittedRevision.summary,
          bodyMarkdown: submittedRevision.body_markdown,
          externalUrl: submittedRevision.external_url,
          status: submittedRevision.status,
          submittedAt: submittedRevision.submitted_at?.toISOString() ?? null,
        },
      },
    });

    return submittedRevision;
  });
}

export async function reviewResourceRevision(
  resourceId: string,
  revisionId: string,
  input: ReviewResourceRevisionInput,
  context: CreateResourceContext,
  dependencies: ResourceServiceDependencies,
) {
  const feedback = input.feedback?.trim() || null;

  if (input.decision === "REQUEST_CHANGES" && feedback === null) {
    throw new InvalidResourceInputError(
      "Feedback is required when requesting changes to a resource revision.",
    );
  }

  return dependencies.prisma.$transaction(async (transaction) => {
    const revision = await transaction.resourceRevision.findFirst({
      where: {
        id: revisionId,
        resource_id: resourceId,
      },
      select: {
        id: true,
        resource_id: true,
        revision_number: true,
        category_id: true,
        title: true,
        summary: true,
        body_markdown: true,
        external_url: true,
        created_by: true,
        status: true,
        submitted_at: true,
        resource: {
          select: {
            created_by: true,
            archived_at: true,
          },
        },
      },
    });

    if (!revision) {
      throw new ResourceRevisionNotFoundError();
    }

    if (revision.resource.archived_at !== null) {
      throw new ResourceRevisionConflictError("An archived resource cannot be reviewed.");
    }

    if (revision.created_by === context.userId || revision.resource.created_by === context.userId) {
      throw new ResourceRevisionConflictError(
        "A reviewer cannot review their own resource submission.",
      );
    }

    if (revision.status !== "PENDING_REVIEW") {
      throw new ResourceRevisionConflictError(
        "Only revisions pending review can receive a review decision.",
      );
    }

    const newStatus = input.decision === "APPROVE" ? "APPROVED" : "CHANGES_REQUESTED";

    // Compare-and-swap prevents multiple reviewers from deciding
    // the same revision using an outdated database snapshot.
    const updateResult = await transaction.resourceRevision.updateMany({
      where: {
        id: revision.id,
        resource_id: resourceId,
        revision_number: revision.revision_number,
        category_id: revision.category_id,
        title: revision.title,
        summary: revision.summary,
        body_markdown: revision.body_markdown,
        external_url: revision.external_url,
        status: "PENDING_REVIEW",
        submitted_at: revision.submitted_at,
      },
      data: {
        status: newStatus,
      },
    });

    if (updateResult.count !== 1) {
      throw new ResourceRevisionConflictError(
        "The revision changed before the review decision was saved. Reload it and try again.",
      );
    }

    const reviewedRevision = await transaction.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    if (!reviewedRevision) {
      throw new ResourceRevisionNotFoundError();
    }

    const review = await transaction.resourceReview.create({
      data: {
        resource_revision_id: revision.id,
        reviewer_id: context.userId,
        decision: input.decision,
        feedback,
      },
    });

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "RESOURCE_REVISION_REVIEWED",
        entity_type: "RESOURCE_REVISION",
        entity_id: revision.id,
        request_id: context.requestId,
        before_data: {
          revisionNumber: revision.revision_number,
          status: revision.status,
          submittedAt: revision.submitted_at?.toISOString() ?? null,
        },
        after_data: {
          revisionNumber: reviewedRevision.revision_number,
          status: reviewedRevision.status,
          decision: input.decision,
          feedback,
          reviewId: review.id,
        },
      },
    });

    return {
      revision: reviewedRevision,
      review,
    };
  });
}

export async function publishResourceRevision(
  resourceId: string,
  revisionId: string,
  context: CreateResourceContext,
  dependencies: ResourceServiceDependencies,
) {
  return dependencies.prisma.$transaction(async (transaction) => {
    const resource = await transaction.resource.findUnique({
      where: {
        id: resourceId,
      },
      select: {
        id: true,
        archived_at: true,
      },
    });

    if (!resource) {
      throw new ResourceRevisionNotFoundError();
    }

    if (resource.archived_at !== null) {
      throw new ResourceRevisionConflictError("An archived resource cannot be published.");
    }

    const revision = await transaction.resourceRevision.findFirst({
      where: {
        id: revisionId,
        resource_id: resourceId,
      },
      select: {
        id: true,
        resource_id: true,
        revision_number: true,
        category_id: true,
        title: true,
        summary: true,
        body_markdown: true,
        external_url: true,
        status: true,
        submitted_at: true,
        published_at: true,
      },
    });

    if (!revision) {
      throw new ResourceRevisionNotFoundError();
    }

    if (revision.status !== "APPROVED" || revision.published_at !== null) {
      throw new ResourceRevisionConflictError(
        "Only approved, unpublished revisions can be published.",
      );
    }

    const previousPublishedRevision = await transaction.resourceRevision.findFirst({
      where: {
        resource_id: resourceId,
        status: "PUBLISHED",
      },
      select: {
        id: true,
        revision_number: true,
        published_at: true,
      },
    });

    // Retire the existing publication before publishing its replacement.
    // Its original published_at timestamp is deliberately preserved.
    if (previousPublishedRevision) {
      const supersedeResult = await transaction.resourceRevision.updateMany({
        where: {
          id: previousPublishedRevision.id,
          resource_id: resourceId,
          status: "PUBLISHED",
          published_at: previousPublishedRevision.published_at,
        },
        data: {
          status: "SUPERSEDED",
        },
      });

      if (supersedeResult.count !== 1) {
        throw new ResourceRevisionConflictError(
          "The currently published revision changed during publication. Reload the resource and try again.",
        );
      }
    }

    const publishedAt = new Date();

    // Compare-and-swap prevents concurrent publication of the same revision.
    const publishResult = await transaction.resourceRevision.updateMany({
      where: {
        id: revision.id,
        resource_id: resourceId,
        revision_number: revision.revision_number,
        category_id: revision.category_id,
        title: revision.title,
        summary: revision.summary,
        body_markdown: revision.body_markdown,
        external_url: revision.external_url,
        status: "APPROVED",
        submitted_at: revision.submitted_at,
        published_at: null,
      },
      data: {
        status: "PUBLISHED",
        published_at: publishedAt,
      },
    });

    if (publishResult.count !== 1) {
      throw new ResourceRevisionConflictError(
        "The approved revision changed before it could be published. Reload the resource and try again.",
      );
    }

    const publishedRevision = await transaction.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    if (!publishedRevision) {
      throw new ResourceRevisionNotFoundError();
    }

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "RESOURCE_REVISION_PUBLISHED",
        entity_type: "RESOURCE_REVISION",
        entity_id: revision.id,
        request_id: context.requestId,
        before_data: {
          revisionNumber: revision.revision_number,
          status: revision.status,
          submittedAt: revision.submitted_at?.toISOString() ?? null,
          publishedAt: null,
          previousPublishedRevisionId: previousPublishedRevision?.id ?? null,
        },
        after_data: {
          revisionNumber: publishedRevision.revision_number,
          status: publishedRevision.status,
          publishedAt: publishedRevision.published_at?.toISOString() ?? null,
          supersededRevisionId: previousPublishedRevision?.id ?? null,
        },
      },
    });

    return {
      revision: publishedRevision,
      supersededRevision: previousPublishedRevision
        ? {
            ...previousPublishedRevision,
            status: "SUPERSEDED" as const,
          }
        : null,
    };
  });
}

const RESTORABLE_RESOURCE_REVISION_STATUSES = [
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
  "PUBLISHED",
  "REJECTED",
  "SUPERSEDED",
  "APPROVED",
] as const;

type RestorableResourceRevisionStatus = (typeof RESTORABLE_RESOURCE_REVISION_STATUSES)[number];

interface ResourceRevisionStatusSnapshot {
  revisionId: string;
  status: RestorableResourceRevisionStatus;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRevisionStatusSnapshot(beforeData: unknown): ResourceRevisionStatusSnapshot[] | null {
  if (!isRecord(beforeData) || beforeData.archivedAt !== null) {
    return null;
  }

  const rawStates = beforeData.revisionStates;

  if (!Array.isArray(rawStates)) {
    return null;
  }

  const revisionIds = new Set<string>();
  const snapshot: ResourceRevisionStatusSnapshot[] = [];

  for (const rawState of rawStates) {
    if (!isRecord(rawState)) {
      return null;
    }

    const { revisionId, status } = rawState;

    if (
      typeof revisionId !== "string" ||
      revisionId.length === 0 ||
      typeof status !== "string" ||
      !RESTORABLE_RESOURCE_REVISION_STATUSES.some((allowedStatus) => allowedStatus === status) ||
      revisionIds.has(revisionId)
    ) {
      return null;
    }

    revisionIds.add(revisionId);

    snapshot.push({
      revisionId,
      status: status as RestorableResourceRevisionStatus,
    });
  }

  return snapshot;
}

export async function archiveResource(
  resourceId: string,
  context: CreateResourceContext,
  dependencies: ResourceServiceDependencies,
) {
  return dependencies.prisma.$transaction(async (transaction) => {
    const resource = await transaction.resource.findUnique({
      where: {
        id: resourceId,
      },
      select: {
        id: true,
        archived_at: true,
      },
    });

    if (!resource) {
      throw new ResourceNotFoundError();
    }

    if (resource.archived_at !== null) {
      throw new ResourceConflictError("This resource has already been archived.");
    }

    // Capture every revision's status before changing it.
    // Revisions already archived are deliberately excluded.
    const revisionsToArchive = await transaction.resourceRevision.findMany({
      where: {
        resource_id: resourceId,
        status: {
          not: "ARCHIVED",
        },
      },
      orderBy: {
        revision_number: "asc",
      },
      select: {
        id: true,
        status: true,
      },
    });

    const archivedAt = new Date();

    // Compare-and-swap ensures only one concurrent archive operation wins.
    const archiveResult = await transaction.resource.updateMany({
      where: {
        id: resourceId,
        archived_at: null,
      },
      data: {
        archived_at: archivedAt,
      },
    });

    if (archiveResult.count !== 1) {
      throw new ResourceConflictError(
        "The resource changed before it could be archived. Reload it and try again.",
      );
    }

    // Change each revision conditionally, using the exact status captured above.
    // If a revision changed after the snapshot was read, abort the whole transaction.
    for (const revision of revisionsToArchive) {
      const revisionArchiveResult = await transaction.resourceRevision.updateMany({
        where: {
          id: revision.id,
          resource_id: resourceId,
          status: revision.status,
        },
        data: {
          status: "ARCHIVED",
        },
      });

      if (revisionArchiveResult.count !== 1) {
        throw new ResourceConflictError(
          "A resource revision changed during archiving. Reload the resource and try again.",
        );
      }
    }

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "RESOURCE_ARCHIVED",
        entity_type: "RESOURCE",
        entity_id: resourceId,
        request_id: context.requestId,
        before_data: {
          archivedAt: null,
          revisionStates: revisionsToArchive.map((revision) => ({
            revisionId: revision.id,
            status: revision.status,
          })),
        },
        after_data: {
          archivedAt: archivedAt.toISOString(),
          archivedRevisionCount: revisionsToArchive.length,
        },
      },
    });

    return {
      resource: {
        id: resource.id,
        archived_at: archivedAt,
      },
      archivedRevisionCount: revisionsToArchive.length,
    };
  });
}

export async function restoreResource(
  resourceId: string,
  context: CreateResourceContext,
  dependencies: ResourceServiceDependencies,
) {
  return dependencies.prisma.$transaction(async (transaction) => {
    const resource = await transaction.resource.findUnique({
      where: {
        id: resourceId,
      },
      select: {
        id: true,
        archived_at: true,
      },
    });

    if (!resource) {
      throw new ResourceNotFoundError();
    }

    if (resource.archived_at === null) {
      throw new ResourceConflictError("This resource is not archived.");
    }

    const archiveEvent = await transaction.auditLog.findFirst({
      where: {
        entity_type: "RESOURCE",
        entity_id: resourceId,
        action: "RESOURCE_ARCHIVED",
      },
      orderBy: [
        {
          created_at: "desc",
        },
        {
          id: "desc",
        },
      ],
      select: {
        before_data: true,
        after_data: true,
      },
    });

    if (!archiveEvent || !isRecord(archiveEvent.after_data)) {
      throw new ResourceConflictError(
        "The resource does not have a valid archive snapshot and cannot be safely restored.",
      );
    }

    const revisionStates = parseRevisionStatusSnapshot(archiveEvent.before_data);
    const archivedAtSnapshot = archiveEvent.after_data.archivedAt;
    const archivedRevisionCount = archiveEvent.after_data.archivedRevisionCount;

    if (
      revisionStates === null ||
      archivedAtSnapshot !== resource.archived_at.toISOString() ||
      archivedRevisionCount !== revisionStates.length
    ) {
      throw new ResourceConflictError(
        "The resource archive snapshot is missing, incomplete or does not match its current archived state.",
      );
    }

    const currentRevisions = await transaction.resourceRevision.findMany({
      where: {
        resource_id: resourceId,
      },
      select: {
        id: true,
        status: true,
      },
    });

    const currentRevisionStatuses = new Map(
      currentRevisions.map((revision) => [revision.id, revision.status]),
    );

    const snapshotRevisionIds = new Set(revisionStates.map((revision) => revision.revisionId));

    for (const revision of revisionStates) {
      if (currentRevisionStatuses.get(revision.revisionId) !== "ARCHIVED") {
        throw new ResourceConflictError(
          "A revision has changed since the resource was archived. Restoration has been cancelled.",
        );
      }
    }

    const hasUnexpectedActiveRevision = currentRevisions.some(
      (revision) => !snapshotRevisionIds.has(revision.id) && revision.status !== "ARCHIVED",
    );

    if (hasUnexpectedActiveRevision) {
      throw new ResourceConflictError(
        "The resource contains an unexpected active revision. Restoration has been cancelled.",
      );
    }

    const restoredAt = new Date();

    const restoreResult = await transaction.resource.updateMany({
      where: {
        id: resourceId,
        archived_at: resource.archived_at,
      },
      data: {
        archived_at: null,
      },
    });

    if (restoreResult.count !== 1) {
      throw new ResourceConflictError(
        "The resource changed before it could be restored. Reload it and try again.",
      );
    }

    for (const revision of revisionStates) {
      const revisionRestoreResult = await transaction.resourceRevision.updateMany({
        where: {
          id: revision.revisionId,
          resource_id: resourceId,
          status: "ARCHIVED",
        },
        data: {
          status: revision.status,
        },
      });

      if (revisionRestoreResult.count !== 1) {
        throw new ResourceConflictError(
          "A resource revision changed during restoration. Reload the resource and try again.",
        );
      }
    }

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "RESOURCE_RESTORED",
        entity_type: "RESOURCE",
        entity_id: resourceId,
        request_id: context.requestId,
        before_data: {
          archivedAt: resource.archived_at.toISOString(),
          revisionStates: revisionStates.map((revision) => ({
            revisionId: revision.revisionId,
            status: revision.status,
          })),
        },
        after_data: {
          archivedAt: null,
          restoredAt: restoredAt.toISOString(),
          restoredRevisionCount: revisionStates.length,
        },
      },
    });

    return {
      resource: {
        id: resource.id,
        restored_at: restoredAt,
      },
      restoredRevisionCount: revisionStates.length,
    };
  });
}

export interface ResourcePaginationInput {
  limit: number;
  offset: number;
}

export interface ResourceReadContext {
  userId: string;
  canReadOwn: boolean;
  canReadAll: boolean;
}

const RESOURCE_SUMMARY_REVISION_SELECT = {
  id: true,
  revision_number: true,
  title: true,
  summary: true,
  status: true,
  published_at: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
} as const;

const RESOURCE_SUMMARY_SELECT = {
  id: true,
  created_at: true,
  updated_at: true,
  archived_at: true,
  revisions: {
    take: 1,
    orderBy: {
      revision_number: "desc",
    },
    select: RESOURCE_SUMMARY_REVISION_SELECT,
  },
} as const;

const PUBLISHED_RESOURCE_SUMMARY_SELECT = {
  ...RESOURCE_SUMMARY_SELECT,
  revisions: {
    where: {
      status: "PUBLISHED",
    },
    ...RESOURCE_SUMMARY_SELECT.revisions,
  },
} as const;

const RESOURCE_DETAIL_REVISION_SELECT = {
  id: true,
  revision_number: true,
  category_id: true,
  title: true,
  summary: true,
  body_markdown: true,
  external_url: true,
  status: true,
  submitted_at: true,
  published_at: true,
  created_at: true,
  updated_at: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
} as const;

export async function listPublishedResources(
  input: ResourcePaginationInput,
  dependencies: ResourceServiceDependencies,
) {
  const where = {
    archived_at: null,
    revisions: {
      some: {
        status: "PUBLISHED" as const,
      },
    },
  };

  const [total, resources] = await Promise.all([
    dependencies.prisma.resource.count({
      where,
    }),
    dependencies.prisma.resource.findMany({
      where,
      orderBy: [
        {
          created_at: "desc",
        },
        {
          id: "desc",
        },
      ],
      skip: input.offset,
      take: input.limit,
      select: PUBLISHED_RESOURCE_SUMMARY_SELECT,
    }),
  ]);

  return {
    resources,
    total,
  };
}

export async function listOwnResources(
  userId: string,
  input: ResourcePaginationInput,
  dependencies: ResourceServiceDependencies,
) {
  const where = {
    created_by: userId,
  };

  const [total, resources] = await Promise.all([
    dependencies.prisma.resource.count({
      where,
    }),
    dependencies.prisma.resource.findMany({
      where,
      orderBy: [
        {
          created_at: "desc",
        },
        {
          id: "desc",
        },
      ],
      skip: input.offset,
      take: input.limit,
      select: RESOURCE_SUMMARY_SELECT,
    }),
  ]);

  return {
    resources,
    total,
  };
}

export async function listAllResources(
  input: ResourcePaginationInput,
  dependencies: ResourceServiceDependencies,
) {
  const [total, resources] = await Promise.all([
    dependencies.prisma.resource.count(),
    dependencies.prisma.resource.findMany({
      orderBy: [
        {
          created_at: "desc",
        },
        {
          id: "desc",
        },
      ],
      skip: input.offset,
      take: input.limit,
      select: RESOURCE_SUMMARY_SELECT,
    }),
  ]);

  return {
    resources,
    total,
  };
}

export async function listResourceReviewQueue(
  input: ResourcePaginationInput,
  dependencies: ResourceServiceDependencies,
) {
  const where = {
    status: "PENDING_REVIEW" as const,
    resource: {
      is: {
        archived_at: null,
      },
    },
  };

  const [total, revisions] = await Promise.all([
    dependencies.prisma.resourceRevision.count({
      where,
    }),
    dependencies.prisma.resourceRevision.findMany({
      where,
      orderBy: [
        {
          submitted_at: {
            sort: "asc",
            nulls: "last",
          },
        },
        {
          id: "asc",
        },
      ],
      skip: input.offset,
      take: input.limit,
      select: {
        id: true,
        resource_id: true,
        revision_number: true,
        title: true,
        summary: true,
        body_markdown: true,
        external_url: true,
        status: true,
        submitted_at: true,
        created_at: true,
        updated_at: true,
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
        author: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            display_name: true,
          },
        },
      },
    }),
  ]);

  return {
    revisions,
    total,
  };
}

export async function getResourceById(
  resourceId: string,
  context: ResourceReadContext,
  dependencies: ResourceServiceDependencies,
) {
  const resource = await dependencies.prisma.resource.findUnique({
    where: {
      id: resourceId,
    },
    select: {
      id: true,
      created_by: true,
      created_at: true,
      updated_at: true,
      archived_at: true,
      revisions: {
        orderBy: {
          revision_number: "desc",
        },
        select: RESOURCE_DETAIL_REVISION_SELECT,
      },
    },
  });

  if (!resource) {
    throw new ResourceNotFoundError();
  }

  const canReadUnpublished =
    context.canReadAll || (context.canReadOwn && context.userId === resource.created_by);

  if (resource.archived_at !== null && !canReadUnpublished) {
    throw new ResourceNotFoundError();
  }

  const visibleRevisions = canReadUnpublished
    ? resource.revisions
    : resource.revisions.filter((revision) => revision.status === "PUBLISHED");

  if (visibleRevisions.length === 0) {
    throw new ResourceNotFoundError();
  }

  return {
    ...resource,
    revisions: visibleRevisions,
  };
}
