# MEVO TECH — Security Model & Audit Baseline

**Last Reviewed:** `2026-12-26` (Final Batch 1 Documentation Cleanup — Code Baseline `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` / CI `51980686940`; Docs Commit `475254249862dc9831d667a443c61d56e2092b29` / CI `51981600447`)  
**Standards Referenced:** OWASP Top 10, OWASP API Security Top 10 (2023), OWASP ASVS, Firebase Security Rules v2, PCI DSS v4.0.1, POPIA (Act 4 of 2013)

---

## 1. Verified Safeguards Implemented in Source Code

- **Signed Customer & Fail-Closed Admin JWT Authentication (`src/server/api.ts`, `src/server/security.ts`, `src/server/db.ts`):**
  - Unsigned `x-customer-id` and `x-customer-email` header trust fallback **removed** (`getRequesterContext` accepts signed Bearer customer JWTs only; `x-cart-session-id` is limited to anonymous cart correlation).
  - Protected customer routes (`/api/customer/me`, `/orders`, `/export-data`, `/delete-account`, `/profile`, `/favourites/toggle`, `/api/checkout/create-order`, `/api/payments/initiate`, `/api/orders/:reference`, `/api/price-alerts`) enforce verified `Authorization: Bearer <customer-jwt>` and ownership checks (`401` unauthenticated, `403` cross-customer IDOR).
  - Guest order lookup remains isolated to rate-limited `POST /api/orders/lookup` requiring matching `reference` + `email`.
  - **Fail-Closed Admin Authorization (`requireAdmin`, `getOptionalAdminFromBearer`, `verifyAdminToken`, `/api/admin/auth/status`):**
    - `verifyAdminToken()` validates `ADMIN_JWT_SECRET` signature, `tokenType === 'admin'`, `jti` presence, `staffId` presence, absence from in-memory `revokedAdminJtis`, and an unexpired entry in in-memory `activeAdminSessions`.
    - `requireAdmin()` then queries live `db.getStaffMembers().find(s => s.id === decoded.staffId)`:
      - Missing or deleted staff record -> calls `revokeAdminToken(decoded.jti)` and denies with **`401 Unauthorized`**.
      - `staffMember.status !== 'active'` (`'suspended'` or `'inactive'`) -> calls `revokeAdminToken(decoded.jti)` and denies with **`403 Forbidden`**.
      - Role authorization uses **only** live `staffMember.role` (never falls back to JWT `decoded.role`), attaching live `role`, `name`, and `email` to `req.admin`.
    - `getOptionalAdminFromBearer()` and `GET /api/admin/auth/status` enforce the same live `staffMember && staffMember.status === 'active'` check, calling `revokeAdminToken(decoded.jti)` and clearing auth when missing or inactive.
    - `db.authenticateAdmin()` requires a matching `status === 'active'` staff record for both configured `envPasscode` logins and staff credential logins (no synthetic `'staff_owner_claimed'` or `'staff_env_owner'` fallback identities; inactive/suspended records are rejected `403` and logged as `ADMIN_LOGIN_BLOCKED`).
- **Admin Session Revocation (`src/server/security.ts`, `src/server/api.ts`, `src/server/db.ts`):**
  - `activeAdminSessions` (`Map`) and `revokedAdminJtis` (`Set`) store session `jti` revocation state **in process-local memory only** (not durable across restarts or synchronized across multiple server instances).
  - `POST /api/admin/auth/logout` invokes `revokeAdminToken(req.admin.jti)` and logs `ADMIN_LOGOUT`.
  - `POST /api/admin/security/revoke-others` invokes `revokeOtherAdminSessions(req.admin.jti)` and logs `ADMIN_SESSIONS_REVOKED`.
  - `db.updateStaffMember()` (when status changes away from `'active'`) and `db.deleteStaffMember()` invoke `revokeAdminSessionsForStaff(staffId)` immediately, while blocking self-deactivation/self-deletion or demoting/removing the last active `'owner'`.
- **Production & Staging Secret Enforcement (`src/server/security.ts`):**
  - `resolveSigningSecret()` throws on startup in `NODE_ENV === 'production'` or `'staging'` if `JWT_SECRET` or `ADMIN_JWT_SECRET` is missing or shorter than 24 characters (ephemeral CSPRNG fallback strictly outside production/staging).
- **Strict Bcrypt Password Verification (`src/server/security.ts`):**
  - Legacy plaintext comparison fallback **removed**; `verifyPassword()` accepts `$2a$`/`$2b$` bcrypt hashes only.
- **Fail-Closed Payment Webhook Integrity, Process-Local Atomic Idempotency & Live Payment Block (`src/server/payment/*`, `server.ts`, `src/server/api.ts`):**
  - `server.ts` preserves exact raw request bytes (`req.rawBody`) for JSON and `application/x-www-form-urlencoded` webhook verification.
  - `src/server/payment/index.ts` resolves adapters dynamically per request instead of caching import-time env snapshots.
  - All signature comparisons use `crypto.timingSafeEqual` over SHA-256 digests (`timingSafeCompareSecret`).
  - **PayFast / Paystack / Ozow / Payflex / Crypto:** Sorted MD5 params + server-to-server ITN validation outside dev/test sandbox (PayFast), raw-body HMAC-SHA512 (Paystack), SHA-512 `HashCheck` (Ozow), unconditional fail-closed Payflex until merchant spec onboarding, HMAC-SHA256 Crypto webhook verification.
  - **Process-Local Atomic Idempotency (`src/server/payment/idempotency.ts`, `src/server/api.ts`):**
    - `WebhookIdempotencyLedger` maintains an **in-memory** `Map<string, WebhookIdempotencyRecord>` with `public readonly isDurable = false` (not durable across restarts and **not** a cross-instance distributed lock or DB transaction).
    - `claim(key)` synchronously acquires a `'CLAIMED'` record with a 16-byte random `claimToken` before `updateOrderStatus` / `addPaymentAttempt` runs.
    - Concurrent duplicate requests matching `'CLAIMED'` receive **`409 Conflict`** (`{ inProgress: true, retryable: true }`).
    - Already `'PROCESSED'` keys return **`200 OK`** (`{ duplicate: true }`).
    - Only completed outcomes invoke `commit(key, claim.claimToken)`; any uncommitted failure path (`400` currency/amount mismatch hold, `409` invalid order status transition, uncommitted state `409`, or thrown exception) executes `release(key, claim.claimToken)` in `try/finally` so subsequent gateway retries succeed.
  - **Production Live-Payment Restriction (`503`):** Because `webhookIdempotency.isDurable` is `false`, `POST /api/payments/initiate` and `POST /api/payments/:provider/webhook` enforce `if (isProductionMode() && !webhookIdempotency.isDurable)` and fail closed with **`503 Service Unavailable`** outside explicit `NODE_ENV === 'development'` or `'test'` (webhook handler also records a critical `PAYMENT_BLOCKED_NO_DURABLE_STORE` audit log entry).
  - **Honest Refunds:** All 5 adapters return `{ success: false, status: 'FAILED', requiresManualReview: true }`. Admin `/api/admin/payments/:reference/reconcile` rejects `action: 'refund'` (`409`) unless `manualRefundConfirmed: true` and a non-empty `externalReference` are recorded.
- **Fail-Closed Simulation Environment Gate (`src/server/security.ts`, `src/server/api.ts`, `src/components/CheckoutModal.tsx`):**
  - `isDevSimulationEnabled()` returns `true` **only** when `NODE_ENV` is explicitly `'development'` or `'test'` **and** `ALLOW_DEV_SIMULATION === 'true'`. Production, staging, unknown, unset environments, and missing flags fail closed (`403`).
  - `isProductionMode()` returns `true` for every environment other than explicit `'development'` or `'test'`, also blocking `/api/customer/social-login` (`403`) outside explicit dev/test.
  - Checkout UI renders sandbox approval controls strictly when `import.meta.env.DEV && paymentInit?.mode === 'sandbox'`.
- **Environment-Aware HTTP Security Headers & Server Mode (`src/server/securityHeaders.ts`, `src/server/serverMode.ts`, `server.ts`):**
  - Per-request CSPRNG script nonces, `frame-ancestors 'none'` + `X-Frame-Options: DENY` default, exact HTTPS-only `PREVIEW_FRAME_ANCESTORS` (ignoring `Origin`/`Referer`), and Vite dev middleware restricted strictly to `NODE_ENV === 'development'`.
- **Zod Validation, OTP Lockout, Stock Bounds, Error Redaction & OAuth Callback (`src/server/validation.ts`, `src/server/db.ts`, `src/server/api.ts`, `server.ts`):**
  - Zod v4 `safeParse` validation across customer, cart, checkout, payment, and admin mutations (including `active`/`suspended`/`inactive` staff status enum).
  - CSPRNG OTPs (`crypto.randomInt`), internal-only storage, timing-safe check, 5-attempt lockout, and production `verificationCode` omission.
  - `db.reserveStock()` rejects non-integer, zero, negative, or `> 100` quantities; `sendInternalError()` redacts raw exception text outside explicit dev/test; `/auth/callback` `postMessage` origin restricted to `window.location.origin`.
- **Zero-Allowlist Firestore Rules (`firestore.rules`):**
  - Removed **all** hardcoded admin email allowlists (`blacquebeat@gmail.com`, `admin@mevotech.co.za`, `owner@mevotech.co.za`).
  - `isAdmin()` requires `request.auth != null && request.auth.token.admin == true`. Because Firebase Auth `admin` custom claims are **not provisioned** on `hardy-handbook-tmn89`, `isAdmin()` fails closed today.
  - Explicit client deny-all (`allow read, write: if false;`) on `/admins/{adminId}`, `/webhookEvents/{eventId}`, and `/adminSessions/{sessionId}`; single-doc `get` scope on `/test/connection` and `/settings/store`; `isVerifiedUser()` (`email_verified == true`) + exact token email match + strict `hasAll`/`hasOnly` field validation on `/priceAlerts`; collection `list` restricted to `isAdmin()` on `/coupons`; public catalog `read` on `/products`; owner-isolated `read` + admin-only `write` on `/orders` and `/customers`; global default-deny catch-all.
  - **Verification status:** Workspace history records Firebase RPC `DeployRules` execution (`{}`), whereas independent live runtime rule/custom-claim simulation and local offline Java Firestore Emulator tests have **not** been run (no `java` binary in container).

---

## 2. Durable Data & Admin Session Persistence Assessment

### A. Volatile Process-Local Stores (Lost on Restart / Crash / Deploy)
Currently **no durable database is connected** to application CRUD, sessions, or webhook state:
1. **`src/server/db.ts` (all 19 in-memory `Map`/array collections):** Products & stock quantities, orders & status timelines, `paymentAttempts`, customers (bcrypt hashes, OTP codes/attempts, addresses, favourites), reviews, coupons & redemption counts, promo banners, targeted ad offers, support tickets, admin notifications, behavior events, audit logs, `claimedAdminAuth`, `staff` directory (roles & statuses), active carts, `abandonedCarts` & recovery tokens, price alerts, and store settings.
2. **`src/server/security.ts`:** `activeAdminSessions` (`Map`) and `revokedAdminJtis` (`Set`) — non-durable; wiped on restart.
3. **`src/server/payment/idempotency.ts`:** `WebhookIdempotencyLedger` (`records` `Map`, `isDurable = false`) — non-durable; wiped on restart.
4. **`src/server/security.ts` rate limiters:** Process-local `express-rate-limit` `MemoryStore` instances.

### B. State Required to Be Durable Before Launch
1. **Orders, line items, currency/VAT totals, and `paymentAttempts`** (ACID transactions required).
2. **Webhook idempotency ledger (`provider` + `eventKey` unique constraint + claim lease + status)** (required before enabling live payments; enforced via `503` today).
3. **Stock / supplier availability reservations** (atomic check-and-decrement transactions required).
4. **Customer accounts, bcrypt hashes, OTP lockouts, email verification state, and POPIA audit/consent logs.**
5. **Admin `staff` directory (role + status), `claimedAdminAuth`, and admin session `jti` revocation registry.**
6. **Coupons/redemptions, abandoned-cart tokens, price alerts, support tickets, store settings, audit logs, and shared rate-limit counters.**

### C. Operations Unsafe Under Multiple Instances / Horizontal Scaling
- **Checkout & stock reservations (`reserveStock`):** Separate instances oversell concurrently.
- **Payment webhooks (`WebhookIdempotencyLedger`):** Separate in-memory `Map`s do **not** coordinate across instances (live webhooks blocked `503` outside dev/test).
- **Admin session revocation & staff suspension:** Revoking a `jti` or suspending staff on Instance A leaves sibling instances holding stale `activeAdminSessions`/`staff` state.
- **Rate limiting, OTP lockouts & order/coupon mutations:** Distributed requests bypass per-process counters and race shared updates.

### D. Available Persistence Paths & Exact Prerequisites
1. **Configured Firebase Project (`hardy-handbook-tmn89`, Firestore DB `ai-studio-mevotechsouthafr-cab0a735-d175-4f64-8aa9-3145fb9a9021`):** Client startup health check works (`src/lib/firebase.ts`); `firebase-admin ^14.5.0` is installed in `package.json` but unused. Starter Tier IAM limits prevent server-side Firestore writes and minting `request.auth.token.admin == true` custom claims without Cloud Billing + IAM (`roles/datastore.user`, `roles/firebaseauth.admin`).
2. **Managed Cloud SQL / PostgreSQL (Recommended):** Not yet provisioned; strong transactional fit for unique-constraint webhook idempotency, ACID orders, and atomic stock/availability locks.
3. **Managed Redis / Memorystore (Optional Companion):** Recommended for shared multi-instance rate-limit counters and `jti` revocation checks.

---

## 3. Remaining Open Security Findings

| Severity | Finding | Location | Remediation Required |
|---|---|---|---|
| **Critical / High** | Core store entities, admin session JTIs, rate limits, and `WebhookIdempotencyLedger` (`isDurable = false`) are in-memory only; live payments fail closed (`503`) outside dev/test | `src/server/db.ts`, `src/server/security.ts`, `src/server/payment/idempotency.ts`, `src/server/api.ts` | Implement durable transactional DB (Cloud SQL/PostgreSQL or IAM-upgraded Firestore) + unique-constraint webhook idempotency & shared session store in **Batch 2**. |
| **High** | `/api/customer/social-login` is gated off outside explicit dev/test (`403`) rather than wired to server-side ID-token verification | `src/server/api.ts` | Wire cryptographic Firebase/OAuth `verifyIdToken` verification before enabling social sign-in in production. |
| **High** | Firebase Auth `request.auth.token.admin == true` custom claims are **not provisioned** (blocked on Starter Tier IAM/Billing on `hardy-handbook-tmn89`), so direct Firestore client admin access fails closed | `firestore.rules`, `firebase-applet-config.json` | Upgrade Firebase project billing/IAM if client/Admin SDK custom claims are used, or route admin access strictly through authenticated backend APIs over Cloud SQL. |
| **Medium** | Customer auth JWT is stored in browser `localStorage` (`mevo_customer_token_v1`) | `src/services/api.ts` | Migrate to `HttpOnly; Secure; SameSite=Lax/Strict` session cookies in Batch 2. |
| **Low** | `style-src` retains `'unsafe-inline'` for runtime React/Motion/Tailwind styles | `src/server/securityHeaders.ts` | Monitor and tighten if inline style attributes are removed. |
| **Low** | Remaining admin product/banner/ad/settings mutation handlers rely on validation inside `db.ts` rather than Zod route schemas | `src/server/api.ts`, `src/server/db.ts` | Add Zod parity schemas on remaining admin catalog/settings routes during Batch 2. |

---

## 4. Privacy & Data Protection Obligations (POPIA / GDPR)

1. **Cross-Border Transfers (POPIA Section 72):** International dropshipping sends customer name, shipping address, phone, and email outside South Africa; contractual safeguards and privacy notices are required.
2. **Behavioral Profiling & Targeted Ads:** Storefront tracking (`/api/personalization/track`) and targeted partner ads must respect disclosure, opt-out, export, and deletion controls.
3. **Secret Hygiene:** Zero secrets committed to source control; provider keys stay server-side without `VITE_` prefixes.
4. **Supplier Order Integrity Gate:** Supplier order submission is forbidden unless `isPaymentVerifiedForFulfilment(order)` is true alongside verified signature, amount match, currency match, atomic committed idempotency record, and durable payment storage.
