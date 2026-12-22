namespace OpenCodeCu
{
public sealed class TouchPreview : IDisposable
{
    private readonly System.IO.MemoryMappedFiles.MemoryMappedFile _map;
    private readonly System.IO.MemoryMappedFiles.MemoryMappedViewAccessor _data;
    private readonly LayeredWindow[] _arrows = new LayeredWindow[2];
    private readonly PointerRenderer[] _renderers = new PointerRenderer[2];
    private readonly Stopwatch _age = new Stopwatch();
    private int _shown;

    public TouchPreview(bool indicator)
    {
        string name = @"Local\OpenCodeCuTouch-" + StateFiles.Read(StateFiles.Pid);
        _map = indicator ? System.IO.MemoryMappedFiles.MemoryMappedFile.CreateNew(name, 32)
            : System.IO.MemoryMappedFiles.MemoryMappedFile.OpenExisting(name);
        _data = _map.CreateViewAccessor();
    }

    public void Publish(Point a, Point b, bool down, bool wait)
    {
        int sequence = (_data.ReadInt32(0) & ~1) + 2;
        _data.Write(0, sequence - 1);
        System.Threading.Thread.MemoryBarrier();
        _data.Write(4, a.X);
        _data.Write(8, a.Y);
        _data.Write(12, b.X);
        _data.Write(16, b.Y);
        _data.Write(20, down ? 1 : 0);
        System.Threading.Thread.MemoryBarrier();
        _data.Write(0, sequence);
        if (!wait) return;
        Stopwatch timeout = Stopwatch.StartNew();
        while (_data.ReadInt32(24) != sequence)
        {
            StateFiles.RequireInput();
            if (timeout.ElapsedMilliseconds > 1200)
                throw new InvalidOperationException("touch cursors are not visible");
            System.Threading.Thread.Sleep(10);
        }
    }

    public void Tick()
    {
        int sequence = _data.ReadInt32(0);
        if (sequence == 0 || (sequence & 1) != 0) return;
        if (_shown == sequence && _age.ElapsedMilliseconds > Theme.TouchHoldMs)
        {
            foreach (LayeredWindow arrow in _arrows)
                if (arrow != null && arrow.Visible) arrow.Hide();
            return;
        }
        System.Threading.Thread.MemoryBarrier();
        Point a = new Point(_data.ReadInt32(4), _data.ReadInt32(8));
        Point b = new Point(_data.ReadInt32(12), _data.ReadInt32(16));
        bool down = _data.ReadInt32(20) == 1;
        System.Threading.Thread.MemoryBarrier();
        if (sequence != _data.ReadInt32(0)) return;
        if (_shown != sequence) _age.Restart();
        for (int i = 0; i < 2; i++)
        {
            Point p = i == 0 ? a : b;
            if (_arrows[i] == null)
            {
                string agent = Theme.AgentLabels[i].ToString();
                _renderers[i] = new PointerRenderer(p, true, agent, true);
                _arrows[i] = new LayeredWindow(new Rectangle(0, 0, PointerRenderer.Size, PointerRenderer.Size));
                _arrows[i].Text = _arrows[i].AccessibleName = "OpenCode touch Agent " + agent;
            }
            if (!_arrows[i].Visible) _arrows[i].Show();
            _renderers[i].Track(p, down, false);
            _renderers[i].Draw(_arrows[i]);
            if (!Native.IsWindowVisible(_arrows[i].Handle)) return;
        }
        _shown = sequence;
        _data.Write(24, sequence);
    }

    public void Dispose()
    {
        foreach (PointerRenderer renderer in _renderers) if (renderer != null) renderer.Dispose();
        foreach (LayeredWindow arrow in _arrows) if (arrow != null) arrow.Dispose();
        _data.Dispose();
        _map.Dispose();
    }
}
}
