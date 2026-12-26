import {
  IPaymentProvider,
  PaymentInitiateParams,
  PaymentInitiateResult,
  PaymentWebhookVerificationResult,
  RefundParams,
  RefundResult,
} from './types';
import { isProductionMode, verifyPaystackSignature } from '../security';

export class PaystackProvider implements IPaymentProvider {
  readonly id = 'paystack' as const;
  readonly name = 'Paystack (Cards & Apple Pay)';

  private publicKey: string;
  private secretKey: string;
  private currency: string;

  constructor(config?: {
    publicKey?: string;
    secretKey?: string;
    currency?: string;
  }) {
    this.publicKey = (config?.publicKey ?? process.env.PAYSTACK_PUBLIC_KEY ?? '').trim();
    this.secretKey = (config?.secretKey ?? process.env.PAYSTACK_SECRET_KEY ?? '').trim();
    this.currency = (config?.currency ?? process.env.PAYSTACK_CURRENCY ?? 'ZAR').trim().toUpperCase();
  }

  isConfigured(): boolean {
    return Boolean(this.secretKey && !this.secretKey.includes('sample'));
  }

  verifySignature(rawBody: string | Buffer, signature: string): boolean {
    if (!this.isConfigured()) return false;
    return verifyPaystackSignature(rawBody, signature, this.secretKey);
  }

  async initiatePayment(params: PaymentInitiateParams): Promise<PaymentInitiateResult> {
    const { order, returnUrl, cancelUrl } = params;

    if (!this.isConfigured()) {
      if (isProductionMode()) {
        return {
          success: false,
          provider: 'paystack',
          paymentReference: order.reference,
          mode: 'live',
          error: 'Paystack API credentials are not configured on the server.',
        };
      }
      const redirectUrl = `/checkout/payment-redirect?provider=paystack&mode=sandbox&order=${encodeURIComponent(order.reference)}&amount=${(order.totalCents / 100).toFixed(2)}&returnUrl=${encodeURIComponent(returnUrl)}&cancelUrl=${encodeURIComponent(cancelUrl)}`;
      return {
        success: true,
        provider: 'paystack',
        paymentReference: order.reference,
        redirectUrl,
        mode: 'sandbox',
        instructions: {
          type: 'REDIRECT',
          title: 'Paystack Payment (Sandbox Preview)',
          details: 'Sandbox placeholder redirect — configure PAYSTACK_SECRET_KEY to initialize live Paystack transactions.',
        },
      };
    }

    try {
      const response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: order.customerEmail,
          amount: order.totalCents,
          currency: this.currency,
          reference: order.reference,
          callback_url: returnUrl,
        }),
      });
      const payload = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: { authorization_url?: string; reference?: string };
      };

      if (!response.ok || !payload.status || !payload.data?.authorization_url) {
        return {
          success: false,
          provider: 'paystack',
          paymentReference: order.reference,
          mode: this.secretKey.startsWith('sk_live_') ? 'live' : 'sandbox',
          error: payload.message || 'Paystack transaction initialization failed.',
        };
      }

      return {
        success: true,
        provider: 'paystack',
        paymentReference: payload.data.reference || order.reference,
        redirectUrl: payload.data.authorization_url,
        mode: this.secretKey.startsWith('sk_live_') ? 'live' : 'sandbox',
        instructions: {
          type: 'REDIRECT',
          title: 'Paystack Payment',
          details: 'Secure Visa, Mastercard, and Apple Pay checkout with 3D-Secure authentication.',
        },
      };
    } catch {
      return {
        success: false,
        provider: 'paystack',
        paymentReference: order.reference,
        mode: this.secretKey.startsWith('sk_live_') ? 'live' : 'sandbox',
        error: 'Unable to reach Paystack transaction initialization API.',
      };
    }
  }

  async verifyWebhook(
    headers: Record<string, string>,
    body: Record<string, unknown> | string
  ): Promise<PaymentWebhookVerificationResult> {
    const rawBody = typeof body === 'string' ? body : JSON.stringify(body);
    let data: Record<string, unknown>;
    try {
      data = typeof body === 'string' ? (JSON.parse(body) as Record<string, unknown>) : body;
    } catch {
      return {
        isValid: false,
        provider: 'paystack',
        orderReference: '',
        providerTransactionId: '',
        status: 'FAILED',
        amountCents: 0,
        currency: this.currency,
        signatureVerified: false,
        rawPayload: {},
        error: 'Malformed Paystack JSON webhook body.',
      };
    }

    if (!this.isConfigured()) {
      return {
        isValid: false,
        provider: 'paystack',
        orderReference: '',
        providerTransactionId: '',
        status: 'FAILED',
        amountCents: 0,
        currency: this.currency,
        signatureVerified: false,
        rawPayload: data,
        error: 'Paystack secret key is not configured; webhook rejected (fail-closed).',
      };
    }

    const signature = headers['x-paystack-signature'] || headers['X-Paystack-Signature'] || '';
    const isSignatureValid = this.verifySignature(rawBody, signature);

    if (!isSignatureValid) {
      return {
        isValid: false,
        provider: 'paystack',
        orderReference: '',
        providerTransactionId: '',
        status: 'FAILED',
        amountCents: 0,
        currency: this.currency,
        signatureVerified: false,
        rawPayload: data,
        error: 'Invalid or missing x-paystack-signature HMAC-SHA512 header.',
      };
    }

    const eventData = (data.data || data) as Record<string, unknown>;
    const orderReference = String(eventData.reference ?? '').trim();
    const providerTransactionId = String(eventData.id ?? '').trim();
    const statusText = String(eventData.status ?? '').trim().toLowerCase();
    const currency = String(eventData.currency ?? this.currency).trim().toUpperCase();
    const parsedAmount = Number(eventData.amount ?? 0);
    const amountCents = Number.isFinite(parsedAmount) && parsedAmount > 0 ? Math.round(parsedAmount) : 0;

    let status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'CANCELLED' = 'PENDING';
    if (statusText === 'success') {
      status = 'SUCCESSFUL';
    } else if (statusText === 'failed') {
      status = 'FAILED';
    } else if (statusText === 'abandoned') {
      status = 'CANCELLED';
    }

    return {
      isValid: Boolean(orderReference && providerTransactionId),
      provider: 'paystack',
      orderReference,
      providerTransactionId,
      status,
      amountCents,
      currency,
      signatureVerified: true,
      rawPayload: data,
      error: !orderReference || !providerTransactionId ? 'Missing required Paystack reference or transaction ID.' : undefined,
    };
  }

  async processRefund(params: RefundParams): Promise<RefundResult> {
    return {
      success: false,
      refundReference: '',
      amountCents: params.amountCents,
      status: 'FAILED',
      requiresManualReview: true,
      error:
        'Automated Paystack Refund API call is not yet enabled. Process this refund manually in the Paystack dashboard and record the refund reference.',
    };
  }
}
