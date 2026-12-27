import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  APPROVED_CATEGORY_NAMES,
  CATEGORIES_DATA,
  canonicalizeCategory,
  getCategoryById,
  getCategoryBySlug,
  getSubCategoriesForCategory,
  isValidCategory,
  isValidSubCategory,
  resolveCategorySlug,
} from '../data/categories';
import {
  adminProductCreateSchema,
  adminProductUpdateSchema,
} from './validation';
import { db } from './db';
import { apiRouter } from './api';
import { signAdminToken } from './security';

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('Taxonomy defines all 12 approved categories with unique stable IDs and slugs', () => {
  assert.equal(APPROVED_CATEGORY_NAMES.length, 12);
  assert.equal(CATEGORIES_DATA.length, 12);

  const ids = new Set<string>();
  const slugs = new Set<string>();
  const dbNames = new Set<string>();
  const subIds = new Set<string>();

  for (const expectedName of APPROVED_CATEGORY_NAMES) {
    const found = CATEGORIES_DATA.find((c) => c.dbCategory === expectedName);
    assert.ok(found, `Missing approved category: ${expectedName}`);
    assert.ok(!ids.has(found.id), `Duplicate category id: ${found.id}`);
    assert.ok(!slugs.has(found.slug), `Duplicate category slug: ${found.slug}`);
    assert.ok(!dbNames.has(found.dbCategory), `Duplicate dbCategory: ${found.dbCategory}`);
    ids.add(found.id);
    slugs.add(found.slug);
    dbNames.add(found.dbCategory);

    assert.ok(getCategoryById(found.id)?.dbCategory === expectedName);
    assert.ok(getCategoryBySlug(found.slug)?.dbCategory === expectedName);
    assert.ok(found.subCategoryConfigs && found.subCategoryConfigs.length > 0);

    for (const sub of found.subCategoryConfigs) {
      assert.ok(sub.id.startsWith(`${found.id}:`), `Subcategory ID ${sub.id} must be scoped to ${found.id}`);
      assert.ok(!subIds.has(sub.id), `Duplicate subcategory id: ${sub.id}`);
      subIds.add(sub.id);
      assert.equal(isValidSubCategory(expectedName, sub.name), true);
    }
  }
});

test('Audio & Studio Equipment and Car Audio & Automotive Electronics contain required subcategories', () => {
  const studioSubs = getSubCategoriesForCategory('Audio & Studio Equipment').join(' | ').toLowerCase();
  for (const term of ['microphone', 'audio interface', 'mixer', 'studio reference monitor', 'midi', 'recording', 'podcasting', 'accessories']) {
    assert.ok(studioSubs.includes(term), `Missing Studio Audio subcategory keyword: ${term}`);
  }

  const carSubs = getSubCategoriesForCategory('Car Audio & Automotive Electronics').join(' | ').toLowerCase();
  for (const term of ['head unit', 'car stereo', 'speaker', 'subwoofer', 'amplifier', 'dsp', 'installation', 'wiring harness', 'dash camera', 'in-car multimedia']) {
    assert.ok(carSubs.includes(term), `Missing Car Audio subcategory keyword: ${term}`);
  }
});

test('Legacy aliases canonicalize cleanly without breaking historical routing or data', () => {
  assert.equal(canonicalizeCategory('Laptops & Notebooks'), 'Computers & Laptops');
  assert.equal(canonicalizeCategory('Desktops & Workstations'), 'Computers & Laptops');
  assert.equal(canonicalizeCategory('Audio & Peripherals'), 'Audio, Headphones & Peripherals');
  assert.equal(canonicalizeCategory('Storage Devices'), 'Storage, Cables & Accessories');
  assert.equal(canonicalizeCategory('Wearables'), 'Personal Electronics & Gadgets');
  assert.equal(canonicalizeCategory('Pro Audio & Studio'), 'Audio & Studio Equipment');
  assert.equal(canonicalizeCategory('Car Audio & Tech'), 'Car Audio & Automotive Electronics');

  assert.equal(resolveCategorySlug('laptops-notebooks')?.slug, 'computers-laptops');
  assert.equal(resolveCategorySlug('audio-peripherals')?.slug, 'audio-headphones-peripherals');
  assert.equal(resolveCategorySlug('storage-devices')?.slug, 'storage-cables-accessories');

  assert.equal(isValidCategory('Totally Fake Category'), false);
  assert.equal(isValidSubCategory('Audio & Studio Equipment', 'Car Power Amplifiers'), false);
});

test('Zod validation rejects invalid free-text categories and mismatched subcategories', () => {
  const badCat = adminProductCreateSchema.safeParse({
    name: 'Invalid Item',
    sku: 'MEV-BAD-1',
    brand: 'TestBrand',
    category: 'Random Unapproved Category',
    priceCents: 10000,
    onHandQuantity: 2,
  });
  assert.equal(badCat.success, false);

  const badSub = adminProductCreateSchema.safeParse({
    name: 'Mismatched Item',
    sku: 'MEV-BAD-2',
    brand: 'TestBrand',
    category: 'Audio & Studio Equipment',
    subCategory: 'Car Subwoofers & Enclosures',
    priceCents: 10000,
    onHandQuantity: 2,
  });
  assert.equal(badSub.success, false);

  const validStudio = adminProductCreateSchema.safeParse({
    name: 'Studio Condenser Mic',
    sku: 'MEV-STU-MIC1',
    brand: 'Mevo Audio',
    category: 'Pro Audio & Studio',
    subCategory: 'Microphones & Broadcast Mics',
    priceCents: 459900,
    onHandQuantity: 4,
  });
  assert.equal(validStudio.success, true);
  if (validStudio.success) {
    assert.equal(validStudio.data.category, 'Audio & Studio Equipment');
    assert.equal(validStudio.data.subCategory, 'Microphones & Broadcast Mics');
  }

  const validUpdate = adminProductUpdateSchema.safeParse({
    category: 'Car Audio & Automotive Electronics',
    subCategory: 'Digital Sound Processors (DSP)',
    specifications: [{ group: 'Audio', name: 'Channels', value: '8-Channel DSP' }],
  });
  assert.equal(validUpdate.success, true);
  if (validUpdate.success) {
    assert.equal(validUpdate.data.specifications?.length, 1);
  }
});

test('API product queries and admin product creation enforce 12-category taxonomy', async () => {
  const owner = db.getStaffMembers().find((s) => s.role === 'owner' && s.status === 'active');
  assert.ok(owner, 'Active owner staff member must exist for test');
  const token = signAdminToken({
    staffId: owner.id,
    email: owner.email,
    name: owner.name,
    role: owner.role,
  });

  await withServer(async (baseUrl) => {
    // 1. Seeded catalog maps cleanly into Computers & Laptops
    const compRes = await fetch(`${baseUrl}/api/products?category=${encodeURIComponent('Computers & Laptops')}`);
    assert.equal(compRes.status, 200);
    const compBody = (await compRes.json()) as { success: boolean; products: Array<{ category: string; subCategory?: string }> };
    assert.equal(compBody.success, true);
    assert.ok(compBody.products.length > 0);
    assert.ok(compBody.products.every((p) => p.category === 'Computers & Laptops'));

    // 2. Unpopulated approved category returns 200 with honest empty array (no fabricated products)
    const carEmptyRes = await fetch(`${baseUrl}/api/products?category=${encodeURIComponent('Car Audio & Automotive Electronics')}`);
    assert.equal(carEmptyRes.status, 200);
    const carEmptyBody = (await carEmptyRes.json()) as { success: boolean; products: unknown[] };
    assert.equal(carEmptyBody.success, true);
    assert.equal(Array.isArray(carEmptyBody.products), true);

    // 3. Invalid category rejected on POST /api/admin/products with 400
    const rejectRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: 'Bad Free-Text Product',
        sku: `MEV-TX-BAD-${Date.now()}`,
        brand: 'Test',
        category: 'Unapproved Free Text',
        priceCents: 19900,
        onHandQuantity: 1,
      }),
    });
    assert.equal(rejectRes.status, 400);

    // 4. Valid Studio Audio product succeeds via API and is filterable by subCategory
    const sku = `MEV-TX-MIC-${Date.now()}`;
    const createRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: 'Regression Test Broadcast Mic',
        sku,
        brand: 'StudioTest',
        category: 'Audio & Studio Equipment',
        subCategory: 'Microphones & Broadcast Mics',
        priceCents: 299900,
        onHandQuantity: 3,
      }),
    });
    assert.equal(createRes.status, 201);
    const createBody = (await createRes.json()) as { success: boolean; product: { id: string; category: string; subCategory: string } };
    assert.equal(createBody.product.category, 'Audio & Studio Equipment');
    assert.equal(createBody.product.subCategory, 'Microphones & Broadcast Mics');

    const filterRes = await fetch(
      `${baseUrl}/api/products?category=${encodeURIComponent('Audio & Studio Equipment')}&subCategory=${encodeURIComponent('Microphones & Broadcast Mics')}`
    );
    assert.equal(filterRes.status, 200);
    const filterBody = (await filterRes.json()) as { products: Array<{ id: string }> };
    assert.ok(filterBody.products.some((p) => p.id === createBody.product.id));

    // Mismatched category/subcategory pair on PATCH must be rejected with 400
    const badPatchRes = await fetch(`${baseUrl}/api/admin/products/${createBody.product.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        category: 'Car Audio & Automotive Electronics',
        subCategory: 'Microphones & Broadcast Mics',
      }),
    });
    assert.equal(badPatchRes.status, 400);

    // Clean up test SKU by deactivating it so subsequent tests don't see it as active catalog stock
    await fetch(`${baseUrl}/api/admin/products/${createBody.product.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ isActive: false }),
    });
  });
});

test('Personalization recommends Studio DSP software offer for Audio & Studio Equipment browse context', () => {
  const exp = db.getPersonalizedExperience({
    sessionId: `sess_studio_${Date.now()}`,
    contextCategory: 'Audio & Studio Equipment',
  });
  assert.equal(exp.targetedThirdPartyAds[0].id, 'ad_sonarworks_dsp');
});
