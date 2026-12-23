import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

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
  listChallengeReviewQueueSchema,
  listPublishedChallengesSchema,
  publishChallengeRevisionSchema,
  reviewChallengeRevisionSchema,
  submitChallengeRevisionSchema,
  updateChallengeRevisionSchema,
} from "./challenge.schemas.js";
import {
  createChallenge,
  createChallengeRevision,
  getChallengeById,
  listChallengeReviewQueue,
  listPublishedChallenges,
  publishChallengeRevision,
  reviewChallengeRevision,
  submitChallengeRevision,
  updateChallengeRevision,
  type ChallengePaginationInput,
  type ChallengeTypeValue,
  type CreateChallengeInput,
  type DifficultyLevelValue,
  type ListPublishedChallengesInput,
  type ReviewChallengeRevisionInput,
  type UpdateChallengeRevisionInput,
} from "./challenge.service.js";

interface ChallengeIdParams {
  id: string;
}

interface ChallengeRevisionParams {
  id: string;
  revisionId: string;
}

interface ChallengeReviewQueueQuery {
  limit?: number;
  offset?: number;
}

interface PublishedChallengesQuery {
  limit?: number;
  offset?: number;
  search?: string;
  categoryId?: string;
  difficulty?: DifficultyLevelValue;
  challengeType?: ChallengeTypeValue;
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

function validationErrorResponse(
  requestId: string,
  message = "The challenge request contains invalid or missing fields.",
) {
  return errorResponse(requestId, "VALIDATION_ERROR", message);
}

function handleChallengeError(error: unknown, request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof InvalidChallengeInputError) {
    return reply.code(400).send(validationErrorResponse(request.id, error.message));
  }

  if (error instanceof ChallengeNotFoundError) {
    return reply.code(404).send(errorResponse(request.id, "CHALLENGE_NOT_FOUND", error.message));
  }

  if (error instanceof ChallengeRevisionNotFoundError) {
    return reply
      .code(404)
      .send(errorResponse(request.id, "CHALLENGE_REVISION_NOT_FOUND", error.message));
  }

  if (error instanceof ChallengeCategoryUnavailableError) {
    return reply
      .code(422)
      .send(errorResponse(request.id, "CHALLENGE_CATEGORY_UNAVAILABLE", error.message));
  }

  if (error instanceof ChallengeRevisionConflictError) {
    return reply
      .code(409)
      .send(errorResponse(request.id, "CHALLENGE_REVISION_CONFLICT", error.message));
  }

  request.log.error({ err: error }, "Unhandled challenge route error.");

  return reply
    .code(500)
    .send(
      errorResponse(
        request.id,
        "INTERNAL_SERVER_ERROR",
        "An unexpected error occurred while processing the challenge request.",
      ),
    );
}

export async function challengeRoutes(app: FastifyInstance) {
  app.get<{ Querystring: PublishedChallengesQuery }>(
    "/api/v1/challenges",
    {
      preHandler: [app.authenticate, app.authorize("challenges.read.published")],
      schema: listPublishedChallengesSchema,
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
        const input: ListPublishedChallengesInput = {
          limit: request.query.limit ?? 20,
          offset: request.query.offset ?? 0,
          ...(request.query.search !== undefined ? { search: request.query.search } : {}),
          ...(request.query.categoryId !== undefined
            ? { categoryId: request.query.categoryId }
            : {}),
          ...(request.query.difficulty !== undefined
            ? { difficulty: request.query.difficulty }
            : {}),
          ...(request.query.challengeType !== undefined
            ? { challengeType: request.query.challengeType }
            : {}),
        };

        const result = await listPublishedChallenges(input, {
          prisma: app.prisma,
        });

        return reply.code(200).send({
          data: {
            challenges: result.challenges.map((challenge) => ({
              id: challenge.challenge_id,
              revisionId: challenge.id,
              revisionNumber: challenge.revision_number,
              category: challenge.category,
              title: challenge.title,
              description: challenge.description,
              challengeType: challenge.challenge_type,
              difficulty: challenge.difficulty,
              maximumScore: Number(challenge.maximum_score),
              passingScore: Number(challenge.passing_score),
              maximumAttempts: challenge.maximum_attempts,
              learningObjectives: challenge.learning_objectives,
              publishedAt: challenge.published_at?.toISOString() ?? null,
            })),
          },
          meta: {
            requestId: request.id,
            pagination: {
              limit: input.limit,
              offset: input.offset,
              total: result.total,
            },
          },
        });
      } catch (error) {
        return handleChallengeError(error, request, reply);
      }
    },
  );

  app.get<{ Querystring: ChallengeReviewQueueQuery }>(
    "/api/v1/challenges/review-queue",
    {
      preHandler: [app.authenticate, app.authorize("challenges.review")],
      schema: listChallengeReviewQueueSchema,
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
        const pagination: ChallengePaginationInput = {
          limit: request.query.limit ?? 20,
          offset: request.query.offset ?? 0,
        };

        const result = await listChallengeReviewQueue(pagination, {
          prisma: app.prisma,
        });

        return reply.code(200).send({
          data: {
            revisions: result.revisions.map((revision) => ({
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
              createdAt: revision.created_at.toISOString(),
              updatedAt: revision.updated_at.toISOString(),
              author: {
                id: revision.author.id,
                firstName: revision.author.first_name,
                lastName: revision.author.last_name,
                displayName: revision.author.display_name,
              },
              evaluationConfig: revision.evaluation_config
                ? {
                    evaluationMethod: revision.evaluation_config.evaluation_method,
                    configuration: revision.evaluation_config.configuration,
                    schemaVersion: revision.evaluation_config.schema_version,
                  }
                : null,
            })),
          },
          meta: {
            requestId: request.id,
            pagination: {
              limit: pagination.limit,
              offset: pagination.offset,
              total: result.total,
            },
          },
        });
      } catch (error) {
        return handleChallengeError(error, request, reply);
      }
    },
  );

  app.post<{ Body: CreateChallengeInput }>(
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

        const created = await createChallenge(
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

        return reply.code(201).send({
          data: {
            challenge: {
              id: created.challenge.id,
              createdAt: created.challenge.created_at.toISOString(),
              updatedAt: created.challenge.updated_at.toISOString(),
              archivedAt: created.challenge.archived_at?.toISOString() ?? null,
              revision: {
                id: created.revision.id,
                revisionNumber: created.revision.revision_number,
                category: created.revision.category,
                title: created.revision.title,
                description: created.revision.description,
                instructions: created.revision.instructions,
                challengeType: created.revision.challenge_type,
                difficulty: created.revision.difficulty,
                maximumScore: Number(created.revision.maximum_score),
                passingScore: Number(created.revision.passing_score),
                maximumAttempts: created.revision.maximum_attempts,
                learningObjectives: created.revision.learning_objectives,
                status: created.revision.status,
                createdAt: created.revision.created_at.toISOString(),
                updatedAt: created.revision.updated_at.toISOString(),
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
              createdBy: challenge.created_by,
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

  app.patch<{ Params: ChallengeRevisionParams; Body: UpdateChallengeRevisionInput }>(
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

  app.post<{ Params: ChallengeRevisionParams }>(
    "/api/v1/challenges/:id/revisions/:revisionId/submit",
    {
      preHandler: [app.authenticate, app.authorize("challenges.submit.own")],
      schema: submitChallengeRevisionSchema,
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

        const revision = await submitChallengeRevision(
          request.params.id,
          request.params.revisionId,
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

  app.post<{
    Params: ChallengeRevisionParams;
    Body: ReviewChallengeRevisionInput;
  }>(
    "/api/v1/challenges/:id/revisions/:revisionId/review",
    {
      preHandler: [app.authenticate, app.authorize("challenges.review")],
      schema: reviewChallengeRevisionSchema,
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

        const result = await reviewChallengeRevision(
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
              id: result.revision.id,
              challengeId: result.revision.challenge_id,
              revisionNumber: result.revision.revision_number,
              category: result.revision.category,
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
              submittedAt: result.revision.submitted_at?.toISOString() ?? null,
              publishedAt: result.revision.published_at?.toISOString() ?? null,
              createdAt: result.revision.created_at.toISOString(),
              updatedAt: result.revision.updated_at.toISOString(),
            },
            review: {
              id: result.review.id,
              decision: result.review.decision,
              feedback: result.review.feedback,
              createdAt: result.review.created_at.toISOString(),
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

  app.post<{ Params: ChallengeRevisionParams }>(
    "/api/v1/challenges/:id/revisions/:revisionId/publish",
    {
      preHandler: [app.authenticate, app.authorize("challenges.publish")],
      schema: publishChallengeRevisionSchema,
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

        const result = await publishChallengeRevision(
          request.params.id,
          request.params.revisionId,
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
              id: result.revision.id,
              challengeId: result.revision.challenge_id,
              revisionNumber: result.revision.revision_number,
              category: result.revision.category,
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
              submittedAt: result.revision.submitted_at?.toISOString() ?? null,
              publishedAt: result.revision.published_at?.toISOString() ?? null,
              createdAt: result.revision.created_at.toISOString(),
              updatedAt: result.revision.updated_at.toISOString(),
            },
            supersededRevision: result.supersededRevision
              ? {
                  id: result.supersededRevision.id,
                  revisionNumber: result.supersededRevision.revision_number,
                  status: result.supersededRevision.status,
                  publishedAt: result.supersededRevision.published_at?.toISOString() ?? null,
                }
              : null,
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
