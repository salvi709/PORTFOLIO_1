# Google Sheets Integration Setup Guide (Google Apps Script)
### Portfolio Leads — Contacts Database

Follow these steps to connect your **Portfolio Leads** Google Spreadsheet (`Contacts` tab) using the standalone Google Apps Script Web App (`Code.gs`).

---

## Step 1: Copy Your Spreadsheet ID

1. Open your Google Sheet named **`Portfolio Leads`** (or create it at [sheets.new](https://sheets.new)).
2. Create or rename a tab to **`Contacts`** (if missing, the script creates **`Contacts`** automatically with the 9 column headers).
3. Copy the Spreadsheet ID from the URL:
   `https://docs.google.com/spreadsheets/d/` **`YOUR_SPREADSHEET_ID_HERE`** `/edit`

---

## Step 2: Create the Standalone Apps Script Project

1. Open [script.google.com](https://script.google.com) and click **New project**.
2. Paste the full contents of **`google-apps-script/Code.gs`** into the editor.
3. Replace `"PASTE_YOUR_SPREADSHEET_ID_HERE"` on line `SPREADSHEET_ID` with your actual Spreadsheet ID.
4. Click **Save** (`Ctrl + S` / `Cmd + S`).

---

## Step 3: Deploy as a Web App

1. Click **Deploy** → **New deployment**.
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Set:
   - **Execute as**: **`Me`**
   - **Who has access**: **`Anyone`**
4. Click **Deploy**, authorize spreadsheet access when prompted, and copy the `/exec` Web App URL.

---

## Step 4: Connect to Portfolio Backend

Set **`GOOGLE_APPS_SCRIPT_URL`** in your server environment variables / hosting secrets (never prefixed with `VITE_`):

```env
GOOGLE_APPS_SCRIPT_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
```
