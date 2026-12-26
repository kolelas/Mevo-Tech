# MEVO TECH — Security Model & Audit Baseline

**Last Reviewed:** `2026-12-26` (Post-Batch 1 Remediation)  
**Standards Referenced:** OWASP Top 10, OWASP API Security Top 10 (2023), OWASP ASVS, Firebase Security Rules v2, POPIA (Act 4 of 2013)

---

## 1. Verified Safeguards Currently Implemented

- **Signed Customer & Admin JWT Authentication (`src/server/api.ts`, `src/server/security.ts`):**
  - Unsigned `x-customer-id` and `x-customer-email` header trust fallback **removed** in Batch 1.
  - Protected customer routes (`/api/customer/me`, `/orders`, `/export-data`, `/delete-account`, `/profile`, `/favourites/toggle`, `/api/checkout/create-order`, `/api/payments/initiate`, `/api/orders/:reference`, `/api/price-alerts`) enforce verified `Authorization: Bearer <customer-jwt>` and ownership checks (`401` unauthenticated, `403` cross-customer IDOR).
  - Guest order lookup remains isolated to rate-limited `POST /api/orders/lookup` requiring matching `reference` + `email`.
  - Admin routes require `Authorization: Bearer <admin-jwt>` verified against `ADMIN_JWT_SECRET`, active JTI registry lookup, and live staff suspension check. Logout and `revoke-others` immediately invalidate JTIs server-side.
- **Production & Staging Secret Enforcement (`src/server/security.ts`):**
  - `JWT_SECRET` and `ADMIN_JWT_SECRET` throw on startup in `NODE_ENV === 'production'` or `'staging'` if missing or shorter than 24 characters (ephemeral CSPRNG fallback strictly outside production/staging).
- **Strict Bcrypt Password Verification (`src/server/security.ts`):**
  - Legacy plaintext comparison fallback **removed** in Batch 1; `verifyPassword()` requires `$2a$`/`$2b$` bcrypt hashes only.
- **Fail-Closed Payment Webhook Integrity (`src/server/payment/*`, `server.ts`, `src/server/api.ts`):**
  - `server.ts` preserves exact raw request bytes (`req.rawBody`) for JSON and form-urlencoded webhook verification.
  - `src/server/payment/index.ts` resolves adapters dynamically from current environment config instead of caching import-time snapshots.
  - All signature comparisons use `crypto.timingSafeEqual` over SHA-256 digests (`timingSafeCompareSecret`).
  - **PayFast:** Deterministic alphabetical MD5 signing, fail-closed on missing config/signature, server-to-server `POST /eng/query/validate` enforced outside dev/test sandbox mode.
  - **Paystack:** Removed `!isConfigured()` bypass and literal secret fallback; raw-body HMAC-SHA512 verification.
  - **Ozow:** Replaced unconditional `isValid: true` with fail-closed SHA-512 `HashCheck` verification.
  - **Payflex:** Fails closed unconditionally until official closed merchant signing specification & credentials are provisioned.
  - **Crypto:** Fails closed via HMAC-SHA256 verification against `CRYPTO_WEBHOOK_SECRET`; initiation blocked outside explicit dev/test.
  - **Idempotency & Mismatch Holds (`src/server/payment/idempotency.ts`, `src/utils/calculations.ts`):** Duplicate webhook events return `200 { duplicate: true }` without mutating stock/attempts twice; currency and integer-cent amount mismatches transition orders (including from `PENDING_PAYMENT`) into `FULFILMENT_ON_HOLD`.
  - **Honest Refunds:** All 5 adapters return `{ success: false, status: 'FAILED', requiresManualReview: true }` instead of simulated `COMPLETED` refunds. Admin `/api/admin/payments/:reference/reconcile` rejects `action: 'refund'` (`409`) unless `manualRefundConfirmed: true` and a non-empty `externalReference` are recorded.
- **Fail-Closed Simulation Environment Gate (`src/server/security.ts`, `src/server/api.ts`, `src/components/CheckoutModal.tsx`):**
  - `isDevSimulationEnabled()` returns `true` **only** when `NODE_ENV` is explicitly `'development'` or `'test'` **and** `ALLOW_DEV_SIMULATION === 'true'`. Production, staging, unknown, unset environments, and missing opt-in flags fail closed (`403`) before auth bypass is possible.
  - `isProductionMode()` also fails closed for any environment other than explicit `'development'` or `'test'`, blocking dev defaults and unverified `/api/customer/social-login` in staging, production, unknown, and unset environments.
  - `simulate-price-drop` additionally enforces admin RBAC.
  - Checkout UI renders sandbox approval controls strictly when `import.meta.env.DEV && paymentInit?.mode === 'sandbox'`.
- **Environment-Aware HTTP Security Headers (`src/server/securityHeaders.ts`, `server.ts`):**
  - Replaced globally disabled Helmet CSP/`xFrameOptions` with per-request CSPRNG script nonces and strict CSP (`default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, nonce `script-src` without `'unsafe-inline'`/`'unsafe-eval'`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`).
  - Optional preview iframe embedding allows **only** explicit exact `https://` origins configured in `PREVIEW_FRAME_ANCESTORS` (rejects wildcards, `http://`, paths/queries/credentials, and ignores request `Origin`/`Referer` headers).
  - Relaxed Vite HMR `script-src` applies strictly in explicit `NODE_ENV=development`.
- **Fail-Closed Server Environment Selection (`src/server/serverMode.ts`, `server.ts`):**
  - Vite development middleware is dynamically imported and mounted **only** when `NODE_ENV` is explicitly `'development'`.
  - `production`, `staging`, `preview`, `test`, empty, unset, and all unknown environments strictly serve the built `dist/index.html` static application (or fail loudly with `[STARTUP] Production build missing` instead of falling back to Vite dev middleware).
  - `server.ts` exports `createApp()` and guards auto-start behind direct execution so test imports never launch a server or dev middleware.
- **Zod Runtime Input Validation (`src/server/validation.ts`, `src/server/api.ts`):**
  - Enforced across auth (register, login, verify-email, resend-code, social-login), cart (`/validate`, `/reserve`, `/sync`, `/abandon`, `/send-reminder`), coupons (`/validate`), personalization (`/track`), checkout (`create-order`), payments (`initiate`, `simulate-webhook`), order lookup, customer profile/favourites/deletion, reviews, price alerts, newsletter, contact, and admin routes (bootstrap, login, order updates, inventory adjust, customer status, tickets, coupons, reconcile, staff create/update, password change).
- **OTP Protection & Brute-Force Lockout (`src/server/db.ts`, `src/server/api.ts`):**
  - Customer verification codes generated with CSPRNG `crypto.randomInt(100000, 1000000)`, stored internally rather than on public/returned `CustomerAccount` objects, verified in constant time (`timingSafeCompareSecret`), and locked out after 5 consecutive failed attempts (requiring explicit resend).
  - HTTP JSON `verificationCode` fields on `/api/customer/register` and `/api/customer/resend-code` are omitted whenever `isProductionMode()` is true (`production`, `staging`, unknown, unset).
- **Stock Reservation Quantity Invariant & Cart Spoofing Guards (`src/server/db.ts`, `src/server/api.ts`):**
  - `db.reserveStock()` and `POST /api/checkout/reserve` reject empty items, non-integers, negative/zero quantities, and quantities > 100, preventing negative-quantity `reservedQuantity` manipulation.
  - `POST /api/cart/sync` and `POST /api/cart/abandon` block unauthenticated callers (`403`) from attaching a cart session to an existing registered customer email, and `db.syncCartSession` blocks conflicting `customerId` session hijacks.
- **Sanitized Production 500 Responses (`src/server/api.ts`):**
  - Internal `500` errors route through `sendInternalError()`, returning generic `'Internal server error.'` outside explicit `development`/`test` environments while logging server-side context.
- **OAuth Callback Hardening (`server.ts`):**
  - `/auth/callback` `postMessage` targetOrigin restricted from `'*'` to `window.location.origin`, and inline `<style>`/`<script>` carry the per-request CSP nonce.
- **Rate Limiting (`src/server/security.ts`):**
  - General API (`600/15m`), Auth (`20/15m`), Checkout (`40/15m`), Email Forms (`5/10m`).
- **Firestore Rules Baseline (`firestore.rules`):**
  - Default-deny catch-all; `/coupons` bulk `list` restricted to `isAdmin()`; `/priceAlerts` `create` requires signed-in email match and bounded field lengths.
- **CSV Formula Injection Neutralization (`src/utils/adminMetrics.ts`):** `sanitizeCsvCell` escapes formula prefixes and quotes cells cleanly.
- **Profile Mass-Assignment Filtering (`src/server/security.ts`):** `sanitizeCustomerProfileUpdates` strips privilege/identity fields.

---

## 2. Remaining Open Security Findings

| Severity | Finding | Location | Remediation Required |
|---|---|---|---|
| **High** | Server persistence, session JTI revocation registry, rate-limit counters, and webhook idempotency ledger are still in-memory (lost on restart / horizontal scaling) | `src/server/db.ts`, `src/server/security.ts`, `src/server/payment/idempotency.ts` | Migrate to durable persistent database & shared cache/store in Persistence Batch (Batch 2). |
| **High** | Direct `/api/customer/social-login` is gated off outside explicit dev/test (`403`) rather than wired to server-side Firebase/OAuth `verifyIdToken` verification | `src/server/api.ts` | Wire verified OAuth / Firebase ID token verification before enabling social sign-in in production. |
| **Medium** | `firestore.rules` still includes allowlisted admin emails alongside `request.auth.token.admin == true` | `firestore.rules` lines 28–35 | Remove email allowlist once Firebase Auth custom claims are provisioned. |
| **Medium** | Customer auth JWT is stored in browser `localStorage` (`mevo_customer_token_v1`) | `src/services/api.ts` | Evaluate HttpOnly `Secure` `SameSite=Lax/Strict` session cookies for production hardening. |
| **Low** | `style-src` retains `'unsafe-inline'` for runtime React/Motion/Tailwind styles | `src/server/securityHeaders.ts` | Monitor and tighten if styling architecture migrates away from inline style attributes. |
| **Low** | Remaining admin product/banner/ad/settings mutation handlers (`/admin/products*`, `/admin/promotions/banners/:id`, `/admin/ad-offers`, `/admin/settings`) rely on field validation inside `db.ts` rather than Zod schemas | `src/server/api.ts`, `src/server/db.ts` | Add Zod parity schemas on remaining admin catalog/settings mutation routes during Batch 2. |

---

## 3. Privacy & Data Protection Obligations (POPIA / GDPR)

1. **Cross-Border Transfers (POPIA Section 72):** Dispatching dropshipping orders to international suppliers transmits customer name, shipping address, phone, and email outside South Africa. Document contractual safeguards, privacy notices, and minimal-necessary data sharing.
2. **Behavioral Profiling & Targeted Ads:** Storefront tracking (`/api/personalization/track`) and targeted partner ads must disclose tracking, respect opt-out/consent controls, and support data export/deletion requests.
3. **Secret Hygiene:** Zero credentials committed to source control. All provider API keys and signing secrets must live in server-side environment variables / Secret Manager and never use `VITE_` prefixes.
4. **Supplier Order Integrity Gate:** Supplier order submission is forbidden unless `isPaymentVerifiedForFulfilment(order)` is true alongside verified signature, amount match, currency match, and idempotency key checks.
