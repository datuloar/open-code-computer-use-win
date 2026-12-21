namespace OpenCodeCu
{
public static class TouchGesture
{
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool InitializeTouchInjection(uint count, uint feedback);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool InjectTouchInput(uint count, [In] TouchContact[] contacts);

    private const int Steps = 32;
    private const uint Down = 0x10006, Update = 0x20006, Up = 0x40000;
    private static bool _initialized;

    private static void Send(TouchContact[] frame)
    {
        if (!InjectTouchInput((uint)frame.Length, frame))
            throw new InvalidOperationException("touch injection failed (" + Marshal.GetLastWin32Error() + ")");
    }

    private static void Focus(TouchPath a, TouchPath b)
    {
        IntPtr active = Native.GetForegroundWindow();
        if (active != a.Window.Handle && active != b.Window.Handle)
            throw new InvalidOperationException("one of the two targets must have focus");
    }

    private static void Allowed(string[] args, int count)
    {
        string restricted = Environment.GetEnvironmentVariable("OPENCODE_CU_BACKGROUND_ONLY");
        if (args.Length != count || StateFiles.WindowTeam || (!string.IsNullOrEmpty(restricted) && restricted != "0") ||
            StateFiles.AgeSeconds(StateFiles.BrokerReady) < 5)
            throw new InvalidOperationException("paired touch requires full desktop mode without a broker");
        if (args[0] == args[6]) throw new ArgumentException("touch targets must differ");
    }

    public static string Preview(string[] args)
    {
        Allowed(args, 12);
        TouchPath a = new TouchPath(args, 0), b = new TouchPath(args, 6);
        Focus(a, b);
        return a.Binding() + "|" + b.Binding();
    }

    public static string Run(string[] args)
    {
        Allowed(args, 13);
        StateFiles.RequireInput();
        if (string.IsNullOrEmpty(args[12]) || StateFiles.Read(StateFiles.Agent).Length != 0 ||
            System.IO.File.Exists(StateFiles.CursorHidden))
            throw new InvalidOperationException("use the default visible desktop indicator for paired touch");
        using (System.Threading.Mutex gate = new System.Threading.Mutex(false, @"Local\OpenCodeCuTouchGesture"))
        {
            bool taken;
            try { taken = gate.WaitOne(0); }
            catch (System.Threading.AbandonedMutexException) { taken = true; }
            if (!taken) throw new InvalidOperationException("another paired gesture is in progress");
            try
            {
                TouchPath a = new TouchPath(args, 0), b = new TouchPath(args, 6);
                InputGuard.Check(args[12], a.Binding() + "|" + b.Binding());
                Focus(a, b);
                a.CheckFrame();
                b.CheckFrame();
                if (!_initialized && !InitializeTouchInjection(2, 3))
                    throw new InvalidOperationException("touch initialization failed (" + Marshal.GetLastWin32Error() + ")");
                _initialized = true;
                using (TouchPreview preview = new TouchPreview(false))
                    return Perform(a, b, preview);
            }
            finally { gate.ReleaseMutex(); }
        }
    }

    private static string Perform(TouchPath a, TouchPath b, TouchPreview preview)
    {
        Point left = a.At(0), right = b.At(0);
        StateFiles.RequireInput();
        preview.Publish(left, right, false, true);
        TouchContact[] frame = new TouchContact[2];
        bool held = false;
        Stopwatch timer = Stopwatch.StartNew();
        try
        {
            try
            {
                for (int step = 0; step <= Steps; step++)
                {
                    double t = (double)step / Steps;
                    Point p = a.At(t), q = b.At(t);
                    a.Guard(p);
                    b.Guard(q);
                    uint flags = step == 0 ? Down : Update;
                    frame[0] = TouchContact.At(0, p, flags);
                    frame[1] = TouchContact.At(1, q, flags);
                    Focus(a, b);
                    StateFiles.RequireInput();
                    Send(frame);
                    held = true;
                    left = p;
                    right = q;
                    preview.Publish(p, q, true, false);
                    System.Threading.Thread.Sleep(16);
                }
            }
            finally
            {
                if (held)
                {
                    frame[0] = TouchContact.At(0, left, Up);
                    frame[1] = TouchContact.At(1, right, Up);
                    Send(frame);
                    preview.Publish(left, right, false, false);
                }
            }
        }
        catch (Exception error)
        {
            if (!held) throw;
            throw new InvalidOperationException("partial touch input possible; inspect both windows before retrying. " + error.Message);
        }
        return "DELIVERED 2 contacts " + (Steps + 2) + " frames in " + timer.ElapsedMilliseconds + " ms; verify both windows";
    }
}
}
