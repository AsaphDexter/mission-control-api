import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { getPrismaClient } from "../../src/lib/prisma.js";
import {
  ChallengeCategoryUnavailableError,
  ChallengeNotFoundError,
} from "../../src/modules/challenges/challenge.errors.js";
import {
  createChallenge,
  getChallengeById,
  updateChallengeRevision,
  type CreateChallengeInput,
} from "../../src/modules/challenges/challenge.service.js";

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

const createdChallengeIds: string[] = [];
const createdCategoryIds: string[] = [];

let integrationUserId: string;

const INPUT: CreateChallengeInput = {
  categoryId: "",
  title: "Test a REST API",
  description: "Assess your ability to test a REST API.",
  instructions: "Design and execute a set of API tests.",
  challengeType: "API_ASSERTION",
  difficulty: "INTERMEDIATE",
  maximumScore: 100.5,
  passingScore: 70.25,
  maximumAttempts: 3,
  learningObjectives: [
    "Identify API validation requirements",
    "Design positive and negative tests",
  ],
};

beforeAll(async () => {
  const integrationUser = await prisma.user.create({
    data: {
      email: `challenge-integration-${randomUUID()}@example.test`,
      password_hash: "integration-test-placeholder",
      first_name: "Challenge",
      last_name: "Integration",
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  integrationUserId = integrationUser.id;
});

afterEach(async () => {
  // Discover all challenges created by this isolated integration user.
  // This also cleans up any partial records if a transaction regression occurs.
  if (integrationUserId) {
    const challenges = await prisma.challenge.findMany({
      where: {
        created_by: integrationUserId,
      },
      select: {
        id: true,
      },
    });

    for (const challenge of challenges) {
      if (!createdChallengeIds.includes(challenge.id)) {
        createdChallengeIds.push(challenge.id);
      }
    }
  }

  if (createdChallengeIds.length > 0) {
    await prisma.challengeRevision.deleteMany({
      where: {
        challenge_id: {
          in: createdChallengeIds,
        },
      },
    });

    await prisma.challenge.deleteMany({
      where: {
        id: {
          in: createdChallengeIds,
        },
      },
    });

    createdChallengeIds.length = 0;
  }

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
  // The integration user is retained because append-only audit records
  // reference it through audit_logs.actor_user_id.
  await prisma.$disconnect();
});

async function createCategory(isActive = true) {
  const category = await prisma.challengeCategory.create({
    data: {
      name: "API Testing",
      slug: `api-testing-${randomUUID()}`,
      description: "PostgreSQL challenge integration test category.",
      is_active: isActive,
    },
  });

  createdCategoryIds.push(category.id);

  return category;
}

function createContext(requestId = `challenge-integration-${randomUUID()}`) {
  return {
    userId: integrationUserId,
    actorRoleSnapshot: "CONTRIBUTOR",
    requestId,
  };
}

async function createIntegrationChallenge(categoryId: string) {
  const result = await createChallenge(
    {
      ...INPUT,
      categoryId,
    },
    createContext(),
    dependencies,
  );

  createdChallengeIds.push(result.challenge.id);

  return result;
}

describe("PostgreSQL challenge operations", () => {
  it("persists a challenge, its first draft revision and its audit event", async () => {
    const category = await createCategory();
    const requestId = `challenge-integration-${randomUUID()}`;

    const result = await createChallenge(
      {
        ...INPUT,
        categoryId: category.id,
      },
      createContext(requestId),
      dependencies,
    );

    createdChallengeIds.push(result.challenge.id);

    expect(result.challenge).toMatchObject({
      id: expect.any(String),
      created_by: integrationUserId,
      archived_at: null,
    });

    expect(result.revision).toMatchObject({
      challenge_id: result.challenge.id,
      revision_number: 1,
      category_id: category.id,
      title: INPUT.title,
      description: INPUT.description,
      instructions: INPUT.instructions,
      challenge_type: "API_ASSERTION",
      difficulty: "INTERMEDIATE",
      maximum_attempts: 3,
      status: "DRAFT",
      created_by: integrationUserId,
      submitted_at: null,
      published_at: null,
    });

    expect(Number(result.revision.maximum_score)).toBe(100.5);
    expect(Number(result.revision.passing_score)).toBe(70.25);
    expect(result.revision.learning_objectives).toEqual(INPUT.learningObjectives);

    const persistedChallenge = await prisma.challenge.findUnique({
      where: {
        id: result.challenge.id,
      },
      include: {
        revisions: {
          include: {
            category: true,
          },
        },
      },
    });

    expect(persistedChallenge).not.toBeNull();
    expect(persistedChallenge?.revisions).toHaveLength(1);

    const persistedRevision = persistedChallenge?.revisions[0];

    expect(persistedRevision).toMatchObject({
      id: result.revision.id,
      challenge_id: result.challenge.id,
      revision_number: 1,
      category_id: category.id,
      title: INPUT.title,
      challenge_type: "API_ASSERTION",
      difficulty: "INTERMEDIATE",
      maximum_attempts: 3,
      status: "DRAFT",
      category: {
        id: category.id,
        name: category.name,
        slug: category.slug,
      },
    });

    expect(Number(persistedRevision?.maximum_score)).toBe(100.5);
    expect(Number(persistedRevision?.passing_score)).toBe(70.25);
    expect(persistedRevision?.learning_objectives).toEqual(INPUT.learningObjectives);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_type: "CHALLENGE",
        entity_id: result.challenge.id,
        action: "CHALLENGE_CREATED",
      },
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent).toMatchObject({
      actor_user_id: integrationUserId,
      actor_role_snapshot: "CONTRIBUTOR",
      action: "CHALLENGE_CREATED",
      entity_type: "CHALLENGE",
      entity_id: result.challenge.id,
      request_id: requestId,
      after_data: {
        revisionId: result.revision.id,
        revisionNumber: 1,
        title: INPUT.title,
        categoryId: category.id,
        challengeType: "API_ASSERTION",
        difficulty: "INTERMEDIATE",
        status: "DRAFT",
      },
    });
  });

  it("rejects an inactive category without creating challenge records", async () => {
    const category = await createCategory(false);
    const requestId = `challenge-integration-${randomUUID()}`;

    const challengeCountBefore = await prisma.challenge.count({
      where: {
        created_by: integrationUserId,
      },
    });

    const revisionCountBefore = await prisma.challengeRevision.count({
      where: {
        created_by: integrationUserId,
      },
    });

    await expect(
      createChallenge(
        {
          ...INPUT,
          categoryId: category.id,
        },
        createContext(requestId),
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeCategoryUnavailableError);

    const challengeCountAfter = await prisma.challenge.count({
      where: {
        created_by: integrationUserId,
      },
    });

    const revisionCountAfter = await prisma.challengeRevision.count({
      where: {
        created_by: integrationUserId,
      },
    });

    expect(challengeCountAfter).toBe(challengeCountBefore);
    expect(revisionCountAfter).toBe(revisionCountBefore);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        action: "CHALLENGE_CREATED",
      },
    });

    expect(auditEvent).toBeNull();
  });

  it("rolls back challenge and revision creation when audit persistence fails", async () => {
    const category = await createCategory();

    const challengeCountBefore = await prisma.challenge.count({
      where: {
        created_by: integrationUserId,
      },
    });

    const revisionCountBefore = await prisma.challengeRevision.count({
      where: {
        created_by: integrationUserId,
      },
    });

    // audit_logs.request_id is VARCHAR(100). This deliberately invalid
    // value causes the audit insert to fail after both content records
    // have been created inside the transaction.
    const invalidRequestId = "r".repeat(101);

    await expect(
      createChallenge(
        {
          ...INPUT,
          categoryId: category.id,
        },
        createContext(invalidRequestId),
        dependencies,
      ),
    ).rejects.toThrow();

    const challengeCountAfter = await prisma.challenge.count({
      where: {
        created_by: integrationUserId,
      },
    });

    const revisionCountAfter = await prisma.challengeRevision.count({
      where: {
        created_by: integrationUserId,
      },
    });

    expect(challengeCountAfter).toBe(challengeCountBefore);
    expect(revisionCountAfter).toBe(revisionCountBefore);
  });

  it("allows the owner to retrieve draft revisions but hides unpublished challenges from other readers", async () => {
    const category = await createCategory();
    const created = await createIntegrationChallenge(category.id);

    const ownerResult = await getChallengeById(
      created.challenge.id,
      {
        userId: integrationUserId,
        canReadOwn: true,
        canReadAll: false,
      },
      dependencies,
    );

    expect(ownerResult.revisions).toHaveLength(1);
    expect(ownerResult.revisions[0]).toMatchObject({
      id: created.revision.id,
      revision_number: 1,
      status: "DRAFT",
      title: INPUT.title,
    });

    await expect(
      getChallengeById(
        created.challenge.id,
        {
          userId: randomUUID(),
          canReadOwn: false,
          canReadAll: false,
        },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeNotFoundError);
  });

  it("persists a draft revision update together with its audit event", async () => {
    const category = await createCategory();
    const created = await createIntegrationChallenge(category.id);
    const requestId = `challenge-revision-update-${randomUUID()}`;
    const updatedTitle = "Updated REST API testing challenge";

    const result = await updateChallengeRevision(
      created.challenge.id,
      created.revision.id,
      {
        title: updatedTitle,
      },
      createContext(requestId),
      dependencies,
    );

    expect(result).toMatchObject({
      id: created.revision.id,
      challenge_id: created.challenge.id,
      title: updatedTitle,
      status: "DRAFT",
    });

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: created.revision.id,
      },
    });

    expect(persistedRevision).toMatchObject({
      id: created.revision.id,
      challenge_id: created.challenge.id,
      title: updatedTitle,
      status: "DRAFT",
    });

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_type: "CHALLENGE_REVISION",
        entity_id: created.revision.id,
        action: "CHALLENGE_REVISION_UPDATED",
      },
    });

    expect(auditEvent).not.toBeNull();

    expect(auditEvent).toMatchObject({
      actor_user_id: integrationUserId,
      actor_role_snapshot: "CONTRIBUTOR",
      action: "CHALLENGE_REVISION_UPDATED",
      entity_type: "CHALLENGE_REVISION",
      entity_id: created.revision.id,
      request_id: requestId,
    });

    expect(auditEvent?.after_data).toMatchObject({
      title: updatedTitle,
      status: "DRAFT",
    });
  });

  it("resets a changes-requested revision to draft and clears its submission timestamp", async () => {
    const category = await createCategory();
    const created = await createIntegrationChallenge(category.id);

    const submittedAt = new Date("2026-12-05T10:00:00.000Z");

    await prisma.challengeRevision.update({
      where: {
        id: created.revision.id,
      },
      data: {
        status: "CHANGES_REQUESTED",
        submitted_at: submittedAt,
      },
    });

    const result = await updateChallengeRevision(
      created.challenge.id,
      created.revision.id,
      {
        title: "Updated after review feedback",
      },
      createContext(),
      dependencies,
    );

    expect(result).toMatchObject({
      id: created.revision.id,
      title: "Updated after review feedback",
      status: "DRAFT",
      submitted_at: null,
    });

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: created.revision.id,
      },
    });

    expect(persistedRevision).toMatchObject({
      title: "Updated after review feedback",
      status: "DRAFT",
      submitted_at: null,
    });
  });

  it("rolls back a revision update when audit persistence fails", async () => {
    const category = await createCategory();
    const created = await createIntegrationChallenge(category.id);

    const originalTitle = created.revision.title;

    // audit_logs.request_id is VARCHAR(100).
    // This deliberately invalid value causes the audit insert to fail
    // after the revision update has occurred inside the transaction.
    const invalidRequestId = "r".repeat(101);

    await expect(
      updateChallengeRevision(
        created.challenge.id,
        created.revision.id,
        {
          title: "This update must be rolled back",
        },
        createContext(invalidRequestId),
        dependencies,
      ),
    ).rejects.toThrow();

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: created.revision.id,
      },
    });

    expect(persistedRevision).not.toBeNull();
    expect(persistedRevision?.title).toBe(originalTitle);
    expect(persistedRevision?.status).toBe("DRAFT");
  });
});
