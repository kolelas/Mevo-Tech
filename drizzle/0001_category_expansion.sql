-- Migration: 0001_category_expansion.sql
-- Safely and idempotently migrates legacy product, promotion, and partner ad categories
-- to the 12 approved MEVO TECH top-level categories and standardized subcategories.
-- Preserves all existing products, SKUs, prices, stock, and historical orders.

-- 1. Migrate legacy product categories & subcategories
UPDATE products
SET category = 'Computers & Laptops',
    sub_category = CASE
      WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Creator & Workstation' THEN 'Creator & Mobile Workstations'
      WHEN sub_category = 'Ultrabooks & Portables' THEN 'Ultrabooks & Portables'
      ELSE sub_category
    END
WHERE category = 'Laptops & Notebooks';

UPDATE products
SET category = 'Computers & Laptops',
    sub_category = CASE
      WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'High Performance' THEN 'Custom Precision Workstations'
      WHEN sub_category = 'Compact Workstations' THEN 'Mini PCs & SFF Systems'
      ELSE sub_category
    END
WHERE category = 'Desktops & Workstations';

UPDATE products
SET category = 'Audio, Headphones & Peripherals',
    sub_category = CASE
      WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Over-Ear Headphones' THEN 'Wireless ANC Headphones'
      WHEN sub_category = 'Keyboards' THEN 'Mechanical Keyboards'
      ELSE sub_category
    END
WHERE category = 'Audio & Peripherals';

UPDATE products
SET category = 'Storage, Cables & Accessories',
    sub_category = CASE
      WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Internal SSDs' THEN 'Internal PCIe NVMe SSDs'
      WHEN sub_category = 'External & Portable SSDs' THEN 'Rugged Portable SSDs & Hard Drives'
      ELSE sub_category
    END
WHERE category = 'Storage Devices';

UPDATE products
SET sub_category = CASE
  WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Curved OLED' THEN 'Curved OLED Displays'
  WHEN sub_category = 'Color-Critical Displays' THEN 'Color-Critical Creator Monitors'
  ELSE sub_category
END
WHERE category = 'Monitors & Displays';

UPDATE products
SET sub_category = CASE
  WHEN sub_category IS NULL OR TRIM(sub_category) = '' OR sub_category = 'Routers & Mesh' THEN 'WiFi 7 & WiFi 6 Routers'
  ELSE sub_category
END
WHERE category = 'Networking & Smart Home';

-- Also clean up any already-migrated category rows carrying legacy subcategory labels
UPDATE products SET sub_category = 'Creator & Mobile Workstations' WHERE category = 'Computers & Laptops' AND sub_category = 'Creator & Workstation';
UPDATE products SET sub_category = 'Custom Precision Workstations' WHERE category = 'Computers & Laptops' AND sub_category = 'High Performance';
UPDATE products SET sub_category = 'Mini PCs & SFF Systems' WHERE category = 'Computers & Laptops' AND sub_category = 'Compact Workstations';
UPDATE products SET sub_category = 'Wireless ANC Headphones' WHERE category = 'Audio, Headphones & Peripherals' AND sub_category = 'Over-Ear Headphones';
UPDATE products SET sub_category = 'Mechanical Keyboards' WHERE category = 'Audio, Headphones & Peripherals' AND sub_category = 'Keyboards';
UPDATE products SET sub_category = 'Internal PCIe NVMe SSDs' WHERE category = 'Storage, Cables & Accessories' AND sub_category = 'Internal SSDs';
UPDATE products SET sub_category = 'Rugged Portable SSDs & Hard Drives' WHERE category = 'Storage, Cables & Accessories' AND sub_category = 'External & Portable SSDs';

-- 2. Safely migrate promotions
UPDATE promotions
SET target_category = 'Computers & Laptops'
WHERE target_category IN ('Laptops & Notebooks', 'Desktops & Workstations');

UPDATE promotions
SET target_category = 'Audio, Headphones & Peripherals'
WHERE target_category = 'Audio & Peripherals';

UPDATE promotions
SET target_category = 'Storage, Cables & Accessories'
WHERE target_category = 'Storage Devices';

UPDATE promotions
SET target_category = 'Audio & Studio Equipment'
WHERE target_category IN ('Pro Audio & Studio', 'Studio Equipment');

UPDATE promotions
SET target_category = 'Car Audio & Automotive Electronics'
WHERE target_category IN ('Car Audio & Tech', 'Automotive Electronics');

-- 3. Safely migrate third_party_ads target_categories JSONB arrays
UPDATE third_party_ads
SET target_categories = (
  SELECT COALESCE(jsonb_agg(DISTINCT
    CASE
      WHEN cat.value = '"Laptops & Notebooks"' THEN '"Computers & Laptops"'
      WHEN cat.value = '"Desktops & Workstations"' THEN '"Computers & Laptops"'
      WHEN cat.value = '"Storage Devices"' THEN '"Storage, Cables & Accessories"'
      WHEN cat.value = '"Audio & Peripherals"' THEN '"Audio, Headphones & Peripherals"'
      WHEN cat.value = '"Pro Audio & Studio"' THEN '"Audio & Studio Equipment"'
      ELSE cat.value
    END
  ), '[]'::jsonb)
  FROM jsonb_array_elements(target_categories) AS cat(value)
)
WHERE target_categories IS NOT NULL AND jsonb_typeof(target_categories) = 'array';

-- 4. Migrate historical customer_behavior_events categories for consistent recommendations
UPDATE customer_behavior_events
SET category = CASE
  WHEN category IN ('Laptops & Notebooks', 'Desktops & Workstations') THEN 'Computers & Laptops'
  WHEN category = 'Audio & Peripherals' THEN 'Audio, Headphones & Peripherals'
  WHEN category = 'Storage Devices' THEN 'Storage, Cables & Accessories'
  WHEN category IN ('Pro Audio & Studio', 'Studio Equipment') THEN 'Audio & Studio Equipment'
  WHEN category IN ('Car Audio & Tech', 'Automotive Electronics') THEN 'Car Audio & Automotive Electronics'
  ELSE category
END
WHERE category IN (
  'Laptops & Notebooks',
  'Desktops & Workstations',
  'Audio & Peripherals',
  'Storage Devices',
  'Pro Audio & Studio',
  'Studio Equipment',
  'Car Audio & Tech',
  'Automotive Electronics'
);
