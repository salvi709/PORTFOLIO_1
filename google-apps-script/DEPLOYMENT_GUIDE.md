# Google Sheets & Email Notification Setup Guide (Google Apps Script)
### Portfolio Leads — Contacts Database & Email Alerts

Follow these steps to authorize, deploy, and connect your **Portfolio Leads** Google Spreadsheet (`Contacts` tab) and automatic HTML email notifications using **`google-apps-script/Code.gs`**.

---

## Step 1: Sign in with the Correct Google Account

Sign in to Google using **`draque.67907@gmail.com`** (the Google account that owns your **Portfolio Leads** spreadsheet and will send/receive inquiry notification emails).

---

## Step 2: Prepare Your Spreadsheet

1. Open your Google Sheet named **`Portfolio Leads`** (or create it at [sheets.new](https://sheets.new)).
2. Ensure the tab is named **`Contacts`** and Row 1 contains these 9 exact column headers (or leave the sheet empty so `authorizeAndTestSetup` creates them automatically):
   `Submission ID` | `Date & Time` | `Full Name` | `Email` | `Phone` | `Inquiry Type` | `Subject` | `Message` | `Status`
3. Copy the Spreadsheet ID from the URL:
   `https://docs.google.com/spreadsheets/d/` **`YOUR_SPREADSHEET_ID_HERE`** `/edit`

---

## Step 3: Paste & Configure `Code.gs`

1. Open your existing standalone script at [script.google.com](https://script.google.com) (or click **New project**).
2. Replace the entire `Code.gs` contents with **`google-apps-script/Code.gs`**.
3. Replace `"PASTE_YOUR_SPREADSHEET_ID_HERE"` in `SPREADSHEET_ID` with your actual Spreadsheet ID.
4. Click **Save** (`Ctrl + S` / `Cmd + S`).

---

## Step 4: Trigger Google Authorization Manually First

1. In the Apps Script editor toolbar, select **`authorizeAndTestSetup`** from the function dropdown (next to **Debug**).
2. Click **Run**.
3. When the **"Authorization required"** dialog opens:
   - Click **Review permissions**.
   - Choose **`draque.67907@gmail.com`**.
   - If Google shows *"Google hasn't verified this app"*, click **Advanced** → **Go to [Project Name] (unsafe)**.
   - Click **Allow** to grant both permissions:
     - **See, edit, create, and delete all your Google Sheets spreadsheets** (writes inquiries to `Contacts`)
     - **Send email as you** (sends formatted HTML inquiry alerts with client `Reply-To`)
4. Check the **Execution log** at the bottom — confirm it prints `Authorization & Setup OK!`.

---

## Step 5: Deploy (or Update) the Web App

### First-Time Deployment
1. Click **Deploy** → **New deployment**.
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Set:
   - **Execute as**: **`Me (draque.67907@gmail.com)`**
   - **Who has access**: **`Anyone`**
4. Click **Deploy** and copy the **`/exec`** Web App URL.

### Updating an Existing Deployment After Code Changes
> Editing `Code.gs` alone does **not** update your live `/exec` URL. You must publish a new version:
1. Click **Deploy** → **Manage deployments**.
2. Click the **Edit** (pencil) icon on your active Web App deployment.
3. Under **Version**, choose **New version**.
4. Confirm **Execute as: Me** and **Who has access: Anyone**, then click **Deploy**.

---

## Step 6: Connect to Vercel & Local Backend

Add these server-side environment variables (never prefixed with `VITE_`):

- **Vercel**: Project Settings → Environment Variables → enable for **Production** (and Preview/Development as needed), then **redeploy** so the serverless `/api/contact` route receives the updated values.

```env
# Required for Google Apps Script backend (must end in /exec)
GOOGLE_APPS_SCRIPT_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec

# Required for the secured Code.gs endpoint (minimum 16 characters; match Apps Script Script Property)
APPS_SCRIPT_SHARED_SECRET=

# Optional: send notification emails via Resend instead of Apps Script MailApp
# When both RESEND_API_KEY and RESEND_FROM_EMAIL are set, Apps Script skips MailApp automatically
RESEND_API_KEY=
RESEND_FROM_EMAIL=
CONTACT_RECIPIENT_EMAIL=draque.67907@gmail.com
```

> **Security Setup**: In Apps Script, open **Project Settings → Script Properties** and add `APPS_SCRIPT_SHARED_SECRET` with a strong random value (at least 16 characters). Set the exact same value in your backend environment before republishing a **New version** under **Deploy → Manage deployments**. Requests without a matching secret are rejected.

> **Note**: If you previously deployed `Code.gs` before `"Graphic design"` and `skipEmail` were added, republish a **New version** under **Deploy → Manage deployments**. The Vercel API also automatically bridges `"Graphic design"` safely to `"Other"` if an older deployment has not yet been updated.

