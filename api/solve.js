// SnapSolve backend — proxies Gemini so users don't need their own API key.
//
// Set GEMINI_API_KEY in Vercel > Project > Settings > Environment Variables.
// Use a key with NO billing account attached. That makes overspending
// structurally impossible: the worst case is a 429 until the quota resets.

const ALLOWED_EXTENSION_IDS = [
  "dgjmpooifhfhfakmoipdnppnfojkfikf", // published store version
  "geggddopffbjkiniicebeajkppkigibo", // dev copy
  "lffgapkdgbmfikeginkjkkdamhlkdcje"  // dev copy
];

const DAILY_LIMIT_PER_INSTALL = 20;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // ~4MB of base64

const PROMPT =
  "Look at this screenshot. Find any math equations or problems and solve them. " +
  "Show your work clearly. Use LaTeX for math expressions with $ for inline and $$ for block equations. " +
  "Do not use LaTeX array or matrix environments. Do not use \\begin or \\end commands. " +
  "If there are no math problems, say so.";

// ── Rate limiting ───────────────────────────────────────────────────────────
// In-memory counters. These live on a warm serverless instance and reset when
// it recycles, so this is a speed bump, not a vault. It's enough to stop casual
// abuse at small scale. The real hard stop is Gemini's own free-tier cap.
// To make it durable, swap this for Upstash Redis (free tier) — see README.
const counters = new Map();

function utcDay() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

function checkRate(installId) {
  const key = `${installId}:${utcDay()}`;

  // opportunistic cleanup of yesterday's keys
  if (counters.size > 5000) {
    const today = utcDay();
    for (const k of counters.keys()) {
      if (!k.endsWith(today)) counters.delete(k);
    }
  }

  const used = counters.get(key) || 0;
  if (used >= DAILY_LIMIT_PER_INSTALL) {
    return { ok: false, used, remaining: 0 };
  }
  counters.set(key, used + 1);
  return { ok: true, used: used + 1, remaining: DAILY_LIMIT_PER_INSTALL - used - 1 };
}

// ── Handler ─────────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  const origin = req.headers.origin || "";
  const isAllowedOrigin = ALLOWED_EXTENSION_IDS.some(
    (id) => origin === `chrome-extension://${id}`
  );

  if (isAllowedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Max-Age", "86400");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "method_not_allowed" });
  }

  if (!isAllowedOrigin) {
    return res.status(403).json({
      error: "forbidden",
      message: "This endpoint only serves the SnapSolve extension."
    });
  }

  const { image, installId } = req.body || {};

  if (!installId || typeof installId !== "string" || installId.length > 100) {
    return res.status(400).json({ error: "bad_request", message: "Missing install id." });
  }

  if (!image || typeof image !== "string") {
    return res.status(400).json({ error: "bad_request", message: "Missing image." });
  }

  if (image.length > MAX_IMAGE_BYTES) {
    return res.status(413).json({
      error: "image_too_large",
      message: "That selection is too large. Try selecting a smaller area."
    });
  }

  const rate = checkRate(installId);
  if (!rate.ok) {
    return res.status(429).json({
      error: "daily_limit",
      message:
        `You've used your ${DAILY_LIMIT_PER_INSTALL} free solves for today. ` +
        `Resets at 8 PM ET. For unlimited solves, add your own free Gemini key in Settings.`
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "server_misconfigured",
      message: "SnapSolve is having a problem. Try again later."
    });
  }

  try {
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { inline_data: { mime_type: "image/png", data: image } },
                { text: PROMPT }
              ]
            }
          ]
        })
      }
    );

    const data = await geminiRes.json();

    if (!data.candidates || !data.candidates[0]) {
      // Surface the real upstream error in Vercel logs for debugging
      console.error("Gemini rejected request:", JSON.stringify({
        httpStatus: geminiRes.status,
        error: data.error,
        promptFeedback: data.promptFeedback,
        finishReason: data.candidates?.[0]?.finishReason,
        imageBytes: image.length
      }));

      const code = data.error?.code;
      if (code === 429) {
        return res.status(429).json({
          error: "shared_quota",
          message:
            "SnapSolve's shared daily limit is used up. Add your own free Gemini key in Settings for unlimited solves, or try again tomorrow."
        });
      }
      if (code === 503) {
        return res.status(503).json({
          error: "overloaded",
          message: "The AI is busy right now. Try again in a minute."
        });
      }
      return res.status(502).json({
        error: "upstream_error",
        message: "Couldn't read that one. Try selecting the problem again.",
        debug: data.error?.message || data.promptFeedback || "no error field returned"
      });
    }

    const text = data.candidates[0].content.parts[0].text;

    return res.status(200).json({
      result: text,
      remaining: rate.remaining
    });
  } catch (err) {
    return res.status(500).json({
      error: "server_error",
      message: "Something went wrong. Try again in a moment."
    });
  }
}
