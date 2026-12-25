/**
 * The only place where database documents become API responses. Each function
 * copies the fields of the contract one by one, so nothing else (a password hash,
 * Mongo's _id and __v) can leak into a response by accident.
 */

export function toUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

export function toProduct(product) {
  return {
    id: product._id,
    slug: product.slug,
    name: product.name,
    category: product.category,
    price: product.price,
    compareAtPrice: product.compareAtPrice,
    badge: product.badge,
    rating: product.rating,
    ratingCount: product.ratingCount,
    stock: product.stock,
    shortDescription: product.shortDescription,
    description: product.description,
    features: product.features,
    specs: product.specs,
    tags: product.tags,
    art: toArt(product.art),
    createdAt: product.createdAt,
  };
}

/** lines: [{ product, quantity }] with full product documents. */
export function toCart(lines) {
  return {
    items: lines.map(({ product, quantity }) => ({ product: toProduct(product), quantity })),
    subtotal: lines.reduce((sum, { product, quantity }) => sum + product.price * quantity, 0),
  };
}

export function toOrder(order) {
  return {
    id: String(order._id),
    orderNumber: order.orderNumber,
    userId: String(order.user),
    items: order.items.map((item) => ({
      productId: item.productId,
      slug: item.slug,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      art: toArt(item.art),
    })),
    subtotal: order.subtotal,
    discount: order.discount,
    couponCode: order.couponCode,
    shipping: order.shipping,
    total: order.total,
    status: order.status,
    statusHistory: order.statusHistory.map(({ status, at }) => ({ status, at })),
    shippingAddress: toAddress(order.shippingAddress),
    createdAt: order.createdAt,
  };
}

/** The short form of a user that staff see next to an order. */
export function toCustomer(user) {
  return { id: String(user._id), name: user.name, email: user.email };
}

function toArt(art) {
  return { kind: art.kind, colors: { ...art.colors } };
}

function toAddress(address) {
  const { fullName, phone, line1, line2, city, state, pincode } = address;
  return {
    fullName,
    phone,
    line1,
    ...(line2 ? { line2 } : {}),
    city,
    state,
    pincode,
  };
}
