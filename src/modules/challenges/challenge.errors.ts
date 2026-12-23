export class ChallengeCategoryUnavailableError extends Error {
  constructor() {
    super("The selected challenge category does not exist or is inactive.");
    this.name = "ChallengeCategoryUnavailableError";
  }
}

export class InvalidChallengeInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidChallengeInputError";
  }
}

export class ChallengeNotFoundError extends Error {
  constructor() {
    super("The requested challenge was not found.");
    this.name = "ChallengeNotFoundError";
  }
}

export class ChallengeRevisionNotFoundError extends Error {
  constructor() {
    super("The requested challenge revision was not found.");
    this.name = "ChallengeRevisionNotFoundError";
  }
}

export class ChallengeRevisionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChallengeRevisionConflictError";
  }
}
