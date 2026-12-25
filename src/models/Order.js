import mongoose from 'mongoose';

import { rules } from '../config/store.js';
import { artSchema } from './artSchema.js';

// A copy of the product as it was when the order was placed. Later price changes,
// renames or deletions do not alter what the customer bought.
const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: String, required: true },
    slug: { type: String, required: true },
    name: { type: String, required: true },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
    art: { type: artSchema, required: true },
  },
  { _id: false },
);

const addressSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    line1: { type: String, required: true },
    line2: { type: String },
    city: { type: String, required: true },
    state: { type: String, required: true },
    pincode: { type: String, required: true },
  },
  { _id: false },
);

const statusChangeSchema = new mongoose.Schema(
  {
    status: { type: String, required: true, enum: rules.orderStatuses },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema({
  orderNumber: { type: String, required: true, unique: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  items: { type: [orderItemSchema], required: true },
  subtotal: { type: Number, required: true },
  discount: { type: Number, required: true },
  couponCode: { type: String, default: null },
  shipping: { type: Number, required: true },
  total: { type: Number, required: true },
  status: { type: String, required: true, enum: rules.orderStatuses },
  statusHistory: { type: [statusChangeSchema], required: true },
  shippingAddress: { type: addressSchema, required: true },
  createdAt: { type: Date, default: Date.now },
});

// "My orders": one customer's orders, newest first.
orderSchema.index({ user: 1, createdAt: -1 });
// The staff list filtered by status, newest first.
orderSchema.index({ status: 1, createdAt: -1 });
// The unfiltered staff list, newest first.
orderSchema.index({ createdAt: -1 });

export const Order = mongoose.model('Order', orderSchema);
