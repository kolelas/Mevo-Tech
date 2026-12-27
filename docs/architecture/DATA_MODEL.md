# MEVO TECH — Data Model Specification

**Last Updated:** `2026-12-27` (Batch 2 Commit `2b8f49e597a13d0699e0785086c5976861fb2ad5` CI Run `#232` / `52095517591` **`PASSED`**)  
**Sources Inspected:** `src/types/index.ts`, `src/db/schema.ts`, `src/data/categories.ts`, `drizzle/0000_batch2_durable_schema.sql`, `drizzle/0001_category_expansion.sql`, `src/server/persistence/postgresStore.ts`, `firebase-blueprint.json`

---

## 1. Authoritative Relational Schema (Batch 2 — PostgreSQL / Cloud SQL)

Batch 2 replaces the volatile in-memory `Map`/array stores for server runtime persistence with **23 durable PostgreSQL tables** defined in `src/db/schema.ts` and `drizzle/0000_batch2_durable_schema.sql`, plus the idempotent **12-category taxonomy migration** in `drizzle/0001_category_expansion.sql` (`src/data/categories.ts`):

- **12 Approved Top-Level Categories** (with deterministic scoped subcategory IDs `${categoryId}:${slug}`, legacy alias normalization, and strict Zod/`POST`/`PATCH` validation): `Computers & Laptops`, `Personal Electronics & Gadgets`, `Home & Office Electronics`, `Computer Components & Upgrades`, `Monitors & Displays`, `Audio, Headphones & Peripherals`, `Audio & Studio Equipment`, `Car Audio & Automotive Electronics`, `Networking & Smart Home`, `Gaming & Virtual Reality`, `Storage, Cables & Accessories`, `Power & Charging`.
- `drizzle/0001_category_expansion.sql` migrates all legacy aliases across `products`, `promotions`, `third_party_ads` (via `#>> '{}'` JSONB text extraction), and `customer_behavior_events` without modifying `sku`, `price_cents`, `on_hand_quantity`, or `orders`, and without fabricating products for empty departments. Verified idempotent across two consecutive Cloud SQL runs (`Run 1` normalized 3 stale behavior events; `Run 2` updated `0` rows).

| Table | Primary Key / Unique Constraints | Purpose & Concurrency Model |
|---|---|---|
| `products` | `id` (PK), `slug` (UNIQUE), `sku` (UNIQUE) | Product catalogue, integer-cent ZAR pricing, variants JSONB, `on_hand_quantity`, `reserved_quantity`. Locked via `SELECT ... ORDER BY id FOR UPDATE` during checkout & stock mutation. |
| `orders` | `id` (PK), `reference` (UNIQUE), `user_id` FK (`ON DELETE SET NULL`) | Server-verified order headers, immutable item snapshots JSONB, ZAR + 15% VAT breakdown, courier tracking, status history, and payment attempts summary. `user_id` clears cleanly on POPIA erasure while keeping anonymized financial ledger integrity. |
| `reservations` | `id` (PK) | 15-minute checkout stock holds (`ACTIVE`, `CONVERTED`, `RELEASED`, `EXPIRED`) linked by `session_id` / `order_reference`; swept atomically by `reapExpiredReservations()`. |
| `stock_movements` | `id` (PK) | Ledger of every inventory change (`RECEIPT`, `RESERVATION`, `RELEASE`, `DEDUCTION`, `ADJUSTMENT`, `DAMAGE`, `RETURN`) with before/after quantities and actor. |
| `users` | `uid` (PK), `email` (UNIQUE) | Customer profiles, bcrypt `$2a$`/`$2b$` password hashes (`password_hash`), CSPRNG OTP (`verification_code`, `verification_code_expires_at`, `verification_attempts`, `verified_at`), status (`active`, `restricted`, `blocked`), favourites, and default shipping address JSONB. |
| `staff_members` | `id` (PK), `email` (UNIQUE) | Admin & support directory with RBAC `role`, live `status` (`active`, `suspended`, `inactive`), and bcrypt `password_hash`. |
| `admin_bootstrap_config` | `id` (PK = `'default'`) | Atomic one-time first-admin claim row (`ON CONFLICT (id) DO NOTHING RETURNING id`) preventing concurrent bootstrap races. |
| `admin_sessions` | `jti` (PK) | Cross-instance admin JWT session revocation registry (`staff_id`, `role`, `expires_at`, `revoked_at`, `revoke_reason`). |
| `webhook_idempotency` | `id` (serial PK), `event_key` (UNIQUE) | Cross-instance webhook deduplication & 60-second lease takeover ledger (`CLAIMED` / `PROCESSED`, `claim_token`, `lease_expires_at`). |
| `payment_attempts` | `id` (PK) | Auditable payment initiation and webhook attempt history indexed by `order_reference` and `provider`. |
| `rate_limit_entries` | `key` (PK) | Shared multi-instance sliding/fixed-window rate-limit counter (`count`, `reset_at`) powering `PostgresRateLimitStore`. |
| `coupons` | `code` (PK) | Server-authoritative promo coupons (`PERCENTAGE` / `FIXED_CENTS`, min spend, expiry, `usage_count`, `max_uses`). |
| `promotions` | `id` (PK) | Active promotional campaign banners linked to categories and discount codes. |
| `third_party_ads` | `id` (PK) | Targeted non-competing software/support partner ad offers and behavioral signals. |
| `abandoned_carts` | `id` (PK), `recovery_token` (UNIQUE) | Live/abandoned checkout recovery records, tokenized recovery links, and reminder cooldown history. |
| `price_alerts` | `id` (PK) | Customer drop-alert targets (`customer_id`, `email`, `product_id`, `target_price_cents`, `status`). |
| `reviews` | `id` (PK), `product_id` | Verified and storefront product reviews. |
| `support_tickets` | `id` (PK), `reference` (UNIQUE) | Customer inquiries, RMA tickets, staff assignments, and message threads. |
| `customer_behavior_events` | `id` (PK) | Telemetry events for recommendations and tendency scoring (`customer_id`, `session_id`, `type`). |
| `newsletter_subscribers` | `id` (serial PK), `email` (UNIQUE) | Deduplicated newsletter subscriptions. |
| `audit_logs` | `id` (PK) | Security, payment, auth, inventory, and POPIA audit trail indexed by `timestamp` and `category`. |
| `store_settings` | `id` (PK = `'default'`) | Store branding, 15% VAT setting, free-shipping threshold, gateway toggles, and maintenance flag. |
| `shipping_methods` | `id` (PK) | Shipping tiers (`standard`, `express`, `economy`), integer-cent pricing, and delivery windows. |

### Key ACID Transactions Implemented (`src/server/persistence/postgresStore.ts`)
1. `createOrderWithReservationTx`: Locks requested `products` `ORDER BY id FOR UPDATE`, validates available stock, updates `reserved_quantity` and inserts `reservations` + `orders` + `audit_logs` + recovers matching `abandoned_carts` inside one rollback-safe transaction.
2. `processWebhookTransitionTx`: Locks `orders` `FOR UPDATE`, executes `canTransitionOrderStatus`, appends `payment_attempts`, and when transitioning to `PAID`, deducts `on_hand_quantity` + `reserved_quantity`, records `stock_movements` (`DEDUCTION`), marks `reservations` `CONVERTED`, and writes `audit_logs` inside one transaction.
3. `claimAdminBootstrap`: Claims `admin_bootstrap_config` atomically (`ON CONFLICT DO NOTHING`) and creates/updates the `owner` staff record in one transaction.
4. `deleteCustomerAccount`: Deletes the `users` row, scrubs PII on linked `orders` (`user_id = NULL`, `customer_email = 'anonymized@mevotech.co.za'`), clears `abandoned_carts` and `price_alerts`, and logs `POPIA_ACCOUNT_DELETED`.

---

## 2. Target Dropshipping & Hybrid Pricing Entities (Planned — Batch 3+)

> **Rule Compliance:** Once Batch 3 supplier onboarding begins, warehouse `onHandQuantity` / `reservedQuantity` fields will be supplemented/replaced by supplier-reported availability (`SupplierProductLink`, `SupplierOrderFulfilment`) while maintaining zero MEVO TECH-owned warehouse inventory.

### `Supplier` (`suppliers`) *(Planned Batch 3)*
- `id` (`cjdropshipping`, `bigbuy`), `displayName`, `region` (`CN`, `EU`, `US`, `GLOBAL`), `adapterKey`, `status` (`'planned' | 'sandbox' | 'active' | 'disabled'`), `supportedDestinations` (ISO-3166-1 alpha-2), `supportsDirectTracking`, `supportsCancellation`, `lastHealthCheckAt`.
- *No secrets/API keys stored in database tables — env/Secret Manager only.*

### `SupplierProductLink` (`supplier_product_links`) *(Planned Batch 3)*
- `id`, `productId`, `variantId`, `supplierId`, `supplierProductId`, `supplierSku`, `supplierVariantId`, `supplierCostMinor`, `supplierCurrency`, `supplierAvailability` (`'in_stock' | 'low_stock' | 'out_of_stock' | 'unknown'`), `supplierReportedQty` (never fabricated; nullable), `estimatedDispatchHours`, `hsCode`, `lastSyncedAt`, `syncError`.

### `ProductPricingRule` & `PriceChangeHistory` *(Planned Batch 3)*
- `pricingMode` (`'manual' | 'auto_recommend' | 'auto_apply'`), `manualPriceLocked` (**invariant:** automation MUST NEVER overwrite manually locked retail prices), `marginFloorPercent`, `targetMarginPercent`, `fxRateSnapshot`, `estimatedLandedCostMinor`, `landedCostConfidence` (`'complete' | 'partial_estimates' | 'incomplete'`), `recommendedPriceMinor`, `unprofitableAlertActive`.

### `FxRateSnapshot` & `DestinationTaxRule` *(Planned Batch 3)*
- `pair` (e.g. `USD_ZAR`), `rate`, `provider`, `referenceDate`, `fetchedAt`, `staleAfterMs`.
- `countryCode` (ISO-3166-1 alpha-2), `vatRatePercent` (nullable — never assume global 15%), `dutyLookupMode`, `verifiedByHuman`.

### `SupplierOrderFulfilment` *(Planned Batch 3)*
- `id`, `orderId`, `supplierId`, `supplierOrderId`, `paymentVerifiedAt` (**hard invariant:** non-null before any supplier submission), `paymentVerificationEvidence`, `status`, `idempotencyKey`, `carrierName`, `trackingNumber`, `trackingUrl`, `incoterms` (`'DDP' | 'DAP' | 'DDU' | 'TBD'`).
