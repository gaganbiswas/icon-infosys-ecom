/**
 * Development demo data (CLAUDE.md §4 `npm run db:seed`). Never loaded in production.
 * Prices are illustrative, in paise (₹1 = 100 paise), GST included. Couriers and the returns window
 * are still open decisions (§13): these values exist only so the storefront has something to show.
 */
import type {
  AttributeType,
  CouponType,
  ProductType,
  ShippingMethodType,
} from "../src/generated/prisma/client.ts";

export interface SeedTaxClass {
  code: string;
  name: string;
  rateBasisPoints: number;
}

export interface SeedCategory {
  slug: string;
  name: string;
  children?: SeedCategory[];
}

export interface SeedAttribute {
  key: string;
  label: string;
  type: AttributeType;
  unit?: string;
  options?: string[];
  isFilterable?: boolean;
}

export interface SeedVariant {
  sku: string;
  name: string;
  priceMinor: number;
  compareAtPriceMinor?: number;
  stock: number;
  weightGrams?: number;
  options?: Record<string, string | number>;
}

export interface SeedProduct {
  slug: string;
  name: string;
  category: string;
  brand: string;
  type: ProductType;
  taxClass: string;
  shortDescription: string;
  description: string;
  specs: Record<string, string | number | boolean>;
  variants: SeedVariant[];
}

export interface SeedShippingMethod {
  code: string;
  name: string;
  description: string;
  type: ShippingMethodType;
  priceMinor: number;
  freeOverMinor?: number;
  countryCodes: string[];
  estimatedDaysMin?: number;
  estimatedDaysMax?: number;
  rateBands?: { maxWeightGrams: number; priceMinor: number }[];
}

export interface SeedCoupon {
  code: string;
  description: string;
  type: CouponType;
  value: number;
  minSpendMinor: number;
  maxUsesPerUser?: number;
}

export const TAX_CLASSES: SeedTaxClass[] = [
  // GST slabs after the September 2025 reform; computers, parts and software are 18 %.
  { code: "GST_18", name: "GST 18%", rateBasisPoints: 1800 },
  { code: "GST_5", name: "GST 5%", rateBasisPoints: 500 },
  { code: "GST_0", name: "Nil rated (0%)", rateBasisPoints: 0 },
];

export const CATEGORIES: SeedCategory[] = [
  {
    slug: "laptops",
    name: "Laptops",
    children: [
      { slug: "gaming-laptops", name: "Gaming Laptops" },
      { slug: "business-laptops", name: "Business Laptops" },
      { slug: "ultrabooks", name: "Ultrabooks" },
    ],
  },
  {
    slug: "components",
    name: "Components",
    children: [
      { slug: "cpus", name: "CPUs" },
      { slug: "gpus", name: "Graphics Cards" },
      { slug: "motherboards", name: "Motherboards" },
      { slug: "memory", name: "Memory (RAM)" },
      { slug: "storage", name: "Storage" },
      { slug: "power-supplies", name: "Power Supplies" },
      { slug: "cases", name: "Cases" },
      { slug: "cooling", name: "Cooling" },
    ],
  },
  {
    slug: "software",
    name: "Software",
    children: [
      { slug: "operating-systems", name: "Operating Systems" },
      { slug: "security-software", name: "Security" },
      { slug: "productivity-software", name: "Productivity" },
    ],
  },
  {
    slug: "accessories",
    name: "Accessories",
    children: [
      { slug: "keyboards", name: "Keyboards" },
      { slug: "mice", name: "Mice" },
      { slug: "monitors", name: "Monitors" },
      { slug: "headsets", name: "Headsets" },
      { slug: "cables", name: "Cables & Adapters" },
      { slug: "bags", name: "Bags & Sleeves" },
      { slug: "networking", name: "Networking" },
    ],
  },
];

/** Keyed by category slug. Child categories inherit their parent's attributes (resolved by the service). */
export const ATTRIBUTES: Record<string, SeedAttribute[]> = {
  laptops: [
    { key: "cpu_model", label: "Processor", type: "TEXT", isFilterable: true },
    { key: "ram_gb", label: "Memory", type: "NUMBER", unit: "GB", isFilterable: true },
    { key: "storage_gb", label: "Storage", type: "NUMBER", unit: "GB", isFilterable: true },
    { key: "gpu", label: "Graphics", type: "TEXT", isFilterable: true },
    { key: "screen_inches", label: "Screen size", type: "NUMBER", unit: "in", isFilterable: true },
    {
      key: "os",
      label: "Operating system",
      type: "ENUM",
      options: ["Windows 11 Home", "Windows 11 Pro", "macOS", "ChromeOS", "None"],
      isFilterable: true,
    },
  ],
  cpus: [
    { key: "cores", label: "Cores", type: "NUMBER", isFilterable: true },
    { key: "threads", label: "Threads", type: "NUMBER" },
    { key: "boost_clock_ghz", label: "Boost clock", type: "NUMBER", unit: "GHz" },
    {
      key: "socket",
      label: "Socket",
      type: "ENUM",
      options: ["AM5", "AM4", "LGA1700", "LGA1851"],
      isFilterable: true,
    },
  ],
  gpus: [
    { key: "chipset", label: "Chipset", type: "TEXT", isFilterable: true },
    { key: "vram_gb", label: "Video memory", type: "NUMBER", unit: "GB", isFilterable: true },
    { key: "tdp_w", label: "Board power", type: "NUMBER", unit: "W" },
  ],
  memory: [
    { key: "capacity_gb", label: "Capacity", type: "NUMBER", unit: "GB", isFilterable: true },
    {
      key: "memory_type",
      label: "Type",
      type: "ENUM",
      options: ["DDR4", "DDR5"],
      isFilterable: true,
    },
    { key: "speed_mts", label: "Speed", type: "NUMBER", unit: "MT/s" },
  ],
  storage: [
    { key: "capacity_gb", label: "Capacity", type: "NUMBER", unit: "GB", isFilterable: true },
    {
      key: "interface",
      label: "Interface",
      type: "ENUM",
      options: ["NVMe PCIe 4.0", "NVMe PCIe 5.0", "SATA"],
      isFilterable: true,
    },
  ],
  monitors: [
    { key: "screen_inches", label: "Screen size", type: "NUMBER", unit: "in", isFilterable: true },
    {
      key: "resolution",
      label: "Resolution",
      type: "ENUM",
      options: ["1920x1080", "2560x1440", "3840x2160"],
      isFilterable: true,
    },
    { key: "refresh_hz", label: "Refresh rate", type: "NUMBER", unit: "Hz", isFilterable: true },
  ],
};

export const BRANDS = [
  "Lenovo",
  "Dell",
  "HP",
  "ASUS",
  "AMD",
  "Intel",
  "Corsair",
  "Samsung",
  "Logitech",
  "Microsoft",
  "TP-Link",
];

export const PRODUCTS: SeedProduct[] = [
  {
    slug: "lenovo-legion-5-gaming-laptop",
    name: "Lenovo Legion 5 Gaming Laptop",
    category: "gaming-laptops",
    brand: "Lenovo",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "16-inch gaming laptop with RTX 4070 graphics and a 165 Hz display.",
    description:
      "A 16-inch gaming laptop with an Intel Core i7 processor, NVIDIA GeForce RTX 4070 graphics and a fast 165 Hz WQXGA display.",
    specs: {
      cpu_model: "Intel Core i7-14700HX",
      gpu: "NVIDIA GeForce RTX 4070",
      screen_inches: 16,
      os: "Windows 11 Home",
    },
    variants: [
      {
        sku: "LEN-LEG5-16-512",
        name: "16 GB RAM / 512 GB SSD",
        priceMinor: 12_499_000,
        stock: 8,
        weightGrams: 2_500,
        options: { ram_gb: 16, storage_gb: 512 },
      },
      {
        sku: "LEN-LEG5-32-1TB",
        name: "32 GB RAM / 1 TB SSD",
        priceMinor: 14_999_000,
        compareAtPriceMinor: 16_499_000,
        stock: 3,
        weightGrams: 2_500,
        options: { ram_gb: 32, storage_gb: 1_000 },
      },
    ],
  },
  {
    slug: "dell-xps-13-laptop",
    name: "Dell XPS 13 Laptop",
    category: "ultrabooks",
    brand: "Dell",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "Compact 13.4-inch ultrabook with all-day battery life.",
    description:
      "A thin and light 13.4-inch laptop with an Intel Core Ultra processor and a bright FHD+ display.",
    specs: {
      cpu_model: "Intel Core Ultra 7 155H",
      gpu: "Intel Arc Graphics",
      screen_inches: 13.4,
      os: "Windows 11 Home",
    },
    variants: [
      {
        sku: "DEL-XPS13-16-512",
        name: "16 GB RAM / 512 GB SSD",
        priceMinor: 11_999_000,
        stock: 6,
        weightGrams: 1_200,
        options: { ram_gb: 16, storage_gb: 512 },
      },
    ],
  },
  {
    slug: "hp-elitebook-840-laptop",
    name: "HP EliteBook 840 Business Laptop",
    category: "business-laptops",
    brand: "HP",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "14-inch business laptop with Windows 11 Pro.",
    description:
      "A durable 14-inch business laptop with enterprise security features and Windows 11 Pro.",
    specs: {
      cpu_model: "Intel Core Ultra 5 125U",
      gpu: "Intel Graphics",
      screen_inches: 14,
      os: "Windows 11 Pro",
    },
    variants: [
      {
        sku: "HP-EB840-16-512",
        name: "16 GB RAM / 512 GB SSD",
        priceMinor: 10_499_000,
        stock: 0,
        weightGrams: 1_400,
        options: { ram_gb: 16, storage_gb: 512 },
      },
    ],
  },
  {
    slug: "amd-ryzen-7-7800x3d-processor",
    name: "AMD Ryzen 7 7800X3D Processor",
    category: "cpus",
    brand: "AMD",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "8-core AM5 gaming processor with 3D V-Cache.",
    description:
      "An 8-core, 16-thread desktop processor for the AM5 socket with AMD 3D V-Cache technology.",
    specs: { cores: 8, threads: 16, boost_clock_ghz: 5, socket: "AM5" },
    variants: [
      { sku: "AMD-R7-7800X3D", name: "Boxed", priceMinor: 3_699_900, stock: 12, weightGrams: 400 },
    ],
  },
  {
    slug: "intel-core-i7-14700k-processor",
    name: "Intel Core i7-14700K Processor",
    category: "cpus",
    brand: "Intel",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "20-core LGA1700 desktop processor, unlocked.",
    description:
      "A 20-core (8 performance + 12 efficient) unlocked desktop processor for the LGA1700 socket.",
    specs: { cores: 20, threads: 28, boost_clock_ghz: 5.6, socket: "LGA1700" },
    variants: [
      { sku: "INT-I7-14700K", name: "Boxed", priceMinor: 3_949_900, stock: 1, weightGrams: 400 },
    ],
  },
  {
    slug: "asus-tuf-geforce-rtx-4070-ti-super",
    name: "ASUS TUF Gaming GeForce RTX 4070 Ti SUPER",
    category: "gpus",
    brand: "ASUS",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "16 GB graphics card for high-refresh 1440p gaming.",
    description:
      "A triple-fan graphics card based on the NVIDIA GeForce RTX 4070 Ti SUPER with 16 GB of GDDR6X memory.",
    specs: { chipset: "GeForce RTX 4070 Ti SUPER", vram_gb: 16, tdp_w: 285 },
    variants: [
      {
        sku: "ASU-TUF-4070TIS-16G",
        name: "16 GB GDDR6X",
        priceMinor: 8_499_900,
        compareAtPriceMinor: 9_299_900,
        stock: 4,
        weightGrams: 1_800,
      },
    ],
  },
  {
    slug: "corsair-vengeance-ddr5-memory",
    name: "Corsair Vengeance DDR5 Memory Kit",
    category: "memory",
    brand: "Corsair",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "Dual-channel DDR5 desktop memory kit.",
    description: "A two-module DDR5 desktop memory kit with an aluminium heat spreader.",
    specs: { memory_type: "DDR5", speed_mts: 6000 },
    variants: [
      {
        sku: "COR-VEN-D5-32-6000",
        name: "32 GB (2 × 16 GB)",
        priceMinor: 1_099_900,
        stock: 20,
        weightGrams: 100,
        options: { capacity_gb: 32 },
      },
      {
        sku: "COR-VEN-D5-64-6000",
        name: "64 GB (2 × 32 GB)",
        priceMinor: 2_099_900,
        stock: 9,
        weightGrams: 100,
        options: { capacity_gb: 64 },
      },
    ],
  },
  {
    slug: "samsung-990-pro-nvme-ssd",
    name: "Samsung 990 PRO NVMe SSD",
    category: "storage",
    brand: "Samsung",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "PCIe 4.0 M.2 SSD with up to 7,450 MB/s reads.",
    description: "A PCIe 4.0 NVMe M.2 solid-state drive for desktops, laptops and PlayStation 5.",
    specs: { interface: "NVMe PCIe 4.0" },
    variants: [
      {
        sku: "SAM-990PRO-1TB",
        name: "1 TB",
        priceMinor: 1_049_900,
        stock: 15,
        weightGrams: 50,
        options: { capacity_gb: 1_000 },
      },
      {
        sku: "SAM-990PRO-2TB",
        name: "2 TB",
        priceMinor: 1_799_900,
        stock: 7,
        weightGrams: 50,
        options: { capacity_gb: 2_000 },
      },
      {
        sku: "SAM-990PRO-4TB",
        name: "4 TB",
        priceMinor: 3_499_900,
        stock: 0,
        weightGrams: 50,
        options: { capacity_gb: 4_000 },
      },
    ],
  },
  {
    slug: "logitech-mx-master-3s-mouse",
    name: "Logitech MX Master 3S Wireless Mouse",
    category: "mice",
    brand: "Logitech",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "Quiet-click ergonomic wireless mouse.",
    description:
      "An ergonomic wireless mouse with quiet clicks, an 8K DPI sensor and MagSpeed scrolling.",
    specs: {},
    variants: [
      {
        sku: "LOG-MXM3S-GRAPHITE",
        name: "Graphite",
        priceMinor: 999_500,
        stock: 25,
        weightGrams: 300,
        options: { colour: "Graphite" },
      },
      {
        sku: "LOG-MXM3S-PALEGREY",
        name: "Pale Grey",
        priceMinor: 999_500,
        stock: 10,
        weightGrams: 300,
        options: { colour: "Pale Grey" },
      },
    ],
  },
  {
    slug: "logitech-mx-keys-s-keyboard",
    name: "Logitech MX Keys S Wireless Keyboard",
    category: "keyboards",
    brand: "Logitech",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "Backlit wireless keyboard with US English layout.",
    description: "A full-size wireless keyboard with smart backlighting and a US English layout.",
    specs: {},
    variants: [
      {
        sku: "LOG-MXKEYS-S-US",
        name: "US English layout",
        priceMinor: 1_199_500,
        stock: 14,
        weightGrams: 900,
      },
    ],
  },
  {
    slug: "dell-ultrasharp-27-4k-monitor",
    name: "Dell UltraSharp 27 4K Monitor",
    category: "monitors",
    brand: "Dell",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "27-inch 4K IPS monitor with USB-C hub.",
    description:
      "A 27-inch 4K IPS monitor with factory colour calibration and a USB-C hub with 90 W charging.",
    specs: { screen_inches: 27, resolution: "3840x2160", refresh_hz: 60 },
    variants: [
      {
        sku: "DEL-U2723QE",
        name: "27-inch 4K",
        priceMinor: 5_499_900,
        stock: 5,
        weightGrams: 9_000,
      },
    ],
  },
  {
    slug: "tp-link-archer-ax55-router",
    name: "TP-Link Archer AX55 Wi-Fi 6 Router",
    category: "networking",
    brand: "TP-Link",
    type: "PHYSICAL",
    taxClass: "GST_18",
    shortDescription: "Dual-band AX3000 Wi-Fi 6 router.",
    description: "A dual-band AX3000 Wi-Fi 6 router with four gigabit LAN ports.",
    specs: {},
    variants: [
      {
        sku: "TPL-ARCHER-AX55",
        name: "AX3000",
        priceMinor: 699_900,
        stock: 18,
        weightGrams: 1_000,
      },
    ],
  },
  // Digital products: stock = available license keys (§15.3). Keys are uploaded through the admin
  // panel (Milestone 8), so these start at 0 and cannot be bought until a key pool exists.
  {
    slug: "microsoft-windows-11-home",
    name: "Microsoft Windows 11 Home",
    category: "operating-systems",
    brand: "Microsoft",
    type: "DIGITAL",
    taxClass: "GST_18",
    shortDescription: "Digital licence key, delivered by email.",
    description: "A Windows 11 Home licence for one PC, delivered as a digital key after payment.",
    specs: {},
    variants: [
      { sku: "MS-WIN11-HOME-ESD", name: "Digital licence", priceMinor: 1_499_900, stock: 0 },
    ],
  },
  {
    slug: "microsoft-365-personal",
    name: "Microsoft 365 Personal (12 months)",
    category: "productivity-software",
    brand: "Microsoft",
    type: "DIGITAL",
    taxClass: "GST_18",
    shortDescription: "12-month subscription for one person.",
    description:
      "Word, Excel, PowerPoint, Outlook and 1 TB of OneDrive storage for one person for 12 months.",
    specs: {},
    variants: [{ sku: "MS-365-PERSONAL-12M", name: "12 months", priceMinor: 489_900, stock: 0 }],
  },
];

export const SHIPPING_METHODS: SeedShippingMethod[] = [
  {
    code: "STANDARD",
    name: "Standard delivery",
    description: "3–7 working days. Free on orders over ₹2,999.",
    type: "FLAT_RATE",
    priceMinor: 9_900,
    freeOverMinor: 299_900,
    countryCodes: ["IN"],
    estimatedDaysMin: 3,
    estimatedDaysMax: 7,
  },
  {
    code: "EXPRESS",
    name: "Express delivery",
    description: "1–3 working days to most cities.",
    type: "FLAT_RATE",
    priceMinor: 24_900,
    countryCodes: ["IN"],
    estimatedDaysMin: 1,
    estimatedDaysMax: 3,
  },
  {
    code: "HEAVY",
    name: "Large item delivery",
    description: "Priced by parcel weight.",
    type: "WEIGHT_BASED",
    priceMinor: 0,
    countryCodes: ["IN"],
    estimatedDaysMin: 4,
    estimatedDaysMax: 8,
    rateBands: [
      { maxWeightGrams: 5_000, priceMinor: 19_900 },
      { maxWeightGrams: 15_000, priceMinor: 39_900 },
      { maxWeightGrams: 30_000, priceMinor: 69_900 },
    ],
  },
  {
    code: "CLICK_COLLECT",
    name: "Click & collect",
    description: "Collect from our store, usually ready the next working day.",
    type: "CLICK_AND_COLLECT",
    priceMinor: 0,
    countryCodes: ["IN"],
  },
];

export const COUPONS: SeedCoupon[] = [
  {
    code: "WELCOME10",
    description: "10% off a first order over ₹2,999.",
    type: "PERCENTAGE",
    value: 1_000,
    minSpendMinor: 299_900,
    maxUsesPerUser: 1,
  },
];

export const CMS_PAGES = [
  { slug: "about", title: "About Icon Infosys" },
  { slug: "delivery", title: "Delivery information" },
  { slug: "returns", title: "Returns and refunds" },
  { slug: "privacy", title: "Privacy policy" },
  { slug: "terms", title: "Terms and conditions" },
];

export const SETTINGS: Record<string, unknown> = {
  "checkout.reservation_minutes": 15,
  "store.default_currency": "INR",
  // GST place of supply: CGST + SGST within this state, IGST to every other state (ISO 3166-2).
  "tax.registered_state": "IN-WB",
};
