import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { processInquiryPayload } from "./src/server/inquiryHandler.js";
import { fetchGithubActivity } from "./src/server/githubHandler.js";
import {
  DEFAULT_MAX_BODY_BYTES,
  getTrustedClientIp,
  isAllowedOrigin,
  isJsonContentType,
} from "./src/server/requestSecurity.js";
import { profileConfig } from "./src/config/profileConfig.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadOptionalEnvFiles() {
  const candidates = [".env.production.local", ".env.local", ".env.production", ".env"];
  for (const filename of candidates) {
    const filePath = path.resolve(__dirname, filename);
    if (!fs.existsSync(filePath)) continue;
    try {
      if (typeof process.loadEnvFile === "function") {
        process.loadEnvFile(filePath);
      } else {
        const content = fs.readFileSync(filePath, "utf8");
        for (const rawLine of content.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || line.startsWith("#")) continue;
          const eqIdx = line.indexOf("=");
          if (eqIdx <= 0) continue;
          const key = line.slice(0, eqIdx).replace(/^export\s+/, "").trim();
          if (!key || process.env[key] !== undefined) continue;
          let val = line.slice(eqIdx + 1).trim();
          if (
            (val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith("'") && val.endsWith("'"))
          ) {
            val = val.slice(1, -1);
          }
          process.env[key] = val;
        }
      }
    } catch {
      // Ignore unreadable env files; platform-injected env vars remain authoritative
    }
  }
}

loadOptionalEnvFiles();

const DIST_DIR = path.resolve(__dirname, "dist");
const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".webm": "video/webm",
};

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://avatars.githubusercontent.com; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
};

function applySecurityHeaders(res) {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(key, value);
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  applySecurityHeaders(res);
  let reqUrl;
  try {
    reqUrl = new URL(req.url || "/", "http://localhost");
  } catch {
    sendJson(res, 400, { ok: false, error: "Invalid request URL." });
    return;
  }
  const pathname = reqUrl.pathname;

  if (pathname === "/api/inquiry" || pathname === "/api/contact") {
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" });
      return;
    }

    if (!isAllowedOrigin(req, process.env)) {
      sendJson(res, 403, { ok: false, error: "Origin not allowed." });
      return;
    }

    if (!isJsonContentType(req)) {
      sendJson(res, 415, {
        ok: false,
        error: "Content-Type must be application/json.",
      });
      return;
    }

    const chunks = [];
    let size = 0;
    let aborted = false;

    req.on("error", () => {
      if (!aborted && !res.headersSent) {
        aborted = true;
        sendJson(res, 400, { ok: false, error: "Request stream error." });
      }
    });

    req.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > DEFAULT_MAX_BODY_BYTES) {
        aborted = true;
        sendJson(res, 413, { ok: false, error: "Payload too large." });
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on("end", async () => {
      if (aborted) return;
      try {
        const body = Buffer.concat(chunks).toString("utf8");
        const parsed = JSON.parse(body || "{}");
        if (!isPlainObject(parsed)) {
          sendJson(res, 400, {
            ok: false,
            error: "Request body must be a JSON object.",
          });
          return;
        }
        const result = await processInquiryPayload(parsed, getTrustedClientIp(req));
        sendJson(res, result.status, result.body);
      } catch {
        sendJson(res, 400, { ok: false, error: "Invalid request payload." });
      }
    });
    return;
  }

  if (pathname === "/api/github") {
    if (req.method !== "GET") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" });
      return;
    }
    const forceRefresh = reqUrl.searchParams.get("refresh") === "1";
    const result = await fetchGithubActivity({
      username: profileConfig.githubUsername,
      repos: profileConfig.selectedGithubRepos,
      forceRefresh,
    });
    res.writeHead(result.status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=120",
    });
    res.end(JSON.stringify(result.body));
    return;
  }

  // Static asset serving with strict path confinement inside DIST_DIR
  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Malformed URL path");
    return;
  }
  const safeRelative = path.normalize(decodedPathname).replace(/^(\.\.(\/|\\|$))+/, "");
  let targetPath = path.resolve(DIST_DIR, safeRelative.replace(/^\/+/, ""));
  if (!targetPath.startsWith(DIST_DIR + path.sep) && targetPath !== DIST_DIR) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    // Never rewrite missing static media/asset URLs to index.html (breaks audio decoding & returns misleading 200 OK)
    if (pathname.startsWith("/media/") || pathname.startsWith("/assets/")) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Asset not found");
      return;
    }
    targetPath = path.join(DIST_DIR, "index.html");
  }

  if (!fs.existsSync(targetPath)) {
    res.writeHead(404);
    res.end("Build output not found. Run npm run build first.");
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const isMedia = ext === ".mp3" || ext === ".wav" || ext === ".ogg" || ext === ".m4a" || ext === ".mp4" || ext === ".webm";
  const headers = {
    "Content-Type": contentType,
  };
  if (isMedia) {
    headers["Accept-Ranges"] = "bytes";
    headers["Cache-Control"] = "public, max-age=86400";
    const stat = fs.statSync(targetPath);
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(range));
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
        if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && end < stat.size) {
          headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
          headers["Content-Length"] = String(end - start + 1);
          res.writeHead(206, headers);
          fs.createReadStream(targetPath, { start, end }).pipe(res);
          return;
        }
      }
    }
    headers["Content-Length"] = String(stat.size);
  }
  res.writeHead(200, headers);
  fs.createReadStream(targetPath).pipe(res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Portfolio server running at http://0.0.0.0:${PORT}`);
});
