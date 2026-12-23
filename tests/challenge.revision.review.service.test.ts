import { describe, expect, it, vi } from "vitest";

import {
  ChallengeRevisionConflictError,
  ChallengeRevisionNotFoundError,
  InvalidChallengeInputError,
} from "../src/modules/challenges/challenge.errors.js";

import {
  listChallengeReviewQueue,
  reviewChallengeRevision,
  type ChallengePaginationInput,
  type ChallengeServiceDependencies,
  type CreateChallengeContext,
} from "../src/modules/challenges/challenge.service.js";

const USER_ID = "8e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVIEWER_ID = "9e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "6e1c9c0a-3d24-4a77-a1b3-123456789abc";
const OTHER_USER_ID = "00000000-0000-4000-8000-000000000099";

const CREATED_AT = new Date("2026-12-01T10:00:00.000Z");
const SUBMITTED_AT = new Date("2026-12-10T10:00:00.000Z");

const CATEGORY = {
  id: CATEGORY_ID,
  name: "API Testing",
  slug: "api-testing",
};

const PENDING_REVISION = {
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
  created_by: USER_ID,
  status: "PENDING_REVIEW",
  submitted_at: SUBMITTED_AT,
  published_at: null,
  created_at: CREATED_AT,
  updated_at: SUBMITTED_AT,
  challenge: {
    created_by: USER_ID,
    archived_at: null,
  },
};

const REVIEWED_REVISION = {
  ...PENDING_REVISION,
  category: CATEGORY,
};

const REVIEWER_CONTEXT = {
  userId: REVIEWER_ID,
  actorRoleSnapshot: "ADMINISTRATOR",
  requestId: "request-challenge-review-001",
} satisfies CreateChallengeContext;

const REVIEW_QUEUE_REVISION = {
  id: REVISION_ID,
  challenge_id: CHALLENGE_ID,
  revision_number: 2,
  title: PENDING_REVISION.title,
  description: PENDING_REVISION.description,
  instructions: PENDING_REVISION.instructions,
  challenge_type: "API_ASSERTION",
  difficulty: "INTERMEDIATE",
  maximum_score: 100,
  passing_score: 70,
  maximum_attempts: 3,
  learning_objectives: PENDING_REVISION.learning_objectives,
  status: "PENDING_REVIEW",
  submitted_at: SUBMITTED_AT,
  created_at: CREATED_AT,
  updated_at: SUBMITTED_AT,
  category: CATEGORY,
  author: {
    id: USER_ID,
    first_name: "Michael",
    last_name: "Ejeh",
    display_name: "Michael Ejeh",
  },
  evaluation_config: {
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
  },
};

function createMockDependencies() {
  const countReviewQueueRevisions = vi.fn().mockResolvedValue(1);
  const findReviewQueueRevisions = vi.fn().mockResolvedValue([REVIEW_QUEUE_REVISION]);

  const findRevision = vi.fn().mockResolvedValue(PENDING_REVISION);
  const updateRevisionRecord = vi.fn().mockResolvedValue({ count: 1 });
  const findReviewedRevision = vi.fn().mockResolvedValue(REVIEWED_REVISION);

  const createChallengeReviewRecord = vi.fn().mockResolvedValue({
    id: "challenge-review-001",
    challenge_revision_id: REVISION_ID,
    reviewer_id: REVIEWER_ID,
    decision: "APPROVE",
    feedback: "Approved.",
    created_at: CREATED_AT,
  });

  const createAuditRecord = vi.fn().mockResolvedValue({
    id: "audit-challenge-review-001",
  });

  const transactionClient = {
    challengeRevision: {
      findFirst: findRevision,
      updateMany: updateRevisionRecord,
      findUnique: findReviewedRevision,
    },
    challengeReview: {
      create: createChallengeReviewRecord,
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
      challengeRevision: {
        count: countReviewQueueRevisions,
        findMany: findReviewQueueRevisions,
      },
      $transaction: runTransaction,
    },
  } as unknown as ChallengeServiceDependencies;

  return {
    dependencies,
    mocks: {
      countReviewQueueRevisions,
      findReviewQueueRevisions,
      findRevision,
      updateRevisionRecord,
      findReviewedRevision,
      createChallengeReviewRecord,
      createAuditRecord,
      runTransaction,
    },
  };
}

describe("Challenge review queue service", () => {
  it("returns pending revisions in FIFO order with archived challenges excluded", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const pagination: ChallengePaginationInput = {
      limit: 10,
      offset: 5,
    };

    const result = await listChallengeReviewQueue(pagination, dependencies);

    expect(result).toEqual({
      revisions: [REVIEW_QUEUE_REVISION],
      total: 1,
    });

    const expectedWhere = {
      status: "PENDING_REVIEW",
      challenge: {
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
        challenge_id: true,
        revision_number: true,
        title: true,
        description: true,
        instructions: true,
        challenge_type: true,
        difficulty: true,
        maximum_score: true,
        passing_score: true,
        maximum_attempts: true,
        learning_objectives: true,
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
        evaluation_config: {
          select: {
            evaluation_method: true,
            configuration: true,
            schema_version: true,
          },
        },
      },
    });
  });

  it("returns an empty queue when no revisions are pending review", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.countReviewQueueRevisions.mockResolvedValue(0);
    mocks.findReviewQueueRevisions.mockResolvedValue([]);

    const result = await listChallengeReviewQueue(
      {
        limit: 20,
        offset: 0,
      },
      dependencies,
    );

    expect(result).toEqual({
      revisions: [],
      total: 0,
    });

    expect(mocks.countReviewQueueRevisions).toHaveBeenCalledOnce();
    expect(mocks.findReviewQueueRevisions).toHaveBeenCalledOnce();
  });
});

describe("Challenge revision review service", () => {
  it.each([
    {
      decision: "APPROVE" as const,
      feedback: "  Content is accurate.  ",
      expectedStatus: "APPROVED",
      expectedFeedback: "Content is accurate.",
    },
    {
      decision: "REQUEST_CHANGES" as const,
      feedback: "  Please improve the test instructions.  ",
      expectedStatus: "CHANGES_REQUESTED",
      expectedFeedback: "Please improve the test instructions.",
    },
    {
      decision: "REJECT" as const,
      feedback: "  The submission does not meet the requirements.  ",
      expectedStatus: "REJECTED",
      expectedFeedback: "The submission does not meet the requirements.",
    },
  ])(
    "records the $decision decision and updates the revision to $expectedStatus",
    async ({ decision, feedback, expectedStatus, expectedFeedback }) => {
      const { dependencies, mocks } = createMockDependencies();

      const reviewedRevision = {
        ...REVIEWED_REVISION,
        status: expectedStatus,
      };

      const reviewRecord = {
        id: "challenge-review-001",
        challenge_revision_id: REVISION_ID,
        reviewer_id: REVIEWER_ID,
        decision,
        feedback: expectedFeedback,
        created_at: CREATED_AT,
      };

      mocks.findReviewedRevision.mockResolvedValue(reviewedRevision);
      mocks.createChallengeReviewRecord.mockResolvedValue(reviewRecord);

      const result = await reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision,
          feedback,
        },
        REVIEWER_CONTEXT,
        dependencies,
      );

      expect(result).toEqual({
        revision: reviewedRevision,
        review: reviewRecord,
      });

      expect(mocks.runTransaction).toHaveBeenCalledOnce();

      expect(mocks.updateRevisionRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: REVISION_ID,
            challenge_id: CHALLENGE_ID,
            status: "PENDING_REVIEW",
            submitted_at: SUBMITTED_AT,
            updated_at: SUBMITTED_AT,
          }),
          data: {
            status: expectedStatus,
          },
        }),
      );

      expect(mocks.createChallengeReviewRecord).toHaveBeenCalledWith({
        data: {
          challenge_revision_id: REVISION_ID,
          reviewer_id: REVIEWER_ID,
          decision,
          feedback: expectedFeedback,
        },
      });

      expect(mocks.createAuditRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actor_user_id: REVIEWER_ID,
            actor_role_snapshot: "ADMINISTRATOR",
            action: "CHALLENGE_REVISION_REVIEWED",
            entity_type: "CHALLENGE_REVISION",
            entity_id: REVISION_ID,
            request_id: REVIEWER_CONTEXT.requestId,
            before_data: {
              revisionNumber: 2,
              status: "PENDING_REVIEW",
              submittedAt: SUBMITTED_AT.toISOString(),
            },
            after_data: {
              revisionNumber: 2,
              status: expectedStatus,
              decision,
              feedback: expectedFeedback,
              reviewId: reviewRecord.id,
            },
          }),
        }),
      );
    },
  );

  it("allows approval without feedback", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findReviewedRevision.mockResolvedValue({
      ...REVIEWED_REVISION,
      status: "APPROVED",
    });

    mocks.createChallengeReviewRecord.mockResolvedValue({
      id: "challenge-review-002",
      decision: "APPROVE",
      feedback: null,
      created_at: CREATED_AT,
    });

    await reviewChallengeRevision(
      CHALLENGE_ID,
      REVISION_ID,
      {
        decision: "APPROVE",
      },
      REVIEWER_CONTEXT,
      dependencies,
    );

    expect(mocks.createChallengeReviewRecord).toHaveBeenCalledWith({
      data: {
        challenge_revision_id: REVISION_ID,
        reviewer_id: REVIEWER_ID,
        decision: "APPROVE",
        feedback: null,
      },
    });
  });

  it.each(["REQUEST_CHANGES", "REJECT"] as const)(
    "requires feedback when the decision is %s",
    async (decision) => {
      const { dependencies, mocks } = createMockDependencies();

      await expect(
        reviewChallengeRevision(
          CHALLENGE_ID,
          REVISION_ID,
          {
            decision,
          },
          REVIEWER_CONTEXT,
          dependencies,
        ),
      ).rejects.toBeInstanceOf(InvalidChallengeInputError);

      expect(mocks.runTransaction).not.toHaveBeenCalled();
      expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
      expect(mocks.createChallengeReviewRecord).not.toHaveBeenCalled();
    },
  );

  it.each(["REQUEST_CHANGES", "REJECT"] as const)(
    "rejects whitespace-only feedback for %s",
    async (decision) => {
      const { dependencies, mocks } = createMockDependencies();

      await expect(
        reviewChallengeRevision(
          CHALLENGE_ID,
          REVISION_ID,
          {
            decision,
            feedback: "   ",
          },
          REVIEWER_CONTEXT,
          dependencies,
        ),
      ).rejects.toBeInstanceOf(InvalidChallengeInputError);

      expect(mocks.runTransaction).not.toHaveBeenCalled();
      expect(mocks.createChallengeReviewRecord).not.toHaveBeenCalled();
    },
  );

  it("returns not found when the challenge revision does not exist", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision.mockResolvedValue(null);

    await expect(
      reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision: "APPROVE",
        },
        REVIEWER_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createChallengeReviewRecord).not.toHaveBeenCalled();
  });

  it("prevents a reviewer from reviewing their own challenge revision", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision.mockResolvedValue({
      ...PENDING_REVISION,
      created_by: REVIEWER_ID,
      challenge: {
        created_by: USER_ID,
        archived_at: null,
      },
    });

    await expect(
      reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision: "APPROVE",
        },
        REVIEWER_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createChallengeReviewRecord).not.toHaveBeenCalled();
  });

  it("prevents the challenge owner from reviewing their own challenge", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision.mockResolvedValue({
      ...PENDING_REVISION,
      created_by: OTHER_USER_ID,
      challenge: {
        created_by: REVIEWER_ID,
        archived_at: null,
      },
    });

    await expect(
      reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision: "APPROVE",
        },
        REVIEWER_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createChallengeReviewRecord).not.toHaveBeenCalled();
  });

  it("rejects review of an archived challenge", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision.mockResolvedValue({
      ...PENDING_REVISION,
      challenge: {
        created_by: USER_ID,
        archived_at: CREATED_AT,
      },
    });

    await expect(
      reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision: "APPROVE",
        },
        REVIEWER_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createChallengeReviewRecord).not.toHaveBeenCalled();
  });

  it("rejects a revision that is not pending review", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findRevision.mockResolvedValue({
      ...PENDING_REVISION,
      status: "DRAFT",
    });

    await expect(
      reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision: "APPROVE",
        },
        REVIEWER_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateRevisionRecord).not.toHaveBeenCalled();
    expect(mocks.createChallengeReviewRecord).not.toHaveBeenCalled();
  });

  it("rejects a stale review decision when the revision changes concurrently", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.updateRevisionRecord.mockResolvedValue({
      count: 0,
    });

    await expect(
      reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision: "APPROVE",
        },
        REVIEWER_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionConflictError);

    expect(mocks.updateRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.findReviewedRevision).not.toHaveBeenCalled();
    expect(mocks.createChallengeReviewRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("returns not found when the reviewed revision cannot be retrieved", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.findReviewedRevision.mockResolvedValue(null);

    await expect(
      reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision: "APPROVE",
        },
        REVIEWER_CONTEXT,
        dependencies,
      ),
    ).rejects.toBeInstanceOf(ChallengeRevisionNotFoundError);

    expect(mocks.updateRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.createChallengeReviewRecord).not.toHaveBeenCalled();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates a review persistence failure", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.createChallengeReviewRecord.mockRejectedValue(new Error("Review persistence failed."));

    await expect(
      reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision: "APPROVE",
        },
        REVIEWER_CONTEXT,
        dependencies,
      ),
    ).rejects.toThrow("Review persistence failed.");

    expect(mocks.updateRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.createChallengeReviewRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).not.toHaveBeenCalled();
  });

  it("propagates an audit failure during review", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.createAuditRecord.mockRejectedValue(new Error("Review audit failed."));

    await expect(
      reviewChallengeRevision(
        CHALLENGE_ID,
        REVISION_ID,
        {
          decision: "APPROVE",
        },
        REVIEWER_CONTEXT,
        dependencies,
      ),
    ).rejects.toThrow("Review audit failed.");

    expect(mocks.updateRevisionRecord).toHaveBeenCalledOnce();
    expect(mocks.createChallengeReviewRecord).toHaveBeenCalledOnce();
    expect(mocks.createAuditRecord).toHaveBeenCalledOnce();
  });
});
