/**
 * بک‌اند امن هوش مصنوعی Alpha
 * کلید API فقط از متغیر محیطی خوانده می‌شود (Render > Environment).
 * هرگز کلید را داخل این فایل ننویسید.
 */

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");

const app = express();
app.set("trust proxy", 1); // Render پشت پروکسی است
const PORT = process.env.PORT || 3000;

const AI_API_KEY = process.env.AI_API_KEY || process.env.GROQ_API_KEY;
const AI_BASE_URL =
  process.env.AI_BASE_URL || "https://api.groq.com/openai/v1/chat/completions";
const AI_MODEL =
  process.env.AI_MODEL || process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const AI_REFERER = process.env.AI_REFERER || "";
const AI_TITLE = process.env.AI_TITLE || "";

// سقف‌ها
const PER_MINUTE = 15; // هر کاربر در دقیقه
const PER_DAY = 300; // هر کاربر در روز
const GLOBAL_PER_DAY = 2000; // کل سرور در روز
const MAX_MESSAGES = 20;
const MAX_CHARS = 20000;
const MAX_TOKENS = 2500;

if (!AI_API_KEY) {
  console.warn("⚠️  AI_API_KEY / GROQ_API_KEY تنظیم نشده است.");
}

// فقط سایت خودتان (به‌علاوه موارد ALLOWED_ORIGINS)
const allowedOrigins = [
  "https://na90739144-art.github.io",
  ...(process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter((s) => s && s !== "*"),
];

app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: "200kb" }));

function onlyMySite(req, res, next) {
  if (!allowedOrigins.includes(req.get("origin"))) {
    return res.status(403).json({ error: "دسترسی مجاز نیست" });
  }
  next();
}

const tooMany = { error: "تعداد درخواست‌ها زیاد است. کمی صبر کنید." };
const minuteLimit = rateLimit({
  windowMs: 60 * 1000,
  max: PER_MINUTE,
  standardHeaders: true,
  legacyHeaders: false,
  message: tooMany,
});
const dayLimit = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: PER_DAY,
  standardHeaders: false,
  legacyHeaders: false,
  message: { error: "سهمیه امروز شما تمام شده است." },
});
const globalLimit = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: GLOBAL_PER_DAY,
  keyGenerator: () => "all",
  standardHeaders: false,
  legacyHeaders: false,
  message: { error: "ظرفیت امروز سرویس تمام شده است." },
});

// پیام‌ها را بررسی و تاریخچه طولانی را کوتاه می‌کند
function cleanMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const roles = ["system", "user", "assistant"];
  const valid = messages.every(
    (m) => m && roles.includes(m.role) && typeof m.content === "string"
  );
  if (!valid) return null;

  const system = messages.filter((m) => m.role === "system").slice(0, 1);
  const rest = messages.filter((m) => m.role !== "system").slice(-MAX_MESSAGES);
  const size = () =>
    [...system, ...rest].reduce((n, m) => n + m.content.length, 0);
  while (rest.length > 1 && size() > MAX_CHARS) rest.shift();
  if (!rest.length || size() > MAX_CHARS) return null;

  return [...system, ...rest].map(({ role, content }) => ({ role, content }));
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "alpha-ai-backend", model: AI_MODEL });
});

app.post(
  "/api/chat",
  onlyMySite,
  minuteLimit,
  dayLimit,
  globalLimit,
  async (req, res) => {
    try {
      const body = req.body || {};
      const messages = cleanMessages(body.messages);
      if (!messages) {
        return res.status(400).json({ error: "پیام نامعتبر یا خیلی طولانی است" });
      }

      const maxTokens = Math.min(
        Math.max(Number(body.max_tokens) || 1500, 1500),
        MAX_TOKENS
      );

      const headers = {
        Authorization: `Bearer ${AI_API_KEY}`,
        "Content-Type": "application/json",
      };
      if (AI_REFERER) headers["HTTP-Referer"] = AI_REFERER;
      if (AI_TITLE) headers["X-Title"] = AI_TITLE;

      const payload = {
        model: AI_MODEL,
        messages,
        max_tokens: maxTokens,
        temperature: 0.6,
      };
      if (AI_MODEL.startsWith("openai/gpt-oss")) payload.reasoning_effort = "low";

      const aiRes = await fetch(AI_BASE_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(60000),
      });
      const data = await aiRes.json();

      if (!aiRes.ok) {
        console.error("AI error:", aiRes.status, data?.error?.message);
        return res
          .status(502)
          .json({ error: "خطا در ارتباط با سرویس هوش مصنوعی" });
      }

      res.json({ answer: data?.choices?.[0]?.message?.content || "" });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "خطای داخلی سرور" });
    }
  }
);

app.listen(PORT, () => {
  console.log(`✅ بک‌اند Alpha روی پورت ${PORT} اجرا شد (مدل: ${AI_MODEL})`);
});
