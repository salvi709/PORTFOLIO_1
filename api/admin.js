import { processAdminAction } from "../src/server/sheetsAdminService.js";

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method === "GET") {
    const result = await processAdminAction(
      { action: "status" },
      req.headers?.["authorization"] || ""
    );
    return res.status(result.status).json(result.body);
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  let payload = req.body;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload || "{}");
    } catch {
      return res.status(400).json({ ok: false, error: "Invalid JSON payload." });
    }
  }

  const result = await processAdminAction(
    payload || {},
    req.headers?.["authorization"] || ""
  );
  return res.status(result.status).json(result.body);
}
