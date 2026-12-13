# تمرين استرجاع موثق (بند 39) — استرجاع آخر نسخة احتياطية لقاعدة مؤقتة ومقارنة الأعداد ثم حذفها
# التشغيل: powershell -ExecutionPolicy Bypass -File scripts\restore-drill.ps1
# آمن: لا يمس قاعدة الإنتاج إلا قراءة للعدّاد؛ القاعدة المؤقتة تُحذف دائماً في النهاية.
$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent $PSScriptRoot
$bin = 'C:\Program Files\PostgreSQL\17\bin'
$envFile = Join-Path $repo 'backend\.env'
$line = Get-Content $envFile | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
if (-not $line) { throw 'DATABASE_URL not found in backend/.env' }
$u = [Uri]($line.Substring('DATABASE_URL='.Length).Trim())
$pair = $u.UserInfo.Split(':', 2)
$dbUser = [Uri]::UnescapeDataString($pair[0])
$dbPass = if ($pair.Length -gt 1) { [Uri]::UnescapeDataString($pair[1]) } else { '' }
$dbHost = $u.Host
$dbPort = if ($u.IsDefaultPort -or $u.Port -lt 1) { 5432 } else { $u.Port }
$prodDb = $u.AbsolutePath.Trim('/')
$drillDb = 'wifi_restore_drill'

$dump = Get-ChildItem (Join-Path $repo 'backups\db') -Filter '*.dump' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $dump) { throw 'no dump found in backups\db' }
Write-Output ("DUMP " + $dump.Name + " bytes=" + $dump.Length)

$env:PGPASSWORD = $dbPass
try {
  & "$bin\dropdb.exe" --if-exists -h $dbHost -p $dbPort -U $dbUser $drillDb 2>&1 | Out-Null
  & "$bin\createdb.exe" -h $dbHost -p $dbPort -U $dbUser $drillDb
  if ($LASTEXITCODE -ne 0) { throw "createdb failed $LASTEXITCODE" }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $restoreOut = & "$bin\pg_restore.exe" --no-owner --no-privileges -h $dbHost -p $dbPort -U $dbUser -d $drillDb $dump.FullName 2>&1
  $sw.Stop()
  Write-Output ("RESTORE_EXIT=" + $LASTEXITCODE + " seconds=" + [Math]::Round($sw.Elapsed.TotalSeconds, 1))
  if ($restoreOut) { $restoreOut | Select-Object -Last 5 | ForEach-Object { "restore> $_" } }

  $tables = @('sites','users','devices','tickets','network_routes','network_branches','map_points','audit_logs','device_disconnect_events','scheduled_reports')
  $union = ($tables | ForEach-Object { "SELECT '{0}:' || COUNT(*) FROM {0}" -f $_ }) -join ' UNION ALL '
  $prodCounts = & "$bin\psql.exe" -h $dbHost -p $dbPort -U $dbUser -d $prodDb -At -c $union
  $drillCounts = & "$bin\psql.exe" -h $dbHost -p $dbPort -U $dbUser -d $drillDb -At -c $union
  Write-Output 'TABLE PROD RESTORED MATCH'
  $allMatch = $true
  foreach ($t in $tables) {
    $p = ($prodCounts | Where-Object { $_ -like "$t`:*" })
    $d = ($drillCounts | Where-Object { $_ -like "$t`:*" })
    $match = ($p -replace "^$t`:", '') -eq ($d -replace "^$t`:", '')
    if (-not $match) { $allMatch = $false }
    Write-Output ("$t prod=$p restored=$d match=$match")
  }
  if ($allMatch) { Write-Output 'DRILL_OK' } else { Write-Output 'DRILL_DIFF_ABOVE (توقع فروق طفيفة إن كتب الإنتاج أثناء التمرين)' }
} finally {
  & "$bin\dropdb.exe" --if-exists -h $dbHost -p $dbPort -U $dbUser $drillDb 2>&1 | Out-Null
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  Write-Output 'TEMP DB DROPPED'
}
