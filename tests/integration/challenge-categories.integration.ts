import { randomUUID } from "node:crypto";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { getPrismaClient } from "../../src/lib/prisma.js";
import {
  createChallengeCategory,
  getChallengeCategoryById,
  listChallengeCategories,
  updateChallengeCategory,
} from "../../src/modules/challenges/category.service.js";
import {
  ChallengeCategoryNotFoundError,
  ChallengeCategorySlugConflictError,
} from "../../src/modules/challenges/category.errors.js";

// These tests must only run against the disposable local integration database.
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required for PostgreSQL integration tests.");
}

const parsedDatabaseUrl = new URL(databaseUrl);

if (
  !["localhost", "127.0.0.1"].includes(parsedDatabaseUrl.hostname) ||
  parsedDatabaseUrl.pathname !== "/mission_control_test"
) {
  throw new Error(
    "Integration tests may only run against the disposable local mission_control_test database.",
  );
}

const prisma = getPrismaClient();

const dependencies = { prisma };

const createdCategoryIds: string[] = [];

afterEach(async () => {
  if (createdCategoryIds.length > 0) {
    await prisma.challengeCategory.deleteMany({
      where: {
        id: {
          in: createdCategoryIds,
        },
      },
    });

    createdCategoryIds.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function createCategory() {
  const category = await createChallengeCategory(
    {
      name: "API Testing",
      slug: `api-testing-${randomUUID()}`,
      description: "PostgreSQL integration test category.",
    },
    dependencies,
  );

  createdCategoryIds.push(category.id);

  return category;
}

describe("PostgreSQL challenge category management", () => {
  it("persists a new challenge category and its normalised values", async () => {
    const slug = `api-testing-${randomUUID()}`;

    const category = await createChallengeCategory(
      {
        name: "  API Testing  ",
        slug,
        description: "  Practical API testing challenges.  ",
      },
      dependencies,
    );

    createdCategoryIds.push(category.id);

    expect(category.name).toBe("API Testing");
    expect(category.slug).toBe(slug);
    expect(category.description).toBe("Practical API testing challenges.");
    expect(category.is_active).toBe(true);

    const persistedCategory = await prisma.challengeCategory.findUnique({
      where: {
        id: category.id,
      },
    });

    expect(persistedCategory).not.toBeNull();
    expect(persistedCategory).toMatchObject({
      id: category.id,
      name: "API Testing",
      slug,
      description: "Practical API testing challenges.",
      is_active: true,
    });
  });

  it("enforces slug uniqueness through the PostgreSQL unique index", async () => {
    const slug = `duplicate-category-${randomUUID()}`;

    const firstCategory = await createChallengeCategory(
      {
        name: "First Category",
        slug,
      },
      dependencies,
    );

    createdCategoryIds.push(firstCategory.id);

    await expect(
      createChallengeCategory(
        {
          name: "Second Category",
          slug,
        },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeCategorySlugConflictError);

    const matchingCategories = await prisma.challengeCategory.findMany({
      where: {
        slug,
      },
    });

    expect(matchingCategories).toHaveLength(1);
    expect(matchingCategories[0]?.id).toBe(firstCategory.id);
  });

  it("lists active categories by default and includes inactive categories when requested", async () => {
    const activeCategory = await createCategory();
    const inactiveCategory = await createCategory();

    await updateChallengeCategory(
      inactiveCategory.id,
      {
        is_active: false,
      },
      dependencies,
    );

    const activeCategories = await listChallengeCategories({}, dependencies);

    const allCategories = await listChallengeCategories(
      {
        includeInactive: true,
      },
      dependencies,
    );

    expect(activeCategories.some((category) => category.id === activeCategory.id)).toBe(true);
    expect(activeCategories.some((category) => category.id === inactiveCategory.id)).toBe(false);

    expect(allCategories.some((category) => category.id === activeCategory.id)).toBe(true);
    expect(allCategories.some((category) => category.id === inactiveCategory.id)).toBe(true);
  });

  it("retrieves an existing category from PostgreSQL", async () => {
    const category = await createCategory();

    const result = await getChallengeCategoryById(category.id, dependencies);

    expect(result).toMatchObject({
      id: category.id,
      name: category.name,
      slug: category.slug,
    });
  });

  it("returns a not-found error when retrieving a nonexistent category", async () => {
    await expect(
      getChallengeCategoryById("00000000-0000-4000-8000-000000000001", dependencies),
    ).rejects.toBeInstanceOf(ChallengeCategoryNotFoundError);
  });

  it("updates category details and activation status persistently", async () => {
    const category = await createCategory();

    const updatedCategory = await updateChallengeCategory(
      category.id,
      {
        name: "Advanced API Testing",
        slug: `advanced-api-${randomUUID()}`,
        description: "Advanced API testing challenges.",
        is_active: false,
      },
      dependencies,
    );

    expect(updatedCategory).toMatchObject({
      id: category.id,
      name: "Advanced API Testing",
      description: "Advanced API testing challenges.",
      is_active: false,
    });

    const persistedCategory = await prisma.challengeCategory.findUnique({
      where: {
        id: category.id,
      },
    });

    expect(persistedCategory).toMatchObject({
      id: category.id,
      name: "Advanced API Testing",
      slug: updatedCategory.slug,
      description: "Advanced API testing challenges.",
      is_active: false,
    });
  });

  it("rejects updating a category with a slug already assigned to another category", async () => {
    const firstCategory = await createCategory();
    const secondCategory = await createCategory();

    await expect(
      updateChallengeCategory(
        firstCategory.id,
        {
          slug: secondCategory.slug,
        },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeCategorySlugConflictError);

    const persistedFirstCategory = await prisma.challengeCategory.findUnique({
      where: {
        id: firstCategory.id,
      },
    });

    expect(persistedFirstCategory?.slug).toBe(firstCategory.slug);
  });

  it("returns a not-found error when updating a nonexistent category", async () => {
    await expect(
      updateChallengeCategory(
        "00000000-0000-4000-8000-000000000002",
        {
          name: "Nonexistent Category",
        },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeCategoryNotFoundError);
  });
});
