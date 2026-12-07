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
 * ============================================================================
 */

// 1. Replace with your Google Spreadsheet ID (from the Sheet URL between /d/ and /edit)
const SPREADSHEET_ID = "PASTE_YOUR_SPREADSHEET_ID_HERE";

// 2. Target tab name inside the "Portfolio Leads" spreadsheet
const SHEET_TAB_NAME = "Contacts";

// 3. Exact expected column headers (order and text must match)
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

// 4. Strictly allowed inquiry categories
const ALLOWED_INQUIRY_TYPES = [
  "Freelance opportunity",
  "Website development",
  "UI/UX design",
  "Video editing",
  "Collaboration",
  "Internship opportunity",
  "General inquiry",
  "Other"
];

// 5. Input length limits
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

// 6. Rate-limit & duplicate-protection windows
const RATE_LIMIT_MAX_REQUESTS = 5;
const RATE_LIMIT_WINDOW_SECONDS = 600; // 10 minutes
const DUPLICATE_WINDOW_SECONDS = 180;  // 3 minutes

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
    timestamp: formatDateTime(new Date())
  });
}

/**
 * Form submission endpoint (HTTP POST)
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({
        ok: false,
        error: "Empty request body. Send a valid JSON payload."
      });
    }

    let data;
    try {
      data = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonResponse({
        ok: false,
        error: "Malformed JSON payload."
      });
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return jsonResponse({
        ok: false,
        error: "Invalid payload format. Expected a JSON object."
      });
    }

    // Optional health-check action
    if (data.action === "ping") {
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

    // 2. Normalize and extract user-supplied fields
    const rawFullName = cleanText(data.fullName !== undefined ? data.fullName : data.name);
    const rawEmail = cleanText(data.email).toLowerCase();
    const rawPhone = cleanText(data.phone);
    const rawInquiryType = cleanText(data.inquiryType || data.projectType);
    const rawSubject = cleanText(data.subject);
    const rawMessage = cleanText(data.message);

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

    if (!rawSubject || rawSubject.length < LIMITS.subjectMin || rawSubject.length > LIMITS.subjectMax) {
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
        rawEmail + "|" + inquiryType.toLowerCase() + "|" + rawSubject.toLowerCase() + "|" + rawMessage.toLowerCase()
      );
      if (cache.get(duplicateKey)) {
        return jsonResponse({
          ok: false,
          duplicate: true,
          error: "Duplicate submission detected. Your message was already recorded."
        });
      }

      // 6. Always generate Submission ID, Date & Time, and Status strictly on the server
      const submissionId = generateSubmissionId();
      const dateTime = formatDateTime(new Date());
      const status = "New";

      const row = [
        sanitizeCell(submissionId),
        sanitizeCell(dateTime),
        sanitizeCell(rawFullName),
        sanitizeCell(rawEmail),
        rawPhone ? sanitizeCell(rawPhone) : "Not provided",
        sanitizeCell(inquiryType),
        sanitizeCell(rawSubject),
        sanitizeCell(rawMessage),
        status
      ];

      // 7. Open and validate the Contacts sheet schema before writing
      const sheet = getValidatedContactsSheet();
      sheet.appendRow(row);
      const rowNumber = sheet.getLastRow();

      // 8. Persist rate-limit & duplicate keys atomically under the same lock
      cache.put(rateKey, String(recentCount + 1), RATE_LIMIT_WINDOW_SECONDS);
      cache.put(duplicateKey, "1", DUPLICATE_WINDOW_SECONDS);

      return jsonResponse({
        ok: true,
        message: "Inquiry saved successfully.",
        submissionId: submissionId,
        dateTime: dateTime,
        status: status,
        rowNumber: rowNumber
      });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    Logger.log("doPost internal error: " + (err && err.stack ? err.stack : err));
    return jsonResponse({
      ok: false,
      error: "Unable to process your inquiry right now. Please try again later."
    });
  }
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
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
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

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
