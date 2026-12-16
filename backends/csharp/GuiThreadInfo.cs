namespace OpenCodeCu
{
[StructLayout(LayoutKind.Sequential)]
public struct GuiThreadInfo
{
    public int Size;
    public uint Flags;
    public IntPtr Active;
    public IntPtr Focus;
    public IntPtr Capture;
    public IntPtr MenuOwner;
    public IntPtr MoveSize;
    public IntPtr Caret;
    public RECT CaretBounds;
}
}
