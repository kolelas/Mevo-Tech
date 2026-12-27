import { z } from 'zod';
import {
  APPROVED_CATEGORY_NAMES,
  canonicalizeCategory,
  isValidCategory,
  isValidSubCategory,
  normalizeSubCategory,
} from '../data/categories';

const paymentProviderSchema = z.enum(['payfast', 'paystack', 'ozow', 'payflex', 'crypto']);

export const shippingAddressSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email address is required').max(180),
  phone: z.string().trim().min(7, 'Valid phone number is required').max(40),
  streetAddress: z.string().trim().min(3, 'Street address is required').max(200),
  suburb: z.string().trim().min(1, 'Suburb is required').max(120),
  city: z.string().trim().min(2, 'City is required').max(120),
  province: z.string().trim().min(2, 'Province or region is required').max(120),
  postalCode: z.string().trim().min(2, 'Postal code is required').max(20),
  country: z.string().trim().min(2).max(80).optional(),
  deliveryNotes: z.string().trim().max(500).optional(),
});

export const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1).max(120),
        variantId: z.string().trim().min(1).max(120).optional(),
        quantity: z.number().int().min(1).max(100),
      })
    )
    .min(1, 'At least one item is required')
    .max(50),
  shippingAddress: shippingAddressSchema,
  shippingMethodId: z.string().trim().min(1).max(80).optional(),
  paymentMethod: paymentProviderSchema,
  discountCode: z.string().trim().max(60).optional().nullable(),
  sessionId: z.string().trim().max(180).optional(),
});

export const initiatePaymentSchema = z.object({
  orderReference: z.string().trim().min(4).max(60),
  providerId: paymentProviderSchema,
});

export const simulateWebhookSchema = z.object({
  orderReference: z.string().trim().min(4).max(60),
  outcome: z.enum(['SUCCESS', 'FAIL', 'CANCEL']),
  provider: paymentProviderSchema.optional(),
});

export const orderLookupSchema = z.object({
  reference: z.string().trim().min(4).max(60),
  email: z.string().trim().email('Valid email address is required').max(180),
});

export const customerRegisterSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(120),
  email: z.string().trim().email('Valid email address is required').max(180),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
  phone: z.string().trim().max(40).optional(),
  address: shippingAddressSchema.optional(),
});

export const customerLoginSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(180),
  password: z.string().min(1, 'Password is required').max(200),
});

export const socialLoginSchema = z.object({
  provider: z.enum(['google', 'facebook']),
  email: z.string().trim().email('Valid email address is required').max(180),
  name: z.string().trim().max(120).optional(),
  avatar: z.string().trim().url().max(500).optional(),
  phone: z.string().trim().max(40).optional(),
  idToken: z.string().trim().min(20).max(4096).optional(),
});

export const createReviewSchema = z.object({
  authorName: z.string().trim().min(2).max(80),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().min(2).max(120),
  comment: z.string().trim().min(2).max(2000),
});

export const createPriceAlertSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(180),
  targetType: z.enum(['any', '10_percent', 'custom']).default('any'),
  customTargetPriceCents: z.number().int().positive().max(1_000_000_00).optional(),
});

export const newsletterSubscribeSchema = z.object({
  email: z.string().trim().email('A valid email address is required.').max(180),
});

export const contactFormSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email('Valid email address is required').max(180),
  subject: z.string().trim().max(180).optional(),
  message: z.string().trim().min(3).max(4000),
  orderReference: z.string().trim().max(60).optional(),
});

export const adminReconcileSchema = z.object({
  action: z.enum(['reconcile_paid', 'refund', 'mark_refund_pending']),
  note: z.string().trim().max(500).optional(),
  externalReference: z.string().trim().max(120).optional(),
  manualRefundConfirmed: z.boolean().optional(),
});

export const cartItemQtySchema = z.object({
  productId: z.string().trim().min(1, 'productId is required').max(120),
  variantId: z.string().trim().min(1).max(120).optional(),
  quantity: z.number().int().min(1).max(100),
});

export const cartValidateSchema = z.object({
  items: z.array(cartItemQtySchema).max(50),
  discountCode: z.string().trim().max(60).optional().nullable(),
  shippingMethodId: z.string().trim().max(80).optional(),
});

export const reserveStockSchema = z.object({
  items: z.array(cartItemQtySchema).min(1, 'At least one item is required').max(50),
  sessionId: z.string().trim().min(1, 'sessionId is required').max(180),
});

export const cartSyncSchema = z.object({
  sessionId: z.string().trim().max(180).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1).max(120),
        variantId: z.string().trim().min(1).max(120).optional(),
        quantity: z.number().int().min(1).max(100),
      })
    )
    .max(50),
  discountCode: z.string().trim().max(60).optional().nullable(),
  customerEmail: z.string().trim().email().max(180).optional().or(z.literal('')),
  customerName: z.string().trim().max(120).optional(),
  customerPhone: z.string().trim().max(40).optional(),
  customerId: z.string().trim().max(120).optional(),
});

export const cartAbandonSchema = z.object({
  sessionId: z.string().trim().max(180).optional(),
  customerId: z.string().trim().max(120).optional(),
  customerEmail: z.string().trim().email().max(180).optional().or(z.literal('')),
  reason: z.string().trim().max(300).optional(),
});

export const cartReminderSchema = z.object({
  sessionId: z.string().trim().max(180).optional(),
  overrideEmail: z.string().trim().email('Valid overrideEmail is required').max(180).optional(),
});

export const couponValidateSchema = z.object({
  code: z.string().trim().min(1, 'Code required').max(60),
});

export const personalizationTrackSchema = z.object({
  type: z.enum([
    'product_view',
    'category_view',
    'search',
    'cart_add',
    'wishlist_toggle',
    'coupon_apply',
    'ad_impression',
    'ad_click',
  ]),
  productId: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  brand: z.string().trim().max(120).optional(),
  searchQuery: z.string().trim().max(200).optional(),
  couponCode: z.string().trim().max(60).optional(),
  adOfferId: z.string().trim().max(120).optional(),
  sessionId: z.string().trim().max(180).optional(),
});

export const verifyEmailSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(180),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Confirmation code must be a 6-digit number'),
});

export const resendCodeSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(180),
});

export const customerDeleteAccountSchema = z.object({
  customerId: z.string().trim().max(120).optional(),
  confirmation: z.literal('PERMANENTLY_DELETE'),
});

export const customerProfileUpdateSchema = z.object({
  customerId: z.string().trim().max(120).optional(),
  updates: z.record(z.string(), z.unknown()),
});

export const customerFavouriteToggleSchema = z.object({
  customerId: z.string().trim().max(120).optional(),
  productId: z.string().trim().min(1, 'productId is required').max(120),
});

export const adminBootstrapSchema = z.object({
  email: z.string().trim().email('Valid administrator email is required').max(180),
  name: z.string().trim().min(2).max(120).optional(),
  password: z.string().min(8, 'Administrator password must be at least 8 characters long').max(200),
});

export const adminLoginSchema = z.object({
  email: z.string().trim().email().max(180).optional().or(z.literal('')),
  password: z.string().min(1, 'Password or passcode is required').max(200),
});

export const adminUpdateOrderSchema = z.object({
  nextStatus: z
    .enum([
      'PENDING_PAYMENT',
      'PAYMENT_FAILED',
      'PAYMENT_CANCELLED',
      'PAYMENT_EXPIRED',
      'FULFILMENT_ON_HOLD',
      'PAID',
      'PROCESSING',
      'SHIPPED',
      'DELIVERED',
      'REFUND_PENDING',
      'REFUNDED',
    ])
    .optional(),
  note: z.string().trim().max(500).optional(),
  courierName: z.string().trim().max(120).optional(),
  trackingNumber: z.string().trim().max(120).optional(),
  trackingUrl: z.string().trim().max(500).optional(),
});

export const adminInventoryAdjustSchema = z.object({
  variantId: z.string().trim().max(120).optional(),
  quantityChange: z.number().int().refine((n) => n !== 0, 'Quantity adjustment must be non-zero'),
  type: z.enum(['RECEIPT', 'ADJUSTMENT', 'DAMAGE', 'RETURN']).default('ADJUSTMENT'),
  reason: z.string().trim().min(1).max(400).optional(),
});

export const adminCustomerStatusSchema = z.object({
  status: z.enum(['active', 'restricted', 'blocked']),
  reason: z.string().trim().max(400).optional(),
});

export const adminCreateTicketSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  customerEmail: z.string().trim().email().max(180),
  subject: z.string().trim().min(2).max(180),
  message: z.string().trim().min(2).max(4000),
  category: z.enum(['general', 'order_delivery', 'payment_billing', 'technical_pre_sales', 'warranty_rma']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  orderReference: z.string().trim().max(60).optional(),
});

export const adminUpdateTicketSchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  assignedToId: z.string().trim().max(120).optional(),
  replyMessage: z.string().trim().max(4000).optional(),
});

export const adminCouponSchema = z.object({
  code: z.string().trim().min(3).max(40),
  type: z.enum(['PERCENTAGE', 'FIXED_CENTS']),
  value: z.number().positive(),
  minOrderCents: z.number().min(0).default(0),
  description: z.string().trim().max(250).default(''),
  maxUses: z.number().int().positive().optional(),
  isActive: z.boolean().optional(),
});

const staffRoleSchema = z.enum([
  'owner',
  'admin',
  'fulfilment_manager',
  'inventory_manager',
  'customer_support',
]);

export const adminStaffCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  role: staffRoleSchema.default('customer_support'),
  department: z.string().trim().max(100).default('Operations'),
  password: z.string().min(8, 'Initial staff password must be at least 8 characters').max(200),
});

export const adminStaffUpdateSchema = z.object({
  role: staffRoleSchema.optional(),
  status: z.enum(['active', 'suspended', 'inactive']).optional(),
  department: z.string().trim().max(100).optional(),
});

export const adminChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(200),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(200),
});

export const topLevelCategoryEnum = z.enum(APPROVED_CATEGORY_NAMES);

export const productSpecificationSchema = z.object({
  group: z.string().trim().min(1).max(80).default('General'),
  name: z.string().trim().min(1).max(120),
  value: z.string().trim().min(1).max(500),
});

export const productVariantSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  sku: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160),
  attributeName: z.string().trim().min(1).max(80).default('Option'),
  attributeValue: z.string().trim().min(1).max(120).default('Standard'),
  priceCents: z.number().int().positive(),
  promotionalPriceCents: z.number().int().positive().optional().nullable(),
  onHandQuantity: z.number().int().nonnegative().default(0),
  reservedQuantity: z.number().int().nonnegative().default(0),
});

export const adminProductCreateSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is required').max(180),
    sku: z.string().trim().min(2, 'SKU is required').max(60),
    brand: z.string().trim().min(2, 'Brand is required').max(100),
    category: z
      .string()
      .trim()
      .refine((val) => isValidCategory(val), {
        message: `Category must be one of the approved categories: ${APPROVED_CATEGORY_NAMES.join(', ')}`,
      })
      .transform((val) => canonicalizeCategory(val)),
    subCategory: z.string().trim().max(120).optional(),
    tagline: z.string().trim().max(300).optional().default(''),
    description: z.string().trim().max(4000).optional().default(''),
    priceCents: z.number().int().positive('Price must be greater than zero cents'),
    promotionalPriceCents: z.number().int().positive().optional().nullable(),
    costPriceCents: z.number().int().nonnegative().optional(),
    onHandQuantity: z.number().int().nonnegative().default(0),
    lowStockThreshold: z.number().int().nonnegative().optional(),
    primaryImage: z.string().trim().max(500).optional(),
    images: z.array(z.string().trim().max(500)).optional(),
    specifications: z.array(productSpecificationSchema).optional(),
    variants: z.array(productVariantSchema).optional(),
    warrantyPeriodMonths: z.number().int().nonnegative().optional(),
    placementSlot: z
      .enum(['hero_spotlight', 'deals_of_the_day', 'trending_now', 'category_lead', 'standard'])
      .optional(),
    isFeatured: z.boolean().optional(),
    isNewArrival: z.boolean().optional(),
    isPinnedToTop: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.subCategory && data.subCategory.trim() && !isValidSubCategory(data.category, data.subCategory)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subCategory'],
        message: `Sub-category "${data.subCategory}" is not valid for category "${data.category}".`,
      });
    }
  })
  .transform((data) => ({
    ...data,
    subCategory: normalizeSubCategory(data.category, data.subCategory),
  }));

export const adminProductUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(180).optional(),
    sku: z.string().trim().min(2).max(60).optional(),
    brand: z.string().trim().min(2).max(100).optional(),
    category: z
      .string()
      .trim()
      .refine((val) => isValidCategory(val), {
        message: `Category must be one of the approved categories: ${APPROVED_CATEGORY_NAMES.join(', ')}`,
      })
      .transform((val) => canonicalizeCategory(val))
      .optional(),
    subCategory: z.string().trim().max(120).optional().nullable(),
    tagline: z.string().trim().max(300).optional(),
    description: z.string().trim().max(4000).optional(),
    priceCents: z.number().int().positive().optional(),
    promotionalPriceCents: z.number().int().positive().optional().nullable(),
    costPriceCents: z.number().int().nonnegative().optional(),
    lowStockThreshold: z.number().int().nonnegative().optional(),
    warrantyPeriodMonths: z.number().int().nonnegative().optional(),
    primaryImage: z.string().trim().max(500).optional(),
    images: z.array(z.string().trim().max(500)).optional(),
    specifications: z.array(productSpecificationSchema).optional(),
    variants: z.array(productVariantSchema).optional(),
    placementSlot: z
      .enum(['hero_spotlight', 'deals_of_the_day', 'trending_now', 'category_lead', 'standard'])
      .optional(),
    isActive: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
    isNewArrival: z.boolean().optional(),
    isPinnedToTop: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.category &&
      data.subCategory &&
      data.subCategory.trim() &&
      !isValidSubCategory(data.category, data.subCategory)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subCategory'],
        message: `Sub-category "${data.subCategory}" is not valid for category "${data.category}".`,
      });
    }
  });

export function formatZodError(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return 'Invalid request payload.';
  const path = first.path.length > 0 ? `${first.path.join('.')}: ` : '';
  return `${path}${first.message}`;
}
