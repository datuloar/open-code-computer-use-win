$ErrorActionPreference = 'Stop'
Add-Type -Name Monitor -Namespace OpenCodeCuTest -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
'@
$window = [OpenCodeCuTest.Monitor]::GetForegroundWindow()
if ($window -eq [IntPtr]::Zero) { throw 'foreground unavailable' }
$clip = [OpenCodeCuTest.Monitor]::GetClipboardSequenceNumber()
$changes = 0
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
    if ($window -ne $current) { $changes++; $window = $current }
    if ($clip -ne $number) { $writes++; $clip = $number }
    [Threading.Thread]::Sleep(10)
}
if (!$stop.IsCompleted) { throw 'observation timed out' }
[Console]::WriteLine((@{ samples = $samples; foregroundChanges = $changes; clipboardChanges = $writes } | ConvertTo-Json -Compress))
