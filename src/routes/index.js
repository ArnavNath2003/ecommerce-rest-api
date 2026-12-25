import { Router } from 'express';

import * as metaController from '../controllers/meta.controller.js';
import { adminRouter } from './admin.routes.js';
import { createAuthRouter } from './auth.routes.js';
import { cartRouter } from './cart.routes.js';
import { catalogueRouter } from './catalogue.routes.js';
import { orderRouter } from './order.routes.js';

/** Everything under /api. */
export function createApiRouter(config) {
  const router = Router();

  router.get('/', metaController.about);
  router.get('/health', metaController.health);
  router.use('/auth', createAuthRouter(config));
  router.use(catalogueRouter);
  router.use('/cart', cartRouter);
  router.use('/orders', orderRouter);
  router.use('/admin', adminRouter);

  return router;
}
