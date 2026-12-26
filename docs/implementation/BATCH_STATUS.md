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
