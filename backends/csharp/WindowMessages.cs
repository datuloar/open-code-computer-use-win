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

    private static IntPtr Child(BackgroundWindow window, Rectangle bounds, int x, int y)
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

    public static string Pointer(BackgroundWindow window, string action, string frame, int x, int y, int endX, int endY,
        bool prepare, string expected)
    {
        window.Validate(true);
        Rectangle bounds = window.Bounds();
        if (string.IsNullOrEmpty(frame) || frame != window.Capture(false))
            throw new InvalidOperationException("stale background frame; capture this window again");
        IntPtr child = Child(window, bounds, x, y);
        StringBuilder name = new StringBuilder(256);
        if (Native.GetClassName(child, name, name.Capacity) == 0) throw new InvalidOperationException("unknown native control");
        string type = name.ToString().ToLowerInvariant();
        if (type.StartsWith("windowsforms10.")) type = type.Substring(15).Split('.')[0];
        if (type == "button" || type == "edit" || type.StartsWith("richedit") || type == "combobox" ||
            type == "listbox" || type == "syslistview32" || type == "systreeview32" || type == "sysheader32")
            throw new InvalidOperationException("this control may take focus on pointer input; use its numbered ref");
        POINT start = Local(child, bounds, x, y);
        bool drag = action == "drag";
        POINT end = drag ? Local(child, bounds, endX, endY) : start;
        if (drag && Child(window, bounds, endX, endY) != child)
            throw new InvalidOperationException("background drag must stay inside one native control");
        string guard = child.ToInt64() + ":" + start.X + ":" + start.Y + ":" + end.X + ":" + end.Y;
        if (prepare) return guard;
        InputGuard.Check(expected, guard);
        if (StateFiles.WindowTeam)
        {
            WindowWorker.Aim(window, x, y);
            if (frame != window.Capture(false) || drag && Child(window, bounds, endX, endY) != child)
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
                if (drag)
                {
                    for (int step = 1; step <= 12; step++)
                    {
                        int dx = start.X + (end.X - start.X) * step / 12;
                        int dy = start.Y + (end.Y - start.Y) * step / 12;
                        if (StateFiles.WindowTeam)
                        {
                            System.Threading.Thread.Sleep(Theme.TickMs);
                            int px = x + dx - start.X;
                            int py = y + dy - start.Y;
                            if (window.Bounds() != bounds || Child(window, bounds, px, py) != child)
                                throw new InvalidOperationException("window or drag surface changed");
                            POINT local = Local(child, bounds, px, py);
                            if (local.X != dx || local.Y != dy) throw new InvalidOperationException("drag surface moved");
                            WindowWorker.Move(px, py);
                        }
                        position = dx | (dy << 16);
                        Send(window, child, 0x200, 1, position, ref pressed);
                    }
                }
            }
            finally
            {
                try { if (pressed) Send(window, child, 0x202, 0, position, ref pressed, true); }
                finally { WindowWorker.Press(false); window.CheckClipboard(clipboard); }
            }
            window.Validate(true);
        }
        catch (Exception error)
        {
            throw new InvalidOperationException("partial background input possible; inspect before retrying. " + error.Message);
        }
        return "DELIVERED " + action + "; inspect the window to verify the result";
    }
}
}
