# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-27` (Batch 2 Commit `0e5085ef` CI Run `52094381054` **FAILED**; Follow-Up Fixes Verified Locally Only; **NOT PRODUCTION READY**)  
**Latest Verified Code Commit SHA (Batch 1 Baseline):** `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` (`https://github.com/kolelas/Mevo-Tech`, branch `main`) — **Code CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51980686940` (`completed`, `success`)  
**Earlier Documentation Commit SHA (`main`):** `475254249862dc9831d667a443c61d56e2092b29` — **Earlier CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51981600447` (`completed`, `success`)  
**Latest Verified Batch 1 Documentation Commit SHA (`main`):** `813438bdfd4ade737676e3a2d41d33359a95ac49` — **Documentation CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51982184618` (`completed`, `success`)  
**Latest Reviewed Batch 2 Commit SHA (`main`):** `0e5085ef2bf05b42f600210613c897b873f00b9e` — **GitHub Actions Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/52094381054` (**`FAILED`**: install `PASSED`, tests `FAILED`, lint `SKIPPED`, build `SKIPPED`; raw log inaccessible `403` from container; earlier lockfile failure `51987242400` superseded).  
**Batch 2 Workspace Synchronization Status:** Follow-up CI, migration, and copy fixes exist **locally** in `/app/applet` only (no `.git` directory in container; push & replacement CI confirmation pending external sync).  
**Overall Verdict:** **NOT PRODUCTION READY — CI NOT GREEN FOR BATCH 2 & LAUNCH / LIVE PAYMENT GATES BLOCKED**  
*(Batch 2 implements durable PostgreSQL persistence across entities, sessions, rate limits, and webhook idempotency, expands the 12-category taxonomy end-to-end, removes unsupported category claims, and fixes the clean-DB CI test bug. However, GitHub Actions CI is not yet green on the updated Batch 2 commit, live payment gateways remain fail-closed `503` without verified merchant credentials + `PAYMENTS_LIVE_VERIFIED=true`, international dropship supplier adapters are not yet built, live SMTP/OAuth verification is absent, and regulatory sign-offs remain open.)*

---

## 1. Current Component Status Matrix

| Area | Status | Verified Implementation & Blocking Reason |
|---|---|---|
| **Code-Level Security Remediation (Batch 1)** | **GitHub Actions CI-Verified (`51980686940`)** | Fail-closed admin RBAC (`401`/`403`, live `staff.role`, instant `jti` revocation), zero-email-allowlist `firestore.rules`, fail-closed simulation/CSP/server-mode gates, raw-body webhook signature verification. |
| **Durable Persistence (Batch 2 — Cloud SQL PostgreSQL)** | **IMPLEMENTED & LOCALLY VERIFIED (CI `52094381054` FAILED)** | 23 Drizzle-managed PostgreSQL tables live in Cloud SQL; ACID `FOR UPDATE` checkout/webhook transactions, cross-instance `PostgresWebhookIdempotencyLedger` (`isDurable = true`, `ON CONFLICT DO NOTHING` on both primary & retry paths + `(provider, provider_transaction_id)` lock), shared `admin_sessions`, `PostgresRateLimitStore`, and fail-closed production boot. Clean-DB test guard added in `batch2Persistence.test.ts` — awaiting push & green CI run on `postgres:16`. |
| **12-Category Product Taxonomy & Copy (Batch 2)** | **IMPLEMENTED & LOCALLY VERIFIED** | All 12 approved categories (incl. detailed Studio Audio & Car Audio subcategories), `drizzle/0001_category_expansion.sql` hardened for all legacy aliases with `#>> '{}'` text extraction and proved idempotent across two consecutive Cloud SQL runs (Run 1 normalized 3 stale behavior events; Run 2 updated 0 rows), Zod + `POST`/`PATCH` API validation (`400` on invalid combos), honest empty states, and unsupported blanket claims removed from `categories.ts`, `CategoriesHub.tsx`, and `CategoryPage.tsx`. |
| **Payment Gateways (PayFast, Paystack, Ozow, Payflex, Crypto)** | **FAIL-CLOSED IN PRODUCTION (`503`) — AWAITING CREDENTIALS** | Durable webhook idempotency is in place, **but** live payment initiation & webhooks remain blocked (`503 Service Unavailable`) outside dev/test unless real merchant credentials are configured AND `PAYMENTS_LIVE_VERIFIED === 'true'`. Zero external gateway sandbox/live verifications executed. |
| **Supplier APIs (CJdropshipping, BigBuy)** | **NOT STARTED (Scheduled Batch 3+)** | Intentionally deferred out of Batch 2 scope; **blocked** by external merchant onboarding and credentials (`CJ_ACCESS_TOKEN`, `BIGBUY_API_KEY`). |
| **Customer Accounts, Email Delivery & Social Auth** | **DURABLE FOUNDATIONS ONLY — NOT COMPLETE PROD AUTH** | PostgreSQL persistence, bcrypt hashes, 5-attempt OTP lockouts, and POPIA export/erasure are implemented as durable **foundations**. However, **no SMTP/transactional email provider** is connected for live OTP/receipt delivery, `/api/customer/social-login` fails closed (`403`) outside dev/test pending server-side `verifyIdToken()`, and browser tokens still use `localStorage`. |
| **Firebase (`hardy-handbook-tmn89`)** | **Client Health Probe + Zero-Allowlist Rules; Custom Claims Unprovisioned** | Server data persistence uses Cloud SQL PostgreSQL (`SQL_*`), eliminating runtime reliance on server-side Firestore IAM. `firestore.rules` remains hardened (`request.auth.token.admin == true` fail-closed). |
| **Dependency Vulnerability Audit (`npm audit --omit=dev`)** | **Advisories Open (Unchanged in Batch 2)** | Reported on existing packages (`vite@8.3.5`, `@grpc/grpc-js`/`firebase`, `drizzle-kit` sub-dependencies, `cross-spawn`). Requires targeted dependency remediation prior to production exposure. |

---

## 2. Implemented & Locally Verified (`2026-12-27`)

- **Clean Build, Type Check & Test Runs (Node `v22.24.0`, npm `10.9.9`):**
  - `npm ci --no-audit --no-fund`: **Passed** (`449` packages, exit `0`).
  - `npm test` (`NODE_ENV=test`): **`113/113` passed (`0` failures, `0` skipped)** across 16 test suites including `src/server/batch2Persistence.test.ts` and `src/server/categoryTaxonomy.test.ts` against live Cloud SQL PostgreSQL.
  - `npm run lint` (`tsc --noEmit`): **Passed (`0` errors)**.
  - `npm run build` (`vite build`): **Passed (`1.00s`)**.
- **Migration Idempotency & Data Preservation Check (`drizzle/0001_category_expansion.sql`):**
  - Executed twice consecutively against live Cloud SQL `public`: Run 1 updated 3 stale `customer_behavior_events` rows (`Laptops & Notebooks` -> `Computers & Laptops`); Run 2 updated **0 rows across all 21 statements**.
  - Verified baseline rows preserved unchanged: `products: 6` (identical `sku`, `price_cents`, `on_hand_quantity`), `orders: 3`, `coupons: 4`, `promotions: 1`, `store_settings: 1`, `shipping_methods: 2`.
- **Clean-DB CI Fix (`src/server/batch2Persistence.test.ts`):**
  - Guarded `readPublicBaseline()` in `before()` with `verifyRequiredSchema({ schemaName: 'public', pool })` so empty `postgres:16` CI databases no longer fail with `relation "public.products" does not exist`. *(Note: Raw GitHub Actions log `52094381054` was inaccessible `403`, so replacement CI confirmation is mandatory after push.)*

---

## 3. Remaining Gaps & Non-Production-Ready Reasons

1. **Batch 2 GitHub Actions CI Not Yet Green:** Commit `0e5085ef` failed run `52094381054`; follow-up fixes exist locally in `/app/applet` only and must be pushed to `main` and pass `.github/workflows/ci.yml` on fresh `postgres:16`.
2. **Unverified External Payment Gateways (`PAYMENTS_LIVE_VERIFIED=false`):** No live/sandbox PayFast ITN remote validation, Paystack live initialization, Ozow One API, Payflex onboarding, or Crypto webhook secrets are verified.
3. **No Connected International Dropshipping Suppliers (Batch 3+):** CJdropshipping / BigBuy adapters, automated supplier dispatch, hybrid FX pricing, and international shipping/tax rules do not exist yet.
4. **Incomplete Production Customer-Account System:** Durable DB foundations exist, **but** live SMTP email delivery for OTPs/receipts is disconnected, `/api/customer/social-login` stays gated `403` pending cryptographic ID-token verification, and browser tokens reside in `localStorage` rather than `HttpOnly; Secure; SameSite=Lax` cookies.
5. **Cloud SQL Operational Tooling & Audits:** Production PITR backups, monitoring alerts, and dependency upgrades addressing `npm audit --omit=dev` advisories must be configured prior to launch.

---

## Go-Live Gates (Must All Be Green Before Public Launch)

1. Batch 2 fixes committed to `main` and passing `.github/workflows/ci.yml` with the `postgres:16` service container (`npm ci`, `npm test`, `npm run lint`, `npm run build`).
2. Cloud SQL daily automated backups & Point-in-Time Recovery (PITR) enabled in GCP (`hardy-handbook-tmn89`).
3. At least one payment provider verified end-to-end with real merchant credentials (`PAYMENTS_LIVE_VERIFIED=true` explicitly enabled only after verification).
4. At least one international electronics dropshipping supplier adapter connected in Batch 3 and gated by `isPaymentVerifiedForFulfilment()`.
5. Real transactional email delivery verified for OTPs, receipts, and customer notifications, plus server-side OAuth ID-token verification and `HttpOnly` cookie session transport.
6. Dependency audit advisories resolved (`npm audit --omit=dev`) and qualified human sign-off on SARS customs/VAT, ICASA, NRCS, CPA, ECTA Sec 43, and POPIA Section 72.
