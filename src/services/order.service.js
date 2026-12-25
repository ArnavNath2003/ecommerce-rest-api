import { rules } from '../config/store.js';
import { CartItem, Order, User } from '../models/index.js';
import { acquireCheckoutLock, releaseCheckoutLock } from '../models/CheckoutLock.js';
import { nextSequenceValue } from '../models/Counter.js';
import { conflict, forbidden, notFound, outOfStock, validationError } from '../utils/ApiError.js';
import { isObjectId } from '../utils/ids.js';
import { logger } from '../utils/logger.js';
import { findPage, mapPage } from '../utils/pagination.js';
import { isStaff } from '../utils/roles.js';
import { toCustomer, toOrder } from '../utils/serializers.js';
import { escapeRegExp } from '../validation/checks.js';
import { loadCartLines } from './cart.service.js';
import { releaseStock, reserveStock, shortageMessage } from './inventory.service.js';
import { priceOrder } from './pricing.service.js';

const NEWEST_FIRST = { createdAt: -1, _id: -1 };
const ORDER_NUMBER_DIGITS = 6;

/** LL-000001, LL-000002 and so on, from an atomic counter. */
async function nextOrderNumber() {
  const sequence = await nextSequenceValue('orderNumber');
  return `LL-${String(sequence).padStart(ORDER_NUMBER_DIGITS, '0')}`;
}

function toOrderItem(product, quantity) {
  return {
    productId: product._id,
    slug: product.slug,
    name: product.name,
    price: product.price,
    quantity,
    art: product.art,
  };
}

/**
 * Turns the caller's cart into an order, holding the caller's checkout lock (see
 * models/CheckoutLock.js) for the whole time. Without it, a double click would send
 * the same cart twice, and both requests would take the stock and create an order
 * before either of them emptied the cart.
 */
export async function placeOrder(userId, input) {
  const lockedAt = await acquireCheckoutLock(userId);
  if (!lockedAt) {
    throw conflict(
      'This cart is already being turned into an order. Check your orders before you try again.',
    );
  }

  try {
    return await placeOrderFromCart(userId, input);
  } finally {
    // The order (or the error) is what the client needs to hear about. A lock that
    // cannot be removed expires by itself after CHECKOUT_LOCK_EXPIRES_MS.
    await releaseCheckoutLock(userId, lockedAt).catch((error) => {
      logger.error('Could not release the checkout lock', error);
    });
  }
}

/**
 * 1. Refuse an empty cart, and a cart that already asks for more than is in stock
 *    (this lists every short item at once).
 * 2. Take the stock with conditional updates (see inventory.service.js). This is
 *    the step that stays correct when two orders race for the last item.
 * 3. Price the order from the products as they are in the database, give it the
 *    next order number and save it. If saving fails, the stock is put back.
 * 4. Empty the cart.
 */
async function placeOrderFromCart(userId, { shippingAddress, coupon }) {
  const cartLines = await loadCartLines(userId);
  if (cartLines.length === 0) {
    throw validationError([{ field: 'cart', message: 'Your cart is empty' }]);
  }

  const short = cartLines.filter(({ product, quantity }) => product.stock < quantity);
  if (short.length > 0) {
    const details = short.map(({ product }) => ({
      field: product._id,
      message: shortageMessage(product),
    }));
    const message = details.length === 1 ? details[0].message : 'Some items are no longer in stock';
    throw outOfStock(message, details);
  }

  const lines = cartLines.map(({ product, quantity }) => ({ productId: product._id, quantity }));
  const products = await reserveStock(lines);

  let order;
  try {
    const items = products.map((product, index) => toOrderItem(product, lines[index].quantity));
    const placedAt = new Date();
    order = await Order.create({
      orderNumber: await nextOrderNumber(),
      user: userId,
      items,
      ...priceOrder(items, coupon),
      couponCode: coupon ? coupon.code : null,
      status: 'placed',
      statusHistory: [{ status: 'placed', at: placedAt }],
      shippingAddress,
      createdAt: placedAt,
    });
  } catch (error) {
    await releaseStock(lines);
    throw error;
  }

  await CartItem.deleteMany({
    user: userId,
    product: { $in: lines.map((line) => line.productId) },
  });
  return toOrder(order.toObject());
}

export async function listOwnOrders(userId, { page, limit }) {
  const result = await findPage(Order, {
    filter: { user: userId },
    sort: NEWEST_FIRST,
    page,
    limit,
  });
  return mapPage(result, toOrder);
}

async function findOrder(orderId) {
  const order = isObjectId(orderId) ? await Order.findById(orderId).lean() : null;
  if (!order) throw notFound('Order not found');
  return order;
}

function isOwner(order, user) {
  return String(order.user) === user.id;
}

/** The customer who placed the order and every member of staff may read it. */
export async function getOrder(orderId, user) {
  const order = await findOrder(orderId);
  if (!isOwner(order, user) && !isStaff(user.role)) {
    throw forbidden('This order belongs to another customer');
  }
  return toOrder(order);
}

/** Only the customer who placed the order cancels it here; staff use the status endpoint. */
export async function cancelOwnOrder(orderId, user) {
  const order = await findOrder(orderId);
  if (!isOwner(order, user)) {
    throw forbidden('Only the customer who placed this order can cancel it');
  }
  return moveOrder(order._id, 'cancelled');
}

/** Staff: move an order one step along placed, packed, shipped, delivered, or cancel it. */
export async function changeOrderStatus(orderId, status) {
  const order = await findOrder(orderId);
  return moveOrder(order._id, status);
}

/**
 * Changes the status only if the order is still in a status that may lead to the new
 * one. Check and change are a single update, so two requests cannot both succeed:
 * an order is cancelled (and its stock returned) at most once.
 */
async function moveOrder(orderId, nextStatus) {
  const allowedFrom = rules.orderStatuses.filter((status) =>
    rules.statusTransitions[status].includes(nextStatus),
  );

  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: { $in: allowedFrom } },
    {
      $set: { status: nextStatus },
      $push: { statusHistory: { status: nextStatus, at: new Date() } },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!order) {
    const current = await findOrder(orderId);
    throw conflict(
      current.status === nextStatus
        ? `The order is already ${nextStatus}`
        : `An order that is ${current.status} cannot become ${nextStatus}`,
    );
  }

  if (nextStatus === 'cancelled') await releaseStock(order.items);
  return toOrder(order);
}

/**
 * Staff list: every order, newest first, each with its customer. `search` looks in
 * the order number and in the customer's name and email.
 */
export async function listAllOrders({ status, search, page, limit }) {
  const filter = {};
  if (status) filter.status = status;
  if (search) {
    const pattern = new RegExp(escapeRegExp(search), 'i');
    const matchingUsers = await User.find({ $or: [{ name: pattern }, { email: pattern }] })
      .select('_id')
      .lean();
    filter.$or = [
      { orderNumber: pattern },
      { user: { $in: matchingUsers.map((user) => user._id) } },
    ];
  }

  const result = await findPage(Order, { filter, sort: NEWEST_FIRST, page, limit });

  const customers = await User.find({
    _id: { $in: result.items.map((order) => order.user) },
  }).lean();
  const customerById = new Map(customers.map((customer) => [String(customer._id), customer]));

  return mapPage(result, (order) => {
    const customer = customerById.get(String(order.user));
    return { ...toOrder(order), customer: customer ? toCustomer(customer) : null };
  });
}
