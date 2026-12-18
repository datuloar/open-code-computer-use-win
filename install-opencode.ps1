[CmdletBinding()]
param(
    [string]$ConfigDir,
    [string]$ConfigPath,
    [string]$Model,
    [ValidateSet('Both', 'BackgroundOnly')][string]$Mode,
    [ValidateRange(0, 30)][int]$AnnounceSeconds = 5,
    [ValidateSet('Clicks', 'Actions', 'Off')][string]$Preview,
    [ValidateRange(1, 6)][int]$MaxBrowsers,
    [ValidatePattern('^#[0-9A-Fa-f]{6}$')][string]$CursorColor,
    [ValidatePattern('^#[0-9A-Fa-f]{6}$')][string]$SecondCursorColor,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Uninstall) {
    & node (Join-Path $here 'src\verify.js')
    if ($LASTEXITCODE -ne 0) { throw 'Repository verification failed; OpenCode was not changed.' }
}
$arguments = @((Join-Path $here 'src\install-opencode.js'))
if ($ConfigDir) { $arguments += @('--config-dir', $ConfigDir) }
if ($ConfigPath) { $arguments += @('--config', $ConfigPath) }
if ($Model) { $arguments += @('--model', $Model) }
if ($Mode) { $arguments += @('--mode', $Mode) }
if ($Preview) { $arguments += @('--preview', $Preview) }
if ($PSBoundParameters.ContainsKey('MaxBrowsers')) { $arguments += @('--max-browsers', "$MaxBrowsers") }
if ($CursorColor) { $arguments += @('--cursor-color', $CursorColor) }
if ($SecondCursorColor) { $arguments += @('--second-cursor-color', $SecondCursorColor) }
if ($PSBoundParameters.ContainsKey('AnnounceSeconds')) { $arguments += @('--announce-seconds', "$AnnounceSeconds") }
if ($Uninstall) { $arguments += '--uninstall' }
& node @arguments
if ($LASTEXITCODE -ne 0) { throw 'OpenCode installation failed.' }
Write-Host 'Restart OpenCode to load the updated computer-use integration.'
