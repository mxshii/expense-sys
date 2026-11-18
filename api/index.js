const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const path = require("path");
const db = require("../lib/db");
const { notifyNewOrder } = require("../lib/notifications");

const app = express();
const JWT_SECRET = process.env.JWT_SECRET || "yeetSecretDoNotDeployToTheMoonWithThis";
const CUSTOMER_JWT_SECRET = process.env.CUSTOMER_JWT_SECRET || (JWT_SECRET + "_customer");

// ─── VERCEL REWRITE URL NORMALIZER ───────────────────────────────────────────
// When Vercel rewrites requests to /api/index.js via vercel.json, req.url is set
// to "/api/index.js" instead of the actual requested route (e.g. /api/login).
// We forward the matched path as ?__path=:match* and restore req.url here.
app.use((req, res, next) => {
  let pathVal = req.query.__path;
  const qIdx = req.url.indexOf("?");
  let rawParams = null;

  if (qIdx !== -1) {
    try {
      rawParams = new URLSearchParams(req.url.slice(qIdx + 1));
      if (!pathVal && rawParams.has("__path")) {
        pathVal = rawParams.get("__path");
      }
    } catch {}
  }

  if (typeof pathVal === "string") {
    delete req.query.__path;
    if (rawParams) rawParams.delete("__path");
    const remainingQuery = rawParams ? rawParams.toString() : "";
    const cleanPath = "/" + pathVal.replace(/^\/+/, "");
    req.url = cleanPath + (remainingQuery ? "?" + remainingQuery : "");
    req.originalUrl = req.url;
  }
  next();
});

// ─── CORS: allow all origins for public storefront & APIs ─────────────────────
app.use((req, res, next) => {
  const origin = req.headers.origin || "*";
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Vary", "Origin");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "..", "public")));

const CATEGORIES = ["Ads", "Printing", "Packaging", "Delivery", "Other"];
const BRAND_EXPENSE_CATEGORIES = ["Ads", "Printing", "Packaging", "Delivery", "Operations", "Other"];
const REVENUE_CATEGORIES = ["Stickers", "Posters", "Mail Subscription", "Other"];

// ─── DB SEEDING ───────────────────────────────────────────────────────────────
let seeded = false;
async function ensureFounderSeeded() {
  if (seeded) return;
  const count = await db.countUsers();
  if (count === 0) {
    await db.insertUser({
      id: "u_" + Date.now(),
      username: "founder",
      passwordHash: bcrypt.hashSync("changeme123", 10),
      role: "founder",
    });
  }
  seeded = true;
}

async function withDB(req, res, next) {
  try {
    await ensureFounderSeeded();
    next();
  } catch (err) {
    console.error("DB error:", err.message);
    res.status(500).json({ error: "database error" });
  }
}

function getAdminToken(req) {
  if (req.cookies && req.cookies.token) return req.cookies.token;
  const auth = req.headers.authorization;
  if (auth && typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

function requireLogin(req, res, next) {
  const token = getAdminToken(req);
  if (!token) return res.status(401).json({ error: "not logged in" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "session expired, log in again" });
  }
  return;
}

function _legacy_requireLogin(req, res, next) {
  const token = typeof getAdminToken === "function" ? getAdminToken(req) : req.cookies.token;
  if (!token) return res.status(401).json({ error: "not logged in" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "session expired, log in again" });
  }
}

function requireFounder(req, res, next) {
  if (req.user?.role !== "founder") {
    return res.status(403).json({ error: "founder-only zone" });
  }
  next();
}

function cookieOptions() {
  return {
    httpOnly: true,
    maxAge: 1000 * 60 * 60 * 12,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
  };
}

// ─── HEALTH CHECK & BOOTSTRAP ────────────────────────────────────────────────
app.get("/api/ping", (req, res) => res.json({ ok: true }));

app.get("/api/bootstrap", requireLogin, withDB, async (req, res) => {
  try {
    const data = await db.getBootstrapData();
    res.json(data);
  } catch (err) {
    console.error("Bootstrap error:", err);
    res.status(500).json({ error: "Failed to load data" });
  }
});

// ─── NOTIFICATION SELF-TEST (admin only) ─────────────────────────────────────
// Call from browser: fetch('/api/notify-test', {method:'POST'})
app.post("/api/notify-test", requireLogin, async (req, res) => {
  const testOrder = {
    id: "TEST-" + Date.now(),
    customerName: `${req.user.username} (Self-Test)`,
    phone: "01000000000",
    address: "Admin notification test",
    shippingPrice: 30,
    items: [{ itemName: "Test Item", name: "Test Item", quantity: 1, qty: 1, price: 100 }],
  };
  // Fire SSE to all connected dashboard tabs
  broadcastNewOrder(testOrder);
  // Fire ntfy push
  const ntfy = await notifyNewOrder(testOrder).catch((e) => {
    console.error("[notify-test] ntfy error:", e.message);
    return { ok: false, error: e.message };
  });
  res.json({ ok: true, testOrderId: testOrder.id, ntfy });
});


// ─── PUBLIC STOCK (website shop catalog) ──────────────────────────────────────
app.get("/api/stock/public", withDB, async (req, res) => {
  try {
    // Cache stock at Vercel CDN edge for 60s (reduces Neon DB hits to 1 per min)
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const stock = await db.getStock();
    res.json(stock);
  } catch (e) {
    console.error("public stock error:", e.message);
    res.status(500).json({ error: "could not load stock" });
  }
});

// ─── CUSTOMER AUTH (website customer accounts) ────────────────────────────────
app.post("/api/customers/register", withDB, async (req, res) => {
  const { name, email, password, phone, address } = req.body;
  if (!name || !email || !password)
    return res.status(400).json({ error: "name, email and password are required" });
  if (String(password).length < 6)
    return res.status(400).json({ error: "password must be at least 6 characters" });

  try {
    const existing = await db.getCustomerByEmail(email.trim());
    if (existing) {
      return res.status(400).json({ error: "an account with this email already exists" });
    }
    const id = "cust_" + Date.now();
    const hash = bcrypt.hashSync(password, 10);
    const customer = await db.insertCustomer({
      id,
      name: name.trim(),
      email: email.trim(),
      phone: phone?.trim() || null,
      address: address?.trim() || null,
      passwordHash: hash,
    });
    const token = jwt.sign(
      { id: customer.id, email: customer.email, name: customer.name },
      CUSTOMER_JWT_SECRET,
      { expiresIn: "30d" }
    );
    res.json({ ok: true, customer, token });
  } catch (e) {
    console.error("register error:", e.message);
    res.status(500).json({ error: "registration failed" });
  }
});

app.post("/api/customers/login", withDB, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ error: "email and password are required" });

  try {
    const customer = await db.getCustomerByEmail(email.trim());
    if (!customer || !bcrypt.compareSync(password, customer.password_hash)) {
      return res.status(401).json({ error: "wrong email or password" });
    }
    const token = jwt.sign(
      { id: customer.id, email: customer.email, name: customer.name },
      CUSTOMER_JWT_SECRET,
      { expiresIn: "30d" }
    );
    res.json({
      ok: true,
      customer: {
        id: customer.id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        address: customer.address,
      },
      token,
    });
  } catch (e) {
    console.error("login error:", e.message);
    res.status(500).json({ error: "login failed" });
  }
});

app.get("/api/customers/orders", withDB, async (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.replace("Bearer ", "").trim();
  if (!token) return res.status(401).json({ error: "not logged in" });
  try {
    const payload = jwt.verify(token, CUSTOMER_JWT_SECRET);
    const orders = await db.getOrders();
    const mine = orders.filter(
      (o) => o.email && o.email.toLowerCase() === payload.email.toLowerCase()
    );
    res.json(mine);
  } catch {
    res.status(401).json({ error: "session expired" });
  }
});

// Customer self-delete account
app.delete("/api/customers/me", withDB, async (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.replace("Bearer ", "").trim();
  if (!token) return res.status(401).json({ error: "not authenticated" });
  try {
    const payload = jwt.verify(token, CUSTOMER_JWT_SECRET);
    await db.deleteCustomer(payload.id);
    res.json({ ok: true });
  } catch (e) {
    if (e.name === "JsonWebTokenError" || e.name === "TokenExpiredError") {
      return res.status(401).json({ error: "session expired" });
    }
    console.error("self-delete error:", e.message);
    res.status(500).json({ error: "could not delete account" });
  }
});

// ─── WEBSITE CUSTOMERS MANAGEMENT (admin / founder only) ──────────────────────
app.get("/api/customers", requireLogin, requireFounder, withDB, async (req, res) => {
  try {
    const rows = await db.getCustomers();
    res.json(rows);
  } catch (e) {
    console.error("list customers error:", e.message);
    res.status(500).json({ error: "could not load customers" });
  }
});

app.delete("/api/customers/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  try {
    await db.deleteCustomer(req.params.id);
    res.json({ ok: true });
  } catch (e) {
    console.error("delete customer error:", e.message);
    res.status(500).json({ error: "could not delete customer" });
  }
});

// ─── ADMIN AUTH (staff / founder login to dashboard) ──────────────────────────
app.get("/api/me", (req, res) => {
  const token = req.cookies.token;
  if (!token) return res.json({ user: null });
  try {
    res.json({ user: jwt.verify(token, JWT_SECRET) });
  } catch {
    res.json({ user: null });
  }
});

app.post("/api/logout", (req, res) => {
  res.clearCookie("token");
  res.json({ ok: true });
});

app.post("/api/login", withDB, async (req, res) => {
  const { username, password } = req.body;
  const user = await db.getUserByUsername(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "wrong username or password" });
  }
  const payload = { id: user.id, username: user.username, role: user.role };
  const token = jwt.sign(payload, JWT_SECRET, { expiresIn: "12h" });
  res.cookie("token", token, cookieOptions());
  res.json({ user: payload, token });
});

app.post("/api/change-password", requireLogin, withDB, async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  if (!oldPassword || !newPassword)
    return res.status(400).json({ error: "need both old and new password" });
  if (newPassword.length < 6)
    return res.status(400).json({ error: "new password must be 6+ characters" });
  const user = await db.getUserById(req.user.id);
  if (!bcrypt.compareSync(oldPassword, user.password_hash)) {
    return res.status(401).json({ error: "old password is wrong" });
  }
  await db.updateUserPassword(user.id, bcrypt.hashSync(newPassword, 10));
  res.json({ ok: true });
});

// ─── USERS (staff / team management) ──────────────────────────────────────────
app.get("/api/users", requireLogin, requireFounder, withDB, async (req, res) => {
  res.json(await db.getUsers());
});

app.post("/api/users", requireLogin, requireFounder, withDB, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: "need a username and password" });
  if (await db.getUserByUsername(username))
    return res.status(400).json({ error: "that username is already taken" });
  const newUser = {
    id: "u_" + Date.now(),
    username,
    passwordHash: bcrypt.hashSync(password, 10),
    role: "staff",
  };
  await db.insertUser(newUser);
  res.json({ id: newUser.id, username: newUser.username, role: newUser.role });
});

app.delete("/api/users/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  const target = await db.getUserById(req.params.id);
  if (!target) return res.status(404).json({ error: "user not found" });
  if (target.role === "founder") return res.status(400).json({ error: "cannot delete the founder account" });
  await db.deleteUser(req.params.id);
  res.json({ ok: true });
});

// ─── EXPENSES ─────────────────────────────────────────────────────────────────
app.get("/api/expenses", requireLogin, withDB, async (req, res) => {
  res.json(await db.getExpenses());
});

app.post("/api/expenses", requireLogin, withDB, async (req, res) => {
  const { category, description, amount, note } = req.body;
  if (!category || !CATEGORIES.includes(category))
    return res.status(400).json({ error: "pick a valid category" });
  if (!description || !description.trim())
    return res.status(400).json({ error: "description is required" });
  if (!amount || isNaN(Number(amount)) || Number(amount) <= 0)
    return res.status(400).json({ error: "enter a valid amount" });
  const expense = await db.insertExpense({
    id: "exp_" + Date.now(),
    category,
    description: description.trim(),
    amount: Number(amount),
    note: note?.trim() || null,
    loggedBy: req.user.username,
  });
  res.json(expense);
});

app.delete("/api/expenses/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  await db.deleteExpense(req.params.id);
  res.json({ ok: true });
});

// ─── PERSONAL CAPITAL (Funds Injected) ────────────────────────────────────────
app.get("/api/capital", requireLogin, withDB, async (req, res) => {
  res.json(await db.getPersonalCapital());
});

app.post("/api/capital", requireLogin, withDB, async (req, res) => {
  const { description, amount, note } = req.body;
  if (!description || !description.trim())
    return res.status(400).json({ error: "description or source of capital is required" });
  if (!amount || isNaN(Number(amount)) || Number(amount) <= 0)
    return res.status(400).json({ error: "enter a valid amount" });
  const capital = await db.insertPersonalCapital({
    id: "cap_" + Date.now(),
    description: description.trim(),
    amount: Number(amount),
    note: note?.trim() || null,
    loggedBy: req.user.username,
  });
  res.json(capital);
});

app.delete("/api/capital/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  await db.deletePersonalCapital(req.params.id);
  res.json({ ok: true });
});

// ─── BRAND EXPENSES (Company Own Money) ───────────────────────────────────────
app.get("/api/brand-expenses", requireLogin, withDB, async (req, res) => {
  res.json(await db.getBrandExpenses());
});

app.post("/api/brand-expenses", requireLogin, withDB, async (req, res) => {
  const { category, description, amount, note } = req.body;
  if (!category || !BRAND_EXPENSE_CATEGORIES.includes(category))
    return res.status(400).json({ error: "pick a valid category" });
  if (!description || !description.trim())
    return res.status(400).json({ error: "description is required" });
  if (!amount || isNaN(Number(amount)) || Number(amount) <= 0)
    return res.status(400).json({ error: "enter a valid amount" });
  const expense = await db.insertBrandExpense({
    id: "bexp_" + Date.now(),
    category,
    description: description.trim(),
    amount: Number(amount),
    note: note?.trim() || null,
    loggedBy: req.user.username,
  });
  res.json(expense);
});

app.delete("/api/brand-expenses/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  await db.deleteBrandExpense(req.params.id);
  res.json({ ok: true });
});

// ─── REVENUE ──────────────────────────────────────────────────────────────────
app.get("/api/revenue", requireLogin, withDB, async (req, res) => {
  res.json(await db.getRevenue());
});

app.post("/api/revenue", requireLogin, withDB, async (req, res) => {
  const { category, description, amount, note } = req.body;
  if (!category || !REVENUE_CATEGORIES.includes(category))
    return res.status(400).json({ error: "pick a valid revenue category" });
  if (!description || !description.trim())
    return res.status(400).json({ error: "description is required" });
  if (!amount || isNaN(Number(amount)) || Number(amount) <= 0)
    return res.status(400).json({ error: "enter a valid amount" });
  const revenue = await db.insertRevenue({
    id: "rev_" + Date.now(),
    category,
    description: description.trim(),
    amount: Number(amount),
    note: note?.trim() || null,
    collectedBy: req.user.username,
  });
  res.json(revenue);
});

app.delete("/api/revenue/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  await db.deleteRevenue(req.params.id);
  res.json({ ok: true });
});

// Founder quick revenue total adjustment (e.g. for lost cash, discrepancies)
app.post("/api/revenue/adjust", requireLogin, requireFounder, withDB, async (req, res) => {
  const { newTotal, note } = req.body;
  if (newTotal === undefined || isNaN(Number(newTotal))) {
    return res.status(400).json({ error: "Please enter a valid total amount" });
  }
  const revList = await db.getRevenue();
  const currentTotal = revList.reduce((s, r) => s + Number(r.amount || 0), 0);
  const target = Number(newTotal);
  const diff = Math.round((target - currentTotal) * 100) / 100;
  if (Math.abs(diff) < 0.01) {
    return res.json({ ok: true, message: "Total is already matching", newTotal: target });
  }

  const desc = (note && note.trim())
    ? `Cash Adjustment: ${note.trim()}`
    : (diff < 0 ? "Cash Adjustment (Lost Cash / Deficit)" : "Cash Adjustment (Surplus / Correction)");

  const adj = await db.insertRevenue({
    id: "rev_adj_" + Date.now(),
    category: "Other",
    description: desc,
    amount: diff,
    note: `Adjusted total revenue from ${currentTotal.toFixed(2)} EGP to ${target.toFixed(2)} EGP`,
    collectedBy: req.user.username,
  });

  res.json({ ok: true, adjustment: adj, previousTotal: currentTotal, newTotal: target });
});

app.put("/api/revenue/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  const { category, description, amount, note } = req.body;
  const updated = await db.updateRevenue(req.params.id, {
    category,
    description: description ? description.trim() : undefined,
    amount: amount !== undefined ? Number(amount) : undefined,
    note: note !== undefined ? (note ? note.trim() : null) : undefined,
  });
  if (!updated) return res.status(404).json({ error: "Revenue record not found" });
  res.json(updated);
});

// ─── STOCK ────────────────────────────────────────────────────────────────────
app.get("/api/stock", requireLogin, withDB, async (req, res) => {
  res.json(await db.getStock());
});

app.post("/api/stock", requireLogin, withDB, async (req, res) => {
  const { itemName, quantity, price, sku } = req.body;
  if (!itemName) return res.status(400).json({ error: "item needs a name" });
  const stockId = "stk_" + Date.now();
  const finalSku = (sku && String(sku).trim())
    ? String(sku).trim().toUpperCase()
    : "STK-" + stockId.slice(-6);
  const item = await db.insertStockItem({
    id: stockId,
    itemName: itemName.trim(),
    quantity: Number(quantity) || 0,
    price: Number(price) || 0,
    sku: finalSku,
  });
  res.json(item);
});

app.put("/api/stock/:id", requireLogin, withDB, async (req, res) => {
  const { itemName, quantity, price, sku } = req.body;
  const updates = req.user.role === "founder"
    ? {
        itemName: itemName !== undefined ? itemName.trim() : undefined,
        quantity: quantity !== undefined ? Number(quantity) : undefined,
        price: price !== undefined ? Number(price) : undefined,
        sku: sku !== undefined ? (String(sku).trim().toUpperCase() || null) : undefined,
      }
    : { quantity: quantity !== undefined ? Number(quantity) : undefined };
  const item = await db.updateStockItem(req.params.id, updates);
  if (!item) return res.status(404).json({ error: "stock item not found" });
  res.json(item);
});

app.post("/api/stock/restock-all", requireLogin, withDB, async (req, res) => {
  try {
    const { mode = "set", quantity = 50, scope = "all", onlyNeedingRestock = false, threshold = 5 } = req.body;
    const numQty = Math.max(0, parseInt(quantity, 10) || 0);
    const updated = await db.bulkRestock({
      mode,
      quantity: numQty,
      scope,
      onlyNeedingRestock: Boolean(onlyNeedingRestock),
      threshold: Number(threshold) || 5,
    });
    res.json({ ok: true, updatedCount: updated.length, items: updated });
  } catch (err) {
    console.error("bulk restock error:", err.message);
    res.status(500).json({ error: "could not restock products" });
  }
});

app.post("/api/stock/scan", requireLogin, withDB, async (req, res) => {
  const { code, mode = "decrement", qty = 1 } = req.body;
  if (!code || !String(code).trim()) {
    return res.status(400).json({ error: "No barcode or SKU code provided" });
  }
  const rawCode = String(code).trim();
  const allStock = await db.getStock();
  const item = allStock.find((s) => {
    const sSku = (s.sku || "").trim().toUpperCase();
    const sId = (s.id || "").trim().toLowerCase();
    const target = rawCode.toUpperCase();
    return sSku === target || sId === rawCode.toLowerCase();
  });
  if (!item) {
    return res.status(404).json({
      error: `No stock item found matching barcode "${rawCode}"`,
      code: rawCode,
    });
  }
  const delta = Math.max(1, Number(qty) || 1);
  const previousQuantity = Number(item.quantity) || 0;
  let newQuantity = previousQuantity;
  if (mode === "decrement") {
    newQuantity = Math.max(0, previousQuantity - delta);
  } else if (mode === "increment") {
    newQuantity = previousQuantity + delta;
  }
  let updatedItem = item;
  if (mode !== "lookup") {
    updatedItem = await db.updateStockItem(item.id, { quantity: newQuantity });
  }
  res.json({
    ok: true,
    action: mode,
    delta,
    previousQuantity,
    newQuantity: updatedItem ? updatedItem.quantity : newQuantity,
    item: updatedItem || item,
    code: rawCode,
    scannedAt: new Date().toISOString(),
  });
});

app.delete("/api/stock/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  await db.deleteStockItem(req.params.id);
  res.json({ ok: true });
});

// ─── PHYSICAL STORES & CONSIGNED STOCK ────────────────────────────────────────
app.get("/api/stores", requireLogin, withDB, async (req, res) => {
  try {
    const stores = await db.getStores();
    res.json(stores);
  } catch (err) {
    console.error("get stores error:", err.message);
    res.status(500).json({ error: "could not load stores" });
  }
});

app.get("/api/stores/:id", requireLogin, withDB, async (req, res) => {
  try {
    const store = await db.getStoreById(req.params.id);
    if (!store) return res.status(404).json({ error: "store not found" });
    res.json(store);
  } catch (err) {
    console.error("get store by id error:", err.message);
    res.status(500).json({ error: "could not load store details" });
  }
});

app.post("/api/stores", requireLogin, withDB, async (req, res) => {
  try {
    const { name, location, contact, notes } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: "store name is required" });
    }
    const store = await db.insertStore({ name, location, contact, notes });
    res.json(store);
  } catch (err) {
    console.error("create store error:", err.message);
    res.status(500).json({ error: "could not create store" });
  }
});

app.put("/api/stores/:id", requireLogin, withDB, async (req, res) => {
  try {
    const { name, location, contact, notes } = req.body;
    const updated = await db.updateStore(req.params.id, { name, location, contact, notes });
    if (!updated) return res.status(404).json({ error: "store not found" });
    res.json(updated);
  } catch (err) {
    console.error("update store error:", err.message);
    res.status(500).json({ error: "could not update store" });
  }
});

app.delete("/api/stores/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  try {
    await db.deleteStore(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error("delete store error:", err.message);
    res.status(500).json({ error: "could not delete store" });
  }
});

// Store stock items
app.get("/api/stores/:id/items", requireLogin, withDB, async (req, res) => {
  try {
    const items = await db.getStoreStock(req.params.id);
    res.json(items);
  } catch (err) {
    console.error("get store items error:", err.message);
    res.status(500).json({ error: "could not load store items" });
  }
});

app.post("/api/stores/:id/items", requireLogin, withDB, async (req, res) => {
  try {
    const { itemName, sku, quantity, price, notes } = req.body;
    if (!itemName || !itemName.trim()) {
      return res.status(400).json({ error: "product name is required" });
    }
    const store = await db.getStoreById(req.params.id);
    if (!store) return res.status(404).json({ error: "store not found" });

    const item = await db.insertStoreStockItem({
      storeId: req.params.id,
      itemName,
      sku,
      quantity: Number(quantity) || 0,
      price: Number(price) || 0,
      notes,
    });
    res.json(item);
  } catch (err) {
    console.error("add store item error:", err.message);
    res.status(500).json({ error: "could not add item to store" });
  }
});

app.put("/api/stores/:storeId/items/:itemId", requireLogin, withDB, async (req, res) => {
  try {
    const { itemName, sku, quantity, price, notes } = req.body;
    const item = await db.updateStoreStockItem(req.params.itemId, {
      itemName,
      sku,
      quantity: quantity !== undefined ? Number(quantity) : undefined,
      price: price !== undefined ? Number(price) : undefined,
      notes,
    });
    if (!item) return res.status(404).json({ error: "store item not found" });
    res.json(item);
  } catch (err) {
    console.error("update store item error:", err.message);
    res.status(500).json({ error: "could not update store item" });
  }
});

app.delete("/api/stores/:storeId/items/:itemId", requireLogin, withDB, async (req, res) => {
  try {
    await db.deleteStoreStockItem(req.params.itemId);
    res.json({ ok: true });
  } catch (err) {
    console.error("delete store item error:", err.message);
    res.status(500).json({ error: "could not delete store item" });
  }
});

// ─── ORDERS ───────────────────────────────────────────────────────────────────

// ─── REALTIME ORDER BROADCASTER (SSE for instant PC/Laptop alerts) ───────────
const orderClients = new Set();

function broadcastNewOrder(order) {
  if (!order || orderClients.size === 0) return;
  const payload = `data: ${JSON.stringify(order)}\n\n`;
  for (const client of orderClients) {
    try {
      client.res.write(payload);
    } catch {
      orderClients.delete(client);
    }
  }
}

// PUBLIC: Storefront order submission (no login required)
app.post("/api/orders/storefront", withDB, async (req, res) => {
  const { customerName, phone, email, items, address, shippingPrice, note, paymentMethod, discount, promoCode } = req.body;
  if (!customerName || !address)
    return res.status(400).json({ error: "name and address are required" });
  if (!phone)
    return res.status(400).json({ error: "phone number is required" });
  if (!items || items.length === 0)
    return res.status(400).json({ error: "at least one item is required" });

  const orderId = await db.getNextOrderId();

  const noteParts = [address];
  if (paymentMethod) noteParts.push("[Payment: " + paymentMethod + "]");
  if (promoCode) noteParts.push("[Promo: " + promoCode + "]");
  if (discount && Number(discount) > 0) noteParts.push("[Discount: -" + Number(discount) + " EGP]");
  if (note) noteParts.push("[Note: " + note + "]");

  await db.deductStockForOrder(items);

  const order = await db.insertOrder({
    id: orderId,
    customerName: customerName.trim(),
    phone: phone.trim(),
    email: email ? email.trim() : null,
    items,
    address: noteParts.join(" — "),
    shippingPrice: Number(shippingPrice) || 0,
    discount: Math.max(0, Number(discount) || 0),
    paymentStatus: "unpaid",
    deliveryStatus: "processing",
    createdBy: "storefront",
  });
  broadcastNewOrder(order);
  await notifyNewOrder(order).catch((e) => console.error("[storefront] ntfy err:", e.message));
  res.json({ ok: true, id: order.id });
});

app.get("/api/orders/stream", requireLogin, (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
  });
  res.write(": connected\n\n");

  const client = { res, id: Date.now() };
  orderClients.add(client);

  const heartbeat = setInterval(() => {
    try {
      res.write(": keepalive\n\n");
    } catch {
      clearInterval(heartbeat);
      orderClients.delete(client);
    }
  }, 20000);

  req.on("close", () => {
    clearInterval(heartbeat);
    orderClients.delete(client);
  });
});

app.get("/api/orders", requireLogin, withDB, async (req, res) => {
  res.json(await db.getOrders());
});

app.get("/api/orders/next-id", requireLogin, withDB, async (req, res) => {
  const nextId = await db.getNextOrderId();
  res.json({ nextId });
});

app.post("/api/orders", requireLogin, withDB, async (req, res) => {
  const { id, customerName, phone, email, items, address, paymentStatus, deliveryStatus, shippingPrice, discount } = req.body;
  if (!customerName || !address)
    return res.status(400).json({ error: "name and address are required" });
  if (!phone)
    return res.status(400).json({ error: "phone number is required" });
  if (!items || items.length === 0)
    return res.status(400).json({ error: "pick at least one item from stock" });

  let orderId = id ? String(id).trim() : "";
  if (orderId) {
    const existing = await db.getOrderById(orderId);
    if (existing) {
      return res.status(400).json({ error: `Order ID "${orderId}" already exists. Pick another ID.` });
    }
  } else {
    orderId = await db.getNextOrderId();
  }

  await db.deductStockForOrder(items);

  const order = await db.insertOrder({
    id: orderId,
    customerName,
    phone,
    email: email || null,
    items,
    address,
    shippingPrice: Number(shippingPrice) || 0,
    discount: Math.max(0, Number(discount) || 0),
    paymentStatus: paymentStatus || "unpaid",
    deliveryStatus: deliveryStatus || "processing",
    createdBy: req.user.username,
  });
  broadcastNewOrder(order);
  await notifyNewOrder(order).catch((e) => console.error("[orders] ntfy err:", e.message));
  res.json(order);
});

app.put("/api/orders/:id", requireLogin, withDB, async (req, res) => {
  const { customerName, phone, email, items, address, shippingPrice, paymentStatus, deliveryStatus, discount } = req.body;
  const existing = await db.getOrderById(req.params.id);
  if (!existing) return res.status(404).json({ error: "order not found" });

  if (customerName !== undefined && !customerName.trim()) {
    return res.status(400).json({ error: "customer name cannot be empty" });
  }
  if (phone !== undefined && !phone.trim()) {
    return res.status(400).json({ error: "phone number cannot be empty" });
  }
  if (address !== undefined && !address.trim()) {
    return res.status(400).json({ error: "address cannot be empty" });
  }
  if (items !== undefined) {
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "order must contain at least one item" });
    }
    const oldItems = Array.isArray(existing.items)
      ? existing.items
      : (typeof existing.items === "string" ? JSON.parse(existing.items || "[]") : []);
    await db.reconcileStockForOrder(oldItems, items);
  }

  const updates = {};
  if (customerName !== undefined) updates.customerName = customerName.trim();
  if (phone !== undefined) updates.phone = phone.trim();
  if (email !== undefined) updates.email = email ? email.trim() : null;
  if (items !== undefined) updates.items = items;
  if (address !== undefined) updates.address = address.trim();
  if (shippingPrice !== undefined) updates.shippingPrice = Number(shippingPrice) || 0;
  if (discount !== undefined) updates.discount = Math.max(0, Number(discount) || 0);
  if (paymentStatus !== undefined) updates.paymentStatus = paymentStatus;
  if (deliveryStatus !== undefined) updates.deliveryStatus = deliveryStatus;

  const order = await db.updateOrder(req.params.id, updates);
  res.json(order);
});

app.delete("/api/orders/:id", requireLogin, requireFounder, withDB, async (req, res) => {
  await db.deleteOrder(req.params.id);
  res.json({ ok: true });
});

// ─── LOYALTY CARDS (5 Purchases = 1 Free Sticker Sheet) ──────────────────────

// Public lookup by phone or reward code (for hidden QR page)
app.get("/api/loyalty/public", withDB, async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    try { await db.syncAllOrdersToLoyalty(); } catch (_) {}
    const { phone, code } = req.query;
    if (phone) {
      const cleanPhone = db.normalizeLoyaltyPhone(phone);
      const card = await db.getLoyaltyCardByPhone(cleanPhone);
      if (!card) {
        return res.json({
          ok: true,
          isEmpty: true,
          card: {
            customerName: "",
            phone: cleanPhone,
            stamps: 0,
            totalPurchases: 0,
            rewardsRedeemed: 0,
            rewardType: "stock",
            rewardChoice: "",
            rewardCode: "LYL-NEW",
            history: [],
          },
        });
      }
      return res.json({ ok: true, card });
    }
    if (code) {
      const card = await db.getLoyaltyCardByCode(code);
      if (!card) return res.status(404).json({ error: "No loyalty card found with this reward code." });
      return res.json({ ok: true, card });
    }
    res.status(400).json({ error: "Phone number or reward code is required" });
  } catch (err) {
    console.error("public loyalty lookup error:", err.message);
    res.status(500).json({ error: "Could not look up loyalty card" });
  }
});

// Public QR form submission (customer claims their 3/3 Free Sticker Sheet choice)
app.post("/api/loyalty/public", withDB, async (req, res) => {
  try {
    try { await db.syncAllOrdersToLoyalty(); } catch (_) {}
    const body = req.body || {};
    if (body.action === "claim_reward" || body.action === "update_preference") {
      const existing = await db.getLoyaltyCardByPhone(body.phone);
      if (!existing) return res.status(404).json({ error: "No orders found for this phone number yet." });
      if (existing.stamps < 3) {
        return res.status(400).json({ error: `You currently have ${existing.stamps}/3 purchases. Reach 3 purchases to choose your Free Sticker Sheet!` });
      }
      const updated = await db.updateLoyaltyCard(existing.id, {
        customerName: body.customerName || existing.customerName,
        instagram: body.instagram !== undefined ? body.instagram : existing.instagram,
        email: body.email !== undefined ? body.email : existing.email,
        rewardType: body.rewardType,
        rewardChoice: body.rewardChoice,
        notes: body.note !== undefined ? body.note : existing.notes,
      });
      return res.json({ ok: true, card: updated, rewardUnlocked: updated.stamps >= 3 });
    }

    const customerName = String(body.customerName || body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const orderRef = String(body.orderRef || body.orderId || body.itemBought || "").trim();
    if (!customerName) return res.status(400).json({ error: "Please enter your full name." });
    if (!phone || phone.replace(/\D+/g, "").length < 8) {
      return res.status(400).json({ error: "Please enter a valid phone number." });
    }
    if (!orderRef) {
      return res.status(400).json({ error: "Please enter your Order # or what you purchased." });
    }

    const { card, isNew } = await db.submitLoyaltyPurchase({
      customerName,
      phone,
      email: body.email,
      instagram: body.instagram,
      orderRef,
      rewardType: body.rewardType,
      rewardChoice: body.rewardChoice,
      note: body.note || body.notes,
      by: "customer_qr",
    });

    res.json({
      ok: true,
      isNew,
      rewardUnlocked: card.stamps >= 3,
      card,
    });
  } catch (err) {
    if (err.alreadyStamped) {
      return res.status(400).json({
        error: err.message,
        alreadyStamped: true,
        card: err.card,
      });
    }
    console.error("public loyalty submit error:", err.message);
    res.status(500).json({ error: err.message || "Could not submit loyalty card" });
  }
});

// Admin: list all loyalty cards
app.get("/api/loyalty", requireLogin, withDB, async (req, res) => {
  try {
    const cards = await db.getLoyaltyCards();
    res.json(cards);
  } catch (err) {
    console.error("get loyalty cards error:", err.message);
    res.status(500).json({ error: "Could not load loyalty cards" });
  }
});

// Admin: force sync / import all existing orders into loyalty cards
app.post("/api/loyalty/sync-orders", requireLogin, withDB, async (req, res) => {
  try {
    const syncedOrdersCount = await db.syncAllOrdersToLoyalty();
    const cards = await db.getLoyaltyCards();
    res.json({ ok: true, syncedOrdersCount, totalCards: cards.length, cards });
  } catch (err) {
    console.error("sync orders to loyalty error:", err.message);
    res.status(500).json({ error: "Could not sync orders to loyalty cards" });
  }
});

// Admin: create a card or add purchase stamp manually
app.post("/api/loyalty", requireLogin, withDB, async (req, res) => {
  try {
    const { customerName, phone, email, instagram, orderRef, rewardType, rewardChoice, note, stampsToAdd } = req.body || {};
    if (!customerName || !String(customerName).trim()) {
      return res.status(400).json({ error: "Customer name is required" });
    }
    if (!phone || String(phone).replace(/\D+/g, "").length < 8) {
      return res.status(400).json({ error: "Valid phone number is required" });
    }
    const { card, isNew } = await db.submitLoyaltyPurchase({
      customerName,
      phone,
      email,
      instagram,
      orderRef: orderRef || "Manual Admin Stamp",
      rewardType,
      rewardChoice,
      note,
      stampsToAdd: Number(stampsToAdd) || 1,
      allowDuplicateOrderRef: true,
      by: req.user?.username || "admin",
    });
    res.json({ ok: true, isNew, card });
  } catch (err) {
    console.error("admin add loyalty error:", err.message);
    res.status(500).json({ error: err.message || "Could not save loyalty card" });
  }
});

// Admin: edit loyalty card details
app.put("/api/loyalty/:id", requireLogin, withDB, async (req, res) => {
  try {
    const updated = await db.updateLoyaltyCard(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ error: "Loyalty card not found" });
    res.json(updated);
  } catch (err) {
    console.error("update loyalty card error:", err.message);
    res.status(500).json({ error: err.message || "Could not update loyalty card" });
  }
});

// Admin: quick +1 / -1 stamp adjustment
app.post("/api/loyalty/:id/stamp", requireLogin, withDB, async (req, res) => {
  try {
    const { delta = 1, orderRef = "", note = "" } = req.body || {};
    const updated = await db.adjustLoyaltyStamps(req.params.id, {
      delta: Number(delta) || 1,
      orderRef,
      note,
      by: req.user?.username || "admin",
    });
    if (!updated) return res.status(404).json({ error: "Loyalty card not found" });
    res.json(updated);
  } catch (err) {
    console.error("adjust loyalty stamp error:", err.message);
    res.status(500).json({ error: "Could not adjust stamps" });
  }
});

// Admin: redeem 1 Free Sticker Sheet (deducts 5 stamps & increments rewardsRedeemed)
app.post("/api/loyalty/:id/redeem", requireLogin, withDB, async (req, res) => {
  try {
    const { rewardType, rewardChoice, stockId, deductStock, note } = req.body || {};
    const updated = await db.redeemLoyaltyReward(req.params.id, {
      rewardType,
      rewardChoice,
      stockId,
      deductStock: Boolean(deductStock),
      note,
      by: req.user?.username || "admin",
    });
    if (!updated) return res.status(404).json({ error: "Loyalty card not found" });
    res.json(updated);
  } catch (err) {
    console.error("redeem loyalty reward error:", err.message);
    res.status(500).json({ error: "Could not redeem reward" });
  }
});

// Admin: delete loyalty card
app.delete("/api/loyalty/:id", requireLogin, withDB, async (req, res) => {
  try {
    await db.deleteLoyaltyCard(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error("delete loyalty card error:", err.message);
    res.status(500).json({ error: "Could not delete loyalty card" });
  }
});

// ─── SPA FALLBACK ─────────────────────────────────────────────────────────────
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

module.exports = app;