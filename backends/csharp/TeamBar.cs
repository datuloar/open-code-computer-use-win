namespace OpenCodeCu
{
public sealed class TeamBar : LayeredWindow
{
    private readonly Bitmap _canvas;
    private PanelState[] _drawn;

    public TeamBar(Rectangle screen)
        : base(Frame(screen))
    {
        _canvas = Theme.Canvas(Width, Height);
        AccessibleRole = AccessibleRole.StaticText;
    }

    private static Rectangle Frame(Rectangle screen)
    {
        int width = Math.Min(Theme.Px(Theme.TeamWidth), screen.Width);
        return new Rectangle(screen.Left + (screen.Width - width) / 2, screen.Top + Theme.Px(4), width,
            Theme.Px(Theme.TeamHeight + Theme.TeamInset * 2));
    }

    public void Update(PanelState[] states)
    {
        bool changed = _drawn == null || _drawn.Length != states.Length;
        for (int i = 0; !changed && i < states.Length; i++) changed = !states[i].SameAs(_drawn[i]);
        if (!changed && Visible) return;
        _drawn = Array.ConvertAll(states, s => s.Copy());
        AccessibleName = Theme.AppName + ". " + string.Join(". ", Array.ConvertAll(states,
            s => s.Agent + " " + s.Background + " " + Status(s))) + ". Press Escape to stop all.";
        Render(_canvas, states);
        if (!Visible) Show();
        Present(_canvas, 255);
    }

    private static string Status(PanelState state)
    {
        if (state.Announcing) return Math.Max(1, state.SecondsLeft) + "s";
        bool last = state.Action.StartsWith("done-");
        string action = last ? state.Action.Substring(5) : state.Action;
        switch (action)
        {
            case "opening":
            case "navigate": return last ? "loaded" : "loading";
            case "tree":
            case "inspect": return last ? "last read" : "reading";
            case "invoke":
            case "click": return last ? "clicked" : "clicking";
            case "drag": return last ? "dragged" : "dragging";
            case "capture": return last ? "captured" : "capturing";
            case "scroll": return last ? "scrolled" : "scrolling";
            case "append":
            case "set": return last ? "edited" : "editing";
            case "ready": return "ready";
            case "check": return "error";
            default: return last ? "last " + action : action;
        }
    }

    public static void Render(Bitmap canvas, PanelState[] states)
    {
        float pad = Theme.Pxf(Theme.TeamInset);
        float room = canvas.Width - pad * 2;
        float hint = Theme.Pxf(Theme.TeamHint);
        float caption = Theme.Pxf(Theme.TeamCaption);
        float cell = Theme.Pxf(Theme.TeamCell);
        if (room < caption + hint + cell * states.Length) caption = 0;
        if (room < hint + Theme.Pxf(72) * states.Length) hint = Theme.Pxf(86);
        cell = Math.Min(cell, (room - caption - hint) / states.Length);
        if (cell < Theme.Pxf(38)) throw new InvalidOperationException("display too narrow for visible browser countdowns");
        float width = caption + hint + cell * states.Length;
        RectangleF bounds = new RectangleF((canvas.Width - width) / 2, pad, width, Theme.Pxf(Theme.TeamHeight));
        float center = bounds.Top + bounds.Height / 2;
        using (Graphics g = Theme.Surface(canvas))
        using (Font title = Theme.Strong(10))
        using (Font text = Theme.Ui(9, FontStyle.Regular))
        using (SolidBrush ink = new SolidBrush(Theme.Ink))
        using (SolidBrush dim = new SolidBrush(Theme.InkDim))
        using (SolidBrush dark = new SolidBrush(Theme.PanelTop))
        using (SolidBrush warning = new SolidBrush(Theme.Warn))
        using (Pen hair = new Pen(Theme.Hairline, Theme.Pxf(1)))
        using (StringFormat format = new StringFormat(StringFormat.GenericTypographic))
        {
            format.FormatFlags |= StringFormatFlags.NoWrap;
            format.Alignment = format.LineAlignment = StringAlignment.Center;
            for (int i = 4; i > 0; i--)
            {
                RectangleF shadow = bounds;
                shadow.Y += Theme.Pxf(2);
                shadow.Inflate(Theme.Pxf(i * 1.5), Theme.Pxf(i * 1.5));
                using (GraphicsPath path = Theme.Pill(shadow, Theme.Pxf(Theme.TeamRadius + i)))
                using (SolidBrush shade = new SolidBrush(Theme.Alpha(Theme.Shadow, 16))) g.FillPath(shade, path);
            }
            using (GraphicsPath path = Theme.Pill(bounds, Theme.Pxf(Theme.TeamRadius)))
            {
                g.FillPath(dark, path);
                g.DrawPath(hair, path);
            }
            float x = bounds.Left;
            if (caption > 0)
            {
                g.DrawString(Theme.AppName, title, ink, x + caption / 2, center, format);
                x += caption;
            }
            foreach (PanelState state in states)
            {
                if (x > bounds.Left) g.DrawLine(hair, x, bounds.Top + pad, x, bounds.Bottom - pad);
                bool full = cell >= Theme.Pxf(92);
                bool compact = cell < Theme.Pxf(68);
                Color color = Theme.AgentColor(state.Agent);
                float mid = x + cell / 2;
                float label = mid + (compact ? 0 : Theme.Pxf(9));
                if (!compact)
                {
                    PointF[] points = Array.ConvertAll(Theme.AgentPointer, p =>
                        new PointF(x + Theme.Pxf(16 + p.X), center + Theme.Pxf(p.Y)));
                    using (SolidBrush pointer = new SolidBrush(color)) g.FillPolygon(pointer, points);
                }
                string action = Status(state);
                bool last = state.Action.StartsWith("done-");
                bool check = state.Action == "check";
                bool busy = !state.Announcing && !last && !check && state.Action != "ready";
                if (!state.Announcing && g.MeasureString(action, text, PointF.Empty, format).Width > cell - Theme.Pxf(compact ? 5 : 25))
                    action = check ? "!" : busy ? "busy" : cell >= Theme.Pxf(42) ? "ready" : "idle";
                using (SolidBrush accent = new SolidBrush(color))
                {
                    g.DrawString(state.Agent + (full ? " " + state.Background : ""), title,
                        compact && color.GetBrightness() >= .5 ? accent : ink, label, center - Theme.Pxf(9), format);
                    g.DrawString(action, text, state.Announcing || check ? warning : busy ? ink : dim,
                        label, center + Theme.Pxf(8), format);
                }
                if (state.Announcing)
                    g.FillRectangle(warning, x + pad, bounds.Bottom - Theme.Pxf(3), (float)((cell - 2 * pad) * state.Remaining), Theme.Pxf(2));
                x += cell;
            }
            g.DrawLine(hair, x, bounds.Top + pad, x, bounds.Bottom - pad);
            if (hint >= Theme.Pxf(Theme.TeamHint))
            {
                RectangleF chip = new RectangleF(x + pad, center - pad, Theme.Pxf(36), 2 * pad);
                using (GraphicsPath key = Theme.Pill(chip, Theme.Pxf(5))) g.DrawPath(hair, key);
                g.DrawString("ESC", text, ink, chip.X + chip.Width / 2, center, format);
                g.DrawString("stop all", text, ink, x + Theme.Pxf(85), center, format);
            }
            else g.DrawString("ESC stop", text, ink, x + hint / 2, center, format);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && _canvas != null) _canvas.Dispose();
        base.Dispose(disposing);
    }
}
}
