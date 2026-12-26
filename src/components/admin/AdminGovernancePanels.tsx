import React, { useEffect, useState } from 'react';
import {
  ClipboardList,
  Lock,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../../services/api';
import {
  AdminSecurityPosture,
  AuditLogEntry,
  StaffMember,
  StaffRole,
  StoreSettings,
} from '../../types';

export function SettingsPanel({
  onNotify,
  onOverviewChanged,
}: {
  onNotify: (msg: string) => void;
  onOverviewChanged: () => void;
}) {
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [freeShippingRands, setFreeShippingRands] = useState('1500');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const s = await api.getAdminSettings();
        setSettings(s);
        setFreeShippingRands((s.freeShippingThresholdCents / 100).toFixed(2));
      } catch (err: any) {
        setError(err?.message || 'Failed to load store settings');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateAdminSettings({
        ...settings,
        freeShippingThresholdCents: Math.max(0, Math.round(Number(freeShippingRands || 0) * 100)),
      });
      setSettings(updated);
      onNotify('Storefront thresholds, gateways, and operational settings saved.');
      onOverviewChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="mevo-panel rounded-2xl p-6 text-center text-xs mevo-muted">
        {error || 'Loading store configuration...'}
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <Settings className="text-fuchsia-500" size={22} />
            Storefront Configuration & Gateways
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Control free shipping threshold, support contact details, SA payment gateways, and maintenance mode.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl px-5 py-2.5 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 disabled:opacity-60"
        >
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="mevo-panel rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="font-extrabold text-sm">Commerce Identity & Logistics</h3>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="set-name">Store Display Name</label>
            <input
              id="set-name"
              value={settings.storeName}
              onChange={(e) => setSettings({ ...settings, storeName: e.target.value })}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1" htmlFor="set-email">Support Email</label>
              <input
                id="set-email"
                type="email"
                value={settings.supportEmail}
                onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1" htmlFor="set-phone">Support Phone</label>
              <input
                id="set-phone"
                value={settings.supportPhone}
                onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="set-addr">Depot Address</label>
            <input
              id="set-addr"
              value={settings.address}
              onChange={(e) => setSettings({ ...settings, address: e.target.value })}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1" htmlFor="set-ship">Free Shipping Threshold (ZAR R)</label>
              <input
                id="set-ship"
                type="number"
                min="0"
                step="10"
                value={freeShippingRands}
                onChange={(e) => setFreeShippingRands(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1" htmlFor="set-vat">Statutory SA VAT (%)</label>
              <input
                id="set-vat"
                disabled
                value={`${settings.taxRatePercent}% (SARS Fixed)`}
                className="w-full rounded-xl border px-3 py-2 text-xs opacity-70"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>
          </div>
        </div>

        <div className="mevo-panel rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="font-extrabold text-sm">Active Payment Gateways & Maintenance</h3>
          {[
            ['payFastEnabled', 'PayFast (Instant EFT, Cards, Mobicred)'],
            ['ozowEnabled', 'Ozow (Instant SA Bank EFT)'],
            ['payFlexEnabled', 'Payflex (4 Interest-Free Instalments)'],
            ['paystackEnabled', 'Paystack (Apple Pay, Cards, Bank)'],
            ['cryptoEnabled', 'Cryptocurrency / Digital Asset Rail'],
            ['maintenanceMode', 'Maintenance Mode (Pause Public Checkouts)'],
          ].map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between gap-3 rounded-xl border p-3 text-xs cursor-pointer"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              <span className="font-semibold">{label}</span>
              <input
                type="checkbox"
                checked={Boolean((settings as any)[key])}
                onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })}
                className="h-4 w-4 accent-violet-600"
              />
            </label>
          ))}
        </div>
      </div>
    </form>
  );
}

export function StaffManagementPanel({
  initialCreateOpen,
  currentAdmin,
  onNotify,
}: {
  initialCreateOpen?: boolean;
  currentAdmin: StaffMember | null;
  onNotify: (msg: string) => void;
}) {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(Boolean(initialCreateOpen));

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('customer_support');
  const [department, setDepartment] = useState('Operations');
  const [password, setPassword] = useState('');

  const loadStaff = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api.getAdminStaff();
      setStaff(list);
    } catch (err: any) {
      setError(err?.message || 'Unable to view staff directory (Owner/Admin role required)');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStaff();
  }, []);

  useEffect(() => {
    if (initialCreateOpen) setShowCreate(true);
  }, [initialCreateOpen]);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const created = await api.createAdminStaff({ name, email, role, department, password });
      setStaff((prev) => [...prev, created]);
      setName('');
      setEmail('');
      setPassword('');
      setShowCreate(false);
      onNotify(`Provisioned staff account ${created.name} (${created.role}).`);
    } catch (err: any) {
      setError(err?.message || 'Failed to add staff member');
    }
  };

  const handleRoleChange = async (member: StaffMember, nextRole: StaffRole) => {
    setError('');
    try {
      const updated = await api.updateAdminStaff(member.id, { role: nextRole });
      setStaff((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      onNotify(`Updated ${updated.name} role to ${updated.role}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to update staff role');
    }
  };

  const handleToggleStatus = async (member: StaffMember) => {
    setError('');
    const nextStatus = member.status === 'active' ? 'suspended' : 'active';
    try {
      const updated = await api.updateAdminStaff(member.id, { status: nextStatus });
      setStaff((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      onNotify(`${updated.name} is now ${updated.status}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to change staff status');
    }
  };

  const handleDelete = async (member: StaffMember) => {
    setError('');
    try {
      await api.deleteAdminStaff(member.id);
      setStaff((prev) => prev.filter((s) => s.id !== member.id));
      onNotify(`Removed staff account ${member.email}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete staff account');
    }
  };

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <Users className="text-fuchsia-500" size={22} />
            Staff Directory & Role-Based Permissions ({staff.length})
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Manage team credentials and granular RBAC permissions. Self-removal and last-Owner lockouts are protected.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 inline-flex items-center gap-1.5"
        >
          <Plus size={14} />
          {showCreate ? 'Close Staff Form' : 'Provision Staff'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleAddStaff} className="mevo-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="st-name">Full Name</label>
            <input
              id="st-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Sipho Nkosi"
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="st-email">Work Email</label>
            <input
              id="st-email"
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="sipho@mevotech.co.za"
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="st-role">Role</label>
            <select
              id="st-role"
              value={role}
              onChange={(e) => setRole(e.target.value as StaffRole)}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              <option value="admin">Admin</option>
              <option value="fulfilment_manager">Fulfilment Manager</option>
              <option value="inventory_manager">Inventory Manager</option>
              <option value="customer_support">Customer Support</option>
              <option value="owner">Owner</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="st-pass">Initial Password (8+ chars)</label>
            <input
              id="st-pass"
              required
              type="password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <button
            type="submit"
            className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600"
          >
            Create Staff Account
          </button>
        </form>
      )}

      <div className="mevo-panel rounded-2xl p-4 overflow-x-auto">
        {loading ? (
          <div className="py-8 text-center text-xs mevo-muted">Loading staff directory...</div>
        ) : (
          <table className="w-full text-xs text-left min-w-[640px]">
            <thead>
              <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                <th className="py-2.5 pr-2">Member</th>
                <th className="py-2.5 pr-2">Department</th>
                <th className="py-2.5 pr-2">RBAC Role</th>
                <th className="py-2.5 pr-2">Status</th>
                <th className="py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody>
              {staff.map((m) => (
                <tr key={m.id} className="mevo-row">
                  <td className="py-3 pr-2">
                    <div className="font-bold">
                      {m.name} {currentAdmin?.id === m.id && <span className="text-violet-400">(You)</span>}
                    </div>
                    <div className="text-[11px] mevo-muted">{m.email}</div>
                  </td>
                  <td className="py-3 pr-2">{m.department}</td>
                  <td className="py-3 pr-2">
                    <select
                      aria-label={`Role for ${m.name}`}
                      value={m.role}
                      onChange={(e) => handleRoleChange(m, e.target.value as StaffRole)}
                      className="rounded-lg border px-2 py-1 text-xs font-semibold outline-none"
                      style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                    >
                      <option value="owner">owner</option>
                      <option value="admin">admin</option>
                      <option value="fulfilment_manager">fulfilment_manager</option>
                      <option value="inventory_manager">inventory_manager</option>
                      <option value="customer_support">customer_support</option>
                    </select>
                  </td>
                  <td className="py-3 pr-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                        m.status === 'active' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {m.status}
                    </span>
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(m)}
                        className="mevo-button rounded-lg px-2.5 py-1 text-[11px] font-bold"
                      >
                        {m.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(m)}
                        aria-label={`Remove ${m.email}`}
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
    </div>
  );
}

export function SecurityAccessPanel({ onNotify }: { onNotify: (msg: string) => void }) {
  const [posture, setPosture] = useState<AdminSecurityPosture | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const loadPosture = async () => {
    setLoading(true);
    setError('');
    try {
      const p = await api.getAdminSecurityPosture();
      setPosture(p);
    } catch (err: any) {
      setError(err?.message || 'Failed to load security posture');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPosture();
  }, []);

  const handleRevokeOthers = async () => {
    setError('');
    try {
      const count = await api.revokeOtherAdminSessions();
      onNotify(`Revoked ${count} other active administrator session(s).`);
      loadPosture();
    } catch (err: any) {
      setError(err?.message || 'Failed to revoke sessions');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPassword(true);
    setError('');
    try {
      await api.changeAdminPassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Administrator password updated securely.');
      loadPosture();
    } catch (err: any) {
      setError(err?.message || 'Password change failed');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <Shield className="text-fuchsia-500" size={22} />
            Security Posture & Session Governance
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Inspect active server sessions, rate limiters, password hashing, and rotate credentials.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRevokeOthers}
          className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-rose-600 to-amber-600"
        >
          Revoke Other Admin Sessions
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {loading || !posture ? (
        <div className="mevo-panel rounded-2xl p-6 text-center text-xs mevo-muted">Loading security diagnostics...</div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="mevo-panel rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
            <h3 className="font-extrabold text-sm">Authentication & Rate-Limiting Controls</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl p-3 border" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                <div className="mevo-muted">Active Admin Sessions</div>
                <div className="text-xl font-black mt-1 text-emerald-400">{posture.activeAdminSessions}</div>
              </div>
              <div className="rounded-xl p-3 border" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                <div className="mevo-muted">Revoked Sessions</div>
                <div className="text-xl font-black mt-1">{posture.revokedSessionsCount}</div>
              </div>
              <div className="rounded-xl p-3 border" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                <div className="mevo-muted">24h Failed Auth Events</div>
                <div className="text-xl font-black mt-1 text-amber-400">{posture.failedAuthEvents24h}</div>
              </div>
              <div className="rounded-xl p-3 border" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                <div className="mevo-muted">Blocked Customers</div>
                <div className="text-xl font-black mt-1 text-rose-400">{posture.blockedCustomersCount}</div>
              </div>
            </div>
            <div className="rounded-xl p-3 border space-y-1.5" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
              <div><b>Password Hashing:</b> {posture.passwordHashing}</div>
              <div><b>Auth Mode:</b> {posture.authMode === 'env_passcode' ? 'Environment Secret (ADMIN_PASSCODE)' : 'Claimed Bcrypt Owner Hash'}</div>
              <div><b>First-Run Setup Locked:</b> {posture.bootstrapLocked ? 'Locked (Protected)' : 'Open'}</div>
            </div>
            <div className="space-y-1.5">
              {posture.rateLimiters.map((rl) => (
                <div key={rl.name} className="flex justify-between rounded-lg px-3 py-2 border" style={{ borderColor: 'var(--line)' }}>
                  <span className="font-semibold">{rl.name}</span>
                  <span className="mevo-muted">{rl.maxRequests} req / {rl.window}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <form onSubmit={handleChangePassword} className="mevo-panel rounded-2xl p-4 sm:p-5 space-y-3">
              <h3 className="font-extrabold text-sm flex items-center gap-2">
                <Lock size={16} className="text-violet-400" />
                Rotate My Staff Password
              </h3>
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="sec-cur-pass">Current Password</label>
                <input
                  id="sec-cur-pass"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="sec-new-pass">New Strong Password (min. 8 chars)</label>
                <input
                  id="sec-new-pass"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                />
              </div>
              <button
                type="submit"
                disabled={savingPassword}
                className="rounded-xl px-5 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 disabled:opacity-60"
              >
                {savingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </form>

            <div className="mevo-panel rounded-2xl p-4 space-y-2 text-xs">
              <h3 className="font-extrabold text-sm">Recent Security Events</h3>
              {posture.recentSecurityEvents.slice(0, 5).map((ev) => (
                <div key={ev.id} className="rounded-lg p-2.5 border" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                  <div className="flex justify-between font-bold">
                    <span>{ev.action}</span>
                    <span className="mevo-muted">{ev.actor}</span>
                  </div>
                  <div className="text-[11px] mevo-muted mt-0.5">{ev.details}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AuditLogsPanel() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('ALL');
  const [severity, setSeverity] = useState('ALL');
  const [search, setSearch] = useState('');

  const loadLogs = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api.getAdminAuditLogs({ category, severity, search });
      setLogs(list);
    } catch (err: any) {
      setError(err?.message || 'Failed to load audit trail');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [category, severity]);

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <ClipboardList className="text-fuchsia-500" size={22} />
            Immutable Audit Logs ({logs.length})
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Track every order state change, inventory movement, authentication event, and setting update.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') loadLogs();
            }}
            placeholder="Search actor, action..."
            aria-label="Search audit logs"
            className="rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          />
          <select
            aria-label="Filter audit category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="mevo-button rounded-xl px-3 py-2 text-xs font-semibold outline-none"
          >
            <option value="ALL">All Categories</option>
            <option value="auth">Auth</option>
            <option value="security">Security</option>
            <option value="payment_failure">Payment Failure</option>
            <option value="account_management">Management</option>
            <option value="inventory">Inventory</option>
            <option value="system">System</option>
          </select>
          <select
            aria-label="Filter audit severity"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="mevo-button rounded-xl px-3 py-2 text-xs font-semibold outline-none"
          >
            <option value="ALL">All Severities</option>
            <option value="info">Info</option>
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>
          <button
            type="button"
            onClick={loadLogs}
            className="mevo-button rounded-xl px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw size={13} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      <div className="mevo-panel rounded-2xl p-4 overflow-x-auto">
        {loading ? (
          <div className="py-8 text-center text-xs mevo-muted">Loading audit logs...</div>
        ) : (
          <table className="w-full text-xs text-left min-w-[680px]">
            <thead>
              <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                <th className="py-2.5 pr-2">Timestamp</th>
                <th className="py-2.5 pr-2">Actor</th>
                <th className="py-2.5 pr-2">Action / Target</th>
                <th className="py-2.5 pr-2">Severity</th>
                <th className="py-2.5">Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="mevo-row">
                  <td className="py-2.5 pr-2 whitespace-nowrap mevo-muted">
                    {new Date(l.timestamp).toLocaleString('en-ZA')}
                  </td>
                  <td className="py-2.5 pr-2">
                    <b>{l.actor}</b>
                    <div className="text-[10px] mevo-muted">{l.role}</div>
                  </td>
                  <td className="py-2.5 pr-2">
                    <b>{l.action}</b>
                    <div className="text-[10px] mevo-muted">
                      {l.targetType} · {l.targetId}
                    </div>
                  </td>
                  <td className="py-2.5 pr-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        l.severity === 'critical'
                          ? 'bg-rose-500/15 text-rose-400'
                          : l.severity === 'warning'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {l.severity || 'info'}
                    </span>
                  </td>
                  <td className="py-2.5 max-w-md">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
