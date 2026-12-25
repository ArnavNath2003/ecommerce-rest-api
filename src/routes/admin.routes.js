import { Router } from 'express';

import * as adminController from '../controllers/admin.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const supportOrHigher = requireRole('support');
const managerOrHigher = requireRole('manager');
const adminOnly = requireRole('admin');

/**
 * Staff endpoints. Support reads; managers also change order status and products;
 * admins also delete products and manage roles.
 */
export const adminRouter = Router();

adminRouter.use(authenticate);

adminRouter.get('/orders', supportOrHigher, asyncHandler(adminController.listOrders));
adminRouter.patch(
  '/orders/:id/status',
  managerOrHigher,
  asyncHandler(adminController.changeOrderStatus),
);

adminRouter.post('/products', managerOrHigher, asyncHandler(adminController.createProduct));
adminRouter.put('/products/:id', managerOrHigher, asyncHandler(adminController.updateProduct));
adminRouter.delete('/products/:id', adminOnly, asyncHandler(adminController.deleteProduct));

adminRouter.get('/stats', supportOrHigher, asyncHandler(adminController.stats));

adminRouter.get('/users', adminOnly, asyncHandler(adminController.listUsers));
adminRouter.patch('/users/:id/role', adminOnly, asyncHandler(adminController.changeUserRole));
