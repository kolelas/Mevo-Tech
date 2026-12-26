import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'http';
import express from 'express';
import { apiRouter } from './api';
import { db } from './db';
import {
  isDevSimulationEnabled,
  isExplicitDevOrTestEnvironment,
  isProductionMode,
  signCustomerToken,
} from './security';
import {
  createCspNonceMiddleware,
  createSecurityHeadersMiddleware,
  parseTrustedFrameAncestors,
} from './securityHeaders';
import { PayFastProvider } from './payment/payfast';
import { PaystackProvider } from './payment/paystack';
import { OzowProvider } from './payment/ozow';
import { PayflexProvider } from './payment/payflex';
import { CryptoPaymentProvider } from './payment/crypto';
import { webhookIdempotency } from './payment/idempotency';
import { Order } from '../types';

async function withTempEnv<T>(
  overrides: { NODE_ENV?: string | undefined; ALLOW_DEV_SIMULATION?: string | undefined },
  fn: () => Promise<T> | T
): Promise<T> {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowSim = process.env.ALLOW_DEV_SIMULATION;
  try {
    if ('NODE_ENV' in overrides) {
      if (overrides.NODE_ENV === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = overrides.NODE_ENV;
    }
    if ('ALLOW_DEV_SIMULATION' in overrides) {
      if (overrides.ALLOW_DEV_SIMULATION === undefined) delete process.env.ALLOW_DEV_SIMULATION;
      else process.env.ALLOW_DEV_SIMULATION = overrides.ALLOW_DEV_SIMULATION;
    }
    return await fn();
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevAllowSim === undefined) delete process.env.ALLOW_DEV_SIMULATION;
    else process.env.ALLOW_DEV_SIMULATION = prevAllowSim;
  }
}

async function withExpressApp(
  app: express.Express,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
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

function createApiTestApp(): express.Express {
  const app = express();
  app.use(
    express.json({
      verify: (req: express.Request & { rawBody?: string }, _res, buf) => {
        if (buf && buf.length > 0) req.rawBody = buf.toString('utf8');
      },
    })
  );
  app.use(
    express.urlencoded({
      extended: true,
      verify: (req: express.Request & { rawBody?: string }, _res, buf) => {
        if (buf && buf.length > 0) req.rawBody = buf.toString('utf8');
      },
    })
  );
  app.use('/api', apiRouter);
  return app;
}

function makeOrder(reference: string, customerId: string, customerEmail: string, totalCents = 150000): Order {
  const now = new Date().toISOString();
  return {
    id: `ord_b1v_${reference}`,
    reference,
    customerId,
    customerEmail,
    customerName: 'Verification Buyer',
    customerPhone: '+27 82 000 0000',
    status: 'PENDING_PAYMENT',
    items: [
      {
        productId: 'prod_b1v',
        sku: 'MEV-B1V-01',
        name: 'Verification Tech Accessory',
        brand: 'Mevo',
        unitPriceCents: totalCents,
        quantity: 1,
        totalCents,
        taxCents: Math.round(totalCents - totalCents / 1.15),
      },
    ],
    subtotalCents: totalCents,
    discountCents: 0,
    shippingCents: 0,
    taxCents: Math.round(totalCents - totalCents / 1.15),
    totalCents,
    currency: 'ZAR',
    shippingAddress: {
      fullName: 'Verification Buyer',
      email: customerEmail,
      phone: '+27 82 000 0000',
      streetAddress: '10 Security Way',
      suburb: 'Sandton',
      city: 'Johannesburg',
      province: 'Gauteng',
      postalCode: '2196',
    },
    shippingMethod: {
      id: 'standard',
      name: 'Standard',
      description: 'Test shipping',
      priceCents: 0,
      estimatedDelivery: '2 days',
    },
    paymentMethod: 'payfast',
    paymentAttempts: [],
    statusHistory: [
      {
        status: 'PENDING_PAYMENT',
        note: 'Order created for Batch 1 verification',
        updatedBy: 'Test Suite',
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

// =========================================================================
// 1. Simulation Environment Gate Matrix (Unit + Authenticated HTTP Checks)
// =========================================================================

test('Simulation Gate Unit: explicit allowlist for dev/test only, fail-closed everywhere else', async () => {
  await withTempEnv({ NODE_ENV: 'development', ALLOW_DEV_SIMULATION: 'true' }, () => {
    assert.equal(isExplicitDevOrTestEnvironment(), true);
    assert.equal(isProductionMode(), false);
    assert.equal(isDevSimulationEnabled(), true);
  });

  await withTempEnv({ NODE_ENV: 'development', ALLOW_DEV_SIMULATION: undefined }, () => {
    assert.equal(isDevSimulationEnabled(), false);
  });

  await withTempEnv({ NODE_ENV: 'development', ALLOW_DEV_SIMULATION: 'false' }, () => {
    assert.equal(isDevSimulationEnabled(), false);
  });

  await withTempEnv({ NODE_ENV: 'test', ALLOW_DEV_SIMULATION: 'true' }, () => {
    assert.equal(isExplicitDevOrTestEnvironment(), true);
    assert.equal(isProductionMode(), false);
    assert.equal(isDevSimulationEnabled(), true);
  });

  await withTempEnv({ NODE_ENV: 'test', ALLOW_DEV_SIMULATION: undefined }, () => {
    assert.equal(isDevSimulationEnabled(), false);
  });

  for (const blockedEnv of ['staging', 'production', 'preview', 'qa', '', undefined]) {
    await withTempEnv({ NODE_ENV: blockedEnv, ALLOW_DEV_SIMULATION: 'true' }, () => {
      assert.equal(isExplicitDevOrTestEnvironment(), false, `expected ${String(blockedEnv)} not dev/test`);
      assert.equal(isProductionMode(), true, `expected ${String(blockedEnv)} to fail closed`);
      assert.equal(
        isDevSimulationEnabled(),
        false,
        `expected simulation rejected in env=${String(blockedEnv)}`
      );
    });
  }
});

test('Simulation Gate HTTP: dev/test allowed when opted-in; staging/prod/unknown rejected even for authenticated customer & admin', async () => {
  const customer = db.getCustomerByEmail('blacquebeat@gmail.com');
  assert.ok(customer, 'seeded customer should exist');
  const customerToken = signCustomerToken(customer!.id, customer!.email);

  const adminAuth = db.authenticateAdmin({
    email: 'founder@mevotech.co.za',
    password: 'StrongOwnerPassword#2026',
  });
  const adminToken = adminAuth.success ? adminAuth.token : undefined;

  const sampleProductId = db.getProducts()[0]?.id;

  await withExpressApp(createApiTestApp(), async (baseUrl) => {
    // Development simulation works when explicitly permitted
    const refDevOk = 'MEV-B1V-DEVOK';
    db.createOrder(makeOrder(refDevOk, customer!.id, customer!.email));
    await withTempEnv({ NODE_ENV: 'development', ALLOW_DEV_SIMULATION: 'true' }, async () => {
      const res = await fetch(`${baseUrl}/api/payments/simulate-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({ orderReference: refDevOk, outcome: 'SUCCESS' }),
      });
      assert.equal(res.status, 200);
      assert.equal(db.getOrderByReference(refDevOk)?.status, 'PAID');
    });

    // Test simulation works when explicitly permitted
    const refTestOk = 'MEV-B1V-TESTOK';
    db.createOrder(makeOrder(refTestOk, customer!.id, customer!.email));
    await withTempEnv({ NODE_ENV: 'test', ALLOW_DEV_SIMULATION: 'true' }, async () => {
      const res = await fetch(`${baseUrl}/api/payments/simulate-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({ orderReference: refTestOk, outcome: 'SUCCESS' }),
      });
      assert.equal(res.status, 200);
      assert.equal(db.getOrderByReference(refTestOk)?.status, 'PAID');
    });

    // Development/test without explicit ALLOW_DEV_SIMULATION=true rejected
    for (const env of ['development', 'test']) {
      const refDisabled = `MEV-B1V-NOFLAG-${env.toUpperCase()}`;
      db.createOrder(makeOrder(refDisabled, customer!.id, customer!.email));
      await withTempEnv({ NODE_ENV: env, ALLOW_DEV_SIMULATION: undefined }, async () => {
        const res = await fetch(`${baseUrl}/api/payments/simulate-webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customerToken}`,
          },
          body: JSON.stringify({ orderReference: refDisabled, outcome: 'SUCCESS' }),
        });
        assert.equal(res.status, 403);
        assert.equal(db.getOrderByReference(refDisabled)?.status, 'PENDING_PAYMENT');
      });
    }

    // Staging, production, and unknown environments rejected EVEN WITH authenticated customer JWT and ALLOW_DEV_SIMULATION=true
    for (const env of ['staging', 'production', 'preview', '', undefined]) {
      const label = env === undefined ? 'UNSET' : env === '' ? 'EMPTY' : env.toUpperCase();
      const refBlocked = `MEV-B1V-BLK-${label}`;
      db.createOrder(makeOrder(refBlocked, customer!.id, customer!.email));

      await withTempEnv({ NODE_ENV: env, ALLOW_DEV_SIMULATION: 'true' }, async () => {
        // Customer cannot bypass environment gate on payment simulation
        const paySimRes = await fetch(`${baseUrl}/api/payments/simulate-webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customerToken}`,
          },
          body: JSON.stringify({ orderReference: refBlocked, outcome: 'SUCCESS' }),
        });
        assert.equal(paySimRes.status, 403, `customer bypassed payment simulation in env=${label}`);
        assert.equal(db.getOrderByReference(refBlocked)?.status, 'PENDING_PAYMENT');

        // Unverified direct social-login also rejected outside explicit dev/test
        const socialRes = await fetch(`${baseUrl}/api/customer/social-login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'google',
            email: 'spoof@example.com',
            name: 'Spoofed User',
          }),
        });
        assert.equal(socialRes.status, 403, `social-login allowed in env=${label}`);

        // Admin cannot bypass environment gate on price-drop simulator
        if (adminToken && sampleProductId) {
          const priceSimRes = await fetch(
            `${baseUrl}/api/products/${encodeURIComponent(sampleProductId)}/simulate-price-drop`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${adminToken}`,
              },
              body: JSON.stringify({ newPriceCents: 9900 }),
            }
          );
          assert.equal(priceSimRes.status, 403, `admin bypassed price simulation in env=${label}`);
        }
      });
    }
  });
});

// =========================================================================
// 2. HTTP Security Headers (CSP, Framing, Nonce, Untrusted Origin/Referer)
// =========================================================================

test('Security Headers Unit: parseTrustedFrameAncestors strictly validates exact HTTPS origins', () => {
  const parsed = parseTrustedFrameAncestors(
    [
      'https://aistudio.google.com',
      'https://ais-preview.example.run.app/',
      '*',
      'https://*.wildcard.example.com',
      'http://insecure.example.com',
      'https://withpath.example.com/embed',
      'https://withquery.example.com?foo=1',
      'https://user:pass@creds.example.com',
      "'self'",
      "'none'",
      'not-a-url',
      'https://aistudio.google.com',
    ].join(', ')
  );

  assert.deepEqual(parsed, [
    'https://aistudio.google.com',
    'https://ais-preview.example.run.app',
  ]);
});

test('Security Headers HTTP: production default enforces strict CSP, frame-ancestors none, DENY, and ignores spoofed Origin/Referer', async () => {
  const app = express();
  app.use(createCspNonceMiddleware());
  app.use(createSecurityHeadersMiddleware({ nodeEnv: 'production', previewFrameAncestors: '' }));
  app.get('/probe', (_req, res) => {
    res.json({ nonce: res.locals.cspNonce });
  });

  await withExpressApp(app, async (baseUrl) => {
    const res1 = await fetch(`${baseUrl}/probe`, {
      headers: {
        Origin: 'https://evil.example',
        Referer: 'https://evil.example/attack',
      },
    });
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as { nonce: string };
    const csp1 = res1.headers.get('content-security-policy') || '';
    const xfo = res1.headers.get('x-frame-options');
    const coop = res1.headers.get('cross-origin-opener-policy');

    assert.ok(csp1.includes("default-src 'self'"), 'CSP must set default-src self');
    assert.ok(csp1.includes("object-src 'none'"), 'CSP must block objects');
    assert.ok(csp1.includes("base-uri 'self'"), 'CSP must restrict base-uri');
    assert.ok(csp1.includes("frame-ancestors 'none'"), 'CSP must deny framing by default in production');
    assert.ok(csp1.includes(`'nonce-${body1.nonce}'`), 'CSP script-src must include per-request nonce');
    assert.ok(!csp1.includes('evil.example'), 'CSP must never reflect untrusted Origin/Referer');
    assert.ok(
      !csp1.match(/script-src[^;]*'unsafe-inline'/),
      'Production script-src must not allow unsafe-inline'
    );
    assert.ok(
      !csp1.match(/script-src[^;]*'unsafe-eval'/),
      'Production script-src must not allow unsafe-eval'
    );
    assert.equal(xfo, 'DENY');
    assert.equal(coop, 'same-origin-allow-popups');

    // Nonce must rotate per request
    const res2 = await fetch(`${baseUrl}/probe`);
    const body2 = (await res2.json()) as { nonce: string };
    assert.notEqual(body1.nonce, body2.nonce);
  });
});

test('Security Headers HTTP: explicit PREVIEW_FRAME_ANCESTORS allowlist honored without trusting wildcards or Origin/Referer', async () => {
  const app = express();
  app.use(createCspNonceMiddleware());
  app.use(
    createSecurityHeadersMiddleware({
      nodeEnv: 'production',
      previewFrameAncestors:
        'https://aistudio.google.com, *, http://insecure.example, https://evil.example/path, https://ais-dev.example.run.app',
    })
  );
  app.get('/probe', (_req, res) => res.json({ ok: true }));

  await withExpressApp(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/probe`, {
      headers: {
        Origin: 'https://attacker.example',
        Referer: 'https://attacker.example/frame',
      },
    });
    const csp = res.headers.get('content-security-policy') || '';
    const xfo = res.headers.get('x-frame-options');

    assert.ok(
      csp.includes("frame-ancestors 'self' https://aistudio.google.com https://ais-dev.example.run.app"),
      `unexpected frame-ancestors in CSP: ${csp}`
    );
    assert.ok(!csp.includes('insecure.example'));
    assert.ok(!csp.includes('evil.example'));
    assert.ok(!csp.includes('attacker.example'));
    assert.equal(xfo, null, 'X-Frame-Options must be omitted when explicit frame-ancestors allowlist is set');
  });
});

test('Security Headers HTTP: staging and unknown environments fail closed like production', async () => {
  for (const env of ['staging', 'preview', '']) {
    const app = express();
    app.use(createCspNonceMiddleware());
    app.use(createSecurityHeadersMiddleware({ nodeEnv: env, previewFrameAncestors: '' }));
    app.get('/probe', (_req, res) => res.json({ ok: true }));

    await withExpressApp(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/probe`);
      const csp = res.headers.get('content-security-policy') || '';
      assert.ok(csp.includes("frame-ancestors 'none'"), `env=${env} must deny framing`);
      assert.equal(res.headers.get('x-frame-options'), 'DENY', `env=${env} must set X-Frame-Options DENY`);
      assert.ok(!csp.match(/script-src[^;]*'unsafe-eval'/), `env=${env} must disallow unsafe-eval`);
    });
  }
});

// =========================================================================
// 3. Payment Adapter Fail-Closed Checks & PayFast Remote ITN / Currency Hold
// =========================================================================

test('Payment Adapters: non-dev/test environments fail closed without dev defaults', async () => {
  const sampleOrder = makeOrder('MEV-B1V-PAY', 'cust_x', 'buyer@example.com');
  const params = {
    order: sampleOrder,
    paymentAttempt: {
      id: 'att_b1v',
      orderReference: sampleOrder.reference,
      provider: 'payfast' as const,
      amountCents: sampleOrder.totalCents,
      currency: 'ZAR' as const,
      status: 'INITIATED' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    returnUrl: 'https://mevotech.co.za/return',
    cancelUrl: 'https://mevotech.co.za/cancel',
    notifyUrl: 'https://mevotech.co.za/notify',
  };

  for (const env of ['staging', 'production', 'unknown']) {
    await withTempEnv({ NODE_ENV: env }, async () => {
      const pf = new PayFastProvider({ merchantId: '', merchantKey: '', isSandbox: true });
      assert.equal(pf.isConfigured(), false, `PayFast must not load dev defaults in ${env}`);

      const ps = new PaystackProvider({ secretKey: '' });
      const psInit = await ps.initiatePayment(params);
      assert.equal(psInit.success, false, `Paystack must fail closed in ${env}`);

      const oz = new OzowProvider({ siteCode: '', privateKey: '' });
      const ozInit = await oz.initiatePayment(params);
      assert.equal(ozInit.success, false, `Ozow must fail closed in ${env}`);

      const px = new PayflexProvider({ clientId: 'id', clientSecret: 'sec' });
      const pxInit = await px.initiatePayment(params);
      assert.equal(pxInit.success, false, `Payflex must fail closed in ${env}`);

      const cr = new CryptoPaymentProvider({ apiKey: 'key', webhookSecret: 'sec' });
      const crInit = await cr.initiatePayment(params);
      assert.equal(crInit.success, false, `Crypto must fail closed in ${env}`);
    });
  }
});

test('PayFast Remote ITN Validation: rejects non-VALID response and accepts VALID response', async () => {
  const originalFetch = globalThis.fetch;
  const pf = new PayFastProvider({
    merchantId: '10000100',
    merchantKey: '46f0cd694581a',
    passphrase: 'remote_test_passphrase',
    isSandbox: false,
  });

  const payload: Record<string, string> = {
    m_payment_id: 'MEV-B1V-ITN',
    pf_payment_id: 'PF_ITN_99',
    payment_status: 'COMPLETE',
    amount_gross: '1500.00',
  };
  payload.signature = pf.generateSignature(payload, 'remote_test_passphrase');

  try {
    globalThis.fetch = async () => new Response('INVALID', { status: 200 });
    const rejected = await pf.verifyWebhook({}, payload);
    assert.equal(rejected.isValid, false);
    assert.equal(rejected.signatureVerified, true);
    assert.equal(rejected.remoteValidated, false);

    globalThis.fetch = async () => new Response('VALID', { status: 200 });
    const accepted = await pf.verifyWebhook({}, payload);
    assert.equal(accepted.isValid, true);
    assert.equal(accepted.signatureVerified, true);
    assert.equal(accepted.remoteValidated, true);
    assert.equal(accepted.status, 'SUCCESSFUL');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Payment Webhook Currency Mismatch: places order on FULFILMENT_ON_HOLD via Paystack raw-body HMAC', async () => {
  webhookIdempotency.clear();
  const prevSecret = process.env.PAYSTACK_SECRET_KEY;
  const secret = 'sk_test_currency_mismatch_key';
  process.env.PAYSTACK_SECRET_KEY = secret;

  const refCur = 'MEV-B1V-CUR';
  db.createOrder(makeOrder(refCur, 'cust_blacquebeat', 'blacquebeat@gmail.com', 150000));

  const body = JSON.stringify({
    event: 'charge.success',
    data: {
      id: 987654,
      reference: refCur,
      status: 'success',
      amount: 150000,
      currency: 'USD',
    },
  });
  const sig = crypto.createHmac('sha512', secret).update(body).digest('hex');

  try {
    await withExpressApp(createApiTestApp(), async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/payments/paystack/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': sig,
        },
        body,
      });
      assert.equal(res.status, 400);
      assert.equal(db.getOrderByReference(refCur)?.status, 'FULFILMENT_ON_HOLD');
    });
  } finally {
    if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = prevSecret;
  }
});
