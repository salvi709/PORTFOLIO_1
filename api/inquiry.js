import { processInquiryPayload } from "../src/server/inquiryHandler.js";
import {
  DEFAULT_MAX_BODY_BYTES,
  getTrustedClientIp,
  isAllowedOrigin,
  isJsonContentType,
  isPayloadWithinSizeLimit,
} from "../src/server/requestSecurity.js";

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("error", reject);
    req.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > DEFAULT_MAX_BODY_BYTES) {
        reject(new Error("PAYLOAD_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export default async function handler(req, res) {
  const startTime = Date.now();

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (!isAllowedOrigin(req, process.env)) {
    return res.status(403).json({ ok: false, error: "Origin not allowed." });
  }

  if (!isJsonContentType(req)) {
    return res.status(415).json({
      ok: false,
      error: "Content-Type must be application/json.",
    });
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
  } else {
    if (!isPayloadWithinSizeLimit(payload, DEFAULT_MAX_BODY_BYTES)) {
      return res.status(413).json({ ok: false, error: "Payload too large." });
    }
    if (Buffer.isBuffer(payload)) {
      payload = payload.toString("utf8");
    }
  }

  if (typeof payload === "string") {
    if (!isPayloadWithinSizeLimit(payload, DEFAULT_MAX_BODY_BYTES)) {
      return res.status(413).json({ ok: false, error: "Payload too large." });
    }
    try {
      payload = JSON.parse(payload || "{}");
    } catch {
      return res.status(400).json({ ok: false, error: "Invalid JSON payload." });
    }
  }

  if (!isPlainObject(payload)) {
    return res.status(400).json({ ok: false, error: "Request body must be a JSON object." });
  }

  const action = typeof payload.action === "string" ? payload.action : "submit";
  const isAiAction =
    action === "draft_message" ||
    action === "improve" ||
    action === "validate";

  try {
    const result = await processInquiryPayload(payload, getTrustedClientIp(req));
    const duration = Date.now() - startTime;
    const aiStatus = result.body?.aiStatus ? ` aiStatus=${result.body.aiStatus}` : "";
    console.log(`[api] action=${action} status=${result.status}${aiStatus} duration=${duration}ms`);
    return res.status(result.status).json(result.body);
  } catch (err) {
    const duration = Date.now() - startTime;
    console.error(`[api] action=${action} error duration=${duration}ms:`, err?.message || "Unknown error");
    return res.status(500).json({
      ok: false,
      ...(isAiAction ? { aiAvailable: false, aiStatus: "error" } : {}),
      error: isAiAction
        ? "The AI helper encountered an unexpected server error. Please try again or continue editing manually."
        : "Something went wrong while processing your request. Please try again.",
    });
  }
}
