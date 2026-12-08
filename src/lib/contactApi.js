/**
 * Client API handler for Portfolio Contact Form
 * Communicates strictly with server-side /api/inquiry endpoint.
 * All Google Sheets credentials remain strictly on the server.
 */

const ENDPOINT_URL = "/api/inquiry";

async function postToEndpoint(payload, timeoutMs = 18000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(ENDPOINT_URL, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: {
        "Content-Type": "application/json",
      },
      signal: controller.signal,
    });

    clearTimeout(timer);

    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const err = new Error(
        parsed?.error ||
          "Something went wrong while submitting your inquiry. Please try again."
      );
      err.status = res.status;
      err.notConfigured = Boolean(parsed?.notConfigured);
      err.duplicate = Boolean(parsed?.duplicate);
      throw err;
    }

    if (!parsed || typeof parsed !== "object") {
      throw new Error(
        "Something went wrong while submitting your inquiry. Please try again."
      );
    }

    return parsed;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") {
      throw new Error(
        "Request timed out while submitting your inquiry. Please try again."
      );
    }
    if (err instanceof TypeError) {
      throw new Error(
        "Something went wrong while reaching the server. Please try again or reach out via Gmail or phone below."
      );
    }
    throw err;
  }
}

export async function validateDescription({ message, inquiryType }) {
  if (!message || message.trim().length < 5) {
    return {
      ok: true,
      classification: "NEEDS_CLARIFICATION",
      reason: "Message is too short.",
      feedback:
        "Could you tell me a little more about what you're looking to build?",
      suggestion: `I'm reaching out regarding ${inquiryType || "a new project"}. Specifically, I need help with [mention key goals, scope, or timeline].`,
    };
  }

  try {
    return await postToEndpoint({
      action: "validate",
      message: message.trim(),
      inquiryType: inquiryType || "General inquiry",
    });
  } catch {
    return {
      ok: true,
      classification: "RELEVANT",
      reason: "Validation skipped.",
      feedback: "Ready to submit directly.",
      suggestion: null,
      isFallback: true,
    };
  }
}

export async function improveDescription({ message, inquiryType }) {
  try {
    return await postToEndpoint({
      action: "improve",
      message: message.trim(),
      inquiryType: inquiryType || "General inquiry",
    });
  } catch {
    throw new Error(
      "Could not generate suggestion at this moment. You can continue editing manually."
    );
  }
}

export async function submitInquiry({
  name,
  email,
  phone,
  inquiryType,
  subject,
  message,
  honeypot,
  aiValidation,
}) {
  return postToEndpoint({
    action: "submit",
    name: name.trim(),
    email: email.trim(),
    phone: (phone || "").trim(),
    inquiryType: inquiryType || "General inquiry",
    subject: subject.trim(),
    message: message.trim(),
    website: honeypot || "",
    aiValidation,
  });
}
