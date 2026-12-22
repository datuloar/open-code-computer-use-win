namespace OpenCodeCu
{
public sealed class StrokePath
{
    private readonly Point[] _points;
    private readonly int[] _ends;
    public readonly int Length;
    private readonly Rectangle _box;
    public readonly string Binding;

    public StrokePath(List<Point> points)
    {
        if (points.Count < 2 || points.Count > 32) throw new ArgumentException("expected 2-32 points");
        _points = points.ToArray();
        Rectangle box = new Rectangle(_points[0], Size.Empty);
        foreach (Point point in points) box = Rectangle.Union(box, new Rectangle(point, Size.Empty));
        _box = box;
        _ends = new int[_points.Length];
        StringBuilder binding = new StringBuilder();
        for (int i = 0; i < _points.Length; i++)
        {
            Point p = _points[i];
            binding.Append(p.X).Append(',').Append(p.Y).Append('/');
            if (i == 0) continue;
            Point prev = _points[i - 1];
            int length = Math.Max(Math.Abs(p.X - prev.X), Math.Abs(p.Y - prev.Y));
            if (length == 0) throw new ArgumentException("consecutive points must differ");
            Length += length;
            _ends[i] = Length;
        }
        if (Length > 8192) throw new ArgumentException("split the touch stroke into shorter paths");
        Binding = binding.ToString();
    }

    public bool Separate(StrokePath other)
    {
        return _box.Right + 12 <= other._box.Left || other._box.Right + 12 <= _box.Left ||
            _box.Bottom + 12 <= other._box.Top || other._box.Bottom + 12 <= _box.Top;
    }

    public void AddTimes(SortedSet<double> times)
    {
        foreach (int end in _ends) times.Add((double)end / Length);
    }

    public Point At(double time)
    {
        if (!(time >= 0 && time <= 1)) throw new ArgumentOutOfRangeException("time");
        double position = time * Length;
        int i = 1;
        while (i < _ends.Length - 1 && position > _ends[i]) i++;
        Point start = _points[i - 1], end = _points[i];
        double t = (position - _ends[i - 1]) / (_ends[i] - _ends[i - 1]);
        return new Point(start.X + (int)Math.Round((end.X - start.X) * t),
            start.Y + (int)Math.Round((end.Y - start.Y) * t));
    }
}
}
