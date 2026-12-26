import { z } from 'zod';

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

export function formatZodError(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return 'Invalid request payload.';
  const path = first.path.length > 0 ? `${first.path.join('.')}: ` : '';
  return `${path}${first.message}`;
}
