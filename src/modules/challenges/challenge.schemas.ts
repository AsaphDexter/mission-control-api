const UUID_PATTERN =
  "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";

export const createChallengeSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: [
      "categoryId",
      "title",
      "description",
      "instructions",
      "challengeType",
      "difficulty",
      "maximumScore",
      "passingScore",
      "learningObjectives",
    ],
    properties: {
      categoryId: {
        type: "string",
        pattern: UUID_PATTERN,
      },
      title: {
        type: "string",
        minLength: 1,
        maxLength: 200,
      },
      description: {
        type: "string",
        minLength: 1,
      },
      instructions: {
        type: "string",
        minLength: 1,
      },
      challengeType: {
        type: "string",
        enum: [
          "MULTIPLE_CHOICE",
          "TRUE_FALSE",
          "SHORT_ANSWER",
          "API_ASSERTION",
          "SQL_EXERCISE",
          "TEST_CASE_DESIGN",
          "TEST_PLAN",
          "BUG_REPORT",
          "AUTOMATION_ASSIGNMENT",
          "EXPLORATORY_REPORT",
        ],
      },
      difficulty: {
        type: "string",
        enum: ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"],
      },
      maximumScore: {
        type: "number",
        minimum: 0,
        maximum: 999999.99,
      },
      passingScore: {
        type: "number",
        minimum: 0,
        maximum: 999999.99,
      },
      maximumAttempts: {
        type: "integer",
        minimum: 1,
        maximum: 2147483647,
      },
      learningObjectives: {
        type: "array",
        minItems: 1,
        items: {
          type: "string",
          minLength: 1,
        },
      },
    },
  },
} as const;

export const challengeIdSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["id"],
    properties: {
      id: {
        type: "string",
        pattern: UUID_PATTERN,
      },
    },
  },
} as const;

export const updateChallengeRevisionSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["id", "revisionId"],
    properties: {
      id: {
        type: "string",
        pattern: UUID_PATTERN,
      },
      revisionId: {
        type: "string",
        pattern: UUID_PATTERN,
      },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: {
      categoryId: {
        type: "string",
        pattern: UUID_PATTERN,
      },
      title: {
        type: "string",
        minLength: 1,
        maxLength: 200,
      },
      description: {
        type: "string",
        minLength: 1,
      },
      instructions: {
        type: "string",
        minLength: 1,
      },
      challengeType: {
        type: "string",
        enum: [
          "MULTIPLE_CHOICE",
          "TRUE_FALSE",
          "SHORT_ANSWER",
          "API_ASSERTION",
          "SQL_EXERCISE",
          "TEST_CASE_DESIGN",
          "TEST_PLAN",
          "BUG_REPORT",
          "AUTOMATION_ASSIGNMENT",
          "EXPLORATORY_REPORT",
        ],
      },
      difficulty: {
        type: "string",
        enum: ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"],
      },
      maximumScore: {
        type: "number",
        minimum: 0,
        maximum: 999999.99,
      },
      passingScore: {
        type: "number",
        minimum: 0,
        maximum: 999999.99,
      },
      maximumAttempts: {
        type: "integer",
        minimum: 1,
        maximum: 2147483647,
      },
      learningObjectives: {
        type: "array",
        minItems: 1,
        items: {
          type: "string",
          minLength: 1,
        },
      },
    },
  },
} as const;
export const submitChallengeRevisionSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["id", "revisionId"],
    properties: {
      id: {
        type: "string",
        pattern: UUID_PATTERN,
      },
      revisionId: {
        type: "string",
        pattern: UUID_PATTERN,
      },
    },
  },
} as const;
export const listChallengeReviewQueueSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 100,
      },
      offset: {
        type: "integer",
        minimum: 0,
      },
    },
  },
} as const;

export const reviewChallengeRevisionSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["id", "revisionId"],
    properties: {
      id: {
        type: "string",
        pattern: UUID_PATTERN,
      },
      revisionId: {
        type: "string",
        pattern: UUID_PATTERN,
      },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    required: ["decision"],
    properties: {
      decision: {
        type: "string",
        enum: ["APPROVE", "REQUEST_CHANGES", "REJECT"],
      },
      feedback: {
        type: "string",
      },
    },
  },
} as const;
export const publishChallengeRevisionSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["id", "revisionId"],
    properties: {
      id: {
        type: "string",
        pattern: UUID_PATTERN,
      },
      revisionId: {
        type: "string",
        pattern: UUID_PATTERN,
      },
    },
  },
} as const;
export const listPublishedChallengesSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 100,
      },
      offset: {
        type: "integer",
        minimum: 0,
      },
      search: {
        type: "string",
        minLength: 1,
        maxLength: 100,
      },
      categoryId: {
        type: "string",
        pattern: UUID_PATTERN,
      },
      difficulty: {
        type: "string",
        enum: ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"],
      },
      challengeType: {
        type: "string",
        enum: [
          "MULTIPLE_CHOICE",
          "TRUE_FALSE",
          "SHORT_ANSWER",
          "API_ASSERTION",
          "SQL_EXERCISE",
          "TEST_CASE_DESIGN",
          "TEST_PLAN",
          "BUG_REPORT",
          "AUTOMATION_ASSIGNMENT",
          "EXPLORATORY_REPORT",
        ],
      },
    },
  },
} as const;
