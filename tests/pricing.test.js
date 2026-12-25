import { describe, expect, it } from 'vitest';

import { rules } from '../src/config/store.js';
import { findCoupon, priceOrder } from '../src/services/pricing.service.js';

const WELCOME10 = rules.coupons[0];

describe('findCoupon', () => {
  it('finds the demo coupon whatever the letter case or spaces around it', () => {
    expect(findCoupon('WELCOME10')).toBe(WELCOME10);
    expect(findCoupon(' welcome10 ')).toBe(WELCOME10);
  });

  it('returns null for a code the shop does not have', () => {
    expect(findCoupon('FREESTUFF')).toBeNull();
  });
});

describe('priceOrder', () => {
  it('adds up price times quantity', () => {
    const totals = priceOrder(
      [
        { price: 549, quantity: 2 },
        { price: 399, quantity: 1 },
      ],
      null,
    );

    expect(totals).toEqual({ subtotal: 1497, discount: 0, shipping: 0, total: 1497 });
  });

  it('charges 79 for shipping below 999', () => {
    expect(priceOrder([{ price: 998, quantity: 1 }], null)).toEqual({
      subtotal: 998,
      discount: 0,
      shipping: 79,
      total: 1077,
    });
  });

  it('ships free from exactly 999', () => {
    expect(priceOrder([{ price: 999, quantity: 1 }], null)).toEqual({
      subtotal: 999,
      discount: 0,
      shipping: 0,
      total: 999,
    });
  });

  it('takes 10% off with WELCOME10, rounded to a whole rupee', () => {
    // 10% of 948 is 94.8, which rounds to 95.
    expect(priceOrder([{ price: 948, quantity: 1 }], WELCOME10)).toMatchObject({
      subtotal: 948,
      discount: 95,
    });
    // 10% of 1005 is 100.5: a half rounds up.
    expect(priceOrder([{ price: 1005, quantity: 1 }], WELCOME10).discount).toBe(101);
    // 10% of 1004 is 100.4, which rounds down.
    expect(priceOrder([{ price: 1004, quantity: 1 }], WELCOME10).discount).toBe(100);
  });

  it('decides free shipping on the subtotal after the discount', () => {
    // 1100 qualifies on its own, but 1100 - 110 = 990 does not.
    expect(priceOrder([{ price: 1100, quantity: 1 }], WELCOME10)).toEqual({
      subtotal: 1100,
      discount: 110,
      shipping: 79,
      total: 1069,
    });
    // 1110 - 111 = 999 is exactly enough.
    expect(priceOrder([{ price: 1110, quantity: 1 }], WELCOME10)).toEqual({
      subtotal: 1110,
      discount: 111,
      shipping: 0,
      total: 999,
    });
  });

  it('keeps total = subtotal - discount + shipping for any basket', () => {
    for (const price of [1, 99, 500, 999, 1000, 4321]) {
      for (const quantity of [1, 3, 10]) {
        for (const coupon of [null, WELCOME10]) {
          const { subtotal, discount, shipping, total } = priceOrder([{ price, quantity }], coupon);

          expect(total).toBe(subtotal - discount + shipping);
          expect(Number.isInteger(total)).toBe(true);
        }
      }
    }
  });
});
