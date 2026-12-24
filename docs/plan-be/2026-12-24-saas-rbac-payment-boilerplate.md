# Backend Plan: SaaS Subscription & Billing Boilerplate (RBAC + Payment Gateway)

- **Date**: `2026-12-24`
- **Status**: `Completed`
- **Related Context**: Initial greenfield scaffold in `nestJs-boilerplate`

## 1. Goal & Scope

- **Objective**: Build a clean, production-oriented NestJS boilerplate demonstrating **SaaS multi-tenant RBAC** (roles, granular permissions, workspace scoping, feature gating) and **Payment Gateway integration** (Adapter Pattern supporting **Midtrans Sandbox** and **Mock provider** fallback, idempotent checkouts, signature-verified webhooks, and audit logs).
- **In Scope**:
  - NestJS 11 + TypeScript + Prisma + PostgreSQL + Docker Compose
  - Environment validation (`zod`) failing fast on missing/weak secrets
  - Auth module: register, login, refresh token rotation (hashed in DB), logout/revocation, Argon2/bcrypt password hashing
  - RBAC module: `Role` / `Permission` / `WorkspaceMember`, global `JwtAuthGuard`, `PermissionsGuard`, `@Public()`, `@Roles()`, `@RequirePermissions()`, `@CurrentUser()`
  - Workspace & Member module: workspace creation, listing scoped to authenticated user, invite/add member, role update (enforcing plan member limits)
  - Plans & Subscriptions module: Free / Pro / Enterprise plans (server-side integer IDR pricing), active subscription tracking, feature-limit gating
  - Payments module: Adapter Pattern (`PaymentProvider` token -> `MidtransProvider` | `MockPaymentProvider`), checkout with `Idempotency-Key`, webhook handler with constant-time SHA-512 signature verification & deduplication via `(provider, externalEventId)`, explicit state transitions inside DB transactions, `PaymentAuditLog`
  - Security hygiene: Helmet, configured CORS, global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`), Throttler rate limiting, safe error envelopes, Swagger/OpenAPI docs
  - Unit tests covering RBAC guards, signature verification, state transitions, and payment webhook idempotency
- **Out of Scope**:
  - Live production Midtrans credentials or real money transfers
  - Email delivery / SMTP for invites (documented as next step)
  - Frontend UI

## 2. Current Implementation & Findings

- **Verified Facts**: Repository contains only `.git`, `.gitignore`, `LICENSE`, `README.md`, and `.agent/` skills/rules. Runtime has Node `v22.23.2`, npm `10.9.8`, pnpm `10.33.0`, Docker `29.7.2`, Docker Compose `v5.5.0`.
- **Gaps / Broken Behavior**: Greenfield project; no application code or schema exists yet.
- **Assumptions & Unknowns**: User has not supplied Midtrans Sandbox keys yet, so `PAYMENT_PROVIDER=mock` is the default in `.env.example` for immediate local testing, while `midtrans` uses real Snap API HTTP calls + SHA-512 signature verification when keys are configured.

## 3. Proposed Design & Rationale

- **Modular Monolith** organized by domain (`auth`, `users`, `workspaces`, `plans`, `subscriptions`, `payments`, `health`) plus shared `common/` (decorators, guards, filters, interceptors, env config) and `prisma/`.
- **Payment Provider Adapter Pattern**: `PAYMENT_PROVIDER` DI token resolves to either `MockPaymentProvider` or `MidtransProvider` based on validated config. Business logic in `PaymentsService` never imports vendor specifics.
- **Two-Layer RBAC**:
  1. Platform role on `User` (`USER`, `SUPER_ADMIN`)
  2. Workspace role on `WorkspaceMember` (`OWNER`, `ADMIN`, `MEMBER`) mapped to explicit permissions (`workspace:read`, `workspace:update`, `member:invite`, `member:update_role`, `member:remove`, `billing:read`, `billing:checkout`, `billing:manage`, `payment:refund`).
- **Trade-offs**: Using Prisma with a clear `ROLE_PERMISSIONS` matrix in code keeps migrations simple and type-safe for a boilerplate while remaining easy to extend into dynamic DB-backed role tables later.

## 4. Affected Files & Components

| File / Component | Action | Purpose |
| :--- | :--- | :--- |
| `package.json`, `tsconfig.json`, `nest-cli.json`, `docker-compose.yml`, `.env.example` | Create | Project setup & local PostgreSQL |
| `prisma/schema.prisma`, `prisma/seed.ts` | Create | Relational schema, constraints, indexes, default plans & demo accounts |
| `src/config/*` | Create | Zod env validation & typed config |
| `src/common/*` | Create | Decorators, guards, exception filter, response interceptor, pagination DTO |
| `src/prisma/*` | Create | Global `PrismaService` & `PrismaModule` |
| `src/modules/auth/*` | Create | JWT access + rotating refresh tokens, logout, bcrypt hashing |
| `src/modules/users/*` | Create | Current user profile & admin user listing |
| `src/modules/rbac/*` | Create | Permission catalog, role-permission matrix, `WorkspaceRolesGuard` |
| `src/modules/workspaces/*` | Create | Multi-tenant workspace CRUD & member management with plan quota gating |
| `src/modules/plans/*` | Create | Public subscription plan catalog |
| `src/modules/subscriptions/*` | Create | Active workspace subscription lookup |
| `src/modules/payments/*` | Create | Adapter interface, Midtrans & Mock providers, checkout, webhook, audit log |
| `src/modules/health/*` | Create | DB readiness/liveness endpoint |
| `src/app.module.ts`, `src/main.ts` | Create | Root module, Helmet, CORS, ValidationPipe, Swagger |
| `test/*.spec.ts` | Create | Unit tests for RBAC, webhook signature verification, idempotency, state machine |

## 5. API & Contract Changes

- `GET /api/v1/health` (public)
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`
- `GET /api/v1/users/me`
- `GET /api/v1/plans` (public)
- `POST /api/v1/workspaces`, `GET /api/v1/workspaces`, `GET /api/v1/workspaces/:workspaceId`, `PATCH /api/v1/workspaces/:workspaceId`
- `GET /api/v1/workspaces/:workspaceId/members`, `POST /api/v1/workspaces/:workspaceId/members`, `PATCH /api/v1/workspaces/:workspaceId/members/:memberId`, `DELETE /api/v1/workspaces/:workspaceId/members/:memberId`
- `GET /api/v1/workspaces/:workspaceId/subscription`
- `POST /api/v1/workspaces/:workspaceId/payments/checkout` (requires `Idempotency-Key` header)
- `GET /api/v1/workspaces/:workspaceId/payments`
- `POST /api/v1/payments/webhooks/:provider` (public, signature-verified)
- `POST /api/v1/payments/mock/:orderId/simulate` (enabled only when `PAYMENT_PROVIDER=mock` and non-production)

## 6. Database Changes & Migration Strategy

- Models: `User`, `RefreshToken`, `Workspace`, `WorkspaceMember`, `Plan`, `Subscription`, `PaymentTransaction`, `PaymentWebhookEvent`, `IdempotencyRecord`, `PaymentAuditLog`.
- Monetary amounts stored as integer `amountIdr` (no floats).
- Unique constraints:
  - `User.email`
  - `Workspace.slug`
  - `(workspaceId, userId)` on `WorkspaceMember`
  - `Plan.code`
  - `Subscription.workspaceId` (one current subscription per workspace)
  - `PaymentTransaction.orderId`
  - `(provider, externalEventId)` on `PaymentWebhookEvent`
  - `(scope, key)` on `IdempotencyRecord`
- Rollback strategy: Prisma migrations under `prisma/migrations/` can be reset in dev or reverted via forward-fix SQL in production.

## 7. Security & Authorization Considerations

- Global `JwtAuthGuard` (deny-by-default) with explicit `@Public()` opt-in.
- Explicit DTO validation (`whitelist: true`, `forbidNonWhitelisted: true`) preventing mass assignment (`role`, `price`, `status`).
- Passwords hashed with `bcryptjs` (salt rounds 12). Refresh tokens stored as SHA-256 hashes and rotated on use.
- Workspace queries strictly scoped by authenticated `userId` membership (IDOR prevention).
- Server-side price lookup from `Plan` table—client only sends `planCode`.
- Webhook signature verified using `crypto.timingSafeEqual` with SHA-512 (`order_id + status_code + gross_amount + server_key` for Midtrans; HMAC-SHA256 for Mock).
- No hardcoded secrets; safe generic error envelopes; Swagger enabled only when configured / non-production.

## 8. Transaction, Concurrency & Idempotency Considerations

- Checkout creates `IdempotencyRecord` atomically with payload hash; identical retry returns cached response, mismatched payload returns `409 Conflict`.
- External HTTP call to Midtrans happens **outside** any open DB transaction.
- Webhook processing records `PaymentWebhookEvent` (`provider, externalEventId`) atomically to ignore duplicate deliveries, then enforces state transition (`PENDING -> PAID | FAILED | EXPIRED`, `PAID -> REFUNDED`) using conditional update (`WHERE id = ... AND status = ...`), updates `Subscription`, and writes `PaymentAuditLog` in a single short DB transaction.
- Adding a workspace member checks `plan.maxMembers` inside a transaction to avoid exceeding quota.

## 9. Testing & Verification Matrix

| Risk / Behavior | Test Type | Verification Method / Case |
| :--- | :--- | :--- |
| RBAC permissions & cross-tenant access | Unit | `WorkspaceAccessGuard` allows owner/admin, denies member & non-member |
| Midtrans & Mock signature verification | Unit | Valid signature passes; tampered payload/signature fails timing-safe check |
| Payment state machine transitions | Unit | Valid transitions allowed; invalid backward/terminal transitions rejected |
| Checkout idempotency & webhook dedup | Unit | Replayed key returns stored outcome; mismatched payload throws 409; duplicate event ignored |
| TypeScript compilation & build | Build | `npm run build` |
| Prisma schema validation | CLI | `npx prisma validate` & `npx prisma generate` |

## 10. Implementation Checklist

- [x] Create architecture plan (`docs/plan-be/2026-12-24-saas-rbac-payment-boilerplate.md`)
- [x] Scaffold NestJS config, Docker Compose, and `.env.example`
- [x] Create Prisma schema and seed script
- [x] Implement Auth & RBAC modules
- [x] Implement Workspace, Plan, and Subscription modules
- [x] Implement Payment module (Adapter, Midtrans, Mock, Webhook, Audit Log)
- [x] Write unit tests, build, and verify
- [x] Update README with quickstart & learning guide

## 11. Risks, Assumptions & Open Questions

- **Risks & Mitigations**: Local PostgreSQL container may or may not be running during verification; we will test build/unit tests independently and clearly report whether DB migrations/runtime e2e were executed.
- **Open Questions**: None blocking initial scaffold.
