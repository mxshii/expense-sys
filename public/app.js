let me = null;
let allExpenses = [];
let allCapital = [];
let allBrandExpenses = [];
let allOrders   = [];
let allCustomers = [];
let allStores   = [];
let allLoyaltyCards = [];
let activeFilter = "all";
let activeBrandFilter = "all";

const $ = (sel) => document.querySelector(sel);

/* ─── SIDEBAR ──────────────────────────────────────────────────── */
(function initSidebar() {
  const sidebar  = document.querySelector(".sidebar");
  const backdrop = document.getElementById("sidebarBackdrop");
  const isMobile = () => window.innerWidth <= 768;

  function openMobile() {
    sidebar.classList.add("mobile-open");
    backdrop.classList.add("active");
    document.body.style.overflow = "hidden";
  }
  function closeMobile() {
    sidebar.classList.remove("mobile-open");
    backdrop.classList.remove("active");
    document.body.style.overflow = "";
  }
  function toggleDesktop() {
    const collapsed = sidebar.classList.toggle("collapsed");
    localStorage.setItem("sidebarCollapsed", collapsed);
  }

  const saved = localStorage.getItem("sidebarCollapsed");
  if (saved === "true" && !isMobile()) sidebar.classList.add("collapsed");

  document.getElementById("sidebarToggle").addEventListener("click", () => {
    if (isMobile()) {
      sidebar.classList.contains("mobile-open") ? closeMobile() : openMobile();
    } else {
      toggleDesktop();
    }
  });

  backdrop.addEventListener("click", closeMobile);

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => { if (isMobile()) closeMobile(); });
  });

  // Native swipe-to-close for mobile
  let touchStartX = 0;
  sidebar.addEventListener('touchstart', e => { touchStartX = e.changedTouches[0].screenX; }, {passive: true});
  sidebar.addEventListener('touchend', e => {
    if (isMobile() && touchStartX - e.changedTouches[0].screenX > 50) closeMobile();
  }, {passive: true});
  backdrop.addEventListener('touchstart', e => { touchStartX = e.changedTouches[0].screenX; }, {passive: true});
  backdrop.addEventListener('touchend', e => {
    if (isMobile() && touchStartX - e.changedTouches[0].screenX > 50) closeMobile();
  }, {passive: true});

  window.addEventListener("resize", () => {
    if (!isMobile()) {
      closeMobile();
      if (localStorage.getItem("sidebarCollapsed") === "true") {
        sidebar.classList.add("collapsed");
      }
    }
  });
})();

/* ─── API HELPER ───────────────────────────────────────────────── */
async function api(url, method = "GET", body) {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 404) throw new Error("Server route not found — please restart your dev server.");
      throw new Error(data.error || `Server error (${res.status})`);
    }
    return data;
  } catch (err) {
    if (err.name === "TypeError" && err.message === "Failed to fetch") {
      throw new Error("Network connection dropped or server is restarting. Please retry in a moment.");
    }
    throw err;
  }
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

function money(n) {
  return Number(n || 0).toLocaleString("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate12h(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatOrderId(id) {
  if (!id) return "1001";
  const str = String(id).trim();
  if (str.startsWith("ord_")) {
    const suffix = str.slice(4);
    // If it's a long timestamp, shorten it cleanly
    if (suffix.length > 8 && /^\d+$/.test(suffix)) {
      return "ORD-" + suffix.slice(-6);
    }
    return "ORD-" + suffix;
  }
  return str;
}

function formatStockSku(item) {
  if (!item) return "STK-1001";
  if (item.sku && String(item.sku).trim()) {
    return String(item.sku).trim().toUpperCase();
  }
  const idStr = String(item.id || "");
  if (idStr.startsWith("stk_")) {
    return "STK-" + idStr.slice(4).slice(-6);
  }
  return "STK-" + idStr.slice(-6);
}

/* ─── REAL SCANNABLE ISO/IEC 15417 CODE 128 BARCODE GENERATOR ──── */
const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", // 0-9
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132", // 10-19
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", // 20-29
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", // 30-39
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", // 40-49
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", // 50-59
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214", // 60-69
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", // 70-79
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", // 80-89
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141", // 90-99
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112"                                // 100-106 (104=StartB, 106=Stop)
];

function generateCode128BarcodeSVG(rawText, options = {}) {
  const text = String(rawText || "").trim() || "1001";
  const moduleWidth = options.moduleWidth || 2;
  const barHeight   = options.barHeight || 46;
  const showText    = options.showText !== false;
  const displayText = options.displayText || text;
  const fontSize    = options.fontSize || 11.5;
  const quietModules = options.quietModules !== undefined ? options.quietModules : 12; // 12 modules quiet zone

  // Code 128 Character Set B encoding
  const codes = [104]; // Start Code B
  let checkSum = 104;

  for (let i = 0; i < text.length; i++) {
    let charCode = text.charCodeAt(i);
    let val = (charCode >= 32 && charCode <= 126) ? (charCode - 32) : 0;
    codes.push(val);
    checkSum += (i + 1) * val;
  }

  codes.push(checkSum % 103);
  codes.push(106); // Stop pattern

  // Build SVG rects
  let currentX = quietModules * moduleWidth;
  const topY = 2;
  const rects = [];

  for (let c = 0; c < codes.length; c++) {
    const pattern = CODE128_PATTERNS[codes[c]];
    if (!pattern) continue;
    for (let p = 0; p < pattern.length; p++) {
      const width = parseInt(pattern[p], 10) * moduleWidth;
      // Even index in pattern is a black bar, odd is white space
      if (p % 2 === 0) {
        rects.push(`<rect x="${currentX}" y="${topY}" width="${width}" height="${barHeight}" fill="#000000" shape-rendering="crispEdges"/>`);
      }
      currentX += width;
    }
  }

  const totalWidth = currentX + (quietModules * moduleWidth);
  const textY = topY + barHeight + Math.round(fontSize * 1.15);
  const totalHeight = showText ? (textY + 4) : (topY + barHeight + 3);

  const textElement = showText
    ? `<text x="${totalWidth / 2}" y="${textY}" font-family="'SF Mono', 'Courier New', Courier, monospace" font-size="${fontSize}" font-weight="700" fill="#000000" text-anchor="middle" letter-spacing="1.2">${escapeHtml(displayText)}</text>`
    : "";

  const cls = options.className || "receipt-upc-barcode";
  return `<svg viewBox="0 0 ${totalWidth} ${totalHeight}" class="${cls}" style="max-width:100%;height:auto;background:#ffffff;border-radius:2px;"><rect width="${totalWidth}" height="${totalHeight}" fill="#ffffff"/>${rects.join("")}${textElement}</svg>`;
}

// Backward compatibility alias
function generateBarcodeSVG(orderId, barHeight = 46) {
  return generateCode128BarcodeSVG(formatOrderId(orderId), { barHeight, showText: true });
}

/* ─── DARK MODE ────────────────────────────────────────────────── */
function applyDarkMode(dark) {
  document.body.classList.toggle("dark", dark);
  const btn = $("#darkModeToggle");
  if (!btn) return;
  const icon = btn.querySelector("svg");
  if (dark) {
    if (icon) icon.innerHTML = '<path fill-rule="evenodd" d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z" clip-rule="evenodd"/>';
    btn.lastChild.textContent = " Light mode";
    btn.classList.add("active-toggle");
  } else {
    if (icon) icon.innerHTML = '<path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z"/>';
    btn.lastChild.textContent = " Dark mode";
    btn.classList.remove("active-toggle");
  }
}

(function initDark() {
  const saved = localStorage.getItem("darkMode");
  if (saved === "true") applyDarkMode(true);
})();

/* ─── BOOT ─────────────────────────────────────────────────────── */
(async function boot() {
  const now = new Date();
  const dayEl = $("#topbarDate");
  if (dayEl) {
    dayEl.textContent = now.toLocaleDateString("en-US", {
      weekday: "long", year: "numeric", month: "long", day: "numeric",
    });
  }

  try {
    const { user } = await api("/api/me");
    if (user) {
      me = user;
      enterApp();
    } else {
      $("#loginScreen").classList.remove("hidden");
    }
  } catch (err) {
    $("#loginScreen").classList.remove("hidden");
    $("#loginError").textContent = "Could not reach server. Please refresh.";
    console.error("Boot error:", err);
  }
})();

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#loginError").textContent = "";
  try {
    const { user } = await api("/api/login", "POST", {
      username: $("#loginUsername").value.trim(),
      password: $("#loginPassword").value,
    });
    me = user;
    enterApp();
  } catch (err) {
    $("#loginError").textContent = err.message;
  }
});

$("#logoutBtn").addEventListener("click", async () => {
  await api("/api/logout", "POST");
  location.reload();
});

/* ─── ENTER APP ────────────────────────────────────────────────── */
function enterApp() {
  $("#loginScreen").classList.add("hidden");
  $("#app").classList.remove("hidden");

  $("#meUsername").textContent = me.username;
  $("#meRole").textContent = me.role;
  const avatarEl = $("#userAvatarLetter");
  if (avatarEl) avatarEl.textContent = me.username.charAt(0).toUpperCase();

  if (me.role === "founder") {
    document.querySelectorAll(".founder-only").forEach((el) => el.classList.remove("hidden"));
  }

  applyDarkMode(document.body.classList.contains("dark"));

  const dmBtn = $("#darkModeToggle");
  if (dmBtn) {
    dmBtn.addEventListener("click", () => {
      const isDark = !document.body.classList.contains("dark");
      applyDarkMode(isDark);
      localStorage.setItem("darkMode", isDark);
    });
  }

  loadBootstrap();
  if (me.role === "founder") loadUsers();
  initBarcodeScanner();
  initOrderNotifications();
  initPrinterSystem();
  initOrderQuickAddBars();
  initRestockAllModal();
}

/* ─── FAST BOOTSTRAP LOADER ────────────────────────────────────── */
async function loadBootstrap() {
  try {
    const data = await api("/api/bootstrap");
    if (data.orders) {
      allOrders = data.orders;
      allOrders.forEach((o) => knownOrderIds.add(String(o.id)));
      hasInitialOrdersLoaded = true;
      renderOrders();
    }
    if (data.stock) {
      allStock = data.stock;
    }
    if (data.expenses) {
      allExpenses = data.expenses;
      renderExpenses();
      renderSummary();
    }
    if (data.personalCapital) {
      allCapital = data.personalCapital;
      renderCapital();
      renderSummary();
    }
    if (data.brandExpenses) {
      allBrandExpenses = data.brandExpenses;
      renderBrandExpenses();
      renderBrandSummary();
    }
    if (data.revenue) {
      allRevenue = data.revenue;
      renderRevenue();
      renderRevenueSummary();
    }
    if (data.stores) {
      allStores = data.stores;
      renderStores();
    }
    if (data.loyaltyCards) {
      allLoyaltyCards = data.loyaltyCards;
      renderLoyaltyCards();
    }
    renderBrandFunds();
    loadStock();
  } catch (err) {
    console.error("Bootstrap fetch error, falling back to individual calls:", err);
    await Promise.all([loadOrders(), loadStock(), loadExpenses(), loadBrandExpenses(), loadRevenue(), loadStores(), loadCapital(), loadLoyaltyCards()]);
  }
}

/* ─── NAV TABS ─────────────────────────────────────────────────── */
const pageTitles = {
  orders: "Orders",
  stock: "Stock",
  "stock-ops": "Stock Operations & Warehouse Intake",
  scanner: "Stock Operations & Warehouse Intake",
  expenses: "Personal Expenses",
  "brand-funds": "Brand Funds & Treasury",
  "brand-expenses": "Brand Expenses",
  revenue: "Revenue",
  loyalty: "Loyalty Cards & Rewards",
  customers: "Customers",
  team: "Team Access",
};

function switchTab(tab) {
  // Alias legacy scanner -> stock-ops
  if (tab === "scanner") {
    tab = "stock-ops";
  }

  // Seamless redirect for subtabs
  if (tab === "revenue") {
    switchTab("brand-funds");
    switchFundsSubTab("subtab-funds-revenue");
    return;
  }
  if (tab === "brand-expenses") {
    switchTab("brand-funds");
    switchFundsSubTab("subtab-funds-expenses");
    return;
  }

  if (tab === "orders") {
    clearOrdersUnreadBadge();
  }

  document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
  document.querySelectorAll(".mobile-nav-btn").forEach((b) => b.classList.remove("active"));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  document.querySelectorAll(`[data-tab="${tab}"], [data-legacy-tab="${tab}"]`).forEach((b) => b.classList.add("active"));
  const panel = document.getElementById("tab-" + tab) || document.querySelector(`[data-alias-tab="tab-${tab}"]`);
  if (panel) {
    panel.classList.remove("hidden");
    panel.classList.add("active");
  }
  const titleEl = $("#pageTitle");
  if (titleEl) titleEl.textContent = pageTitles[tab] || tab;
  window.scrollTo(0, 0);

  if (tab === "customers" && me?.role === "founder") {
    loadCustomers();
  }
  if (tab === "loyalty") {
    loadLoyaltyCards();
  }
  if (tab === "brand-funds") {
    renderBrandFunds();
  }
  if (tab === "team" && me?.role === "founder") {
    loadUsers();
  }

  if (tab === "stock-ops") {
    setTimeout(() => {
      const input = $("#scannerManualInput");
      if (input) {
        input.focus();
        input.select();
      }
    }, 60);
  }
}

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

// Mobile bottom nav
document.querySelectorAll(".mobile-nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

/* ─── SYNC ─────────────────────────────────────────────────────── */
async function syncAll() {
  if (!me) return;
  if (document.visibilityState === "hidden") return;
  await loadBootstrap();
  if (me.role === "founder") {
    loadCustomers();
    await loadUsers();
  }
  const syncTimeEl = $("#syncTime");
  if (syncTimeEl) syncTimeEl.textContent = new Date().toLocaleTimeString();
}
// Smart sync: only poll every 3 mins when user was recently active (saves Neon compute)
let lastUserActivity = Date.now();
["mousemove", "keydown", "click", "touchstart"].forEach(evt => {
  window.addEventListener(evt, () => { lastUserActivity = Date.now(); }, { passive: true });
});

setInterval(() => {
  // If user has been inactive for > 10 mins, don't poll (let Neon sleep)
  if (Date.now() - lastUserActivity < 600000) {
    syncAll();
  }
}, 180000); // 3 min interval
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && me) syncAll();
});

let activeOrderDetailId = null;

function openOrderDetail(orderId) {
  const o = allOrders.find((item) => String(item.id) === String(orderId));
  if (!o) return;
  activeOrderDetailId = o.id;

  const subtotal = (o.items || []).reduce((sum, it) => sum + (Number(it.qty ?? it.quantity ?? 1) * Number(it.price || 0)), 0);
  const shipping = Number(o.shippingPrice || 0);
  const discount = Math.max(0, Number(o.discount || 0));
  const total = Math.max(0, subtotal + shipping - discount);

  const orderCode = formatOrderId(o.id);
  const idEl = $("#orderDetailId");
  if (idEl) idEl.textContent = "#" + orderCode;
  $("#orderDetailCustomer").textContent = o.customerName;
  $("#orderDetailContact").textContent = [o.phone, o.email].filter(Boolean).join(" • ");
  $("#orderDetailTotal").textContent = money(total) + " EGP";

  // Render on-screen scannable Code 128 barcode
  const barcodeSvgEl = $("#orderDetailBarcodeSvg");
  if (barcodeSvgEl) {
    barcodeSvgEl.innerHTML = generateCode128BarcodeSVG(orderCode, {
      moduleWidth: 1.5,
      barHeight: 34,
      showText: true,
      displayText: "#" + orderCode,
      fontSize: 11,
      className: "order-modal-barcode-svg",
    });
  }

  const itemsHTML = (o.items || []).map((it) => `
    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 13.5px;">
      <span style="font-weight: 600; color: var(--text);">${escapeHtml(it.name)} <span style="color: var(--text-muted); font-size: 12px;">×${it.qty}</span></span>
      <span style="font-weight: 600; color: var(--accent);">${money(it.qty * it.price)} EGP</span>
    </div>
  `).join("") || '<span style="color: var(--text-muted); font-size: 13px;">No items</span>';

  $("#orderDetailItemsList").innerHTML = itemsHTML;

  const paySel = $("#modalOrderPayment");
  paySel.value = o.paymentStatus;
  paySel.onchange = async () => {
    await api(`/api/orders/${o.id}`, "PUT", { paymentStatus: paySel.value });
    loadOrders();
    loadRevenue();
  };

  const delSel = $("#modalOrderDelivery");
  delSel.value = o.deliveryStatus;
  delSel.onchange = async () => {
    await api(`/api/orders/${o.id}`, "PUT", { deliveryStatus: delSel.value });
    loadOrders();
  };

  $("#orderDetailAddress").textContent = o.address || "—";
  $("#orderDetailShipping").textContent = money(o.shippingPrice) + " EGP";
  const discountEl = $("#orderDetailDiscount");
  if (discountEl) {
    discountEl.textContent = discount > 0 ? `-${money(discount)} EGP` : "0.00 EGP";
    discountEl.style.color = discount > 0 ? "#ef4444" : "var(--text-muted)";
  }
  $("#orderDetailDate").textContent = formatDate12h(o.createdAt);

  const delWrap = $("#modalOrderDeleteWrap");
  if (me.role === "founder") {
    delWrap.style.display = "block";
    $("#modalOrderDeleteBtn").onclick = async () => {
      if (confirm("Delete this order permanently?")) {
        await api(`/api/orders/${o.id}`, "DELETE");
        $("#orderDetailModal").classList.add("hidden");
        loadOrders();
        loadRevenue();
      }
    };
  } else {
    delWrap.style.display = "none";
  }

  const editBtn = $("#modalOrderEditBtn");
  if (editBtn) {
    editBtn.onclick = () => {
      $("#orderDetailModal").classList.add("hidden");
      openEditOrderModal(o.id);
    };
  }

  const receiptBtn = $("#modalOrderReceiptBtn");
  if (receiptBtn) {
    receiptBtn.onclick = () => {
      $("#orderDetailModal").classList.add("hidden");
      printOrderReceipt(o.id);
    };
  }

  const receiptPngBtn = $("#modalOrderReceiptPngBtn");
  if (receiptPngBtn) {
    receiptPngBtn.onclick = () => {
      downloadReceiptPng(o.id);
    };
  }

  const whatsappBtn = $("#modalOrderWhatsappBtn");
  if (whatsappBtn) {
    whatsappBtn.onclick = () => {
      openOrderWhatsApp(o);
    };
  }

  $("#orderDetailModal").classList.remove("hidden");
}

function openOrderWhatsApp(order) {
  if (!order) return;
  let digits = String(order.phone || "").replace(/\D+/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("01")) {
    digits = "2" + digits;
  } else if (digits.length === 10 && /^1[0125]\d{8}$/.test(digits)) {
    digits = "20" + digits;
  }

  if (!digits) {
    alert("No valid phone number found for this order.");
    return;
  }

  const items = Array.isArray(order.items) ? order.items : [];
  let itemsTotal = 0;
  const itemsList = items.map((it) => {
    const qty = Number(it.quantity ?? it.qty ?? 1);
    const name = it.itemName || it.name || it.item || "Item";
    const price = Number(it.price || 0);
    itemsTotal += price * qty;
    return `${qty}× ${name}`;
  });

  const shipping = Number(order.shippingPrice || 0);
  const discount = Math.max(0, Number(order.discount || 0));
  const grandTotal = Math.max(0, itemsTotal + shipping - discount);
  const formattedTotal = Number.isInteger(grandTotal)
    ? String(grandTotal)
    : grandTotal.toFixed(2);

  const rawOrderId = String(order.id || "").replace(/^#/, "");
  const orderNumberStr = rawOrderId ? `#${rawOrderId}` : "—";
  const orderDetailsStr = itemsList.length ? itemsList.join(", ") : "Stickers Order";
  const cleanAddress = String(order.address || "—")
    .split(" — [")[0]
    .trim() || "—";

  const message = [
    "Thank you for your order! ♡",
    "Your order has been successfully received.",
    "",
    `Order Number: ${orderNumberStr}`,
    `Order details: ${orderDetailsStr}`,
    `Address: ${cleanAddress}`,
    `Total Cost: EGP ${formattedTotal}`,
    "We’re getting your stickers ready! ❤️",
    "We’ll keep you updated once your order is ready to ship.",
    "",
    "STATIC",
    "we draw it, you stick it",
  ].join("\n");

  const url = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

/* ─── ORDER NOTIFICATIONS & AUTO-SYNC (PC & LAPTOP) ───────────── */
let orderNotifSoundEnabled = true;
let orderPollInterval = null;
let orderEventSource = null;
let knownOrderIds = new Set();
let hasInitialOrdersLoaded = false;
let lastOrderPollTimestamp = null;   // ISO string of newest known order
let newOrderHighlightIds = new Set();
let unreadOrdersCount = 0;
let originalTabTitle = document.title || "Static — Admin Panel";
let tabFlashInterval = null;

// Global audio unlock for browser autoplay policy
function unlockAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  if (!audioCtxInstance) audioCtxInstance = new AudioCtx();
  if (audioCtxInstance.state === "suspended") {
    audioCtxInstance.resume().catch(() => {});
  }
}
window.addEventListener("click", unlockAudioContext, { passive: true });
window.addEventListener("keydown", unlockAudioContext, { passive: true });
window.addEventListener("touchstart", unlockAudioContext, { passive: true });

function playOrderChime() {
  if (!orderNotifSoundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxInstance) audioCtxInstance = new AudioCtx();
    if (audioCtxInstance.state === "suspended") {
      audioCtxInstance.resume().catch(() => {});
    }

    const t = audioCtxInstance.currentTime;
    // Harmonious 4-tone boutique chime (C5 -> E5 -> G5 -> C6)
    const notes = [
      { freq: 523.25, time: 0,    dur: 0.30, gain: 0.22 },
      { freq: 659.25, time: 0.08, dur: 0.32, gain: 0.24 },
      { freq: 783.99, time: 0.16, dur: 0.40, gain: 0.26 },
      { freq: 1046.50, time: 0.24, dur: 0.60, gain: 0.28 },
    ];

    notes.forEach((n) => {
      const osc = audioCtxInstance.createOscillator();
      const gain = audioCtxInstance.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, t + n.time);
      gain.gain.setValueAtTime(n.gain, t + n.time);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + n.time + n.dur);
      osc.connect(gain);
      gain.connect(audioCtxInstance.destination);
      osc.start(t + n.time);
      osc.stop(t + n.time + n.dur);
    });
  } catch (err) {
    console.warn("Audio chime playback error:", err);
  }
}

function ringBellIcon() {
  const bell = $("#notifBellBtn .bell-icon:not(.hidden)");
  if (bell) {
    bell.classList.remove("bell-ring-anim");
    void bell.offsetWidth;
    bell.classList.add("bell-ring-anim");
    setTimeout(() => bell.classList.remove("bell-ring-anim"), 1000);
  }
}

function showDesktopNotification(order) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;

  const total = Math.max(0, (order.items || []).reduce(
    (sum, it) => sum + Number(it.qty ?? it.quantity ?? 1) * Number(it.price || 0),
    0
  ) + Number(order.shippingPrice || 0) - Number(order.discount || 0));

  const itemsText = (order.items || [])
    .map((it) => `${it.name || it.itemName} ×${it.qty ?? it.quantity ?? 1}`)
    .join(", ") || "Order items";

  try {
    const notif = new Notification(`New Order #${formatOrderId(order.id)}`, {
      body: `${order.customerName || "Customer"} • ${total.toFixed(2)} EGP\n${itemsText}`,
      tag: `order-${order.id}`,
    });

    notif.onclick = () => {
      window.focus();
      switchTab("orders");
      openOrderDetail(order.id);
    };
  } catch (err) {
    console.error("Desktop notification dispatch error:", err);
  }
}

function showOrderToast(order) {
  const container = $("#notifToastContainer");
  if (!container) return;

  const total = Math.max(0, (order.items || []).reduce(
    (sum, it) => sum + Number(it.qty ?? it.quantity ?? 1) * Number(it.price || 0),
    0
  ) + Number(order.shippingPrice || 0) - Number(order.discount || 0));

  const itemsText = (order.items || [])
    .map((it) => `${it.name || it.itemName} ×${it.qty ?? it.quantity ?? 1}`)
    .join(", ") || "No items";

  const toast = document.createElement("div");
  toast.className = "notif-toast";
  toast.innerHTML = `
    <div class="notif-toast-icon">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
        <path d="M3 6h18" />
        <path d="M16 10a4 4 0 0 1-8 0" />
      </svg>
    </div>
    <div class="notif-toast-content">
      <div class="notif-toast-title">New Order #${escapeHtml(formatOrderId(order.id))}</div>
      <div class="notif-toast-body">${escapeHtml(order.customerName || "Customer")} • ${money(total)} EGP • ${escapeHtml(itemsText)}</div>
    </div>
    <button type="button" class="notif-toast-close" title="Dismiss" aria-label="Dismiss">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    </button>
  `;

  toast.addEventListener("click", (e) => {
    if (e.target.closest(".notif-toast-close")) return;
    switchTab("orders");
    openOrderDetail(order.id);
    dismissToast(toast);
  });

  const closeBtn = toast.querySelector(".notif-toast-close");
  if (closeBtn) {
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissToast(toast);
    });
  }

  container.prepend(toast);
  setTimeout(() => dismissToast(toast), 8000);
}

function dismissToast(toast) {
  if (!toast || toast.classList.contains("fade-out")) return;
  toast.classList.add("fade-out");
  setTimeout(() => toast.remove(), 320);
}

function showSystemToast({ title, message, duration = 4000 }) {
  const container = $("#notifToastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = "notif-toast";
  toast.innerHTML = `
    <div class="notif-toast-icon" style="background:rgba(82,130,101,0.15);color:var(--success);">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
        <path d="M3 3v5h5"/>
        <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/>
        <path d="M16 21h5v-5"/>
      </svg>
    </div>
    <div class="notif-toast-content">
      <div class="notif-toast-title">${escapeHtml(title)}</div>
      <div class="notif-toast-body">${escapeHtml(message)}</div>
    </div>
    <button type="button" class="notif-toast-close" title="Dismiss" aria-label="Dismiss">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    </button>
  `;

  const closeBtn = toast.querySelector(".notif-toast-close");
  if (closeBtn) {
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissToast(toast);
    });
  }

  container.prepend(toast);
  setTimeout(() => dismissToast(toast), duration);
}

function flashTabTitle(text) {
  if (document.hasFocus()) return;
  if (tabFlashInterval) clearInterval(tabFlashInterval);

  let showAlt = true;
  tabFlashInterval = setInterval(() => {
    document.title = showAlt ? text : originalTabTitle;
    showAlt = !showAlt;
  }, 1200);
}

function stopFlashTabTitle() {
  if (tabFlashInterval) {
    clearInterval(tabFlashInterval);
    tabFlashInterval = null;
  }
  document.title = originalTabTitle;
}

window.addEventListener("focus", () => {
  stopFlashTabTitle();
});

function incrementOrdersUnreadBadge() {
  unreadOrdersCount++;
  const badge = $("#ordersUnreadBadge");
  if (badge) {
    badge.textContent = unreadOrdersCount;
    badge.classList.remove("hidden");
  }
}

function clearOrdersUnreadBadge() {
  unreadOrdersCount = 0;
  const badge = $("#ordersUnreadBadge");
  if (badge) {
    badge.classList.add("hidden");
    badge.textContent = "0";
  }
  stopFlashTabTitle();
}

// Handles an incoming real-time or polled new order
function handleIncomingRealtimeOrder(order) {
  if (!order || !order.id) return;
  const idStr = String(order.id);
  if (knownOrderIds.has(idStr)) return;
  knownOrderIds.add(idStr);

  // Prepend to in-memory order list
  const existingIdx = allOrders.findIndex((o) => String(o.id) === idStr);
  if (existingIdx === -1) {
    allOrders.unshift(order);
  }
  newOrderHighlightIds.add(idStr);
  renderOrders();

  // Trigger sound, visual bell ring, desktop OS notification, floating toast, and flashing title
  playOrderChime();
  ringBellIcon();
  showDesktopNotification(order);
  showOrderToast(order);
  flashTabTitle(`(1) New Order! — Static`);

  const activeTab = document.querySelector(".tab-panel.active")?.id?.replace("tab-", "");
  if (activeTab !== "orders") {
    incrementOrdersUnreadBadge();
  }

  setTimeout(() => {
    newOrderHighlightIds.delete(idStr);
    const row = document.querySelector(`tr[data-order-row="${idStr}"]`);
    if (row) row.classList.remove("new-order-flash");
  }, 5000);
}

// Instant Real-time SSE Stream (works on local Node server, not on Vercel serverless)
function initOrderSSE() {
  if (!me || orderEventSource) return;
  try {
    orderEventSource = new EventSource("/api/orders/stream");
    orderEventSource.onmessage = (e) => {
      if (!e.data) return;
      try {
        const order = JSON.parse(e.data);
        if (order && order.id) {
          console.log("[SSE] New order received via stream:", order.id);
          handleIncomingRealtimeOrder(order);
        }
      } catch (err) {
        console.warn("[SSE] Parse error:", err.message, "Data:", e.data);
      }
    };
    orderEventSource.addEventListener("message", (e) => {
      // Handled by onmessage above
    });
    orderEventSource.onerror = (err) => {
      console.warn("[SSE] Stream error or disconnected (will auto-reconnect)");
      // EventSource natively retries — polling fallback covers any gap
    };
    console.log("[Notifications] SSE stream connected to /api/orders/stream");
  } catch (err) {
    console.warn("[SSE] Could not init stream:", err.message);
  }
}

async function checkNewOrders() {
  if (!me) return;
  try {
    const latestOrders = await api("/api/orders");
    if (!Array.isArray(latestOrders)) return;

    if (!hasInitialOrdersLoaded) {
      // First poll — just mark everything as known, no alerts
      allOrders = latestOrders;
      latestOrders.forEach((o) => knownOrderIds.add(String(o.id)));
      if (latestOrders.length > 0) {
        // Track the newest order's timestamp for future comparison
        lastOrderPollTimestamp = latestOrders[0].createdAt || null;
      }
      hasInitialOrdersLoaded = true;
      renderOrders();
      console.log("[Notifications] Initial orders loaded:", latestOrders.length, "orders. Watching for new ones...");
      return;
    }

    // On subsequent polls — detect new order IDs
    let foundNew = false;
    latestOrders.forEach((o) => {
      const idStr = String(o.id);
      if (!knownOrderIds.has(idStr)) {
        console.log("[Notifications] New order detected via poll:", idStr);
        foundNew = true;
        handleIncomingRealtimeOrder(o);
      }
    });

    if (!foundNew && latestOrders.length !== allOrders.length) {
      // An order was deleted — resync silently
      allOrders = latestOrders;
      renderOrders();
    }
  } catch (err) {
    console.warn("[Notifications] Poll failed, will retry:", err.message);
  }
}

function requestNotificationPermission() {
  if (!("Notification" in window)) {
    alert("Desktop notifications are not supported by your browser.");
    return;
  }
  unlockAudioContext();
  Notification.requestPermission().then((permission) => {
    updateNotifUI();
    playOrderChime();
    if (permission === "granted") {
      new Notification("Desktop Alerts Active", {
        body: "You will receive desktop alerts when new orders arrive.",
      });
    }
  });
}

function updateNotifUI() {
  const activeIcon = $("#bellIconActive");
  const mutedIcon = $("#bellIconMuted");
  const dot = $("#notifStatusDot");
  const statusBadge = $("#notifStatusText");
  const permStatus = $("#notifPermStatus");
  const permBtn = $("#notifPermBtn");

  const isMuted = !orderNotifSoundEnabled;
  if (activeIcon) activeIcon.classList.toggle("hidden", isMuted);
  if (mutedIcon) mutedIcon.classList.toggle("hidden", !isMuted);

  if (dot) dot.classList.toggle("muted", isMuted);
  if (statusBadge) {
    statusBadge.textContent = isMuted ? "Muted" : "Active";
    statusBadge.classList.toggle("muted", isMuted);
  }

  if (!("Notification" in window)) {
    if (permStatus) permStatus.textContent = "Not supported in browser";
    if (permBtn) permBtn.classList.add("hidden");
  } else if (Notification.permission === "granted") {
    if (permStatus) permStatus.textContent = "Desktop alerts enabled";
    if (permBtn) {
      permBtn.textContent = "Allowed";
      permBtn.disabled = true;
      permBtn.style.opacity = "0.7";
      permBtn.style.cursor = "default";
    }
  } else if (Notification.permission === "denied") {
    if (permStatus) permStatus.textContent = "Blocked in browser settings";
    if (permBtn) {
      permBtn.textContent = "Blocked";
      permBtn.disabled = true;
      permBtn.style.opacity = "0.7";
    }
  } else {
    if (permStatus) permStatus.textContent = "Click Enable to allow alerts";
    if (permBtn) {
      permBtn.textContent = "Enable";
      permBtn.disabled = false;
      permBtn.style.opacity = "1";
      permBtn.style.cursor = "pointer";
    }
  }
}

function initOrderNotifications() {
  const savedSound = localStorage.getItem("orderNotifSound");
  if (savedSound !== null) {
    orderNotifSoundEnabled = savedSound === "true";
  }
  const soundCb = $("#notifSoundCheckbox");
  if (soundCb) soundCb.checked = orderNotifSoundEnabled;

  updateNotifUI();

  // Banner prompt for permission
  const banner = $("#notifBannerPrompt");
  const dismissed = localStorage.getItem("notifBannerDismissed");
  if (banner && "Notification" in window && Notification.permission === "default" && !dismissed) {
    banner.classList.remove("hidden");
  }

  const bannerEnableBtn = $("#notifBannerEnableBtn");
  if (bannerEnableBtn) {
    bannerEnableBtn.addEventListener("click", () => {
      unlockAudioContext();
      Notification.requestPermission().then((perm) => {
        banner?.classList.add("hidden");
        updateNotifUI();
        playOrderChime();
        if (perm === "granted") {
          new Notification("Desktop Alerts Active", {
            body: "You will receive desktop alerts when new orders arrive.",
          });
        }
      });
    });
  }

  const bannerDismissBtn = $("#notifBannerDismissBtn");
  if (bannerDismissBtn) {
    bannerDismissBtn.addEventListener("click", () => {
      banner?.classList.add("hidden");
      localStorage.setItem("notifBannerDismissed", "true");
    });
  }

  const bellBtn = $("#notifBellBtn");
  const menu = $("#notifMenu");
  if (bellBtn && menu) {
    bellBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      menu.classList.toggle("hidden");
    });

    document.addEventListener("click", (e) => {
      if (!menu.contains(e.target) && e.target !== bellBtn && !bellBtn.contains(e.target)) {
        menu.classList.add("hidden");
      }
    });
  }

  if (soundCb) {
    soundCb.addEventListener("change", () => {
      orderNotifSoundEnabled = soundCb.checked;
      localStorage.setItem("orderNotifSound", orderNotifSoundEnabled);
      updateNotifUI();
    });
  }

  const permBtn = $("#notifPermBtn");
  if (permBtn) {
    permBtn.addEventListener("click", () => {
      requestNotificationPermission();
    });
  }

  const testBtn = $("#notifTestSoundBtn");
  if (testBtn) {
    testBtn.addEventListener("click", async () => {
      unlockAudioContext();
      const prev = orderNotifSoundEnabled;
      orderNotifSoundEnabled = true;
      playOrderChime();
      orderNotifSoundEnabled = prev;
      ringBellIcon();
      showOrderToast({
        id: "TEST",
        customerName: "Test Order",
        shippingPrice: 30,
        items: [{ itemName: "Sample Item", price: 120, quantity: 1 }],
      });
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("Test Notification Active", {
          body: "Test Order • 150.00 EGP\nSample Item ×1",
        });
      }
      // Also fire server-side test: SSE broadcast + ntfy push
      try {
        const r = await api("/api/notify-test", "POST");
        console.log("[Test] Server-side notify-test response:", r);
        if (r && r.ntfy && r.ntfy.topics) {
          const sentTopics = r.ntfy.topics.join(", ");
          showOrderToast({
            id: "PHONE",
            customerName: "Mobile Alert Dispatched",
            shippingPrice: 0,
            items: [{ itemName: "Sent to: " + sentTopics, price: 0, quantity: 1 }],
          });
        }
      } catch (e) {
        console.warn("[Test] notify-test endpoint error:", e.message);
      }
    });
  }

  // Connect SSE for instant (0ms lag) order alerts (works on local Node server)
  initOrderSSE();

  // Polling fallback — primary detection method on Vercel/serverless (SSE doesn't survive there)
  // Fires first check at 3 s so we don't wait a full interval after login
  if (!orderPollInterval) {
    setTimeout(() => {
      if (me && !orderPollInterval) {
        checkNewOrders();
        orderPollInterval = setInterval(checkNewOrders, 10000);
        console.log("[Notifications] Polling active — checking every 10 s");
      }
    }, 3000);
  }
}

/* ─── ORDERS (PAGINATED & FITTED VIEW) ─────────────────────────── */
let ordersActiveFilter = "all";
let ordersSearchQuery = "";
let ordersSortBy = "newest";
let ordersViewMode = localStorage.getItem("static_orders_view") || "table";
let ordersPage = 1;
let ordersPageSize = parseInt(localStorage.getItem("static_orders_pagesize"), 10) || 15;
let filteredOrdersCount = 0;
let isOrdersEventsBound = false;

function formatOrderDateCompact(dateStr) {
  if (!dateStr) return { dayMonth: "—", time: "" };
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return { dayMonth: "—", time: "" };
  const dayMonth = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true });
  return { dayMonth, time };
}

function bindOrdersToolbarEvents() {
  if (isOrdersEventsBound) return;
  isOrdersEventsBound = true;

  const searchInput = $("#ordersSearchInput");
  const searchClear = $("#ordersSearchClear");

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      ordersSearchQuery = (searchInput.value || "").trim().toLowerCase();
      if (searchClear) searchClear.classList.toggle("hidden", !ordersSearchQuery);
      ordersPage = 1;
      renderOrders();
    });
  }

  if (searchClear && searchInput) {
    searchClear.addEventListener("click", () => {
      searchInput.value = "";
      ordersSearchQuery = "";
      searchClear.classList.add("hidden");
      searchInput.focus();
      ordersPage = 1;
      renderOrders();
    });
  }

  document.querySelectorAll("#ordersFilterChips .orders-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#ordersFilterChips .orders-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      ordersActiveFilter = chip.dataset.ordersFilter || "all";
      ordersPage = 1;
      renderOrders();
    });
  });

  document.querySelectorAll("#ordersSummaryGrid .orders-kpi-card").forEach((card) => {
    card.addEventListener("click", () => {
      const kpi = card.dataset.ordersKpi;
      let target = "all";
      if (kpi === "processing") target = "processing";
      else if (kpi === "unpaid") target = "unpaid";
      else target = "all";

      ordersActiveFilter = target;
      document.querySelectorAll("#ordersFilterChips .orders-chip").forEach((c) => {
        c.classList.toggle("active", (c.dataset.ordersFilter || "all") === target);
      });
      ordersPage = 1;
      renderOrders();
    });
  });

  const sortSelect = $("#ordersSortSelect");
  if (sortSelect) {
    sortSelect.value = ordersSortBy;
    sortSelect.addEventListener("change", () => {
      ordersSortBy = sortSelect.value;
      ordersPage = 1;
      renderOrders();
    });
  }

  // Pagination page size select
  const pageSizeSelect = $("#ordersPageSizeSelect");
  if (pageSizeSelect) {
    pageSizeSelect.value = String(ordersPageSize);
    pageSizeSelect.addEventListener("change", () => {
      const val = pageSizeSelect.value;
      ordersPageSize = val === "all" ? "all" : (parseInt(val, 10) || 15);
      localStorage.setItem("static_orders_pagesize", String(ordersPageSize));
      ordersPage = 1;
      renderOrders();
    });
  }

  // Prev / Next Page Buttons
  const prevPageBtn = $("#ordersPrevPageBtn");
  if (prevPageBtn) {
    prevPageBtn.addEventListener("click", () => {
      if (ordersPage > 1) {
        ordersPage--;
        renderOrders();
        const scrollArea = document.querySelector(".orders-table-scroll-area");
        if (scrollArea) scrollArea.scrollTop = 0;
      }
    });
  }

  const nextPageBtn = $("#ordersNextPageBtn");
  if (nextPageBtn) {
    nextPageBtn.addEventListener("click", () => {
      const effectiveSize = ordersPageSize === "all" ? Math.max(1, filteredOrdersCount) : ordersPageSize;
      const totalPages = Math.max(1, Math.ceil(filteredOrdersCount / effectiveSize));
      if (ordersPage < totalPages) {
        ordersPage++;
        renderOrders();
        const scrollArea = document.querySelector(".orders-table-scroll-area");
        if (scrollArea) scrollArea.scrollTop = 0;
      }
    });
  }

  const tableBtn = $("#ordersViewTableBtn");
  const cardBtn = $("#ordersViewCardBtn");

  function setViewMode(mode) {
    ordersViewMode = mode;
    localStorage.setItem("static_orders_view", mode);
    if (tableBtn) tableBtn.classList.toggle("active", mode === "table");
    if (cardBtn) cardBtn.classList.toggle("active", mode === "cards");
    const tableWrapper = $("#ordersTableWrapper");
    const cardsContainer = $("#ordersCardsContainer");
    if (tableWrapper) tableWrapper.classList.toggle("hidden", mode === "cards");
    if (cardsContainer) cardsContainer.classList.toggle("hidden", mode === "table");
    renderOrders();
  }

  if (tableBtn) tableBtn.addEventListener("click", () => setViewMode("table"));
  if (cardBtn) cardBtn.addEventListener("click", () => setViewMode("cards"));

  const resetBtn = $("#ordersResetFilterBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      if (searchInput) searchInput.value = "";
      if (searchClear) searchClear.classList.add("hidden");
      ordersSearchQuery = "";
      ordersActiveFilter = "all";
      ordersPage = 1;
      document.querySelectorAll("#ordersFilterChips .orders-chip").forEach((c) => {
        c.classList.toggle("active", (c.dataset.ordersFilter || "all") === "all");
      });
      renderOrders();
    });
  }
}

function renderOrders() {
  bindOrdersToolbarEvents();

  const body = $("#ordersBody");
  const cardsGrid = $("#ordersCardsGrid");
  const tableWrapper = $("#ordersTableWrapper");
  const cardsContainer = $("#ordersCardsContainer");
  if (!body) return;

  body.innerHTML = "";
  if (cardsGrid) cardsGrid.innerHTML = "";

  // 1. Update KPI stats from complete dataset
  const totalCount = allOrders.length;
  const procCount = allOrders.filter((o) => o.deliveryStatus === "processing").length;
  const shipCount = allOrders.filter((o) => o.deliveryStatus === "shipped").length;
  const delivCount = allOrders.filter((o) => o.deliveryStatus === "delivered").length;
  const unpaidCount = allOrders.filter((o) => o.paymentStatus === "unpaid").length;

  const kpiTotal = $("#ordersKpiTotalCount");
  if (kpiTotal) kpiTotal.textContent = totalCount;
  const kpiProc = $("#ordersKpiProcessing");
  if (kpiProc) kpiProc.textContent = `${procCount} to pack`;
  const kpiUnpaid = $("#ordersKpiUnpaid");
  if (kpiUnpaid) kpiUnpaid.textContent = `${unpaidCount} unpaid`;

  const cntAll = $("#ordersCountAll");
  if (cntAll) cntAll.textContent = totalCount;
  const cntProc = $("#ordersCountProc");
  if (cntProc) cntProc.textContent = procCount;
  const cntShip = $("#ordersCountShip");
  if (cntShip) cntShip.textContent = shipCount;
  const cntDeliv = $("#ordersCountDeliv");
  if (cntDeliv) cntDeliv.textContent = delivCount;
  const cntUnpaid = $("#ordersCountUnpaid");
  if (cntUnpaid) cntUnpaid.textContent = unpaidCount;

  // 2. Filter dataset
  const filtered = allOrders.filter((o) => {
    if (ordersActiveFilter === "processing" && o.deliveryStatus !== "processing") return false;
    if (ordersActiveFilter === "shipped" && o.deliveryStatus !== "shipped") return false;
    if (ordersActiveFilter === "delivered" && o.deliveryStatus !== "delivered") return false;
    if (ordersActiveFilter === "unpaid" && o.paymentStatus !== "unpaid") return false;

    if (ordersSearchQuery) {
      const q = ordersSearchQuery;
      const code = formatOrderId(o.id).toLowerCase();
      const rawId = String(o.id || "").toLowerCase();
      const name = String(o.customerName || "").toLowerCase();
      const phone = String(o.phone || "").toLowerCase();
      const email = String(o.email || "").toLowerCase();
      const addr = String(o.address || "").toLowerCase();
      const items = (o.items || []).map((it) => `${it.name || it.itemName || ""} ${it.sku || ""}`).join(" ").toLowerCase();

      if (!code.includes(q) && !rawId.includes(q) && !name.includes(q) && !phone.includes(q) && !email.includes(q) && !addr.includes(q) && !items.includes(q)) {
        return false;
      }
    }
    return true;
  });

  filteredOrdersCount = filtered.length;

  // 3. Sort dataset
  filtered.sort((a, b) => {
    if (ordersSortBy === "newest") {
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    }
    if (ordersSortBy === "oldest") {
      return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
    }
    if (ordersSortBy === "name_asc") {
      return (a.customerName || "").localeCompare(b.customerName || "");
    }
    if (ordersSortBy === "total_desc" || ordersSortBy === "total_asc") {
      const aTot = Math.max(0, (a.items || []).reduce((s, it) => s + (Number(it.qty ?? it.quantity ?? 1) * Number(it.price || 0)), 0) + Number(a.shippingPrice || 0) - Number(a.discount || 0));
      const bTot = Math.max(0, (b.items || []).reduce((s, it) => s + (Number(it.qty ?? it.quantity ?? 1) * Number(it.price || 0)), 0) + Number(b.shippingPrice || 0) - Number(b.discount || 0));
      return ordersSortBy === "total_desc" ? (bTot - aTot) : (aTot - bTot);
    }
    return 0;
  });

  // 4. Empty states management
  const emptyState = $("#ordersEmpty");
  const filterEmptyState = $("#ordersFilterEmpty");

  if (allOrders.length === 0) {
    if (emptyState) emptyState.classList.remove("hidden");
    if (filterEmptyState) filterEmptyState.classList.add("hidden");
    if (tableWrapper) tableWrapper.classList.add("hidden");
    if (cardsContainer) cardsContainer.classList.add("hidden");
    return;
  }

  if (emptyState) emptyState.classList.add("hidden");

  if (filtered.length === 0) {
    if (filterEmptyState) filterEmptyState.classList.remove("hidden");
    if (tableWrapper) tableWrapper.classList.add("hidden");
    if (cardsContainer) cardsContainer.classList.add("hidden");
    return;
  }

  if (filterEmptyState) filterEmptyState.classList.add("hidden");

  // Mode toggles
  if (ordersViewMode === "cards") {
    if (tableWrapper) tableWrapper.classList.add("hidden");
    if (cardsContainer) cardsContainer.classList.remove("hidden");
  } else {
    if (tableWrapper) tableWrapper.classList.remove("hidden");
    if (cardsContainer) cardsContainer.classList.add("hidden");
  }

  // 5. Calculate Pagination Slices
  const effectivePageSize = ordersPageSize === "all" ? Math.max(1, filtered.length) : ordersPageSize;
  const totalPages = Math.max(1, Math.ceil(filtered.length / effectivePageSize));
  if (ordersPage > totalPages) ordersPage = totalPages;
  if (ordersPage < 1) ordersPage = 1;

  const startIdx = ordersPageSize === "all" ? 0 : (ordersPage - 1) * ordersPageSize;
  const endIdx = ordersPageSize === "all" ? filtered.length : Math.min(startIdx + ordersPageSize, filtered.length);
  const paginated = filtered.slice(startIdx, endIdx);

  // Update Pagination Controls
  const pageRangeEl = $("#ordersPageRange");
  if (pageRangeEl) {
    pageRangeEl.textContent = filtered.length === 0
      ? "Showing 0 orders"
      : `Showing ${startIdx + 1}–${endIdx} of ${filtered.length}`;
  }


  const pageIndicatorEl = $("#ordersPageIndicator");
  if (pageIndicatorEl) pageIndicatorEl.textContent = `${ordersPage} / ${totalPages}`;

  const prevBtn = $("#ordersPrevPageBtn");
  if (prevBtn) prevBtn.disabled = ordersPage <= 1;

  const nextBtn = $("#ordersNextPageBtn");
  if (nextBtn) nextBtn.disabled = ordersPage >= totalPages;

  // 6. Render rows and cards for the paginated slice
  paginated.forEach((o) => {
    const rawItems = Array.isArray(o.items) ? o.items : [];
    const itemsTotal = rawItems.reduce(
      (sum, it) => sum + Number(it.qty ?? it.quantity ?? 1) * Number(it.price || 0),
      0
    );
    const shipping = Number(o.shippingPrice || 0);
    const discount = Math.max(0, Number(o.discount || 0));
    const grandTotal = Math.max(0, itemsTotal + shipping - discount);
    const totalPcs = rawItems.reduce((s, it) => s + Number(it.qty ?? it.quantity ?? 1), 0);
    const itemsPreview = rawItems.map((it) => `${it.name || it.itemName || "Item"} ×${it.qty ?? it.quantity ?? 1}`).join(", ") || "No items";

    const isFlashing = newOrderHighlightIds.has(String(o.id));
    const orderCode = formatOrderId(o.id);
    const dateInfo = formatOrderDateCompact(o.createdAt);

    // --- Streamlined 7-Column Table Row (100% Screen Fitted, No Horizontal Scroll) ---
    const tr = document.createElement("tr");
    tr.className = "clickable-row" + (isFlashing ? " new-order-flash" : "");
    tr.setAttribute("data-order-row", String(o.id));
    tr.innerHTML = `
      <td class="col-order-customer">
        <div class="order-id-row">
          <span class="order-id-badge">#${escapeHtml(orderCode)}</span>
          <span class="order-date-tag" title="Ordered at ${escapeHtml(dateInfo.dayMonth)}, ${escapeHtml(dateInfo.time)}">${escapeHtml(dateInfo.dayMonth)}, ${escapeHtml(dateInfo.time)}</span>
        </div>
        <div class="order-cust-name" title="${escapeHtml(o.customerName)}">${escapeHtml(o.customerName)}</div>
        ${o.phone ? `
        <div class="order-cust-phone">
          <a href="tel:${escapeHtml(o.phone)}" class="order-phone-link" onclick="event.stopPropagation()" title="Call customer">
            <svg class="lucide lucide-phone" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
            <span>${escapeHtml(o.phone)}</span>
          </a>
        </div>` : ''}
      </td>
      <td class="col-items">
        <div class="order-items-cell">
          <span class="order-items-badge">
            <svg class="lucide lucide-package" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>
            ${totalPcs} pcs
          </span>
          <span class="order-items-text" title="${escapeHtml(itemsPreview)}">${escapeHtml(itemsPreview)}</span>
        </div>
      </td>
      <td class="col-address">
        ${o.address ? `
        <div class="order-addr-cell" title="${escapeHtml(o.address)}">
          <svg class="lucide lucide-map-pin" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg>
          <span class="order-addr-text">${escapeHtml(o.address)}</span>
        </div>` : '<span class="text-muted" style="font-size:11.5px;">—</span>'}
      </td>
      <td class="col-amount">
        <div class="order-total-val">${money(grandTotal)} <span class="order-curr">EGP</span></div>
        <div class="order-shipping-sub">
          ${shipping > 0 ? `+${money(shipping)} ship` : '<span style="color:var(--success)">Free ship</span>'}
          ${discount > 0 ? ` · <span style="color:#ef4444;">-${money(discount)} off</span>` : ''}
        </div>
      </td>
      <td class="col-status">
        <select data-order-id="${o.id}" class="payment-select inline-select status-pill status-${o.paymentStatus}">
          <option value="unpaid"  ${o.paymentStatus === "unpaid"  ? "selected" : ""}>Unpaid</option>
          <option value="pending" ${o.paymentStatus === "pending" ? "selected" : ""}>Pending</option>
          <option value="paid"    ${o.paymentStatus === "paid"    ? "selected" : ""}>Paid</option>
        </select>
      </td>
      <td class="col-status">
        <select data-order-id="${o.id}" class="delivery-select inline-select status-pill status-${o.deliveryStatus}">
          <option value="processing" ${o.deliveryStatus === "processing" ? "selected" : ""}>Processing</option>
          <option value="shipped"    ${o.deliveryStatus === "shipped"    ? "selected" : ""}>Shipped</option>
          <option value="delivered"  ${o.deliveryStatus === "delivered"  ? "selected" : ""}>Delivered</option>
        </select>
      </td>
      <td class="col-actions">
        <div class="order-actions-cell">
          <button class="order-action-icon-btn whatsapp-order-btn" data-whatsapp-order="${o.id}" title="Send WhatsApp confirmation" style="color:#25D366;">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
          </button>
          <button class="order-action-icon-btn receipt-btn" data-receipt-order="${o.id}" title="Print receipt">
            <svg class="lucide lucide-printer" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/></svg>
          </button>
          <button class="order-action-icon-btn edit-order-btn" data-edit-order="${o.id}" title="Edit order">
            <svg class="lucide lucide-pencil" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>
          </button>
          ${me?.role === "founder" ? `<button class="order-action-icon-btn del-order-btn" data-del-order="${o.id}" title="Delete order">
            <svg class="lucide lucide-trash-2" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>
          </button>` : ""}
        </div>
      </td>
    `;
    tr.addEventListener("click", (evt) => {
      if (
        evt.target.closest("select") ||
        evt.target.closest("[data-del-order]") ||
        evt.target.closest(".whatsapp-order-btn") ||
        evt.target.closest(".receipt-btn") ||
        evt.target.closest(".edit-order-btn") ||
        evt.target.closest("a")
      ) return;
      openOrderDetail(o.id);
    });
    body.appendChild(tr);

    // --- Cards Grid View (for Cards mode & mobile) ---
    if (cardsGrid) {
      const card = document.createElement("div");
      card.className = "order-compact-card" + (isFlashing ? " new-order-flash" : "");
      card.setAttribute("data-order-row", String(o.id));
      card.innerHTML = `
        <div class="order-card-header">
          <div class="order-card-header-left">
            <span class="order-id-badge">#${escapeHtml(orderCode)}</span>
            <span class="order-card-name" title="${escapeHtml(o.customerName)}">${escapeHtml(o.customerName)}</span>
          </div>
          <div class="order-card-price">
            <span class="order-card-amount">${money(grandTotal)} <small>EGP</small></span>
          </div>
        </div>

        <div class="order-card-meta">
          <div class="order-card-meta-item">
            ${o.phone ? `<a href="tel:${escapeHtml(o.phone)}" class="order-phone-link" onclick="event.stopPropagation()">
              <svg class="lucide lucide-phone" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
              <span>${escapeHtml(o.phone)}</span>
            </a>` : '<span class="text-muted" style="font-size:11px;">No phone</span>'}
          </div>
          <div class="order-card-meta-dot">·</div>
          <div class="order-card-meta-item order-card-date">${dateInfo.dayMonth}, ${dateInfo.time}</div>
          ${shipping > 0 ? `<div class="order-card-meta-dot">·</div><div class="order-card-meta-item text-muted" style="font-size:11px;">+${money(shipping)} ship</div>` : ''}
          ${discount > 0 ? `<div class="order-card-meta-dot">·</div><div class="order-card-meta-item" style="font-size:11px;color:#ef4444;">-${money(discount)} off</div>` : ''}
        </div>

        ${o.address ? `
        <div class="order-card-address" title="${escapeHtml(o.address)}">
          <svg class="lucide lucide-map-pin" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg>
          <span>${escapeHtml(o.address)}</span>
        </div>` : ''}

        <div class="order-card-items" title="${escapeHtml(itemsPreview)}">
          <span class="order-items-badge">
            <svg class="lucide lucide-package" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>
            ${totalPcs} pcs
          </span>
          <span class="order-items-text">${escapeHtml(itemsPreview)}</span>
        </div>

        <div class="order-card-footer">
          <div class="order-card-statuses">
            <select data-order-id="${o.id}" class="payment-select inline-select status-pill status-${o.paymentStatus}">
              <option value="unpaid"  ${o.paymentStatus === "unpaid"  ? "selected" : ""}>Unpaid</option>
              <option value="pending" ${o.paymentStatus === "pending" ? "selected" : ""}>Pending</option>
              <option value="paid"    ${o.paymentStatus === "paid"    ? "selected" : ""}>Paid</option>
            </select>
            <select data-order-id="${o.id}" class="delivery-select inline-select status-pill status-${o.deliveryStatus}">
              <option value="processing" ${o.deliveryStatus === "processing" ? "selected" : ""}>Processing</option>
              <option value="shipped"    ${o.deliveryStatus === "shipped"    ? "selected" : ""}>Shipped</option>
              <option value="delivered"  ${o.deliveryStatus === "delivered"  ? "selected" : ""}>Delivered</option>
            </select>
          </div>
          <div class="order-actions-cell">
            <button class="order-action-icon-btn whatsapp-order-btn" data-whatsapp-order="${o.id}" title="Send WhatsApp confirmation" style="color:#25D366;">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
            </button>
            <button class="order-action-icon-btn receipt-btn" data-receipt-order="${o.id}" title="Print receipt">
              <svg class="lucide lucide-printer" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/></svg>
            </button>
            <button class="order-action-icon-btn edit-order-btn" data-edit-order="${o.id}" title="Edit order">
              <svg class="lucide lucide-pencil" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>
            </button>
            ${me?.role === "founder" ? `<button class="order-action-icon-btn del-order-btn" data-del-order="${o.id}" title="Delete order">
              <svg class="lucide lucide-trash-2" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>
            </button>` : ""}
          </div>
        </div>
      `;
      card.addEventListener("click", (evt) => {
        if (
          evt.target.closest("select") ||
          evt.target.closest("[data-del-order]") ||
          evt.target.closest(".whatsapp-order-btn") ||
          evt.target.closest(".receipt-btn") ||
          evt.target.closest(".edit-order-btn") ||
          evt.target.closest("a")
        ) return;
        openOrderDetail(o.id);
      });
      cardsGrid.appendChild(card);
    }
  });

  // 7. Interactive element listeners (bound on container to avoid duplication)
  attachOrdersInteractiveListeners(document.getElementById("tab-orders"));
}

function attachOrdersInteractiveListeners(parent) {
  if (!parent) return;

  parent.querySelectorAll(".payment-select").forEach((sel) => {
    sel.onchange = async (evt) => {
      evt.stopPropagation();
      const newStatus = sel.value;
      sel.className = `payment-select inline-select status-pill status-${newStatus}`;
      parent.querySelectorAll(`.payment-select[data-order-id="${sel.dataset.orderId}"]`).forEach((s) => {
        s.value = newStatus;
        s.className = `payment-select inline-select status-pill status-${newStatus}`;
      });

      const targetOrder = allOrders.find((x) => String(x.id) === String(sel.dataset.orderId));
      if (targetOrder) targetOrder.paymentStatus = newStatus;

      await api(`/api/orders/${sel.dataset.orderId}`, "PUT", { paymentStatus: newStatus });
      loadRevenue();
    };
  });

  parent.querySelectorAll(".delivery-select").forEach((sel) => {
    sel.onchange = async (evt) => {
      evt.stopPropagation();
      const newStatus = sel.value;
      sel.className = `delivery-select inline-select status-pill status-${newStatus}`;
      parent.querySelectorAll(`.delivery-select[data-order-id="${sel.dataset.orderId}"]`).forEach((s) => {
        s.value = newStatus;
        s.className = `delivery-select inline-select status-pill status-${newStatus}`;
      });

      const targetOrder = allOrders.find((x) => String(x.id) === String(sel.dataset.orderId));
      if (targetOrder) targetOrder.deliveryStatus = newStatus;

      await api(`/api/orders/${sel.dataset.orderId}`, "PUT", { deliveryStatus: newStatus });
    };
  });

  parent.querySelectorAll(".edit-order-btn").forEach((btn) => {
    btn.onclick = (evt) => {
      evt.stopPropagation();
      openEditOrderModal(btn.dataset.editOrder);
    };
  });

  parent.querySelectorAll("[data-del-order]").forEach((btn) => {
    btn.onclick = async (evt) => {
      evt.stopPropagation();
      if (confirm("Delete this order permanently?")) {
        await api(`/api/orders/${btn.dataset.delOrder}`, "DELETE");
        loadOrders();
      }
    };
  });

  parent.querySelectorAll(".receipt-btn").forEach((btn) => {
    btn.onclick = (evt) => {
      evt.stopPropagation();
      printOrderReceipt(btn.dataset.receiptOrder);
    };
  });

  parent.querySelectorAll(".whatsapp-order-btn").forEach((btn) => {
    btn.onclick = (evt) => {
      evt.stopPropagation();
      const targetOrder = allOrders.find((x) => String(x.id) === String(btn.dataset.whatsappOrder));
      if (targetOrder) openOrderWhatsApp(targetOrder);
    };
  });
}

async function loadOrders() {
  allOrders = await api("/api/orders");
  allOrders.forEach((o) => knownOrderIds.add(String(o.id)));
  hasInitialOrdersLoaded = true;
  renderOrders();
  if (typeof loadLoyaltyCards === "function") loadLoyaltyCards();
}

/* ─── NEW ORDER MODAL ──────────────────────────────────────────── */
let stockCache = [];
async function refreshStockCache() {
  stockCache = await api("/api/stock");
}

$("#openAddOrder").addEventListener("click", async () => {
  await refreshStockCache();
  $("#orderItemsList").innerHTML = "";
  addItemRow();
  updateOrderTotalPreview();

  // Pre-fill next sequential Order ID
  try {
    const { nextId } = await api("/api/orders/next-id");
    $("#ordId").value = nextId || "1001";
  } catch {
    $("#ordId").value = "";
  }

  $("#ordCustomer").value = "";
  $("#ordPhone").value = "";
  $("#ordEmail").value = "";
  $("#ordAddress").value = "";
  $("#ordShipping").value = "0";
  if ($("#ordDiscount")) $("#ordDiscount").value = "0";
  $("#ordPayment").value = "unpaid";
  $("#ordDelivery").value = "processing";
  $("#orderModal").classList.remove("hidden");
});

/* ─── SEARCHABLE ITEM ROW & PICKER ──────────────────────────────── */
function renderSearchableItemRow({
  containerEl,
  selectedStockId = null,
  qty = 1,
  fallbackName = "",
  fallbackPrice = 0,
  onUpdateTotal,
}) {
  const row = document.createElement("div");
  row.className = "item-row";

  let initialItem = null;
  if (selectedStockId) {
    initialItem = (stockCache || []).find((s) => String(s.id) === String(selectedStockId)) || null;
  }

  const initialSku = initialItem ? formatStockSku(initialItem) : (fallbackName ? "CUSTOM" : "");
  const initialName = initialItem ? initialItem.itemName : (fallbackName || "");
  const initialPrice = initialItem ? Number(initialItem.price) : Number(fallbackPrice || 0);
  const initialStockQty = initialItem ? initialItem.quantity : null;
  const initialStockId = initialItem ? initialItem.id : (selectedStockId || "");

  let displayLabel = "";
  if (initialName) {
    const stockNote = initialStockQty !== null ? (initialStockQty <= 0 ? " (Out of Stock)" : ` (${initialStockQty} in stock)`) : "";
    displayLabel = `[${initialSku || "ITEM"}] ${initialName} — ${money(initialPrice)} EGP${stockNote}`;
  }

  row.innerHTML = `
    <div class="searchable-picker-wrap">
      <div class="searchable-picker-input-box ${initialStockId ? 'has-selection' : ''}">
        <svg class="picker-search-icon lucide lucide-search" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
        </svg>
        <input type="text" class="picker-search-input" placeholder="Search product by name, SKU or barcode..." value="${escapeHtml(displayLabel)}" autocomplete="off" spellcheck="false" />
        <button type="button" class="picker-clear-btn ${initialStockId ? '' : 'hidden'}" title="Clear selection">✕</button>
        <button type="button" class="picker-dropdown-trigger-btn" title="Show all products">
          <svg viewBox="0 0 20 20" fill="currentColor" width="13" height="13"><path fill-rule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clip-rule="evenodd"/></svg>
        </button>
      </div>
      <input type="hidden" class="item-stock-id" value="${escapeHtml(initialStockId)}" />
      <input type="hidden" class="item-stock-name" value="${escapeHtml(initialName)}" />
      <input type="hidden" class="item-stock-price" value="${initialPrice}" />
      <div class="picker-dropdown-menu hidden">
        <div class="picker-dropdown-list"></div>
      </div>
    </div>
    <div class="item-qty-wrap">
      <button type="button" class="item-qty-step-btn qty-minus" title="Decrease">−</button>
      <input type="number" class="item-qty" min="1" value="${Math.max(1, qty)}" title="Quantity" />
      <button type="button" class="item-qty-step-btn qty-plus" title="Increase">+</button>
    </div>
    <button type="button" class="icon-btn remove-item-row" title="Remove item">
      <svg class="lucide lucide-x" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
    </button>
  `;

  containerEl.appendChild(row);

  const inputBox = row.querySelector(".searchable-picker-input-box");
  const searchInput = row.querySelector(".picker-search-input");
  const clearBtn = row.querySelector(".picker-clear-btn");
  const triggerBtn = row.querySelector(".picker-dropdown-trigger-btn");
  const dropdownMenu = row.querySelector(".picker-dropdown-menu");
  const dropdownList = row.querySelector(".picker-dropdown-list");
  const idInput = row.querySelector(".item-stock-id");
  const nameInput = row.querySelector(".item-stock-name");
  const priceInput = row.querySelector(".item-stock-price");
  const qtyInput = row.querySelector(".item-qty");
  const minusBtn = row.querySelector(".qty-minus");
  const plusBtn = row.querySelector(".qty-plus");
  const removeBtn = row.querySelector(".remove-item-row");

  let activeIndex = -1;

  function renderOptions(query = "") {
    const q = String(query).trim().toLowerCase();
    const filtered = (stockCache || []).filter((s) => {
      if (!q) return true;
      const sku = (s.sku || "").toLowerCase();
      const name = (s.itemName || "").toLowerCase();
      const id = (s.id || "").toLowerCase();
      return name.includes(q) || sku.includes(q) || id.includes(q);
    });

    filtered.sort((a, b) => (b.quantity > 0 ? 1 : 0) - (a.quantity > 0 ? 1 : 0));

    dropdownList.innerHTML = "";
    activeIndex = -1;

    if (filtered.length === 0) {
      dropdownList.innerHTML = `<div class="picker-no-results">No products matching "${escapeHtml(q)}"</div>`;
      return;
    }

    filtered.forEach((s, idx) => {
      const isOut = Number(s.quantity) <= 0;
      const sku = formatStockSku(s);
      const isCurrent = idInput.value && String(s.id) === String(idInput.value);

      const itemEl = document.createElement("div");
      itemEl.className = `picker-dropdown-item ${isOut ? 'out-of-stock' : ''} ${isCurrent ? 'selected' : ''}`;
      itemEl.dataset.idx = idx;

      const stockBadgeCls = isOut ? 'badge-out' : (s.quantity <= 5 ? 'badge-low' : 'badge-ok');
      const stockBadgeText = isOut ? 'Out of Stock' : `${s.quantity} in stock`;

      itemEl.innerHTML = `
        <div class="picker-item-main">
          <span class="picker-item-sku">${escapeHtml(sku)}</span>
          <span class="picker-item-name">${escapeHtml(s.itemName)}</span>
        </div>
        <div class="picker-item-meta">
          <span class="picker-item-stock ${stockBadgeCls}">${stockBadgeText}</span>
          <span class="picker-item-price">${money(s.price)} EGP</span>
        </div>
      `;

      itemEl.addEventListener("mousedown", (e) => {
        e.preventDefault();
        selectItem(s);
      });

      dropdownList.appendChild(itemEl);
    });
  }

  function selectItem(s) {
    if (!s) return;
    const sku = formatStockSku(s);
    idInput.value = s.id;
    nameInput.value = s.itemName;
    priceInput.value = s.price;

    const isOut = Number(s.quantity) <= 0;
    const stockNote = isOut ? " (Out of Stock)" : ` (${s.quantity} in stock)`;
    searchInput.value = `[${sku}] ${s.itemName} — ${money(s.price)} EGP${stockNote}`;

    inputBox.classList.add("has-selection");
    clearBtn.classList.remove("hidden");
    closeDropdown();

    if (onUpdateTotal) onUpdateTotal();
    qtyInput.focus();
    qtyInput.select();
  }

  function openDropdown() {
    document.querySelectorAll(".picker-dropdown-menu, .quick-add-dropdown").forEach((el) => {
      if (el !== dropdownMenu) el.classList.add("hidden");
    });
    renderOptions(searchInput.value && idInput.value ? "" : searchInput.value);
    dropdownMenu.classList.remove("hidden");
  }

  function closeDropdown() {
    dropdownMenu.classList.add("hidden");
    activeIndex = -1;
  }

  searchInput.addEventListener("focus", () => {
    searchInput.select();
    openDropdown();
  });

  searchInput.addEventListener("input", () => {
    if (idInput.value) {
      idInput.value = "";
      nameInput.value = "";
      priceInput.value = "";
      inputBox.classList.remove("has-selection");
      clearBtn.classList.add("hidden");
      if (onUpdateTotal) onUpdateTotal();
    }
    openDropdown();
    renderOptions(searchInput.value);
  });

  searchInput.addEventListener("keydown", (e) => {
    const items = dropdownList.querySelectorAll(".picker-dropdown-item");
    if (!items.length) {
      if (e.key === "Escape") closeDropdown();
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (dropdownMenu.classList.contains("hidden")) {
        openDropdown();
        return;
      }
      activeIndex = (activeIndex + 1) % items.length;
      updateKeyboardHighlight(items);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (dropdownMenu.classList.contains("hidden")) {
        openDropdown();
        return;
      }
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      updateKeyboardHighlight(items);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeIndex >= 0 && activeIndex < items.length) {
        items[activeIndex].dispatchEvent(new MouseEvent("mousedown"));
      } else if (items.length === 1) {
        items[0].dispatchEvent(new MouseEvent("mousedown"));
      }
    } else if (e.key === "Escape") {
      closeDropdown();
    }
  });

  function updateKeyboardHighlight(items) {
    items.forEach((it, idx) => {
      it.classList.toggle("keyboard-active", idx === activeIndex);
      if (idx === activeIndex) {
        it.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });
  }

  clearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    idInput.value = "";
    nameInput.value = "";
    priceInput.value = "";
    searchInput.value = "";
    inputBox.classList.remove("has-selection");
    clearBtn.classList.add("hidden");
    searchInput.focus();
    renderOptions("");
    dropdownMenu.classList.remove("hidden");
    if (onUpdateTotal) onUpdateTotal();
  });

  triggerBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (dropdownMenu.classList.contains("hidden")) {
      searchInput.focus();
      openDropdown();
    } else {
      closeDropdown();
    }
  });

  minusBtn.addEventListener("click", () => {
    const cur = Number(qtyInput.value) || 1;
    qtyInput.value = Math.max(1, cur - 1);
    if (onUpdateTotal) onUpdateTotal();
  });
  plusBtn.addEventListener("click", () => {
    const cur = Number(qtyInput.value) || 1;
    qtyInput.value = cur + 1;
    if (onUpdateTotal) onUpdateTotal();
  });
  qtyInput.addEventListener("input", () => {
    if (onUpdateTotal) onUpdateTotal();
  });

  removeBtn.addEventListener("click", () => {
    row.remove();
    if (onUpdateTotal) onUpdateTotal();
  });

  if (onUpdateTotal) onUpdateTotal();
  return row;
}

$("#addItemRow").addEventListener("click", () => addItemRow());

function addItemRow(selectedStockId = null, qty = 1) {
  return renderSearchableItemRow({
    containerEl: $("#orderItemsList"),
    selectedStockId,
    qty,
    onUpdateTotal: updateOrderTotalPreview,
  });
}

function collectOrderItems() {
  return Array.from($("#orderItemsList").querySelectorAll(".item-row"))
    .map((row) => {
      const idInput = row.querySelector(".item-stock-id");
      const nameInput = row.querySelector(".item-stock-name");
      const priceInput = row.querySelector(".item-stock-price");
      const qtyInput = row.querySelector(".item-qty");

      if (idInput && idInput.value) {
        return {
          stockId: idInput.value,
          name: nameInput?.value || "Item",
          price: Number(priceInput?.value || 0),
          qty: Math.max(1, Number(qtyInput?.value) || 1),
        };
      }
      const select = row.querySelector(".item-stock-select");
      if (select) {
        const opt = select.options[select.selectedIndex];
        if (!opt || opt.disabled) return null;
        return {
          stockId: opt.value,
          name: opt.dataset.name,
          price: Number(opt.dataset.price),
          qty: Math.max(1, Number(row.querySelector(".item-qty")?.value) || 1),
        };
      }
      return null;
    })
    .filter(Boolean);
}

function updateOrderTotalPreview() {
  const items = collectOrderItems();
  const itemsTotal = items.reduce((sum, it) => sum + it.qty * it.price, 0);
  const shipping = Number($("#ordShipping")?.value) || 0;
  const discount = Number($("#ordDiscount")?.value) || 0;
  const grandTotal = Math.max(0, itemsTotal + shipping - discount);
  $("#orderTotalPreview").textContent = money(grandTotal) + " EGP";
}
$("#ordShipping").addEventListener("input", updateOrderTotalPreview);
$("#ordDiscount")?.addEventListener("input", updateOrderTotalPreview);

$("#orderForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const items = collectOrderItems();
  if (items.length === 0) { alert("Pick at least one item from stock."); return; }
  try {
    const created = await api("/api/orders", "POST", {
      id: $("#ordId").value.trim() || undefined,
      customerName: $("#ordCustomer").value.trim(),
      phone: $("#ordPhone").value.trim(),
      email: $("#ordEmail").value.trim() || null,
      address: $("#ordAddress").value.trim(),
      items,
      shippingPrice: $("#ordShipping").value,
      discount: $("#ordDiscount")?.value || 0,
      paymentStatus: $("#ordPayment").value,
      deliveryStatus: $("#ordDelivery").value,
    });
    if (created?.id) knownOrderIds.add(String(created.id));
    e.target.reset();
    $("#orderItemsList").innerHTML = "";
    $("#orderModal").classList.add("hidden");
    loadOrders();
    loadRevenue();
    loadStock();
  } catch (err) {
    alert(err.message);
  }
});

/* ─── EDIT ORDER MODAL ─────────────────────────────────────────── */
async function openEditOrderModal(orderId) {
  await refreshStockCache();
  const o = allOrders.find((item) => String(item.id) === String(orderId));
  if (!o) return;

  const qInput = $("#quickEditOrderInput");
  if (qInput) qInput.value = "";
  const qClear = $("#quickEditOrderClear");
  if (qClear) qClear.classList.add("hidden");
  const qDrop = $("#quickEditOrderDropdown");
  if (qDrop) qDrop.classList.add("hidden");

  const orderCode = formatOrderId(o.id);
  $("#editOrdId").value = o.id;
  $("#editOrdIdBadge").textContent = "#" + orderCode;
  $("#editOrdCustomer").value = o.customerName || "";
  $("#editOrdPhone").value = o.phone || "";
  $("#editOrdEmail").value = o.email || "";
  $("#editOrdAddress").value = o.address || "";
  $("#editOrdShipping").value = o.shippingPrice ?? 0;
  if ($("#editOrdDiscount")) $("#editOrdDiscount").value = o.discount ?? 0;
  $("#editOrdPayment").value = o.paymentStatus || "unpaid";
  $("#editOrdDelivery").value = o.deliveryStatus || "processing";

  const listEl = $("#editOrderItemsList");
  listEl.innerHTML = "";

  const orderItems = Array.isArray(o.items) ? o.items : [];
  if (orderItems.length > 0) {
    orderItems.forEach((it) => {
      const stockId = it.stockId || it.id || it.stockItemId;
      addEditItemRow(stockId, it.qty || 1, it.name, it.price);
    });
  } else {
    addEditItemRow();
  }

  updateEditOrderTotalPreview();
  $("#editOrderModal").classList.remove("hidden");
}

function addEditItemRow(selectedStockId = null, qty = 1, fallbackName = "", fallbackPrice = 0) {
  return renderSearchableItemRow({
    containerEl: $("#editOrderItemsList"),
    selectedStockId,
    qty,
    fallbackName,
    fallbackPrice,
    onUpdateTotal: updateEditOrderTotalPreview,
  });
}

$("#editAddItemRow").addEventListener("click", () => addEditItemRow());

function collectEditOrderItems() {
  return Array.from($("#editOrderItemsList").querySelectorAll(".item-row"))
    .map((row) => {
      const idInput = row.querySelector(".item-stock-id");
      const nameInput = row.querySelector(".item-stock-name");
      const priceInput = row.querySelector(".item-stock-price");
      const qtyInput = row.querySelector(".item-qty");

      if (idInput && idInput.value) {
        return {
          stockId: idInput.value,
          name: nameInput?.value || "Item",
          price: Number(priceInput?.value || 0),
          qty: Math.max(1, Number(qtyInput?.value) || 1),
        };
      }
      const select = row.querySelector(".item-stock-select");
      if (select) {
        const opt = select.options[select.selectedIndex];
        if (!opt || opt.disabled) return null;
        return {
          stockId: opt.value,
          name: opt.dataset.name,
          price: Number(opt.dataset.price),
          qty: Math.max(1, Number(row.querySelector(".item-qty")?.value) || 1),
        };
      }
      return null;
    })
    .filter(Boolean);
}

function updateEditOrderTotalPreview() {
  const items = collectEditOrderItems();
  const itemsTotal = items.reduce((sum, it) => sum + it.qty * it.price, 0);
  const shipping = Number($("#editOrdShipping")?.value) || 0;
  const discount = Number($("#editOrdDiscount")?.value) || 0;
  const grandTotal = Math.max(0, itemsTotal + shipping - discount);
  $("#editOrderTotalPreview").textContent = money(grandTotal) + " EGP";
}
$("#editOrdShipping").addEventListener("input", updateEditOrderTotalPreview);
$("#editOrdDiscount")?.addEventListener("input", updateEditOrderTotalPreview);

/* ─── QUICK ADD PRODUCT BAR HANDLER ────────────────────────────── */
function initQuickAddProductBar({ inputId, clearBtnId, dropdownId, containerId, onUpdateTotal }) {
  const input = document.getElementById(inputId);
  const clearBtn = document.getElementById(clearBtnId);
  const dropdown = document.getElementById(dropdownId);
  const container = document.getElementById(containerId);
  if (!input || !dropdown || !container) return;

  let activeIndex = -1;

  function render(query = "") {
    const q = String(query).trim().toLowerCase();
    const filtered = (stockCache || []).filter((s) => {
      if (!q) return true;
      const sku = (s.sku || "").toLowerCase();
      const name = (s.itemName || "").toLowerCase();
      const id = (s.id || "").toLowerCase();
      return name.includes(q) || sku.includes(q) || id.includes(q);
    });
    filtered.sort((a, b) => (b.quantity > 0 ? 1 : 0) - (a.quantity > 0 ? 1 : 0));

    dropdown.innerHTML = "";
    activeIndex = -1;

    if (filtered.length === 0) {
      dropdown.innerHTML = `<div class="picker-no-results">No products matching "${escapeHtml(q)}"</div>`;
      dropdown.classList.remove("hidden");
      return;
    }

    filtered.forEach((s, idx) => {
      const isOut = Number(s.quantity) <= 0;
      const sku = formatStockSku(s);
      const itemEl = document.createElement("div");
      itemEl.className = `picker-dropdown-item ${isOut ? 'out-of-stock' : ''}`;
      itemEl.dataset.idx = idx;

      const stockBadgeCls = isOut ? 'badge-out' : (s.quantity <= 5 ? 'badge-low' : 'badge-ok');
      const stockBadgeText = isOut ? 'Out of Stock' : `${s.quantity} in stock`;

      itemEl.innerHTML = `
        <div class="picker-item-main">
          <span class="picker-item-sku">${escapeHtml(sku)}</span>
          <span class="picker-item-name">${escapeHtml(s.itemName)}</span>
        </div>
        <div class="picker-item-meta">
          <span class="picker-item-stock ${stockBadgeCls}">${stockBadgeText}</span>
          <span class="picker-item-price">${money(s.price)} EGP</span>
        </div>
      `;

      itemEl.addEventListener("mousedown", (e) => {
        e.preventDefault();
        addOrIncrementItem(s);
      });

      dropdown.appendChild(itemEl);
    });
    dropdown.classList.remove("hidden");
  }

  function addOrIncrementItem(s) {
    const existingRows = Array.from(container.querySelectorAll(".item-row"));
    const match = existingRows.find((row) => {
      const idVal = row.querySelector(".item-stock-id")?.value;
      return idVal && String(idVal) === String(s.id);
    });

    if (match) {
      const qtyInput = match.querySelector(".item-qty");
      if (qtyInput) {
        qtyInput.value = (Number(qtyInput.value) || 1) + 1;
      }
      match.classList.remove("row-added-pulse");
      void match.offsetWidth;
      match.classList.add("row-added-pulse");
      match.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else {
      const emptyRow = existingRows.find((row) => {
        const idVal = row.querySelector(".item-stock-id")?.value;
        return !idVal;
      });
      if (emptyRow) {
        emptyRow.remove();
      }
      renderSearchableItemRow({
        containerEl: container,
        selectedStockId: s.id,
        qty: 1,
        onUpdateTotal,
      });
    }

    if (onUpdateTotal) onUpdateTotal();
    input.value = "";
    if (clearBtn) clearBtn.classList.add("hidden");
    dropdown.classList.add("hidden");
    input.focus();
  }

  input.addEventListener("focus", () => render(input.value));
  input.addEventListener("input", () => {
    if (clearBtn) clearBtn.classList.toggle("hidden", !input.value);
    render(input.value);
  });

  input.addEventListener("keydown", (e) => {
    const items = dropdown.querySelectorAll(".picker-dropdown-item");
    if (!items.length) {
      if (e.key === "Escape") dropdown.classList.add("hidden");
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      dropdown.classList.remove("hidden");
      activeIndex = (activeIndex + 1) % items.length;
      items.forEach((it, i) => it.classList.toggle("keyboard-active", i === activeIndex));
      if (items[activeIndex]) items[activeIndex].scrollIntoView({ block: "nearest" });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      dropdown.classList.remove("hidden");
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      items.forEach((it, i) => it.classList.toggle("keyboard-active", i === activeIndex));
      if (items[activeIndex]) items[activeIndex].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeIndex >= 0 && activeIndex < items.length) {
        items[activeIndex].dispatchEvent(new MouseEvent("mousedown"));
      } else if (items.length > 0) {
        items[0].dispatchEvent(new MouseEvent("mousedown"));
      }
    } else if (e.key === "Escape") {
      dropdown.classList.add("hidden");
    }
  });

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      input.value = "";
      clearBtn.classList.add("hidden");
      dropdown.classList.add("hidden");
      input.focus();
    });
  }
}

function initOrderQuickAddBars() {
  initQuickAddProductBar({
    inputId: "quickAddOrderInput",
    clearBtnId: "quickAddOrderClear",
    dropdownId: "quickAddOrderDropdown",
    containerId: "orderItemsList",
    onUpdateTotal: updateOrderTotalPreview,
  });

  initQuickAddProductBar({
    inputId: "quickEditOrderInput",
    clearBtnId: "quickEditOrderClear",
    dropdownId: "quickEditOrderDropdown",
    containerId: "editOrderItemsList",
    onUpdateTotal: updateEditOrderTotalPreview,
  });
}

document.addEventListener("click", (e) => {
  if (!e.target.closest(".searchable-picker-wrap") && !e.target.closest(".quick-add-product-bar")) {
    document.querySelectorAll(".picker-dropdown-menu, .quick-add-dropdown").forEach((el) => {
      el.classList.add("hidden");
    });
  }
});

/* ─── RESTOCK EVERYTHING MODAL LOGIC ───────────────────────────── */
function initRestockAllModal() {
  const openBtn = $("#openRestockAllBtn");
  const modal = $("#restockAllModal");
  const form = $("#restockAllForm");
  const qtyInput = $("#restockQtyInput");
  const minusBtn = $("#restockQtyMinus");
  const plusBtn = $("#restockQtyPlus");
  const modeGrid = $("#restockModeGrid");
  const scopePills = $("#restockScopePills");
  const presetChips = $("#restockPresetChips");
  const summaryText = $("#restockSummaryText");
  const previewBadge = $("#restockTargetPreviewBadge");
  const submitBtnText = $("#restockSubmitBtnText");

  if (!openBtn || !modal || !form) return;

  let currentMode = "add";

  function updateSummary() {
    const qty = Math.max(0, parseInt(qtyInput.value, 10) || 0);
    const scopeRadio = form.querySelector('input[name="restockScope"]:checked');
    const scope = scopeRadio ? scopeRadio.value : "all";

    const totalProducts = (allStock || []).length;
    const outStockItems = (allStock || []).filter((s) => Number(s.quantity) <= 0);
    const lowStockItems = (allStock || []).filter((s) => Number(s.quantity) <= 5);

    let targetCount = totalProducts;
    let scopeLabel = "All Products";
    if (scope === "out_stock" || scope === "no_stock") {
      targetCount = outStockItems.length;
      scopeLabel = "No Stock";
    } else if (scope === "low_stock") {
      targetCount = lowStockItems.length;
      scopeLabel = "Low Stock";
    }

    const currentUnits = (allStock || []).reduce((sum, s) => sum + (Number(s.quantity) || 0), 0);
    let projectedUnits = currentUnits;

    if (currentMode === "add") {
      projectedUnits = currentUnits + (targetCount * qty);
      submitBtnText.textContent = `Add +${qty} to ${targetCount} ${targetCount === 1 ? 'Product' : 'Products'}`;
      if (scope === "out_stock" || scope === "no_stock") {
        summaryText.innerHTML = `Adding <b>+${qty} units</b> to <b>${targetCount} out-of-stock product${targetCount === 1 ? '' : 's'}</b>. Warehouse stock will increase from <b>${currentUnits}</b> to <b>${projectedUnits} units</b>.`;
      } else if (scope === "low_stock") {
        summaryText.innerHTML = `Adding <b>+${qty} units</b> to <b>${targetCount} low-stock product${targetCount === 1 ? '' : 's'}</b>. Warehouse stock will increase from <b>${currentUnits}</b> to <b>${projectedUnits} units</b>.`;
      } else {
        summaryText.innerHTML = `Adding <b>+${qty} units</b> to <b>${targetCount} product${targetCount === 1 ? '' : 's'}</b>. Warehouse stock will increase from <b>${currentUnits}</b> to <b>${projectedUnits} units</b>.`;
      }
    } else if (currentMode === "deduct") {
      let itemsToDeduct = (allStock || []);
      if (scope === "out_stock" || scope === "no_stock") {
        itemsToDeduct = outStockItems;
      } else if (scope === "low_stock") {
        itemsToDeduct = lowStockItems;
      }

      const deductTotal = itemsToDeduct.reduce((sum, s) => sum + Math.min(Math.max(0, Number(s.quantity) || 0), qty), 0);
      projectedUnits = Math.max(0, currentUnits - deductTotal);

      submitBtnText.textContent = `Deduct -${qty} from ${targetCount} ${targetCount === 1 ? 'Product' : 'Products'}`;
      if (scope === "out_stock" || scope === "no_stock") {
        summaryText.innerHTML = `Deducting from <b>${targetCount} out-of-stock product${targetCount === 1 ? '' : 's'}</b>. Quantities are already 0 and cannot go negative. Warehouse stock remains <b>${currentUnits} units</b>.`;
      } else {
        summaryText.innerHTML = `Deducting up to <b>-${qty} units</b> from <b>${targetCount} product${targetCount === 1 ? '' : 's'}</b> (floored at 0). Warehouse stock will decrease from <b>${currentUnits}</b> to <b>${projectedUnits} units</b> (-${deductTotal} total deducted).`;
      }
    } else {
      if (scope === "out_stock" || scope === "no_stock") {
        projectedUnits = currentUnits + (targetCount * qty);
        summaryText.innerHTML = `Setting <b>${targetCount} out-of-stock product${targetCount === 1 ? '' : 's'}</b> to exactly <b>${qty} units</b>. Warehouse inventory will be <b>${projectedUnits} total units</b>.`;
      } else if (scope === "low_stock") {
        const diff = lowStockItems.reduce((sum, s) => sum + (qty - (Number(s.quantity) || 0)), 0);
        projectedUnits = Math.max(0, currentUnits + diff);
        summaryText.innerHTML = `Setting <b>${targetCount} low-stock product${targetCount === 1 ? '' : 's'}</b> to exactly <b>${qty} units</b>. Warehouse inventory will be <b>${projectedUnits} total units</b>.`;
      } else {
        projectedUnits = targetCount * qty;
        summaryText.innerHTML = `Setting <b>${targetCount} product${targetCount === 1 ? '' : 's'}</b> to exactly <b>${qty} units</b>. Warehouse inventory will be <b>${projectedUnits} total units</b>.`;
      }
      submitBtnText.textContent = `Set ${targetCount} ${targetCount === 1 ? 'Product' : 'Products'} to ${qty} Units`;
    }

    if (previewBadge) {
      previewBadge.textContent = `${targetCount} products targeted (${scopeLabel})`;
    }
  }

  function updatePresetChipLabels(mode) {
    if (!presetChips) return;
    presetChips.querySelectorAll(".restock-preset-chip").forEach((chip) => {
      const q = chip.dataset.qty;
      if (q === "0") {
        chip.textContent = mode === "set" ? "0 (Zero Out)" : "0";
      } else if (mode === "deduct") {
        chip.textContent = `-${q}`;
      } else if (mode === "add") {
        chip.textContent = `+${q}`;
      } else {
        chip.textContent = q;
      }
    });
  }

  openBtn.addEventListener("click", () => {
    const totalProducts = (allStock || []).length;
    const outCount = (allStock || []).filter((s) => Number(s.quantity) <= 0).length;
    const lowCount = (allStock || []).filter((s) => Number(s.quantity) <= 5).length;

    const allCountEl = $("#restockScopeAllCount");
    const outCountEl = $("#restockScopeOutCount");
    const lowCountEl = $("#restockScopeLowCount");
    if (allCountEl) allCountEl.textContent = totalProducts;
    if (outCountEl) outCountEl.textContent = outCount;
    if (lowCountEl) lowCountEl.textContent = lowCount;

    qtyInput.value = "50";
    currentMode = "add";
    if (modeGrid) {
      modeGrid.querySelectorAll(".restock-mode-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.mode === "add");
      });
    }
    if (scopePills) {
      scopePills.querySelectorAll(".restock-scope-pill").forEach((p) => {
        const radio = p.querySelector("input");
        if (radio && radio.value === "all") {
          radio.checked = true;
          p.classList.add("active");
        } else {
          p.classList.remove("active");
        }
      });
    }
    if (presetChips) {
      presetChips.querySelectorAll(".restock-preset-chip").forEach((c) => {
        c.classList.toggle("active", c.dataset.qty === "50");
      });
    }

    updatePresetChipLabels("add");
    updateSummary();
    modal.classList.remove("hidden");
  });

  if (minusBtn) {
    minusBtn.addEventListener("click", () => {
      const cur = parseInt(qtyInput.value, 10) || 10;
      qtyInput.value = Math.max(1, cur - 10);
      updateSummary();
    });
  }

  if (plusBtn) {
    plusBtn.addEventListener("click", () => {
      const cur = parseInt(qtyInput.value, 10) || 0;
      qtyInput.value = cur + 10;
      updateSummary();
    });
  }

  if (qtyInput) {
    qtyInput.addEventListener("input", updateSummary);
  }

  if (scopePills) {
    scopePills.addEventListener("change", () => {
      scopePills.querySelectorAll(".restock-scope-pill").forEach((p) => {
        const radio = p.querySelector("input");
        p.classList.toggle("active", radio?.checked);
      });
      updateSummary();
    });
  }

  if (modeGrid) {
    modeGrid.querySelectorAll(".restock-mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        modeGrid.querySelectorAll(".restock-mode-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentMode = btn.dataset.mode;
        updatePresetChipLabels(currentMode);
        updateSummary();
      });
    });
  }

  if (presetChips) {
    presetChips.querySelectorAll(".restock-preset-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        presetChips.querySelectorAll(".restock-preset-chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        qtyInput.value = chip.dataset.qty;
        updateSummary();
      });
    });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const qty = parseInt(qtyInput.value, 10);
    if (isNaN(qty) || qty < 0) {
      alert("Please enter a valid quantity.");
      return;
    }
    const scopeRadio = form.querySelector('input[name="restockScope"]:checked');
    const scope = scopeRadio ? scopeRadio.value : "all";
    const onlyNeedingRestock = scope === "low_stock";

    const submitBtn = $("#restockAllSubmitBtn");
    const originalText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span>Restocking...</span>`;

    try {
      const res = await api("/api/stock/restock-all", "POST", {
        mode: currentMode,
        quantity: qty,
        scope,
        onlyNeedingRestock,
        threshold: 5,
      });

      modal.classList.add("hidden");

      try {
        await loadStock();
      } catch (loadErr) {
        console.warn("Could not reload stock immediately:", loadErr);
      }

      let actionDesc = "";
      if (currentMode === "add") actionDesc = `Added +${qty} units to`;
      else if (currentMode === "deduct") actionDesc = `Deducted -${qty} units from`;
      else actionDesc = `Set to ${qty} units for`;

      showSystemToast({
        title: currentMode === "deduct" ? "Inventory Deducted!" : "Inventory Restocked!",
        message: `${actionDesc} ${res.updatedCount || (allStock || []).length} products.`,
        duration: 3500,
      });
    } catch (err) {
      alert(err.message || "Failed to restock products.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalText;
    }
  });
}

$("#editOrderForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const orderId = $("#editOrdId").value;
  if (!orderId) return;

  const items = collectEditOrderItems();
  if (items.length === 0) { alert("Pick at least one item from stock."); return; }

  try {
    await api(`/api/orders/${orderId}`, "PUT", {
      customerName: $("#editOrdCustomer").value.trim(),
      phone: $("#editOrdPhone").value.trim(),
      email: $("#editOrdEmail").value.trim() || null,
      address: $("#editOrdAddress").value.trim(),
      items,
      shippingPrice: Number($("#editOrdShipping").value) || 0,
      discount: Number($("#editOrdDiscount")?.value) || 0,
      paymentStatus: $("#editOrdPayment").value,
      deliveryStatus: $("#editOrdDelivery").value,
    });

    $("#editOrderModal").classList.add("hidden");
    await loadOrders();
    await loadRevenue();
    await loadStock(); // refresh stock after reconciliation

    // If order details modal was open for this order, refresh its content
    if (activeOrderDetailId && String(activeOrderDetailId) === String(orderId)) {
      openOrderDetail(orderId);
    }
  } catch (err) {
    alert("Could not update order: " + err.message);
  }
});

/* ─── STOCK ────────────────────────────────────────────────────── */
let allStock = [];
let activeStockDetailId = null;
let activeBarcodeStockItem = null;

function openStockDetail(stockId) {
  const s = allStock.find((item) => String(item.id) === String(stockId));
  if (!s) return;
  activeStockDetailId = s.id;

  const sku = formatStockSku(s);
  $("#modalStockName").value = s.itemName;
  $("#modalStockSku").value = sku;
  $("#modalStockPrice").value = s.price;
  $("#modalStockQty").value = s.quantity;

  const skuBadge = $("#stockDetailBarcodeSkuBadge");
  if (skuBadge) skuBadge.textContent = sku;

  const barcodeSvgWrap = $("#stockDetailBarcodeSvg");
  if (barcodeSvgWrap) {
    barcodeSvgWrap.innerHTML = generateCode128BarcodeSVG(sku, {
      moduleWidth: 2,
      barHeight: 46,
      showText: true,
      displayText: sku,
    });
  }

  const printBtn = $("#modalStockPrintBarcodesBtn");
  if (printBtn) {
    printBtn.onclick = () => {
      $("#stockDetailModal").classList.add("hidden");
      openStockBarcodeModal(s.id);
    };
  }

  if (me.role !== "founder") {
    $("#modalStockName").disabled = true;
    $("#modalStockSku").disabled = true;
    $("#modalStockPrice").disabled = true;
  } else {
    $("#modalStockName").disabled = false;
    $("#modalStockSku").disabled = false;
    $("#modalStockPrice").disabled = false;
  }

  const delWrap = $("#modalStockDeleteWrap");
  if (me.role === "founder") {
    delWrap.style.display = "block";
    $("#modalStockDeleteBtn").onclick = async () => {
      if (confirm("Remove this item from stock permanently?")) {
        await api(`/api/stock/${s.id}`, "DELETE");
        $("#stockDetailModal").classList.add("hidden");
        loadStock();
      }
    };
  } else {
    delWrap.style.display = "none";
  }

  $("#stockDetailModal").classList.remove("hidden");
}

$("#modalStockQtyMinus").addEventListener("click", () => {
  const input = $("#modalStockQty");
  const val = Math.max(0, (Number(input.value) || 0) - 1);
  input.value = val;
});

$("#modalStockQtyPlus").addEventListener("click", () => {
  const input = $("#modalStockQty");
  input.value = (Number(input.value) || 0) + 1;
});

$("#stockDetailForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeStockDetailId) return;
  try {
    const payload = me.role === "founder"
      ? {
          itemName: $("#modalStockName").value.trim(),
          sku: $("#modalStockSku").value.trim(),
          price: Number($("#modalStockPrice").value),
          quantity: Number($("#modalStockQty").value),
        }
      : {
          quantity: Number($("#modalStockQty").value),
        };
    await api(`/api/stock/${activeStockDetailId}`, "PUT", payload);
    $("#stockDetailModal").classList.add("hidden");
    loadStock();
  } catch (err) {
    alert(err.message);
  }
});

/* ─── STOCK STATE & HELPERS ────────────────────────────────────── */
let stockActiveFilter = "all";
let stockSearchQuery = "";
let stockActiveSort = "name_asc";
let stockActiveView = localStorage.getItem("static_stock_view") || "table";
const stockDebounceTimers = new Map();
let isStockEventsBound = false;

function getStockStatus(qty) {
  const q = Number(qty || 0);
  if (q <= 0) {
    return {
      status: "out_stock",
      label: "Out of stock",
      badgeClass: "stock-status-badge out-stock",
      dotClass: "stock-dot-danger",
      percent: 0,
    };
  }
  if (q <= 5) {
    return {
      status: "low_stock",
      label: `Low: ${q} left`,
      badgeClass: "stock-status-badge low-stock",
      dotClass: "stock-dot-warning",
      percent: Math.min(100, Math.round((q / 20) * 100)),
    };
  }
  return {
    status: "in_stock",
    label: `${q} in stock`,
    badgeClass: "stock-status-badge in-stock",
    dotClass: "stock-dot-success",
    percent: Math.min(100, Math.round((q / 20) * 100)),
  };
}

function getStockCategoryPill(item) {
  const sku = formatStockSku(item).toLowerCase();
  const name = String(item.itemName || "").toLowerCase();
  if (sku.startsWith("stk") || sku.startsWith("ssh") || name.includes("sticker")) {
    return `<span class="stock-cat-pill cat-stickers">Stickers</span>`;
  }
  if (sku.startsWith("ptr") || name.includes("poster")) {
    return `<span class="stock-cat-pill cat-posters">Posters</span>`;
  }
  if (sku.startsWith("mls") || name.includes("mail")) {
    return `<span class="stock-cat-pill cat-mail">Mail Sub</span>`;
  }
  return `<span class="stock-cat-pill cat-general">Product</span>`;
}

function renderStockKPIs() {
  const totalProducts = allStock.length;
  const totalUnits = allStock.reduce((sum, s) => sum + Number(s.quantity || 0), 0);
  const totalValuation = allStock.reduce((sum, s) => sum + (Number(s.quantity || 0) * Number(s.price || 0)), 0);

  const inStockCount = allStock.filter((s) => Number(s.quantity || 0) > 5).length;
  const lowStockCount = allStock.filter((s) => Number(s.quantity || 0) > 0 && Number(s.quantity || 0) <= 5).length;
  const outStockCount = allStock.filter((s) => Number(s.quantity || 0) <= 0).length;
  const alertCount = lowStockCount + outStockCount;

  const kpiProducts = $("#stockKpiTotalProducts");
  if (kpiProducts) kpiProducts.textContent = `${totalProducts} item${totalProducts === 1 ? "" : "s"}`;

  const kpiUnits = $("#stockKpiTotalUnits");
  if (kpiUnits) kpiUnits.textContent = `${totalUnits.toLocaleString()} units`;

  const kpiVal = $("#stockKpiTotalValue");
  if (kpiVal) kpiVal.textContent = money(totalValuation) + " EGP";

  const kpiAlert = $("#stockKpiAlertCount");
  if (kpiAlert) kpiAlert.textContent = alertCount === 1 ? "1 item" : `${alertCount} items`;

  const alertCard = $("#stockKpiAlertCard");
  if (alertCard) alertCard.classList.toggle("has-alerts", alertCount > 0);

  const cAll = $("#countStockAll");
  if (cAll) cAll.textContent = totalProducts;
  const cIn = $("#countStockIn");
  if (cIn) cIn.textContent = inStockCount;
  const cLow = $("#countStockLow");
  if (cLow) cLow.textContent = lowStockCount;
  const cOut = $("#countStockOut");
  if (cOut) cOut.textContent = outStockCount;
}

function saveStockQuantityDebounced(stockId, newQty) {
  if (stockDebounceTimers.has(stockId)) {
    clearTimeout(stockDebounceTimers.get(stockId));
  }
  const timer = setTimeout(async () => {
    try {
      await api(`/api/stock/${stockId}`, "PUT", { quantity: Number(newQty) });
      stockDebounceTimers.delete(stockId);
      stockCache = allStock;
    } catch (err) {
      console.error("Failed to save stock quantity:", err);
      loadStock();
    }
  }, 320);
  stockDebounceTimers.set(stockId, timer);
}

function changeStockQty(stockId, delta) {
  const item = allStock.find((s) => String(s.id) === String(stockId));
  if (!item) return;

  const newQty = Math.max(0, (Number(item.quantity) || 0) + delta);
  item.quantity = newQty;

  document.querySelectorAll(`input[data-qty-id="${stockId}"]`).forEach((input) => {
    input.value = newQty;
  });

  const status = getStockStatus(newQty);

  const row = document.querySelector(`tr[data-stock-row-id="${stockId}"]`);
  if (row) {
    const statusWrap = row.querySelector(".stock-status-badge-wrap") || row.querySelector(".stock-status-cell");
    if (statusWrap) {
      statusWrap.innerHTML = `<span class="stock-status-badge ${status.badgeClass}"><span class="stock-dot ${status.dotClass}"></span><span class="stock-status-text">${status.label}</span></span>`;
    }
    const valCell = row.querySelector(".stock-val-cell");
    if (valCell) {
      valCell.textContent = `Val: ${money(newQty * Number(item.price || 0))} EGP`;
    }
  }

  const card = document.querySelector(`div[data-stock-card-id="${stockId}"]`);
  if (card) {
    const cardStatus = card.querySelector(".stock-card-status");
    if (cardStatus) {
      cardStatus.className = `stock-card-status ${status.badgeClass}`;
      cardStatus.innerHTML = `<span class="stock-dot ${status.dotClass}"></span>${status.label}`;
    }
    const cardVal = card.querySelector(".stock-card-valuation-val");
    if (cardVal) {
      cardVal.textContent = money(newQty * Number(item.price || 0)) + " EGP";
    }
  }

  renderStockKPIs();
  saveStockQuantityDebounced(stockId, newQty);
}

function renderStockTableView(items) {
  const body = $("#stockBody");
  if (!body) return;
  body.innerHTML = "";

  items.forEach((s) => {
    const sku = formatStockSku(s);
    const status = getStockStatus(s.quantity);
    const catPill = getStockCategoryPill(s);
    const initial = (s.itemName || "P").trim().charAt(0).toUpperCase();
    const valuation = Number(s.quantity || 0) * Number(s.price || 0);

    const tr = document.createElement("tr");
    tr.className = "clickable-row stock-item-row";
    tr.setAttribute("data-stock-row-id", String(s.id));
    tr.innerHTML = `
      <td class="stock-col-product" data-label="Product & Status">
        <div class="stock-item-info">
          <div class="stock-item-avatar">${escapeHtml(initial)}</div>
          <div class="stock-item-names">
            <div class="stock-item-name" title="${escapeHtml(s.itemName)}">${escapeHtml(s.itemName)}</div>
            <div class="stock-item-sub">
              ${catPill}
              <span class="stock-sku-badge" title="SKU: ${escapeHtml(sku)}">${escapeHtml(sku)}</span>
              <span class="stock-status-badge-wrap">
                <span class="stock-status-badge ${status.badgeClass}">
                  <span class="stock-dot ${status.dotClass}"></span>
                  <span class="stock-status-text">${status.label}</span>
                </span>
              </span>
            </div>
          </div>
        </div>
      </td>
      <td class="stock-col-qty" data-label="Stock Level">
        <div class="stock-stepper">
          <button type="button" class="stock-step-btn minus" data-step-minus="${s.id}" title="Decrease quantity">−</button>
          <input type="number" min="0" value="${s.quantity}" data-qty-id="${s.id}" class="stock-step-input" />
          <button type="button" class="stock-step-btn plus" data-step-plus="${s.id}" title="Increase quantity">+</button>
        </div>
      </td>
      <td class="stock-col-price" data-label="Price & Valuation">
        <div class="stock-price-block">
          <div class="stock-unit-price">${money(s.price)} <small>EGP</small></div>
          <div class="stock-val-sub stock-val-cell" title="Total inventory valuation: ${money(valuation)} EGP">Val: ${money(valuation)} EGP</div>
        </div>
      </td>
      <td class="stock-col-actions" data-label="Actions">
        <div class="stock-row-actions">
          <button type="button" class="barcode-action-btn sm" data-barcode-stock="${s.id}" title="Print Barcode Labels">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8v8"/><path d="M10 8v8"/><path d="M14 8v8"/><path d="M17 8v8"/></svg>
            <span class="stock-action-btn-text">Labels</span>
          </button>
          <button type="button" class="icon-btn edit-stock-row-btn" data-edit-stock="${s.id}" title="Edit Product Details">
            <svg viewBox="0 0 20 20" fill="currentColor" width="13" height="13"><path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z"/></svg>
          </button>
          ${me.role === "founder" ? `<button type="button" class="icon-btn danger-hover" data-del-stock="${s.id}" title="Delete item">✕</button>` : ""}
        </div>
      </td>
    `;

    tr.addEventListener("click", (evt) => {
      if (
        evt.target.closest("input") ||
        evt.target.closest("button") ||
        evt.target.closest(".stock-stepper") ||
        evt.target.closest(".stock-row-actions")
      ) return;
      openStockDetail(s.id);
    });

    body.appendChild(tr);
  });

  attachStockInteractiveListeners(body);
}

function renderStockGridView(items) {
  const container = $("#stockCardsGrid");
  if (!container) return;
  container.innerHTML = "";

  items.forEach((s) => {
    const sku = formatStockSku(s);
    const status = getStockStatus(s.quantity);
    const catPill = getStockCategoryPill(s);
    const initial = (s.itemName || "P").trim().charAt(0).toUpperCase();
    const valuation = Number(s.quantity || 0) * Number(s.price || 0);

    const card = document.createElement("div");
    card.className = "stock-grid-card";
    card.setAttribute("data-stock-card-id", String(s.id));
    card.innerHTML = `
      <div class="stock-grid-card-top">
        <div class="stock-card-info">
          <div class="stock-item-avatar lg">${escapeHtml(initial)}</div>
          <div class="stock-card-title-box">
            <div class="stock-card-name" title="${escapeHtml(s.itemName)}">${escapeHtml(s.itemName)}</div>
            <div class="stock-card-meta">
              <span class="stock-sku-badge">${escapeHtml(sku)}</span>
              ${catPill}
            </div>
          </div>
        </div>
        <span class="stock-card-status ${status.badgeClass}">
          <span class="stock-dot ${status.dotClass}"></span>${status.label}
        </span>
      </div>

      <div class="stock-grid-card-metrics">
        <div class="stock-card-metric">
          <span class="stock-metric-label">Unit Price</span>
          <span class="stock-metric-val">${money(s.price)} <small>EGP</small></span>
        </div>
        <div class="stock-card-metric">
          <span class="stock-metric-label">Valuation</span>
          <span class="stock-metric-val stock-card-valuation-val" style="color:var(--accent);font-weight:700;">${money(valuation)} <small>EGP</small></span>
        </div>
      </div>

      <div class="stock-grid-card-qty-row">
        <span class="stock-metric-label" style="font-weight:600;color:var(--text);">Inventory:</span>
        <div class="stock-stepper">
          <button type="button" class="stock-step-btn minus" data-step-minus="${s.id}" title="Decrease quantity">−</button>
          <input type="number" min="0" value="${s.quantity}" data-qty-id="${s.id}" class="stock-step-input" />
          <button type="button" class="stock-step-btn plus" data-step-plus="${s.id}" title="Increase quantity">+</button>
        </div>
      </div>

      <div class="stock-grid-card-footer">
        <button type="button" class="barcode-action-btn" data-barcode-stock="${s.id}" title="Print Barcode Labels">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8v8"/><path d="M10 8v8"/><path d="M14 8v8"/><path d="M17 8v8"/></svg>
          <span>Print Labels</span>
        </button>
        <div style="display:flex;gap:6px;align-items:center;">
          <button type="button" class="ghost-btn stock-edit-btn" data-edit-stock="${s.id}">Edit</button>
          ${me.role === "founder" ? `<button type="button" class="icon-btn danger-hover" data-del-stock="${s.id}" title="Delete item">✕</button>` : ""}
        </div>
      </div>
    `;

    card.addEventListener("click", (evt) => {
      if (
        evt.target.closest("input") ||
        evt.target.closest("button") ||
        evt.target.closest(".stock-stepper") ||
        evt.target.closest(".stock-grid-card-footer")
      ) return;
      openStockDetail(s.id);
    });

    container.appendChild(card);
  });

  attachStockInteractiveListeners(container);
}

function attachStockInteractiveListeners(parent) {
  parent.querySelectorAll("[data-step-plus]").forEach((btn) => {
    btn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      changeStockQty(btn.dataset.stepPlus, 1);
    });
  });

  parent.querySelectorAll("[data-step-minus]").forEach((btn) => {
    btn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      changeStockQty(btn.dataset.stepMinus, -1);
    });
  });

  parent.querySelectorAll("input[data-qty-id]").forEach((input) => {
    input.addEventListener("change", (evt) => {
      evt.stopPropagation();
      const val = Math.max(0, parseInt(input.value, 10) || 0);
      const s = allStock.find((item) => String(item.id) === String(input.dataset.qtyId));
      if (s) {
        s.quantity = val;
        renderStockKPIs();
        saveStockQuantityDebounced(s.id, val);
      }
    });
    input.addEventListener("click", (evt) => evt.stopPropagation());
  });

  parent.querySelectorAll("[data-edit-stock]").forEach((btn) => {
    btn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      openStockDetail(btn.dataset.editStock);
    });
  });

  parent.querySelectorAll("[data-del-stock]").forEach((btn) => {
    btn.addEventListener("click", async (evt) => {
      evt.stopPropagation();
      if (confirm("Remove this item from stock?")) {
        await api(`/api/stock/${btn.dataset.delStock}`, "DELETE");
        loadStock();
      }
    });
  });

  parent.querySelectorAll("[data-barcode-stock]").forEach((btn) => {
    btn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      openStockBarcodeModal(btn.dataset.barcodeStock);
    });
  });
}

function bindStockToolbarEvents() {
  if (isStockEventsBound) return;
  isStockEventsBound = true;

  const searchInput = $("#stockSearchInput");
  const searchClear = $("#stockSearchClear");

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      stockSearchQuery = searchInput.value;
      if (searchClear) searchClear.classList.toggle("hidden", !stockSearchQuery);
      renderStock();
    });
  }

  if (searchClear && searchInput) {
    searchClear.addEventListener("click", () => {
      searchInput.value = "";
      stockSearchQuery = "";
      searchClear.classList.add("hidden");
      searchInput.focus();
      renderStock();
    });
  }

  document.querySelectorAll("#stockFilterChips .stock-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#stockFilterChips .stock-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      stockActiveFilter = chip.dataset.stockFilter || "all";
      renderStock();
    });
  });

  document.querySelectorAll("#stockSummaryGrid .stock-kpi-card").forEach((card) => {
    card.addEventListener("click", () => {
      const kpiType = card.dataset.stockKpi;
      let targetFilter = "all";
      if (kpiType === "in_stock") targetFilter = "in_stock";
      else if (kpiType === "alert") targetFilter = "low_stock";
      else targetFilter = "all";

      const targetChip = document.querySelector(`#stockFilterChips [data-stock-filter="${targetFilter}"]`);
      if (targetChip) {
        targetChip.click();
      } else {
        stockActiveFilter = targetFilter;
        renderStock();
      }
    });
  });

  const sortSelect = $("#stockSortSelect");
  if (sortSelect) {
    sortSelect.addEventListener("change", () => {
      stockActiveSort = sortSelect.value || "name_asc";
      renderStock();
    });
  }

  const viewTableBtn = $("#stockViewTableBtn");
  const viewGridBtn = $("#stockViewGridBtn");

  if (viewTableBtn && viewGridBtn) {
    viewTableBtn.addEventListener("click", () => {
      stockActiveView = "table";
      localStorage.setItem("static_stock_view", "table");
      viewTableBtn.classList.add("active");
      viewGridBtn.classList.remove("active");
      renderStock();
    });

    viewGridBtn.addEventListener("click", () => {
      stockActiveView = "grid";
      localStorage.setItem("static_stock_view", "grid");
      viewGridBtn.classList.add("active");
      viewTableBtn.classList.remove("active");
      renderStock();
    });

    if (stockActiveView === "grid") {
      viewGridBtn.classList.add("active");
      viewTableBtn.classList.remove("active");
    } else {
      viewTableBtn.classList.add("active");
      viewGridBtn.classList.remove("active");
    }
  }

  const resetBtn = $("#stockResetFiltersBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      if (searchInput) searchInput.value = "";
      stockSearchQuery = "";
      if (searchClear) searchClear.classList.add("hidden");
      const allChip = document.querySelector('#stockFilterChips [data-stock-filter="all"]');
      if (allChip) allChip.click();
      else {
        stockActiveFilter = "all";
        renderStock();
      }
    });
  }
}

function renderStock() {
  renderStockKPIs();

  const emptyEl = $("#stockEmpty");
  const noResultsEl = $("#stockNoResults");
  const tableWrap = $("#stockTableWrap");
  const gridWrap = $("#stockGridWrap");

  if (!allStock || allStock.length === 0) {
    if (emptyEl) emptyEl.classList.remove("hidden");
    if (noResultsEl) noResultsEl.classList.add("hidden");
    if (tableWrap) tableWrap.classList.add("hidden");
    if (gridWrap) gridWrap.classList.add("hidden");
    return;
  }
  if (emptyEl) emptyEl.classList.add("hidden");

  const q = (stockSearchQuery || "").toLowerCase().trim();
  let filtered = allStock.filter((s) => {
    const qty = Number(s.quantity || 0);

    if (stockActiveFilter === "in_stock" && qty <= 5) return false;
    if (stockActiveFilter === "low_stock" && (qty <= 0 || qty > 5)) return false;
    if (stockActiveFilter === "out_stock" && qty > 0) return false;
    if (stockActiveFilter === "alert" && qty > 5) return false;

    if (q) {
      const sku = formatStockSku(s).toLowerCase();
      const name = String(s.itemName || "").toLowerCase();
      const rawId = String(s.id || "").toLowerCase();
      if (!name.includes(q) && !sku.includes(q) && !rawId.includes(q)) {
        return false;
      }
    }
    return true;
  });

  if (filtered.length === 0) {
    if (noResultsEl) noResultsEl.classList.remove("hidden");
    if (tableWrap) tableWrap.classList.add("hidden");
    if (gridWrap) gridWrap.classList.add("hidden");
    return;
  }
  if (noResultsEl) noResultsEl.classList.add("hidden");

  filtered.sort((a, b) => {
    const nameA = String(a.itemName || "");
    const nameB = String(b.itemName || "");
    const qtyA = Number(a.quantity || 0);
    const qtyB = Number(b.quantity || 0);
    const priceA = Number(a.price || 0);
    const priceB = Number(b.price || 0);

    switch (stockActiveSort) {
      case "name_desc":
        return nameB.localeCompare(nameA);
      case "qty_asc":
        return qtyA - qtyB;
      case "qty_desc":
        return qtyB - qtyA;
      case "price_desc":
        return priceB - priceA;
      case "price_asc":
        return priceA - priceB;
      case "name_asc":
      default:
        return nameA.localeCompare(nameB);
    }
  });

  if (stockActiveView === "grid") {
    if (tableWrap) tableWrap.classList.add("hidden");
    if (gridWrap) gridWrap.classList.remove("hidden");
    renderStockGridView(filtered);
  } else {
    if (tableWrap) tableWrap.classList.remove("hidden");
    if (gridWrap) gridWrap.classList.add("hidden");
    renderStockTableView(filtered);
  }
}

async function loadStock() {
  allStock = await api("/api/stock");
  stockCache = allStock;
  bindStockToolbarEvents();
  renderStock();
}

$("#openAddStock").addEventListener("click", () => {
  $("#stkName").value = "";
  $("#stkSku").value = "";
  $("#stkQty").value = "0";
  $("#stkPrice").value = "0";
  $("#stockModal").classList.remove("hidden");
});

$("#stockForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  await api("/api/stock", "POST", {
    itemName: $("#stkName").value.trim(),
    sku: $("#stkSku").value.trim() || undefined,
    quantity: Number($("#stkQty").value),
    price: Number($("#stkPrice").value),
  });
  e.target.reset();
  $("#stockModal").classList.add("hidden");
  loadStock();
});

/* ─── PRINT STOCK BARCODES MODAL & GENERATION ──────────────────── */
function openStockBarcodeModal(stockId) {
  const s = allStock.find((item) => String(item.id) === String(stockId));
  if (!s) return;
  activeBarcodeStockItem = s;

  const sku = formatStockSku(s);
  $("#barcodeModalItemName").textContent = s.itemName;
  $("#barcodeModalSku").textContent = sku;
  $("#barcodeModalPrice").textContent = money(s.price) + " EGP";
  $("#barcodeModalStock").textContent = `Qty: ${s.quantity} in stock`;

  const matchChip = $("#barcodeChipMatchStock");
  if (matchChip) {
    matchChip.textContent = s.quantity > 0 ? `Stock (${s.quantity})` : "Stock (0)";
  }

  updateBarcodeLivePreview();
  $("#stockBarcodeModal").classList.remove("hidden");
}

function updateBarcodeLivePreview() {
  if (!activeBarcodeStockItem) return;
  const s = activeBarcodeStockItem;
  const sku = formatStockSku(s);

  const showBrand  = $("#optShowBrand")?.checked ?? true;
  const showIg     = $("#optShowIg")?.checked ?? true;
  const showName   = $("#optShowName")?.checked ?? true;
  const showPrice  = $("#optShowPrice")?.checked ?? true;
  const showSku    = $("#optShowSku")?.checked ?? true;
  const showBorder = $("#optShowBorder")?.checked ?? true;

  const qtyInput = $("#barcodePrintQty");
  let qty = parseInt(qtyInput.value, 10);
  if (isNaN(qty) || qty < 1) qty = 1;

  const layout = $("#barcodeSheetLayout")?.value || "a4-60";

  // Calculate pages estimate
  const estimateEl = $("#barcodeTotalPagesEstimate");
  if (estimateEl) {
    if (layout === "cat-roll") {
      estimateEl.textContent = `Continuous Roll (${qty} sticker${qty > 1 ? "s" : ""} on 58mm roll)`;
    } else if (layout === "thermal") {
      estimateEl.textContent = `${qty} Label${qty > 1 ? "s" : ""} on 50mm Roll`;
    } else {
      let perSheet = 60;
      let paperLabel = "A4 Sheet";
      if (layout === "a4-60" || layout === "60") { perSheet = 60; paperLabel = "A4 Sheet"; }
      else if (layout === "a4-30" || layout === "30") { perSheet = 30; paperLabel = "A4 Sheet"; }
      else if (layout === "a4-24" || layout === "24") { perSheet = 24; paperLabel = "A4 Sheet"; }
      else if (layout === "a4-12" || layout === "12") { perSheet = 12; paperLabel = "A4 Sheet"; }
      else if (layout === "a5-30") { perSheet = 30; paperLabel = "A5 Sheet"; }
      else if (layout === "a5-20") { perSheet = 20; paperLabel = "A5 Sheet"; }
      else if (layout === "a5-12") { perSheet = 12; paperLabel = "A5 Sheet"; }
      else if (layout === "a5-8")  { perSheet = 8;  paperLabel = "A5 Sheet"; }

      const sheets = Math.ceil(qty / perSheet);
      estimateEl.textContent = `${sheets} ${paperLabel}${sheets > 1 ? "s" : ""} (${qty} labels total)`;
    }
  }

  // Toggle Thermal App Notice & Save PNG button
  const isCat = layout === "cat-roll";
  const catNotice = $("#barcodeCatAppNotice");
  if (catNotice) catNotice.style.display = isCat ? "flex" : "none";
  const savePngBtn = $("#barcodeSavePngBtn");
  if (savePngBtn) savePngBtn.style.display = isCat ? "inline-flex" : "none";

  // Update confirm button text with SVG icon
  const confirmBtn = $("#confirmPrintBarcodesBtn");
  if (confirmBtn) {
    confirmBtn.innerHTML = `
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block;"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
      <span>Print ${qty} Barcode${qty > 1 ? "s" : ""}${isCat ? " (SC03h)" : ""}</span>
    `;
  }

  // Render live single label mockup
  const mockupEl = $("#barcodeLiveMockup");
  if (mockupEl) {
    mockupEl.classList.toggle("has-mockup-border", showBorder);
    
    // Barcode SVG for mockup preview
    const svgCode = generateCode128BarcodeSVG(sku, {
      moduleWidth: 1.5,
      barHeight: 30,
      showText: false,
      quietModules: 6,
    });

    mockupEl.innerHTML = `
      ${(showBrand || showIg || showName || showPrice) ? `
      <div class="mockup-header">
        <div class="mockup-product-info">
          ${showBrand ? `<span class="mockup-brand-tag">STATIC</span>` : ""}
          ${showIg ? `<span class="mockup-ig-tag">@static._.eg</span>` : ""}
          ${showName ? `<span class="mockup-item-title" title="${escapeHtml(s.itemName)}">${escapeHtml(s.itemName)}</span>` : ""}
        </div>
        ${showPrice ? `<span class="mockup-price-badge">${money(s.price)} <small>EGP</small></span>` : ""}
      </div>` : ""}
      <div class="mockup-barcode-container">${svgCode}</div>
      ${showSku ? `<div class="mockup-sku-text">${escapeHtml(sku)}</div>` : ""}
    `;
  }
}

// Preset Qty Chips
document.querySelectorAll("#barcodeQtyChips .qty-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll("#barcodeQtyChips .qty-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    const val = chip.dataset.qty;
    if (val === "match") {
      $("#barcodePrintQty").value = activeBarcodeStockItem ? Math.max(1, activeBarcodeStockItem.quantity) : 1;
    } else {
      $("#barcodePrintQty").value = val;
    }
    updateBarcodeLivePreview();
  });
});

$("#barcodePrintQty").addEventListener("input", () => {
  document.querySelectorAll("#barcodeQtyChips .qty-chip").forEach((c) => c.classList.remove("active"));
  updateBarcodeLivePreview();
});

$("#barcodeSheetLayout").addEventListener("change", updateBarcodeLivePreview);

["optShowBrand", "optShowIg", "optShowName", "optShowPrice", "optShowSku", "optShowBorder"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener("change", updateBarcodeLivePreview);
});

$("#confirmPrintBarcodesBtn").addEventListener("click", () => {
  if (!activeBarcodeStockItem) return;
  const qty = Math.max(1, parseInt($("#barcodePrintQty").value, 10) || 60);
  const layout = $("#barcodeSheetLayout").value || "cat-roll";
  const options = {
    showBrand:  $("#optShowBrand").checked,
    showIg:     $("#optShowIg") ? $("#optShowIg").checked : true,
    showName:   $("#optShowName").checked,
    showPrice:  $("#optShowPrice").checked,
    showSku:    $("#optShowSku").checked,
    showBorder: $("#optShowBorder").checked,
  };

  $("#stockBarcodeModal").classList.add("hidden");

  const finalTarget = layout === "cat-roll" ? "sc03h" : currentPrinterTarget;
  printStockBarcodesSheet(activeBarcodeStockItem, qty, layout, options, finalTarget);
});

const barcodeSavePngBtn = $("#barcodeSavePngBtn");
if (barcodeSavePngBtn) {
  barcodeSavePngBtn.addEventListener("click", () => {
    if (!activeBarcodeStockItem) return;
    const qty = Math.max(1, parseInt($("#barcodePrintQty").value, 10) || 60);
    const options = {
      showBrand:  $("#optShowBrand").checked,
      showIg:     $("#optShowIg") ? $("#optShowIg").checked : true,
      showName:   $("#optShowName").checked,
      showPrice:  $("#optShowPrice").checked,
      showSku:    $("#optShowSku").checked,
      showBorder: $("#optShowBorder").checked,
    };
    $("#stockBarcodeModal").classList.add("hidden");
    downloadBarcodeRollPng(activeBarcodeStockItem, qty, options);
  });
}

/* ─── SC03h-B976 CONTINUOUS THERMAL BARCODE ROLL GENERATOR ─── */
function renderSc03hBarcodeRoll(item, qty, options = {}) {
  const sku = formatStockSku(item);
  const showBrand = options.showBrand !== false;
  const showIg    = options.showIg !== false;
  const showName  = options.showName !== false;
  const showPrice = options.showPrice !== false;
  const showSku   = options.showSku !== false;

  // High-density, high-contrast Code 128 barcode spanning the full 48mm printable area
  const singleBarcodeSvg = generateCode128BarcodeSVG(sku, {
    moduleWidth: 2.15,
    barHeight: 46,
    showText: false,
    quietModules: 6,
  });

  const cells = [];
  for (let i = 0; i < qty; i++) {
    cells.push(`
      <div class="cat-roll-sticker">
        ${(showBrand || showIg) ? `
          <div style="display:flex;justify-content:space-between;width:100%;align-items:center;margin-bottom:2px;">
            ${showBrand ? `<span class="cat-roll-brand">STATIC</span>` : "<span></span>"}
            ${showIg ? `<span style="font-size:10.5px;font-weight:700;">@static._.eg</span>` : ""}
          </div>
        ` : ""}
        ${showName ? `<div class="cat-roll-title">${escapeHtml(item.itemName)}</div>` : ""}
        ${showPrice ? `<div class="cat-roll-price-box">${money(item.price)} EGP</div>` : ""}
        <div class="cat-roll-barcode-container">${singleBarcodeSvg}</div>
        ${showSku ? `<div class="cat-roll-sku">${escapeHtml(sku)}</div>` : ""}
      </div>
    `);
  }

  return `
    <div class="print-barcode-sheet sheet-paper-cat-roll">
      ${cells.join("")}
    </div>
  `;
}

function renderStandardBarcodeSheet(item, qty, layout, options = {}) {
  const sku = formatStockSku(item);
  const showBrand  = options.showBrand !== false;
  const showIg     = options.showIg !== false;
  const showName   = options.showName !== false;
  const showPrice  = options.showPrice !== false;
  const showSku    = options.showSku !== false;
  const showBorder = options.showBorder !== false;

  let barHeight = 20;
  let moduleWidth = 1.15;
  let paperClass = "sheet-paper-a4";
  let gridClass = "sheet-grid-a4-60";

  if (layout === "a4-60" || layout === "60") {
    barHeight = 15; moduleWidth = 1.0; paperClass = "sheet-paper-a4"; gridClass = "sheet-grid-a4-60";
  } else if (layout === "a4-30" || layout === "30") {
    barHeight = 20; moduleWidth = 1.15; paperClass = "sheet-paper-a4"; gridClass = "sheet-grid-a4-30";
  } else if (layout === "a4-24" || layout === "24") {
    barHeight = 24; moduleWidth = 1.25; paperClass = "sheet-paper-a4"; gridClass = "sheet-grid-a4-24";
  } else if (layout === "a4-12" || layout === "12") {
    barHeight = 34; moduleWidth = 1.55; paperClass = "sheet-paper-a4"; gridClass = "sheet-grid-a4-12";
  } else if (layout === "a5-30") {
    barHeight = 15; moduleWidth = 1.0; paperClass = "sheet-paper-a5"; gridClass = "sheet-grid-a5-30";
  } else if (layout === "a5-20") {
    barHeight = 18; moduleWidth = 1.1; paperClass = "sheet-paper-a5"; gridClass = "sheet-grid-a5-20";
  } else if (layout === "a5-12") {
    barHeight = 24; moduleWidth = 1.25; paperClass = "sheet-paper-a5"; gridClass = "sheet-grid-a5-12";
  } else if (layout === "a5-8") {
    barHeight = 32; moduleWidth = 1.45; paperClass = "sheet-paper-a5"; gridClass = "sheet-grid-a5-8";
  } else if (layout === "thermal") {
    barHeight = 24; moduleWidth = 1.25; paperClass = "sheet-paper-thermal"; gridClass = "sheet-grid-thermal";
  }

  const singleBarcodeSvg = generateCode128BarcodeSVG(sku, {
    moduleWidth,
    barHeight,
    showText: false,
    quietModules: 6,
  });

  const cells = [];
  for (let i = 0; i < qty; i++) {
    cells.push(`
      <div class="barcode-sticker-cell ${showBorder ? 'has-border' : ''}">
        ${(showBrand || showIg || showName || showPrice) ? `
        <div class="sticker-header">
          <div class="sticker-product-info">
            ${showBrand ? `<span class="sticker-brand-tag">STATIC</span>` : ""}
            ${showIg ? `<span class="sticker-ig-tag">@static._.eg</span>` : ""}
            ${showName ? `<span class="sticker-item-title">${escapeHtml(item.itemName)}</span>` : ""}
          </div>
          ${showPrice ? `<span class="sticker-price-badge">${money(item.price)} <small>EGP</small></span>` : ""}
        </div>` : ""}
        <div class="sticker-barcode-container">${singleBarcodeSvg}</div>
        ${showSku ? `<div class="sticker-sku-text">${escapeHtml(sku)}</div>` : ""}
      </div>
    `);
  }

  return `
    <div class="print-barcode-sheet ${paperClass} ${gridClass}">
      ${cells.join("")}
    </div>
  `;
}

function printStockBarcodesSheet(item, qty, layout, options = {}, target = null) {
  const isCat = layout === "cat-roll" || target === "sc03h";
  const finalTarget = isCat ? "sc03h" : (target || "standard");

  if (finalTarget === "sc03h") {
    downloadBarcodeRollPng(item, qty, options);
    return;
  }

  executePrint(finalTarget, (section) => {
    section.innerHTML = renderStandardBarcodeSheet(item, qty, layout, options);
  });
}

/* ─── PHYSICAL STORES & CONSIGNED STOCK MODULE ───────────────────── */
const LUCIDE = {
  mapPin: '<svg class="lucide lucide-map-pin" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
  phone: '<svg class="lucide lucide-phone" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
  fileText: '<svg class="lucide lucide-file-text" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  store: '<svg class="lucide lucide-store" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/></svg>',
  boxes: '<svg class="lucide lucide-boxes" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
  pencil: '<svg class="lucide lucide-pencil" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>',
  printer: '<svg class="lucide lucide-printer" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/></svg>',
  plus: '<svg class="lucide lucide-plus" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  minus: '<svg class="lucide lucide-minus" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  trash2: '<svg class="lucide lucide-trash-2" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>',
  x: '<svg class="lucide lucide-x" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
};

let activeStore = null;

// Initialize Stock Subnav switcher
function initStockSubnav() {
  document.querySelectorAll("#stockSubnav .subnav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#stockSubnav .subnav-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.dataset.stockSubtab;
      document.querySelectorAll("#tab-stock .stock-subtab-view").forEach((view) => {
        view.classList.toggle("hidden", view.id !== target);
      });
      if (target === "subtab-stock-stores") {
        loadStores();
      }
    });
  });
}

async function loadStores() {
  try {
    const data = await api("/api/stores");
    allStores = data || [];
    renderStores();
  } catch (err) {
    console.error("loadStores error:", err.message);
  }
}

function renderStores(filterText = "") {
  const grid = $("#storesGrid");
  const empty = $("#storesEmpty");
  if (!grid) return;

  const q = (filterText || $("#storeSearchInput")?.value || "").toLowerCase().trim();
  const filtered = q
    ? allStores.filter((s) =>
        (s.name || "").toLowerCase().includes(q) ||
        (s.location || "").toLowerCase().includes(q) ||
        (s.contact || "").toLowerCase().includes(q) ||
        (s.notes || "").toLowerCase().includes(q)
      )
    : allStores;

  // Update Store KPIs
  const totalShops = allStores.length;
  const totalUnits = allStores.reduce((sum, s) => sum + (Number(s.totalUnits) || 0), 0);
  const totalVal = allStores.reduce((sum, s) => sum + (Number(s.totalValuation) || 0), 0);

  if ($("#storeKpiTotalShops")) $("#storeKpiTotalShops").textContent = `${totalShops} shop${totalShops === 1 ? "" : "s"}`;
  if ($("#storeKpiTotalUnits")) $("#storeKpiTotalUnits").textContent = `${totalUnits.toLocaleString("en-EG")} units`;
  if ($("#storeKpiTotalValue")) $("#storeKpiTotalValue").textContent = `${money(totalVal)} EGP`;

  if (!filtered.length) {
    grid.innerHTML = "";
    if (empty) {
      empty.classList.remove("hidden");
      empty.textContent = q ? "No partner shops match your search." : 'No physical shops added yet. Click "+ Add New Shop" to register your first partner store.';
    }
    return;
  }

  if (empty) empty.classList.add("hidden");

  grid.innerHTML = filtered.map((s) => `
    <div class="store-card" data-store-id="${s.id}">
      <div>
        <div class="store-card-header">
          <div>
            <div class="store-card-title">${escapeHtml(s.name)}</div>
            <div class="store-card-meta">
              ${s.location ? `<div class="store-card-meta-item">${LUCIDE.mapPin} <span>${escapeHtml(s.location)}</span></div>` : ""}
              ${s.contact ? `<div class="store-card-meta-item">${LUCIDE.phone} <span>${escapeHtml(s.contact)}</span></div>` : ""}
              ${s.notes ? `<div class="store-card-meta-item" style="font-style:italic;">${LUCIDE.fileText} <span>${escapeHtml(s.notes)}</span></div>` : ""}
            </div>
          </div>
          <span class="offline-badge">Offline Stock</span>
        </div>

        <div class="store-card-stats" style="margin-top:14px;">
          <div>
            <div class="store-card-stat-label">Items</div>
            <div class="store-card-stat-val">${s.itemTypesCount || 0}</div>
          </div>
          <div>
            <div class="store-card-stat-label">Units</div>
            <div class="store-card-stat-val">${(s.totalUnits || 0).toLocaleString("en-EG")}</div>
          </div>
          <div>
            <div class="store-card-stat-label">Valuation</div>
            <div class="store-card-stat-val" style="color:var(--accent);">${money(s.totalValuation || 0)}</div>
          </div>
        </div>
      </div>

      <div class="store-card-actions">
        <button type="button" class="primary-btn" data-manage-store="${s.id}" style="padding:6px 14px;font-size:12.5px;font-weight:700;display:inline-flex;align-items:center;gap:6px;">
          ${LUCIDE.boxes}
          <span>Manage Stock</span>
        </button>
        <div style="display:flex;gap:6px;align-items:center;">
          <button type="button" class="ghost-btn" data-edit-store="${s.id}" title="Edit Shop Info" style="padding:6px 10px;font-size:12px;display:inline-flex;align-items:center;gap:4px;">
            ${LUCIDE.pencil}
            <span>Edit</span>
          </button>
          <button type="button" class="ghost-btn" data-print-store="${s.id}" title="Print Consignment Slip" style="padding:6px 10px;font-size:12px;display:inline-flex;align-items:center;gap:4px;">
            ${LUCIDE.printer}
            <span>Slip</span>
          </button>
        </div>
      </div>
    </div>
  `).join("");

  // Attach card event listeners
  grid.querySelectorAll("[data-manage-store]").forEach((btn) => {
    btn.addEventListener("click", () => openStoreDetail(btn.dataset.manageStore));
  });
  grid.querySelectorAll("[data-edit-store]").forEach((btn) => {
    btn.addEventListener("click", () => openEditStoreModal(btn.dataset.editStore));
  });
  grid.querySelectorAll("[data-print-store]").forEach((btn) => {
    btn.addEventListener("click", () => printStoreSlip(btn.dataset.printStore));
  });
}

function openAddStoreModal() {
  $("#storeModalTitle").textContent = "Add Partner Shop";
  $("#storeEditId").value = "";
  $("#storeName").value = "";
  $("#storeLocation").value = "";
  $("#storeContact").value = "";
  $("#storeNotes").value = "";
  $("#storeSubmitBtn").textContent = "Save Shop";
  $("#storeModal").classList.remove("hidden");
  $("#storeName").focus();
}

function openEditStoreModal(storeId) {
  const store = allStores.find((s) => s.id === storeId);
  if (!store) return;
  $("#storeModalTitle").textContent = "Edit Partner Shop";
  $("#storeEditId").value = store.id;
  $("#storeName").value = store.name || "";
  $("#storeLocation").value = store.location || "";
  $("#storeContact").value = store.contact || "";
  $("#storeNotes").value = store.notes || "";
  $("#storeSubmitBtn").textContent = "Save Changes";
  $("#storeModal").classList.remove("hidden");
  $("#storeName").focus();
}

async function openStoreDetail(storeId) {
  try {
    const store = await api(`/api/stores/${storeId}`);
    if (!store) return;
    activeStore = store;

    $("#storeDetailName").textContent = store.name;
    const locEl = $("#storeDetailLocation");
    if (locEl) {
      locEl.innerHTML = store.location
        ? `<span style="display:inline-flex;align-items:center;gap:4px;">${LUCIDE.mapPin} <span>${escapeHtml(store.location)}</span></span>`
        : `<span style="display:inline-flex;align-items:center;gap:4px;">${LUCIDE.mapPin} <span>No location specified</span></span>`;
    }
    const conEl = $("#storeDetailContact");
    if (conEl) {
      conEl.innerHTML = store.contact
        ? `<span style="display:inline-flex;align-items:center;gap:4px;">${LUCIDE.phone} <span>${escapeHtml(store.contact)}</span></span>`
        : `<span style="display:inline-flex;align-items:center;gap:4px;">${LUCIDE.phone} <span>No contact</span></span>`;
    }

    // Populate the dropdown selector from warehouse stock
    const select = $("#storeProductSelect");
    if (select) {
      select.innerHTML = '<option value="">-- Choose from warehouse stock --</option>' +
        (allStock || []).map((stk) => `
          <option value="${escapeHtml(stk.id)}" data-name="${escapeHtml(stk.itemName)}" data-sku="${escapeHtml(stk.sku || '')}" data-price="${stk.price || 0}">
            ${escapeHtml(stk.itemName)} (${stk.quantity} in warehouse · ${money(stk.price)} EGP)
          </option>
        `).join("");
    }

    // Reset item form
    $("#storeCustomItemName").value = "";
    $("#storeCustomSku").value = "";
    $("#storeAddQty").value = "10";
    $("#storeAddPrice").value = "0";
    $("#storeAddNote").value = "";

    renderStoreItems(store.items || []);
    $("#storeDetailModal").classList.remove("hidden");
  } catch (err) {
    alert("Could not load store details: " + err.message);
  }
}

function renderStoreItems(items = []) {
  const tbody = $("#storeItemsBody");
  const empty = $("#storeItemsEmpty");
  if (!tbody) return;

  const totalUnits = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const totalVal = items.reduce((s, it) => s + (Number(it.totalValue) || (Number(it.quantity || 0) * Number(it.price || 0))), 0);

  if ($("#storeDetailItemsCount")) $("#storeDetailItemsCount").textContent = items.length;
  if ($("#storeDetailUnitsCount")) $("#storeDetailUnitsCount").textContent = `${totalUnits.toLocaleString("en-EG")} units`;
  if ($("#storeDetailTotalVal")) $("#storeDetailTotalVal").textContent = `${money(totalVal)} EGP`;

  if (!items.length) {
    tbody.innerHTML = "";
    if (empty) empty.classList.remove("hidden");
    return;
  }

  if (empty) empty.classList.add("hidden");

  tbody.innerHTML = items.map((it) => {
    const unitPrice = Number(it.price) || 0;
    const qty = Number(it.quantity) || 0;
    const lineVal = qty * unitPrice;

    return `
      <tr data-store-item-id="${it.id}">
        <td>
          <strong style="color:var(--text);font-size:13.5px;">${escapeHtml(it.itemName)}</strong>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:1px;">
            ${it.sku ? `<span style="font-family:var(--font-mono);font-size:11px;font-weight:700;color:var(--accent);">${escapeHtml(it.sku)}</span>` : ""}
            <span class="store-item-unit-price-mobile" style="font-size:11.5px;color:var(--text-muted);">· ${money(unitPrice)} EGP ea</span>
          </div>
          ${it.notes ? `<div class="store-item-note-sub" style="font-size:11px;color:var(--text-muted);margin-top:2px;display:inline-flex;align-items:center;gap:4px;">${LUCIDE.fileText} <span>${escapeHtml(it.notes)}</span></div>` : ""}
        </td>
        <td class="store-table-unitprice-col" style="text-align:right;font-weight:600;font-size:13px;white-space:nowrap;">
          ${money(unitPrice)} EGP
        </td>
        <td style="text-align:center;">
          <div class="store-qty-ctrl">
            <button type="button" class="store-qty-btn" data-step-store-item="${it.id}" data-delta="-1" title="Deduct 1">${LUCIDE.minus}</button>
            <span class="store-qty-val">${qty}</span>
            <button type="button" class="store-qty-btn" data-step-store-item="${it.id}" data-delta="1" title="Add 1">${LUCIDE.plus}</button>
          </div>
        </td>
        <td style="text-align:right;font-weight:700;color:var(--text);white-space:nowrap;">
          ${money(lineVal)} EGP
        </td>
        <td class="store-table-note-col" style="color:var(--text-muted);font-size:12px;">
          ${escapeHtml(it.notes || "—")}
        </td>
        <td style="text-align:right;white-space:nowrap;">
          <button type="button" class="icon-btn" data-del-store-item="${it.id}" title="Remove this item from shop" style="color:var(--danger,#e53935);display:inline-flex;align-items:center;justify-content:center;padding:4px;">${LUCIDE.trash2}</button>
        </td>
      </tr>
    `;
  }).join("");

  // Attach quantity stepper events
  tbody.querySelectorAll("[data-step-store-item]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const itemId = btn.dataset.stepStoreItem;
      const delta = parseInt(btn.dataset.delta, 10);
      const item = items.find((it) => it.id === itemId);
      if (!item || !activeStore) return;

      const newQty = Math.max(0, (Number(item.quantity) || 0) + delta);
      try {
        const updated = await api(`/api/stores/${activeStore.id}/items/${itemId}`, "PUT", { quantity: newQty });
        item.quantity = updated.quantity;
        item.totalValue = Number(updated.quantity) * Number(updated.price);
        renderStoreItems(items);
        loadStores(); // update background cards
      } catch (err) {
        alert("Failed to update quantity: " + err.message);
      }
    });
  });

  // Attach item delete events
  tbody.querySelectorAll("[data-del-store-item]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const itemId = btn.dataset.delStoreItem;
      const item = items.find((it) => it.id === itemId);
      if (!item || !activeStore) return;
      if (!confirm(`Remove "${item.itemName}" from ${activeStore.name}?`)) return;

      try {
        await api(`/api/stores/${activeStore.id}/items/${itemId}`, "DELETE");
        const idx = items.findIndex((it) => it.id === itemId);
        if (idx !== -1) items.splice(idx, 1);
        renderStoreItems(items);
        loadStores();
      } catch (err) {
        alert("Failed to remove item: " + err.message);
      }
    });
  });
}

/* ─── PHYSICAL STORE DELIVERY SLIP RENDERERS ─── */
function renderSc03hStoreSlip(store) {
  const items = store.items || [];
  const dateStr = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const totalUnits = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const totalVal = items.reduce((s, it) => s + ((Number(it.quantity) || 0) * (Number(it.price) || 0)), 0);

  return `
    <div class="print-receipt-sc03h">
      <div class="receipt-paper-sc03h">
        <div class="sc03h-header">
          <div class="sc03h-brand">STATIC</div>
          <div class="sc03h-tagline">CONSIGNMENT SLIP</div>
        </div>
        <div class="sc03h-solid-bar"></div>

        <div class="sc03h-order-box">
          <div class="sc03h-order-num">${escapeHtml(store.name)}</div>
          <div class="sc03h-order-date">Partner Consignment · ${dateStr}</div>
        </div>

        <div class="sc03h-meta-block">
          ${store.location ? `<div class="sc03h-meta-row"><span class="sc03h-lbl">Location:</span><span class="sc03h-val sc03h-bold">${escapeHtml(store.location)}</span></div>` : ""}
          ${store.contact ? `<div class="sc03h-meta-row"><span class="sc03h-lbl">Contact:</span><span class="sc03h-val sc03h-bold">${escapeHtml(store.contact)}</span></div>` : ""}
          <div class="sc03h-meta-row"><span class="sc03h-lbl">Stock Type:</span><span class="sc03h-val">Offline Consigned</span></div>
          ${store.notes ? `<div class="sc03h-meta-row" style="flex-direction:column;align-items:flex-start;"><span class="sc03h-lbl">Notes:</span><span class="sc03h-val" style="text-align:left;">${escapeHtml(store.notes)}</span></div>` : ""}
        </div>

        <div class="sc03h-thick-divider">================================</div>
        <div class="sc03h-items-title">DELIVERED ITEMS (${items.length})</div>
        <div class="sc03h-thick-divider">--------------------------------</div>

        <div class="sc03h-items-list">
          ${items.length ? items.map((it) => {
            const q = Number(it.quantity) || 0;
            const p = Number(it.price) || 0;
            const lineTot = q * p;
            return `
              <div class="sc03h-item-row" style="flex-direction:column;gap:2px;">
                <div style="display:flex;justify-content:space-between;width:100%;align-items:baseline;">
                  <span class="sc03h-item-name" style="font-size:12.5px;font-weight:900;">${escapeHtml(it.itemName)}</span>
                  <span class="sc03h-item-price" style="font-size:13px;font-weight:900;">${money(lineTot)} EGP</span>
                </div>
                <div style="display:flex;justify-content:space-between;width:100%;font-size:11px;color:#222;">
                  <span>${escapeHtml(it.sku || "—")}</span>
                  <span><strong>${q} pcs</strong> × ${money(p)} EGP</span>
                </div>
              </div>
            `;
          }).join("") : '<div style="text-align:center;padding:12px;font-weight:700;">No items consigned.</div>'}
        </div>

        <div class="sc03h-thick-divider">================================</div>

        <div class="sc03h-summary-row">
          <span style="font-weight:800;font-size:13px;">TOTAL QUANTITY:</span>
          <span style="font-weight:900;font-size:14px;">${totalUnits} pcs</span>
        </div>

        <div class="sc03h-total-box">
          <div class="sc03h-total-title">TOTAL RETAIL VALUE</div>
          <div class="sc03h-total-amount">${money(totalVal)} EGP</div>
        </div>

        <div class="sc03h-thick-divider">--------------------------------</div>

        <div style="margin:12px 0 6px;font-size:11px;">
          <div style="margin-bottom:10px;">
            <div style="font-weight:900;text-transform:uppercase;">Delivered By (Static):</div>
            <div style="margin-top:16px;border-bottom:1.5px solid #000;"></div>
          </div>
          <div>
            <div style="font-weight:900;text-transform:uppercase;">Received By (${escapeHtml(store.name)}):</div>
            <div style="margin-top:16px;border-bottom:1.5px solid #000;"></div>
          </div>
        </div>

        <div class="sc03h-footer">
          <div class="sc03h-thanks">STATIC CONSIGNMENT SYSTEM</div>
          <div class="sc03h-ig">@static._.eg</div>
        </div>
      </div>
    </div>
  `;
}

function renderStandardStoreSlip(store) {
  const items = store.items || [];
  const dateStr = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const totalUnits = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const totalVal = items.reduce((s, it) => s + ((Number(it.quantity) || 0) * (Number(it.price) || 0)), 0);

  return `
    <div class="print-page print-report-page">
      <div class="print-header">
        <div class="print-logo-row">
          <img src="img/1111-removebg-preview.png" class="print-brand-logo" alt="Static" />
          <div class="print-brand-text">
            <div class="print-brand-name">STATIC</div>
            <div class="print-brand-tagline">Consignment Delivery Slip · Physical Partner Store</div>
          </div>
        </div>
        <div class="print-doc-info">
          <div class="print-doc-title">CONSIGNMENT SLIP</div>
          <div class="print-doc-meta"><strong>Date:</strong> ${dateStr}</div>
          <div class="print-doc-meta"><strong>Partner:</strong> ${escapeHtml(store.name)}</div>
        </div>
      </div>

      <div class="print-store-meta-box">
        <div><strong>Shop Name:</strong> ${escapeHtml(store.name)}</div>
        <div><strong>Location:</strong> ${escapeHtml(store.location || "N/A")}</div>
        <div><strong>Contact:</strong> ${escapeHtml(store.contact || "N/A")}</div>
        <div><strong>Inventory Type:</strong> Consigned Partner Stock (Offline)</div>
        ${store.notes ? `<div style="grid-column:1 / -1;"><strong>Notes:</strong> ${escapeHtml(store.notes)}</div>` : ""}
      </div>

      <table class="print-table">
        <thead>
          <tr>
            <th style="width:40px;text-align:center;">#</th>
            <th>Item Description</th>
            <th style="width:130px;">SKU / Code</th>
            <th style="text-align:right;width:120px;">Unit Price</th>
            <th style="text-align:center;width:90px;">Quantity</th>
            <th style="text-align:right;width:130px;">Total Value</th>
          </tr>
        </thead>
        <tbody>
          ${items.length ? items.map((it, idx) => `
            <tr>
              <td style="text-align:center;color:#6b7280;">${idx + 1}</td>
              <td><strong>${escapeHtml(it.itemName)}</strong>${it.notes ? `<div style="font-size:10.5px;color:#6b7280;margin-top:2px;">${escapeHtml(it.notes)}</div>` : ""}</td>
              <td style="font-family:monospace;font-size:11px;color:#4b5563;">${escapeHtml(it.sku || "—")}</td>
              <td style="text-align:right;">${money(it.price)} EGP</td>
              <td style="text-align:center;font-weight:700;">${it.quantity}</td>
              <td style="text-align:right;font-weight:700;">${money((Number(it.quantity) || 0) * (Number(it.price) || 0))} EGP</td>
            </tr>
          `).join("") : '<tr><td colspan="6" style="text-align:center;padding:24px;color:#6b7280;">No stock items recorded for this partner shop.</td></tr>'}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="4" style="text-align:right;">TOTAL CONSIGNED:</td>
            <td style="text-align:center;">${totalUnits} units</td>
            <td style="text-align:right;">${money(totalVal)} EGP</td>
          </tr>
        </tfoot>
      </table>

      <div class="print-signatures">
        <div class="print-sign-box">
          <div><strong>Delivered By (Static Team):</strong></div>
          <div class="print-sign-line">Signature: ___________________________________</div>
        </div>
        <div class="print-sign-box">
          <div><strong>Received By (Store Manager):</strong></div>
          <div class="print-sign-line">Signature: ___________________________________</div>
        </div>
      </div>
    </div>
  `;
}

async function printStoreSlip(storeId, target = null) {
  let store = allStores.find((s) => s.id === storeId) || activeStore;
  if (!store && storeId) {
    try {
      store = await api(`/api/stores/${storeId}`);
    } catch (e) {
      console.warn("Could not find store:", e);
    }
  }
  if (!store) return;

  // Ensure full store items are loaded even if opened directly from card
  if (!store.items || (activeStore && activeStore.id === store.id && activeStore.items)) {
    if (activeStore && activeStore.id === store.id && activeStore.items) {
      store = activeStore;
    } else {
      try {
        const full = await api(`/api/stores/${store.id}`);
        if (full) store = full;
      } catch (e) {
        console.warn("Could not fetch full store details:", e);
      }
    }
  }

  const finalTarget = target || currentPrinterTarget || "sc03h";
  if (finalTarget === "sc03h") {
    downloadStoreSlipPng(store);
    return;
  }

  executePrint(finalTarget, (section) => {
    section.innerHTML = renderStandardStoreSlip(store);
  });
}

// Wire up store forms and controls
(function initStoreEventListeners() {
  initStockSubnav();

  // Add shop button
  const openAddBtn = $("#openAddStoreBtn");
  if (openAddBtn) {
    openAddBtn.addEventListener("click", openAddStoreModal);
  }

  // Store form submission (Add / Edit)
  const storeForm = $("#storeForm");
  if (storeForm) {
    storeForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const editId = $("#storeEditId").value;
      const payload = {
        name: $("#storeName").value.trim(),
        location: $("#storeLocation").value.trim(),
        contact: $("#storeContact").value.trim(),
        notes: $("#storeNotes").value.trim(),
      };

      try {
        if (editId) {
          await api(`/api/stores/${editId}`, "PUT", payload);
        } else {
          await api("/api/stores", "POST", payload);
        }
        $("#storeModal").classList.add("hidden");
        await loadStores();
      } catch (err) {
        alert("Failed to save store: " + err.message);
      }
    });
  }

  // Search filter
  const searchInput = $("#storeSearchInput");
  const clearBtn = $("#storeSearchClear");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      const val = searchInput.value;
      if (clearBtn) clearBtn.classList.toggle("hidden", !val);
      renderStores(val);
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      if (searchInput) searchInput.value = "";
      clearBtn.classList.add("hidden");
      renderStores("");
    });
  }

  // Product select in store detail modal
  const prodSelect = $("#storeProductSelect");
  if (prodSelect) {
    prodSelect.addEventListener("change", () => {
      const opt = prodSelect.options[prodSelect.selectedIndex];
      if (opt && opt.value) {
        $("#storeCustomItemName").value = opt.dataset.name || "";
        $("#storeCustomSku").value = opt.dataset.sku || "";
        $("#storeAddPrice").value = opt.dataset.price || "0";
      }
    });
  }

  // Add item to store form
  const addItemForm = $("#storeAddItemForm");
  if (addItemForm) {
    addItemForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!activeStore) return;

      const itemName = $("#storeCustomItemName").value.trim();
      const sku = $("#storeCustomSku").value.trim();
      const quantity = Number($("#storeAddQty").value) || 0;
      const price = Number($("#storeAddPrice").value) || 0;
      const notes = $("#storeAddNote").value.trim();

      if (!itemName) {
        alert("Please enter or select a product name.");
        return;
      }

      try {
        const newItem = await api(`/api/stores/${activeStore.id}/items`, "POST", {
          itemName,
          sku,
          quantity,
          price,
          notes,
        });

        if (!activeStore.items) activeStore.items = [];
        activeStore.items.push(newItem);
        renderStoreItems(activeStore.items);

        // Reset inputs
        $("#storeProductSelect").value = "";
        $("#storeCustomItemName").value = "";
        $("#storeCustomSku").value = "";
        $("#storeAddQty").value = "10";
        $("#storeAddPrice").value = "0";
        $("#storeAddNote").value = "";

        loadStores(); // update background cards
      } catch (err) {
        alert("Failed to add item to store: " + err.message);
      }
    });
  }

  // Delete store button inside detail modal
  const delStoreBtn = $("#storeDeleteShopBtn");
  if (delStoreBtn) {
    delStoreBtn.addEventListener("click", async () => {
      if (!activeStore) return;
      if (!confirm(`Are you sure you want to delete "${activeStore.name}" and all its recorded inventory?\n\nThis cannot be undone.`)) return;

      try {
        await api(`/api/stores/${activeStore.id}`, "DELETE");
        $("#storeDetailModal").classList.add("hidden");
        activeStore = null;
        await loadStores();
      } catch (err) {
        alert("Failed to delete store: " + err.message);
      }
    });
  }

  // Print slip button in detail modal
  const printSlipBtn = $("#printStoreSlipBtn");
  if (printSlipBtn) {
    printSlipBtn.addEventListener("click", () => {
      if (activeStore) printStoreSlip(activeStore.id);
    });
  }
})();

/* ─── EXPENSES ─────────────────────────────────────────────────── */
const CAT_ICON = {
  Ads:        '<svg viewBox="0 0 20 20" fill="currentColor"><path d="M2 11a1 1 0 011-1h2a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5zm6-4a1 1 0 011-1h2a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1V7zm6-3a1 1 0 011-1h2a1 1 0 011 1v12a1 1 0 01-1 1h-2a1 1 0 01-1-1V4z"/></svg>',
  Printing:   '<svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M5 4v3H4a2 2 0 00-2 2v6a2 2 0 002 2h1v1a1 1 0 001 1h8a1 1 0 001-1v-1h1a2 2 0 002-2V9a2 2 0 00-2-2h-1V4a1 1 0 00-1-1H6a1 1 0 00-1 1zm2 0h6v3H7V4zm-1 9h8v3H6v-3zm8-4a1 1 0 100 2 1 1 0 000-2z" clip-rule="evenodd"/></svg>',
  Packaging:  '<svg viewBox="0 0 20 20" fill="currentColor"><path d="M4 3a2 2 0 100 4h12a2 2 0 100-4H4z"/><path fill-rule="evenodd" d="M3 8h14v7a2 2 0 01-2 2H5a2 2 0 01-2-2V8zm5 3a1 1 0 011-1h2a1 1 0 110 2H9a1 1 0 01-1-1z" clip-rule="evenodd"/></svg>',
  Delivery:   '<svg viewBox="0 0 20 20" fill="currentColor"><path d="M8 16.5a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zM15 16.5a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z"/><path d="M3 4a1 1 0 00-1 1v10a1 1 0 001 1h.09A2.5 2.5 0 018 14.5h4A2.5 2.5 0 0116.91 16H17a1 1 0 001-1v-5l-3.04-4.56A1 1 0 0014.12 5H3zm7 5V7h4.12l2.02 3H10V9z"/></svg>',
  Operations: '<svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947zM10 13a3 3 0 100-6 3 3 0 000 6z" clip-rule="evenodd"/></svg>',
  Other:      '<svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 2a4 4 0 00-4 4v1H5a1 1 0 00-.994.89l-1 9A1 1 0 004 18h12a1 1 0 00.994-1.11l-1-9A1 1 0 0015 7h-1V6a4 4 0 00-4-4zm2 5V6a2 2 0 10-4 0v1h4zm-6 3a1 1 0 112 0 1 1 0 01-2 0zm7-1a1 1 0 100 2 1 1 0 000-2z" clip-rule="evenodd"/></svg>',
};

const CAT_CHIPS = {
  Ads:        `<span class="cat-chip cat-chip-ads">${CAT_ICON.Ads} Ads</span>`,
  Printing:   `<span class="cat-chip cat-chip-printing">${CAT_ICON.Printing} Printing</span>`,
  Packaging:  `<span class="cat-chip cat-chip-packaging">${CAT_ICON.Packaging} Packaging</span>`,
  Delivery:   `<span class="cat-chip cat-chip-delivery">${CAT_ICON.Delivery} Delivery</span>`,
  Operations: `<span class="cat-chip cat-chip-operations">${CAT_ICON.Operations} Operations</span>`,
  Other:      `<span class="cat-chip cat-chip-other">${CAT_ICON.Other} Other</span>`,
};

function egp(n) {
  return Number(n || 0).toLocaleString("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EGP";
}

async function loadExpenses() {
  allExpenses = await api("/api/expenses");
  renderExpenses();
  renderSummary();
  renderBrandFunds();
}

function renderSummary() {
  const cats = ["Ads", "Printing", "Packaging", "Delivery"];
  const totals = { all: 0 };
  cats.forEach((c) => (totals[c] = 0));
  allExpenses.forEach((e) => {
    totals.all += e.amount;
    if (totals[e.category] !== undefined) totals[e.category] += e.amount;
  });
  $("#totalAll").textContent      = egp(totals.all);
  $("#totalAds").textContent      = egp(totals.Ads);
  $("#totalPrinting").textContent = egp(totals.Printing);
  $("#totalPackaging").textContent= egp(totals.Packaging);
  $("#totalDelivery").textContent = egp(totals.Delivery);

  const totalSpent = totals.all;
  const totalCapital = allCapital.reduce((sum, c) => sum + Number(c.amount || 0), 0);
  const remainingCapital = totalCapital - totalSpent;

  const heroRemCapital = $("#personalRemainingCapital");
  if (heroRemCapital) {
    heroRemCapital.textContent = (remainingCapital < 0 ? "− " : "") + egp(Math.abs(remainingCapital));
    heroRemCapital.style.color = remainingCapital < 0 ? "#ef4444" : "#22c55e";
  }
  const elTotalCap = $("#personalTotalCapital");
  if (elTotalCap) elTotalCap.textContent = "+ " + egp(totalCapital);
  const elTotalSpent = $("#personalTotalSpent");
  if (elTotalSpent) elTotalSpent.textContent = "− " + egp(totalSpent);

  const pt = $("#printTotals");
  if (pt) {
    pt.innerHTML = `
      <div class="print-totals-grid">
        <div class="print-total-item"><span class="print-total-label">Total Spent</span><span class="print-total-amount print-total-main">${egp(totals.all)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Ads</span><span class="print-total-amount">${egp(totals.Ads)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Printing</span><span class="print-total-amount">${egp(totals.Printing)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Packaging</span><span class="print-total-amount">${egp(totals.Packaging)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Delivery</span><span class="print-total-amount">${egp(totals.Delivery)}</span></div>
      </div>
    `;
  }
}

function openExpenseDetail(expId) {
  const exp = allExpenses.find((item) => String(item.id) === String(expId));
  if (!exp) return;

  $("#detailCatChip").innerHTML = CAT_CHIPS[exp.category] || escapeHtml(exp.category);
  $("#detailAmount").textContent = egp(exp.amount);
  $("#detailDesc").textContent = exp.description || "—";
  $("#detailLoggedBy").textContent = exp.loggedBy || "—";
  $("#detailDate").textContent = formatDate12h(exp.createdAt);
  $("#detailNote").textContent = exp.note || "No note added";

  const delWrap = $("#modalExpenseDeleteWrap");
  if (me.role === "founder") {
    delWrap.style.display = "block";
    $("#modalExpenseDeleteBtn").onclick = async () => {
      if (confirm("Delete this expense entry permanently?")) {
        await api(`/api/expenses/${exp.id}`, "DELETE");
        $("#expenseDetailModal").classList.add("hidden");
        loadExpenses();
      }
    };
  } else {
    delWrap.style.display = "none";
  }

  $("#expenseDetailModal").classList.remove("hidden");
}

function renderExpenses() {
  const filtered = activeFilter === "all"
    ? allExpenses
    : allExpenses.filter((e) => e.category === activeFilter);

  const body = $("#expensesBody");
  body.innerHTML = "";
  $("#expensesEmpty").classList.toggle("hidden", filtered.length > 0);

  filtered.slice().reverse().forEach((e) => {
    const tr = document.createElement("tr");
    tr.className = "clickable-row";
    const initial = (e.loggedBy || "?").charAt(0).toUpperCase();
    tr.innerHTML = `
      <td data-label="Category">${CAT_CHIPS[e.category] || escapeHtml(e.category)}</td>
      <td data-label="Description" style="font-family:var(--font);font-weight:500;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(e.description)}">${escapeHtml(e.description)}</td>
      <td data-label="Amount" class="amount-cell">${egp(e.amount)}</td>
      <td data-label="Logged by">
        <div class="logged-by-cell">
          <div class="mini-avatar">${escapeHtml(initial)}</div>
          <span style="font-family:var(--font);font-size:12.5px">${escapeHtml(e.loggedBy || "—")}</span>
        </div>
      </td>
      <td data-label="Note" class="note-cell" style="max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(e.note || "")}">${e.note ? escapeHtml(e.note) : '<span style="opacity:0.35">—</span>'}</td>
      <td data-label="Date" style="white-space:nowrap">${formatDate12h(e.createdAt)}</td>
      <td>${me.role === "founder" ? `<button class="icon-btn" data-del-expense="${e.id}" title="Delete">✕</button>` : ""}</td>
    `;

    tr.addEventListener("click", (evt) => {
      if (evt.target.closest("[data-del-expense]")) return;
      openExpenseDetail(e.id);
    });

    body.appendChild(tr);
  });

  body.querySelectorAll("[data-del-expense]").forEach((btn) => {
    btn.addEventListener("click", async (evt) => {
      evt.stopPropagation();
      if (confirm("Delete this expense entry?")) {
        await api(`/api/expenses/${btn.dataset.delExpense}`, "DELETE");
        loadExpenses();
      }
    });
  });
}

/* ─── PERSONAL CAPITAL (FUNDS INJECTED) ────────────────────────── */
async function loadCapital() {
  allCapital = await api("/api/capital");
  renderCapital();
  renderSummary();
}

function openCapitalDetail(capId) {
  const cap = allCapital.find((item) => String(item.id) === String(capId));
  if (!cap) return;

  $("#capitalDetailAmount").textContent = "+ " + egp(cap.amount);
  $("#capitalDetailDesc").textContent = cap.description || "—";
  $("#capitalDetailLoggedBy").textContent = cap.loggedBy || "—";
  $("#capitalDetailDate").textContent = formatDate12h(cap.createdAt);
  $("#capitalDetailNote").textContent = cap.note || "No note added";

  const delWrap = $("#modalCapitalDeleteWrap");
  if (me.role === "founder") {
    delWrap.style.display = "block";
    $("#modalCapitalDeleteBtn").onclick = async () => {
      if (confirm("Delete this capital entry permanently?")) {
        await api(`/api/capital/${cap.id}`, "DELETE");
        $("#capitalDetailModal").classList.add("hidden");
        loadCapital();
      }
    };
  } else {
    delWrap.style.display = "none";
  }

  $("#capitalDetailModal").classList.remove("hidden");
}

function renderCapital() {
  const body = $("#capitalBody");
  if (!body) return;
  body.innerHTML = "";
  $("#capitalEmpty").classList.toggle("hidden", allCapital.length > 0);

  allCapital.slice().reverse().forEach((c) => {
    const tr = document.createElement("tr");
    tr.className = "clickable-row";
    const initial = (c.loggedBy || "?").charAt(0).toUpperCase();
    tr.innerHTML = `
      <td data-label="Description / Source" style="font-family:var(--font);font-weight:600;color:var(--text);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(c.description)}">${escapeHtml(c.description)}</td>
      <td data-label="Amount" class="amount-cell" style="color:#22c55e;font-weight:700">+ ${egp(c.amount)}</td>
      <td data-label="Logged by">
        <div class="logged-by-cell">
          <div class="mini-avatar" style="background:rgba(34,197,94,0.15);color:#22c55e">${escapeHtml(initial)}</div>
          <span style="font-family:var(--font);font-size:12.5px">${escapeHtml(c.loggedBy || "—")}</span>
        </div>
      </td>
      <td data-label="Note" class="note-cell" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(c.note || "")}">${c.note ? escapeHtml(c.note) : '<span style="opacity:0.35">—</span>'}</td>
      <td data-label="Date" style="white-space:nowrap">${formatDate12h(c.createdAt)}</td>
      <td>${me.role === "founder" ? `<button class="icon-btn" data-del-capital="${c.id}" title="Delete">✕</button>` : ""}</td>
    `;

    tr.addEventListener("click", (evt) => {
      if (evt.target.closest("[data-del-capital]")) return;
      openCapitalDetail(c.id);
    });

    body.appendChild(tr);
  });

  body.querySelectorAll("[data-del-capital]").forEach((btn) => {
    btn.addEventListener("click", async (evt) => {
      evt.stopPropagation();
      if (confirm("Delete this capital entry?")) {
        await api(`/api/capital/${btn.dataset.delCapital}`, "DELETE");
        loadCapital();
      }
    });
  });
}

function switchPersonalExpenseSubTab(subtabId) {
  const targetId = subtabId.startsWith("subtab-") ? subtabId : `subtab-${subtabId}`;
  const rawId = targetId.replace("subtab-", "");
  document.querySelectorAll("#personalExpenseSubnav .subnav-btn").forEach((btn) => {
    const val = btn.dataset.subtab;
    btn.classList.toggle("active", val === targetId || val === rawId);
  });
  document.querySelectorAll("#tab-expenses .subtab-view").forEach((view) => {
    view.classList.toggle("hidden", view.id !== targetId);
  });
}

// Personal Expense Subnav listeners
document.querySelectorAll("#personalExpenseSubnav .subnav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    switchPersonalExpenseSubTab(btn.dataset.subtab);
  });
});

const quickLogExpBtn = $("#openAddExpenseQuick");
if (quickLogExpBtn) {
  quickLogExpBtn.addEventListener("click", () => {
    switchPersonalExpenseSubTab("subtab-personal-expenses");
    const btn = $("#openAddExpense");
    if (btn) btn.click();
  });
}

const openCapitalModal = () => {
  $("#capDescription").value = "";
  $("#capAmount").value = "";
  $("#capNote").value = "";
  $("#capError").textContent = "";
  $("#capitalModal").classList.remove("hidden");
};
const openAddCapBtn = $("#openAddCapital");
if (openAddCapBtn) openAddCapBtn.addEventListener("click", openCapitalModal);
const openAddCapTableBtn = $("#openAddCapitalTableBtn");
if (openAddCapTableBtn) openAddCapTableBtn.addEventListener("click", openCapitalModal);

const capitalForm = $("#capitalForm");
if (capitalForm) {
  capitalForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#capError").textContent = "";
    const desc = $("#capDescription").value.trim();
    const amt = $("#capAmount").value;
    const note = $("#capNote").value.trim() || null;
    if (!desc) { $("#capError").textContent = "Description is required"; return; }
    if (!amt || isNaN(Number(amt)) || Number(amt) <= 0) { $("#capError").textContent = "Enter a valid positive amount"; return; }
    try {
      await api("/api/capital", "POST", { description: desc, amount: amt, note });
      e.target.reset();
      $("#capitalModal").classList.add("hidden");
      await loadCapital();
    } catch (err) {
      $("#capError").textContent = err.message;
    }
  });
}

/* ─── BRAND EXPENSES (COMPANY MONEY) ────────────────────────── */
async function loadBrandExpenses() {
  allBrandExpenses = await api("/api/brand-expenses");
  renderBrandExpenses();
  renderBrandSummary();
  renderBrandFunds();
}

function renderBrandSummary() {
  const cats = ["Ads", "Printing", "Packaging", "Delivery", "Operations", "Other"];
  const totals = { all: 0 };
  cats.forEach((c) => (totals[c] = 0));
  allBrandExpenses.forEach((e) => {
    totals.all += e.amount;
    if (totals[e.category] !== undefined) totals[e.category] += e.amount;
  });
  $("#totalBrandAll").textContent        = egp(totals.all);
  $("#totalBrandAds").textContent        = egp(totals.Ads);
  $("#totalBrandPrinting").textContent   = egp(totals.Printing);
  $("#totalBrandPackaging").textContent  = egp(totals.Packaging);
  $("#totalBrandDelivery").textContent   = egp(totals.Delivery);
  $("#totalBrandOperations").textContent = egp(totals.Operations);
}

function openBrandExpenseDetail(expId) {
  const exp = allBrandExpenses.find((item) => String(item.id) === String(expId));
  if (!exp) return;

  $("#brandDetailCatChip").innerHTML = CAT_CHIPS[exp.category] || escapeHtml(exp.category);
  $("#brandDetailAmount").textContent = egp(exp.amount);
  $("#brandDetailDesc").textContent = exp.description || "—";
  $("#brandDetailLoggedBy").textContent = exp.loggedBy || "—";
  $("#brandDetailDate").textContent = formatDate12h(exp.createdAt);
  $("#brandDetailNote").textContent = exp.note || "No note added";

  const delWrap = $("#modalBrandExpenseDeleteWrap");
  if (me.role === "founder") {
    delWrap.style.display = "block";
    $("#modalBrandExpenseDeleteBtn").onclick = async () => {
      if (confirm("Delete this brand expense entry permanently?")) {
        await api(`/api/brand-expenses/${exp.id}`, "DELETE");
        $("#brandExpenseDetailModal").classList.add("hidden");
        loadBrandExpenses();
      }
    };
  } else {
    delWrap.style.display = "none";
  }

  $("#brandExpenseDetailModal").classList.remove("hidden");
}

function renderBrandExpenses() {
  const filtered = activeBrandFilter === "all"
    ? allBrandExpenses
    : allBrandExpenses.filter((e) => e.category === activeBrandFilter);

  const body = $("#brandExpensesBody");
  body.innerHTML = "";
  $("#brandExpensesEmpty").classList.toggle("hidden", filtered.length > 0);

  filtered.slice().reverse().forEach((e) => {
    const tr = document.createElement("tr");
    tr.className = "clickable-row";
    const initial = (e.loggedBy || "?").charAt(0).toUpperCase();
    tr.innerHTML = `
      <td data-label="Category">${CAT_CHIPS[e.category] || escapeHtml(e.category)}</td>
      <td data-label="Description" style="font-family:var(--font);font-weight:500;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(e.description)}">${escapeHtml(e.description)}</td>
      <td data-label="Amount" class="amount-cell" style="color:#C58A36;font-weight:700">${egp(e.amount)}</td>
      <td data-label="Logged by">
        <div class="logged-by-cell">
          <div class="mini-avatar">${escapeHtml(initial)}</div>
          <span style="font-family:var(--font);font-size:12.5px">${escapeHtml(e.loggedBy || "—")}</span>
        </div>
      </td>
      <td data-label="Note" class="note-cell" style="max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(e.note || "")}">${e.note ? escapeHtml(e.note) : '<span style="opacity:0.35">—</span>'}</td>
      <td data-label="Date" style="white-space:nowrap">${formatDate12h(e.createdAt)}</td>
      <td>${me.role === "founder" ? `<button class="icon-btn" data-del-brand-expense="${e.id}" title="Delete">✕</button>` : ""}</td>
    `;

    tr.addEventListener("click", (evt) => {
      if (evt.target.closest("[data-del-brand-expense]")) return;
      openBrandExpenseDetail(e.id);
    });

    body.appendChild(tr);
  });

  body.querySelectorAll("[data-del-brand-expense]").forEach((btn) => {
    btn.addEventListener("click", async (evt) => {
      evt.stopPropagation();
      if (confirm("Delete this brand expense entry?")) {
        await api(`/api/brand-expenses/${btn.dataset.delBrandExpense}`, "DELETE");
        loadBrandExpenses();
      }
    });
  });
}

/* ─── REVENUE ─────────────────────────────────────────────────── */
let allRevenue = [];
let activeRevFilter = "all";

const REV_CAT_ICON = {
  Orders:              '<svg viewBox="0 0 20 20" fill="currentColor"><path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z"/><path fill-rule="evenodd" d="M4 5a2 2 0 012-2 3 3 0 003 3h2a3 3 0 003-3 2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm3 4a1 1 0 000 2h.01a1 1 0 100-2H7zm3 0a1 1 0 000 2h3a1 1 0 100-2h-3zm-3 4a1 1 0 100 2h.01a1 1 0 100-2H7zm3 0a1 1 0 100 2h3a1 1 0 100-2h-3z" clip-rule="evenodd"/></svg>',
  Stickers:            '<svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M17.707 9.293a1 1 0 010 1.414l-7 7a1 1 0 01-1.414 0l-7-7A.997.997 0 012 10V5a3 3 0 013-3h5c.256 0 .512.098.707.293l7 7zM5 6a1 1 0 100-2 1 1 0 000 2z" clip-rule="evenodd"/></svg>',
  Posters:             '<svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M4 3a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V5a2 2 0 00-2-2H4zm12 12H4l4-8 3 6 2-4 3 6z" clip-rule="evenodd"/></svg>',
  "Mail Subscription": '<svg viewBox="0 0 20 20" fill="currentColor"><path d="M2.003 5.884L10 9.882l7.997-3.998A2 2 0 0016 4H4a2 2 0 00-1.997 1.884z"/><path d="M18 8.118l-8 4-8-4V14a2 2 0 002 2h12a2 2 0 002-2V8.118z"/></svg>',
  Other:               '<svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 2a4 4 0 00-4 4v1H5a1 1 0 00-.994.89l-1 9A1 1 0 004 18h12a1 1 0 00.994-1.11l-1-9A1 1 0 0015 7h-1V6a4 4 0 00-4-4zm2 5V6a2 2 0 10-4 0v1h4zm-6 3a1 1 0 112 0 1 1 0 01-2 0zm7-1a1 1 0 100 2 1 1 0 000-2z" clip-rule="evenodd"/></svg>',
};

const REV_CAT_CHIPS = {
  Orders:              `<span class="cat-chip cat-chip-orders">${REV_CAT_ICON.Orders} Orders</span>`,
  Stickers:            `<span class="cat-chip cat-chip-stickers">${REV_CAT_ICON.Stickers} Stickers</span>`,
  Posters:             `<span class="cat-chip cat-chip-posters">${REV_CAT_ICON.Posters} Posters</span>`,
  "Mail Subscription": `<span class="cat-chip cat-chip-mail">${REV_CAT_ICON["Mail Subscription"]} Mail Sub</span>`,
  Other:               `<span class="cat-chip cat-chip-other">${REV_CAT_ICON.Other} Other</span>`,
};

async function loadRevenue() {
  allRevenue = await api("/api/revenue");
  renderRevenue();
  renderRevenueSummary();
  renderBrandFunds();
}

function renderRevenueSummary() {
  const totals = { all: 0, Stickers: 0, Posters: 0, "Mail Subscription": 0, Other: 0 };
  allRevenue.forEach((r) => {
    totals.all += r.amount;
    if (totals[r.category] !== undefined) totals[r.category] += r.amount;
  });
  $("#totalRevAll").textContent   = egp(totals.all);
  $("#totalStickers").textContent = egp(totals.Stickers);
  $("#totalPosters").textContent  = egp(totals.Posters);
  $("#totalMail").textContent     = egp(totals["Mail Subscription"]);
  $("#totalOther").textContent    = egp(totals.Other);
}

function openRevenueDetail(revId) {
  const rev = allRevenue.find((item) => String(item.id) === String(revId));
  if (!rev) return;

  $("#revDetailCatChip").innerHTML = REV_CAT_CHIPS[rev.category] || escapeHtml(rev.category);
  $("#revDetailAmount").textContent = egp(rev.amount);
  $("#revDetailDesc").textContent = rev.description || "—";
  $("#revDetailCollectedBy").textContent = rev.collectedBy || "—";
  $("#revDetailDate").textContent = formatDate12h(rev.createdAt);
  $("#revDetailNote").textContent = rev.note || "No note added";

  const delWrap = $("#modalRevenueDeleteWrap");
  const editWrap = $("#modalRevenueEditWrap");
  if (me.role === "founder") {
    delWrap.style.display = "block";
    $("#modalRevenueDeleteBtn").onclick = async () => {
      if (confirm("Delete this revenue entry permanently?")) {
        await api(`/api/revenue/${rev.id}`, "DELETE");
        $("#revenueDetailModal").classList.add("hidden");
        loadRevenue();
      }
    };
    if (editWrap) {
      editWrap.style.display = "block";
      $("#modalRevenueEditBtn").onclick = () => {
        $("#revenueDetailModal").classList.add("hidden");
        openEditRevenueModal(rev.id);
      };
    }
  } else {
    delWrap.style.display = "none";
    if (editWrap) editWrap.style.display = "none";
  }

  $("#revenueDetailModal").classList.remove("hidden");
}

function renderRevenue() {
  const filtered = activeRevFilter === "all"
    ? allRevenue
    : allRevenue.filter((r) => r.category === activeRevFilter);

  const body = $("#revenueBody");
  body.innerHTML = "";
  $("#revenueEmpty").classList.toggle("hidden", filtered.length > 0);

  filtered.slice().reverse().forEach((r) => {
    const tr = document.createElement("tr");
    tr.className = "clickable-row";
    const initial = (r.collectedBy || "?").charAt(0).toUpperCase();
    tr.innerHTML = `
      <td data-label="Category">${REV_CAT_CHIPS[r.category] || escapeHtml(r.category)}</td>
      <td data-label="Description" style="font-family:var(--font);font-weight:500;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(r.description)}">${escapeHtml(r.description)}</td>
      <td data-label="Amount" class="amount-cell" style="color:var(--success, #528265);font-weight:700">${egp(r.amount)}</td>
      <td data-label="Collected by">
        <div class="logged-by-cell">
          <div class="mini-avatar">${escapeHtml(initial)}</div>
          <span style="font-family:var(--font);font-size:12.5px">${escapeHtml(r.collectedBy || "—")}</span>
        </div>
      </td>
      <td data-label="Note" class="note-cell" style="max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(r.note || "")}">${r.note ? escapeHtml(r.note) : '<span style="opacity:0.35">—</span>'}</td>
      <td data-label="Date" style="white-space:nowrap">${formatDate12h(r.createdAt)}</td>
      <td>${me.role === "founder" ? `<button class="icon-btn" data-del-revenue="${r.id}" title="Delete">✕</button>` : ""}</td>
    `;

    tr.addEventListener("click", (evt) => {
      if (evt.target.closest("[data-del-revenue]")) return;
      openRevenueDetail(r.id);
    });

    body.appendChild(tr);
  });

  body.querySelectorAll("[data-del-revenue]").forEach((btn) => {
    btn.addEventListener("click", async (evt) => {
      evt.stopPropagation();
      if (confirm("Delete this revenue entry?")) {
        await api(`/api/revenue/${btn.dataset.delRevenue}`, "DELETE");
        loadRevenue();
      }
    });
  });
}

/* ════════════════════════════════════════════════════════════════
   PRINT & EXPORT ENGINE (SC03h-B976 Mini Cat Printer & Standard A4)
   ════════════════════════════════════════════════════════════════ */

// Active Printer Target: "sc03h" (SC03h-B976 Thermal Printer) or "standard" (Normal / A4)
let currentPrinterTarget = localStorage.getItem("static_printer_target") || "sc03h";
let printerAlwaysAsk = false;
let pendingPrintJob = null;
let selectedModalTarget = currentPrinterTarget;

function updateTopbarPrinterTabs() {
  const sc03hBtn = $("#tabPrinterSc03h");
  const normalBtn = $("#tabPrinterNormal");
  const isSc03h = currentPrinterTarget === "sc03h";
  if (sc03hBtn) sc03hBtn.classList.toggle("active", isSc03h);
  if (normalBtn) normalBtn.classList.toggle("active", !isSc03h);
}

function updateTopbarPrinterBadge() {
  updateTopbarPrinterTabs();
}

function selectPrinterChoiceCard(target) {
  selectedModalTarget = target;
  const catCard = $("#printerChoiceCat");
  const stdCard = $("#printerChoiceStandard");
  const saveImgBtn = $("#savePrinterImageBtn");
  const catTip = $("#printerCatAppTip");

  if (catCard && stdCard) {
    if (target === "sc03h") {
      catCard.classList.add("active");
      stdCard.classList.remove("active");
      if (saveImgBtn) saveImgBtn.style.display = "inline-flex";
      if (catTip) catTip.style.display = "flex";
    } else {
      catCard.classList.remove("active");
      stdCard.classList.add("active");
      if (saveImgBtn) saveImgBtn.style.display = "none";
      if (catTip) catTip.style.display = "none";
    }
  }
}

function initPrinterSystem() {
  updateTopbarPrinterTabs();

  const sc03hBtn = $("#tabPrinterSc03h");
  const normalBtn = $("#tabPrinterNormal");

  if (sc03hBtn && !sc03hBtn.dataset.bound) {
    sc03hBtn.dataset.bound = "1";
    sc03hBtn.addEventListener("click", () => {
      currentPrinterTarget = "sc03h";
      localStorage.setItem("static_printer_target", "sc03h");
      updateTopbarPrinterTabs();
    });
  }

  if (normalBtn && !normalBtn.dataset.bound) {
    normalBtn.dataset.bound = "1";
    normalBtn.addEventListener("click", () => {
      currentPrinterTarget = "standard";
      localStorage.setItem("static_printer_target", "standard");
      updateTopbarPrinterTabs();
    });
  }

  const catCard = $("#printerChoiceCat");
  const stdCard = $("#printerChoiceStandard");
  if (catCard && !catCard.dataset.bound) {
    catCard.dataset.bound = "1";
    catCard.addEventListener("click", () => selectPrinterChoiceCard("sc03h"));
  }
  if (stdCard && !stdCard.dataset.bound) {
    stdCard.dataset.bound = "1";
    stdCard.addEventListener("click", () => selectPrinterChoiceCard("standard"));
  }

  const alwaysAskBox = $("#printerAlwaysAskCheckbox");
  if (alwaysAskBox && !alwaysAskBox.dataset.bound) {
    alwaysAskBox.dataset.bound = "1";
    alwaysAskBox.checked = printerAlwaysAsk;
    alwaysAskBox.addEventListener("change", () => {
      printerAlwaysAsk = alwaysAskBox.checked;
      localStorage.setItem("static_printer_always_ask", printerAlwaysAsk ? "true" : "false");
    });
  }

  const modalEl = $("#printerModal");
  if (modalEl && !modalEl.dataset.boundClose) {
    modalEl.dataset.boundClose = "1";
    modalEl.querySelectorAll("[data-close='printerModal']").forEach((b) => {
      b.addEventListener("click", () => {
        pendingPrintJob = null;
      });
    });
  }

  // Handle Save as PNG Image (for Cat Printer Companion App)
  const saveImgBtn = $("#savePrinterImageBtn");
  if (saveImgBtn && !saveImgBtn.dataset.bound) {
    saveImgBtn.dataset.bound = "1";
    saveImgBtn.addEventListener("click", () => {
      const modal = $("#printerModal");
      if (modal) modal.classList.add("hidden");
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";

      if (pendingPrintJob) {
        const job = pendingPrintJob;
        pendingPrintJob = null;

        if (job.type === "order" && job.orderId) {
          downloadReceiptPng(job.orderId);
        } else if (job.type === "barcode" && job.item) {
          downloadBarcodeRollPng(job.item, job.qty || 10, job.options || {});
        } else if (job.type === "report" && job.reportType) {
          downloadReportPng(job.reportType, job.period || "month");
        } else if (job.type === "store" && job.storeId) {
          downloadStoreSlipPng(job.storeId);
        } else if (typeof job.onConfirm === "function") {
          job.onConfirm("sc03h");
        }
      }
    });
  }

  const confirmBtn = $("#confirmPrintTargetBtn");
  if (confirmBtn && !confirmBtn.dataset.bound) {
    confirmBtn.dataset.bound = "1";
    confirmBtn.addEventListener("click", () => {
      const chosen = selectedModalTarget || "sc03h";
      const alwaysAsk = alwaysAskBox ? alwaysAskBox.checked : true;
      printerAlwaysAsk = alwaysAsk;
      localStorage.setItem("static_printer_always_ask", alwaysAsk ? "true" : "false");

      currentPrinterTarget = chosen;
      localStorage.setItem("static_printer_target", chosen);
      updateTopbarPrinterBadge();

      const modal = $("#printerModal");
      if (modal) modal.classList.add("hidden");
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";

      if (pendingPrintJob && typeof pendingPrintJob.onConfirm === "function") {
        const job = pendingPrintJob;
        pendingPrintJob = null;
        job.onConfirm(chosen);
      }
    });
  }
}

function requestPrinterChoice(options = {}) {
  const modal = $("#printerModal");
  if (!modal) {
    if (typeof options.onConfirm === "function") options.onConfirm(options.defaultTarget || currentPrinterTarget || "sc03h");
    return;
  }

  pendingPrintJob = {
    type: options.type || "generic",
    orderId: options.orderId,
    item: options.item,
    qty: options.qty,
    options: options.options,
    reportType: options.reportType,
    period: options.period,
    storeId: options.storeId,
    docTitle: options.docTitle,
    defaultTarget: options.defaultTarget,
    onConfirm: options.onConfirm,
    mode: options.mode || "print",
  };
  selectedModalTarget = options.defaultTarget || currentPrinterTarget || "sc03h";
  selectPrinterChoiceCard(selectedModalTarget);

  const descEl = $("#printerDocDesc");
  if (descEl) {
    descEl.textContent = options.docTitle || "Select destination format for printing";
  }

  const confirmBtn = $("#confirmPrintTargetBtn");
  if (confirmBtn) {
    const btnSpan = confirmBtn.querySelector("span");
    if (btnSpan) {
      btnSpan.textContent = options.mode === "settings" ? "Save Default" : "Print via Browser";
    }
  }

  const alwaysAskBox = $("#printerAlwaysAskCheckbox");
  if (alwaysAskBox) {
    alwaysAskBox.checked = printerAlwaysAsk;
  }

  modal.classList.remove("hidden");
}

function executePrint(target, renderFn) {
  const section = $("#printSection");
  if (!section) return;

  // Clear any modal scroll locks
  document.body.style.overflow = "";
  document.documentElement.style.overflow = "";

  if (target === "sc03h") {
    document.body.classList.add("print-target-sc03h");
    document.body.classList.remove("print-target-standard");
  } else {
    document.body.classList.add("print-target-standard");
    document.body.classList.remove("print-target-sc03h");
  }

  // Dynamic @page rule: 58mm auto for continuous thermal roll vs auto for A4
  let dynStyle = document.getElementById("dynamicPrintPageStyle");
  if (!dynStyle) {
    dynStyle = document.createElement("style");
    dynStyle.id = "dynamicPrintPageStyle";
    document.head.appendChild(dynStyle);
  }

  if (target === "sc03h") {
    dynStyle.innerHTML = `
      @page {
        size: 58mm auto !important;
        margin: 0mm !important;
      }
      @media print {
        html, body {
          width: 58mm !important;
          margin: 0 auto !important;
          padding: 0 !important;
          background: #ffffff !important;
          color: #000000 !important;
        }
      }
    `;
  } else {
    dynStyle.innerHTML = `
      @page {
        size: auto !important;
        margin: 5mm auto !important;
      }
      @media print {
        html, body {
          height: auto !important;
          overflow: hidden !important;
        }
        #printSection {
          page-break-inside: avoid !important;
          break-inside: avoid !important;
          page-break-after: avoid !important;
          break-after: avoid !important;
          page-break-before: avoid !important;
          break-before: avoid !important;
        }
        .print-receipt, .receipt-paper {
          page-break-inside: avoid !important;
          break-inside: avoid !important;
          page-break-after: avoid !important;
          break-after: avoid !important;
          page-break-before: avoid !important;
          break-before: avoid !important;
        }
      }
    `;
  }

  renderFn(section);

  setTimeout(() => {
    window.print();
  }, 120);

  const cleanup = () => {
    section.innerHTML = "";
    document.body.classList.remove("print-target-sc03h");
    document.body.classList.remove("print-target-standard");
    if (dynStyle) dynStyle.innerHTML = "";
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  setTimeout(cleanup, 5000);
}

/** Filter an array to the selected period. dateField defaults to 'createdAt'. */
function filterByPeriod(items, period, dateField = "createdAt") {
  if (period === "all") return items;
  const now   = new Date();
  const start = new Date();
  if (period === "week") {
    start.setDate(now.getDate() - now.getDay()); // Sunday of current week
    start.setHours(0, 0, 0, 0);
  } else if (period === "month") {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  }
  return items.filter((item) => new Date(item[dateField]) >= start);
}

const PERIOD_LABEL = { all: "All Time", month: "This Month", week: "This Week" };

/* ─── SC03h CONTINUOUS THERMAL REPORT RENDERER ─────────────────── */
function renderSc03hReport(type, period) {
  const label   = PERIOD_LABEL[period] || period || "";
  const dateStr = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const byStr   = me ? me.username : "Staff";

  let reportTitle = "REPORT SUMMARY";
  let kpisHtml = "";
  let entriesHtml = "";

  if (type === "orders") {
    reportTitle = "ORDERS SUMMARY";
    const data = filterByPeriod(allOrders, period);
    const totalRevenue = data.reduce((s, o) =>
      s + Math.max(0, (o.items || []).reduce((si, it) => si + it.qty * it.price, 0) + Number(o.shippingPrice || 0) - Number(o.discount || 0)), 0);
    const paid      = data.filter((o) => o.paymentStatus  === "paid").length;
    const delivered = data.filter((o) => o.deliveryStatus === "delivered").length;

    kpisHtml = `
      <div class="sc03h-report-kpis">
        <div class="sc03h-kpi-row sc03h-kpi-main">
          <span>TOTAL REVENUE:</span>
          <span>${money(totalRevenue)} EGP</span>
        </div>
        <div class="sc03h-kpi-row"><span>Total Orders:</span><span style="font-weight:900;">${data.length}</span></div>
        <div class="sc03h-kpi-row"><span>Paid Orders:</span><span style="font-weight:900;">${paid}</span></div>
        <div class="sc03h-kpi-row"><span>Delivered:</span><span style="font-weight:900;">${delivered}</span></div>
      </div>
    `;

    entriesHtml = data.length ? data.map((o, idx) => {
      const tot = Math.max(0, (o.items || []).reduce((s, it) => s + it.qty * it.price, 0) + Number(o.shippingPrice || 0) - Number(o.discount || 0));
      const itemsList = (o.items || []).map((it) => `${it.qty}x ${it.name}`).join(", ") || "—";
      const code = formatOrderId(o.id);
      return `
        <div class="sc03h-entry-card">
          <div class="sc03h-entry-header">
            <span>#${idx + 1} · ORD-${escapeHtml(code)}</span>
            <span>${money(tot)} EGP</span>
          </div>
          <div class="sc03h-entry-sub"><strong>${escapeHtml(o.customerName)}</strong> ${o.phone ? `(${escapeHtml(o.phone)})` : ""}</div>
          <div class="sc03h-entry-sub" style="font-size:10px;">${escapeHtml(itemsList)}</div>
          <div class="sc03h-entry-footer">
            <span style="text-transform:uppercase;">${escapeHtml(o.paymentStatus)} · ${escapeHtml(o.deliveryStatus)}</span>
            <span>${formatDate12h(o.createdAt)}</span>
          </div>
        </div>
      `;
    }).join("") : '<div style="text-align:center;padding:12px;font-size:11px;">No orders found for this period.</div>';

  } else if (type === "expenses") {
    reportTitle = "EXPENSES SUMMARY";
    const data = filterByPeriod(allExpenses, period);
    const cats = ["Ads", "Printing", "Packaging", "Delivery"];
    const totals = { all: 0 };
    cats.forEach((c) => (totals[c] = 0));
    data.forEach((e) => {
      totals.all += e.amount;
      if (totals[e.category] !== undefined) totals[e.category] += e.amount;
    });

    kpisHtml = `
      <div class="sc03h-report-kpis">
        <div class="sc03h-kpi-row sc03h-kpi-main">
          <span>TOTAL SPENT:</span>
          <span>${egp(totals.all)}</span>
        </div>
        <div class="sc03h-kpi-row"><span>Ads:</span><span style="font-weight:900;">${egp(totals.Ads)}</span></div>
        <div class="sc03h-kpi-row"><span>Printing:</span><span style="font-weight:900;">${egp(totals.Printing)}</span></div>
        <div class="sc03h-kpi-row"><span>Packaging:</span><span style="font-weight:900;">${egp(totals.Packaging)}</span></div>
        <div class="sc03h-kpi-row"><span>Delivery:</span><span style="font-weight:900;">${egp(totals.Delivery)}</span></div>
      </div>
    `;

    entriesHtml = data.length ? data.slice().reverse().map((e, idx) => `
      <div class="sc03h-entry-card">
        <div class="sc03h-entry-header">
          <span>#${idx + 1} [${escapeHtml(e.category)}]</span>
          <span>${egp(e.amount)}</span>
        </div>
        <div class="sc03h-entry-sub">${escapeHtml(e.description)}${e.note ? ` · ${escapeHtml(e.note)}` : ""}</div>
        <div class="sc03h-entry-footer">
          <span>By: ${escapeHtml(e.loggedBy || "—")}</span>
          <span>${formatDate12h(e.createdAt)}</span>
        </div>
      </div>
    `).join("") : '<div style="text-align:center;padding:12px;font-size:11px;">No expenses found for this period.</div>';

  } else if (type === "brand-expenses") {
    reportTitle = "BRAND EXPENSES";
    const data = filterByPeriod(allBrandExpenses, period);
    const cats = ["Ads", "Printing", "Packaging", "Delivery", "Operations", "Other"];
    const totals = { all: 0 };
    cats.forEach((c) => (totals[c] = 0));
    data.forEach((e) => {
      totals.all += e.amount;
      if (totals[e.category] !== undefined) totals[e.category] += e.amount;
    });

    kpisHtml = `
      <div class="sc03h-report-kpis">
        <div class="sc03h-kpi-row sc03h-kpi-main">
          <span>TOTAL BRAND:</span>
          <span>${egp(totals.all)}</span>
        </div>
        <div class="sc03h-kpi-row"><span>Ads:</span><span>${egp(totals.Ads)}</span></div>
        <div class="sc03h-kpi-row"><span>Printing:</span><span>${egp(totals.Printing)}</span></div>
        <div class="sc03h-kpi-row"><span>Packaging:</span><span>${egp(totals.Packaging)}</span></div>
        <div class="sc03h-kpi-row"><span>Delivery:</span><span>${egp(totals.Delivery)}</span></div>
        <div class="sc03h-kpi-row"><span>Operations:</span><span>${egp(totals.Operations)}</span></div>
      </div>
    `;

    entriesHtml = data.length ? data.slice().reverse().map((e, idx) => `
      <div class="sc03h-entry-card">
        <div class="sc03h-entry-header">
          <span>#${idx + 1} [${escapeHtml(e.category)}]</span>
          <span>${egp(e.amount)}</span>
        </div>
        <div class="sc03h-entry-sub">${escapeHtml(e.description)}${e.note ? ` · ${escapeHtml(e.note)}` : ""}</div>
        <div class="sc03h-entry-footer">
          <span>By: ${escapeHtml(e.loggedBy || "—")}</span>
          <span>${formatDate12h(e.createdAt)}</span>
        </div>
      </div>
    `).join("") : '<div style="text-align:center;padding:12px;font-size:11px;">No brand expenses found.</div>';

  } else if (type === "revenue") {
    reportTitle = "REVENUE SUMMARY";
    const data = filterByPeriod(allRevenue, period);
    const totals = { all: 0, Stickers: 0, Posters: 0, "Mail Subscription": 0, Other: 0 };
    data.forEach((r) => {
      totals.all += r.amount;
      if (totals[r.category] !== undefined) totals[r.category] += r.amount;
    });

    kpisHtml = `
      <div class="sc03h-report-kpis">
        <div class="sc03h-kpi-row sc03h-kpi-main">
          <span>TOTAL REVENUE:</span>
          <span>${egp(totals.all)}</span>
        </div>
        <div class="sc03h-kpi-row"><span>Stickers:</span><span>${egp(totals.Stickers)}</span></div>
        <div class="sc03h-kpi-row"><span>Posters:</span><span>${egp(totals.Posters)}</span></div>
        <div class="sc03h-kpi-row"><span>Mail Sub:</span><span>${egp(totals["Mail Subscription"])}</span></div>
        <div class="sc03h-kpi-row"><span>Other:</span><span>${egp(totals.Other)}</span></div>
      </div>
    `;

    entriesHtml = data.length ? data.slice().reverse().map((r, idx) => `
      <div class="sc03h-entry-card">
        <div class="sc03h-entry-header">
          <span>#${idx + 1} [${escapeHtml(r.category)}]</span>
          <span>${egp(r.amount)}</span>
        </div>
        <div class="sc03h-entry-sub">${escapeHtml(r.description)}${r.note ? ` · ${escapeHtml(r.note)}` : ""}</div>
        <div class="sc03h-entry-footer">
          <span>By: ${escapeHtml(r.collectedBy || "—")}</span>
          <span>${formatDate12h(r.createdAt)}</span>
        </div>
      </div>
    `).join("") : '<div style="text-align:center;padding:12px;font-size:11px;">No revenue logged for this period.</div>';

  } else if (type === "brand-funds") {
    reportTitle = "TREASURY & BRAND FUNDS";
    const revData = filterByPeriod(allRevenue, period);
    const expData = filterByPeriod(allBrandExpenses, period);
    const totalRev = revData.reduce((s, r) => s + r.amount, 0);
    const totalExp = expData.reduce((s, e) => s + e.amount, 0);
    const netFunds = totalRev - totalExp;

    const txs = [
      ...revData.map((r) => ({ type: "Inflow", ...r })),
      ...expData.map((e) => ({ type: "Outflow", ...e }))
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    kpisHtml = `
      <div class="sc03h-report-kpis">
        <div class="sc03h-kpi-row sc03h-kpi-main">
          <span>NET FUNDS:</span>
          <span>${egp(netFunds)}</span>
        </div>
        <div class="sc03h-kpi-row"><span>Total Inflow (+):</span><span style="font-weight:900;">${egp(totalRev)}</span></div>
        <div class="sc03h-kpi-row"><span>Total Outflow (−):</span><span style="font-weight:900;">${egp(totalExp)}</span></div>
      </div>
    `;

    entriesHtml = txs.length ? txs.map((t, idx) => `
      <div class="sc03h-entry-card">
        <div class="sc03h-entry-header">
          <span>#${idx + 1} ${t.type === 'Inflow' ? '[+]' : '[−]'} ${escapeHtml(t.category)}</span>
          <span style="font-weight:900;">${t.type === 'Inflow' ? '+' : '−'}${egp(Math.abs(t.amount))}</span>
        </div>
        <div class="sc03h-entry-sub">${escapeHtml(t.description)}</div>
        <div class="sc03h-entry-footer">
          <span>${escapeHtml(t.collectedBy || t.loggedBy || "—")}</span>
          <span>${formatDate12h(t.createdAt)}</span>
        </div>
      </div>
    `).join("") : '<div style="text-align:center;padding:12px;font-size:11px;">No transactions recorded.</div>';
  }

  const barcodeReportSvg = generateCode128BarcodeSVG(
    "RPT-" + type.toUpperCase().slice(0, 4) + "-" + period.toUpperCase(),
    { moduleWidth: 2.15, barHeight: 40, showText: false, quietModules: 6 }
  );

  return `
    <div class="print-report-sc03h">
      <div class="sc03h-header">
        <div class="sc03h-brand">STATIC</div>
        <div class="sc03h-report-title">${reportTitle}</div>
        <div class="sc03h-report-meta">${label} · ${dateStr}<br/>Generated by ${escapeHtml(byStr)}</div>
      </div>
      <div class="sc03h-solid-bar"></div>

      ${kpisHtml}

      <div class="sc03h-thick-divider">================================</div>
      <div class="sc03h-items-title">RECORDED ENTRIES</div>
      <div class="sc03h-thick-divider">--------------------------------</div>

      <div class="sc03h-report-entries">
        ${entriesHtml}
      </div>

      <div class="sc03h-thick-divider">================================</div>

      <div class="sc03h-barcode-wrap">
        <div class="sc03h-barcode-svg-container">
          ${barcodeReportSvg}
        </div>
        <div class="sc03h-barcode-caption">* STATIC FINANCIAL SYSTEM · ${dateStr} *</div>
      </div>

      <div class="sc03h-footer">
        <div class="sc03h-thanks">STATIC ARCHIVE &amp; REPORT</div>
        <div class="sc03h-ig">@static._.eg</div>
      </div>
    </div>
  `;
}

/* ─── STANDARD A4 REPORT RENDERER ──────────────────────────────── */
function renderStandardReport(type, period) {
  const label   = PERIOD_LABEL[period] || "";
  const dateStr = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });
  const byStr   = me ? me.username : "";

  if (type === "orders") {
    const data = filterByPeriod(allOrders, period);
    const totalRevenue = data.reduce((s, o) =>
      s + Math.max(0, (o.items || []).reduce((si, it) => si + it.qty * it.price, 0) + Number(o.shippingPrice || 0) - Number(o.discount || 0)), 0);
    const paid      = data.filter((o) => o.paymentStatus  === "paid").length;
    const delivered = data.filter((o) => o.deliveryStatus === "delivered").length;

    return `
      <div class="print-brand">
        <div class="print-brand-name">STATIC</div>
        <div class="print-brand-sub">Orders Report &mdash; ${label}</div>
      </div>
      <div class="print-meta">
        <div>Generated: ${dateStr}</div>
        <div>By: ${escapeHtml(byStr)}</div>
        <div>Period: ${label}</div>
      </div>
      <div class="print-totals-grid">
        <div class="print-total-item"><span class="print-total-label">Total Orders</span><span class="print-total-amount print-total-main">${data.length}</span></div>
        <div class="print-total-item"><span class="print-total-label">Total Revenue</span><span class="print-total-amount print-total-main">${money(totalRevenue)} EGP</span></div>
        <div class="print-total-item"><span class="print-total-label">Paid</span><span class="print-total-amount">${paid}</span></div>
        <div class="print-total-item"><span class="print-total-label">Delivered</span><span class="print-total-amount">${delivered}</span></div>
      </div>
      <div class="print-divider"></div>
      <table class="print-report-table">
        <thead>
          <tr><th>#</th><th>Customer</th><th>Phone</th><th>Items</th><th>Address</th><th>Total</th><th>Shipping</th><th>Payment</th><th>Delivery</th><th>Date</th></tr>
        </thead>
        <tbody>
          ${data.map((o, i) => {
            const tot = Math.max(0, (o.items||[]).reduce((s,it)=>s+it.qty*it.price,0) + Number(o.shippingPrice||0) - Number(o.discount||0));
            const its = (o.items||[]).map(it=>`${it.name} x${it.qty}`).join(", ") || "—";
            return `<tr>
              <td>${i+1}</td><td>${escapeHtml(o.customerName)}</td><td>${escapeHtml(o.phone||"—")}</td>
              <td>${escapeHtml(its)}</td><td>${escapeHtml(o.address||"—")}</td>
              <td><strong>${money(tot)} EGP</strong></td><td>${money(o.shippingPrice)} EGP</td>
              <td style="text-transform:capitalize">${o.paymentStatus}</td>
              <td style="text-transform:capitalize">${o.deliveryStatus}</td>
              <td>${formatDate12h(o.createdAt)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
      ${data.length === 0 ? '<p style="text-align:center;color:#888;padding:24px">No orders found for this period.</p>' : ""}
    `;
  } else if (type === "expenses") {
    const data = filterByPeriod(allExpenses, period);
    const cats = ["Ads", "Printing", "Packaging", "Delivery"];
    const totals = { all: 0 };
    cats.forEach((c) => (totals[c] = 0));
    data.forEach((e) => {
      totals.all += e.amount;
      if (totals[e.category] !== undefined) totals[e.category] += e.amount;
    });

    return `
      <div class="print-brand">
        <div class="print-brand-name">STATIC</div>
        <div class="print-brand-sub">Expense Report &mdash; ${label}</div>
      </div>
      <div class="print-meta">
        <div>Generated: ${dateStr}</div>
        <div>By: ${escapeHtml(byStr)}</div>
        <div>Period: ${label}</div>
      </div>
      <div class="print-totals-grid">
        <div class="print-total-item"><span class="print-total-label">Total Spent</span><span class="print-total-amount print-total-main">${egp(totals.all)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Ads</span><span class="print-total-amount">${egp(totals.Ads)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Printing</span><span class="print-total-amount">${egp(totals.Printing)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Packaging</span><span class="print-total-amount">${egp(totals.Packaging)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Delivery</span><span class="print-total-amount">${egp(totals.Delivery)}</span></div>
      </div>
      <div class="print-divider"></div>
      <table class="print-report-table">
        <thead>
          <tr><th>#</th><th>Category</th><th>Description</th><th>Amount</th><th>Logged by</th><th>Note</th><th>Date</th></tr>
        </thead>
        <tbody>
          ${data.slice().reverse().map((e, i) => `<tr>
            <td>${i+1}</td><td>${escapeHtml(e.category)}</td><td>${escapeHtml(e.description)}</td>
            <td><strong>${egp(e.amount)}</strong></td><td>${escapeHtml(e.loggedBy||"—")}</td>
            <td>${escapeHtml(e.note||"—")}</td>
            <td>${formatDate12h(e.createdAt)}</td>
          </tr>`).join("")}
        </tbody>
      </table>
      ${data.length === 0 ? '<p style="text-align:center;color:#888;padding:24px">No expenses found for this period.</p>' : ""}
    `;
  } else if (type === "brand-expenses") {
    const data = filterByPeriod(allBrandExpenses, period);
    const cats = ["Ads", "Printing", "Packaging", "Delivery", "Operations", "Other"];
    const totals = { all: 0 };
    cats.forEach((c) => (totals[c] = 0));
    data.forEach((e) => {
      totals.all += e.amount;
      if (totals[e.category] !== undefined) totals[e.category] += e.amount;
    });

    return `
      <div class="print-brand">
        <div class="print-brand-name">STATIC</div>
        <div class="print-brand-sub">Brand Expenses Report (Company Funds) &mdash; ${label}</div>
      </div>
      <div class="print-meta">
        <div>Generated: ${dateStr}</div>
        <div>By: ${escapeHtml(byStr)}</div>
        <div>Period: ${label}</div>
      </div>
      <div class="print-totals-grid">
        <div class="print-total-item"><span class="print-total-label">Total Brand Spent</span><span class="print-total-amount print-total-main">${egp(totals.all)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Ads</span><span class="print-total-amount">${egp(totals.Ads)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Printing</span><span class="print-total-amount">${egp(totals.Printing)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Packaging</span><span class="print-total-amount">${egp(totals.Packaging)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Delivery</span><span class="print-total-amount">${egp(totals.Delivery)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Operations</span><span class="print-total-amount">${egp(totals.Operations)}</span></div>
      </div>
      <div class="print-divider"></div>
      <table class="print-report-table">
        <thead>
          <tr><th>#</th><th>Category</th><th>Description</th><th>Amount</th><th>Logged by</th><th>Note</th><th>Date</th></tr>
        </thead>
        <tbody>
          ${data.slice().reverse().map((e, i) => `<tr>
            <td>${i+1}</td><td>${escapeHtml(e.category)}</td><td>${escapeHtml(e.description)}</td>
            <td><strong>${egp(e.amount)}</strong></td><td>${escapeHtml(e.loggedBy||"—")}</td>
            <td>${escapeHtml(e.note||"—")}</td>
            <td>${formatDate12h(e.createdAt)}</td>
          </tr>`).join("")}
        </tbody>
      </table>
      ${data.length === 0 ? '<p style="text-align:center;color:#888;padding:24px">No brand expenses found for this period.</p>' : ""}
    `;
  } else if (type === "revenue") {
    const data = filterByPeriod(allRevenue, period);
    const totals = { all: 0, Stickers: 0, Posters: 0, "Mail Subscription": 0, Other: 0 };
    data.forEach((r) => {
      totals.all += r.amount;
      if (totals[r.category] !== undefined) totals[r.category] += r.amount;
    });

    return `
      <div class="print-brand">
        <div class="print-brand-name">STATIC</div>
        <div class="print-brand-sub">Revenue Report &mdash; ${label}</div>
      </div>
      <div class="print-meta">
        <div>Generated: ${dateStr}</div>
        <div>By: ${escapeHtml(byStr)}</div>
        <div>Period: ${label}</div>
      </div>
      <div class="print-totals-grid">
        <div class="print-total-item"><span class="print-total-label">Total Revenue</span><span class="print-total-amount print-total-main">${egp(totals.all)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Stickers</span><span class="print-total-amount">${egp(totals.Stickers)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Posters</span><span class="print-total-amount">${egp(totals.Posters)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Mail Sub</span><span class="print-total-amount">${egp(totals["Mail Subscription"])}</span></div>
        <div class="print-total-item"><span class="print-total-label">Other</span><span class="print-total-amount">${egp(totals.Other)}</span></div>
      </div>
      <div class="print-divider"></div>
      <table class="print-report-table">
        <thead>
          <tr><th>#</th><th>Category</th><th>Description</th><th>Amount</th><th>Collected by</th><th>Note</th><th>Date</th></tr>
        </thead>
        <tbody>
          ${data.slice().reverse().map((r, i) => `<tr>
            <td>${i+1}</td><td>${escapeHtml(r.category)}</td><td>${escapeHtml(r.description)}</td>
            <td><strong>${egp(r.amount)}</strong></td><td>${escapeHtml(r.collectedBy||"—")}</td>
            <td>${escapeHtml(r.note||"—")}</td>
            <td>${formatDate12h(r.createdAt)}</td>
          </tr>`).join("")}
        </tbody>
      </table>
      ${data.length === 0 ? '<p style="text-align:center;color:#888;padding:24px">No revenue found for this period.</p>' : ""}
    `;
  } else if (type === "brand-funds") {
    const revData = filterByPeriod(allRevenue, period);
    const expData = filterByPeriod(allBrandExpenses, period);
    const totalRev = revData.reduce((s, r) => s + r.amount, 0);
    const totalExp = expData.reduce((s, e) => s + e.amount, 0);
    const netFunds = totalRev - totalExp;

    const txs = [
      ...revData.map(r => ({ type: "Inflow", ...r })),
      ...expData.map(e => ({ type: "Outflow", ...e }))
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return `
      <div class="print-brand">
        <div class="print-brand-name">STATIC</div>
        <div class="print-brand-sub">Brand Funds & Treasury Report &mdash; ${label}</div>
      </div>
      <div class="print-meta">
        <div>Generated: ${dateStr}</div>
        <div>By: ${escapeHtml(byStr)}</div>
        <div>Period: ${label}</div>
      </div>
      <div class="print-totals-grid">
        <div class="print-total-item"><span class="print-total-label">Net Available Funds</span><span class="print-total-amount print-total-main">${egp(netFunds)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Total Revenue Inflow</span><span class="print-total-amount" style="color:#2E7D32">${egp(totalRev)}</span></div>
        <div class="print-total-item"><span class="print-total-label">Brand Expenses Outflow</span><span class="print-total-amount" style="color:#C58A36">${egp(totalExp)}</span></div>
      </div>
      <div class="print-divider"></div>
      <table class="print-report-table">
        <thead>
          <tr><th>#</th><th>Flow</th><th>Category</th><th>Description</th><th>Amount</th><th>Logged by</th><th>Date</th></tr>
        </thead>
        <tbody>
          ${txs.map((t, i) => `<tr>
            <td>${i+1}</td>
            <td><strong>${t.type}</strong></td>
            <td>${escapeHtml(t.category)}</td>
            <td>${escapeHtml(t.description)}</td>
            <td style="color:${t.type === 'Inflow' ? '#2E7D32' : '#C58A36'}"><strong>${t.type === 'Inflow' ? '+' : '−'}${egp(Math.abs(t.amount))}</strong></td>
            <td>${escapeHtml(t.collectedBy || t.loggedBy || "—")}</td>
            <td>${formatDate12h(t.createdAt)}</td>
          </tr>`).join("")}
        </tbody>
      </table>
      ${txs.length === 0 ? '<p style="text-align:center;color:#888;padding:24px">No transactions recorded for this period.</p>' : ""}
    `;
  }

  return "";
}

function printReport(type, period, target = null) {
  const finalTarget = target || currentPrinterTarget || "sc03h";

  if (finalTarget === "sc03h") {
    downloadReportPng(type, period);
    return;
  }

  executePrint(finalTarget, (section) => {
    section.innerHTML = renderStandardReport(type, period);
  });
}

/* ─── CUSTOMER RECEIPT RENDERER (NORMAL & THERMAL) ────────── */
function renderNormalReceipt(o, isCat = false) {
  const itemsSubtotal = (o.items || []).reduce((sum, it) => {
    const q = Number(it.qty ?? it.quantity ?? 1) || 0;
    const p = Number(it.price ?? it.unitPrice ?? 0) || 0;
    return sum + (q * p);
  }, 0);
  const shipping   = Number(o.shippingPrice || 0);
  const discount   = Math.max(0, Number(o.discount || 0));
  const grandTotal = Math.max(0, itemsSubtotal + shipping - discount);

  const orderDate = new Date(o.createdAt || Date.now());
  const dateFormatted = !isNaN(orderDate.getTime())
    ? orderDate.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })
    : new Date().toLocaleDateString("en-GB");
  const timeFormatted = !isNaN(orderDate.getTime())
    ? orderDate.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true })
    : "";

  const orderCode = formatOrderId(o.id);
  const paymentStatus = (o.paymentStatus || "unpaid").toUpperCase();

  const itemsRows = (o.items && o.items.length > 0)
    ? o.items.map((it) => {
        const q = Number(it.qty ?? it.quantity ?? 1) || 1;
        const p = Number(it.price ?? it.unitPrice ?? 0);
        const name = escapeHtml(it.name || it.itemName || "Item");
        return `
        <div class="receipt-item-line">
          <span class="receipt-item-name">${q} x ${name}</span>
          <span class="receipt-item-price">${money(q * p)} EGP</span>
        </div>
      `;
      }).join("")
    : `<div class="receipt-item-line"><span class="receipt-item-name">1 x Custom Order</span><span class="receipt-item-price">${money(grandTotal)} EGP</span></div>`;

  if (isCat) {
    // Thermal Cat Printer HTML layout (SC03h continuous 58mm roll)
    const barcodeSvg = generateCode128BarcodeSVG(orderCode, {
      moduleWidth: 2.15,
      barHeight: 52,
      showText: true,
      displayText: "ORDER #" + orderCode,
      fontSize: 13,
      className: "receipt-upc-barcode continuous-barcode",
    });

    return `
      <div class="print-receipt target-sc03h-receipt">
        <div class="receipt-paper sc03h-normal-paper">
          <div class="sc03h-cat-logo-wrap">
            <img src="/img/1111-removebg-preview.png" class="sc03h-cat-logo" alt="Static Cat">
          </div>
          <div class="receipt-stars">********************************</div>
          <div class="receipt-title sc03h-title">STATIC</div>
          <div class="receipt-subtitle sc03h-subtitle">CUSTOMER RECEIPT</div>
          <div class="receipt-stars">********************************</div>

          <div class="receipt-meta-row">
            <span>Order #${escapeHtml(orderCode)}</span>
            <span>${dateFormatted} ${timeFormatted}</span>
          </div>
          <div class="receipt-meta-row">
            <span>Customer:</span>
            <span style="font-weight:700;">${escapeHtml(o.customerName || "Customer")}</span>
          </div>
          ${o.phone ? `
          <div class="receipt-meta-row">
            <span>Phone:</span>
            <span style="font-weight:700;">${escapeHtml(o.phone)}</span>
          </div>` : ""}
          ${o.address ? `
          <div class="receipt-meta-row" style="align-items:flex-start;">
            <span>Address:</span>
            <span style="text-align:right;max-width:65%;word-break:break-word;font-weight:600;">${escapeHtml(o.address)}</span>
          </div>` : ""}
          <div class="receipt-meta-row">
            <span>Payment:</span>
            <span style="font-weight:700;">${paymentStatus}</span>
          </div>

          <div class="receipt-divider-dash">--------------------------------</div>

          <div class="receipt-items-list">
            ${itemsRows}
          </div>

          <div class="receipt-divider-dash">--------------------------------</div>

          <div class="receipt-meta-row">
            <span>Items Subtotal:</span>
            <span style="font-weight:700;">${money(itemsSubtotal)} EGP</span>
          </div>
          ${discount > 0 ? `
          <div class="receipt-meta-row" style="color:#c0392b;">
            <span>Discount:</span>
            <span style="font-weight:700;">-${money(discount)} EGP</span>
          </div>` : ""}
          <div class="receipt-meta-row">
            <span>Shipping:</span>
            <span style="font-weight:700;">${shipping > 0 ? `${money(shipping)} EGP` : 'FREE'}</span>
          </div>

          <div class="receipt-divider-dash">================================</div>

          <div class="receipt-total-row">
            <span>TOTAL AMOUNT</span>
            <span>${money(grandTotal)} EGP</span>
          </div>

          <div class="receipt-divider-dash">================================</div>

          <div class="receipt-thankyou">*** THANK YOU! ***</div>

          <div class="receipt-barcode-wrap">
            ${barcodeSvg}
            <div class="receipt-social-link">
              <div class="receipt-ig-handle">@static._.eg</div>
              <div class="receipt-ig-url">instagram.com/static._.eg</div>
            </div>
          </div>
          <div class="sc03h-cut-guide">✂ - - - - - - - - - - - - - - - - ✂</div>
        </div>
      </div>
    `;
  }

  // Classic Normal Receipt (A4 / Desktop single page print) - strictly original look
  const barcodeSvg = generateCode128BarcodeSVG(orderCode, {
    moduleWidth: 2,
    barHeight: 46,
    showText: true,
    displayText: "ORDER #" + orderCode,
    fontSize: 11,
    className: "receipt-upc-barcode",
  });

  return `
    <div class="print-receipt">
      <div class="receipt-paper">
        <div class="receipt-cat-logo-wrap">
          <img src="/img/1111-removebg-preview.png" class="receipt-cat-logo" alt="Static Cat">
        </div>
        <div class="receipt-stars">****************************************</div>
        <div class="receipt-title">RECEIPT</div>
        <div class="receipt-subtitle">STATIC</div>
        <div class="receipt-stars">****************************************</div>

        <div class="receipt-meta-row">
          <span>Order #${escapeHtml(orderCode)}</span>
          <span>${dateFormatted}  ${timeFormatted}</span>
        </div>
        <div class="receipt-meta-row">
          <span>Customer:</span>
          <span style="font-weight:700;">${escapeHtml(o.customerName || "Customer")}</span>
        </div>
        ${o.phone ? `
        <div class="receipt-meta-row">
          <span>Phone:</span>
          <span>${escapeHtml(o.phone)}</span>
        </div>` : ""}
        ${o.address ? `
        <div class="receipt-meta-row" style="align-items:flex-start;">
          <span>Address:</span>
          <span style="text-align:right;max-width:65%;word-break:break-word;">${escapeHtml(o.address)}</span>
        </div>` : ""}
        <div class="receipt-meta-row">
          <span>Payment:</span>
          <span style="font-weight:700;">${paymentStatus}</span>
        </div>

        <div class="receipt-divider-dash">----------------------------------------</div>

        <div class="receipt-items-list">
          ${itemsRows}
        </div>

        <div class="receipt-divider-dash">----------------------------------------</div>

        <div class="receipt-meta-row">
          <span>Items Subtotal:</span>
          <span style="font-weight:600;">${money(itemsSubtotal)} EGP</span>
        </div>
        ${discount > 0 ? `
        <div class="receipt-meta-row" style="color:#c0392b;">
          <span>Discount:</span>
          <span style="font-weight:600;">-${money(discount)} EGP</span>
        </div>` : ""}
        <div class="receipt-meta-row">
          <span>Shipping:</span>
          <span style="font-weight:600;">${shipping > 0 ? `${money(shipping)} EGP` : 'FREE'}</span>
        </div>

        <div class="receipt-divider-dash">----------------------------------------</div>

        <div class="receipt-total-row">
          <span>TOTAL AMOUNT</span>
          <span>${money(grandTotal)} EGP</span>
        </div>

        <div class="receipt-divider-dash">----------------------------------------</div>

        <div class="receipt-thankyou">********** THANK YOU! **********</div>

        <div class="receipt-barcode-wrap">
          ${barcodeSvg}
          <div class="receipt-social-link">
            <div class="receipt-ig-handle">@static._.eg</div>
            <div class="receipt-ig-url">instagram.com/static._.eg</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderSc03hReceipt(o) {
  return renderNormalReceipt(o, true);
}

function renderStandardReceipt(o) {
  return renderNormalReceipt(o, false);
}

/* ─── CANVAS IMAGE EXPORTERS (DIRECT PNG FOR CAT PRINTER COMPANION APPS) ─── */
let cachedCatLogoImg = null;
let catLogoPromise = null;

function getCatLogoImg() {
  if (cachedCatLogoImg && cachedCatLogoImg.complete && cachedCatLogoImg.naturalWidth > 0) {
    return Promise.resolve(cachedCatLogoImg);
  }
  if (!catLogoPromise) {
    catLogoPromise = new Promise((resolve) => {
      if (typeof window === "undefined" || typeof Image === "undefined") {
        return resolve(null);
      }
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        cachedCatLogoImg = img;
        resolve(img);
      };
      img.onerror = () => {
        console.warn("Could not load cat logo from /img/1111-removebg-preview.png");
        resolve(null);
      };
      img.src = "/img/1111-removebg-preview.png";
    });
  }
  return catLogoPromise;
}

// Preload cat logo on startup
if (typeof window !== "undefined") {
  getCatLogoImg();
}

function getCode128Modules(rawText) {
  const text = String(rawText || "").trim() || "1001";
  const codes = [104];
  let checkSum = 104;
  for (let i = 0; i < text.length; i++) {
    let charCode = text.charCodeAt(i);
    let val = (charCode >= 32 && charCode <= 126) ? (charCode - 32) : 0;
    codes.push(val);
    checkSum += (i + 1) * val;
  }
  codes.push(checkSum % 103);
  codes.push(106);

  const modules = [];
  for (let c = 0; c < codes.length; c++) {
    const pattern = CODE128_PATTERNS[codes[c]];
    if (!pattern) continue;
    for (let p = 0; p < pattern.length; p++) {
      const width = parseInt(pattern[p], 10);
      const isBlack = (p % 2 === 0);
      modules.push({ width, isBlack });
    }
  }
  return modules;
}

function wrapCanvasText(ctx, text, maxWidth) {
  if (!text) return [];
  const words = String(text).split(" ");
  const lines = [];
  let cur = "";

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const test = cur ? (cur + " " + w) : w;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function renderReceiptToCanvas(o, canvasWidth = 384, logoImg = null) {
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  const ctx = canvas.getContext("2d");

  // Determine active logo image (either passed explicitly or from cache)
  const activeLogo = (logoImg && logoImg.complete && logoImg.naturalWidth > 0)
    ? logoImg
    : (cachedCatLogoImg && cachedCatLogoImg.complete && cachedCatLogoImg.naturalWidth > 0 ? cachedCatLogoImg : null);

  const itemsSubtotal = (o.items || []).reduce((sum, it) => {
    const q = Number(it.qty ?? it.quantity ?? 1) || 0;
    const p = Number(it.price ?? it.unitPrice ?? 0) || 0;
    return sum + (q * p);
  }, 0);
  const shipping = Number(o.shippingPrice || 0);
  const discount = Math.max(0, Number(o.discount || 0));
  const grandTotal = Math.max(0, itemsSubtotal + shipping - discount);

  const orderDate = new Date(o.createdAt || Date.now());
  const dateFormatted = !isNaN(orderDate.getTime())
    ? orderDate.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })
    : new Date().toLocaleDateString("en-GB");
  const timeFormatted = !isNaN(orderDate.getTime())
    ? orderDate.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true })
    : "";

  const orderCode = formatOrderId(o.id);
  const paymentStatus = (o.paymentStatus || "unpaid").toUpperCase();

  const items = (o.items && o.items.length > 0)
    ? o.items
    : [{ name: "Custom Order", qty: 1, price: grandTotal }];

  const padX = 14;
  const maxContentW = canvasWidth - (padX * 2);

  // Pre-calculate wrapped lines for items and address
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");

  mctx.font = "800 20px 'Courier New', Courier, monospace";
  const wrappedAddress = o.address ? wrapCanvasText(mctx, o.address, maxContentW) : [];

  const preparedItems = items.map((it) => {
    const q = Number(it.qty ?? it.quantity ?? 1) || 1;
    const p = Number(it.price ?? it.unitPrice ?? 0);
    const name = it.name || it.itemName || "Item";
    const displayName = `${q}x ${name}`;
    const priceStr = `${money(q * p)} EGP`;

    mctx.font = "900 22px 'Courier New', Courier, monospace";
    const priceW = mctx.measureText(priceStr).width;
    const maxNameW = Math.max(120, maxContentW - priceW - 14);

    mctx.font = "800 21px 'Courier New', Courier, monospace";
    const nameLines = wrapCanvasText(mctx, displayName, maxNameW);
    return {
      nameLines: nameLines.length ? nameLines : [displayName],
      priceStr
    };
  });

  const totValStr = `${money(grandTotal)} EGP`;
  mctx.font = "900 23px 'Courier New', Courier, monospace";
  const totLblW = mctx.measureText("TOTAL AMOUNT").width;
  mctx.font = "900 27px 'Courier New', Courier, monospace";
  const totValW = mctx.measureText(totValStr).width;
  const totalTwoLines = (totLblW + totValW + 16 > maxContentW);

  // Logo dimensions (518 x 314 px original)
  const logoW = 150;
  const logoH = Math.round(logoW * (314 / 518)); // ~91px

  // Measure total canvas height
  let totalH = 16; // top margin
  if (activeLogo) {
    totalH += logoH + 12; // logo + spacing
  }
  totalH += 30; // stars
  totalH += 48; // STATIC
  totalH += 32; // CUSTOMER RECEIPT
  totalH += 30; // stars
  totalH += 14; // gap
  totalH += 32; // Order #
  totalH += 28; // Date
  totalH += 32; // Customer
  if (o.phone) totalH += 32;
  if (wrappedAddress.length > 0) totalH += 28 + (wrappedAddress.length * 26);
  totalH += 32; // Payment
  totalH += 32; // dashes
  totalH += 28; // Table header (ITEM / PRICE)
  totalH += 26; // dashes
  preparedItems.forEach((it) => {
    totalH += 30 + ((it.nameLines.length - 1) * 26) + 4;
  });
  totalH += 32; // dashes
  totalH += 32; // Subtotal
  if (discount > 0) totalH += 32; // Discount
  totalH += 32; // Shipping
  totalH += 32; // double divider
  totalH += totalTwoLines ? 68 : 46; // TOTAL AMOUNT
  totalH += 32; // double divider
  totalH += 38; // THANK YOU
  totalH += 54 + 8; // Barcode
  totalH += 34; // Barcode caption
  totalH += 36; // IG handle
  totalH += 28; // IG url
  totalH += 32; // Cut guide
  totalH += 24; // Bottom tear margin

  canvas.height = Math.ceil(totalH);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#000000";
  ctx.textBaseline = "middle";

  let y = 16;

  // 1. Cat Logo
  if (activeLogo) {
    const logoX = Math.round((canvasWidth - logoW) / 2);
    ctx.drawImage(activeLogo, logoX, y, logoW, logoH);
    y += logoH + 12;
  }

  // 2. Stars
  ctx.font = "900 20px 'Courier New', Courier, monospace";
  ctx.textAlign = "center";
  ctx.fillText("********************", canvasWidth / 2, y + 10);
  y += 28;

  // 3. Title STATIC
  ctx.font = "900 42px 'Courier New', Courier, monospace";
  ctx.fillText("STATIC", canvasWidth / 2, y + 18);
  y += 44;

  // 4. Subtitle CUSTOMER RECEIPT
  ctx.font = "900 20px 'Courier New', Courier, monospace";
  ctx.fillText("CUSTOMER RECEIPT", canvasWidth / 2, y + 10);
  y += 28;

  // 5. Stars
  ctx.font = "900 20px 'Courier New', Courier, monospace";
  ctx.fillText("********************", canvasWidth / 2, y + 10);
  y += 34;

  // 6. Order #
  ctx.font = "900 25px 'Courier New', Courier, monospace";
  ctx.textAlign = "left";
  ctx.fillText(`Order #${orderCode}`, padX, y + 10);
  y += 30;

  // 7. Date
  ctx.font = "800 18px 'Courier New', Courier, monospace";
  ctx.fillText(`Date: ${dateFormatted} ${timeFormatted}`, padX, y + 8);
  y += 28;

  // 8. Customer
  ctx.font = "900 21px 'Courier New', Courier, monospace";
  ctx.fillText("Customer:", padX, y + 10);
  const custLblW = ctx.measureText("Customer:").width;
  let cname = o.customerName || "Customer";
  const maxCustW = maxContentW - custLblW - 14;
  while (ctx.measureText(cname).width > maxCustW && cname.length > 3) {
    cname = cname.slice(0, -2) + "…";
  }
  ctx.textAlign = "right";
  ctx.font = "800 21px 'Courier New', Courier, monospace";
  ctx.fillText(cname, canvasWidth - padX, y + 10);
  y += 32;

  // 9. Phone
  if (o.phone) {
    ctx.textAlign = "left";
    ctx.font = "900 21px 'Courier New', Courier, monospace";
    ctx.fillText("Phone:", padX, y + 10);
    ctx.textAlign = "right";
    ctx.font = "800 21px 'Courier New', Courier, monospace";
    ctx.fillText(o.phone, canvasWidth - padX, y + 10);
    y += 32;
  }

  // 10. Address
  if (wrappedAddress.length > 0) {
    ctx.textAlign = "left";
    ctx.font = "900 21px 'Courier New', Courier, monospace";
    ctx.fillText("Address:", padX, y + 10);
    y += 26;
    ctx.font = "800 19px 'Courier New', Courier, monospace";
    wrappedAddress.forEach((al) => {
      ctx.fillText(al, padX + 8, y + 8);
      y += 26;
    });
    y += 4;
  }

  // 11. Payment
  ctx.textAlign = "left";
  ctx.font = "900 21px 'Courier New', Courier, monospace";
  ctx.fillText("Payment:", padX, y + 10);
  ctx.textAlign = "right";
  ctx.font = "900 23px 'Courier New', Courier, monospace";
  ctx.fillText(paymentStatus, canvasWidth - padX, y + 10);
  y += 32;

  // 12. Divider dash
  ctx.font = "900 20px 'Courier New', Courier, monospace";
  ctx.textAlign = "center";
  ctx.fillText("--------------------", canvasWidth / 2, y + 10);
  y += 28;

  // 13. Table Header
  ctx.font = "900 19px 'Courier New', Courier, monospace";
  ctx.textAlign = "left";
  ctx.fillText("ITEM", padX, y + 8);
  ctx.textAlign = "right";
  ctx.fillText("PRICE", canvasWidth - padX, y + 8);
  y += 24;

  // 14. Divider dash
  ctx.font = "900 20px 'Courier New', Courier, monospace";
  ctx.textAlign = "center";
  ctx.fillText("--------------------", canvasWidth / 2, y + 8);
  y += 24;

  // 15. Items
  preparedItems.forEach((it) => {
    ctx.font = "800 21px 'Courier New', Courier, monospace";
    ctx.textAlign = "left";
    ctx.fillText(it.nameLines[0], padX, y + 10);

    ctx.font = "900 22px 'Courier New', Courier, monospace";
    ctx.textAlign = "right";
    ctx.fillText(it.priceStr, canvasWidth - padX, y + 10);
    y += 28;

    for (let l = 1; l < it.nameLines.length; l++) {
      ctx.font = "800 20px 'Courier New', Courier, monospace";
      ctx.textAlign = "left";
      ctx.fillText(it.nameLines[l], padX + 12, y + 8);
      y += 26;
    }
    y += 4;
  });

  // 16. Divider dash
  ctx.font = "900 20px 'Courier New', Courier, monospace";
  ctx.textAlign = "center";
  ctx.fillText("--------------------", canvasWidth / 2, y + 10);
  y += 30;

  // 17. Subtotal
  ctx.font = "900 21px 'Courier New', Courier, monospace";
  ctx.textAlign = "left";
  ctx.fillText("Subtotal:", padX, y + 10);
  ctx.textAlign = "right";
  ctx.font = "800 21px 'Courier New', Courier, monospace";
  ctx.fillText(`${money(itemsSubtotal)} EGP`, canvasWidth - padX, y + 10);
  y += 32;

  // 18. Discount
  if (discount > 0) {
    ctx.font = "900 21px 'Courier New', Courier, monospace";
    ctx.textAlign = "left";
    ctx.fillText("Discount:", padX, y + 10);
    ctx.textAlign = "right";
    ctx.font = "900 21px 'Courier New', Courier, monospace";
    ctx.fillText(`-${money(discount)} EGP`, canvasWidth - padX, y + 10);
    y += 32;
  }

  // 19. Shipping
  ctx.font = "900 21px 'Courier New', Courier, monospace";
  ctx.textAlign = "left";
  ctx.fillText("Shipping:", padX, y + 10);
  ctx.textAlign = "right";
  ctx.font = "800 21px 'Courier New', Courier, monospace";
  ctx.fillText(shipping > 0 ? `${money(shipping)} EGP` : "FREE", canvasWidth - padX, y + 10);
  y += 32;

  // 20. Double divider
  ctx.font = "900 20px 'Courier New', Courier, monospace";
  ctx.textAlign = "center";
  ctx.fillText("====================", canvasWidth / 2, y + 10);
  y += 30;

  // 21. TOTAL AMOUNT (Zero Merging Guaranteed)
  if (totalTwoLines) {
    ctx.font = "900 23px 'Courier New', Courier, monospace";
    ctx.textAlign = "left";
    ctx.fillText("TOTAL AMOUNT", padX, y + 10);
    y += 30;
    ctx.font = "900 27px 'Courier New', Courier, monospace";
    ctx.textAlign = "right";
    ctx.fillText(totValStr, canvasWidth - padX, y + 12);
    y += 38;
  } else {
    ctx.font = "900 23px 'Courier New', Courier, monospace";
    ctx.textAlign = "left";
    ctx.fillText("TOTAL AMOUNT", padX, y + 12);
    ctx.textAlign = "right";
    ctx.font = "900 27px 'Courier New', Courier, monospace";
    ctx.fillText(totValStr, canvasWidth - padX, y + 12);
    y += 42;
  }

  // 22. Double divider
  ctx.font = "900 20px 'Courier New', Courier, monospace";
  ctx.textAlign = "center";
  ctx.fillText("====================", canvasWidth / 2, y + 10);
  y += 34;

  // 23. Thank You
  ctx.font = "900 22px 'Courier New', Courier, monospace";
  ctx.fillText("*** THANK YOU! ***", canvasWidth / 2, y + 10);
  y += 38;

  // 24. Barcode
  const barcodeY = y + 4;
  const barcodeH = 52;
  const modWidth = 2.15;
  const barcodeModules = getCode128Modules(orderCode);

  let totalModulesWidth = 0;
  barcodeModules.forEach(m => totalModulesWidth += m.width * modWidth);
  const startBarcodeX = Math.max(8, (canvasWidth - totalModulesWidth) / 2);

  let curX = startBarcodeX;
  barcodeModules.forEach(m => {
    const w = m.width * modWidth;
    if (m.isBlack) {
      ctx.fillRect(Math.round(curX), barcodeY, Math.ceil(w), barcodeH);
    }
    curX += w;
  });

  y = barcodeY + barcodeH + 20;

  // 25. Barcode caption
  ctx.font = "900 20px 'Courier New', Courier, monospace";
  ctx.textAlign = "center";
  ctx.fillText(`ORDER #${orderCode}`, canvasWidth / 2, y + 8);
  y += 34;

  // 26. Social links
  ctx.font = "900 23px 'Courier New', Courier, monospace";
  ctx.fillText("@static._.eg", canvasWidth / 2, y + 10);
  y += 32;

  ctx.font = "800 17px 'Courier New', Courier, monospace";
  ctx.fillText("instagram.com/static._.eg", canvasWidth / 2, y + 6);
  y += 28;

  // 27. Cut guide
  ctx.font = "700 15px 'Courier New', Courier, monospace";
  ctx.fillText("✂ - - - - - - - - - - - - - - - - ✂", canvasWidth / 2, y + 8);

  return canvas;
}

async function downloadReceiptPng(orderId) {
  const o = allOrders.find((item) => String(item.id) === String(orderId));
  if (!o) return;
  const logo = await getCatLogoImg();
  const canvas = renderReceiptToCanvas(o, 384, logo);
  const orderCode = formatOrderId(o.id);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `receipt-${orderCode}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }, "image/png");
}

function downloadBarcodeRollPng(item, qty = 10, options = {}) {
  const canvasWidth = 384;
  const stickerH = 195;
  const totalH = stickerH * qty;
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvasWidth, totalH);

  const sku = formatStockSku(item);
  const showBrand = options.showBrand !== false;
  const showIg    = options.showIg !== false;
  const showName  = options.showName !== false;
  const showPrice  = options.showPrice !== false;
  const showSku    = options.showSku !== false;
  const showBorder = options.showBorder !== false;
  const barcodeModules = getCode128Modules(sku);
  const modWidth = 2.15;

  let totalModulesWidth = 0;
  barcodeModules.forEach(m => totalModulesWidth += m.width * modWidth);
  const startX = Math.max(8, (canvasWidth - totalModulesWidth) / 2);

  for (let i = 0; i < qty; i++) {
    const topY = i * stickerH;
    let y = topY + 20;

    if (showBorder) {
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(10, topY + 4, canvasWidth - 20, stickerH - 14);
    }

    ctx.fillStyle = "#000000";
    ctx.textBaseline = "middle";

    if (showBrand || showIg) {
      if (showBrand) {
        ctx.font = "900 22px 'Courier New', Courier, monospace";
        ctx.textAlign = "left";
        ctx.fillText("STATIC", 16, y);
      }
      if (showIg) {
        ctx.font = "800 18px 'Courier New', Courier, monospace";
        ctx.textAlign = "right";
        ctx.fillText("@static._.eg", canvasWidth - 16, y);
      }
      y += 28;
    }

    if (showName) {
      ctx.font = "900 22px 'Courier New', Courier, monospace";
      ctx.textAlign = "center";
      let name = item.itemName || "Item";
      if (name.length > 17) name = name.slice(0, 16) + "…";
      ctx.fillText(name, canvasWidth / 2, y);
      y += 26;
    }

    if (showPrice) {
      ctx.font = "900 28px 'Courier New', Courier, monospace";
      ctx.textAlign = "center";
      ctx.fillText(`${money(item.price)} EGP`, canvasWidth / 2, y);
      y += 30;
    }

    const barH = 48;
    let curX = startX;
    barcodeModules.forEach(m => {
      const w = m.width * modWidth;
      if (m.isBlack) {
        ctx.fillRect(Math.round(curX), y, Math.ceil(w), barH);
      }
      curX += w;
    });
    y += barH + 18;

    if (showSku) {
      ctx.font = "800 18px 'Courier New', Courier, monospace";
      ctx.textAlign = "center";
      ctx.fillText(sku, canvasWidth / 2, y);
      y += 18;
    }
  }

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `barcodes-${sku}-x${qty}-cat.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }, "image/png");
}

function renderSc03hReportToCanvas(type, period, canvasWidth = 384) {
  const label   = PERIOD_LABEL[period] || period || "All Time";
  const dateStr = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const byStr   = me ? me.username : "Staff";
  const padX    = 12;
  const maxContentW = canvasWidth - (padX * 2);

  let reportTitle = "REPORT SUMMARY";
  let mainKpiLabel = "TOTAL:";
  let mainKpiVal = "0.00 EGP";
  let subKpis = [];
  let entries = [];

  if (type === "orders") {
    reportTitle = "ORDERS SUMMARY";
    const data = filterByPeriod(allOrders, period);
    const totalRev = data.reduce((s, o) =>
      s + Math.max(0, (o.items || []).reduce((si, it) => si + Number(it.qty ?? it.quantity ?? 1) * Number(it.price || 0), 0) + Number(o.shippingPrice || 0) - Number(o.discount || 0)), 0);
    const paid = data.filter((o) => o.paymentStatus === "paid").length;
    const delivered = data.filter((o) => o.deliveryStatus === "delivered").length;

    mainKpiLabel = "TOTAL REVENUE:";
    mainKpiVal = `${money(totalRev)} EGP`;
    subKpis = [
      { label: "Total Orders:", val: String(data.length) },
      { label: "Paid Orders:", val: String(paid) },
      { label: "Delivered:", val: String(delivered) }
    ];

    entries = data.map((o, idx) => {
      const tot = Math.max(0, (o.items || []).reduce((s, it) => s + Number(it.qty ?? it.quantity ?? 1) * Number(it.price || 0), 0) + Number(o.shippingPrice || 0) - Number(o.discount || 0));
      const itemsList = (o.items || []).map((it) => `${it.qty ?? it.quantity ?? 1}x ${it.name || it.itemName}`).join(", ") || "—";
      const code = formatOrderId(o.id);
      return {
        line1L: `#${idx + 1} · ORD-${code}`,
        line1R: `${money(tot)} EGP`,
        line2: `${o.customerName || "Customer"}${o.phone ? ` (${o.phone})` : ""}`,
        line3: itemsList,
        line4L: `${(o.paymentStatus || "").toUpperCase()} · ${(o.deliveryStatus || "").toUpperCase()}`,
        line4R: formatDate12h(o.createdAt),
      };
    });
  } else if (type === "expenses") {
    reportTitle = "EXPENSES SUMMARY";
    const data = filterByPeriod(allExpenses, period);
    const cats = ["Ads", "Printing", "Packaging", "Delivery"];
    const totals = { all: 0 };
    cats.forEach((c) => (totals[c] = 0));
    data.forEach((e) => {
      totals.all += Number(e.amount || 0);
      if (totals[e.category] !== undefined) totals[e.category] += Number(e.amount || 0);
    });

    mainKpiLabel = "TOTAL SPENT:";
    mainKpiVal = `${money(totals.all)} EGP`;
    subKpis = [
      { label: "Ads:", val: `${money(totals.Ads)} EGP` },
      { label: "Printing:", val: `${money(totals.Printing)} EGP` },
      { label: "Packaging:", val: `${money(totals.Packaging)} EGP` },
      { label: "Delivery:", val: `${money(totals.Delivery)} EGP` }
    ];

    entries = data.slice().reverse().map((e, idx) => ({
      line1L: `#${idx + 1} [${e.category}]`,
      line1R: `${money(e.amount)} EGP`,
      line2: `${e.description || ""}${e.note ? ` · ${e.note}` : ""}`,
      line3: null,
      line4L: `By: ${e.loggedBy || "—"}`,
      line4R: formatDate12h(e.createdAt),
    }));
  } else if (type === "brand-expenses") {
    reportTitle = "BRAND EXPENSES";
    const data = filterByPeriod(allBrandExpenses, period);
    const cats = ["Ads", "Printing", "Packaging", "Delivery", "Operations", "Other"];
    const totals = { all: 0 };
    cats.forEach((c) => (totals[c] = 0));
    data.forEach((e) => {
      totals.all += Number(e.amount || 0);
      if (totals[e.category] !== undefined) totals[e.category] += Number(e.amount || 0);
    });

    mainKpiLabel = "TOTAL BRAND:";
    mainKpiVal = `${money(totals.all)} EGP`;
    subKpis = [
      { label: "Ads:", val: `${money(totals.Ads)} EGP` },
      { label: "Printing:", val: `${money(totals.Printing)} EGP` },
      { label: "Packaging:", val: `${money(totals.Packaging)} EGP` },
      { label: "Delivery:", val: `${money(totals.Delivery)} EGP` },
      { label: "Operations:", val: `${money(totals.Operations)} EGP` }
    ];

    entries = data.slice().reverse().map((e, idx) => ({
      line1L: `#${idx + 1} [${e.category}]`,
      line1R: `${money(e.amount)} EGP`,
      line2: `${e.description || ""}${e.note ? ` · ${e.note}` : ""}`,
      line3: null,
      line4L: `By: ${e.loggedBy || "—"}`,
      line4R: formatDate12h(e.createdAt),
    }));
  } else if (type === "revenue") {
    reportTitle = "REVENUE SUMMARY";
    const data = filterByPeriod(allRevenue, period);
    const totals = { all: 0, Stickers: 0, Posters: 0, "Mail Subscription": 0, Other: 0 };
    data.forEach((r) => {
      totals.all += Number(r.amount || 0);
      if (totals[r.category] !== undefined) totals[r.category] += Number(r.amount || 0);
    });

    mainKpiLabel = "TOTAL REVENUE:";
    mainKpiVal = `${money(totals.all)} EGP`;
    subKpis = [
      { label: "Stickers:", val: `${money(totals.Stickers)} EGP` },
      { label: "Posters:", val: `${money(totals.Posters)} EGP` },
      { label: "Mail Sub:", val: `${money(totals["Mail Subscription"])} EGP` },
      { label: "Other:", val: `${money(totals.Other)} EGP` }
    ];

    entries = data.slice().reverse().map((r, idx) => ({
      line1L: `#${idx + 1} [${r.category}]`,
      line1R: `${money(r.amount)} EGP`,
      line2: `${r.description || ""}${r.note ? ` · ${r.note}` : ""}`,
      line3: null,
      line4L: `By: ${r.collectedBy || "—"}`,
      line4R: formatDate12h(r.createdAt),
    }));
  } else if (type === "brand-funds") {
    reportTitle = "TREASURY & BRAND FUNDS";
    const revData = filterByPeriod(allRevenue, period);
    const expData = filterByPeriod(allBrandExpenses, period);
    const totalRev = revData.reduce((s, r) => s + Number(r.amount || 0), 0);
    const totalExp = expData.reduce((s, e) => s + Number(e.amount || 0), 0);
    const netFunds = totalRev - totalExp;

    mainKpiLabel = "NET FUNDS:";
    mainKpiVal = `${money(netFunds)} EGP`;
    subKpis = [
      { label: "Total Inflow (+):", val: `${money(totalRev)} EGP` },
      { label: "Total Outflow (−):", val: `${money(totalExp)} EGP` }
    ];

    const txs = [
      ...revData.map((r) => ({ type: "Inflow", ...r })),
      ...expData.map((e) => ({ type: "Outflow", ...e }))
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    entries = txs.map((t, idx) => ({
      line1L: `#${idx + 1} ${t.type === 'Inflow' ? '[+]' : '[−]'} ${t.category}`,
      line1R: `${t.type === 'Inflow' ? '+' : '−'}${money(Math.abs(t.amount))} EGP`,
      line2: t.description || "",
      line3: null,
      line4L: t.collectedBy || t.loggedBy || "—",
      line4R: formatDate12h(t.createdAt),
    }));
  }

  // Measure text wrapping lines using scratch measurement context with extra large fonts
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");

  entries.forEach((en) => {
    mctx.font = "800 22px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
    en.wrappedLine2 = en.line2 ? wrapCanvasText(mctx, en.line2, maxContentW) : [];

    mctx.font = "700 21px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
    en.wrappedLine3 = en.line3 ? wrapCanvasText(mctx, en.line3, maxContentW) : [];

    mctx.font = "800 18.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
    const w4L = mctx.measureText(en.line4L || "").width;
    const w4R = mctx.measureText(en.line4R || "").width;
    en.line4Split = (w4L + w4R + 14 > maxContentW);
  });

  // Split main KPI into 2 stacked lines matching the original receipt design:
  // Line 1: "TOTAL" (left) ... "2,665.00" (right)
  // Line 2: "REVENUE:" (left) ... "EGP" (right)
  let mainLblL1 = mainKpiLabel;
  let mainLblL2 = "";
  const lblParts = mainKpiLabel.trim().split(" ");
  if (lblParts.length >= 2) {
    mainLblL1 = lblParts[0];
    mainLblL2 = lblParts.slice(1).join(" ");
  }

  let mainValL1 = mainKpiVal;
  let mainValL2 = "";
  const valParts = mainKpiVal.trim().split(" ");
  if (valParts.length >= 2) {
    mainValL1 = valParts.slice(0, -1).join(" ");
    mainValL2 = valParts[valParts.length - 1]; // e.g. "EGP"
  }

  // Calculate dynamic roll height for SC03h thermal roll
  const kpiBoxH = 26 + 32 + 30 + 16 + (subKpis.length * 36) + 14;

  let totalH = 30;
  totalH += 52; // STATIC (46px font)
  totalH += 40; // TITLE (32px font)
  totalH += 34; // period · date (22px font)
  totalH += 32; // Generated by (20px font)
  totalH += 18; // gap
  totalH += 14; // solid bar
  totalH += 22; // gap
  totalH += kpiBoxH; // KPI Box (never overlaps)
  totalH += 26; // gap
  totalH += 36; // ====================
  totalH += 42; // RECORDED ENTRIES (28px font)
  totalH += 36; // --------------------

  if (entries.length === 0) {
    totalH += 56;
  } else {
    entries.forEach((en) => {
      totalH += 38; // line 1 (header: #1 · ORD-1022 & price)
      if (en.wrappedLine2.length > 0) {
        totalH += en.wrappedLine2.length * 30;
      }
      if (en.wrappedLine3.length > 0) {
        totalH += en.wrappedLine3.length * 28;
      }
      totalH += en.line4Split ? 56 : 34; // line 4 (status & date)
      totalH += 28; // dashed divider
    });
  }

  totalH += 36; // ====================
  totalH += 105; // barcode + caption
  totalH += 40; // STATIC ARCHIVE
  totalH += 36; // @static._.eg
  totalH += 50; // bottom tear margin

  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = Math.ceil(totalH);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvasWidth, canvas.height);

  ctx.fillStyle = "#000000";
  ctx.textBaseline = "middle";
  let y = 30;

  // Header
  ctx.textAlign = "center";
  ctx.font = "900 46px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText("STATIC", canvasWidth / 2, y); y += 46;

  ctx.font = "900 32px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(reportTitle, canvasWidth / 2, y); y += 36;

  ctx.font = "800 22px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(`${label} · ${dateStr}`, canvasWidth / 2, y); y += 28;
  ctx.font = "800 20px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(`Generated by ${byStr}`, canvasWidth / 2, y); y += 28;

  // Solid bar
  ctx.fillRect(padX, y, canvasWidth - (padX * 2), 6);
  y += 20;

  // KPI box
  const kpiBoxY = y;
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "#000000";
  ctx.strokeRect(padX, kpiBoxY, canvasWidth - (padX * 2), kpiBoxH);

  y += 28;
  // Line 1: "TOTAL" (left) ... "2,665.00" (right)
  ctx.textAlign = "left";
  ctx.font = "900 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(mainLblL1, padX + 14, y);
  ctx.textAlign = "right";
  ctx.font = "900 27px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(mainValL1, canvasWidth - padX - 14, y);
  y += 32;

  // Line 2: "REVENUE:" (left) ... "EGP" (right)
  ctx.textAlign = "left";
  ctx.font = "900 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(mainLblL2, padX + 14, y);
  ctx.textAlign = "right";
  ctx.font = "900 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(mainValL2, canvasWidth - padX - 14, y);
  y += 22;

  // Divider inside KPI box
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(padX + 8, y);
  ctx.lineTo(canvasWidth - padX - 8, y);
  ctx.stroke();
  y += 24;

  // Sub KPIs
  subKpis.forEach((sk) => {
    ctx.font = "800 21px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(sk.label, padX + 14, y);
    ctx.textAlign = "right";
    ctx.font = "900 23px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
    ctx.fillText(sk.val, canvasWidth - padX - 14, y);
    y += 36;
  });

  y = kpiBoxY + kpiBoxH + 24;

  // Dividers & Title
  ctx.textAlign = "center";
  ctx.font = "900 24px 'Courier New', Courier, monospace";
  ctx.fillText("====================", canvasWidth / 2, y); y += 34;

  ctx.font = "900 28px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText("RECORDED ENTRIES", canvasWidth / 2, y); y += 32;

  ctx.font = "900 24px 'Courier New', Courier, monospace";
  ctx.fillText("--------------------", canvasWidth / 2, y); y += 32;

  // Entries
  if (entries.length === 0) {
    ctx.font = "800 21px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
    ctx.fillText("No entries recorded for this period.", canvasWidth / 2, y);
    y += 40;
  } else {
    entries.forEach((en) => {
      ctx.font = "900 22px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
      const w1R = ctx.measureText(en.line1R).width;
      const maxL1LW = maxContentW - w1R - 14;
      let line1L = en.line1L;
      while (ctx.measureText(line1L).width > maxL1LW && line1L.length > 4) {
        line1L = line1L.slice(0, -2) + "…";
      }

      ctx.textAlign = "left";
      ctx.fillText(line1L, padX, y);

      ctx.textAlign = "right";
      ctx.font = "900 23px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
      ctx.fillText(en.line1R, canvasWidth - padX, y);
      y += 34;

      if (en.wrappedLine2 && en.wrappedLine2.length > 0) {
        ctx.textAlign = "left";
        ctx.font = "800 21px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
        en.wrappedLine2.forEach((l2) => {
          ctx.fillText(l2, padX, y);
          y += 30;
        });
      }

      if (en.wrappedLine3 && en.wrappedLine3.length > 0) {
        ctx.textAlign = "left";
        ctx.font = "700 20px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
        en.wrappedLine3.forEach((l3) => {
          ctx.fillText(l3, padX, y);
          y += 28;
        });
      }

      ctx.font = "800 18.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
      if (en.line4Split) {
        ctx.textAlign = "left";
        ctx.fillText(en.line4L, padX, y);
        y += 26;
        ctx.textAlign = "left";
        ctx.fillText(en.line4R, padX, y);
        y += 28;
      } else {
        ctx.textAlign = "left";
        ctx.fillText(en.line4L, padX, y);
        ctx.textAlign = "right";
        ctx.fillText(en.line4R, canvasWidth - padX, y);
        y += 32;
      }

      ctx.font = "900 20px 'Courier New', Courier, monospace";
      ctx.textAlign = "center";
      ctx.fillText("- - - - - - - - - - -", canvasWidth / 2, y);
      y += 28;
    });
  }

  // End divider
  ctx.textAlign = "center";
  ctx.font = "900 24px 'Courier New', Courier, monospace";
  ctx.fillText("====================", canvasWidth / 2, y); y += 34;

  // Barcode
  const barcodeCode = "RPT-" + type.toUpperCase().slice(0, 4) + "-" + period.toUpperCase();
  const barcodeMods = getCode128Modules(barcodeCode);
  const modW = 2.15;
  const barH = 54;
  const totalModW = barcodeMods.reduce((s, m) => s + (m.width * modW), 0);
  const startBX = Math.max(8, (canvasWidth - totalModW) / 2);

  let curX = startBX;
  barcodeMods.forEach((m) => {
    const w = m.width * modW;
    if (m.isBlack) ctx.fillRect(curX, y, w, barH);
    curX += w;
  });
  y += barH + 24;

  ctx.font = "800 19px 'Courier New', Courier, monospace";
  ctx.fillText(`* STATIC SYSTEM · ${dateStr} *`, canvasWidth / 2, y);
  y += 34;

  // Footer
  ctx.font = "900 25px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText("STATIC ARCHIVE & REPORT", canvasWidth / 2, y); y += 30;
  ctx.font = "800 22px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText("@static._.eg", canvasWidth / 2, y);

  return canvas;
}

function downloadReportPng(type, period) {
  const cleanType = String(type || "orders").toLowerCase();
  const cleanPeriod = String(period || "all").toLowerCase();
  const filename = `${cleanType}-summary-${cleanPeriod}-sc03h.png`;

  const canvas = renderSc03hReportToCanvas(cleanType, cleanPeriod, 384);
  if (!canvas) {
    alert("Could not generate report image.");
    return;
  }

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    showSystemToast({
      title: "SC03h-B976 Image Ready",
      message: `Downloaded ${filename} (384px). Drag & drop directly into your Cat Printer app!`,
      duration: 5000,
    });
  }, "image/png");
}

function downloadStoreSlipPng(storeOrId) {
  let store = (typeof storeOrId === "object" && storeOrId !== null)
    ? storeOrId
    : (allStores.find((s) => s.id === storeOrId) || activeStore);
  if (!store) return;

  const canvasWidth = 384;
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  const ctx = canvas.getContext("2d");

  const items = store.items || [];
  const dateStr = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const totalUnits = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const totalVal = items.reduce((s, it) => s + ((Number(it.quantity) || 0) * (Number(it.price) || 0)), 0);

  let totalH = 460 + (items.length * 44) + 150;
  canvas.height = totalH;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvasWidth, totalH);

  ctx.fillStyle = "#000000";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  let y = 30;

  ctx.font = "900 24px 'Courier New', Courier, monospace";
  ctx.fillText("********************", canvasWidth / 2, y); y += 38;
  ctx.font = "900 46px 'Courier New', Courier, monospace";
  ctx.fillText("STATIC", canvasWidth / 2, y); y += 46;
  ctx.font = "900 28px 'Courier New', Courier, monospace";
  ctx.fillText("CONSIGNMENT SLIP", canvasWidth / 2, y); y += 34;
  ctx.font = "800 22px 'Courier New', Courier, monospace";
  ctx.fillText(`${escapeHtml(store.name)} · ${dateStr}`, canvasWidth / 2, y); y += 30;
  ctx.font = "900 24px 'Courier New', Courier, monospace";
  ctx.fillText("********************", canvasWidth / 2, y); y += 38;

  items.forEach((it) => {
    const q = Number(it.quantity) || 0;
    const p = Number(it.price) || 0;
    ctx.font = "900 22px 'Courier New', Courier, monospace";
    ctx.textAlign = "left";
    let name = `${q}x ${it.itemName}`;
    if (name.length > 15) name = name.slice(0, 14) + "…";
    ctx.fillText(name, 14, y);
    ctx.font = "900 24px 'Courier New', Courier, monospace";
    ctx.textAlign = "right";
    ctx.fillText(`${money(q * p)} EGP`, canvasWidth - 14, y);
    y += 36;
  });

  ctx.textAlign = "center";
  ctx.font = "900 24px 'Courier New', Courier, monospace";
  ctx.fillText("--------------------", canvasWidth / 2, y); y += 34;

  ctx.font = "900 26px 'Courier New', Courier, monospace";
  ctx.textAlign = "left";
  ctx.fillText(`TOTAL UNITS: ${totalUnits} pcs`, 14, y); y += 36;
  ctx.fillText(`TOTAL VALUE: ${money(totalVal)} EGP`, 14, y); y += 38;

  ctx.textAlign = "center";
  ctx.font = "900 24px 'Courier New', Courier, monospace";
  ctx.fillText("--------------------", canvasWidth / 2, y); y += 34;
  ctx.font = "900 24px 'Courier New', Courier, monospace";
  ctx.fillText("STATIC CONSIGNMENT", canvasWidth / 2, y); y += 30;
  ctx.font = "800 20px 'Courier New', Courier, monospace";
  ctx.fillText("@static._.eg", canvasWidth / 2, y); y += 34;

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const storeSlug = (store.name || "partner").toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
    a.download = `storeslip-${storeSlug}-sc03h.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    showSystemToast({
      title: "SC03h-B976 Slip Ready",
      message: `Downloaded storeslip-${storeSlug}-sc03h.png (384px). Drag & drop directly into your Cat Printer app!`,
      duration: 4000,
    });
  }, "image/png");
}

function printOrderReceipt(orderId, target = null) {
  const o = allOrders.find((item) => String(item.id) === String(orderId));
  if (!o) return;

  const finalTarget = target || currentPrinterTarget || "sc03h";

  if (finalTarget === "sc03h") {
    downloadReceiptPng(orderId);
    showSystemToast({
      title: "SC03h-B976 Receipt Ready",
      message: `Downloaded receipt-${formatOrderId(orderId)}.png (384px). Drag & drop directly into your Cat Printer app!`,
      duration: 4000,
    });
    return;
  }

  executePrint(finalTarget, (section) => {
    section.innerHTML = renderStandardReceipt(o);
  });
}

/* ─── PRINT DROPDOWN TOGGLES ──────────────────────────────────── */
document.querySelectorAll(".print-drop-trigger").forEach((trigger) => {
  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    // Close any other open menus
    document.querySelectorAll(".print-drop-menu").forEach((m) => {
      if (m !== trigger.nextElementSibling) m.classList.add("hidden");
    });
    trigger.nextElementSibling.classList.toggle("hidden");
  });
});

// Close on click outside
document.addEventListener("click", () => {
  document.querySelectorAll(".print-drop-menu").forEach((m) => m.classList.add("hidden"));
});

// Wire up period buttons
document.querySelectorAll(".print-drop-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".print-drop-menu").forEach((m) => m.classList.add("hidden"));
    printReport(btn.dataset.print, btn.dataset.period);
  });
});

/* ─── FILTER BUTTONS ───────────────────────────────────────────── */
document.querySelectorAll(".cat-filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".cat-filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeFilter = btn.dataset.filter;
    renderExpenses();
  });
});

/* ─── PRINT PDF ────────────────────────────────────────────────── */
// Print is triggered via the Print ▾ dropdown menus (printReport function above)

/* ─── ADD EXPENSE MODAL ────────────────────────────────────────── */
let selectedCategory = "";

$("#openAddExpense").addEventListener("click", () => {
  selectedCategory = "";
  $("#expCategory").value = "";
  $("#expDescription").value = "";
  $("#expAmount").value = "";
  $("#expNote").value = "";
  $("#expError").textContent = "";
  const group = $("#catPillGroup");
  if (group) group.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("selected"));
  $("#expenseModal").classList.remove("hidden");
});

const expPillGroup = $("#catPillGroup");
if (expPillGroup) {
  expPillGroup.querySelectorAll(".cat-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      expPillGroup.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("selected"));
      pill.classList.add("selected");
      selectedCategory = pill.dataset.val;
      $("#expCategory").value = selectedCategory;
    });
  });
}

$("#expenseForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#expError").textContent = "";
  if (!selectedCategory) { $("#expError").textContent = "Pick a category first."; return; }
  try {
    await api("/api/expenses", "POST", {
      category: selectedCategory,
      description: $("#expDescription").value.trim(),
      amount: $("#expAmount").value,
      note: $("#expNote").value.trim() || null,
    });
    e.target.reset();
    selectedCategory = "";
    if (expPillGroup) expPillGroup.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("selected"));
    $("#expenseModal").classList.add("hidden");
    loadExpenses();
  } catch (err) {
    $("#expError").textContent = err.message;
  }
});

/* ─── BRAND EXPENSE FILTERS & FORM ────────────────────────────── */
document.querySelectorAll("[data-brand-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-brand-filter]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeBrandFilter = btn.dataset.brandFilter;
    renderBrandExpenses();
  });
});

let selectedBrandCategory = "";

const openAddBrandExpenseBtn = $("#openAddBrandExpense");
if (openAddBrandExpenseBtn) {
  openAddBrandExpenseBtn.addEventListener("click", () => {
    selectedBrandCategory = "";
    $("#brandExpCategory").value = "";
    $("#brandExpDescription").value = "";
    $("#brandExpAmount").value = "";
    $("#brandExpNote").value = "";
    $("#brandExpError").textContent = "";
    const group = $("#brandCatPillGroup");
    if (group) group.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("selected"));
    $("#brandExpenseModal").classList.remove("hidden");
  });
}

const brandExpPillGroup = $("#brandCatPillGroup");
if (brandExpPillGroup) {
  brandExpPillGroup.querySelectorAll(".cat-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      brandExpPillGroup.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("selected"));
      pill.classList.add("selected");
      selectedBrandCategory = pill.dataset.val;
      $("#brandExpCategory").value = selectedBrandCategory;
    });
  });
}

const brandExpenseForm = $("#brandExpenseForm");
if (brandExpenseForm) {
  brandExpenseForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#brandExpError").textContent = "";
    if (!selectedBrandCategory) { $("#brandExpError").textContent = "Pick a category first."; return; }
    try {
      await api("/api/brand-expenses", "POST", {
        category: selectedBrandCategory,
        description: $("#brandExpDescription").value.trim(),
        amount: $("#brandExpAmount").value,
        note: $("#brandExpNote").value.trim() || null,
      });
      e.target.reset();
      selectedBrandCategory = "";
      if (brandExpPillGroup) brandExpPillGroup.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("selected"));
      $("#brandExpenseModal").classList.add("hidden");
      loadBrandExpenses();
    } catch (err) {
      $("#brandExpError").textContent = err.message;
    }
  });
}

/* ─── ADD REVENUE MODAL ────────────────────────────────────────── */
let selectedRevCategory = "";

$("#openAddRevenue").addEventListener("click", () => {
  selectedRevCategory = "";
  $("#revCategory").value = "";
  $("#revDescription").value = "";
  $("#revAmount").value = "";
  $("#revNote").value = "";
  $("#revError").textContent = "";
  const group = $("#revCatPillGroup");
  if (group) group.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("selected"));
  $("#revenueModal").classList.remove("hidden");
});

const revPillGroup = $("#revCatPillGroup");
if (revPillGroup) {
  revPillGroup.querySelectorAll(".cat-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      revPillGroup.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("selected"));
      pill.classList.add("selected");
      selectedRevCategory = pill.dataset.val;
      $("#revCategory").value = selectedRevCategory;
    });
  });
}

$("#revenueForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#revError").textContent = "";
  if (!selectedRevCategory) { $("#revError").textContent = "Pick a category first."; return; }
  try {
    await api("/api/revenue", "POST", {
      category: selectedRevCategory,
      description: $("#revDescription").value.trim(),
      amount: $("#revAmount").value,
      note: $("#revNote").value.trim() || null,
    });
    e.target.reset();
    selectedRevCategory = "";
    if (revPillGroup) revPillGroup.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("selected"));
    $("#revenueModal").classList.add("hidden");
    loadRevenue();
  } catch (err) {
    $("#revError").textContent = err.message;
  }
});

/* ─── REVENUE FILTER BUTTONS ───────────────────────────────────── */
document.querySelectorAll("[data-rev-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-rev-filter]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeRevFilter = btn.dataset.revFilter;
    renderRevenue();
  });
});

/* ─── BRAND FUNDS SUB-TABS & QUICK ACTIONS ─────────────────────── */
function switchFundsSubTab(subtabId) {
  if (!subtabId) return;
  const targetId = subtabId.startsWith("subtab-") ? subtabId : ("subtab-" + subtabId);
  const rawId = targetId.replace(/^subtab-/, "");

  document.querySelectorAll("#brandFundsSubnav .subnav-btn").forEach((btn) => {
    const val = btn.dataset.subtab;
    btn.classList.toggle("active", val === targetId || val === rawId);
  });
  document.querySelectorAll("#tab-brand-funds .subtab-view").forEach((view) => {
    view.classList.toggle("hidden", view.id !== targetId);
  });
}

document.querySelectorAll("#brandFundsSubnav .subnav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    switchFundsSubTab(btn.dataset.subtab);
  });
});

const fundsQuickAddBtn = $("#fundsQuickLogBrandExp");
if (fundsQuickAddBtn) {
  fundsQuickAddBtn.addEventListener("click", () => {
    switchFundsSubTab("subtab-funds-expenses");
    const btn = $("#openAddBrandExpense");
    if (btn) btn.click();
  });
}

const fundsQuickAdjustBtn = $("#fundsQuickAdjustTotal");
if (fundsQuickAdjustBtn) {
  fundsQuickAdjustBtn.addEventListener("click", () => {
    openAdjustRevenueModal();
  });
}

const openAdjRevBtn = $("#openAdjustRevenue");
if (openAdjRevBtn) {
  openAdjRevBtn.addEventListener("click", () => {
    openAdjustRevenueModal();
  });
}

function openAdjustRevenueModal() {
  const currentTotal = allRevenue.reduce((s, r) => s + r.amount, 0);
  $("#adjCurrTotalVal").textContent = egp(currentTotal);
  $("#adjNewTotal").value = currentTotal.toFixed(2);
  $("#adjReason").value = "";
  $("#adjError").textContent = "";
  $("#adjustRevenueModal").classList.remove("hidden");
}

const adjustRevForm = $("#adjustRevenueForm");
if (adjustRevForm) {
  adjustRevForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#adjError").textContent = "";
    const newTotal = $("#adjNewTotal").value;
    const reason = $("#adjReason").value.trim();
    try {
      await api("/api/revenue/adjust", "POST", { newTotal, note: reason });
      $("#adjustRevenueModal").classList.add("hidden");
      loadRevenue();
    } catch (err) {
      $("#adjError").textContent = err.message;
    }
  });
}

function openEditRevenueModal(revId) {
  const rev = allRevenue.find((item) => String(item.id) === String(revId));
  if (!rev) return;
  $("#editRevId").value = rev.id;
  $("#editRevCategory").value = rev.category;
  $("#editRevDescription").value = rev.description;
  $("#editRevAmount").value = rev.amount;
  $("#editRevNote").value = rev.note || "";
  $("#editRevError").textContent = "";
  $("#editRevenueModal").classList.remove("hidden");
}

const editRevForm = $("#editRevenueForm");
if (editRevForm) {
  editRevForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#editRevError").textContent = "";
    const id = $("#editRevId").value;
    try {
      await api(`/api/revenue/${id}`, "PUT", {
        category: $("#editRevCategory").value,
        description: $("#editRevDescription").value.trim(),
        amount: $("#editRevAmount").value,
        note: $("#editRevNote").value.trim() || null,
      });
      $("#editRevenueModal").classList.add("hidden");
      loadRevenue();
    } catch (err) {
      $("#editRevError").textContent = err.message;
    }
  });
}

/* ─── BRAND FUNDS & TREASURY ───────────────────────────────────── */
let activeFundsFilter = "all";

document.querySelectorAll("[data-funds-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-funds-filter]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeFundsFilter = btn.dataset.fundsFilter;
    renderBrandFunds();
  });
});

function renderBrandFunds() {
  const totalRev = allRevenue.reduce((s, r) => s + r.amount, 0);
  const totalBrandExp = allBrandExpenses.reduce((s, e) => s + e.amount, 0);
  const totalPersonalExp = allExpenses.reduce((s, e) => s + e.amount, 0);
  const brandCashOnHand = totalRev - totalBrandExp;

  const heroAmount = $("#fundsHeroAmount");
  if (heroAmount) heroAmount.textContent = egp(brandCashOnHand);
  const fundsTotalRev = $("#fundsTotalRevenue");
  if (fundsTotalRev) fundsTotalRev.textContent = "+ " + egp(totalRev);
  const fundsTotalBrand = $("#fundsTotalBrandSpent");
  if (fundsTotalBrand) fundsTotalBrand.textContent = "− " + egp(totalBrandExp);
  const fundsTotalPersonal = $("#fundsTotalPersonalSpent");
  if (fundsTotalPersonal) fundsTotalPersonal.textContent = egp(totalPersonalExp);

  // Combine inflows (revenue) and outflows (brand expenses) into a unified ledger
  const transactions = [];
  allRevenue.forEach((r) => {
    transactions.push({
      id: r.id,
      type: "inflow",
      category: r.category,
      description: r.description,
      amount: r.amount,
      by: r.collectedBy,
      note: r.note,
      createdAt: r.createdAt,
    });
  });
  allBrandExpenses.forEach((b) => {
    transactions.push({
      id: b.id,
      type: "outflow",
      category: b.category,
      description: b.description,
      amount: b.amount,
      by: b.loggedBy,
      note: b.note,
      createdAt: b.createdAt,
    });
  });

  // Sort by date descending
  transactions.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const filtered = activeFundsFilter === "all"
    ? transactions
    : transactions.filter((t) => t.type === activeFundsFilter);

  const body = $("#brandFundsBody");
  if (!body) return;
  body.innerHTML = "";
  const emptyEl = $("#brandFundsEmpty");
  if (emptyEl) emptyEl.classList.toggle("hidden", filtered.length > 0);

  filtered.forEach((t) => {
    const tr = document.createElement("tr");
    const isInflow = t.type === "inflow";
    const typeBadge = isInflow
      ? '<span class="flow-badge flow-badge-in">↑ Inflow</span>'
      : '<span class="flow-badge flow-badge-out">↓ Outflow</span>';
    const amountClass = isInflow ? "amount-inflow" : "amount-outflow";
    const prefix = isInflow ? (t.amount >= 0 ? "+" : "−") : "−";
    const initial = (t.by || "?").charAt(0).toUpperCase();

    tr.innerHTML = `
      <td data-label="Flow">${typeBadge}</td>
      <td data-label="Category">${isInflow ? (REV_CAT_CHIPS[t.category] || escapeHtml(t.category)) : (CAT_CHIPS[t.category] || escapeHtml(t.category))}</td>
      <td data-label="Description" style="font-family:var(--font);font-weight:500;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(t.description)}">${escapeHtml(t.description)}</td>
      <td data-label="Amount" class="${amountClass}">${prefix}${egp(Math.abs(t.amount))}</td>
      <td data-label="Logged By">
        <div class="logged-by-cell">
          <div class="mini-avatar">${escapeHtml(initial)}</div>
          <span style="font-family:var(--font);font-size:12.5px">${escapeHtml(t.by || "—")}</span>
        </div>
      </td>
      <td data-label="Note" class="note-cell" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(t.note || "")}">${t.note ? escapeHtml(t.note) : '<span style="opacity:0.35">—</span>'}</td>
      <td data-label="Date" style="white-space:nowrap">${formatDate12h(t.createdAt)}</td>
    `;
    body.appendChild(tr);
  });
}

/* ─── SUMMARY CARDS QUICK-FILTER ──────────────────────────────── */
document.querySelectorAll("[data-cat]").forEach((card) => {
  card.addEventListener("click", () => {
    const cat = card.dataset.cat;
    const targetBtn = document.querySelector(`[data-filter="${cat}"]`);
    if (targetBtn) targetBtn.click();
  });
});

document.querySelectorAll("[data-rev-cat]").forEach((card) => {
  card.addEventListener("click", () => {
    const cat = card.dataset.revCat;
    const targetBtn = document.querySelector(`[data-rev-filter="${cat}"]`);
    if (targetBtn) targetBtn.click();
  });
});

document.querySelectorAll("[data-brand-cat]").forEach((card) => {
  card.addEventListener("click", () => {
    const cat = card.dataset.brandCat;
    const targetBtn = document.querySelector(`[data-brand-filter="${cat}"]`);
    if (targetBtn) targetBtn.click();
  });
});

/* ─── TEAM ─────────────────────────────────────────────────────── */
async function loadUsers() {
  const users = await api("/api/users");
  const body = $("#usersBody");
  body.innerHTML = "";
  users.forEach((u) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td style="font-family:var(--font);font-weight:500">${escapeHtml(u.username)}</td>
      <td><span class="role-badge" style="background:var(--surface-raised);border-color:var(--border);color:var(--text-muted)">${u.role}</span></td>
      <td>${u.role !== "founder" ? `<button class="icon-btn" data-del-user="${u.id}" title="Revoke access">✕</button>` : ""}</td>
    `;
    body.appendChild(tr);
  });
  body.querySelectorAll("[data-del-user]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (confirm("Revoke this account's access?")) {
        await api(`/api/users/${btn.dataset.delUser}`, "DELETE");
        loadUsers();
      }
    });
  });
}

$("#addStaffForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  await api("/api/users", "POST", {
    username: $("#newStaffUsername").value.trim(),
    password: $("#newStaffPassword").value,
  });
  e.target.reset();
  loadUsers();
});

/* ─── CHANGE PASSWORD ──────────────────────────────────────────── */
$("#openChangePassword").addEventListener("click", () => {
  $("#pwOld").value = "";
  $("#pwNew").value = "";
  $("#pwError").textContent = "";
  $("#passwordModal").classList.remove("hidden");
});

$("#passwordForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#pwError").textContent = "";
  try {
    await api("/api/change-password", "POST", {
      oldPassword: $("#pwOld").value,
      newPassword: $("#pwNew").value,
    });
    e.target.reset();
    $("#passwordModal").classList.add("hidden");
    alert("Password changed. Use the new one next time you log in.");
  } catch (err) {
    $("#pwError").textContent = err.message;
  }
});

/* ─── MODAL CLOSE HELPERS ──────────────────────────────────────── */
document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", () => $("#" + btn.dataset.close).classList.add("hidden"));
});

document.querySelectorAll(".modal").forEach((modal) => {
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });
});

/* ═══════════════════════════════════════════════════════════════════════════
   BARCODE SCANNER MODULE (Manual / USB Barcode Gun)
   ═══════════════════════════════════════════════════════════════════════════ */
const SCAN_HISTORY_STORAGE_KEY = "static_barcode_scan_history_v1";

function loadSavedScanHistory() {
  try {
    const raw = localStorage.getItem(SCAN_HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.slice(0, 100);
    }
  } catch (e) {
    console.warn("Could not load scan history from localStorage:", e);
  }
  return [];
}

function saveScanHistory() {
  try {
    localStorage.setItem(SCAN_HISTORY_STORAGE_KEY, JSON.stringify(sessionScanHistory.slice(0, 100)));
  } catch (e) {
    console.warn("Could not save scan history to localStorage:", e);
  }
}

let scannerCurrentMode = "batch_intake"; // "batch_intake" | "decrement" | "audit" | "lookup"
let stockOpsBatchQty = 25;              // Default intake batch size (+25)
let sessionAuditCounts = {};            // itemId -> { count, item, expectedQty, reconciled }
let scannerSoundEnabled = true;
let lastScannedCode = null;
let lastScannedTime = 0;
let lastScanUndoPayload = null;
let sessionScanHistory = loadSavedScanHistory();
let audioCtxInstance = null;

function playScanAudioBeep(success = true) {
  if (!scannerSoundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxInstance) audioCtxInstance = new AudioCtx();
    if (audioCtxInstance.state === "suspended") audioCtxInstance.resume();

    const osc = audioCtxInstance.createOscillator();
    const gain = audioCtxInstance.createGain();
    osc.connect(gain);
    gain.connect(audioCtxInstance.destination);

    if (success) {
      // Pleasant POS double-tone chime (high E to high A)
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, audioCtxInstance.currentTime);
      osc.frequency.setValueAtTime(1760, audioCtxInstance.currentTime + 0.08);
      gain.gain.setValueAtTime(0.2, audioCtxInstance.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtxInstance.currentTime + 0.22);
      osc.start();
      osc.stop(audioCtxInstance.currentTime + 0.22);
    } else {
      // Error low buzz
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(220, audioCtxInstance.currentTime);
      gain.gain.setValueAtTime(0.25, audioCtxInstance.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtxInstance.currentTime + 0.35);
      osc.start();
      osc.stop(audioCtxInstance.currentTime + 0.35);
    }
  } catch (e) {
    // Silently ignore audio context failures
  }
}

function initBarcodeScanner() {
  // Shortcut from Stock Tab
  const stockScanShortcut = $("#openStockScannerBtn");
  if (stockScanShortcut) {
    stockScanShortcut.addEventListener("click", () => switchTab("stock-ops"));
  }

  // Stock Operations Mode Switcher (batch_intake, decrement, audit, lookup)
  const modeButtons = document.querySelectorAll("#scannerModeSelector .ops-mode-btn");
  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      modeButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      scannerCurrentMode = btn.dataset.mode || "batch_intake";

      const batchSubbar = $("#opsBatchSubbar");
      const auditSubbar = $("#opsAuditSubbar");
      const customQtyWrap = $("#scannerCustomQtyWrap");
      const resultVarianceBox = $("#resultAuditVarianceBox");

      if (batchSubbar) batchSubbar.classList.toggle("hidden", scannerCurrentMode !== "batch_intake");
      if (auditSubbar) {
        auditSubbar.classList.toggle("hidden", scannerCurrentMode !== "audit");
        if (scannerCurrentMode === "audit") updateAuditSubbarStats();
      }
      if (customQtyWrap) {
        customQtyWrap.classList.toggle("hidden", scannerCurrentMode !== "decrement");
        if (scannerCurrentMode === "decrement") {
          const input = $("#scannerCustomQtyInput");
          if (input) input.focus();
        }
      }
      if (resultVarianceBox && scannerCurrentMode !== "audit") {
        resultVarianceBox.classList.add("hidden");
      }

      // Re-focus barcode input
      const scanInput = $("#scannerManualInput");
      if (scanInput) scanInput.focus();
    });
  });

  // Batch Intake Preset Chips & Custom Input
  const batchChips = document.querySelectorAll("#opsBatchChips .ops-chip");
  const customBatchInput = $("#opsCustomBatchInput");
  batchChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      batchChips.forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      stockOpsBatchQty = parseInt(chip.dataset.batchQty, 10) || 25;
      if (customBatchInput) customBatchInput.value = "";
      const scanInput = $("#scannerManualInput");
      if (scanInput) scanInput.focus();
    });
  });

  if (customBatchInput) {
    customBatchInput.addEventListener("input", () => {
      const val = parseInt(customBatchInput.value, 10);
      if (val > 0) {
        stockOpsBatchQty = val;
        batchChips.forEach((c) => c.classList.remove("active"));
      }
    });
  }

  // Audit Session Reset Button
  const resetAuditBtn = $("#resetAuditSessionBtn");
  if (resetAuditBtn) {
    resetAuditBtn.addEventListener("click", () => {
      if (Object.keys(sessionAuditCounts).length === 0) return;
      if (confirm("Reset current audit session counts?")) {
        sessionAuditCounts = {};
        updateAuditSubbarStats();
        const varianceBox = $("#resultAuditVarianceBox");
        if (varianceBox) varianceBox.classList.add("hidden");
      }
      const scanInput = $("#scannerManualInput");
      if (scanInput) scanInput.focus();
    });
  }

  // Custom Quantity Stepper Buttons
  const qtyMinusBtn = $("#scannerQtyMinusBtn");
  const qtyPlusBtn = $("#scannerQtyPlusBtn");
  const customQtyInput = $("#scannerCustomQtyInput");

  if (qtyMinusBtn && customQtyInput) {
    qtyMinusBtn.addEventListener("click", () => {
      let val = Math.max(1, (parseInt(customQtyInput.value, 10) || 1) - 1);
      customQtyInput.value = val;
    });
  }

  if (qtyPlusBtn && customQtyInput) {
    qtyPlusBtn.addEventListener("click", () => {
      let val = Math.max(1, (parseInt(customQtyInput.value, 10) || 1) + 1);
      customQtyInput.value = val;
    });
  }

  // Sound Chime Toggle
  const soundToggle = $("#scannerSoundToggle");
  if (soundToggle) {
    soundToggle.addEventListener("click", () => {
      scannerSoundEnabled = !scannerSoundEnabled;
      soundToggle.classList.toggle("active-toggle", scannerSoundEnabled);
      const span = soundToggle.querySelector("span");
      if (span) span.textContent = scannerSoundEnabled ? "Sound ON" : "Sound OFF";
    });
  }

  // Manual / USB Barcode Gun Form Submit
  const manualForm = $("#scannerManualForm");
  const scanInput = $("#scannerManualInput");
  const clearInputBtn = $("#scannerClearInputBtn");

  if (scanInput && clearInputBtn) {
    scanInput.addEventListener("input", () => {
      clearInputBtn.classList.toggle("hidden", !scanInput.value);
    });
    clearInputBtn.addEventListener("click", () => {
      scanInput.value = "";
      clearInputBtn.classList.add("hidden");
      scanInput.focus();
    });
  }

  if (manualForm) {
    manualForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const code = scanInput?.value.trim();
      if (!code) return;
      scanInput.value = "";
      if (clearInputBtn) clearInputBtn.classList.add("hidden");
      processBarcodeScan(code, "gun");
      setTimeout(() => {
        if (scanInput) scanInput.focus();
      }, 50);
    });
  }

  // Undo Button
  const undoBtn = $("#scannerUndoBtn");
  if (undoBtn) {
    undoBtn.addEventListener("click", handleScannerUndo);
  }

  // Result Card hover-pause and manual close button
  const resultCard = $("#scannerResultCard");
  if (resultCard) {
    resultCard.addEventListener("mouseenter", () => {
      if (scanResultDismissTimeout) {
        clearTimeout(scanResultDismissTimeout);
        scanResultDismissTimeout = null;
      }
    });
    resultCard.addEventListener("mouseleave", () => {
      if (!resultCard.classList.contains("hidden")) {
        scanResultDismissTimeout = setTimeout(hideResultCard, 2000);
      }
    });
  }

  const closeResultBtn = $("#scannerCloseResultBtn");
  if (closeResultBtn) {
    closeResultBtn.addEventListener("click", hideResultCard);
  }

  // Collapsible History Header Toggle
  const historyHeaderToggle = $("#opsHistoryHeaderToggle");
  const historyContent = $("#opsHistoryContent");
  const historyChevron = $("#opsHistoryChevron");
  if (historyHeaderToggle && historyContent) {
    historyHeaderToggle.addEventListener("click", (e) => {
      if (e.target.closest("#scannerClearHistoryBtn")) return;
      const isHidden = historyContent.classList.toggle("hidden");
      if (historyChevron) {
        historyChevron.style.transform = isHidden ? "rotate(0deg)" : "rotate(180deg)";
        historyChevron.style.transition = "transform 0.2s ease";
      }
    });
  }

  // Clear Session Log
  const clearHistoryBtn = $("#scannerClearHistoryBtn");
  if (clearHistoryBtn) {
    clearHistoryBtn.addEventListener("click", () => {
      if (sessionScanHistory.length === 0) return;
      sessionScanHistory = [];
      saveScanHistory();
      renderScannerHistoryTable();
      updateOpsHistoryCount();
      if (scanInput) scanInput.focus();
    });
  }

  // Render any saved history & initialize counts on startup
  renderScannerHistoryTable();
  updateOpsHistoryCount();
}

async function processBarcodeScan(rawCode, source = "gun") {
  if (!rawCode || !String(rawCode).trim()) return;
  const cleanCode = String(rawCode).trim().toUpperCase();

  // Rapid repeat throttle: 350ms debounce for hardware barcode gun, 1800ms for camera
  const now = Date.now();
  const throttleLimit = source === "camera" ? 1800 : 350;
  if (cleanCode === lastScannedCode && now - lastScannedTime < throttleLimit) {
    return;
  }
  lastScannedCode = cleanCode;
  lastScannedTime = now;

  // Ensure input field is clear and immediately refocused for the next laser scan
  const scanInput = $("#scannerManualInput");
  if (scanInput && scanInput.value) {
    scanInput.value = "";
    const clearBtn = $("#scannerClearInputBtn");
    if (clearBtn) clearBtn.classList.add("hidden");
  }
  setTimeout(() => {
    if (scanInput) scanInput.focus();
  }, 40);

  try {
    // ── AUDIT MODE ──
    if (scannerCurrentMode === "audit") {
      // Look up current stock without modifying DB
      const res = await api("/api/stock/scan", "POST", {
        code: cleanCode,
        mode: "lookup",
        qty: 0,
      });

      const item = res.item;
      if (!sessionAuditCounts[item.id]) {
        sessionAuditCounts[item.id] = {
          count: 0,
          item: item,
          expectedQty: Number(item.quantity) || 0,
          reconciled: false,
        };
      }
      sessionAuditCounts[item.id].count += 1;
      const auditData = sessionAuditCounts[item.id];
      const variance = auditData.count - auditData.expectedQty;

      playScanAudioBeep(true);
      showAuditResult(auditData, variance);
      updateAuditSubbarStats();

      // Log to session history
      const varianceStr = variance === 0 ? "Exact" : (variance > 0 ? `+${variance}` : `${variance}`);
      sessionScanHistory.unshift({
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        itemName: item.itemName,
        sku: item.sku || cleanCode,
        price: item.price,
        action: "audit",
        delta: `Physical: ${auditData.count} (${varianceStr})`,
        previousQty: auditData.expectedQty,
        newQty: auditData.count,
      });

      saveScanHistory();
      renderScannerHistoryTable();
      updateOpsHistoryCount();
      return;
    }

    // ── BATCH INTAKE / DISPATCH / LOOKUP MODES ──
    let apiMode = "decrement";
    let scanQty = 1;

    if (scannerCurrentMode === "batch_intake") {
      apiMode = "increment";
      scanQty = stockOpsBatchQty || 25;
    } else if (scannerCurrentMode === "decrement" || scannerCurrentMode === "custom_decrement") {
      const customInput = $("#scannerCustomQtyInput");
      scanQty = Math.max(1, parseInt(customInput ? customInput.value : 1, 10) || 1);
      apiMode = "decrement";
    } else if (scannerCurrentMode === "lookup") {
      apiMode = "lookup";
      scanQty = 0;
    } else {
      apiMode = "decrement";
      scanQty = 1;
    }

    const res = await api("/api/stock/scan", "POST", {
      code: cleanCode,
      mode: apiMode,
      qty: scanQty,
    });

    playScanAudioBeep(true);
    showScanResultSuccess(res);

    // Save undo information
    lastScanUndoPayload = {
      itemId: res.item.id,
      previousQty: res.previousQuantity,
      sku: res.item.sku,
      itemName: res.item.itemName,
    };

    // Log to session history
    sessionScanHistory.unshift({
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      itemName: res.item.itemName,
      sku: res.item.sku || cleanCode,
      price: res.item.price,
      action: res.action,
      delta: res.delta,
      previousQty: res.previousQuantity,
      newQty: res.newQuantity,
    });

    saveScanHistory();
    renderScannerHistoryTable();
    updateOpsHistoryCount();

    // Refresh stock list in background
    loadStock();
  } catch (err) {
    console.error("Stock scan error:", err);
    playScanAudioBeep(false);
    showScanResultError(err.message || `No stock item found matching barcode "${cleanCode}"`);
  }
}

function updateAuditSubbarStats() {
  const items = Object.values(sessionAuditCounts);
  const totalAuditedUnits = items.reduce((sum, entry) => sum + entry.count, 0);
  const matched = items.filter(entry => entry.count === entry.expectedQty).length;
  const discrepancies = items.filter(entry => entry.count !== entry.expectedQty).length;

  const countEl = $("#auditItemsCount");
  if (countEl) countEl.textContent = totalAuditedUnits;

  const matchedBadge = $("#auditMatchedBadge");
  if (matchedBadge) matchedBadge.textContent = `${matched} Matched`;

  const discBadge = $("#auditDiscrepancyBadge");
  if (discBadge) discBadge.textContent = `${discrepancies} Discrepanc${discrepancies === 1 ? 'y' : 'ies'}`;
}

let scanResultDismissTimeout = null;

function showResultCardWithAutoDismiss(delayMs = 4000) {
  const card = $("#scannerResultCard");
  if (!card) return;

  if (scanResultDismissTimeout) {
    clearTimeout(scanResultDismissTimeout);
    scanResultDismissTimeout = null;
  }

  card.classList.remove("hidden", "fade-out");
  card.style.opacity = "";
  card.style.transform = "";

  scanResultDismissTimeout = setTimeout(() => {
    hideResultCard();
  }, delayMs);
}

function hideResultCard() {
  const card = $("#scannerResultCard");
  if (!card || card.classList.contains("hidden")) return;

  if (scanResultDismissTimeout) {
    clearTimeout(scanResultDismissTimeout);
    scanResultDismissTimeout = null;
  }

  card.classList.add("fade-out");
  setTimeout(() => {
    card.classList.add("hidden");
    card.classList.remove("fade-out");
  }, 350);
}

function showAuditResult(auditData, variance) {
  const card = $("#scannerResultCard");
  if (!card) return;

  showResultCardWithAutoDismiss(variance === 0 ? 4000 : 7500);
  card.classList.remove("is-error");
  const icon = $("#resultStatusIcon");
  if (icon) {
    icon.className = "result-status-icon " + (variance === 0 ? "success" : "warning");
    icon.innerHTML = variance === 0
      ? `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>`
      : `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;
  }

  $("#resultItemName").textContent = auditData.item.itemName;
  $("#resultSkuBadge").textContent = auditData.item.sku || "STK";
  $("#resultPriceBadge").textContent = `${money(auditData.item.price)} EGP`;

  const transitionEl = $("#resultStockTransition");
  if (transitionEl) {
    transitionEl.innerHTML = `Physical Scanned: <strong>${auditData.count} units</strong> &bull; System DB Expectation: <strong>${auditData.expectedQty} units</strong>`;
  }

  const varianceBox = $("#resultAuditVarianceBox");
  if (varianceBox) {
    varianceBox.classList.remove("hidden");
    let badgeClass = variance === 0 ? "badge-success" : (variance > 0 ? "badge-warning" : "badge-danger");
    let varianceText = variance === 0 ? "Exact Match" : (variance > 0 ? `+${variance} Surplus` : `${variance} Shortage`);

    varianceBox.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="badge ${badgeClass}" style="font-size:12px;font-weight:800;padding:3px 8px;">${varianceText}</span>
        <span style="font-size:12px;color:var(--text-muted);">
          Physical Shelf: <strong>${auditData.count}</strong> vs System: <strong>${auditData.expectedQty}</strong>
        </span>
      </div>
      <button type="button" class="primary-btn reconcile-btn" data-reconcile-id="${auditData.item.id}" data-target-qty="${auditData.count}" style="padding:4px 12px;font-size:12px;font-weight:700;">
        Reconcile DB to ${auditData.count}
      </button>
    `;

    varianceBox.querySelector(".reconcile-btn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const itemId = btn.dataset.reconcileId;
      const targetQty = parseInt(btn.dataset.targetQty, 10);
      try {
        btn.disabled = true;
        btn.textContent = "Updating...";
        await api(`/api/stock/${itemId}`, "PUT", { quantity: targetQty });
        auditData.expectedQty = targetQty;
        auditData.reconciled = true;
        playScanAudioBeep(true);
        showAuditResult(auditData, 0);
        updateAuditSubbarStats();
        loadStock();
      } catch (err) {
        alert("Failed to reconcile DB: " + err.message);
        btn.disabled = false;
        btn.textContent = `Reconcile DB to ${targetQty}`;
      }
    });
  }

  const undoBtn = $("#scannerUndoBtn");
  if (undoBtn) undoBtn.style.display = "none";
}

function showScanResultSuccess(data) {
  const card = $("#scannerResultCard");
  if (!card) return;

  showResultCardWithAutoDismiss(4000);
  card.classList.remove("is-error");

  const varianceBox = $("#resultAuditVarianceBox");
  if (varianceBox) varianceBox.classList.add("hidden");

  const icon = $("#resultStatusIcon");
  if (icon) {
    icon.className = "result-status-icon success";
    icon.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>`;
  }

  $("#resultItemName").textContent = data.item.itemName;
  $("#resultSkuBadge").textContent = data.item.sku || data.code;
  $("#resultPriceBadge").textContent = `${money(data.item.price)} EGP`;

  const transitionEl = $("#resultStockTransition");
  if (transitionEl) {
    if (data.action === "decrement") {
      transitionEl.innerHTML = `Stock deducted: <strong>${data.previousQuantity}</strong> ➔ <span class="new-qty-highlight">${data.newQuantity} in stock (-${data.delta})</span> &bull; Price: <strong>${money(data.item.price)} EGP</strong>`;
    } else if (data.action === "increment") {
      transitionEl.innerHTML = `Batch intake restocked: <strong>${data.previousQuantity}</strong> ➔ <span class="new-qty-highlight">${data.newQuantity} in stock (+${data.delta})</span> &bull; Price: <strong>${money(data.item.price)} EGP</strong>`;
    } else {
      transitionEl.innerHTML = `Product info: <span class="new-qty-highlight">${data.newQuantity} currently in stock</span> &bull; Price: <strong>${money(data.item.price)} EGP</strong>`;
    }
  }

  const undoBtn = $("#scannerUndoBtn");
  if (undoBtn) {
    undoBtn.style.display = data.action === "lookup" ? "none" : "inline-flex";
  }
}

function showScanResultError(msg) {
  const card = $("#scannerResultCard");
  if (!card) return;

  showResultCardWithAutoDismiss(5000);
  card.classList.add("is-error");

  const varianceBox = $("#resultAuditVarianceBox");
  if (varianceBox) varianceBox.classList.add("hidden");

  const icon = $("#resultStatusIcon");
  if (icon) {
    icon.className = "result-status-icon error";
    icon.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  }

  $("#resultItemName").textContent = "Item Not Found";
  $("#resultSkuBadge").textContent = lastScannedCode || "ERROR";
  $("#resultPriceBadge").textContent = "";

  const transitionEl = $("#resultStockTransition");
  if (transitionEl) {
    transitionEl.innerHTML = `<span style="color:#ef4444;font-weight:600;">${escapeHtml(msg)}</span>`;
  }

  const undoBtn = $("#scannerUndoBtn");
  if (undoBtn) undoBtn.style.display = "none";
}

async function handleScannerUndo() {
  if (!lastScanUndoPayload) return;
  const p = lastScanUndoPayload;

  try {
    await api(`/api/stock/${p.itemId}`, "PUT", { quantity: p.previousQty });
    lastScanUndoPayload = null;

    const transitionEl = $("#resultStockTransition");
    if (transitionEl) {
      transitionEl.innerHTML = `Stock restored: <span class="new-qty-highlight">${p.previousQty} in stock (reverted)</span>`;
    }

    const undoBtn = $("#scannerUndoBtn");
    if (undoBtn) undoBtn.style.display = "none";

    showResultCardWithAutoDismiss(3500);
    loadStock();
  } catch (err) {
    alert("Could not undo: " + err.message);
  }
}

function updateOpsHistoryCount() {
  const countEl = $("#opsHistoryCount");
  if (countEl) countEl.textContent = sessionScanHistory.length;
}

function renderScannerHistoryTable() {
  const tbody = $("#scannerHistoryBody");
  if (!tbody) return;

  if (sessionScanHistory.length === 0) {
    tbody.innerHTML = `
      <tr id="scannerHistoryEmptyRow">
        <td colspan="7" style="text-align:center;color:var(--text-muted);padding:18px;">No barcodes scanned yet in this session.</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = sessionScanHistory
    .map((s) => {
      let actionBadge = `<span class="badge" style="background:rgba(239,68,68,0.12);color:#ef4444;font-weight:700;">-${s.delta || 1} Deduct</span>`;
      if (s.action === "increment" || s.action === "batch_intake") {
        actionBadge = `<span class="badge" style="background:rgba(34,197,94,0.12);color:#16a34a;font-weight:700;">+${s.delta || 1} Intake</span>`;
      } else if (s.action === "audit") {
        actionBadge = `<span class="badge" style="background:rgba(99,102,241,0.14);color:#6366f1;font-weight:700;">Rack Audit</span>`;
      } else if (s.action === "lookup") {
        actionBadge = `<span class="badge" style="background:rgba(160,120,96,0.12);color:var(--accent);font-weight:700;">Lookup</span>`;
      }

      const adjText = s.action === "audit" ? s.delta : `${s.previousQty} ➔ ${s.newQty}`;
      const stockText = s.action === "audit" ? `Shelf: ${s.newQty}` : `${s.newQty} in stock`;

      return `
        <tr>
          <td style="font-family:var(--font-mono);font-size:12px;color:var(--text-muted);">${s.time}</td>
          <td style="font-weight:600;">${escapeHtml(s.itemName)}</td>
          <td><span class="stock-sku-badge">${escapeHtml(s.sku)}</span></td>
          <td style="font-weight:700;color:var(--accent);">${money(s.price)} EGP</td>
          <td>${actionBadge}</td>
          <td style="font-size:12px;color:var(--text-muted);">${adjText}</td>
          <td style="font-weight:700;color:var(--text);">${stockText}</td>
        </tr>
      `;
    })
    .join("");
}

// ─── WEBSITE CUSTOMERS ────────────────────────────────────────────────────────
async function loadCustomers() {
  if (!me || me.role !== "founder") return;
  try {
    const data = await api("/api/customers");
    allCustomers = data || [];
    renderCustomers(allCustomers);
  } catch (e) {
    console.error("customers load error:", e.message);
  }
}

function renderCustomers(list) {
  const tbody = $("#customersBody");
  const countEl = $("#customerCount");
  if (!tbody) return;
  if (countEl) countEl.textContent = list.length + " customer" + (list.length !== 1 ? "s" : "");

  tbody.innerHTML = "";
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:40px;">No website customers registered yet</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(c => `
    <tr>
      <td><strong style="color:var(--text);">${escapeHtml(c.name)}</strong></td>
      <td style="color:var(--text-muted);">${escapeHtml(c.email)}</td>
      <td style="color:var(--text-muted);">${escapeHtml(c.phone || "—")}</td>
      <td style="color:var(--text-muted);white-space:nowrap;font-size:12.5px;">${formatDate12h(c.createdAt)}</td>
      <td style="text-align:right">
        <button class="icon-btn" data-del-customer="${c.id}" data-cust-name="${escapeHtml(c.name)}" title="Delete account" style="color:var(--danger,#e53935);">✕</button>
      </td>
    </tr>
  `).join("");

  tbody.querySelectorAll("[data-del-customer]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const name = btn.dataset.custName || "this customer";
      if (!confirm(`Delete website account for "${name}"?\n\nThis cannot be undone.`)) return;
      try {
        await api("/api/customers/" + btn.dataset.delCustomer, "DELETE");
        await loadCustomers();
      } catch (err) {
        alert("Failed to delete customer: " + err.message);
      }
    });
  });
}

// Wire up customer search
(function initCustomerSearch() {
  const searchEl = document.getElementById("customerSearch");
  if (searchEl) {
    searchEl.addEventListener("input", () => {
      const q = searchEl.value.toLowerCase().trim();
      const filtered = q
        ? allCustomers.filter(c =>
            (c.name || "").toLowerCase().includes(q) ||
            (c.email || "").toLowerCase().includes(q) ||
            (c.phone || "").toLowerCase().includes(q) ||
            (c.address || "").toLowerCase().includes(q)
          )
        : allCustomers;
      renderCustomers(filtered);
    });
  }
})();

// Initialize SC03h-B976 Mini Cat Printer & Standard print target system
if (typeof initPrinterSystem === "function") {
  initPrinterSystem();
}

/* ═══════════════════════════════════════════════════════════════════════════
   LOYALTY CARDS & QR REWARDS SYSTEM (5 Purchases = 1 Free Sticker Sheet)
   ═══════════════════════════════════════════════════════════════════════════ */
let activeLoyaltyFilter = "all";
let loyaltySearchQuery = "";
let activeLoyaltyDetailId = null;

function arabicDigitsToEnglishUI(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0));
}

// Automatically translate any Arabic digits typed or pasted into any input/textarea
document.addEventListener("input", (e) => {
  const el = e.target;
  if (!el || (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA")) return;
  if (typeof el.value === "string" && /[\u0660-\u0669\u06F0-\u06F9]/.test(el.value)) {
    const start = el.selectionStart;
    const end = el.selectionEnd;
    el.value = arabicDigitsToEnglishUI(el.value);
    try {
      if (typeof start === "number" && typeof end === "number") {
        el.setSelectionRange(start, end);
      }
    } catch (_) {}
  }
});

function normalizeLoyaltyPhoneUI(raw) {
  if (!raw) return "";
  const englishStr = arabicDigitsToEnglishUI(raw);
  let digits = englishStr.replace(/\D+/g, "");
  if (digits.startsWith("0020")) digits = "0" + digits.slice(4);
  else if (digits.startsWith("20") && digits.length === 12) digits = "0" + digits.slice(2);
  else if (digits.length === 10 && digits.startsWith("1")) digits = "0" + digits;
  return digits || englishStr.trim();
}

async function loadLoyaltyCards() {
  if (!me) return;
  try {
    const data = await api("/api/loyalty");
    allLoyaltyCards = Array.isArray(data) ? data : [];
    renderLoyaltyCards();
  } catch (err) {
    console.error("Could not load loyalty cards:", err.message);
  }
}

function getCustomerOrdersCountByPhone(phone) {
  const norm = normalizeLoyaltyPhoneUI(phone);
  if (!norm || !Array.isArray(allOrders)) return 0;
  return allOrders.filter((o) => normalizeLoyaltyPhoneUI(o.phone) === norm).length;
}

const LOYALTY_ICONS = {
  check: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  gift: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>`,
  palette: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`,
  package: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`,
  phone: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline;vertical-align:-1px;margin-right:3px;"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`,
};

function renderLoyaltyStampDots(stamps) {
  const count = Number(stamps) || 0;
  let html = `<div style="display:inline-flex;align-items:center;gap:5px;">`;
  for (let i = 1; i <= 3; i++) {
    const filled = count >= i;
    html += `<span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;font-size:11px;font-weight:800;${
      filled
        ? "background:#f59e0b;color:#ffffff;box-shadow:0 1px 4px rgba(245,158,11,0.4);"
        : "background:var(--surface-raised);color:var(--text-muted);border:1px dashed var(--border);"
    }">${filled ? LOYALTY_ICONS.check : i}</span>`;
  }
  html += `</div>`;
  return html;
}

function renderLoyaltyCards() {
  const tbody = $("#loyaltyBody");
  const emptyEl = $("#loyaltyEmpty");
  if (!tbody) return;

  const cards = Array.isArray(allLoyaltyCards) ? allLoyaltyCards : [];

  // KPI calculations (3 Purchases = 1 Free Sticker Sheet)
  const totalCards = cards.length;
  const totalActiveStamps = cards.reduce((s, c) => s + (Number(c.stamps) || 0), 0);
  const readyCards = cards.filter((c) => (Number(c.stamps) || 0) >= 3);
  const progressCards = cards.filter((c) => (Number(c.stamps) || 0) > 0 && (Number(c.stamps) || 0) < 3);
  const customCards = cards.filter((c) => c.rewardType === "custom" && c.rewardChoice);
  const stockCards = cards.filter((c) => c.rewardType !== "custom" && c.rewardChoice);
  const redeemedCards = cards.filter((c) => (Number(c.rewardsRedeemed) || 0) > 0);
  const totalRedeemedSheets = cards.reduce((s, c) => s + (Number(c.rewardsRedeemed) || 0), 0);

  const elTotal = $("#loyaltyKpiTotalCards");
  const elStamps = $("#loyaltyKpiActiveStamps");
  const elReady = $("#loyaltyKpiReadyCount");
  const elRedeemed = $("#loyaltyKpiRedeemedCount");
  if (elTotal) elTotal.textContent = String(totalCards);
  if (elStamps) elStamps.textContent = `${totalActiveStamps} stamp${totalActiveStamps === 1 ? "" : "s"}`;
  if (elReady) elReady.textContent = `${readyCards.length} ready`;
  if (elRedeemed) elRedeemed.textContent = `${totalRedeemedSheets} sheet${totalRedeemedSheets === 1 ? "" : "s"}`;

  // Update sidebar badge
  const navBadge = $("#loyaltyReadyBadge");
  if (navBadge) {
    if (readyCards.length > 0) {
      navBadge.textContent = String(readyCards.length);
      navBadge.classList.remove("hidden");
    } else {
      navBadge.classList.add("hidden");
    }
  }

  // Update chip counts
  const cAll = $("#countLoyaltyAll");
  const cReady = $("#countLoyaltyReady");
  const cProg = $("#countLoyaltyProgress");
  const cCust = $("#countLoyaltyCustom");
  const cStk = $("#countLoyaltyStock");
  const cRed = $("#countLoyaltyRedeemed");
  if (cAll) cAll.textContent = String(totalCards);
  if (cReady) cReady.textContent = String(readyCards.length);
  if (cProg) cProg.textContent = String(progressCards.length);
  if (cCust) cCust.textContent = String(customCards.length);
  if (cStk) cStk.textContent = String(stockCards.length);
  if (cRed) cRed.textContent = String(redeemedCards.length);

  // Filter & Search
  let filtered = cards.filter((c) => {
    const stamps = Number(c.stamps) || 0;
    if (activeLoyaltyFilter === "ready" && stamps < 3) return false;
    if (activeLoyaltyFilter === "in_progress" && (stamps < 1 || stamps >= 3)) return false;
    if (activeLoyaltyFilter === "custom" && (c.rewardType !== "custom" || !c.rewardChoice)) return false;
    if (activeLoyaltyFilter === "stock" && (c.rewardType === "custom" || !c.rewardChoice)) return false;
    if (activeLoyaltyFilter === "redeemed" && (Number(c.rewardsRedeemed) || 0) <= 0) return false;

    if (loyaltySearchQuery) {
      const q = loyaltySearchQuery.toLowerCase();
      const hay = [
        c.customerName,
        c.phone,
        c.email,
        c.instagram,
        c.rewardCode,
        c.rewardChoice,
        c.notes,
        ...(c.syncedOrderIds || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = "";
    if (emptyEl) emptyEl.classList.remove("hidden");
    return;
  }
  if (emptyEl) emptyEl.classList.add("hidden");

  tbody.innerHTML = filtered
    .map((c) => {
      const stamps = Number(c.stamps) || 0;
      const isReady = stamps >= 3;
      const dbOrdersCount = getCustomerOrdersCountByPhone(c.phone);
      const latestLog = Array.isArray(c.history) && c.history.length > 0 ? c.history[0] : null;
      const isCustom = c.rewardType === "custom";
      const hasChosenReward = Boolean(c.rewardChoice && String(c.rewardChoice).trim());

      let prefHtml = "";
      if (hasChosenReward) {
        const prefBadge = isCustom
          ? `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:6px;background:rgba(168,85,247,0.12);color:#9333ea;border:1px solid rgba(168,85,247,0.28);">${LOYALTY_ICONS.palette} Custom Sheet</span>`
          : `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:6px;background:rgba(59,130,246,0.12);color:#2563eb;border:1px solid rgba(59,130,246,0.28);">${LOYALTY_ICONS.package} From Stock</span>`;
        prefHtml = `
          <div>${prefBadge}</div>
          <div style="font-size:12px;color:var(--text);margin-top:3px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(c.rewardChoice)}">
            ${escapeHtml(c.rewardChoice)}
          </div>
        `;
      } else if (isReady) {
        prefHtml = `<span style="font-size:12px;font-weight:600;color:#d97706;">Unlocked (3/3) — Waiting for customer choice</span>`;
      } else {
        prefHtml = `<span style="font-size:12px;color:var(--text-muted);">Unlocks at 3/3 purchases (${3 - stamps} left)</span>`;
      }

      const readyBadge = isReady
        ? `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:800;padding:2px 8px;border-radius:999px;background:#fef3c7;color:#b45309;border:1px solid #f59e0b;margin-left:6px;">${LOYALTY_ICONS.gift} FREE SHEET READY (3/3)</span>`
        : `<span style="font-size:12px;font-weight:700;color:var(--text-muted);margin-left:6px;">${stamps} / 3</span>`;

      const orderBadges = Array.isArray(c.syncedOrderIds) && c.syncedOrderIds.length > 0
        ? c.syncedOrderIds.map((oid) => `<span class="stock-sku-badge" style="font-size:10.5px;margin-right:4px;">#${escapeHtml(String(oid))}</span>`).join("")
        : (latestLog ? `<span style="font-size:12px;font-weight:600;">${escapeHtml(latestLog.orderRef || "Stamp")}</span>` : "—");

      return `
        <tr data-loyalty-row="${escapeHtml(c.id)}" style="cursor:pointer;">
          <td>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong style="color:var(--text);font-size:14px;">${escapeHtml(c.customerName)}</strong>
              ${c.rewardCode ? `<span class="stock-sku-badge" style="font-size:10.5px;">${escapeHtml(c.rewardCode)}</span>` : ""}
            </div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
              ${LOYALTY_ICONS.phone}${escapeHtml(c.phone)}
              ${c.instagram ? ` · <span style="color:var(--accent);font-weight:600;">${escapeHtml(c.instagram)}</span>` : ""}
              ${c.email ? ` · ${escapeHtml(c.email)}` : ""}
            </div>
          </td>
          <td>
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;">
              ${renderLoyaltyStampDots(stamps)}
              ${readyBadge}
            </div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">
              Total purchases: <b>${c.totalPurchases || stamps}</b>
              ${dbOrdersCount > 0 ? ` · <span style="color:#10b981;font-weight:600;">${dbOrdersCount} order${dbOrdersCount === 1 ? "" : "s"} in Orders DB</span>` : ""}
            </div>
          </td>
          <td>${prefHtml}</td>
          <td>
            ${
              (Number(c.rewardsRedeemed) || 0) > 0
                ? `<span style="display:inline-flex;align-items:center;gap:4px;font-weight:700;color:#10b981;">${LOYALTY_ICONS.check} ${c.rewardsRedeemed} Free Sheet${c.rewardsRedeemed === 1 ? "" : "s"}</span>`
                : `<span style="color:var(--text-muted);font-size:12px;">0 redeemed</span>`
            }
          </td>
          <td>
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:3px;">${orderBadges}</div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${formatDate12h(c.updatedAt)}</div>
          </td>
          <td style="text-align:right;white-space:nowrap;" onclick="event.stopPropagation();">
            <div style="display:inline-flex;align-items:center;gap:5px;">
              <button type="button" class="ghost-btn btn-xs" data-lyl-stamp-minus="${escapeHtml(c.id)}" title="Remove 1 stamp" style="padding:4px 8px;font-weight:700;">-1</button>
              <button type="button" class="ghost-btn btn-xs" data-lyl-stamp-plus="${escapeHtml(c.id)}" title="Add 1 purchase stamp" style="padding:4px 8px;font-weight:700;">+1</button>
              <button type="button" class="primary-btn btn-xs" data-lyl-redeem="${escapeHtml(c.id)}" title="Redeem 1 Free Sticker Sheet" style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;font-size:11.5px;${
                isReady ? "background:#10b981;border-color:#059669;" : "opacity:0.75;"
              }">${LOYALTY_ICONS.gift} <span>Redeem</span></button>
              <button type="button" class="ghost-btn btn-xs" data-lyl-detail="${escapeHtml(c.id)}" style="padding:4px 9px;font-size:11.5px;">Details</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  // Bind row and button events
  tbody.querySelectorAll("[data-loyalty-row]").forEach((row) => {
    row.addEventListener("click", () => openLoyaltyDetailModal(row.dataset.loyaltyRow));
  });
  tbody.querySelectorAll("[data-lyl-detail]").forEach((btn) => {
    btn.addEventListener("click", () => openLoyaltyDetailModal(btn.dataset.lylDetail));
  });
  tbody.querySelectorAll("[data-lyl-stamp-plus]").forEach((btn) => {
    btn.addEventListener("click", () => quickAdjustLoyaltyStamp(btn.dataset.lylStampPlus, 1));
  });
  tbody.querySelectorAll("[data-lyl-stamp-minus]").forEach((btn) => {
    btn.addEventListener("click", () => quickAdjustLoyaltyStamp(btn.dataset.lylStampMinus, -1));
  });
  tbody.querySelectorAll("[data-lyl-redeem]").forEach((btn) => {
    btn.addEventListener("click", () => openLoyaltyRedeemModal(btn.dataset.lylRedeem));
  });
}

async function quickAdjustLoyaltyStamp(cardId, delta) {
  try {
    const updated = await api(`/api/loyalty/${cardId}/stamp`, "POST", { delta });
    const idx = allLoyaltyCards.findIndex((c) => c.id === cardId);
    if (idx !== -1 && updated) allLoyaltyCards[idx] = updated;
    renderLoyaltyCards();
    if (activeLoyaltyDetailId === cardId && !$("#loyaltyDetailModal").classList.contains("hidden")) {
      openLoyaltyDetailModal(cardId);
    }
  } catch (err) {
    alert("Failed to update stamp: " + err.message);
  }
}

function openLoyaltyDetailModal(cardId) {
  const card = allLoyaltyCards.find((c) => c.id === cardId);
  if (!card) return;
  activeLoyaltyDetailId = card.id;

  $("#lylEditId").value = card.id;
  $("#lylDetailTitle").textContent = card.customerName;
  $("#lylDetailCodeBadge").textContent = card.rewardCode || "LYL-VIP";
  $("#lylDetailVisualDots").innerHTML =
    renderLoyaltyStampDots(card.stamps) +
    ` <span style="font-size:13px;font-weight:700;margin-left:8px;">${card.stamps} / 3 Stamps</span>`;

  $("#lylEditName").value = card.customerName || "";
  $("#lylEditPhone").value = card.phone || "";
  $("#lylEditInstagram").value = card.instagram || "";
  $("#lylEditEmail").value = card.email || "";
  $("#lylEditStamps").value = Number(card.stamps) || 0;
  $("#lylEditTotalPurchases").value = Number(card.totalPurchases) || 0;
  $("#lylEditRedeemed").value = Number(card.rewardsRedeemed) || 0;
  $("#lylEditRewardType").value = card.rewardType === "custom" ? "custom" : "stock";
  $("#lylEditRewardChoice").value = card.rewardChoice || "";
  $("#lylEditNotes").value = card.notes || "";

  const histEl = $("#lylDetailHistoryList");
  if (histEl) {
    const hist = Array.isArray(card.history) ? card.history : [];
    if (hist.length === 0) {
      histEl.innerHTML = `<div style="color:var(--text-muted);font-style:italic;">No history entries yet.</div>`;
    } else {
      histEl.innerHTML = hist
        .map((h) => {
          const isRedeem = h.type === "redeem";
          return `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);gap:8px;">
              <div>
                <strong style="color:${isRedeem ? "#10b981" : "var(--text)"};">${escapeHtml(h.orderRef || "Stamp")}</strong>
                ${h.rewardChoice ? `<div style="font-size:11px;color:var(--text-muted);">${h.rewardType === "custom" ? "Custom Sheet" : "Stock Sheet"}: ${escapeHtml(h.rewardChoice)}</div>` : ""}
                ${h.note ? `<div style="font-size:11px;color:var(--text-muted);font-style:italic;">Note: ${escapeHtml(h.note)}</div>` : ""}
              </div>
              <div style="text-align:right;font-size:11px;color:var(--text-muted);white-space:nowrap;">
                <div>${formatDate12h(h.date)}</div>
                <div>Stamps: <b>${h.stampsAfter ?? "—"}</b> · by ${escapeHtml(h.by || "qr")}</div>
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  $("#loyaltyDetailModal").classList.remove("hidden");
}

function openLoyaltyRedeemModal(cardId) {
  const card = allLoyaltyCards.find((c) => c.id === cardId);
  if (!card) return;

  $("#lylRedeemCardId").value = card.id;
  $("#lylRedeemCustomerLabel").textContent = `${card.customerName} (${card.stamps}/3 Stamps) — Deducts 3 stamps & logs 1 Free Sticker Sheet`;
  $("#lylRedeemType").value = card.rewardType === "custom" ? "custom" : "stock";
  $("#lylRedeemChoice").value = card.rewardChoice || (card.rewardType === "custom" ? "Custom Sticker Sheet" : "Stock Sticker Sheet");
  $("#lylRedeemNote").value = "";
  $("#lylRedeemDeductStockCheck").checked = false;

  // Populate warehouse stock items for optional 1-unit deduction
  const stockSelect = $("#lylRedeemStockSelect");
  if (stockSelect && typeof allStock !== "undefined" && Array.isArray(allStock)) {
    stockSelect.innerHTML = `<option value="">-- Select warehouse stock item to deduct 1 unit --</option>`;
    allStock.forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = `${s.itemName} (Qty: ${s.quantity})`;
      if (card.rewardChoice && s.itemName.toLowerCase() === card.rewardChoice.toLowerCase()) {
        opt.selected = true;
      }
      stockSelect.appendChild(opt);
    });
  }

  $("#loyaltyRedeemModal").classList.remove("hidden");
}

/* ─── PURE-JS SCANNABLE ISO/IEC 18004 QR CODE SVG GENERATOR ─────── */
const QR_GF_EXP = new Uint8Array(512);
const QR_GF_LOG = new Uint8Array(256);
(function initQrGalois() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    QR_GF_EXP[i] = x;
    QR_GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    QR_GF_EXP[i] = QR_GF_EXP[i - 255];
  }
})();

function qrGfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
}

function qrReedSolomonGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = QR_GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= qrGfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function qrReedSolomonEncode(data, ecLen) {
  const gen = qrReedSolomonGenerator(ecLen);
  const msg = new Uint8Array(data.length + ecLen);
  msg.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        msg[i + j] ^= qrGfMul(gen[j], coef);
      }
    }
  }
  return msg.slice(data.length);
}

// QR Version specs for Error Correction Level L (Versions 1 to 6, single block)
const QR_VERSION_L_SPECS = [
  null,
  { size: 21, totalCodewords: 26, ecCodewords: 7, align: [] },
  { size: 25, totalCodewords: 44, ecCodewords: 10, align: [6, 18] },
  { size: 29, totalCodewords: 70, ecCodewords: 15, align: [6, 22] },
  { size: 33, totalCodewords: 100, ecCodewords: 20, align: [6, 26] },
  { size: 37, totalCodewords: 134, ecCodewords: 26, align: [6, 30] },
];

function generateQRCodeMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  let ver = 1;
  while (ver <= 5) {
    const spec = QR_VERSION_L_SPECS[ver];
    const dataCap = spec.totalCodewords - spec.ecCodewords;
    if (bytes.length + 2 <= dataCap) break;
    ver++;
  }
  if (ver > 5) ver = 5;
  const spec = QR_VERSION_L_SPECS[ver];
  const dataCap = spec.totalCodewords - spec.ecCodewords;
  const payload = bytes.slice(0, dataCap - 2);

  // Build bit stream: Mode 0100 (Byte), 8-bit char count, payload bytes, terminator, pad bytes
  const bits = [];
  function pushBits(val, len) {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  }
  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (let i = 0; i < payload.length; i++) pushBits(payload[i], 8);
  const maxBits = dataCap * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(dataCap);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    dataBytes[i] = b;
  }
  let padToggle = true;
  for (let i = bits.length / 8; i < dataCap; i++) {
    dataBytes[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }

  const ecBytes = qrReedSolomonEncode(dataBytes, spec.ecCodewords);
  const allCodewords = new Uint8Array(spec.totalCodewords);
  allCodewords.set(dataBytes, 0);
  allCodewords.set(ecBytes, dataCap);

  const size = spec.size;
  const matrix = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  function setFunctionModule(r, c, val) {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      matrix[r][c] = val ? 1 : 0;
      reserved[r][c] = 1;
    }
  }

  function placeFinder(row, col) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const isBorder = r === -1 || r === 7 || c === -1 || c === 7;
        const isOuter = r === 0 || r === 6 || c === 0 || c === 6;
        const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFunctionModule(row + r, col + c, !isBorder && (isOuter || isInner));
      }
    }
  }

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Alignment patterns
  const align = spec.align;
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) continue;
      const ar = align[i], ac = align[j];
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          setFunctionModule(ar + r, ac + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunctionModule(6, i, i % 2 === 0);
    setFunctionModule(i, 6, i % 2 === 0);
  }

  // Dark module & reserve format info areas
  setFunctionModule(size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) reserved[8][i] = 1;
    if (!reserved[i][8]) reserved[i][8] = 1;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = 1;
    reserved[size - 1 - i][8] = 1;
  }

  // Place data bits in upward/downward 2-column zig-zag
  let bitIdx = 0;
  const totalBits = allCodewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!reserved[r][c]) {
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (allCodewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          // Apply Mask 0: (r + c) % 2 === 0
          if ((r + c) % 2 === 0) bit ^= 1;
          matrix[r][c] = bit;
        }
      }
    }
    upward = !upward;
  }

  // Write Format Information for Level L (01) + Mask 0 (000) -> 0x77c4 (ISO/IEC 18004 bit 14 MSB .. bit 0 LSB)
  const formatBits = 0x77c4;
  for (let i = 0; i <= 5; i++) setFunctionModule(8, i, (formatBits >> (14 - i)) & 1);
  setFunctionModule(8, 7, (formatBits >> 8) & 1);
  setFunctionModule(8, 8, (formatBits >> 7) & 1);
  setFunctionModule(7, 8, (formatBits >> 6) & 1);
  for (let i = 9; i < 15; i++) setFunctionModule(14 - i, 8, (formatBits >> (14 - i)) & 1);

  for (let i = 0; i < 8; i++) setFunctionModule(8, size - 1 - i, (formatBits >> i) & 1);
  for (let i = 8; i < 15; i++) setFunctionModule(size - 15 + i, 8, (formatBits >> i) & 1);

  return matrix;
}

function generateQRCodeSVG(text, quietZone = 2) {
  const matrix = generateQRCodeMatrix(text);
  const size = matrix.length;
  const total = size + quietZone * 2;
  let paths = "";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c] === 1) {
        paths += `M${c + quietZone},${r + quietZone}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="100%" height="100%" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths}" fill="#1a0e08"/></svg>`;
}

const DEFAULT_LOYALTY_PROD_URL = "https://staticeg.vercel.app/loyalty";

function updateLoyaltyQrModalPreview() {
  const input = $("#loyaltyQrUrlInput");
  const svgWrap = $("#loyaltyQrSvgWrap");
  const openLink = $("#openLoyaltyHiddenPageLink");
  const inlineSvgWrap = $("#loyaltyInlineQrSvgWrap");
  const inlineUrlDisplay = $("#loyaltyInlineUrlDisplay");
  const inlineOpenLink = $("#inlineOpenLoyaltyLink");

  const url = (input?.value || "").trim() || DEFAULT_LOYALTY_PROD_URL;
  const qrSvg = generateQRCodeSVG(url, 2);

  if (svgWrap) svgWrap.innerHTML = qrSvg;
  if (openLink) openLink.href = url;
  if (inlineSvgWrap) inlineSvgWrap.innerHTML = qrSvg;
  if (inlineUrlDisplay) inlineUrlDisplay.textContent = url;
  if (inlineOpenLink) inlineOpenLink.href = url;
}

function downloadLoyaltyQrCardPng() {
  const url = ($("#loyaltyQrUrlInput")?.value || "").trim() || DEFAULT_LOYALTY_PROD_URL;
  const matrix = generateQRCodeMatrix(url);
  const canvas = document.createElement("canvas");
  const w = 600, h = 740;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  // Card background
  ctx.fillStyle = "#fdf9f3";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#2c1810";
  ctx.lineWidth = 8;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.fillStyle = "#7a4a2a";
  ctx.font = "bold 18px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("STATIC LOYALTY CLUB", w / 2, 74);

  ctx.fillStyle = "#1a0e08";
  ctx.font = "bold 34px Inter, sans-serif";
  ctx.fillText("SCAN FOR YOUR LOYALTY CARD", w / 2, 122);

  // Draw QR Matrix
  const qrSize = 360;
  const qrX = (w - qrSize) / 2;
  const qrY = 155;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qrX - 16, qrY - 16, qrSize + 32, qrSize + 32);
  ctx.strokeStyle = "#d4c9b5";
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 16, qrY - 16, qrSize + 32, qrSize + 32);

  const cell = qrSize / matrix.length;
  ctx.fillStyle = "#1a0e08";
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix.length; c++) {
      if (matrix[r][c] === 1) {
        ctx.fillRect(Math.floor(qrX + c * cell), Math.floor(qrY + r * cell), Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  ctx.fillStyle = "#1a0e08";
  ctx.font = "bold 24px Inter, sans-serif";
  ctx.fillText("3 Purchases = 1 FREE Sticker Sheet", w / 2, 575);

  ctx.fillStyle = "#5c3620";
  ctx.font = "600 18px Inter, sans-serif";
  ctx.fillText("(Customized just for you or from our stock!)", w / 2, 610);

  ctx.fillStyle = "#2c1810";
  ctx.font = "bold 15px monospace";
  ctx.fillText(url, w / 2, 665);

  const link = document.createElement("a");
  link.download = "STATIC-Loyalty-QR-Card.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

function printLoyaltyQrCard() {
  const url = ($("#loyaltyQrUrlInput")?.value || "").trim() || DEFAULT_LOYALTY_PROD_URL;
  const qrSvg = generateQRCodeSVG(url, 2);
  const printSec = $("#printSection");
  if (!printSec) return;

  printSec.innerHTML = `
    <div style="max-width:340px;margin:20px auto;padding:22px;border:3px solid #000;border-radius:14px;text-align:center;font-family:Inter,sans-serif;color:#000;background:#fff;">
      <div style="font-size:11px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;">STATIC LOYALTY PASS</div>
      <div style="font-size:20px;font-weight:900;margin:6px 0 10px;">SCAN FOR YOUR LOYALTY CARD</div>
      <div style="width:210px;height:210px;margin:0 auto 10px;">${qrSvg}</div>
      <div style="font-size:14px;font-weight:800;margin-top:6px;">Collect 3 Purchases = 1 FREE Sticker Sheet</div>
      <div style="font-size:11.5px;margin-top:3px;">(Customized or from our stock!)</div>
      <div style="font-family:monospace;font-size:11px;font-weight:800;margin-top:8px;padding-top:8px;border-top:1.5px dashed #000;">${escapeHtml(url)}</div>
    </div>
  `;
  window.print();
}

function populateLoyaltyOrderImportSelect() {
  const sel = $("#lylImportOrderSelect");
  if (!sel) return;
  sel.innerHTML = `<option value="">-- Choose an order from Orders tab to auto-fill --</option>`;
  const orders = Array.isArray(allOrders) ? allOrders : [];
  orders.forEach((o) => {
    const items = Array.isArray(o.items) ? o.items : [];
    const itemText = items.map((it) => `${it.name || it.itemName || "Item"} x${it.qty || it.quantity || 1}`).join(", ");
    const opt = document.createElement("option");
    opt.value = String(o.id);
    opt.textContent = `#${formatOrderId(o.id)} — ${o.customerName || "Customer"} (${o.phone || "No phone"})${itemText ? " · " + itemText : ""}`;
    sel.appendChild(opt);
  });
}

(function initLoyaltyTabEvents() {
  // Search input
  const searchInput = $("#loyaltySearchInput");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      loyaltySearchQuery = searchInput.value.trim();
      renderLoyaltyCards();
    });
  }

  // Sync / Import from Orders button
  const syncBtn = $("#syncOrdersToLoyaltyBtn");
  if (syncBtn) {
    syncBtn.addEventListener("click", async () => {
      const labelEl = $("#syncOrdersToLoyaltyLabel");
      const origText = labelEl ? labelEl.textContent : "Import / Sync Orders";
      syncBtn.disabled = true;
      if (labelEl) labelEl.textContent = "Syncing Orders...";
      try {
        const res = await api("/api/loyalty/sync-orders", "POST");
        if (res && Array.isArray(res.cards)) {
          allLoyaltyCards = res.cards;
          renderLoyaltyCards();
        } else {
          await loadLoyaltyCards();
        }
        if (labelEl) labelEl.textContent = `Synced (${allLoyaltyCards.length} Cards)`;
        setTimeout(() => {
          if (labelEl) labelEl.textContent = origText;
        }, 2000);
      } catch (err) {
        alert("Could not sync orders: " + err.message);
        if (labelEl) labelEl.textContent = origText;
      } finally {
        syncBtn.disabled = false;
      }
    });
  }

  // Filter chips
  document.querySelectorAll("[data-loyalty-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-loyalty-filter]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeLoyaltyFilter = btn.dataset.loyaltyFilter || "all";
      renderLoyaltyCards();
    });
  });

  // KPI cards click-to-filter
  document.querySelectorAll("[data-loyalty-kpi]").forEach((card) => {
    card.addEventListener("click", () => {
      const target = card.dataset.loyaltyKpi || "all";
      activeLoyaltyFilter = target;
      document.querySelectorAll("[data-loyalty-filter]").forEach((b) => {
        b.classList.toggle("active", b.dataset.loyaltyFilter === target);
      });
      renderLoyaltyCards();
    });
  });

  // Open QR Modal
  const openQrBtn = $("#openLoyaltyQrModalBtn");
  if (openQrBtn) {
    openQrBtn.addEventListener("click", () => {
      updateLoyaltyQrModalPreview();
      $("#loyaltyQrModal")?.classList.remove("hidden");
    });
  }

  const qrUrlInput = $("#loyaltyQrUrlInput");
  if (qrUrlInput) {
    qrUrlInput.addEventListener("input", updateLoyaltyQrModalPreview);
  }

  $("#setLoyaltyUrlProdBtn")?.addEventListener("click", () => {
    if (qrUrlInput) {
      qrUrlInput.value = DEFAULT_LOYALTY_PROD_URL;
      updateLoyaltyQrModalPreview();
    }
  });
  $("#setLoyaltyUrlLocalBtn")?.addEventListener("click", () => {
    if (qrUrlInput) {
      qrUrlInput.value = "http://localhost:3000/loyalty";
      updateLoyaltyQrModalPreview();
    }
  });
  $("#copyLoyaltyUrlBtn")?.addEventListener("click", () => {
    if (qrUrlInput) {
      navigator.clipboard?.writeText(qrUrlInput.value.trim());
      const btn = $("#copyLoyaltyUrlBtn");
      if (btn) {
        const orig = btn.textContent;
        btn.textContent = "Copied";
        setTimeout(() => { btn.textContent = orig; }, 1500);
      }
    }
  });
  $("#inlineCopyLoyaltyUrlBtn")?.addEventListener("click", () => {
    const url = ($("#loyaltyQrUrlInput")?.value || "").trim() || DEFAULT_LOYALTY_PROD_URL;
    navigator.clipboard?.writeText(url);
    const btn = $("#inlineCopyLoyaltyUrlBtn");
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = "Copied!";
      setTimeout(() => { btn.textContent = orig; }, 1500);
    }
  });
  $("#downloadLoyaltyQrPngBtn")?.addEventListener("click", downloadLoyaltyQrCardPng);
  $("#inlineDownloadLoyaltyQrBtn")?.addEventListener("click", downloadLoyaltyQrCardPng);
  $("#printLoyaltyQrCardBtn")?.addEventListener("click", printLoyaltyQrCard);
  $("#inlinePrintLoyaltyQrBtn")?.addEventListener("click", printLoyaltyQrCard);

  // Render the live production QR code immediately inside the Loyalty tab
  updateLoyaltyQrModalPreview();

  // Open Add Loyalty Modal & Populate Order Import Dropdown
  $("#openAddLoyaltyBtn")?.addEventListener("click", () => {
    $("#loyaltyAddForm")?.reset();
    if ($("#lylAddError")) $("#lylAddError").textContent = "";
    populateLoyaltyOrderImportSelect();
    $("#loyaltyAddModal")?.classList.remove("hidden");
  });

  // Auto-fill form when picking an existing order from dropdown
  $("#lylImportOrderSelect")?.addEventListener("change", (e) => {
    const ordId = e.target.value;
    if (!ordId) return;
    const ord = (allOrders || []).find((o) => String(o.id) === String(ordId));
    if (!ord) return;
    const items = Array.isArray(ord.items) ? ord.items : [];
    const itemSummary = items.map((it) => `${it.name || it.itemName || "Item"} x${it.qty || it.quantity || 1}`).join(", ");
    if ($("#lylAddName")) $("#lylAddName").value = ord.customerName || "";
    if ($("#lylAddPhone")) $("#lylAddPhone").value = ord.phone || "";
    if ($("#lylAddOrderRef")) {
      $("#lylAddOrderRef").value = `Order #${formatOrderId(ord.id)}${itemSummary ? " (" + itemSummary + ")" : ""}`;
    }
  });

  // Submit Add Loyalty Form
  $("#loyaltyAddForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = $("#lylAddError");
    if (errEl) errEl.textContent = "";
    try {
      const res = await api("/api/loyalty", "POST", {
        customerName: $("#lylAddName").value.trim(),
        phone: $("#lylAddPhone").value.trim(),
        instagram: $("#lylAddInstagram").value.trim(),
        stampsToAdd: Number($("#lylAddStamps").value) || 1,
        orderRef: $("#lylAddOrderRef").value.trim(),
        rewardType: $("#lylAddRewardType").value,
        rewardChoice: $("#lylAddRewardChoice").value.trim(),
        note: $("#lylAddNote").value.trim(),
      });
      if (res && res.card) {
        await loadLoyaltyCards();
        $("#loyaltyAddModal")?.classList.add("hidden");
      }
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    }
  });

  // Detail Modal Actions
  $("#lylDetailPlusBtn")?.addEventListener("click", () => {
    if (activeLoyaltyDetailId) quickAdjustLoyaltyStamp(activeLoyaltyDetailId, 1);
  });
  $("#lylDetailMinusBtn")?.addEventListener("click", () => {
    if (activeLoyaltyDetailId) quickAdjustLoyaltyStamp(activeLoyaltyDetailId, -1);
  });
  $("#lylDetailRedeemBtn")?.addEventListener("click", () => {
    if (activeLoyaltyDetailId) {
      $("#loyaltyDetailModal")?.classList.add("hidden");
      openLoyaltyRedeemModal(activeLoyaltyDetailId);
    }
  });

  // Save Edit Loyalty Form
  $("#loyaltyEditForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = $("#lylEditId").value;
    if (!id) return;
    try {
      const updated = await api(`/api/loyalty/${id}`, "PUT", {
        customerName: $("#lylEditName").value.trim(),
        phone: $("#lylEditPhone").value.trim(),
        instagram: $("#lylEditInstagram").value.trim(),
        email: $("#lylEditEmail").value.trim(),
        stamps: Number($("#lylEditStamps").value) || 0,
        totalPurchases: Number($("#lylEditTotalPurchases").value) || 0,
        rewardsRedeemed: Number($("#lylEditRedeemed").value) || 0,
        rewardType: $("#lylEditRewardType").value,
        rewardChoice: $("#lylEditRewardChoice").value.trim(),
        notes: $("#lylEditNotes").value.trim(),
      });
      const idx = allLoyaltyCards.findIndex((c) => c.id === id);
      if (idx !== -1 && updated) allLoyaltyCards[idx] = updated;
      renderLoyaltyCards();
      $("#loyaltyDetailModal")?.classList.add("hidden");
    } catch (err) {
      alert("Could not save changes: " + err.message);
    }
  });

  // Delete Loyalty Card
  $("#lylDetailDeleteBtn")?.addEventListener("click", async () => {
    const id = $("#lylEditId").value;
    if (!id) return;
    const card = allLoyaltyCards.find((c) => c.id === id);
    if (!confirm(`Delete loyalty card for "${card?.customerName || "this customer"}"?\n\nThis cannot be undone.`)) return;
    try {
      await api(`/api/loyalty/${id}`, "DELETE");
      allLoyaltyCards = allLoyaltyCards.filter((c) => c.id !== id);
      renderLoyaltyCards();
      $("#loyaltyDetailModal")?.classList.add("hidden");
    } catch (err) {
      alert("Could not delete card: " + err.message);
    }
  });

  // Submit Redeem Free Sticker Sheet Form
  $("#loyaltyRedeemForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = $("#lylRedeemCardId").value;
    if (!id) return;
    const deductStock = $("#lylRedeemDeductStockCheck")?.checked || false;
    const stockId = $("#lylRedeemStockSelect")?.value || "";
    try {
      const updated = await api(`/api/loyalty/${id}/redeem`, "POST", {
        rewardType: $("#lylRedeemType").value,
        rewardChoice: $("#lylRedeemChoice").value.trim(),
        deductStock,
        stockId,
        note: $("#lylRedeemNote").value.trim(),
      });
      const idx = allLoyaltyCards.findIndex((c) => c.id === id);
      if (idx !== -1 && updated) allLoyaltyCards[idx] = updated;
      renderLoyaltyCards();
      if (deductStock && stockId && typeof loadStock === "function") {
        loadStock();
      }
      $("#loyaltyRedeemModal")?.classList.add("hidden");
    } catch (err) {
      alert("Could not redeem reward: " + err.message);
    }
  });
})();
