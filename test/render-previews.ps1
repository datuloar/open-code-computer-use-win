param([Parameter(Mandatory)][string]$Output, [double]$Scale = 1)
$ErrorActionPreference = 'Stop'
$env:OPENCODE_CU_UI_SCALE = $Scale.ToString([Globalization.CultureInfo]::InvariantCulture)
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $root 'backends\windows.ps1') display | Out-Null
$flags = [Reflection.BindingFlags]'Instance,NonPublic'
$width = [OpenCodeCu.Theme]::Px([OpenCodeCu.Theme]::PreviewWidth)
$height = [OpenCodeCu.Theme]::Px([OpenCodeCu.Theme]::PreviewHeight)
$gap = [OpenCodeCu.Theme]::Px(16)
$canvas = [OpenCodeCu.Theme]::Canvas(($width * 2 + 3 * $gap), ($height + $gap * 2))
$surface = [OpenCodeCu.Theme]::Surface($canvas)
$surface.Clear([Drawing.Color]::FromArgb(39, 39, 39))
$font = New-Object Drawing.Font('Segoe UI', 11)
$heading = New-Object Drawing.Font('Segoe UI', 13, [Drawing.FontStyle]::Bold)
$note = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(241, 245, 249))
$ink = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(27, 38, 56))
$blue = New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(39, 73, 151))
function Draw-FixtureBox($Graphics, $Brush, $Left, $Top, $Width, $Height) {
    $rect = New-Object Drawing.RectangleF($Left, $Top, $Width, $Height)
    $shape = [OpenCodeCu.Theme]::Pill($rect, 8)
    $Graphics.FillPath($Brush, $shape)
    $shape.Dispose()
}
try {
    for ($i = 0; $i -lt 2; $i++) {
        $agent = @('A', 'B')[$i]
        $target = @('edge:', 'chrome:')[$i] + [guid]::NewGuid().ToString('N')
        $view = New-Object OpenCodeCu.BrowserPreview($agent, $target)
        $page = [OpenCodeCu.Theme]::Canvas(1280, 800)
        $g = [OpenCodeCu.Theme]::Surface($page)
        $stream = New-Object IO.MemoryStream
        try {
            $g.Clear([Drawing.Color]::White)
            $x = 640
            $y = 400
            if ($i -eq 0) {
                Draw-FixtureBox $g $blue 580 420 120 40
                $g.DrawString('Save draft', $font, ([Drawing.Brushes]::White), 596, 430)
                $y = 440
                $g.DrawString('Project note', $heading, $ink, 483, 366)
                $g.DrawString('Ready to share with the design team.', $font, $ink, 483, 390)
                $fields = @(0, $x, $y, $x, $y, 580, 420, 700, 460)
            } else {
                $g.DrawString('Project note', $heading, $ink, 483, 337)
                Draw-FixtureBox $g $note 484 378 312 44
                $g.DrawString('Review the sizing changes', $font, $ink, 496, 389)
                $g.DrawString('Draft saved locally', $font, ([Drawing.Brushes]::DimGray), 483, 439)
                $fields = @(6, $x, $y, $x, $y, 484, 378, 796, 422)
            }
            $writer = New-Object IO.BinaryWriter($stream)
            foreach ($value in $fields) { $writer.Write([int]$value) }
            $png = New-Object IO.MemoryStream
            $page.Save($png, [Drawing.Imaging.ImageFormat]::Png)
            $writer.Write($png.ToArray())
            $png.Dispose()
            $argsList = New-Object 'object[]' 1
            $argsList[0] = $stream.ToArray()
            if (!$view.GetType().GetMethod('Prepare', $flags).Invoke($view, $argsList)) { throw 'preview rejected sample' }
            $view.GetType().GetMethod('Paint', $flags).Invoke($view, @([int]270))
            $drawn = $view.GetType().GetField('_canvas', $flags).GetValue($view)
            $surface.DrawImageUnscaled($drawn, ($gap + $i * ($width + $gap)), $gap)
        } finally {
            $stream.Dispose()
            $g.Dispose()
            $page.Dispose()
            $view.Dispose()
        }
    }
    $canvas.Save([IO.Path]::GetFullPath($Output), [Drawing.Imaging.ImageFormat]::Png)
} finally {
    $font.Dispose()
    $heading.Dispose()
    $ink.Dispose()
    $blue.Dispose()
    $note.Dispose()
    $surface.Dispose()
    $canvas.Dispose()
}
