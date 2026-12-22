namespace OpenCodeCu
{

public class Indicator : ApplicationContext
{
    private const int HeartbeatEveryTicks = 12;
    private const double IdleMinutes = 1;
    private const int AnnounceAlpha = 255;
    private const double GlowBase = 196;
    private const double GlowAmplitude = 56;
    private const int GlowStep = 5;
    private const double ActionHoldSeconds = 2.8;
    private const double ActionFadeSeconds = 1.2;

    private readonly int _announceSeconds;
    private readonly bool _quiet;
    private readonly Stopwatch _clock = new Stopwatch();
    private readonly PointerRenderer _pointerRenderer;
    private readonly BackgroundWindow _background;
    private readonly PanelState _state = new PanelState();

    private TouchPreview _touchPreview;
    private EdgeGlow _edge;
    private LayeredWindow _pointer;
    private PanelForm _panel;
    private BrowserPanel[] _browsers;
    private TeamBar _bar;
    private Timer _timer;
    private IntPtr _hook;
    private Native.LowLevelKeyboardProc _hookProc;
    private bool _finished;
    private bool _escaped;
    private bool _touchSeen;
    private int _ticks;
    private long _actionStamp;
    private double _actionAt;
    private bool _ready;
    private WindowSeat _ownership;

    public Indicator(bool quiet, int announceSeconds, bool hideCursor, string target, string agent)
    {
        if (!Workspace.Visible()) throw new InvalidOperationException("indicator needs the visible desktop");
        bool background = !string.IsNullOrEmpty(target);
        if (!string.IsNullOrEmpty(agent))
        {
            if (background || quiet || agent.Length != 1 || Theme.AgentLabels.IndexOf(agent, StringComparison.Ordinal) < 0)
                throw new ArgumentException("expected a foreground agent A-F");
            _state.Agent = agent;
        }
        bool team = background && target.StartsWith("team:");
        if (background)
        {
            if (quiet || hideCursor) throw new InvalidOperationException("background mode keeps a visible panel and the system cursor");
            if (team)
            {
                if (Environment.GetEnvironmentVariable("OPENCODE_CU_ROUTED") != "1" ||
                    string.IsNullOrEmpty(Environment.GetEnvironmentVariable("OPENCODE_CU_OWNER")))
                    throw new InvalidOperationException("browser groups require a session owner");
            }
            else if (target.StartsWith("edge_tab:") || target.StartsWith("chrome_tab:"))
                _state.Background = target.StartsWith("edge_tab:") ? "Edge (shared tab)" : "Chrome (shared tab)";
            else if (target.StartsWith("edge:") || target.StartsWith("chrome:"))
                _state.Background = target.StartsWith("edge:") ? "Edge (isolated)" : "Chrome (isolated)";
            else
            {
                _background = BackgroundWindow.Open(target);
                _background.Validate(true);
                _state.Background = _background.Label();
            }
        }
        if (StateFiles.WindowTeam && _background == null)
            throw new InvalidOperationException("a window agent requires an inactive native window");
        _ownership = new WindowSeat(StateFiles.WindowTeam ? _background : null);
        if (StateFiles.WindowTeam)
        {
            _state.Agent = _ownership.Agent;
            _state.Background = PanelRenderer.Shorten(_background.ProcessName, 6);
            _state.Action = "ready";
            _pointerRenderer = new PointerRenderer(Point.Empty, true, _state.Agent);
        }
        _quiet = quiet;
        _announceSeconds = announceSeconds;
        if (!background) _pointerRenderer = new PointerRenderer(System.Windows.Forms.Cursor.Position, hideCursor, _state.Agent);
        if (!StateFiles.WindowTeam && System.IO.File.Exists(StateFiles.CursorHidden)) SystemCursors.Restore();

        StateFiles.Delete(StateFiles.Ready);
        StateFiles.Write(StateFiles.Touch, DateTime.UtcNow.ToString("O"));
        StateFiles.Write(StateFiles.Pid, Process.GetCurrentProcess().Id + " " + StartTicks());
        StateFiles.Write(StateFiles.Owner, Environment.GetEnvironmentVariable("OPENCODE_CU_OWNER") ?? "");
        if (_state.Agent == null) StateFiles.Delete(StateFiles.Agent);
        else StateFiles.Write(StateFiles.Agent, _state.Agent);
        StateFiles.Write(StateFiles.Mode, background ? "background " + target : "drive");
        StateFiles.Delete(StateFiles.Action);
        if (hideCursor) SystemCursors.Hide();
        if (!background && !quiet && !hideCursor && _state.Agent == null)
            _touchPreview = new TouchPreview(true);

        Rectangle screen = Screen.PrimaryScreen.Bounds;
        ShowChrome(screen, team ? target : null);
        if (!background || StateFiles.WindowTeam)
        {
            _pointer = new LayeredWindow(new Rectangle(0, 0, PointerRenderer.Size, PointerRenderer.Size));
            if (_state.Agent != null) _pointer.AccessibleName = "Agent " + _state.Agent + " pointer";
            if (StateFiles.WindowTeam) _pointer.Text = "OpenCode window " + _pointer.AccessibleName;
            else _pointer.Show();
        }

        _hookProc = OnKeyDown;
        _hook = Native.SetWindowsHookEx(Native.WH_KEYBOARD_LL, _hookProc, IntPtr.Zero, 0);
        if (_hook == IntPtr.Zero)
        {
            Dispose();
            throw new InvalidOperationException("could not install the ESC stop hook; refusing control");
        }
        _clock.Start();

        _timer = new Timer();
        _timer.Interval = Theme.TickMs;
        _timer.Tick += delegate { Tick(); };
        _timer.Start();
    }

    private static string StartTicks()
    {
        try { return Process.GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString(); }
        catch { return "0"; }
    }

    private void ShowChrome(Rectangle screen, string group)
    {
        if (StateFiles.WindowTeam)
        {
            _bar = new TeamBar(_ownership.Tile(screen));
            UpdatePanel();
            return;
        }
        _edge = new EdgeGlow(screen);
        _edge.Show();
        _edge.Present(AnnounceAlpha);
        if (group != null)
        {
            _browsers = new BrowserPanel[Theme.AgentLabels.Length];
            for (int i = 0; i < _browsers.Length; i++)
                _browsers[i] = new BrowserPanel(group, Theme.AgentLabels[i].ToString(), _announceSeconds);
            _bar = new TeamBar(screen);
            return;
        }
        _panel = new PanelForm(screen);
        _panel.Show();
        UpdatePanel();
    }

    private IntPtr OnKeyDown(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code >= 0 && IsEscapeKeyDown(wParam, lParam))
        {
            _escaped = true;
            StateFiles.Write(StateFiles.HumanStop, DateTime.UtcNow.ToString("O"));
            StateFiles.Delete(StateFiles.Ready);
            _finished = true;
            return (IntPtr)1;
        }
        return Native.CallNextHookEx(_hook, code, wParam, lParam);
    }

    private static bool IsEscapeKeyDown(IntPtr wParam, IntPtr lParam)
    {
        int message = wParam.ToInt32();
        if (message != Native.WM_KEYDOWN && message != Native.WM_SYSKEYDOWN) return false;
        KBDLLHOOKSTRUCT data = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
        bool injected = (data.flags & Native.LLKHF_INJECTED) != 0;
        return data.vkCode == Native.VK_ESCAPE && !injected;
    }

    private void Tick()
    {
        try
        {
            if (StopRequested()) return;
            if (WindowArea.Current != null) WindowArea.Current.Validate(_background);
            _ticks++;
            WriteHeartbeat();
            if (_browsers != null)
            {
                List<PanelState> visible = new List<PanelState>();
                foreach (BrowserPanel panel in _browsers) if (panel.Update()) visible.Add(panel.State);
                if (visible.Count == 0)
                {
                    if (_ready || _clock.Elapsed.TotalSeconds > 2) _finished = true;
                    return;
                }
                _bar.Update(visible.ToArray());
                foreach (BrowserPanel panel in _browsers) panel.Presented();
            }
            else
            {
                ReadAction();
                PresentChrome();
            }
            if (!_ready && _clock.Elapsed.TotalSeconds >= _announceSeconds)
            {
                UpdatePanel();
                StateFiles.Write(StateFiles.Ready, StateFiles.Read(StateFiles.Pid));
                _ready = true;
                if (StateFiles.WindowTeam) WindowWorker.Presented();
                if (_pointerRenderer == null) { _edge.Dispose(); _edge = null; }
                if (_quiet)
                {
                    _panel.Dispose();
                    _panel = null;
                    _edge.Dispose();
                    _edge = null;
                }
            }
            if (_pointerRenderer == null) return;
            if (StateFiles.WindowTeam)
            {
                WindowWorker.Draw(_background, _pointer, _pointerRenderer);
                return;
            }
            if (_ready && _touchPreview != null) _touchPreview.Tick();
            _pointerRenderer.Track(System.Windows.Forms.Cursor.Position, LeftButtonDown(), RightButtonDown());
            _pointerRenderer.Draw(_pointer);
        }
        catch (Exception error)
        {
            if (StateFiles.WindowTeam) WindowWorker.Fail(error);
            if (!StateFiles.WindowTeam && System.IO.File.Exists(StateFiles.CursorHidden)) SystemCursors.Restore();
            _finished = true;
        }
    }

    private bool StopRequested()
    {
        if (_finished || !Workspace.Visible() || (StateFiles.WindowTeam && WindowWorker.Stopping) || StateFiles.StopRequested() || (_background != null && !_background.Inactive()))
        {
            StateFiles.Delete(StateFiles.Ready);
            if (StateFiles.WindowTeam && !_finished && !WindowWorker.Stopping && !StateFiles.StopRequested())
                WindowWorker.Fail(new InvalidOperationException("target lost its inactive state"));
            if (_escaped) StateFiles.Write(StateFiles.HumanStop, DateTime.UtcNow.ToString("O"));
            StateFiles.Delete(StateFiles.Stop);
            ExitThread();
            return true;
        }
        ObserveTouchFile();
        if (IdleTimedOut())
        {
            ExitThread();
            return true;
        }
        return false;
    }

    private void ObserveTouchFile()
    {
        if (_touchSeen) return;
        try { _touchSeen = System.IO.File.Exists(StateFiles.Touch); }
        catch { }
    }

    private bool IdleTimedOut()
    {
        if (!_touchSeen) return _clock.Elapsed.TotalMinutes > IdleMinutes;
        return StateFiles.AgeSeconds(StateFiles.Touch) > IdleMinutes * 60;
    }

    private void WriteHeartbeat()
    {
        if (_ticks % HeartbeatEveryTicks != 0) return;
        StateFiles.Write(StateFiles.Heartbeat, DateTime.UtcNow.Ticks.ToString());
    }

    private void ReadAction()
    {
        if (_quiet || _ticks % 4 != 0) return;
        long stamp = StateFiles.Stamp(StateFiles.Action);
        if (stamp == 0 || stamp == _actionStamp) return;
        string text = StateFiles.Read(StateFiles.Action);
        if (text.Length == 0) return;
        _actionStamp = stamp;
        _actionAt = _clock.Elapsed.TotalSeconds;
        _state.Action = text;
    }

    private void PresentChrome()
    {
        if (StateFiles.WindowTeam) { UpdatePanel(); return; }
        if (_panel == null) return;
        double elapsed = _clock.Elapsed.TotalSeconds;
        bool announcing = elapsed < _announceSeconds;
        if (_edge != null) _edge.Present(announcing ? AnnounceAlpha : PulseAlpha(elapsed));
        if (_ticks % 2 == 0) UpdatePanel();
    }

    private void UpdatePanel()
    {
        if (_panel == null && !StateFiles.WindowTeam) return;
        double elapsed = _clock.Elapsed.TotalSeconds;
        _state.Announcing = elapsed < _announceSeconds;
        _state.SecondsLeft = SecondsLeft(elapsed);
        _state.Remaining = _announceSeconds <= 0
            ? 0
            : Theme.Clamp((_announceSeconds - elapsed) / _announceSeconds, 0, 1);
        _state.Pulse = Breath(elapsed);
        _state.ActionOpacity = ActionOpacity(elapsed);
        if (StateFiles.WindowTeam) _bar.Update(new PanelState[] { _state });
        else _panel.Update(_state);
    }

    private double ActionOpacity(double elapsed)
    {
        if (_state.Action.Length == 0) return 0;
        double age = elapsed - _actionAt;
        if (age <= ActionHoldSeconds) return 1;
        return Theme.Clamp(1 - (age - ActionHoldSeconds) / ActionFadeSeconds, 0, 1);
    }

    private int SecondsLeft(double elapsed)
    {
        return Math.Max(1, (int)Math.Ceiling(_announceSeconds - elapsed));
    }

    private static double Breath(double elapsed)
    {
        return 0.5;
    }

    private static int PulseAlpha(double elapsed)
    {
        int alpha = (int)(GlowBase + GlowAmplitude * Breath(elapsed));
        return alpha / GlowStep * GlowStep;
    }

    private static bool LeftButtonDown()
    {
        return (Native.GetAsyncKeyState(0x01) & 0x8000) != 0;
    }

    private static bool RightButtonDown()
    {
        return (Native.GetAsyncKeyState(0x02) & 0x8000) != 0;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            StateFiles.Delete(StateFiles.Stop);
            StateFiles.Delete(StateFiles.Pid);
            StateFiles.Delete(StateFiles.Owner);
            StateFiles.Delete(StateFiles.Mode);
            StateFiles.Delete(StateFiles.Agent);
            StateFiles.Delete(StateFiles.Touch);
            StateFiles.Delete(StateFiles.Heartbeat);
            StateFiles.Delete(StateFiles.Ready);
            StateFiles.Delete(StateFiles.Action);
            if (!StateFiles.WindowTeam && System.IO.File.Exists(StateFiles.CursorHidden)) SystemCursors.Restore();
            if (_timer != null) { _timer.Stop(); _timer.Dispose(); }
            if (_hook != IntPtr.Zero) Native.UnhookWindowsHookEx(_hook);
            if (_touchPreview != null) _touchPreview.Dispose();
            if (_pointerRenderer != null) _pointerRenderer.Dispose();
            if (_pointer != null) _pointer.Dispose();
            if (_panel != null) _panel.Dispose();
            if (_browsers != null) foreach (BrowserPanel panel in _browsers) panel.Dispose();
            if (_bar != null) _bar.Dispose();
            if (_edge != null) _edge.Dispose();
            if (_ownership != null) { _ownership.Dispose(); _ownership = null; }
        }
        base.Dispose(disposing);
    }
}
}
