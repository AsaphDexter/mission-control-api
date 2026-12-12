import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import {
  createChallenge,
  createChallengeRevision,
  getChallengeById,
  updateChallengeRevision,
  type CreateChallengeInput,
  type UpdateChallengeRevisionInput,
} from "./challenge.service.js";

import { userHasPermissions } from "../authorization/authorization.service.js";

import {
  ChallengeCategoryUnavailableError,
  ChallengeNotFoundError,
  ChallengeRevisionConflictError,
  ChallengeRevisionNotFoundError,
  InvalidChallengeInputError,
} from "./challenge.errors.js";

import {
  challengeIdSchema,
  createChallengeSchema,
  updateChallengeRevisionSchema,
} from "./challenge.schemas.js";

type CreateChallengeBody = CreateChallengeInput;

interface ChallengeIdParams {
  id: string;
}

interface ChallengeRevisionParams {
  id: string;
  revisionId: string;
}

type UpdateChallengeRevisionBody = UpdateChallengeRevisionInput;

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

  if (error instanceof ChallengeNotFoundError) {
    return reply.code(404).send(errorResponse(request.id, "CHALLENGE_NOT_FOUND", error.message));
  }

  if (error instanceof ChallengeRevisionNotFoundError) {
    return reply
      .code(404)
      .send(errorResponse(request.id, "CHALLENGE_REVISION_NOT_FOUND", error.message));
  }

  if (error instanceof ChallengeRevisionConflictError) {
    return reply
      .code(409)
      .send(errorResponse(request.id, "CHALLENGE_REVISION_CONFLICT", error.message));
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

  app.get<{ Params: ChallengeIdParams }>(
    "/api/v1/challenges/:id",
    {
      preHandler: [
        app.authenticate,
        app.authorize(["challenges.read.published", "challenges.read.own", "challenges.read.all"], {
          mode: "any",
        }),
      ],
      schema: challengeIdSchema,
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply.code(400).send(validationErrorResponse(request.id));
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

      try {
        const [canReadOwn, canReadAll] = await Promise.all([
          userHasPermissions(user.id, ["challenges.read.own"], {
            prisma: app.prisma,
          }),
          userHasPermissions(user.id, ["challenges.read.all"], {
            prisma: app.prisma,
          }),
        ]);

        const challenge = await getChallengeById(
          request.params.id,
          {
            userId: user.id,
            canReadOwn,
            canReadAll,
          },
          {
            prisma: app.prisma,
          },
        );

        return reply.code(200).send({
          data: {
            challenge: {
              id: challenge.id,
              createdAt: challenge.created_at.toISOString(),
              updatedAt: challenge.updated_at.toISOString(),
              archivedAt: challenge.archived_at?.toISOString() ?? null,
              revisions: challenge.revisions.map((revision) => ({
                id: revision.id,
                revisionNumber: revision.revision_number,
                category: revision.category,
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
                submittedAt: revision.submitted_at?.toISOString() ?? null,
                publishedAt: revision.published_at?.toISOString() ?? null,
                createdAt: revision.created_at.toISOString(),
                updatedAt: revision.updated_at.toISOString(),
              })),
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

  app.post<{ Params: ChallengeIdParams }>(
    "/api/v1/challenges/:id/revisions",
    {
      preHandler: [app.authenticate, app.authorize("challenges.update.own")],
      schema: challengeIdSchema,
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply.code(400).send(validationErrorResponse(request.id));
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

      try {
        const actorRoleSnapshot = user.roles.includes("ADMINISTRATOR")
          ? "ADMINISTRATOR"
          : user.roles.includes("CONTRIBUTOR")
            ? "CONTRIBUTOR"
            : null;

        const revision = await createChallengeRevision(
          request.params.id,
          {
            userId: user.id,
            actorRoleSnapshot,
            requestId: request.id,
          },
          {
            prisma: app.prisma,
          },
        );

        return reply.code(201).send({
          data: {
            revision: {
              id: revision.id,
              challengeId: revision.challenge_id,
              revisionNumber: revision.revision_number,
              category: revision.category,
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
              submittedAt: revision.submitted_at?.toISOString() ?? null,
              publishedAt: revision.published_at?.toISOString() ?? null,
              createdAt: revision.created_at.toISOString(),
              updatedAt: revision.updated_at.toISOString(),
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

  app.patch<{
    Params: ChallengeRevisionParams;
    Body: UpdateChallengeRevisionBody;
  }>(
    "/api/v1/challenges/:id/revisions/:revisionId",
    {
      preHandler: [app.authenticate, app.authorize("challenges.update.own")],
      schema: updateChallengeRevisionSchema,
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply.code(400).send(validationErrorResponse(request.id));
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

      try {
        const actorRoleSnapshot = user.roles.includes("ADMINISTRATOR")
          ? "ADMINISTRATOR"
          : user.roles.includes("CONTRIBUTOR")
            ? "CONTRIBUTOR"
            : null;

        const revision = await updateChallengeRevision(
          request.params.id,
          request.params.revisionId,
          request.body,
          {
            userId: user.id,
            actorRoleSnapshot,
            requestId: request.id,
          },
          {
            prisma: app.prisma,
          },
        );

        return reply.code(200).send({
          data: {
            revision: {
              id: revision.id,
              challengeId: revision.challenge_id,
              revisionNumber: revision.revision_number,
              category: revision.category,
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
              submittedAt: revision.submitted_at?.toISOString() ?? null,
              publishedAt: revision.published_at?.toISOString() ?? null,
              createdAt: revision.created_at.toISOString(),
              updatedAt: revision.updated_at.toISOString(),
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
