# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-26` (Batch 1 Final Security Gates & Documentation Correction)  
**Baseline Reviewed Commit:** `8f170b69c882ca85fb46a09f909c3f18d5f1c626`  
**Reviewed CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51979538356` *(passed at reviewed baseline; post-edit commit & CI run pending repository sync because `/app/applet` has no `.git` directory)*  
**Overall Verdict:** **NOT PRODUCTION READY — DEPLOYMENT / LAUNCH GATES BLOCKED**  
*(Batch 1 application-level security remediation is complete and locally verified `99/99`; live payment initiation/webhooks are intentionally disabled `503` outside `development`/`test` until durable transactional persistence and external credentials are in place.)*

---

## 1. Current Component Status Matrix

| Area | Status | Honest Evidence / Blocking Reason |
|---|---|---|
| **Code-Level Security Remediation (Batch 1)** | **Implemented & Locally Tested (`99/99`)** | Fail-closed admin RBAC (missing/deleted/suspended/inactive deny + revoke), zero-allowlist `firestore.rules` (deployed live via `DeployRules`), atomic synchronous webhook idempotency (`claim`/`commit`/`release`), production `503` payment block when non-durable, strict env/simulation/CSP/serverMode gates. |
| **Durable Persistence (`db.ts`, sessions, rate limits, idempotency)** | **BLOCKED — In-Memory Only (`isDurable = false`)** | All 19 entity stores, admin JTIs, rate-limit counters, and `WebhookIdempotencyLedger` reset on restart and are unsafe across multiple instances. Requires Cloud SQL/PostgreSQL or IAM-upgraded Firestore in **Batch 2**. |
| **Payment Gateways (PayFast, Paystack, Ozow, Payflex, Crypto)** | **DISABLED IN PRODUCTION (`503`) / BLOCKED** | Hardened adapters and raw-body HMAC/MD5/SHA-512 checks exist, **but** live initiation & webhooks fail closed `503` whenever `webhookIdempotency.isDurable === false`, and **no live merchant credentials** exist for any gateway. |
| **Supplier APIs (CJdropshipping, BigBuy)** | **NOT STARTED (Scheduled Batch 3+)** | Preserved out of Batch 1 scope; **blocked** by supplier account onboarding & API keys (`CJ_ACCESS_TOKEN`, `BIGBUY_API_KEY`). |
| **Customer Accounts & Email Delivery** | **NOT DURABLE / EMAIL DISCONNECTED** | Customer accounts, bcrypt hashes, OTP attempt counters, carts, and orders sit in volatile memory only. No live SMTP/transactional email provider connected (`EMAIL_PROVIDER`/`EMAIL_API_KEY` absent); social login gated `403` outside dev/test. |
| **Firebase (`hardy-handbook-tmn89` / `ai-studio-mevotechsouthafr-...`)** | **Client Probe + Zero-Allowlist Rules Live; Admin IAM Blocked** | `firestore.rules` updated & deployed via `DeployRules` (`request.auth.token.admin == true` only). Starter Tier prevents `firebase-admin` custom-claim minting & IAM-backed server Firestore writes until Cloud Billing + IAM roles are granted. Offline Java Firestore emulator test unavailable in this container (no `java` binary). |

---

## 2. Implemented and Locally Verified (`2026-12-26`)

- **Clean Dependency Resolution & Tooling Build:** `esbuild ^0.28.0` aligned with `vite@8.3.5`, `npm ci --no-audit --no-fund` clean (`Node v22.24.0`), `npm run lint` (`tsc --noEmit`: `0` errors), and `npm run build` (`vite build`: succeeded).
- **Automated Test Suite (`npm test`, `NODE_ENV=test`):** **`99/99` passed (`0` failures, `0` skipped)**, including 5 new regression tests in `src/server/batch1FinalGates.test.ts`:
  - Admin fail-closed auth: missing, deleted, suspended, inactive, demoted, logout, and `revoke-others` tokens + env passcode guard rejecting nonexistent/inactive staff.
  - Static & policy audit of `firestore.rules`: verifies zero hardcoded email strings remain, custom claim `request.auth.token.admin == true` is required, sensitive admin collections explicitly deny client reads/writes, and cross-customer/privilege fields stay locked.
  - Atomic webhook idempotency unit & HTTP checks: concurrent duplicate webhook bursts receive `409` instead of executing twice, uncommitted failures (`400`/`409`/exception) execute `release()` cleanly for safe retry, restart volatility is proven with a fresh ledger instance, and `production` rejects `/api/payments/initiate` + `/api/payments/:provider/webhook` with `503`.
- **Fail-Closed Server Environment, Security Headers & Simulation Gate (`server.ts`, `serverMode.ts`, `securityHeaders.ts`, `security.ts`):** Vite dev middleware restricted to `NODE_ENV === 'development'`; per-request CSP nonces + strict framing defense; simulation endpoints & unverified social-login closed outside explicit `development`/`test` + `ALLOW_DEV_SIMULATION === 'true'`.

---

## 3. Incomplete & Multi-Instance Risks (Deferred to Batch 2+)

- **Batch 2 — Durable Transactional Storage & Dropshipping Data Model:**
  - Replace all process-local `Map` stores in `src/server/db.ts`, JTI stores in `src/server/security.ts`, rate-limit memory stores, and `WebhookIdempotencyLedger` in `src/server/payment/idempotency.ts` with durable persistent storage (recommended: Cloud SQL/PostgreSQL for ACID stock/availability reservations, unique-constraint webhook idempotency keys, orders, and audit logs; plus Redis or DB-backed shared JTI revocation & rate limiting).
  - Resolve Firebase Starter Tier billing/IAM constraint if Firebase Admin custom claims (`request.auth.token.admin == true`) or Firestore server persistence will be used, or standardize backend auth strictly on API routes + Cloud SQL.
- **Server-Side OAuth / Firebase ID Token Verification & HttpOnly Cookies:** Wire `verifyIdToken` before re-enabling `/api/customer/social-login` and migrate customer bearer storage from `localStorage` to `HttpOnly; Secure; SameSite` cookies.
- **Zod Parity on Remaining Catalog/Settings Routes:** Add Zod schemas to admin product/banner/ad/settings mutation handlers currently validated inside `db.ts`.

---

## 4. Blocked by External Credentials, Billing, or Regulatory Sign-Off

1. **GitHub Commit & Live Replacement CI:** `/app/applet` has no `.git` repository; push local Batch 1 security fixes from `8f170b69c882ca85fb46a09f909c3f18d5f1c626` to `https://github.com/kolelas/Mevo-Tech` (`main`) and verify a green replacement GitHub Actions run.
2. **Firebase Billing / Cloud SQL Provisioning:** Confirm Cloud Billing + IAM (`roles/datastore.user`, `roles/firebaseauth.admin`) on `hardy-handbook-tmn89` **or** provision Cloud SQL PostgreSQL.
3. **Payment Gateway Merchant Credentials:** Live/sandbox keys & onboarding for PayFast, Paystack, Ozow (Payments vs One API decision), Payflex (closed API spec), and Crypto gateway selection + SARB/FSCA compliance review.
4. **Supplier & Transactional Email Credentials:** CJdropshipping (`CJ_ACCESS_TOKEN`), BigBuy (`BIGBUY_API_KEY`), and SMTP/transactional email provider (`EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM`).
5. **Legal & Regulatory Sign-Off:** SARS Customs/Import VAT/Incoterms, ICASA Type Approval, NRCS LOA, CPA, ECTA Sec 43, and POPIA Information Officer / Sec 72 cross-border transfer sign-offs.

---

## Go-Live Gates (Must All Be Green Before Public Launch)

1. Durable transactional storage deployed across restarts and multi-instance scaling (`webhookIdempotency.isDurable === true`), eliminating volatile loss of orders, stock locks, customer accounts, admin sessions, and webhook keys.
2. Pushed Batch 1 + Batch 2 commits passing GitHub Actions CI (`npm ci`, `npm test`, `npm run lint`, `npm run build`).
3. At least one payment provider verified end-to-end against live/sandbox APIs with atomic durable idempotency and verified refund handling.
4. At least one international supplier adapter connected, verified, and bound to `isPaymentVerifiedForFulfilment()`.
5. Real transactional email provider live for customer OTPs, receipts, and order notifications.
6. Qualified human sign-off for SARS, ICASA, NRCS, CPA, ECTA, and POPIA Section 72.
