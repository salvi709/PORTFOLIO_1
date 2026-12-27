import crypto from "crypto";
import { matchInquiryType } from "../config/inquiryTypes.js";
import {
  getResendConfigDiagnostics,
  sendInquiryEmailViaResend,
} from "./emailService.js";
import {
  draftInquiryMessageWithGroq,
  formatServicePlanForSubmission,
  improveInquiryWithGroq,
  sanitizeServicePlan,
  validateInquiryWithGroq,
} from "./groqService.js";
import {
  getGoogleSheetsConfigDiagnostics,
  saveInquiryToGoogleSheets,
} from "./googleSheetsService.js";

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

function isDuplicateFingerprint(fingerprint) {
  const now = Date.now();
  if (recentFingerprintStore.size > 1000) {
    for (const [fp, ts] of recentFingerprintStore.entries()) {
      if (now - ts > DUPLICATE_WINDOW_MS) recentFingerprintStore.delete(fp);
    }
  }
  const prev = recentFingerprintStore.get(fingerprint);
  return Boolean(prev && now - prev < DUPLICATE_WINDOW_MS);
}

function recordDuplicateFingerprint(fingerprint) {
  recentFingerprintStore.set(fingerprint, Date.now());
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
  if (input === null || input === undefined) return "";
  let cleaned = String(input)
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
      },
    };
  }

  if (action === "validate") {
    const message = decodeAndCleanInput(data.message);
    const projectType = decodeAndCleanInput(
      data.projectType || data.inquiryType || "General inquiry"
    );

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
    const message = decodeAndCleanInput(data.message);
    const projectType = decodeAndCleanInput(
      data.projectType || data.inquiryType || "General inquiry"
    );

    if (!message) {
      return {
        status: 400,
        body: { ok: false, error: "Please write a brief message first." },
      };
    }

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
    const inquiryTypeCheck = resolveStrictInquiryType(
      data.inquiryType || data.projectType
    );
    if (!inquiryTypeCheck.ok) {
      return {
        status: 400,
        body: { ok: false, error: "Please select a valid service category." },
      };
    }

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
  const rawName = decodeAndCleanInput(data.fullName !== undefined ? data.fullName : data.name);
  const rawEmail = decodeAndCleanInput(data.email).toLowerCase();
  const rawPhone = decodeAndCleanInput(data.phone);
  const inquiryTypeCheck = resolveStrictInquiryType(data.inquiryType || data.projectType);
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

  // Optionally attach sanitized service proposal directly into message so existing Sheets & Resend integrations receive it seamlessly,
  // while avoiding duplicating it when the visitor's editable message already contains the auto-inserted proposal.
  const validatedPlan =
    data.servicePlan && typeof data.servicePlan === "object"
      ? sanitizeServicePlan(data.servicePlan, rawInquiryType)
      : null;
  const messageAlreadyContainsPlan = Boolean(
    validatedPlan &&
      (rawMessage.includes("--- SERVICE PROPOSAL") ||
        (rawMessage.includes(validatedPlan.planName) &&
          rawMessage.includes("Scope of work:") &&
          rawMessage.includes("Deliverables:")))
  );
  const formattedPlanBlock =
    validatedPlan && !messageAlreadyContainsPlan
      ? formatServicePlanForSubmission(validatedPlan, 1400)
      : "";
  const combinedMessage = formattedPlanBlock
    ? `${rawMessage}\n\n${formattedPlanBlock}`.slice(0, 3000)
    : rawMessage;

  // Duplicate payload check (blocks double-clicks / duplicate retries only after a successful save)
  const fingerprint = crypto
    .createHash("sha256")
    .update(`${rawEmail}|${rawInquiryType.toLowerCase()}|${combinedMessage.toLowerCase()}`)
    .digest("hex");

  if (isDuplicateFingerprint(fingerprint)) {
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
  recordDuplicateFingerprint(fingerprint);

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
      ...(validatedPlan ? { attachedPlanName: validatedPlan.planName } : {}),
      submissionStatus: persistence.status || fallbackStatus,
    },
  };
}
