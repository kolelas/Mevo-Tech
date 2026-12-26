# MEVO TECH — Production Readiness Checklist

**Last Evaluated:** `2026-12-26`  
**Overall Verdict:** **NOT PRODUCTION READY** (Pre-Production / Development Preview Only)

---

## Readiness Matrix

| Area | Status | Evidence / Blockers |
|---|---|---|
| TypeScript & Build (`tsc --noEmit`, `vite build`) | Pass (baseline) | Verified in prior session; `npm test` ran `67/67` passing on `2026-12-26`. |
| Persistent Database | **BLOCKER** | Server (`src/server/db.ts`) runs on volatile in-memory `Map` storage; restarts wipe all orders, products, users, and claimed admin credentials. |
| Git Traceability & CI | **BLOCKER** | Current `/app/applet` container has no `.git` repository; commit SHA cannot be verified from here. |
| Payment Gateway Verification | **BLOCKER** | All 5 payment adapters are sandbox/simulated or lack fail-closed signature verification and real Refund API calls. |
| Dropshipping Architecture Alignment | **BLOCKER** | Codebase still models domestic Sandton depot warehouse inventory (`onHandQuantity`, `reservedQuantity`, local courier dispatch copy). |
| International Supplier Integrations | **BLOCKER** | Zero supplier APIs connected (CJdropshipping, BigBuy pending credentials, eligibility check, and adapter code). |
| Hybrid Pricing & FX Engine | **BLOCKER** | No live FX conversion, landed-cost calculator, margin-floor check, manual-override lock, or price history table. |
| Security Hardening | **BLOCKER** | Open Critical/High findings in `docs/architecture/SECURITY_MODEL.md` (`x-customer-id` spoofing, simulation endpoints active, permissive `firestore.rules`, plaintext password fallback, wildcard `postMessage`). |
| International Tax, Customs & Regulatory | **BLOCKER** | Hardcoded 15% ZA VAT and single ZAR currency. ICASA (RF), NRCS (electrical safety), SARS customs/RLA, and EU IOSS reviews remain open for qualified human sign-off. |
| Privacy & POPIA Compliance | **INCOMPLETE** | Cross-border supplier PII transfer disclosures (POPIA Section 72), Information Officer registration, and ad-tracking consent flows need legal verification. |
| Transactional Email | **BLOCKER** | No real email delivery provider connected. |
| Monitoring, Backups & Recovery | **NOT STARTED** | No structured logging/alerting, error tracking, backup strategy, or disaster-recovery runbook yet. |
| Production Secrets & Config | **BLOCKER** | `.env.example` contains placeholder values; production `JWT_SECRET`, `ADMIN_JWT_SECRET`, `ADMIN_PASSCODE`, payment keys, and supplier keys must be configured in Secret Manager. |

---

## Go-Live Gates (Must All Be Green Before Public Launch)

1. Zero **Critical** or **High** findings open in `SECURITY_MODEL.md`.
2. Durable database connected and tested across server restarts (no in-memory data loss).
3. At least one payment provider verified end-to-end in live/sandbox with real signature validation, server-side confirmation, idempotency, and verified refund evidence.
4. Simulation endpoints removed or disabled in production builds.
5. At least one international supplier adapter connected, verified against live catalog/stock/shipping quote endpoints, and honoring payment-before-fulfilment gating.
6. Hybrid pricing engine live with manual override protection, FX rate staleness guard, and landed-cost confidence labels.
7. Qualified human sign-off completed for SARS customs/tax, ICASA/NRCS electronics eligibility, CPA/ECTA disclosures, and POPIA Section 72 compliance.
8. Real transactional email provider verified for order receipts, tracking updates, and password/verification flows.
