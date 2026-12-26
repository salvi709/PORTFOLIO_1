import { processInquiryPayload } from "../src/server/inquiryHandler.js";
import { getGeminiConfigDiagnostics } from "../src/server/geminiService.js";

const MAX_BODY_BYTES = 32 * 1024;

function getClientIp(req) {
  const fwd = req.headers?.["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) {
    return fwd.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;
    req.on("error", reject);
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("PAYLOAD_TOO_LARGE"));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on("end", () => resolve(body));
  });
}

export default async function handler(req, res) {
  const startTime = Date.now();

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  let payload = req.body;
  if (payload === undefined && typeof req.on === "function") {
    try {
      payload = await readRawBody(req);
    } catch (err) {
      if (err?.message === "PAYLOAD_TOO_LARGE") {
        return res.status(413).json({ ok: false, error: "Payload too large." });
      }
      return res.status(400).json({ ok: false, error: "Invalid request payload." });
    }
  } else if (Buffer.isBuffer(payload)) {
    payload = payload.toString("utf8");
  }

  if (typeof payload === "string") {
    const contentType = String(req.headers?.["content-type"] || "").toLowerCase();
    if (contentType.includes("application/x-www-form-urlencoded")) {
      payload = Object.fromEntries(new URLSearchParams(payload));
    } else {
      try {
        payload = JSON.parse(payload || "{}");
      } catch {
        if (payload.includes("=")) {
          payload = Object.fromEntries(new URLSearchParams(payload));
        } else {
          return res.status(400).json({ ok: false, error: "Invalid JSON payload." });
        }
      }
    }
  }

  const action = String(payload?.action || "submit");
  const geminiDiag = getGeminiConfigDiagnostics(process.env);
  const envCheck = {
    gemini: geminiDiag.configured,
    geminiKeyStatus: geminiDiag.keyStatus,
    geminiModel: geminiDiag.configuredModel || geminiDiag.primaryModel,
    sheets: !!(process.env.GOOGLE_APPS_SCRIPT_URL || process.env.GOOGLE_SHEETS_SPREADSHEET_ID),
    resend: !!process.env.RESEND_API_KEY,
  };
  console.log(`[api] action=${action} env=${JSON.stringify(envCheck)}`);

  try {
    const result = await processInquiryPayload(payload || {}, getClientIp(req));
    const duration = Date.now() - startTime;
    const aiStatus = result.body?.aiStatus ? ` aiStatus=${result.body.aiStatus}` : "";
    console.log(`[api] action=${action} status=${result.status}${aiStatus} duration=${duration}ms`);
    return res.status(result.status).json(result.body);
  } catch (err) {
    const duration = Date.now() - startTime;
    console.error(`[api] action=${action} error duration=${duration}ms:`, err?.message || "Unknown error");
    const isAiAction =
      payload?.action === "improve" ||
      payload?.action === "validate" ||
      payload?.action === "generate_plan";
    return res.status(500).json({
      ok: false,
      ...(isAiAction ? { aiAvailable: false, aiStatus: "error" } : {}),
      error: isAiAction
        ? "The AI helper encountered an unexpected server error. Please try again or continue editing manually."
        : "Something went wrong while processing your request. Please try again.",
    });
  }
}
