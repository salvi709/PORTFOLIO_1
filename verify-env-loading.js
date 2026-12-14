/**
 * Verify that environment variables are loaded correctly
 * Tests the loading mechanism without exposing values
 */

// Test 1: Check if .env file exists
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, '.env');

console.log("=" .repeat(70));
console.log("ENVIRONMENT LOADING VERIFICATION");
console.log("=" .repeat(70));
console.log();

// Check .env file
if (fs.existsSync(envPath)) {
  const stats = fs.statSync(envPath);
  console.log("✅ .env file exists");
  console.log(`   Location: ${envPath}`);
  console.log(`   Size: ${stats.size} bytes`);
  console.log(`   Modified: ${stats.mtime.toISOString()}`);
} else {
  console.log("❌ .env file NOT found");
  console.log(`   Expected at: ${envPath}`);
  process.exit(1);
}

console.log();

// Test 2: Load environment variables using Node.js built-in support
console.log("Loading environment variables...");

// Node.js v20.6.0+ has built-in .env support
// Vite also automatically loads .env files
const candidates = ['.env.local', '.env'];
let loaded = false;

for (const filename of candidates) {
  const filePath = path.resolve(__dirname, filename);
  if (!fs.existsSync(filePath)) continue;
  
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    let count = 0;
    
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).replace(/^export\s+/, '').trim();
      if (!key || process.env[key] !== undefined) continue;
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
      count++;
    }
    
    console.log(`✅ Loaded ${count} variables from ${filename}`);
    loaded = true;
    break;
  } catch (err) {
    console.log(`⚠️  Could not read ${filename}: ${err.message}`);
  }
}

if (!loaded) {
  console.log("⚠️  No .env file was loaded");
}

console.log();

// Test 3: Check which variables are configured
console.log("Checking required variables (without exposing values)...");
console.log();

const requiredVars = [
  { name: 'GEMINI_API_KEY', critical: true, pattern: /^AIzaSy[A-Za-z0-9_-]{33}$/ },
  { name: 'GOOGLE_APPS_SCRIPT_URL', critical: true, pattern: /https:\/\/script\.google\.com.*\/exec$/ },
  { name: 'GOOGLE_SHEETS_SPREADSHEET_ID', critical: false, pattern: /^[a-zA-Z0-9-_]{15,}$/ },
  { name: 'GOOGLE_SERVICE_ACCOUNT_EMAIL', critical: false, pattern: /.+@.+\.iam\.gserviceaccount\.com$/ },
  { name: 'RESEND_API_KEY', critical: false, pattern: /^re_[a-zA-Z0-9]+$/ },
  { name: 'RESEND_FROM_EMAIL', critical: false, pattern: /.+@.+/ },
  { name: 'CONTACT_RECIPIENT_EMAIL', critical: false, pattern: /.+@.+/ },
];

let criticalMissing = 0;
let optionalMissing = 0;

for (const v of requiredVars) {
  const value = process.env[v.name];
  const isEmpty = !value || value.trim() === '';
  const isPlaceholder = value && /^(your_|placeholder|paste_|replace_|<.*>|PASTE_YOUR)/i.test(value);
  
  if (isEmpty || isPlaceholder) {
    const icon = v.critical ? '❌' : '⚠️ ';
    console.log(`${icon} ${v.name}: NOT SET`);
    if (v.critical) criticalMissing++;
    else optionalMissing++;
  } else {
    const isValid = v.pattern ? v.pattern.test(value) : true;
    const length = value.length;
    
    if (isValid) {
      console.log(`✅ ${v.name}: CONFIGURED (length: ${length}, format: valid)`);
    } else {
      console.log(`⚠️  ${v.name}: CONFIGURED (length: ${length}, format: check manually)`);
    }
  }
}

console.log();
console.log("=" .repeat(70));
console.log("SUMMARY");
console.log("=" .repeat(70));

if (criticalMissing > 0) {
  console.log(`❌ ${criticalMissing} critical variable(s) missing`);
  console.log("   AI features will NOT work without GEMINI_API_KEY");
  console.log("   Form submissions need Google Sheets configuration");
} else {
  console.log("✅ All critical variables are configured!");
}

if (optionalMissing > 0) {
  console.log(`⚠️  ${optionalMissing} optional variable(s) missing`);
  console.log("   These are recommended but not required");
}

console.log();

if (criticalMissing === 0 && optionalMissing === 0) {
  console.log("🎉 Perfect! All variables are configured.");
  console.log("   Ready to test AI features.");
  process.exit(0);
} else if (criticalMissing === 0) {
  console.log("👍 Critical variables are set. Ready for basic testing.");
  process.exit(0);
} else {
  console.log("⚠️  Please add the missing critical variables to .env file.");
  process.exit(1);
}
