namespace OpenCodeCu
{
public static class Guide
{
    public static void Show(UiTree.Node node, string reference)
    {
        Exception failure = null;
        System.Threading.Thread thread = new System.Threading.Thread(delegate()
        {
            try { Present(node, reference); }
            catch (Exception error) { failure = error; }
        });
        thread.SetApartmentState(System.Threading.ApartmentState.STA);
        thread.IsBackground = true;
        thread.Start();
        thread.Join();
        if (failure != null) throw new InvalidOperationException(failure.Message, failure);
    }

    private static void Present(UiTree.Node node, string reference)
    {
        Rectangle screen = Screen.PrimaryScreen.Bounds;
        int margin = Theme.Px(Theme.GuideMargin);
        int stroke = Math.Max(1, Theme.Px(Theme.GuideStroke));
        int padding = Theme.Px(Theme.GuidePadding);
        Rectangle target = Rectangle.Intersect(screen, new Rectangle(node.Left, node.Top, node.Width, node.Height));
        if (target.IsEmpty) throw new InvalidOperationException("target is outside the visible screen");
        target.Inflate(margin, margin);
        target = Rectangle.Intersect(screen, target);
        string label = Theme.AppName + "  " + (string.IsNullOrEmpty(reference) ? "" : "#" + reference.Split('-')[0] + "  ") + node.Role;
        using (Font font = Theme.Ui(Theme.GuideFont, FontStyle.Bold))
        {
            Size size = TextRenderer.MeasureText(label, font);
            int width = Math.Min(screen.Width, size.Width + padding * 2);
            int height = size.Height + padding;
            int top = target.Top - height;
            if (top < screen.Top) top = Math.Min(target.Bottom, screen.Bottom - height);
            Rectangle caption = new Rectangle(Math.Min(target.Left, screen.Right - width), top, width, height);
            Rectangle bounds = Rectangle.Union(target, caption);
            target.Offset(-bounds.Left, -bounds.Top);
            caption.Offset(-bounds.Left, -bounds.Top);
            using (LayeredWindow guide = new LayeredWindow(bounds))
            using (Bitmap bitmap = Theme.Canvas(bounds.Width, bounds.Height))
            {
                using (Graphics graphics = Graphics.FromImage(bitmap))
                using (Pen edge = new Pen(Theme.PanelTop, stroke * 2))
                using (Pen outline = new Pen(Theme.Accent, stroke))
                using (Brush background = new SolidBrush(Theme.PanelTop))
                using (Brush ink = new SolidBrush(Theme.Accent))
                using (StringFormat format = new StringFormat())
                {
                    target.Inflate(-stroke, -stroke);
                    graphics.DrawRectangle(edge, target);
                    graphics.DrawRectangle(outline, target);
                    graphics.FillRectangle(background, caption);
                    graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                    format.Alignment = StringAlignment.Center;
                    format.LineAlignment = StringAlignment.Center;
                    format.FormatFlags = StringFormatFlags.NoWrap;
                    graphics.DrawString(label, font, ink, caption, format);
                }
                guide.AccessibleName = label;
                IntPtr foreground = Native.GetForegroundWindow();
                if (!Native.SetWindowPos(guide.Handle, new IntPtr(-1), bounds.Left, bounds.Top, bounds.Width, bounds.Height,
                    Native.SWP_NOACTIVATE | Native.SWP_SHOWWINDOW))
                    throw new InvalidOperationException("Windows could not show the guide");
                guide.Present(bitmap, Theme.PanelAlpha);
                Stopwatch timer = Stopwatch.StartNew();
                while (timer.ElapsedMilliseconds < Theme.GuideMs && foreground == Native.GetForegroundWindow())
                {
                    Application.DoEvents();
                    System.Threading.Thread.Sleep(Theme.TickMs);
                }
                if (foreground != Native.GetForegroundWindow())
                    throw new InvalidOperationException(Native.GetForegroundWindow() == guide.Handle
                        ? "Windows activated the guide unexpectedly"
                        : "the active window changed during guidance; inspect the window again");
            }
        }
    }
}
}
