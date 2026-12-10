# verify-sync.ps1 — فحص (قراءة فقط) أن نسخة هذا الجهاز متزامنة مع GitHub
# الاستخدام: powershell -ExecutionPolicy Bypass -File scripts\verify-sync.ps1 [-Role dev|prod]
# ملاحظة: يقارن HEAD الحالي بمرجع origin/main المحلي — شغّل git fetch أولاً لبيانات محدثة.

param(
    [string]$Role = "copy"
)

$ErrorActionPreference = "Stop"

# جذر الريبو = مجلد scripts الأب لهذا الملف
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $head = (git rev-parse HEAD).Trim()
    $headShort = (git rev-parse --short HEAD).Trim()
    $branch = (git rev-parse --abbrev-ref HEAD).Trim()
    $originRef = git rev-parse origin/main 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $originRef) {
        Write-Host "[$Role] UNKNOWN: لا يوجد origin/main محلياً — نفّذ git fetch أولاً"
        exit 2
    }
    $origin = ($originRef | Select-Object -First 1).Trim()
    $originShort = $origin.Substring(0, [Math]::Min(7, $origin.Length))
    $synced = ($head -eq $origin)

    $trackedDirty = @(git status --porcelain --untracked-files=no)
    $untracked = @(git status --porcelain | Where-Object { $_ -like "??*" })

    Write-Host "[$Role] branch=$branch HEAD=$headShort origin/main=$originShort synced=$synced trackedClean=$($trackedDirty.Count -eq 0) untrackedVisible=$($untracked.Count)"
    if ($trackedDirty.Count -gt 0) {
        Write-Host "[$Role] tracked changes:"
        $trackedDirty | ForEach-Object { Write-Host "  $_" }
    }
    if ($untracked.Count -gt 0) {
        Write-Host "[$Role] untracked (يجب أن تكون محلية متوقعة فقط، وغير مشمولة في .gitignore):"
        $untracked | Select-Object -First 20 | ForEach-Object { Write-Host "  $_" }
    }

    if ($synced -and $trackedDirty.Count -eq 0) { exit 0 }
    exit 1
}
finally {
    Pop-Location
}
