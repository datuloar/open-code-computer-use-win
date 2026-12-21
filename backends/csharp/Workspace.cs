namespace OpenCodeCu
{
public static class Workspace
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, uint flags, uint access, IntPtr security);

    [DllImport("user32.dll")] private static extern IntPtr GetThreadDesktop(uint id);
    [DllImport("user32.dll")] private static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] private static extern bool SetThreadDesktop(IntPtr desktop);
    [DllImport("user32.dll")] private static extern bool SwitchDesktop(IntPtr desktop);
    [DllImport("user32.dll")] private static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll")] private static extern bool EnumDesktopWindows(IntPtr desktop, Native.EnumWindowProc callback, IntPtr param);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool GetUserObjectInformation(IntPtr handle, int index, StringBuilder value, int bytes, out int needed);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateProcess(string app, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes,
        bool inherit, uint flags, IntPtr environment, string directory, ref WorkspaceStartup startup, out WorkspaceProcess info);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);

    private static string Name(IntPtr desktop)
    {
        StringBuilder text = new StringBuilder(256);
        int needed;
        if (desktop == IntPtr.Zero || !GetUserObjectInformation(desktop, 2, text, text.Capacity * 2, out needed))
            throw new InvalidOperationException("cannot identify the input desktop");
        return text.ToString();
    }

    public static bool Visible()
    {
        IntPtr active = OpenInputDesktop(0, false, 1);
        if (active == IntPtr.Zero) return false;
        try { return Name(active) == Name(GetThreadDesktop(Native.GetCurrentThreadId())); }
        catch { return false; }
        finally { CloseDesktop(active); }
    }

    private static void Idle(bool returning)
    {
        if (!Visible()) throw new InvalidOperationException("desktop is not visible");
        if (!returning && (System.IO.File.Exists(StateFiles.HumanStop) || StateFiles.AgeSeconds(StateFiles.BrokerReady) < 5))
            throw new InvalidOperationException("input stopped or broker running");
    }

    private static bool AppsClosed(IntPtr desk)
    {
        uint host = (uint)Process.GetCurrentProcess().Id;
        return EnumDesktopWindows(desk, delegate(IntPtr hwnd, IntPtr unused)
        {
            uint pid;
            return !Native.IsWindowVisible(hwnd) || (Native.GetWindowThreadProcessId(hwnd, out pid) != 0 && pid == host);
        }, IntPtr.Zero);
    }

    private static void CheckAttachment(IntPtr desk, string name)
    {
        bool attached = false;
        System.Threading.Thread probe = new System.Threading.Thread(delegate()
        {
            try
            {
                attached = SetThreadDesktop(desk) && Name(GetThreadDesktop(Native.GetCurrentThreadId())) == name && !Visible();
            }
            catch { attached = false; }
        });
        probe.SetApartmentState(System.Threading.ApartmentState.STA);
        probe.Start();
        probe.Join();
        if (!attached || !Visible()) throw new InvalidOperationException("cannot separate the visible and agent desktops");
    }

    private static void OpenApp(Form owner, string desktop)
    {
        using (OpenFileDialog picker = new OpenFileDialog())
        {
            picker.Title = "Choose a local desktop app or MCP client";
            picker.Filter = "Windows applications (*.exe)|*.exe";
            picker.RestoreDirectory = true;
            picker.AutoUpgradeEnabled = false;
            if (picker.ShowDialog(owner) != DialogResult.OK) return;
            string file = System.IO.Path.GetFullPath(picker.FileName);
            if (!file.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || file.StartsWith(@"\\") ||
                !System.IO.File.Exists(file)) throw new InvalidOperationException("select a local application");
            Idle(false);
            WorkspaceStartup start = new WorkspaceStartup();
            start.Size = Marshal.SizeOf(typeof(WorkspaceStartup));
            start.Desktop = desktop;
            WorkspaceProcess launched;
            if (!CreateProcess(file, new StringBuilder("\"" + file + "\""), IntPtr.Zero, IntPtr.Zero,
                false, 0x10, IntPtr.Zero, System.IO.Path.GetDirectoryName(file), ref start, out launched))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            CloseHandle(launched.Thread);
            CloseHandle(launched.Process);
        }
    }

    private static Button Add(FlowLayoutPanel row, string label, Action click)
    {
        Button button = new Button { AutoSize = true, Text = label, ForeColor = SystemColors.ControlText, UseVisualStyleBackColor = true };
        button.Click += delegate
        {
            try { click(); }
            catch (Exception error) { MessageBox.Show(button.FindForm(), error.Message, "Computer Use"); }
        };
        row.Controls.Add(button);
        return button;
    }

    private static Form Panel(string title, bool top, out FlowLayoutPanel row)
    {
        Form form = new Form { Text = title, TopMost = top, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = !top,
            StartPosition = FormStartPosition.CenterScreen, BackColor = Theme.PanelTop, ForeColor = Theme.Ink };
        row = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Padding = new Padding(Theme.Px(Theme.WorkspacePadding)) };
        form.Controls.Add(row);
        return form;
    }

    private static void Visit(IntPtr home, IntPtr desk, string name, System.Threading.ManualResetEvent ready,
        Action<Form> created)
    {
        if (!SetThreadDesktop(desk)) throw new InvalidOperationException("cannot attach workspace");
        FlowLayoutPanel row;
        using (Form bar = Panel("Agent desktop", true, out row))
        {
            bar.StartPosition = FormStartPosition.Manual;
            bar.Location = new Point(Theme.Px(Theme.WorkspacePadding), Theme.Px(Theme.WorkspacePadding));
            Add(row, "Open app...", delegate
            {
                using (WindowSeat seat = new WindowSeat(null)) { Idle(false); OpenApp(bar, name); }
            });
            Action leave = delegate
            {
                using (WindowSeat seat = new WindowSeat(null))
                {
                    Idle(true);
                    if (!SwitchDesktop(home)) throw new InvalidOperationException("could not return to your desktop");
                }
            };
            Add(row, "Back to my desktop", leave);
            bar.FormClosing += delegate(object sender, FormClosingEventArgs e)
            {
                if (e.CloseReason != CloseReason.UserClosing || !Visible()) return;
                e.Cancel = true;
                try { leave(); }
                catch (Exception error) { MessageBox.Show(bar, error.Message, "Stop the agent first"); }
            };
            bar.Shown += delegate { created(bar); ready.Set(); };
            Application.Run(bar);
        }
    }

    public static string Run(bool probe)
    {
        IntPtr original = GetThreadDesktop(Native.GetCurrentThreadId());
        string name = "OpenCode-" + Guid.NewGuid().ToString("N");
        IntPtr desk = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x01ff, IntPtr.Zero);
        if (desk == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        try
        {
            if (Name(desk) != name || Name(original) == name) throw new InvalidOperationException("desktop creation failed");
            CheckAttachment(desk, name);
            if (probe) return "Desktop allocation, thread attachment and visibility checks passed. No switch or program launch.";
            Idle(false);
            if (!Name(original).Equals("Default", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("start on the normal Windows desktop");
            using (System.Threading.ManualResetEvent ready = new System.Threading.ManualResetEvent(false))
            {
                Exception failure = null;
                Form guest = null;
                System.Threading.Thread thread = new System.Threading.Thread(delegate()
                {
                    try { Visit(original, desk, name, ready, delegate(Form panel) { guest = panel; }); }
                    catch (Exception error) { failure = error; }
                    finally { if (Visible()) SwitchDesktop(original); ready.Set(); }
                });
                thread.SetApartmentState(System.Threading.ApartmentState.STA);
                thread.Start();
                try
                {
                    ready.WaitOne();
                    if (failure != null) throw failure;
                    FlowLayoutPanel row;
                    using (Form launcher = Panel("Computer Use", false, out row))
                    {
                        Add(row, "Enter agent desktop", delegate
                        {
                            using (WindowSeat seat = new WindowSeat(null))
                            {
                                Idle(false);
                                if (!thread.IsAlive || !SwitchDesktop(desk)) throw new InvalidOperationException("desktop unavailable");
                            }
                        });
                        Add(row, "Finish", launcher.Close);
                        launcher.FormClosing += delegate(object sender, FormClosingEventArgs e)
                        {
                            if (e.CloseReason != CloseReason.UserClosing || !thread.IsAlive) return;
                            e.Cancel = !Visible() || !AppsClosed(desk);
                            if (e.Cancel && Visible()) MessageBox.Show(launcher,
                                "Enter the agent desktop and close its apps before finishing.", "Apps still open");
                        };
                        Application.Run(launcher);
                    }
                }
                finally
                {
                    if (guest != null && !guest.IsDisposed) guest.BeginInvoke(new Action(guest.Close));
                    thread.Join();
                }
            }
            return "Desktop closed";
        }
        finally
        {
            if (!CloseDesktop(desk) && probe) throw new InvalidOperationException("desktop release failed");
        }
    }
}
}
