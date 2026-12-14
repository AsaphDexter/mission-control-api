import { describe, expect, it, vi } from "vitest";

import {
  ChallengeRevisionConflictError,
  ChallengeRevisionNotFoundError,
} from "../src/modules/challenges/challenge.errors.js";

import {
  publishChallengeRevision,
  type ChallengeServiceDependencies,
  type CreateChallengeContext,
} from "../src/modules/challenges/challenge.service.js";

const PUBLISHER_ID = "9e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "6e1c9c0a-3d24-4a77-a1b3-123456789abc";
const PREVIOUS_REVISION_ID = "7e1c9c0a-3d24-4a77-a1b3-123456789abc";

const CREATED_AT = new Date("2026-12-01T10:00:00.000Z");
const SUBMITTED_AT = new Date("2026-12-10T10:00:00.000Z");
const PREVIOUS_PUBLISHED_AT = new Date("2026-12-05T10:00:00.000Z");
const PUBLISHED_AT = new Date("2026-12-12T10:00:00.000Z");

const CATEGORY = {
  id: CATEGORY_ID,
  name: "API Testing",
  slug: "api-testing",
};

const CHALLENGE = {
  id: CHALLENGE_ID,
  archived_at: null,
};

const APPROVED_REVISION = {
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
  status: "APPROVED",
  submitted_at: SUBMITTED_AT,
  published_at: null,
  updated_at: SUBMITTED_AT,
};

const PREVIOUS_PUBLISHED_REVISION = {
  id: PREVIOUS_REVISION_ID,
  revision_number: 1,
  published_at: PREVIOUS_PUBLISHED_AT,
};

const PUBLISHED_REVISION = {
  ...APPROVED_REVISION,
  status: "PUBLISHED",
  published_at: PUBLISHED_AT,
  category: CATEGORY,
};

const PUBLISHER_CONTEXT = {
  userId: PUBLISHER_ID,
  actorRoleSnapshot: "ADMINISTRATOR",
  requestId: "request-challenge-publish-001",
} satisfies CreateChallengeContext;

function createMockDependencies() {
  const findChallenge = vi.fn().mockResolvedValue(CHALLENGE);
  const findChallengeRevision = vi.fn();
  const updateChallengeRevision = vi.fn().mockResolvedValue({ count: 1 });
  const findPublishedRevision = vi.fn().mockResolvedValue(PUBLISHED_REVISION);
  const createAuditRecord = vi.fn().mockResolvedValue({ id: "audit-challenge-publish-001" });

  const transactionClient = {
    challenge: {
      findUnique: findChallenge,
    },
    challengeRevision: {
      findFirst: findChallengeRevision,
      updateMany: updateChallengeRevision,
      findUnique: findPublishedRevision,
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
      findChallengeRevision,
      updateChallengeRevision,
      findPublishedRevision,
      createAuditRecord,
      runTransaction,
    },
  };
}

describe("Challenge revision publication service", () => {
  it("publishes an approved revision when no previous publication exists", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeRevision
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(null);
    mocks.findPublishedRevision.mockResolvedValue(PUBLISHED_REVISION);

    const result = await publishChallengeRevision(
      CHALLENGE_ID,
      REVISION_ID,
      PUBLISHER_CONTEXT,
      dependencies,
    );

    expect(result).toEqual({
      revision: PUBLISHED_REVISION,
      supersededRevision: null,
    });
    expect(mocks.findChallenge).toHaveBeenCalledOnce();
    expect(mocks.findChallengeRevision).toHaveBeenCalledTimes(2);
    expect(mocks.updateChallengeRevision).toHaveBeenCalledOnce();
    expect(mocks.updateChallengeRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: REVISION_ID,
          challenge_id: CHALLENGE_ID,
          status: "APPROVED",
          submitted_at: SUBMITTED_AT,
          published_at: null,
          updated_at: SUBMITTED_AT,
        }),
        data: {
          status: "PUBLISHED",
          published_at: expect.any(Date),
        },
      }),
    );

    expect(mocks.createAuditRecord).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actor_user_id: PUBLISHER_ID,
        actor_role_snapshot: "ADMINISTRATOR",
        action: "CHALLENGE_REVISION_PUBLISHED",
        entity_type: "CHALLENGE_REVISION",
        entity_id: REVISION_ID,
        request_id: PUBLISHER_CONTEXT.requestId,
        before_data: expect.objectContaining({
          status: "APPROVED",
          previousPublishedRevisionId: null,
        }),
        after_data: expect.objectContaining({
          status: "PUBLISHED",
          supersededRevisionId: null,
        }),
      }),
    });
  });

  it("supersedes the previous publication before publishing its replacement", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeRevision
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(PREVIOUS_PUBLISHED_REVISION);
    mocks.findPublishedRevision.mockResolvedValue(PUBLISHED_REVISION);

    const result = await publishChallengeRevision(
      CHALLENGE_ID,
      REVISION_ID,
      PUBLISHER_CONTEXT,
      dependencies,
    );

    expect(result.revision).toEqual(PUBLISHED_REVISION);
    expect(result.supersededRevision).toEqual({
      ...PREVIOUS_PUBLISHED_REVISION,
      status: "SUPERSEDED",
    });
    expect(result.supersededRevision?.published_at).toBe(PREVIOUS_PUBLISHED_AT);

    expect(mocks.updateChallengeRevision).toHaveBeenCalledTimes(2);
    expect(mocks.updateChallengeRevision).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          id: PREVIOUS_REVISION_ID,
          challenge_id: CHALLENGE_ID,
          status: "PUBLISHED",
          published_at: PREVIOUS_PUBLISHED_AT,
        },
        data: {
          status: "SUPERSEDED",
        },
      }),
    );
    expect(mocks.updateChallengeRevision).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          id: REVISION_ID,
          status: "APPROVED",
          published_at: null,
        }),
        data: expect.objectContaining({
          status: "PUBLISHED",
          published_at: expect.any(Date),
        }),
      }),
    );

    expect(mocks.createAuditRecord).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "CHALLENGE_REVISION_PUBLISHED",
        entity_id: REVISION_ID,
        after_data: expect.objectContaining({
          status: "PUBLISHED",
          supersededRevisionId: PREVIOUS_REVISION_ID,
        }),
      }),
    });
  });

  it.each([
    "DRAFT",
    "PENDING_REVIEW",
    "CHANGES_REQUESTED",
    "PUBLISHED",
    "REJECTED",
    "SUPERSEDED",
    "ARCHIVED",
  ])("rejects publication when the revision status is %s", async (status) => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeRevision.mockResolvedValue({
      ...APPROVED_REVISION,
      status,
    });

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateChallengeRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects an approved revision that already has a publication timestamp", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeRevision.mockResolvedValue({
      ...APPROVED_REVISION,
      published_at: PREVIOUS_PUBLISHED_AT,
    });

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateChallengeRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns not found when the challenge does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();
    mocks.findChallenge.mockResolvedValue(null);

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.findChallengeRevision).not.toHaveBeenCalled();
  });

  it("rejects publication for an archived challenge", async () => {
    const { dependencies, mocks } = createMockDependencies();
    mocks.findChallenge.mockResolvedValue({
      ...CHALLENGE,
      archived_at: CREATED_AT,
    });

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.findChallengeRevision).not.toHaveBeenCalled();
    expect(mocks.updateChallengeRevision).not.toHaveBeenCalled();
  });

  it("returns not found when the revision does not belong to the challenge", async () => {
    const { dependencies, mocks } = createMockDependencies();
    mocks.findChallengeRevision.mockResolvedValue(null);

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.updateChallengeRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("does not publish the replacement when superseding the previous publication fails", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeRevision
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(PREVIOUS_PUBLISHED_REVISION);
    mocks.updateChallengeRevision.mockResolvedValueOnce({ count: 0 });

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateChallengeRevision).toHaveBeenCalledOnce();
    expect(mocks.findPublishedRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects publication when the conditional update detects a stale revision", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeRevision
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(null);
    mocks.updateChallengeRevision.mockResolvedValueOnce({ count: 0 });

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateChallengeRevision).toHaveBeenCalledOnce();
    expect(mocks.findPublishedRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns not found when the published revision cannot be retrieved", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeRevision
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(null);
    mocks.findPublishedRevision.mockResolvedValue(null);

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.updateChallengeRevision).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates an audit-log failure during publication", async () => {
    const { dependencies, mocks } = createMockDependencies();
    const auditError = new Error("Challenge publication audit failed.");

    mocks.findChallengeRevision
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(null);
    mocks.findPublishedRevision.mockResolvedValue(PUBLISHED_REVISION);
    mocks.createAuditRecord.mockRejectedValue(auditError);

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBe(auditError);

    expect(mocks.updateChallengeRevision).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });

  it("converts a concurrent publication unique-constraint violation into a revision conflict", async () => {
    const { dependencies, mocks } = createMockDependencies();
    const uniqueConstraintError = { code: "P2002" };

    mocks.runTransaction.mockRejectedValue(uniqueConstraintError);

    await expect(
      publishChallengeRevision(CHALLENGE_ID, REVISION_ID, PUBLISHER_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);
  });
});
