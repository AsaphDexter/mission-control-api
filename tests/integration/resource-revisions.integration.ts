import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getPrismaClient } from "../../src/lib/prisma.js";
import {
  archiveResource,
  createResourceRevision,
  listResourceReviewQueue,
  publishResourceRevision,
  restoreResource,
  reviewResourceRevision,
  submitResourceRevision,
  updateResourceRevision,
} from "../../src/modules/resources/resource.service.js";
import {
  ResourceConflictError,
  ResourceRevisionConflictError,
} from "../../src/modules/resources/resource.errors.js";

// These tests must only run against the disposable local integration database.
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required for PostgreSQL integration tests.");
}

const parsedDatabaseUrl = new URL(databaseUrl);

if (
  !["localhost", "127.0.0.1"].includes(parsedDatabaseUrl.hostname) ||
  parsedDatabaseUrl.pathname !== "/mission_control_test"
) {
  throw new Error(
    "Integration tests may only run against the disposable local mission_control_test database.",
  );
}

const prisma = getPrismaClient();

const TEST_EMAIL = "resource-revisions-integration@mission-control.test";

let userId: string;
let otherOwnerId: string;
let reviewerId: string;
let categoryId: string;

beforeAll(async () => {
  const user = await prisma.user.upsert({
    where: {
      email: TEST_EMAIL,
    },
    update: {
      status: "ACTIVE",
      email_verified_at: new Date(),
    },
    create: {
      email: TEST_EMAIL,
      password_hash: "integration-test-only-password-hash",
      first_name: "Resource",
      last_name: "Revision Integration",
      status: "ACTIVE",
      email_verified_at: new Date(),
    },
    select: {
      id: true,
    },
  });

  userId = user.id;

  const otherOwner = await prisma.user.upsert({
    where: {
      email: "resource-review-queue-other-owner@mission-control.test",
    },
    update: {
      status: "ACTIVE",
      email_verified_at: new Date(),
    },
    create: {
      email: "resource-review-queue-other-owner@mission-control.test",
      password_hash: "integration-test-only-password-hash",
      first_name: "Other",
      last_name: "Resource Owner",
      status: "ACTIVE",
      email_verified_at: new Date(),
    },
    select: {
      id: true,
    },
  });

  otherOwnerId = otherOwner.id;

  const reviewer = await prisma.user.upsert({
    where: {
      email: "resource-reviewer-integration@mission-control.test",
    },
    update: {
      status: "ACTIVE",
      email_verified_at: new Date(),
    },
    create: {
      email: "resource-reviewer-integration@mission-control.test",
      password_hash: "integration-test-only-password-hash",
      first_name: "Resource",
      last_name: "Reviewer",
      status: "ACTIVE",
      email_verified_at: new Date(),
    },
    select: {
      id: true,
    },
  });

  reviewerId = reviewer.id;

  const category = await prisma.resourceCategory.create({
    data: {
      name: "Revision Integration",
      slug: `revision-integration-${randomUUID()}`,
    },
    select: {
      id: true,
    },
  });

  categoryId = category.id;
});

afterAll(async () => {
  // Published revisions and audit records are protected by append-only
  // and immutability triggers. Fixtures intentionally remain in the
  // disposable integration database.
  await prisma.$disconnect();
});

function createContext(
  requestId: string,
  actorRoleSnapshot = "CONTRIBUTOR",
  actingUserId = userId,
) {
  return {
    userId: actingUserId,
    actorRoleSnapshot,
    requestId,
  };
}

async function createPublishedResourceFixture() {
  const resource = await prisma.resource.create({
    data: {
      created_by: userId,
    },
    select: {
      id: true,
    },
  });

  const publishedRevision = await prisma.resourceRevision.create({
    data: {
      resource_id: resource.id,
      revision_number: 1,
      category_id: categoryId,
      title: "Published Integration Resource",
      summary: "Original published resource summary.",
      body_markdown: "# Published Resource\n\nOriginal content.",
      external_url: "https://example.com/published-resource",
      status: "PUBLISHED",
      created_by: userId,
      published_at: new Date(),
    },
  });

  return {
    resource,
    publishedRevision,
  };
}

async function createDraftRevision(resourceId: string, revisionNumber = 2) {
  return prisma.resourceRevision.create({
    data: {
      resource_id: resourceId,
      revision_number: revisionNumber,
      category_id: categoryId,
      title: "Draft Integration Resource",
      summary: "Draft resource summary.",
      body_markdown: "# Draft Resource\n\nDraft content.",
      external_url: null,
      status: "DRAFT",
      created_by: userId,
    },
  });
}

async function createPendingReviewFixture(
  ownerId: string,
  title: string,
  submittedAt: Date,
  archived = false,
) {
  const resource = await prisma.resource.create({
    data: {
      created_by: ownerId,
      archived_at: archived ? submittedAt : null,
    },
    select: {
      id: true,
    },
  });

  const revision = await prisma.resourceRevision.create({
    data: {
      resource_id: resource.id,
      revision_number: 1,
      category_id: categoryId,
      title,
      summary: `${title} summary.`,
      body_markdown: `# ${title}\n\nIntegration queue content.`,
      external_url: null,
      status: "PENDING_REVIEW",
      created_by: ownerId,
      submitted_at: submittedAt,
    },
  });

  return {
    resource,
    revision,
  };
}

async function createApprovedRevisionFixture(withExistingPublished = false) {
  const resource = await prisma.resource.create({
    data: {
      created_by: userId,
    },
    select: {
      id: true,
    },
  });

  const previousPublishedRevision = withExistingPublished
    ? await prisma.resourceRevision.create({
        data: {
          resource_id: resource.id,
          revision_number: 1,
          category_id: categoryId,
          title: "Previous Published Integration Resource",
          summary: "Previous published resource summary.",
          body_markdown: "# Previous Published Resource\n\nOriginal content.",
          external_url: null,
          status: "PUBLISHED",
          created_by: userId,
          published_at: new Date(),
        },
      })
    : null;

  const revision = await prisma.resourceRevision.create({
    data: {
      resource_id: resource.id,
      revision_number: previousPublishedRevision ? 2 : 1,
      category_id: categoryId,
      title: "Approved Integration Resource",
      summary: "Approved resource summary.",
      body_markdown: "# Approved Resource\n\nApproved content.",
      external_url: null,
      status: "APPROVED",
      created_by: userId,
      submitted_at: new Date(),
    },
  });

  return {
    resource,
    revision,
    previousPublishedRevision,
  };
}

describe("PostgreSQL resource revision management", () => {
  it("commits a revision edit and its audit event together", async () => {
    const { resource } = await createPublishedResourceFixture();
    const draft = await createDraftRevision(resource.id);
    const requestId = `revision-edit-${randomUUID()}`;

    const result = await updateResourceRevision(
      resource.id,
      draft.id,
      {
        title: "Updated Draft Integration Resource",
        summary: "Updated draft summary.",
      },
      createContext(requestId),
      {
        prisma,
      },
    );

    expect(result.title).toBe("Updated Draft Integration Resource");
    expect(result.summary).toBe("Updated draft summary.");
    expect(result.status).toBe("DRAFT");

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: draft.id,
      },
    });

    expect(persistedRevision?.title).toBe("Updated Draft Integration Resource");

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_id: draft.id,
        action: "RESOURCE_REVISION_UPDATED",
      },
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent?.actor_user_id).toBe(userId);
    expect(auditEvent?.entity_type).toBe("RESOURCE_REVISION");
  });

  it("returns a changes-requested revision to draft, clears submitted_at, and preserves its review history", async () => {
    const { resource } = await createPublishedResourceFixture();
    const workingRevision = await createDraftRevision(resource.id);
    const submittedAt = new Date("2026-11-30T10:00:00.000Z");
    const requestId = `revision-changes-requested-${randomUUID()}`;

    const changesRequestedRevision = await prisma.resourceRevision.update({
      where: {
        id: workingRevision.id,
      },
      data: {
        status: "CHANGES_REQUESTED",
        submitted_at: submittedAt,
      },
    });

    expect(changesRequestedRevision.status).toBe("CHANGES_REQUESTED");
    expect(changesRequestedRevision.submitted_at).toEqual(submittedAt);

    const reviewer = await prisma.user.create({
      data: {
        email: `resource-reviewer-${randomUUID()}@mission-control.test`,
        password_hash: "integration-test-only-password-hash",
        first_name: "Resource",
        last_name: "Reviewer",
        status: "ACTIVE",
        email_verified_at: new Date(),
      },
      select: {
        id: true,
      },
    });

    const review = await prisma.resourceReview.create({
      data: {
        resource_revision_id: workingRevision.id,
        reviewer_id: reviewer.id,
        decision: "REQUEST_CHANGES",
        feedback: "Please clarify the practical examples before approval.",
      },
    });

    const result = await updateResourceRevision(
      resource.id,
      workingRevision.id,
      {
        title: "Revised After Review Feedback",
      },
      createContext(requestId),
      {
        prisma,
      },
    );

    expect(result.status).toBe("DRAFT");
    expect(result.submitted_at).toBeNull();

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: workingRevision.id,
      },
    });

    expect(persistedRevision?.status).toBe("DRAFT");
    expect(persistedRevision?.submitted_at).toBeNull();
    expect(persistedRevision?.title).toBe("Revised After Review Feedback");

    const persistedReview = await prisma.resourceReview.findUnique({
      where: {
        id: review.id,
      },
    });

    expect(persistedReview).toEqual(review);
  });

  it("rolls back a revision edit when the audit insert fails", async () => {
    const { resource } = await createPublishedResourceFixture();
    const draft = await createDraftRevision(resource.id);
    const requestId = `revision-edit-rollback-${randomUUID()}`;

    await expect(
      updateResourceRevision(
        resource.id,
        draft.id,
        {
          title: "This update must be rolled back",
        },
        createContext(requestId, "X".repeat(51)),
        {
          prisma,
        },
      ),
    ).rejects.toBeDefined();

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: draft.id,
      },
    });

    expect(persistedRevision?.title).toBe(draft.title);

    const auditEvents = await prisma.auditLog.count({
      where: {
        request_id: requestId,
      },
    });

    expect(auditEvents).toBe(0);
  });

  it("commits a new draft revision and its audit event together", async () => {
    const { resource, publishedRevision } = await createPublishedResourceFixture();
    const requestId = `revision-create-${randomUUID()}`;

    const revision = await createResourceRevision(resource.id, createContext(requestId), {
      prisma,
    });

    expect(revision.resource_id).toBe(resource.id);
    expect(revision.revision_number).toBe(2);
    expect(revision.status).toBe("DRAFT");
    expect(revision.created_by).toBe(userId);

    expect(revision.title).toBe(publishedRevision.title);
    expect(revision.summary).toBe(publishedRevision.summary);
    expect(revision.body_markdown).toBe(publishedRevision.body_markdown);
    expect(revision.external_url).toBe(publishedRevision.external_url);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_id: revision.id,
        action: "RESOURCE_REVISION_CREATED",
      },
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent?.actor_user_id).toBe(userId);
    expect(auditEvent?.after_data).toMatchObject({
      resourceId: resource.id,
      sourceRevisionId: publishedRevision.id,
      revisionId: revision.id,
      revisionNumber: 2,
      status: "DRAFT",
    });
  });

  it("rolls back new revision creation when the audit insert fails", async () => {
    const { resource } = await createPublishedResourceFixture();
    const requestId = `revision-create-rollback-${randomUUID()}`;

    const revisionsBefore = await prisma.resourceRevision.count({
      where: {
        resource_id: resource.id,
      },
    });

    await expect(
      createResourceRevision(resource.id, createContext(requestId, "X".repeat(51)), {
        prisma,
      }),
    ).rejects.toBeDefined();

    const revisionsAfter = await prisma.resourceRevision.count({
      where: {
        resource_id: resource.id,
      },
    });

    expect(revisionsAfter).toBe(revisionsBefore);

    const auditEvents = await prisma.auditLog.count({
      where: {
        request_id: requestId,
      },
    });

    expect(auditEvents).toBe(0);
  });

  it("allows only one concurrent working revision to be created", async () => {
    const { resource } = await createPublishedResourceFixture();

    const attempts = await Promise.allSettled([
      createResourceRevision(resource.id, createContext(`revision-concurrent-a-${randomUUID()}`), {
        prisma,
      }),
      createResourceRevision(resource.id, createContext(`revision-concurrent-b-${randomUUID()}`), {
        prisma,
      }),
    ]);

    const successful = attempts.filter((attempt) => attempt.status === "fulfilled");

    const failed = attempts.filter((attempt) => attempt.status === "rejected");

    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(1);

    if (failed[0]?.status === "rejected") {
      expect(failed[0].reason).toBeInstanceOf(ResourceRevisionConflictError);
    }

    const workingRevisions = await prisma.resourceRevision.findMany({
      where: {
        resource_id: resource.id,
        status: {
          in: ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "APPROVED"],
        },
      },
    });

    expect(workingRevisions).toHaveLength(1);
  });

  it("persists a submitted revision and its audit event", async () => {
    const { resource } = await createPublishedResourceFixture();
    const draft = await createDraftRevision(resource.id);
    const requestId = `revision-submit-${randomUUID()}`;

    const result = await submitResourceRevision(resource.id, draft.id, createContext(requestId), {
      prisma,
    });

    expect(result.status).toBe("PENDING_REVIEW");
    expect(result.submitted_at).toBeInstanceOf(Date);

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: { id: draft.id },
    });

    expect(persistedRevision?.status).toBe("PENDING_REVIEW");
    expect(persistedRevision?.submitted_at).toBeInstanceOf(Date);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_id: draft.id,
        action: "RESOURCE_REVISION_SUBMITTED",
      },
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent?.actor_user_id).toBe(userId);
    expect(auditEvent?.after_data).toMatchObject({
      status: "PENDING_REVIEW",
      submittedAt: persistedRevision?.submitted_at?.toISOString(),
    });
  });

  it("rolls back submission when the audit insert fails", async () => {
    const { resource } = await createPublishedResourceFixture();
    const draft = await createDraftRevision(resource.id);
    const requestId = `revision-submit-rollback-${randomUUID()}`;

    await expect(
      submitResourceRevision(resource.id, draft.id, createContext(requestId, "X".repeat(51)), {
        prisma,
      }),
    ).rejects.toBeDefined();

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: { id: draft.id },
    });

    expect(persistedRevision?.status).toBe("DRAFT");
    expect(persistedRevision?.submitted_at).toBeNull();

    const auditEvents = await prisma.auditLog.count({
      where: { request_id: requestId },
    });

    expect(auditEvents).toBe(0);
  });

  it("allows only one concurrent submission of the same revision", async () => {
    const { resource } = await createPublishedResourceFixture();
    const draft = await createDraftRevision(resource.id);

    const attempts = await Promise.allSettled([
      submitResourceRevision(
        resource.id,
        draft.id,
        createContext(`revision-submit-a-${randomUUID()}`),
        { prisma },
      ),
      submitResourceRevision(
        resource.id,
        draft.id,
        createContext(`revision-submit-b-${randomUUID()}`),
        { prisma },
      ),
    ]);

    const successful = attempts.filter((attempt) => attempt.status === "fulfilled");

    const failed = attempts.filter((attempt) => attempt.status === "rejected");

    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(1);

    if (failed[0]?.status === "rejected") {
      expect(failed[0].reason).toBeInstanceOf(ResourceRevisionConflictError);
    }

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: { id: draft.id },
    });

    expect(persistedRevision?.status).toBe("PENDING_REVIEW");
    expect(persistedRevision?.submitted_at).toBeInstanceOf(Date);

    const auditEvents = await prisma.auditLog.count({
      where: {
        entity_id: draft.id,
        action: "RESOURCE_REVISION_SUBMITTED",
      },
    });

    expect(auditEvents).toBe(1);
  });

  it("persists an approval decision, review record and audit event together", async () => {
    const { resource, revision } = await createPendingReviewFixture(
      userId,
      "Review Approval Integration",
      new Date(),
    );

    const requestId = `revision-review-approve-${randomUUID()}`;
    const feedback = "The content is technically accurate and ready for publication.";

    const result = await reviewResourceRevision(
      resource.id,
      revision.id,
      {
        decision: "APPROVE",
        feedback,
      },
      createContext(requestId, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    expect(result.revision.status).toBe("APPROVED");
    expect(result.review.decision).toBe("APPROVE");
    expect(result.review.feedback).toBe(feedback);
    expect(result.review.reviewer_id).toBe(reviewerId);

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
    });

    expect(persistedRevision?.status).toBe("APPROVED");

    const persistedReview = await prisma.resourceReview.findUnique({
      where: {
        id: result.review.id,
      },
    });

    expect(persistedReview).not.toBeNull();
    expect(persistedReview?.resource_revision_id).toBe(revision.id);
    expect(persistedReview?.reviewer_id).toBe(reviewerId);
    expect(persistedReview?.decision).toBe("APPROVE");
    expect(persistedReview?.feedback).toBe(feedback);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_id: revision.id,
        action: "RESOURCE_REVISION_REVIEWED",
      },
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent?.actor_user_id).toBe(reviewerId);
    expect(auditEvent?.entity_type).toBe("RESOURCE_REVISION");
    expect(auditEvent?.after_data).toMatchObject({
      status: "APPROVED",
      decision: "APPROVE",
      feedback,
      reviewId: result.review.id,
    });
  });

  it("rolls back the review decision and review record when audit insertion fails", async () => {
    const { resource, revision } = await createPendingReviewFixture(
      userId,
      "Review Rollback Integration",
      new Date(),
    );

    const requestId = `revision-review-rollback-${randomUUID()}`;

    await expect(
      reviewResourceRevision(
        resource.id,
        revision.id,
        {
          decision: "APPROVE",
          feedback: "This approval must be rolled back.",
        },
        createContext(requestId, "X".repeat(51), reviewerId),
        {
          prisma,
        },
      ),
    ).rejects.toBeDefined();

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
    });

    expect(persistedRevision?.status).toBe("PENDING_REVIEW");

    const reviewCount = await prisma.resourceReview.count({
      where: {
        resource_revision_id: revision.id,
      },
    });

    expect(reviewCount).toBe(0);

    const auditCount = await prisma.auditLog.count({
      where: {
        request_id: requestId,
      },
    });

    expect(auditCount).toBe(0);
  });

  it("allows only one concurrent review decision for the same pending revision", async () => {
    const { resource, revision } = await createPendingReviewFixture(
      userId,
      "Concurrent Review Integration",
      new Date(),
    );

    const attempts = await Promise.allSettled([
      reviewResourceRevision(
        resource.id,
        revision.id,
        {
          decision: "APPROVE",
          feedback: "Approved by the first concurrent reviewer.",
        },
        createContext(`review-concurrent-a-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
        {
          prisma,
        },
      ),
      reviewResourceRevision(
        resource.id,
        revision.id,
        {
          decision: "REQUEST_CHANGES",
          feedback: "Changes required by the second concurrent reviewer.",
        },
        createContext(`review-concurrent-b-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
        {
          prisma,
        },
      ),
    ]);

    const successful = attempts.filter((attempt) => attempt.status === "fulfilled");
    const failed = attempts.filter((attempt) => attempt.status === "rejected");

    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(1);

    if (failed[0]?.status === "rejected") {
      expect(failed[0].reason).toBeInstanceOf(ResourceRevisionConflictError);
    }

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
    });

    expect(["APPROVED", "CHANGES_REQUESTED"]).toContain(persistedRevision?.status);

    const reviewCount = await prisma.resourceReview.count({
      where: {
        resource_revision_id: revision.id,
      },
    });

    expect(reviewCount).toBe(1);

    const auditCount = await prisma.auditLog.count({
      where: {
        entity_id: revision.id,
        action: "RESOURCE_REVISION_REVIEWED",
      },
    });

    expect(auditCount).toBe(1);
  });

  it("prevents published revision content from being modified", async () => {
    const { publishedRevision } = await createPublishedResourceFixture();

    await expect(
      prisma.resourceRevision.update({
        where: {
          id: publishedRevision.id,
        },
        data: {
          title: "Attempted published content modification",
        },
      }),
    ).rejects.toBeDefined();

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: publishedRevision.id,
      },
    });

    expect(persistedRevision?.title).toBe(publishedRevision.title);
    expect(persistedRevision?.status).toBe("PUBLISHED");
  });

  it("lists pending submissions across owners in FIFO order, excludes archived resources, and paginates", async () => {
    const activePendingWhere = {
      status: "PENDING_REVIEW" as const,
      resource: {
        is: {
          archived_at: null,
        },
      },
    };

    // Existing fixtures remain in this disposable database.
    // Count timestamped submissions so the test can paginate past them.
    const [baselineTotal, baselineDatedCount, latestSubmission] = await Promise.all([
      prisma.resourceRevision.count({
        where: activePendingWhere,
      }),
      prisma.resourceRevision.count({
        where: {
          ...activePendingWhere,
          submitted_at: {
            not: null,
          },
        },
      }),
      prisma.resourceRevision.aggregate({
        where: activePendingWhere,
        _max: {
          submitted_at: true,
        },
      }),
    ]);

    // Place this test's submissions after all existing dated submissions.
    // This makes the test independent of fixtures retained by earlier runs.
    const baseTime = new Date(
      Math.max(Date.now(), latestSubmission._max.submitted_at?.getTime() ?? 0) + 60_000,
    );

    const firstSubmission = await createPendingReviewFixture(
      userId,
      "Review Queue FIFO First",
      baseTime,
    );

    const secondSubmission = await createPendingReviewFixture(
      otherOwnerId,
      "Review Queue FIFO Second",
      new Date(baseTime.getTime() + 1_000),
    );

    const tiedSubmissionA = await createPendingReviewFixture(
      otherOwnerId,
      "Review Queue FIFO Tie A",
      new Date(baseTime.getTime() + 2_000),
    );

    const tiedSubmissionB = await createPendingReviewFixture(
      userId,
      "Review Queue FIFO Tie B",
      new Date(baseTime.getTime() + 2_000),
    );

    const archivedSubmission = await createPendingReviewFixture(
      otherOwnerId,
      "Review Queue Archived Submission",
      new Date(baseTime.getTime() - 1_000),
      true,
    );

    // A draft must not appear in the pending-review queue.
    const draftResource = await prisma.resource.create({
      data: {
        created_by: userId,
      },
      select: {
        id: true,
      },
    });

    const draftRevision = await createDraftRevision(draftResource.id, 1);

    const firstPage = await listResourceReviewQueue(
      {
        limit: 2,
        offset: baselineDatedCount,
      },
      {
        prisma,
      },
    );

    const secondPage = await listResourceReviewQueue(
      {
        limit: 2,
        offset: baselineDatedCount + 2,
      },
      {
        prisma,
      },
    );

    expect(firstPage.total).toBe(baselineTotal + 4);

    expect(firstPage.revisions.map((revision) => revision.id)).toEqual([
      firstSubmission.revision.id,
      secondSubmission.revision.id,
    ]);

    // The queue must include revisions belonging to other resource owners.
    expect(firstPage.revisions[1]?.author.id).toBe(otherOwnerId);

    // Equal submission timestamps must use revision ID as a stable tie-breaker.
    const expectedTiedIds = [tiedSubmissionA.revision.id, tiedSubmissionB.revision.id].sort();

    expect(secondPage.revisions.map((revision) => revision.id)).toEqual(expectedTiedIds);

    const returnedRevisionIds = [...firstPage.revisions, ...secondPage.revisions].map(
      (revision) => revision.id,
    );

    expect(returnedRevisionIds).not.toContain(archivedSubmission.revision.id);
    expect(returnedRevisionIds).not.toContain(draftRevision.id);
  });

  it("publishes an approved revision and persists its audit event", async () => {
    const { resource, revision } = await createApprovedRevisionFixture();
    const requestId = `revision-publish-${randomUUID()}`;

    const result = await publishResourceRevision(
      resource.id,
      revision.id,
      createContext(requestId, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    expect(result.revision.status).toBe("PUBLISHED");
    expect(result.revision.published_at).toBeInstanceOf(Date);
    expect(result.supersededRevision).toBeNull();

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
    });

    expect(persistedRevision?.status).toBe("PUBLISHED");
    expect(persistedRevision?.published_at).toBeInstanceOf(Date);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_id: revision.id,
        action: "RESOURCE_REVISION_PUBLISHED",
      },
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent?.actor_user_id).toBe(reviewerId);
    expect(auditEvent?.entity_type).toBe("RESOURCE_REVISION");
    expect(auditEvent?.after_data).toMatchObject({
      status: "PUBLISHED",
      supersededRevisionId: null,
    });
  });

  it("supersedes the previous publication while preserving its publication timestamp", async () => {
    const { resource, revision, previousPublishedRevision } =
      await createApprovedRevisionFixture(true);

    if (!previousPublishedRevision) {
      throw new Error("Expected an existing published revision fixture.");
    }

    const requestId = `revision-publish-replacement-${randomUUID()}`;

    const result = await publishResourceRevision(
      resource.id,
      revision.id,
      createContext(requestId, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    expect(result.revision.status).toBe("PUBLISHED");
    expect(result.revision.published_at).toBeInstanceOf(Date);

    expect(result.supersededRevision).toMatchObject({
      id: previousPublishedRevision.id,
      status: "SUPERSEDED",
      published_at: previousPublishedRevision.published_at,
    });

    const persistedPreviousRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: previousPublishedRevision.id,
      },
    });

    expect(persistedPreviousRevision?.status).toBe("SUPERSEDED");
    expect(persistedPreviousRevision?.published_at).toEqual(previousPublishedRevision.published_at);

    const persistedNewRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
    });

    expect(persistedNewRevision?.status).toBe("PUBLISHED");
    expect(persistedNewRevision?.published_at).toBeInstanceOf(Date);

    const publishedCount = await prisma.resourceRevision.count({
      where: {
        resource_id: resource.id,
        status: "PUBLISHED",
      },
    });

    expect(publishedCount).toBe(1);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_id: revision.id,
        action: "RESOURCE_REVISION_PUBLISHED",
      },
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent?.before_data).toMatchObject({
      previousPublishedRevisionId: previousPublishedRevision.id,
    });
    expect(auditEvent?.after_data).toMatchObject({
      status: "PUBLISHED",
      supersededRevisionId: previousPublishedRevision.id,
    });
  });

  it("rolls back publication and supersession when the audit insert fails", async () => {
    const { resource, revision, previousPublishedRevision } =
      await createApprovedRevisionFixture(true);

    if (!previousPublishedRevision) {
      throw new Error("Expected an existing published revision fixture.");
    }

    const requestId = `revision-publish-rollback-${randomUUID()}`;

    await expect(
      publishResourceRevision(
        resource.id,
        revision.id,
        createContext(requestId, "X".repeat(51), reviewerId),
        {
          prisma,
        },
      ),
    ).rejects.toBeDefined();

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
    });

    expect(persistedRevision?.status).toBe("APPROVED");
    expect(persistedRevision?.published_at).toBeNull();

    const persistedPreviousRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: previousPublishedRevision.id,
      },
    });

    expect(persistedPreviousRevision?.status).toBe("PUBLISHED");
    expect(persistedPreviousRevision?.published_at).toEqual(previousPublishedRevision.published_at);

    const auditCount = await prisma.auditLog.count({
      where: {
        request_id: requestId,
      },
    });

    expect(auditCount).toBe(0);
  });

  it("allows only one concurrent publication of the same approved revision", async () => {
    const { resource, revision } = await createApprovedRevisionFixture();

    const attempts = await Promise.allSettled([
      publishResourceRevision(
        resource.id,
        revision.id,
        createContext(`revision-publish-concurrent-a-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
        {
          prisma,
        },
      ),
      publishResourceRevision(
        resource.id,
        revision.id,
        createContext(`revision-publish-concurrent-b-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
        {
          prisma,
        },
      ),
    ]);

    const successful = attempts.filter((attempt) => attempt.status === "fulfilled");
    const failed = attempts.filter((attempt) => attempt.status === "rejected");

    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(1);

    if (failed[0]?.status === "rejected") {
      expect(failed[0].reason).toBeInstanceOf(ResourceRevisionConflictError);
    }

    const persistedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: revision.id,
      },
    });

    expect(persistedRevision?.status).toBe("PUBLISHED");
    expect(persistedRevision?.published_at).toBeInstanceOf(Date);

    const publishedCount = await prisma.resourceRevision.count({
      where: {
        resource_id: resource.id,
        status: "PUBLISHED",
      },
    });

    expect(publishedCount).toBe(1);

    const auditCount = await prisma.auditLog.count({
      where: {
        entity_id: revision.id,
        action: "RESOURCE_REVISION_PUBLISHED",
      },
    });

    expect(auditCount).toBe(1);
  });

  it("archives a resource and all its revisions while preserving published content", async () => {
    const { resource, publishedRevision } = await createPublishedResourceFixture();
    const draftRevision = await createDraftRevision(resource.id);
    const requestId = `resource-archive-${randomUUID()}`;

    const result = await archiveResource(
      resource.id,
      createContext(requestId, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    expect(result.resource.id).toBe(resource.id);
    expect(result.resource.archived_at).toBeInstanceOf(Date);
    expect(result.archivedRevisionCount).toBe(2);

    const persistedResource = await prisma.resource.findUnique({
      where: {
        id: resource.id,
      },
    });

    expect(persistedResource?.archived_at).toBeInstanceOf(Date);

    const persistedPublishedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: publishedRevision.id,
      },
    });

    expect(persistedPublishedRevision?.status).toBe("ARCHIVED");
    expect(persistedPublishedRevision?.published_at).toEqual(publishedRevision.published_at);
    expect(persistedPublishedRevision?.title).toBe(publishedRevision.title);
    expect(persistedPublishedRevision?.body_markdown).toBe(publishedRevision.body_markdown);

    const persistedDraftRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: draftRevision.id,
      },
    });

    expect(persistedDraftRevision?.status).toBe("ARCHIVED");

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_id: resource.id,
        action: "RESOURCE_ARCHIVED",
      },
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent?.actor_user_id).toBe(reviewerId);
    expect(auditEvent?.entity_type).toBe("RESOURCE");
    expect(auditEvent?.after_data).toMatchObject({
      archivedRevisionCount: 2,
    });
  });

  it("rolls back resource and revision archiving when audit insertion fails", async () => {
    const { resource, publishedRevision } = await createPublishedResourceFixture();
    const draftRevision = await createDraftRevision(resource.id);
    const requestId = `resource-archive-rollback-${randomUUID()}`;

    await expect(
      archiveResource(resource.id, createContext(requestId, "X".repeat(51), reviewerId), {
        prisma,
      }),
    ).rejects.toBeDefined();

    const persistedResource = await prisma.resource.findUnique({
      where: {
        id: resource.id,
      },
    });

    expect(persistedResource?.archived_at).toBeNull();

    const persistedPublishedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: publishedRevision.id,
      },
    });

    expect(persistedPublishedRevision?.status).toBe("PUBLISHED");
    expect(persistedPublishedRevision?.published_at).toEqual(publishedRevision.published_at);

    const persistedDraftRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: draftRevision.id,
      },
    });

    expect(persistedDraftRevision?.status).toBe("DRAFT");

    const auditCount = await prisma.auditLog.count({
      where: {
        request_id: requestId,
      },
    });

    expect(auditCount).toBe(0);
  });

  it("allows only one concurrent archive operation for a resource", async () => {
    const { resource, publishedRevision } = await createPublishedResourceFixture();
    const draftRevision = await createDraftRevision(resource.id);

    const attempts = await Promise.allSettled([
      archiveResource(
        resource.id,
        createContext(`resource-archive-concurrent-a-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
        {
          prisma,
        },
      ),
      archiveResource(
        resource.id,
        createContext(`resource-archive-concurrent-b-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
        {
          prisma,
        },
      ),
    ]);

    const successful = attempts.filter((attempt) => attempt.status === "fulfilled");
    const failed = attempts.filter((attempt) => attempt.status === "rejected");

    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(1);

    if (failed[0]?.status === "rejected") {
      expect(failed[0].reason).toBeInstanceOf(ResourceConflictError);
    }

    const persistedResource = await prisma.resource.findUnique({
      where: {
        id: resource.id,
      },
    });

    expect(persistedResource?.archived_at).toBeInstanceOf(Date);

    const persistedPublishedRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: publishedRevision.id,
      },
    });

    expect(persistedPublishedRevision?.status).toBe("ARCHIVED");

    const persistedDraftRevision = await prisma.resourceRevision.findUnique({
      where: {
        id: draftRevision.id,
      },
    });

    expect(persistedDraftRevision?.status).toBe("ARCHIVED");

    const auditCount = await prisma.auditLog.count({
      where: {
        entity_id: resource.id,
        action: "RESOURCE_ARCHIVED",
      },
    });

    expect(auditCount).toBe(1);
  });

  it("restores the exact pre-archive revision states and leaves previously archived revisions untouched", async () => {
    const { resource, publishedRevision } = await createPublishedResourceFixture();
    const draftRevision = await createDraftRevision(resource.id);

    const previouslyArchivedRevision = await prisma.resourceRevision.create({
      data: {
        resource_id: resource.id,
        revision_number: 3,
        category_id: categoryId,
        title: "Previously Archived Resource Revision",
        summary: "This revision was archived before the resource archive operation.",
        body_markdown: "# Previously Archived\n\nHistorical content.",
        external_url: null,
        status: "ARCHIVED",
        created_by: userId,
      },
    });

    await archiveResource(
      resource.id,
      createContext(`resource-restore-archive-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    const requestId = `resource-restore-${randomUUID()}`;

    const result = await restoreResource(
      resource.id,
      createContext(requestId, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    expect(result.resource.id).toBe(resource.id);
    expect(result.resource.restored_at).toBeInstanceOf(Date);
    expect(result.restoredRevisionCount).toBe(2);

    const [
      persistedResource,
      persistedPublishedRevision,
      persistedDraftRevision,
      persistedArchived,
    ] = await Promise.all([
      prisma.resource.findUnique({
        where: {
          id: resource.id,
        },
      }),
      prisma.resourceRevision.findUnique({
        where: {
          id: publishedRevision.id,
        },
      }),
      prisma.resourceRevision.findUnique({
        where: {
          id: draftRevision.id,
        },
      }),
      prisma.resourceRevision.findUnique({
        where: {
          id: previouslyArchivedRevision.id,
        },
      }),
    ]);

    expect(persistedResource?.archived_at).toBeNull();

    expect(persistedPublishedRevision?.status).toBe("PUBLISHED");
    expect(persistedPublishedRevision?.published_at).toEqual(publishedRevision.published_at);
    expect(persistedPublishedRevision?.title).toBe(publishedRevision.title);
    expect(persistedPublishedRevision?.body_markdown).toBe(publishedRevision.body_markdown);

    expect(persistedDraftRevision?.status).toBe("DRAFT");
    expect(persistedArchived?.status).toBe("ARCHIVED");

    const restoreEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_id: resource.id,
        action: "RESOURCE_RESTORED",
      },
    });

    expect(restoreEvent).not.toBeNull();
    expect(restoreEvent?.actor_user_id).toBe(reviewerId);
    expect(restoreEvent?.after_data).toMatchObject({
      archivedAt: null,
      restoredRevisionCount: 2,
    });
  });

  it("supports repeated archive and restore cycles using the matching archive snapshot", async () => {
    const { resource, publishedRevision } = await createPublishedResourceFixture();
    const draftRevision = await createDraftRevision(resource.id);

    await archiveResource(
      resource.id,
      createContext(`resource-cycle-archive-one-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    await restoreResource(
      resource.id,
      createContext(`resource-cycle-restore-one-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    await archiveResource(
      resource.id,
      createContext(`resource-cycle-archive-two-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    await restoreResource(
      resource.id,
      createContext(`resource-cycle-restore-two-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
      {
        prisma,
      },
    );

    const [persistedResource, persistedPublishedRevision, persistedDraftRevision] =
      await Promise.all([
        prisma.resource.findUnique({
          where: {
            id: resource.id,
          },
        }),
        prisma.resourceRevision.findUnique({
          where: {
            id: publishedRevision.id,
          },
        }),
        prisma.resourceRevision.findUnique({
          where: {
            id: draftRevision.id,
          },
        }),
      ]);

    expect(persistedResource?.archived_at).toBeNull();
    expect(persistedPublishedRevision?.status).toBe("PUBLISHED");
    expect(persistedDraftRevision?.status).toBe("DRAFT");

    expect(
      await prisma.auditLog.count({
        where: {
          entity_id: resource.id,
          action: "RESOURCE_ARCHIVED",
        },
      }),
    ).toBe(2);

    expect(
      await prisma.auditLog.count({
        where: {
          entity_id: resource.id,
          action: "RESOURCE_RESTORED",
        },
      }),
    ).toBe(2);
  });

  it("rejects restoration of resources archived without a revision-status snapshot", async () => {
    const archivedAt = new Date();

    const resource = await prisma.resource.create({
      data: {
        created_by: userId,
        archived_at: archivedAt,
      },
      select: {
        id: true,
      },
    });

    const revision = await prisma.resourceRevision.create({
      data: {
        resource_id: resource.id,
        revision_number: 1,
        category_id: categoryId,
        title: "Legacy Archived Resource",
        summary: "An archived resource without a restoration snapshot.",
        body_markdown: "# Legacy Archive\n\nHistorical content.",
        external_url: null,
        status: "ARCHIVED",
        created_by: userId,
      },
    });

    await expect(
      restoreResource(
        resource.id,
        createContext(`resource-legacy-restore-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
        {
          prisma,
        },
      ),
    ).rejects.toBeInstanceOf(ResourceConflictError);

    const [persistedResource, persistedRevision] = await Promise.all([
      prisma.resource.findUnique({
        where: {
          id: resource.id,
        },
      }),
      prisma.resourceRevision.findUnique({
        where: {
          id: revision.id,
        },
      }),
    ]);

    expect(persistedResource?.archived_at).toEqual(archivedAt);
    expect(persistedRevision?.status).toBe("ARCHIVED");
  });

  it("rolls back restoration when audit insertion fails", async () => {
    const { resource, publishedRevision } = await createPublishedResourceFixture();
    const draftRevision = await createDraftRevision(resource.id);

    await archiveResource(
      resource.id,
      createContext(
        `resource-restore-rollback-archive-${randomUUID()}`,
        "ADMINISTRATOR",
        reviewerId,
      ),
      {
        prisma,
      },
    );

    const requestId = `resource-restore-rollback-${randomUUID()}`;

    await expect(
      restoreResource(resource.id, createContext(requestId, "X".repeat(51), reviewerId), {
        prisma,
      }),
    ).rejects.toBeDefined();

    const [persistedResource, persistedPublishedRevision, persistedDraftRevision] =
      await Promise.all([
        prisma.resource.findUnique({
          where: {
            id: resource.id,
          },
        }),
        prisma.resourceRevision.findUnique({
          where: {
            id: publishedRevision.id,
          },
        }),
        prisma.resourceRevision.findUnique({
          where: {
            id: draftRevision.id,
          },
        }),
      ]);

    expect(persistedResource?.archived_at).toBeInstanceOf(Date);
    expect(persistedPublishedRevision?.status).toBe("ARCHIVED");
    expect(persistedDraftRevision?.status).toBe("ARCHIVED");

    expect(
      await prisma.auditLog.count({
        where: {
          request_id: requestId,
          action: "RESOURCE_RESTORED",
        },
      }),
    ).toBe(0);
  });

  it("allows only one concurrent restoration operation for a resource", async () => {
    const { resource, publishedRevision } = await createPublishedResourceFixture();
    const draftRevision = await createDraftRevision(resource.id);

    await archiveResource(
      resource.id,
      createContext(
        `resource-restore-concurrent-archive-${randomUUID()}`,
        "ADMINISTRATOR",
        reviewerId,
      ),
      {
        prisma,
      },
    );

    const attempts = await Promise.allSettled([
      restoreResource(
        resource.id,
        createContext(`resource-restore-concurrent-a-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
        {
          prisma,
        },
      ),
      restoreResource(
        resource.id,
        createContext(`resource-restore-concurrent-b-${randomUUID()}`, "ADMINISTRATOR", reviewerId),
        {
          prisma,
        },
      ),
    ]);

    const successful = attempts.filter((attempt) => attempt.status === "fulfilled");
    const failed = attempts.filter((attempt) => attempt.status === "rejected");

    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(1);

    if (failed[0]?.status === "rejected") {
      expect(failed[0].reason).toBeInstanceOf(ResourceConflictError);
    }

    const [persistedResource, persistedPublishedRevision, persistedDraftRevision] =
      await Promise.all([
        prisma.resource.findUnique({
          where: {
            id: resource.id,
          },
        }),
        prisma.resourceRevision.findUnique({
          where: {
            id: publishedRevision.id,
          },
        }),
        prisma.resourceRevision.findUnique({
          where: {
            id: draftRevision.id,
          },
        }),
      ]);

    expect(persistedResource?.archived_at).toBeNull();
    expect(persistedPublishedRevision?.status).toBe("PUBLISHED");
    expect(persistedDraftRevision?.status).toBe("DRAFT");

    expect(
      await prisma.auditLog.count({
        where: {
          entity_id: resource.id,
          action: "RESOURCE_RESTORED",
        },
      }),
    ).toBe(1);
  });
});
