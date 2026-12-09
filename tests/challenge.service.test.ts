import { describe, expect, it, vi } from "vitest";

import {
  ChallengeCategoryUnavailableError,
  InvalidChallengeInputError,
} from "../src/modules/challenges/challenge.errors.js";

import {
  createChallenge,
  type ChallengeServiceDependencies,
  type CreateChallengeInput,
} from "../src/modules/challenges/challenge.service.js";

const USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "6e1c9c0a-3d24-4a77-a1b3-123456789abc";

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
  created_by: USER_ID,
  submitted_at: null,
  published_at: null,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  category: CATEGORY,
};

const INPUT = {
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
} satisfies CreateChallengeInput;

const CONTEXT = {
  userId: USER_ID,
  actorRoleSnapshot: "CONTRIBUTOR",
  requestId: "request-challenge-001",
};

function createMockDependencies() {
  const findActiveCategory = vi.fn().mockResolvedValue(CATEGORY);
  const createChallengeRecord = vi.fn().mockResolvedValue(CHALLENGE);
  const createChallengeRevisionRecord = vi.fn().mockResolvedValue(REVISION);
  const createAuditRecord = vi.fn().mockResolvedValue({ id: "audit-001" });

  const transactionClient = {
    challengeCategory: {
      findFirst: findActiveCategory,
    },
    challenge: {
      create: createChallengeRecord,
    },
    challengeRevision: {
      create: createChallengeRevisionRecord,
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
      findActiveCategory,
      createChallengeRecord,
      createChallengeRevisionRecord,
      createAuditRecord,
      runTransaction,
    },
  };
}

describe("Challenge creation service", () => {
  it("creates a challenge, its first draft revision and an audit record", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const result = await createChallenge(INPUT, CONTEXT, dependencies);

    expect(result).toEqual({
      challenge: CHALLENGE,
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

    expect(mocks.createChallengeRecord).toHaveBeenCalledWith({
      data: {
        created_by: USER_ID,
      },
    });

    expect(mocks.createChallengeRevisionRecord).toHaveBeenCalledWith({
      data: {
        challenge_id: CHALLENGE_ID,
        revision_number: 1,
        category_id: CATEGORY_ID,
        title: INPUT.title,
        description: INPUT.description,
        instructions: INPUT.instructions,
        challenge_type: INPUT.challengeType,
        difficulty: INPUT.difficulty,
        maximum_score: INPUT.maximumScore,
        passing_score: INPUT.passingScore,
        maximum_attempts: 3,
        learning_objectives: INPUT.learningObjectives,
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
        action: "CHALLENGE_CREATED",
        entity_type: "CHALLENGE",
        entity_id: CHALLENGE_ID,
        request_id: CONTEXT.requestId,
        after_data: {
          revisionId: REVISION_ID,
          revisionNumber: 1,
          title: REVISION.title,
          categoryId: CATEGORY_ID,
          challengeType: "API_ASSERTION",
          difficulty: "INTERMEDIATE",
          status: "DRAFT",
        },
      },
    });
  });

  it("trims the title and learning objectives", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await createChallenge(
      {
        ...INPUT,
        title: "  Test a REST API  ",
        learningObjectives: ["  Validate API responses  ", "  Identify negative scenarios  "],
      },
      CONTEXT,
      dependencies,
    );

    expect(mocks.createChallengeRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: "Test a REST API",
          learning_objectives: ["Validate API responses", "Identify negative scenarios"],
        }),
      }),
    );
  });

  it("preserves description and instruction formatting", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const description = "  ## Challenge description\n\nKeep this Markdown.  ";
    const instructions = "  1. Send a request.\n  2. Verify the response.  ";

    await createChallenge(
      {
        ...INPUT,
        description,
        instructions,
      },
      CONTEXT,
      dependencies,
    );

    expect(mocks.createChallengeRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          description,
          instructions,
        }),
      }),
    );
  });

  it("uses the supplied maximum attempt value", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await createChallenge(
      {
        ...INPUT,
        maximumAttempts: 5,
      },
      CONTEXT,
      dependencies,
    );

    expect(mocks.createChallengeRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          maximum_attempts: 5,
        }),
      }),
    );
  });

  it("allows a passing score of zero", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await createChallenge(
      {
        ...INPUT,
        passingScore: 0,
      },
      CONTEXT,
      dependencies,
    );

    expect(mocks.createChallengeRevisionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          passing_score: 0,
        }),
      }),
    );
  });

  it("rejects an unavailable or inactive category", async () => {
    const { dependencies, mocks } = createMockDependencies();
    mocks.findActiveCategory.mockResolvedValue(null);

    await expect(createChallenge(INPUT, CONTEXT, dependencies)).rejects.toBeInstanceOf(
      ChallengeCategoryUnavailableError,
    );

    expect(mocks.createChallengeRecord).not.toHaveBeenCalled();
    expect(mocks.createChallengeRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("rejects an empty title", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createChallenge({ ...INPUT, title: "   " }, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(InvalidChallengeInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects a title exceeding 200 characters", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createChallenge({ ...INPUT, title: "A".repeat(201) }, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(InvalidChallengeInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects an empty description", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createChallenge({ ...INPUT, description: "   " }, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(InvalidChallengeInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects empty instructions", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createChallenge({ ...INPUT, instructions: "   " }, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(InvalidChallengeInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1000000, 1.001, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid maximum score: %s",
    async (maximumScore) => {
      const { dependencies, mocks } = createMockDependencies();

      await expect(
        createChallenge({ ...INPUT, maximumScore }, CONTEXT, dependencies),
      ).rejects.toBeInstanceOf(InvalidChallengeInputError);

      expect(mocks.runTransaction).not.toHaveBeenCalled();
    },
  );

  it.each([-1, 1.001, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid passing score: %s",
    async (passingScore) => {
      const { dependencies, mocks } = createMockDependencies();

      await expect(
        createChallenge({ ...INPUT, passingScore }, CONTEXT, dependencies),
      ).rejects.toBeInstanceOf(InvalidChallengeInputError);

      expect(mocks.runTransaction).not.toHaveBeenCalled();
    },
  );

  it("rejects a passing score greater than the maximum score", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createChallenge(
        {
          ...INPUT,
          maximumScore: 50,
          passingScore: 60,
        },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidChallengeInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, 2147483648])(
    "rejects an invalid maximum attempt value: %s",
    async (maximumAttempts) => {
      const { dependencies, mocks } = createMockDependencies();

      await expect(
        createChallenge({ ...INPUT, maximumAttempts }, CONTEXT, dependencies),
      ).rejects.toBeInstanceOf(InvalidChallengeInputError);

      expect(mocks.runTransaction).not.toHaveBeenCalled();
    },
  );

  it("rejects an empty learning objectives list", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createChallenge({ ...INPUT, learningObjectives: [] }, CONTEXT, dependencies),
    ).rejects.toBeInstanceOf(InvalidChallengeInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects a blank learning objective", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      createChallenge(
        {
          ...INPUT,
          learningObjectives: ["Validate API responses", "   "],
        },
        CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidChallengeInputError);

    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("propagates an audit failure so the transaction can roll back", async () => {
    const { dependencies, mocks } = createMockDependencies();
    mocks.createAuditRecord.mockRejectedValue(new Error("Audit persistence failed."));

    await expect(createChallenge(INPUT, CONTEXT, dependencies)).rejects.toThrow(
      "Audit persistence failed.",
    );

    expect(mocks.createChallengeRecord).toHaveBeenCalledOnce();
    expect(mocks.createChallengeRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});
