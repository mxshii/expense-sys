// Load .env for local development (ignored on Vercel — it uses its own env vars)
require("dotenv").config();

const app = require("./api/index");

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on http://localhost:${PORT}`);
  if (process.env.DISABLE_WHATSAPP_BOT !== "1") {
    const { startWhatsAppBot } = require("./whatsapp-bot");
    startWhatsAppBot().catch((err) => {
      console.error("[WhatsApp] Bot error:", err.message);
    });
  }
});
