import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import {
  createChallengeCategory,
  getChallengeCategoryById,
  listChallengeCategories,
  updateChallengeCategory,
  type CreateChallengeCategoryInput,
  type UpdateChallengeCategoryInput,
} from "./category.service.js";

import {
  InvalidChallengeCategoryInputError,
  ChallengeCategoryNotFoundError,
  ChallengeCategorySlugConflictError,
} from "./category.errors.js";

import {
  createChallengeCategorySchema,
  listChallengeCategoriesSchema,
  challengeCategoryIdSchema,
  updateChallengeCategorySchema,
} from "./category.schemas.js";

interface ListCategoriesQuery {
  includeInactive?: boolean;
}

interface CategoryIdParams {
  id: string;
}

interface CreateCategoryBody {
  name: string;
  slug: string;
  description?: string | null;
}

interface UpdateCategoryBody {
  name?: string;
  slug?: string;
  description?: string | null;
  isActive?: boolean;
}

interface ChallengeCategoryRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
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

function validationErrorResponse(requestId: string) {
  return errorResponse(
    requestId,
    "VALIDATION_ERROR",
    "The challenge category request contains invalid or missing fields.",
  );
}

function serialiseCategory(category: ChallengeCategoryRecord) {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description,
    isActive: category.is_active,
    createdAt: category.created_at.toISOString(),
    updatedAt: category.updated_at.toISOString(),
  };
}

function handleCategoryError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  if (error instanceof ChallengeCategorySlugConflictError) {
    return reply
      .code(409)
      .send(errorResponse(request.id, "CHALLENGE_CATEGORY_SLUG_CONFLICT", error.message));
  }

  if (error instanceof ChallengeCategoryNotFoundError) {
    return reply
      .code(404)
      .send(errorResponse(request.id, "CHALLENGE_CATEGORY_NOT_FOUND", error.message));
  }

  if (error instanceof InvalidChallengeCategoryInputError) {
    return reply.code(400).send(errorResponse(request.id, "VALIDATION_ERROR", error.message));
  }

  request.log.error({ err: error }, "Challenge category operation failed.");

  return reply
    .code(500)
    .send(
      errorResponse(
        request.id,
        "INTERNAL_SERVER_ERROR",
        "An unexpected error occurred while processing the challenge category.",
      ),
    );
}

async function authorizeCategoryRead(
  app: FastifyInstance,
  request: FastifyRequest<{ Querystring: ListCategoriesQuery }>,
  reply: FastifyReply,
): Promise<void> {
  if (request.validationError) {
    return;
  }

  const includeInactive = request.query.includeInactive === true;

  const guard = includeInactive
    ? app.authorize("challenges.categories.manage")
    : app.authorize(["challenges.read.published", "challenges.read.own", "challenges.read.all"], {
        mode: "any",
      });

  await guard(request, reply);
}

export async function challengeCategoryRoutes(app: FastifyInstance): Promise<void> {
  // Create a challenge category.
  app.post<{ Body: CreateCategoryBody }>(
    "/api/v1/challenge-categories",
    {
      preHandler: [app.authenticate, app.authorize("challenges.categories.manage")],
      schema: createChallengeCategorySchema,
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply.code(400).send(validationErrorResponse(request.id));
      }

      try {
        const input: CreateChallengeCategoryInput = request.body;

        const category = await createChallengeCategory(input, {
          prisma: app.prisma,
        });

        return reply.code(201).send({
          data: {
            category: serialiseCategory(category),
          },
          meta: {
            requestId: request.id,
          },
        });
      } catch (error) {
        return handleCategoryError(error, request, reply);
      }
    },
  );

  // List challenge categories.
  app.get<{ Querystring: ListCategoriesQuery }>(
    "/api/v1/challenge-categories",
    {
      preHandler: [
        app.authenticate,
        async (request, reply) => {
          await authorizeCategoryRead(app, request, reply);
        },
      ],
      schema: listChallengeCategoriesSchema,
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply.code(400).send(validationErrorResponse(request.id));
      }

      try {
        const categories = await listChallengeCategories(
          {
            includeInactive: request.query.includeInactive === true,
          },
          {
            prisma: app.prisma,
          },
        );

        return reply.code(200).send({
          data: {
            categories: categories.map(serialiseCategory),
          },
          meta: {
            requestId: request.id,
          },
        });
      } catch (error) {
        return handleCategoryError(error, request, reply);
      }
    },
  );

  // Retrieve a challenge category.
  app.get<{
    Params: CategoryIdParams;
    Querystring: ListCategoriesQuery;
  }>(
    "/api/v1/challenge-categories/:id",
    {
      preHandler: [
        app.authenticate,
        async (request, reply) => {
          await authorizeCategoryRead(app, request, reply);
        },
      ],
      schema: challengeCategoryIdSchema,
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply.code(400).send(validationErrorResponse(request.id));
      }

      try {
        const category = await getChallengeCategoryById(request.params.id, {
          prisma: app.prisma,
        });

        if (!category.is_active && request.query.includeInactive !== true) {
          throw new ChallengeCategoryNotFoundError();
        }

        return reply.code(200).send({
          data: {
            category: serialiseCategory(category),
          },
          meta: {
            requestId: request.id,
          },
        });
      } catch (error) {
        return handleCategoryError(error, request, reply);
      }
    },
  );

  // Update category details or change its active status.
  app.patch<{
    Params: CategoryIdParams;
    Body: UpdateCategoryBody;
  }>(
    "/api/v1/challenge-categories/:id",
    {
      preHandler: [app.authenticate, app.authorize("challenges.categories.manage")],
      schema: updateChallengeCategorySchema,
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply.code(400).send(validationErrorResponse(request.id));
      }

      try {
        const body = request.body;

        const input: UpdateChallengeCategoryInput = {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.slug !== undefined ? { slug: body.slug } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.isActive !== undefined ? { is_active: body.isActive } : {}),
        };

        const category = await updateChallengeCategory(request.params.id, input, {
          prisma: app.prisma,
        });

        return reply.code(200).send({
          data: {
            category: serialiseCategory(category),
          },
          meta: {
            requestId: request.id,
          },
        });
      } catch (error) {
        return handleCategoryError(error, request, reply);
      }
    },
  );
}
