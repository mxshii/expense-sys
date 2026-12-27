const { Pool } = require("pg");

// ─── Connection Pool (Strict Production TLS, Zero Hardcoded Credentials) ───────
const WEAK_SSL_MODES = new Set(["disable", "allow", "prefer", "no-verify"]);

function buildSslConfig(connectionString) {
  const raw = String(connectionString || "").trim();
  const isProd = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
  let sslMode = "";
  try {
    sslMode = String(new URL(raw).searchParams.get("sslmode") || "").trim().toLowerCase();
  } catch (_) {
    const m = raw.match(/[?&]sslmode=([^&]+)/i);
    sslMode = m ? m[1].trim().toLowerCase() : "";
  }
  const envDisableTls = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === "false";
  if (isProd) {
    if (envDisableTls || WEAK_SSL_MODES.has(sslMode)) {
      throw new Error("Insecure database TLS configuration is prohibited in production.");
    }
    return { rejectUnauthorized: true };
  }
  if (sslMode === "disable") return false;
  if (envDisableTls || sslMode === "no-verify") return { rejectUnauthorized: false };
  return { rejectUnauthorized: true };
}

let _pool = null;
function getPool() {
  if (_pool) return _pool;
  const connStr = process.env.DATABASE_URL;
  if (!connStr || !String(connStr).trim()) {
    throw new Error("DATABASE_URL environment variable is required.");
  }
  _pool = new Pool({
    connectionString: connStr.trim(),
    ssl: buildSslConfig(connStr),
    max: Math.max(1, Math.min(10, parseInt(process.env.DB_POOL_MAX || "5", 10) || 5)),
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
  });
  _pool.on("error", (err) => {
    console.warn("Neon pool idle client notice:", err.message);
  });
  return _pool;
}

const pool = new Proxy({}, {
  get(_, prop) {
    const p = getPool();
    const val = p[prop];
    return typeof val === "function" ? val.bind(p) : val;
  },
});

// ─── Schema Bootstrap ─────────────────────────────────────────────────────────
let initialized = false;
async function initDB() {
  if (initialized) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      username      TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'staff'
    );

    CREATE TABLE IF NOT EXISTS personal_capital (
      id          TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      amount      NUMERIC(12, 2) NOT NULL,
      note        TEXT,
      logged_by   TEXT NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id          TEXT PRIMARY KEY,
      category    TEXT NOT NULL,
      description TEXT NOT NULL,
      amount      NUMERIC(12, 2) NOT NULL,
      note        TEXT,
      logged_by   TEXT NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS brand_expenses (
      id          TEXT PRIMARY KEY,
      category    TEXT NOT NULL,
      description TEXT NOT NULL,
      amount      NUMERIC(12, 2) NOT NULL,
      note        TEXT,
      logged_by   TEXT NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS revenue (
      id           TEXT PRIMARY KEY,
      category     TEXT NOT NULL,
      description  TEXT NOT NULL,
      amount       NUMERIC(12, 2) NOT NULL,
      note         TEXT,
      collected_by TEXT NOT NULL,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS stock (
      id        TEXT PRIMARY KEY,
      item_name TEXT NOT NULL,
      quantity  INTEGER NOT NULL DEFAULT 0,
      price     NUMERIC(12, 2) NOT NULL DEFAULT 0,
      sku       TEXT
    );

    ALTER TABLE stock ADD COLUMN IF NOT EXISTS sku TEXT;

    CREATE TABLE IF NOT EXISTS orders (
      id               TEXT PRIMARY KEY,
      customer_name    TEXT NOT NULL,
      phone            TEXT NOT NULL,
      email            TEXT,
      items            JSONB NOT NULL DEFAULT '[]',
      address          TEXT NOT NULL,
      shipping_price   NUMERIC(12, 2) NOT NULL DEFAULT 0,
      payment_status   TEXT NOT NULL DEFAULT 'unpaid',
      delivery_status  TEXT NOT NULL DEFAULT 'processing',
      created_by       TEXT NOT NULL,
      discount         NUMERIC(12, 2) NOT NULL DEFAULT 0,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount NUMERIC(12, 2) NOT NULL DEFAULT 0;

    CREATE TABLE IF NOT EXISTS customers (
      id             TEXT PRIMARY KEY,
      name           TEXT NOT NULL,
      email          TEXT UNIQUE NOT NULL,
      phone          TEXT,
      address        TEXT,
      password_hash  TEXT NOT NULL,
      phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
      created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE;

    CREATE SEQUENCE IF NOT EXISTS orders_id_seq START WITH 1001 INCREMENT BY 1;
    SELECT setval(
      'orders_id_seq',
      GREATEST(
        1000,
        COALESCE((SELECT MAX(CAST(id AS INTEGER)) FROM orders WHERE id ~ '^[0-9]+$'), 1000)
      ),
      true
    );

    CREATE TABLE IF NOT EXISTS order_idempotency (
      idempotency_key TEXT PRIMARY KEY,
      order_id        TEXT NOT NULL,
      payload_hash    TEXT NOT NULL,
      response_json   JSONB NOT NULL DEFAULT '{}',
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS stock_idempotency (
      request_id   TEXT PRIMARY KEY,
      stock_id     TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS stores (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      location   TEXT,
      contact    TEXT,
      notes      TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS store_stock (
      id         TEXT PRIMARY KEY,
      store_id   TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      item_name  TEXT NOT NULL,
      sku        TEXT,
      quantity   INTEGER NOT NULL DEFAULT 0,
      price      NUMERIC(12, 2) NOT NULL DEFAULT 0,
      notes      TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS loyalty_cards (
      id                TEXT PRIMARY KEY,
      customer_name     TEXT NOT NULL,
      phone             TEXT UNIQUE NOT NULL,
      email             TEXT,
      instagram         TEXT,
      stamps            INTEGER NOT NULL DEFAULT 0,
      total_purchases   INTEGER NOT NULL DEFAULT 0,
      rewards_redeemed  INTEGER NOT NULL DEFAULT 0,
      reward_type       TEXT NOT NULL DEFAULT 'stock',
      reward_choice     TEXT,
      reward_code       TEXT,
      notes             TEXT,
      history           JSONB NOT NULL DEFAULT '[]',
      synced_order_ids  JSONB NOT NULL DEFAULT '[]',
      created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE loyalty_cards ADD COLUMN IF NOT EXISTS synced_order_ids JSONB NOT NULL DEFAULT '[]';

    UPDATE orders
    SET phone   = TRANSLATE(phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
        address = TRANSLATE(address, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
    WHERE phone ~ '[٠-٩۰-۹]' OR address ~ '[٠-٩۰-۹]';

    UPDATE customers
    SET phone = TRANSLATE(phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
    WHERE phone ~ '[٠-٩۰-۹]';
  `);
  initialized = true;
}

// ─── User Helpers ─────────────────────────────────────────────────────────────
async function getUsers() {
  await initDB();
  const { rows } = await pool.query("SELECT id, username, role FROM users ORDER BY username");
  return rows;
}

async function getUserByUsername(username) {
  await initDB();
  const { rows } = await pool.query("SELECT * FROM users WHERE username = $1", [username]);
  return rows[0] || null;
}

async function getUserById(id) {
  await initDB();
  const { rows } = await pool.query("SELECT * FROM users WHERE id = $1", [id]);
  return rows[0] || null;
}

async function countUsers() {
  await initDB();
  const { rows } = await pool.query("SELECT COUNT(*) AS cnt FROM users");
  return parseInt(rows[0].cnt, 10);
}

async function insertUser({ id, username, passwordHash, role }) {
  await initDB();
  await pool.query(
    "INSERT INTO users (id, username, password_hash, role) VALUES ($1, $2, $3, $4)",
    [id, username, passwordHash, role]
  );
}

async function updateUserPassword(id, newPasswordHash) {
  await initDB();
  await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [newPasswordHash, id]);
}

async function deleteUser(id) {
  await initDB();
  await pool.query("DELETE FROM users WHERE id = $1", [id]);
}

// ─── Expense Helpers ──────────────────────────────────────────────────────────
async function getExpenses() {
  await initDB();
  const { rows } = await pool.query(`
    SELECT id, category, description,
           amount::float AS amount, note,
           logged_by  AS "loggedBy",
           created_at AS "createdAt"
    FROM expenses ORDER BY created_at DESC
  `);
  return rows;
}

async function insertExpense({ id, category, description, amount, note, loggedBy }) {
  await initDB();
  const { rows } = await pool.query(
    `INSERT INTO expenses (id, category, description, amount, note, logged_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, category, description,
               amount::float AS amount, note,
               logged_by AS "loggedBy", created_at AS "createdAt"`,
    [id, category, description, amount, note || null, loggedBy]
  );
  return rows[0];
}

async function deleteExpense(id) {
  await initDB();
  await pool.query("DELETE FROM expenses WHERE id = $1", [id]);
}

// ─── Personal Capital Helpers (Injected Capital) ─────────────────────────────
async function getPersonalCapital() {
  await initDB();
  const { rows } = await pool.query(`
    SELECT id, description,
           amount::float AS amount, note,
           logged_by  AS "loggedBy",
           created_at AS "createdAt"
    FROM personal_capital ORDER BY created_at DESC
  `);
  return rows;
}

async function insertPersonalCapital({ id, description, amount, note, loggedBy }) {
  await initDB();
  const { rows } = await pool.query(
    `INSERT INTO personal_capital (id, description, amount, note, logged_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, description,
               amount::float AS amount, note,
               logged_by AS "loggedBy", created_at AS "createdAt"`,
    [id, description, amount, note || null, loggedBy]
  );
  return rows[0];
}

async function deletePersonalCapital(id) {
  await initDB();
  await pool.query("DELETE FROM personal_capital WHERE id = $1", [id]);
}

// ─── Brand Expense Helpers (Company Money) ───────────────────────────────────
async function getBrandExpenses() {
  await initDB();
  const { rows } = await pool.query(`
    SELECT id, category, description,
           amount::float AS amount, note,
           logged_by  AS "loggedBy",
           created_at AS "createdAt"
    FROM brand_expenses ORDER BY created_at DESC
  `);
  return rows;
}

async function insertBrandExpense({ id, category, description, amount, note, loggedBy }) {
  await initDB();
  const { rows } = await pool.query(
    `INSERT INTO brand_expenses (id, category, description, amount, note, logged_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, category, description,
               amount::float AS amount, note,
               logged_by AS "loggedBy", created_at AS "createdAt"`,
    [id, category, description, amount, note || null, loggedBy]
  );
  return rows[0];
}

async function deleteBrandExpense(id) {
  await initDB();
  await pool.query("DELETE FROM brand_expenses WHERE id = $1", [id]);
}

// ─── Revenue Helpers ──────────────────────────────────────────────────────────
async function getRevenue() {
  await initDB();
  const { rows } = await pool.query(`
    SELECT id, category, description,
           amount::float AS amount, note,
           collected_by AS "collectedBy",
           created_at   AS "createdAt"
    FROM revenue ORDER BY created_at DESC
  `);
  return rows;
}

async function insertRevenue({ id, category, description, amount, note, collectedBy }) {
  await initDB();
  const { rows } = await pool.query(
    `INSERT INTO revenue (id, category, description, amount, note, collected_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, category, description,
               amount::float AS amount, note,
               collected_by AS "collectedBy", created_at AS "createdAt"`,
    [id, category, description, amount, note || null, collectedBy]
  );
  return rows[0];
}

async function deleteRevenue(id) {
  await initDB();
  await pool.query("DELETE FROM revenue WHERE id = $1", [id]);
}

async function updateRevenue(id, { category, description, amount, note }) {
  await initDB();
  const fields = [];
  const vals = [];
  let i = 1;
  if (category    !== undefined) { fields.push(`category = $${i++}`);    vals.push(category); }
  if (description !== undefined) { fields.push(`description = $${i++}`); vals.push(description); }
  if (amount      !== undefined) { fields.push(`amount = $${i++}`);      vals.push(amount); }
  if (note        !== undefined) { fields.push(`note = $${i++}`);        vals.push(note); }
  if (!fields.length) return;
  vals.push(id);
  const { rows } = await pool.query(
    `UPDATE revenue SET ${fields.join(", ")} WHERE id = $${i}
     RETURNING id, category, description,
               amount::float AS amount, note,
               collected_by AS "collectedBy",
               created_at AS "createdAt"`,
    vals
  );
  return rows[0] || null;
}

// ─── Stock Helpers ────────────────────────────────────────────────────────────
async function getStock() {
  await initDB();
  const { rows } = await pool.query(`
    SELECT id, item_name AS "itemName", quantity, price::float AS price, sku
    FROM stock ORDER BY item_name
  `);
  return rows;
}

async function insertStockItem({ id, itemName, quantity, price, sku }) {
  await initDB();
  const { rows } = await pool.query(
    `INSERT INTO stock (id, item_name, quantity, price, sku) VALUES ($1, $2, $3, $4, $5)
     RETURNING id, item_name AS "itemName", quantity, price::float AS price, sku`,
    [id, itemName, quantity, price, sku || null]
  );
  return rows[0];
}

async function updateStockItem(id, { itemName, quantity, price, sku }) {
  await initDB();
  const fields = [];
  const vals = [];
  let i = 1;
  if (itemName  !== undefined) { fields.push(`item_name = $${i++}`); vals.push(itemName); }
  if (quantity  !== undefined) { fields.push(`quantity  = $${i++}`); vals.push(quantity); }
  if (price     !== undefined) { fields.push(`price     = $${i++}`); vals.push(price); }
  if (sku       !== undefined) { fields.push(`sku       = $${i++}`); vals.push(sku); }
  if (!fields.length) return;
  vals.push(id);
  const { rows } = await pool.query(
    `UPDATE stock SET ${fields.join(", ")} WHERE id = $${i}
     RETURNING id, item_name AS "itemName", quantity, price::float AS price, sku`,
    vals
  );
  return rows[0];
}

async function deleteStockItem(id) {
  await initDB();
  await pool.query("DELETE FROM stock WHERE id = $1", [id]);
}

async function bulkRestock({ mode = "set", quantity = 50, scope = "all", onlyNeedingRestock = false, threshold = 5 }) {
  await initDB();
  const qty = Math.max(0, parseInt(quantity, 10) || 0);

  let effectiveScope = scope;
  if (!effectiveScope) {
    effectiveScope = onlyNeedingRestock ? "low_stock" : "all";
  }

  let whereClause = "";
  const params = [];

  if (effectiveScope === "out_stock" || effectiveScope === "no_stock") {
    whereClause = "WHERE quantity <= 0";
  } else if (effectiveScope === "low_stock") {
    whereClause = "WHERE quantity <= $2";
    params.push(Number(threshold) || 5);
  }

  if (mode === "add") {
    if (whereClause) {
      const sql = `UPDATE stock SET quantity = quantity + $1 ${whereClause}
                   RETURNING id, item_name AS "itemName", quantity, price::float AS price, sku`;
      const queryParams = params.length ? [qty, ...params] : [qty];
      const { rows } = await pool.query(sql, queryParams);
      return rows;
    } else {
      const { rows } = await pool.query(
        `UPDATE stock SET quantity = quantity + $1
         RETURNING id, item_name AS "itemName", quantity, price::float AS price, sku`,
        [qty]
      );
      return rows;
    }
  } else if (mode === "deduct" || mode === "subtract") {
    if (whereClause) {
      const sql = `UPDATE stock SET quantity = GREATEST(0, quantity - $1) ${whereClause}
                   RETURNING id, item_name AS "itemName", quantity, price::float AS price, sku`;
      const queryParams = params.length ? [qty, ...params] : [qty];
      const { rows } = await pool.query(sql, queryParams);
      return rows;
    } else {
      const { rows } = await pool.query(
        `UPDATE stock SET quantity = GREATEST(0, quantity - $1)
         RETURNING id, item_name AS "itemName", quantity, price::float AS price, sku`,
        [qty]
      );
      return rows;
    }
  } else {
    // mode === "set"
    if (whereClause) {
      const sql = `UPDATE stock SET quantity = $1 ${whereClause}
                   RETURNING id, item_name AS "itemName", quantity, price::float AS price, sku`;
      const queryParams = params.length ? [qty, ...params] : [qty];
      const { rows } = await pool.query(sql, queryParams);
      return rows;
    } else {
      const { rows } = await pool.query(
        `UPDATE stock SET quantity = $1
         RETURNING id, item_name AS "itemName", quantity, price::float AS price, sku`,
        [qty]
      );
      return rows;
    }
  }
}

// ─── Order Helpers ────────────────────────────────────────────────────────────
async function getOrders() {
  await initDB();
  const { rows } = await pool.query(`
    SELECT id,
           customer_name   AS "customerName",
           phone, email, items, address,
           shipping_price::float AS "shippingPrice",
           COALESCE(discount, 0)::float AS "discount",
           payment_status  AS "paymentStatus",
           delivery_status AS "deliveryStatus",
           created_by      AS "createdBy",
           created_at      AS "createdAt"
    FROM orders ORDER BY created_at DESC
  `);
  return rows;
}

async function getOrderById(id) {
  await initDB();
  const { rows } = await pool.query(`
    SELECT id,
           customer_name   AS "customerName",
           phone, email, items, address,
           shipping_price::float AS "shippingPrice",
           COALESCE(discount, 0)::float AS "discount",
           payment_status  AS "paymentStatus",
           delivery_status AS "deliveryStatus",
           created_by      AS "createdBy",
           created_at      AS "createdAt"
    FROM orders WHERE id = $1
  `, [id]);
  return rows[0] || null;
}

async function getNextOrderId() {
  await initDB();
  const { rows } = await pool.query("SELECT id FROM orders");
  let maxNum = 1000;
  for (const r of rows) {
    const rawId = String(r.id || "").trim();
    if (/^\d{1,8}$/.test(rawId)) {
      const n = parseInt(rawId, 10);
      if (n > maxNum && n < 10000000) maxNum = n;
    } else if (/^ord[-_]?(\d{1,8})$/i.test(rawId)) {
      const match = rawId.match(/^ord[-_]?(\d{1,8})$/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n > maxNum && n < 10000000) maxNum = n;
      }
    }
  }
  return String(maxNum + 1);
}

async function insertOrder({ id, customerName, phone, email, items, address, shippingPrice, paymentStatus, deliveryStatus, createdBy, discount }) {
  await initDB();
  let orderId = id ? arabicDigitsToEnglish(id).trim() : "";
  if (!orderId) {
    orderId = await getNextOrderId();
  }
  const cleanPhone = normalizeLoyaltyPhone(phone);
  const cleanAddress = arabicDigitsToEnglish(address);
  const cleanDiscount = Math.max(0, Number(arabicDigitsToEnglish(discount)) || 0);
  const { rows } = await pool.query(
    `INSERT INTO orders
       (id, customer_name, phone, email, items, address, shipping_price, payment_status, delivery_status, created_by, discount)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id,
               customer_name   AS "customerName",
               phone, email, items, address,
               shipping_price::float AS "shippingPrice",
               COALESCE(discount, 0)::float AS "discount",
               payment_status  AS "paymentStatus",
               delivery_status AS "deliveryStatus",
               created_by      AS "createdBy",
               created_at      AS "createdAt"`,
    [orderId, customerName, cleanPhone, email || null, JSON.stringify(items), cleanAddress, Number(arabicDigitsToEnglish(shippingPrice)) || 0, paymentStatus, deliveryStatus, createdBy, cleanDiscount]
  );
  const order = rows[0];
  if (order) {
    await syncOrderRevenue(order);
    await syncOrderToLoyalty(order).catch((e) => console.warn("syncOrderToLoyalty warning:", e.message));
  }
  return order;
}

async function updateOrder(id, { customerName, phone, email, items, address, shippingPrice, paymentStatus, deliveryStatus, discount }) {
  await initDB();
  const fields = [];
  const vals = [];
  let i = 1;
  if (customerName  !== undefined) { fields.push(`customer_name   = $${i++}`); vals.push(customerName); }
  if (phone         !== undefined) { fields.push(`phone           = $${i++}`); vals.push(normalizeLoyaltyPhone(phone)); }
  if (email         !== undefined) { fields.push(`email           = $${i++}`); vals.push(email || null); }
  if (items         !== undefined) { fields.push(`items           = $${i++}`); vals.push(JSON.stringify(items)); }
  if (address       !== undefined) { fields.push(`address         = $${i++}`); vals.push(arabicDigitsToEnglish(address)); }
  if (shippingPrice !== undefined) { fields.push(`shipping_price  = $${i++}`); vals.push(Number(arabicDigitsToEnglish(shippingPrice)) || 0); }
  if (discount      !== undefined) { fields.push(`discount        = $${i++}`); vals.push(Math.max(0, Number(arabicDigitsToEnglish(discount)) || 0)); }
  if (paymentStatus  !== undefined) { fields.push(`payment_status  = $${i++}`); vals.push(paymentStatus); }
  if (deliveryStatus !== undefined) { fields.push(`delivery_status = $${i++}`); vals.push(deliveryStatus); }
  if (!fields.length) return;
  vals.push(id);
  const { rows } = await pool.query(
    `UPDATE orders SET ${fields.join(", ")} WHERE id = $${i}
     RETURNING id,
               customer_name   AS "customerName",
               phone, email, items, address,
               shipping_price::float AS "shippingPrice",
               COALESCE(discount, 0)::float AS "discount",
               payment_status  AS "paymentStatus",
               delivery_status AS "deliveryStatus",
               created_by      AS "createdBy",
               created_at      AS "createdAt"`,
    vals
  );
  const updatedOrder = rows[0];
  if (updatedOrder) {
    await syncOrderRevenue(updatedOrder);
    await syncOrderToLoyalty(updatedOrder).catch((e) => console.warn("syncOrderToLoyalty warning:", e.message));
  }
  return updatedOrder;
}

async function deleteOrder(id) {
  await initDB();
  await pool.query("DELETE FROM orders WHERE id = $1", [id]);
  await pool.query("DELETE FROM revenue WHERE id = $1 OR id LIKE $2", ["rev_ord_" + id, "rev_ord_" + id + "_%"]);
}

// ─── Order Revenue Sync (Paid Orders -> Revenue Tab by Barcode) ───────────────
function detectItemCategory(item, stockMap) {
  const stock = (item.stockId && stockMap.get(item.stockId))
             || (item.id && stockMap.get(item.id))
             || null;
  const barcode = String(item.sku || item.barcode || (stock && (stock.sku || stock.barcode)) || "").trim().toLowerCase();

  // Barcode prefix rules:
  // - Begins with "stk" or "ssh" -> Stickers
  // - Begins with "ptr"          -> Posters
  // - Begins with "mls"          -> Mail Subscription
  if (barcode.startsWith("stk") || barcode.startsWith("ssh")) {
    return "Stickers";
  }
  if (barcode.startsWith("ptr")) {
    return "Posters";
  }
  if (barcode.startsWith("mls")) {
    return "Mail Subscription";
  }

  // Name-based fallback if barcode is not set yet
  const name = String(item.name || (stock && stock.itemName) || "").toLowerCase();
  if (name.includes("sticker") || name.includes("sheet")) return "Stickers";
  if (name.includes("poster")) return "Posters";
  if (name.includes("mail") || name.includes("subscription")) return "Mail Subscription";

  return "Other";
}

async function syncOrderRevenue(order, preloadedStockMap = null) {
  if (!order || !order.id) return;
  
  // Clean up any previous revenue records for this order
  await pool.query("DELETE FROM revenue WHERE id = $1 OR id LIKE $2", ["rev_ord_" + order.id, "rev_ord_" + order.id + "_%"]);

  if (order.paymentStatus !== "paid") {
    return;
  }

  let stockMap = preloadedStockMap;
  if (!stockMap) {
    const { rows: stockList } = await pool.query("SELECT id, sku, item_name AS \"itemName\" FROM stock");
    stockMap = new Map();
    stockList.forEach(s => {
      stockMap.set(s.id, s);
      if (s.sku) stockMap.set(s.sku, s);
    });
  }

  const rawItems = Array.isArray(order.items)
    ? order.items
    : (typeof order.items === "string" ? JSON.parse(order.items || "[]") : []);

  // Group items by detected category
  const catGroups = {};
  for (const item of rawItems) {
    const cat = detectItemCategory(item, stockMap);
    if (!catGroups[cat]) catGroups[cat] = [];
    catGroups[cat].push(item);
  }

  const categories = Object.keys(catGroups);
  const customer = (order.customerName || "").trim();
  const noteParts = [];
  if (order.phone) noteParts.push("Phone: " + order.phone);
  if (order.deliveryStatus) noteParts.push("Status: " + order.deliveryStatus);
  if (order.address) noteParts.push("Address: " + order.address);
  const note = noteParts.join(" · ");
  const shipping = Number(order.shippingPrice) || 0;
  const discount = Math.max(0, Number(order.discount) || 0);

  if (categories.length === 0) {
    const totalAmount = Math.max(0, shipping - discount);
    if (totalAmount > 0) {
      await pool.query(`
        INSERT INTO revenue (id, category, description, amount, note, collected_by, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (id) DO UPDATE SET
          category = EXCLUDED.category, description = EXCLUDED.description,
          amount = EXCLUDED.amount, note = EXCLUDED.note,
          collected_by = EXCLUDED.collected_by, created_at = EXCLUDED.created_at
      `, [
        "rev_ord_" + order.id,
        "Other",
        `Order #${order.id}${customer ? " — " + customer : ""}`,
        totalAmount,
        note || null,
        order.createdBy || "system",
        order.createdAt || new Date()
      ]);
    }
    return;
  }

  // Single category in this order
  if (categories.length === 1) {
    const cat = categories[0];
    const items = catGroups[cat];
    const itemsTotal = items.reduce((s, it) => s + (Number(it.qty || 1) * Number(it.price || 0)), 0);
    const totalAmount = Math.max(0, itemsTotal + shipping - discount);
    const itemNames = items.map(it => `${it.name || it.itemName || "Item"} ×${it.qty || 1}`).join(", ");
    const desc = `Order #${order.id}${customer ? " — " + customer : ""}${itemNames ? " (" + itemNames + ")" : ""}`;

    await pool.query(`
      INSERT INTO revenue (id, category, description, amount, note, collected_by, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (id) DO UPDATE SET
        category     = EXCLUDED.category,
        description  = EXCLUDED.description,
        amount       = EXCLUDED.amount,
        note         = EXCLUDED.note,
        collected_by = EXCLUDED.collected_by,
        created_at   = EXCLUDED.created_at
    `, [
      "rev_ord_" + order.id,
      cat,
      desc,
      totalAmount,
      note || null,
      order.createdBy || "system",
      order.createdAt || new Date()
    ]);
  } else {
    // Multi-category in this order: split into category lines and allocate shipping to primary
    let maxSub = -1;
    let primaryCat = categories[0];
    categories.forEach(cat => {
      const sub = catGroups[cat].reduce((s, it) => s + (Number(it.qty || 1) * Number(it.price || 0)), 0);
      if (sub > maxSub) { maxSub = sub; primaryCat = cat; }
    });

    let totalItemsSub = 0;
    categories.forEach(cat => {
      totalItemsSub += catGroups[cat].reduce((s, it) => s + (Number(it.qty || 1) * Number(it.price || 0)), 0);
    });

    let remainingDiscount = discount;
    for (let ci = 0; ci < categories.length; ci++) {
      const cat = categories[ci];
      const items = catGroups[cat];
      const itemsTotal = items.reduce((s, it) => s + (Number(it.qty || 1) * Number(it.price || 0)), 0);
      const catShipping = (cat === primaryCat) ? shipping : 0;

      let catDiscount = 0;
      if (ci === categories.length - 1) {
        catDiscount = remainingDiscount;
      } else if (totalItemsSub > 0) {
        catDiscount = Math.round((itemsTotal / totalItemsSub) * discount * 100) / 100;
        remainingDiscount -= catDiscount;
      }
      const totalAmount = Math.max(0, itemsTotal + catShipping - catDiscount);
      const itemNames = items.map(it => `${it.name || it.itemName || "Item"} ×${it.qty || 1}`).join(", ");
      const desc = `Order #${order.id} [${cat}]${customer ? " — " + customer : ""}${itemNames ? " (" + itemNames + ")" : ""}`;
      const revId = `rev_ord_${order.id}_${cat.toLowerCase().replace(/\s+/g, "_")}`;

      await pool.query(`
        INSERT INTO revenue (id, category, description, amount, note, collected_by, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (id) DO UPDATE SET
          category     = EXCLUDED.category,
          description  = EXCLUDED.description,
          amount       = EXCLUDED.amount,
          note         = EXCLUDED.note,
          collected_by = EXCLUDED.collected_by,
          created_at   = EXCLUDED.created_at
      `, [
        revId,
        cat,
        desc,
        totalAmount,
        note || null,
        order.createdBy || "system",
        order.createdAt || new Date()
      ]);
    }
  }
}

async function syncAllPaidOrdersToRevenue() {
  try {
    const { rows: stockList } = await pool.query("SELECT id, sku, item_name AS \"itemName\" FROM stock");
    const stockMap = new Map();
    stockList.forEach(s => {
      stockMap.set(s.id, s);
      if (s.sku) stockMap.set(s.sku, s);
    });

    const { rows: orders } = await pool.query("SELECT * FROM orders");
    for (const o of orders) {
      const rawItems = Array.isArray(o.items)
        ? o.items
        : (typeof o.items === "string" ? JSON.parse(o.items || "[]") : []);
      const normOrder = {
        id: o.id,
        customerName: o.customer_name,
        phone: o.phone,
        email: o.email,
        items: rawItems,
        address: o.address,
        shippingPrice: o.shipping_price,
        discount: o.discount,
        paymentStatus: o.payment_status,
        deliveryStatus: o.delivery_status,
        createdBy: o.created_by,
        createdAt: o.created_at
      };
      if (normOrder.paymentStatus === "paid") {
        await syncOrderRevenue(normOrder, stockMap);
      } else {
        await pool.query("DELETE FROM revenue WHERE id = $1 OR id LIKE $2", ["rev_ord_" + normOrder.id, "rev_ord_" + normOrder.id + "_%"]);
      }
    }
  } catch (err) {
    console.error("Order revenue sync error:", err.message);
  }
}

// Deduct stock quantities when order is placed
async function deductStockForOrder(items) {
  await initDB();
  for (const item of items) {
    const qty = Number(item.qty || item.quantity || 0);
    const stockId = item.stockId || item.id || item.stockItemId;
    if (stockId && qty > 0) {
      await pool.query(
        "UPDATE stock SET quantity = GREATEST(0, quantity - $1) WHERE id = $2",
        [qty, stockId]
      );
    }
  }
}

// Reconcile stock quantities when order items are modified
async function reconcileStockForOrder(oldItems = [], newItems = []) {
  await initDB();
  const oldMap = {};
  for (const it of (oldItems || [])) {
    const stockId = it.stockId || it.id || it.stockItemId;
    const qty = Number(it.qty || it.quantity || 0);
    if (stockId && qty > 0) oldMap[stockId] = (oldMap[stockId] || 0) + qty;
  }
  const newMap = {};
  for (const it of (newItems || [])) {
    const stockId = it.stockId || it.id || it.stockItemId;
    const qty = Number(it.qty || it.quantity || 0);
    if (stockId && qty > 0) newMap[stockId] = (newMap[stockId] || 0) + qty;
  }

  const allStockIds = new Set([...Object.keys(oldMap), ...Object.keys(newMap)]);
  for (const stockId of allStockIds) {
    const oldQty = oldMap[stockId] || 0;
    const newQty = newMap[stockId] || 0;
    const diff = newQty - oldQty;
    if (diff > 0) {
      // More items ordered -> deduct diff from stock
      await pool.query(
        "UPDATE stock SET quantity = GREATEST(0, quantity - $1) WHERE id = $2",
        [diff, stockId]
      );
    } else if (diff < 0) {
      // Items returned/reduced -> restore -diff back to stock
      await pool.query(
        "UPDATE stock SET quantity = quantity + $1 WHERE id = $2",
        [-diff, stockId]
      );
    }
  }
}

// ─── Customer Helpers (Website Accounts) ──────────────────────────────────────
async function getCustomers() {
  await initDB();
  const { rows } = await pool.query(
    `SELECT id, name, email, phone, address, phone_verified AS "phoneVerified", created_at AS "createdAt"
     FROM customers ORDER BY created_at DESC`
  );
  return rows;
}

async function getCustomerByEmail(email) {
  await initDB();
  const { rows } = await pool.query(
    `SELECT id, name, email, phone, address, phone_verified AS "phoneVerified", password_hash, created_at AS "createdAt"
     FROM customers WHERE LOWER(email) = LOWER($1)`,
    [String(email).trim()]
  );
  return rows[0] || null;
}

async function getCustomerById(id) {
  await initDB();
  const { rows } = await pool.query(
    `SELECT id, name, email, phone, address, phone_verified AS "phoneVerified", created_at AS "createdAt"
     FROM customers WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function setCustomerPhoneVerified(id, verified = true) {
  await initDB();
  const { rows } = await pool.query(
    `UPDATE customers SET phone_verified = $2 WHERE id = $1
     RETURNING id, name, email, phone, address, phone_verified AS "phoneVerified", created_at AS "createdAt"`,
    [id, Boolean(verified)]
  );
  return rows[0] || null;
}

async function insertCustomer({ id, name, email, phone, address, passwordHash }) {
  await initDB();
  const { rows } = await pool.query(
    `INSERT INTO customers (id, name, email, phone, address, password_hash, phone_verified)
     VALUES ($1, $2, $3, $4, $5, $6, FALSE)
     RETURNING id, name, email, phone, address, phone_verified AS "phoneVerified", created_at AS "createdAt"`,
    [id, name, String(email).trim().toLowerCase(), phone || null, address || null, passwordHash]
  );
  return rows[0];
}

async function deleteCustomer(id) {
  await initDB();
  await pool.query("DELETE FROM customers WHERE id = $1", [id]);
}

// ─── Physical Store & Consigned Stock Helpers ─────────────────────────────────
async function getStores() {
  await initDB();
  const { rows } = await pool.query(`
    SELECT s.id, s.name, s.location, s.contact, s.notes, s.created_at AS "createdAt",
           COALESCE(COUNT(ss.id), 0)::int AS "itemTypesCount",
           COALESCE(SUM(ss.quantity), 0)::int AS "totalUnits",
           COALESCE(SUM(ss.quantity * ss.price), 0)::float AS "totalValuation"
    FROM stores s
    LEFT JOIN store_stock ss ON s.id = ss.store_id
    GROUP BY s.id
    ORDER BY s.name ASC
  `);
  return rows;
}

async function getStoreById(id) {
  await initDB();
  const storeRes = await pool.query(`
    SELECT id, name, location, contact, notes, created_at AS "createdAt"
    FROM stores WHERE id = $1
  `, [id]);
  if (!storeRes.rows[0]) return null;

  const stockRes = await pool.query(`
    SELECT id, store_id AS "storeId", item_name AS "itemName", sku,
           quantity, price::float AS price, notes,
           (quantity * price)::float AS "totalValue",
           created_at AS "createdAt", updated_at AS "updatedAt"
    FROM store_stock
    WHERE store_id = $1
    ORDER BY item_name ASC
  `, [id]);

  const store = storeRes.rows[0];
  store.items = stockRes.rows;
  store.totalUnits = store.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  store.totalValuation = store.items.reduce((s, it) => s + (Number(it.totalValue) || 0), 0);
  return store;
}

async function insertStore({ id, name, location, contact, notes }) {
  await initDB();
  const storeId = id || ("store_" + Date.now());
  const { rows } = await pool.query(`
    INSERT INTO stores (id, name, location, contact, notes)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING id, name, location, contact, notes, created_at AS "createdAt"
  `, [storeId, name.trim(), location?.trim() || null, contact?.trim() || null, notes?.trim() || null]);
  return rows[0];
}

async function updateStore(id, { name, location, contact, notes }) {
  await initDB();
  const fields = [];
  const vals = [];
  let i = 1;
  if (name !== undefined) { fields.push(`name = $${i++}`); vals.push(name.trim()); }
  if (location !== undefined) { fields.push(`location = $${i++}`); vals.push(location?.trim() || null); }
  if (contact !== undefined) { fields.push(`contact = $${i++}`); vals.push(contact?.trim() || null); }
  if (notes !== undefined) { fields.push(`notes = $${i++}`); vals.push(notes?.trim() || null); }
  if (!fields.length) return null;
  vals.push(id);
  const { rows } = await pool.query(`
    UPDATE stores SET ${fields.join(", ")} WHERE id = $${i}
    RETURNING id, name, location, contact, notes, created_at AS "createdAt"
  `, vals);
  return rows[0] || null;
}

async function deleteStore(id) {
  await initDB();
  await pool.query("DELETE FROM stores WHERE id = $1", [id]);
}

async function getStoreStock(storeId) {
  await initDB();
  const { rows } = await pool.query(`
    SELECT id, store_id AS "storeId", item_name AS "itemName", sku,
           quantity, price::float AS price, notes,
           (quantity * price)::float AS "totalValue",
           created_at AS "createdAt", updated_at AS "updatedAt"
    FROM store_stock
    WHERE store_id = $1
    ORDER BY item_name ASC
  `, [storeId]);
  return rows;
}

async function insertStoreStockItem({ id, storeId, itemName, sku, quantity, price, notes }) {
  await initDB();
  const itemId = id || ("sstk_" + Date.now());
  const { rows } = await pool.query(`
    INSERT INTO store_stock (id, store_id, item_name, sku, quantity, price, notes)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    RETURNING id, store_id AS "storeId", item_name AS "itemName", sku,
              quantity, price::float AS price, notes,
              (quantity * price)::float AS "totalValue",
              created_at AS "createdAt", updated_at AS "updatedAt"
  `, [
    itemId,
    storeId,
    itemName.trim(),
    sku?.trim() || null,
    Math.max(0, Number(quantity) || 0),
    Math.max(0, Number(price) || 0),
    notes?.trim() || null
  ]);
  return rows[0];
}

async function updateStoreStockItem(id, { itemName, sku, quantity, price, notes }) {
  await initDB();
  const fields = [];
  const vals = [];
  let i = 1;
  if (itemName !== undefined) { fields.push(`item_name = $${i++}`); vals.push(itemName.trim()); }
  if (sku !== undefined) { fields.push(`sku = $${i++}`); vals.push(sku?.trim() || null); }
  if (quantity !== undefined) { fields.push(`quantity = $${i++}`); vals.push(Math.max(0, Number(quantity) || 0)); }
  if (price !== undefined) { fields.push(`price = $${i++}`); vals.push(Math.max(0, Number(price) || 0)); }
  if (notes !== undefined) { fields.push(`notes = $${i++}`); vals.push(notes?.trim() || null); }
  if (!fields.length) return null;
  fields.push(`updated_at = NOW()`);
  vals.push(id);
  const { rows } = await pool.query(`
    UPDATE store_stock SET ${fields.join(", ")} WHERE id = $${i}
    RETURNING id, store_id AS "storeId", item_name AS "itemName", sku,
              quantity, price::float AS price, notes,
              (quantity * price)::float AS "totalValue",
              created_at AS "createdAt", updated_at AS "updatedAt"
  `, vals);
  return rows[0] || null;
}

async function deleteStoreStockItem(id) {
  await initDB();
  await pool.query("DELETE FROM store_stock WHERE id = $1", [id]);
}

// ─── Arabic-to-English Numeral Translator & Phone Normalizer ──────────────────
function arabicDigitsToEnglish(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0));
}

function normalizeLoyaltyPhone(raw) {
  if (!raw) return "";
  const englishStr = arabicDigitsToEnglish(raw);
  let digits = englishStr.replace(/\D+/g, "");
  if (digits.startsWith("0020")) {
    digits = "0" + digits.slice(4);
  } else if (digits.startsWith("20") && digits.length === 12) {
    digits = "0" + digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith("1")) {
    digits = "0" + digits;
  }
  return digits || englishStr.trim();
}

function generateLoyaltyCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "LYL-";
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function formatLoyaltyRow(r) {
  if (!r) return null;
  let history = r.history;
  if (typeof history === "string") {
    try {
      history = JSON.parse(history);
    } catch (_) {
      history = [];
    }
  }
  if (!Array.isArray(history)) history = [];
  let syncedOrderIds = r.synced_order_ids;
  if (typeof syncedOrderIds === "string") {
    try {
      syncedOrderIds = JSON.parse(syncedOrderIds);
    } catch (_) {
      syncedOrderIds = [];
    }
  }
  if (!Array.isArray(syncedOrderIds)) syncedOrderIds = [];
  return {
    id: r.id,
    customerName: r.customer_name,
    phone: r.phone,
    email: r.email || "",
    instagram: r.instagram || "",
    stamps: Number(r.stamps) || 0,
    totalPurchases: Number(r.total_purchases) || 0,
    rewardsRedeemed: Number(r.rewards_redeemed) || 0,
    rewardType: r.reward_type || "stock",
    rewardChoice: r.reward_choice || "",
    rewardCode: r.reward_code || "",
    notes: r.notes || "",
    history,
    syncedOrderIds,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function syncOrderToLoyalty(order) {
  await initDB();
  if (!order || !order.phone) return null;
  const cleanPhone = normalizeLoyaltyPhone(order.phone);
  if (!cleanPhone || cleanPhone.length < 8) return null;

  const ordIdStr = String(order.id || "").trim();
  if (!ordIdStr) return null;

  const rawItems = Array.isArray(order.items)
    ? order.items
    : typeof order.items === "string"
    ? JSON.parse(order.items || "[]")
    : [];
  const itemSummary = rawItems
    .map((it) => `${it.name || it.itemName || "Item"} x${it.qty || it.quantity || 1}`)
    .join(", ");
  const orderLabel = `Order #${ordIdStr}${itemSummary ? " (" + itemSummary + ")" : ""}`;
  const orderDate = order.createdAt ? new Date(order.createdAt).toISOString() : new Date().toISOString();

  const existing = await getLoyaltyCardByPhone(cleanPhone);
  if (existing) {
    const syncedSet = new Set((existing.syncedOrderIds || []).map(String));
    // Also check if order was already manually or QR stamped
    const alreadyInHistory = (existing.history || []).some((h) => {
      if (h.orderId && String(h.orderId) === ordIdStr) return true;
      const ref = String(h.orderRef || "").toLowerCase();
      return ref === ordIdStr.toLowerCase() || ref === `#${ordIdStr.toLowerCase()}` || ref.startsWith(`order #${ordIdStr.toLowerCase()}`);
    });

    if (syncedSet.has(ordIdStr) || alreadyInHistory) {
      if (!syncedSet.has(ordIdStr)) {
        syncedSet.add(ordIdStr);
        await pool.query(`UPDATE loyalty_cards SET synced_order_ids = $1 WHERE id = $2`, [
          JSON.stringify([...syncedSet]),
          existing.id,
        ]);
      }
      return existing;
    }

    syncedSet.add(ordIdStr);
    const newStamps = existing.stamps + 1;
    const newTotal = existing.totalPurchases + 1;
    const logEntry = {
      id: "log_ord_" + ordIdStr + "_" + Date.now(),
      date: orderDate,
      type: "purchase",
      orderId: ordIdStr,
      orderRef: orderLabel,
      rewardType: existing.rewardType || "stock",
      rewardChoice: existing.rewardChoice || "",
      note: "Auto-tracked from Orders",
      stampsAdded: 1,
      stampsAfter: newStamps,
      by: "auto_order_sync",
    };
    const updatedHistory = [logEntry, ...existing.history].slice(0, 100);
    const rewardCode = existing.rewardCode || generateLoyaltyCode();

    const { rows } = await pool.query(
      `UPDATE loyalty_cards
       SET customer_name    = COALESCE(NULLIF($1, ''), customer_name),
           email            = COALESCE($2, email),
           stamps           = $3,
           total_purchases  = $4,
           reward_code      = $5,
           history          = $6,
           synced_order_ids = $7,
           updated_at       = NOW()
       WHERE id = $8
       RETURNING *`,
      [
        (order.customerName || "").trim(),
        order.email ? order.email.trim() : null,
        newStamps,
        newTotal,
        rewardCode,
        JSON.stringify(updatedHistory),
        JSON.stringify([...syncedSet]),
        existing.id,
      ]
    );
    return formatLoyaltyRow(rows[0]);
  } else {
    const cardId = "lyl_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
    const rewardCode = generateLoyaltyCode();
    const logEntry = {
      id: "log_ord_" + ordIdStr + "_" + Date.now(),
      date: orderDate,
      type: "purchase",
      orderId: ordIdStr,
      orderRef: orderLabel,
      rewardType: "stock",
      rewardChoice: "",
      note: "Auto-tracked from Orders",
      stampsAdded: 1,
      stampsAfter: 1,
      by: "auto_order_sync",
    };

    const { rows } = await pool.query(
      `INSERT INTO loyalty_cards
         (id, customer_name, phone, email, instagram, stamps, total_purchases, rewards_redeemed, reward_type, reward_choice, reward_code, notes, history, synced_order_ids)
       VALUES ($1, $2, $3, $4, NULL, 1, 1, 0, 'stock', '', $5, NULL, $6, $7)
       ON CONFLICT (phone) DO NOTHING
       RETURNING *`,
      [
        cardId,
        (order.customerName || "Customer").trim(),
        cleanPhone,
        order.email ? order.email.trim() : null,
        rewardCode,
        JSON.stringify([logEntry]),
        JSON.stringify([ordIdStr]),
      ]
    );
    return rows[0] ? formatLoyaltyRow(rows[0]) : await getLoyaltyCardByPhone(cleanPhone);
  }
}

async function syncAllOrdersToLoyalty() {
  await initDB();
  const orders = await getOrders();
  // Sort oldest to newest so history stamps build chronologically
  const sorted = [...orders].sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  let syncedCount = 0;
  for (const ord of sorted) {
    if (!ord.phone) continue;
    await syncOrderToLoyalty(ord);
    syncedCount++;
  }
  return syncedCount;
}

async function getLoyaltyCards() {
  await initDB();
  try {
    await syncAllOrdersToLoyalty();
  } catch (e) {
    console.warn("Auto syncAllOrdersToLoyalty notice:", e.message);
  }
  const { rows } = await pool.query(`
    SELECT * FROM loyalty_cards ORDER BY updated_at DESC
  `);
  return rows.map(formatLoyaltyRow);
}

async function getLoyaltyCardById(id) {
  await initDB();
  const { rows } = await pool.query(`SELECT * FROM loyalty_cards WHERE id = $1`, [id]);
  return formatLoyaltyRow(rows[0]);
}

async function getLoyaltyCardByPhone(phone) {
  await initDB();
  const cleanPhone = normalizeLoyaltyPhone(phone);
  if (!cleanPhone) return null;
  const { rows } = await pool.query(`SELECT * FROM loyalty_cards WHERE phone = $1 LIMIT 1`, [cleanPhone]);
  return formatLoyaltyRow(rows[0]);
}

async function getLoyaltyCardByCode(code) {
  await initDB();
  const cleanCode = String(code || "").trim().toUpperCase();
  if (!cleanCode) return null;
  const { rows } = await pool.query(`SELECT * FROM loyalty_cards WHERE UPPER(reward_code) = $1 LIMIT 1`, [cleanCode]);
  return formatLoyaltyRow(rows[0]);
}

async function submitLoyaltyPurchase({
  customerName,
  phone,
  email,
  instagram,
  orderRef,
  rewardType,
  rewardChoice,
  note,
  stampsToAdd = 1,
  allowDuplicateOrderRef = false,
  by = "customer_qr",
}) {
  await initDB();
  try {
    await syncAllOrdersToLoyalty();
  } catch (_) {}
  const cleanPhone = normalizeLoyaltyPhone(phone);
  const existing = await getLoyaltyCardByPhone(cleanPhone);
  const nowIso = new Date().toISOString();
  const cleanRewardType = rewardType === "custom" ? "custom" : "stock";
  const cleanRewardChoice = String(rewardChoice || "").trim();
  const cleanNote = String(note || "").trim();
  const cleanOrderRef = String(orderRef || "Purchase").trim();
  const delta = Math.max(1, parseInt(stampsToAdd, 10) || 1);

  if (existing) {
    const normOrderRef = cleanOrderRef.toLowerCase().replace(/^order\s*/i, "").replace(/^#/, "").trim();
    const duplicateEntry = existing.history.find((h) => {
      if (h.type !== "purchase") return false;
      const prevId = String(h.orderId || "").toLowerCase().trim();
      const prevRef = String(h.orderRef || "").toLowerCase().replace(/^order\s*/i, "").replace(/^#/, "").trim();
      return (
        (prevId && prevId === normOrderRef) ||
        (prevRef && (prevRef === normOrderRef || prevRef.startsWith(normOrderRef + " ")) && normOrderRef.length >= 2)
      );
    });

    if (duplicateEntry && !allowDuplicateOrderRef) {
      // If it was auto-synced from orders, update the customer's reward preference & social info seamlessly
      if (duplicateEntry.by === "auto_order_sync") {
        const { rows: prefRows } = await pool.query(
          `UPDATE loyalty_cards
           SET customer_name = $1,
               email         = COALESCE($2, email),
               instagram     = COALESCE($3, instagram),
               reward_type   = $4,
               reward_choice = CASE WHEN $5 <> '' THEN $5 ELSE reward_choice END,
               notes         = CASE WHEN $6 <> '' THEN $6 ELSE notes END,
               updated_at    = NOW()
           WHERE id = $7
           RETURNING *`,
          [
            (customerName && customerName.trim()) || existing.customerName,
            email?.trim() || null,
            instagram?.trim() || null,
            cleanRewardType,
            cleanRewardChoice,
            cleanNote,
            existing.id,
          ]
        );
        return { card: formatLoyaltyRow(prefRows[0]), isNew: false, alreadySyncedFromOrders: true };
      }
      const err = new Error(`Purchase "${cleanOrderRef}" was already stamped on this card!`);
      err.alreadyStamped = true;
      err.card = existing;
      throw err;
    }

    const newStamps = existing.stamps + delta;
    const newTotal = existing.totalPurchases + delta;
    const logEntry = {
      id: "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      date: nowIso,
      type: "purchase",
      orderRef: cleanOrderRef,
      rewardType: cleanRewardType,
      rewardChoice: cleanRewardChoice,
      note: cleanNote,
      stampsAdded: delta,
      stampsAfter: newStamps,
      by,
    };
    const updatedHistory = [logEntry, ...existing.history].slice(0, 100);
    const rewardCode = existing.rewardCode || generateLoyaltyCode();

    const { rows } = await pool.query(
      `UPDATE loyalty_cards
       SET customer_name   = $1,
           email           = COALESCE($2, email),
           instagram       = COALESCE($3, instagram),
           stamps          = $4,
           total_purchases = $5,
           reward_type     = $6,
           reward_choice   = CASE WHEN $7 <> '' THEN $7 ELSE reward_choice END,
           reward_code     = $8,
           notes           = CASE WHEN $9 <> '' THEN $9 ELSE notes END,
           history         = $10,
           updated_at      = NOW()
       WHERE id = $11
       RETURNING *`,
      [
        (customerName && customerName.trim()) || existing.customerName,
        email?.trim() || null,
        instagram?.trim() || null,
        newStamps,
        newTotal,
        cleanRewardType,
        cleanRewardChoice,
        rewardCode,
        cleanNote,
        JSON.stringify(updatedHistory),
        existing.id,
      ]
    );
    return { card: formatLoyaltyRow(rows[0]), isNew: false };
  } else {
    const cardId = "lyl_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
    const rewardCode = generateLoyaltyCode();
    const logEntry = {
      id: "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      date: nowIso,
      type: "purchase",
      orderRef: cleanOrderRef,
      rewardType: cleanRewardType,
      rewardChoice: cleanRewardChoice,
      note: cleanNote,
      stampsAdded: delta,
      stampsAfter: delta,
      by,
    };

    const { rows } = await pool.query(
      `INSERT INTO loyalty_cards
         (id, customer_name, phone, email, instagram, stamps, total_purchases, rewards_redeemed, reward_type, reward_choice, reward_code, notes, history)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        cardId,
        customerName.trim(),
        cleanPhone,
        email?.trim() || null,
        instagram?.trim() || null,
        delta,
        delta,
        cleanRewardType,
        cleanRewardChoice,
        rewardCode,
        cleanNote || null,
        JSON.stringify([logEntry]),
      ]
    );
    return { card: formatLoyaltyRow(rows[0]), isNew: true };
  }
}

async function updateLoyaltyCard(id, { customerName, phone, email, instagram, stamps, totalPurchases, rewardsRedeemed, rewardType, rewardChoice, notes }) {
  await initDB();
  const existing = await getLoyaltyCardById(id);
  if (!existing) return null;

  const cleanPhone = phone !== undefined ? normalizeLoyaltyPhone(phone) : existing.phone;
  const newStamps = stamps !== undefined ? Math.max(0, parseInt(stamps, 10) || 0) : existing.stamps;
  const newTotal = totalPurchases !== undefined ? Math.max(0, parseInt(totalPurchases, 10) || 0) : existing.totalPurchases;
  const newRedeemed = rewardsRedeemed !== undefined ? Math.max(0, parseInt(rewardsRedeemed, 10) || 0) : existing.rewardsRedeemed;

  const { rows } = await pool.query(
    `UPDATE loyalty_cards
     SET customer_name    = $1,
         phone            = $2,
         email            = $3,
         instagram        = $4,
         stamps           = $5,
         total_purchases  = $6,
         rewards_redeemed = $7,
         reward_type      = $8,
         reward_choice    = $9,
         notes            = $10,
         updated_at       = NOW()
     WHERE id = $11
     RETURNING *`,
    [
      customerName !== undefined ? customerName.trim() : existing.customerName,
      cleanPhone,
      email !== undefined ? (email?.trim() || null) : (existing.email || null),
      instagram !== undefined ? (instagram?.trim() || null) : (existing.instagram || null),
      newStamps,
      newTotal,
      newRedeemed,
      rewardType !== undefined ? (rewardType === "custom" ? "custom" : "stock") : existing.rewardType,
      rewardChoice !== undefined ? rewardChoice.trim() : existing.rewardChoice,
      notes !== undefined ? (notes?.trim() || null) : (existing.notes || null),
      id,
    ]
  );
  return formatLoyaltyRow(rows[0]);
}

async function adjustLoyaltyStamps(id, { delta = 1, orderRef = "", note = "", by = "admin" }) {
  await initDB();
  const existing = await getLoyaltyCardById(id);
  if (!existing) return null;

  const numDelta = parseInt(delta, 10) || 0;
  if (numDelta === 0) return existing;

  const newStamps = Math.max(0, existing.stamps + numDelta);
  const newTotal = numDelta > 0 ? existing.totalPurchases + numDelta : existing.totalPurchases;

  const logEntry = {
    id: "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    date: new Date().toISOString(),
    type: numDelta > 0 ? "purchase" : "admin_adjust",
    orderRef: orderRef || (numDelta > 0 ? `+${numDelta} Stamp (Admin)` : `${numDelta} Stamp Adjustment`),
    rewardType: existing.rewardType,
    rewardChoice: existing.rewardChoice,
    note: note || "",
    stampsAdded: numDelta,
    stampsAfter: newStamps,
    by,
  };
  const updatedHistory = [logEntry, ...existing.history].slice(0, 100);

  const { rows } = await pool.query(
    `UPDATE loyalty_cards
     SET stamps = $1,
         total_purchases = $2,
         history = $3,
         updated_at = NOW()
     WHERE id = $4
     RETURNING *`,
    [newStamps, newTotal, JSON.stringify(updatedHistory), id]
  );
  return formatLoyaltyRow(rows[0]);
}

async function redeemLoyaltyReward(id, { rewardType, rewardChoice, stockId, deductStock = false, note = "", by = "admin" }) {
  await initDB();
  const existing = await getLoyaltyCardById(id);
  if (!existing) return null;

  const newStamps = Math.max(0, existing.stamps - 3);
  const newRedeemed = existing.rewardsRedeemed + 1;
  const finalType = rewardType ? (rewardType === "custom" ? "custom" : "stock") : existing.rewardType;
  const finalChoice = rewardChoice !== undefined ? String(rewardChoice).trim() : existing.rewardChoice;

  if (deductStock && stockId) {
    await pool.query(
      "UPDATE stock SET quantity = GREATEST(0, quantity - 1) WHERE id = $1",
      [stockId]
    );
  }

  const logEntry = {
    id: "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    date: new Date().toISOString(),
    type: "redeem",
    orderRef: `REDEEMED FREE SHEET #${newRedeemed} (${finalType === "custom" ? "Customized Sheet" : "From Stock"})`,
    rewardType: finalType,
    rewardChoice: finalChoice,
    stockId: stockId || null,
    note: note || "",
    stampsAfter: newStamps,
    by,
  };
  const updatedHistory = [logEntry, ...existing.history].slice(0, 100);

  const { rows } = await pool.query(
    `UPDATE loyalty_cards
     SET stamps           = $1,
         rewards_redeemed = $2,
         reward_type      = $3,
         reward_choice    = $4,
         history          = $5,
         updated_at       = NOW()
     WHERE id = $6
     RETURNING *`,
    [newStamps, newRedeemed, finalType, finalChoice, JSON.stringify(updatedHistory), id]
  );
  return formatLoyaltyRow(rows[0]);
}

async function deleteLoyaltyCard(id) {
  await initDB();
  await pool.query("DELETE FROM loyalty_cards WHERE id = $1", [id]);
}

// ─── Bootstrap (Fast Consolidated Fetch) ──────────────────────────────────────
async function getBootstrapData() {
  await initDB();
  const [orders, stock, expenses, brandExpenses, revenue, stores, personalCapital, loyaltyCards] = await Promise.all([
    getOrders(),
    getStock(),
    getExpenses(),
    getBrandExpenses(),
    getRevenue(),
    getStores(),
    getPersonalCapital(),
    getLoyaltyCards(),
  ]);
  return { orders, stock, expenses, brandExpenses, revenue, stores, personalCapital, loyaltyCards };
}

async function createManualOrderTransactional({
  id, customerName, phone, email, items, address, shippingPrice, discount, paymentStatus, deliveryStatus, createdBy,
}) {
  await initDB();
  const client = await pool.connect();
  let createdOrder = null;
  try {
    await client.query("BEGIN");

    // Aggregate quantities by stockId and lock stock rows deterministically
    const qtyByStockId = new Map();
    for (const it of items) {
      const sid = String((it && (it.stockId || it.id)) || "").trim();
      const qty = Number(it && (it.qty ?? it.quantity));
      if (!Number.isInteger(qty) || qty <= 0) {
        const err = new Error("Each order item must have a positive integer quantity.");
        err.statusCode = 400;
        throw err;
      }
      if (sid) qtyByStockId.set(sid, (qtyByStockId.get(sid) || 0) + qty);
    }

    for (const sid of [...qtyByStockId.keys()].sort()) {
      const reqQty = qtyByStockId.get(sid);
      const { rows: sRows } = await client.query(
        `SELECT id, item_name AS "itemName", quantity FROM stock WHERE id = $1 FOR UPDATE`,
        [sid]
      );
      if (!sRows[0]) {
        const err = new Error(`Stock item "${sid}" does not exist.`);
        err.statusCode = 400;
        throw err;
      }
      if (Number(sRows[0].quantity) < reqQty) {
        const err = new Error(`Insufficient stock for "${sRows[0].itemName}" (available: ${sRows[0].quantity}, requested: ${reqQty}).`);
        err.statusCode = 409;
        throw err;
      }
      await client.query(`UPDATE stock SET quantity = quantity - $1 WHERE id = $2`, [reqQty, sid]);
    }

    let finalOrderId = id ? String(id).trim() : "";
    if (!finalOrderId) {
      const { rows: seqRows } = await client.query(`SELECT nextval('orders_id_seq')::text AS next_id`);
      finalOrderId = seqRows[0].next_id;
    }

    const { rows: ordRows } = await client.query(
      `INSERT INTO orders (id, customer_name, phone, email, items, address, shipping_price, discount, payment_status, delivery_status, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11)
       RETURNING id, customer_name AS "customerName", phone, email, items, address,
                 shipping_price::float AS "shippingPrice", discount::float AS discount,
                 payment_status AS "paymentStatus", delivery_status AS "deliveryStatus",
                 created_by AS "createdBy", created_at AS "createdAt"`,
      [
        finalOrderId,
        customerName,
        phone,
        email || null,
        JSON.stringify(items),
        address,
        Number(shippingPrice) || 0,
        Math.max(0, Number(discount) || 0),
        paymentStatus || "unpaid",
        deliveryStatus || "processing",
        createdBy || "admin",
      ]
    );
    createdOrder = ordRows[0];
    await client.query("COMMIT");
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }

  // Post-commit side effects (recoverable; never break committed order)
  try { await syncOrderRevenue(createdOrder); } catch (e) { console.warn("syncOrderRevenue:", e.message); }
  try { await syncOrderToLoyalty(createdOrder); } catch (e) { console.warn("syncOrderToLoyalty:", e.message); }
  return createdOrder;
}

async function updateOrderTransactional(orderId, updates) {
  await initDB();
  const client = await pool.connect();
  let updatedOrder = null;
  try {
    await client.query("BEGIN");
    const { rows: existingRows } = await client.query(
      `SELECT id, customer_name AS "customerName", phone, email, items, address,
              shipping_price::float AS "shippingPrice", discount::float AS discount,
              payment_status AS "paymentStatus", delivery_status AS "deliveryStatus",
              created_by AS "createdBy", created_at AS "createdAt"
       FROM orders WHERE id = $1 FOR UPDATE`,
      [orderId]
    );
    if (!existingRows[0]) {
      const err = new Error("order not found");
      err.statusCode = 404;
      throw err;
    }
    const existing = existingRows[0];

    if (updates.items !== undefined) {
      const oldItems = Array.isArray(existing.items) ? existing.items : [];
      const newItems = updates.items;
      const deltaByStockId = new Map();
      for (const it of oldItems) {
        const sid = String((it && (it.stockId || it.id)) || "").trim();
        const qty = Number(it && (it.qty ?? it.quantity)) || 0;
        if (sid && qty > 0) deltaByStockId.set(sid, (deltaByStockId.get(sid) || 0) - qty);
      }
      for (const it of newItems) {
        const sid = String((it && (it.stockId || it.id)) || "").trim();
        const qty = Number(it && (it.qty ?? it.quantity));
        if (!Number.isInteger(qty) || qty <= 0) {
          const err = new Error("Each order item must have a positive integer quantity.");
          err.statusCode = 400;
          throw err;
        }
        if (sid) deltaByStockId.set(sid, (deltaByStockId.get(sid) || 0) + qty);
      }
      for (const sid of [...deltaByStockId.keys()].sort()) {
        const delta = deltaByStockId.get(sid);
        if (delta === 0) continue;
        const { rows: sRows } = await client.query(
          `SELECT id, item_name AS "itemName", quantity FROM stock WHERE id = $1 FOR UPDATE`,
          [sid]
        );
        if (!sRows[0]) {
          const err = new Error(`Stock item "${sid}" does not exist.`);
          err.statusCode = 400;
          throw err;
        }
        if (delta > 0 && Number(sRows[0].quantity) < delta) {
          const err = new Error(`Insufficient stock for "${sRows[0].itemName}" (available: ${sRows[0].quantity}, additional needed: ${delta}).`);
          err.statusCode = 409;
          throw err;
        }
        await client.query(`UPDATE stock SET quantity = quantity - $1 WHERE id = $2`, [delta, sid]);
      }
    }

    const nextName = updates.customerName !== undefined ? updates.customerName : existing.customerName;
    const nextPhone = updates.phone !== undefined ? updates.phone : existing.phone;
    const nextEmail = updates.email !== undefined ? updates.email : existing.email;
    const nextItems = updates.items !== undefined ? updates.items : existing.items;
    const nextAddr = updates.address !== undefined ? updates.address : existing.address;
    const nextShip = updates.shippingPrice !== undefined ? updates.shippingPrice : existing.shippingPrice;
    const nextDisc = updates.discount !== undefined ? updates.discount : existing.discount;
    const nextPay = updates.paymentStatus !== undefined ? updates.paymentStatus : existing.paymentStatus;
    const nextDel = updates.deliveryStatus !== undefined ? updates.deliveryStatus : existing.deliveryStatus;

    const { rows: updRows } = await client.query(
      `UPDATE orders
       SET customer_name = $1, phone = $2, email = $3, items = $4::jsonb, address = $5,
           shipping_price = $6, discount = $7, payment_status = $8, delivery_status = $9
       WHERE id = $10
       RETURNING id, customer_name AS "customerName", phone, email, items, address,
                 shipping_price::float AS "shippingPrice", discount::float AS discount,
                 payment_status AS "paymentStatus", delivery_status AS "deliveryStatus",
                 created_by AS "createdBy", created_at AS "createdAt"`,
      [nextName, nextPhone, nextEmail, JSON.stringify(nextItems), nextAddr, nextShip, nextDisc, nextPay, nextDel, orderId]
    );
    updatedOrder = updRows[0];
    await client.query("COMMIT");
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }

  try { await syncOrderRevenue(updatedOrder); } catch (e) { console.warn("syncOrderRevenue:", e.message); }
  try { await syncOrderToLoyalty(updatedOrder); } catch (e) { console.warn("syncOrderToLoyalty:", e.message); }
  return updatedOrder;
}

module.exports = {
  // db pool & TLS helper
  pool, buildSslConfig,
  // bootstrap
  getBootstrapData,
  // users
  getUsers, getUserByUsername, getUserById, countUsers,
  insertUser, updateUserPassword, deleteUser,
  // personal capital (injected funds)
  getPersonalCapital, insertPersonalCapital, deletePersonalCapital,
  // expenses (personal)
  getExpenses, insertExpense, deleteExpense,
  // brand expenses (company money)
  getBrandExpenses, insertBrandExpense, deleteBrandExpense,
  // revenue
  getRevenue, insertRevenue, updateRevenue, deleteRevenue, syncOrderRevenue, syncAllPaidOrdersToRevenue,
  // stock
  getStock, insertStockItem, updateStockItem, deleteStockItem, bulkRestock,
  // orders
  getOrders, getOrderById, getNextOrderId, insertOrder, updateOrder, deleteOrder, deductStockForOrder, reconcileStockForOrder,
  createManualOrderTransactional, updateOrderTransactional,
  // customers
  getCustomers, getCustomerByEmail, getCustomerById, setCustomerPhoneVerified, insertCustomer, deleteCustomer,
  // stores & physical shop stock
  getStores, getStoreById, insertStore, updateStore, deleteStore,
  getStoreStock, insertStoreStockItem, updateStoreStockItem, deleteStoreStockItem,
  // loyalty cards
  normalizeLoyaltyPhone, getLoyaltyCards, getLoyaltyCardById, getLoyaltyCardByPhone, getLoyaltyCardByCode,
  submitLoyaltyPurchase, updateLoyaltyCard, adjustLoyaltyStamps, redeemLoyaltyReward, deleteLoyaltyCard,
  syncOrderToLoyalty, syncAllOrdersToLoyalty,
};