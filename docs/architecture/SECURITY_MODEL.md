# MEVO TECH — Security Model & Audit Baseline

**Last Reviewed:** `2026-12-26` (Batch 1 Final Security Gates — Reviewed Commit `8f170b69c882ca85fb46a09f909c3f18d5f1c626`)  
**Standards Referenced:** OWASP Top 10, OWASP API Security Top 10 (2023), OWASP ASVS, Firebase Security Rules v2, PCI DSS v4.0.1, POPIA (Act 4 of 2013)

---

## 1. Verified Safeguards Currently Implemented

- **Signed Customer & Fail-Closed Admin JWT Authentication (`src/server/api.ts`, `src/server/security.ts`, `src/server/db.ts`):**
  - Unsigned `x-customer-id` and `x-customer-email` header trust fallback **removed**.
  - Protected customer routes (`/api/customer/me`, `/orders`, `/export-data`, `/delete-account`, `/profile`, `/favourites/toggle`, `/api/checkout/create-order`, `/api/payments/initiate`, `/api/orders/:reference`, `/api/price-alerts`) enforce verified `Authorization: Bearer <customer-jwt>` and ownership checks (`401` unauthenticated, `403` cross-customer IDOR).
  - Guest order lookup remains isolated to rate-limited `POST /api/orders/lookup` requiring matching `reference` + `email`.
  - **Fail-Closed Admin Authorization:** `requireAdmin()`, `getOptionalAdminFromBearer()`, `verifyAdminToken()`, and `GET /api/admin/auth/status` enforce signature verification (`ADMIN_JWT_SECRET`), active JTI registry check (`revokedAdminJtis` / `activeAdminSessions`), **and live lookup of an existing `status === 'active'` record in `db.staff`**:
    - Missing or deleted staff records fail closed (`401`), revoking the token immediately.
    - `suspended` or `inactive` staff records fail closed (`403`), revoking the token immediately.
    - Effective permissions **always** come from the current server-side `staffMember.role` (never from stale JWT `decoded.role`).
    - `authenticateAdmin()` refuses synthetic unlinked `'staff_owner_claimed'` / `'staff_env_owner'` fallback logins and requires matching an active staff record in `db.staff`.
    - `logout`, `revoke-others`, `updateStaffMember()` (`suspended`/`inactive`), and `deleteStaffMember()` immediately call `revokeAdminToken()` / `revokeAdminSessionsForStaff()` and block self- or last-owner lockouts cleanly.
- **Production & Staging Secret Enforcement (`src/server/security.ts`):**
  - `JWT_SECRET` and `ADMIN_JWT_SECRET` throw on startup in `NODE_ENV === 'production'` or `'staging'` if missing or shorter than 24 characters (ephemeral CSPRNG fallback strictly outside production/staging).
- **Strict Bcrypt Password Verification (`src/server/security.ts`):**
  - Legacy plaintext comparison fallback **removed**; `verifyPassword()` requires `$2a$`/`$2b$` bcrypt hashes only.
- **Fail-Closed Payment Webhook Integrity & Atomic Idempotency (`src/server/payment/*`, `server.ts`, `src/server/api.ts`):**
  - `server.ts` preserves exact raw request bytes (`req.rawBody`) for JSON and form-urlencoded webhook verification.
  - `src/server/payment/index.ts` resolves adapters dynamically from current environment config instead of caching import-time snapshots.
  - All signature comparisons use `crypto.timingSafeEqual` over SHA-256 digests (`timingSafeCompareSecret`).
  - **PayFast / Paystack / Ozow / Payflex / Crypto:** Deterministic MD5 + remote ITN validation (PayFast), raw-body HMAC-SHA512 (Paystack), SHA-512 `HashCheck` (Ozow), unconditional fail-closed Payflex until merchant spec onboarding, HMAC-SHA256 Crypto webhook verification.
  - **Atomic Idempotency (`src/server/payment/idempotency.ts`):** Replaced split `hasProcessed()` / `markProcessed()` checks with synchronous atomic `claim(provider, eventKey)` -> `commit()` / `release()` lifecycle:
    - Concurrent duplicate events in `CLAIMED` state receive `409 Conflict` (`{ inProgress: true, retryable: true }`), preventing concurrent double stock decrements or duplicate `PaymentAttempt` entries.
    - Uncommitted or recoverable errors (`400` amount/currency hold check failure, `409` invalid transition, unexpected error) execute `release()` inside `try/finally` so subsequent retries are never poisoned or acknowledged prematurely.
    - Only events cleanly reaching `commit()` after `updateOrderStatus` + `addPaymentAttempt` return `200` and reply `{ duplicate: true }` on subsequent replays.
  - **Live Payment Gate Without Durable Store:** Outside explicit `NODE_ENV === 'development'` or `'test'`, `POST /api/payments/initiate` and `POST /api/payments/:provider/webhook` fail closed with **`503 Service Unavailable`** (`PAYMENT_BLOCKED_NO_DURABLE_STORE` audit log) whenever `webhookIdempotency.isDurable === false` (`true` in current Batch 1 architecture). Live payments cannot process until durable unique-constraint storage is wired in Batch 2.
  - **Honest Refunds:** All 5 adapters return `{ success: false, status: 'FAILED', requiresManualReview: true }`. Admin `/api/admin/payments/:reference/reconcile` rejects `action: 'refund'` (`409`) unless `manualRefundConfirmed: true` and non-empty `externalReference` are recorded.
- **Fail-Closed Simulation Environment Gate (`src/server/security.ts`, `src/server/api.ts`, `src/components/CheckoutModal.tsx`):**
  - `isDevSimulationEnabled()` returns `true` **only** when `NODE_ENV` is explicitly `'development'` or `'test'` **and** `ALLOW_DEV_SIMULATION === 'true'`. Production, staging, unknown, unset environments, and missing opt-in flags fail closed (`403`) before auth bypass is possible.
  - `isProductionMode()` fails closed for any environment other than explicit `'development'` or `'test'`.
  - Checkout UI renders sandbox approval controls strictly when `import.meta.env.DEV && paymentInit?.mode === 'sandbox'`.
- **Environment-Aware HTTP Security Headers (`src/server/securityHeaders.ts`, `server.ts`):**
  - Per-request CSPRNG script nonces and strict CSP (`default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, nonce `script-src` without `'unsafe-inline'`/`'unsafe-eval'`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`).
  - Optional preview iframe embedding allows **only** explicit exact `https://` origins in `PREVIEW_FRAME_ANCESTORS`, ignoring `Origin`/`Referer`.
- **Fail-Closed Server Environment Selection (`src/server/serverMode.ts`, `server.ts`):**
  - Vite development middleware mounts **only** when `NODE_ENV` is explicitly `'development'`. All other environments serve built `dist/index.html` or fail fast.
- **Zod Runtime Input Validation, OTP Lockout, Stock Reservation Bounds & Error Redaction (`src/server/validation.ts`, `src/server/db.ts`, `src/server/api.ts`):**
  - Zod v4 `safeParse` validation across customer, cart, checkout, payment, and admin mutations (including `active`/`suspended`/`inactive` staff statuses).
  - CSPRNG OTP generation (`crypto.randomInt`), internal-only storage, timing-safe check, 5-attempt lockout, and production `verificationCode` suppression.
  - `db.reserveStock()` rejects non-integer, zero, negative, or `> 100` quantities.
  - `sendInternalError()` redacts raw internal error messages outside explicit `development`/`test`.
  - `/auth/callback` `postMessage` targetOrigin restricted to `window.location.origin`.
- **Zero-Allowlist Firestore Rules (`firestore.rules`, deployed live via `DeployRules`):**
  - Removed **all** hardcoded admin emails (`blacquebeat@gmail.com`, `admin@mevotech.co.za`, `owner@mevotech.co.za`).
  - `isAdmin()` requires a signed Firebase Auth custom claim (`request.auth != null && request.auth.token.admin == true`), failing closed when IAM/Admin SDK custom-claim minting is unavailable on Starter Tier.
  - Explicit deny-all blocks added for `/admins/{docId}`, `/webhookEvents/{docId}`, and `/adminSessions/{docId}`.
  - `/test/{docId}` scoped strictly to `docId == 'connection'`; `/settings/{settingId}` scoped strictly to `settingId == 'store'`.
  - `/priceAlerts` creation enforces `email_verified == true` alongside exact email match and bounded schema keys; `/coupons/{couponCode}` preserves single-doc `get` while blocking collection `list` for non-admins; `/products` preserves public catalog `read`; `/orders` and `/customers` preserve owner-isolated `read` and admin-only `write`; catch-all denies everything else.

---

## 2. Durable Data & Admin Session Persistence Assessment

### A. Volatile Process-Local Stores (Lost on Server Restart / Crash / Deploy)
Currently **no durable database is wired** to application CRUD or auth state:
1. **`src/server/db.ts` (all 19 in-memory `Map`/array collections):** Products & stock quantities (`stockByProductId`), orders & order status timelines, `paymentAttempts`, customers (bcrypt hashes, OTP codes/attempts, saved addresses, favourites), product reviews, promo coupons & usage counts, promo banners, targeted ad offers, support tickets, admin notifications, behavior events, audit logs, `claimedAdminAuth`, `staff` directory (roles & statuses), active carts, `abandonedCarts` & recovery tokens, price alerts, and store settings.
2. **`src/server/security.ts`:** `activeAdminSessions` (`jti` -> metadata) and `revokedAdminJtis` (revoked tokens/sessions are forgotten upon restart, meaning an unexpired JWT issued prior to restart would not appear in `revokedAdminJtis`, though `db.staff` reset would invalidate unknown staff IDs unless re-seeded).
3. **`src/server/payment/idempotency.ts`:** `WebhookIdempotencyLedger` (`records` `Map`, `isDurable = false`).
4. **Express rate-limiters (`src/server/security.ts`):** Process-local sliding-window memory stores (`MemoryStore`).

### B. Data & State Required to Be Durable Before Launch
1. **Orders, line items, currency/VAT totals, and `paymentAttempts`** (ACID transactions required).
2. **Webhook idempotency ledger (`provider` + `eventKey` unique constraint + claim lease + status)** (must survive restarts so live payments never re-process replays — currently enforced via `503` fail-closed gate until durable).
3. **Stock / supplier availability reservations** (atomic check-and-decrement transactions required).
4. **Customer accounts, bcrypt hashes, OTP attempt counters, email verification state, and POPIA audit/consent records.**
5. **Admin `staff` records (role, `active`/`suspended`/`inactive` status), `claimedAdminAuth` bootstrap hash, and `adminSessions` (`jti`, revocation timestamp, expiry).**
6. **Coupons & atomic redemption counters, abandoned-cart recovery tokens, price alerts, support tickets, store settings, and security audit logs.**
7. **Rate-limit counters** (shared store across instances).

### C. Operations Unsafe Under Multiple Instances / Horizontal Scaling
Running >1 Cloud Run / Node instance with current in-memory state causes split-brain corruption:
- **Checkout & inventory reservation (`reserveStock`)**: Simultaneous buyers hitting different instances oversell the same inventory.
- **Payment webhook delivery (`WebhookIdempotencyLedger`)**: Provider retries or duplicate webhooks routed to Instance B bypass Instance A's in-memory `Map`, risking duplicate payment attempts and state transitions (blocked in prod today via `503`).
- **Admin session revocation (`logout`, `revoke-others`, staff suspension/deletion)**: Revoking a `jti` or suspending a staff account on Instance A leaves Instance B serving stale `staff`/`revokedAdminJtis` copies.
- **Rate limiting & brute-force OTP lockouts**: Attackers distributed across instances bypass per-IP/per-account caps.
- **Order & coupon redemption mutations**: Lost updates and inconsistent customer order lookup responses across instances.

### D. Available Persistence Paths & Exact Prerequisites
1. **Configured Firebase Project (`hardy-handbook-tmn89`, Firestore DB `ai-studio-mevotechsouthafr-cab0a735-d175-4f64-8aa9-3145fb9a9021`):**
   - **Current status:** Client SDK health check works (`src/lib/firebase.ts`); updated zero-allowlist `firestore.rules` deployed cleanly via `DeployRules`. `firebase-admin ^14.5.0` is installed but unused.
   - **Blocking limitation:** Starter Tier IAM restrictions prevent server-side Cloud Run / Admin SDK service accounts from writing Firestore documents or minting `request.auth.token.admin == true` custom claims without upgrading to Cloud Billing (`console.cloud.google.com`) and assigning `roles/datastore.user` + `roles/firebaseauth.admin`.
2. **Managed Cloud SQL / PostgreSQL (Recommended for Transactional Commerce + Idempotency):**
   - **Current status:** Not yet provisioned; requires Cloud SQL instance provisioning + Drizzle/Prisma schema + shared DB connection secret. Strongest fit for unique-constraint webhook idempotency, transactional order + stock/supplier-availability locking, and relational audit trails.
3. **Managed Redis / Memorystore (Optional Companion):**
   - Recommended for multi-instance `express-rate-limit` counters and low-latency JWT `jti` revocation lookups alongside Cloud SQL/Firestore.

---

## 3. Remaining Open Security Findings

| Severity | Finding | Location | Remediation Required |
|---|---|---|---|
| **Critical / High** | Core store entities, admin sessions/JTIs, rate limits, and webhook idempotency ledger remain in-memory (`webhookIdempotency.isDurable === false`); live payments fail closed (`503`) outside dev/test | `src/server/db.ts`, `src/server/security.ts`, `src/server/payment/idempotency.ts`, `src/server/api.ts` | Implement durable transactional DB (Cloud SQL/PostgreSQL or upgraded Firestore with IAM) + unique-constraint webhook idempotency & shared session store in **Batch 2**. |
| **High** | Direct `/api/customer/social-login` is gated off outside explicit dev/test (`403`) rather than wired to server-side Firebase/OAuth `verifyIdToken` verification | `src/server/api.ts` | Wire cryptographic Firebase/OAuth ID token verification before enabling social sign-in in production. |
| **High** | Firebase Auth `request.auth.token.admin == true` custom claims cannot be minted without IAM/Billing upgrade on `hardy-handbook-tmn89`, so direct Firestore client admin access fails closed | `firestore.rules`, `firebase-applet-config.json` | Upgrade Firebase project billing/IAM or migrate admin data access strictly to authenticated backend API routes over Cloud SQL. |
| **Medium** | Customer auth JWT is stored in browser `localStorage` (`mevo_customer_token_v1`) | `src/services/api.ts` | Migrate to `HttpOnly; Secure; SameSite=Lax/Strict` session cookies in Batch 2. |
| **Low** | `style-src` retains `'unsafe-inline'` for runtime React/Motion/Tailwind styles | `src/server/securityHeaders.ts` | Monitor and tighten if styling architecture migrates away from inline style attributes. |
| **Low** | Remaining admin product/banner/ad/settings mutation handlers rely on validation inside `db.ts` rather than Zod route schemas | `src/server/api.ts`, `src/server/db.ts` | Add Zod parity schemas on remaining admin catalog/settings routes during Batch 2. |

---

## 4. Privacy & Data Protection Obligations (POPIA / GDPR)

1. **Cross-Border Transfers (POPIA Section 72):** Dispatching dropshipping orders to international suppliers transmits customer name, shipping address, phone, and email outside South Africa. Document contractual safeguards, privacy notices, and minimal-necessary data sharing.
2. **Behavioral Profiling & Targeted Ads:** Storefront tracking (`/api/personalization/track`) and targeted partner ads must disclose tracking, respect opt-out/consent controls, and support data export/deletion requests.
3. **Secret Hygiene:** Zero credentials committed to source control. All provider API keys and signing secrets must live in server-side environment variables / Secret Manager and never use `VITE_` prefixes.
4. **Supplier Order Integrity Gate:** Supplier order submission is forbidden unless `isPaymentVerifiedForFulfilment(order)` is true alongside verified signature, amount match, currency match, atomic committed idempotency record, and durable payment storage.
