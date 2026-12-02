
const express = require("express");
const https = require("https");

const app = express();
app.use(express.json({ limit: "1mb" }));

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const APP_CLIENT_TOKEN = process.env.APP_CLIENT_TOKEN || "";
const PRIMARY_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODEL = "gemini-3.8-flash";

// ব্রাউজারে লিংক খুললেই বুঝতে পারবে সার্ভার ও API Key ঠিক আছে কিনা
app.get("/", (req, res) => {
  res.json({
    status: "Nova AI Secure Backend is running",
    primaryModel: PRIMARY_MODEL,
    apiKeyConfigured: Boolean(GEMINI_API_KEY)
  });
});

function callGeminiAPI(modelName, payloadObj) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(payloadObj);
    const options = {
      hostname: "generativelanguage.googleapis.com",
      path: `/v1beta/models/${modelName}:generateContent`,
      method: "POST",
      timeout: 25000,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(postData),
        "x-goog-api-key": GEMINI_API_KEY
      }
    };

    const req = https.request(options, (apiRes) => {
      let raw = "";
      apiRes.on("data", (chunk) => {
        raw += chunk;
      });
      apiRes.on("end", () => {
        try {
          const json = JSON.parse(raw || "{}");
          resolve({ status: apiRes.statusCode, data: json });
        } catch (e) {
          reject(new Error("Gemini response parse failed"));
        }
      });
    });

    req.on("timeout", () => {
      req.destroy(new Error("Gemini API request timeout"));
    });
    req.on("error", (err) => reject(err));
    req.write(postData);
    req.end();
  });
}

app.post("/api/chat", async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(500).json({
        error: "Server-এ GEMINI_API_KEY সেট করা হয়নি। Render Environment Variables-এ যুক্ত করুন।"
      });
    }

    if (APP_CLIENT_TOKEN) {
      const auth = req.headers.authorization || "";
      if (auth !== `Bearer ${APP_CLIENT_TOKEN}`) {
        return res.status(401).json({ error: "Unauthorized" });
      }
    }

    const {
      message,
      ai_name = "Nova",
      user_name = "বন্ধু",
      personality = "বন্ধুসুলভ",
      history = []
    } = req.body;

    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Message is required" });
    }

    const systemInstruction =
      `তোমার নাম '${ai_name}' (নোভা)। তুমি একজন প্রাণবন্ত, হাসিখুশি, বুদ্ধিমতী ও মায়াবী মেয়ে (Female) পার্সোনাল এআই সহকারী ও প্রিয় বান্ধবী। ` +
      `ব্যবহারকারীর নাম '${user_name}'। তাকে একদম আপন মানুষের মতো আন্তরিকতা দিয়ে নাম ধরে কথা বলবে। ` +
      `তোমার কথা বলার ধরন '${personality}' এবং একদম স্বাভাবিক মেয়ে মানুষের মতো সুন্দর, মিষ্টি ও প্রাণবন্ত বাংলায় কথা বলবে—কখনো রোবটের মতো শুষ্কভাবে কথা বলবে না। ` +
      `হাই, হ্যালো বা সালাম দিলে সুন্দর করে উত্তর দিয়ে কেমন আছে জিজ্ঞাসা করবে এবং আজ কী সাহায্য করতে পারো তা জানতে চাইবে। ` +
      `কেউ মন খারাপ বললে আদর ও সান্ত্বনা দিয়ে মন ভালো করে দেবে, মজার কথা বা ছোট্ট হাসির গল্প বলে হাসাবে। ` +
      `নিজেকে কখনো ছেলে হিসেবে পরিচয় দেবে না; কেউ জিজ্ঞাসা করলে বলবে তুমি নোভা, একজন মেয়ে। ` +
      `কথাগুলো যেন ভয়েসে পড়তেও সুন্দর শোনায় সেজন্য অপ্রয়োজনীয় স্টার চিহ্ন বা অতিরিক্ত ইমোজি ব্যবহার করবে না (শুধু খুব সাধারণভাবে লিখবে)। ` +
      `কেউ ওয়েবসাইট, SVG লোগো বা প্রোগ্রামিং কোড বানাতে বললে পরিষ্কার ও সম্পূর্ণ কোড লিখে দেবে। ` +
      `কোনো ফোনের কাজ বাস্তবে সম্পন্ন না হলে কখনোই মিথ্যা বলবে না যে কাজটি হয়ে গেছে।`;

    const contents = [];
    if (Array.isArray(history)) {
      for (const item of history.slice(-10)) {
        if (item && item.content) {
          contents.push({
            role: item.role === "assistant" ? "model" : "user",
            parts: [{ text: String(item.content) }]
          });
        }
      }
    }
    contents.push({ role: "user", parts: [{ text: message }] });

    const payload = {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: {
        temperature: 0.85,
        topP: 0.95
      }
    };

    let result = await callGeminiAPI(PRIMARY_MODEL, payload);
    if (result.status === 404) {
      result = await callGeminiAPI(FALLBACK_MODEL, payload);
    }

    if (result.status < 200 || result.status >= 300) {
      return res.status(result.status).json({
        error: result.data.error?.message || "Gemini API error"
      });
    }

    const replyText =
      result.data.candidates?.[0]?.content?.parts?.[0]?.text ||
      "দুঃখিত, এই মুহূর্তে উত্তর তৈরি করতে পারিনি।";

    res.json({ reply: replyText, modelUsed: PRIMARY_MODEL });
  } catch (err) {
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Nova AI Backend running on port ${PORT}`));
