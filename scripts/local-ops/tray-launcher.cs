using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        int opsPort = 3099;
        int parsedOpsPort;
        if (int.TryParse(Environment.GetEnvironmentVariable("OPS_PORT"), out parsedOpsPort) && parsedOpsPort > 0)
        {
            opsPort = parsedOpsPort;
        }

        bool createdNew;
        using (var mutex = new Mutex(true, "Local\\SoqaroLiteUnified_" + opsPort, out createdNew))
        {
            if (!createdNew)
            {
                MessageBox.Show(
                    "Soqaro Lite 已在运行，请点击右下角系统托盘图标打开窗口。",
                    "Soqaro Lite",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
                return;
            }

            Application.Run(new MainLauncherForm(opsPort));
        }
    }
}

internal sealed class MainLauncherForm : Form
{
    private const string MeshPrefix = "soqaro-mesh://v1/";
    private const int GuestLocalPort = 13000;

    // Radix Dark Slate / Blue / Red palette
    private static readonly Color BgApp = Color.FromArgb(17, 17, 19);        // slate-1
    private static readonly Color BgSurface = Color.FromArgb(24, 25, 27);    // slate-2
    private static readonly Color BgControl = Color.FromArgb(33, 34, 37);    // slate-3
    private static readonly Color BorderSubtle = Color.FromArgb(54, 58, 63); // slate-6
    private static readonly Color TextMuted = Color.FromArgb(176, 180, 186); // slate-11
    private static readonly Color TextMain = Color.FromArgb(237, 238, 240);  // slate-12
    private static readonly Color AccentBlue = Color.FromArgb(0, 144, 255);  // blue-9
    private static readonly Color DangerRed = Color.FromArgb(229, 72, 77);   // red-9
    private static readonly Color ErrorText = Color.FromArgb(255, 149, 146); // red-11

    private readonly int _opsPort;
    private readonly string _baseDir;
    private readonly string _nodeExe;
    private readonly string _entryScript;
    private readonly string _easyTierExe;
    private readonly string _dataDir;
    private readonly string _lastJoinPath;

    // Mode tabs
    private readonly Button _tabHost;
    private readonly Button _tabJoin;
    private readonly Panel _hostPanel;
    private readonly Panel _joinPanel;

    // Host controls
    private readonly Button _btnHostToggle;
    private readonly Button _btnHostOpen;
    private readonly Button _btnHostOps;
    private readonly TextBox _txtInviteCode;
    private readonly Button _btnCopyInvite;
    private readonly Label _lblHostStatus;

    // Join controls
    private readonly TextBox _txtJoinInput;
    private readonly Button _btnJoinToggle;
    private readonly Button _btnJoinOpen;
    private readonly Label _lblJoinStatus;

    // Tray
    private readonly NotifyIcon _trayIcon;
    private readonly ToolStripMenuItem _trayOpenRoomItem;
    private readonly ToolStripMenuItem _trayOpenOpsItem;

    // Runtime state
    private Process _nodeProc;
    private Process _guestMeshProc;
    private volatile bool _hostBusy;
    private volatile bool _hostRunning;
    private volatile bool _joinBusy;
    private volatile bool _joinConnected;
    private volatile bool _exiting;
    private string _activeRoomUrl = "http://localhost:3000";
    private string _activeMode = "host"; // host | join

    public MainLauncherForm(int opsPort)
    {
        _opsPort = opsPort;
        _baseDir = AppDomain.CurrentDomain.BaseDirectory;
        _nodeExe = Path.Combine(_baseDir, "runtime", "node.exe");
        _entryScript = Path.Combine(_baseDir, "app", "scripts", "start-local.mjs");
        _easyTierExe = Path.Combine(_baseDir, "runtime", "easytier", "easytier-core.exe");

        string envDataDir = Environment.GetEnvironmentVariable("SOQARO_DATA_DIR");
        _dataDir = string.IsNullOrWhiteSpace(envDataDir)
            ? Path.Combine(_baseDir, "data")
            : Path.GetFullPath(envDataDir);
        Directory.CreateDirectory(_dataDir);
        _lastJoinPath = Path.Combine(_dataDir, "last-join.txt");

        Text = "Soqaro Lite";
        ClientSize = new Size(480, 306);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = BgApp;
        ForeColor = TextMain;
        Font = new Font("Microsoft YaHei UI", 9.5F, FontStyle.Regular);

        try
        {
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        }
        catch { }

        // Segmented mode switcher
        var tabBar = new Panel
        {
            Location = new Point(20, 18),
            Size = new Size(440, 38),
            BackColor = BgSurface
        };
        Controls.Add(tabBar);

        _tabHost = CreateTabButton("创建虚拟局域网", new Point(4, 4), new Size(214, 30));
        _tabHost.Click += (s, e) => SwitchMode("host");
        tabBar.Controls.Add(_tabHost);

        _tabJoin = CreateTabButton("加入虚拟局域网", new Point(222, 4), new Size(214, 30));
        _tabJoin.Click += (s, e) => SwitchMode("join");
        tabBar.Controls.Add(_tabJoin);

        // Host Panel
        _hostPanel = new Panel
        {
            Location = new Point(20, 68),
            Size = new Size(440, 218),
            BackColor = BgSurface
        };
        Controls.Add(_hostPanel);

        _btnHostToggle = CreateActionButton("创建网络", new Point(16, 18), new Size(132, 36), AccentBlue, Color.White);
        _btnHostToggle.Click += OnHostToggle;
        _hostPanel.Controls.Add(_btnHostToggle);

        _btnHostOpen = CreateSecondaryButton("打开音乐房", new Point(160, 18), new Size(124, 36));
        _btnHostOpen.Enabled = false;
        _btnHostOpen.Click += (s, e) => OpenUrl(_activeRoomUrl);
        _hostPanel.Controls.Add(_btnHostOpen);

        _btnHostOps = CreateSecondaryButton("运维控制台", new Point(296, 18), new Size(128, 36));
        _btnHostOps.Enabled = false;
        _btnHostOps.Click += (s, e) => OpenUrl("http://127.0.0.1:" + _opsPort);
        _hostPanel.Controls.Add(_btnHostOps);

        var lblInvite = new Label
        {
            Text = "联机码",
            Location = new Point(16, 70),
            AutoSize = true,
            ForeColor = TextMuted
        };
        _hostPanel.Controls.Add(lblInvite);

        _txtInviteCode = new TextBox
        {
            Location = new Point(16, 94),
            Size = new Size(330, 28),
            ReadOnly = true,
            BackColor = BgApp,
            ForeColor = TextMain,
            BorderStyle = BorderStyle.FixedSingle,
            Font = new Font("Consolas", 9F, FontStyle.Regular)
        };
        _hostPanel.Controls.Add(_txtInviteCode);

        _btnCopyInvite = CreateSecondaryButton("复制", new Point(354, 92), new Size(70, 28));
        _btnCopyInvite.Enabled = false;
        _btnCopyInvite.Click += OnCopyInvite;
        _hostPanel.Controls.Add(_btnCopyInvite);

        _lblHostStatus = new Label
        {
            Text = "启动本地音乐服务并建立虚拟局域网",
            Location = new Point(16, 138),
            Size = new Size(408, 64),
            ForeColor = TextMuted
        };
        _hostPanel.Controls.Add(_lblHostStatus);

        // Join Panel
        _joinPanel = new Panel
        {
            Location = new Point(20, 68),
            Size = new Size(440, 218),
            BackColor = BgSurface,
            Visible = false
        };
        Controls.Add(_joinPanel);

        var lblJoin = new Label
        {
            Text = "联机码或局域网地址",
            Location = new Point(16, 18),
            AutoSize = true,
            ForeColor = TextMuted
        };
        _joinPanel.Controls.Add(lblJoin);

        _txtJoinInput = new TextBox
        {
            Location = new Point(16, 42),
            Size = new Size(408, 28),
            BackColor = BgApp,
            ForeColor = TextMain,
            BorderStyle = BorderStyle.FixedSingle,
            Font = new Font("Consolas", 9.5F, FontStyle.Regular)
        };
        _joinPanel.Controls.Add(_txtJoinInput);

        _btnJoinToggle = CreateActionButton("加入网络", new Point(16, 84), new Size(132, 36), AccentBlue, Color.White);
        _btnJoinToggle.Click += OnJoinToggle;
        _joinPanel.Controls.Add(_btnJoinToggle);

        _btnJoinOpen = CreateSecondaryButton("打开音乐房", new Point(160, 84), new Size(124, 36));
        _btnJoinOpen.Enabled = false;
        _btnJoinOpen.Click += (s, e) => OpenUrl(_activeRoomUrl);
        _joinPanel.Controls.Add(_btnJoinOpen);

        _lblJoinStatus = new Label
        {
            Text = "粘贴联机码（soqaro-mesh://v1/...）或局域网地址",
            Location = new Point(16, 138),
            Size = new Size(408, 64),
            ForeColor = TextMuted
        };
        _joinPanel.Controls.Add(_lblJoinStatus);

        // Tray setup
        var trayMenu = new ContextMenuStrip();
        trayMenu.Items.Add("显示主窗口", null, (s, e) => ShowMainWindow());
        _trayOpenRoomItem = new ToolStripMenuItem("打开音乐房", null, (s, e) => OpenUrl(_activeRoomUrl));
        _trayOpenRoomItem.Enabled = false;
        trayMenu.Items.Add(_trayOpenRoomItem);
        _trayOpenOpsItem = new ToolStripMenuItem("打开运维控制台", null, (s, e) => OpenUrl("http://127.0.0.1:" + _opsPort));
        _trayOpenOpsItem.Enabled = false;
        trayMenu.Items.Add(_trayOpenOpsItem);
        trayMenu.Items.Add(new ToolStripSeparator());
        trayMenu.Items.Add("退出 Soqaro Lite", null, (s, e) => ExitApplication());

        _trayIcon = new NotifyIcon
        {
            Icon = Icon ?? SystemIcons.Application,
            Text = "Soqaro Lite",
            ContextMenuStrip = trayMenu,
            Visible = true
        };
        _trayIcon.DoubleClick += (s, e) => ShowMainWindow();

        PrefillJoinInput();
        SwitchMode("host");

        Resize += (s, e) =>
        {
            if (WindowState == FormWindowState.Minimized)
            {
                Hide();
            }
        };

        FormClosing += (s, e) =>
        {
            if (!_exiting && (_hostRunning || _joinConnected) && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                Hide();
                return;
            }
            ShutdownAll();
            if (_trayIcon != null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
            }
        };
    }

    private static Button CreateTabButton(string text, Point location, Size size)
    {
        var btn = new Button
        {
            Text = text,
            Location = location,
            Size = size,
            FlatStyle = FlatStyle.Flat,
            Cursor = Cursors.Hand
        };
        btn.FlatAppearance.BorderSize = 0;
        return btn;
    }

    private static Button CreateActionButton(string text, Point location, Size size, Color bg, Color fg)
    {
        var btn = new Button
        {
            Text = text,
            Location = location,
            Size = size,
            FlatStyle = FlatStyle.Flat,
            BackColor = bg,
            ForeColor = fg,
            Cursor = Cursors.Hand
        };
        btn.FlatAppearance.BorderSize = 0;
        return btn;
    }

    private static Button CreateSecondaryButton(string text, Point location, Size size)
    {
        var btn = new Button
        {
            Text = text,
            Location = location,
            Size = size,
            FlatStyle = FlatStyle.Flat,
            BackColor = BgControl,
            ForeColor = TextMain,
            Cursor = Cursors.Hand
        };
        btn.FlatAppearance.BorderColor = BorderSubtle;
        btn.FlatAppearance.BorderSize = 1;
        return btn;
    }

    private void SwitchMode(string mode)
    {
        if (_hostBusy || _hostRunning || _joinBusy || _joinConnected)
        {
            return;
        }
        _activeMode = mode == "join" ? "join" : "host";
        bool isHost = _activeMode == "host";
        _hostPanel.Visible = isHost;
        _joinPanel.Visible = !isHost;

        _tabHost.BackColor = isHost ? BgControl : BgSurface;
        _tabHost.ForeColor = isHost ? TextMain : TextMuted;
        _tabJoin.BackColor = !isHost ? BgControl : BgSurface;
        _tabJoin.ForeColor = !isHost ? TextMain : TextMuted;
    }

    private void PrefillJoinInput()
    {
        try
        {
            if (Clipboard.ContainsText())
            {
                string clip = Clipboard.GetText().Trim();
                if (clip.StartsWith(MeshPrefix, StringComparison.OrdinalIgnoreCase))
                {
                    _txtJoinInput.Text = clip;
                    return;
                }
            }
        }
        catch { }

        try
        {
            if (File.Exists(_lastJoinPath))
            {
                _txtJoinInput.Text = File.ReadAllText(_lastJoinPath, Encoding.UTF8).Trim();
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

    private void ExitApplication()
    {
        _exiting = true;
        ShutdownAll();
        if (_trayIcon != null)
        {
            _trayIcon.Visible = false;
        }
        Application.Exit();
    }

    private void SetHostStatus(string text, bool isError)
    {
        if (InvokeRequired)
        {
            BeginInvoke((Action)(() => SetHostStatus(text, isError)));
            return;
        }
        _lblHostStatus.Text = text;
        _lblHostStatus.ForeColor = isError ? ErrorText : TextMuted;
    }

    private void SetJoinStatus(string text, bool isError)
    {
        if (InvokeRequired)
        {
            BeginInvoke((Action)(() => SetJoinStatus(text, isError)));
            return;
        }
        _lblJoinStatus.Text = text;
        _lblJoinStatus.ForeColor = isError ? ErrorText : TextMuted;
    }

    private void RefreshUiState()
    {
        if (InvokeRequired)
        {
            BeginInvoke((Action)RefreshUiState);
            return;
        }

        bool anyActive = _hostBusy || _hostRunning || _joinBusy || _joinConnected;
        _tabHost.Enabled = !anyActive;
        _tabJoin.Enabled = !anyActive;

        // Host buttons
        if (_hostBusy)
        {
            _btnHostToggle.Text = "启动中...";
            _btnHostToggle.Enabled = false;
            _btnHostToggle.BackColor = BgControl;
        }
        else if (_hostRunning)
        {
            _btnHostToggle.Text = "停止服务";
            _btnHostToggle.Enabled = true;
            _btnHostToggle.BackColor = DangerRed;
        }
        else
        {
            _btnHostToggle.Text = "创建网络";
            _btnHostToggle.Enabled = true;
            _btnHostToggle.BackColor = AccentBlue;
        }
        _btnHostOpen.Enabled = _hostRunning;
        _btnHostOps.Enabled = _hostRunning;
        _btnCopyInvite.Enabled = _hostRunning && !string.IsNullOrWhiteSpace(_txtInviteCode.Text);

        // Join buttons
        _txtJoinInput.Enabled = !_joinBusy && !_joinConnected;
        if (_joinBusy)
        {
            _btnJoinToggle.Text = "连接中...";
            _btnJoinToggle.Enabled = false;
            _btnJoinToggle.BackColor = BgControl;
        }
        else if (_joinConnected)
        {
            _btnJoinToggle.Text = "断开连接";
            _btnJoinToggle.Enabled = true;
            _btnJoinToggle.BackColor = DangerRed;
        }
        else
        {
            _btnJoinToggle.Text = "加入网络";
            _btnJoinToggle.Enabled = true;
            _btnJoinToggle.BackColor = AccentBlue;
        }
        _btnJoinOpen.Enabled = _joinConnected;

        // Tray items
        _trayOpenRoomItem.Enabled = _hostRunning || _joinConnected;
        _trayOpenOpsItem.Enabled = _hostRunning;
    }

    // ==================== HOST MODE ====================

    private void OnHostToggle(object sender, EventArgs e)
    {
        if (_hostRunning)
        {
            _hostBusy = true;
            RefreshUiState();
            SetHostStatus("正在停止服务与虚拟局域网...", false);
            ThreadPool.QueueUserWorkItem(_ =>
            {
                StopHostRuntime();
                _hostRunning = false;
                _hostBusy = false;
                BeginInvoke((Action)(() => _txtInviteCode.Text = ""));
                RefreshUiState();
                SetHostStatus("已停止服务与虚拟局域网", false);
            });
            return;
        }

        if (!File.Exists(_nodeExe) || !File.Exists(_entryScript))
        {
            SetHostStatus("运行文件不完整，缺少 runtime\\node.exe 或 app\\scripts\\start-local.mjs", true);
            return;
        }

        _hostBusy = true;
        _hostRunning = false;
        _txtInviteCode.Text = "";
        RefreshUiState();
        SetHostStatus("正在启动本地服务...", false);

        ThreadPool.QueueUserWorkItem(_ => StartHostWorker());
    }

    private void StartHostWorker()
    {
        try
        {
            StopGuestMesh();
            StopHostRuntime();

            var psi = new ProcessStartInfo
            {
                FileName = _nodeExe,
                Arguments = "\"" + _entryScript + "\"",
                WorkingDirectory = Path.Combine(_baseDir, "app"),
                UseShellExecute = false,
                CreateNoWindow = true
            };
            psi.EnvironmentVariables["SOQARO_PORTABLE"] = "1";
            psi.EnvironmentVariables["SOQARO_DATA_DIR"] = _dataDir;
            psi.EnvironmentVariables["OPS_PORT"] = _opsPort.ToString();

            _nodeProc = Process.Start(psi);

            // Wait for service state == "running"
            DateTime deadline = DateTime.UtcNow.AddSeconds(60);
            string localUrl = "http://localhost:3000";
            bool serviceReady = false;

            while (DateTime.UtcNow < deadline)
            {
                if (_nodeProc == null || _nodeProc.HasExited)
                {
                    throw new InvalidOperationException("本地服务进程意外退出");
                }
                var status = FetchOpsStatus();
                if (status != null)
                {
                    string state = GetDictString(status, "state");
                    if (state == "running")
                    {
                        var urls = status.ContainsKey("urls") ? status["urls"] as Dictionary<string, object> : null;
                        string u = GetDictString(urls, "local");
                        if (!string.IsNullOrWhiteSpace(u)) localUrl = u;
                        serviceReady = true;
                        break;
                    }
                    if (state == "error")
                    {
                        string err = GetDictString(status, "lastError");
                        throw new InvalidOperationException(string.IsNullOrWhiteSpace(err) ? "本地服务启动失败" : err);
                    }
                }
                Thread.Sleep(500);
            }

            if (!serviceReady)
            {
                throw new TimeoutException("本地服务启动超时");
            }

            _activeRoomUrl = localUrl;
            SetHostStatus("本地服务已就绪，正在开启虚拟局域网联机...", false);

            // Auto-start EasyTier host mesh and read invite code
            string inviteCode = EnsureHostMeshStarted();

            _hostBusy = false;
            _hostRunning = true;
            BeginInvoke((Action)(() =>
            {
                _txtInviteCode.Text = inviteCode ?? "";
            }));
            RefreshUiState();

            if (!string.IsNullOrWhiteSpace(inviteCode))
            {
                SetHostStatus("虚拟局域网已建立，复制联机码发给成员即可加入", false);
            }
            else
            {
                SetHostStatus("本地服务已启动（局域网可用），虚拟局域网组件未就绪", false);
            }

            OpenUrl(_activeRoomUrl);
        }
        catch (Exception ex)
        {
            StopHostRuntime();
            _hostBusy = false;
            _hostRunning = false;
            RefreshUiState();
            SetHostStatus("启动失败: " + ex.Message, true);
        }
    }

    private string EnsureHostMeshStarted()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _opsPort + "/api/mesh/start");
            req.Method = "POST";
            req.ContentType = "application/json";
            req.Timeout = 8000;
            byte[] payload = Encoding.UTF8.GetBytes("{}");
            using (var stream = req.GetRequestStream())
            {
                stream.Write(payload, 0, payload.Length);
            }
            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                string body = reader.ReadToEnd();
                var serializer = new JavaScriptSerializer();
                var root = serializer.Deserialize<Dictionary<string, object>>(body);
                var status = root != null && root.ContainsKey("status") ? root["status"] as Dictionary<string, object> : null;
                var mesh = status != null && status.ContainsKey("mesh") ? status["mesh"] as Dictionary<string, object> : null;
                return GetDictString(mesh, "inviteCode");
            }
        }
        catch
        {
            return null;
        }
    }

    private Dictionary<string, object> FetchOpsStatus()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _opsPort + "/api/status");
            req.Timeout = 1500;
            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                string json = reader.ReadToEnd();
                var serializer = new JavaScriptSerializer();
                return serializer.Deserialize<Dictionary<string, object>>(json);
            }
        }
        catch
        {
            return null;
        }
    }

    private void OnCopyInvite(object sender, EventArgs e)
    {
        if (string.IsNullOrWhiteSpace(_txtInviteCode.Text)) return;
        try
        {
            Clipboard.SetText(_txtInviteCode.Text);
            SetHostStatus("已复制联机码，可直接粘贴发给好友", false);
        }
        catch
        {
            SetHostStatus("复制失败，请手动选中复制", true);
        }
    }

    // ==================== JOIN MODE ====================

    private void OnJoinToggle(object sender, EventArgs e)
    {
        if (_joinConnected)
        {
            StopGuestMesh();
            _joinConnected = false;
            _joinBusy = false;
            RefreshUiState();
            SetJoinStatus("已断开连接", false);
            return;
        }

        string raw = _txtJoinInput.Text.Trim();
        if (string.IsNullOrWhiteSpace(raw))
        {
            SetJoinStatus("请输入联机码或局域网地址", true);
            return;
        }

        try
        {
            File.WriteAllText(_lastJoinPath, raw, Encoding.UTF8);
        }
        catch { }

        _joinBusy = true;
        _joinConnected = false;
        RefreshUiState();

        if (raw.StartsWith(MeshPrefix, StringComparison.OrdinalIgnoreCase))
        {
            MeshInvite invite;
            try
            {
                invite = DecodeInviteCode(raw);
            }
            catch (Exception ex)
            {
                _joinBusy = false;
                RefreshUiState();
                SetJoinStatus(ex.Message, true);
                return;
            }
            SetJoinStatus("正在加入虚拟局域网...", false);
            ThreadPool.QueueUserWorkItem(_ => JoinMeshWorker(invite));
        }
        else
        {
            SetJoinStatus("正在连接局域网服务...", false);
            ThreadPool.QueueUserWorkItem(_ => JoinLanWorker(raw));
        }
    }

    private void JoinMeshWorker(MeshInvite invite)
    {
        try
        {
            if (!File.Exists(_easyTierExe))
            {
                throw new FileNotFoundException("缺少内置虚拟局域网组件 easytier-core.exe");
            }

            StopHostRuntime();
            StopGuestMesh();

            string safeHost = Regex.Replace(Environment.MachineName ?? "pc", "[^a-zA-Z0-9-]", "");
            if (string.IsNullOrEmpty(safeHost)) safeHost = "pc";
            if (safeHost.Length > 14) safeHost = safeHost.Substring(0, 14);
            string hostname = "soqaro-pc-" + safeHost;

            string forwardSpec = string.Format(
                "tcp://127.0.0.1:{0}/{1}:{2}",
                GuestLocalPort,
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

            _guestMeshProc = Process.Start(new ProcessStartInfo
            {
                FileName = _easyTierExe,
                Arguments = args,
                UseShellExecute = false,
                CreateNoWindow = true
            });

            string origin = "http://127.0.0.1:" + GuestLocalPort;
            bool ok = WaitForHttpHealth(origin + "/health", 30000, () => _guestMeshProc != null && !_guestMeshProc.HasExited);
            if (!ok)
            {
                bool exited = _guestMeshProc == null || _guestMeshProc.HasExited;
                StopGuestMesh();
                throw new TimeoutException(
                    exited
                        ? "虚拟局域网组件异常退出，请检查联机码是否正确"
                        : "连接超时，请确认房主已创建虚拟局域网并保持在线"
                );
            }

            _activeRoomUrl = origin;
            _joinBusy = false;
            _joinConnected = true;
            RefreshUiState();
            SetJoinStatus("已加入虚拟局域网，本地入口 " + origin, false);
            OpenUrl(_activeRoomUrl);
        }
        catch (Exception ex)
        {
            StopGuestMesh();
            _joinBusy = false;
            _joinConnected = false;
            RefreshUiState();
            SetJoinStatus("加入失败: " + ex.Message, true);
        }
    }

    private void JoinLanWorker(string rawInput)
    {
        try
        {
            string withScheme = Regex.IsMatch(rawInput, "^https?://", RegexOptions.IgnoreCase)
                ? rawInput
                : "http://" + rawInput;
            Uri uri = new Uri(withScheme);
            string origin = uri.GetLeftPart(UriPartial.Authority);

            bool ok = WaitForHttpHealth(origin + "/health", 5000, () => true);
            if (!ok)
            {
                throw new InvalidOperationException("无法连接到 " + origin + "，请确认房主已启动且在同一局域网内");
            }

            _activeRoomUrl = origin;
            _joinBusy = false;
            _joinConnected = true;
            RefreshUiState();
            SetJoinStatus("已连接局域网服务 " + origin, false);
            OpenUrl(_activeRoomUrl);
        }
        catch (Exception ex)
        {
            _joinBusy = false;
            _joinConnected = false;
            RefreshUiState();
            SetJoinStatus(ex.Message, true);
        }
    }

    // ==================== HELPERS ====================

    private static bool WaitForHttpHealth(string healthUrl, int timeoutMs, Func<bool> keepWaiting)
    {
        DateTime deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (DateTime.UtcNow < deadline)
        {
            if (!keepWaiting()) return false;
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(healthUrl);
                req.Timeout = 1500;
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    if ((int)resp.StatusCode < 500) return true;
                }
            }
            catch { }
            Thread.Sleep(450);
        }
        return false;
    }

    private static string GetDictString(Dictionary<string, object> dict, string key)
    {
        if (dict == null || !dict.ContainsKey(key) || dict[key] == null) return "";
        return Convert.ToString(dict[key]);
    }

    private static void OpenUrl(string target)
    {
        if (string.IsNullOrWhiteSpace(target)) return;
        try
        {
            Process.Start(new ProcessStartInfo { FileName = target, UseShellExecute = true });
        }
        catch { }
    }

    private void StopHostRuntime()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _opsPort + "/api/control/stop");
            req.Method = "POST";
            req.Timeout = 3000;
            using (req.GetResponse()) { }
        }
        catch { }

        KillProcessTree(ref _nodeProc);
    }

    private void StopGuestMesh()
    {
        KillProcessTree(ref _guestMeshProc);
    }

    private void ShutdownAll()
    {
        StopGuestMesh();
        StopHostRuntime();
    }

    private static void KillProcessTree(ref Process procField)
    {
        Process proc = procField;
        procField = null;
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

    private static MeshInvite DecodeInviteCode(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw) || !raw.StartsWith(MeshPrefix, StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException("联机码格式无效，需以 soqaro-mesh://v1/ 开头");
        }
        string b64 = raw.Substring(MeshPrefix.Length).Trim().Replace('-', '+').Replace('_', '/');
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

        string n = GetDictString(dict, "n").Trim();
        string s = GetDictString(dict, "s").Trim();
        string r = GetDictString(dict, "r").Trim();
        string h = GetDictString(dict, "h").Trim();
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
            NetworkName = n,
            NetworkSecret = s,
            HostPort = p,
            RelayUrl = string.IsNullOrWhiteSpace(r) ? "tcp://public.easytier.cn:11010" : r,
            HostIp = string.IsNullOrWhiteSpace(h) ? "10.144.145.1" : h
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
