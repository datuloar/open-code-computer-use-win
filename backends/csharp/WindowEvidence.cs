namespace OpenCodeCu
{
public sealed class WindowEvidence
{
    private readonly Size _size;
    private readonly Rectangle _region;
    private readonly HashSet<Point> _points = new HashSet<Point>();
    private readonly Dictionary<Point, int> _prior = new Dictionary<Point, int>();
    private readonly HashSet<Point> _changed = new HashSet<Point>();
    private readonly Point[] _samples;

    public WindowEvidence(Size size, Point start, List<Point> samples)
        : this(size, start, samples, new Rectangle(Point.Empty, size)) { }

    public WindowEvidence(Size size, Point start, List<Point> samples, Rectangle region)
    {
        _size = size;
        _region = region;
        _samples = samples.ToArray();
        Sample(start, samples.Count == 0 ? 16 : 3);
        foreach (Point sample in samples) Sample(sample, 3);
    }

    private void Sample(Point spot, int radius)
    {
        for (int y = Math.Max(_region.Top, spot.Y - radius); y <= Math.Min(_region.Bottom - 1, spot.Y + radius); y++)
        for (int x = Math.Max(_region.Left, spot.X - radius); x <= Math.Min(_region.Right - 1, spot.X + radius); x++)
            _points.Add(new Point(x, y));
    }

    public void Observe(Bitmap frame)
    {
        if (frame.Size != _size || _points.Count == 0)
            throw new InvalidOperationException("invalid window evidence bounds");
        _changed.Clear();
        foreach (Point p in _points)
        {
            int before;
            int pixel = frame.GetPixel(p.X, p.Y).ToArgb();
            if (!_prior.TryGetValue(p, out before)) _prior.Add(p, pixel);
            else if (pixel != before) _changed.Add(p);
        }
    }

    public bool PathChanged { get { return _changed.Count != 0; } }

    public string Coverage()
    {
        int hits = 0;
        foreach (Point sample in _samples)
        {
            bool hit = false;
            for (int y = sample.Y - 3; y <= sample.Y + 3 && !hit; y++)
            for (int x = sample.X - 3; x <= sample.X + 3 && !hit; x++)
                hit = _changed.Contains(new Point(x, y));
            if (hit) hits++;
        }
        return hits + "/" + _samples.Length + " samples";
    }

    public string Status(bool anyChange)
    {
        if (_changed.Count != 0) return "CHANGED near path (" + _changed.Count + " pixels)";
        return anyChange ? "CHANGED elsewhere only" : "UNCHANGED";
    }
}
}
