import React, { useState, useEffect, useMemo } from 'react';
import {
  ExternalLink,
  Tag,
  Settings,
  Check,
  Info,
  Sparkles,
  Wrench,
  AppWindow,
  AlertTriangle,
} from 'lucide-react';
import { TargetedThirdPartyAd, ThirdPartyAdOffer, ThirdPartyAdOfferType } from '../types';
import {
  DEFAULT_SOFTWARE_SUPPORT_ADS,
  isSafeHttpUrl,
  validateThirdPartyAdOffer,
} from '../utils/personalization';
import { usePersonalization } from '../context/PersonalizationContext';

export interface AffiliateOffer extends ThirdPartyAdOffer {}

const LOCAL_STORAGE_KEY = 'mevo_software_support_affiliate_v2';

interface SponsoredAdCardProps {
  placement?: string;
  contextCategory?: string;
  overrideAds?: TargetedThirdPartyAd[];
  hideConfigTrigger?: boolean;
  className?: string;
}

export const SponsoredAdCard: React.FC<SponsoredAdCardProps> = ({
  placement = 'product_sidebar',
  contextCategory,
  overrideAds,
  hideConfigTrigger = false,
  className = '',
}) => {
  const { experience, trackEvent } = usePersonalization();

  const [customOverrides, setCustomOverrides] = useState<ThirdPartyAdOffer[]>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((o) => validateThirdPartyAdOffer(o).valid);
        }
      }
    } catch {
      // fallback
    }
    return [];
  });

  const [activeOfferIndex, setActiveOfferIndex] = useState(0);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [editingOffer, setEditingOffer] = useState<ThirdPartyAdOffer | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  // Build active ranked list:
  // 1. Admin preview overrideAds if provided
  // 2. Otherwise backend personalized experience targetedThirdPartyAds (already ranked by tendencies)
  // 3. Fallback to strict Software & Support defaults
  // Re-order client-side if contextCategory is passed so product page views immediately prioritize matching software/support
  // And merge any safe custom tracking link overrides saved locally by the store operator.
  const activeOffers = useMemo<TargetedThirdPartyAd[]>(() => {
    const baseList: TargetedThirdPartyAd[] =
      overrideAds && overrideAds.length > 0
        ? overrideAds
        : experience?.targetedThirdPartyAds && experience.targetedThirdPartyAds.length > 0
          ? experience.targetedThirdPartyAds
          : DEFAULT_SOFTWARE_SUPPORT_ADS.map((offer) => ({
              ...offer,
              matchScore: offer.priority,
              matchReason:
                offer.offerType === 'support'
                  ? '24/7 Remote IT & Setup Support Partner'
                  : 'Verified Software Utility Partner',
              matchedCategories: [],
            }));

    const overrideById = new Map(customOverrides.map((o) => [o.id, o]));
    const merged = baseList
      .map((item) => {
        const custom = overrideById.get(item.id);
        const combined = custom ? { ...item, ...custom } : item;
        return combined;
      })
      .filter((o) => o.isActive && validateThirdPartyAdOffer(o).valid);

    // Append any newly created local custom software/support offers not in baseList
    for (const custom of customOverrides) {
      if (
        custom.isActive &&
        !merged.some((m) => m.id === custom.id) &&
        validateThirdPartyAdOffer(custom).valid
      ) {
        merged.push({
          ...custom,
          matchScore: custom.priority || 8,
          matchReason:
            custom.offerType === 'support'
              ? 'Partner Technical Support Plan'
              : 'Partner Software Solution',
          matchedCategories: custom.targetCategories || [],
        });
      }
    }

    if (contextCategory) {
      return [...merged].sort((a, b) => {
        const aCtx = a.targetCategories?.includes(contextCategory) ? 1 : 0;
        const bCtx = b.targetCategories?.includes(contextCategory) ? 1 : 0;
        if (aCtx !== bCtx) return bCtx - aCtx;
        return b.matchScore - a.matchScore;
      });
    }

    return merged;
  }, [overrideAds, experience?.targetedThirdPartyAds, customOverrides, contextCategory]);

  const currentOffer: TargetedThirdPartyAd =
    activeOffers[activeOfferIndex % Math.max(1, activeOffers.length)] || {
      ...DEFAULT_SOFTWARE_SUPPORT_ADS[0],
      matchScore: 10,
      matchReason: 'Software & Privacy Shield Partner',
      matchedCategories: [],
    };

  // Auto-rotate offers every 10 seconds if multiple exist
  useEffect(() => {
    if (activeOffers.length <= 1) return;
    const interval = setInterval(() => {
      setActiveOfferIndex((prev) => (prev + 1) % activeOffers.length);
    }, 10000);
    return () => clearInterval(interval);
  }, [activeOffers.length]);

  const persistCustomOffers = (updated: ThirdPartyAdOffer[]) => {
    setCustomOverrides(updated);
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore
    }
  };

  const safeHref = isSafeHttpUrl(currentOffer.targetUrl) ? currentOffer.targetUrl : 'https://nordvpn.com';

  return (
    <>
      <div
        className={`bg-white rounded-2xl border border-neutral-200 overflow-hidden shadow-sm flex flex-col ${className}`}
        data-testid={`sponsored-ad-${placement}`}
      >
        {/* Top Header: Software/Support Classification & Config Trigger */}
        <div className="px-3.5 py-2 bg-neutral-900 text-white flex items-center justify-between text-[11px] border-b border-neutral-800 gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-extrabold uppercase tracking-wider text-[9px] bg-orange-600 text-white px-1.5 py-0.5 rounded font-mono shrink-0 inline-flex items-center gap-1">
              {currentOffer.offerType === 'support' ? (
                <Wrench className="w-2.5 h-2.5" />
              ) : (
                <AppWindow className="w-2.5 h-2.5" />
              )}
              <span>{currentOffer.offerType === 'support' ? 'IT Support' : 'Software'}</span>
            </span>
            <span className="font-semibold text-neutral-300 truncate text-[10px]">
              {currentOffer.network} · {currentOffer.badgeText}
            </span>
          </div>

          {!hideConfigTrigger && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setConfigError(null);
                  setEditingOffer({ ...currentOffer });
                  setShowConfigModal(true);
                }}
                className="text-[10px] text-orange-300 hover:text-white flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
                title="Configure third-party Software & Support affiliate tracking link"
              >
                <Settings className="w-3 h-3 text-orange-300" />
                <span>Affiliate Link</span>
              </button>
            </div>
          )}
        </div>

        {/* Visual Partner Creative Banner */}
        <div
          className={`p-4 bg-gradient-to-br ${currentOffer.accentGradient} text-white flex flex-col justify-between relative overflow-hidden`}
        >
          <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:12px_12px] pointer-events-none" />

          <div className="relative z-10 space-y-2">
            {/* Personalization Target Cue */}
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-emerald-300 bg-emerald-950/70 border border-emerald-500/30 rounded-md px-2 py-1">
              <Sparkles className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="truncate">{currentOffer.matchReason}</span>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-orange-300 bg-orange-950/80 px-2 py-0.5 rounded border border-orange-500/40 truncate">
                {currentOffer.brandName}
              </span>
              <span className="text-[10px] text-neutral-400 font-mono shrink-0">
                {currentOffer.categoryTag}
              </span>
            </div>

            <h4 className="text-sm font-black text-white leading-snug tracking-tight">
              {currentOffer.headline}
            </h4>

            <p className="text-[11px] text-neutral-300 leading-relaxed">
              {currentOffer.description}
            </p>
          </div>

          <div className="relative z-10 pt-4 mt-2">
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer sponsored"
              onClick={() => {
                trackEvent({
                  type: 'ad_click',
                  adOfferId: currentOffer.id,
                  category: contextCategory || currentOffer.matchedCategories?.[0],
                });
              }}
              className="w-full py-2.5 px-3 bg-white hover:bg-neutral-100 text-neutral-950 rounded-xl text-xs font-bold transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-1.5 group cursor-pointer"
              title={`Open ${currentOffer.brandName} (${currentOffer.offerType} partner offer)`}
            >
              <span>{currentOffer.ctaText}</span>
              <ExternalLink className="w-3.5 h-3.5 text-neutral-900 group-hover:translate-x-0.5 transition-transform" />
            </a>
          </div>
        </div>

        {/* Bottom Disclosure & Offer Switcher */}
        <div className="p-2.5 bg-neutral-50/90 border-t border-neutral-200/80 flex items-center justify-between text-[10px] text-neutral-500">
          <div
            className="flex items-center gap-1 text-neutral-500 truncate mr-2"
            title="Software & Technical Support Partner Ads Only — No Store Hardware Sold Here"
          >
            <Tag className="w-3 h-3 text-orange-600 shrink-0" />
            <span className="truncate">Sponsored Software &amp; Support Partner</span>
          </div>

          {activeOffers.length > 1 && (
            <div className="flex items-center gap-1.5 shrink-0">
              {activeOffers.slice(0, 6).map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setActiveOfferIndex(i)}
                  className={`w-2 h-2 rounded-full transition-all cursor-pointer ${
                    i === activeOfferIndex % activeOffers.length
                      ? 'bg-orange-600 w-4'
                      : 'bg-neutral-300 hover:bg-neutral-400'
                  }`}
                  aria-label={`Show partner offer ${i + 1}`}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* AFFILIATE LINK & SOFTWARE/SUPPORT SETTINGS MODAL */}
      {showConfigModal && editingOffer && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div
            className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-neutral-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-orange-400" />
                <h3 className="font-bold text-sm text-white">
                  Software &amp; Support Affiliate Settings
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="text-neutral-400 hover:text-white p-1 rounded-lg hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="p-3 bg-orange-50 rounded-xl border border-orange-200 text-orange-950 flex items-start gap-2">
                <Info className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  Policy Guardrail: Third-party partner widgets strictly permit{' '}
                  <strong>Software Tools</strong> and <strong>Technical Support Plans</strong> only. Physical hardware or products sold on Mevo Tech are automatically blocked.
                </p>
              </div>

              {configError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-[11px] font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{configError}</span>
                </div>
              )}

              <div>
                <label className="block font-bold text-neutral-800 mb-1.5 uppercase text-[10px] tracking-wider">
                  Select Software / Support Partner to Edit:
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {activeOffers.map((offer) => (
                    <button
                      key={offer.id}
                      type="button"
                      onClick={() => {
                        setConfigError(null);
                        setEditingOffer({ ...offer });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
                        editingOffer.id === offer.id
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 border-neutral-200'
                      }`}
                    >
                      {offer.brandName.split(' ')[0]} ({offer.offerType})
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-neutral-700 mb-1">Offer Category</label>
                    <select
                      value={editingOffer.offerType}
                      onChange={(e) =>
                        setEditingOffer({
                          ...editingOffer,
                          offerType: e.target.value as ThirdPartyAdOfferType,
                        })
                      }
                      className="w-full px-3 py-1.5 border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:ring-1 focus:ring-orange-600 font-medium"
                    >
                      <option value="software">Software / SaaS Utility</option>
                      <option value="support">Technical / IT Support</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-neutral-700 mb-1">Partner Network</label>
                    <input
                      type="text"
                      value={editingOffer.network}
                      onChange={(e) => setEditingOffer({ ...editingOffer, network: e.target.value })}
                      placeholder="e.g. SaaS Security Partner"
                      className="w-full px-3 py-1.5 border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:ring-1 focus:ring-orange-600 font-medium"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-neutral-700 mb-1 flex items-center justify-between">
                    <span>Affiliate Tracking Link (https://...)</span>
                    <span className="text-[10px] text-neutral-400 font-normal">
                      Software or Support URL only
                    </span>
                  </label>
                  <input
                    type="url"
                    value={editingOffer.targetUrl}
                    onChange={(e) => setEditingOffer({ ...editingOffer, targetUrl: e.target.value })}
                    placeholder="https://partner.example.com/?aff_id=..."
                    className="w-full px-3 py-2 border-2 border-orange-300 rounded-lg text-neutral-900 focus:outline-none focus:ring-2 focus:ring-orange-600 font-mono text-[11px] bg-orange-50/20"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-neutral-700 mb-1">
                      Software / Support Name
                    </label>
                    <input
                      type="text"
                      value={editingOffer.brandName}
                      onChange={(e) =>
                        setEditingOffer({ ...editingOffer, brandName: e.target.value })
                      }
                      placeholder="e.g. NordVPN Software"
                      className="w-full px-3 py-1.5 border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:ring-1 focus:ring-orange-600"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-neutral-700 mb-1">Button CTA Text</label>
                    <input
                      type="text"
                      value={editingOffer.ctaText}
                      onChange={(e) =>
                        setEditingOffer({ ...editingOffer, ctaText: e.target.value })
                      }
                      placeholder="e.g. Start Software Trial"
                      className="w-full px-3 py-1.5 border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:ring-1 focus:ring-orange-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Banner Headline</label>
                  <input
                    type="text"
                    value={editingOffer.headline}
                    onChange={(e) => setEditingOffer({ ...editingOffer, headline: e.target.value })}
                    placeholder="e.g. Cloud Backup & Disaster Recovery Software"
                    className="w-full px-3 py-1.5 border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:ring-1 focus:ring-orange-600"
                  />
                </div>

                <div>
                  <label className="block font-bold text-neutral-700 mb-1">Banner Description</label>
                  <textarea
                    rows={2}
                    value={editingOffer.description}
                    onChange={(e) =>
                      setEditingOffer({ ...editingOffer, description: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-neutral-300 rounded-lg text-neutral-900 focus:outline-none focus:ring-1 focus:ring-orange-600 resize-none"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-neutral-50 border-t border-neutral-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  persistCustomOffers([]);
                  setConfigError(null);
                  setShowConfigModal(false);
                }}
                className="text-neutral-500 hover:text-rose-600 text-[11px] font-semibold cursor-pointer"
              >
                Reset to Server Defaults
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowConfigModal(false)}
                  className="px-3.5 py-1.5 rounded-xl border border-neutral-300 text-neutral-700 font-bold text-xs hover:bg-neutral-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const validation = validateThirdPartyAdOffer(editingOffer);
                    if (!validation.valid) {
                      setConfigError(
                        validation.reason ||
                          'Only software & technical support offers are allowed.'
                      );
                      return;
                    }
                    const next = customOverrides.some((o) => o.id === editingOffer.id)
                      ? customOverrides.map((o) => (o.id === editingOffer.id ? editingOffer : o))
                      : [...customOverrides, editingOffer];
                    persistCustomOffers(next);
                    setConfigError(null);
                    setShowConfigModal(false);
                  }}
                  className="px-4 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Affiliate Link</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
