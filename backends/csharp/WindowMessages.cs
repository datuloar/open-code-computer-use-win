namespace OpenCodeCu
{
public static class WindowMessages
{
    private static void Send(BackgroundWindow window, IntPtr child, uint message, int key, int data, ref bool pressed, bool releasing = false)
    {
        if (!releasing) window.Ready();
        window.CheckChild(child);
        IntPtr result;
        if (!releasing) pressed = true;
        if (Native.SendMessageTimeout(child, message, new IntPtr(key), new IntPtr(data),
            Native.SMTO_ABORTIFHUNG | 0x20, 800, out result) == IntPtr.Zero)
            throw new InvalidOperationException("window message was not acknowledged; inspect before retrying");
    }

    public static Action Activate(BackgroundWindow window, UiTree.Node node, Action pattern)
    {
        IntPtr child = UiTree.Handle(node.Element);
        if (child == IntPtr.Zero) return pattern;
        window.CheckChild(child);
        StringBuilder name = new StringBuilder(256);
        Native.GetClassName(child, name, name.Capacity);
        string type = name.ToString();
        return type.StartsWith("WindowsForms10.BUTTON.", StringComparison.OrdinalIgnoreCase) ||
            type.Equals("Button", StringComparison.OrdinalIgnoreCase) ? Key(window, node, "Space") : pattern;
    }

    public static Action Key(BackgroundWindow window, UiTree.Node node, string key)
    {
        IntPtr child = UiTree.Handle(node.Element);
        window.CheckChild(child);
        int code;
        switch (key)
        {
            case "Enter": code = 13; break;
            case "Tab": code = 9; break;
            case "Space": code = 32; break;
            case "Escape": code = 27; break;
            case "PageUp": code = 33; break;
            case "PageDown": code = 34; break;
            case "End": code = 35; break;
            case "Home": code = 36; break;
            case "Left": code = 37; break;
            case "Up": code = 38; break;
            case "Right": code = 39; break;
            case "Down": code = 40; break;
            default: throw new ArgumentException("only single navigation keys are supported");
        }
        int data = 1 | ((int)Native.MapVirtualKey((uint)code, 0) << 16);
        if (code >= 33) data |= 1 << 24;
        return delegate
        {
            bool pressed = false;
            try { Send(window, child, 0x100, code, data, ref pressed); }
            finally { if (pressed) Send(window, child, 0x101, code, data | unchecked((int)0xc0000000), ref pressed, true); }
        };
    }

    private static POINT Local(IntPtr handle, Rectangle bounds, int x, int y)
    {
        if (x < 0 || y < 0 || x >= bounds.Width || y >= bounds.Height)
            throw new ArgumentException("point outside the captured window");
        POINT point = new POINT { X = bounds.Left + x, Y = bounds.Top + y };
        InputInjector.ValidatePoint(point.X, point.Y);
        RECT client;
        if (!Native.ScreenToClient(handle, ref point) || !Native.GetClientRect(handle, out client) ||
            point.X < 0 || point.Y < 0 || point.X >= client.Right || point.Y >= client.Bottom ||
            point.X > 32767 || point.Y > 32767)
            throw new ArgumentException("point outside the target client area");
        return point;
    }

    internal static IntPtr Child(BackgroundWindow window, Rectangle bounds, int x, int y)
    {
        IntPtr handle = window.Handle;
        for (int level = 0; level < 32; level++)
        {
            POINT point = Local(handle, bounds, x, y);
            IntPtr hit = Native.ChildWindowFromPointEx(handle, point, 1);
            window.CheckChild(hit);
            if (!Native.IsWindowEnabled(hit)) throw new InvalidOperationException("disabled background control");
            if (hit == handle) return hit;
            handle = hit;
        }
        throw new InvalidOperationException("cannot identify the destination control");
    }

    internal static void CheckPointerControl(IntPtr child)
    {
        StringBuilder name = new StringBuilder(256);
        if (Native.GetClassName(child, name, name.Capacity) == 0) throw new InvalidOperationException("unknown native control");
        string type = name.ToString().ToLowerInvariant();
        if (type.StartsWith("windowsforms10.")) type = type.Substring(15).Split('.')[0];
        if (type == "button" || type == "edit" || type.StartsWith("richedit") || type == "combobox" ||
            type == "listbox" || type == "syslistview32" || type == "systreeview32" || type == "sysheader32")
            throw new InvalidOperationException("this control may take focus on pointer input; use its numbered ref");
    }

    public static string Pointer(BackgroundWindow window, string action, string frame, int x, int y, int endX, int endY,
        bool prepare, string expected, string path)
    {
        window.Validate(true);
        Rectangle bounds = window.Bounds();
        if (string.IsNullOrEmpty(frame) || frame != window.Capture(false))
            throw new InvalidOperationException("stale background frame; capture this window again");
        List<Point> samples = new List<Point>();
        if (action == "stroke")
        {
            string[] coords = path.Split(' ');
            if (coords.Length < 4 || coords.Length > 64 || coords.Length % 2 != 0)
                throw new ArgumentException("expected 2-32 local points");
            for (int i = 0; i < coords.Length; i += 2)
            {
                Point p = new Point(int.Parse(coords[i]), int.Parse(coords[i+1]));
                Local(window.Handle, bounds, p.X, p.Y);
                if (i == 0) { x = p.X; y = p.Y; }
                else
                {
                    Point prev = samples.Count == 0 ? new Point(x, y) : samples[samples.Count - 1];
                    int span = Math.Max(Math.Abs(p.X - prev.X), Math.Abs(p.Y - prev.Y));
                    if (span == 0) throw new ArgumentException("consecutive stroke points must differ");
                    int ticks = Math.Min(12, (span + 11) / 12);
                    for (int n = 1; n <= ticks; n++)
                        samples.Add(new Point(prev.X + (p.X - prev.X) * n / ticks, prev.Y + (p.Y - prev.Y) * n / ticks));
                }
            }
            if (samples.Count > 120) throw new ArgumentException("stroke too long; split into shorter paths");
            endX = samples[samples.Count - 1].X;
            endY = samples[samples.Count - 1].Y;
        }
        else if (action == "drag")
        {
            for (int i = 1; i <= 12; i++)
                samples.Add(new Point(x + (endX - x) * i / 12, y + (endY - y) * i / 12));
        }
        IntPtr child = Child(window, bounds, x, y);
        CheckPointerControl(child);
        WindowArea area = WindowArea.Current;
        if (area != null)
        {
            area.CheckPoint(x, y);
            if (area.Child != child) throw new InvalidOperationException("pointer outside the chosen control");
            foreach (Point sample in samples) area.CheckPoint(sample.X, sample.Y);
        }
        POINT start = Local(child, bounds, x, y);
        bool drag = samples.Count != 0;
        POINT end = drag ? Local(child, bounds, endX, endY) : start;
        foreach (Point p in samples)
        {
            if (Child(window, bounds, p.X, p.Y) != child)
                throw new InvalidOperationException("background drag must stay inside one native control");
            Local(child, bounds, p.X, p.Y);
        }
        string guard = child.ToInt64() + ":" + start.X + ":" + start.Y + ":" + end.X + ":" + end.Y + ":" + path;
        if (prepare) return guard;
        InputGuard.Check(expected, guard);
        WindowEvidence evidence = null;
        if (StateFiles.WindowTeam)
        {
            evidence = new WindowEvidence(bounds.Size, new Point(x, y), samples,
                area == null ? new Rectangle(Point.Empty, bounds.Size) : area.Box);
            WindowWorker.Aim(window, x, y);
            if (frame != window.Capture(false, evidence.Observe) || drag && Child(window, bounds, endX, endY) != child)
                throw new InvalidOperationException("target changed; capture the window again");
        }
        if (window.Bounds() != bounds || Child(window, bounds, x, y) != child)
            throw new InvalidOperationException("target moved; capture the window again");
        window.Ready();
        int position = start.X | (start.Y << 16);
        bool pressed = false;
        uint clipboard = Native.GetClipboardSequenceNumber();
        try
        {
            try
            {
                Send(window, child, 0x201, 1, position, ref pressed);
                WindowWorker.Press(true);
                foreach (Point p in samples)
                {
                    if (StateFiles.WindowTeam) System.Threading.Thread.Sleep(Theme.TickMs);
                    if (window.Bounds() != bounds || Child(window, bounds, p.X, p.Y) != child)
                        throw new InvalidOperationException("window or drag surface changed");
                    POINT local = Local(child, bounds, p.X, p.Y);
                    if (local.X != start.X + p.X - x || local.Y != start.Y + p.Y - y)
                        throw new InvalidOperationException("drag surface moved");
                    if (StateFiles.WindowTeam) WindowWorker.Move(p.X, p.Y);
                    position = local.X | (local.Y << 16);
                    Send(window, child, 0x200, 1, position, ref pressed);
                }
            }
            finally
            {
                try { if (pressed) Send(window, child, 0x202, 0, position, ref pressed, true); }
                finally { WindowWorker.Press(false); window.CheckClipboard(clipboard); }
            }
            window.Validate(true);
            if (StateFiles.WindowTeam)
            {
                System.Threading.Thread.Sleep(45);
                window.Ready();
                string after = window.Capture(false, evidence.Observe);
                window.Ready();
                if (window.Bounds() != bounds) throw new InvalidOperationException("window moved after input");
                return "DELIVERED " + action + " " + evidence.Status(frame != after) +
                    "; pixel comparison only, inspect the result";
            }
        }
        catch (Exception error)
        {
            throw new InvalidOperationException("partial background input possible; inspect before retrying. " + error.Message);
        }
        return "DELIVERED " + action + "; inspect the window to verify the result";
    }
}
}
