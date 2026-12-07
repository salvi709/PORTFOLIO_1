/**
 * Server-side Google Sheets Persistence via Google Apps Script Web App
 * Uses process.env.GOOGLE_APPS_SCRIPT_URL strictly on the server (never exposed to browser).
 */

const PLACEHOLDER_REGEX =
  /YOUR_DEPLOYMENT_ID|YOUR_COPIED_ID|YOUR_SCRIPT_ID|REPLACE_ME|<[^>]+>/i;

function getAppsScriptUrl() {
  const raw = (process.env.GOOGLE_APPS_SCRIPT_URL || "").trim();
  if (!raw || PLACEHOLDER_REGEX.test(raw)) {
    return null;
  }

  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === "https:" &&
      (parsed.hostname === "script.google.com" ||
        parsed.hostname === "script.googleusercontent.com")
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }

  return null;
}

export function isGoogleSheetsConfigured() {
  return Boolean(getAppsScriptUrl());
}

export async function saveInquiryToGoogleSheets(record) {
  const appsScriptUrl = getAppsScriptUrl();
  if (!appsScriptUrl) {
    return {
      configured: false,
      backend: "unconfigured",
    };
  }

  const resp = await fetch(appsScriptUrl, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    signal: AbortSignal.timeout(15000),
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
      aiValidation: record.aiValidation || { classification: "RELEVANT" },
    }),
  });

  if (!resp.ok) {
    throw new Error(`Google Apps Script endpoint returned HTTP ${resp.status}.`);
  }

  const text = await resp.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(
      "Google Apps Script returned a non-JSON response. Confirm the Web App is deployed with 'Who has access: Anyone'."
    );
  }

  if (!json?.ok) {
    throw new Error(
      json?.error || "Google Apps Script rejected the inquiry submission."
    );
  }

  return {
    configured: true,
    backend: "google_apps_script",
    rowNumber: json.rowNumber || null,
  };
}
