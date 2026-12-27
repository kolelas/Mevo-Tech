# MEVO TECH — Security Model & Audit Baseline

**Last Reviewed:** `2026-12-27` (Batch 1 Baseline: Code `0d30033f3232e9b690b79dcf7d3bab6b3f56c0c0` / CI `51980686940`; Batch 1 Docs `813438bdfd4ade737676e3a2d41d33359a95ac49` / CI `51982184618`; Batch 2 Commit `0e5085ef` CI `52094381054` **FAILED** — Follow-Up Fixes Verified Locally Only)  
**Standards Referenced:** OWASP Top 10, OWASP API Security Top 10 (2023), OWASP ASVS, Firebase Security Rules v2, PCI DSS v4.0.1, POPIA (Act 4 of 2013)

---

## 1. Verified Safeguards Implemented in Source Code

- **Signed Customer & Fail-Closed Admin JWT Authentication (`src/server/api.ts`, `src/server/security.ts`, `src/server/persistence/postgresStore.ts`):**
  - Unsigned `x-customer-id` and `x-customer-email` header trust fallback removed; `getRequesterContext` accepts verified Bearer customer JWTs only (`x-cart-session-id` strictly limited to guest cart correlation).
  - Protected customer routes enforce verified `Authorization: Bearer <customer-jwt>` and ownership checks (`401` unauthenticated, `403` cross-customer IDOR).
  - **Fail-Closed Admin Authorization & Durable Session Registry (`admin_sessions`, `staff_members`):**
    - When durable PostgreSQL is active, `signAdminTokenAsync()` persists `jti`, `staff_id`, `role`, and `expires_at` in PostgreSQL `admin_sessions`; `verifyAdminTokenAsync()` checks JWT signature (`ADMIN_JWT_SECRET`), `tokenType === 'admin'`, `revoked_at IS NULL`, and `expires_at > NOW()` directly against PostgreSQL so revocations propagate across all server instances.
    - `requireAdmin()`, `getOptionalAdminFromBearer()`, and `GET /api/admin/auth/status` query live `pgStore.getStaffMembers()` (or `db` in non-DB tests): missing/deleted staff -> revoke `jti` + **`401 Unauthorized`**; `suspended` / `inactive` staff -> revoke `jti` + **`403 Forbidden`**; effective permissions use live `staffMember.role` only.
    - `claimAdminBootstrap()` uses a single ACID transaction with `INSERT INTO admin_bootstrap_config ... ON CONFLICT (id) DO NOTHING RETURNING id` so concurrent first-run claim attempts produce strictly one winner (`200`) and fail subsequent/concurrent callers (`409 Conflict`).
    - `POST /api/admin/auth/logout`, `POST /api/admin/security/revoke-others`, and staff suspension/deletion revoke JTIs in `admin_sessions` immediately across instances.
- **Shared PostgreSQL Rate Limiting (`rate_limit_entries` / `PostgresRateLimitStore` in `src/server/security.ts`):**
  - Custom `express-rate-limit` store executes atomic `INSERT ... ON CONFLICT (key) DO UPDATE` fixed-window counters in PostgreSQL so auth, checkout, webhook, and API limits hold across independent server instances.
  - Configured with fail-closed behavior (`strictFailClosed`) once durable persistence is active or invoked directly outside dev/test.
- **Fail-Closed Production Startup & Secret Enforcement (`server.ts`, `src/server/persistence/seed.ts`, `src/server/security.ts`):**
  - `resolveSigningSecret()` throws outside dev/test if `JWT_SECRET` or `ADMIN_JWT_SECRET` is missing or `< 24` chars.
  - Outside explicit `NODE_ENV === 'development'` or `'test'`, `initDurablePersistence()` aborts server startup if `SQL_HOST`/`SQL_USER`/`SQL_PASSWORD`/`SQL_DB_NAME` are missing, unreachable, or missing any of the 23 required schema tables.
- **Durable Webhook Idempotency & Live-Payment Gate (`src/server/payment/idempotency.ts`, `src/server/api.ts`, `src/server/persistence/postgresStore.ts`):**
  - `server.ts` preserves exact raw bytes (`req.rawBody`) for JSON and `application/x-www-form-urlencoded` webhooks.
  - `PostgresWebhookIdempotencyLedger` (`isDurable = true`) coordinates across instances via `webhook_idempotency(event_key UNIQUE)` and `idx_webhook_idempotency_provider_event` with `claimAsync()` (`ON CONFLICT DO NOTHING` on both primary and retry inserts, `(provider, provider_transaction_id)` lock fallback, 16-byte `claimToken`, and 60s `lease_expires_at` stale-worker takeover), `commitAsync()`, and `releaseAsync()`.
  - Concurrent in-flight duplicates receive **`409 Conflict`**; already committed keys receive **`200 { duplicate: true }`** without re-mutating state; uncommitted errors (`400` currency/amount mismatch hold, `409` invalid transition, exceptions) release the claim cleanly in `try/finally`.
  - Confirmed webhooks execute `processWebhookTransitionTx()` inside one PostgreSQL `FOR UPDATE` ACID transaction (order state update, `payment_attempts` insert, `on_hand_quantity`/`reserved_quantity` deduction, `stock_movements`, `reservations` `CONVERTED`, `audit_logs`).
  - **Live Payment Safety Preserved (`503`):** Even with durable PostgreSQL active, `POST /api/payments/initiate` and `POST /api/payments/:provider/webhook` enforce `if (isProductionMode() && (!isLedgerDurable || !isLivePaymentGatewayVerified()))` and fail closed with **`503 Service Unavailable`** unless real merchant credentials are configured AND `PAYMENTS_LIVE_VERIFIED === 'true'` is explicitly set.
  - **Honest Refunds:** All 5 payment adapters return `{ success: false, status: 'FAILED', requiresManualReview: true }`; `/api/admin/payments/:reference/reconcile` rejects `refund` (`409`) without `manualRefundConfirmed: true` and an external refund reference.
- **Durable Customer-Account Foundations, Bcrypt, OTP Lockout & POPIA Erasure (`postgresStore.ts`, `src/server/api.ts`):**
  - Customer registration, email OTPs (`crypto.randomInt`, 5-attempt lockout, timing-safe comparison), bcrypt `$2a$`/`$2b$` verification (zero plaintext fallback), profile updates (sanitized against `role`/`status` mass-assignment), and favourites persist in PostgreSQL `users` as durable **foundations** (not yet a complete production customer-account system: no live SMTP email delivery, social login `403`, and browser tokens in `localStorage`).
  - POPIA export (`GET /api/customer/export-data`) returns sanitized PII (`passwordHash` and OTP columns redacted in `mapUserRow`), and POPIA erasure (`POST /api/customer/delete-account`) transactionally deletes the `users` row, clears `orders.user_id` (`ON DELETE SET NULL`), scrubs shipping/customer PII to `'anonymized@mevotech.co.za'` / `'[Deleted User / POPIA Purge]'`, clears `abandoned_carts` and `price_alerts`, and logs `POPIA_ACCOUNT_DELETED`.
- **Fail-Closed Simulation, Server Mode & Security Headers (`src/server/securityHeaders.ts`, `src/server/serverMode.ts`):**
  - `isDevSimulationEnabled()` requires explicit `NODE_ENV` `'development'`/`'test'` AND `ALLOW_DEV_SIMULATION === 'true'`.
  - `/api/customer/social-login` fails closed (`403`) outside dev/test.
  - Vite dev middleware runs strictly in `NODE_ENV === 'development'`; per-request CSPRNG CSP nonces, `frame-ancestors 'none'` / exact HTTPS `PREVIEW_FRAME_ANCESTORS` allowlist, and `sendInternalError()` error redaction outside dev/test remain intact.
- **Zero-Allowlist Firestore Rules (`firestore.rules`):**
  - All hardcoded email allowlists removed; `isAdmin()` enforces `request.auth != null && request.auth.token.admin == true` (failing closed while custom claims are not provisioned on Starter Tier); deny-all rules on `/admins`, `/webhookEvents`, `/adminSessions`.

---

## 2. Persistence & Concurrency Status (Updated for Batch 2)

### A. Persisted in Cloud SQL PostgreSQL (Batch 2 Complete)
All 19 domain stores previously held solely in `src/server/db.ts`, plus `admin_sessions`, `admin_bootstrap_config`, `webhook_idempotency`, and `rate_limit_entries`, now persist cleanly in PostgreSQL and survive restarts, pool reloads, and horizontal scaling:
- Products & atomic stock/reservation locks (`FOR UPDATE` ordered by `id`)
- Orders, items, VAT breakdowns, `payment_attempts`, and `stock_movements`
- Webhook idempotency keys (`event_key UNIQUE` + 60s lease recovery)
- Admin staff directory, bootstrap claim lock, and JTI session revocations
- Shared IP/key rate-limit counters (`rate_limit_entries`)
- Customer accounts, bcrypt hashes, OTP attempt lockouts, favourites, abandoned carts, price alerts, coupons, promotions, ads, reviews, tickets, behavior events, newsletter, audit logs, settings, and shipping methods.

### B. Remaining Process-Local / External Gaps
- **Client Auth Token Storage:** Customer JWT (`mevo_customer_token_v1`) and Admin JWT still reside in browser `localStorage` in `src/services/api.ts` rather than `HttpOnly; Secure; SameSite=Lax/Strict` cookies.
- **Email Transport:** No external SMTP/API email provider is wired yet; verification OTPs, recovery reminders, and price-drop emails are persisted and logged, not dispatched over live SMTP.
- **Live Payment Gateway Remote Verification:** `PAYMENTS_LIVE_VERIFIED` defaults to `'false'` until real merchant credentials and sandbox/live webhook roundtrips are verified.

---

## 3. Remaining Open Security Findings

| Severity | Finding | Location | Remediation Required |
|---|---|---|---|
| **High (Blocked `503` Safely)** | Live payment gateways are not yet backed by real merchant credentials (`PAYMENTS_LIVE_VERIFIED` defaults `false`), so production payment initiation/webhooks fail closed `503` | `src/server/payment/idempotency.ts`, `src/server/api.ts` | Provision merchant credentials and verify PayFast/Paystack/Ozow end-to-end before setting `PAYMENTS_LIVE_VERIFIED=true`. |
| **High** | `/api/customer/social-login` fails closed (`403`) outside dev/test rather than verifying server-side Firebase/OAuth ID tokens | `src/server/api.ts` | Wire cryptographic `verifyIdToken()` verification before enabling social sign-in in production. |
| **High** | Firebase Auth `request.auth.token.admin == true` custom claims remain unprovisioned (Starter Tier IAM limit on `hardy-handbook-tmn89`) | `firestore.rules`, `firebase-applet-config.json` | Upgrade Firebase project IAM/billing if client Firestore admin reads/writes are desired, or continue serving admin state exclusively via backend API + Cloud SQL. |
| **Medium** | Customer and Admin auth JWTs are stored in browser `localStorage` (`src/services/api.ts`) rather than `HttpOnly` cookies | `src/services/api.ts`, `src/server/api.ts` | Migrate browser session transport to `HttpOnly; Secure; SameSite=Lax` cookies before public launch. |
| **Medium** | `npm audit --omit=dev` reports advisories in bundled `vite@8.3.5`, `@grpc/grpc-js`/`firebase`, `drizzle-kit` sub-dependencies, and `cross-spawn` | `package.json`, `package-lock.json` | Review and upgrade vulnerable packages safely in a dedicated dependency/build verification pass prior to production deployment (note Vite serves dev-only and production serves static `dist/`). |
| **Low** | `style-src` retains `'unsafe-inline'` for React/Motion/Tailwind runtime styles | `src/server/securityHeaders.ts` | Tighten when inline style attributes are removed. |
| **Low** | Remaining admin product/banner/ad/settings mutation handlers enforce field sanitization in `db.ts` / `postgresStore.ts` rather than unified Zod schemas | `src/server/api.ts` | Add explicit Zod route schemas for remaining admin catalog/settings routes. |

---

## 4. Privacy & Data Protection Obligations (POPIA / GDPR)

1. **Cross-Border Transfers (POPIA Section 72):** International dropshipping (Batch 3+) will transmit customer name, shipping address, phone, and email to international suppliers; contractual safeguards and checkout privacy notices are mandatory prior to enabling supplier dispatch.
2. **POPIA Access & Erasure (`export-data` / `delete-account`):** Now backed by durable PostgreSQL transactions scrubbing PII across `users`, `orders`, `abandoned_carts`, and `price_alerts` while preserving anonymized financial ledgers.
3. **Secret Hygiene:** Zero credentials committed to source control; `.env.example` lists non-secret `SQL_*` Object Method placeholders and `PAYMENTS_LIVE_VERIFIED="false"`.
4. **Supplier Order Integrity Gate:** Supplier dispatch remains blocked unless `isPaymentVerifiedForFulfilment(order)` is true alongside verified signature, currency/amount match, committed durable `webhook_idempotency` entry, and ACID `PAID` persistence.
