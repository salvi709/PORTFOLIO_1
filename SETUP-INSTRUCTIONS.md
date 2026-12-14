# Portfolio Environment Setup Instructions

## Current Status
✅ Dependencies installed
✅ `.env` file created
✅ `.gitignore` configured correctly
❌ Environment variables need to be added

## Step 1: Add Gemini API Key (CRITICAL)

### Get Your API Key
1. Visit: https://aistudio.google.com/app/apikey
2. Sign in with your Google account
3. Click "Create API key"
4. Copy the key (starts with `AIzaSy...`)

### Add to `.env` File
Open `.env` in your editor and replace line 7:

**Before:**
```env
GEMINI_API_KEY=
```

**After:**
```env
GEMINI_API_KEY=AIzaSyXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
```

**Important:** Paste your actual API key (without quotes)

---

## Step 2: Configure Google Sheets (CRITICAL)

Choose ONE option:

### Option A: Google Apps Script (Easiest)
1. Follow instructions in `google-apps-script/DEPLOYMENT_GUIDE.md`
2. Deploy the script and get your `/exec` URL
3. Add to `.env`:
   ```env
   GOOGLE_APPS_SCRIPT_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
   ```

### Option B: Direct Sheets API (Recommended for Production)
1. Create a service account in Google Cloud Console
2. Share your spreadsheet with the service account email (Editor access)
3. Enable Google Sheets API
4. Add to `.env`:
   ```env
   GOOGLE_SHEETS_SPREADSHEET_ID=1AbC...xyz
   GOOGLE_SERVICE_ACCOUNT_EMAIL=portfolio@project.iam.gserviceaccount.com
   GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----
   MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC...
   -----END PRIVATE KEY-----"
   ```

---

## Step 3: Configure Email Notifications (RECOMMENDED)

1. Sign up at https://resend.com
2. Verify your domain or use test email
3. Get your API key
4. Add to `.env`:
   ```env
   RESEND_API_KEY=re_123...abc
   RESEND_FROM_EMAIL=Portfolio <inquiries@yourdomain.com>
   CONTACT_RECIPIENT_EMAIL=draque.67907@gmail.com
   ```

---

## Step 4: Verify Configuration

After adding environment variables, run:
```bash
node check-env-config.js
```

You should see:
```
✅ All critical configurations are set!
```

---

## Step 5: Test AI Features Locally

### Start Dev Server
```bash
npm run dev
```

### In Another Terminal, Test Endpoints
```bash
node test-ai-endpoints.js
```

Expected output:
```
✅ AI is working correctly
```

### Test in Browser
1. Open http://localhost:3000
2. Navigate to contact form
3. Type a message in the textarea
4. Click outside (blur) → Should see "✓ Ready to submit"
5. Click "Refine message" button → Should show improved text

---

## Step 6: Deploy to Vercel

### Add Environment Variables in Vercel
1. Go to: Vercel Dashboard → Your Project → Settings → Environment Variables
2. Add these variables (same values as local `.env`):
   - `GEMINI_API_KEY`
   - `GOOGLE_APPS_SCRIPT_URL` (or Sheets API credentials)
   - `RESEND_API_KEY` (optional)
   - `RESEND_FROM_EMAIL` (optional)
   - `CONTACT_RECIPIENT_EMAIL` (optional)
3. Enable for: **Production**, **Preview**, **Development**
4. Click "Save"

### Redeploy
```bash
git add .
git commit -m "Configure environment variables"
git push origin main
```

Or click "Redeploy" in Vercel dashboard.

---

## Troubleshooting

### "AI is not available"
- Check that `GEMINI_API_KEY` is set in `.env`
- Verify the key is valid (copy it again from AI Studio)
- Restart dev server after changing `.env`

### "Form submission failed"
- Check Google Sheets configuration
- Verify spreadsheet is shared with service account
- Check Apps Script deployment URL ends in `/exec`

### "Email notification failed"
- Check Resend API key is valid
- Verify sender email is verified in Resend
- This is non-critical; form will still save to database

---

## Security Checklist
✅ `.env` is Git-ignored
✅ `.env.example` has no secrets
✅ No API keys in frontend code
✅ No `VITE_` prefix on secrets
✅ Vercel environment variables are encrypted

---

## Next Steps After Configuration

1. Run `node check-env-config.js` - should show all green
2. Run `npm run dev` - start local dev server
3. Run `node test-ai-endpoints.js` - test AI endpoints
4. Test in browser at http://localhost:3000
5. Run `npm run build` - verify production build works
6. Deploy to Vercel with environment variables
7. Test production deployment

---

**Need Help?**
- Gemini API: https://ai.google.dev/gemini-api/docs
- Resend Docs: https://resend.com/docs
- Google Sheets API: https://developers.google.com/sheets/api
