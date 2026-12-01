import crypto from "crypto";

const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const DEFAULT_TAB_NAME = "Inquiries";

const SHEET_HEADERS = [
  "Submission ID",
  "Date and time",
  "Full name",
  "Email address",
  "Phone number",
  "Inquiry type",
  "Subject",
  "Message",
  "Submission status",
];

// In-memory OAuth2 access token cache
let tokenCache = {
  accessToken: null,
  expiresAt: 0,
};

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function getServiceAccountConfig() {
  const clientEmail = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "").trim();
  const rawPrivateKey = (process.env.GOOGLE_PRIVATE_KEY || "").trim();
  const spreadsheetId = (process.env.GOOGLE_SHEETS_SPREADSHEET_ID || "").trim();
  const tabName = (process.env.GOOGLE_SHEETS_TAB_NAME || DEFAULT_TAB_NAME).trim() || DEFAULT_TAB_NAME;

  if (!clientEmail || !rawPrivateKey || !spreadsheetId) {
    return null;
  }

  // Normalize escaped newlines often passed via .env or hosting dashboards
  const privateKey = rawPrivateKey.replace(/\\n/g, "\n");
  if (!privateKey.includes("BEGIN PRIVATE KEY") && !privateKey.includes("BEGIN RSA PRIVATE KEY")) {
    return null;
  }

  return { clientEmail, privateKey, spreadsheetId, tabName };
}

function getAppsScriptFallbackUrl() {
  const raw = (process.env.GOOGLE_APPS_SCRIPT_URL || "").trim();
  if (!raw) return null;
  if (/YOUR_DEPLOYMENT_ID|YOUR_COPIED_ID|YOUR_SCRIPT_ID|<[^>]+>/i.test(raw)) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === "https:" &&
      (parsed.hostname === "script.google.com" || parsed.hostname === "script.googleusercontent.com")
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function isGoogleSheetsConfigured() {
  return Boolean(getServiceAccountConfig() || getAppsScriptFallbackUrl());
}

async function getAccessToken(config) {
  const nowSec = Math.floor(Date.now() / 1000);
  if (tokenCache.accessToken && tokenCache.expiresAt - 60 > nowSec) {
    return tokenCache.accessToken;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: config.clientEmail,
      scope: SHEETS_SCOPE,
      aud: TOKEN_ENDPOINT,
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(config.privateKey));
  const assertion = `${signingInput}.${signature}`;

  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });

  const resp = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Google OAuth token exchange failed (${resp.status}): ${errText.slice(0, 200)}`);
  }

  const json = await resp.json();
  if (!json.access_token) {
    throw new Error("Google OAuth token response did not include access_token.");
  }

  tokenCache = {
    accessToken: json.access_token,
    expiresAt: nowSec + (Number(json.expires_in) || 3600),
  };

  return tokenCache.accessToken;
}

async function ensureSheetTabAndHeaders(config, accessToken) {
  const baseApi = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(config.spreadsheetId)}`;
  const authHeaders = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
  };

  // 1. Check spreadsheet tabs
  const metaResp = await fetch(`${baseApi}?fields=sheets.properties.title`, {
    headers: authHeaders,
  });

  if (!metaResp.ok) {
    const errText = await metaResp.text().catch(() => "");
    throw new Error(`Unable to read Google Spreadsheet (${metaResp.status}): ${errText.slice(0, 200)}`);
  }

  const metaJson = await metaResp.json();
  const tabExists = Array.isArray(metaJson.sheets)
    ? metaJson.sheets.some((s) => s?.properties?.title === config.tabName)
    : false;

  if (!tabExists) {
    const createResp = await fetch(`${baseApi}:batchUpdate`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        requests: [{ addSheet: { properties: { title: config.tabName } } }],
      }),
    });
    if (!createResp.ok) {
      const errText = await createResp.text().catch(() => "");
      throw new Error(`Unable to create sheet tab "${config.tabName}" (${createResp.status}): ${errText.slice(0, 200)}`);
    }
  }

  // 2. Check if header row is populated
  const headerRange = `${config.tabName}!A1:I1`;
  const checkResp = await fetch(
    `${baseApi}/values/${encodeURIComponent(headerRange)}`,
    { headers: authHeaders }
  );
  if (!checkResp.ok) {
    const errText = await checkResp.text().catch(() => "");
    throw new Error(`Unable to inspect header row (${checkResp.status}): ${errText.slice(0, 200)}`);
  }

  const checkJson = await checkResp.json();
  const hasHeaders = Array.isArray(checkJson.values) && checkJson.values.length > 0 && checkJson.values[0].length > 0;

  if (!hasHeaders) {
    const writeHeaderResp = await fetch(
      `${baseApi}/values/${encodeURIComponent(headerRange)}?valueInputOption=RAW`,
      {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({
          range: headerRange,
          majorDimension: "ROWS",
          values: [SHEET_HEADERS],
        }),
      }
    );
    if (!writeHeaderResp.ok) {
      const errText = await writeHeaderResp.text().catch(() => "");
      throw new Error(`Unable to write sheet headers (${writeHeaderResp.status}): ${errText.slice(0, 200)}`);
    }
  }
}

export async function saveInquiryToGoogleSheets(record) {
  const serviceConfig = getServiceAccountConfig();

  if (serviceConfig) {
    const accessToken = await getAccessToken(serviceConfig);
    await ensureSheetTabAndHeaders(serviceConfig, accessToken);

    const appendRange = `${serviceConfig.tabName}!A:I`;
    const rowValues = [
      record.submissionId,
      record.dateTime,
      record.fullName,
      record.email,
      record.phone,
      record.inquiryType,
      record.subject,
      record.message,
      record.status,
    ];

    const appendUrl =
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(serviceConfig.spreadsheetId)}` +
      `/values/${encodeURIComponent(appendRange)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;

    const resp = await fetch(appendUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        range: appendRange,
        majorDimension: "ROWS",
        values: [rowValues],
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`Google Sheets append failed (${resp.status}): ${errText.slice(0, 200)}`);
    }

    const result = await resp.json();
    return {
      configured: true,
      backend: "google_sheets_api",
      updatedRange: result?.updates?.updatedRange || appendRange,
    };
  }

  // Optional fallback: server-side Apps Script relay URL (never exposed to frontend)
  const appsScriptUrl = getAppsScriptFallbackUrl();
  if (appsScriptUrl) {
    const resp = await fetch(appsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "submit",
        submissionId: record.submissionId,
        dateTime: record.dateTime,
        name: record.fullName,
        email: record.email,
        phone: record.phone,
        projectType: record.inquiryType,
        inquiryType: record.inquiryType,
        subject: record.subject,
        message: record.message,
        status: record.status,
      }),
    });

    if (!resp.ok) {
      throw new Error(`Google Apps Script endpoint returned HTTP ${resp.status}`);
    }

    const text = await resp.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error("Google Apps Script endpoint returned a non-JSON response.");
    }

    if (!json?.ok) {
      throw new Error(json?.error || "Google Apps Script rejected the submission.");
    }

    return {
      configured: true,
      backend: "google_apps_script",
      rowNumber: json.rowNumber || null,
    };
  }

  return {
    configured: false,
    backend: "unconfigured",
  };
}
