import React, { useEffect, useState } from 'react';
import {
  Boxes,
  ClipboardList,
  Package,
  Plus,
  RefreshCw,
  Search,
  Truck,
} from 'lucide-react';
import { api } from '../../services/api';
import {
  Order,
  OrderStatus,
  Product,
  ProductPlacementSlot,
  StockMovement,
  StockReservation,
} from '../../types';
import { formatAdminZAR } from '../../utils/adminMetrics';
import {
  CATEGORIES_DATA,
  canonicalizeCategory,
  getSubCategoriesForCategory,
} from '../../data/categories';
import { AdminProductDetailView } from './AdminProductDetailView';

const ALLOWED_NEXT_ORDER_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ['PAID', 'PAYMENT_FAILED', 'PAYMENT_CANCELLED', 'CANCELLED'],
  PAID: ['PROCESSING', 'FULFILMENT_ON_HOLD', 'REFUND_PENDING', 'REFUNDED', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'FULFILMENT_ON_HOLD', 'REFUND_PENDING', 'CANCELLED'],
  SHIPPED: ['DELIVERED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED'],
  DELIVERED: ['REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'],
  PAYMENT_FAILED: ['PENDING_PAYMENT', 'CANCELLED'],
  PAYMENT_CANCELLED: ['PENDING_PAYMENT', 'CANCELLED'],
  PAYMENT_EXPIRED: ['PENDING_PAYMENT', 'CANCELLED'],
  REFUND_PENDING: ['REFUNDED', 'PARTIALLY_REFUNDED', 'PAID'],
  PARTIALLY_REFUNDED: ['REFUNDED'],
  REFUNDED: [],
  FULFILMENT_ON_HOLD: ['PROCESSING', 'CANCELLED', 'REFUND_PENDING'],
  CANCELLED: [],
};

export function OrdersPanel({
  initialSelectedRef,
  onNotify,
  onOverviewChanged,
}: {
  initialSelectedRef?: string;
  onNotify: (msg: string) => void;
  onOverviewChanged: () => void;
}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const [nextStatus, setNextStatus] = useState<string>('KEEP');
  const [courierName, setCourierName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const loadOrders = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api.getAdminOrders({ status: statusFilter, search });
      setOrders(list);
      if (initialSelectedRef) {
        const match = list.find((o) => o.reference === initialSelectedRef);
        if (match) selectOrderForEdit(match);
      } else if (selectedOrder) {
        const updated = list.find((o) => o.reference === selectedOrder.reference);
        if (updated) setSelectedOrder(updated);
      } else if (list.length > 0 && !selectedOrder) {
        selectOrderForEdit(list[0]);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  };

  const selectOrderForEdit = (order: Order) => {
    setSelectedOrder(order);
    setNextStatus('KEEP');
    setCourierName(order.courierName || '');
    setTrackingNumber(order.trackingNumber || '');
    setTrackingUrl(order.trackingUrl || '');
    setNote('');
  };

  useEffect(() => {
    loadOrders();
  }, [statusFilter]);

  const handleSaveOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateAdminOrder(selectedOrder.reference, {
        nextStatus: nextStatus !== 'KEEP' ? (nextStatus as OrderStatus) : undefined,
        courierName,
        trackingNumber,
        trackingUrl,
        note,
      });
      setSelectedOrder(updated);
      setNextStatus('KEEP');
      setNote('');
      setOrders((prev) => prev.map((o) => (o.reference === updated.reference ? updated : o)));
      onNotify(`Order ${updated.reference} updated (${updated.status}).`);
      onOverviewChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to update order');
    } finally {
      setSaving(false);
    }
  };

  const allowedTransitions = selectedOrder ? ALLOWED_NEXT_ORDER_STATUSES[selectedOrder.status] || [] : [];

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <ClipboardList className="text-fuchsia-500" size={22} />
            Orders & Fulfilment Management
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Transition order states safely, attach courier waybills, and review status history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-xl border px-3 py-1.5" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
            <Search size={14} className="mevo-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadOrders();
              }}
              placeholder="Ref, email, tracking..."
              aria-label="Search orders"
              className="bg-transparent text-xs outline-none w-36 sm:w-48"
            />
          </div>
          <select
            aria-label="Filter order status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="mevo-button rounded-xl px-3 py-2 text-xs font-semibold outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING_PAYMENT">Pending Payment</option>
            <option value="PAID">Paid</option>
            <option value="PROCESSING">Processing</option>
            <option value="SHIPPED">Shipped</option>
            <option value="DELIVERED">Delivered</option>
            <option value="FULFILMENT_ON_HOLD">On Hold</option>
            <option value="PAYMENT_FAILED">Payment Failed</option>
            <option value="REFUNDED">Refunded</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <button
            type="button"
            onClick={loadOrders}
            className="mevo-button rounded-xl px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw size={13} />
            Filter
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="mevo-panel rounded-2xl p-4 xl:col-span-7 overflow-x-auto">
          {loading ? (
            <div className="py-8 text-center text-xs mevo-muted">Loading orders...</div>
          ) : orders.length === 0 ? (
            <div className="py-8 text-center text-xs mevo-muted">No orders found matching filters.</div>
          ) : (
            <table className="w-full text-xs text-left min-w-[540px]">
              <thead>
                <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                  <th className="py-2.5 pr-2">Reference</th>
                  <th className="py-2.5 pr-2">Customer</th>
                  <th className="py-2.5 pr-2">Method</th>
                  <th className="py-2.5 pr-2">Total (ZAR)</th>
                  <th className="py-2.5 pr-2">Status</th>
                  <th className="py-2.5">Action</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr
                    key={order.reference}
                    className={`mevo-row ${selectedOrder?.reference === order.reference ? 'bg-violet-500/10' : ''}`}
                  >
                    <td className="py-3 pr-2 font-bold">{order.reference}</td>
                    <td className="py-3 pr-2">
                      <div className="font-semibold">{order.customerName}</div>
                      <div className="text-[11px] mevo-muted">{order.customerEmail}</div>
                    </td>
                    <td className="py-3 pr-2 uppercase">{order.paymentMethod}</td>
                    <td className="py-3 pr-2 font-bold">{formatAdminZAR(order.totalCents)}</td>
                    <td className="py-3 pr-2">
                      <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-violet-500/15 text-violet-400">
                        {order.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3">
                      <button
                        type="button"
                        onClick={() => selectOrderForEdit(order)}
                        className="mevo-button rounded-lg px-2.5 py-1 text-[11px] font-bold hover:border-violet-500"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="mevo-panel rounded-2xl p-4 sm:p-5 xl:col-span-5">
          {!selectedOrder ? (
            <div className="py-10 text-center text-xs mevo-muted">Select an order row to manage fulfilment.</div>
          ) : (
            <form onSubmit={handleSaveOrder} className="space-y-4">
              <div className="flex items-start justify-between border-b pb-3" style={{ borderColor: 'var(--line)' }}>
                <div>
                  <h3 className="font-extrabold text-base">{selectedOrder.reference}</h3>
                  <p className="text-xs mevo-muted">
                    {selectedOrder.customerName} · {selectedOrder.shippingAddress?.city}, {selectedOrder.shippingAddress?.province}
                  </p>
                </div>
                <span className="rounded-full px-3 py-1 text-xs font-bold bg-emerald-500/15 text-emerald-400">
                  {selectedOrder.status.replace(/_/g, ' ')}
                </span>
              </div>

              <div className="rounded-xl p-3 text-xs space-y-1.5" style={{ background: 'var(--soft)' }}>
                <div className="font-bold">Line Items ({selectedOrder.items.length})</div>
                {selectedOrder.items.map((it, idx) => (
                  <div key={`${it.sku}-${idx}`} className="flex justify-between gap-2">
                    <span className="truncate">
                      {it.quantity}× {it.name} ({it.sku})
                    </span>
                    <span className="font-semibold shrink-0">{formatAdminZAR(it.totalCents)}</span>
                  </div>
                ))}
                <div className="border-t pt-1.5 mt-1.5 flex justify-between font-bold" style={{ borderColor: 'var(--line)' }}>
                  <span>Total (incl. 15% VAT {formatAdminZAR(selectedOrder.taxCents)})</span>
                  <span>{formatAdminZAR(selectedOrder.totalCents)}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="order-next-status">
                  Transition Order Status
                </label>
                <select
                  id="order-next-status"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-xs font-semibold outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                >
                  <option value="KEEP">Keep Current ({selectedOrder.status})</option>
                  {allowedTransitions.map((st) => (
                    <option key={st} value={st}>
                      Move to {st.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1" htmlFor="order-courier">
                    Courier Partner
                  </label>
                  <input
                    id="order-courier"
                    value={courierName}
                    onChange={(e) => setCourierName(e.target.value)}
                    placeholder="RAM Hand-to-Hand / TCG"
                    className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1" htmlFor="order-waybill">
                    Waybill / Tracking #
                  </label>
                  <input
                    id="order-waybill"
                    value={trackingNumber}
                    onChange={(e) => setTrackingNumber(e.target.value)}
                    placeholder="RAM-EXP-91044"
                    className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="order-tracking-url">
                  Courier Tracking URL
                </label>
                <input
                  id="order-tracking-url"
                  value={trackingUrl}
                  onChange={(e) => setTrackingUrl(e.target.value)}
                  placeholder="https://track.ram.co.za/..."
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="order-note">
                  Fulfilment Audit Note
                </label>
                <input
                  id="order-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Dispatched from Sandton Depot..."
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl py-2.5 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Truck size={15} />
                {saving ? 'Updating Order...' : 'Save Order & Dispatch Update'}
              </button>

              <div className="space-y-1.5 pt-2 border-t text-[11px]" style={{ borderColor: 'var(--line)' }}>
                <div className="font-bold mevo-muted">Timeline History</div>
                {[...selectedOrder.statusHistory].reverse().slice(0, 4).map((h, i) => (
                  <div key={i} className="flex justify-between gap-2">
                    <span className="truncate">
                      <b>{h.status}</b> · {h.note}
                    </span>
                    <span className="mevo-muted shrink-0">{h.updatedBy}</span>
                  </div>
                ))}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function ProductsPanel({
  initialCreateOpen,
  initialSelectedProductId,
  onNotify,
  onOverviewChanged,
}: {
  initialCreateOpen?: boolean;
  initialSelectedProductId?: string;
  onNotify: (msg: string) => void;
  onOverviewChanged: () => void;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [showCreate, setShowCreate] = useState(Boolean(initialCreateOpen));
  const [selectedProductId, setSelectedProductId] = useState<string | null>(initialSelectedProductId || null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const defaultCategory = CATEGORIES_DATA[0]?.dbCategory || 'Computers & Laptops';
  const [newName, setNewName] = useState('');
  const [newSku, setNewSku] = useState('');
  const [newBrand, setNewBrand] = useState('Mevo Tech');
  const [newCategory, setNewCategory] = useState(defaultCategory);
  const [newSubCategory, setNewSubCategory] = useState(
    () => getSubCategoriesForCategory(defaultCategory)[0] || ''
  );
  const [newPriceRands, setNewPriceRands] = useState('14999');
  const [newStockQty, setNewStockQty] = useState('12');
  const [newTagline, setNewTagline] = useState('');

  const [editPriceRands, setEditPriceRands] = useState('');
  const [editPromoRands, setEditPromoRands] = useState('');
  const [editSlot, setEditSlot] = useState<ProductPlacementSlot>('standard');
  const [editFeatured, setEditFeatured] = useState(false);

  const loadProducts = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api.getAdminProducts();
      setProducts(list);
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch catalog');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  useEffect(() => {
    if (initialCreateOpen) setShowCreate(true);
  }, [initialCreateOpen]);

  useEffect(() => {
    if (initialSelectedProductId) setSelectedProductId(initialSelectedProductId);
  }, [initialSelectedProductId]);

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const priceCents = Math.round(Number(newPriceRands) * 100);
    if (!Number.isFinite(priceCents) || priceCents <= 0) {
      setError('Enter a valid price in Rands.');
      return;
    }
    try {
      const created = await api.createAdminProduct({
        name: newName,
        sku: newSku,
        brand: newBrand,
        category: newCategory,
        subCategory: newSubCategory || undefined,
        tagline: newTagline,
        priceCents,
        onHandQuantity: Number(newStockQty) || 0,
      });
      setProducts((prev) => [created, ...prev]);
      setNewName('');
      setNewSku('');
      setNewTagline('');
      setShowCreate(false);
      onNotify(`Created SKU ${created.sku} (${created.name}).`);
      onOverviewChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to create product');
    }
  };

  const openEdit = (p: Product) => {
    setEditingId(p.id);
    setEditPriceRands((p.priceCents / 100).toFixed(2));
    setEditPromoRands(p.promotionalPriceCents ? (p.promotionalPriceCents / 100).toFixed(2) : '');
    setEditSlot(p.placementSlot || 'standard');
    setEditFeatured(Boolean(p.isFeatured));
  };

  const handleSaveEdit = async (productId: string) => {
    setError('');
    const priceCents = Math.round(Number(editPriceRands) * 100);
    const promoCents = editPromoRands.trim() ? Math.round(Number(editPromoRands) * 100) : null;
    try {
      const updated = await api.updateAdminProduct(productId, {
        priceCents,
        promotionalPriceCents: promoCents,
        placementSlot: editSlot,
        isFeatured: editFeatured,
      });
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setEditingId(null);
      onNotify(`Saved pricing & merchandising for ${updated.name}.`);
      onOverviewChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to update product');
    }
  };

  const handleToggleActive = async (p: Product) => {
    try {
      const updated = await api.updateAdminProduct(p.id, { isActive: !p.isActive });
      setProducts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      onNotify(`${updated.name} is now ${updated.isActive ? 'visible on storefront' : 'hidden (draft)'}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to toggle visibility');
    }
  };

  const visible = products.filter((p) => {
    const matchesCategory =
      categoryFilter === 'ALL' ||
      canonicalizeCategory(p.category).toLowerCase() === categoryFilter.toLowerCase();
    const matchesSearch = `${p.name} ${p.sku} ${p.brand} ${p.category} ${p.subCategory || ''}`
      .toLowerCase()
      .includes(search.trim().toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const selectedProduct = selectedProductId
    ? products.find((p) => p.id === selectedProductId) || null
    : null;

  if (selectedProduct) {
    return (
      <AdminProductDetailView
        product={selectedProduct}
        onBack={() => setSelectedProductId(null)}
        onProductUpdated={(updated) => {
          setProducts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        }}
        onProductDuplicated={(duplicated) => {
          setProducts((prev) => [duplicated, ...prev]);
          setSelectedProductId(duplicated.id);
        }}
        onNotify={onNotify}
        onOverviewChanged={onOverviewChanged}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <Package className="text-fuchsia-500" size={22} />
            Product Catalog & Merchandising ({products.length})
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            Add hardware SKUs, set ZAR promotional pricing, and assign storefront hero/trending slots.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKUs or brands..."
            aria-label="Search products"
            className="rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter products by category"
            className="rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          >
            <option value="ALL">All Categories ({CATEGORIES_DATA.length})</option>
            {CATEGORIES_DATA.map((cat) => (
              <option key={cat.id} value={cat.dbCategory}>
                {cat.dbCategory}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 inline-flex items-center gap-1.5"
          >
            <Plus size={14} />
            {showCreate ? 'Close Form' : 'Add Product'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreateProduct} className="mevo-panel rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1" htmlFor="prod-name">Product Name</label>
            <input
              id="prod-name"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Mevo Titan RTX Workstation"
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="prod-sku">SKU</label>
            <input
              id="prod-sku"
              required
              value={newSku}
              onChange={(e) => setNewSku(e.target.value)}
              placeholder="MEV-WS-901"
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none uppercase"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="prod-brand">Brand</label>
            <input
              id="prod-brand"
              required
              value={newBrand}
              onChange={(e) => setNewBrand(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="prod-cat">Category</label>
            <select
              id="prod-cat"
              value={newCategory}
              onChange={(e) => {
                const nextCat = e.target.value;
                setNewCategory(nextCat);
                const subs = getSubCategoriesForCategory(nextCat);
                setNewSubCategory(subs[0] || '');
              }}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              {CATEGORIES_DATA.map((cat) => (
                <option key={cat.id} value={cat.dbCategory}>
                  {cat.dbCategory}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="prod-subcat">Sub-category</label>
            <select
              id="prod-subcat"
              value={newSubCategory}
              onChange={(e) => setNewSubCategory(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              {getSubCategoriesForCategory(newCategory).map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="prod-price">Retail Price (ZAR R)</label>
            <input
              id="prod-price"
              type="number"
              min="1"
              step="0.01"
              required
              value={newPriceRands}
              onChange={(e) => setNewPriceRands(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="prod-qty">Opening Stock Qty</label>
            <input
              id="prod-qty"
              type="number"
              min="0"
              required
              value={newStockQty}
              onChange={(e) => setNewStockQty(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="prod-tag">Tagline</label>
            <input
              id="prod-tag"
              value={newTagline}
              onChange={(e) => setNewTagline(e.target.value)}
              placeholder="High-performance local depot SKU"
              className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="mevo-button rounded-xl px-4 py-2 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl px-5 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600"
            >
              Create Product in Catalog
            </button>
          </div>
        </form>
      )}

      <div className="mevo-panel rounded-2xl p-4 overflow-x-auto">
        {loading ? (
          <div className="py-8 text-center text-xs mevo-muted">Loading catalog...</div>
        ) : (
          <table className="w-full text-xs text-left min-w-[700px]">
            <thead>
              <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                <th className="py-2.5 pr-2">SKU / Name</th>
                <th className="py-2.5 pr-2">Category</th>
                <th className="py-2.5 pr-2">Retail / Promo</th>
                <th className="py-2.5 pr-2">Stock</th>
                <th className="py-2.5 pr-2">Slot</th>
                <th className="py-2.5 pr-2">Status</th>
                <th className="py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => {
                const isEditing = editingId === p.id;
                const avail = Math.max(0, p.onHandQuantity - p.reservedQuantity);
                return (
                  <tr
                    key={p.id}
                    className="mevo-row hover:bg-violet-500/5 transition-colors"
                  >
                    <td className="py-3 pr-2">
                      <button
                        type="button"
                        onClick={() => setSelectedProductId(p.id)}
                        className="flex items-center gap-2.5 text-left group"
                      >
                        <img
                          src={p.primaryImage}
                          alt={p.name}
                          className="w-9 h-9 rounded-lg object-cover border shrink-0"
                          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                        />
                        <div>
                          <div className="font-bold group-hover:text-violet-400 transition-colors">
                            {p.name}
                          </div>
                          <div className="text-[11px] mevo-muted">{p.sku} · {p.brand}</div>
                        </div>
                      </button>
                    </td>
                    <td className="py-3 pr-2">{p.category}</td>
                    <td className="py-3 pr-2">
                      {isEditing ? (
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            step="0.01"
                            value={editPriceRands}
                            onChange={(e) => setEditPriceRands(e.target.value)}
                            aria-label="Edit price Rands"
                            className="w-24 rounded-lg border px-2 py-1 text-xs"
                            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Promo"
                            value={editPromoRands}
                            onChange={(e) => setEditPromoRands(e.target.value)}
                            aria-label="Edit promo Rands"
                            className="w-24 rounded-lg border px-2 py-1 text-xs"
                            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                          />
                        </div>
                      ) : (
                        <div>
                          <b>{formatAdminZAR(p.priceCents)}</b>
                          {p.promotionalPriceCents && (
                            <span className="ml-1.5 text-emerald-400 font-semibold">
                              Promo {formatAdminZAR(p.promotionalPriceCents)}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-2">
                      <span className={avail <= p.lowStockThreshold ? 'text-amber-400 font-bold' : ''}>
                        {avail} avail ({p.onHandQuantity} on hand)
                      </span>
                    </td>
                    <td className="py-3 pr-2">
                      {isEditing ? (
                        <div className="flex items-center gap-2">
                          <select
                            value={editSlot}
                            onChange={(e) => setEditSlot(e.target.value as ProductPlacementSlot)}
                            className="rounded-lg border px-2 py-1 text-xs"
                            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                          >
                            <option value="standard">standard</option>
                            <option value="hero_spotlight">hero_spotlight</option>
                            <option value="deals_of_the_day">deals_of_the_day</option>
                            <option value="trending_now">trending_now</option>
                            <option value="category_lead">category_lead</option>
                          </select>
                          <label className="flex items-center gap-1 text-[11px]">
                            <input
                              type="checkbox"
                              checked={editFeatured}
                              onChange={(e) => setEditFeatured(e.target.checked)}
                            />
                            Featured
                          </label>
                        </div>
                      ) : (
                        <span className="mevo-muted">{p.placementSlot || 'standard'}</span>
                      )}
                    </td>
                    <td className="py-3 pr-2">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(p)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          p.isActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {p.isActive ? 'Active' : 'Draft'}
                      </button>
                    </td>
                    <td className="py-3">
                      {isEditing ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(p.id)}
                            className="rounded-lg px-2.5 py-1 text-[11px] font-bold bg-violet-600 text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="mevo-button rounded-lg px-2 py-1 text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedProductId(p.id)}
                            className="rounded-lg px-2.5 py-1 text-[11px] font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600"
                          >
                            Open SKU
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="mevo-button rounded-lg px-2.5 py-1 text-[11px] font-bold"
                          >
                            Quick Edit
                          </button>
                        </div>
                      )}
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

export function InventoryPanel({
  onNotify,
  onOverviewChanged,
}: {
  onNotify: (msg: string) => void;
  onOverviewChanged: () => void;
}) {
  const [data, setData] = useState<{
    products: Product[];
    movements: StockMovement[];
    reservations: StockReservation[];
    lowStockCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedProductId, setSelectedProductId] = useState('');
  const [movementType, setMovementType] = useState<'RECEIPT' | 'ADJUSTMENT' | 'RETURN' | 'DAMAGE'>('RECEIPT');
  const [qtyDelta, setQtyDelta] = useState('5');
  const [reason, setReason] = useState('Sandton supplier shipment received');
  const [saving, setSaving] = useState(false);

  const loadInventory = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getAdminInventory();
      setData(res);
      if (!selectedProductId && res.products.length > 0) {
        setSelectedProductId(res.products[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load warehouse inventory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInventory();
  }, []);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductId) return;
    setSaving(true);
    setError('');
    try {
      const rawDelta = Number(qtyDelta);
      const signedDelta =
        movementType === 'DAMAGE' && rawDelta > 0 ? -Math.abs(rawDelta) : rawDelta;
      const res = await api.adjustAdminInventoryStock(selectedProductId, {
        quantityChange: signedDelta,
        type: movementType,
        reason,
      });
      onNotify(
        `Adjusted ${res.product.sku}: ${res.movement.previousOnHand} → ${res.movement.newOnHand} units.`
      );
      await loadInventory();
      onOverviewChanged();
    } catch (err: any) {
      setError(err?.message || 'Stock adjustment failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="mevo-panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold flex items-center gap-2.5">
            <Boxes className="text-fuchsia-500" size={22} />
            Sandton Depot Inventory & Movements
          </h2>
          <p className="text-xs mevo-muted mt-0.5">
            {data
              ? `${data.products.length} tracked SKUs · ${data.lowStockCount} at or below low-stock threshold`
              : 'Real-time depot inventory ledger'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadInventory}
          className="mevo-button rounded-xl px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5"
        >
          <RefreshCw size={13} />
          Refresh Stock
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      <form onSubmit={handleAdjust} className="mevo-panel rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <div className="lg:col-span-2">
          <label className="block text-xs font-semibold mb-1" htmlFor="inv-prod">Select Product SKU</label>
          <select
            id="inv-prod"
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          >
            {data?.products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} · {p.name} (On Hand: {p.onHandQuantity}, Reserved: {p.reservedQuantity})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1" htmlFor="inv-type">Movement Type</label>
          <select
            id="inv-type"
            value={movementType}
            onChange={(e) => setMovementType(e.target.value as any)}
            className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          >
            <option value="RECEIPT">Supplier Receipt (+)</option>
            <option value="ADJUSTMENT">Audit Adjustment (+/-)</option>
            <option value="RETURN">Customer Return (+)</option>
            <option value="DAMAGE">Damaged Write-Off (-)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1" htmlFor="inv-qty">Quantity Delta</label>
          <input
            id="inv-qty"
            type="number"
            required
            value={qtyDelta}
            onChange={(e) => setQtyDelta(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          />
        </div>
        <button
          type="submit"
          disabled={saving || !selectedProductId}
          className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 disabled:opacity-60"
        >
          {saving ? 'Applying...' : 'Apply Adjustment'}
        </button>
        <div className="sm:col-span-2 lg:col-span-5">
          <label className="block text-xs font-semibold mb-1" htmlFor="inv-reason">Audit Reason</label>
          <input
            id="inv-reason"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          />
        </div>
      </form>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="mevo-panel rounded-2xl p-4 overflow-x-auto">
          <h3 className="font-extrabold text-sm mb-3">Stock Availability by SKU</h3>
          {loading ? (
            <div className="py-6 text-xs mevo-muted text-center">Loading stock...</div>
          ) : (
            <table className="w-full text-xs text-left min-w-[420px]">
              <thead>
                <tr className="mevo-muted border-b" style={{ borderColor: 'var(--line)' }}>
                  <th className="py-2 pr-2">SKU</th>
                  <th className="py-2 pr-2">On Hand</th>
                  <th className="py-2 pr-2">Reserved</th>
                  <th className="py-2">Available</th>
                </tr>
              </thead>
              <tbody>
                {data?.products.map((p) => {
                  const avail = Math.max(0, p.onHandQuantity - p.reservedQuantity);
                  return (
                    <tr key={p.id} className="mevo-row">
                      <td className="py-2.5 pr-2">
                        <b>{p.name}</b>
                        <div className="text-[10px] mevo-muted">{p.sku}</div>
                      </td>
                      <td className="py-2.5 pr-2">{p.onHandQuantity}</td>
                      <td className="py-2.5 pr-2">{p.reservedQuantity}</td>
                      <td className={`py-2.5 font-bold ${avail <= p.lowStockThreshold ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {avail}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="mevo-panel rounded-2xl p-4 overflow-x-auto">
          <h3 className="font-extrabold text-sm mb-3">Recent Stock Movements & Checkout Holds</h3>
          <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1 text-xs">
            {data?.movements.slice(0, 15).map((m) => (
              <div key={m.id} className="rounded-xl p-2.5 border flex justify-between gap-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                <div className="min-w-0">
                  <div className="font-bold truncate">
                    {m.type} · {m.sku} ({m.quantityChange > 0 ? `+${m.quantityChange}` : m.quantityChange})
                  </div>
                  <div className="text-[11px] mevo-muted truncate">{m.reason}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-semibold">
                    {m.previousOnHand} → {m.newOnHand}
                  </div>
                  <div className="text-[10px] mevo-muted">{m.performedBy}</div>
                </div>
              </div>
            ))}
            {(!data || data.movements.length === 0) && (
              <div className="py-6 text-center mevo-muted">No stock movements logged yet.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
