/**
 * ============================================================================
 * PORTFOLIO LEADS — STANDALONE GOOGLE APPS SCRIPT WEB APP (Code.gs)
 * ============================================================================
 * Spreadsheet Name : Portfolio Leads
 * Sheet Tab Name   : Contacts
 * Deployment       : Web App -> Execute as: Me | Who has access: Anyone
 *
 * Expected Columns (exact order, 9 columns):
 * 1. Submission ID
 * 2. Date & Time
 * 3. Full Name
 * 4. Email
 * 5. Phone
 * 6. Inquiry Type
 * 7. Subject
 * 8. Message
 * 9. Status
 * Security         : Set Script Property "APPS_SCRIPT_SHARED_SECRET" in
 *                    Project Settings -> Script Properties, and set the exact
 *                    same value in your backend APPS_SCRIPT_SHARED_SECRET env var.
 * ============================================================================
 */

// 1. Replace with your Google Spreadsheet ID (from the Sheet URL between /d/ and /edit)
const SPREADSHEET_ID = "PASTE_YOUR_SPREADSHEET_ID_HERE";

// 2. Target tab name inside the "Portfolio Leads" spreadsheet
const SHEET_TAB_NAME = "Contacts";

// 3. Recipient email for inquiry notifications (falls back to script owner's email if blank)
const NOTIFICATION_EMAIL = "draque.67907@gmail.com";

// 4. Exact expected column headers (order and text must match)
const EXPECTED_HEADERS = [
  "Submission ID",
  "Date & Time",
  "Full Name",
  "Email",
  "Phone",
  "Inquiry Type",
  "Subject",
  "Message",
  "Status"
];

// 5. Strictly allowed inquiry categories (synced with src/config/inquiryTypes.js)
const ALLOWED_INQUIRY_TYPES = [
  "Website development",
  "UI/UX design",
  "Video editing",
  "Graphic design",
  "Freelance opportunity",
  "Internship opportunity",
  "Collaboration",
  "General inquiry",
  "Other"
];

// 6. Input length limits
const LIMITS = {
  fullNameMin: 2,
  fullNameMax: 100,
  emailMax: 254,
  phoneMax: 25,
  inquiryTypeMax: 60,
  subjectMin: 2,
  subjectMax: 140,
  messageMin: 10,
  messageMax: 3000
};

// 7. Rate-limit & duplicate-protection windows
const RATE_LIMIT_MAX_REQUESTS = 5;
const RATE_LIMIT_WINDOW_SECONDS = 600; // 10 minutes
const DUPLICATE_WINDOW_SECONDS = 180;  // 3 minutes

/**
 * ONE-CLICK AUTHORIZATION & SETUP VERIFICATION
 * Run this function manually once inside the Apps Script editor (Run -> authorizeAndTestSetup)
 * to trigger Google's permission consent screen for both Google Sheets and MailApp,
 * and verify your Spreadsheet ID and Contacts sheet headers.
 */
function authorizeAndTestSetup() {
  if (!isSpreadsheetConfigured()) {
    throw new Error("Please replace PASTE_YOUR_SPREADSHEET_ID_HERE with your actual Google Spreadsheet ID before running setup.");
  }

  const sheet = getValidatedContactsSheet();
  const recipient = resolveNotificationRecipient();
  const remainingQuota = MailApp.getRemainingDailyQuota();

  Logger.log("Authorization & Setup OK!");
  Logger.log("Spreadsheet tab verified: " + sheet.getName() + " (rows: " + sheet.getLastRow() + ")");
  Logger.log("Notification recipient: " + recipient);
  Logger.log("Remaining MailApp daily quota: " + remainingQuota);

  return {
    ok: true,
    sheetName: sheet.getName(),
    rows: sheet.getLastRow(),
    recipient: recipient,
    remainingEmailQuota: remainingQuota
  };
}

/**
 * Health-check endpoint (HTTP GET)
 */
function doGet() {
  const configured = isSpreadsheetConfigured();
  if (!configured) {
    Logger.log("Health check warning: Spreadsheet ID is not configured.");
  }

  return jsonResponse({
    ok: configured,
    service: "Portfolio Contact Form API",
    status: configured ? "online" : "unavailable",
    sheetConfigured: configured,
    timestamp: formatDateTime(new Date())
  });
}

/**
 * Form submission endpoint (HTTP POST)
 * Supports both JSON (application/json, text/plain) and URL-encoded (application/x-www-form-urlencoded) payloads.
 */
function doPost(e) {
  try {
    const parsed = extractRequestPayload(e);
    if (!parsed.ok) {
      return jsonResponse({
        ok: false,
        error: parsed.error
      });
    }

    const data = parsed.data;
    const isFormUrlEncoded = parsed.isFormUrlEncoded;

    // 0. Require server-only shared secret before allowing probes, sheet writes, or email suppression
    if (!verifySharedSecret(data.sharedSecret)) {
      Logger.log("doPost rejected: missing or invalid shared secret.");
      return jsonResponse({
        ok: false,
        error: "Unauthorized request."
      });
    }

    // Optional health-check action
    const action = decodeAndCleanInput(data.action, isFormUrlEncoded).toLowerCase();
    if (action === "ping") {
      const configured = isSpreadsheetConfigured();
      return jsonResponse({
        ok: configured,
        status: configured ? "pong" : "unavailable",
        timestamp: formatDateTime(new Date())
      });
    }

    // 1. Honeypot spam check (bots often fill hidden trap fields)
    if (data.website || data.honeypot || data.company_fax) {
      return jsonResponse({
        ok: false,
        error: "Submission rejected by spam protection."
      });
    }

    // 2. Decode, clean, and normalize all user-supplied fields
    const rawFullName = decodeAndCleanInput(
      data.fullName !== undefined ? data.fullName : data.name,
      isFormUrlEncoded
    );
    const rawEmail = decodeAndCleanInput(data.email, isFormUrlEncoded).toLowerCase();
    const rawPhone = decodeAndCleanInput(data.phone, isFormUrlEncoded);
    const rawInquiryType = decodeAndCleanInput(
      data.inquiryType !== undefined ? data.inquiryType : data.projectType,
      isFormUrlEncoded
    );
    const rawSubject = decodeAndCleanInput(data.subject, isFormUrlEncoded);
    const rawMessage = decodeAndCleanInput(data.message, isFormUrlEncoded);

    // 3. Validate all required fields, formats & length limits
    if (!rawFullName || rawFullName.length < LIMITS.fullNameMin || rawFullName.length > LIMITS.fullNameMax) {
      return jsonResponse({
        ok: false,
        error: "Full Name is required (2 to 100 characters)."
      });
    }

    if (!rawEmail || rawEmail.length > LIMITS.emailMax || !isValidEmail(rawEmail)) {
      return jsonResponse({
        ok: false,
        error: "A valid Email address is required."
      });
    }

    if (rawPhone && !isValidOptionalPhone(rawPhone)) {
      return jsonResponse({
        ok: false,
        error: "Phone number format is invalid (7 to 15 digits allowed, or leave blank)."
      });
    }

    if (!rawInquiryType || rawInquiryType.length > LIMITS.inquiryTypeMax) {
      return jsonResponse({
        ok: false,
        error: "Inquiry Type is required."
      });
    }

    // Strict allowlist enforcement for Inquiry Type
    const inquiryType = matchAllowedInquiryType(rawInquiryType);
    if (!inquiryType) {
      return jsonResponse({
        ok: false,
        error: "Invalid Inquiry Type. Please select one of the supported inquiry categories."
      });
    }

    const effectiveSubject = rawSubject || (inquiryType + " Inquiry");
    if (effectiveSubject.length < LIMITS.subjectMin || effectiveSubject.length > LIMITS.subjectMax) {
      return jsonResponse({
        ok: false,
        error: "Subject is required (2 to 140 characters)."
      });
    }

    if (!rawMessage || rawMessage.length < LIMITS.messageMin || rawMessage.length > LIMITS.messageMax) {
      return jsonResponse({
        ok: false,
        error: "Message is required (10 to 3000 characters)."
      });
    }

    if (looksLikeSpam(rawMessage)) {
      return jsonResponse({
        ok: false,
        error: "Message flagged by spam filter. Please describe a genuine inquiry."
      });
    }

    // 4. Verify script configuration privately (never expose internal details)
    if (!isSpreadsheetConfigured()) {
      Logger.log("doPost configuration error: SPREADSHEET_ID is missing or still set to placeholder.");
      return jsonResponse({
        ok: false,
        error: "The contact service is temporarily unavailable. Please try again later."
      });
    }

    // 5. Acquire script lock BEFORE checking/updating rate limits, duplicates, and sheet rows
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) {
      return jsonResponse({
        ok: false,
        error: "The service is busy handling another request. Please try again shortly."
      });
    }

    let submissionId;
    let dateTime;
    let status;
    let rowNumber;

    try {
      const cache = CacheService.getScriptCache();
      const rateKey = "rate_" + shortHash(rawEmail);
      const recentCount = parseInt(cache.get(rateKey) || "0", 10);

      if (recentCount >= RATE_LIMIT_MAX_REQUESTS) {
        return jsonResponse({
          ok: false,
          error: "Too many submissions from this email. Please wait a few minutes before retrying."
        });
      }

      const duplicateKey = "dup_" + shortHash(
        rawEmail + "|" + inquiryType.toLowerCase() + "|" + effectiveSubject.toLowerCase() + "|" + rawMessage.toLowerCase()
      );
      if (cache.get(duplicateKey)) {
        return jsonResponse({
          ok: false,
          duplicate: true,
          error: "Duplicate submission detected. Your message was already recorded."
        });
      }

      // 6. Always generate Submission ID, Date & Time, and Status strictly on the server
      submissionId = generateSubmissionId();
      dateTime = formatDateTime(new Date());
      status = "New";

      const displayPhone = rawPhone || "Not provided";
      const row = [
        sanitizeCell(submissionId),
        sanitizeCell(dateTime),
        sanitizeCell(rawFullName),
        sanitizeCell(rawEmail),
        rawPhone ? sanitizeCell(rawPhone) : "Not provided",
        sanitizeCell(inquiryType),
        sanitizeCell(effectiveSubject),
        sanitizeCell(rawMessage),
        status
      ];

      // 7. Open and validate the Contacts sheet schema before writing
      const sheet = getValidatedContactsSheet();
      sheet.appendRow(row);
      rowNumber = sheet.getLastRow();

      // 8. Persist rate-limit & duplicate keys atomically under the same lock
      cache.put(rateKey, String(recentCount + 1), RATE_LIMIT_WINDOW_SECONDS);
      cache.put(duplicateKey, "1", DUPLICATE_WINDOW_SECONDS);
    } finally {
      lock.releaseLock();
    }

    // 9. Send clean HTML + plain-text email notification (skipped only when server already uses Resend)
    const skipEmail = data.skipEmail === true || String(data.skipEmail).toLowerCase() === "true";
    let emailSent = false;
    if (!skipEmail) {
      try {
        emailSent = sendInquiryNotificationEmail({
          submissionId: submissionId,
          dateTime: dateTime,
          fullName: rawFullName,
          email: rawEmail,
          phone: rawPhone || "Not provided",
          inquiryType: inquiryType,
          subject: effectiveSubject,
          message: rawMessage
        });
      } catch (mailErr) {
        Logger.log("Notification email failed for " + submissionId + ": " + (mailErr && mailErr.message ? mailErr.message : mailErr));
      }
    }

    return jsonResponse({
      ok: true,
      message: "Your inquiry has been received. I'll get back to you soon.",
      submissionId: submissionId,
      dateTime: dateTime,
      status: status,
      rowNumber: rowNumber,
      emailSent: skipEmail ? null : emailSent,
      emailSkipped: skipEmail
    });
  } catch (err) {
    Logger.log("doPost internal error: " + (err && err.stack ? err.stack : err));
    return jsonResponse({
      ok: false,
      error: "Unable to process your inquiry right now. Please try again later."
    });
  }
}

/**
 * Parses incoming JSON or application/x-www-form-urlencoded POST requests cleanly.
 */
function extractRequestPayload(e) {
  if (!e) {
    return { ok: false, error: "Empty request received." };
  }

  const rawBody = e.postData && e.postData.contents ? String(e.postData.contents) : "";
  const contentType = e.postData && e.postData.type ? String(e.postData.type).toLowerCase() : "";

  // Case A: Explicit URL-encoded form submission
  if (contentType.indexOf("application/x-www-form-urlencoded") !== -1) {
    const formObj = parseFormUrlEncoded(rawBody);
    const merged = mergeParams(formObj, e.parameter);
    return { ok: true, data: merged, isFormUrlEncoded: true };
  }

  // Case B: Raw body present — try JSON first, then URL-encoded key=value fallback
  if (rawBody) {
    const trimmed = rawBody.trim();
    if (trimmed.charAt(0) === "{" || contentType.indexOf("application/json") !== -1) {
      try {
        const parsedJson = JSON.parse(trimmed);
        if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
          return { ok: false, error: "Invalid payload format. Expected a JSON object." };
        }
        return { ok: true, data: parsedJson, isFormUrlEncoded: false };
      } catch (jsonErr) {
        return { ok: false, error: "Malformed JSON payload." };
      }
    }

    if (trimmed.indexOf("=") !== -1) {
      const formObj = parseFormUrlEncoded(rawBody);
      const merged = mergeParams(formObj, e.parameter);
      return { ok: true, data: merged, isFormUrlEncoded: true };
    }

    return { ok: false, error: "Unsupported request body format." };
  }

  // Case C: Parameters populated via e.parameter
  if (e.parameter && Object.keys(e.parameter).length > 0) {
    return { ok: true, data: mergeParams({}, e.parameter), isFormUrlEncoded: true };
  }

  return { ok: false, error: "Empty request body. Send JSON or URL-encoded form data." };
}

function parseFormUrlEncoded(body) {
  const result = {};
  if (!body) return result;
  const pairs = String(body).split("&");
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i];
    if (!pair) continue;
    const eqIndex = pair.indexOf("=");
    const rawKey = eqIndex === -1 ? pair : pair.slice(0, eqIndex);
    const rawVal = eqIndex === -1 ? "" : pair.slice(eqIndex + 1);
    const key = safeDecodeFormComponent(rawKey);
    const val = safeDecodeFormComponent(rawVal);
    if (key) {
      result[key] = val;
    }
  }
  return result;
}

function mergeParams(primary, fallback) {
  const out = {};
  if (fallback && typeof fallback === "object") {
    const fKeys = Object.keys(fallback);
    for (let i = 0; i < fKeys.length; i++) {
      out[fKeys[i]] = fallback[fKeys[i]];
    }
  }
  if (primary && typeof primary === "object") {
    const pKeys = Object.keys(primary);
    for (let i = 0; i < pKeys.length; i++) {
      out[pKeys[i]] = primary[pKeys[i]];
    }
  }
  return out;
}

function safeDecodeFormComponent(str) {
  if (str === null || str === undefined) return "";
  const plusAsSpace = String(str).replace(/\+/g, " ");
  try {
    return decodeURIComponent(plusAsSpace.replace(/%(?![0-9a-fA-F]{2})/g, "%25"));
  } catch (err) {
    return plusAsSpace;
  }
}

/**
 * Decodes URL-encoded fragments, HTML entities (e.g. &#x20;, &amp;),
 * and strips unnecessary escape characters / backslashes safely.
 */
function decodeAndCleanInput(value, decodePlus) {
  if (value === null || value === undefined) return "";
  let str = String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n?/g, "\n");

  if (decodePlus) {
    str = str.replace(/\+/g, " ");
  }

  if (/%[0-9a-fA-F]{2}/.test(str)) {
    try {
      str = decodeURIComponent(str.replace(/%(?![0-9a-fA-F]{2})/g, "%25"));
    } catch (err) {
      // Keep original string if malformed percent sequence
    }
  }

  str = decodeHtmlEntities(str);

  // Strip unnecessary escape backslashes and literal newline artifacts
  str = str
    .replace(/\\r\\n|\\n/g, "\n")
    .replace(/\\(["'])/g, "$1")
    .replace(/\\\\/g, "\\")
    .replace(/\\\n/g, "\n")
    .replace(/\\$/g, "");

  return str.trim();
}

function decodeHtmlEntities(str) {
  const named = {
    "&nbsp;": " ",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'"
  };

  return str
    .replace(/&(nbsp|amp|lt|gt|quot|apos);/gi, function (match) {
      return named[match.toLowerCase()] || match;
    })
    .replace(/&#x([0-9a-fA-F]{1,6});/g, function (match, hex) {
      const code = parseInt(hex, 16);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&#(\d{1,7});/g, function (match, dec) {
      const code = parseInt(dec, 10);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    });
}

/**
 * Sends a clean, responsive HTML notification email with a plain-text fallback.
 * Strictly guards against email header injection and HTML injection.
 */
function sendInquiryNotificationEmail(inquiry) {
  const recipient = resolveNotificationRecipient();
  if (!recipient || !isValidEmail(recipient)) {
    Logger.log("Email notification skipped: recipient email is invalid.");
    return false;
  }

  const clientName = safeDisplayValue(inquiry.fullName, "Website Visitor");
  const clientEmail = isValidEmail(inquiry.email) ? sanitizeEmailHeader(inquiry.email) : "";
  const clientPhone = safeDisplayValue(inquiry.phone, "Not provided");
  const inquiryType = safeDisplayValue(inquiry.inquiryType, "General inquiry");
  const inquirySubject = safeDisplayValue(inquiry.subject, inquiryType + " Inquiry");
  const inquiryMessage = safeDisplayValue(inquiry.message, "(No message provided)");
  const submissionId = safeDisplayValue(inquiry.submissionId, "Recorded");
  const dateTime = safeDisplayValue(inquiry.dateTime, formatDateTime(new Date()));

  const emailSubject = sanitizeEmailHeader("New Portfolio Inquiry \u2013 " + inquiryType);

  const plainBody = [
    "NEW PORTFOLIO INQUIRY",
    "",
    "Hello Sarthak,",
    "",
    "You have received a new inquiry through your portfolio website.",
    "",
    "CLIENT DETAILS",
    "Name: " + clientName,
    "Email: " + (clientEmail || "Not provided"),
    "Phone: " + clientPhone,
    "",
    "INQUIRY DETAILS",
    "Service: " + inquiryType,
    "Subject: " + inquirySubject,
    "Message: " + inquiryMessage,
    "",
    "SUBMISSION REFERENCE",
    "Submission ID: " + submissionId,
    "Date & Time: " + dateTime,
    "",
    "RESPONSE",
    "You can reply directly to this email to contact the client.",
    "",
    "Regards,",
    "Portfolio Contact System"
  ].join("\n");

  const escName = escapeHtml(clientName);
  const escEmail = escapeHtml(clientEmail || "Not provided");
  const escPhone = escapeHtml(clientPhone);
  const escType = escapeHtml(inquiryType);
  const escSubject = escapeHtml(inquirySubject);
  const escMessageHtml = escapeHtml(inquiryMessage).replace(/\n/g, "<br>");
  const escSubmissionId = escapeHtml(submissionId);
  const escDateTime = escapeHtml(dateTime);

  const emailLinkHtml = clientEmail
    ? '<a href="mailto:' + escapeHtml(encodeURIComponent(clientEmail).replace(/%40/g, "@")) + '" style="color:#6d28d9;text-decoration:none;font-weight:600;">' + escEmail + "</a>"
    : escEmail;

  const phoneLinkHtml = inquiry.phone && inquiry.phone !== "Not provided"
    ? '<a href="tel:' + escapeHtml(inquiry.phone.replace(/[^\d+]/g, "")) + '" style="color:#18181b;text-decoration:none;">' + escPhone + "</a>"
    : '<span style="color:#71717a;">Not provided</span>';

  const htmlBody = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>',
    '<body style="margin:0;padding:0;background-color:#f4f4f8;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">',
    '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f4f8;padding:28px 14px;">',
    '    <tr>',
    '      <td align="center">',
    '        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e4e4e7;box-shadow:0 4px 18px rgba(17,17,24,0.06);">',
    '          <tr>',
    '            <td style="background:linear-gradient(135deg,#ec4899 0%,#8b5cf6 100%);padding:22px 28px;">',
    '              <p style="margin:0;font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#fdf2f8;font-weight:700;">NEW PORTFOLIO INQUIRY</p>',
    '              <h1 style="margin:6px 0 0;font-size:21px;line-height:1.3;color:#ffffff;font-weight:700;">' + escType + '</h1>',
    '            </td>',
    '          </tr>',
    '          <tr>',
    '            <td style="padding:26px 28px 20px;">',
    '              <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#18181b;">Hello Sarthak,</p>',
    '              <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#3f3f46;">You have received a new inquiry through your portfolio website.</p>',
    '              <p style="margin:0 0 10px;font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#6d28d9;font-weight:700;">CLIENT DETAILS</p>',
    '              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#faf9fc;border:1px solid #ece9f5;border-radius:10px;margin-bottom:22px;">',
    '                <tr><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:13px;color:#71717a;width:96px;font-weight:600;">Name</td><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:14px;color:#18181b;font-weight:600;">' + escName + '</td></tr>',
    '                <tr><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:13px;color:#71717a;font-weight:600;">Email</td><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:14px;">' + emailLinkHtml + '</td></tr>',
    '                <tr><td style="padding:12px 16px;font-size:13px;color:#71717a;font-weight:600;">Phone</td><td style="padding:12px 16px;font-size:14px;">' + phoneLinkHtml + '</td></tr>',
    '              </table>',
    '              <p style="margin:0 0 10px;font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#6d28d9;font-weight:700;">INQUIRY DETAILS</p>',
    '              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#faf9fc;border:1px solid #ece9f5;border-radius:10px;margin-bottom:22px;">',
    '                <tr><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:13px;color:#71717a;width:96px;font-weight:600;">Service</td><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:14px;color:#18181b;font-weight:600;">' + escType + '</td></tr>',
    '                <tr><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:13px;color:#71717a;font-weight:600;">Subject</td><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:14px;color:#18181b;">' + escSubject + '</td></tr>',
    '                <tr><td style="padding:14px 16px;font-size:13px;color:#71717a;vertical-align:top;font-weight:600;">Message</td><td style="padding:14px 16px;font-size:14px;line-height:1.65;color:#27272a;">' + escMessageHtml + '</td></tr>',
    '              </table>',
    '              <p style="margin:0 0 8px;font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#6d28d9;font-weight:700;">RESPONSE</p>',
    '              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#3f3f46;">You can reply directly to this email to contact the client.</p>',
    '              <p style="margin:0;font-size:14px;line-height:1.6;color:#18181b;">Regards,<br><strong>Portfolio Contact System</strong></p>',
    '            </td>',
    '          </tr>',
    '          <tr>',
    '            <td style="background-color:#fafafa;border-top:1px solid #e4e4e7;padding:14px 28px;font-size:12px;color:#71717a;">',
    '              ID: ' + escSubmissionId + ' &nbsp;&bull;&nbsp; Received: ' + escDateTime,
    '            </td>',
    '          </tr>',
    '        </table>',
    '      </td>',
    '    </tr>',
    '  </table>',
    '</body>',
    '</html>'
  ].join("\n");

  const mailOptions = {
    to: recipient,
    subject: emailSubject,
    body: plainBody,
    htmlBody: htmlBody,
    name: "Portfolio Contact System"
  };

  if (clientEmail && isValidEmail(clientEmail)) {
    mailOptions.replyTo = clientEmail;
  }

  MailApp.sendEmail(mailOptions);
  return true;
}

function resolveNotificationRecipient() {
  const configured = sanitizeEmailHeader(NOTIFICATION_EMAIL);
  if (configured && isValidEmail(configured)) {
    return configured;
  }
  const ownerEmail = Session.getEffectiveUser().getEmail();
  return sanitizeEmailHeader(ownerEmail);
}

function sanitizeEmailHeader(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[\r\n\0\u0000-\u001F\u007F]/g, " ").trim();
}

function safeDisplayValue(value, fallback) {
  const str = decodeAndCleanInput(value, false);
  return str || fallback;
}

function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Opens the spreadsheet, locates/initializes the Contacts tab,
 * and strictly verifies that row 1 matches EXPECTED_HEADERS (9 columns).
 */
function getValidatedContactsSheet() {
  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  } catch (err) {
    Logger.log("Spreadsheet open failed: " + (err && err.message ? err.message : err));
    throw new Error("INTERNAL_SHEET_OPEN_FAILED");
  }

  let sheet = spreadsheet.getSheetByName(SHEET_TAB_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_TAB_NAME);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(EXPECTED_HEADERS);

    const headerRange = sheet.getRange(1, 1, 1, EXPECTED_HEADERS.length);
    headerRange.setFontWeight("bold");
    headerRange.setBackground("#111118");
    headerRange.setFontColor("#FAF9FC");
    headerRange.setHorizontalAlignment("center");
    headerRange.setVerticalAlignment("middle");
    sheet.setFrozenRows(1);
    sheet.setRowHeight(1, 36);
    return sheet;
  }

  // Verify existing sheet has exactly 9 expected column headers
  const lastCol = sheet.getLastColumn();
  if (lastCol !== EXPECTED_HEADERS.length) {
    Logger.log(
      "Contacts sheet header count mismatch. Expected " +
      EXPECTED_HEADERS.length +
      " columns, found " +
      lastCol
    );
    throw new Error("INTERNAL_SHEET_SCHEMA_MISMATCH");
  }

  const headerRow = sheet.getRange(1, 1, 1, EXPECTED_HEADERS.length).getValues()[0];
  for (let i = 0; i < EXPECTED_HEADERS.length; i++) {
    const actualHeader = cleanText(headerRow[i]);
    if (actualHeader !== EXPECTED_HEADERS[i]) {
      Logger.log(
        "Contacts sheet header mismatch at column " + (i + 1) +
        ". Expected '" + EXPECTED_HEADERS[i] + "', found '" + actualHeader + "'"
      );
      throw new Error("INTERNAL_SHEET_SCHEMA_MISMATCH");
    }
  }

  return sheet;
}

/**
 * Helpers
 */
function isSpreadsheetConfigured() {
  return Boolean(
    SPREADSHEET_ID &&
    SPREADSHEET_ID !== "PASTE_YOUR_SPREADSHEET_ID_HERE" &&
    SPREADSHEET_ID.trim().length > 10
  );
}

function cleanText(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

function sanitizeCell(value) {
  const str = cleanText(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str; // Prevent Google Sheets formula injection
  }
  return str;
}

function isValidEmail(email) {
  if (!email) return false;
  const cleaned = String(email).trim();
  if (/[\r\n\0]/.test(cleaned)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned);
}

function isValidOptionalPhone(phone) {
  if (phone.length > LIMITS.phoneMax) return false;
  if (!/^[+\d\s().-]+$/.test(phone)) return false;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

function matchAllowedInquiryType(value) {
  const target = value.toLowerCase();
  for (let i = 0; i < ALLOWED_INQUIRY_TYPES.length; i++) {
    if (ALLOWED_INQUIRY_TYPES[i].toLowerCase() === target) {
      return ALLOWED_INQUIRY_TYPES[i];
    }
  }
  return null;
}

function looksLikeSpam(message) {
  const lower = message.toLowerCase();
  const spamPatterns = [
    /\b(viagra|casino|forex|crypto\s+profit|seo\s+ranking|backlinks|payday\s+loan)\b/i,
    /https?:\/\/[^\s]+(?:\.ru|\.xyz|\.top|\.click)\b/i
  ];
  for (let i = 0; i < spamPatterns.length; i++) {
    if (spamPatterns[i].test(lower)) return true;
  }
  if (/([a-z0-9])\1{6,}/i.test(lower)) return true;
  if (lower.length > 24 && lower.indexOf(" ") === -1 && lower.indexOf("\n") === -1) return true;
  return false;
}

function generateSubmissionId() {
  const tz = Session.getScriptTimeZone() || "Asia/Kolkata";
  const datePart = Utilities.formatDate(new Date(), tz, "yyyyMMdd");
  const randomPart = Utilities.getUuid().replace(/-/g, "").slice(0, 6).toUpperCase();
  return "INQ-" + datePart + "-" + randomPart;
}

function formatDateTime(date) {
  const tz = Session.getScriptTimeZone() || "Asia/Kolkata";
  return Utilities.formatDate(date, tz, "yyyy-MM-dd HH:mm:ss z");
}

function shortHash(input) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input);
  return Utilities.base64EncodeWebSafe(digest).slice(0, 32);
}

function verifySharedSecret(provided) {
  const props = PropertiesService.getScriptProperties();
  const expected = String(props.getProperty("APPS_SCRIPT_SHARED_SECRET") || "").trim();
  const candidate = typeof provided === "string" ? provided.trim() : "";

  if (!expected || expected.length < 16 || !candidate) {
    return false;
  }

  // Constant-time-style comparison across the longer length
  const maxLen = Math.max(expected.length, candidate.length);
  let diff = expected.length ^ candidate.length;
  for (let i = 0; i < maxLen; i++) {
    const a = i < expected.length ? expected.charCodeAt(i) : 0;
    const b = i < candidate.length ? candidate.charCodeAt(i) : 0;
    diff |= a ^ b;
  }
  return diff === 0;
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
