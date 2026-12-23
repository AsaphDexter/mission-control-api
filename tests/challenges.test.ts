import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "../src/generated/prisma/client.js";
import { buildApp } from "../src/app.js";
import { createAccessToken } from "../src/modules/auth/security/access-token.js";

const TEST_USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const TEST_SESSION_ID = "f13c9c0a-3d24-4a77-a1b3-123456789abc";
const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "6e1c9c0a-3d24-4a77-a1b3-123456789abc";
const NEW_REVISION_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abd";

const TEST_JWT_KEY = Buffer.alloc(32, 0x73);
const TEST_JWT_SECRET = TEST_JWT_KEY.toString("base64url");

const CREATED_AT = new Date("2026-12-01T10:00:00.000Z");

const findUser = vi.fn();
const findActiveSessionToken = vi.fn();
const findRolePermissions = vi.fn();

const findActiveCategory = vi.fn();
const createChallengeRecord = vi.fn();
const createChallengeRevisionRecord = vi.fn();
const createAuditRecord = vi.fn();
const findChallengeForRead = vi.fn();
const findChallengeForUpdate = vi.fn();
const findRevisionForUpdate = vi.fn();
const updateRevisionRecord = vi.fn();
const findUpdatedRevision = vi.fn();
const aggregateChallengeRevisions = vi.fn();
const countReviewQueueRevisions = vi.fn();
const findReviewQueueRevisions = vi.fn();
const createChallengeReviewRecord = vi.fn();
const runTransaction = vi.fn();
const disconnect = vi.fn();

const CATEGORY = {
  id: CATEGORY_ID,
  name: "API Testing",
  slug: "api-testing",
};

const CHALLENGE = {
  id: CHALLENGE_ID,
  created_by: TEST_USER_ID,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  archived_at: null,
};

const REVISION = {
  id: REVISION_ID,
  challenge_id: CHALLENGE_ID,
  revision_number: 1,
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
  created_by: TEST_USER_ID,
  submitted_at: null,
  published_at: null,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  category: CATEGORY,
};

const SUBMITTED_REVISION = {
  ...REVISION,
  status: "PENDING_REVIEW",
  submitted_at: CREATED_AT,
};

const OTHER_USER_ID = "9e1c9c0a-3d24-4a77-a1b3-123456789abc";
const PUBLISHED_REVISION_ID = "7e1c9c0a-3d24-4a77-a1b3-123456789abc";

const PUBLISHED_REVISION = {
  ...REVISION,
  id: PUBLISHED_REVISION_ID,
  revision_number: 2,
  status: "PUBLISHED",
  published_at: CREATED_AT,
};

const EVALUATION_CONFIG = {
  evaluation_method: "API_ASSERTION",
  configuration: {
    assertions: [
      {
        path: "$.status",
        operator: "equals",
        expected: "success",
      },
    ],
  },
  schema_version: 1,
};

const PUBLISHED_REVISION_WITH_CONFIG = {
  ...PUBLISHED_REVISION,
  evaluation_config: EVALUATION_CONFIG,
};

const CATALOGUE_CHALLENGE = {
  id: PUBLISHED_REVISION_ID,
  challenge_id: CHALLENGE_ID,
  revision_number: 2,
  title: "Test a REST API",
  description: "Assess your ability to test a REST API.",
  challenge_type: "API_ASSERTION",
  difficulty: "INTERMEDIATE",
  maximum_score: 100,
  passing_score: 70,
  maximum_attempts: 3,
  learning_objectives: [
    "Identify API validation requirements",
    "Design positive and negative tests",
  ],
  published_at: CREATED_AT,
  category: CATEGORY,
};

const REVIEW_EVALUATION_CONFIG = {
  evaluation_method: "AUTOMATIC",
  configuration: {
    assertions: [
      {
        path: "$.status",
        operator: "equals",
        expected: "success",
      },
    ],
  },
  schema_version: 1,
};

const REVIEW_QUEUE_REVISION = {
  ...SUBMITTED_REVISION,
  created_by: OTHER_USER_ID,
  category: CATEGORY,
  author: {
    id: OTHER_USER_ID,
    first_name: "Daniel",
    last_name: "Adebayo",
    display_name: "Daniel",
  },
  evaluation_config: REVIEW_EVALUATION_CONFIG,
};

const REVIEWABLE_REVISION = {
  ...SUBMITTED_REVISION,
  created_by: OTHER_USER_ID,
  category: CATEGORY,
  challenge: {
    created_by: OTHER_USER_ID,
    archived_at: null,
  },
};

const REVIEWED_REVISION = {
  ...REVIEWABLE_REVISION,
  status: "APPROVED",
};

const REVIEW_RECORD = {
  id: "review-001",
  challenge_revision_id: REVISION_ID,
  reviewer_id: TEST_USER_ID,
  decision: "APPROVE",
  feedback: null,
  created_at: CREATED_AT,
};

const NEW_REVISION = {
  ...PUBLISHED_REVISION_WITH_CONFIG,
  id: NEW_REVISION_ID,
  revision_number: 3,
  status: "DRAFT",
  submitted_at: null,
  published_at: null,
};

const APPROVED_REVISION = {
  ...NEW_REVISION,
  status: "APPROVED",
  submitted_at: CREATED_AT,
  published_at: null,
};

const NEWLY_PUBLISHED_REVISION = {
  ...APPROVED_REVISION,
  status: "PUBLISHED",
  published_at: new Date("2026-12-14T10:00:00.000Z"),
};

const CHALLENGE_WITH_REVISIONS = {
  ...CHALLENGE,
  revisions: [REVISION, PUBLISHED_REVISION],
};

const VALID_PAYLOAD = {
  categoryId: CATEGORY_ID,
  title: "Test a REST API",
  description: "Assess your ability to test a REST API.",
  instructions: "Design and execute a set of API tests.",
  challengeType: "API_ASSERTION",
  difficulty: "INTERMEDIATE",
  maximumScore: 100,
  passingScore: 70,
  learningObjectives: [
    "Identify API validation requirements",
    "Design positive and negative tests",
  ],
};

function activeUser(role = "CONTRIBUTOR") {
  return {
    id: TEST_USER_ID,
    email: "contributor@example.com",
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

const transactionClient = {
  challengeCategory: {
    findFirst: findActiveCategory,
  },
  challenge: {
    create: createChallengeRecord,
    findUnique: findChallengeForUpdate,
  },
  challengeRevision: {
    create: createChallengeRevisionRecord,
    findFirst: findRevisionForUpdate,
    updateMany: updateRevisionRecord,
    findUnique: findUpdatedRevision,
    aggregate: aggregateChallengeRevisions,
  },
  challengeReview: {
    create: createChallengeReviewRecord,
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
  challenge: {
    findUnique: findChallengeForRead,
  },
  challengeRevision: {
    count: countReviewQueueRevisions,
    findMany: findReviewQueueRevisions,
  },
  $transaction: runTransaction,
  $disconnect: disconnect,
} as unknown as PrismaClient;

let previousJwtSecret: string | undefined;

describe("Challenge HTTP routes", () => {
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

    findActiveCategory.mockReset().mockResolvedValue(CATEGORY);
    createChallengeRecord.mockReset().mockResolvedValue(CHALLENGE);
    createChallengeRevisionRecord.mockReset().mockResolvedValue(REVISION);
    createAuditRecord.mockReset().mockResolvedValue({
      id: "audit-001",
    });
    findChallengeForRead.mockReset().mockResolvedValue(CHALLENGE_WITH_REVISIONS);
    findChallengeForUpdate.mockReset().mockResolvedValue(CHALLENGE);
    findRevisionForUpdate.mockReset().mockResolvedValue(REVISION);
    updateRevisionRecord.mockReset().mockResolvedValue({ count: 1 });
    findUpdatedRevision.mockReset().mockResolvedValue({
      ...REVISION,
      title: "Updated REST API challenge",
    });
    aggregateChallengeRevisions.mockReset().mockResolvedValue({
      _max: {
        revision_number: 2,
      },
    });
    countReviewQueueRevisions.mockReset().mockResolvedValue(1);
    findReviewQueueRevisions.mockReset().mockResolvedValue([REVIEW_QUEUE_REVISION]);
    createChallengeReviewRecord.mockReset().mockResolvedValue(REVIEW_RECORD);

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

  it("rejects unauthenticated challenge creation with HTTP 401", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      payload: VALID_PAYLOAD,
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects challenge creation without challenges.create permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects a learner without challenge creation permission", async () => {
    findUser.mockResolvedValue(activeUser("LEARNER"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("creates a challenge and its first draft revision for an authorised contributor", async () => {
    grantPermissions("challenges.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expect(response.statusCode).toBe(201);

    expect(response.json()).toMatchObject({
      data: {
        challenge: {
          id: CHALLENGE_ID,
          createdAt: CREATED_AT.toISOString(),
          updatedAt: CREATED_AT.toISOString(),
          archivedAt: null,
          revision: {
            id: REVISION_ID,
            revisionNumber: 1,
            category: {
              id: CATEGORY_ID,
              name: "API Testing",
              slug: "api-testing",
            },
            title: VALID_PAYLOAD.title,
            description: VALID_PAYLOAD.description,
            instructions: VALID_PAYLOAD.instructions,
            challengeType: "API_ASSERTION",
            difficulty: "INTERMEDIATE",
            maximumScore: 100,
            passingScore: 70,
            maximumAttempts: 3,
            learningObjectives: VALID_PAYLOAD.learningObjectives,
            status: "DRAFT",
            createdAt: CREATED_AT.toISOString(),
            updatedAt: CREATED_AT.toISOString(),
          },
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(runTransaction).toHaveBeenCalledOnce();
    expect(findActiveCategory).toHaveBeenCalledOnce();
    expect(createChallengeRecord).toHaveBeenCalledOnce();
    expect(createChallengeRevisionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("allows an authorised administrator to create a challenge", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expect(response.statusCode).toBe(201);
  });

  it("returns HTTP 400 for a malformed category UUID", async () => {
    grantPermissions("challenges.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        ...VALID_PAYLOAD,
        categoryId: "not-a-uuid",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects an unsupported challenge type", async () => {
    grantPermissions("challenges.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        ...VALID_PAYLOAD,
        challengeType: "UNSUPPORTED_TYPE",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects an unsupported difficulty level", async () => {
    grantPermissions("challenges.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        ...VALID_PAYLOAD,
        difficulty: "NOVICE",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects unknown request properties", async () => {
    grantPermissions("challenges.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        ...VALID_PAYLOAD,
        createdBy: "another-user",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects an empty learning objectives list at the HTTP boundary", async () => {
    grantPermissions("challenges.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        ...VALID_PAYLOAD,
        learningObjectives: [],
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 when score precision exceeds two decimal places", async () => {
    grantPermissions("challenges.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        ...VALID_PAYLOAD,
        maximumScore: 100.001,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 422 when the selected category does not exist or is inactive", async () => {
    grantPermissions("challenges.create");
    findActiveCategory.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expectError(response, 422, "CHALLENGE_CATEGORY_UNAVAILABLE");
    expect(createChallengeRecord).not.toHaveBeenCalled();
    expect(createChallengeRevisionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 when the creation transaction fails", async () => {
    grantPermissions("challenges.create");

    runTransaction.mockRejectedValue(new Error("Database unavailable."));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");
  });

  it("rejects unauthenticated challenge retrieval with HTTP 401", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/challenges/${CHALLENGE_ID}`,
    });

    expect(response.statusCode).toBe(401);
    expect(findChallengeForRead).not.toHaveBeenCalled();
  });

  it("rejects challenge retrieval without a read permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/challenges/${CHALLENGE_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(findChallengeForRead).not.toHaveBeenCalled();
  });

  it("returns only published revisions to a reader without own or all access", async () => {
    grantPermissions("challenges.read.published");

    findChallengeForRead.mockResolvedValue({
      ...CHALLENGE_WITH_REVISIONS,
      created_by: OTHER_USER_ID,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/challenges/${CHALLENGE_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        challenge: {
          id: CHALLENGE_ID,
          revisions: [
            {
              id: PUBLISHED_REVISION_ID,
              revisionNumber: 2,
              status: "PUBLISHED",
            },
          ],
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(findChallengeForRead).toHaveBeenCalledOnce();
  });

  it("returns all revisions to the challenge owner with own-read permission", async () => {
    grantPermissions("challenges.read.published", "challenges.read.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/challenges/${CHALLENGE_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        challenge: {
          id: CHALLENGE_ID,
          revisions: [
            {
              id: REVISION_ID,
              status: "DRAFT",
            },
            {
              id: PUBLISHED_REVISION_ID,
              status: "PUBLISHED",
            },
          ],
        },
      },
    });
  });

  it("returns HTTP 404 when the requested challenge does not exist", async () => {
    grantPermissions("challenges.read.published");
    findChallengeForRead.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/challenges/${CHALLENGE_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "CHALLENGE_NOT_FOUND");
  });

  it("returns HTTP 400 for a malformed challenge ID", async () => {
    grantPermissions("challenges.read.published");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/challenges/not-a-uuid",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(findChallengeForRead).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated challenge revision updates with HTTP 401", async () => {
    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}`,
      payload: {
        title: "Updated REST API challenge",
      },
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects challenge revision updates without update permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Updated REST API challenge",
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("updates an owned draft revision for an authorised contributor", async () => {
    grantPermissions("challenges.update.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Updated REST API challenge",
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: REVISION_ID,
          challengeId: CHALLENGE_ID,
          revisionNumber: 1,
          title: "Updated REST API challenge",
          status: "DRAFT",
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(runTransaction).toHaveBeenCalledOnce();
    expect(findChallengeForUpdate).toHaveBeenCalledOnce();
    expect(findRevisionForUpdate).toHaveBeenCalledOnce();
    expect(updateRevisionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("returns HTTP 404 when the contributor does not own the challenge", async () => {
    grantPermissions("challenges.update.own");

    findChallengeForUpdate.mockResolvedValue({
      ...CHALLENGE,
      created_by: OTHER_USER_ID,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Unauthorised change",
      },
    });

    expectError(response, 404, "CHALLENGE_REVISION_NOT_FOUND");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when attempting to update an archived challenge", async () => {
    grantPermissions("challenges.update.own");

    findChallengeForUpdate.mockResolvedValue({
      ...CHALLENGE,
      archived_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Attempted update",
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects an empty challenge revision update payload", async () => {
    grantPermissions("challenges.update.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {},
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated challenge revision creation with HTTP 401", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions`,
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects challenge revision creation without update permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("creates a new draft revision for an authorised challenge owner", async () => {
    grantPermissions("challenges.update.own");

    findRevisionForUpdate
      .mockReset()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(PUBLISHED_REVISION_WITH_CONFIG);

    createChallengeRevisionRecord.mockResolvedValue(NEW_REVISION);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(201);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: NEW_REVISION_ID,
          challengeId: CHALLENGE_ID,
          revisionNumber: 3,
          category: {
            id: CATEGORY_ID,
            name: "API Testing",
            slug: "api-testing",
          },
          title: PUBLISHED_REVISION.title,
          description: PUBLISHED_REVISION.description,
          instructions: PUBLISHED_REVISION.instructions,
          challengeType: "API_ASSERTION",
          difficulty: "INTERMEDIATE",
          maximumScore: 100,
          passingScore: 70,
          maximumAttempts: 3,
          learningObjectives: PUBLISHED_REVISION.learning_objectives,
          status: "DRAFT",
          submittedAt: null,
          publishedAt: null,
          createdAt: CREATED_AT.toISOString(),
          updatedAt: CREATED_AT.toISOString(),
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    // Evaluation configuration must not be exposed by the public response.
    expect(response.json()).not.toHaveProperty("data.revision.evaluationConfig");
    expect(response.json()).not.toHaveProperty("data.revision.evaluation_config");

    expect(runTransaction).toHaveBeenCalledOnce();
    expect(findChallengeForUpdate).toHaveBeenCalledOnce();
    expect(findRevisionForUpdate).toHaveBeenCalledTimes(2);
    expect(aggregateChallengeRevisions).toHaveBeenCalledOnce();
    expect(createChallengeRevisionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();

    expect(createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor_user_id: TEST_USER_ID,
          action: "CHALLENGE_REVISION_CREATED",
          entity_type: "CHALLENGE_REVISION",
          entity_id: NEW_REVISION_ID,
        }),
      }),
    );
  });

  it("returns HTTP 404 when the contributor does not own the challenge", async () => {
    grantPermissions("challenges.update.own");

    findChallengeForUpdate.mockResolvedValue({
      ...CHALLENGE,
      created_by: OTHER_USER_ID,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "CHALLENGE_REVISION_NOT_FOUND");
    expect(findRevisionForUpdate).not.toHaveBeenCalled();
    expect(createChallengeRevisionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when attempting to create a revision for an archived challenge", async () => {
    grantPermissions("challenges.update.own");

    findChallengeForUpdate.mockResolvedValue({
      ...CHALLENGE,
      archived_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(findRevisionForUpdate).not.toHaveBeenCalled();
    expect(createChallengeRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when a working revision already exists", async () => {
    grantPermissions("challenges.update.own");

    findRevisionForUpdate.mockReset().mockResolvedValueOnce({
      id: REVISION_ID,
      status: "DRAFT",
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(aggregateChallengeRevisions).not.toHaveBeenCalled();
    expect(createChallengeRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when the challenge has no published revision", async () => {
    grantPermissions("challenges.update.own");

    findRevisionForUpdate.mockReset().mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(aggregateChallengeRevisions).not.toHaveBeenCalled();
    expect(createChallengeRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when a concurrent request creates the revision first", async () => {
    grantPermissions("challenges.update.own");

    findRevisionForUpdate
      .mockReset()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(PUBLISHED_REVISION_WITH_CONFIG);

    createChallengeRevisionRecord.mockRejectedValue({
      code: "P2002",
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for a malformed challenge ID when creating a revision", async () => {
    grantPermissions("challenges.update.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/challenges/not-a-uuid/revisions",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("allows an authorised contributor to submit a draft revision for review", async () => {
    grantPermissions("challenges.submit.own");

    findUpdatedRevision.mockResolvedValue(SUBMITTED_REVISION);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: REVISION_ID,
          challengeId: CHALLENGE_ID,
          revisionNumber: 1,
          category: CATEGORY,
          title: REVISION.title,
          description: REVISION.description,
          instructions: REVISION.instructions,
          challengeType: "API_ASSERTION",
          difficulty: "INTERMEDIATE",
          maximumScore: 100,
          passingScore: 70,
          maximumAttempts: 3,
          learningObjectives: REVISION.learning_objectives,
          status: "PENDING_REVIEW",
          submittedAt: CREATED_AT.toISOString(),
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(runTransaction).toHaveBeenCalledOnce();
    expect(findChallengeForUpdate).toHaveBeenCalledOnce();
    expect(findRevisionForUpdate).toHaveBeenCalledOnce();
    expect(updateRevisionRecord).toHaveBeenCalledOnce();
    expect(findUpdatedRevision).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();

    expect(updateRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: REVISION_ID,
          challenge_id: CHALLENGE_ID,
          status: "DRAFT",
          submitted_at: null,
        }),
        data: expect.objectContaining({
          status: "PENDING_REVIEW",
          submitted_at: expect.any(Date),
        }),
      }),
    );

    expect(createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor_user_id: TEST_USER_ID,
          actor_role_snapshot: "CONTRIBUTOR",
          action: "CHALLENGE_REVISION_SUBMITTED",
          entity_type: "CHALLENGE_REVISION",
          entity_id: REVISION_ID,
        }),
      }),
    );
  });

  it("rejects unauthenticated revision submission", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submit`,
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects revision submission without challenges.submit.own permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 when the contributor does not own the challenge they are submitting", async () => {
    grantPermissions("challenges.submit.own");

    findChallengeForUpdate.mockResolvedValue({
      ...CHALLENGE,
      created_by: OTHER_USER_ID,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "CHALLENGE_REVISION_NOT_FOUND");
    expect(findRevisionForUpdate).not.toHaveBeenCalled();
    expect(updateRevisionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when submitting a revision belonging to an archived challenge", async () => {
    grantPermissions("challenges.submit.own");

    findChallengeForUpdate.mockResolvedValue({
      ...CHALLENGE,
      archived_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(findRevisionForUpdate).not.toHaveBeenCalled();
    expect(updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 when the revision to submit does not exist", async () => {
    grantPermissions("challenges.submit.own");

    findRevisionForUpdate.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "CHALLENGE_REVISION_NOT_FOUND");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when attempting to submit a revision already pending review", async () => {
    grantPermissions("challenges.submit.own");

    findRevisionForUpdate.mockResolvedValue({
      ...REVISION,
      status: "PENDING_REVIEW",
      submitted_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when the revision changes before submission completes", async () => {
    grantPermissions("challenges.submit.own");

    updateRevisionRecord.mockResolvedValue({
      count: 0,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(findUpdatedRevision).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects submission with a malformed challenge UUID", async () => {
    grantPermissions("challenges.submit.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/not-a-uuid/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects submission with a malformed revision UUID", async () => {
    grantPermissions("challenges.submit.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/not-a-uuid/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 when submission audit logging fails", async () => {
    grantPermissions("challenges.submit.own");

    createAuditRecord.mockRejectedValue(new Error("Audit persistence failed."));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");
    expect(updateRevisionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });
  it("rejects unauthenticated published challenge catalogue requests", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/challenges",
    });

    expect(response.statusCode).toBe(401);
    expect(countReviewQueueRevisions).not.toHaveBeenCalled();
    expect(findReviewQueueRevisions).not.toHaveBeenCalled();
  });

  it("rejects published challenge catalogue requests without read permission", async () => {
    findUser.mockResolvedValue(activeUser("LEARNER"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(countReviewQueueRevisions).not.toHaveBeenCalled();
    expect(findReviewQueueRevisions).not.toHaveBeenCalled();
  });

  it("returns the filtered and paginated published challenge catalogue", async () => {
    findUser.mockResolvedValue(activeUser("LEARNER"));
    grantPermissions("challenges.read.published");

    countReviewQueueRevisions.mockResolvedValue(1);
    findReviewQueueRevisions.mockResolvedValue([CATALOGUE_CHALLENGE]);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/challenges?limit=10&offset=5&search=REST&categoryId=${CATEGORY_ID}&difficulty=INTERMEDIATE&challengeType=API_ASSERTION`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        challenges: [
          {
            id: CHALLENGE_ID,
            revisionId: PUBLISHED_REVISION_ID,
            revisionNumber: 2,
            category: CATEGORY,
            title: "Test a REST API",
            description: "Assess your ability to test a REST API.",
            challengeType: "API_ASSERTION",
            difficulty: "INTERMEDIATE",
            maximumScore: 100,
            passingScore: 70,
            maximumAttempts: 3,
            learningObjectives: CATALOGUE_CHALLENGE.learning_objectives,
            publishedAt: CREATED_AT.toISOString(),
          },
        ],
      },
      meta: {
        requestId: expect.any(String),
        pagination: {
          limit: 10,
          offset: 5,
          total: 1,
        },
      },
    });

    const returnedChallenge = response.json().data.challenges[0];

    expect(returnedChallenge).not.toHaveProperty("instructions");
    expect(returnedChallenge).not.toHaveProperty("evaluationConfig");

    expect(countReviewQueueRevisions).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "PUBLISHED",
          category_id: CATEGORY_ID,
          difficulty: "INTERMEDIATE",
          challenge_type: "API_ASSERTION",
        }),
      }),
    );

    expect(findReviewQueueRevisions).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 5,
        take: 10,
      }),
    );
  });

  it("returns an empty published challenge catalogue when no challenges match", async () => {
    findUser.mockResolvedValue(activeUser("LEARNER"));
    grantPermissions("challenges.read.published");

    countReviewQueueRevisions.mockResolvedValue(0);
    findReviewQueueRevisions.mockResolvedValue([]);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/challenges",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        challenges: [],
      },
      meta: {
        pagination: {
          limit: 20,
          offset: 0,
          total: 0,
        },
      },
    });
  });

  it.each([
    "limit=0",
    "limit=101",
    "offset=-1",
    "categoryId=not-a-uuid",
    "difficulty=IMPOSSIBLE",
    "challengeType=UNKNOWN",
    "search=",
  ])("rejects invalid published challenge catalogue query: %s", async (query) => {
    findUser.mockResolvedValue(activeUser("LEARNER"));
    grantPermissions("challenges.read.published");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/challenges?${query}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(countReviewQueueRevisions).not.toHaveBeenCalled();
    expect(findReviewQueueRevisions).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated challenge review queue requests", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/challenges/review-queue",
    });

    expect(response.statusCode).toBe(401);
    expect(countReviewQueueRevisions).not.toHaveBeenCalled();
    expect(findReviewQueueRevisions).not.toHaveBeenCalled();
  });

  it("rejects challenge review queue requests without challenges.review permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/challenges/review-queue",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(countReviewQueueRevisions).not.toHaveBeenCalled();
    expect(findReviewQueueRevisions).not.toHaveBeenCalled();
  });

  it("returns the paginated review queue with author and evaluation configuration", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/challenges/review-queue?limit=10&offset=5",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        revisions: [
          {
            id: REVISION_ID,
            challengeId: CHALLENGE_ID,
            revisionNumber: 1,
            category: CATEGORY,
            title: REVISION.title,
            status: "PENDING_REVIEW",
            author: {
              id: OTHER_USER_ID,
              firstName: "Daniel",
              lastName: "Adebayo",
              displayName: "Daniel",
            },
            evaluationConfig: {
              evaluationMethod: "AUTOMATIC",
              configuration: REVIEW_EVALUATION_CONFIG.configuration,
              schemaVersion: 1,
            },
          },
        ],
      },
      meta: {
        requestId: expect.any(String),
        pagination: {
          limit: 10,
          offset: 5,
          total: 1,
        },
      },
    });

    expect(countReviewQueueRevisions).toHaveBeenCalledOnce();
    expect(findReviewQueueRevisions).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 5,
        take: 10,
        orderBy: [{ submitted_at: { sort: "asc", nulls: "last" } }, { id: "asc" }],
      }),
    );
  });

  it("returns an empty challenge review queue when no revisions are pending", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");
    countReviewQueueRevisions.mockResolvedValue(0);
    findReviewQueueRevisions.mockResolvedValue([]);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/challenges/review-queue",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        revisions: [],
      },
      meta: {
        pagination: {
          limit: 20,
          offset: 0,
          total: 0,
        },
      },
    });
  });

  it.each(["limit=0", "limit=101", "offset=-1"])(
    "rejects invalid challenge review queue pagination: %s",
    async (query) => {
      findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
      grantPermissions("challenges.review");

      const token = await makeAccessToken();

      const response = await app.inject({
        method: "GET",
        url: `/api/v1/challenges/review-queue?${query}`,
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      expectError(response, 400, "VALIDATION_ERROR");
      expect(countReviewQueueRevisions).not.toHaveBeenCalled();
      expect(findReviewQueueRevisions).not.toHaveBeenCalled();
    },
  );

  it("rejects unauthenticated challenge revision review requests", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      payload: {
        decision: "APPROVE",
      },
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects challenge revision review without challenges.review permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it.each([
    {
      decision: "APPROVE",
      status: "APPROVED",
      feedback: undefined,
      storedFeedback: null,
    },
    {
      decision: "REQUEST_CHANGES",
      status: "CHANGES_REQUESTED",
      feedback: "Please add negative test scenarios.",
      storedFeedback: "Please add negative test scenarios.",
    },
    {
      decision: "REJECT",
      status: "REJECTED",
      feedback: "The submission does not meet the requirements.",
      storedFeedback: "The submission does not meet the requirements.",
    },
  ])(
    "allows an authorised reviewer to record $decision for a pending challenge revision",
    async ({ decision, status, feedback, storedFeedback }) => {
      findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
      grantPermissions("challenges.review");
      findRevisionForUpdate.mockResolvedValue(REVIEWABLE_REVISION);
      findUpdatedRevision.mockResolvedValue({
        ...REVIEWED_REVISION,
        status,
      });
      createChallengeReviewRecord.mockResolvedValue({
        ...REVIEW_RECORD,
        decision,
        feedback: storedFeedback,
      });

      const token = await makeAccessToken();
      const payload = {
        decision,
        ...(feedback === undefined ? {} : { feedback }),
      };

      const response = await app.inject({
        method: "POST",
        url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
        headers: {
          authorization: `Bearer ${token}`,
        },
        payload,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        data: {
          revision: {
            id: REVISION_ID,
            challengeId: CHALLENGE_ID,
            status,
          },
          review: {
            id: "review-001",
            decision,
            feedback: storedFeedback,
            createdAt: CREATED_AT.toISOString(),
          },
        },
        meta: {
          requestId: expect.any(String),
        },
      });

      expect(updateRevisionRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: REVISION_ID,
            challenge_id: CHALLENGE_ID,
            status: "PENDING_REVIEW",
          }),
          data: {
            status,
          },
        }),
      );
      expect(createChallengeReviewRecord).toHaveBeenCalledWith({
        data: {
          challenge_revision_id: REVISION_ID,
          reviewer_id: TEST_USER_ID,
          decision,
          feedback: storedFeedback,
        },
      });
      expect(createAuditRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actor_user_id: TEST_USER_ID,
            action: "CHALLENGE_REVISION_REVIEWED",
            entity_type: "CHALLENGE_REVISION",
            entity_id: REVISION_ID,
          }),
        }),
      );
    },
  );

  it.each(["REQUEST_CHANGES", "REJECT"] as const)(
    "requires feedback when the review decision is %s",
    async (decision) => {
      findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
      grantPermissions("challenges.review");

      const token = await makeAccessToken();

      const response = await app.inject({
        method: "POST",
        url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
        headers: {
          authorization: `Bearer ${token}`,
        },
        payload: {
          decision,
        },
      });

      expectError(response, 400, "VALIDATION_ERROR");
      expect(runTransaction).not.toHaveBeenCalled();
    },
  );

  it.each(["REQUEST_CHANGES", "REJECT"] as const)(
    "rejects whitespace-only feedback for %s",
    async (decision) => {
      findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
      grantPermissions("challenges.review");

      const token = await makeAccessToken();

      const response = await app.inject({
        method: "POST",
        url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
        headers: {
          authorization: `Bearer ${token}`,
        },
        payload: {
          decision,
          feedback: "   ",
        },
      });

      expectError(response, 400, "VALIDATION_ERROR");
      expect(runTransaction).not.toHaveBeenCalled();
    },
  );

  it("rejects unsupported challenge review decisions at the HTTP boundary", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "PUBLISH",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 when the challenge revision to review does not exist", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");
    findRevisionForUpdate.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
      },
    });

    expectError(response, 404, "CHALLENGE_REVISION_NOT_FOUND");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
    expect(createChallengeReviewRecord).not.toHaveBeenCalled();
  });

  it("prevents a reviewer from reviewing their own challenge revision", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");
    findRevisionForUpdate.mockResolvedValue({
      ...REVIEWABLE_REVISION,
      created_by: TEST_USER_ID,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
    expect(createChallengeReviewRecord).not.toHaveBeenCalled();
  });

  it("prevents a challenge owner from reviewing their own challenge", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");
    findRevisionForUpdate.mockResolvedValue({
      ...REVIEWABLE_REVISION,
      challenge: {
        created_by: TEST_USER_ID,
        archived_at: null,
      },
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
    expect(createChallengeReviewRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when reviewing a revision belonging to an archived challenge", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");
    findRevisionForUpdate.mockResolvedValue({
      ...REVIEWABLE_REVISION,
      challenge: {
        created_by: OTHER_USER_ID,
        archived_at: CREATED_AT,
      },
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when reviewing a revision that is not pending review", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");
    findRevisionForUpdate.mockResolvedValue({
      ...REVIEWABLE_REVISION,
      status: "DRAFT",
      submitted_at: null,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when a concurrent change makes a review decision stale", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");
    findRevisionForUpdate.mockResolvedValue(REVIEWABLE_REVISION);
    updateRevisionRecord.mockResolvedValue({ count: 0 });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(createChallengeReviewRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: "challenge",
      url: `/api/v1/challenges/not-a-uuid/revisions/${REVISION_ID}/review`,
    },
    {
      label: "revision",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/not-a-uuid/review`,
    },
  ])("rejects a malformed $label UUID when reviewing a challenge", async ({ url }) => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 when challenge review audit logging fails", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.review");
    findRevisionForUpdate.mockResolvedValue(REVIEWABLE_REVISION);
    findUpdatedRevision.mockResolvedValue(REVIEWED_REVISION);
    createAuditRecord.mockRejectedValue(new Error("Audit persistence failed."));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
      },
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");
    expect(updateRevisionRecord).toHaveBeenCalledOnce();
    expect(createChallengeReviewRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("rejects unauthenticated challenge publication requests", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects challenge publication without challenges.publish permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("publishes an approved challenge revision when no previous publication exists", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");

    findRevisionForUpdate
      .mockReset()
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(null);

    findUpdatedRevision.mockResolvedValue(NEWLY_PUBLISHED_REVISION);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: NEW_REVISION_ID,
          challengeId: CHALLENGE_ID,
          revisionNumber: 3,
          category: CATEGORY,
          title: NEW_REVISION.title,
          description: NEW_REVISION.description,
          instructions: NEW_REVISION.instructions,
          challengeType: "API_ASSERTION",
          difficulty: "INTERMEDIATE",
          maximumScore: 100,
          passingScore: 70,
          maximumAttempts: 3,
          learningObjectives: NEW_REVISION.learning_objectives,
          status: "PUBLISHED",
          publishedAt: NEWLY_PUBLISHED_REVISION.published_at.toISOString(),
        },
        supersededRevision: null,
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(findChallengeForUpdate).toHaveBeenCalledOnce();
    expect(findRevisionForUpdate).toHaveBeenCalledTimes(2);
    expect(updateRevisionRecord).toHaveBeenCalledOnce();

    expect(updateRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: NEW_REVISION_ID,
          challenge_id: CHALLENGE_ID,
          status: "APPROVED",
          published_at: null,
        }),
        data: {
          status: "PUBLISHED",
          published_at: expect.any(Date),
        },
      }),
    );

    expect(createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor_user_id: TEST_USER_ID,
          actor_role_snapshot: "ADMINISTRATOR",
          action: "CHALLENGE_REVISION_PUBLISHED",
          entity_type: "CHALLENGE_REVISION",
          entity_id: NEW_REVISION_ID,
          after_data: expect.objectContaining({
            status: "PUBLISHED",
            supersededRevisionId: null,
          }),
        }),
      }),
    );
  });

  it("supersedes the previous publication when publishing a replacement revision", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");

    findRevisionForUpdate
      .mockReset()
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(PUBLISHED_REVISION);

    findUpdatedRevision.mockResolvedValue(NEWLY_PUBLISHED_REVISION);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: NEW_REVISION_ID,
          status: "PUBLISHED",
        },
        supersededRevision: {
          id: PUBLISHED_REVISION_ID,
          revisionNumber: PUBLISHED_REVISION.revision_number,
          status: "SUPERSEDED",
          publishedAt: CREATED_AT.toISOString(),
        },
      },
    });

    expect(updateRevisionRecord).toHaveBeenCalledTimes(2);

    expect(updateRevisionRecord).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({
          id: PUBLISHED_REVISION_ID,
          challenge_id: CHALLENGE_ID,
          status: "PUBLISHED",
          published_at: CREATED_AT,
        }),
        data: {
          status: "SUPERSEDED",
        },
      }),
    );

    expect(updateRevisionRecord).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          id: NEW_REVISION_ID,
          challenge_id: CHALLENGE_ID,
          status: "APPROVED",
          published_at: null,
        }),
        data: {
          status: "PUBLISHED",
          published_at: expect.any(Date),
        },
      }),
    );

    expect(createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "CHALLENGE_REVISION_PUBLISHED",
          entity_id: NEW_REVISION_ID,
          after_data: expect.objectContaining({
            status: "PUBLISHED",
            supersededRevisionId: PUBLISHED_REVISION_ID,
          }),
        }),
      }),
    );
  });

  it.each([
    "DRAFT",
    "PENDING_REVIEW",
    "CHANGES_REQUESTED",
    "PUBLISHED",
    "REJECTED",
    "SUPERSEDED",
    "ARCHIVED",
  ])("returns HTTP 409 when attempting to publish a %s revision", async (status) => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");

    findRevisionForUpdate.mockResolvedValueOnce({
      ...APPROVED_REVISION,
      status,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when the approved revision already has a publication timestamp", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");

    findRevisionForUpdate.mockResolvedValueOnce({
      ...APPROVED_REVISION,
      published_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 when the challenge to publish does not exist", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");
    findChallengeForUpdate.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "CHALLENGE_REVISION_NOT_FOUND");
    expect(findRevisionForUpdate).not.toHaveBeenCalled();
    expect(updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when attempting to publish a revision belonging to an archived challenge", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");

    findChallengeForUpdate.mockResolvedValue({
      ...CHALLENGE,
      archived_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(findRevisionForUpdate).not.toHaveBeenCalled();
    expect(updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 when the revision to publish does not exist", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");
    findRevisionForUpdate.mockResolvedValueOnce(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "CHALLENGE_REVISION_NOT_FOUND");
    expect(updateRevisionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when the approved revision changes before publication completes", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");

    findRevisionForUpdate
      .mockReset()
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(null);

    updateRevisionRecord.mockResolvedValue({
      count: 0,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "CHALLENGE_REVISION_CONFLICT");
    expect(findUpdatedRevision).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: "challenge",
      url: `/api/v1/challenges/not-a-uuid/revisions/${NEW_REVISION_ID}/publish`,
    },
    {
      label: "revision",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/not-a-uuid/publish`,
    },
  ])("rejects a malformed $label UUID when publishing a challenge", async ({ url }) => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 when challenge publication audit logging fails", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("challenges.publish");

    findRevisionForUpdate
      .mockReset()
      .mockResolvedValueOnce(APPROVED_REVISION)
      .mockResolvedValueOnce(null);

    findUpdatedRevision.mockResolvedValue(NEWLY_PUBLISHED_REVISION);
    createAuditRecord.mockRejectedValue(new Error("Audit persistence failed."));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/challenges/${CHALLENGE_ID}/revisions/${NEW_REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");
    expect(updateRevisionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });
});
