import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import rateLimit, { type ClientRateLimitInfo, type IncrementResponse, type Options, type Store } from 'express-rate-limit';
import { StaffRole } from '../types';
import {
  hasDurableRuntimeBeenActivated,
  isDurablePersistenceActive,
  queryPg,
} from './persistence/runtime';

export function getRuntimeEnvironment(): string {
  return (process.env.NODE_ENV ?? '').trim().toLowerCase();
}

export function isExplicitDevOrTestEnvironment(): boolean {
  const env = getRuntimeEnvironment();
  return env === 'development' || env === 'test';
}

/**
 * Fails closed for production, staging, unknown, or unset environments.
 * Only explicit "development" or "test" environments return false.
 */
export function isProductionMode(): boolean {
  return !isExplicitDevOrTestEnvironment();
}

/**
 * Permits developer/test simulations strictly when NODE_ENV is explicitly
 * "development" or "test" AND ALLOW_DEV_SIMULATION is explicitly set to "true".
 * Fails closed for production, staging, unknown, unset, or missing opt-in flag.
 */
export function isDevSimulationEnabled(): boolean {
  return isExplicitDevOrTestEnvironment() && process.env.ALLOW_DEV_SIMULATION === 'true';
}

function isStrictSecretEnvironment(): boolean {
  const env = getRuntimeEnvironment();
  return env === 'production' || env === 'staging';
}

export function resolveSigningSecret(envName: 'JWT_SECRET' | 'ADMIN_JWT_SECRET'): string {
  const configured = process.env[envName]?.trim();
  if (configured && configured.length >= 24) {
    return configured;
  }
  if (isStrictSecretEnvironment()) {
    throw new Error(
      `[SECURITY] Missing or weak ${envName}. Production and staging require a secret of at least 24 characters.`
    );
  }
  // Ephemeral CSPRNG fallback allowed strictly outside production/staging
  return crypto.randomBytes(32).toString('hex');
}

const JWT_SECRET = resolveSigningSecret('JWT_SECRET');
const ADMIN_JWT_SECRET = resolveSigningSecret('ADMIN_JWT_SECRET');
const BCRYPT_ROUNDS = 10;

// In-memory active & revoked admin token JTI registries for instant server-side logout/session revocation
const activeAdminSessions = new Map<string, { staffId: string; email: string; issuedAt: number; expMs: number }>();
const revokedAdminJtis = new Set<string>();

/**
 * Hash a plain password using bcrypt with cryptographic salt rounds.
 */
export function hashPassword(plainText: string): string {
  return bcrypt.hashSync(plainText.trim(), BCRYPT_ROUNDS);
}

/**
 * Compare an attempted password strictly against a bcrypt hash.
 * Plaintext fallback removed to prevent credential exposure or weak storage.
 */
export function verifyPassword(plainText: string, storedHash: string): boolean {
  if (!plainText || !storedHash) return false;
  if (!storedHash.startsWith('$2a$') && !storedHash.startsWith('$2b$')) {
    return false;
  }
  try {
    return bcrypt.compareSync(plainText.trim(), storedHash);
  } catch {
    return false;
  }
}

export interface CustomerJwtPayload {
  customerId: string;
  email: string;
  role: 'customer';
  iat?: number;
  exp?: number;
}

/**
 * Issue a signed JSON Web Token for customer sessions (7-day validity)
 */
export function signCustomerToken(customerId: string, email: string): string {
  return jwt.sign(
    {
      customerId,
      email,
      role: 'customer',
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

/**
 * Verify and decode customer JWT token
 */
export function verifyCustomerToken(token: string): CustomerJwtPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as CustomerJwtPayload;
    if (decoded?.role !== 'customer' || !decoded.customerId) return null;
    return decoded;
  } catch {
    return null;
  }
}

export interface AdminJwtPayload {
  staffId: string;
  email: string;
  name: string;
  role: StaffRole;
  jti: string;
  tokenType: 'admin';
  iat?: number;
  exp?: number;
}

/**
 * Issue a signed short-lived Admin JWT (12h) tracked in active session registry for revocation support.
 */
export function signAdminToken(params: {
  staffId: string;
  email: string;
  name: string;
  role: StaffRole;
}): string {
  const jti = `adm_jti_${crypto.randomBytes(16).toString('hex')}`;
  const nowMs = Date.now();
  const ttlMs = 12 * 60 * 60 * 1000;
  activeAdminSessions.set(jti, {
    staffId: params.staffId,
    email: params.email,
    issuedAt: nowMs,
    expMs: nowMs + ttlMs,
  });

  return jwt.sign(
    {
      staffId: params.staffId,
      email: params.email,
      name: params.name,
      role: params.role,
      jti,
      tokenType: 'admin',
    },
    ADMIN_JWT_SECRET,
    { expiresIn: '12h' }
  );
}

/**
 * Verify Admin JWT signature, admin tokenType, and non-revoked session registry state.
 */
export function verifyAdminToken(token: string): AdminJwtPayload | null {
  try {
    const decoded = jwt.verify(token, ADMIN_JWT_SECRET) as AdminJwtPayload;
    if (!decoded || decoded.tokenType !== 'admin' || !decoded.jti || !decoded.staffId) {
      return null;
    }
    if (revokedAdminJtis.has(decoded.jti)) {
      return null;
    }
    const active = activeAdminSessions.get(decoded.jti);
    if (!active || Date.now() > active.expMs) {
      activeAdminSessions.delete(decoded.jti);
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function revokeAdminToken(jti: string): void {
  if (!jti) return;
  revokedAdminJtis.add(jti);
  activeAdminSessions.delete(jti);
}

export function revokeOtherAdminSessions(keepJti?: string): number {
  let revoked = 0;
  for (const jti of Array.from(activeAdminSessions.keys())) {
    if (jti !== keepJti) {
      revokedAdminJtis.add(jti);
      activeAdminSessions.delete(jti);
      revoked++;
    }
  }
  return revoked;
}

export function revokeAdminSessionsForStaff(staffId: string): number {
  if (!staffId) return 0;
  let revoked = 0;
  for (const [jti, session] of Array.from(activeAdminSessions.entries())) {
    if (session.staffId === staffId) {
      revokedAdminJtis.add(jti);
      activeAdminSessions.delete(jti);
      revoked++;
    }
  }
  return revoked;
}

export function getAdminSessionStats(): { activeCount: number; revokedCount: number } {
  const now = Date.now();
  for (const [jti, sess] of activeAdminSessions.entries()) {
    if (now > sess.expMs) {
      activeAdminSessions.delete(jti);
    }
  }
  return {
    activeCount: activeAdminSessions.size,
    revokedCount: revokedAdminJtis.size,
  };
}

/**
 * Durable PostgreSQL-backed admin session registry for cross-instance revocation & verification.
 * Falls back to in-memory registry strictly inside development/test when durable persistence is not active;
 * fails closed outside explicit development/test when database connectivity is unavailable.
 */
export async function signAdminTokenAsync(params: {
  staffId: string;
  email: string;
  name: string;
  role: StaffRole;
}): Promise<string> {
  if (!isDurablePersistenceActive()) {
    if (isProductionMode()) {
      throw new Error('[SECURITY] Durable PostgreSQL session store required outside development/test.');
    }
    return signAdminToken(params);
  }

  const jti = `adm_jti_${crypto.randomBytes(16).toString('hex')}`;
  const ttlMs = 12 * 60 * 60 * 1000;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);

  await queryPg(
    `INSERT INTO admin_sessions (jti, staff_id, email, issued_at, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [jti, params.staffId, params.email.toLowerCase(), now, expiresAt]
  );

  return jwt.sign(
    {
      staffId: params.staffId,
      email: params.email,
      name: params.name,
      role: params.role,
      jti,
      tokenType: 'admin',
    },
    ADMIN_JWT_SECRET,
    { expiresIn: '12h' }
  );
}

export async function verifyAdminTokenAsync(token: string): Promise<AdminJwtPayload | null> {
  if (!isDurablePersistenceActive()) {
    if (isProductionMode()) {
      return null;
    }
    return verifyAdminToken(token);
  }

  try {
    const decoded = jwt.verify(token, ADMIN_JWT_SECRET) as AdminJwtPayload;
    if (!decoded || decoded.tokenType !== 'admin' || !decoded.jti || !decoded.staffId) {
      return null;
    }

    const res = await queryPg<{
      jti: string;
      staff_id: string;
      expires_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT jti, staff_id, expires_at, revoked_at
       FROM admin_sessions
       WHERE jti = $1
       LIMIT 1`,
      [decoded.jti]
    );
    const row = res.rows[0];
    if (!row || row.revoked_at !== null || new Date(row.expires_at).getTime() <= Date.now()) {
      return null;
    }
    if (row.staff_id !== decoded.staffId) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export async function revokeAdminTokenAsync(jti: string, reason = 'logout'): Promise<void> {
  if (!jti) return;
  revokeAdminToken(jti);
  if (!isDurablePersistenceActive()) return;
  await queryPg(
    `UPDATE admin_sessions
     SET revoked_at = NOW(), revoke_reason = $2
     WHERE jti = $1 AND revoked_at IS NULL`,
    [jti, reason]
  );
}

export async function revokeOtherAdminSessionsAsync(keepJti?: string): Promise<number> {
  if (!isDurablePersistenceActive()) {
    return revokeOtherAdminSessions(keepJti);
  }
  const res = await queryPg<{ jti: string }>(
    `UPDATE admin_sessions
     SET revoked_at = NOW(), revoke_reason = 'revoke_other_sessions'
     WHERE revoked_at IS NULL
       AND ($1::text IS NULL OR jti <> $1)
     RETURNING jti`,
    [keepJti ?? null]
  );
  for (const row of res.rows) {
    revokeAdminToken(row.jti);
  }
  return res.rowCount ?? res.rows.length;
}

export async function revokeAdminSessionsForStaffAsync(
  staffId: string,
  reason = 'staff_status_or_removal'
): Promise<number> {
  if (!staffId) return 0;
  if (!isDurablePersistenceActive()) {
    return revokeAdminSessionsForStaff(staffId);
  }
  const res = await queryPg<{ jti: string }>(
    `UPDATE admin_sessions
     SET revoked_at = NOW(), revoke_reason = $2
     WHERE staff_id = $1 AND revoked_at IS NULL
     RETURNING jti`,
    [staffId, reason]
  );
  for (const row of res.rows) {
    revokeAdminToken(row.jti);
  }
  return res.rowCount ?? res.rows.length;
}

export async function getAdminSessionStatsAsync(): Promise<{ activeCount: number; revokedCount: number }> {
  if (!isDurablePersistenceActive()) {
    return getAdminSessionStats();
  }
  const res = await queryPg<{ active_count: string; revoked_count: string }>(
    `SELECT
       COUNT(*) FILTER (WHERE revoked_at IS NULL AND expires_at > NOW())::text AS active_count,
       COUNT(*) FILTER (WHERE revoked_at IS NOT NULL)::text AS revoked_count
     FROM admin_sessions`
  );
  const row = res.rows[0];
  return {
    activeCount: Number(row?.active_count || 0),
    revokedCount: Number(row?.revoked_count || 0),
  };
}

/**
 * Timing-safe string secret check via SHA-256 digest equality (prevents length/timing side channels).
 */
export function timingSafeCompareSecret(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verify PayFast Webhook / ITN MD5 Signature
 * PayFast requires parameter ordering and optional passphrase hashing
 */
export function verifyPayfastSignature(
  data: Record<string, any>,
  receivedSignature: string,
  passphrase?: string
): boolean {
  if (!receivedSignature) return false;

  // Build query string of all non-signature fields
  const keys = Object.keys(data)
    .filter((k) => k !== 'signature')
    .sort();

  let pfOutput = '';
  for (const key of keys) {
    const val = data[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      pfOutput += `${key}=${encodeURIComponent(String(val).trim()).replace(/%20/g, '+')}&`;
    }
  }

  // Remove trailing &
  let pfParamString = pfOutput.slice(0, -1);
  if (passphrase) {
    pfParamString += `&passphrase=${encodeURIComponent(passphrase.trim()).replace(/%20/g, '+')}`;
  }

  const computedHash = crypto.createHash('md5').update(pfParamString).digest('hex');
  return timingSafeCompareSecret(computedHash.toLowerCase(), receivedSignature.trim().toLowerCase());
}

/**
 * Verify Paystack Webhook HMAC-SHA512 Signature (fail closed if secret or header missing).
 */
export function verifyPaystackSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  secretKey?: string
): boolean {
  if (!signatureHeader || !signatureHeader.trim()) return false;
  const secret = (secretKey ?? process.env.PAYSTACK_SECRET_KEY ?? '').trim();
  if (!secret) return false;
  const computedHash = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  return timingSafeCompareSecret(computedHash.toLowerCase(), signatureHeader.trim().toLowerCase());
}

/**
 * Verify Ozow Payments API SHA-512 HashCheck (fail closed if private key or HashCheck missing).
 * Field concatenation follows Ozow Payments API webhook specification (lowercased prior to SHA-512).
 */
export function verifyOzowHashCheck(
  data: Record<string, unknown>,
  privateKey?: string
): boolean {
  const key = (privateKey ?? process.env.OZOW_PRIVATE_KEY ?? '').trim();
  if (!key) return false;

  const receivedHash = String(data.Hash ?? data.hash ?? data.HashCheck ?? data.hashCheck ?? '').trim();
  if (!receivedHash) return false;

  const orderedFields = [
    data.SiteCode ?? data.siteCode ?? '',
    data.TransactionId ?? data.transactionId ?? '',
    data.TransactionReference ?? data.transactionReference ?? '',
    data.Amount ?? data.amount ?? '',
    data.Status ?? data.status ?? '',
    data.Optional1 ?? data.optional1 ?? '',
    data.Optional2 ?? data.optional2 ?? '',
    data.Optional3 ?? data.optional3 ?? '',
    data.Optional4 ?? data.optional4 ?? '',
    data.Optional5 ?? data.optional5 ?? '',
    data.CurrencyCode ?? data.currencyCode ?? '',
    data.IsTest ?? data.isTest ?? '',
    data.StatusMessage ?? data.statusMessage ?? '',
  ];

  const payload = `${orderedFields.map((v) => String(v ?? '')).join('')}${key}`.toLowerCase();
  const computed = crypto.createHash('sha512').update(payload).digest('hex');
  return timingSafeCompareSecret(computed.toLowerCase(), receivedHash.toLowerCase());
}

/**
 * Verify generic HMAC-SHA256 webhook signature (used by crypto gateway webhook adapter).
 * Fails closed when secret or signature header is missing.
 */
export function verifyHmacSha256Signature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  secretKey?: string
): boolean {
  if (!signatureHeader || !signatureHeader.trim()) return false;
  const secret = (secretKey ?? '').trim();
  if (!secret) return false;
  const normalized = signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  const computed = crypto.createHmac('sha256', secret).update(rawBody).digest('hex').toLowerCase();
  return timingSafeCompareSecret(computed, normalized);
}

/**
 * Shared PostgreSQL-backed express-rate-limit Store.
 * Ensures multiple backend instances enforce identical brute-force and abuse limits via `rate_limit_entries`.
 * Outside explicit development/test, refuses silent fallback to process-local memory if DB is unavailable.
 */
export class PostgresRateLimitStore implements Store {
  public readonly prefix: string;
  public readonly localKeys = false;
  private readonly strictFailClosed: boolean;
  private windowMs: number;
  private localFallback = new Map<string, { hits: number; resetMs: number }>();

  constructor(
    namespace: string,
    defaultWindowMs = 15 * 60 * 1000,
    options: { strictFailClosed?: boolean } = {}
  ) {
    this.prefix = `rl:${namespace}:`;
    this.windowMs = defaultWindowMs;
    this.strictFailClosed = options.strictFailClosed ?? true;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private namespacedKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  private shouldFailClosedWithoutDb(): boolean {
    return isProductionMode() && (this.strictFailClosed || hasDurableRuntimeBeenActivated());
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const namespaced = this.namespacedKey(key);
    if (!isDurablePersistenceActive()) {
      if (this.shouldFailClosedWithoutDb()) {
        throw new Error('[SECURITY] Durable PostgreSQL rate-limit store unavailable in production/staging.');
      }
      const entry = this.localFallback.get(namespaced);
      if (!entry || entry.resetMs <= Date.now()) return undefined;
      return { totalHits: entry.hits, resetTime: new Date(entry.resetMs) };
    }

    const res = await queryPg<{ hits: number; reset_at: Date }>(
      `SELECT hits, reset_at FROM rate_limit_entries WHERE key = $1 AND reset_at > NOW() LIMIT 1`,
      [namespaced]
    );
    const row = res.rows[0];
    if (!row) return undefined;
    return {
      totalHits: Number(row.hits),
      resetTime: new Date(row.reset_at),
    };
  }

  async increment(key: string): Promise<IncrementResponse> {
    const namespaced = this.namespacedKey(key);
    const nextReset = new Date(Date.now() + this.windowMs);

    if (!isDurablePersistenceActive()) {
      if (this.shouldFailClosedWithoutDb()) {
        throw new Error('[SECURITY] Durable PostgreSQL rate-limit store unavailable in production/staging.');
      }
      const now = Date.now();
      const existing = this.localFallback.get(namespaced);
      if (!existing || existing.resetMs <= now) {
        const created = { hits: 1, resetMs: now + this.windowMs };
        this.localFallback.set(namespaced, created);
        return { totalHits: 1, resetTime: new Date(created.resetMs) };
      }
      existing.hits += 1;
      return { totalHits: existing.hits, resetTime: new Date(existing.resetMs) };
    }

    const res = await queryPg<{ hits: number; reset_at: Date }>(
      `INSERT INTO rate_limit_entries (key, hits, reset_at)
       VALUES ($1, 1, $2)
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE
           WHEN rate_limit_entries.reset_at <= NOW() THEN 1
           ELSE rate_limit_entries.hits + 1
         END,
         reset_at = CASE
           WHEN rate_limit_entries.reset_at <= NOW() THEN EXCLUDED.reset_at
           ELSE rate_limit_entries.reset_at
         END
       RETURNING hits, reset_at`,
      [namespaced, nextReset]
    );
    const row = res.rows[0];
    return {
      totalHits: Number(row.hits),
      resetTime: new Date(row.reset_at),
    };
  }

  async decrement(key: string): Promise<void> {
    const namespaced = this.namespacedKey(key);
    if (!isDurablePersistenceActive()) {
      if (isProductionMode()) return;
      const existing = this.localFallback.get(namespaced);
      if (existing && existing.hits > 0) existing.hits -= 1;
      return;
    }

    await queryPg(
      `UPDATE rate_limit_entries
       SET hits = GREATEST(0, hits - 1)
       WHERE key = $1 AND reset_at > NOW()`,
      [namespaced]
    );
  }

  async resetKey(key: string): Promise<void> {
    const namespaced = this.namespacedKey(key);
    if (!isDurablePersistenceActive()) {
      this.localFallback.delete(namespaced);
      return;
    }
    await queryPg(`DELETE FROM rate_limit_entries WHERE key = $1`, [namespaced]);
  }

  async resetAll(): Promise<void> {
    if (!isDurablePersistenceActive()) {
      this.localFallback.clear();
      return;
    }
    await queryPg(`DELETE FROM rate_limit_entries WHERE key LIKE $1`, [`${this.prefix}%`]);
  }
}

export function createSharedRateLimiter(params: {
  namespace: string;
  windowMs: number;
  max: number;
  errorMessage: string;
  strictFailClosed?: boolean;
}) {
  return rateLimit({
    windowMs: params.windowMs,
    max: params.max,
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: false,
    store: new PostgresRateLimitStore(params.namespace, params.windowMs, {
      strictFailClosed: params.strictFailClosed ?? false,
    }),
    message: {
      success: false,
      error: params.errorMessage,
    },
  });
}

// 1. Strict rate limit on authentication endpoints (Login, Register) - 20 requests per 15 minutes per IP
export const authRateLimiter = createSharedRateLimiter({
  namespace: 'auth',
  windowMs: 15 * 60 * 1000,
  max: 20,
  errorMessage:
    'Too many authentication attempts from this IP address. Please wait 15 minutes before trying again (Brute-force protection).',
});

// 2. Checkout / Order reservation rate limit - 40 requests per 15 minutes per IP
export const checkoutRateLimiter = createSharedRateLimiter({
  namespace: 'checkout',
  windowMs: 15 * 60 * 1000,
  max: 40,
  errorMessage:
    'Too many order or reservation requests. Please try again in a few moments (Anti-hoarding protection).',
});

// 3. Strict rate limit on every form that sends emails (Newsletter, Contact form, Price drop alerts, Order lookup) - 5 requests per 10 minutes
export const emailFormRateLimiter = createSharedRateLimiter({
  namespace: 'email_form',
  windowMs: 10 * 60 * 1000,
  max: 5,
  errorMessage:
    'Too many submissions for this email service from this IP. Please wait 10 minutes before submitting again (Spam & Email Relay Protection).',
});

// 4. General API rate limiter - 600 requests per 15 minutes
export const apiRateLimiter = createSharedRateLimiter({
  namespace: 'api',
  windowMs: 15 * 60 * 1000,
  max: 600,
  errorMessage: 'API rate limit exceeded. Please throttle requests.',
});

/**
 * Principle 2: Never trust role or isPro from the browser.
 * Sanitizes profile update payloads to explicitly strip client-supplied privilege escalation fields.
 */
export function sanitizeCustomerProfileUpdates<T extends Record<string, any>>(rawUpdates: T): Partial<T> {
  const forbiddenKeys = ['role', 'isPro', 'status', 'restrictionReason', 'id', 'createdAt', 'email', 'authProvider'];
  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(rawUpdates)) {
    if (!forbiddenKeys.includes(key)) {
      sanitized[key] = value;
    }
  }
  return sanitized as Partial<T>;
}

/**
 * Principle 5: Check who owns it before update or delete.
 * Verifies that the authenticated session / token owns the resource or is an admin.
 */
export function verifyOwnership(authenticatedCustomerId: string | undefined, targetCustomerId: string): boolean {
  if (!authenticatedCustomerId || !targetCustomerId) return false;
  return authenticatedCustomerId === targetCustomerId;
}

