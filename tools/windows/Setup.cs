using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("MCL(micombatlog)安装程序")]
[assembly: AssemblyProduct("MCL(micombatlog)")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Setup {
    const string Title = "MCL(micombatlog)";
    static void Shortcut(string folder, string exe) {
        Directory.CreateDirectory(folder);
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link = shell.CreateShortcut(Path.Combine(folder, Title + ".lnk"));
        link.TargetPath = exe;
        link.WorkingDirectory = Path.GetDirectoryName(exe);
        link.IconLocation = exe + ",0";
        link.Description = "打开MCL(micombatlog)";
        link.Save();
    }
    static string Deploy(string root) {
        Directory.CreateDirectory(root);
        using (var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("MCL.zip"))
        using (var sha = SHA256.Create()) {
            string tag = BitConverter.ToString(sha.ComputeHash(payload), 0, 8).Replace("-", "");
            string dest = Path.Combine(root, "app-" + tag);
            string exe = Path.Combine(dest, "MCL.exe");
            if (File.Exists(exe) && File.Exists(Path.Combine(dest, "installed.flag"))) return exe;
            if (Directory.Exists(dest)) throw new IOException("安装目录不完整，请先移走此文件夹后重试。\n" + dest);
            string temp = Path.Combine(root, "install-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temp);
            payload.Position = 0;
            using (var zip = new ZipArchive(payload, ZipArchiveMode.Read)) {
                zip.ExtractToDirectory(temp);
            }
            string folder = Path.Combine(temp, "MCL");
            foreach (string line in File.ReadLines(Path.Combine(folder, "SHA256SUMS.txt"))) {
                string path = Path.GetFullPath(Path.Combine(folder, line.Substring(66)));
                if (!path.StartsWith(folder + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("安装清单路径无效");
                using (var stream = File.OpenRead(path)) {
                    string hex = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
                    if (!hex.Equals(line.Substring(0, 64), StringComparison.OrdinalIgnoreCase))
                        throw new IOException("文件校验失败，请重新获取安装包。\n" + Path.GetFileName(path));
                }
            }
            File.WriteAllText(Path.Combine(folder, "installed.flag"), tag);
            Directory.Move(folder, dest);
            Directory.Delete(temp);
            return exe;
        }
    }

    [STAThread]
    static int Main(string[] args) {
        // Integration checks use an isolated parent folder and a local shortcut.
        if (args.Length == 2 && args[0] == "--stage") {
            try {
                var root = Path.GetFullPath(args[1]);
                var exe = Deploy(root);
                Shortcut(Path.Combine(root, "shortcuts"), exe);
                return 0;
            } catch (Exception e) { Console.Error.WriteLine(e); return 1; }
        }
        Application.EnableVisualStyles();
        string location = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"RaidLedger");
        bool first;
        using (var mutex = new Mutex(true, @"Local\RaidLedger-Setup", out first))
        using (var form = new Form()) {
            if (!first) return 0;
            form.Text = Title + "  ·  安装";
            form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            form.AutoScaleMode = AutoScaleMode.Dpi;
            form.FormBorderStyle = FormBorderStyle.FixedDialog;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.ControlBox = false;
            form.ClientSize = new Size(500, 145);
            form.BackColor = Color.FromArgb(21,27,37);
            form.Controls.Add(new Label { Text = "正在安装MCL(micombatlog)", Font = new Font("Microsoft YaHei UI",14,FontStyle.Bold), ForeColor = Color.FromArgb(240,202,137), Left = 24, Top = 19, Width = 454, Height = 34 });
            form.Controls.Add(new Label { Text = "安装完成后将创建快捷方式并打开浏览器。", Font = new Font("Microsoft YaHei UI",10), ForeColor = Color.WhiteSmoke, Left = 24, Top = 61, Width = 454, Height = 30 });
            form.Controls.Add(new ProgressBar { Style = ProgressBarStyle.Marquee, Left = 24, Top = 105, Width = 416, Height = 9 });
            form.Shown += async delegate {
                try {
                    string exe = await Task.Run(() => Deploy(location));
                    try {
                        Shortcut(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), exe);
                        Shortcut(Environment.GetFolderPath(Environment.SpecialFolder.Programs), exe);
                    } catch {
                        MessageBox.Show("软件已安装，但快捷方式创建不完整。可直接打开\n" + exe, Title);
                    }
                    Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = Path.GetDirectoryName(exe), UseShellExecute = false });
                } catch (Exception e) {
                    MessageBox.Show("安装未完成，请检查磁盘空间或改用免安装版。\n\n" + e.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    Environment.ExitCode = 1;
                } finally { form.Close(); }
            };
            Application.Run(form);
        }
        return Environment.ExitCode;
    }
}
