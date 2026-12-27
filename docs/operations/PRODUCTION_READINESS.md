# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-27` (Batch 2 Commit `2b8f49e5` CI Run `#232` **`PASSED`**; Final Node.js & Build-Warning Cleanup Verified Locally; **NOT PRODUCTION READY**)  
**Latest Verified Code Commit SHA (Batch 1 Baseline):** `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` (`https://github.com/kolelas/Mevo-Tech`, branch `main`) — **Code CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51980686940` (`completed`, `success`)  
**Earlier Batch 1 Documentation Commits (`main`):** `475254249862dc9831d667a443c61d56e2092b29` (CI `51981600447`, `success`) -> `813438bdfd4ade737676e3a2d41d33359a95ac49` (CI `51982184618`, `success`)  
**Latest CI-Verified Batch 2 Commit SHA (`main`):** `2b8f49e597a13d0699e0785086c5976861fb2ad5` — **GitHub Actions Run `#232`:** `https://github.com/kolelas/Mevo-Tech/actions/runs/52095517591` (**`completed`, `success`**: install `PASSED`, tests `113/113 PASSED`, lint `PASSED`, build `PASSED`; supersedes `51987242400` and `52094381054`).  
**Final Cleanup Sync Note:** Node.js `22` dependency alignment (`firebase@12.19.0` + `@firebase/app` / `@firebase/app-compat` overrides), Vite `import.meta.dirname` + lazy/Rolldown code splitting, and these doc updates are verified locally in `/app/applet` only (no `.git` directory in container; push & CI confirmation pending external git sync).  
**Overall Verdict:** **NOT PRODUCTION READY — BATCH 2 CI VERIFIED, LIVE LAUNCH & PAYMENT GATES BLOCKED**  
*(GitHub Actions run `#232` verifies Batch 2 code compiles, passes type checks, and passes all 113 automated tests against PostgreSQL 16. **CI verification is NOT production deployment or live-service verification.** Live payment gateways remain fail-closed `503` without verified merchant credentials + `PAYMENTS_LIVE_VERIFIED=true`, international dropship supplier adapters are not yet built, live SMTP/OAuth verification is absent, and operational/regulatory sign-offs remain open.)*

---

## 1. Current Component Status Matrix

| Area | Status | Verified Implementation & Blocking Reason |
|---|---|---|
| **Code-Level Security Remediation (Batch 1)** | **CI-Verified (`51980686940`)** | Fail-closed admin RBAC (`401`/`403`, live `staff.role`, instant `jti` revocation), zero-email-allowlist `firestore.rules`, fail-closed simulation/CSP/server-mode gates, raw-body webhook signature verification. |
| **Durable Persistence (Batch 2 — Cloud SQL PostgreSQL)** | **CI-Verified (`#232` / `52095517591`)** | 23 Drizzle-managed PostgreSQL tables; ACID `FOR UPDATE` checkout/webhook transactions, cross-instance `PostgresWebhookIdempotencyLedger` (`isDurable = true`, `ON CONFLICT DO NOTHING` on both primary & retry paths + `(provider, provider_transaction_id)` lock), shared `admin_sessions`, `PostgresRateLimitStore`, and fail-closed production boot. |
| **12-Category Product Taxonomy & Copy (Batch 2)** | **CI-Verified (`#232` / `52095517591`)** | All 12 approved categories (incl. detailed Studio Audio & Car Audio subcategories), `drizzle/0001_category_expansion.sql` hardened for all legacy aliases with `#>> '{}'` text extraction and proved idempotent across two consecutive Cloud SQL runs (Run 1 normalized 3 stale behavior events; Run 2 updated 0 rows), Zod + `POST`/`PATCH` API validation (`400` on invalid combos), honest empty states, and unsupported blanket claims removed from `categories.ts`, `CategoriesHub.tsx`, and `CategoryPage.tsx`. |
| **Node.js 22 Runtime & Build Hygiene (Batch 2 Cleanup)** | **Verified Locally (Pending Push)** | `engines.node >=22.0.0`, `firebase@^12.19.0`, and `@firebase/app@0.16.2` / `@firebase/app-compat@0.5.18` overrides eliminate all `EBADENGINE` warnings on Node 22. `vite.config.ts` uses `import.meta.dirname` and Rolldown vendor groups + `React.lazy()` route splitting reduce entry chunk from `1,413.75 kB` to `355.82 kB` (zero chunks `> 500 kB`, zero Vite warnings). |
| **Payment Gateways (PayFast, Paystack, Ozow, Payflex, Crypto)** | **FAIL-CLOSED IN PRODUCTION (`503`) — AWAITING CREDENTIALS** | Durable webhook idempotency is in place, **but** live payment initiation & webhooks remain blocked (`503 Service Unavailable`) outside dev/test unless real merchant credentials are configured AND `PAYMENTS_LIVE_VERIFIED === 'true'`. Zero external gateway sandbox/live verifications executed. |
| **Supplier APIs (CJdropshipping, BigBuy)** | **NOT STARTED (Scheduled Batch 3+)** | Intentionally deferred out of Batch 2 scope; **blocked** by external merchant onboarding and credentials (`CJ_ACCESS_TOKEN`, `BIGBUY_API_KEY`). |
| **Customer Accounts, Email Delivery & Social Auth** | **DURABLE FOUNDATIONS ONLY — NOT COMPLETE PROD AUTH** | PostgreSQL persistence, bcrypt hashes, 5-attempt OTP lockouts, and POPIA export/erasure are implemented as durable **foundations**. However, **no SMTP/transactional email provider** is connected for live OTP/receipt delivery, `/api/customer/social-login` fails closed (`403`) outside dev/test pending server-side `verifyIdToken()`, and browser tokens still use `localStorage`. |
| **Firebase (`hardy-handbook-tmn89`)** | **Client Health Probe + Zero-Allowlist Rules; Custom Claims Unprovisioned** | Server data persistence uses Cloud SQL PostgreSQL (`SQL_*`), eliminating runtime reliance on server-side Firestore IAM. `firestore.rules` remains hardened (`request.auth.token.admin == true` fail-closed). |
| **Dependency Vulnerability Audit (`npm audit --omit=dev`)** | **Advisories Open (Unchanged in Batch 2)** | Requires targeted dependency remediation review prior to production exposure. |

---

## 2. Verification Summary (`2026-12-27`)

- **GitHub Actions CI Run `#232` (`52095517591`) on Commit `2b8f49e597a13d0699e0785086c5976861fb2ad5`:**
  - Dependency installation: **PASSED**
  - Automated tests (`postgres:16` service container): **`113 PASSED, 0 FAILED, 0 SKIPPED`**
  - TypeScript check (`tsc --noEmit`): **PASSED**
  - Production build (`vite build`): **PASSED**
- **Final Cleanup Verification (Local `/app/applet`, Node `v22.24.0`, npm `10.9.9`):**
  - Clean `npm ci`, `npm test`, `npm run lint`, and `npm run build` executed with **0 `EBADENGINE` warnings**, **0 Vite `__dirname` warnings**, and **0 bundle-size warnings** (`index-*.js`: `355.82 kB`, `vendor-react-*.js`: `425.65 kB`, `AdminControlCentre-*.js`: `304.22 kB`).
- **Cloud SQL Baseline Integrity:** `products: 6` (identical `sku`, `price_cents`, `on_hand_quantity`), `orders: 3`, `coupons: 4`, `promotions: 1`, `store_settings: 1`, `shipping_methods: 2`.

---

## 3. Remaining Production Blockers (CI ≠ Production Ready)

1. **Unverified External Payment Gateways (`PAYMENTS_LIVE_VERIFIED=false`):** No live/sandbox PayFast ITN remote validation, Paystack live initialization, Ozow One API, Payflex onboarding, or Crypto webhook secrets are verified.
2. **No Connected International Dropshipping Suppliers (Batch 3+):** CJdropshipping / BigBuy adapters, automated supplier dispatch, hybrid FX pricing, and international shipping/tax rules do not exist yet.
3. **Incomplete Production Customer-Account System:** Durable DB foundations exist, **but** live SMTP email delivery for OTPs/receipts is disconnected, `/api/customer/social-login` stays gated `403` pending cryptographic ID-token verification, and browser tokens reside in `localStorage` rather than `HttpOnly; Secure; SameSite=Lax` cookies.
4. **Cloud SQL Operational Tooling & Audits:** Production PITR backups, monitoring alerts, and dependency upgrades addressing `npm audit --omit=dev` advisories must be configured prior to launch.
5. **Final Cleanup Git Sync:** Push the final Node 22 / Vite code-splitting / docs cleanup commit from `/app/applet` to `main` and confirm the replacement GitHub Actions run passes.

---

## Go-Live Gates (Must All Be Green Before Public Launch)

1. Final Batch 2 cleanup committed to `main` and passing `.github/workflows/ci.yml` with the `postgres:16` service container (`npm ci`, `npm test`, `npm run lint`, `npm run build`).
2. Cloud SQL daily automated backups & Point-in-Time Recovery (PITR) enabled in GCP (`hardy-handbook-tmn89`).
3. At least one payment provider verified end-to-end with real merchant credentials (`PAYMENTS_LIVE_VERIFIED=true` explicitly enabled only after verification).
4. At least one international electronics dropshipping supplier adapter connected in Batch 3 and gated by `isPaymentVerifiedForFulfilment()`.
5. Real transactional email delivery verified for OTPs, receipts, and customer notifications, plus server-side OAuth ID-token verification and `HttpOnly` cookie session transport.
6. Dependency audit advisories resolved (`npm audit --omit=dev`) and qualified human sign-off on SARS customs/VAT, ICASA, NRCS, CPA, ECTA Sec 43, and POPIA Section 72.
