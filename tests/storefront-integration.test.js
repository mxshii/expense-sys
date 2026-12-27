"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const { buildSslConfig } = require("../lib/db");
const { createAuthoritativeStorefrontOrder, calculateAuthoritativeTotals } = require("../lib/storefront-orders");
const storefrontPricing = require("../../website/assets/js/commerce/pricing");

function createOrderMockPool() {
  const state = {
    stock: new Map([
      ["stk_sheet_1", { id: "stk_sheet_1", itemName: "Cat Sheet", quantity: 3, price: 50, sku: "SSH-100001" }],
      ["stk_single_1", { id: "stk_single_1", itemName: "Boba Single", quantity: 5, price: 25, sku: "STK-200001" }],
    ]),
    storefrontConfig: {
      items: [
        { id: "prod_cat", stockId: "stk_sheet_1", name: "Cat Sheet", category: "sticker sheet", price: 50 },
        { id: "prod_boba", stockId: "stk_single_1", name: "Boba Single", category: "single stickers" },
      ],
      bundles: [
        { id: "b2", minQty: 2, exactQty: true, target: "sticker sheet", discountType: "item_fixed", discountValue: 10, label: "Buy 2 Sheets: 10 EGP OFF", active: true },
      ],
      orderThresholds: [],
      offers: [
        { code: "STATIC10", type: "percentage", value: 10, minOrder: 0, active: true },
      ],
    },
    orders: [],
    orderIdempotency: new Map(),
  };

  let snapshot = null;

  async function query(sql, params = []) {
    const s = String(sql).trim();
    if (/^BEGIN/i.test(s)) {
      snapshot = {
        stock: new Map([...state.stock.entries()].map(([k, v]) => [k, { ...v }])),
        orders: [...state.orders],
        orderIdempotency: new Map([...state.orderIdempotency.entries()].map(([k, v]) => [k, { ...v }])),
      };
      return { rows: [] };
    }
    if (/^ROLLBACK/i.test(s)) {
      if (snapshot) {
        state.stock = snapshot.stock;
        state.orders = snapshot.orders;
        state.orderIdempotency = snapshot.orderIdempotency;
      }
      return { rows: [] };
    }
    if (/^COMMIT/i.test(s)) {
      snapshot = null;
      return { rows: [] };
    }
    if (s.includes("INSERT INTO order_idempotency")) {
      const [key, hash] = params;
      if (state.orderIdempotency.has(key)) return { rows: [] };
      state.orderIdempotency.set(key, { idempotency_key: key, order_id: "__PENDING__", payload_hash: hash, response_json: {} });
      return { rows: [{ idempotency_key: key }] };
    }
    if (s.includes("FROM order_idempotency WHERE idempotency_key = $1")) {
      const rec = state.orderIdempotency.get(params[0]);
      return { rows: rec ? [rec] : [] };
    }
    if (s.includes("UPDATE order_idempotency")) {
      const [orderId, respJson, key] = params;
      const rec = state.orderIdempotency.get(key);
      if (rec) {
        rec.order_id = orderId;
        rec.response_json = JSON.parse(respJson);
      }
      return { rows: [] };
    }
    if (s.includes("FROM storefront_pictures")) {
      return { rows: [{ data: state.storefrontConfig }] };
    }
    if (s.includes("FROM stock WHERE id = $1")) {
      const row = state.stock.get(params[0]);
      return { rows: row ? [{ ...row }] : [] };
    }
    if (s.includes("UPDATE stock SET quantity = quantity - $1")) {
      const [qty, id] = params;
      const row = state.stock.get(id);
      if (row) row.quantity -= qty;
      return { rows: [] };
    }
    if (s.includes("nextval('orders_id_seq')")) {
      const nextId = state.orders.reduce((m, o) => Math.max(m, Number(o.id) || 1000), 1000) + 1;
      return { rows: [{ next_id: String(nextId) }] };
    }
    if (s.includes("MAX(CAST(id AS INTEGER))")) {
      const maxId = state.orders.reduce((m, o) => Math.max(m, Number(o.id) || 1000), 1000);
      return { rows: [{ max_id: maxId }] };
    }
    if (s.includes("INSERT INTO orders")) {
      const ord = {
        id: params[0],
        customerName: params[1],
        phone: params[2],
        email: params[3],
        items: JSON.parse(params[4]),
        address: params[5],
        shippingPrice: params[6],
        discount: params[7],
        paymentStatus: "unpaid",
        deliveryStatus: "processing",
        createdBy: "storefront",
        createdAt: new Date().toISOString(),
      };
      state.orders.push(ord);
      return { rows: [ord] };
    }
    return { rows: [] };
  }

  return {
    query,
    connect: async () => ({ query, release: () => {} }),
    state,
  };
}

test("Expense System enforces strict TLS in production", () => {
  const prevEnv = process.env.NODE_ENV;
  const prevTls = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED;
  try {
    process.env.NODE_ENV = "production";
    assert.deepEqual(buildSslConfig("postgresql://u:p@neon.tech/db?sslmode=require"), { rejectUnauthorized: true });
    assert.throws(() => buildSslConfig("postgresql://u:p@neon.tech/db?sslmode=disable"), /Insecure/);
    process.env.DATABASE_SSL_REJECT_UNAUTHORIZED = "false";
    assert.throws(() => buildSslConfig("postgresql://u:p@neon.tech/db?sslmode=require"), /Insecure/);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevTls === undefined) delete process.env.DATABASE_SSL_REJECT_UNAUTHORIZED;
    else process.env.DATABASE_SSL_REJECT_UNAUTHORIZED = prevTls;
  }
});

test("POST /api/orders/storefront calculates authoritative totals, deducts stock atomically, and enforces Idempotency-Key", async () => {
  const pool = createOrderMockPool();

  // 1. Stale client price (15 EGP vs authoritative 25 EGP) -> 409 PRICE_CHANGED, stock untouched
  const staleRes = await createAuthoritativeStorefrontOrder(pool, {
    customerName: "Kareem",
    phone: "01012345678",
    address: "Smouha, Alexandria",
    paymentMethod: "Cash on Delivery",
    items: [{ productId: "prod_boba", stockId: "stk_single_1", qty: 1, price: 15 }],
  }, "idem_stale_001");
  assert.equal(staleRes.status, 409);
  assert.equal(staleRes.body.code, "PRICE_CHANGED");
  assert.equal(pool.state.stock.get("stk_single_1").quantity, 5);
  assert.equal(pool.state.orders.length, 0);

  // 2. Duplicate stockId across cart lines exceeding inventory (2 + 2 = 4 > 3) -> 409 INSUFFICIENT_STOCK, rolled back
  const oversellRes = await createAuthoritativeStorefrontOrder(pool, {
    customerName: "Kareem",
    phone: "01012345678",
    address: "Smouha, Alexandria",
    paymentMethod: "Cash on Delivery",
    items: [
      { productId: "prod_cat", stockId: "stk_sheet_1", qty: 2, price: 50 },
      { productId: "prod_cat", stockId: "stk_sheet_1", qty: 2, price: 50 },
    ],
  }, "idem_oversell_001");
  assert.equal(oversellRes.status, 409);
  assert.equal(oversellRes.body.code, "INSUFFICIENT_STOCK");
  assert.equal(pool.state.stock.get("stk_sheet_1").quantity, 3);

  // 3. Valid order with Buy 2 Sheets (-10) + STATIC10 (10% of 90 = -9) + 50 shipping = 131 EGP
  const validPayload = {
    customerName: "Kareem",
    phone: "01012345678",
    address: "Smouha, Alexandria",
    paymentMethod: "Vodafone Cash",
    promoCode: "STATIC10",
    // Even if browser tries to submit fake discount: 999 or shippingPrice: 0, server ignores it!
    discount: 999,
    shippingPrice: 0,
    items: [{ productId: "prod_cat", stockId: "stk_sheet_1", qty: 2, price: 50 }],
  };
  const r1 = await createAuthoritativeStorefrontOrder(pool, validPayload, "idem_order_valid_1");
  assert.equal(r1.status, 200);
  assert.equal(r1.body.ok, true);
  assert.equal(r1.body.orderCreated, true);
  assert.equal(r1.body.totals.subtotal, 100);
  assert.equal(r1.body.totals.discount, 19); // 10 bundle + 9 promo
  assert.equal(r1.body.totals.shipping, 50);
  assert.equal(r1.body.totals.grandTotal, 131);
  assert.equal(pool.state.stock.get("stk_sheet_1").quantity, 1);
  assert.equal(pool.state.orders.length, 1);

  // 4. Retry with SAME Idempotency-Key -> replays original order, does NOT deduct stock twice!
  const r2 = await createAuthoritativeStorefrontOrder(pool, validPayload, "idem_order_valid_1");
  assert.equal(r2.status, 200);
  assert.equal(r2.body.idempotentReplay, true);
  assert.equal(r2.body.id, r1.body.id);
  assert.equal(pool.state.stock.get("stk_sheet_1").quantity, 1);
  assert.equal(pool.state.orders.length, 1);

  // 5. Conflicting payload with SAME Idempotency-Key -> 409 IDEMPOTENCY_CONFLICT!
  const rConflict = await createAuthoritativeStorefrontOrder(pool, {
    ...validPayload,
    address: "Different Address",
  }, "idem_order_valid_1");
  assert.equal(rConflict.status, 409);
  assert.equal(rConflict.body.code, "IDEMPOTENCY_CONFLICT");

  // 6. Quote-change check: if client submits stale expectedTotal (e.g. disabled promo), returns 409 QUOTE_CHANGED!
  const rQuoteDrift = await createAuthoritativeStorefrontOrder(pool, {
    ...validPayload,
    items: [{ productId: "prod_cat", stockId: "stk_sheet_1", qty: 1, price: 50 }],
    promoCode: "EXPIRED_CODE",
    expectedTotal: 80, // Authoritative is 50 + 50 shipping = 100
  }, "idem_quote_drift_1");
  assert.equal(rQuoteDrift.status, 409);
  assert.equal(rQuoteDrift.body.code, "QUOTE_CHANGED");
});

test("Cross-repository pricing parity: website/pricing.js === expense-system/storefront-orders.js", () => {
  const bundles = [
    { id: "b2", minQty: 2, exactQty: true, target: "sticker sheet", discountType: "item_fixed", discountValue: 10, label: "Buy 2 Sheets: 10 EGP OFF", active: true },
  ];
  const thresholds = [
    { id: "t150", minOrder: 150, rewardType: "delivery_free", rewardValue: 50, title: "Free Delivery 150+", active: true },
  ];
  const offers = [
    { code: "STATIC10", type: "percentage", value: 10, minOrder: 0, active: true },
  ];
  const items = [
    { name: "Cat Sheet", category: "sticker sheet", price: 50, qty: 2 },
    { name: "Poster", category: "posters", price: 60, qty: 1 },
  ];

  const fe = storefrontPricing.calculateOrderTotals({
    cartItems: items,
    bundles,
    orderThresholds: thresholds,
    appliedPromo: offers[0],
  });
  const be = calculateAuthoritativeTotals({
    items,
    storefrontConfig: { bundles, orderThresholds: thresholds, offers },
    promoCode: "STATIC10",
  });

  assert.equal(fe.subtotal, be.subtotal);
  assert.equal(fe.totalItemDiscount, be.totalItemDiscount);
  assert.equal(fe.shipping, be.shipping);
  assert.equal(fe.grandTotal, be.grandTotal);
});

test("Real Express HTTP routes: CORS preflight with Idempotency-Key & secured /api/loyalty/public (no 500)", async (t) => {
  const db = require("../lib/db");
  const origCountUsers = db.countUsers;
  db.countUsers = async () => 1; // skip seeding against real DB in unit HTTP test
  const app = require("../api/index");

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;

  t.after(async () => {
    db.countUsers = origCountUsers;
    await new Promise((resolve) => server.close(resolve));
  });

  function httpReq({ method = "GET", path = "/", headers = {} }) {
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: "127.0.0.1", port, method, path, headers }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try { json = JSON.parse(text); } catch (_) {}
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      });
      req.on("error", reject);
      req.end();
    });
  }

  // 1. Trusted storefront CORS preflight with Idempotency-Key -> 204 OK
  const preflightOk = await httpReq({
    method: "OPTIONS",
    path: "/api/orders/storefront",
    headers: {
      Origin: "https://staticeg.vercel.app",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "Content-Type, Idempotency-Key",
    },
  });
  assert.equal(preflightOk.status, 204);
  assert.equal(preflightOk.headers["access-control-allow-origin"], "https://staticeg.vercel.app");
  assert.match(preflightOk.headers["access-control-allow-headers"] || "", /Idempotency-Key/i);

  // 2. Untrusted origin preflight -> 403 Forbidden (never reflects evil origin!)
  const preflightEvil = await httpReq({
    method: "OPTIONS",
    path: "/api/orders/storefront",
    headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
  });
  assert.equal(preflightEvil.status, 403);
  assert.equal(preflightEvil.headers["access-control-allow-origin"], undefined);

  // 3. Unauthenticated GET & POST /api/loyalty/public -> 401 (proves getStaffSession works, NO 500 ReferenceError!)
  const unauthGetLyl = await httpReq({ path: "/api/loyalty/public?phone=01012345678" });
  assert.equal(unauthGetLyl.status, 401);
  assert.equal(unauthGetLyl.json.requiresAuth, true);

  const unauthPostLyl = await httpReq({ method: "POST", path: "/api/loyalty/public" });
  assert.equal(unauthPostLyl.status, 401);

  // 4. Unauthenticated GET /api/customers/me -> 401
  const unauthMe = await httpReq({ path: "/api/customers/me" });
  assert.equal(unauthMe.status, 401);
});
