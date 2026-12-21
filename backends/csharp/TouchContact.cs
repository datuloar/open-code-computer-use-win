namespace OpenCodeCu
{
[StructLayout(LayoutKind.Sequential)]
public struct TouchContact
{
    public PointerInfo Pointer;
    public uint Flags, Mask;
    public RECT Area, RawArea;
    public uint Orientation, Pressure;

    public static TouchContact At(int index, Point point, uint flags)
    {
        return new TouchContact {
            Pointer = new PointerInfo { Type = 2, Id = (uint)index, Flags = flags,
                Pixel = new POINT { X = point.X, Y = point.Y } },
            Mask = 7, Orientation = 90, Pressure = 512,
            Area = new RECT { Left = point.X - 2, Top = point.Y - 2, Right = point.X + 2, Bottom = point.Y + 2 }
        };
    }
}
}
