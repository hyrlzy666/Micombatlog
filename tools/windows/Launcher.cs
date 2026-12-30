using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("MCL(micombatlog)")]
[assembly: AssemblyProduct("MCL(micombatlog)")]
[assembly: AssemblyVersion("1.1.0.0")]

static class Launcher {
    const string Title = "MCL(micombatlog)";
    static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string App = Path.Combine(Root, "app");
    static readonly string Data = Path.GetFullPath(Path.Combine(Root, File.Exists(Path.Combine(Root, "installed.flag")) ? @"..\data" : "data"));
    static readonly bool NoOpen = Environment.GetEnvironmentVariable("RAID_NO_OPEN") == "1";
    static string url;

    static void Alert(string s) {
        if (!NoOpen) MessageBox.Show(s, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
    static void Open(string target) {
        if (NoOpen) return;
        try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); }
        catch { Alert("请手动打开 " + target); }
    }
    static string Instance() {
        using (var hash = SHA256.Create()) {
            return @"Local\RaidLedger-" + BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(Data.ToUpperInvariant())));
        }
    }

    [STAThread]
    static int Main() {
        Application.EnableVisualStyles();
        try {
            bool first;
            using (var activate = new EventWaitHandle(false, EventResetMode.AutoReset, Instance(), out first)) {
                if (!first) { activate.Set(); return 0; }
                return Run(activate);
            }
        } catch (Exception e) {
            Alert("启动失败。请确认程序已完整解压，且目录可写。\n\n" + e.Message);
            return 1;
        }
    }
    static int Run(EventWaitHandle activate) {
        int port;
        if (!int.TryParse(Environment.GetEnvironmentVariable("RAID_LEDGER_PORT"), out port) || port < 1024 || port > 65535) port = 49327;
        url = "http://127.0.0.1:" + port + "/";
        Directory.CreateDirectory(Data);
        var info = new ProcessStartInfo(Path.Combine(App, @"runtime\node.exe"), "server.mjs --desktop") {
            WorkingDirectory = App, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        info.EnvironmentVariables["BOOK_DIR"] = Data;
        info.EnvironmentVariables["PORT"] = port.ToString();
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables.Remove("NODE_PATH");
        info.EnvironmentVariables["NODE_USE_ENV_PROXY"] = "1";

        using (var server = new Process { StartInfo = info })
        using (var menu = new ContextMenuStrip())
        using (var tray = new NotifyIcon())
        using (var timer = new System.Windows.Forms.Timer { Interval = 250 })
        using (var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath)) {
            var errors = new StringBuilder();
            server.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) {
                if (e.Data != null) lock (errors) { if (errors.Length < 1500) errors.AppendLine(e.Data); }
            };
            server.Start();
            server.BeginErrorReadLine();
            try {
                var line = server.StandardOutput.ReadLineAsync();
                if (!line.Wait(20000) || line.Result == null || !line.Result.Contains(url)) {
                    server.WaitForExit(1000);
                    Alert("无法启动本机账簿。请检查是否有其他版本占用端口 " + port + "。\n\n" + errors);
                    return 2;
                }
                server.StandardOutput.ReadToEndAsync();
                menu.Items.Add("打开MCL(micombatlog)", null, delegate { Open(url); });
                menu.Items.Add("打开数据目录", null, delegate { Open(Data); });
                menu.Items.Add("打开游戏插件目录", null, delegate { Open(Path.Combine(Root, "AddOns")); });
                menu.Items.Add("使用说明", null, delegate { Open(Path.Combine(Root, "使用说明.txt")); });
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add("停止服务并退出", null, delegate { Application.ExitThread(); });
                tray.Icon = icon;
                tray.Text = Title + "  ·  " + url;
                tray.ContextMenuStrip = menu;
                tray.DoubleClick += delegate { Open(url); };
                tray.Visible = !NoOpen;
                timer.Tick += delegate {
                    if (server.HasExited) {
                        if (server.ExitCode != 0) Alert("本机服务已退出，请重新打开MCL(micombatlog)。\n" + errors);
                        Application.ExitThread();
                    } else if (activate.WaitOne(0)) Open(url);
                };
                timer.Start();
                Open(url);
                Application.Run();
                return 0;
            } finally {
                tray.Visible = false;
                if (!server.HasExited) {
                    server.StandardInput.Close();
                    server.WaitForExit(5000);
                }
            }
        }
    }
}
