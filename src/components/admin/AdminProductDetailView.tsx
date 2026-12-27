import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Battery,
  Check,
  ChevronDown,
  Copy,
  CopyPlus,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  Headphones,
  Layers,
  Maximize2,
  Monitor,
  PackageCheck,
  PackagePlus,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../../services/api';
import {
  Product,
  ProductPlacementSlot,
  ProductSpecification,
  ProductVariant,
} from '../../types';
import { formatAdminZAR } from '../../utils/adminMetrics';
import {
  CATEGORIES_DATA,
  canonicalizeCategory,
  getSubCategoriesForCategory,
} from '../../data/categories';

interface AdminProductDetailViewProps {
  product: Product;
  onBack: () => void;
  onProductUpdated: (updated: Product) => void;
  onProductDuplicated: (duplicated: Product) => void;
  onNotify: (msg: string) => void;
  onOverviewChanged: () => void;
}

const SWATCH_PALETTE = [
  '#18181b',
  '#cbd5e1',
  '#334155',
  '#6366f1',
  '#0ea5e9',
  '#10b981',
  '#f43f5e',
];

function getVariantSwatchColor(title: string, idx: number): string {
  const lower = title.toLowerCase();
  if (lower.includes('black') || lower.includes('midnight') || lower.includes('obsidian') || lower.includes('graphite')) {
    return '#18181b';
  }
  if (lower.includes('silver') || lower.includes('starlight') || lower.includes('white') || lower.includes('titanium')) {
    return '#cbd5e1';
  }
  if (lower.includes('green') || lower.includes('forest') || lower.includes('emerald')) {
    return '#10b981';
  }
  if (lower.includes('rose') || lower.includes('pink') || lower.includes('gold')) {
    return '#e5a9a9';
  }
  if (lower.includes('blue') || lower.includes('cobalt') || lower.includes('navy')) {
    return '#3b82f6';
  }
  if (lower.includes('purple') || lower.includes('violet')) {
    return '#8b5cf6';
  }
  return SWATCH_PALETTE[idx % SWATCH_PALETTE.length];
}

function getSpecIcon(spec: ProductSpecification) {
  const haystack = `${spec.group} ${spec.name} ${spec.value}`.toLowerCase();
  if (haystack.includes('cpu') || haystack.includes('processor') || haystack.includes('chip') || haystack.includes('gpu')) {
    return Cpu;
  }
  if (haystack.includes('display') || haystack.includes('panel') || haystack.includes('screen') || haystack.includes('resolution') || haystack.includes('refresh')) {
    return Monitor;
  }
  if (haystack.includes('ram') || haystack.includes('ssd') || haystack.includes('storage') || haystack.includes('memory')) {
    return HardDrive;
  }
  if (haystack.includes('battery') || haystack.includes('power') || haystack.includes('charging') || haystack.includes('psu')) {
    return Battery;
  }
  if (haystack.includes('audio') || haystack.includes('driver') || haystack.includes('noise') || haystack.includes('anc') || haystack.includes('acoustic')) {
    return Headphones;
  }
  if (haystack.includes('wireless') || haystack.includes('bluetooth') || haystack.includes('wifi') || haystack.includes('connectivity') || haystack.includes('ports') || haystack.includes('i/o')) {
    return Wifi;
  }
  if (haystack.includes('warranty') || haystack.includes('water') || haystack.includes('protection')) {
    return ShieldCheck;
  }
  return Zap;
}

function formatDateShort(iso?: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatWarrantyLabel(months: number): string {
  if (!months || months <= 0) return 'Standard DOA cover';
  if (months % 12 === 0) {
    const years = months / 12;
    return `${years} year${years > 1 ? 's' : ''} SA warranty`;
  }
  return `${months} months warranty`;
}

export function AdminProductDetailView({
  product,
  onBack,
  onProductUpdated,
  onProductDuplicated,
  onNotify,
  onOverviewChanged,
}: AdminProductDetailViewProps) {
  const galleryImages = useMemo(() => {
    const merged = [product.primaryImage, ...(product.images || [])].filter(
      (img): img is string => typeof img === 'string' && img.trim().length > 0
    );
    return Array.from(new Set(merged));
  }, [product]);

  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    product.variants.length > 0 ? product.variants[0].id : null
  );
  const [copiedSku, setCopiedSku] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Restock modal state
  const [restockOpen, setRestockOpen] = useState(false);
  const [restockVariantId, setRestockVariantId] = useState<string>('');
  const [restockType, setRestockType] = useState<'RECEIPT' | 'ADJUSTMENT' | 'RETURN' | 'DAMAGE'>('RECEIPT');
  const [restockQty, setRestockQty] = useState('10');
  const [restockReason, setRestockReason] = useState('Sandton supplier replenishment received');
  const [restockSubmitting, setRestockSubmitting] = useState(false);

  // Edit SKU mode state
  const [editMode, setEditMode] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [actionError, setActionError] = useState('');

  const [formName, setFormName] = useState(product.name);
  const [formSku, setFormSku] = useState(product.sku);
  const [formBrand, setFormBrand] = useState(product.brand);
  const [formCategory, setFormCategory] = useState(product.category);
  const [formSubCategory, setFormSubCategory] = useState(product.subCategory || '');
  const [formTagline, setFormTagline] = useState(product.tagline);
  const [formDescription, setFormDescription] = useState(product.description);
  const [formPriceRands, setFormPriceRands] = useState((product.priceCents / 100).toFixed(2));
  const [formPromoRands, setFormPromoRands] = useState(
    product.promotionalPriceCents ? (product.promotionalPriceCents / 100).toFixed(2) : ''
  );
  const [formCostRands, setFormCostRands] = useState((product.costPriceCents / 100).toFixed(2));
  const [formLowStockThreshold, setFormLowStockThreshold] = useState(String(product.lowStockThreshold));
  const [formWarrantyMonths, setFormWarrantyMonths] = useState(String(product.warrantyPeriodMonths || 24));
  const [formSlot, setFormSlot] = useState<ProductPlacementSlot>(product.placementSlot || 'standard');
  const [formIsActive, setFormIsActive] = useState(product.isActive);
  const [formIsFeatured, setFormIsFeatured] = useState(Boolean(product.isFeatured));
  const [formIsNewArrival, setFormIsNewArrival] = useState(Boolean(product.isNewArrival));
  const [formImages, setFormImages] = useState<string[]>(galleryImages);
  const [newImageUrl, setNewImageUrl] = useState('');
  const [formSpecs, setFormSpecs] = useState<ProductSpecification[]>(product.specifications || []);
  const [formVariants, setFormVariants] = useState<ProductVariant[]>(product.variants || []);

  // Sync local state whenever product prop changes (e.g., after Duplicate or server update)
  useEffect(() => {
    setSelectedImageIndex(0);
    setSelectedVariantId(product.variants.length > 0 ? product.variants[0].id : null);
    setFormName(product.name);
    setFormSku(product.sku);
    setFormBrand(product.brand);
    setFormCategory(product.category);
    setFormSubCategory(product.subCategory || '');
    setFormTagline(product.tagline);
    setFormDescription(product.description);
    setFormPriceRands((product.priceCents / 100).toFixed(2));
    setFormPromoRands(product.promotionalPriceCents ? (product.promotionalPriceCents / 100).toFixed(2) : '');
    setFormCostRands((product.costPriceCents / 100).toFixed(2));
    setFormLowStockThreshold(String(product.lowStockThreshold));
    setFormWarrantyMonths(String(product.warrantyPeriodMonths || 24));
    setFormSlot(product.placementSlot || 'standard');
    setFormIsActive(product.isActive);
    setFormIsFeatured(Boolean(product.isFeatured));
    setFormIsNewArrival(Boolean(product.isNewArrival));
    setFormImages(
      Array.from(new Set([product.primaryImage, ...(product.images || [])].filter(Boolean)))
    );
    setFormSpecs(product.specifications.map((s) => ({ ...s })));
    setFormVariants(product.variants.map((v) => ({ ...v })));
    setActionError('');
  }, [product]);

  const activeVariant = useMemo(
    () => product.variants.find((v) => v.id === selectedVariantId) || null,
    [product.variants, selectedVariantId]
  );

  const activeImage = galleryImages[selectedImageIndex] || product.primaryImage;
  const visibleThumbs = galleryImages.slice(0, 4);
  const extraImagesCount = Math.max(0, galleryImages.length - 4);

  // Stock calculations
  const totalAvailableUnits = Math.max(0, product.onHandQuantity - product.reservedQuantity);
  const displayedStockUnits = activeVariant
    ? Math.max(0, activeVariant.onHandQuantity - activeVariant.reservedQuantity)
    : totalAvailableUnits;
  const displayedSku = activeVariant?.sku || product.sku;

  // Pricing display
  const rawVariantPrice = activeVariant?.priceCents;
  const isBaseVariantPromoAlias =
    activeVariant &&
    product.promotionalPriceCents &&
    rawVariantPrice === product.promotionalPriceCents &&
    product.priceCents > product.promotionalPriceCents;

  const baseComparePriceCents = isBaseVariantPromoAlias
    ? product.priceCents
    : rawVariantPrice || product.priceCents;

  const activePromoCents = activeVariant
    ? activeVariant.promotionalPriceCents ||
      (isBaseVariantPromoAlias
        ? product.promotionalPriceCents
        : product.promotionalPriceCents && product.promotionalPriceCents < baseComparePriceCents
        ? Math.min(product.promotionalPriceCents, baseComparePriceCents)
        : undefined)
    : product.promotionalPriceCents;

  const hasDiscount = Boolean(activePromoCents && activePromoCents > 0 && activePromoCents < baseComparePriceCents);
  const displayPriceCents = hasDiscount && activePromoCents ? activePromoCents : baseComparePriceCents;
  const discountPercent = hasDiscount
    ? Math.round(((baseComparePriceCents - displayPriceCents) / baseComparePriceCents) * 100)
    : 0;

  const handleCopySku = async () => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(displayedSku);
      }
      setCopiedSku(true);
      onNotify(`Copied SKU ${displayedSku} to clipboard.`);
      setTimeout(() => setCopiedSku(false), 1800);
    } catch {
      onNotify(`SKU: ${displayedSku}`);
    }
  };

  const openRestockFor = (variantId?: string) => {
    setActionError('');
    setRestockVariantId(variantId || (product.variants.length > 0 ? selectedVariantId || product.variants[0].id : ''));
    setRestockType('RECEIPT');
    setRestockQty('10');
    setRestockReason('Sandton supplier replenishment received');
    setRestockOpen(true);
  };

  const handleRestockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    const numericQty = Number(restockQty);
    if (!Number.isFinite(numericQty) || numericQty === 0) {
      setActionError('Enter a non-zero restock quantity.');
      return;
    }
    setRestockSubmitting(true);
    try {
      const signedDelta =
        restockType === 'DAMAGE' && numericQty > 0 ? -Math.abs(numericQty) : Math.round(numericQty);
      const res = await api.adjustAdminInventoryStock(product.id, {
        variantId: restockVariantId || undefined,
        quantityChange: signedDelta,
        type: restockType,
        reason: restockReason.trim() || 'Depot inventory replenishment',
      });
      onProductUpdated(res.product);
      onOverviewChanged();
      setRestockOpen(false);
      onNotify(
        `Updated stock for ${res.movement.sku}: ${res.movement.previousOnHand} → ${res.movement.newOnHand} units.`
      );
    } catch (err: any) {
      setActionError(err?.message || 'Stock adjustment failed');
    } finally {
      setRestockSubmitting(false);
    }
  };

  const handleDuplicate = async () => {
    setActionError('');
    setDuplicating(true);
    try {
      const cloned = await api.duplicateAdminProduct(product.id);
      onProductDuplicated(cloned);
      onOverviewChanged();
      onNotify(`Duplicated SKU "${cloned.name}" (${cloned.sku}) as Draft.`);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to duplicate SKU');
    } finally {
      setDuplicating(false);
    }
  };

  const handleQuickToggleActive = async () => {
    setMoreMenuOpen(false);
    setActionError('');
    try {
      const updated = await api.updateAdminProduct(product.id, { isActive: !product.isActive });
      onProductUpdated(updated);
      onOverviewChanged();
      onNotify(`${updated.name} is now ${updated.isActive ? 'Active on storefront' : 'hidden (Draft)'}.`);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to toggle active status');
    }
  };

  const handleQuickToggleFeatured = async () => {
    setMoreMenuOpen(false);
    setActionError('');
    try {
      const updated = await api.updateAdminProduct(product.id, { isFeatured: !product.isFeatured });
      onProductUpdated(updated);
      onOverviewChanged();
      onNotify(`${updated.name} ${updated.isFeatured ? 'pinned as Featured' : 'removed from Featured'}.`);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to toggle featured flag');
    }
  };

  const handlePreviewStorefront = () => {
    setMoreMenuOpen(false);
    window.history.pushState({}, '', `/?product=${encodeURIComponent(product.slug)}#storefront`);
    window.location.hash = 'storefront';
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');

    const priceCents = Math.round(Number(formPriceRands) * 100);
    if (!Number.isFinite(priceCents) || priceCents <= 0) {
      setActionError('Retail price in ZAR must be greater than 0.');
      return;
    }

    const promoCents = formPromoRands.trim() ? Math.round(Number(formPromoRands) * 100) : null;
    if (promoCents !== null && (!Number.isFinite(promoCents) || promoCents <= 0)) {
      setActionError('Promotional price must be positive or left blank.');
      return;
    }

    const costCents = Math.round(Number(formCostRands) * 100);
    setSavingEdit(true);
    try {
      const updated = await api.updateAdminProduct(product.id, {
        name: formName.trim(),
        sku: formSku.trim().toUpperCase(),
        brand: formBrand.trim(),
        category: formCategory.trim(),
        subCategory: formSubCategory.trim(),
        tagline: formTagline.trim(),
        description: formDescription.trim(),
        priceCents,
        promotionalPriceCents: promoCents,
        costPriceCents: Number.isFinite(costCents) && costCents > 0 ? costCents : undefined,
        lowStockThreshold: Math.max(0, Number(formLowStockThreshold) || 0),
        warrantyPeriodMonths: Math.max(0, Number(formWarrantyMonths) || 0),
        placementSlot: formSlot,
        isActive: formIsActive,
        isFeatured: formIsFeatured,
        isNewArrival: formIsNewArrival,
        primaryImage: formImages[0] || product.primaryImage,
        images: formImages,
        specifications: formSpecs.filter((s) => s.name.trim() && s.value.trim()),
        variants: formVariants.filter((v) => v.title.trim() && v.sku.trim()),
      });
      onProductUpdated(updated);
      onOverviewChanged();
      setEditMode(false);
      onNotify(`Saved full SKU details for ${updated.name} (${updated.sku}).`);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to save SKU updates');
    } finally {
      setSavingEdit(false);
    }
  };

  // Helper rows for Inventory by variant (uses Base SKU row if variants array is empty)
  const variantInventoryRows = useMemo(() => {
    if (product.variants.length > 0) {
      return product.variants.map((v, idx) => ({
        id: v.id,
        isVariant: true,
        title: v.title,
        sku: v.sku,
        available: Math.max(0, v.onHandQuantity - v.reservedQuantity),
        onHand: v.onHandQuantity,
        swatchColor: getVariantSwatchColor(v.title, idx),
      }));
    }
    return [
      {
        id: product.id,
        isVariant: false,
        title: 'Standard SKU',
        sku: product.sku,
        available: totalAvailableUnits,
        onHand: product.onHandQuantity,
        swatchColor: '#6366f1',
      },
    ];
  }, [product, totalAvailableUnits]);

  const maxStockForBar = Math.max(
    12,
    ...variantInventoryRows.map((row) => Math.max(row.onHand, row.available))
  );

  // Derive concise icon-led key features list
  const keyFeatureItems = useMemo(() => {
    const items = product.specifications.slice(0, 8).map((spec) => ({
      icon: getSpecIcon(spec),
      label: spec.value,
      hint: spec.name,
    }));
    if (items.length < 4 && product.warrantyPeriodMonths > 0) {
      items.push({
        icon: ShieldCheck,
        label: formatWarrantyLabel(product.warrantyPeriodMonths),
        hint: 'Warranty',
      });
    }
    return items;
  }, [product.specifications, product.warrantyPeriodMonths]);

  return (
    <div className="space-y-5" data-testid="admin-product-detail-view">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="mevo-button rounded-xl px-3.5 py-2 text-xs font-bold inline-flex items-center gap-2 hover:border-violet-400 transition"
          >
            <ArrowLeft size={14} />
            Back to products
          </button>
          <div className="text-xs mevo-muted hidden sm:flex items-center gap-1.5">
            <span>Products</span>
            <span>/</span>
            <span className="font-semibold" style={{ color: 'var(--ink)' }}>
              {product.name}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 relative">
          <button
            type="button"
            onClick={() => {
              setActionError('');
              setEditMode((v) => !v);
            }}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold inline-flex items-center gap-1.5 transition ${
              editMode
                ? 'bg-gradient-to-r from-violet-700 to-blue-600 text-white shadow-lg shadow-violet-600/25'
                : 'mevo-button hover:border-violet-400'
            }`}
          >
            <Pencil size={13} />
            {editMode ? 'Close Editor' : 'Edit product'}
          </button>

          <button
            type="button"
            onClick={handleDuplicate}
            disabled={duplicating}
            className="mevo-button rounded-xl px-3.5 py-2 text-xs font-bold inline-flex items-center gap-1.5 hover:border-violet-400 transition disabled:opacity-50"
          >
            <CopyPlus size={13} />
            {duplicating ? 'Duplicating...' : 'Duplicate'}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              className="mevo-button rounded-xl px-3.5 py-2 text-xs font-bold inline-flex items-center gap-1.5 hover:border-violet-400 transition"
            >
              More actions
              <ChevronDown size={13} />
            </button>
            {moreMenuOpen && (
              <div
                className="mevo-panel absolute right-0 mt-2 w-56 rounded-xl p-1.5 z-30 shadow-xl"
                onMouseLeave={() => setMoreMenuOpen(false)}
              >
                <button
                  type="button"
                  onClick={handleQuickToggleActive}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-violet-500/10 text-left"
                >
                  {product.isActive ? <EyeOff size={13} className="text-amber-400" /> : <Eye size={13} className="text-emerald-400" />}
                  {product.isActive ? 'Move to Draft (Hide)' : 'Publish as Active'}
                </button>
                <button
                  type="button"
                  onClick={handleQuickToggleFeatured}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-violet-500/10 text-left"
                >
                  <Sparkles size={13} className="text-violet-400" />
                  {product.isFeatured ? 'Remove Featured Flag' : 'Mark as Featured'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleCopySku();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-violet-500/10 text-left"
                >
                  <Copy size={13} />
                  Copy Active SKU ({displayedSku})
                </button>
                <button
                  type="button"
                  onClick={handlePreviewStorefront}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-violet-500/10 text-left"
                >
                  <ExternalLink size={13} className="text-sky-400" />
                  View Live Storefront
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400 font-medium">
          {actionError}
        </div>
      )}

      {/* Upper 2-Column Workspace: Gallery (Left) + Product Summary & Controls (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Product Gallery */}
        <div className="xl:col-span-6 mevo-panel rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
          <div
            className="relative flex-1 min-h-[290px] sm:min-h-[380px] rounded-xl border overflow-hidden flex items-center justify-center"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          >
            <img
              src={activeImage}
              alt={product.name}
              className="w-full h-full max-h-[420px] object-cover transition-all duration-300"
            />
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label="Expand product gallery"
              className="mevo-panel absolute bottom-3 right-3 w-9 h-9 rounded-full flex items-center justify-center hover:scale-105 transition"
            >
              <Maximize2 size={15} />
            </button>
          </div>

          {/* Right Vertical Thumbnail Strip */}
          <div className="flex sm:flex-col gap-2.5 sm:w-[76px] shrink-0 overflow-x-auto sm:overflow-visible">
            {visibleThumbs.map((imgUrl, idx) => {
              const selected = idx === selectedImageIndex;
              return (
                <button
                  key={`${imgUrl}-${idx}`}
                  type="button"
                  onClick={() => setSelectedImageIndex(idx)}
                  aria-label={`View gallery image ${idx + 1}`}
                  className={`w-16 h-16 sm:w-[74px] sm:h-[74px] shrink-0 rounded-xl overflow-hidden border transition ${
                    selected
                      ? 'border-2 border-violet-500 ring-2 ring-violet-500/25'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{
                    borderColor: selected ? undefined : 'var(--line)',
                    background: 'var(--soft)',
                  }}
                >
                  <img src={imgUrl} alt={`${product.name} thumbnail ${idx + 1}`} className="w-full h-full object-cover" />
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => (extraImagesCount > 0 ? setLightboxOpen(true) : setEditMode(true))}
              className="w-16 h-16 sm:w-[74px] sm:h-[74px] shrink-0 rounded-xl border flex flex-col items-center justify-center text-[11px] font-bold mevo-muted hover:border-violet-400 transition"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              {extraImagesCount > 0 ? (
                <>
                  <span>+{extraImagesCount}</span>
                  <span>more</span>
                </>
              ) : (
                <>
                  <Plus size={14} className="mb-0.5" />
                  <span>Media</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right: Product Summary & Controls */}
        <div className="xl:col-span-6 mevo-panel rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
          <div>
            {/* Status & Merchandising Badges */}
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                  product.isActive
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${product.isActive ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                {product.isActive ? 'Active' : 'Draft'}
              </span>

              {product.isFeatured && (
                <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold bg-violet-500/15 text-violet-400 border border-violet-500/30">
                  <Sparkles size={11} />
                  Featured
                </span>
              )}
              {product.placementSlot && product.placementSlot !== 'standard' && (
                <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold bg-sky-500/15 text-sky-400 border border-sky-500/30">
                  <Tag size={11} />
                  {product.placementSlot}
                </span>
              )}
            </div>

            {/* Product Title & Copy */}
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-3">
              {product.name}
            </h1>
            <p className="text-xs sm:text-sm mevo-muted leading-relaxed mt-2">
              {product.description || product.tagline}
            </p>

            {/* SKU / Category / Brand / Stock Level / Restock Strip */}
            <div
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-4 my-4 border-y"
              style={{ borderColor: 'var(--line)' }}
            >
              <div className="min-w-0">
                <div className="text-[11px] mevo-muted font-medium">SKU</div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="font-mono text-xs font-bold whitespace-nowrap" title={displayedSku}>
                    {displayedSku}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySku}
                    aria-label="Copy SKU"
                    className="mevo-muted hover:text-violet-400 shrink-0"
                  >
                    {copiedSku ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  </button>
                </div>
              </div>

              <div className="min-w-0 sm:border-l sm:pl-4" style={{ borderColor: 'var(--line)' }}>
                <div className="text-[11px] mevo-muted font-medium">Category</div>
                <div className="text-xs font-bold text-violet-400 whitespace-nowrap mt-0.5" title={product.category}>
                  {product.category}
                </div>
              </div>

              <div className="min-w-0 sm:border-l sm:pl-4" style={{ borderColor: 'var(--line)' }}>
                <div className="text-[11px] mevo-muted font-medium">Brand</div>
                <div className="text-xs font-bold whitespace-nowrap mt-0.5">{product.brand}</div>
              </div>

              <div className="min-w-0 sm:border-l sm:pl-4" style={{ borderColor: 'var(--line)' }}>
                <div className="text-[11px] mevo-muted font-medium">Stock level</div>
                <div
                  className={`text-xs font-extrabold whitespace-nowrap mt-0.5 ${
                    displayedStockUnits <= product.lowStockThreshold
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {displayedStockUnits} units
                </div>
              </div>

              <div className="w-full sm:w-auto sm:ml-auto">
                <button
                  type="button"
                  onClick={() => openRestockFor(activeVariant?.id)}
                  className="w-full sm:w-auto mevo-button rounded-xl px-4 py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:border-violet-400 transition"
                >
                  <PackagePlus size={14} className="text-violet-400" />
                  Restock
                </button>
              </div>
            </div>

            {/* Price Block */}
            <div>
              <div className="text-[11px] mevo-muted font-medium">Price</div>
              <div className="flex flex-wrap items-baseline gap-3 mt-1">
                <span className="text-3xl font-extrabold tracking-tight">
                  {formatAdminZAR(displayPriceCents)}
                </span>
                {hasDiscount && (
                  <>
                    <span className="text-sm mevo-muted line-through">
                      {formatAdminZAR(baseComparePriceCents)}
                    </span>
                    <span className="rounded-lg bg-emerald-500/20 border border-emerald-500/35 px-2.5 py-0.5 text-xs font-extrabold text-emerald-400">
                      {discountPercent}% OFF
                    </span>
                  </>
                )}
              </div>
              <div className="text-[11px] mevo-muted mt-1">
                Cost basis: {formatAdminZAR(product.costPriceCents)} · Depot margin:{' '}
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {displayPriceCents > 0
                    ? `${Math.max(0, Math.round(((displayPriceCents - product.costPriceCents) / displayPriceCents) * 100))}%`
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Variants Selector */}
          <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs mevo-muted font-semibold">
                Variants ({product.variants.length || 1})
              </span>
              {product.variants.length === 0 && (
                <button
                  type="button"
                  onClick={() => setEditMode(true)}
                  className="text-[11px] font-bold text-violet-400 hover:underline inline-flex items-center gap-1"
                >
                  <Plus size={11} />
                  Configure variants
                </button>
              )}
            </div>

            {product.variants.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {product.variants.map((variant, idx) => {
                  const selected = activeVariant?.id === variant.id;
                  const swatch = getVariantSwatchColor(variant.title, idx);
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariantId(variant.id)}
                      className={`rounded-xl border p-2.5 flex items-center gap-3 text-left transition ${
                        selected
                          ? 'border-violet-500 ring-2 ring-violet-500/20 bg-violet-500/10'
                          : 'hover:border-violet-400/60'
                      }`}
                      style={{
                        borderColor: selected ? undefined : 'var(--line)',
                        background: selected ? undefined : 'var(--soft)',
                      }}
                    >
                      <span
                        className="w-7 h-7 rounded-full border shrink-0 shadow-inner"
                        style={{ backgroundColor: swatch, borderColor: 'var(--line)' }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold truncate">{variant.title}</div>
                        <div className="text-[10px] font-mono mevo-muted truncate">{variant.sku}</div>
                      </div>
                      <div className="text-[11px] font-bold shrink-0">
                        {variant.onHandQuantity}u
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div
                className="rounded-xl border p-3 flex items-center justify-between gap-3"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-7 h-7 rounded-full border shrink-0 bg-gradient-to-br from-violet-600 to-blue-600"
                    style={{ borderColor: 'var(--line)' }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">Standard Edition</div>
                    <div className="text-[10px] font-mono mevo-muted truncate">{product.sku}</div>
                  </div>
                </div>
                <span className="text-[11px] font-bold mevo-muted shrink-0">Single SKU</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Expandable Full SKU Edit Form */}
      {editMode && (
        <form
          onSubmit={handleSaveEdit}
          className="mevo-panel rounded-2xl p-5 sm:p-6 space-y-5 border-2 border-violet-500/50"
          data-testid="edit-sku-form"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--line)' }}>
            <div>
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <Pencil size={16} className="text-violet-400" />
                Edit SKU Details & Specifications
              </h3>
              <p className="text-xs mevo-muted mt-0.5">
                All updates persist live to the Sandton catalog API, storefront pricing, and stock ledger.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditMode(false)}
                className="mevo-button rounded-xl px-3.5 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save size={14} />
                {savingEdit ? 'Saving...' : 'Save SKU Changes'}
              </button>
            </div>
          </div>

          {/* Core Identity & Pricing Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-name">Product Title</label>
              <input
                id="edit-sku-name"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-code">Base SKU</label>
              <input
                id="edit-sku-code"
                required
                value={formSku}
                onChange={(e) => setFormSku(e.target.value.toUpperCase())}
                className="w-full rounded-xl border px-3 py-2 text-xs font-mono uppercase outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-brand">Brand</label>
              <input
                id="edit-sku-brand"
                required
                value={formBrand}
                onChange={(e) => setFormBrand(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-category">Category</label>
              <select
                id="edit-sku-category"
                required
                value={canonicalizeCategory(formCategory)}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setFormCategory(nextCat);
                  const validSubs = getSubCategoriesForCategory(nextCat);
                  if (!validSubs.includes(formSubCategory)) {
                    setFormSubCategory(validSubs[0] || '');
                  }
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
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-subcat">Sub-category</label>
              <select
                id="edit-sku-subcat"
                value={formSubCategory}
                onChange={(e) => setFormSubCategory(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              >
                <option value="">Select sub-category...</option>
                {getSubCategoriesForCategory(formCategory).map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-price">Retail Price (ZAR R)</label>
              <input
                id="edit-sku-price"
                type="number"
                step="0.01"
                min="1"
                required
                value={formPriceRands}
                onChange={(e) => setFormPriceRands(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-promo">Promo Price (ZAR R, optional)</label>
              <input
                id="edit-sku-promo"
                type="number"
                step="0.01"
                min="0"
                placeholder="No promo"
                value={formPromoRands}
                onChange={(e) => setFormPromoRands(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-cost">Cost Price (ZAR R)</label>
              <input
                id="edit-sku-cost"
                type="number"
                step="0.01"
                min="1"
                value={formCostRands}
                onChange={(e) => setFormCostRands(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-low">Low Stock Alert Threshold</label>
              <input
                id="edit-sku-low"
                type="number"
                min="0"
                value={formLowStockThreshold}
                onChange={(e) => setFormLowStockThreshold(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-warranty">Warranty (Months)</label>
              <input
                id="edit-sku-warranty"
                type="number"
                min="0"
                max="120"
                value={formWarrantyMonths}
                onChange={(e) => setFormWarrantyMonths(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-slot">Storefront Placement Slot</label>
              <select
                id="edit-sku-slot"
                value={formSlot}
                onChange={(e) => setFormSlot(e.target.value as ProductPlacementSlot)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              >
                <option value="standard">standard</option>
                <option value="hero_spotlight">hero_spotlight</option>
                <option value="deals_of_the_day">deals_of_the_day</option>
                <option value="trending_now">trending_now</option>
                <option value="category_lead">category_lead</option>
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-tagline">Tagline</label>
              <input
                id="edit-sku-tagline"
                value={formTagline}
                onChange={(e) => setFormTagline(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-[11px] font-semibold mb-1" htmlFor="edit-sku-desc">Full Description</label>
              <textarea
                id="edit-sku-desc"
                rows={3}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-5 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={formIsActive}
                  onChange={(e) => setFormIsActive(e.target.checked)}
                />
                Published Active on Storefront
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={formIsFeatured}
                  onChange={(e) => setFormIsFeatured(e.target.checked)}
                />
                Featured Spotlight
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={formIsNewArrival}
                  onChange={(e) => setFormIsNewArrival(e.target.checked)}
                />
                New Arrival Badge
              </label>
            </div>
          </div>

          {/* Media URLs */}
          <div className="pt-4 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
            <div className="text-xs font-bold">Product Gallery Media ({formImages.length})</div>
            <div className="flex flex-wrap gap-2">
              {formImages.map((img, i) => (
                <div
                  key={`${img}-${i}`}
                  className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs"
                  style={{ borderColor: i === 0 ? '#8b5cf6' : 'var(--line)', background: 'var(--soft)' }}
                >
                  <img src={img} alt="" className="w-7 h-7 rounded object-cover" />
                  <span className="max-w-[180px] truncate font-mono text-[10px]">{img}</span>
                  {i > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setFormImages((prev) => [img, ...prev.filter((_, idx) => idx !== i)])
                      }
                      className="text-[10px] font-bold text-violet-400 hover:underline"
                    >
                      Primary
                    </button>
                  )}
                  {formImages.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setFormImages((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label="Remove gallery image"
                      className="text-rose-400 hover:text-rose-300"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
                placeholder="/src/assets/images/... or https://..."
                className="flex-1 min-w-[220px] rounded-xl border px-3 py-1.5 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
              <button
                type="button"
                onClick={() => {
                  const candidate = newImageUrl.trim();
                  if (candidate && /^(\/|https?:\/\/)/.test(candidate)) {
                    setFormImages((prev) => Array.from(new Set([...prev, candidate])));
                    setNewImageUrl('');
                  } else {
                    setActionError('Image URL must start with / or https://');
                  }
                }}
                className="mevo-button rounded-xl px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1"
              >
                <Plus size={12} />
                Add Image
              </button>
            </div>
          </div>

          {/* Specifications Editor */}
          <div className="pt-4 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Key Features & Technical Specifications</span>
              <button
                type="button"
                onClick={() =>
                  setFormSpecs((prev) => [...prev, { group: 'Hardware', name: '', value: '' }])
                }
                className="mevo-button rounded-lg px-2.5 py-1 text-[11px] font-bold inline-flex items-center gap-1"
              >
                <Plus size={12} />
                Add Spec
              </button>
            </div>
            <div className="space-y-2">
              {formSpecs.map((spec, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input
                    value={spec.group}
                    onChange={(e) =>
                      setFormSpecs((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, group: e.target.value } : item))
                      )
                    }
                    placeholder="Group (e.g. Display)"
                    className="sm:col-span-3 rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  />
                  <input
                    value={spec.name}
                    onChange={(e) =>
                      setFormSpecs((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                      )
                    }
                    placeholder="Name (e.g. Panel)"
                    className="sm:col-span-3 rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  />
                  <input
                    value={spec.value}
                    onChange={(e) =>
                      setFormSpecs((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item))
                      )
                    }
                    placeholder="Feature detail / value"
                    className="sm:col-span-5 rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  />
                  <button
                    type="button"
                    onClick={() => setFormSpecs((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={`Remove specification ${idx + 1}`}
                    className="sm:col-span-1 text-rose-400 hover:text-rose-300 flex justify-center py-1"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Variants Editor */}
          <div className="pt-4 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">SKU Variants ({formVariants.length})</span>
              <button
                type="button"
                onClick={() =>
                  setFormVariants((prev) => [
                    ...prev,
                    {
                      id: `var_new_${Date.now()}_${prev.length}`,
                      sku: `${formSku || product.sku}-V${prev.length + 1}`,
                      title: '',
                      attributeName: 'Edition',
                      attributeValue: '',
                      priceCents: Math.round(Number(formPriceRands) * 100) || product.priceCents,
                      onHandQuantity: 5,
                      reservedQuantity: 0,
                    },
                  ])
                }
                className="mevo-button rounded-lg px-2.5 py-1 text-[11px] font-bold inline-flex items-center gap-1"
              >
                <Plus size={12} />
                Add Variant
              </button>
            </div>
            {formVariants.length > 0 && (
              <div className="space-y-2">
                {formVariants.map((variant, idx) => (
                  <div key={variant.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      value={variant.title}
                      onChange={(e) =>
                        setFormVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, title: e.target.value, attributeValue: e.target.value }
                              : item
                          )
                        )
                      }
                      placeholder="Variant title (e.g. Midnight Black)"
                      className="sm:col-span-4 rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                    />
                    <input
                      value={variant.sku}
                      onChange={(e) =>
                        setFormVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, sku: e.target.value.toUpperCase() } : item
                          )
                        )
                      }
                      placeholder="Variant SKU"
                      className="sm:col-span-3 rounded-lg border px-2.5 py-1.5 text-xs font-mono uppercase outline-none"
                      style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      value={(variant.priceCents / 100).toFixed(2)}
                      onChange={(e) =>
                        setFormVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, priceCents: Math.max(100, Math.round(Number(e.target.value || 0) * 100)) }
                              : item
                          )
                        )
                      }
                      placeholder="ZAR Price"
                      className="sm:col-span-2 rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                    />
                    <input
                      type="number"
                      min={variant.reservedQuantity}
                      value={variant.onHandQuantity}
                      onChange={(e) =>
                        setFormVariants((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, onHandQuantity: Math.max(item.reservedQuantity, Number(e.target.value) || 0) }
                              : item
                          )
                        )
                      }
                      placeholder="Stock"
                      className="sm:col-span-2 rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                    />
                    <button
                      type="button"
                      onClick={() => setFormVariants((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove variant ${idx + 1}`}
                      className="sm:col-span-1 text-rose-400 hover:text-rose-300 flex justify-center py-1"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      )}

      {/* Lower 3-Column Structured Row: Key Features | Inventory by Variant | Product Information */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Card 1: Key Features */}
        <div className="lg:col-span-3 mevo-panel rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-extrabold">Key features</h2>
            <Layers size={15} className="mevo-muted" />
          </div>
          <ul className="space-y-3 text-xs flex-1">
            {keyFeatureItems.map((item, idx) => {
              const Icon = item.icon;
              return (
                <li key={idx} className="flex items-start gap-2.5">
                  <span
                    className="w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 text-violet-400"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <Icon size={13} />
                  </span>
                  <div className="min-w-0 leading-snug pt-0.5">
                    <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                      {item.label}
                    </span>
                    <span className="block text-[10px] mevo-muted">{item.hint}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Card 2: Inventory by Variant */}
        <div className="lg:col-span-5 mevo-panel rounded-2xl p-5 overflow-x-auto">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-base font-extrabold">Inventory by variant</h2>
            <span className="text-[11px] mevo-muted font-semibold">
              Alert ≤ {product.lowStockThreshold}u
            </span>
          </div>

          <table className="w-full text-xs text-left min-w-[420px]">
            <thead>
              <tr className="mevo-muted text-[10px] uppercase tracking-wider border-b" style={{ borderColor: 'var(--line)' }}>
                <th className="py-2 pr-2">Variant</th>
                <th className="py-2 pr-2">SKU</th>
                <th className="py-2 pr-3">Stock</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {variantInventoryRows.map((row) => {
                const isLow = row.available <= product.lowStockThreshold;
                const isMedium = !isLow && row.available <= product.lowStockThreshold * 2 + 2;
                const fillPct = Math.min(100, Math.max(8, Math.round((row.available / maxStockForBar) * 100)));
                const barColor = isLow
                  ? 'bg-rose-500'
                  : isMedium
                  ? 'bg-amber-400'
                  : 'bg-emerald-400';

                return (
                  <tr key={row.id} className="mevo-row">
                    <td className="py-3 pr-2">
                      <div className="flex items-center gap-2.5">
                        <div
                          className="w-9 h-9 rounded-lg overflow-hidden border shrink-0 relative"
                          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                        >
                          <img src={product.primaryImage} alt={row.title} className="w-full h-full object-cover" />
                          <span
                            className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full border border-white/60"
                            style={{ backgroundColor: row.swatchColor }}
                          />
                        </div>
                        <span className="font-semibold truncate max-w-[140px]">{row.title}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-2 font-mono text-[11px] mevo-muted whitespace-nowrap">{row.sku}</td>
                    <td className="py-3 pr-3 min-w-[85px]">
                      <div className="font-bold text-xs">{row.available}</div>
                      <div
                        className="w-full h-1.5 rounded-full mt-1 overflow-hidden"
                        style={{ background: 'var(--soft)' }}
                      >
                        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${fillPct}%` }} />
                      </div>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openRestockFor(row.isVariant ? row.id : undefined)}
                        className="mevo-button rounded-lg px-3 py-1.5 text-[11px] font-bold hover:border-violet-400 transition"
                      >
                        Restock
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Card 3: Product Information */}
        <div className="lg:col-span-4 mevo-panel rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-extrabold">Product information</h2>
            <PackageCheck size={15} className="mevo-muted" />
          </div>

          <dl className="text-xs">
            {[
              ['Category', product.category],
              ['Brand', product.brand],
              ['SKU (Base)', product.sku],
              ['Sub-category', product.subCategory || 'General Hardware'],
              ['Placement slot', product.placementSlot || 'standard'],
              ['Low-stock alert', `${product.lowStockThreshold} units`],
              ['Warranty', formatWarrantyLabel(product.warrantyPeriodMonths)],
              [
                'Status',
                <span key="status" className="inline-flex items-center gap-1.5 font-bold">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      product.isActive ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  {product.isActive ? 'Active' : 'Draft'}
                </span>,
              ],
              ['Created', formatDateShort(product.createdAt)],
              ['Last updated', formatDateShort(product.updatedAt)],
            ].map(([label, val], idx) => (
              <div
                key={String(label)}
                className={`flex items-center justify-between gap-3 py-2 ${idx > 0 ? 'mevo-row' : ''}`}
              >
                <dt className="mevo-muted shrink-0">{label}</dt>
                <dd className="font-semibold text-right truncate">{val}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Inline Restock Modal */}
      {restockOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Restock Inventory SKU"
        >
          <form
            onSubmit={handleRestockSubmit}
            className="mevo-panel rounded-2xl w-full max-w-md p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <PackagePlus size={18} className="text-violet-400" />
                Restock Depot Inventory
              </h3>
              <button
                type="button"
                onClick={() => setRestockOpen(false)}
                aria-label="Close restock dialog"
                className="mevo-button rounded-lg p-1.5"
              >
                <X size={14} />
              </button>
            </div>

            {product.variants.length > 0 && (
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="restock-variant">
                  Target Variant SKU
                </label>
                <select
                  id="restock-variant"
                  value={restockVariantId}
                  onChange={(e) => setRestockVariantId(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                >
                  {product.variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title} ({v.sku}) — {v.onHandQuantity} on hand
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="restock-type">
                  Movement Type
                </label>
                <select
                  id="restock-type"
                  value={restockType}
                  onChange={(e) => setRestockType(e.target.value as any)}
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                >
                  <option value="RECEIPT">RECEIPT (Stock In)</option>
                  <option value="RETURN">RETURN (RMA Back)</option>
                  <option value="ADJUSTMENT">ADJUSTMENT (+/-)</option>
                  <option value="DAMAGE">DAMAGE (Write-off)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" htmlFor="restock-qty">
                  Quantity Change
                </label>
                <input
                  id="restock-qty"
                  type="number"
                  required
                  value={restockQty}
                  onChange={(e) => setRestockQty(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['5', '10', '25', '50'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRestockQty(preset)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border ${
                    restockQty === preset ? 'border-violet-500 bg-violet-500/15 text-violet-300' : 'mevo-button'
                  }`}
                >
                  +{preset} units
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1" htmlFor="restock-reason">
                Audit Reason / Waybill Ref
              </label>
              <input
                id="restock-reason"
                required
                value={restockReason}
                onChange={(e) => setRestockReason(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRestockOpen(false)}
                className="mevo-button rounded-xl px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={restockSubmitting}
                className="rounded-xl px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-700 to-blue-600 disabled:opacity-50"
              >
                {restockSubmitting ? 'Applying...' : 'Confirm Restock'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Lightbox Image Gallery Modal */}
      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Product Gallery"
        >
          <div className="mevo-panel rounded-2xl max-w-3xl w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-extrabold">{product.name} — Media Gallery</div>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                aria-label="Close expanded gallery"
                className="mevo-button rounded-lg p-1.5"
              >
                <X size={16} />
              </button>
            </div>
            <div className="rounded-xl overflow-hidden flex items-center justify-center max-h-[65vh]" style={{ background: 'var(--soft)' }}>
              <img src={activeImage} alt={product.name} className="max-h-[62vh] w-auto object-contain" />
            </div>
            <div className="flex flex-wrap gap-2 justify-center">
              {galleryImages.map((img, i) => (
                <button
                  key={`${img}-lb-${i}`}
                  type="button"
                  onClick={() => setSelectedImageIndex(i)}
                  className={`w-16 h-16 rounded-xl overflow-hidden border ${
                    i === selectedImageIndex ? 'border-2 border-violet-500' : 'opacity-70 hover:opacity-100'
                  }`}
                  style={{ borderColor: i === selectedImageIndex ? undefined : 'var(--line)' }}
                >
                  <img src={img} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
