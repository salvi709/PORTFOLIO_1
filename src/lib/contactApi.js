/**
 * Client API handler for Portfolio Contact Form
 * Communicates strictly with same-origin /api/inquiry endpoint.
 * All backend and storage details remain strictly private on the server.
 */

const ENDPOINT_URL = "/api/contact";

async function postToEndpoint(
  payload,
  timeoutMs = 22000,
  fallbackMessage = "Something went wrong while submitting your inquiry. Please try again."
) {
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
      let msg = parsed?.error;
      if (!msg) {
        console.warn(
          `[contact-api] action=${payload?.action || "unknown"} status=${res.status} nonJsonResponse=true`
        );
        if (payload?.action === "improve" || payload?.action === "validate") {
          msg =
            res.status === 404
              ? "The AI helper endpoint was not found on this deployment. Please redeploy the latest build."
              : res.status === 504
                ? "The AI helper timed out on the server. Please try again in a moment."
                : fallbackMessage;
        } else {
          msg = fallbackMessage;
        }
      }
      const err = new Error(msg);
      err.status = res.status;
      err.duplicate = Boolean(parsed?.duplicate);
      throw err;
    }

    if (!parsed || typeof parsed !== "object") {
      console.warn(
        `[contact-api] action=${payload?.action || "unknown"} status=${res.status} invalidJsonBody=true`
      );
      throw new Error(fallbackMessage);
    }

    return parsed;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") {
      throw new Error(
        payload?.action === "improve" || payload?.action === "validate"
          ? "The AI helper took too long to respond. Please try again in a moment or edit your message manually."
          : "Request timed out while submitting your inquiry. Please try again."
      );
    }
    if (err instanceof TypeError) {
      throw new Error(
        payload?.action === "improve" || payload?.action === "validate"
          ? "Could not reach the AI helper right now. You can continue editing and submit your inquiry directly."
          : "Something went wrong while reaching the server. Please try again or reach out via Gmail or phone below."
      );
    }
    throw err;
  }
}

export async function validateDescription({ message, inquiryType }) {
  if (!message || message.trim().length < 5) {
    return {
      ok: true,
      aiAvailable: false,
      aiStatus: "skipped",
      classification: "NEEDS_CLARIFICATION",
      reason: "Message is too short.",
      feedback:
        "Could you tell me a little more about what you're looking to build?",
      suggestion: `I'm reaching out regarding ${inquiryType || "a new project"}. Specifically, I need help with [mention key goals, scope, or timeline].`,
    };
  }

  try {
    return await postToEndpoint(
      {
        action: "validate",
        message: message.trim(),
        inquiryType: inquiryType || "General inquiry",
      },
      12000,
      "Automated review is unavailable right now. You can still submit your inquiry directly."
    );
  } catch (err) {
    return {
      ok: true,
      aiAvailable: false,
      aiStatus: "error",
      aiError:
        err?.message ||
        "Automated review is unavailable right now. You can still submit your inquiry directly.",
      classification: "RELEVANT",
      reason: "Automated review skipped.",
      feedback:
        "Automated review is unavailable right now. You can still submit your inquiry directly.",
      suggestion: null,
      isFallback: true,
    };
  }
}

export async function improveDescription({ message, inquiryType }) {
  try {
    return await postToEndpoint(
      {
        action: "improve",
        message: message.trim(),
        inquiryType: inquiryType || "General inquiry",
      },
      12000,
      "Could not generate a refinement right now. Please try again in a moment or edit your message manually."
    );
  } catch (err) {
    throw new Error(
      err?.message ||
        "Could not generate a refinement right now. Please try again in a moment or edit your message manually."
    );
  }
}

export async function submitInquiry({
  name,
  email,
  phone,
  inquiryType,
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
    message: message.trim(),
    website: honeypot || "",
    aiValidation,
  });
}
