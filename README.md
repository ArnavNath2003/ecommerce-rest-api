# Leaf & Ledger API

The REST API behind Leaf & Ledger, an invented shop for plants and desk goods: accounts, catalogue, cart,
orders with safe stock handling, and role-based staff endpoints, built with Express, MongoDB and JWT.

> **Demo project.** Leaf & Ledger is an invented shop made for a portfolio. Products, prices, ratings and
> orders are sample data, and checkout takes no payment. The demo accounts below have public, demo-only
> passwords.

## Try it in one minute

You need Node.js 20 or newer. No MongoDB is needed: `dev:memory` starts a temporary one.

```bash
npm install
npm run dev:memory
```

The server prints its address (`http://localhost:4000/api`), loads the 24 sample products and the demo
accounts, and lists their sign-ins. In a second terminal:

```bash
curl http://localhost:4000/api/health
curl "http://localhost:4000/api/products?category=plants&sort=price-asc&limit=2"
curl -X POST http://localhost:4000/api/auth/login -H "Content-Type: application/json" -d '{"email":"asha@leafledger.example","password":"Customer@123"}'
```

Stop the server with Ctrl+C; all data is deleted with it. Every endpoint, with real requests and responses,
is in [docs/API.md](docs/API.md). To click through the API instead, import
[docs/leaf-and-ledger.postman_collection.json](docs/leaf-and-ledger.postman_collection.json) into Postman.

Demo accounts (demo-only passwords):

| Role     | Email                      | Password     |
| -------- | -------------------------- | ------------ |
| admin    | admin@leafledger.example   | Admin@123    |
| manager  | manager@leafledger.example | Manager@123  |
| support  | support@leafledger.example | Support@123  |
| customer | asha@leafledger.example    | Customer@123 |

The curl commands are written for macOS and Linux shells (bash, zsh). On Windows, run them in Git Bash or WSL.

## Features

- All 22 endpoints of the shared Leaf & Ledger API contract: accounts, catalogue, cart, orders, and staff
  endpoints for orders, products, statistics and users. `GET /api` also says what the API is and repeats the
  demo notice.
- Accounts with bcrypt-hashed passwords and JWT access tokens that expire (one day by default).
- Four roles, `customer < support < manager < admin`, enforced by a role guard on every staff route.
- Product list with weighted text search, filters (category, price range, in stock), five sort orders and
  pagination.
- A server-side cart per user. Setting a quantity is idempotent, from 1 to 10 and never above the stock.
- Orders priced by the server from its own product data, with the `WELCOME10` coupon, the shipping rule
  (79, free from 999 after the discount) and order numbers such as `LL-000001`.
- Stock that cannot be oversold, even when two customers buy the last item at the same moment, and one cart
  that becomes at most one order, even when checkout is sent twice. Cancelling an order puts its stock back.
- Order status workflow `placed -> packed -> shipped -> delivered`, with cancelling from `placed` or
  `packed`, and a timestamped history.
- Staff statistics: revenue, order count, average order value, orders by status, low stock and best sellers.
- One error shape for every failure, listing every invalid field at once. Request validation is written by
  hand, without a validation library.
- helmet security headers, a CORS allow-list from the environment, a rate limit on register and login,
  request logging in development and a graceful shutdown.
- Configuration checked at start: the server refuses to run in production without a strong `JWT_SECRET`.

## Tech stack

- Node.js 20 with ES modules, Express 4
- MongoDB with Mongoose 9
- jsonwebtoken, bcryptjs
- helmet, cors, express-rate-limit, morgan, dotenv
- Vitest, Supertest and mongodb-memory-server for the tests
- ESLint and Prettier; GitHub Actions for CI

## Getting started

### Install

```bash
npm install
```

The first install also downloads a MongoDB server binary (about 160 MB) into `node_modules/.cache`. It is used
by `npm run dev:memory` and by the tests.

### Run

Without a database of your own:

```bash
npm run dev:memory
```

With your own MongoDB (local or hosted):

```bash
cp .env.example .env    # then set MONGODB_URI in .env
npm run seed            # loads the 24 products and the four demo accounts
npm run dev
```

`npm run seed` can be run again at any time: it restores the sample products and demo accounts and leaves
other data alone. It refuses to run when `NODE_ENV` is `production`, because the demo passwords are public.

For production, use `npm start` with `NODE_ENV=production`, a `MONGODB_URI` and a `JWT_SECRET` of at least
32 characters.

Settings (see [.env.example](.env.example)):

| Variable                                                | Default                                       | Meaning                                                                       |
| ------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------- |
| `NODE_ENV`                                              | `development`                                 | `development`, `test` or `production`                                         |
| `HOST`, `PORT`                                          | `127.0.0.1`, `4000`                           | Where the API listens                                                         |
| `MONGODB_URI`                                           | none                                          | The MongoDB to use; required by `npm run dev`, `npm start` and `npm run seed` |
| `JWT_SECRET`                                            | a development-only secret                     | Signs the tokens. Required in production (32+ characters)                     |
| `JWT_EXPIRES_IN`                                        | `1d`                                          | Token lifetime: a number followed by `s`, `m`, `h` or `d`                     |
| `CORS_ORIGINS`                                          | three localhost addresses; none in production | Browser origins allowed to call the API, comma-separated                      |
| `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_MINUTES` | `20`, `15`                                    | Register and login requests per IP address per window                         |
| `BCRYPT_ROUNDS`                                         | `10`                                          | Cost of the password hash (at least 10 in production)                         |
| `MEMORY_DB_PORT`                                        | a free port                                   | Fixed port for the temporary MongoDB of `dev:memory` and the tests            |

### Test

```bash
npm test                 # all tests, once
npm run test:coverage    # the same, with a coverage report
```

### Lint and format

```bash
npm run lint             # ESLint, fails on any warning
npm run format:check     # Prettier
```

The `overrides` in `package.json` pin four small packages that ESLint uses for its cache (`flat-cache` and
the `cacheable` packages) to their last releases that support Node.js 20; the newer ones require Node.js 22.

### Build

```bash
npm run build
```

There is nothing to compile: the API runs its JavaScript source directly. `npm run build` builds the whole
Express app (every route, model and data file) without opening a port or a database, so a broken import or a
missing file shows up before the server is started.

## Project structure

```text
src/
  server.js            entry point of npm run dev and npm start
  startServer.js       connects MongoDB, opens the port, arranges the graceful shutdown
  app.js               the Express app: helmet, CORS, logging, JSON body, routes, error handler
  config/env.js        reads and checks the environment variables
  config/store.js      the shop's fixed facts, read from src/data
  data/                brand.json, catalogue.json and art.json from the shared design pack
  routes/              one router per area, with authentication and role guards attached
  controllers/         read the request, validate it, call a service, write the response
  services/            the business rules: auth, cart, inventory, orders, pricing, products, stats, users
  models/              Mongoose schemas and indexes, the order counter and the checkout lock
  middleware/          authenticate, requireRole, auth rate limit, JSON-only bodies, 404 and the central
                       error handler
  validation/          hand-written request validators
  utils/               ApiError, asyncHandler, tokens, serializers, pagination, shutdown, logger
  db/                  database connection and seeding
scripts/
  dev-memory.js        npm run dev:memory
  memoryDatabase.js    starts the temporary MongoDB (also used by the tests)
  seed.js              npm run seed
  build.js             npm run build
tests/                 integration and unit tests
docs/
  API.md               every endpoint with a curl example and its real response
  leaf-and-ledger.postman_collection.json
```

## How it works

### A request from start to finish

Every request goes through the same layers. `src/app.js` applies helmet, CORS, logging (development only)
and the JSON body parser (`src/middleware/requireJsonBody.js` refuses a body sent with another content type),
then hands `/api` to the routers in `src/routes/`. A router attaches `authenticate` and `requireRole` where
needed and calls a controller. The controller passes the body or query to a validator in `src/validation/`,
calls a service in `src/services/` with the clean values, and turns the result into JSON with a serializer
from `src/utils/serializers.js`.

Express 4 does not catch errors from `async` handlers, so every async handler is wrapped in
`src/utils/asyncHandler.js`, which forwards any rejection to `next()`. Services throw `ApiError` objects
(`src/utils/ApiError.js`) such as `outOfStock(...)` or `forbidden(...)`. One error handler,
`src/middleware/errorHandler.js`, is the only code that writes error responses: it turns an `ApiError` into
`{ error: { code, message, details } }` with its status, turns broken JSON into a `VALIDATION_ERROR`, and
answers anything unexpected with a `500 INTERNAL` that reveals nothing (the real error is logged).
Unknown URLs reach `src/middleware/notFound.js` and get the same shape.

The serializers copy the contract's fields one by one. A password hash, Mongo's `_id` or `__v` can therefore
never reach a response by accident.

### Configuration

`src/config/env.js` reads every environment variable once, applies defaults and collects all problems into a
single error, so a wrong setup is fixed in one go. In production it requires a `JWT_SECRET` of at least 32
characters that is not the development one. Outside production, the fallback secret is a constant named
`DEVELOPMENT_ONLY_JWT_SECRET`, and the server prints a warning when it uses it. The checked configuration is
passed to `createApp(config)` and kept in `app.locals.config`; no handler reads `process.env`. `createApp`
opens no port and no database, so the tests can build apps with different settings side by side.

### Authentication and roles

`src/utils/token.js` signs an HS256 JWT whose subject is the user id and which also carries the role; the
algorithm is pinned when verifying. `src/middleware/authenticate.js` checks the `Authorization: Bearer`
header and then loads the user from MongoDB on every request. This costs one indexed lookup, and in return a
role change applies at once and a deleted account stops working before its token expires.

`src/middleware/requireRole.js` is the role guard. Roles are ordered (`customer`, `support`, `manager`,
`admin`), and `requireRole('manager')` lets in anyone at that position or above. `src/routes/admin.routes.js`
shows the whole permission table in a few lines. Ownership rules that depend on the data, such as "only the
customer who placed an order may cancel it", are checked in `src/services/order.service.js`.

Passwords are hashed with bcryptjs (`src/services/auth.service.js`). The `passwordHash` field has
`select: false` in `src/models/User.js`, so it is only loaded when login asks for it. Login gives the same
answer for an unknown email and a wrong password. Register always creates a `customer`, whatever the body
says. Register and login share one rate limiter per IP address (`src/middleware/authRateLimiter.js`).

### Validation

There is no validation library. `src/validation/reader.js` defines a small `FieldReader` class: a validator
reads each field it knows with a typed method (`string`, `email`, `integer`, `oneOf`, `object` and so on),
each method notes a problem instead of throwing, and `assertValid()` throws one `VALIDATION_ERROR` listing
every problem with its field path (for example `shippingAddress.pincode`). Fields the validator does not read
are never passed on, so a client cannot set `role`, `rating` or `price` where it should not. The app also
uses Express's simple query parser, so a query such as `?category[$ne]=plants` is not turned into an object
and can never become a MongoDB operator.

### Data model

- `src/models/Product.js`: products keep the string ids `p01` to `p24` that the other Leaf & Ledger projects
  use. A weighted text index (name 10, tags 5, short description 3, description 1) serves `?search=`, and
  further indexes serve category and price filters, the newest-first order and the stock filter.
- `src/models/CartItem.js`: each cart line is its own document with a unique index on `(user, product)`.
  Setting a quantity is one upsert, so repeated or simultaneous requests never create two lines.
- `src/models/Order.js`: an order stores a copy of each item (name, price, quantity, picture) as it was when
  bought, so later price changes or deletions do not change past orders.
- `src/models/Counter.js`: order numbers come from a counter document increased with an atomic `$inc`
  upsert, so two orders placed together never get the same number. `LL-000001` is the first.
- `src/models/CheckoutLock.js`: one short-lived document per customer while their checkout runs (see below).

Lists (`src/utils/pagination.js`) run the page query and the count in parallel and always end the sort with
`_id`, so items with equal prices never swap places between pages.

### Placing an order without transactions

This is the most important part of the API. A standalone MongoDB server, which is what `dev:memory`, the
tests and most small deployments run, has no multi-document transactions; those need a replica set. Yet an
order changes several product documents, and two customers may want the last item at the same moment.

`placeOrder` in `src/services/order.service.js` first takes the customer's checkout lock
(`src/models/CheckoutLock.js`): one document per customer, created by a single upsert on its unique `_id`
(the user id). While it exists, a second checkout of the same customer is answered `409 CONFLICT`, so a
double click or a retry cannot turn one cart into two orders. The lock is removed when the order is placed or
refused; one left behind by a process that stopped mid-checkout expires after 30 seconds. Holding the lock,
`placeOrder` works in four steps:

1. Load the cart. An empty cart is a `VALIDATION_ERROR`. If any line already asks for more than is in stock,
   the answer is `OUT_OF_STOCK` with every short product listed.
2. Take the stock with `reserveStock` in `src/services/inventory.service.js`. Each line is one
   `findOneAndUpdate({ _id, stock: { $gte: quantity } }, { $inc: { stock: -quantity } })`. A single-document
   update is atomic, so when two orders race for the last unit, the database lets exactly one of these
   updates match. If a later line fails, the lines already taken are put back with `releaseStock` before
   the `OUT_OF_STOCK` error is thrown, so a failed order leaves the stock as it found it.
3. Price the order with `priceOrder` in `src/services/pricing.service.js`, using the products as they are in
   the database (the client never sends prices), take the next order number and save the order. If saving
   fails, the stock is put back.
4. Remove the ordered lines from the cart.

Stock can never go below zero and is never sold twice. The trade-off: while a failed order is putting its
stock back, another customer may briefly be told an item is short. `tests/orders.concurrency.test.js` sends
truly parallel requests: two customers for the last unit, eight customers for three units, and one customer
sending the same cart three times at once.

### Status changes and cancelling

Allowed moves come from `statusTransitions` in `src/data/brand.json`. `moveOrder` in
`src/services/order.service.js` checks and changes the status in one conditional update
(`{ _id, status: { $in: statusesThatMayLeadHere } }`) that also pushes the new entry onto `statusHistory`.
Two simultaneous cancels cannot both succeed, so stock is returned exactly once. A move that is not allowed
is a `409 CONFLICT`.

### Pricing and business rules

The rules (shipping fee 79, free shipping from 999, the `WELCOME10` coupon, at most 10 per item, low stock at
5, the statuses) are read from `src/data/brand.json` through `src/config/store.js`. The web store, the
dashboard and the mobile app keep copies of the same design-pack files, so all four projects compute the same
totals. The discount is `Math.round(subtotal * 10 / 100)`. Free shipping is decided on the amount after the
discount, and `total = subtotal - discount + shipping`.

### Statistics

`src/services/stats.service.js` runs two aggregation pipelines and one query in parallel: order counts and
totals grouped by status (cancelled orders count as orders but not as revenue), best sellers by units from
orders that are not cancelled, and products at or below the low-stock level.

### Start-up, shutdown and dev:memory

`src/db/connect.js` waits until MongoDB has built every index before the port opens, because the unique
indexes (email, slug, order number, one cart line per product) are part of how the API stays correct.
`src/utils/shutdown.js` handles SIGINT and SIGTERM: it stops accepting connections, lets open requests
finish, closes the database and exits, or exits with code 1 if that takes more than 10 seconds.

`scripts/dev-memory.js` starts a real `mongod` through mongodb-memory-server in a temporary folder, seeds it
with `src/db/seed.js`, starts the server and prints the demo sign-ins. Stopping the server also stops that
MongoDB and deletes its data.

## Testing

```bash
npm test
npm run test:coverage
```

The suite has 399 tests in 17 files and runs in about 20 seconds. Most are integration tests: Supertest
sends real HTTP requests to the app, which talks to a real MongoDB started once for the whole run by
mongodb-memory-server (`tests/support/globalSetup.js`). Before every test the database is emptied and the
sample data loaded again, so each test starts from the same shop.

What is covered:

- Accounts (`tests/auth.test.js`): register and login, every validation rule, duplicate emails, missing,
  malformed, forged and expired tokens, a deleted account, and the rate limit.
- Catalogue (`tests/catalogue.test.js`): category counts, the product shape, every filter, every sort order,
  search ranking, pagination and invalid query values.
- Cart (`tests/cart.test.js`): setting, replacing and removing quantities, the 1 to 10 range, stock limits,
  unknown products and deleted products.
- Orders (`tests/orders.test.js`): coupon and shipping arithmetic, prices taken from the database, address
  validation, stock taken and returned, own orders and pagination, access to other customers' orders, and
  cancelling.
- Concurrency (`tests/orders.concurrency.test.js`): the race for the last item, many buyers for few items, a
  failure on a later item that must undo the earlier ones, a failed save that must return the stock, and one
  customer sending the same cart several times at once (the checkout lock).
- Staff (`tests/admin.*.test.js`): which roles are let in and which are refused on each staff endpoint, the
  status transitions, search and filters on the order list, product create, update and delete, statistics,
  and role changes.
- Infrastructure: configuration checks, security headers and CORS, request logging, the error handler and
  bodies that are not JSON, start-up errors, graceful shutdown, seeding and the validators.

Coverage from `npm run test:coverage`: 99.6% of lines and statements, 100% of branches and functions. The
only code not counted is the entry point `src/server.js`, which `tests/server.test.js` runs in a child
process. `npm run test:coverage` fails if line coverage drops below 85% (set in `vitest.config.js`).

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run lint` and `npm test` on Node 20 for every push and
pull request to `main`.

## Limitations and possible next steps

- Stock is protected by conditional updates and compensation, not by a transaction. It is never oversold,
  but an order that fails halfway briefly holds stock it then puts back. On a replica set, a MongoDB
  transaction would make each order all-or-nothing in one step.
- There are no refresh tokens and no logout: a token stays valid until it expires (one day by default). Role
  changes and deleted accounts take effect at once, but a single stolen token cannot be revoked early.
- The rate limiter keeps its counts in the memory of one process. Several server instances would need a
  shared store such as Redis.
- No email verification and no password reset.
- Coupons come from `brand.json`; there is no endpoint to manage them, and only percentage coupons exist.
- Payment is not part of the API. Placing an order is the end of the demo checkout.
- The staff order search uses a case-insensitive regular expression, which is fine for a demo shop but
  would need a search index for a large order history.
- Possible next steps: an OpenAPI description generated from the validators, a Docker Compose file with a
  MongoDB replica set, and refresh tokens.

## Related repositories

This API is one of four Leaf & Ledger projects that share one design pack and this API contract. The other
three:

- [react-ecommerce-store](https://github.com/ArnavNath2003/react-ecommerce-store): the web store
- [ecommerce-admin-dashboard](https://github.com/ArnavNath2003/ecommerce-admin-dashboard): the staff dashboard
- [react-native-shop-app](https://github.com/ArnavNath2003/react-native-shop-app): the mobile app

## License

[MIT](LICENSE), copyright (c) 2026 Arnav Nath ([github.com/ArnavNath2003](https://github.com/ArnavNath2003)).
