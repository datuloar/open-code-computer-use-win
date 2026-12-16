namespace OpenCodeCu
{
public static class ListSelection
{
    private const int TakeSelection = 2;

    private static IAccessible Item(BackgroundWindow window, UiTree.Node node, IntPtr handle, out int id)
    {
        window.CheckChild(handle);
        Guid iid = typeof(IAccessible).GUID;
        IAccessible list;
        if (Native.AccessibleObjectFromWindow(handle, 0xfffffffc, ref iid, out list) != 0 || list == null)
            throw new InvalidOperationException("the list does not expose accessible items");
        object hit = list.accHitTest(node.CenterX, node.CenterY);
        id = hit is int ? (int)hit : 0;
        IAccessible item = hit as IAccessible;
        if (item == null)
        {
            if (id <= 0 || id > list.accChildCount) throw new InvalidOperationException("cannot identify the list row");
            item = list;
        }
        int x, y, width, height;
        item.accLocation(out x, out y, out width, out height, id);
        if (node.Name.Length == 0 || item.get_accName(id) != node.Name ||
            node.CenterX < x || node.CenterX >= x + width || node.CenterY < y || node.CenterY >= y + height)
            throw new InvalidOperationException("the observed list row no longer matches");
        return item;
    }

    public static Action Prepare(BackgroundWindow window, UiTree.Node node, SelectionItemPattern selection)
    {
        AutomationElement container = node.Element;
        IntPtr handle = IntPtr.Zero;
        for (int level = 0; level < 8 && container != null; level++)
        {
            handle = UiTree.Handle(container);
            if (handle != IntPtr.Zero) break;
            container = TreeWalker.RawViewWalker.GetParent(container);
        }
        StringBuilder type = new StringBuilder(256);
        window.CheckChild(handle);
        Native.GetClassName(handle, type, type.Capacity);
        string nativeClass = type.ToString();
        if (!(nativeClass == "SysListView32" || nativeClass.StartsWith("WindowsForms10.SysListView32.", StringComparison.OrdinalIgnoreCase))
            || (node.Role != "DataItem" && node.Role != "ListItem"))
            throw new InvalidOperationException("background selection requires a native list view");
        int id;
        Item(window, node, handle, out id);
        return delegate
        {
            int actual;
            IAccessible current = Item(window, node, handle, out actual);
            if (actual != id) throw new InvalidOperationException("the observed list row changed");
            window.Ready();
            current.accSelect(TakeSelection, actual);
            if (!selection.Current.IsSelected) throw new InvalidOperationException("selection was not confirmed");
        };
    }
}
}
