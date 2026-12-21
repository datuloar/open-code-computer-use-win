namespace OpenCodeCu
{
public static class InputGuard
{
    private static string Window(IntPtr handle, string expectedPid = "")
    {
        uint pid;
        if (handle == IntPtr.Zero || Native.GetWindowThreadProcessId(handle, out pid) == 0 || pid == 0)
            throw new InvalidOperationException("cannot verify the input window; observe it again");
        string fixture = Environment.GetEnvironmentVariable("OPENCODE_CU_FIXTURE_PID");
        if (!string.IsNullOrEmpty(fixture) && fixture != pid.ToString())
            throw new InvalidOperationException("the test fixture lost the input target");
        if (!string.IsNullOrEmpty(expectedPid) && expectedPid != pid.ToString())
            throw new InvalidOperationException("the target does not belong to the requested pid; inspect the window again");
        return handle.ToInt64() + ":" + pid;
    }

    public static string Keyboard(string expectedPid = "")
    {
        GuiThreadInfo info = new GuiThreadInfo();
        info.Size = Marshal.SizeOf(typeof(GuiThreadInfo));
        if (!Native.GetGUIThreadInfo(0, ref info) || info.Active != Native.GetForegroundWindow())
            throw new InvalidOperationException("cannot verify keyboard focus; inspect the active window");
        return Window(info.Active, expectedPid) + "/" + Window(info.Focus) + "/" + info.MenuOwner.ToInt64();
    }

    public static void Check(string expected, string current)
    {
        if (!string.IsNullOrEmpty(expected) && expected != current)
            throw new InvalidOperationException("input target changed; inspect the result before retrying");
    }

    public static string Surface(int x, int y, string expectedPid = "")
    {
        InputInjector.ValidatePoint(x, y);
        POINT point = new POINT { X = x, Y = y };
        IntPtr hit = Native.WindowFromPoint(point);
        return Window(hit) + "/" + Window(Native.GetAncestor(hit, Native.GA_ROOT), expectedPid);
    }

    public static string DragPreview(int x, int y, int toX, int toY, string expectedPid = "")
    {
        InputInjector.ValidatePoint(toX, toY);
        return Preview(x, y, expectedPid) + "/" + Surface(toX, toY, expectedPid);
    }

    public static string Preview(int x, int y, string expectedPid = "")
    {
        string target = Surface(x, y, expectedPid);
        Rectangle area = Rectangle.Intersect(Screen.PrimaryScreen.Bounds, new Rectangle(x - 8, y - 8, 17, 17));
        using (Bitmap image = new Bitmap(area.Width, area.Height))
        using (Graphics graphics = Graphics.FromImage(image))
        {
            graphics.CopyFromScreen(area.Location, Point.Empty, area.Size);
            byte[] pixels = new byte[area.Width * area.Height * 3];
            int offset = 0;
            for (int row = 0; row < area.Height; row++)
            for (int col = 0; col < area.Width; col++)
            {
                Color pixel = image.GetPixel(col, row);
                pixels[offset++] = pixel.R;
                pixels[offset++] = pixel.G;
                pixels[offset++] = pixel.B;
            }
            Check(target, Surface(x, y));
            using (SHA256 hash = SHA256.Create())
                return target + "/" + Convert.ToBase64String(hash.ComputeHash(pixels));
        }
    }

    public static void CheckPointer(int x, int y)
    {
        POINT actual;
        if (!Native.GetCursorPos(out actual) || actual.X != x || actual.Y != y)
            throw new InvalidOperationException("pointer moved off target; inspect the result before retrying");
    }
}
}
