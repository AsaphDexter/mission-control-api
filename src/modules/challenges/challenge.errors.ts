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
