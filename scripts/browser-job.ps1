$ErrorActionPreference = 'Stop'
# Join the job before starting the browser. Windows closes the non-inheritable
# handle when this helper exits, including when Node times it out.
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class BrowserJob {
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job, int type, byte[] info, int length);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    public static void Join() {
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION.BasicLimitInformation.LimitFlags
        byte[] info = new byte[IntPtr.Size == 8 ? 144 : 112];
        BitConverter.GetBytes(0x2000).CopyTo(info, 16); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (job == IntPtr.Zero || !SetInformationJobObject(job, 9, info, info.Length)
            || !AssignProcessToJobObject(job, System.Diagnostics.Process.GetCurrentProcess().Handle))
            throw new Win32Exception();
    }
}
'@
[BrowserJob]::Join()
$start = New-Object System.Diagnostics.ProcessStartInfo
$start.UseShellExecute = $false
$start.FileName = $args[0]
$start.Arguments = ($args[1..($args.Length-1)] | ForEach-Object { '"' + $_ + '"' }) -join ' '
$browser = [System.Diagnostics.Process]::Start($start)
# Node keeps stdin open until the test finishes. EOF means the runner went away.
$inputStream = [Console]::OpenStandardInput()
$closed = $inputStream.ReadAsync((New-Object byte[] 1), 0, 1)
while (!$browser.WaitForExit(200)) {
    if ($closed.IsCompleted) { exit 1 }
}
exit $browser.ExitCode
