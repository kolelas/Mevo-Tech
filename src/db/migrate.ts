import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { Pool, PoolClient } from 'pg';
import { getPgPool } from './index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../drizzle');

export interface MigrationOptions {
  /** Optional target schema (used by tests to isolate schemas cleanly without touching public). */
  schemaName?: string;
  pool?: Pool;
}

const VALID_SCHEMA_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export async function runSqlMigrations(options: MigrationOptions = {}): Promise<string[]> {
  const pool = options.pool ?? getPgPool();
  const schemaName = options.schemaName?.trim();
  if (schemaName && !VALID_SCHEMA_RE.test(schemaName)) {
    throw new Error(`Invalid schema name "${schemaName}"`);
  }

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const client: PoolClient = await pool.connect();
  const applied: string[] = [];
  try {
    if (schemaName) {
      await client.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);
      await client.query(`SET search_path TO "${schemaName}", public`);
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id text PRIMARY KEY NOT NULL,
        applied_at timestamp NOT NULL DEFAULT now()
      );
    `);

    const existingRows = await client.query<{ id: string }>('SELECT id FROM schema_migrations');
    const alreadyApplied = new Set(existingRows.rows.map((r) => r.id));

    for (const file of files) {
      const sqlContent = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      await client.query('BEGIN');
      try {
        // Re-running idempotent IF NOT EXISTS DDL ensures any new schema starts clean too
        await client.query(sqlContent);
        if (!alreadyApplied.has(file)) {
          await client.query('INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [file]);
          applied.push(file);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }

    return applied;
  } finally {
    if (schemaName) {
      await client.query('SET search_path TO public').catch(() => {});
    }
    client.release();
  }
}

export interface VerifySchemaResult {
  ready: boolean;
  missingTables: string[];
}

export const REQUIRED_BATCH2_TABLES = [
  'products',
  'users',
  'orders',
  'payment_attempts',
  'reservations',
  'stock_movements',
  'reviews',
  'coupons',
  'promotions',
  'price_alerts',
  'abandoned_carts',
  'staff_members',
  'admin_bootstrap_config',
  'admin_sessions',
  'webhook_idempotency',
  'rate_limit_entries',
  'support_tickets',
  'audit_logs',
  'third_party_ads',
  'customer_behavior_events',
  'session_customer_links',
  'store_settings',
  'shipping_methods',
] as const;

export async function verifyRequiredSchema(options: MigrationOptions = {}): Promise<VerifySchemaResult> {
  const pool = options.pool ?? getPgPool();
  const targetSchema = options.schemaName?.trim() || 'public';
  const result = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = $1`,
    [targetSchema]
  );
  const existing = new Set(result.rows.map((r) => r.table_name));
  const missingTables = REQUIRED_BATCH2_TABLES.filter((t) => !existing.has(t));
  return {
    ready: missingTables.length === 0,
    missingTables,
  };
}
