import crypto from 'crypto';
import {
  IPaymentProvider,
  PaymentInitiateParams,
  PaymentInitiateResult,
  PaymentWebhookVerificationResult,
  RefundParams,
  RefundResult,
} from './types';
import { isProductionMode, verifyOzowHashCheck } from '../security';

export class OzowProvider implements IPaymentProvider {
  readonly id = 'ozow' as const;
  readonly name = 'Ozow Instant EFT';

  private siteCode: string;
  private privateKey: string;
  private apiKey: string;
  private isTest: boolean;

  constructor(config?: {
    siteCode?: string;
    privateKey?: string;
    apiKey?: string;
    isTest?: boolean;
  }) {
    this.siteCode = (config?.siteCode ?? process.env.OZOW_SITE_CODE ?? '').trim();
    this.privateKey = (config?.privateKey ?? process.env.OZOW_PRIVATE_KEY ?? '').trim();
    this.apiKey = (config?.apiKey ?? process.env.OZOW_API_KEY ?? '').trim();
    this.isTest = config?.isTest ?? process.env.OZOW_ENVIRONMENT !== 'production';
  }

  isConfigured(): boolean {
    return Boolean(this.siteCode && this.privateKey);
  }

  generateHash(data: {
    siteCode: string;
    countryCode: string;
    currencyCode: string;
    amount: string;
    transactionReference: string;
    bankReference: string;
    cancelUrl: string;
    errorUrl: string;
    successUrl: string;
    notifyUrl: string;
    isTest: boolean;
  }): string {
    const raw = `${data.siteCode}${data.countryCode}${data.currencyCode}${data.amount}${data.transactionReference}${data.bankReference}${data.cancelUrl}${data.errorUrl}${data.successUrl}${data.notifyUrl}${data.isTest}${this.privateKey}`.toLowerCase();
    return crypto.createHash('sha512').update(raw).digest('hex');
  }

  async initiatePayment(params: PaymentInitiateParams): Promise<PaymentInitiateResult> {
    const { order, returnUrl, cancelUrl, notifyUrl } = params;
    const amountStr = (order.totalCents / 100).toFixed(2);
    const bankReference = `MEVO ${order.reference.slice(-5)}`;

    if (!this.isConfigured()) {
      if (isProductionMode()) {
        return {
          success: false,
          provider: 'ozow',
          paymentReference: order.reference,
          mode: 'live',
          error: 'Ozow merchant credentials (OZOW_SITE_CODE, OZOW_PRIVATE_KEY) are not configured on the server.',
        };
      }
      const redirectUrl = `/checkout/payment-redirect?provider=ozow&mode=sandbox&order=${encodeURIComponent(order.reference)}&amount=${amountStr}&bankRef=${encodeURIComponent(bankReference)}&returnUrl=${encodeURIComponent(returnUrl)}&cancelUrl=${encodeURIComponent(cancelUrl)}`;
      return {
        success: true,
        provider: 'ozow',
        paymentReference: order.reference,
        redirectUrl,
        mode: 'sandbox',
        instructions: {
          type: 'INLINE_EFT',
          title: 'Ozow Instant EFT (Sandbox Preview)',
          details: 'Sandbox placeholder — configure OZOW_SITE_CODE and OZOW_PRIVATE_KEY for signed Ozow Instant EFT payments.',
        },
      };
    }

    const hashCheck = this.generateHash({
      siteCode: this.siteCode,
      countryCode: 'ZA',
      currencyCode: 'ZAR',
      amount: amountStr,
      transactionReference: order.reference,
      bankReference,
      cancelUrl,
      errorUrl: cancelUrl,
      successUrl: returnUrl,
      notifyUrl,
      isTest: this.isTest,
    });

    const formData: Record<string, string> = {
      SiteCode: this.siteCode,
      CountryCode: 'ZA',
      CurrencyCode: 'ZAR',
      Amount: amountStr,
      TransactionReference: order.reference,
      BankReference: bankReference,
      CancelUrl: cancelUrl,
      ErrorUrl: cancelUrl,
      SuccessUrl: returnUrl,
      NotifyUrl: notifyUrl,
      IsTest: String(this.isTest),
      HashCheck: hashCheck,
    };

    return {
      success: true,
      provider: 'ozow',
      paymentReference: order.reference,
      redirectUrl: `https://pay.ozow.com/?${new URLSearchParams(formData).toString()}`,
      formData,
      mode: this.isTest ? 'sandbox' : 'live',
      instructions: {
        type: 'INLINE_EFT',
        title: 'Ozow Instant EFT',
        details: 'Instant, secure bank transfer with major South African banks.',
      },
    };
  }

  async verifyWebhook(
    _headers: Record<string, string>,
    body: Record<string, unknown> | string
  ): Promise<PaymentWebhookVerificationResult> {
    let data: Record<string, unknown>;
    try {
      data = typeof body === 'string' ? (JSON.parse(body) as Record<string, unknown>) : body;
    } catch {
      return {
        isValid: false,
        provider: 'ozow',
        orderReference: '',
        providerTransactionId: '',
        status: 'FAILED',
        amountCents: 0,
        currency: 'ZAR',
        signatureVerified: false,
        rawPayload: {},
        error: 'Malformed Ozow JSON webhook body.',
      };
    }

    if (!this.isConfigured()) {
      return {
        isValid: false,
        provider: 'ozow',
        orderReference: '',
        providerTransactionId: '',
        status: 'FAILED',
        amountCents: 0,
        currency: 'ZAR',
        signatureVerified: false,
        rawPayload: data,
        error: 'Ozow private key is not configured; webhook rejected (fail-closed).',
      };
    }

    const signatureVerified = verifyOzowHashCheck(data, this.privateKey);
    if (!signatureVerified) {
      return {
        isValid: false,
        provider: 'ozow',
        orderReference: String(data.TransactionReference ?? data.transactionReference ?? ''),
        providerTransactionId: String(data.TransactionId ?? data.transactionId ?? ''),
        status: 'FAILED',
        amountCents: 0,
        currency: 'ZAR',
        signatureVerified: false,
        rawPayload: data,
        error: 'Invalid or missing Ozow SHA-512 HashCheck signature.',
      };
    }

    const orderReference = String(data.TransactionReference ?? data.transactionReference ?? '').trim();
    const ozowTransactionId = String(data.TransactionId ?? data.transactionId ?? '').trim();
    const statusText = String(data.Status ?? data.status ?? '').trim().toUpperCase();
    const currency = String(data.CurrencyCode ?? data.currencyCode ?? 'ZAR').trim().toUpperCase();
    const amount = Number.parseFloat(String(data.Amount ?? data.amount ?? 'NaN'));
    const amountCents = Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : 0;

    let status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'CANCELLED' = 'PENDING';
    if (statusText === 'COMPLETE' || statusText === 'SUCCESSFUL') {
      status = 'SUCCESSFUL';
    } else if (statusText === 'CANCELLED') {
      status = 'CANCELLED';
    } else if (statusText === 'FAILED' || statusText === 'ERROR') {
      status = 'FAILED';
    }

    return {
      isValid: Boolean(orderReference && ozowTransactionId),
      provider: 'ozow',
      orderReference,
      providerTransactionId: ozowTransactionId,
      status,
      amountCents,
      currency,
      signatureVerified: true,
      rawPayload: data,
      error: !orderReference || !ozowTransactionId ? 'Missing required Ozow transaction reference fields.' : undefined,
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
        'Automated Ozow Refund API is not yet enabled. Process this refund manually in the Ozow merchant portal and record the refund reference.',
    };
  }
}
