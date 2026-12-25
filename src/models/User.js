import mongoose from 'mongoose';

import { ROLES } from '../config/store.js';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    // The unique index is what finally decides that an email is taken, even when
    // two people register with it at the same moment.
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // Left out of every query unless the caller asks with select('+passwordHash').
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: 'customer' },
  },
  { timestamps: true },
);

// The staff list is filtered by role and shown newest first.
userSchema.index({ role: 1, createdAt: -1 });

export const User = mongoose.model('User', userSchema);
