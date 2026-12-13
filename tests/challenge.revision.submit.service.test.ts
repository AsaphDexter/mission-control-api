import { describe, expect, it, vi } from "vitest";

import {
  ChallengeRevisionConflictError,
  ChallengeRevisionNotFoundError,
} from "../src/modules/challenges/challenge.errors.js";

import {
  submitChallengeRevision,
  type ChallengeServiceDependencies,
  type CreateChallengeContext,
} from "../src/modules/challenges/challenge.service.js";

const USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const OTHER_USER_ID = "9e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "6e1c9c0a-3d24-4a77-a1b3-123456789abc";

const CREATED_AT = new Date("2026-12-01T10:00:00.000Z");
const SUBMITTED_AT = new Date("2026-12-12T10:00:00.000Z");

const CATEGORY = {
  id: CATEGORY_ID,
  name: "API Testing",
  slug: "api-testing",
};

const CHALLENGE = {
  id: CHALLENGE_ID,
  created_by: USER_ID,
  archived_at: null,
};

const DRAFT_REVISION = {
  id: REVISION_ID,
  challenge_id: CHALLENGE_ID,
  revision_number: 2,
  category_id: CATEGORY_ID,
  title: "Test a REST API",
  description: "Assess your ability to test a REST API.",
  instructions: "Design and execute a set of API tests.",
  challenge_type: "API_ASSERTION",
  difficulty: "INTERMEDIATE",
  maximum_score: 100,
  passing_score: 70,
  maximum_attempts: 3,
  learning_objectives: [
    "Identify API validation requirements",
    "Design positive and negative tests",
  ],
  status: "DRAFT",
  submitted_at: null,
  created_by: USER_ID,
  published_at: null,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  category: CATEGORY,
};

const SUBMITTED_REVISION = {
  ...DRAFT_REVISION,
  status: "PENDING_REVIEW",
  submitted_at: SUBMITTED_AT,
};

const CONTEXT = {
  userId: USER_ID,
  actorRoleSnapshot: "CONTRIBUTOR",
  requestId: "request-challenge-revision-submit-001",
} satisfies CreateChallengeContext;

function createMockDependencies() {
  const findChallenge = vi.fn().mockResolvedValue(CHALLENGE);
  const findRevision = vi.fn().mockResolvedValue(DRAFT_REVISION);
  const updateRevisionRecord = vi.fn().mockResolvedValue({ count: 1 });
  const findSubmittedRevision = vi.fn().mockResolvedValue(SUBMITTED_REVISION);
  const createAuditRecord = vi.fn().mockResolvedValue({
    id: "audit-challenge-submit-001",
  });

  const transactionClient = {
    challenge: {
      findUnique: findChallenge,
    },
    challengeRevision: {
      findFirst: findRevision,
      updateMany: updateRevisionRecord,
      findUnique: findSubmittedRevision,
    },
    auditLog: {
      create: createAuditRecord,
    },
  };

  const runTransaction = vi.fn(
    async (callback: (transaction: typeof transactionClient) => Promise<unknown>) =>
      callback(transactionClient),
  );

  const dependencies = {
    prisma: {
      $transaction: runTransaction,
    },
  } as unknown as ChallengeServiceDependencies;

  return {
    dependencies,
    mocks: {
      findChallenge,
      findRevision,
      updateRevisionRecord,
      findSubmittedRevision,
      createAuditRecord,
      runTransaction,
    },
  };
}

describe("Challenge revision submission service", () => {
  it("submits an unsubmitted draft revision and records an audit event", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const result = await submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies);

    expect(result).toEqual(SUBMITTED_REVISION);

    expect(mocks.runTransaction).toHaveBeenCalledOnce();

    expect(mocks.findChallenge).toHaveBeenCalledWith({
      where: {
        id: CHALLENGE_ID,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    expect(mocks.findRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: REVISION_ID,
          challenge_id: CHALLENGE_ID,
        },
      }),
    );

    expect(mocks.updateRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: REVISION_ID,
          challenge_id: CHALLENGE_ID,
          revision_number: DRAFT_REVISION.revision_number,
          category_id: CATEGORY_ID,
          status: "DRAFT",
          submitted_at: null,
          updated_at: CREATED_AT,
        }),
        data: {
          status: "PENDING_REVIEW",
          submitted_at: expect.any(Date),
        },
      }),
    );

    expect(mocks.findSubmittedRevision).toHaveBeenCalledWith({
      where: {
        id: REVISION_ID,
      },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    expect(mocks.createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor_user_id: USER_ID,
          actor_role_snapshot: "CONTRIBUTOR",
          action: "CHALLENGE_REVISION_SUBMITTED",
          entity_type: "CHALLENGE_REVISION",
          entity_id: REVISION_ID,
          request_id: CONTEXT.requestId,
          before_data: expect.objectContaining({
            revisionNumber: 2,
            status: "DRAFT",
            submittedAt: null,
          }),
          after_data: expect.objectContaining({
            revisionNumber: 2,
            status: "PENDING_REVIEW",
            submittedAt: SUBMITTED_AT.toISOString(),
          }),
        }),
      }),
    );
  });

  it("returns not found when the challenge does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallenge.mockResolvedValue(null);

    await expect(
      submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.findRevision).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("does not allow another contributor to submit the challenge", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallenge.mockResolvedValue({
      ...CHALLENGE,
      created_by: OTHER_USER_ID,
    });

    await expect(
      submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.findRevision).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects submission for an archived challenge", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallenge.mockResolvedValue({
      ...CHALLENGE,
      archived_at: CREATED_AT,
    });

    await expect(
      submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.findRevision).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns not found when the requested revision does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision.mockResolvedValue(null);

    await expect(
      submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects a revision that is not in DRAFT status", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision.mockResolvedValue({
      ...DRAFT_REVISION,
      status: "PENDING_REVIEW",
      submitted_at: SUBMITTED_AT,
    });

    await expect(
      submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects a draft revision that already has a submission timestamp", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision.mockResolvedValue({
      ...DRAFT_REVISION,
      submitted_at: SUBMITTED_AT,
    });

    await expect(
      submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects submission when the conditional update detects a concurrent change", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.updateRevisionRecord.mockResolvedValue({ count: 0 });

    await expect(
      submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.findSubmittedRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns not found when the submitted revision cannot be retrieved", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findSubmittedRevision.mockResolvedValue(null);

    await expect(
      submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.updateRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates an audit-log failure during submission", async () => {
    const { dependencies, mocks } = createMockDependencies();
    const auditError = new Error("Audit persistence failed.");

    mocks.createAuditRecord.mockRejectedValue(auditError);

    await expect(
      submitChallengeRevision(CHALLENGE_ID, REVISION_ID, CONTEXT, dependencies),
    ).rejects.toBe(auditError);

    expect(mocks.updateRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.findSubmittedRevision).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});
