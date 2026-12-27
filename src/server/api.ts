import { Router, Request, Response, NextFunction } from 'express';
import { db } from './db';
import { pgStore } from './persistence/postgresStore';
import { isDurablePersistenceActive } from './persistence/runtime';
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
  revokeAdminTokenAsync,
  revokeOtherAdminSessions,
  revokeOtherAdminSessionsAsync,
  sanitizeCustomerProfileUpdates,
  verifyAdminToken,
  verifyAdminTokenAsync,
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
  adminProductCreateSchema,
  adminProductUpdateSchema,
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
  isLivePaymentGatewayVerified,
  isOrderAlreadyPaid,
  postgresWebhookIdempotency,
  verifyCurrencyMatch,
  webhookIdempotency,
} from './payment/idempotency';

const usePg = (): boolean => isDurablePersistenceActive();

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
  return async (req: AdminRequest, res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          error: 'Administrator authentication required. Please sign in to the Admin Control Centre.',
        });
      }

      const token = authHeader.substring(7).trim();
      const durable = usePg();
      const decoded = durable ? await verifyAdminTokenAsync(token) : verifyAdminToken(token);
      if (!decoded) {
        return res.status(401).json({
          success: false,
          error: 'Your administrator session has expired or was signed out. Please sign in again.',
        });
      }

      const staffList = durable ? await pgStore.getStaffMembers() : db.getStaffMembers();
      const staffMember = staffList.find((s) => s.id === decoded.staffId);
      if (!staffMember) {
        if (durable) {
          await revokeAdminTokenAsync(decoded.jti, 'staff_not_found');
        } else {
          revokeAdminToken(decoded.jti);
        }
        return res.status(401).json({
          success: false,
          error: 'Administrator authorization denied: staff record not found or deleted.',
        });
      }
      if (staffMember.status !== 'active') {
        if (durable) {
          await revokeAdminTokenAsync(decoded.jti, 'staff_inactive');
        } else {
          revokeAdminToken(decoded.jti);
        }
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
    } catch (error: unknown) {
      sendInternalError(res, 'requireAdmin', error);
    }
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

async function getOptionalAdminFromBearer(req: Request): Promise<AdminJwtPayload | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.substring(7).trim();
  const durable = usePg();
  const decoded = durable ? await verifyAdminTokenAsync(token) : verifyAdminToken(token);
  if (!decoded) return null;

  const staffList = durable ? await pgStore.getStaffMembers() : db.getStaffMembers();
  const staffMember = staffList.find((s) => s.id === decoded.staffId);
  if (!staffMember || staffMember.status !== 'active') {
    if (durable) {
      await revokeAdminTokenAsync(decoded.jti, 'staff_missing_or_inactive');
    } else {
      revokeAdminToken(decoded.jti);
    }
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

apiRouter.get('/products', async (req: Request, res: Response) => {
  try {
    const { category, subCategory, search, minPrice, maxPrice, brand, sort } = req.query;
    const filters = {
      category: category as string,
      subCategory: subCategory as string,
      search: search as string,
      brand: brand as string,
      minPriceCents: minPrice ? Number(minPrice) : undefined,
      maxPriceCents: maxPrice ? Number(maxPrice) : undefined,
      sort: sort as 'price_asc' | 'price_desc' | 'newest',
      onlyActive: true,
    };

    const products = usePg() ? await pgStore.getProducts(filters) : db.getProducts(filters);
    res.json({ success: true, count: products.length, products });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /products', error);
  }
});

apiRouter.get('/products/:slug', async (req: Request, res: Response) => {
  try {
    const product = usePg() ? await pgStore.getProductBySlug(req.params.slug) : db.getProductBySlug(req.params.slug);
    if (!product) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }
    res.json({ success: true, product });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /products/:slug', error);
  }
});

// ---- Cart Validation ----

apiRouter.post('/cart/validate', async (req: Request, res: Response) => {
  try {
    const parsed = cartValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { items, discountCode, shippingMethodId } = parsed.data;
    const durable = usePg();

    const validatedItems = [];
    let hasStockIssue = false;

    for (const item of items) {
      const product = durable ? await pgStore.getProductById(item.productId) : db.getProductById(item.productId);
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

    const coupon = discountCode
      ? durable
        ? await pgStore.getCoupon(discountCode)
        : db.getCoupon(discountCode)
      : null;
    const shippingMethods = durable ? await pgStore.getShippingMethods() : db.getShippingMethods();
    const selectedShipping = shippingMethods.find((s) => s.id === shippingMethodId) || shippingMethods[0];
    const settings = durable ? await pgStore.getSettings() : db.getSettings();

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

apiRouter.post('/cart/sync', apiRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = cartSyncSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const ctx = getRequesterContext(req);
    const durable = usePg();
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

    let verifiedEmail: string | undefined = ctx.authenticatedEmail;
    if (!verifiedEmail && customerEmail) {
      const existingOwner = durable
        ? await pgStore.getCustomerByEmail(customerEmail)
        : db.getCustomerByEmail(customerEmail);
      if (existingOwner) {
        return res.status(403).json({
          success: false,
          error: 'Authentication required to sync cart with a registered customer email.',
        });
      }
      verifiedEmail = customerEmail;
    }

    const syncParams = {
      sessionId,
      items,
      discountCode: discountCode || undefined,
      customerId: verifiedCustomerId,
      customerEmail: verifiedEmail,
      customerName,
      customerPhone,
    };

    const result = durable ? await pgStore.syncCartSession(syncParams) : db.syncCartSession(syncParams);
    res.json(result);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Invalid cart sync payload';
    res.status(400).json({ success: false, error: msg });
  }
});

apiRouter.post('/cart/abandon', apiRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = cartAbandonSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const ctx = getRequesterContext(req);
    const durable = usePg();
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
      const existingOwner = durable
        ? await pgStore.getCustomerByEmail(customerEmail)
        : db.getCustomerByEmail(customerEmail);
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

    const abandonParams = {
      sessionId,
      customerId: verifiedCustomerId,
      customerEmail: verifiedEmail,
      reason,
    };

    const result = durable
      ? await pgStore.markCartAbandonedNow(abandonParams)
      : db.markCartAbandonedNow(abandonParams);

    res.json({ success: true, captured: result.success, cart: result.cart });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /cart/abandon', error);
  }
});

apiRouter.get('/cart/abandoned', apiRateLimiter, async (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    const queryCustomerId = typeof req.query.customerId === 'string' ? req.query.customerId.trim() : undefined;
    const queryEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : undefined;
    const includeActive = req.query.includeActive === 'true';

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

    const queryParams = { customerId, email, sessionId, includeActive };
    const carts = usePg()
      ? await pgStore.getAbandonedCartsForOwner(queryParams)
      : db.getAbandonedCartsForOwner(queryParams);

    res.json({ success: true, count: carts.length, carts });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /cart/abandoned', error);
  }
});

apiRouter.get('/cart/recover/:token', apiRateLimiter, async (req: Request, res: Response) => {
  try {
    const result = usePg()
      ? await pgStore.getAbandonedCartByRecoveryToken(req.params.token)
      : db.getAbandonedCartByRecoveryToken(req.params.token);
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

apiRouter.post('/cart/abandoned/:id/remind', emailFormRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = cartReminderSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const ctx = getRequesterContext(req);
    const { overrideEmail } = parsed.data;

    const params = {
      cartId: req.params.id,
      authenticatedCustomerId: ctx.authenticatedCustomerId,
      authenticatedEmail: ctx.authenticatedEmail,
      sessionId: ctx.sessionId,
      overrideEmail,
    };

    const result = usePg() ? await pgStore.sendRecoveryReminder(params) : db.sendRecoveryReminder(params);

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

apiRouter.delete('/cart/abandoned/:id', apiRateLimiter, async (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    const params = {
      cartId: req.params.id,
      authenticatedCustomerId: ctx.authenticatedCustomerId,
      authenticatedEmail: ctx.authenticatedEmail,
      sessionId: ctx.sessionId,
    };
    const result = usePg() ? await pgStore.dismissAbandonedCart(params) : db.dismissAbandonedCart(params);

    if (!result.success) {
      return res.status(result.statusCode || 400).json({ success: false, error: result.error });
    }

    res.json({ success: true, message: 'Saved cart dismissed successfully.' });
  } catch (error: unknown) {
    sendInternalError(res, 'DELETE /cart/abandoned/:id', error);
  }
});

// ---- Checkout & Stock Reservation ----

apiRouter.post('/checkout/reserve', checkoutRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = reserveStockSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { items, sessionId } = parsed.data;

    const reservation = usePg()
      ? await pgStore.reserveStock({ items, sessionId })
      : db.reserveStock({ items, sessionId });
    if (!reservation.success) {
      return res.status(409).json({ success: false, error: reservation.error });
    }

    res.json({ success: true, reservationIds: reservation.reservationIds });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /checkout/reserve', error);
  }
});

apiRouter.post('/checkout/create-order', checkoutRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { items, shippingAddress, shippingMethodId, paymentMethod, discountCode, sessionId } = parsed.data;
    const durable = usePg();

    // Derive customer identity strictly from verified Bearer JWT (never trust req.body.customerId)
    const ctx = getRequesterContext(req);
    const customerId = ctx.authenticatedCustomerId;
    if (!customerId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required: Please sign in with a verified session to place an order.',
      });
    }

    const customerAccount = durable ? await pgStore.getCustomerById(customerId) : db.getCustomerById(customerId);
    if (!customerAccount) {
      return res.status(401).json({
        success: false,
        error: 'Valid customer account required. Please sign in or register before checking out.',
      });
    }

    if (customerAccount.emailVerified === false) {
      return res.status(403).json({
        success: false,
        error: 'Email confirmation required: Please confirm your email address with your 6-digit code before completing checkout.',
      });
    }

    if (customerAccount.status === 'blocked') {
      const log = {
        actor: customerAccount.email,
        role: 'customer',
        action: 'PAYMENT_BLOCKED_ATTEMPT',
        targetType: 'PAYMENT',
        targetId: customerAccount.id,
        category: 'payment_failure' as const,
        severity: 'critical' as const,
        details: `Blocked account ${customerAccount.email} attempted order creation. Action halted by security policy.`,
      };
      if (durable) await pgStore.recordAuditLog(log);
      else db.recordAuditLog(log);

      return res.status(403).json({
        success: false,
        error: 'Your customer account has been suspended by administration. Order creation is blocked.',
      });
    }
    if (customerAccount.status === 'restricted') {
      const log = {
        actor: customerAccount.email,
        role: 'customer',
        action: 'PAYMENT_RESTRICTED_ATTEMPT',
        targetType: 'PAYMENT',
        targetId: customerAccount.id,
        category: 'payment_failure' as const,
        severity: 'warning' as const,
        details: `Restricted account ${customerAccount.email} attempted checkout. Order creation denied. Policy reason: ${customerAccount.restrictionReason || 'Verification hold'}`,
      };
      if (durable) await pgStore.recordAuditLog(log);
      else db.recordAuditLog(log);

      return res.status(403).json({
        success: false,
        error: `Your account is currently restricted from placing new orders. Reason: ${customerAccount.restrictionReason || 'Administrative verification required. Contact support@mevotech.co.za.'}`,
      });
    }

    const itemSnapshots: OrderItemSnapshot[] = [];
    for (const item of items) {
      const product = durable ? await pgStore.getProductById(item.productId) : db.getProductById(item.productId);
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
      const taxCents = Math.round(totalItemCents - totalItemCents / 1.15);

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

    const coupon = discountCode
      ? durable
        ? await pgStore.getCoupon(discountCode)
        : db.getCoupon(discountCode)
      : null;
    const shippingMethods = durable ? await pgStore.getShippingMethods() : db.getShippingMethods();
    const shippingMethod = shippingMethods.find((s) => s.id === shippingMethodId) || shippingMethods[0];
    const settings = durable ? await pgStore.getSettings() : db.getSettings();

    const totals = calculateCartTotals({
      items: itemSnapshots.map((i) => ({ priceCents: i.unitPriceCents, quantity: i.quantity })),
      discount: coupon,
      shippingMethod,
      freeShippingThresholdCents: settings.freeShippingThresholdCents,
    });

    const reference = generateOrderReference();
    const now = new Date().toISOString();

    const order: Order = {
      id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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

    const reserveItems = itemSnapshots.map((i) => ({
      productId: i.productId,
      variantId: i.variantId,
      quantity: i.quantity,
    }));

    if (durable) {
      const txResult = await pgStore.createOrderWithReservationTx({
        order,
        reserveItems,
        sessionId,
      });
      if (!txResult.success || !txResult.order) {
        return res.status(409).json({ success: false, error: txResult.error || 'Insufficient stock to reserve order.' });
      }
      return res.json({ success: true, order: txResult.order });
    }

    const reservation = db.reserveStock({
      items: reserveItems,
      sessionId: sessionId || reference,
      orderReference: reference,
    });
    if (!reservation.success) {
      return res.status(409).json({ success: false, error: reservation.error });
    }

    db.createOrder(order, sessionId);
    res.json({ success: true, order });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /checkout/create-order', error);
  }
});

// ---- Payments Gateway Initiation & Webhooks ----

apiRouter.post('/payments/initiate', checkoutRateLimiter, async (req: Request, res: Response) => {
  try {
    const durable = usePg();
    const rawProviderId =
      typeof req.body?.providerId === 'string' && VALID_PAYMENT_PROVIDERS.has(req.body.providerId as PaymentProvider)
        ? (req.body.providerId as PaymentProvider)
        : undefined;

    if (
      isProductionMode() &&
      (!durable || !postgresWebhookIdempotency.isDurable || !isLivePaymentGatewayVerified(rawProviderId))
    ) {
      return res.status(503).json({
        success: false,
        error:
          'Live payment processing is disabled until a durable webhook idempotency store, persistent order ledger, and verified live gateway credentials are active.',
      });
    }

    const parsed = initiatePaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { orderReference, providerId } = parsed.data;
    const order = durable ? await pgStore.getOrderByReference(orderReference) : db.getOrderByReference(orderReference);

    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const admin = await getOptionalAdminFromBearer(req);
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

    if (durable) {
      await pgStore.addPaymentAttempt(order.reference, paymentAttempt);
    } else {
      db.addPaymentAttempt(order.reference, paymentAttempt);
    }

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

    const durable = usePg();

    if (
      isProductionMode() &&
      (!durable || !postgresWebhookIdempotency.isDurable || !isLivePaymentGatewayVerified(providerId))
    ) {
      const blockedLog = {
        actor: `${providerId.toUpperCase()} Webhook`,
        role: 'system',
        action: 'PAYMENT_BLOCKED_NO_DURABLE_STORE',
        targetType: 'PAYMENT',
        targetId: providerId,
        category: 'payment_failure' as const,
        severity: 'critical' as const,
        details: `Rejected live webhook for ${providerId}: durable idempotency store or verified live gateway configuration is not active.`,
      };
      if (durable) await pgStore.recordAuditLog(blockedLog);
      else db.recordAuditLog(blockedLog);

      return res.status(503).json({
        success: false,
        error:
          'Live payment webhook processing is disabled until durable persistence and verified live gateway credentials are active.',
      });
    }

    const provider = getPaymentProvider(providerId);
    const rawBody = (req as Request & { rawBody?: string }).rawBody;

    const verification = await provider.verifyWebhook(
      req.headers as Record<string, string>,
      rawBody ?? req.body
    );

    if (!verification.isValid || !verification.signatureVerified) {
      const sigLog = {
        actor: `${providerId.toUpperCase()} Webhook`,
        role: 'system',
        action: 'PAYMENT_SIGNATURE_TAMPERED',
        targetType: 'PAYMENT',
        targetId: providerId,
        category: 'payment_failure' as const,
        severity: 'critical' as const,
        details: `Rejected webhook for ${providerId}: ${verification.error || 'Invalid signature or untrusted payload.'}`,
      };
      if (durable) await pgStore.recordAuditLog(sigLog);
      else db.recordAuditLog(sigLog);

      return res.status(400).json({
        success: false,
        error: verification.error || 'Invalid signature or untrusted payload',
      });
    }

    const order = durable
      ? await pgStore.getOrderByReference(verification.orderReference)
      : db.getOrderByReference(verification.orderReference);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const idempotencyKey = (durable ? postgresWebhookIdempotency : webhookIdempotency).buildKey({
      provider: providerId,
      providerTransactionId: verification.providerTransactionId,
      status: verification.status,
      orderReference: order.reference,
    });
    const claimMeta = {
      provider: providerId,
      orderReference: order.reference,
      providerTransactionId: verification.providerTransactionId,
      outcomeStatus: verification.status,
    };
    const claim = durable
      ? await postgresWebhookIdempotency.claimAsync(idempotencyKey, claimMeta)
      : webhookIdempotency.claim(idempotencyKey, claimMeta);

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
      if (!verifyCurrencyMatch(order.currency, verification.currency)) {
        const currencyNote = `Payment currency mismatch! Expected ${order.currency}, received ${verification.currency}. Txn ${verification.providerTransactionId}`;
        const currencyAudit = {
          actor: `${providerId.toUpperCase()} Webhook`,
          role: 'system',
          action: 'PAYMENT_CURRENCY_MISMATCH',
          targetType: 'PAYMENT',
          targetId: order.reference,
          category: 'payment_failure' as const,
          severity: 'critical' as const,
          details: `Currency mismatch for ${order.reference}! Expected ${order.currency}, received ${verification.currency}`,
        };

        if (durable) {
          await pgStore.processWebhookTransitionTx({
            reference: order.reference,
            nextStatus: 'FULFILMENT_ON_HOLD',
            note: currencyNote,
            updatedBy: `${providerId.toUpperCase()} Webhook`,
            auditLog: currencyAudit,
          });
        } else {
          db.recordAuditLog(currencyAudit);
          db.updateOrderStatus(order.reference, 'FULFILMENT_ON_HOLD', currencyNote, `${providerId.toUpperCase()} Webhook`);
        }
        return res.status(400).json({ success: false, error: 'Payment currency mismatch' });
      }

      const amountCheck = verifyPaymentAmount({
        expectedCents: order.totalCents,
        receivedCents: verification.amountCents,
      });

      if (verification.status === 'SUCCESSFUL') {
        if (!amountCheck.isValid) {
          const amountNote = `Payment amount mismatch! Expected R ${(order.totalCents / 100).toFixed(2)}, received R ${(verification.amountCents / 100).toFixed(2)}. Transaction ${verification.providerTransactionId}`;
          const amountAudit = {
            actor: `${providerId.toUpperCase()} Webhook`,
            role: 'system',
            action: 'PAYMENT_AMOUNT_MISMATCH',
            targetType: 'PAYMENT',
            targetId: order.reference,
            category: 'payment_failure' as const,
            severity: 'critical' as const,
            details: `Amount mismatch detected for ${order.reference}! Expected R ${(order.totalCents / 100).toFixed(2)}, received R ${(verification.amountCents / 100).toFixed(2)}`,
          };
          if (durable) {
            await pgStore.processWebhookTransitionTx({
              reference: order.reference,
              nextStatus: 'FULFILMENT_ON_HOLD',
              note: amountNote,
              updatedBy: `${providerId.toUpperCase()} Webhook`,
              auditLog: amountAudit,
            });
          } else {
            db.recordAuditLog(amountAudit);
            db.updateOrderStatus(order.reference, 'FULFILMENT_ON_HOLD', amountNote, `${providerId.toUpperCase()} Webhook`);
          }
          return res.status(400).json({ success: false, error: 'Payment amount mismatch' });
        }

        if (isOrderAlreadyPaid(order)) {
          committed = durable
            ? await postgresWebhookIdempotency.commitAsync(idempotencyKey, claim.claimToken)
            : webhookIdempotency.commit(idempotencyKey, claim.claimToken);
          return res.status(200).json({
            success: true,
            duplicate: true,
            message: 'Order payment was already verified.',
          });
        }

        const now = new Date().toISOString();
        const attempt: PaymentAttempt = {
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
        };

        if (durable) {
          const transition = await pgStore.processWebhookTransitionTx({
            reference: order.reference,
            nextStatus: 'PAID',
            note: `Payment verified via ${provider.name}. Gateway Trans ID: ${verification.providerTransactionId}`,
            updatedBy: `${providerId.toUpperCase()} Webhook`,
            paymentAttempt: attempt,
          });
          if (!transition.success) {
            return res.status(409).json({ success: false, error: transition.error });
          }
          committed = await postgresWebhookIdempotency.commitAsync(idempotencyKey, claim.claimToken);
        } else {
          const transition = db.updateOrderStatus(
            order.reference,
            'PAID',
            `Payment verified via ${provider.name}. Gateway Trans ID: ${verification.providerTransactionId}`,
            `${providerId.toUpperCase()} Webhook`
          );
          if (!transition.success) {
            return res.status(409).json({ success: false, error: transition.error });
          }
          db.addPaymentAttempt(order.reference, attempt);
          committed = webhookIdempotency.commit(idempotencyKey, claim.claimToken);
        }
      } else if (verification.status === 'FAILED') {
        const now = new Date().toISOString();
        const attempt: PaymentAttempt = {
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
        };
        const failAudit = {
          actor: `${providerId.toUpperCase()} Gateway`,
          role: 'system',
          action: 'PAYMENT_ATTEMPT_FAILED',
          targetType: 'PAYMENT',
          targetId: order.reference,
          category: 'payment_failure' as const,
          severity: 'warning' as const,
          details: `Payment attempt failed on ${provider.name} for order ${order.reference}. Transaction ID: ${verification.providerTransactionId || 'N/A'}`,
        };

        if (durable) {
          if (!isOrderAlreadyPaid(order)) {
            const transition = await pgStore.processWebhookTransitionTx({
              reference: order.reference,
              nextStatus: 'PAYMENT_FAILED',
              note: `Payment attempt failed on ${provider.name}. Transaction ID: ${verification.providerTransactionId}`,
              updatedBy: `${providerId.toUpperCase()} Webhook`,
              paymentAttempt: attempt,
              auditLog: failAudit,
            });
            if (!transition.success) {
              return res.status(409).json({ success: false, error: transition.error });
            }
          } else {
            await pgStore.addPaymentAttempt(order.reference, attempt);
            await pgStore.recordAuditLog(failAudit);
          }
          committed = await postgresWebhookIdempotency.commitAsync(idempotencyKey, claim.claimToken);
        } else {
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
          db.addPaymentAttempt(order.reference, attempt);
          db.recordAuditLog(failAudit);
          committed = webhookIdempotency.commit(idempotencyKey, claim.claimToken);
        }
      } else if (verification.status === 'CANCELLED') {
        if (durable) {
          if (!isOrderAlreadyPaid(order)) {
            const transition = await pgStore.processWebhookTransitionTx({
              reference: order.reference,
              nextStatus: 'PAYMENT_CANCELLED',
              note: `Customer cancelled payment on ${provider.name}`,
              updatedBy: `${providerId.toUpperCase()} Webhook`,
            });
            if (!transition.success) {
              return res.status(409).json({ success: false, error: transition.error });
            }
          }
          committed = await postgresWebhookIdempotency.commitAsync(idempotencyKey, claim.claimToken);
        } else {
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
        if (durable) {
          await postgresWebhookIdempotency.releaseAsync(idempotencyKey, claim.claimToken);
        } else {
          webhookIdempotency.release(idempotencyKey, claim.claimToken);
        }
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
    const durable = usePg();
    const { orderReference, outcome, provider } = parsed.data;
    const order = durable ? await pgStore.getOrderByReference(orderReference) : db.getOrderByReference(orderReference);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const admin = await getOptionalAdminFromBearer(req);
    const ctx = getRequesterContext(req);
    if (!admin && !ctx.authenticatedCustomerId) {
      return res.status(401).json({ success: false, error: 'Authentication required for sandbox simulation.' });
    }
    if (!admin && !verifyCustomerOwnership(req, order.customerId, order.customerEmail)) {
      return res.status(403).json({ success: false, error: 'Access denied: Order ownership mismatch.' });
    }

    const providerName = provider || order.paymentMethod;

    if (outcome === 'SUCCESS') {
      const note = `[SANDBOX SIMULATED] Payment marked complete via ${providerName.toUpperCase()} (non-production preview only).`;
      if (durable) await pgStore.updateOrderStatus(order.reference, 'PAID', note, 'Sandbox Payment Simulator');
      else db.updateOrderStatus(order.reference, 'PAID', note, 'Sandbox Payment Simulator');
    } else if (outcome === 'FAIL') {
      const failLog = {
        actor: 'Payment Sandbox Simulator',
        role: 'system',
        action: 'PAYMENT_ATTEMPT_FAILED',
        targetType: 'PAYMENT',
        targetId: order.reference,
        category: 'payment_failure' as const,
        severity: 'warning' as const,
        details: `[SANDBOX SIMULATED] Payment failure for order ${order.reference} via ${providerName.toUpperCase()}`,
      };
      const failNote = `[SANDBOX SIMULATED] Payment failure via ${providerName.toUpperCase()}.`;
      if (durable) {
        await pgStore.processWebhookTransitionTx({
          reference: order.reference,
          nextStatus: 'PAYMENT_FAILED',
          note: failNote,
          updatedBy: 'Sandbox Payment Simulator',
          auditLog: failLog,
        });
      } else {
        db.recordAuditLog(failLog);
        db.updateOrderStatus(order.reference, 'PAYMENT_FAILED', failNote, 'Sandbox Payment Simulator');
      }
    } else if (outcome === 'CANCEL') {
      const cancelNote = '[SANDBOX SIMULATED] Customer cancelled payment.';
      if (durable) {
        await pgStore.updateOrderStatus(order.reference, 'PAYMENT_CANCELLED', cancelNote, 'Sandbox Payment Simulator');
      } else {
        db.updateOrderStatus(order.reference, 'PAYMENT_CANCELLED', cancelNote, 'Sandbox Payment Simulator');
      }
    }

    const updatedOrder = durable
      ? await pgStore.getOrderByReference(orderReference)
      : db.getOrderByReference(orderReference);
    res.json({ success: true, simulated: true, order: updatedOrder });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /payments/simulate-webhook', error);
  }
});

// ---- Orders Lookup & Details ----

apiRouter.get('/orders/:reference', async (req: Request, res: Response) => {
  try {
    const order = usePg()
      ? await pgStore.getOrderByReference(req.params.reference)
      : db.getOrderByReference(req.params.reference);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const admin = await getOptionalAdminFromBearer(req);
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

apiRouter.post('/orders/lookup', emailFormRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = orderLookupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { reference, email } = parsed.data;
    const cleanRef = reference.trim().toUpperCase();

    const order = usePg() ? await pgStore.getOrderByReference(cleanRef) : db.getOrderByReference(cleanRef);
    if (!order || order.customerEmail.toLowerCase() !== email.trim().toLowerCase()) {
      return res.status(404).json({ success: false, error: 'No matching order found for this email and reference.' });
    }

    res.json({ success: true, order });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /orders/lookup', error);
  }
});

// ---- Store Information & Settings ----

apiRouter.get('/store/settings', async (_req: Request, res: Response) => {
  try {
    const durable = usePg();
    const settings = durable ? await pgStore.getSettings() : db.getSettings();
    const shippingMethods = durable ? await pgStore.getShippingMethods() : db.getShippingMethods();
    res.json({ success: true, settings, shippingMethods });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /store/settings', error);
  }
});

apiRouter.post('/coupons/validate', async (req: Request, res: Response) => {
  try {
    const parsed = couponValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { code } = parsed.data;

    const coupon = usePg() ? await pgStore.getCoupon(code) : db.getCoupon(code);
    if (!coupon || !coupon.isActive) {
      return res.status(404).json({ success: false, error: 'Invalid or expired coupon code' });
    }

    res.json({ success: true, coupon });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /coupons/validate', error);
  }
});

apiRouter.get('/coupons/active', async (_req: Request, res: Response) => {
  try {
    const activeCoupons = usePg() ? await pgStore.getActiveCoupons() : db.getActiveCoupons();
    res.json({ success: true, coupons: activeCoupons });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /coupons/active', error);
  }
});

// ---- Promotional Banners & Seasonal Sales ----

apiRouter.get('/promotions/active', async (_req: Request, res: Response) => {
  try {
    const banners = usePg() ? await pgStore.getActivePromotionalBanners() : db.getActivePromotionalBanners();
    res.json({ success: true, banners });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /promotions/active', error);
  }
});

// ---- Personalization & Targeted Software/Support Ad Engine ----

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

apiRouter.post('/personalization/track', apiRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = personalizationTrackSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { type, productId, category, brand, searchQuery, couponCode, adOfferId } = parsed.data;

    const verified = getVerifiedCustomerFromBearer(req);
    const params = {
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
    };

    const event = usePg() ? await pgStore.recordBehaviorEvent(params) : db.recordBehaviorEvent(params);
    res.status(201).json({ success: true, eventId: event.id });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /personalization/track', error);
  }
});

apiRouter.get('/personalization/experience', apiRateLimiter, async (req: Request, res: Response) => {
  try {
    const verified = getVerifiedCustomerFromBearer(req);
    const contextCategory =
      typeof req.query.contextCategory === 'string' && req.query.contextCategory.trim() !== ''
        ? req.query.contextCategory.trim()
        : undefined;

    const params = {
      customerId: verified.customerId,
      customerEmail: verified.customerEmail,
      sessionId: verified.sessionId,
      contextCategory,
    };

    const experience = usePg()
      ? await pgStore.getPersonalizedExperience(params)
      : db.getPersonalizedExperience(params);

    res.json({ success: true, experience });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /personalization/experience', error);
  }
});

// ---- Customer Accounts & Portal API ----

apiRouter.post('/customer/register', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = customerRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { name, email, password, phone, address } = parsed.data;

    const result = usePg()
      ? await pgStore.registerCustomer({ name, email, password, phone, address })
      : db.registerCustomer({ name, email, password, phone, address });
    if (!result.success) {
      return res.status(400).json(result);
    }

    if (isProductionMode()) {
      const { verificationCode: _otp, ...publicResult } = result;
      return res.json(publicResult);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/register', error);
  }
});

apiRouter.post('/customer/verify-email', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = verifyEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email, code } = parsed.data;

    const result = usePg()
      ? await pgStore.verifyCustomerEmail(email, code)
      : db.verifyCustomerEmail(email, code);
    if (!result.success) {
      return res.status(400).json(result);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/verify-email', error);
  }
});

apiRouter.post('/customer/resend-code', emailFormRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = resendCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email } = parsed.data;

    const result = usePg()
      ? await pgStore.resendVerificationCode(email)
      : db.resendVerificationCode(email);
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

apiRouter.post('/customer/login', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = customerLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email, password } = parsed.data;

    const result = usePg()
      ? await pgStore.authenticateCustomer(email, password)
      : db.authenticateCustomer(email, password);
    if (!result.success) {
      return res.status(401).json(result);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/login', error);
  }
});

// Social Login / Registration (Google & Facebook SSO)
apiRouter.post('/customer/social-login', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = socialLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { provider, email, name, avatar, phone } = parsed.data;

    if (isProductionMode()) {
      return res.status(403).json({
        success: false,
        error:
          'Direct unverified social-login claims are disabled in this environment. Sign in with email/password or a server-verified OAuth ID token.',
      });
    }

    const socialParams = {
      provider,
      email,
      name: name || (provider === 'google' ? 'Google Customer' : 'Facebook Customer'),
      avatar,
      phone,
    };

    const result = usePg()
      ? await pgStore.socialLoginCustomer(socialParams)
      : db.socialLoginCustomer(socialParams);

    if (!result.success) {
      return res.status(403).json(result);
    }

    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/social-login', error);
  }
});

apiRouter.get('/customer/me', async (req: Request, res: Response) => {
  try {
    const ctx = getRequesterContext(req);
    if (!ctx.authenticatedCustomerId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required: Please sign in with a valid customer session.',
      });
    }

    const customer = usePg()
      ? await pgStore.getCustomerById(ctx.authenticatedCustomerId)
      : db.getCustomerById(ctx.authenticatedCustomerId);
    if (!customer) {
      return res.status(404).json({ success: false, error: 'Customer account not found' });
    }

    res.json({ success: true, customer });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /customer/me', error);
  }
});

// POPIA Section 14 Customer Data Portability Export
apiRouter.get('/customer/export-data', async (req: Request, res: Response) => {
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

    const exportResult = usePg()
      ? await pgStore.exportCustomerData(requestedCustomerId)
      : db.exportCustomerData(requestedCustomerId);
    if (!exportResult.success) {
      return res.status(404).json(exportResult);
    }

    res.json(exportResult);
  } catch (error: unknown) {
    sendInternalError(res, 'GET /customer/export-data', error);
  }
});

// POPIA Section 14 Right to be Forgotten (Account Deletion & Data Purge)
apiRouter.post('/customer/delete-account', async (req: Request, res: Response) => {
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

    const deleteResult = usePg()
      ? await pgStore.deleteCustomerAccount(targetCustomerId)
      : db.deleteCustomerAccount(targetCustomerId);
    if (!deleteResult.success) {
      return res.status(404).json(deleteResult);
    }

    res.json(deleteResult);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/delete-account', error);
  }
});

apiRouter.put('/customer/profile', async (req: Request, res: Response) => {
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
    const result = usePg()
      ? await pgStore.updateCustomerProfile(targetCustomerId, safeUpdates)
      : db.updateCustomerProfile(targetCustomerId, safeUpdates);
    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'PUT /customer/profile', error);
  }
});

apiRouter.post('/customer/favourites/toggle', async (req: Request, res: Response) => {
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

    const favourites = usePg()
      ? await pgStore.toggleCustomerFavourite(targetCustomerId, parsed.data.productId)
      : db.toggleCustomerFavourite(targetCustomerId, parsed.data.productId);
    res.json({ success: true, favourites });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /customer/favourites/toggle', error);
  }
});

apiRouter.get('/customer/orders', async (req: Request, res: Response) => {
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

    const orders = usePg()
      ? await pgStore.getCustomerOrders(ctx.authenticatedCustomerId)
      : db.getCustomerOrders(ctx.authenticatedCustomerId);
    res.json({ success: true, count: orders.length, orders });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /customer/orders', error);
  }
});

// ---- Product Reviews API ----

apiRouter.get('/products/:id/reviews', async (req: Request, res: Response) => {
  try {
    const reviews = usePg()
      ? await pgStore.getReviewsForProduct(req.params.id)
      : db.getReviewsForProduct(req.params.id);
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

apiRouter.post('/products/:id/reviews', apiRateLimiter, async (req: Request, res: Response) => {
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
    const reviewParams = {
      productId: req.params.id,
      userId: ctx.authenticatedCustomerId,
      authorName,
      rating,
      title,
      comment,
      customerEmail: ctx.authenticatedEmail,
    };

    const result = usePg() ? await pgStore.addReview(reviewParams) : db.addReview(reviewParams);
    res.json(result);
  } catch (error: unknown) {
    sendInternalError(res, 'POST /products/:id/reviews', error);
  }
});

// ---- Price Drop Alert Subscriptions API (Email Rate Limited) ----

apiRouter.post('/products/:productId/price-alerts', emailFormRateLimiter, async (req: Request, res: Response) => {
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
    const params = {
      productId,
      email,
      targetType,
      customTargetPriceCents,
      customerId: ctx.authenticatedCustomerId,
    };

    const result = usePg() ? await pgStore.createPriceAlert(params) : db.createPriceAlert(params);
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ success: false, error: error.message });
  }
});

apiRouter.get('/price-alerts', async (req: Request, res: Response) => {
  try {
    const admin = await getOptionalAdminFromBearer(req);
    const ctx = getRequesterContext(req);
    const durable = usePg();

    if (admin) {
      const email = req.query.email as string | undefined;
      const alerts = email
        ? durable
          ? await pgStore.getPriceAlertsByEmail(email)
          : db.getPriceAlertsByEmail(email)
        : durable
        ? await pgStore.getAllPriceAlerts()
        : db.getAllPriceAlerts();
      return res.json({ success: true, count: alerts.length, alerts });
    }

    if (!ctx.authenticatedCustomerId || !ctx.authenticatedEmail) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required to view price alerts.',
      });
    }

    const alerts = durable
      ? await pgStore.getPriceAlertsByEmail(ctx.authenticatedEmail)
      : db.getPriceAlertsByEmail(ctx.authenticatedEmail);
    res.json({ success: true, count: alerts.length, alerts });
  } catch (error: unknown) {
    sendInternalError(res, 'GET /price-alerts', error);
  }
});

// Principle 5: Strict JWT ownership check before delete (never accept raw ?email= bypass)
apiRouter.delete('/price-alerts/:id', async (req: Request, res: Response) => {
  try {
    const admin = await getOptionalAdminFromBearer(req);
    const ctx = getRequesterContext(req);
    const durable = usePg();

    if (!admin && !ctx.authenticatedCustomerId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required to cancel price alerts.',
      });
    }

    const allAlerts = durable ? await pgStore.getAllPriceAlerts() : db.getAllPriceAlerts();
    const alert = allAlerts.find((a) => a.id === req.params.id);
    if (!alert) {
      return res.status(404).json({ success: false, error: 'Price alert not found' });
    }

    if (!admin && !verifyCustomerOwnership(req, alert.customerId, alert.email)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: You can only delete your own price alerts (Ownership check enforced).',
      });
    }

    const success = durable
      ? await pgStore.cancelPriceAlert(req.params.id, alert.email)
      : db.cancelPriceAlert(req.params.id, alert.email);
    if (!success) {
      return res.status(404).json({ success: false, error: 'Alert not found or unauthorized' });
    }
    res.json({ success: true, message: 'Price alert cancelled successfully.' });
  } catch (error: unknown) {
    sendInternalError(res, 'DELETE /price-alerts/:id', error);
  }
});

// Principle 4: Rate-limit every form that sends email (Newsletter & Contact Form)
apiRouter.post('/newsletter/subscribe', emailFormRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = newsletterSubscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const cleanEmail = parsed.data.email.toLowerCase();
    const log = {
      actor: cleanEmail,
      role: 'guest',
      action: 'NEWSLETTER_SUBSCRIBE',
      targetType: 'MARKETING',
      targetId: cleanEmail,
      category: 'system' as const,
      severity: 'info' as const,
      details: `Newsletter subscription confirmed for ${cleanEmail}`,
    };

    if (usePg()) await pgStore.recordAuditLog(log);
    else db.recordAuditLog(log);

    res.json({ success: true, message: 'Subscribed to VIP Tech alerts successfully.' });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /newsletter/subscribe', error);
  }
});

apiRouter.post('/contact/send', emailFormRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = contactFormSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const durable = usePg();
    const { name, email, subject, message, orderReference } = parsed.data;
    const ticketParams = {
      customerName: name,
      customerEmail: email,
      subject: subject || 'General Storefront Inquiry',
      message,
      category: (orderReference ? 'order_delivery' : 'general') as 'order_delivery' | 'general',
      priority: 'medium' as const,
      orderReference,
    };

    const ticket = durable
      ? await pgStore.createSupportTicket(ticketParams)
      : db.createSupportTicket(ticketParams);

    const log = {
      actor: email.toLowerCase(),
      role: 'guest',
      action: 'CONTACT_FORM_SUBMISSION',
      targetType: 'SUPPORT',
      targetId: ticket.reference,
      category: 'system' as const,
      severity: 'info' as const,
      details: `Support ticket ${ticket.reference} created from ${name} (${email}): ${subject || 'General Inquiry'}`,
    };

    if (durable) await pgStore.recordAuditLog(log);
    else db.recordAuditLog(log);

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
  async (req: AdminRequest, res: Response) => {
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

      const result = usePg()
        ? await pgStore.simulatePriceDrop(productId, Math.round(newPriceCents))
        : db.simulatePriceDrop(productId, Math.round(newPriceCents));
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
apiRouter.get('/admin/auth/status', async (req: Request, res: Response) => {
  try {
    const durable = usePg();
    const meta = durable ? await pgStore.getAdminAuthStatusMeta() : db.getAdminAuthStatusMeta();
    let authenticated = false;
    let admin: any = null;

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7).trim();
      const decoded = durable ? await verifyAdminTokenAsync(token) : verifyAdminToken(token);
      if (decoded) {
        const staffList = durable ? await pgStore.getStaffMembers() : db.getStaffMembers();
        const staffMember = staffList.find((s) => s.id === decoded.staffId);
        if (staffMember && staffMember.status === 'active') {
          authenticated = true;
          admin = staffMember;
        } else if (durable) {
          await revokeAdminTokenAsync(decoded.jti, 'staff_missing_or_inactive');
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
apiRouter.post('/admin/auth/bootstrap', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = adminBootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email, name, password } = parsed.data;
    const result = usePg()
      ? await pgStore.claimInitialAdminAccess({ email, name, password })
      : db.claimInitialAdminAccess({ email, name, password });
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
apiRouter.post('/admin/auth/login', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = adminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
    }
    const { email, password } = parsed.data;
    const result = usePg()
      ? await pgStore.authenticateAdmin({ email: email || undefined, password })
      : db.authenticateAdmin({ email: email || undefined, password });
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
apiRouter.post('/admin/auth/logout', requireAdmin(), async (req: AdminRequest, res: Response) => {
  try {
    if (req.admin) {
      const durable = usePg();
      const logoutLog = {
        actor: req.admin.email,
        role: req.admin.role,
        action: 'ADMIN_LOGOUT',
        targetType: 'AUTH',
        targetId: req.admin.staffId,
        category: 'auth' as const,
        severity: 'info' as const,
        details: `Administrator ${req.admin.email} signed out cleanly and revoked active session token.`,
      };
      if (durable) {
        await revokeAdminTokenAsync(req.admin.jti, 'logout');
        await pgStore.recordAuditLog(logoutLog);
      } else {
        revokeAdminToken(req.admin.jti);
        db.recordAuditLog(logoutLog);
      }
    }
    res.json({ success: true, message: 'Signed out cleanly and invalidated admin session.' });
  } catch (error: unknown) {
    sendInternalError(res, 'POST /admin/auth/logout', error);
  }
});

// Dashboard KPIs, chart, recent orders, top products, system health, notifications
apiRouter.get('/admin/overview', apiRateLimiter, requireAdmin(), async (req: AdminRequest, res: Response) => {
  try {
    const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe : 'Last 30 Days';
    const overview = usePg() ? await pgStore.getAdminOverview(timeframe) : db.getAdminOverview(timeframe);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const orders = usePg()
        ? await pgStore.getAdminOrders({ status, search })
        : db.getAdminOrders({ status, search });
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminUpdateOrderSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { nextStatus, note, courierName, trackingNumber, trackingUrl } = parsed.data;
      const params = {
        reference: req.params.reference,
        nextStatus: nextStatus as OrderStatus | undefined,
        note,
        courierName,
        trackingNumber,
        trackingUrl,
        updatedBy: req.admin?.name || req.admin?.email || 'Admin',
      };
      const result = usePg() ? await pgStore.updateAdminOrder(params) : db.updateAdminOrder(params);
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
  async (_req: AdminRequest, res: Response) => {
    try {
      const products = usePg()
        ? await pgStore.getProducts({ onlyActive: false })
        : db.getProducts({ onlyActive: false });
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminProductCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const actor = req.admin?.name || req.admin?.email || 'Admin';
      const result = usePg()
        ? await pgStore.createAdminProduct(parsed.data, actor)
        : db.createAdminProduct(parsed.data, actor);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminProductUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const actor = req.admin?.name || req.admin?.email || 'Admin';
      const result = usePg()
        ? await pgStore.updateAdminProduct(req.params.id, parsed.data, actor)
        : db.updateAdminProduct(req.params.id, parsed.data, actor);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const actor = req.admin?.name || req.admin?.email || 'Admin';
      const result = usePg()
        ? await pgStore.duplicateAdminProduct(req.params.id, actor)
        : db.duplicateAdminProduct(req.params.id, actor);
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
  async (_req: AdminRequest, res: Response) => {
    try {
      const inventory = usePg() ? await pgStore.getAdminInventory() : db.getAdminInventory();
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminInventoryAdjustSchema.safeParse({
        ...req.body,
        quantityChange: Number(req.body?.quantityChange),
      });
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { quantityChange, type, reason, variantId } = parsed.data;
      const params = {
        productId: req.params.productId,
        variantId: variantId && variantId.trim() ? variantId.trim() : undefined,
        quantityChange,
        type,
        reason: reason || 'Manual depot adjustment',
        actor: req.admin?.name || req.admin?.email || 'Inventory Admin',
      };

      const result = usePg() ? await pgStore.adjustInventoryStock(params) : db.adjustInventoryStock(params);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const customers = usePg()
        ? await pgStore.getAdminCustomers({ status, search })
        : db.getAdminCustomers({ status, search });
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
  async (req: AdminRequest, res: Response) => {
    try {
      const dossier = usePg()
        ? await pgStore.getAdminCustomerDossier(req.params.id)
        : db.getAdminCustomerDossier(req.params.id);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminCustomerStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { status, reason } = parsed.data;
      const params = {
        customerId: req.params.id,
        status,
        reason,
        actor: req.admin?.email || 'Admin',
      };
      const result = usePg()
        ? await pgStore.updateCustomerAccountStatus(params)
        : db.updateCustomerAccountStatus(params);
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
  async (_req: AdminRequest, res: Response) => {
    try {
      const payments = usePg() ? await pgStore.getAdminPaymentsSummary() : db.getAdminPaymentsSummary();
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminReconcileSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const durable = usePg();
      const { action, note, externalReference, manualRefundConfirmed } = parsed.data;
      const order = durable
        ? await pgStore.getOrderByReference(req.params.reference)
        : db.getOrderByReference(req.params.reference);
      if (!order) {
        return res.status(404).json({ success: false, error: `Order ${req.params.reference} not found.` });
      }
      const actor = req.admin?.name || req.admin?.email || 'Admin Finance';

      if (action === 'reconcile_paid') {
        if (order.status === 'PAYMENT_FAILED' || order.status === 'PAYMENT_CANCELLED' || order.status === 'PAYMENT_EXPIRED') {
          const step1Params = {
            reference: order.reference,
            nextStatus: 'PENDING_PAYMENT' as OrderStatus,
            note: 'Payment session reopened for manual settlement reconciliation',
            updatedBy: actor,
          };
          const step1 = durable ? await pgStore.updateAdminOrder(step1Params) : db.updateAdminOrder(step1Params);
          if (!step1.success) {
            return res.status(400).json({ success: false, error: step1.error });
          }
        }
        const targetStatus: OrderStatus = order.status === 'FULFILMENT_ON_HOLD' ? 'PROCESSING' : 'PAID';
        const refSuffix = externalReference ? ` (Ref: ${externalReference})` : '';
        const step2Params = {
          reference: order.reference,
          nextStatus: targetStatus,
          note: note || `Payment manually reconciled & confirmed by ${actor}${refSuffix}`,
          updatedBy: actor,
        };
        const result = durable ? await pgStore.updateAdminOrder(step2Params) : db.updateAdminOrder(step2Params);
        if (!result.success) {
          return res.status(400).json({ success: false, error: result.error });
        }
        return res.json({ success: true, order: result.order });
      }

      if (action === 'mark_refund_pending') {
        const params = {
          reference: order.reference,
          nextStatus: 'REFUND_PENDING' as OrderStatus,
          note:
            note ||
            `Refund requested by ${actor}. Awaiting manual settlement in payment provider merchant portal.`,
          updatedBy: actor,
        };
        const result = durable ? await pgStore.updateAdminOrder(params) : db.updateAdminOrder(params);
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
        if (!manualRefundConfirmed || !externalReference) {
          return res.status(409).json({
            success: false,
            requiresManualPortalAction: true,
            error:
              'Automated gateway refunds are not enabled yet. Issue the refund in your payment provider merchant portal first, then resubmit with manualRefundConfirmed=true and the gateway externalReference.',
          });
        }

        if (order.status === 'PROCESSING' || order.status === 'SHIPPED') {
          const step1Params = {
            reference: order.reference,
            nextStatus: 'REFUND_PENDING' as OrderStatus,
            note: note || `Manual refund verification started by ${actor} (Ref: ${externalReference})`,
            updatedBy: actor,
          };
          const step1 = durable ? await pgStore.updateAdminOrder(step1Params) : db.updateAdminOrder(step1Params);
          if (!step1.success) {
            return res.status(400).json({ success: false, error: step1.error });
          }
        }
        const finalParams = {
          reference: order.reference,
          nextStatus: 'REFUNDED' as OrderStatus,
          note:
            note ||
            `Manual refund recorded as completed by ${actor}. External gateway ref: ${externalReference}`,
          updatedBy: actor,
        };
        const result = durable ? await pgStore.updateAdminOrder(finalParams) : db.updateAdminOrder(finalParams);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const priority = typeof req.query.priority === 'string' ? req.query.priority : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const tickets = usePg()
        ? await pgStore.getSupportTickets({ status, priority, search })
        : db.getSupportTickets({ status, priority, search });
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminCreateTicketSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { customerName, customerEmail, subject, message, category, priority, orderReference } = parsed.data;
      const params = {
        customerName,
        customerEmail,
        subject,
        message,
        category,
        priority,
        orderReference,
      };
      const ticket = usePg() ? await pgStore.createSupportTicket(params) : db.createSupportTicket(params);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminUpdateTicketSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { status, priority, assignedToId, replyMessage } = parsed.data;
      const params = {
        id: req.params.id,
        status,
        priority,
        assignedToId,
        replyMessage,
        actorName: req.admin?.name || req.admin?.email || 'Support Agent',
        actorRole: req.admin?.role || 'customer_support',
      };
      const result = usePg() ? await pgStore.updateSupportTicket(params) : db.updateSupportTicket(params);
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
  async (_req: AdminRequest, res: Response) => {
    try {
      const data = usePg() ? await pgStore.getAdminPromotions() : db.getAdminPromotions();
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminCouponSchema.safeParse({
        ...req.body,
        value: Number(req.body?.value),
        minOrderCents: req.body?.minOrderCents !== undefined ? Number(req.body.minOrderCents) : 0,
      });
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const actor = req.admin?.email || 'Admin';
      const result = usePg()
        ? await pgStore.createOrUpdateCoupon(parsed.data, actor)
        : db.createOrUpdateCoupon(parsed.data, actor);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const actor = req.admin?.email || 'Admin';
      const deleted = usePg()
        ? await pgStore.deleteCoupon(req.params.code, actor)
        : db.deleteCoupon(req.params.code, actor);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const actor = req.admin?.email || 'Admin';
      const result = usePg()
        ? await pgStore.updatePromotionalBanner(req.params.id, req.body || {}, actor)
        : db.updatePromotionalBanner(req.params.id, req.body || {}, actor);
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
  async (_req: AdminRequest, res: Response) => {
    try {
      const offers = usePg() ? await pgStore.getAdminThirdPartyAds() : db.getAdminThirdPartyAds();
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
  async (req: AdminRequest, res: Response) => {
    try {
      const actor = req.admin?.email || 'Admin';
      const result = usePg()
        ? await pgStore.saveThirdPartyAdOffer(req.body || {}, actor)
        : db.saveThirdPartyAdOffer(req.body || {}, actor);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const actor = req.admin?.email || 'Admin';
      const deleted = usePg()
        ? await pgStore.deleteThirdPartyAdOffer(req.params.id, actor)
        : db.deleteThirdPartyAdOffer(req.params.id, actor);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const rawType = typeof req.query.type === 'string' ? req.query.type : 'sales';
      const validTypes = ['sales', 'inventory', 'vat', 'abandoned_carts'] as const;
      const type = validTypes.includes(rawType as any) ? (rawType as any) : 'sales';
      const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe : undefined;
      const report = usePg()
        ? await pgStore.generateAdminReport({ type, timeframe })
        : db.generateAdminReport({ type, timeframe });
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
  async (req: AdminRequest, res: Response) => {
    try {
      const rawType = typeof req.query.type === 'string' ? req.query.type : 'sales';
      const validTypes = ['sales', 'inventory', 'vat', 'abandoned_carts'] as const;
      const type = validTypes.includes(rawType as any) ? (rawType as any) : 'sales';
      const report = usePg() ? await pgStore.generateAdminReport({ type }) : db.generateAdminReport({ type });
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
  async (_req: AdminRequest, res: Response) => {
    try {
      const settings = usePg() ? await pgStore.getSettings() : db.getSettings();
      res.json({ success: true, settings });
    } catch (error: unknown) {
      sendInternalError(res, 'GET /admin/settings', error);
    }
  }
);

apiRouter.put(
  '/admin/settings',
  apiRateLimiter,
  requireAdmin(['owner', 'admin']),
  async (req: AdminRequest, res: Response) => {
    try {
      const actor = req.admin?.email || 'Admin';
      const result = usePg()
        ? await pgStore.updateStoreSettings(req.body || {}, actor)
        : db.updateStoreSettings(req.body || {}, actor);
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
  async (_req: AdminRequest, res: Response) => {
    try {
      const staff = usePg() ? await pgStore.getStaffMembers() : db.getStaffMembers();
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminStaffCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { name, email, role, department, password } = parsed.data;
      const params = {
        name,
        email,
        role,
        department,
        password,
        actor: req.admin?.email || 'Admin',
      };
      const result = usePg() ? await pgStore.createStaffMember(params) : db.createStaffMember(params);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminStaffUpdateSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { role, status, department } = parsed.data;
      const params = {
        id: req.params.id,
        role,
        status,
        department,
        actingStaffId: req.admin?.staffId || '',
        actor: req.admin?.email || 'Admin',
      };
      const result = usePg() ? await pgStore.updateStaffMember(params) : db.updateStaffMember(params);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const params = {
        id: req.params.id,
        actingStaffId: req.admin?.staffId || '',
        actor: req.admin?.email || 'Admin',
      };
      const result = usePg() ? await pgStore.deleteStaffMember(params) : db.deleteStaffMember(params);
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
  async (_req: AdminRequest, res: Response) => {
    try {
      const posture = usePg() ? await pgStore.getAdminSecurityPosture() : db.getAdminSecurityPosture();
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
  async (req: AdminRequest, res: Response) => {
    try {
      const durable = usePg();
      const revokedCount = durable
        ? await revokeOtherAdminSessionsAsync(req.admin?.jti)
        : revokeOtherAdminSessions(req.admin?.jti);
      const log = {
        actor: req.admin?.email || 'Admin',
        role: req.admin?.role || 'owner',
        action: 'ADMIN_SESSIONS_REVOKED',
        targetType: 'SECURITY',
        targetId: 'all_other_sessions',
        category: 'security' as const,
        severity: 'warning' as const,
        details: `Revoked ${revokedCount} other active administrator session(s).`,
      };
      if (durable) await pgStore.recordAuditLog(log);
      else db.recordAuditLog(log);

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
  async (req: AdminRequest, res: Response) => {
    try {
      const parsed = adminChangePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      }
      const { currentPassword, newPassword } = parsed.data;
      const params = {
        staffId: req.admin?.staffId || 'staff_owner_1',
        currentPassword,
        newPassword,
      };
      const result = usePg() ? await pgStore.changeStaffPassword(params) : db.changeStaffPassword(params);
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
  async (req: AdminRequest, res: Response) => {
    try {
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const severity = typeof req.query.severity === 'string' ? req.query.severity : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : undefined;

      let logs = usePg() ? await pgStore.getAuditLogs() : db.getAuditLogs();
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
