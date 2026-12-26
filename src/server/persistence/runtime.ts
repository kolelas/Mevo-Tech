import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { getPgPool, isPostgresConfigured } from '../../db/index.ts';

interface DurableRuntimeState {
  active: boolean;
  everActivated: boolean;
  schemaName?: string;
  poolOverride?: Pool;
  lastVerifiedAtMs?: number;
}

const VALID_SCHEMA_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const state: DurableRuntimeState = {
  active: false,
  everActivated: false,
};

export function setDurableRuntime(options: {
  active: boolean;
  schemaName?: string;
  poolOverride?: Pool;
}): void {
  if (options.schemaName && !VALID_SCHEMA_RE.test(options.schemaName)) {
    throw new Error(`Invalid PostgreSQL schema name "${options.schemaName}"`);
  }
  state.active = options.active;
  state.schemaName = options.schemaName;
  state.poolOverride = options.poolOverride;
  if (options.active) {
    state.everActivated = true;
    state.lastVerifiedAtMs = Date.now();
  }
}

export function isDurablePersistenceActive(): boolean {
  return state.active && (Boolean(state.poolOverride) || isPostgresConfigured());
}

export function hasDurableRuntimeBeenActivated(): boolean {
  return state.everActivated;
}

export function getActiveSchemaName(): string {
  return state.schemaName || 'public';
}

export function getRuntimePgPool(): Pool {
  return state.poolOverride ?? getPgPool();
}

export async function withPgClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const pool = getRuntimePgPool();
  const client = await pool.connect();
  try {
    if (state.schemaName) {
      await client.query(`SET search_path TO "${state.schemaName}"`);
    }
    return await fn(client);
  } finally {
    if (state.schemaName) {
      await client.query('SET search_path TO public').catch(() => {});
    }
    client.release();
  }
}

export async function withPgTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  return withPgClient(async (client) => {
    await client.query('BEGIN');
    try {
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    }
  });
}

export async function queryPg<R extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<R>> {
  return withPgClient((client) => client.query<R>(sql, params));
}
