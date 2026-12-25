import { Router } from 'express';

import * as orderController from '../controllers/order.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/** Orders as their customer sees them. Ownership is checked in order.service.js. */
export const orderRouter = Router();

orderRouter.use(authenticate);
orderRouter.post('/', asyncHandler(orderController.placeOrder));
orderRouter.get('/', asyncHandler(orderController.listOwnOrders));
orderRouter.get('/:id', asyncHandler(orderController.getOrder));
orderRouter.post('/:id/cancel', asyncHandler(orderController.cancelOrder));
