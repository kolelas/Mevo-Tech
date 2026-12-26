import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTailoredExperience,
  computeCustomerTendencyProfile,
  DEFAULT_SOFTWARE_SUPPORT_ADS,
  isSafeHttpUrl,
  validateThirdPartyAdOffer,
} from './personalization';
import { CouponDiscount, Order, Product } from '../types';

const sampleProducts: Product[] = [
  {
    id: 'prod_studiobook_16',
    slug: 'mevo-studiobook-pro-16',
    name: 'Mevo StudioBook Pro 16',
    sku: 'MEV-NB-16PRO',
    brand: 'Mevo Precision',
    category: 'Laptops & Notebooks',
    tagline: 'Workstation laptop',
    description: 'Flagship laptop',
    priceCents: 3899900,
    promotionalPriceCents: 3499900,
    costPriceCents: 2700000,
    primaryImage: '/img/laptop.jpg',
    images: [],
    specifications: [],
    variants: [],
    onHandQuantity: 10,
    reservedQuantity: 1,
    lowStockThreshold: 2,
    isActive: true,
    isFeatured: true,
    warrantyPeriodMonths: 24,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'prod_lumina_34_oled',
    slug: 'lumina-34-curved-oled',
    name: 'Lumina 34" Curved QD-OLED',
    sku: 'MEV-MON-34OLED',
    brand: 'Lumina Vision',
    category: 'Monitors & Displays',
    tagline: 'Ultrawide OLED display',
    description: 'Curved OLED monitor',
    priceCents: 2199900,
    promotionalPriceCents: 1899900,
    costPriceCents: 1500000,
    primaryImage: '/img/mon.jpg',
    images: [],
    specifications: [],
    variants: [],
    onHandQuantity: 8,
    reservedQuantity: 0,
    lowStockThreshold: 2,
    isActive: true,
    warrantyPeriodMonths: 36,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'prod_terasync_4tb_nvme',
    slug: 'terasync-gen5-4tb-nvme',
    name: 'TeraSync Gen5 4TB NVMe M.2 SSD',
    sku: 'MEV-SSD-4TBG5',
    brand: 'TeraSync',
    category: 'Storage Devices',
    tagline: 'Gen5 NVMe SSD',
    description: 'Fast SSD',
    priceCents: 899900,
    costPriceCents: 600000,
    primaryImage: '/img/ssd.jpg',
    images: [],
    specifications: [],
    variants: [],
    onHandQuantity: 15,
    reservedQuantity: 0,
    lowStockThreshold: 3,
    isActive: true,
    warrantyPeriodMonths: 60,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'prod_aeon_elite_anc',
    slug: 'aeon-elite-anc-headphones',
    name: 'Aeon Elite Wireless ANC Headphones',
    sku: 'MEV-AUD-AEONANC',
    brand: 'Aeon Acoustics',
    category: 'Audio & Peripherals',
    tagline: 'Planar ANC headphones',
    description: 'Wireless studio headphones',
    priceCents: 549900,
    costPriceCents: 350000,
    primaryImage: '/img/aud.jpg',
    images: [],
    specifications: [],
    variants: [],
    onHandQuantity: 20,
    reservedQuantity: 0,
    lowStockThreshold: 4,
    isActive: true,
    warrantyPeriodMonths: 24,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const sampleCoupons: CouponDiscount[] = [
  {
    code: 'MEVO150',
    type: 'FIXED_CENTS',
    value: 15000,
    minOrderCents: 150000,
    description: 'R150 off orders over R1,500',
    isActive: true,
  },
  {
    code: 'MEVOSUPER',
    type: 'PERCENTAGE',
    value: 15,
    minOrderCents: 350000,
    description: '15% off workstation hardware',
    isActive: true,
  },
];

test('isSafeHttpUrl permits https/http and blocks javascript/data URIs', () => {
  assert.equal(isSafeHttpUrl('https://partner.example.com/?aff=1'), true);
  assert.equal(isSafeHttpUrl('http://localhost:3000'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>'), false);
  assert.equal(isSafeHttpUrl(''), false);
});

test('All default third-party offers pass software & support validation', () => {
  for (const offer of DEFAULT_SOFTWARE_SUPPORT_ADS) {
    const res = validateThirdPartyAdOffer(offer, sampleProducts);
    assert.equal(res.valid, true, `Expected ${offer.id} to be valid, got: ${res.reason}`);
  }
});

test('validateThirdPartyAdOffer rejects hardware ads, store products, and unsafe URLs', () => {
  const hardwareLaptopAd = validateThirdPartyAdOffer(
    {
      offerType: 'software',
      brandName: 'MegaLaptop Store',
      headline: 'Buy a New Gaming Laptop Today',
      description: 'Huge laptop deals shipping nationwide.',
      categoryTag: 'Laptops & Notebooks',
      targetUrl: 'https://competitor.example.com',
    },
    sampleProducts
  );
  assert.equal(hardwareLaptopAd.valid, false);

  const exactSkuAd = validateThirdPartyAdOffer(
    {
      offerType: 'support',
      brandName: 'Storage Care Plan',
      headline: 'Extended Care for MEV-SSD-4TBG5',
      description: 'Support service plan for storage software utilities.',
      categoryTag: 'IT Support',
      targetUrl: 'https://support.example.com',
    },
    sampleProducts
  );
  assert.equal(exactSkuAd.valid, false);

  const invalidType = validateThirdPartyAdOffer(
    {
      offerType: 'hardware' as any,
      brandName: 'VPN App',
      headline: 'Encrypted VPN Software',
      description: 'Software suite.',
      targetUrl: 'https://vpn.example.com',
    },
    sampleProducts
  );
  assert.equal(invalidType.valid, false);

  const unsafeUrl = validateThirdPartyAdOffer(
    {
      offerType: 'software',
      brandName: 'VPN App',
      headline: 'Encrypted VPN Software',
      description: 'Annual software subscription.',
      targetUrl: 'javascript:alert(1)',
    },
    sampleProducts
  );
  assert.equal(unsafeUrl.valid, false);
});

test('computeCustomerTendencyProfile and buildTailoredExperience adapt to Monitor + Audio vs Storage signals', () => {
  const monitorOrders: Order[] = [
    {
      id: 'ord_1',
      reference: 'MEV-2026-91044',
      customerId: 'cust_1',
      customerEmail: 'studio@example.co.za',
      customerName: 'Studio Buyer',
      customerPhone: '+27830000000',
      status: 'SHIPPED',
      items: [
        {
          productId: 'prod_lumina_34_oled',
          sku: 'MEV-MON-34OLED',
          name: 'Lumina 34" Curved QD-OLED',
          brand: 'Lumina Vision',
          unitPriceCents: 1899900,
          quantity: 1,
          totalCents: 1899900,
          taxCents: 247813,
        },
      ],
      subtotalCents: 1899900,
      discountCents: 0,
      shippingCents: 0,
      taxCents: 247813,
      totalCents: 1899900,
      currency: 'ZAR',
      shippingAddress: {
        fullName: 'Studio Buyer',
        phone: '+27830000000',
        email: 'studio@example.co.za',
        streetAddress: '10 Rivonia Rd',
        suburb: 'Sandton',
        city: 'Johannesburg',
        province: 'Gauteng',
        postalCode: '2196',
      },
      shippingMethod: {
        id: 'express',
        name: 'Express',
        description: 'Overnight',
        priceCents: 0,
        estimatedDelivery: '1 day',
      },
      paymentMethod: 'payfast',
      paymentAttempts: [],
      statusHistory: [],
      createdAt: '2026-10-01T10:00:00Z',
      updatedAt: '2026-10-02T10:00:00Z',
    },
  ];

  const profile = computeCustomerTendencyProfile({
    products: sampleProducts,
    orders: monitorOrders,
    events: [
      {
        id: 'ev_1',
        type: 'product_view',
        productId: 'prod_lumina_34_oled',
        category: 'Monitors & Displays',
        brand: 'Lumina Vision',
        timestamp: new Date().toISOString(),
      },
    ],
  });

  assert.equal(profile.topCategories[0].category, 'Monitors & Displays');
  assert.equal(profile.preferredBrands[0], 'Lumina Vision');
  assert.equal(profile.totalLifetimeSpendCents, 1899900);

  const experience = buildTailoredExperience({
    products: sampleProducts,
    orders: monitorOrders,
    coupons: sampleCoupons,
    thirdPartyAds: DEFAULT_SOFTWARE_SUPPORT_ADS,
  });

  assert.equal(experience.tailoredVoucher?.code, 'MEVOSUPER');
  assert.ok(experience.tailoredBanner.title.includes('Monitors & Displays'));
  assert.equal(experience.targetedThirdPartyAds.length > 0, true);
  // Display Calibration software or Remote IT Support (Monitor-targeted) should outrank pure Audio DSP
  const topAdIds = experience.targetedThirdPartyAds.slice(0, 3).map((a) => a.id);
  assert.equal(
    topAdIds.includes('ad_calibrite_color_suite') || topAdIds.includes('ad_geekassist_it_support'),
    true
  );
  // Ensure every targeted ad is software or support
  for (const ad of experience.targetedThirdPartyAds) {
    assert.equal(ad.offerType === 'software' || ad.offerType === 'support', true);
  }
});
