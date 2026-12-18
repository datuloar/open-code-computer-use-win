namespace OpenCodeCu
{
public sealed class PreviewChannel : IDisposable
{
    private readonly NamedPipeServerStream _pipe;
    private readonly object _sync = new object();
    private volatile bool _closed;
    private byte[] _packet;
    private bool _shown;

    public PreviewChannel(string target)
    {
        PipeSecurity security = new PipeSecurity();
        security.SetAccessRuleProtection(true, false);
        using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
            security.AddAccessRule(new PipeAccessRule(identity.User, PipeAccessRights.FullControl, AccessControlType.Allow));
        security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null),
            PipeAccessRights.FullControl, AccessControlType.Deny));
        _pipe = new NamedPipeServerStream("opencode-cu-preview-" + target.Split(':')[1], PipeDirection.InOut, 1,
            PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 65536, 16, security);
        _pipe.BeginWaitForConnection(Receive, null);
    }

    private void Receive(IAsyncResult result)
    {
        try
        {
            _pipe.EndWaitForConnection(result);
            System.IO.BinaryReader reader = new System.IO.BinaryReader(_pipe);
            int size = reader.ReadInt32();
            if (size < 24 || size > 8000000) return;
            byte[] data = reader.ReadBytes(36 + size);
            if (data.Length != 36 + size || BitConverter.ToUInt32(data, 36) != 0x474e5089 ||
                BitConverter.ToUInt32(data, 52) != 0x00050000 || BitConverter.ToUInt32(data, 56) != 0x20030000) return;
            bool shown;
            lock (_sync)
            {
                if (_closed) return;
                _packet = data;
                _shown = false;
                System.Threading.Monitor.Wait(_sync, 1100);
                _packet = null;
                shown = _shown;
            }
            if (!_closed)
            {
                _pipe.WriteByte(shown ? (byte)1 : (byte)0);
                _pipe.WaitForPipeDrain();
            }
        }
        catch (System.IO.IOException) { }
        catch (InvalidOperationException) { }
        finally
        {
            if (!_closed)
            {
                try
                {
                    if (_pipe.IsConnected) _pipe.Disconnect();
                    _pipe.BeginWaitForConnection(Receive, null);
                }
                catch (System.IO.IOException) { }
                catch (InvalidOperationException) { }
            }
        }
    }

    public byte[] Take()
    {
        lock (_sync) return _packet;
    }

    public void Confirm(byte[] packet, bool shown)
    {
        lock (_sync)
        {
            if (packet != _packet) return;
            _packet = null;
            _shown = shown;
            System.Threading.Monitor.Pulse(_sync);
        }
    }

    public void Dispose()
    {
        lock (_sync)
        {
            _closed = true;
            _packet = null;
            System.Threading.Monitor.Pulse(_sync);
        }
        _pipe.Dispose();
    }
}
}
