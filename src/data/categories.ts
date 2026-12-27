export interface SubCategoryConfig {
  id: string;
  name: string;
  description?: string;
}

export interface CategoryConfig {
  id: string;
  slug: string;
  dbCategory: string;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  heroImage: string;
  iconName:
    | 'Laptop'
    | 'Smartphone'
    | 'Tv'
    | 'Cpu'
    | 'Monitor'
    | 'Headphones'
    | 'Mic'
    | 'Car'
    | 'Wifi'
    | 'Gamepad2'
    | 'HardDrive'
    | 'Zap';
  subCategories: string[];
  subCategoryConfigs?: SubCategoryConfig[];
  legacyAliases: string[];
  highlights: { label: string; value: string }[];
  buyingAdvice: {
    question: string;
    answer: string;
  }[];
}

export const APPROVED_CATEGORY_NAMES = [
  'Computers & Laptops',
  'Personal Electronics & Gadgets',
  'Home & Office Electronics',
  'Computer Components & Upgrades',
  'Monitors & Displays',
  'Audio, Headphones & Peripherals',
  'Audio & Studio Equipment',
  'Car Audio & Automotive Electronics',
  'Networking & Smart Home',
  'Gaming & Virtual Reality',
  'Storage, Cables & Accessories',
  'Power & Charging',
] as const;

export type ApprovedCategory = (typeof APPROVED_CATEGORY_NAMES)[number];

export const CATEGORIES_DATA: CategoryConfig[] = [
  {
    id: 'computers-laptops',
    slug: 'computers-laptops',
    dbCategory: 'Computers & Laptops',
    name: 'Computers & Mobile Workstations',
    shortName: 'Computers & Laptops',
    tagline: 'Laptops, Ultrabooks, Desktop PCs & Workstations for Work and Study',
    description:
      'Browse laptops, portable ultrabooks, desktop PCs, mini PCs, and workstation systems. Refer to each product listing for exact processor, graphics, memory, display, battery, and warranty details, which vary by model and supplier.',
    heroImage: '/src/assets/images/product_laptop_pro_1793053698062.jpg',
    iconName: 'Laptop',
    subCategories: [
      'All Computers & Laptops',
      'Creator & Mobile Workstations',
      'Laptops & Notebooks',
      'Ultrabooks & Portables',
      'Custom Precision Workstations',
      'Desktop PCs & All-in-Ones',
      'Mini PCs & SFF Systems',
    ],
    legacyAliases: [
      'Laptops & Notebooks',
      'Desktops & Workstations',
      'Laptops & Mobile Workstations',
      'Custom Precision Workstations',
    ],
    highlights: [
      { label: 'Form Factors', value: 'Laptops, Desktops & Mini PCs' },
      { label: 'Specifications', value: 'Listed per individual model' },
      { label: 'Upgradeability', value: 'Varies by chassis & design' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'What should I check before choosing a laptop or workstation?',
        answer:
          'Compare processor class, memory capacity, storage type, cooling design, and display specs listed on the individual product page against the software you run. Sustained performance and battery life vary by workload and configuration.',
      },
      {
        question: 'Are RAM and internal storage expandable?',
        answer:
          'Upgradeability depends on the specific model. Many thin-and-light laptops use soldered memory, while select desktop PCs and workstations provide accessible RAM slots and M.2/SATA storage bays. Check each listing before purchasing.',
      },
    ],
  },
  {
    id: 'personal-electronics-gadgets',
    slug: 'personal-electronics-gadgets',
    dbCategory: 'Personal Electronics & Gadgets',
    name: 'Personal Electronics & Smart Gadgets',
    shortName: 'Gadgets & Mobile',
    tagline: 'Mobile Devices, Tablets, Wearables & Portable Everyday Electronics',
    description:
      'Explore smartphones, tablets, e-readers, smartwatches, action cameras, handheld devices, and wearables. Exact display specs, network bands, charging standards, ingress ratings, and warranty coverage depend on the individual product and supplier.',
    heroImage: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=1200&q=80',
    iconName: 'Smartphone',
    subCategories: [
      'All Personal Electronics',
      'Smartphones',
      'Tablets & E-Readers',
      'Smartwatches & Fitness Trackers',
      'Action Cameras & Drones',
      'Handheld Consoles & Portable Tech',
      'Smart Glasses & Wearables',
    ],
    legacyAliases: ['Smartphones & Tablets', 'Wearables', 'Smartwatches & Tablets', 'Personal Electronics', 'Gadgets'],
    highlights: [
      { label: 'Device Range', value: 'Phones, Tablets & Wearables' },
      { label: 'Connectivity', value: 'Check model bands & SIM specs' },
      { label: 'Durability', value: 'See listing ingress rating' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'How do I confirm mobile network and carrier compatibility?',
        answer:
          'Supported 4G/5G frequency bands, SIM slot formats, and eSIM availability vary by device model and regional variant. Check the bands listed on the product page against your carrier’s supported frequencies before ordering.',
      },
      {
        question: 'How much battery life can I expect from smartwatches and wearables?',
        answer:
          'Battery runtime varies significantly by device model, screen type, brightness, GPS usage, and enabled sensors. Refer to the manufacturer specifications provided on each individual product page.',
      },
    ],
  },
  {
    id: 'home-office-electronics',
    slug: 'home-office-electronics',
    dbCategory: 'Home & Office Electronics',
    name: 'Home & Office Electronics',
    shortName: 'Home & Office',
    tagline: 'Displays, Projectors, Office Printers & Everyday Smart Electronics',
    description:
      'Browse smart TVs, projectors, printers, scanners, smart lighting, security cameras, and office accessories. Features, ecosystem compatibility, backup power options, and warranty terms depend on the selected model and supplier.',
    heroImage: 'https://images.unsplash.com/photo-1593784991095-a205069470b6?w=1200&q=80',
    iconName: 'Tv',
    subCategories: [
      'All Home & Office',
      'Smart TVs & Media Streamers',
      'Projectors & Projection Screens',
      'Office Printers & Scanners',
      'Smart Lighting & Plugs',
      'Security Cameras & Smart Doorbells',
      'Electronic Weather Stations & Clocks',
    ],
    legacyAliases: [],
    highlights: [
      { label: 'Categories', value: 'AV, Printing & Home Devices' },
      { label: 'Connectivity', value: 'Model-dependent wired/wireless' },
      { label: 'Ecosystems', value: 'Check listing compatibility' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'What should I check for smart security cameras during power outages?',
        answer:
          'Backup power support varies by model. Some cameras include built-in batteries or support PoE off a connected UPS, while mains-powered models stop recording when power is lost. Confirm power requirements on the product page.',
      },
    ],
  },
  {
    id: 'computer-components-upgrades',
    slug: 'computer-components-upgrades',
    dbCategory: 'Computer Components & Upgrades',
    name: 'Computer Components & Performance Upgrades',
    shortName: 'PC Components',
    tagline: 'Processors, Graphics Cards, Motherboards, Memory, Cooling & Power Supplies',
    description:
      'Find desktop components for custom builds and upgrades, including CPUs, GPUs, motherboards, DDR4/DDR5 RAM, power supplies, cases, and cooling hardware. Verify socket, clearance, power, and warranty details on each product listing.',
    heroImage: 'https://images.unsplash.com/photo-1587202372775-e229f172b9d7?w=1200&q=80',
    iconName: 'Cpu',
    subCategories: [
      'All Components',
      'Processors (CPUs)',
      'Graphics Cards (GPUs)',
      'Motherboards',
      'DDR4 & DDR5 RAM',
      'Power Supplies (PSUs)',
      'PC Cases & Enclosures',
      'CPU Coolers & Case Fans',
    ],
    legacyAliases: ['Hardware Components'],
    highlights: [
      { label: 'Core Parts', value: 'CPUs, GPUs, RAM & Boards' },
      { label: 'Compatibility', value: 'Verify socket, DDR & clearance' },
      { label: 'Power Specs', value: 'Match GPU/CPU PSU requirements' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'How do I choose the right power supply wattage for a graphics card?',
        answer:
          'Check the official recommended PSU wattage and connector type published by the graphics card and CPU manufacturers, and leave headroom for peak system load and additional drives or peripherals.',
      },
    ],
  },
  {
    id: 'monitors-displays',
    slug: 'monitors-displays',
    dbCategory: 'Monitors & Displays',
    name: 'Monitors & Displays',
    shortName: 'Monitors & Displays',
    tagline: 'Desktop, Curved, Creator, Gaming & Portable USB-C Displays',
    description:
      'Compare monitors for productivity, creative workflows, gaming, and mobile setups. Panel technology, resolution, refresh rate, color coverage, USB-C Power Delivery, and pixel/hardware warranty policies differ by model and supplier.',
    heroImage: '/src/assets/images/product_monitor_ultrawide_1793053698041.jpg',
    iconName: 'Monitor',
    subCategories: [
      'All Monitors & Displays',
      'Curved OLED Displays',
      'Color-Critical Creator Monitors',
      'High-Refresh Gaming Monitors',
      '4K & UltraWide Monitors',
      'Portable USB-C Monitors',
      'Monitor Arms & Mounts',
    ],
    legacyAliases: ['Curved OLED & Creator Displays'],
    highlights: [
      { label: 'Panel Options', value: 'OLED, IPS, VA & Portable' },
      { label: 'Color & Speed', value: 'Specs listed per monitor' },
      { label: 'Ports & Power', value: 'Verify HDMI/DP/USB-C PD' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'How do OLED and IPS panels compare for mixed work and media?',
        answer:
          'OLED panels typically offer deep contrast and fast pixel response times, while IPS panels are widely used for bright office environments and consistent static text rendering. Compare brightness, coating, and warranty terms on each listing.',
      },
      {
        question: 'Does a USB-C monitor always charge a connected laptop?',
        answer:
          'Not all USB-C monitor ports supply laptop charging, and supported Power Delivery wattage varies by model. Confirm the exact USB-C PD rating and required video protocol (DisplayPort Alt Mode or Thunderbolt) before buying.',
      },
    ],
  },
  {
    id: 'audio-headphones-peripherals',
    slug: 'audio-headphones-peripherals',
    dbCategory: 'Audio, Headphones & Peripherals',
    name: 'Audio, Headphones & Computer Peripherals',
    shortName: 'Headphones & Peripherals',
    tagline: 'Headphones, Earbuds, Mechanical Keyboards, Mice & Desk Peripherals',
    description:
      'Browse wireless and wired headphones, true wireless earbuds, mechanical keyboards, precision mice, and everyday desk peripherals. Audio codecs, noise cancellation ratings, switch types, OS support, and warranties depend on each listed product.',
    heroImage: '/src/assets/images/product_headphones_anc_1793053698607.jpg',
    iconName: 'Headphones',
    subCategories: [
      'All Audio & Peripherals',
      'Wireless ANC Headphones',
      'True Wireless Earbuds',
      'Audiophile Wired Headphones',
      'Mechanical Keyboards',
      'Precision Mice & Trackballs',
      'Desk Mats & Peripherals',
    ],
    legacyAliases: ['Audio & Peripherals', 'Audiophile Gear & Peripherals'],
    highlights: [
      { label: 'Audio Range', value: 'Headphones, ANC & Earbuds' },
      { label: 'Codecs & ANC', value: 'See individual product specs' },
      { label: 'Input Gear', value: 'Keyboards, Mice & Desk Mats' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'How do I check Bluetooth codec compatibility with my phone or PC?',
        answer:
          'High-bitrate Bluetooth codecs (such as LDAC or aptX variants) must be supported by both the headphones and the source device operating system or transmitter. Verify both specifications prior to purchase.',
      },
    ],
  },
  {
    id: 'audio-studio-equipment',
    slug: 'audio-studio-equipment',
    dbCategory: 'Audio & Studio Equipment',
    name: 'Audio & Professional Studio Equipment',
    shortName: 'Studio & Pro Audio',
    tagline: 'Microphones, Audio Interfaces, Mixers, Studio Monitors & MIDI Gear',
    description:
      'Dedicated category for recording, podcasting, streaming, and music production equipment, including microphones, interfaces, mixers, studio reference monitors, MIDI controllers, and accessories. Technical specs, driver support, and DAW compatibility vary by model.',
    heroImage: 'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?w=1200&q=80',
    iconName: 'Mic',
    subCategories: [
      'All Studio Equipment',
      'Microphones & Broadcast Mics',
      'Audio Interfaces & Sound Cards',
      'Studio Mixers & Production Desks',
      'Studio Reference Monitors',
      'MIDI Controllers & Synthesizers',
      'Studio Recording Equipment',
      'Podcasting & Streaming Equipment',
      'Professional Audio Accessories',
    ],
    legacyAliases: ['Pro Audio & Studio', 'Studio Equipment'],
    highlights: [
      { label: 'Microphones', value: 'Dynamic, Condenser & Broadcast' },
      { label: 'Interfaces', value: 'Check sample rate & I/O specs' },
      { label: 'Monitoring', value: 'Active & passive options' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'What is the difference between dynamic and condenser microphones?',
        answer:
          'Dynamic microphones are commonly used for untreated rooms, speech, and loud sources because they tend to be less sensitive to ambient noise. Condenser microphones capture finer detail and generally require +48V phantom power from an interface or mixer.',
      },
      {
        question: 'How do I confirm DAW and operating system compatibility for an audio interface?',
        answer:
          'Driver requirements (such as ASIO on Windows or class-compliant USB audio on macOS) and supported DAW integrations differ by manufacturer and model. Check the individual product specifications and manufacturer support notes.',
      },
      {
        question: 'How do studio monitors differ from standard consumer speakers?',
        answer:
          'Studio reference monitors are designed to prioritize accuracy and neutral playback for mixing and editing rather than emphasized bass or treble. Room acoustics and placement still play a major role in real-world sound.',
      },
    ],
  },
  {
    id: 'car-audio-automotive-electronics',
    slug: 'car-audio-automotive-electronics',
    dbCategory: 'Car Audio & Automotive Electronics',
    name: 'Car Audio & Automotive Electronics',
    shortName: 'Car Audio & Auto',
    tagline: 'Head Units, Speakers, Subwoofers, Amplifiers, DSPs & Dash Cameras',
    description:
      'Dedicated department for in-car audio and automotive electronics, including head units, speakers, subwoofers, amplifiers, DSP processors, dash cameras, wiring harnesses, and installation accessories. Vehicle fitment and feature compatibility depend on the specific vehicle and product.',
    heroImage: 'https://images.unsplash.com/photo-1551522435-a13afa10f103?w=1200&q=80',
    iconName: 'Car',
    subCategories: [
      'All Car Audio',
      'Head Units & In-Dash Receivers',
      'Car Stereos & In-Car Multimedia',
      'Car Speakers & Component Sets',
      'Car Subwoofers & Enclosures',
      'Car Power Amplifiers',
      'Digital Sound Processors (DSP)',
      'Dash Cameras & Parking Cameras',
      'Wiring Harnesses & Installation Accessories',
    ],
    legacyAliases: ['Car Audio & Tech', 'Automotive Electronics'],
    highlights: [
      { label: 'In-Dash Units', value: 'Check chassis & phone support' },
      { label: 'Amplification', value: 'Match RMS & impedance ratings' },
      { label: 'Recording', value: 'Verify dash cam sensor & specs' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'What does a Digital Sound Processor (DSP) do in a car audio build?',
        answer:
          'A DSP lets installers tune speaker arrival timing, equalization, and crossover points to account for cabin reflections and off-center seating positions. Available bands and channels vary by DSP unit.',
      },
      {
        question: 'Will an aftermarket head unit keep factory steering wheel controls?',
        answer:
          'Steering wheel control retention depends on the head unit model, vehicle make/model/year, and whether a compatible CAN-bus or wiring adapter is used. Always verify vehicle fitment and required harness accessories before installing.',
      },
      {
        question: 'When should I consider adding a dedicated car amplifier?',
        answer:
          'External amplifiers provide more headroom and configurable crossover filtering than most factory or built-in head unit outputs. Match amplifier RMS ratings, speaker impedance, and wiring gauge carefully.',
      },
    ],
  },
  {
    id: 'networking-smart-home',
    slug: 'networking-smart-home',
    dbCategory: 'Networking & Smart Home',
    name: 'Networking & Smart Home Infrastructure',
    shortName: 'Networking & Smart',
    tagline: 'Routers, Mesh WiFi Systems, Switches, Access Points & NAS Devices',
    description:
      'Shop wireless routers, mesh WiFi kits, managed and unmanaged network switches, access points, NAS devices, and smart home hubs. Real-world throughput, port speeds, and coverage depend on the specific hardware, ISP line, and building layout.',
    heroImage: '/src/assets/images/category_wifi7_router_1793214079340.jpg',
    iconName: 'Wifi',
    subCategories: [
      'All Networking & Smart Home',
      'WiFi 7 & WiFi 6 Routers',
      'Mesh WiFi Systems',
      'Network Switches (Managed & Unmanaged)',
      'Network Attached Storage (NAS)',
      'Access Points & Range Extenders',
      'Smart Home Hubs & Controllers',
    ],
    legacyAliases: ['WiFi 7 Networking & Smart Infrastructure'],
    highlights: [
      { label: 'WiFi Standards', value: 'WiFi 6, 6E & 7 options' },
      { label: 'Wired Ports', value: 'Check WAN/LAN speeds per model' },
      { label: 'Coverage', value: 'Depends on layout & obstacles' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'Will a newer WiFi router work with older phones and laptops?',
        answer:
          'Modern WiFi standards are generally backwards-compatible with earlier WiFi client generations, though older devices will only connect at the maximum standard and speeds their own radios support.',
      },
    ],
  },
  {
    id: 'gaming-virtual-reality',
    slug: 'gaming-virtual-reality',
    dbCategory: 'Gaming & Virtual Reality',
    name: 'Gaming, VR & Simulation Hardware',
    shortName: 'Gaming & VR',
    tagline: 'PC Gaming Peripherals, VR Headsets, Controllers & Simulation Gear',
    description:
      'Explore PC gaming peripherals, VR headsets and accessories, controllers, racing/flight simulation hardware, and gaming seating. Polling rates, lens optics, force-feedback specs, and platform compatibility differ by product.',
    heroImage: 'https://images.unsplash.com/photo-1538481199705-c710c4e965fc?w=1200&q=80',
    iconName: 'Gamepad2',
    subCategories: [
      'All Gaming & VR',
      'PC Gaming Peripherals',
      'VR Headsets & VR Accessories',
      'Gaming Chairs & Cockpits',
      'Flight & Racing Simulators',
      'Game Controllers & Gamepads',
      'Console Accessories',
    ],
    legacyAliases: ['Gaming & Monitors', 'Gaming Gear'],
    highlights: [
      { label: 'Peripherals', value: 'Mice, Keyboards & Gamepads' },
      { label: 'VR & Sim', value: 'Specs listed per individual kit' },
      { label: 'Compatibility', value: 'Verify PC or console support' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'What is the difference between direct-drive and belt/gear-driven sim wheels?',
        answer:
          'Direct-drive wheel bases couple the steering rim directly to the motor shaft without intermediate belts or gears. Actual torque, mounting requirements, and console compatibility vary by model and ecosystem.',
      },
    ],
  },
  {
    id: 'storage-cables-accessories',
    slug: 'storage-cables-accessories',
    dbCategory: 'Storage, Cables & Accessories',
    name: 'Storage, Interconnects & Accessories',
    shortName: 'Storage & Cables',
    tagline: 'Internal NVMe SSDs, Portable Drives, Docks, Memory Cards & Cables',
    description:
      'Browse internal PCIe SSDs, portable drives, Thunderbolt and USB4 docks, display/data cables, enclosures, and memory cards. Transfer speeds, durability ratings, and bandwidth limits depend on both the accessory and the connected host port.',
    heroImage: '/src/assets/images/category_storage_ssd_1793214066602.jpg',
    iconName: 'HardDrive',
    subCategories: [
      'All Storage & Cables',
      'Internal PCIe NVMe SSDs',
      'Rugged Portable SSDs & Hard Drives',
      'Thunderbolt & USB4 Docks',
      'High-Speed Display & Data Cables',
      'SD & MicroSD Memory Cards',
      'Drive Enclosures & Adapters',
    ],
    legacyAliases: ['Storage Devices', 'Gen5 NVMe & Extreme Portable SSDs'],
    highlights: [
      { label: 'Drive Types', value: 'Internal NVMe & Portable Drives' },
      { label: 'Transfer Rates', value: 'Model & host-port dependent' },
      { label: 'Cables & Docks', value: 'Verify HDMI/DP/USB standards' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'Do I need a matching PCIe generation motherboard for an NVMe SSD?',
        answer:
          'PCIe NVMe drives are typically backwards-compatible with lower PCIe generation M.2 slots, but maximum sequential throughput is capped by the slower of the drive and the motherboard slot. Check cooling/heatsink clearance as well.',
      },
    ],
  },
  {
    id: 'power-charging',
    slug: 'power-charging',
    dbCategory: 'Power & Charging',
    name: 'Power Delivery, Charging & Battery Systems',
    shortName: 'Power & Charging',
    tagline: 'USB-C Chargers, Power Banks, UPS Units, Surge Protection & Power Stations',
    description:
      'Compare fast chargers, power banks, uninterruptible power supplies (UPS), surge protectors, wireless chargers, and portable power stations. Wattage, waveform, battery chemistry, runtime, and safety certifications vary by model and supplier.',
    heroImage: 'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?w=1200&q=80',
    iconName: 'Zap',
    subCategories: [
      'All Power & Charging',
      'GaN Fast Chargers & USB-C Adapters',
      'High-Capacity Power Banks',
      'Uninterruptible Power Supplies (UPS)',
      'Surge Protectors & Power Strips',
      'Wireless Charging Pads & Stands',
      'Solar & Portable Power Stations',
    ],
    legacyAliases: ['Accessories & Power', 'Power Solutions'],
    highlights: [
      { label: 'Charging', value: 'USB-C PD & Wireless Adapters' },
      { label: 'Backup Power', value: 'Check Wh/VA & waveform specs' },
      { label: 'Runtime', value: 'Depends on connected load' },
      { label: 'Warranty', value: 'Varies by product & supplier' },
    ],
    buyingAdvice: [
      {
        question: 'How should I size a mini-UPS for a router and fiber ONT?',
        answer:
          'Match the required DC output voltages and total wattage draw printed on your router and ONT power adapters. Actual runtime depends on the UPS battery capacity (Wh) and real-world power draw.',
      },
      {
        question: 'Can a high-wattage USB-C PD charger be used with phones and smaller devices?',
        answer:
          'Certified USB Power Delivery chargers negotiate voltage and current with the connected device, though actual charging speed depends on both the charger’s per-port rating and the device/cable limits.',
      },
    ],
  },
];

function slugifySubCategory(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Helper maps & functions
const ID_MAP = new Map<string, CategoryConfig>();
const SLUG_MAP = new Map<string, CategoryConfig>();
const DB_NAME_MAP = new Map<string, CategoryConfig>();
const ALIAS_MAP = new Map<string, CategoryConfig>();

for (const cat of CATEGORIES_DATA) {
  // Attach stable deterministic subcategory IDs (excluding synthetic 'All ...' filter labels)
  cat.subCategoryConfigs = cat.subCategories
    .filter((s) => !s.startsWith('All '))
    .map((name) => ({
      id: `${cat.id}:${slugifySubCategory(name)}`,
      name,
    }));

  ID_MAP.set(cat.id.toLowerCase(), cat);
  SLUG_MAP.set(cat.slug.toLowerCase(), cat);
  DB_NAME_MAP.set(cat.dbCategory.toLowerCase(), cat);
  for (const alias of cat.legacyAliases) {
    ALIAS_MAP.set(alias.toLowerCase(), cat);
    ALIAS_MAP.set(slugifySubCategory(alias), cat);
    ALIAS_MAP.set(
      alias
        .toLowerCase()
        .replace(/&/g, ' ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, ''),
      cat
    );
  }
}

export function getCategoryById(id?: string): CategoryConfig | undefined {
  if (!id) return undefined;
  return ID_MAP.get(id.trim().toLowerCase());
}

export function getCategoryBySlug(slug?: string): CategoryConfig | undefined {
  if (!slug) return undefined;
  return SLUG_MAP.get(slug.trim().toLowerCase());
}

export function resolveCategorySlug(slugOrAlias?: string): CategoryConfig | undefined {
  if (!slugOrAlias) return undefined;
  const clean = slugOrAlias.trim().toLowerCase();
  return (
    SLUG_MAP.get(clean) ||
    ID_MAP.get(clean) ||
    DB_NAME_MAP.get(clean) ||
    ALIAS_MAP.get(clean) ||
    ALIAS_MAP.get(slugifySubCategory(clean))
  );
}

export function getCategoryByDbName(name?: string): CategoryConfig | undefined {
  if (!name) return undefined;
  const clean = name.trim().toLowerCase();
  return (
    DB_NAME_MAP.get(clean) ||
    ALIAS_MAP.get(clean) ||
    SLUG_MAP.get(clean) ||
    ID_MAP.get(clean)
  );
}

export function canonicalizeCategory(name?: string): string {
  if (!name) return 'Computers & Laptops';
  const match = getCategoryByDbName(name);
  return match ? match.dbCategory : name.trim();
}

export function isValidCategory(name?: string): boolean {
  if (!name) return false;
  return Boolean(getCategoryByDbName(name));
}

export function getSubCategoriesForCategory(categoryName?: string): string[] {
  const cat = getCategoryByDbName(categoryName);
  if (!cat) return [];
  // Return subcategories excluding the synthetic 'All ...' item
  return cat.subCategories.filter((s) => !s.startsWith('All '));
}

export function getSubCategoryByName(
  categoryName?: string,
  subCategoryName?: string
): SubCategoryConfig | undefined {
  if (!categoryName || !subCategoryName) return undefined;
  const cat = getCategoryByDbName(categoryName);
  if (!cat?.subCategoryConfigs) return undefined;
  const cleanSub = subCategoryName.trim().toLowerCase();
  const cleanSlug = slugifySubCategory(subCategoryName);
  return cat.subCategoryConfigs.find(
    (s) =>
      s.name.toLowerCase() === cleanSub ||
      s.id.toLowerCase() === cleanSub ||
      s.id.endsWith(`:${cleanSlug}`)
  );
}

export function isValidSubCategory(categoryName: string, subCategoryName: string): boolean {
  const cleanSub = subCategoryName.trim();
  if (!cleanSub || cleanSub.toLowerCase().startsWith('all ')) return true;
  return Boolean(getSubCategoryByName(categoryName, cleanSub));
}

export function normalizeSubCategory(categoryName: string, subCategoryName?: string): string {
  const subs = getSubCategoriesForCategory(categoryName);
  if (!subCategoryName || !subCategoryName.trim()) {
    return subs[0] || 'General';
  }
  const matched = getSubCategoryByName(categoryName, subCategoryName);
  return matched ? matched.name : subs[0] || subCategoryName.trim();
}

