import crypto from "crypto";
import {
  isGoogleSheetsConfigured,
  saveInquiryToGoogleSheets,
} from "./googleSheetsService.js";

const ALLOWED_INQUIRY_TYPES = new Set([
  "Freelance opportunity",
  "Website development",
  "UI/UX design",
  "Video editing",
  "Collaboration",
  "Internship opportunity",
  "General inquiry",
  "Other",
]);

// Sliding-window rate limiters (bounded in memory)
const ipRateStore = new Map();
const emailRateStore = new Map();
const recentFingerprintStore = new Map();

const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PER_IP = 8;
const MAX_PER_EMAIL = 4;
const DUPLICATE_WINDOW_MS = 3 * 60 * 1000; // 3 minutes

function pruneAndCheckRate(store, key, limit, windowMs) {
  const now = Date.now();
  if (store.size > 2000) {
    for (const [k, entries] of store.entries()) {
      const fresh = entries.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) store.delete(k);
      else store.set(k, fresh);
    }
  }
  const existing = (store.get(key) || []).filter((ts) => now - ts < windowMs);
  if (existing.length >= limit) {
    return false;
  }
  existing.push(now);
  store.set(key, existing);
  return true;
}

function checkAndRecordDuplicate(fingerprint) {
  const now = Date.now();
  if (recentFingerprintStore.size > 1000) {
    for (const [fp, ts] of recentFingerprintStore.entries()) {
      if (now - ts > DUPLICATE_WINDOW_MS) recentFingerprintStore.delete(fp);
    }
  }
  const prev = recentFingerprintStore.get(fingerprint);
  if (prev && now - prev < DUPLICATE_WINDOW_MS) {
    return true;
  }
  recentFingerprintStore.set(fingerprint, now);
  return false;
}

function sanitizeSheetCell(input) {
  if (input === null || input === undefined) return "";
  const cleaned = String(input)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  // Neutralize spreadsheet formula triggers (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

function normalizeInquiryType(raw) {
  const val = String(raw || "").trim();
  if (ALLOWED_INQUIRY_TYPES.has(val)) return val;
  if (val.toLowerCase() === "something else") return "Other";
  if (val) return "Other";
  return "General inquiry";
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}

function isValidOptionalPhone(phone) {
  if (!phone) return true;
  const trimmed = phone.trim();
  if (trimmed.length > 25) return false;
  if (!/^[+\d\s().-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

function heuristicValidate(message, projectType) {
  const lower = message.toLowerCase();
  const spamPatterns = [
    /viagra|casino|crypto|forex|loan|seo ranking|backlinks|whatsapp\s*\+/i,
    /https?:\/\/[^\s]+(?:\.ru|\.xyz|\.top|\.click)/i,
  ];
  const isSpam =
    spamPatterns.some((re) => re.test(lower)) ||
    /([a-z0-9])\1{6,}/i.test(lower) ||
    (lower.length > 18 && !lower.includes(" ") && !lower.includes("\n"));

  if (isSpam) {
    return {
      ok: true,
      classification: "SPAM_OR_IRRELEVANT",
      reason: "Detected spam or promotional keywords.",
      feedback: "This form is dedicated to project inquiries and creative collaborations.",
      suggestion: null,
    };
  }

  const wordCount = lower.split(/\s+/).filter(Boolean).length;
  if (wordCount < 3 && lower.length < 20) {
    return {
      ok: true,
      classification: "NEEDS_CLARIFICATION",
      reason: "Inquiry is very brief.",
      feedback: "Could you tell me a little more about what you're looking to build?",
      suggestion: `I'm reaching out regarding ${projectType || "a project"}. Specifically, I'm looking for help with [key goals, scope, or timeline].`,
    };
  }

  return {
    ok: true,
    classification: "RELEVANT",
    reason: "Matches development and creative services.",
    feedback: "Looks clear and ready to submit.",
    suggestion: null,
  };
}

function formatIstTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} IST`;
}

function buildSubmissionId() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `INQ-${datePart}-${randPart}`;
}

export async function processInquiryPayload(rawData, clientIp = "unknown") {
  const data = rawData && typeof rawData === "object" ? rawData : {};
  const action = String(data.action || "submit");

  // Honeypot bot guard
  if (data.website || data.honeypot || data.company_fax) {
    return {
      status: 400,
      body: { ok: false, error: "Automated spam submission rejected." },
    };
  }

  if (action === "ping") {
    return {
      status: 200,
      body: {
        ok: true,
        status: "pong",
        sheetsConfigured: isGoogleSheetsConfigured(),
      },
    };
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();

  if (action === "validate") {
    const message = String(data.message || "").trim();
    const projectType = String(data.projectType || data.inquiryType || "General inquiry");

    if (apiKey && message.length >= 5) {
      try {
        const prompt = `You are an inquiry classifier for Sarthak Salvi's portfolio.
Sarthak's services: website development, frontend engineering, UI/UX design, web applications, AI/data science projects, video editing, motion graphics, and creative collaborations.
Classify this inquiry:
Category: "${projectType}"
Message: "${message}"
Respond ONLY with valid JSON:
{
  "classification": "RELEVANT" | "NEEDS_CLARIFICATION" | "SPAM_OR_IRRELEVANT",
  "reason": "Short reason",
  "feedback": "Friendly message for client",
  "suggestion": "Clearer 1-2 sentence rewrite if NEEDS_CLARIFICATION, else null"
}`;
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
          }
        );
        if (resp.ok) {
          const json = await resp.json();
          const text = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
          const clean = text.replace(/```json/gi, "").replace(/```/g, "").trim();
          const parsed = JSON.parse(clean);
          return { status: 200, body: { ok: true, ...parsed } };
        }
      } catch {
        // Fall through cleanly to local heuristic classifier
      }
    }

    return { status: 200, body: heuristicValidate(message, projectType) };
  }

  if (action === "improve") {
    const message = String(data.message || "").trim();
    const projectType = String(data.projectType || data.inquiryType || "General inquiry");

    if (!message) {
      return { status: 400, body: { ok: false, error: "Please write a brief message first." } };
    }

    if (apiKey) {
      try {
        const prompt = `Rewrite this project inquiry for Sarthak Salvi to be clearer and well-structured in 2-3 sentences max. Preserve the sender's exact requirements and do not invent details.
Category: "${projectType}"
Message: "${message}"`;
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
          }
        );
        if (resp.ok) {
          const json = await resp.json();
          const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (text) {
            return { status: 200, body: { ok: true, improvedText: text } };
          }
        }
      } catch {
        // Fallback below
      }
    }

    return {
      status: 200,
      body: {
        ok: true,
        improvedText: `I am reaching out regarding a ${projectType} inquiry. Specifically: ${message}. Please let me know your availability and next steps.`,
      },
    };
  }

  if (action !== "submit") {
    return { status: 400, body: { ok: false, error: "Invalid inquiry action." } };
  }

  // --- Submit Action: Full Server-Side Validation, Rate Limiting & Deduplication ---
  const rawName = String(data.name || "").trim();
  const rawEmail = String(data.email || "").trim().toLowerCase();
  const rawPhone = String(data.phone || "").trim();
  const rawInquiryType = normalizeInquiryType(data.inquiryType || data.projectType);
  const rawSubject = String(data.subject || "").trim() || `${rawInquiryType} — Portfolio Inquiry`;
  const rawMessage = String(data.message || "").trim();

  if (rawName.length < 2 || rawName.length > 100) {
    return {
      status: 400,
      body: { ok: false, error: "Please enter your full name (2 to 100 characters)." },
    };
  }

  if (!isValidEmail(rawEmail)) {
    return {
      status: 400,
      body: { ok: false, error: "Please provide a valid email address." },
    };
  }

  if (!isValidOptionalPhone(rawPhone)) {
    return {
      status: 400,
      body: { ok: false, error: "Phone number format looks invalid. Include 7–15 digits or leave it blank." },
    };
  }

  if (rawSubject.length < 2 || rawSubject.length > 140) {
    return {
      status: 400,
      body: { ok: false, error: "Please enter a subject (2 to 140 characters)." },
    };
  }

  if (rawMessage.length < 10 || rawMessage.length > 3000) {
    return {
      status: 400,
      body: { ok: false, error: "Message must be between 10 and 3000 characters." },
    };
  }

  // Server-side spam check
  const spamCheck = heuristicValidate(rawMessage, rawInquiryType);
  if (spamCheck.classification === "SPAM_OR_IRRELEVANT") {
    return {
      status: 400,
      body: {
        ok: false,
        classification: "SPAM_OR_IRRELEVANT",
        error: spamCheck.feedback || "Message rejected by spam filter.",
      },
    };
  }

  // Rate limiting checks
  if (!pruneAndCheckRate(ipRateStore, clientIp, MAX_PER_IP, RATE_WINDOW_MS)) {
    return {
      status: 429,
      body: {
        ok: false,
        error: "Too many inquiry attempts from this network. Please wait a few minutes before retrying.",
      },
    };
  }

  if (!pruneAndCheckRate(emailRateStore, rawEmail, MAX_PER_EMAIL, RATE_WINDOW_MS)) {
    return {
      status: 429,
      body: {
        ok: false,
        error: "Multiple inquiries were recently submitted for this email. Please wait a few minutes.",
      },
    };
  }

  // Duplicate payload check (blocks double-clicks / duplicate retries within 3 minutes)
  const fingerprint = crypto
    .createHash("sha256")
    .update(`${rawEmail}|${rawSubject.toLowerCase()}|${rawMessage.toLowerCase()}`)
    .digest("hex");

  if (checkAndRecordDuplicate(fingerprint)) {
    return {
      status: 409,
      body: {
        ok: false,
        duplicate: true,
        error: "This exact inquiry was already received moments ago.",
      },
    };
  }

  const submissionId = buildSubmissionId();
  const dateTime = formatIstTimestamp();
  const status = "New";

  const sanitizedRecord = {
    submissionId,
    dateTime,
    fullName: sanitizeSheetCell(rawName),
    email: sanitizeSheetCell(rawEmail),
    phone: rawPhone ? sanitizeSheetCell(rawPhone) : "Not provided",
    inquiryType: sanitizeSheetCell(rawInquiryType),
    subject: sanitizeSheetCell(rawSubject),
    message: sanitizeSheetCell(rawMessage),
    status,
  };

  try {
    const persistence = await saveInquiryToGoogleSheets({
      ...sanitizedRecord,
      aiValidation: { classification: spamCheck.classification || "RELEVANT" },
    });

    if (!persistence.configured) {
      return {
        status: 503,
        body: {
          ok: false,
          notConfigured: true,
          error:
            "Google Sheets database is not connected yet. Set GOOGLE_APPS_SCRIPT_URL on the server, or email or call Sarthak directly using the options below.",
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        message: "Your inquiry has been saved to Sarthak's Google Sheet.",
        submissionId,
        timestamp: dateTime,
        inquiryType: rawInquiryType,
        subject: rawSubject,
        submissionStatus: status,
        backend: persistence.backend,
      },
    };
  } catch (err) {
    return {
      status: 502,
      body: {
        ok: false,
        error: err?.message || "Unable to save inquiry to Google Sheets right now.",
      },
    };
  }
}
