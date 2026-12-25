import { store } from '../config/store.js';

const DOCUMENTATION_URL =
  'https://github.com/ArnavNath2003/ecommerce-rest-api/blob/main/docs/API.md';

/** GET /api/health */
export function health(req, res) {
  res.json({ status: 'ok' });
}

/** GET /api: says what this is, and that everything in it is sample data. */
export function about(req, res) {
  res.json({
    name: `${store.name} API`,
    notice: store.demoNotice,
    documentation: DOCUMENTATION_URL,
  });
}
