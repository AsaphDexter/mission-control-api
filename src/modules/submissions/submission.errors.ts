export class SubmissionChallengeNotFoundError extends Error {
  constructor() {
    super("The requested published challenge revision is unavailable.");
    this.name = "SubmissionChallengeNotFoundError";
  }
}

export class SubmissionConfigurationUnavailableError extends Error {
  constructor() {
    super("The challenge does not have a valid evaluation configuration.");
    this.name = "SubmissionConfigurationUnavailableError";
  }
}

export class SubmissionAttemptLimitExceededError extends Error {
  constructor() {
    super("You have used all available attempts for this challenge.");
    this.name = "SubmissionAttemptLimitExceededError";
  }
}

export class SubmissionIdempotencyConflictError extends Error {
  constructor() {
    super("The idempotency key has already been used with a different request.");
    this.name = "SubmissionIdempotencyConflictError";
  }
}

export class InvalidSubmissionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSubmissionInputError";
  }
}
