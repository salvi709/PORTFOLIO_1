/**
 * Server-side Google Sheets Database Service
 * Architecture: Portfolio Contact Form -> /api/inquiry -> Google Sheets API v4 -> Private "Portfolio Database" (Sheet1)
 *
 * Primary Auth: Owner-controlled Google Service Account (RS256 JWT -> OAuth2 access_token)
 * Zero end-user Google sign-in required; all credentials & spreadsheet IDs stay strictly on the server.
 */
import crypto from "crypto";

const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";

export const EXPECTED_SHEET_HEADERS = [
  "Submission ID",
  "Date",
  "Time",
  "Full Name",
  "Email Address",
  "Phone Number",
  "Inquiry Type",
  "Message",
  "Submission Status",
];

const PLACEHOLDER_REGEX =
  /YOUR_DEPLOYMENT_ID|YOUR_COPIED_ID|YOUR_SCRIPT_ID|YOUR_SPREADSHEET_ID|REPLACE_ME|<[^>]+>/i;

// In-memory short-lived access token cache (never exposed to browser or persisted on disk)
let cachedToken = {
  accessToken: null,
  expiresAt: 0,
  cacheKey: "",
};

function stripQuotes(val) {
  let s = String(val || "").trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function tryDecodeBase64Utf8(raw) {
  const cleaned = stripQuotes(raw).replace(/\s+/g, "");
  if (cleaned.length < 32 || !/^[A-Za-z0-9+/=_-]+$/.test(cleaned)) {
    return null;
  }
  try {
    const normalized = cleaned.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = Buffer.from(normalized, "base64").toString("utf8").trim();
    return decoded || null;
  } catch {
    return null;
  }
}

function normalizePrivateKey(rawKey) {
  if (!rawKey) return "";
  let key = stripQuotes(rawKey).replace(/\\+n/g, "\n").replace(/\r\n?/g, "\n").trim();

  if (!key.includes("BEGIN PRIVATE KEY") && !key.includes("BEGIN RSA PRIVATE KEY")) {
    const decoded = tryDecodeBase64Utf8(key);
    if (decoded && (decoded.includes("BEGIN PRIVATE KEY") || decoded.includes("BEGIN RSA PRIVATE KEY"))) {
      key = decoded.replace(/\\+n/g, "\n").replace(/\r\n?/g, "\n").trim();
    }
  }

  // If pasted into a single-line secret input where newlines turned into spaces, reconstruct valid 64-char PEM lines
  const match = key.match(
    /(-----BEGIN (?:RSA )?PRIVATE KEY-----)([\s\S]+?)(-----END (?:RSA )?PRIVATE KEY-----)/
  );
  if (match) {
    const header = match[1];
    const body = match[2].replace(/\s+/g, "");
    const footer = match[3];
    const lines = body.match(/.{1,64}/g) || [];
    return `${header}\n${lines.join("\n")}\n${footer}\n`;
  }

  return key;
}

export function extractSpreadsheetId(rawValue) {
  const raw = stripQuotes(rawValue);
  if (!raw || PLACEHOLDER_REGEX.test(raw)) return null;

  const urlMatch = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }

  if (/^[a-zA-Z0-9-_]{15,128}$/.test(raw)) {
    return raw;
  }

  return null;
}

function resolveServiceAccountJson(env) {
  for (const candidate of [
    env.GOOGLE_SERVICE_ACCOUNT_JSON,
    env.GOOGLE_CREDENTIALS_JSON,
    env.GOOGLE_PRIVATE_KEY,
    env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  ]) {
    if (!candidate) continue;
    let raw = stripQuotes(candidate);
    if (!raw.startsWith("{")) {
      const decoded = tryDecodeBase64Utf8(raw);
      if (decoded && decoded.startsWith("{")) {
        raw = decoded;
      } else {
        continue;
      }
    }
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.client_email && parsed?.private_key) {
        return {
          clientEmail: stripQuotes(parsed.client_email),
          privateKey: normalizePrivateKey(parsed.private_key),
        };
      }
    } catch {
      // Ignore non-JSON strings
    }
  }
  return null;
}

function getAppsScriptUrlInfo(env = process.env) {
  const raw = stripQuotes(env.GOOGLE_APPS_SCRIPT_URL);
  if (!raw) {
    return { url: null, reason: "missing_apps_script_url" };
  }
  if (PLACEHOLDER_REGEX.test(raw)) {
    return { url: null, reason: "placeholder_apps_script_url" };
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") {
      return { url: null, reason: "invalid_apps_script_protocol" };
    }
    if (
      parsed.hostname !== "script.google.com" &&
      parsed.hostname !== "script.googleusercontent.com"
    ) {
      return { url: null, reason: "invalid_apps_script_host" };
    }
    if (parsed.pathname.endsWith("/dev")) {
      return { url: null, reason: "apps_script_dev_url_not_allowed" };
    }
    if (
      parsed.hostname === "script.google.com" &&
      !/\/exec\/?$/.test(parsed.pathname)
    ) {
      return { url: null, reason: "apps_script_url_must_end_in_exec" };
    }
    return { url: parsed.toString(), reason: "ok" };
  } catch {
    return { url: null, reason: "invalid_apps_script_url" };
  }
}

export function getGoogleSheetsConfigDiagnostics(env = process.env) {
  const rawSpreadsheetId =
    env.GOOGLE_SHEETS_SPREADSHEET_ID || env.GOOGLE_SPREADSHEET_ID || env.SPREADSHEET_ID;
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);

  const jsonCreds = resolveServiceAccountJson(env);
  const clientEmail = jsonCreds?.clientEmail || stripQuotes(env.GOOGLE_SERVICE_ACCOUNT_EMAIL);
  const privateKey = jsonCreds?.privateKey || normalizePrivateKey(env.GOOGLE_PRIVATE_KEY);

  const validServiceAccountEmail = Boolean(
    clientEmail && /^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/i.test(clientEmail)
  );
  const validPrivateKeyPem = Boolean(
    privateKey &&
      (privateKey.includes("BEGIN PRIVATE KEY") || privateKey.includes("BEGIN RSA PRIVATE KEY"))
  );
  const appsScriptInfo = getAppsScriptUrlInfo(env);
  const hasAppsScriptUrl = Boolean(appsScriptInfo.url);
  const serviceAccountReady = Boolean(
    spreadsheetId && validServiceAccountEmail && validPrivateKeyPem
  );

  let reason = "ok";
  if (serviceAccountReady || hasAppsScriptUrl) {
    reason = "ok";
  } else if (!spreadsheetId && appsScriptInfo.reason !== "missing_apps_script_url") {
    reason = appsScriptInfo.reason;
  } else if (!spreadsheetId) {
    reason = rawSpreadsheetId ? "invalid_spreadsheet_id" : "missing_spreadsheet_id";
  } else if (!clientEmail) {
    reason = "missing_service_account_email";
  } else if (!validServiceAccountEmail) {
    reason = "invalid_service_account_email_domain";
  } else if (!privateKey) {
    reason = "missing_private_key";
  } else if (!validPrivateKeyPem) {
    reason = "invalid_private_key_pem";
  }

  return {
    configured: Boolean(serviceAccountReady || hasAppsScriptUrl),
    backend: serviceAccountReady
      ? "google_sheets_api"
      : hasAppsScriptUrl
        ? "google_apps_script"
        : "unconfigured",
    hasSpreadsheetId: Boolean(spreadsheetId),
    hasClientEmail: Boolean(clientEmail),
    validServiceAccountEmail,
    hasPrivateKey: Boolean(privateKey),
    validPrivateKeyPem,
    hasAppsScriptUrl,
    hasLegacyUrl: hasAppsScriptUrl,
    appsScriptUrlReason: appsScriptInfo.reason,
    reason,
  };
}

export function getServiceAccountConfig(env = process.env) {
  const spreadsheetId = extractSpreadsheetId(
    env.GOOGLE_SHEETS_SPREADSHEET_ID || env.GOOGLE_SPREADSHEET_ID || env.SPREADSHEET_ID
  );
  const tabName = stripQuotes(env.GOOGLE_SHEETS_TAB_NAME || "Sheet1") || "Sheet1";

  const jsonCreds = resolveServiceAccountJson(env);
  const clientEmail = jsonCreds?.clientEmail || stripQuotes(env.GOOGLE_SERVICE_ACCOUNT_EMAIL);
  const privateKey = jsonCreds?.privateKey || normalizePrivateKey(env.GOOGLE_PRIVATE_KEY);

  if (!spreadsheetId || !clientEmail || !privateKey) {
    return null;
  }

  // Must be a Google Service Account email (e.g. name@project.iam.gserviceaccount.com), not a personal Gmail address
  if (!/^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/i.test(clientEmail)) {
    return null;
  }

  if (!privateKey.includes("BEGIN PRIVATE KEY") && !privateKey.includes("BEGIN RSA PRIVATE KEY")) {
    return null;
  }

  return {
    spreadsheetId,
    tabName,
    clientEmail,
    privateKey,
  };
}

function getLegacyAppsScriptUrl(env = process.env) {
  return getAppsScriptUrlInfo(env).url;
}

export function isGoogleSheetsConfigured(env = process.env) {
  return Boolean(getServiceAccountConfig(env) || getAppsScriptUrlInfo(env).url);
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

export function createServiceAccountJwt({ clientEmail, privateKey, nowSeconds = Math.floor(Date.now() / 1000) }) {
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: SHEETS_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    })
  );
  const unsigned = `${header}.${claimSet}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const signature = signer
    .sign(privateKey, "base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  return `${unsigned}.${signature}`;
}

async function getServiceAccountAccessToken(config, fetchImpl = fetch, tokenUrl = OAUTH_TOKEN_URL) {
  const keyFingerprint = crypto
    .createHash("sha256")
    .update(`${config.clientEmail}:${config.privateKey.slice(0, 64)}`)
    .digest("hex");

  if (
    cachedToken.accessToken &&
    cachedToken.cacheKey === keyFingerprint &&
    Date.now() < cachedToken.expiresAt - 120_000
  ) {
    return cachedToken.accessToken;
  }

  const assertion = createServiceAccountJwt({
    clientEmail: config.clientEmail,
    privateKey: config.privateKey,
  });

  const resp = await fetchImpl(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    signal: AbortSignal.timeout(12000),
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
  });

  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json?.access_token) {
    const oauthReason = [json?.error, json?.error_description].filter(Boolean).join(": ");
    throw new Error(
      `Google OAuth2 token exchange failed (HTTP ${resp.status}${oauthReason ? ` - ${oauthReason}` : ""}). Confirm GOOGLE_SERVICE_ACCOUNT_EMAIL matches the exact 'client_email' (...iam.gserviceaccount.com) and GOOGLE_PRIVATE_KEY matches 'private_key' from your JSON key.`
    );
  }

  const ttlMs = (Number(json.expires_in) || 3600) * 1000;
  cachedToken = {
    accessToken: json.access_token,
    expiresAt: Date.now() + ttlMs,
    cacheKey: keyFingerprint,
  };

  return json.access_token;
}

export function resetTokenCacheForTesting() {
  cachedToken = { accessToken: null, expiresAt: 0, cacheKey: "" };
}

function quoteSheetName(tabName) {
  return `'${String(tabName).replace(/'/g, "''")}'`;
}

export async function appendRowViaSheetsApi(
  config,
  rowValues,
  {
    fetchImpl = fetch,
    sheetsApiBase = SHEETS_API_BASE,
    tokenUrl = OAUTH_TOKEN_URL,
  } = {}
) {
  const accessToken = await getServiceAccountAccessToken(config, fetchImpl, tokenUrl);
  const quotedTab = quoteSheetName(config.tabName);
  const headerRange = encodeURIComponent(`${quotedTab}!A1:I1`);
  const appendRange = encodeURIComponent(`${quotedTab}!A:I`);

  // 1. Check row 1 headers so we initialize Sheet1 cleanly if blank, never overwriting existing rows
  const headerCheckResp = await fetchImpl(
    `${sheetsApiBase}/${encodeURIComponent(config.spreadsheetId)}/values/${headerRange}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(12000),
    }
  );

  if (!headerCheckResp.ok) {
    if (headerCheckResp.status === 403) {
      throw new Error(
        "Google Sheets permission denied (HTTP 403). Share 'Portfolio Database' with your Service Account email as Editor and enable the Google Sheets API."
      );
    }
    if (headerCheckResp.status === 404) {
      throw new Error(
        "Spreadsheet or worksheet tab not found (HTTP 404). Verify GOOGLE_SHEETS_SPREADSHEET_ID and worksheet tab name."
      );
    }
    throw new Error(`Google Sheets read check failed (HTTP ${headerCheckResp.status}).`);
  }

  const headerData = await headerCheckResp.json().catch(() => ({}));
  const existingHeaders = headerData?.values?.[0] || [];
  const hasAnyHeader = existingHeaders.some((cell) => String(cell || "").trim().length > 0);

  if (!hasAnyHeader) {
    const initResp = await fetchImpl(
      `${sheetsApiBase}/${encodeURIComponent(config.spreadsheetId)}/values/${headerRange}?valueInputOption=RAW`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          range: `${quotedTab}!A1:I1`,
          majorDimension: "ROWS",
          values: [EXPECTED_SHEET_HEADERS],
        }),
      }
    );

    if (!initResp.ok) {
      throw new Error(`Failed to initialize worksheet headers (HTTP ${initResp.status}).`);
    }
  }

  // 2. Append inquiry as a brand-new row using INSERT_ROWS + RAW (preserves special chars & prevents formula execution)
  const appendResp = await fetchImpl(
    `${sheetsApiBase}/${encodeURIComponent(config.spreadsheetId)}/values/${appendRange}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        majorDimension: "ROWS",
        values: [rowValues],
      }),
    }
  );

  const appendJson = await appendResp.json().catch(() => null);
  if (!appendResp.ok || !appendJson?.updates?.updatedRows) {
    throw new Error(
      `Google Sheets append failed (HTTP ${appendResp.status}). Confirm Editor access on 'Portfolio Database'.`
    );
  }

  const updatedRange = String(appendJson.updates.updatedRange || "");
  const rowMatch = updatedRange.match(/![A-Z]+(\d+):/i);

  return {
    configured: true,
    backend: "google_sheets_api",
    rowNumber: rowMatch ? Number(rowMatch[1]) : null,
  };
}

async function postToAppsScript(appsScriptUrl, payload, fetchImpl = fetch) {
  const startTime = Date.now();
  const originalUrl = new URL(appsScriptUrl);
  
  const resp = await fetchImpl(appsScriptUrl, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    signal: AbortSignal.timeout(9000),
    body: JSON.stringify(payload),
  });
  
  const duration = Date.now() - startTime;
  let finalUrl = originalUrl;
  if (resp.url) {
    try {
      finalUrl = new URL(resp.url, appsScriptUrl);
    } catch {
      finalUrl = originalUrl;
    }
  }
  
  const locationHeader = resp.headers.get("location");
  let locationOrigin = null;
  if (locationHeader) {
    try {
      locationOrigin = new URL(locationHeader, appsScriptUrl).origin;
    } catch {
      locationOrigin = null;
    }
  }
  
  // Log origin/status only — never log /macros/s/<deploymentId>/exec pathnames
  const diagnostics = {
    status: resp.status,
    redirected: resp.redirected,
    duration: `${duration}ms`,
    originalOrigin: originalUrl.origin,
    finalOrigin: finalUrl.origin,
    headers: {
      allow: resp.headers.get("allow"),
      contentType: resp.headers.get("content-type"),
    },
    ...(locationOrigin && { redirectOrigin: locationOrigin }),
  };
  
  console.log(`[sheets] Apps Script response:`, JSON.stringify(diagnostics));

  if (resp.url && resp.url.includes("accounts.google.com")) {
    throw new Error("Apps Script redirected to Google Sign-In. Set Web App access to 'Anyone'.");
  }

  if (!resp.ok) {
    throw new Error(`Apps Script returned HTTP ${resp.status}.`);
  }

  const text = await resp.text();
  const trimmed = text.trim();
  if (trimmed.startsWith("<")) {
    throw new Error("Apps Script returned HTML instead of JSON. Confirm the /exec URL and deployment permissions.");
  }

  let json;
  try {
    json = JSON.parse(trimmed);
  } catch {
    throw new Error("Apps Script returned invalid JSON output.");
  }

  return json;
}

async function saveViaAppsScript(appsScriptUrl, record, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const env = options.env || process.env;
  const sharedSecret = stripQuotes(env.APPS_SCRIPT_SHARED_SECRET || "");
  const derivedSubject =
    record.subject || `New Portfolio Inquiry - ${record.inquiryType || "General inquiry"}`;

  const basePayload = {
    action: "submit",
    fullName: record.fullName,
    name: record.fullName,
    email: record.email,
    phone: record.phone || "",
    inquiryType: record.inquiryType,
    projectType: record.inquiryType,
    subject: derivedSubject,
    message: record.message,
    skipEmail: Boolean(options.skipEmail),
    aiValidation: record.aiValidation || { classification: "RELEVANT" },
    ...(sharedSecret ? { sharedSecret } : {}),
  };

  let json = await postToAppsScript(appsScriptUrl, basePayload, fetchImpl);

  // Compatibility bridge: if the user's already-deployed Code.gs doesn't yet list "Graphic design"
  // in ALLOWED_INQUIRY_TYPES, retry once as "Other" with the category preserved in subject.
  if (
    !json?.ok &&
    record.inquiryType === "Graphic design" &&
    /invalid inquiry type/i.test(String(json?.error || ""))
  ) {
    console.warn("[sheets] Deployed Apps Script rejected 'Graphic design'; retrying as 'Other'. Update Code.gs to add 'Graphic design'.");
    json = await postToAppsScript(
      appsScriptUrl,
      {
        ...basePayload,
        inquiryType: "Other",
        projectType: "Other",
        subject: "Graphic Design Inquiry",
      },
      fetchImpl
    );
  }

  if (!json?.ok) {
    throw new Error(json?.error || "Apps Script rejected submission.");
  }

  return {
    configured: true,
    backend: "google_apps_script",
    submissionId: json.submissionId || record.submissionId,
    date: record.date,
    time: record.time,
    dateTime: json.dateTime || `${record.date} ${record.time}`,
    status: json.status || record.status || "New",
    rowNumber: json.rowNumber || null,
    emailSent: typeof json.emailSent === "boolean" ? json.emailSent : null,
  };
}

export async function saveInquiryToGoogleSheets(record, options = {}) {
  const env = options.env || process.env;
  const serviceAccountConfig = getServiceAccountConfig(env);

  if (serviceAccountConfig) {
    const rowValues = [
      record.submissionId,
      record.date,
      record.time,
      record.fullName,
      record.email,
      record.phone || "Not provided",
      record.inquiryType,
      record.message,
      record.status || "New",
    ];

    const res = await appendRowViaSheetsApi(serviceAccountConfig, rowValues, options);
    return {
      ...res,
      submissionId: record.submissionId,
      date: record.date,
      time: record.time,
      dateTime: `${record.date} ${record.time}`,
      status: record.status || "New",
      emailSent: null,
    };
  }

  const appsScriptUrl = getAppsScriptUrlInfo(env).url;
  if (appsScriptUrl) {
    return saveViaAppsScript(appsScriptUrl, record, options);
  }

  return {
    configured: false,
    backend: "unconfigured",
  };
}
