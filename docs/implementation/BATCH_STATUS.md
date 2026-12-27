# MEVO TECH — Implementation Batch Status

**Last Updated:** `2026-12-27` (Batch 2 Commit `2b8f49e5` CI Run `#232` **`PASSED`**; Final Node.js & Build-Warning Cleanup Applied & Verified Locally)  
**Latest Verified Code Commit SHA (Batch 1 Security Gates):** `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` (`https://github.com/kolelas/Mevo-Tech`, branch `main`) — **Code CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51980686940` (`completed`, `success`)  
**Earlier Batch 1 Documentation Commits (`main`):** `475254249862dc9831d667a443c61d56e2092b29` (CI `51981600447`, `success`) -> `813438bdfd4ade737676e3a2d41d33359a95ac49` (CI `51982184618`, `success`)  
**Latest CI-Verified Batch 2 Commit (`main`):** `2b8f49e597a13d0699e0785086c5976861fb2ad5` — **GitHub Actions Run `#232`:** `https://github.com/kolelas/Mevo-Tech/actions/runs/52095517591` (**`completed`, `success`**: Dependency install `PASSED`, Automated tests `113 PASSED, 0 FAILED, 0 SKIPPED`, TypeScript check `PASSED`, Production build `PASSED`)  
*(Supersedes earlier failed Batch 2 runs `51987242400` and `52094381054`.)*  
**Final Cleanup Sync Note:** Node.js `EBADENGINE` resolution (`firebase@12.19.0` + `@firebase/app` / `@firebase/app-compat` overrides + `engines.node >=22.0.0`), Vite `import.meta.dirname` + route/vendor code splitting, and these documentation updates are applied and verified locally in `/app/applet`. Because `/app/applet` contains **no `.git` directory**, pushing this final cleanup commit to `main` and confirming its GitHub Actions run must be done externally.

---

## Batch 0 — Mandatory Governance, Documentation & Codebase Audit (Completed `2026-12-26`)
- Created initial 7 governance documents under `/docs/`.
- Baseline `npm test` passed `67/67`.

---

## Batch 1 — Reference Governance, Security Remediation & Payment Integrity (CI-Verified `2026-12-26`)
- **Verified Commit Progression:** `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` (CI `51980686940`) -> `475254249862dc9831d667a443c61d56e2092b29` (CI `51981600447`) -> `813438bdfd4ade737676e3a2d41d33359a95ac49` (CI `51982184618`).
- **Scope Completed:** Express raw-body webhook signature verification, timing-safe adapters across 5 SA/Crypto providers, process-local atomic `claim`/`commit`/`release` webhook idempotency, fail-closed simulation/social-login/CSP/server-mode gates, fail-closed admin RBAC & JTI revocation, zero-email-allowlist `firestore.rules`, Zod runtime schemas, CSPRNG OTP lockout, and `npm ci` lockfile stabilization (`99/99` unit tests).

---

## Batch 2 — Durable Database, 12-Category Taxonomy & CI Remediation (CI-Verified `#232`; Final Cleanup Applied)

### 1. Part A: Batch 1 Documentation Alignment
- Aligned governance docs to verified Batch 1 code commit `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` and CI runs `51980686940` / `51981600447` / `51982184618`.

### 2. Part B–G: Durable PostgreSQL Persistence & Concurrency Implementation (**CI-Verified `#232`**)
- **Database Schema & Migrations (`src/db/schema.ts`, `src/db/drizzle.config.ts`, `src/db/index.ts`, `src/db/migrate.ts`, `drizzle/0000_batch2_durable_schema.sql`):**
  - 23 durable PostgreSQL tables using Drizzle ORM and SQL migrations, configured exclusively via structured Cloud SQL Object Method parameters (`SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`; zero `DATABASE_URL`).
  - Live Cloud SQL `public` baseline intact (`products: 6`, `orders: 3`, `coupons: 4`, `promotions: 1`, `store_settings: 1`, `shipping_methods: 2`).
- **Least-Privilege Runtime & Non-Destructive Seeding (`src/server/persistence/runtime.ts`, `mappers.ts`, `postgresStore.ts`, `seed.ts`):**
  - `initDurablePersistence()` checks `verifyRequiredSchema()` first so least-privilege `ai_studio_app_user` skips DDL when all 23 tables exist.
  - Seeds reference tables strictly when `COUNT(*) = 0`; limits demo customer/order fixtures strictly to explicit `development`/`test`.
  - Fail-closed startup outside explicit `development`/`test` if PostgreSQL is unconfigured, unreachable, or incomplete.
- **ACID Checkout & Durable Webhook Idempotency (`src/server/payment/idempotency.ts`, `postgresStore.ts`, `api.ts`):**
  - `PostgresWebhookIdempotencyLedger` (`isDurable = true`) backed by unique `webhook_idempotency.event_key` + `idx_webhook_idempotency_provider_event`, `(provider, provider_transaction_id)` lock fallback, `ON CONFLICT DO NOTHING` on both primary and retry inserts, 16-byte `claim_token`, and 60s `lease_expires_at` stale-worker takeover.
  - Single ACID transactions for order + stock lock (`createOrderWithReservationTx`, `ORDER BY id FOR UPDATE`) and verified webhook payment + stock deduction (`processWebhookTransitionTx`).
  - Live payments remain fail-closed **`503 Service Unavailable`** outside dev/test unless real merchant credentials are configured AND `PAYMENTS_LIVE_VERIFIED === 'true'`.
- **Durable Admin Sessions, Shared Rate Limiting & Customer Foundations:**
  - `admin_sessions`, atomic one-time `claimAdminBootstrap`, and `PostgresRateLimitStore` (`rate_limit_entries`).
  - Customer-account **foundations** persisted in PostgreSQL (`users`, bcrypt hashes, CSPRNG OTP + 5-attempt lockout, favourites, POPIA export/erasure). *Not yet a complete production customer-account system (no live SMTP email delivery, `/api/customer/social-login` returns `403`, browser tokens stored in `localStorage`).*

### 3. 12-Category Taxonomy, Idempotent Migration & Copy Cleanup (**CI-Verified `#232`**)
- Verified all 12 approved categories with unique stable IDs/slugs and scoped subcategory IDs (`${categoryId}:${slug}`), complete Studio Audio and Car Audio subcategories, taxonomy-backed admin dropdowns (resetting incompatible subcategories on parent change), API/Zod rejection (`400`) on invalid categories or mismatched `(category, subCategory)` pairs on `POST`/`PATCH`, and honest empty states.
- `drizzle/0001_category_expansion.sql` covers all legacy aliases using `#>> '{}'` JSONB text extraction; verified idempotent across two consecutive Cloud SQL runs (Run 1 normalized 3 stale `customer_behavior_events` rows; Run 2 updated `0` rows across all 21 statements; `sku`, `price_cents`, `on_hand_quantity`, and `orders` unchanged).
- Removed unsupported blanket claims (warranty durations, pixel/battery/speed/carrier/DAW/vehicle guarantees, Sandton stock claims) from `src/data/categories.ts`, `src/components/CategoriesHub.tsx`, and `src/components/CategoryPage.tsx`.
- Clean-DB CI guard in `src/server/batch2Persistence.test.ts` verified passing on fresh `postgres:16` in GitHub Actions run `#232` (`52095517591`).

### 4. Final Batch 2 Cleanup — Node.js Compatibility & Build Warnings (`2026-12-27`)
- **Node.js Engine Alignment (`package.json`, `package-lock.json`):**
  - Container runtime is Node `v22.24.0` (npm `10.9.9`), matching `.github/workflows/ci.yml` (`node-version: '22'`) and `firebase-admin@14.5.0` (`>=22`).
  - `firebase@13.2.0` (`@firebase/*`) declared `engines.node >=24.12.0`, triggering `EBADENGINE` warnings on Node 22.
  - Aligned `firebase` to `^12.19.0` (all `@firebase/*` dependencies officially declare `node >=20.0.0`), declared `"engines": { "node": ">=22.0.0" }`, and pinned transitive `@firebase/app: "0.16.2"` and `@firebase/app-compat: "0.5.18"` in `overrides` so `firebase-admin`'s floating `0.x` range no longer resolves Node-24-only releases (`0.16.5` / `0.5.21`). Zero warnings suppressed; clean `npm ci` runs with **0 `EBADENGINE` warnings**.
- **Vite Config & Code Splitting (`vite.config.ts`, `src/App.tsx`):**
  - Replaced `__dirname` with `import.meta.dirname` in `vite.config.ts`, eliminating Vite 8's native config-loader warning.
  - Added `React.lazy()` + `<Suspense>` for `AdminControlCentre`, `CategoryPage`, `CategoriesHub`, `ProductPage`, `CustomerDashboard`, `OrderTrackingView`, `InfoPages`, `CheckoutModal`, and `ProductComparisonModal`.
  - Added Rolldown `build.rolldownOptions.output.codeSplitting.groups` (`vendor-firebase`, `vendor-react`, `vendor-motion`) without raising `chunkSizeWarningLimit`.
  - Reduced entry chunk `index-*.js` from **`1,413.75 kB`** to **`355.82 kB`** (largest chunk `vendor-react-*.js` at `425.65 kB`; `AdminControlCentre-*.js` lazy-loaded at `304.22 kB`). **Zero Vite build warnings.**

### 5. Verification Status Split (`2026-12-27`)
| Verification Scope | Status | Details |
|---|---|---|
| **Batch 1 Security Gates & Docs (GitHub Actions)** | **CI-Verified** | `0d30033f` (`51980686940`), `47525424` (`51981600447`), `813438bd` (`51982184618`) — all `success`. |
| **Batch 2 Core Implementation (GitHub Actions `#232`)** | **CI-Verified (`52095517591`)** | Commit `2b8f49e597a13d0699e0785086c5976861fb2ad5`: install `PASSED`, **`113/113` tests (`0` fail, `0` skipped)**, `tsc --noEmit` `PASSED`, `vite build` `PASSED`. |
| **Batch 2 Final Cleanup (Node 22 + Vite Split + Docs)** | **Verified Locally** | `npm ci`, `npm test`, `npm run lint`, and `npm run build` pass with **0 `EBADENGINE` warnings and 0 Vite warnings**. Push & CI re-run pending external git sync (`/app/applet` has no `.git`). |
| **Production Deployment & Live Services** | **NOT VERIFIED / BLOCKED** | CI verification does **not** constitute production readiness. Live payments (`503`), Batch 3 suppliers, SMTP delivery, OAuth social login, `HttpOnly` cookies, PITR backups, `npm audit`, and regulatory sign-offs remain open. |

### 6. Stop Gate
- **STOPPED after Batch 2 final cleanup.** Do not start Batch 3 without explicit approval.
