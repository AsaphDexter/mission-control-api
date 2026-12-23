import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "../src/generated/prisma/client.js";
import {
  InvalidSubmissionInputError,
  SubmissionAttemptLimitExceededError,
  SubmissionChallengeNotFoundError,
  SubmissionConfigurationUnavailableError,
  SubmissionIdempotencyConflictError,
} from "../src/modules/submissions/submission.errors.js";
import { createChallengeSubmission } from "../src/modules/submissions/submission.service.js";

const USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "7e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CREATED_AT = new Date("2026-12-20T10:00:00.000Z");
const IDEMPOTENCY_KEY = "submission-request-001";

const RESPONSE = {
  answer: "My answer",
};

const SUBMISSION = {
  id: "submission-001",
  challenge_revision_id: REVISION_ID,
  attempt_number: 1,
  status: "PENDING_REVIEW",
  submitted_at: CREATED_AT,
  created_at: CREATED_AT,
};

const findExistingSubmission = vi.fn();
const createSubmissionRecord = vi.fn();
const findPublishedRevision = vi.fn();
const findSubmissionRevision = vi.fn();
const upsertAttemptCounter = vi.fn();
const updateAttemptCounter = vi.fn();
const findAttemptCounter = vi.fn();
const createAuditRecord = vi.fn();
const runTransaction = vi.fn();

const transactionClient = {
  challengeSubmission: {
    findUnique: findExistingSubmission,
    create: createSubmissionRecord,
  },
  challengeRevision: {
    findFirst: findPublishedRevision,
    findUnique: findSubmissionRevision,
  },
  userChallengeAttempt: {
    upsert: upsertAttemptCounter,
    updateMany: updateAttemptCounter,
    findUnique: findAttemptCounter,
  },
  auditLog: {
    create: createAuditRecord,
  },
};

const prismaMock = {
  challengeSubmission: {
    findUnique: findExistingSubmission,
  },
  challengeRevision: {
    findUnique: findSubmissionRevision,
  },
  userChallengeAttempt: {
    findUnique: findAttemptCounter,
  },
  $transaction: runTransaction,
} as unknown as PrismaClient;

const context = {
  userId: USER_ID,
  actorRoleSnapshot: null,
  requestId: "request-001",
  idempotencyKey: IDEMPOTENCY_KEY,
};

const dependencies = {
  prisma: prismaMock,
};

function createRequestHash(response: Record<string, unknown>): string {
  const canonicalResponse = JSON.stringify(
    Object.fromEntries(
      Object.entries(response).sort(([left], [right]) =>
        left < right ? -1 : left > right ? 1 : 0,
      ),
    ),
  );

  return createHash("sha256")
    .update(`${CHALLENGE_ID}\n${REVISION_ID}\n${canonicalResponse}`)
    .digest("hex");
}

function existingSubmission(requestHash: string) {
  return {
    ...SUBMISSION,
    request_hash: requestHash,
  };
}

describe("Challenge submission service", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    findExistingSubmission.mockResolvedValue(null);

    createSubmissionRecord.mockResolvedValue(SUBMISSION);

    findPublishedRevision.mockResolvedValue({
      id: REVISION_ID,
      maximum_attempts: 3,
      evaluation_config: {
        evaluation_method: "MANUAL",
      },
    });

    findSubmissionRevision.mockResolvedValue({
      maximum_attempts: 3,
    });

    upsertAttemptCounter.mockResolvedValue({
      attempts_used: 0,
    });

    updateAttemptCounter.mockResolvedValue({
      count: 1,
    });

    findAttemptCounter.mockResolvedValue({
      attempts_used: 1,
    });

    createAuditRecord.mockResolvedValue({
      id: "audit-001",
    });

    runTransaction.mockImplementation(
      async (callback: (transaction: typeof transactionClient) => Promise<unknown>) =>
        callback(transactionClient),
    );
  });

  it("creates a manual submission and reserves one attempt", async () => {
    const result = await createChallengeSubmission(
      CHALLENGE_ID,
      REVISION_ID,
      { response: RESPONSE },
      context,
      dependencies,
    );

    expect(result).toMatchObject({
      submission: {
        id: SUBMISSION.id,
        challengeId: CHALLENGE_ID,
        revisionId: REVISION_ID,
        attemptNumber: 1,
        status: "PENDING_REVIEW",
        submittedAt: CREATED_AT,
      },
      attempts: {
        used: 1,
        maximum: 3,
        remaining: 2,
      },
      replayed: false,
    });

    expect(upsertAttemptCounter).toHaveBeenCalledOnce();
    expect(updateAttemptCounter).toHaveBeenCalledOnce();
    expect(createSubmissionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("sets automatically evaluated submissions to RECEIVED", async () => {
    findPublishedRevision.mockResolvedValue({
      id: REVISION_ID,
      maximum_attempts: 3,
      evaluation_config: {
        evaluation_method: "AUTOMATIC",
      },
    });

    createSubmissionRecord.mockResolvedValue({
      ...SUBMISSION,
      status: "RECEIVED",
    });

    const result = await createChallengeSubmission(
      CHALLENGE_ID,
      REVISION_ID,
      { response: RESPONSE },
      context,
      dependencies,
    );

    expect(result.submission.status).toBe("RECEIVED");

    expect(createSubmissionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "RECEIVED",
        }),
      }),
    );
  });

  it("returns the original submission for an identical idempotent request", async () => {
    findExistingSubmission.mockResolvedValue(existingSubmission(createRequestHash(RESPONSE)));

    findSubmissionRevision.mockResolvedValue({
      maximum_attempts: 3,
    });

    findAttemptCounter.mockResolvedValue({
      attempts_used: 1,
    });

    const result = await createChallengeSubmission(
      CHALLENGE_ID,
      REVISION_ID,
      { response: RESPONSE },
      context,
      dependencies,
    );

    expect(result).toMatchObject({
      submission: {
        id: SUBMISSION.id,
        attemptNumber: 1,
      },
      attempts: {
        used: 1,
        maximum: 3,
        remaining: 2,
      },
      replayed: true,
    });

    expect(findPublishedRevision).not.toHaveBeenCalled();
    expect(upsertAttemptCounter).not.toHaveBeenCalled();
    expect(updateAttemptCounter).not.toHaveBeenCalled();
    expect(createSubmissionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("treats JSON objects with different property ordering as the same request", async () => {
    const reorderedResponse = {
      second: "value",
      first: "value",
    };

    const originalResponse = {
      first: "value",
      second: "value",
    };

    findExistingSubmission.mockResolvedValue(
      existingSubmission(createRequestHash(originalResponse)),
    );

    findSubmissionRevision.mockResolvedValue({
      maximum_attempts: 3,
    });

    findAttemptCounter.mockResolvedValue({
      attempts_used: 1,
    });

    const result = await createChallengeSubmission(
      CHALLENGE_ID,
      REVISION_ID,
      { response: reorderedResponse },
      context,
      dependencies,
    );

    expect(result.replayed).toBe(true);
    expect(createSubmissionRecord).not.toHaveBeenCalled();
  });

  it("rejects reuse of an idempotency key with a different request", async () => {
    findExistingSubmission.mockResolvedValue(existingSubmission("different-request-hash"));

    await expect(
      createChallengeSubmission(
        CHALLENGE_ID,
        REVISION_ID,
        { response: RESPONSE },
        context,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(SubmissionIdempotencyConflictError);

    expect(findPublishedRevision).not.toHaveBeenCalled();
    expect(createSubmissionRecord).not.toHaveBeenCalled();
  });

  it("rejects submissions for unavailable published revisions", async () => {
    findPublishedRevision.mockResolvedValue(null);

    await expect(
      createChallengeSubmission(
        CHALLENGE_ID,
        REVISION_ID,
        { response: RESPONSE },
        context,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(SubmissionChallengeNotFoundError);

    expect(upsertAttemptCounter).not.toHaveBeenCalled();
    expect(createSubmissionRecord).not.toHaveBeenCalled();
  });

  it("rejects submissions without an evaluation configuration", async () => {
    findPublishedRevision.mockResolvedValue({
      id: REVISION_ID,
      maximum_attempts: 3,
      evaluation_config: null,
    });

    await expect(
      createChallengeSubmission(
        CHALLENGE_ID,
        REVISION_ID,
        { response: RESPONSE },
        context,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(SubmissionConfigurationUnavailableError);

    expect(upsertAttemptCounter).not.toHaveBeenCalled();
    expect(createSubmissionRecord).not.toHaveBeenCalled();
  });

  it("rejects submissions when the attempt limit has been reached", async () => {
    updateAttemptCounter.mockResolvedValue({
      count: 0,
    });

    await expect(
      createChallengeSubmission(
        CHALLENGE_ID,
        REVISION_ID,
        { response: RESPONSE },
        context,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(SubmissionAttemptLimitExceededError);

    expect(createSubmissionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects an empty response object", async () => {
    await expect(
      createChallengeSubmission(CHALLENGE_ID, REVISION_ID, { response: {} }, context, dependencies),
    ).rejects.toBeInstanceOf(InvalidSubmissionInputError);

    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects a blank idempotency key", async () => {
    await expect(
      createChallengeSubmission(
        CHALLENGE_ID,
        REVISION_ID,
        { response: RESPONSE },
        {
          ...context,
          idempotencyKey: "   ",
        },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidSubmissionInputError);

    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects an idempotency key longer than 128 characters", async () => {
    await expect(
      createChallengeSubmission(
        CHALLENGE_ID,
        REVISION_ID,
        { response: RESPONSE },
        {
          ...context,
          idempotencyKey: "x".repeat(129),
        },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidSubmissionInputError);

    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("does not include the learner response in the audit record", async () => {
    await createChallengeSubmission(
      CHALLENGE_ID,
      REVISION_ID,
      { response: RESPONSE },
      context,
      dependencies,
    );

    const auditData = createAuditRecord.mock.calls[0][0].data;

    expect(auditData.action).toBe("CHALLENGE_SUBMISSION_CREATED");
    expect(auditData.after_data).not.toHaveProperty("response");
    expect(auditData.after_data).not.toHaveProperty("response_payload");
    expect(JSON.stringify(auditData)).not.toContain("My answer");
  });
});
