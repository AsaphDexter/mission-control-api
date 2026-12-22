import { createHash } from "node:crypto";

import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import {
  InvalidSubmissionInputError,
  SubmissionAttemptLimitExceededError,
  SubmissionChallengeNotFoundError,
  SubmissionConfigurationUnavailableError,
  SubmissionIdempotencyConflictError,
} from "./submission.errors.js";

export interface CreateChallengeSubmissionInput {
  response: Prisma.InputJsonObject;
}

export interface CreateChallengeSubmissionContext {
  userId: string;
  actorRoleSnapshot: string | null;
  requestId: string;
  idempotencyKey: string;
}

export interface SubmissionServiceDependencies {
  prisma: PrismaClient;
}

const SUBMISSION_SELECT = {
  id: true,
  challenge_revision_id: true,
  attempt_number: true,
  status: true,
  submitted_at: true,
  created_at: true,
} satisfies Prisma.ChallengeSubmissionSelect;

const IDEMPOTENCY_SUBMISSION_SELECT = {
  ...SUBMISSION_SELECT,
  request_hash: true,
} satisfies Prisma.ChallengeSubmissionSelect;

function normaliseResponse(response: Prisma.InputJsonObject): Prisma.InputJsonObject {
  if (
    response === null ||
    typeof response !== "object" ||
    Array.isArray(response) ||
    Object.keys(response).length === 0
  ) {
    throw new InvalidSubmissionInputError("The response must be a non-empty JSON object.");
  }

  return response;
}

/**
- Serialises JSON objects deterministically so that property ordering
- does not cause different request hashes for equivalent payloads.
 */
function canonicaliseJson(value: unknown): string {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    const serialised = JSON.stringify(value);

    if (serialised === undefined) {
      throw new InvalidSubmissionInputError("The response contains invalid JSON.");
    }

    return serialised;
  }

  if (Array.isArray(value)) {
    return `[${value.map(canonicaliseJson).join(",")}]`;
  }

  if (typeof value === "object") {
    const entries = Object.entries(value).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    );

    return `{${entries
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicaliseJson(entry)}`)
      .join(",")}}`;
  }

  throw new InvalidSubmissionInputError("The response must contain valid JSON values.");
}

function createRequestHash(
  challengeId: string,
  revisionId: string,
  response: Prisma.InputJsonObject,
): string {
  const canonicalRequest = [challengeId, revisionId, canonicaliseJson(response)].join("\n");

  return createHash("sha256").update(canonicalRequest).digest("hex");
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

type SubmissionTransactionClient = Pick<
  Prisma.TransactionClient,
  "challengeSubmission" | "challengeRevision" | "userChallengeAttempt"
>;

async function findIdempotentSubmission(
  client: SubmissionTransactionClient,
  challengeId: string,
  context: CreateChallengeSubmissionContext,
  requestHash: string,
) {
  const existing = await client.challengeSubmission.findUnique({
    where: {
      user_id_idempotency_key: {
        user_id: context.userId,
        idempotency_key: context.idempotencyKey,
      },
    },
    select: IDEMPOTENCY_SUBMISSION_SELECT,
  });

  if (!existing) {
    return null;
  }

  if (existing.request_hash !== requestHash) {
    throw new SubmissionIdempotencyConflictError();
  }

  const [revision, attemptCounter] = await Promise.all([
    client.challengeRevision.findUnique({
      where: {
        id: existing.challenge_revision_id,
      },
      select: {
        maximum_attempts: true,
      },
    }),
    client.userChallengeAttempt.findUnique({
      where: {
        user_id_challenge_revision_id: {
          user_id: context.userId,
          challenge_revision_id: existing.challenge_revision_id,
        },
      },
      select: {
        attempts_used: true,
      },
    }),
  ]);

  if (!revision || !attemptCounter) {
    throw new Error(
      "Submission integrity error: its challenge revision or attempt counter is missing.",
    );
  }

  return {
    submission: {
      id: existing.id,
      challengeId,
      revisionId: existing.challenge_revision_id,
      attemptNumber: existing.attempt_number,
      status: existing.status,
      submittedAt: existing.submitted_at,
      createdAt: existing.created_at,
    },
    attempts: {
      used: attemptCounter.attempts_used,
      maximum: revision.maximum_attempts,
      remaining: Math.max(0, revision.maximum_attempts - attemptCounter.attempts_used),
    },
    replayed: true,
  };
}

export async function createChallengeSubmission(
  challengeId: string,
  revisionId: string,
  input: CreateChallengeSubmissionInput,
  context: CreateChallengeSubmissionContext,
  dependencies: SubmissionServiceDependencies,
) {
  const response = normaliseResponse(input.response);
  const idempotencyKey = context.idempotencyKey.trim();

  if (!idempotencyKey || idempotencyKey.length > 128) {
    throw new InvalidSubmissionInputError(
      "The Idempotency-Key header must contain between 1 and 128 characters.",
    );
  }

  const normalisedContext = {
    ...context,
    idempotencyKey,
  };

  const requestHash = createRequestHash(challengeId, revisionId, response);

  try {
    return await dependencies.prisma.$transaction(async (transaction) => {
      // 1. Return an existing submission when this request is a valid retry.
      const replay = await findIdempotentSubmission(
        transaction,
        challengeId,
        normalisedContext,
        requestHash,
      );

      if (replay) {
        return replay;
      }

      // 2. Only currently published, non-archived challenges in active
      // categories can receive new submissions.
      const revision = await transaction.challengeRevision.findFirst({
        where: {
          id: revisionId,
          challenge_id: challengeId,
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
        },
        select: {
          id: true,
          maximum_attempts: true,
          evaluation_config: {
            select: {
              evaluation_method: true,
            },
          },
        },
      });

      if (!revision) {
        throw new SubmissionChallengeNotFoundError();
      }

      if (!revision.evaluation_config) {
        throw new SubmissionConfigurationUnavailableError();
      }

      // 3. Ensure that the learner's attempt counter exists.
      await transaction.userChallengeAttempt.upsert({
        where: {
          user_id_challenge_revision_id: {
            user_id: context.userId,
            challenge_revision_id: revisionId,
          },
        },
        create: {
          user_id: context.userId,
          challenge_revision_id: revisionId,
          attempts_used: 0,
        },
        update: {},
        select: {
          attempts_used: true,
        },
      });

      // 4. Atomically reserve an attempt only if the learner is below
      // the configured maximum. PostgreSQL serialises competing row updates.
      const reservation = await transaction.userChallengeAttempt.updateMany({
        where: {
          user_id: context.userId,
          challenge_revision_id: revisionId,
          attempts_used: {
            lt: revision.maximum_attempts,
          },
        },
        data: {
          attempts_used: {
            increment: 1,
          },
        },
      });

      if (reservation.count !== 1) {
        throw new SubmissionAttemptLimitExceededError();
      }

      // The row remains locked until this transaction commits or rolls back.
      const attemptCounter = await transaction.userChallengeAttempt.findUnique({
        where: {
          user_id_challenge_revision_id: {
            user_id: context.userId,
            challenge_revision_id: revisionId,
          },
        },
        select: {
          attempts_used: true,
        },
      });

      if (!attemptCounter) {
        throw new Error("The challenge attempt counter could not be retrieved.");
      }

      // 5. Manual submissions enter the review queue.
      // Automatic submissions are received for the evaluation workflow.
      const status =
        revision.evaluation_config.evaluation_method === "MANUAL" ? "PENDING_REVIEW" : "RECEIVED";

      const submission = await transaction.challengeSubmission.create({
        data: {
          user_id: context.userId,
          challenge_revision_id: revisionId,
          attempt_number: attemptCounter.attempts_used,
          idempotency_key: idempotencyKey,
          request_hash: requestHash,
          response_payload: response,
          status,
        },
        select: SUBMISSION_SELECT,
      });

      // 6. Audit the submission without copying the learner's answer
      // into the audit log.
      await transaction.auditLog.create({
        data: {
          actor_user_id: context.userId,
          actor_role_snapshot: context.actorRoleSnapshot,
          action: "CHALLENGE_SUBMISSION_CREATED",
          entity_type: "CHALLENGE_SUBMISSION",
          entity_id: submission.id,
          request_id: context.requestId,
          after_data: {
            challengeId,
            revisionId,
            submissionId: submission.id,
            attemptNumber: submission.attempt_number,
            maximumAttempts: revision.maximum_attempts,
            status: submission.status,
            evaluationMethod: revision.evaluation_config.evaluation_method,
          },
        },
      });

      return {
        submission: {
          id: submission.id,
          challengeId,
          revisionId: submission.challenge_revision_id,
          attemptNumber: submission.attempt_number,
          status: submission.status,
          submittedAt: submission.submitted_at,
          createdAt: submission.created_at,
        },
        attempts: {
          used: attemptCounter.attempts_used,
          maximum: revision.maximum_attempts,
          remaining: revision.maximum_attempts - attemptCounter.attempts_used,
        },
        replayed: false,
      };
    });
  } catch (error) {
    // Concurrent requests with the same idempotency key can both initially
    // observe no existing record. The unique constraint decides the winner.
    // A losing request must retrieve and replay the committed winner instead.
    if (
      !isUniqueConstraintViolation(error) &&
      !(error instanceof SubmissionAttemptLimitExceededError)
    ) {
      throw error;
    }

    const replay = await findIdempotentSubmission(
      dependencies.prisma,
      challengeId,
      normalisedContext,
      requestHash,
    );

    if (replay) {
      return replay;
    }

    throw error;
  }
}
