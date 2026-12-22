namespace OpenCodeCu
{
public sealed class TouchPath
{
    public readonly BackgroundWindow Window;
    private readonly Rectangle _bounds;
    private readonly string _surface;
    private readonly string _frame;
    private readonly StrokePath _path;
    private WindowEvidence _evidence;

    public TouchPath(string[] args, int offset, int limit)
    {
        if (limit - offset < 6 || limit - offset > 66 || (limit - offset) % 2 != 0)
            throw new ArgumentException("expected 2-32 points");
        Window = BackgroundWindow.Open(args[offset]);
        Window.CheckAction("touch");
        _frame = args[offset + 1];
        if (!System.Text.RegularExpressions.Regex.IsMatch(_frame, @"\A[a-f0-9]{24}\z"))
            throw new ArgumentException("expected a fresh window frame");
        _bounds = Window.Bounds();
        List<Point> points = new List<Point>();
        for (int i = offset + 2; i < limit; i += 2)
            points.Add(Pixel(int.Parse(args[i]), int.Parse(args[i + 1])));
        _path = new StrokePath(points);
        _surface = InputGuard.Surface(points[0].X, points[0].Y, Window.Pid.ToString());
        if (!_surface.EndsWith("/" + Window.Handle.ToInt64() + ":" + Window.Pid, StringComparison.Ordinal))
            throw new InvalidOperationException("another window covers the touch target");
        for (int step = 0; step <= _path.Length; step++) Check(_path.At((double)step / _path.Length));
    }

    private Point Pixel(int x, int y)
    {
        if (x < 2 || y < 2 || x >= _bounds.Width - 2 || y >= _bounds.Height - 2)
            throw new InvalidOperationException("touch outside window");
        Point p = new Point(_bounds.Left + x, _bounds.Top + y);
        InputInjector.ValidatePoint(p.X - 2, p.Y - 2);
        InputInjector.ValidatePoint(p.X + 2, p.Y + 2);
        return p;
    }

    public Point At(double time) { return _path.At(time); }
    public void AddTimes(SortedSet<double> times) { _path.AddTimes(times); }

    public void CheckPair(TouchPath other)
    {
        if (Window.Handle != other.Window.Handle) return;
        if (_frame != other._frame || _bounds != other._bounds || Window.Target != other.Window.Target ||
            _surface != other._surface || !_path.Separate(other._path))
            throw new InvalidOperationException("use one fresh frame and two separate touch regions of the same visible surface");
    }

    private void Prepare(SortedSet<double> times)
    {
        List<Point> samples = new List<Point>();
        foreach (double time in times)
        {
            Point p = At(time);
            Guard(p);
            p.Offset(-_bounds.X, -_bounds.Y);
            samples.Add(p);
        }
        _evidence = new WindowEvidence(_bounds.Size, samples[0], samples);
    }

    private bool Changed(TouchPath peer)
    {
        if (!Native.IsWindowEnabled(Window.Handle) || Window.Bounds() != _bounds)
            throw new InvalidOperationException("touch target moved or is unavailable");
        return Window.Capture(false, delegate(Bitmap bitmap)
        {
            _evidence.Observe(bitmap);
            if (peer != null) peer._evidence.Observe(bitmap);
        }) != _frame;
    }

    public void CheckFrame(SortedSet<double> times, TouchPath peer)
    {
        Prepare(times);
        if (peer != null) peer.Prepare(times);
        if (Changed(peer)) throw new InvalidOperationException("touch window changed; capture it again");
    }

    private string Report(bool changed)
    {
        return _evidence.Status(changed) + " " + _evidence.Coverage();
    }

    public bool PathChanged { get { return _evidence != null && _evidence.PathChanged; } }

    public string Observe(TouchPath peer)
    {
        try
        {
            StateFiles.RequireInput();
            bool changed = Changed(peer);
            return Report(changed) + (peer == null ? "" : "; B " + peer.Report(changed));
        }
        catch { return peer == null ? "UNKNOWN" : "UNKNOWN; B UNKNOWN"; }
    }

    private void Check(Point p)
    {
        InputGuard.Check(_surface, InputGuard.Surface(p.X, p.Y, Window.Pid.ToString()));
    }

    public void Guard(Point p)
    {
        if (Window.Bounds() != _bounds || Native.IsIconic(Window.Handle) || !Native.IsWindowEnabled(Window.Handle))
            throw new InvalidOperationException("touch target moved or is unavailable");
        Check(p);
        Check(new Point(p.X - 2, p.Y - 2));
        Check(new Point(p.X + 2, p.Y + 2));
        Check(new Point(p.X + 2, p.Y - 2));
        Check(new Point(p.X - 2, p.Y + 2));
    }

    public string Binding()
    {
        return Window.Target + "/" + _surface + "/" + _bounds.Left + "/" + _bounds.Top +
            "/" + _bounds.Width + "/" + _bounds.Height + "/" + _frame + "/" + _path.Binding;
    }
}
}
