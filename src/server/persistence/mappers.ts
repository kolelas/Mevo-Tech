import {
  AbandonedCart,
  AbandonedCartItem,
  AbandonedCartReminderLog,
  AbandonedCartStatus,
  ActivityCategory,
  ActivitySeverity,
  AuditLogEntry,
  CouponDiscount,
  CustomerAccount,
  CustomerAccountStatus,
  CustomerAuthProvider,
  CustomerBehaviorEvent,
  CustomerBehaviorEventType,
  Order,
  OrderItemSnapshot,
  OrderStatus,
  OrderStatusHistory,
  PaymentAttempt,
  PaymentAttemptStatus,
  PaymentProvider,
  PriceAlert,
  PriceAlertTargetType,
  Product,
  ProductPlacementSlot,
  ProductReview,
  ProductSpecification,
  ProductVariant,
  PromotionalBanner,
  ShippingAddress,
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
  ThirdPartyAdOffer,
  ThirdPartyAdOfferType,
} from '../../types';

export function toIso(val: unknown, fallback?: string): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return fallback ?? new Date().toISOString();
}

export function toOptionalIso(val: unknown): string | undefined {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return undefined;
}

export function mapProductRow(row: Record<string, any>): Product {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    sku: String(row.sku),
    brand: String(row.brand),
    category: String(row.category),
    subCategory: row.sub_category ?? undefined,
    tagline: row.tagline ?? '',
    description: row.description ?? '',
    priceCents: Number(row.price_cents),
    promotionalPriceCents: row.promotional_price_cents !== null && row.promotional_price_cents !== undefined
      ? Number(row.promotional_price_cents)
      : undefined,
    costPriceCents: Number(row.cost_price_cents ?? Math.round(Number(row.price_cents) * 0.72)),
    primaryImage: row.primary_image ?? '',
    images: Array.isArray(row.images) ? row.images : [],
    specifications: Array.isArray(row.specifications) ? (row.specifications as ProductSpecification[]) : [],
    variants: Array.isArray(row.variants) ? (row.variants as ProductVariant[]) : [],
    onHandQuantity: Number(row.on_hand_quantity ?? 0),
    reservedQuantity: Number(row.reserved_quantity ?? 0),
    lowStockThreshold: Number(row.low_stock_threshold ?? 2),
    isActive: Boolean(row.is_active),
    isFeatured: Boolean(row.is_featured),
    isNewArrival: Boolean(row.is_new_arrival),
    placementSlot: (row.placement_slot as ProductPlacementSlot) || 'standard',
    placementPriority: row.placement_priority !== null && row.placement_priority !== undefined
      ? Number(row.placement_priority)
      : undefined,
    isPinnedToTop: Boolean(row.is_pinned_to_top),
    warrantyPeriodMonths: Number(row.warranty_period_months ?? 12),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapOrderRow(row: Record<string, any>): Order {
  return {
    id: String(row.id),
    reference: String(row.reference),
    customerId: row.user_id ?? undefined,
    customerEmail: String(row.customer_email),
    customerName: String(row.customer_name),
    customerPhone: String(row.customer_phone ?? ''),
    status: String(row.status) as OrderStatus,
    items: Array.isArray(row.items) ? (row.items as OrderItemSnapshot[]) : [],
    subtotalCents: Number(row.subtotal_cents),
    discountCents: Number(row.discount_cents ?? 0),
    shippingCents: Number(row.shipping_cents ?? 0),
    taxCents: Number(row.tax_cents ?? 0),
    totalCents: Number(row.total_cents),
    currency: (row.currency as 'ZAR') || 'ZAR',
    shippingAddress: (row.shipping_address || {}) as ShippingAddress,
    shippingMethod: (row.shipping_method || {}) as ShippingMethod,
    paymentMethod: (row.payment_method || 'payfast') as PaymentProvider,
    courierName: row.courier_name ?? undefined,
    trackingNumber: row.tracking_number ?? undefined,
    trackingUrl: row.tracking_url ?? undefined,
    dispatchedAt: toOptionalIso(row.dispatched_at),
    deliveredAt: toOptionalIso(row.delivered_at),
    paymentAttempts: Array.isArray(row.payment_attempts) ? (row.payment_attempts as PaymentAttempt[]) : [],
    statusHistory: Array.isArray(row.status_history) ? (row.status_history as OrderStatusHistory[]) : [],
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapPaymentAttemptRow(row: Record<string, any>): PaymentAttempt {
  return {
    id: String(row.id),
    orderReference: String(row.order_reference),
    provider: String(row.provider) as PaymentProvider,
    amountCents: Number(row.amount_cents),
    currency: 'ZAR',
    status: String(row.status) as PaymentAttemptStatus,
    providerTransactionId: row.provider_transaction_id ?? undefined,
    providerReference: row.provider_reference ?? undefined,
    rawPayload: (row.raw_payload as Record<string, unknown>) ?? undefined,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapReservationRow(row: Record<string, any>): StockReservation {
  return {
    id: String(row.id),
    productId: String(row.product_id),
    variantId: row.variant_id ?? undefined,
    sku: String(row.sku ?? ''),
    quantity: Number(row.quantity),
    reservedUntil: toIso(row.expires_at),
    orderReference: row.order_reference ?? undefined,
    sessionId: String(row.session_id),
    status: (row.status as StockReservation['status']) || 'ACTIVE',
    createdAt: toIso(row.created_at),
  };
}

export function mapStockMovementRow(row: Record<string, any>): StockMovement {
  return {
    id: String(row.id),
    productId: String(row.product_id),
    variantId: row.variant_id ?? undefined,
    sku: String(row.sku),
    type: String(row.type) as StockMovement['type'],
    quantityChange: Number(row.quantity_change),
    previousOnHand: Number(row.previous_on_hand),
    newOnHand: Number(row.new_on_hand),
    reason: String(row.reason),
    orderReference: row.order_reference ?? undefined,
    performedBy: String(row.performed_by),
    timestamp: toIso(row.timestamp),
  };
}

export function mapUserRow(row: Record<string, any>): CustomerAccount {
  return {
    id: String(row.uid),
    email: String(row.email),
    name: String(row.name ?? ''),
    phone: String(row.phone ?? '+27 82 000 0000'),
    role: 'customer',
    avatar: row.avatar ?? undefined,
    authProvider: (row.auth_provider as CustomerAuthProvider) || 'local',
    status: (row.status as CustomerAccountStatus) || 'active',
    restrictionReason: row.restriction_reason ?? undefined,
    statusUpdatedAt: toOptionalIso(row.status_updated_at),
    lastLoginAt: toOptionalIso(row.last_login_at),
    defaultAddress: (row.default_address as ShippingAddress) ?? undefined,
    favourites: Array.isArray(row.favourites) ? (row.favourites as string[]) : [],
    emailVerified: Boolean(row.email_verified),
    createdAt: toIso(row.created_at),
  };
}

export function mapStaffRow(row: Record<string, any>): StaffMember {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: String(row.role) as StaffRole,
    status: (row.status as StaffMember['status']) || 'active',
    department: String(row.department),
    hasPassword: Boolean(row.has_password),
    lastLoginAt: toOptionalIso(row.last_login_at),
    createdAt: toIso(row.created_at),
  };
}

export function mapCouponRow(row: Record<string, any>): CouponDiscount {
  return {
    code: String(row.code),
    type: String(row.type) as CouponDiscount['type'],
    value: Number(row.value),
    minOrderCents: Number(row.min_order_cents ?? 0),
    description: String(row.description ?? ''),
    isActive: Boolean(row.is_active),
    usageCount: Number(row.usage_count ?? 0),
    expiresAt: toOptionalIso(row.expires_at),
    maxUses: row.max_uses !== null && row.max_uses !== undefined ? Number(row.max_uses) : undefined,
    createdAt: toOptionalIso(row.created_at),
  };
}

export function mapBannerRow(row: Record<string, any>): PromotionalBanner {
  return {
    id: String(row.id),
    kicker: String(row.kicker ?? ''),
    title: String(row.title),
    subtitle: String(row.subtitle ?? ''),
    ctaText: String(row.cta_text ?? 'Shop Now'),
    targetCategory: row.target_category ?? undefined,
    discountCode: row.discount_code ?? undefined,
    discountPercent: row.discount_percent !== null && row.discount_percent !== undefined
      ? Number(row.discount_percent)
      : undefined,
    endsAt: toIso(row.ends_at),
    isActive: Boolean(row.is_active),
    theme: (row.theme as PromotionalBanner['theme']) || 'electric-blue',
  };
}

export function mapReviewRow(row: Record<string, any>): ProductReview {
  return {
    id: String(row.id),
    productId: String(row.product_id),
    userId: row.user_id ?? undefined,
    authorName: String(row.author_name),
    rating: Number(row.rating),
    title: String(row.title),
    comment: String(row.comment),
    isVerifiedPurchase: Boolean(row.is_verified_purchase),
    createdAt: toIso(row.created_at),
  };
}

export function mapPriceAlertRow(row: Record<string, any>): PriceAlert {
  return {
    id: String(row.id),
    productId: String(row.product_id),
    productName: String(row.product_name),
    productSlug: String(row.product_slug),
    productImage: String(row.product_image),
    email: String(row.email),
    customerId: row.customer_id ?? undefined,
    initialPriceCents: Number(row.initial_price_cents),
    targetPriceCents: Number(row.target_price_cents),
    targetType: String(row.target_type) as PriceAlertTargetType,
    status: String(row.status) as PriceAlert['status'],
    createdAt: toIso(row.created_at),
    triggeredAt: toOptionalIso(row.triggered_at),
    lastNotifiedPriceCents: row.last_notified_price_cents !== null && row.last_notified_price_cents !== undefined
      ? Number(row.last_notified_price_cents)
      : undefined,
  };
}

export function mapCartRow(row: Record<string, any>): AbandonedCart {
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    customerId: row.customer_id ?? undefined,
    customerEmail: row.customer_email ?? undefined,
    customerName: row.customer_name ?? undefined,
    customerPhone: row.customer_phone ?? undefined,
    items: Array.isArray(row.items) ? (row.items as AbandonedCartItem[]) : [],
    itemCount: Number(row.item_count ?? 0),
    subtotalCents: Number(row.subtotal_cents ?? 0),
    discountCode: row.discount_code ?? undefined,
    discountCents: Number(row.discount_cents ?? 0),
    estimatedTotalCents: Number(row.estimated_total_cents ?? 0),
    currency: 'ZAR',
    status: String(row.status) as AbandonedCartStatus,
    recoveryToken: String(row.recovery_token),
    recoveryIncentiveCode: row.recovery_incentive_code ?? undefined,
    reminderCount: Number(row.reminder_count ?? 0),
    reminderHistory: Array.isArray(row.reminder_history)
      ? (row.reminder_history as AbandonedCartReminderLog[])
      : [],
    lastActivityAt: toIso(row.last_activity_at),
    abandonedAt: toOptionalIso(row.abandoned_at),
    lastReminderSentAt: toOptionalIso(row.last_reminder_sent_at),
    recoveredAt: toOptionalIso(row.recovered_at),
    recoveredOrderReference: row.recovered_order_reference ?? undefined,
    expiresAt: toIso(row.expires_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapTicketRow(row: Record<string, any>): SupportTicket {
  return {
    id: String(row.id),
    reference: String(row.reference),
    customerName: String(row.customer_name),
    customerEmail: String(row.customer_email),
    orderReference: row.order_reference ?? undefined,
    subject: String(row.subject),
    category: String(row.category) as SupportTicket['category'],
    priority: String(row.priority) as SupportTicketPriority,
    status: String(row.status) as SupportTicketStatus,
    assignedToId: row.assigned_to_id ?? undefined,
    assignedToName: row.assigned_to_name ?? undefined,
    replies: Array.isArray(row.replies) ? (row.replies as SupportTicketReply[]) : [],
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapAuditLogRow(row: Record<string, any>): AuditLogEntry {
  return {
    id: String(row.id),
    actor: String(row.actor),
    role: String(row.role),
    action: String(row.action),
    targetType: String(row.target_type),
    targetId: String(row.target_id),
    details: String(row.details),
    severity: (row.severity as ActivitySeverity) || 'info',
    category: (row.category as ActivityCategory) || 'system',
    ipAddress: row.ip_address ?? undefined,
    metadata: (row.metadata as Record<string, unknown>) ?? undefined,
    timestamp: toIso(row.timestamp),
  };
}

export function mapAdRow(row: Record<string, any>): ThirdPartyAdOffer {
  return {
    id: String(row.id),
    offerType: String(row.offer_type) as ThirdPartyAdOfferType,
    network: String(row.network),
    brandName: String(row.brand_name),
    tagline: String(row.tagline),
    headline: String(row.headline),
    description: String(row.description),
    ctaText: String(row.cta_text),
    targetUrl: String(row.target_url),
    badgeText: String(row.badge_text),
    accentGradient: String(row.accent_gradient),
    accentBorder: String(row.accent_border),
    categoryTag: String(row.category_tag),
    targetCategories: Array.isArray(row.target_categories) ? (row.target_categories as string[]) : [],
    targetSignals: Array.isArray(row.target_signals) ? (row.target_signals as string[]) : [],
    priority: Number(row.priority ?? 50),
    commissionNote: row.commission_note ?? undefined,
    isActive: Boolean(row.is_active),
    createdAt: toOptionalIso(row.created_at),
    updatedAt: toOptionalIso(row.updated_at),
  };
}

export function mapBehaviorRow(row: Record<string, any>): CustomerBehaviorEvent {
  return {
    id: String(row.id),
    customerId: row.customer_id ?? undefined,
    customerEmail: row.customer_email ?? undefined,
    sessionId: row.session_id ?? undefined,
    type: String(row.type) as CustomerBehaviorEventType,
    productId: row.product_id ?? undefined,
    productName: row.product_name ?? undefined,
    category: row.category ?? undefined,
    brand: row.brand ?? undefined,
    searchQuery: row.search_query ?? undefined,
    couponCode: row.coupon_code ?? undefined,
    adOfferId: row.ad_offer_id ?? undefined,
    timestamp: toIso(row.timestamp),
  };
}

export function mapSettingsRow(row: Record<string, any>): StoreSettings {
  return {
    storeName: String(row.store_name),
    supportEmail: String(row.support_email),
    supportPhone: String(row.support_phone),
    address: String(row.address),
    taxRatePercent: Number(row.tax_rate_percent ?? 15),
    freeShippingThresholdCents: Number(row.free_shipping_threshold_cents ?? 150000),
    payFastEnabled: Boolean(row.pay_fast_enabled),
    payFlexEnabled: Boolean(row.pay_flex_enabled),
    ozowEnabled: Boolean(row.ozow_enabled),
    paystackEnabled: Boolean(row.paystack_enabled),
    cryptoEnabled: Boolean(row.crypto_enabled),
    maintenanceMode: Boolean(row.maintenance_mode),
  };
}

export function mapShippingMethodRow(row: Record<string, any>): ShippingMethod {
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description),
    priceCents: Number(row.price_cents),
    estimatedDelivery: String(row.estimated_delivery),
  };
}
