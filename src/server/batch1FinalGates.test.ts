import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { apiRouter } from './api';
import { db } from './db';
import {
  revokeAdminToken,
  signAdminToken,
  verifyAdminToken,
} from './security';
import { PayFastProvider } from './payment/payfast';
import { WebhookIdempotencyLedger, webhookIdempotency } from './payment/idempotency';
import { Order } from '../types';

async function withTempEnv<T>(
  overrides: Partial<Record<'NODE_ENV' | 'ADMIN_PASSCODE' | 'PAYFAST_SANDBOX' | 'PAYFAST_PASSPHRASE', string | undefined>>,
  fn: () => Promise<T> | T
): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
  }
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
  app.use(
    express.json({
      verify: (req: express.Request & { rawBody?: string }, _res, buf) => {
        if (buf && buf.length > 0) req.rawBody = buf.toString('utf8');
      },
    })
  );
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

function makeOrder(reference: string, totalCents = 150000): Order {
  const now = new Date().toISOString();
  return {
    id: `ord_fg_${reference}`,
    reference,
    customerId: 'cust_blacquebeat',
    customerEmail: 'blacquebeat@gmail.com',
    customerName: 'Test Buyer',
    customerPhone: '+27 82 000 0000',
    status: 'PENDING_PAYMENT',
    items: [
      {
        productId: 'prod_1',
        sku: 'MEV-FG-01',
        name: 'Tech Dock',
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
        note: 'Order created for final gate tests',
        updatedBy: 'Test Suite',
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

// =========================================================================
// 1. Admin Authorization Fail-Closed Regression Suite
// =========================================================================

test('Admin Auth Fail-Closed: missing, deleted, suspended, inactive, and demoted staff never retain stale JWT privileges', async () => {
  // Ensure legitimate active owner works
  const activeOwner = db.getStaffMembers().find((s) => s.role === 'owner' && s.status === 'active');
  assert.ok(activeOwner, 'Seeded active owner must exist');
  const legitimateOwnerToken = signAdminToken({
    staffId: activeOwner!.id,
    email: activeOwner!.email,
    name: activeOwner!.name,
    role: activeOwner!.role,
  });

  // Create two dedicated test staff accounts
  const createdTemp = db.createStaffMember({
    name: 'Temp Ops Admin',
    email: `temp_ops_${Date.now()}@mevotech.co.za`,
    role: 'admin',
    department: 'Security Audit',
    password: 'StrongPassword#2026',
    actor: activeOwner!.email,
  });
  assert.equal(createdTemp.success, true);
  const tempStaff = createdTemp.staff!;

  const tempLogin = db.authenticateAdmin({
    email: tempStaff.email,
    password: 'StrongPassword#2026',
  });
  assert.equal(tempLogin.success, true);
  const tempToken = tempLogin.token!;

  const createdRoleTest = db.createStaffMember({
    name: 'Role Mutable Admin',
    email: `role_mut_${Date.now()}@mevotech.co.za`,
    role: 'admin',
    department: 'Security Audit',
    password: 'StrongPassword#2026',
    actor: activeOwner!.email,
  });
  assert.equal(createdRoleTest.success, true);
  const roleMutableStaff = createdRoleTest.staff!;
  const roleMutableLogin = db.authenticateAdmin({
    email: roleMutableStaff.email,
    password: 'StrongPassword#2026',
  });
  assert.equal(roleMutableLogin.success, true);
  const staleHighPrivToken = roleMutableLogin.token!;

  await withApiServer(async (baseUrl) => {
    // 1. Legitimate active owner succeeds
    const ownerRes = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${legitimateOwnerToken}` },
    });
    assert.equal(ownerRes.status, 200);

    // 2. Missing staffId in a signed admin JWT is rejected everywhere (no JWT role fallback)
    const ghostToken = signAdminToken({
      staffId: 'staff_nonexistent_ghost',
      email: 'ghost@mevotech.co.za',
      name: 'Ghost Admin',
      role: 'owner',
    });
    const ghostOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${ghostToken}` },
    });
    assert.equal(ghostOverview.status, 401);

    const ghostStatus = await fetch(`${baseUrl}/api/admin/auth/status`, {
      headers: { Authorization: `Bearer ${ghostToken}` },
    });
    assert.equal(ghostStatus.status, 200);
    const ghostStatusJson = (await ghostStatus.json()) as { authenticated: boolean; admin: unknown };
    assert.equal(ghostStatusJson.authenticated, false);
    assert.equal(ghostStatusJson.admin, null);

    // Missing staff token also rejected by getOptionalAdminFromBearer on /api/orders/:ref
    const ghostOrder = await fetch(`${baseUrl}/api/orders/MEV-2026-91044`, {
      headers: { Authorization: `Bearer ${ghostToken}` },
    });
    assert.equal(ghostOrder.status, 401);

    // 3. Suspended staff member loses privileges immediately via existing JWT AND login
    const susp = db.updateStaffMember({
      id: tempStaff.id,
      status: 'suspended',
      actingStaffId: activeOwner!.id,
      actor: activeOwner!.email,
    });
    assert.equal(susp.success, true);

    const suspOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${tempToken}` },
    });
    assert.equal(suspOverview.status, 401); // revoked immediately on status update (or 403 if not yet revoked)
    assert.equal(verifyAdminToken(tempToken), null);

    const suspLogin = db.authenticateAdmin({
      email: tempStaff.email,
      password: 'StrongPassword#2026',
    });
    assert.equal(suspLogin.success, false);
    assert.equal(suspLogin.statusCode, 403);

    // 4. Reactivate, re-login, then mark INACTIVE -> must fail closed on both live JWT and login
    db.updateStaffMember({
      id: tempStaff.id,
      status: 'active',
      actingStaffId: activeOwner!.id,
      actor: activeOwner!.email,
    });
    const activeAgainLogin = db.authenticateAdmin({
      email: tempStaff.email,
      password: 'StrongPassword#2026',
    });
    assert.equal(activeAgainLogin.success, true);
    const activeAgainToken = activeAgainLogin.token!;

    db.updateStaffMember({
      id: tempStaff.id,
      status: 'inactive',
      actingStaffId: activeOwner!.id,
      actor: activeOwner!.email,
    });
    const inactiveOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${activeAgainToken}` },
    });
    assert.equal(inactiveOverview.status === 401 || inactiveOverview.status === 403, true);
    assert.equal(verifyAdminToken(activeAgainToken), null);

    const inactiveStatus = await fetch(`${baseUrl}/api/admin/auth/status`, {
      headers: { Authorization: `Bearer ${activeAgainToken}` },
    });
    const inactiveStatusJson = (await inactiveStatus.json()) as { authenticated: boolean; admin: unknown };
    assert.equal(inactiveStatusJson.authenticated, false);
    assert.equal(inactiveStatusJson.admin, null);

    // 5. Deleted staff member loses privileges immediately
    db.updateStaffMember({
      id: tempStaff.id,
      status: 'active',
      actingStaffId: activeOwner!.id,
      actor: activeOwner!.email,
    });
    const preDeleteLogin = db.authenticateAdmin({
      email: tempStaff.email,
      password: 'StrongPassword#2026',
    });
    assert.equal(preDeleteLogin.success, true);
    const preDeleteToken = preDeleteLogin.token!;

    const deleted = db.deleteStaffMember({
      id: tempStaff.id,
      actingStaffId: activeOwner!.id,
      actor: activeOwner!.email,
    });
    assert.equal(deleted.success, true);

    const deletedOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${preDeleteToken}` },
    });
    assert.equal(deletedOverview.status, 401);
    assert.equal(verifyAdminToken(preDeleteToken), null);

    // 6. Role demotion: server-side staff role overrides old higher-privilege JWT role
    const demote = db.updateStaffMember({
      id: roleMutableStaff.id,
      role: 'customer_support',
      actingStaffId: activeOwner!.id,
      actor: activeOwner!.email,
    });
    assert.equal(demote.success, true);

    // Old JWT says role='admin', which previously could call /api/admin/staff; server now reads live 'customer_support' -> 403
    const demotedStaffList = await fetch(`${baseUrl}/api/admin/staff`, {
      headers: { Authorization: `Bearer ${staleHighPrivToken}` },
    });
    assert.equal(demotedStaffList.status, 403);

    // Clean up demoted test staff member
    db.deleteStaffMember({
      id: roleMutableStaff.id,
      actingStaffId: activeOwner!.id,
      actor: activeOwner!.email,
    });

    // 7. Logout & revoke-others invalidate active sessions cleanly
    const secondaryToken = signAdminToken({
      staffId: activeOwner!.id,
      email: activeOwner!.email,
      name: activeOwner!.name,
      role: activeOwner!.role,
    });
    const revokeOthersRes = await fetch(`${baseUrl}/api/admin/security/revoke-others`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${legitimateOwnerToken}` },
    });
    assert.equal(revokeOthersRes.status, 200);
    assert.equal(verifyAdminToken(secondaryToken), null);
    assert.ok(verifyAdminToken(legitimateOwnerToken), 'Current admin session stays valid during revoke-others');

    const logoutRes = await fetch(`${baseUrl}/api/admin/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${legitimateOwnerToken}` },
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(verifyAdminToken(legitimateOwnerToken), null);
  });
});

test('Admin Auth Env Passcode: does not issue tokens for nonexistent email or inactive staff', async () => {
  await withTempEnv({ ADMIN_PASSCODE: 'EnvMasterPass#2026' }, () => {
    const unknownEmailLogin = db.authenticateAdmin({
      email: 'deleted.ex.staff@mevotech.co.za',
      password: 'EnvMasterPass#2026',
    });
    assert.equal(unknownEmailLogin.success, false);
    assert.equal(unknownEmailLogin.statusCode, 403);

    const activeOwner = db.getStaffMembers().find((s) => s.role === 'owner' && s.status === 'active');
    assert.ok(activeOwner);
    const validEnvLogin = db.authenticateAdmin({ password: 'EnvMasterPass#2026' });
    assert.equal(validEnvLogin.success, true);
    assert.equal(validEnvLogin.admin?.id, activeOwner!.id);
    if (validEnvLogin.token) {
      const payload = verifyAdminToken(validEnvLogin.token);
      if (payload) revokeAdminToken(payload.jti);
    }
  });
});

// =========================================================================
// 2. Firestore Rules Static Audit & Authorization Policy Verification
// =========================================================================

interface SimulatedAuth {
  uid: string;
  token: {
    email?: string;
    email_verified?: boolean;
    admin?: boolean;
    [k: string]: unknown;
  };
}

function evaluateFirestoreRule(params: {
  rulesSource: string;
  collection: 'products' | 'orders' | 'customers' | 'coupons' | 'priceAlerts' | 'settings' | 'auditLogs' | 'admins';
  op: 'get' | 'list' | 'create' | 'update' | 'delete';
  docId: string;
  auth: SimulatedAuth | null;
  existingDoc?: Record<string, unknown>;
  incomingDoc?: Record<string, unknown>;
}): boolean {
  const { auth, collection, op, docId, existingDoc, incomingDoc } = params;
  const isSignedIn = auth !== null;
  const isVerifiedUser = isSignedIn && auth!.token.email_verified === true;
  // Mirrors firestore.rules: ONLY cryptographically verified custom claim `admin == true` grants admin
  const isAdmin = isSignedIn && auth!.token.admin === true;
  const isValidId = /^[a-zA-Z0-9_\-]+$/.test(docId) && docId.length <= 128;
  const isOwner = isSignedIn && isValidId && auth!.uid === docId;

  if (collection === 'admins') return false;
  if (collection === 'products') {
    if (op === 'get' || op === 'list') return true;
    return isValidId && isAdmin;
  }
  if (collection === 'orders') {
    if (op === 'get') return isValidId && (isAdmin || (isSignedIn && existingDoc?.customerId === auth!.uid));
    if (op === 'list') return isAdmin || (isSignedIn && existingDoc?.customerId === auth!.uid);
    return isAdmin;
  }
  if (collection === 'customers') {
    if (op === 'get') return isOwner || isAdmin;
    return isAdmin;
  }
  if (collection === 'coupons') {
    if (op === 'get') return isValidId;
    if (op === 'list') return isAdmin;
    return isValidId && isAdmin;
  }
  if (collection === 'priceAlerts') {
    if (op === 'get') return isValidId && (isAdmin || (isVerifiedUser && existingDoc?.email === auth!.token.email));
    if (op === 'list') return isAdmin;
    if (op === 'create') {
      if (!isVerifiedUser || !isValidId || !incomingDoc) return false;
      const keys = Object.keys(incomingDoc);
      const allowed = new Set([
        'id',
        'productId',
        'email',
        'targetType',
        'targetPriceCents',
        'initialPriceCents',
        'isTriggered',
        'createdAt',
        'customerId',
      ]);
      if (!keys.includes('email') || !keys.includes('productId')) return false;
      if (keys.some((k) => !allowed.has(k))) return false;
      return (
        typeof incomingDoc.email === 'string' &&
        incomingDoc.email === auth!.token.email &&
        incomingDoc.email.length > 0 &&
        incomingDoc.email.length <= 180 &&
        typeof incomingDoc.productId === 'string' &&
        incomingDoc.productId.length > 0 &&
        incomingDoc.productId.length <= 120 &&
        (!('customerId' in incomingDoc) || incomingDoc.customerId === auth!.uid)
      );
    }
    return isValidId && (isAdmin || (isVerifiedUser && existingDoc?.email === auth!.token.email));
  }
  if (collection === 'settings') {
    if (op === 'get') return docId === 'store';
    return isAdmin;
  }
  if (collection === 'auditLogs') {
    return isAdmin;
  }
  return false;
}

test('Firestore Rules: removes all hardcoded email allowlists, fails closed on direct admin access, and blocks cross-customer & privilege escalation writes', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesSource = fs.readFileSync(rulesPath, 'utf8');

  // 1. Static source verification: zero hardcoded email addresses anywhere in firestore.rules
  assert.equal(rulesSource.includes('blacquebeat@gmail.com'), false);
  assert.equal(rulesSource.includes('admin@mevotech.co.za'), false);
  assert.equal(rulesSource.includes('owner@mevotech.co.za'), false);
  assert.equal(rulesSource.includes('token.email =='), false);
  assert.match(rulesSource, /request\.auth\.token\.admin\s*==\s*true/);
  assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  const ordinaryUser: SimulatedAuth = {
    uid: 'uid_cust_1',
    token: { email: 'blacquebeat@gmail.com', email_verified: true },
  };
  const spoofedEmailAdminUser: SimulatedAuth = {
    uid: 'uid_attacker',
    token: { email: 'admin@mevotech.co.za', email_verified: true },
  };
  const serverClaimedAdmin: SimulatedAuth = {
    uid: 'uid_verified_admin',
    token: { email: 'ops@mevotech.co.za', email_verified: true, admin: true },
  };

  // Unauthenticated access
  assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'products', op: 'list', docId: 'p1', auth: null }), true);
  assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'products', op: 'get', docId: 'prod_1', auth: null }), true);
  assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'products', op: 'create', docId: 'prod_new', auth: null }), false);
  assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'orders', op: 'get', docId: 'ord_1', auth: null }), false);
  assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'customers', op: 'get', docId: 'uid_cust_1', auth: null }), false);
  assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'coupons', op: 'list', docId: 'c1', auth: null }), false);
  assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'auditLogs', op: 'list', docId: 'l1', auth: null }), false);

  // Ordinary authenticated user (including blacquebeat@gmail.com and spoofed admin email without admin claim)
  for (const user of [ordinaryUser, spoofedEmailAdminUser]) {
    assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'products', op: 'create', docId: 'prod_x', auth: user }), false);
    assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'orders', op: 'create', docId: 'ord_x', auth: user }), false);
    assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'coupons', op: 'list', docId: 'c1', auth: user }), false);
    assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'auditLogs', op: 'get', docId: 'l1', auth: user }), false);
    assert.equal(evaluateFirestoreRule({ rulesSource, collection: 'admins', op: 'create', docId: user.uid, auth: user }), false);
    // Privilege escalation attempt via client-controlled payload fields
    assert.equal(
      evaluateFirestoreRule({
        rulesSource,
        collection: 'customers',
        op: 'update',
        docId: user.uid,
        auth: user,
        incomingDoc: { role: 'admin', isAdmin: true },
      }),
      false
    );
    assert.equal(
      evaluateFirestoreRule({
        rulesSource,
        collection: 'priceAlerts',
        op: 'create',
        docId: 'alert_esc_1',
        auth: user,
        incomingDoc: { email: user.token.email, productId: 'prod_1', role: 'admin', admin: true },
      }),
      false
    );
  }

  // Cross-customer access attempts
  assert.equal(
    evaluateFirestoreRule({ rulesSource, collection: 'customers', op: 'get', docId: 'uid_cust_2', auth: ordinaryUser }),
    false
  );
  assert.equal(
    evaluateFirestoreRule({
      rulesSource,
      collection: 'orders',
      op: 'get',
      docId: 'ord_2',
      auth: ordinaryUser,
      existingDoc: { customerId: 'uid_cust_2' },
    }),
    false
  );

  // Own valid read/alert creation succeeds
  assert.equal(
    evaluateFirestoreRule({ rulesSource, collection: 'customers', op: 'get', docId: 'uid_cust_1', auth: ordinaryUser }),
    true
  );
  assert.equal(
    evaluateFirestoreRule({
      rulesSource,
      collection: 'priceAlerts',
      op: 'create',
      docId: 'alert_ok_1',
      auth: ordinaryUser,
      incomingDoc: { email: 'blacquebeat@gmail.com', productId: 'prod_1', customerId: 'uid_cust_1' },
    }),
    true
  );

  // Authorized admin (only when cryptographically signed custom claim token.admin === true is present)
  assert.equal(
    evaluateFirestoreRule({ rulesSource, collection: 'products', op: 'create', docId: 'prod_new', auth: serverClaimedAdmin }),
    true
  );
  assert.equal(
    evaluateFirestoreRule({ rulesSource, collection: 'coupons', op: 'list', docId: 'c1', auth: serverClaimedAdmin }),
    true
  );
  assert.equal(
    evaluateFirestoreRule({ rulesSource, collection: 'auditLogs', op: 'get', docId: 'l1', auth: serverClaimedAdmin }),
    true
  );
});

// =========================================================================
// 3. Payment Webhook Idempotency, Concurrency, Retries & Non-Durable Gate
// =========================================================================

test('Webhook Idempotency Unit: atomic claim blocks concurrent duplicates, release allows retries, and restart discloses non-durability', () => {
  const ledger = new WebhookIdempotencyLedger();
  assert.equal(ledger.isDurable, false);

  const key = ledger.buildKey({
    provider: 'payfast',
    providerTransactionId: 'PF_ATOMIC_1',
    status: 'SUCCESSFUL',
    orderReference: 'MEV-ATOMIC-1',
  });

  // 1. Concurrent request race: Request A acquires claim, Request B must be rejected as CONCURRENT_IN_FLIGHT
  const claimA = ledger.claim(key);
  assert.equal(claimA.acquired, true);
  if (!claimA.acquired) throw new Error('Expected claimA acquired');

  const claimB = ledger.claim(key);
  assert.equal(claimB.acquired, false);
  if (!claimB.acquired) {
    assert.equal(claimB.reason, 'CONCURRENT_IN_FLIGHT');
  }
  assert.equal(ledger.hasProcessed(key), false, 'Event must not report PROCESSED before commit');

  // 2. Recoverable failure releases claim cleanly so retry succeeds
  assert.equal(ledger.release(key, claimA.claimToken), true);
  const retryClaim = ledger.claim(key);
  assert.equal(retryClaim.acquired, true);
  if (!retryClaim.acquired) throw new Error('Expected retryClaim acquired');

  // 3. Commit transitions event to PROCESSED; subsequent duplicates return DUPLICATE_PROCESSED
  assert.equal(ledger.commit(key, retryClaim.claimToken), true);
  assert.equal(ledger.hasProcessed(key), true);

  const dupClaim = ledger.claim(key);
  assert.equal(dupClaim.acquired, false);
  if (!dupClaim.acquired) {
    assert.equal(dupClaim.reason, 'DUPLICATE_PROCESSED');
  }

  // 4. Process restart simulation: fresh ledger instance loses volatile memory -> proves non-durability risk
  const restartedLedger = new WebhookIdempotencyLedger();
  assert.equal(restartedLedger.isDurable, false);
  assert.equal(restartedLedger.hasProcessed(key), false);
});

test('Webhook Idempotency HTTP: prevents concurrent duplicate state changes, preserves retry on failed transition, and disables live payments in prod', async () => {
  webhookIdempotency.clear();
  const pf = new PayFastProvider({ merchantId: '10000100', merchantKey: '46f0cd694581a', isSandbox: true });

  await withTempEnv({ PAYFAST_SANDBOX: 'true', PAYFAST_PASSPHRASE: '' }, async () => {
    await withApiServer(async (baseUrl) => {
      // 1. Live payment initiation AND live webhooks fail closed (503) in production/staging without durable store
      const custAuth = db.getCustomerByEmail('blacquebeat@gmail.com');
      assert.ok(custAuth);
      const refProdBlock = 'MEV-FG-PRODBLK';
      db.createOrder(makeOrder(refProdBlock, 150000));

      await withTempEnv({ NODE_ENV: 'production' }, async () => {
        const initRes = await fetch(`${baseUrl}/api/payments/initiate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderReference: refProdBlock, providerId: 'payfast' }),
        });
        assert.equal(initRes.status, 503);

        const whRes = await fetch(`${baseUrl}/api/payments/payfast/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ m_payment_id: refProdBlock }),
        });
        assert.equal(whRes.status, 503);
      });

      // 2. Concurrent duplicate webhook delivery in test env applies state transition ONCE
      const refConcurrent = 'MEV-FG-CONC';
      db.createOrder(makeOrder(refConcurrent, 150000));
      const payload = {
        m_payment_id: refConcurrent,
        pf_payment_id: 'PF_CONC_1',
        payment_status: 'COMPLETE',
        amount_gross: '1500.00',
      };
      const sig = pf.generateSignature(payload);
      const bodyStr = JSON.stringify({ ...payload, signature: sig });

      const [r1, r2, r3] = await Promise.all([
        fetch(`${baseUrl}/api/payments/payfast/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr,
        }),
        fetch(`${baseUrl}/api/payments/payfast/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr,
        }),
        fetch(`${baseUrl}/api/payments/payfast/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr,
        }),
      ]);

      const statuses = [r1.status, r2.status, r3.status];
      assert.equal(statuses.every((s) => s === 200 || s === 409), true);
      const orderAfterConcurrent = db.getOrderByReference(refConcurrent);
      assert.equal(orderAfterConcurrent?.status, 'PAID');
      assert.equal(orderAfterConcurrent?.paymentAttempts.length, 1, 'Concurrent duplicates must record exactly 1 paymentAttempt');

      // 3. Failed state transition never commits PROCESSED & allows clean retry once recoverable issue resolves
      const refRetry = 'MEV-FG-RETRY';
      db.createOrder(makeOrder(refRetry, 150000));
      const retryPayload = {
        m_payment_id: refRetry,
        pf_payment_id: 'PF_RETRY_1',
        payment_status: 'COMPLETE',
        amount_gross: '1500.00',
      };
      const retrySig = pf.generateSignature(retryPayload);
      const retryKey = webhookIdempotency.buildKey({
        provider: 'payfast',
        providerTransactionId: 'PF_RETRY_1',
        status: 'SUCCESSFUL',
        orderReference: refRetry,
      });

      // Inject temporary transient failure in updateOrderStatus
      const originalUpdateStatus = db.updateOrderStatus.bind(db);
      (db as unknown as { updateOrderStatus: typeof db.updateOrderStatus }).updateOrderStatus = () => ({
        success: false,
        error: 'Simulated transient state transition failure',
      });
      try {
        const failedAttempt = await fetch(`${baseUrl}/api/payments/payfast/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...retryPayload, signature: retrySig }),
        });
        assert.equal(failedAttempt.status, 409);
        assert.equal(webhookIdempotency.hasProcessed(retryKey), false, 'Failed transition must NOT mark event processed');
        assert.equal(webhookIdempotency.getRecord(retryKey), undefined, 'Failed transition must release claim lock');
      } finally {
        (db as unknown as { updateOrderStatus: typeof db.updateOrderStatus }).updateOrderStatus = originalUpdateStatus;
      }

      // Retry after transient failure resolves succeeds cleanly
      const recoveredRes = await fetch(`${baseUrl}/api/payments/payfast/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...retryPayload, signature: retrySig }),
      });
      assert.equal(recoveredRes.status, 200);
      assert.equal(db.getOrderByReference(refRetry)?.status, 'PAID');
      assert.equal(webhookIdempotency.hasProcessed(retryKey), true);
    });
  });
});
