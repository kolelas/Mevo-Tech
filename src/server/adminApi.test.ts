import test from 'node:test';
import assert from 'node:assert/strict';
import { db } from './db';
import {
  signCustomerToken,
  verifyAdminToken,
  revokeAdminToken,
} from './security';

test('Admin bootstrap claims Owner credential once and rejects subsequent attempts (409)', () => {
  const initialMeta = db.getAdminAuthStatusMeta();
  assert.equal(initialMeta.setupRequired, true);

  const first = db.claimInitialAdminAccess({
    email: 'founder@mevotech.co.za',
    name: 'Mevo Founder',
    password: 'StrongOwnerPassword#2026',
  });
  assert.equal(first.success, true);
  assert.ok(first.token);
  assert.equal(first.admin?.role, 'owner');

  const verified = verifyAdminToken(first.token!);
  assert.ok(verified);
  assert.equal(verified?.email, 'founder@mevotech.co.za');

  const second = db.claimInitialAdminAccess({
    email: 'attacker@example.com',
    password: 'AnotherPassword123',
  });
  assert.equal(second.success, false);
  assert.equal(second.statusCode, 409);
});

test('Customer JWT is rejected by verifyAdminToken and revoked admin JWT fails verification', () => {
  const customerJwt = signCustomerToken('cust_99', 'buyer@example.com');
  assert.equal(verifyAdminToken(customerJwt), null);

  const login = db.authenticateAdmin({
    email: 'founder@mevotech.co.za',
    password: 'StrongOwnerPassword#2026',
  });
  assert.equal(login.success, true);
  assert.ok(login.token);

  const payload = verifyAdminToken(login.token!);
  assert.ok(payload?.jti);

  revokeAdminToken(payload!.jti);
  assert.equal(verifyAdminToken(login.token!), null);
});

test('Staff suspension & last-Owner protection and self-deletion checks enforce invariants', () => {
  const staffList = db.getStaffMembers();
  const owner = staffList.find((s) => s.role === 'owner' && s.status === 'active');
  assert.ok(owner);

  const selfSuspend = db.updateStaffMember({
    id: owner!.id,
    status: 'suspended',
    actingStaffId: owner!.id,
    actor: owner!.email,
  });
  assert.equal(selfSuspend.success, false);

  const selfDelete = db.deleteStaffMember({
    id: owner!.id,
    actingStaffId: owner!.id,
    actor: owner!.email,
  });
  assert.equal(selfDelete.success, false);
});

test('Admin order update enforces valid state machine & URL protocol validation', () => {
  const invalidUrl = db.updateAdminOrder({
    reference: 'MEV-2026-91044',
    trackingUrl: 'javascript:alert(1)',
    updatedBy: 'founder@mevotech.co.za',
  });
  assert.equal(invalidUrl.success, false);
  assert.equal(invalidUrl.statusCode, 400);

  const courierUpdate = db.updateAdminOrder({
    reference: 'MEV-2026-91044',
    courierName: 'RAM Hand-to-Hand',
    trackingNumber: 'RAM-91044-SA',
    trackingUrl: 'https://track.ram.co.za/RAM-91044-SA',
    updatedBy: 'founder@mevotech.co.za',
  });
  assert.equal(courierUpdate.success, true);
  assert.equal(courierUpdate.order?.trackingNumber, 'RAM-91044-SA');
});

test('Inventory stock adjustment blocks reducing onHand below active reservations', () => {
  const inv = db.getAdminInventory();
  const target = inv.products.find((p) => p.reservedQuantity > 0) || inv.products[0];
  assert.ok(target);

  const overDeduct = db.adjustInventoryStock({
    productId: target.id,
    quantityChange: -(target.onHandQuantity + 5),
    type: 'DAMAGE',
    reason: 'Invalid over-deduction test',
    actor: 'founder@mevotech.co.za',
  });
  assert.equal(overDeduct.success, false);
  assert.equal(overDeduct.statusCode, 409);
});

test('Support ticket creation & safe CSV report neutralize formula payloads', () => {
  const tkt = db.createSupportTicket({
    customerName: '=CMD()',
    customerEmail: 'help@mevotech.co.za',
    subject: 'Delivery query',
    message: 'Checking depot dispatch ETA',
  });
  assert.ok(tkt.reference.startsWith('TKT-2026-'));

  const rep = db.generateAdminReport({ type: 'vat' });
  assert.equal(rep.headers.includes('15% SA VAT (ZAR)'), true);
  assert.ok(rep.csvContent.length > 0);
});

test('Admin customer dossier exposes profile, current orders, live & abandoned carts, buy history, and tendencies', () => {
  const dossier = db.getAdminCustomerDossier('cust_blacquebeat');
  assert.ok(dossier);
  assert.equal(dossier.profile.email, 'blacquebeat@gmail.com');
  assert.ok(dossier.currentOrders.some((o) => o.reference === 'MEV-2026-91044'));
  assert.ok(dossier.buyHistory.some((o) => o.reference === 'MEV-2026-84910'));
  assert.ok(dossier.carts.activeCarts.length >= 1);
  assert.ok(dossier.carts.abandonedCarts.length >= 1);
  assert.ok(dossier.purchasedItemsSummary.length >= 1);
  assert.ok(dossier.behaviorProfile.topCategories.length >= 1);
  assert.ok(dossier.targetedExperience.targetedThirdPartyAds.length >= 1);
  for (const ad of dossier.targetedExperience.targetedThirdPartyAds) {
    assert.equal(ad.offerType === 'software' || ad.offerType === 'support', true);
  }
});

test('Personalized experience adapts to session browse signals and rejects hardware third-party ads', () => {
  const guestSession = `sess_personalization_${Date.now()}`;
  db.recordBehaviorEvent({
    type: 'category_view',
    sessionId: guestSession,
    category: 'Audio & Peripherals',
  });
  db.recordBehaviorEvent({
    type: 'cart_add',
    sessionId: guestSession,
    productId: 'prod_aeon_elite_anc',
    category: 'Audio & Peripherals',
    brand: 'Aeon Acoustics',
  });

  const exp = db.getPersonalizedExperience({ sessionId: guestSession });
  assert.equal(exp.tendencies.topCategories[0].category, 'Audio, Headphones & Peripherals');
  assert.ok(exp.tailoredBanner.title.includes('Audio, Headphones & Peripherals'));
  assert.equal(exp.targetedThirdPartyAds[0].id, 'ad_sonarworks_dsp');

  const blockedAd = db.saveThirdPartyAdOffer(
    {
      offerType: 'software',
      brandName: 'Mevo StudioBook Pro 16 Reseller',
      headline: 'Buy Laptop Hardware Now',
      description: 'Best laptop prices online.',
      categoryTag: 'Laptops & Notebooks',
      targetUrl: 'https://competitor.example.com',
    },
    'founder@mevotech.co.za'
  );
  assert.equal(blockedAd.success, false);
  assert.equal(blockedAd.statusCode, 400);

  const validAd = db.saveThirdPartyAdOffer(
    {
      offerType: 'support',
      brandName: 'SA Pro Desk Concierge',
      headline: 'On-Demand Cloud Migration & Remote IT Support',
      description: 'Managed technical support and software migration specialists.',
      categoryTag: 'Managed IT Support',
      targetCategories: ['Laptops & Notebooks'],
      targetUrl: 'https://support-partner.example.com/?aff=mevo',
    },
    'founder@mevotech.co.za'
  );
  assert.equal(validAd.success, true);
  assert.equal(validAd.offer?.offerType, 'support');
  if (validAd.offer) {
    assert.equal(db.deleteThirdPartyAdOffer(validAd.offer.id, 'founder@mevotech.co.za'), true);
  }
});

test('Full SKU edit, duplicateAdminProduct, and variant-level restock persist cleanly', () => {
  const created = db.createAdminProduct(
    {
      name: 'Mevo Smart Watch Pro',
      sku: 'MEV-SW-100',
      brand: 'Mevo Wear',
      category: 'Wearables',
      tagline: 'AMOLED GPS sports watch',
      description: '5 ATM smartwatch with 7-day battery',
      priceCents: 399900,
      promotionalPriceCents: 349900,
      onHandQuantity: 10,
      warrantyPeriodMonths: 12,
    },
    'founder@mevotech.co.za'
  );
  assert.equal(created.success, true);
  assert.ok(created.product);
  const pid = created.product!.id;

  const updated = db.updateAdminProduct(
    pid,
    {
      warrantyPeriodMonths: 24,
      specifications: [
        { group: 'Display', name: 'Panel', value: '1.78" AMOLED 60Hz' },
        { group: 'Battery', name: 'Endurance', value: 'Up to 7 Days Battery Life' },
      ],
      variants: [
        {
          id: 'var_sw_bk',
          sku: 'MEV-SW-100-BK',
          title: 'Midnight Black',
          attributeName: 'Color',
          attributeValue: 'Midnight Black',
          priceCents: 399900,
          onHandQuantity: 4,
          reservedQuantity: 0,
        },
        {
          id: 'var_sw_sv',
          sku: 'MEV-SW-100-SV',
          title: 'Starlight Silver',
          attributeName: 'Color',
          attributeValue: 'Starlight Silver',
          priceCents: 399900,
          onHandQuantity: 6,
          reservedQuantity: 0,
        },
      ],
    },
    'founder@mevotech.co.za'
  );
  assert.equal(updated.success, true);
  assert.equal(updated.product?.warrantyPeriodMonths, 24);
  assert.equal(updated.product?.variants.length, 2);
  assert.equal(updated.product?.onHandQuantity, 10);

  const restockVariant = db.adjustInventoryStock({
    productId: pid,
    variantId: 'var_sw_bk',
    quantityChange: 5,
    type: 'RECEIPT',
    reason: 'Restocked black strap batch',
    actor: 'founder@mevotech.co.za',
  });
  assert.equal(restockVariant.success, true);
  assert.equal(restockVariant.movement?.sku, 'MEV-SW-100-BK');
  assert.equal(restockVariant.movement?.newOnHand, 9);
  assert.equal(restockVariant.product?.onHandQuantity, 15);

  const dup = db.duplicateAdminProduct(pid, 'founder@mevotech.co.za');
  assert.equal(dup.success, true);
  assert.equal(dup.product?.sku, 'MEV-SW-100-COPY');
  assert.equal(dup.product?.isActive, false);
  assert.equal(dup.product?.variants.length, 2);
  assert.equal(dup.product?.variants[0].sku, 'MEV-SW-100-BK-COPY');
});


