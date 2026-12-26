import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresPoolSignature: string | undefined;
}

export type AppDb = ReturnType<typeof drizzle<typeof schema>>;

function readPoolConfigFromEnv(): { config: PoolConfig; signature: string } | null {
  const host = process.env['SQL_HOST']?.trim();
  const user = process.env['SQL_USER']?.trim();
  const database = process.env['SQL_DB_NAME']?.trim();
  const password = process.env['SQL_PASSWORD'];
  const rawPort = process.env['SQL_PORT']?.trim();

  if (!host || !user || !database || password === undefined) {
    return null;
  }

  const parsedPort = rawPort && /^\d+$/.test(rawPort) ? Number(rawPort) : undefined;
  const config: PoolConfig = {
    host,
    ...(parsedPort ? { port: parsedPort } : {}),
    user,
    password,
    database,
    max: 15,
    connectionTimeoutMillis: 15000,
  };

  const signature = `${host}|${parsedPort ?? 'socket'}|${user}|${database}`;
  return { config, signature };
}

export function isPostgresConfigured(): boolean {
  return readPoolConfigFromEnv() !== null;
}

/**
 * Lazy singleton pg.Pool using Cloud SQL / PostgreSQL object configuration.
 * Never calls pool.connect() at module import time.
 */
export function getPgPool(): Pool {
  const resolved = readPoolConfigFromEnv();
  if (!resolved) {
    throw new Error(
      '[DB] PostgreSQL environment variables are not configured (expected SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME).'
    );
  }

  if (globalThis._postgresPool && globalThis._postgresPoolSignature === resolved.signature) {
    return globalThis._postgresPool;
  }

  if (globalThis._postgresPool && globalThis._postgresPoolSignature !== resolved.signature) {
    const stale = globalThis._postgresPool;
    globalThis._postgresPool = undefined;
    globalThis._postgresPoolSignature = undefined;
    void stale.end().catch(() => {});
  }

  const pool = new Pool(resolved.config);
  globalThis._postgresPool = pool;
  globalThis._postgresPoolSignature = resolved.signature;
  return pool;
}

export function getDb(): AppDb {
  return drizzle(getPgPool(), { schema });
}

export async function verifyDatabaseConnection(): Promise<{
  connected: boolean;
  latencyMs?: number;
  error?: string;
}> {
  if (!isPostgresConfigured()) {
    return { connected: false, error: 'SQL_* environment variables are not configured.' };
  }
  const start = Date.now();
  try {
    const pool = getPgPool();
    await pool.query('SELECT 1 AS ok');
    return { connected: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      connected: false,
      error: err instanceof Error ? err.message : 'Database connectivity check failed',
    };
  }
}

export async function closeDatabasePool(): Promise<void> {
  if (globalThis._postgresPool) {
    const pool = globalThis._postgresPool;
    globalThis._postgresPool = undefined;
    globalThis._postgresPoolSignature = undefined;
    await pool.end();
  }
}

export { schema };
