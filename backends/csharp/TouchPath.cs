namespace OpenCodeCu
{
public sealed class TouchPath
{
    public readonly BackgroundWindow Window;
    private readonly Rectangle _bounds;
    private readonly string _surface;
    private readonly string _frame;
    private readonly Point _from;
    private readonly Point _to;

    public TouchPath(string[] args, int offset)
    {
        Window = BackgroundWindow.Open(args[offset]);
        Window.CheckAction("touch");
        _frame = args[offset + 1];
        if (!System.Text.RegularExpressions.Regex.IsMatch(_frame, @"\A[a-f0-9]{24}\z"))
            throw new ArgumentException("expected a fresh window frame");
        _bounds = Window.Bounds();
        _from = Pixel(int.Parse(args[offset + 2]), int.Parse(args[offset + 3]));
        _to = Pixel(int.Parse(args[offset + 4]), int.Parse(args[offset + 5]));
        _surface = InputGuard.Surface(_from.X, _from.Y, Window.Pid.ToString());
        if (_from == _to) throw new InvalidOperationException("a touch stroke must move");
        int count = Math.Max(Math.Abs(_to.X - _from.X), Math.Abs(_to.Y - _from.Y));
        for (int step = 0; step <= count; step++) Check(At((double)step / Math.Max(1, count)));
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

    public Point At(double t)
    {
        return new Point(_from.X + (int)Math.Round((_to.X - _from.X) * t),
            _from.Y + (int)Math.Round((_to.Y - _from.Y) * t));
    }

    public void CheckFrame()
    {
        Window.Validate(false);
        if (!Native.IsWindowEnabled(Window.Handle) || Window.Bounds() != _bounds || Window.Capture(false) != _frame)
            throw new InvalidOperationException("touch window changed; capture it again");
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
            "/" + _bounds.Width + "/" + _bounds.Height;
    }
}
}
