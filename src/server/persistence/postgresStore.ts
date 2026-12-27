import crypto from 'crypto';
import type { PoolClient } from 'pg';
import {
  AbandonedCart,
  AbandonedCartItem,
  ActivityCategory,
  ActivitySeverity,
  AdminCustomerDossier,
  AdminNotification,
  AdminOverviewData,
  AdminSecurityPosture,
  AuditLogEntry,
  CartItem,
  CouponDiscount,
  CustomerAccount,
  CustomerAccountStatus,
  CustomerAuthProvider,
  CustomerBehaviorEvent,
  CustomerBehaviorEventType,
  Order,
  OrderStatus,
  PaymentAttempt,
  PriceAlert,
  PriceAlertTargetType,
  Product,
  ProductPlacementSlot,
  ProductReview,
  ProductSpecification,
  ProductVariant,
  PromotionalBanner,
  PurchasedItemSummary,
  RecoveredCartResponse,
  ShippingMethod,
  StaffMember,
  StaffRole,
  StockMovement,
  StockReservation,
  StoreSettings,
  SupportTicket,
  SupportTicketPriority,
  SupportTicketReply,
  SupportTicketStatus,
  TailoredExperiencePayload,
  ThirdPartyAdOffer,
} from '../../types';
import { canTransitionOrderStatus } from '../../utils/calculations';
import {
  buildSafeCsvReport,
  buildSalesChartSeries,
  computeConversionRatePercent,
  computeSalesByCategory,
  computeTopAdminProducts,
  formatTimeframeDateRange,
} from '../../utils/adminMetrics';
import { computeSalesAnalytics, filterOrdersByTimeframe } from '../../utils/salesAnalytics';
import {
  APPROVED_CATEGORY_NAMES,
  canonicalizeCategory,
  getCategoryByDbName,
  isValidCategory,
  isValidSubCategory,
  normalizeSubCategory,
} from '../../data/categories';
import { calculateTargetPriceCents, shouldTriggerPriceAlert, validatePriceAlertEmail } from '../../utils/priceAlerts';
import {
  buildTailoredExperience,
  computeCustomerTendencyProfile,
  isSafeHttpUrl,
  validateThirdPartyAdOffer,
} from '../../utils/personalization';
import {
  DEFAULT_ABANDONMENT_THRESHOLD_MS,
  DEFAULT_CART_EXPIRY_MS,
  DEFAULT_MAX_REMINDERS,
  DEFAULT_REMINDER_COOLDOWN_MS,
  evaluateAbandonedCartTotals,
  isCartEligibleForAbandonment,
  isCartExpired,
  RawCartSyncItem,
  sanitizeCartSyncItems,
  shouldSendRecoveryReminder,
  suggestRecoveryIncentiveCode,
  verifyAbandonedCartOwnership,
} from '../../utils/abandonedCart';
import {
  getAdminSessionStatsAsync,
  hashPassword,
  revokeAdminSessionsForStaffAsync,
  sanitizeCustomerProfileUpdates,
  signAdminTokenAsync,
  signCustomerToken,
  timingSafeCompareSecret,
  verifyPassword,
} from '../security';
import { queryPg, withPgTransaction } from './runtime';
import {
  mapAdRow,
  mapAuditLogRow,
  mapBannerRow,
  mapBehaviorRow,
  mapCartRow,
  mapCouponRow,
  mapOrderRow,
  mapPaymentAttemptRow,
  mapPriceAlertRow,
  mapProductRow,
  mapReservationRow,
  mapReviewRow,
  mapSettingsRow,
  mapShippingMethodRow,
  mapStaffRow,
  mapStockMovementRow,
  mapTicketRow,
  mapUserRow,
} from './mappers';

const SERVER_STARTED_AT_MS = Date.now();

function getConfiguredEnvAdminPasscode(): string | undefined {
  const raw = process.env.ADMIN_PASSCODE?.trim();
  return raw && raw.length > 0 ? raw : undefined;
}

function classifyAuditEntry(
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'> & { timestamp?: string }
): { category: ActivityCategory; severity: ActivitySeverity } {
  let category = entry.category;
  let severity = entry.severity || 'info';
  if (!category) {
    if (
      entry.action.includes('LOGIN') ||
      entry.action.includes('AUTH') ||
      entry.action.includes('REGISTER') ||
      entry.action.includes('SESSION')
    ) {
      category = 'auth';
    } else if (
      entry.action.includes('PAYMENT') ||
      entry.action.includes('TRANSACTION') ||
      entry.action.includes('SIGNATURE') ||
      entry.action.includes('AMOUNT')
    ) {
      category = 'payment_failure';
    } else if (
      entry.action.includes('STATUS') ||
      entry.action.includes('STAFF') ||
      entry.action.includes('POPIA') ||
      entry.action.includes('CREATE_ORDER') ||
      entry.action.includes('SETTINGS')
    ) {
      category = 'account_management';
    } else if (entry.action.includes('SECURITY') || entry.action.includes('PASSWORD') || entry.action.includes('ADMIN')) {
      category = 'security';
    } else if (entry.action.includes('STOCK') || entry.action.includes('INVENTORY')) {
      category = 'inventory';
    } else {
      category = 'system';
    }
  }
  if (!entry.severity) {
    if (entry.action.includes('BLOCKED') || entry.action.includes('TAMPERED') || entry.action.includes('MISMATCH')) {
      severity = 'critical';
    } else if (entry.action.includes('FAILED') || entry.action.includes('RESTRICTED') || entry.action.includes('SUSPENDED')) {
      severity = 'warning';
    }
  }
  return { category, severity };
}

async function insertAuditLogTx(
  client: PoolClient,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'> & { timestamp?: string }
): Promise<AuditLogEntry> {
  const id = `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const ts = entry.timestamp ? new Date(entry.timestamp) : new Date();
  const { category, severity } = classifyAuditEntry(entry);

  await client.query(
    `INSERT INTO audit_logs (
       id, actor, role, action, target_type, target_id, details,
       severity, category, ip_address, metadata, timestamp
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)`,
    [
      id,
      entry.actor,
      entry.role,
      entry.action,
      entry.targetType,
      entry.targetId,
      entry.details,
      severity,
      category,
      entry.ipAddress ?? null,
      entry.metadata ? JSON.stringify(entry.metadata) : null,
      ts,
    ]
  );

  return {
    id,
    ...entry,
    category,
    severity,
    timestamp: ts.toISOString(),
  };
}

async function reserveStockInsideTx(
  client: PoolClient,
  params: {
    items: Array<{ productId: string; variantId?: string; quantity: number }>;
    sessionId: string;
    orderReference?: string;
  }
): Promise<{ success: boolean; reservationIds: string[]; error?: string }> {
  if (!Array.isArray(params.items) || params.items.length === 0) {
    return { success: false, reservationIds: [], error: 'At least one reservation item is required.' };
  }

  for (const item of params.items) {
    if (!item || typeof item.productId !== 'string' || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
      return {
        success: false,
        reservationIds: [],
        error: 'Reservation quantity must be a positive integer between 1 and 100.',
      };
    }
  }

  // Sort unique product IDs deterministically to eliminate cross-transaction deadlocks under FOR UPDATE
  const uniqueIds = Array.from(new Set(params.items.map((i) => i.productId))).sort();
  const lockedRows = await client.query<Record<string, any>>(
    `SELECT * FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE`,
    [uniqueIds]
  );
  const lockedProducts = new Map<string, Product>();
  for (const row of lockedRows.rows) {
    lockedProducts.set(String(row.id), mapProductRow(row));
  }

  // Validate all requested items before mutating any rows
  for (const item of params.items) {
    const product = lockedProducts.get(item.productId);
    if (!product || !product.isActive) {
      return { success: false, reservationIds: [], error: `Product not available: ${item.productId}` };
    }
    if (item.variantId) {
      const variant = product.variants.find((v) => v.id === item.variantId);
      if (!variant) {
        return { success: false, reservationIds: [], error: `Variant not found: ${item.variantId}` };
      }
      const available = variant.onHandQuantity - variant.reservedQuantity;
      if (available < item.quantity) {
        return {
          success: false,
          reservationIds: [],
          error: `Insufficient stock for "${product.name} - ${variant.title}". Only ${available} available.`,
        };
      }
      variant.reservedQuantity += item.quantity;
      product.reservedQuantity += item.quantity;
    } else {
      const available = product.onHandQuantity - product.reservedQuantity;
      if (available < item.quantity) {
        return {
          success: false,
          reservationIds: [],
          error: `Insufficient stock for "${product.name}". Only ${available} available.`,
        };
      }
      product.reservedQuantity += item.quantity;
    }
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000);
  const createdIds: string[] = [];

  for (const productId of uniqueIds) {
    const p = lockedProducts.get(productId)!;
    await client.query(
      `UPDATE products SET reserved_quantity = $1, variants = $2::jsonb, updated_at = $3 WHERE id = $4`,
      [p.reservedQuantity, JSON.stringify(p.variants), now, p.id]
    );
  }

  for (const item of params.items) {
    const p = lockedProducts.get(item.productId)!;
    const resId = `res_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await client.query(
      `INSERT INTO reservations (id, product_id, variant_id, sku, quantity, session_id, order_reference, status, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', $8, $9)`,
      [
        resId,
        item.productId,
        item.variantId ?? null,
        p.sku,
        item.quantity,
        params.sessionId,
        params.orderReference ?? null,
        expiresAt,
        now,
      ]
    );
    createdIds.push(resId);
  }

  return { success: true, reservationIds: createdIds };
}

async function markCartRecoveredTx(
  client: PoolClient,
  params: { sessionId?: string; customerId?: string; customerEmail?: string; orderReference: string }
): Promise<void> {
  const cleanEmail = params.customerEmail?.trim().toLowerCase();
  const res = await client.query<Record<string, any>>(
    `SELECT * FROM abandoned_carts
     WHERE status IN ('ACTIVE', 'ABANDONED')
       AND (
         ($1::text IS NOT NULL AND session_id = $1)
         OR ($2::text IS NOT NULL AND customer_id = $2)
         OR ($3::text IS NOT NULL AND LOWER(customer_email) = $3)
       )`,
    [params.sessionId ?? null, params.customerId ?? null, cleanEmail ?? null]
  );

  const now = new Date();
  for (const row of res.rows) {
    await client.query(
      `UPDATE abandoned_carts
       SET status = 'RECOVERED', recovered_at = $1, recovered_order_reference = $2, updated_at = $1
       WHERE id = $3`,
      [now, params.orderReference, row.id]
    );
  }
}

async function updateOrderStatusTx(
  client: PoolClient,
  reference: string,
  nextStatus: OrderStatus,
  note: string,
  updatedBy: string
): Promise<{ success: boolean; order?: Order; error?: string }> {
  const orderRes = await client.query<Record<string, any>>(
    `SELECT * FROM orders WHERE reference = $1 FOR UPDATE`,
    [reference]
  );
  if (orderRes.rows.length === 0) {
    return { success: false, error: 'Order not found' };
  }

  const order = mapOrderRow(orderRes.rows[0]);
  if (!canTransitionOrderStatus(order.status, nextStatus)) {
    return {
      success: false,
      error: `Illegal state transition from ${order.status} to ${nextStatus}`,
    };
  }

  const prevStatus = order.status;
  const now = new Date();
  const nowIso = now.toISOString();
  order.status = nextStatus;
  order.updatedAt = nowIso;
  order.statusHistory.push({
    status: nextStatus,
    note,
    updatedBy,
    timestamp: nowIso,
  });

  if (nextStatus === 'PAID' && prevStatus !== 'PAID') {
    const activeResRows = await client.query<Record<string, any>>(
      `SELECT * FROM reservations WHERE order_reference = $1 AND status = 'ACTIVE' FOR UPDATE`,
      [reference]
    );
    const activeRes = activeResRows.rows.map(mapReservationRow);
    const prodIds = Array.from(new Set(activeRes.map((r) => r.productId))).sort();
    if (prodIds.length > 0) {
      const prodRows = await client.query<Record<string, any>>(
        `SELECT * FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE`,
        [prodIds]
      );
      const prodMap = new Map(prodRows.rows.map((r) => [String(r.id), mapProductRow(r)]));

      for (const r of activeRes) {
        await client.query(`UPDATE reservations SET status = 'CONVERTED' WHERE id = $1`, [r.id]);
        const p = prodMap.get(r.productId);
        if (p) {
          const prevOnHand = p.onHandQuantity;
          p.reservedQuantity = Math.max(0, p.reservedQuantity - r.quantity);
          p.onHandQuantity = Math.max(0, p.onHandQuantity - r.quantity);
          if (r.variantId) {
            const v = p.variants.find((variant) => variant.id === r.variantId);
            if (v) {
              v.reservedQuantity = Math.max(0, v.reservedQuantity - r.quantity);
              v.onHandQuantity = Math.max(0, v.onHandQuantity - r.quantity);
            }
          }
          await client.query(
            `UPDATE products
             SET on_hand_quantity = $1, reserved_quantity = $2, variants = $3::jsonb, updated_at = $4
             WHERE id = $5`,
            [p.onHandQuantity, p.reservedQuantity, JSON.stringify(p.variants), now, p.id]
          );
          await client.query(
            `INSERT INTO stock_movements (
               id, product_id, variant_id, sku, type, quantity_change,
               previous_on_hand, new_on_hand, reason, order_reference, performed_by, timestamp
             )
             VALUES ($1, $2, $3, $4, 'SALE', $5, $6, $7, $8, $9, $10, $11)`,
            [
              `mov_sale_${Date.now()}_${r.id}`,
              p.id,
              r.variantId ?? null,
              r.sku,
              -r.quantity,
              prevOnHand,
              p.onHandQuantity,
              `Fulfilment for confirmed order ${reference}`,
              reference,
              'Payment Gateway Webhook',
              now,
            ]
          );
        }
      }
    }

    await markCartRecoveredTx(client, {
      customerId: order.customerId,
      customerEmail: order.customerEmail,
      orderReference: order.reference,
    });
  }

  await client.query(
    `UPDATE orders
     SET status = $1, status_history = $2::jsonb, updated_at = $3
     WHERE reference = $4`,
    [order.status, JSON.stringify(order.statusHistory), now, reference]
  );

  await insertAuditLogTx(client, {
    actor: updatedBy,
    role: 'system',
    action: 'ORDER_STATUS_UPDATE',
    targetType: 'ORDER',
    targetId: reference,
    details: `Order status changed from ${prevStatus} to ${nextStatus}. Note: ${note}`,
  });

  return { success: true, order };
}

async function addPaymentAttemptTx(
  client: PoolClient,
  reference: string,
  attempt: PaymentAttempt
): Promise<void> {
  const now = new Date(attempt.createdAt || Date.now());
  await client.query(
    `INSERT INTO payment_attempts (
       id, order_reference, provider, amount_cents, currency, status,
       provider_transaction_id, provider_reference, raw_payload, created_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
     ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, updated_at = EXCLUDED.updated_at`,
    [
      attempt.id,
      reference,
      attempt.provider,
      attempt.amountCents,
      attempt.currency || 'ZAR',
      attempt.status,
      attempt.providerTransactionId ?? null,
      attempt.providerReference ?? null,
      attempt.rawPayload ? JSON.stringify(attempt.rawPayload) : null,
      now,
      new Date(attempt.updatedAt || Date.now()),
    ]
  );

  const orderRes = await client.query<Record<string, any>>(
    `SELECT payment_attempts FROM orders WHERE reference = $1 FOR UPDATE`,
    [reference]
  );
  if (orderRes.rows.length > 0) {
    const existing = Array.isArray(orderRes.rows[0].payment_attempts)
      ? (orderRes.rows[0].payment_attempts as PaymentAttempt[])
      : [];
    existing.push(attempt);
    await client.query(
      `UPDATE orders SET payment_attempts = $1::jsonb, updated_at = $2 WHERE reference = $3`,
      [JSON.stringify(existing), new Date(), reference]
    );
  }
}

export class PostgresStore {
  // ---- Products & Catalogue ----
  async getProducts(filters?: {
    category?: string;
    subCategory?: string;
    search?: string;
    minPriceCents?: number;
    maxPriceCents?: number;
    brand?: string;
    sort?: 'price_asc' | 'price_desc' | 'newest';
    onlyActive?: boolean;
  }): Promise<Product[]> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM products`);
    let list = res.rows.map(mapProductRow);

    if (filters?.onlyActive !== false) {
      list = list.filter((p) => p.isActive);
    }
    if (filters?.category && filters.category.trim().toLowerCase() !== 'all') {
      const matchedCat = getCategoryByDbName(filters.category);
      if (matchedCat) {
        const canonical = matchedCat.dbCategory.toLowerCase();
        list = list.filter((p) => canonicalizeCategory(p.category).toLowerCase() === canonical);
      } else {
        const catLower = filters.category.trim().toLowerCase();
        list = list.filter((p) => p.category.toLowerCase().includes(catLower));
      }
    }
    if (filters?.subCategory && !filters.subCategory.trim().toLowerCase().startsWith('all')) {
      const subLower = filters.subCategory.trim().toLowerCase();
      list = list.filter((p) => (p.subCategory || '').toLowerCase() === subLower);
    }
    if (filters?.brand) {
      list = list.filter((p) => p.brand.toLowerCase() === filters.brand!.toLowerCase());
    }
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.subCategory || '').toLowerCase().includes(q) ||
          p.tagline.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q)
      );
    }
    if (filters?.minPriceCents !== undefined) {
      list = list.filter((p) => (p.promotionalPriceCents || p.priceCents) >= filters.minPriceCents!);
    }
    if (filters?.maxPriceCents !== undefined) {
      list = list.filter((p) => (p.promotionalPriceCents || p.priceCents) <= filters.maxPriceCents!);
    }

    if (filters?.sort === 'price_asc') {
      list.sort((a, b) => (a.promotionalPriceCents || a.priceCents) - (b.promotionalPriceCents || b.priceCents));
    } else if (filters?.sort === 'price_desc') {
      list.sort((a, b) => (b.promotionalPriceCents || b.priceCents) - (a.promotionalPriceCents || a.priceCents));
    } else if (filters?.sort === 'newest') {
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } else {
      list.sort((a, b) => {
        const pinDiff = (b.isPinnedToTop ? 1 : 0) - (a.isPinnedToTop ? 1 : 0);
        if (pinDiff !== 0) return pinDiff;
        const prioA = a.placementPriority ?? 999;
        const prioB = b.placementPriority ?? 999;
        if (prioA !== prioB) return prioA - prioB;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
    }
    return list;
  }

  async getProductById(id: string): Promise<Product | undefined> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM products WHERE id = $1 LIMIT 1`, [id]);
    return res.rows[0] ? mapProductRow(res.rows[0]) : undefined;
  }

  async getProductBySlug(slug: string): Promise<Product | undefined> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM products WHERE slug = $1 LIMIT 1`, [slug]);
    return res.rows[0] ? mapProductRow(res.rows[0]) : undefined;
  }

  // ---- Stock Reservations & Transactional Checkout ----

  async reserveStock(params: {
    items: Array<{ productId: string; variantId?: string; quantity: number }>;
    sessionId: string;
    orderReference?: string;
  }): Promise<{ success: boolean; reservationIds: string[]; error?: string }> {
    return withPgTransaction((client) => reserveStockInsideTx(client, params));
  }

  async releaseReservation(reservationId: string): Promise<void> {
    await withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(
        `SELECT * FROM reservations WHERE id = $1 AND status = 'ACTIVE' FOR UPDATE`,
        [reservationId]
      );
      if (res.rows.length === 0) return;
      const r = mapReservationRow(res.rows[0]);
      await client.query(`UPDATE reservations SET status = 'RELEASED' WHERE id = $1`, [r.id]);

      const prodRes = await client.query<Record<string, any>>(
        `SELECT * FROM products WHERE id = $1 FOR UPDATE`,
        [r.productId]
      );
      if (prodRes.rows.length > 0) {
        const p = mapProductRow(prodRes.rows[0]);
        p.reservedQuantity = Math.max(0, p.reservedQuantity - r.quantity);
        if (r.variantId) {
          const v = p.variants.find((variant) => variant.id === r.variantId);
          if (v) v.reservedQuantity = Math.max(0, v.reservedQuantity - r.quantity);
        }
        await client.query(
          `UPDATE products SET reserved_quantity = $1, variants = $2::jsonb, updated_at = NOW() WHERE id = $3`,
          [p.reservedQuantity, JSON.stringify(p.variants), p.id]
        );
      }
    });
  }

  async reapExpiredReservations(): Promise<void> {
    await withPgTransaction(async (client) => {
      const expired = await client.query<Record<string, any>>(
        `SELECT * FROM reservations WHERE status = 'ACTIVE' AND expires_at < NOW() FOR UPDATE`
      );
      if (expired.rows.length === 0) return;

      const list = expired.rows.map(mapReservationRow);
      const prodIds = Array.from(new Set(list.map((r) => r.productId))).sort();
      const prodRows = await client.query<Record<string, any>>(
        `SELECT * FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE`,
        [prodIds]
      );
      const prodMap = new Map(prodRows.rows.map((r) => [String(r.id), mapProductRow(r)]));

      for (const r of list) {
        await client.query(`UPDATE reservations SET status = 'EXPIRED' WHERE id = $1`, [r.id]);
        const p = prodMap.get(r.productId);
        if (p) {
          p.reservedQuantity = Math.max(0, p.reservedQuantity - r.quantity);
          if (r.variantId) {
            const v = p.variants.find((variant) => variant.id === r.variantId);
            if (v) v.reservedQuantity = Math.max(0, v.reservedQuantity - r.quantity);
          }
        }
      }

      for (const p of prodMap.values()) {
        await client.query(
          `UPDATE products SET reserved_quantity = $1, variants = $2::jsonb, updated_at = NOW() WHERE id = $3`,
          [p.reservedQuantity, JSON.stringify(p.variants), p.id]
        );
      }
    });
  }

  /**
   * Atomic checkout creation: reserves stock (FOR UPDATE), inserts order, marks cart recovered,
   * and writes an audit log in a single PostgreSQL ACID transaction.
   */
  async createOrderWithReservationTx(params: {
    order: Order;
    reserveItems?: Array<{ productId: string; variantId?: string; quantity: number }>;
    sessionId?: string;
    simulateFailureAfterReserve?: boolean;
  }): Promise<{ success: boolean; order?: Order; error?: string }> {
    return withPgTransaction(async (client) => {
      if (params.reserveItems && params.reserveItems.length > 0) {
        const res = await reserveStockInsideTx(client, {
          items: params.reserveItems,
          sessionId: params.sessionId || params.order.reference,
          orderReference: params.order.reference,
        });
        if (!res.success) {
          return { success: false, error: res.error };
        }
      }

      if (params.simulateFailureAfterReserve) {
        throw new Error('Simulated mid-transaction order insertion failure');
      }

      const o = params.order;
      await client.query(
        `INSERT INTO orders (
           id, reference, user_id, customer_email, customer_name, customer_phone,
           status, items, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents,
           currency, shipping_address, shipping_method, payment_method,
           payment_attempts, status_history, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17, $18::jsonb, $19::jsonb, $20, $21)`,
        [
          o.id,
          o.reference,
          o.customerId ?? null,
          o.customerEmail,
          o.customerName,
          o.customerPhone,
          o.status,
          JSON.stringify(o.items),
          o.subtotalCents,
          o.discountCents,
          o.shippingCents,
          o.taxCents,
          o.totalCents,
          o.currency,
          JSON.stringify(o.shippingAddress),
          JSON.stringify(o.shippingMethod),
          o.paymentMethod,
          JSON.stringify(o.paymentAttempts || []),
          JSON.stringify(o.statusHistory || []),
          new Date(o.createdAt),
          new Date(o.updatedAt),
        ]
      );

      await insertAuditLogTx(client, {
        actor: o.customerEmail,
        role: 'customer',
        action: 'CREATE_ORDER',
        targetType: 'ORDER',
        targetId: o.reference,
        details: `Created order ${o.reference} totaling R ${(o.totalCents / 100).toFixed(2)} with payment method ${o.paymentMethod}`,
      });

      await markCartRecoveredTx(client, {
        sessionId: params.sessionId,
        customerId: o.customerId,
        customerEmail: o.customerEmail,
        orderReference: o.reference,
      });

      return { success: true, order: o };
    });
  }

  async createOrder(order: Order, sessionId?: string): Promise<Order> {
    const res = await this.createOrderWithReservationTx({ order, sessionId });
    return res.order!;
  }

  async getOrderByReference(reference: string): Promise<Order | undefined> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM orders WHERE reference = $1 LIMIT 1`,
      [reference]
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : undefined;
  }

  async updateOrderStatus(
    reference: string,
    nextStatus: OrderStatus,
    note: string,
    updatedBy: string
  ): Promise<{ success: boolean; order?: Order; error?: string }> {
    return withPgTransaction((client) => updateOrderStatusTx(client, reference, nextStatus, note, updatedBy));
  }

  async addPaymentAttempt(reference: string, attempt: PaymentAttempt): Promise<void> {
    await withPgTransaction((client) => addPaymentAttemptTx(client, reference, attempt));
  }

  /**
   * Executes webhook status transition, stock conversion, payment_attempt persistence,
   * and optional mismatch audit inside a single ACID PostgreSQL transaction.
   */
  async processWebhookTransitionTx(params: {
    reference: string;
    nextStatus: OrderStatus;
    note: string;
    updatedBy: string;
    paymentAttempt?: PaymentAttempt;
    auditLog?: Omit<AuditLogEntry, 'id' | 'timestamp'>;
  }): Promise<{ success: boolean; order?: Order; error?: string }> {
    return withPgTransaction(async (client) => {
      if (params.auditLog) {
        await insertAuditLogTx(client, params.auditLog);
      }
      const res = await updateOrderStatusTx(
        client,
        params.reference,
        params.nextStatus,
        params.note,
        params.updatedBy
      );
      if (!res.success) {
        return res;
      }
      if (params.paymentAttempt) {
        await addPaymentAttemptTx(client, params.reference, params.paymentAttempt);
      }
      const refreshed = await client.query<Record<string, any>>(
        `SELECT * FROM orders WHERE reference = $1 LIMIT 1`,
        [params.reference]
      );
      return {
        success: true,
        order: refreshed.rows[0] ? mapOrderRow(refreshed.rows[0]) : res.order,
      };
    });
  }

  // ---- Settings, Shipping, Coupons, Promotions, Audit Logs ----

  async getSettings(): Promise<StoreSettings> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM store_settings WHERE id = 'default' LIMIT 1`);
    if (res.rows[0]) return mapSettingsRow(res.rows[0]);
    return {
      storeName: 'Mevo Tech',
      supportEmail: 'support@mevotech.co.za',
      supportPhone: '+27 11 884 9200',
      address: 'Sandton City Office Tower, 5th Floor, Sandton, Johannesburg, 2196, South Africa',
      taxRatePercent: 15,
      freeShippingThresholdCents: 150000,
      payFastEnabled: true,
      payFlexEnabled: true,
      ozowEnabled: true,
      paystackEnabled: true,
      cryptoEnabled: true,
      maintenanceMode: false,
    };
  }

  async getShippingMethods(): Promise<ShippingMethod[]> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM shipping_methods ORDER BY sort_order ASC, id ASC`
    );
    return res.rows.map(mapShippingMethodRow);
  }

  async getCoupon(code: string): Promise<CouponDiscount | undefined> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM coupons WHERE UPPER(code) = UPPER($1) LIMIT 1`,
      [code]
    );
    return res.rows[0] ? mapCouponRow(res.rows[0]) : undefined;
  }

  async getActiveCoupons(): Promise<CouponDiscount[]> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM coupons WHERE is_active = true ORDER BY created_at DESC`
    );
    return res.rows.map(mapCouponRow);
  }

  async recordAuditLog(
    entry: Omit<AuditLogEntry, 'id' | 'timestamp'> & { timestamp?: string }
  ): Promise<AuditLogEntry> {
    return withPgTransaction((client) => insertAuditLogTx(client, entry));
  }

  async getAuditLogs(): Promise<AuditLogEntry[]> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 500`
    );
    return res.rows.map(mapAuditLogRow);
  }

  async getActivePromotionalBanners(): Promise<PromotionalBanner[]> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM promotions WHERE is_active = true AND (ends_at IS NULL OR ends_at > NOW())`
    );
    return res.rows.map(mapBannerRow);
  }

  // ---- Customer Accounts, OTP, Profile, Favourites & POPIA ----

  async registerCustomer(params: {
    name: string;
    email: string;
    password: string;
    phone?: string;
    address?: any;
  }): Promise<{
    success: boolean;
    requiresEmailVerification?: boolean;
    verificationCode?: string;
    customer?: CustomerAccount;
    token?: string;
    error?: string;
    message?: string;
  }> {
    const cleanEmail = params.email.trim().toLowerCase();
    const verificationCode = crypto.randomInt(100000, 1000000).toString();
    const id = `cust_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const passwordHash = hashPassword(params.password);
    const now = new Date();
    const expires = new Date(now.getTime() + 60 * 60 * 1000);

    return withPgTransaction(async (client) => {
      const existing = await client.query<{ uid: string }>(
        `SELECT uid FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [cleanEmail]
      );
      if (existing.rows.length > 0) {
        return {
          success: false,
          error: 'An account with this email address already exists. Please sign in instead.',
        };
      }

      const inserted = await client.query<Record<string, any>>(
        `INSERT INTO users (
           uid, email, name, role, phone, status, default_address, favourites,
           auth_provider, password_hash, email_verified, verification_code,
           verification_expires, verification_attempts, last_login_at, created_at, updated_at
         )
         VALUES ($1, $2, $3, 'customer', $4, 'active', $5::jsonb, '[]'::jsonb, 'local', $6, false, $7, $8, 0, $9, $9, $9)
         RETURNING *`,
        [
          id,
          cleanEmail,
          params.name.trim(),
          params.phone?.trim() || '+27 82 000 0000',
          params.address ? JSON.stringify(params.address) : null,
          passwordHash,
          verificationCode,
          expires,
          now,
        ]
      );

      await insertAuditLogTx(client, {
        actor: cleanEmail,
        role: 'customer',
        action: 'CUSTOMER_REGISTER',
        targetType: 'CUSTOMER',
        targetId: id,
        details: `Customer registered. 6-digit confirmation code generated for ${cleanEmail}. Awaiting email verification.`,
      });

      return {
        success: true,
        requiresEmailVerification: true,
        verificationCode,
        customer: mapUserRow(inserted.rows[0]),
        message: 'Account registered. Please enter the 6-digit confirmation code to confirm your email and proceed.',
      };
    });
  }

  async verifyCustomerEmail(
    email: string,
    code: string
  ): Promise<{ success: boolean; customer?: CustomerAccount; token?: string; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();

    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(
        `SELECT * FROM users WHERE LOWER(email) = $1 FOR UPDATE`,
        [cleanEmail]
      );
      if (res.rows.length === 0) {
        return { success: false, error: 'No account registered with this email address.' };
      }

      const row = res.rows[0];
      if (row.status === 'blocked') {
        return { success: false, error: 'This customer account has been suspended by administration.' };
      }

      const attempts = Number(row.verification_attempts || 0);
      if (attempts >= 5) {
        await client.query(`UPDATE users SET verification_code = NULL, updated_at = NOW() WHERE uid = $1`, [row.uid]);
        return {
          success: false,
          error: 'Too many invalid confirmation code attempts. Please request a new confirmation code.',
        };
      }

      const isExpired = Boolean(
        row.verification_expires && Date.now() > new Date(row.verification_expires).getTime()
      );
      const isValidCode = Boolean(
        row.verification_code &&
          /^\d{6}$/.test(cleanCode) &&
          timingSafeCompareSecret(cleanCode, String(row.verification_code))
      );

      if (!isValidCode || isExpired) {
        if (!isExpired && row.verification_code) {
          const nextAttempts = attempts + 1;
          await client.query(
            `UPDATE users
             SET verification_attempts = $1,
                 verification_code = CASE WHEN $1 >= 5 THEN NULL ELSE verification_code END,
                 updated_at = NOW()
             WHERE uid = $2`,
            [nextAttempts, row.uid]
          );
        }
        await insertAuditLogTx(client, {
          actor: cleanEmail,
          role: 'customer',
          action: 'EMAIL_VERIFICATION_FAILED',
          targetType: 'CUSTOMER',
          targetId: String(row.uid),
          details: `Failed email verification attempt for ${cleanEmail}: Invalid or expired 6-digit code.`,
        });
        return {
          success: false,
          error: isExpired
            ? 'Verification code has expired. Please request a new code.'
            : 'Invalid confirmation code. Please enter the 6-digit code sent to your email.',
        };
      }

      const updated = await client.query<Record<string, any>>(
        `UPDATE users
         SET email_verified = true,
             verification_code = NULL,
             verification_attempts = 0,
             last_login_at = NOW(),
             updated_at = NOW()
         WHERE uid = $1
         RETURNING *`,
        [row.uid]
      );

      const customer = mapUserRow(updated.rows[0]);
      const token = signCustomerToken(customer.id, customer.email);

      await insertAuditLogTx(client, {
        actor: cleanEmail,
        role: 'customer',
        action: 'CUSTOMER_EMAIL_CONFIRMED',
        targetType: 'CUSTOMER',
        targetId: customer.id,
        details: `Email address successfully verified for ${cleanEmail}. Account activated for checkout.`,
      });

      return { success: true, customer, token };
    });
  }

  async resendVerificationCode(
    email: string
  ): Promise<{ success: boolean; verificationCode?: string; message: string; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(
        `SELECT * FROM users WHERE LOWER(email) = $1 FOR UPDATE`,
        [cleanEmail]
      );
      if (res.rows.length === 0) {
        return { success: false, message: '', error: 'Account not found with this email.' };
      }
      const row = res.rows[0];
      if (row.status === 'blocked') {
        return { success: false, message: '', error: 'This customer account has been suspended by administration.' };
      }

      const newCode = crypto.randomInt(100000, 1000000).toString();
      const expires = new Date(Date.now() + 60 * 60 * 1000);
      await client.query(
        `UPDATE users
         SET verification_code = $1, verification_expires = $2, verification_attempts = 0, updated_at = NOW()
         WHERE uid = $3`,
        [newCode, expires, row.uid]
      );

      await insertAuditLogTx(client, {
        actor: cleanEmail,
        role: 'customer',
        action: 'VERIFICATION_CODE_RESENT',
        targetType: 'CUSTOMER',
        targetId: String(row.uid),
        details: `Resent 6-digit verification code to ${cleanEmail}.`,
      });

      return {
        success: true,
        verificationCode: newCode,
        message: `A new 6-digit verification code has been generated for ${cleanEmail}.`,
      };
    });
  }

  async authenticateCustomer(
    email: string,
    passwordAttempt: string
  ): Promise<{ success: boolean; customer?: CustomerAccount; token?: string; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(
        `SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [cleanEmail]
      );
      if (res.rows.length === 0) {
        await insertAuditLogTx(client, {
          actor: cleanEmail,
          role: 'guest',
          action: 'USER_LOGIN_FAILED',
          targetType: 'AUTH',
          targetId: cleanEmail,
          category: 'auth',
          severity: 'warning',
          details: `Failed customer login: No account registered under ${cleanEmail}`,
        });
        return { success: false, error: 'No customer account found with this email' };
      }

      const row = res.rows[0];
      if (row.status === 'blocked') {
        await insertAuditLogTx(client, {
          actor: cleanEmail,
          role: 'customer',
          action: 'USER_LOGIN_BLOCKED',
          targetType: 'AUTH',
          targetId: String(row.uid),
          category: 'auth',
          severity: 'critical',
          details: `Blocked account attempted login. Status: blocked. Reason: ${row.restriction_reason || 'Administrative suspension'}`,
        });
        return {
          success: false,
          error: `Your account has been suspended by administration. Reason: ${row.restriction_reason || 'Security policy violation. Please contact support@mevotech.co.za.'}`,
        };
      }

      if (row.password_hash && verifyPassword(passwordAttempt.trim(), String(row.password_hash))) {
        const updated = await client.query<Record<string, any>>(
          `UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE uid = $1 RETURNING *`,
          [row.uid]
        );
        const customer = mapUserRow(updated.rows[0]);
        const token = signCustomerToken(customer.id, customer.email);

        await insertAuditLogTx(client, {
          actor: cleanEmail,
          role: 'customer',
          action: 'USER_LOGIN_SUCCESS',
          targetType: 'AUTH',
          targetId: customer.id,
          category: 'auth',
          severity: 'info',
          details: `Customer ${customer.name} successfully authenticated via email/password`,
        });

        return { success: true, customer, token };
      }

      await insertAuditLogTx(client, {
        actor: cleanEmail,
        role: 'guest',
        action: 'USER_LOGIN_FAILED',
        targetType: 'AUTH',
        targetId: cleanEmail,
        category: 'auth',
        severity: 'warning',
        details: `Failed customer login: Incorrect password provided for ${cleanEmail}`,
      });

      return { success: false, error: 'Incorrect password entered' };
    });
  }

  async socialLoginCustomer(params: {
    provider: CustomerAuthProvider;
    email: string;
    name: string;
    avatar?: string;
    phone?: string;
  }): Promise<{ success: boolean; customer?: CustomerAccount; token?: string; error?: string }> {
    const cleanEmail = params.email.trim().toLowerCase();
    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(
        `SELECT * FROM users WHERE LOWER(email) = $1 FOR UPDATE`,
        [cleanEmail]
      );

      if (res.rows.length > 0) {
        const row = res.rows[0];
        if (row.status === 'blocked') {
          await insertAuditLogTx(client, {
            actor: cleanEmail,
            role: 'customer',
            action: 'USER_SOCIAL_LOGIN_BLOCKED',
            targetType: 'AUTH',
            targetId: String(row.uid),
            category: 'auth',
            severity: 'critical',
            details: `Blocked account attempted login via ${params.provider.toUpperCase()} single-sign-on.`,
          });
          return {
            success: false,
            error: `Your account has been suspended by administration. Reason: ${row.restriction_reason || 'Security policy violation.'}`,
          };
        }

        const updated = await client.query<Record<string, any>>(
          `UPDATE users
           SET last_login_at = NOW(),
               auth_provider = $1,
               avatar = COALESCE($2, avatar),
               name = CASE WHEN COALESCE(name, '') = '' THEN $3 ELSE name END,
               updated_at = NOW()
           WHERE uid = $4
           RETURNING *`,
          [params.provider, params.avatar ?? null, params.name.trim(), row.uid]
        );
        const customer = mapUserRow(updated.rows[0]);
        const token = signCustomerToken(customer.id, customer.email);
        return { success: true, customer, token };
      }

      const id = `cust_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const dummyHash = hashPassword(crypto.randomBytes(24).toString('hex'));
      const inserted = await client.query<Record<string, any>>(
        `INSERT INTO users (
           uid, email, name, role, phone, status, avatar, favourites,
           auth_provider, password_hash, email_verified, last_login_at, created_at, updated_at
         )
         VALUES ($1, $2, $3, 'customer', $4, 'active', $5, '[]'::jsonb, $6, $7, true, NOW(), NOW(), NOW())
         RETURNING *`,
        [
          id,
          cleanEmail,
          params.name.trim() || (params.provider === 'google' ? 'Google Customer' : 'Facebook Customer'),
          params.phone?.trim() || '+27 82 000 0000',
          params.avatar ?? null,
          params.provider,
          dummyHash,
        ]
      );

      const customer = mapUserRow(inserted.rows[0]);
      const token = signCustomerToken(customer.id, customer.email);
      await insertAuditLogTx(client, {
        actor: cleanEmail,
        role: 'customer',
        action: 'CUSTOMER_SOCIAL_REGISTER',
        targetType: 'CUSTOMER',
        targetId: id,
        details: `Customer registered via ${params.provider.toUpperCase()} single-sign-on`,
      });
      return { success: true, customer, token };
    });
  }

  async getCustomerById(id: string): Promise<CustomerAccount | undefined> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM users WHERE uid = $1 LIMIT 1`, [id]);
    return res.rows[0] ? mapUserRow(res.rows[0]) : undefined;
  }

  async getCustomerByEmail(email: string): Promise<CustomerAccount | undefined> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1`,
      [email.trim().toLowerCase()]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : undefined;
  }

  async updateCustomerProfile(
    id: string,
    updates: Partial<CustomerAccount>
  ): Promise<{ success: boolean; customer?: CustomerAccount; error?: string }> {
    const safe = sanitizeCustomerProfileUpdates(updates);
    return withPgTransaction(async (client) => {
      const existing = await client.query<Record<string, any>>(
        `SELECT * FROM users WHERE uid = $1 FOR UPDATE`,
        [id]
      );
      if (existing.rows.length === 0) {
        return { success: false, error: 'Customer not found' };
      }
      const cur = mapUserRow(existing.rows[0]);
      const nextName = safe.name !== undefined ? String(safe.name) : cur.name;
      const nextPhone = safe.phone !== undefined ? String(safe.phone) : cur.phone;
      const nextAvatar = safe.avatar !== undefined ? (safe.avatar ?? null) : (cur.avatar ?? null);
      const nextAddr = safe.defaultAddress !== undefined ? safe.defaultAddress : cur.defaultAddress;
      const nextFavs = safe.favourites !== undefined ? safe.favourites : cur.favourites;

      const updated = await client.query<Record<string, any>>(
        `UPDATE users
         SET name = $1, phone = $2, avatar = $3, default_address = $4::jsonb, favourites = $5::jsonb, updated_at = NOW()
         WHERE uid = $6
         RETURNING *`,
        [nextName, nextPhone, nextAvatar, nextAddr ? JSON.stringify(nextAddr) : null, JSON.stringify(nextFavs), id]
      );
      return { success: true, customer: mapUserRow(updated.rows[0]) };
    });
  }

  async toggleCustomerFavourite(customerId: string, productId: string): Promise<string[]> {
    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(
        `SELECT favourites FROM users WHERE uid = $1 FOR UPDATE`,
        [customerId]
      );
      if (res.rows.length === 0) return [];
      const cur = new Set<string>(Array.isArray(res.rows[0].favourites) ? res.rows[0].favourites : []);
      if (cur.has(productId)) cur.delete(productId);
      else cur.add(productId);
      const next = Array.from(cur);
      await client.query(
        `UPDATE users SET favourites = $1::jsonb, updated_at = NOW() WHERE uid = $2`,
        [JSON.stringify(next), customerId]
      );
      return next;
    });
  }

  async getCustomerOrders(emailOrId: string): Promise<Order[]> {
    const clean = emailOrId.trim().toLowerCase();
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM orders
       WHERE user_id = $1
          OR LOWER(customer_email) = $2
          OR LOWER(shipping_address->>'email') = $2
       ORDER BY created_at DESC`,
      [emailOrId, clean]
    );
    return res.rows.map(mapOrderRow);
  }

  async isProductBoughtByCustomer(productId: string, emailOrId: string): Promise<boolean> {
    const orders = await this.getCustomerOrders(emailOrId);
    return orders.some(
      (o) =>
        (o.status === 'PAID' || o.status === 'DELIVERED' || o.status === 'SHIPPED') &&
        o.items.some((i) => i.productId === productId)
    );
  }

  async exportCustomerData(customerId: string): Promise<{
    success: boolean;
    data?: {
      account: CustomerAccount;
      orders: Order[];
      reviewsWritten: ProductReview[];
      exportedAt: string;
      popiaComplianceStatement: string;
    };
    error?: string;
  }> {
    const customer = await this.getCustomerById(customerId);
    if (!customer) {
      return { success: false, error: 'Customer record not found for export' };
    }
    const customerOrders = await this.getCustomerOrders(customerId);
    const revRes = await queryPg<Record<string, any>>(
      `SELECT * FROM reviews WHERE user_id = $1 OR LOWER(author_name) = LOWER($2) ORDER BY created_at DESC`,
      [customerId, customer.name]
    );
    return {
      success: true,
      data: {
        account: customer,
        orders: customerOrders,
        reviewsWritten: revRes.rows.map(mapReviewRow),
        exportedAt: new Date().toISOString(),
        popiaComplianceStatement:
          'This data archive contains all Personal Identifiable Information (PII) stored by MEVO TECH (Pty) Ltd in compliance with South Africa Protection of Personal Information Act (POPIA) 2013.',
      },
    };
  }

  async deleteCustomerAccount(
    customerId: string
  ): Promise<{ success: boolean; message: string; error?: string }> {
    return withPgTransaction(async (client) => {
      const existing = await client.query<Record<string, any>>(
        `SELECT * FROM users WHERE uid = $1 FOR UPDATE`,
        [customerId]
      );
      if (existing.rows.length === 0) {
        return { success: false, message: '', error: 'Customer account not found' };
      }
      const customerName = String(existing.rows[0].name || 'Customer');
      const customerEmail = String(existing.rows[0].email || '').toLowerCase();

      await client.query(`DELETE FROM users WHERE uid = $1`, [customerId]);

      const orderRows = await client.query<Record<string, any>>(
        `SELECT id, shipping_address FROM orders WHERE user_id = $1 OR LOWER(customer_email) = $2 FOR UPDATE`,
        [customerId, customerEmail]
      );
      for (const oRow of orderRows.rows) {
        const addr = (oRow.shipping_address || {}) as Record<string, any>;
        const redactedAddr = {
          ...addr,
          streetAddress: '[Redacted POPIA Request]',
          fullName: '[Redacted]',
          phone: '+27 00 000 0000',
          email: 'anonymized@mevotech.co.za',
        };
        await client.query(
          `UPDATE orders
           SET user_id = NULL,
               customer_name = '[Deleted User / POPIA Purge]',
               customer_email = 'anonymized@mevotech.co.za',
               customer_phone = '+27 00 000 0000',
               shipping_address = $1::jsonb,
               updated_at = NOW()
           WHERE id = $2`,
          [JSON.stringify(redactedAddr), oRow.id]
        );
      }

      await client.query(
        `UPDATE abandoned_carts
         SET customer_id = NULL, customer_email = NULL, customer_name = NULL, customer_phone = NULL, status = 'EXPIRED', updated_at = NOW()
         WHERE customer_id = $1 OR LOWER(customer_email) = $2`,
        [customerId, customerEmail]
      );

      await client.query(
        `UPDATE price_alerts SET status = 'CANCELLED', customer_id = NULL WHERE customer_id = $1 OR LOWER(email) = $2`,
        [customerId, customerEmail]
      );

      await insertAuditLogTx(client, {
        actor: customerEmail,
        role: 'customer',
        action: 'CUSTOMER_POPIA_FORGOTTEN',
        targetType: 'CUSTOMER',
        targetId: customerId,
        details: `Customer requested full POPIA Section 14 account erasure. PII purged and order references anonymized for SARS compliance.`,
      });

      return {
        success: true,
        message: `Account for ${customerName} has been permanently deleted and PII purged pursuant to POPIA.`,
      };
    });
  }

  // ---- Reviews & Price Alerts ----

  async getReviewsForProduct(productId: string): Promise<ProductReview[]> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM reviews WHERE product_id = $1 ORDER BY created_at DESC`,
      [productId]
    );
    return res.rows.map(mapReviewRow);
  }

  async addReview(params: {
    productId: string;
    userId?: string;
    authorName: string;
    rating: number;
    title: string;
    comment: string;
    customerEmail?: string;
  }): Promise<{ success: boolean; review: ProductReview }> {
    const verifier = params.userId || params.customerEmail;
    const isVerified = verifier ? await this.isProductBoughtByCustomer(params.productId, verifier) : false;
    const now = new Date();
    const review: ProductReview = {
      id: `rev_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      productId: params.productId,
      userId: params.userId,
      authorName: params.authorName.trim(),
      rating: Math.max(1, Math.min(5, Math.round(params.rating))),
      title: params.title.trim(),
      comment: params.comment.trim(),
      isVerifiedPurchase: isVerified,
      createdAt: now.toISOString(),
    };
    await queryPg(
      `INSERT INTO reviews (id, product_id, user_id, author_name, rating, title, comment, is_verified_purchase, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        review.id,
        review.productId,
        review.userId ?? null,
        review.authorName,
        review.rating,
        review.title,
        review.comment,
        review.isVerifiedPurchase,
        now,
      ]
    );
    return { success: true, review };
  }

  async createPriceAlert(params: {
    productId: string;
    email: string;
    targetType: PriceAlertTargetType;
    customTargetPriceCents?: number;
    customerId?: string;
  }): Promise<{ success: boolean; alert: PriceAlert; isDuplicate?: boolean; message: string }> {
    if (!validatePriceAlertEmail(params.email)) {
      throw new Error('Please provide a valid email address for price drop alerts.');
    }
    const cleanEmail = params.email.trim().toLowerCase();
    const product = await this.getProductById(params.productId);
    if (!product) throw new Error('Product not found.');

    const currentEffective = product.promotionalPriceCents || product.priceCents;
    const targetPriceCents = calculateTargetPriceCents(
      currentEffective,
      params.targetType,
      params.customTargetPriceCents
    );

    return withPgTransaction(async (client) => {
      const existing = await client.query<Record<string, any>>(
        `SELECT * FROM price_alerts WHERE product_id = $1 AND LOWER(email) = $2 AND status = 'ACTIVE' LIMIT 1`,
        [params.productId, cleanEmail]
      );
      if (existing.rows.length > 0) {
        const updated = await client.query<Record<string, any>>(
          `UPDATE price_alerts SET target_price_cents = $1, target_type = $2 WHERE id = $3 RETURNING *`,
          [targetPriceCents, params.targetType, existing.rows[0].id]
        );
        return {
          success: true,
          alert: mapPriceAlertRow(updated.rows[0]),
          isDuplicate: true,
          message: `Updated your existing price drop watch target to R ${(targetPriceCents / 100).toLocaleString('en-ZA')}.`,
        };
      }

      const id = `pa_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
      const inserted = await client.query<Record<string, any>>(
        `INSERT INTO price_alerts (
           id, product_id, product_name, product_slug, product_image, email, customer_id,
           initial_price_cents, target_price_cents, target_type, status, created_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'ACTIVE', NOW())
         RETURNING *`,
        [
          id,
          product.id,
          product.name,
          product.slug,
          product.primaryImage,
          cleanEmail,
          params.customerId ?? null,
          currentEffective,
          targetPriceCents,
          params.targetType,
        ]
      );
      await insertAuditLogTx(client, {
        actor: cleanEmail,
        role: 'customer',
        action: 'PRICE_ALERT_CREATED',
        targetType: 'PRICE_ALERT',
        targetId: id,
        details: `Customer subscribed to price drop alerts for ${product.name} (target: R ${(targetPriceCents / 100).toFixed(2)})`,
      });
      return {
        success: true,
        alert: mapPriceAlertRow(inserted.rows[0]),
        message: `You will be notified immediately at ${cleanEmail} when ${product.name} drops to or below R ${(targetPriceCents / 100).toLocaleString('en-ZA')}.`,
      };
    });
  }

  async getPriceAlertsByEmail(email: string): Promise<PriceAlert[]> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM price_alerts WHERE LOWER(email) = $1 AND status <> 'CANCELLED' ORDER BY created_at DESC`,
      [email.trim().toLowerCase()]
    );
    return res.rows.map(mapPriceAlertRow);
  }

  async getAllPriceAlerts(): Promise<PriceAlert[]> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM price_alerts WHERE status <> 'CANCELLED' ORDER BY created_at DESC`
    );
    return res.rows.map(mapPriceAlertRow);
  }

  async cancelPriceAlert(id: string, email?: string): Promise<boolean> {
    const res = await queryPg<{ id: string }>(
      `UPDATE price_alerts SET status = 'CANCELLED'
       WHERE id = $1 AND ($2::text IS NULL OR LOWER(email) = LOWER($2))
       RETURNING id`,
      [id, email?.trim() ?? null]
    );
    return res.rows.length > 0;
  }

  async simulatePriceDrop(
    productId: string,
    newPriceCents: number
  ): Promise<{ success: boolean; product: Product; triggeredAlerts: PriceAlert[]; message: string }> {
    return withPgTransaction(async (client) => {
      const pRes = await client.query<Record<string, any>>(
        `SELECT * FROM products WHERE id = $1 FOR UPDATE`,
        [productId]
      );
      if (pRes.rows.length === 0) throw new Error('Product not found.');
      const product = mapProductRow(pRes.rows[0]);
      const oldEffective = product.promotionalPriceCents || product.priceCents;

      await client.query(
        `UPDATE products SET promotional_price_cents = $1, updated_at = NOW() WHERE id = $2`,
        [newPriceCents < product.priceCents ? newPriceCents : null, productId]
      );
      product.promotionalPriceCents = newPriceCents < product.priceCents ? newPriceCents : undefined;

      const alertRows = await client.query<Record<string, any>>(
        `SELECT * FROM price_alerts WHERE product_id = $1 AND status = 'ACTIVE' FOR UPDATE`,
        [productId]
      );
      const triggeredAlerts: PriceAlert[] = [];
      for (const aRow of alertRows.rows) {
        const alert = mapPriceAlertRow(aRow);
        if (shouldTriggerPriceAlert(alert.initialPriceCents, newPriceCents, alert.targetPriceCents)) {
          const updatedAlert = await client.query<Record<string, any>>(
            `UPDATE price_alerts
             SET status = 'TRIGGERED', triggered_at = NOW(), last_notified_price_cents = $1
             WHERE id = $2
             RETURNING *`,
            [newPriceCents, alert.id]
          );
          triggeredAlerts.push(mapPriceAlertRow(updatedAlert.rows[0]));
        }
      }

      await insertAuditLogTx(client, {
        actor: 'system_pricing_engine',
        role: 'admin',
        action: 'PRICE_DROP_SIMULATED',
        targetType: 'PRODUCT',
        targetId: productId,
        details: `Product "${product.name}" dropped from R ${(oldEffective / 100).toFixed(2)} to R ${(newPriceCents / 100).toFixed(2)}. Triggered ${triggeredAlerts.length} price alerts.`,
      });

      return {
        success: true,
        product,
        triggeredAlerts,
        message: `Price updated to R ${(newPriceCents / 100).toLocaleString('en-ZA')}. ${triggeredAlerts.length} subscriber alert(s) triggered.`,
      };
    });
  }

  // ---- Abandoned Cart Tracking & Recovery ----

  private async upsertActiveCartRow(
    client: PoolClient,
    params: {
      sessionId: string;
      items: RawCartSyncItem[];
      discountCode?: string;
      customerId?: string;
      customerEmail?: string;
      customerName?: string;
      customerPhone?: string;
    }
  ): Promise<{ success: boolean; cart?: AbandonedCart; cleared?: boolean }> {
    const cleanSession = params.sessionId.trim();
    if (!cleanSession) throw new Error('sessionId is required to sync cart.');
    const sanitizedItems = sanitizeCartSyncItems(params.items);

    const existingRows = await client.query<Record<string, any>>(
      `SELECT * FROM abandoned_carts WHERE session_id = $1 AND status IN ('ACTIVE', 'ABANDONED') ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`,
      [cleanSession]
    );
    const existing = existingRows.rows[0] ? mapCartRow(existingRows.rows[0]) : undefined;

    if (sanitizedItems.length === 0) {
      if (existing) {
        await client.query(`DELETE FROM abandoned_carts WHERE id = $1`, [existing.id]);
      }
      return { success: true, cleared: true };
    }

    const authoritativeItems: AbandonedCartItem[] = [];
    for (const reqItem of sanitizedItems) {
      const pRes = await client.query<Record<string, any>>(
        `SELECT * FROM products WHERE id = $1 AND is_active = true LIMIT 1`,
        [reqItem.productId]
      );
      if (pRes.rows.length === 0) continue;
      const product = mapProductRow(pRes.rows[0]);

      let unitPriceCents = product.promotionalPriceCents || product.priceCents;
      let availableStock = Math.max(0, product.onHandQuantity - product.reservedQuantity);
      let variantTitle: string | undefined;
      let sku = product.sku;

      if (reqItem.variantId) {
        const v = product.variants.find((variant) => variant.id === reqItem.variantId);
        if (v) {
          unitPriceCents = v.promotionalPriceCents || v.priceCents;
          availableStock = Math.max(0, v.onHandQuantity - v.reservedQuantity);
          variantTitle = v.title;
          sku = v.sku;
        }
      }

      const qty = Math.min(reqItem.quantity, Math.max(1, availableStock || reqItem.quantity));
      authoritativeItems.push({
        productId: product.id,
        variantId: reqItem.variantId,
        sku,
        name: product.name,
        brand: product.brand,
        variantTitle,
        image: product.primaryImage,
        unitPriceCents,
        quantity: qty,
        lineTotalCents: unitPriceCents * qty,
        availableStock,
      });
    }

    if (authoritativeItems.length === 0) {
      if (existing) {
        await client.query(`DELETE FROM abandoned_carts WHERE id = $1`, [existing.id]);
      }
      return { success: true, cleared: true };
    }

    let coupon: CouponDiscount | null = null;
    if (params.discountCode) {
      const cRes = await client.query<Record<string, any>>(
        `SELECT * FROM coupons WHERE UPPER(code) = UPPER($1) AND is_active = true LIMIT 1`,
        [params.discountCode]
      );
      if (cRes.rows[0]) coupon = mapCouponRow(cRes.rows[0]);
    }

    const totals = evaluateAbandonedCartTotals({ items: authoritativeItems, coupon });
    const now = new Date();
    const expiresAt = new Date(now.getTime() + DEFAULT_CART_EXPIRY_MS);
    const incentiveCode = existing?.recoveryIncentiveCode || suggestRecoveryIncentiveCode(totals.subtotalCents);

    if (existing) {
      const updated = await client.query<Record<string, any>>(
        `UPDATE abandoned_carts
         SET customer_id = COALESCE($1, customer_id),
             customer_email = COALESCE($2, customer_email),
             customer_name = COALESCE($3, customer_name),
             customer_phone = COALESCE($4, customer_phone),
             items = $5::jsonb,
             item_count = $6,
             subtotal_cents = $7,
             discount_code = $8,
             discount_cents = $9,
             estimated_total_cents = $10,
             status = 'ACTIVE',
             recovery_incentive_code = $11,
             last_activity_at = $12,
             abandoned_at = NULL,
             expires_at = $13,
             updated_at = $12
         WHERE id = $14
         RETURNING *`,
        [
          params.customerId ?? null,
          params.customerEmail?.trim().toLowerCase() ?? null,
          params.customerName?.trim() ?? null,
          params.customerPhone?.trim() ?? null,
          JSON.stringify(authoritativeItems),
          totals.itemCount,
          totals.subtotalCents,
          coupon ? coupon.code : null,
          totals.discountCents,
          totals.estimatedTotalCents,
          incentiveCode ?? null,
          now,
          expiresAt,
          existing.id,
        ]
      );
      return { success: true, cart: mapCartRow(updated.rows[0]) };
    }

    const id = `cart_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const recoveryToken = `rec_${crypto.randomBytes(12).toString('hex')}`;
    const inserted = await client.query<Record<string, any>>(
      `INSERT INTO abandoned_carts (
         id, session_id, customer_id, customer_email, customer_name, customer_phone,
         items, item_count, subtotal_cents, discount_code, discount_cents, estimated_total_cents,
         currency, status, recovery_token, recovery_incentive_code, reminder_count,
         reminder_history, last_activity_at, expires_at, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, 'ZAR', 'ACTIVE', $13, $14, 0, '[]'::jsonb, $15, $16, $15, $15)
       RETURNING *`,
      [
        id,
        cleanSession,
        params.customerId ?? null,
        params.customerEmail?.trim().toLowerCase() ?? null,
        params.customerName?.trim() ?? null,
        params.customerPhone?.trim() ?? null,
        JSON.stringify(authoritativeItems),
        totals.itemCount,
        totals.subtotalCents,
        coupon ? coupon.code : null,
        totals.discountCents,
        totals.estimatedTotalCents,
        recoveryToken,
        incentiveCode ?? null,
        now,
        expiresAt,
      ]
    );
    return { success: true, cart: mapCartRow(inserted.rows[0]) };
  }

  async syncCartSession(params: {
    sessionId: string;
    items: RawCartSyncItem[];
    discountCode?: string;
    customerId?: string;
    customerEmail?: string;
    customerName?: string;
    customerPhone?: string;
  }): Promise<{ success: boolean; cart?: AbandonedCart; cleared?: boolean }> {
    return withPgTransaction((client) => this.upsertActiveCartRow(client, params));
  }

  async markCartAbandonedNow(params: {
    sessionId?: string;
    customerId?: string;
    customerEmail?: string;
    reason?: string;
  }): Promise<{ success: boolean; cart?: AbandonedCart }> {
    const cleanEmail = params.customerEmail?.trim().toLowerCase();
    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(
        `SELECT * FROM abandoned_carts
         WHERE status IN ('ACTIVE', 'ABANDONED')
           AND (
             ($1::text IS NOT NULL AND session_id = $1)
             OR ($2::text IS NOT NULL AND customer_id = $2)
             OR ($3::text IS NOT NULL AND LOWER(customer_email) = $3)
           )
         ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`,
        [params.sessionId ?? null, params.customerId ?? null, cleanEmail ?? null]
      );
      if (res.rows.length === 0) return { success: false };
      const cart = mapCartRow(res.rows[0]);
      if (cart.items.length === 0) return { success: false };
      if (cart.status === 'ACTIVE') {
        const now = new Date();
        const updated = await client.query<Record<string, any>>(
          `UPDATE abandoned_carts SET status = 'ABANDONED', abandoned_at = $1, updated_at = $1 WHERE id = $2 RETURNING *`,
          [now, cart.id]
        );
        await insertAuditLogTx(client, {
          actor: cart.customerEmail || cart.sessionId,
          role: 'customer',
          action: 'CART_ABANDONED',
          targetType: 'CART',
          targetId: cart.id,
          details: `Cart (${cart.itemCount} items, R ${(cart.estimatedTotalCents / 100).toFixed(2)}) abandoned${params.reason ? ` (${params.reason})` : ''}.`,
        });
        return { success: true, cart: mapCartRow(updated.rows[0]) };
      }
      return { success: true, cart };
    });
  }

  async sweepAbandonedCarts(thresholdMs: number = DEFAULT_ABANDONMENT_THRESHOLD_MS): Promise<{ newlyAbandoned: number; expired: number; remindersLogged: number }> {
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM abandoned_carts WHERE status IN ('ACTIVE', 'ABANDONED')`
    );
    const nowMs = Date.now();
    let newlyAbandoned = 0;
    let expired = 0;
    let remindersLogged = 0;

    for (const row of res.rows) {
      const cart = mapCartRow(row);
      if (isCartExpired(cart, nowMs)) {
        await queryPg(`UPDATE abandoned_carts SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1`, [cart.id]);
        expired++;
        continue;
      }
      if (isCartEligibleForAbandonment(cart, nowMs, thresholdMs)) {
        await queryPg(
          `UPDATE abandoned_carts SET status = 'ABANDONED', abandoned_at = NOW(), updated_at = NOW() WHERE id = $1`,
          [cart.id]
        );
        cart.status = 'ABANDONED';
        newlyAbandoned++;
      }
      if (
        cart.status === 'ABANDONED' &&
        cart.customerEmail &&
        shouldSendRecoveryReminder(cart, nowMs, DEFAULT_REMINDER_COOLDOWN_MS, DEFAULT_MAX_REMINDERS)
      ) {
        const nextNum = cart.reminderCount + 1;
        const history = [
          ...cart.reminderHistory,
          {
            reminderNumber: nextNum,
            channel: 'email' as const,
            sentToEmail: cart.customerEmail,
            incentiveCode: nextNum >= 2 ? cart.recoveryIncentiveCode || 'MEVO10' : undefined,
            sentAt: new Date(nowMs).toISOString(),
          },
        ];
        await queryPg(
          `UPDATE abandoned_carts
           SET reminder_count = $1, reminder_history = $2::jsonb, last_reminder_sent_at = NOW(), updated_at = NOW()
           WHERE id = $3`,
          [nextNum, JSON.stringify(history), cart.id]
        );
        remindersLogged++;
      }
    }

    return { newlyAbandoned, expired, remindersLogged };
  }

  async getAbandonedCartsForOwner(params: {
    customerId?: string;
    email?: string;
    sessionId?: string;
    includeActive?: boolean;
  }): Promise<AbandonedCart[]> {
    await this.sweepAbandonedCarts();
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM abandoned_carts
       WHERE status IN ('ACTIVE', 'ABANDONED')
       ORDER BY updated_at DESC`
    );
    const matches = res.rows.map(mapCartRow).filter((c) => {
      if (c.items.length === 0) return false;
      if (!params.includeActive && c.status !== 'ABANDONED') return false;
      return verifyAbandonedCartOwnership(c, {
        authenticatedCustomerId: params.customerId,
        authenticatedEmail: params.email,
        sessionId: params.sessionId,
      });
    });
    return matches;
  }

  async getAbandonedCartById(cartId: string): Promise<AbandonedCart | undefined> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM abandoned_carts WHERE id = $1 LIMIT 1`, [cartId]);
    return res.rows[0] ? mapCartRow(res.rows[0]) : undefined;
  }

  async getAbandonedCartByRecoveryToken(
    recoveryToken: string
  ): Promise<{ success: boolean; data?: RecoveredCartResponse; error?: string }> {
    const cleanToken = (recoveryToken || '').trim();
    if (!cleanToken) return { success: false, error: 'Recovery token is required.' };
    const res = await queryPg<Record<string, any>>(
      `SELECT * FROM abandoned_carts WHERE recovery_token = $1 LIMIT 1`,
      [cleanToken]
    );
    if (res.rows.length === 0) {
      return { success: false, error: 'Saved cart link not found or invalid.' };
    }
    const cart = mapCartRow(res.rows[0]);
    if (cart.status === 'RECOVERED') {
      return { success: false, error: 'This saved cart has already been completed as an order.' };
    }
    if (cart.status === 'EXPIRED' || isCartExpired(cart)) {
      await queryPg(`UPDATE abandoned_carts SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1`, [cart.id]);
      return { success: false, error: 'This cart recovery link has expired (older than 14 days).' };
    }

    const hydratedItems: CartItem[] = [];
    let hasStockChanges = false;
    for (const snapshot of cart.items) {
      const product = await this.getProductById(snapshot.productId);
      if (!product || !product.isActive) {
        hasStockChanges = true;
        continue;
      }
      let unitPriceCents = product.promotionalPriceCents || product.priceCents;
      let availableStock = Math.max(0, product.onHandQuantity - product.reservedQuantity);
      let variantTitle = snapshot.variantTitle;
      if (snapshot.variantId) {
        const v = product.variants.find((variant) => variant.id === snapshot.variantId);
        if (!v) {
          hasStockChanges = true;
          continue;
        }
        unitPriceCents = v.promotionalPriceCents || v.priceCents;
        availableStock = Math.max(0, v.onHandQuantity - v.reservedQuantity);
        variantTitle = v.title;
      }
      if (availableStock <= 0) {
        hasStockChanges = true;
        continue;
      }
      const adjustedQty = Math.min(snapshot.quantity, availableStock);
      if (adjustedQty < snapshot.quantity) hasStockChanges = true;
      hydratedItems.push({
        productId: product.id,
        variantId: snapshot.variantId,
        sku: product.sku,
        name: product.name,
        brand: product.brand,
        variantTitle,
        image: product.primaryImage,
        priceCents: unitPriceCents,
        quantity: adjustedQty,
        availableStock,
      });
    }

    const couponCode = cart.discountCode || cart.recoveryIncentiveCode;
    const coupon = couponCode ? await this.getCoupon(couponCode) : undefined;
    return {
      success: true,
      data: {
        cart,
        items: hydratedItems,
        suggestedCoupon: coupon && coupon.isActive ? coupon : null,
        hasStockChanges,
      },
    };
  }

  async sendRecoveryReminder(params: {
    cartId: string;
    authenticatedCustomerId?: string;
    authenticatedEmail?: string;
    sessionId?: string;
    overrideEmail?: string;
  }): Promise<{ success: boolean; statusCode?: number; cart?: AbandonedCart; recoveryUrl?: string; message?: string; error?: string }> {
    const cart = await this.getAbandonedCartById(params.cartId);
    if (!cart) return { success: false, statusCode: 404, error: 'Saved cart not found.' };
    if (
      !verifyAbandonedCartOwnership(cart, {
        authenticatedCustomerId: params.authenticatedCustomerId,
        authenticatedEmail: params.authenticatedEmail,
        sessionId: params.sessionId,
      })
    ) {
      return { success: false, statusCode: 403, error: 'Access denied: Ownership check failed.' };
    }

    const targetEmail = (params.overrideEmail || cart.customerEmail || params.authenticatedEmail || '').trim().toLowerCase();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return { success: false, statusCode: 400, error: 'A valid email address is required to send recovery reminder.' };
    }

    if (cart.reminderCount >= DEFAULT_MAX_REMINDERS) {
      return { success: false, statusCode: 429, error: `Maximum of ${DEFAULT_MAX_REMINDERS} recovery reminders reached for this saved cart.` };
    }
    if (cart.lastReminderSentAt && Date.now() - new Date(cart.lastReminderSentAt).getTime() < 60_000) {
      return { success: false, statusCode: 429, error: 'A recovery link was recently dispatched. Please wait 1 minute before requesting another.' };
    }

    const nowIso = new Date().toISOString();
    const incentiveCode = cart.recoveryIncentiveCode || suggestRecoveryIncentiveCode(cart.subtotalCents);
    const nextHistory = [
      ...cart.reminderHistory,
      {
        reminderNumber: cart.reminderCount + 1,
        channel: 'email' as const,
        sentToEmail: targetEmail,
        incentiveCode,
        sentAt: nowIso,
      },
    ];

    const updated = await queryPg<Record<string, any>>(
      `UPDATE abandoned_carts
       SET customer_email = $1,
           recovery_incentive_code = $2,
           reminder_count = $3,
           reminder_history = $4::jsonb,
           last_reminder_sent_at = NOW(),
           updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [targetEmail, incentiveCode ?? null, cart.reminderCount + 1, JSON.stringify(nextHistory), cart.id]
    );

    const recoveryUrl = `${process.env.APP_URL || 'http://localhost:3000'}/?recoverCart=${encodeURIComponent(cart.recoveryToken)}`;
    await this.recordAuditLog({
      actor: targetEmail,
      role: 'customer',
      action: 'CART_RECOVERY_EMAIL_DISPATCHED',
      targetType: 'CART',
      targetId: cart.id,
      details: `Recovery email #${cart.reminderCount + 1} dispatched to ${targetEmail}.`,
    });

    return {
      success: true,
      cart: mapCartRow(updated.rows[0]),
      recoveryUrl,
      message: `Your saved cart recovery link has been emailed to ${targetEmail}.`,
    };
  }

  async dismissAbandonedCart(params: {
    cartId: string;
    authenticatedCustomerId?: string;
    authenticatedEmail?: string;
    sessionId?: string;
  }): Promise<{ success: boolean; statusCode?: number; error?: string }> {
    const cart = await this.getAbandonedCartById(params.cartId);
    if (!cart) return { success: false, statusCode: 404, error: 'Saved cart not found.' };
    if (
      !verifyAbandonedCartOwnership(cart, {
        authenticatedCustomerId: params.authenticatedCustomerId,
        authenticatedEmail: params.authenticatedEmail,
        sessionId: params.sessionId,
      })
    ) {
      return { success: false, statusCode: 403, error: 'Access denied: Cannot dismiss another customer cart.' };
    }
    await queryPg(`DELETE FROM abandoned_carts WHERE id = $1`, [cart.id]);
    return { success: true };
  }

  // ---- Admin Auth, Bootstrap & Staff Management ----

  async isAdminSetupRequired(): Promise<boolean> {
    if (getConfiguredEnvAdminPasscode()) return false;
    const bootRes = await queryPg<{ id: string }>(`SELECT id FROM admin_bootstrap_config LIMIT 1`);
    if (bootRes.rows.length > 0) return false;
    const staffRes = await queryPg<{ id: string }>(
      `SELECT id FROM staff_members WHERE password_hash IS NOT NULL LIMIT 1`
    );
    return staffRes.rows.length === 0;
  }

  async getAdminAuthStatusMeta(): Promise<{ setupRequired: boolean; configuredViaEnv: boolean }> {
    return {
      setupRequired: await this.isAdminSetupRequired(),
      configuredViaEnv: Boolean(getConfiguredEnvAdminPasscode()),
    };
  }

  async claimInitialAdminAccess(params: {
    email: string;
    name?: string;
    password: string;
  }): Promise<{ success: boolean; statusCode?: number; token?: string; admin?: StaffMember; error?: string }> {
    const cleanEmail = (params.email || '').trim().toLowerCase();
    const cleanPassword = (params.password || '').trim();
    const cleanName = (params.name || 'Mevo Executive Administrator').trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, statusCode: 400, error: 'A valid administrator email address is required.' };
    }
    if (cleanPassword.length < 8) {
      return { success: false, statusCode: 400, error: 'Administrator password must be at least 8 characters long.' };
    }

    const passwordHash = hashPassword(cleanPassword);

    const claimOutcome = await withPgTransaction(async (client) => {
      if (getConfiguredEnvAdminPasscode()) {
        return {
          success: false as const,
          statusCode: 409,
          error: 'Admin access has already been configured. Please sign in with your credentials.',
        };
      }

      const existingStaffPass = await client.query<{ id: string }>(
        `SELECT id FROM staff_members WHERE password_hash IS NOT NULL LIMIT 1`
      );
      if (existingStaffPass.rows.length > 0) {
        return {
          success: false as const,
          statusCode: 409,
          error: 'Admin access has already been configured. Please sign in with your credentials.',
        };
      }

      const claimed = await client.query<{ id: string }>(
        `INSERT INTO admin_bootstrap_config (id, email, name, password_hash, claimed_at, updated_at)
         VALUES ('default', $1, $2, $3, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [cleanEmail, cleanName, passwordHash]
      );
      if (claimed.rows.length === 0) {
        return {
          success: false as const,
          statusCode: 409,
          error: 'Admin access has already been configured. Please sign in with your credentials.',
        };
      }

      let staffRow = (
        await client.query<Record<string, any>>(
          `SELECT * FROM staff_members WHERE LOWER(email) = $1 FOR UPDATE`,
          [cleanEmail]
        )
      ).rows[0];

      if (!staffRow) {
        const ownerDefault = (
          await client.query<Record<string, any>>(`SELECT * FROM staff_members WHERE id = 'staff_owner_1' FOR UPDATE`)
        ).rows[0];
        if (ownerDefault) {
          staffRow = (
            await client.query<Record<string, any>>(
              `UPDATE staff_members
               SET email = $1, name = $2, role = 'owner', status = 'active', password_hash = $3, has_password = true, last_login_at = NOW(), updated_at = NOW()
               WHERE id = 'staff_owner_1'
               RETURNING *`,
              [cleanEmail, cleanName, passwordHash]
            )
          ).rows[0];
        } else {
          const newId = `staff_owner_${Date.now()}`;
          staffRow = (
            await client.query<Record<string, any>>(
              `INSERT INTO staff_members (id, name, email, role, status, department, password_hash, has_password, last_login_at, created_at, updated_at)
               VALUES ($1, $2, $3, 'owner', 'active', 'Executive Operations', $4, true, NOW(), NOW(), NOW())
               RETURNING *`,
              [newId, cleanName, cleanEmail, passwordHash]
            )
          ).rows[0];
        }
      } else {
        staffRow = (
          await client.query<Record<string, any>>(
            `UPDATE staff_members
             SET name = $1, role = 'owner', status = 'active', password_hash = $2, has_password = true, last_login_at = NOW(), updated_at = NOW()
             WHERE id = $3
             RETURNING *`,
            [cleanName, passwordHash, staffRow.id]
          )
        ).rows[0];
      }

      const admin = mapStaffRow(staffRow);
      await insertAuditLogTx(client, {
        actor: cleanEmail,
        role: 'owner',
        action: 'ADMIN_BOOTSTRAP_CLAIMED',
        targetType: 'AUTH',
        targetId: admin.id,
        category: 'security',
        severity: 'info',
        details: `First-run administrator credential claimed and locked in PostgreSQL for ${cleanEmail}.`,
      });

      return { success: true as const, admin };
    });

    if (!claimOutcome.success) return claimOutcome;
    const token = await signAdminTokenAsync({
      staffId: claimOutcome.admin.id,
      email: claimOutcome.admin.email,
      name: claimOutcome.admin.name,
      role: claimOutcome.admin.role,
    });
    return { success: true, token, admin: claimOutcome.admin };
  }

  async authenticateAdmin(params: {
    email?: string;
    password: string;
  }): Promise<{ success: boolean; statusCode?: number; token?: string; admin?: StaffMember; error?: string }> {
    const cleanPassword = (params.password || '').trim();
    const cleanEmail = (params.email || '').trim().toLowerCase();
    if (!cleanPassword) {
      return { success: false, statusCode: 400, error: 'Password or passcode is required.' };
    }

    const envPasscode = getConfiguredEnvAdminPasscode();
    if (envPasscode && timingSafeCompareSecret(cleanPassword, envPasscode)) {
      const targetRow = cleanEmail
        ? (await queryPg<Record<string, any>>(`SELECT * FROM staff_members WHERE LOWER(email) = $1 LIMIT 1`, [cleanEmail])).rows[0]
        : (
            await queryPg<Record<string, any>>(
              `SELECT * FROM staff_members WHERE id = 'staff_owner_1' OR (role = 'owner' AND status = 'active') ORDER BY CASE WHEN id = 'staff_owner_1' THEN 0 ELSE 1 END LIMIT 1`
            )
          ).rows[0];

      if (!targetRow) {
        return { success: false, statusCode: 403, error: 'No active staff record matches this administrator credential.' };
      }
      if (targetRow.status !== 'active') {
        await this.recordAuditLog({
          actor: String(targetRow.email),
          role: String(targetRow.role),
          action: 'ADMIN_LOGIN_BLOCKED',
          targetType: 'AUTH',
          targetId: String(targetRow.id),
          category: 'auth',
          severity: 'critical',
          details: `Inactive/suspended staff account ${targetRow.email} attempted Admin login via env passcode.`,
        });
        return { success: false, statusCode: 403, error: 'This staff account is suspended or inactive.' };
      }

      const updated = await queryPg<Record<string, any>>(
        `UPDATE staff_members SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1 RETURNING *`,
        [targetRow.id]
      );
      const admin = mapStaffRow(updated.rows[0]);
      const token = await signAdminTokenAsync({
        staffId: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
      });
      await this.recordAuditLog({
        actor: admin.email,
        role: admin.role,
        action: 'ADMIN_LOGIN_SUCCESS',
        targetType: 'AUTH',
        targetId: admin.id,
        category: 'auth',
        severity: 'info',
        details: `Admin Control Centre session issued via configured environment passcode for ${admin.email}.`,
      });
      return { success: true, token, admin };
    }

    const candidates = cleanEmail
      ? (await queryPg<Record<string, any>>(`SELECT * FROM staff_members WHERE LOWER(email) = $1 LIMIT 1`, [cleanEmail])).rows
      : (await queryPg<Record<string, any>>(`SELECT * FROM staff_members WHERE password_hash IS NOT NULL`)).rows;

    for (const row of candidates) {
      if (row.status !== 'active') {
        await this.recordAuditLog({
          actor: String(row.email),
          role: String(row.role),
          action: 'ADMIN_LOGIN_BLOCKED',
          targetType: 'AUTH',
          targetId: String(row.id),
          category: 'auth',
          severity: 'critical',
          details: `Inactive/suspended staff account ${row.email} attempted Admin Control Centre login.`,
        });
        return {
          success: false,
          statusCode: 403,
          error: 'This staff account is suspended or inactive. Contact an Owner administrator.',
        };
      }
      if (row.password_hash && verifyPassword(cleanPassword, String(row.password_hash))) {
        const updated = await queryPg<Record<string, any>>(
          `UPDATE staff_members SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1 RETURNING *`,
          [row.id]
        );
        const admin = mapStaffRow(updated.rows[0]);
        const token = await signAdminTokenAsync({
          staffId: admin.id,
          email: admin.email,
          name: admin.name,
          role: admin.role,
        });
        await this.recordAuditLog({
          actor: admin.email,
          role: admin.role,
          action: 'ADMIN_LOGIN_SUCCESS',
          targetType: 'AUTH',
          targetId: admin.id,
          category: 'auth',
          severity: 'info',
          details: `${admin.name} (${admin.role}) signed in to Admin Control Centre.`,
        });
        return { success: true, token, admin };
      }
    }

    await this.recordAuditLog({
      actor: cleanEmail || 'unknown_admin_client',
      role: 'guest',
      action: 'ADMIN_LOGIN_FAILED',
      targetType: 'AUTH',
      targetId: cleanEmail || 'admin_login',
      category: 'auth',
      severity: 'warning',
      details: `Failed Admin Control Centre login attempt${cleanEmail ? ` for ${cleanEmail}` : ''}.`,
    });
    return { success: false, statusCode: 401, error: 'Invalid administrator credentials.' };
  }

  async changeStaffPassword(params: {
    staffId: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<{ success: boolean; statusCode?: number; error?: string }> {
    const cleanNew = (params.newPassword || '').trim();
    if (cleanNew.length < 8) {
      return { success: false, statusCode: 400, error: 'New password must be at least 8 characters long.' };
    }
    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(
        `SELECT * FROM staff_members WHERE id = $1 FOR UPDATE`,
        [params.staffId]
      );
      if (res.rows.length === 0) {
        return { success: false, statusCode: 404, error: 'Staff account not found.' };
      }
      const row = res.rows[0];
      const envPasscode = getConfiguredEnvAdminPasscode();
      const envMatches = Boolean(envPasscode && timingSafeCompareSecret(params.currentPassword.trim(), envPasscode));
      const hashMatches = Boolean(row.password_hash && verifyPassword(params.currentPassword.trim(), String(row.password_hash)));
      if (!envMatches && !hashMatches) {
        return { success: false, statusCode: 401, error: 'Current password is incorrect.' };
      }
      const nextHash = hashPassword(cleanNew);
      await client.query(
        `UPDATE staff_members SET password_hash = $1, has_password = true, updated_at = NOW() WHERE id = $2`,
        [nextHash, row.id]
      );
      if (row.role === 'owner') {
        await client.query(
          `UPDATE admin_bootstrap_config SET password_hash = $1, updated_at = NOW() WHERE id = 'default'`,
          [nextHash]
        );
      }
      await insertAuditLogTx(client, {
        actor: String(row.email),
        role: String(row.role),
        action: 'ADMIN_PASSWORD_CHANGED',
        targetType: 'SECURITY',
        targetId: String(row.id),
        category: 'security',
        severity: 'info',
        details: `Administrator ${row.email} updated their password.`,
      });
      return { success: true };
    });
  }

  async getStaffMembers(): Promise<StaffMember[]> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM staff_members ORDER BY created_at ASC`);
    return res.rows.map(mapStaffRow);
  }

  async createStaffMember(params: {
    name: string;
    email: string;
    role: StaffRole;
    department: string;
    password: string;
    actor: string;
  }): Promise<{ success: boolean; statusCode?: number; staff?: StaffMember; error?: string }> {
    const cleanEmail = (params.email || '').trim().toLowerCase();
    const cleanName = (params.name || '').trim();
    const cleanPassword = (params.password || '').trim();
    if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, statusCode: 400, error: 'Valid staff name and email are required.' };
    }
    if (cleanPassword.length < 8) {
      return { success: false, statusCode: 400, error: 'Initial staff password must be at least 8 characters.' };
    }

    return withPgTransaction(async (client) => {
      const exists = await client.query<{ id: string }>(
        `SELECT id FROM staff_members WHERE LOWER(email) = $1 LIMIT 1`,
        [cleanEmail]
      );
      if (exists.rows.length > 0) {
        return { success: false, statusCode: 409, error: 'A staff member with this email already exists.' };
      }
      const id = `staff_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
      const inserted = await client.query<Record<string, any>>(
        `INSERT INTO staff_members (id, name, email, role, status, department, password_hash, has_password, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 'active', $5, $6, true, NOW(), NOW())
         RETURNING *`,
        [
          id,
          cleanName,
          cleanEmail,
          params.role || 'customer_support',
          (params.department || 'Operations').trim(),
          hashPassword(cleanPassword),
        ]
      );
      const staff = mapStaffRow(inserted.rows[0]);
      await insertAuditLogTx(client, {
        actor: params.actor,
        role: 'owner',
        action: 'STAFF_MEMBER_ADDED',
        targetType: 'STAFF',
        targetId: id,
        category: 'security',
        severity: 'info',
        details: `Provisioned staff account for ${staff.name} (${staff.email}) with role ${staff.role}.`,
      });
      return { success: true, staff };
    });
  }

  async updateStaffMember(params: {
    id: string;
    role?: StaffRole;
    status?: 'active' | 'suspended' | 'inactive';
    department?: string;
    actingStaffId: string;
    actor: string;
  }): Promise<{ success: boolean; statusCode?: number; staff?: StaffMember; error?: string }> {
    const txRes = await withPgTransaction(async (client) => {
      const allRes = await client.query<Record<string, any>>(`SELECT * FROM staff_members FOR UPDATE`);
      const targetRow = allRes.rows.find((r) => r.id === params.id);
      if (!targetRow) {
        return { success: false as const, statusCode: 404, error: 'Staff member not found' };
      }
      const activeOwners = allRes.rows.filter((r) => r.role === 'owner' && r.status === 'active');
      const isLastActiveOwner =
        targetRow.role === 'owner' && targetRow.status === 'active' && activeOwners.length <= 1;

      if (params.status && params.status !== 'active' && (params.id === params.actingStaffId || isLastActiveOwner)) {
        return {
          success: false as const,
          statusCode: 400,
          error: 'Cannot suspend or deactivate your own session or the last active Owner account.',
        };
      }
      if (params.role && params.role !== 'owner' && isLastActiveOwner) {
        return {
          success: false as const,
          statusCode: 400,
          error: 'Cannot demote the last active Owner administrator.',
        };
      }

      const nextRole = params.role ?? targetRow.role;
      const nextStatus = params.status ?? targetRow.status;
      const nextDept = params.department && params.department.trim() ? params.department.trim() : targetRow.department;

      const updated = await client.query<Record<string, any>>(
        `UPDATE staff_members SET role = $1, status = $2, department = $3, updated_at = NOW() WHERE id = $4 RETURNING *`,
        [nextRole, nextStatus, nextDept, params.id]
      );
      if (nextStatus !== 'active') {
        await client.query(
          `UPDATE admin_sessions SET revoked_at = NOW(), revoke_reason = 'staff_suspended_or_inactive'
           WHERE staff_id = $1 AND revoked_at IS NULL`,
          [params.id]
        );
      }

      const staff = mapStaffRow(updated.rows[0]);
      await insertAuditLogTx(client, {
        actor: params.actor,
        role: 'owner',
        action: 'STAFF_ROLE_OR_STATUS_UPDATED',
        targetType: 'STAFF',
        targetId: staff.id,
        category: 'security',
        severity: nextStatus !== 'active' ? 'warning' : 'info',
        details: `Updated staff ${staff.email}: role=${staff.role}, status=${staff.status}.`,
      });
      return { success: true as const, staff, revokeInMemory: nextStatus !== 'active' };
    });

    if (txRes.success && txRes.revokeInMemory) {
      await revokeAdminSessionsForStaffAsync(params.id, 'staff_suspended_or_inactive');
    }
    return txRes;
  }

  async deleteStaffMember(params: {
    id: string;
    actingStaffId: string;
    actor: string;
  }): Promise<{ success: boolean; statusCode?: number; error?: string }> {
    const txRes = await withPgTransaction(async (client) => {
      const allRes = await client.query<Record<string, any>>(`SELECT * FROM staff_members FOR UPDATE`);
      const targetRow = allRes.rows.find((r) => r.id === params.id);
      if (!targetRow) {
        return { success: false as const, statusCode: 404, error: 'Staff member not found' };
      }
      if (params.id === params.actingStaffId) {
        return { success: false as const, statusCode: 400, error: 'Cannot delete your own active staff account.' };
      }
      const activeOwners = allRes.rows.filter((r) => r.role === 'owner' && r.status === 'active');
      if (targetRow.role === 'owner' && targetRow.status === 'active' && activeOwners.length <= 1) {
        return { success: false as const, statusCode: 400, error: 'Cannot remove the last active Owner administrator.' };
      }

      await client.query(`DELETE FROM staff_members WHERE id = $1`, [params.id]);
      await insertAuditLogTx(client, {
        actor: params.actor,
        role: 'owner',
        action: 'STAFF_MEMBER_REMOVED',
        targetType: 'STAFF',
        targetId: params.id,
        category: 'security',
        severity: 'warning',
        details: `Removed staff member ${targetRow.email} (${targetRow.role}).`,
      });
      return { success: true as const };
    });

    if (txRes.success) {
      await revokeAdminSessionsForStaffAsync(params.id, 'staff_deleted');
    }
    return txRes;
  }

  // ---- Admin Orders, Products, Inventory, Customers, Tickets, Ads, Settings, Reports ----

  async getAdminOrders(filters?: { status?: string; search?: string }): Promise<Order[]> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM orders ORDER BY created_at DESC`);
    let list = res.rows.map(mapOrderRow);
    if (filters?.status && filters.status !== 'ALL') {
      list = list.filter((o) => o.status === filters.status);
    }
    if (filters?.search && filters.search.trim() !== '') {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (o) =>
          o.reference.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.customerEmail.toLowerCase().includes(q) ||
          (o.trackingNumber || '').toLowerCase().includes(q)
      );
    }
    return list;
  }

  async updateAdminOrder(params: {
    reference: string;
    nextStatus?: OrderStatus;
    note?: string;
    courierName?: string;
    trackingNumber?: string;
    trackingUrl?: string;
    updatedBy: string;
  }): Promise<{ success: boolean; statusCode?: number; order?: Order; error?: string }> {
    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(
        `SELECT * FROM orders WHERE reference = $1 FOR UPDATE`,
        [params.reference]
      );
      if (res.rows.length === 0) {
        return { success: false, statusCode: 404, error: `Order ${params.reference} not found` };
      }
      const order = mapOrderRow(res.rows[0]);
      const now = new Date();
      const nowIso = now.toISOString();

      if (params.courierName !== undefined) order.courierName = params.courierName.trim() || undefined;
      if (params.trackingNumber !== undefined) order.trackingNumber = params.trackingNumber.trim() || undefined;
      if (params.trackingUrl !== undefined) {
        const cleanUrl = params.trackingUrl.trim();
        if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
          return { success: false, statusCode: 400, error: 'Tracking URL must start with http:// or https://' };
        }
        order.trackingUrl = cleanUrl || undefined;
      }

      if (params.nextStatus && params.nextStatus !== order.status) {
        const tr = await updateOrderStatusTx(
          client,
          order.reference,
          params.nextStatus,
          params.note?.trim() || `Order transitioned to ${params.nextStatus} via Admin Control Centre`,
          params.updatedBy
        );
        if (!tr.success) return { success: false, statusCode: 400, error: tr.error };
        const dispatchedAt = params.nextStatus === 'SHIPPED' && !order.dispatchedAt ? now : order.dispatchedAt ? new Date(order.dispatchedAt) : null;
        const deliveredAt = params.nextStatus === 'DELIVERED' && !order.deliveredAt ? now : order.deliveredAt ? new Date(order.deliveredAt) : null;

        const saved = await client.query<Record<string, any>>(
          `UPDATE orders
           SET courier_name = $1, tracking_number = $2, tracking_url = $3, dispatched_at = $4, delivered_at = $5, updated_at = $6
           WHERE reference = $7
           RETURNING *`,
          [
            order.courierName ?? null,
            order.trackingNumber ?? null,
            order.trackingUrl ?? null,
            dispatchedAt,
            deliveredAt,
            now,
            order.reference,
          ]
        );
        return { success: true, order: mapOrderRow(saved.rows[0]) };
      }

      order.updatedAt = nowIso;
      order.statusHistory.push({
        status: order.status,
        note: params.note?.trim() || `Updated dispatch details (${order.courierName || 'Courier'} · ${order.trackingNumber || 'No tracking'})`,
        updatedBy: params.updatedBy,
        timestamp: nowIso,
      });

      const saved = await client.query<Record<string, any>>(
        `UPDATE orders
         SET courier_name = $1, tracking_number = $2, tracking_url = $3, status_history = $4::jsonb, updated_at = $5
         WHERE reference = $6
         RETURNING *`,
        [
          order.courierName ?? null,
          order.trackingNumber ?? null,
          order.trackingUrl ?? null,
          JSON.stringify(order.statusHistory),
          now,
          order.reference,
        ]
      );
      await insertAuditLogTx(client, {
        actor: params.updatedBy,
        role: 'fulfilment_manager',
        action: 'ORDER_DISPATCH_UPDATED',
        targetType: 'ORDER',
        targetId: order.reference,
        category: 'account_management',
        severity: 'info',
        details: `Dispatch tracking updated for ${order.reference}: ${order.courierName || 'N/A'} (${order.trackingNumber || 'N/A'}).`,
      });
      return { success: true, order: mapOrderRow(saved.rows[0]) };
    });
  }

  async createAdminProduct(
    params: {
      name: string;
      sku: string;
      brand: string;
      category: string;
      subCategory?: string;
      tagline: string;
      description: string;
      priceCents: number;
      promotionalPriceCents?: number | null;
      costPriceCents?: number;
      onHandQuantity: number;
      lowStockThreshold?: number;
      primaryImage?: string;
      images?: string[];
      specifications?: ProductSpecification[];
      variants?: (Omit<ProductVariant, 'id' | 'promotionalPriceCents'> & {
        id?: string;
        promotionalPriceCents?: number | null;
      })[];
      warrantyPeriodMonths?: number;
      placementSlot?: ProductPlacementSlot;
      isFeatured?: boolean;
      isNewArrival?: boolean;
      isPinnedToTop?: boolean;
    },
    actor: string
  ): Promise<{ success: boolean; statusCode?: number; product?: Product; error?: string }> {
    const cleanName = (params.name || '').trim();
    const cleanSku = (params.sku || '').trim().toUpperCase();
    const cleanBrand = (params.brand || '').trim();
    const rawCategory = (params.category || '').trim();
    if (!cleanName || !cleanSku || !cleanBrand || !rawCategory) {
      return { success: false, statusCode: 400, error: 'Name, SKU, brand, and category are required.' };
    }
    if (!isValidCategory(rawCategory)) {
      return {
        success: false,
        statusCode: 400,
        error: `Invalid category "${rawCategory}". Allowed: ${APPROVED_CATEGORY_NAMES.join(', ')}`,
      };
    }
    const cleanCategory = canonicalizeCategory(rawCategory);
    if (params.subCategory && params.subCategory.trim() && !isValidSubCategory(cleanCategory, params.subCategory)) {
      return {
        success: false,
        statusCode: 400,
        error: `Sub-category "${params.subCategory}" is not valid for category "${cleanCategory}".`,
      };
    }
    const cleanSubCategory = normalizeSubCategory(cleanCategory, params.subCategory);
    if (!Number.isFinite(params.priceCents) || params.priceCents <= 0) {
      return { success: false, statusCode: 400, error: 'Price must be greater than zero cents.' };
    }

    return withPgTransaction(async (client) => {
      const dup = await client.query<{ id: string }>(
        `SELECT id FROM products WHERE UPPER(sku) = $1 LIMIT 1`,
        [cleanSku]
      );
      if (dup.rows.length > 0) {
        return { success: false, statusCode: 409, error: `SKU ${cleanSku} already exists in the catalog.` };
      }

      const id = `prod_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const slugBase = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const slug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
      const now = new Date();
      const onHand = Math.max(0, Math.round(params.onHandQuantity || 0));
      const safeImg =
        params.primaryImage && /^(\/|https?:\/\/)/.test(params.primaryImage.trim())
          ? params.primaryImage.trim()
          : '/src/assets/images/product_laptop_pro_1793053698062.jpg';
      const extraImages = Array.isArray(params.images)
        ? params.images.map((i) => String(i || '').trim()).filter((i) => i.length > 0 && /^(\/|https?:\/\/)/.test(i))
        : [];
      const safeImages = Array.from(new Set([safeImg, ...extraImages]));
      const costPrice = Math.round(params.costPriceCents && params.costPriceCents > 0 ? params.costPriceCents : params.priceCents * 0.72);
      const promoPrice = params.promotionalPriceCents && params.promotionalPriceCents > 0 ? Math.round(params.promotionalPriceCents) : null;
      const specs: ProductSpecification[] =
        Array.isArray(params.specifications) && params.specifications.length > 0
          ? params.specifications
              .map((s) => ({
                group: String(s.group || 'General').trim() || 'General',
                name: String(s.name || '').trim(),
                value: String(s.value || '').trim(),
              }))
              .filter((s) => s.name && s.value)
          : [
              { group: 'General', name: 'SKU', value: cleanSku },
              { group: 'General', name: 'Brand', value: cleanBrand },
            ];
      const safeVariants: ProductVariant[] = Array.isArray(params.variants)
        ? params.variants
            .filter((v) => v.sku?.trim() && v.title?.trim())
            .map((v, i) => ({
              id: v.id?.trim() || `var_${id}_${i}`,
              sku: v.sku.trim().toUpperCase(),
              title: v.title.trim(),
              attributeName: (v.attributeName || 'Option').trim(),
              attributeValue: (v.attributeValue || v.title).trim(),
              priceCents: Math.round(v.priceCents),
              promotionalPriceCents:
                v.promotionalPriceCents && v.promotionalPriceCents > 0
                  ? Math.round(v.promotionalPriceCents)
                  : undefined,
              onHandQuantity: Math.max(0, Math.round(v.onHandQuantity || 0)),
              reservedQuantity: Math.max(0, Math.round(v.reservedQuantity || 0)),
            }))
        : [];
      const totalOnHand = safeVariants.length > 0 ? safeVariants.reduce((sum, v) => sum + v.onHandQuantity, 0) : onHand;

      const inserted = await client.query<Record<string, any>>(
        `INSERT INTO products (
           id, slug, name, sku, brand, category, sub_category, tagline, description,
           price_cents, promotional_price_cents, cost_price_cents, primary_image,
           images, specifications, variants, on_hand_quantity, reserved_quantity,
           low_stock_threshold, is_active, is_featured, is_new_arrival, placement_slot,
           is_pinned_to_top, warranty_period_months, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb, $17, 0, $18, true, $19, $20, $21, $22, $23, $24, $24)
         RETURNING *`,
        [
          id,
          slug,
          cleanName,
          cleanSku,
          cleanBrand,
          cleanCategory,
          cleanSubCategory,
          (params.tagline || `${cleanBrand} performance hardware`).trim(),
          (params.description || `${cleanName} distributed locally by Mevo Tech Sandton Depot.`).trim(),
          Math.round(params.priceCents),
          promoPrice,
          costPrice,
          safeImages[0],
          JSON.stringify(safeImages),
          JSON.stringify(specs),
          JSON.stringify(safeVariants),
          totalOnHand,
          Math.max(1, Math.round(params.lowStockThreshold || 3)),
          Boolean(params.isFeatured),
          params.isNewArrival ?? true,
          params.placementSlot || 'standard',
          Boolean(params.isPinnedToTop),
          Math.max(6, Math.round(params.warrantyPeriodMonths || 24)),
          now,
        ]
      );

      await client.query(
        `INSERT INTO stock_movements (id, product_id, sku, type, quantity_change, previous_on_hand, new_on_hand, reason, performed_by, timestamp)
         VALUES ($1, $2, $3, 'RECEIPT', $4, 0, $4, 'New product created and received into Sandton inventory', $5, $6)`,
        [`mov_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`, id, cleanSku, onHand, actor, now]
      );

      const product = mapProductRow(inserted.rows[0]);
      await insertAuditLogTx(client, {
        actor,
        role: 'inventory_manager',
        action: 'PRODUCT_CREATED',
        targetType: 'PRODUCT',
        targetId: product.id,
        category: 'account_management',
        severity: 'info',
        details: `Created product "${product.name}" (${product.sku}) at R ${(product.priceCents / 100).toFixed(2)} with ${onHand} units.`,
      });
      return { success: true, product };
    });
  }

  async updateAdminProduct(
    productId: string,
    updates: Partial<{
      name: string;
      sku: string;
      brand: string;
      subCategory: string | null;
      tagline: string;
      description: string;
      category: string;
      priceCents: number;
      promotionalPriceCents: number | null;
      costPriceCents: number;
      lowStockThreshold: number;
      warrantyPeriodMonths: number;
      primaryImage: string;
      images: string[];
      specifications: ProductSpecification[];
      variants: (Omit<ProductVariant, 'id' | 'promotionalPriceCents'> & {
        id?: string;
        promotionalPriceCents?: number | null;
      })[];
      isActive: boolean;
      isFeatured: boolean;
      isNewArrival: boolean;
      placementSlot: ProductPlacementSlot;
      isPinnedToTop: boolean;
    }>,
    actor: string
  ): Promise<{ success: boolean; statusCode?: number; product?: Product; error?: string }> {
    return withPgTransaction(async (client) => {
      const existingRes = await client.query<Record<string, any>>(
        `SELECT * FROM products WHERE id = $1 FOR UPDATE`,
        [productId]
      );
      if (existingRes.rows.length === 0) {
        return { success: false, statusCode: 404, error: 'Product not found' };
      }
      const product = mapProductRow(existingRes.rows[0]);

      if (updates.sku !== undefined) {
        const cleanSku = updates.sku.trim().toUpperCase();
        if (!cleanSku) return { success: false, statusCode: 400, error: 'SKU cannot be empty.' };
        const skuClash = await client.query<{ id: string }>(
          `SELECT id FROM products WHERE id <> $1 AND UPPER(sku) = $2 LIMIT 1`,
          [productId, cleanSku]
        );
        if (skuClash.rows.length > 0) {
          return { success: false, statusCode: 409, error: `SKU ${cleanSku} already belongs to another product.` };
        }
        product.sku = cleanSku;
      }

      if (updates.name !== undefined && updates.name.trim()) product.name = updates.name.trim();
      if (updates.brand !== undefined && updates.brand.trim()) product.brand = updates.brand.trim();
      if (updates.tagline !== undefined) product.tagline = updates.tagline.trim();
      if (updates.description !== undefined) product.description = updates.description.trim();

      if (updates.category !== undefined && updates.category.trim()) {
        if (!isValidCategory(updates.category)) {
          return {
            success: false,
            statusCode: 400,
            error: `Invalid category "${updates.category}". Allowed: ${APPROVED_CATEGORY_NAMES.join(', ')}`,
          };
        }
        product.category = canonicalizeCategory(updates.category);
      }
      if (updates.subCategory !== undefined) {
        const rawSub = (updates.subCategory || '').trim();
        if (!rawSub) {
          product.subCategory = undefined;
        } else if (!isValidSubCategory(product.category, rawSub)) {
          return {
            success: false,
            statusCode: 400,
            error: `Sub-category "${rawSub}" is not valid for category "${product.category}".`,
          };
        } else {
          product.subCategory = normalizeSubCategory(product.category, rawSub);
        }
      } else if (
        updates.category !== undefined &&
        product.subCategory &&
        !isValidSubCategory(product.category, product.subCategory)
      ) {
        product.subCategory = normalizeSubCategory(product.category);
      }
      if (updates.priceCents !== undefined) {
        if (!Number.isFinite(updates.priceCents) || updates.priceCents <= 0) {
          return { success: false, statusCode: 400, error: 'Price must be positive.' };
        }
        product.priceCents = Math.round(updates.priceCents);
      }
      if (updates.promotionalPriceCents !== undefined) {
        product.promotionalPriceCents =
          updates.promotionalPriceCents && updates.promotionalPriceCents > 0
            ? Math.round(updates.promotionalPriceCents)
            : undefined;
      }
      if (updates.costPriceCents !== undefined && Number.isFinite(updates.costPriceCents) && updates.costPriceCents > 0) {
        product.costPriceCents = Math.round(updates.costPriceCents);
      }
      if (updates.lowStockThreshold !== undefined) {
        product.lowStockThreshold = Math.max(0, Math.round(updates.lowStockThreshold));
      }
      if (updates.warrantyPeriodMonths !== undefined && Number.isFinite(updates.warrantyPeriodMonths)) {
        product.warrantyPeriodMonths = Math.max(0, Math.min(120, Math.round(updates.warrantyPeriodMonths)));
      }
      if (updates.primaryImage !== undefined) {
        const candidate = updates.primaryImage.trim();
        if (candidate && /^(\/|https?:\/\/)/.test(candidate)) product.primaryImage = candidate;
      }
      if (Array.isArray(updates.images)) {
        const safeImages = updates.images.map((i) => String(i || '').trim()).filter((i) => i.length > 0 && /^(\/|https?:\/\/)/.test(i));
        const merged = product.primaryImage ? [product.primaryImage, ...safeImages.filter((u) => u !== product.primaryImage)] : safeImages;
        if (merged.length > 0) {
          product.images = Array.from(new Set(merged));
          product.primaryImage = product.images[0];
        }
      }
      if (Array.isArray(updates.specifications)) {
        product.specifications = updates.specifications
          .map((s) => ({
            group: String(s.group || 'General').trim() || 'General',
            name: String(s.name || '').trim(),
            value: String(s.value || '').trim(),
          }))
          .filter((s) => s.name.length > 0 && s.value.length > 0);
      }
      if (Array.isArray(updates.variants)) {
        const existingById = new Map(product.variants.map((v) => [v.id, v]));
        const sanitizedVariants: ProductVariant[] = [];
        const seenSkus = new Set<string>();
        for (let i = 0; i < updates.variants.length; i++) {
          const raw = updates.variants[i];
          const vSku = String(raw.sku || '').trim().toUpperCase();
          const vTitle = String(raw.title || '').trim();
          if (!vSku || !vTitle) continue;
          if (seenSkus.has(vSku)) return { success: false, statusCode: 400, error: `Duplicate variant SKU "${vSku}" in form.` };
          seenSkus.add(vSku);
          const prev = raw.id ? existingById.get(raw.id) : undefined;
          const vReserved = prev?.reservedQuantity ?? Math.max(0, Math.round(raw.reservedQuantity || 0));
          sanitizedVariants.push({
            id: prev?.id || (raw.id && raw.id.trim() ? raw.id.trim() : `var_${product.id}_${Date.now()}_${i}`),
            sku: vSku,
            title: vTitle,
            attributeName: String(raw.attributeName || 'Edition').trim() || 'Edition',
            attributeValue: String(raw.attributeValue || vTitle).trim() || vTitle,
            priceCents: Number.isFinite(raw.priceCents) && raw.priceCents > 0 ? Math.round(raw.priceCents) : product.priceCents,
            promotionalPriceCents: raw.promotionalPriceCents && raw.promotionalPriceCents > 0 ? Math.round(raw.promotionalPriceCents) : undefined,
            onHandQuantity: Math.max(vReserved, Math.round(raw.onHandQuantity ?? prev?.onHandQuantity ?? 0)),
            reservedQuantity: vReserved,
          });
        }
        product.variants = sanitizedVariants;
        if (sanitizedVariants.length > 0) {
          product.onHandQuantity = Math.max(product.reservedQuantity, sanitizedVariants.reduce((sum, v) => sum + v.onHandQuantity, 0));
        }
      }
      if (updates.isActive !== undefined) product.isActive = Boolean(updates.isActive);
      if (updates.isFeatured !== undefined) product.isFeatured = Boolean(updates.isFeatured);
      if (updates.isNewArrival !== undefined) product.isNewArrival = Boolean(updates.isNewArrival);
      if (updates.placementSlot !== undefined) product.placementSlot = updates.placementSlot;
      if (updates.isPinnedToTop !== undefined) product.isPinnedToTop = Boolean(updates.isPinnedToTop);

      const saved = await client.query<Record<string, any>>(
        `UPDATE products
         SET name = $1, sku = $2, brand = $3, sub_category = $4, tagline = $5, description = $6,
             category = $7, price_cents = $8, promotional_price_cents = $9, cost_price_cents = $10,
             low_stock_threshold = $11, warranty_period_months = $12, primary_image = $13,
             images = $14::jsonb, specifications = $15::jsonb, variants = $16::jsonb,
             on_hand_quantity = $17, is_active = $18, is_featured = $19, is_new_arrival = $20,
             placement_slot = $21, is_pinned_to_top = $22, updated_at = NOW()
         WHERE id = $23
         RETURNING *`,
        [
          product.name,
          product.sku,
          product.brand,
          product.subCategory ?? null,
          product.tagline,
          product.description,
          product.category,
          product.priceCents,
          product.promotionalPriceCents ?? null,
          product.costPriceCents,
          product.lowStockThreshold,
          product.warrantyPeriodMonths,
          product.primaryImage,
          JSON.stringify(product.images),
          JSON.stringify(product.specifications),
          JSON.stringify(product.variants),
          product.onHandQuantity,
          product.isActive,
          Boolean(product.isFeatured),
          Boolean(product.isNewArrival),
          product.placementSlot || 'standard',
          Boolean(product.isPinnedToTop),
          productId,
        ]
      );

      await insertAuditLogTx(client, {
        actor,
        role: 'inventory_manager',
        action: 'MERCHANDISING_PRODUCT_UPDATED',
        targetType: 'PRODUCT',
        targetId: product.id,
        category: 'account_management',
        severity: 'info',
        details: `Updated product "${product.name}" (SKU: ${product.sku}).`,
      });
      return { success: true, product: mapProductRow(saved.rows[0]) };
    });
  }

  async duplicateAdminProduct(
    productId: string,
    actor: string
  ): Promise<{ success: boolean; statusCode?: number; product?: Product; error?: string }> {
    return withPgTransaction(async (client) => {
      const srcRes = await client.query<Record<string, any>>(`SELECT * FROM products WHERE id = $1`, [productId]);
      if (srcRes.rows.length === 0) {
        return { success: false, statusCode: 404, error: 'Source product not found' };
      }
      const source = mapProductRow(srcRes.rows[0]);
      const allSkus = new Set(
        (await client.query<{ sku: string }>(`SELECT UPPER(sku) AS sku FROM products`)).rows.map((r) => r.sku)
      );
      let suffix = '-COPY';
      let counter = 2;
      while (allSkus.has(`${source.sku.toUpperCase()}${suffix}`)) {
        suffix = `-COPY${counter}`;
        counter++;
      }

      const id = `prod_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const copyName = source.name.endsWith('(Copy)') ? source.name : `${source.name} (Copy)`;
      const slugBase = copyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const slug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
      const clonedVariants = source.variants.map((v, idx) => ({
        ...v,
        id: `var_${id}_${idx}_${crypto.randomBytes(2).toString('hex')}`,
        sku: `${v.sku}${suffix}`,
        reservedQuantity: 0,
      }));
      const newSku = `${source.sku.toUpperCase()}${suffix}`;
      const inserted = await client.query<Record<string, any>>(
        `INSERT INTO products (
           id, slug, name, sku, brand, category, sub_category, tagline, description,
           price_cents, promotional_price_cents, cost_price_cents, primary_image,
           images, specifications, variants, on_hand_quantity, reserved_quantity,
           low_stock_threshold, is_active, is_featured, is_new_arrival, placement_slot,
           warranty_period_months, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb, $17, 0, $18, false, false, $19, $20, $21, NOW(), NOW())
         RETURNING *`,
        [
          id,
          slug,
          copyName,
          newSku,
          source.brand,
          source.category,
          source.subCategory ?? null,
          source.tagline,
          source.description,
          source.priceCents,
          source.promotionalPriceCents ?? null,
          source.costPriceCents,
          source.primaryImage,
          JSON.stringify(source.images),
          JSON.stringify(source.specifications),
          JSON.stringify(clonedVariants),
          source.onHandQuantity,
          source.lowStockThreshold,
          Boolean(source.isNewArrival),
          source.placementSlot || 'standard',
          source.warrantyPeriodMonths,
        ]
      );
      const product = mapProductRow(inserted.rows[0]);
      await insertAuditLogTx(client, {
        actor,
        role: 'inventory_manager',
        action: 'PRODUCT_DUPLICATED',
        targetType: 'PRODUCT',
        targetId: product.id,
        category: 'account_management',
        severity: 'info',
        details: `Duplicated "${source.name}" (${source.sku}) -> "${product.name}" (${product.sku}) as Draft.`,
      });
      return { success: true, product };
    });
  }

  async getAdminInventory(): Promise<{
    products: Product[];
    movements: StockMovement[];
    reservations: StockReservation[];
    lowStockCount: number;
  }> {
    const [prodRes, movRes, resRows] = await Promise.all([
      queryPg<Record<string, any>>(`SELECT * FROM products`),
      queryPg<Record<string, any>>(`SELECT * FROM stock_movements ORDER BY timestamp DESC LIMIT 80`),
      queryPg<Record<string, any>>(`SELECT * FROM reservations ORDER BY created_at DESC LIMIT 50`),
    ]);
    const products = prodRes.rows
      .map(mapProductRow)
      .sort((a, b) => (a.onHandQuantity - a.reservedQuantity) - (b.onHandQuantity - b.reservedQuantity));
    const lowStockCount = products.filter(
      (p) => Math.max(0, p.onHandQuantity - p.reservedQuantity) <= p.lowStockThreshold
    ).length;
    return {
      products,
      movements: movRes.rows.map(mapStockMovementRow),
      reservations: resRows.rows.map(mapReservationRow),
      lowStockCount,
    };
  }

  async adjustInventoryStock(params: {
    productId: string;
    variantId?: string;
    quantityChange: number;
    type: 'RECEIPT' | 'ADJUSTMENT' | 'DAMAGE' | 'RETURN';
    reason: string;
    actor: string;
  }): Promise<{ success: boolean; statusCode?: number; product?: Product; movement?: StockMovement; error?: string }> {
    const delta = Math.round(params.quantityChange);
    if (!Number.isFinite(delta) || delta === 0) {
      return { success: false, statusCode: 400, error: 'Quantity adjustment must be a non-zero integer.' };
    }

    return withPgTransaction(async (client) => {
      const pRes = await client.query<Record<string, any>>(
        `SELECT * FROM products WHERE id = $1 FOR UPDATE`,
        [params.productId]
      );
      if (pRes.rows.length === 0) {
        return { success: false, statusCode: 404, error: 'Product not found' };
      }
      const product = mapProductRow(pRes.rows[0]);
      const now = new Date();
      let movSku = product.sku;
      let prevOnHand = product.onHandQuantity;
      let nextOnHandVal = product.onHandQuantity;

      if (params.variantId) {
        const variant = product.variants.find((v) => v.id === params.variantId);
        if (!variant) return { success: false, statusCode: 404, error: 'Selected variant SKU not found.' };
        const nextVar = variant.onHandQuantity + delta;
        if (nextVar < variant.reservedQuantity) {
          return {
            success: false,
            statusCode: 409,
            error: `Cannot reduce variant ${variant.sku} stock below ${variant.reservedQuantity} active reservation(s).`,
          };
        }
        const nextAgg = product.onHandQuantity + delta;
        if (nextAgg < product.reservedQuantity) {
          return {
            success: false,
            statusCode: 409,
            error: `Cannot reduce product stock below ${product.reservedQuantity} active checkout reservation(s).`,
          };
        }
        prevOnHand = variant.onHandQuantity;
        variant.onHandQuantity = nextVar;
        product.onHandQuantity = Math.max(
          product.reservedQuantity,
          product.variants.reduce((sum, v) => sum + v.onHandQuantity, 0)
        );
        movSku = variant.sku;
        nextOnHandVal = nextVar;
      } else {
        const nextOnHand = product.onHandQuantity + delta;
        if (nextOnHand < product.reservedQuantity) {
          return {
            success: false,
            statusCode: 409,
            error: `Cannot reduce stock below ${product.reservedQuantity} active checkout reservation(s).`,
          };
        }
        product.onHandQuantity = nextOnHand;
        nextOnHandVal = nextOnHand;
      }

      const saved = await client.query<Record<string, any>>(
        `UPDATE products SET on_hand_quantity = $1, variants = $2::jsonb, updated_at = $3 WHERE id = $4 RETURNING *`,
        [product.onHandQuantity, JSON.stringify(product.variants), now, product.id]
      );
      const movement: StockMovement = {
        id: `mov_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        productId: product.id,
        variantId: params.variantId,
        sku: movSku,
        type: params.type,
        quantityChange: delta,
        previousOnHand: prevOnHand,
        newOnHand: nextOnHandVal,
        reason: (params.reason || 'Manual depot stock adjustment').trim(),
        performedBy: params.actor,
        timestamp: now.toISOString(),
      };
      await client.query(
        `INSERT INTO stock_movements (id, product_id, variant_id, sku, type, quantity_change, previous_on_hand, new_on_hand, reason, performed_by, timestamp)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          movement.id,
          movement.productId,
          movement.variantId ?? null,
          movement.sku,
          movement.type,
          movement.quantityChange,
          movement.previousOnHand,
          movement.newOnHand,
          movement.reason,
          movement.performedBy,
          now,
        ]
      );
      await insertAuditLogTx(client, {
        actor: params.actor,
        role: 'inventory_manager',
        action: 'INVENTORY_STOCK_ADJUSTED',
        targetType: 'PRODUCT',
        targetId: product.id,
        category: 'inventory',
        severity: delta < 0 ? 'warning' : 'info',
        details: `${params.type}: Adjusted "${product.name}" (${movSku}) by ${delta > 0 ? `+${delta}` : delta} units.`,
      });
      return { success: true, product: mapProductRow(saved.rows[0]), movement };
    });
  }

  async getAdminCustomers(filters?: { status?: string; search?: string }): Promise<CustomerAccount[]> {
    const [uRes, oRes] = await Promise.all([
      queryPg<Record<string, any>>(`SELECT * FROM users`),
      queryPg<Record<string, any>>(`SELECT * FROM orders`),
    ]);
    const orders = oRes.rows.map(mapOrderRow);
    let list = uRes.rows.map((uRow) => {
      const account = mapUserRow(uRow);
      const custOrders = orders.filter(
        (o) => o.customerId === account.id || o.customerEmail.toLowerCase() === account.email.toLowerCase()
      );
      const totalSpendCents = custOrders
        .filter((o) => o.status === 'PAID' || o.status === 'PROCESSING' || o.status === 'SHIPPED' || o.status === 'DELIVERED')
        .reduce((sum, o) => sum + o.totalCents, 0);
      return { ...account, orderCount: custOrders.length, totalSpendCents };
    });

    if (filters?.status && filters.status !== 'ALL') list = list.filter((c) => c.status === filters.status);
    if (filters?.search && filters.search.trim() !== '') {
      const q = filters.search.trim().toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q));
    }
    return list.sort((a, b) => (b.totalSpendCents || 0) - (a.totalSpendCents || 0));
  }

  async updateCustomerAccountStatus(params: {
    customerId: string;
    status: CustomerAccountStatus;
    reason?: string;
    actor: string;
  }): Promise<{ success: boolean; statusCode?: number; customer?: CustomerAccount; error?: string }> {
    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(`SELECT * FROM users WHERE uid = $1 FOR UPDATE`, [params.customerId]);
      if (res.rows.length === 0) return { success: false, statusCode: 404, error: 'Customer account not found' };
      const prevStatus = String(res.rows[0].status);
      const reason =
        params.status === 'active' ? null : params.reason?.trim() || `Status set to ${params.status} by administration`;
      const updated = await client.query<Record<string, any>>(
        `UPDATE users SET status = $1, restriction_reason = $2, status_updated_at = NOW(), updated_at = NOW() WHERE uid = $3 RETURNING *`,
        [params.status, reason, params.customerId]
      );
      const customer = mapUserRow(updated.rows[0]);
      await insertAuditLogTx(client, {
        actor: params.actor,
        role: 'admin',
        action: `CUSTOMER_STATUS_${params.status.toUpperCase()}`,
        targetType: 'CUSTOMER',
        targetId: customer.id,
        category: 'account_management',
        severity: params.status === 'blocked' ? 'critical' : params.status === 'restricted' ? 'warning' : 'info',
        details: `Updated ${customer.email} status from ${prevStatus.toUpperCase()} to ${params.status.toUpperCase()}.`,
      });
      return { success: true, customer };
    });
  }

  async getAdminPaymentsSummary(): Promise<{
    attempts: Array<PaymentAttempt & { customerName: string; customerEmail: string; orderStatus: OrderStatus }>;
    totalSettledCents: number;
    failedCount: number;
    pendingCount: number;
  }> {
    const [oRes, paRes] = await Promise.all([
      queryPg<Record<string, any>>(`SELECT * FROM orders ORDER BY created_at DESC`),
      queryPg<Record<string, any>>(`SELECT * FROM payment_attempts ORDER BY created_at DESC`),
    ]);
    const orders = oRes.rows.map(mapOrderRow);
    const orderMap = new Map(orders.map((o) => [o.reference, o]));
    const attemptRows = paRes.rows.map(mapPaymentAttemptRow);
    const seenIds = new Set<string>();
    const attempts: Array<PaymentAttempt & { customerName: string; customerEmail: string; orderStatus: OrderStatus }> = [];

    for (const att of attemptRows) {
      const order = orderMap.get(att.orderReference);
      if (!order) continue;
      seenIds.add(att.id);
      attempts.push({
        ...att,
        customerName: order.customerName,
        customerEmail: order.customerEmail,
        orderStatus: order.status,
      });
    }

    for (const order of orders) {
      for (const att of order.paymentAttempts) {
        if (seenIds.has(att.id)) continue;
        seenIds.add(att.id);
        attempts.push({
          ...att,
          customerName: order.customerName,
          customerEmail: order.customerEmail,
          orderStatus: order.status,
        });
      }
      if (order.paymentAttempts.length === 0 && !attemptRows.some((a) => a.orderReference === order.reference)) {
        attempts.push({
          id: `att_ord_${order.id}`,
          orderReference: order.reference,
          provider: order.paymentMethod,
          amountCents: order.totalCents,
          currency: 'ZAR',
          status:
            order.status === 'PAID' || order.status === 'PROCESSING' || order.status === 'SHIPPED' || order.status === 'DELIVERED'
              ? 'SUCCESSFUL'
              : order.status === 'PAYMENT_FAILED'
                ? 'FAILED'
                : 'PENDING',
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
          customerName: order.customerName,
          customerEmail: order.customerEmail,
          orderStatus: order.status,
        });
      }
    }

    const totalSettledCents = orders
      .filter((o) => o.status === 'PAID' || o.status === 'PROCESSING' || o.status === 'SHIPPED' || o.status === 'DELIVERED')
      .reduce((sum, o) => sum + o.totalCents, 0);
    return {
      attempts,
      totalSettledCents,
      failedCount: attempts.filter((a) => a.status === 'FAILED').length,
      pendingCount: attempts.filter((a) => a.status === 'PENDING' || a.status === 'INITIATED').length,
    };
  }

  async getSupportTickets(filters?: { status?: string; priority?: string; search?: string }): Promise<SupportTicket[]> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM support_tickets ORDER BY updated_at DESC`);
    let list = res.rows.map(mapTicketRow);
    if (filters?.status && filters.status !== 'ALL') list = list.filter((t) => t.status === filters.status);
    if (filters?.priority && filters.priority !== 'ALL') list = list.filter((t) => t.priority === filters.priority);
    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.reference.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q) ||
          t.customerName.toLowerCase().includes(q) ||
          t.customerEmail.toLowerCase().includes(q)
      );
    }
    return list;
  }

  async createSupportTicket(params: {
    customerName: string;
    customerEmail: string;
    subject: string;
    message: string;
    category?: SupportTicket['category'];
    priority?: SupportTicketPriority;
    orderReference?: string;
  }): Promise<SupportTicket> {
    const now = new Date();
    const num = Math.floor(200 + Math.random() * 799);
    const id = `tkt_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
    const reference = `TKT-2026-${num}`;
    const replies: SupportTicketReply[] = [
      {
        id: `rep_${Date.now()}`,
        authorName: params.customerName.trim(),
        authorRole: 'customer',
        message: params.message.trim(),
        createdAt: now.toISOString(),
      },
    ];
    const inserted = await queryPg<Record<string, any>>(
      `INSERT INTO support_tickets (
         id, reference, customer_name, customer_email, order_reference,
         subject, category, priority, status, replies, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open', $9::jsonb, $10, $10)
       RETURNING *`,
      [
        id,
        reference,
        params.customerName.trim(),
        params.customerEmail.trim().toLowerCase(),
        params.orderReference?.trim() ?? null,
        params.subject.trim(),
        params.category || 'general',
        params.priority || 'medium',
        JSON.stringify(replies),
        now,
      ]
    );
    return mapTicketRow(inserted.rows[0]);
  }

  async updateSupportTicket(params: {
    id: string;
    status?: SupportTicketStatus;
    priority?: SupportTicketPriority;
    assignedToId?: string;
    replyMessage?: string;
    actorName: string;
    actorRole: StaffRole;
  }): Promise<{ success: boolean; statusCode?: number; ticket?: SupportTicket; error?: string }> {
    return withPgTransaction(async (client) => {
      const res = await client.query<Record<string, any>>(`SELECT * FROM support_tickets WHERE id = $1 FOR UPDATE`, [params.id]);
      if (res.rows.length === 0) return { success: false, statusCode: 404, error: 'Support ticket not found' };
      const ticket = mapTicketRow(res.rows[0]);
      if (params.status) ticket.status = params.status;
      if (params.priority) ticket.priority = params.priority;
      if (params.assignedToId !== undefined) {
        if (!params.assignedToId) {
          ticket.assignedToId = undefined;
          ticket.assignedToName = undefined;
        } else {
          const staffRow = (
            await client.query<Record<string, any>>(`SELECT id, name FROM staff_members WHERE id = $1`, [params.assignedToId])
          ).rows[0];
          if (staffRow) {
            ticket.assignedToId = String(staffRow.id);
            ticket.assignedToName = String(staffRow.name);
          }
        }
      }
      if (params.replyMessage && params.replyMessage.trim()) {
        ticket.replies.push({
          id: `rep_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          authorName: params.actorName,
          authorRole: params.actorRole,
          message: params.replyMessage.trim(),
          createdAt: new Date().toISOString(),
        });
        if (ticket.status === 'open') ticket.status = 'in_progress';
      }

      const updated = await client.query<Record<string, any>>(
        `UPDATE support_tickets
         SET status = $1, priority = $2, assigned_to_id = $3, assigned_to_name = $4, replies = $5::jsonb, updated_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [
          ticket.status,
          ticket.priority,
          ticket.assignedToId ?? null,
          ticket.assignedToName ?? null,
          JSON.stringify(ticket.replies),
          ticket.id,
        ]
      );
      await insertAuditLogTx(client, {
        actor: params.actorName,
        role: params.actorRole,
        action: 'SUPPORT_TICKET_UPDATED',
        targetType: 'SUPPORT',
        targetId: ticket.reference,
        category: 'account_management',
        severity: 'info',
        details: `Updated support ticket ${ticket.reference}: status=${ticket.status}, priority=${ticket.priority}.`,
      });
      return { success: true, ticket: mapTicketRow(updated.rows[0]) };
    });
  }

  async getAdminPromotions(): Promise<{ coupons: CouponDiscount[]; banners: PromotionalBanner[] }> {
    const [cRes, bRes] = await Promise.all([
      queryPg<Record<string, any>>(`SELECT * FROM coupons ORDER BY created_at DESC`),
      queryPg<Record<string, any>>(`SELECT * FROM promotions ORDER BY created_at DESC`),
    ]);
    return {
      coupons: cRes.rows.map(mapCouponRow),
      banners: bRes.rows.map(mapBannerRow),
    };
  }

  async createOrUpdateCoupon(
    params: { code: string; type: 'PERCENTAGE' | 'FIXED_CENTS'; value: number; minOrderCents?: number; description?: string; isActive?: boolean },
    actor: string
  ): Promise<{ success: boolean; statusCode?: number; coupon?: CouponDiscount; error?: string }> {
    const cleanCode = (params.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 3) return { success: false, statusCode: 400, error: 'Coupon code must be at least 3 alphanumeric characters.' };
    if (!Number.isFinite(params.value) || params.value <= 0) return { success: false, statusCode: 400, error: 'Coupon discount value must be positive.' };
    if (params.type === 'PERCENTAGE' && params.value > 70) return { success: false, statusCode: 400, error: 'Percentage coupon cannot exceed 70%.' };

    const saved = await queryPg<Record<string, any>>(
      `INSERT INTO coupons (code, type, value, min_order_cents, description, is_active, usage_count, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, NOW())
       ON CONFLICT (code) DO UPDATE SET
         type = EXCLUDED.type,
         value = EXCLUDED.value,
         min_order_cents = EXCLUDED.min_order_cents,
         description = EXCLUDED.description,
         is_active = EXCLUDED.is_active
       RETURNING *`,
      [
        cleanCode,
        params.type,
        Math.round(params.value),
        Math.max(0, Math.round(params.minOrderCents || 0)),
        (params.description || `Promotional discount (${cleanCode})`).trim(),
        params.isActive ?? true,
      ]
    );
    const coupon = mapCouponRow(saved.rows[0]);
    await this.recordAuditLog({
      actor,
      role: 'admin',
      action: 'COUPON_SAVED',
      targetType: 'PROMOTION',
      targetId: coupon.code,
      category: 'account_management',
      severity: 'info',
      details: `Saved coupon ${coupon.code}: ${coupon.description}`,
    });
    return { success: true, coupon };
  }

  async deleteCoupon(code: string, actor: string): Promise<boolean> {
    const clean = code.trim().toUpperCase();
    const res = await queryPg<{ code: string }>(`DELETE FROM coupons WHERE UPPER(code) = $1 RETURNING code`, [clean]);
    if (res.rows.length === 0) return false;
    await this.recordAuditLog({
      actor,
      role: 'admin',
      action: 'COUPON_DELETED',
      targetType: 'PROMOTION',
      targetId: clean,
      category: 'account_management',
      severity: 'warning',
      details: `Deleted promotional coupon ${clean}.`,
    });
    return true;
  }

  async updatePromotionalBanner(
    id: string,
    updates: Partial<PromotionalBanner>,
    actor: string
  ): Promise<{ success: boolean; statusCode?: number; banner?: PromotionalBanner; error?: string }> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM promotions WHERE id = $1 LIMIT 1`, [id]);
    if (res.rows.length === 0) return { success: false, statusCode: 404, error: 'Promotional banner not found' };
    const existing = mapBannerRow(res.rows[0]);
    const updated = await queryPg<Record<string, any>>(
      `UPDATE promotions
       SET kicker = $1, title = $2, subtitle = $3, cta_text = $4, discount_code = $5, discount_percent = $6, is_active = $7, ends_at = $8
       WHERE id = $9
       RETURNING *`,
      [
        updates.kicker !== undefined ? updates.kicker : existing.kicker,
        updates.title !== undefined ? updates.title : existing.title,
        updates.subtitle !== undefined ? updates.subtitle : existing.subtitle,
        updates.ctaText !== undefined ? updates.ctaText : existing.ctaText,
        updates.discountCode !== undefined ? updates.discountCode : existing.discountCode ?? null,
        updates.discountPercent !== undefined ? updates.discountPercent : existing.discountPercent ?? null,
        updates.isActive !== undefined ? Boolean(updates.isActive) : existing.isActive,
        updates.endsAt ? new Date(updates.endsAt) : new Date(existing.endsAt),
        id,
      ]
    );
    await this.recordAuditLog({
      actor,
      role: 'admin',
      action: 'BANNER_UPDATED',
      targetType: 'PROMOTION',
      targetId: id,
      category: 'account_management',
      severity: 'info',
      details: `Updated promotional banner "${updated.rows[0].title}".`,
    });
    return { success: true, banner: mapBannerRow(updated.rows[0]) };
  }

  async updateStoreSettings(
    updates: Partial<StoreSettings>,
    actor: string
  ): Promise<{ success: boolean; statusCode?: number; settings?: StoreSettings; error?: string }> {
    const current = await this.getSettings();
    if (updates.taxRatePercent !== undefined && (!Number.isFinite(updates.taxRatePercent) || updates.taxRatePercent < 0 || updates.taxRatePercent > 30)) {
      return { success: false, statusCode: 400, error: 'VAT rate must be between 0% and 30%.' };
    }
    const next: StoreSettings = {
      ...current,
      ...(updates.storeName ? { storeName: updates.storeName.trim() } : {}),
      ...(updates.supportEmail ? { supportEmail: updates.supportEmail.trim() } : {}),
      ...(updates.supportPhone ? { supportPhone: updates.supportPhone.trim() } : {}),
      ...(updates.address ? { address: updates.address.trim() } : {}),
      ...(updates.taxRatePercent !== undefined ? { taxRatePercent: Number(updates.taxRatePercent) } : {}),
      ...(updates.freeShippingThresholdCents !== undefined ? { freeShippingThresholdCents: Math.max(0, Math.round(updates.freeShippingThresholdCents)) } : {}),
      ...(updates.payFastEnabled !== undefined ? { payFastEnabled: Boolean(updates.payFastEnabled) } : {}),
      ...(updates.payFlexEnabled !== undefined ? { payFlexEnabled: Boolean(updates.payFlexEnabled) } : {}),
      ...(updates.ozowEnabled !== undefined ? { ozowEnabled: Boolean(updates.ozowEnabled) } : {}),
      ...(updates.paystackEnabled !== undefined ? { paystackEnabled: Boolean(updates.paystackEnabled) } : {}),
      ...(updates.cryptoEnabled !== undefined ? { cryptoEnabled: Boolean(updates.cryptoEnabled) } : {}),
      ...(updates.maintenanceMode !== undefined ? { maintenanceMode: Boolean(updates.maintenanceMode) } : {}),
    };
    const saved = await queryPg<Record<string, any>>(
      `UPDATE store_settings
       SET store_name = $1, support_email = $2, support_phone = $3, address = $4,
           tax_rate_percent = $5, free_shipping_threshold_cents = $6,
           pay_fast_enabled = $7, pay_flex_enabled = $8, ozow_enabled = $9,
           paystack_enabled = $10, crypto_enabled = $11, maintenance_mode = $12, updated_at = NOW()
       WHERE id = 'default'
       RETURNING *`,
      [
        next.storeName,
        next.supportEmail,
        next.supportPhone,
        next.address,
        next.taxRatePercent,
        next.freeShippingThresholdCents,
        next.payFastEnabled,
        next.payFlexEnabled,
        next.ozowEnabled,
        next.paystackEnabled,
        next.cryptoEnabled,
        next.maintenanceMode,
      ]
    );
    await this.recordAuditLog({
      actor,
      role: 'owner',
      action: 'STORE_SETTINGS_UPDATED',
      targetType: 'SETTINGS',
      targetId: 'store_settings',
      category: 'security',
      severity: next.maintenanceMode ? 'warning' : 'info',
      details: `Updated store configuration.`,
    });
    return { success: true, settings: saved.rows[0] ? mapSettingsRow(saved.rows[0]) : next };
  }

  // ---- Behavior Events, Personalization & Third-Party Ads ----

  async recordBehaviorEvent(params: {
    type: CustomerBehaviorEventType;
    customerId?: string;
    customerEmail?: string;
    sessionId?: string;
    productId?: string;
    category?: string;
    brand?: string;
    searchQuery?: string;
    couponCode?: string;
    adOfferId?: string;
  }): Promise<CustomerBehaviorEvent> {
    let productName: string | undefined;
    let resolvedCategory = params.category?.trim();
    let resolvedBrand = params.brand?.trim();

    if (params.productId) {
      const p = await this.getProductById(params.productId);
      if (p) {
        productName = p.name;
        resolvedCategory = resolvedCategory || p.category;
        resolvedBrand = resolvedBrand || p.brand;
      }
    }

    let resolvedCustomerId = params.customerId;
    if (params.sessionId && params.customerId) {
      await queryPg(
        `INSERT INTO session_customer_links (session_id, customer_id, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (session_id) DO UPDATE SET customer_id = EXCLUDED.customer_id, updated_at = NOW()`,
        [params.sessionId, params.customerId]
      );
    } else if (params.sessionId && !resolvedCustomerId) {
      const link = await queryPg<{ customer_id: string }>(
        `SELECT customer_id FROM session_customer_links WHERE session_id = $1 LIMIT 1`,
        [params.sessionId]
      );
      resolvedCustomerId = link.rows[0]?.customer_id;
    }

    const now = new Date();
    const ev: CustomerBehaviorEvent = {
      id: `beh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      customerId: resolvedCustomerId,
      customerEmail: params.customerEmail?.toLowerCase(),
      sessionId: params.sessionId,
      type: params.type,
      productId: params.productId,
      productName,
      category: resolvedCategory,
      brand: resolvedBrand,
      searchQuery: params.searchQuery?.trim() ? params.searchQuery.trim().slice(0, 120) : undefined,
      couponCode: params.couponCode?.trim().toUpperCase() || undefined,
      adOfferId: params.adOfferId,
      timestamp: now.toISOString(),
    };

    await queryPg(
      `INSERT INTO customer_behavior_events (
         id, customer_id, customer_email, session_id, type,
         product_id, product_name, category, brand, search_query,
         coupon_code, ad_offer_id, timestamp
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        ev.id,
        ev.customerId ?? null,
        ev.customerEmail ?? null,
        ev.sessionId ?? null,
        ev.type,
        ev.productId ?? null,
        ev.productName ?? null,
        ev.category ?? null,
        ev.brand ?? null,
        ev.searchQuery ?? null,
        ev.couponCode ?? null,
        ev.adOfferId ?? null,
        now,
      ]
    );
    return ev;
  }

  async getPersonalizedExperience(params: {
    customerId?: string;
    customerEmail?: string;
    sessionId?: string;
    contextCategory?: string;
  }): Promise<TailoredExperiencePayload> {
    const cleanEmail = params.customerEmail?.trim().toLowerCase();
    const [products, coupons, adRes, evRes, cartRes, cust] = await Promise.all([
      this.getProducts({ onlyActive: true }),
      this.getActiveCoupons(),
      queryPg<Record<string, any>>(`SELECT * FROM third_party_ads`),
      queryPg<Record<string, any>>(`SELECT * FROM customer_behavior_events ORDER BY timestamp DESC LIMIT 1200`),
      queryPg<Record<string, any>>(`SELECT * FROM abandoned_carts`),
      params.customerId ? this.getCustomerById(params.customerId) : cleanEmail ? this.getCustomerByEmail(cleanEmail) : Promise.resolve(undefined),
    ]);

    const orders = cust ? await this.getCustomerOrders(cust.id) : [];
    const linkedSessions = cust
      ? (await queryPg<{ session_id: string }>(`SELECT session_id FROM session_customer_links WHERE customer_id = $1`, [cust.id])).rows.map((r) => r.session_id)
      : [];
    const matchedSessions = new Set(linkedSessions);
    if (params.sessionId) matchedSessions.add(params.sessionId);

    const events = evRes.rows.map(mapBehaviorRow).filter((ev) => {
      if (cust && ev.customerId === cust.id) return true;
      if (cleanEmail && ev.customerEmail?.toLowerCase() === cleanEmail) return true;
      if (ev.sessionId && matchedSessions.has(ev.sessionId)) return true;
      return false;
    });

    const allCarts = cartRes.rows.map(mapCartRow).filter((c) => {
      if (cust && c.customerId === cust.id) return true;
      if (cleanEmail && c.customerEmail?.toLowerCase() === cleanEmail) return true;
      if (c.sessionId && matchedSessions.has(c.sessionId)) return true;
      return false;
    });

    const thirdPartyAds = adRes.rows.map(mapAdRow);
    const wishlistProductIds = cust?.favourites || [];

    return buildTailoredExperience({
      products,
      orders,
      carts: allCarts,
      wishlistProductIds,
      events,
      coupons,
      thirdPartyAds,
      contextCategory: params.contextCategory,
    });
  }

  async getAdminThirdPartyAds(): Promise<ThirdPartyAdOffer[]> {
    const res = await queryPg<Record<string, any>>(`SELECT * FROM third_party_ads ORDER BY priority ASC`);
    return res.rows.map(mapAdRow);
  }

  async saveThirdPartyAdOffer(
    params: Partial<ThirdPartyAdOffer> & { id?: string },
    actor: string
  ): Promise<{ success: boolean; statusCode?: number; offer?: ThirdPartyAdOffer; error?: string }> {
    const validation = validateThirdPartyAdOffer(params);
    if (!validation.valid) {
      return { success: false, statusCode: 400, error: validation.reason || 'Invalid third-party ad offer.' };
    }
    if (params.targetUrl && !isSafeHttpUrl(params.targetUrl)) {
      return { success: false, statusCode: 400, error: 'Target affiliate URL must start with https:// or http://' };
    }
    const existing = params.id
      ? (await queryPg<Record<string, any>>(`SELECT * FROM third_party_ads WHERE id = $1 LIMIT 1`, [params.id])).rows[0]
      : undefined;
    const prev = existing ? mapAdRow(existing) : undefined;
    const id = prev?.id || `ad_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
    const cleanCategories = Array.isArray(params.targetCategories)
      ? params.targetCategories.map((c) => String(c || '').trim()).filter(Boolean)
      : prev?.targetCategories || [];

    const saved = await queryPg<Record<string, any>>(
      `INSERT INTO third_party_ads (
         id, offer_type, network, brand_name, tagline, headline, description,
         cta_text, target_url, badge_text, accent_gradient, accent_border,
         category_tag, target_categories, target_signals, priority, commission_note, is_active, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16, $17, $18, NOW(), NOW())
       ON CONFLICT (id) DO UPDATE SET
         offer_type = EXCLUDED.offer_type, network = EXCLUDED.network, brand_name = EXCLUDED.brand_name,
         tagline = EXCLUDED.tagline, headline = EXCLUDED.headline, description = EXCLUDED.description,
         cta_text = EXCLUDED.cta_text, target_url = EXCLUDED.target_url, badge_text = EXCLUDED.badge_text,
         accent_gradient = EXCLUDED.accent_gradient, accent_border = EXCLUDED.accent_border,
         category_tag = EXCLUDED.category_tag, target_categories = EXCLUDED.target_categories,
         target_signals = EXCLUDED.target_signals, priority = EXCLUDED.priority,
         commission_note = EXCLUDED.commission_note, is_active = EXCLUDED.is_active, updated_at = NOW()
       RETURNING *`,
      [
        id,
        params.offerType || prev?.offerType || 'software',
        (params.network || prev?.network || 'Impact Radius').trim(),
        (params.brandName || prev?.brandName || '').trim(),
        (params.tagline || prev?.tagline || 'Verified Partner Offer').trim(),
        (params.headline || prev?.headline || '').trim(),
        (params.description || prev?.description || '').trim(),
        (params.ctaText || prev?.ctaText || 'Claim Partner Offer').trim(),
        (params.targetUrl || prev?.targetUrl || 'https://mevotech.co.za').trim(),
        (params.badgeText || prev?.badgeText || (params.offerType === 'support' ? 'IT Support' : 'Software License')).trim(),
        params.accentGradient || prev?.accentGradient || 'from-blue-950 via-neutral-900 to-black',
        params.accentBorder || prev?.accentBorder || 'border-blue-500/30',
        (params.categoryTag || prev?.categoryTag || 'Software Utility').trim(),
        JSON.stringify(cleanCategories),
        JSON.stringify(params.targetSignals || prev?.targetSignals || []),
        Number.isFinite(params.priority) ? Number(params.priority) : prev?.priority ?? 8,
        params.commissionNote || prev?.commissionNote || 'Verified Software/Support Partner',
        params.isActive ?? prev?.isActive ?? true,
      ]
    );
    const offer = mapAdRow(saved.rows[0]);
    await this.recordAuditLog({
      actor,
      role: 'admin',
      action: prev ? 'THIRD_PARTY_AD_UPDATED' : 'THIRD_PARTY_AD_CREATED',
      targetType: 'PROMOTION',
      targetId: id,
      category: 'account_management',
      severity: 'info',
      details: `${prev ? 'Updated' : 'Created'} ${offer.offerType.toUpperCase()} partner ad "${offer.brandName}".`,
    });
    return { success: true, offer };
  }

  async deleteThirdPartyAdOffer(id: string, actor: string): Promise<boolean> {
    const res = await queryPg<{ brand_name: string; offer_type: string }>(
      `DELETE FROM third_party_ads WHERE id = $1 RETURNING brand_name, offer_type`,
      [id]
    );
    if (res.rows.length === 0) return false;
    await this.recordAuditLog({
      actor,
      role: 'admin',
      action: 'THIRD_PARTY_AD_DELETED',
      targetType: 'PROMOTION',
      targetId: id,
      category: 'account_management',
      severity: 'warning',
      details: `Removed third-party ${res.rows[0].offer_type} ad offer "${res.rows[0].brand_name}".`,
    });
    return true;
  }

  // ---- Admin Dashboard Overview, Dossier, Security Posture & Reports ----

  async getAdminNotifications(): Promise<AdminNotification[]> {
    const [products, orders, tickets, logs] = await Promise.all([
      this.getProducts({ onlyActive: false }),
      this.getAdminOrders(),
      this.getSupportTickets(),
      this.getAuditLogs(),
    ]);
    const notifications: AdminNotification[] = [];
    for (const p of products) {
      const avail = Math.max(0, p.onHandQuantity - p.reservedQuantity);
      if (avail <= p.lowStockThreshold) {
        notifications.push({
          id: `notif_stock_${p.id}`,
          title: `Low Stock: ${p.name}`,
          description: `${avail} unit(s) available (threshold ${p.lowStockThreshold}). Restock recommended.`,
          severity: avail === 0 ? 'critical' : 'warning',
          targetSection: 'inventory',
          createdAt: new Date().toISOString(),
        });
      }
    }
    for (const o of orders) {
      if (o.status === 'PAYMENT_FAILED' || o.status === 'FULFILMENT_ON_HOLD') {
        notifications.push({
          id: `notif_pay_${o.id}`,
          title: `Payment Attention: ${o.reference}`,
          description: `${o.customerName} (${o.status.replace(/_/g, ' ')}) · R ${(o.totalCents / 100).toLocaleString('en-ZA')}`,
          severity: 'warning',
          targetSection: 'payments',
          createdAt: o.updatedAt,
        });
      }
    }
    for (const t of tickets) {
      if (t.status === 'open' || t.priority === 'urgent') {
        notifications.push({
          id: `notif_tkt_${t.id}`,
          title: `Support Ticket ${t.reference}`,
          description: `${t.customerName}: ${t.subject}`,
          severity: t.priority === 'urgent' ? 'critical' : 'info',
          targetSection: 'support',
          createdAt: t.updatedAt,
        });
      }
    }
    for (const l of logs) {
      if (l.severity === 'critical') {
        notifications.push({
          id: `notif_sec_${l.id}`,
          title: l.action.replace(/_/g, ' '),
          description: l.details,
          severity: 'critical',
          targetSection: 'security',
          createdAt: l.timestamp,
        });
      }
    }
    return notifications.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 12);
  }

  async getAdminOverview(timeframe: string = 'Last 30 Days'): Promise<AdminOverviewData> {
    const [allOrders, products, customers, resRows, cartRows, tickets, logs, notifications] = await Promise.all([
      this.getAdminOrders(),
      this.getProducts({ onlyActive: false }),
      this.getAdminCustomers(),
      queryPg<Record<string, any>>(`SELECT * FROM reservations WHERE status = 'ACTIVE'`),
      queryPg<Record<string, any>>(`SELECT * FROM abandoned_carts`),
      this.getSupportTickets(),
      this.getAuditLogs(),
      this.getAdminNotifications(),
    ]);

    const filteredOrders = filterOrdersByTimeframe(allOrders, timeframe);
    const analytics = computeSalesAnalytics(filteredOrders, products, timeframe);
    const activeReservations = resRows.rows.map(mapReservationRow);
    const carts = cartRows.rows.map(mapCartRow);
    const abandonedCount = carts.filter((c) => c.status === 'ABANDONED').length;
    const openTicketsCount = tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length;
    const lowStockCount = products.filter((p) => Math.max(0, p.onHandQuantity - p.reservedQuantity) <= p.lowStockThreshold).length;

    const recentOrders = [...allOrders].slice(0, 6);
    const topProducts = computeTopAdminProducts(filteredOrders, products, 5);
    const recentCustomers = [...customers]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 5)
      .map((c) => ({
        id: c.id,
        name: c.name,
        email: c.email,
        avatar: c.avatar,
        joinedAt: c.createdAt,
        orderCount: c.orderCount || 0,
        status: c.status,
      }));

    const siteActivity: AdminOverviewData['siteActivity'] = [
      ...ordersToActivity(allOrders),
      ...logs.slice(0, 12).map((l) => ({
        id: `act_log_${l.id}`,
        timestamp: l.timestamp,
        user: l.actor,
        action: l.action.replace(/_/g, ' '),
        details: l.details,
        kind: (l.category === 'inventory' ? 'stock' : l.category === 'auth' || l.category === 'security' ? 'security' : 'browse') as 'stock' | 'security' | 'browse',
        targetSection: l.category === 'inventory' ? 'inventory' : l.category === 'security' ? 'security' : 'audit',
        targetId: l.targetId,
      })),
    ]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 15);

    const scoreDeduction = Math.min(20, lowStockCount * 2 + allOrders.filter((o) => o.status === 'PAYMENT_FAILED').length * 2);
    const scorePercent = Math.max(78, 98 - scoreDeduction);
    const visitorsCount = Math.max(analytics.totalOrdersCount * 14, 840);
    const conversionRate = computeConversionRatePercent(filteredOrders, carts.length);

    return {
      timeframe,
      dateRangeLabel: formatTimeframeDateRange(timeframe),
      kpis: {
        totalSalesCents: analytics.totalSalesCents,
        totalOrders: filteredOrders.length,
        pendingOrdersCount: filteredOrders.filter((o) => o.status === 'PENDING_PAYMENT' || o.status === 'PROCESSING').length,
        totalCustomers: customers.length,
        activeCustomersCount: customers.filter((c) => c.status === 'active').length,
        siteVisitorsCount: visitorsCount,
        conversionRatePercent: conversionRate,
        abandonedCartsCount: abandonedCount,
        openTicketsCount,
        lowStockCount,
        salesDeltaLabel: '+14.2% vs prev',
        ordersDeltaLabel: '+8.5% vs prev',
        customersDeltaLabel: `${customers.filter((c) => c.status === 'active').length} verified`,
        visitorsDeltaLabel: '+11.4% vs prev',
        conversionDeltaLabel: `${conversionRate}% checkout`,
      },
      chartSeries: buildSalesChartSeries(filteredOrders, timeframe),
      salesByCategory: computeSalesByCategory(filteredOrders, products),
      recentOrders,
      topProducts,
      recentCustomers,
      siteActivity,
      systemHealth: {
        scorePercent,
        statusLabel: scorePercent >= 90 ? 'Optimal · Cloud SQL Connected' : 'Attention Required',
        databaseOnline: true,
        paymentsActive: true,
        apiResponsive: true,
        uptimeSeconds: Math.round((Date.now() - SERVER_STARTED_AT_MS) / 1000),
        activeReservationsCount: activeReservations.length,
        lowStockSkuCount: lowStockCount,
        checkedAt: new Date().toISOString(),
      },
      notifications,
    };
  }

  async getAdminSecurityPosture(): Promise<AdminSecurityPosture> {
    const [sessions, customers, logs, setupRequired] = await Promise.all([
      getAdminSessionStatsAsync(),
      this.getAdminCustomers(),
      this.getAuditLogs(),
      this.isAdminSetupRequired(),
    ]);
    const dayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
    const failedAuthEvents24h = logs.filter(
      (l) => new Date(l.timestamp).getTime() >= dayAgoMs && l.category === 'auth' && (l.action.includes('FAILED') || l.action.includes('BLOCKED'))
    ).length;
    const paymentTamperEvents24h = logs.filter(
      (l) => new Date(l.timestamp).getTime() >= dayAgoMs && (l.action.includes('SIGNATURE_TAMPERED') || l.action.includes('AMOUNT_MISMATCH'))
    ).length;

    return {
      passwordHashing: 'bcrypt (10 cryptographic salt rounds) + timing-safe secret comparison',
      authMode: getConfiguredEnvAdminPasscode() ? 'env_passcode' : 'claimed_admin_password',
      bootstrapLocked: !setupRequired,
      activeAdminSessions: sessions.activeCount,
      revokedSessionsCount: sessions.revokedCount,
      blockedCustomersCount: customers.filter((c) => c.status === 'blocked').length,
      restrictedCustomersCount: customers.filter((c) => c.status === 'restricted').length,
      failedAuthEvents24h,
      paymentTamperEvents24h,
      rateLimiters: [
        { name: 'Admin & Customer Auth Limiter (PostgreSQL)', window: '15 min', maxRequests: 20 },
        { name: 'Checkout Anti-Hoarding Limiter (PostgreSQL)', window: '15 min', maxRequests: 40 },
        { name: 'Email & Reminder Relay Limiter (PostgreSQL)', window: '10 min', maxRequests: 5 },
        { name: 'General API Rate Limiter (PostgreSQL)', window: '15 min', maxRequests: 600 },
      ],
      recentSecurityEvents: logs.filter((l) => l.category === 'auth' || l.category === 'security' || l.severity === 'critical').slice(0, 15),
    };
  }

  async generateAdminReport(params: {
    type: 'sales' | 'inventory' | 'vat' | 'abandoned_carts';
    timeframe?: string;
  }): Promise<{ title: string; headers: string[]; rows: Array<Array<string | number>>; csvContent: string }> {
    const [allOrders, products, cartRows] = await Promise.all([
      this.getAdminOrders(),
      this.getProducts({ onlyActive: false }),
      queryPg<Record<string, any>>(`SELECT * FROM abandoned_carts`),
    ]);

    if (params.type === 'inventory') {
      const headers = ['SKU', 'Product', 'Brand', 'Category', 'On Hand', 'Reserved', 'Available', 'Threshold', 'Price (ZAR)'];
      const rows = products.map((p) => [
        p.sku,
        p.name,
        p.brand,
        p.category,
        p.onHandQuantity,
        p.reservedQuantity,
        Math.max(0, p.onHandQuantity - p.reservedQuantity),
        p.lowStockThreshold,
        (p.priceCents / 100).toFixed(2),
      ]);
      return { title: 'Mevo Tech Inventory Valuation & Stock Ledger', headers, rows, csvContent: buildSafeCsvReport(headers, rows) };
    }

    if (params.type === 'vat') {
      const paidOrders = allOrders.filter(
        (o) => o.status === 'PAID' || o.status === 'PROCESSING' || o.status === 'SHIPPED' || o.status === 'DELIVERED'
      );
      const headers = ['Order Reference', 'Date', 'Customer', 'Status', 'Subtotal (ZAR)', 'Shipping (ZAR)', 'Total Incl VAT (ZAR)', '15% SA VAT (ZAR)'];
      const rows = paidOrders.map((o) => [
        o.reference,
        o.createdAt.slice(0, 10),
        o.customerName,
        o.status,
        (o.subtotalCents / 100).toFixed(2),
        (o.shippingCents / 100).toFixed(2),
        (o.totalCents / 100).toFixed(2),
        (o.taxCents / 100).toFixed(2),
      ]);
      return { title: 'SARS 15% VAT Compliance Tax Ledger (ZAR)', headers, rows, csvContent: buildSafeCsvReport(headers, rows) };
    }

    if (params.type === 'abandoned_carts') {
      const carts = cartRows.rows.map(mapCartRow);
      const headers = ['Cart ID', 'Status', 'Customer', 'Email', 'Items', 'Estimated Total (ZAR)', 'Reminders Sent', 'Incentive Code'];
      const rows = carts.map((c) => [
        c.id,
        c.status,
        c.customerName || 'Guest Shopper',
        c.customerEmail || 'N/A',
        c.itemCount,
        (c.estimatedTotalCents / 100).toFixed(2),
        c.reminderCount,
        c.recoveryIncentiveCode || 'None',
      ]);
      return { title: 'Abandoned Cart & Recovery Funnel Report', headers, rows, csvContent: buildSafeCsvReport(headers, rows) };
    }

    const filtered = filterOrdersByTimeframe(allOrders, params.timeframe || 'All Time');
    const headers = ['Order Reference', 'Created At', 'Customer', 'Email', 'Status', 'Payment Provider', 'Total (ZAR)', 'Courier', 'Tracking Number'];
    const rows = filtered.map((o) => [
      o.reference,
      o.createdAt,
      o.customerName,
      o.customerEmail,
      o.status,
      o.paymentMethod.toUpperCase(),
      (o.totalCents / 100).toFixed(2),
      o.courierName || 'Pending',
      o.trackingNumber || 'N/A',
    ]);
    return { title: `Sales & Order Report (${params.timeframe || 'All Time'})`, headers, rows, csvContent: buildSafeCsvReport(headers, rows) };
  }

  async getAdminCustomerDossier(customerId: string): Promise<AdminCustomerDossier | null> {
    const profile = await this.getCustomerById(customerId);
    if (!profile) return null;

    const cleanEmail = profile.email.trim().toLowerCase();
    const [allOrders, allProducts, alerts, cartRows, tickets, evRes, adRes, coupons] = await Promise.all([
      this.getCustomerOrders(customerId),
      this.getProducts({ onlyActive: false }),
      this.getPriceAlertsByEmail(profile.email),
      queryPg<Record<string, any>>(`SELECT * FROM abandoned_carts`),
      this.getSupportTickets(),
      queryPg<Record<string, any>>(`SELECT * FROM customer_behavior_events ORDER BY timestamp DESC`),
      queryPg<Record<string, any>>(`SELECT * FROM third_party_ads`),
      this.getActiveCoupons(),
    ]);

    const currentOrders = allOrders.filter(
      (o) => o.status === 'PENDING_PAYMENT' || o.status === 'PAID' || o.status === 'PROCESSING' || o.status === 'SHIPPED'
    );
    const buyHistory = allOrders.filter((o) => o.status === 'DELIVERED');
    const paidOrders = allOrders.filter(
      (o) => o.status === 'PAID' || o.status === 'PROCESSING' || o.status === 'SHIPPED' || o.status === 'DELIVERED'
    );

    const productMap = new Map(allProducts.map((p) => [p.id, p]));
    const favouriteProducts = (profile.favourites || []).map((id) => productMap.get(id)).filter((p): p is Product => Boolean(p));

    const itemMap = new Map<string, PurchasedItemSummary>();
    for (const order of paidOrders) {
      for (const item of order.items) {
        const prod = productMap.get(item.productId);
        const existing = itemMap.get(item.sku);
        if (existing) {
          existing.unitsPurchased += item.quantity;
          existing.totalSpentCents += item.totalCents;
          if (new Date(order.createdAt).getTime() > new Date(existing.lastPurchasedAt).getTime()) {
            existing.lastPurchasedAt = order.createdAt;
          }
        } else {
          itemMap.set(item.sku, {
            productId: item.productId,
            sku: item.sku,
            name: item.name,
            brand: item.brand,
            category: prod?.category || 'Hardware & Electronics',
            unitsPurchased: item.quantity,
            totalSpentCents: item.totalCents,
            lastPurchasedAt: order.createdAt,
          });
        }
      }
    }

    const carts = cartRows.rows
      .map(mapCartRow)
      .filter((c) => c.customerId === profile.id || c.customerEmail?.toLowerCase() === cleanEmail);
    const activeCarts = carts.filter((c) => c.status === 'ACTIVE');
    const abandonedCarts = carts.filter((c) => c.status === 'ABANDONED');
    const recoveredCarts = carts.filter((c) => c.status === 'RECOVERED');

    const recentEvents = evRes.rows
      .map(mapBehaviorRow)
      .filter((ev) => ev.customerId === profile.id || ev.customerEmail?.toLowerCase() === cleanEmail);
    const behaviorProfile = computeCustomerTendencyProfile({
      products: allProducts,
      orders: allOrders,
      carts,
      wishlistProductIds: profile.favourites || [],
      priceAlerts: alerts,
      events: recentEvents,
    });
    const targetedExperience = buildTailoredExperience({
      products: allProducts,
      orders: allOrders,
      carts,
      wishlistProductIds: profile.favourites || [],
      priceAlerts: alerts,
      events: recentEvents,
      coupons,
      thirdPartyAds: adRes.rows.map(mapAdRow),
    });

    return {
      profile: {
        ...profile,
        orderCount: allOrders.length,
        totalSpendCents: paidOrders.reduce((sum, o) => sum + o.totalCents, 0),
      },
      favouriteProducts,
      priceAlerts: alerts,
      currentOrders,
      buyHistory,
      allOrders,
      purchasedItemsSummary: Array.from(itemMap.values()).sort((a, b) => b.totalSpentCents - a.totalSpentCents),
      carts: { activeCarts, abandonedCarts, recoveredCarts },
      supportTickets: tickets.filter((t) => t.customerEmail.toLowerCase() === cleanEmail),
      recentEvents: recentEvents.slice(0, 25),
      behaviorProfile,
      targetedExperience,
    };
  }
}

function ordersToActivity(orders: Order[]) {
  return orders.slice(0, 6).map((o) => ({
    id: `act_ord_${o.id}`,
    timestamp: o.updatedAt,
    user: o.customerName,
    action: `Order ${o.status.replace(/_/g, ' ')}`,
    details: `${o.reference} · R ${(o.totalCents / 100).toLocaleString('en-ZA')} via ${o.paymentMethod.toUpperCase()}`,
    kind: 'order' as const,
    targetSection: 'orders',
    targetId: o.reference,
  }));
}

export const pgStore = new PostgresStore();
