import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import {
  InvalidSubmissionInputError,
  SubmissionAttemptLimitExceededError,
  SubmissionChallengeNotFoundError,
  SubmissionConfigurationUnavailableError,
  SubmissionIdempotencyConflictError,
} from "./submission.errors.js";
import { createChallengeSubmissionSchema } from "./submission.schemas.js";
import {
  createChallengeSubmission,
  type CreateChallengeSubmissionInput,
} from "./submission.service.js";

interface ChallengeSubmissionParams {
  id: string;
  revisionId: string;
}

interface ChallengeSubmissionBody {
  response: Record<string, unknown>;
}

function errorResponse(requestId: string, code: string, message: string) {
  return {
    error: {
      code,
      message,
      requestId,
    },
  };
}

function handleSubmissionError(error: unknown, request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof InvalidSubmissionInputError) {
    return reply.code(400).send(errorResponse(request.id, "VALIDATION_ERROR", error.message));
  }

  if (error instanceof SubmissionChallengeNotFoundError) {
    return reply
      .code(404)
      .send(errorResponse(request.id, "PUBLISHED_CHALLENGE_NOT_FOUND", error.message));
  }

  if (error instanceof SubmissionConfigurationUnavailableError) {
    return reply
      .code(409)
      .send(errorResponse(request.id, "CHALLENGE_EVALUATION_UNAVAILABLE", error.message));
  }

  if (error instanceof SubmissionAttemptLimitExceededError) {
    return reply
      .code(409)
      .send(errorResponse(request.id, "SUBMISSION_ATTEMPT_LIMIT_EXCEEDED", error.message));
  }

  if (error instanceof SubmissionIdempotencyConflictError) {
    return reply.code(409).send(errorResponse(request.id, "IDEMPOTENCY_KEY_REUSED", error.message));
  }

  request.log.error({ err: error }, "Unhandled challenge submission route error.");

  return reply
    .code(500)
    .send(
      errorResponse(
        request.id,
        "INTERNAL_SERVER_ERROR",
        "An unexpected error occurred while processing the challenge submission.",
      ),
    );
}

export async function submissionRoutes(app: FastifyInstance) {
  app.post<{
    Params: ChallengeSubmissionParams;
    Body: ChallengeSubmissionBody;
  }>(
    "/api/v1/challenges/:id/revisions/:revisionId/submissions",
    {
      preHandler: [app.authenticate, app.authorize("submissions.create")],
      schema: createChallengeSubmissionSchema,
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply
          .code(400)
          .send(
            errorResponse(
              request.id,
              "VALIDATION_ERROR",
              "The submission request contains invalid or missing fields.",
            ),
          );
      }

      const user = request.authenticatedUser;

      if (!user) {
        return reply
          .code(401)
          .send(
            errorResponse(
              request.id,
              "UNAUTHENTICATED",
              "A valid authenticated session is required.",
            ),
          );
      }

      const idempotencyKey = request.headers["idempotency-key"];

      if (typeof idempotencyKey !== "string") {
        return reply
          .code(400)
          .send(
            errorResponse(
              request.id,
              "VALIDATION_ERROR",
              "A valid Idempotency-Key header is required.",
            ),
          );
      }

      try {
        const actorRoleSnapshot = user.roles.includes("ADMINISTRATOR")
          ? "ADMINISTRATOR"
          : user.roles.includes("CONTRIBUTOR")
            ? "CONTRIBUTOR"
            : null;

        const input: CreateChallengeSubmissionInput = {
          response: request.body.response as CreateChallengeSubmissionInput["response"],
        };

        const result = await createChallengeSubmission(
          request.params.id,
          request.params.revisionId,
          input,
          {
            userId: user.id,
            actorRoleSnapshot,
            requestId: request.id,
            idempotencyKey,
          },
          {
            prisma: app.prisma,
          },
        );

        return reply.code(result.replayed ? 200 : 201).send({
          data: {
            submission: {
              id: result.submission.id,
              challengeId: result.submission.challengeId,
              revisionId: result.submission.revisionId,
              attemptNumber: result.submission.attemptNumber,
              status: result.submission.status,
              submittedAt: result.submission.submittedAt.toISOString(),
            },
            attempts: result.attempts,
          },
          meta: {
            requestId: request.id,
            replayed: result.replayed,
          },
        });
      } catch (error) {
        return handleSubmissionError(error, request, reply);
      }
    },
  );
}
