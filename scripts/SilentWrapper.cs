using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;

class SilentWrapper {
    static void Main(string[] args) {
        // Get the directory of the current executable
        string exeDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        string scriptPath = Path.Combine(exeDir, "sound-hook.ps1");

        // Construct arguments for powershell.exe
        // We enclose the script path in quotes in case there are spaces in the path
        string psArgs = "-ExecutionPolicy Bypass -File \"" + scriptPath + "\"";
        
        // Append all incoming arguments
        foreach (string arg in args) {
            // If the argument has spaces or special characters, we can pass it along
            // Simple check: if it contains space, wrap in quotes
            if (arg.Contains(" ")) {
                psArgs += " \"" + arg.Replace("\"", "\\\"") + "\"";
            } else {
                psArgs += " " + arg;
            }
        }

        // Resolve absolute path to powershell.exe to bypass path resolution issues in sandbox
        string powershellPath = "powershell.exe";
        string system32 = Environment.GetFolderPath(Environment.SpecialFolder.System);
        string defaultPs = Path.Combine(system32, @"WindowsPowerShell\v1.0\powershell.exe");
        if (File.Exists(defaultPs)) {
            powershellPath = defaultPs;
        }

        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = powershellPath;
        psi.Arguments = psArgs;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true; // No console window will be created
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;

        string parentDir = Path.GetDirectoryName(exeDir); // Workspace root folder
        string errorLogPath = Path.Combine(parentDir, "wrapper_error.log");

        try {
            using (Process process = Process.Start(psi)) {
                string output = process.StandardOutput.ReadToEnd();
                string error = process.StandardError.ReadToEnd();
                process.WaitForExit();

                Console.Write(output);
                if (!string.IsNullOrEmpty(error)) {
                    Console.Error.Write(error);
                    try {
                        File.AppendAllText(errorLogPath, "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] PS Error: " + error + Environment.NewLine);
                    } catch {}
                }
            }
        } catch (Exception ex) {
            Console.Error.Write(ex.ToString());
            try {
                File.AppendAllText(errorLogPath, "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] Ex: " + ex.ToString() + Environment.NewLine);
            } catch {}
        }
    }
}
