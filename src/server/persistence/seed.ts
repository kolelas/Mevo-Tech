import { isPostgresConfigured, verifyDatabaseConnection } from '../../db/index.ts';
import { runSqlMigrations, verifyRequiredSchema } from '../../db/migrate.ts';
import { db } from '../db';
import { isExplicitDevOrTestEnvironment, isProductionMode } from '../security';
import { setDurableRuntime, withPgTransaction } from './runtime';

export interface InitPersistenceOptions {
  schemaName?: string;
  seedDemoFixtures?: boolean;
  startMaintenanceLoop?: boolean;
}

let maintenanceTimer: ReturnType<typeof setInterval> | null = null;

async function tableCount(
  client: { query: (sql: string) => Promise<{ rows: Array<{ cnt: string }> }> },
  tableName: string
): Promise<number> {
  const res = await client.query(`SELECT COUNT(*)::text AS cnt FROM "${tableName}"`);
  return Number(res.rows[0]?.cnt || 0);
}

/**
 * Non-destructive database bootstrap:
 * - Applies idempotent SQL schema migrations.
 * - Verifies all 23 required Batch 2 tables exist.
 * - Seeds reference tables ONLY when their row count is 0 (never overwrites pre-existing catalog, orders, coupons, or promotions).
 * - Fails closed outside explicit development/test if PostgreSQL is unconfigured or unreachable.
 */
export async function initDurablePersistence(
  options: InitPersistenceOptions = {}
): Promise<{
  durable: boolean;
  schemaName: string;
  appliedMigrations: string[];
}> {
  const schemaName = options.schemaName?.trim() || 'public';

  if (!isPostgresConfigured()) {
    setDurableRuntime({ active: false });
    if (isProductionMode()) {
      throw new Error(
        '[STARTUP] Durable PostgreSQL database is required outside explicit development/test environments (missing SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME).'
      );
    }
    return { durable: false, schemaName, appliedMigrations: [] };
  }

  const ping = await verifyDatabaseConnection();
  if (!ping.connected) {
    setDurableRuntime({ active: false });
    if (isProductionMode()) {
      throw new Error(`[STARTUP] Unable to connect to durable PostgreSQL database: ${ping.error}`);
    }
    console.warn(`[DB] PostgreSQL unavailable in ${process.env.NODE_ENV || 'dev'} mode: ${ping.error}`);
    return { durable: false, schemaName, appliedMigrations: [] };
  }

  let appliedMigrations: string[] = [];
  let schemaCheck = await verifyRequiredSchema({
    schemaName: schemaName === 'public' ? undefined : schemaName,
  });

  if (!schemaCheck.ready) {
    appliedMigrations = await runSqlMigrations({
      schemaName: schemaName === 'public' ? undefined : schemaName,
    });
    schemaCheck = await verifyRequiredSchema({
      schemaName: schemaName === 'public' ? undefined : schemaName,
    });
  }

  if (!schemaCheck.ready) {
    setDurableRuntime({ active: false });
    throw new Error(
      `[STARTUP] PostgreSQL schema incomplete; missing tables: ${schemaCheck.missingTables.join(', ')}`
    );
  }

  setDurableRuntime({
    active: true,
    schemaName: schemaName === 'public' ? undefined : schemaName,
  });

  // Seed strictly empty tables without modifying any existing rows
  const seed = db.getSeedSnapshot();
  const seedDemoData = options.seedDemoFixtures ?? isExplicitDevOrTestEnvironment();

  await withPgTransaction(async (client) => {
    await client.query(
      `INSERT INTO store_settings (
         id, store_name, support_email, support_phone, address,
         tax_rate_percent, free_shipping_threshold_cents,
         pay_fast_enabled, pay_flex_enabled, ozow_enabled,
         paystack_enabled, crypto_enabled, maintenance_mode
       )
       VALUES ('default', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO NOTHING`,
      [
        seed.settings.storeName,
        seed.settings.supportEmail,
        seed.settings.supportPhone,
        seed.settings.address,
        seed.settings.taxRatePercent,
        seed.settings.freeShippingThresholdCents,
        seed.settings.payFastEnabled,
        seed.settings.payFlexEnabled,
        seed.settings.ozowEnabled,
        seed.settings.paystackEnabled,
        seed.settings.cryptoEnabled,
        seed.settings.maintenanceMode,
      ]
    );

    for (let idx = 0; idx < seed.shippingMethods.length; idx++) {
      const m = seed.shippingMethods[idx];
      await client.query(
        `INSERT INTO shipping_methods (id, name, description, price_cents, estimated_delivery, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [m.id, m.name, m.description, m.priceCents, m.estimatedDelivery, idx]
      );
    }

    if ((await tableCount(client, 'staff_members')) === 0) {
      for (const s of seed.staffMembers) {
        await client.query(
          `INSERT INTO staff_members (id, name, email, role, status, department, password_hash, has_password, last_login_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO NOTHING`,
          [
            s.account.id,
            s.account.name,
            s.account.email.toLowerCase(),
            s.account.role,
            s.account.status,
            s.account.department,
            s.passwordHash,
            s.account.hasPassword,
            s.account.lastLoginAt ? new Date(s.account.lastLoginAt) : null,
            new Date(s.account.createdAt),
          ]
        );
      }
    }

    if ((await tableCount(client, 'coupons')) === 0) {
      for (const c of seed.coupons) {
        await client.query(
          `INSERT INTO coupons (code, type, value, min_order_cents, description, is_active, usage_count, expires_at, max_uses, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (code) DO NOTHING`,
          [
            c.code.toUpperCase(),
            c.type,
            c.value,
            c.minOrderCents ?? 0,
            c.description ?? '',
            c.isActive,
            c.usageCount ?? 0,
            c.expiresAt ? new Date(c.expiresAt) : null,
            c.maxUses ?? null,
            c.createdAt ? new Date(c.createdAt) : new Date(),
          ]
        );
      }
    }

    if ((await tableCount(client, 'promotions')) === 0) {
      for (const b of seed.promotions) {
        await client.query(
          `INSERT INTO promotions (id, kicker, title, subtitle, cta_text, target_category, discount_code, discount_percent, ends_at, is_active, theme)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (id) DO NOTHING`,
          [
            b.id,
            b.kicker,
            b.title,
            b.subtitle,
            b.ctaText,
            b.targetCategory ?? null,
            b.discountCode ?? null,
            b.discountPercent ?? null,
            b.endsAt ? new Date(b.endsAt) : null,
            b.isActive,
            b.theme,
          ]
        );
      }
    }

    if ((await tableCount(client, 'products')) === 0) {
      for (const p of seed.products) {
        await client.query(
          `INSERT INTO products (
             id, slug, name, sku, brand, category, sub_category, tagline, description,
             price_cents, promotional_price_cents, cost_price_cents, primary_image,
             images, specifications, variants, on_hand_quantity, reserved_quantity,
             low_stock_threshold, is_active, is_featured, is_new_arrival,
             placement_slot, placement_priority, is_pinned_to_top, warranty_period_months,
             created_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28)
           ON CONFLICT (id) DO NOTHING`,
          [
            p.id,
            p.slug,
            p.name,
            p.sku,
            p.brand,
            p.category,
            p.subCategory ?? null,
            p.tagline,
            p.description,
            p.priceCents,
            p.promotionalPriceCents ?? null,
            p.costPriceCents,
            p.primaryImage,
            JSON.stringify(p.images),
            JSON.stringify(p.specifications),
            JSON.stringify(p.variants),
            p.onHandQuantity,
            p.reservedQuantity,
            p.lowStockThreshold,
            p.isActive,
            Boolean(p.isFeatured),
            Boolean(p.isNewArrival),
            p.placementSlot || 'standard',
            p.placementPriority ?? null,
            Boolean(p.isPinnedToTop),
            p.warrantyPeriodMonths,
            new Date(p.createdAt),
            new Date(p.updatedAt),
          ]
        );
      }
    }

    if ((await tableCount(client, 'third_party_ads')) === 0) {
      for (const ad of seed.thirdPartyAds) {
        await client.query(
          `INSERT INTO third_party_ads (
             id, offer_type, network, brand_name, tagline, headline, description,
             cta_text, target_url, badge_text, accent_gradient, accent_border,
             category_tag, target_categories, target_signals, priority, commission_note, is_active
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16, $17, $18)
           ON CONFLICT (id) DO NOTHING`,
          [
            ad.id,
            ad.offerType,
            ad.network,
            ad.brandName,
            ad.tagline,
            ad.headline,
            ad.description,
            ad.ctaText,
            ad.targetUrl,
            ad.badgeText,
            ad.accentGradient,
            ad.accentBorder,
            ad.categoryTag,
            JSON.stringify(ad.targetCategories),
            JSON.stringify(ad.targetSignals || []),
            ad.priority,
            ad.commissionNote ?? null,
            ad.isActive,
          ]
        );
      }
    }

    if ((await tableCount(client, 'reviews')) === 0) {
      const existingProductRows = await client.query<{ id: string }>('SELECT id FROM products');
      const validProductIds = new Set(existingProductRows.rows.map((r) => r.id));
      for (const r of seed.reviews) {
        if (!validProductIds.has(r.productId)) continue;
        await client.query(
          `INSERT INTO reviews (id, product_id, user_id, author_name, rating, title, comment, is_verified_purchase, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.productId,
            r.userId ?? null,
            r.authorName,
            r.rating,
            r.title,
            r.comment,
            Boolean(r.isVerifiedPurchase),
            new Date(r.createdAt),
          ]
        );
      }
    }

    // Seed demo customers, orders, abandoned carts & tickets ONLY in explicit development/test when empty
    if (seedDemoData) {
      if ((await tableCount(client, 'users')) === 0) {
        for (const c of seed.customers) {
          await client.query(
            `INSERT INTO users (
               uid, email, name, role, phone, status, restriction_reason, avatar,
               default_address, favourites, auth_provider, password_hash, email_verified,
               status_updated_at, last_login_at, created_at
             )
             VALUES ($1, $2, $3, 'customer', $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12, $13, $14, $15)
             ON CONFLICT (uid) DO NOTHING`,
            [
              c.account.id,
              c.account.email.toLowerCase(),
              c.account.name,
              c.account.phone,
              c.account.status,
              c.account.restrictionReason ?? null,
              c.account.avatar ?? null,
              c.account.defaultAddress ? JSON.stringify(c.account.defaultAddress) : null,
              JSON.stringify(c.account.favourites || []),
              c.account.authProvider || 'local',
              c.passwordHash,
              c.account.emailVerified ?? true,
              c.account.statusUpdatedAt ? new Date(c.account.statusUpdatedAt) : null,
              c.account.lastLoginAt ? new Date(c.account.lastLoginAt) : null,
              new Date(c.account.createdAt),
            ]
          );
        }
      }

      if ((await tableCount(client, 'orders')) === 0) {
        for (const o of seed.orders) {
          await client.query(
            `INSERT INTO orders (
               id, reference, user_id, customer_email, customer_name, customer_phone,
               status, items, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents,
               currency, shipping_address, shipping_method, payment_method, courier_name,
               tracking_number, tracking_url, dispatched_at, delivered_at,
               payment_attempts, status_history, created_at, updated_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17, $18, $19, $20, $21, $22, $23::jsonb, $24::jsonb, $25, $26)
             ON CONFLICT (reference) DO NOTHING`,
            [
              o.id,
              o.reference,
              o.customerId ?? null,
              o.customerEmail,
              o.customerName,
              o.customerPhone,
              o.status,
              JSON.stringify(o.items),
              o.subtotalCents,
              o.discountCents,
              o.shippingCents,
              o.taxCents,
              o.totalCents,
              o.currency,
              JSON.stringify(o.shippingAddress),
              JSON.stringify(o.shippingMethod),
              o.paymentMethod,
              o.courierName ?? null,
              o.trackingNumber ?? null,
              o.trackingUrl ?? null,
              o.dispatchedAt ? new Date(o.dispatchedAt) : null,
              o.deliveredAt ? new Date(o.deliveredAt) : null,
              JSON.stringify(o.paymentAttempts || []),
              JSON.stringify(o.statusHistory || []),
              new Date(o.createdAt),
              new Date(o.updatedAt),
            ]
          );
        }
      }

      if ((await tableCount(client, 'abandoned_carts')) === 0) {
        for (const cart of seed.abandonedCarts) {
          await client.query(
            `INSERT INTO abandoned_carts (
               id, session_id, customer_id, customer_email, customer_name, customer_phone,
               items, item_count, subtotal_cents, discount_code, discount_cents, estimated_total_cents,
               currency, status, recovery_token, recovery_incentive_code, reminder_count,
               reminder_history, last_activity_at, abandoned_at, last_reminder_sent_at,
               recovered_at, recovered_order_reference, expires_at, created_at, updated_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19, $20, $21, $22, $23, $24, $25, $26)
             ON CONFLICT (id) DO NOTHING`,
            [
              cart.id,
              cart.sessionId,
              cart.customerId ?? null,
              cart.customerEmail ?? null,
              cart.customerName ?? null,
              cart.customerPhone ?? null,
              JSON.stringify(cart.items),
              cart.itemCount,
              cart.subtotalCents,
              cart.discountCode ?? null,
              cart.discountCents,
              cart.estimatedTotalCents,
              cart.currency,
              cart.status,
              cart.recoveryToken,
              cart.recoveryIncentiveCode ?? null,
              cart.reminderCount,
              JSON.stringify(cart.reminderHistory || []),
              new Date(cart.lastActivityAt),
              cart.abandonedAt ? new Date(cart.abandonedAt) : null,
              cart.lastReminderSentAt ? new Date(cart.lastReminderSentAt) : null,
              cart.recoveredAt ? new Date(cart.recoveredAt) : null,
              cart.recoveredOrderReference ?? null,
              new Date(cart.expiresAt),
              new Date(cart.createdAt),
              new Date(cart.updatedAt),
            ]
          );
        }
      }

      if ((await tableCount(client, 'support_tickets')) === 0) {
        for (const t of seed.supportTickets) {
          await client.query(
            `INSERT INTO support_tickets (
               id, reference, customer_name, customer_email, order_reference,
               subject, category, priority, status, assigned_to_id, assigned_to_name,
               replies, created_at, updated_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14)
             ON CONFLICT (id) DO NOTHING`,
            [
              t.id,
              t.reference,
              t.customerName,
              t.customerEmail,
              t.orderReference ?? null,
              t.subject,
              t.category,
              t.priority,
              t.status,
              t.assignedToId ?? null,
              t.assignedToName ?? null,
              JSON.stringify(t.replies || []),
              new Date(t.createdAt),
              new Date(t.updatedAt),
            ]
          );
        }
      }

      if ((await tableCount(client, 'customer_behavior_events')) === 0) {
        for (const ev of seed.customerBehaviors) {
          await client.query(
            `INSERT INTO customer_behavior_events (
               id, customer_id, customer_email, session_id, type,
               product_id, product_name, category, brand, search_query,
               coupon_code, ad_offer_id, timestamp
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
             ON CONFLICT (id) DO NOTHING`,
            [
              ev.id,
              ev.customerId ?? null,
              ev.customerEmail ?? null,
              ev.sessionId ?? null,
              ev.type,
              ev.productId ?? null,
              ev.productName ?? null,
              ev.category ?? null,
              ev.brand ?? null,
              ev.searchQuery ?? null,
              ev.couponCode ?? null,
              ev.adOfferId ?? null,
              new Date(ev.timestamp),
            ]
          );
        }
      }
    }
  });

  if (options.startMaintenanceLoop && !maintenanceTimer) {
    const { pgStore } = await import('./postgresStore');
    maintenanceTimer = setInterval(() => {
      void pgStore.reapExpiredReservations().catch((e) => console.warn('[PG] reservation reaper error:', e));
      void pgStore.sweepAbandonedCarts().catch((e) => console.warn('[PG] cart sweep error:', e));
    }, 30_000);
    if (typeof maintenanceTimer === 'object' && maintenanceTimer !== null && 'unref' in maintenanceTimer) {
      maintenanceTimer.unref();
    }
  }

  return { durable: true, schemaName, appliedMigrations };
}

export function stopPersistenceMaintenanceLoop(): void {
  if (maintenanceTimer) {
    clearInterval(maintenanceTimer);
    maintenanceTimer = null;
  }
}
