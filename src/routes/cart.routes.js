import { Router } from 'express';

import * as cartController from '../controllers/cart.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/** The signed-in user's own cart. */
export const cartRouter = Router();

cartRouter.use(authenticate);
cartRouter.get('/', asyncHandler(cartController.getCart));
cartRouter.put('/items/:productId', asyncHandler(cartController.setItemQuantity));
cartRouter.delete('/', asyncHandler(cartController.clearCart));
