import { describe, expect, it, vi } from "vitest";

import {
  ChallengeRevisionConflictError,
  ChallengeRevisionNotFoundError,
} from "../src/modules/challenges/challenge.errors.js";

import {
  createChallengeRevision,
  type ChallengeServiceDependencies,
  type CreateChallengeContext,
} from "../src/modules/challenges/challenge.service.js";

const USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const OTHER_USER_ID = "9e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const PUBLISHED_REVISION_ID = "7e1c9c0a-3d24-4a77-a1b3-123456789abc";
const NEW_REVISION_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abd";

const CREATED_AT = new Date("2026-12-01T10:00:00.000Z");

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

const PUBLISHED_REVISION = {
  id: PUBLISHED_REVISION_ID,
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
  status: "PUBLISHED",
  created_by: USER_ID,
  submitted_at: CREATED_AT,
  published_at: CREATED_AT,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  category: CATEGORY,
  evaluation_config: EVALUATION_CONFIG,
};

const NEW_REVISION = {
  ...PUBLISHED_REVISION,
  id: NEW_REVISION_ID,
  revision_number: 3,
  status: "DRAFT",
  submitted_at: null,
  published_at: null,
  evaluation_config: EVALUATION_CONFIG,
};

const CREATE_CONTEXT = {
  userId: USER_ID,
  actorRoleSnapshot: "CONTRIBUTOR",
  requestId: "request-challenge-revision-create-001",
} satisfies CreateChallengeContext;

function createMockDependencies() {
  const findChallenge = vi.fn().mockResolvedValue(CHALLENGE);

  // The first findFirst call checks for a working revision.
  // The second retrieves the latest published revision.
  const findRevision = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(PUBLISHED_REVISION);

  const aggregateRevisions = vi.fn().mockResolvedValue({
    _max: {
      revision_number: 2,
    },
  });

  const createRevisionRecord = vi.fn().mockResolvedValue(NEW_REVISION);
  const createAuditRecord = vi.fn().mockResolvedValue({ id: "audit-revision-001" });

  const transactionClient = {
    challenge: {
      findUnique: findChallenge,
    },
    challengeRevision: {
      findFirst: findRevision,
      aggregate: aggregateRevisions,
      create: createRevisionRecord,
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
      aggregateRevisions,
      createRevisionRecord,
      createAuditRecord,
      runTransaction,
    },
  };
}

describe("Challenge revision creation service", () => {
  it("creates a new draft by cloning the latest published revision and its evaluation configuration", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const result = await createChallengeRevision(CHALLENGE_ID, CREATE_CONTEXT, dependencies);

    expect(result).toEqual(NEW_REVISION);

    expect(mocks.findChallenge).toHaveBeenCalledOnce();
    expect(mocks.findRevision).toHaveBeenCalledTimes(2);
    expect(mocks.aggregateRevisions).toHaveBeenCalledOnce();

    expect(mocks.createRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          challenge_id: CHALLENGE_ID,
          revision_number: 3,
          category_id: CATEGORY_ID,
          title: PUBLISHED_REVISION.title,
          description: PUBLISHED_REVISION.description,
          instructions: PUBLISHED_REVISION.instructions,
          challenge_type: PUBLISHED_REVISION.challenge_type,
          difficulty: PUBLISHED_REVISION.difficulty,
          maximum_score: PUBLISHED_REVISION.maximum_score,
          passing_score: PUBLISHED_REVISION.passing_score,
          maximum_attempts: PUBLISHED_REVISION.maximum_attempts,
          learning_objectives: PUBLISHED_REVISION.learning_objectives,
          status: "DRAFT",
          created_by: USER_ID,
          evaluation_config: {
            create: {
              evaluation_method: EVALUATION_CONFIG.evaluation_method,
              configuration: EVALUATION_CONFIG.configuration,
              schema_version: EVALUATION_CONFIG.schema_version,
            },
          },
        }),
      }),
    );

    expect(mocks.createAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor_user_id: USER_ID,
          actor_role_snapshot: "CONTRIBUTOR",
          action: "CHALLENGE_REVISION_CREATED",
          entity_type: "CHALLENGE_REVISION",
          entity_id: NEW_REVISION_ID,
          request_id: CREATE_CONTEXT.requestId,
          after_data: expect.objectContaining({
            challengeId: CHALLENGE_ID,
            sourceRevisionId: PUBLISHED_REVISION_ID,
            revisionId: NEW_REVISION_ID,
            revisionNumber: 3,
            categoryId: CATEGORY_ID,
            title: PUBLISHED_REVISION.title,
            status: "DRAFT",
          }),
        }),
      }),
    );

    expect(mocks.runTransaction).toHaveBeenCalledOnce();
  });

  it("returns not found when the challenge does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();
    mocks.findChallenge.mockResolvedValue(null);

    await expect(
      createChallengeRevision(CHALLENGE_ID, CREATE_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.findRevision).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns not found when the user does not own the challenge", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallenge.mockResolvedValue({
      ...CHALLENGE,
      created_by: OTHER_USER_ID,
    });

    await expect(
      createChallengeRevision(CHALLENGE_ID, CREATE_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.findRevision).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects revision creation for an archived challenge", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findChallenge.mockResolvedValue({
      ...CHALLENGE,
      archived_at: CREATED_AT,
    });

    await expect(
      createChallengeRevision(CHALLENGE_ID, CREATE_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.findRevision).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
  });

  it.each(["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "APPROVED"] as const)(
    "rejects creation when a working revision already has status %s",
    async (status) => {
      const { dependencies, mocks } = createMockDependencies();

      mocks.findRevision.mockReset().mockResolvedValueOnce({
        id: PUBLISHED_REVISION_ID,
        status,
      });

      await expect(
        createChallengeRevision(CHALLENGE_ID, CREATE_CONTEXT, dependencies),
      ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

      expect(mocks.findRevision).toHaveBeenCalledOnce();
      expect(mocks.aggregateRevisions).not.toHaveBeenCalled();
      expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
    },
  );

  it("rejects creation when the challenge has no published revision", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision.mockReset().mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await expect(
      createChallengeRevision(CHALLENGE_ID, CREATE_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.aggregateRevisions).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
  });

  it("rejects cloning when the latest published revision has no evaluation configuration", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision
      .mockReset()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...PUBLISHED_REVISION,
        evaluation_config: null,
      });

    await expect(
      createChallengeRevision(CHALLENGE_ID, CREATE_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.aggregateRevisions).not.toHaveBeenCalled();
    expect(mocks.createRevisionRecord).not.toHaveBeenCalled();
  });

  it("converts a unique-constraint violation during revision creation into a conflict", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.createRevisionRecord.mockRejectedValue({
      code: "P2002",
    });

    await expect(
      createChallengeRevision(CHALLENGE_ID, CREATE_CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("does not convert an audit-log unique-constraint violation into a revision conflict", async () => {
    const { dependencies, mocks } = createMockDependencies();
    const auditError = {
      code: "P2002",
      source: "audit-log",
    };

    mocks.createAuditRecord.mockRejectedValue(auditError);

    await expect(createChallengeRevision(CHALLENGE_ID, CREATE_CONTEXT, dependencies)).rejects.toBe(
      auditError,
    );

    expect(mocks.createRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});
