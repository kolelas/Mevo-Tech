import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import { createApp } from '../../server';
import { closeDatabasePool, getPgPool, isPostgresConfigured } from '../db/index.ts';
import { REQUIRED_BATCH2_TABLES, runSqlMigrations, verifyRequiredSchema } from '../db/migrate.ts';
import { PayFastProvider } from './payment/payfast';
import { PostgresWebhookIdempotencyLedger, postgresWebhookIdempotency, webhookIdempotency } from './payment/idempotency';
import { pgStore } from './persistence/postgresStore';
import { queryPg, setDurableRuntime } from './persistence/runtime';
import { initDurablePersistence, stopPersistenceMaintenanceLoop } from './persistence/seed';
import {
  PostgresRateLimitStore,
  createSharedRateLimiter,
  signAdminTokenAsync,
  verifyAdminTokenAsync,
} from './security';
import { Order } from '../types';

const TEST_SCHEMA = 'mevo_test_batch2';
const RUN_TAG = `b2t_${Date.now()}`;

let canCreateSchema = false;
let activeSchema = TEST_SCHEMA;

async function withTempEnv<T>(
  overrides: Partial<
    Record<
      | 'NODE_ENV'
      | 'SQL_HOST'
      | 'SQL_USER'
      | 'SQL_PASSWORD'
      | 'SQL_DB_NAME'
      | 'PAYMENTS_LIVE_VERIFIED'
      | 'PAYFAST_SANDBOX'
      | 'PAYFAST_PASSPHRASE'
      | 'ADMIN_PASSCODE',
      string | undefined
    >
  >,
  fn: () => Promise<T> | T
): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const k of Object.keys(overrides)) {
    prev[k] = process.env[k];
    const nextVal = overrides[k as keyof typeof overrides];
    if (nextVal === undefined) delete process.env[k];
    else process.env[k] = nextVal;
  }
  try {
    return await fn();
  } finally {
    for (const [k, oldVal] of Object.entries(prev)) {
      if (oldVal === undefined) delete process.env[k];
      else process.env[k] = oldVal;
    }
  }
}

async function withHttpApp(app: express.Express, fn: (baseUrl: string) => Promise<void>): Promise<void> {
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

let initialPublicBaseline: {
  products: number;
  orders: number;
  coupons: number;
  promotions: number;
  staffCount: number;
  bootstrapCount: number;
  settingsThreshold: number | null;
} | null = null;

async function readPublicBaseline() {
  const pool = getPgPool();
  const [p, o, c, pr, st, bs, cfg] = await Promise.all([
    pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM public.products'),
    pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM public.orders'),
    pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM public.coupons'),
    pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM public.promotions'),
    pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM public.staff_members'),
    pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM public.admin_bootstrap_config'),
    pool.query<{ val: number }>('SELECT free_shipping_threshold_cents AS val FROM public.store_settings WHERE id = \'default\''),
  ]);
  return {
    products: Number(p.rows[0]?.cnt || 0),
    orders: Number(o.rows[0]?.cnt || 0),
    coupons: Number(c.rows[0]?.cnt || 0),
    promotions: Number(pr.rows[0]?.cnt || 0),
    staffCount: Number(st.rows[0]?.cnt || 0),
    bootstrapCount: Number(bs.rows[0]?.cnt || 0),
    settingsThreshold: cfg.rows[0]?.val ?? null,
  };
}

const cleanupTracker = {
  productIds: [] as string[],
  orderRefs: [] as string[],
  userEmails: [] as string[],
  staffEmails: [] as string[],
  rateLimitPrefix: `rl:b2_shared_${RUN_TAG}:`,
  webhookKeys: [] as string[],
  reservationSessions: [] as string[],
};

async function cleanupPublicTestArtifacts() {
  if (canCreateSchema) return;
  const pool = getPgPool();
  const testStartCutoff = new Date(Date.now() - 120_000);

  if (cleanupTracker.reservationSessions.length > 0) {
    await pool.query(`DELETE FROM public.reservations WHERE session_id = ANY($1)`, [
      cleanupTracker.reservationSessions,
    ]);
  }
  if (cleanupTracker.orderRefs.length > 0) {
    await pool.query(`DELETE FROM public.payment_attempts WHERE order_reference = ANY($1)`, [cleanupTracker.orderRefs]);
    await pool.query(`DELETE FROM public.reservations WHERE order_reference = ANY($1)`, [cleanupTracker.orderRefs]);
    await pool.query(`DELETE FROM public.support_tickets WHERE order_reference = ANY($1)`, [cleanupTracker.orderRefs]);
    await pool.query(`DELETE FROM public.orders WHERE reference = ANY($1)`, [cleanupTracker.orderRefs]);
  }
  if (cleanupTracker.productIds.length > 0) {
    await pool.query(`DELETE FROM public.stock_movements WHERE product_id = ANY($1)`, [cleanupTracker.productIds]);
    await pool.query(`DELETE FROM public.products WHERE id = ANY($1)`, [cleanupTracker.productIds]);
  }
  if (cleanupTracker.userEmails.length > 0) {
    await pool.query(`DELETE FROM public.users WHERE LOWER(email) = ANY($1)`, [
      cleanupTracker.userEmails.map((e) => e.toLowerCase()),
    ]);
  }
  if (cleanupTracker.staffEmails.length > 0) {
    await pool.query(`DELETE FROM public.admin_sessions WHERE LOWER(email) = ANY($1)`, [
      cleanupTracker.staffEmails.map((e) => e.toLowerCase()),
    ]);
    await pool.query(`DELETE FROM public.staff_members WHERE LOWER(email) = ANY($1)`, [
      cleanupTracker.staffEmails.map((e) => e.toLowerCase()),
    ]);
  }
  if (cleanupTracker.webhookKeys.length > 0) {
    await pool.query(`DELETE FROM public.webhook_idempotency WHERE event_key = ANY($1)`, [cleanupTracker.webhookKeys]);
  }
  await pool.query(`DELETE FROM public.rate_limit_entries WHERE key LIKE $1 OR (reset_at < NOW() + interval '20 minutes' AND key LIKE 'rl:%' AND key LIKE '%127.0.0.1%')`, [
    `${cleanupTracker.rateLimitPrefix}%`,
  ]);
  await pool.query(`DELETE FROM public.audit_logs WHERE (timestamp >= $1 AND details LIKE '%Batch%') OR actor LIKE $2`, [
    testStartCutoff,
    `%${RUN_TAG}%`,
  ]).catch(() => {});

  // Restore pre-test bootstrap / settings state if initial database started unclaimed
  if (initialPublicBaseline) {
    if (initialPublicBaseline.bootstrapCount === 0) {
      await pool.query(`DELETE FROM public.admin_bootstrap_config`);
    }
    if (initialPublicBaseline.staffCount === 0) {
      await pool.query(`DELETE FROM public.admin_sessions`);
      await pool.query(`DELETE FROM public.staff_members`);
    }
    await pool.query(`UPDATE public.store_settings SET free_shipping_threshold_cents = $1 WHERE id = 'default'`, [
      initialPublicBaseline.settingsThreshold ?? 150000,
    ]);
  }
}

before(async () => {
  assert.equal(
    isPostgresConfigured(),
    true,
    'SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME must be configured to run Batch 2 PostgreSQL persistence tests.'
  );

  const pool = getPgPool();
  const publicSchemaState = await verifyRequiredSchema({ schemaName: 'public', pool });
  if (publicSchemaState.ready) {
    initialPublicBaseline = await readPublicBaseline();
  }

  const privRes = await pool.query<{ can_create: boolean }>(
    `SELECT has_database_privilege(current_user, current_database(), 'CREATE') AS can_create`
  );
  canCreateSchema = Boolean(privRes.rows[0]?.can_create);
  activeSchema = canCreateSchema ? TEST_SCHEMA : 'public';

  if (canCreateSchema) {
    await pool.query(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`);
  }

  const initRes = await initDurablePersistence({
    schemaName: activeSchema,
    seedDemoFixtures: canCreateSchema,
    startMaintenanceLoop: false,
  });
  assert.equal(initRes.durable, true);
  assert.equal(initRes.schemaName, activeSchema);
});

after(async () => {
  stopPersistenceMaintenanceLoop();
  try {
    await cleanupPublicTestArtifacts();
    setDurableRuntime({ active: false });
    if (isPostgresConfigured()) {
      const pool = getPgPool();
      if (canCreateSchema) {
        await pool.query(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`);
      }
      if (initialPublicBaseline) {
        const finalBaseline = await readPublicBaseline();
        assert.equal(finalBaseline.products, initialPublicBaseline.products, 'Pre-existing products must remain intact');
        assert.equal(finalBaseline.orders, initialPublicBaseline.orders, 'Pre-existing orders must remain intact');
        assert.equal(finalBaseline.coupons, initialPublicBaseline.coupons, 'Pre-existing coupons must remain intact');
        assert.equal(
          finalBaseline.promotions,
          initialPublicBaseline.promotions,
          'Pre-existing promotions must remain intact'
        );
      }
    }
  } finally {
    await closeDatabasePool();
  }
});

test('Batch 2 Schema & Migrations: verifies all 23 durable tables, unique constraints, and baseline preservation', async () => {
  const schemaCheck = await verifyRequiredSchema({ schemaName: activeSchema });
  assert.equal(schemaCheck.ready, true, `Missing tables: ${schemaCheck.missingTables.join(', ')}`);
  assert.equal(REQUIRED_BATCH2_TABLES.length, 23);

  if (canCreateSchema) {
    // Superuser environment (e.g. CI postgres:16): prove DDL + taxonomy migrations are idempotent on re-run without altering catalog/order data
    const beforeProd = await queryPg<{ sku: string; price_cents: number; on_hand_quantity: number }>(
      `SELECT sku, price_cents, on_hand_quantity FROM products ORDER BY id`
    );
    const beforeOrders = await queryPg<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM orders`);
    const reRun = await runSqlMigrations({ schemaName: activeSchema });
    assert.ok(Array.isArray(reRun));
    const afterProd = await queryPg<{ sku: string; price_cents: number; on_hand_quantity: number }>(
      `SELECT sku, price_cents, on_hand_quantity FROM products ORDER BY id`
    );
    const afterOrders = await queryPg<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM orders`);
    assert.deepEqual(afterProd.rows, beforeProd.rows, 'Re-running migrations must preserve product SKUs, prices, and stock');
    assert.equal(afterOrders.rows[0]?.cnt, beforeOrders.rows[0]?.cnt, 'Re-running migrations must preserve historical orders');
  }

  // Unique constraint enforcement on users.email
  const uniqueEmail = `unique_${RUN_TAG}@example.com`;
  cleanupTracker.userEmails.push(uniqueEmail);
  await queryPg(
    `INSERT INTO users (uid, email, name, role, phone, status, favourites, auth_provider, email_verified)
     VALUES ($1, $2, 'User One', 'customer', '+27 82 111 1111', 'active', '[]'::jsonb, 'local', true)`,
    [`u1_${RUN_TAG}`, uniqueEmail]
  );
  await assert.rejects(
    () =>
      queryPg(
        `INSERT INTO users (uid, email, name, role, phone, status, favourites, auth_provider, email_verified)
         VALUES ($1, $2, 'User Two', 'customer', '+27 82 222 2222', 'active', '[]'::jsonb, 'local', true)`,
        [`u2_${RUN_TAG}`, uniqueEmail]
      ),
    /duplicate key value|users_email_unique/i
  );
});

test('Batch 2 Admin Bootstrap Race & Cross-Instance Sessions: atomic one-time claim, logout, revoke-others, and staff suspension', async () => {
  const ownerEmail = `owner.${RUN_TAG}@mevotech.co.za`;
  const attackerEmail = `attacker.${RUN_TAG}@mevotech.co.za`;
  const staffEmail = `inv.${RUN_TAG}@mevotech.co.za`;
  cleanupTracker.staffEmails.push(ownerEmail, attackerEmail, staffEmail);

  // Ensure clean unclaimed bootstrap state for deterministic race assertion in this test run
  const priorBoot = await queryPg<{ id: string }>(`SELECT id FROM admin_bootstrap_config`);
  if (priorBoot.rows.length > 0 && initialPublicBaseline && initialPublicBaseline.bootstrapCount > 0) {
    // Preserve non-empty production bootstrap if ever already configured (never wipe real credentials)
    return;
  }
  await queryPg(`DELETE FROM admin_bootstrap_config`);
  await queryPg(`UPDATE staff_members SET password_hash = NULL, has_password = false WHERE id = 'staff_owner_1'`);

  const { app } = await createApp({ mountFrontend: false });

  await withHttpApp(app, async (baseUrl) => {
    // 1. Concurrent first-run bootstrap race -> strictly one 200 and one 409
    const [b1, b2] = await Promise.all([
      fetch(`${baseUrl}/api/admin/auth/bootstrap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: ownerEmail,
          name: 'Batch2 Founder',
          password: 'FounderPassword#2026',
        }),
      }),
      fetch(`${baseUrl}/api/admin/auth/bootstrap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: attackerEmail,
          name: 'Race Attacker',
          password: 'AttackerPassword#2026',
        }),
      }),
    ]);

    const codes = [b1.status, b2.status].sort();
    assert.deepEqual(codes, [200, 409], `Bootstrap race returned unexpected statuses: ${codes.join(', ')}`);

    const winningRes = b1.status === 200 ? b1 : b2;
    const winningJson = (await winningRes.json()) as { token: string; admin: { id: string; email: string } };
    assert.ok(winningJson.token);
    const ownerToken = winningJson.token;
    assert.ok(await verifyAdminTokenAsync(ownerToken));

    // Re-authenticate owner credentials cleanly in case attacker won race randomly
    const ownerCredEmail = winningJson.admin.email;
    const ownerCredPass = ownerCredEmail === ownerEmail ? 'FounderPassword#2026' : 'AttackerPassword#2026';

    // 2. Create additional staff, issue token, then suspend staff -> active JWT fails immediately
    const createStaffRes = await fetch(`${baseUrl}/api/admin/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        name: 'Batch2 Inventory Lead',
        email: staffEmail,
        role: 'inventory_manager',
        department: 'Stock & Suppliers',
        password: 'InventoryLead#2026',
      }),
    });
    assert.equal(createStaffRes.status, 201);
    const createdStaff = (await createStaffRes.json()) as { staff: { id: string } };

    const staffLoginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: staffEmail,
        password: 'InventoryLead#2026',
      }),
    });
    assert.equal(staffLoginRes.status, 200);
    const staffToken = ((await staffLoginRes.json()) as { token: string }).token;
    assert.ok(await verifyAdminTokenAsync(staffToken));

    const suspendRes = await fetch(`${baseUrl}/api/admin/staff/${createdStaff.staff.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(suspendRes.status, 200);
    assert.equal(await verifyAdminTokenAsync(staffToken), null);

    const suspendedOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(suspendedOverview.status, 401);

    // 3. Revoke other sessions keeps current owner session active while invalidating sibling token
    const secondaryToken = await signAdminTokenAsync({
      staffId: winningJson.admin.id,
      email: ownerCredEmail,
      name: 'Batch2 Founder',
      role: 'owner',
    });
    assert.ok(await verifyAdminTokenAsync(secondaryToken));

    const revokeRes = await fetch(`${baseUrl}/api/admin/security/revoke-others`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(revokeRes.status, 200);
    assert.equal(await verifyAdminTokenAsync(secondaryToken), null);
    assert.ok(await verifyAdminTokenAsync(ownerToken));

    // Verify re-login succeeds with winning credentials
    const reLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ownerCredEmail, password: ownerCredPass }),
    });
    assert.equal(reLogin.status, 200);

    // 4. Logout revokes owner token in PostgreSQL
    const logoutRes = await fetch(`${baseUrl}/api/admin/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(await verifyAdminTokenAsync(ownerToken), null);
  });
});

test('Batch 2 Restart & Reload Persistence: products, inventory, orders, tickets, settings, and customer data survive full pool reload', async () => {
  const uniqueEmail = `persist_${RUN_TAG}@example.com`;
  cleanupTracker.userEmails.push(uniqueEmail);
  let createdProductId = '';
  let createdOrderRef = '';
  let createdTicketRef = '';

  const ownerRow = (
    await queryPg<{ id: string; email: string; name: string }>(
      `SELECT id, email, name FROM staff_members WHERE role = 'owner' AND status = 'active' LIMIT 1`
    )
  ).rows[0];
  assert.ok(ownerRow);

  const adminToken = await signAdminTokenAsync({
    staffId: ownerRow.id,
    email: ownerRow.email,
    name: ownerRow.name,
    role: 'owner',
  });

  const { app: app1 } = await createApp({ mountFrontend: false });
  await withHttpApp(app1, async (baseUrl) => {
    const prodRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: `Mevo Durable NVMe Dock ${RUN_TAG}`,
        brand: 'Mevo',
        category: 'Storage Devices',
        sku: `MEV-DOCK-${RUN_TAG}`,
        priceCents: 249900,
        costPriceCents: 165000,
        onHandQuantity: 6,
        tagline: 'Thunderbolt 4 NVMe Pro Enclosure',
        description: 'Durable anodized enclosure for external NVMe SSDs.',
        primaryImage: 'https://images.unsplash.com/photo-1591799264318-7e6ef8ddb7ea?w=800',
        isActive: true,
      }),
    });
    assert.equal(prodRes.status, 201);
    const createdProd = (await prodRes.json()) as { product: { id: string; onHandQuantity: number } };
    createdProductId = createdProd.product.id;
    cleanupTracker.productIds.push(createdProductId);

    const adjRes = await fetch(`${baseUrl}/api/admin/inventory/${createdProductId}/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        quantityChange: 4,
        type: 'RECEIPT',
        reason: `Batch 2 persistence restock check ${RUN_TAG}`,
      }),
    });
    assert.equal(adjRes.status, 200);

    const setRes = await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ freeShippingThresholdCents: 185000 }),
    });
    assert.equal(setRes.status, 200);

    const regRes = await fetch(`${baseUrl}/api/customer/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Durable Customer',
        email: uniqueEmail,
        password: 'CustomerPass#2026',
        phone: '+27 83 555 0101',
      }),
    });
    assert.equal(regRes.status, 200);
    const regJson = (await regRes.json()) as { verificationCode: string; customer: { id: string } };

    const verifyRes = await fetch(`${baseUrl}/api/customer/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: uniqueEmail, code: regJson.verificationCode }),
    });
    assert.equal(verifyRes.status, 200);
    const verifyJson = (await verifyRes.json()) as { token: string };

    const orderRes = await fetch(`${baseUrl}/api/checkout/create-order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${verifyJson.token}`,
      },
      body: JSON.stringify({
        items: [{ productId: createdProductId, quantity: 2 }],
        shippingMethodId: 'standard',
        paymentMethod: 'payfast',
        shippingAddress: {
          fullName: 'Durable Customer',
          email: uniqueEmail,
          phone: '+27 83 555 0101',
          streetAddress: '42 Main Road',
          suburb: 'Rosebank',
          city: 'Johannesburg',
          province: 'Gauteng',
          postalCode: '2196',
        },
      }),
    });
    assert.equal(orderRes.status, 200);
    createdOrderRef = ((await orderRes.json()) as { order: { reference: string } }).order.reference;
    cleanupTracker.orderRefs.push(createdOrderRef);

    const ticketRes = await fetch(`${baseUrl}/api/contact/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Durable Customer',
        email: uniqueEmail,
        subject: 'NVMe Compatibility Inquiry',
        message: 'Confirming Thunderbolt 4 enclosure thermal pad inclusion.',
        orderReference: createdOrderRef,
      }),
    });
    assert.equal(ticketRes.status, 200);
    createdTicketRef = ((await ticketRes.json()) as { ticketReference: string }).ticketReference;
  });

  // Simulate full server shutdown & restart by tearing down pool + runtime state and re-initializing
  webhookIdempotency.clear();
  setDurableRuntime({ active: false });
  await closeDatabasePool();

  const reloaded = await initDurablePersistence({
    schemaName: activeSchema,
    seedDemoFixtures: false,
    startMaintenanceLoop: false,
  });
  assert.equal(reloaded.durable, true);

  const { app: app2 } = await createApp({ mountFrontend: false });
  await withHttpApp(app2, async (baseUrl) => {
    const product = await pgStore.getProductById(createdProductId);
    assert.ok(product);
    assert.equal(product!.onHandQuantity, 10);
    assert.equal(product!.reservedQuantity, 2);

    const order = await pgStore.getOrderByReference(createdOrderRef);
    assert.ok(order);
    assert.equal(order!.customerEmail, uniqueEmail);

    const settingsRes = await fetch(`${baseUrl}/api/store/settings`);
    const settingsJson = (await settingsRes.json()) as { settings: { freeShippingThresholdCents: number } };
    assert.equal(settingsJson.settings.freeShippingThresholdCents, 185000);

    const ticketsRes = await fetch(`${baseUrl}/api/admin/tickets`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const ticketsJson = (await ticketsRes.json()) as { tickets: Array<{ reference: string }> };
    assert.ok(ticketsJson.tickets.some((t) => t.reference === createdTicketRef));
  });
});

test('Batch 2 ACID Rollback & Concurrency Lock: failed transaction rolls back stock reservation cleanly & parallel checkout never oversells', async () => {
  const created = await pgStore.createAdminProduct(
    {
      name: `Mevo Concurrency Router ${RUN_TAG}`,
      brand: 'Mevo',
      category: 'Networking & Smart Home',
      sku: `MEV-CONC-${RUN_TAG}`,
      priceCents: 199900,
      costPriceCents: 120000,
      onHandQuantity: 2,
      tagline: 'Wi-Fi 7 Dual-WAN Mesh Node',
      description: 'Concurrency test item with strict 2-unit stock.',
      primaryImage: 'https://images.unsplash.com/photo-1544197150-b99a580bb7a8?w=800',
    },
    `Batch2QA_${RUN_TAG}`
  );
  assert.equal(created.success, true);
  const productId = created.product!.id;
  cleanupTracker.productIds.push(productId);

  const rollbackRef = `MEV-RB-${RUN_TAG}`;
  cleanupTracker.orderRefs.push(rollbackRef);

  const fakeOrder: Order = {
    id: `ord_rb_${RUN_TAG}`,
    reference: rollbackRef,
    customerEmail: `rollback_${RUN_TAG}@example.com`,
    customerName: 'Rollback Tester',
    customerPhone: '+27 82 000 0001',
    status: 'PENDING_PAYMENT',
    items: [
      {
        productId,
        sku: created.product!.sku,
        name: created.product!.name,
        brand: created.product!.brand,
        unitPriceCents: 199900,
        quantity: 2,
        totalCents: 399800,
        taxCents: Math.round(399800 - 399800 / 1.15),
      },
    ],
    subtotalCents: 399800,
    discountCents: 0,
    shippingCents: 0,
    taxCents: Math.round(399800 - 399800 / 1.15),
    totalCents: 399800,
    currency: 'ZAR',
    shippingAddress: {
      fullName: 'Rollback Tester',
      email: `rollback_${RUN_TAG}@example.com`,
      phone: '+27 82 000 0001',
      streetAddress: '1 Test Ave',
      suburb: 'Sandton',
      city: 'Johannesburg',
      province: 'Gauteng',
      postalCode: '2196',
    },
    shippingMethod: {
      id: 'standard',
      name: 'Standard',
      description: 'Courier',
      priceCents: 0,
      estimatedDelivery: '2 days',
    },
    paymentMethod: 'payfast',
    paymentAttempts: [],
    statusHistory: [
      {
        status: 'PENDING_PAYMENT',
        note: 'Rollback test',
        updatedBy: 'Test',
        timestamp: new Date().toISOString(),
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await assert.rejects(
    () =>
      pgStore.createOrderWithReservationTx({
        order: fakeOrder,
        reserveItems: [{ productId, quantity: 2 }],
        sessionId: `sess_rb_${RUN_TAG}`,
        simulateFailureAfterReserve: true,
      }),
    /Simulated mid-transaction/
  );

  const afterRollbackProd = await pgStore.getProductById(productId);
  assert.equal(afterRollbackProd?.reservedQuantity, 0);
  assert.equal(await pgStore.getOrderByReference(rollbackRef), undefined);

  // Concurrent reservations (5 parallel requests for 1 unit each against available stock = 2)
  const raceSessions = [1, 2, 3, 4, 5].map((idx) => `sess_race_${RUN_TAG}_${idx}`);
  cleanupTracker.reservationSessions.push(...raceSessions);
  const raceResults = await Promise.all(
    raceSessions.map((sessionId) =>
      pgStore.reserveStock({
        sessionId,
        items: [{ productId, quantity: 1 }],
      })
    )
  );
  const succeeded = raceResults.filter((r) => r.success);
  const failed = raceResults.filter((r) => !r.success);
  assert.equal(succeeded.length, 2, `Expected strictly 2 reservations to succeed, got ${succeeded.length}`);
  assert.equal(failed.length, 3);

  const lockedProduct = await pgStore.getProductById(productId);
  assert.equal(lockedProduct?.reservedQuantity, 2);
  assert.equal(lockedProduct!.reservedQuantity <= lockedProduct!.onHandQuantity, true);
});

test('Batch 2 Durable Webhook Idempotency: concurrent blocking, restart persistence, stale lease recovery, failure release, and prod 503 gate', async () => {
  const pf = new PayFastProvider({ merchantId: '10000100', merchantKey: '46f0cd694581a', isSandbox: true });
  const { app } = await createApp({ mountFrontend: false });

  await withTempEnv({ PAYFAST_SANDBOX: 'true', PAYFAST_PASSPHRASE: '' }, async () => {
    await withHttpApp(app, async (baseUrl) => {
      const orderRef = `MEV-B2WH-${RUN_TAG}`;
      cleanupTracker.orderRefs.push(orderRef);

      const order: Order = {
        id: `ord_wh_${RUN_TAG}`,
        reference: orderRef,
        customerEmail: `webhook_${RUN_TAG}@example.com`,
        customerName: 'Webhook Customer',
        customerPhone: '+27 82 444 4444',
        status: 'PENDING_PAYMENT',
        items: [
          {
            productId: 'prod_wh_test',
            sku: 'MEV-WH-01',
            name: 'Webhook Monitor',
            brand: 'Mevo',
            unitPriceCents: 250000,
            quantity: 1,
            totalCents: 250000,
            taxCents: Math.round(250000 - 250000 / 1.15),
          },
        ],
        subtotalCents: 250000,
        discountCents: 0,
        shippingCents: 0,
        taxCents: Math.round(250000 - 250000 / 1.15),
        totalCents: 250000,
        currency: 'ZAR',
        shippingAddress: {
          fullName: 'Webhook Customer',
          email: `webhook_${RUN_TAG}@example.com`,
          phone: '+27 82 444 4444',
          streetAddress: '99 Adderley St',
          suburb: 'CBD',
          city: 'Cape Town',
          province: 'Western Cape',
          postalCode: '8001',
        },
        shippingMethod: {
          id: 'standard',
          name: 'Standard',
          description: 'Courier',
          priceCents: 0,
          estimatedDelivery: '2 days',
        },
        paymentMethod: 'payfast',
        paymentAttempts: [],
        statusHistory: [
          {
            status: 'PENDING_PAYMENT',
            note: 'Created for durable webhook test',
            updatedBy: 'Test',
            timestamp: new Date().toISOString(),
          },
        ],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await pgStore.createOrder(order);

      // 1. Live production payment initiation & webhook remain fail-closed (503) without PAYMENTS_LIVE_VERIFIED=true
      await withTempEnv({ NODE_ENV: 'production', PAYMENTS_LIVE_VERIFIED: 'false' }, async () => {
        const initRes = await fetch(`${baseUrl}/api/payments/initiate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderReference: orderRef, providerId: 'payfast' }),
        });
        assert.equal(initRes.status, 503);

        const whProdRes = await fetch(`${baseUrl}/api/payments/payfast/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ m_payment_id: orderRef }),
        });
        assert.equal(whProdRes.status, 503);
      });

      // 2. Parallel duplicate webhook delivery -> applies PAID transition ONCE
      const pfTxId = `PF_B2_${RUN_TAG}`;
      const payload = {
        m_payment_id: orderRef,
        pf_payment_id: pfTxId,
        payment_status: 'COMPLETE',
        amount_gross: '2500.00',
      };
      const sig = pf.generateSignature(payload);
      const signedBody = JSON.stringify({ ...payload, signature: sig });

      const replayKey = postgresWebhookIdempotency.buildKey({
        provider: 'payfast',
        providerTransactionId: pfTxId,
        status: 'SUCCESSFUL',
        orderReference: orderRef,
      });
      cleanupTracker.webhookKeys.push(replayKey);

      const [w1, w2, w3] = await Promise.all([
        fetch(`${baseUrl}/api/payments/payfast/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: signedBody,
        }),
        fetch(`${baseUrl}/api/payments/payfast/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: signedBody,
        }),
        fetch(`${baseUrl}/api/payments/payfast/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: signedBody,
        }),
      ]);
      assert.equal([w1.status, w2.status, w3.status].every((s) => s === 200 || s === 409), true);

      const updatedOrder = await pgStore.getOrderByReference(orderRef);
      assert.equal(updatedOrder?.status, 'PAID');
      assert.equal(updatedOrder?.paymentAttempts.length, 1);

      // 3. Replay across fresh ledger instance ("restart") still returns DUPLICATE_PROCESSED
      const freshLedger = new PostgresWebhookIdempotencyLedger();
      assert.equal(freshLedger.isDurable, true);
      const replayClaim = await freshLedger.claimAsync(replayKey);
      assert.equal(replayClaim.acquired, false);
      if (!replayClaim.acquired) {
        assert.equal(replayClaim.reason, 'DUPLICATE_PROCESSED');
      }

      // 4. Stale claim lease recovery & failure release
      const staleKey = `payfast:STALE_${RUN_TAG}:STALE_1:SUCCESSFUL`;
      cleanupTracker.webhookKeys.push(staleKey);
      await queryPg(
        `INSERT INTO webhook_idempotency (provider, event_key, state, claim_token, claimed_at, lease_expires_at)
         VALUES ('payfast', $1, 'CLAIMED', 'crashed_worker_token', NOW() - interval '5 minutes', NOW() - interval '10 seconds')`,
        [staleKey]
      );
      const recovered = await postgresWebhookIdempotency.claimAsync(staleKey, {
        provider: 'payfast',
        orderReference: orderRef,
        providerTransactionId: 'STALE_1',
        outcomeStatus: 'SUCCESSFUL',
      });
      assert.equal(recovered.acquired, true);
      if (recovered.acquired) {
        assert.equal(recovered.recoveredStaleLease, true);
        assert.equal(await postgresWebhookIdempotency.releaseAsync(staleKey, recovered.claimToken), true);
        assert.equal(await postgresWebhookIdempotency.getRecordAsync(staleKey), undefined);
        const reClaim = await postgresWebhookIdempotency.claimAsync(staleKey);
        assert.equal(reClaim.acquired, true);
        if (reClaim.acquired) {
          assert.equal(await postgresWebhookIdempotency.commitAsync(staleKey, reClaim.claimToken), true);
          assert.equal(await postgresWebhookIdempotency.hasProcessedAsync(staleKey), true);
        }
      }
    });
  });
});

test('Batch 2 Shared Rate Limiting: independent Express instances enforce shared limits via PostgreSQL & fail closed in prod without DB', async () => {
  const uniqueNs = `b2_shared_${RUN_TAG}`;
  const makeInstance = () => {
    const app = express();
    app.use(
      createSharedRateLimiter({
        namespace: uniqueNs,
        windowMs: 60_000,
        max: 3,
        errorMessage: 'Shared limit hit',
      })
    );
    app.get('/ping', (_req, res) => res.json({ ok: true }));
    return app;
  };

  const instanceA = makeInstance();
  const instanceB = makeInstance();

  await withHttpApp(instanceA, async (urlA) => {
    await withHttpApp(instanceB, async (urlB) => {
      assert.equal((await fetch(`${urlA}/ping`)).status, 200);
      assert.equal((await fetch(`${urlA}/ping`)).status, 200);
      assert.equal((await fetch(`${urlB}/ping`)).status, 200);
      assert.equal((await fetch(`${urlB}/ping`)).status, 429);
    });
  });

  const strictStore = new PostgresRateLimitStore(`b2_strict_${RUN_TAG}`, 60_000);
  setDurableRuntime({ active: false });
  try {
    await withTempEnv({ NODE_ENV: 'production' }, async () => {
      await assert.rejects(
        () => strictStore.increment('127.0.0.1'),
        /Durable PostgreSQL rate-limit store unavailable/
      );
    });
  } finally {
    setDurableRuntime({ active: true, schemaName: activeSchema === 'public' ? undefined : activeSchema });
  }
});

test('Batch 2 Durable Customer Lifecycle: bcrypt hashing, 5-attempt OTP lockout, profile/favourites persistence, and POPIA export/erasure', async () => {
  const custEmail = `popia_${RUN_TAG}@example.com`;
  cleanupTracker.userEmails.push(custEmail);

  const { app } = await createApp({ mountFrontend: false });

  await withHttpApp(app, async (baseUrl) => {
    const regRes = await fetch(`${baseUrl}/api/customer/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'POPIA Customer',
        email: custEmail,
        password: 'MyStrongPassword#2026',
        phone: '+27 84 999 0000',
      }),
    });
    assert.equal(regRes.status, 200);
    const regJson = (await regRes.json()) as {
      customer: { id: string };
      verificationCode: string;
    };

    const dbUserRow = await queryPg<{ password_hash: string }>(`SELECT password_hash FROM users WHERE uid = $1`, [
      regJson.customer.id,
    ]);
    assert.match(dbUserRow.rows[0].password_hash, /^\$2[aby]\$/);

    for (let i = 0; i < 5; i++) {
      const bad = await fetch(`${baseUrl}/api/customer/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: custEmail, code: '111111' }),
      });
      assert.equal(bad.status, 400);
    }
    const locked = await fetch(`${baseUrl}/api/customer/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: custEmail, code: regJson.verificationCode }),
    });
    assert.equal(locked.status, 400);

    const resendRes = await fetch(`${baseUrl}/api/customer/resend-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: custEmail }),
    });
    assert.equal(resendRes.status, 200);
    const freshCode = ((await resendRes.json()) as { verificationCode: string }).verificationCode;

    const okVerify = await fetch(`${baseUrl}/api/customer/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: custEmail, code: freshCode }),
    });
    assert.equal(okVerify.status, 200);
    const custToken = ((await okVerify.json()) as { token: string }).token;

    const profRes = await fetch(`${baseUrl}/api/customer/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        customerId: regJson.customer.id,
        updates: { name: 'POPIA Verified Name', role: 'admin' },
      }),
    });
    assert.equal(profRes.status, 200);
    const profJson = (await profRes.json()) as { customer: { name: string } };
    assert.equal(profJson.customer.name, 'POPIA Verified Name');

    const firstProd = (await pgStore.getProducts({ onlyActive: true })).find(
      (p) => p.onHandQuantity - p.reservedQuantity >= 2
    )!;
    assert.ok(firstProd, 'Expected an active in-stock product');
    const favRes = await fetch(`${baseUrl}/api/customer/favourites/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({ productId: firstProd.id }),
    });
    assert.equal(favRes.status, 200);
    const favJson = (await favRes.json()) as { favourites: string[] };
    assert.deepEqual(favJson.favourites, [firstProd.id]);

    const orderRes = await fetch(`${baseUrl}/api/checkout/create-order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        items: [{ productId: firstProd.id, quantity: 1 }],
        shippingMethodId: 'standard',
        paymentMethod: 'payfast',
        shippingAddress: {
          fullName: 'POPIA Verified Name',
          email: custEmail,
          phone: '+27 84 999 0000',
          streetAddress: '10 Protea Way',
          suburb: 'Claremont',
          city: 'Cape Town',
          province: 'Western Cape',
          postalCode: '7708',
        },
      }),
    });
    assert.equal(orderRes.status, 200);
    const placedRef = ((await orderRes.json()) as { order: { reference: string } }).order.reference;
    cleanupTracker.orderRefs.push(placedRef);

    const expRes = await fetch(`${baseUrl}/api/customer/export-data`, {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(expRes.status, 200);
    const expJson = (await expRes.json()) as {
      success: boolean;
      data: { orders: Array<{ reference: string }>; account: { email: string } };
    };
    assert.equal(expJson.data.account.email, custEmail);
    assert.ok(expJson.data.orders.some((o) => o.reference === placedRef));

    const delRes = await fetch(`${baseUrl}/api/customer/delete-account`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({ confirmation: 'PERMANENTLY_DELETE' }),
    });
    assert.equal(delRes.status, 200);
    assert.equal(await pgStore.getCustomerById(regJson.customer.id), undefined);

    const anonymizedOrder = await pgStore.getOrderByReference(placedRef);
    assert.ok(anonymizedOrder);
    assert.equal(anonymizedOrder!.customerEmail, 'anonymized@mevotech.co.za');
    assert.equal(anonymizedOrder!.customerName, '[Deleted User / POPIA Purge]');
    assert.equal(anonymizedOrder!.customerId, undefined);
  });
});

test('Batch 2 Startup Fail-Closed Guard: production/staging abort cleanly when durable PostgreSQL is unconfigured', async () => {
  setDurableRuntime({ active: false });
  try {
    await withTempEnv({ NODE_ENV: 'production', SQL_HOST: undefined }, async () => {
      await assert.rejects(
        () => initDurablePersistence({ startMaintenanceLoop: false }),
        /Durable PostgreSQL database is required outside explicit development\/test/
      );
    });
    await withTempEnv({ NODE_ENV: 'staging', SQL_HOST: undefined }, async () => {
      await assert.rejects(
        () => initDurablePersistence({ startMaintenanceLoop: false }),
        /Durable PostgreSQL database is required outside explicit development\/test/
      );
    });
  } finally {
    setDurableRuntime({ active: true, schemaName: activeSchema === 'public' ? undefined : activeSchema });
  }
});
