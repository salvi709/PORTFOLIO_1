import crypto from "crypto";

export const DEFAULT_MAX_BODY_BYTES = 32 * 1024;
const KV_TIMEOUT_MS = 2500;
const MAX_MEMORY_ENTRIES = 4000;

const memoryRateStore = new Map();
const memoryDupStore = new Map();

function stripQuotes(val) {
  let s = String(val || "").trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

export function hashRateKey(value) {
  return crypto
    .createHash("sha256")
    .update(String(value || "unknown"))
    .digest("hex")
    .slice(0, 24);
}

/**
 * Extracts a client IP while avoiding blind trust in the client-spoofable
 * leftmost entry of X-Forwarded-For.
 * - Prefers Vercel's platform-verified headers when present.
 * - Falls back to the rightmost X-Forwarded-For hop, then socket remoteAddress.
 */
export function getTrustedClientIp(req) {
  const headers = req?.headers || {};

  const vercelFwd = headers["x-vercel-forwarded-for"];
  if (typeof vercelFwd === "string" && vercelFwd.trim()) {
    return vercelFwd.split(",")[0].trim();
  }

  const realIp = headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) {
    return realIp.trim();
  }

  const fwd = headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    const parts = fwd
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }

  return req?.socket?.remoteAddress || "unknown";
}

function getRequestHost(req) {
  const headers = req?.headers || {};
  const rawHost = headers["x-forwarded-host"] || headers.host || "";
  return String(rawHost).split(",")[0].trim().toLowerCase();
}

function parseOrigin(rawValue) {
  try {
    const parsed = new URL(String(rawValue || "").trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return {
      origin: parsed.origin.toLowerCase(),
      host: parsed.host.toLowerCase(),
    };
  } catch {
    return null;
  }
}

/**
 * Enforces same-origin (or explicitly allowlisted ALLOWED_ORIGINS) for browser POSTs.
 * Non-browser requests without Origin/Referer headers are permitted so CLI/server checks work.
 */
export function isAllowedOrigin(req, env = process.env) {
  const headers = req?.headers || {};
  const rawOrigin = headers.origin;
  const rawReferer = headers.referer;

  if (!rawOrigin && !rawReferer) {
    return true;
  }

  const candidate = parseOrigin(rawOrigin || rawReferer);
  if (!candidate) {
    return false;
  }

  const reqHost = getRequestHost(req);
  if (reqHost && candidate.host === reqHost) {
    return true;
  }

  const allowListRaw = stripQuotes(env?.ALLOWED_ORIGINS || "");
  if (allowListRaw) {
    const allowedOrigins = allowListRaw
      .split(",")
      .map((entry) => parseOrigin(entry)?.origin)
      .filter(Boolean);
    if (allowedOrigins.includes(candidate.origin)) {
      return true;
    }
  }

  return false;
}

export function isJsonContentType(req) {
  const ct = String(req?.headers?.["content-type"] || "").toLowerCase();
  return /^application\/json(?:\s*;|\s*$)/.test(ct.trim());
}

export function isPayloadWithinSizeLimit(payload, maxBytes = DEFAULT_MAX_BODY_BYTES) {
  try {
    const raw =
      typeof payload === "string"
        ? payload
        : Buffer.isBuffer(payload)
          ? payload
          : JSON.stringify(payload ?? {});
    return Buffer.byteLength(raw, "utf8") <= maxBytes;
  } catch {
    return false;
  }
}

function getKvRestConfig(env = process.env) {
  const rawUrl = stripQuotes(
    env?.UPSTASH_REDIS_REST_URL || env?.KV_REST_API_URL || ""
  );
  const token = stripQuotes(
    env?.UPSTASH_REDIS_REST_TOKEN || env?.KV_REST_API_TOKEN || ""
  );

  if (!rawUrl || !token) return null;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    return {
      url: parsed.origin + parsed.pathname.replace(/\/+$/, ""),
      token,
    };
  } catch {
    return null;
  }
}

async function runKvPipeline(config, commands, fetchImpl = globalThis.fetch) {
  const resp = await fetchImpl(`${config.url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(KV_TIMEOUT_MS),
    body: JSON.stringify(commands),
  });

  if (!resp.ok) {
    throw new Error(`KV_HTTP_${resp.status}`);
  }
  const json = await resp.json();
  if (!Array.isArray(json)) {
    throw new Error("KV_INVALID_RESPONSE");
  }
  return json;
}

function checkMemoryRateLimit(key, limit, windowMs) {
  const now = Date.now();
  if (memoryRateStore.size > MAX_MEMORY_ENTRIES) {
    for (const [k, entries] of memoryRateStore.entries()) {
      const fresh = entries.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) memoryRateStore.delete(k);
      else memoryRateStore.set(k, fresh);
    }
    if (memoryRateStore.size > MAX_MEMORY_ENTRIES) {
      const firstKey = memoryRateStore.keys().next().value;
      if (firstKey !== undefined) memoryRateStore.delete(firstKey);
    }
  }

  const existing = (memoryRateStore.get(key) || []).filter(
    (ts) => now - ts < windowMs
  );
  if (existing.length >= limit) {
    return { allowed: false, count: existing.length, backend: "memory" };
  }
  existing.push(now);
  memoryRateStore.set(key, existing);
  return { allowed: true, count: existing.length, backend: "memory" };
}

/**
 * Shared persistent rate limit (Upstash Redis / Vercel KV REST API) with
 * safe bounded in-memory sliding-window fallback when KV env vars are unset.
 */
export async function checkSharedRateLimit({
  key,
  limit,
  windowMs,
  env = process.env,
  fetchImpl = globalThis.fetch,
}) {
  const kv = getKvRestConfig(env);
  if (kv) {
    try {
      const redisKey = `rl:${key}`;
      const results = await runKvPipeline(
        kv,
        [
          ["INCR", redisKey],
          ["PEXPIRE", redisKey, String(windowMs), "NX"],
        ],
        fetchImpl
      );
      const count = Number(results?.[0]?.result ?? 0);
      if (Number.isFinite(count) && count > 0) {
        return { allowed: count <= limit, count, backend: "kv_rest" };
      }
    } catch {
      // Fall back to bounded in-memory limiter so transient KV issues never cause outages
    }
  }

  return checkMemoryRateLimit(key, limit, windowMs);
}

export async function isDuplicateShared(
  fingerprint,
  windowMs,
  { env = process.env, fetchImpl = globalThis.fetch } = {}
) {
  const kv = getKvRestConfig(env);
  if (kv) {
    try {
      const results = await runKvPipeline(
        kv,
        [["GET", `dup:${fingerprint}`]],
        fetchImpl
      );
      return Boolean(results?.[0]?.result);
    } catch {
      // Fallback below
    }
  }

  const now = Date.now();
  if (memoryDupStore.size > MAX_MEMORY_ENTRIES) {
    for (const [fp, ts] of memoryDupStore.entries()) {
      if (now - ts > windowMs) memoryDupStore.delete(fp);
    }
  }
  const prev = memoryDupStore.get(fingerprint);
  return Boolean(prev && now - prev < windowMs);
}

export async function recordDuplicateShared(
  fingerprint,
  windowMs,
  { env = process.env, fetchImpl = globalThis.fetch } = {}
) {
  const kv = getKvRestConfig(env);
  if (kv) {
    try {
      await runKvPipeline(
        kv,
        [["SET", `dup:${fingerprint}`, "1", "PX", String(windowMs)]],
        fetchImpl
      );
      return;
    } catch {
      // Fallback below
    }
  }

  memoryDupStore.set(fingerprint, Date.now());
}

export function resetSecurityStoresForTesting() {
  memoryRateStore.clear();
  memoryDupStore.clear();
}
