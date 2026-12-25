import { readFileSync } from 'node:fs';

/**
 * The shop's fixed facts. They come from the three JSON files of the Leaf & Ledger
 * design pack, which the web store, the dashboard and the mobile app also use, so
 * prices, rules and products are the same everywhere.
 */
function readDataFile(name) {
  return JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));
}

const brand = readDataFile('brand.json');
const art = readDataFile('art.json');

export const store = {
  name: brand.name,
  tagline: brand.tagline,
  demoNotice: brand.demoNotice,
};

/** The 24 sample products. */
export const catalogue = readDataFile('catalogue.json');

/** Sample accounts with public, demo-only passwords. */
export const demoUsers = brand.demoUsers;

export const categories = brand.categories;
export const categorySlugs = categories.map((category) => category.slug);

/**
 * shippingFee, freeShippingOver, coupons, maxQuantityPerItem, lowStockAt,
 * orderStatuses and statusTransitions.
 */
export const rules = brand.rules;

/** Lowest to highest: each role can do everything the roles before it can. */
export const ROLES = ['customer', 'support', 'manager', 'admin'];

/** A product's picture is one of these drawings, coloured with one value per slot. */
export const artKinds = Object.keys(art.kinds);
export const artColorSlots = art.slots;
