namespace OpenCodeCu
{
public sealed class BackgroundWindow
{
    public readonly string Target;
    public readonly IntPtr Handle;
    public readonly int Pid;
    public readonly AutomationElement Root;
    public readonly string ProcessName;
    public readonly bool Chromium;

    private BackgroundWindow(AutomationElement window)
    {
        Root = UiTree.Usable(window);
        Handle = UiTree.Handle(window);
        Pid = window.Current.ProcessId;
        using (Process process = Process.GetProcessById(Pid)) ProcessName = process.ProcessName.ToLowerInvariant();
        Chromium = ProcessName == "msedge" || ProcessName == "chrome" || ProcessName == "brave" ||
            ProcessName == "chromium" || ProcessName == "vivaldi" || ProcessName == "opera" ||
            (Root.Current.ClassName ?? "").StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal);
        Target = UiTree.WindowKey(window);
        Validate(false);
    }

    public static BackgroundWindow Bind(int pid, string title)
    {
        if (pid <= 0) throw new ArgumentException("bind requires a positive pid");
        AutomationElementCollection windows = AutomationElement.RootElement.FindAll(
            TreeScope.Children, new PropertyCondition(AutomationElement.ProcessIdProperty, pid));
        AutomationElement match = null;
        foreach (AutomationElement candidate in windows)
        {
            IntPtr handle = UiTree.Handle(candidate);
            if (handle == IntPtr.Zero || !Native.IsWindowVisible(handle) ||
                Native.GetAncestor(handle, Native.GA_ROOT) != handle) continue;
            if (!string.IsNullOrEmpty(title) && UiTree.Describe(candidate).IndexOf(title, StringComparison.OrdinalIgnoreCase) < 0) continue;
            if (match != null) throw new InvalidOperationException("multiple windows match this pid; add a unique window title");
            match = candidate;
        }
        if (match == null) throw new InvalidOperationException("no matching window for this pid");
        return new BackgroundWindow(match);
    }

    public static BackgroundWindow Open(string target)
    {
        string[] fields = target.Split(':');
        long handle;
        int pid;
        if (fields.Length != 3 || !long.TryParse(fields[0], out handle) || handle == 0 ||
            !int.TryParse(fields[1], out pid) || pid <= 0)
            throw new ArgumentException("use the complete target from bind");
        IntPtr hwnd = new IntPtr(handle);
        uint current;
        if (Native.GetWindowThreadProcessId(hwnd, out current) == 0 || current != pid)
            throw new InvalidOperationException("background window closed or changed; bind again");
        BackgroundWindow window = new BackgroundWindow(AutomationElement.FromHandle(hwnd));
        if (window.Target != target || window.Handle != hwnd)
            throw new InvalidOperationException("stale background target; bind again");
        return window;
    }

    public string Label()
    {
        return PanelRenderer.Shorten(ProcessName, 22) + " (" + Pid + ")";
    }

    public bool Inactive()
    {
        uint current, owner;
        IntPtr active = Native.GetForegroundWindow();
        return Native.GetWindowThreadProcessId(Handle, out current) != 0 && current == Pid &&
            Native.IsWindowVisible(Handle) && !Native.IsIconic(Handle) &&
            active != IntPtr.Zero && Native.GetWindowThreadProcessId(active, out owner) != 0 && owner != Pid;
    }

    public void Validate(bool writing)
    {
        uint pid;
        if (Native.GetWindowThreadProcessId(Handle, out pid) == 0 || pid != Pid ||
            Native.GetAncestor(Handle, Native.GA_ROOT) != Handle || !Native.IsWindowVisible(Handle) ||
            Native.IsIconic(Handle) || UiTree.WindowKey(Root) != Target)
            throw new InvalidOperationException("the bound window is gone, hidden, minimised or changed");
        string fixture = Environment.GetEnvironmentVariable("OPENCODE_CU_FIXTURE_PID");
        if (!string.IsNullOrEmpty(fixture) && fixture != Pid.ToString())
            throw new InvalidOperationException("background target is outside the test fixture");
        if (WindowArea.Current != null) WindowArea.Current.Validate(this);
        if (!writing) return;
        if (!Inactive())
            throw new InvalidOperationException("the target app must stay in the background; let the user switch away");
        if (!Native.IsWindowEnabled(Handle))
            throw new InvalidOperationException("the background window is disabled; inspect its dialogs");
    }

    public void CheckChild(IntPtr child)
    {
        uint pid;
        if (child == IntPtr.Zero || Native.GetWindowThreadProcessId(child, out pid) == 0 ||
            pid != Pid || Native.GetAncestor(child, Native.GA_ROOT) != Handle)
            throw new InvalidOperationException("native control left the bound window");
    }

    public void CheckAction(string action)
    {
        if (ProcessName == "charmap" && action != "toggle")
            throw new InvalidOperationException("Character Map selection can change the system clipboard; only toggle and observation are available");
        if (Chromium)
            throw new InvalidOperationException("this Chromium window may take focus; use background action edge or chrome with url for an isolated page");
    }

    public void CheckClipboard(uint sequence)
    {
        if (Native.GetClipboardSequenceNumber() == sequence) return;
        uint owner;
        if (Native.GetWindowThreadProcessId(Native.GetClipboardOwner(), out owner) != 0 && owner != Pid) return;
        string client = Environment.GetEnvironmentVariable("OPENCODE_CU_OWNER") ?? "";
        if (StateFiles.Read(StateFiles.Mode) == "background " + Target && StateFiles.Read(StateFiles.Owner) == client)
            StateFiles.Write(StateFiles.Stop, "owner " + client);
        throw new InvalidOperationException("clipboard sequence changed during the action; session stopped without reading or restoring clipboard data");
    }

    public void CheckNode(UiTree.Node node)
    {
        if (WindowArea.Current != null) WindowArea.Current.CheckNode(node);
        AutomationElement current = node.Element;
        for (int level = 0; level < 32 && current != null; level++)
        {
            if (current.Current.ProcessId != Pid) break;
            IntPtr child = UiTree.Handle(current);
            if (child != IntPtr.Zero) CheckChild(child);
            if (Automation.Compare(current, Root)) return;
            current = TreeWalker.RawViewWalker.GetParent(current);
        }
        throw new InvalidOperationException("control is outside the bound window");
    }

    public void Ready()
    {
        Validate(true);
        StateFiles.RequireInput(Target);
    }

    public Rectangle Bounds()
    {
        RECT rect;
        if (!Native.GetWindowRect(Handle, out rect)) throw new InvalidOperationException("window bounds unavailable");
        Rectangle bounds = Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);
        if (bounds.Width < 1 || bounds.Height < 1 || bounds.Width > 8192 || bounds.Height > 8192 ||
            (long)bounds.Width * bounds.Height > 16777216 || !Screen.PrimaryScreen.Bounds.IntersectsWith(bounds))
            throw new InvalidOperationException("window capture requires a window on the primary display up to 16 megapixels");
        return bounds;
    }

    public string Capture(bool image, Action<Bitmap> observe = null)
    {
        Validate(false);
        Rectangle bounds = Bounds();
        using (Bitmap frame = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb))
        {
            using (Graphics graphics = Graphics.FromImage(frame))
            {
                IntPtr dc = graphics.GetHdc();
                try
                {
                    if (!Native.PrintWindow(Handle, dc, 2))
                        throw new InvalidOperationException("PrintWindow failed; use a numbered UIA tree");
                }
                finally { graphics.ReleaseHdc(dc); }
            }
            Validate(false);
            if (bounds != Bounds()) throw new InvalidOperationException("window moved while capturing; capture again");
            bool varied = false;
            Color first = frame.GetPixel(0, 0);
            for (int y = 0; y < frame.Height && !varied; y += Math.Max(1, frame.Height / 64))
            for (int x = 0; x < frame.Width; x += Math.Max(1, frame.Width / 64))
                if (frame.GetPixel(x, y) != first) { varied = true; break; }
            if (!varied) throw new InvalidOperationException("blank window capture; use the UIA tree");
            if (observe != null) observe(frame);
            WindowArea area = WindowArea.Current;
            using (Bitmap crop = area == null ? null : frame.Clone(area.Box, frame.PixelFormat))
            using (System.IO.MemoryStream buffer = new System.IO.MemoryStream())
            using (SHA256 hash = SHA256.Create())
            {
                Bitmap view = crop ?? frame;
                view.Save(buffer, ImageFormat.Png);
                if (buffer.Length > 8000000) throw new InvalidOperationException("capture too large; use the UIA tree");
                byte[] bytes = buffer.ToArray();
                string identity = area == null ? Target : Target + "/" + area.Key;
                hash.TransformBlock(Encoding.UTF8.GetBytes(identity), 0, identity.Length, null, 0);
                hash.TransformFinalBlock(bytes, 0, bytes.Length);
                string key = BitConverter.ToString(hash.Hash, 0, 12).Replace("-", "").ToLowerInvariant();
                if (!image) return key;
                return "FRAME " + key + " " + view.Width + "x" + view.Height + " " + Convert.ToBase64String(bytes);
            }
        }
    }
}
}
