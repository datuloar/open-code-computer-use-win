$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$parts = @('using System;', 'using System.Collections.Generic;', 'using System.Text;', 'using System.Drawing;')
foreach ($name in @('WindowEvidence', 'StrokePath')) {
    $parts += Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot "..\backends\csharp\$name.cs")
}
Add-Type -TypeDefinition ($parts -join "`n") -ReferencedAssemblies System.Drawing
$a = [Collections.Generic.List[Drawing.Point]]::new()
$b = [Collections.Generic.List[Drawing.Point]]::new()
foreach ($p in @(@(1,1), @(50,1), @(50,30), @(3,6))) { $a.Add([Drawing.Point]::new($p[0],$p[1])) }
foreach ($p in @(@(1,1), @(9,43), @(61,50))) { $b.Add([Drawing.Point]::new($p[0],$p[1])) }
$left = [OpenCodeCu.StrokePath]::new($a)
$right = [OpenCodeCu.StrokePath]::new($b)
$times = [Collections.Generic.SortedSet[double]]::new()
$left.AddTimes($times)
$right.AddTimes($times)
$leftFrames = @($times | ForEach-Object { $left.At($_) })
$rightFrames = @($times | ForEach-Object { $right.At($_) })
foreach ($point in $a) { if (!$leftFrames.Contains($point)) { throw 'Corner lost on left path' } }
foreach ($point in $b) { if (!$rightFrames.Contains($point)) { throw 'Corner lost on right path' } }
if ($left.Separate($right)) { throw 'Intersecting paths accepted' }
foreach ($gap in 11,12) {
    $neighbour = [Collections.Generic.List[Drawing.Point]]::new()
    $neighbour.Add([Drawing.Point]::new((50 + $gap), 4))
    $neighbour.Add([Drawing.Point]::new((50 + $gap), 27))
    $other = [OpenCodeCu.StrokePath]::new($neighbour)
    if ($left.Separate($other) -ne ($gap -ge 12) -or $other.Separate($left) -ne ($gap -ge 12)) { throw 'Bad path separation' }
}
$invalid = [Collections.Generic.List[Drawing.Point]]::new()
$invalid.Add($a[0])
$invalid.Add($a[0])
$refused = $false
try { [void][OpenCodeCu.StrokePath]::new($invalid) } catch { $refused = $true }
if (!$refused) { throw 'Duplicate point accepted' }
$bmp = [Drawing.Bitmap]::new(72, 72)
try {
    $tracker = [OpenCodeCu.WindowEvidence]::new($bmp.Size, $a[0], $a, [Drawing.Rectangle]::new(0, 0, 51, 72))
    $tracker.Observe($bmp)
    $tracker.Observe($bmp)
    if ($tracker.Status($false) -ne 'UNCHANGED') { throw 'False positive on same frame' }
    $bmp.SetPixel(51, 1, [Drawing.Color]::Red)
    $tracker.Observe($bmp)
    if ($tracker.PathChanged -or $tracker.Status($false) -ne 'UNCHANGED' -or $tracker.Coverage() -ne '0/4 samples') { throw 'Counted changes across the area edge' }
    $bmp.SetPixel(68, 68, [Drawing.Color]::Blue)
    $tracker.Observe($bmp)
    if ($tracker.Status($true) -ne 'CHANGED elsewhere only') { throw 'False positive on unrelated pixels' }
    $bmp.SetPixel(50, 1, [Drawing.Color]::Blue)
    $tracker.Observe($bmp)
    if (!$tracker.PathChanged -or $tracker.Coverage() -ne '1/4 samples') { throw 'Path coverage overestimated' }
    if ($tracker.Status($true) -notlike 'CHANGED near path*') { throw 'Missing path change' }
} finally { $bmp.Dispose() }
Write-Output 'Geometry OK'
