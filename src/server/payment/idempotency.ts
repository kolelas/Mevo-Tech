import { Order, PaymentProvider } from '../../types';

/**
 * In-memory webhook event idempotency ledger.
 * Prevents duplicate webhook replays from mutating order state or stock reservations twice.
 * Must be backed by a durable unique-constraint store (DB collection/table) before multi-instance production launch.
 */
class WebhookIdempotencyLedger {
  private processedKeys = new Set<string>();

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

  hasProcessed(key: string): boolean {
    if (!key) return false;
    return this.processedKeys.has(key);
  }

  markProcessed(key: string): void {
    if (!key) return;
    this.processedKeys.add(key);
  }

  /**
   * Test/maintenance helper to clear ephemeral keys between isolated unit tests.
   */
  clear(): void {
    this.processedKeys.clear();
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
