namespace OpenCodeCu
{
public sealed class WindowSeat : IDisposable
{
    private const string Prefix = "Local\\OpenCodeCu";
    private readonly List<System.Threading.Mutex> _locks = new List<System.Threading.Mutex>();
    public string Agent { get; private set; }

    private static bool Take(System.Threading.Mutex mutex, int timeout = 0)
    {
        try { return mutex.WaitOne(timeout); }
        catch (System.Threading.AbandonedMutexException) { return true; }
    }

    private bool Reserve(string name)
    {
        System.Threading.Mutex mutex = new System.Threading.Mutex(false, Prefix + name);
        if (Take(mutex)) { _locks.Add(mutex); return true; }
        mutex.Dispose();
        return false;
    }

    private static bool Busy(string name)
    {
        using (System.Threading.Mutex mutex = new System.Threading.Mutex(false, Prefix + name))
        {
            if (!Take(mutex)) return true;
            mutex.ReleaseMutex();
            return false;
        }
    }

    private static int Limit()
    {
        return Math.Min(Theme.AgentLabels.Length, Screen.PrimaryScreen.Bounds.Width / Theme.Px(Theme.WindowTileMin));
    }

    public static int Available()
    {
        if (Busy("Indicator")) return 0;
        int available = 0;
        for (int i = 0; i < Limit(); i++) if (!Busy("Window-" + Theme.AgentLabels[i])) available++;
        return available;
    }

    public WindowSeat(BackgroundWindow window)
    {
        using (System.Threading.Mutex gate = new System.Threading.Mutex(false, Prefix + "Admission"))
        {
            if (!Take(gate, 2000)) throw new InvalidOperationException("another indicator is starting; check capacity again");
            try
            {
                if (window == null)
                {
                    if (!Reserve("Indicator")) throw new InvalidOperationException("another indicator already owns the desktop");
                    foreach (char label in Theme.AgentLabels)
                        if (Busy("Window-" + label)) throw new InvalidOperationException("stop active window agents first");
                    return;
                }
                if (Busy("Indicator")) throw new InvalidOperationException("stop desktop or browser control first");
                if (!Reserve("Bound-" + window.Handle.ToInt64()))
                    throw new InvalidOperationException("another agent owns this window");
                for (int i = 0; i < Limit(); i++)
                {
                    Agent = Theme.AgentLabels[i].ToString();
                    if (Reserve("Window-" + Agent)) return;
                }
                throw new InvalidOperationException("no window agent slots available");
            }
            catch { Dispose(); throw; }
            finally { gate.ReleaseMutex(); }
        }
    }

    public Rectangle Tile(Rectangle screen)
    {
        int count = Limit();
        int slot = Theme.AgentLabels.IndexOf(Agent, StringComparison.Ordinal);
        if (slot < 0 || slot >= count) throw new InvalidOperationException("not enough room for visible countdowns");
        int column = (count - 1) / 2 + (slot % 2 == 0 ? -slot / 2 : (slot + 1) / 2);
        int width = Math.Min(Theme.Px(Theme.WindowTile), screen.Width / count);
        return new Rectangle(screen.Left + (screen.Width - width * count) / 2 + column * width, screen.Top, width, screen.Height);
    }

    public void Dispose()
    {
        foreach (System.Threading.Mutex mutex in _locks) { mutex.ReleaseMutex(); mutex.Dispose(); }
        _locks.Clear();
    }
}
}
