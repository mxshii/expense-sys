"use strict";

const crypto = require("crypto");

const FLAT_SHIPPING_EGP = 50;
const ALLOWED_PAYMENT_METHODS = new Set([
  "Cash on Delivery",
  "Vodafone Cash",
  "InstaPay",
]);

// Default promotions used ONLY when storefront_pictures.data.offers is undefined (never overrides explicit empty/disabled offers)
const DEFAULT_STORE_OFFERS = [
  { code: "STATIC10", type: "percentage", value: 10, minOrder: 0, desc: "10% off entire order", active: true },
  { code: "FREESHIP", type: "freeship", value: 50, minOrder: 150, desc: "Free Alexandria delivery over 150 EGP", active: true },
  { code: "STATIC20", type: "percentage", value: 20, minOrder: 200, desc: "20% off orders over 200 EGP", active: true },
];

function roundMoney(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function isCategoryMatch(cat1, cat2) {
  const c1 = String(cat1 || "").toLowerCase().trim();
  const c2 = String(cat2 || "").toLowerCase().trim();
  if (!c1 || !c2) return false;
  if (c1 === c2) return true;
  if (c1.includes("single") && c2.includes("single")) return true;
  if ((c1.includes("sheet") || c1.includes("pack")) && (c2.includes("sheet") || c2.includes("pack"))) return true;
  if (c1.includes("poster") && c2.includes("poster")) return true;
  return false;
}

function evaluateBundlesServer(items, bundlesConfig) {
  const active = (Array.isArray(bundlesConfig) ? bundlesConfig : []).filter(
    (b) => b && b.active !== false && Number(b.minQty) > 0
  );
  if (!active.length || !items.length) {
    return { appliedBundle: null, itemDiscount: 0, shippingDiscount: 0 };
  }
  const qualifying = [];
  for (const bundle of active) {
    const target = String(bundle.target || "sticker sheet").toLowerCase().trim();
    const matching = items.filter((item) => {
      const cat = String(item.category || "").toLowerCase().trim();
      const name = String(item.name || "").toLowerCase().trim();
      if (target === "all") return true;
      if (target === "sticker sheet") return isCategoryMatch(cat, "sticker sheet") || name.includes("sheet");
      if (target === "single stickers") return isCategoryMatch(cat, "single stickers") || name.includes("single");
      if (target === "posters") return isCategoryMatch(cat, "posters") || name.includes("poster");
      return isCategoryMatch(cat, target);
    });
    const qty = matching.reduce((s, i) => s + i.qty, 0);
    const sub = roundMoney(matching.reduce((s, i) => s + i.price * i.qty, 0));
    const exact = bundle.exactQty !== false;
    if (exact ? qty === Number(bundle.minQty) : qty >= Number(bundle.minQty)) {
      let itemDiscount = 0;
      let shippingDiscount = 0;
      if (bundle.discountType === "item_fixed") itemDiscount = Math.min(sub, Math.max(0, Number(bundle.discountValue) || 0));
      else if (bundle.discountType === "item_percent") itemDiscount = Math.round((sub * Math.max(0, Number(bundle.discountValue) || 0)) / 100);
      else if (bundle.discountType === "delivery_free") shippingDiscount = FLAT_SHIPPING_EGP;
      else if (bundle.discountType === "delivery_fixed") shippingDiscount = Math.min(FLAT_SHIPPING_EGP, Math.max(0, Number(bundle.discountValue) || 0));
      qualifying.push({ bundle, itemDiscount: roundMoney(itemDiscount), shippingDiscount: roundMoney(shippingDiscount), totalSavings: roundMoney(itemDiscount + shippingDiscount) });
    }
  }
  qualifying.sort((a, b) => b.totalSavings - a.totalSavings || Number(b.bundle.minQty) - Number(a.bundle.minQty));
  const best = qualifying[0] || null;
  return {
    appliedBundle: best ? best.bundle : null,
    itemDiscount: best ? best.itemDiscount : 0,
    shippingDiscount: best ? best.shippingDiscount : 0,
  };
}

function evaluateThresholdsServer(subtotal, thresholdsConfig) {
  const active = (Array.isArray(thresholdsConfig) ? thresholdsConfig : []).filter(
    (t) => t && t.active !== false && Number(t.minOrder) > 0
  );
  if (!active.length) return { appliedThreshold: null, itemDiscount: 0, shippingDiscount: 0 };
  const qualifying = [];
  for (const t of active) {
    if (subtotal >= Number(t.minOrder)) {
      let itemDiscount = 0;
      let shippingDiscount = 0;
      if (t.rewardType === "delivery_free") shippingDiscount = FLAT_SHIPPING_EGP;
      else if (t.rewardType === "delivery_fixed") shippingDiscount = Math.min(FLAT_SHIPPING_EGP, Math.max(0, Number(t.rewardValue) || 0));
      else if (t.rewardType === "item_fixed") itemDiscount = Math.min(subtotal, Math.max(0, Number(t.rewardValue) || 0));
      else if (t.rewardType === "item_percent") itemDiscount = Math.round((subtotal * Math.max(0, Number(t.rewardValue) || 0)) / 100);
      qualifying.push({ threshold: t, itemDiscount: roundMoney(itemDiscount), shippingDiscount: roundMoney(shippingDiscount), totalSavings: roundMoney(itemDiscount + shippingDiscount) });
    }
  }
  qualifying.sort((a, b) => b.totalSavings - a.totalSavings || Number(b.threshold.minOrder) - Number(a.threshold.minOrder));
  const best = qualifying[0] || null;
  return {
    appliedThreshold: best ? best.threshold : null,
    itemDiscount: best ? best.itemDiscount : 0,
    shippingDiscount: best ? best.shippingDiscount : 0,
  };
}

function calculateAuthoritativeTotals({ items, storefrontConfig, promoCode }) {
  const subtotal = roundMoney(items.reduce((s, i) => s + i.price * i.qty, 0));
  const bundles = Array.isArray(storefrontConfig?.bundles) ? storefrontConfig.bundles : [];
  const thresholds = Array.isArray(storefrontConfig?.orderThresholds)
    ? storefrontConfig.orderThresholds
    : (Array.isArray(storefrontConfig?.thresholdOffers) ? storefrontConfig.thresholdOffers : []);
  // Respect explicit configured offers (including empty [] or disabled codes); only fall back to defaults when key is absent
  const offers = Array.isArray(storefrontConfig?.offers) ? storefrontConfig.offers : DEFAULT_STORE_OFFERS;

  const bundleRes = evaluateBundlesServer(items, bundles);
  const spendRes = evaluateThresholdsServer(subtotal, thresholds);

  const bundleItemDiscount = Math.min(subtotal, Math.max(0, bundleRes.itemDiscount));
  const remainingAfterBundle = Math.max(0, roundMoney(subtotal - bundleItemDiscount));
  const spendItemDiscount = Math.min(remainingAfterBundle, Math.max(0, spendRes.itemDiscount));
  const subtotalForPromo = Math.max(0, roundMoney(subtotal - bundleItemDiscount - spendItemDiscount));

  let promoDiscount = 0;
  let appliedPromo = null;
  const cleanCode = String(promoCode || "").trim().toUpperCase();
  if (cleanCode) {
    const match = offers.find((o) => o && o.active !== false && String(o.code || "").trim().toUpperCase() === cleanCode);
    if (match && subtotal >= (Number(match.minOrder) || 0)) {
      appliedPromo = match;
      if (match.type === "percentage") {
        promoDiscount = Math.min(subtotalForPromo, Math.round((subtotalForPromo * Math.min(100, Math.max(0, Number(match.value) || 0))) / 100));
      } else if (match.type === "fixed") {
        promoDiscount = Math.min(subtotalForPromo, roundMoney(Math.max(0, Number(match.value) || 0)));
      }
    }
  }

  const totalItemDiscount = Math.min(subtotal, roundMoney(bundleItemDiscount + spendItemDiscount + promoDiscount));
  const combinedShipDiscount = Math.min(FLAT_SHIPPING_EGP, roundMoney(bundleRes.shippingDiscount + spendRes.shippingDiscount));
  let shipping = Math.max(0, roundMoney(FLAT_SHIPPING_EGP - combinedShipDiscount));
  if (
    (appliedPromo && appliedPromo.type === "freeship") ||
    bundleRes.shippingDiscount >= FLAT_SHIPPING_EGP ||
    spendRes.shippingDiscount >= FLAT_SHIPPING_EGP
  ) {
    shipping = 0;
  }

  const grandTotal = Math.max(0, roundMoney(subtotal - totalItemDiscount + shipping));
  return {
    subtotal,
    bundleItemDiscount,
    spendItemDiscount,
    promoDiscount: roundMoney(promoDiscount),
    totalItemDiscount,
    shipping,
    grandTotal,
    appliedBundle: bundleRes.appliedBundle,
    appliedThreshold: spendRes.appliedThreshold,
    appliedPromo,
  };
}

function hashOrderPayload(payload) {
  const canonical = JSON.stringify({
    customerName: String(payload.customerName || "").trim().toLowerCase(),
    phone: String(payload.phone || "").trim(),
    email: String(payload.email || "").trim().toLowerCase(),
    address: String(payload.address || "").trim().toLowerCase(),
    note: String(payload.note || "").trim(),
    paymentMethod: String(payload.paymentMethod || "").trim(),
    promoCode: String(payload.promoCode || "").trim().toUpperCase(),
    expectedTotal: payload.expectedTotal !== undefined && payload.expectedTotal !== null ? roundMoney(payload.expectedTotal) : null,
    items: (Array.isArray(payload.items) ? payload.items : []).map((i) => ({
      productId: String(i.productId || i.id || ""),
      stockId: String(i.stockId || i.id || ""),
      qty: Number(i.qty) || 0,
      price: roundMoney(i.price),
    })),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

/**
 * Execute an authoritative, atomic, idempotent storefront order inside a single PostgreSQL transaction.
 */
async function createAuthoritativeStorefrontOrder(pool, body, idempotencyKeyRaw) {
  const customerName = String(body.customerName || "").trim();
  const phone = String(body.phone || "").trim();
  const email = body.email ? String(body.email).trim() : null;
  const address = String(body.address || "").trim();
  const paymentMethod = String(body.paymentMethod || "Cash on Delivery").trim();
  const note = body.note ? String(body.note).trim().slice(0, 500) : "";
  const promoCode = body.promoCode ? String(body.promoCode).trim() : "";
  const rawItems = Array.isArray(body.items) ? body.items : [];

  if (!customerName || customerName.length < 2) {
    return { status: 400, body: { ok: false, orderCreated: false, code: "VALIDATION_ERROR", error: "Customer name is required." } };
  }
  if (!phone || phone.replace(/\D+/g, "").length < 8) {
    return { status: 400, body: { ok: false, orderCreated: false, code: "VALIDATION_ERROR", error: "Valid phone number is required." } };
  }
  if (!address || address.length < 4) {
    return { status: 400, body: { ok: false, orderCreated: false, code: "VALIDATION_ERROR", error: "Delivery address is required." } };
  }
  if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    return { status: 400, body: { ok: false, orderCreated: false, code: "INVALID_PAYMENT_METHOD", error: "Unsupported payment method." } };
  }
  if (rawItems.length === 0) {
    return { status: 400, body: { ok: false, orderCreated: false, code: "EMPTY_CART", error: "At least one item is required." } };
  }

  for (const it of rawItems) {
    const qty = Number(it && it.qty);
    const stockId = String((it && (it.stockId || it.id)) || "").trim();
    if (!stockId || !Number.isInteger(qty) || qty <= 0 || qty > 500) {
      return { status: 400, body: { ok: false, orderCreated: false, code: "INVALID_ITEM", error: "Invalid stock identifier or quantity." } };
    }
  }

  const idemKey = idempotencyKeyRaw ? String(idempotencyKeyRaw).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 96) : "";
  const clientExpectedTotal = body.expectedTotal !== undefined && body.expectedTotal !== null && Number.isFinite(Number(body.expectedTotal))
    ? roundMoney(Number(body.expectedTotal))
    : null;
  const payloadHash = hashOrderPayload({
    customerName,
    phone,
    email,
    address,
    note,
    paymentMethod,
    promoCode,
    expectedTotal: clientExpectedTotal,
    items: rawItems,
  });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // 1. Atomic idempotency reservation
    if (idemKey) {
      const { rows: reserved } = await client.query(
        `INSERT INTO order_idempotency (idempotency_key, order_id, payload_hash, response_json)
         VALUES ($1, '__PENDING__', $2, '{}'::jsonb)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING idempotency_key`,
        [idemKey, payloadHash]
      );
      if (!reserved || reserved.length === 0) {
        const { rows: existing } = await client.query(
          `SELECT idempotency_key, order_id, payload_hash, response_json
           FROM order_idempotency WHERE idempotency_key = $1 FOR SHARE`,
          [idemKey]
        );
        await client.query("COMMIT");
        const rec = existing[0];
        if (!rec || rec.payload_hash !== payloadHash) {
          return {
            status: 409,
            body: { ok: false, orderCreated: false, code: "IDEMPOTENCY_CONFLICT", error: "Idempotency-Key was already used for a different order payload." },
          };
        }
        const savedResp = rec.response_json && typeof rec.response_json === "object" ? rec.response_json : { ok: true, orderCreated: true, id: rec.order_id };
        return {
          status: 200,
          body: Object.assign({}, savedResp, { idempotentReplay: true }),
          replayed: true,
        };
      }
    }

    // 2. Load authoritative storefront configuration (for explicit price overrides, bundles, promos)
    const { rows: cfgRows } = await client.query(
      `SELECT data FROM storefront_pictures WHERE key = 'custom_map' LIMIT 1`
    );
    const storefrontConfig = (cfgRows[0] && cfgRows[0].data && typeof cfgRows[0].data === "object") ? cfgRows[0].data : {};
    const catalogById = new Map();
    if (Array.isArray(storefrontConfig.items)) {
      for (const ci of storefrontConfig.items) {
        if (ci && ci.id) catalogById.set(String(ci.id), ci);
      }
    }

    // 3. Aggregate duplicate stockIds & lock stock rows in deterministic ID order (prevents deadlocks!)
    const qtyByStockId = new Map();
    for (const it of rawItems) {
      const sid = String(it.stockId || it.id).trim();
      qtyByStockId.set(sid, (qtyByStockId.get(sid) || 0) + Number(it.qty));
    }
    const sortedStockIds = [...qtyByStockId.keys()].sort();

    const stockById = new Map();
    for (const sid of sortedStockIds) {
      const { rows: sRows } = await client.query(
        `SELECT id, item_name AS "itemName", quantity, price::float AS price, sku
         FROM stock WHERE id = $1 FOR UPDATE`,
        [sid]
      );
      if (!sRows[0]) {
        await client.query("ROLLBACK");
        return {
          status: 409,
          body: { ok: false, orderCreated: false, code: "STOCK_NOT_FOUND", error: `Stock item "${sid}" no longer exists.` },
        };
      }
      const stockRow = sRows[0];
      const requested = qtyByStockId.get(sid);
      if (Number(stockRow.quantity) < requested) {
        await client.query("ROLLBACK");
        return {
          status: 409,
          body: {
            ok: false,
            orderCreated: false,
            code: "INSUFFICIENT_STOCK",
            error: Number(stockRow.quantity) <= 0
              ? `"${stockRow.itemName}" is sold out.`
              : `Only ${stockRow.quantity} left of "${stockRow.itemName}" (requested ${requested}).`,
          },
        };
      }
      stockById.set(sid, stockRow);
    }

    // 4. Build authoritative line items & detect client price mismatch
    const authoritativeItems = [];
    const priceChanges = [];
    for (const it of rawItems) {
      const sid = String(it.stockId || it.id).trim();
      const pid = it.productId ? String(it.productId).trim() : (it.id ? String(it.id).trim() : "");
      const stockRow = stockById.get(sid);
      const catItem = pid ? catalogById.get(pid) : null;

      // Verify catalog product actually maps to this stockId if both exist
      if (catItem && catItem.stockId && String(catItem.stockId) !== sid) {
        await client.query("ROLLBACK");
        return {
          status: 400,
          body: { ok: false, orderCreated: false, code: "STOCK_MISMATCH", error: `Product "${catItem.name}" stock mapping mismatch.` },
        };
      }

      const hasExplicitOverride = catItem && catItem.price !== undefined && catItem.price !== null && catItem.price !== "" && Number.isFinite(Number(catItem.price)) && Number(catItem.price) >= 0;
      const authPrice = hasExplicitOverride ? roundMoney(Number(catItem.price)) : roundMoney(Number(stockRow.price));
      const clientPrice = Number(it.price);

      if (Number.isFinite(clientPrice) && Math.abs(roundMoney(clientPrice) - authPrice) > 0.009) {
        priceChanges.push({
          productId: pid || sid,
          stockId: sid,
          name: (catItem && catItem.name) || stockRow.itemName,
          oldPrice: roundMoney(clientPrice),
          newPrice: authPrice,
        });
      }

      authoritativeItems.push({
        productId: pid || sid,
        stockId: sid,
        sku: stockRow.sku || "",
        name: (catItem && catItem.name) || stockRow.itemName,
        category: (catItem && catItem.category) || "",
        qty: Number(it.qty),
        price: authPrice,
      });
    }

    const totals = calculateAuthoritativeTotals({
      items: authoritativeItems,
      storefrontConfig,
      promoCode,
    });

    if (priceChanges.length > 0) {
      await client.query("ROLLBACK");
      return {
        status: 409,
        body: {
          ok: false,
          orderCreated: false,
          code: "PRICE_CHANGED",
          priceChanges,
          authoritativeTotals: {
            subtotal: totals.subtotal,
            discount: totals.totalItemDiscount,
            shipping: totals.shipping,
            grandTotal: totals.grandTotal,
          },
          error: `Price updated for "${priceChanges[0].name}" (${priceChanges[0].oldPrice} EGP → ${priceChanges[0].newPrice} EGP). Please review the updated total.`,
        },
      };
    }

    // Reject silent total drift (e.g., expired/disabled promo code or changed discount/shipping)
    if (clientExpectedTotal !== null && Math.abs(clientExpectedTotal - totals.grandTotal) > 0.01) {
      await client.query("ROLLBACK");
      return {
        status: 409,
        body: {
          ok: false,
          orderCreated: false,
          code: "QUOTE_CHANGED",
          authoritativeTotals: {
            subtotal: totals.subtotal,
            discount: totals.totalItemDiscount,
            shipping: totals.shipping,
            grandTotal: totals.grandTotal,
          },
          error: `Your order total changed from ${clientExpectedTotal} EGP to ${totals.grandTotal} EGP (promotions or delivery fee updated). Please review before placing your order.`,
        },
      };
    }

    // 5. Deduct stock atomically inside the transaction
    for (const [sid, totalQty] of qtyByStockId.entries()) {
      await client.query(
        `UPDATE stock SET quantity = quantity - $1 WHERE id = $2 AND quantity >= $1`,
        [totalQty, sid]
      );
    }

    // 6. Allocate next order ID atomically via PostgreSQL sequence (concurrency-safe across simultaneous orders)
    const { rows: seqRows } = await client.query(`SELECT nextval('orders_id_seq')::text AS next_id`);
    const nextOrderId = String(seqRows[0].next_id);

    const noteParts = [address, `[Payment: ${paymentMethod}]`];
    if (totals.appliedPromo) noteParts.push(`[Promo: ${totals.appliedPromo.code}]`);
    if (totals.totalItemDiscount > 0) noteParts.push(`[Discount: -${totals.totalItemDiscount} EGP]`);
    if (note) noteParts.push(`[Note: ${note}]`);

    const { rows: ordRows } = await client.query(
      `INSERT INTO orders (id, customer_name, phone, email, items, address, shipping_price, discount, payment_status, delivery_status, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, 'unpaid', 'processing', 'storefront')
       RETURNING id, customer_name AS "customerName", phone, email, items, address,
                 shipping_price::float AS "shippingPrice", discount::float AS discount,
                 payment_status AS "paymentStatus", delivery_status AS "deliveryStatus",
                 created_by AS "createdBy", created_at AS "createdAt"`,
      [
        nextOrderId,
        customerName,
        phone,
        email,
        JSON.stringify(authoritativeItems),
        noteParts.join(" — "),
        totals.shipping,
        totals.totalItemDiscount,
      ]
    );
    const createdOrder = ordRows[0];

    const responseBody = {
      ok: true,
      orderCreated: true,
      id: createdOrder.id,
      orderId: createdOrder.id,
      orderState: "created",
      paymentStatus: createdOrder.paymentStatus,
      paymentMethod,
      totals: {
        subtotal: totals.subtotal,
        discount: totals.totalItemDiscount,
        shipping: totals.shipping,
        grandTotal: totals.grandTotal,
      },
      idempotentReplay: false,
    };

    // 7. Persist final idempotency response inside the same transaction
    if (idemKey) {
      await client.query(
        `UPDATE order_idempotency
         SET order_id = $1, response_json = $2::jsonb
         WHERE idempotency_key = $3`,
        [createdOrder.id, JSON.stringify(responseBody), idemKey]
      );
    }

    await client.query("COMMIT");
    return { status: 200, body: responseBody, order: createdOrder, replayed: false };
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  FLAT_SHIPPING_EGP,
  ALLOWED_PAYMENT_METHODS,
  calculateAuthoritativeTotals,
  hashOrderPayload,
  createAuthoritativeStorefrontOrder,
};
