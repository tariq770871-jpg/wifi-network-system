$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $repo "backend\.env"
$line = Get-Content $envFile | Where-Object { $_ -match "^DATABASE_URL=" } | Select-Object -First 1
if (-not $line) { throw "DATABASE_URL not found in backend/.env" }
$dbUrl = $line.Substring("DATABASE_URL=".Length).Trim()
$u = [Uri]$dbUrl
$userInfo = $u.UserInfo.Split(":",2)
$dbUser = [Uri]::UnescapeDataString($userInfo[0])
$dbPass = if ($userInfo.Length -gt 1) { [Uri]::UnescapeDataString($userInfo[1]) } else { "" }
$dbHost = $u.Host
$dbPort = if ($u.IsDefaultPort -or $u.Port -lt 1) { 5432 } else { $u.Port }
$dbName = $u.AbsolutePath.Trim("/")

$backupDir = Join-Path $repo "backups\db"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$ts = Get-Date -Format "yyyyMMdd_HHmmss"
$dump = Join-Path $backupDir ("${dbName}_${ts}.dump")
$pgDump = "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe"
if (!(Test-Path $pgDump)) { $pgDump = "pg_dump" }

$env:PGPASSWORD = $dbPass
try {
  & $pgDump -h $dbHost -p $dbPort -U $dbUser -d $dbName -F c -f $dump
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}

# Keep 30 days
Get-ChildItem $backupDir -Filter "*.dump" -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } | Remove-Item -Force -ErrorAction SilentlyContinue
Write-Output ("BACKUP_OK " + $dump)
