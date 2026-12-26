import { processInquiryPayload } from "../server/inquiryHandler.js";
import { getGroqConfigDiagnostics } from "../server/groqService.js";
import { fetchGithubActivity } from "../server/githubHandler.js";
import { profileConfig } from "../config/profileConfig.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY_BYTES = 32 * 1024;
const PLACEHOLDER_VALUE_REGEX =
  /^(my_gemini_api_key|gemini_api_key|your_?gemini_?api_?key(_here)?|my_groq_api_key|groq_api_key|your_?groq_?api_?key(_here)?|your_?api_?key(_here)?|paste_?.*|placeholder|replace_?.*)$/i;

function unquoteEnvValue(raw) {
  let val = String(raw || "").trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function isMissingOrPlaceholder(raw) {
  const val = unquoteEnvValue(raw);
  return !val || PLACEHOLDER_VALUE_REGEX.test(val);
}

// Load local .env files for Vite dev/preview server (Vite doesn't expose non-VITE_ vars to plugins)
function loadEnvFile() {
  const candidates = [
    ".env.development.local",
    ".env.local",
    ".env.development",
    ".env",
  ];
  const rootDir = path.resolve(__dirname, "../..");

  for (const filename of candidates) {
    const envPath = path.join(rootDir, filename);
    if (!fs.existsSync(envPath)) continue;

    try {
      const content = fs.readFileSync(envPath, "utf8");
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eqIdx = line.indexOf("=");
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).replace(/^export\s+/, "").trim();
        if (!key) continue;
        const val = unquoteEnvValue(line.slice(eqIdx + 1));
        const existing = process.env[key];
        const canSet =
          existing === undefined ||
          (isMissingOrPlaceholder(existing) && !isMissingOrPlaceholder(val));
        if (!canSet) continue;
        process.env[key] = val;
      }
    } catch {
      // Ignore unreadable env files - platform-injected env vars remain authoritative
    }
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
    const startTime = Date.now();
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
      const action = String(parsed?.action || "submit");
      if (action === "generate_plan" || action === "validate" || action === "improve") {
        const groqDiag = getGroqConfigDiagnostics(process.env);
        console.log(
          `[dev-api] action=${action} env=${JSON.stringify({
            groq: groqDiag.configured,
            groqKeyStatus: groqDiag.keyStatus,
            groqModel: groqDiag.configuredModel || groqDiag.primaryModel,
          })}`
        );
      }
      const result = await processInquiryPayload(parsed, getClientIp(req));
      if (action === "generate_plan" || action === "validate" || action === "improve") {
        const aiStatus = result.body?.aiStatus ? ` aiStatus=${result.body.aiStatus}` : "";
        console.log(
          `[dev-api] action=${action} status=${result.status}${aiStatus} duration=${Date.now() - startTime}ms`
        );
      }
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
