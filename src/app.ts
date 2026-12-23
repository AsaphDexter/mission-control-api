import Fastify, { type FastifyServerOptions } from "fastify";
import rateLimit from "@fastify/rate-limit";
import type { PrismaClient } from "./generated/prisma/client.js";
import { healthRoutes } from "./modules/health/health.routes.js";
import { registerDatabase } from "./plugins/database.plugin.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { registerAuthentication } from "./plugins/authentication.plugin.js";
import type { PasswordResetEmailSender } from "./modules/auth/password-reset-request.service.js";
import { registerAuthorization } from "./plugins/authorization.plugin.js";
import { resourceCategoryRoutes } from "./modules/resources/category.routes.js";
import { challengeCategoryRoutes } from "./modules/challenges/category.routes.js";
import { challengeRoutes } from "./modules/challenges/challenge.routes.js";
import { resourceRoutes } from "./modules/resources/resource.routes.js";
import { submissionRoutes } from "./modules/submissions/submission.routes.js";

type AppOptions = Pick<FastifyServerOptions, "logger"> & {
  prisma: PrismaClient;
  sendPasswordResetEmail?: PasswordResetEmailSender;
};

export function buildApp(options: AppOptions) {
  const { prisma, sendPasswordResetEmail, ...fastifyOptions } = options;

  const app = Fastify({
    ajv: {
      customOptions: {
        removeAdditional: false,
      },
    },
    logger: {
      level: process.env.LOG_LEVEL ?? "info",
    },
    ...fastifyOptions,
  });

  registerDatabase(app, prisma);
  registerAuthentication(app);
  registerAuthorization(app);

  // Register rate limiting before routes so route-level limits are applied.
  app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (request, context) => ({
      statusCode: context.statusCode,
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests. Please try again later.",
        requestId: request.id,
      },
    }),
  });

  app.register(healthRoutes);
  app.register(authRoutes, {
    sendPasswordResetEmail,
  });
  app.register(resourceCategoryRoutes);
  app.register(challengeCategoryRoutes);
  app.register(challengeRoutes);
  app.register(submissionRoutes);
  app.register(resourceRoutes);

  return app;
}
