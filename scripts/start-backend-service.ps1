$ErrorActionPreference = "SilentlyContinue"
$port = 3000
$workdir = "C:\Users\lenovo\wifi-network-system\backend"
$log = "C:\Users\lenovo\wifi-network-system\logs\backend-service.log"
$consoleLog = "C:\Users\lenovo\wifi-network-system\logs\backend-service.console.log"
$err = "C:\Users\lenovo\wifi-network-system\logs\backend-service.err.log"
$dir = Split-Path $log
if (!(Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }

$listening = Get-NetTCPConnection -LocalPort $port -State Listen | Select-Object -First 1
if ($listening) {
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($listening.OwningProcess)"
    $parent = $null
    if ($owner) { $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($owner.ParentProcessId)" }
    $cmdline = "$($owner.CommandLine) $($parent.CommandLine)"

    # nodemon/npm dev قديم يحتجز المنفذ → أزله لصالح خدمة الإنتاج
    $isDevProcess = ($cmdline -match 'nodemon|npm-cli\.js|npm\.cmd|run dev') -or ($parent -and $parent.Name -eq 'node.exe')
    if (-not $isDevProcess) { exit 0 }

    $grand = $null
    if ($parent) { $grand = Get-CimInstance Win32_Process -Filter "ProcessId=$($parent.ParentProcessId)" }

    Stop-Process -Id $owner.ProcessId -Force
    if ($parent) { Stop-Process -Id $parent.ProcessId -Force }
    if ($grand -and $grand.Name -eq 'cmd.exe') { Stop-Process -Id $grand.ProcessId -Force }
    Start-Sleep -Seconds 2
}

# لا تُشغّل نسخة ثانية إذا بقي المنفذ محتجزاً
if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { exit 1 }

Start-Process -FilePath "C:\Program Files\nodejs\node.exe" -ArgumentList "src/app.js" -WorkingDirectory $workdir -WindowStyle Hidden -RedirectStandardOutput $consoleLog -RedirectStandardError $err
