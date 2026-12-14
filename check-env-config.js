/**
 * Environment Configuration Checker
 * Checks which environment variables are configured without revealing secrets
 * Usage: node check-env-config.js
 */

import { isGeminiConfigured } from "./src/server/geminiService.js";
import { isResendConfigured, getResendConfigDiagnostics } from "./src/server/emailService.js";
import { isGoogleSheetsConfigured, getGoogleSheetsConfigDiagnostics } from "./src/server/googleSheetsService.js";

function maskValue(value) {
  if (!value || value.length === 0) return "❌ NOT SET";
  if (value.length < 8) return "✅ SET (too short to mask)";
  return `✅ SET (${value.substring(0, 4)}...${value.substring(value.length - 4)})`;
}

function checkBasicEnvVar(name) {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    return { configured: false, display: "❌ NOT SET" };
  }
  if (value.length < 8) {
    return { configured: true, display: "✅ SET" };
  }
  return { 
    configured: true, 
    display: `✅ SET (${value.substring(0, 4)}...${value.substring(value.length - 4)})`
  };
}

console.log("=" .repeat(70));
console.log("ENVIRONMENT CONFIGURATION CHECK");
console.log("=" .repeat(70));
console.log(`Time: ${new Date().toISOString()}\n`);

// Check Gemini AI
console.log("1. GEMINI AI (Required for Refine Message & AI Review)");
console.log("-" .repeat(70));
const geminiConfigured = isGeminiConfigured();
console.log(`   GEMINI_API_KEY: ${checkBasicEnvVar("GEMINI_API_KEY").display}`);
console.log(`   GEMINI_MODEL: ${process.env.GEMINI_MODEL || "(using default: gemini-3.5-flash-lite)"}`);
console.log(`   Status: ${geminiConfigured ? "✅ CONFIGURED" : "❌ NOT CONFIGURED"}`);
console.log();

// Check Google Sheets
console.log("2. GOOGLE SHEETS (Required for form submissions)");
console.log("-" .repeat(70));
const sheetsDiag = getGoogleSheetsConfigDiagnostics();
console.log(`   Backend: ${sheetsDiag.backend}`);
console.log(`   Status: ${sheetsDiag.configured ? "✅ CONFIGURED" : "❌ NOT CONFIGURED"}`);

if (sheetsDiag.backend === "google_sheets_api") {
  console.log(`   GOOGLE_SHEETS_SPREADSHEET_ID: ${checkBasicEnvVar("GOOGLE_SHEETS_SPREADSHEET_ID").display}`);
  console.log(`   GOOGLE_SERVICE_ACCOUNT_EMAIL: ${checkBasicEnvVar("GOOGLE_SERVICE_ACCOUNT_EMAIL").display}`);
  console.log(`   GOOGLE_PRIVATE_KEY: ${sheetsDiag.validPrivateKeyPem ? "✅ VALID PEM FORMAT" : "❌ INVALID OR MISSING"}`);
} else if (sheetsDiag.backend === "google_apps_script") {
  console.log(`   GOOGLE_APPS_SCRIPT_URL: ${checkBasicEnvVar("GOOGLE_APPS_SCRIPT_URL").display}`);
} else {
  console.log(`   Reason: ${sheetsDiag.reason}`);
}
console.log();

// Check Resend Email
console.log("3. RESEND EMAIL (Optional but recommended)");
console.log("-" .repeat(70));
const resendDiag = getResendConfigDiagnostics();
console.log(`   RESEND_API_KEY: ${checkBasicEnvVar("RESEND_API_KEY").display}`);
console.log(`   RESEND_FROM_EMAIL: ${checkBasicEnvVar("RESEND_FROM_EMAIL").display}`);
console.log(`   CONTACT_RECIPIENT_EMAIL: ${checkBasicEnvVar("CONTACT_RECIPIENT_EMAIL").display}`);
console.log(`   Status: ${resendDiag.configured ? "✅ CONFIGURED" : "❌ NOT CONFIGURED"}`);
if (!resendDiag.configured) {
  console.log(`   Reason: ${resendDiag.reason}`);
}
console.log();

// Check GitHub
console.log("4. GITHUB (Optional)");
console.log("-" .repeat(70));
console.log(`   GITHUB_TOKEN: ${checkBasicEnvVar("GITHUB_TOKEN").display}`);
console.log();

// Summary
console.log("=" .repeat(70));
console.log("CONFIGURATION SUMMARY");
console.log("=" .repeat(70));

const criticalMissing = [];
const recommendedMissing = [];

if (!geminiConfigured) {
  criticalMissing.push("GEMINI_API_KEY");
}

if (!sheetsDiag.configured) {
  criticalMissing.push("Google Sheets configuration");
}

if (!resendDiag.configured) {
  recommendedMissing.push("Resend email configuration");
}

if (criticalMissing.length > 0) {
  console.log("\n❌ CRITICAL MISSING:");
  criticalMissing.forEach(item => console.log(`   - ${item}`));
}

if (recommendedMissing.length > 0) {
  console.log("\n⚠️  RECOMMENDED MISSING:");
  recommendedMissing.forEach(item => console.log(`   - ${item}`));
}

if (criticalMissing.length === 0) {
  console.log("\n✅ All critical configurations are set!");
  
  if (recommendedMissing.length === 0) {
    console.log("✅ All recommended configurations are set!");
    console.log("\n🚀 Your portfolio is fully configured and ready to deploy!");
  } else {
    console.log("\n💡 Consider adding recommended configurations for full functionality.");
  }
} else {
  console.log("\n⚠️  Your portfolio needs critical environment variables to function properly.");
  console.log("   Please add the missing configurations to .env file.");
}

console.log();
