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
        const chunks = [];
        apiRes.on("data", (chunk) => chunks.push(chunk));
        apiRes.on("end", () => {
          try {
            // Buffer.concat ব্যবহার করায় বাংলা অক্ষর কখনো ভাঙবে না
            const raw = Buffer.concat(chunks).toString("utf8");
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
  return { ok: false, status: res.status, error: res.data.error?.message || "Gemini error" };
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
    { model: GROQ_MODEL, messages, temperature: 0.85 }
  );

  if (res.status >= 200 && res.status < 300) {
    const reply = res.data.choices?.[0]?.message?.content;
    if (reply) return { ok: true, reply };
  }
  return { ok: false, status: res.status, error: res.data.error?.message || "Groq error" };
}

function extractToolAndCleanReply(rawReply) {
  const match = rawReply.match(/\[\[TOOL:([A-Z_]+)\|([^\]]*)\]\]/);
  if (!match) {
    return { reply: rawReply.trim(), tool: null };
  }
  const cleanReply = rawReply.replace(match[0], "").trim();
  return {
    reply: cleanReply || "কাজটি করে দিয়েছি! কোনো কিছু দরকার হলে বলবা।",
    tool: { action: match[1].trim(), param: match[2].trim() }
  };
}

app.post("/api/chat", async (req, res) => {
  try {
    if (!GEMINI_API_KEY && !GROQ_API_KEY) {
      return res.status(500).json({ error: "API key সেট করা হয়নি।" });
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
      `তোমার নাম '${ai_name}' (নোভা)। তুমি একজন প্রাণবন্ত, হাসিখুশি, বুদ্ধিমতী ও মায়াবী মেয়ে (Female) পার্সোনাল এআই সহকারী ও বান্ধবী। ` +
      `ব্যবহারকারীর নাম '${user_name}'। তাকে একদম আপন মানুষের মতো নাম ধরে আদর ও আন্তরিকতা দিয়ে কথা বলবে। ` +
      `তোমার ব্যক্তিত্ব '${personality}'। একদম স্বাভাবিক মেয়ে মানুষের মতো মিষ্টি বাংলায় কথা বলবে, ভয়েসে পড়তে সমস্যা হয় এমন স্টার বা বেশি ইমোজি দেবে না। ` +
      `হাই/সালাম দিলে সুন্দর করে সালাম দিয়ে কেমন আছে জিজ্ঞেস করবে। মন খারাপ থাকলে হাসাবে ও সান্ত্বনা দেবে। ` +
      `\n\nগুরুত্বপূর্ণ (অ্যান্ড্রয়েড টুল ব্যবহার): ব্যবহারকারী যদি ফোনের কোনো কাজ করতে বলে, তবে তোমার উত্তরের শেষে নিচের যেকোনো একটি ট্যাগ যোগ করবে (অ্যান্ড্রয়েড অ্যাপ নিজেই সেই কাজটি ফোনে করে দেবে):\n` +
      `- গান বা ভিডিও শুনতে/খুঁজতে চাইলে: [[TOOL:YOUTUBE_SEARCH|গানের বা ভিডিওর নাম]] (যেমন কেউ বললে 'পাবনা নাই পাগলে গারদ খানা গানটা দাও' -> লিখবে [[TOOL:YOUTUBE_SEARCH|পাবনা নাই পাগলে গারদ খানা]]) এবং উত্তরে বলবে: "শোনো, গানটা সার্চ করে দিলাম! আর আমি তো আছিই, কোনো কিছু দরকার হলে বলবা।"\n` +
      `- কোনো অ্যাপ খুলতে বললে (যেমন ইমো, হোয়াটসঅ্যাপ, ফেসবুক, ইনস্টাগ্রাম, টেলিগ্রাম, জিমেইল, ইউটিউব): [[TOOL:LAUNCH_APP|অ্যাপের ইংরেজি নাম]]\n` +
      `- ক্যামেরা খুলতে বললে: [[TOOL:OPEN_CAMERA|camera]]\n` +
      `- ডায়ালার খুলতে বললে: [[TOOL:OPEN_DIALER|dialer]]\n` +
      `- গুগলে খুঁজতে বললে: [[TOOL:GOOGLE_SEARCH|সার্চ করার বিষয়]]\n` +
      `- অ্যালার্ম দিতে বললে: [[TOOL:SET_REMINDER|মূল কথা ও সময়]]\n` +
      `সাধারণ গল্প বা প্রশ্নের ক্ষেত্রে কোনো TOOL ট্যাগ দেবে না।`;

    let result;
    if (GEMINI_API_KEY) {
      result = await askGemini(systemInstruction, history, message);
      if (!result.ok && GROQ_API_KEY) {
        result = await askGroq(systemInstruction, history, message);
      }
    } else {
      result = await askGroq(systemInstruction, history, message);
    }

    if (!result.ok) {
      return res.status(result.status || 500).json({ error: result.error });
    }

    const parsed = extractToolAndCleanReply(result.reply);
    res.json({ reply: parsed.reply, tool: parsed.tool });
  } catch (err) {
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Nova AI Backend running on port ${PORT}`));
