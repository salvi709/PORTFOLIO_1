/**
 * Client API handler for Portfolio Contact Form
 * Communicates with Google Apps Script Web App Endpoint / Serverless API
 */

function resolveEndpointUrl() {
  const raw = (import.meta.env.VITE_GOOGLE_SCRIPT_URL || "").trim();
  if (!raw) return "/api/inquiry";

  // Ignore unconfigured template/placeholder URLs so local inquiry endpoint works
  if (
    /YOUR_DEPLOYMENT_ID|YOUR_COPIED_ID|YOUR_SCRIPT_ID|REPLACE_ME|<[^>]+>/i.test(
      raw
    )
  ) {
    return "/api/inquiry";
  }

  try {
    const base =
      typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const parsed = new URL(raw, base);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return raw;
    }
  } catch {
    // Fall back to local API route if URL is malformed
  }

  return "/api/inquiry";
}

const ENDPOINT_URL = resolveEndpointUrl();

/**
 * Send request to backend endpoint with timeout and CORS safety
 */
async function postToEndpoint(payload, timeoutMs = 18000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // Send as text/plain to avoid CORS preflight limitations in Google Apps Script
    const res = await fetch(ENDPOINT_URL, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(errText || `Server returned HTTP status ${res.status}`);
    }

    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Received an unexpected response from the inquiry server.");
    }
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") {
      throw new Error(
        "Request timed out. The server took too long to respond. Please try again."
      );
    }
    if (err instanceof TypeError) {
      throw new Error(
        "Unable to reach the inquiry service. Please retry or use the pre-filled email draft below."
      );
    }
    throw err;
  }
}

/**
 * Validate project description using Gemini AI
 */
export async function validateDescription({ message, projectType }) {
  if (!message || message.trim().length < 5) {
    return {
      ok: true,
      classification: "NEEDS_CLARIFICATION",
      reason: "Message is too short.",
      feedback:
        "Could you tell me a little more about what you're looking to build?",
      suggestion: `I'm looking for assistance with ${projectType || "a new project"}. Specifically, I need help with [mention key goals, scope, or timeline].`,
    };
  }

  try {
    const data = await postToEndpoint({
      action: "validate",
      message: message.trim(),
      projectType: projectType || "General Inquiry",
    });
    return data;
  } catch (err) {
    console.warn("AI validation request error:", err);
    // Graceful offline fallback: allow user to continue without hard-blocking them
    return {
      ok: true,
      classification: "RELEVANT",
      reason: "Validation server unreachable, continuing with standard submission.",
      feedback: "Note: AI review is temporarily offline. Your inquiry will still be submitted directly to Sarthak.",
      suggestion: null,
      isFallback: true,
    };
  }
}

/**
 * Generate an improved description using Gemini AI
 */
export async function improveDescription({ message, projectType }) {
  try {
    const data = await postToEndpoint({
      action: "improve",
      message: message.trim(),
      projectType: projectType || "General Inquiry",
    });
    return data;
  } catch (err) {
    console.warn("Improve description error:", err);
    throw new Error(
      "Could not generate suggestion at this moment. You can continue editing manually."
    );
  }
}

/**
 * Submit inquiry to Google Sheets
 */
export async function submitInquiry({
  name,
  email,
  projectType,
  budget,
  message,
  honeypot,
  aiValidation,
}) {
  const data = await postToEndpoint({
    action: "submit",
    name: name.trim(),
    email: email.trim(),
    projectType: projectType || "General Inquiry",
    budget: (budget || "").trim() || "Not specified",
    message: message.trim(),
    website: honeypot || "", // Bot honeypot
    aiValidation,
  });

  return data;
}

export function isEndpointConfigured() {
  return (
    ENDPOINT_URL !== "/api/inquiry" ||
    import.meta.env.DEV ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1"
  );
}
