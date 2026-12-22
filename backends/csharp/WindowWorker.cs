namespace OpenCodeCu
{
public static class WindowWorker
{
    private static readonly System.Threading.ManualResetEvent Started = new System.Threading.ManualResetEvent(false);
    private static System.Threading.Thread _thread;
    private static Exception _error;
    private static volatile bool _stopping;
    private static readonly object Motion = new object();
    private static Point? _point;
    private static bool _down;
    private static bool _pulse;

    public static bool Running { get { return !_stopping && _thread != null && _thread.IsAlive; } }
    private static readonly string Lease = Environment.GetEnvironmentVariable("OPENCODE_CU_WINDOW_LEASE");
    public static bool Stopping
    {
        get
        {
            return _stopping || System.IO.File.Exists(StateFiles.HumanStop) ||
                (!string.IsNullOrEmpty(Lease) && StateFiles.Read(Lease) != "window");
        }
    }

    public static string Start(string target, int seconds, string label, string color)
    {
        if (!StateFiles.WindowTeam || _thread != null || Stopping || seconds < 0 || seconds > 30 ||
            System.IO.File.Exists(StateFiles.HumanStop) || System.IO.File.Exists(StateFiles.Stop))
            throw new InvalidOperationException("cannot start window control; inspect stop state");
        Theme.SetWorkerStyle(label, color);
        _thread = new System.Threading.Thread(delegate()
        {
            try
            {
                using (Indicator context = new Indicator(false, seconds, false, target, null))
                    Application.Run(context);
            }
            catch (Exception error) { _error = error; }
            finally { _stopping = true; Started.Set(); }
        });
        _thread.IsBackground = true;
        _thread.SetApartmentState(System.Threading.ApartmentState.STA);
        _thread.Start();
        if (!Started.WaitOne((seconds + 8) * 1000))
        {
            _stopping = true;
            throw new InvalidOperationException("window countdown timed out");
        }
        if (_error != null) throw new InvalidOperationException(_error.Message);
        if (!Running) throw new InvalidOperationException("window agent stopped before countdown completed");
        StateFiles.RequireInput(target);
        return StateFiles.Read(StateFiles.Agent);
    }

    public static void Fail(Exception error)
    {
        _error = error;
        _stopping = true;
    }

    public static void Presented()
    {
        StateFiles.Write(StateFiles.Heartbeat, DateTime.UtcNow.Ticks.ToString());
        Started.Set();
    }

    public static void Stop()
    {
        _stopping = true;
        if (_thread != null) _thread.Join(2000);
    }

    public static void Aim(BackgroundWindow window, int x, int y)
    {
        window.Ready();
        Rectangle bounds = window.Bounds();
        if (x < 0 || y < 0 || x >= bounds.Width || y >= bounds.Height)
            throw new InvalidOperationException("point outside the bound window");
        Point from;
        Rectangle area = WindowArea.Current == null ? new Rectangle(Point.Empty, bounds.Size) : WindowArea.Current.Box;
        lock (Motion) from = _point ?? new Point(area.X + area.Width / 2, area.Y + area.Height / 2);
        int ticks = WindowArea.Current == null || Theme.AnimationsEnabled() ? Theme.WindowGlideTicks : 1;
        for (int step = 1; step <= ticks; step++)
        {
            if (Stopping || StateFiles.StopRequested()) throw new InvalidOperationException("window control stopped");
            double t = (double)step / ticks;
            t = t * t * (3 - 2 * t);
            lock (Motion) _point = new Point(from.X + (int)Math.Round((x - from.X) * t),
                from.Y + (int)Math.Round((y - from.Y) * t));
            System.Threading.Thread.Sleep(Theme.TickMs);
        }
        if (bounds != window.Bounds()) throw new InvalidOperationException("window moved; observe again");
        window.Ready();
    }

    public static void Press(bool down)
    {
        if (!StateFiles.WindowTeam) return;
        lock (Motion) { _down = down; _pulse |= down; }
    }

    public static void Move(int x, int y)
    {
        lock (Motion) _point = new Point(x, y);
    }

    public static void Draw(BackgroundWindow window, LayeredWindow surface, PointerRenderer pointer)
    {
        Point cursor;
        bool pressed;
        lock (Motion)
        {
            if (!_point.HasValue) return;
            cursor = _point.Value;
            pressed = _down || _pulse;
            _pulse = false;
        }
        Rectangle bounds = window.Bounds();
        cursor.Offset(bounds.Location);
        IntPtr hit = Native.WindowFromPoint(new POINT { X = cursor.X, Y = cursor.Y });
        if (!bounds.Contains(cursor) || !Screen.PrimaryScreen.Bounds.Contains(cursor) ||
            Native.GetAncestor(hit, Native.GA_ROOT) != window.Handle)
        {
            if (surface.Visible) surface.Hide();
            return;
        }
        if (!surface.Visible) surface.Show();
        pointer.Track(cursor, pressed, false);
        pointer.Draw(surface);
    }
}
}
