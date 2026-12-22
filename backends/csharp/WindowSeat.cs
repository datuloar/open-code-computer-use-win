namespace OpenCodeCu
{
public sealed class WindowSeat : IDisposable
{
    private const string Prefix = "Local\\OpenCodeCu";
    private readonly List<System.Threading.Mutex> _locks = new List<System.Threading.Mutex>();
    private MemoryMappedFile _area;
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

    private static void CheckAreas(string name, WindowArea area)
    {
        foreach (char slot in Theme.AgentLabels)
        {
            MemoryMappedFile map;
            try { map = MemoryMappedFile.OpenExisting(name + slot, MemoryMappedFileRights.Read); }
            catch (System.IO.FileNotFoundException) { continue; }
            using (map)
            using (MemoryMappedViewAccessor view = map.CreateViewAccessor(0, 24, MemoryMappedFileAccess.Read))
            {
                if (area == null) throw new InvalidOperationException("another agent owns an area in this window");
                Rectangle other = new Rectangle(view.ReadInt32(0), view.ReadInt32(4), view.ReadInt32(8), view.ReadInt32(12));
                if (other.Width <= 0 || other.Height <= 0 || other.IntersectsWith(area.Box) || view.ReadInt64(16) == area.Child.ToInt64())
                    throw new InvalidOperationException("area overlaps agent " + slot + "; choose another control");
            }
        }
    }

    private void Publish(string name, WindowArea area)
    {
        _area = MemoryMappedFile.CreateNew(name + Agent, 24);
        using (MemoryMappedViewAccessor view = _area.CreateViewAccessor(0, 24, MemoryMappedFileAccess.Write))
        {
            view.Write(0, area.Box.X);
            view.Write(4, area.Box.Y);
            view.Write(8, area.Box.Width);
            view.Write(12, area.Box.Height);
            view.Write(16, area.Child.ToInt64());
        }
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
                WindowArea area = WindowArea.Current;
                string bound = "Bound-" + window.Handle.ToInt64();
                if (area == null ? !Reserve(bound) : Busy(bound))
                    throw new InvalidOperationException("another agent owns this window");
                string areas = Prefix + bound + "-Area-";
                CheckAreas(areas, area);
                for (int i = 0; i < Limit(); i++)
                {
                    Agent = Theme.AgentLabels[i].ToString();
                    if (!Reserve("Window-" + Agent)) continue;
                    if (area != null) Publish(areas, area);
                    return;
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
        if (_area != null) { _area.Dispose(); _area = null; }
        foreach (System.Threading.Mutex mutex in _locks) { mutex.ReleaseMutex(); mutex.Dispose(); }
        _locks.Clear();
    }
}
}
