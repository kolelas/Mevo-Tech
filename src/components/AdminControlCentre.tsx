import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Boxes,
  ChartNoAxesCombined,
  ClipboardList,
  CreditCard,
  Headphones,
  House,
  Menu,
  Package,
  Settings,
  Shield,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { AdminOverviewData, StaffMember } from '../types';
import { AdminAuthGate } from './admin/AdminAuthGate';
import { AdminDashboardHome } from './admin/AdminDashboardHome';
import { InventoryPanel, OrdersPanel, ProductsPanel } from './admin/AdminCatalogPanels';
import {
  CustomersPanel,
  PaymentsPanel,
  PromotionsPanel,
  ReportsPanel,
  SupportTicketsPanel,
} from './admin/AdminOperationsPanels';
import {
  AuditLogsPanel,
  SecurityAccessPanel,
  SettingsPanel,
  StaffManagementPanel,
} from './admin/AdminGovernancePanels';

type Theme = 'dark' | 'light';

const navigation = [
  ['Dashboard', House],
  ['Orders', ClipboardList],
  ['Customers', Users],
  ['Products', Package],
  ['Inventory', Boxes],
  ['Payments', CreditCard],
  ['Support Tickets', Headphones],
  ['Promotions', Tag],
  ['Reports', ChartNoAxesCombined],
  ['Settings', Settings],
  ['Staff Management', Users],
  ['Security & Access', Shield],
  ['Audit Logs', ClipboardList],
] as const;

function getInitials(name: string): string {
  const parts = (name || 'MT').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export function AdminControlCentre() {
  const [theme, setTheme] = useState<Theme>('dark');
  const [section, setSection] = useState<string>('Dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notice, setNotice] = useState('');

  // Auth state backed by server API & in-memory Bearer token
  const [authChecking, setAuthChecking] = useState(true);
  const [setupRequired, setSetupRequired] = useState(true);
  const [configuredViaEnv, setConfiguredViaEnv] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [currentAdmin, setCurrentAdmin] = useState<StaffMember | null>(null);

  // Operational data
  const [timeframe, setTimeframe] = useState('Last 30 Days');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  // Deep link action hints from Quick Actions / Overview Panels
  const [openCreateHint, setOpenCreateHint] = useState(false);
  const [selectedOrderRefHint, setSelectedOrderRefHint] = useState<string | undefined>(undefined);
  const [selectedProductIdHint, setSelectedProductIdHint] = useState<string | undefined>(undefined);
  const [selectedCustomerIdHint, setSelectedCustomerIdHint] = useState<string | undefined>(undefined);

  // Live SAST clock
  const [sastTimeLabel, setSastTimeLabel] = useState(() =>
    new Date().toLocaleString('en-ZA', {
      timeZone: 'Africa/Johannesburg',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setSastTimeLabel(
        new Date().toLocaleString('en-ZA', {
          timeZone: 'Africa/Johannesburg',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      );
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const checkAuthStatus = useCallback(async () => {
    setAuthChecking(true);
    try {
      const status = await api.getAdminAuthStatus();
      setSetupRequired(status.setupRequired);
      setConfiguredViaEnv(status.configuredViaEnv);
      setAuthenticated(status.authenticated);
      setCurrentAdmin(status.admin);
    } catch {
      setAuthenticated(false);
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    api.setAdminUnauthorizedHandler(() => {
      setAuthenticated(false);
      setCurrentAdmin(null);
      setOverview(null);
      checkAuthStatus();
    });
    checkAuthStatus();
    return () => api.setAdminUnauthorizedHandler(null);
  }, [checkAuthStatus]);

  const fetchOverview = useCallback(
    async (tf = timeframe) => {
      if (!authenticated) return;
      setOverviewLoading(true);
      try {
        const data = await api.getAdminOverview(tf);
        setOverview(data);
      } catch (err: any) {
        setNotice(err?.message || 'Unable to sync operational overview');
      } finally {
        setOverviewLoading(false);
      }
    },
    [authenticated, timeframe]
  );

  useEffect(() => {
    if (authenticated) {
      fetchOverview(timeframe);
    }
  }, [authenticated, timeframe, fetchOverview]);

  const navigateToStorefront = () => {
    window.history.pushState({}, '', '/');
    window.location.hash = 'storefront';
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handleLogout = async () => {
    await api.logoutAdmin();
    setAuthenticated(false);
    setCurrentAdmin(null);
    setOverview(null);
    setNotificationsOpen(false);
    await checkAuthStatus();
  };

  const handleNavigate = (
    targetSection: string,
    options?: {
      openCreate?: boolean;
      selectedOrderRef?: string;
      selectedProductId?: string;
      selectedCustomerId?: string;
    }
  ) => {
    setSection(targetSection);
    setOpenCreateHint(Boolean(options?.openCreate));
    setSelectedOrderRefHint(options?.selectedOrderRef);
    setSelectedProductIdHint(options?.selectedProductId);
    setSelectedCustomerIdHint(options?.selectedCustomerId);
    setMobileMenuOpen(false);
    setNotificationsOpen(false);
  };

  const dark = theme === 'dark';

  const sharedStyles = `
    .mevo-admin{min-height:100vh;display:flex;background:var(--page);color:var(--ink);font-family:Inter,ui-sans-serif,system-ui}
    .dark-mode{--page:#080713;--side:#100b20;--panel:rgba(20,15,39,.92);--ink:#faf8ff;--muted:#aaa4c2;--line:rgba(168,85,247,.32);--soft:rgba(255,255,255,.045);--shadow:0 12px 34px rgba(0,0,0,.3);color-scheme:dark}
    .light-mode{--page:#f4f6ff;--side:rgba(255,255,255,.94);--panel:rgba(255,255,255,.88);--ink:#171332;--muted:#625d7c;--line:rgba(124,58,237,.23);--soft:rgba(124,58,237,.055);--shadow:0 12px 34px rgba(87,72,160,.13);color-scheme:light;background:radial-gradient(ellipse at 60% 0%,rgba(147,197,253,.32),transparent 45%),radial-gradient(ellipse at 0% 65%,rgba(216,180,254,.3),transparent 42%),var(--page)}
    .mevo-side{background:var(--side);border-color:var(--line);backdrop-filter:blur(24px)}
    .mevo-panel{background:var(--panel);border:1px solid var(--line);box-shadow:var(--shadow);backdrop-filter:blur(22px)}
    .mevo-muted{color:var(--muted)}.mevo-soft{background:var(--soft)}
    .metric{box-shadow:0 0 22px var(--glow),var(--shadow);backdrop-filter:blur(20px)}
    .metric-purple{--glow:rgba(168,85,247,.3);border-color:#9333ea;background:linear-gradient(115deg,rgba(126,34,206,.25),rgba(168,85,247,.12));color:var(--ink)}
    .metric-blue{--glow:rgba(14,165,233,.3);border-color:#0284c7;background:linear-gradient(115deg,rgba(3,105,161,.24),rgba(14,165,233,.12))}
    .metric-green{--glow:rgba(16,185,129,.3);border-color:#059669;background:linear-gradient(115deg,rgba(5,150,105,.23),rgba(16,185,129,.12))}
    .metric-orange{--glow:rgba(245,158,11,.3);border-color:#d97706;background:linear-gradient(115deg,rgba(217,119,6,.23),rgba(245,158,11,.12))}
    .light-mode .metric{background-color:rgba(255,255,255,.72);box-shadow:0 0 22px var(--glow),0 10px 28px rgba(93,77,167,.14)}
    .mevo-nav-active{background:linear-gradient(110deg,#8616e8,#4f46e5);color:white;box-shadow:0 0 22px rgba(168,85,247,.42)}
    .mevo-row{border-top:1px solid var(--line)}.mevo-button{border:1px solid var(--line);background:var(--soft)}
    .mevo-admin button{cursor:pointer}
  `;

  if (authChecking) {
    return (
      <div className={dark ? 'mevo-admin dark-mode' : 'mevo-admin light-mode'}>
        <style>{sharedStyles}</style>
        <div className="min-h-screen w-full flex items-center justify-center p-6 text-sm mevo-muted">
          Verifying Admin Control Centre session...
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <>
        <style>{sharedStyles}</style>
        <AdminAuthGate
          setupRequired={setupRequired}
          configuredViaEnv={configuredViaEnv}
          dark={dark}
          onToggleTheme={() => setTheme(dark ? 'light' : 'dark')}
          onAuthenticated={(admin) => {
            setCurrentAdmin(admin);
            setSetupRequired(false);
            setAuthenticated(true);
          }}
          onExitToStorefront={navigateToStorefront}
        />
      </>
    );
  }

  const pendingOrdersCount = overview?.kpis.pendingOrdersCount ?? 0;
  const openTicketsCount = overview?.kpis.openTicketsCount ?? 0;
  const notifications = overview?.notifications || [];

  const renderSectionContent = () => {
    switch (section) {
      case 'Orders':
        return (
          <OrdersPanel
            initialSelectedRef={selectedOrderRefHint}
            onNotify={setNotice}
            onOverviewChanged={() => fetchOverview(timeframe)}
          />
        );
      case 'Products':
        return (
          <ProductsPanel
            initialCreateOpen={openCreateHint}
            initialSelectedProductId={selectedProductIdHint}
            onNotify={setNotice}
            onOverviewChanged={() => fetchOverview(timeframe)}
          />
        );
      case 'Inventory':
        return (
          <InventoryPanel
            onNotify={setNotice}
            onOverviewChanged={() => fetchOverview(timeframe)}
          />
        );
      case 'Customers':
        return (
          <CustomersPanel
            initialSelectedCustomerId={selectedCustomerIdHint}
            onNotify={setNotice}
            onOverviewChanged={() => fetchOverview(timeframe)}
          />
        );
      case 'Payments':
        return (
          <PaymentsPanel
            onNotify={setNotice}
            onOverviewChanged={() => fetchOverview(timeframe)}
          />
        );
      case 'Support Tickets':
        return (
          <SupportTicketsPanel
            onNotify={setNotice}
            onOverviewChanged={() => fetchOverview(timeframe)}
          />
        );
      case 'Promotions':
        return (
          <PromotionsPanel
            initialCreateOpen={openCreateHint}
            onNotify={setNotice}
          />
        );
      case 'Reports':
        return <ReportsPanel onNotify={setNotice} />;
      case 'Settings':
        return (
          <SettingsPanel
            onNotify={setNotice}
            onOverviewChanged={() => fetchOverview(timeframe)}
          />
        );
      case 'Staff Management':
        return (
          <StaffManagementPanel
            initialCreateOpen={openCreateHint}
            currentAdmin={currentAdmin}
            onNotify={setNotice}
          />
        );
      case 'Security & Access':
        return <SecurityAccessPanel onNotify={setNotice} />;
      case 'Audit Logs':
        return <AuditLogsPanel />;
      default:
        return (
          <AdminDashboardHome
            overview={overview}
            loading={overviewLoading}
            timeframe={timeframe}
            onTimeframeChange={(tf) => setTimeframe(tf)}
            onRefresh={() => fetchOverview(timeframe)}
            onNavigate={handleNavigate}
          />
        );
    }
  };

  const renderNavButtons = (isMobile = false) =>
    navigation.map(([label, Icon]) => {
      const badgeValue =
        label === 'Orders'
          ? pendingOrdersCount
          : label === 'Support Tickets'
            ? openTicketsCount
            : 0;
      return (
        <button
          key={label}
          type="button"
          onClick={() => handleNavigate(label)}
          className={`w-full ${isMobile ? 'p-3' : 'h-[48px] px-3'} rounded-xl flex items-center gap-3.5 text-left text-sm ${
            section === label ? 'mevo-nav-active font-bold' : 'hover:bg-violet-500/10'
          }`}
        >
          <Icon size={isMobile ? 18 : 20} />
          <span className="truncate">{label}</span>
          {badgeValue > 0 && (
            <span className="ml-auto rounded-full bg-rose-600 text-white text-[11px] font-bold px-2 py-0.5">
              {badgeValue}
            </span>
          )}
        </button>
      );
    });

  return (
    <div className={dark ? 'mevo-admin dark-mode' : 'mevo-admin light-mode'}>
      <style>{sharedStyles}</style>

      <aside className="mevo-side hidden lg:flex w-[286px] shrink-0 flex-col border-r">
        <div className="h-[88px] px-6 flex items-center gap-3 border-b" style={{ borderColor: 'var(--line)' }}>
          <div className="text-5xl font-black italic bg-gradient-to-br from-fuchsia-600 via-violet-600 to-blue-500 bg-clip-text text-transparent">
            M
          </div>
          <div>
            <div className="text-[20px] font-black">MEVO TECH</div>
            <div className="text-[11px] mevo-muted">Innovate · Trade · Grow</div>
          </div>
        </div>

        <div className="px-6 py-5 flex items-center gap-3.5 border-b" style={{ borderColor: 'var(--line)' }}>
          <div className="h-14 w-14 rounded-full border-2 border-violet-400 bg-gradient-to-br from-violet-600 to-sky-400 flex items-center justify-center text-lg font-black text-white shrink-0">
            {getInitials(currentAdmin?.name || 'MT')}
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm truncate">{currentAdmin?.name || 'Administrator'}</div>
            <div className="mt-1 rounded-full px-2.5 py-0.5 text-[11px] inline-block bg-violet-500/15 text-violet-400 capitalize">
              {(currentAdmin?.role || 'owner').replace(/_/g, ' ')}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-500">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Verified Session
            </div>
          </div>
        </div>

        <nav className="px-3.5 py-3 space-y-1 flex-1 overflow-y-auto">{renderNavButtons(false)}</nav>

        <div className="p-4 border-t" style={{ borderColor: 'var(--line)' }}>
          <button
            type="button"
            onClick={navigateToStorefront}
            className="w-full rounded-xl py-3.5 text-sm font-bold text-white bg-gradient-to-r from-violet-700 via-purple-600 to-blue-600 hover:opacity-95"
          >
            View Storefront ↗
          </button>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 lg:hidden flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="mevo-side h-full w-72 p-4 flex flex-col overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <span className="font-black text-base">MEVO ADMIN</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation menu">
                <X size={20} />
              </button>
            </div>
            <div className="space-y-1 flex-1">{renderNavButtons(true)}</div>
            <button
              type="button"
              onClick={navigateToStorefront}
              className="mt-4 w-full rounded-xl py-3 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600"
            >
              View Storefront ↗
            </button>
          </div>
        </div>
      )}

      <main className="min-w-0 flex-1 flex flex-col">
        <header
          className="sticky top-0 z-30 border-b backdrop-blur-2xl"
          style={{ background: 'var(--panel)', borderColor: 'var(--line)' }}
        >
          <div className="min-h-[68px] px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                className="lg:hidden mevo-button rounded-lg p-2 shrink-0"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
              >
                <Menu size={20} />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold truncate">
                  <span className="mevo-muted">{section}</span>
                  <span className="mevo-muted opacity-60">&rsaquo;</span>
                  <span className="font-bold">
                    {section === 'Dashboard' ? 'Overview' : `${section} Management`}
                  </span>
                </div>
                <p className="text-[11px] mevo-muted truncate">
                  Mevo Admin Control Centre · {currentAdmin?.email}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <span className="hidden xl:flex items-center gap-2 rounded-full border border-emerald-500/50 px-3.5 py-1.5 text-xs font-bold text-emerald-500">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {overview?.systemHealth.statusLabel || 'System Online'}
              </span>
              <span className="hidden 2xl:block text-xs mevo-muted">{sastTimeLabel} · SAST</span>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((v) => !v)}
                  className="relative p-2 rounded-xl mevo-button"
                  aria-label="Notifications"
                >
                  <Bell size={18} />
                  {notifications.length > 0 && (
                    <span className="absolute -right-1 -top-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                      {notifications.length}
                    </span>
                  )}
                </button>

                {notificationsOpen && (
                  <div
                    className="mevo-panel absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl p-3 z-50 space-y-2"
                    role="region"
                    aria-label="Operational Notifications"
                  >
                    <div className="flex items-center justify-between text-xs font-extrabold pb-1.5 border-b" style={{ borderColor: 'var(--line)' }}>
                      <span>Live Alerts ({notifications.length})</span>
                      <button type="button" onClick={() => setNotificationsOpen(false)} aria-label="Close alerts">
                        <X size={14} />
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto space-y-1.5">
                      {notifications.length === 0 ? (
                        <div className="py-4 text-center text-xs mevo-muted">No pending alerts.</div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleNavigate(n.targetSection)}
                            className="w-full text-left rounded-xl p-2.5 text-xs hover:bg-violet-500/10 border"
                            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                          >
                            <div className="font-bold truncate">{n.title}</div>
                            <div className="text-[11px] mevo-muted mt-0.5 line-clamp-2">{n.description}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div
                className="hidden sm:flex rounded-full p-1 border"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              >
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`rounded-full px-3 py-1.5 text-xs ${dark ? 'bg-violet-600 text-white font-semibold' : 'mevo-muted'}`}
                >
                  ☾ Dark
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`rounded-full px-3 py-1.5 text-xs ${!dark ? 'bg-violet-600 text-white font-semibold' : 'mevo-muted'}`}
                >
                  ☼ White
                </button>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="rounded-xl border border-violet-500/40 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold hover:bg-rose-500/10"
              >
                Logout
              </button>
            </div>
          </div>

          <div className="sm:hidden flex items-center justify-between px-4 pb-2.5 gap-2">
            <button
              type="button"
              onClick={navigateToStorefront}
              className="mevo-button rounded-full px-3 py-1.5 text-[11px] font-bold"
            >
              Storefront ↗
            </button>
            <button
              type="button"
              onClick={() => setTheme(dark ? 'light' : 'dark')}
              className="mevo-button rounded-full px-3 py-1.5 text-[11px] font-semibold"
            >
              {dark ? '☼ White Mode' : '☾ Dark Mode'}
            </button>
          </div>
        </header>

        <div className="max-w-[1800px] w-full mx-auto p-4 sm:px-6 sm:py-5 space-y-4 flex-1">
          {notice && (
            <div
              role="status"
              className="mevo-panel rounded-xl px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3 border-emerald-500/40"
            >
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice">
                <X size={16} />
              </button>
            </div>
          )}

          {renderSectionContent()}

          <footer className="flex flex-wrap justify-between gap-2 text-[10px] mevo-muted px-1 pt-2">
            <span>MEVO TECH · ADMIN CONTROL CENTRE · SANDTON DEPOT OPERATIONS</span>
            <span>Live server-backed ZAR ledger & role-based security</span>
          </footer>
        </div>
      </main>
    </div>
  );
}

export default AdminControlCentre;
