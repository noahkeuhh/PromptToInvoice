import express from "express";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import { requireAuth } from "../middleware/requireAuth.js";

dotenv.config();

const aiInvoiceRouter = express.Router();

aiInvoiceRouter.use(requireAuth);

const API_KEY = process.env.GEMINI_API_KEY;

if (!API_KEY) {
  console.warn("No Gemini API key found in .env");
}

const ai = new GoogleGenAI({ apiKey: API_KEY });

// Use only valid/current model names you want to try
const MODEL_CANDIDATES = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-pro",
];

function buildInvoicePrompt(promptText) {
  const invoiceTemplate = {
    invoiceNumber: "",
    issueDate: new Date().toISOString().slice(0, 10),
    dueDate: "",
    currency: "USD",
    fromBusinessName: "",
    fromEmail: "",
    fromAddress: "",
    fromPhone: "",
    fromTaxId: "",
    client: {
      name: "",
      email: "",
      address: "",
      phone: "",
    },
    items: [
      {
        id: "1",
        description: "",
        qty: 1,
        unitPrice: 0,
      },
    ],
    taxPercent: null,
    notes: "",
  };

  return `
You are an invoice generation assistant.

Task:
- Analyze the user's input text.
- Produce a valid JSON object only.
- Do not return markdown.
- Do not return code fences.
- Do not return explanations.
- The JSON must include all fields from the schema below, even if empty.
- Leave invoiceNumber as "" unless the user explicitly specifies an invoice number.
- currency must be "EUR" if euros (€/EUR) are mentioned, otherwise "USD".
- Dates must be in YYYY-MM-DD format (or "" for dueDate if unspecified).
- qty and unitPrice must be numbers.
- Set taxPercent to a number only if the user explicitly mentions a tax/VAT/sales-tax percentage; otherwise set taxPercent to null.
- Always include at least one line item in items with a clear non-empty description when billable work is described.

Schema:
${JSON.stringify(invoiceTemplate, null, 2)}

User input:
${promptText}

Return JSON only.
`;
}

function extractTextFromResponse(response) {
  if (!response) return null;

  if (typeof response.text === "string" && response.text.trim()) {
    return response.text.trim();
  }

  if (Array.isArray(response.candidates)) {
    for (const candidate of response.candidates) {
      const parts = candidate?.content?.parts;
      if (Array.isArray(parts)) {
        const joined = parts
          .map((p) => (typeof p?.text === "string" ? p.text : ""))
          .filter(Boolean)
          .join("\n")
          .trim();

        if (joined) return joined;
      }
    }
  }

  try {
    return JSON.stringify(response);
  } catch {
    return String(response);
  }
}

function classifyGeminiError(err) {
  const raw =
    err?.message ||
    err?.error?.message ||
    err?.response?.data?.error?.message ||
    JSON.stringify(err);

  const text = String(raw);

  if (
    text.includes("reported as leaked") ||
    text.includes("PERMISSION_DENIED")
  ) {
    return {
      type: "LEAKED_KEY",
      message:
        "Your Gemini API key was reported as leaked or is blocked. Create a new API key and replace the old one in .env.",
    };
  }

  if (
    text.includes("RESOURCE_EXHAUSTED") ||
    text.includes("quota") ||
    text.includes("429")
  ) {
    return {
      type: "QUOTA_EXCEEDED",
      message:
        "Gemini quota exceeded for this project/key. Check Google AI Studio quota and billing.",
    };
  }

  if (
    text.includes("NOT_FOUND") ||
    text.includes("not found for API version") ||
    text.includes("is not found")
  ) {
    return {
      type: "MODEL_NOT_FOUND",
      message: "The configured Gemini model name is invalid or unavailable.",
    };
  }

  if (text.includes("API key not valid") || text.includes("invalid API key")) {
    return {
      type: "INVALID_KEY",
      message: "Gemini API key is invalid.",
    };
  }

  return {
    type: "UNKNOWN",
    message: text,
  };
}

async function tryGenerateWithModel(modelName, prompt) {
  const response = await ai.models.generateContent({
    model: modelName,
    contents: prompt,
  });

  const text = extractTextFromResponse(response);

  if (!text || !text.trim()) {
    throw new Error(`Empty text returned from model ${modelName}`);
  }

  return { text: text.trim(), modelName };
}

function extractJsonObject(text) {
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  return text.slice(firstBrace, lastBrace + 1);
}

function normalizeAiInvoiceData(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const today = new Date().toISOString().slice(0, 10);
  const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;

  const rawItems = Array.isArray(src.items) ? src.items : [];
  const items = rawItems
    .map((item, idx) => ({
      id: item?.id ? String(item.id) : String(idx + 1),
      description:
        typeof item?.description === "string" ? item.description.trim() : "",
      qty: Number(item?.qty ?? 1),
      unitPrice: Number(item?.unitPrice ?? 0),
    }))
    .filter((item) => item.description.length > 0)
    .map((item) => ({
      ...item,
      qty: Number.isFinite(item.qty) && item.qty > 0 ? item.qty : 1,
      unitPrice:
        Number.isFinite(item.unitPrice) && item.unitPrice >= 0
          ? item.unitPrice
          : 0,
    }));

  const rawClient =
    src.client && typeof src.client === "object"
      ? src.client
      : typeof src.client === "string"
        ? { name: src.client }
        : {};

  const currencyRaw = String(src.currency || "USD").trim().toUpperCase();
  const currency = currencyRaw === "EUR" ? "EUR" : "USD";

  let taxPercent = null;
  if (src.taxPercent !== null && src.taxPercent !== undefined && src.taxPercent !== "") {
    const parsedTax = Number(src.taxPercent);
    if (Number.isFinite(parsedTax) && parsedTax >= 0 && parsedTax <= 100) {
      taxPercent = parsedTax;
    }
  }

  return {
    invoiceNumber:
      typeof src.invoiceNumber === "string" ? src.invoiceNumber.trim() : "",
    issueDate:
      typeof src.issueDate === "string" && isoDateRe.test(src.issueDate.trim())
        ? src.issueDate.trim()
        : today,
    dueDate:
      typeof src.dueDate === "string" && isoDateRe.test(src.dueDate.trim())
        ? src.dueDate.trim()
        : "",
    currency,
    fromBusinessName:
      typeof src.fromBusinessName === "string" ? src.fromBusinessName.trim() : "",
    fromEmail: typeof src.fromEmail === "string" ? src.fromEmail.trim() : "",
    fromAddress:
      typeof src.fromAddress === "string" ? src.fromAddress.trim() : "",
    fromPhone: typeof src.fromPhone === "string" ? src.fromPhone.trim() : "",
    fromTaxId: typeof src.fromTaxId === "string" ? src.fromTaxId.trim() : "",
    client: {
      name: typeof rawClient.name === "string" ? rawClient.name.trim() : "",
      email: typeof rawClient.email === "string" ? rawClient.email.trim() : "",
      address:
        typeof rawClient.address === "string" ? rawClient.address.trim() : "",
      phone: typeof rawClient.phone === "string" ? rawClient.phone.trim() : "",
    },
    items,
    taxPercent,
    notes: typeof src.notes === "string" ? src.notes.trim() : "",
  };
}

aiInvoiceRouter.post("/generate", async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(500).json({
        success: false,
        message: "Server configuration failed: no Gemini API key found.",
      });
    }

    const { prompt } = req.body || {};

    if (!prompt || !String(prompt).trim()) {
      return res.status(400).json({
        success: false,
        message: "Prompt text is required.",
      });
    }

    const fullPrompt = buildInvoicePrompt(String(prompt).trim());

    let lastError = null;
    let lastText = null;
    let usedModel = null;
    let fatalError = null;

    for (const modelName of MODEL_CANDIDATES) {
      try {
        const result = await tryGenerateWithModel(modelName, fullPrompt);
        lastText = result.text;
        usedModel = result.modelName;
        break;
      } catch (err) {
        const classified = classifyGeminiError(err);

        console.warn(`Model ${modelName} failed:`, classified.message);

        lastError = err;

        // Stop immediately for key problems
        if (
          classified.type === "LEAKED_KEY" ||
          classified.type === "INVALID_KEY"
        ) {
          fatalError = classified;
          break;
        }

        // For quota/model issues, try next model
        continue;
      }
    }

    if (fatalError) {
      return res.status(502).json({
        success: false,
        message: fatalError.message,
        errorType: fatalError.type,
      });
    }

    if (!lastText) {
      const classified = classifyGeminiError(lastError);
      const status = classified.type === "QUOTA_EXCEEDED" ? 429 : 502;

      return res.status(status).json({
        success: false,
        message: classified.message || "AI generation failed.",
        errorType: classified.type,
        detail: classified.message,
      });
    }

    const jsonText = extractJsonObject(lastText);

    if (!jsonText) {
      return res.status(502).json({
        success: false,
        message: "AI returned malformed response: no JSON object found.",
        model: usedModel,
        raw: lastText,
      });
    }

    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch (parseErr) {
      console.error("Failed to parse JSON from AI response:", parseErr);

      return res.status(502).json({
        success: false,
        message: "AI returned invalid JSON.",
        model: usedModel,
        raw: lastText,
      });
    }

    const data = normalizeAiInvoiceData(parsed);
    if (!data.items.length) {
      return res.status(422).json({
        success: false,
        message:
          "Could not extract any invoice line items from your prompt. Please describe at least one service or item with a price.",
        model: usedModel,
      });
    }

    return res.status(200).json({
      success: true,
      model: usedModel,
      data,
    });
  } catch (err) {
    console.error("AI invoice generation error:", err);

    return res.status(500).json({
      success: false,
      message: "Internal server error during AI invoice generation.",
      detail: err?.message || String(err),
    });
  }
});

export default aiInvoiceRouter;
