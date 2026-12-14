import { processInquiryPayload } from "../server/inquiryHandler.js";
import { fetchGithubActivity } from "../server/githubHandler.js";
import { profileConfig } from "../config/profileConfig.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY_BYTES = 32 * 1024;

// Load .env file for dev server (Vite doesn't expose non-VITE_ vars to plugins)
function loadEnvFile() {
  const envPath = path.resolve(__dirname, "../../.env");
  if (!fs.existsSync(envPath)) return;
  
  try {
    const content = fs.readFileSync(envPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eqIdx = line.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      if (!key || process.env[key] !== undefined) continue;
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch {
    // Ignore errors - production deployment doesn't need this
  }
}

loadEnvFile();

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) {
    return fwd.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function handleInquiryRequest(req, res) {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
    return;
  }

  let body = "";
  let size = 0;
  let aborted = false;

  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      aborted = true;
      res.statusCode = 413;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "Payload too large." }));
      req.destroy();
      return;
    }
    body += chunk;
  });

  req.on("end", async () => {
    if (aborted) return;
    try {
      const contentType = String(req.headers["content-type"] || "").toLowerCase();
      let parsed;
      if (contentType.includes("application/x-www-form-urlencoded")) {
        parsed = Object.fromEntries(new URLSearchParams(body || ""));
      } else {
        try {
          parsed = JSON.parse(body || "{}");
        } catch {
          if (body && body.includes("=")) {
            parsed = Object.fromEntries(new URLSearchParams(body));
          } else {
            throw new Error("Invalid JSON");
          }
        }
      }
      const result = await processInquiryPayload(parsed, getClientIp(req));
      res.statusCode = result.status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result.body));
    } catch {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          ok: false,
          error: "Invalid request payload.",
        })
      );
    }
  });
}

function mountApiMiddlewares(middlewares) {
  middlewares.use("/api/inquiry", handleInquiryRequest);
  middlewares.use("/api/contact", handleInquiryRequest);

  middlewares.use("/api/github", async (req, res) => {
    if (req.method !== "GET") {
      res.statusCode = 405;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
      return;
    }

    try {
      const url = new URL(req.url || "/", "http://localhost");
      const forceRefresh = url.searchParams.get("refresh") === "1";
      const reposParam = url.searchParams.get("repos");
      const repos = reposParam
        ? reposParam.split(",").map((r) => r.trim()).filter(Boolean)
        : profileConfig.selectedGithubRepos;

      const result = await fetchGithubActivity({
        username: profileConfig.githubUsername,
        repos,
        forceRefresh,
      });

      res.statusCode = result.status;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "public, max-age=120");
      res.end(JSON.stringify(result.body));
    } catch {
      res.statusCode = 502;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          ok: false,
          error: "GitHub activity is temporarily unavailable.",
        })
      );
    }
  });
}

export function devInquiryPlugin() {
  return {
    name: "portfolio-api-plugin",
    configureServer(server) {
      mountApiMiddlewares(server.middlewares);
    },
    configurePreviewServer(server) {
      mountApiMiddlewares(server.middlewares);
    },
  };
}
