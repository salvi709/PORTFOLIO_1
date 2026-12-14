/**
 * Server-side Email Notification Service (Resend REST API via native fetch)
 * Zero extra npm dependencies. All API keys stay strictly in server-side env vars.
 *
 * Environment Variables:
 * - RESEND_API_KEY          (required to enable Resend delivery)
 * - RESEND_FROM_EMAIL       (sender address, e.g. "Portfolio <inquiries@yourdomain.com>" or verified Resend address)
 * - CONTACT_RECIPIENT_EMAIL (recipient inbox; falls back to portfolio owner address in profileConfig)
 */
import { profileConfig } from "../config/profileConfig.js";

const RESEND_API_URL = "https://api.resend.com/emails";
const PLACEHOLDER_REGEX = /REPLACE_ME|YOUR_API_KEY|YOUR_EMAIL|PASTE_YOUR|<your[^>]*>|<placeholder[^>]*>/i;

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

function sanitizeHeader(value) {
  return String(value || "")
    .replace(/[\r\n\0\u0000-\u001F\u007F]/g, " ")
    .trim();
}

function isValidEmailAddress(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && !/[\r\n\0]/.test(email);
}

function isValidFromAddress(fromValue) {
  const cleaned = sanitizeHeader(fromValue);
  if (!cleaned || PLACEHOLDER_REGEX.test(cleaned)) return false;
  if (isValidEmailAddress(cleaned)) return true;
  const angleMatch = cleaned.match(/^[^<>]+<([^<>]+)>$/);
  return Boolean(angleMatch && isValidEmailAddress(angleMatch[1].trim()));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getResendConfigDiagnostics(env = process.env) {
  const apiKey = stripQuotes(env.RESEND_API_KEY);
  const fromEmail = stripQuotes(env.RESEND_FROM_EMAIL);
  const recipientEmail =
    stripQuotes(env.CONTACT_RECIPIENT_EMAIL) || profileConfig.email;

  const hasApiKey = Boolean(apiKey);
  const validApiKey = hasApiKey && !PLACEHOLDER_REGEX.test(apiKey);
  const hasFromEmail = Boolean(fromEmail);
  const validFromEmail = hasFromEmail && isValidFromAddress(fromEmail);
  const hasValidRecipient = Boolean(recipientEmail && isValidEmailAddress(recipientEmail));

  let reason = "ok";
  if (!hasApiKey) reason = "missing_resend_api_key";
  else if (!validApiKey) reason = "placeholder_resend_api_key";
  else if (!hasFromEmail) reason = "missing_resend_from_email";
  else if (!validFromEmail) reason = "invalid_resend_from_email";
  else if (!hasValidRecipient) reason = "invalid_recipient_email";

  return {
    configured: Boolean(validApiKey && validFromEmail && hasValidRecipient),
    hasApiKey,
    validApiKey,
    hasFromEmail,
    validFromEmail,
    hasValidRecipient,
    reason,
  };
}

export function getResendConfig(env = process.env) {
  const apiKey = stripQuotes(env.RESEND_API_KEY);
  const fromEmail = stripQuotes(env.RESEND_FROM_EMAIL);
  const recipientEmail =
    stripQuotes(env.CONTACT_RECIPIENT_EMAIL) || profileConfig.email;

  if (!apiKey || PLACEHOLDER_REGEX.test(apiKey)) {
    return null;
  }

  if (!isValidFromAddress(fromEmail)) {
    return null;
  }

  if (!recipientEmail || !isValidEmailAddress(recipientEmail)) {
    return null;
  }

  return {
    apiKey,
    fromEmail: sanitizeHeader(fromEmail),
    recipientEmail: sanitizeHeader(recipientEmail),
  };
}

export function isResendConfigured(env = process.env) {
  return Boolean(getResendConfig(env));
}

export function buildInquiryEmailContent(inquiry) {
  const fullName = sanitizeHeader(inquiry.fullName) || "Website Visitor";
  const email = isValidEmailAddress(String(inquiry.email || "").trim())
    ? sanitizeHeader(inquiry.email)
    : "";
  const phone = sanitizeHeader(inquiry.phone) || "Not provided";
  const inquiryType = sanitizeHeader(inquiry.inquiryType) || "General inquiry";
  const subject =
    sanitizeHeader(inquiry.subject) || `New Portfolio Inquiry - ${inquiryType}`;
  const message = String(inquiry.message || "(No message provided)").trim();
  const submissionId = sanitizeHeader(inquiry.submissionId) || "Recorded";
  const dateTime = sanitizeHeader(inquiry.dateTime) || new Date().toISOString();

  const text = [
    "NEW PORTFOLIO INQUIRY",
    "",
    "Hello Sarthak,",
    "",
    "You have received a new inquiry through your portfolio website.",
    "",
    "CLIENT DETAILS",
    `Full Name: ${fullName}`,
    `Email: ${email || "Not provided"}`,
    `Phone: ${phone}`,
    "",
    "INQUIRY DETAILS",
    `Inquiry Type: ${inquiryType}`,
    `Subject: ${subject}`,
    `Message: ${message}`,
    "",
    "SUBMISSION REFERENCE",
    `Submission ID: ${submissionId}`,
    `Date & Time: ${dateTime}`,
    "",
    "You can reply directly to this email to reach the sender.",
  ].join("\n");

  const escName = escapeHtml(fullName);
  const escEmail = escapeHtml(email || "Not provided");
  const escPhone = escapeHtml(phone);
  const escType = escapeHtml(inquiryType);
  const escSubject = escapeHtml(subject);
  const escMessageHtml = escapeHtml(message).replace(/\n/g, "<br>");
  const escSubmissionId = escapeHtml(submissionId);
  const escDateTime = escapeHtml(dateTime);

  const emailLinkHtml = email
    ? `<a href="mailto:${escapeHtml(encodeURIComponent(email).replace(/%40/g, "@"))}" style="color:#6d28d9;text-decoration:none;font-weight:600;">${escEmail}</a>`
    : escEmail;

  const phoneDigits = phone.replace(/[^\d+]/g, "");
  const phoneLinkHtml =
    phone !== "Not provided" && phoneDigits.length >= 7
      ? `<a href="tel:${escapeHtml(phoneDigits)}" style="color:#18181b;text-decoration:none;">${escPhone}</a>`
      : `<span style="color:#71717a;">Not provided</span>`;

  const html = [
    "<!DOCTYPE html>",
    '<html lang="en">',
    '<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>',
    '<body style="margin:0;padding:0;background-color:#f4f4f8;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">',
    '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f4f8;padding:28px 14px;">',
    "    <tr>",
    '      <td align="center">',
    '        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e4e4e7;box-shadow:0 4px 18px rgba(17,17,24,0.06);">',
    "          <tr>",
    '            <td style="background:linear-gradient(120deg,#FF3CAC 0%,#D946EF 50%,#7928CA 100%);padding:22px 28px;">',
    '              <p style="margin:0;font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#fdf2f8;font-weight:700;">NEW PORTFOLIO INQUIRY</p>',
    `              <h1 style="margin:6px 0 0;font-size:21px;line-height:1.3;color:#ffffff;font-weight:700;">${escType}</h1>`,
    "            </td>",
    "          </tr>",
    "          <tr>",
    '            <td style="padding:26px 28px 22px;">',
    '              <p style="margin:0 0 10px;font-size:15px;line-height:1.6;color:#18181b;">Hello Sarthak,</p>',
    '              <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#3f3f46;">You have received a new inquiry through your portfolio website.</p>',
    '              <p style="margin:0 0 10px;font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#6d28d9;font-weight:700;">CLIENT DETAILS</p>',
    '              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#faf9fc;border:1px solid #ece9f5;border-radius:10px;margin-bottom:22px;">',
    `                <tr><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:13px;color:#71717a;width:112px;font-weight:600;">Full Name</td><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:14px;color:#18181b;font-weight:600;">${escName}</td></tr>`,
    `                <tr><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:13px;color:#71717a;font-weight:600;">Email</td><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:14px;">${emailLinkHtml}</td></tr>`,
    `                <tr><td style="padding:12px 16px;font-size:13px;color:#71717a;font-weight:600;">Phone</td><td style="padding:12px 16px;font-size:14px;">${phoneLinkHtml}</td></tr>`,
    "              </table>",
    '              <p style="margin:0 0 10px;font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#6d28d9;font-weight:700;">INQUIRY DETAILS</p>',
    '              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#faf9fc;border:1px solid #ece9f5;border-radius:10px;margin-bottom:22px;">',
    `                <tr><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:13px;color:#71717a;width:112px;font-weight:600;">Inquiry Type</td><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:14px;color:#18181b;font-weight:600;">${escType}</td></tr>`,
    `                <tr><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:13px;color:#71717a;font-weight:600;">Subject</td><td style="padding:12px 16px;border-bottom:1px solid #ece9f5;font-size:14px;color:#18181b;">${escSubject}</td></tr>`,
    `                <tr><td style="padding:14px 16px;font-size:13px;color:#71717a;vertical-align:top;font-weight:600;">Message</td><td style="padding:14px 16px;font-size:14px;line-height:1.65;color:#27272a;">${escMessageHtml}</td></tr>`,
    "              </table>",
    '              <p style="margin:0;font-size:14px;line-height:1.6;color:#3f3f46;">Reply directly to this email to respond to the sender.</p>',
    "            </td>",
    "          </tr>",
    "          <tr>",
    '            <td style="background-color:#fafafa;border-top:1px solid #e4e4e7;padding:14px 28px;font-size:12px;color:#71717a;">',
    `              Submission ID: ${escSubmissionId} &nbsp;&bull;&nbsp; Date &amp; Time: ${escDateTime}`,
    "            </td>",
    "          </tr>",
    "        </table>",
    "      </td>",
    "    </tr>",
    "  </table>",
    "</body>",
    "</html>",
  ].join("\n");

  return { subject, text, html, replyTo: email };
}

export async function sendInquiryEmailViaResend(
  inquiry,
  { env = process.env, fetchImpl = fetch, apiUrl = RESEND_API_URL } = {}
) {
  const config = getResendConfig(env);
  if (!config) {
    return {
      configured: false,
      sent: false,
      provider: "resend",
      status: "unconfigured",
    };
  }

  const content = buildInquiryEmailContent(inquiry);
  const payload = {
    from: config.fromEmail,
    to: [config.recipientEmail],
    subject: content.subject,
    html: content.html,
    text: content.text,
  };

  if (content.replyTo) {
    payload.reply_to = content.replyTo;
  }

  try {
    const resp = await fetchImpl(apiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(7000),
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const errJson = await resp.json().catch(() => null);
      const safeErrName = String(errJson?.name || "")
        .replace(/[^a-zA-Z0-9_.-]/g, "")
        .slice(0, 48);
      console.error(
        `[email] Resend returned HTTP ${resp.status}${safeErrName ? ` (${safeErrName})` : ""}`
      );
      return {
        configured: true,
        sent: false,
        provider: "resend",
        status: "failed",
      };
    }

    const json = await resp.json().catch(() => null);
    return {
      configured: true,
      sent: true,
      provider: "resend",
      status: "sent",
      emailId: json?.id || null,
    };
  } catch (err) {
    console.error("[email] Resend request failed:", err?.name || "error");
    return {
      configured: true,
      sent: false,
      provider: "resend",
      status: "failed",
    };
  }
}
