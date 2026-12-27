# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-27` (Batch 2 Durable Persistence + 12-Category Expansion + Lockfile Repair Verified Locally; **NOT PRODUCTION READY**)  
**Latest Verified Code Commit SHA (Batch 1 Baseline):** `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` (`https://github.com/kolelas/Mevo-Tech`, branch `main`) — **Code CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51980686940` (`completed`, `success`)  
**Earlier Documentation Commit SHA (`main`):** `475254249862dc9831d667a443c61d56e2092b29` — **Earlier CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51981600447` (`completed`, `success`)  
**Latest Verified Batch 1 Documentation Commit SHA (`main`):** `813438bdfd4ade737676e3a2d41d33359a95ac49` — **Documentation CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51982184618` (`completed`, `success`)  
**Batch 2 Synchronization Status:** Implemented & locally verified in `/app/applet` (no `.git` directory in container; push & replacement CI run for failed workflow `51987242400` pending external commit sync).  
**Overall Verdict:** **NOT PRODUCTION READY — LAUNCH & LIVE PAYMENT GATES BLOCKED**  
*(Batch 2 successfully resolved durable transactional persistence via Cloud SQL PostgreSQL across entities, sessions, rate limits, and webhook idempotency, expanded the 12-category taxonomy end-to-end, and fixed the `npm ci` lockfile mismatch. However, live payment gateways remain fail-closed `503` without verified merchant credentials + `PAYMENTS_LIVE_VERIFIED=true`, international dropship supplier adapters are not yet built, live SMTP/OAuth verification is absent, and regulatory sign-offs remain open.)*

---

## 1. Current Component Status Matrix

| Area | Status | Verified Implementation & Blocking Reason |
|---|---|---|
| **Code-Level Security Remediation (Batch 1)** | **CI-Verified (`51980686940`) & Locally Tested** | Fail-closed admin RBAC (`401`/`403`, live `staff.role`, instant `jti` revocation), zero-email-allowlist `firestore.rules`, fail-closed simulation/CSP/server-mode gates, raw-body webhook signature verification. |
| **Durable Persistence (Batch 2 — Cloud SQL PostgreSQL)** | **IMPLEMENTED & VERIFIED LOCALLY (`113/113` tests)** | 23 Drizzle-managed PostgreSQL tables live in Cloud SQL; ACID `FOR UPDATE` checkout/webhook transactions, cross-instance `PostgresWebhookIdempotencyLedger` (`isDurable = true`, `ON CONFLICT DO NOTHING` covering both unique constraints), shared `admin_sessions`, `PostgresRateLimitStore`, durable bcrypt/OTP/POPIA customer persistence, and fail-closed production boot. *(Awaiting GitHub commit & Batch 2 CI execution.)* |
| **12-Category Product Taxonomy (Batch 2)** | **IMPLEMENTED & VERIFIED LOCALLY** | All 12 approved categories (incl. detailed Studio Audio & Car Audio subcategories), `drizzle/0001_category_expansion.sql` applied cleanly to Cloud SQL, Zod + DB write validation, alias-safe routing, honest empty states for unpopulated categories, and taxonomy-backed admin/storefront UI. |
| **Payment Gateways (PayFast, Paystack, Ozow, Payflex, Crypto)** | **FAIL-CLOSED IN PRODUCTION (`503`) — AWAITING CREDENTIALS** | Durable webhook idempotency is now in place, **but** live payment initiation & webhooks deliberately remain blocked (`503 Service Unavailable`) outside dev/test unless real merchant credentials are configured AND `PAYMENTS_LIVE_VERIFIED === 'true'`. Zero external gateway sandbox/live verifications have been executed. |
| **Supplier APIs (CJdropshipping, BigBuy)** | **NOT STARTED (Scheduled Batch 3+)** | Intentionally deferred out of Batch 2 scope; **blocked** by external merchant onboarding and credentials (`CJ_ACCESS_TOKEN`, `BIGBUY_API_KEY`). Legacy warehouse copy/fields remain until Batch 3 migration. |
| **Customer Accounts, Email Delivery & Social Auth** | **DB DURABLE / EMAIL DISCONNECTED / SOCIAL `403`** | Customer profiles, bcrypt hashes, 5-attempt OTP lockouts, and POPIA export/erasure now persist durably in PostgreSQL. However, **no SMTP/transactional email provider** is connected for OTP/receipt delivery, `/api/customer/social-login` fails closed (`403`) outside dev/test pending server-side `verifyIdToken()`, and tokens still use `localStorage`. |
| **Firebase (`hardy-handbook-tmn89`)** | **Client Health Probe + Zero-Allowlist Rules; Custom Claims Unprovisioned** | Server data persistence now uses Cloud SQL PostgreSQL (`SQL_*`), eliminating runtime reliance on server-side Firestore IAM. `firestore.rules` remains hardened (`request.auth.token.admin == true` fail-closed). |
| **Dependency Vulnerability Audit (`npm audit --omit=dev`)** | **18 Advisories Present (`3 critical, 5 high, 10 moderate`)** | Reported on existing packages (`vite@8.3.5`, `@grpc/grpc-js`/`firebase`, `drizzle-kit` sub-dependencies, `cross-spawn`). Requires targeted lockfile/dependency remediation review before production exposure. |

---

## 2. Implemented & Locally Verified (`2026-12-27`)

- **Clean Build, Type Check & Test Runs (Node `v22.24.0`, npm `10.9.9`):**
  - `npm ci --no-audit --no-fund`: **Passed** (`449` packages) with regenerated `package-lock.json` resolving missing `@esbuild/*@0.25.12` entries.
  - `npm test` (`NODE_ENV=test`): **`113/113` passed (`0` failures, `0` skipped)** across 16 test suites including `src/server/batch2Persistence.test.ts` and `src/server/categoryTaxonomy.test.ts` against live Cloud SQL PostgreSQL (`products: 6`, `orders: 3`, `coupons: 4`, `promotions: 1`, `store_settings: 1`, `shipping_methods: 2` preserved intact).
  - `npm run lint` (`tsc --noEmit`): **Passed (`0` errors)**.
  - `npm run build` (`vite build`): **Succeeded cleanly**.
- **Batch 2 Operational, Taxonomy & Concurrency Guarantees Verified:**
  1. Concurrent first-admin bootstrap race produces strictly one `200` and one `409 Conflict`.
  2. Admin logout (`POST /api/admin/auth/logout`), `revoke-others`, and staff suspension revoke active JWTs across instances via PostgreSQL `admin_sessions`.
  3. Server/pool teardown and reload preserve created products, inventory adjustments, settings, orders, support tickets, and customer profiles.
  4. Mid-transaction failures (`createOrderWithReservationTx`) roll back stock reservations cleanly (`reserved_quantity = 0`, zero orphaned order); 5 concurrent reservations on 2-unit stock allow strictly 2 successes.
  5. Parallel duplicate PayFast webhooks mutate the order strictly once (`PAID`, `paymentAttempts.length = 1`) with zero `23505` errors (`ON CONFLICT DO NOTHING`); subsequent ledger restarts return `DUPLICATE_PROCESSED`; stale 60s leases recover safely; failed processing releases claims cleanly.
  6. Independent Express instances share rate-limit windows via `PostgresRateLimitStore` and fail closed in production without DB.
  7. Customer registration hashes passwords (`$2b$`), locks out after 5 wrong OTPs, persists profile/favourites, exports POPIA JSON, and transactionally erases PII while anonymizing retained orders (`anonymized@mevotech.co.za`).
  8. All 12 approved categories & scoped subcategories enforce Zod/DB validation, reject invalid free-text categories (`400`), canonicalize legacy aliases, preserve `specifications` & `variants` on edit, and return empty `[]` honestly for unpopulated categories.

---

## 3. Remaining Gaps & Non-Production-Ready Reasons

1. **Unverified External Payment Gateways (`PAYMENTS_LIVE_VERIFIED=false`):** No live/sandbox PayFast ITN remote validation, Paystack live initialization, Ozow One API, Payflex onboarding, or Crypto webhook secrets are verified.
2. **No Connected International Dropshipping Suppliers (Batch 3+):** CJdropshipping / BigBuy adapters, automated supplier dispatch, hybrid FX pricing, and international shipping/tax rules do not exist yet.
3. **Disconnected Transactional Email & Social Login:** OTP codes are not yet sent via SMTP/SendGrid/Resend/SES in production, and `/api/customer/social-login` stays gated `403` pending cryptographic ID-token verification.
4. **Browser Token Transport:** Customer/admin tokens in `src/services/api.ts` still use `localStorage` rather than `HttpOnly; Secure; SameSite=Lax` cookies.
5. **Cloud SQL Operational Tooling & Audits:** Production PITR backups, monitoring alerts, and dependency upgrades addressing `npm audit --omit=dev` advisories must be configured prior to launch.
6. **GitHub Push & CI Confirmation:** Batch 2 changes in `/app/applet` need committing/pushing to `https://github.com/kolelas/Mevo-Tech` and passing GitHub Actions CI (`postgres:16` service workflow).

---

## Go-Live Gates (Must All Be Green Before Public Launch)

1. Batch 2 changes committed to `main` and passing `.github/workflows/ci.yml` with the `postgres:16` service container (`npm ci`, `npm test`, `npm run lint`, `npm run build`).
2. Cloud SQL daily automated backups & Point-in-Time Recovery (PITR) enabled in GCP (`hardy-handbook-tmn89`).
3. At least one payment provider verified end-to-end with real merchant credentials (`PAYMENTS_LIVE_VERIFIED=true` explicitly enabled only after verification).
4. At least one international electronics dropshipping supplier adapter connected in Batch 3 and gated by `isPaymentVerifiedForFulfilment()`.
5. Real transactional email delivery verified for OTPs, receipts, and customer notifications, plus server-side OAuth ID-token verification and `HttpOnly` cookie session transport.
6. Dependency audit advisories resolved (`npm audit --omit=dev`) and qualified human sign-off on SARS customs/VAT, ICASA, NRCS, CPA, ECTA Sec 43, and POPIA Section 72.
