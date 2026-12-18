namespace OpenCodeCu
{
public sealed class BrowserPreview : IDisposable
{
    private static readonly string[] Actions = { "Click", "Drag", "Invoke", "Toggle", "Select", "Set", "Append" };
    private readonly string _agent;
    private readonly string _browser;
    private readonly PreviewChannel _channel;
    private readonly Stopwatch _age = new Stopwatch();
    private readonly Color _accent;
    private static readonly BrowserPreview[] Corners = new BrowserPreview[2];
    private readonly int _corner;
    private LayeredWindow _window;
    private Bitmap _base;
    private Bitmap _canvas;
    private PointF _point;
    private PointF _end;
    private RectangleF _box;
    private RectangleF _viewport;
    private int _action;
    private bool _resting;

    public BrowserPreview(string agent, string target)
    {
        _agent = agent;
        _browser = target.StartsWith("edge:") ? "Edge" : "Chrome";
        _accent = Theme.AgentColor(agent);
        _corner = Theme.AgentLabels.IndexOf(agent, StringComparison.Ordinal) % 2;
        try { _channel = new PreviewChannel(target); }
        catch (System.IO.IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private Rectangle Bounds()
    {
        Rectangle area = Screen.PrimaryScreen.WorkingArea;
        int margin = Theme.Px(Theme.PreviewMargin);
        int width = Math.Min(Theme.Px(Theme.PreviewWidth), area.Width / 2 - margin * 2);
        int height = Math.Min(Theme.Px(Theme.PreviewHeight), area.Height / 2 - margin);
        int x = _corner == 0 ? area.Left + margin : area.Right - margin - width;
        return new Rectangle(x, area.Bottom - height - margin, width, height);
    }

    public void Update()
    {
        if (_channel == null) return;
        byte[] packet = _channel.Take();
        bool shown = false;
        try
        {
            if (packet != null)
            {
                if (StateFiles.StopRequested() || System.IO.File.Exists(StateFiles.HumanStop)) return;
                if (!Prepare(packet)) return;
                if (Corners[_corner] != null) Corners[_corner].Clear();
                Corners[_corner] = this;
                _age.Restart();
                _resting = false;
            }
            if (!_age.IsRunning) return;
            int ms = (int)_age.ElapsedMilliseconds;
            if (ms >= Theme.PreviewDuration) { Clear(); return; }
            if (_resting && ms < Theme.PreviewDuration - Theme.PreviewFade) return;
            Paint(ms);
            _resting = ms >= Theme.PreviewPulse;
            if (!_window.Visible) _window.Show();
            int alpha = (int)(255 * Theme.Smooth((Theme.PreviewDuration - ms) / (double)Theme.PreviewFade));
            _window.Present(_canvas, alpha);
            shown = true;
        }
        catch (Exception) { Clear(); }
        finally { if (packet != null) _channel.Confirm(packet, shown); }
    }

    private bool Prepare(byte[] packet)
    {
        int[] values = new int[9];
        Buffer.BlockCopy(packet, 0, values, 0, 36);
        if (values[0] < 0 || values[0] >= Actions.Length) return false;
        for (int i = 1; i < 9; i++)
            if (values[i] < 0 || values[i] > (i % 2 == 1 ? 1280 : 800)) return false;
        Rectangle bounds = Bounds();
        int inset = Theme.Px(Theme.PreviewInset);
        int header = Theme.Px(Theme.PreviewHeader);
        if (bounds.Width < Theme.Px(250) || bounds.Height < header + inset * 4) return false;
        Clear();
        _action = values[0];
        _canvas = Theme.Canvas(bounds.Width, bounds.Height);
        _base = Theme.Canvas(bounds.Width, bounds.Height);
        _viewport = new RectangleF(inset, header, bounds.Width - inset * 2, bounds.Height - header - inset);
        _window = new LayeredWindow(bounds);
        _window.AccessibleName = "Agent " + _agent + " " + _browser + " " + Actions[_action];
        double w = Math.Max(Theme.PreviewWidth, Math.Abs(values[3] - values[1]) + 100);
        double h = Math.Max(Theme.PreviewHeight - Theme.PreviewHeader, Math.Abs(values[4] - values[2]) + 80);
        float scale = (float)Math.Min(_viewport.Width / w, _viewport.Height / h);
        float left = (float)Theme.Clamp((values[1] + values[3]) / 2.0 - _viewport.Width / (2 * scale), 0, Math.Max(0, 1280 - _viewport.Width / scale));
        float top = (float)Theme.Clamp((values[2] + values[4]) / 2.0 - _viewport.Height / (2 * scale), 0, Math.Max(0, 800 - _viewport.Height / scale));
        Func<int, PointF> point = i => new PointF(_viewport.X + (values[i] - left) * scale, _viewport.Y + (values[i + 1] - top) * scale);
        _point = point(1);
        _end = point(3);
        _box = RectangleF.FromLTRB(point(5).X, point(5).Y, point(7).X, point(7).Y);
        using (System.IO.MemoryStream stream = new System.IO.MemoryStream(packet, 36, packet.Length - 36, false))
        using (Image page = Image.FromStream(stream, false, true))
        using (Graphics g = Theme.Surface(_base))
        {
            if (page.Width != 1280 || page.Height != 800) { Clear(); return false; }
            using (GraphicsPath path = Theme.Pill(new RectangleF(1, 1, bounds.Width - 2, bounds.Height - 2), Theme.Pxf(Theme.PreviewRadius)))
            using (SolidBrush background = new SolidBrush(Theme.PanelTop))
            using (Pen outline = new Pen(Theme.Hairline, Theme.Pxf(1)))
            {
                g.FillPath(background, path);
                g.DrawPath(outline, path);
            }
            using (Font font = Theme.Strong(10))
            using (SolidBrush ink = new SolidBrush(Theme.Ink))
            using (SolidBrush accent = new SolidBrush(_accent))
            using (StringFormat format = new StringFormat())
            {
                format.LineAlignment = StringAlignment.Center;
                float pad = Theme.Pxf(15);
                float dot = Theme.Pxf(8);
                g.FillEllipse(accent, pad, (header - dot) / 2, dot, dot);
                g.DrawString(_agent + "  " + _browser, font, ink, new RectangleF(pad * 2, 0, bounds.Width / 2, header), format);
                format.Alignment = StringAlignment.Far;
                string detail = Actions[_action];
                if (_action < 2 && bounds.Width >= Theme.Px(300)) detail += "  " + values[3] + ", " + values[4];
                g.DrawString(detail, font, ink, new RectangleF(bounds.Width / 2, 0, bounds.Width / 2 - pad, header), format);
            }
            using (GraphicsPath clip = Theme.Pill(_viewport, Theme.Pxf(Theme.PanelRadius)))
            {
                g.SetClip(clip);
                g.DrawImage(page, new RectangleF(_viewport.X - left * scale, _viewport.Y - top * scale, 1280 * scale, 800 * scale));
            }
        }
        return true;
    }

    private void Paint(int ms)
    {
        using (Graphics g = Theme.Surface(_canvas))
        {
            g.DrawImageUnscaled(_base, 0, 0);
            using (GraphicsPath clip = Theme.Pill(_viewport, Theme.Pxf(Theme.PanelRadius))) g.SetClip(clip);
            double progress = Theme.Smooth((double)ms / Theme.PreviewPulse);
            if (_action >= 2)
            {
                RectangleF box = _box;
                box.Inflate(Theme.Pxf(2), Theme.Pxf(2));
                using (GraphicsPath field = Theme.Pill(box, Theme.Pxf(Theme.PanelRadius)))
                using (Pen border = new Pen(Theme.Alpha(Theme.PanelTop, 200), Theme.Pxf(5)))
                using (Pen highlight = new Pen(_accent, Theme.Pxf(2.5)))
                {
                    g.DrawPath(border, field);
                    g.DrawPath(highlight, field);
                }
            }
            if (_action >= 4) return;
            if (_action == 1)
            {
                using (Pen line = new Pen(_accent, Theme.Pxf(2)))
                {
                    line.DashStyle = DashStyle.Dash;
                    g.DrawLine(line, _point, _end);
                }
            }
            float x = _end.X;
            float y = _end.Y;
            if (progress < 1)
            {
                float radius = Theme.Pxf(8 + progress * 26);
                using (Pen pulse = new Pen(Theme.Alpha(_accent, (int)(225 * (1 - progress))), Theme.Pxf(3)))
                    g.DrawEllipse(pulse, x - radius, y - radius, 2 * radius, 2 * radius);
            }
            float offset = Theme.Pxf(Theme.CursorBadgeOffset);
            float bw = Theme.Pxf(Theme.CursorBadgeWidth);
            float bh = Theme.Pxf(Theme.CursorBadgeHeight);
            float sx = _viewport.Right - x < bw + offset * 2 ? -1 : 1;
            float sy = _viewport.Bottom - y < bh + offset * 2 ? -1 : 1;
            PointF[] points = Array.ConvertAll(Theme.AgentPointer, p =>
                new PointF(x + sx * Theme.Pxf((p.X + 6) * 1.5), y + sy * Theme.Pxf((p.Y + 8) * 1.5)));
            using (Pen outer = new Pen(Theme.PanelTop, Theme.Pxf(4)))
            using (Pen inner = new Pen(Color.White, Theme.Pxf(2)))
            using (SolidBrush fill = new SolidBrush(_accent))
            {
                outer.LineJoin = inner.LineJoin = LineJoin.Round;
                g.DrawPolygon(outer, points);
                g.DrawPolygon(inner, points);
                g.FillPolygon(fill, points);
            }
            RectangleF tag = new RectangleF(x + (sx > 0 ? offset : -offset - bw), y + (sy > 0 ? offset : -offset - bh), bw, bh);
            using (GraphicsPath badge = Theme.Pill(tag, Theme.Pxf(Theme.CursorBadgeRadius)))
            using (SolidBrush fill = new SolidBrush(_accent))
            using (Pen border = new Pen(Theme.PanelTop, Theme.Pxf(1.3)))
            using (Font font = Theme.Strong(9))
            using (StringFormat format = new StringFormat())
            {
                g.FillPath(fill, badge);
                g.DrawPath(border, badge);
                format.Alignment = format.LineAlignment = StringAlignment.Center;
                double luminance = (0.299 * _accent.R + 0.587 * _accent.G + 0.114 * _accent.B);
                g.DrawString("Agent " + _agent, font, luminance < 136 ? Brushes.White : Brushes.Black, tag, format);
            }
        }
    }

    private void Clear()
    {
        if (Corners[_corner] == this) Corners[_corner] = null;
        _age.Reset();
        if (_window != null) { _window.Dispose(); _window = null; }
        if (_base != null) { _base.Dispose(); _base = null; }
        if (_canvas != null) { _canvas.Dispose(); _canvas = null; }
    }

    public void Dispose()
    {
        if (_channel != null) _channel.Dispose();
        Clear();
    }
}
}
