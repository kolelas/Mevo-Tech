# MEVO TECH — Implementation Batch Status

**Last Updated:** `2026-12-26`  
**Latest Commit SHA (in this container):** *Unavailable — `/app/applet` has no `.git` repository; verify and commit/push Batch 1 from the connected GitHub repository (`https://github.com/kolelas/Mevo-Tech`, branch `main`, starting docs commit `9368cf00aa8292b144133d4676d345b7641a556b`).*

---

## Batch 0 — Mandatory Governance, Documentation & Codebase Audit (Completed `2026-12-26`)
- Created initial 7 governance documents under `/docs/`.
- No application code modified; baseline `npm test` passed `67/67`.

---

## Batch 1 — Reference Governance, Security Remediation & Payment Integrity (Completed `2026-12-26`)

### 1. References Consulted & Logged
Recorded in `/docs/learning/REFERENCE_CHECK_LOG.md`:
- Express.js 4x (`express ^4.21.2` raw-body `verify` hook)
- Node.js `crypto` (`timingSafeEqual`, HMAC-SHA512, SHA-512, HMAC-SHA256)
- PayFast ITN + REST v1, Paystack REST API, Ozow Payments API (`HashCheck`), Payflex Merchant Portal
- OWASP API Security Top 10 (2023) & ASVS
- Zod `^4.6.7`, Firebase Security Rules v2, Firebase Admin SDK tier constraints

### 2. Files Created / Modified
- **Governance Docs:** Created `/docs/learning/REFERENCE_CHECK_LOG.md`; updated `REFERENCE_LIBRARY.md`, `SECURITY_MODEL.md`, `INTEGRATION_REGISTER.md`, `PRODUCTION_READINESS.md`, `BATCH_STATUS.md`.
- **Server & Security:** `server.ts` (raw-body capture + restricted `/auth/callback` `postMessage` origin), `src/server/security.ts` (prod secret enforcement, removed plaintext password fallback, removed literal Paystack fallback secret, timing-safe MD5/HMAC/Ozow/SHA-256 helpers), `src/server/validation.ts` (new Zod v4 schemas).
- **Payment Integrity:** `src/server/payment/types.ts`, `payfast.ts`, `paystack.ts`, `ozow.ts`, `payflex.ts`, `crypto.ts`, `src/server/payment/idempotency.ts` (new ledger + currency check + fulfilment gate), `src/utils/calculations.ts` (allow `PENDING_PAYMENT -> FULFILMENT_ON_HOLD` on tampered amount/currency webhooks).
- **API, Client & Checkout Safety:** `src/server/api.ts`, `src/services/api.ts`, `src/components/CheckoutModal.tsx`, `firestore.rules`.
- **Tests:** Created `src/server/paymentIntegrity.test.ts` and registered in `package.json` `"test"`.
- **Unchanged / Preserved:** Storefront design, Admin Overview dashboard, `AdminCatalogPanels.tsx` / `AdminProductDetailView.tsx` (preserved pending user decision on earlier revert request), no supplier/pricing/shipping modules started.

### 3. Persistence Review & Migration Path (`src/server/db.ts`)
- **Current state:** All 19 entity stores in `src/server/db.ts` plus `activeAdminSessions`/`revokedAdminJtis` (`security.ts`) and `webhookIdempotency` (`idempotency.ts`) are process-local in-memory `Map`/array structures. **Not durable across restarts or multi-instance Cloud Run scaling.**
- **No second DB introduced** and no destructive migrations performed in Batch 1.
- **Recommended Batch 2 Migration Path:**
  1. Confirm Firebase project billing/IAM tier (Starter Tier blocks IAM-dependent `firebase-admin` Firestore writes) **or** select managed PostgreSQL/Cloud SQL.
  2. Extract a repository interface layer behind `src/server/db.ts` (`IStoreRepository`) covering orders, payment attempts, webhook idempotency keys, products/supplier links, customers, staff, sessions, and audit logs.
  3. Add unique constraints/transactions for order references, stock/availability reservations, and webhook idempotency keys.
  4. Replace domestic Sandton warehouse inventory concepts with supplier-synced dropshipping availability (`SupplierProductLink`, `SupplierOrderFulfilment`) aligned with permanent business rules.

### 4. Verification Results (`2026-12-26`)
- `npm test`: **`75/75` passed (`0` failures)** — includes 67 existing tests + 8 new Batch 1 security/payment/API integration tests.
- `compile_applet` (`vite build`): **Succeeded**.
- `lint_applet` (`tsc --noEmit`): **Succeeded (0 errors)**.

### 5. Bugs Discovered & Fixed During Batch 1 Verification
1. `PayFastProvider.verifyWebhook` previously failed to parse JSON-formatted `rawBody` strings (fixed to parse both JSON and `application/x-www-form-urlencoded`).
2. `canTransitionOrderStatus('PENDING_PAYMENT', 'FULFILMENT_ON_HOLD')` returned `false`, preventing tampered-amount or wrong-currency webhooks from holding unpaid orders (fixed in `src/utils/calculations.ts`).
3. Removed non-existent `'PACKED'` status from `PAYMENT_VERIFIED_STATUSES` in `idempotency.ts` (caught by `tsc --noEmit`).

### 6. Honest Remaining Limitations (Do NOT Start Batch 2 Until Approved)
- **No `.git` repo in this container:** Unable to verify starting SHA `9368cf00aa8292b144133d4676d345b7641a556b` locally or push commits. Sync changes to GitHub repository manually.
- **No live payment gateway credentials:** External live/sandbox verification of PayFast ITN remote POST, Paystack Initialize, Ozow One API/Payments API, Payflex onboarding, and Crypto gateway selection remain open.
- **In-memory persistence:** Server restarts reset orders, users, claimed admin auth, and webhook idempotency keys.
- **Social login:** Direct unverified claims are blocked in production (`403`) until server-side ID token verification is wired.
- **Pending User Decision (Products Page Revert):** `AdminProductDetailView.tsx` remains intact awaiting explicit confirmation.

---

## Batch 1 Final Correction & Verification (Completed Locally `2026-12-26`)

- **Starting/Final Commit SHAs:** *Unavailable inside this container — `/app/applet` contains no `.git` directory (referenced starting commit `9f1446218765cb7de9c7252432b322b2ec3098c3` must be checked and pushed from the connected GitHub repo `https://github.com/kolelas/Mevo-Tech`, branch `main`).*
- **Files Created / Modified:**
  - `src/server/security.ts` (strict explicit `development`/`test` + `ALLOW_DEV_SIMULATION === 'true'` simulation gate; fail-closed `isProductionMode()`; `staging` + `production` secret enforcement)
  - `src/server/securityHeaders.ts` (new Helmet v8 environment-aware CSP with per-request nonces, `frame-ancestors 'none'` + `X-Frame-Options: DENY` default, strict exact HTTPS `PREVIEW_FRAME_ANCESTORS` validator ignoring `Origin`/`Referer`)
  - `server.ts` (wired `createCspNonceMiddleware()` + `createSecurityHeadersMiddleware()` and nonce-tagged `/auth/callback` style/script)
  - `src/server/payment/index.ts` (replaced import-time cached provider singletons with dynamic per-call factories so runtime env vars are always honored)
  - `src/server/payment/payfast.ts` (enforced remote ITN validation outside explicit dev/test sandbox mode)
  - `src/server/api.ts` (accurate fail-closed `403` messages on simulation and unverified social-login routes)
  - `src/server/batch1Verification.test.ts` (new 9-test verification suite)
  - `package.json` (explicit `NODE_ENV=test` in `"test"` script and registered `src/server/batch1Verification.test.ts`)
  - `.github/workflows/ci.yml` (runs `npm test`, `npm run lint`, and `npm run build` on `main` push/PR)
  - `.env.example` (documented `ALLOW_DEV_SIMULATION=false` and `PREVIEW_FRAME_ANCESTORS=`)
  - Docs updated: `REFERENCE_CHECK_LOG.md`, `SECURITY_MODEL.md`, `PRODUCTION_READINESS.md`, `BATCH_STATUS.md`
- **Bug Found & Fixed During Final Verification:**
  - `src/server/payment/index.ts` previously instantiated all 5 payment provider adapters once at module import time, freezing stale `process.env` snapshots (caught by the new currency-mismatch Paystack raw-body webhook test). Converted to factory instantiation.
- **Verification Status:**
  - `npm test`: **Locally Tested — `84/84` passed (`0` failures)** (`NODE_ENV=test`).
  - `npm run lint` (`tsc --noEmit`): **Locally Tested — Passed (`0` errors)**.
  - `npm run build` (`vite build`): **Locally Tested — Succeeded**.
  - **GitHub Actions CI:** Workflow file created (`.github/workflows/ci.yml`); **live run URL pending push** to connected GitHub repository.
  - **External Payment Gateways:** **Awaiting Credentials** (not externally verified).
- **Scope Preserved:** Batch 2 not started; no supplier/pricing/shipping modules, redesigns, or unrelated changes introduced. Storefront, admin overview, and `AdminProductDetailView.tsx` preserved intact.

---

## Batch 1 CI Failure & Server Environment Final Fix (Completed Locally `2026-12-26`)

- **Starting / Final Commit SHAs:** Referenced starting commit `a0cc54845cfe52fabc24f95e322670d024fb659d`. Final commit SHA and push are **unavailable inside this container** because `/app/applet` has no `.git` directory; commit and push from `https://github.com/kolelas/Mevo-Tech` (`main`).
- **Failed CI Run Diagnosed:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51976856508`
  - **Root cause:** `package.json` declared `esbuild: "^0.25.0"`, conflicting with Vite 8's optional peer requirement (`esbuild: "^0.27.0 || ^0.28.0"`) when resolving Vite `8.4.6`, causing `npm install` to exit with `ERESOLVE`.
- **Dependency Resolution Fix:**
  - Updated `devDependencies.esbuild` from `"^0.25.0"` to `"^0.28.0"` (zero downgrades to Vite, React, `@vitejs/plugin-react`, `@tailwindcss/vite`, or TypeScript; no `--force` or `--legacy-peer-deps`).
  - Generated `package-lock.json` cleanly via `npm install --package-lock-only --no-audit --no-fund` (resolved `vite@8.3.5`, `esbuild@0.28.2`, `@vitejs/plugin-react@6.1.2`, `@tailwindcss/vite@4.3.3`, `tsx@4.23.15`, `typescript@7.0.2`).
  - Switched `.github/workflows/ci.yml` dependency installation to `npm ci --no-audit --no-fund`.
  - Note: `@firebase/*` sub-packages from `firebase@^13.2.0` emit non-fatal `EBADENGINE` warnings on Node `v22.24.0` (`>=24.12.0`); left un-downgraded intentionally to avoid unrelated changes.
- **Server Environment Selection Fix:**
  - Created `src/server/serverMode.ts` (`resolveServerMode`, `isViteDevMiddlewareAllowed`, `assertProductionBuildExists`, `configureFrontendServing`).
  - Refactored `server.ts` to export `createApp()`, remove top-level `vite` import, dynamically import `vite` **only** when `NODE_ENV` is explicitly `'development'`, serve built `dist/index.html` for all other environments (`production`, `staging`, `preview`, `test`, unknown, empty, unset), fail loudly if `dist/index.html` is missing, and guard auto-start behind direct-execution check so importing `server.ts` in tests never launches a server.
  - Preserved per-request CSP nonces, strict production script policy, `frame-ancestors 'none'` + `X-Frame-Options: DENY` default, exact HTTPS `PREVIEW_FRAME_ANCESTORS` allowlist, and zero trust in `Origin`/`Referer`.
- **Files Created / Modified:** `package.json`, `package-lock.json` (new), `.github/workflows/ci.yml`, `src/server/serverMode.ts` (new), `src/server/serverMode.test.ts` (new), `server.ts`, `docs/implementation/BATCH_STATUS.md`, `docs/operations/PRODUCTION_READINESS.md`, `docs/architecture/SECURITY_MODEL.md`.
- **Local Verification Results (Node.js `v22.24.0`, npm `10.9.9`):**
  - `npm ci --no-audit --no-fund`: **Passed** (`added 420 packages in 1m`, exit 0, no `--force`/`--legacy-peer-deps`).
  - `npm test` (`NODE_ENV=test`): **Passed — `89/89` (`0` failed, `0` skipped)**.
  - `npm run lint` (`tsc --noEmit`): **Passed — `0` errors**.
  - `npm run build` (`vite build`): **Succeeded**.
- **Replacement GitHub Actions CI Run:** **Pending push** from connected GitHub repository (cannot execute `git push` or retrieve a live Actions run URL from inside this container without `.git`). **Batch 2 remains blocked until pushed CI passes.**

---

## Batch 1 — Documentation Governance & Deep Security Remediation (Completed Locally `2026-12-26`)

- **Governance Audit & Reference Currency Verification:**
  - Verified live accessibility & currency (`2026-12-26`) for Express.js 4.x (`https://expressjs.com/en/4x/api.html`, noting Dec 31, 2027 EOL), Helmet.js (`https://helmetjs.github.io/`), Firebase Firestore Rules (`https://firebase.google.com/docs/firestore/security/get-started`), PCI DSS v4.0.1 (`https://www.pcisecuritystandards.org/`), OWASP Session Management Cheat Sheet, and OWASP Secrets Management Cheat Sheet.
  - Updated `docs/learning/REFERENCE_LIBRARY.md`, `docs/learning/REFERENCE_CHECK_LOG.md`, `docs/architecture/SECURITY_MODEL.md`, `docs/operations/PRODUCTION_READINESS.md`, and `docs/implementation/BATCH_STATUS.md`.
- **Deep Code Hardening Completed (`src/server/validation.ts`, `src/server/db.ts`, `src/server/api.ts`, `src/server/security.ts`):**
  - Expanded Zod runtime schemas across all cart, checkout/reserve, abandoned-cart, coupon, personalization, customer email/profile/favourites/delete, and admin operational routes.
  - Hardened `db.reserveStock()` and `/api/checkout/reserve` against negative/zero/float/oversized quantities (closing negative-quantity `reservedQuantity` manipulation).
  - Hardened customer verification OTPs: CSPRNG `crypto.randomInt(100000, 1000000)`, internal-only storage (never emitted on `CustomerAccount`), constant-time compare (`timingSafeCompareSecret`), 5-attempt lockout, and suppression of `verificationCode` in HTTP JSON outside explicit dev/test.
  - Added unauthenticated registered-email cart spoofing guards on `/api/cart/sync`, `/api/cart/abandon`, and `db.syncCartSession`.
  - Centralized server `500` responses into `sendInternalError()` to redact raw exception messages outside explicit `development`/`test`.
- **New Regression Suite:** Created `src/server/securityRemediation.test.ts` (5 test cases) and registered it in `package.json` `"test"`.
- **Final Container Verification (`2026-12-26`, Node `v22.24.0`):**
  - `npm test`: **`94/94` passed (`0` failures, `0` skipped)**.
  - `npm run lint` (`tsc --noEmit`): **Passed (`0` errors)**.
  - `npm run build` (`vite build`): **Succeeded**.
- **Stop Gate:** Batch 1 is complete in local workspace; **do NOT proceed to Batch 2** until changes are committed/pushed to `https://github.com/kolelas/Mevo-Tech`, CI passes cleanly, and user approves Batch 2 persistence/dropshipping architecture migration.

---

## Batch 1 — Final Security Gates & Documentation Correction (Completed Locally `2026-12-26`)

- **Reviewed Starting Commit SHA:** `8f170b69c882ca85fb46a09f909c3f18d5f1c626`
- **Reviewed Baseline CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51979538356` *(passed at reviewed baseline; post-edit commit SHA and replacement CI run pending manual commit/push because `/app/applet` contains no `.git` repository)*
- **Files Created / Modified:**
  - `src/types/index.ts`, `src/server/validation.ts`: Added `'inactive'` alongside `'active' | 'suspended'` in `StaffMember['status']` and Zod `adminStaffUpdateSchema`.
  - `src/server/security.ts`: Added `revokeAdminSessionsForStaff(staffId)` to immediately invalidate all active JTIs for suspended, deactivated, or deleted staff.
  - `src/server/db.ts`: Removed synthetic unlinked `'staff_owner_claimed'` / `'staff_env_owner'` login fallbacks in `authenticateAdmin()` (requiring an existing `status === 'active'` record in `this.staff`); wired `revokeAdminSessionsForStaff()` on status change / deletion; blocked self/last-owner deactivation cleanly.
  - `src/server/api.ts`: Enforced fail-closed staff lookup & live role resolution in `requireAdmin()`, `getOptionalAdminFromBearer()`, and `GET /api/admin/auth/status`; replaced split webhook idempotency checks with atomic synchronous `claim()` -> mutate -> `commit()` / `try-finally release()`; gated `POST /api/payments/initiate` and `POST /api/payments/:provider/webhook` closed with **`503 Service Unavailable`** outside explicit `development`/`test` while `webhookIdempotency.isDurable === false`.
  - `src/server/payment/idempotency.ts`: Rewrote `WebhookIdempotencyLedger` (`isDurable = false`) around explicit `CLAIMED` / `PROCESSED` records via `claim()`, `commit()`, and `release()`.
  - `firestore.rules`: Removed **all** hardcoded admin email allowlists (`blacquebeat@gmail.com`, `admin@mevotech.co.za`, `owner@mevotech.co.za`), enforced custom-claim-only `request.auth.token.admin == true`, scoped `/test/{docId}` & `/settings/{settingId}`, added explicit deny blocks for `/admins`, `/webhookEvents`, `/adminSessions`, enforced `email_verified == true` + schema `hasOnly` on `/priceAlerts`, and **deployed live** via Firebase RPC `DeployRules` (`{}` success).
  - `src/server/batch1FinalGates.test.ts` & `package.json`: Added 5 regression tests covering admin fail-closed authorization, zero-allowlist Firestore rules, atomic webhook idempotency, concurrent duplicate webhook blocking (`409`), failed-transition retry release, and production `503` live-payment block.
  - `docs/learning/REFERENCE_CHECK_LOG.md`, `docs/architecture/SECURITY_MODEL.md`, `docs/architecture/INTEGRATION_REGISTER.md`, `docs/operations/PRODUCTION_READINESS.md`, `docs/implementation/BATCH_STATUS.md`: Updated governance, persistence assessment, Starter Tier IAM disclosures, and honest production blockers.
- **Verification Results (`2026-12-26`, Node `v22.24.0`):**
  - `npm test` (`NODE_ENV=test`): **`99/99` passed (`0` failures, `0` skipped)**.
  - `npm run lint` (`tsc --noEmit`): **Passed (`0` errors)**.
  - `npm run build` (`vite build`): **Succeeded**.
  - Live `DeployRules` (`firestore.rules`): **Deployed cleanly (`{}`)** *(offline Java emulator unavailable in container due to missing `java` binary)*.
- **Stop Gate:** **STOPPED prior to Batch 2.** No supplier, pricing, shipping modules, or UI redesigns introduced. Deployment & live checkout remain **blocked** until Batch 2 delivers durable transactional persistence and external provider credentials are configured.


