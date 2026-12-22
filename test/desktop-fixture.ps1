param([string]$Folder, [switch]$Companion, [switch]$BackgroundFixture, [ValidateSet('Left','Right','Front','Split','Touch')][string]$Pane)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace OpenCodeCuTest -Name ClipboardSequence -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber(); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();'
if ($Pane) {
    Add-Type -Namespace OpenCodeCuTest -Name Dpi -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
    [void][OpenCodeCuTest.Dpi]::SetProcessDPIAware()
    if ($Companion) {
        Add-Type -Namespace OpenCodeCuTest -Name CursorWindows -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr FindWindow(string type, string name);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool IsWindowVisible(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool GetWindowRect(System.IntPtr hwnd, [System.Runtime.InteropServices.Out] int[] rect);
'@
    }
}
$form = New-Object System.Windows.Forms.Form
$form.Text = 'OpenCode Computer Use Test ' + (Split-Path $Folder -Leaf)
$form.Size = New-Object System.Drawing.Size(980, 620)
$form.StartPosition = 'CenterScreen'
$form.BackColor = [System.Drawing.Color]::FromArgb(22, 25, 34)
$form.ForeColor = [System.Drawing.Color]::White
$form.Font = New-Object System.Drawing.Font('Segoe UI', 12)
if ($Pane -and $BackgroundFixture) {
    Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition @'
using System.Collections.Generic;
using System.Drawing;
public class DrawingLabel : System.Windows.Forms.Label
{
    public bool TouchCanvas, IgnoreRight;
    public int Starts, Ends, SharedMoves, Peak;
    private readonly Dictionary<int, Point> active = new Dictionary<int, Point>();

    protected override void WndProc(ref System.Windows.Forms.Message m)
    {
        if (TouchCanvas && m.Msg == 0x84) { m.Result = new System.IntPtr(1); return; }
        if (TouchCanvas && (m.Msg == 0x246 || m.Msg == 0x245 || m.Msg == 0x247))
        {
            int id = (int)(m.WParam.ToInt64() & 65535);
            long pos = m.LParam.ToInt64();
            Point next = PointToClient(new Point((short)pos, (short)(pos >> 16)));
            if (m.Msg == 0x246)
            {
                Starts++;
                active.Add(id, next);
                Peak = System.Math.Max(Peak, active.Count);
            }
            else if (m.Msg == 0x247)
            {
                if (active.Remove(id)) Ends++;
            }
            else if (active.ContainsKey(id))
            {
                if (active.Count == 2) SharedMoves++;
                if (IgnoreRight && next.X >= Width / 2) return;
                using (Graphics g = Graphics.FromImage(Image))
                using (Pen pen = new Pen(next.X < Width / 2 ? Color.SpringGreen : Color.SkyBlue, 5))
                    g.DrawLine(pen, active[id], next);
                active[id] = next;
                Invalidate();
            }
            return;
        }
        if (m.Msg == 0x200 && (m.WParam.ToInt64() & 1) == 0) return;
        base.WndProc(ref m);
    }
}
'@
    $label = New-Object DrawingLabel
} else { $label = New-Object System.Windows.Forms.Label }
$label.Text = 'Computer use test workspace'
$label.Location = New-Object System.Drawing.Point(32, 28)
$label.AutoSize = $true
$form.Controls.Add($label)
if (-not $BackgroundFixture -and -not $Companion) {
    $label.Add_MouseDown({ $script:stroke = 0 })
    $label.Add_MouseMove({ if ($_.Button -eq [Windows.Forms.MouseButtons]::Left) { $script:stroke++ } })
    $label.Add_MouseUp({ [IO.File]::WriteAllText((Join-Path $Folder 'stroke.txt'), [string]$script:stroke) })
}
$edit = New-Object System.Windows.Forms.TextBox
$edit.AccessibleName = 'Test editor'
$edit.Multiline = $true
$edit.AcceptsTab = $true
$edit.ScrollBars = 'Both'
$edit.Location = New-Object System.Drawing.Point(32, 80)
$edit.Size = New-Object System.Drawing.Size(900, 320)
$form.Controls.Add($edit)
if ($BackgroundFixture) {
    $script:downs = 0
    $script:ups = 0
    $script:moves = 0
    $script:navigation = 0
    $label.Add_MouseDown({ $script:downs++ })
    $label.Add_MouseMove({ if ($script:downs -gt $script:ups) { $script:moves++ } })
    $label.Add_MouseUp({ $script:ups++ })
    $edit.Add_KeyDown({ if ($_.KeyCode -eq 'Home') { $script:navigation++ } })
    $single = New-Object System.Windows.Forms.TextBox
    $single.AccessibleName = 'Test subject'
    $single.Location = New-Object Drawing.Point(285, 54)
    $single.Size = New-Object Drawing.Size(210, 26)
    $form.Controls.Add($single)
    $edit.Width = 626
    $list = New-Object System.Windows.Forms.ListView
    $list.Location = New-Object Drawing.Point(670, 100)
    $list.Size = New-Object Drawing.Size(240, 160)
    $list.AccessibleName = 'Sample list'
    $list.View = 'Details'
    $list.FullRowSelect = $true
    [void]$list.Columns.Add('Name', 210)
    [void]$list.Items.Add('Item Alpha')
    [void]$list.Items.Add('Item Beta')
    $form.Controls.Add($list)
    $copy = New-Object System.Windows.Forms.Button
    $copy.Text = 'Copy'
    $copy.AccessibleName = 'Copy'
    $copy.Location = New-Object Drawing.Point(670, 290)
    $copy.Size = New-Object Drawing.Size(180, 36)
    $copy.Add_Click({ [IO.File]::WriteAllText((Join-Path $Folder 'copy-attempt.txt'), 'unexpected') })
    $form.Controls.Add($copy)
}
if ($Companion) {
    $form.BackColor = [Drawing.Color]::FromArgb(45, 70, 105)
    $label.Text = 'Foreground typing fixture'
    $edit.BackColor = [Drawing.Color]::FromArgb(218, 234, 255)
    $form.TopMost = $true
}
$script:focusLoss = 0
$script:typingTicks = 0
$script:tracking = $false
$form.Add_Deactivate({ if ($script:tracking) { $script:focusLoss++ } })
$encoding = New-Object System.Text.UTF8Encoding($false, $false)
$edit.Add_TextChanged({ [IO.File]::WriteAllText((Join-Path $Folder 'text.txt'), $edit.Text, $encoding) })
$value = New-Object System.Windows.Forms.TextBox
$value.AccessibleName = 'Test value'
$value.ReadOnly = $true
$value.Text = '  sample "value" \path  '
$value.Location = New-Object System.Drawing.Point(440, 24)
$value.Size = New-Object System.Drawing.Size(210, 28)
$form.Controls.Add($value)
$password = New-Object System.Windows.Forms.TextBox
$password.AccessibleName = 'Test password'
$password.UseSystemPasswordChar = $true
$password.Text = 'fixture-secret-only'
$password.Location = New-Object System.Drawing.Point(680, 24)
$password.Size = New-Object System.Drawing.Size(232, 28)
$form.Controls.Add($password)
$toggle = New-Object System.Windows.Forms.CheckBox
$toggle.AccessibleName = 'Test toggle'
$toggle.Text = 'State'
$toggle.Checked = $true
$toggle.Location = New-Object System.Drawing.Point(330, 24)
$toggle.Size = New-Object System.Drawing.Size(98, 28)
$form.Controls.Add($toggle)
$button = New-Object System.Windows.Forms.Button
$button.Text = 'Test action'
$button.AccessibleName = 'Test action'
$button.Location = New-Object System.Drawing.Point(32, 430)
$button.Size = New-Object System.Drawing.Size(180, 50)
$button.Add_Click({ [IO.File]::WriteAllText((Join-Path $Folder 'clicked.txt'), 'clicked') })
$form.Controls.Add($button)
$roleLabel = New-Object System.Windows.Forms.Label
$roleLabel.AccessibleName = 'Role target'
$roleLabel.Text = 'Role target'
$roleLabel.Location = New-Object System.Drawing.Point(650, 55)
$roleLabel.Size = New-Object System.Drawing.Size(120, 22)
$form.Controls.Add($roleLabel)
$roleButton = New-Object System.Windows.Forms.Button
$roleButton.AccessibleName = 'Role target'
$roleButton.Text = 'Role target'
$roleButton.Location = New-Object System.Drawing.Point(790, 55)
$roleButton.Size = New-Object System.Drawing.Size(120, 22)
$roleButton.Add_Click({ [IO.File]::WriteAllText((Join-Path $Folder 'role-clicked.txt'), 'clicked') })
$form.Controls.Add($roleButton)
$delayed = New-Object System.Windows.Forms.Button
$delayed.AccessibleName = 'Delayed control'
$delayed.Text = 'Delayed control'
$delayed.Enabled = $false
$delayed.Location = New-Object System.Drawing.Point(32, 490)
$delayed.Size = New-Object System.Drawing.Size(180, 32)
$form.Controls.Add($delayed)
$variant = New-Object System.Windows.Forms.Button
$variant.AccessibleName = 'Delayed control variant'
$variant.Text = 'Other action'
$variant.Location = New-Object System.Drawing.Point(32, 532)
$variant.Size = New-Object System.Drawing.Size(180, 28)
$variant.Add_Click({ [IO.File]::WriteAllText((Join-Path $Folder 'wrong-delayed-click.txt'), 'clicked') })
$form.Controls.Add($variant)
$script:enableControlAt = $null
$cover = New-Object System.Windows.Forms.Form
$cover.Text = 'OpenCode Test covering window'
$cover.FormBorderStyle = 'None'
$cover.StartPosition = 'Manual'
$cover.ShowInTaskbar = $false
$cover.TopMost = $true
$decoy = New-Object System.Windows.Forms.Button
$decoy.Text = 'Covered target'
$decoy.Dock = 'Fill'
$decoy.Add_Click({ [IO.File]::WriteAllText((Join-Path $Folder 'decoy-clicked.txt'), 'clicked') })
$cover.Controls.Add($decoy)
for ($index = 0; $index -lt 22; $index++) {
    $candidate = New-Object System.Windows.Forms.Button
    $candidate.AccessibleName = if ($index -eq 0 -or $index -eq 21) { 'Ambiguous target' } else { 'Ambiguous target variant ' + $index }
    $candidate.Text = 'Candidate ' + $index
    $candidate.Location = New-Object System.Drawing.Point((250 + ($index % 5) * 132), (430 + [Math]::Floor($index / 5) * 26))
    $candidate.Size = New-Object System.Drawing.Size(128, 24)
    $candidate.Tag = $index
    $candidate.Add_Click({ [IO.File]::AppendAllText((Join-Path $Folder 'candidate.txt'), "$($this.Tag),") })
    $form.Controls.Add($candidate)
}
if ($Pane) {
    foreach ($control in $form.Controls) {
        if ($control -ne $edit -and ($Companion -or $control -ne $label)) { $control.Visible = $false }
    }
    $screen = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $width = [Math]::Min(820, [int]($screen.Width / 2) - 30)
    $height = [Math]::Min(540, $screen.Height - 250)
    $form.StartPosition = 'Manual'
    $form.ClientSize = [Drawing.Size]::new($width, $height)
    $x = [int]($screen.Width / 2)
    if ($Companion) {
        $form.ClientSize = [Drawing.Size]::new(440, 70)
        $form.Location = [Drawing.Point]::new(($x - 225), (115 + $height))
        $edit.Bounds = [Drawing.Rectangle]::new(12, 12, 416, 40)
        $edit.BringToFront()
        $form.Text = 'Foreground typing check'
    } else {
        $left = if ($Pane -eq 'Left') { $x - $width - 20 } else { $x + 4 }
        if ($Pane -in 'Split','Touch') { $left = $x - [int]($width / 2) }
        $label.TouchCanvas = $Pane -eq 'Touch'
        $form.Location = [Drawing.Point]::new($left, 72)
        $form.TopMost = $true
        $label.AutoSize = $false
        $label.Text = ''
        $label.AccessibleName = 'Drawing surface'
        $label.Bounds = [Drawing.Rectangle]::new(12, 12, ($width - 24), ($height - 92))
        $label.BackColor = [Drawing.Color]::FromArgb(26, 34, 50)
        $label.Image = [Drawing.Bitmap]::new($label.Width, $label.Height)
        $label.BringToFront()
        $edit.Bounds = [Drawing.Rectangle]::new(12, ($height - 60), ($width - 24), 46)
        $edit.BringToFront()
        if ($Pane -eq 'Touch') {
            $edit.Visible = $false
            $form.FormBorderStyle = 'None'
            $form.ClientSize = [Drawing.Size]::new($width, $height)
        }
        $script:ink = if ($Pane -eq 'Left') { [Drawing.Color]::FromArgb(250,178,131) } else { [Drawing.Color]::FromArgb(142,204,255) }
        $label.Add_MouseDown({
            $script:began = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $script:last = $_.Location
        })
        $label.Add_MouseMove({
            if ($script:downs -le $script:ups) { return }
            $g = [Drawing.Graphics]::FromImage($label.Image)
            $pen = [Drawing.Pen]::new($script:ink, 5)
            try {
                $g.SmoothingMode = 'AntiAlias'
                $pen.StartCap = $pen.EndCap = 'Round'
                $g.DrawLine($pen, $script:last, $_.Location)
                $script:last = $_.Location
            } finally { $g.Dispose(); $pen.Dispose() }
            $label.Invalidate()
        })
        $label.Add_MouseUp({ $script:ended = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() })
        if ($Pane -eq 'Split') {
            $half = [int]($width / 2)
            $label.Width = $half - 18
            $label.Image.Dispose()
            $label.Image = [Drawing.Bitmap]::new($label.Width, $label.Height)
            $edit.Width = $label.Width
            $single.Bounds = [Drawing.Rectangle]::new(($half + 6), ($height - 60), $label.Width, 30)
            $single.Visible = $true
            $single.BringToFront()
            $right = New-Object DrawingLabel
            $right.Text = ''
            $right.AccessibleName = 'Second surface'
            $right.Bounds = [Drawing.Rectangle]::new(($half + 6), 12, $label.Width, $label.Height)
            $right.BackColor = $label.BackColor
            $right.Image = [Drawing.Bitmap]::new($right.Width, $right.Height)
            $form.Controls.Add($right)
            $right.BringToFront()
            $right.Add_MouseDown({
                $script:secondStart = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                $script:secondLast = $_.Location
            })
            $right.Add_MouseMove({
                if (!$script:secondLast) { return }
                $graphics = [Drawing.Graphics]::FromImage($right.Image)
                $line = [Drawing.Pen]::new([Drawing.Color]::FromArgb(129,198,255), 5)
                try {
                    $graphics.SmoothingMode = 'AntiAlias'
                    $line.StartCap = $line.EndCap = 'Round'
                    $graphics.DrawLine($line, $script:secondLast, $_.Location)
                }
                finally { $graphics.Dispose(); $line.Dispose() }
                $script:secondLast = $_.Location
                $right.Invalidate()
            })
            $right.Add_MouseUp({
                $script:secondEnd = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                $script:secondLast = $null
            })
            $script:ink = [Drawing.Color]::FromArgb(132,232,171)
        }
    }
}
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$script:presented = $false
$timer.Add_Tick({
    if ($Companion -and $script:tracking -and $edit.Focused) {
        $script:typingTicks++
        $edit.AppendText('x')
    }
    if ($null -ne $script:enableControlAt -and [DateTime]::UtcNow -ge $script:enableControlAt) {
        $delayed.Enabled = $true
        $script:enableControlAt = $null
    }
    if (-not $script:presented) {
        $script:presented = $true
        $form.Hide()
        $form.Show()
        $form.Activate()
    }
    $requestPath = Join-Path $Folder 'request.json'
    if (Test-Path -LiteralPath $requestPath) {
        $request = [IO.File]::ReadAllText($requestPath) | ConvertFrom-Json
        $response = @{ id = $request.id }
        try {
            switch ($request.action) {
                'clipboard' { $response.sequence = [OpenCodeCuTest.ClipboardSequence]::GetClipboardSequenceNumber() }
                'track' { $script:tracking = $true }
                'pointers' {
                    $response.visible = @{}
                    foreach ($letter in 'A','B','C','D','E','F') {
                        $handle = [OpenCodeCuTest.CursorWindows]::FindWindow([System.Management.Automation.Language.NullString]::Value, "OpenCode window Agent $letter pointer")
                        $rect = [int[]]::new(4)
                        if ([OpenCodeCuTest.CursorWindows]::IsWindowVisible($handle) -and [OpenCodeCuTest.CursorWindows]::GetWindowRect($handle, $rect)) {
                            $response.visible[$letter] = @((($rect[0] + $rect[2]) / 2), (($rect[1] + $rect[3]) / 2))
                        }
                    }
                }
                'one-pen' { $label.IgnoreRight = $true }
                'touch' {
                    $response.events = @($label.Starts, $label.Peak, $label.SharedMoves, $label.Ends)
                }
                'split' {
                    $point = $right.PointToScreen([Drawing.Point]::Empty)
                    $response.right = @(($point.X - $form.Left + 8), ($point.Y - $form.Top + 8))
                    $response.first = @($script:began, $script:ended)
                    $response.second = @($script:secondStart, $script:secondEnd)
                    $response.fields = @($edit.Text, $single.Text)
                }
                'resize-pane' { $right.Width -= 10 }
                'surface' {
                    $point = $label.PointToScreen([Drawing.Point]::Empty)
                    $response.x = $point.X - $form.Left + 8
                    $response.y = $point.Y - $form.Top + 8
                    if ($Pane) {
                        $response.interval = @($script:began, $script:ended)
                        $response.width = $label.Width - 16
                        $response.height = $label.Height - 16
                    }
                    $response.counts = @($script:downs, $script:moves, $script:ups, $script:navigation)
                }
                'take-focus' { $form.Activate() }
                'edit-draft' { if ($BackgroundFixture) { $edit.Text = 'changed during countdown' } }
                'yield-focus' { if ($Companion) { $form.Hide() } }
                'activity' {
                    $response.lost = $script:focusLoss
                    $response.focused = $edit.Focused
                    $response.ticks = $script:typingTicks
                    $response.clean = $edit.Text -ceq ('x' * $script:typingTicks)
                    $response.clipboard = [OpenCodeCuTest.ClipboardSequence]::GetClipboardSequenceNumber()
                    $response.x = [Windows.Forms.Cursor]::Position.X
                    $response.y = [Windows.Forms.Cursor]::Position.Y
                }
                'cover' {
                    $cover.Bounds = $form.RectangleToScreen($button.Bounds)
                    $cover.Show($form)
                    $cover.BringToFront()
                }
                'uncover' { $cover.Hide(); $form.Activate() }
                'move-button' { $button.Left += 8 }
                'restore-button' { $button.Left = 32 }
                'rename-button' { $button.Text = 'Another command'; $button.BackColor = [Drawing.Color]::Blue }
                'restore-label' { $button.Text = 'Test action'; $button.BackColor = $form.BackColor }
                'switch-field' { $value.Focus() | Out-Null }
                'focus-editor' { $edit.Focus() | Out-Null }
                'sample-guide' {
                    if (-not $form.ContainsFocus) { throw 'fixture lost focus during guide verification' }
                    $area = $form.RectangleToScreen($button.Bounds)
                    $image = New-Object Drawing.Bitmap ($area.Width + 40), ($area.Height + 78)
                    try {
                        $graphics = [Drawing.Graphics]::FromImage($image)
                        try { $graphics.CopyFromScreen($area.X - 20, $area.Y - 62, 0, 0, $image.Size) }
                        finally { $graphics.Dispose() }
                        $response.visible = $false
                        for ($x = 0; $x -lt 20; $x++) {
                            $pixel = $image.GetPixel($x, 72)
                            if ($pixel.R -eq 250 -and $pixel.G -eq 178 -and $pixel.B -eq 131) { $response.visible = $true }
                        }
                        if ($response.visible) { $image.Save((Join-Path $Folder 'guide.png'), [Drawing.Imaging.ImageFormat]::Png) }
                    } finally { $image.Dispose() }
                }
                'clear-editor' { $edit.Clear() }
                'reset-click' { [IO.File]::Delete((Join-Path $Folder 'clicked.txt')) }
                'maximize' { $form.WindowState = 'Maximized' }
                'minimize' { $form.WindowState = 'Minimized' }
                'restore' { $form.WindowState = 'Normal' }
                'window-state' {
                    $response.state = $form.WindowState.ToString()
                    $response.focused = $form.ContainsFocus
                    $response.foreground = [OpenCodeCuTest.ClipboardSequence]::GetForegroundWindow() -eq $form.Handle
                    $response.bounds = @{ x = $form.Left; y = $form.Top; width = $form.Width; height = $form.Height }
                }
                'delay-control' {
                    $delayed.Enabled = $false
                    $script:enableControlAt = [DateTime]::UtcNow.AddMilliseconds(1200)
                }
                default { throw 'unknown fixture action' }
            }
        } catch { $response.error = $_.Exception.Message }
        [IO.File]::WriteAllText((Join-Path $Folder 'response.tmp'), (ConvertTo-Json $response), $encoding)
        Remove-Item -LiteralPath $requestPath
        Move-Item -LiteralPath (Join-Path $Folder 'response.tmp') -Destination (Join-Path $Folder 'response.json') -Force
    }
    if (Test-Path (Join-Path $Folder 'stop')) { $form.Close() }
})
$form.Add_Shown({
    $edit.Focus()
    [IO.File]::WriteAllText((Join-Path $Folder 'ready.json'), (ConvertTo-Json @{ pid = $PID; title = $form.Text }))
    $timer.Start()
})
try { [System.Windows.Forms.Application]::Run($form) }
finally { $timer.Dispose(); $cover.Dispose(); $form.Dispose() }
