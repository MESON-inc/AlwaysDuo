# A moving test picture in a window that never takes the focus.
param([string]$Title, [int]$Seconds = 50)
Add-Type -IgnoreWarnings -WarningAction SilentlyContinue -ReferencedAssemblies System.Windows.Forms, System.Drawing @'
using System; using System.Drawing; using System.Runtime.InteropServices; using System.Threading; using System.Windows.Forms;
public class TestWindow : Form {
    int x;
    public TestWindow() {
        DoubleBuffered = true; StartPosition = FormStartPosition.Manual; Location = new Point(0, 0); ClientSize = new Size(640, 360);
        // Faster than the screen, so that the window is never what limits the test
        timeBeginPeriod(1);
        new Thread(() => { while (true) { x = (x + 2) % ClientSize.Width; Invalidate(); Thread.Sleep(5); } }) { IsBackground = true }.Start();
    }
    [DllImport("winmm.dll")] static extern int timeBeginPeriod(int ms);
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x00040000; return p; } } // No activation, but listed
    protected override void OnPaint(PaintEventArgs e) {
        int w = ClientSize.Width / 2, h = ClientSize.Height / 2;
        e.Graphics.FillRectangle(new SolidBrush(Color.FromArgb(200, 40, 40)), 0, 0, w, h);
        e.Graphics.FillRectangle(new SolidBrush(Color.FromArgb(40, 200, 40)), w, 0, w, h);
        e.Graphics.FillRectangle(new SolidBrush(Color.FromArgb(40, 40, 200)), 0, h, w, h);
        e.Graphics.FillRectangle(new SolidBrush(Color.FromArgb(128, 128, 128)), w, h, w, h);
        e.Graphics.FillRectangle(Brushes.White, x, h - 4, 20, 8);
    }
}
'@
$window = New-Object TestWindow
$window.Text = $Title
[Console]::Out.WriteLine("handle " + $window.Handle)
$end = New-Object System.Windows.Forms.Timer
$end.Interval = $Seconds * 1000
$end.add_Tick({ $window.Close() })
$end.Start()
# Changes its size all the time, as a game does when its resolution is set
$resize = New-Object System.Windows.Forms.Timer
$resize.Interval = 700
$resize.add_Tick({ $window.ClientSize = if ($window.ClientSize.Width -eq 640) { '800,450' } else { '640,360' } })
$resize.Start()
[System.Windows.Forms.Application]::Run($window)
