$ErrorActionPreference = 'Stop'
Add-Type -Name Monitor -Namespace OpenCodeCuTest -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr hwnd, out uint pid);
'@
$window = [OpenCodeCuTest.Monitor]::GetForegroundWindow()
if ($window -eq [IntPtr]::Zero) { throw 'foreground unavailable' }
$clip = [OpenCodeCuTest.Monitor]::GetClipboardSequenceNumber()
$changes = 0
$events = @()
$initial = $window
$writes = 0
$samples = 0
$timer = [Diagnostics.Stopwatch]::StartNew()
$stream = New-Object IO.StreamReader([Console]::OpenStandardInput())
$stop = $stream.ReadLineAsync()
[Console]::WriteLine('READY')
while (!$stop.IsCompleted -and $timer.Elapsed.TotalSeconds -lt 100) {
    $samples++
    $current = [OpenCodeCuTest.Monitor]::GetForegroundWindow()
    $number = [OpenCodeCuTest.Monitor]::GetClipboardSequenceNumber()
    if ($window -ne $current) {
        $changes++
        $window = $current
        if ($events.Count -lt 12) {
            $kind = 'other'
            if ($current -eq [IntPtr]::Zero) { $kind = 'none' }
            elseif ($current -eq $initial) { $kind = 'initial' }
            else {
                [uint32]$ownerId = 0
                [void][OpenCodeCuTest.Monitor]::GetWindowThreadProcessId($current, [ref]$ownerId)
                $name = (Get-Process -Id $ownerId -ErrorAction SilentlyContinue).ProcessName
                if ($name -in @('chrome', 'msedge', 'powershell')) { $kind = $name }
            }
            $events += @{ kind = $kind; ms = $timer.ElapsedMilliseconds }
        }
    }
    if ($clip -ne $number) { $writes++; $clip = $number }
    [Threading.Thread]::Sleep(10)
}
if (!$stop.IsCompleted) { throw 'observation timed out' }
[Console]::WriteLine((@{ samples = $samples; foregroundChanges = $changes; clipboardChanges = $writes; events = $events } | ConvertTo-Json -Depth 3 -Compress))
