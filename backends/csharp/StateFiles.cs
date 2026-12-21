namespace OpenCodeCu
{

public static class StateFiles
{
    private static readonly string WindowId = Environment.GetEnvironmentVariable("OPENCODE_CU_WINDOW_ID");
    public static readonly bool WindowTeam = !string.IsNullOrEmpty(WindowId);

    private static string Session(string suffix)
    {
        if (!WindowTeam) return InTemp("opencode-cu." + suffix);
        if (!System.Text.RegularExpressions.Regex.IsMatch(WindowId, @"\A[a-f0-9]{32}\z") ||
            Environment.GetEnvironmentVariable("OPENCODE_CU_OWNER") != "window:" + WindowId)
            throw new InvalidOperationException("invalid window owner");
        return InTemp("opencode-cu.window-" + WindowId + "." + suffix);
    }

    public static readonly string Heartbeat = Session("alive");

    public static readonly string Ready = Session("ready");

    public static readonly string Stop = Session("stop");

    public static readonly string Touch = Session("touch");

    public static readonly string Pid = Session("pid");

    public static readonly string Owner = Session("owner");

    public static readonly string Agent = Session("agent");

    public static readonly string Mode = Session("mode");

    public static readonly string CursorHidden = InTemp("opencode-cu.cursor");

    public static readonly string Action = Session("action");

    public static readonly string HumanStop = InTemp("opencode-cu.cancelled");

    public static readonly string BrokerReady = InTemp("opencode-cu.broker.ready");

    public static readonly string BrokerStop = InTemp("opencode-cu.broker.stop");

    public static string InTemp(string name)
    {
        return System.IO.Path.Combine(System.IO.Path.GetTempPath(), name);
    }

    public static void Write(string path, string content)
    {
        try { System.IO.File.WriteAllText(path, content); }
        catch { }
    }

    public static string Read(string path)
    {
        try { return System.IO.File.ReadAllText(path).Trim(); }
        catch { return ""; }
    }

    public static void Delete(string path)
    {
        try { System.IO.File.Delete(path); }
        catch { }
    }

    public static long Stamp(string path)
    {
        try
        {
            if (!System.IO.File.Exists(path)) return 0;
            return System.IO.File.GetLastWriteTimeUtc(path).Ticks;
        }
        catch
        {
            return 0;
        }
    }

    public static double AgeSeconds(string path)
    {
        long stamp = Stamp(path);
        if (stamp == 0) return double.MaxValue;
        return (DateTime.UtcNow - new DateTime(stamp, DateTimeKind.Utc)).TotalSeconds;
    }

    public static bool StopRequested()
    {
        string request = Read(Stop);
        if (request.Length == 0) return false;
        return !request.StartsWith("owner ", StringComparison.Ordinal) || request.Substring(6) == Read(Owner);
    }

    public static void RequireInput()
    {
        RequireInput("");
    }

    public static void RequireInput(string target)
    {
        if (!Workspace.Visible()) throw new InvalidOperationException("input desktop changed");
        string client = Environment.GetEnvironmentVariable("OPENCODE_CU_OWNER");
        if (!System.IO.File.Exists(Owner) || Read(Owner) != (client ?? ""))
            throw new InvalidOperationException("another computer-use client owns the desktop; wait for it to stop");
        string owner = Read(Pid);
        string[] fields = owner.Split(' ');
        int pid;
        long ticks;
        bool alive = false;
        if (fields.Length == 2 && int.TryParse(fields[0], out pid) && long.TryParse(fields[1], out ticks) && ticks > 0)
        {
            try
            {
                using (Process process = Process.GetProcessById(pid))
                {
                    alive = !process.HasExited && process.ProcessName == "powershell" &&
                        Math.Abs(process.StartTime.ToUniversalTime().Ticks - ticks) < TimeSpan.TicksPerSecond * 5;
                }
            }
            catch { }
        }
        if (WindowTeam && (string.IsNullOrEmpty(target) || !WindowWorker.Running || WindowWorker.Stopping))
            throw new InvalidOperationException("window agent has stopped");
        if (!alive || AgeSeconds(Heartbeat) >= 5 || StopRequested() || System.IO.File.Exists(HumanStop))
            throw new InvalidOperationException("the on-screen indicator is not running or the human stopped control");
        if (Read(Ready) != owner)
            throw new InvalidOperationException("the on-screen countdown is still running; wait for the announcement to finish");
        string mode = string.IsNullOrEmpty(target) ? "drive" : "background " + target;
        if (Read(Mode) != mode || Read(Pid) != owner)
            throw new InvalidOperationException("desktop mode or target changed; stop this session before switching");
    }
}
}
