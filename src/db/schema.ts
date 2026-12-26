import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  AbandonedCartItem,
  AbandonedCartReminderLog,
  OrderItemSnapshot,
  OrderStatusHistory,
  PaymentAttempt,
  ProductSpecification,
  ProductVariant,
  ShippingAddress,
  ShippingMethod,
  SupportTicketReply,
} from '../types/index.ts';

// 1. Products (pre-existing table in Cloud SQL + placement columns)
export const products = pgTable(
  'products',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    sku: text('sku').notNull().unique(),
    brand: text('brand').notNull(),
    category: text('category').notNull(),
    subCategory: text('sub_category'),
    tagline: text('tagline'),
    description: text('description'),
    priceCents: integer('price_cents').notNull(),
    promotionalPriceCents: integer('promotional_price_cents'),
    costPriceCents: integer('cost_price_cents'),
    primaryImage: text('primary_image'),
    images: jsonb('images').$type<string[]>().default([]),
    specifications: jsonb('specifications').$type<ProductSpecification[]>().default([]),
    variants: jsonb('variants').$type<ProductVariant[]>().default([]),
    onHandQuantity: integer('on_hand_quantity').notNull().default(0),
    reservedQuantity: integer('reserved_quantity').notNull().default(0),
    lowStockThreshold: integer('low_stock_threshold').notNull().default(2),
    isActive: boolean('is_active').notNull().default(true),
    isFeatured: boolean('is_featured').notNull().default(false),
    isNewArrival: boolean('is_new_arrival').notNull().default(false),
    placementSlot: text('placement_slot').default('standard'),
    placementPriority: integer('placement_priority'),
    isPinnedToTop: boolean('is_pinned_to_top').notNull().default(false),
    warrantyPeriodMonths: integer('warranty_period_months').default(12),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => ({
    categoryIdx: index('idx_products_category').on(table.category),
    activeIdx: index('idx_products_is_active').on(table.isActive),
  })
);

// 2. Users / Customers (pre-existing table in Cloud SQL + auth/verification fields)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    name: text('name'),
    role: text('role').notNull().default('customer'),
    phone: text('phone'),
    status: text('status').notNull().default('active'),
    restrictionReason: text('restriction_reason'),
    avatar: text('avatar'),
    defaultAddress: jsonb('default_address').$type<ShippingAddress | null>(),
    favourites: jsonb('favourites').$type<string[]>().default([]),
    authProvider: text('auth_provider').notNull().default('local'),
    passwordHash: text('password_hash'),
    emailVerified: boolean('email_verified').notNull().default(false),
    verificationCode: text('verification_code'),
    verificationExpires: timestamp('verification_expires'),
    verificationAttempts: integer('verification_attempts').notNull().default(0),
    statusUpdatedAt: timestamp('status_updated_at'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => ({
    emailUniqueIdx: uniqueIndex('idx_users_email_unique').on(table.email),
    statusIdx: index('idx_users_status').on(table.status),
  })
);

// 3. Orders (pre-existing table in Cloud SQL)
export const orders = pgTable(
  'orders',
  {
    id: text('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    customerId: text('user_id'),
    customerEmail: text('customer_email').notNull(),
    customerName: text('customer_name').notNull(),
    customerPhone: text('customer_phone'),
    status: text('status').notNull().default('PENDING_PAYMENT'),
    items: jsonb('items').$type<OrderItemSnapshot[]>().notNull(),
    subtotalCents: integer('subtotal_cents').notNull(),
    discountCents: integer('discount_cents').notNull().default(0),
    shippingCents: integer('shipping_cents').notNull().default(0),
    taxCents: integer('tax_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull(),
    currency: text('currency').notNull().default('ZAR'),
    shippingAddress: jsonb('shipping_address').$type<ShippingAddress>().notNull(),
    shippingMethod: jsonb('shipping_method').$type<ShippingMethod>().notNull(),
    paymentMethod: text('payment_method'),
    courierName: text('courier_name'),
    trackingNumber: text('tracking_number'),
    trackingUrl: text('tracking_url'),
    dispatchedAt: timestamp('dispatched_at'),
    deliveredAt: timestamp('delivered_at'),
    paymentAttempts: jsonb('payment_attempts').$type<PaymentAttempt[]>().default([]),
    statusHistory: jsonb('status_history').$type<OrderStatusHistory[]>().default([]),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => ({
    userIdx: index('idx_orders_user_id').on(table.customerId),
    emailIdx: index('idx_orders_customer_email').on(table.customerEmail),
    statusIdx: index('idx_orders_status').on(table.status),
    createdIdx: index('idx_orders_created_at').on(table.createdAt),
  })
);

// 4. Payment Attempts (normalized audit & gateway ledger referencing orders)
export const paymentAttempts = pgTable(
  'payment_attempts',
  {
    id: text('id').primaryKey(),
    orderReference: text('order_reference')
      .notNull()
      .references(() => orders.reference, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('ZAR'),
    status: text('status').notNull(),
    providerTransactionId: text('provider_transaction_id'),
    providerReference: text('provider_reference'),
    rawPayload: jsonb('raw_payload').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => ({
    orderRefIdx: index('idx_payment_attempts_order_ref').on(table.orderReference),
    txnIdx: index('idx_payment_attempts_txn_id').on(table.providerTransactionId),
  })
);

// 5. Stock Reservations (pre-existing table in Cloud SQL + sku & status)
export const reservations = pgTable(
  'reservations',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id'),
    sku: text('sku').notNull().default(''),
    quantity: integer('quantity').notNull(),
    sessionId: text('session_id').notNull(),
    orderReference: text('order_reference'),
    status: text('status').notNull().default('ACTIVE'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => ({
    orderRefIdx: index('idx_reservations_order_ref').on(table.orderReference),
    sessionIdx: index('idx_reservations_session_id').on(table.sessionId),
    activeExpiryIdx: index('idx_reservations_status_expires').on(table.status, table.expiresAt),
  })
);

// 6. Stock Movements (durable inventory audit ledger)
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id'),
    sku: text('sku').notNull(),
    type: text('type').notNull(),
    quantityChange: integer('quantity_change').notNull(),
    previousOnHand: integer('previous_on_hand').notNull(),
    newOnHand: integer('new_on_hand').notNull(),
    reason: text('reason').notNull(),
    orderReference: text('order_reference'),
    performedBy: text('performed_by').notNull(),
    timestamp: timestamp('timestamp').notNull().defaultNow(),
  },
  (table) => ({
    productIdx: index('idx_stock_movements_product_id').on(table.productId),
    orderRefIdx: index('idx_stock_movements_order_ref').on(table.orderReference),
    tsIdx: index('idx_stock_movements_timestamp').on(table.timestamp),
  })
);

// 7. Reviews (pre-existing table in Cloud SQL)
export const reviews = pgTable(
  'reviews',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    userId: text('user_id'),
    authorName: text('author_name').notNull(),
    rating: integer('rating').notNull(),
    title: text('title').notNull(),
    comment: text('comment').notNull(),
    isVerifiedPurchase: boolean('is_verified_purchase').default(false),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => ({
    productIdx: index('idx_reviews_product_id').on(table.productId),
  })
);

// 8. Coupons (pre-existing table in Cloud SQL + expires_at / max_uses)
export const coupons = pgTable('coupons', {
  code: text('code').primaryKey(),
  type: text('type').notNull(),
  value: integer('value').notNull(),
  minOrderCents: integer('min_order_cents').default(0),
  description: text('description'),
  isActive: boolean('is_active').notNull().default(true),
  usageCount: integer('usage_count').notNull().default(0),
  expiresAt: timestamp('expires_at'),
  maxUses: integer('max_uses'),
  createdAt: timestamp('created_at').defaultNow(),
});

// 9. Promotions / Banners (pre-existing table in Cloud SQL)
export const promotions = pgTable('promotions', {
  id: text('id').primaryKey(),
  kicker: text('kicker'),
  title: text('title').notNull(),
  subtitle: text('subtitle'),
  ctaText: text('cta_text'),
  targetCategory: text('target_category'),
  discountCode: text('discount_code'),
  discountPercent: integer('discount_percent'),
  endsAt: timestamp('ends_at'),
  isActive: boolean('is_active').notNull().default(true),
  theme: text('theme'),
  createdAt: timestamp('created_at').defaultNow(),
});

// 10. Price Alerts
export const priceAlerts = pgTable(
  'price_alerts',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    productName: text('product_name').notNull(),
    productSlug: text('product_slug').notNull(),
    productImage: text('product_image').notNull(),
    email: text('email').notNull(),
    customerId: text('customer_id'),
    initialPriceCents: integer('initial_price_cents').notNull(),
    targetPriceCents: integer('target_price_cents').notNull(),
    targetType: text('target_type').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    triggeredAt: timestamp('triggered_at'),
    lastNotifiedPriceCents: integer('last_notified_price_cents'),
  },
  (table) => ({
    productIdx: index('idx_price_alerts_product_id').on(table.productId),
    emailIdx: index('idx_price_alerts_email').on(table.email),
    statusIdx: index('idx_price_alerts_status').on(table.status),
  })
);

// 11. Abandoned Carts
export const abandonedCarts = pgTable(
  'abandoned_carts',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id').notNull(),
    customerId: text('customer_id'),
    customerEmail: text('customer_email'),
    customerName: text('customer_name'),
    customerPhone: text('customer_phone'),
    items: jsonb('items').$type<AbandonedCartItem[]>().notNull(),
    itemCount: integer('item_count').notNull().default(0),
    subtotalCents: integer('subtotal_cents').notNull().default(0),
    discountCode: text('discount_code'),
    discountCents: integer('discount_cents').notNull().default(0),
    estimatedTotalCents: integer('estimated_total_cents').notNull().default(0),
    currency: text('currency').notNull().default('ZAR'),
    status: text('status').notNull().default('ACTIVE'),
    recoveryToken: text('recovery_token').notNull().unique(),
    recoveryIncentiveCode: text('recovery_incentive_code'),
    reminderCount: integer('reminder_count').notNull().default(0),
    reminderHistory: jsonb('reminder_history').$type<AbandonedCartReminderLog[]>().notNull().default([]),
    lastActivityAt: timestamp('last_activity_at').notNull().defaultNow(),
    abandonedAt: timestamp('abandoned_at'),
    lastReminderSentAt: timestamp('last_reminder_sent_at'),
    recoveredAt: timestamp('recovered_at'),
    recoveredOrderReference: text('recovered_order_reference'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => ({
    sessionIdx: index('idx_abandoned_carts_session_id').on(table.sessionId),
    customerIdx: index('idx_abandoned_carts_customer_id').on(table.customerId),
    statusIdx: index('idx_abandoned_carts_status').on(table.status),
  })
);

// 12. Staff Members
export const staffMembers = pgTable(
  'staff_members',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    role: text('role').notNull(),
    status: text('status').notNull().default('active'),
    department: text('department').notNull(),
    passwordHash: text('password_hash'),
    hasPassword: boolean('has_password').notNull().default(false),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => ({
    roleIdx: index('idx_staff_members_role').on(table.role),
    statusIdx: index('idx_staff_members_status').on(table.status),
  })
);

// 13. Admin Bootstrap Config (one-time Owner credential claim)
export const adminBootstrapConfig = pgTable('admin_bootstrap_config', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  claimedAt: timestamp('claimed_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// 14. Admin Sessions (cross-instance durable JWT JTI & revocation registry)
export const adminSessions = pgTable(
  'admin_sessions',
  {
    jti: text('jti').primaryKey(),
    staffId: text('staff_id')
      .notNull()
      .references(() => staffMembers.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    issuedAt: timestamp('issued_at').notNull().defaultNow(),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    revokeReason: text('revoke_reason'),
  },
  (table) => ({
    staffIdx: index('idx_admin_sessions_staff_id').on(table.staffId),
    expiresIdx: index('idx_admin_sessions_expires_at').on(table.expiresAt),
  })
);

// 15. Webhook Idempotency Ledger (durable atomic claiming, lease recovery & replay dedupe)
export const webhookIdempotencyTable = pgTable(
  'webhook_idempotency',
  {
    id: serial('id').primaryKey(),
    provider: text('provider').notNull(),
    eventKey: text('event_key').notNull().unique(),
    state: text('state').notNull(), // 'CLAIMED' | 'PROCESSED'
    claimToken: text('claim_token').notNull(),
    orderReference: text('order_reference'),
    providerTransactionId: text('provider_transaction_id'),
    outcomeStatus: text('outcome_status'),
    claimedAt: timestamp('claimed_at').notNull().defaultNow(),
    leaseExpiresAt: timestamp('lease_expires_at').notNull(),
    processedAt: timestamp('processed_at'),
  },
  (table) => ({
    providerEventIdx: uniqueIndex('idx_webhook_idempotency_provider_event').on(
      table.provider,
      table.eventKey
    ),
    leaseIdx: index('idx_webhook_idempotency_lease').on(table.state, table.leaseExpiresAt),
  })
);

// 16. Shared PostgreSQL Rate Limit Entries
export const rateLimitEntries = pgTable(
  'rate_limit_entries',
  {
    key: text('key').primaryKey(),
    hits: integer('hits').notNull().default(0),
    resetAt: timestamp('reset_at').notNull(),
  },
  (table) => ({
    resetIdx: index('idx_rate_limit_entries_reset_at').on(table.resetAt),
  })
);

// 17. Support Tickets
export const supportTickets = pgTable(
  'support_tickets',
  {
    id: text('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    customerName: text('customer_name').notNull(),
    customerEmail: text('customer_email').notNull(),
    orderReference: text('order_reference'),
    subject: text('subject').notNull(),
    category: text('category').notNull(),
    priority: text('priority').notNull(),
    status: text('status').notNull().default('open'),
    assignedToId: text('assigned_to_id'),
    assignedToName: text('assigned_to_name'),
    replies: jsonb('replies').$type<SupportTicketReply[]>().notNull().default([]),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => ({
    statusIdx: index('idx_support_tickets_status').on(table.status),
    emailIdx: index('idx_support_tickets_customer_email').on(table.customerEmail),
  })
);

// 18. Audit Logs (pre-existing table in Cloud SQL + severity, category, ip_address, metadata)
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    actor: text('actor').notNull(),
    role: text('role').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    details: text('details').notNull(),
    severity: text('severity').default('info'),
    category: text('category').default('system'),
    ipAddress: text('ip_address'),
    metadata: jsonb('metadata').$type<Record<string, unknown> | null>(),
    timestamp: timestamp('timestamp').defaultNow(),
  },
  (table) => ({
    categoryIdx: index('idx_audit_logs_category').on(table.category),
    tsIdx: index('idx_audit_logs_timestamp').on(table.timestamp),
  })
);

// 19. Third-Party Software & Support Ads
export const thirdPartyAds = pgTable('third_party_ads', {
  id: text('id').primaryKey(),
  offerType: text('offer_type').notNull(),
  network: text('network').notNull(),
  brandName: text('brand_name').notNull(),
  tagline: text('tagline').notNull(),
  headline: text('headline').notNull(),
  description: text('description').notNull(),
  ctaText: text('cta_text').notNull(),
  targetUrl: text('target_url').notNull(),
  badgeText: text('badge_text').notNull(),
  accentGradient: text('accent_gradient').notNull(),
  accentBorder: text('accent_border').notNull(),
  categoryTag: text('category_tag').notNull(),
  targetCategories: jsonb('target_categories').$type<string[]>().notNull().default([]),
  targetSignals: jsonb('target_signals').$type<string[]>().default([]),
  priority: integer('priority').notNull().default(50),
  commissionNote: text('commission_note'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 20. Customer Behavior Events
export const customerBehaviorEvents = pgTable(
  'customer_behavior_events',
  {
    id: text('id').primaryKey(),
    customerId: text('customer_id'),
    customerEmail: text('customer_email'),
    sessionId: text('session_id'),
    type: text('type').notNull(),
    productId: text('product_id'),
    productName: text('product_name'),
    category: text('category'),
    brand: text('brand'),
    searchQuery: text('search_query'),
    couponCode: text('coupon_code'),
    adOfferId: text('ad_offer_id'),
    timestamp: timestamp('timestamp').notNull().defaultNow(),
  },
  (table) => ({
    customerIdx: index('idx_behavior_customer_id').on(table.customerId),
    sessionIdx: index('idx_behavior_session_id').on(table.sessionId),
    tsIdx: index('idx_behavior_timestamp').on(table.timestamp),
  })
);

// 21. Session Customer Links
export const sessionCustomerLinks = pgTable('session_customer_links', {
  sessionId: text('session_id').primaryKey(),
  customerId: text('customer_id').notNull(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// 22. Store Settings
export const storeSettings = pgTable('store_settings', {
  id: text('id').primaryKey(),
  storeName: text('store_name').notNull(),
  supportEmail: text('support_email').notNull(),
  supportPhone: text('support_phone').notNull(),
  address: text('address').notNull(),
  taxRatePercent: integer('tax_rate_percent').notNull().default(15),
  freeShippingThresholdCents: integer('free_shipping_threshold_cents').notNull().default(150000),
  payFastEnabled: boolean('pay_fast_enabled').notNull().default(true),
  payFlexEnabled: boolean('pay_flex_enabled').notNull().default(true),
  ozowEnabled: boolean('ozow_enabled').notNull().default(true),
  paystackEnabled: boolean('paystack_enabled').notNull().default(true),
  cryptoEnabled: boolean('crypto_enabled').notNull().default(true),
  maintenanceMode: boolean('maintenance_mode').notNull().default(false),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// 23. Shipping Methods
export const shippingMethods = pgTable('shipping_methods', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  priceCents: integer('price_cents').notNull(),
  estimatedDelivery: text('estimated_delivery').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});
