export class ChallengeCategorySlugConflictError extends Error {
  constructor() {
    super("A challenge category with this slug already exists.");
    this.name = "ChallengeCategorySlugConflictError";
  }
}

export class ChallengeCategoryNotFoundError extends Error {
  constructor() {
    super("The requested challenge category was not found.");
    this.name = "ChallengeCategoryNotFoundError";
  }
}

export class InvalidChallengeCategoryInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidChallengeCategoryInputError";
  }
}
