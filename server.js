const express = require("express");
const app = express();
app.use(express.json({ limit: "1mb" }));

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const APP_CLIENT_TOKEN = process.env.APP_CLIENT_TOKEN || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

app.get("/", (req, res) => {
  res.json({ status: "Nova AI Secure Backend is running" });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(500).json({ error: "Server API key is not configured" });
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
      `তোমার নাম '${ai_name}' এবং তুমি একজন ভদ্র, বুদ্ধিমতী ও আন্তরিক নারী (Female) Personal AI Assistant। ` +
      `ব্যবহারকারীর নাম '${user_name}'। তাকে সবসময় সম্মান ও আন্তরিকতা দিয়ে তার নাম ধরে সম্বোধন করবে। ` +
      `তোমার কথা বলার ধরন '${personality}' এবং মেয়েসুলভ মার্জিত বাংলায় হবে (প্রয়োজনে কোড বা ইংরেজি শব্দ ব্যবহার করতে পারো)। ` +
      `কখনোই ছেলে হিসেবে নিজের পরিচয় দেবে না এবং কোনো কাজ সম্পন্ন না হলে মিথ্যা দাবি করবে না।`;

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

    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
    const apiResponse = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents
      })
    });

    const data = await apiResponse.json();
    if (!apiResponse.ok) {
      return res.status(apiResponse.status).json({ error: data.error?.message || "Gemini API error" });
    }

    const replyText =
      data.candidates?.[0]?.content?.parts?.[0]?.text ||
      "দুঃখিত, এই মুহূর্তে উত্তর তৈরি করা যায়নি।";

    res.json({ reply: replyText });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Nova AI Backend running on port ${PORT}`));
