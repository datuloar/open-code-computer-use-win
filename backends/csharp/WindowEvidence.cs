namespace OpenCodeCu
{
public sealed class WindowEvidence
{
    private readonly Size _size;
    private readonly HashSet<Point> _points = new HashSet<Point>();
    private readonly Dictionary<Point, int> _prior = new Dictionary<Point, int>();
    private int _changed;

    public WindowEvidence(Size size, Point start, List<Point> samples)
    {
        _size = size;
        Sample(start, samples.Count == 0 ? 16 : 3);
        foreach (Point sample in samples) Sample(sample, 3);
    }

    private void Sample(Point spot, int radius)
    {
        for (int y = Math.Max(0, spot.Y - radius); y <= Math.Min(_size.Height - 1, spot.Y + radius); y++)
        for (int x = Math.Max(0, spot.X - radius); x <= Math.Min(_size.Width - 1, spot.X + radius); x++)
            _points.Add(new Point(x, y));
    }

    public void Observe(Bitmap frame)
    {
        if (frame.Size != _size || _points.Count == 0)
            throw new InvalidOperationException("invalid window evidence bounds");
        _changed = 0;
        foreach (Point p in _points)
        {
            int before;
            int pixel = frame.GetPixel(p.X, p.Y).ToArgb();
            if (!_prior.TryGetValue(p, out before)) _prior.Add(p, pixel);
            else if (pixel != before) _changed++;
        }
    }

    public string Status(bool anyChange)
    {
        if (_changed != 0) return "CHANGED near path (" + _changed + " pixels)";
        return anyChange ? "CHANGED elsewhere only" : "UNCHANGED";
    }
}
}
