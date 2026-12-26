import crypto from 'crypto';
import {
  IPaymentProvider,
  PaymentInitiateParams,
  PaymentInitiateResult,
  PaymentWebhookVerificationResult,
  RefundParams,
  RefundResult,
} from './types';
import { calculatePayflexInstalments, formatZAR } from '../../utils/calculations';
import { isProductionMode } from '../security';

export class PayflexProvider implements IPaymentProvider {
  readonly id = 'payflex' as const;
  readonly name = 'Payflex Buy-Now-Pay-Later (4x Interest-Free)';

  private clientId: string;
  private clientSecret: string;
  private environment: string;

  constructor(config?: {
    clientId?: string;
    clientSecret?: string;
    environment?: string;
  }) {
    this.clientId = (config?.clientId ?? process.env.PAYFLEX_CLIENT_ID ?? '').trim();
    this.clientSecret = (config?.clientSecret ?? process.env.PAYFLEX_CLIENT_SECRET ?? '').trim();
    this.environment = (config?.environment ?? process.env.PAYFLEX_ENVIRONMENT ?? 'sandbox').trim();
  }

  isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret);
  }

  async initiatePayment(params: PaymentInitiateParams): Promise<PaymentInitiateResult> {
    const { order, returnUrl, cancelUrl } = params;

    // Minimum and maximum order limits for Payflex in South Africa
    const minOrderCents = 50000; // R500
    const maxOrderCents = 3000000; // R30,000

    if (order.totalCents < minOrderCents || order.totalCents > maxOrderCents) {
      return {
        success: false,
        provider: 'payflex',
        paymentReference: order.reference,
        error: `Payflex BNPL is available for orders between ${formatZAR(minOrderCents)} and ${formatZAR(maxOrderCents)}.`,
      };
    }

    if (isProductionMode() || !this.isConfigured()) {
      if (isProductionMode()) {
        return {
          success: false,
          provider: 'payflex',
          paymentReference: order.reference,
          mode: 'live',
          error:
            'Payflex live merchant API integration is pending onboarding and credential provisioning.',
        };
      }
    }

    const { instalmentCents } = calculatePayflexInstalments(order.totalCents);
    const sandboxToken = crypto.randomBytes(16).toString('hex');
    const redirectUrl = `/checkout/payment-redirect?provider=payflex&mode=sandbox&order=${encodeURIComponent(order.reference)}&token=${sandboxToken}&returnUrl=${encodeURIComponent(returnUrl)}&cancelUrl=${encodeURIComponent(cancelUrl)}`;

    return {
      success: true,
      provider: 'payflex',
      paymentReference: order.reference,
      redirectUrl,
      mode: 'sandbox',
      instructions: {
        type: 'REDIRECT',
        title: 'Payflex 4x Interest-Free Payments (Sandbox Preview)',
        details: `Sandbox preview only: 4 instalments of ${formatZAR(instalmentCents)} over 6 weeks. Live API pending merchant onboarding.`,
      },
    };
  }

  async verifyWebhook(
    _headers: Record<string, string>,
    body: Record<string, unknown> | string
  ): Promise<PaymentWebhookVerificationResult> {
    let rawPayload: Record<string, unknown> = {};
    try {
      rawPayload = typeof body === 'string' ? (JSON.parse(body) as Record<string, unknown>) : body;
    } catch {
      rawPayload = typeof body === 'string' ? { raw: body } : {};
    }

    // Payflex webhook signing specification is closed behind merchant onboarding.
    // Fail closed unconditionally until verified official signing docs & credentials exist.
    return {
      isValid: false,
      provider: 'payflex',
      orderReference: String(rawPayload.orderReference ?? rawPayload.reference ?? ''),
      providerTransactionId: String(rawPayload.transactionId ?? ''),
      status: 'FAILED',
      amountCents: 0,
      currency: 'ZAR',
      signatureVerified: false,
      rawPayload,
      error:
        'Payflex webhook verification is disabled (fail-closed) pending merchant onboarding and official signing specification.',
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
        'Payflex automated Refund API is not yet active. Process this refund manually in the Payflex merchant portal.',
    };
  }
}
