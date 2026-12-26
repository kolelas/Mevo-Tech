# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-26` (Post-Batch 1 CI & Server Environment Fix)  
**Overall Verdict:** **NOT PRODUCTION READY** (Clean `npm ci`, Strict Server Environment Mode & Security Headers Locally Verified; Replacement CI Run Pending Push; Durable DB, Live Credentials, Supplier/Pricing Batches & Regulatory Sign-Offs Open)

---

## Verification Legend
- **Implemented:** Code present in repository.
- **Locally Tested:** Verified in this container via `npm ci`, `npm test`, `npm run lint`, and `npm run build`.
- **CI Verified:** Passed in remote GitHub Actions (`push`/`pull_request` to `main`).
- **Externally Verified:** Verified against real live/sandbox third-party gateway endpoints.
- **Awaiting Credentials:** Blocked pending merchant/supplier API credentials or onboarding.

---

## Readiness Matrix

| Area | Status | Verification Tier | Evidence / Blockers |
|---|---|---|---|
| Dependencies & Reproducible Install | **Fixed (Local Verified)** | **Locally Tested** (CI pending push) | Previous CI run `51976856508` failed with `ERESOLVE` (`vite@8.4.6` vs `esbuild@^0.25.0`). Aligned `esbuild` to `^0.28.0`, generated `package-lock.json` (`vite@8.3.5`, `esbuild@0.28.2`, `tsx@4.23.15`, `typescript@7.0.2`), switched CI to `npm ci`. Clean `npm ci --no-audit --no-fund` passed on Node `v22.24.0` (`420 packages`). Non-fatal `@firebase/*` `EBADENGINE` warnings noted (require Node `>=24.12.0`). |
| TypeScript, Build & Tests | **Pass (Batch 1 CI Fix)** | **Locally Tested** (CI pending push) | `npm test` **`89/89` passing**, `vite build` succeeded, `tsc --noEmit` 0 errors (`2026-12-26`). |
| Server Environment Mode & Security Headers | **Hardened (Local Verified)** | **Implemented & Locally Tested** | Vite dev middleware runs **only** for explicit `NODE_ENV=development`. `production`, `staging`, `preview`, `test`, unknown, empty, and unset envs serve `dist/index.html` or fail fast if missing. Strict nonce-based CSP, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, and HTTPS-only `PREVIEW_FRAME_ANCESTORS` preserved. |
| Security Hardening (Code Level) | **Hardened (Batch 1 Final)** | **Implemented & Locally Tested** | Fail-closed simulation gate (`NODE_ENV` explicit `development`/`test` + `ALLOW_DEV_SIMULATION === 'true'`), unsigned header trust removed, JWT + IDOR checks, Zod validation, `firestore.rules` tightened. Open: durable session/rate-limit store, server-side OAuth ID token verification, HttpOnly cookies, Firestore custom claims. |
| Payment Integrity (Code Level) | **Hardened** | **Implemented & Locally Tested** / **Awaiting Credentials** | Fail-closed signatures across all 5 adapters, dynamic adapter factory config, raw-body capture, timing-safe compares, PayFast remote ITN validator tested with mocked `VALID`/`INVALID` responses, idempotency ledger, currency/amount mismatch holds (`FULFILMENT_ON_HOLD`), honest manual-review refund gating. **Not Externally Verified:** Live/sandbox credentials required. |
| GitHub Actions CI | **Workflow Updated (`npm ci`)** | **Replacement Run Pending Push** | Prior run `https://github.com/kolelas/Mevo-Tech/actions/runs/51976856508` failed on `ERESOLVE`. Fix applied locally and `.github/workflows/ci.yml` updated to `npm ci`. Live replacement run URL unavailable until pushed from connected GitHub repo. |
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
