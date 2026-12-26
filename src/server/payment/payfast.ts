import crypto from 'crypto';
import {
  IPaymentProvider,
  PaymentInitiateParams,
  PaymentInitiateResult,
  PaymentWebhookVerificationResult,
  RefundParams,
  RefundResult,
} from './types';
import { isProductionMode, verifyPayfastSignature } from '../security';

export class PayFastProvider implements IPaymentProvider {
  readonly id = 'payfast' as const;
  readonly name = 'PayFast (South Africa)';

  private merchantId: string;
  private merchantKey: string;
  private passphrase?: string;
  private isSandbox: boolean;

  constructor(config?: {
    merchantId?: string;
    merchantKey?: string;
    passphrase?: string;
    isSandbox?: boolean;
  }) {
    this.isSandbox = config?.isSandbox ?? process.env.PAYFAST_SANDBOX !== 'false';
    const allowDevDefaults = !isProductionMode() && this.isSandbox;

    this.merchantId = (config?.merchantId ?? process.env.PAYFAST_MERCHANT_ID ?? (allowDevDefaults ? '10000100' : '')).trim();
    this.merchantKey = (config?.merchantKey ?? process.env.PAYFAST_MERCHANT_KEY ?? (allowDevDefaults ? '46f0cd694581a' : '')).trim();
    const rawPass = config?.passphrase ?? process.env.PAYFAST_PASSPHRASE;
    this.passphrase = rawPass ? rawPass.trim() : undefined;
  }

  isConfigured(): boolean {
    if (!this.merchantId || !this.merchantKey) return false;
    if (isProductionMode() && !this.isSandbox && !this.passphrase) return false;
    return true;
  }

  /**
   * Generates deterministic MD5 signature aligned with verifyPayfastSignature.
   */
  generateSignature(data: Record<string, string>, passphrase?: string): string {
    const keys = Object.keys(data)
      .filter(
        (k) =>
          k !== 'signature' &&
          data[k] !== undefined &&
          data[k] !== null &&
          String(data[k]).trim() !== ''
      )
      .sort();

    let pfString = keys
      .map((key) => `${key}=${encodeURIComponent(String(data[key]).trim()).replace(/%20/g, '+')}`)
      .join('&');

    if (passphrase && passphrase.trim()) {
      pfString += `&passphrase=${encodeURIComponent(passphrase.trim()).replace(/%20/g, '+')}`;
    }

    return crypto.createHash('md5').update(pfString).digest('hex');
  }

  /**
   * Server-to-server PayFast ITN validation call per PayFast developer specification.
   * Returns true only when PayFast explicitly responds with body "VALID".
   */
  async validateItnWithPayfast(rawParamString: string): Promise<boolean> {
    if (!rawParamString) return false;
    const endpoint = this.isSandbox
      ? 'https://sandbox.payfast.co.za/eng/query/validate'
      : 'https://www.payfast.co.za/eng/query/validate';
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: rawParamString,
      });
      if (!response.ok) return false;
      const text = (await response.text()).trim();
      return text === 'VALID';
    } catch {
      return false;
    }
  }

  async initiatePayment(params: PaymentInitiateParams): Promise<PaymentInitiateResult> {
    const { order, returnUrl, cancelUrl, notifyUrl } = params;

    if (!this.isConfigured()) {
      return {
        success: false,
        provider: 'payfast',
        paymentReference: order.reference,
        mode: this.isSandbox ? 'sandbox' : 'live',
        error: 'PayFast merchant credentials are not configured on the server.',
      };
    }

    const amountFormatted = (order.totalCents / 100).toFixed(2);
    const names = order.customerName.trim().split(/\s+/);
    const firstName = names[0] || 'Customer';
    const lastName = names.slice(1).join(' ') || 'User';

    const formData: Record<string, string> = {
      merchant_id: this.merchantId,
      merchant_key: this.merchantKey,
      return_url: returnUrl,
      cancel_url: cancelUrl,
      notify_url: notifyUrl,
      name_first: firstName,
      name_last: lastName,
      email_address: order.customerEmail,
      m_payment_id: order.reference,
      amount: amountFormatted,
      item_name: `Mevo Tech Order ${order.reference}`,
      item_description: `${order.items.length} items purchased from Mevo Tech`,
    };

    formData.signature = this.generateSignature(formData, this.passphrase);

    const baseUrl = this.isSandbox
      ? 'https://sandbox.payfast.co.za/eng/process'
      : 'https://www.payfast.co.za/eng/process';

    return {
      success: true,
      provider: 'payfast',
      paymentReference: order.reference,
      redirectUrl: `${baseUrl}?${new URLSearchParams(formData).toString()}`,
      formData,
      mode: this.isSandbox ? 'sandbox' : 'live',
      instructions: {
        type: 'REDIRECT',
        title: 'PayFast Secure Gateway',
        details: 'Redirecting to PayFast to pay securely with Card, Instant EFT, or Masterpass in South African Rand.',
      },
    };
  }

  async verifyWebhook(
    _headers: Record<string, string>,
    body: Record<string, unknown> | string
  ): Promise<PaymentWebhookVerificationResult> {
    if (!this.isConfigured()) {
      return {
        isValid: false,
        provider: 'payfast',
        orderReference: '',
        providerTransactionId: '',
        status: 'FAILED',
        amountCents: 0,
        currency: 'ZAR',
        signatureVerified: false,
        rawPayload: typeof body === 'string' ? { raw: body } : body,
        error: 'PayFast gateway is not configured; webhook rejected (fail-closed).',
      };
    }

    let data: Record<string, unknown>;
    let rawParamString: string;
    if (typeof body === 'string') {
      const trimmed = body.trim();
      if (trimmed.startsWith('{')) {
        try {
          data = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
          return {
            isValid: false,
            provider: 'payfast',
            orderReference: '',
            providerTransactionId: '',
            status: 'FAILED',
            amountCents: 0,
            currency: 'ZAR',
            signatureVerified: false,
            rawPayload: {},
            error: 'Malformed PayFast JSON webhook body.',
          };
        }
        rawParamString = new URLSearchParams(
          Object.entries(data).reduce<Record<string, string>>((acc, [k, v]) => {
            if (v !== undefined && v !== null) acc[k] = String(v);
            return acc;
          }, {})
        ).toString();
      } else {
        rawParamString = body;
        data = Object.fromEntries(new URLSearchParams(body));
      }
    } else {
      data = body as Record<string, unknown>;
      rawParamString = new URLSearchParams(
        Object.entries(data).reduce<Record<string, string>>((acc, [k, v]) => {
          if (v !== undefined && v !== null) acc[k] = String(v);
          return acc;
        }, {})
      ).toString();
    }

    const signatureReceived = String(data.signature ?? '').trim();
    const isSignatureValid = verifyPayfastSignature(
      data as Record<string, any>,
      signatureReceived,
      this.passphrase
    );

    if (!isSignatureValid) {
      return {
        isValid: false,
        provider: 'payfast',
        orderReference: String(data.m_payment_id ?? ''),
        providerTransactionId: String(data.pf_payment_id ?? ''),
        status: 'FAILED',
        amountCents: 0,
        currency: 'ZAR',
        signatureVerified: false,
        rawPayload: data,
        error: 'Invalid or missing PayFast MD5 signature.',
      };
    }

    // Perform server-to-server ITN validation in live mode, non-dev/test environments, or when explicitly enabled
    let remoteValidated = false;
    const requireRemoteCheck =
      !this.isSandbox || isProductionMode() || process.env.PAYFAST_REMOTE_VALIDATE === 'true';
    if (requireRemoteCheck) {
      remoteValidated = await this.validateItnWithPayfast(rawParamString);
      if (!remoteValidated) {
        return {
          isValid: false,
          provider: 'payfast',
          orderReference: String(data.m_payment_id ?? ''),
          providerTransactionId: String(data.pf_payment_id ?? ''),
          status: 'FAILED',
          amountCents: 0,
          currency: 'ZAR',
          signatureVerified: true,
          remoteValidated: false,
          rawPayload: data,
          error: 'PayFast server-to-server ITN validation did not return VALID.',
        };
      }
    }

    const orderReference = String(data.m_payment_id ?? '').trim();
    const pfPaymentId = String(data.pf_payment_id ?? '').trim();
    const paymentStatus = String(data.payment_status ?? '').trim().toUpperCase();
    const amountGross = Number.parseFloat(String(data.amount_gross ?? 'NaN'));
    const amountCents = Number.isFinite(amountGross) && amountGross > 0 ? Math.round(amountGross * 100) : 0;

    let status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'CANCELLED' = 'PENDING';
    if (paymentStatus === 'COMPLETE') {
      status = 'SUCCESSFUL';
    } else if (paymentStatus === 'FAILED') {
      status = 'FAILED';
    } else if (paymentStatus === 'CANCELLED') {
      status = 'CANCELLED';
    }

    return {
      isValid: Boolean(orderReference && pfPaymentId && (status !== 'SUCCESSFUL' || amountCents > 0)),
      provider: 'payfast',
      orderReference,
      providerTransactionId: pfPaymentId,
      status,
      amountCents,
      currency: 'ZAR',
      signatureVerified: true,
      remoteValidated,
      rawPayload: data,
      error: !orderReference || !pfPaymentId ? 'Missing required PayFast transaction reference fields.' : undefined,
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
        'Automated PayFast Refund API integration is not yet active. Process this refund manually in the PayFast merchant portal before marking the order refunded.',
    };
  }
}
