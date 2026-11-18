/**
 * STATIC — 100% Free Automated WhatsApp Order Confirmation Bot
 *
 * - Links to your existing WhatsApp Business phone app via QR Code (Linked Devices).
 * - Listens to ntfy.sh order relay stream (ZERO Neon DB compute hours, ZERO Vercel function calls).
 * - Automatically messages the customer's phone number when an order is placed.
 */

require("dotenv").config();
const fs = require("fs");
const path = require("path");
const qrcode = require("qrcode-terminal");
const pino = require("pino");
const {
  getWhatsAppRelayTopic,
  normalizeWhatsAppPhone,
  buildOrderWhatsAppMessage,
} = require("./lib/notifications");

const AUTH_ROOT = path.join(__dirname, "whatsapp-auth");
const SESSION_DIR = path.join(AUTH_ROOT, "session");
const SENT_LOG_FILE = path.join(AUTH_ROOT, "sent-orders.json");

if (!fs.existsSync(SESSION_DIR)) {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
}

function loadSentOrders() {
  try {
    if (fs.existsSync(SENT_LOG_FILE)) {
      const data = JSON.parse(fs.readFileSync(SENT_LOG_FILE, "utf8"));
      if (Array.isArray(data)) return new Set(data.map(String));
    }
  } catch {}
  return new Set();
}

function markOrderSent(sentSet, orderId) {
  if (!orderId) return;
  sentSet.add(String(orderId));
  try {
    const arr = Array.from(sentSet).slice(-2000);
    fs.writeFileSync(SENT_LOG_FILE, JSON.stringify(arr, null, 2), "utf8");
  } catch (err) {
    console.error("[WhatsApp] Could not save sent-orders log:", err.message);
  }
}

let activeSock = null;
let isConnected = false;
const pendingQueue = [];
const sentOrders = loadSentOrders();

async function sendOrderConfirmationJob(job) {
  const orderId = String(job.orderId || "");
  if (orderId && sentOrders.has(orderId) && !job.force) {
    return { ok: true, skipped: true, reason: "already_sent" };
  }

  const normalizedPhone = normalizeWhatsAppPhone(job.phone || job.rawPhone);
  if (!normalizedPhone || normalizedPhone.length < 10) {
    console.warn(`[WhatsApp] Skipping order #${orderId}: invalid phone "${job.phone}"`);
    return { ok: false, reason: "invalid_phone" };
  }

  if (!activeSock || !isConnected) {
    console.log(`[WhatsApp] Queued order #${orderId} for +${normalizedPhone} (waiting for WhatsApp connection...)`);
    pendingQueue.push(job);
    return { ok: true, queued: true };
  }

  try {
    let targetJid = `${normalizedPhone}@s.whatsapp.net`;
    try {
      const [result] = await activeSock.onWhatsApp(normalizedPhone);
      if (result && result.exists && result.jid) {
        targetJid = result.jid;
      }
    } catch {}

    const messageText = job.text || buildOrderWhatsAppMessage(job);
    await activeSock.sendMessage(targetJid, { text: messageText });

    if (orderId && !job.force) {
      markOrderSent(sentOrders, orderId);
    }
    console.log(`[WhatsApp] ✓ Sent order confirmation #${orderId} → +${normalizedPhone} (${job.customerName || "Customer"})`);
    return { ok: true, jid: targetJid };
  } catch (err) {
    console.error(`[WhatsApp] ✗ Failed sending order #${orderId} to +${normalizedPhone}:`, err.message);
    return { ok: false, error: err.message };
  }
}

async function flushPendingQueue() {
  while (isConnected && activeSock && pendingQueue.length > 0) {
    const job = pendingQueue.shift();
    await sendOrderConfirmationJob(job);
  }
}

// Register global hook so local orders in the same process send immediately
global.__staticWhatsAppSend = sendOrderConfirmationJob;

/**
 * Connects to ntfy.sh JSON stream (0 Neon DB compute hours, 0 Vercel invocations)
 */
async function startNtfyOrderListener() {
  const topic = getWhatsAppRelayTopic();
  const streamUrl = `https://ntfy.sh/${encodeURIComponent(topic)}/json?since=12h`;
  console.log(`[WhatsApp] Listening for live orders on relay topic: ${topic} (0 DB compute used)`);

  while (true) {
    try {
      const res = await fetch(streamUrl, {
        headers: { Accept: "application/x-ndjson" },
      });

      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx;
        while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          if (!line) continue;

          try {
            const evt = JSON.parse(line);
            if (evt.event === "message" && evt.message) {
              const payload = JSON.parse(evt.message);
              if (payload && payload.type === "static_whatsapp_order") {
                await sendOrderConfirmationJob(payload);
              }
            }
          } catch {}
        }
      }
    } catch (err) {
      console.warn(`[WhatsApp] Relay stream reconnecting in 5s (${err.message})...`);
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

let listenerStarted = false;

async function startWhatsAppBot() {
  const baileys = await import("@whiskeysockets/baileys");
  const makeWASocket = baileys.makeWASocket || baileys.default;
  const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;

  const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);

  let version;
  try {
    const vInfo = await fetchLatestBaileysVersion();
    version = vInfo.version;
  } catch {}

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: ["STATIC Orders", "Chrome", "1.0.0"],
    syncFullHistory: false,
  });

  activeSock = sock;
  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log("\n========================================================");
      console.log("  SCAN THIS QR CODE WITH YOUR WHATSAPP BUSINESS PHONE:");
      console.log("  (WhatsApp Business → Linked Devices → Link a Device)");
      console.log("========================================================\n");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "open") {
      isConnected = true;
      const myUser = sock.user?.id ? sock.user.id.split(":")[0] : "Connected";
      console.log(`\n[WhatsApp] ✓ Connected to WhatsApp Business (+${myUser})!`);
      console.log("[WhatsApp] Ready to automatically send order confirmations.\n");

      await flushPendingQueue();

      // Check if user ran with --test <phone>
      const testIdx = process.argv.indexOf("--test");
      if (testIdx !== -1 && process.argv[testIdx + 1]) {
        const testPhone = process.argv[testIdx + 1];
        console.log(`[WhatsApp] Sending test order message to ${testPhone}...`);
        const sampleMsg = buildOrderWhatsAppMessage({
          id: "1001",
          customerName: "Test Customer",
          phone: testPhone,
          address: "Cairo, Nasr City",
          shippingPrice: 50,
          discount: 0,
          items: [{ name: "Classic Sticker Pack", qty: 2, price: 65 }],
        });
        await sendOrderConfirmationJob({
          orderId: "TEST-" + Date.now(),
          phone: testPhone,
          customerName: "Test Customer",
          text: sampleMsg,
          force: true,
        });
      }

      if (!listenerStarted) {
        listenerStarted = true;
        startNtfyOrderListener();
      }
    }

    if (connection === "close") {
      isConnected = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      if (statusCode === DisconnectReason.loggedOut) {
        console.log("[WhatsApp] Session logged out from phone. Clearing saved session so you can scan a fresh QR...");
        try {
          fs.rmSync(SESSION_DIR, { recursive: true, force: true });
          fs.mkdirSync(SESSION_DIR, { recursive: true });
        } catch {}
        setTimeout(startWhatsAppBot, 2000);
      } else if (shouldReconnect) {
        setTimeout(startWhatsAppBot, 3000);
      }
    }
  });

  return sock;
}

if (require.main === module) {
  console.log("Starting STATIC Free WhatsApp Order Bot...");
  startWhatsAppBot().catch((err) => {
    console.error("[WhatsApp] Startup error:", err);
  });
}

module.exports = { startWhatsAppBot, sendOrderConfirmationJob };
