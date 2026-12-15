using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

internal static class Program
{
    private static Process _nodeProcess;
    private static NotifyIcon _trayIcon;
    private static string _dataDir;
    private static int _opsPort = 3099;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        int parsedOpsPort;
        if (int.TryParse(Environment.GetEnvironmentVariable("OPS_PORT"), out parsedOpsPort) && parsedOpsPort > 0)
        {
            _opsPort = parsedOpsPort;
        }

        bool createdNew;
        using (var mutex = new Mutex(true, "Local\\SoqaroLiteTrayLauncher_" + _opsPort, out createdNew))
        {
            if (!createdNew)
            {
                OpenUrl("http://127.0.0.1:" + _opsPort);
                return;
            }

            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string nodeExe = Path.Combine(baseDir, "runtime", "node.exe");
            string entryScript = Path.Combine(baseDir, "app", "scripts", "start-local.mjs");
            string envDataDir = Environment.GetEnvironmentVariable("SOQARO_DATA_DIR");
            _dataDir = string.IsNullOrWhiteSpace(envDataDir)
                ? Path.Combine(baseDir, "data")
                : Path.GetFullPath(envDataDir);

            Directory.CreateDirectory(_dataDir);

            if (!File.Exists(nodeExe) || !File.Exists(entryScript))
            {
                MessageBox.Show(
                    "运行文件不完整，缺少 runtime\\node.exe 或 app\\scripts\\start-local.mjs。",
                    "Soqaro Lite",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            StartNodeRuntime(nodeExe, entryScript, Path.Combine(baseDir, "app"));
            SetupTrayIcon();
            Application.ApplicationExit += (s, e) => ShutdownRuntime();
            Application.Run();
        }
    }

    private static void StartNodeRuntime(string nodeExe, string entryScript, string workingDir)
    {
        var psi = new ProcessStartInfo
        {
            FileName = nodeExe,
            Arguments = "\"" + entryScript + "\" --open",
            WorkingDirectory = workingDir,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        psi.EnvironmentVariables["SOQARO_PORTABLE"] = "1";
        psi.EnvironmentVariables["SOQARO_DATA_DIR"] = _dataDir;
        psi.EnvironmentVariables["OPS_PORT"] = _opsPort.ToString();

        _nodeProcess = Process.Start(psi);
    }

    private static void SetupTrayIcon()
    {
        var menu = new ContextMenuStrip();
        menu.Items.Add("打开音乐房", null, (s, e) => OpenUrl(ResolveMusicUrl()));
        menu.Items.Add("打开运维控制台", null, (s, e) => OpenUrl("http://127.0.0.1:" + _opsPort));
        menu.Items.Add("打开数据目录", null, (s, e) => OpenUrl(_dataDir));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出 Soqaro Lite", null, (s, e) =>
        {
            ShutdownRuntime();
            Application.Exit();
        });

        Icon icon = null;
        try
        {
            icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        }
        catch { }

        _trayIcon = new NotifyIcon
        {
            Icon = icon ?? SystemIcons.Application,
            Text = "Soqaro Lite",
            ContextMenuStrip = menu,
            Visible = true
        };
        _trayIcon.DoubleClick += (s, e) => OpenUrl("http://127.0.0.1:" + _opsPort);
    }

    private static string ResolveMusicUrl()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _opsPort + "/api/status");
            req.Timeout = 1500;
            using (var resp = req.GetResponse())
            using (var reader = new StreamReader(resp.GetResponseStream()))
            {
                string json = reader.ReadToEnd();
                var m = Regex.Match(json, "\"local\"\\s*:\\s*\"([^\"]+)\"");
                if (m.Success) return m.Groups[1].Value;
            }
        }
        catch { }
        return "http://localhost:3000";
    }

    private static void OpenUrl(string target)
    {
        try
        {
            Process.Start(new ProcessStartInfo { FileName = target, UseShellExecute = true });
        }
        catch { }
    }

    private static void ShutdownRuntime()
    {
        if (_trayIcon != null)
        {
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
            _trayIcon = null;
        }

        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _opsPort + "/api/control/stop");
            req.Method = "POST";
            req.Timeout = 4000;
            using (req.GetResponse()) { }
        }
        catch { }

        if (_nodeProcess != null)
        {
            try
            {
                if (!_nodeProcess.HasExited)
                {
                    var killer = Process.Start(new ProcessStartInfo
                    {
                        FileName = "taskkill",
                        Arguments = "/PID " + _nodeProcess.Id + " /T /F",
                        UseShellExecute = false,
                        CreateNoWindow = true
                    });
                    killer.WaitForExit(3000);
                }
            }
            catch { }
            _nodeProcess.Dispose();
            _nodeProcess = null;
        }
    }
}
