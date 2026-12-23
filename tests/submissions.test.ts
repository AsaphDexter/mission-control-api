import { createHash } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "../src/generated/prisma/client.js";
import { buildApp } from "../src/app.js";
import { createAccessToken } from "../src/modules/auth/security/access-token.js";

const TEST_USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const TEST_SESSION_ID = "f13c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "7e1c9c0a-3d24-4a77-a1b3-123456789abc";

const TEST_JWT_KEY = Buffer.alloc(32, 0x73);
const TEST_JWT_SECRET = TEST_JWT_KEY.toString("base64url");

const CREATED_AT = new Date("2026-12-20T10:00:00.000Z");

const findUser = vi.fn();
const findActiveSessionToken = vi.fn();
const findRolePermissions = vi.fn();

const findExistingSubmission = vi.fn();
const createSubmissionRecord = vi.fn();
const findPublishedRevision = vi.fn();
const findSubmissionRevision = vi.fn();
const upsertAttemptCounter = vi.fn();
const updateAttemptCounter = vi.fn();
const findAttemptCounter = vi.fn();
const createAuditRecord = vi.fn();
const runTransaction = vi.fn();
const disconnect = vi.fn();

const PUBLISHED_REVISION = {
  id: REVISION_ID,
  maximum_attempts: 3,
  evaluation_config: {
    evaluation_method: "MANUAL",
  },
};

const SUBMISSION = {
  id: "submission-001",
  challenge_revision_id: REVISION_ID,
  attempt_number: 1,
  status: "PENDING_REVIEW",
  submitted_at: CREATED_AT,
  created_at: CREATED_AT,
};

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
  user: {
    findUnique: findUser,
  },
  refreshToken: {
    findFirst: findActiveSessionToken,
  },
  rolePermission: {
    findMany: findRolePermissions,
  },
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
  $disconnect: disconnect,
} as unknown as PrismaClient;

let previousJwtSecret: string | undefined;

function activeUser(role = "LEARNER") {
  return {
    id: TEST_USER_ID,
    email: "learner@example.com",
    first_name: "Amina",
    last_name: "Okafor",
    display_name: "Amina",
    status: "ACTIVE",
    auth_version: 1,
    email_verified_at: CREATED_AT,
    user_roles: [
      {
        role: {
          code: role,
        },
      },
    ],
  };
}

describe("Challenge submission HTTP routes", () => {
  let app: ReturnType<typeof buildApp>;

  beforeAll(() => {
    previousJwtSecret = process.env.JWT_ACCESS_SECRET;
    process.env.JWT_ACCESS_SECRET = TEST_JWT_SECRET;
  });

  afterAll(() => {
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_ACCESS_SECRET;
    } else {
      process.env.JWT_ACCESS_SECRET = previousJwtSecret;
    }
  });

  beforeEach(() => {
    process.env.JWT_ACCESS_SECRET = TEST_JWT_SECRET;

    findUser.mockReset().mockResolvedValue(activeUser());

    findActiveSessionToken.mockReset().mockResolvedValue({
      id: "test-refresh-token-id",
    });

    findRolePermissions.mockReset().mockResolvedValue([]);

    findExistingSubmission.mockReset().mockResolvedValue(null);

    createSubmissionRecord.mockReset().mockResolvedValue(SUBMISSION);

    findPublishedRevision.mockReset().mockResolvedValue(PUBLISHED_REVISION);

    findSubmissionRevision.mockReset().mockResolvedValue({
      maximum_attempts: 3,
    });

    upsertAttemptCounter.mockReset().mockResolvedValue({
      attempts_used: 0,
    });

    updateAttemptCounter.mockReset().mockResolvedValue({
      count: 1,
    });

    findAttemptCounter.mockReset().mockResolvedValue({
      attempts_used: 1,
    });

    createAuditRecord.mockReset().mockResolvedValue({
      id: "audit-001",
    });

    runTransaction
      .mockReset()
      .mockImplementation(
        async (callback: (transaction: typeof transactionClient) => Promise<unknown>) =>
          callback(transactionClient),
      );

    disconnect.mockReset().mockResolvedValue(undefined);

    app = buildApp({
      logger: false,
      prisma: prismaMock,
    });
  });

  afterEach(async () => {
    await app.close();
  });

  async function makeAccessToken(): Promise<string> {
    return createAccessToken(TEST_USER_ID, 1, TEST_SESSION_ID);
  }

  function grantPermissions(...codes: string[]): void {
    findRolePermissions.mockResolvedValue(
      codes.map((code) => ({
        permission: {
          code,
        },
      })),
    );
  }

  function expectError(
    response: {
      statusCode: number;
      json: () => {
        error: {
          code: string;
          requestId: string;
        };
      };
    },
    statusCode: number,
    code: string,
  ): void {
    expect(response.statusCode).toBe(statusCode);
    expect(response.json()).toMatchObject({
      error: {
        code,
        requestId: expect.any(String),
      },
    });
  }

  function submissionUrl(): string {
    return `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submissions`;
  }

  function requestHash(response: Record<string, unknown>): string {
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

  it("rejects unauthenticated submission requests", async () => {
    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: {
          answer: "My answer",
        },
      },
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects authenticated users without submissions.create permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: {
          answer: "My answer",
        },
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects a request with an invalid challenge ID", async () => {
    grantPermissions("submissions.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/invalid-id/revisions/${REVISION_ID}/submissions`,
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: {
          answer: "My answer",
        },
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects a submission without an Idempotency-Key header", async () => {
    grantPermissions("submissions.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        response: {
          answer: "My answer",
        },
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects an empty response object", async () => {
    grantPermissions("submissions.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: {},
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("creates a learner submission and reserves an attempt", async () => {
    grantPermissions("submissions.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: {
          answer: "My answer",
        },
      },
    });

    expect(response.statusCode).toBe(201);

    expect(response.json()).toMatchObject({
      data: {
        submission: {
          id: SUBMISSION.id,
          challengeId: CHALLENGE_ID,
          revisionId: REVISION_ID,
          attemptNumber: 1,
          status: "PENDING_REVIEW",
          submittedAt: CREATED_AT.toISOString(),
        },
        attempts: {
          used: 1,
          maximum: 3,
          remaining: 2,
        },
      },
      meta: {
        replayed: false,
        requestId: expect.any(String),
      },
    });

    expect(findPublishedRevision).toHaveBeenCalledOnce();
    expect(upsertAttemptCounter).toHaveBeenCalledOnce();
    expect(updateAttemptCounter).toHaveBeenCalledOnce();
    expect(createSubmissionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();

    expect(createSubmissionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          user_id: TEST_USER_ID,
          challenge_revision_id: REVISION_ID,
          attempt_number: 1,
          idempotency_key: "submission-request-001",
          status: "PENDING_REVIEW",
          response_payload: {
            answer: "My answer",
          },
        }),
      }),
    );

    expect(createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "CHALLENGE_SUBMISSION_CREATED",
          entity_type: "CHALLENGE_SUBMISSION",
        }),
      }),
    );

    expect(createAuditRecord.mock.calls[0][0].data.after_data).not.toHaveProperty("response");
  });

  it("returns HTTP 200 when the same idempotent request is replayed", async () => {
    grantPermissions("submissions.create");

    const responsePayload = {
      answer: "My answer",
    };

    findExistingSubmission.mockResolvedValue({
      ...SUBMISSION,
      request_hash: requestHash(responsePayload),
    });

    findSubmissionRevision.mockResolvedValue({
      maximum_attempts: 3,
    });

    findAttemptCounter.mockResolvedValue({
      attempts_used: 1,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: responsePayload,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        submission: {
          id: SUBMISSION.id,
          attemptNumber: 1,
        },
        attempts: {
          used: 1,
          maximum: 3,
          remaining: 2,
        },
      },
      meta: {
        replayed: true,
      },
    });

    expect(findPublishedRevision).not.toHaveBeenCalled();
    expect(createSubmissionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects reuse of an idempotency key with a different response", async () => {
    grantPermissions("submissions.create");

    findExistingSubmission.mockResolvedValue({
      ...SUBMISSION,
      request_hash: "different-request-hash",
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: {
          answer: "A different answer",
        },
      },
    });

    expectError(response, 409, "IDEMPOTENCY_KEY_REUSED");
    expect(createSubmissionRecord).not.toHaveBeenCalled();
  });

  it("rejects submissions for unavailable published challenge revisions", async () => {
    grantPermissions("submissions.create");

    findPublishedRevision.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: {
          answer: "My answer",
        },
      },
    });

    expectError(response, 404, "PUBLISHED_CHALLENGE_NOT_FOUND");
    expect(createSubmissionRecord).not.toHaveBeenCalled();
  });

  it("rejects submissions when the attempt limit has been reached", async () => {
    grantPermissions("submissions.create");

    updateAttemptCounter.mockResolvedValue({
      count: 0,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: {
          answer: "My answer",
        },
      },
    });

    expectError(response, 409, "SUBMISSION_ATTEMPT_LIMIT_EXCEEDED");
    expect(createSubmissionRecord).not.toHaveBeenCalled();
  });

  it("rejects submissions when the evaluation configuration is unavailable", async () => {
    grantPermissions("submissions.create");

    findPublishedRevision.mockResolvedValue({
      ...PUBLISHED_REVISION,
      evaluation_config: null,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: submissionUrl(),
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": "submission-request-001",
      },
      payload: {
        response: {
          answer: "My answer",
        },
      },
    });

    expectError(response, 409, "CHALLENGE_EVALUATION_UNAVAILABLE");
    expect(upsertAttemptCounter).not.toHaveBeenCalled();
    expect(createSubmissionRecord).not.toHaveBeenCalled();
  });
});
