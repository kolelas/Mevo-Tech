import crypto from 'crypto';
import { Order, PaymentProvider } from '../../types';
import { isDurablePersistenceActive, queryPg, withPgTransaction } from '../persistence/runtime';
import { getPaymentProvider } from './index';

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
  leaseExpiresAtMs?: number;
  processedAtMs?: number;
}

export type WebhookClaimResult =
  | {
      acquired: true;
      claimToken: string;
      state: 'CLAIMED';
      recoveredStaleLease?: boolean;
    }
  | {
      acquired: false;
      reason: 'DUPLICATE_PROCESSED' | 'CONCURRENT_IN_FLIGHT' | 'INVALID_KEY';
      state?: WebhookIdempotencyState;
      record?: WebhookIdempotencyRecord;
    };

export function buildWebhookIdempotencyKey(params: {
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
 * In-memory atomic claim/commit/release webhook idempotency ledger.
 *
 * Durability disclosure:
 * - `isDurable === false`: Records live only in process memory and are lost on restart or horizontal scaling.
 * - Live payment webhook/initiation endpoints outside explicit `development`/`test` must fail closed until a
 *   durable unique-constraint store (PostgreSQL) is provisioned and live payment credentials are verified.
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
    return buildWebhookIdempotencyKey(params);
  }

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
    const now = Date.now();
    const record: WebhookIdempotencyRecord = {
      key: cleanKey,
      state: 'CLAIMED',
      claimToken,
      provider: metadata?.provider,
      orderReference: metadata?.orderReference,
      providerTransactionId: metadata?.providerTransactionId,
      outcomeStatus: metadata?.outcomeStatus,
      claimedAtMs: now,
      leaseExpiresAtMs: now + 60_000,
    };
    this.records.set(cleanKey, record);

    return {
      acquired: true,
      claimToken,
      state: 'CLAIMED',
    };
  }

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

  clear(): void {
    this.records.clear();
  }
}

interface WebhookIdempotencyRow {
  id: number;
  provider: string;
  event_key: string;
  state: string;
  claim_token: string;
  order_reference: string | null;
  provider_transaction_id: string | null;
  outcome_status: string | null;
  claimed_at: Date;
  lease_expires_at: Date;
  processed_at: Date | null;
  lease_active?: boolean;
}

function mapRowToRecord(row: WebhookIdempotencyRow): WebhookIdempotencyRecord {
  return {
    key: row.event_key,
    state: row.state === 'PROCESSED' ? 'PROCESSED' : 'CLAIMED',
    claimToken: row.claim_token,
    provider: (row.provider || undefined) as PaymentProvider | undefined,
    orderReference: row.order_reference ?? undefined,
    providerTransactionId: row.provider_transaction_id ?? undefined,
    outcomeStatus: row.outcome_status ?? undefined,
    claimedAtMs: new Date(row.claimed_at).getTime(),
    leaseExpiresAtMs: new Date(row.lease_expires_at).getTime(),
    processedAtMs: row.processed_at ? new Date(row.processed_at).getTime() : undefined,
  };
}

/**
 * PostgreSQL-backed durable webhook idempotency ledger.
 * Enforces unique `(provider, event_key)` & `event_key` constraints, atomic claiming,
 * concurrent duplicate blocking, stale-claim lease expiry recovery, and permanent PROCESSED records.
 */
export class PostgresWebhookIdempotencyLedger {
  private readonly defaultLeaseMs: number;

  constructor(options: { defaultLeaseMs?: number } = {}) {
    this.defaultLeaseMs = options.defaultLeaseMs ?? 60_000;
  }

  get isDurable(): boolean {
    return isDurablePersistenceActive();
  }

  buildKey(params: {
    provider: PaymentProvider;
    providerTransactionId: string;
    status: string;
    orderReference: string;
  }): string {
    return buildWebhookIdempotencyKey(params);
  }

  async claimAsync(
    key: string,
    metadata?: {
      provider?: PaymentProvider;
      orderReference?: string;
      providerTransactionId?: string;
      outcomeStatus?: string;
      leaseMs?: number;
    }
  ): Promise<WebhookClaimResult> {
    const cleanKey = (key || '').trim();
    if (!cleanKey) {
      return { acquired: false, reason: 'INVALID_KEY' };
    }

    const provider = (metadata?.provider || cleanKey.split(':')[0] || 'payfast').toLowerCase();
    const claimToken = crypto.randomBytes(16).toString('hex');
    const leaseMs = Math.max(100, metadata?.leaseMs ?? this.defaultLeaseMs);

    return withPgTransaction(async (client) => {
      const inserted = await client.query<WebhookIdempotencyRow>(
        `INSERT INTO webhook_idempotency (
           provider, event_key, state, claim_token,
           order_reference, provider_transaction_id, outcome_status,
           claimed_at, lease_expires_at
         )
         VALUES ($1, $2, 'CLAIMED', $3, $4, $5, $6, NOW(), NOW() + ($7 * interval '1 millisecond'))
         ON CONFLICT DO NOTHING
         RETURNING *`,
        [
          provider,
          cleanKey,
          claimToken,
          metadata?.orderReference ?? null,
          metadata?.providerTransactionId ?? null,
          metadata?.outcomeStatus ?? null,
          leaseMs,
        ]
      );

      if (inserted.rows.length > 0) {
        return {
          acquired: true,
          claimToken,
          state: 'CLAIMED',
        };
      }

      const locked = await client.query<WebhookIdempotencyRow>(
        metadata?.providerTransactionId
          ? `SELECT *, (lease_expires_at > NOW()) AS lease_active
             FROM webhook_idempotency
             WHERE event_key = $1
                OR (provider = $2 AND provider_transaction_id = $3)
             ORDER BY CASE WHEN event_key = $1 THEN 0 ELSE 1 END
             LIMIT 1
             FOR UPDATE`
          : `SELECT *, (lease_expires_at > NOW()) AS lease_active
             FROM webhook_idempotency
             WHERE event_key = $1
             FOR UPDATE`,
        metadata?.providerTransactionId
          ? [cleanKey, provider, metadata.providerTransactionId]
          : [cleanKey]
      );

      const existing = locked.rows[0];
      if (!existing) {
        // Rare race where a prior uncommitted CLAIMED row was deleted between INSERT and SELECT FOR UPDATE
        const retryInsert = await client.query<WebhookIdempotencyRow>(
          `INSERT INTO webhook_idempotency (
             provider, event_key, state, claim_token,
             order_reference, provider_transaction_id, outcome_status,
             claimed_at, lease_expires_at
           )
           VALUES ($1, $2, 'CLAIMED', $3, $4, $5, $6, NOW(), NOW() + ($7 * interval '1 millisecond'))
           ON CONFLICT DO NOTHING
           RETURNING *`,
          [
            provider,
            cleanKey,
            claimToken,
            metadata?.orderReference ?? null,
            metadata?.providerTransactionId ?? null,
            metadata?.outcomeStatus ?? null,
            leaseMs,
          ]
        );
        if (retryInsert.rows.length > 0) {
          return { acquired: true, claimToken, state: 'CLAIMED' };
        }
        return { acquired: false, reason: 'CONCURRENT_IN_FLIGHT', state: 'CLAIMED' };
      }

      if (existing.state === 'PROCESSED') {
        return {
          acquired: false,
          reason: 'DUPLICATE_PROCESSED',
          state: 'PROCESSED',
          record: mapRowToRecord(existing),
        };
      }

      if (existing.lease_active) {
        return {
          acquired: false,
          reason: 'CONCURRENT_IN_FLIGHT',
          state: 'CLAIMED',
          record: mapRowToRecord(existing),
        };
      }

      // Expired lease: recover stale/abandoned claim atomically
      const takeover = await client.query<WebhookIdempotencyRow>(
        `UPDATE webhook_idempotency
         SET claim_token = $1,
             claimed_at = NOW(),
             lease_expires_at = NOW() + ($2 * interval '1 millisecond'),
             order_reference = COALESCE($3, order_reference),
             provider_transaction_id = COALESCE($4, provider_transaction_id),
             outcome_status = COALESCE($5, outcome_status)
         WHERE event_key = $6 AND state = 'CLAIMED'
         RETURNING *`,
        [
          claimToken,
          leaseMs,
          metadata?.orderReference ?? null,
          metadata?.providerTransactionId ?? null,
          metadata?.outcomeStatus ?? null,
          cleanKey,
        ]
      );

      if (takeover.rows.length > 0) {
        return {
          acquired: true,
          claimToken,
          state: 'CLAIMED',
          recoveredStaleLease: true,
        };
      }

      return {
        acquired: false,
        reason: 'CONCURRENT_IN_FLIGHT',
        state: 'CLAIMED',
        record: mapRowToRecord(existing),
      };
    });
  }

  async commitAsync(key: string, claimToken: string): Promise<boolean> {
    const cleanKey = (key || '').trim();
    if (!cleanKey || !claimToken) return false;
    const res = await queryPg<{ id: number }>(
      `UPDATE webhook_idempotency
       SET state = 'PROCESSED', processed_at = NOW()
       WHERE event_key = $1 AND state = 'CLAIMED' AND claim_token = $2
       RETURNING id`,
      [cleanKey, claimToken]
    );
    return (res.rowCount ?? res.rows.length) === 1;
  }

  async releaseAsync(key: string, claimToken: string): Promise<boolean> {
    const cleanKey = (key || '').trim();
    if (!cleanKey || !claimToken) return false;
    const res = await queryPg<{ id: number }>(
      `DELETE FROM webhook_idempotency
       WHERE event_key = $1 AND state = 'CLAIMED' AND claim_token = $2
       RETURNING id`,
      [cleanKey, claimToken]
    );
    return (res.rowCount ?? res.rows.length) === 1;
  }

  async getRecordAsync(key: string): Promise<WebhookIdempotencyRecord | undefined> {
    const cleanKey = (key || '').trim();
    if (!cleanKey) return undefined;
    const res = await queryPg<WebhookIdempotencyRow>(
      `SELECT * FROM webhook_idempotency WHERE event_key = $1 LIMIT 1`,
      [cleanKey]
    );
    return res.rows[0] ? mapRowToRecord(res.rows[0]) : undefined;
  }

  async hasProcessedAsync(key: string): Promise<boolean> {
    const cleanKey = (key || '').trim();
    if (!cleanKey) return false;
    const res = await queryPg<{ id: number }>(
      `SELECT id FROM webhook_idempotency WHERE event_key = $1 AND state = 'PROCESSED' LIMIT 1`,
      [cleanKey]
    );
    return res.rows.length > 0;
  }
}

export const webhookIdempotency = new WebhookIdempotencyLedger();
export const postgresWebhookIdempotency = new PostgresWebhookIdempotencyLedger();

export function isLivePaymentGatewayVerified(providerId?: PaymentProvider): boolean {
  if (process.env.PAYMENTS_LIVE_VERIFIED !== 'true') {
    return false;
  }
  if (!providerId) return true;
  try {
    return getPaymentProvider(providerId).isConfigured();
  } catch {
    return false;
  }
}

export function verifyCurrencyMatch(expectedCurrency: string, receivedCurrency: string): boolean {
  if (!expectedCurrency || !receivedCurrency) return false;
  return expectedCurrency.trim().toUpperCase() === receivedCurrency.trim().toUpperCase();
}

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
