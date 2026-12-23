import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  InvalidChallengeCategoryInputError,
  ChallengeCategoryNotFoundError,
  ChallengeCategorySlugConflictError,
} from "./category.errors.js";

export interface ChallengeCategoryServiceDependencies {
  prisma: PrismaClient;
}

export interface CreateChallengeCategoryInput {
  name: string;
  slug: string;
  description?: string | null;
}

export interface UpdateChallengeCategoryInput {
  name?: string;
  slug?: string;
  description?: string | null;
  is_active?: boolean;
}

export interface ListChallengeCategoriesInput {
  includeInactive?: boolean;
}

function hasPrismaErrorCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

function normaliseName(name: string): string {
  const normalised = name.trim();

  if (!normalised) {
    throw new InvalidChallengeCategoryInputError("Category name cannot be empty.");
  }

  return normalised;
}

function normaliseSlug(slug: string): string {
  const normalised = slug.trim();

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalised)) {
    throw new InvalidChallengeCategoryInputError(
      "Category slug must contain lowercase letters, numbers and single hyphens only.",
    );
  }

  return normalised;
}

function normaliseDescription(description: string | null | undefined): string | null {
  if (description == null) {
    return null;
  }

  return description.trim() || null;
}

export async function createChallengeCategory(
  input: CreateChallengeCategoryInput,
  dependencies: ChallengeCategoryServiceDependencies,
) {
  const data = {
    name: normaliseName(input.name),
    slug: normaliseSlug(input.slug),
    description: normaliseDescription(input.description),
  };

  try {
    return await dependencies.prisma.challengeCategory.create({
      data,
    });
  } catch (error) {
    if (hasPrismaErrorCode(error, "P2002")) {
      throw new ChallengeCategorySlugConflictError();
    }

    throw error;
  }
}

export async function listChallengeCategories(
  input: ListChallengeCategoriesInput,
  dependencies: ChallengeCategoryServiceDependencies,
) {
  return dependencies.prisma.challengeCategory.findMany({
    ...(!input.includeInactive && {
      where: {
        is_active: true,
      },
    }),
    orderBy: [{ name: "asc" }, { slug: "asc" }],
  });
}

export async function getChallengeCategoryById(
  id: string,
  dependencies: ChallengeCategoryServiceDependencies,
) {
  const category = await dependencies.prisma.challengeCategory.findUnique({
    where: {
      id,
    },
  });

  if (!category) {
    throw new ChallengeCategoryNotFoundError();
  }

  return category;
}

export async function updateChallengeCategory(
  id: string,
  input: UpdateChallengeCategoryInput,
  dependencies: ChallengeCategoryServiceDependencies,
) {
  const data: {
    name?: string;
    slug?: string;
    description?: string | null;
    is_active?: boolean;
  } = {};

  if (input.name !== undefined) {
    data.name = normaliseName(input.name);
  }

  if (input.slug !== undefined) {
    data.slug = normaliseSlug(input.slug);
  }

  if (input.description !== undefined) {
    data.description = normaliseDescription(input.description);
  }

  if (input.is_active !== undefined) {
    data.is_active = input.is_active;
  }

  try {
    return await dependencies.prisma.challengeCategory.update({
      where: {
        id,
      },
      data,
    });
  } catch (error) {
    if (hasPrismaErrorCode(error, "P2002")) {
      throw new ChallengeCategorySlugConflictError();
    }

    if (hasPrismaErrorCode(error, "P2025")) {
      throw new ChallengeCategoryNotFoundError();
    }

    throw error;
  }
}
