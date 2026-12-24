# NestJS SaaS RBAC & Payment Gateway Boilerplate

Boilerplate NestJS untuk mempelajari arsitektur **SaaS Multi-Tenant RBAC** dan integrasi **Payment Gateway** dengan **Adapter Pattern** (Midtrans Sandbox + Mock Provider fallback).

## Tech Stack

- **Framework**: NestJS 11 + TypeScript (strict mode)
- **Database & ORM**: PostgreSQL 16 + Prisma 6
- **Auth**: JWT Access Token + Rotating Refresh Token (hash SHA-256 di DB) + `bcryptjs`
- **Security**: Helmet, CORS allowlist, `ValidationPipe` (`whitelist` & `forbidNonWhitelisted`), Throttler, Zod env validation
- **Payment Gateway**: Adapter Pattern (`MockPaymentProvider` untuk lokal, `MidtransProvider` untuk Sandbox/Production)
- **API Docs**: Swagger / OpenAPI (`/api/v1/docs`)

## Struktur Modul

```text
src/
├── config/           # Validasi env dengan Zod
├── prisma/           # PrismaService global
├── common/           # Decorator (@Public, @CurrentUser), filter, interceptor
├── modules/
│   ├── auth/         # Register, login, refresh rotation, logout
│   ├── rbac/         # Permission catalog, matrix role, WorkspaceAccessGuard, PlatformRolesGuard
│   ├── users/        # Profile & list users (SUPER_ADMIN)
│   ├── plans/        # Katalog paket FREE / PRO / ENTERPRISE
│   ├── workspaces/   # Multi-tenant workspace & manajemen member (quota gating)
│   ├── subscriptions/# Status langganan & usage workspace
│   ├── payments/     # Adapter Pattern, Midtrans/Mock, idempotency, webhook, audit log
│   └── health/       # Health check DB
```

## Quickstart Lokal

1. Salin file environment:
   ```bash
   cp .env.example .env
   ```
   *(Default `PAYMENT_PROVIDER=mock` sehingga bisa langsung dicoba tanpa akun Midtrans.)*

2. Jalankan PostgreSQL dengan Docker Compose:
   ```bash
   docker compose up -d
   ```

3. Generate Prisma client, jalankan migrasi, dan seed data paket:
   ```bash
   npm run prisma:generate
   npm run prisma:migrate -- --name init
   SEED_DEMO_PASSWORD=password-minimal-10-char npm run prisma:seed
   ```

4. Jalankan server development:
   ```bash
   npm run start:dev
   ```
   - API base URL: `http://localhost:3000/api/v1`
   - Swagger UI: `http://localhost:3000/api/v1/docs`

## Cara Menguji Alur RBAC & Payment

1. **Login / Register** via `POST /api/v1/auth/register` atau `POST /api/v1/auth/login`.
2. **Buat Workspace** via `POST /api/v1/workspaces` (otomatis menjadi `OWNER` dengan paket `FREE`, maks 3 member).
3. **Coba RBAC**:
   - `OWNER` bisa `checkout`, `update_role`, `invite`, dan melihat billing.
   - `ADMIN` bisa `invite` dan melihat billing, tapi **403** saat `checkout` atau `update_role`.
   - `MEMBER` hanya bisa melihat workspace & member.
   - User di luar workspace otomatis ditolak (**403**) untuk mencegah IDOR.
4. **Checkout Subscription** via `POST /api/v1/workspaces/:workspaceId/payments/checkout` dengan header `Idempotency-Key: <minimal-8-karakter>` dan body `{ "planCode": "PRO" }`.
5. **Simulasi Webhook (Mock Mode)** via `POST /api/v1/payments/mock/:orderId/simulate` dengan body `{ "status": "PAID" }`.
   - Status transaksi berubah `PENDING -> PAID`, audit log tercatat, dan subscription workspace otomatis upgrade ke `PRO`.
6. **Beralih ke Midtrans Sandbox**:
   - Set `PAYMENT_PROVIDER=midtrans` dan isi `MIDTRANS_SERVER_KEY` di `.env`.
   - Arahkan notification URL Midtrans ke `POST /api/v1/payments/webhooks/midtrans`.

## Scripts

```bash
npm run build        # Build production ke dist/
npm run typecheck    # TypeScript strict check
npm test             # Jalankan unit test (Jest)
```

## Dokumen Arsitektur

Rencana desain lengkap ada di [docs/plan-be/2026-12-24-saas-rbac-payment-boilerplate.md](docs/plan-be/2026-12-24-saas-rbac-payment-boilerplate.md).
