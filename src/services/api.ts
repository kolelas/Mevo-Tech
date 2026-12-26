import {
  AbandonedCart,
  AdminOverviewData,
  AdminSecurityPosture,
  AuditLogEntry,
  CouponDiscount,
  CustomerAccount,
  CustomerAccountStatus,
  CustomerAuthProvider,
  Order,
  OrderStatus,
  PaymentAttempt,
  PaymentProvider,
  PriceAlert,
  PriceAlertTargetType,
  Product,
  ProductPlacementSlot,
  ProductReview,
  PromotionalBanner,
  RecoveredCartResponse,
  ShippingAddress,
  ShippingMethod,
  StaffMember,
  StaffRole,
  StockMovement,
  StockReservation,
  StoreSettings,
  SupportTicket,
  SupportTicketPriority,
  SupportTicketStatus,
  AdminCustomerDossier,
  CustomerBehaviorEventType,
  TailoredExperiencePayload,
  ThirdPartyAdOffer,
} from '../types';

const CUSTOMER_TOKEN_KEY = 'mevo_customer_token_v1';
const CUSTOMER_SESSION_KEY = 'mevo_tech_customer_session_v2';
const CART_SESSION_ID_KEY = 'mevo_cart_session_id';

// Admin session JWT is stored strictly in JS memory (never localStorage or sessionStorage)
let inMemoryAdminToken: string | null = null;
let onAdminUnauthorizedCallback: (() => void) | null = null;

async function parseJsonSafe(res: Response): Promise<any> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { success: false, error: `Unexpected server response (${res.status})` };
  }
}

function getAdminHeaders(jsonBody = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (jsonBody) headers['Content-Type'] = 'application/json';
  if (inMemoryAdminToken) {
    headers['Authorization'] = `Bearer ${inMemoryAdminToken}`;
  }
  return headers;
}

async function adminRequest<T = any>(
  url: string,
  init?: RequestInit & { skipUnauthorizedNotify?: boolean }
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...getAdminHeaders(Boolean(init?.body)),
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  const data = await parseJsonSafe(res);
  if (res.status === 401 && !init?.skipUnauthorizedNotify) {
    inMemoryAdminToken = null;
    if (onAdminUnauthorizedCallback) onAdminUnauthorizedCallback();
  }
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

function readStoredCustomerSummary(): { id?: string; email?: string } {
  try {
    const raw = localStorage.getItem(CUSTOMER_SESSION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return {
      id: typeof parsed?.id === 'string' ? parsed.id : undefined,
      email: typeof parsed?.email === 'string' ? parsed.email : undefined,
    };
  } catch {
    return {};
  }
}

function readStoredCartSessionId(): string | undefined {
  try {
    const sid = localStorage.getItem(CART_SESSION_ID_KEY);
    return sid && sid.trim() !== '' ? sid.trim() : undefined;
  } catch {
    return undefined;
  }
}

export const api = {
  // Products
  async getProducts(params?: {
    category?: string;
    search?: string;
    brand?: string;
    sort?: 'price_asc' | 'price_desc' | 'newest';
    minPrice?: number;
    maxPrice?: number;
  }): Promise<Product[]> {
    const searchParams = new URLSearchParams();
    if (params?.category && params.category !== 'all') searchParams.set('category', params.category);
    if (params?.search) searchParams.set('search', params.search);
    if (params?.brand) searchParams.set('brand', params.brand);
    if (params?.sort) searchParams.set('sort', params.sort);
    if (params?.minPrice) searchParams.set('minPrice', params.minPrice.toString());
    if (params?.maxPrice) searchParams.set('maxPrice', params.maxPrice.toString());

    const res = await fetch(`/api/products?${searchParams.toString()}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to load products');
    return data.products;
  },

  async getProductBySlug(slug: string): Promise<Product> {
    const res = await fetch(`/api/products/${slug}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Product not found');
    return data.product;
  },

  // Cart & Pricing
  async validateCart(params: {
    items: Array<{ productId: string; variantId?: string; quantity: number }>;
    discountCode?: string;
    shippingMethodId?: string;
  }): Promise<{
    items: any[];
    totals: {
      subtotalCents: number;
      discountCents: number;
      shippingCents: number;
      taxCents: number;
      totalCents: number;
    };
    appliedDiscount: CouponDiscount | null;
    shippingMethod: ShippingMethod;
    hasStockIssue: boolean;
  }> {
    const res = await fetch('/api/cart/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Validation failed');
    return data;
  },

  // Checkout
  async createOrder(params: {
    items: Array<{ productId: string; variantId?: string; quantity: number }>;
    shippingAddress: ShippingAddress;
    shippingMethodId: string;
    paymentMethod: PaymentProvider;
    discountCode?: string;
    sessionId?: string;
    customerId?: string;
  }): Promise<Order> {
    const res = await fetch('/api/checkout/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to create order');
    return data.order;
  },

  // Payment Initiation
  async initiatePayment(orderReference: string, providerId: PaymentProvider): Promise<any> {
    const res = await fetch('/api/payments/initiate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderReference, providerId }),
    });
    const data = await res.json();
    return data;
  },

  // Sandbox Webhook Simulator (for browser verification)
  async simulatePaymentWebhook(
    orderReference: string,
    outcome: 'SUCCESS' | 'FAIL' | 'CANCEL',
    provider?: PaymentProvider
  ): Promise<Order> {
    const res = await fetch('/api/payments/simulate-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderReference, outcome, provider }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to simulate payment');
    return data.order;
  },

  // Order Details & Lookup
  async getOrderByReference(reference: string): Promise<Order> {
    const res = await fetch(`/api/orders/${reference}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Order not found');
    return data.order;
  },

  async lookupOrder(reference: string, email: string): Promise<Order> {
    const res = await fetch('/api/orders/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference, email }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Order lookup failed');
    return data.order;
  },

  // Store & Settings
  async getStoreInfo(): Promise<{ settings: StoreSettings; shippingMethods: ShippingMethod[] }> {
    const res = await fetch('/api/store/settings');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to fetch settings');
    return { settings: data.settings, shippingMethods: data.shippingMethods };
  },

  async validateCoupon(code: string): Promise<CouponDiscount> {
    const res = await fetch('/api/coupons/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Invalid coupon');
    return data.coupon;
  },

  async getActiveCoupons(): Promise<CouponDiscount[]> {
    const res = await fetch('/api/coupons/active');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to fetch active coupons');
    return data.coupons || [];
  },

  // Promotional Banners & Seasonal Deals
  async getActivePromotions(): Promise<PromotionalBanner[]> {
    const res = await fetch('/api/promotions/active');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to load active promotions');
    return data.banners;
  },

  // Site-Wide Personalization & Behavioral Telemetry
  async trackBehaviorEvent(payload: {
    type: CustomerBehaviorEventType;
    productId?: string;
    category?: string;
    brand?: string;
    searchQuery?: string;
    couponCode?: string;
    adOfferId?: string;
    sessionId?: string;
  }): Promise<void> {
    try {
      await fetch('/api/personalization/track', {
        method: 'POST',
        headers: this.getCustomerAuthHeaders({ sessionId: payload.sessionId }),
        body: JSON.stringify(payload),
      });
    } catch {
      // Non-blocking analytics failure
    }
  },

  async getPersonalizedExperience(options?: {
    contextCategory?: string;
    sessionId?: string;
  }): Promise<TailoredExperiencePayload> {
    const qs = new URLSearchParams();
    if (options?.contextCategory) qs.set('contextCategory', options.contextCategory);
    if (options?.sessionId) qs.set('sessionId', options.sessionId);
    const res = await fetch(`/api/personalization/experience?${qs.toString()}`, {
      headers: this.getCustomerAuthHeaders({ sessionId: options?.sessionId }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to load personalized storefront experience');
    }
    return data.experience;
  },

  // Customer JWT & Identity Header Helpers
  getCustomerToken(): string | null {
    try {
      return localStorage.getItem(CUSTOMER_TOKEN_KEY);
    } catch {
      return null;
    }
  },

  setCustomerToken(token: string | null): void {
    try {
      if (token) {
        localStorage.setItem(CUSTOMER_TOKEN_KEY, token);
      } else {
        localStorage.removeItem(CUSTOMER_TOKEN_KEY);
      }
    } catch {
      // ignore storage errors
    }
  },

  getCustomerAuthHeaders(options?: {
    sessionId?: string;
    customerId?: string;
    email?: string;
  }): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const token = this.getCustomerToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const storedCustomer = readStoredCustomerSummary();
    const customerId = options?.customerId || storedCustomer.id;
    const email = options?.email || storedCustomer.email;
    const sessionId = options?.sessionId || readStoredCartSessionId();

    if (customerId) headers['x-customer-id'] = customerId;
    if (email) headers['x-customer-email'] = email;
    if (sessionId) headers['x-cart-session-id'] = sessionId;
    return headers;
  },

  // Abandoned Cart Sync, Capture & Recovery
  async syncCart(params: {
    sessionId: string;
    items: Array<{ productId: string; variantId?: string; quantity: number }>;
    discountCode?: string;
    customerId?: string;
    customerEmail?: string;
    customerName?: string;
    customerPhone?: string;
  }): Promise<{ success: boolean; cart: AbandonedCart | null }> {
    const res = await fetch('/api/cart/sync', {
      method: 'POST',
      headers: this.getCustomerAuthHeaders({
        sessionId: params.sessionId,
        customerId: params.customerId,
        email: params.customerEmail,
      }),
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to sync cart');
    return data;
  },

  async markCartAbandoned(params: {
    sessionId: string;
    customerId?: string;
    customerEmail?: string;
    reason?: string;
  }): Promise<{ success: boolean; captured: boolean; cart: AbandonedCart | null }> {
    const res = await fetch('/api/cart/abandon', {
      method: 'POST',
      headers: this.getCustomerAuthHeaders({
        sessionId: params.sessionId,
        customerId: params.customerId,
        email: params.customerEmail,
      }),
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to mark cart abandoned');
    return data;
  },

  async getAbandonedCarts(options?: {
    sessionId?: string;
    customerId?: string;
    email?: string;
    includeActive?: boolean;
  }): Promise<AbandonedCart[]> {
    const query = new URLSearchParams();
    if (options?.sessionId) query.set('sessionId', options.sessionId);
    if (options?.customerId) query.set('customerId', options.customerId);
    if (options?.email) query.set('email', options.email);
    if (options?.includeActive) query.set('includeActive', 'true');

    const res = await fetch(`/api/cart/abandoned?${query.toString()}`, {
      headers: this.getCustomerAuthHeaders({
        sessionId: options?.sessionId,
        customerId: options?.customerId,
        email: options?.email,
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to load saved carts');
    return data.carts || [];
  },

  async recoverAbandonedCart(token: string): Promise<RecoveredCartResponse> {
    const res = await fetch(`/api/cart/recover/${encodeURIComponent(token)}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to restore saved cart');
    return {
      cart: data.cart,
      items: data.items,
      suggestedCoupon: data.suggestedCoupon || null,
      hasStockChanges: Boolean(data.hasStockChanges),
    };
  },

  async sendAbandonedCartReminder(
    cartId: string,
    options?: {
      sessionId?: string;
      customerId?: string;
      email?: string;
      overrideEmail?: string;
    }
  ): Promise<{ success: boolean; cart: AbandonedCart; recoveryUrl: string; message: string }> {
    const res = await fetch(`/api/cart/abandoned/${encodeURIComponent(cartId)}/remind`, {
      method: 'POST',
      headers: this.getCustomerAuthHeaders({
        sessionId: options?.sessionId,
        customerId: options?.customerId,
        email: options?.email,
      }),
      body: JSON.stringify({
        sessionId: options?.sessionId,
        overrideEmail: options?.overrideEmail,
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to send recovery email');
    return data;
  },

  async dismissAbandonedCart(
    cartId: string,
    options?: {
      sessionId?: string;
      customerId?: string;
      email?: string;
    }
  ): Promise<{ success: boolean; message: string }> {
    const res = await fetch(`/api/cart/abandoned/${encodeURIComponent(cartId)}`, {
      method: 'DELETE',
      headers: this.getCustomerAuthHeaders({
        sessionId: options?.sessionId,
        customerId: options?.customerId,
        email: options?.email,
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to dismiss saved cart');
    return data;
  },

  // Customer Accounts
  async registerCustomer(params: {
    name: string;
    email: string;
    password: string;
    phone?: string;
    address?: ShippingAddress;
  }): Promise<{
    success: boolean;
    requiresEmailVerification?: boolean;
    verificationCode?: string;
    customer?: CustomerAccount;
    message?: string;
  }> {
    const res = await fetch('/api/customer/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to register account');
    return data;
  },

  async verifyCustomerEmail(email: string, code: string): Promise<{ success: boolean; customer: CustomerAccount; token?: string }> {
    const res = await fetch('/api/customer/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Email verification failed');
    if (data.token) this.setCustomerToken(data.token);
    return data;
  },

  async resendVerificationCode(email: string): Promise<{ success: boolean; verificationCode?: string; message: string }> {
    const res = await fetch('/api/customer/resend-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to resend code');
    return data;
  },

  async loginCustomer(email: string, password: string): Promise<{ success: boolean; customer: CustomerAccount; token?: string }> {
    const res = await fetch('/api/customer/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to sign in');
    if (data.token) this.setCustomerToken(data.token);
    return data;
  },

  // Social Single Sign-On (Google / Facebook)
  async socialLoginCustomer(params: {
    provider: CustomerAuthProvider;
    email: string;
    name: string;
    avatar?: string;
    phone?: string;
  }): Promise<{ success: boolean; customer: CustomerAccount; token?: string }> {
    const res = await fetch('/api/customer/social-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Social authentication failed');
    if (data.token) this.setCustomerToken(data.token);
    return data;
  },

  async getCustomerMe(customerId?: string, email?: string): Promise<CustomerAccount> {
    const params = new URLSearchParams();
    if (customerId) params.set('customerId', customerId);
    if (email) params.set('email', email);

    const res = await fetch(`/api/customer/me?${params.toString()}`, {
      headers: this.getCustomerAuthHeaders({ customerId, email }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to get customer profile');
    return data.customer;
  },

  async updateCustomerProfile(customerId: string, updates: Partial<CustomerAccount>): Promise<CustomerAccount> {
    const res = await fetch('/api/customer/profile', {
      method: 'PUT',
      headers: this.getCustomerAuthHeaders({ customerId }),
      body: JSON.stringify({ customerId, updates }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to update profile');
    return data.customer;
  },

  async toggleCustomerFavourite(customerId: string, productId: string): Promise<string[]> {
    const res = await fetch('/api/customer/favourites/toggle', {
      method: 'POST',
      headers: this.getCustomerAuthHeaders({ customerId }),
      body: JSON.stringify({ customerId, productId }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to toggle favourite');
    return data.favourites;
  },

  async getCustomerOrders(emailOrId: string): Promise<Order[]> {
    const isEmail = emailOrId.includes('@');
    const query = isEmail
      ? `email=${encodeURIComponent(emailOrId)}`
      : `customerId=${encodeURIComponent(emailOrId)}`;
    const res = await fetch(`/api/customer/orders?${query}`, {
      headers: this.getCustomerAuthHeaders(isEmail ? { email: emailOrId } : { customerId: emailOrId }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to load orders');
    return data.orders;
  },

  // POPIA Section 14 Compliance (Data Export & Account Erasure)
  async exportCustomerData(customerId: string): Promise<any> {
    const res = await fetch(`/api/customer/export-data?customerId=${encodeURIComponent(customerId)}`, {
      headers: this.getCustomerAuthHeaders({ customerId }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to export customer data archive');
    return data.data;
  },

  async deleteCustomerAccount(customerId: string): Promise<{ success: boolean; message: string }> {
    const res = await fetch('/api/customer/delete-account', {
      method: 'POST',
      headers: this.getCustomerAuthHeaders({ customerId }),
      body: JSON.stringify({ customerId, confirmation: 'PERMANENTLY_DELETE' }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to process account deletion');
    return data;
  },

  // Product Reviews
  async getProductReviews(productId: string): Promise<{ reviews: ProductReview[]; averageRating: number; count: number }> {
    const res = await fetch(`/api/products/${productId}/reviews`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to load reviews');
    return {
      reviews: data.reviews,
      averageRating: data.averageRating,
      count: data.count,
    };
  },

  async postProductReview(productId: string, review: {
    authorName: string;
    rating: number;
    title: string;
    comment: string;
    userId?: string;
    customerEmail?: string;
  }): Promise<ProductReview> {
    const res = await fetch(`/api/products/${productId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(review),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to post review');
    return data.review;
  },

  // Price Drop Alerts
  async createPriceAlert(params: {
    productId: string;
    email: string;
    targetType: PriceAlertTargetType;
    customTargetPriceCents?: number;
    customerId?: string;
  }): Promise<{ success: boolean; alert: PriceAlert; message: string }> {
    const res = await fetch(`/api/products/${params.productId}/price-alerts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to subscribe to price alert');
    return data;
  },

  async getPriceAlerts(email?: string): Promise<PriceAlert[]> {
    const query = email ? `?email=${encodeURIComponent(email)}` : '';
    const res = await fetch(`/api/price-alerts${query}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to fetch price alerts');
    return data.alerts;
  },

  async cancelPriceAlert(alertId: string, email?: string): Promise<{ success: boolean; message: string }> {
    const query = email ? `?email=${encodeURIComponent(email)}` : '';
    const res = await fetch(`/api/price-alerts/${alertId}${query}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to cancel price alert');
    return data;
  },

  async simulatePriceDrop(productId: string, newPriceCents: number): Promise<{ success: boolean; triggeredAlerts: PriceAlert[]; product: Product }> {
    const res = await fetch(`/api/products/${productId}/simulate-price-drop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPriceCents }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to simulate price drop');
    return data;
  },

  // ---- Admin Control Centre Client (Strictly In-Memory Bearer JWT) ----

  getAdminToken(): string | null {
    return inMemoryAdminToken;
  },

  setAdminToken(token: string | null): void {
    inMemoryAdminToken = token;
  },

  setAdminUnauthorizedHandler(cb: (() => void) | null): void {
    onAdminUnauthorizedCallback = cb;
  },

  async getAdminAuthStatus(): Promise<{
    setupRequired: boolean;
    configuredViaEnv: boolean;
    authenticated: boolean;
    admin: StaffMember | null;
  }> {
    return adminRequest('/api/admin/auth/status', { skipUnauthorizedNotify: true });
  },

  async bootstrapAdminAccess(params: {
    email: string;
    name?: string;
    password: string;
  }): Promise<{ token: string; admin: StaffMember }> {
    const data = await adminRequest<{ success: true; token: string; admin: StaffMember }>(
      '/api/admin/auth/bootstrap',
      {
        method: 'POST',
        body: JSON.stringify(params),
        skipUnauthorizedNotify: true,
      }
    );
    inMemoryAdminToken = data.token;
    return { token: data.token, admin: data.admin };
  },

  async loginAdmin(params: {
    email?: string;
    password: string;
  }): Promise<{ token: string; admin: StaffMember }> {
    const data = await adminRequest<{ success: true; token: string; admin: StaffMember }>(
      '/api/admin/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(params),
        skipUnauthorizedNotify: true,
      }
    );
    inMemoryAdminToken = data.token;
    return { token: data.token, admin: data.admin };
  },

  async logoutAdmin(): Promise<void> {
    try {
      if (inMemoryAdminToken) {
        await adminRequest('/api/admin/auth/logout', {
          method: 'POST',
          skipUnauthorizedNotify: true,
        });
      }
    } finally {
      inMemoryAdminToken = null;
    }
  },

  async getAdminOverview(timeframe = 'Last 30 Days'): Promise<AdminOverviewData> {
    const data = await adminRequest<{ success: true; overview: AdminOverviewData }>(
      `/api/admin/overview?timeframe=${encodeURIComponent(timeframe)}`
    );
    return data.overview;
  },

  async getAdminOrders(filters?: { status?: string; search?: string }): Promise<Order[]> {
    const qs = new URLSearchParams();
    if (filters?.status && filters.status !== 'ALL') qs.set('status', filters.status);
    if (filters?.search) qs.set('search', filters.search);
    const data = await adminRequest<{ success: true; orders: Order[] }>(
      `/api/admin/orders?${qs.toString()}`
    );
    return data.orders || [];
  },

  async updateAdminOrder(
    reference: string,
    payload: {
      nextStatus?: OrderStatus;
      note?: string;
      courierName?: string;
      trackingNumber?: string;
      trackingUrl?: string;
    }
  ): Promise<Order> {
    const data = await adminRequest<{ success: true; order: Order }>(
      `/api/admin/orders/${encodeURIComponent(reference)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
    return data.order;
  },

  async getAdminProducts(): Promise<Product[]> {
    const data = await adminRequest<{ success: true; products: Product[] }>('/api/admin/products');
    return data.products || [];
  },

  async createAdminProduct(payload: {
    name: string;
    sku: string;
    brand: string;
    category: string;
    tagline?: string;
    description?: string;
    priceCents: number;
    promotionalPriceCents?: number;
    onHandQuantity: number;
    lowStockThreshold?: number;
    primaryImage?: string;
    placementSlot?: ProductPlacementSlot;
    isFeatured?: boolean;
    isNewArrival?: boolean;
  }): Promise<Product> {
    const data = await adminRequest<{ success: true; product: Product }>('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.product;
  },

  async updateAdminProduct(
    productId: string,
    updates: Partial<{
      name: string;
      sku: string;
      brand: string;
      subCategory: string;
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
      specifications: Array<{ group: string; name: string; value: string }>;
      variants: Array<{
        id: string;
        sku: string;
        title: string;
        attributeName: string;
        attributeValue: string;
        priceCents: number;
        promotionalPriceCents?: number;
        onHandQuantity: number;
        reservedQuantity: number;
      }>;
      isActive: boolean;
      isFeatured: boolean;
      isNewArrival: boolean;
      placementSlot: ProductPlacementSlot;
      isPinnedToTop: boolean;
    }>
  ): Promise<Product> {
    const data = await adminRequest<{ success: true; product: Product }>(
      `/api/admin/products/${encodeURIComponent(productId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      }
    );
    return data.product;
  },

  async duplicateAdminProduct(productId: string): Promise<Product> {
    const data = await adminRequest<{ success: true; product: Product }>(
      `/api/admin/products/${encodeURIComponent(productId)}/duplicate`,
      {
        method: 'POST',
      }
    );
    return data.product;
  },

  async getAdminInventory(): Promise<{
    products: Product[];
    movements: StockMovement[];
    reservations: StockReservation[];
    lowStockCount: number;
  }> {
    return adminRequest('/api/admin/inventory');
  },

  async adjustAdminInventoryStock(
    productId: string,
    payload: {
      quantityChange: number;
      type: 'RECEIPT' | 'ADJUSTMENT' | 'DAMAGE' | 'RETURN';
      reason: string;
      variantId?: string;
    }
  ): Promise<{ product: Product; movement: StockMovement }> {
    return adminRequest(`/api/admin/inventory/${encodeURIComponent(productId)}/adjust`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getAdminCustomers(filters?: { status?: string; search?: string }): Promise<CustomerAccount[]> {
    const qs = new URLSearchParams();
    if (filters?.status && filters.status !== 'ALL') qs.set('status', filters.status);
    if (filters?.search) qs.set('search', filters.search);
    const data = await adminRequest<{ success: true; customers: CustomerAccount[] }>(
      `/api/admin/customers?${qs.toString()}`
    );
    return data.customers || [];
  },

  async updateAdminCustomerStatus(
    customerId: string,
    payload: { status: CustomerAccountStatus; reason?: string }
  ): Promise<CustomerAccount> {
    const data = await adminRequest<{ success: true; customer: CustomerAccount }>(
      `/api/admin/customers/${encodeURIComponent(customerId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
    return data.customer;
  },

  async getAdminCustomerDossier(customerId: string): Promise<AdminCustomerDossier> {
    const data = await adminRequest<{ success: true; dossier: AdminCustomerDossier }>(
      `/api/admin/customers/${encodeURIComponent(customerId)}/dossier`
    );
    return data.dossier;
  },

  async getAdminPayments(): Promise<{
    attempts: Array<PaymentAttempt & { customerName: string; customerEmail: string; orderStatus: OrderStatus }>;
    totalSettledCents: number;
    failedCount: number;
    pendingCount: number;
    gateways: StoreSettings;
  }> {
    return adminRequest('/api/admin/payments');
  },

  async reconcileAdminPayment(
    reference: string,
    payload: { action: 'reconcile_paid' | 'refund'; note?: string }
  ): Promise<Order> {
    const data = await adminRequest<{ success: true; order: Order }>(
      `/api/admin/payments/${encodeURIComponent(reference)}/reconcile`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return data.order;
  },

  async getAdminSupportTickets(filters?: {
    status?: string;
    priority?: string;
    search?: string;
  }): Promise<SupportTicket[]> {
    const qs = new URLSearchParams();
    if (filters?.status && filters.status !== 'ALL') qs.set('status', filters.status);
    if (filters?.priority && filters.priority !== 'ALL') qs.set('priority', filters.priority);
    if (filters?.search) qs.set('search', filters.search);
    const data = await adminRequest<{ success: true; tickets: SupportTicket[] }>(
      `/api/admin/tickets?${qs.toString()}`
    );
    return data.tickets || [];
  },

  async createAdminSupportTicket(payload: {
    customerName: string;
    customerEmail: string;
    subject: string;
    message: string;
    category?: SupportTicket['category'];
    priority?: SupportTicketPriority;
    orderReference?: string;
  }): Promise<SupportTicket> {
    const data = await adminRequest<{ success: true; ticket: SupportTicket }>('/api/admin/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.ticket;
  },

  async updateAdminSupportTicket(
    id: string,
    payload: {
      status?: SupportTicketStatus;
      priority?: SupportTicketPriority;
      assignedToId?: string;
      replyMessage?: string;
    }
  ): Promise<SupportTicket> {
    const data = await adminRequest<{ success: true; ticket: SupportTicket }>(
      `/api/admin/tickets/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
    return data.ticket;
  },

  async getAdminPromotions(): Promise<{ coupons: CouponDiscount[]; banners: PromotionalBanner[] }> {
    return adminRequest('/api/admin/promotions');
  },

  async saveAdminCoupon(payload: {
    code: string;
    type: 'PERCENTAGE' | 'FIXED_CENTS';
    value: number;
    minOrderCents: number;
    description: string;
    maxUses?: number;
    isActive?: boolean;
  }): Promise<CouponDiscount> {
    const data = await adminRequest<{ success: true; coupon: CouponDiscount }>(
      '/api/admin/promotions/coupons',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return data.coupon;
  },

  async deleteAdminCoupon(code: string): Promise<void> {
    await adminRequest(`/api/admin/promotions/coupons/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    });
  },

  async updateAdminBanner(
    id: string,
    updates: Partial<{ title: string; subtitle: string; discountCode: string; isActive: boolean }>
  ): Promise<PromotionalBanner> {
    const data = await adminRequest<{ success: true; banner: PromotionalBanner }>(
      `/api/admin/promotions/banners/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      }
    );
    return data.banner;
  },

  async getAdminAdOffers(): Promise<ThirdPartyAdOffer[]> {
    const data = await adminRequest<{ success: true; offers: ThirdPartyAdOffer[] }>('/api/admin/ad-offers');
    return data.offers || [];
  },

  async saveAdminAdOffer(payload: Partial<ThirdPartyAdOffer>): Promise<ThirdPartyAdOffer> {
    const data = await adminRequest<{ success: true; offer: ThirdPartyAdOffer }>('/api/admin/ad-offers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.offer;
  },

  async deleteAdminAdOffer(id: string): Promise<void> {
    await adminRequest(`/api/admin/ad-offers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async getAdminReport(
    type: 'sales' | 'inventory' | 'vat' | 'abandoned_carts',
    timeframe?: string
  ): Promise<{
    reportTitle: string;
    generatedAt: string;
    headers: string[];
    rows: Array<Array<string | number>>;
    summary: Record<string, string | number>;
    csvContent: string;
  }> {
    const qs = new URLSearchParams({ type });
    if (timeframe) qs.set('timeframe', timeframe);
    const data = await adminRequest<{ success: true; report: any }>(`/api/admin/reports?${qs.toString()}`);
    return data.report;
  },

  async downloadAdminReportCsv(type: 'sales' | 'inventory' | 'vat' | 'abandoned_carts'): Promise<{
    filename: string;
    csvText: string;
  }> {
    const res = await fetch(`/api/admin/reports/export?type=${encodeURIComponent(type)}`, {
      headers: getAdminHeaders(false),
    });
    if (res.status === 401) {
      inMemoryAdminToken = null;
      if (onAdminUnauthorizedCallback) onAdminUnauthorizedCallback();
      throw new Error('Administrator session expired. Please sign in again.');
    }
    if (!res.ok) {
      const err = await parseJsonSafe(res);
      throw new Error(err?.error || 'Failed to download report CSV');
    }
    const csvText = await res.text();
    const filename = `mevotech-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
    return { filename, csvText };
  },

  async getAdminSettings(): Promise<StoreSettings> {
    const data = await adminRequest<{ success: true; settings: StoreSettings }>('/api/admin/settings');
    return data.settings;
  },

  async updateAdminSettings(updates: Partial<StoreSettings>): Promise<StoreSettings> {
    const data = await adminRequest<{ success: true; settings: StoreSettings }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
    return data.settings;
  },

  async getAdminStaff(): Promise<StaffMember[]> {
    const data = await adminRequest<{ success: true; staff: StaffMember[] }>('/api/admin/staff');
    return data.staff || [];
  },

  async createAdminStaff(payload: {
    name: string;
    email: string;
    role: StaffRole;
    department: string;
    password: string;
  }): Promise<StaffMember> {
    const data = await adminRequest<{ success: true; staff: StaffMember }>('/api/admin/staff', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.staff;
  },

  async updateAdminStaff(
    id: string,
    updates: { role?: StaffRole; status?: 'active' | 'suspended'; department?: string }
  ): Promise<StaffMember> {
    const data = await adminRequest<{ success: true; staff: StaffMember }>(
      `/api/admin/staff/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      }
    );
    return data.staff;
  },

  async deleteAdminStaff(id: string): Promise<void> {
    await adminRequest(`/api/admin/staff/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async getAdminSecurityPosture(): Promise<AdminSecurityPosture> {
    const data = await adminRequest<{ success: true; posture: AdminSecurityPosture }>('/api/admin/security');
    return data.posture;
  },

  async revokeOtherAdminSessions(): Promise<number> {
    const data = await adminRequest<{ success: true; revokedCount: number }>(
      '/api/admin/security/revoke-others',
      { method: 'POST' }
    );
    return data.revokedCount;
  },

  async changeAdminPassword(payload: { currentPassword: string; newPassword: string }): Promise<void> {
    await adminRequest('/api/admin/security/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getAdminAuditLogs(filters?: {
    category?: string;
    severity?: string;
    search?: string;
  }): Promise<AuditLogEntry[]> {
    const qs = new URLSearchParams();
    if (filters?.category && filters.category !== 'ALL') qs.set('category', filters.category);
    if (filters?.severity && filters.severity !== 'ALL') qs.set('severity', filters.severity);
    if (filters?.search) qs.set('search', filters.search);
    const data = await adminRequest<{ success: true; logs: AuditLogEntry[] }>(
      `/api/admin/audit-logs?${qs.toString()}`
    );
    return data.logs || [];
  },
};

