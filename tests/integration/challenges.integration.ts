import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { getPrismaClient } from "../../src/lib/prisma.js";
import {
  ChallengeCategoryUnavailableError,
  ChallengeNotFoundError,
  ChallengeRevisionConflictError,
} from "../../src/modules/challenges/challenge.errors.js";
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
let integrationReviewerId: string;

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

  const integrationReviewer = await prisma.user.create({
    data: {
      email: `challenge-reviewer-integration-${randomUUID()}@example.test`,
      password_hash: "integration-test-placeholder",
      first_name: "Challenge",
      last_name: "Reviewer",
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  integrationReviewerId = integrationReviewer.id;
});

afterEach(async () => {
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
    const disposableRevisions = await prisma.challengeRevision.findMany({
      where: {
        challenge_id: {
          in: createdChallengeIds,
        },
        published_at: null,
        status: {
          not: "PUBLISHED",
        },
      },
      select: {
        id: true,
      },
    });

    const candidateRevisionIds = disposableRevisions.map((revision) => revision.id);

    // Challenge reviews are append-only and reference their revision with a
    // restrictive foreign key. Keep reviewed revisions (and their parents).
    const reviewRecords =
      candidateRevisionIds.length > 0
        ? await prisma.challengeReview.findMany({
            where: {
              challenge_revision_id: {
                in: candidateRevisionIds,
              },
            },
            select: {
              challenge_revision_id: true,
            },
          })
        : [];

    const reviewedRevisionIds = new Set(
      reviewRecords.map((review) => review.challenge_revision_id),
    );
    const disposableRevisionIds = candidateRevisionIds.filter(
      (revisionId) => !reviewedRevisionIds.has(revisionId),
    );

    if (disposableRevisionIds.length > 0) {
      await prisma.challengeEvaluationConfig.deleteMany({
        where: {
          challenge_revision_id: {
            in: disposableRevisionIds,
          },
        },
      });

      await prisma.challengeRevision.deleteMany({
        where: {
          id: {
            in: disposableRevisionIds,
          },
        },
      });
    }

    await prisma.challenge.deleteMany({
      where: {
        id: {
          in: createdChallengeIds,
        },
        revisions: {
          none: {},
        },
      },
    });
  }

  // This cleanup also runs when a test created a category
  // but did not successfully create a challenge.
  const remainingRevisions =
    createdChallengeIds.length > 0
      ? await prisma.challengeRevision.findMany({
          where: {
            challenge_id: {
              in: createdChallengeIds,
            },
          },
          select: {
            category_id: true,
          },
        })
      : [];

  const retainedCategoryIds = new Set(remainingRevisions.map((revision) => revision.category_id));

  const disposableCategoryIds = createdCategoryIds.filter(
    (categoryId) => !retainedCategoryIds.has(categoryId),
  );

  if (disposableCategoryIds.length > 0) {
    await prisma.challengeCategory.deleteMany({
      where: {
        id: {
          in: disposableCategoryIds,
        },
      },
    });
  }

  createdChallengeIds.length = 0;
  createdCategoryIds.length = 0;
});

afterAll(async () => {
  // Both integration users are retained because append-only audit records
  // reference them through audit_logs.actor_user_id.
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

function createReviewerContext(requestId = `challenge-review-integration-${randomUUID()}`) {
  return {
    userId: integrationReviewerId,
    actorRoleSnapshot: "ADMINISTRATOR",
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

async function submitIntegrationChallenge(categoryId: string) {
  const created = await createIntegrationChallenge(categoryId);
  const requestId = `challenge-submit-integration-${randomUUID()}`;

  const revision = await submitChallengeRevision(
    created.challenge.id,
    created.revision.id,
    createContext(requestId),
    dependencies,
  );

  return {
    ...created,
    revision,
    requestId,
  };
}

async function approveIntegrationRevision(challengeId: string, revisionId: string) {
  await submitChallengeRevision(challengeId, revisionId, createContext(), dependencies);

  const result = await reviewChallengeRevision(
    challengeId,
    revisionId,
    {
      decision: "APPROVE",
    },
    createReviewerContext(),
    dependencies,
  );

  return result.revision;
}

async function createApprovedIntegrationChallenge(categoryId: string) {
  const created = await createIntegrationChallenge(categoryId);

  const evaluationConfiguration = {
    assertions: [
      {
        path: "$.status",
        operator: "equals",
        expected: "success",
      },
    ],
  };

  await prisma.challengeEvaluationConfig.create({
    data: {
      challenge_revision_id: created.revision.id,
      evaluation_method: "AUTOMATIC",
      configuration: evaluationConfiguration,
      schema_version: 1,
    },
  });

  const approvedRevision = await approveIntegrationRevision(
    created.challenge.id,
    created.revision.id,
  );

  return {
    ...created,
    revision: approvedRevision,
    evaluationConfiguration,
  };
}

async function publishIntegrationChallenge(categoryId: string) {
  const approved = await createApprovedIntegrationChallenge(categoryId);
  const requestId = `challenge-publish-integration-${randomUUID()}`;

  const result = await publishChallengeRevision(
    approved.challenge.id,
    approved.revision.id,
    createReviewerContext(requestId),
    dependencies,
  );

  return {
    ...approved,
    revision: result.revision,
    supersededRevision: result.supersededRevision,
    publishRequestId: requestId,
  };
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

  it("creates and persists the next draft revision by cloning the latest published revision and evaluation configuration", async () => {
    const category = await createCategory();
    const published = await publishIntegrationChallenge(category.id);
    const requestId = `challenge-revision-create-${randomUUID()}`;

    const result = await createChallengeRevision(
      published.challenge.id,
      createContext(requestId),
      dependencies,
    );

    expect(result).toMatchObject({
      id: expect.any(String),
      challenge_id: published.challenge.id,
      revision_number: 2,
      category_id: category.id,
      title: INPUT.title,
      description: INPUT.description,
      instructions: INPUT.instructions,
      challenge_type: INPUT.challengeType,
      difficulty: INPUT.difficulty,
      maximum_attempts: INPUT.maximumAttempts,
      status: "DRAFT",
      created_by: integrationUserId,
      submitted_at: null,
      published_at: null,
    });

    expect(Number(result.maximum_score)).toBe(INPUT.maximumScore);
    expect(Number(result.passing_score)).toBe(INPUT.passingScore);
    expect(result.learning_objectives).toEqual(INPUT.learningObjectives);

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: result.id,
      },
      include: {
        category: true,
        evaluation_config: true,
      },
    });

    expect(persistedRevision).not.toBeNull();

    expect(persistedRevision).toMatchObject({
      id: result.id,
      challenge_id: published.challenge.id,
      revision_number: 2,
      status: "DRAFT",
      category: {
        id: category.id,
        name: category.name,
        slug: category.slug,
      },
      evaluation_config: {
        evaluation_method: "AUTOMATIC",
        configuration: published.evaluationConfiguration,
        schema_version: 1,
      },
    });

    // The original published revision must remain unchanged.
    const originalRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: published.revision.id,
      },
      include: {
        evaluation_config: true,
      },
    });

    expect(originalRevision).toMatchObject({
      id: published.revision.id,
      revision_number: 1,
      status: "PUBLISHED",
      evaluation_config: {
        evaluation_method: "AUTOMATIC",
        configuration: published.evaluationConfiguration,
        schema_version: 1,
      },
    });

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_type: "CHALLENGE_REVISION",
        entity_id: result.id,
        action: "CHALLENGE_REVISION_CREATED",
      },
    });

    expect(auditEvent).not.toBeNull();

    expect(auditEvent).toMatchObject({
      actor_user_id: integrationUserId,
      actor_role_snapshot: "CONTRIBUTOR",
      action: "CHALLENGE_REVISION_CREATED",
      entity_type: "CHALLENGE_REVISION",
      entity_id: result.id,
      request_id: requestId,
    });

    expect(auditEvent?.after_data).toMatchObject({
      challengeId: published.challenge.id,
      sourceRevisionId: published.revision.id,
      revisionId: result.id,
      revisionNumber: 2,
      categoryId: category.id,
      title: INPUT.title,
      status: "DRAFT",
    });
  });

  it("rejects creation when another working revision already exists", async () => {
    const category = await createCategory();
    const published = await publishIntegrationChallenge(category.id);

    const firstRevision = await createChallengeRevision(
      published.challenge.id,
      createContext(),
      dependencies,
    );

    expect(firstRevision.status).toBe("DRAFT");

    await expect(
      createChallengeRevision(published.challenge.id, createContext(), dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    const revisions = await prisma.challengeRevision.findMany({
      where: {
        challenge_id: published.challenge.id,
      },
      orderBy: {
        revision_number: "asc",
      },
    });

    expect(revisions).toHaveLength(2);
    expect(revisions.map((revision) => revision.status)).toEqual(["PUBLISHED", "DRAFT"]);
  });

  it("rejects revision creation when the challenge has no published revision", async () => {
    const category = await createCategory();
    const created = await createIntegrationChallenge(category.id);

    const revisionCountBefore = await prisma.challengeRevision.count({
      where: {
        challenge_id: created.challenge.id,
      },
    });

    await expect(
      createChallengeRevision(created.challenge.id, createContext(), dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    const revisionCountAfter = await prisma.challengeRevision.count({
      where: {
        challenge_id: created.challenge.id,
      },
    });

    expect(revisionCountAfter).toBe(revisionCountBefore);
  });

  it("allows only one concurrent request to create the next revision", async () => {
    const category = await createCategory();
    const published = await publishIntegrationChallenge(category.id);

    const requestIdOne = `challenge-revision-concurrent-${randomUUID()}`;
    const requestIdTwo = `challenge-revision-concurrent-${randomUUID()}`;

    const results = await Promise.allSettled([
      createChallengeRevision(published.challenge.id, createContext(requestIdOne), dependencies),
      createChallengeRevision(published.challenge.id, createContext(requestIdTwo), dependencies),
    ]);

    const successfulResults = results.filter((result) => result.status === "fulfilled");

    const rejectedResults = results.filter((result) => result.status === "rejected");

    expect(successfulResults).toHaveLength(1);
    expect(rejectedResults).toHaveLength(1);

    const rejection = rejectedResults[0];

    expect(rejection?.status).toBe("rejected");

    if (rejection?.status === "rejected") {
      expect(rejection.reason).toBeInstanceOf(ChallengeRevisionConflictError);
    }

    const revisions = await prisma.challengeRevision.findMany({
      where: {
        challenge_id: published.challenge.id,
      },
      orderBy: {
        revision_number: "asc",
      },
    });

    expect(revisions).toHaveLength(2);

    expect(revisions.map((revision) => revision.status)).toEqual(["PUBLISHED", "DRAFT"]);

    const creationAuditEvents = await prisma.auditLog.findMany({
      where: {
        request_id: {
          in: [requestIdOne, requestIdTwo],
        },
        action: "CHALLENGE_REVISION_CREATED",
      },
    });

    expect(creationAuditEvents).toHaveLength(1);
  });

  it("rolls back revision and evaluation configuration creation when audit persistence fails", async () => {
    const category = await createCategory();
    const published = await publishIntegrationChallenge(category.id);

    const revisionCountBefore = await prisma.challengeRevision.count({
      where: {
        challenge_id: published.challenge.id,
      },
    });

    const configCountBefore = await prisma.challengeEvaluationConfig.count({
      where: {
        challenge_revision: {
          challenge_id: published.challenge.id,
        },
      },
    });

    // audit_logs.request_id is VARCHAR(100).
    // The oversized value causes the audit insert to fail.
    const invalidRequestId = "r".repeat(101);

    await expect(
      createChallengeRevision(
        published.challenge.id,
        createContext(invalidRequestId),
        dependencies,
      ),
    ).rejects.toThrow();

    const revisionCountAfter = await prisma.challengeRevision.count({
      where: {
        challenge_id: published.challenge.id,
      },
    });

    const configCountAfter = await prisma.challengeEvaluationConfig.count({
      where: {
        challenge_revision: {
          challenge_id: published.challenge.id,
        },
      },
    });

    expect(revisionCountAfter).toBe(revisionCountBefore);
    expect(configCountAfter).toBe(configCountBefore);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: invalidRequestId,
        action: "CHALLENGE_REVISION_CREATED",
      },
    });

    expect(auditEvent).toBeNull();
  });

  it("submits a draft revision and persists its submission audit event", async () => {
    const category = await createCategory();
    const created = await createIntegrationChallenge(category.id);
    const requestId = `challenge-submit-${randomUUID()}`;

    const submitted = await submitChallengeRevision(
      created.challenge.id,
      created.revision.id,
      createContext(requestId),
      dependencies,
    );

    expect(submitted).toMatchObject({
      id: created.revision.id,
      challenge_id: created.challenge.id,
      status: "PENDING_REVIEW",
      submitted_at: expect.any(Date),
    });

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: created.revision.id,
      },
    });

    expect(persistedRevision).toMatchObject({
      status: "PENDING_REVIEW",
      submitted_at: expect.any(Date),
    });

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_type: "CHALLENGE_REVISION",
        entity_id: created.revision.id,
        action: "CHALLENGE_REVISION_SUBMITTED",
      },
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent).toMatchObject({
      actor_user_id: integrationUserId,
      actor_role_snapshot: "CONTRIBUTOR",
      action: "CHALLENGE_REVISION_SUBMITTED",
      entity_type: "CHALLENGE_REVISION",
      entity_id: created.revision.id,
      request_id: requestId,
      after_data: {
        status: "PENDING_REVIEW",
      },
    });
  });

  it("rolls back revision submission when audit persistence fails", async () => {
    const category = await createCategory();
    const created = await createIntegrationChallenge(category.id);
    const invalidRequestId = "s".repeat(101);

    await expect(
      submitChallengeRevision(
        created.challenge.id,
        created.revision.id,
        createContext(invalidRequestId),
        dependencies,
      ),
    ).rejects.toThrow();

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: created.revision.id,
      },
    });

    expect(persistedRevision).toMatchObject({
      status: "DRAFT",
      submitted_at: null,
    });

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: invalidRequestId,
        action: "CHALLENGE_REVISION_SUBMITTED",
      },
    });

    expect(auditEvent).toBeNull();
  });

  it("returns pending revisions with author and evaluation configuration from the review queue", async () => {
    const category = await createCategory();
    const activeSubmission = await submitIntegrationChallenge(category.id);

    const evaluationConfiguration = {
      assertions: [
        {
          path: "$.status",
          operator: "equals",
          expected: "success",
        },
      ],
    };

    await prisma.challengeEvaluationConfig.create({
      data: {
        challenge_revision_id: activeSubmission.revision.id,
        evaluation_method: "AUTOMATIC",
        configuration: evaluationConfiguration,
        schema_version: 1,
      },
    });

    const archivedSubmission = await submitIntegrationChallenge(category.id);

    await prisma.challenge.update({
      where: {
        id: archivedSubmission.challenge.id,
      },
      data: {
        archived_at: new Date(),
      },
    });

    const result = await listChallengeReviewQueue(
      {
        limit: 20,
        offset: 0,
      },
      dependencies,
    );

    expect(result.total).toBe(1);
    expect(result.revisions).toHaveLength(1);
    expect(result.revisions[0]).toMatchObject({
      id: activeSubmission.revision.id,
      challenge_id: activeSubmission.challenge.id,
      status: "PENDING_REVIEW",
      category: {
        id: category.id,
        name: category.name,
      },
      author: {
        id: integrationUserId,
        first_name: "Challenge",
        last_name: "Integration",
      },
      evaluation_config: {
        evaluation_method: "AUTOMATIC",
        configuration: evaluationConfiguration,
        schema_version: 1,
      },
    });
  });

  it.each([
    ["APPROVE", "APPROVED"],
    ["REQUEST_CHANGES", "CHANGES_REQUESTED"],
    ["REJECT", "REJECTED"],
  ] as const)(
    "persists the %s review decision, resulting revision status and audit event",
    async (decision, expectedStatus) => {
      const category = await createCategory();
      const submitted = await submitIntegrationChallenge(category.id);
      const requestId = `challenge-review-${decision.toLowerCase()}-${randomUUID()}`;
      const feedback =
        decision === "APPROVE" ? "The challenge is ready." : "Please address the review findings.";

      const result = await reviewChallengeRevision(
        submitted.challenge.id,
        submitted.revision.id,
        {
          decision,
          feedback,
        },
        createReviewerContext(requestId),
        dependencies,
      );

      expect(result.revision).toMatchObject({
        id: submitted.revision.id,
        challenge_id: submitted.challenge.id,
        status: expectedStatus,
      });
      expect(result.review).toMatchObject({
        challenge_revision_id: submitted.revision.id,
        reviewer_id: integrationReviewerId,
        decision,
        feedback,
      });

      const persistedRevision = await prisma.challengeRevision.findUnique({
        where: {
          id: submitted.revision.id,
        },
      });

      expect(persistedRevision?.status).toBe(expectedStatus);

      const persistedReview = await prisma.challengeReview.findFirst({
        where: {
          challenge_revision_id: submitted.revision.id,
          reviewer_id: integrationReviewerId,
          decision,
        },
      });

      expect(persistedReview).toMatchObject({
        challenge_revision_id: submitted.revision.id,
        reviewer_id: integrationReviewerId,
        decision,
        feedback,
      });

      const auditEvent = await prisma.auditLog.findFirst({
        where: {
          request_id: requestId,
          entity_type: "CHALLENGE_REVISION",
          entity_id: submitted.revision.id,
          action: "CHALLENGE_REVISION_REVIEWED",
        },
      });

      expect(auditEvent).not.toBeNull();
      expect(auditEvent).toMatchObject({
        actor_user_id: integrationReviewerId,
        actor_role_snapshot: "ADMINISTRATOR",
        action: "CHALLENGE_REVISION_REVIEWED",
        entity_type: "CHALLENGE_REVISION",
        entity_id: submitted.revision.id,
        request_id: requestId,
        after_data: {
          revisionNumber: 1,
          status: expectedStatus,
          decision,
          feedback,
        },
      });
    },
  );

  it("rolls back the review decision and review record when audit persistence fails", async () => {
    const category = await createCategory();
    const submitted = await submitIntegrationChallenge(category.id);
    const invalidRequestId = "v".repeat(101);

    const reviewCountBefore = await prisma.challengeReview.count({
      where: {
        challenge_revision_id: submitted.revision.id,
      },
    });

    await expect(
      reviewChallengeRevision(
        submitted.challenge.id,
        submitted.revision.id,
        {
          decision: "REJECT",
          feedback: "The challenge needs substantial changes.",
        },
        createReviewerContext(invalidRequestId),
        dependencies,
      ),
    ).rejects.toThrow();

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: submitted.revision.id,
      },
    });

    const reviewCountAfter = await prisma.challengeReview.count({
      where: {
        challenge_revision_id: submitted.revision.id,
      },
    });

    expect(persistedRevision?.status).toBe("PENDING_REVIEW");
    expect(reviewCountAfter).toBe(reviewCountBefore);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: invalidRequestId,
        action: "CHALLENGE_REVISION_REVIEWED",
      },
    });

    expect(auditEvent).toBeNull();
  });

  it("allows only one concurrent submission of the same challenge revision", async () => {
    const category = await createCategory();
    const created = await createIntegrationChallenge(category.id);
    const requestIdOne = `challenge-submit-concurrent-${randomUUID()}`;
    const requestIdTwo = `challenge-submit-concurrent-${randomUUID()}`;

    const results = await Promise.allSettled([
      submitChallengeRevision(
        created.challenge.id,
        created.revision.id,
        createContext(requestIdOne),
        dependencies,
      ),
      submitChallengeRevision(
        created.challenge.id,
        created.revision.id,
        createContext(requestIdTwo),
        dependencies,
      ),
    ]);

    const successfulResults = results.filter((result) => result.status === "fulfilled");
    const rejectedResults = results.filter((result) => result.status === "rejected");

    expect(successfulResults).toHaveLength(1);
    expect(rejectedResults).toHaveLength(1);

    const rejection = rejectedResults[0];
    expect(rejection?.status).toBe("rejected");
    if (rejection?.status === "rejected") {
      expect(rejection.reason).toBeInstanceOf(ChallengeRevisionConflictError);
    }

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: created.revision.id,
      },
    });

    expect(persistedRevision?.status).toBe("PENDING_REVIEW");

    const submissionAuditEvents = await prisma.auditLog.findMany({
      where: {
        request_id: {
          in: [requestIdOne, requestIdTwo],
        },
        action: "CHALLENGE_REVISION_SUBMITTED",
      },
    });

    expect(submissionAuditEvents).toHaveLength(1);
  });

  it("allows only one concurrent review decision for the same pending revision", async () => {
    const category = await createCategory();
    const submitted = await submitIntegrationChallenge(category.id);
    const requestIdOne = `challenge-review-concurrent-one-${randomUUID()}`;
    const requestIdTwo = `challenge-review-concurrent-two-${randomUUID()}`;

    const results = await Promise.allSettled([
      reviewChallengeRevision(
        submitted.challenge.id,
        submitted.revision.id,
        {
          decision: "APPROVE",
          feedback: "Approved by the first concurrent reviewer.",
        },
        createReviewerContext(requestIdOne),
        dependencies,
      ),
      reviewChallengeRevision(
        submitted.challenge.id,
        submitted.revision.id,
        {
          decision: "REJECT",
          feedback: "Rejected by the second concurrent reviewer.",
        },
        createReviewerContext(requestIdTwo),
        dependencies,
      ),
    ]);

    const successfulResults = results.filter((result) => result.status === "fulfilled");
    const rejectedResults = results.filter((result) => result.status === "rejected");

    expect(successfulResults).toHaveLength(1);
    expect(rejectedResults).toHaveLength(1);

    const rejection = rejectedResults[0];
    expect(rejection?.status).toBe("rejected");
    if (rejection?.status === "rejected") {
      expect(rejection.reason).toBeInstanceOf(ChallengeRevisionConflictError);
    }

    const persistedReviews = await prisma.challengeReview.findMany({
      where: {
        challenge_revision_id: submitted.revision.id,
      },
    });

    expect(persistedReviews).toHaveLength(1);

    const reviewAuditEvents = await prisma.auditLog.findMany({
      where: {
        request_id: {
          in: [requestIdOne, requestIdTwo],
        },
        action: "CHALLENGE_REVISION_REVIEWED",
      },
    });

    expect(reviewAuditEvents).toHaveLength(1);
  });

  it("publishes an approved revision and persists its publication audit event", async () => {
    const category = await createCategory();
    const approved = await createApprovedIntegrationChallenge(category.id);
    const requestId = `challenge-publish-${randomUUID()}`;

    const result = await publishChallengeRevision(
      approved.challenge.id,
      approved.revision.id,
      createReviewerContext(requestId),
      dependencies,
    );

    expect(result.revision).toMatchObject({
      id: approved.revision.id,
      challenge_id: approved.challenge.id,
      revision_number: 1,
      status: "PUBLISHED",
      published_at: expect.any(Date),
    });

    expect(result.supersededRevision).toBeNull();

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: approved.revision.id,
      },
      include: {
        category: true,
      },
    });

    expect(persistedRevision).toMatchObject({
      id: approved.revision.id,
      status: "PUBLISHED",
      published_at: expect.any(Date),
      category: {
        id: category.id,
        name: category.name,
      },
    });

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_type: "CHALLENGE_REVISION",
        entity_id: approved.revision.id,
        action: "CHALLENGE_REVISION_PUBLISHED",
      },
    });

    expect(auditEvent).not.toBeNull();

    expect(auditEvent).toMatchObject({
      actor_user_id: integrationReviewerId,
      actor_role_snapshot: "ADMINISTRATOR",
      action: "CHALLENGE_REVISION_PUBLISHED",
      entity_type: "CHALLENGE_REVISION",
      entity_id: approved.revision.id,
      request_id: requestId,
      before_data: {
        revisionNumber: 1,
        status: "APPROVED",
        previousPublishedRevisionId: null,
      },
      after_data: {
        revisionNumber: 1,
        status: "PUBLISHED",
        supersededRevisionId: null,
      },
    });
  });

  it("supersedes the previous publication when publishing a replacement revision", async () => {
    const category = await createCategory();

    const firstPublication = await publishIntegrationChallenge(category.id);
    const originalPublishedAt = firstPublication.revision.published_at;

    const secondDraft = await createChallengeRevision(
      firstPublication.challenge.id,
      createContext(),
      dependencies,
    );

    const secondApproved = await approveIntegrationRevision(
      firstPublication.challenge.id,
      secondDraft.id,
    );

    const requestId = `challenge-replacement-publish-${randomUUID()}`;

    const result = await publishChallengeRevision(
      firstPublication.challenge.id,
      secondApproved.id,
      createReviewerContext(requestId),
      dependencies,
    );

    expect(result.revision).toMatchObject({
      id: secondApproved.id,
      challenge_id: firstPublication.challenge.id,
      revision_number: 2,
      status: "PUBLISHED",
      published_at: expect.any(Date),
    });

    expect(result.supersededRevision).toMatchObject({
      id: firstPublication.revision.id,
      revision_number: 1,
      status: "SUPERSEDED",
      published_at: originalPublishedAt,
    });

    const previousRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: firstPublication.revision.id,
      },
    });

    const replacementRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: secondApproved.id,
      },
    });

    expect(previousRevision).toMatchObject({
      status: "SUPERSEDED",
      published_at: originalPublishedAt,
    });

    expect(replacementRevision).toMatchObject({
      status: "PUBLISHED",
      published_at: expect.any(Date),
    });

    const publishedRevisions = await prisma.challengeRevision.findMany({
      where: {
        challenge_id: firstPublication.challenge.id,
        status: "PUBLISHED",
      },
    });

    expect(publishedRevisions).toHaveLength(1);
    expect(publishedRevisions[0]?.id).toBe(secondApproved.id);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        entity_type: "CHALLENGE_REVISION",
        entity_id: secondApproved.id,
        action: "CHALLENGE_REVISION_PUBLISHED",
      },
    });

    expect(auditEvent).not.toBeNull();

    expect(auditEvent?.after_data).toMatchObject({
      revisionNumber: 2,
      status: "PUBLISHED",
      supersededRevisionId: firstPublication.revision.id,
    });
  });

  it("rolls back both publication status changes when audit persistence fails", async () => {
    const category = await createCategory();

    const firstPublication = await publishIntegrationChallenge(category.id);
    const originalPublishedAt = firstPublication.revision.published_at;

    const secondDraft = await createChallengeRevision(
      firstPublication.challenge.id,
      createContext(),
      dependencies,
    );

    const secondApproved = await approveIntegrationRevision(
      firstPublication.challenge.id,
      secondDraft.id,
    );

    const invalidRequestId = "p".repeat(101);

    await expect(
      publishChallengeRevision(
        firstPublication.challenge.id,
        secondApproved.id,
        createReviewerContext(invalidRequestId),
        dependencies,
      ),
    ).rejects.toThrow();

    const originalRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: firstPublication.revision.id,
      },
    });

    const replacementRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: secondApproved.id,
      },
    });

    expect(originalRevision).toMatchObject({
      status: "PUBLISHED",
      published_at: originalPublishedAt,
    });

    expect(replacementRevision).toMatchObject({
      status: "APPROVED",
      published_at: null,
    });

    const publishedRevisions = await prisma.challengeRevision.findMany({
      where: {
        challenge_id: firstPublication.challenge.id,
        status: "PUBLISHED",
      },
    });

    expect(publishedRevisions).toHaveLength(1);
    expect(publishedRevisions[0]?.id).toBe(firstPublication.revision.id);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: invalidRequestId,
        action: "CHALLENGE_REVISION_PUBLISHED",
      },
    });

    expect(auditEvent).toBeNull();
  });

  it("allows only one concurrent request to publish the same approved revision", async () => {
    const category = await createCategory();
    const approved = await createApprovedIntegrationChallenge(category.id);

    const requestIdOne = `challenge-publish-concurrent-one-${randomUUID()}`;
    const requestIdTwo = `challenge-publish-concurrent-two-${randomUUID()}`;

    const results = await Promise.allSettled([
      publishChallengeRevision(
        approved.challenge.id,
        approved.revision.id,
        createReviewerContext(requestIdOne),
        dependencies,
      ),
      publishChallengeRevision(
        approved.challenge.id,
        approved.revision.id,
        createReviewerContext(requestIdTwo),
        dependencies,
      ),
    ]);

    const successfulResults = results.filter((result) => result.status === "fulfilled");

    const rejectedResults = results.filter((result) => result.status === "rejected");

    expect(successfulResults).toHaveLength(1);
    expect(rejectedResults).toHaveLength(1);

    const rejection = rejectedResults[0];

    expect(rejection?.status).toBe("rejected");

    if (rejection?.status === "rejected") {
      expect(rejection.reason).toBeInstanceOf(ChallengeRevisionConflictError);
    }

    const persistedRevision = await prisma.challengeRevision.findUnique({
      where: {
        id: approved.revision.id,
      },
    });

    expect(persistedRevision).toMatchObject({
      status: "PUBLISHED",
      published_at: expect.any(Date),
    });

    const publishedRevisions = await prisma.challengeRevision.findMany({
      where: {
        challenge_id: approved.challenge.id,
        status: "PUBLISHED",
      },
    });

    expect(publishedRevisions).toHaveLength(1);

    const publicationAuditEvents = await prisma.auditLog.findMany({
      where: {
        request_id: {
          in: [requestIdOne, requestIdTwo],
        },
        action: "CHALLENGE_REVISION_PUBLISHED",
      },
    });

    expect(publicationAuditEvents).toHaveLength(1);
  });

  it("lists published challenge summaries using catalogue filters without exposing evaluator configuration", async () => {
    const category = await createCategory();
    const published = await publishIntegrationChallenge(category.id);

    const result = await listPublishedChallenges(
      {
        limit: 20,
        offset: 0,
        search: "REST API",
        categoryId: category.id,
        difficulty: "INTERMEDIATE",
        challengeType: "API_ASSERTION",
      },
      dependencies,
    );

    expect(result.total).toBe(1);
    expect(result.challenges).toHaveLength(1);

    const challenge = result.challenges[0];

    expect(challenge).toMatchObject({
      id: published.revision.id,
      challenge_id: published.challenge.id,
      revision_number: 1,
      title: INPUT.title,
      description: INPUT.description,
      challenge_type: "API_ASSERTION",
      difficulty: "INTERMEDIATE",
      maximum_attempts: 3,
      category: {
        id: category.id,
        name: category.name,
        slug: category.slug,
      },
      published_at: expect.any(Date),
    });

    expect(Number(challenge?.maximum_score)).toBe(100.5);
    expect(Number(challenge?.passing_score)).toBe(70.25);

    expect(challenge).not.toHaveProperty("instructions");
    expect(challenge).not.toHaveProperty("evaluation_config");
  });

  it("searches and paginates published challenges", async () => {
    const category = await createCategory();

    const first = await publishIntegrationChallenge(category.id);
    const second = await publishIntegrationChallenge(category.id);

    const result = await listPublishedChallenges(
      {
        limit: 1,
        offset: 1,
        search: "REST API",
        categoryId: category.id,
      },
      dependencies,
    );

    expect(result.total).toBe(2);
    expect(result.challenges).toHaveLength(1);

    expect([first.revision.id, second.revision.id]).toContain(result.challenges[0]?.id);
  });

  it("excludes draft and pending-review challenges from the published catalogue", async () => {
    const draftCategory = await createCategory();
    const pendingCategory = await createCategory();

    await createIntegrationChallenge(draftCategory.id);
    await submitIntegrationChallenge(pendingCategory.id);

    const draftResult = await listPublishedChallenges(
      {
        limit: 20,
        offset: 0,
        categoryId: draftCategory.id,
      },
      dependencies,
    );

    const pendingResult = await listPublishedChallenges(
      {
        limit: 20,
        offset: 0,
        categoryId: pendingCategory.id,
      },
      dependencies,
    );

    expect(draftResult).toEqual({
      challenges: [],
      total: 0,
    });

    expect(pendingResult).toEqual({
      challenges: [],
      total: 0,
    });
  });

  it("excludes archived challenges and challenges belonging to inactive categories", async () => {
    const archivedCategory = await createCategory();
    const inactiveCategory = await createCategory();

    const archived = await publishIntegrationChallenge(archivedCategory.id);
    await publishIntegrationChallenge(inactiveCategory.id);

    await prisma.challenge.update({
      where: {
        id: archived.challenge.id,
      },
      data: {
        archived_at: new Date(),
      },
    });

    await prisma.challengeCategory.update({
      where: {
        id: inactiveCategory.id,
      },
      data: {
        is_active: false,
      },
    });

    const archivedResult = await listPublishedChallenges(
      {
        limit: 20,
        offset: 0,
        categoryId: archivedCategory.id,
      },
      dependencies,
    );

    const inactiveResult = await listPublishedChallenges(
      {
        limit: 20,
        offset: 0,
        categoryId: inactiveCategory.id,
      },
      dependencies,
    );

    expect(archivedResult.total).toBe(0);
    expect(archivedResult.challenges).toHaveLength(0);

    expect(inactiveResult.total).toBe(0);
    expect(inactiveResult.challenges).toHaveLength(0);
  });
});
