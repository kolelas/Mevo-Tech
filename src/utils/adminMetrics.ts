import { Order, Product } from '../types';
import { canonicalizeCategory } from '../data/categories';

export interface TimeSeriesPoint {
  label: string;
  salesCents: number;
  ordersCount: number;
}

const PAID_LIKE_STATUSES = new Set<string>([
  'PAID',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
]);

/**
 * Computes real conversion rate percentage (paid/active orders vs total funnel checkouts + tracked carts).
 */
export function computeConversionRatePercent(
  orders: Order[],
  totalTrackedCarts: number
): number {
  const paidOrders = orders.filter((o) => PAID_LIKE_STATUSES.has(o.status)).length;
  const totalFunnelSessions = Math.max(orders.length + totalTrackedCarts, 1);
  const raw = (paidOrders / totalFunnelSessions) * 100;
  return Number(Math.min(100, Math.max(0, raw)).toFixed(1));
}

/**
 * Builds deterministic time-series buckets for Admin Sales Overview chart across 7d / 30d / 90d / 12m.
 */
export function buildSalesChartSeries(
  orders: Order[],
  timeframe: string = 'Last 30 Days',
  now: Date = new Date()
): TimeSeriesPoint[] {
  const nowMs = now.getTime();
  let bucketCount = 30;
  let bucketSpanMs = 24 * 60 * 60 * 1000; // 30 daily buckets

  if (timeframe === 'Last 7 Days') {
    bucketCount = 7;
    bucketSpanMs = 24 * 60 * 60 * 1000;
  } else if (timeframe === 'Last 90 Days') {
    bucketCount = 18;
    bucketSpanMs = 5 * 24 * 60 * 60 * 1000;
  } else if (timeframe === 'Last 12 Months') {
    bucketCount = 12;
    bucketSpanMs = 30 * 24 * 60 * 60 * 1000;
  }

  const totalWindowMs = bucketCount * bucketSpanMs;
  const startMs = nowMs - totalWindowMs;

  const buckets: TimeSeriesPoint[] = [];
  for (let i = 0; i < bucketCount; i++) {
    const bucketEndMs = startMs + (i + 1) * bucketSpanMs;
    const d = new Date(bucketEndMs);
    const label = d.toLocaleDateString('en-ZA', { month: 'short', day: 'numeric' });
    buckets.push({ label, salesCents: 0, ordersCount: 0 });
  }

  for (const order of orders) {
    if (!PAID_LIKE_STATUSES.has(order.status)) continue;
    const createdMs = new Date(order.createdAt).getTime();
    if (Number.isNaN(createdMs) || createdMs < startMs || createdMs > nowMs + 60_000) continue;

    const rawIndex = Math.floor((createdMs - startMs) / bucketSpanMs);
    const idx = Math.min(bucketCount - 1, Math.max(0, rawIndex));
    buckets[idx].salesCents += order.totalCents || 0;
    buckets[idx].ordersCount += 1;
  }

  return buckets;
}

/**
 * Computes top products ranked by paid revenue with fallback catalog visibility and normalized share % bars.
 */
export function computeTopAdminProducts(
  orders: Order[],
  products: Product[],
  limit: number = 5
): Array<{
  id: string;
  name: string;
  category: string;
  image: string;
  unitsSold: number;
  revenueCents: number;
  sharePercent: number;
}> {
  const stats = new Map<string, { units: number; revenue: number }>();

  for (const order of orders) {
    if (!PAID_LIKE_STATUSES.has(order.status)) continue;
    for (const item of order.items || []) {
      const prev = stats.get(item.productId) || { units: 0, revenue: 0 };
      prev.units += item.quantity || 1;
      prev.revenue += item.totalCents || item.unitPriceCents * (item.quantity || 1);
      stats.set(item.productId, prev);
    }
  }

  const ranked = products.map((p) => {
    const st = stats.get(p.id) || { units: 0, revenue: 0 };
    return {
      id: p.id,
      name: p.name,
      category: p.category,
      image: p.primaryImage,
      unitsSold: st.units,
      revenueCents: st.revenue,
    };
  });

  ranked.sort((a, b) => {
    if (b.revenueCents !== a.revenueCents) return b.revenueCents - a.revenueCents;
    return b.unitsSold - a.unitsSold;
  });

  const sliced = ranked.slice(0, Math.max(1, limit));
  const maxRev = Math.max(sliced[0]?.revenueCents || 0, 1);

  return sliced.map((entry) => ({
    ...entry,
    sharePercent: entry.revenueCents > 0 ? Math.max(12, Math.round((entry.revenueCents / maxRev) * 100)) : 8,
  }));
}

/**
 * Aggregates paid revenue and units sold per product category, collapsing tail entries into "Others".
 * Pads remaining slots up to `limit` with distinct catalog categories at 0% so the legend stays balanced.
 */
export function computeSalesByCategory(
  orders: Order[],
  products: Product[],
  limit: number = 5
): Array<{ category: string; revenueCents: number; unitsSold: number; sharePercent: number }> {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const catStats = new Map<string, { revenueCents: number; unitsSold: number }>();
  const distinctCatalogCategories = Array.from(new Set(products.map((p) => canonicalizeCategory(p.category))));

  for (const order of orders) {
    if (!PAID_LIKE_STATUSES.has(order.status)) continue;
    for (const item of order.items || []) {
      const rawCat = productMap.get(item.productId)?.category;
      const cat = rawCat ? canonicalizeCategory(rawCat) : 'Unclassified';
      const prev = catStats.get(cat) || { revenueCents: 0, unitsSold: 0 };
      prev.unitsSold += item.quantity || 1;
      prev.revenueCents += item.totalCents || item.unitPriceCents * (item.quantity || 1);
      catStats.set(cat, prev);
    }
  }

  const safeLimit = Math.max(2, limit);

  if (catStats.size === 0) {
    return distinctCatalogCategories.slice(0, safeLimit).map((category) => ({
      category,
      revenueCents: 0,
      unitsSold: 0,
      sharePercent: 0,
    }));
  }

  const sorted = Array.from(catStats.entries())
    .map(([category, st]) => ({ category, ...st }))
    .sort((a, b) => b.revenueCents - a.revenueCents);

  const top =
    sorted.length > safeLimit
      ? [
          ...sorted.slice(0, safeLimit - 1),
          sorted.slice(safeLimit - 1).reduce(
            (acc, item) => ({
              category: 'Others',
              revenueCents: acc.revenueCents + item.revenueCents,
              unitsSold: acc.unitsSold + item.unitsSold,
            }),
            { category: 'Others', revenueCents: 0, unitsSold: 0 }
          ),
        ]
      : [...sorted];

  const totalRev = top.reduce((sum, entry) => sum + entry.revenueCents, 0);
  const rawShares =
    totalRev > 0
      ? top.map((entry) => Math.round((entry.revenueCents / totalRev) * 100))
      : top.map(() => 0);

  if (totalRev > 0) {
    const diff = 100 - rawShares.reduce((sum, s) => sum + s, 0);
    if (rawShares.length > 0 && diff !== 0) {
      rawShares[0] = Math.max(0, rawShares[0] + diff);
    }
  }

  const result = top.map((entry, idx) => ({
    ...entry,
    sharePercent: rawShares[idx] || 0,
  }));

  const used = new Set(result.map((r) => r.category));
  for (const cat of distinctCatalogCategories) {
    if (result.length >= safeLimit) break;
    if (!used.has(cat)) {
      used.add(cat);
      result.push({
        category: cat,
        revenueCents: 0,
        unitsSold: 0,
        sharePercent: 0,
      });
    }
  }

  return result;
}

/**
 * Formats an exact readable start–end window label for the Admin Overview header pill.
 */
export function formatTimeframeDateRange(
  timeframe: string = 'Last 30 Days',
  now: Date = new Date()
): string {
  const daysMap: Record<string, number> = {
    'Last 7 Days': 7,
    'Last 30 Days': 30,
    'Last 90 Days': 90,
    'Last 12 Months': 365,
  };
  const days = daysMap[timeframe] || 30;
  const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-ZA', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  return `${fmt(start)} – ${fmt(now)}`;
}

/**
 * Sanitizes a single CSV cell per OWASP CSV/Formula Injection guidance and RFC-4180 quoting.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

/**
 * Generates RFC-4180 CSV content with formula-injection neutralization.
 */
export function buildSafeCsvReport(headers: string[], rows: Array<Array<unknown>>): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

/**
 * Formats integer ZAR cents into human-readable Rand display.
 */
export function formatAdminZAR(cents: number): string {
  const rands = (cents || 0) / 100;
  return `R ${rands.toLocaleString('en-ZA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
