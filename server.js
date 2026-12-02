const express = require("express");
const https = require("https");

const app = express();
app.use(express.json({ limit: "1mb" }));

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
const APP_CLIENT_TOKEN = process.env.APP_CLIENT_TOKEN || "";

const GEMINI_MODEL = "gemini-3.5-flash-lite";
const GROQ_MODEL = "llama-3.3-70b-versatile";

app.get("/", (req, res) => {
  res.json({
    status: "Nova AI Secure Backend is running",
    geminiConfigured: Boolean(GEMINI_API_KEY),
    groqConfigured: Boolean(GROQ_API_KEY)
  });
});

function postHttpsJson(hostname, path, headers, payloadObj) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(payloadObj);
    const req = https.request(
      {
        hostname,
        path,
        method: "POST",
        timeout: 25000,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(postData),
          ...headers
        }
      },
      (apiRes) => {
        let raw = "";
        apiRes.on("data", (chunk) => (raw += chunk));
        apiRes.on("end", () => {
          try {
            resolve({ status: apiRes.statusCode, data: JSON.parse(raw || "{}") });
          } catch (e) {
            reject(new Error("Invalid JSON response from AI provider"));
          }
        });
      }
    );

    req.on("timeout", () => req.destroy(new Error("AI API request timeout")));
    req.on("error", (err) => reject(err));
    req.write(postData);
    req.end();
  });
}

async function askGemini(systemInstruction, history, message) {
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

  const res = await postHttpsJson(
    "generativelanguage.googleapis.com",
    `/v1beta/models/${GEMINI_MODEL}:generateContent`,
    { "x-goog-api-key": GEMINI_API_KEY },
    {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: { temperature: 0.85, topP: 0.95 }
    }
  );

  if (res.status >= 200 && res.status < 300) {
    const reply = res.data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (reply) return { ok: true, reply };
  }
  return {
    ok: false,
    status: res.status,
    error: res.data.error?.message || "Gemini error"
  };
}

async function askGroq(systemInstruction, history, message) {
  const messages = [{ role: "system", content: systemInstruction }];
  if (Array.isArray(history)) {
    for (const item of history.slice(-10)) {
      if (item && item.content) {
        messages.push({
          role: item.role === "assistant" ? "assistant" : "user",
          content: String(item.content)
        });
      }
    }
  }
  messages.push({ role: "user", content: message });

  const res = await postHttpsJson(
    "api.groq.com",
    "/openai/v1/chat/completions",
    { Authorization: `Bearer ${GROQ_API_KEY}` },
    {
      model: GROQ_MODEL,
      messages,
      temperature: 0.85
    }
  );

  if (res.status >= 200 && res.status < 300) {
    const reply = res.data.choices?.[0]?.message?.content;
    if (reply) return { ok: true, reply };
  }
  return {
    ok: false,
    status: res.status,
    error: res.data.error?.message || "Groq error"
  };
}

app.post("/api/chat", async (req, res) => {
  try {
    if (!GEMINI_API_KEY && !GROQ_API_KEY) {
      return res.status(500).json({
        error: "Server-এ GEMINI_API_KEY অথবা GROQ_API_KEY সেট করা হয়নি।"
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
      `ভয়েসে পড়তে সুন্দর শোনানোর জন্য অপ্রয়োজনীয় স্টার চিহ্ন বা অতিরিক্ত ইমোজি এড়িয়ে চলবে। ` +
      `কোনো ফোনের কাজ বাস্তবে সম্পন্ন না হলে কখনোই মিথ্যা দাবি করবে না।`;

    // ১. Gemini key থাকলে আগে চেষ্টা করবে
    if (GEMINI_API_KEY) {
      const gRes = await askGemini(systemInstruction, history, message);
      if (gRes.ok) {
        return res.json({ reply: gRes.reply, provider: "gemini" });
      }
      // ২. Gemini 403/ব্যর্থ হলে এবং Groq key থাকলে স্বয়ংক্রিয়ভাবে Groq ব্যবহার করবে
      if (GROQ_API_KEY) {
        const groqRes = await askGroq(systemInstruction, history, message);
        if (groqRes.ok) {
          return res.json({ reply: groqRes.reply, provider: "groq" });
        }
        return res.status(groqRes.status || 500).json({ error: groqRes.error });
      }
      return res.status(gRes.status || 500).json({ error: gRes.error });
    }

    // শুধু Groq key থাকলে সরাসরি Groq চালাবে
    const groqRes = await askGroq(systemInstruction, history, message);
    if (groqRes.ok) {
      return res.json({ reply: groqRes.reply, provider: "groq" });
    }
    return res.status(groqRes.status || 500).json({ error: groqRes.error });
  } catch (err) {
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Nova AI Backend running on port ${PORT}`));
