# تشغيل تلقائي لنظام الشبكة عند بدء Windows
# يعمل بالتوازي مع Tailscale Funnel ليجعل الرابط متاحاً من أي جهاز في العالم.
# المراد: Backend (nodemon - إعادة تشغيل تلقائي عند تعديل الخلفية) + Web (Vite - تحديث مباشر للواجهة).

$ErrorActionPreference = 'Stop'
$root = 'C:\Users\lenovo\wifi-network-system'
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

$npmCmd = 'C:\Program Files\nodejs\npm.cmd'
$tailscale = 'C:\Program Files\Tailscale\tailscale.exe'

function Test-Listening([int]$port) {
    return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Start-App([string]$directory, [int]$port, [string]$logName) {
    if (Test-Listening $port) { return }
    Start-Process -FilePath $npmCmd -ArgumentList 'run', 'dev' `
        -WorkingDirectory $directory -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logs "$logName.log") `
        -RedirectStandardError (Join-Path $logs "$logName.err.log")
}

# التأكد من الخلفية (3000) والواجهة (5173) — لا نكرر التشغيل إن كانت المنافذ مشغولة أصلاً
Start-App (Join-Path $root 'backend') 3000 'backend'
Start-App (Join-Path $root 'web') 5173 'vite'

# إعادة تطبيق Funnel على منفذ التطوير إذا تغيّر (مثلاً بعد إعادة تثبيت Tailscale)
Start-Sleep -Seconds 5
$status = & $tailscale funnel status 2>&1 | Out-String
if ($status -notmatch 'proxy http://127\.0\.0\.1:5173') {
    & $tailscale funnel --bg --yes 5173 2>&1 | Out-Null
}

# نفق بديل على Cloudflare للشبكات التي تحجب نطاق ts.net (رابط trycloudflare.com)
# ملاحظة: الرابط المؤقت يتغير عند كل إعادة تشغيل للنفق.
if (-not (Get-Process -Name 'cloudflared' -ErrorAction SilentlyContinue)) {
    $cloudflared = Join-Path $root 'cloudflared.exe'
    Start-Process -FilePath $cloudflared -ArgumentList 'tunnel', '--url', 'http://127.0.0.1:5173' `
        -WorkingDirectory $root -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logs 'cloudflared.log') `
        -RedirectStandardError (Join-Path $logs 'cloudflared.err.log')
}
