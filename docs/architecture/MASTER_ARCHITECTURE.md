# MEVO TECH — Master Architecture

**Last Updated:** `2026-12-26`  
**Status:** Batch 2 Durable Persistence Implemented (Cloud SQL PostgreSQL Active; Dropshipping Supplier Layer Scheduled Batch 3+)

---

## 1. Current As-Built Architecture

### Stack (Verified from `package.json`)
- **Frontend:** React `^19.0.1`, Vite `^8.3.0`, TypeScript `^7.0.2`, Tailwind CSS `^4.3.3`, `lucide-react`, `motion`.
- **Backend Server:** Node.js + Express `^4.21.2` via `server.ts` (`tsx server.ts`), serving `/api/*`, `/health`, and Vite middleware (strictly in explicit `NODE_ENV=development`) or built `dist/` (staging/production/test/preview).
- **Security Middleware:** `helmet ^8.3.0` (`src/server/securityHeaders.ts` CSP nonces & frame-ancestors), `express-rate-limit ^8.7.2` backed by `PostgresRateLimitStore`, `bcryptjs ^3.0.3`, `jsonwebtoken ^9.0.3`, `zod ^4.6.7`.
- **Primary Server Persistence (Batch 2):** **Managed PostgreSQL / Cloud SQL (`pg` `^8.23.1`, `drizzle-orm` `^0.45.4`)** using structured `SQL_HOST` / `SQL_PORT` / `SQL_USER` / `SQL_PASSWORD` / `SQL_DB_NAME` environment configuration (`src/db/*`, `src/server/persistence/postgresStore.ts`, `src/server/persistence/seed.ts`).
  - **Fail-Closed Production Startup:** Outside explicit `NODE_ENV === 'development'` or `'test'`, `startServer()` aborts startup if PostgreSQL is unconfigured, unreachable, or missing any of the 23 required schema tables.
  - **Fallback Mode:** Process-local `src/server/db.ts` remains strictly as a dev/test unit-test and offline-dev fallback when PostgreSQL is explicitly absent in `development`/`test`.
- **Firebase Client SDK:** `firebase ^13.2.0` initialized in `src/lib/firebase.ts` for client startup probe and hardened `firestore.rules` (zero email allowlist, custom-claim-only admin rules failing closed on Starter Tier).
- **Deployment Packaging:** `Dockerfile`, `.dockerignore`, Cloud Run host on port `3000`.

### Current Request Flow (Batch 2)
```
Browser (React SPA)
  ├─► Storefront / Checkout / Account / Admin Control Centre
  ├─► src/services/api.ts ──► Express /api/* (src/server/api.ts, Zod-validated)
  │                             ├─► Shared PostgreSQL Rate Limiting (PostgresRateLimitStore)
  │                             ├─► PostgresStore (src/server/persistence/postgresStore.ts)
  │                             │     └─► Cloud SQL PostgreSQL (23 Drizzle-managed tables, ACID FOR UPDATE TX)
  │                             ├─► PostgresWebhookIdempotencyLedger (unique event_key + 60s lease)
  │                             │     └─► Live Payment Gate: 503 unless isDurable && PAYMENTS_LIVE_VERIFIED=true
  │                             ├─► Payment Adapters (src/server/payment/*) [sandbox / fail-closed live gate]
  │                             └─► Admin RBAC & Durable Sessions (admin_sessions JWT jti + live staff status)
  └─► src/lib/firebase.ts ──► Firebase client connection probe
```

### Existing Modules Preserved & Hardened
- `src/utils/calculations.ts` — Integer-cent ZAR math, 15% VAT helper, order state machine (`canTransitionOrderStatus`), amount verification.
- `src/utils/adminMetrics.ts` — Time-series bucketing, category revenue shares, CSV formula-injection neutralization (`sanitizeCsvCell`).
- `src/utils/personalization.ts` — Customer behavioral profiling and software/support-only partner ad filtering.
- `src/utils/abandonedCart.ts`, `src/utils/comparison.ts`, `src/utils/priceAlerts.ts`, `src/utils/salesAnalytics.ts` — Tested domain utilities reused verbatim inside `postgresStore.ts`.
- `src/components/AdminControlCentre.tsx` + `src/components/admin/*` — Full RBAC-gated admin dashboard UI preserved untouched.

---

## 2. Discrepancies Scheduled for Batch 3+ (Permanent Business Rules)

| Business Rule | Current Codebase State (End of Batch 2) | Planned Change (Batch 3+) |
|---|---|---|
| Electronics, computers & tech accessories only | Storefront categories (`src/data/categories.ts`) align cleanly. | Enforce electronics category allowlist on supplier imports & admin product creation. |
| International suppliers only | No supplier adapters connected yet; legacy seed copy still mentions Sandton dispatch. | Add multi-supplier adapter layer under `src/server/suppliers/` (CJdropshipping, BigBuy) and clean up legacy warehouse copy. |
| South African & international customers | Storefront/checkout is ZAR-only with SA province fields & 15% VAT. | Add destination country selector, FX display, and country-specific shipping/tax/duty estimation modules. |
| Dropshipping only / NO owned inventory or warehouse | Durable PostgreSQL tracks `on_hand_quantity` / `reserved_quantity` / `stock_movements` for safe Batch 2 transactions. | Transition to supplier-synced availability (`SupplierProductLink`, `SupplierOrderFulfilment`) once supplier APIs are connected. |
| Hybrid automatic + manual pricing | Manual `priceCents` and `promotionalPriceCents` persisted in PostgreSQL. | Add `pricingEngine.ts` + FX service + margin floors + manual override locks + unprofitable-SKU alerts. |

---

## 3. Target Dropshipping Architecture (Planned — Batch 3+)

```
Admin Control Centre                    Customer Storefront (ZA & International)
  │ (Hybrid Pricing, Supplier Sync,        │ (Live Catalog, Multi-Currency,
  │  Override Locks, Order Exceptions)     │  Verified Checkout, Tracking)
  ▼                                        ▼
Express Backend API (Zod-validated, RBAC, PostgresRateLimitStore)
  ├─► Cloud SQL PostgreSQL Layer (ACTIVE — Batch 2)
  ├─► Supplier Adapter Registry (src/server/suppliers/ — Batch 3)
  │     ├─► SupplierAdapter interface (fetchCatalog, getAvailability, quoteShipping, placeOrder, cancelOrder, getTracking)
  │     ├─► CJdropshippingAdapter (awaiting credentials)
  │     └─► BigBuyAdapter (awaiting partnership pack & ZA route check)
  ├─► FX & Hybrid Pricing Engine (Batch 3)
  ├─► Payment Integrity Layer (Active Idempotency + Fail-Closed until PAYMENTS_LIVE_VERIFIED=true)
  └─► International Compliance & Tracking Layer (Batch 3+)
```

---

## 4. API Surface Summary (`src/server/api.ts`)

- **Health & Storefront:** `/health`, `/api/products`, `/api/products/:slug`, `/api/products/:id/reviews`, `/api/store/settings`, `/api/coupons/active`, `/api/coupons/validate`, `/api/promotions/active`, `/api/orders/:reference`, `/api/orders/lookup`, `/api/newsletter/subscribe`, `/api/contact/send`.
- **Cart & Checkout:** `/api/cart/validate`, `/api/cart/sync`, `/api/cart/abandon`, `/api/cart/abandoned`, `/api/cart/recover/:token`, `/api/cart/abandoned/:id/remind`, `/api/checkout/reserve`, `/api/checkout/create-order` *(single ACID PG transaction)*.
- **Payments:** `/api/payments/initiate`, `/api/payments/:provider/webhook` *(PostgreSQL idempotency ledger + ACID order/stock TX; fail-closed `503` in production unless `PAYMENTS_LIVE_VERIFIED=true`)*, `/api/payments/simulate-webhook` *(explicit `development`/`test` + `ALLOW_DEV_SIMULATION=true` only)*.
- **Personalization & Ads:** `/api/personalization/track`, `/api/personalization/experience`.
- **Customer Accounts:** `/api/customer/register`, `/verify-email`, `/resend-code`, `/login`, `/social-login` *(`403` outside dev/test)*, `/me`, `/export-data`, `/delete-account`, `/profile`, `/favourites/toggle`, `/orders`.
- **Price Alerts:** `/api/products/:productId/price-alerts`, `/api/price-alerts`, `/api/price-alerts/:id`, `/api/products/:productId/simulate-price-drop` *(dev/test simulation gate only)*.
- **Admin Control Centre (`requireAdmin`):** `/api/admin/auth/*`, `/overview`, `/orders`, `/products`, `/products/:id/duplicate`, `/inventory`, `/customers`, `/customers/:id/dossier`, `/payments`, `/payments/:reference/reconcile`, `/tickets`, `/promotions/*`, `/ad-offers/*`, `/reports/*`, `/settings`, `/staff/*`, `/security/*`, `/audit-logs`.

---

## 5. Architectural Status & Decisions Remaining

1. **Durable Database Decision (Resolved in Batch 2):** Cloud SQL PostgreSQL (`pg` + `drizzle-orm` via Object Method `SQL_*` config) is now the authoritative server store for entities, admin sessions, rate limits, and webhook idempotency.
2. **Payment Gateway Verification (Pending External Credentials):** Decide which gateway(s) go live first (PayFast / Paystack / Ozow), verify merchant credentials in staging/sandbox, and explicitly enable `PAYMENTS_LIVE_VERIFIED=true` only after live verification.
3. **Supplier Onboarding (Batch 3):** Provision CJdropshipping / BigBuy credentials before implementing supplier adapters and hybrid FX pricing.
4. **Email & OAuth Providers (Pre-Launch):** Connect real SMTP/API mail delivery for customer OTPs and wire server-side Firebase/OAuth `verifyIdToken` for social sign-in.
