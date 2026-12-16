namespace OpenCodeCu
{
public static class ControlAction
{
    public static string Perform(string action, AutomationElement window, UiTree.Node node, string expected, string reference)
    {
        InputInjector.ValidatePoint(node.CenterX, node.CenterY);
        UiTree.EnsureVisibleAt(window, node);
        if (action == "control-target") return UiTree.Identity(window, node);
        if (!string.IsNullOrEmpty(expected)) InputGuard.Check(expected, UiTree.Identity(window, node));
        string result = node.Role + " '" + node.Label() + "' at " + node.CenterX + "," + node.CenterY;
        if (action == "highlight")
        {
            UiTree.Recheck(window, node);
            Guide.Show(node, reference);
            return "HIGHLIGHTED " + result;
        }
        if (action == "invoke")
        {
            object pattern;
            if (node.Role != "Button" || node.Element.Current.IsPassword ||
                !node.Element.TryGetCurrentPattern(InvokePattern.Pattern, out pattern))
                throw new InvalidOperationException("invoke requires a visible UIA Button supporting InvokePattern; no click sent");
            AutomationElement hit = AutomationElement.FromPoint(new System.Windows.Point(node.CenterX, node.CenterY));
            if (hit == null || !Automation.Compare(hit, node.Element))
                throw new InvalidOperationException("cannot verify the visible button at this point; no click sent");
            UiTree.Recheck(window, node);
            InputGuard.Surface(node.CenterX, node.CenterY);
            StateFiles.RequireInput();
            try { ((InvokePattern)pattern).Invoke(); }
            catch (Exception error)
            {
                throw new InvalidOperationException("invoke result unknown; inspect the app before retrying", error);
            }
            return "INVOKED " + result + ". Verify the result before further input.";
        }
        if (action != "tap") throw new ArgumentException("unknown control action");
        InputInjector.Click(node.CenterX, node.CenterY, "left", null, delegate { UiTree.Recheck(window, node); });
        return "TAPPED " + result;
    }
}
}
