namespace OpenCodeCu
{
public sealed class BrowserPanel : IDisposable
{
    private readonly string _path;
    private readonly int _seconds;
    private readonly Stopwatch _clock = new Stopwatch();
    private readonly PanelState _state = new PanelState();
    private string _target = "";
    private long _actionStamp;
    private BrowserPreview _preview;
    private bool _visible;
    public PanelState State { get { return _state; } }

    public BrowserPanel(string group, string name, int seconds)
    {
        _path = PathFor(group, name);
        _seconds = seconds;
        _state.Agent = name;
    }

    private static string PathFor(string group, string name)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(group, @"\Ateam:[0-9a-f]{32}\z") ||
            string.IsNullOrEmpty(name) || name.Length != 1 || !Theme.AgentLabels.Contains(name))
            throw new InvalidOperationException("invalid browser group or agent");
        return StateFiles.InTemp("opencode-cu.team-" + group.Substring(5) + "-" + name);
    }

    private static string ReadSlot(string path)
    {
        if (!System.IO.File.Exists(path)) return "";
        try
        {
            using (System.IO.FileStream stream = System.IO.File.Open(path, System.IO.FileMode.Open,
                System.IO.FileAccess.Read, System.IO.FileShare.ReadWrite | System.IO.FileShare.Delete))
            using (System.IO.StreamReader reader = new System.IO.StreamReader(stream))
                return reader.ReadToEnd().Trim();
        }
        catch (System.IO.IOException) { return ""; }
        catch (UnauthorizedAccessException) { return ""; }
    }

    public static void Require(string group, string name, string target)
    {
        string path = PathFor(group, name);
        StateFiles.RequireInput(group);
        if (ReadSlot(path) != target || ReadSlot(path + ".ready") != StateFiles.Read(StateFiles.Pid) + " " + target ||
            StateFiles.AgeSeconds(path + ".action") >= 60)
            throw new InvalidOperationException("browser stopped or countdown not complete");
        StateFiles.RequireInput(group);
    }

    public bool Update()
    {
        _visible = false;
        string target = ReadSlot(_path);
        if (target.Length > 0 && !System.Text.RegularExpressions.Regex.IsMatch(target, @"\A(edge|chrome):[0-9a-f]{32}\z"))
            throw new InvalidOperationException("invalid isolated browser");
        if (target != _target)
        {
            StateFiles.Delete(_path + ".ready");
            if (_preview != null) { _preview.Dispose(); _preview = null; }
            _target = target;
            _actionStamp = 0;
            _clock.Reset();
            _state.Action = "";
        }
        if (target.Length == 0) return false;
        if (StateFiles.AgeSeconds(_path + ".action") >= 60)
        {
            StateFiles.Delete(_path + ".ready");
            if (_preview != null) { _preview.Dispose(); _preview = null; }
            return false;
        }
        long stamp = StateFiles.Stamp(_path + ".action");
        if (_actionStamp != stamp)
        {
            string action = ReadSlot(_path + ".action");
            if (System.Text.RegularExpressions.Regex.IsMatch(action, @"\A(done-)?[a-z]{1,12}\z"))
            {
                _state.Action = action;
                _actionStamp = stamp;
            }
        }
        if (_state.Action.StartsWith("done-") && StateFiles.AgeSeconds(_path + ".action") > 1.8)
            _state.Action = "ready";
        _state.Background = target.StartsWith("edge:") ? "Edge" : "Chrome";
        double left = _seconds - _clock.Elapsed.TotalSeconds;
        _state.Announcing = left > 0;
        _state.SecondsLeft = Math.Max(0, (int)Math.Ceiling(left));
        _state.Remaining = _seconds == 0 ? 0 : Theme.Clamp(left / _seconds, 0, 1);
        _state.ActionOpacity = 1;
        _visible = true;
        return true;
    }

    public void Presented()
    {
        if (!_visible) return;
        if (!_clock.IsRunning) _clock.Start();
        if (!_state.Announcing && ReadSlot(_path) == _target)
        {
            if (_preview == null && !string.Equals(Environment.GetEnvironmentVariable("OPENCODE_CU_PREVIEW"), "off", StringComparison.OrdinalIgnoreCase))
                _preview = new BrowserPreview(_state.Agent, _target);
            if (_preview != null) _preview.Update();
            string token = StateFiles.Read(StateFiles.Pid) + " " + _target;
            if (ReadSlot(_path + ".ready") != token) StateFiles.Write(_path + ".ready", token);
        }
    }

    public void Dispose()
    {
        if (_preview != null) _preview.Dispose();
        StateFiles.Delete(_path + ".ready");
    }
}
}
