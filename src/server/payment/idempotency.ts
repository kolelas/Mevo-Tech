import crypto from 'crypto';
import { Order, PaymentProvider } from '../../types';

export type WebhookIdempotencyState = 'CLAIMED' | 'PROCESSED';

export interface WebhookIdempotencyRecord {
  key: string;
  state: WebhookIdempotencyState;
  claimToken: string;
  provider?: PaymentProvider;
  orderReference?: string;
  providerTransactionId?: string;
  outcomeStatus?: string;
  claimedAtMs: number;
  processedAtMs?: number;
}

export type WebhookClaimResult =
  | {
      acquired: true;
      claimToken: string;
      state: 'CLAIMED';
    }
  | {
      acquired: false;
      reason: 'DUPLICATE_PROCESSED' | 'CONCURRENT_IN_FLIGHT' | 'INVALID_KEY';
      state?: WebhookIdempotencyState;
      record?: WebhookIdempotencyRecord;
    };

/**
 * In-memory atomic claim/commit/release webhook idempotency ledger.
 *
 * Durability disclosure:
 * - `isDurable === false`: Records live only in process memory and are lost on restart or horizontal scaling.
 * - Live payment webhook/initiation endpoints outside explicit `development`/`test` must fail closed until a
 *   durable unique-constraint store (PostgreSQL / Firestore with Admin IAM) is provisioned.
 */
export class WebhookIdempotencyLedger {
  public readonly isDurable = false;
  private records = new Map<string, WebhookIdempotencyRecord>();

  buildKey(params: {
    provider: PaymentProvider;
    providerTransactionId: string;
    status: string;
    orderReference: string;
  }): string {
    return [
      params.provider.toLowerCase(),
      params.orderReference.trim().toUpperCase(),
      params.providerTransactionId.trim(),
      params.status.trim().toUpperCase(),
    ].join(':');
  }

  /**
   * Atomically claims an event key before any order or payment state transition is attempted.
   * Rejects both already-committed replays and concurrent in-flight duplicates.
   */
  claim(
    key: string,
    metadata?: {
      provider?: PaymentProvider;
      orderReference?: string;
      providerTransactionId?: string;
      outcomeStatus?: string;
    }
  ): WebhookClaimResult {
    const cleanKey = (key || '').trim();
    if (!cleanKey) {
      return { acquired: false, reason: 'INVALID_KEY' };
    }

    const existing = this.records.get(cleanKey);
    if (existing) {
      if (existing.state === 'PROCESSED') {
        return {
          acquired: false,
          reason: 'DUPLICATE_PROCESSED',
          state: 'PROCESSED',
          record: { ...existing },
        };
      }
      return {
        acquired: false,
        reason: 'CONCURRENT_IN_FLIGHT',
        state: 'CLAIMED',
        record: { ...existing },
      };
    }

    const claimToken = crypto.randomBytes(16).toString('hex');
    const record: WebhookIdempotencyRecord = {
      key: cleanKey,
      state: 'CLAIMED',
      claimToken,
      provider: metadata?.provider,
      orderReference: metadata?.orderReference,
      providerTransactionId: metadata?.providerTransactionId,
      outcomeStatus: metadata?.outcomeStatus,
      claimedAtMs: Date.now(),
    };
    this.records.set(cleanKey, record);

    return {
      acquired: true,
      claimToken,
      state: 'CLAIMED',
    };
  }

  /**
   * Promotes an active CLAIMED lock to PROCESSED strictly AFTER financial/order state changes commit.
   */
  commit(key: string, claimToken: string): boolean {
    const cleanKey = (key || '').trim();
    if (!cleanKey || !claimToken) return false;
    const existing = this.records.get(cleanKey);
    if (!existing || existing.claimToken !== claimToken) {
      return false;
    }
    existing.state = 'PROCESSED';
    existing.processedAtMs = Date.now();
    return true;
  }

  /**
   * Releases an uncommitted CLAIMED lock so recoverable failures can be retried cleanly by the gateway.
   */
  release(key: string, claimToken: string): boolean {
    const cleanKey = (key || '').trim();
    if (!cleanKey || !claimToken) return false;
    const existing = this.records.get(cleanKey);
    if (!existing || existing.state !== 'CLAIMED' || existing.claimToken !== claimToken) {
      return false;
    }
    return this.records.delete(cleanKey);
  }

  getRecord(key: string): WebhookIdempotencyRecord | undefined {
    const cleanKey = (key || '').trim();
    const entry = cleanKey ? this.records.get(cleanKey) : undefined;
    return entry ? { ...entry } : undefined;
  }

  hasProcessed(key: string): boolean {
    const cleanKey = (key || '').trim();
    if (!cleanKey) return false;
    return this.records.get(cleanKey)?.state === 'PROCESSED';
  }

  markProcessed(key: string): void {
    const claimed = this.claim(key);
    if (claimed.acquired) {
      this.commit(key, claimed.claimToken);
    }
  }

  /**
   * Test/maintenance helper to clear ephemeral keys between isolated unit tests.
   */
  clear(): void {
    this.records.clear();
  }
}

export const webhookIdempotency = new WebhookIdempotencyLedger();

export function verifyCurrencyMatch(expectedCurrency: string, receivedCurrency: string): boolean {
  if (!expectedCurrency || !receivedCurrency) return false;
  return expectedCurrency.trim().toUpperCase() === receivedCurrency.trim().toUpperCase();
}

/**
 * Hard fulfilment gate: an order must NEVER advance to fulfilment/supplier submission
 * unless payment has been authoritatively verified.
 */
const PAYMENT_VERIFIED_STATUSES = new Set<Order['status']>([
  'PAID',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
]);

export function isPaymentVerifiedForFulfilment(order: Pick<Order, 'status'>): boolean {
  return PAYMENT_VERIFIED_STATUSES.has(order.status);
}

export function isOrderAlreadyPaid(order: Pick<Order, 'status'>): boolean {
  return PAYMENT_VERIFIED_STATUSES.has(order.status);
}
