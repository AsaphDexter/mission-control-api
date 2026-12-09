# Mission Control API

**Mission Control API** is the backend REST API powering Mission Control, a QA Engineering Learning and Practice Platform under the Mission Control with Mike initiative.

The platform aims to bridge the gap between theoretical software testing knowledge and practical QA engineering skills through structured learning resources, practical QA challenges, learner submissions, evaluation and learning progress tracking.

The API follows a **modular monolith architecture** and is actively under development.

## Project Status

The platform foundation, authentication and authorisation capabilities, and the core Learning Resources lifecycle have been implemented.

The Learning Resources module supports resource creation, retrieval, revision management, submission, review, approval, publication, archiving and restoration.

Resource restoration uses an audit-backed snapshot to recover each affected revision's previous status. Revisions that were already archived remain archived, and resources without valid restoration snapshots are rejected safely.

The Challenge module now supports Challenge Category management and initial Challenge creation, including transactional creation of the first draft revision and audit logging.

Challenge revision management, review, publication, learner submissions, evaluation and learning progress remain under development.

### Implemented Capabilities

| Area                   | Implementation                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| Application foundation | Fastify, strict TypeScript, TypeBox validation and modular route registration                        |
| Database               | PostgreSQL, Prisma ORM, versioned SQL migrations and database integrity constraints                  |
| Authentication         | Registration, login, logout, access-token refresh, email verification and password-reset workflows   |
| Authorisation          | Role-based access control, permission catalogue and protected route enforcement                      |
| Resource categories    | Category creation, listing, retrieval, updating and deactivation                                     |
| Resource management    | Resource creation, published/owned/administrative retrieval and pagination                           |
| Resource revisions     | Draft editing, revision creation, submission, review decisions and approval                          |
| Publication            | Publication of approved revisions and supersession of previous publications                          |
| Archiving              | Soft archiving of resources and their revisions while retaining historical content                   |
| Challenge categories   | Category creation, listing, retrieval, updating and deactivation                                     |
| Challenge creation     | Transactional creation of challenges and their first draft revisions                                 |
| Auditability           | Transactional audit events for important resource lifecycle operations                               |
| Security and quality   | Password hashing, signed access tokens, rate limiting, dependency auditing, automated testing and CI |

### Planned Capabilities

- Challenge revision management, review and publication.
- Learner challenge submissions and attempt management.
- Submission evaluation, scoring and feedback.
- Learning progress tracking and reporting.
- Expanded administration and audit-log querying.

Database models and permission definitions may exist ahead of their corresponding API implementations. Planned capabilities should not be treated as available endpoints.

## Technology Stack

- **Runtime:** Node.js >= 22.19.0
- **Language:** TypeScript with strict compiler settings
- **HTTP framework:** Fastify 5
- **Validation:** TypeBox
- **Database:** PostgreSQL
- **ORM and migrations:** Prisma 7 with PostgreSQL adapter
- **Authentication:** JOSE and Argon2
- **Rate limiting:** @fastify/rate-limit
- **Automated testing:** Vitest
- **Code quality:** ESLint and Prettier
- **Continuous integration:** GitHub Actions

## Requirements

- Node.js >= 22.19.0
- npm
- PostgreSQL

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/AsaphDexter/mission-control-api.git
cd mission-control-api
npm ci
```

### 2. Configure environment variables

Create a local environment file from the example:

```bash
cp .env.example .env
```

Configure the following variables:

| Variable          | Purpose                                                |
| ----------------- | ------------------------------------------------------ |
| DATABASE_URL      | PostgreSQL application connection URL                  |
| DIRECT_URL        | Direct PostgreSQL connection URL for Prisma migrations |
| JWT_ACCESS_SECRET | Base64url-encoded signing secret for access tokens     |
| HOST              | Application bind address; defaults to 127.0.0.1        |
| PORT              | Application port; defaults to 3000                     |
| LOG_LEVEL         | Application logging level; defaults to info            |

Generate a cryptographically random 32-byte value for `JWT_ACCESS_SECRET`.

Never commit real credentials, tokens or private environment files.

### 3. Generate Prisma Client and apply migrations

Ensure that the PostgreSQL database configured in your environment is available.

```bash
npm run db:generate
npm run db:migrate:deploy
```

### 4. Start the development server

```bash
npm run dev
```

By default, the application listens on:

`http://127.0.0.1:3000`

## Implemented API Endpoints

All application endpoints are versioned under `/api/v1`, except health and readiness endpoints.

### Health and Readiness

| Method | Endpoint  | Purpose                            |
| ------ | --------- | ---------------------------------- |
| GET    | `/health` | Application health                 |
| GET    | `/ready`  | Application and database readiness |

The readiness endpoint checks database connectivity and returns HTTP 503 when the database is unavailable.

### Authentication

| Method | Endpoint                           | Purpose                      |
| ------ | ---------------------------------- | ---------------------------- |
| POST   | `/api/v1/auth/register`            | Register an account          |
| POST   | `/api/v1/auth/verify-email`        | Verify an email address      |
| POST   | `/api/v1/auth/resend-verification` | Resend email verification    |
| POST   | `/api/v1/auth/forgot-password`     | Request a password reset     |
| POST   | `/api/v1/auth/reset-password`      | Reset a password             |
| POST   | `/api/v1/auth/login`               | Authenticate an account      |
| POST   | `/api/v1/auth/refresh`             | Refresh an access token      |
| POST   | `/api/v1/auth/logout`              | End an authenticated session |

### Resource Categories

| Method | Endpoint                          | Purpose                         |
| ------ | --------------------------------- | ------------------------------- |
| POST   | `/api/v1/resource-categories`     | Create a category               |
| GET    | `/api/v1/resource-categories`     | List categories                 |
| GET    | `/api/v1/resource-categories/:id` | Retrieve a category             |
| PATCH  | `/api/v1/resource-categories/:id` | Update or deactivate a category |

### Challenge Categories

| Method | Endpoint                           | Purpose                         |
| ------ | ---------------------------------- | ------------------------------- |
| POST   | `/api/v1/challenge-categories`     | Create a challenge category     |
| GET    | `/api/v1/challenge-categories`     | List challenge categories       |
| GET    | `/api/v1/challenge-categories/:id` | Retrieve a challenge category   |
| PATCH  | `/api/v1/challenge-categories/:id` | Update or deactivate a category |

### Challenges

| Method | Endpoint             | Purpose                                         |
| ------ | -------------------- | ----------------------------------------------- |
| POST   | `/api/v1/challenges` | Create a challenge and its first draft revision |

### Learning Resources

| Method | Endpoint                                              | Purpose                                                 |
| ------ | ----------------------------------------------------- | ------------------------------------------------------- |
| POST   | `/api/v1/resources`                                   | Create a resource and its first draft revision          |
| GET    | `/api/v1/resources`                                   | List published resources                                |
| GET    | `/api/v1/resources/mine`                              | List the authenticated contributor's resources          |
| GET    | `/api/v1/resources/all`                               | List resources across owners                            |
| GET    | `/api/v1/resources/review-queue`                      | List submissions awaiting review                        |
| GET    | `/api/v1/resources/:id`                               | Retrieve a resource subject to permissions              |
| PATCH  | `/api/v1/resources/:id/revisions/:revisionId`         | Edit an eligible draft revision                         |
| POST   | `/api/v1/resources/:id/revisions`                     | Create a new draft revision                             |
| POST   | `/api/v1/resources/:id/revisions/:revisionId/submit`  | Submit a revision for review                            |
| POST   | `/api/v1/resources/:id/revisions/:revisionId/review`  | Approve a submission or request changes                 |
| POST   | `/api/v1/resources/:id/revisions/:revisionId/publish` | Publish an approved revision                            |
| POST   | `/api/v1/resources/:id/archive`                       | Archive a resource and its revisions                    |
| POST   | `/api/v1/resources/:id/restore`                       | Restore an archived resource and its eligible revisions |

Protected endpoints require authentication and the relevant permission.

The resource lifecycle uses transactional database operations, audit events, conditional updates and database constraints to protect state transitions and concurrent operations.

## Development Commands

| Command                     | Purpose                                  |
| --------------------------- | ---------------------------------------- |
| `npm run dev`               | Start development server                 |
| `npm run build`             | Compile the production TypeScript build  |
| `npm start`                 | Start the compiled application           |
| `npm run typecheck`         | Run TypeScript checks                    |
| `npm test`                  | Run automated unit and HTTP tests        |
| `npm run test:integration`  | Run PostgreSQL integration tests         |
| `npm run test:watch`        | Run Vitest in watch mode                 |
| `npm run lint`              | Run ESLint                               |
| `npm run format`            | Format project files                     |
| `npm run db:generate`       | Generate Prisma Client                   |
| `npm run db:validate`       | Validate the Prisma schema               |
| `npm run db:format`         | Format the Prisma schema                 |
| `npm run db:migrate:dev`    | Create and apply a development migration |
| `npm run db:migrate:deploy` | Apply pending migrations                 |
| `npm run db:migrate:status` | Check migration status                   |
| `npm run db:studio`         | Open Prisma Studio                       |

### PostgreSQL Integration Test Safety

Integration tests are designed for a disposable PostgreSQL database named `mission_control_test` hosted on `localhost` or `127.0.0.1`.

The integration test suite validates the database URL and refuses to run against other database hosts or database names.

Never point integration tests at a production or shared database.

GitHub Actions executes the integration suite against a disposable PostgreSQL 16 service and applies database migrations before running tests.

## Engineering Practices

The project follows these engineering principles:

- Modular monolith architecture with clear functional boundaries.
- Strict TypeScript and runtime request validation.
- Authentication and permission-based authorisation.
- Secure password hashing and signed access tokens.
- Database migrations and constraints for persistent invariants.
- Transactional audit logging for important state changes.
- Conditional updates and concurrency protection for sensitive workflows.
- Automated unit, HTTP and PostgreSQL integration testing.
- Dependency security auditing as part of continuous integration.

## Branching Strategy

- `main`: Stable release branch.
- `develop`: Active development and integration branch.
- Feature branches: Isolated development work for individual capabilities.

## Licence

MIT License. See [LICENSE](LICENSE).
