// Push Notifications via ntfy.sh + Free WhatsApp Order Relay
// Topic fallback: 'static_orders_omar' & 'static-orders-alert' (or custom via NTFY_TOPIC env var)

function getTopics() {
  const custom = process.env.NTFY_TOPIC?.trim();
  if (custom) {
    return [custom];
  }
  // Default topics so mobile push alerts work out of the box without needing to configure Vercel env vars
  return ["static_orders_omar", "static-orders-alert"];
}

function getWhatsAppRelayTopic() {
  return (process.env.WHATSAPP_NTFY_TOPIC || "static_wa_relay_omar_960").trim();
}

/**
 * Normalizes Egyptian and international phone numbers to digits-only WhatsApp format
 * e.g. "01012345678" -> "201012345678", "+20 101 234 5678" -> "201012345678"
 */
function normalizeWhatsAppPhone(rawPhone) {
  if (!rawPhone) return "";
  let digits = String(rawPhone).replace(/\D+/g, "");
  if (!digits) return "";

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  // Egyptian mobile numbers: 010, 011, 012, 015 (11 digits starting with 01)
  if (digits.length === 11 && digits.startsWith("01")) {
    digits = "2" + digits; // -> 201xxxxxxxxx
  } else if (digits.length === 10 && /^1[0125]\d{8}$/.test(digits)) {
    digits = "20" + digits; // -> 201xxxxxxxxx
  }
  return digits;
}

/**
 * Builds the exact customer WhatsApp confirmation message for an order
 */
function buildOrderWhatsAppMessage(order) {
  let items = order?.items;
  if (typeof items === "string") {
    try { items = JSON.parse(items); } catch { items = []; }
  }
  if (!Array.isArray(items)) items = [];

  let itemsTotal = 0;
  const itemsList = items.map((it) => {
    const qty = Number(it.quantity ?? it.qty ?? 1);
    const name = it.itemName || it.name || it.item || "Item";
    const price = Number(it.price || 0);
    itemsTotal += price * qty;
    return `${qty}× ${name}`;
  });

  const shipping = Number(order?.shippingPrice || 0);
  const discount = Math.max(0, Number(order?.discount || 0));
  const grandTotal = Math.max(0, itemsTotal + shipping - discount);
  const formattedTotal = Number.isInteger(grandTotal)
    ? String(grandTotal)
    : grandTotal.toFixed(2);

  const rawOrderId = String(order?.id || "").replace(/^#/, "");
  const orderNumberStr = rawOrderId ? `#${rawOrderId}` : "—";
  const orderDetailsStr = itemsList.length ? itemsList.join(", ") : "Stickers Order";
  const cleanAddress = String(order?.address || "—")
    .split(" — [")[0]
    .trim() || "—";

  return [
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
}

async function sendNtfyMessage(topic, order) {
  try {
    let items = order.items;

    // DB returns JSONB already parsed; fallback: parse if it's a string
    if (typeof items === "string") {
      try { items = JSON.parse(items); } catch { items = []; }
    }
    if (!Array.isArray(items)) items = [];

    let itemsTotal = 0;
    const itemsList = items.map((it) => {
      const qty  = Number(it.quantity ?? it.qty ?? 1);
      const name = it.itemName || it.name || it.item || "Item";
      const price = Number(it.price || 0);
      itemsTotal += price * qty;
      return `${qty}× ${name}`;
    });

    const shipping   = Number(order.shippingPrice || 0);
    const discount   = Math.max(0, Number(order.discount || 0));
    const grandTotal = Math.max(0, itemsTotal + shipping - discount);

    const lines = [
      `Customer: ${order.customerName || "Customer"} (${order.phone || "No phone"})`,
      itemsList.length ? `Items: ${itemsList.join(", ")}` : null,
      discount > 0 ? `Subtotal: ${itemsTotal.toFixed(2)} EGP | Discount: -${discount.toFixed(2)} EGP` : null,
      shipping > 0 ? `Shipping: ${shipping.toFixed(2)} EGP` : `Shipping: Free`,
      `Total: ${grandTotal.toFixed(2)} EGP`,
      order.address ? `Address: ${order.address}` : null,
    ].filter(Boolean);

    // Using JSON body prevents HTTP header encoding / ByteString issues with Unicode or Arabic
    const payload = {
      topic: topic,
      title: `New Order #${order.id}`,
      message: lines.join("\n"),
      priority: 4,
      tags: ["package", "moneybag"],
      click: "https://expense-sys-ten.vercel.app/",
    };

    const res = await fetch("https://ntfy.sh", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });

    if (res.ok) {
      console.log(`[ntfy] ✓ Push sent for order #${order.id} → ntfy.sh/${topic}`);
      return { ok: true, topic };
    } else {
      const body = await res.text().catch(() => "");
      console.error(`[ntfy] ✗ Push failed for ${topic} (HTTP ${res.status}): ${body}`);
      return { ok: false, topic, status: res.status, error: body };
    }
  } catch (err) {
    console.error(`[ntfy] ✗ Error pushing to ntfy.sh/${topic}:`, err.message);
    return { ok: false, topic, error: err.message };
  }
}

/**
 * Publishes order WhatsApp job to the free ntfy.sh relay topic (0 Neon DB compute hours)
 * and/or sends directly if in-process WhatsApp bot is active.
 */
async function dispatchWhatsAppConfirmation(order) {
  try {
    const normalizedPhone = normalizeWhatsAppPhone(order?.phone);
    if (!normalizedPhone || normalizedPhone.length < 10) {
      return { ok: false, reason: "invalid_phone" };
    }

    const messageText = buildOrderWhatsAppMessage(order);

    // 1. If the Baileys bot is running in the same Node process, send directly
    if (typeof global.__staticWhatsAppSend === "function") {
      try {
        await global.__staticWhatsAppSend({
          orderId: String(order.id),
          phone: normalizedPhone,
          customerName: order.customerName || "Customer",
          text: messageText,
        });
      } catch (e) {
        console.error("[whatsapp-direct] error:", e.message);
      }
    }

    // 2. Push JSON job to free ntfy.sh relay topic so the local WhatsApp bot receives
    //    Vercel storefront orders in < 1s with ZERO Neon DB queries
    const relayTopic = getWhatsAppRelayTopic();
    const relayPayload = {
      type: "static_whatsapp_order",
      orderId: String(order.id),
      phone: normalizedPhone,
      rawPhone: String(order.phone || ""),
      customerName: String(order.customerName || "Customer"),
      text: messageText,
      createdAt: order.createdAt || new Date().toISOString(),
    };

    const res = await fetch("https://ntfy.sh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: relayTopic,
        title: `WA_ORDER_${order.id}`,
        message: JSON.stringify(relayPayload),
        priority: 3,
      }),
      signal: AbortSignal.timeout(4000),
    });

    return { ok: res.ok, phone: normalizedPhone, relayTopic };
  } catch (err) {
    console.error("[whatsapp-relay] error:", err.message);
    return { ok: false, error: err.message };
  }
}

async function notifyNewOrder(order) {
  if (!order) return { ok: false, reason: "no order" };
  const topics = getTopics();

  const tasks = [
    ...topics.map((t) => sendNtfyMessage(t, order)),
    dispatchWhatsAppConfirmation(order),
  ];

  const results = await Promise.allSettled(tasks);

  return {
    ok: true,
    topics,
    results: results.map((r) => (r.status === "fulfilled" ? r.value : { ok: false, error: r.reason?.message })),
  };
}

module.exports = {
  notifyNewOrder,
  getTopics,
  getWhatsAppRelayTopic,
  normalizeWhatsAppPhone,
  buildOrderWhatsAppMessage,
  dispatchWhatsAppConfirmation,
};
