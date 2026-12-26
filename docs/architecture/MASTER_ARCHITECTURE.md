# MEVO TECH — Master Architecture

**Last Updated:** `2026-12-26`  
**Status:** Active Blueprint (Current As-Built vs. Target Dropshipping Architecture)

---

## 1. Current As-Built Architecture

### Stack (Verified from `package.json`)
- **Frontend:** React `^19.0.1`, Vite `^8.3.0`, TypeScript `^7.0.2`, Tailwind CSS `^4.3.3`, `lucide-react`, `motion`.
- **Backend Server:** Node.js + Express `^4.21.2` via `server.ts` (`tsx server.ts`), serving both `/api/*` and Vite middleware (in dev) or static `dist/` (in prod).
- **Security Middleware:** `helmet ^8.3.0`, `express-rate-limit ^8.7.2`, `bcryptjs ^3.0.3`, `jsonwebtoken ^9.0.3`. (`zod ^4.6.7` is installed but not yet wired to validate route inputs.)
- **Firebase Client SDK:** `firebase ^13.2.0` initialized in `src/lib/firebase.ts` pointing to project `hardy-handbook-tmn89` and database `ai-studio-mevotechsouthafr-cab0a735-d175-4f64-8aa9-3145fb9a9021`.
- **Active Server Persistence:** **In-memory `Map` and array store** inside `src/server/db.ts` seeded at boot time. (Not yet backed by Firestore or PostgreSQL.)
- **Deployment Packaging:** `Dockerfile`, `.dockerignore`, Cloud Run preview host on port `3000`.

### Current Request Flow
```
Browser (React SPA)
  ├─► Storefront / Checkout / Account / Admin Control Centre
  ├─► src/services/api.ts ──► Express /api/* (src/server/api.ts)
  │                             ├─► In-memory db (src/server/db.ts)
  │                             ├─► Payment Adapters (src/server/payment/*) [sandbox/simulated]
  │                             ├─► Personalization & Third-Party Software/Support Ad Engine
  │                             └─► Admin RBAC & Audit Logs (JWT + in-memory session JTI map)
  └─► src/lib/firebase.ts ──► Firebase Auth (Google) & Firestore connection probe
```

### Existing Modules Worth Reusing
- `src/utils/calculations.ts` — Integer-cent ZAR math, VAT calculation helper, order state machine (`canTransitionOrderStatus`), amount verification.
- `src/utils/adminMetrics.ts` — Time-series bucketing, category revenue shares, CSV formula-injection neutralization (`sanitizeCsvCell`).
- `src/utils/personalization.ts` — Customer behavioral profiling and software/support-only partner ad filtering.
- `src/utils/abandonedCart.ts` — Cart sync, recovery token, reminder cooldown logic.
- `src/utils/comparison.ts`, `src/utils/priceAlerts.ts`, `src/utils/salesAnalytics.ts` — Tested domain utilities.
- `src/components/AdminControlCentre.tsx` + `src/components/admin/*` — Full RBAC-gated admin dashboard shell, Overview analytics, Customer 360 dossier, Catalog panels, Promotions, Reports, Audit Logs.
- `src/server/payment/types.ts` & `src/server/payment/index.ts` — Provider-adapter interface pattern reusable for real payment integrations.

---

## 2. Critical Discrepancies Against Permanent Business Rules

| Business Rule | Current Codebase State | Required Architectural Change |
|---|---|---|
| Electronics, computers & tech accessories only | Storefront categories (`src/data/categories.ts`) align (`Laptops & Notebooks`, `Monitors & Displays`, `Desktops & Workstations`, `Audio & Peripherals`, `Storage Devices`, `Networking & Smart Home`). | Enforce category allowlist on supplier imports & admin product creation. |
| International suppliers only | No supplier integrations exist; copy still references domestic Sandton depot bench-testing/assembly. | Add multi-supplier adapter layer under `src/server/suppliers/` (CJdropshipping, BigBuy, etc.) and remove warehouse/local-assembly claims. |
| South African & international customers | Storefront/checkout is ZAR-only with SA province fields & 15% VAT hardcoded. | Add destination country selection, multi-currency display, country-specific shipping/tax/duty estimation modules. |
| Dropshipping only / NO owned inventory or warehouse | `Product` tracks `onHandQuantity`, `reservedQuantity`, `StockMovement`, `StockReservation`; `InventoryPanel` labels `"Sandton Depot Inventory & Movements"`. | Replace warehouse inventory concepts with supplier-synced availability (`supplierStockStatus`, `supplierQuantity`, `lastSyncedAt`) and dropship fulfilment order routing. |
| Hybrid automatic + manual pricing | Manual `priceCents` and `promotionalPriceCents` only. | Implement `src/utils/pricingEngine.ts` + FX service + margin floors + manual override locks + price history + unprofitable-SKU alerts. |

---

## 3. Target Dropshipping Architecture (Planned)

```
Admin Control Centre                    Customer Storefront (ZA & International)
  │ (Hybrid Pricing, Supplier Sync,        │ (Live Catalog, Multi-Currency,
  │  Override Locks, Order Exceptions)     │  Verified Checkout, Tracking)
  ▼                                        ▼
Express Backend API (Zod-validated, RBAC, Rate-limited)
  ├─► Persistent Database Layer (Firestore Enterprise OR Managed DB — TBD per IAM tier)
  ├─► Supplier Adapter Registry (src/server/suppliers/)
  │     ├─► SupplierAdapter interface (fetchCatalog, getAvailability, quoteShipping, placeOrder, cancelOrder, getTracking)
  │     ├─► CJdropshippingAdapter (v2.0 API, awaiting key & compliance check)
  │     └─► BigBuyAdapter (REST API, awaiting partnership pack & ZA route check)
  ├─► FX & Hybrid Pricing Engine
  │     ├─► FX Rate Service (Frankfurter v2 / ECB cached rates + configurable spread)
  │     ├─► Landed Cost Calculator (supplier cost + intl shipping + known duty/tax rules + buffer)
  │     └─► Override Guard (blocks silent overwrite of manually locked SKU prices)
  ├─► Payment Integrity Layer
  │     ├─► Server-verified gateway APIs (PayFast ITN POST validate, Paystack API, Ozow One API / HashCheck)
  │     ├─► Raw-body webhook signature validation + idempotency ledger
  │     └─► Hard gate: NEVER dispatch supplier order before payment is VERIFIED
  └─► International Compliance & Tracking Layer
        ├─► Destination tax/duty matrix (never single global rate)
        └─► External carrier tracking sync (e.g., 17TRACK / DHL MyDHL API)
```

---

## 4. API Surface Summary (Current `src/server/api.ts`)

- **Public Storefront:** `/api/products`, `/api/products/:slug`, `/api/products/:id/reviews`, `/api/store/settings`, `/api/coupons/active`, `/api/coupons/validate`, `/api/promotions/active`, `/api/orders/:reference`, `/api/orders/lookup`, `/api/newsletter/subscribe`, `/api/contact/send`.
- **Cart & Checkout:** `/api/cart/validate`, `/api/cart/sync`, `/api/cart/abandon`, `/api/cart/abandoned`, `/api/cart/recover/:token`, `/api/cart/abandoned/:id/remind`, `/api/checkout/reserve`, `/api/checkout/create-order`.
- **Payments:** `/api/payments/initiate`, `/api/payments/:provider/webhook`, `/api/payments/simulate-webhook` *(must be disabled/removed outside test env)*.
- **Personalization & Ads:** `/api/personalization/track`, `/api/personalization/experience`.
- **Customer Accounts:** `/api/customer/register`, `/verify-email`, `/resend-code`, `/login`, `/social-login`, `/me`, `/export-data`, `/delete-account`, `/profile`, `/favourites/toggle`, `/orders`.
- **Price Alerts:** `/api/products/:productId/price-alerts`, `/api/price-alerts`, `/api/price-alerts/:id`, `/api/products/:productId/simulate-price-drop` *(simulation route — gate/remove for production)*.
- **Admin Control Centre (`requireAdmin`):** `/api/admin/auth/*`, `/overview`, `/orders`, `/products`, `/products/:id/duplicate`, `/inventory`, `/customers`, `/customers/:id/dossier`, `/payments`, `/payments/:reference/reconcile`, `/tickets`, `/promotions/*`, `/ad-offers/*`, `/reports/*`, `/settings`, `/staff/*`, `/security/*`, `/audit-logs`.

---

## 5. Key Architectural Decisions Pending

1. **Persistent Database Decision:** Server-side Firestore via `firebase-admin` requires non-Starter-Tier IAM permissions; alternatively, client-side Firestore with hardened rules or a dedicated relational DB may be needed. Confirm Firebase project ownership/tier before wiring persistence.
2. **Distributed Session & Rate-Limit Store:** Move `activeAdminSessions`, `revokedAdminJtis`, and rate-limit counters off process memory before scaling horizontally.
3. **Payment Provider Selection:** Decide which gateways go live first (recommended: PayFast + Paystack for ZA; confirm international card/FX support for non-ZA customers).
4. **Supplier Onboarding:** Create CJdropshipping developer credentials and evaluate BigBuy ZA/international shipping coverage before building concrete adapters.
