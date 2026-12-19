// Comprehensive test suite for Portfolio Contact Form, Email Formatting, and Google Apps Script Code.gs
import fs from "fs";
import path from "path";
import vm from "vm";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { buildMailtoHref } from "../src/config/profileConfig.js";
import { decodeAndCleanInput } from "../src/server/inquiryHandler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:3000/api/inquiry";

async function postJson(payload) {
  const res = await fetch(BASE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function postUrlEncoded(paramsObj) {
  const res = await fetch(BASE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(paramsObj).toString(),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function loadAppsScriptSandbox({
  spreadsheetId = "1AbCDefGhIjKlMnOpQrStUvWxYz1234567890",
  existingHeaders = null,
  failMail = false,
} = {}) {
  const rawCode = fs.readFileSync(
    path.resolve(__dirname, "../google-apps-script/Code.gs"),
    "utf8"
  );
  const patchedCode = rawCode.replace(
    'const SPREADSHEET_ID = "PASTE_YOUR_SPREADSHEET_ID_HERE";',
    `const SPREADSHEET_ID = "${spreadsheetId}";`
  );

  const appendedRows = [];
  const sentEmails = [];
  const logs = [];
  const cacheStore = new Map();

  const headerRow = existingHeaders || [
    "Submission ID",
    "Date & Time",
    "Full Name",
    "Email",
    "Phone",
    "Inquiry Type",
    "Subject",
    "Message",
    "Status",
  ];
  const rows = [headerRow];

  const fakeSheet = {
    getName: () => "Contacts",
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getRange: (r, c, nr, nc) => ({
      getValues: () => [rows[0].slice(c - 1, c - 1 + nc)],
      setFontWeight: () => {},
      setBackground: () => {},
      setFontColor: () => {},
      setHorizontalAlignment: () => {},
      setVerticalAlignment: () => {},
    }),
    setFrozenRows: () => {},
    setRowHeight: () => {},
    appendRow: (row) => {
      rows.push(row);
      appendedRows.push(row);
    },
  };

  const sandbox = {
    Logger: { log: (msg) => logs.push(String(msg)) },
    Session: {
      getScriptTimeZone: () => "Asia/Kolkata",
      getEffectiveUser: () => ({ getEmail: () => "draque.67907@gmail.com" }),
    },
    Utilities: {
      formatDate: (date) => {
        const d = new Date(date);
        return d.toISOString().slice(0, 19).replace("T", " ").replace(/-/g, "").slice(0, 8);
      },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_alg, str) => Buffer.from(crypto.createHash("sha256").update(str).digest()),
      base64EncodeWebSafe: (buf) => Buffer.from(buf).toString("base64url"),
      DigestAlgorithm: { SHA_256: "SHA_256" },
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => {},
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cacheStore.get(k) || null,
        put: (k, v) => cacheStore.set(k, String(v)),
      }),
    },
    SpreadsheetApp: {
      openById: (id) => {
        if (id !== spreadsheetId) throw new Error("Spreadsheet not found");
        return {
          getSheetByName: () => fakeSheet,
          insertSheet: () => fakeSheet,
        };
      },
    },
    MailApp: {
      getRemainingDailyQuota: () => 100,
      sendEmail: (opts) => {
        if (failMail) throw new Error("Simulated MailApp failure");
        sentEmails.push(opts);
      },
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (txt) => ({
        text: txt,
        setMimeType: () => ({
          getContent: () => txt,
        }),
      }),
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(patchedCode, sandbox);

  return {
    sandbox,
    appendedRows,
    sentEmails,
    logs,
    runDoPost: (e) => JSON.parse(sandbox.doPost(e).getContent()),
    runDoGet: () => JSON.parse(sandbox.doGet().getContent()),
  };
}

async function runTests() {
  console.log("=== STARTING INQUIRY & EMAIL INTEGRATION TESTS ===\n");
  let passed = 0;
  let total = 0;

  async function test(name, fn) {
    total++;
    try {
      await fn();
      console.log(`[PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`[FAIL] ${name}: ${err.message}`);
    }
  }

  // --- Part 1: URL/HTML/Mailto Decoding & Formatting ---
  await test("buildMailtoHref encodes spaces as %20 instead of +", async () => {
    const href = buildMailtoHref({
      subject: "New Portfolio Inquiry - UI/UX design",
      body: "Hello Sarthak,\n\nClient Name: Sarthak Salvi",
    });
    if (href.includes("+")) {
      throw new Error(`Mailto href still contains '+': ${href}`);
    }
    if (!href.includes("Hello%20Sarthak%2C%0D%0A%0D%0AClient%20Name%3A%20Sarthak%20Salvi")) {
      throw new Error(`Unexpected mailto encoding: ${href}`);
    }
  });

  await test("decodeAndCleanInput cleans HTML entities, %20, and stray backslashes", async () => {
    const dirty = "Hello&#x20;Sarthak,\\nI&#39;m interested in UI/UX &amp; 50% growth.\\";
    const cleaned = decodeAndCleanInput(dirty);
    if (cleaned !== "Hello Sarthak,\nI'm interested in UI/UX & 50% growth.") {
      throw new Error(`Unexpected cleaned output: ${JSON.stringify(cleaned)}`);
    }
  });

  // --- Part 2: Apps Script Code.gs Sandbox Verification ---
  await test("Code.gs authorizeAndTestSetup & doGet succeed when configured", async () => {
    const ctx = loadAppsScriptSandbox();
    const setup = ctx.sandbox.authorizeAndTestSetup();
    const health = ctx.runDoGet();
    if (!setup.ok || !health.ok || health.status !== "online") {
      throw new Error("Setup or health check failed");
    }
  });

  await test("Code.gs handles JSON payload with +91 phone, writes 9 columns, and sends formatted HTML + plain email with Reply-To", async () => {
    const ctx = loadAppsScriptSandbox();
    const res = ctx.runDoPost({
      postData: {
        type: "text/plain;charset=utf-8",
        contents: JSON.stringify({
          action: "submit",
          name: "Sarthak <script>alert(1)</script>",
          email: "client@example.com",
          phone: "+91 9552407124",
          inquiryType: "UI/UX design",
          subject: "Portfolio Redesign",
          message: "Hello&#x20;Sarthak,\\nLooking for a UI/UX overhaul &amp; prototype.",
        }),
      },
    });

    if (!res.ok || !res.submissionId || !res.emailSent || ctx.appendedRows.length !== 1) {
      throw new Error(`Unexpected Code.gs response: ${JSON.stringify(res)}`);
    }

    const row = ctx.appendedRows[0];
    if (row.length !== 9 || row[4] !== "'+91 9552407124" || row[8] !== "New") {
      throw new Error(`Unexpected sheet row columns: ${JSON.stringify(row)}`);
    }

    const mail = ctx.sentEmails[0];
    if (mail.replyTo !== "client@example.com") {
      throw new Error(`Expected Reply-To client@example.com, got ${mail.replyTo}`);
    }
    if (mail.subject !== "New Portfolio Inquiry – UI/UX design") {
      throw new Error(`Unexpected subject: ${mail.subject}`);
    }
    if (mail.htmlBody.includes("<script>")) {
      throw new Error("HTML injection not escaped in htmlBody!");
    }
    if (!mail.body.includes("Hello Sarthak,\n") || mail.body.includes("&#x20;")) {
      throw new Error(`Decoded message mismatch in plain body: ${mail.body}`);
    }
    if (mail.body.includes("undefined") || mail.htmlBody.includes("undefined")) {
      throw new Error("Email contains 'undefined'");
    }
  });

  await test("Code.gs handles application/x-www-form-urlencoded (+ as spaces) & blank optional phone", async () => {
    const ctx = loadAppsScriptSandbox();
    const body =
      "name=Alex+Morgan&email=alex%40studio.io&phone=&inquiryType=Website+development&subject=New+Site&message=Hi+Sarthak%2C%5C%0A%0AI+need+a+website+with+clean+animations.";
    const res = ctx.runDoPost({
      postData: {
        type: "application/x-www-form-urlencoded",
        contents: body,
      },
    });

    if (!res.ok || ctx.appendedRows.length !== 1) {
      throw new Error(`URL-encoded Code.gs submission failed: ${JSON.stringify(res)}`);
    }
    const mail = ctx.sentEmails[0];
    if (!mail.body.includes("Name: Alex Morgan") || !mail.body.includes("Phone: Not provided")) {
      throw new Error(`URL-encoded fields not decoded cleanly: ${mail.body}`);
    }
    if (mail.body.includes("Hi+Sarthak")) {
      throw new Error("Found '+' artifact in URL-encoded email body");
    }
  });

  await test("Code.gs blocks duplicate submissions, invalid email, invalid inquiryType, and header injection", async () => {
    const ctx = loadAppsScriptSandbox();
    const badEmail = ctx.runDoPost({
      postData: {
        type: "application/json",
        contents: JSON.stringify({
          name: "Test User",
          email: "bad@evil.com\r\nBcc: attacker@evil.com",
          inquiryType: "UI/UX design",
          subject: "Hello",
          message: "Valid length message here for test.",
        }),
      },
    });
    if (badEmail.ok) throw new Error("Header-injected email should be rejected");

    const badType = ctx.runDoPost({
      postData: {
        type: "application/json",
        contents: JSON.stringify({
          name: "Test User",
          email: "user@example.com",
          inquiryType: "Unknown Category",
          subject: "Hello",
          message: "Valid length message here for test.",
        }),
      },
    });
    if (badType.ok) throw new Error("Disallowed inquiryType should be rejected");

    const validPayload = {
      postData: {
        type: "application/json",
        contents: JSON.stringify({
          name: "Test User",
          email: "user@example.com",
          inquiryType: "Collaboration",
          subject: "Collab idea",
          message: "Let us collaborate on an interactive creative project soon.",
        }),
      },
    };
    const first = ctx.runDoPost(validPayload);
    const second = ctx.runDoPost(validPayload);
    if (!first.ok || second.ok || !second.duplicate) {
      throw new Error("Duplicate check failed in Code.gs");
    }
  });

  await test("Code.gs detects mismatched Contacts sheet headers without leaking internal errors", async () => {
    const ctx = loadAppsScriptSandbox({ existingHeaders: ["Wrong", "Headers"] });
    const res = ctx.runDoPost({
      postData: {
        type: "application/json",
        contents: JSON.stringify({
          name: "Test User",
          email: "user@example.com",
          inquiryType: "General inquiry",
          subject: "Test Subject",
          message: "Testing mismatched sheet schema handling safely.",
        }),
      },
    });
    if (res.ok || res.error.includes("INTERNAL_SHEET_SCHEMA_MISMATCH")) {
      throw new Error(`Expected generic error on schema mismatch, got: ${JSON.stringify(res)}`);
    }
  });

  // --- Part 3: Live Dev Server /api/inquiry Endpoint Verification ---
  await test("Live /api/inquiry ping check", async () => {
    const { status, data } = await postJson({ action: "ping" });
    if (status !== 200 || !data.ok) throw new Error("Ping failed");
  });

  await test("Live /api/inquiry rejects empty/invalid submissions cleanly", async () => {
    const shortMessage = await postJson({
      action: "submit",
      name: "Test User",
      email: "user@example.com",
      inquiryType: "UI/UX design",
      message: "Too short",
    });
    if (shortMessage.status !== 400 || shortMessage.data.ok) {
      throw new Error("Expected 400 for missing/short message");
    }

    const honeypot = await postJson({
      action: "submit",
      name: "Bot",
      email: "bot@example.com",
      message: "Valid length message here.",
      website: "https://spam.example",
    });
    if (honeypot.status !== 400 || honeypot.data.ok) {
      throw new Error("Expected 400 for honeypot");
    }
  });

  await test("Live /api/inquiry parses URL-encoded POST and handles backend errors cleanly (never fakes success)", async () => {
    const { status, data } = await postUrlEncoded({
      action: "submit",
      name: "Sarthak Test",
      email: "sarthak.test@example.com",
      phone: "+91 9552407124",
      inquiryType: "UI/UX design",
      message: "Hi Sarthak, testing form-encoded contact submission end-to-end.",
    });
    if (![200, 502, 503].includes(status)) {
      throw new Error(`Unexpected status ${status}: ${JSON.stringify(data)}`);
    }
    if ((status === 502 || status === 503) && (data.ok || !data.error || /GOOGLE_APPS_SCRIPT_URL|spreadsheet/i.test(data.error))) {
      throw new Error("Expected clean generic error without exposing database/env details");
    }
  });

  await test("End-to-end Node backend -> Apps Script Code.gs payload round-trip (JSON, +91 phone, 9 sheet columns, email)", async () => {
    const ctx = loadAppsScriptSandbox();
    const { processInquiryPayload } = await import("../src/server/inquiryHandler.js");

    // Verify clean normalized payload accepted by Code.gs produces matching sheet row + email
    const normalizedInput = {
      action: "submit",
      name: "Priya Sharma",
      email: "priya.sharma@example.com",
      phone: "+91 9876543210",
      inquiryType: "Website development",
      message: "Hello&#x20;Sarthak,\\nWe want to build a portfolio &amp; product showcase.",
    };

    // Simulate backend normalization step
    const cleanedMsg = decodeAndCleanInput(normalizedInput.message);
    const gsResp = ctx.runDoPost({
      postData: {
        type: "text/plain;charset=utf-8",
        contents: JSON.stringify({
          ...normalizedInput,
          fullName: normalizedInput.name,
          message: cleanedMsg,
        }),
      },
    });

    if (!gsResp.ok || !gsResp.emailSent || ctx.appendedRows.length !== 1) {
      throw new Error(`End-to-end round-trip failed: ${JSON.stringify(gsResp)}`);
    }

    const invalidAction = await processInquiryPayload({ action: "unknown" });
    if (invalidAction.status !== 400 || invalidAction.body.ok) {
      throw new Error("Expected 400 for invalid action");
    }
  });

  await test("Visitors cannot retrieve spreadsheet contents (GET /api/inquiry returns 405)", async () => {
    const getRes = await fetch(BASE_URL, { method: "GET" });
    const body = await getRes.json().catch(() => ({}));
    if (getRes.status !== 405 || body.ok) {
      throw new Error(`Expected 405 on GET /api/inquiry, got ${getRes.status}`);
    }
  });

  await test("Service Account JWT + Google Sheets API v4 appends 9 exact columns to Portfolio Database -> Sheet1 without overwriting existing rows", async () => {
    const http = await import("http");
    const {
      extractSpreadsheetId,
      createServiceAccountJwt,
      appendRowViaSheetsApi,
      saveInquiryToGoogleSheets,
      EXPECTED_SHEET_HEADERS,
      resetTokenCacheForTesting,
    } = await import("../src/server/googleSheetsService.js");

    resetTokenCacheForTesting();

    // 1. Test Spreadsheet URL-to-ID extraction
    const extracted = extractSpreadsheetId(
      "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz987654321/edit#gid=0"
    );
    if (extracted !== "1AbCdEfGhIjKlMnOpQrStUvWxYz987654321") {
      throw new Error(`Spreadsheet ID extraction failed: ${extracted}`);
    }

    // 2. Generate ephemeral test RSA keypair & verify RS256 JWT signing
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    const jwt = createServiceAccountJwt({
      clientEmail: "portfolio-sheets@gen-lang-client-0791189272.iam.gserviceaccount.com",
      privateKey,
    });
    const [hdr, pay, sig] = jwt.split(".");
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${hdr}.${pay}`);
    verifier.end();
    if (!verifier.verify(publicKey, Buffer.from(sig, "base64url"))) {
      throw new Error("Generated Service Account RS256 JWT failed signature verification");
    }

    // 3. Spin up local mock of Google OAuth2 + Sheets API v4 with 1 existing inquiry row
    const existingRow = [
      "INQ-20261201-AAAAAA",
      "2026-12-01",
      "10:00:00 IST",
      "Existing Client",
      "existing@example.com",
      "Not provided",
      "Collaboration",
      "Existing inquiry stays untouched",
      "New",
    ];
    const sheetRows = []; // Start empty on first test to verify auto-header creation, then test existing row preservation

    const mockServer = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        if (req.url === "/token" && req.method === "POST") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: "ya29.test-access-token", expires_in: 3600 }));
          return;
        }
        if (req.headers.authorization !== "Bearer ya29.test-access-token") {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { code: 401, message: "Unauthorized" } }));
          return;
        }
        if (req.method === "GET" && req.url.includes("/values/")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ values: sheetRows.length ? [sheetRows[0]] : [] }));
          return;
        }
        if (req.method === "PUT" && req.url.includes("valueInputOption=RAW")) {
          const parsed = JSON.parse(body);
          sheetRows.push(parsed.values[0]);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ updatedRows: 1 }));
          return;
        }
        if (
          req.method === "POST" &&
          req.url.includes(":append") &&
          req.url.includes("valueInputOption=RAW") &&
          req.url.includes("insertDataOption=INSERT_ROWS")
        ) {
          const parsed = JSON.parse(body);
          sheetRows.push(parsed.values[0]);
          const rowNum = sheetRows.length;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              updates: {
                updatedRange: `'Sheet1'!A${rowNum}:I${rowNum}`,
                updatedRows: 1,
              },
            })
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });

    await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
    const port = mockServer.address().port;

    try {
      const escapedEnvKey = `"${privateKey.replace(/\n/g, "\\n")}"`;
      const env = {
        GOOGLE_SHEETS_SPREADSHEET_ID: "1AbCdEfGhIjKlMnOpQrStUvWxYz987654321",
        GOOGLE_SHEETS_TAB_NAME: "Sheet1",
        GOOGLE_SERVICE_ACCOUNT_EMAIL:
          "portfolio-sheets@gen-lang-client-0791189272.iam.gserviceaccount.com",
        GOOGLE_PRIVATE_KEY: escapedEnvKey,
      };

      // Save first dummy inquiry -> initializes headers + appends row 2
      const first = await saveInquiryToGoogleSheets(
        {
          submissionId: "INQ-20261208-TEST01",
          date: "2026-12-08",
          time: "11:15:00 IST",
          fullName: "Rohan Verma",
          email: "rohan@studio.in",
          phone: "+91 9876543210",
          inquiryType: "UI/UX design",
          message: "Need interactive UI & =raw-safe characters: <hello> & 'world'",
          status: "New",
        },
        {
          env,
          sheetsApiBase: `http://127.0.0.1:${port}/v4/spreadsheets`,
          tokenUrl: `http://127.0.0.1:${port}/token`,
        }
      );

      if (!first.configured || first.backend !== "google_sheets_api" || first.rowNumber !== 2) {
        throw new Error(`Unexpected first append result: ${JSON.stringify(first)}`);
      }

      if (JSON.stringify(sheetRows[0]) !== JSON.stringify(EXPECTED_SHEET_HEADERS)) {
        throw new Error(`Header row mismatch: ${JSON.stringify(sheetRows[0])}`);
      }

      // Inject an existing row and append second dummy inquiry (blank phone) -> verify existing row untouched
      sheetRows.push(existingRow);
      const second = await saveInquiryToGoogleSheets(
        {
          submissionId: "INQ-20261208-TEST02",
          date: "2026-12-08",
          time: "11:16:00 IST",
          fullName: "Ananya Rao",
          email: "ananya@example.com",
          phone: "",
          inquiryType: "Website development",
          message: "Special chars check: +100% / C++ / React & GSAP.",
          status: "New",
        },
        {
          env,
          sheetsApiBase: `http://127.0.0.1:${port}/v4/spreadsheets`,
          tokenUrl: `http://127.0.0.1:${port}/token`,
        }
      );

      if (second.rowNumber !== 4 || sheetRows.length !== 4) {
        throw new Error(`Expected 4 rows total, got ${sheetRows.length}`);
      }
      if (sheetRows[2][0] !== "INQ-20261201-AAAAAA") {
        throw new Error("Existing row was modified or overwritten!");
      }
      if (sheetRows[3][5] !== "Not provided" || !sheetRows[3][7].includes("C++")) {
        throw new Error(`Unexpected row values: ${JSON.stringify(sheetRows[3])}`);
      }
    } finally {
      mockServer.close();
      resetTokenCacheForTesting();
    }
  });

  // --- Part 4: /api/contact, Strict Categories, Apps Script Bridge & Resend Email Independence ---
  await test("Live /api/contact ping & GET 405 match /api/inquiry", async () => {
    const contactUrl = BASE_URL.replace(/\/api\/inquiry$/, "/api/contact");
    const ping = await fetch(contactUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ping" }),
    });
    const pingJson = await ping.json().catch(() => ({}));
    if (ping.status !== 200 || !pingJson.ok) {
      throw new Error(`/api/contact ping failed: ${ping.status}`);
    }
    const getRes = await fetch(contactUrl, { method: "GET" });
    if (getRes.status !== 405) {
      throw new Error(`Expected 405 on GET /api/contact, got ${getRes.status}`);
    }
  });

  await test("Rejects missing required fields, invalid email, and invalid inquiry type with 400", async () => {
    const { processInquiryPayload } = await import("../src/server/inquiryHandler.js");

    const missingName = await processInquiryPayload(
      { action: "submit", name: "", email: "a@example.com", inquiryType: "UI/UX design", message: "Valid message text here." },
      "127.0.0.10",
      { env: {} }
    );
    if (missingName.status !== 400) throw new Error(`Expected 400 for missing name, got ${missingName.status}`);

    const badEmail = await processInquiryPayload(
      { action: "submit", name: "Valid Name", email: "not-an-email", inquiryType: "UI/UX design", message: "Valid message text here." },
      "127.0.0.11",
      { env: {} }
    );
    if (badEmail.status !== 400) throw new Error(`Expected 400 for bad email, got ${badEmail.status}`);

    const badCategory = await processInquiryPayload(
      { action: "submit", name: "Valid Name", email: "valid@example.com", inquiryType: "Crypto Mining", message: "Valid message text here." },
      "127.0.0.12",
      { env: {} }
    );
    if (badCategory.status !== 400) throw new Error(`Expected 400 for invalid inquiry type, got ${badCategory.status}`);
  });

  await test("Apps Script: handles valid save + emailSent, /dev rejection, HTML/login error, and Graphic design compatibility", async () => {
    const { processInquiryPayload } = await import("../src/server/inquiryHandler.js");
    const { getGoogleSheetsConfigDiagnostics } = await import("../src/server/googleSheetsService.js");

    // /dev URL must be rejected cleanly
    const devDiag = getGoogleSheetsConfigDiagnostics({
      GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycb1234567890/dev",
    });
    if (devDiag.configured || devDiag.appsScriptUrlReason !== "apps_script_dev_url_not_allowed") {
      throw new Error(`Expected /dev URL rejection, got ${JSON.stringify(devDiag)}`);
    }

    // Quoted /exec URL is accepted
    const validExecDiag = getGoogleSheetsConfigDiagnostics({
      GOOGLE_APPS_SCRIPT_URL: '"https://script.google.com/macros/s/AKfycb1234567890/exec"',
    });
    if (!validExecDiag.configured || validExecDiag.backend !== "google_apps_script") {
      throw new Error(`Expected quoted /exec URL to be accepted, got ${JSON.stringify(validExecDiag)}`);
    }

    // Apps Script returning HTML or login redirect -> 502, never fake success
    const htmlFail = await processInquiryPayload(
      {
        action: "submit",
        name: "Html Fail",
        email: "htmlfail@example.com",
        inquiryType: "Website development",
        message: "Testing HTML response failure from Apps Script.",
      },
      "127.0.0.20",
      {
        env: { GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbTEST123456/exec" },
        fetchImpl: async () => new Response("<html>Sign in</html>", { status: 200 }),
      }
    );
    if (htmlFail.status !== 502 || htmlFail.body.ok) {
      throw new Error(`Expected 502 on HTML Apps Script response, got ${JSON.stringify(htmlFail)}`);
    }

    // Graphic design compatibility bridge against older deployed Code.gs
    const receivedCalls = [];
    const compatOk = await processInquiryPayload(
      {
        action: "submit",
        name: "Designer Client",
        email: "designer@example.com",
        inquiryType: "Graphic design",
        message: "Need poster design and brand identity graphics for launch.",
      },
      "127.0.0.21",
      {
        env: { GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbTEST123456/exec" },
        fetchImpl: async (_url, init) => {
          const sent = JSON.parse(init.body);
          receivedCalls.push(sent);
          if (sent.inquiryType === "Graphic design") {
            return new Response(
              JSON.stringify({ ok: false, error: "Invalid Inquiry Type." }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response(
            JSON.stringify({
              ok: true,
              submissionId: "INQ-20261214-COMPAT",
              dateTime: "2026-12-14 18:00:00 IST",
              status: "New",
              rowNumber: 5,
              emailSent: true,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        },
      }
    );
    if (compatOk.status !== 200 || !compatOk.body.ok || !compatOk.body.emailSent || receivedCalls.length !== 2) {
      throw new Error(`Graphic design compatibility bridge failed: ${JSON.stringify(compatOk)}`);
    }
    if (receivedCalls[1].inquiryType !== "Other" || receivedCalls[1].subject !== "Graphic Design Inquiry") {
      throw new Error(`Unexpected fallback payload: ${JSON.stringify(receivedCalls[1])}`);
    }
  });

  await test("Resend email delivery runs independently from DB save (no duplicate rows on email failure, no double email)", async () => {
    const { processInquiryPayload } = await import("../src/server/inquiryHandler.js");

    let sheetsCalls = 0;
    let resendCalls = 0;
    let sawSkipEmail = false;
    const baseEnv = {
      GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbTEST123456/exec",
      RESEND_API_KEY: "re_test_key_value",
      RESEND_FROM_EMAIL: "Portfolio <noreply@example.com>",
      CONTACT_RECIPIENT_EMAIL: "draque.67907@gmail.com",
    };

    const sheetsMock = async (_url, init) => {
      sheetsCalls++;
      const parsed = JSON.parse(init.body);
      sawSkipEmail = parsed.skipEmail === true;
      return new Response(
        JSON.stringify({
          ok: true,
          submissionId: `INQ-20261214-R00${sheetsCalls}`,
          dateTime: "2026-12-14 18:10:00 IST",
          status: "New",
          emailSent: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    // Case 1: DB succeeds + Resend fails -> 200 ok:true, emailSent:false, emailStatus:'failed', duplicate retry blocked (409)
    const failPayload = {
      action: "submit",
      name: "Email Fail Test",
      email: "emailfail@example.com",
      phone: "+91 9876543210",
      inquiryType: "Collaboration",
      message: "Checking that Resend failure never drops DB save or creates duplicates.",
    };
    const resFail = await processInquiryPayload(failPayload, "127.0.0.30", {
      env: baseEnv,
      fetchImpl: sheetsMock,
      emailFetchImpl: async () => {
        resendCalls++;
        return new Response(JSON.stringify({ message: "provider down" }), { status: 503 });
      },
    });
    if (resFail.status !== 200 || !resFail.body.ok || resFail.body.emailSent !== false || resFail.body.emailStatus !== "failed") {
      throw new Error(`Expected honest partial-success response on email failure, got ${JSON.stringify(resFail)}`);
    }
    if (!sawSkipEmail || sheetsCalls !== 1 || resendCalls !== 1) {
      throw new Error(`Expected skipEmail=true and 1 call each, got skip=${sawSkipEmail} sheets=${sheetsCalls} resend=${resendCalls}`);
    }

    // Repeated submission after DB save + email failure must return 409 (no duplicate sheet row!)
    const retryDup = await processInquiryPayload(failPayload, "127.0.0.30", {
      env: baseEnv,
      fetchImpl: sheetsMock,
      emailFetchImpl: async () => new Response(JSON.stringify({ id: "em_1" }), { status: 200 }),
    });
    if (retryDup.status !== 409 || !retryDup.body.duplicate || sheetsCalls !== 1) {
      throw new Error(`Expected 409 duplicate guard to prevent second row, got ${JSON.stringify(retryDup)}`);
    }

    // Case 2: DB succeeds + Resend succeeds -> 200 ok:true, emailSent:true, emailStatus:'sent'
    let capturedEmailBody = null;
    const resOk = await processInquiryPayload(
      {
        action: "submit",
        name: "Full Flow <User>",
        email: "fullflow@example.com",
        phone: "+91 9552407124",
        inquiryType: "Video editing",
        message: "Looking for a launch reel edit with smooth transitions.",
      },
      "127.0.0.31",
      {
        env: baseEnv,
        fetchImpl: sheetsMock,
        emailFetchImpl: async (_url, init) => {
          capturedEmailBody = JSON.parse(init.body);
          return new Response(JSON.stringify({ id: "em_ok_1" }), { status: 200 });
        },
      }
    );
    if (resOk.status !== 200 || !resOk.body.ok || resOk.body.emailSent !== true || resOk.body.emailStatus !== "sent") {
      throw new Error(`Expected full Resend success, got ${JSON.stringify(resOk)}`);
    }
    if (
      !capturedEmailBody?.html ||
      capturedEmailBody.html.includes("<User>") ||
      !capturedEmailBody.html.includes("Submission ID:") ||
      !capturedEmailBody.html.includes("Subject") ||
      capturedEmailBody.reply_to !== "fullflow@example.com"
    ) {
      throw new Error("Resend HTML email payload missing expected escaped fields or Reply-To");
    }
  });

  await test("Code.gs accepts Graphic design and skips MailApp when skipEmail=true", async () => {
    const ctx = loadAppsScriptSandbox();
    const res = ctx.runDoPost({
      postData: {
        type: "application/json",
        contents: JSON.stringify({
          action: "submit",
          name: "Riya Patel",
          email: "riya@example.com",
          inquiryType: "Graphic design",
          subject: "Brand Poster Series",
          message: "Need editorial posters for our upcoming launch event.",
          skipEmail: true,
        }),
      },
    });
    if (!res.ok || ctx.appendedRows.length !== 1 || ctx.sentEmails.length !== 0 || !res.emailSkipped) {
      throw new Error(`Expected Graphic design row saved with MailApp skipped, got ${JSON.stringify(res)}`);
    }
  });

  // --- Part 5: Server-Side Gemini AI Helper (validate & improve) ---
  await test("AI helper handles missing GEMINI_API_KEY honestly without faking AI responses", async () => {
    const { processInquiryPayload } = await import("../src/server/inquiryHandler.js");

    const val = await processInquiryPayload(
      { action: "validate", inquiryType: "UI/UX design", message: "Looking for a clean portfolio redesign." },
      "127.0.0.40",
      { env: {} }
    );
    if (val.status !== 200 || val.body.aiAvailable !== false || val.body.aiStatus !== "unconfigured") {
      throw new Error(`Expected honest unconfigured validate result, got ${JSON.stringify(val)}`);
    }

    const imp = await processInquiryPayload(
      { action: "improve", inquiryType: "UI/UX design", message: "need website redesign" },
      "127.0.0.40",
      { env: {} }
    );
    if (imp.status !== 503 || imp.body.ok !== false || imp.body.aiStatus !== "unconfigured" || imp.body.improvedText) {
      throw new Error(`Expected 503 unconfigured improve result (no fake rewrite), got ${JSON.stringify(imp)}`);
    }

    let apiCalledForPlaceholder = false;
    const placeholder = await processInquiryPayload(
      { action: "improve", inquiryType: "UI/UX design", message: "need website redesign" },
      "127.0.0.40",
      {
        env: { GEMINI_API_KEY: "MY_GEMINI_API_KEY" },
        geminiGenerateContent: async () => {
          apiCalledForPlaceholder = true;
          return { text: "should never run" };
        },
      }
    );
    if (placeholder.status !== 503 || placeholder.body.aiStatus !== "unconfigured" || apiCalledForPlaceholder) {
      throw new Error(`Expected placeholder key to short-circuit cleanly, got ${JSON.stringify(placeholder)}`);
    }
  });

  await test("AI helper uses gemini-3.5-flash-lite, falls back to gemini-helium on transient 503, and parses strict JSON schema", async () => {
    const { processInquiryPayload } = await import("../src/server/inquiryHandler.js");
    const calledModels = [];

    const val = await processInquiryPayload(
      { action: "validate", inquiryType: "Website development", message: "Need a React site launched in 3 weeks." },
      "127.0.0.41",
      {
        env: { GEMINI_API_KEY: "test_secret_not_logged" },
        geminiGenerateContent: async (req) => {
          calledModels.push(req.model);
          if (req.model === "gemini-3.5-flash-lite") {
            const err = new Error('{"error":{"code":503,"status":"UNAVAILABLE","message":"high demand"}}');
            err.status = 503;
            throw err;
          }
          return {
            text: JSON.stringify({
              classification: "RELEVANT",
              reason: "Clear web development scope.",
              feedback: "Looks clear and ready to submit.",
              suggestion: null,
            }),
          };
        },
      }
    );
    if (
      val.status !== 200 ||
      val.body.aiAvailable !== true ||
      val.body.classification !== "RELEVANT" ||
      calledModels[0] !== "gemini-3.5-flash-lite" ||
      calledModels[1] !== "gemini-helium"
    ) {
      throw new Error(`Expected 503 fallback to gemini-helium, got models=${JSON.stringify(calledModels)} res=${JSON.stringify(val)}`);
    }

    const imp = await processInquiryPayload(
      { action: "improve", inquiryType: "Website development", message: "need react site fast" },
      "127.0.0.41",
      {
        env: { GEMINI_API_KEY: "test_secret_not_logged" },
        geminiGenerateContent: async () => ({
          text: '"I am looking for a React website with a quick turnaround. Please share your availability."',
        }),
      }
    );
    if (
      imp.status !== 200 ||
      !imp.body.ok ||
      imp.body.aiStatus !== "ok" ||
      !imp.body.improvedText.includes("React website") ||
      imp.body.improvedText.startsWith('"')
    ) {
      throw new Error(`Expected successful quote-stripped AI rewrite, got ${JSON.stringify(imp)}`);
    }
  });

  await test("AI helper returns accurate HTTP statuses for 429, 404, 403, 401, API_KEY_INVALID, timeout, and malformed JSON without retrying non-transient errors", async () => {
    const { processInquiryPayload } = await import("../src/server/inquiryHandler.js");
    const secret = "AIzaTEST_SECRET_VALUE_999";

    const cases = [
      {
        name: "429 rate limit",
        err: Object.assign(new Error("RESOURCE_EXHAUSTED quota exceeded deadline"), { status: 429 }),
        expectedStatus: 429,
        expectedAiStatus: "rate_limited",
      },
      {
        name: "404 model unavailable",
        err: Object.assign(new Error("NOT_FOUND model not available"), { status: 404 }),
        expectedStatus: 404,
        expectedAiStatus: "error",
      },
      {
        name: "403 permission denied",
        err: Object.assign(new Error(`PERMISSION_DENIED for key ${secret}`), { status: 403 }),
        expectedStatus: 403,
        expectedAiStatus: "error",
      },
      {
        name: "401 unauthenticated",
        err: Object.assign(new Error("UNAUTHENTICATED request"), { status: 401 }),
        expectedStatus: 401,
        expectedAiStatus: "error",
      },
      {
        name: "400 invalid api key",
        err: Object.assign(
          new Error('{"error":{"code":400,"message":"API key not valid.","status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}'),
          { status: 400 }
        ),
        expectedStatus: 401,
        expectedAiStatus: "error",
      },
      {
        name: "timeout",
        err: Object.assign(new Error("Request timed out"), { name: "AbortError" }),
        expectedStatus: 504,
        expectedAiStatus: "timeout",
      },
    ];

    for (const c of cases) {
      let calls = 0;
      const res = await processInquiryPayload(
        { action: "improve", inquiryType: "UI/UX design", message: "need redesign" },
        "127.0.0.42",
        {
          // Intentionally leave GEMINI_MODEL unset to prove non-transient errors do NOT trigger fallback retries
          env: { GEMINI_API_KEY: secret },
          geminiGenerateContent: async () => {
            calls++;
            throw c.err;
          },
        }
      );
      const expectedCalls = c.expectedAiStatus === "timeout" ? 2 : 1;
      if (
        res.status !== c.expectedStatus ||
        res.body.ok !== false ||
        res.body.aiStatus !== c.expectedAiStatus ||
        calls !== expectedCalls ||
        JSON.stringify(res.body).includes(secret)
      ) {
        throw new Error(`Case ${c.name} failed (calls=${calls}): ${JSON.stringify(res)}`);
      }
    }

    const badJson = await processInquiryPayload(
      { action: "validate", inquiryType: "UI/UX design", message: "Testing malformed JSON output handling." },
      "127.0.0.42",
      {
        env: { GEMINI_API_KEY: secret, GEMINI_MODEL: "gemini-helium" },
        geminiGenerateContent: async () => ({ text: "not valid json {{" }),
      }
    );
    if (badJson.status !== 200 || badJson.body.aiAvailable !== false || badJson.body.aiStatus !== "error") {
      throw new Error(`Malformed JSON should report aiAvailable=false honestly, got ${JSON.stringify(badJson)}`);
    }
  });

  // --- Part 6: Dynamic AI Service Subscription Generator ---
  await test("generate_plan validates categories, sanitizes invented prices, rejects incomplete output, and includes plan in submitted inquiry", async () => {
    const { processInquiryPayload } = await import("../src/server/inquiryHandler.js");
    const { VERIFIED_PRICING_NOTICE } = await import("../src/server/geminiService.js");

    // 1. Invalid service rejected with 400
    const badCat = await processInquiryPayload(
      { action: "generate_plan", inquiryType: "Crypto Mining" },
      "127.0.0.50",
      { env: { GEMINI_API_KEY: "test_key_plan" } }
    );
    if (badCat.status !== 400 || badCat.body.ok) {
      throw new Error(`Expected 400 for invalid category, got ${JSON.stringify(badCat)}`);
    }

    // 2. Valid plan returned & any invented AI currency/price amounts stripped strictly
    const generated = await processInquiryPayload(
      { action: "generate_plan", inquiryType: "Website development", message: "Landing page for studio" },
      "127.0.0.50",
      {
        env: { GEMINI_API_KEY: "test_key_plan" },
        geminiGenerateContent: async () => ({
          text: JSON.stringify({
            planName: "Launchpad Web Build",
            projectOverview: "Custom responsive website built for fast loading and clean storytelling.",
            scopeOfWork: [
              "Information architecture and responsive layout setup",
              "Frontend engineering with smooth interactions",
              "Contact form integration and deployment",
              "SEO metadata setup for $500 extra",
            ],
            deliverables: [
              "Deployed production website",
              "Responsive desktop and mobile views",
              "Handover documentation",
            ],
            recommendedTimeline: "2–4 weeks",
            subscriptionStructure: "One-Time Project",
            subscriptionRationale: "Best fit for a well-scoped launch website.",
            pricing: "$2,500 flat fee",
            additionalRecommendations: [
              "Monthly maintenance plan",
              "₹15,000 analytics bundle",
            ],
          }),
        }),
      }
    );
    if (
      generated.status !== 200 ||
      !generated.body.ok ||
      generated.body.plan.pricing !== VERIFIED_PRICING_NOTICE ||
      generated.body.plan.scopeOfWork.some((s) => s.includes("$500")) ||
      generated.body.plan.additionalRecommendations.some((s) => s.includes("₹"))
    ) {
      throw new Error(`Price sanitization failed: ${JSON.stringify(generated)}`);
    }

    // 3. Incomplete schema rejected cleanly with 502
    const badSchema = await processInquiryPayload(
      { action: "generate_plan", inquiryType: "UI/UX design" },
      "127.0.0.50",
      {
        env: { GEMINI_API_KEY: "test_key_plan" },
        geminiGenerateContent: async () => ({
          text: JSON.stringify({ planName: "Incomplete", scopeOfWork: [] }),
        }),
      }
    );
    if (badSchema.status !== 502 || badSchema.body.ok) {
      throw new Error(`Expected 502 for incomplete plan schema, got ${JSON.stringify(badSchema)}`);
    }

    // 4. Submitting an inquiry with a customized servicePlan attaches it cleanly to Sheets AND Resend message body
    let savedSheetBody = null;
    let sentResendBody = null;
    const submitRes = await processInquiryPayload(
      {
        action: "submit",
        name: "Maya Kulkarni",
        email: "maya.plan@example.com",
        phone: "+91 9876543210",
        inquiryType: "Website development",
        message: "We are launching next month and loved the proposed roadmap.",
        servicePlan: {
          ...generated.body.plan,
          planName: "Studio Launch Web Sprint",
          customized: true,
        },
      },
      "127.0.0.51",
      {
        env: {
          GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbTEST123456/exec",
          RESEND_API_KEY: "re_test_key_plan",
          RESEND_FROM_EMAIL: "Portfolio <noreply@example.com>",
          CONTACT_RECIPIENT_EMAIL: "draque.67907@gmail.com",
        },
        fetchImpl: async (_url, init) => {
          savedSheetBody = JSON.parse(init.body);
          return new Response(
            JSON.stringify({ ok: true, submissionId: "INQ-PLAN-001", status: "New" }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        },
        emailFetchImpl: async (_url, init) => {
          sentResendBody = JSON.parse(init.body);
          return new Response(JSON.stringify({ id: "em_plan_1" }), { status: 200 });
        },
      }
    );
    if (
      submitRes.status !== 200 ||
      !submitRes.body.ok ||
      submitRes.body.attachedPlanName !== "Studio Launch Web Sprint" ||
      !savedSheetBody?.message?.includes("Studio Launch Web Sprint") ||
      !savedSheetBody?.message?.includes("SERVICE PROPOSAL (CUSTOMIZED)") ||
      !sentResendBody?.text?.includes("Studio Launch Web Sprint")
    ) {
      throw new Error(`Service plan was not preserved across Sheets & Resend: ${JSON.stringify({ submitRes, savedSheetBody, sentResendBody })}`);
    }
  });

  console.log(`\n=== RESULTS: ${passed}/${total} TESTS PASSED ===`);
  if (passed !== total) {
    process.exit(1);
  }
}

runTests().catch((e) => {
  console.error("Test runner failed:", e);
  process.exit(1);
});
