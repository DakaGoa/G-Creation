$ErrorActionPreference = 'SilentlyContinue'
Write-Host "== Registry uninstall =="
$keys = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
Get-ItemProperty $keys | Where-Object { $_.DisplayName -like '*G-Creation*' } | Select-Object DisplayName,DisplayVersion,InstallLocation,UninstallString | Format-List
Write-Host "== Search exe (user profile, max depth limited dirs) =="
$candidates = @(
  "$env:LOCALAPPDATA\Programs\G-Creation\G-Creation.exe",
  "$env:LOCALAPPDATA\G-Creation\G-Creation.exe",
  "$env:ProgramFiles\G-Creation\G-Creation.exe",
  "${env:ProgramFiles(x86)}\G-Creation\G-Creation.exe"
)
foreach ($c in $candidates) { Write-Host "$c exists=$(Test-Path $c)" }
Write-Host "== Start menu shortcuts =="
Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" -Recurse -Filter '*G-Creation*' | Select-Object -ExpandProperty FullName
Write-Host "== updater cache =="
$cache = "$env:LOCALAPPDATA\g-creation-updater"
Write-Host "cache=$cache exists=$(Test-Path $cache)"
if (Test-Path $cache) { Get-ChildItem $cache -Recurse | Select-Object FullName,Length | Format-Table -AutoSize }
Write-Host "== Roaming data =="
Get-ChildItem "$env:APPDATA\G-Creation" | Select-Object Name,Length | Format-Table -AutoSize
