import crypto from "crypto";
import { matchInquiryType } from "../config/inquiryTypes.js";
import {
  getResendConfigDiagnostics,
  sendInquiryEmailViaResend,
} from "./emailService.js";
import {
  draftInquiryMessageWithGroq,
  improveInquiryWithGroq,
  validateInquiryWithGroq,
} from "./groqService.js";
import {
  getGoogleSheetsConfigDiagnostics,
  saveInquiryToGoogleSheets,
} from "./googleSheetsService.js";
import {
  checkSharedRateLimit,
  hashRateKey,
  isDuplicateShared,
  recordDuplicateShared,
} from "./requestSecurity.js";

const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const HOUR_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_PER_IP = 8;
const MAX_PER_EMAIL = 4;
const MAX_SUBMIT_GLOBAL_PER_HOUR = 60;
const MAX_AI_PER_IP = 25;
const MAX_AI_GLOBAL = 300;
const DUPLICATE_WINDOW_MS = 3 * 60 * 1000; // 3 minutes

async function enforceAiRateLimit(clientIp, env, fetchImpl) {
  const ipCheck = await checkSharedRateLimit({
    key: `ai_ip:${hashRateKey(clientIp)}`,
    limit: MAX_AI_PER_IP,
    windowMs: RATE_WINDOW_MS,
    env,
    fetchImpl,
  });
  if (!ipCheck.allowed) {
    return {
      status: 429,
      body: {
        ok: false,
        aiAvailable: false,
        aiStatus: "rate_limited",
        error:
          "Too many AI helper requests right now. Please wait a few minutes or edit your message manually.",
      },
    };
  }

  const globalCheck = await checkSharedRateLimit({
    key: "ai_global",
    limit: MAX_AI_GLOBAL,
    windowMs: RATE_WINDOW_MS,
    env,
    fetchImpl,
  });
  if (!globalCheck.allowed) {
    return {
      status: 429,
      body: {
        ok: false,
        aiAvailable: false,
        aiStatus: "rate_limited",
        error:
          "The AI helper is temporarily busy. Please try again shortly or write your message manually.",
      },
    };
  }

  return null;
}

function decodeHtmlEntities(str) {
  const named = {
    "&nbsp;": " ",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'",
  };
  return str
    .replace(/&(nbsp|amp|lt|gt|quot|apos);/gi, (m) => named[m.toLowerCase()] || m)
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (m, hex) => {
      const code = parseInt(hex, 16);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/&#(\d{1,7});/g, (m, dec) => {
      const code = parseInt(dec, 10);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    });
}

function safeDecodePercent(str) {
  if (!/%[0-9a-fA-F]{2}/.test(str)) return str;
  try {
    return decodeURIComponent(str.replace(/%(?![0-9a-fA-F]{2})/g, "%25"));
  } catch {
    return str;
  }
}

export function decodeAndCleanInput(input) {
  if (typeof input !== "string") return "";
  let cleaned = input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n?/g, "\n");

  cleaned = safeDecodePercent(cleaned);
  cleaned = decodeHtmlEntities(cleaned);

  // Remove unnecessary escape backslashes (e.g. \n artifacts, trailing \ before newlines, \', \")
  cleaned = cleaned
    .replace(/\\r\\n|\\n/g, "\n")
    .replace(/\\(["'])/g, "$1")
    .replace(/\\\\/g, "\\")
    .replace(/\\\n/g, "\n")
    .replace(/\\$/g, "");

  return cleaned.trim();
}

function resolveStrictInquiryType(raw) {
  const val = decodeAndCleanInput(raw);
  if (!val) {
    return { ok: true, value: "General inquiry" };
  }
  const matched = matchInquiryType(val);
  if (!matched) {
    return { ok: false, value: null };
  }
  return { ok: true, value: matched };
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
  const lettersOnly = lower.replace(/[^a-z]/g, "");
  const tokens = lower.split(/\s+/).filter(Boolean);
  const isKeyboardMash =
    tokens.length <= 2 &&
    /(?:asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm)/i.test(
      lower
    ) &&
    lower.replace(/[^a-z]/g, "").length >= 6;
  const hasLongVowelLessToken = tokens.some((tok) => {
    const clean = tok.replace(/[^a-z]/g, "");
    return clean.length >= 8 && !/[aeiouy]/i.test(clean);
  });
  const isSpam =
    spamPatterns.some((re) => re.test(lower)) ||
    /([a-z0-9])\1{6,}/i.test(lower) ||
    (lower.length > 18 && !lower.includes(" ") && !lower.includes("\n")) ||
    (lower.length >= 5 && lettersOnly.length < 3) ||
    isKeyboardMash ||
    hasLongVowelLessToken;

  if (isSpam) {
    return {
      ok: true,
      classification: "SPAM_OR_IRRELEVANT",
      reason: "Detected spam, random characters, or meaningless input.",
      feedback:
        "Please enter a meaningful project inquiry describing what you need help with.",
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

function formatIstDateTime(dateObj = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(dateObj);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const date = `${map.year}-${map.month}-${map.day}`;
  const time = `${map.hour}:${map.minute}:${map.second} IST`;
  return { date, time, combined: `${date} ${time}` };
}

function buildSubmissionId() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `INQ-${datePart}-${randPart}`;
}

export async function processInquiryPayload(rawData, clientIp = "unknown", options = {}) {
  const env = options.env || process.env;
  if (!rawData || typeof rawData !== "object" || Array.isArray(rawData)) {
    return {
      status: 400,
      body: { ok: false, error: "Invalid request payload." },
    };
  }
  const data = rawData;
  const action =
    data.action === undefined
      ? "submit"
      : typeof data.action === "string"
        ? data.action.trim()
        : "";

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
      },
    };
  }

  const kvFetch = options.kvFetchImpl || globalThis.fetch;

  if (action === "validate") {
    if (
      (data.message !== undefined && typeof data.message !== "string") ||
      (data.projectType !== undefined && typeof data.projectType !== "string") ||
      (data.inquiryType !== undefined && typeof data.inquiryType !== "string")
    ) {
      return { status: 400, body: { ok: false, error: "Invalid field type." } };
    }
    const message = decodeAndCleanInput(data.message).slice(0, 3000);
    const projectType = decodeAndCleanInput(
      data.projectType || data.inquiryType || "General inquiry"
    ).slice(0, 100);

    if (message.length < 5) {
      return {
        status: 200,
        body: {
          ...heuristicValidate(message, projectType),
          aiAvailable: false,
          aiStatus: "skipped",
        },
      };
    }

    const rateBlocked = await enforceAiRateLimit(clientIp, env, kvFetch);
    if (rateBlocked) return rateBlocked;

    const aiResult = await validateInquiryWithGroq(
      { message, projectType },
      { env, fetchImpl: options.groqFetchImpl }
    );

    if (aiResult.ok) {
      return {
        status: 200,
        body: {
          ok: true,
          aiAvailable: true,
          aiStatus: "ok",
          classification: aiResult.classification,
          reason: aiResult.reason,
          feedback: aiResult.feedback,
          suggestion: aiResult.suggestion,
        },
      };
    }

    // Keep spam guard active and never block legitimate visitors if the AI helper is temporarily unavailable,
    // while transparently reporting that AI review did not run.
    const fallback = heuristicValidate(message, projectType);
    return {
      status: 200,
      body: {
        ...fallback,
        aiAvailable: false,
        aiStatus: aiResult.aiStatus,
        aiError: aiResult.error,
        feedback:
          fallback.classification === "SPAM_OR_IRRELEVANT"
            ? fallback.feedback
            : aiResult.error ||
              "Automated review is unavailable right now. You can still submit your inquiry directly.",
      },
    };
  }

  if (action === "improve") {
    if (
      (data.message !== undefined && typeof data.message !== "string") ||
      (data.projectType !== undefined && typeof data.projectType !== "string") ||
      (data.inquiryType !== undefined && typeof data.inquiryType !== "string")
    ) {
      return { status: 400, body: { ok: false, error: "Invalid field type." } };
    }
    const message = decodeAndCleanInput(data.message).slice(0, 1200);
    const projectType = decodeAndCleanInput(
      data.projectType || data.inquiryType || "General inquiry"
    ).slice(0, 100);

    if (!message) {
      return {
        status: 400,
        body: { ok: false, error: "Please write a brief message first." },
      };
    }

    const rateBlocked = await enforceAiRateLimit(clientIp, env, kvFetch);
    if (rateBlocked) return rateBlocked;

    const aiResult = await improveInquiryWithGroq(
      { message, projectType },
      { env, fetchImpl: options.groqFetchImpl }
    );

    if (!aiResult.ok) {
      return {
        status: aiResult.httpStatus || 502,
        body: {
          ok: false,
          aiAvailable: false,
          aiStatus: aiResult.aiStatus,
          error: aiResult.error,
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        aiAvailable: true,
        aiStatus: "ok",
        editStatus: aiResult.editStatus || "improved",
        feedback: aiResult.feedback || "Message polished — feel free to edit it.",
        improvedText: decodeAndCleanInput(aiResult.improvedText),
      },
    };
  }

  if (action === "draft_message") {
    if (
      (data.message !== undefined && typeof data.message !== "string") ||
      (data.projectType !== undefined && typeof data.projectType !== "string") ||
      (data.inquiryType !== undefined && typeof data.inquiryType !== "string") ||
      (data.variation !== undefined && typeof data.variation !== "boolean")
    ) {
      return { status: 400, body: { ok: false, error: "Invalid field type." } };
    }
    const inquiryTypeCheck = resolveStrictInquiryType(
      data.inquiryType || data.projectType
    );
    if (!inquiryTypeCheck.ok) {
      return {
        status: 400,
        body: { ok: false, error: "Please select a valid service category." },
      };
    }

    const rateBlocked = await enforceAiRateLimit(clientIp, env, kvFetch);
    if (rateBlocked) return rateBlocked;

    const message = decodeAndCleanInput(data.message).slice(0, 1200);
    const variation = Boolean(data.variation);
    const aiResult = await draftInquiryMessageWithGroq(
      { inquiryType: inquiryTypeCheck.value, message, variation },
      { env, fetchImpl: options.groqFetchImpl }
    );

    if (!aiResult.ok) {
      return {
        status: aiResult.httpStatus || 502,
        body: {
          ok: false,
          aiAvailable: false,
          aiStatus: aiResult.aiStatus,
          error: aiResult.error,
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        aiAvailable: true,
        aiStatus: "ok",
        message: aiResult.draftedMessage,
      },
    };
  }

  if (action !== "submit") {
    return { status: 400, body: { ok: false, error: "Invalid inquiry action." } };
  }

  // --- Submit Action: Full Server-Side Validation, Rate Limiting & Deduplication ---
  const nameField = data.fullName !== undefined ? data.fullName : data.name;
  const typeField = data.inquiryType !== undefined ? data.inquiryType : data.projectType;
  if (
    typeof nameField !== "string" ||
    typeof data.email !== "string" ||
    (data.phone !== undefined && typeof data.phone !== "string") ||
    (typeField !== undefined && typeof typeField !== "string") ||
    typeof data.message !== "string"
  ) {
    return {
      status: 400,
      body: { ok: false, error: "Invalid field types in inquiry submission." },
    };
  }

  const rawName = decodeAndCleanInput(nameField);
  const rawEmail = decodeAndCleanInput(data.email).toLowerCase();
  const rawPhone = decodeAndCleanInput(data.phone);
  const inquiryTypeCheck = resolveStrictInquiryType(typeField);
  const rawMessage = decodeAndCleanInput(data.message);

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

  if (!inquiryTypeCheck.ok) {
    return {
      status: 400,
      body: { ok: false, error: "Please select a valid inquiry category." },
    };
  }

  const rawInquiryType = inquiryTypeCheck.value;
  const derivedSubject = `New Portfolio Inquiry - ${rawInquiryType}`;

  if (rawMessage.length < 10 || rawMessage.length > 3000) {
    return {
      status: 400,
      body: { ok: false, error: "Message must be between 10 and 3000 characters." },
    };
  }

  // Server-side spam check (runs regardless of AI availability)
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

  // Shared rate limiting checks (per IP, per email, and global hourly Resend/Sheets cap)
  const ipRate = await checkSharedRateLimit({
    key: `sub_ip:${hashRateKey(clientIp)}`,
    limit: MAX_PER_IP,
    windowMs: RATE_WINDOW_MS,
    env,
    fetchImpl: kvFetch,
  });
  if (!ipRate.allowed) {
    return {
      status: 429,
      body: {
        ok: false,
        error: "Too many inquiry attempts from this network. Please wait a few minutes before retrying.",
      },
    };
  }

  const emailRate = await checkSharedRateLimit({
    key: `sub_email:${hashRateKey(rawEmail)}`,
    limit: MAX_PER_EMAIL,
    windowMs: RATE_WINDOW_MS,
    env,
    fetchImpl: kvFetch,
  });
  if (!emailRate.allowed) {
    return {
      status: 429,
      body: {
        ok: false,
        error: "Multiple inquiries were recently submitted for this email. Please wait a few minutes.",
      },
    };
  }

  const globalSubmitRate = await checkSharedRateLimit({
    key: "sub_global_hr",
    limit: MAX_SUBMIT_GLOBAL_PER_HOUR,
    windowMs: HOUR_WINDOW_MS,
    env,
    fetchImpl: kvFetch,
  });
  if (!globalSubmitRate.allowed) {
    return {
      status: 429,
      body: {
        ok: false,
        error: "The inquiry service is experiencing high traffic right now. Please try again shortly.",
      },
    };
  }

  // Legacy client-supplied servicePlan payloads are no longer accepted or appended.
  const combinedMessage = rawMessage;

  // Duplicate payload check (blocks double-clicks / duplicate retries only after a successful save)
  const fingerprint = crypto
    .createHash("sha256")
    .update(`${rawEmail}|${rawInquiryType.toLowerCase()}|${combinedMessage.toLowerCase()}`)
    .digest("hex");

  if (await isDuplicateShared(fingerprint, DUPLICATE_WINDOW_MS, { env, fetchImpl: kvFetch })) {
    return {
      status: 409,
      body: {
        ok: false,
        duplicate: true,
        error: "This exact inquiry was already received moments ago.",
      },
    };
  }

  const fallbackSubmissionId = buildSubmissionId();
  const istNow = formatIstDateTime();
  const fallbackStatus = "New";
  const resendDiag = getResendConfigDiagnostics(env);
  const resendEnabled = resendDiag.configured;
  if (!resendEnabled && resendDiag.hasApiKey) {
    console.warn(`[email] Resend skipped: reason=${resendDiag.reason}`);
  }

  let persistence;
  try {
    persistence = await saveInquiryToGoogleSheets(
      {
        submissionId: fallbackSubmissionId,
        date: istNow.date,
        time: istNow.time,
        dateTime: istNow.combined,
        fullName: rawName,
        email: rawEmail,
        phone: rawPhone,
        inquiryType: rawInquiryType,
        subject: derivedSubject,
        message: combinedMessage,
        status: fallbackStatus,
        aiValidation: { classification: spamCheck.classification || "RELEVANT" },
      },
      {
        env,
        fetchImpl: options.fetchImpl,
        sheetsApiBase: options.sheetsApiBase,
        tokenUrl: options.tokenUrl,
        // Avoid duplicate notification emails when Resend handles email delivery on the server
        skipEmail: resendEnabled,
      }
    );
  } catch (err) {
    console.error("[inquiry] Database save failed:", err?.message || "Unknown error");
    return {
      status: 502,
      body: {
        ok: false,
        error: "Something went wrong while submitting your inquiry. Please try again.",
      },
    };
  }

  if (!persistence.configured) {
    const diag = getGoogleSheetsConfigDiagnostics(env);
    console.warn("[inquiry] Storage unconfigured:", JSON.stringify(diag));
    return {
      status: 503,
      body: {
        ok: false,
        error:
          "The inquiry form is temporarily unavailable. Please reach out via Gmail or phone below.",
      },
    };
  }

  // Record duplicate guard immediately once DB save succeeds so email failures never trigger duplicate rows
  await recordDuplicateShared(fingerprint, DUPLICATE_WINDOW_MS, { env, fetchImpl: kvFetch });

  const finalSubmissionId = persistence.submissionId || fallbackSubmissionId;
  const resDate = persistence.date || istNow.date;
  const resTime = persistence.time || istNow.time;
  const finalDateTime = persistence.dateTime || `${resDate} ${resTime}`;

  // Independent email notification outcome
  let emailSent = false;
  let emailStatus = "unconfigured";

  if (resendEnabled) {
    const emailResult = await sendInquiryEmailViaResend(
      {
        submissionId: finalSubmissionId,
        dateTime: finalDateTime,
        fullName: rawName,
        email: rawEmail,
        phone: rawPhone || "Not provided",
        inquiryType: rawInquiryType,
        subject: derivedSubject,
        message: combinedMessage,
      },
      {
        env,
        fetchImpl: options.emailFetchImpl || options.fetchImpl,
        apiUrl: options.resendApiUrl,
      }
    );
    emailSent = Boolean(emailResult.sent);
    emailStatus = emailResult.status;
  } else if (persistence.backend === "google_apps_script") {
    if (persistence.emailSent === true) {
      emailSent = true;
      emailStatus = "sent";
    } else if (persistence.emailSent === false) {
      emailSent = false;
      emailStatus = "failed";
    } else {
      emailSent = false;
      emailStatus = "unconfigured";
    }
  }

  console.info(
    `[inquiry] Saved id=${finalSubmissionId} backend=${persistence.backend} email=${emailStatus}`
  );

  let message = "Your inquiry has been received. I'll get back to you soon.";
  let emailNotice = null;
  if (emailStatus === "failed") {
    message =
      "Your inquiry has been received, but the automatic email notification could not be sent right now. I'll still review it and get back to you soon.";
    emailNotice = "Email notification failed to send; your inquiry is safely saved.";
  } else if (emailStatus === "unconfigured") {
    emailNotice = "Saved to database. Automatic email notification is not configured yet.";
  }

  return {
    status: 200,
    body: {
      ok: true,
      message,
      emailSent,
      emailStatus,
      ...(emailNotice ? { emailNotice } : {}),
      submissionId: finalSubmissionId,
      date: resDate,
      time: resTime,
      timestamp: finalDateTime,
      inquiryType: rawInquiryType,
      submissionStatus: persistence.status || fallbackStatus,
    },
  };
}
