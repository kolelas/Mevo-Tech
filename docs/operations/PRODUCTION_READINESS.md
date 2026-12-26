# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-26` (Final Batch 1 Documentation Cleanup)  
**Latest Verified Code Commit SHA:** `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` (`https://github.com/kolelas/Mevo-Tech`, branch `main`) — **Code CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51980686940` (`completed`, `success`)  
**Latest GitHub Documentation Commit SHA:** `475254249862dc9831d667a443c61d56e2092b29` — **Doc CI Run:** `https://github.com/kolelas/Mevo-Tech/actions/runs/51981600447` (`completed`, `success`; subsequent final doc cleanup edits await their own pushed commit & CI run once committed to `main`)  
**Overall Verdict:** **NOT PRODUCTION READY — LAUNCH & LIVE PAYMENT GATES BLOCKED**  
*(Batch 1 application security remediation is committed, CI-verified at `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0`, and locally verified `99/99`; live payment initiation and webhooks remain fail-closed `503` outside `development`/`test` until durable transactional persistence and external credentials are provisioned in Batch 2+.)*

---

## 1. Current Component Status Matrix

| Area | Status | Verified Implementation & Blocking Reason |
|---|---|---|
| **Code-Level Security Remediation (Batch 1)** | **Committed (`0d30033f`), CI-Verified (`51980686940`) & Locally Tested (`99/99`)** | Fail-closed admin RBAC (missing/deleted `401` + suspend/inactive `403`, live `staff.role` precedence, instant `jti` revocation), zero-email-allowlist `firestore.rules`, process-local atomic webhook idempotency (`claim`/`commit`/`release`), production/staging/unknown `503` live-payment block when `isDurable === false`, and fail-closed simulation/CSP/server-mode gates. |
| **Durable Persistence (`src/server/db.ts`, sessions, rate limits, idempotency)** | **NOT DURABLE — Volatile Process-Local Memory Only (`isDurable = false`)** | All 19 entity stores (`db.ts`), `activeAdminSessions`/`revokedAdminJtis` (`security.ts`), `WebhookIdempotencyLedger` (`idempotency.ts`), and `express-rate-limit` `MemoryStore` counters disappear on restart and are **unsafe under multiple instances**. |
| **Payment Gateways (PayFast, Paystack, Ozow, Payflex, Crypto)** | **DISABLED IN PRODUCTION (`503`) / AWAITING DURABLE DB & LIVE CREDENTIALS** | Adapters and raw-body signature verifiers exist, **but** `POST /api/payments/initiate` and `POST /api/payments/:provider/webhook` return `503` outside `development`/`test` while `webhookIdempotency.isDurable === false`; **zero live merchant credentials** or live gateway verifications exist. |
| **Supplier APIs (CJdropshipping, BigBuy)** | **NOT STARTED (Scheduled Batch 3+)** | Intentionally deferred out of Batch 1 scope; **blocked** by external merchant onboarding and credentials (`CJ_ACCESS_TOKEN`, `BIGBUY_API_KEY`). |
| **Customer Accounts & Email Delivery** | **NOT DURABLE / EMAIL DISCONNECTED / SOCIAL LOGIN GATED `403`** | Customer accounts, bcrypt hashes, verification codes/lockouts, carts, and orders reside strictly in process-local memory. No SMTP/transactional email provider is connected; `/api/customer/social-login` fails closed (`403`) in production mode pending server-side ID-token verification. |
| **Firebase (`hardy-handbook-tmn89` / `ai-studio-mevotechsouthafr-...`)** | **Client Health Probe + Zero-Allowlist Rules; Custom Claims NOT Provisioned** | `src/lib/firebase.ts` runs startup health probe only; `firebase-admin` is installed but unused. `firestore.rules` removes all hardcoded emails and requires `request.auth.token.admin == true`, which **fails closed** because Admin custom claims are **not provisioned** (Starter Tier IAM constraint). Container records `DeployRules` (`{}`) success, while independent runtime/offline Java emulator testing has **not** been executed. |

---

## 2. Implemented and Verified (`2026-12-26`)

- **Clean CI & Local Verification (`0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` / CI `51980686940` + Local Container):**
  - `npm test` (`NODE_ENV=test`): **`99/99` passed (`0` failures, `0` skipped)** across 14 registered test files (`batch1FinalGates.test.ts` + all prior Batch 0/1 suites).
  - `npm run lint` (`tsc --noEmit`): **Passed (`0` errors)**.
  - `npm run build` (`vite build`): **Succeeded**.
- **Latest Admin Authorization Corrections (`src/server/api.ts`, `src/server/security.ts`, `src/server/db.ts`, `src/types/index.ts`, `src/server/validation.ts`):**
  - `requireAdmin()`, `getOptionalAdminFromBearer()`, `verifyAdminToken()`, and `GET /api/admin/auth/status` verify signature/tokenType/JTI **and** query the live staff directory (`db.getStaffMembers()`).
  - Missing or deleted staff fail closed (`401`) and revoke the token; `suspended` or `inactive` staff fail closed (`403`) and revoke the token (`status` enum widened to `'active' | 'suspended' | 'inactive'`).
  - Effective permissions always use live `staffMember.role`, never stale JWT `decoded.role`.
  - `authenticateAdmin()` requires a matching `status === 'active'` record in `this.staff` (no synthetic `'staff_owner_claimed'` / `'staff_env_owner'` fallback logins).
  - `POST /api/admin/auth/logout` (`revokeAdminToken`), `POST /api/admin/security/revoke-others` (`revokeOtherAdminSessions`), and `updateStaffMember()`/`deleteStaffMember()` (`revokeAdminSessionsForStaff`) revoke active JTIs immediately while preventing self or last-owner lockouts.
- **Firestore Zero-Email-Allowlist Status (`firestore.rules`):**
  - All hardcoded admin emails (`blacquebeat@gmail.com`, `admin@mevotech.co.za`, `owner@mevotech.co.za`) removed cleanly.
  - `isAdmin()` requires `request.auth != null && request.auth.token.admin == true` (admin custom claims are **not provisioned**, failing closed on Starter Tier).
  - Explicit deny-all client rules on `/admins`, `/webhookEvents`, `/adminSessions`; scoped `/test/connection` and `/settings/store` reads; `email_verified == true` + `hasOnly` field allowlist on `/priceAlerts`.
  - **Evidence boundary:** Workspace records Firebase RPC `DeployRules` completion (`{}`), whereas independent live runtime rule/custom-claim simulation and offline Java Firestore Emulator tests have **not** been executed (no `java` binary in container).
- **Webhook `claim()` / `commit()` / `release()` & Production `503` Gate (`src/server/payment/idempotency.ts`, `src/server/api.ts`):**
  - Webhook handler atomically executes `claim(idempotencyKey)` before order mutations: concurrent in-flight duplicates receive **`409 Conflict`** (`{ inProgress: true, retryable: true }`), committed duplicates receive `200 { duplicate: true }`, and uncommitted failures (`400` currency/amount mismatch hold, `409` invalid transition, `409` uncommitted, or thrown exceptions) call `release()` inside `try/finally` so retries succeed without poisoning keys.
  - **Process-local scope only:** `WebhookIdempotencyLedger` has `isDurable = false` and protects single-process concurrency only — it does **not** provide cross-instance transactional protection.
  - Because `webhookIdempotency.isDurable === false`, `POST /api/payments/initiate` and `POST /api/payments/:provider/webhook` enforce `if (isProductionMode() && !webhookIdempotency.isDurable)` and fail closed with **`503 Service Unavailable`** (also logging critical `PAYMENT_BLOCKED_NO_DURABLE_STORE` audit entries on webhook rejection).

---

## 3. Remaining Persistence & Multi-Instance Limitations (Batch 2+)

1. **Volatile Process-Local Storage:** Server restarts or container redeploys wipe all 19 entity maps in `src/server/db.ts`, `activeAdminSessions`/`revokedAdminJtis`, `WebhookIdempotencyLedger`, and `express-rate-limit` counters.
2. **No Multi-Instance Safety:** Horizontal scaling (>1 instance) breaks stock reservations (`reserveStock`), webhook idempotency (Instance B misses Instance A's in-memory `claim`/`commit`), JWT `jti` revocation / staff suspension sync, OTP lockout counters, and rate limiting.
3. **Server-Side Social Login & Session Cookies:** `/api/customer/social-login` stays gated `403` in production mode pending server-side ID token verification; customer bearer token still uses `localStorage` (`mevo_customer_token_v1`).
4. **Remaining Admin Zod Parity:** `/admin/products*`, `/admin/promotions/banners/:id`, `/admin/ad-offers`, and `/admin/settings` still validate via `db.ts` rather than dedicated Zod route schemas.

---

## 4. Blocked by External Credentials, Billing, or Regulatory Sign-Off

1. **Durable Database Provisioning (Batch 2):** Provision Cloud SQL PostgreSQL (recommended for ACID orders, unique-constraint webhook idempotency, and stock locks) or upgrade `hardy-handbook-tmn89` Cloud Billing + IAM (`roles/datastore.user`, `roles/firebaseauth.admin`) for Firestore + Admin custom claims, plus Redis/Memorystore if shared session/rate-limit caching is needed.
2. **Payment Gateway Merchant Credentials:** Live/sandbox credentials & onboarding for PayFast, Paystack, Ozow, Payflex, and Crypto + SARB/FSCA compliance review.
3. **International Supplier & Email Credentials:** CJdropshipping (`CJ_ACCESS_TOKEN`), BigBuy (`BIGBUY_API_KEY`), and transactional email API/SMTP (`EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM`).
4. **Regulatory & Compliance Sign-Off:** Qualified human review for SARS customs/VAT, ICASA, NRCS, CPA, ECTA Sec 43, and POPIA Section 72 cross-border supplier transfers.

---

## Go-Live Gates (Must All Be Green Before Public Launch)

1. Durable transactional persistence deployed across restarts and multiple instances (`webhookIdempotency.isDurable === true`), eliminating volatile loss of orders, stock locks, customer accounts, admin sessions, and webhook keys.
2. All Batch 2+ commits pushed and green on GitHub Actions CI (`npm ci`, `npm test`, `npm run lint`, `npm run build`).
3. At least one payment provider verified end-to-end with durable cross-instance idempotency and verified refund handling.
4. At least one international supplier adapter connected, verified, and gated by `isPaymentVerifiedForFulfilment()`.
5. Real transactional email delivery verified for OTP codes, receipts, and notifications.
6. Qualified human sign-off on SARS, ICASA, NRCS, CPA, ECTA, and POPIA Section 72.
