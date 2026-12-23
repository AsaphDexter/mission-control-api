import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "../src/generated/prisma/client.js";
import { buildApp } from "../src/app.js";
import { createAccessToken } from "../src/modules/auth/security/access-token.js";

const TEST_USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const TEST_SESSION_ID = "f13c9c0a-3d24-4a77-a1b3-123456789abc";
const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const RESOURCE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "6e1c9c0a-3d24-4a77-a1b3-123456789abc";

const TEST_JWT_KEY = Buffer.alloc(32, 0x73);
const TEST_JWT_SECRET = TEST_JWT_KEY.toString("base64url");

const CREATED_AT = new Date("2026-11-25T10:00:00.000Z");

const findUser = vi.fn();
const findActiveSessionToken = vi.fn();
const findRolePermissions = vi.fn();

const findResourceCount = vi.fn();
const findResources = vi.fn();
const findResourceById = vi.fn();
const countReviewQueueRevisions = vi.fn();
const findReviewQueueRevisions = vi.fn();

const findActiveCategory = vi.fn();
const createResourceRecord = vi.fn();
const createRevisionRecord = vi.fn();
const createAuditRecord = vi.fn();
const findArchiveAuditRecord = vi.fn();
const createResourceReviewRecord = vi.fn();
const findResourceForUpdate = vi.fn();
const findRevisionStatuses = vi.fn();
const updateResourceRecords = vi.fn();
const findRevisionForUpdate = vi.fn();
const updateRevisionRecords = vi.fn();
const findUpdatedRevision = vi.fn();
const aggregateRevisionNumbers = vi.fn();
const runTransaction = vi.fn();

const disconnect = vi.fn();

const transactionClient = {
  resourceCategory: {
    findFirst: findActiveCategory,
  },
  resource: {
    create: createResourceRecord,
    findUnique: findResourceForUpdate,
    updateMany: updateResourceRecords,
  },
  resourceRevision: {
    create: createRevisionRecord,
    findFirst: findRevisionForUpdate,
    findMany: findRevisionStatuses,
    updateMany: updateRevisionRecords,
    findUnique: findUpdatedRevision,
    aggregate: aggregateRevisionNumbers,
  },
  resourceReview: {
    create: createResourceReviewRecord,
  },
  auditLog: {
    create: createAuditRecord,
    findFirst: findArchiveAuditRecord,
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
  resource: {
    count: findResourceCount,
    findMany: findResources,
    findUnique: findResourceById,
  },
  resourceRevision: {
    count: countReviewQueueRevisions,
    findMany: findReviewQueueRevisions,
  },
  $transaction: runTransaction,
  $disconnect: disconnect,
} as unknown as PrismaClient;

const CATEGORY = {
  id: CATEGORY_ID,
  name: "API Testing",
  slug: "api-testing",
};

const RESOURCE = {
  id: RESOURCE_ID,
  created_by: TEST_USER_ID,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  archived_at: null,
};

const REVISION = {
  id: REVISION_ID,
  resource_id: RESOURCE_ID,
  revision_number: 1,
  category_id: CATEGORY_ID,
  title: "Introduction to API Testing",
  summary: "A practical introduction.",
  body_markdown: "# Introduction\n\nTest REST APIs.\n",
  external_url: null,
  status: "DRAFT",
  created_by: TEST_USER_ID,
  submitted_at: null,
  published_at: null,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  category: CATEGORY,
};

const PUBLISHED_REVISION = {
  ...REVISION,
  id: "7e1c9c0a-3d24-4a77-a1b3-123456789abc",
  status: "PUBLISHED",
  published_at: CREATED_AT,
};

const DRAFT_REVISION = {
  ...REVISION,
  id: "9e1c9c0a-3d24-4a77-a1b3-123456789abc",
  revision_number: 2,
  title: "Advanced API Testing",
  status: "DRAFT",
};

const RESOURCE_WITH_REVISIONS = {
  ...RESOURCE,
  revisions: [DRAFT_REVISION, PUBLISHED_REVISION],
};

const VALID_PAYLOAD = {
  categoryId: CATEGORY_ID,
  title: "Introduction to API Testing",
  summary: "A practical introduction.",
  bodyMarkdown: "# Introduction\n\nTest REST APIs.\n",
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

let previousJwtSecret: string | undefined;

describe("Resource HTTP routes", () => {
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

    findResourceCount.mockReset().mockResolvedValue(0);
    findResources.mockReset().mockResolvedValue([]);
    findResourceById.mockReset().mockResolvedValue(RESOURCE_WITH_REVISIONS);
    countReviewQueueRevisions.mockReset().mockResolvedValue(0);
    findReviewQueueRevisions.mockReset().mockResolvedValue([]);

    findActiveCategory.mockReset().mockResolvedValue(CATEGORY);
    createResourceRecord.mockReset().mockResolvedValue(RESOURCE);
    createRevisionRecord.mockReset().mockResolvedValue(REVISION);
    createAuditRecord.mockReset().mockResolvedValue({
      id: "audit-001",
    });
    findArchiveAuditRecord.mockReset().mockResolvedValue(null);
    createResourceReviewRecord.mockReset().mockResolvedValue({
      id: "resource-review-001",
      decision: "APPROVE",
      feedback: null,
      created_at: CREATED_AT,
    });

    findResourceForUpdate.mockReset().mockResolvedValue(RESOURCE);

    updateResourceRecords.mockReset().mockResolvedValue({
      count: 1,
    });

    findRevisionForUpdate.mockReset().mockResolvedValue(REVISION);

    findRevisionStatuses.mockReset().mockResolvedValue([
      {
        id: REVISION_ID,
        status: "DRAFT",
      },
    ]);

    updateRevisionRecords.mockReset().mockResolvedValue({
      count: 1,
    });

    findUpdatedRevision.mockReset().mockResolvedValue(REVISION);

    aggregateRevisionNumbers.mockReset().mockResolvedValue({
      _max: {
        revision_number: 2,
      },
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

  function configurePendingReview(): void {
    findRevisionForUpdate.mockResolvedValue({
      ...REVISION,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
      status: "PENDING_REVIEW",
      submitted_at: CREATED_AT,
      resource: {
        created_by: "ce1c9c0a-3d24-4a77-a1b3-123456789abc",
        archived_at: null,
      },
    });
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

  it("rejects unauthenticated resource creation with HTTP 401", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      payload: VALID_PAYLOAD,
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects resource creation without resources.create permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects a learner without resource creation permission", async () => {
    findUser.mockResolvedValue(activeUser("LEARNER"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("creates a resource for an authorised contributor", async () => {
    grantPermissions("resources.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expect(response.statusCode).toBe(201);

    expect(response.json()).toMatchObject({
      data: {
        resource: {
          id: RESOURCE_ID,
          revision: {
            id: REVISION_ID,
            revisionNumber: 1,
            title: VALID_PAYLOAD.title,
            summary: VALID_PAYLOAD.summary,
            bodyMarkdown: VALID_PAYLOAD.bodyMarkdown,
            externalUrl: null,
            status: "DRAFT",
            category: {
              id: CATEGORY_ID,
              name: "API Testing",
              slug: "api-testing",
            },
          },
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(runTransaction).toHaveBeenCalledOnce();
    expect(findActiveCategory).toHaveBeenCalledOnce();
    expect(createResourceRecord).toHaveBeenCalledOnce();
    expect(createRevisionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("allows an authorised administrator to create a resource", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expect(response.statusCode).toBe(201);
  });

  it("returns HTTP 400 for a malformed category UUID", async () => {
    grantPermissions("resources.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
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

  it("rejects unknown request properties", async () => {
    grantPermissions("resources.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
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

  it("rejects a request with missing required fields", async () => {
    grantPermissions("resources.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        categoryId: CATEGORY_ID,
        title: VALID_PAYLOAD.title,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 422 when the selected category is inactive or unavailable", async () => {
    grantPermissions("resources.create");
    findActiveCategory.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expectError(response, 422, "RESOURCE_CATEGORY_UNAVAILABLE");
    expect(createResourceRecord).not.toHaveBeenCalled();
    expect(createRevisionRecord).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 when the external URL is invalid", async () => {
    grantPermissions("resources.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        ...VALID_PAYLOAD,
        externalUrl: "javascript:alert(1)",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for a whitespace-only Markdown body", async () => {
    grantPermissions("resources.create");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        ...VALID_PAYLOAD,
        bodyMarkdown: "   ",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 when resource persistence fails", async () => {
    grantPermissions("resources.create");
    createResourceRecord.mockRejectedValue(new Error("Database unavailable"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");
  });

  it("returns HTTP 500 when the audit record cannot be created", async () => {
    grantPermissions("resources.create");
    createAuditRecord.mockRejectedValue(new Error("Audit insert failed"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: VALID_PAYLOAD,
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");

    expect(createResourceRecord).toHaveBeenCalledOnce();
    expect(createRevisionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("lists published resources with pagination and exposes only published revisions", async () => {
    grantPermissions("resources.read.published");

    findResourceCount.mockResolvedValue(1);
    findResources.mockResolvedValue([
      {
        ...RESOURCE_WITH_REVISIONS,
        revisions: [PUBLISHED_REVISION],
      },
    ]);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources?limit=10&offset=5",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    const body = response.json();

    expect(body.data.resources).toHaveLength(1);
    expect(body.data.resources[0]).toMatchObject({
      id: RESOURCE_ID,
      latestRevision: {
        id: PUBLISHED_REVISION.id,
        revisionNumber: 1,
        title: PUBLISHED_REVISION.title,
        status: "PUBLISHED",
      },
    });

    expect(body.data.resources[0].latestRevision.status).not.toBe("DRAFT");
    expect(body.meta.pagination).toEqual({
      limit: 10,
      offset: 5,
      total: 1,
    });

    expect(findResources).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 5,
        take: 10,
      }),
    );
  });

  it("rejects published-resource listing without read permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");

    expect(findResourceCount).not.toHaveBeenCalled();
    expect(findResources).not.toHaveBeenCalled();
  });

  it("lists the authenticated contributor's own resources, including drafts", async () => {
    grantPermissions("resources.read.own");

    findResourceCount.mockResolvedValue(1);
    findResources.mockResolvedValue([RESOURCE_WITH_REVISIONS]);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources/mine?limit=15&offset=2",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    const body = response.json();

    expect(body.data.resources).toHaveLength(1);
    expect(body.data.resources[0]).toMatchObject({
      id: RESOURCE_ID,
      latestRevision: {
        id: DRAFT_REVISION.id,
        title: "Advanced API Testing",
        status: "DRAFT",
      },
    });

    expect(body.meta.pagination).toEqual({
      limit: 15,
      offset: 2,
      total: 1,
    });

    expect(findResources).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          created_by: TEST_USER_ID,
        },
        skip: 2,
        take: 15,
      }),
    );
  });

  it("allows administrators to list resources across all owners", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.read.all");

    const otherUserResourceId = "ae1c9c0a-3d24-4a77-a1b3-123456789abc";

    findResourceCount.mockResolvedValue(2);
    findResources.mockResolvedValue([
      RESOURCE_WITH_REVISIONS,
      {
        ...RESOURCE,
        id: otherUserResourceId,
        created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
        archived_at: CREATED_AT,
        revisions: [
          {
            ...PUBLISHED_REVISION,
            id: "ce1c9c0a-3d24-4a77-a1b3-123456789abc",
            resource_id: otherUserResourceId,
          },
        ],
      },
    ]);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources/all",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    const body = response.json();

    expect(body.data.resources).toHaveLength(2);
    expect(body.data.resources.map((resource: { id: string }) => resource.id)).toEqual([
      RESOURCE_ID,
      otherUserResourceId,
    ]);

    expect(body.data.resources[1].archivedAt).toBe(CREATED_AT.toISOString());

    expect(findResources).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 20,
      }),
    );

    expect(findResources.mock.calls[0]?.[0]).not.toHaveProperty("where");
  });

  it("returns only published revisions to published-only readers", async () => {
    grantPermissions("resources.read.published");
    findResourceById.mockResolvedValue(RESOURCE_WITH_REVISIONS);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/resources/${RESOURCE_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    const body = response.json();
    const revisions = body.data.resource.revisions;

    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatchObject({
      id: PUBLISHED_REVISION.id,
      title: PUBLISHED_REVISION.title,
      status: "PUBLISHED",
    });

    expect(revisions.some((revision: { status: string }) => revision.status === "DRAFT")).toBe(
      false,
    );
  });

  it("allows resource owners with read.own permission to see all revisions", async () => {
    grantPermissions("resources.read.own");
    findResourceById.mockResolvedValue(RESOURCE_WITH_REVISIONS);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/resources/${RESOURCE_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    const body = response.json();
    const revisions = body.data.resource.revisions;

    expect(revisions).toHaveLength(2);
    expect(revisions.map((revision: { status: string }) => revision.status)).toEqual([
      "DRAFT",
      "PUBLISHED",
    ]);
  });

  it("hides another contributor's unpublished resource from an ordinary owner", async () => {
    grantPermissions("resources.read.own");

    findResourceById.mockResolvedValue({
      ...RESOURCE_WITH_REVISIONS,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
      revisions: [DRAFT_REVISION],
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/resources/${RESOURCE_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "RESOURCE_NOT_FOUND");
  });

  it("returns HTTP 404 when the requested resource does not exist", async () => {
    grantPermissions("resources.read.published");
    findResourceById.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/resources/${RESOURCE_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "RESOURCE_NOT_FOUND");
  });

  it("allows administrators to inspect all revisions across resource owners", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.read.all");

    findResourceById.mockResolvedValue({
      ...RESOURCE_WITH_REVISIONS,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/resources/${RESOURCE_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    const revisions = response.json().data.resource.revisions;

    expect(revisions).toHaveLength(2);
    expect(revisions.map((revision: { status: string }) => revision.status)).toEqual([
      "DRAFT",
      "PUBLISHED",
    ]);
  });

  it("rejects malformed resource IDs", async () => {
    grantPermissions("resources.read.published");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources/not-a-valid-uuid",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(findResourceById).not.toHaveBeenCalled();
  });

  it("allows an authorised contributor to edit their draft revision", async () => {
    grantPermissions("resources.update.own");

    const updatedRevision = {
      ...REVISION,
      title: "Advanced API Testing",
    };

    findUpdatedRevision.mockResolvedValue(updatedRevision);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Advanced API Testing",
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: REVISION_ID,
          resourceId: RESOURCE_ID,
          revisionNumber: 1,
          title: "Advanced API Testing",
          status: "DRAFT",
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(updateRevisionRecords).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("allows an authorised contributor to create a revision from published content", async () => {
    grantPermissions("resources.update.own");

    const newRevision = {
      ...REVISION,
      id: "de1c9c0a-3d24-4a77-a1b3-123456789abc",
      revision_number: 3,
      status: "DRAFT",
    };

    findRevisionForUpdate.mockResolvedValueOnce(null).mockResolvedValueOnce(PUBLISHED_REVISION);

    aggregateRevisionNumbers.mockResolvedValue({
      _max: {
        revision_number: 2,
      },
    });

    createRevisionRecord.mockResolvedValue(newRevision);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(201);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: newRevision.id,
          resourceId: RESOURCE_ID,
          revisionNumber: 3,
          title: REVISION.title,
          status: "DRAFT",
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(createRevisionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("rejects unauthenticated revision editing", async () => {
    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}`,
      payload: {
        title: "Unauthorised edit",
      },
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects revision creation without resources.update.own permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("hides another user's resource when they attempt to edit its revision", async () => {
    grantPermissions("resources.update.own");

    findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Unauthorised revision edit",
      },
    });

    expectError(response, 404, "RESOURCE_REVISION_NOT_FOUND");
    expect(updateRevisionRecords).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when editing a revision pending review", async () => {
    grantPermissions("resources.update.own");

    findRevisionForUpdate.mockResolvedValue({
      ...REVISION,
      status: "PENDING_REVIEW",
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Attempted edit",
      },
    });

    expectError(response, 409, "RESOURCE_REVISION_CONFLICT");
    expect(updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when creating a revision while an approved working revision exists", async () => {
    grantPermissions("resources.update.own");

    findRevisionForUpdate.mockResolvedValue({
      ...REVISION,
      status: "APPROVED",
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "RESOURCE_REVISION_CONFLICT");
    expect(createRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects revision editing with an empty request body", async () => {
    grantPermissions("resources.update.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {},
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects revision editing with a malformed resource UUID", async () => {
    grantPermissions("resources.update.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/resources/not-a-uuid/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Updated title",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects revision editing with a malformed revision UUID", async () => {
    grantPermissions("resources.update.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/not-a-uuid`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Updated title",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 when the revision to edit does not exist", async () => {
    grantPermissions("resources.update.own");
    findRevisionForUpdate.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Updated title",
      },
    });

    expectError(response, 404, "RESOURCE_REVISION_NOT_FOUND");
    expect(updateRevisionRecords).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when creating a revision for an archived resource", async () => {
    grantPermissions("resources.update.own");

    findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "RESOURCE_REVISION_CONFLICT");
    expect(createRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when no published source revision exists", async () => {
    grantPermissions("resources.update.own");

    findRevisionForUpdate.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "RESOURCE_REVISION_CONFLICT");
    expect(aggregateRevisionNumbers).not.toHaveBeenCalled();
    expect(createRevisionRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 when revision-edit audit logging fails", async () => {
    grantPermissions("resources.update.own");

    createAuditRecord.mockRejectedValue(new Error("Revision audit insert failed"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        title: "Updated title",
      },
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");
    expect(updateRevisionRecords).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("returns HTTP 500 when new-revision audit logging fails", async () => {
    grantPermissions("resources.update.own");

    const newRevision = {
      ...REVISION,
      id: "de1c9c0a-3d24-4a77-a1b3-123456789abc",
      revision_number: 3,
      status: "DRAFT",
    };

    findRevisionForUpdate.mockResolvedValueOnce(null).mockResolvedValueOnce(PUBLISHED_REVISION);

    aggregateRevisionNumbers.mockResolvedValue({
      _max: {
        revision_number: 2,
      },
    });

    createRevisionRecord.mockResolvedValue(newRevision);

    createAuditRecord.mockRejectedValue(new Error("Revision creation audit failed"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");
    expect(createRevisionRecord).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("allows an authorised contributor to submit a draft revision for review", async () => {
    grantPermissions("resources.submit.own");

    const submittedAt = new Date("2026-12-02T10:00:00.000Z");

    findUpdatedRevision.mockResolvedValue({
      ...REVISION,
      status: "PENDING_REVIEW",
      submitted_at: submittedAt,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: REVISION_ID,
          resourceId: RESOURCE_ID,
          revisionNumber: 1,
          title: REVISION.title,
          status: "PENDING_REVIEW",
          submittedAt: submittedAt.toISOString(),
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(updateRevisionRecords).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: REVISION_ID,
        resource_id: RESOURCE_ID,
        status: "DRAFT",
        submitted_at: null,
      }),
      data: {
        status: "PENDING_REVIEW",
        submitted_at: expect.any(Date),
      },
    });

    expect(createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "RESOURCE_REVISION_SUBMITTED",
          entity_type: "RESOURCE_REVISION",
          entity_id: REVISION_ID,
        }),
      }),
    );
  });

  it("rejects unauthenticated revision submission", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/submit`,
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects revision submission without resources.submit.own permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("hides another user's resource when they attempt to submit its revision", async () => {
    grantPermissions("resources.submit.own");

    findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "RESOURCE_REVISION_NOT_FOUND");
    expect(updateRevisionRecords).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when submitting a revision belonging to an archived resource", async () => {
    grantPermissions("resources.submit.own");

    findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "RESOURCE_REVISION_CONFLICT");
    expect(updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 when the revision to submit does not exist", async () => {
    grantPermissions("resources.submit.own");
    findRevisionForUpdate.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "RESOURCE_REVISION_NOT_FOUND");
    expect(updateRevisionRecords).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when attempting to submit a revision already pending review", async () => {
    grantPermissions("resources.submit.own");

    findRevisionForUpdate.mockResolvedValue({
      ...REVISION,
      status: "PENDING_REVIEW",
      submitted_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "RESOURCE_REVISION_CONFLICT");
    expect(updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("rejects submission with a malformed resource UUID", async () => {
    grantPermissions("resources.submit.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/not-a-uuid/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects submission with a malformed revision UUID", async () => {
    grantPermissions("resources.submit.own");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/not-a-uuid/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 when submission audit logging fails", async () => {
    grantPermissions("resources.submit.own");

    findUpdatedRevision.mockResolvedValue({
      ...REVISION,
      status: "PENDING_REVIEW",
      submitted_at: CREATED_AT,
    });

    createAuditRecord.mockRejectedValue(new Error("Revision submission audit failed"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/submit`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");
    expect(updateRevisionRecords).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });

  it("lists pending revisions for an authorised reviewer with pagination", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.review");

    const reviewQueueRevision = {
      ...REVISION,
      status: "PENDING_REVIEW",
      submitted_at: CREATED_AT,
      author: {
        id: TEST_USER_ID,
        first_name: "Amina",
        last_name: "Okafor",
        display_name: "Amina",
      },
    };

    countReviewQueueRevisions.mockResolvedValue(1);
    findReviewQueueRevisions.mockResolvedValue([reviewQueueRevision]);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources/review-queue?limit=10&offset=5",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    const body = response.json();

    expect(body.data.revisions).toHaveLength(1);
    expect(body.data.revisions[0]).toMatchObject({
      id: REVISION_ID,
      resourceId: RESOURCE_ID,
      revisionNumber: 1,
      title: REVISION.title,
      summary: REVISION.summary,
      bodyMarkdown: REVISION.body_markdown,
      externalUrl: null,
      status: "PENDING_REVIEW",
      submittedAt: CREATED_AT.toISOString(),
      createdAt: CREATED_AT.toISOString(),
      updatedAt: CREATED_AT.toISOString(),
      category: CATEGORY,
      author: {
        id: TEST_USER_ID,
        firstName: "Amina",
        lastName: "Okafor",
        displayName: "Amina",
      },
    });

    expect(body.data.revisions[0].author).not.toHaveProperty("email");

    expect(body.meta).toMatchObject({
      requestId: expect.any(String),
      pagination: {
        limit: 10,
        offset: 5,
        total: 1,
      },
    });

    expect(countReviewQueueRevisions).toHaveBeenCalledOnce();
    expect(findReviewQueueRevisions).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 5,
        take: 10,
      }),
    );
  });

  it("rejects unauthenticated access to the reviewer queue", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources/review-queue",
    });

    expect(response.statusCode).toBe(401);
    expect(countReviewQueueRevisions).not.toHaveBeenCalled();
    expect(findReviewQueueRevisions).not.toHaveBeenCalled();
  });

  it("rejects users without resources.review permission", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources/review-queue",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(countReviewQueueRevisions).not.toHaveBeenCalled();
    expect(findReviewQueueRevisions).not.toHaveBeenCalled();
  });

  it("rejects invalid reviewer queue pagination parameters", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.review");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources/review-queue?limit=0&unexpected=true",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(countReviewQueueRevisions).not.toHaveBeenCalled();
    expect(findReviewQueueRevisions).not.toHaveBeenCalled();
  });

  it("returns an empty reviewer queue when no submissions are pending", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.review");

    countReviewQueueRevisions.mockResolvedValue(0);
    findReviewQueueRevisions.mockResolvedValue([]);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/resources/review-queue",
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

  it("allows an authorised administrator to approve a pending revision", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.review");
    configurePendingReview();

    findUpdatedRevision.mockResolvedValue({
      ...REVISION,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
      status: "APPROVED",
      submitted_at: CREATED_AT,
    });

    createResourceReviewRecord.mockResolvedValue({
      id: "resource-review-001",
      decision: "APPROVE",
      feedback: "Content is accurate.",
      created_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "APPROVE",
        feedback: "Content is accurate.",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: REVISION_ID,
          resourceId: RESOURCE_ID,
          status: "APPROVED",
          submittedAt: CREATED_AT.toISOString(),
        },
        review: {
          id: "resource-review-001",
          decision: "APPROVE",
          feedback: "Content is accurate.",
          createdAt: CREATED_AT.toISOString(),
        },
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(updateRevisionRecords).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "PENDING_REVIEW",
        }),
        data: {
          status: "APPROVED",
        },
      }),
    );

    expect(createResourceReviewRecord).toHaveBeenCalledWith({
      data: {
        resource_revision_id: REVISION_ID,
        reviewer_id: TEST_USER_ID,
        decision: "APPROVE",
        feedback: "Content is accurate.",
      },
    });

    expect(createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "RESOURCE_REVISION_REVIEWED",
          entity_type: "RESOURCE_REVISION",
          entity_id: REVISION_ID,
        }),
      }),
    );
  });

  it("allows an authorised administrator to request changes with feedback", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.review");
    configurePendingReview();

    findUpdatedRevision.mockResolvedValue({
      ...REVISION,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
      status: "CHANGES_REQUESTED",
      submitted_at: CREATED_AT,
    });

    createResourceReviewRecord.mockResolvedValue({
      id: "resource-review-002",
      decision: "REQUEST_CHANGES",
      feedback: "Please clarify the API authentication examples.",
      created_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "REQUEST_CHANGES",
        feedback: "  Please clarify the API authentication examples.  ",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: REVISION_ID,
          status: "CHANGES_REQUESTED",
        },
        review: {
          id: "resource-review-002",
          decision: "REQUEST_CHANGES",
          feedback: "Please clarify the API authentication examples.",
        },
      },
    });

    expect(updateRevisionRecords).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          status: "CHANGES_REQUESTED",
        },
      }),
    );

    expect(createResourceReviewRecord).toHaveBeenCalledWith({
      data: {
        resource_revision_id: REVISION_ID,
        reviewer_id: TEST_USER_ID,
        decision: "REQUEST_CHANGES",
        feedback: "Please clarify the API authentication examples.",
      },
    });
  });

  it("rejects a change request with whitespace-only feedback", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.review");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "REQUEST_CHANGES",
        feedback: "   ",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(findRevisionForUpdate).not.toHaveBeenCalled();
    expect(updateRevisionRecords).not.toHaveBeenCalled();
    expect(createResourceReviewRecord).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated access to the review decision endpoint", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/review`,
      payload: {
        decision: "APPROVE",
      },
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects users without resources.review permission from reviewing revisions", async () => {
    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/review`,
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

  it("rejects unsupported review decisions", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.review");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/review`,
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        decision: "REJECT",
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("allows an authorised administrator to publish an approved revision", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.publish");

    const approvedRevision = {
      ...REVISION,
      status: "APPROVED",
      submitted_at: CREATED_AT,
      published_at: null,
    };

    const publishedAt = new Date("2026-12-04T10:00:00.000Z");

    findRevisionForUpdate.mockResolvedValueOnce(approvedRevision).mockResolvedValueOnce(null);

    findUpdatedRevision.mockResolvedValue({
      ...approvedRevision,
      status: "PUBLISHED",
      published_at: publishedAt,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: REVISION_ID,
          resourceId: RESOURCE_ID,
          revisionNumber: 1,
          title: REVISION.title,
          status: "PUBLISHED",
          submittedAt: CREATED_AT.toISOString(),
          publishedAt: publishedAt.toISOString(),
        },
        supersededRevision: null,
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(updateRevisionRecords).toHaveBeenCalledOnce();
    expect(updateRevisionRecords).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: REVISION_ID,
          resource_id: RESOURCE_ID,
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
          action: "RESOURCE_REVISION_PUBLISHED",
          entity_type: "RESOURCE_REVISION",
          entity_id: REVISION_ID,
        }),
      }),
    );
  });

  it("supersedes the existing publication when publishing a replacement", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.publish");

    const approvedRevision = {
      ...DRAFT_REVISION,
      status: "APPROVED",
      submitted_at: CREATED_AT,
      published_at: null,
    };

    const previousPublishedRevision = {
      id: PUBLISHED_REVISION.id,
      revision_number: PUBLISHED_REVISION.revision_number,
      published_at: PUBLISHED_REVISION.published_at,
    };

    const publishedAt = new Date("2026-12-04T11:00:00.000Z");

    findRevisionForUpdate
      .mockResolvedValueOnce(approvedRevision)
      .mockResolvedValueOnce(previousPublishedRevision);

    findUpdatedRevision.mockResolvedValue({
      ...approvedRevision,
      status: "PUBLISHED",
      published_at: publishedAt,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${DRAFT_REVISION.id}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        revision: {
          id: DRAFT_REVISION.id,
          status: "PUBLISHED",
          publishedAt: publishedAt.toISOString(),
        },
        supersededRevision: {
          id: PUBLISHED_REVISION.id,
          revisionNumber: PUBLISHED_REVISION.revision_number,
          status: "SUPERSEDED",
          publishedAt: PUBLISHED_REVISION.published_at.toISOString(),
        },
      },
    });

    expect(updateRevisionRecords).toHaveBeenCalledTimes(2);

    expect(updateRevisionRecords).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({
          id: PUBLISHED_REVISION.id,
          status: "PUBLISHED",
        }),
        data: {
          status: "SUPERSEDED",
        },
      }),
    );

    expect(updateRevisionRecords).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          id: DRAFT_REVISION.id,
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
          action: "RESOURCE_REVISION_PUBLISHED",
          entity_id: DRAFT_REVISION.id,
        }),
      }),
    );
  });

  it("rejects unauthenticated access to the publication endpoint", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/publish`,
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects users without resources.publish permission", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when attempting to publish a revision that is not approved", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.publish");

    findRevisionForUpdate.mockResolvedValue({
      ...REVISION,
      status: "DRAFT",
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "RESOURCE_REVISION_CONFLICT");
    expect(updateRevisionRecords).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when attempting to publish a revision belonging to an archived resource", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.publish");

    findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/${REVISION_ID}/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "RESOURCE_REVISION_CONFLICT");
    expect(updateRevisionRecords).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 when the publication request contains a malformed revision UUID", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.publish");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/revisions/not-a-uuid/publish`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("allows an authorised administrator to archive a resource", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.archive");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/archive`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toMatchObject({
      data: {
        resource: {
          id: RESOURCE_ID,
          archivedAt: expect.any(String),
        },
        archivedRevisionCount: 1,
      },
      meta: {
        requestId: expect.any(String),
      },
    });

    expect(updateResourceRecords).toHaveBeenCalledOnce();
    expect(updateRevisionRecords).toHaveBeenCalledOnce();

    expect(createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "RESOURCE_ARCHIVED",
          entity_type: "RESOURCE",
          entity_id: RESOURCE_ID,
        }),
      }),
    );
  });

  it("rejects unauthenticated access to the resource archive endpoint", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/archive`,
    });

    expect(response.statusCode).toBe(401);
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects users without resources.archive permission", async () => {
    findUser.mockResolvedValue(activeUser("CONTRIBUTOR"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/archive`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 403, "FORBIDDEN");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 when the resource to archive does not exist", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.archive");
    findResourceForUpdate.mockResolvedValue(null);

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/archive`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 404, "RESOURCE_NOT_FOUND");
    expect(updateResourceRecords).not.toHaveBeenCalled();
    expect(updateRevisionRecords).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when the resource is already archived", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.archive");

    findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/archive`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 409, "RESOURCE_CONFLICT");
    expect(updateResourceRecords).not.toHaveBeenCalled();
    expect(updateRevisionRecords).not.toHaveBeenCalled();
    expect(createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 when the archive request contains a malformed resource UUID", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.archive");

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/resources/not-a-uuid/archive",
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 400, "VALIDATION_ERROR");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 when resource archive audit logging fails", async () => {
    findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
    grantPermissions("resources.archive");

    createAuditRecord.mockRejectedValue(new Error("Resource archive audit failed"));

    const token = await makeAccessToken();

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/resources/${RESOURCE_ID}/archive`,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expectError(response, 500, "INTERNAL_SERVER_ERROR");
    expect(updateResourceRecords).toHaveBeenCalledOnce();
    expect(updateRevisionRecords).toHaveBeenCalledOnce();
    expect(createAuditRecord).toHaveBeenCalledOnce();
  });
  describe("Resource restoration route", () => {
    const revisionStates = [
      {
        revisionId: REVISION_ID,
        status: "DRAFT",
      },
    ];

    function prepareRestoration() {
      findResourceForUpdate.mockResolvedValue({
        ...RESOURCE,
        archived_at: CREATED_AT,
      });

      findArchiveAuditRecord.mockResolvedValue({
        before_data: {
          archivedAt: null,
          revisionStates,
        },
        after_data: {
          archivedAt: CREATED_AT.toISOString(),
          archivedRevisionCount: 1,
        },
      });

      findRevisionStatuses.mockResolvedValue([
        {
          id: REVISION_ID,
          status: "ARCHIVED",
        },
      ]);
    }

    it("restores an archived resource for an authorised administrator", async () => {
      findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
      grantPermissions("resources.restore");
      prepareRestoration();

      const token = await makeAccessToken();

      const response = await app.inject({
        method: "POST",
        url: `/api/v1/resources/${RESOURCE_ID}/restore`,
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      expect(response.statusCode).toBe(200);

      expect(response.json()).toMatchObject({
        data: {
          resource: {
            id: RESOURCE_ID,
            restoredAt: expect.any(String),
          },
          restoredRevisionCount: 1,
        },
        meta: {
          requestId: expect.any(String),
        },
      });

      expect(findArchiveAuditRecord).toHaveBeenCalledOnce();
      expect(updateResourceRecords).toHaveBeenCalledOnce();
      expect(updateRevisionRecords).toHaveBeenCalledOnce();

      expect(createAuditRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "RESOURCE_RESTORED",
            entity_type: "RESOURCE",
            entity_id: RESOURCE_ID,
          }),
        }),
      );
    });

    it("rejects unauthenticated restoration requests", async () => {
      const response = await app.inject({
        method: "POST",
        url: `/api/v1/resources/${RESOURCE_ID}/restore`,
      });

      expect(response.statusCode).toBe(401);
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it("rejects users without resources.restore permission", async () => {
      findUser.mockResolvedValue(activeUser("CONTRIBUTOR"));

      const token = await makeAccessToken();

      const response = await app.inject({
        method: "POST",
        url: `/api/v1/resources/${RESOURCE_ID}/restore`,
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      expectError(response, 403, "FORBIDDEN");
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it("rejects a malformed resource UUID", async () => {
      findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
      grantPermissions("resources.restore");

      const token = await makeAccessToken();

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/resources/not-a-uuid/restore",
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      expectError(response, 400, "VALIDATION_ERROR");
      expect(runTransaction).not.toHaveBeenCalled();
    });

    it("returns HTTP 409 when the resource is not archived", async () => {
      findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
      grantPermissions("resources.restore");

      const token = await makeAccessToken();

      const response = await app.inject({
        method: "POST",
        url: `/api/v1/resources/${RESOURCE_ID}/restore`,
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      expectError(response, 409, "RESOURCE_CONFLICT");
      expect(findArchiveAuditRecord).not.toHaveBeenCalled();
      expect(updateResourceRecords).not.toHaveBeenCalled();
    });

    it("returns HTTP 409 when the archive snapshot is unavailable", async () => {
      findUser.mockResolvedValue(activeUser("ADMINISTRATOR"));
      grantPermissions("resources.restore");

      findResourceForUpdate.mockResolvedValue({
        ...RESOURCE,
        archived_at: CREATED_AT,
      });

      const token = await makeAccessToken();

      const response = await app.inject({
        method: "POST",
        url: `/api/v1/resources/${RESOURCE_ID}/restore`,
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      expectError(response, 409, "RESOURCE_CONFLICT");
      expect(updateResourceRecords).not.toHaveBeenCalled();
      expect(updateRevisionRecords).not.toHaveBeenCalled();
    });
  });
});
