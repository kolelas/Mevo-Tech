-- Migration: 0001_category_expansion.sql
-- Safely and idempotently migrates legacy product, promotion, and partner ad categories
-- to the 12 approved MEVO TECH top-level categories and standardized subcategories.
-- Preserves all existing products, SKUs, prices, stock, and historical orders.

-- 1. Migrate legacy product categories & subcategories (never modifies sku, price_cents, or on_hand_quantity)
UPDATE products
SET category = 'Computers & Laptops',
    sub_category = CASE
      WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Creator & Workstation' THEN 'Creator & Mobile Workstations'
      WHEN sub_category = 'High Performance' THEN 'Custom Precision Workstations'
      WHEN sub_category = 'Compact Workstations' THEN 'Mini PCs & SFF Systems'
      ELSE sub_category
    END
WHERE category IN ('Laptops & Notebooks', 'Desktops & Workstations', 'Laptops & Mobile Workstations', 'Custom Precision Workstations');

UPDATE products
SET category = 'Personal Electronics & Gadgets'
WHERE category IN ('Smartphones & Tablets', 'Wearables', 'Smartwatches & Tablets', 'Personal Electronics', 'Gadgets');

UPDATE products
SET category = 'Computer Components & Upgrades'
WHERE category IN ('Hardware Components');

UPDATE products
SET category = 'Monitors & Displays',
    sub_category = CASE
      WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Curved OLED' THEN 'Curved OLED Displays'
      WHEN sub_category = 'Color-Critical Displays' THEN 'Color-Critical Creator Monitors'
      ELSE sub_category
    END
WHERE category IN ('Monitors & Displays', 'Curved OLED & Creator Displays')
  AND (
    category <> 'Monitors & Displays'
    OR sub_category IS NULL
    OR TRIM(sub_category) = ''
    OR sub_category IN ('Curved OLED', 'Color-Critical Displays')
  );

UPDATE products
SET category = 'Audio, Headphones & Peripherals',
    sub_category = CASE
      WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Over-Ear Headphones' THEN 'Wireless ANC Headphones'
      WHEN sub_category = 'Keyboards' THEN 'Mechanical Keyboards'
      ELSE sub_category
    END
WHERE category IN ('Audio & Peripherals', 'Audiophile Gear & Peripherals');

UPDATE products
SET category = 'Audio & Studio Equipment'
WHERE category IN ('Pro Audio & Studio', 'Studio Equipment');

UPDATE products
SET category = 'Car Audio & Automotive Electronics'
WHERE category IN ('Car Audio & Tech', 'Automotive Electronics');

UPDATE products
SET category = 'Networking & Smart Home',
    sub_category = CASE
      WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Routers & Mesh' THEN 'WiFi 7 & WiFi 6 Routers'
      ELSE sub_category
    END
WHERE category IN ('Networking & Smart Home', 'WiFi 7 Networking & Smart Infrastructure')
  AND (
    category <> 'Networking & Smart Home'
    OR sub_category IS NULL
    OR TRIM(sub_category) = ''
    OR sub_category = 'Routers & Mesh'
  );

UPDATE products
SET category = 'Gaming & Virtual Reality'
WHERE category IN ('Gaming & Monitors', 'Gaming Gear');

UPDATE products
SET category = 'Storage, Cables & Accessories',
    sub_category = CASE
      WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Internal SSDs' THEN 'Internal PCIe NVMe SSDs'
      WHEN sub_category = 'External & Portable SSDs' THEN 'Rugged Portable SSDs & Hard Drives'
      ELSE sub_category
    END
WHERE category IN ('Storage Devices', 'Gen5 NVMe & Extreme Portable SSDs');

UPDATE products
SET category = 'Power & Charging'
WHERE category IN ('Accessories & Power', 'Power Solutions');

-- Clean up any already-migrated category rows carrying legacy subcategory labels
UPDATE products SET sub_category = 'Creator & Mobile Workstations' WHERE category = 'Computers & Laptops' AND sub_category = 'Creator & Workstation';
UPDATE products SET sub_category = 'Custom Precision Workstations' WHERE category = 'Computers & Laptops' AND sub_category = 'High Performance';
UPDATE products SET sub_category = 'Mini PCs & SFF Systems' WHERE category = 'Computers & Laptops' AND sub_category = 'Compact Workstations';
UPDATE products SET sub_category = 'Wireless ANC Headphones' WHERE category = 'Audio, Headphones & Peripherals' AND sub_category = 'Over-Ear Headphones';
UPDATE products SET sub_category = 'Mechanical Keyboards' WHERE category = 'Audio, Headphones & Peripherals' AND sub_category = 'Keyboards';
UPDATE products SET sub_category = 'Internal PCIe NVMe SSDs' WHERE category = 'Storage, Cables & Accessories' AND sub_category = 'Internal SSDs';
UPDATE products SET sub_category = 'Rugged Portable SSDs & Hard Drives' WHERE category = 'Storage, Cables & Accessories' AND sub_category = 'External & Portable SSDs';

-- 2. Safely migrate promotions
UPDATE promotions
SET target_category = CASE
  WHEN target_category IN ('Laptops & Notebooks', 'Desktops & Workstations', 'Laptops & Mobile Workstations', 'Custom Precision Workstations') THEN 'Computers & Laptops'
  WHEN target_category IN ('Smartphones & Tablets', 'Wearables', 'Smartwatches & Tablets', 'Personal Electronics', 'Gadgets') THEN 'Personal Electronics & Gadgets'
  WHEN target_category IN ('Hardware Components') THEN 'Computer Components & Upgrades'
  WHEN target_category IN ('Curved OLED & Creator Displays') THEN 'Monitors & Displays'
  WHEN target_category IN ('Audio & Peripherals', 'Audiophile Gear & Peripherals') THEN 'Audio, Headphones & Peripherals'
  WHEN target_category IN ('Pro Audio & Studio', 'Studio Equipment') THEN 'Audio & Studio Equipment'
  WHEN target_category IN ('Car Audio & Tech', 'Automotive Electronics') THEN 'Car Audio & Automotive Electronics'
  WHEN target_category IN ('WiFi 7 Networking & Smart Infrastructure') THEN 'Networking & Smart Home'
  WHEN target_category IN ('Gaming & Monitors', 'Gaming Gear') THEN 'Gaming & Virtual Reality'
  WHEN target_category IN ('Storage Devices', 'Gen5 NVMe & Extreme Portable SSDs') THEN 'Storage, Cables & Accessories'
  WHEN target_category IN ('Accessories & Power', 'Power Solutions') THEN 'Power & Charging'
  ELSE target_category
END
WHERE target_category IN (
  'Laptops & Notebooks', 'Desktops & Workstations', 'Laptops & Mobile Workstations', 'Custom Precision Workstations',
  'Smartphones & Tablets', 'Wearables', 'Smartwatches & Tablets', 'Personal Electronics', 'Gadgets',
  'Hardware Components', 'Curved OLED & Creator Displays',
  'Audio & Peripherals', 'Audiophile Gear & Peripherals',
  'Pro Audio & Studio', 'Studio Equipment',
  'Car Audio & Tech', 'Automotive Electronics',
  'WiFi 7 Networking & Smart Infrastructure',
  'Gaming & Monitors', 'Gaming Gear',
  'Storage Devices', 'Gen5 NVMe & Extreme Portable SSDs',
  'Accessories & Power', 'Power Solutions'
);

-- 3. Safely migrate third_party_ads target_categories JSONB arrays using #>> '{}' text extraction
UPDATE third_party_ads
SET target_categories = (
  SELECT COALESCE(jsonb_agg(DISTINCT to_jsonb(
    CASE cat.value #>> '{}'
      WHEN 'Laptops & Notebooks' THEN 'Computers & Laptops'
      WHEN 'Desktops & Workstations' THEN 'Computers & Laptops'
      WHEN 'Laptops & Mobile Workstations' THEN 'Computers & Laptops'
      WHEN 'Custom Precision Workstations' THEN 'Computers & Laptops'
      WHEN 'Smartphones & Tablets' THEN 'Personal Electronics & Gadgets'
      WHEN 'Wearables' THEN 'Personal Electronics & Gadgets'
      WHEN 'Smartwatches & Tablets' THEN 'Personal Electronics & Gadgets'
      WHEN 'Personal Electronics' THEN 'Personal Electronics & Gadgets'
      WHEN 'Gadgets' THEN 'Personal Electronics & Gadgets'
      WHEN 'Hardware Components' THEN 'Computer Components & Upgrades'
      WHEN 'Curved OLED & Creator Displays' THEN 'Monitors & Displays'
      WHEN 'Audio & Peripherals' THEN 'Audio, Headphones & Peripherals'
      WHEN 'Audiophile Gear & Peripherals' THEN 'Audio, Headphones & Peripherals'
      WHEN 'Pro Audio & Studio' THEN 'Audio & Studio Equipment'
      WHEN 'Studio Equipment' THEN 'Audio & Studio Equipment'
      WHEN 'Car Audio & Tech' THEN 'Car Audio & Automotive Electronics'
      WHEN 'Automotive Electronics' THEN 'Car Audio & Automotive Electronics'
      WHEN 'WiFi 7 Networking & Smart Infrastructure' THEN 'Networking & Smart Home'
      WHEN 'Gaming & Monitors' THEN 'Gaming & Virtual Reality'
      WHEN 'Gaming Gear' THEN 'Gaming & Virtual Reality'
      WHEN 'Storage Devices' THEN 'Storage, Cables & Accessories'
      WHEN 'Gen5 NVMe & Extreme Portable SSDs' THEN 'Storage, Cables & Accessories'
      WHEN 'Accessories & Power' THEN 'Power & Charging'
      WHEN 'Power Solutions' THEN 'Power & Charging'
      ELSE cat.value #>> '{}'
    END
  )), '[]'::jsonb)
  FROM jsonb_array_elements(target_categories) AS cat(value)
  WHERE jsonb_typeof(cat.value) = 'string'
)
WHERE target_categories IS NOT NULL
  AND jsonb_typeof(target_categories) = 'array'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(target_categories) AS cat(value)
    WHERE cat.value #>> '{}' IN (
      'Laptops & Notebooks', 'Desktops & Workstations', 'Laptops & Mobile Workstations', 'Custom Precision Workstations',
      'Smartphones & Tablets', 'Wearables', 'Smartwatches & Tablets', 'Personal Electronics', 'Gadgets',
      'Hardware Components', 'Curved OLED & Creator Displays',
      'Audio & Peripherals', 'Audiophile Gear & Peripherals',
      'Pro Audio & Studio', 'Studio Equipment',
      'Car Audio & Tech', 'Automotive Electronics',
      'WiFi 7 Networking & Smart Infrastructure',
      'Gaming & Monitors', 'Gaming Gear',
      'Storage Devices', 'Gen5 NVMe & Extreme Portable SSDs',
      'Accessories & Power', 'Power Solutions'
    )
  );

-- 4. Migrate historical customer_behavior_events categories for consistent recommendations
UPDATE customer_behavior_events
SET category = CASE
  WHEN category IN ('Laptops & Notebooks', 'Desktops & Workstations', 'Laptops & Mobile Workstations', 'Custom Precision Workstations') THEN 'Computers & Laptops'
  WHEN category IN ('Smartphones & Tablets', 'Wearables', 'Smartwatches & Tablets', 'Personal Electronics', 'Gadgets') THEN 'Personal Electronics & Gadgets'
  WHEN category IN ('Hardware Components') THEN 'Computer Components & Upgrades'
  WHEN category IN ('Curved OLED & Creator Displays') THEN 'Monitors & Displays'
  WHEN category IN ('Audio & Peripherals', 'Audiophile Gear & Peripherals') THEN 'Audio, Headphones & Peripherals'
  WHEN category IN ('Pro Audio & Studio', 'Studio Equipment') THEN 'Audio & Studio Equipment'
  WHEN category IN ('Car Audio & Tech', 'Automotive Electronics') THEN 'Car Audio & Automotive Electronics'
  WHEN category IN ('WiFi 7 Networking & Smart Infrastructure') THEN 'Networking & Smart Home'
  WHEN category IN ('Gaming & Monitors', 'Gaming Gear') THEN 'Gaming & Virtual Reality'
  WHEN category IN ('Storage Devices', 'Gen5 NVMe & Extreme Portable SSDs') THEN 'Storage, Cables & Accessories'
  WHEN category IN ('Accessories & Power', 'Power Solutions') THEN 'Power & Charging'
  ELSE category
END
WHERE category IN (
  'Laptops & Notebooks', 'Desktops & Workstations', 'Laptops & Mobile Workstations', 'Custom Precision Workstations',
  'Smartphones & Tablets', 'Wearables', 'Smartwatches & Tablets', 'Personal Electronics', 'Gadgets',
  'Hardware Components', 'Curved OLED & Creator Displays',
  'Audio & Peripherals', 'Audiophile Gear & Peripherals',
  'Pro Audio & Studio', 'Studio Equipment',
  'Car Audio & Tech', 'Automotive Electronics',
  'WiFi 7 Networking & Smart Infrastructure',
  'Gaming & Monitors', 'Gaming Gear',
  'Storage Devices', 'Gen5 NVMe & Extreme Portable SSDs',
  'Accessories & Power', 'Power Solutions'
);
