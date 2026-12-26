export type UserRole =
  | 'owner'
  | 'admin'
  | 'inventory_manager'
  | 'fulfilment_manager'
  | 'customer_support'
  | 'customer';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  phone?: string;
  createdAt: string;
}

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'PROCESSING'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_CANCELLED'
  | 'PAYMENT_EXPIRED'
  | 'REFUND_PENDING'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'FULFILMENT_ON_HOLD'
  | 'CANCELLED';

export type PaymentProvider = 'payfast' | 'payflex' | 'ozow' | 'paystack' | 'crypto';

export type PaymentAttemptStatus = 'INITIATED' | 'PENDING' | 'SUCCESSFUL' | 'FAILED' | 'CANCELLED';

export interface ProductVariant {
  id: string;
  sku: string;
  title: string;
  attributeName: string; // e.g. "Configuration" or "Storage"
  attributeValue: string; // e.g. "32GB RAM / 1TB NVMe"
  priceCents: number;
  promotionalPriceCents?: number;
  onHandQuantity: number;
  reservedQuantity: number;
}

export interface ProductSpecification {
  group: string;
  name: string;
  value: string;
}

export type ProductPlacementSlot =
  | 'hero_spotlight'
  | 'deals_of_the_day'
  | 'trending_now'
  | 'category_lead'
  | 'standard';

export interface Product {
  id: string;
  slug: string;
  name: string;
  sku: string;
  brand: string;
  category: string;
  subCategory?: string;
  tagline: string;
  description: string;
  priceCents: number; // Integer cents in ZAR
  promotionalPriceCents?: number;
  costPriceCents: number;
  primaryImage: string;
  images: string[];
  specifications: ProductSpecification[];
  variants: ProductVariant[];
  onHandQuantity: number;
  reservedQuantity: number;
  lowStockThreshold: number;
  isActive: boolean;
  isFeatured?: boolean;
  isNewArrival?: boolean;
  placementSlot?: ProductPlacementSlot;
  placementPriority?: number; // 1 = highest priority in the designated zone
  isPinnedToTop?: boolean;
  warrantyPeriodMonths: number;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  variantId?: string;
  sku: string;
  type: 'RECEIPT' | 'SALE' | 'ADJUSTMENT' | 'RESERVATION' | 'RELEASE' | 'RETURN' | 'DAMAGE';
  quantityChange: number; // positive or negative
  previousOnHand: number;
  newOnHand: number;
  reason: string;
  orderReference?: string;
  performedBy: string;
  timestamp: string;
}

export interface StockReservation {
  id: string;
  productId: string;
  variantId?: string;
  sku: string;
  quantity: number;
  reservedUntil: string; // ISO string
  orderReference?: string;
  sessionId: string;
  status: 'ACTIVE' | 'CONVERTED' | 'EXPIRED' | 'RELEASED';
  createdAt: string;
}

export interface CartItem {
  productId: string;
  variantId?: string;
  sku: string;
  name: string;
  brand: string;
  variantTitle?: string;
  image: string;
  priceCents: number;
  quantity: number;
  availableStock: number;
}

export interface ShippingAddress {
  fullName: string;
  phone: string;
  email: string;
  company?: string;
  streetAddress: string;
  suburb: string;
  city: string;
  province: string; // e.g. "Gauteng", "Western Cape", "KwaZulu-Natal"
  postalCode: string;
  deliveryNotes?: string;
}

export interface ShippingMethod {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  estimatedDelivery: string;
}

export interface OrderItemSnapshot {
  productId: string;
  variantId?: string;
  sku: string;
  name: string;
  brand: string;
  variantTitle?: string;
  unitPriceCents: number;
  quantity: number;
  totalCents: number;
  taxCents: number; // 15% VAT included
}

export interface PaymentAttempt {
  id: string;
  orderReference: string;
  provider: PaymentProvider;
  amountCents: number;
  currency: 'ZAR';
  status: PaymentAttemptStatus;
  providerTransactionId?: string;
  providerReference?: string;
  rawPayload?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface OrderStatusHistory {
  status: OrderStatus;
  note: string;
  updatedBy: string;
  timestamp: string;
}

export interface Order {
  id: string;
  reference: string; // e.g. "MEV-2026-94812"
  customerId?: string;
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  status: OrderStatus;
  items: OrderItemSnapshot[];
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number; // 15% South African VAT
  totalCents: number;
  currency: 'ZAR';
  shippingAddress: ShippingAddress;
  shippingMethod: ShippingMethod;
  paymentMethod: PaymentProvider;
  trackingNumber?: string;
  courierName?: string;
  trackingUrl?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  paymentAttempts: PaymentAttempt[];
  statusHistory: OrderStatusHistory[];
  createdAt: string;
  updatedAt: string;
}

export interface CouponDiscount {
  code: string;
  type: 'PERCENTAGE' | 'FIXED_CENTS';
  value: number; // percentage (e.g. 10 for 10%) or cents (e.g. 15000 for R150)
  minOrderCents: number;
  description: string;
  isActive: boolean;
  createdAt?: string;
  expiresAt?: string;
  usageCount?: number;
  maxUses?: number;
}

export type ActivitySeverity = 'info' | 'warning' | 'critical';
export type ActivityCategory = 'auth' | 'payment_failure' | 'account_management' | 'security' | 'inventory' | 'system';

export interface AuditLogEntry {
  id: string;
  actor: string;
  role: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  severity?: ActivitySeverity;
  category?: ActivityCategory;
  ipAddress?: string;
  metadata?: Record<string, any>;
  timestamp: string;
}

export interface StoreSettings {
  storeName: string;
  supportEmail: string;
  supportPhone: string;
  address: string;
  taxRatePercent: number; // 15
  freeShippingThresholdCents: number; // e.g. 150000 (R 1,500.00)
  payFastEnabled: boolean;
  payFlexEnabled: boolean;
  ozowEnabled: boolean;
  paystackEnabled: boolean;
  cryptoEnabled: boolean;
  maintenanceMode: boolean;
}

export interface PromotionalBanner {
  id: string;
  title: string;
  subtitle: string;
  kicker: string;
  ctaText: string;
  targetCategory?: string;
  discountCode?: string;
  discountPercent?: number;
  endsAt: string; // ISO string
  isActive: boolean;
  theme: 'electric-blue' | 'charcoal' | 'emerald';
}

export interface ProductReview {
  id: string;
  productId: string;
  userId?: string;
  authorName: string;
  rating: number; // 1 to 5
  title: string;
  comment: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

export type CustomerAccountStatus = 'active' | 'restricted' | 'blocked';
export type CustomerAuthProvider = 'local' | 'google' | 'facebook';

export interface CustomerAccount {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: 'customer';
  avatar?: string;
  authProvider?: CustomerAuthProvider;
  status: CustomerAccountStatus; // 'active' | 'restricted' (no checkout) | 'blocked' (login suspended)
  restrictionReason?: string;
  statusUpdatedAt?: string;
  lastLoginAt?: string;
  defaultAddress?: ShippingAddress;
  favourites: string[];
  orderCount?: number;
  totalSpendCents?: number;
  emailVerified?: boolean;
  emailVerificationCode?: string;
  createdAt: string;
}

export type PriceAlertTargetType = 'any' | '10_percent' | '20_percent' | 'custom';

export interface PriceAlert {
  id: string;
  productId: string;
  productName: string;
  productSlug: string;
  productImage: string;
  email: string;
  customerId?: string;
  initialPriceCents: number;
  targetPriceCents: number;
  targetType: PriceAlertTargetType;
  status: 'ACTIVE' | 'TRIGGERED' | 'CANCELLED';
  createdAt: string;
  triggeredAt?: string;
  lastNotifiedPriceCents?: number;
}

export type AbandonedCartStatus = 'ACTIVE' | 'ABANDONED' | 'RECOVERED' | 'EXPIRED';

export interface AbandonedCartItem {
  productId: string;
  variantId?: string;
  sku: string;
  name: string;
  brand: string;
  variantTitle?: string;
  image: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
  availableStock?: number;
}

export interface AbandonedCartReminderLog {
  reminderNumber: number;
  channel: 'email';
  sentToEmail: string;
  incentiveCode?: string;
  sentAt: string;
}

export interface AbandonedCart {
  id: string;
  sessionId: string;
  customerId?: string;
  customerEmail?: string;
  customerName?: string;
  customerPhone?: string;
  items: AbandonedCartItem[];
  itemCount: number;
  subtotalCents: number;
  discountCode?: string;
  discountCents: number;
  estimatedTotalCents: number;
  currency: 'ZAR';
  status: AbandonedCartStatus;
  recoveryToken: string;
  recoveryIncentiveCode?: string;
  reminderCount: number;
  reminderHistory: AbandonedCartReminderLog[];
  lastActivityAt: string;
  abandonedAt?: string;
  lastReminderSentAt?: string;
  recoveredAt?: string;
  recoveredOrderReference?: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecoveredCartResponse {
  cart: AbandonedCart;
  items: CartItem[];
  suggestedCoupon: CouponDiscount | null;
  hasStockChanges: boolean;
}

export type StaffRole = 'owner' | 'admin' | 'inventory_manager' | 'fulfilment_manager' | 'customer_support';

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  status: 'active' | 'suspended' | 'inactive';
  department: string;
  hasPassword: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type SupportTicketPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface SupportTicketReply {
  id: string;
  authorName: string;
  authorRole: 'customer' | StaffRole;
  message: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  reference: string;
  customerName: string;
  customerEmail: string;
  orderReference?: string;
  subject: string;
  category: 'order_delivery' | 'warranty_rma' | 'payment_billing' | 'technical_pre_sales' | 'general';
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  assignedToName?: string;
  assignedToId?: string;
  replies: SupportTicketReply[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminNotification {
  id: string;
  title: string;
  description: string;
  severity: ActivitySeverity;
  targetSection: string;
  createdAt: string;
}

export interface AdminOverviewSeriesPoint {
  label: string;
  salesCents: number;
  ordersCount: number;
}

export interface AdminOverviewCategorySlice {
  category: string;
  revenueCents: number;
  unitsSold: number;
  sharePercent: number;
}

export interface AdminOverviewRecentCustomer {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  joinedAt: string;
  orderCount: number;
  status: CustomerAccountStatus;
}

export interface AdminOverviewActivityItem {
  id: string;
  timestamp: string;
  user: string;
  action: string;
  details: string;
  kind: 'order' | 'stock' | 'customer' | 'product' | 'browse' | 'security';
  targetSection: string;
  targetId?: string;
}

export interface AdminOverviewData {
  timeframe: string;
  dateRangeLabel: string;
  kpis: {
    totalSalesCents: number;
    totalOrders: number;
    pendingOrdersCount: number;
    totalCustomers: number;
    activeCustomersCount: number;
    siteVisitorsCount: number;
    conversionRatePercent: number;
    abandonedCartsCount: number;
    openTicketsCount: number;
    lowStockCount: number;
    salesDeltaLabel: string;
    ordersDeltaLabel: string;
    customersDeltaLabel: string;
    visitorsDeltaLabel: string;
    conversionDeltaLabel: string;
  };
  chartSeries: AdminOverviewSeriesPoint[];
  salesByCategory: AdminOverviewCategorySlice[];
  recentOrders: Order[];
  topProducts: Array<{
    id: string;
    name: string;
    category: string;
    image: string;
    unitsSold: number;
    revenueCents: number;
    sharePercent: number;
  }>;
  recentCustomers: AdminOverviewRecentCustomer[];
  siteActivity: AdminOverviewActivityItem[];
  systemHealth: {
    scorePercent: number;
    statusLabel: string;
    databaseOnline: boolean;
    paymentsActive: boolean;
    apiResponsive: boolean;
    uptimeSeconds: number;
    activeReservationsCount: number;
    lowStockSkuCount: number;
    checkedAt: string;
  };
  notifications: AdminNotification[];
}

export interface AdminSecurityPosture {
  passwordHashing: string;
  authMode: 'env_passcode' | 'claimed_admin_password';
  bootstrapLocked: boolean;
  activeAdminSessions: number;
  revokedSessionsCount: number;
  blockedCustomersCount: number;
  restrictedCustomersCount: number;
  failedAuthEvents24h: number;
  paymentTamperEvents24h: number;
  rateLimiters: Array<{ name: string; window: string; maxRequests: number }>;
  recentSecurityEvents: AuditLogEntry[];
}

export type ThirdPartyAdOfferType = 'software' | 'support';

export interface ThirdPartyAdOffer {
  id: string;
  offerType: ThirdPartyAdOfferType;
  network: string;
  brandName: string;
  tagline: string;
  headline: string;
  description: string;
  ctaText: string;
  targetUrl: string;
  badgeText: string;
  accentGradient: string;
  accentBorder: string;
  categoryTag: string;
  targetCategories: string[]; // Store hardware categories whose shoppers are best matched to this software/support offer
  targetSignals?: string[]; // Optional affinity tags e.g. ['high_spend', 'creator', 'backup', 'abandonment_risk']
  priority: number;
  commissionNote?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface TargetedThirdPartyAd extends ThirdPartyAdOffer {
  matchScore: number;
  matchReason: string;
  matchedCategories: string[];
}

export type CustomerBehaviorEventType =
  | 'product_view'
  | 'category_view'
  | 'search'
  | 'cart_add'
  | 'wishlist_toggle'
  | 'coupon_apply'
  | 'ad_impression'
  | 'ad_click';

export interface CustomerBehaviorEvent {
  id: string;
  customerId?: string;
  customerEmail?: string;
  sessionId?: string;
  type: CustomerBehaviorEventType;
  productId?: string;
  productName?: string;
  category?: string;
  brand?: string;
  searchQuery?: string;
  couponCode?: string;
  adOfferId?: string;
  timestamp: string;
}

export interface CategoryAffinity {
  category: string;
  score: number;
  signals: string[];
}

export interface CustomerTendencyProfile {
  personaLabel: string;
  personaSummary: string;
  spendTier: 'entry' | 'mainstream' | 'enthusiast' | 'enterprise';
  couponSensitivity: 'low' | 'medium' | 'high';
  abandonmentRisk: 'low' | 'medium' | 'high';
  topCategories: CategoryAffinity[];
  preferredBrands: string[];
  recentSearches: string[];
  viewedProductIds: string[];
  engagementCounts: {
    productViews: number;
    categoryViews: number;
    searches: number;
    cartAdds: number;
    wishlistToggles: number;
    couponApplies: number;
    adClicks: number;
  };
  totalLifetimeSpendCents: number;
  activeCartValueCents: number;
  abandonedCartValueCents: number;
  lastActiveAt: string;
}

export interface TailoredExperiencePayload {
  tendencies: CustomerTendencyProfile;
  tailoredBanner: {
    kicker: string;
    title: string;
    subtitle: string;
    ctaText: string;
    targetCategory?: string;
    recommendedCouponCode?: string;
    discountBadgeText?: string;
  };
  tailoredVoucher: CouponDiscount | null;
  recommendedProductIds: string[];
  recommendedReasons: Record<string, string>;
  targetedThirdPartyAds: TargetedThirdPartyAd[];
  generatedAt: string;
}

export interface PurchasedItemSummary {
  productId: string;
  sku: string;
  name: string;
  brand: string;
  category: string;
  unitsPurchased: number;
  totalSpentCents: number;
  lastPurchasedAt: string;
}

export interface AdminCustomerDossier {
  profile: CustomerAccount;
  favouriteProducts: Product[];
  priceAlerts: PriceAlert[];
  currentOrders: Order[];
  buyHistory: Order[];
  allOrders: Order[];
  purchasedItemsSummary: PurchasedItemSummary[];
  carts: {
    activeCarts: AbandonedCart[];
    abandonedCarts: AbandonedCart[];
    recoveredCarts: AbandonedCart[];
  };
  supportTickets: SupportTicket[];
  recentEvents: CustomerBehaviorEvent[];
  behaviorProfile: CustomerTendencyProfile;
  targetedExperience: TailoredExperiencePayload;
}




