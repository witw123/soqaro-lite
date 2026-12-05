using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class JoinProgram
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        bool createdNew;
        using (var mutex = new Mutex(true, "Local\\SoqaroJoinClientMutex", out createdNew))
        {
            if (!createdNew)
            {
                try
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = "http://127.0.0.1:13000",
                        UseShellExecute = true
                    });
                }
                catch { }
                return;
            }

            Application.Run(new JoinForm());
        }
    }
}

internal sealed class JoinForm : Form
{
    private const string Prefix = "soqaro-mesh://v1/";
    private const int LocalPort = 13000;
    private const string EasyTierVersion = "v2.6.4";

    private readonly string _appDir;
    private readonly string _lastCodePath;
    private readonly string _coreExePath;

    private readonly TextBox _codeInput;
    private readonly Button _btnConnect;
    private readonly Button _btnOpen;
    private readonly Label _statusLabel;
    private readonly NotifyIcon _trayIcon;

    private Process _easyTierProc;
    private volatile bool _connecting;
    private volatile bool _connected;
    private volatile bool _closing;

    public JoinForm()
    {
        _appDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "SoqaroJoin"
        );
        Directory.CreateDirectory(_appDir);
        _lastCodePath = Path.Combine(_appDir, "last-code.txt");
        _coreExePath = Path.Combine(_appDir, EasyTierVersion, "easytier-core.exe");

        Text = "Soqaro Join";
        ClientSize = new Size(460, 220);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(17, 17, 19);
        ForeColor = Color.FromArgb(238, 238, 240);
        Font = new Font("Microsoft YaHei UI", 9.5F, FontStyle.Regular);

        try
        {
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        }
        catch { }

        var titleLabel = new Label
        {
            Text = "联机码",
            Location = new Point(20, 20),
            AutoSize = true,
            ForeColor = Color.FromArgb(180, 184, 192)
        };
        Controls.Add(titleLabel);

        _codeInput = new TextBox
        {
            Location = new Point(20, 44),
            Size = new Size(420, 28),
            BackColor = Color.FromArgb(24, 25, 27),
            ForeColor = Color.FromArgb(238, 238, 240),
            BorderStyle = BorderStyle.FixedSingle,
            Font = new Font("Consolas", 9.5F, FontStyle.Regular)
        };
        Controls.Add(_codeInput);

        _btnConnect = new Button
        {
            Text = "连接房间",
            Location = new Point(20, 86),
            Size = new Size(116, 34),
            FlatStyle = FlatStyle.Flat,
            BackColor = Color.FromArgb(0, 144, 255),
            ForeColor = Color.White,
            Cursor = Cursors.Hand
        };
        _btnConnect.FlatAppearance.BorderSize = 0;
        _btnConnect.Click += OnConnectToggle;
        Controls.Add(_btnConnect);

        _btnOpen = new Button
        {
            Text = "打开音乐房",
            Location = new Point(148, 86),
            Size = new Size(116, 34),
            FlatStyle = FlatStyle.Flat,
            BackColor = Color.FromArgb(33, 34, 37),
            ForeColor = Color.FromArgb(238, 238, 240),
            Enabled = false,
            Cursor = Cursors.Hand
        };
        _btnOpen.FlatAppearance.BorderColor = Color.FromArgb(54, 58, 63);
        _btnOpen.FlatAppearance.BorderSize = 1;
        _btnOpen.Click += (s, e) => OpenMusicRoom();
        Controls.Add(_btnOpen);

        _statusLabel = new Label
        {
            Text = "粘贴房主分享的联机码后点击连接",
            Location = new Point(20, 138),
            Size = new Size(420, 62),
            ForeColor = Color.FromArgb(180, 184, 192)
        };
        Controls.Add(_statusLabel);

        var trayMenu = new ContextMenuStrip();
        trayMenu.Items.Add("显示窗口", null, (s, e) => ShowMainWindow());
        trayMenu.Items.Add("打开音乐房", null, (s, e) => OpenMusicRoom());
        trayMenu.Items.Add(new ToolStripSeparator());
        trayMenu.Items.Add("断开并退出", null, (s, e) =>
        {
            _closing = true;
            StopEasyTier();
            _trayIcon.Visible = false;
            Application.Exit();
        });

        _trayIcon = new NotifyIcon
        {
            Icon = Icon ?? SystemIcons.Application,
            Text = "Soqaro Join",
            ContextMenuStrip = trayMenu,
            Visible = true
        };
        _trayIcon.DoubleClick += (s, e) => ShowMainWindow();

        PrefillCode();

        Resize += (s, e) =>
        {
            if (WindowState == FormWindowState.Minimized)
            {
                Hide();
            }
        };

        FormClosing += (s, e) =>
        {
            if (!_closing && _connected && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                Hide();
                return;
            }
            StopEasyTier();
            if (_trayIcon != null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
            }
        };
    }

    private void PrefillCode()
    {
        try
        {
            if (Clipboard.ContainsText())
            {
                string clip = Clipboard.GetText().Trim();
                if (clip.StartsWith(Prefix, StringComparison.OrdinalIgnoreCase))
                {
                    _codeInput.Text = clip;
                    return;
                }
            }
        }
        catch { }

        try
        {
            if (File.Exists(_lastCodePath))
            {
                _codeInput.Text = File.ReadAllText(_lastCodePath, Encoding.UTF8).Trim();
            }
        }
        catch { }
    }

    private void ShowMainWindow()
    {
        Show();
        WindowState = FormWindowState.Normal;
        Activate();
    }

    private void SetStatus(string text, bool isError)
    {
        if (InvokeRequired)
        {
            BeginInvoke((Action)(() => SetStatus(text, isError)));
            return;
        }
        _statusLabel.Text = text;
        _statusLabel.ForeColor = isError
            ? Color.FromArgb(255, 149, 146)
            : Color.FromArgb(180, 184, 192);
    }

    private void UpdateButtons()
    {
        if (InvokeRequired)
        {
            BeginInvoke((Action)UpdateButtons);
            return;
        }
        _codeInput.Enabled = !_connecting && !_connected;
        _btnOpen.Enabled = _connected;
        if (_connecting)
        {
            _btnConnect.Text = "连接中...";
            _btnConnect.Enabled = false;
            _btnConnect.BackColor = Color.FromArgb(46, 49, 53);
        }
        else if (_connected)
        {
            _btnConnect.Text = "断开连接";
            _btnConnect.Enabled = true;
            _btnConnect.BackColor = Color.FromArgb(229, 72, 77);
        }
        else
        {
            _btnConnect.Text = "连接房间";
            _btnConnect.Enabled = true;
            _btnConnect.BackColor = Color.FromArgb(0, 144, 255);
        }
    }

    private void OnConnectToggle(object sender, EventArgs e)
    {
        if (_connected)
        {
            StopEasyTier();
            _connected = false;
            _connecting = false;
            UpdateButtons();
            SetStatus("已断开连接", false);
            return;
        }

        string rawCode = _codeInput.Text.Trim();
        MeshInvite invite;
        try
        {
            invite = DecodeInviteCode(rawCode);
        }
        catch (Exception ex)
        {
            SetStatus(ex.Message, true);
            return;
        }

        try
        {
            File.WriteAllText(_lastCodePath, rawCode, Encoding.UTF8);
        }
        catch { }

        _connecting = true;
        _connected = false;
        UpdateButtons();
        SetStatus("正在建立虚拟局域网连接...", false);

        ThreadPool.QueueUserWorkItem(_ => ConnectWorker(invite));
    }

    private void ConnectWorker(MeshInvite invite)
    {
        try
        {
            EnsureCoreExtracted();
            StopEasyTier();

            string safeHost = Regex.Replace(Environment.MachineName ?? "pc", "[^a-zA-Z0-9-]", "");
            if (string.IsNullOrEmpty(safeHost)) safeHost = "pc";
            if (safeHost.Length > 14) safeHost = safeHost.Substring(0, 14);
            string hostname = "soqaro-pc-" + safeHost;

            string forwardSpec = string.Format(
                "tcp://127.0.0.1:{0}/{1}:{2}",
                LocalPort,
                invite.HostIp,
                invite.HostPort
            );

            string args = string.Format(
                "--no-tun --use-smoltcp true --dhcp --hostname \"{0}\" --network-name \"{1}\" --network-secret \"{2}\" -p \"{3}\" --port-forward \"{4}\"",
                hostname,
                invite.NetworkName,
                invite.NetworkSecret,
                invite.RelayUrl,
                forwardSpec
            );

            var psi = new ProcessStartInfo
            {
                FileName = _coreExePath,
                Arguments = args,
                UseShellExecute = false,
                CreateNoWindow = true
            };

            _easyTierProc = Process.Start(psi);

            bool ok = WaitForRoomHealth(30000);
            if (!ok)
            {
                bool exited = _easyTierProc == null || _easyTierProc.HasExited;
                StopEasyTier();
                _connecting = false;
                _connected = false;
                UpdateButtons();
                SetStatus(
                    exited
                        ? "虚拟局域网组件异常退出，请检查联机码是否正确"
                        : "连接超时，请确认房主已开启虚拟局域网联机",
                    true
                );
                return;
            }

            _connecting = false;
            _connected = true;
            UpdateButtons();
            SetStatus("已连接，本地入口 http://127.0.0.1:" + LocalPort, false);
            OpenMusicRoom();
        }
        catch (Exception ex)
        {
            StopEasyTier();
            _connecting = false;
            _connected = false;
            UpdateButtons();
            SetStatus("连接失败: " + ex.Message, true);
        }
    }

    private void EnsureCoreExtracted()
    {
        if (File.Exists(_coreExePath) && new FileInfo(_coreExePath).Length > 1024 * 1024)
        {
            return;
        }
        Directory.CreateDirectory(Path.GetDirectoryName(_coreExePath));
        Assembly asm = Assembly.GetExecutingAssembly();
        using (Stream stream = asm.GetManifestResourceStream("easytier-core.exe"))
        {
            if (stream == null)
            {
                throw new InvalidOperationException("缺少内置 easytier-core.exe 资源");
            }
            string tmpPath = _coreExePath + ".tmp";
            using (FileStream fs = File.Create(tmpPath))
            {
                stream.CopyTo(fs);
            }
            if (File.Exists(_coreExePath)) File.Delete(_coreExePath);
            File.Move(tmpPath, _coreExePath);
        }
    }

    private bool WaitForRoomHealth(int timeoutMs)
    {
        DateTime deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (DateTime.UtcNow < deadline)
        {
            if (_easyTierProc == null || _easyTierProc.HasExited)
            {
                return false;
            }
            try
            {
                var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + LocalPort + "/health");
                req.Timeout = 1500;
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    if ((int)resp.StatusCode < 500) return true;
                }
            }
            catch { }
            Thread.Sleep(500);
        }
        return false;
    }

    private void StopEasyTier()
    {
        Process proc = _easyTierProc;
        _easyTierProc = null;
        if (proc == null) return;
        try
        {
            if (!proc.HasExited)
            {
                var killer = Process.Start(new ProcessStartInfo
                {
                    FileName = "taskkill",
                    Arguments = "/PID " + proc.Id + " /T /F",
                    UseShellExecute = false,
                    CreateNoWindow = true
                });
                if (killer != null) killer.WaitForExit(3000);
            }
        }
        catch { }
        try { proc.Dispose(); } catch { }
    }

    private void OpenMusicRoom()
    {
        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = "http://127.0.0.1:" + LocalPort,
                UseShellExecute = true
            });
        }
        catch { }
    }

    private static MeshInvite DecodeInviteCode(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw) || !raw.StartsWith(Prefix, StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("联机码格式无效，需以 soqaro-mesh://v1/ 开头");
        }
        string b64 = raw.Substring(Prefix.Length).Trim().Replace('-', '+').Replace('_', '/');
        int mod = b64.Length % 4;
        if (mod > 0) b64 += new string('=', 4 - mod);

        string json;
        try
        {
            byte[] bytes = Convert.FromBase64String(b64);
            json = Encoding.UTF8.GetString(bytes);
        }
        catch
        {
            throw new ArgumentException("联机码解码失败");
        }

        var serializer = new JavaScriptSerializer();
        var dict = serializer.Deserialize<Dictionary<string, object>>(json);
        if (dict == null) throw new ArgumentException("联机码内容无效");

        string n = dict.ContainsKey("n") ? Convert.ToString(dict["n"]) : "";
        string s = dict.ContainsKey("s") ? Convert.ToString(dict["s"]) : "";
        string r = dict.ContainsKey("r") ? Convert.ToString(dict["r"]) : "tcp://public.easytier.cn:11010";
        string h = dict.ContainsKey("h") ? Convert.ToString(dict["h"]) : "10.144.145.1";
        int p = dict.ContainsKey("p") ? Convert.ToInt32(dict["p"]) : 3000;

        if (string.IsNullOrWhiteSpace(n) || string.IsNullOrWhiteSpace(s))
        {
            throw new ArgumentException("联机码缺少网络凭据");
        }
        if (p < 1 || p > 65535)
        {
            throw new ArgumentException("联机码端口无效");
        }

        return new MeshInvite
        {
            NetworkName = n.Trim(),
            NetworkSecret = s.Trim(),
            HostPort = p,
            RelayUrl = string.IsNullOrWhiteSpace(r) ? "tcp://public.easytier.cn:11010" : r.Trim(),
            HostIp = string.IsNullOrWhiteSpace(h) ? "10.144.145.1" : h.Trim()
        };
    }

    private sealed class MeshInvite
    {
        public string NetworkName;
        public string NetworkSecret;
        public int HostPort;
        public string RelayUrl;
        public string HostIp;
    }
}
