# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-26` (Post-Batch 1 Final Correction)  
**Overall Verdict:** **NOT PRODUCTION READY** (Security Headers & Fail-Closed Gates Locally Verified; CI Run Pending Push; Durable DB, Live Credentials, Supplier/Pricing Batches & Regulatory Sign-Offs Open)

---

## Verification Legend
- **Implemented:** Code present in repository.
- **Locally Tested:** Verified in this container via `npm test`, `npm run lint`, and `npm run build`.
- **CI Verified:** Passed in remote GitHub Actions (`push`/`pull_request` to `main`).
- **Externally Verified:** Verified against real live/sandbox third-party gateway endpoints.
- **Awaiting Credentials:** Blocked pending merchant/supplier API credentials or onboarding.

---

## Readiness Matrix

| Area | Status | Verification Tier | Evidence / Blockers |
|---|---|---|---|
| TypeScript, Build & Tests | **Pass (Batch 1 Final)** | **Locally Tested** (CI pending push) | `npm test` **`84/84` passing**, `vite build` succeeded, `tsc --noEmit` 0 errors (`2026-12-26`). |
| Security Hardening (Code Level) | **Hardened (Batch 1 Final)** | **Implemented & Locally Tested** | Fail-closed simulation gate (`NODE_ENV` explicit `development`/`test` + `ALLOW_DEV_SIMULATION === 'true'`), strict nonce-based CSP + `frame-ancestors 'none'` + `X-Frame-Options: DENY`, HTTPS-only `PREVIEW_FRAME_ANCESTORS` allowlist ignoring `Origin`/`Referer`, unsigned header trust removed, JWT + IDOR checks, Zod validation, `firestore.rules` tightened. Open: durable session/rate-limit store, server-side OAuth ID token verification, HttpOnly cookies, Firestore custom claims. |
| Payment Integrity (Code Level) | **Hardened** | **Implemented & Locally Tested** / **Awaiting Credentials** | Fail-closed signatures across all 5 adapters, dynamic adapter factory config, raw-body capture, timing-safe compares, PayFast remote ITN validator tested with mocked `VALID`/`INVALID` responses, idempotency ledger, currency/amount mismatch holds (`FULFILMENT_ON_HOLD`), honest manual-review refund gating. **Not Externally Verified:** Live/sandbox credentials required. |
| GitHub Actions CI | **Workflow Added** | **Implemented** (Not CI Verified yet) | `.github/workflows/ci.yml` created to run `npm test`, `npm run lint`, and `npm run build` on `main`. Live run URL unavailable until pushed from connected GitHub repo. |
| Persistent Database | **BLOCKER** | Not Implemented | Server (`src/server/db.ts`), admin sessions, and webhook idempotency ledger remain in volatile process memory. |
| Git Traceability | **BLOCKER** | Unavailable in Container | `/app/applet` has no `.git` directory; starting/final commit SHAs and push must be performed from `https://github.com/kolelas/Mevo-Tech`. |
| Dropshipping Architecture Alignment | **BLOCKER** | Not Started (Batch 2+) | Codebase still models domestic Sandton depot warehouse inventory (`onHandQuantity`, `reservedQuantity`, local courier copy). |
| International Supplier Integrations | **BLOCKER** | **Awaiting Credentials** | Zero supplier APIs connected (CJdropshipping, BigBuy pending credentials & eligibility review). |
| Hybrid Pricing & FX Engine | **BLOCKER** | Not Started | No live FX conversion, landed-cost calculator, margin-floor check, manual-override lock, or price history table. |
| International Tax, Customs & Regulatory | **BLOCKER** | Not Started | Hardcoded 15% ZA VAT & single ZAR currency. ICASA, NRCS, SARS customs/RLA, and EU IOSS reviews remain open for qualified human sign-off. |
| Privacy & POPIA Compliance | **INCOMPLETE** | Partial | Cross-border supplier PII transfer disclosures (POPIA Section 72), Information Officer registration, and ad-tracking consent flows need legal verification. |
| Transactional Email | **BLOCKER** | **Awaiting Credentials** | No real email delivery provider connected. |
| Monitoring, Backups & Recovery | **NOT STARTED** | Not Started | No structured logging/alerting, error tracking, backup strategy, or disaster-recovery runbook yet. |
| Production Secrets & Config | **BLOCKER** | **Awaiting Credentials** | Production `JWT_SECRET`, `ADMIN_JWT_SECRET`, `ADMIN_PASSCODE`, payment keys, and supplier keys must be configured in Secret Manager (server fails loudly in prod/staging if JWT secrets are absent/weak). |

---

## Go-Live Gates (Must All Be Green Before Public Launch)

1. Zero **Critical** or **High** findings open in `SECURITY_MODEL.md`.
2. Durable database connected and tested across server restarts (including sessions & webhook idempotency keys).
3. At least one payment provider verified end-to-end in live/sandbox with real signature validation, server-side confirmation, idempotency, and verified refund evidence.
4. Social login either wired to server-side ID token verification or kept disabled in production.
5. At least one international supplier adapter connected, verified against live catalog/stock/shipping quote endpoints, and honoring payment-before-fulfilment gating.
6. Hybrid pricing engine live with manual override protection, FX rate staleness guard, and landed-cost confidence labels.
7. Qualified human sign-off completed for SARS customs/tax, ICASA/NRCS electronics eligibility, CPA/ECTA disclosures, and POPIA Section 72 compliance.
8. Real transactional email provider verified for order receipts, tracking updates, and password/verification flows.
