import { Router, Request, Response, NextFunction } from 'express';
import { db } from './db';
import { getPaymentProvider } from './payment';
import { calculateCartTotals, generateOrderReference, verifyPaymentAmount } from '../utils/calculations';
import {
  CustomerBehaviorEventType,
  Order,
  OrderItemSnapshot,
  OrderStatus,
  PaymentAttempt,
  PaymentProvider,
  StaffRole,
} from '../types';
import {
  AdminJwtPayload,
  apiRateLimiter,
  authRateLimiter,
  checkoutRateLimiter,
  emailFormRateLimiter,
  isDevSimulationEnabled,
  isExplicitDevOrTestEnvironment,
  isProductionMode,
  revokeAdminToken,
  revokeOtherAdminSessions,
  sanitizeCustomerProfileUpdates,
  verifyAdminToken,
  verifyCustomerToken,
} from './security';
import {
  adminBootstrapSchema,
  adminChangePasswordSchema,
  adminCouponSchema,
  adminCreateTicketSchema,
  adminCustomerStatusSchema,
  adminInventoryAdjustSchema,
  adminLoginSchema,
  adminReconcileSchema,
  adminStaffCreateSchema,
  adminStaffUpdateSchema,
  adminUpdateOrderSchema,
  adminUpdateTicketSchema,
  cartAbandonSchema,
  cartReminderSchema,
  cartSyncSchema,
  cartValidateSchema,
  contactFormSchema,
  couponValidateSchema,
  createOrderSchema,
  createPriceAlertSchema,
  createReviewSchema,
  customerDeleteAccountSchema,
  customerFavouriteToggleSchema,
  customerLoginSchema,
  customerProfileUpdateSchema,
  customerRegisterSchema,
  formatZodError,
  initiatePaymentSchema,
  newsletterSubscribeSchema,
  orderLookupSchema,
  personalizationTrackSchema,
  resendCodeSchema,
  reserveStockSchema,
  simulateWebhookSchema,
  socialLoginSchema,
  verifyEmailSchema,
} from './validation';
import {
  isOrderAlreadyPaid,
  verifyCurrencyMatch,
  webhookIdempotency,
} from './payment/idempotency';

function sendInternalError(res: Response, context: string, error: unknown): Response {
  const detail = error instanceof Error ? error.message : 'Unexpected server error';
  console.error(`[API] ${context}: ${detail}`);
  return res.status(500).json({
    success: false,
    error: isExplicitDevOrTestEnvironment() ? detail : 'Internal server error.',
  });
}

export interface AdminRequest extends Request {
  admin?: AdminJwtPayload;
}

function requireAdmin(allowedRoles?: StaffRole[]) {
  return (req: AdminRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Administrator authentication required. Please sign in to the Admin Control Centre.',
      });
    }

    const token = authHeader.substring(7).trim();
    const decoded = verifyAdminToken(token);
    if (!decoded) {
      return res.status(401).json({
        success: false,
        error: 'Your administrator session has expired or was signed out. Please sign in again.',
      });
    }

    const staffMember = db.getStaffMembers().find((s) => s.id === decoded.staffId);
    if (!staffMember) {
      revokeAdminToken(decoded.jti);
      return res.status(401).json({
        success: false,
        error: 'Administrator authorization denied: staff record not found or deleted.',
      });
    }
    if (staffMember.status !== 'active') {
      revokeAdminToken(decoded.jti);
      return res.status(403).json({
        success: false,
        error: 'Administrator authorization denied: this staff account is suspended or inactive.',
      });
    }

    const effectiveRole: StaffRole = staffMember.role;
    if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(effectiveRole)) {
      return res.status(403).json({
        success: false,
        error: `Access denied: Role "${effectiveRole}" is not authorized for this operation.`,
      });
    }

    req.admin = {
      ...decoded,
      role: effectiveRole,
      name: staffMember.name,
      email: staffMember.email,
    };
    next();
  };
}

export const apiRouter = Router();

/**
 * Extracts verified customer identity from signed Bearer JWT ONLY.
 * Unsigned client headers (x-customer-id, x-customer-email) are intentionally NOT trusted for identity/auth.
 * x-cart-session-id is retained strictly for anonymous shopping-cart correlation.
 */
function getRequesterContext(req: Request): {
  authenticatedCustomerId?: string;
  authenticatedEmail?: string;
  sessionId?: string;
} {
  let authenticatedCustomerId: string | undefined;
  let authenticatedEmail: string | undefined;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const custToken = authHeader.substring(7).trim();
    const decoded = verifyCustomerToken(custToken);
    if (decoded) {
      authenticatedCustomerId = decoded.customerId;
      authenticatedEmail = decoded.email;
    }
  }

  const rawSession =
    (req.headers['x-cart-session-id'] as string | undefined) ||
    (req.query.sessionId as string | undefined) ||
    (typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined);

  return {
    authenticatedCustomerId,
    authenticatedEmail,
    sessionId: rawSession && rawSession.trim() !== '' ? rawSession.trim() : undefined,
  };
}

function getOptionalAdminFromBearer(req: Request): AdminJwtPayload | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const decoded = verifyAdminToken(authHeader.substring(7).trim());
  if (!decoded) return null;
  const staffMember = db.getStaffMembers().find((s) => s.id === decoded.staffId);
  if (!staffMember || staffMember.status !== 'active') {
    revokeAdminToken(decoded.jti);
    return null;
  }
  return {
    ...decoded,
    role: staffMember.role,
    name: staffMember.name,
    email: staffMember.email,
  };
}

/**
 * Principle 5: Check who owns it before read, update, or delete.
 * Verifies that the signed Bearer JWT matches the targeted customer resource.
 */
function verifyCustomerOwnership(req: Request, targetCustomerId?: string, targetEmail?: string): boolean {
  const ctx = getRequesterContext(req);
  if (targetCustomerId && ctx.authenticatedCustomerId && ctx.authenticatedCustomerId === targetCustomerId) {
    return true;
  }
  if (
    targetEmail &&
    ctx.authenticatedEmail &&
    ctx.authenticatedEmail.toLowerCase() === targetEmail.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

const VALID_PAYMENT_PROVIDERS = new Set<PaymentProvider>(['payfast', 'paystack', 'ozow', 'payflex', 'crypto']);


// ---- Public Products & Catalogue ----

apiRouter.get('/products', (req: Request, res: Response) => {
  try {
    const { category, search, minPrice, maxPrice, brand, sort } = req.query;

    const products = db.getProducts({
      category: category as string,
      search: search as string,
      brand: brand as string,
      minPriceCents: minPrice ? Number(minPrice) : undefined,
      maxPriceCents: maxPrice ? Number(maxPrice) : undefined,
      sort: sort as 'price_asc' | 'price_desc' | 'newest',
      onlyActive: true,
    });

    res.json({ success: true, count: products.length, products });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /products', error);
  }
});

apiRouter.get('/products/:slug', (req: Request, res: Response) => {
  try {
    const product = db.getProductBySlug(req.params.slug);
    if (!product) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }
    res.json({ success: true, product });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /products/:slug', error);
  }
});

// ---- Cart Validation ----

apiRouter.post('/cart/validate', (req: Request, res: Response) => {
  try {
    const parsed = cartValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { items, discountCode, shippingMethodId } = parsed.data;

    const validatedItems = [];
    let hasStockIssue = false;

    for (const item of items) {
      const product = db.getProductById(item.productId);
      if (!product || !product.isActive) {
        hasStockIssue = true;
        continue;
      }

      let priceCents = product.promotionalPriceCents || product.priceCents;
      let availableStock = product.onHandQuantity - product.reservedQuantity;
      let variantTitle: string | undefined;

      if (item.variantId) {
        const variant = product.variants.find((v) => v.id === item.variantId);
        if (variant) {
          priceCents = variant.promotionalPriceCents || variant.priceCents;
          availableStock = variant.onHandQuantity - variant.reservedQuantity;
          variantTitle = variant.title;
        }
      }

      const quantity = Math.min(item.quantity, Math.max(1, availableStock));
      if (item.quantity > availableStock) {
        hasStockIssue = true;
      }

      validatedItems.push({
        productId: product.id,
        variantId: item.variantId,
        sku: product.sku,
        name: product.name,
        brand: product.brand,
        variantTitle,
        image: product.primaryImage,
        priceCents,
        quantity,
        availableStock,
      });
    }

    const coupon = discountCode ? db.getCoupon(discountCode) : null;
    const shippingMethods = db.getShippingMethods();
    const selectedShipping = shippingMethods.find((s) => s.id === shippingMethodId) || shippingMethods[0];
    const settings = db.getSettings();

    const totals = calculateCartTotals({
      items: validatedItems.map((i) => ({ priceCents: i.priceCents, quantity: i.quantity })),
      discount: coupon,
      shippingMethod: selectedShipping,
      freeShippingThresholdCents: settings.freeShippingThresholdCents,
    });

    res.json({
      success: true,
      items: validatedItems,
      totals,
      hasStockIssue,
      appliedDiscount: coupon && coupon.isActive ? coupon : null,
      shippingMethod: selectedShipping,
    });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /cart/validate', error);
  }
});

// ---- Abandoned Cart Tracking & Recovery API ----

apiRouter.post('/cart/sync', apiRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = cartSyncSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const ctx = getRequesterContext(req);
    const {
      sessionId: bodySessionId,
      items,
      discountCode,
      customerEmail,
      customerName,
      customerPhone,
      customerId: requestedCustomerId,
    } = parsed.data;

    const sessionId = (bodySessionId && bodySessionId.trim()) || ctx.sessionId;
    if (!sessionId) {
      return res.status(400).json({ success: false, error: 'sessionId is required to sync cart' });
    }

    // Only bind customerId if requester owns that customer account
    let verifiedCustomerId: string | undefined;
    if (requestedCustomerId) {
      if (!verifyCustomerOwnership(req, requestedCustomerId, customerEmail || undefined)) {
        return res.status(403).json({
          success: false,
          error: 'Access denied: Cannot sync cart to another customer account.',
        });
      }
      verifiedCustomerId = requestedCustomerId;
    } else if (ctx.authenticatedCustomerId) {
      verifiedCustomerId = ctx.authenticatedCustomerId;
    }

    // Reject unauthenticated callers trying to attach a cart to a registered victim's email
    let verifiedEmail: string | undefined = ctx.authenticatedEmail;
    if (!verifiedEmail && customerEmail) {
      const existingOwner = db.getCustomerByEmail(customerEmail);
      if (existingOwner) {
        return res.status(403).json({
          success: false,
          error: 'Authentication required to sync cart with a registered customer email.',
        });
      }
      verifiedEmail = customerEmail;
    }

    const result = db.syncCartSession({
      sessionId,
      items,
      discountCode: discountCode || undefined,
      customerId: verifiedCustomerId,
      customerEmail: verifiedEmail,
      customerName,
      customerPhone,
    });

    res.json(result);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Invalid cart sync payload';
    res.status(400).json({ success: false, error: msg });
  }
});

apiRouter.post('/cart/abandon', apiRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = cartAbandonSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const ctx = getRequesterContext(req);
    const { sessionId: bodySessionId, customerId: requestedCustomerId, customerEmail, reason } = parsed.data;
    const sessionId = (bodySessionId && bodySessionId.trim()) || ctx.sessionId;

    if (requestedCustomerId && !verifyCustomerOwnership(req, requestedCustomerId, customerEmail || undefined)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: Cannot mark another customer cart abandoned.',
      });
    }

    let verifiedEmail: string | undefined = ctx.authenticatedEmail;
    if (!verifiedEmail && customerEmail) {
      const existingOwner = db.getCustomerByEmail(customerEmail);
      if (existingOwner) {
        return res.status(403).json({
          success: false,
          error: 'Authentication required to reference a registered customer email.',
        });
      }
      verifiedEmail = customerEmail;
    }

    const verifiedCustomerId = requestedCustomerId || ctx.authenticatedCustomerId;
    if (!sessionId && !verifiedCustomerId && !verifiedEmail) {
      return res.status(400).json({ success: false, error: 'sessionId or customer identity is required' });
    }

    const result = db.markCartAbandonedNow({
      sessionId,
      customerId: verifiedCustomerId,
      customerEmail: verifiedEmail,
      reason,
    });

    res.json({ success: true, captured: result.success, cart: result.cart });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /cart/abandon', error);
  }
});

apiRouter.get('/cart/abandoned', apiRateLimiter, (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    const queryCustomerId = typeof req.query.customerId === 'string' ? req.query.customerId.trim() : undefined;
    const queryEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : undefined;
    const includeActive = req.query.includeActive === 'true';

    // Reject attempts to query another customer's abandoned carts explicitly
    if ((queryCustomerId || queryEmail) && !verifyCustomerOwnership(req, queryCustomerId, queryEmail)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only view your own abandoned carts (Ownership check enforced).',
      });
    }

    const customerId = queryCustomerId || ctx.authenticatedCustomerId;
    const email = queryEmail || ctx.authenticatedEmail;
    const sessionId = ctx.sessionId;

    if (!customerId && !email && !sessionId) {
      return res.json({ success: true, count: 0, carts: [] });
    }

    const carts = db.getAbandonedCartsForOwner({
      customerId,
      email,
      sessionId,
      includeActive,
    });

    res.json({ success: true, count: carts.length, carts });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /cart/abandoned', error);
  }
});

apiRouter.get('/cart/recover/:token', apiRateLimiter, (req: Request, res: Response) => {
  try {
    const result = db.getAbandonedCartByRecoveryToken(req.params.token);
    if (!result.success || !result.data) {
      const msg = result.error || 'Recovery token invalid';
      const statusCode = msg.includes('expired') || msg.includes('already completed') ? 410 : 404;
      return res.status(statusCode).json({ success: false, error: msg });
    }

    res.json({ success: true, ...result.data });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /cart/recover/:token', error);
  }
});

apiRouter.post('/cart/abandoned/:id/remind', emailFormRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = cartReminderSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const ctx = getRequesterContext(req);
    const { overrideEmail } = parsed.data;

    const result = db.sendRecoveryReminder({
      cartId: req.params.id,
      authenticatedCustomerId: ctx.authenticatedCustomerId,
      authenticatedEmail: ctx.authenticatedEmail,
      sessionId: ctx.sessionId,
      overrideEmail,
    });

    if (!result.success) {
      return res.status(result.statusCode || 400).json({ success: false, error: result.error });
    }

    res.json({
      success: true,
      cart: result.cart,
      recoveryUrl: result.recoveryUrl,
      message: result.message,
    });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /cart/abandoned/:id/remind', error);
  }
});

apiRouter.delete('/cart/abandoned/:id', apiRateLimiter, (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    const result = db.dismissAbandonedCart({
      cartId: req.params.id,
      authenticatedCustomerId: ctx.authenticatedCustomerId,
      authenticatedEmail: ctx.authenticatedEmail,
      sessionId: ctx.sessionId,
    });

    if (!result.success) {
      return res.status(result.statusCode || 400).json({ success: false, error: result.error });
    }

    res.json({ success: true, message: 'Saved cart dismissed successfully.' });
  } catch (error: unknown) {
    sendInternalError(res, 'DELETE /cart/abandoned/:id', error);
  }
});

// ---- Checkout & Stock Reservation ----

apiRouter.post('/checkout/reserve', checkoutRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = reserveStockSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { items, sessionId } = parsed.data;

    const reservation = db.reserveStock({ items, sessionId });
    if (!reservation.success) {
      return res.status(409).json({ success: false, error: reservation.error });
    }

    res.json({ success: true, reservationIds: reservation.reservationIds });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /checkout/reserve', error);
  }
});

apiRouter.post('/checkout/create-order', checkoutRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { items, shippingAddress, shippingMethodId, paymentMethod, discountCode, sessionId } = parsed.data;

    // Derive customer identity strictly from verified Bearer JWT (never trust req.body.customerId)
    const ctx = getRequesterContext(req);
    const customerId = ctx.authenticatedCustomerId;
    if (!customerId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required: Please sign in with a verified session to place an order.',
      });
    }

    const customerAccount = db.getCustomerById(customerId);
    if (!customerAccount) {
      return res.status(401).json({
        success: false,
        error: 'Valid customer account required. Please sign in or register before checking out.',
      });
    }

    // Require verified email
    if (customerAccount.emailVerified === false) {
      return res.status(403).json({
        success: false,
        error: 'Email confirmation required: Please confirm your email address with your 6-digit code before completing checkout.',
      });
    }

    // Enforce Commercial Account Access Rules: Check if customer is restricted or blocked
    if (customerAccount.status === 'blocked') {
      db.recordAuditLog({
        actor: customerAccount.email,
        role: 'customer',
        action: 'PAYMENT_BLOCKED_ATTEMPT',
        targetType: 'PAYMENT',
        targetId: customerAccount.id,
        category: 'payment_failure',
        severity: 'critical',
        details: `Blocked account ${customerAccount.email} attempted order creation. Action halted by security policy.`,
      });
      return res.status(403).json({
        success: false,
        error: 'Your customer account has been suspended by administration. Order creation is blocked.',
      });
    }
    if (customerAccount.status === 'restricted') {
      db.recordAuditLog({
        actor: customerAccount.email,
        role: 'customer',
        action: 'PAYMENT_RESTRICTED_ATTEMPT',
        targetType: 'PAYMENT',
        targetId: customerAccount.id,
        category: 'payment_failure',
        severity: 'warning',
        details: `Restricted account ${customerAccount.email} attempted checkout. Order creation denied. Policy reason: ${customerAccount.restrictionReason || 'Verification hold'}`,
      });
      return res.status(403).json({
        success: false,
        error: `Your account is currently restricted from placing new orders. Reason: ${customerAccount.restrictionReason || 'Administrative verification required. Contact support@mevotech.co.za.'}`,
      });
    }

    // 1. Server recalculates prices and creates authoritative snapshots
    const itemSnapshots: OrderItemSnapshot[] = [];
    for (const item of items) {
      const product = db.getProductById(item.productId);
      if (!product || !product.isActive) {
        return res.status(400).json({ success: false, error: `Product unavailable: ${item.productId}` });
      }

      let unitPriceCents = product.promotionalPriceCents || product.priceCents;
      let variantTitle: string | undefined;

      if (item.variantId) {
        const variant = product.variants.find((v) => v.id === item.variantId);
        if (variant) {
          unitPriceCents = variant.promotionalPriceCents || variant.priceCents;
          variantTitle = variant.title;
        }
      }

      const totalItemCents = unitPriceCents * item.quantity;
      const taxCents = Math.round(totalItemCents - totalItemCents / 1.15); // 15% VAT

      itemSnapshots.push({
        productId: product.id,
        variantId: item.variantId,
        sku: product.sku,
        name: product.name,
        brand: product.brand,
        variantTitle,
        unitPriceCents,
        quantity: item.quantity,
        totalCents: totalItemCents,
        taxCents,
      });
    }

    const coupon = discountCode ? db.getCoupon(discountCode) : null;
    const shippingMethods = db.getShippingMethods();
    const shippingMethod = shippingMethods.find((s) => s.id === shippingMethodId) || shippingMethods[0];
    const settings = db.getSettings();

    const totals = calculateCartTotals({
      items: itemSnapshots.map((i) => ({ priceCents: i.unitPriceCents, quantity: i.quantity })),
      discount: coupon,
      shippingMethod,
      freeShippingThresholdCents: settings.freeShippingThresholdCents,
    });

    const reference = generateOrderReference();
    const now = new Date().toISOString();

    // 2. Reserve stock linked directly to this order reference
    const reservation = db.reserveStock({
      items: itemSnapshots.map((i) => ({
        productId: i.productId,
        variantId: i.variantId,
        quantity: i.quantity,
      })),
      sessionId: sessionId || reference,
      orderReference: reference,
    });

    if (!reservation.success) {
      return res.status(409).json({ success: false, error: reservation.error });
    }

    const order: Order = {
      id: `ord_${Date.now()}`,
      reference,
      customerId: customerId || undefined,
      customerEmail: shippingAddress.email,
      customerName: shippingAddress.fullName,
      customerPhone: shippingAddress.phone,
      status: 'PENDING_PAYMENT',
      items: itemSnapshots,
      subtotalCents: totals.subtotalCents,
      discountCents: totals.discountCents,
      shippingCents: totals.shippingCents,
      taxCents: totals.taxCents,
      totalCents: totals.totalCents,
      currency: 'ZAR',
      shippingAddress,
      shippingMethod,
      paymentMethod,
      paymentAttempts: [],
      statusHistory: [
        {
          status: 'PENDING_PAYMENT',
          note: `Order created awaiting ${paymentMethod.toUpperCase()} payment confirmation`,
          updatedBy: 'System Checkout',
          timestamp: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    db.createOrder(order, sessionId);

    res.json({ success: true, order });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /checkout/create-order', error);
  }
});

// ---- Payments Gateway Initiation & Webhooks ----

apiRouter.post('/payments/initiate', checkoutRateLimiter, async (req: Request, res: Response) => {
  try {
    if (isProductionMode() && !webhookIdempotency.isDurable) {
      return res.status(503).json({
        success: false,
        error:
          'Live payment processing is disabled until a durable webhook idempotency store and persistent order ledger are provisioned.',
      });
    }

    const parsed = initiatePaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { orderReference, providerId } = parsed.data;
    const order = db.getOrderByReference(orderReference);

    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const admin = getOptionalAdminFromBearer(req);
    const ctx = getRequesterContext(req);
    if (!admin && !ctx.authenticatedCustomerId) {
      return res.status(401).json({ success: false, error: 'Authentication required to initiate payment.' });
    }
    if (!admin && !verifyCustomerOwnership(req, order.customerId, order.customerEmail)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only initiate payment for your own order.',
      });
    }

    if (order.status !== 'PENDING_PAYMENT' && order.status !== 'PAYMENT_FAILED' && order.status !== 'PAYMENT_CANCELLED') {
      return res.status(400).json({
        success: false,
        error: `Cannot initiate payment for order in status: ${order.status}`,
      });
    }

    const provider = getPaymentProvider(providerId);
    const appUrl = process.env.APP_URL || 'http://localhost:3000';

    const paymentAttempt: PaymentAttempt = {
      id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      orderReference: order.reference,
      provider: providerId,
      amountCents: order.totalCents,
      currency: 'ZAR',
      status: 'INITIATED',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    db.addPaymentAttempt(order.reference, paymentAttempt);

    const result = await provider.initiatePayment({
      order,
      paymentAttempt,
      returnUrl: `${appUrl}/orders/${order.reference}?payment=return`,
      cancelUrl: `${appUrl}/orders/${order.reference}?payment=cancelled`,
      notifyUrl: `${appUrl}/api/payments/${providerId}/webhook`,
    });

    if (!result.success) {
      paymentAttempt.status = 'FAILED';
      paymentAttempt.updatedAt = new Date().toISOString();
      return res.status(503).json(result);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /payments/initiate', error);
  }
});

// Canonical Webhook Handler (PayFast, Payflex, Ozow, Paystack, Crypto)
apiRouter.post('/payments/:provider/webhook', async (req: Request, res: Response) => {
  try {
    const providerId = req.params.provider as PaymentProvider;
    if (!VALID_PAYMENT_PROVIDERS.has(providerId)) {
      return res.status(400).json({ success: false, error: 'Unsupported payment provider.' });
    }

    if (isProductionMode() && !webhookIdempotency.isDurable) {
      db.recordAuditLog({
        actor: `${providerId.toUpperCase()} Webhook`,
        role: 'system',
        action: 'PAYMENT_BLOCKED_NO_DURABLE_STORE',
        targetType: 'PAYMENT',
        targetId: providerId,
        category: 'payment_failure',
        severity: 'critical',
        details: `Rejected live webhook for ${providerId}: durable idempotency store is not provisioned in current environment.`,
      });
      return res.status(503).json({
        success: false,
        error:
          'Live payment webhook processing is disabled until a durable webhook idempotency store is provisioned.',
      });
    }

    const provider = getPaymentProvider(providerId);
    const rawBody = (req as Request & { rawBody?: string }).rawBody;

    const verification = await provider.verifyWebhook(
      req.headers as Record<string, string>,
      rawBody ?? req.body
    );

    if (!verification.isValid || !verification.signatureVerified) {
      db.recordAuditLog({
        actor: `${providerId.toUpperCase()} Webhook`,
        role: 'system',
        action: 'PAYMENT_SIGNATURE_TAMPERED',
        targetType: 'PAYMENT',
        targetId: providerId,
        category: 'payment_failure',
        severity: 'critical',
        details: `Rejected webhook for ${providerId}: ${verification.error || 'Invalid signature or untrusted payload.'}`,
      });
      return res.status(400).json({
        success: false,
        error: verification.error || 'Invalid signature or untrusted payload',
      });
    }

    const order = db.getOrderByReference(verification.orderReference);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    // Atomically claim event BEFORE applying any payment or order state mutation
    const idempotencyKey = webhookIdempotency.buildKey({
      provider: providerId,
      providerTransactionId: verification.providerTransactionId,
      status: verification.status,
      orderReference: order.reference,
    });
    const claim = webhookIdempotency.claim(idempotencyKey, {
      provider: providerId,
      orderReference: order.reference,
      providerTransactionId: verification.providerTransactionId,
      outcomeStatus: verification.status,
    });
    if (!claim.acquired) {
      if (claim.reason === 'DUPLICATE_PROCESSED') {
        return res.status(200).json({ success: true, duplicate: true, message: 'Duplicate webhook acknowledged.' });
      }
      return res.status(409).json({
        success: false,
        inProgress: true,
        retryable: true,
        error: 'Webhook event is currently being processed; retry if settlement has not completed.',
      });
    }

    let committed = false;
    try {
      // Verify currency match before accepting payment confirmation
      if (!verifyCurrencyMatch(order.currency, verification.currency)) {
        db.recordAuditLog({
          actor: `${providerId.toUpperCase()} Webhook`,
          role: 'system',
          action: 'PAYMENT_CURRENCY_MISMATCH',
          targetType: 'PAYMENT',
          targetId: order.reference,
          category: 'payment_failure',
          severity: 'critical',
          details: `Currency mismatch for ${order.reference}! Expected ${order.currency}, received ${verification.currency}`,
        });
        db.updateOrderStatus(
          order.reference,
          'FULFILMENT_ON_HOLD',
          `Payment currency mismatch! Expected ${order.currency}, received ${verification.currency}. Txn ${verification.providerTransactionId}`,
          `${providerId.toUpperCase()} Webhook`
        );
        return res.status(400).json({ success: false, error: 'Payment currency mismatch' });
      }

      // Verify amount match in integer cents
      const amountCheck = verifyPaymentAmount({
        expectedCents: order.totalCents,
        receivedCents: verification.amountCents,
      });

      if (verification.status === 'SUCCESSFUL') {
        if (!amountCheck.isValid) {
          db.recordAuditLog({
            actor: `${providerId.toUpperCase()} Webhook`,
            role: 'system',
            action: 'PAYMENT_AMOUNT_MISMATCH',
            targetType: 'PAYMENT',
            targetId: order.reference,
            category: 'payment_failure',
            severity: 'critical',
            details: `Amount mismatch detected for ${order.reference}! Expected R ${(order.totalCents / 100).toFixed(2)}, received R ${(verification.amountCents / 100).toFixed(2)}`,
          });
          db.updateOrderStatus(
            order.reference,
            'FULFILMENT_ON_HOLD',
            `Payment amount mismatch! Expected R ${(order.totalCents / 100).toFixed(2)}, received R ${(verification.amountCents / 100).toFixed(2)}. Transaction ${verification.providerTransactionId}`,
            `${providerId.toUpperCase()} Webhook`
          );
          return res.status(400).json({ success: false, error: 'Payment amount mismatch' });
        }

        if (isOrderAlreadyPaid(order)) {
          committed = webhookIdempotency.commit(idempotencyKey, claim.claimToken);
          return res.status(200).json({
            success: true,
            duplicate: true,
            message: 'Order payment was already verified.',
          });
        }

        const now = new Date().toISOString();
        const transition = db.updateOrderStatus(
          order.reference,
          'PAID',
          `Payment verified via ${provider.name}. Gateway Trans ID: ${verification.providerTransactionId}`,
          `${providerId.toUpperCase()} Webhook`
        );
        if (!transition.success) {
          return res.status(409).json({ success: false, error: transition.error });
        }

        db.addPaymentAttempt(order.reference, {
          id: `att_wh_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          orderReference: order.reference,
          provider: providerId,
          amountCents: verification.amountCents,
          currency: 'ZAR',
          status: 'SUCCESSFUL',
          providerTransactionId: verification.providerTransactionId,
          rawPayload: verification.rawPayload,
          createdAt: now,
          updatedAt: now,
        });

        committed = webhookIdempotency.commit(idempotencyKey, claim.claimToken);
      } else if (verification.status === 'FAILED') {
        const now = new Date().toISOString();
        if (!isOrderAlreadyPaid(order)) {
          const transition = db.updateOrderStatus(
            order.reference,
            'PAYMENT_FAILED',
            `Payment attempt failed on ${provider.name}. Transaction ID: ${verification.providerTransactionId}`,
            `${providerId.toUpperCase()} Webhook`
          );
          if (!transition.success) {
            return res.status(409).json({ success: false, error: transition.error });
          }
        }
        db.addPaymentAttempt(order.reference, {
          id: `att_wh_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          orderReference: order.reference,
          provider: providerId,
          amountCents: verification.amountCents || order.totalCents,
          currency: 'ZAR',
          status: 'FAILED',
          providerTransactionId: verification.providerTransactionId,
          rawPayload: verification.rawPayload,
          createdAt: now,
          updatedAt: now,
        });
        db.recordAuditLog({
          actor: `${providerId.toUpperCase()} Gateway`,
          role: 'system',
          action: 'PAYMENT_ATTEMPT_FAILED',
          targetType: 'PAYMENT',
          targetId: order.reference,
          category: 'payment_failure',
          severity: 'warning',
          details: `Payment attempt failed on ${provider.name} for order ${order.reference}. Transaction ID: ${verification.providerTransactionId || 'N/A'}`,
        });
        committed = webhookIdempotency.commit(idempotencyKey, claim.claimToken);
      } else if (verification.status === 'CANCELLED') {
        if (!isOrderAlreadyPaid(order)) {
          const transition = db.updateOrderStatus(
            order.reference,
            'PAYMENT_CANCELLED',
            `Customer cancelled payment on ${provider.name}`,
            `${providerId.toUpperCase()} Webhook`
          );
          if (!transition.success) {
            return res.status(409).json({ success: false, error: transition.error });
          }
        }
        committed = webhookIdempotency.commit(idempotencyKey, claim.claimToken);
      }

      if (!committed) {
        return res.status(409).json({
          success: false,
          error: 'Webhook state could not be committed cleanly.',
        });
      }

      res.json({ success: true, message: 'Webhook processed successfully' });
    } finally {
      if (!committed) {
        webhookIdempotency.release(idempotencyKey, claim.claimToken);
      }
    }
  } catch (error: unknown) {
    sendInternalError(res, 'POST /payments/:provider/webhook', error);
  }
});

// Developer/test sandbox simulated webhook — STRICTLY fail-closed outside explicitly enabled dev/test
apiRouter.post('/payments/simulate-webhook', async (req: Request, res: Response) => {
  try {
    if (!isDevSimulationEnabled()) {
      return res.status(403).json({
        success: false,
        error: 'Sandbox payment simulation is disabled in this environment.',
      });
    }

    const parsed = simulateWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { orderReference, outcome, provider } = parsed.data;
    const order = db.getOrderByReference(orderReference);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const admin = getOptionalAdminFromBearer(req);
    const ctx = getRequesterContext(req);
    if (!admin && !ctx.authenticatedCustomerId) {
      return res.status(401).json({ success: false, error: 'Authentication required for sandbox simulation.' });
    }
    if (!admin && !verifyCustomerOwnership(req, order.customerId, order.customerEmail)) {
      return res.status(403).json({ success: false, error: 'Access denied: Order ownership mismatch.' });
    }

    const providerName = provider || order.paymentMethod;

    if (outcome === 'SUCCESS') {
      db.updateOrderStatus(
        order.reference,
        'PAID',
        `[SANDBOX SIMULATED] Payment marked complete via ${providerName.toUpperCase()} (non-production preview only).`,
        'Sandbox Payment Simulator'
      );
    } else if (outcome === 'FAIL') {
      db.recordAuditLog({
        actor: 'Payment Sandbox Simulator',
        role: 'system',
        action: 'PAYMENT_ATTEMPT_FAILED',
        targetType: 'PAYMENT',
        targetId: order.reference,
        category: 'payment_failure',
        severity: 'warning',
        details: `[SANDBOX SIMULATED] Payment failure for order ${order.reference} via ${providerName.toUpperCase()}`,
      });
      db.updateOrderStatus(
        order.reference,
        'PAYMENT_FAILED',
        `[SANDBOX SIMULATED] Payment failure via ${providerName.toUpperCase()}.`,
        'Sandbox Payment Simulator'
      );
    } else if (outcome === 'CANCEL') {
      db.updateOrderStatus(
        order.reference,
        'PAYMENT_CANCELLED',
        `[SANDBOX SIMULATED] Customer cancelled payment.`,
        'Sandbox Payment Simulator'
      );
    }

    res.json({ success: true, simulated: true, order: db.getOrderByReference(orderReference) });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /payments/simulate-webhook', error);
  }
});

// ---- Orders Lookup & Details ----

apiRouter.get('/orders/:reference', (req: Request, res: Response) => {
  try {
    const order = db.getOrderByReference(req.params.reference);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const admin = getOptionalAdminFromBearer(req);
    const ctx = getRequesterContext(req);
    if (!admin && !ctx.authenticatedCustomerId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required. Use order lookup with your email address or sign in.',
      });
    }
    if (!admin && !verifyCustomerOwnership(req, order.customerId, order.customerEmail)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only view your own orders.',
      });
    }

    res.json({ success: true, order });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /orders/:reference', error);
  }
});

apiRouter.post('/orders/lookup', emailFormRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = orderLookupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { reference, email } = parsed.data;

    const order = db.getOrderByReference(reference.trim().toUpperCase());
    if (!order || order.customerEmail.toLowerCase() !== email.trim().toLowerCase()) {
      return res.status(404).json({ success: false, error: 'No matching order found for this email and reference.' });
    }

    res.json({ success: true, order });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /orders/lookup', error);
  }
});

// ---- Store Information & Settings ----

apiRouter.get('/store/settings', (_req: Request, res: Response) => {
  try {
    const settings = db.getSettings();
    const shippingMethods = db.getShippingMethods();
    res.json({ success: true, settings, shippingMethods });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /store/settings', error);
  }
});

apiRouter.post('/coupons/validate', (req: Request, res: Response) => {
  try {
    const parsed = couponValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { code } = parsed.data;

    const coupon = db.getCoupon(code);
    if (!coupon || !coupon.isActive) {
      return res.status(404).json({ success: false, error: 'Invalid or expired coupon code' });
    }

    res.json({ success: true, coupon });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /coupons/validate', error);
  }
});

apiRouter.get('/coupons/active', (_req: Request, res: Response) => {
  try {
    const activeCoupons = db.getActiveCoupons();
    res.json({ success: true, coupons: activeCoupons });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /coupons/active', error);
  }
});







// ---- Promotional Banners & Seasonal Sales ----

apiRouter.get('/promotions/active', (_req: Request, res: Response) => {
  try {
    const banners = db.getActivePromotionalBanners();
    res.json({ success: true, banners });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /promotions/active', error);
  }
});

// ---- Personalization & Targeted Software/Support Ad Engine ----

const VALID_BEHAVIOR_TYPES: CustomerBehaviorEventType[] = [
  'product_view',
  'category_view',
  'search',
  'cart_add',
  'wishlist_toggle',
  'coupon_apply',
  'ad_impression',
  'ad_click',
];

function getVerifiedCustomerFromBearer(req: Request): {
  customerId?: string;
  customerEmail?: string;
  sessionId?: string;
} {
  let customerId: string | undefined;
  let customerEmail: string | undefined;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    const decoded = verifyCustomerToken(token);
    if (decoded) {
      customerId = decoded.customerId;
      customerEmail = decoded.email;
    }
  }

  const rawSession =
    (req.headers['x-cart-session-id'] as string | undefined) ||
    (req.query.sessionId as string | undefined) ||
    (typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined);

  return {
    customerId,
    customerEmail,
    sessionId: rawSession && rawSession.trim() !== '' ? rawSession.trim() : undefined,
  };
}

apiRouter.post('/personalization/track', apiRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = personalizationTrackSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { type, productId, category, brand, searchQuery, couponCode, adOfferId } = parsed.data;

    const verified = getVerifiedCustomerFromBearer(req);
    const event = db.recordBehaviorEvent({
      type: type as CustomerBehaviorEventType,
      customerId: verified.customerId,
      customerEmail: verified.customerEmail,
      sessionId: verified.sessionId,
      productId,
      category,
      brand,
      searchQuery,
      couponCode,
      adOfferId,
    });

    res.status(201).json({ success: true, eventId: event.id });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /personalization/track', error);
  }
});

apiRouter.get('/personalization/experience', apiRateLimiter, (req: Request, res: Response) => {
  try {
    const verified = getVerifiedCustomerFromBearer(req);
    const contextCategory =
      typeof req.query.contextCategory === 'string' && req.query.contextCategory.trim() !== ''
        ? req.query.contextCategory.trim()
        : undefined;

    const experience = db.getPersonalizedExperience({
      customerId: verified.customerId,
      customerEmail: verified.customerEmail,
      sessionId: verified.sessionId,
      contextCategory,
    });

    res.json({ success: true, experience });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /personalization/experience', error);
  }
});



// ---- Customer Accounts & Portal API ----

apiRouter.post('/customer/register', authRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = customerRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { name, email, password, phone, address } = parsed.data;

    const result = db.registerCustomer({ name, email, password, phone, address });
    if (!result.success) {
      return res.status(400).json(result);
    }

    // Strip verificationCode from HTTP responses outside explicit dev/test environments
    if (isProductionMode()) {
      const { verificationCode: _otp, ...publicResult } = result;
      return res.json(publicResult);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/register', error);
  }
});

apiRouter.post('/customer/verify-email', authRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = verifyEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email, code } = parsed.data;

    const result = db.verifyCustomerEmail(email, code);
    if (!result.success) {
      return res.status(400).json(result);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/verify-email', error);
  }
});

apiRouter.post('/customer/resend-code', emailFormRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = resendCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email } = parsed.data;

    const result = db.resendVerificationCode(email);
    if (!result.success) {
      return res.status(400).json(result);
    }

    if (isProductionMode()) {
      const { verificationCode: _otp, ...publicResult } = result;
      return res.json(publicResult);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/resend-code', error);
  }
});

apiRouter.post('/customer/login', authRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = customerLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email, password } = parsed.data;

    const result = db.authenticateCustomer(email, password);
    if (!result.success) {
      return res.status(401).json(result);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/login', error);
  }
});

// Social Login / Registration (Google & Facebook SSO)
apiRouter.post('/customer/social-login', authRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = socialLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { provider, email, name, avatar, phone } = parsed.data;

    // Never trust unverified client-supplied email/provider assertions outside explicit dev/test
    if (isProductionMode()) {
      return res.status(403).json({
        success: false,
        error:
          'Direct unverified social-login claims are disabled in this environment. Sign in with email/password or a server-verified OAuth ID token.',
      });
    }

    const result = db.socialLoginCustomer({
      provider,
      email,
      name: name || (provider === 'google' ? 'Google Customer' : 'Facebook Customer'),
      avatar,
      phone,
    });

    if (!result.success) {
      return res.status(403).json(result);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/social-login', error);
  }
});

apiRouter.get('/customer/me', (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    if (!ctx.authenticatedCustomerId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required: Please sign in with a valid customer session.',
      });
    }

    const customer = db.getCustomerById(ctx.authenticatedCustomerId);
    if (!customer) {
      return res.status(404).json({ success: false, error: 'Customer account not found' });
    }

    res.json({ success: true, customer });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /customer/me', error);
  }
});

// POPIA Section 14 Customer Data Portability Export
apiRouter.get('/customer/export-data', (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    if (!ctx.authenticatedCustomerId) {
      return res.status(401).json({ success: false, error: 'Authentication required for POPIA data export.' });
    }

    const requestedCustomerId = (req.query.customerId as string) || ctx.authenticatedCustomerId;
    if (!verifyCustomerOwnership(req, requestedCustomerId)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only export data for your own account (Ownership check enforced).',
      });
    }

    const exportResult = db.exportCustomerData(requestedCustomerId);
    if (!exportResult.success) {
      return res.status(404).json(exportResult);
    }

    res.json(exportResult);
  } catch (error: unknown) {
    sendInternalError(res, 'GET /customer/export-data', error);
  }
});

// POPIA Section 14 Right to be Forgotten (Account Deletion & Data Purge)
apiRouter.post('/customer/delete-account', (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    if (!ctx.authenticatedCustomerId) {
      return res.status(401).json({ success: false, error: 'Authentication required to delete your account.' });
    }

    const parsed = customerDeleteAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: 'Confirmation string "PERMANENTLY_DELETE" required to purge account',
      });
    }

    const targetCustomerId = parsed.data.customerId || ctx.authenticatedCustomerId;
    if (!verifyCustomerOwnership(req, targetCustomerId)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only delete your own customer account (Ownership check enforced).',
      });
    }

    const deleteResult = db.deleteCustomerAccount(targetCustomerId);
    if (!deleteResult.success) {
      return res.status(404).json(deleteResult);
    }

    res.json(deleteResult);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/delete-account', error);
  }
});

apiRouter.put('/customer/profile', (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    if (!ctx.authenticatedCustomerId) {
      return res.status(401).json({ success: false, error: 'Authentication required to update profile.' });
    }

    const parsed = customerProfileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }

    const targetCustomerId = parsed.data.customerId || ctx.authenticatedCustomerId;
    if (!verifyCustomerOwnership(req, targetCustomerId)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only update your own customer profile (Ownership check enforced).',
      });
    }

    const safeUpdates = sanitizeCustomerProfileUpdates(parsed.data.updates);
    const result = db.updateCustomerProfile(targetCustomerId, safeUpdates);
    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'PUT /customer/profile', error);
  }
});

apiRouter.post('/customer/favourites/toggle', (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    if (!ctx.authenticatedCustomerId) {
      return res.status(401).json({ success: false, error: 'Authentication required to update favourites.' });
    }

    const parsed = customerFavouriteToggleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }

    const targetCustomerId = parsed.data.customerId || ctx.authenticatedCustomerId;
    if (!verifyCustomerOwnership(req, targetCustomerId)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only modify your own favourites list (Ownership check enforced).',
      });
    }

    const favourites = db.toggleCustomerFavourite(targetCustomerId, parsed.data.productId);
    res.json({ success: true, favourites });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/favourites/toggle', error);
  }
});

apiRouter.get('/customer/orders', (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    if (!ctx.authenticatedCustomerId) {
      return res.status(401).json({ success: false, error: 'Authentication required to view customer orders.' });
    }

    const email = req.query.email as string | undefined;
    const customerId = (req.query.customerId as string | undefined) || ctx.authenticatedCustomerId;

    if (!verifyCustomerOwnership(req, customerId, email)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only query your own orders (Ownership check enforced).',
      });
    }

    const orders = db.getCustomerOrders(ctx.authenticatedCustomerId);
    res.json({ success: true, count: orders.length, orders });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /customer/orders', error);
  }
});

// ---- Product Reviews API ----

apiRouter.get('/products/:id/reviews', (req: Request, res: Response) => {
  try {
    const reviews = db.getReviewsForProduct(req.params.id);
    const totalRating = reviews.reduce((sum, r) => sum + r.rating, 0);
    const averageRating = reviews.length > 0 ? Number((totalRating / reviews.length).toFixed(1)) : 5.0;

    res.json({
      success: true,
      productId: req.params.id,
      count: reviews.length,
      averageRating,
      reviews,
    });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /products/:id/reviews', error);
  }
});

apiRouter.post('/products/:id/reviews', apiRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = createReviewSchema.safeParse({
      ...req.body,
      rating: Number(req.body?.rating),
    });
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const ctx = getRequesterContext(req);
    const { authorName, rating, title, comment } = parsed.data;

    const result = db.addReview({
      productId: req.params.id,
      userId: ctx.authenticatedCustomerId,
      authorName,
      rating,
      title,
      comment,
      customerEmail: ctx.authenticatedEmail,
    });

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /products/:id/reviews', error);
  }
});

// ---- Price Drop Alert Subscriptions API (Email Rate Limited) ----

apiRouter.post('/products/:productId/price-alerts', emailFormRateLimiter, (req: Request, res: Response) => {
  try {
    const { productId } = req.params;
    const parsed = createPriceAlertSchema.safeParse({
      ...req.body,
      customTargetPriceCents:
        req.body?.customTargetPriceCents !== undefined && req.body?.customTargetPriceCents !== ''
          ? Number(req.body.customTargetPriceCents)
          : undefined,
    });
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const ctx = getRequesterContext(req);
    const { email, targetType, customTargetPriceCents } = parsed.data;

    const result = db.createPriceAlert({
      productId,
      email,
      targetType,
      customTargetPriceCents,
      customerId: ctx.authenticatedCustomerId,
    });

    res.json(result);
  } catch (error: any) {
    res.status(400).json({ success: false, error: error.message });
  }
});

apiRouter.get('/price-alerts', (req: Request, res: Response) => {
  try {
    const admin = getOptionalAdminFromBearer(req);
    const ctx = getRequesterContext(req);

    if (admin) {
      const email = req.query.email as string | undefined;
      const alerts = email ? db.getPriceAlertsByEmail(email) : db.getAllPriceAlerts();
      return res.json({ success: true, count: alerts.length, alerts });
    }

    if (!ctx.authenticatedCustomerId || !ctx.authenticatedEmail) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required to view price alerts.',
      });
    }

    const alerts = db.getPriceAlertsByEmail(ctx.authenticatedEmail);
    res.json({ success: true, count: alerts.length, alerts });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /price-alerts', error);
  }
});

// Principle 5: Strict JWT ownership check before delete (never accept raw ?email= bypass)
apiRouter.delete('/price-alerts/:id', (req: Request, res: Response) => {
  try {
    const admin = getOptionalAdminFromBearer(req);
    const ctx = getRequesterContext(req);

    if (!admin && !ctx.authenticatedCustomerId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required to cancel price alerts.',
      });
    }

    const alert = db.getAllPriceAlerts().find((a) => a.id === req.params.id);
    if (!alert) {
      return res.status(404).json({ success: false, error: 'Price alert not found' });
    }

    if (!admin && !verifyCustomerOwnership(req, alert.customerId, alert.email)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only delete your own price alerts (Ownership check enforced).',
      });
    }

    const success = db.cancelPriceAlert(req.params.id, alert.email);
    if (!success) {
      return res.status(404).json({ success: false, error: 'Alert not found or unauthorized' });
    }
    res.json({ success: true, message: 'Price alert cancelled successfully.' });
  } catch (error: unknown) {
    sendInternalError(res, 'DELETE /price-alerts/:id', error);
  }
});

// Principle 4: Rate-limit every form that sends email (Newsletter & Contact Form)
apiRouter.post('/newsletter/subscribe', emailFormRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = newsletterSubscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const cleanEmail = parsed.data.email.toLowerCase();

    db.recordAuditLog({
      actor: cleanEmail,
      role: 'guest',
      action: 'NEWSLETTER_SUBSCRIBE',
      targetType: 'MARKETING',
      targetId: cleanEmail,
      category: 'system',
      severity: 'info',
      details: `Newsletter subscription confirmed for ${cleanEmail}`,
    });

    res.json({ success: true, message: 'Subscribed to VIP Tech alerts successfully.' });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /newsletter/subscribe', error);
  }
});

apiRouter.post('/contact/send', emailFormRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = contactFormSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { name, email, subject, message, orderReference } = parsed.data;

    const ticket = db.createSupportTicket({
      customerName: name,
      customerEmail: email,
      subject: subject || 'General Storefront Inquiry',
      message,
      category: orderReference ? 'order_delivery' : 'general',
      priority: 'medium',
      orderReference,
    });

    db.recordAuditLog({
      actor: email.toLowerCase(),
      role: 'guest',
      action: 'CONTACT_FORM_SUBMISSION',
      targetType: 'SUPPORT',
      targetId: ticket.reference,
      category: 'system',
      severity: 'info',
      details: `Support ticket ${ticket.reference} created from ${name} (${email}): ${subject || 'General Inquiry'}`,
    });

    res.json({
      success: true,
      ticketReference: ticket.reference,
      message: `Your message has been logged as Ticket ${ticket.reference} with MEVO TECH Support.`,
    });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /contact/send', error);
  }
});

// Developer/test-only price drop simulator — STRICTLY fail-closed & requires admin auth
apiRouter.post(
  '/products/:productId/simulate-price-drop',
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      if (!isDevSimulationEnabled()) {
        return res.status(403).json({
          success: false,
          error: 'Price drop simulation is disabled in this environment.',
        });
      }

      const { productId } = req.params;
      const newPriceCents = Number(req.body?.newPriceCents);

      if (!Number.isFinite(newPriceCents) || newPriceCents <= 0) {
        return res.status(400).json({ success: false, error: 'newPriceCents is required and must be greater than zero.' });
      }

      const result = db.simulatePriceDrop(productId, Math.round(newPriceCents));
      res.json(result);
    } catch (error: any) {
      res.status(400).json({ success: false, error: error.message });
    }
  }
);

// =========================================================================
// ---- SECURED ADMIN CONTROL CENTRE API (/api/admin/*) ----
// =========================================================================

// Public auth status check (never discloses credentials)
apiRouter.get('/admin/auth/status', (req: Request, res: Response) => {
  try {
    const meta = db.getAdminAuthStatusMeta();
    let authenticated = false;
    let admin: any = null;

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const decoded = verifyAdminToken(authHeader.substring(7).trim());
      if (decoded) {
        const staffMember = db.getStaffMembers().find((s) => s.id === decoded.staffId);
        if (staffMember && staffMember.status === 'active') {
          authenticated = true;
          admin = staffMember;
        } else {
          revokeAdminToken(decoded.jti);
        }
      }
    }

    res.json({
      success: true,
      ...meta,
      authenticated,
      admin,
    });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /admin/auth/status', error);
  }
});

// First-run initial administrator claim (locks permanently once configured)
apiRouter.post('/admin/auth/bootstrap', authRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = adminBootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email, name, password } = parsed.data;
    const result = db.claimInitialAdminAccess({ email, name, password });
    if (!result.success) {
      return res.status(result.statusCode || 400).json({ success: false, error: result.error });
    }
    res.json({
      success: true,
      token: result.token,
      admin: result.admin,
    });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /admin/auth/bootstrap', error);
  }
});

// Administrator & staff login
apiRouter.post('/admin/auth/login', authRateLimiter, (req: Request, res: Response) => {
  try {
    const parsed = adminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email, password } = parsed.data;
    const result = db.authenticateAdmin({ email: email || undefined, password });
    if (!result.success) {
      return res.status(result.statusCode || 401).json({ success: false, error: result.error });
    }
    res.json({
      success: true,
      token: result.token,
      admin: result.admin,
    });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /admin/auth/login', error);
  }
});

// Server-side token revocation logout
apiRouter.post('/admin/auth/logout', requireAdmin(), (req: AdminRequest, res: Response) => {
  try {
    if (req.admin) {
      revokeAdminToken(req.admin.jti);
      db.recordAuditLog({
        actor: req.admin.email,
        role: req.admin.role,
        action: 'ADMIN_LOGOUT',
        targetType: 'AUTH',
        targetId: req.admin.staffId,
        category: 'auth',
        severity: 'info',
        details: `Administrator ${req.admin.email} signed out cleanly and revoked active session token.`,
      });
    }
    res.json({ success: true, message: 'Signed out cleanly and invalidated admin session.' });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /admin/auth/logout', error);
  }
});

// Dashboard KPIs, chart, recent orders, top products, system health, notifications
apiRouter.get('/admin/overview', apiRateLimiter, requireAdmin(), (req: AdminRequest, res: Response) => {
  try {
    const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe : 'Last 30 Days';
    const overview = db.getAdminOverview(timeframe);
    res.json({ success: true, overview });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /admin/overview', error);
  }
});

// Orders Management
apiRouter.get(
  '/admin/orders',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'fulfilment_manager', 'customer_support']),
  (req: AdminRequest, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const orders = db.getAdminOrders({ status, search });
      res.json({ success: true, count: orders.length, orders });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/orders', error);
    }
  }
);

apiRouter.patch(
  '/admin/orders/:reference',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'fulfilment_manager']),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminUpdateOrderSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { nextStatus, note, courierName, trackingNumber, trackingUrl } = parsed.data;
      const result = db.updateAdminOrder({
        reference: req.params.reference,
        nextStatus: nextStatus as OrderStatus | undefined,
        note,
        courierName,
        trackingNumber,
        trackingUrl,
        updatedBy: req.admin?.name || req.admin?.email || 'Admin',
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, order: result.order });
    } catch (error: unknown) {
      sendInternalError(res, 'PATCH /admin/orders/:reference', error);
    }
  }
);

// Products Management (includes inactive / draft items)
apiRouter.get(
  '/admin/products',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'inventory_manager']),
  (_req: AdminRequest, res: Response) => {
    try {
      const products = db.getProducts({ onlyActive: false });
      res.json({ success: true, count: products.length, products });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/products', error);
    }
  }
);

apiRouter.post(
  '/admin/products',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'inventory_manager']),
  (req: AdminRequest, res: Response) => {
    try {
      const result = db.createAdminProduct(
        req.body || {},
        req.admin?.name || req.admin?.email || 'Admin'
      );
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.status(201).json({ success: true, product: result.product });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/products', error);
    }
  }
);

apiRouter.patch(
  '/admin/products/:id',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'inventory_manager']),
  (req: AdminRequest, res: Response) => {
    try {
      const result = db.updateAdminProduct(
        req.params.id,
        req.body || {},
        req.admin?.name || req.admin?.email || 'Admin'
      );
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, product: result.product });
    } catch (error: unknown) {
      sendInternalError(res, 'PATCH /admin/products/:id', error);
    }
  }
);

apiRouter.post(
  '/admin/products/:id/duplicate',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'inventory_manager']),
  (req: AdminRequest, res: Response) => {
    try {
      const result = db.duplicateAdminProduct(
        req.params.id,
        req.admin?.name || req.admin?.email || 'Admin'
      );
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.status(201).json({ success: true, product: result.product });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/products/:id/duplicate', error);
    }
  }
);

// Inventory & Stock Movements
apiRouter.get(
  '/admin/inventory',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'inventory_manager']),
  (_req: AdminRequest, res: Response) => {
    try {
      const inventory = db.getAdminInventory();
      res.json({ success: true, ...inventory });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/inventory', error);
    }
  }
);

apiRouter.post(
  '/admin/inventory/:productId/adjust',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'inventory_manager']),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminInventoryAdjustSchema.safeParse({
        ...req.body,
        quantityChange: Number(req.body?.quantityChange),
      });
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { quantityChange, type, reason, variantId } = parsed.data;

      const result = db.adjustInventoryStock({
        productId: req.params.productId,
        variantId: variantId && variantId.trim() ? variantId.trim() : undefined,
        quantityChange,
        type,
        reason: reason || 'Manual depot adjustment',
        actor: req.admin?.name || req.admin?.email || 'Inventory Admin',
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, product: result.product, movement: result.movement });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/inventory/:productId/adjust', error);
    }
  }
);

// Customers & Account Governance
apiRouter.get(
  '/admin/customers',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'customer_support']),
  (req: AdminRequest, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const customers = db.getAdminCustomers({ status, search });
      res.json({ success: true, count: customers.length, customers });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/customers', error);
    }
  }
);

apiRouter.get(
  '/admin/customers/:id/dossier',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'customer_support']),
  (req: AdminRequest, res: Response) => {
    try {
      const dossier = db.getAdminCustomerDossier(req.params.id);
      if (!dossier) {
        return res.status(404).json({ success: false, error: 'Customer account not found' });
      }
      res.json({ success: true, dossier });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/customers/:id/dossier', error);
    }
  }
);

apiRouter.patch(
  '/admin/customers/:id/status',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminCustomerStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { status, reason } = parsed.data;
      const result = db.updateCustomerAccountStatus({
        customerId: req.params.id,
        status,
        reason,
        actor: req.admin?.email || 'Admin',
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, customer: result.customer });
    } catch (error: unknown) {
      sendInternalError(res, 'PATCH /admin/customers/:id/status', error);
    }
  }
);

// Payments & Reconciliation
apiRouter.get(
  '/admin/payments',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (_req: AdminRequest, res: Response) => {
    try {
      const payments = db.getAdminPaymentsSummary();
      res.json({ success: true, ...payments });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/payments', error);
    }
  }
);

apiRouter.post(
  '/admin/payments/:reference/reconcile',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminReconcileSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { action, note, externalReference, manualRefundConfirmed } = parsed.data;
      const order = db.getOrderByReference(req.params.reference);
      if (!order) {
        return res.status(404).json({ success: false, error: `Order ${req.params.reference} not found.` });
      }
      const actor = req.admin?.name || req.admin?.email || 'Admin Finance';

      if (action === 'reconcile_paid') {
        if (order.status === 'PAYMENT_FAILED' || order.status === 'PAYMENT_CANCELLED' || order.status === 'PAYMENT_EXPIRED') {
          const step1 = db.updateAdminOrder({
            reference: order.reference,
            nextStatus: 'PENDING_PAYMENT',
            note: 'Payment session reopened for manual settlement reconciliation',
            updatedBy: actor,
          });
          if (!step1.success) {
            return res.status(400).json({ success: false, error: step1.error });
          }
        }
        const targetStatus: OrderStatus = order.status === 'FULFILMENT_ON_HOLD' ? 'PROCESSING' : 'PAID';
        const refSuffix = externalReference ? ` (Ref: ${externalReference})` : '';
        const result = db.updateAdminOrder({
          reference: order.reference,
          nextStatus: targetStatus,
          note: note || `Payment manually reconciled & confirmed by ${actor}${refSuffix}`,
          updatedBy: actor,
        });
        if (!result.success) {
          return res.status(400).json({ success: false, error: result.error });
        }
        return res.json({ success: true, order: result.order });
      }

      if (action === 'mark_refund_pending') {
        const result = db.updateAdminOrder({
          reference: order.reference,
          nextStatus: 'REFUND_PENDING',
          note:
            note ||
            `Refund requested by ${actor}. Awaiting manual settlement in payment provider merchant portal.`,
          updatedBy: actor,
        });
        if (!result.success) {
          return res.status(400).json({ success: false, error: result.error });
        }
        return res.json({
          success: true,
          requiresManualPortalAction: true,
          order: result.order,
        });
      }

      if (action === 'refund') {
        // Automated gateway Refund APIs are not active yet — never simulate a COMPLETED refund.
        if (!manualRefundConfirmed || !externalReference) {
          return res.status(409).json({
            success: false,
            requiresManualPortalAction: true,
            error:
              'Automated gateway refunds are not enabled yet. Issue the refund in your payment provider merchant portal first, then resubmit with manualRefundConfirmed=true and the gateway externalReference.',
          });
        }

        if (order.status === 'PROCESSING' || order.status === 'SHIPPED') {
          const step1 = db.updateAdminOrder({
            reference: order.reference,
            nextStatus: 'REFUND_PENDING',
            note: note || `Manual refund verification started by ${actor} (Ref: ${externalReference})`,
            updatedBy: actor,
          });
          if (!step1.success) {
            return res.status(400).json({ success: false, error: step1.error });
          }
        }
        const result = db.updateAdminOrder({
          reference: order.reference,
          nextStatus: 'REFUNDED',
          note:
            note ||
            `Manual refund recorded as completed by ${actor}. External gateway ref: ${externalReference}`,
          updatedBy: actor,
        });
        if (!result.success) {
          return res.status(400).json({ success: false, error: result.error });
        }
        return res.json({ success: true, order: result.order });
      }

      return res.status(400).json({ success: false, error: 'Unsupported reconciliation action.' });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/payments/:reference/reconcile', error);
    }
  }
);

// Support Tickets Desk
apiRouter.get(
  '/admin/tickets',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'customer_support', 'fulfilment_manager']),
  (req: AdminRequest, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const priority = typeof req.query.priority === 'string' ? req.query.priority : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const tickets = db.getSupportTickets({ status, priority, search });
      res.json({ success: true, count: tickets.length, tickets });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/tickets', error);
    }
  }
);

apiRouter.post(
  '/admin/tickets',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'customer_support', 'fulfilment_manager']),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminCreateTicketSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { customerName, customerEmail, subject, message, category, priority, orderReference } = parsed.data;
      const ticket = db.createSupportTicket({
        customerName,
        customerEmail,
        subject,
        message,
        category,
        priority,
        orderReference,
      });
      res.status(201).json({ success: true, ticket });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/tickets', error);
    }
  }
);

apiRouter.patch(
  '/admin/tickets/:id',
  apiRateLimiter,
  requireAdmin(['owner', 'admin', 'customer_support', 'fulfilment_manager']),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminUpdateTicketSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { status, priority, assignedToId, replyMessage } = parsed.data;
      const result = db.updateSupportTicket({
        id: req.params.id,
        status,
        priority,
        assignedToId,
        replyMessage,
        actorName: req.admin?.name || req.admin?.email || 'Support Agent',
        actorRole: req.admin?.role || 'customer_support',
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, ticket: result.ticket });
    } catch (error: unknown) {
      sendInternalError(res, 'PATCH /admin/tickets/:id', error);
    }
  }
);

// Promotions & Banners
apiRouter.get(
  '/admin/promotions',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (_req: AdminRequest, res: Response) => {
    try {
      const data = db.getAdminPromotions();
      res.json({ success: true, ...data });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/promotions', error);
    }
  }
);

apiRouter.post(
  '/admin/promotions/coupons',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminCouponSchema.safeParse({
        ...req.body,
        value: Number(req.body?.value),
        minOrderCents: req.body?.minOrderCents !== undefined ? Number(req.body.minOrderCents) : 0,
      });
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const result = db.createOrUpdateCoupon(
        parsed.data,
        req.admin?.email || 'Admin'
      );
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, coupon: result.coupon });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/promotions/coupons', error);
    }
  }
);

apiRouter.delete(
  '/admin/promotions/coupons/:code',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const deleted = db.deleteCoupon(req.params.code, req.admin?.email || 'Admin');
      if (!deleted) {
        return res.status(404).json({ success: false, error: 'Coupon code not found' });
      }
      res.json({ success: true, message: 'Coupon deleted.' });
    } catch (error: unknown) {
      sendInternalError(res, 'DELETE /admin/promotions/coupons/:code', error);
    }
  }
);

apiRouter.patch(
  '/admin/promotions/banners/:id',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const result = db.updatePromotionalBanner(
        req.params.id,
        req.body || {},
        req.admin?.email || 'Admin'
      );
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, banner: result.banner });
    } catch (error: unknown) {
      sendInternalError(res, 'PATCH /admin/promotions/banners/:id', error);
    }
  }
);

// Third-Party Software & Support Ad Engine Governance
apiRouter.get(
  '/admin/ad-offers',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (_req: AdminRequest, res: Response) => {
    try {
      const offers = db.getAdminThirdPartyAds();
      res.json({ success: true, count: offers.length, offers });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/ad-offers', error);
    }
  }
);

apiRouter.post(
  '/admin/ad-offers',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const result = db.saveThirdPartyAdOffer(req.body || {}, req.admin?.email || 'Admin');
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, offer: result.offer });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/ad-offers', error);
    }
  }
);

apiRouter.delete(
  '/admin/ad-offers/:id',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const deleted = db.deleteThirdPartyAdOffer(req.params.id, req.admin?.email || 'Admin');
      if (!deleted) {
        return res.status(404).json({ success: false, error: 'Ad offer not found' });
      }
      res.json({ success: true, message: 'Third-party ad offer deleted.' });
    } catch (error: unknown) {
      sendInternalError(res, 'DELETE /admin/ad-offers/:id', error);
    }
  }
);

// Reports & Safe CSV Export
apiRouter.get(
  '/admin/reports',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const rawType = typeof req.query.type === 'string' ? req.query.type : 'sales';
      const validTypes = ['sales', 'inventory', 'vat', 'abandoned_carts'] as const;
      const type = validTypes.includes(rawType as any) ? (rawType as any) : 'sales';
      const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe : undefined;
      const report = db.generateAdminReport({ type, timeframe });
      res.json({ success: true, report });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/reports', error);
    }
  }
);

apiRouter.get(
  '/admin/reports/export',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const rawType = typeof req.query.type === 'string' ? req.query.type : 'sales';
      const validTypes = ['sales', 'inventory', 'vat', 'abandoned_carts'] as const;
      const type = validTypes.includes(rawType as any) ? (rawType as any) : 'sales';
      const report = db.generateAdminReport({ type });
      const filename = `mevotech-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(report.csvContent);
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/reports/export', error);
    }
  }
);

// Settings
apiRouter.get(
  '/admin/settings',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (_req: AdminRequest, res: Response) => {
    try {
      res.json({ success: true, settings: db.getSettings() });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/settings', error);
    }
  }
);

apiRouter.put(
  '/admin/settings',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const result = db.updateStoreSettings(req.body || {}, req.admin?.email || 'Admin');
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, settings: result.settings });
    } catch (error: unknown) {
      sendInternalError(res, 'PUT /admin/settings', error);
    }
  }
);

// Staff Management
apiRouter.get(
  '/admin/staff',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (_req: AdminRequest, res: Response) => {
    try {
      const staff = db.getStaffMembers();
      res.json({ success: true, count: staff.length, staff });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/staff', error);
    }
  }
);

apiRouter.post(
  '/admin/staff',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminStaffCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { name, email, role, department, password } = parsed.data;
      const result = db.createStaffMember({
        name,
        email,
        role,
        department,
        password,
        actor: req.admin?.email || 'Admin',
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.status(201).json({ success: true, staff: result.staff });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/staff', error);
    }
  }
);

apiRouter.patch(
  '/admin/staff/:id',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminStaffUpdateSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { role, status, department } = parsed.data;
      const result = db.updateStaffMember({
        id: req.params.id,
        role,
        status,
        department,
        actingStaffId: req.admin?.staffId || '',
        actor: req.admin?.email || 'Admin',
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, staff: result.staff });
    } catch (error: unknown) {
      sendInternalError(res, 'PATCH /admin/staff/:id', error);
    }
  }
);

apiRouter.delete(
  '/admin/staff/:id',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const result = db.deleteStaffMember({
        id: req.params.id,
        actingStaffId: req.admin?.staffId || '',
        actor: req.admin?.email || 'Admin',
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, message: 'Staff member removed.' });
    } catch (error: unknown) {
      sendInternalError(res, 'DELETE /admin/staff/:id', error);
    }
  }
);

// Security & Access Posture
apiRouter.get(
  '/admin/security',
  apiRateLimiter,
  requireAdmin(),
  (_req: AdminRequest, res: Response) => {
    try {
      const posture = db.getAdminSecurityPosture();
      res.json({ success: true, posture });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/security', error);
    }
  }
);

apiRouter.post(
  '/admin/security/revoke-others',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  (req: AdminRequest, res: Response) => {
    try {
      const revokedCount = revokeOtherAdminSessions(req.admin?.jti);
      db.recordAuditLog({
        actor: req.admin?.email || 'Admin',
        role: req.admin?.role || 'owner',
        action: 'ADMIN_SESSIONS_REVOKED',
        targetType: 'SECURITY',
        targetId: 'all_other_sessions',
        category: 'security',
        severity: 'warning',
        details: `Revoked ${revokedCount} other active administrator session(s).`,
      });
      res.json({ success: true, revokedCount });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/security/revoke-others', error);
    }
  }
);

apiRouter.post(
  '/admin/security/change-password',
  apiRateLimiter,
  requireAdmin(),
  (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminChangePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { currentPassword, newPassword } = parsed.data;
      const result = db.changeStaffPassword({
        staffId: req.admin?.staffId || 'staff_owner_1',
        currentPassword,
        newPassword,
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json({ success: true, message: 'Administrator password updated cleanly.' });
    } catch (error: unknown) {
      sendInternalError(res, 'POST /admin/security/change-password', error);
    }
  }
);

// Audit Logs
apiRouter.get(
  '/admin/audit-logs',
  apiRateLimiter,
  requireAdmin(),
  (req: AdminRequest, res: Response) => {
    try {
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const severity = typeof req.query.severity === 'string' ? req.query.severity : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : undefined;

      let logs = db.getAuditLogs();
      if (category && category !== 'ALL') {
        logs = logs.filter((l) => l.category === category);
      }
      if (severity && severity !== 'ALL') {
        logs = logs.filter((l) => l.severity === severity);
      }
      if (search) {
        logs = logs.filter(
          (l) =>
            l.actor.toLowerCase().includes(search) ||
            l.action.toLowerCase().includes(search) ||
            l.details.toLowerCase().includes(search) ||
            l.targetId.toLowerCase().includes(search)
        );
      }

      res.json({ success: true, count: logs.length, logs: logs.slice(0, 150) });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/audit-logs', error);
    }
  }
);

// Ensure unknown /api/* paths always return structured JSON (never empty body or HTML)
apiRouter.use((_req: Request, res: Response) => {
  res.status(404).json({ success: false, error: 'API endpoint not found' });
});
