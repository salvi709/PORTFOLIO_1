import { processInquiryPayload } from "../src/server/inquiryHandler.js";

function getClientIp(req) {
  const fwd = req.headers?.["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) {
    return fwd.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  let payload = req.body;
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

  const result = await processInquiryPayload(payload || {}, getClientIp(req));
  return res.status(result.status).json(result.body);
}
