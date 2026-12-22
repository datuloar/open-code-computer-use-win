namespace OpenCodeCu
{

public static class Theme
{
    public const int TickMs = 30;
    public const int GuideMs = 2100;
    public const int GuideMargin = 5;
    public const int GuideStroke = 2;
    public const int GuideFont = 10;
    public const int GuidePadding = 7;

    public static readonly string AppName = "OpenCode";
    public static readonly int PanelAlpha = 255;
    public static readonly double PanelRadius = 6;
    public static readonly Color Ink = Color.FromArgb(238, 238, 238);
    public static readonly Color InkDim = Color.FromArgb(170, 170, 170);
    public static readonly Color Accent = Color.FromArgb(250, 178, 131);
    public static readonly Color FirstAgent = CursorColor("OPENCODE_CU_CURSOR_COLOR", Accent);
    public static readonly Color SecondAgent = CursorColor("OPENCODE_CU_SECOND_CURSOR_COLOR", Color.FromArgb(142, 204, 255));
    public const string AgentLabels = "ABCDEF";
    private static readonly Color[] AgentColors = new Color[] {
        FirstAgent, SecondAgent, Color.FromArgb(129, 230, 182), Color.FromArgb(202, 166, 255),
        Color.FromArgb(255, 147, 168), Color.FromArgb(244, 221, 110)
    };

    public static string WorkerLabel { get; private set; }
    private static Color? _workerColor;
    public const int WorkspacePadding = 8;
    public const int WorkerBadgeWidth = 144;
    public const int WorkerLabelPadding = 12;
    public const double AreaArrowScale = 1.24;
    public const int AreaBadgeOffset = 19;
    public const int AreaBadgeHeight = 23;
    public const int AreaTrailWidth = 4;
    public const int AreaTrailAlpha = 184;

    public static bool AnimationsEnabled()
    {
        int enabled;
        return Native.ReadSystemFlag(0x1042, 0, out enabled, 0) && enabled != 0;
    }

    public static void SetWorkerStyle(string label, string color)
    {
        if (!string.IsNullOrEmpty(label) && !System.Text.RegularExpressions.Regex.IsMatch(label, @"\A[\p{L}\p{N}][\p{L}\p{N} _.\-]{0,11}\z"))
            throw new ArgumentException("invalid agent label");
        if (!string.IsNullOrEmpty(color))
        {
            if (!System.Text.RegularExpressions.Regex.IsMatch(color, @"\A#[a-fA-F0-9]{6}\z"))
                throw new ArgumentException("expected #RRGGBB");
            _workerColor = ColorTranslator.FromHtml(color);
        }
        WorkerLabel = label;
    }

    public static Color AgentColor(string name)
    {
        return _workerColor ?? AgentColors[AgentLabels.IndexOf(name, StringComparison.Ordinal)];
    }

    public static string BadgeTitle(string agent)
    {
        return string.IsNullOrEmpty(WorkerLabel) ? "Agent " + agent : agent + " " + WorkerLabel;
    }
    public const int PreviewWidth = 388;
    public const int PreviewHeight = 208;
    public const int PreviewHeader = 36;
    public const int PreviewMargin = 18;
    public const int PreviewDuration = 3400;
    public const int PreviewFade = 320;
    public const int PreviewPulse = 720;
    public const int PreviewRadius = 11;
    public const int PreviewInset = 7;
    public const int CursorBadgeWidth = 63;
    public const int CursorBadgeHeight = 23;
    public const int CursorBadgeOffset = 18;
    public const int DesktopBadgeOffset = 28;
    public const int GlideMinMs = 180;
    public const int GlideMaxMs = 520;
    public const int CursorBadgeRadius = 7;
    public const int WindowTile = 245;
    public const int WindowTileMin = 180;
    public const int TouchHoldMs = 820;
    public const int WindowGlideTicks = 7;
    public const int TeamHeight = 48;
    public const int TeamWidth = 848;
    public const int TeamCell = 99;
    public const int TeamCaption = 104;
    public const int TeamHint = 126;
    public const int TeamInset = 10;
    public const int TeamRadius = 13;
    public static readonly PointF[] AgentPointer = new PointF[] {
        new PointF(-6, -8), new PointF(7, 1), new PointF(1, 2), new PointF(-3, 7)
    };
    public static readonly Color Warn = Color.FromArgb(245, 167, 66);
    public static readonly Color PanelTop = Color.FromArgb(20, 20, 20);
    public static readonly Color PanelBottom = PanelTop;
    public static readonly Color FrameCore = Accent;
    public static readonly Color Hairline = Color.FromArgb(72, 72, 72);
    public static readonly Color Shadow = Color.FromArgb(0, 0, 0);

    private static readonly string[] Preferred = new string[] { "Cascadia Mono", "Consolas" };
    private static readonly string[] PreferredStrong = new string[0];

    private static readonly float ScaleFactor;
    private static readonly string Family;
    private static readonly string StrongFamily;

    static Theme()
    {
        float dpi = Native.SystemDpi();
        float scale = (dpi <= 0 ? 1f : dpi / 96f) * RequestedScale();
        if (scale < 0.75f) scale = 0.75f;
        if (scale > 4f) scale = 4f;
        ScaleFactor = scale;
        Family = PickFamily(Preferred, null);
        StrongFamily = PickFamily(PreferredStrong, "");
    }

    private static float RequestedScale()
    {
        try
        {
            string raw = Environment.GetEnvironmentVariable("OPENCODE_CU_UI_SCALE");
            if (string.IsNullOrEmpty(raw)) return 1f;
            float parsed;
            if (float.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out parsed) && parsed > 0)
            {
                return parsed;
            }
        }
        catch
        {
        }
        return 1f;
    }

    private static Color CursorColor(string name, Color fallback)
    {
        string value = Environment.GetEnvironmentVariable(name);
        if (value == null || !System.Text.RegularExpressions.Regex.IsMatch(value, @"\A#[a-fA-F0-9]{6}\z")) return fallback;
        return Color.FromArgb(255, Color.FromArgb(int.Parse(value.Substring(1), NumberStyles.HexNumber)));
    }

    public static int Px(double dip)
    {
        return (int)Math.Round(dip * ScaleFactor);
    }

    public static float Pxf(double dip)
    {
        return (float)(dip * ScaleFactor);
    }

    public static Font Ui(double points, FontStyle style)
    {
        return new Font(Family, (float)(points * ScaleFactor), style, GraphicsUnit.Point);
    }

    public static Font Strong(double points)
    {
        if (StrongFamily.Length == 0) return Ui(points, FontStyle.Bold);
        return new Font(StrongFamily, (float)(points * ScaleFactor), FontStyle.Regular, GraphicsUnit.Point);
    }

    public static Bitmap Canvas(int width, int height)
    {
        Bitmap bitmap = new Bitmap(Math.Max(1, width), Math.Max(1, height), PixelFormat.Format32bppPArgb);
        bitmap.SetResolution(96f, 96f);
        return bitmap;
    }

    public static Graphics Surface(Bitmap bitmap)
    {
        Graphics graphics = Graphics.FromImage(bitmap);
        graphics.SmoothingMode = SmoothingMode.AntiAlias;
        graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
        graphics.CompositingQuality = CompositingQuality.HighQuality;
        graphics.Clear(Color.Transparent);
        return graphics;
    }

    public static Color Fade(Color color, double amount)
    {
        int alpha = (int)Math.Round(color.A * Clamp(amount, 0, 1));
        return Color.FromArgb(Math.Max(0, Math.Min(255, alpha)), color.R, color.G, color.B);
    }

    public static Color Alpha(Color color, int alpha)
    {
        return Color.FromArgb(Math.Max(0, Math.Min(255, alpha)), color.R, color.G, color.B);
    }

    public static double Clamp(double value, double low, double high)
    {
        if (value < low) return low;
        if (value > high) return high;
        return value;
    }

    public static double Smooth(double t)
    {
        double clamped = Clamp(t, 0, 1);
        return clamped * clamped * (3 - 2 * clamped);
    }

    private static double Linear(byte channel)
    {
        double n = channel / 255.0;
        return n <= 0.04045 ? n / 12.92 : Math.Pow((n + 0.055) / 1.055, 2.4);
    }

    public static Font BadgeFont(bool compact)
    {
        if (!compact) return Strong(9);
        return new Font("Segoe UI", 10f * ScaleFactor, FontStyle.Bold, GraphicsUnit.Point);
    }

    public static void AgentBadge(Graphics g, string agent, Color accent, RectangleF tag, bool compact = false)
    {
        using (GraphicsPath badge = Theme.Pill(tag, Theme.Pxf(Theme.CursorBadgeRadius)))
        using (SolidBrush fill = new SolidBrush(accent))
        using (Pen border = new Pen(Theme.PanelTop, Theme.Pxf(1.3)))
        using (Font font = BadgeFont(compact))
        using (StringFormat format = new StringFormat())
        {
            g.FillPath(fill, badge);
            g.DrawPath(border, badge);
            format.Alignment = format.LineAlignment = StringAlignment.Center;
            double luminance = 0.2126 * Linear(accent.R) + 0.7152 * Linear(accent.G) + 0.0722 * Linear(accent.B);
            format.Trimming = StringTrimming.EllipsisCharacter;
            format.FormatFlags = StringFormatFlags.NoWrap;
            CompositingQuality quality = g.CompositingQuality;
            if (compact) g.CompositingQuality = CompositingQuality.AssumeLinear;
            g.DrawString(BadgeTitle(agent), font, luminance < 0.179 ? Brushes.White : Brushes.Black, tag, format);
            g.CompositingQuality = quality;
        }
    }

    public static GraphicsPath Pill(RectangleF bounds, float radius)
    {
        float limit = Math.Min(bounds.Width, bounds.Height) / 2f;
        float corner = Math.Min(radius, limit);
        float diameter = corner * 2f;
        GraphicsPath path = new GraphicsPath();
        if (diameter <= 0)
        {
            path.AddRectangle(bounds);
            return path;
        }
        path.AddArc(bounds.Left, bounds.Top, diameter, diameter, 180, 90);
        path.AddArc(bounds.Right - diameter, bounds.Top, diameter, diameter, 270, 90);
        path.AddArc(bounds.Right - diameter, bounds.Bottom - diameter, diameter, diameter, 0, 90);
        path.AddArc(bounds.Left, bounds.Bottom - diameter, diameter, diameter, 90, 90);
        path.CloseFigure();
        return path;
    }

    private static string PickFamily(string[] wanted, string fallback)
    {
        FontFamily[] installed = FontFamily.Families;
        for (int index = 0; index < wanted.Length; index++)
        {
            for (int family = 0; family < installed.Length; family++)
            {
                if (string.Equals(installed[family].Name, wanted[index], StringComparison.OrdinalIgnoreCase))
                {
                    return wanted[index];
                }
            }
        }
        return fallback ?? FontFamily.GenericSansSerif.Name;
    }
}
}
