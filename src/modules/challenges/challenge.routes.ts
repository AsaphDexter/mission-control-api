import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { createChallenge, type CreateChallengeInput } from "./challenge.service.js";

import {
  ChallengeCategoryUnavailableError,
  InvalidChallengeInputError,
} from "./challenge.errors.js";

import { createChallengeSchema } from "./challenge.schemas.js";

type CreateChallengeBody = CreateChallengeInput;

function errorResponse(requestId: string, code: string, message: string) {
  return {
    error: {
      code,
      message,
      requestId,
    },
  };
}

function validationErrorResponse(requestId: string) {
  return errorResponse(
    requestId,
    "VALIDATION_ERROR",
    "The challenge request contains invalid or missing fields.",
  );
}

function handleChallengeError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  if (error instanceof ChallengeCategoryUnavailableError) {
    return reply
      .code(422)
      .send(errorResponse(request.id, "CHALLENGE_CATEGORY_UNAVAILABLE", error.message));
  }

  if (error instanceof InvalidChallengeInputError) {
    return reply.code(400).send(errorResponse(request.id, "VALIDATION_ERROR", error.message));
  }

  request.log.error({ err: error }, "Challenge operation failed.");

  return reply
    .code(500)
    .send(
      errorResponse(
        request.id,
        "INTERNAL_SERVER_ERROR",
        "An unexpected error occurred while processing the challenge.",
      ),
    );
}

export async function challengeRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: CreateChallengeBody }>(
    "/api/v1/challenges",
    {
      preHandler: [app.authenticate, app.authorize("challenges.create")],
      schema: createChallengeSchema,
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply.code(400).send(validationErrorResponse(request.id));
      }

      const authenticatedUser = request.authenticatedUser;

      if (!authenticatedUser) {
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

      try {
        const actorRoleSnapshot = authenticatedUser.roles.includes("ADMINISTRATOR")
          ? "ADMINISTRATOR"
          : authenticatedUser.roles.includes("CONTRIBUTOR")
            ? "CONTRIBUTOR"
            : null;

        const input: CreateChallengeInput = request.body;

        const result = await createChallenge(
          input,
          {
            userId: authenticatedUser.id,
            actorRoleSnapshot,
            requestId: request.id,
          },
          {
            prisma: app.prisma,
          },
        );

        return reply.code(201).send({
          data: {
            challenge: {
              id: result.challenge.id,
              createdAt: result.challenge.created_at.toISOString(),
              updatedAt: result.challenge.updated_at.toISOString(),
              archivedAt: result.challenge.archived_at?.toISOString() ?? null,
              revision: {
                id: result.revision.id,
                revisionNumber: result.revision.revision_number,
                category: {
                  id: result.revision.category.id,
                  name: result.revision.category.name,
                  slug: result.revision.category.slug,
                },
                title: result.revision.title,
                description: result.revision.description,
                instructions: result.revision.instructions,
                challengeType: result.revision.challenge_type,
                difficulty: result.revision.difficulty,
                maximumScore: Number(result.revision.maximum_score),
                passingScore: Number(result.revision.passing_score),
                maximumAttempts: result.revision.maximum_attempts,
                learningObjectives: result.revision.learning_objectives,
                status: result.revision.status,
                createdAt: result.revision.created_at.toISOString(),
                updatedAt: result.revision.updated_at.toISOString(),
              },
            },
          },
          meta: {
            requestId: request.id,
          },
        });
      } catch (error) {
        return handleChallengeError(error, request, reply);
      }
    },
  );
}
