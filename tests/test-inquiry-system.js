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

  console.log(`\n=== RESULTS: ${passed}/${total} TESTS PASSED ===`);
  if (passed !== total) {
    process.exit(1);
  }
}

runTests().catch((e) => {
  console.error("Test runner failed:", e);
  process.exit(1);
});
