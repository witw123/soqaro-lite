using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

internal static class SfxProgram
{
    private const string BuildId = "__SOQARO_BUILD_ID__";

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        string baseRoot = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "SoqaroLite"
        );
        string appDir = Path.Combine(baseRoot, "app", BuildId);
        string dataDir = Path.Combine(baseRoot, "data");
        string markerFile = Path.Combine(appDir, ".extracted");
        string trayExe = Path.Combine(appDir, "Soqaro-Lite.exe");

        Directory.CreateDirectory(dataDir);

        if (File.Exists(markerFile) && File.Exists(trayExe))
        {
            LaunchTray(trayExe, dataDir);
            return;
        }

        using (var form = new ExtractForm(appDir, markerFile))
        {
            if (form.ShowDialog() == DialogResult.OK && File.Exists(trayExe))
            {
                LaunchTray(trayExe, dataDir);
            }
        }
    }

    private static void LaunchTray(string trayExe, string dataDir)
    {
        var psi = new ProcessStartInfo
        {
            FileName = trayExe,
            WorkingDirectory = Path.GetDirectoryName(trayExe),
            UseShellExecute = false
        };
        psi.EnvironmentVariables["SOQARO_DATA_DIR"] = dataDir;
        Process.Start(psi);
    }

    private sealed class ExtractForm : Form
    {
        private readonly string _appDir;
        private readonly string _markerFile;
        private readonly ProgressBar _bar;
        private readonly Label _label;

        public ExtractForm(string appDir, string markerFile)
        {
            _appDir = appDir;
            _markerFile = markerFile;

            Text = "Soqaro Lite";
            Width = 380;
            Height = 136;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(252, 252, 253);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            _label = new Label
            {
                Text = "首次启动，正在准备本地运行环境...",
                Left = 20,
                Top = 20,
                Width = 330,
                Height = 22,
                Font = new Font("Microsoft YaHei UI", 9.5f)
            };

            _bar = new ProgressBar
            {
                Left = 20,
                Top = 52,
                Width = 324,
                Height = 18,
                Minimum = 0,
                Maximum = 100,
                Value = 0
            };

            Controls.Add(_label);
            Controls.Add(_bar);

            Shown += async (s, e) => await ExtractAsync();
        }

        private async Task ExtractAsync()
        {
            try
            {
                await Task.Run(() =>
                {
                    if (Directory.Exists(_appDir))
                    {
                        Directory.Delete(_appDir, true);
                    }
                    Directory.CreateDirectory(_appDir);

                    var asm = Assembly.GetExecutingAssembly();
                    using (Stream resStream = asm.GetManifestResourceStream("payload.zip"))
                    {
                        if (resStream == null)
                        {
                            throw new InvalidOperationException("内置运行包损坏。");
                        }
                        using (var archive = new ZipArchive(resStream, ZipArchiveMode.Read))
                        {
                            int total = Math.Max(1, archive.Entries.Count);
                            int done = 0;
                            string fullBase = Path.GetFullPath(_appDir);

                            foreach (var entry in archive.Entries)
                            {
                                string destPath = Path.GetFullPath(Path.Combine(_appDir, entry.FullName));
                                if (!destPath.StartsWith(fullBase, StringComparison.OrdinalIgnoreCase))
                                {
                                    continue;
                                }
                                if (string.IsNullOrEmpty(entry.Name))
                                {
                                    Directory.CreateDirectory(destPath);
                                }
                                else
                                {
                                    Directory.CreateDirectory(Path.GetDirectoryName(destPath));
                                    entry.ExtractToFile(destPath, true);
                                }
                                done++;
                                int pct = (int)((done * 100L) / total);
                                if (done % 25 == 0 || done == total)
                                {
                                    BeginInvoke((Action)(() =>
                                    {
                                        _bar.Value = Math.Min(100, pct);
                                    }));
                                }
                            }
                        }
                    }

                    File.WriteAllText(_markerFile, BuildId);
                });

                DialogResult = DialogResult.OK;
                Close();
            }
            catch (Exception ex)
            {
                MessageBox.Show("初始化失败: " + ex.Message, "Soqaro Lite", MessageBoxButtons.OK, MessageBoxIcon.Error);
                DialogResult = DialogResult.Cancel;
                Close();
            }
        }
    }
}
