import mongoose from 'mongoose';

import { categorySlugs } from '../config/store.js';
import { artSchema } from './artSchema.js';

const productSchema = new mongoose.Schema(
  {
    // A string, so the 24 catalogue products keep the ids (p01 to p24) they have in
    // the other Leaf & Ledger projects. Products created later get a generated id.
    _id: { type: String, default: () => new mongoose.Types.ObjectId().toString() },
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, required: true, enum: categorySlugs },
    price: { type: Number, required: true, min: 1 },
    compareAtPrice: { type: Number, default: null },
    badge: { type: String, default: null },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
    stock: { type: Number, required: true, min: 0 },
    shortDescription: { type: String, required: true },
    description: { type: String, required: true },
    features: { type: [String], default: [] },
    specs: { type: Map, of: String, default: {} },
    tags: { type: [String], default: [] },
    art: { type: artSchema, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { toObject: { flattenMaps: true } },
);

// Storefront search (?search=). A match in the name counts most.
productSchema.index(
  { name: 'text', tags: 'text', shortDescription: 'text', description: 'text' },
  { name: 'product_text', weights: { name: 10, tags: 5, shortDescription: 3, description: 1 } },
);
// Category pages, filtered or sorted by price.
productSchema.index({ category: 1, price: 1 });
// The default order: newest first.
productSchema.index({ createdAt: -1 });
// The low-stock report and the inStock filter.
productSchema.index({ stock: 1 });

export const Product = mongoose.model('Product', productSchema);
