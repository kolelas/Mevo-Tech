# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-26` (Post-Batch 1 Governance & Deep Security Remediation)  
**Overall Verdict:** **NOT PRODUCTION READY** (Security & Payment Code Hardened + Locally Verified `94/94`; GitHub Push, Durable DB, External Gateway/Supplier Credentials & Regulatory Sign-Offs Open)

---

## 1. Implemented and Verified (Locally Tested)

- **Clean Dependency Resolution & Tooling Build:** `esbuild` aligned to `^0.28.0` alongside `vite@8.3.5`, `npm ci --no-audit --no-fund` verified (`420 packages`, Node `v22.24.0`), `tsc --noEmit` (`0` errors), and `vite build` passes cleanly.
- **Automated Regression & Unit Test Baseline:** `npm test` (`NODE_ENV=test`) passes **`94/94` tests (`0` failures)** covering pricing calculations, admin RBAC/metrics, simulation gating, security headers, server env selection, payment integrity, webhook idempotency/currency mismatch holds, stock reservation bounds, OTP protection/lockout, cart email spoofing guards, JWT secret enforcement, Zod validation, and production 500 error redaction.
- **Fail-Closed Server Environment & Security Headers (`src/server/serverMode.ts`, `src/server/securityHeaders.ts`, `server.ts`):** Vite dev middleware loads **only** for explicit `NODE_ENV=development`; staging/preview/production/test/unknown/unset serve built `dist/index.html` cleanly or fail fast. Strict nonce-based CSP, `frame-ancestors 'none'`, `X-Frame-Options: DENY` default, exact HTTPS-only `PREVIEW_FRAME_ANCESTORS` allowlist ignoring `Origin`/`Referer`, and restricted `/auth/callback` `postMessage` origin.
- **Authentication, Authorization & Session Security (`src/server/security.ts`, `src/server/api.ts`, `src/server/db.ts`):** Unsigned `x-customer-id` / `x-customer-email` header trust removed; strict bcrypt verification only; prod/staging fail closed if `JWT_SECRET`/`ADMIN_JWT_SECRET` is missing or `< 24` chars; admin JTI revocation + staff suspension checks; CSPRNG `crypto.randomInt` OTP generation + timing-safe compare + 5-attempt lockout + internal-only OTP storage + production JSON `verificationCode` suppression; cart spoofing guard blocking unauthenticated registered-email attachment.
- **Simulation Gate & Input Bounds (`src/server/security.ts`, `src/server/validation.ts`, `src/server/db.ts`):** Simulation endpoints strictly require `NODE_ENV` = `development`/`test` **AND** `ALLOW_DEV_SIMULATION === 'true'`; Zod runtime validation enforced across storefront, cart, reserve, customer auth/profile, checkout, payments, and admin mutation routes; integer stock reservation bounds (`1..100`) enforced in both API and database layers; production 500s redact raw internal stack/message strings.
- **Payment Integrity Code Safeguards (`src/server/payment/*`):** Dynamic per-call provider factories, raw-body capture (`req.rawBody`), timing-safe HMAC/MD5/SHA-512 checks, Payflex fail-closed webhook/refunds, Crypto production initiation block, idempotency ledger (`webhookIdempotency`), currency/amount mismatch `FULFILMENT_ON_HOLD`, and honest `FAILED` manual-review refunds.

---

## 2. Implemented but Not Independently Verified

- **GitHub Actions CI Replacement Run (`.github/workflows/ci.yml`):** Updated to `npm ci --no-audit --no-fund`; live GitHub Actions verification run is pending commit/push from the connected repository (prior failed run was `https://github.com/kolelas/Mevo-Tech/actions/runs/51976856508` before the `esbuild`/lockfile fix).
- **PayFast Remote Server-to-Server ITN Validation (`src/server/payment/payfast.ts`):** Code implemented and verified locally with mocked `VALID` / `INVALID` `fetch` responses; unverified against live PayFast `/eng/query/validate`.
- **Firebase Client SDK & Firestore Security Rules (`src/lib/firebase.ts`, `firestore.rules`):** Client connectivity probe implemented and rules tightened (`Rules v2`); independent verification against a deployed Firestore rules simulator / production Auth custom claims claim lifecycle remains open.

---

## 3. Incomplete

- **Durable Persistence & Multi-Instance Stores (`src/server/db.ts`, `src/server/security.ts`, `src/server/payment/idempotency.ts`):** Application state, active/revoked admin JTIs, rate-limit counters, and webhook idempotency keys remain in volatile process memory (`firebase-admin` is installed in `package.json` but unused across routes).
- **Server-Side OAuth / Firebase ID Token Verification (`src/server/api.ts`):** `/api/customer/social-login` is safely gated closed (`403`) in staging/production until cryptographic token verification is implemented.
- **Session Cookie Hardening & Admin Rules Cleanup (`src/services/api.ts`, `firestore.rules`):** Customer JWT still uses `localStorage` instead of `HttpOnly; Secure; SameSite` cookies; `firestore.rules` still contains allowlisted admin emails alongside `request.auth.token.admin == true`.
- **Remaining Admin Zod Parity (`src/server/api.ts`):** `/admin/products*`, `/admin/promotions/banners/:id`, `/admin/ad-offers`, and `/admin/settings` validate inputs inside `db.ts` rather than Zod route schemas.
- **POPIA / Privacy Flows:** Section 72 cross-border transfer disclosures for supplier dropshipping and explicit tracking consent controls require completion and legal review.

---

## 4. Planned (Batch 2+)

- **Batch 2 — Persistence Repository & Dropshipping Model Migration:** Replace Sandton depot warehouse inventory modeling (`onHandQuantity`, `reservedQuantity`) with international supplier-synced dropshipping availability (`SupplierProductLink`, `SupplierOrderFulfilment`) backed by durable persistence.
- **Batch 3+ — International Supplier Adapters & Fulfilment:** Implement verified adapters for CJdropshipping / BigBuy (respecting electronics, computers & accessories scope and payment-before-fulfilment lock).
- **Batch 4+ — Hybrid Pricing, FX & Landed-Cost Engine:** Automatic supplier cost + live FX rate + staleness guard + margin floor + admin manual override lock + price change audit trail.
- **Batch 5+ — Multi-Country Tax, Customs & Monitoring:** Jurisdiction tax rules (non-ZA exports vs 15% ZA VAT), operational alerting, automated database backups, and recovery runbooks (plus Express 5 migration before Dec 31, 2027 4.x EOL).

---

## 5. Blocked by External Credentials, Onboarding or Provider Access

- **Payment Gateways:** Live/sandbox credentials & merchant onboarding required for PayFast, Paystack, Ozow (Payments vs One API decision), Payflex (closed API spec gated by onboarding), and Crypto gateway selection + regulatory review.
- **International Suppliers:** CJdropshipping API account/token (`https://developers.cjdropshipping.com/`) and BigBuy paid wholesale pack + South Africa delivery eligibility verification (`https://api.bigbuy.eu/rest/doc`).
- **Transactional Email Provider:** Production SMTP / transactional email API credentials for receipts, password resets, and email verification delivery (currently OTP HTTP exposure is suppressed in production).
- **Firebase Billing / IAM Upgrade Decision:** Project `hardy-handbook-tmn89` (`ai-studio-mevotechsouthafr-cab0a735-d175-4f64-8aa9-3145fb9a9021`) currently uses Starter Tier constraints where IAM-dependent server-side Admin SDK Firestore writes require billing confirmation or managed SQL alternative.
- **Qualified Human Regulatory Sign-Off:** SARS Customs & Import VAT/Incoterms, ICASA Type Approval (RF electronics), NRCS LOA (mains-powered electronics), Consumer Protection Act, ECTA Sec 43, and POPIA Information Officer / Sec 72 sign-offs.
- **GitHub Repository Push & CI Traceability:** `/app/applet` contains no `.git` directory; commits, starting/final SHA tracking, and live Actions run verification must be executed from `https://github.com/kolelas/Mevo-Tech` (`main`).

---

## Go-Live Gates (Must All Be Green Before Public Launch)

1. Zero **Critical** or **High** findings open in `SECURITY_MODEL.md`.
2. Durable database connected and tested across server restarts (including sessions & webhook idempotency keys).
3. At least one payment provider verified end-to-end in live/sandbox with real signature validation, server-side confirmation, idempotency, and verified refund evidence.
4. Social login either wired to server-side ID token verification or kept disabled in production.
5. At least one international supplier adapter connected, verified against live catalog/stock/shipping quote endpoints, and honoring payment-before-fulfilment gating.
6. Hybrid pricing engine live with manual override protection, FX rate staleness guard, and landed-cost confidence labels.
7. Qualified human sign-off completed for SARS customs/tax, ICASA/NRCS electronics eligibility, CPA/ECTA disclosures, and POPIA Section 72 compliance.
8. Real transactional email provider verified for order receipts, tracking updates, and verification codes.
