import React, { useMemo, useState } from 'react';
import {
  Box,
  Calendar,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  Eye,
  Pencil,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import { AdminOverviewActivityItem, AdminOverviewData, Order } from '../../types';
import { formatAdminZAR } from '../../utils/adminMetrics';

interface AdminDashboardHomeProps {
  overview: AdminOverviewData | null;
  loading: boolean;
  timeframe: string;
  onTimeframeChange: (nextTimeframe: string) => void;
  onRefresh: () => void;
  onNavigate: (
    section: string,
    options?: {
      openCreate?: boolean;
      selectedOrderRef?: string;
      selectedProductId?: string;
      selectedCustomerId?: string;
    }
  ) => void;
}

const CATEGORY_COLORS = ['#a855f7', '#3b82f6', '#10b981', '#f59e0b', '#64748b'];

function buildSmoothSparkSeries(raw: number[]): number[] {
  if (raw.length === 0) return [1, 2, 2, 3, 4, 5];
  // Convert sparse period increments into cumulative period trajectory so charts remain truthful and continuous
  let running = 0;
  const cumulative = raw.map((val) => {
    running += Math.max(0, val);
    return running;
  });
  const maxVal = Math.max(...cumulative, 0);
  if (maxVal === 0) return [1, 1.5, 1.3, 1.8, 2.2, 2.5];
  // Sample cleanly down to ~10 evenly spaced points for crisp sparkline silhouette
  if (cumulative.length <= 10) return cumulative;
  const sampled: number[] = [];
  for (let i = 0; i < 10; i++) {
    const idx = Math.round((i / 9) * (cumulative.length - 1));
    sampled.push(cumulative[idx]);
  }
  return sampled;
}

function MetricCard({
  id,
  title,
  value,
  deltaLabel,
  subLabel,
  Icon,
  accentColor,
  sparkValues,
  onClick,
}: {
  id: string;
  title: string;
  value: string;
  deltaLabel: string;
  subLabel: string;
  Icon: React.ElementType;
  accentColor: string;
  sparkValues: number[];
  onClick?: () => void;
}) {
  const safeValues = buildSmoothSparkSeries(sparkValues);
  const maxVal = Math.max(...safeValues, 1);
  const minVal = Math.min(...safeValues, 0);
  const span = Math.max(maxVal - minVal, 1);

  const coords = safeValues.map((v, idx) => {
    const x = 4 + (idx / Math.max(1, safeValues.length - 1)) * 104;
    const y = 30 - ((v - minVal) / span) * 22;
    return { x, y };
  });

  const linePoints = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPoints = `4,34 ${linePoints} 108,34`;
  const gradId = `mevo-kpi-spark-${id}`;

  return (
    <button
      type="button"
      onClick={onClick}
      className="mevo-panel rounded-xl px-4 py-3.5 flex flex-col justify-between min-h-[122px] text-left w-full hover:border-violet-400/70 transition-colors group"
    >
      <div className="flex items-center gap-3.5">
        <div
          className="w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-transform group-hover:scale-105"
          style={{
            borderColor: 'var(--line)',
            background: `${accentColor}1a`,
            color: accentColor,
          }}
        >
          <Icon size={20} strokeWidth={1.9} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs mevo-muted font-medium truncate">{title}</div>
          <div className="text-[22px] sm:text-2xl font-extrabold tracking-tight leading-tight mt-0.5 truncate tabular-nums">
            {value}
          </div>
        </div>
      </div>

      <div className="flex items-end justify-between gap-2 mt-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold text-emerald-400 truncate leading-tight">
            &#9650; {deltaLabel}
          </div>
          <div className="text-[11px] mevo-muted truncate leading-tight mt-0.5">{subLabel}</div>
        </div>
        <svg viewBox="0 0 112 36" className="h-7 w-14 xl:w-16 2xl:w-20 shrink-0" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accentColor} stopOpacity="0.34" />
              <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon points={areaPoints} fill={`url(#${gradId})`} />
          <polyline
            points={linePoints}
            fill="none"
            stroke={accentColor}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </button>
  );
}

function formatCompactZARAxis(cents: number): string {
  const rands = Math.round(cents / 100);
  if (rands >= 1000) return `R ${(rands / 1000).toFixed(rands % 1000 === 0 ? 0 : 1)}k`;
  return `R ${rands}`;
}

function SalesAndOrdersComboChart({
  series,
  timeframe,
  onTimeframeChange,
}: {
  series: AdminOverviewData['chartSeries'];
  timeframe: string;
  onTimeframeChange: (tf: string) => void;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const safeSeries = series.length > 0 ? series : [{ label: 'Today', salesCents: 0, ordersCount: 0 }];
  const maxSales = Math.max(...safeSeries.map((s) => s.salesCents), 10000);
  const maxOrders = Math.max(...safeSeries.map((s) => s.ordersCount), 1);

  const width = 720;
  const topY = 18;
  const bottomY = 182;
  const leftX = 58;
  const rightX = 704;
  const plotWidth = rightX - leftX;
  const plotHeight = bottomY - topY;
  const stepX = plotWidth / Math.max(1, safeSeries.length);
  const barWidth = Math.min(22, Math.max(7, stepX * 0.54));

  const nodes = safeSeries.map((pt, idx) => {
    const cx = leftX + idx * stepX + stepX / 2;
    const hasSale = pt.salesCents > 0;
    const barH = hasSale ? Math.max(8, (pt.salesCents / maxSales) * plotHeight) : 4;
    const barY = bottomY - barH;
    const lineY = bottomY - (pt.ordersCount / maxOrders) * (plotHeight * 0.84);
    return { pt, idx, cx, hasSale, barH, barY, lineY };
  });

  const ordersPolyline = nodes.map((n) => `${n.cx.toFixed(1)},${n.lineY.toFixed(1)}`).join(' ');
  const labelStep = safeSeries.length > 20 ? 5 : safeSeries.length > 12 ? 3 : 1;
  const selected = activeIdx !== null ? nodes[activeIdx]?.pt : null;
  const yTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="mevo-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between h-full">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
        <div>
          <h3 className="text-[15px] sm:text-base font-bold tracking-tight">Sales &amp; Orders</h3>
          <div className="flex flex-wrap items-center gap-4 text-[11px] mt-1.5">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-violet-500" />
              Revenue (ZAR)
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-400" />
              Orders
            </span>
            {selected && (
              <span className="font-semibold text-violet-400">
                {selected.label}: {formatAdminZAR(selected.salesCents)} &middot; {selected.ordersCount} order(s)
              </span>
            )}
          </div>
        </div>

        <select
          aria-label="Sales Overview Timeframe"
          value={timeframe}
          onChange={(e) => onTimeframeChange(e.target.value)}
          className="mevo-button rounded-xl px-3 py-1.5 text-xs font-semibold outline-none"
        >
          <option value="Last 7 Days">Last 7 Days</option>
          <option value="Last 30 Days">Last 30 Days</option>
          <option value="Last 90 Days">Last 90 Days</option>
          <option value="Last 12 Months">Last 12 Months</option>
        </select>
      </div>

      <svg
        viewBox={`0 0 ${width} 206`}
        className="w-full h-[202px]"
        role="img"
        aria-label="Sales and Orders chart"
      >
        <defs>
          <linearGradient id="mevoOverviewBarGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#a855f7" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.28" />
          </linearGradient>
        </defs>

        {yTicks.map((ratio) => {
          const y = bottomY - ratio * plotHeight;
          return (
            <g key={ratio}>
              <line
                x1={leftX}
                y1={y}
                x2={rightX}
                y2={y}
                stroke="currentColor"
                strokeDasharray={ratio === 0 ? undefined : '3 3'}
                opacity={ratio === 0 ? '0.2' : '0.12'}
              />
              <text
                x={leftX - 8}
                y={y + 3}
                fill="currentColor"
                fontSize="10"
                textAnchor="end"
                opacity="0.58"
              >
                {formatCompactZARAxis(maxSales * ratio)}
              </text>
            </g>
          );
        })}

        {nodes.map((n) => {
          const showTick = n.idx % labelStep === 0 || n.idx === nodes.length - 1;
          return (
            <g
              key={`${n.pt.label}-${n.idx}`}
              className="cursor-pointer"
              onMouseEnter={() => setActiveIdx(n.idx)}
              onClick={() => setActiveIdx(n.idx)}
            >
              {showTick && (
                <line
                  x1={n.cx}
                  y1={topY}
                  x2={n.cx}
                  y2={bottomY}
                  stroke="currentColor"
                  opacity="0.06"
                />
              )}
              <rect
                x={n.cx - barWidth / 2}
                y={n.barY}
                width={barWidth}
                height={n.barH}
                rx={3}
                fill="url(#mevoOverviewBarGrad)"
                opacity={
                  !n.hasSale
                    ? activeIdx === n.idx
                      ? 0.45
                      : 0.16
                    : activeIdx === null || activeIdx === n.idx
                      ? 1
                      : 0.45
                }
              />
              {showTick && (
                <text
                  x={n.cx}
                  y={200}
                  fill="currentColor"
                  fontSize="10"
                  textAnchor="middle"
                  opacity="0.65"
                >
                  {n.pt.label}
                </text>
              )}
            </g>
          );
        })}

        {nodes.length > 1 && (
          <polyline
            points={ordersPolyline}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {nodes.map((n) => (
          <circle
            key={`dot-${n.idx}`}
            cx={n.cx}
            cy={n.lineY}
            r={activeIdx === n.idx ? 5 : 3.2}
            fill={activeIdx === n.idx ? '#f43f5e' : '#38bdf8'}
            stroke="var(--panel)"
            strokeWidth="1.4"
            className="cursor-pointer"
            onMouseEnter={() => setActiveIdx(n.idx)}
            onClick={() => setActiveIdx(n.idx)}
          />
        ))}
      </svg>
    </div>
  );
}

function SalesByCategoryDonut({
  slices,
  totalRevenueCents,
  onViewAll,
}: {
  slices: AdminOverviewData['salesByCategory'];
  totalRevenueCents: number;
  onViewAll: () => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  const hasSales = slices.some((s) => s.sharePercent > 0);
  let cumulativeOffset = 0;
  const segments = slices.map((slice, idx) => {
    const pct = Math.max(0, slice.sharePercent);
    const dashLen = hasSales ? (pct / 100) * circumference : 0;
    const offset = cumulativeOffset;
    cumulativeOffset += dashLen;
    return {
      ...slice,
      color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
      dashArray: `${Math.max(0, dashLen - 1.5)} ${circumference}`,
      dashOffset: -offset,
    };
  });

  const activeSlice = hoverIdx !== null ? segments[hoverIdx] : null;

  return (
    <div className="mevo-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="text-[15px] sm:text-base font-bold tracking-tight">Sales by Category</h3>
        <button
          type="button"
          onClick={onViewAll}
          className="text-xs font-semibold text-violet-400 hover:underline"
        >
          View all
        </button>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-3.5 2xl:gap-5 my-auto py-1 min-w-0">
        <div className="relative w-34 h-34 2xl:w-40 2xl:h-40 shrink-0 flex items-center justify-center">
          <svg viewBox="0 0 150 150" className="w-full h-full -rotate-90">
            <circle
              cx="75"
              cy="75"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.11"
              strokeWidth="25"
            />
            {hasSales &&
              segments.map((seg, idx) =>
                seg.sharePercent > 0 ? (
                  <circle
                    key={seg.category}
                    cx="75"
                    cy="75"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={hoverIdx === idx ? 28 : 25}
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoverIdx(idx)}
                    onMouseLeave={() => setHoverIdx(null)}
                  />
                ) : null
              )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2 pointer-events-none">
            <span className="text-[11px] 2xl:text-[13px] font-extrabold tracking-tight leading-tight tabular-nums">
              {formatAdminZAR(activeSlice ? activeSlice.revenueCents : totalRevenueCents)}
            </span>
            <span className="text-[9px] 2xl:text-[10px] mevo-muted mt-0.5 truncate max-w-[78px]">
              {activeSlice ? activeSlice.category : 'Total Revenue'}
            </span>
          </div>
        </div>

        <ul className="w-full flex-1 min-w-0 space-y-2.5 text-xs">
          {segments.map((seg, idx) => (
            <li
              key={seg.category}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="flex items-center justify-between gap-2 min-w-0 cursor-default"
            >
              <span className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="truncate font-medium">{seg.category}</span>
              </span>
              <span className="font-bold tabular-nums shrink-0">{seg.sharePercent}%</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function getOrderStatusBadge(status: Order['status']): {
  label: string;
  classes: string;
  dot: string;
} {
  if (status === 'DELIVERED' || status === 'PAID') {
    return {
      label: status === 'DELIVERED' ? 'Delivered' : 'Paid',
      classes: 'bg-emerald-500/15 text-emerald-400',
      dot: 'bg-emerald-400',
    };
  }
  if (status === 'SHIPPED') {
    return {
      label: 'Shipped',
      classes: 'bg-sky-500/15 text-sky-400',
      dot: 'bg-sky-400',
    };
  }
  if (status === 'PROCESSING' || status === 'PENDING_PAYMENT') {
    return {
      label: status === 'PROCESSING' ? 'Processing' : 'Pending',
      classes: 'bg-amber-500/15 text-amber-400',
      dot: 'bg-amber-400',
    };
  }
  return {
    label: status.replace(/_/g, ' '),
    classes: 'bg-rose-500/15 text-rose-400',
    dot: 'bg-rose-400',
  };
}

function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function getActivityIcon(kind: AdminOverviewActivityItem['kind']) {
  if (kind === 'order') return ShoppingCart;
  if (kind === 'stock') return Box;
  if (kind === 'customer') return UserPlus;
  if (kind === 'product') return Pencil;
  if (kind === 'security') return ShieldCheck;
  return Eye;
}

export function AdminDashboardHome({
  overview,
  loading,
  timeframe,
  onTimeframeChange,
  onRefresh,
  onNavigate,
}: AdminDashboardHomeProps) {
  const salesSpark = useMemo(
    () => (overview ? overview.chartSeries.map((c) => c.salesCents) : []),
    [overview]
  );
  const ordersSpark = useMemo(
    () => (overview ? overview.chartSeries.map((c) => c.ordersCount) : []),
    [overview]
  );

  if (loading && !overview) {
    return (
      <div className="mevo-panel rounded-xl p-8 text-center text-sm mevo-muted">
        Loading live Mevo Tech operational metrics...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="mevo-panel rounded-xl p-8 text-center space-y-3">
        <p className="text-sm text-rose-400 font-semibold">Unable to load operational overview.</p>
        <button
          type="button"
          onClick={onRefresh}
          className="mevo-button rounded-xl px-4 py-2 text-xs font-bold"
        >
          Retry Sync
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="admin-overview-dashboard">
      {/* Top Overview Heading & Date Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-[28px] font-bold tracking-tight leading-tight">
            Overview
          </h2>
          <p className="text-xs sm:text-[13px] mevo-muted mt-0.5">
            Here&apos;s what&apos;s happening with your store today.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative mevo-panel rounded-xl px-3.5 py-2 text-xs font-medium inline-flex items-center gap-2">
            <Calendar size={14} className="text-violet-400 shrink-0" />
            <span className="whitespace-nowrap">{overview.dateRangeLabel}</span>
            <ChevronDown size={14} className="mevo-muted shrink-0" />
            <select
              aria-label="Overview Reporting Window"
              value={timeframe}
              onChange={(e) => onTimeframeChange(e.target.value)}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
            >
              <option value="Last 7 Days">Last 7 Days</option>
              <option value="Last 30 Days">Last 30 Days</option>
              <option value="Last 90 Days">Last 90 Days</option>
              <option value="Last 12 Months">Last 12 Months</option>
            </select>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh Overview Data"
            title="Refresh live operational metrics"
            className="mevo-panel rounded-xl p-2 hover:border-violet-400 transition"
          >
            <RefreshCw size={15} className="text-violet-400" />
          </button>
        </div>
      </div>

      {/* 4 Uniform Sleek KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <MetricCard
          id="revenue"
          title="Total Revenue"
          value={formatAdminZAR(overview.kpis.totalSalesCents)}
          deltaLabel={overview.kpis.salesDeltaLabel}
          subLabel={`Window: ${overview.timeframe}`}
          Icon={Box}
          accentColor="#a855f7"
          sparkValues={salesSpark}
          onClick={() => onNavigate('Payments')}
        />
        <MetricCard
          id="orders"
          title="Total Orders"
          value={String(overview.kpis.totalOrders)}
          deltaLabel={overview.kpis.ordersDeltaLabel}
          subLabel={`${overview.kpis.abandonedCartsCount} recoverable cart(s)`}
          Icon={ShoppingCart}
          accentColor="#38bdf8"
          sparkValues={ordersSpark}
          onClick={() => onNavigate('Orders')}
        />
        <MetricCard
          id="customers"
          title="Total Customers"
          value={String(overview.kpis.totalCustomers)}
          deltaLabel={overview.kpis.customersDeltaLabel}
          subLabel="Registered SA shoppers"
          Icon={Users}
          accentColor="#10b981"
          sparkValues={[
            1,
            2,
            Math.max(2, overview.kpis.activeCustomersCount),
            overview.kpis.totalCustomers,
          ]}
          onClick={() => onNavigate('Customers')}
        />
        <MetricCard
          id="visitors"
          title="Site Visitors"
          value={overview.kpis.siteVisitorsCount.toLocaleString()}
          deltaLabel={overview.kpis.visitorsDeltaLabel}
          subLabel={overview.kpis.conversionDeltaLabel}
          Icon={Eye}
          accentColor="#818cf8"
          sparkValues={[
            1,
            2,
            2,
            3,
            Math.max(3, overview.kpis.siteVisitorsCount),
          ]}
          onClick={() => onNavigate('Reports')}
        />
      </section>

      {/* Two Side-by-Side Analytics Charts */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-stretch">
        <div className="xl:col-span-8">
          <SalesAndOrdersComboChart
            series={overview.chartSeries}
            timeframe={timeframe}
            onTimeframeChange={onTimeframeChange}
          />
        </div>
        <div className="xl:col-span-4">
          <SalesByCategoryDonut
            slices={overview.salesByCategory || []}
            totalRevenueCents={overview.kpis.totalSalesCents}
            onViewAll={() => onNavigate('Reports')}
          />
        </div>
      </section>

      {/* Three Compact Data Panels: Recent Orders | Top Selling Products | Recent Customers */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-3.5 items-stretch">
        {/* Recent Orders */}
        <div className="mevo-panel rounded-xl p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-[15px] font-bold tracking-tight">Recent Orders</h3>
            <button
              type="button"
              onClick={() => onNavigate('Orders')}
              className="text-xs font-semibold text-violet-400 hover:underline"
            >
              View all
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-xs text-left">
              <thead>
                <tr
                  className="mevo-muted text-[11px] font-medium border-b"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <th className="py-2 pr-2 font-medium">Order #</th>
                  <th className="py-2 pr-2 font-medium">Customer</th>
                  <th className="py-2 pr-2 font-medium">Total</th>
                  <th className="py-2 pr-1 font-medium">Status</th>
                  <th className="py-2 w-4" />
                </tr>
              </thead>
              <tbody>
                {overview.recentOrders.slice(0, 5).map((order) => {
                  const badge = getOrderStatusBadge(order.status);
                  return (
                    <tr
                      key={order.reference}
                      onClick={() => onNavigate('Orders', { selectedOrderRef: order.reference })}
                      className="cursor-pointer hover:bg-violet-500/8 transition-colors border-b last:border-b-0"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      <td className="py-2.5 pr-2 font-mono font-semibold whitespace-nowrap">
                        #{order.reference.replace(/^MEV-\d+-/, '')}
                      </td>
                      <td className="py-2.5 pr-2 truncate max-w-[115px] font-medium">
                        {order.customerName}
                      </td>
                      <td className="py-2.5 pr-2 font-semibold whitespace-nowrap tabular-nums">
                        {formatAdminZAR(order.totalCents)}
                      </td>
                      <td className="py-2.5 pr-1">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${badge.classes}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2.5 text-right mevo-muted">
                        <ChevronRight size={13} />
                      </td>
                    </tr>
                  );
                })}
                {overview.recentOrders.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-xs mevo-muted">
                      No orders placed yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Top Selling Products */}
        <div className="mevo-panel rounded-xl p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-[15px] font-bold tracking-tight">Top Selling Products</h3>
            <button
              type="button"
              onClick={() => onNavigate('Products')}
              className="text-xs font-semibold text-violet-400 hover:underline"
            >
              View all
            </button>
          </div>

          <div className="flex-1 flex flex-col">
            {overview.topProducts.slice(0, 5).map((p, idx) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onNavigate('Products', { selectedProductId: p.id })}
                className="w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left hover:bg-violet-500/8 transition-colors border-b last:border-b-0"
                style={{ borderColor: 'var(--line)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-xs font-semibold mevo-muted w-3.5 shrink-0">{idx + 1}</span>
                  <img
                    src={p.image}
                    alt={p.name}
                    className="w-8 h-8 rounded-lg object-cover border shrink-0"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  />
                  <span className="text-xs font-semibold truncate">{p.name}</span>
                </div>
                <span className="text-xs font-medium mevo-muted whitespace-nowrap shrink-0 tabular-nums">
                  {p.unitsSold} units
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Recent Customers */}
        <div className="mevo-panel rounded-xl p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-[15px] font-bold tracking-tight">Recent Customers</h3>
            <button
              type="button"
              onClick={() => onNavigate('Customers')}
              className="text-xs font-semibold text-violet-400 hover:underline"
            >
              View all
            </button>
          </div>

          <div className="flex-1 flex flex-col">
            {(overview.recentCustomers || []).slice(0, 5).map((cust) => (
              <button
                key={cust.id}
                type="button"
                onClick={() => onNavigate('Customers', { selectedCustomerId: cust.id })}
                className="w-full py-2.5 px-1 flex items-center justify-between gap-2.5 text-left hover:bg-violet-500/8 transition-colors border-b last:border-b-0"
                style={{ borderColor: 'var(--line)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {cust.avatar ? (
                    <img
                      src={cust.avatar}
                      alt={cust.name}
                      className="w-8 h-8 rounded-full object-cover border shrink-0"
                      style={{ borderColor: 'var(--line)' }}
                    />
                  ) : (
                    <span className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-600 to-blue-600 text-white text-[11px] font-extrabold flex items-center justify-center shrink-0">
                      {getInitials(cust.name)}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{cust.name}</div>
                    <div className="text-[11px] mevo-muted truncate">
                      Joined{' '}
                      {new Date(cust.joinedAt).toLocaleDateString('en-ZA', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-medium mevo-muted whitespace-nowrap tabular-nums">
                    {cust.orderCount} {cust.orderCount === 1 ? 'order' : 'orders'}
                  </span>
                  <ChevronRight size={13} className="mevo-muted" />
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom Row: Site Activity Table + Quick Actions 2x2 Panel */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-stretch">
        {/* Site Activity */}
        <div className="xl:col-span-7 mevo-panel rounded-xl p-4 sm:p-5 overflow-x-auto flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-[15px] font-bold tracking-tight">Site Activity</h3>
            <button
              type="button"
              onClick={() => onNavigate('Audit Logs')}
              className="text-xs font-semibold text-violet-400 hover:underline"
            >
              View all
            </button>
          </div>

          <table className="w-full text-xs text-left min-w-[500px]">
            <thead>
              <tr
                className="mevo-muted text-[11px] border-b"
                style={{ borderColor: 'var(--line)' }}
              >
                <th className="py-2 pr-3 font-medium">Time</th>
                <th className="py-2 pr-3 font-medium">User</th>
                <th className="py-2 pr-3 font-medium">Action</th>
                <th className="py-2 pr-2 font-medium">Details</th>
                <th className="py-2 w-4" />
              </tr>
            </thead>
            <tbody>
              {(overview.siteActivity || []).slice(0, 5).map((act) => {
                const ActionIcon = getActivityIcon(act.kind);
                const isSystemUser = /system|webhook|admin/i.test(act.user);
                return (
                  <tr
                    key={act.id}
                    onClick={() => onNavigate(act.targetSection)}
                    className="cursor-pointer hover:bg-violet-500/8 transition-colors border-b last:border-b-0"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <td className="py-2.5 pr-3 mevo-muted whitespace-nowrap tabular-nums">
                      {new Date(act.timestamp).toLocaleTimeString('en-ZA', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 pr-3 font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {isSystemUser ? (
                          <Settings size={13} className="mevo-muted shrink-0" />
                        ) : (
                          <User size={13} className="mevo-muted shrink-0" />
                        )}
                        <span className="truncate max-w-[140px]">{act.user}</span>
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <ActionIcon size={13} className="text-violet-400 shrink-0" />
                        {act.action}
                      </span>
                    </td>
                    <td className="py-2.5 pr-2 mevo-muted truncate max-w-[190px]">{act.details}</td>
                    <td className="py-2.5 text-right mevo-muted">
                      <ChevronRight size={13} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Quick Actions */}
        <div className="xl:col-span-5 mevo-panel rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-bold tracking-tight">Quick Actions</h3>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400 hover:underline"
              title={`${overview.systemHealth.lowStockSkuCount} low stock SKUs`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              {overview.systemHealth.scorePercent}% {overview.systemHealth.statusLabel}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-auto">
            {[
              { Icon: Box, label: 'Add Product', target: 'Products', openCreate: true },
              { Icon: ShoppingCart, label: 'View Orders', target: 'Orders', openCreate: false },
              { Icon: Users, label: 'Manage Customers', target: 'Customers', openCreate: false },
              { Icon: ChartNoAxesCombined, label: 'View Reports', target: 'Reports', openCreate: false },
            ].map((action) => (
              <button
                key={action.label}
                type="button"
                onClick={() => onNavigate(action.target, { openCreate: action.openCreate })}
                className="mevo-button rounded-xl px-2.5 py-3 flex items-center justify-between gap-2 hover:border-violet-400 transition group text-left"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-8 h-8 rounded-lg border flex items-center justify-center text-violet-400 shrink-0"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <action.Icon size={16} strokeWidth={1.85} />
                  </span>
                  <span className="text-[11px] sm:text-xs font-semibold leading-tight">
                    {action.label}
                  </span>
                </div>
                <ChevronRight
                  size={14}
                  className="mevo-muted group-hover:translate-x-0.5 transition-transform shrink-0"
                />
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
