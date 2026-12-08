import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "../..");
const DATA_DIR = path.resolve(PROJECT_ROOT, ".data");
const ADMIN_FILE = path.resolve(DATA_DIR, "sheets-admin.json");
const CONFIG_FILE = path.resolve(DATA_DIR, "sheets-config.json");

const PLACEHOLDER_REGEX =
  /YOUR_DEPLOYMENT_ID|YOUR_COPIED_ID|YOUR_SCRIPT_ID|REPLACE_ME|<[^>]+>/i;

// Ephemeral in-memory signing secret fallback (never persisted in .env.example)
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32);
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

function getSessionSecret() {
  const configured = (process.env.ADMIN_SESSION_SECRET || "").trim();
  return configured ? Buffer.from(configured, "utf8") : EPHEMERAL_SESSION_SECRET;
}

function assertConfinedPath(targetPath) {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Invalid configuration storage path.");
  }
  return resolved;
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function readJsonSafe(filePath) {
  const safePath = assertConfinedPath(filePath);
  if (!fs.existsSync(safePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(safePath, "utf8"));
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath, data, exclusive = false) {
  const safePath = assertConfinedPath(filePath);
  ensureDataDir();
  const payload = JSON.stringify(data, null, 2);
  if (exclusive) {
    fs.writeFileSync(safePath, payload, { flag: "wx", mode: 0o600 });
    return;
  }
  const tmpPath = assertConfinedPath(
    path.join(DATA_DIR, `.tmp-${crypto.randomBytes(6).toString("hex")}.json`)
  );
  fs.writeFileSync(tmpPath, payload, { mode: 0o600 });
  fs.renameSync(tmpPath, safePath);
}

export function validateAppsScriptExecUrl(rawUrl) {
  const raw = String(rawUrl || "").trim();
  if (!raw || PLACEHOLDER_REGEX.test(raw)) {
    return { ok: false, error: "Please paste a valid Google Apps Script Web App URL." };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: "Invalid URL format. Paste the full https://script.google.com/macros/s/.../exec URL." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Apps Script URL must use HTTPS." };
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "script.google.com" && host !== "script.googleusercontent.com") {
    return {
      ok: false,
      error: "Only official script.google.com Web App URLs are allowed.",
    };
  }

  if (parsed.pathname.endsWith("/dev")) {
    return {
      ok: false,
      error: "This is a /dev test URL. Deploy as a Web App and paste the /exec URL instead.",
    };
  }

  if (!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(parsed.pathname)) {
    return {
      ok: false,
      error: "URL must be a deployed Apps Script /exec URL (https://script.google.com/macros/s/.../exec).",
    };
  }

  parsed.search = "";
  parsed.hash = "";
  return { ok: true, url: parsed.toString() };
}

export function getSavedAppsScriptUrl() {
  const data = readJsonSafe(CONFIG_FILE);
  if (!data || !data.appsScriptUrl) return null;
  const check = validateAppsScriptExecUrl(data.appsScriptUrl);
  return check.ok ? check.url : null;
}

export function getEnvAppsScriptUrl() {
  const raw = (process.env.GOOGLE_APPS_SCRIPT_URL || "").trim();
  if (!raw) return null;
  const check = validateAppsScriptExecUrl(raw);
  return check.ok ? check.url : null;
}

export function getActiveAppsScriptInfo() {
  const savedUrl = getSavedAppsScriptUrl();
  if (savedUrl) {
    return { url: savedUrl, source: "saved" };
  }
  const envUrl = getEnvAppsScriptUrl();
  if (envUrl) {
    return { url: envUrl, source: "env" };
  }
  return { url: null, source: "none" };
}

export function getAdminAuthMode() {
  if ((process.env.ADMIN_PASSCODE || "").trim().length > 0) {
    return "env_passcode";
  }
  const adminData = readJsonSafe(ADMIN_FILE);
  if (adminData?.passcodeHash && adminData?.salt) {
    return "claimed";
  }
  return "unclaimed";
}

function hashPasscode(passcode, saltHex) {
  return crypto.scryptSync(String(passcode), saltHex, 64).toString("hex");
}

function timingSafeTextEqual(a, b) {
  const hashA = crypto.createHash("sha256").update(String(a)).digest();
  const hashB = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function issueAdminToken() {
  const payload = Buffer.from(
    JSON.stringify({
      role: "owner",
      exp: Date.now() + TOKEN_TTL_MS,
      nonce: crypto.randomBytes(8).toString("hex"),
    }),
    "utf8"
  ).toString("base64url");

  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");

  return `${payload}.${sig}`;
}

export function verifyBearerToken(authHeader) {
  const raw = String(authHeader || "");
  if (!raw.startsWith("Bearer ")) return false;
  const token = raw.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");

  if (!timingSafeTextEqual(sig, expectedSig)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return decoded?.role === "owner" && typeof decoded?.exp === "number" && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

export async function testAppsScriptHealth(url) {
  try {
    const resp = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    });

    if (resp.status === 401 || resp.status === 403) {
      return {
        reachable: false,
        authorized: false,
        status: resp.status,
        detail:
          "Apps Script returned HTTP 401/403 (Unauthorized). Open Apps Script, run authorizeAndTestSetup(), and deploy as Web App with 'Execute as: Me' and 'Who has access: Anyone'.",
      };
    }

    if (resp.url && resp.url.includes("accounts.google.com")) {
      return {
        reachable: false,
        authorized: false,
        status: resp.status,
        detail:
          "Apps Script redirected to Google Sign-In. Change 'Who has access' to 'Anyone' and redeploy a New version.",
      };
    }

    const text = await resp.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }

    if (!json) {
      return {
        reachable: false,
        authorized: false,
        status: resp.status,
        detail:
          "Apps Script returned HTML instead of JSON. Ensure Code.gs has doGet() and 'Who has access' is set to 'Anyone'.",
      };
    }

    if (!json.ok) {
      return {
        reachable: true,
        authorized: true,
        sheetConfigured: false,
        status: resp.status,
        detail:
          "Apps Script is reachable, but Spreadsheet ID is not configured inside Code.gs yet.",
      };
    }

    return {
      reachable: true,
      authorized: true,
      sheetConfigured: true,
      status: resp.status,
      detail: "Connected and verified! Apps Script and Google Sheets are online.",
    };
  } catch (err) {
    return {
      reachable: false,
      authorized: false,
      status: 0,
      detail:
        err?.name === "AbortError"
          ? "Connection test timed out reaching Google Apps Script."
          : "Could not reach the Google Apps Script endpoint right now.",
    };
  }
}

export async function processAdminAction(rawBody, authHeader) {
  const data = rawBody && typeof rawBody === "object" ? rawBody : {};
  const action = String(data.action || "status").trim();
  const authMode = getAdminAuthMode();
  const active = getActiveAppsScriptInfo();

  if (action === "status") {
    return {
      status: 200,
      body: {
        ok: true,
        authMode,
        authenticated: verifyBearerToken(authHeader),
        configured: Boolean(active.url),
        source: active.source,
      },
    };
  }

  if (action === "claim") {
    if (authMode !== "unclaimed") {
      return {
        status: 409,
        body: { ok: false, error: "Owner passcode is already configured. Please sign in." },
      };
    }
    const passcode = String(data.passcode || "").trim();
    if (passcode.length < 6 || passcode.length > 128) {
      return {
        status: 400,
        body: { ok: false, error: "Choose an owner passcode between 6 and 128 characters." },
      };
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const passcodeHash = hashPasscode(passcode, salt);
    try {
      writeJsonAtomic(
        ADMIN_FILE,
        { passcodeHash, salt, claimedAt: new Date().toISOString() },
        true
      );
    } catch {
      return {
        status: 409,
        body: { ok: false, error: "Owner passcode was already claimed or storage is read-only." },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        token: issueAdminToken(),
        authMode: "claimed",
        configured: Boolean(active.url),
        source: active.source,
      },
    };
  }

  if (action === "login") {
    const passcode = String(data.passcode || "");
    if (!passcode) {
      return { status: 400, body: { ok: false, error: "Please enter your owner passcode." } };
    }

    if (authMode === "unclaimed") {
      return {
        status: 400,
        body: { ok: false, error: "No owner passcode set yet. Create one first." },
      };
    }

    let valid = false;
    if (authMode === "env_passcode") {
      valid = timingSafeTextEqual(passcode, process.env.ADMIN_PASSCODE.trim());
    } else {
      const adminData = readJsonSafe(ADMIN_FILE);
      if (adminData?.salt && adminData?.passcodeHash) {
        const candidate = hashPasscode(passcode, adminData.salt);
        valid = timingSafeTextEqual(candidate, adminData.passcodeHash);
      }
    }

    if (!valid) {
      return { status: 401, body: { ok: false, error: "Incorrect owner passcode." } };
    }

    return {
      status: 200,
      body: {
        ok: true,
        token: issueAdminToken(),
        authMode,
        configured: Boolean(active.url),
        source: active.source,
      },
    };
  }

  // All remaining actions require verified Bearer authentication
  if (!verifyBearerToken(authHeader)) {
    return {
      status: 401,
      body: { ok: false, error: "Owner authentication required. Please unlock first." },
    };
  }

  if (action === "save_url") {
    const urlCheck = validateAppsScriptExecUrl(data.url);
    if (!urlCheck.ok) {
      return { status: 400, body: { ok: false, error: urlCheck.error } };
    }

    try {
      writeJsonAtomic(CONFIG_FILE, {
        appsScriptUrl: urlCheck.url,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      return {
        status: 500,
        body: {
          ok: false,
          readonlyEnv: true,
          error:
            "This deployment has a read-only filesystem. Set GOOGLE_APPS_SCRIPT_URL in your hosting environment secrets instead.",
        },
      };
    }

    const health = await testAppsScriptHealth(urlCheck.url);
    return {
      status: 200,
      body: {
        ok: true,
        saved: true,
        configured: true,
        source: "saved",
        health,
      },
    };
  }

  if (action === "test_connection") {
    if (!active.url) {
      return {
        status: 400,
        body: { ok: false, error: "No Google Apps Script URL is configured yet." },
      };
    }
    const health = await testAppsScriptHealth(active.url);
    return {
      status: 200,
      body: {
        ok: true,
        configured: true,
        source: active.source,
        health,
      },
    };
  }

  if (action === "clear_url") {
    try {
      const safePath = assertConfinedPath(CONFIG_FILE);
      if (fs.existsSync(safePath)) {
        fs.unlinkSync(safePath);
      }
    } catch {
      return { status: 500, body: { ok: false, error: "Could not clear saved URL." } };
    }

    const nextActive = getActiveAppsScriptInfo();
    return {
      status: 200,
      body: {
        ok: true,
        configured: Boolean(nextActive.url),
        source: nextActive.source,
      },
    };
  }

  return { status: 400, body: { ok: false, error: "Unknown setup action." } };
}
