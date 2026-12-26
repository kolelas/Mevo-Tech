# MEVO TECH — Implementation Batch Status

**Last Updated:** `2026-12-26`  
**Latest Commit SHA (in this container):** *Unavailable — `/app/applet` has no `.git` repository; sync/verify commit SHA from the connected GitHub repository.*

---

## Batch 0 — Mandatory Governance, Documentation & Codebase Audit (Completed `2026-12-26`)

### 1. References Consulted (Last Checked: `2026-12-26`)
- React 19, TypeScript, Vite, Tailwind CSS v4, Express, Node.js, Zod, express-rate-limit
- Firebase Cloud Firestore, Security Rules, Auth, Admin SDK, Pricing/Quotas
- CJdropshipping Developer Portal (`developers.cjdropshipping.com`), BigBuy REST API (`api.bigbuy.eu/rest/doc`)
- PayFast, Paystack, Ozow (`HashCheck` / One API Svix), Payflex
- Frankfurter FX API v2, Open Exchange Rates, ECB Reference Rates
- DHL MyDHL API, 17TRACK API
- SARS Customs & VAT, ICASA, NRCS, CPA (68 of 2008), ECTA (25 of 2002), EU VAT OSS/IOSS
- Information Regulator of SA (POPIA), EU GDPR
- OWASP Top 10, OWASP API Security Top 10 (2023), OWASP ASVS, Helmet.js, Node Test Runner, OWASP CSV Injection, Google Cloud Run

### 2. Files & Modules Created / Changed
- Created `/docs/learning/REFERENCE_LIBRARY.md`
- Created `/docs/architecture/MASTER_ARCHITECTURE.md`
- Created `/docs/architecture/DATA_MODEL.md`
- Created `/docs/architecture/INTEGRATION_REGISTER.md`
- Created `/docs/architecture/SECURITY_MODEL.md`
- Created `/docs/operations/PRODUCTION_READINESS.md`
- Created `/docs/implementation/BATCH_STATUS.md`
- **No application code modified in this batch** (including the Admin `Products` page revert request — held pending confirmation because no `.git` history exists in this container to revert safely without risking unapproved removal of `AdminProductDetailView.tsx`).

### 3. Existing Features Reused & Inspected
- `src/utils/calculations.ts`, `src/utils/adminMetrics.ts`, `src/utils/personalization.ts`, `src/utils/abandonedCart.ts`
- `src/server/api.ts`, `src/server/db.ts`, `src/server/security.ts`, `src/server/payment/*`
- `src/lib/firebase.ts`, `firebase-blueprint.json`, `firestore.rules`, `src/data/categories.ts`, `src/components/admin/*`

### 4. Status Breakdown
- **Implemented:** Governance documentation suite (7 files); existing storefront & Admin Control Centre shell.
- **Tested:** Existing `npm test` suite executed `2026-12-26` — **`67/67` passing** (`0` failures).
- **Externally Verified:** Official documentation URLs verified via web search `2026-12-26`. External payment/supplier APIs are **NOT** externally verified yet.
- **Simulated:** PayFast (partial), Paystack (partial), Ozow, Payflex, Crypto payment adapters, transactional emails, in-memory `db.ts` store, domestic warehouse stock seed data.
- **Planned:** Security remediation, persistent DB migration, supplier-adapter architecture (CJdropshipping/BigBuy), hybrid FX/landed-cost pricing engine, destination-aware tax/duty engine, international tracking integration, dropshipping fulfilment state machine.

### 5. Immediate Security & Compliance Concerns Flagged
See full table in `/docs/architecture/SECURITY_MODEL.md`. Highest priority:
1. Unsigned `x-customer-id` / `x-customer-email` header trust fallback in `src/server/api.ts`.
2. Unverified webhook handlers (`ozow.ts`, `payflex.ts`, `crypto.ts`) and Paystack `!isConfigured()` bypass.
3. Exposed simulation endpoints (`/api/payments/simulate-webhook`, `/api/products/:productId/simulate-price-drop`).
4. Hardcoded sandbox credential fallbacks and legacy plaintext password check.
5. Permissive `firestore.rules` and wildcard `postMessage` origin in `server.ts`.
6. POPIA Section 72 cross-border transfer obligations, ICASA/NRCS import eligibility, and SARS customs/Incoterms confirmation.

### 6. Outstanding Dependencies & Recommended Next Batches
- **Pending User Action (Products Page Revert):** Clarify whether to remove the `Open SKU` (`AdminProductDetailView.tsx`) view from `AdminCatalogPanels.tsx` or re-sync the Products page directly from GitHub (since no `.git` history exists here).
- **Batch 1 — Security Remediation & Payment Integrity:** Remove header spoofing, gate simulation endpoints, enforce Zod input validation, harden `firestore.rules`, fail-closed webhook verification (PayFast ITN POST validation + Paystack real API + Ozow HashCheck/Svix), restrict `postMessage` origin.
- **Batch 2 — Persistent Database & Business-Model Alignment:** Confirm Firebase project tier / persistence backend; migrate `src/server/db.ts` out of memory; replace Sandton depot warehouse inventory model with dropshipping supplier availability schema.
- **Batch 3 — Supplier Adapter Layer:** Build `SupplierAdapter` interface + CJdropshipping v2.0 adapter (and evaluate BigBuy SA coverage once credentials/eligibility are confirmed).
- **Batch 4 — FX & Hybrid Pricing Engine:** Integrate Frankfurter v2 FX caching + configurable spread + landed-cost calculator + margin floors + manual override locks + price history + unprofitable-SKU alerts.
- **Batch 5 — International Checkout, Tax & Tracking:** Multi-country checkout/currency, destination tax/duty disclosures, payment-verified supplier order submission with idempotency, tracking sync (17TRACK / DHL).
