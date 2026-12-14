# Interactive script to add credentials to .env file
# Run with: powershell -ExecutionPolicy Bypass -File add-credentials.ps1

Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host "PORTFOLIO ENVIRONMENT CONFIGURATION HELPER" -ForegroundColor Cyan
Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host ""

# Check if .env exists
if (-not (Test-Path ".env")) {
    Write-Host "ERROR: .env file not found!" -ForegroundColor Red
    exit 1
}

Write-Host "Current .env file status:" -ForegroundColor Yellow
Write-Host ""

# Read current values
$envContent = Get-Content ".env" -Raw
$lines = $envContent -split "`n"

$vars = @(
    @{Name="GEMINI_API_KEY"; Description="Gemini AI API key"; Example="AIzaSyXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"; Required=$true}
    @{Name="GOOGLE_APPS_SCRIPT_URL"; Description="Google Apps Script Web App URL"; Example="https://script.google.com/macros/s/YOUR_ID/exec"; Required=$true}
    @{Name="RESEND_API_KEY"; Description="Resend API key"; Example="re_XXXXXXXXXXXXXXXXXXXXXXXXXXXX"; Required=$false}
    @{Name="RESEND_FROM_EMAIL"; Description="Resend sender email"; Example="inquiries@yourdomain.com"; Required=$false}
)

foreach ($var in $vars) {
    $pattern = "^$($var.Name)=(.*)$"
    $line = $lines | Where-Object { $_ -match $pattern } | Select-Object -First 1
    
    if ($line) {
        $matches = [regex]::Match($line, $pattern)
        $value = $matches.Groups[1].Value.Trim()
        
        if ($value -eq "") {
            $status = "EMPTY"
            $color = "Red"
        } else {
            $status = "SET (length: $($value.Length))"
            $color = "Green"
        }
        
        $reqText = if ($var.Required) { "[REQUIRED]" } else { "[OPTIONAL]" }
        Write-Host "  $($var.Name): " -NoNewline
        Write-Host "$status $reqText" -ForegroundColor $color
    }
}

Write-Host ""
Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "INSTRUCTIONS:" -ForegroundColor Yellow
Write-Host ""
Write-Host "1. Open .env file in your text editor" -ForegroundColor White
Write-Host "2. Find each variable (e.g., GEMINI_API_KEY=)" -ForegroundColor White
Write-Host "3. Add your value after the = sign (NO SPACES)" -ForegroundColor White
Write-Host "   Example: GEMINI_API_KEY=AIzaSyXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX" -ForegroundColor Gray
Write-Host "4. Save the file" -ForegroundColor White
Write-Host "5. Run: node test-backend-env.js" -ForegroundColor White
Write-Host ""

Write-Host "WHERE TO GET YOUR CREDENTIALS:" -ForegroundColor Yellow
Write-Host ""
foreach ($var in $vars) {
    Write-Host "  $($var.Name):" -ForegroundColor Cyan
    
    switch ($var.Name) {
        "GEMINI_API_KEY" {
            Write-Host "    Visit: https://aistudio.google.com/app/apikey" -ForegroundColor Gray
            Write-Host "    Action: Sign in -> Find existing key -> Click 'Show' -> Copy" -ForegroundColor Gray
        }
        "GOOGLE_APPS_SCRIPT_URL" {
            Write-Host "    Visit: https://script.google.com/home" -ForegroundColor Gray
            Write-Host "    Action: Find script -> Deploy -> Manage deployments -> Copy URL" -ForegroundColor Gray
        }
        "RESEND_API_KEY" {
            Write-Host "    Visit: https://resend.com/api-keys" -ForegroundColor Gray
            Write-Host "    Action: Sign in -> Click 'Reveal' -> Copy" -ForegroundColor Gray
        }
        "RESEND_FROM_EMAIL" {
            Write-Host "    Use your verified sender email from Resend dashboard" -ForegroundColor Gray
        }
    }
    Write-Host ""
}

Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Press ENTER to open .env file in notepad..." -ForegroundColor Yellow
$null = Read-Host

notepad .env

Write-Host ""
Write-Host "After saving .env, run this command to verify:" -ForegroundColor Green
Write-Host "  node test-backend-env.js" -ForegroundColor Cyan
Write-Host ""
