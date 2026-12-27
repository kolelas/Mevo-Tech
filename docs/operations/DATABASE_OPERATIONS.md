# MEVO TECH — Database Operations & Recovery Guide

**Last Updated:** `2026-12-27` (Batch 2 Commit `2b8f49e597a13d0699e0785086c5976861fb2ad5` CI Run `#232` / `52095517591` **`PASSED`**; Not Yet Production-Deployed)  
**Database Engine:** PostgreSQL (Managed Cloud SQL PostgreSQL `18.7` in container / `postgres:16` in CI)  
**ORM & Migration Layer:** `drizzle-orm` `^0.45.4` + `drizzle-kit` `^0.31.11` + `pg` `^8.23.1`  

---

## 1. Connection Architecture (Object Method Only)

MEVO TECH connects strictly via structured PostgreSQL environment parameters (never `DATABASE_URL` connection strings):

| Variable | Purpose | Notes |
|---|---|---|
| `SQL_HOST` | Cloud SQL / PostgreSQL host | Required in production/staging |
| `SQL_PORT` | PostgreSQL port (default `5432`) | Parsed via `Number.parseInt` |
| `SQL_USER` | Least-privilege application role (e.g. `ai_studio_app_user`) | Runtime DML (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) |
| `SQL_PASSWORD` | Application role password | Server-only env / Secret Manager; never prefixed with `VITE_` |
| `SQL_DB_NAME` | Target database name | e.g. `cloud_sql_development_database` |
| `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` | Optional migration admin credentials | Used only for DDL (`drizzle-kit push`), never required by runtime app |
| `PGSSL` | Optional `'true'` | Enables TLS when connecting over public/external endpoints |

- Implemented in `src/db/index.ts` (`createPgPoolConfig()`), configuring `max: 15`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 5_000`, and fail-safe pool error logging.
- Every query/transaction executes via `queryPg()` and `withPgTransaction()` in `src/server/persistence/runtime.ts`, enforcing strict schema search path when schema-isolated tests run.

---

## 2. Schema, Migrations & Least-Privilege Startup

- **Authoritative Schema Definition:** `src/db/schema.ts` (23 PostgreSQL tables covering catalog, orders, stock reservations, webhook idempotency, payment attempts, admin staff/bootstrap/sessions, customers, OTP verification, rate limiting, support tickets, promotions, ads, behavior telemetry, price alerts, abandoned carts, reviews, coupons, audit logs, and store settings).
- **Initial Migration SQL:** `drizzle/0000_batch2_durable_schema.sql` (23 tables + unique constraints + hot-path indexes).
- **Category Taxonomy Expansion SQL:** `drizzle/0001_category_expansion.sql` (idempotent backfill normalizing all legacy aliases across `products.category`, `products.sub_category`, `promotions.target_category`, `third_party_ads.target_categories` via `#>> '{}'` text extraction, and `customer_behavior_events.category` into the 12 approved categories without touching `sku`, `price_cents`, `on_hand_quantity`, or `orders`, and without fabricating rows). Verified locally across two consecutive Cloud SQL runs (`Run 1`: 3 stale `customer_behavior_events` rows normalized; `Run 2`: `0` rows modified across all 21 statements).
- **Migration Runner (`src/db/migrate.ts`):**
  - `verifyRequiredSchema()` verifies presence of all 23 tables in `REQUIRED_BATCH2_TABLES`.
  - `runSqlMigrations()` runs idempotent `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, and guarded DML statements inside isolated transactions.
- **Clean-DB CI Isolation (`src/server/batch2Persistence.test.ts`):**
  - `before()` checks `verifyRequiredSchema({ schemaName: 'public' })` before reading any `public.*` baseline snapshot so brand-new empty `postgres:16` CI databases do not fail prior to migrations. When `canCreateSchema` is true, tests execute inside `mevo_test_batch2` and re-run `runSqlMigrations()` to prove SKUs, prices, stock, and orders survive repeated migrations.
- **Least-Privilege Role Safety (`src/server/persistence/seed.ts`):**
  - Runtime application user (`ai_studio_app_user`) does not hold database `CREATE` or `public` schema `CREATE` privileges.
  - `initDurablePersistence()` calls `verifyRequiredSchema()` **first** and skips DDL execution when all 23 tables are already present, preventing `42501 permission denied` failures during normal boot.
  - Schema alterations in production/staging must be applied prior to application rollout using `drizzle-kit push` (configured via `src/db/drizzle.config.ts`) or admin migration tooling (`SQL_ADMIN_USER`).

---

## 3. Non-Destructive Seeding & Fail-Closed Boot

1. **Zero Destructive Overwrites (`seed.ts`):**
   - `store_settings` and `shipping_methods` insert using `ON CONFLICT (...) DO NOTHING`.
   - `staff_members`, `coupons`, `promotions`, `products`, `third_party_ads`, and `reviews` are inserted **only when `COUNT(*) = 0`** on each respective table. Pre-existing `products`, `orders`, `coupons`, and `promotions` rows are never overwritten or truncated.
   - Demo customer, order, abandoned cart, support ticket, and behavior fixture seeding executes **only when `NODE_ENV` is explicitly `development` or `test`** (and when empty).
2. **Fail-Closed Startup Guard (`server.ts`, `seed.ts`):**
   - Outside explicit `NODE_ENV === 'development'` or `'test'` (`production`, `staging`, `preview`, unknown, empty):
     - Missing `SQL_HOST` / `SQL_USER` / `SQL_PASSWORD` / `SQL_DB_NAME` **throws during startup and aborts boot**.
     - Unreachable PostgreSQL or incomplete schema (`< 23` tables) **throws during startup and aborts boot**.
   - `/health` reports `{ status: 'ok', persistence: 'postgresql' | 'memory-fallback', databaseConnected: boolean }` without leaking credentials, hosts, or SQL diagnostics.

---

## 4. Transactional Integrity & Maintenance Jobs

| Mechanism | Table(s) Involved | Concurrency & Failure Guarantee |
|---|---|---|
| **Checkout & Reservation** | `products`, `reservations`, `orders`, `abandoned_carts`, `audit_logs` | Single ACID transaction (`createOrderWithReservationTx`) locking `products` deterministically `ORDER BY id FOR UPDATE` to prevent cross-TX deadlocks and overselling. Any failure rolls back the reservation automatically. |
| **Webhook Processing** | `webhook_idempotency`, `payment_attempts`, `orders`, `reservations`, `stock_movements`, `products`, `audit_logs` | `PostgresWebhookIdempotencyLedger` claims unique `event_key` with 60s `lease_expires_at` + 16-byte `claim_token`; duplicate in-flight requests fail cleanly (`409`); committed keys skip mutation (`200 duplicate: true`); order state transition + stock deduction + payment attempt append run atomically inside `processWebhookTransitionTx`, and `releaseAsync()` cleans up uncommitted failures. |
| **Admin Bootstrap Race** | `admin_bootstrap_config`, `staff_members`, `admin_sessions`, `audit_logs` | Transactional `INSERT ... ON CONFLICT (id) DO NOTHING RETURNING id` ensures two simultaneous first-run setup calls produce strictly one `200` and one `409 Conflict`. |
| **Background Maintenance** | `reservations`, `products`, `abandoned_carts`, `admin_sessions`, `rate_limit_entries` | `seed.ts` runs 30-second maintenance loop (`unref`ed) calling `reapExpiredReservations()` (releasing `ACTIVE` locks past `expires_at` via `FOR UPDATE`) and `sweepAbandonedCarts()`. Expired `admin_sessions` and `rate_limit_entries` are periodically pruned (`purgeExpiredAdminSessionsAsync`, `purgeExpiredRateLimitsAsync`). |
| **POPIA Erasure** | `users`, `orders`, `abandoned_carts`, `price_alerts`, `audit_logs` | Transactional erasure deletes the customer profile, sets `orders.user_id = NULL` (`ON DELETE SET NULL`), anonymizes `customer_email`/`customer_name`/`customer_phone`/`shipping_address` on retained financial orders (`anonymized@mevotech.co.za`), and records a `POPIA_ACCOUNT_DELETED` audit entry. |

---

## 5. Backup, Point-in-Time Recovery (PITR) & Rollback Procedures

1. **Managed Backups & PITR (Production Pre-Launch Requirement):**
   - Enable daily automated Cloud SQL backups with **Point-in-Time Recovery (Write-Ahead Log / WAL archiving)** enabled before launching to customers.
   - Verify backup retention window (>= 30 days recommended for e-commerce / financial tax record compliance).
2. **Pre-Migration Verification:**
   - Capture row-count snapshot of `products`, `orders`, `coupons`, `promotions`, `users`, and `staff_members`.
   - Test additive schema changes first in staging or an isolated test schema (`mevo_test_batch2` in CI) using `src/server/batch2Persistence.test.ts`.
3. **Stale Webhook Lease & Failed Delivery Recovery:**
   - If a worker crashes mid-webhook after acquiring `webhook_idempotency.state = 'CLAIMED'`, the lease expires automatically after `lease_expires_at` (`60 seconds`), allowing the next gateway retry to atomically re-acquire the row (`recoveredStaleLease = true`) without manual DB intervention.
4. **Incident Rollback:**
   - Application rollback: Deploy previous verified container tag (`npm test && npm run lint && npm run build`); additive Batch 2 tables remain backward-compatible.
   - Database rollback: Restore Cloud SQL instance to pre-migration PITR timestamp or snapshot in `hardy-handbook-tmn89` before re-enabling traffic.
