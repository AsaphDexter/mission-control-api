export class ResourceNotFoundError extends Error {
  constructor() {
    super("The requested resource was not found.");
    this.name = "ResourceNotFoundError";
  }
}

export class ResourceConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResourceConflictError";
  }
}

export class ResourceCategoryUnavailableError extends Error {
  constructor() {
    super("The selected resource category does not exist or is inactive.");
    this.name = "ResourceCategoryUnavailableError";
  }
}

export class InvalidResourceInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidResourceInputError";
  }
}

export class ResourceRevisionNotFoundError extends Error {
  constructor() {
    super("The requested resource revision was not found.");
    this.name = "ResourceRevisionNotFoundError";
  }
}

export class ResourceRevisionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResourceRevisionConflictError";
  }
}
