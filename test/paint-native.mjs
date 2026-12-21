import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';

const usage = `Usage: node test/paint-native.mjs before.png after.png x y to_x to_y
Windows Paint check for two equally sized PNG crops. Record the blank path before the
drag, then move the pointer off the canvas and capture the same region after the drag.
Use pixel coordinates relative to the crop, with (0,0) at its top left.
Example: node test/paint-native.mjs before.png after.png 260 494 770 494`;

if (process.argv.includes('--help')) {
  console.log(usage);
  process.exit(0);
}

const [before, after, ...args] = process.argv.slice(2);
assert(before && after && args.length === 4 && args.every(s => /^\d+$/.test(s) && Number(s) <= 32767), usage);
assert.equal(process.platform, 'win32', 'requires Windows PowerShell and System.Drawing');
const [x, y, toX, toY] = args.map(Number);
const steps = Math.max(Math.abs(toX - x), Math.abs(toY - y));
assert(steps >= 32, 'use a stroke at least 32 pixels across or down');

const result = execFileSync(join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
  '-NoProfile', '-NonInteractive', '-Command', `
  $ErrorActionPreference = 'Stop'
  Add-Type -AssemblyName System.Drawing
  $before = [Drawing.Bitmap]::new($env:PAINT_BEFORE)
  $after = [Drawing.Bitmap]::new($env:PAINT_AFTER)
  try {
    if ($before.Size -ne $after.Size) { throw 'Image sizes differ' }
    $x, $y, $toX, $toY, $steps = [int[]]($env:PAINT_SEGMENT.Split(','))
    if ([Math]::Max($x, $toX) -ge $before.Width -or [Math]::Max($y, $toY) -ge $before.Height) {
      throw 'Stroke outside the images'
    }
    $hits = 0
    for ($i = 0; $i -le $steps; $i++) {
      $px = [int]($x + ($toX - $x) * $i / $steps)
      $py = [int]($y + ($toY - $y) * $i / $steps)
      $a = $before.GetPixel($px, $py)
      $b = $after.GetPixel($px, $py)
      if ($a.R -lt 245 -or $a.G -lt 245 -or $a.B -lt 245) { throw 'Expected a blank white path before the stroke' }
      if ($b.R -lt 225 -or $b.G -lt 225 -or $b.B -lt 225) { $hits++ }
    }
    Write-Output $hits
  } finally { $before.Dispose(); $after.Dispose() }
  `,
], {
  env: { ...process.env, PAINT_BEFORE: realpathSync(before), PAINT_AFTER: realpathSync(after),
    PAINT_SEGMENT: [x, y, toX, toY, steps].join(',') },
  windowsHide: true, encoding: 'utf8',
});
const hits = Number(result.trim());
const count = steps + 1;
assert(hits >= count * 0.95, `Only ${hits}/${count} pixels painted along the requested path`);
console.log(`PASS Paint stroke covers ${hits}/${count} pixels`);
