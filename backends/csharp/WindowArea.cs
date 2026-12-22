namespace OpenCodeCu
{
public sealed class WindowArea
{
    public static WindowArea Current { get; private set; }
    public readonly string Target;
    public readonly IntPtr Child;
    public readonly Rectangle Box;
    public readonly string Key = Guid.NewGuid().ToString("N");
    private readonly Rectangle _parent;
    private volatile bool _revoked;
    public Rectangle ScreenBounds { get { return new Rectangle(_parent.X + Box.X, _parent.Y + Box.Y, Box.Width, Box.Height); } }
    private readonly string _class;
    private readonly bool _field;

    private static string ClassName(IntPtr child)
    {
        StringBuilder name = new StringBuilder(256);
        if (Native.GetClassName(child, name, name.Capacity) == 0)
            throw new InvalidOperationException("cannot identify the native control");
        return name.ToString();
    }

    private static Rectangle LocalBounds(BackgroundWindow window, Rectangle parent, IntPtr child)
    {
        window.CheckChild(child);
        RECT raw;
        if (child == window.Handle || !Native.IsWindowVisible(child) || !Native.IsWindowEnabled(child) ||
            !Native.GetWindowRect(child, out raw))
            throw new InvalidOperationException("area needs a visible, enabled native child control");
        Rectangle box = Rectangle.FromLTRB(raw.Left, raw.Top, raw.Right, raw.Bottom);
        if (box.Width < 2 || box.Height < 2 || !parent.Contains(box) || !Screen.PrimaryScreen.Bounds.Contains(box))
            throw new InvalidOperationException("keep the entire control inside the window and primary screen");
        box.Offset(-parent.X, -parent.Y);
        return box;
    }

    private WindowArea(BackgroundWindow window, IntPtr child, bool field)
    {
        Target = window.Target;
        Child = child;
        _parent = window.Bounds();
        Box = LocalBounds(window, _parent, child);
        _class = ClassName(child);
        _field = field;
        Validate(window);
        if (WindowMessages.Child(window, _parent, Box.X + Box.Width / 2, Box.Y + Box.Height / 2) != child)
            throw new InvalidOperationException("choose a single exposed child control");
    }

    public static string Select(string target, string reference, string frame, string x, string y)
    {
        if (!StateFiles.WindowTeam || Current != null || WindowWorker.Running || WindowWorker.Stopping)
            throw new InvalidOperationException("choose one area before the first window write");
        BackgroundWindow window = BackgroundWindow.Open(target);
        window.Validate(true);
        window.CheckAction("area");
        WindowArea area;
        if (!string.IsNullOrEmpty(reference))
        {
            UiTree.Node node = UiTree.Resolve(window.Root, "", "", reference, false, window);
            window.CheckNode(node);
            bool field = node.Role == "Edit" || node.Role == "Document";
            if (!field && node.Role != "Pane" && node.Role != "Custom" && node.Role != "Image" && node.Role != "Text")
                throw new InvalidOperationException("choose an editable field or drawing surface");
            if (field) BackgroundAction.NonPassword(node.Element);
            area = new WindowArea(window, UiTree.Handle(node.Element), field);
            UiTree.RecheckElement(window.Root, node);
            area.CheckNode(node);
        }
        else
        {
            Rectangle bounds = window.Bounds();
            if (string.IsNullOrEmpty(frame) || window.Capture(false) != frame || window.Bounds() != bounds)
                throw new InvalidOperationException("stale frame; capture the window before choosing an area");
            IntPtr child = WindowMessages.Child(window, bounds, int.Parse(x), int.Parse(y));
            WindowMessages.CheckPointerControl(child);
            area = new WindowArea(window, child, false);
        }
        window.Validate(true);
        area.Validate(window);
        Current = area;
        return area.Key + " " + (area._field ? "field" : "surface") + " " +
            area.Box.X + " " + area.Box.Y + " " + area.Box.Width + " " + area.Box.Height;
    }

    public static void CheckKey(string key)
    {
        if (Current == null ? !string.IsNullOrEmpty(key) : key != Current.Key)
            throw new InvalidOperationException("area session changed; stop and bind again");
    }

    public void Validate(BackgroundWindow window)
    {
        try
        {
            if (_revoked || window.Target != Target || window.Bounds() != _parent || LocalBounds(window, _parent, Child) != Box ||
                ClassName(Child) != _class)
                throw new InvalidOperationException("area moved or changed; stop and bind again");
        }
        catch
        {
            _revoked = true;
            throw;
        }
    }

    public bool Contains(UiTree.Node node)
    {
        return new IntPtr(node.Element.Cached.NativeWindowHandle) == Child &&
            Box.Contains(new Rectangle(node.Left - _parent.X, node.Top - _parent.Y, node.Width, node.Height));
    }

    public void CheckNode(UiTree.Node node)
    {
        if (!Contains(node) || UiTree.Handle(node.Element) != Child) throw new InvalidOperationException("control outside the chosen area");
    }

    public void Allow(string action)
    {
        if (action == "inspect" || action == "tree" || action == "capture") return;
        if (_field ? action == "set" || action == "append" : action == "click" || action == "drag" || action == "stroke") return;
        throw new InvalidOperationException("action unavailable in the chosen area");
    }

    public void CheckPoint(int x, int y)
    {
        if (!Box.Contains(x, y)) throw new InvalidOperationException("point outside the chosen area");
    }
}
}
