/**
 * Test what environment variables the backend can actually see
 * Run this with: node test-backend-env.js
 */

console.log("=".repeat(70));
console.log("BACKEND ENVIRONMENT DIAGNOSTIC");
console.log("=".repeat(70));
console.log(`Working Directory: ${process.cwd()}`);
console.log(`Node Version: ${process.version}`);
console.log();

// Check critical environment variables
const vars = [
  'GEMINI_API_KEY',
  'GOOGLE_APPS_SCRIPT_URL',
  'GOOGLE_SHEETS_SPREADSHEET_ID',
  'GOOGLE_SERVICE_ACCOUNT_EMAIL',
  'RESEND_API_KEY',
  'RESEND_FROM_EMAIL',
  'CONTACT_RECIPIENT_EMAIL',
  'GITHUB_TOKEN',
];

console.log("Environment Variables Status:");
console.log("-".repeat(70));

for (const varName of vars) {
  const value = process.env[varName];
  if (!value || value.trim() === '') {
    console.log(`❌ ${varName}: NOT SET or EMPTY`);
  } else {
    const len = value.length;
    const preview = value.length > 8 
      ? `${value.substring(0, 4)}...${value.substring(value.length - 4)}`
      : '***';
    console.log(`✅ ${varName}: SET (length: ${len}, preview: ${preview})`);
  }
}

console.log();
console.log("=".repeat(70));

// Now try to load .env file explicitly
console.log("Attempting to load .env file...");
console.log();

import fs from 'fs';
import path from 'path';

const envPath = path.resolve(process.cwd(), '.env');

if (!fs.existsSync(envPath)) {
  console.log(`❌ .env file NOT found at: ${envPath}`);
  process.exit(1);
}

console.log(`✅ .env file found at: ${envPath}`);
const content = fs.readFileSync(envPath, 'utf8');
const lines = content.split(/\r?\n/);

let foundVars = 0;
let emptyVars = 0;

console.log();
console.log("Parsing .env file:");
console.log("-".repeat(70));

for (const rawLine of lines) {
  const line = rawLine.trim();
  if (!line || line.startsWith('#')) continue;
  
  const eqIdx = line.indexOf('=');
  if (eqIdx <= 0) continue;
  
  const key = line.slice(0, eqIdx).trim();
  let val = line.slice(eqIdx + 1).trim();
  
  // Strip quotes
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1);
  }
  
  if (val === '') {
    console.log(`📄 ${key}= (EMPTY in file)`);
    emptyVars++;
  } else {
    const len = val.length;
    const preview = val.length > 8 
      ? `${val.substring(0, 4)}...${val.substring(val.length - 4)}`
      : '***';
    console.log(`📄 ${key}= [${len} chars, preview: ${preview}]`);
    foundVars++;
    
    // Load into process.env if not already set
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

console.log();
console.log(`Found ${foundVars} variables with values, ${emptyVars} empty`);
console.log();

// Now check if the backend services can read them
console.log("=".repeat(70));
console.log("TESTING BACKEND SERVICES");
console.log("=".repeat(70));

try {
  const { isGeminiConfigured } = await import('./src/server/geminiService.js');
  const { isGoogleSheetsConfigured, getGoogleSheetsConfigDiagnostics } = await import('./src/server/googleSheetsService.js');
  const { isResendConfigured, getResendConfigDiagnostics } = await import('./src/server/emailService.js');
  
  console.log();
  console.log("1. GEMINI AI:");
  const geminiOk = isGeminiConfigured();
  console.log(`   Configured: ${geminiOk ? '✅ YES' : '❌ NO'}`);
  
  console.log();
  console.log("2. GOOGLE SHEETS:");
  const sheetsOk = isGoogleSheetsConfigured();
  const sheetsDiag = getGoogleSheetsConfigDiagnostics();
  console.log(`   Configured: ${sheetsOk ? '✅ YES' : '❌ NO'}`);
  console.log(`   Backend: ${sheetsDiag.backend}`);
  console.log(`   Reason: ${sheetsDiag.reason}`);
  
  console.log();
  console.log("3. RESEND EMAIL:");
  const resendOk = isResendConfigured();
  const resendDiag = getResendConfigDiagnostics();
  console.log(`   Configured: ${resendOk ? '✅ YES' : '❌ NO'}`);
  console.log(`   Reason: ${resendDiag.reason}`);
  
  console.log();
  console.log("=".repeat(70));
  
  if (!geminiOk) {
    console.log();
    console.log("❌ PROBLEM: GEMINI_API_KEY is not set or invalid");
    console.log("   The .env file has: GEMINI_API_KEY=");
    console.log("   You need to add your actual API key after the = sign");
  }
  
  if (!sheetsOk) {
    console.log();
    console.log("❌ PROBLEM: Google Sheets is not configured");
    console.log("   You need to add EITHER:");
    console.log("   - GOOGLE_APPS_SCRIPT_URL=https://script.google.com/.../exec");
    console.log("   OR");
    console.log("   - GOOGLE_SHEETS_SPREADSHEET_ID + SERVICE_ACCOUNT_EMAIL + PRIVATE_KEY");
  }
  
} catch (err) {
  console.error("Failed to import backend services:", err.message);
}
