const UUID_PATTERN =
  "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";

export const createChallengeSubmissionSchema = {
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
  headers: {
    type: "object",
    required: ["idempotency-key"],
    properties: {
      "idempotency-key": {
        type: "string",
        minLength: 1,
        maxLength: 128,
      },
    },
  },
  body: {
    type: "object",
    additionalProperties: false,
    required: ["response"],
    properties: {
      response: {
        type: "object",
        minProperties: 1,
        additionalProperties: true,
      },
    },
  },
} as const;
