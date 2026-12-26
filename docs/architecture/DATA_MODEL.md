# MEVO TECH — Data Model Specification

**Last Updated:** `2026-12-26`  
**Sources Inspected:** `src/types/index.ts`, `firebase-blueprint.json`, `src/server/db.ts`

---

## 1. Current As-Built Entities (In-Memory & Blueprint)

### Active In-Memory Stores (`src/server/db.ts`)
`products`, `orders`, `reservations`, `stockMovements`, `auditLogs`, `priceAlerts`, `abandonedCarts`, `customers`, `staff`, `supportTickets`, `claimedAdminAuth`, `reviews`, `coupons`, `promotionalBanners`, `thirdPartyAds`, `customerBehaviors`, `sessionCustomerLinks`, `settings`, `shippingMethods`.

### Current `firebase-blueprint.json` Collections
| Path | Blueprint Entity | Notes / Drift |
|---|---|---|
| `/products/{productId}` | `Product` | Models `onHand`, `reserved` ("Sandton depot"); missing supplier mapping, FX cost, margin, override lock fields. |
| `/orders/{orderId}` | `Order` | Single currency (`ZAR`); missing supplier PO linkage, multi-supplier split fulfilment, customs/Incoterms snapshot. |
| `/customers/{customerId}` | `Customer` | Stores `id`, `email`, `name`, `phone`, `emailVerified`, `status`, `createdAt`. |
| `/coupons/{couponCode}` | `Coupon` | `PERCENTAGE` or `FIXED_CENTS`, `minOrderCents`, `usageCount`. |
| `/priceAlerts/{alertId}` | `PriceAlert` | Drop alerts; needs strict owner/email verification. |
| `/settings/store` | `StoreSettings` | Missing FX spread, default margin floor, pricing automation flags, international tax mode. |

### Noticeable Type-vs-Blueprint Mismatches
- `src/types/index.ts` uses `onHandQuantity` / `reservedQuantity` / `isFeatured` while `firebase-blueprint.json` declares `onHand` / `reserved` / `featured`.
- Many active backend entities (`abandonedCarts`, `supportTickets`, `staff`, `thirdPartyAds`, `customerBehaviors`, `auditLogs`, `reviews`) are **not yet declared** in `firebase-blueprint.json`.

---

## 2. Target Dropshipping & Hybrid Pricing Entities (Planned)

> **Rule Compliance:** Zero MEVO TECH-owned warehouse inventory (`onHandQuantity` / `reservedQuantity` / `StockMovement` to be deprecated in favor of supplier-reported availability once supplier batch starts).

### `Supplier` (`suppliers/{supplierId}`)
- `id`: string (e.g., `cjdropshipping`, `bigbuy`)
- `displayName`: string
- `region`: string (`CN`, `EU`, `US`, `GLOBAL`)
- `adapterKey`: string
- `status`: `'planned' | 'sandbox' | 'active' | 'disabled'`
- `supportedDestinations`: string[] (ISO-3166-1 alpha-2 country codes)
- `supportsDirectTracking`: boolean
- `supportsCancellation`: boolean
- `lastHealthCheckAt`: ISO string | null
- *No secrets/API keys stored in database documents — env/Secret Manager only.*

### `SupplierProductLink` (`supplierLinks/{linkId}`)
- `id`, `productId`, `variantId` (optional)
- `supplierId`, `supplierProductId`, `supplierSku`, `supplierVariantId`
- `supplierCostMinor`: integer minor units in `supplierCurrency`
- `supplierCurrency`: ISO-4217 code (`USD`, `EUR`, `CNY`, etc.)
- `supplierAvailability`: `'in_stock' | 'low_stock' | 'out_of_stock' | 'unknown'`
- `supplierReportedQty`: number | null (never fabricated; `null` when supplier omits exact count)
- `estimatedDispatchHours`: number | null
- `hsCode`: string | null (requires customs/human confirmation before treating as authoritative)
- `lastSyncedAt`: ISO string
- `syncError`: string | null

### `ProductPricingRule` (`products/{productId}` embedded or `pricingRules/{productId}`)
- `pricingMode`: `'manual' | 'auto_recommend' | 'auto_apply'`
- `manualPriceLocked`: boolean (**invariant:** when `true`, automation MUST NEVER overwrite `retailPriceMinor`)
- `manualLockReason`: string | null
- `manualLockedByStaffId`: string | null
- `manualLockedAt`: ISO string | null
- `marginFloorPercent`: number (minimum gross margin floor)
- `targetMarginPercent`: number
- `fxRateSnapshot`: `{ base: string; quote: string; rate: number; source: string; fetchedAt: string; spreadBufferPercent: number } | null`
- `estimatedLandedCostMinor`: integer | null
- `landedCostConfidence`: `'complete' | 'partial_estimates' | 'incomplete'` (**invariant:** never advertise "guaranteed margin" unless `'complete'`)
- `recommendedPriceMinor`: integer | null
- `unprofitableAlertActive`: boolean
- `lastEvaluatedAt`: ISO string

### `PriceChangeHistory` (`priceHistory/{entryId}`)
- `id`, `productId`, `variantId`
- `previousPriceMinor`, `newPriceMinor`, `currency`
- `trigger`: `'manual_admin' | 'auto_approved_rule' | 'supplier_cost_change' | 'fx_rate_change' | 'promotion'`
- `actorId` (staff ID or `'pricing_engine'`)
- `reason`: string
- `costSnapshotMinor`: integer | null
- `estimatedMarginPercent`: number | null
- `createdAt`: ISO string

### `FxRateSnapshot` (`fxRates/{pair}`)
- `pair`: string (e.g., `USD_ZAR`, `EUR_ZAR`)
- `rate`: number
- `provider`: string (e.g., `frankfurter_v2`)
- `referenceDate`: YYYY-MM-DD (central bank reference date)
- `fetchedAt`: ISO string
- `staleAfterMs`: number

### `SupplierOrderFulfilment` (`orders/{orderId}/fulfilments/{fulfilmentId}`)
- `id`, `orderId`, `supplierId`
- `supplierOrderId`: string | null (null until confirmed by supplier API)
- `paymentVerifiedAt`: ISO string (**hard invariant:** non-null before any supplier submission)
- `paymentVerificationEvidence`: `{ provider: string; providerTxnId: string; webhookVerified: boolean; amountMatches: boolean }`
- `status`: `'awaiting_payment' | 'ready_to_submit' | 'submitted' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled' | 'failed_submission'`
- `idempotencyKey`: string (unique)
- `carrierName`: string | null
- `trackingNumber`: string | null
- `trackingUrl`: string | null
- `incoterms`: `'DDP' | 'DAP' | 'DDU' | 'TBD'`
- `retryCount`: number
- `lastError`: string | null
- `updatedAt`: ISO string

### `DestinationTaxRule` (`taxRules/{countryCode}`)
- `countryCode`: ISO-3166-1 alpha-2 (`ZA`, etc.)
- `vatRatePercent`: number | null (never assume global 15%)
- `dutyLookupMode`: `'broker_verified' | 'category_estimate' | 'unknown_customer_payable'`
- `complianceNotes`: string
- `verifiedByHuman`: boolean
- `lastReviewedAt`: ISO string | null
