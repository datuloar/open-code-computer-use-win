[CmdletBinding()]
param([switch]$Uninstall, [switch]$Check)

$ErrorActionPreference = 'Stop'
if ($Uninstall -and $Check) { throw 'Choose Check or Uninstall.' }
$base = Join-Path $env:LOCALAPPDATA 'OpenCodeCU\SharedTabs'
$file = Join-Path $base 'win.opencode.computer_use.json'
$name = 'win.opencode.computer_use'
$launcher = Join-Path $PSScriptRoot 'bin\opencode-cu-tab.cmd'
$extension = Join-Path $PSScriptRoot 'src\extension'
$origin = 'chrome-extension://lgeocikafnbhilelkmhhjobhihmnklbi/'
$paths = @("Software\Google\Chrome\NativeMessagingHosts\$name", "Software\Microsoft\Edge\NativeMessagingHosts\$name")
$root = [Microsoft.Win32.Registry]::CurrentUser
$manifest = [ordered]@{
    name = $name
    description = 'OpenCode Computer Use shared tab'
    path = $launcher
    type = 'stdio'
    allowed_origins = @($origin)
}
$body = $manifest | ConvertTo-Json
$previous = if (Test-Path -LiteralPath $file) { [IO.File]::ReadAllText($file) } else { $null }
$registered = @()
foreach ($path in $paths) {
    $key = $root.OpenSubKey($path)
    if (!$key) { continue }
    try {
        if ($key.GetValue('') -ne $file -or $key.ValueCount -ne 1 -or $key.SubKeyCount -ne 0) {
            throw 'An existing native host registration belongs to another installation.'
        }
        $registered += $path
    } finally { $key.Close() }
}
if ($previous) {
    $old = $previous | ConvertFrom-Json
    if ($old.name -ne $name -or $old.allowed_origins.Count -ne 1 -or $old.allowed_origins[0] -ne $origin) {
        throw 'Unexpected native host manifest. No changes were made.'
    }
}
if ($Uninstall) {
    if ($previous -and $old.path -ne $launcher) { throw 'Uninstall from the registered repository.' }
    foreach ($path in $registered) { $root.DeleteSubKey($path, $false) }
    if ($previous) { Remove-Item -LiteralPath $file }
    Write-Output 'Shared tab host removed. Remove the extension in each browser.'
    return
}
if (!(Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue)) { throw 'Install Node.js on PATH.' }
foreach ($path in @($launcher, (Join-Path $extension 'manifest.json'), (Join-Path $PSScriptRoot 'src\tab-host.js'))) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Shared tab package is incomplete.' }
}
if ($Check) {
    if ($registered.Count -ne 2 -or !$previous -or $old.path -ne $launcher -or $old.type -ne 'stdio') {
        throw 'Run install-tabs.ps1 from the permanent installation folder.'
    }
    Write-Output 'Native host registered for Chrome and Edge. Browser activation is separate.'
    return
}
[void][IO.Directory]::CreateDirectory($base)
if ($previous -and $previous -cne $body) {
    [IO.File]::Copy($file, (Join-Path $base ("backup-" + [Guid]::NewGuid().ToString('N') + '.json')))
}
$added = @()
$utf8 = New-Object Text.UTF8Encoding($false)
try {
    if ($previous -cne $body) { [IO.File]::WriteAllText($file, $body, $utf8) }
    foreach ($path in $paths) {
        if ($registered -contains $path) { continue }
        $key = $root.CreateSubKey($path)
        try {
            $added += $path
            $key.SetValue('', $file, [Microsoft.Win32.RegistryValueKind]::String)
        } finally { $key.Close() }
    }
} catch {
    foreach ($path in $added) { $root.DeleteSubKey($path, $false) }
    if ($previous) { [IO.File]::WriteAllText($file, $previous, $utf8) }
    elseif (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
    throw
}
Write-Output 'Native host registered for this Windows user.'
Write-Output 'Use Load unpacked in chrome://extensions and edge://extensions. Select this folder.'
Write-Output $extension
