# تشغيل تلقائي لنظام الشبكة عند بدء Windows — وضع الإنتاج
# ------------------------------------------------
# Backend فقط (node src/app.js) + Tailscale Funnel إلى 3000.
# لا Vite ولا nodemon في الإنتاج: الواجهة المبنية (web/dist) يخدمها نفس الخادم.
# للتطوير استخدم مجلد wifi-network-system-dev.

$ErrorActionPreference = 'Stop'
$root = 'C:\Users\lenovo\wifi-network-system'
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

$nodeExe = 'C:\Program Files\nodejs\node.exe'
$tailscale = 'C:\Program Files\Tailscale\tailscale.exe'
$backendDir = Join-Path $root 'backend'
$log = Join-Path $logs 'backend-service.log'
$err = Join-Path $logs 'backend-service.err.log'

function Test-Listening([int]$port) {
    return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

# الخلفية (API + الواجهة المبنية) — لا nodemon في الإنتاج
if (-not (Test-Listening 3000)) {
    Start-Process -FilePath $nodeExe -ArgumentList 'src/app.js' `
        -WorkingDirectory $backendDir -WindowStyle Hidden `
        -RedirectStandardOutput $log -RedirectStandardError $err
}

# انتظر إقلاع الخادم قبل ضبط Funnel
Start-Sleep -Seconds 5

# الرابط العام → 3000 (كان 5173/Vite)
$status = & $tailscale funnel status 2>&1 | Out-String
if ($status -notmatch 'proxy http://127\.0\.0\.1:3000') {
    & $tailscale funnel --bg 3000 2>&1 | Out-Null
}

# نفق Cloudflare احتياطي (إن وُجد) → 3000 أيضاً
$cloudflared = Join-Path $root 'cloudflared.exe'
if ((Test-Path $cloudflared) -and -not (Get-Process -Name 'cloudflared' -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath $cloudflared -ArgumentList 'tunnel', '--url', 'http://127.0.0.1:3000' `
        -WorkingDirectory $root -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logs 'cloudflared.log') `
        -RedirectStandardError (Join-Path $logs 'cloudflared.err.log')
}
