# MEVO TECH — Implementation Batch Status

**Last Updated:** `2026-12-27` (Batch 1 CI-Verified; Batch 2 Commit `0e5085ef` CI Run `52094381054` **FAILED**; Follow-Up Fixes Verified Locally Only)  
**Latest Verified Code Commit SHA (Batch 1 Security Gates):** `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` (`https://github.com/kolelas/Mevo-Tech`, branch `main`) — **Code CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51980686940` (`completed`, `success`)  
**Earlier Documentation Commit SHA (`main`):** `475254249862dc9831d667a443c61d56e2092b29` — **Earlier CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51981600447` (`completed`, `success`)  
**Latest Verified Batch 1 Documentation Commit SHA (`main`):** `813438bdfd4ade737676e3a2d41d33359a95ac49` — **Documentation CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51982184618` (`completed`, `success`)  
**Latest Reviewed Batch 2 GitHub Commit (`main`):** `0e5085ef2bf05b42f600210613c897b873f00b9e` — **GitHub Actions CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/52094381054` (**`FAILED`**: dependency install `PASSED`, automated tests `FAILED`, TypeScript check `SKIPPED`, production build `SKIPPED`; earlier lockfile CI run `51987242400` on `63c1a368` is superseded)  
**Workspace Synchronization Status:** Fixes below are implemented and verified **locally** inside `/app/applet` only. Because `/app/applet` contains **no `.git` directory** and GitHub Actions API access returns `403` unauthenticated (`gh` not installed), raw log `52094381054` could not be downloaded and pushing/re-running CI must be performed externally. **Do NOT mark Batch 2 CI green until the replacement GitHub Actions workflow completes successfully.**

---

## Batch 0 — Mandatory Governance, Documentation & Codebase Audit (Completed `2026-12-26`)
- Created initial 7 governance documents under `/docs/`.
- Baseline `npm test` passed `67/67`.

---

## Batch 1 — Reference Governance, Security Remediation & Payment Integrity (CI-Verified `2026-12-26`)
- **Verified Commit Progression:** `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` (CI `51980686940`) -> `475254249862dc9831d667a443c61d56e2092b29` (CI `51981600447`) -> `813438bdfd4ade737676e3a2d41d33359a95ac49` (CI `51982184618`).
- **Scope Completed:** Express raw-body webhook signature verification, timing-safe adapters across 5 SA/Crypto providers, process-local atomic `claim`/`commit`/`release` webhook idempotency, fail-closed simulation/social-login/CSP/server-mode gates, fail-closed admin RBAC & JTI revocation, zero-email-allowlist `firestore.rules`, Zod runtime schemas, CSPRNG OTP lockout, and `npm ci` lockfile stabilization (`99/99` unit tests).

---

## Batch 2 — Durable Database, 12-Category Taxonomy & CI Remediation (Locally Verified; GitHub Actions NOT GREEN)

### 1. Part A: Batch 1 Documentation Alignment
- Aligned `docs/implementation/BATCH_STATUS.md`, `docs/operations/PRODUCTION_READINESS.md`, and `docs/architecture/SECURITY_MODEL.md` to verified Batch 1 code commit `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0`, doc progression `475254249862` -> `813438bdfd4ade`, and CI runs `51980686940` / `51981600447` / `51982184618`.

### 2. Part B–G: Durable PostgreSQL Persistence & Concurrency Implementation
- **Database Schema & Migrations (`src/db/schema.ts`, `src/db/drizzle.config.ts`, `src/db/index.ts`, `src/db/migrate.ts`, `drizzle/0000_batch2_durable_schema.sql`):**
  - 23 durable PostgreSQL tables using Drizzle ORM and SQL migrations, configured exclusively via structured Cloud SQL Object Method parameters (`SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`; zero `DATABASE_URL`).
  - Live Cloud SQL `public` baseline intact (`products: 6`, `orders: 3`, `coupons: 4`, `promotions: 1`, `store_settings: 1`, `shipping_methods: 2`).
- **Least-Privilege Runtime & Non-Destructive Seeding (`src/server/persistence/runtime.ts`, `mappers.ts`, `postgresStore.ts`, `seed.ts`):**
  - `initDurablePersistence()` checks `verifyRequiredSchema()` first so least-privilege `ai_studio_app_user` skips DDL when all 23 tables exist.
  - Seeds reference tables strictly when `COUNT(*) = 0`; limits demo customer/order fixtures strictly to explicit `development`/`test`.
  - Fail-closed startup outside explicit `development`/`test` if PostgreSQL is unconfigured, unreachable, or incomplete.
- **ACID Checkout & Durable Webhook Idempotency (`src/server/payment/idempotency.ts`, `postgresStore.ts`, `api.ts`):**
  - `PostgresWebhookIdempotencyLedger` (`isDurable = true`) backed by unique `webhook_idempotency.event_key` + `idx_webhook_idempotency_provider_event`, 16-byte `claim_token`, and 60s `lease_expires_at` stale-worker takeover.
  - Single ACID transactions for order + stock lock (`createOrderWithReservationTx`, `ORDER BY id FOR UPDATE`) and verified webhook payment + stock deduction (`processWebhookTransitionTx`).
  - Live payments remain fail-closed **`503 Service Unavailable`** outside dev/test unless real merchant credentials are configured AND `PAYMENTS_LIVE_VERIFIED === 'true'`.
- **Durable Admin Sessions, Shared Rate Limiting & Customer Foundations:**
  - `admin_sessions`, atomic one-time `claimAdminBootstrap`, and `PostgresRateLimitStore` (`rate_limit_entries`).
  - Customer-account **foundations** persisted in PostgreSQL (`users`, bcrypt hashes, CSPRNG OTP + 5-attempt lockout, favourites, POPIA export/erasure). *Not yet a complete production customer-account system (no live SMTP email delivery, `/api/customer/social-login` returns `403`, browser tokens stored in `localStorage`).*

### 3. CI Failure Investigation, 12-Category Taxonomy Audit & Unsupported-Claim Cleanup (`2026-12-27`)
- **CI Run `52094381054` Root-Cause Fix (`src/server/batch2Persistence.test.ts`, `src/server/payment/idempotency.ts`):**
  - Static audit of the clean-DB `postgres:16` CI path identified `src/server/batch2Persistence.test.ts:182` calling `readPublicBaseline()` (`SELECT ... FROM public.products`) **before** `initDurablePersistence()` created tables on a fresh empty database (`relation "public.products" does not exist`). Guarded `readPublicBaseline()` behind `verifyRequiredSchema({ schemaName: 'public', pool }).ready`, and added explicit before/after SKU/price/stock/order assertions around re-running `runSqlMigrations({ schemaName: activeSchema })` when `canCreateSchema` is true.
  - Hardened the secondary retry branch in `PostgresWebhookIdempotencyLedger.claimAsync()` (`src/server/payment/idempotency.ts`) to lock by `event_key` **or** `(provider, provider_transaction_id)` and use `ON CONFLICT DO NOTHING` on the retry `INSERT`, eliminating potential concurrent `23505` races on `idx_webhook_idempotency_provider_event`.
  - Note: Raw GitHub Actions log `52094381054` could **not** be retrieved from inside `/app/applet` (`403` unauthenticated; no `gh` CLI). These fixes must be pushed and re-run on GitHub Actions to confirm no separate CI-only error remains.
- **12-Category Taxonomy & Idempotent Migration (`src/data/categories.ts`, `drizzle/0001_category_expansion.sql`, `src/server/categoryTaxonomy.test.ts`):**
  - Verified all 12 approved categories with unique stable IDs/slugs and scoped subcategory IDs (`${categoryId}:${slug}`), complete Studio Audio and Car Audio subcategories, taxonomy-backed admin create/edit dropdowns (resetting incompatible subcategories on parent change), API/Zod rejection (`400`) on invalid categories or mismatched `(category, subCategory)` pairs on both `POST` and `PATCH`, and honest empty states for unpopulated departments.
  - Expanded `drizzle/0001_category_expansion.sql` to cover all legacy aliases from `src/data/categories.ts` using `#>> '{}'` JSONB text extraction. Executed `drizzle/0001_category_expansion.sql` **twice consecutively** against live Cloud SQL `public`: Run 1 normalized `3` stale `customer_behavior_events` rows (`Laptops & Notebooks` -> `Computers & Laptops`); Run 2 updated **`0` rows across all 21 statements**. Verified `products` (`sku`, `price_cents`, `on_hand_quantity`), `orders` (`3`), `coupons` (`4`), and `promotions` (`1`) remained identical.
- **Unsupported Claims Removed (`src/data/categories.ts`, `src/components/CategoriesHub.tsx`, `src/components/CategoryPage.tsx`):**
  - Removed blanket/unverified claims (specific 2-year/3-year warranty durations, stuck-pixel guarantees, carrier band compatibility guarantees, battery-life hour/day guarantees, throughput/speed/cycle ceilings, DAW/vehicle universal compatibility claims, and blanket Sandton warehouse stock badges). Copy is now product-data-dependent and supplier-dependent.

### 4. Verification Status Split (`2026-12-27`)
| Verification Scope | Status | Details |
|---|---|---|
| **Batch 1 Security Gates (GitHub Actions)** | **CI-Verified (`51980686940`)** | Commit `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` passed GitHub Actions. |
| **Batch 1 Docs (GitHub Actions)** | **CI-Verified (`51982184618`)** | Commit `813438bdfd4ade737676e3a2d41d33359a95ac49` passed GitHub Actions. |
| **Batch 2 Commit `0e5085ef` (GitHub Actions)** | **FAILED (`52094381054`)** | Install passed; tests failed; lint & build skipped. Raw log inaccessible (`403`). |
| **Batch 2 Fixes in `/app/applet` (Local)** | **Locally Verified Only** | `npm ci --no-audit --no-fund`: **passed** (`449` pkgs); `npm test`: **`113/113` passed (`0` fail, `0` skipped)**; `npm run lint` (`tsc --noEmit`): **0 errors**; `npm run build` (`vite build`): **passed (`1.00s`)**. Not yet pushed/verified on `postgres:16` CI. |
| **Live Payment Gateways / Suppliers / SMTP** | **Production Blockers** | Payments fail closed `503` (`PAYMENTS_LIVE_VERIFIED=false`); Batch 3 suppliers not started; no live SMTP or OAuth social login verification. |

### 5. Stop Gate & Preserved Scope
- **STOPPED after Batch 2.** No Batch 3 supplier adapters (CJdropshipping/BigBuy), pricing engine, international shipping calculation, or UI redesigns were started.
- **Required Next Step:** Push these `/app/applet` Batch 2 fixes to `https://github.com/kolelas/Mevo-Tech` branch `main`, confirm GitHub Actions `.github/workflows/ci.yml` passes cleanly on fresh `postgres:16`, and review any CI log output if another failure surfaces before authorizing **Batch 3**.
