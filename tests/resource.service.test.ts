import { describe, expect, it, vi } from "vitest";

import {
  InvalidResourceInputError,
  ResourceCategoryUnavailableError,
  ResourceConflictError,
  ResourceNotFoundError,
  ResourceRevisionConflictError,
  ResourceRevisionNotFoundError,
} from "../src/modules/resources/resource.errors.js";

import {
  archiveResource,
  createResource,
  createResourceRevision,
  getResourceById,
  listAllResources,
  listOwnResources,
  listPublishedResources,
  listResourceReviewQueue,
  publishResourceRevision,
  restoreResource,
  reviewResourceRevision,
  submitResourceRevision,
  updateResourceRevision,
  type ResourceServiceDependencies,
} from "../src/modules/resources/resource.service.js";

const USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const RESOURCE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";

const CREATED_AT = new Date("2026-11-25T10:00:00.000Z");

const CATEGORY = {
  id: CATEGORY_ID,
  name: "API Testing",
  slug: "api-testing",
};

const RESOURCE = {
  id: RESOURCE_ID,
  created_by: USER_ID,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  archived_at: null,
};

const REVISION = {
  id: "6e1c9c0a-3d24-4a77-a1b3-123456789abc",
  resource_id: RESOURCE_ID,
  revision_number: 1,
  category_id: CATEGORY_ID,
  title: "Introduction to API Testing",
  summary: "A practical introduction.",
  body_markdown: "# Introduction\n\nTest REST APIs.\n",
  external_url: null,
  status: "DRAFT",
  created_by: USER_ID,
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

const INPUT = {
  categoryId: CATEGORY_ID,
  title: "Introduction to API Testing",
  summary: "A practical introduction.",
  bodyMarkdown: "# Introduction\n\nTest REST APIs.\n",
};

const CONTEXT = {
  userId: USER_ID,
  actorRoleSnapshot: "CONTRIBUTOR",
  requestId: "request-resource-001",
};

function createMockDependencies() {
  const findResourceCount = vi.fn().mockResolvedValue(0);
  const findResources = vi.fn().mockResolvedValue([]);
  const findResourceById = vi.fn().mockResolvedValue(null);
  const countReviewQueueRevisions = vi.fn().mockResolvedValue(0);
  const findReviewQueueRevisions = vi.fn().mockResolvedValue([]);

  const findActiveCategory = vi.fn().mockResolvedValue(CATEGORY);
  const createResourceRecord = vi.fn().mockResolvedValue(RESOURCE);
  const createRevisionRecord = vi.fn().mockResolvedValue(REVISION);
  const createAuditRecord = vi.fn().mockResolvedValue({ id: "audit-001" });
  const findArchiveAuditRecord = vi.fn().mockResolvedValue(null);
  const createResourceReviewRecord = vi.fn().mockResolvedValue({
    id: "resource-review-001",
  });

  const findResourceForUpdate = vi.fn().mockResolvedValue({
    id: RESOURCE_ID,
    created_by: USER_ID,
    archived_at: null,
  });

  const updateResourceRecords = vi.fn().mockResolvedValue({
    count: 1,
  });

  const findRevisionForUpdate = vi.fn().mockResolvedValue(REVISION);

  const findRevisionStatuses = vi.fn().mockResolvedValue([]);

  const updateRevisionRecords = vi.fn().mockResolvedValue({
    count: 1,
  });

  const findUpdatedRevision = vi.fn().mockResolvedValue(REVISION);

  const aggregateRevisionNumbers = vi.fn().mockResolvedValue({
    _max: {
      revision_number: 2,
    },
  });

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

  const runTransaction = vi.fn(
    async (callback: (transaction: typeof transactionClient) => Promise<unknown>) =>
      callback(transactionClient),
  );

  const dependencies = {
    prisma: {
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
    },
  } as unknown as ResourceServiceDependencies;

  return {
    dependencies,
    mocks: {
      findResourceCount,
      findResources,
      findResourceById,
      countReviewQueueRevisions,
      findReviewQueueRevisions,
      findActiveCategory,
      createResourceRecord,
      createRevisionRecord,
      createAuditRecord,
      findArchiveAuditRecord,
      createResourceReviewRecord,
      findResourceForUpdate,
      updateResourceRecords,
      findRevisionForUpdate,
      findRevisionStatuses,
      updateRevisionRecords,
      findUpdatedRevision,
      aggregateRevisionNumbers,
      runTransaction,
    },
  };
}

describe("Resource creation service", () => {
  it("creates a resource, its first draft revision and an audit record", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const result = await createResource(INPUT, CONTEXT, dependencies);

    expect(result).toEqual({
      resource: RESOURCE,
      revision: REVISION,
    });

    expect(mocks.runTransaction).toHaveBeenCalledOnce();

    expect(mocks.findActiveCategory).toHaveBeenCalledWith({
      where: {
        id: CATEGORY_ID,
        is_active: true,
      },
      select: {
        id: true,
        name: true,
        slug: true,
      },
    });

    expect(mocks.createResourceRecord).toHaveBeenCalledWith({
      data: {
        created_by: USER_ID,
      },
    });

    expect(mocks.createRevisionRecord).toHaveBeenCalledWith({
      data: {
        resource_id: RESOURCE_ID,
        revision_number: 1,
        category_id: CATEGORY_ID,
        title: INPUT.title,
        summary: INPUT.summary,
        body_markdown: INPUT.bodyMarkdown,
        external_url: null,
        status: "DRAFT",
        created_by: USER_ID,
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

    expect(mocks.createAuditRecord).toHaveBeenCalledWith({
      data: {
        actor_user_id: USER_ID,
        actor_role_snapshot: "CONTRIBUTOR",
        action: "RESOURCE_CREATED",
        entity_type: "RESOURCE",
        entity_id: RESOURCE_ID,
        request_id: CONTEXT.requestId,
        after_data: {
          revisionId: REVISION.id,
          revisionNumber: 1,
          title: REVISION.title,
          categoryId: CATEGORY_ID,
          status: "DRAFT",
        },
      },
    });
  });

  it("trims the title and summary before persistence", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await createResource(
      {
        ...INPUT,
        title: "  Introduction to API Testing  ",
        summary: "  A practical introduction.  ",
      },
      CONTEXT,
      dependencies,
    );

    expect(mocks.createRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: "Introduction to API Testing",
          summary: "A practical introduction.",
        }),
      }),
    );
  });

  it("preserves Markdown content exactly as submitted", async () => {
    const { dependencies, mocks } = createMockDependencies();
    const markdown = "\n# Introduction\n\n```javascript\nexpect(true).toBe(true);\n```\n";

    await createResource(
      {
        ...INPUT,
        bodyMarkdown: markdown,
      },
      CONTEXT,
      dependencies,
    );

    expect(mocks.createRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          body_markdown: markdown,
        }),
      }),
    );
  });

  it("rejects an inactive or nonexistent category", async () => {
    const { dependencies, mocks } = createMockDependencies();
    mocks.findActiveCategory.mockResolvedValue(null);

    await expect(createResource(INPUT, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceCategoryUnavailableError,
    );

    expect(mocks.createResourceRecord).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects whitespace-only titles", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createResource(
        {
          ...INPUT,
          title: "   ",
        },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidResourceInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects whitespace-only summaries", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createResource(
        {
          ...INPUT,
          summary: "   ",
        },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidResourceInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects whitespace-only Markdown bodies", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createResource(
        {
          ...INPUT,
          bodyMarkdown: " \n  ",
        },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidResourceInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("normalises an empty external URL to null", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await createResource(
      {
        ...INPUT,
        externalUrl: "   ",
      },
      CONTEXT,
      dependencies,
    );

    expect(mocks.createRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          external_url: null,
        }),
      }),
    );
  });

  it("accepts a valid HTTPS external URL", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await createResource(
      {
        ...INPUT,
        externalUrl: "https://example.com/api-testing",
      },
      CONTEXT,
      dependencies,
    );

    expect(mocks.createRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          external_url: "https://example.com/api-testing",
        }),
      }),
    );
  });

  it("rejects non-HTTP external URLs", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createResource(
        {
          ...INPUT,
          externalUrl: "javascript:alert(1)",
        },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidResourceInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects external URLs containing embedded credentials", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createResource(
        {
          ...INPUT,
          externalUrl: "https://user:password@example.com/resource",
        },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidResourceInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("propagates an audit-log failure", async () => {
    const { dependencies, mocks } = createMockDependencies();
    mocks.createAuditRecord.mockRejectedValue(new Error("Audit insert failed"));

    await expect(createResource(INPUT, CONTEXT, dependencies)).rejects.toThrow(
      "Audit insert failed",
    );
  });
});

describe("Resource retrieval service", () => {
  it("lists only active resources with published revisions", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceCount.mockResolvedValue(1);
    mocks.findResources.mockResolvedValue([
      {
        ...RESOURCE,
        revisions: [PUBLISHED_REVISION],
      },
    ]);

    const result = await listPublishedResources({ limit: 10, offset: 5 }, dependencies);

    expect(result.total).toBe(1);
    expect(result.resources).toHaveLength(1);

    expect(mocks.findResourceCount).toHaveBeenCalledWith({
      where: {
        archived_at: null,
        revisions: {
          some: {
            status: "PUBLISHED",
          },
        },
      },
    });

    expect(mocks.findResources).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          archived_at: null,
          revisions: {
            some: {
              status: "PUBLISHED",
            },
          },
        },
        orderBy: [
          {
            created_at: "desc",
          },
          {
            id: "desc",
          },
        ],
        skip: 5,
        take: 10,
      }),
    );
  });

  it("lists only resources created by the requested owner", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceCount.mockResolvedValue(1);
    mocks.findResources.mockResolvedValue([RESOURCE_WITH_REVISIONS]);

    const result = await listOwnResources(USER_ID, { limit: 15, offset: 2 }, dependencies);

    expect(result.total).toBe(1);
    expect(result.resources).toHaveLength(1);

    expect(mocks.findResourceCount).toHaveBeenCalledWith({
      where: {
        created_by: USER_ID,
      },
    });

    expect(mocks.findResources).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          created_by: USER_ID,
        },
        orderBy: [
          {
            created_at: "desc",
          },
          {
            id: "desc",
          },
        ],
        skip: 2,
        take: 15,
      }),
    );
  });

  it("lists all resources without restricting ownership or archive status", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceCount.mockResolvedValue(2);
    mocks.findResources.mockResolvedValue([
      RESOURCE_WITH_REVISIONS,
      {
        ...RESOURCE,
        id: "ae1c9c0a-3d24-4a77-a1b3-123456789abc",
        archived_at: CREATED_AT,
        created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
        revisions: [PUBLISHED_REVISION],
      },
    ]);

    const result = await listAllResources({ limit: 20, offset: 0 }, dependencies);

    expect(result.total).toBe(2);
    expect(result.resources).toHaveLength(2);

    expect(mocks.findResourceCount).toHaveBeenCalledOnce();
    expect(mocks.findResources).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          {
            created_at: "desc",
          },
          {
            id: "desc",
          },
        ],
        skip: 0,
        take: 20,
      }),
    );

    expect(mocks.findResources.mock.calls[0]?.[0]).not.toHaveProperty("where");
  });

  it("returns only published revisions to published-only readers", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceById.mockResolvedValue(RESOURCE_WITH_REVISIONS);

    const result = await getResourceById(
      RESOURCE_ID,
      {
        userId: USER_ID,
        canReadOwn: false,
        canReadAll: false,
      },
      dependencies,
    );

    expect(result.revisions).toEqual([PUBLISHED_REVISION]);
    expect(result.revisions.every((revision) => revision.status === "PUBLISHED")).toBe(true);
  });

  it("returns all revisions to the resource owner with read.own permission", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceById.mockResolvedValue(RESOURCE_WITH_REVISIONS);

    const result = await getResourceById(
      RESOURCE_ID,
      {
        userId: USER_ID,
        canReadOwn: true,
        canReadAll: false,
      },
      dependencies,
    );

    expect(result.revisions).toEqual([DRAFT_REVISION, PUBLISHED_REVISION]);
  });

  it("does not expose another owner's drafts to a user with read.own permission", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceById.mockResolvedValue({
      ...RESOURCE_WITH_REVISIONS,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
    });

    const result = await getResourceById(
      RESOURCE_ID,
      {
        userId: USER_ID,
        canReadOwn: true,
        canReadAll: false,
      },
      dependencies,
    );

    expect(result.revisions).toEqual([PUBLISHED_REVISION]);
  });

  it("hides archived resources from published-only readers", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceById.mockResolvedValue({
      ...RESOURCE_WITH_REVISIONS,
      archived_at: CREATED_AT,
    });

    await expect(
      getResourceById(
        RESOURCE_ID,
        {
          userId: USER_ID,
          canReadOwn: false,
          canReadAll: false,
        },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceNotFoundError);
  });

  it("allows administrators to retrieve archived resources and all revisions", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceById.mockResolvedValue({
      ...RESOURCE_WITH_REVISIONS,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
      archived_at: CREATED_AT,
    });

    const result = await getResourceById(
      RESOURCE_ID,
      {
        userId: USER_ID,
        canReadOwn: false,
        canReadAll: true,
      },
      dependencies,
    );

    expect(result.archived_at).toEqual(CREATED_AT);
    expect(result.revisions).toEqual([DRAFT_REVISION, PUBLISHED_REVISION]);
  });

  it("throws ResourceNotFoundError when the resource does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceById.mockResolvedValue(null);

    await expect(
      getResourceById(
        RESOURCE_ID,
        {
          userId: USER_ID,
          canReadOwn: false,
          canReadAll: false,
        },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceNotFoundError);
  });
});

describe("Resource review queue service", () => {
  it("returns pending revisions in FIFO order with archived resources excluded", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const reviewQueueRevision = {
      ...REVISION,
      status: "PENDING_REVIEW",
      submitted_at: CREATED_AT,
      author: {
        id: USER_ID,
        first_name: "Michael",
        last_name: "Ejeh",
        display_name: "Michael Ejeh",
      },
    };

    mocks.countReviewQueueRevisions.mockResolvedValue(1);
    mocks.findReviewQueueRevisions.mockResolvedValue([reviewQueueRevision]);

    const result = await listResourceReviewQueue({ limit: 10, offset: 5 }, dependencies);

    expect(result).toEqual({
      revisions: [reviewQueueRevision],
      total: 1,
    });

    const expectedWhere = {
      status: "PENDING_REVIEW",
      resource: {
        is: {
          archived_at: null,
        },
      },
    };

    expect(mocks.countReviewQueueRevisions).toHaveBeenCalledWith({
      where: expectedWhere,
    });

    expect(mocks.findReviewQueueRevisions).toHaveBeenCalledWith({
      where: expectedWhere,
      orderBy: [
        {
          submitted_at: {
            sort: "asc",
            nulls: "last",
          },
        },
        {
          id: "asc",
        },
      ],
      skip: 5,
      take: 10,
      select: {
        id: true,
        resource_id: true,
        revision_number: true,
        title: true,
        summary: true,
        body_markdown: true,
        external_url: true,
        status: true,
        submitted_at: true,
        created_at: true,
        updated_at: true,
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
        author: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            display_name: true,
          },
        },
      },
    });
  });

  it("returns an empty queue when no revisions are pending review", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.countReviewQueueRevisions.mockResolvedValue(0);
    mocks.findReviewQueueRevisions.mockResolvedValue([]);

    const result = await listResourceReviewQueue({ limit: 20, offset: 0 }, dependencies);

    expect(result).toEqual({
      revisions: [],
      total: 0,
    });

    expect(mocks.countReviewQueueRevisions).toHaveBeenCalledOnce();
    expect(mocks.findReviewQueueRevisions).toHaveBeenCalledOnce();
  });
});

describe("Resource revision editing service", () => {
  it("updates a draft revision and creates an audit record", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const updatedRevision = {
      ...REVISION,
      title: "Advanced API Testing",
    };

    mocks.findUpdatedRevision.mockResolvedValue(updatedRevision);

    const result = await updateResourceRevision(
      RESOURCE_ID,
      REVISION.id,
      {
        title: "  Advanced API Testing  ",
      },
      CONTEXT,
      dependencies,
    );

    expect(result).toEqual(updatedRevision);

    expect(mocks.findResourceForUpdate).toHaveBeenCalledWith({
      where: {
        id: RESOURCE_ID,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    expect(mocks.findRevisionForUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: REVISION.id,
          resource_id: RESOURCE_ID,
        },
      }),
    );

    expect(mocks.updateRevisionRecords).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: REVISION.id,
          resource_id: RESOURCE_ID,
          status: "DRAFT",
          title: REVISION.title,
        }),
        data: {
          title: "Advanced API Testing",
        },
      }),
    );

    expect(mocks.createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor_user_id: USER_ID,
          action: "RESOURCE_REVISION_UPDATED",
          entity_type: "RESOURCE_REVISION",
          entity_id: REVISION.id,
          request_id: CONTEXT.requestId,
          before_data: expect.objectContaining({
            title: REVISION.title,
            status: "DRAFT",
          }),
          after_data: expect.objectContaining({
            title: "Advanced API Testing",
          }),
        }),
      }),
    );

    expect(mocks.runTransaction).toHaveBeenCalledOnce();
  });

  it("returns a changes-requested revision to draft after editing", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue({
      ...REVISION,
      status: "CHANGES_REQUESTED",
      submitted_at: CREATED_AT,
    });

    mocks.findUpdatedRevision.mockResolvedValue({
      ...REVISION,
      status: "DRAFT",
      submitted_at: null,
      title: "Revised API Testing",
    });

    await updateResourceRevision(
      RESOURCE_ID,
      REVISION.id,
      {
        title: "Revised API Testing",
      },
      CONTEXT,
      dependencies,
    );

    expect(mocks.updateRevisionRecords).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "CHANGES_REQUESTED",
        }),
        data: {
          title: "Revised API Testing",
          status: "DRAFT",
          submitted_at: null,
        },
      }),
    );

    expect(mocks.createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "RESOURCE_REVISION_UPDATED",
          entity_type: "RESOURCE_REVISION",
          entity_id: REVISION.id,
          after_data: expect.objectContaining({
            title: "Revised API Testing",
            status: "DRAFT",
          }),
        }),
      }),
    );
  });

  it("rejects an update with no supplied fields", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      updateResourceRevision(RESOURCE_ID, REVISION.id, {}, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(InvalidResourceInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects edits by a user who does not own the resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue({
      id: RESOURCE_ID,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
      archived_at: null,
    });

    await expect(
      updateResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        { title: "Unauthorised edit" },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceRevisionNotFoundError);

    expect(mocks.findRevisionForUpdate).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects edits to archived resources", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    await expect(
      updateResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        { title: "Archived resource edit" },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.findRevisionForUpdate).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("rejects an update when the revision does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue(null);

    await expect(
      updateResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        { title: "Updated title" },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceRevisionNotFoundError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it.each(["PENDING_REVIEW", "APPROVED", "PUBLISHED", "REJECTED", "SUPERSEDED", "ARCHIVED"])(
    "rejects editing a revision in %s status",
    async (status) => {
      const { dependencies, mocks } = createMockDependencies();

      mocks.findRevisionForUpdate.mockResolvedValue({
        ...REVISION,
        status,
      });

      await expect(
        updateResourceRevision(
          RESOURCE_ID,
          REVISION.id,
          { title: "Attempted protected edit" },
          CONTEXT,
          dependencies,
        ),
      ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

      expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
      expect(mocks.createAuditRecord).not.toHaveBeenCalled();
    },
  );

  it("rejects an update that selects an inactive category", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findActiveCategory.mockResolvedValue(null);

    await expect(
      updateResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        { categoryId: CATEGORY_ID },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceCategoryUnavailableError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects a stale revision update when the database snapshot has changed", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.updateRevisionRecords.mockResolvedValue({ count: 0 });

    await expect(
      updateResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        { title: "Concurrent update" },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.findUpdatedRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it.each([
    { name: "blank title", input: { title: "   " } },
    { name: "blank summary", input: { summary: "   " } },
    { name: "blank Markdown", input: { bodyMarkdown: "   " } },
    { name: "invalid external URL", input: { externalUrl: "javascript:alert(1)" } },
  ])("rejects an update with $name", async ({ input }) => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      updateResourceRevision(RESOURCE_ID, REVISION.id, input, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(InvalidResourceInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("allows an existing external URL to be cleared", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await updateResourceRevision(
      RESOURCE_ID,
      REVISION.id,
      { externalUrl: null },
      CONTEXT,
      dependencies,
    );

    expect(mocks.updateRevisionRecords).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          external_url: null,
        },
      }),
    );
  });

  it("propagates an audit-log failure during revision editing", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.createAuditRecord.mockRejectedValue(new Error("Revision audit insert failed"));

    await expect(
      updateResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        { title: "Updated resource title" },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toThrow("Revision audit insert failed");

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});

describe("Resource revision creation service", () => {
  it("creates a new draft by cloning the latest published revision", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const createdRevision = {
      ...REVISION,
      id: "de1c9c0a-3d24-4a77-a1b3-123456789abc",
      revision_number: 3,
      status: "DRAFT",
    };

    mocks.createRevisionRecord.mockResolvedValue(createdRevision);

    mocks.findRevisionForUpdate
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(PUBLISHED_REVISION);

    const result = await createResourceRevision(RESOURCE_ID, CONTEXT, dependencies);

    expect(result).toEqual(createdRevision);
    expect(result.revision_number).toBe(3);
    expect(result.status).toBe("DRAFT");

    expect(mocks.findResourceForUpdate).toHaveBeenCalledWith({
      where: {
        id: RESOURCE_ID,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    expect(mocks.findRevisionForUpdate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          resource_id: RESOURCE_ID,
          status: {
            in: ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "APPROVED"],
          },
        },
      }),
    );

    expect(mocks.findRevisionForUpdate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: {
          resource_id: RESOURCE_ID,
          status: "PUBLISHED",
        },
      }),
    );

    expect(mocks.aggregateRevisionNumbers).toHaveBeenCalledWith({
      where: {
        resource_id: RESOURCE_ID,
      },
      _max: {
        revision_number: true,
      },
    });

    expect(mocks.createRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          resource_id: RESOURCE_ID,
          revision_number: 3,
          category_id: PUBLISHED_REVISION.category_id,
          title: PUBLISHED_REVISION.title,
          summary: PUBLISHED_REVISION.summary,
          body_markdown: PUBLISHED_REVISION.body_markdown,
          external_url: PUBLISHED_REVISION.external_url,
          status: "DRAFT",
          created_by: USER_ID,
        },
      }),
    );

    expect(mocks.createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor_user_id: USER_ID,
          action: "RESOURCE_REVISION_CREATED",
          entity_type: "RESOURCE_REVISION",
          request_id: CONTEXT.requestId,
          after_data: expect.objectContaining({
            sourceRevisionId: PUBLISHED_REVISION.id,
            revisionNumber: 3,
            status: "DRAFT",
          }),
        }),
      }),
    );

    expect(mocks.runTransaction).toHaveBeenCalledOnce();
  });

  it.each(["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "APPROVED"])(
    "rejects creating a revision when a working %s revision exists",
    async (status) => {
      const { dependencies, mocks } = createMockDependencies();

      mocks.findRevisionForUpdate.mockResolvedValue({
        ...REVISION,
        status,
      });

      await expect(
        createResourceRevision(RESOURCE_ID, CONTEXT, dependencies),
      ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

      expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
      expect(mocks.aggregateRevisionNumbers).not.toHaveBeenCalled();
      expect(mocks.createAuditRecord).not.toHaveBeenCalled();
    },
  );

  it("rejects creating a revision for a nonexistent resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue(null);

    await expect(createResourceRevision(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceRevisionNotFoundError,
    );

    expect(mocks.findRevisionForUpdate).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects creating a revision for another user's resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
    });

    await expect(createResourceRevision(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceRevisionNotFoundError,
    );

    expect(mocks.findRevisionForUpdate).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects creating a revision for an archived resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    await expect(createResourceRevision(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceRevisionConflictError,
    );

    expect(mocks.findRevisionForUpdate).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects creating a revision when no published revision exists", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await expect(createResourceRevision(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceRevisionConflictError,
    );

    expect(mocks.aggregateRevisionNumbers).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("converts a concurrent revision creation uniqueness violation into a conflict", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(PUBLISHED_REVISION);

    mocks.createRevisionRecord.mockRejectedValue({
      code: "P2002",
    });

    await expect(createResourceRevision(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceRevisionConflictError,
    );

    expect(mocks.createRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates an audit-log P2002 error without converting it into a revision conflict", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(PUBLISHED_REVISION);

    mocks.createRevisionRecord.mockResolvedValue({
      ...REVISION,
      revision_number: 3,
      status: "DRAFT",
    });

    const auditError = {
      code: "P2002",
      message: "Audit log unique constraint violation",
    };

    mocks.createAuditRecord.mockRejectedValue(auditError);

    await expect(createResourceRevision(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBe(
      auditError,
    );

    expect(mocks.createRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });

  it("propagates an audit-log failure during new revision creation", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const createdRevision = {
      ...REVISION,
      revision_number: 3,
      status: "DRAFT",
    };

    mocks.findRevisionForUpdate
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(PUBLISHED_REVISION);

    mocks.createRevisionRecord.mockResolvedValue(createdRevision);

    mocks.createAuditRecord.mockRejectedValue(new Error("Revision creation audit failed"));

    await expect(createResourceRevision(RESOURCE_ID, CONTEXT, dependencies)).rejects.toThrow(
      "Revision creation audit failed",
    );

    expect(mocks.createRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});

describe("Resource revision submission service", () => {
  it("submits an unsubmitted draft revision and creates an audit record", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const submittedAt = new Date("2026-12-01T10:00:00.000Z");
    const submittedRevision = {
      ...REVISION,
      status: "PENDING_REVIEW",
      submitted_at: submittedAt,
    };

    mocks.findUpdatedRevision.mockResolvedValue(submittedRevision);

    const result = await submitResourceRevision(RESOURCE_ID, REVISION.id, CONTEXT, dependencies);

    expect(result).toEqual(submittedRevision);
    expect(mocks.runTransaction).toHaveBeenCalledOnce();

    expect(mocks.findResourceForUpdate).toHaveBeenCalledWith({
      where: {
        id: RESOURCE_ID,
      },
      select: {
        id: true,
        created_by: true,
        archived_at: true,
      },
    });

    expect(mocks.findRevisionForUpdate).toHaveBeenCalledWith({
      where: {
        id: REVISION.id,
        resource_id: RESOURCE_ID,
      },
      select: {
        id: true,
        resource_id: true,
        revision_number: true,
        category_id: true,
        title: true,
        summary: true,
        body_markdown: true,
        external_url: true,
        status: true,
        submitted_at: true,
      },
    });

    expect(mocks.updateRevisionRecords).toHaveBeenCalledWith({
      where: {
        id: REVISION.id,
        resource_id: RESOURCE_ID,
        revision_number: REVISION.revision_number,
        category_id: CATEGORY_ID,
        title: REVISION.title,
        summary: REVISION.summary,
        body_markdown: REVISION.body_markdown,
        external_url: null,
        status: "DRAFT",
        submitted_at: null,
      },
      data: {
        status: "PENDING_REVIEW",
        submitted_at: expect.any(Date),
      },
    });

    expect(mocks.findUpdatedRevision).toHaveBeenCalledWith({
      where: {
        id: REVISION.id,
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

    expect(mocks.createAuditRecord).toHaveBeenCalledWith({
      data: {
        actor_user_id: USER_ID,
        actor_role_snapshot: "CONTRIBUTOR",
        action: "RESOURCE_REVISION_SUBMITTED",
        entity_type: "RESOURCE_REVISION",
        entity_id: REVISION.id,
        request_id: CONTEXT.requestId,
        before_data: {
          revisionNumber: REVISION.revision_number,
          categoryId: CATEGORY_ID,
          title: REVISION.title,
          summary: REVISION.summary,
          bodyMarkdown: REVISION.body_markdown,
          externalUrl: null,
          status: "DRAFT",
          submittedAt: null,
        },
        after_data: {
          revisionNumber: REVISION.revision_number,
          categoryId: CATEGORY_ID,
          title: REVISION.title,
          summary: REVISION.summary,
          bodyMarkdown: REVISION.body_markdown,
          externalUrl: null,
          status: "PENDING_REVIEW",
          submittedAt: submittedAt.toISOString(),
        },
      },
    });
  });

  it("does not allow another contributor to submit the resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      created_by: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
    });

    await expect(
      submitResourceRevision(RESOURCE_ID, REVISION.id, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionNotFoundError);

    expect(mocks.findRevisionForUpdate).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects submission for an archived resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    await expect(
      submitResourceRevision(RESOURCE_ID, REVISION.id, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.findRevisionForUpdate).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("returns not found when the requested revision does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue(null);

    await expect(
      submitResourceRevision(RESOURCE_ID, REVISION.id, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionNotFoundError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it.each([
    "PENDING_REVIEW",
    "CHANGES_REQUESTED",
    "APPROVED",
    "PUBLISHED",
    "REJECTED",
    "SUPERSEDED",
    "ARCHIVED",
  ])("rejects submission when the revision is already in %s", async (status) => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue({
      ...REVISION,
      status,
    });

    await expect(
      submitResourceRevision(RESOURCE_ID, REVISION.id, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects a draft revision that already has a submission timestamp", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue({
      ...REVISION,
      submitted_at: CREATED_AT,
    });

    await expect(
      submitResourceRevision(RESOURCE_ID, REVISION.id, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects submission when the revision changes before the conditional update", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.updateRevisionRecords.mockResolvedValue({
      count: 0,
    });

    await expect(
      submitResourceRevision(RESOURCE_ID, REVISION.id, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.findUpdatedRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns not found when the submitted revision cannot be retrieved", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findUpdatedRevision.mockResolvedValue(null);

    await expect(
      submitResourceRevision(RESOURCE_ID, REVISION.id, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionNotFoundError);

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates an audit-log failure during submission", async () => {
    const { dependencies, mocks } = createMockDependencies();
    const auditError = new Error("Revision submission audit failed");

    mocks.findUpdatedRevision.mockResolvedValue({
      ...REVISION,
      status: "PENDING_REVIEW",
      submitted_at: CREATED_AT,
    });

    mocks.createAuditRecord.mockRejectedValue(auditError);

    await expect(
      submitResourceRevision(RESOURCE_ID, REVISION.id, CONTEXT, dependencies),
    ).rejects.toBe(auditError);

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});

describe("Resource revision review service", () => {
  const reviewerContext = {
    ...CONTEXT,
    userId: "de1c9c0a-3d24-4a77-a1b3-123456789abc",
    actorRoleSnapshot: "ADMINISTRATOR",
  };

  const pendingRevision = {
    ...REVISION,
    status: "PENDING_REVIEW",
    submitted_at: CREATED_AT,
    resource: {
      created_by: USER_ID,
      archived_at: null,
    },
  };

  it("approves a pending revision and records the decision and audit event", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const reviewedRevision = {
      ...REVISION,
      status: "APPROVED",
      submitted_at: CREATED_AT,
    };

    const reviewRecord = {
      id: "resource-review-001",
      resource_revision_id: REVISION.id,
      reviewer_id: reviewerContext.userId,
      decision: "APPROVE",
      feedback: "Approved.",
      created_at: CREATED_AT,
    };

    mocks.findRevisionForUpdate.mockResolvedValue(pendingRevision);
    mocks.findUpdatedRevision.mockResolvedValue(reviewedRevision);
    mocks.createResourceReviewRecord.mockResolvedValue(reviewRecord);

    const result = await reviewResourceRevision(
      RESOURCE_ID,
      REVISION.id,
      {
        decision: "APPROVE",
        feedback: "  Approved.  ",
      },
      reviewerContext,
      dependencies,
    );

    expect(result).toEqual({
      revision: reviewedRevision,
      review: reviewRecord,
    });

    expect(mocks.runTransaction).toHaveBeenCalledOnce();

    expect(mocks.updateRevisionRecords).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: REVISION.id,
          resource_id: RESOURCE_ID,
          status: "PENDING_REVIEW",
          submitted_at: CREATED_AT,
        }),
        data: {
          status: "APPROVED",
        },
      }),
    );

    expect(mocks.createResourceReviewRecord).toHaveBeenCalledWith({
      data: {
        resource_revision_id: REVISION.id,
        reviewer_id: reviewerContext.userId,
        decision: "APPROVE",
        feedback: "Approved.",
      },
    });

    expect(mocks.createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor_user_id: reviewerContext.userId,
          actor_role_snapshot: "ADMINISTRATOR",
          action: "RESOURCE_REVISION_REVIEWED",
          entity_type: "RESOURCE_REVISION",
          entity_id: REVISION.id,
          request_id: CONTEXT.requestId,
          after_data: expect.objectContaining({
            status: "APPROVED",
            decision: "APPROVE",
            feedback: "Approved.",
            reviewId: reviewRecord.id,
          }),
        }),
      }),
    );
  });

  it("requests changes and stores trimmed feedback", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const reviewedRevision = {
      ...REVISION,
      status: "CHANGES_REQUESTED",
      submitted_at: CREATED_AT,
    };

    mocks.findRevisionForUpdate.mockResolvedValue(pendingRevision);
    mocks.findUpdatedRevision.mockResolvedValue(reviewedRevision);

    const result = await reviewResourceRevision(
      RESOURCE_ID,
      REVISION.id,
      {
        decision: "REQUEST_CHANGES",
        feedback: "  Please clarify the authentication examples.  ",
      },
      reviewerContext,
      dependencies,
    );

    expect(result.revision.status).toBe("CHANGES_REQUESTED");

    expect(mocks.updateRevisionRecords).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          status: "CHANGES_REQUESTED",
        },
      }),
    );

    expect(mocks.createResourceReviewRecord).toHaveBeenCalledWith({
      data: {
        resource_revision_id: REVISION.id,
        reviewer_id: reviewerContext.userId,
        decision: "REQUEST_CHANGES",
        feedback: "Please clarify the authentication examples.",
      },
    });
  });

  it("rejects a change request without feedback", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      reviewResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        {
          decision: "REQUEST_CHANGES",
        },
        reviewerContext,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidResourceInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects a change request with whitespace-only feedback", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      reviewResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        {
          decision: "REQUEST_CHANGES",
          feedback: "   ",
        },
        reviewerContext,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidResourceInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("prevents a reviewer from reviewing their own submission", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue({
      ...pendingRevision,
      created_by: reviewerContext.userId,
    });

    await expect(
      reviewResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        {
          decision: "APPROVE",
        },
        reviewerContext,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createResourceReviewRecord).not.toHaveBeenCalled();
  });

  it("rejects review of an archived resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue({
      ...pendingRevision,
      resource: {
        created_by: USER_ID,
        archived_at: CREATED_AT,
      },
    });

    await expect(
      reviewResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        {
          decision: "APPROVE",
        },
        reviewerContext,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createResourceReviewRecord).not.toHaveBeenCalled();
  });

  it("rejects a revision that is not pending review", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue({
      ...pendingRevision,
      status: "DRAFT",
    });

    await expect(
      reviewResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        {
          decision: "APPROVE",
        },
        reviewerContext,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createResourceReviewRecord).not.toHaveBeenCalled();
  });

  it("rejects a stale review decision when the revision changes concurrently", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue(pendingRevision);
    mocks.updateRevisionRecords.mockResolvedValue({
      count: 0,
    });

    await expect(
      reviewResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        {
          decision: "APPROVE",
        },
        reviewerContext,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.createResourceReviewRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates a review persistence failure", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue(pendingRevision);
    mocks.createResourceReviewRecord.mockRejectedValue(new Error("Review persistence failed"));

    await expect(
      reviewResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        {
          decision: "APPROVE",
        },
        reviewerContext,
        dependencies,
      ),
    ).rejects.toThrow("Review persistence failed");

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.createResourceReviewRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates an audit failure during review", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue(pendingRevision);
    mocks.findUpdatedRevision.mockResolvedValue({
      ...REVISION,
      status: "APPROVED",
      submitted_at: CREATED_AT,
    });

    mocks.createResourceReviewRecord.mockResolvedValue({
      id: "resource-review-001",
    });

    mocks.createAuditRecord.mockRejectedValue(new Error("Review audit failed"));

    await expect(
      reviewResourceRevision(
        RESOURCE_ID,
        REVISION.id,
        {
          decision: "APPROVE",
        },
        reviewerContext,
        dependencies,
      ),
    ).rejects.toThrow("Review audit failed");

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.createResourceReviewRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});

describe("Resource revision publication service", () => {
  const publisherContext = {
    ...CONTEXT,
    userId: "de1c9c0a-3d24-4a77-a1b3-123456789abc",
    actorRoleSnapshot: "ADMINISTRATOR",
  };

  const approvedRevision = {
    ...REVISION,
    status: "APPROVED",
    submitted_at: CREATED_AT,
    published_at: null,
  };

  it("publishes an approved revision when no previous publication exists", async () => {
    const { dependencies, mocks } = createMockDependencies();
    const publishedAt = new Date("2026-12-04T10:00:00.000Z");

    const publishedRevision = {
      ...approvedRevision,
      status: "PUBLISHED",
      published_at: publishedAt,
    };

    mocks.findRevisionForUpdate.mockResolvedValueOnce(approvedRevision).mockResolvedValueOnce(null);

    mocks.findUpdatedRevision.mockResolvedValue(publishedRevision);

    const result = await publishResourceRevision(
      RESOURCE_ID,
      REVISION.id,
      publisherContext,
      dependencies,
    );

    expect(result.revision).toEqual(publishedRevision);
    expect(result.revision.status).toBe("PUBLISHED");
    expect(result.revision.published_at).toBe(publishedAt);
    expect(result.supersededRevision).toBeNull();

    expect(mocks.findResourceForUpdate).toHaveBeenCalledOnce();
    expect(mocks.findRevisionForUpdate).toHaveBeenCalledTimes(2);

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.updateRevisionRecords).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: REVISION.id,
        resource_id: RESOURCE_ID,
        status: "APPROVED",
        published_at: null,
      }),
      data: {
        status: "PUBLISHED",
        published_at: expect.any(Date),
      },
    });

    expect(mocks.createAuditRecord).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actor_user_id: publisherContext.userId,
        actor_role_snapshot: "ADMINISTRATOR",
        action: "RESOURCE_REVISION_PUBLISHED",
        entity_type: "RESOURCE_REVISION",
        entity_id: REVISION.id,
        request_id: CONTEXT.requestId,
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

    const publishedAt = new Date("2026-12-04T11:00:00.000Z");

    const newlyPublishedRevision = {
      ...approvedRevision,
      status: "PUBLISHED",
      published_at: publishedAt,
    };

    mocks.findRevisionForUpdate.mockResolvedValueOnce(approvedRevision).mockResolvedValueOnce({
      id: PUBLISHED_REVISION.id,
      revision_number: PUBLISHED_REVISION.revision_number,
      published_at: PUBLISHED_REVISION.published_at,
    });

    mocks.findUpdatedRevision.mockResolvedValue(newlyPublishedRevision);

    const result = await publishResourceRevision(
      RESOURCE_ID,
      REVISION.id,
      publisherContext,
      dependencies,
    );

    expect(result.revision).toEqual(newlyPublishedRevision);

    expect(result.supersededRevision).toEqual({
      id: PUBLISHED_REVISION.id,
      revision_number: PUBLISHED_REVISION.revision_number,
      published_at: PUBLISHED_REVISION.published_at,
      status: "SUPERSEDED",
    });

    expect(mocks.updateRevisionRecords).toHaveBeenCalledTimes(2);

    expect(mocks.updateRevisionRecords).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({
          id: PUBLISHED_REVISION.id,
          status: "PUBLISHED",
          published_at: CREATED_AT,
        }),
        data: {
          status: "SUPERSEDED",
        },
      }),
    );

    expect(mocks.updateRevisionRecords).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          id: REVISION.id,
          status: "APPROVED",
          published_at: null,
        }),
        data: {
          status: "PUBLISHED",
          published_at: expect.any(Date),
        },
      }),
    );

    expect(mocks.createAuditRecord).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "RESOURCE_REVISION_PUBLISHED",
        entity_id: REVISION.id,
        after_data: expect.objectContaining({
          status: "PUBLISHED",
          supersededRevisionId: PUBLISHED_REVISION.id,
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

    mocks.findRevisionForUpdate.mockResolvedValue({
      ...approvedRevision,
      status,
    });

    await expect(
      publishResourceRevision(RESOURCE_ID, REVISION.id, publisherContext, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects an approved revision that already has a publication timestamp", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue({
      ...approvedRevision,
      published_at: CREATED_AT,
    });

    await expect(
      publishResourceRevision(RESOURCE_ID, REVISION.id, publisherContext, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects publication for an archived resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    await expect(
      publishResourceRevision(RESOURCE_ID, REVISION.id, publisherContext, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.findRevisionForUpdate).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("returns not found when the resource does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue(null);

    await expect(
      publishResourceRevision(RESOURCE_ID, REVISION.id, publisherContext, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionNotFoundError);

    expect(mocks.findRevisionForUpdate).not.toHaveBeenCalled();
  });

  it("returns not found when the revision does not belong to the resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue(null);

    await expect(
      publishResourceRevision(RESOURCE_ID, REVISION.id, publisherContext, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionNotFoundError);

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects publication when the conditional update detects a stale revision", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValueOnce(approvedRevision).mockResolvedValueOnce(null);

    mocks.updateRevisionRecords.mockResolvedValue({
      count: 0,
    });

    await expect(
      publishResourceRevision(RESOURCE_ID, REVISION.id, publisherContext, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.findUpdatedRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("does not publish the replacement when superseding the previous publication fails", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate
      .mockResolvedValueOnce(approvedRevision)
      .mockResolvedValueOnce(PUBLISHED_REVISION);

    mocks.updateRevisionRecords.mockResolvedValue({
      count: 0,
    });

    await expect(
      publishResourceRevision(RESOURCE_ID, REVISION.id, publisherContext, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionConflictError);

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.findUpdatedRevision).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns not found when the published revision cannot be retrieved", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValueOnce(approvedRevision).mockResolvedValueOnce(null);

    mocks.findUpdatedRevision.mockResolvedValue(null);

    await expect(
      publishResourceRevision(RESOURCE_ID, REVISION.id, publisherContext, dependencies),
    ).rejects.toBeInstanceOf(ResourceRevisionNotFoundError);

    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates an audit-log failure during publication", async () => {
    const { dependencies, mocks } = createMockDependencies();
    const auditError = new Error("Resource publication audit failed");

    mocks.findRevisionForUpdate
      .mockResolvedValueOnce(approvedRevision)
      .mockResolvedValueOnce(PUBLISHED_REVISION);

    mocks.findUpdatedRevision.mockResolvedValue({
      ...approvedRevision,
      status: "PUBLISHED",
      published_at: CREATED_AT,
    });

    mocks.createAuditRecord.mockRejectedValue(auditError);

    await expect(
      publishResourceRevision(RESOURCE_ID, REVISION.id, publisherContext, dependencies),
    ).rejects.toBe(auditError);

    expect(mocks.updateRevisionRecords).toHaveBeenCalledTimes(2);
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});

describe("Resource archiving service", () => {
  it("archives revisions and records their exact previous statuses", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const revisionStates = [
      {
        id: PUBLISHED_REVISION.id,
        status: "PUBLISHED",
      },
      {
        id: DRAFT_REVISION.id,
        status: "DRAFT",
      },
      {
        id: "ae1c9c0a-3d24-4a77-a1b3-123456789abc",
        status: "REJECTED",
      },
    ];

    mocks.findRevisionStatuses.mockResolvedValue(revisionStates);

    const result = await archiveResource(RESOURCE_ID, CONTEXT, dependencies);

    expect(result.resource.id).toBe(RESOURCE_ID);
    expect(result.resource.archived_at).toBeInstanceOf(Date);
    expect(result.archivedRevisionCount).toBe(3);

    expect(mocks.findResourceForUpdate).toHaveBeenCalledOnce();

    expect(mocks.findRevisionStatuses).toHaveBeenCalledWith({
      where: {
        resource_id: RESOURCE_ID,
        status: {
          not: "ARCHIVED",
        },
      },
      orderBy: {
        revision_number: "asc",
      },
      select: {
        id: true,
        status: true,
      },
    });

    expect(mocks.updateResourceRecords).toHaveBeenCalledWith({
      where: {
        id: RESOURCE_ID,
        archived_at: null,
      },
      data: {
        archived_at: expect.any(Date),
      },
    });

    expect(mocks.updateRevisionRecords).toHaveBeenCalledTimes(3);

    for (const revision of revisionStates) {
      expect(mocks.updateRevisionRecords).toHaveBeenCalledWith({
        where: {
          id: revision.id,
          resource_id: RESOURCE_ID,
          status: revision.status,
        },
        data: {
          status: "ARCHIVED",
        },
      });
    }

    expect(mocks.createAuditRecord).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actor_user_id: CONTEXT.userId,
        actor_role_snapshot: CONTEXT.actorRoleSnapshot,
        action: "RESOURCE_ARCHIVED",
        entity_type: "RESOURCE",
        entity_id: RESOURCE_ID,
        request_id: CONTEXT.requestId,
        before_data: {
          archivedAt: null,
          revisionStates: [
            {
              revisionId: PUBLISHED_REVISION.id,
              status: "PUBLISHED",
            },
            {
              revisionId: DRAFT_REVISION.id,
              status: "DRAFT",
            },
            {
              revisionId: "ae1c9c0a-3d24-4a77-a1b3-123456789abc",
              status: "REJECTED",
            },
          ],
        },
        after_data: {
          archivedAt: expect.any(String),
          archivedRevisionCount: 3,
        },
      }),
    });

    expect(mocks.runTransaction).toHaveBeenCalledOnce();
  });

  it("returns not found when the resource does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue(null);

    await expect(archiveResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceNotFoundError,
    );

    expect(mocks.findRevisionStatuses).not.toHaveBeenCalled();
    expect(mocks.updateResourceRecords).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects an already archived resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    await expect(archiveResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.findRevisionStatuses).not.toHaveBeenCalled();
    expect(mocks.updateResourceRecords).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects archiving when the conditional resource update detects a concurrent change", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.updateResourceRecords.mockResolvedValue({
      count: 0,
    });

    await expect(archiveResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.updateResourceRecords).toHaveBeenCalledOnce();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects archiving when a revision changes after its status snapshot is read", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionStatuses.mockResolvedValue([
      {
        id: PUBLISHED_REVISION.id,
        status: "PUBLISHED",
      },
    ]);

    mocks.updateRevisionRecords.mockResolvedValue({
      count: 0,
    });

    await expect(archiveResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.updateResourceRecords).toHaveBeenCalledOnce();
    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("allows a resource with no active revisions to be archived", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionStatuses.mockResolvedValue([]);

    const result = await archiveResource(RESOURCE_ID, CONTEXT, dependencies);

    expect(result.resource.archived_at).toBeInstanceOf(Date);
    expect(result.archivedRevisionCount).toBe(0);
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });

  it("propagates an audit-log failure during archiving", async () => {
    const { dependencies, mocks } = createMockDependencies();
    const auditError = new Error("Resource archive audit failed");

    mocks.findRevisionStatuses.mockResolvedValue([
      {
        id: PUBLISHED_REVISION.id,
        status: "PUBLISHED",
      },
    ]);

    mocks.createAuditRecord.mockRejectedValue(auditError);

    await expect(archiveResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBe(auditError);

    expect(mocks.updateResourceRecords).toHaveBeenCalledOnce();
    expect(mocks.updateRevisionRecords).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});

describe("Resource restoration service", () => {
  const revisionStates = [
    {
      revisionId: PUBLISHED_REVISION.id,
      status: "PUBLISHED",
    },
    {
      revisionId: DRAFT_REVISION.id,
      status: "DRAFT",
    },
  ];

  function prepareRestoration(mocks: ReturnType<typeof createMockDependencies>["mocks"]) {
    mocks.findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    mocks.findArchiveAuditRecord.mockResolvedValue({
      before_data: {
        archivedAt: null,
        revisionStates,
      },
      after_data: {
        archivedAt: CREATED_AT.toISOString(),
        archivedRevisionCount: 2,
      },
    });

    mocks.findRevisionStatuses.mockResolvedValue([
      {
        id: PUBLISHED_REVISION.id,
        status: "ARCHIVED",
      },
      {
        id: DRAFT_REVISION.id,
        status: "ARCHIVED",
      },
      {
        id: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
        status: "ARCHIVED",
      },
    ]);
  }

  it("restores the recorded revision statuses and writes an audit event", async () => {
    const { dependencies, mocks } = createMockDependencies();

    prepareRestoration(mocks);

    const result = await restoreResource(RESOURCE_ID, CONTEXT, dependencies);

    expect(result.resource.id).toBe(RESOURCE_ID);
    expect(result.resource.restored_at).toBeInstanceOf(Date);
    expect(result.restoredRevisionCount).toBe(2);

    expect(mocks.findArchiveAuditRecord).toHaveBeenCalledWith({
      where: {
        entity_type: "RESOURCE",
        entity_id: RESOURCE_ID,
        action: "RESOURCE_ARCHIVED",
      },
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
      select: {
        before_data: true,
        after_data: true,
      },
    });

    expect(mocks.updateResourceRecords).toHaveBeenCalledWith({
      where: {
        id: RESOURCE_ID,
        archived_at: CREATED_AT,
      },
      data: {
        archived_at: null,
      },
    });

    expect(mocks.updateRevisionRecords).toHaveBeenCalledTimes(2);

    expect(mocks.updateRevisionRecords).toHaveBeenCalledWith({
      where: {
        id: PUBLISHED_REVISION.id,
        resource_id: RESOURCE_ID,
        status: "ARCHIVED",
      },
      data: {
        status: "PUBLISHED",
      },
    });

    expect(mocks.updateRevisionRecords).toHaveBeenCalledWith({
      where: {
        id: DRAFT_REVISION.id,
        resource_id: RESOURCE_ID,
        status: "ARCHIVED",
      },
      data: {
        status: "DRAFT",
      },
    });

    expect(mocks.createAuditRecord).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actor_user_id: CONTEXT.userId,
        actor_role_snapshot: CONTEXT.actorRoleSnapshot,
        action: "RESOURCE_RESTORED",
        entity_type: "RESOURCE",
        entity_id: RESOURCE_ID,
        request_id: CONTEXT.requestId,
        before_data: {
          archivedAt: CREATED_AT.toISOString(),
          revisionStates,
        },
        after_data: {
          archivedAt: null,
          restoredAt: expect.any(String),
          restoredRevisionCount: 2,
        },
      }),
    });

    // The revision that was already archived before the archive cycle
    // must not be restored.
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "be1c9c0a-3d24-4a77-a1b3-123456789abc",
        }),
      }),
    );

    expect(mocks.runTransaction).toHaveBeenCalledOnce();
  });

  it("returns not found when the resource does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue(null);

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceNotFoundError,
    );

    expect(mocks.findArchiveAuditRecord).not.toHaveBeenCalled();
    expect(mocks.updateResourceRecords).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("rejects restoration of a resource that is not archived", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.findArchiveAuditRecord).not.toHaveBeenCalled();
    expect(mocks.updateResourceRecords).not.toHaveBeenCalled();
  });

  it("rejects restoration when no archive event exists", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findResourceForUpdate.mockResolvedValue({
      ...RESOURCE,
      archived_at: CREATED_AT,
    });

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.updateResourceRecords).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("rejects an archive event whose timestamp does not match the resource", async () => {
    const { dependencies, mocks } = createMockDependencies();

    prepareRestoration(mocks);

    mocks.findArchiveAuditRecord.mockResolvedValue({
      before_data: {
        archivedAt: null,
        revisionStates,
      },
      after_data: {
        archivedAt: "2026-11-26T10:00:00.000Z",
        archivedRevisionCount: 2,
      },
    });

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.updateResourceRecords).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("rejects a malformed or incomplete revision snapshot", async () => {
    const { dependencies, mocks } = createMockDependencies();

    prepareRestoration(mocks);

    mocks.findArchiveAuditRecord.mockResolvedValue({
      before_data: {
        archivedAt: null,
        revisionStates: [
          {
            revisionId: PUBLISHED_REVISION.id,
            status: "ARCHIVED",
          },
        ],
      },
      after_data: {
        archivedAt: CREATED_AT.toISOString(),
        archivedRevisionCount: 1,
      },
    });

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.updateResourceRecords).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("rejects restoration if a snapshotted revision is no longer archived", async () => {
    const { dependencies, mocks } = createMockDependencies();

    prepareRestoration(mocks);

    mocks.findRevisionStatuses.mockResolvedValue([
      {
        id: PUBLISHED_REVISION.id,
        status: "ARCHIVED",
      },
      {
        id: DRAFT_REVISION.id,
        status: "DRAFT",
      },
    ]);

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.updateResourceRecords).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("rejects restoration if an unexpected active revision exists", async () => {
    const { dependencies, mocks } = createMockDependencies();

    prepareRestoration(mocks);

    mocks.findRevisionStatuses.mockResolvedValue([
      {
        id: PUBLISHED_REVISION.id,
        status: "ARCHIVED",
      },
      {
        id: DRAFT_REVISION.id,
        status: "ARCHIVED",
      },
      {
        id: "ce1c9c0a-3d24-4a77-a1b3-123456789abc",
        status: "DRAFT",
      },
    ]);

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.updateResourceRecords).not.toHaveBeenCalled();
    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
  });

  it("rejects restoration when the resource compare-and-swap fails", async () => {
    const { dependencies, mocks } = createMockDependencies();

    prepareRestoration(mocks);

    mocks.updateResourceRecords.mockResolvedValue({
      count: 0,
    });

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.updateRevisionRecords).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects restoration when a revision compare-and-swap fails", async () => {
    const { dependencies, mocks } = createMockDependencies();

    prepareRestoration(mocks);

    mocks.updateRevisionRecords.mockResolvedValue({
      count: 0,
    });

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ResourceConflictError,
    );

    expect(mocks.updateResourceRecords).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates an audit-log failure during restoration", async () => {
    const { dependencies, mocks } = createMockDependencies();

    prepareRestoration(mocks);

    const auditError = new Error("Resource restoration audit failed");
    mocks.createAuditRecord.mockRejectedValue(auditError);

    await expect(restoreResource(RESOURCE_ID, CONTEXT, dependencies)).rejects.toBe(auditError);

    expect(mocks.updateResourceRecords).toHaveBeenCalledOnce();
    expect(mocks.updateRevisionRecords).toHaveBeenCalledTimes(2);
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});
