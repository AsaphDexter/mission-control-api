import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import {
  ChallengeCategoryUnavailableError,
  ChallengeNotFoundError,
  ChallengeRevisionConflictError,
  ChallengeRevisionNotFoundError,
  InvalidChallengeInputError,
} from "./challenge.errors.js";

export type ChallengeTypeValue =
  | "MULTIPLE_CHOICE"
  | "TRUE_FALSE"
  | "SHORT_ANSWER"
  | "API_ASSERTION"
  | "SQL_EXERCISE"
  | "TEST_CASE_DESIGN"
  | "TEST_PLAN"
  | "BUG_REPORT"
  | "AUTOMATION_ASSIGNMENT"
  | "EXPLORATORY_REPORT";

export type DifficultyLevelValue = "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "EXPERT";

export interface CreateChallengeInput {
  categoryId: string;
  title: string;
  description: string;
  instructions: string;
  challengeType: ChallengeTypeValue;
  difficulty: DifficultyLevelValue;
  maximumScore: number;
  passingScore: number;
  maximumAttempts?: number;
  learningObjectives: string[];
}

export interface CreateChallengeContext {
  userId: string;
  actorRoleSnapshot: string | null;
  requestId: string;
}

export interface ChallengeServiceDependencies {
  prisma: PrismaClient;
}

export interface UpdateChallengeRevisionInput {
  categoryId?: string;
  title?: string;
  description?: string;
  instructions?: string;
  challengeType?: ChallengeTypeValue;
  difficulty?: DifficultyLevelValue;
  maximumScore?: number;
  passingScore?: number;
  maximumAttempts?: number;
  learningObjectives?: string[];
}

export interface ChallengeReadContext {
  userId: string;
  canReadOwn: boolean;
  canReadAll: boolean;
}

export type ChallengeReviewDecision = "APPROVE" | "REQUEST_CHANGES" | "REJECT";

export interface ReviewChallengeRevisionInput {
  decision: ChallengeReviewDecision;
  feedback?: string;
}

export interface ChallengePaginationInput {
  limit: number;
  offset: number;
}

export interface ListPublishedChallengesInput {
  limit: number;
  offset: number;
  search?: string;
  categoryId?: string;
  difficulty?: DifficultyLevelValue;
  challengeType?: ChallengeTypeValue;
}

const MAXIMUM_SCORE_LIMIT = 999999.99;
const DEFAULT_MAXIMUM_ATTEMPTS = 3;
const MAXIMUM_INTEGER = 2147483647;

function normaliseRequiredText(value: string, field: string, maximumLength?: number): string {
  const normalised = value.trim();

  if (!normalised) {
    throw new InvalidChallengeInputError(`${field} cannot be empty.`);
  }

  if (maximumLength !== undefined && normalised.length > maximumLength) {
    throw new InvalidChallengeInputError(`${field} cannot exceed ${maximumLength} characters.`);
  }

  return normalised;
}

function normaliseRequiredContent(value: string, field: string): string {
  if (!value.trim()) {
    throw new InvalidChallengeInputError(`${field} cannot be empty.`);
  }

  // Preserve the author's Markdown/content formatting.
  return value;
}

function normaliseScore(value: number, field: string, allowZero: boolean): number {
  const belowMinimum = allowZero ? value < 0 : value <= 0;

  if (
    !Number.isFinite(value) ||
    belowMinimum ||
    value > MAXIMUM_SCORE_LIMIT ||
    Number(value.toFixed(2)) !== value
  ) {
    throw new InvalidChallengeInputError(
      `${field} must be ${
        allowZero ? "zero or greater" : "greater than zero"
      }, have no more than two decimal places, and not exceed ${MAXIMUM_SCORE_LIMIT}.`,
    );
  }

  return value;
}

function normaliseLearningObjectives(objectives: string[]): string[] {
  if (!Array.isArray(objectives) || objectives.length === 0) {
    throw new InvalidChallengeInputError("At least one learning objective must be provided.");
  }

  return objectives.map((objective, index) =>
    normaliseRequiredText(objective, `Learning objective ${index + 1}`),
  );
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export async function createChallenge(
  input: CreateChallengeInput,
  context: CreateChallengeContext,
  dependencies: ChallengeServiceDependencies,
) {
  const title = normaliseRequiredText(input.title, "Challenge title", 200);
  const description = normaliseRequiredContent(input.description, "Challenge description");
  const instructions = normaliseRequiredContent(input.instructions, "Challenge instructions");

  const maximumScore = normaliseScore(input.maximumScore, "Maximum score", false);
  const passingScore = normaliseScore(input.passingScore, "Passing score", true);

  if (passingScore > maximumScore) {
    throw new InvalidChallengeInputError("Passing score cannot exceed maximum score.");
  }

  const maximumAttempts = input.maximumAttempts ?? DEFAULT_MAXIMUM_ATTEMPTS;

  if (
    !Number.isInteger(maximumAttempts) ||
    maximumAttempts < 1 ||
    maximumAttempts > MAXIMUM_INTEGER
  ) {
    throw new InvalidChallengeInputError("Maximum attempts must be a positive integer.");
  }

  const learningObjectives = normaliseLearningObjectives(input.learningObjectives);

  return dependencies.prisma.$transaction(async (transaction) => {
    const category = await transaction.challengeCategory.findFirst({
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
      throw new ChallengeCategoryUnavailableError();
    }

    const challenge = await transaction.challenge.create({
      data: {
        created_by: context.userId,
      },
    });

    const revision = await transaction.challengeRevision.create({
      data: {
        challenge_id: challenge.id,
        revision_number: 1,
        category_id: category.id,
        title,
        description,
        instructions,
        challenge_type: input.challengeType,
        difficulty: input.difficulty,
        maximum_score: maximumScore,
        passing_score: passingScore,
        maximum_attempts: maximumAttempts,
        learning_objectives: learningObjectives,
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
        action: "CHALLENGE_CREATED",
        entity_type: "CHALLENGE",
        entity_id: challenge.id,
        request_id: context.requestId,
        after_data: {
          revisionId: revision.id,
          revisionNumber: revision.revision_number,
          title: revision.title,
          categoryId: category.id,
          challengeType: revision.challenge_type,
          difficulty: revision.difficulty,
          status: revision.status,
        },
      },
    });

    return {
      challenge,
      revision,
    };
  });
}

export async function getChallengeById(
  challengeId: string,
  context: ChallengeReadContext,
  dependencies: ChallengeServiceDependencies,
) {
  const challenge = await dependencies.prisma.challenge.findUnique({
    where: {
      id: challengeId,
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
        select: {
          id: true,
          revision_number: true,
          category_id: true,
          title: true,
          description: true,
          instructions: true,
          challenge_type: true,
          difficulty: true,
          maximum_score: true,
          passing_score: true,
          maximum_attempts: true,
          learning_objectives: true,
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
        },
      },
    },
  });

  if (!challenge) {
    throw new ChallengeNotFoundError();
  }

  const canReadUnpublished =
    context.canReadAll || (context.canReadOwn && context.userId === challenge.created_by);

  if (challenge.archived_at !== null && !canReadUnpublished) {
    throw new ChallengeNotFoundError();
  }

  const visibleRevisions = canReadUnpublished
    ? challenge.revisions
    : challenge.revisions.filter((revision) => revision.status === "PUBLISHED");

  if (visibleRevisions.length === 0) {
    throw new ChallengeNotFoundError();
  }

  return {
    ...challenge,
    revisions: visibleRevisions,
  };
}

export async function updateChallengeRevision(
  challengeId: string,
  revisionId: string,
  input: UpdateChallengeRevisionInput,
  context: CreateChallengeContext,
  dependencies: ChallengeServiceDependencies,
) {
  const hasChanges = Object.values(input).some((value) => value !== undefined);

  if (!hasChanges) {
    throw new InvalidChallengeInputError("At least one challenge revision field must be provided.");
  }

  const title =
    input.title === undefined
      ? undefined
      : normaliseRequiredText(input.title, "Challenge title", 200);

  const description =
    input.description === undefined
      ? undefined
      : normaliseRequiredContent(input.description, "Challenge description");

  const instructions =
    input.instructions === undefined
      ? undefined
      : normaliseRequiredContent(input.instructions, "Challenge instructions");

  const maximumAttempts = input.maximumAttempts;

  if (
    maximumAttempts !== undefined &&
    (!Number.isInteger(maximumAttempts) || maximumAttempts < 1 || maximumAttempts > MAXIMUM_INTEGER)
  ) {
    throw new InvalidChallengeInputError("Maximum attempts must be a positive integer.");
  }

  const learningObjectives =
    input.learningObjectives === undefined
      ? undefined
      : normaliseLearningObjectives(input.learningObjectives);

  return dependencies.prisma.$transaction(async (transaction) => {
    const challenge = await transaction.challenge.findUnique({
      where: {
        id: challengeId,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    if (!challenge || challenge.created_by !== context.userId) {
      throw new ChallengeRevisionNotFoundError();
    }

    if (challenge.archived_at !== null) {
      throw new ChallengeRevisionConflictError("An archived challenge cannot be edited.");
    }

    const revision = await transaction.challengeRevision.findFirst({
      where: {
        id: revisionId,
        challenge_id: challengeId,
      },
      select: {
        id: true,
        challenge_id: true,
        revision_number: true,
        category_id: true,
        title: true,
        description: true,
        instructions: true,
        challenge_type: true,
        difficulty: true,
        maximum_score: true,
        passing_score: true,
        maximum_attempts: true,
        learning_objectives: true,
        status: true,
        submitted_at: true,
        published_at: true,
        updated_at: true,
      },
    });

    if (!revision) {
      throw new ChallengeRevisionNotFoundError();
    }

    if (!["DRAFT", "CHANGES_REQUESTED"].includes(revision.status)) {
      throw new ChallengeRevisionConflictError(
        "Only draft or changes-requested challenge revisions can be edited.",
      );
    }

    let categoryId: string | undefined;

    if (input.categoryId !== undefined) {
      const category = await transaction.challengeCategory.findFirst({
        where: {
          id: input.categoryId,
          is_active: true,
        },
        select: {
          id: true,
        },
      });

      if (!category) {
        throw new ChallengeCategoryUnavailableError();
      }

      categoryId = category.id;
    }

    const maximumScore =
      input.maximumScore === undefined
        ? Number(revision.maximum_score)
        : normaliseScore(input.maximumScore, "Maximum score", false);

    const passingScore =
      input.passingScore === undefined
        ? Number(revision.passing_score)
        : normaliseScore(input.passingScore, "Passing score", true);

    if (passingScore > maximumScore) {
      throw new InvalidChallengeInputError("Passing score cannot exceed maximum score.");
    }

    const newStatus = revision.status === "CHANGES_REQUESTED" ? "DRAFT" : revision.status;

    const data = {
      ...(categoryId !== undefined ? { category_id: categoryId } : {}),
      ...(title !== undefined ? { title } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(instructions !== undefined ? { instructions } : {}),
      ...(input.challengeType !== undefined ? { challenge_type: input.challengeType } : {}),
      ...(input.difficulty !== undefined ? { difficulty: input.difficulty } : {}),
      ...(input.maximumScore !== undefined ? { maximum_score: maximumScore } : {}),
      ...(input.passingScore !== undefined ? { passing_score: passingScore } : {}),
      ...(maximumAttempts !== undefined ? { maximum_attempts: maximumAttempts } : {}),
      ...(learningObjectives !== undefined ? { learning_objectives: learningObjectives } : {}),
      ...(newStatus !== revision.status
        ? {
            status: "DRAFT" as const,
            submitted_at: null,
          }
        : {}),
    };

    // Compare the revision fields and timestamp captured during the read so
    // stale concurrent updates are rejected even within the same millisecond.
    const updateResult = await transaction.challengeRevision.updateMany({
      where: {
        id: revision.id,
        challenge_id: challengeId,
        revision_number: revision.revision_number,
        category_id: revision.category_id,
        title: revision.title,
        description: revision.description,
        instructions: revision.instructions,
        challenge_type: revision.challenge_type,
        difficulty: revision.difficulty,
        maximum_score: revision.maximum_score,
        passing_score: revision.passing_score,
        maximum_attempts: revision.maximum_attempts,
        learning_objectives: {
          equals: revision.learning_objectives as Prisma.InputJsonValue,
        },
        submitted_at: revision.submitted_at,
        published_at: revision.published_at,
        status: revision.status,
        updated_at: revision.updated_at,
      },
      data,
    });

    if (updateResult.count !== 1) {
      throw new ChallengeRevisionConflictError(
        "The challenge revision changed while the update was being processed. Reload it and try again.",
      );
    }

    const updatedRevision = await transaction.challengeRevision.findUnique({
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
      throw new ChallengeRevisionNotFoundError();
    }

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "CHALLENGE_REVISION_UPDATED",
        entity_type: "CHALLENGE_REVISION",
        entity_id: revision.id,
        request_id: context.requestId,
        before_data: {
          revisionNumber: revision.revision_number,
          categoryId: revision.category_id,
          title: revision.title,
          description: revision.description,
          instructions: revision.instructions,
          challengeType: revision.challenge_type,
          difficulty: revision.difficulty,
          maximumScore: Number(revision.maximum_score),
          passingScore: Number(revision.passing_score),
          maximumAttempts: revision.maximum_attempts,
          learningObjectives: revision.learning_objectives as string[],
          status: revision.status,
        },
        after_data: {
          revisionNumber: updatedRevision.revision_number,
          categoryId: updatedRevision.category_id,
          title: updatedRevision.title,
          description: updatedRevision.description,
          instructions: updatedRevision.instructions,
          challengeType: updatedRevision.challenge_type,
          difficulty: updatedRevision.difficulty,
          maximumScore: Number(updatedRevision.maximum_score),
          passingScore: Number(updatedRevision.passing_score),
          maximumAttempts: updatedRevision.maximum_attempts,
          learningObjectives: updatedRevision.learning_objectives as string[],
          status: updatedRevision.status,
        },
      },
    });

    return updatedRevision;
  });
}

export async function createChallengeRevision(
  challengeId: string,
  context: CreateChallengeContext,
  dependencies: ChallengeServiceDependencies,
) {
  return dependencies.prisma.$transaction(async (transaction) => {
    const challenge = await transaction.challenge.findUnique({
      where: {
        id: challengeId,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    if (!challenge || challenge.created_by !== context.userId) {
      throw new ChallengeRevisionNotFoundError();
    }

    if (challenge.archived_at !== null) {
      throw new ChallengeRevisionConflictError(
        "An archived challenge cannot receive a new revision.",
      );
    }

    // A challenge must not have an unresolved working revision.
    const workingRevision = await transaction.challengeRevision.findFirst({
      where: {
        challenge_id: challengeId,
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
      throw new ChallengeRevisionConflictError(
        "This challenge already has a working revision. Complete or resolve it before creating another.",
      );
    }

    // The latest published revision is the source for the new draft.
    const publishedRevision = await transaction.challengeRevision.findFirst({
      where: {
        challenge_id: challengeId,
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
        description: true,
        instructions: true,
        challenge_type: true,
        difficulty: true,
        maximum_score: true,
        passing_score: true,
        maximum_attempts: true,
        learning_objectives: true,
        evaluation_config: {
          select: {
            evaluation_method: true,
            configuration: true,
            schema_version: true,
          },
        },
      },
    });

    if (!publishedRevision) {
      throw new ChallengeRevisionConflictError(
        "A published revision is required before creating a new revision.",
      );
    }

    const evaluationConfig = publishedRevision.evaluation_config;

    if (!evaluationConfig) {
      throw new ChallengeRevisionConflictError(
        "The published revision has no evaluation configuration and cannot be cloned.",
      );
    }

    // Calculate the next sequential revision number.
    const revisionNumbers = await transaction.challengeRevision.aggregate({
      where: {
        challenge_id: challengeId,
      },
      _max: {
        revision_number: true,
      },
    });

    const nextRevisionNumber = (revisionNumbers._max.revision_number ?? 0) + 1;

    // Catch uniqueness violations only from the revision insert.
    const revision = await (async () => {
      try {
        return await transaction.challengeRevision.create({
          data: {
            challenge_id: challengeId,
            revision_number: nextRevisionNumber,
            category_id: publishedRevision.category_id,
            title: publishedRevision.title,
            description: publishedRevision.description,
            instructions: publishedRevision.instructions,
            challenge_type: publishedRevision.challenge_type,
            difficulty: publishedRevision.difficulty,
            maximum_score: publishedRevision.maximum_score,
            passing_score: publishedRevision.passing_score,
            maximum_attempts: publishedRevision.maximum_attempts,
            learning_objectives: publishedRevision.learning_objectives as Prisma.InputJsonValue,
            status: "DRAFT",
            created_by: context.userId,
            evaluation_config: {
              create: {
                evaluation_method: evaluationConfig.evaluation_method,
                configuration: evaluationConfig.configuration as Prisma.InputJsonValue,
                schema_version: evaluationConfig.schema_version,
              },
            },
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
          throw new ChallengeRevisionConflictError(
            "A revision already exists in this state. Reload the challenge and try again.",
          );
        }

        throw error;
      }
    })();

    // Record creation in the same transaction as the revision.
    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "CHALLENGE_REVISION_CREATED",
        entity_type: "CHALLENGE_REVISION",
        entity_id: revision.id,
        request_id: context.requestId,
        after_data: {
          challengeId,
          sourceRevisionId: publishedRevision.id,
          revisionId: revision.id,
          revisionNumber: revision.revision_number,
          categoryId: revision.category_id,
          title: revision.title,
          challengeType: revision.challenge_type,
          difficulty: revision.difficulty,
          status: revision.status,
        },
      },
    });

    return revision;
  });
}

export async function submitChallengeRevision(
  challengeId: string,
  revisionId: string,
  context: CreateChallengeContext,
  dependencies: ChallengeServiceDependencies,
) {
  return dependencies.prisma.$transaction(async (transaction) => {
    const challenge = await transaction.challenge.findUnique({
      where: {
        id: challengeId,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    if (!challenge || challenge.created_by !== context.userId) {
      throw new ChallengeRevisionNotFoundError();
    }

    if (challenge.archived_at !== null) {
      throw new ChallengeRevisionConflictError(
        "An archived challenge cannot be submitted for review.",
      );
    }

    const revision = await transaction.challengeRevision.findFirst({
      where: {
        id: revisionId,
        challenge_id: challengeId,
      },
      select: {
        id: true,
        challenge_id: true,
        revision_number: true,
        category_id: true,
        title: true,
        description: true,
        instructions: true,
        challenge_type: true,
        difficulty: true,
        maximum_score: true,
        passing_score: true,
        maximum_attempts: true,
        learning_objectives: true,
        status: true,
        submitted_at: true,
        updated_at: true,
      },
    });

    if (!revision) {
      throw new ChallengeRevisionNotFoundError();
    }

    if (revision.status !== "DRAFT" || revision.submitted_at !== null) {
      throw new ChallengeRevisionConflictError(
        "Only unsubmitted draft revisions can be submitted for review.",
      );
    }

    const submittedAt = new Date();

    // Compare-and-swap prevents submission against a revision
    // whose content or lifecycle state changed after it was read.
    const updateResult = await transaction.challengeRevision.updateMany({
      where: {
        id: revision.id,
        challenge_id: challengeId,
        revision_number: revision.revision_number,
        category_id: revision.category_id,
        title: revision.title,
        description: revision.description,
        instructions: revision.instructions,
        challenge_type: revision.challenge_type,
        difficulty: revision.difficulty,
        maximum_score: revision.maximum_score,
        passing_score: revision.passing_score,
        maximum_attempts: revision.maximum_attempts,
        learning_objectives: {
          equals: revision.learning_objectives as Prisma.InputJsonValue,
        },
        status: "DRAFT",
        submitted_at: null,
        updated_at: revision.updated_at,
      },
      data: {
        status: "PENDING_REVIEW",
        submitted_at: submittedAt,
      },
    });

    if (updateResult.count !== 1) {
      throw new ChallengeRevisionConflictError(
        "The revision changed before it could be submitted. Reload it and try again.",
      );
    }

    const submittedRevision = await transaction.challengeRevision.findUnique({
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
      throw new ChallengeRevisionNotFoundError();
    }

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "CHALLENGE_REVISION_SUBMITTED",
        entity_type: "CHALLENGE_REVISION",
        entity_id: revision.id,
        request_id: context.requestId,
        before_data: {
          revisionNumber: revision.revision_number,
          categoryId: revision.category_id,
          title: revision.title,
          description: revision.description,
          instructions: revision.instructions,
          challengeType: revision.challenge_type,
          difficulty: revision.difficulty,
          maximumScore: Number(revision.maximum_score),
          passingScore: Number(revision.passing_score),
          maximumAttempts: revision.maximum_attempts,
          learningObjectives: revision.learning_objectives,
          status: revision.status,
          submittedAt: null,
        },
        after_data: {
          revisionNumber: submittedRevision.revision_number,
          categoryId: submittedRevision.category_id,
          title: submittedRevision.title,
          description: submittedRevision.description,
          instructions: submittedRevision.instructions,
          challengeType: submittedRevision.challenge_type,
          difficulty: submittedRevision.difficulty,
          maximumScore: Number(submittedRevision.maximum_score),
          passingScore: Number(submittedRevision.passing_score),
          maximumAttempts: submittedRevision.maximum_attempts,
          learningObjectives: submittedRevision.learning_objectives,
          status: submittedRevision.status,
          submittedAt: submittedRevision.submitted_at?.toISOString() ?? null,
        },
      },
    });

    return submittedRevision;
  });
}

export async function listChallengeReviewQueue(
  input: ChallengePaginationInput,
  dependencies: ChallengeServiceDependencies,
) {
  const where = {
    status: "PENDING_REVIEW" as const,
    challenge: {
      is: {
        archived_at: null,
      },
    },
  };

  const [total, revisions] = await Promise.all([
    dependencies.prisma.challengeRevision.count({
      where,
    }),
    dependencies.prisma.challengeRevision.findMany({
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
        challenge_id: true,
        revision_number: true,
        title: true,
        description: true,
        instructions: true,
        challenge_type: true,
        difficulty: true,
        maximum_score: true,
        passing_score: true,
        maximum_attempts: true,
        learning_objectives: true,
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
        evaluation_config: {
          select: {
            evaluation_method: true,
            configuration: true,
            schema_version: true,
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

export async function listPublishedChallenges(
  input: ListPublishedChallengesInput,
  dependencies: ChallengeServiceDependencies,
) {
  const search =
    input.search === undefined
      ? undefined
      : normaliseRequiredText(input.search, "Search term", 100);

  const where: Prisma.ChallengeRevisionWhereInput = {
    status: "PUBLISHED",
    published_at: {
      not: null,
    },
    challenge: {
      is: {
        archived_at: null,
      },
    },
    category: {
      is: {
        is_active: true,
      },
    },
    ...(input.categoryId !== undefined
      ? {
          category_id: input.categoryId,
        }
      : {}),
    ...(input.difficulty !== undefined
      ? {
          difficulty: input.difficulty,
        }
      : {}),
    ...(input.challengeType !== undefined
      ? {
          challenge_type: input.challengeType,
        }
      : {}),
    ...(search !== undefined
      ? {
          OR: [
            {
              title: {
                contains: search,
                mode: "insensitive",
              },
            },
            {
              description: {
                contains: search,
                mode: "insensitive",
              },
            },
          ],
        }
      : {}),
  };

  const [total, challenges] = await Promise.all([
    dependencies.prisma.challengeRevision.count({
      where,
    }),
    dependencies.prisma.challengeRevision.findMany({
      where,
      orderBy: [
        {
          published_at: "desc",
        },
        {
          id: "asc",
        },
      ],
      skip: input.offset,
      take: input.limit,
      select: {
        id: true,
        challenge_id: true,
        revision_number: true,
        title: true,
        description: true,
        challenge_type: true,
        difficulty: true,
        maximum_score: true,
        passing_score: true,
        maximum_attempts: true,
        learning_objectives: true,
        published_at: true,
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    }),
  ]);

  return {
    challenges,
    total,
  };
}

export async function reviewChallengeRevision(
  challengeId: string,
  revisionId: string,
  input: ReviewChallengeRevisionInput,
  context: CreateChallengeContext,
  dependencies: ChallengeServiceDependencies,
) {
  const feedback = input.feedback?.trim() || null;

  if (input.decision !== "APPROVE" && feedback === null) {
    throw new InvalidChallengeInputError(
      "Feedback is required when rejecting a challenge revision or requesting changes.",
    );
  }

  return dependencies.prisma.$transaction(async (transaction) => {
    const revision = await transaction.challengeRevision.findFirst({
      where: {
        id: revisionId,
        challenge_id: challengeId,
      },
      select: {
        id: true,
        challenge_id: true,
        revision_number: true,
        category_id: true,
        title: true,
        description: true,
        instructions: true,
        challenge_type: true,
        difficulty: true,
        maximum_score: true,
        passing_score: true,
        maximum_attempts: true,
        learning_objectives: true,
        created_by: true,
        status: true,
        submitted_at: true,
        updated_at: true,
        challenge: {
          select: {
            created_by: true,
            archived_at: true,
          },
        },
      },
    });

    if (!revision) {
      throw new ChallengeRevisionNotFoundError();
    }

    if (revision.challenge.archived_at !== null) {
      throw new ChallengeRevisionConflictError("An archived challenge cannot be reviewed.");
    }

    if (
      revision.created_by === context.userId ||
      revision.challenge.created_by === context.userId
    ) {
      throw new ChallengeRevisionConflictError(
        "A reviewer cannot review their own challenge submission.",
      );
    }

    if (revision.status !== "PENDING_REVIEW") {
      throw new ChallengeRevisionConflictError(
        "Only challenge revisions pending review can receive a review decision.",
      );
    }

    const newStatus =
      input.decision === "APPROVE"
        ? "APPROVED"
        : input.decision === "REQUEST_CHANGES"
          ? "CHANGES_REQUESTED"
          : "REJECTED";

    // Compare-and-swap prevents multiple reviewers from deciding
    // the same revision using an outdated database snapshot.
    const updateResult = await transaction.challengeRevision.updateMany({
      where: {
        id: revision.id,
        challenge_id: challengeId,
        revision_number: revision.revision_number,
        category_id: revision.category_id,
        title: revision.title,
        description: revision.description,
        instructions: revision.instructions,
        challenge_type: revision.challenge_type,
        difficulty: revision.difficulty,
        maximum_score: revision.maximum_score,
        passing_score: revision.passing_score,
        maximum_attempts: revision.maximum_attempts,
        learning_objectives: {
          equals: revision.learning_objectives as Prisma.InputJsonValue,
        },
        status: "PENDING_REVIEW",
        submitted_at: revision.submitted_at,
        updated_at: revision.updated_at,
      },
      data: {
        status: newStatus,
      },
    });

    if (updateResult.count !== 1) {
      throw new ChallengeRevisionConflictError(
        "The revision changed before the review decision was saved. Reload it and try again.",
      );
    }

    const reviewedRevision = await transaction.challengeRevision.findUnique({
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
      throw new ChallengeRevisionNotFoundError();
    }

    const review = await transaction.challengeReview.create({
      data: {
        challenge_revision_id: revision.id,
        reviewer_id: context.userId,
        decision: input.decision,
        feedback,
      },
    });

    await transaction.auditLog.create({
      data: {
        actor_user_id: context.userId,
        actor_role_snapshot: context.actorRoleSnapshot,
        action: "CHALLENGE_REVISION_REVIEWED",
        entity_type: "CHALLENGE_REVISION",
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

export async function publishChallengeRevision(
  challengeId: string,
  revisionId: string,
  context: CreateChallengeContext,
  dependencies: ChallengeServiceDependencies,
) {
  try {
    return await dependencies.prisma.$transaction(async (transaction) => {
      const challenge = await transaction.challenge.findUnique({
        where: {
          id: challengeId,
        },
        select: {
          id: true,
          archived_at: true,
        },
      });

      if (!challenge) {
        throw new ChallengeRevisionNotFoundError();
      }

      if (challenge.archived_at !== null) {
        throw new ChallengeRevisionConflictError("An archived challenge cannot be published.");
      }

      const revision = await transaction.challengeRevision.findFirst({
        where: {
          id: revisionId,
          challenge_id: challengeId,
        },
        select: {
          id: true,
          challenge_id: true,
          revision_number: true,
          category_id: true,
          title: true,
          description: true,
          instructions: true,
          challenge_type: true,
          difficulty: true,
          maximum_score: true,
          passing_score: true,
          maximum_attempts: true,
          learning_objectives: true,
          status: true,
          submitted_at: true,
          published_at: true,
          updated_at: true,
        },
      });

      if (!revision) {
        throw new ChallengeRevisionNotFoundError();
      }

      if (revision.status !== "APPROVED" || revision.published_at !== null) {
        throw new ChallengeRevisionConflictError(
          "Only approved, unpublished revisions can be published.",
        );
      }

      const previousPublishedRevision = await transaction.challengeRevision.findFirst({
        where: {
          challenge_id: challengeId,
          status: "PUBLISHED",
        },
        orderBy: {
          revision_number: "desc",
        },
        select: {
          id: true,
          revision_number: true,
          published_at: true,
        },
      });

      if (previousPublishedRevision) {
        const supersedeResult = await transaction.challengeRevision.updateMany({
          where: {
            id: previousPublishedRevision.id,
            challenge_id: challengeId,
            status: "PUBLISHED",
            published_at: previousPublishedRevision.published_at,
          },
          data: {
            status: "SUPERSEDED",
          },
        });

        if (supersedeResult.count !== 1) {
          throw new ChallengeRevisionConflictError(
            "The currently published revision changed during publication. Reload the challenge and try again.",
          );
        }
      }

      const publishedAt = new Date();

      const publishResult = await transaction.challengeRevision.updateMany({
        where: {
          id: revision.id,
          challenge_id: challengeId,
          revision_number: revision.revision_number,
          category_id: revision.category_id,
          title: revision.title,
          description: revision.description,
          instructions: revision.instructions,
          challenge_type: revision.challenge_type,
          difficulty: revision.difficulty,
          maximum_score: revision.maximum_score,
          passing_score: revision.passing_score,
          maximum_attempts: revision.maximum_attempts,
          learning_objectives: {
            equals: revision.learning_objectives as Prisma.InputJsonValue,
          },
          status: "APPROVED",
          submitted_at: revision.submitted_at,
          published_at: null,
          updated_at: revision.updated_at,
        },
        data: {
          status: "PUBLISHED",
          published_at: publishedAt,
        },
      });

      if (publishResult.count !== 1) {
        throw new ChallengeRevisionConflictError(
          "The approved revision changed before it could be published. Reload the challenge and try again.",
        );
      }

      const publishedRevision = await transaction.challengeRevision.findUnique({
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
        throw new ChallengeRevisionNotFoundError();
      }

      await transaction.auditLog.create({
        data: {
          actor_user_id: context.userId,
          actor_role_snapshot: context.actorRoleSnapshot,
          action: "CHALLENGE_REVISION_PUBLISHED",
          entity_type: "CHALLENGE_REVISION",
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
  } catch (error) {
    // The partial unique index allows only one published revision
    // per challenge. Convert a concurrent publication violation
    // into a domain conflict rather than an HTTP 500.
    if (isUniqueConstraintViolation(error)) {
      throw new ChallengeRevisionConflictError(
        "Another revision was published concurrently. Reload the challenge and try again.",
      );
    }

    throw error;
  }
}
