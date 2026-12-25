import { Router } from 'express';

import * as catalogueController from '../controllers/catalogue.controller.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/** Public: browsing the shop needs no account. */
export const catalogueRouter = Router();

catalogueRouter.get('/categories', asyncHandler(catalogueController.listCategories));
catalogueRouter.get('/products', asyncHandler(catalogueController.listProducts));
catalogueRouter.get('/products/:slug', asyncHandler(catalogueController.getProduct));
