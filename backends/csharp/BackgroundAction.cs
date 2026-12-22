namespace OpenCodeCu
{
public static class BackgroundAction
{
    internal static void NonPassword(AutomationElement element)
    {
        object state = element.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty, true);
        if (!(state is bool) || (bool)state)
            throw new InvalidOperationException("protected or unknown password state; background input refused");
    }

    private static T Pattern<T>(AutomationElement element, AutomationPattern pattern)
    {
        object result;
        if (!element.TryGetCurrentPattern(pattern, out result) || !(result is T))
            throw new InvalidOperationException("this control does not support " + typeof(T).Name + "; no fallback input sent");
        return (T)result;
    }

    private static string Fingerprint(string value)
    {
        using (SHA256 hash = SHA256.Create())
            return BitConverter.ToString(hash.ComputeHash(Encoding.Unicode.GetBytes(value))).Replace("-", "");
    }

    private static bool IsEdit(BackgroundWindow window, IntPtr handle)
    {
        if (handle == IntPtr.Zero) return false;
        window.CheckChild(handle);
        StringBuilder name = new StringBuilder(256);
        if (Native.GetClassName(handle, name, name.Capacity) == 0) throw new InvalidOperationException("unknown native control");
        string type = name.ToString();
        return type.Equals("Edit", StringComparison.OrdinalIgnoreCase) || type.StartsWith("WindowsForms10.EDIT.", StringComparison.OrdinalIgnoreCase);
    }

    private static void CheckEdit(BackgroundWindow window, IntPtr handle)
    {
        if (!IsEdit(window, handle)) throw new InvalidOperationException("expected a native edit");
        int style = Native.WindowStyle(handle, -16);
        if ((style & 0x800) != 0) throw new InvalidOperationException("the field is read-only");
        if (style == 0 || (style & 0x20) != 0 || !Native.IsWindowEnabled(handle))
            throw new InvalidOperationException("expected a writable, non-password native Edit control");
    }

    private static string ReadField(BackgroundWindow window, AutomationElement control, IntPtr edit)
    {
        NonPassword(control);
        if (edit != IntPtr.Zero)
        {
            CheckEdit(window, edit);
            object pattern;
            if (!control.TryGetCurrentPattern(ValuePattern.Pattern, out pattern))
                return Pattern<TextPattern>(control, TextPattern.Pattern).DocumentRange.GetText(2001);
        }
        ValuePattern field = Pattern<ValuePattern>(control, ValuePattern.Pattern);
        if (field.Current.IsReadOnly) throw new InvalidOperationException("the field is read-only");
        return field.Current.Value;
    }

    private static string Apply(BackgroundWindow window, UiTree.Node node, string action, string value, bool prepare, string expected)
    {
        AutomationElement control = node.Element;
        window.Validate(true);
        if ((action == "invoke" || action == "key") && ClipboardCommand(node))
            throw new InvalidOperationException("clipboard operations are unavailable in background mode");
        if (action == "set" || action == "append" || action == "key") NonPassword(control);
        else if (control.Current.IsPassword) throw new InvalidOperationException("protected control");
        string guard = "OK";
        Action operation;
        Func<bool> confirmed = null;
        string next = null;
        IntPtr edit = IntPtr.Zero;
        switch (action)
        {
            case "invoke":
                if (node.Role != "Button" && node.Role != "MenuItem" && node.Role != "Hyperlink" && node.Role != "SplitButton")
                    throw new InvalidOperationException("invoke requires a button, link or menu item");
                operation = WindowMessages.Activate(window, node, Pattern<InvokePattern>(control, InvokePattern.Pattern).Invoke);
                break;
            case "set":
            case "append":
                if (node.Role != "Edit" && node.Role != "Document")
                    throw new InvalidOperationException("set and append require a text control");
                IntPtr handle = UiTree.Handle(control);
                if (IsEdit(window, handle)) edit = handle;
                string prior = ReadField(window, control, edit);
                if (prior == null || prior.Length > 2000) throw new InvalidOperationException("cannot verify the entire existing field");
                next = action == "append" ? prior + value : value;
                if (next.Length > 2000 || next.IndexOf('\0') >= 0)
                    throw new InvalidOperationException("result must fit 2000 characters without NUL");
                guard = Fingerprint(prior);
                operation = delegate
                {
                    if (ReadField(window, control, edit) != prior)
                        throw new InvalidOperationException("field changed before writing");
                    window.Ready();
                    if (WindowArea.Current != null) WindowArea.Current.CheckNode(node);
                    if (edit == IntPtr.Zero) Pattern<ValuePattern>(control, ValuePattern.Pattern).SetValue(next);
                    else
                    {
                        CheckEdit(window, edit);
                        IntPtr result;
                        if (Native.SendMessageTimeout(edit, 0xb1, IntPtr.Zero, new IntPtr(-1), Native.SMTO_ABORTIFHUNG | 0x20,
                            800, out result) == IntPtr.Zero) throw new InvalidOperationException("native edit selection failed");
                        if (ReadField(window, control, edit) != prior ||
                            Native.SendMessageTimeout(edit, 0xb0, IntPtr.Zero, IntPtr.Zero, Native.SMTO_ABORTIFHUNG | 0x20,
                            800, out result) == IntPtr.Zero || result.ToInt64() != (prior.Length << 16))
                            throw new InvalidOperationException("native edit value or selection changed");
                        window.Ready();
                        CheckEdit(window, edit);
                        if (Native.SendText(edit, 0xc2, new IntPtr(1), next, Native.SMTO_ABORTIFHUNG | 0x20, 800, out result)
                            == IntPtr.Zero) throw new InvalidOperationException("native edit did not acknowledge the write");
                    }
                };
                break;
            case "toggle":
                TogglePattern toggle = Pattern<TogglePattern>(control, TogglePattern.Pattern);
                guard = toggle.Current.ToggleState.ToString();
                operation = WindowMessages.Activate(window, node, toggle.Toggle);
                confirmed = delegate { return toggle.Current.ToggleState.ToString() != guard; };
                break;
            case "select":
                SelectionItemPattern item = Pattern<SelectionItemPattern>(control, SelectionItemPattern.Pattern);
                operation = ListSelection.Prepare(window, node, item);
                confirmed = delegate { return item.Current.IsSelected; };
                break;
            case "expand":
            case "collapse":
                ExpandCollapsePattern expandable = Pattern<ExpandCollapsePattern>(control, ExpandCollapsePattern.Pattern);
                operation = action == "expand" ? (Action)expandable.Expand : expandable.Collapse;
                confirmed = delegate { return expandable.Current.ExpandCollapseState ==
                    (action == "expand" ? ExpandCollapseState.Expanded : ExpandCollapseState.Collapsed); };
                break;
            case "scroll":
                ScrollPattern scroll = Pattern<ScrollPattern>(control, ScrollPattern.Pattern);
                if (!scroll.Current.VerticallyScrollable || (value != "up" && value != "down"))
                    throw new InvalidOperationException("scroll requires a vertically scrollable control and up or down");
                double startScroll = scroll.Current.VerticalScrollPercent;
                guard = startScroll.ToString("R", CultureInfo.InvariantCulture);
                operation = delegate { scroll.Scroll(ScrollAmount.NoAmount,
                    value == "up" ? ScrollAmount.LargeDecrement : ScrollAmount.LargeIncrement); };
                confirmed = delegate
                {
                    double current = scroll.Current.VerticalScrollPercent;
                    return startScroll >= 0 && current >= 0 && (value == "up" ? current < startScroll : current > startScroll);
                };
                break;
            case "key":
                operation = WindowMessages.Key(window, node, value);
                break;
            default:
                throw new ArgumentException("unsupported background action");
        }
        if (StateFiles.WindowTeam && !prepare)
        {
            InputGuard.Check(expected, guard);
            Rectangle bounds = window.Bounds();
            WindowWorker.Aim(window, node.CenterX - bounds.X, node.CenterY - bounds.Y);
        }
        UiTree.RecheckElement(window.Root, node);
        window.CheckNode(node);
        window.Validate(true);
        if (prepare) return guard;
        InputGuard.Check(expected, guard);
        if (action == "key") NonPassword(control);
        window.Ready();
        try
        {
            uint clipboard = Native.GetClipboardSequenceNumber();
            try { operation(); }
            finally { window.CheckClipboard(clipboard); }
            window.Validate(true);
            if (next != null)
            {
                if (ReadField(window, control, edit) != next)
                    throw new InvalidOperationException("the application did not return the exact requested value");
                return "VERIFIED " + action + " " + next.Length + " chars";
            }
            if (confirmed != null && StateFiles.WindowTeam)
            {
                for (int attempt = 0; attempt < 4; attempt++)
                {
                    if (attempt > 0) System.Threading.Thread.Sleep(40);
                    window.Ready();
                    window.CheckNode(node);
                    if (confirmed()) return "VERIFIED " + action;
                }
                return "DELIVERED " + action + "; state not confirmed";
            }
        }
        catch (Exception error)
        {
            throw new InvalidOperationException("background action may have run; inspect before retrying. " + error.Message);
        }
        return "DELIVERED " + action + "; inspect the result";
    }

    private static bool ClipboardCommand(UiTree.Node node)
    {
        string label = node.Name.Trim().Replace("&", "").ToLowerInvariant();
        return System.Text.RegularExpressions.Regex.IsMatch(label,
            @"^(copy|cut|paste|clipboard|\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u0442\u044c|\u0432\u044b\u0440\u0435\u0437\u0430\u0442\u044c|\u0432\u0441\u0442\u0430\u0432\u0438\u0442\u044c)\b");
    }

    public static string Run(string[] args, bool prepare)
    {
        if (args.Length != 13 && args.Length != 14) throw new ArgumentException("invalid background request");
        WindowArea.CheckKey(args.Length == 14 ? args[13] : "");
        string action = args[0];
        if (WindowArea.Current != null) WindowArea.Current.Allow(action);
        int depth = int.Parse(args[6], CultureInfo.InvariantCulture);
        if (depth < 1 || depth > 20) throw new ArgumentException("invalid tree depth");
        BackgroundWindow window = action == "bind"
            ? BackgroundWindow.Bind(int.Parse(args[4], CultureInfo.InvariantCulture), args[5])
            : BackgroundWindow.Open(args[1]);
        if (action == "bind" || action == "tree")
        {
            string tree = UiTree.Dump(window.Root, depth, false, false, true, window);
            window.Validate(false);
            string note = window.Chromium ? "Read-only Chromium window. For a fresh, isolated web page use action edge or chrome with url.\n"
                : window.ProcessName == "charmap" ? "Character Map allows only observation and checkbox toggles.\n" : "";
            return "TARGET " + window.Target + "\n" + note + tree;
        }
        if (action == "capture") return window.Capture(true);
        if (action != "inspect") window.CheckAction(action);
        if (action == "stroke" && !StateFiles.WindowTeam) throw new InvalidOperationException("stroke needs a window worker");
        if (action == "click" || action == "drag" || action == "stroke")
            return WindowMessages.Pointer(window, action, args[7], int.Parse(args[8]), int.Parse(args[9]),
                int.Parse(args[10]), int.Parse(args[11]), prepare, args[12], args[3]);
        if (string.IsNullOrEmpty(args[2])) throw new ArgumentException("background input needs an observed ref");
        UiTree.Node node = UiTree.Resolve(window.Root, "", "", args[2], action == "inspect", window);
        window.CheckNode(node);
        if (action == "inspect") return ControlState.Describe(node, 2000);
        return Apply(window, node, action, args[3], prepare, args[12]);
    }
}
}
