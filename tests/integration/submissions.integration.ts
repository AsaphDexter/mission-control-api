import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { getPrismaClient } from "../../src/lib/prisma.js";
import {
  SubmissionAttemptLimitExceededError,
  SubmissionIdempotencyConflictError,
} from "../../src/modules/submissions/submission.errors.js";
import { createChallenge } from "../../src/modules/challenges/challenge.service.js";
import {
  publishChallengeRevision,
  reviewChallengeRevision,
  submitChallengeRevision,
} from "../../src/modules/challenges/challenge.service.js";
import { createChallengeSubmission } from "../../src/modules/submissions/submission.service.js";
import type { CreateChallengeInput } from "../../src/modules/challenges/challenge.service.js";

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

let integrationAuthorId: string;
let integrationReviewerId: string;
let integrationLearnerId: string;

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

const EVALUATION_CONFIGURATION = {
  assertions: [
    {
      path: "$.status",
      operator: "equals",
      expected: "success",
    },
  ],
};

const RESPONSE = {
  answer: "The learner's submitted response.",
};

beforeAll(async () => {
  const author = await prisma.user.create({
    data: {
      email: `submission-author-${randomUUID()}@example.test`,
      password_hash: "integration-test-placeholder",
      first_name: "Submission",
      last_name: "Author",
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  integrationAuthorId = author.id;

  const reviewer = await prisma.user.create({
    data: {
      email: `submission-reviewer-${randomUUID()}@example.test`,
      password_hash: "integration-test-placeholder",
      first_name: "Submission",
      last_name: "Reviewer",
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  integrationReviewerId = reviewer.id;

  const learner = await prisma.user.create({
    data: {
      email: `submission-learner-${randomUUID()}@example.test`,
      password_hash: "integration-test-placeholder",
      first_name: "Submission",
      last_name: "Learner",
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  integrationLearnerId = learner.id;
});

afterEach(async () => {
  if (createdChallengeIds.length === 0) {
    const referencedRevisions =
      createdCategoryIds.length > 0
        ? await prisma.challengeRevision.findMany({
            where: {
              category_id: {
                in: createdCategoryIds,
              },
            },
            select: {
              category_id: true,
            },
          })
        : [];

    const retainedCategoryIds = new Set(
      referencedRevisions.map((revision) => revision.category_id),
    );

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

    createdCategoryIds.length = 0;
    return;
  }

  const revisions = await prisma.challengeRevision.findMany({
    where: {
      challenge_id: {
        in: createdChallengeIds,
      },
    },
    select: {
      id: true,
    },
  });

  const revisionIds = revisions.map((revision) => revision.id);

  // Remove test submissions and attempt counters before removing
  // eligible unpublished revisions.
  if (revisionIds.length > 0) {
    await prisma.challengeSubmission.deleteMany({
      where: {
        challenge_revision_id: {
          in: revisionIds,
        },
      },
    });

    await prisma.userChallengeAttempt.deleteMany({
      where: {
        challenge_revision_id: {
          in: revisionIds,
        },
      },
    });
  }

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

  // Reviews are append-only and retain their associated revisions.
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

  const reviewedRevisionIds = new Set(reviewRecords.map((review) => review.challenge_revision_id));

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

  // Retain challenges that still have published or reviewed revisions.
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
  // User records are retained because append-only audit records
  // reference their IDs.
  await prisma.$disconnect();
});

async function createCategory() {
  const category = await prisma.challengeCategory.create({
    data: {
      name: "API Testing",
      slug: `api-testing-${randomUUID()}`,
      description: "PostgreSQL submission integration test category.",
      is_active: true,
    },
  });

  createdCategoryIds.push(category.id);

  return category;
}

function createAuthorContext(requestId = `submission-author-${randomUUID()}`) {
  return {
    userId: integrationAuthorId,
    actorRoleSnapshot: "CONTRIBUTOR",
    requestId,
  };
}

function createReviewerContext(requestId = `submission-reviewer-${randomUUID()}`) {
  return {
    userId: integrationReviewerId,
    actorRoleSnapshot: "ADMINISTRATOR",
    requestId,
  };
}

function createLearnerContext(
  idempotencyKey: string,
  requestId = `learner-submission-${randomUUID()}`,
) {
  return {
    userId: integrationLearnerId,
    actorRoleSnapshot: "LEARNER",
    requestId,
    idempotencyKey,
  };
}

async function createPublishedChallenge(
  evaluationMethod: "MANUAL" | "AUTOMATIC" = "MANUAL",
  maximumAttempts = 3,
) {
  const category = await createCategory();

  const created = await createChallenge(
    {
      ...INPUT,
      categoryId: category.id,
      maximumAttempts,
    },
    createAuthorContext(),
    dependencies,
  );

  createdChallengeIds.push(created.challenge.id);

  await prisma.challengeEvaluationConfig.create({
    data: {
      challenge_revision_id: created.revision.id,
      evaluation_method: evaluationMethod,
      configuration: EVALUATION_CONFIGURATION,
      schema_version: 1,
    },
  });

  await submitChallengeRevision(
    created.challenge.id,
    created.revision.id,
    createAuthorContext(),
    dependencies,
  );

  const approved = await reviewChallengeRevision(
    created.challenge.id,
    created.revision.id,
    {
      decision: "APPROVE",
    },
    createReviewerContext(),
    dependencies,
  );

  const published = await publishChallengeRevision(
    created.challenge.id,
    approved.revision.id,
    createReviewerContext(),
    dependencies,
  );

  return {
    challenge: created.challenge,
    revision: published.revision,
    category,
  };
}

describe("PostgreSQL learner challenge submissions", () => {
  it("persists a manual submission, reserves an attempt and writes an audit event", async () => {
    const published = await createPublishedChallenge("MANUAL");
    const requestId = `submission-manual-${randomUUID()}`;
    const idempotencyKey = randomUUID();

    const result = await createChallengeSubmission(
      published.challenge.id,
      published.revision.id,
      {
        response: RESPONSE,
      },
      createLearnerContext(idempotencyKey, requestId),
      dependencies,
    );

    expect(result).toMatchObject({
      submission: {
        challengeId: published.challenge.id,
        revisionId: published.revision.id,
        attemptNumber: 1,
        status: "PENDING_REVIEW",
        submittedAt: expect.any(Date),
        createdAt: expect.any(Date),
      },
      attempts: {
        used: 1,
        maximum: 3,
        remaining: 2,
      },
      replayed: false,
    });

    const persistedSubmission = await prisma.challengeSubmission.findUnique({
      where: {
        id: result.submission.id,
      },
    });

    expect(persistedSubmission).toMatchObject({
      id: result.submission.id,
      user_id: integrationLearnerId,
      challenge_revision_id: published.revision.id,
      attempt_number: 1,
      idempotency_key: idempotencyKey,
      status: "PENDING_REVIEW",
      response_payload: RESPONSE,
    });

    const attemptCounter = await prisma.userChallengeAttempt.findUnique({
      where: {
        user_id_challenge_revision_id: {
          user_id: integrationLearnerId,
          challenge_revision_id: published.revision.id,
        },
      },
    });

    expect(attemptCounter?.attempts_used).toBe(1);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: requestId,
        action: "CHALLENGE_SUBMISSION_CREATED",
        entity_id: result.submission.id,
      },
    });

    expect(auditEvent).not.toBeNull();

    expect(auditEvent).toMatchObject({
      actor_user_id: integrationLearnerId,
      actor_role_snapshot: "LEARNER",
      action: "CHALLENGE_SUBMISSION_CREATED",
      entity_type: "CHALLENGE_SUBMISSION",
      entity_id: result.submission.id,
      request_id: requestId,
    });

    expect(JSON.stringify(auditEvent?.after_data)).not.toContain(RESPONSE.answer);
  });

  it("sets automatically evaluated submissions to RECEIVED", async () => {
    const published = await createPublishedChallenge("AUTOMATIC");

    const result = await createChallengeSubmission(
      published.challenge.id,
      published.revision.id,
      {
        response: RESPONSE,
      },
      createLearnerContext(randomUUID()),
      dependencies,
    );

    expect(result.submission.status).toBe("RECEIVED");
    expect(result.attempts).toEqual({
      used: 1,
      maximum: 3,
      remaining: 2,
    });

    const persistedSubmission = await prisma.challengeSubmission.findUnique({
      where: {
        id: result.submission.id,
      },
    });

    expect(persistedSubmission?.status).toBe("RECEIVED");
  });

  it("replays an identical request without consuming another attempt", async () => {
    const published = await createPublishedChallenge("MANUAL");
    const idempotencyKey = randomUUID();
    const requestId = `submission-replay-${randomUUID()}`;

    const first = await createChallengeSubmission(
      published.challenge.id,
      published.revision.id,
      {
        response: RESPONSE,
      },
      createLearnerContext(idempotencyKey, requestId),
      dependencies,
    );

    const replay = await createChallengeSubmission(
      published.challenge.id,
      published.revision.id,
      {
        response: RESPONSE,
      },
      createLearnerContext(idempotencyKey, requestId),
      dependencies,
    );

    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);

    expect(replay.submission.id).toBe(first.submission.id);
    expect(replay.submission.attemptNumber).toBe(1);

    expect(replay.attempts).toEqual({
      used: 1,
      maximum: 3,
      remaining: 2,
    });

    const submissionCount = await prisma.challengeSubmission.count({
      where: {
        user_id: integrationLearnerId,
        challenge_revision_id: published.revision.id,
      },
    });

    expect(submissionCount).toBe(1);

    const attemptCounter = await prisma.userChallengeAttempt.findUnique({
      where: {
        user_id_challenge_revision_id: {
          user_id: integrationLearnerId,
          challenge_revision_id: published.revision.id,
        },
      },
    });

    expect(attemptCounter?.attempts_used).toBe(1);
  });

  it("rejects reuse of an idempotency key with a different response", async () => {
    const published = await createPublishedChallenge("MANUAL");
    const idempotencyKey = randomUUID();

    await createChallengeSubmission(
      published.challenge.id,
      published.revision.id,
      {
        response: RESPONSE,
      },
      createLearnerContext(idempotencyKey),
      dependencies,
    );

    await expect(
      createChallengeSubmission(
        published.challenge.id,
        published.revision.id,
        {
          response: {
            answer: "A different learner response.",
          },
        },
        createLearnerContext(idempotencyKey),
        dependencies,
      ),
    ).rejects.toBeInstanceOf(SubmissionIdempotencyConflictError);

    const attemptCounter = await prisma.userChallengeAttempt.findUnique({
      where: {
        user_id_challenge_revision_id: {
          user_id: integrationLearnerId,
          challenge_revision_id: published.revision.id,
        },
      },
    });

    expect(attemptCounter?.attempts_used).toBe(1);
  });

  it("rolls back the attempt reservation when audit persistence fails", async () => {
    const published = await createPublishedChallenge("MANUAL");
    const idempotencyKey = randomUUID();

    // audit_logs.request_id is VARCHAR(100).
    // This invalid request ID causes the audit insert to fail after
    // the attempt reservation and submission creation have occurred.
    const invalidRequestId = "r".repeat(101);

    await expect(
      createChallengeSubmission(
        published.challenge.id,
        published.revision.id,
        {
          response: RESPONSE,
        },
        createLearnerContext(idempotencyKey, invalidRequestId),
        dependencies,
      ),
    ).rejects.toThrow();

    const persistedSubmission = await prisma.challengeSubmission.findUnique({
      where: {
        user_id_idempotency_key: {
          user_id: integrationLearnerId,
          idempotency_key: idempotencyKey,
        },
      },
    });

    expect(persistedSubmission).toBeNull();

    const attemptCounter = await prisma.userChallengeAttempt.findUnique({
      where: {
        user_id_challenge_revision_id: {
          user_id: integrationLearnerId,
          challenge_revision_id: published.revision.id,
        },
      },
    });

    expect(attemptCounter).toBeNull();

    const submissionCount = await prisma.challengeSubmission.count({
      where: {
        challenge_revision_id: published.revision.id,
        user_id: integrationLearnerId,
      },
    });

    expect(submissionCount).toBe(0);

    const auditEvent = await prisma.auditLog.findFirst({
      where: {
        request_id: invalidRequestId,
        action: "CHALLENGE_SUBMISSION_CREATED",
      },
    });

    expect(auditEvent).toBeNull();

    // A subsequent valid request must still receive attempt number one.
    const retry = await createChallengeSubmission(
      published.challenge.id,
      published.revision.id,
      {
        response: RESPONSE,
      },
      createLearnerContext(idempotencyKey),
      dependencies,
    );

    expect(retry.submission.attemptNumber).toBe(1);
    expect(retry.attempts).toEqual({
      used: 1,
      maximum: 3,
      remaining: 2,
    });
  });

  it("returns the same submission for concurrent requests using the same idempotency key", async () => {
    const published = await createPublishedChallenge("MANUAL");
    const idempotencyKey = randomUUID();

    const results = await Promise.all([
      createChallengeSubmission(
        published.challenge.id,
        published.revision.id,
        {
          response: RESPONSE,
        },
        createLearnerContext(idempotencyKey, `submission-concurrent-one-${randomUUID()}`),
        dependencies,
      ),
      createChallengeSubmission(
        published.challenge.id,
        published.revision.id,
        {
          response: RESPONSE,
        },
        createLearnerContext(idempotencyKey, `submission-concurrent-two-${randomUUID()}`),
        dependencies,
      ),
    ]);

    expect(results).toHaveLength(2);

    expect(results[0]?.submission.id).toBe(results[1]?.submission.id);

    expect(results.filter((result) => !result.replayed)).toHaveLength(1);
    expect(results.filter((result) => result.replayed)).toHaveLength(1);

    const submissionCount = await prisma.challengeSubmission.count({
      where: {
        user_id: integrationLearnerId,
        challenge_revision_id: published.revision.id,
      },
    });

    expect(submissionCount).toBe(1);

    const attemptCounter = await prisma.userChallengeAttempt.findUnique({
      where: {
        user_id_challenge_revision_id: {
          user_id: integrationLearnerId,
          challenge_revision_id: published.revision.id,
        },
      },
    });

    expect(attemptCounter?.attempts_used).toBe(1);
  });

  it("allows only one concurrent request to reserve the final available attempt", async () => {
    const published = await createPublishedChallenge("MANUAL", 1);

    const results = await Promise.allSettled([
      createChallengeSubmission(
        published.challenge.id,
        published.revision.id,
        {
          response: {
            answer: "First concurrent response.",
          },
        },
        createLearnerContext(randomUUID(), `submission-final-attempt-one-${randomUUID()}`),
        dependencies,
      ),
      createChallengeSubmission(
        published.challenge.id,
        published.revision.id,
        {
          response: {
            answer: "Second concurrent response.",
          },
        },
        createLearnerContext(randomUUID(), `submission-final-attempt-two-${randomUUID()}`),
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
      expect(rejection.reason).toBeInstanceOf(SubmissionAttemptLimitExceededError);
    }

    const attemptCounter = await prisma.userChallengeAttempt.findUnique({
      where: {
        user_id_challenge_revision_id: {
          user_id: integrationLearnerId,
          challenge_revision_id: published.revision.id,
        },
      },
    });

    expect(attemptCounter?.attempts_used).toBe(1);

    const submissionCount = await prisma.challengeSubmission.count({
      where: {
        user_id: integrationLearnerId,
        challenge_revision_id: published.revision.id,
      },
    });

    expect(submissionCount).toBe(1);

    const auditEvents = await prisma.auditLog.findMany({
      where: {
        entity_type: "CHALLENGE_SUBMISSION",
        entity_id: successfulResults[0]?.value.submission.id,
      },
    });

    expect(auditEvents).toHaveLength(1);
  });
});
