import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  ChallengeCategoryUnavailableError,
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
