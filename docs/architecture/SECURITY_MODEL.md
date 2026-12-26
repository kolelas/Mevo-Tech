# MEVO TECH — Security Model & Audit Baseline

**Last Reviewed:** `2026-12-26`  
**Standards Referenced:** OWASP Top 10, OWASP API Security Top 10 (2023), OWASP ASVS, Firebase Security Rules v2, POPIA (Act 4 of 2013)

---

## 1. Verified Safeguards Currently Implemented

- **Admin RBAC & Session Revocation (`src/server/api.ts`, `src/server/security.ts`):**
  - Admin routes require `Authorization: Bearer <admin-jwt>` verified against `ADMIN_JWT_SECRET` with `tokenType === 'admin'`, active JTI registry lookup, and live staff suspension check.
  - Logout and `revoke-others` immediately invalidate JTIs server-side.
- **First-Run Admin Bootstrap Gate (`src/server/api.ts`, `src/components/admin/AdminAuthGate.tsx`):**
  - Locks down when `ADMIN_PASSCODE` env var is set or once an owner credential hash has been claimed.
- **Password Hashing:** `bcryptjs` (cost factor 10) for new passwords; `crypto.timingSafeEqual` over SHA-256 digests in `timingSafeCompareSecret`.
- **Rate Limiting (`src/server/security.ts`, `server.ts`):**
  - General API (`600/15m`), Auth (`20/15m`), Checkout (`40/15m`), Email Forms (`5/10m`).
- **CSV Formula Injection Neutralization (`src/utils/adminMetrics.ts`):**
  - `sanitizeCsvCell` prefixes dangerous leading characters (`=`, `+`, `-`, `@`, `\t`, `\r`) and applies RFC-4180 quoting.
- **HTTP Security Headers (`server.ts`):** `helmet` enabled (with iframe/COOP overrides required only for the AI Studio preview shell).
- **Default-Deny Firestore Catch-All (`firestore.rules`):** Unmatched paths deny read/write.
- **Profile Mass-Assignment Filtering (`src/server/security.ts`):** `sanitizeCustomerProfileUpdates` strips `role`, `isPro`, `status`, `restrictionReason`, `id`, `createdAt`, `email`, `authProvider`.

---

## 2. Open Security Findings (Code-Inspected, Not Yet Remediated)

> **Honest Disclosure:** These findings MUST be remediated before production launch.

| Severity | Finding | Location | Remediation Required |
|---|---|---|---|
| **Critical** | Unsigned header-based customer identity spoofing fallback (`x-customer-id`, `x-customer-email`) when no Bearer JWT is sent | `src/server/api.ts` lines 100–112 | Require verified JWT (`verifyCustomerToken`) or signed Firebase ID token (`verifyIdToken`) for all authenticated customer actions & PII reads; never trust client-supplied identity headers. |
| **Critical** | Payment webhooks unconditionally report `isValid: true, signatureVerified: true` in Ozow, Payflex, and Crypto adapters; Paystack bypasses verification when `!isConfigured()` | `src/server/payment/ozow.ts`, `payflex.ts`, `crypto.ts`, `paystack.ts` | Fail closed on missing secrets/signatures; implement raw-body HMAC/SHA-512/Svix verification and PayFast `POST /eng/query/validate` server-to-server check before marking any order `PAID`. |
| **Critical** | Simulation endpoints exposed in main router (`/api/payments/simulate-webhook`, `/api/products/:productId/simulate-price-drop`) | `src/server/api.ts` lines 780, 1452 | Disable or strictly gate behind `NODE_ENV === 'test'` / authenticated admin test flag so external callers cannot spoof paid orders or price drops. |
| **High** | Hardcoded sandbox/fallback secrets in payment adapters (`sk_test_sample`, `testpassphrase`, `sandbox_private_key`, etc.) | `src/server/payment/*.ts`, `src/server/security.ts` | Fail startup or return `503 Gateway Not Configured` in production if real env secrets are absent. |
| **High** | Legacy plaintext password comparison fallback in `verifyPassword` | `src/server/security.ts` line 37 | Remove plaintext fallback once all accounts carry bcrypt hashes. |
| **High** | Permissive Firestore rules: public `list` on `/coupons`, unauthenticated `create` on `/priceAlerts`, hardcoded admin emails | `firestore.rules` lines 26–32, 60–71 | Restrict `/coupons` list, validate schema/types/lengths and auth/rate limits on `/priceAlerts`, move admin roles to custom claims or protected role docs, and lint with `@firebase/eslint-plugin-security-rules`. |
| **High** | Wildcard `postMessage` target origin (`'*'`) in OAuth callback | `server.ts` line 74 | Replace `'*'` with explicit validated `window.location.origin` / configured `APP_URL`. |
| **Medium** | `JWT_SECRET` and `ADMIN_JWT_SECRET` fall back to random per-process bytes; sessions/rate limits stored in memory | `src/server/security.ts` | Require persistent secrets in production (`process.env`) and back session revocation & rate limiting with a durable shared store. |
| **Medium** | `zod` is installed but not wired across request bodies/params | `src/server/api.ts` | Add strict Zod input validation schemas (types, bounds, string lengths, enum allowlists) on all mutating endpoints. |
| **Medium** | `helmet` disables `contentSecurityPolicy` and `xFrameOptions` globally | `server.ts` lines 21–24 | Apply strict CSP/framing policy when `NODE_ENV === 'production'` outside preview iframe. |

---

## 3. Privacy & Data Protection Obligations (POPIA / GDPR)

1. **Cross-Border Transfers (POPIA Section 72):** Dispatching dropshipping orders to international suppliers transmits customer name, shipping address, phone, and email outside South Africa. Document contractual safeguards, privacy notices, and minimal-necessary data sharing.
2. **Behavioral Profiling & Targeted Ads:** Storefront tracking (`/api/personalization/track`) and targeted partner ads must disclose tracking, respect opt-out/consent controls, and support data export/deletion requests.
3. **Secret Hygiene:** Zero credentials committed to source control. All provider API keys and signing secrets must live in server-side environment variables / Secret Manager and never use `VITE_` prefixes.
4. **Supplier Order Integrity Gate:** Supplier order submission is forbidden unless server-verified payment confirmation, amount match, currency match, and idempotency key checks all pass.
