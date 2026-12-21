namespace OpenCodeCu
{
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
internal struct WorkspaceStartup
{
    public int Size;
    public string Reserved, Desktop, Title;
    public int X, Y, Width, Height, Columns, Rows, Fill, Flags;
    public short Show, ReservedSize;
    public IntPtr ReservedData, Input, Output, Error;
}
}
