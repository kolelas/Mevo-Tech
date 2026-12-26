# MEVO TECH — Official Reference Library

**Document Status:** Active Standing Reference  
**Last Full Review:** `2026-12-26`  
**Mandatory Rule:** Before every implementation batch, integration, or production-readiness review, inspect this library and re-check the applicable official documentation URLs. Record discrepancies, API version changes, deprecations, and access limits here. Do not rely on outdated tutorials or unverified memory.

---

## Permanent Business Rules Anchoring This Library

1. **Product categories:** Electronics, computers, and technology accessories only.
2. **Suppliers:** International suppliers only.
3. **Customers:** South African and international.
4. **Fulfilment:** Dropshipping only.
5. **Inventory model:** No MEVO TECH-owned product inventory or warehouse fulfilment.
6. **Pricing model:** Hybrid combination of automatic supplier-cost/landed-cost pricing and manual administrator override control.

---

## 1. Frontend & TypeScript

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| React Documentation | https://react.dev/ | Meta / React Team | Component model, hooks, effects, state safety, concurrent rendering | `src/App.tsx`, `src/components/**`, `src/context/**` | 2026-12-26 | React 19 (`^19.0.1` in `package.json`) | Public. Verify React 19 peer compatibility when adding UI/testing libs. |
| TypeScript Handbook | https://www.typescriptlang.org/docs/ | Microsoft | Strict static typing, narrowing, module resolution, `tsc --noEmit` | Entire codebase (`tsconfig.json`, `src/**`, `server.ts`) | 2026-12-26 | TypeScript `^7.0.2` in `package.json` | Public. Confirm `tsconfig.json` strictness against TS 7 compiler changes before each batch. |
| Vite Guide | https://vite.dev/guide/ | Vite Core Team | Dev middleware, ESM bundling, production build (`vite build`), env prefix `VITE_` | `vite.config.ts`, `server.ts`, `index.html` | 2026-12-26 | Vite `^8.3.0` in `package.json` | Public. HMR disabled in AI Studio container (`DISABLE_HMR=true`). |
| Tailwind CSS v4 Docs | https://tailwindcss.com/docs | Tailwind Labs | Utility-first styling via `@import "tailwindcss";` and `@tailwindcss/vite` | `src/index.css`, all UI components | 2026-12-26 | Tailwind CSS `^4.3.3` in `package.json` | Public. |

---

## 2. Backend & API Architecture

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| Express.js Routing & API Reference | https://expressjs.com/en/4x/api.html | OpenJS Foundation | HTTP routing, middleware order, raw body handling (`verify`) for webhooks, `trust proxy` | `server.ts`, `src/server/api.ts` | 2026-12-26 | Express `^4.21.2` in `package.json` | Public. Accessible & current (`2026-12-26`). Note: Express 4.x EOL scheduled Dec 31, 2027 (upgrade to Express 5 planned in future maintenance). Raw-body capture wired in Batch 1. |
| Node.js Documentation | https://nodejs.org/docs/latest/api/ | OpenJS Foundation | `crypto` (`timingSafeEqual`, `randomInt`, `createHmac`, `scrypt`), `fetch`, test runner (`node:test`) | `src/server/security.ts`, `src/server/db.ts`, `src/server/payment/**`, `**/*.test.ts` | 2026-12-26 | Node.js LTS (container `v22.24.0`; `@types/node ^22.14.0`) | Public. Batch 1 replaced `===` signature checks with `timingSafeCompareSecret` and customer OTPs with `crypto.randomInt`. |
| Zod Schema Validation Docs | https://zod.dev/ | Colin McDonnell / Zod | Runtime request payload & webhook schema validation | `src/server/validation.ts`, `src/server/api.ts` | 2026-12-26 | Zod `^4.6.7` in `package.json` | Public. Wired across storefront, cart, reserve, customer auth/profile, checkout, payments, and admin mutation routes (`create/update` product/settings still validated inside `db.ts`). |
| express-rate-limit Docs | https://express-rate-limit.mintlify.app/ | Nathan Friedly / Community | Proxy-aware API throttling, brute-force & spam protection | `src/server/security.ts`, `server.ts` | 2026-12-26 | `^8.7.2` in `package.json` | Public. Currently uses in-memory store; distributed store required for multi-instance Cloud Run scaling. |

---

## 3. Firebase & Persistent Data

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| Firebase Cloud Firestore Documentation | https://firebase.google.com/docs/firestore | Google / Firebase | Document/collection data modeling, Enterprise edition quotas, queries, pagination, indexes | `src/lib/firebase.ts`, `firebase-blueprint.json`, `firestore.rules` (future DB persistence migration) | 2026-12-26 | Web SDK `^13.2.0`; DB `ai-studio-mevotechsouthafr-cab0a735-d175-4f64-8aa9-3145fb9a9021` (`hardy-handbook-tmn89`) | Public docs; free-tier Enterprise daily caps apply. **Major discrepancy:** `src/server/db.ts` is currently in-memory `Map` storage, not persisted to Firestore. |
| Firestore Security Rules Reference | https://firebase.google.com/docs/firestore/security/get-started | Google / Firebase | Role-based access, schema validation, list query safety, default deny | `firestore.rules` | 2026-12-26 | Rules Version `2` | Public. **Discrepancy:** Current rules allow unauthenticated `list` on `/coupons`, hardcoded admin emails, and permissive `create` on `/priceAlerts`. |
| Firebase Authentication Web Docs | https://firebase.google.com/docs/auth/web/start | Google / Firebase | Google Sign-In (`signInWithPopup` preferred for iframe environments), ID tokens | `src/lib/firebase.ts`, `src/context/AuthContext.tsx` | 2026-12-26 | Firebase JS SDK `^13.2.0` | Public. `signInWithRedirect` requires iframe allowlist configuration. |
| Firebase Admin SDK Docs | https://firebase.google.com/docs/admin/setup | Google / Firebase | Server-side ID token verification (`verifyIdToken`), IAM constraints | `package.json` (`firebase-admin ^14.5.0`, **unused in active server routes**) | 2026-12-26 | `firebase-admin ^14.5.0` | **Access limitation:** IAM-dependent Admin SDK Firestore writes/user management are unavailable on Google-hosted Starter Tier projects; `verifyIdToken` requires no IAM. Confirm project tier before wiring server-side Firestore. |
| Firebase Pricing & Enterprise Quotas | https://firebase.google.com/pricing#cloud-firestore | Google / Firebase | Daily free-tier read/write/update limits & billing thresholds | Operations & quota planning | 2026-12-26 | Current Enterprise Edition | Public. |

---

## 4. International Supplier APIs

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| CJdropshipping Developer Portal | https://developers.cjdropshipping.com/ | CJdropshipping | v2.0 REST API: `CJ-Access-Token` authentication, product catalog, variants, stock, freight calculation, order creation, tracking | Planned `src/server/suppliers/cjdropshipping.ts` adapter | 2026-12-26 | API v2.0 | **Access requirement:** Free developer access requires registered CJdropshipping account (*My CJ > Authorization > API > API Key*). Must verify SA/international electronics shipping lines, lithium-battery restrictions, and rate limits before live use. |
| BigBuy REST API Documentation | https://api.bigbuy.eu/rest/doc | BigBuy | Bearer-token REST API (`https://api.bigbuy.eu`): `/rest/catalog/*`, `/rest/catalog/stock/*`, `/rest/shipping/*`, `/rest/order/*` | Planned `src/server/suppliers/bigbuy.ts` adapter | 2026-12-26 | REST JSON API | **Access/eligibility requirement:** Requires paid BigBuy e-commerce/wholesale partnership pack for API key. **Unresolved question:** Confirm whether BigBuy supports direct dropshipping to South Africa (historically EU-focused) vs. international/EU customer destinations. |
| Supplier Evaluation Queue (Additional Candidates) | *To be researched & verified prior to Batch S2* | e.g., AliExpress Dropshipping API, Spocket, Syncee, Ingram Micro / TD SYNNEX regional feeds | Multi-supplier redundancy for genuine electronics/computers/accessories | Planned `SupplierAdapter` registry | 2026-12-26 | Not yet evaluated | Never fabricate endpoints; add official URLs only after checking live eligibility, warranty terms, and authenticity guarantees. |

---

## 5. Product Catalogue & Electronics Data

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| GS1 GTIN / Barcode Standards | https://www.gs1.org/standards/id-keys/gtin | GS1 | Standard global identifiers (EAN-13, UPC-A, GTIN-14) for deduplicating electronics across suppliers | Planned supplier catalog mapper & SKU normalization | 2026-12-26 | GS1 General Specifications | Public overview; licensed GTIN lookups require provider membership. |
| WCO Harmonized System (HS) Nomenclature | https://www.wcoomd.org/en/topics/nomenclature/instrument-and-tools/hs-nomenclature-2022-edition.aspx | World Customs Organization | 6-digit HS codes (e.g., Chapter 84/85 computers & electronics) for customs duty & import classification | Planned landed-cost & customs engine | 2026-12-26 | HS 2022 Edition | Public. Final 8-digit national tariff determination requires SARS Tariff Book / licensed customs broker review. |

---

## 6. Automated & Manual Pricing

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| Martin Fowler — Money Pattern (Integer Minor Units) | https://martinfowler.com/eaaCatalog/money.html | Martin Fowler | Integer-cent arithmetic to prevent floating-point rounding drift across FX & pricing | `src/utils/calculations.ts`, planned `src/utils/pricingEngine.ts` | 2026-12-26 | Canonical architecture reference | Public. Note existing codebase already uses integer cents (`priceCents`). |
| Internal Hybrid Pricing Specification | `/docs/architecture/DATA_MODEL.md` | MEVO TECH | Landed-cost formula, margin floors, manual override lock, unprofitable-SKU alerting, price history | Planned `src/utils/pricingEngine.ts` & Admin Pricing panel | 2026-12-26 | Draft v1 | Awaiting live FX provider and supplier shipping quotes before any margin can be marked "verified." |

---

## 7. Payment Integrations

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| PayFast Developer Portal (by Network) | https://developers.payfast.co.za/ | PayFast / Network | Hosted checkout signature, ITN validation (`POST /eng/query/validate`), Refunds API (`POST /refunds/{id}`, `GET /refunds/{id}`) | `src/server/payment/payfast.ts`, `src/server/security.ts` | 2026-12-26 | ITN + REST API v1 | Public. Batch 1 hardened sorted MD5 signing, timing-safe compare, live ITN validation helper, and honest `FAILED` manual-review refund response. Live credentials still required for external verification. |
| Paystack API Documentation | https://paystack.com/docs/api/ | Paystack | Transaction Initialize (`POST /transaction/initialize`), Refund (`POST /refund`), Webhook HMAC-SHA512 (`x-paystack-signature`) | `src/server/payment/paystack.ts`, `src/server/security.ts` | 2026-12-26 | REST API | Public. Batch 1 removed `!isConfigured()` bypass, added real `/transaction/initialize` call when configured, raw-body timing-safe HMAC-SHA512, and honest `FAILED` manual-review refund response. |
| Ozow Developer Documentation | https://docs.ozow.com/ | Ozow | Legacy Payments API `HashCheck` (SHA-512) vs. modern **One API** (`svix-id`, `svix-timestamp`, `svix-signature` webhooks) | `src/server/payment/ozow.ts`, `src/server/security.ts` | 2026-12-26 | Payments API / One API | Public. Batch 1 replaced unconditional `isValid: true` with fail-closed SHA-512 `HashCheck` verification; decide between legacy Payments API and One API prior to live onboarding. |
| Payflex Merchant Portal | https://payflex.co.za/ | Payflex (Zip Co) | South African BNPL onboarding & closed merchant API credentials | `src/server/payment/payflex.ts` | 2026-12-26 | Private merchant API | **Access limitation:** Self-service API/webhook spec gated behind approved onboarding. Batch 1 made `verifyWebhook` and `processRefund` fail closed pending credentials. |
| Cryptocurrency Gateway (Provider TBD) | *Pending merchant selection (e.g., Coinbase Commerce / BitPay / Luno)* | TBD | Real blockchain deposit addresses, webhook signature verification, FX locking | `src/server/payment/crypto.ts` | 2026-12-26 | Not selected | Batch 1 removed synthetic live-looking deposit address, blocked production initiation, enforced fail-closed HMAC-SHA256 webhook verification, and marked refunds manual-only. Regulatory review pending. |
| PCI Security Standards Council (PCI DSS) | https://www.pcisecuritystandards.org/ | PCI SSC | Cardholder data environment minimization (hosted/redirect SAQ-A checkout, zero raw PAN storage, TLS/webhook integrity) | `src/server/payment/**`, checkout flows | 2026-12-26 | PCI DSS v4.0 / v4.0.1 | Public portal & Document Library; live verified `2026-12-26`. MEVO TECH must remain hosted-checkout / tokenized only — never handle raw cardholder PANs on our servers. |

---

## 8. Currency Conversion & Financial Calculations

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| Frankfurter FX API Docs | https://frankfurter.dev/ | Frankfurter (Open Source) | Free central-bank reference exchange rates (`/v2/rates`, `/v2/currencies`), historical series, no API key required | Planned `src/server/fx/fxService.ts` | 2026-12-26 | API v2 (v1 legacy) | Public, no key required, general abuse rate limits. Confirm `ZAR` coverage & caching SLA (reference rates are daily, not real-time execution spreads). |
| Open Exchange Rates Docs | https://openexchangerates.org/documentation | Open Exchange Rates | Commercial JSON FX API (`latest.json`, `historical/`) for 200+ currencies | Optional fallback FX provider | 2026-12-26 | REST JSON API | Free tier limited to 1,000 req/month and USD base only; paid tier needed for commercial SLA & ZAR base. |
| European Central Bank (ECB) FX Data Portal | https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html | ECB | Official daily EUR reference exchange rates (XML/CSV/SDMX) | Upstream source backing Frankfurter | 2026-12-26 | Daily reference feeds | Public, no key required. Reference rates only — apply configurable FX buffer for card/bank conversion spreads. |

---

## 9. International Shipping & Tracking

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| DHL Express MyDHL API | https://developer.dhl.com/api-reference/dhl-express-mydhl-api | DHL Group | International air-freight rating, customs/commercial invoice data, waybills, shipment tracking | Planned international shipping/tracking adapter | 2026-12-26 | MyDHL API | Account & API approval required. |
| 17TRACK API Documentation | https://api.17track.net/ | 17TRACK | Unified cross-border courier tracking webhooks across China/EU/global carriers | Planned tracking aggregator for dropshipping orders | 2026-12-26 | API v2.2 | Paid quota after free tier; confirm carrier coverage for CJ/BigBuy shipments into ZA & international markets. |
| The Courier Guy / ShipLogic API | https://docs.shiplogic.com/ | The Courier Guy / ShipLogic | Last-mile SA domestic courier reference (note: dropshipping ships directly from international suppliers, only used if cross-docking/returns depot approved) | Informational only (must NOT violate no-warehouse rule) | 2026-12-26 | REST API | Not applicable to primary direct-from-supplier dropshipping unless reverse-logistics/local returns hub is formally approved. |

---

## 10. South African Customs & Tax

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| SARS Customs & Excise Portal | https://www.sars.gov.za/customs-and-excise/ | South African Revenue Service (SARS) | Tariff book, Customs Client Code (RLA registration), Import VAT ATV formula (`Customs Value + 10% uplift + non-rebated duties × 15%`), ad valorem excise | Planned landed-cost & SA checkout disclosure engine | 2026-12-26 | Current SARS rules | Public. **Unresolved question for human tax/customs advisor:** Confirm Incoterms (DDP vs. DDU/DAP), importer-of-record responsibilities for dropshipping, and updated SARS low-value e-commerce parcel rules. |
| SARS VAT 404 / Value-Added Tax Guide | https://www.sars.gov.za/types-of-tax/value-added-tax/ | SARS | Standard 15% VAT rules, tax invoice requirements, zero-rated exports vs. domestic supplies | `src/utils/calculations.ts`, checkout invoices | 2026-12-26 | Current VAT Act rules | Public. Do **not** hardcode 15% VAT for international non-ZA customer destinations without jurisdiction logic. |
| ICASA Type Approval | https://www.icasa.org.za/ | Independent Communications Authority of South Africa | Mandatory type approval for radio/RF equipment (Wi-Fi, Bluetooth, cellular, smartwatches) imported/sold in ZA | Supplier compliance vetting & product eligibility | 2026-12-26 | Current ECA regulations | Public. **Human compliance review required** before listing RF electronics for SA delivery. |
| NRCS Compulsory Specifications | https://www.nrcs.org.za/ | National Regulator for Compulsory Specifications | Letter of Authority (LOA) safety requirements for mains-powered electronics/appliances in ZA | Supplier compliance vetting & product eligibility | 2026-12-26 | NRCS Act 5 of 2008 | Public. **Human compliance review required** for chargers, power supplies, monitors, and desktops. |

---

## 11. International Tax & Consumer Obligations

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| South Africa Consumer Protection Act (Act 68 of 2008) & NCC | https://www.thencc.org.za/ | National Consumer Commission / the dtic | Implied warranty of quality (6-month repair/replace/refund rule), fair marketing, defective-goods rights | Storefront policy, returns/refunds workflow | 2026-12-26 | CPA 68 of 2008 | Public. Review how implied warranties interact with international dropshipping supplier return windows. |
| South Africa ECTA (Act 25 of 2002) | https://www.gov.za/documents/electronic-communications-and-transactions-act | Government of South Africa | Section 43 mandatory e-commerce disclosures, cooling-off periods (7 days for applicable online sales) | Storefront legal/footer disclosures, checkout confirmation | 2026-12-26 | ECTA 25 of 2002 | Public. Legal counsel review needed on statutory disclosures prior to launch. |
| EU Consumer Rights & VAT e-Commerce (OSS / IOSS) | https://vat-one-stop-shop.ec.europa.eu/ | European Commission | Import One-Stop Shop (IOSS) rules for distance sales into EU, cross-border VAT obligations | Planned multi-country tax engine | 2026-12-26 | EU VAT e-Commerce package | Public. Required if shipping direct to EU consumers; specialist tax advisor required for registration thresholds. |

---

## 12. Privacy & Data Protection

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| Information Regulator of South Africa (POPIA) | https://inforegulator.org.za/ | Information Regulator (SA) | POPIA compliance, Information Officer registration, direct marketing consent (Form 4), Section 22 breach notification (Form SCN1), cross-border transfers (Section 72) | Customer profiles, personalization/tracking engine, data export/deletion endpoints | 2026-12-26 | Act 4 of 2013 | Public. **Critical compliance check:** Sending customer shipping PII to international dropshipping suppliers triggers **POPIA Section 72** cross-border transfer rules; also confirm opt-in consent for behavioral ad profiling (`src/context/PersonalizationContext.tsx`). |
| EU GDPR Portal (Official Text) | https://eur-lex.europa.eu/eli/reg/2016/679/oj | European Union | Data subject rights, lawful basis, international data transfers, cookie/ad tracking consent | International customer flows, privacy controls | 2026-12-26 | Regulation (EU) 2016/679 | Public. Applies when serving EU residents. |

---

## 13. Security & Authentication

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| OWASP Top 10 (Web) | https://owasp.org/www-project-top-ten/ | OWASP Foundation | Core web vulnerability classes (Broken Access Control, Injection, Cryptographic Failures, SSRF) | Full codebase | 2026-12-26 | 2021 / current edition | Public. |
| OWASP API Security Top 10 | https://api-security.owasp.org/ | OWASP Foundation | API1 (BOLA), API2 (Broken Auth), API4 (Resource Consumption), API5 (BFLA), API10 (Unsafe API Consumption) | `src/server/api.ts`, `src/server/security.ts`, future supplier clients | 2026-12-26 | 2023 Edition | Public. Directly flags `x-customer-id` header trust and unverified webhook fallbacks found in audit. |
| OWASP ASVS | https://owasp.org/www-project-application-security-verification-standard/ | OWASP Foundation | Level 2 verification controls for e-commerce/financial apps | `/docs/architecture/SECURITY_MODEL.md`, `/docs/operations/PRODUCTION_READINESS.md` | 2026-12-26 | ASVS 4.0 / 5.0 | Public. |
| OWASP Session Management Cheat Sheet | https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html | OWASP Foundation | Token entropy, session invalidation on logout (`jti` revocation), short TTLs, HttpOnly/Secure cookie guidance | `src/server/security.ts`, `src/server/api.ts`, `src/services/api.ts` | 2026-12-26 | Current Living Standard | Public; live verified `2026-12-26`. Server enforces `jti` revocation & JWT expiration; client migration to HttpOnly cookies flagged as Batch 2 hardening. |
| OWASP Secrets Management Cheat Sheet | https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html | OWASP Foundation | Environment-isolated secrets, startup fail-closed validation, zero hardcoded keys, Secret Manager injection | `src/server/security.ts`, `.env.example`, payment adapters | 2026-12-26 | Current Living Standard | Public; live verified `2026-12-26`. `resolveSigningSecret` fails closed in `production`/`staging` when `< 24` chars; `.env.example` contains placeholders only. |
| Helmet.js Security Headers | https://helmetjs.github.io/ | Helmet Maintainers | Express HTTP hardening headers (CSP, HSTS, CORP, COOP) | `server.ts`, `src/server/securityHeaders.ts` | 2026-12-26 | `helmet ^8.3.0` | Public; live verified `2026-12-26`. Strict nonce-based CSP, `frame-ancestors 'none'`, `X-Frame-Options: DENY` default, and exact HTTPS-only `PREVIEW_FRAME_ANCESTORS` allowlist ignoring `Origin`/`Referer`. |

---

## 14. Testing & Quality Assurance

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| Node.js Built-in Test Runner | https://nodejs.org/api/test.html | OpenJS Foundation | Deterministic unit & integration testing (`node:test` + `node:assert/strict`) | `src/**/*.test.ts`, `npm test` | 2026-12-26 | Node.js LTS via `tsx --test` | Public. Current suite: **`94/94` passing tests** (includes `paymentIntegrity.test.ts`, `batch1Verification.test.ts`, `serverMode.test.ts`, and `securityRemediation.test.ts`). |
| OWASP CSV Injection Guidance | https://owasp.org/www-community/attacks/CSV_Injection | OWASP Foundation | Formula neutralization on exported admin CSV reports | `src/utils/adminMetrics.ts` (`sanitizeCsvCell`) | 2026-12-26 | Community standard | Public. |
| Playwright Testing Docs | https://playwright.dev/docs/intro | Microsoft | E2E browser verification, accessibility snapshots, console error checks | Verification workflow | 2026-12-26 | Container `playwright-cli` | Public. |

---

## 15. Deployment & Production Operations

| Reference Name | Official URL | Owner / Provider | What It Teaches / Controls | Dependent MEVO TECH Modules | Last Checked | Version / Edition | Access Limitations & Unresolved Questions |
|---|---|---|---|---|---|---|---|
| Google Cloud Run Documentation | https://cloud.google.com/run/docs | Google Cloud | Container deployment, HTTPS termination, secrets injection, autoscaling, statelessness | `Dockerfile`, `.dockerignore`, `server.ts` | 2026-12-26 | Current Cloud Run docs | Public. **Critical architectural limitation:** Cloud Run instances are ephemeral/stateless; in-memory `Map` storage in `src/server/db.ts` and in-memory JWT sessions/rate limits will lose state on restart or horizontal scaling. |
| Docker Best Practices | https://docs.docker.com/build/building/best-practices/ | Docker | Reproducible multi-stage Node.js images, non-root runtime, minimal attack surface | `Dockerfile`, `.dockerignore` | 2026-12-26 | Current | Public. |
| GitHub Actions / Secrets Docs | https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions | GitHub | CI checks, secret scanning, branch protection, commit traceability | Repo governance | 2026-12-26 | Current | **Discrepancy noted:** Current `/app/applet` container has no `.git` directory; Git history/CI verification must be run from the connected GitHub repository. |

---

## Revision Log

| Date | Reviewer | Summary |
|---|---|---|
| 2026-12-26 | Engineering Governance Pass | Initial Reference Library created covering all 15 mandatory domains with verified official URLs, versions matched to `package.json`, and discrepancies recorded against live codebase inspection. |
| 2026-12-26 | Batch 1 Governance & Remediation | Corrected Express reference URL to `4x`, recorded `REFERENCE_CHECK_LOG.md`, noted Zod v4 route wiring, updated payment adapter hardening statuses, and updated test baseline to `75/75` passing. |
| 2026-12-26 | Batch 1 Final Verification & Deep Audit | Added verified PCI DSS v4.0.1, OWASP Session Management & Secrets Management Cheat Sheets; corrected Helmet/CSP documentation (`securityHeaders.ts`); recorded Express 4.x EOL; updated Zod & Node crypto notes and `94/94` passing test suite baseline. |
