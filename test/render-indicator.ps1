param(
    [string]$Output,
    [double]$Scale = 1,
    [int]$Width = 1000,
    [string]$Theme = 'opencode',
    [switch]$Background,
    [ValidateRange(1,6)][int]$Agents
)

$ErrorActionPreference = 'Stop'
$env:OPENCODE_CU_UI_SCALE = $Scale.ToString([Globalization.CultureInfo]::InvariantCulture)
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $root 'backends\windows.ps1') display | Out-Null
$canvasWidth = [OpenCodeCu.Theme]::Px($Width)
if ($Agents) {
    $rows = @()
    for ($i = 0; $i -lt $Agents; $i++) {
        $s = New-Object OpenCodeCu.PanelState
        $s.Agent = [OpenCodeCu.Theme]::AgentLabels[$i].ToString()
        $s.Background = if ($i % 2 -eq 0) { 'Edge' } else { 'Chrome' }
        $s.Action = @('drag','done-click','ready','opening','check','append')[$i]
        $s.Announcing = $i -eq 3
        $s.SecondsLeft = 5
        $s.Remaining = 0.75
        $rows += $s
    }
    $canvas = [OpenCodeCu.Theme]::Canvas([Math]::Min($canvasWidth, [OpenCodeCu.Theme]::Px([OpenCodeCu.Theme]::TeamWidth)),
        [OpenCodeCu.Theme]::Px([OpenCodeCu.Theme]::TeamHeight + [OpenCodeCu.Theme]::TeamInset * 2))
    try {
        [OpenCodeCu.TeamBar]::Render($canvas, $rows)
        $canvas.Save([IO.Path]::GetFullPath($Output), [Drawing.Imaging.ImageFormat]::Png)
    } finally { $canvas.Dispose() }
    return
}
$rowHeight = [OpenCodeCu.PanelRenderer]::CanvasHeight()
$renderer = New-Object OpenCodeCu.PanelRenderer($canvasWidth)
$window = New-Object OpenCodeCu.LayeredWindow((New-Object Drawing.Rectangle(0, 0, $canvasWidth, $rowHeight)))
$canvas = [OpenCodeCu.Theme]::Canvas($canvasWidth, ($rowHeight * 3))
$graphics = [Drawing.Graphics]::FromImage($canvas)
try {
    $graphics.Clear([Drawing.Color]::FromArgb(38, 38, 38))
    $field = $renderer.GetType().GetField('_canvas', [Reflection.BindingFlags]'Instance,NonPublic')
    for ($row = 0; $row -lt 3; $row++) {
        $state = New-Object OpenCodeCu.PanelState
        $state.Announcing = $row -eq 0
        $state.SecondsLeft = 5
        $state.Remaining = 0.75
        $state.Pulse = 0.5
        $state.ActionOpacity = if ($row -eq 2) { 1 } else { 0 }
        $state.Action = if ($row -eq 2) { 'click Save a very long control name that must fit beside the Escape hint' } else { '' }
        if ($Background) {
            $state.Background = 'Editor (1234)'
            if ($row -eq 2) { $state.Action = 'append' }
        }
        $renderer.Draw($window, $state)
        $graphics.DrawImageUnscaled($field.GetValue($renderer), 0, $row * $rowHeight)
    }
    $canvas.Save([IO.Path]::GetFullPath($Output), [Drawing.Imaging.ImageFormat]::Png)
} finally {
    $graphics.Dispose()
    $canvas.Dispose()
    $window.Dispose()
    $renderer.Dispose()
}
Write-Output ([IO.Path]::GetFullPath($Output))
