import {
  AbandonedCart,
  CategoryAffinity,
  CouponDiscount,
  CustomerBehaviorEvent,
  CustomerTendencyProfile,
  Order,
  PriceAlert,
  Product,
  SupportTicket,
  TailoredExperiencePayload,
  TargetedThirdPartyAd,
  ThirdPartyAdOffer,
} from '../types';
import { canonicalizeCategory } from '../data/categories';

export function isSafeHttpUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

// Physical hardware & store-sold electronics blocklist to enforce the strict rule:
// Third-party ads MUST NOT advertise or sell anything already sold on Mevo Tech; software & support only.
const BLOCKED_HARDWARE_KEYWORDS: RegExp[] = [
  /\blaptops?\b/i,
  /\bnotebooks?\b/i,
  /\bmacbooks?\b/i,
  /\bultrabooks?\b/i,
  /\bmonitors?\b/i,
  /\bdisplays?\b/i,
  /\bcurved\s+oled\b/i,
  /\bqd-?oled\b/i,
  /\bdesktops?\b/i,
  /\bworkstations?\b/i,
  /\btower\s*pcs?\b/i,
  /\bmini\s*pcs?\b/i,
  /\bheadphones?\b/i,
  /\bheadsets?\b/i,
  /\bearbuds?\b/i,
  /\bkeyboards?\b/i,
  /\bmechanical\s+switch/i,
  /\bgaming\s+mi[cs]e\b/i,
  /\bwireless\s+mouse\b/i,
  /\bssds?\b/i,
  /\bnvme\b/i,
  /\bhard\s*drives?\b/i,
  /\bexternal\s+storage\b/i,
  /\brouters?\b/i,
  /\bmesh\s+wi-?fi\b/i,
  /\bsmart\s+home\s+hubs?\b/i,
  /\bgraphics\s+cards?\b/i,
  /\bgpus?\b/i,
  /\bcpus?\b/i,
  /\bperipherals?\b/i,
  /\bwebcams?\b/i,
  /\bmicrophones?\b/i,
  /\bphysical\s+hardware\b/i,
  /\bbuy\s+hardware\b/i,
];

// Exceptions where hardware words appear legitimately inside software/support descriptions
// e.g. "back up your files" (doesn't match), "ICC monitor calibration software", "workstation backup software",
// "laptop remote IT support", "audio DSP software", "NVMe driver optimization" -> only block if NOT framed as hardware sales OR if matching an exact store SKU/product!
const HARDWARE_FOR_SALE_PATTERNS: RegExp[] = [
  /\b(shop|buy|order|purchase|win|claim)\s+(a|an|the|new|discounted)?\s*(laptop|notebook|monitor|display|desktop|workstation|headphone|headset|keyboard|mouse|ssd|nvme|router|gpu|cpu)\b/i,
  /\b(gaming\s+laptop|curved\s+monitor|mechanical\s+keyboard|anc\s+headphone|wi-?fi\s+7\s+router|gen5\s+ssd|external\s+ssd|pc\s+hardware\s+deal|hardware\s+bundle)\b/i,
];

export function validateThirdPartyAdOffer(
  offer: Partial<ThirdPartyAdOffer>,
  storeProducts: Product[] = []
): { valid: boolean; reason?: string } {
  if (!offer.offerType || (offer.offerType !== 'software' && offer.offerType !== 'support')) {
    return {
      valid: false,
      reason: 'Third-party ad offers must strictly be classified as "software" or "support" only.',
    };
  }

  if (!offer.brandName?.trim() || !offer.headline?.trim() || !offer.description?.trim()) {
    return {
      valid: false,
      reason: 'Brand name, headline, and description are required for an ad offer.',
    };
  }

  if (!isSafeHttpUrl(offer.targetUrl)) {
    return {
      valid: false,
      reason: 'Target URL must use a valid http:// or https:// protocol.',
    };
  }

  const combinedText = [
    offer.brandName,
    offer.tagline,
    offer.headline,
    offer.description,
    offer.categoryTag,
    offer.badgeText,
    offer.ctaText,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // 1. Check exact match against store-sold product names, SKUs, and exclusive store categories
  for (const prod of storeProducts) {
    const prodName = prod.name.trim().toLowerCase();
    const prodSku = prod.sku.trim().toLowerCase();
    if (prodSku && combinedText.includes(prodSku)) {
      return {
        valid: false,
        reason: `Blocked: Third-party ad mentions store SKU "${prod.sku}". Store-sold products cannot appear in third-party ads.`,
      };
    }
    if (prodName.length >= 6 && combinedText.includes(prodName)) {
      return {
        valid: false,
        reason: `Blocked: Third-party ad advertises "${prod.name}", which is already sold on Mevo Tech.`,
      };
    }
    const shortBrandAndModel = `${prod.brand} ${prod.name.split(' ')[1] || ''}`.trim().toLowerCase();
    if (shortBrandAndModel.length >= 7 && combinedText.includes(shortBrandAndModel)) {
      return {
        valid: false,
        reason: `Blocked: Third-party ad overlaps with store product "${prod.name}". Software & support offers only.`,
      };
    }
  }

  // 2. Check store category strings directly in brand/headline/categoryTag (e.g. categoryTag = "Laptops & Notebooks")
  const headerText = [offer.brandName, offer.headline, offer.categoryTag, offer.badgeText]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const storeCategoryNames = Array.from(
    new Set(storeProducts.map((p) => p.category.toLowerCase()))
  );
  for (const cat of storeCategoryNames) {
    if (cat && headerText.includes(cat)) {
      return {
        valid: false,
        reason: `Blocked: Category "${cat}" is sold directly on Mevo Tech. Third-party ads must focus on software or support only.`,
      };
    }
  }

  // 3. Reject hardware-for-sale pitch patterns
  for (const pat of HARDWARE_FOR_SALE_PATTERNS) {
    if (pat.test(combinedText)) {
      return {
        valid: false,
        reason: 'Blocked: Hardware product offers are prohibited in the third-party ad widget. Software & support ads only.',
      };
    }
  }

  // 4. Reject if headline/brand/categoryTag explicitly pitches hardware items instead of software/support
  const softwareSupportCue =
    /\b(software|saas|app|utility|cloud|vpn|antivirus|security|calibration|dsp|equalizer|eq|backup|driver|os|subscription|license|licence|support|helpdesk|remote\s+it|technician|assist|diagnostic|recovery|care\s+plan|cyber)\b/i;

  if (!softwareSupportCue.test(combinedText)) {
    return {
      valid: false,
      reason: 'Third-party ad copy must clearly describe a software tool or technical support service.',
    };
  }

  for (const hwRegex of BLOCKED_HARDWARE_KEYWORDS) {
    if (hwRegex.test(offer.brandName) || hwRegex.test(offer.categoryTag || '')) {
      return {
        valid: false,
        reason: `Blocked: Third-party ad brand/category "${offer.brandName}" appears to sell physical hardware instead of software or support.`,
      };
    }
    if (hwRegex.test(offer.headline) && !softwareSupportCue.test(offer.headline)) {
      return {
        valid: false,
        reason: 'Blocked: Ad headline promotes physical hardware. Only software utilities, SaaS tools, and IT support plans are permitted.',
      };
    }
  }

  return { valid: true };
}

export const DEFAULT_SOFTWARE_SUPPORT_ADS: ThirdPartyAdOffer[] = [
  {
    id: 'ad_nordvpn_threat_pro',
    offerType: 'software',
    network: 'SaaS Security Partner',
    brandName: 'NordVPN Threat Protection Pro',
    tagline: 'Encrypted DNS & Malware Shield Software',
    headline: 'Zero-Log VPN, DNS Firewall & Malware Protection Software',
    description: 'Annual multi-device security software license for remote teams, fiber connections, and cloud workflows. Includes dark-web breach alerts & encrypted DNS.',
    ctaText: 'Get Security Software (72% Off)',
    targetUrl: 'https://nordvpn.com/?aff_id=mevotech_sa&subid=software_security',
    badgeText: 'Software License',
    accentGradient: 'from-blue-950 via-neutral-900 to-black',
    accentBorder: 'border-blue-500/30',
    categoryTag: 'Cybersecurity Software',
    targetCategories: ['Computers & Laptops', 'Networking & Smart Home'],
    targetSignals: ['remote_work', 'security', 'high_spend'],
    priority: 10,
    commissionNote: 'Verified Software SaaS Partner',
    isActive: true,
  },
  {
    id: 'ad_backblaze_cloud_backup',
    offerType: 'software',
    network: 'Cloud SaaS Partner',
    brandName: 'Backblaze Cloud Backup SaaS',
    tagline: 'Automated Offsite Backup Software',
    headline: 'Continuous Encrypted Cloud Backup & Disaster Recovery App',
    description: 'Silent background software protecting Unreal Engine renders, Lightroom catalogs, and business databases with instant cloud restore.',
    ctaText: 'Start Cloud Backup Software Trial',
    targetUrl: 'https://www.backblaze.com/cloud-backup.html?aff=mevotech_cloud&subid=software_backup',
    badgeText: 'Cloud Software',
    accentGradient: 'from-rose-950 via-neutral-900 to-black',
    accentBorder: 'border-rose-500/30',
    categoryTag: 'Cloud Backup Software',
    targetCategories: ['Storage, Cables & Accessories', 'Computers & Laptops'],
    targetSignals: ['creator', 'storage', 'backup'],
    priority: 9,
    commissionNote: 'Recurring Cloud SaaS Partner',
    isActive: true,
  },
  {
    id: 'ad_calibrite_color_suite',
    offerType: 'software',
    network: 'Creative SaaS Partner',
    brandName: 'Calibrite PROFILER Software Suite',
    tagline: 'ICC Display Calibration & LUT Software',
    headline: 'Studio ICC Profile Calibration & Color Accuracy Software',
    description: 'Automated 10-bit LUT tuning, white-point verification, and delta-E ambient compensation software for colourists and VFX editors.',
    ctaText: 'Download Calibration Suite',
    targetUrl: 'https://calibrite.com/profiler-software/?aff=mevotech_studio',
    badgeText: 'Creative Software',
    accentGradient: 'from-violet-950 via-neutral-900 to-black',
    accentBorder: 'border-violet-500/30',
    categoryTag: 'Color Calibration Software',
    targetCategories: ['Monitors & Displays', 'Computers & Laptops'],
    targetSignals: ['display_pro', 'creator'],
    priority: 9,
    commissionNote: 'Creator Software Partner',
    isActive: true,
  },
  {
    id: 'ad_sonarworks_dsp',
    offerType: 'software',
    network: 'Audio DSP Partner',
    brandName: 'Sonarworks SoundID Studio DSP',
    tagline: 'Acoustic EQ & Spatial Audio Software',
    headline: 'Reference Acoustic Calibration & Studio DSP Audio Software',
    description: 'System-wide VST/AU acoustic correction software delivering flat reference curves, room-simulation profiles, and low-latency monitoring.',
    ctaText: 'Unlock Studio DSP License',
    targetUrl: 'https://www.sonarworks.com/soundid-reference?aff=mevotech_audio',
    badgeText: 'Audio Software',
    accentGradient: 'from-emerald-950 via-neutral-900 to-black',
    accentBorder: 'border-emerald-500/30',
    categoryTag: 'Studio Audio Software',
    targetCategories: ['Audio, Headphones & Peripherals', 'Audio & Studio Equipment'],
    targetSignals: ['audio_pro'],
    priority: 8,
    commissionNote: 'Audio Software Affiliate',
    isActive: true,
  },
  {
    id: 'ad_geekassist_it_support',
    offerType: 'support',
    network: 'SA Support Partner',
    brandName: 'GeekAssist Pro SA Remote Support',
    tagline: '24/7 Live South African IT & OS Concierge',
    headline: '24/7 Remote OS Tuning, Driver Setup & IT Support Plan',
    description: 'On-demand South African certified engineers for Windows/macOS migration, BIOS firmware updates, cloud sync troubleshooting, and zero-downtime setup support.',
    ctaText: 'Activate 24/7 IT Support Plan',
    targetUrl: 'https://www.teamviewer.com/en-za/?aff=mevotech_support',
    badgeText: '24/7 IT Support',
    accentGradient: 'from-amber-950 via-neutral-900 to-black',
    accentBorder: 'border-amber-500/30',
    categoryTag: 'Managed IT Support',
    targetCategories: ['Computers & Laptops', 'Monitors & Displays', 'Networking & Smart Home'],
    targetSignals: ['support', 'high_spend', 'ticket_history'],
    priority: 9,
    commissionNote: 'Priority Technical Support Plan',
    isActive: true,
  },
  {
    id: 'ad_acronis_cyber_recovery',
    offerType: 'support',
    network: 'Managed Recovery Partner',
    brandName: 'Acronis Cyber Assist & Support',
    tagline: 'Ransomware Response & Data Recovery Support',
    headline: 'Priority Ransomware Remediation & OS Recovery Support',
    description: 'Dedicated cyber-incident response specialists + automated bare-metal image restore guidance whenever mission-critical workstations need rapid recovery.',
    ctaText: 'Explore Cyber Recovery Support',
    targetUrl: 'https://www.acronis.com/en-za/support/?aff=mevotech_recovery',
    badgeText: 'Recovery Support',
    accentGradient: 'from-slate-900 via-neutral-900 to-black',
    accentBorder: 'border-cyan-500/30',
    categoryTag: 'Cyber & Data Support',
    targetCategories: ['Storage, Cables & Accessories', 'Networking & Smart Home', 'Computers & Laptops'],
    targetSignals: ['backup', 'ticket_history', 'abandonment_risk'],
    priority: 8,
    commissionNote: 'Enterprise Support Partner',
    isActive: true,
  },
];

export interface ComputeTendencyInput {
  products: Product[];
  orders?: Order[];
  carts?: AbandonedCart[];
  wishlistProductIds?: string[];
  priceAlerts?: PriceAlert[];
  supportTickets?: SupportTicket[];
  events?: CustomerBehaviorEvent[];
  totalSpendCentsOverride?: number;
}

export function computeCustomerTendencyProfile(input: ComputeTendencyInput): CustomerTendencyProfile {
  const {
    products,
    orders = [],
    carts = [],
    wishlistProductIds = [],
    priceAlerts = [],
    supportTickets = [],
    events = [],
  } = input;

  const productById = new Map<string, Product>(products.map((p) => [p.id, p]));
  const categoryScores = new Map<string, { score: number; signals: Set<string> }>();
  const brandCounts = new Map<string, number>();

  const bumpCategory = (category: string | undefined, weight: number, signal: string) => {
    if (!category || !category.trim()) return;
    const key = canonicalizeCategory(category);
    const existing = categoryScores.get(key) || { score: 0, signals: new Set<string>() };
    existing.score += weight;
    existing.signals.add(signal);
    categoryScores.set(key, existing);
  };

  const bumpBrand = (brand: string | undefined, weight: number) => {
    if (!brand || !brand.trim()) return;
    const key = brand.trim();
    brandCounts.set(key, (brandCounts.get(key) || 0) + weight);
  };

  let totalLifetimeSpendCents = input.totalSpendCentsOverride ?? 0;
  let computedOrderSpend = 0;

  // 1. Orders & Buy History (strongest intent & ownership signal)
  for (const order of orders) {
    const isPaid =
      order.status === 'PAID' ||
      order.status === 'PROCESSING' ||
      order.status === 'SHIPPED' ||
      order.status === 'DELIVERED';
    const isCancelled = order.status === 'CANCELLED' || order.status === 'REFUNDED' || order.status === 'PAYMENT_FAILED';
    if (isPaid) {
      computedOrderSpend += order.totalCents;
    }
    const weightPerUnit = isPaid ? 35 : isCancelled ? 4 : 25;
    for (const item of order.items) {
      const prod = productById.get(item.productId);
      const cat = prod?.category;
      if (cat) bumpCategory(cat, weightPerUnit * item.quantity, isPaid ? 'Purchased' : 'Active Order');
      bumpBrand(item.brand || prod?.brand, weightPerUnit);
    }
  }
  if (computedOrderSpend > totalLifetimeSpendCents) {
    totalLifetimeSpendCents = computedOrderSpend;
  }

  // 2. Active & Abandoned Carts (high-urgency immediate intent)
  let activeCartValueCents = 0;
  let abandonedCartValueCents = 0;
  let hasAbandonedCart = false;

  for (const cart of carts) {
    if (cart.status === 'ACTIVE') {
      activeCartValueCents += cart.subtotalCents;
    } else if (cart.status === 'ABANDONED') {
      abandonedCartValueCents += cart.subtotalCents;
      hasAbandonedCart = true;
    }
    const cartWeight = cart.status === 'ACTIVE' ? 28 : cart.status === 'ABANDONED' ? 24 : 10;
    for (const item of cart.items) {
      const prod = productById.get(item.productId);
      if (prod?.category) {
        bumpCategory(prod.category, cartWeight * item.quantity, cart.status === 'ABANDONED' ? 'Abandoned Cart' : 'In Cart');
      }
      bumpBrand(item.brand || prod?.brand, cartWeight);
    }
  }

  // 3. Wishlist / Favourites
  for (const pid of wishlistProductIds) {
    const prod = productById.get(pid);
    if (prod) {
      bumpCategory(prod.category, 16, 'Wishlist');
      bumpBrand(prod.brand, 14);
    }
  }

  // 4. Price Drop Alerts (explicit price-sensitivity signal)
  for (const alert of priceAlerts) {
    const prod = productById.get(alert.productId);
    if (prod) {
      bumpCategory(prod.category, 18, 'Price Alert');
      bumpBrand(prod.brand, 15);
    }
  }

  // 5. Recent Behavioral Events (views, searches, cart_add, wishlist_toggle, coupon_apply, ad_click)
  const searchSet = new Set<string>();
  const viewedSet = new Set<string>();
  const engagementCounts = {
    productViews: 0,
    categoryViews: 0,
    searches: 0,
    cartAdds: 0,
    wishlistToggles: 0,
    couponApplies: 0,
    adClicks: 0,
  };
  let lastActiveAt = new Date(0).toISOString();

  for (const ev of events) {
    if (ev.timestamp > lastActiveAt) {
      lastActiveAt = ev.timestamp;
    }
    const prod = ev.productId ? productById.get(ev.productId) : undefined;
    const cat = ev.category || prod?.category;
    const brand = ev.brand || prod?.brand;

    switch (ev.type) {
      case 'product_view':
        engagementCounts.productViews += 1;
        if (ev.productId) viewedSet.add(ev.productId);
        bumpCategory(cat, 8, 'Product Views');
        bumpBrand(brand, 6);
        break;
      case 'category_view':
        engagementCounts.categoryViews += 1;
        bumpCategory(cat, 6, 'Category Browsing');
        break;
      case 'search':
        engagementCounts.searches += 1;
        if (ev.searchQuery && ev.searchQuery.trim().length >= 2) {
          const cleanQ = ev.searchQuery.trim();
          searchSet.add(cleanQ);
          const qLower = cleanQ.toLowerCase();
          for (const p of products) {
            if (
              p.name.toLowerCase().includes(qLower) ||
              p.category.toLowerCase().includes(qLower) ||
              (p.subCategory || '').toLowerCase().includes(qLower) ||
              p.tagline.toLowerCase().includes(qLower)
            ) {
              bumpCategory(p.category, 9, `Searched "${cleanQ}"`);
              bumpBrand(p.brand, 7);
            }
          }
        }
        break;
      case 'cart_add':
        engagementCounts.cartAdds += 1;
        bumpCategory(cat, 20, 'Added to Cart');
        bumpBrand(brand, 16);
        break;
      case 'wishlist_toggle':
        engagementCounts.wishlistToggles += 1;
        bumpCategory(cat, 14, 'Saved Item');
        bumpBrand(brand, 10);
        break;
      case 'coupon_apply':
        engagementCounts.couponApplies += 1;
        break;
      case 'ad_click':
        engagementCounts.adClicks += 1;
        break;
      default:
        break;
    }
  }

  if (lastActiveAt === new Date(0).toISOString()) {
    lastActiveAt =
      carts[0]?.updatedAt ||
      orders[0]?.updatedAt ||
      new Date().toISOString();
  }

  const topCategories: CategoryAffinity[] = Array.from(categoryScores.entries())
    .map(([category, info]) => ({
      category,
      score: Math.round(info.score),
      signals: Array.from(info.signals),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  const preferredBrands = Array.from(brandCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([b]) => b)
    .slice(0, 5);

  const spendReferenceCents = Math.max(
    totalLifetimeSpendCents,
    activeCartValueCents + abandonedCartValueCents
  );

  const spendTier: CustomerTendencyProfile['spendTier'] =
    spendReferenceCents >= 5000000
      ? 'enterprise'
      : spendReferenceCents >= 2000000
        ? 'enthusiast'
        : spendReferenceCents >= 500000
          ? 'mainstream'
          : 'entry';

  const couponSensitivity: CustomerTendencyProfile['couponSensitivity'] =
    priceAlerts.length >= 2 ||
    engagementCounts.couponApplies >= 2 ||
    hasAbandonedCart
      ? 'high'
      : priceAlerts.length === 1 || engagementCounts.couponApplies === 1
        ? 'medium'
        : 'low';

  const abandonmentRisk: CustomerTendencyProfile['abandonmentRisk'] =
    abandonedCartValueCents > 0
      ? 'high'
      : activeCartValueCents >= 200000 && engagementCounts.couponApplies === 0
        ? 'medium'
        : 'low';

  const primaryCat = topCategories[0]?.category;
  const secondaryCat = topCategories[1]?.category;

  let personaLabel = 'All-Round SA Tech Shopper';
  if (primaryCat?.includes('Monitors') || primaryCat?.includes('Workstations')) {
    personaLabel = spendTier === 'enterprise' || spendTier === 'enthusiast'
      ? 'Pro Studio & Workstation Architect'
      : 'Display & Productivity Builder';
  } else if (primaryCat?.includes('Laptops')) {
    personaLabel = 'Mobile Creator & Executive Buyer';
  } else if (primaryCat?.includes('Storage')) {
    personaLabel = 'High-Capacity Storage & Data Creator';
  } else if (primaryCat?.includes('Audio')) {
    personaLabel = 'Audiophile & Peripheral Enthusiast';
  } else if (primaryCat?.includes('Networking')) {
    personaLabel = 'Fiber & Smart Infrastructure Buyer';
  }

  const personaParts: string[] = [];
  if (primaryCat) {
    personaParts.push(
      `Strongest affinity in ${primaryCat}${secondaryCat ? ` and ${secondaryCat}` : ''}`
    );
  } else {
    personaParts.push('Exploring flagship computing, displays, and audio hardware');
  }
  if (preferredBrands.length > 0) {
    personaParts.push(`Favours ${preferredBrands.slice(0, 2).join(' & ')}`);
  }
  if (hasAbandonedCart) {
    personaParts.push('Has unrecovered cart inventory eligible for bounce-back voucher targeting');
  } else if (supportTickets.length > 0) {
    personaParts.push('Active customer support history — high fit for priority software/IT care');
  }

  return {
    personaLabel,
    personaSummary: personaParts.join(' · '),
    spendTier,
    couponSensitivity,
    abandonmentRisk,
    topCategories,
    preferredBrands,
    recentSearches: Array.from(searchSet).slice(0, 8),
    viewedProductIds: Array.from(viewedSet).slice(0, 12),
    engagementCounts,
    totalLifetimeSpendCents,
    activeCartValueCents,
    abandonedCartValueCents,
    lastActiveAt,
  };
}

export interface BuildTailoredExperienceInput extends ComputeTendencyInput {
  coupons: CouponDiscount[];
  thirdPartyAds: ThirdPartyAdOffer[];
  contextCategory?: string;
}

export function buildTailoredExperience(input: BuildTailoredExperienceInput): TailoredExperiencePayload {
  const tendencies = computeCustomerTendencyProfile(input);
  const activeCoupons = (input.coupons || []).filter((c) => c.isActive);
  const topCatNames = tendencies.topCategories.map((c) => c.category);
  const primaryCategory = input.contextCategory || topCatNames[0];

  // 1. Select best tailored coupon matching their spend/cart/abandonment tendency
  const estimatedCartValue =
    tendencies.activeCartValueCents || tendencies.abandonedCartValueCents || tendencies.totalLifetimeSpendCents;

  const sortedCoupons = [...activeCoupons].sort((a, b) => {
    const aEligible = estimatedCartValue === 0 || estimatedCartValue >= a.minOrderCents ? 1 : 0;
    const bEligible = estimatedCartValue === 0 || estimatedCartValue >= b.minOrderCents ? 1 : 0;
    if (aEligible !== bEligible) return bEligible - aEligible;

    // Prefer higher % if enthusiast/abandoned cart
    const aScore = a.type === 'PERCENTAGE' ? a.value * 100 : a.value / 100;
    const bScore = b.type === 'PERCENTAGE' ? b.value * 100 : b.value / 100;
    return bScore - aScore;
  });
  const tailoredVoucher = sortedCoupons[0] || null;

  // 2. Rank store products for personalized recommendations
  const purchasedOrInCartIds = new Set<string>();
  for (const cart of input.carts || []) {
    if (cart.status === 'ACTIVE') {
      cart.items.forEach((i) => purchasedOrInCartIds.add(i.productId));
    }
  }

  const scoredProducts = (input.products || [])
    .filter((p) => p.isActive && p.onHandQuantity - p.reservedQuantity > 0)
    .map((p) => {
      let score = p.isFeatured ? 10 : 0;
      const reasons: string[] = [];

      const catRank = topCatNames.indexOf(p.category);
      if (catRank === 0) {
        score += 45;
        reasons.push(`Matches your top interest in ${p.category}`);
      } else if (catRank === 1) {
        score += 30;
        reasons.push(`Complements your ${p.category} activity`);
      } else if (catRank > 1) {
        score += 18;
        reasons.push(`Aligned with your browsing in ${p.category}`);
      }

      if (tendencies.preferredBrands.includes(p.brand)) {
        score += 20;
        reasons.push(`From ${p.brand}, one of your preferred brands`);
      }

      if (p.promotionalPriceCents && p.promotionalPriceCents < p.priceCents) {
        score += tendencies.couponSensitivity === 'high' ? 18 : 8;
        reasons.push('Live promotional markdown active');
      }

      if (input.contextCategory && p.category === input.contextCategory) {
        score += 25;
      }

      if (purchasedOrInCartIds.has(p.id)) {
        score -= 15; // Prefer complementary gear rather than duplicating items already in the active bag
      }

      const fallbackReason =
        reasons[0] || (p.isFeatured ? 'Sandton Depot Flagship Hardware Pick' : 'High-rated South African depot stock');
      return { id: p.id, score, reason: fallbackReason };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  const recommendedReasons: Record<string, string> = {};
  for (const item of scoredProducts) {
    recommendedReasons[item.id] = item.reason;
  }

  // 3. Tailor site-wide Storefront Campaign Banner
  let tailoredBanner: TailoredExperiencePayload['tailoredBanner'];
  if (tendencies.abandonedCartValueCents > 0) {
    tailoredBanner = {
      kicker: 'SAVED BAG RECOVERY · PERSONALIZED INCENTIVE',
      title: `Complete Your ${primaryCategory || 'Hardware'} Setup & Save Now`,
      subtitle: `You left gear in your saved bag. Apply code ${
        tailoredVoucher?.code || 'MEVOSUPER'
      } at checkout to unlock instant ZAR savings and priority Sandton dispatch.`,
      ctaText: primaryCategory ? `Explore ${primaryCategory}` : 'Finish Your Setup',
      targetCategory: primaryCategory,
      recommendedCouponCode: tailoredVoucher?.code || 'MEVOSUPER',
      discountBadgeText: tailoredVoucher
        ? tailoredVoucher.type === 'PERCENTAGE'
          ? `${tailoredVoucher.value}% OFF`
          : `R ${Math.round(tailoredVoucher.value / 100)} OFF`
        : '15% OFF',
    };
  } else if (primaryCategory) {
    tailoredBanner = {
      kicker: `TAILORED FOR YOUR TENDENCIES · ${tendencies.personaLabel.toUpperCase()}`,
      title: `Curated ${primaryCategory} Upgrades & Partner Tools`,
      subtitle: `${tendencies.personaSummary}. Use code ${
        tailoredVoucher?.code || 'MEVOSPRING'
      } on qualifying South African orders with free courier delivery over R 1,500.`,
      ctaText: `Shop ${primaryCategory}`,
      targetCategory: primaryCategory,
      recommendedCouponCode: tailoredVoucher?.code,
      discountBadgeText: tailoredVoucher
        ? tailoredVoucher.type === 'PERCENTAGE'
          ? `${tailoredVoucher.value}% OFF`
          : `R ${Math.round(tailoredVoucher.value / 100)} OFF`
        : undefined,
    };
  } else {
    tailoredBanner = {
      kicker: 'MEVO TECH PERSONALIZED PROMOTIONS',
      title: 'Precision Computing & Pro Studio Deals Tailored to You',
      subtitle: `Apply code ${tailoredVoucher?.code || 'MEVO150'} for instant savings on Sandton-stocked hardware.`,
      ctaText: 'Browse All Departments',
      targetCategory: 'Computers & Laptops',
      recommendedCouponCode: tailoredVoucher?.code || 'MEVO150',
      discountBadgeText: 'R150 OFF',
    };
  }

  // 4. Rank & strictly filter Third-Party Ad Offers (SOFTWARE & SUPPORT ONLY; ZERO STORE HARDWARE)
  const validOffers = (input.thirdPartyAds || []).filter(
    (offer) => offer.isActive && validateThirdPartyAdOffer(offer, input.products).valid
  );

  const targetedThirdPartyAds: TargetedThirdPartyAd[] = validOffers
    .map((offer) => {
      let matchScore = offer.priority || 5;
      const matchedCategories: string[] = [];

      const normalizedTargets = new Set(offer.targetCategories.map((c) => canonicalizeCategory(c)));
      for (const aff of tendencies.topCategories) {
        const canonicalAff = canonicalizeCategory(aff.category);
        if (normalizedTargets.has(canonicalAff)) {
          matchScore += Math.min(60, aff.score);
          matchedCategories.push(canonicalAff);
        }
      }

      if (input.contextCategory) {
        const canonicalCtx = canonicalizeCategory(input.contextCategory);
        if (normalizedTargets.has(canonicalCtx)) {
          matchScore += 35;
          if (!matchedCategories.includes(canonicalCtx)) {
            matchedCategories.unshift(canonicalCtx);
          }
        }
      }

      if (offer.targetSignals?.includes('abandonment_risk') && tendencies.abandonmentRisk === 'high') {
        matchScore += 20;
      }
      if (offer.targetSignals?.includes('high_spend') && (tendencies.spendTier === 'enthusiast' || tendencies.spendTier === 'enterprise')) {
        matchScore += 18;
      }
      if (offer.targetSignals?.includes('ticket_history') && (input.supportTickets?.length || 0) > 0) {
        matchScore += 25;
      }

      const categoryLabel = matchedCategories[0] || primaryCategory;
      const matchReason = categoryLabel
        ? `${offer.offerType === 'support' ? 'IT Support' : 'Software'} paired with your ${categoryLabel} interest`
        : `${offer.offerType === 'support' ? 'Managed IT Support' : 'Essential Software Utility'} for SA workstations`;

      return {
        ...offer,
        matchScore,
        matchReason,
        matchedCategories,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);

  return {
    tendencies,
    tailoredBanner,
    tailoredVoucher,
    recommendedProductIds: scoredProducts.map((s) => s.id),
    recommendedReasons,
    targetedThirdPartyAds,
    generatedAt: new Date().toISOString(),
  };
}
