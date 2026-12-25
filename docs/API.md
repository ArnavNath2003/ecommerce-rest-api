# Leaf & Ledger API reference

Every endpoint of the API, with a curl example and the response it gave.

Leaf & Ledger is an invented shop. Products, prices, ratings, users and orders are sample data, and no
payment is ever taken.

## How these examples were recorded

All examples come from one scripted session against a fresh in-memory server, run on 2026-12-25:

```bash
PORT=4103 npm run dev:memory           # terminal 1: API, temporary MongoDB and sample data
export API=http://localhost:4103/api   # terminal 2: the commands below
```

With the default settings `npm run dev:memory` listens on port 4000, so use
`export API=http://localhost:4000/api` instead.

The steps are numbered in the order they ran (the `# Step` line in each example), so the state of the shop
(stock, cart, orders) follows from the steps before. The responses are the real ones, with three changes for
reading:

- JSON is pretty-printed.
- Access tokens are cut short and end in `...`. A real token is about 200 characters long.
- Where a full response would be very long, the command pipes it through [jq](https://jqlang.org/) and the
  filter is part of the command shown. The full shape of each resource is shown at least once.

Some commands use values from earlier steps, kept in shell variables: `$TOKEN` is the token of Ravi, the
customer registered in step 2, and `$RAVI_ID` his id; `$ORDER_ID` is the id of his first order (step 31),
`$ORDER2_ID` his second order (step 36), `$NEW_ID` the product created in step 62 and `$ADMIN_ID` the admin's
own id; `$ASHA_TOKEN` is the token of the demo customer Asha. The staff tokens are set in steps 48, 55 and 67.
To run the examples yourself in the same order, set the other variables at these points (with
[jq](https://jqlang.org/)):

```bash
# After step 2: Ravi's token and id
TOKEN=$(curl -s -X POST "$API/auth/login" -H "Content-Type: application/json" \
  -d '{"email":"ravi.kumar@example.com","password":"Sample@123"}' | jq -r .token)
RAVI_ID=$(curl -s "$API/auth/me" -H "Authorization: Bearer $TOKEN" | jq -r .user.id)

# After step 31: the first order, his newest at that moment
ORDER_ID=$(curl -s "$API/orders?limit=1" -H "Authorization: Bearer $TOKEN" | jq -r '.items[0].id')

# After step 36: the second order
ORDER2_ID=$(curl -s "$API/orders?limit=1" -H "Authorization: Bearer $TOKEN" | jq -r '.items[0].id')

# After step 43: the demo customer Asha's token
ASHA_TOKEN=$(curl -s -X POST "$API/auth/login" -H "Content-Type: application/json" \
  -d '{"email":"asha@leafledger.example","password":"Customer@123"}' | jq -r .token)

# After step 62: the new product
NEW_ID=$(curl -s "$API/products/mini-pot-set-of-2" | jq -r .product.id)

# After step 67: the admin's own id
ADMIN_ID=$(curl -s "$API/auth/me" -H "Authorization: Bearer $ADMIN_TOKEN" | jq -r .user.id)
```

## Contents

- [Conventions](#conventions)
- [Health](#health): `GET /api/health`
- [Accounts](#accounts): `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- [Catalogue](#catalogue): `GET /api/categories`, `GET /api/products`, `GET /api/products/:slug`
- [Cart](#cart): `GET /api/cart`, `PUT /api/cart/items/:productId`, `DELETE /api/cart`
- [Orders](#orders): `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`,
  `POST /api/orders/:id/cancel`
- [Staff: orders](#staff-orders): `GET /api/admin/orders`, `PATCH /api/admin/orders/:id/status`
- [Staff: products](#staff-products): `POST /api/admin/products`, `PUT /api/admin/products/:id`,
  `DELETE /api/admin/products/:id`
- [Staff: statistics](#staff-statistics): `GET /api/admin/stats`
- [Staff: users](#staff-users): `GET /api/admin/users`, `PATCH /api/admin/users/:id/role`
- [Other responses](#other-responses): unknown endpoints, broken JSON, rate limit, `GET /api`

## Conventions

- Base path `/api`. Requests and responses are JSON. Dates are ISO 8601 strings in UTC. Money is a whole
  number of rupees.
- Signed-in endpoints need the header `Authorization: Bearer <token>`. The token comes from register or
  login. It is a JWT signed with HS256 whose payload holds the user id (`sub`), the `role`, and the issue and
  expiry times (`iat`, `exp`). It expires after `JWT_EXPIRES_IN` (default `1d`). The user and role are read
  from the database on every request, so a role change applies at once.
- Lists have the shape `{ "items": [...], "page": 1, "limit": 12, "total": 24, "totalPages": 2 }`. `page`
  starts at 1; `limit` is 1 to 50 and 12 when left out.
- Every error has the shape below. `details` lists the fields that were wrong, all at once, and is an empty
  list when no single field is to blame.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are missing or not valid",
    "details": [{ "field": "email", "message": "Enter a valid email address" }]
  }
}
```

| Status | Code               | When                                                                                                                                                 |
| ------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR` | A field or query parameter is missing or wrong, the body is not a JSON object or not sent as JSON, an unknown coupon code, an empty cart at checkout |
| 401    | `UNAUTHENTICATED`  | No token, a forged or expired token, a deleted account, a wrong email or password                                                                    |
| 403    | `FORBIDDEN`        | The role is too low, or the order belongs to someone else                                                                                            |
| 404    | `NOT_FOUND`        | Unknown product, order, user or endpoint                                                                                                             |
| 409    | `CONFLICT`         | Email or slug already taken, a status change the order cannot make, a second checkout while the first runs                                           |
| 409    | `OUT_OF_STOCK`     | More units asked for than are in stock                                                                                                               |
| 429    | `RATE_LIMITED`     | Too many register or login requests from one address                                                                                                 |
| 500    | `INTERNAL`         | An unexpected error; the response reveals nothing about it                                                                                           |

Roles, from lowest to highest: `customer` shops and sees their own orders; `support` reads all orders,
customers and statistics; `manager` also changes order status and adds and edits products and stock;
`admin` also deletes products and changes roles.

## Health

### GET /api/health

Anyone. Answers while the process is running.

```bash
# Step 1
curl -s "$API/health"
```

Response: `200 OK`

```json
{
  "status": "ok"
}
```

## Accounts

### POST /api/auth/register

Anyone. Body `{ name, email, password }`: name 2 to 60 characters, a valid email (stored in lower case),
password at least 8 characters with a letter and a digit. Creates a `customer`; a `role` in the body is
ignored. Answers `201` with `{ token, user }`. The password is stored as a bcrypt hash and never returned.

```bash
# Step 2
curl -s -X POST "$API/auth/register" \
  -H "Content-Type: application/json" \
  -d '{"name":"Ravi Kumar","email":"ravi.kumar@example.com","password":"Sample@123"}'
```

Response: `201 Created`

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "6b2de3fe5bddd752172975dd",
    "name": "Ravi Kumar",
    "email": "ravi.kumar@example.com",
    "role": "customer"
  }
}
```

Every problem is reported in one response:

```bash
# Step 3
curl -s -X POST "$API/auth/register" \
  -H "Content-Type: application/json" \
  -d '{"name":"R","email":"not-an-email","password":"short"}'
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are missing or not valid",
    "details": [
      {
        "field": "name",
        "message": "Name must be at least 2 characters"
      },
      {
        "field": "email",
        "message": "Enter a valid email address"
      },
      {
        "field": "password",
        "message": "Password must be at least 8 characters and include a letter and a digit"
      }
    ]
  }
}
```

An email that is already registered:

```bash
# Step 4
curl -s -X POST "$API/auth/register" \
  -H "Content-Type: application/json" \
  -d '{"name":"Ravi Kumar","email":"ravi.kumar@example.com","password":"Sample@123"}'
```

Response: `409 Conflict`

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "An account with this email already exists",
    "details": [
      {
        "field": "email",
        "message": "This email is already registered"
      }
    ]
  }
}
```

### POST /api/auth/login

Anyone. Body `{ email, password }`. Answers `200` with `{ token, user }`.

```bash
# Step 5
curl -s -X POST "$API/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"ravi.kumar@example.com","password":"Sample@123"}'
```

Response: `200 OK`

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "6b2de3fe5bddd752172975dd",
    "name": "Ravi Kumar",
    "email": "ravi.kumar@example.com",
    "role": "customer"
  }
}
```

A wrong password and an unknown email get the same answer, so neither is revealed:

```bash
# Step 6
curl -s -X POST "$API/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"ravi.kumar@example.com","password":"Wrong@123"}'
```

Response: `401 Unauthorized`

```json
{
  "error": {
    "code": "UNAUTHENTICATED",
    "message": "Email or password is incorrect",
    "details": []
  }
}
```

Register and login share a rate limit per IP address (default 20 requests in 15 minutes); see
[Rate limit](#rate-limit).

### GET /api/auth/me

Signed in. Answers `{ user }` for the token's owner.

```bash
# Step 7
curl -s "$API/auth/me" -H "Authorization: Bearer $TOKEN"
```

Response: `200 OK`

```json
{
  "user": {
    "id": "6b2de3fe5bddd752172975dd",
    "name": "Ravi Kumar",
    "email": "ravi.kumar@example.com",
    "role": "customer"
  }
}
```

Without a token, and with a token that is not valid:

```bash
# Step 8
curl -s "$API/auth/me"
```

Response: `401 Unauthorized`

```json
{
  "error": {
    "code": "UNAUTHENTICATED",
    "message": "Sign in first: send the header \"Authorization: Bearer <token>\"",
    "details": []
  }
}
```

```bash
# Step 9
curl -s "$API/auth/me" -H "Authorization: Bearer not-a-real-token"
```

Response: `401 Unauthorized`

```json
{
  "error": {
    "code": "UNAUTHENTICATED",
    "message": "The access token is not valid.",
    "details": []
  }
}
```

## Catalogue

### GET /api/categories

Anyone. The five categories of the shop, each with the number of products it holds now.

```bash
# Step 10
curl -s "$API/categories"
```

Response: `200 OK`

```json
{
  "items": [
    {
      "slug": "plants",
      "name": "Plants",
      "blurb": "Easy-care greens for desks and shelves.",
      "productCount": 6
    },
    {
      "slug": "pots-planters",
      "name": "Pots & Planters",
      "blurb": "Homes for your plants, in clay, ceramic and wood.",
      "productCount": 5
    },
    {
      "slug": "desk",
      "name": "Desk",
      "blurb": "Lamps, mats and organisers for a tidy workspace.",
      "productCount": 6
    },
    {
      "slug": "stationery",
      "name": "Stationery",
      "blurb": "Notebooks, planners and pens that are nice to use.",
      "productCount": 4
    },
    {
      "slug": "mugs-bottles",
      "name": "Mugs & Bottles",
      "blurb": "For the tea, coffee and water that keep you going.",
      "productCount": 3
    }
  ]
}
```

### GET /api/products

Anyone. A list of products.

| Query                  | Values                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `search`               | Text search in name, tags and descriptions (a match in the name counts most). Up to 80 characters.                                         |
| `category`             | `plants`, `pots-planters`, `desk`, `stationery` or `mugs-bottles`                                                                          |
| `minPrice`, `maxPrice` | Whole rupees; both ends are included                                                                                                       |
| `inStock`              | `true` leaves out products with no stock; `false` is the same as leaving it out                                                            |
| `sort`                 | `newest` (the default), `price-asc`, `price-desc`, `rating`, `popular` (most ratings). A search with no `sort` shows the best match first. |
| `page`, `limit`        | See [Conventions](#conventions)                                                                                                            |

The full product shape, one product per page:

```bash
# Step 11
curl -s "$API/products?limit=1"
```

Response: `200 OK`

```json
{
  "items": [
    {
      "id": "p09",
      "slug": "oak-planter-stand",
      "name": "Oak Planter Stand",
      "category": "pots-planters",
      "price": 1299,
      "compareAtPrice": null,
      "badge": "New",
      "rating": 4.7,
      "ratingCount": 58,
      "stock": 9,
      "shortDescription": "Lifts a pot off the floor on three oak legs.",
      "description": "A ceramic bowl planter on a solid oak stand. It raises a medium plant to window height and keeps the floor underneath dry.",
      "features": ["Solid oak legs", "Removable ceramic bowl", "Holds pots up to 20 cm"],
      "specs": {
        "Height": "42 cm",
        "Bowl diameter": "22 cm",
        "Material": "Oak and ceramic"
      },
      "tags": ["wood", "statement"],
      "art": {
        "kind": "planter-stand",
        "colors": {
          "bg": "#EFE8DA",
          "a": "#F4F0E6",
          "b": "#DAD3C3",
          "c": "#F4F0E6",
          "d": "#9A6B3F",
          "e": "#C8643C"
        }
      },
      "createdAt": "2026-12-02T00:00:00.000Z"
    }
  ],
  "page": 1,
  "limit": 1,
  "total": 24,
  "totalPages": 24
}
```

Filtering by category, price and stock, cheapest first:

```bash
# Step 12
curl -s "$API/products?category=plants&maxPrice=500&inStock=true&sort=price-asc" \
  | jq '{total, items: [.items[] | {name, price, stock}]}'
```

Response: `200 OK`

```json
{
  "total": 3,
  "items": [
    {
      "name": "Desert Cactus",
      "price": 349,
      "stock": 3
    },
    {
      "name": "Jade Succulent Bowl",
      "price": 399,
      "stock": 41
    },
    {
      "name": "Trailing Money Plant",
      "price": 479,
      "stock": 27
    }
  ]
}
```

Searching:

```bash
# Step 13
curl -s "$API/products?search=lamp" | jq '{total, items: [.items[] | {name, price}]}'
```

Response: `200 OK`

```json
{
  "total": 2,
  "items": [
    {
      "name": "Task Lamp Terracotta",
      "price": 1699
    },
    {
      "name": "Arc Desk Lamp",
      "price": 1899
    }
  ]
}
```

Paging through the whole catalogue, most expensive first:

```bash
# Step 14
curl -s "$API/products?sort=price-desc&page=2&limit=5" \
  | jq '{page, limit, total, totalPages, items: [.items[] | {name, price}]}'
```

Response: `200 OK`

```json
{
  "page": 2,
  "limit": 5,
  "total": 24,
  "totalPages": 5,
  "items": [
    {
      "name": "Cork Desk Mat",
      "price": 899
    },
    {
      "name": "Steel Water Bottle",
      "price": 899
    },
    {
      "name": "Bamboo Desk Organiser",
      "price": 799
    },
    {
      "name": "Walnut Pen Tray",
      "price": 649
    },
    {
      "name": "Peace Lily",
      "price": 629
    }
  ]
}
```

Wrong query values are reported together:

```bash
# Step 15
curl -s "$API/products?minPrice=900&maxPrice=100&sort=cheapest&limit=80"
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are missing or not valid",
    "details": [
      {
        "field": "sort",
        "message": "Sort must be one of: newest, price-asc, price-desc, rating, popular"
      },
      {
        "field": "limit",
        "message": "Limit must be between 1 and 50"
      },
      {
        "field": "minPrice",
        "message": "Minimum price cannot be higher than the maximum price"
      }
    ]
  }
}
```

### GET /api/products/:slug

Anyone. Answers `{ product }`.

```bash
# Step 16
curl -s "$API/products/snake-plant"
```

Response: `200 OK`

```json
{
  "product": {
    "id": "p01",
    "slug": "snake-plant",
    "name": "Snake Plant",
    "category": "plants",
    "price": 549,
    "compareAtPrice": 649,
    "badge": "Bestseller",
    "rating": 4.7,
    "ratingCount": 212,
    "stock": 34,
    "shortDescription": "Tall, tough and happy in low light.",
    "description": "The snake plant is the easiest desk companion there is. It tolerates low light and missed waterings, and its upright leaves take almost no space.",
    "features": [
      "Water every 2 to 3 weeks",
      "Low to bright indirect light",
      "Comes in a 5-inch terracotta pot"
    ],
    "specs": {
      "Height": "35 to 45 cm",
      "Pot": "Terracotta, 5 inch",
      "Care level": "Very easy"
    },
    "tags": ["low-light", "beginner"],
    "art": {
      "kind": "plant-snake",
      "colors": {
        "bg": "#E4EDE0",
        "a": "#2F6B4F",
        "b": "#4C8C63",
        "c": "#C8643C",
        "d": "#A64F2C",
        "e": "#CFE3B4"
      }
    },
    "createdAt": "2026-06-12T00:00:00.000Z"
  }
}
```

```bash
# Step 17
curl -s "$API/products/no-such-plant"
```

Response: `404 Not Found`

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Product not found",
    "details": []
  }
}
```

## Cart

Every cart endpoint needs a signed-in user and works on that user's own cart. A cart is
`{ items: [{ product, quantity }], subtotal }`, with the full product in each line and the subtotal computed
from the current prices.

### GET /api/cart

```bash
# Step 18
curl -s "$API/cart" -H "Authorization: Bearer $TOKEN"
```

Response: `200 OK`

```json
{
  "cart": {
    "items": [],
    "subtotal": 0
  }
}
```

### PUT /api/cart/items/:productId

Body `{ quantity }`: a whole number from 0 to 10, and never more than the product's stock. It sets the
quantity (it does not add to it), so sending the same request twice changes nothing. `0` removes the line.
Answers `{ cart }`.

```bash
# Step 19
curl -s -X PUT "$API/cart/items/p21" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"quantity":3}'
```

Response: `200 OK`

```json
{
  "cart": {
    "items": [
      {
        "product": {
          "id": "p21",
          "slug": "gel-pen-set-of-3",
          "name": "Gel Pen Set of 3",
          "category": "stationery",
          "price": 299,
          "compareAtPrice": null,
          "badge": null,
          "rating": 4.4,
          "ratingCount": 98,
          "stock": 52,
          "shortDescription": "Smooth 0.5 mm pens in three inks.",
          "description": "Three refillable gel pens in forest green, terracotta and black. The 0.5 mm tip writes cleanly on our notebook paper without bleeding.",
          "features": ["0.5 mm tip", "Refillable", "Three ink colours"],
          "specs": {
            "Tip": "0.5 mm",
            "Ink": "Gel, quick-dry",
            "Pack": "3 pens"
          },
          "tags": ["pens"],
          "art": {
            "kind": "pen-set",
            "colors": {
              "bg": "#E8EDE9",
              "a": "#DAD3C3",
              "b": "#1F4D3A",
              "c": "#2B2F2D",
              "d": "#2B2F2D",
              "e": "#C8643C"
            }
          },
          "createdAt": "2026-07-14T00:00:00.000Z"
        },
        "quantity": 3
      }
    ],
    "subtotal": 897
  }
}
```

The next steps fill the cart for the order further down. They print only a summary of each cart:

```bash
# Step 21
curl -s -X PUT "$API/cart/items/p01" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"quantity":2}' \
  | jq '{items: [.cart.items[] | {id: .product.id, name: .product.name, price: .product.price, quantity}], subtotal: .cart.subtotal}'
```

Response: `200 OK`

```json
{
  "items": [
    {
      "id": "p01",
      "name": "Snake Plant",
      "price": 549,
      "quantity": 2
    }
  ],
  "subtotal": 1098
}
```

```bash
# Step 22
curl -s -X PUT "$API/cart/items/p18" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"quantity":1}' \
  | jq '{items: [.cart.items[] | {id: .product.id, name: .product.name, price: .product.price, quantity}], subtotal: .cart.subtotal}'
```

Response: `200 OK`

```json
{
  "items": [
    {
      "id": "p01",
      "name": "Snake Plant",
      "price": 549,
      "quantity": 2
    },
    {
      "id": "p18",
      "name": "Dot Grid Notebook",
      "price": 399,
      "quantity": 1
    }
  ],
  "subtotal": 1497
}
```

```bash
# Step 23
curl -s -X PUT "$API/cart/items/p21" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"quantity":1}' \
  | jq '{items: [.cart.items[] | {id: .product.id, name: .product.name, price: .product.price, quantity}], subtotal: .cart.subtotal}'
```

Response: `200 OK`

```json
{
  "items": [
    {
      "id": "p01",
      "name": "Snake Plant",
      "price": 549,
      "quantity": 2
    },
    {
      "id": "p18",
      "name": "Dot Grid Notebook",
      "price": 399,
      "quantity": 1
    },
    {
      "id": "p21",
      "name": "Gel Pen Set of 3",
      "price": 299,
      "quantity": 1
    }
  ],
  "subtotal": 1796
}
```

Quantity 0 removes the line:

```bash
# Step 24
curl -s -X PUT "$API/cart/items/p21" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"quantity":0}' \
  | jq '{items: [.cart.items[] | {id: .product.id, name: .product.name, price: .product.price, quantity}], subtotal: .cart.subtotal}'
```

Response: `200 OK`

```json
{
  "items": [
    {
      "id": "p01",
      "name": "Snake Plant",
      "price": 549,
      "quantity": 2
    },
    {
      "id": "p18",
      "name": "Dot Grid Notebook",
      "price": 399,
      "quantity": 1
    }
  ],
  "subtotal": 1497
}
```

More than 10, more than the stock (Desert Cactus has 3 left), and an unknown product:

```bash
# Step 25
curl -s -X PUT "$API/cart/items/p01" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"quantity":11}'
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Quantity must be between 0 and 10",
    "details": [
      {
        "field": "quantity",
        "message": "Quantity must be between 0 and 10"
      }
    ]
  }
}
```

```bash
# Step 26
curl -s -X PUT "$API/cart/items/p04" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"quantity":5}'
```

Response: `409 Conflict`

```json
{
  "error": {
    "code": "OUT_OF_STOCK",
    "message": "Only 3 left of Desert Cactus",
    "details": [
      {
        "field": "quantity",
        "message": "Only 3 left of Desert Cactus"
      }
    ]
  }
}
```

```bash
# Step 27
curl -s -X PUT "$API/cart/items/p99" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"quantity":1}'
```

Response: `404 Not Found`

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Product not found",
    "details": []
  }
}
```

### DELETE /api/cart

Empties the cart and answers `{ cart }`. This step ran right after step 19:

```bash
# Step 20
curl -s -X DELETE "$API/cart" -H "Authorization: Bearer $TOKEN"
```

Response: `200 OK`

```json
{
  "cart": {
    "items": [],
    "subtotal": 0
  }
}
```

## Orders

### POST /api/orders

Signed in. Body `{ shippingAddress, couponCode? }`. The items come from the caller's cart, and every price
from the database. Answers `201` with `{ order }` and empties the cart.

- `shippingAddress`: `fullName`, `phone` (10 digits), `line1`, optional `line2`, `city`, `state` and
  `pincode` (6 digits).
- `couponCode`: `WELCOME10` takes 10% off the subtotal, rounded to a whole rupee. Letter case and spaces
  around it do not matter. Any other code is a `VALIDATION_ERROR`.
- Shipping is 79, and free when the subtotal after the discount is 999 or more.
  `total = subtotal - discount + shipping`.
- Stock is taken when the order is placed. If any item is short, nothing is taken and the answer is
  `409 OUT_OF_STOCK`, with one entry in `details` per short product (`field` is the product id).
- One cart becomes at most one order. While a checkout of the same customer is still running (a double
  click, a retry), a second one is answered `409 CONFLICT` with the message "This cart is already being
  turned into an order. Check your orders before you try again."

An unknown coupon, and an address with a short phone number and no pincode:

```bash
# Step 28
curl -s -X POST "$API/orders" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "shippingAddress": {
    "fullName": "Ravi Kumar",
    "phone": "9876543210",
    "line1": "14 Lake View Road",
    "line2": "Flat 3B",
    "city": "Bengaluru",
    "state": "Karnataka",
    "pincode": "560001"
  },
  "couponCode": "FREE50"
}'
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "This coupon code is not valid",
    "details": [
      {
        "field": "couponCode",
        "message": "This coupon code is not valid"
      }
    ]
  }
}
```

```bash
# Step 29
curl -s -X POST "$API/orders" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "shippingAddress": {
    "fullName": "Ravi Kumar",
    "phone": "12345",
    "line1": "14 Lake View Road",
    "city": "Bengaluru",
    "state": "Karnataka"
  }
}'
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are missing or not valid",
    "details": [
      {
        "field": "shippingAddress.phone",
        "message": "Phone must be 10 digits"
      },
      {
        "field": "shippingAddress.pincode",
        "message": "Pincode is required"
      }
    ]
  }
}
```

Stock of the Snake Plant before the order:

```bash
# Step 30
curl -s "$API/products/snake-plant" | jq .product.stock
```

Response: `200 OK`

```json
34
```

The order. Subtotal 2 x 549 + 399 = 1497; the coupon takes 10% = 149.7, rounded to 150; 1497 - 150 = 1347
is over 999, so shipping is free:

```bash
# Step 31
curl -s -X POST "$API/orders" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "shippingAddress": {
    "fullName": "Ravi Kumar",
    "phone": "9876543210",
    "line1": "14 Lake View Road",
    "line2": "Flat 3B",
    "city": "Bengaluru",
    "state": "Karnataka",
    "pincode": "560001"
  },
  "couponCode": "WELCOME10"
}'
```

Response: `201 Created`

```json
{
  "order": {
    "id": "6b2de3ff5bddd752172975df",
    "orderNumber": "LL-000001",
    "userId": "6b2de3fe5bddd752172975dd",
    "items": [
      {
        "productId": "p01",
        "slug": "snake-plant",
        "name": "Snake Plant",
        "price": 549,
        "quantity": 2,
        "art": {
          "kind": "plant-snake",
          "colors": {
            "bg": "#E4EDE0",
            "a": "#2F6B4F",
            "b": "#4C8C63",
            "c": "#C8643C",
            "d": "#A64F2C",
            "e": "#CFE3B4"
          }
        }
      },
      {
        "productId": "p18",
        "slug": "dot-grid-notebook",
        "name": "Dot Grid Notebook",
        "price": 399,
        "quantity": 1,
        "art": {
          "kind": "notebook",
          "colors": {
            "bg": "#E5ECE3",
            "a": "#1F4D3A",
            "b": "#163829",
            "c": "#1F4D3A",
            "d": "#163829",
            "e": "#C8643C"
          }
        }
      }
    ],
    "subtotal": 1497,
    "discount": 150,
    "couponCode": "WELCOME10",
    "shipping": 0,
    "total": 1347,
    "status": "placed",
    "statusHistory": [
      {
        "status": "placed",
        "at": "2026-12-25T03:33:19.597Z"
      }
    ],
    "shippingAddress": {
      "fullName": "Ravi Kumar",
      "phone": "9876543210",
      "line1": "14 Lake View Road",
      "line2": "Flat 3B",
      "city": "Bengaluru",
      "state": "Karnataka",
      "pincode": "560001"
    },
    "createdAt": "2026-12-25T03:33:19.597Z"
  }
}
```

The stock went down by 2, and the cart is empty:

```bash
# Step 32
curl -s "$API/products/snake-plant" | jq .product.stock
```

Response: `200 OK`

```json
32
```

```bash
# Step 33
curl -s "$API/cart" -H "Authorization: Bearer $TOKEN"
```

Response: `200 OK`

```json
{
  "cart": {
    "items": [],
    "subtotal": 0
  }
}
```

Ordering again with the empty cart:

```bash
# Step 34
curl -s -X POST "$API/orders" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "shippingAddress": {
    "fullName": "Ravi Kumar",
    "phone": "9876543210",
    "line1": "14 Lake View Road",
    "line2": "Flat 3B",
    "city": "Bengaluru",
    "state": "Karnataka",
    "pincode": "560001"
  }
}'
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Your cart is empty",
    "details": [
      {
        "field": "cart",
        "message": "Your cart is empty"
      }
    ]
  }
}
```

A second order, without a coupon, of one Desert Cactus at 349. It is under 999, so shipping is 79:

```bash
# Step 35
curl -s -X PUT "$API/cart/items/p04" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"quantity":1}' \
  | jq '{items: [.cart.items[] | {id: .product.id, name: .product.name, price: .product.price, quantity}], subtotal: .cart.subtotal}'
```

Response: `200 OK`

```json
{
  "items": [
    {
      "id": "p04",
      "name": "Desert Cactus",
      "price": 349,
      "quantity": 1
    }
  ],
  "subtotal": 349
}
```

```bash
# Step 36
curl -s -X POST "$API/orders" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "shippingAddress": {
    "fullName": "Ravi Kumar",
    "phone": "9876543210",
    "line1": "14 Lake View Road",
    "line2": "Flat 3B",
    "city": "Bengaluru",
    "state": "Karnataka",
    "pincode": "560001"
  }
}' \
  | jq '.order | {orderNumber, subtotal, discount, couponCode, shipping, total, status}'
```

Response: `201 Created`

```json
{
  "orderNumber": "LL-000002",
  "subtotal": 349,
  "discount": 0,
  "couponCode": null,
  "shipping": 79,
  "total": 428,
  "status": "placed"
}
```

### GET /api/orders

Signed in. The caller's own orders, newest first. Query `page` and `limit`.

```bash
# Step 41
curl -s "$API/orders?limit=1" \
  -H "Authorization: Bearer $TOKEN" \
  | jq '{page, limit, total, totalPages, items: [.items[] | {id, orderNumber, status, total}]}'
```

Response: `200 OK`

```json
{
  "page": 1,
  "limit": 1,
  "total": 2,
  "totalPages": 2,
  "items": [
    {
      "id": "6b2de3ff5bddd752172975e0",
      "orderNumber": "LL-000002",
      "status": "cancelled",
      "total": 428
    }
  ]
}
```

### GET /api/orders/:id

The customer who placed the order, or any member of staff.

```bash
# Step 42
curl -s "$API/orders/$ORDER_ID" \
  -H "Authorization: Bearer $TOKEN" \
  | jq '.order | {orderNumber, subtotal, discount, couponCode, shipping, total, status}'
```

Response: `200 OK`

```json
{
  "orderNumber": "LL-000001",
  "subtotal": 1497,
  "discount": 150,
  "couponCode": "WELCOME10",
  "shipping": 0,
  "total": 1347,
  "status": "placed"
}
```

An id that does not exist:

```bash
# Step 43
curl -s "$API/orders/not-an-order-id" -H "Authorization: Bearer $TOKEN"
```

Response: `404 Not Found`

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Order not found",
    "details": []
  }
}
```

Another customer (the demo customer Asha, whose token is `$ASHA_TOKEN`) may not read it:

```bash
# Step 44
curl -s "$API/orders/$ORDER_ID" -H "Authorization: Bearer $ASHA_TOKEN"
```

Response: `403 Forbidden`

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "This order belongs to another customer",
    "details": []
  }
}
```

### POST /api/orders/:id/cancel

Only the customer who placed the order, and only while it is `placed` or `packed`. The stock of every item
is put back. Staff cancel through [PATCH /api/admin/orders/:id/status](#patch-apiadminordersidstatus).

Desert Cactus stock after the second order, the cancellation, and the stock afterwards:

```bash
# Step 37
curl -s "$API/products/desert-cactus" | jq .product.stock
```

Response: `200 OK`

```json
2
```

```bash
# Step 38
curl -s -X POST "$API/orders/$ORDER2_ID/cancel" \
  -H "Authorization: Bearer $TOKEN" \
  | jq '.order | {orderNumber, status, statusHistory}'
```

Response: `200 OK`

```json
{
  "orderNumber": "LL-000002",
  "status": "cancelled",
  "statusHistory": [
    {
      "status": "placed",
      "at": "2026-12-25T03:33:19.693Z"
    },
    {
      "status": "cancelled",
      "at": "2026-12-25T03:33:19.736Z"
    }
  ]
}
```

```bash
# Step 39
curl -s "$API/products/desert-cactus" | jq .product.stock
```

Response: `200 OK`

```json
3
```

Cancelling twice:

```bash
# Step 40
curl -s -X POST "$API/orders/$ORDER2_ID/cancel" -H "Authorization: Bearer $TOKEN"
```

Response: `409 Conflict`

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "The order is already cancelled",
    "details": []
  }
}
```

Another customer:

```bash
# Step 45
curl -s -X POST "$API/orders/$ORDER_ID/cancel" -H "Authorization: Bearer $ASHA_TOKEN"
```

Response: `403 Forbidden`

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "Only the customer who placed this order can cancel it",
    "details": []
  }
}
```

## Staff: orders

The staff examples sign in with the demo accounts and keep each token in a shell variable. As a check, each
command prints the first 20 characters of the token (they are the same for every token):

```bash
# Step 48
MANAGER_TOKEN=$(curl -s -X POST "$API/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"manager@leafledger.example","password":"Manager@123"}' \
  | jq -r .token); echo "${MANAGER_TOKEN:0:20}"
```

Prints:

```text
eyJhbGciOiJIUzI1NiIs
```

```bash
# Step 55
SUPPORT_TOKEN=$(curl -s -X POST "$API/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"support@leafledger.example","password":"Support@123"}' \
  | jq -r .token); echo "${SUPPORT_TOKEN:0:20}"
```

Prints:

```text
eyJhbGciOiJIUzI1NiIs
```

```bash
# Step 67
ADMIN_TOKEN=$(curl -s -X POST "$API/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@leafledger.example","password":"Admin@123"}' \
  | jq -r .token); echo "${ADMIN_TOKEN:0:20}"
```

Prints:

```text
eyJhbGciOiJIUzI1NiIs
```

### GET /api/admin/orders

Support, manager or admin. Every order, newest first, each with `customer: { id, name, email }`.

| Query           | Values                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------- |
| `status`        | `placed`, `packed`, `shipped`, `delivered` or `cancelled`                                 |
| `search`        | Part of the order number, or of the customer's name or email; letter case does not matter |
| `page`, `limit` | See [Conventions](#conventions)                                                           |

This ran after the status changes below, so the order is `delivered`:

```bash
# Step 56
curl -s "$API/admin/orders?search=ravi&status=delivered" \
  -H "Authorization: Bearer $SUPPORT_TOKEN"
```

Response: `200 OK`

```json
{
  "items": [
    {
      "id": "6b2de3ff5bddd752172975df",
      "orderNumber": "LL-000001",
      "userId": "6b2de3fe5bddd752172975dd",
      "items": [
        {
          "productId": "p01",
          "slug": "snake-plant",
          "name": "Snake Plant",
          "price": 549,
          "quantity": 2,
          "art": {
            "kind": "plant-snake",
            "colors": {
              "bg": "#E4EDE0",
              "a": "#2F6B4F",
              "b": "#4C8C63",
              "c": "#C8643C",
              "d": "#A64F2C",
              "e": "#CFE3B4"
            }
          }
        },
        {
          "productId": "p18",
          "slug": "dot-grid-notebook",
          "name": "Dot Grid Notebook",
          "price": 399,
          "quantity": 1,
          "art": {
            "kind": "notebook",
            "colors": {
              "bg": "#E5ECE3",
              "a": "#1F4D3A",
              "b": "#163829",
              "c": "#1F4D3A",
              "d": "#163829",
              "e": "#C8643C"
            }
          }
        }
      ],
      "subtotal": 1497,
      "discount": 150,
      "couponCode": "WELCOME10",
      "shipping": 0,
      "total": 1347,
      "status": "delivered",
      "statusHistory": [
        {
          "status": "placed",
          "at": "2026-12-25T03:33:19.597Z"
        },
        {
          "status": "packed",
          "at": "2026-12-25T03:33:20.127Z"
        },
        {
          "status": "shipped",
          "at": "2026-12-25T03:33:20.147Z"
        },
        {
          "status": "delivered",
          "at": "2026-12-25T03:33:20.165Z"
        }
      ],
      "shippingAddress": {
        "fullName": "Ravi Kumar",
        "phone": "9876543210",
        "line1": "14 Lake View Road",
        "line2": "Flat 3B",
        "city": "Bengaluru",
        "state": "Karnataka",
        "pincode": "560001"
      },
      "createdAt": "2026-12-25T03:33:19.597Z",
      "customer": {
        "id": "6b2de3fe5bddd752172975dd",
        "name": "Ravi Kumar",
        "email": "ravi.kumar@example.com"
      }
    }
  ],
  "page": 1,
  "limit": 12,
  "total": 1,
  "totalPages": 1
}
```

```bash
# Step 57
curl -s "$API/admin/orders?status=cancelled" \
  -H "Authorization: Bearer $SUPPORT_TOKEN" \
  | jq '{total, items: [.items[] | {orderNumber, status, total, customer}]}'
```

Response: `200 OK`

```json
{
  "total": 1,
  "items": [
    {
      "orderNumber": "LL-000002",
      "status": "cancelled",
      "total": 428,
      "customer": {
        "id": "6b2de3fe5bddd752172975dd",
        "name": "Ravi Kumar",
        "email": "ravi.kumar@example.com"
      }
    }
  ]
}
```

```bash
# Step 58
curl -s "$API/admin/orders?status=lost" -H "Authorization: Bearer $SUPPORT_TOKEN"
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Status must be one of: placed, packed, shipped, delivered, cancelled",
    "details": [
      {
        "field": "status",
        "message": "Status must be one of: placed, packed, shipped, delivered, cancelled"
      }
    ]
  }
}
```

A customer:

```bash
# Step 46
curl -s "$API/admin/orders" -H "Authorization: Bearer $TOKEN"
```

Response: `403 Forbidden`

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "This action needs the support role or higher",
    "details": []
  }
}
```

### PATCH /api/admin/orders/:id/status

Manager or admin. Body `{ status }`. An order moves only along `placed -> packed -> shipped -> delivered`,
and from `placed` or `packed` to `cancelled`; any other change is a `409 CONFLICT`. Cancelling puts the stock
back. Every change is added to `statusHistory`.

Skipping a step:

```bash
# Step 49
curl -s -X PATCH "$API/admin/orders/$ORDER_ID/status" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"shipped"}'
```

Response: `409 Conflict`

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "An order that is placed cannot become shipped",
    "details": []
  }
}
```

Moving the first order along:

```bash
# Step 50
curl -s -X PATCH "$API/admin/orders/$ORDER_ID/status" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"packed"}' \
  | jq '.order | {orderNumber, status, statusHistory}'
```

Response: `200 OK`

```json
{
  "orderNumber": "LL-000001",
  "status": "packed",
  "statusHistory": [
    {
      "status": "placed",
      "at": "2026-12-25T03:33:19.597Z"
    },
    {
      "status": "packed",
      "at": "2026-12-25T03:33:20.127Z"
    }
  ]
}
```

```bash
# Step 51
curl -s -X PATCH "$API/admin/orders/$ORDER_ID/status" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"shipped"}' \
  | jq '.order | {orderNumber, status, statusHistory}'
```

Response: `200 OK`

```json
{
  "orderNumber": "LL-000001",
  "status": "shipped",
  "statusHistory": [
    {
      "status": "placed",
      "at": "2026-12-25T03:33:19.597Z"
    },
    {
      "status": "packed",
      "at": "2026-12-25T03:33:20.127Z"
    },
    {
      "status": "shipped",
      "at": "2026-12-25T03:33:20.147Z"
    }
  ]
}
```

```bash
# Step 52
curl -s -X PATCH "$API/admin/orders/$ORDER_ID/status" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"delivered"}'
```

Response: `200 OK`

```json
{
  "order": {
    "id": "6b2de3ff5bddd752172975df",
    "orderNumber": "LL-000001",
    "userId": "6b2de3fe5bddd752172975dd",
    "items": [
      {
        "productId": "p01",
        "slug": "snake-plant",
        "name": "Snake Plant",
        "price": 549,
        "quantity": 2,
        "art": {
          "kind": "plant-snake",
          "colors": {
            "bg": "#E4EDE0",
            "a": "#2F6B4F",
            "b": "#4C8C63",
            "c": "#C8643C",
            "d": "#A64F2C",
            "e": "#CFE3B4"
          }
        }
      },
      {
        "productId": "p18",
        "slug": "dot-grid-notebook",
        "name": "Dot Grid Notebook",
        "price": 399,
        "quantity": 1,
        "art": {
          "kind": "notebook",
          "colors": {
            "bg": "#E5ECE3",
            "a": "#1F4D3A",
            "b": "#163829",
            "c": "#1F4D3A",
            "d": "#163829",
            "e": "#C8643C"
          }
        }
      }
    ],
    "subtotal": 1497,
    "discount": 150,
    "couponCode": "WELCOME10",
    "shipping": 0,
    "total": 1347,
    "status": "delivered",
    "statusHistory": [
      {
        "status": "placed",
        "at": "2026-12-25T03:33:19.597Z"
      },
      {
        "status": "packed",
        "at": "2026-12-25T03:33:20.127Z"
      },
      {
        "status": "shipped",
        "at": "2026-12-25T03:33:20.147Z"
      },
      {
        "status": "delivered",
        "at": "2026-12-25T03:33:20.165Z"
      }
    ],
    "shippingAddress": {
      "fullName": "Ravi Kumar",
      "phone": "9876543210",
      "line1": "14 Lake View Road",
      "line2": "Flat 3B",
      "city": "Bengaluru",
      "state": "Karnataka",
      "pincode": "560001"
    },
    "createdAt": "2026-12-25T03:33:19.597Z"
  }
}
```

A delivered order cannot be cancelled, and an unknown status:

```bash
# Step 53
curl -s -X PATCH "$API/admin/orders/$ORDER_ID/status" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"cancelled"}'
```

Response: `409 Conflict`

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "An order that is delivered cannot become cancelled",
    "details": []
  }
}
```

```bash
# Step 54
curl -s -X PATCH "$API/admin/orders/$ORDER_ID/status" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"returned"}'
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Status must be one of: placed, packed, shipped, delivered, cancelled",
    "details": [
      {
        "field": "status",
        "message": "Status must be one of: placed, packed, shipped, delivered, cancelled"
      }
    ]
  }
}
```

A customer and a support user may not change a status:

```bash
# Step 47
curl -s -X PATCH "$API/admin/orders/$ORDER_ID/status" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"packed"}'
```

Response: `403 Forbidden`

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "This action needs the manager role or higher",
    "details": []
  }
}
```

```bash
# Step 60
curl -s -X PATCH "$API/admin/orders/$ORDER_ID/status" \
  -H "Authorization: Bearer $SUPPORT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"delivered"}'
```

Response: `403 Forbidden`

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "This action needs the manager role or higher",
    "details": []
  }
}
```

## Staff: products

### POST /api/admin/products

Manager or admin. Every product field except `id`, `rating`, `ratingCount` and `createdAt`, which the server
sets. Required: `name`, `category`, `price` (whole rupees, at least 1), `stock`, `shortDescription`,
`description` and `art` (`kind` is one of the drawings of the shop, and `colors` has a hex colour for each of
the slots `bg`, `a`, `b`, `c`, `d` and `e`). Optional: `slug` (made from the name when left out),
`compareAtPrice` (must be higher than `price`), `badge`, `features`, `specs` and `tags`. Answers `201` with
`{ product }`.

```bash
# Step 62
curl -s -X POST "$API/admin/products" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "name": "Mini Pot Set of 2",
  "category": "pots-planters",
  "price": 449,
  "compareAtPrice": 499,
  "badge": "New",
  "stock": 15,
  "shortDescription": "Two small clay pots for cuttings.",
  "description": "Two small unglazed clay pots with drainage holes, sized for cuttings and small succulents.",
  "features": [
    "Drainage hole in each pot",
    "Unglazed clay"
  ],
  "specs": {
    "Diameter": "8 cm",
    "Material": "Terracotta"
  },
  "tags": [
    "clay",
    "small"
  ],
  "art": {
    "kind": "pot-set",
    "colors": {
      "bg": "#F2ECE0",
      "a": "#C8643C",
      "b": "#8A4A2C",
      "c": "#D9B26F",
      "d": "#B08A44",
      "e": "#7E9C86"
    }
  }
}'
```

Response: `201 Created`

```json
{
  "product": {
    "id": "6b2de4005bddd752172975e1",
    "slug": "mini-pot-set-of-2",
    "name": "Mini Pot Set of 2",
    "category": "pots-planters",
    "price": 449,
    "compareAtPrice": 499,
    "badge": "New",
    "rating": 0,
    "ratingCount": 0,
    "stock": 15,
    "shortDescription": "Two small clay pots for cuttings.",
    "description": "Two small unglazed clay pots with drainage holes, sized for cuttings and small succulents.",
    "features": ["Drainage hole in each pot", "Unglazed clay"],
    "specs": {
      "Diameter": "8 cm",
      "Material": "Terracotta"
    },
    "tags": ["clay", "small"],
    "art": {
      "kind": "pot-set",
      "colors": {
        "bg": "#F2ECE0",
        "a": "#C8643C",
        "b": "#8A4A2C",
        "c": "#D9B26F",
        "d": "#B08A44",
        "e": "#7E9C86"
      }
    },
    "createdAt": "2026-12-25T03:33:20.389Z"
  }
}
```

The same slug again, and a body with several problems:

```bash
# Step 63
curl -s -X POST "$API/admin/products" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "name": "Mini Pot Set of 2",
  "category": "pots-planters",
  "price": 449,
  "compareAtPrice": 499,
  "badge": "New",
  "stock": 15,
  "shortDescription": "Two small clay pots for cuttings.",
  "description": "Two small unglazed clay pots with drainage holes, sized for cuttings and small succulents.",
  "features": [
    "Drainage hole in each pot",
    "Unglazed clay"
  ],
  "specs": {
    "Diameter": "8 cm",
    "Material": "Terracotta"
  },
  "tags": [
    "clay",
    "small"
  ],
  "art": {
    "kind": "pot-set",
    "colors": {
      "bg": "#F2ECE0",
      "a": "#C8643C",
      "b": "#8A4A2C",
      "c": "#D9B26F",
      "d": "#B08A44",
      "e": "#7E9C86"
    }
  }
}'
```

Response: `409 Conflict`

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "Another product already uses the slug \"mini-pot-set-of-2\"",
    "details": [
      {
        "field": "slug",
        "message": "This slug is already in use"
      }
    ]
  }
}
```

```bash
# Step 64
curl -s -X POST "$API/admin/products" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Fern Bookend","category":"garden","price":0,"art":{"kind":"vase"}}'
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are missing or not valid",
    "details": [
      {
        "field": "category",
        "message": "Category must be one of: plants, pots-planters, desk, stationery, mugs-bottles"
      },
      {
        "field": "price",
        "message": "Price must be between 1 and 1000000"
      },
      {
        "field": "stock",
        "message": "Stock is required"
      },
      {
        "field": "shortDescription",
        "message": "Short description is required"
      },
      {
        "field": "description",
        "message": "Description is required"
      },
      {
        "field": "art.kind",
        "message": "Kind must be one of: pot, pot-set, planter-stand, plant-snake, plant-monstera, plant-lily, plant-succulent, plant-cactus, plant-hanging, lamp, organiser, desk-mat, notebook, planner, pen-set, mug, bottle"
      },
      {
        "field": "art.colors",
        "message": "Colors is required"
      }
    ]
  }
}
```

A support user:

```bash
# Step 61
curl -s -X POST "$API/admin/products" \
  -H "Authorization: Bearer $SUPPORT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Fern Bookend"}'
```

Response: `403 Forbidden`

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "This action needs the manager role or higher",
    "details": []
  }
}
```

### PUT /api/admin/products/:id

Manager or admin. Any product fields to change; the others stay as they are. `null` clears
`compareAtPrice` or `badge`. Answers `{ product }`.

```bash
# Step 65
curl -s -X PUT "$API/admin/products/$NEW_ID" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"price":399,"stock":40,"badge":null}' \
  | jq '.product | {id, slug, price, compareAtPrice, badge, stock}'
```

Response: `200 OK`

```json
{
  "id": "6b2de4005bddd752172975e1",
  "slug": "mini-pot-set-of-2",
  "price": 399,
  "compareAtPrice": 499,
  "badge": null,
  "stock": 40
}
```

### DELETE /api/admin/products/:id

Admin only. Answers `204` with no body. The product is also taken out of every cart; orders keep their own
copy of what was bought.

A manager may not delete:

```bash
# Step 66
curl -s -X DELETE "$API/admin/products/$NEW_ID" -H "Authorization: Bearer $MANAGER_TOKEN"
```

Response: `403 Forbidden`

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "This action needs the admin role",
    "details": []
  }
}
```

An admin (this command prints the status code, because the response has no body):

```bash
# Step 68
curl -s -X DELETE "$API/admin/products/$NEW_ID" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -w "%{http_code}\n"
```

Prints:

```text
204
```

```bash
# Step 69
curl -s "$API/products/mini-pot-set-of-2"
```

Response: `404 Not Found`

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Product not found",
    "details": []
  }
}
```

## Staff: statistics

### GET /api/admin/stats

Support, manager or admin.

- `revenue`: the sum of the totals of all orders that are not cancelled.
- `orderCount`: every order, cancelled ones included.
- `averageOrderValue`: revenue divided by the number of orders that are not cancelled, rounded.
- `ordersByStatus`: the number of orders in each status.
- `lowStock`: full products with 5 or fewer units left, emptiest first (cut down to three fields below).
- `topProducts`: up to five best sellers by units, from orders that are not cancelled.

At this point the first order (1347) is delivered and the second (428) is cancelled:

```bash
# Step 59
curl -s "$API/admin/stats" \
  -H "Authorization: Bearer $SUPPORT_TOKEN" \
  | jq '.lowStock |= map({id, name, stock})'
```

Response: `200 OK`

```json
{
  "revenue": 1347,
  "orderCount": 2,
  "averageOrderValue": 1347,
  "ordersByStatus": {
    "placed": 0,
    "packed": 0,
    "shipped": 0,
    "delivered": 1,
    "cancelled": 1
  },
  "lowStock": [
    {
      "id": "p06",
      "name": "Peace Lily",
      "stock": 0
    },
    {
      "id": "p04",
      "name": "Desert Cactus",
      "stock": 3
    },
    {
      "id": "p17",
      "name": "Walnut Pen Tray",
      "stock": 4
    },
    {
      "id": "p23",
      "name": "Speckled Mug",
      "stock": 5
    }
  ],
  "topProducts": [
    {
      "productId": "p01",
      "name": "Snake Plant",
      "unitsSold": 2,
      "revenue": 1098
    },
    {
      "productId": "p18",
      "name": "Dot Grid Notebook",
      "unitsSold": 1,
      "revenue": 399
    }
  ]
}
```

## Staff: users

### GET /api/admin/users

Admin only. Users, newest first. Query `role` (`customer`, `support`, `manager` or `admin`), `page` and
`limit`.

```bash
# Step 71
curl -s "$API/admin/users?role=customer" -H "Authorization: Bearer $ADMIN_TOKEN"
```

Response: `200 OK`

```json
{
  "items": [
    {
      "id": "6b2de3fe5bddd752172975dd",
      "name": "Ravi Kumar",
      "email": "ravi.kumar@example.com",
      "role": "customer"
    },
    {
      "id": "6b2de38f2de55a7b51c24991",
      "name": "Asha Verma",
      "email": "asha@leafledger.example",
      "role": "customer"
    }
  ],
  "page": 1,
  "limit": 12,
  "total": 2,
  "totalPages": 1
}
```

```bash
# Step 72
curl -s "$API/admin/users?limit=2&page=1" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  | jq '{page, limit, total, totalPages, items: [.items[] | {name, role}]}'
```

Response: `200 OK`

```json
{
  "page": 1,
  "limit": 2,
  "total": 5,
  "totalPages": 3,
  "items": [
    {
      "name": "Ravi Kumar",
      "role": "customer"
    },
    {
      "name": "Asha Verma",
      "role": "customer"
    }
  ]
}
```

A manager:

```bash
# Step 70
curl -s "$API/admin/users" -H "Authorization: Bearer $MANAGER_TOKEN"
```

Response: `403 Forbidden`

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "This action needs the admin role",
    "details": []
  }
}
```

### PATCH /api/admin/users/:id/role

Admin only. Body `{ role }`. Answers `{ user }`. Nobody can change their own role, so the shop always keeps
an admin.

```bash
# Step 73
curl -s -X PATCH "$API/admin/users/$RAVI_ID/role" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"role":"support"}'
```

Response: `200 OK`

```json
{
  "user": {
    "id": "6b2de3fe5bddd752172975dd",
    "name": "Ravi Kumar",
    "email": "ravi.kumar@example.com",
    "role": "support"
  }
}
```

```bash
# Step 74
curl -s -X PATCH "$API/admin/users/$ADMIN_ID/role" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"role":"customer"}'
```

Response: `403 Forbidden`

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "You cannot change your own role",
    "details": []
  }
}
```

```bash
# Step 75
curl -s -X PATCH "$API/admin/users/$RAVI_ID/role" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"role":"owner"}'
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Role must be one of: customer, support, manager, admin",
    "details": [
      {
        "field": "role",
        "message": "Role must be one of: customer, support, manager, admin"
      }
    ]
  }
}
```

The new role applies to the user's existing token at once. Ravi, now `support`, can read the statistics:

```bash
# Step 76
curl -s "$API/auth/me" -H "Authorization: Bearer $TOKEN"
```

Response: `200 OK`

```json
{
  "user": {
    "id": "6b2de3fe5bddd752172975dd",
    "name": "Ravi Kumar",
    "email": "ravi.kumar@example.com",
    "role": "support"
  }
}
```

```bash
# Step 77
curl -s "$API/admin/stats" \
  -H "Authorization: Bearer $TOKEN" \
  | jq '{revenue, orderCount, averageOrderValue, ordersByStatus, topProducts}'
```

Response: `200 OK`

```json
{
  "revenue": 1347,
  "orderCount": 2,
  "averageOrderValue": 1347,
  "ordersByStatus": {
    "placed": 0,
    "packed": 0,
    "shipped": 0,
    "delivered": 1,
    "cancelled": 1
  },
  "topProducts": [
    {
      "productId": "p01",
      "name": "Snake Plant",
      "unitsSold": 2,
      "revenue": 1098
    },
    {
      "productId": "p18",
      "name": "Dot Grid Notebook",
      "unitsSold": 1,
      "revenue": 399
    }
  ]
}
```

## Other responses

### Unknown endpoints

```bash
# Step 78
curl -s "$API/wishlist"
```

Response: `404 Not Found`

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "There is no endpoint GET /api/wishlist",
    "details": []
  }
}
```

### A body that is not valid JSON

```bash
# Step 79
curl -s -X POST "$API/auth/login" -H "Content-Type: application/json" -d '{"email": '
```

Response: `400 Bad Request`

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request body is not valid JSON",
    "details": []
  }
}
```

### Rate limit

Register and login share one limit per IP address: `AUTH_RATE_LIMIT_MAX` requests (default 20) in
`AUTH_RATE_LIMIT_WINDOW_MINUTES` (default 15). After that, even a correct password is refused until the
window ends:

```bash
# Step 81
for i in $(seq 1 25); do
  curl -s -o /dev/null -X POST "$API/auth/login" -H "Content-Type: application/json" \
    -d '{"email":"ravi.kumar@example.com","password":"Wrong@123"}'
done
curl -s -X POST "$API/auth/login" -H "Content-Type: application/json" \
  -d '{"email":"ravi.kumar@example.com","password":"Sample@123"}'
```

Response: `429 Too Many Requests`

```json
{
  "error": {
    "code": "RATE_LIMITED",
    "message": "Too many attempts. Try again in 15 minutes.",
    "details": []
  }
}
```

The response also carries these headers:

```text
RateLimit: "20-in-15min"; r=0; t=898
RateLimit-Policy: "20-in-15min"; q=20; w=900; pk=:MTJjYTE3YjQ5YWYy:
Retry-After: 898
```

### GET /api

Says what the API is and that its data is sample data.

```bash
# Step 80
curl -s "$API"
```

Response: `200 OK`

```json
{
  "name": "Leaf & Ledger API",
  "notice": "Demo store: products, prices and ratings are sample data. No real orders or payments.",
  "documentation": "https://github.com/ArnavNath2003/ecommerce-rest-api/blob/main/docs/API.md"
}
```
