# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-26` (Post-Batch 1)  
**Overall Verdict:** **NOT PRODUCTION READY** (Security & Payment Code Hardened; Durable DB, Live Credentials, Supplier/Pricing Batches & Regulatory Sign-Offs Still Open)

---

## Readiness Matrix

| Area | Status | Evidence / Blockers |
|---|---|---|
| TypeScript, Build & Tests | **Pass (Batch 1)** | `npm test` **`75/75` passing**, `vite build` succeeded, `tsc --noEmit` 0 errors (`2026-12-26`). |
| Security Hardening (Code Level) | **Substantially Remediated (Batch 1)** | Unsigned header trust removed, JWT + IDOR checks enforced, plaintext password fallback removed, Zod validation active, sim routes blocked in prod, `postMessage` origin restricted, `firestore.rules` tightened. Open items: durable session/rate-limit store, server-side OAuth ID token verification, standalone CSP, HttpOnly cookies, Firestore custom claims. |
| Payment Integrity (Code Level) | **Hardened / Awaiting Live Verification** | Fail-closed signatures across all 5 adapters, raw-body capture, timing-safe compares, webhook idempotency ledger, currency/amount mismatch hold (`FULFILMENT_ON_HOLD`), honest manual-review refund gating. **BLOCKER:** No live merchant credentials or external end-to-end payment/refund verification yet. |
| Persistent Database | **BLOCKER** | Server (`src/server/db.ts`), admin sessions, and webhook idempotency ledger remain in volatile process memory. |
| Git Traceability & CI | **BLOCKER** | `/app/applet` has no `.git` directory; commit SHA & push must be performed from the connected GitHub repository. |
| Dropshipping Architecture Alignment | **BLOCKER** | Codebase still models domestic Sandton depot warehouse inventory (`onHandQuantity`, `reservedQuantity`, local courier copy). |
| International Supplier Integrations | **BLOCKER** | Zero supplier APIs connected (CJdropshipping, BigBuy pending credentials & eligibility review). |
| Hybrid Pricing & FX Engine | **BLOCKER** | No live FX conversion, landed-cost calculator, margin-floor check, manual-override lock, or price history table. |
| International Tax, Customs & Regulatory | **BLOCKER** | Hardcoded 15% ZA VAT & single ZAR currency. ICASA, NRCS, SARS customs/RLA, and EU IOSS reviews remain open for qualified human sign-off. |
| Privacy & POPIA Compliance | **INCOMPLETE** | Cross-border supplier PII transfer disclosures (POPIA Section 72), Information Officer registration, and ad-tracking consent flows need legal verification. |
| Transactional Email | **BLOCKER** | No real email delivery provider connected. |
| Monitoring, Backups & Recovery | **NOT STARTED** | No structured logging/alerting, error tracking, backup strategy, or disaster-recovery runbook yet. |
| Production Secrets & Config | **BLOCKER** | Production `JWT_SECRET`, `ADMIN_JWT_SECRET`, `ADMIN_PASSCODE`, payment keys, and supplier keys must be configured in Secret Manager (server now fails loudly in prod if JWT secrets are absent/weak). |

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
