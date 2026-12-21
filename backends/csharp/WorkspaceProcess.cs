namespace OpenCodeCu
{
[StructLayout(LayoutKind.Sequential)]
internal struct WorkspaceProcess
{
    public IntPtr Process, Thread;
    public uint Pid, ThreadId;
}
}
