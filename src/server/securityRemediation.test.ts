import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import { apiRouter } from './api';
import { db } from './db';
import { resolveSigningSecret, signAdminToken } from './security';

async function withTempEnv<T>(
  overrides: Partial<Record<'NODE_ENV' | 'JWT_SECRET' | 'ADMIN_JWT_SECRET', string | undefined>>,
  fn: () => Promise<T> | T
): Promise<T> {
  const prev = {
    NODE_ENV: process.env.NODE_ENV,
    JWT_SECRET: process.env.JWT_SECRET,
    ADMIN_JWT_SECRET: process.env.ADMIN_JWT_SECRET,
  };
  try {
    for (const [key, val] of Object.entries(overrides)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    return await fn();
  } finally {
    for (const [key, val] of Object.entries(prev)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }
}

async function withApiServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
}

// =========================================================================
// 1. Stock Manipulation Prevention (Negative / Zero / Non-Integer Qty)
// =========================================================================

test('Stock Reservation Unit & HTTP: rejects negative, zero, non-integer, and oversized quantities without altering stock', async () => {
  const product = db.getProducts().find((p) => p.onHandQuantity - p.reservedQuantity >= 2);
  assert.ok(product, 'seeded available product required');
  const targetId: string = product!.id;
  const initialReserved: number = product!.reservedQuantity;

  for (const badQty of [-5, 0, 1.5, 101, NaN]) {
    const unitRes = db.reserveStock({
      sessionId: 'sess_bad_qty',
      items: [{ productId: targetId, quantity: badQty }],
    });
    assert.equal(unitRes.success, false, `reserveStock must reject quantity=${String(badQty)}`);
    assert.match(unitRes.error || '', /positive integer between 1 and 100/i);
    const afterUnit = db.getProducts({ onlyActive: false }).find((item) => item.id === targetId);
    assert.equal(
      afterUnit?.reservedQuantity,
      initialReserved,
      `reservedQuantity must not change on quantity=${String(badQty)}`
    );
  }

  await withApiServer(async (baseUrl: string) => {
    for (const badQty of [-3, 0, 2.5, 250]) {
      const response = await fetch(`${baseUrl}/api/checkout/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'sess_http_bad_qty',
          items: [{ productId: targetId, quantity: badQty }],
        }),
      });
      assert.equal(response.status, 400, `HTTP /checkout/reserve must return 400 for qty=${String(badQty)}`);
      const afterHttp = db.getProducts({ onlyActive: false }).find((item) => item.id === targetId);
      assert.equal(afterHttp?.reservedQuantity, initialReserved);
    }
  });
});

// =========================================================================
// 2. OTP Redaction, Production Disclosure Suppression & Attempt Lockout
// =========================================================================

test('Customer OTP Integrity: never attached to CustomerAccount, redacted from production HTTP responses, and locked after 5 wrong attempts', async () => {
  const email = `otp_sec_${Date.now()}@example.com`;
  const regResult = db.registerCustomer({
    name: 'OTP Hardening User',
    email,
    password: 'StrongPassword#2026',
  });
  assert.equal(regResult.success, true);
  assert.ok(regResult.customer);
  assert.equal('emailVerificationCode' in (regResult.customer as unknown as Record<string, unknown>), false);
  assert.equal('passwordHash' in (regResult.customer as unknown as Record<string, unknown>), false);

  const fetched = db.getCustomerByEmail(email);
  assert.ok(fetched);
  assert.equal('emailVerificationCode' in (fetched as unknown as Record<string, unknown>), false);

  // 5 invalid guesses must lock out the active code (even the right code must fail after 5 failures)
  const activeCode = regResult.verificationCode!;
  for (let i = 0; i < 5; i++) {
    const attempt = db.verifyCustomerEmail(email, '000000');
    assert.equal(attempt.success, false);
  }
  const afterLockout = db.verifyCustomerEmail(email, activeCode);
  assert.equal(afterLockout.success, false);
  assert.match(afterLockout.error || '', /Too many failed|Request a new/i);

  // Resend unlocks with a fresh 6-digit code
  const resent = db.resendVerificationCode(email);
  assert.equal(resent.success, true);
  const verified = db.verifyCustomerEmail(email, resent.verificationCode!);
  assert.equal(verified.success, true);
  assert.equal('emailVerificationCode' in (verified.customer as unknown as Record<string, unknown>), false);

  // Production HTTP responses must NEVER disclose verificationCode in JSON
  await withApiServer(async (baseUrl) => {
    const prodEmail = `otp_http_${Date.now()}@example.com`;
    await withTempEnv({ NODE_ENV: 'production' }, async () => {
      const regHttp = await fetch(`${baseUrl}/api/customer/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Prod HTTP OTP Check',
          email: prodEmail,
          password: 'StrongPassword#2026',
        }),
      });
      assert.equal(regHttp.status, 200);
      const regJson = (await regHttp.json()) as Record<string, unknown>;
      assert.equal('verificationCode' in regJson, false, 'verificationCode must not be disclosed in production JSON');

      const resendHttp = await fetch(`${baseUrl}/api/customer/resend-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: prodEmail }),
      });
      assert.equal(resendHttp.status, 200);
      const resendJson = (await resendHttp.json()) as Record<string, unknown>;
      assert.equal('verificationCode' in resendJson, false, 'resend-code must not disclose OTP in production JSON');
    });
  });
});

// =========================================================================
// 3. Unauthenticated Cart Email Spoofing Guard
// =========================================================================

test('Cart Spoofing Guard: rejects unauthenticated /cart/sync and /cart/abandon targeting registered customer emails', async () => {
  await withApiServer(async (baseUrl) => {
    const syncRes = await fetch(`${baseUrl}/api/cart/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess_spoof_attempt',
        customerEmail: 'blacquebeat@gmail.com',
        items: [],
      }),
    });
    assert.equal(syncRes.status, 403);

    const abandonRes = await fetch(`${baseUrl}/api/cart/abandon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess_spoof_attempt',
        customerEmail: 'blacquebeat@gmail.com',
        reason: 'Spoof attempt',
      }),
    });
    assert.equal(abandonRes.status, 403);
  });
});

// =========================================================================
// 4. Production / Staging JWT Signing Secret Enforcement
// =========================================================================

test('Signing Secret Enforcement: production and staging fail closed when JWT secrets are missing or weak', async () => {
  for (const strictEnv of ['production', 'staging']) {
    await withTempEnv({ NODE_ENV: strictEnv, JWT_SECRET: undefined, ADMIN_JWT_SECRET: undefined }, () => {
      assert.throws(() => resolveSigningSecret('JWT_SECRET'), /Missing or weak JWT_SECRET/);
      assert.throws(() => resolveSigningSecret('ADMIN_JWT_SECRET'), /Missing or weak ADMIN_JWT_SECRET/);
    });

    await withTempEnv({ NODE_ENV: strictEnv, JWT_SECRET: 'too_short_secret' }, () => {
      assert.throws(() => resolveSigningSecret('JWT_SECRET'), /Missing or weak JWT_SECRET/);
    });

    await withTempEnv(
      { NODE_ENV: strictEnv, JWT_SECRET: 'a_very_strong_production_secret_key_12345' },
      () => {
        assert.equal(resolveSigningSecret('JWT_SECRET'), 'a_very_strong_production_secret_key_12345');
      }
    );
  }
});

// =========================================================================
// 5. Zod Request Validation & Production 500 Internal Error Redaction
// =========================================================================

test('Zod Validation & Error Redaction: malformed admin/customer payloads return 400 and production 500s hide internal stack messages', async () => {
  const adminToken = signAdminToken({
    staffId: 'staff_owner_1',
    email: 'founder@mevotech.co.za',
    name: 'Mevo Founder',
    role: 'owner',
  });
  const product = db.getProducts()[0];
  assert.ok(product);

  await withApiServer(async (baseUrl) => {
    // Non-6-digit OTP format rejected by Zod
    const badOtp = await fetch(`${baseUrl}/api/customer/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'blacquebeat@gmail.com', code: 'abc' }),
    });
    assert.equal(badOtp.status, 400);

    // Invalid admin inventory adjustment (zero delta + unknown type)
    const badInv = await fetch(`${baseUrl}/api/admin/inventory/${product.id}/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ quantityChange: 0, type: 'BOGUS' }),
    });
    assert.equal(badInv.status, 400);

    // Invalid admin staff creation (short password, bad role)
    const badStaff = await fetch(`${baseUrl}/api/admin/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Bad Staff',
        email: 'badstaff@mevotech.co.za',
        role: 'super_root_hacker',
        password: '123',
      }),
    });
    assert.equal(badStaff.status, 400);

    // Production 500 error redaction
    const originalGetBanners = db.getActivePromotionalBanners.bind(db);
    (db as unknown as { getActivePromotionalBanners: () => unknown }).getActivePromotionalBanners = () => {
      throw new Error('Sensitive internal connection detail sql://secret');
    };
    try {
      await withTempEnv({ NODE_ENV: 'production' }, async () => {
        const res = await fetch(`${baseUrl}/api/promotions/active`);
        assert.equal(res.status, 500);
        const body = (await res.json()) as { error: string };
        assert.equal(body.error, 'Internal server error.');
        assert.equal(body.error.includes('Sensitive'), false);
      });
    } finally {
      (db as unknown as { getActivePromotionalBanners: () => unknown }).getActivePromotionalBanners =
        originalGetBanners;
    }
  });
});
