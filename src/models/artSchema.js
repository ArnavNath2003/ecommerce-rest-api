import mongoose from 'mongoose';

import { artColorSlots, artKinds } from '../config/store.js';

const colorFields = Object.fromEntries(
  artColorSlots.map((slot) => [slot, { type: String, required: true }]),
);

/**
 * How a product is drawn: one of the drawings in data/art.json plus one colour per
 * slot. Stored on products and copied into order items, so an old order still shows
 * the picture it was bought with.
 */
export const artSchema = new mongoose.Schema(
  {
    kind: { type: String, required: true, enum: artKinds },
    colors: colorFields,
  },
  { _id: false },
);
