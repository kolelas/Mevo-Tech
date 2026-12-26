import crypto from 'crypto';
import {
  IPaymentProvider,
  PaymentInitiateParams,
  PaymentInitiateResult,
  PaymentWebhookVerificationResult,
  RefundParams,
  RefundResult,
} from './types';
import { isProductionMode, verifyHmacSha256Signature } from '../security';

// Development-only illustrative conversion rate (NOT a live market quote)
const DEV_ESTIMATE_ZAR_PER_USD = 18.5;

export class CryptoPaymentProvider implements IPaymentProvider {
  readonly id = 'crypto' as const;
  readonly name = 'Cryptocurrency (BTC / USDT / USDC)';

  private apiKey: string;
  private webhookSecret: string;

  constructor(config?: {
    apiKey?: string;
    webhookSecret?: string;
  }) {
    this.apiKey = (config?.apiKey ?? process.env.CRYPTO_API_KEY ?? '').trim();
    this.webhookSecret = (config?.webhookSecret ?? process.env.CRYPTO_WEBHOOK_SECRET ?? '').trim();
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.webhookSecret);
  }

  async initiatePayment(params: PaymentInitiateParams): Promise<PaymentInitiateResult> {
    const { order } = params;

    if (isProductionMode() || !this.isConfigured()) {
      if (isProductionMode()) {
        return {
          success: false,
          provider: 'crypto',
          paymentReference: order.reference,
          mode: 'live',
          error:
            'Cryptocurrency payment gateway is not enabled in production pending provider selection and regulatory review.',
        };
      }
    }

    const rands = order.totalCents / 100;
    const asset = 'USDT';
    const network = 'Polygon (ERC-20)';
    const cryptoAmount = (rands / DEV_ESTIMATE_ZAR_PER_USD).toFixed(2);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const sandboxRef = `SANDBOX_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const redirectUrl = `/checkout/crypto-payment?mode=sandbox&order=${encodeURIComponent(order.reference)}&amount=${cryptoAmount}&asset=${asset}&network=${encodeURIComponent(network)}&ref=${sandboxRef}&expiresAt=${encodeURIComponent(expiresAt)}`;

    return {
      success: true,
      provider: 'crypto',
      paymentReference: order.reference,
      redirectUrl,
      mode: 'sandbox',
      instructions: {
        type: 'QR_CRYPTO',
        title: 'Cryptocurrency Payment Gateway (Sandbox Only)',
        details: `Development preview only — illustrative rate R${DEV_ESTIMATE_ZAR_PER_USD.toFixed(2)}/USDT. Do NOT send real funds.`,
        cryptoAddress: 'SANDBOX_NO_REAL_DEPOSIT_ADDRESS',
        cryptoAmount,
        cryptoAsset: asset,
        cryptoNetwork: network,
        expiresAt,
      },
    };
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
        provider: 'crypto',
        orderReference: '',
        providerTransactionId: '',
        status: 'FAILED',
        amountCents: 0,
        currency: 'ZAR',
        signatureVerified: false,
        rawPayload: {},
        error: 'Malformed crypto webhook JSON payload.',
      };
    }

    if (!this.webhookSecret) {
      return {
        isValid: false,
        provider: 'crypto',
        orderReference: '',
        providerTransactionId: '',
        status: 'FAILED',
        amountCents: 0,
        currency: 'ZAR',
        signatureVerified: false,
        rawPayload: data,
        error: 'CRYPTO_WEBHOOK_SECRET is not configured; webhook rejected (fail-closed).',
      };
    }

    const signature =
      headers['x-crypto-signature'] ||
      headers['X-Crypto-Signature'] ||
      headers['x-webhook-signature'] ||
      '';

    const signatureVerified = verifyHmacSha256Signature(rawBody, signature, this.webhookSecret);
    if (!signatureVerified) {
      return {
        isValid: false,
        provider: 'crypto',
        orderReference: String(data.orderReference ?? data.reference ?? ''),
        providerTransactionId: String(data.txHash ?? data.id ?? ''),
        status: 'FAILED',
        amountCents: 0,
        currency: 'ZAR',
        signatureVerified: false,
        rawPayload: data,
        error: 'Invalid or missing crypto webhook HMAC-SHA256 signature.',
      };
    }

    const orderReference = String(data.orderReference ?? data.reference ?? '').trim();
    const providerTransactionId = String(data.txHash ?? data.id ?? '').trim();
    const statusText = String(data.status ?? '').trim().toUpperCase();
    const currency = String(data.currency ?? 'ZAR').trim().toUpperCase();
    const parsedAmount = Number(data.amountCents ?? 0);
    const amountCents = Number.isFinite(parsedAmount) && parsedAmount > 0 ? Math.round(parsedAmount) : 0;

    let status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'CANCELLED' = 'PENDING';
    if (statusText === 'CONFIRMED' || statusText === 'SUCCESSFUL') {
      status = 'SUCCESSFUL';
    } else if (statusText === 'FAILED') {
      status = 'FAILED';
    } else if (statusText === 'CANCELLED') {
      status = 'CANCELLED';
    }

    return {
      isValid: Boolean(orderReference && providerTransactionId),
      provider: 'crypto',
      orderReference,
      providerTransactionId,
      status,
      amountCents,
      currency,
      signatureVerified: true,
      rawPayload: data,
      error: !orderReference || !providerTransactionId ? 'Missing required crypto reference or txHash.' : undefined,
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
        'Cryptocurrency refunds are not automated and require manual compliance and treasury disbursement review.',
    };
  }
}
