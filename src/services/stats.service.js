import { rules } from '../config/store.js';
import { Order, Product } from '../models/index.js';
import { toProduct } from '../utils/serializers.js';

const TOP_PRODUCT_COUNT = 5;

/**
 * Numbers for the staff dashboard.
 * - revenue: the totals of all orders that are not cancelled.
 * - orderCount: every order, cancelled ones included (the sum of ordersByStatus).
 * - averageOrderValue: revenue divided by the orders that are not cancelled, rounded.
 * - lowStock: products with `lowStockAt` units or fewer, emptiest first.
 * - topProducts: the best sellers by units, from orders that are not cancelled.
 */
export async function getStats() {
  const [statusRows, topRows, lowStock] = await Promise.all([
    Order.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 }, total: { $sum: '$total' } } },
    ]),
    Order.aggregate([
      { $match: { status: { $ne: 'cancelled' } } },
      { $sort: { createdAt: -1 } },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.productId',
          // After the sort above, the first name seen is the most recent one.
          name: { $first: '$items.name' },
          unitsSold: { $sum: '$items.quantity' },
          revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } },
        },
      },
      { $sort: { unitsSold: -1, revenue: -1, _id: 1 } },
      { $limit: TOP_PRODUCT_COUNT },
    ]),
    Product.find({ stock: { $lte: rules.lowStockAt } })
      .sort({ stock: 1, _id: 1 })
      .lean(),
  ]);

  const ordersByStatus = Object.fromEntries(rules.orderStatuses.map((status) => [status, 0]));
  let revenue = 0;
  let orderCount = 0;
  for (const { _id: status, count, total } of statusRows) {
    ordersByStatus[status] = count;
    orderCount += count;
    if (status !== 'cancelled') revenue += total;
  }
  const paidOrders = orderCount - ordersByStatus.cancelled;

  return {
    revenue,
    orderCount,
    averageOrderValue: paidOrders > 0 ? Math.round(revenue / paidOrders) : 0,
    ordersByStatus,
    lowStock: lowStock.map(toProduct),
    topProducts: topRows.map(({ _id, name, unitsSold, revenue: productRevenue }) => ({
      productId: _id,
      name,
      unitsSold,
      revenue: productRevenue,
    })),
  };
}
