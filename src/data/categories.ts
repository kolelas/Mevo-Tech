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
    tagline: 'High-Throughput Mobile & Desktop Computing for Creators, Engineers & Professionals',
    description:
      'From carbon-magnesium executive ultrabooks to liquid-cooled multi-core precision workstations. Engineered with high-efficiency architectures, factory-calibrated displays, all-day battery resilience, and comprehensive hardware warranties.',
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
      { label: 'Architecture', value: 'Intel Core Ultra & AMD Ryzen AI' },
      { label: 'Graphics Options', value: 'NVIDIA RTX 40-Series & Pro GPUs' },
      { label: 'Display Panel', value: 'Factory Calibrated 3.2K / 2.8K OLED' },
      { label: 'Warranty', value: '2-Year Direct Hardware Warranty' },
    ],
    buyingAdvice: [
      {
        question: 'How do Mevo laptops and mobile workstations handle heavy compute workloads?',
        answer:
          'Our StudioBook and AeroBook systems feature high-density battery banks paired with hybrid performance cores and dedicated vapour-chamber thermal loops. They maintain sustained turbo clocks during video rendering, 3D modeling, and local AI tasks without thermal throttling.',
      },
      {
        question: 'Are RAM and internal storage expandable?',
        answer:
          'While select ultrabooks feature high-bandwidth soldered LPDDR5X memory, custom towers and workstations feature accessible DIMM/SO-DIMM slots and dual M.2 PCIe NVMe expansion bays for seamless post-purchase upgrades.',
      },
    ],
  },
  {
    id: 'personal-electronics-gadgets',
    slug: 'personal-electronics-gadgets',
    dbCategory: 'Personal Electronics & Gadgets',
    name: 'Personal Electronics & Smart Gadgets',
    shortName: 'Gadgets & Mobile',
    tagline: 'Flagship Mobile Hardware, Wearables & Intelligent Personal Technology',
    description:
      'Stay connected, productive, and aware with state-of-the-art smartphones, color-accurate e-readers, AMOLED fitness smartwatches, stabilized action cameras, and next-generation smart wearables.',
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
      { label: 'Display Tech', value: '120Hz LTPO AMOLED & E-Ink Carta' },
      { label: 'Connectivity', value: '5G Sub-6, eSIM & Bluetooth 5.4' },
      { label: 'Ingress Rating', value: 'IP68 Water & Dust Resistance' },
      { label: 'Fast Charge', value: 'Up to 100W SuperVOOC & Qi2' },
    ],
    buyingAdvice: [
      {
        question: 'Are smartphones and tablets sold with local carrier compatibility?',
        answer:
          'Yes. All mobile devices support global 5G/4G LTE bands (B1, B3, B7, B8, B20, B28) compatible with Vodacom, MTN, Telkom, Cell C, Rain, and international GSM roaming networks.',
      },
      {
        question: 'What battery lifespan can I expect from smartwatches and fitness wearables?',
        answer:
          'With energy-efficient dual-chip architectures and optimized AMOLED displays, our curated smartwatches deliver between 48 hours in full continuous GPS mode to 14 days in smart power-saving mode.',
      },
    ],
  },
  {
    id: 'home-office-electronics',
    slug: 'home-office-electronics',
    dbCategory: 'Home & Office Electronics',
    name: 'Home & Office Electronics',
    shortName: 'Home & Office',
    tagline: 'Intelligent Automation, Cinematic Media & Modern Workplace Infrastructure',
    description:
      'Upgrade your living and working environment with 4K laser projectors, high-definition smart TVs, high-yield wireless office document centers, smart perimeter security cameras, and automated environmental monitoring.',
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
      { label: 'Visual Engine', value: '4K Ultra-Short Throw Laser & Mini-LED' },
      { label: 'Print Yield', value: 'Precision Ink-Tank with Auto-Duplex' },
      { label: 'Security', value: 'End-to-End Encrypted RTSP / HomeKit' },
      { label: 'Automation', value: 'Matter & Thread Protocol Support' },
    ],
    buyingAdvice: [
      {
        question: 'How do smart security cameras perform during power interruptions?',
        answer:
          'Our smart security solutions support integrated rechargeable backup cells and PoE (Power over Ethernet) connectivity, running seamlessly off a central battery backup or mini-UPS.',
      },
    ],
  },
  {
    id: 'computer-components-upgrades',
    slug: 'computer-components-upgrades',
    dbCategory: 'Computer Components & Upgrades',
    name: 'Computer Components & Performance Upgrades',
    shortName: 'PC Components',
    tagline: 'Enthusiast Processors, Thermal Systems, Power Delivery & Add-In Cards',
    description:
      'Custom build or upgrade your desktop rig. Sourced directly from premier silicon fabs: multi-threaded CPUs, ray-tracing graphics accelerators, PCIe 5.0 motherboards, ultra-low-latency DDR5 memory kits, and 80-Plus Titanium power supplies.',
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
      { label: 'PCIe Generation', value: 'PCIe 5.0 x16 & M.2 Full Bandwidth' },
      { label: 'Memory Standard', value: 'DDR5 6000MHz+ AMD EXPO / Intel XMP' },
      { label: 'Thermal Capacity', value: '360mm AIO & Copper Heatsinks' },
      { label: 'Power Efficiency', value: '80 PLUS Gold & Platinum ATX 3.1' },
    ],
    buyingAdvice: [
      {
        question: 'How do I choose the correct power supply wattage for modern GPUs?',
        answer:
          'Modern graphics cards feature transient power spikes. We recommend minimum 850W ATX 3.0 / PCIe 5.0 PSUs with native 12V-2x6 / 12VHPWR connectors for RTX 4070 and above.',
      },
    ],
  },
  {
    id: 'monitors-displays',
    slug: 'monitors-displays',
    dbCategory: 'Monitors & Displays',
    name: 'Curved OLED & Creator Displays',
    shortName: 'Monitors & Displays',
    tagline: 'Quantum Dot OLED & IPS Black Reference Panels with True Color Fidelity',
    description:
      'Experience infinite contrast ratios, razor-sharp 0.03ms pixel response times, and hardware color calibration. Whether editing 4K HDR broadcast footage or running multi-window engineering suites, Lumina displays deliver unmatched visual clarity and single-cable docking.',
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
      { label: 'Panel Type', value: 'QD-OLED, IPS Black & Fast IPS' },
      { label: 'Color Gamut', value: '99.3% DCI-P3 · Delta E < 1' },
      { label: 'Docking Hub', value: '96W USB-C KVM & Dual DisplayPort' },
      { label: 'Warranty', value: '3-Year Zero Stuck Pixel Guarantee' },
    ],
    buyingAdvice: [
      {
        question: 'Why choose QD-OLED over traditional IPS monitors?',
        answer:
          'Quantum Dot OLED panels illuminate each pixel individually, yielding true 0.000 nits blacks and an infinite static contrast ratio. Instantaneous 0.03ms pixel response eliminates ghosting.',
      },
      {
        question: 'Does the monitor support single-cable charging for Mac and PC?',
        answer:
          'Yes. Both our 34" Curved OLED and 27" 4K ColorMaster models feature Thunderbolt / USB-C with up to 96W Power Delivery, transmitting high-resolution video and peripheral data simultaneously.',
      },
    ],
  },
  {
    id: 'audio-headphones-peripherals',
    slug: 'audio-headphones-peripherals',
    dbCategory: 'Audio, Headphones & Peripherals',
    name: 'Audio, Headphones & Computer Peripherals',
    shortName: 'Headphones & Peripherals',
    tagline: 'Planar-Magnetic ANC Acoustics, Precision Mice & CNC Mechanical Keyboards',
    description:
      'Elevate your daily workstation tactile and acoustic experience. From wireless beryllium-diaphragm ANC headphones offering 45dB noise attenuation to gasket-mounted mechanical keyboards with hot-swappable switches and ergonomic gaming mice.',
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
      { label: 'Acoustic Driver', value: '40mm Beryllium & Planar Magnetic' },
      { label: 'Codec Support', value: 'Sony LDAC, aptX Lossless, AAC' },
      { label: 'Switch Options', value: 'Gateron Hot-Swap Mechanical' },
      { label: 'Chassis', value: 'CNC Anodized 6061 Aluminum' },
    ],
    buyingAdvice: [
      {
        question: 'Is LDAC high-resolution streaming supported on Android and Windows?',
        answer:
          'Yes, Aeon Elite supports 24-bit/96kHz LDAC lossless streaming natively on Android 8.0+ and via compatible transmitters on Windows and macOS.',
      },
    ],
  },
  {
    id: 'audio-studio-equipment',
    slug: 'audio-studio-equipment',
    dbCategory: 'Audio & Studio Equipment',
    name: 'Audio & Professional Studio Equipment',
    shortName: 'Studio & Pro Audio',
    tagline: 'Broadcast Microphones, Studio Reference Monitors, Mixers & MIDI Production Interfaces',
    description:
      'Engineered for recording artists, music producers, podcasters, and sound designers. Studio-grade condenser and dynamic microphones, ultra-low-noise preamps, multi-channel USB/Thunderbolt audio interfaces, analog/digital mixing desks, bi-amplified studio monitors, and tactile MIDI control surfaces.',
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
      { label: 'Microphone Types', value: 'Large-Diaphragm Condenser & Dynamic' },
      { label: 'Interface Conversion', value: '192kHz / 24-bit High-Resolution' },
      { label: 'Monitor Amplification', value: 'Class-D Bi-Amplified Active Monitors' },
      { label: 'Preamps', value: 'Ultra-Low Noise EIN -129dBu Discrete' },
    ],
    buyingAdvice: [
      {
        question: 'What is the difference between dynamic and condenser microphones for studio recording?',
        answer:
          'Dynamic microphones are robust, reject off-axis room reflections, and excel at podcasting, broadcast speech, and loud sources. Condenser microphones are highly sensitive, capturing nuanced vocal transients and acoustic instruments, requiring +48V phantom power.',
      },
      {
        question: 'Do USB audio interfaces work with all major DAWs on Windows and macOS?',
        answer:
          'Yes. Our audio interfaces include dedicated low-latency ASIO drivers for Windows and are fully CoreAudio class-compliant on macOS, integrating seamlessly with Pro Tools, Ableton Live, Logic Pro, FL Studio, and Cubase.',
      },
      {
        question: 'Why are active studio monitors preferred over consumer Hi-Fi speakers?',
        answer:
          'Consumer speakers artificially boost bass and treble. Studio reference monitors provide a flat, uncolored frequency response so your mix translates accurately across headphones, car audio systems, and club sound systems.',
      },
    ],
  },
  {
    id: 'car-audio-automotive-electronics',
    slug: 'car-audio-automotive-electronics',
    dbCategory: 'Car Audio & Automotive Electronics',
    name: 'Car Audio & Automotive Electronics',
    shortName: 'Car Audio & Auto',
    tagline: 'Audiophile Car Receivers, High-SPL Subwoofers, Class-D Amplifiers & In-Car Multimedia',
    description:
      'Transform your vehicle cockpit into an acoustic concert hall. Touchscreen multimedia head units with wireless Apple CarPlay and Android Auto, multi-channel DSP sound processors, high-SPL subwoofers, component speaker arrays, multi-channel amplifiers, dash cameras, and OEM wiring integration kits.',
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
      { label: 'Head Unit Connectivity', value: 'Wireless Apple CarPlay & Android Auto' },
      { label: 'Amplifier Topology', value: 'High-Efficiency Class-D Multi-Channel' },
      { label: 'DSP Processing', value: '31-Band Parametric EQ & Time Alignment' },
      { label: 'Dash Cam Recording', value: '4K Sony STARVIS 2 Night Vision HDR' },
    ],
    buyingAdvice: [
      {
        question: 'What is the role of a Digital Sound Processor (DSP) in car audio?',
        answer:
          'A car interior has irregular reflective surfaces and off-center listening positions. A DSP corrects speaker arrival times with millisecond time alignment, flattens cabin acoustic peaks with parametric EQ, and applies active crossover slopes.',
      },
      {
        question: 'Can aftermarket multimedia head units retain factory steering wheel controls?',
        answer:
          'Yes. Our head units and integration accessories support CAN-bus steering wheel control interfaces and include harness kits compatible with standard vehicle wiring harnesses.',
      },
      {
        question: 'Why install a dedicated car amplifier instead of relying on the head unit?',
        answer:
          'Built-in head unit chips typically output 15W to 20W RMS before clipping. Dedicated Class-D amplifiers deliver 75W to 150W+ RMS per channel, delivering dynamic punch, clarity at highway speeds, and lower distortion.',
      },
    ],
  },
  {
    id: 'networking-smart-home',
    slug: 'networking-smart-home',
    dbCategory: 'Networking & Smart Home',
    name: 'WiFi 7 Networking & Smart Home Infrastructure',
    shortName: 'Networking & Smart',
    tagline: 'Multi-Gigabit Tri-Band WiFi 7 Engineered for South African Fiber Connections',
    description:
      'Unlock the full speed of high-bandwidth fiber connections. Featuring 320MHz channel bandwidth, Multi-Link Operation (MLO), dual 10GbE multi-gig ethernet ports, managed PoE switches, and seamless whole-home mesh coverage.',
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
      { label: 'Wireless Standard', value: 'Tri-Band WiFi 7 (802.11be)' },
      { label: 'Wired Ports', value: 'Dual 10GbE WAN/LAN Ports' },
      { label: 'Max Throughput', value: '19 Gbps Aggregate Wireless' },
      { label: 'Coverage Area', value: 'Up to 350m² per unit' },
    ],
    buyingAdvice: [
      {
        question: 'Will WiFi 7 work with my existing phones and laptops?',
        answer:
          'Yes, WiFi 7 is fully backwards-compatible with WiFi 6, 6E, 5 (AC), and 2.4GHz smart devices. Existing devices benefit from improved stability and lower network latency.',
      },
    ],
  },
  {
    id: 'gaming-virtual-reality',
    slug: 'gaming-virtual-reality',
    dbCategory: 'Gaming & Virtual Reality',
    name: 'Gaming Rigs, VR & Simulation Hardware',
    shortName: 'Gaming & VR',
    tagline: 'Ultra-Low Latency Esports Peripherals, Sim Racing Cockpits & Immersive VR Systems',
    description:
      'Achieve peak competitive performance. 8,000Hz polling rate optical switches, standalone 4K VR headsets with pancake optics, direct-drive racing wheel bases, precision flight controls, and ergonomic battle station cockpits.',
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
      { label: 'Polling Rate', value: 'Up to 8,000Hz Ultra-Polling' },
      { label: 'VR Optics', value: 'Pancake Lenses & Dual 4K Micro-OLED' },
      { label: 'Force Feedback', value: 'Direct Drive 12Nm+ Torque' },
      { label: 'Console Link', value: 'PlayStation 5, Xbox Series X & PC' },
    ],
    buyingAdvice: [
      {
        question: 'What is the advantage of direct-drive sim racing steering wheels?',
        answer:
          'Direct-drive wheels connect the steering rim directly to an industrial servo motor without belts or gears, transmitting immediate tire scrub, kerb impacts, and force-feedback cues without mechanical play.',
      },
    ],
  },
  {
    id: 'storage-cables-accessories',
    slug: 'storage-cables-accessories',
    dbCategory: 'Storage, Cables & Accessories',
    name: 'High-Speed Storage, Interconnects & Accessories',
    shortName: 'Storage & Cables',
    tagline: '14,000 MB/s Gen5 NVMe Drives, Thunderbolt 4 Docks & Certified Interconnects',
    description:
      'Maximize data transfer rates for 8K video timelines, database queries, and AI model weights. PCIe 5.0 M.2 internal drives, IP67 rugged portable storage, 40Gbps Thunderbolt docking hubs, optical DisplayPort 2.1 cables, and high-endurance memory cards.',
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
      { label: 'Internal Speeds', value: 'Up to 14,000 MB/s Read' },
      { label: 'Portable Armor', value: 'IP67 Dust & 3m Drop-Proof' },
      { label: 'Docking Bandwidth', value: '40 Gbps Thunderbolt 4 / USB4' },
      { label: 'Cable Standards', value: 'HDMI 2.1b 48Gbps & DP 2.1 UHBR20' },
    ],
    buyingAdvice: [
      {
        question: 'Do I need a PCIe 5.0 motherboard for TeraSync Gen5 SSDs?',
        answer:
          'TeraSync Gen5 drives are backwards-compatible with PCIe 4.0 slots (operating at Gen4 ceiling of ~7,400 MB/s). Full 14,000 MB/s read speeds require an AMD AM5 or Intel 13th/14th Gen PCIe 5.0 M.2 slot.',
      },
    ],
  },
  {
    id: 'power-charging',
    slug: 'power-charging',
    dbCategory: 'Power & Charging',
    name: 'Power Delivery, Fast Charging & Battery Infrastructure',
    shortName: 'Power & Charging',
    tagline: 'GaN Fast Chargers, High-Capacity Power Stations & Clean Inverter UPS Systems',
    description:
      'Keep your high-draw workstations, mobile devices, and network infrastructure powered through any electrical grid event. Pure sine wave UPS systems, multi-port GaN desktop charging hubs, laptop power banks, and surge suppression units.',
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
      { label: 'Semiconductor', value: 'Gallium Nitride (GaN III) ICs' },
      { label: 'Max Output', value: '240W USB-C PD 3.1 Fast Charge' },
      { label: 'Inverter Waveform', value: 'Pure Sine Wave 0ms Transfer' },
      { label: 'Cell Chemistry', value: 'LiFePO4 3,000+ Life Cycles' },
    ],
    buyingAdvice: [
      {
        question: 'What size UPS is recommended to power a WiFi 7 router and fiber ONT?',
        answer:
          'A compact 30W to 65W DC mini-UPS with dedicated 12V and 9V barrel outputs will typically keep a fiber ONT and WiFi router online for 4 to 8 hours during power disruptions without noisy inverters.',
      },
      {
        question: 'Can GaN chargers safely charge both laptops and phones?',
        answer:
          'Yes. Advanced GaN III power controllers negotiate USB-PD protocols dynamically, safely providing 140W to high-draw laptops and ramping down to 20W/15W for phones and earbuds.',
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

