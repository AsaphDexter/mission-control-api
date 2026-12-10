import { describe, expect, it, vi } from "vitest";

import {
  ChallengeCategoryUnavailableError,
  ChallengeNotFoundError,
  ChallengeRevisionConflictError,
  ChallengeRevisionNotFoundError,
} from "../src/modules/challenges/challenge.errors.js";

import {
  getChallengeById,
  updateChallengeRevision,
  type ChallengeServiceDependencies,
  type ChallengeReadContext,
  type CreateChallengeContext,
} from "../src/modules/challenges/challenge.service.js";

const USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const OTHER_USER_ID = "9e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "6e1c9c0a-3d24-4a77-a1b3-123456789abc";
const PUBLISHED_REVISION_ID = "7e1c9c0a-3d24-4a77-a1b3-123456789abc";

const CREATED_AT = new Date("2026-12-01T10:00:00.000Z");

const CATEGORY = {
  id: CATEGORY_ID,
  name: "API Testing",
  slug: "api-testing",
};

const CHALLENGE = {
  id: CHALLENGE_ID,
  created_by: USER_ID,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  archived_at: null,
};

const DRAFT_REVISION = {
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
  created_by: USER_ID,
  submitted_at: null,
  published_at: null,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  category: CATEGORY,
};

const PUBLISHED_REVISION = {
  ...DRAFT_REVISION,
  id: PUBLISHED_REVISION_ID,
  revision_number: 2,
  status: "PUBLISHED",
  published_at: CREATED_AT,
};

const CHALLENGE_WITH_REVISIONS = {
  ...CHALLENGE,
  revisions: [DRAFT_REVISION, PUBLISHED_REVISION],
};

const UPDATED_REVISION = {
  ...DRAFT_REVISION,
  title: "Improved API testing challenge",
};

const UPDATE_CONTEXT = {
  userId: USER_ID,
  actorRoleSnapshot: "CONTRIBUTOR",
  requestId: "request-challenge-revision-001",
} satisfies CreateChallengeContext;

function createMockDependencies() {
  const findChallengeForRead = vi.fn().mockResolvedValue(CHALLENGE_WITH_REVISIONS);
  const findChallengeForUpdate = vi.fn().mockResolvedValue(CHALLENGE);
  const findRevisionForUpdate = vi.fn().mockResolvedValue(DRAFT_REVISION);
  const findUpdatedRevision = vi.fn().mockResolvedValue(UPDATED_REVISION);
  const findActiveCategory = vi.fn().mockResolvedValue(CATEGORY);
  const updateRevisionRecord = vi.fn().mockResolvedValue({ count: 1 });
  const createAuditRecord = vi.fn().mockResolvedValue({ id: "audit-revision-001" });

  const transactionClient = {
    challenge: {
      findUnique: findChallengeForUpdate,
    },
    challengeCategory: {
      findFirst: findActiveCategory,
    },
    challengeRevision: {
      findFirst: findRevisionForUpdate,
      updateMany: updateRevisionRecord,
      findUnique: findUpdatedRevision,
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
      challenge: {
        findUnique: findChallengeForRead,
      },
      $transaction: runTransaction,
    },
  } as unknown as ChallengeServiceDependencies;

  return {
    dependencies,
    mocks: {
      findChallengeForRead,
      findChallengeForUpdate,
      findRevisionForUpdate,
      findUpdatedRevision,
      findActiveCategory,
      updateRevisionRecord,
      createAuditRecord,
      runTransaction,
    },
  };
}

describe("Challenge retrieval service", () => {
  it("returns only published revisions to a reader without own or all access", async () => {
    const { dependencies } = createMockDependencies();

    const context: ChallengeReadContext = {
      userId: OTHER_USER_ID,
      canReadOwn: false,
      canReadAll: false,
    };

    const result = await getChallengeById(CHALLENGE_ID, context, dependencies);

    expect(result.revisions).toEqual([PUBLISHED_REVISION]);
  });

  it("returns all revisions to the challenge owner with own-read permission", async () => {
    const { dependencies } = createMockDependencies();

    const context: ChallengeReadContext = {
      userId: USER_ID,
      canReadOwn: true,
      canReadAll: false,
    };

    const result = await getChallengeById(CHALLENGE_ID, context, dependencies);

    expect(result.revisions).toEqual([DRAFT_REVISION, PUBLISHED_REVISION]);
  });

  it("returns all revisions to a user with read-all permission", async () => {
    const { dependencies } = createMockDependencies();

    const context: ChallengeReadContext = {
      userId: OTHER_USER_ID,
      canReadOwn: false,
      canReadAll: true,
    };

    const result = await getChallengeById(CHALLENGE_ID, context, dependencies);

    expect(result.revisions).toEqual([DRAFT_REVISION, PUBLISHED_REVISION]);
  });

  it("returns not found when the challenge does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();
    mocks.findChallengeForRead.mockResolvedValue(null);

    await expect(
      getChallengeById(
        CHALLENGE_ID,
        { userId: USER_ID, canReadOwn: true, canReadAll: false },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeNotFoundError);
  });

  it("does not expose an archived challenge to an unauthorised reader", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeForRead.mockResolvedValue({
      ...CHALLENGE_WITH_REVISIONS,
      archived_at: CREATED_AT,
    });

    await expect(
      getChallengeById(
        CHALLENGE_ID,
        { userId: OTHER_USER_ID, canReadOwn: true, canReadAll: false },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeNotFoundError);
  });
});

describe("Challenge revision update service", () => {
  it("updates an owned draft revision and records an audit event", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await updateChallengeRevision(
      CHALLENGE_ID,
      REVISION_ID,
      { title: "  Improved API testing challenge  " },
      UPDATE_CONTEXT,
      dependencies,
    );

    expect(mocks.findChallengeForUpdate).toHaveBeenCalledOnce();
    expect(mocks.findRevisionForUpdate).toHaveBeenCalledOnce();

    expect(mocks.updateRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: "Improved API testing challenge",
        }),
      }),
    );

    expect(mocks.findUpdatedRevision).toHaveBeenCalledOnce();

    expect(mocks.createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor_user_id: USER_ID,
          actor_role_snapshot: "CONTRIBUTOR",
          action: "CHALLENGE_REVISION_UPDATED",
          entity_type: "CHALLENGE_REVISION",
          entity_id: REVISION_ID,
          request_id: UPDATE_CONTEXT.requestId,
        }),
      }),
    );
  });

  it("resets a changes-requested revision to draft when it is edited", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue({
      ...DRAFT_REVISION,
      status: "CHANGES_REQUESTED",
      submitted_at: CREATED_AT,
    });

    await updateChallengeRevision(
      CHALLENGE_ID,
      REVISION_ID,
      { title: "Revised after review" },
      UPDATE_CONTEXT,
      dependencies,
    );

    expect(mocks.updateRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: "Revised after review",
          status: "DRAFT",
          submitted_at: null,
        }),
      }),
    );
  });

  it("does not allow a non-owner to edit the challenge revision", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeForUpdate.mockResolvedValue({
      ...CHALLENGE,
      created_by: OTHER_USER_ID,
    });

    await expect(
      updateChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        { title: "Unauthorised change" },
        UPDATE_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects edits to an archived challenge", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallengeForUpdate.mockResolvedValue({
      ...CHALLENGE,
      archived_at: CREATED_AT,
    });

    await expect(
      updateChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        { title: "Attempted change" },
        UPDATE_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);
  });

  it("rejects edits to a published revision", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevisionForUpdate.mockResolvedValue(PUBLISHED_REVISION);

    await expect(
      updateChallengeRevision(
        CHALLENGE_ID,
        PUBLISHED_REVISION_ID,
        { title: "Attempted change" },
        UPDATE_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects a category that does not exist or is inactive", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findActiveCategory.mockResolvedValue(null);

    await expect(
      updateChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        { categoryId: OTHER_USER_ID },
        UPDATE_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeCategoryUnavailableError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects a passing score greater than the maximum score", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      updateChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        { maximumScore: 50, passingScore: 60 },
        UPDATE_CONTEXT,
        dependencies,
      ),
    ).rejects.toThrow();

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects an update when the revision has changed concurrently", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.updateRevisionRecord.mockResolvedValue({ count: 0 });

    await expect(
      updateChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        { title: "Concurrent update" },
        UPDATE_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });
});
