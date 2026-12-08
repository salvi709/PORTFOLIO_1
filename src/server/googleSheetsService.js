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
      if (parsed.pathname.endsWith("/dev")) {
        console.error(
          "[Google Sheets] GOOGLE_APPS_SCRIPT_URL ends with /dev. Use the deployed /exec Web App URL instead."
        );
        return null;
      }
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
      fullName: record.fullName,
      name: record.fullName,
      email: record.email,
      phone: record.phone || "",
      inquiryType: record.inquiryType,
      projectType: record.inquiryType,
      subject: record.subject,
      message: record.message,
      aiValidation: record.aiValidation || { classification: "RELEVANT" },
    }),
  });

  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(
        `Google Apps Script endpoint returned HTTP ${resp.status} (Unauthorized). Authorize the script in Apps Script and deploy with 'Execute as: Me' and 'Who has access: Anyone'.`
      );
    }
    throw new Error(`Google Apps Script endpoint returned HTTP ${resp.status}.`);
  }

  if (resp.url && resp.url.includes("accounts.google.com")) {
    throw new Error(
      "Google Apps Script redirected to Google Sign-In. Deploy the Web App with 'Execute as: Me' and 'Who has access: Anyone'."
    );
  }

  const text = await resp.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const trimmed = text.trim().toLowerCase();
    if (trimmed.startsWith("<!doctype") || trimmed.startsWith("<html")) {
      throw new Error(
        "Google Apps Script returned an HTML page instead of JSON. Authorize the script and deploy as a Web App with 'Who has access: Anyone'."
      );
    }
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
    submissionId: json.submissionId || record.submissionId,
    dateTime: json.dateTime || record.dateTime,
    status: json.status || record.status || "New",
    rowNumber: json.rowNumber || null,
    emailSent: Boolean(json.emailSent),
  };
}
