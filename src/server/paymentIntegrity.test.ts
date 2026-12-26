import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'http';
import express from 'express';
import { apiRouter } from './api';
import { db } from './db';
import {
  hashPassword,
  verifyPassword,
  signCustomerToken,
  verifyPayfastSignature,
  verifyPaystackSignature,
  verifyOzowHashCheck,
  verifyHmacSha256Signature,
} from './security';
import { PayFastProvider } from './payment/payfast';
import { PaystackProvider } from './payment/paystack';
import { OzowProvider } from './payment/ozow';
import { PayflexProvider } from './payment/payflex';
import { CryptoPaymentProvider } from './payment/crypto';
import {
  isPaymentVerifiedForFulfilment,
  verifyCurrencyMatch,
  webhookIdempotency,
} from './payment/idempotency';
import { Order } from '../types';

function createTestApp(): express.Express {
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

async function withServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = createTestApp();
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

function makeOrder(reference: string, totalCents = 150000, customerId = 'cust_blacquebeat'): Order {
  const now = new Date().toISOString();
  return {
    id: `ord_test_${reference}`,
    reference,
    customerId,
    customerEmail: 'blacquebeat@gmail.com',
    customerName: 'Test Buyer',
    customerPhone: '+27 82 000 0000',
    status: 'PENDING_PAYMENT',
    items: [
      {
        productId: 'prod_test',
        sku: 'MEV-TST-01',
        name: 'Test Electronics Item',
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
      fullName: 'Test Buyer',
      email: 'blacquebeat@gmail.com',
      phone: '+27 82 000 0000',
      streetAddress: '1 Test Road',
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
        note: 'Order created for test',
        updatedBy: 'Test Suite',
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

test('Batch 1 Security: verifyPassword rejects plaintext passwords and accepts bcrypt hashes only', () => {
  assert.equal(verifyPassword('PlainPass123', 'PlainPass123'), false);
  const hashed = hashPassword('PlainPass123');
  assert.equal(verifyPassword('PlainPass123', hashed), true);
  assert.equal(verifyPassword('WrongPass', hashed), false);
});

test('Batch 1 Security: signature helpers fail closed when secrets or headers are missing', () => {
  assert.equal(verifyPaystackSignature('{"event":"charge.success"}', '', 'sk_test_123'), false);
  assert.equal(verifyPaystackSignature('{"event":"charge.success"}', 'deadbeef', ''), false);
  assert.equal(verifyOzowHashCheck({ TransactionReference: 'MEV-1', Status: 'Complete' }, ''), false);
  assert.equal(verifyOzowHashCheck({ TransactionReference: 'MEV-1', Status: 'Complete' }, 'priv_key'), false);
  assert.equal(verifyHmacSha256Signature('{"ok":true}', '', 'sec_123'), false);
  assert.equal(verifyHmacSha256Signature('{"ok":true}', 'deadbeef', ''), false);

  const raw = JSON.stringify({ event: 'confirmed', orderReference: 'MEV-1' });
  const sig = crypto.createHmac('sha256', 'sec_123').update(raw).digest('hex');
  assert.equal(verifyHmacSha256Signature(raw, sig, 'sec_123'), true);
  assert.equal(verifyHmacSha256Signature(raw + ' ', sig, 'sec_123'), false);
});

test('Batch 1 Payment Adapters: PayFast deterministic signature, fail-closed webhook & non-fake refund', async () => {
  const pf = new PayFastProvider({
    merchantId: '10000100',
    merchantKey: '46f0cd694581a',
    passphrase: 'secret_passphrase_test',
    isSandbox: true,
  });

  const payload: Record<string, string> = {
    m_payment_id: 'MEV-2026-PF1',
    pf_payment_id: '998877',
    payment_status: 'COMPLETE',
    amount_gross: '1500.00',
    item_name: 'Laptop Dock',
  };
  const sig = pf.generateSignature(payload, 'secret_passphrase_test');
  assert.equal(verifyPayfastSignature(payload, sig, 'secret_passphrase_test'), true);

  const valid = await pf.verifyWebhook({}, { ...payload, signature: sig });
  assert.equal(valid.isValid, true);
  assert.equal(valid.signatureVerified, true);
  assert.equal(valid.status, 'SUCCESSFUL');
  assert.equal(valid.amountCents, 150000);

  const badSig = await pf.verifyWebhook({}, { ...payload, signature: 'tampered_sig' });
  assert.equal(badSig.isValid, false);
  assert.equal(badSig.signatureVerified, false);

  const refund = await pf.processRefund({
    orderReference: 'MEV-2026-PF1',
    providerTransactionId: '998877',
    amountCents: 150000,
    reason: 'Customer return',
  });
  assert.equal(refund.success, false);
  assert.equal(refund.status, 'FAILED');
  assert.equal(refund.requiresManualReview, true);
});

test('Batch 1 Payment Adapters: Paystack fails closed without secret/sig and rejects fake refunds', async () => {
  const unconfigured = new PaystackProvider({ secretKey: '' });
  const bypassAttempt = await unconfigured.verifyWebhook(
    {},
    JSON.stringify({ event: 'charge.success', data: { reference: 'MEV-1', id: 1, status: 'success', amount: 10000 } })
  );
  assert.equal(bypassAttempt.isValid, false);
  assert.equal(bypassAttempt.signatureVerified, false);

  const configured = new PaystackProvider({ secretKey: 'sk_test_real_unit_key' });
  const body = JSON.stringify({
    event: 'charge.success',
    data: { reference: 'MEV-2026-PS1', id: 4455, status: 'success', amount: 250000, currency: 'ZAR' },
  });
  const sig = crypto.createHmac('sha512', 'sk_test_real_unit_key').update(body).digest('hex');

  const ok = await configured.verifyWebhook({ 'x-paystack-signature': sig }, body);
  assert.equal(ok.isValid, true);
  assert.equal(ok.signatureVerified, true);
  assert.equal(ok.amountCents, 250000);
  assert.equal(ok.currency, 'ZAR');

  const bad = await configured.verifyWebhook({ 'x-paystack-signature': 'bad_sig' }, body);
  assert.equal(bad.isValid, false);
  assert.equal(bad.signatureVerified, false);

  const refund = await configured.processRefund({
    orderReference: 'MEV-2026-PS1',
    providerTransactionId: '4455',
    amountCents: 250000,
    reason: 'Damaged unit',
  });
  assert.equal(refund.success, false);
  assert.equal(refund.status, 'FAILED');
  assert.equal(refund.requiresManualReview, true);
});

test('Batch 1 Payment Adapters: Ozow, Payflex, and Crypto fail closed on invalid/unverified webhooks', async () => {
  // Ozow
  const ozow = new OzowProvider({ siteCode: 'MEV-SITE', privateKey: 'ozow_priv_unit', isTest: true });
  const ozowData: Record<string, string> = {
    SiteCode: 'MEV-SITE',
    TransactionId: 'OZ-123',
    TransactionReference: 'MEV-2026-OZ1',
    Amount: '1500.00',
    Status: 'Complete',
    CurrencyCode: 'ZAR',
    IsTest: 'true',
  };
  const ozowNoHash = await ozow.verifyWebhook({}, ozowData);
  assert.equal(ozowNoHash.isValid, false);
  assert.equal(ozowNoHash.signatureVerified, false);

  const ozowRaw = `${ozowData.SiteCode}${ozowData.TransactionId}${ozowData.TransactionReference}${ozowData.Amount}${ozowData.Status}${ozowData.CurrencyCode}${ozowData.IsTest}ozow_priv_unit`.toLowerCase();
  const ozowHash = crypto.createHash('sha512').update(ozowRaw).digest('hex');
  const ozowOk = await ozow.verifyWebhook({}, { ...ozowData, Hash: ozowHash });
  assert.equal(ozowOk.isValid, true);
  assert.equal(ozowOk.signatureVerified, true);
  assert.equal((await ozow.processRefund({ orderReference: 'MEV-2026-OZ1', providerTransactionId: 'OZ-123', amountCents: 150000, reason: 'r' })).status, 'FAILED');

  // Payflex (always fails closed until merchant onboarding signing spec is provisioned)
  const payflex = new PayflexProvider({ clientId: 'pf_id', clientSecret: 'pf_sec' });
  const pfHook = await payflex.verifyWebhook({}, { orderReference: 'MEV-1', transactionId: 'PFX-1', status: 'SUCCESSFUL' });
  assert.equal(pfHook.isValid, false);
  assert.equal(pfHook.signatureVerified, false);
  assert.equal((await payflex.processRefund({ orderReference: 'MEV-1', providerTransactionId: 'PFX-1', amountCents: 1000, reason: 'r' })).status, 'FAILED');

  // Crypto
  const cryptoProv = new CryptoPaymentProvider({ apiKey: 'ck_1', webhookSecret: 'wh_sec_1' });
  const cBody = JSON.stringify({ orderReference: 'MEV-C1', txHash: '0xabc', status: 'CONFIRMED', amountCents: 99000, currency: 'ZAR' });
  const cBad = await cryptoProv.verifyWebhook({}, cBody);
  assert.equal(cBad.isValid, false);
  assert.equal(cBad.signatureVerified, false);

  const cSig = crypto.createHmac('sha256', 'wh_sec_1').update(cBody).digest('hex');
  const cOk = await cryptoProv.verifyWebhook({ 'x-crypto-signature': cSig }, cBody);
  assert.equal(cOk.isValid, true);
  assert.equal(cOk.signatureVerified, true);
  assert.equal((await cryptoProv.processRefund({ orderReference: 'MEV-C1', providerTransactionId: '0xabc', amountCents: 99000, reason: 'r' })).status, 'FAILED');
});

test('Batch 1 Payment Integrity: fulfilment gate, currency check, and webhook idempotency ledger', () => {
  assert.equal(isPaymentVerifiedForFulfilment({ status: 'PENDING_PAYMENT' }), false);
  assert.equal(isPaymentVerifiedForFulfilment({ status: 'PAYMENT_FAILED' }), false);
  assert.equal(isPaymentVerifiedForFulfilment({ status: 'FULFILMENT_ON_HOLD' }), false);
  assert.equal(isPaymentVerifiedForFulfilment({ status: 'PAID' }), true);
  assert.equal(isPaymentVerifiedForFulfilment({ status: 'PROCESSING' }), true);

  assert.equal(verifyCurrencyMatch('ZAR', 'ZAR'), true);
  assert.equal(verifyCurrencyMatch('ZAR', 'USD'), false);

  webhookIdempotency.clear();
  const key = webhookIdempotency.buildKey({
    provider: 'paystack',
    providerTransactionId: 'txn_1',
    status: 'SUCCESSFUL',
    orderReference: 'MEV-2026-IDEM1',
  });
  assert.equal(webhookIdempotency.hasProcessed(key), false);
  webhookIdempotency.markProcessed(key);
  assert.equal(webhookIdempotency.hasProcessed(key), true);
});

test('Batch 1 API Auth & IDOR: rejects spoofed x-customer-id headers and enforces JWT ownership', async () => {
  const victim = db.getCustomerById('cust_blacquebeat');
  assert.ok(victim);
  const attackerToken = signCustomerToken('cust_attacker_999', 'attacker@example.com');
  const victimToken = signCustomerToken(victim!.id, victim!.email);

  await withServer(async (baseUrl) => {
    // 1. Unsigned header spoofing rejected on /api/customer/me
    const spoofMe = await fetch(`${baseUrl}/api/customer/me?customerId=${victim!.id}`, {
      headers: { 'x-customer-id': victim!.id, 'x-customer-email': victim!.email },
    });
    assert.equal(spoofMe.status, 401);

    // 2. Unsigned header spoofing rejected on /api/customer/orders
    const spoofOrders = await fetch(`${baseUrl}/api/customer/orders?customerId=${victim!.id}`, {
      headers: { 'x-customer-id': victim!.id },
    });
    assert.equal(spoofOrders.status, 401);

    // 3. /api/orders/:reference rejects unauthenticated access
    const unauthOrder = await fetch(`${baseUrl}/api/orders/MEV-2026-91044`);
    assert.equal(unauthOrder.status, 401);

    // 4. Cross-customer IDOR attempt with attacker JWT rejected (403)
    const idorOrder = await fetch(`${baseUrl}/api/orders/MEV-2026-91044`, {
      headers: { Authorization: `Bearer ${attackerToken}` },
    });
    assert.equal(idorOrder.status, 403);

    // 5. Public price-alert dump rejected (401)
    const unauthAlerts = await fetch(`${baseUrl}/api/price-alerts`);
    assert.equal(unauthAlerts.status, 401);

    // 6. Unauthenticated /api/checkout/create-order rejected even when body contains customerId
    const unauthCheckout = await fetch(`${baseUrl}/api/checkout/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId: victim!.id,
        items: [{ productId: 'prod_1', quantity: 1 }],
        paymentMethod: 'payfast',
        shippingAddress: {
          fullName: 'Spoof User',
          email: victim!.email,
          phone: '+27 82 111 2222',
          streetAddress: '1 Fake St',
          suburb: 'Sandton',
          city: 'Johannesburg',
          province: 'Gauteng',
          postalCode: '2196',
        },
      }),
    });
    assert.equal(unauthCheckout.status, 401);

    // 7. Unauthenticated /api/payments/initiate rejected (401)
    const unauthPay = await fetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderReference: 'MEV-2026-91044', providerId: 'payfast' }),
    });
    assert.equal(unauthPay.status, 401);

    // 8. Valid victim JWT succeeds reading own profile
    const validMe = await fetch(`${baseUrl}/api/customer/me`, {
      headers: { Authorization: `Bearer ${victimToken}` },
    });
    assert.equal(validMe.status, 200);
    const meJson = (await validMe.json()) as { success: boolean; customer: { id: string } };
    assert.equal(meJson.success, true);
    assert.equal(meJson.customer.id, victim!.id);
  });
});

test('Batch 1 API Webhooks & Prod Gates: invalid/duplicate/mismatch webhooks, prod simulation block & refund gate', async () => {
  webhookIdempotency.clear();
  const prevPayfastSandbox = process.env.PAYFAST_SANDBOX;
  const prevPayfastPass = process.env.PAYFAST_PASSPHRASE;
  const prevNodeEnv = process.env.NODE_ENV;

  try {
    process.env.PAYFAST_SANDBOX = 'true';
    process.env.PAYFAST_PASSPHRASE = '';

    const refOk = 'MEV-2026-WHOK';
    const refAmt = 'MEV-2026-WHAMT';
    db.createOrder(makeOrder(refOk, 150000));
    db.createOrder(makeOrder(refAmt, 150000));

    const pf = new PayFastProvider({ merchantId: '10000100', merchantKey: '46f0cd694581a', isSandbox: true });

    await withServer(async (baseUrl) => {
      // 1. Invalid signature rejected with 400
      const invalidRes = await fetch(`${baseUrl}/api/payments/payfast/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ m_payment_id: refOk, pf_payment_id: 'PF_1', payment_status: 'COMPLETE', amount_gross: '1500.00', signature: 'bad' }),
      });
      assert.equal(invalidRes.status, 400);
      assert.equal(db.getOrderByReference(refOk)?.status, 'PENDING_PAYMENT');

      // 2. Unverified Ozow webhook rejected with 400 (fail-closed)
      const ozowRes = await fetch(`${baseUrl}/api/payments/ozow/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ TransactionReference: refOk, TransactionId: 'OZ-BAD', Status: 'Complete', Amount: '1500.00' }),
      });
      assert.equal(ozowRes.status, 400);

      // 3. Valid PayFast webhook transitions order to PAID
      const okPayload = {
        m_payment_id: refOk,
        pf_payment_id: 'PF_OK_1',
        payment_status: 'COMPLETE',
        amount_gross: '1500.00',
      };
      const okSig = pf.generateSignature(okPayload);
      const validRes = await fetch(`${baseUrl}/api/payments/payfast/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...okPayload, signature: okSig }),
      });
      assert.equal(validRes.status, 200);
      assert.equal(db.getOrderByReference(refOk)?.status, 'PAID');

      // 4. Duplicate webhook returns 200 duplicate: true and does not re-add payment attempts
      const attemptsBefore = db.getOrderByReference(refOk)?.paymentAttempts.length || 0;
      const dupRes = await fetch(`${baseUrl}/api/payments/payfast/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...okPayload, signature: okSig }),
      });
      assert.equal(dupRes.status, 200);
      const dupJson = (await dupRes.json()) as { duplicate?: boolean };
      assert.equal(dupJson.duplicate, true);
      assert.equal(db.getOrderByReference(refOk)?.paymentAttempts.length, attemptsBefore);

      // 5. Amount mismatch places order on FULFILMENT_ON_HOLD
      const badAmtPayload = {
        m_payment_id: refAmt,
        pf_payment_id: 'PF_AMT_1',
        payment_status: 'COMPLETE',
        amount_gross: '10.00',
      };
      const badAmtSig = pf.generateSignature(badAmtPayload);
      const amtRes = await fetch(`${baseUrl}/api/payments/payfast/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...badAmtPayload, signature: badAmtSig }),
      });
      assert.equal(amtRes.status, 400);
      assert.equal(db.getOrderByReference(refAmt)?.status, 'FULFILMENT_ON_HOLD');

      // 6. Simulation endpoints blocked in production
      process.env.NODE_ENV = 'production';
      const simHookRes = await fetch(`${baseUrl}/api/payments/simulate-webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderReference: refOk, outcome: 'SUCCESS' }),
      });
      assert.equal(simHookRes.status, 403);

      // 7. Admin unconfirmed refund rejected (409) instead of simulating completion
      const adminAuth = db.authenticateAdmin({
        email: 'founder@mevotech.co.za',
        password: 'StrongOwnerPassword#2026',
      });
      const adminToken = adminAuth.success ? adminAuth.token : undefined;
      if (adminToken) {
        const fakeRefundRes = await fetch(`${baseUrl}/api/admin/payments/${refOk}/reconcile`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ action: 'refund' }),
        });
        assert.equal(fakeRefundRes.status, 409);
      }
    });
  } finally {
    if (prevPayfastSandbox === undefined) delete process.env.PAYFAST_SANDBOX;
    else process.env.PAYFAST_SANDBOX = prevPayfastSandbox;
    if (prevPayfastPass === undefined) delete process.env.PAYFAST_PASSPHRASE;
    else process.env.PAYFAST_PASSPHRASE = prevPayfastPass;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});
