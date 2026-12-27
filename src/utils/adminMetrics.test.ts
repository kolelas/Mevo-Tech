import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeCsvReport,
  buildSalesChartSeries,
  computeConversionRatePercent,
  computeSalesByCategory,
  computeTopAdminProducts,
  formatAdminZAR,
  formatTimeframeDateRange,
  sanitizeCsvCell,
} from './adminMetrics';
import { Order, Product } from '../types';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: 'ord_1',
    reference: 'MEV-2026-10001',
    customerEmail: 'buyer@mevotech.co.za',
    customerName: 'Test Buyer',
    customerPhone: '+27 82 111 2222',
    status: 'PAID',
    items: [
      {
        productId: 'prod_1',
        sku: 'SKU-1',
        name: 'Mevo Laptop',
        brand: 'Mevo',
        unitPriceCents: 1500000,
        quantity: 1,
        totalCents: 1500000,
        taxCents: 195652,
      },
    ],
    subtotalCents: 1500000,
    discountCents: 0,
    shippingCents: 0,
    taxCents: 195652,
    totalCents: 1500000,
    currency: 'ZAR',
    shippingAddress: {
      fullName: 'Test Buyer',
      phone: '+27 82 111 2222',
      email: 'buyer@mevotech.co.za',
      streetAddress: '10 Rivonia Rd',
      suburb: 'Sandton',
      city: 'Johannesburg',
      province: 'Gauteng',
      postalCode: '2196',
    },
    shippingMethod: {
      id: 'standard',
      name: 'Standard',
      description: 'Door courier',
      priceCents: 0,
      estimatedDelivery: '2-4 days',
    },
    paymentMethod: 'payfast',
    paymentAttempts: [],
    statusHistory: [],
    createdAt: '2026-11-20T10:00:00Z',
    updatedAt: '2026-11-20T10:00:00Z',
    ...overrides,
  };
}

function makeProduct(id: string, name: string): Product {
  return {
    id,
    slug: id,
    name,
    sku: `SKU-${id}`,
    brand: 'Mevo',
    category: 'Laptops',
    tagline: 'Pro hardware',
    description: 'Description',
    priceCents: 1500000,
    costPriceCents: 1000000,
    primaryImage: '/img.jpg',
    images: ['/img.jpg'],
    specifications: [],
    variants: [],
    onHandQuantity: 10,
    reservedQuantity: 0,
    lowStockThreshold: 2,
    isActive: true,
    warrantyPeriodMonths: 24,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
  };
}

test('adminMetrics: computeConversionRatePercent computes accurate ratio and bounds', () => {
  const orders = [
    makeOrder({ id: 'o1', status: 'PAID' }),
    makeOrder({ id: 'o2', status: 'DELIVERED' }),
    makeOrder({ id: 'o3', status: 'PENDING_PAYMENT' }),
  ];
  // 2 paid orders out of (3 orders + 5 tracked carts = 8) = 25.0%
  assert.equal(computeConversionRatePercent(orders, 5), 25.0);
  assert.equal(computeConversionRatePercent([], 0), 0);
});

test('adminMetrics: buildSalesChartSeries buckets paid orders and excludes failed orders', () => {
  const now = new Date('2026-11-21T12:00:00Z');
  const orders = [
    makeOrder({ id: 'o1', status: 'PAID', totalCents: 100000, createdAt: '2026-11-21T08:00:00Z' }),
    makeOrder({ id: 'o2', status: 'DELIVERED', totalCents: 200000, createdAt: '2026-11-19T08:00:00Z' }),
    makeOrder({ id: 'o3', status: 'PAYMENT_FAILED', totalCents: 999900, createdAt: '2026-11-21T09:00:00Z' }),
  ];

  const series7d = buildSalesChartSeries(orders, 'Last 7 Days', now);
  assert.equal(series7d.length, 7);
  const totalSales = series7d.reduce((sum, pt) => sum + pt.salesCents, 0);
  const totalOrders = series7d.reduce((sum, pt) => sum + pt.ordersCount, 0);
  assert.equal(totalSales, 300000);
  assert.equal(totalOrders, 2);

  const series30d = buildSalesChartSeries(orders, 'Last 30 Days', now);
  assert.equal(series30d.length, 30);
});

test('adminMetrics: computeTopAdminProducts ranks revenue descending with normalized share bar', () => {
  const orders = [
    makeOrder({
      status: 'DELIVERED',
      items: [
        { productId: 'p1', sku: 'S1', name: 'A', brand: 'M', unitPriceCents: 500000, quantity: 2, totalCents: 1000000, taxCents: 130435 },
        { productId: 'p2', sku: 'S2', name: 'B', brand: 'M', unitPriceCents: 250000, quantity: 1, totalCents: 250000, taxCents: 32609 },
      ],
    }),
  ];
  const products = [makeProduct('p1', 'Item A'), makeProduct('p2', 'Item B'), makeProduct('p3', 'Item C')];

  const top = computeTopAdminProducts(orders, products, 3);
  assert.equal(top[0].id, 'p1');
  assert.equal(top[0].revenueCents, 1000000);
  assert.equal(top[0].sharePercent, 100);
  assert.equal(top[1].id, 'p2');
  assert.equal(top[1].sharePercent, 25);
});

test('adminMetrics: sanitizeCsvCell blocks formula injection and escapes quotes cleanly', () => {
  assert.equal(sanitizeCsvCell('=cmd|"/C calc"!A0'), `"'=cmd|""/C calc""!A0"`);
  assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), `'+SUM(A1:A2)`);
  assert.equal(sanitizeCsvCell('-100'), `'-100`);
  assert.equal(sanitizeCsvCell('@HYPERLINK("http://evil")'), `"@HYPERLINK(""http://evil"")"`.replace(/^"@/, `"'@`));
  assert.equal(sanitizeCsvCell('Sandton, ZA'), '"Sandton, ZA"');

  const csv = buildSafeCsvReport(['Order', 'Note'], [['MEV-1', '=1+1']]);
  assert.equal(csv, "Order,Note\r\nMEV-1,'=1+1");
});

test('adminMetrics: formatAdminZAR formats integer cents in ZAR', () => {
  const formatted = formatAdminZAR(4875032);
  assert.ok(formatted.startsWith('R '));
  assert.ok(formatted.includes('48'));
  assert.ok(formatted.includes('750'));
});

test('adminMetrics: computeSalesByCategory aggregates shares accurately and handles empty sales', () => {
  const products = [
    { ...makeProduct('p1', 'Laptop'), category: 'Laptops & Notebooks' },
    { ...makeProduct('p2', 'Monitor'), category: 'Monitors & Displays' },
    { ...makeProduct('p3', 'Headphones'), category: 'Audio & Peripherals' },
  ];
  const orders = [
    makeOrder({
      status: 'DELIVERED',
      items: [
        { productId: 'p1', sku: 'S1', name: 'Laptop', brand: 'M', unitPriceCents: 300000, quantity: 1, totalCents: 300000, taxCents: 39130 },
        { productId: 'p2', sku: 'S2', name: 'Monitor', brand: 'M', unitPriceCents: 100000, quantity: 1, totalCents: 100000, taxCents: 13043 },
      ],
    }),
  ];

  const slices = computeSalesByCategory(orders, products, 5);
  assert.equal(slices.length, 3);
  assert.equal(slices[0].category, 'Computers & Laptops');
  assert.equal(slices[0].sharePercent, 75);
  assert.equal(slices[1].category, 'Monitors & Displays');
  assert.equal(slices[1].sharePercent, 25);
  assert.equal(slices[2].category, 'Audio, Headphones & Peripherals');
  assert.equal(slices[2].sharePercent, 0);

  const emptySlices = computeSalesByCategory([], products, 5);
  assert.equal(emptySlices.length, 3);
  assert.equal(emptySlices[0].sharePercent, 0);
});

test('adminMetrics: formatTimeframeDateRange returns formatted range', () => {
  const label = formatTimeframeDateRange('Last 30 Days', new Date('2026-11-23T12:00:00Z'));
  assert.ok(label.includes('2026'));
  assert.ok(label.includes('–'));
});

