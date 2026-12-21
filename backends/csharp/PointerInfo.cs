namespace OpenCodeCu
{
[StructLayout(LayoutKind.Sequential)]
public struct PointerInfo
{
    public uint Type, Id, Frame, Flags;
    public IntPtr Device, Target;
    public POINT Pixel, Himetric, RawPixel, RawHimetric;
    public uint Time, History;
    public int Data;
    public uint Keys;
    public ulong PerformanceCount;
    public uint Change;
}
}
