import React, { useEffect, useState } from 'react';
import {
  Activity,
  AppWindow,
  Bell,
  ChartNoAxesCombined,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  Headphones,
  Heart,
  History,
  Package,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  Tag,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import {
  AdminCustomerDossier,
  CouponDiscount,
  CustomerAccount,
  CustomerAccountStatus,
  OrderStatus,
  PaymentAttempt,
  PromotionalBanner,
  StaffMember,
  StoreSettings,
  SupportTicket,
  SupportTicketPriority,
  SupportTicketStatus,
  ThirdPartyAdOffer,
  ThirdPartyAdOfferType,
} from '../../types';
import { formatAdminZAR } from '../../utils/adminMetrics';
import { SponsoredAdCard } from '../SponsoredAdCard';

const STORE_HARDWARE_CATEGORIES = [
  'Laptops & Notebooks',
  'Monitors & Displays',
  'Desktops & Workstations',
  'Audio & Peripherals',
  'Storage Devices',
  'Networking & Smart Home',
];

export function CustomersPanel({
  initialSelectedCustomerId,
  onNotify,
  onOverviewChanged,
}: {
  initialSelectedCustomerId?: string;
  onNotify: (msg: string) => void;
  onOverviewChanged: () => void;
}) {
  const [customers, setCustomers] = useState<CustomerAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [policyReason, setPolicyReason] = useState('');
  const [selectedDossier, setSelectedDossier] = useState<AdminCustomerDossier | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierError, setDossierError] = useState('');
  const [dossierTab, setDossierTab] = useState<'overview' | 'orders' | 'carts' | 'tendencies'>('overview');

  const loadCustomers = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api.getAdminCustomers({ status: statusFilter, search });
      setCustomers(list);
    } catch (err: any) {
      setError(err?.message || 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, [statusFilter]);

  const handleOpenDossier = async (customerId: string) => {
    setDossierLoading(true);
    setDossierError('');
    setDossierTab('overview');
    try {
      const dossier = await api.getAdminCustomerDossier(customerId);
      setSelectedDossier(dossier);
    } catch (err: any) {
      setDossierError(err?.message || 'Failed to load full customer dossier');
    } finally {
      setDossierLoading(false);
    }
  };

  useEffect(() => {
    if (initialSelectedCustomerId) {
      handleOpenDossier(initialSelectedCustomerId);
    }
  }, [initialSelectedCustomerId]);

  const handleStatusChange = async (cust: CustomerAccount, status: CustomerAccountStatus) => {
    setError('');
    try {
      const updated = await api.updateAdminCustomerStatus(cust.id, {
        status,
        reason: policyReason.trim() || undefined,
      });
      setCustomers((prev) =>
        prev.map((c) => (c.id === updated.id ? { ...updated, orderCount: c.orderCount, totalSpendCents: c.totalSpendCents } : c))
      );
      if (selectedDossier?.profile.id === updated.id) {
        setSelectedDossier((prev) =>
          prev
            ? {
                ...prev,
                profile: {
                  ...prev.profile,
                  ...updated,
                },
              }
            : null
        );
      }
      setPolicyReason('');
      onNotify(`Customer ${updated.email} status changed to ${status.toUpperCase()}.`);
      onOverviewChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to update customer account status');
    }
  };

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <Users className="text-fuchsia-500" size={22} />
            Customer Directory &amp; 360° Intelligence ({customers.length})
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Inspect full customer profiles, current orders, live &amp; abandoned carts, buy history, and targeted promotions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') loadCustomers();
            }}
            placeholder="Name, email, phone..."
            aria-label="Search customers"
            className="rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          />
          <select
            aria-label="Filter customer status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="mevo-button rounded-xl px-3 py-2 text-xs font-semibold outline-none"
          >
            <option value="ALL">All Accounts</option>
            <option value="active">Active</option>
            <option value="restricted">Restricted Checkout</option>
            <option value="blocked">Blocked</option>
          </select>
          <button
            type="button"
            onClick={loadCustomers}
            className="mevo-button rounded-xl px-3 py-2 text-xs font-bold"
          >
            Filter
          </button>
        </div>
      </div>

      {(error || dossierError) && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error || dossierError}
        </div>
      )}

      <div className="mevo-panel rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <label className="text-xs font-semibold" htmlFor="cust-policy-reason">
          Optional Policy Reason (for Restrict / Block):
        </label>
        <input
          id="cust-policy-reason"
          value={policyReason}
          onChange={(e) => setPolicyReason(e.target.value)}
          placeholder="e.g. Manual KYC verification requested before high-value dispatch"
          className="flex-1 min-w-[220px] rounded-xl border px-3 py-1.5 text-xs outline-none"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
        />
      </div>

      <div className="mevo-panel rounded-2xl p-4 overflow-x-auto">
        {loading ? (
          <div className="py-8 text-center text-xs mevo-muted">Loading customer accounts...</div>
        ) : customers.length === 0 ? (
          <div className="py-8 text-center text-xs mevo-muted">No matching customers found.</div>
        ) : (
          <table className="w-full text-xs text-left min-w-[720px]">
            <thead>
              <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                <th className="py-2.5 pr-2">Customer</th>
                <th className="py-2.5 pr-2">Orders / Spend</th>
                <th className="py-2.5 pr-2">Auth / Verified</th>
                <th className="py-2.5 pr-2">Status</th>
                <th className="py-2.5">360° Dossier &amp; Governance</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className="mevo-row">
                  <td className="py-3 pr-2">
                    <div className="font-bold">{c.name}</div>
                    <div className="text-[11px] mevo-muted">{c.email} · {c.phone}</div>
                    {c.restrictionReason && (
                      <div className="text-[10px] text-amber-400 mt-0.5">{c.restrictionReason}</div>
                    )}
                  </td>
                  <td className="py-3 pr-2">
                    <b>{formatAdminZAR(c.totalSpendCents || 0)}</b>
                    <div className="text-[11px] mevo-muted">{c.orderCount || 0} order(s)</div>
                  </td>
                  <td className="py-3 pr-2">
                    <span className="uppercase font-semibold">{c.authProvider || 'local'}</span>
                    <div className="text-[10px] mevo-muted">
                      {c.emailVerified !== false ? 'Verified' : 'Pending OTP'}
                    </div>
                  </td>
                  <td className="py-3 pr-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                        c.status === 'active'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : c.status === 'restricted'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenDossier(c.id)}
                        aria-label={`Inspect 360 dossier for ${c.name}`}
                        className="rounded-lg px-2.5 py-1 text-[11px] font-bold bg-violet-600/20 text-violet-300 border border-violet-500/40 inline-flex items-center gap-1 hover:bg-violet-600/30 transition"
                      >
                        <Eye size={12} />
                        360° Dossier
                      </button>
                      {c.status !== 'active' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(c, 'active')}
                          className="rounded-lg px-2.5 py-1 text-[11px] font-bold bg-emerald-600/20 text-emerald-400 border border-emerald-500/30"
                        >
                          Activate
                        </button>
                      )}
                      {c.status !== 'restricted' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(c, 'restricted')}
                          className="rounded-lg px-2.5 py-1 text-[11px] font-bold bg-amber-600/20 text-amber-400 border border-amber-500/30"
                        >
                          Restrict
                        </button>
                      )}
                      {c.status !== 'blocked' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(c, 'blocked')}
                          className="rounded-lg px-2.5 py-1 text-[11px] font-bold bg-rose-600/20 text-rose-400 border border-rose-500/30"
                        >
                          Block
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Customer 360 Intelligence Dossier Modal */}
      {(selectedDossier || dossierLoading) && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Customer 360 Intelligence Dossier"
          onClick={() => {
            if (!dossierLoading) setSelectedDossier(null);
          }}
        >
          <div
            className="mevo-panel w-full max-w-5xl max-h-[92vh] rounded-2xl border overflow-hidden flex flex-col shadow-2xl"
            style={{ borderColor: 'var(--line)' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div
              className="px-4 sm:px-6 py-4 border-b flex items-start justify-between gap-3"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              {dossierLoading || !selectedDossier ? (
                <div className="text-sm font-bold flex-1 min-w-0">Loading complete 360° customer intelligence...</div>
              ) : (
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black">{selectedDossier.profile.name}</h3>
                    <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase bg-violet-500/15 text-violet-400 border border-violet-500/30">
                      {selectedDossier.behaviorProfile.personaLabel}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        selectedDossier.profile.status === 'active'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : selectedDossier.profile.status === 'restricted'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {selectedDossier.profile.status}
                    </span>
                  </div>
                  <p className="text-[11px] mevo-muted mt-0.5">
                    {selectedDossier.profile.email} · {selectedDossier.profile.phone} · Member since{' '}
                    {new Date(selectedDossier.profile.createdAt).toLocaleDateString('en-ZA')}
                  </p>
                </div>
              )}

              <button
                type="button"
                aria-label="Close customer dossier"
                onClick={() => setSelectedDossier(null)}
                className="mevo-button rounded-xl p-2 text-xs font-bold shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {selectedDossier && !dossierLoading && (
              <>
                {/* Navigation Tabs */}
                <div
                  className="px-4 sm:px-6 py-2.5 border-b flex flex-wrap gap-2"
                  style={{ borderColor: 'var(--line)' }}
                >
                  {[
                    { id: 'overview', label: 'Profile & Signals' },
                    {
                      id: 'orders',
                      label: `Orders (${selectedDossier.currentOrders.length} active / ${selectedDossier.buyHistory.length} history)`,
                    },
                    {
                      id: 'carts',
                      label: `Carts (${selectedDossier.carts.activeCarts.length} live / ${selectedDossier.carts.abandonedCarts.length} abandoned)`,
                    },
                    { id: 'tendencies', label: 'Tendencies & Targeted Ads' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDossierTab(tab.id as any)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        dossierTab === tab.id
                          ? 'bg-gradient-to-r from-violet-700 to-blue-600 text-white'
                          : 'mevo-button'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Dossier Content Body */}
                <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
                  {dossierTab === 'overview' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <div className="text-[11px] mevo-muted font-semibold">Verified Lifetime Spend</div>
                          <div className="text-lg font-black mt-1 text-emerald-400">
                            {formatAdminZAR(selectedDossier.behaviorProfile.totalLifetimeSpendCents)}
                          </div>
                        </div>
                        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <div className="text-[11px] mevo-muted font-semibold">Live Active Cart Value</div>
                          <div className="text-lg font-black mt-1 text-sky-400">
                            {formatAdminZAR(selectedDossier.behaviorProfile.activeCartValueCents)}
                          </div>
                        </div>
                        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <div className="text-[11px] mevo-muted font-semibold">Abandoned Cart Pipeline</div>
                          <div className="text-lg font-black mt-1 text-amber-400">
                            {formatAdminZAR(selectedDossier.behaviorProfile.abandonedCartValueCents)}
                          </div>
                        </div>
                        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <div className="text-[11px] mevo-muted font-semibold">Spend Tier &amp; Risk</div>
                          <div className="text-sm font-black mt-1 uppercase">
                            {selectedDossier.behaviorProfile.spendTier} · Risk: {selectedDossier.behaviorProfile.abandonmentRisk}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="rounded-xl border p-4 space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                            <Users size={14} className="text-violet-400" />
                            Customer Profile &amp; Delivery Details
                          </h4>
                          <div className="text-xs space-y-1">
                            <div><b>Customer ID:</b> {selectedDossier.profile.id}</div>
                            <div><b>Auth Provider:</b> {(selectedDossier.profile.authProvider || 'local').toUpperCase()}</div>
                            <div><b>Email Verified:</b> {selectedDossier.profile.emailVerified !== false ? 'Yes' : 'Pending'}</div>
                            <div>
                              <b>Last Login:</b>{' '}
                              {selectedDossier.profile.lastLoginAt
                                ? new Date(selectedDossier.profile.lastLoginAt).toLocaleString('en-ZA')
                                : 'No recorded login'}
                            </div>
                            {selectedDossier.profile.defaultAddress ? (
                              <div className="pt-1 border-t mt-2" style={{ borderColor: 'var(--line)' }}>
                                <div className="font-bold text-[11px] mevo-muted uppercase">Default Delivery Address</div>
                                <div>
                                  {selectedDossier.profile.defaultAddress.streetAddress},{' '}
                                  {selectedDossier.profile.defaultAddress.suburb},{' '}
                                  {selectedDossier.profile.defaultAddress.city},{' '}
                                  {selectedDossier.profile.defaultAddress.province}{' '}
                                  {selectedDossier.profile.defaultAddress.postalCode}
                                </div>
                              </div>
                            ) : (
                              <div className="mevo-muted">No default shipping address saved yet.</div>
                            )}
                          </div>
                        </div>

                        <div className="rounded-xl border p-4 space-y-2.5" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                            <Heart size={14} className="text-rose-400" />
                            Saved Favourites ({selectedDossier.favouriteProducts.length}) &amp; Price Alerts ({selectedDossier.priceAlerts.length})
                          </h4>
                          {selectedDossier.favouriteProducts.length === 0 ? (
                            <div className="text-xs mevo-muted">No wishlist items saved.</div>
                          ) : (
                            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                              {selectedDossier.favouriteProducts.map((fp) => (
                                <div key={fp.id} className="flex items-center justify-between text-xs border-b pb-1" style={{ borderColor: 'var(--line)' }}>
                                  <span className="font-semibold truncate pr-2">{fp.name}</span>
                                  <span className="font-bold shrink-0">{formatAdminZAR(fp.promotionalPriceCents || fp.priceCents)}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {selectedDossier.priceAlerts.length > 0 && (
                            <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--line)' }}>
                              <div className="text-[11px] font-bold flex items-center gap-1 text-amber-400">
                                <Bell size={12} /> Active Price Drop Alerts
                              </div>
                              {selectedDossier.priceAlerts.map((pa) => (
                                <div key={pa.id} className="text-[11px] flex justify-between">
                                  <span className="truncate pr-2">{pa.productName}</span>
                                  <span className="font-bold shrink-0">Target {formatAdminZAR(pa.targetPriceCents)} ({pa.status})</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {selectedDossier.supportTickets.length > 0 && (
                        <div className="rounded-xl border p-4 space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                            <Headphones size={14} className="text-sky-400" />
                            Support Tickets ({selectedDossier.supportTickets.length})
                          </h4>
                          <div className="space-y-1.5">
                            {selectedDossier.supportTickets.map((t) => (
                              <div key={t.id} className="flex flex-wrap items-center justify-between text-xs gap-2 border-b pb-1.5" style={{ borderColor: 'var(--line)' }}>
                                <div>
                                  <b>{t.reference}</b> — {t.subject}
                                </div>
                                <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase bg-violet-500/20 text-violet-300">
                                  {t.status.replace('_', ' ')}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {dossierTab === 'orders' && (
                    <div className="space-y-5">
                      <div className="space-y-2.5">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                          <Package size={15} className="text-sky-400" />
                          Current / Active Orders ({selectedDossier.currentOrders.length})
                        </h4>
                        {selectedDossier.currentOrders.length === 0 ? (
                          <div className="rounded-xl border p-4 text-xs mevo-muted" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                            No active/in-flight orders right now.
                          </div>
                        ) : (
                          selectedDossier.currentOrders.map((ord) => (
                            <div key={ord.id} className="rounded-xl border p-4 space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <span className="font-black text-sm">{ord.reference}</span>
                                  <span className="text-[11px] mevo-muted ml-2">
                                    {new Date(ord.createdAt).toLocaleString('en-ZA')} · {ord.paymentMethod.toUpperCase()}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase bg-sky-500/20 text-sky-300">
                                    {ord.status.replace(/_/g, ' ')}
                                  </span>
                                  <span className="font-black text-sm text-emerald-400">{formatAdminZAR(ord.totalCents)}</span>
                                </div>
                              </div>
                              {ord.trackingNumber && (
                                <div className="text-[11px] mevo-muted">
                                  Courier: <b>{ord.courierName}</b> · Tracking: <b>{ord.trackingNumber}</b>
                                </div>
                              )}
                              <div className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--line)' }}>
                                {ord.items.map((it, idx) => (
                                  <div key={`${it.sku}-${idx}`} className="flex justify-between text-xs">
                                    <span>
                                      {it.quantity}× {it.name} <span className="mevo-muted">({it.sku})</span>
                                    </span>
                                    <b>{formatAdminZAR(it.totalCents)}</b>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="space-y-2.5">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                          <History size={15} className="text-emerald-400" />
                          Complete Buy History ({selectedDossier.buyHistory.length})
                        </h4>
                        {selectedDossier.buyHistory.length === 0 ? (
                          <div className="rounded-xl border p-4 text-xs mevo-muted" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                            No completed historical orders yet.
                          </div>
                        ) : (
                          selectedDossier.buyHistory.map((ord) => (
                            <div key={ord.id} className="rounded-xl border p-4 space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <span className="font-black text-sm">{ord.reference}</span>
                                  <span className="text-[11px] mevo-muted ml-2">
                                    {new Date(ord.createdAt).toLocaleDateString('en-ZA')}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-400">
                                    {ord.status.replace(/_/g, ' ')}
                                  </span>
                                  <span className="font-black text-sm">{formatAdminZAR(ord.totalCents)}</span>
                                </div>
                              </div>
                              <div className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--line)' }}>
                                {ord.items.map((it, idx) => (
                                  <div key={`${it.sku}-${idx}`} className="flex justify-between text-xs">
                                    <span>
                                      {it.quantity}× {it.name} <span className="mevo-muted">({it.sku})</span>
                                    </span>
                                    <b>{formatAdminZAR(it.totalCents)}</b>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      {selectedDossier.purchasedItemsSummary.length > 0 && (
                        <div className="rounded-xl border p-4 space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <h4 className="text-xs font-extrabold uppercase tracking-wider">Itemized Purchased SKU History</h4>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left">
                              <thead>
                                <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                                  <th className="py-1.5 pr-2">SKU</th>
                                  <th className="py-1.5 pr-2">Product</th>
                                  <th className="py-1.5 pr-2">Category</th>
                                  <th className="py-1.5 pr-2">Units</th>
                                  <th className="py-1.5">Total Spend</th>
                                </tr>
                              </thead>
                              <tbody>
                                {selectedDossier.purchasedItemsSummary.map((row) => (
                                  <tr key={row.sku} className="mevo-row">
                                    <td className="py-1.5 pr-2 font-mono">{row.sku}</td>
                                    <td className="py-1.5 pr-2 font-semibold">{row.name}</td>
                                    <td className="py-1.5 pr-2 mevo-muted">{row.category}</td>
                                    <td className="py-1.5 pr-2 font-bold">{row.unitsPurchased}</td>
                                    <td className="py-1.5 font-bold">{formatAdminZAR(row.totalSpentCents)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {dossierTab === 'carts' && (
                    <div className="space-y-4">
                      {[
                        {
                          title: 'Live Active Carts',
                          carts: selectedDossier.carts.activeCarts,
                          badgeClass: 'bg-sky-500/20 text-sky-300',
                          emptyMsg: 'No active checkout basket open at this moment.',
                        },
                        {
                          title: 'Abandoned Carts',
                          carts: selectedDossier.carts.abandonedCarts,
                          badgeClass: 'bg-amber-500/20 text-amber-300',
                          emptyMsg: 'No abandoned carts for this customer.',
                        },
                        {
                          title: 'Recovered Carts',
                          carts: selectedDossier.carts.recoveredCarts,
                          badgeClass: 'bg-emerald-500/20 text-emerald-300',
                          emptyMsg: 'No previously recovered carts.',
                        },
                      ].map((group) => (
                        <div key={group.title} className="space-y-2">
                          <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                            <ShoppingCart size={14} className="text-violet-400" />
                            {group.title} ({group.carts.length})
                          </h4>
                          {group.carts.length === 0 ? (
                            <div className="rounded-xl border p-3.5 text-xs mevo-muted" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                              {group.emptyMsg}
                            </div>
                          ) : (
                            group.carts.map((cart) => (
                              <div key={cart.id} className="rounded-xl border p-4 space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="text-xs">
                                    <b>{cart.id}</b> · Session <span className="font-mono text-[11px]">{cart.sessionId}</span>
                                    {cart.recoveryIncentiveCode && (
                                      <span className="ml-2 text-violet-300 font-bold">
                                        Incentive: {cart.recoveryIncentiveCode}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${group.badgeClass}`}>
                                      {cart.status}
                                    </span>
                                    <span className="font-black text-sm">{formatAdminZAR(cart.estimatedTotalCents)}</span>
                                  </div>
                                </div>
                                <div className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--line)' }}>
                                  {cart.items.map((item, i) => (
                                    <div key={`${item.sku}-${i}`} className="flex justify-between text-xs">
                                      <span>
                                        {item.quantity}× {item.name} ({item.sku})
                                      </span>
                                      <b>{formatAdminZAR(item.lineTotalCents)}</b>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {dossierTab === 'tendencies' && (
                    <div className="space-y-5">
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                        <div className="lg:col-span-7 rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                              <Activity size={14} className="text-fuchsia-400" />
                              Shopping Tendencies &amp; Category Affinity
                            </h4>
                            <span className="text-[11px] font-bold text-violet-300">
                              Coupon Sensitivity: {selectedDossier.behaviorProfile.couponSensitivity.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-xs mevo-muted">{selectedDossier.behaviorProfile.personaSummary}</p>

                          <div className="space-y-2">
                            {selectedDossier.behaviorProfile.topCategories.length === 0 ? (
                              <div className="text-xs mevo-muted">No category affinity signals recorded yet.</div>
                            ) : (
                              selectedDossier.behaviorProfile.topCategories.map((cat) => {
                                const maxScore = Math.max(1, selectedDossier.behaviorProfile.topCategories[0]?.score || 1);
                                const pct = Math.min(100, Math.round((cat.score / maxScore) * 100));
                                return (
                                  <div key={cat.category} className="space-y-1">
                                    <div className="flex justify-between text-xs">
                                      <span className="font-bold">{cat.category}</span>
                                      <span className="mevo-muted text-[11px]">
                                        Score {cat.score} ({cat.signals.slice(0, 3).join(', ')})
                                      </span>
                                    </div>
                                    <div
                                      className="h-2 rounded-full overflow-hidden"
                                      style={{ background: 'var(--line)' }}
                                    >
                                      <div
                                        className="h-full rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-500"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t text-[11px]" style={{ borderColor: 'var(--line)' }}>
                            <div>
                              <span className="mevo-muted block">Preferred Brands</span>
                              <b>{selectedDossier.behaviorProfile.preferredBrands.join(', ') || 'None yet'}</b>
                            </div>
                            <div>
                              <span className="mevo-muted block">Product Views</span>
                              <b>{selectedDossier.behaviorProfile.engagementCounts.productViews}</b>
                            </div>
                            <div>
                              <span className="mevo-muted block">Cart Adds</span>
                              <b>{selectedDossier.behaviorProfile.engagementCounts.cartAdds}</b>
                            </div>
                            <div>
                              <span className="mevo-muted block">Recent Searches</span>
                              <b>{selectedDossier.behaviorProfile.recentSearches.join(', ') || 'None'}</b>
                            </div>
                          </div>
                        </div>

                        <div className="lg:col-span-5 rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                            <Sparkles size={14} className="text-emerald-400" />
                            Live Tailored Promo &amp; Software/Support Ad Preview
                          </h4>
                          <div className="rounded-xl p-3 bg-violet-600/15 border border-violet-500/30 space-y-1 text-xs">
                            <div className="text-[10px] font-bold uppercase text-violet-300">
                              {selectedDossier.targetedExperience.tailoredBanner.kicker}
                            </div>
                            <div className="font-extrabold">
                              {selectedDossier.targetedExperience.tailoredBanner.title}
                            </div>
                            <div className="text-[11px] mevo-muted">
                              {selectedDossier.targetedExperience.tailoredBanner.subtitle}
                            </div>
                            {selectedDossier.targetedExperience.tailoredVoucher && (
                              <div className="pt-1 font-bold text-emerald-400">
                                Tailored Voucher: {selectedDossier.targetedExperience.tailoredVoucher.code} (
                                {selectedDossier.targetedExperience.tailoredVoucher.description})
                              </div>
                            )}
                          </div>

                          <SponsoredAdCard
                            placement="admin_dossier_preview"
                            overrideAds={selectedDossier.targetedExperience.targetedThirdPartyAds}
                            hideConfigTrigger={true}
                          />
                        </div>
                      </div>

                      {selectedDossier.recentEvents.length > 0 && (
                        <div className="rounded-xl border p-4 space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                          <h4 className="text-xs font-extrabold uppercase tracking-wider">
                            Recent Behavioral Telemetry ({selectedDossier.recentEvents.length})
                          </h4>
                          <div className="space-y-1 max-h-40 overflow-y-auto text-xs">
                            {selectedDossier.recentEvents.slice(0, 15).map((ev) => (
                              <div key={ev.id} className="flex flex-wrap justify-between gap-2 border-b pb-1" style={{ borderColor: 'var(--line)' }}>
                                <span>
                                  <b className="uppercase text-violet-300">{ev.type.replace('_', ' ')}</b>{' '}
                                  {ev.productName || ev.searchQuery || ev.category || ev.couponCode || ev.adOfferId || ''}
                                </span>
                                <span className="mevo-muted text-[11px]">
                                  {new Date(ev.timestamp).toLocaleString('en-ZA')}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function PaymentsPanel({
  onNotify,
  onOverviewChanged,
}: {
  onNotify: (msg: string) => void;
  onOverviewChanged: () => void;
}) {
  const [data, setData] = useState<{
    attempts: Array<PaymentAttempt & { customerName: string; customerEmail: string; orderStatus: OrderStatus }>;
    totalSettledCents: number;
    failedCount: number;
    pendingCount: number;
    gateways: StoreSettings;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyRef, setBusyRef] = useState<string | null>(null);

  const loadPayments = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getAdminPayments();
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load payment ledger');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPayments();
  }, []);

  const handleAction = async (reference: string, action: 'reconcile_paid' | 'refund') => {
    setBusyRef(reference);
    setError('');
    try {
      const updated = await api.reconcileAdminPayment(reference, { action });
      onNotify(`Order ${updated.reference} payment state updated to ${updated.status}.`);
      await loadPayments();
      onOverviewChanged();
    } catch (err: any) {
      setError(err?.message || 'Payment reconciliation failed');
    } finally {
      setBusyRef(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <CreditCard className="text-fuchsia-500" size={22} />
            South African Payment Gateways & Ledger
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Reconcile pending/EFT payments, monitor PayFast / Ozow / Payflex / Paystack / Crypto settlements, and issue refunds.
          </p>
        </div>
        <button
          type="button"
          onClick={loadPayments}
          className="mevo-button rounded-xl px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5"
        >
          <RefreshCw size={13} />
          Refresh Ledger
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="mevo-panel rounded-2xl p-4">
            <div className="text-xs mevo-muted font-semibold">Settled Revenue (ZAR)</div>
            <div className="text-2xl font-black mt-1 text-emerald-400">
              {formatAdminZAR(data.totalSettledCents)}
            </div>
          </div>
          <div className="mevo-panel rounded-2xl p-4">
            <div className="text-xs mevo-muted font-semibold">Pending EFT / Checkout</div>
            <div className="text-2xl font-black mt-1 text-amber-400">{data.pendingCount}</div>
          </div>
          <div className="mevo-panel rounded-2xl p-4">
            <div className="text-xs mevo-muted font-semibold">Failed / On-Hold Attention</div>
            <div className="text-2xl font-black mt-1 text-rose-400">{data.failedCount}</div>
          </div>
        </div>
      )}

      <div className="mevo-panel rounded-2xl p-4 overflow-x-auto">
        {loading ? (
          <div className="py-8 text-center text-xs mevo-muted">Loading payment ledger...</div>
        ) : (
          <table className="w-full text-xs text-left min-w-[680px]">
            <thead>
              <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                <th className="py-2.5 pr-2">Order Ref</th>
                <th className="py-2.5 pr-2">Customer</th>
                <th className="py-2.5 pr-2">Gateway</th>
                <th className="py-2.5 pr-2">Amount</th>
                <th className="py-2.5 pr-2">Order Status</th>
                <th className="py-2.5">Reconciliation</th>
              </tr>
            </thead>
            <tbody>
              {data?.attempts.map((att) => {
                const canMarkPaid =
                  att.orderStatus === 'PENDING_PAYMENT' ||
                  att.orderStatus === 'PAYMENT_FAILED' ||
                  att.orderStatus === 'FULFILMENT_ON_HOLD';
                const canRefund =
                  att.orderStatus === 'PAID' ||
                  att.orderStatus === 'PROCESSING' ||
                  att.orderStatus === 'SHIPPED' ||
                  att.orderStatus === 'DELIVERED';
                return (
                  <tr key={att.id} className="mevo-row">
                    <td className="py-3 pr-2 font-bold">{att.orderReference}</td>
                    <td className="py-3 pr-2">
                      <div className="font-semibold">{att.customerName}</div>
                      <div className="text-[11px] mevo-muted">{att.customerEmail}</div>
                    </td>
                    <td className="py-3 pr-2 uppercase font-bold">{att.provider}</td>
                    <td className="py-3 pr-2 font-bold">{formatAdminZAR(att.amountCents)}</td>
                    <td className="py-3 pr-2">
                      <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-violet-500/15 text-violet-400">
                        {att.orderStatus.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {canMarkPaid && (
                          <button
                            type="button"
                            disabled={busyRef === att.orderReference}
                            onClick={() => handleAction(att.orderReference, 'reconcile_paid')}
                            className="rounded-lg px-2.5 py-1 text-[11px] font-bold bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 disabled:opacity-50"
                          >
                            Confirm Paid
                          </button>
                        )}
                        {canRefund && (
                          <button
                            type="button"
                            disabled={busyRef === att.orderReference}
                            onClick={() => handleAction(att.orderReference, 'refund')}
                            className="rounded-lg px-2.5 py-1 text-[11px] font-bold bg-rose-600/20 text-rose-400 border border-rose-500/30 disabled:opacity-50"
                          >
                            Refund Order
                          </button>
                        )}
                        {!canMarkPaid && !canRefund && (
                          <span className="mevo-muted text-[11px]">Settled</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function SupportTicketsPanel({
  onNotify,
  onOverviewChanged,
}: {
  onNotify: (msg: string) => void;
  onOverviewChanged: () => void;
}) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [selected, setSelected] = useState<SupportTicket | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [replyMessage, setReplyMessage] = useState('');
  const [nextStatus, setNextStatus] = useState<SupportTicketStatus>('in_progress');
  const [nextPriority, setNextPriority] = useState<SupportTicketPriority>('medium');
  const [assignedToId, setAssignedToId] = useState('');
  const [showNew, setShowNew] = useState(false);

  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerEmail, setNewCustomerEmail] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newMessage, setNewMessage] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [tktList, stList] = await Promise.all([
        api.getAdminSupportTickets({ status: statusFilter }),
        api.getAdminStaff().catch(() => [] as StaffMember[]),
      ]);
      setTickets(tktList);
      setStaffList(stList);
      if (selected) {
        const refreshed = tktList.find((t) => t.id === selected.id);
        if (refreshed) selectTicket(refreshed);
      } else if (tktList.length > 0) {
        selectTicket(tktList[0]);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load support desk tickets');
    } finally {
      setLoading(false);
    }
  };

  const selectTicket = (t: SupportTicket) => {
    setSelected(t);
    setNextStatus(t.status);
    setNextPriority(t.priority);
    setAssignedToId(t.assignedToId || '');
  };

  useEffect(() => {
    loadData();
  }, [statusFilter]);

  const handleReplyAndUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setError('');
    try {
      const updated = await api.updateAdminSupportTicket(selected.id, {
        status: nextStatus,
        priority: nextPriority,
        assignedToId: assignedToId || undefined,
        replyMessage: replyMessage.trim() || undefined,
      });
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      selectTicket(updated);
      setReplyMessage('');
      onNotify(`Ticket ${updated.reference} updated.`);
      onOverviewChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to update ticket');
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const created = await api.createAdminSupportTicket({
        customerName: newCustomerName,
        customerEmail: newCustomerEmail,
        subject: newSubject,
        message: newMessage,
      });
      setTickets((prev) => [created, ...prev]);
      selectTicket(created);
      setNewCustomerName('');
      setNewCustomerEmail('');
      setNewSubject('');
      setNewMessage('');
      setShowNew(false);
      onNotify(`Created support ticket ${created.reference}.`);
      onOverviewChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to log ticket');
    }
  };

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <Headphones className="text-fuchsia-500" size={22} />
            Customer Support Desk ({tickets.length})
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Storefront contact submissions appear here live. Assign leads, respond, and resolve tickets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter ticket status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="mevo-button rounded-xl px-3 py-2 text-xs font-semibold outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </select>
          <button
            type="button"
            onClick={() => setShowNew((v) => !v)}
            className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 inline-flex items-center gap-1.5"
          >
            <Plus size={14} />
            New Ticket
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {showNew && (
        <form onSubmit={handleCreateTicket} className="mevo-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            required
            placeholder="Customer Name"
            value={newCustomerName}
            onChange={(e) => setNewCustomerName(e.target.value)}
            className="rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          />
          <input
            required
            type="email"
            placeholder="Customer Email"
            value={newCustomerEmail}
            onChange={(e) => setNewCustomerEmail(e.target.value)}
            className="rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          />
          <input
            required
            placeholder="Subject"
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value)}
            className="rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          />
          <textarea
            required
            rows={2}
            placeholder="Describe customer request..."
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            className="sm:col-span-3 rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          />
          <div className="sm:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowNew(false)} className="mevo-button rounded-xl px-4 py-2 text-xs font-bold">
              Cancel
            </button>
            <button type="submit" className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-violet-600">
              Create Ticket
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="mevo-panel rounded-2xl p-4 xl:col-span-5 space-y-2 max-h-[540px] overflow-y-auto">
          {loading ? (
            <div className="py-8 text-center text-xs mevo-muted">Loading tickets...</div>
          ) : (
            tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => selectTicket(t)}
                className={`w-full text-left rounded-xl p-3 border transition ${
                  selected?.id === t.id ? 'border-violet-500 bg-violet-500/10' : ''
                }`}
                style={{ borderColor: selected?.id === t.id ? undefined : 'var(--line)' }}
              >
                <div className="flex justify-between items-center text-[11px]">
                  <b>{t.reference}</b>
                  <span className="rounded-full px-2 py-0.5 bg-violet-500/15 text-violet-400 font-bold uppercase">
                    {t.status.replace('_', ' ')}
                  </span>
                </div>
                <div className="text-xs font-bold mt-1">{t.subject}</div>
                <div className="text-[11px] mevo-muted mt-0.5">
                  {t.customerName} · Priority: {t.priority.toUpperCase()}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="mevo-panel rounded-2xl p-4 sm:p-5 xl:col-span-7">
          {!selected ? (
            <div className="py-10 text-center text-xs mevo-muted">Select a ticket to inspect conversation thread.</div>
          ) : (
            <form onSubmit={handleReplyAndUpdate} className="space-y-4">
              <div className="border-b pb-3" style={{ borderColor: 'var(--line)' }}>
                <div className="flex justify-between gap-2">
                  <h3 className="font-extrabold text-base">{selected.subject}</h3>
                  <span className="text-xs font-bold text-violet-400">{selected.reference}</span>
                </div>
                <p className="text-xs mevo-muted mt-0.5">
                  {selected.customerName} ({selected.customerEmail})
                  {selected.orderReference ? ` · Order ${selected.orderReference}` : ''}
                </p>
              </div>

              <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
                {selected.replies.map((rep) => (
                  <div
                    key={rep.id}
                    className={`rounded-xl p-3 text-xs ${
                      rep.authorRole === 'customer'
                        ? 'border'
                        : 'bg-violet-500/10 border border-violet-500/30'
                    }`}
                    style={rep.authorRole === 'customer' ? { borderColor: 'var(--line)', background: 'var(--soft)' } : undefined}
                  >
                    <div className="flex justify-between text-[11px] font-bold mb-1">
                      <span>{rep.authorName} ({rep.authorRole})</span>
                      <span className="mevo-muted">{new Date(rep.createdAt).toLocaleString('en-ZA')}</span>
                    </div>
                    <p className="leading-relaxed">{rep.message}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold mb-1" htmlFor="tkt-status">Status</label>
                  <select
                    id="tkt-status"
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value as SupportTicketStatus)}
                    className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1" htmlFor="tkt-priority">Priority</label>
                  <select
                    id="tkt-priority"
                    value={nextPriority}
                    onChange={(e) => setNextPriority(e.target.value as SupportTicketPriority)}
                    className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1" htmlFor="tkt-assign">Assignee</label>
                  <select
                    id="tkt-assign"
                    value={assignedToId}
                    onChange={(e) => setAssignedToId(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <option value="">Unassigned</option>
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="tkt-reply">
                  Reply / Internal Resolution Note
                </label>
                <textarea
                  id="tkt-reply"
                  rows={2}
                  value={replyMessage}
                  onChange={(e) => setReplyMessage(e.target.value)}
                  placeholder="Write response to customer..."
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                />
              </div>

              <button
                type="submit"
                className="rounded-xl px-5 py-2.5 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600"
              >
                Post Reply & Update Ticket
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function PromotionsPanel({
  initialCreateOpen,
  onNotify,
}: {
  initialCreateOpen?: boolean;
  onNotify: (msg: string) => void;
}) {
  const [coupons, setCoupons] = useState<CouponDiscount[]>([]);
  const [banners, setBanners] = useState<PromotionalBanner[]>([]);
  const [adOffers, setAdOffers] = useState<ThirdPartyAdOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adError, setAdError] = useState('');
  const [showCreate, setShowCreate] = useState(Boolean(initialCreateOpen));
  const [showCreateAd, setShowCreateAd] = useState(false);

  const [code, setCode] = useState('');
  const [type, setType] = useState<'PERCENTAGE' | 'FIXED_CENTS'>('PERCENTAGE');
  const [valueInput, setValueInput] = useState('10');
  const [minOrderRands, setMinOrderRands] = useState('500');
  const [description, setDescription] = useState('');

  // Third-Party Software & Support Ad Offer Form State
  const [adOfferType, setAdOfferType] = useState<ThirdPartyAdOfferType>('software');
  const [adBrandName, setAdBrandName] = useState('');
  const [adNetwork, setAdNetwork] = useState('Verified SaaS Partner');
  const [adCategoryTag, setAdCategoryTag] = useState('Cloud & Utility Software');
  const [adHeadline, setAdHeadline] = useState('');
  const [adDescription, setAdDescription] = useState('');
  const [adCtaText, setAdCtaText] = useState('Start Software Trial');
  const [adTargetUrl, setAdTargetUrl] = useState('https://example.com/partner-software');
  const [adPriority, setAdPriority] = useState('8');
  const [adTargetCategories, setAdTargetCategories] = useState<string[]>(['Laptops & Notebooks', 'Desktops & Workstations']);

  const loadPromos = async () => {
    setLoading(true);
    setError('');
    try {
      const [res, offers] = await Promise.all([
        api.getAdminPromotions(),
        api.getAdminAdOffers().catch(() => [] as ThirdPartyAdOffer[]),
      ]);
      setCoupons(res.coupons);
      setBanners(res.banners);
      setAdOffers(offers);
    } catch (err: any) {
      setError(err?.message || 'Failed to load promotions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPromos();
  }, []);

  useEffect(() => {
    if (initialCreateOpen) setShowCreate(true);
  }, [initialCreateOpen]);

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const numericVal = type === 'FIXED_CENTS' ? Math.round(Number(valueInput) * 100) : Math.round(Number(valueInput));
    try {
      const saved = await api.saveAdminCoupon({
        code,
        type,
        value: numericVal,
        minOrderCents: Math.round(Number(minOrderRands || 0) * 100),
        description,
        isActive: true,
      });
      setCoupons((prev) => {
        const exists = prev.some((c) => c.code === saved.code);
        return exists ? prev.map((c) => (c.code === saved.code ? saved : c)) : [saved, ...prev];
      });
      setCode('');
      setDescription('');
      setShowCreate(false);
      onNotify(`Saved promotional voucher ${saved.code}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to save coupon');
    }
  };

  const handleToggleCoupon = async (c: CouponDiscount) => {
    try {
      const saved = await api.saveAdminCoupon({
        code: c.code,
        type: c.type,
        value: c.value,
        minOrderCents: c.minOrderCents,
        description: c.description,
        isActive: !c.isActive,
      });
      setCoupons((prev) => prev.map((item) => (item.code === saved.code ? saved : item)));
      onNotify(`Coupon ${saved.code} ${saved.isActive ? 'activated' : 'paused'}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to update coupon');
    }
  };

  const handleDeleteCoupon = async (couponCode: string) => {
    try {
      await api.deleteAdminCoupon(couponCode);
      setCoupons((prev) => prev.filter((c) => c.code !== couponCode));
      onNotify(`Deleted coupon ${couponCode}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete coupon');
    }
  };

  const handleToggleBanner = async (b: PromotionalBanner) => {
    try {
      const updated = await api.updateAdminBanner(b.id, { isActive: !b.isActive });
      setBanners((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      onNotify(`Banner "${updated.title}" ${updated.isActive ? 'activated' : 'disabled'}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to toggle banner');
    }
  };

  const toggleTargetCategory = (cat: string) => {
    setAdTargetCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleCreateAdOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdError('');
    try {
      const saved = await api.saveAdminAdOffer({
        offerType: adOfferType,
        brandName: adBrandName.trim(),
        network: adNetwork.trim() || 'Partner Network',
        categoryTag: adCategoryTag.trim() || (adOfferType === 'support' ? 'IT Support Plan' : 'SaaS Software'),
        tagline: adHeadline.trim().slice(0, 60),
        headline: adHeadline.trim(),
        description: adDescription.trim(),
        ctaText: adCtaText.trim() || 'Explore Partner Offer',
        targetUrl: adTargetUrl.trim(),
        badgeText: adOfferType === 'support' ? 'Technical Support' : 'Software Utility',
        targetCategories: adTargetCategories,
        priority: Math.max(1, Math.min(20, Number(adPriority) || 8)),
        isActive: true,
      });
      setAdOffers((prev) => [saved, ...prev.filter((o) => o.id !== saved.id)]);
      setAdBrandName('');
      setAdHeadline('');
      setAdDescription('');
      setShowCreateAd(false);
      onNotify(`Saved ${saved.offerType.toUpperCase()} partner ad "${saved.brandName}".`);
    } catch (err: any) {
      setAdError(err?.message || 'Failed to save partner ad offer');
    }
  };

  const handleToggleAdOffer = async (offer: ThirdPartyAdOffer) => {
    setAdError('');
    try {
      const saved = await api.saveAdminAdOffer({
        ...offer,
        isActive: !offer.isActive,
      });
      setAdOffers((prev) => prev.map((o) => (o.id === saved.id ? saved : o)));
      onNotify(`Partner ad "${saved.brandName}" ${saved.isActive ? 'activated' : 'paused'}.`);
    } catch (err: any) {
      setAdError(err?.message || 'Failed to update partner ad status');
    }
  };

  const handleDeleteAdOffer = async (id: string, brandName: string) => {
    setAdError('');
    try {
      await api.deleteAdminAdOffer(id);
      setAdOffers((prev) => prev.filter((o) => o.id !== id));
      onNotify(`Deleted third-party ad "${brandName}".`);
    } catch (err: any) {
      setAdError(err?.message || 'Failed to delete third-party ad offer');
    }
  };

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <Tag className="text-fuchsia-500" size={22} />
            Promotions, Coupons &amp; Personalized Ad Engine
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Live discount vouchers, dynamic storefront banners, and strictly Software &amp; Technical Support partner ads.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 inline-flex items-center gap-1.5"
        >
          <Plus size={14} />
          {showCreate ? 'Close Voucher Form' : 'Create Voucher'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleSaveCoupon} className="mevo-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="promo-code">Voucher Code</label>
            <input
              id="promo-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="MEVOSPRING15"
              className="w-full rounded-xl border px-3 py-2 text-xs uppercase outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="promo-type">Discount Type</label>
            <select
              id="promo-type"
              value={type}
              onChange={(e) => setType(e.target.value as any)}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              <option value="PERCENTAGE">Percentage (%)</option>
              <option value="FIXED_CENTS">Fixed Amount (ZAR R)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="promo-val">
              {type === 'PERCENTAGE' ? 'Percent Off (%)' : 'Amount Off (ZAR R)'}
            </label>
            <input
              id="promo-val"
              type="number"
              min="1"
              required
              value={valueInput}
              onChange={(e) => setValueInput(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="promo-min">Min Spend (ZAR R)</label>
            <input
              id="promo-min"
              type="number"
              min="0"
              value={minOrderRands}
              onChange={(e) => setMinOrderRands(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <button
            type="submit"
            className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600"
          >
            Save Voucher
          </button>
          <div className="sm:col-span-2 lg:col-span-5">
            <label className="block text-xs font-semibold mb-1" htmlFor="promo-desc">Description</label>
            <input
              id="promo-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Seasonal hardware upgrade discount across store"
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="mevo-panel rounded-2xl p-4 overflow-x-auto">
          <h3 className="font-extrabold text-sm mb-3">Voucher Codes ({coupons.length})</h3>
          {loading ? (
            <div className="py-6 text-center text-xs mevo-muted">Loading coupons...</div>
          ) : (
            <table className="w-full text-xs text-left min-w-[440px]">
              <thead>
                <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                  <th className="py-2 pr-2">Code</th>
                  <th className="py-2 pr-2">Benefit</th>
                  <th className="py-2 pr-2">Min Spend</th>
                  <th className="py-2">Controls</th>
                </tr>
              </thead>
              <tbody>
                {coupons.map((c) => (
                  <tr key={c.code} className="mevo-row">
                    <td className="py-2.5 pr-2">
                      <b>{c.code}</b>
                      <div className="text-[10px] mevo-muted">{c.description}</div>
                    </td>
                    <td className="py-2.5 pr-2 font-semibold">
                      {c.type === 'PERCENTAGE' ? `${c.value}% OFF` : `${formatAdminZAR(c.value)} OFF`}
                    </td>
                    <td className="py-2.5 pr-2">{formatAdminZAR(c.minOrderCents)}</td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleCoupon(c)}
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            c.isActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
                          }`}
                        >
                          {c.isActive ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCoupon(c.code)}
                          aria-label={`Delete ${c.code}`}
                          className="p-1 text-rose-400 hover:bg-rose-500/10 rounded"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="mevo-panel rounded-2xl p-4 space-y-3">
          <h3 className="font-extrabold text-sm">Storefront Campaign Banners ({banners.length})</h3>
          {banners.map((b) => (
            <div key={b.id} className="rounded-xl p-3 border flex items-start justify-between gap-3" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
              <div className="min-w-0">
                <div className="text-xs font-extrabold">{b.title}</div>
                <div className="text-[11px] mevo-muted mt-0.5">{b.subtitle}</div>
                {b.discountCode && (
                  <div className="text-[10px] text-violet-400 font-bold mt-1">Code: {b.discountCode}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleToggleBanner(b)}
                className={`rounded-full px-3 py-1 text-[11px] font-bold shrink-0 ${
                  b.isActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
                }`}
              >
                {b.isActive ? 'Active' : 'Hidden'}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Third-Party Software & Technical Support Ad Engine */}
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <Sparkles className="text-orange-400" size={18} />
              Third-Party Ad &amp; Targeting Engine — Software &amp; Support Only ({adOffers.length})
            </h3>
            <p className="text-xs mevo-muted mt-0.5">
              Behaviorally matched to each customer&apos;s carts, orders, and searches. Store hardware &amp; SKUs are strictly blocked server-side.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setAdError('');
              setShowCreateAd((v) => !v);
            }}
            className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-orange-600 to-amber-600 inline-flex items-center gap-1.5"
          >
            <Plus size={14} />
            {showCreateAd ? 'Close Partner Ad Form' : 'Add Software / Support Ad'}
          </button>
        </div>

        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11px] flex items-start gap-2">
          <ShieldAlert size={15} className="text-amber-500 shrink-0 mt-0.5" />
          <span>
            Strict Policy Enforced: Partner widgets may only promote <b>SaaS/Software utilities</b> or{' '}
            <b>Technical IT Support plans</b>. Submissions referencing laptops, monitors, SSDs, headphones, routers, or store SKUs are automatically rejected.
          </span>
        </div>

        {adError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-500 font-semibold" role="alert">
            {adError}
          </div>
        )}

        {showCreateAd && (
          <form onSubmit={handleCreateAdOffer} className="rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="ad-offer-type">Offer Type</label>
                <select
                  id="ad-offer-type"
                  value={adOfferType}
                  onChange={(e) => {
                    const nextType = e.target.value as ThirdPartyAdOfferType;
                    setAdOfferType(nextType);
                    setAdCategoryTag(nextType === 'support' ? 'Managed IT Support' : 'Cloud & Utility Software');
                    setAdCtaText(nextType === 'support' ? 'Activate Support Plan' : 'Start Software Trial');
                  }}
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}
                >
                  <option value="software">Software / SaaS Utility</option>
                  <option value="support">Technical / IT Support</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="ad-brand">Partner Brand Name</label>
                <input
                  id="ad-brand"
                  required
                  value={adBrandName}
                  onChange={(e) => setAdBrandName(e.target.value)}
                  placeholder="e.g. Bitdefender Total Security"
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="ad-network">Partner Network</label>
                <input
                  id="ad-network"
                  value={adNetwork}
                  onChange={(e) => setAdNetwork(e.target.value)}
                  placeholder="Verified SaaS Partner"
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="ad-priority">Priority (1-20)</label>
                <input
                  id="ad-priority"
                  type="number"
                  min="1"
                  max="20"
                  value={adPriority}
                  onChange={(e) => setAdPriority(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="ad-headline">Headline</label>
                <input
                  id="ad-headline"
                  required
                  value={adHeadline}
                  onChange={(e) => setAdHeadline(e.target.value)}
                  placeholder="e.g. Zero-Impact Ransomware & Cloud Backup Software"
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="ad-url">Destination Partner URL (https://)</label>
                <input
                  id="ad-url"
                  type="url"
                  required
                  value={adTargetUrl}
                  onChange={(e) => setAdTargetUrl(e.target.value)}
                  placeholder="https://partner.example.com/software"
                  className="w-full rounded-xl border px-3 py-2 text-xs font-mono outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1" htmlFor="ad-desc">Ad Description</label>
                <input
                  id="ad-desc"
                  required
                  value={adDescription}
                  onChange={(e) => setAdDescription(e.target.value)}
                  placeholder="Describe the software license or remote technical support benefit..."
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="ad-cta">CTA Label</label>
                <input
                  id="ad-cta"
                  required
                  value={adCtaText}
                  onChange={(e) => setAdCtaText(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold mb-1.5">
                Target Store Shopper Interests (matched via carts, orders &amp; searches):
              </span>
              <div className="flex flex-wrap gap-2">
                {STORE_HARDWARE_CATEGORIES.map((cat) => {
                  const checked = adTargetCategories.includes(cat);
                  return (
                    <label
                      key={cat}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        checked ? 'border-violet-500 bg-violet-500/15 text-violet-300' : ''
                      }`}
                      style={!checked ? { borderColor: 'var(--line)' } : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTargetCategory(cat)}
                        className="accent-violet-600"
                      />
                      <span>{cat}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateAd(false)}
                className="mevo-button rounded-xl px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600"
              >
                Save Partner Ad Offer
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[680px]">
            <thead>
              <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                <th className="py-2 pr-2">Partner Offer</th>
                <th className="py-2 pr-2">Class</th>
                <th className="py-2 pr-2">Target Customer Signals</th>
                <th className="py-2 pr-2">Priority</th>
                <th className="py-2">Controls</th>
              </tr>
            </thead>
            <tbody>
              {adOffers.map((offer) => (
                <tr key={offer.id} className="mevo-row">
                  <td className="py-2.5 pr-2">
                    <div className="font-bold flex items-center gap-1.5">
                      <span>{offer.brandName}</span>
                      <a
                        href={offer.targetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-violet-400 hover:text-violet-300"
                        aria-label={`Open ${offer.brandName} partner link`}
                      >
                        <ExternalLink size={12} />
                      </a>
                    </div>
                    <div className="text-[11px] mevo-muted">{offer.headline}</div>
                  </td>
                  <td className="py-2.5 pr-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        offer.offerType === 'support'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-sky-500/15 text-sky-300'
                      }`}
                    >
                      {offer.offerType === 'support' ? <Wrench size={10} /> : <AppWindow size={10} />}
                      {offer.offerType}
                    </span>
                  </td>
                  <td className="py-2.5 pr-2 text-[11px] mevo-muted">
                    {offer.targetCategories.length > 0 ? offer.targetCategories.join(', ') : 'General Software / Support'}
                  </td>
                  <td className="py-2.5 pr-2 font-bold">{offer.priority}</td>
                  <td className="py-2.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleAdOffer(offer)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          offer.isActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {offer.isActive ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteAdOffer(offer.id, offer.brandName)}
                        aria-label={`Delete partner ad ${offer.brandName}`}
                        className="p-1 text-rose-400 hover:bg-rose-500/10 rounded"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function ReportsPanel({ onNotify }: { onNotify: (msg: string) => void }) {
  const [reportType, setReportType] = useState<'sales' | 'inventory' | 'vat' | 'abandoned_carts'>('sales');
  const [report, setReport] = useState<{
    reportTitle: string;
    generatedAt: string;
    headers: string[];
    rows: Array<Array<string | number>>;
    summary: Record<string, string | number>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  const loadReport = async (type = reportType) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getAdminReport(type);
      setReport(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport(reportType);
  }, [reportType]);

  const handleDownloadCsv = async () => {
    setDownloading(true);
    setError('');
    try {
      const { filename, csvText } = await api.downloadAdminReportCsv(reportType);
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      onNotify(`Exported formula-safe report ${filename}.`);
    } catch (err: any) {
      setError(err?.message || 'CSV download failed');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <ChartNoAxesCombined className="text-fuchsia-500" size={22} />
            Financial, 15% VAT & Inventory Reports
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Generate live ZAR audit summaries and download CSV spreadsheets cleanly.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select report type"
            value={reportType}
            onChange={(e) => setReportType(e.target.value as any)}
            className="mevo-button rounded-xl px-3 py-2 text-xs font-semibold outline-none"
          >
            <option value="sales">Sales & Revenue Summary</option>
            <option value="vat">South Africa 15% VAT Output</option>
            <option value="inventory">Sandton Depot Inventory Valuation</option>
            <option value="abandoned_carts">Abandoned Cart Recovery Pipeline</option>
          </select>
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadCsv}
            className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Download size={14} />
            {downloading ? 'Exporting...' : 'Download Safe CSV'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="mevo-panel rounded-2xl p-4">
              <div className="text-xs mevo-muted font-semibold">Report Title</div>
              <div className="text-sm font-extrabold mt-1">{report.reportTitle}</div>
            </div>
            {Object.entries(report.summary).map(([key, val]) => (
              <div key={key} className="mevo-panel rounded-2xl p-4">
                <div className="text-xs mevo-muted font-semibold capitalize">
                  {key.replace(/([A-Z])/g, ' $1')}
                </div>
                <div className="text-xl font-black mt-1 text-violet-400">{val}</div>
              </div>
            ))}
          </div>

          <div className="mevo-panel rounded-2xl p-4 overflow-x-auto">
            {loading ? (
              <div className="py-8 text-center text-xs mevo-muted">Compiling report rows...</div>
            ) : (
              <table className="w-full text-xs text-left min-w-[640px]">
                <thead>
                  <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                    {report.headers.map((h) => (
                      <th key={h} className="py-2.5 pr-3">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row, idx) => (
                    <tr key={idx} className="mevo-row">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="py-2.5 pr-3">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
