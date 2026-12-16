import { describe, expect, it, vi } from "vitest";

import { InvalidChallengeInputError } from "../src/modules/challenges/challenge.errors.js";

import {
  listPublishedChallenges,
  type ChallengeServiceDependencies,
  type ListPublishedChallengesInput,
} from "../src/modules/challenges/challenge.service.js";

const CATEGORY_ID = "3e1c9c0a-3d24-4a77-a1b3-123456789abc";
const CHALLENGE_ID = "5e1c9c0a-3d24-4a77-a1b3-123456789abc";
const REVISION_ID = "6e1c9c0a-3d24-4a77-a1b3-123456789abc";

const PUBLISHED_AT = new Date("2026-12-14T10:00:00.000Z");

const CATEGORY = {
  id: CATEGORY_ID,
  name: "API Testing",
  slug: "api-testing",
};

const PUBLISHED_CHALLENGE = {
  id: REVISION_ID,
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
  published_at: PUBLISHED_AT,
  category: CATEGORY,
};

const DEFAULT_INPUT = {
  limit: 20,
  offset: 0,
} satisfies ListPublishedChallengesInput;

const BASE_WHERE = {
  status: "PUBLISHED",
  published_at: {
    not: null,
  },
  challenge: {
    is: {
      archived_at: null,
    },
  },
  category: {
    is: {
      is_active: true,
    },
  },
};

function createMockDependencies() {
  const count = vi.fn().mockResolvedValue(1);
  const findMany = vi.fn().mockResolvedValue([PUBLISHED_CHALLENGE]);

  const dependencies = {
    prisma: {
      challengeRevision: {
        count,
        findMany,
      },
    },
  } as unknown as ChallengeServiceDependencies;

  return {
    dependencies,
    mocks: {
      count,
      findMany,
    },
  };
}

describe("Published challenge catalogue service", () => {
  it("returns published challenges with pagination metadata", async () => {
    const { dependencies, mocks } = createMockDependencies();

    const result = await listPublishedChallenges(DEFAULT_INPUT, dependencies);

    expect(result).toEqual({
      challenges: [PUBLISHED_CHALLENGE],
      total: 1,
    });

    expect(mocks.count).toHaveBeenCalledWith({
      where: BASE_WHERE,
    });

    expect(mocks.findMany).toHaveBeenCalledWith({
      where: BASE_WHERE,
      orderBy: [
        {
          published_at: "desc",
        },
        {
          id: "asc",
        },
      ],
      skip: 0,
      take: 20,
      select: {
        id: true,
        challenge_id: true,
        revision_number: true,
        title: true,
        description: true,
        challenge_type: true,
        difficulty: true,
        maximum_score: true,
        passing_score: true,
        maximum_attempts: true,
        learning_objectives: true,
        published_at: true,
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });
  });

  it("applies search and all catalogue filters", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await listPublishedChallenges(
      {
        limit: 10,
        offset: 20,
        search: "  REST API  ",
        categoryId: CATEGORY_ID,
        difficulty: "INTERMEDIATE",
        challengeType: "API_ASSERTION",
      },
      dependencies,
    );

    const expectedWhere = {
      ...BASE_WHERE,
      category_id: CATEGORY_ID,
      difficulty: "INTERMEDIATE",
      challenge_type: "API_ASSERTION",
      OR: [
        {
          title: {
            contains: "REST API",
            mode: "insensitive",
          },
        },
        {
          description: {
            contains: "REST API",
            mode: "insensitive",
          },
        },
      ],
    };

    expect(mocks.count).toHaveBeenCalledWith({
      where: expectedWhere,
    });

    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expectedWhere,
        skip: 20,
        take: 10,
      }),
    );
  });

  it("rejects a search term containing only whitespace", async () => {
    const { dependencies, mocks } = createMockDependencies();

    await expect(
      listPublishedChallenges(
        {
          ...DEFAULT_INPUT,
          search: "   ",
        },
        dependencies,
      ),
    ).rejects.toBeInstanceOf(InvalidChallengeInputError);

    expect(mocks.count).not.toHaveBeenCalled();
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("returns an empty catalogue when no published challenges match", async () => {
    const { dependencies, mocks } = createMockDependencies();

    mocks.count.mockResolvedValue(0);
    mocks.findMany.mockResolvedValue([]);

    const result = await listPublishedChallenges(DEFAULT_INPUT, dependencies);

    expect(result).toEqual({
      challenges: [],
      total: 0,
    });
  });
});
