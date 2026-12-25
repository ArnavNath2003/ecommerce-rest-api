import { rules } from '../config/store.js';
import { findCoupon } from '../services/pricing.service.js';
import { PHONE_PATTERN, PINCODE_PATTERN } from './checks.js';
import { readPagination } from './pagination.js';
import { readBody, readQuery } from './reader.js';

function readAddress(reader) {
  const address = reader.object('shippingAddress');
  if (!address) return undefined;

  return {
    fullName: address.string('fullName', { min: 2, max: 80 }),
    phone: address.string('phone', { pattern: PHONE_PATTERN, hint: 'Phone must be 10 digits' }),
    line1: address.string('line1', { label: 'Address line 1', min: 3, max: 120 }),
    line2: address.string('line2', { label: 'Address line 2', optional: true, max: 120 }),
    city: address.string('city', { min: 2, max: 60 }),
    state: address.string('state', { min: 2, max: 60 }),
    pincode: address.string('pincode', {
      pattern: PINCODE_PATTERN,
      hint: 'Pincode must be 6 digits',
    }),
  };
}

/**
 * POST /api/orders. The items are not in the body: they come from the cart, and the
 * prices from the database. An unknown coupon code is a validation problem.
 */
export function validateOrderInput(body) {
  const reader = readBody(body);
  const shippingAddress = readAddress(reader);

  const couponCode = reader.string('couponCode', { optional: true, max: 40 });
  const coupon = couponCode === undefined ? null : findCoupon(couponCode);
  if (couponCode !== undefined && !coupon) {
    reader.fail('couponCode', 'This coupon code is not valid');
  }

  reader.assertValid();
  return { shippingAddress, coupon };
}

/** GET /api/orders */
export function validateOwnOrderQuery(query) {
  const reader = readQuery(query);
  const pagination = readPagination(reader);
  reader.assertValid();
  return pagination;
}

/** GET /api/admin/orders */
export function validateStaffOrderQuery(query) {
  const reader = readQuery(query);
  const filters = {
    status: reader.oneOf('status', rules.orderStatuses, { optional: true }),
    search: reader.string('search', { optional: true, max: 80 }),
    ...readPagination(reader),
  };
  reader.assertValid();
  return filters;
}

/** PATCH /api/admin/orders/:id/status */
export function validateOrderStatus(body) {
  const reader = readBody(body);
  const status = reader.oneOf('status', rules.orderStatuses);
  reader.assertValid();
  return status;
}
