# Runs a program in Windows' own pseudo-console: its screen goes to stdout, keys come from stdin.
# At the end stderr says "exit:" and the program's exit code. Windows PowerShell 5.1 compiles C# 5 only.
# The steps are those of https://learn.microsoft.com/windows/console/creating-a-pseudoconsole-session
param([string]$CommandLine64, [int]$Columns, [int]$Rows, [string]$Pace)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# Without -IgnoreWarnings a field that only Windows fills would count as an error.
Add-Type -IgnoreWarnings -TypeDefinition @'
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public static class PseudoConsole
{
    const int SlowBytes = 300;
    const int SlowPause = 20;
    const uint ExtendedStartupInfo = 0x00080000;
    const int UseStdHandles = 0x00000100;
    static readonly IntPtr PseudoConsoleAttribute = new IntPtr(0x00020016);

    [StructLayout(LayoutKind.Sequential)]
    struct Coord { public short X; public short Y; }

    [StructLayout(LayoutKind.Sequential)]
    struct StartupInfo
    {
        public int Size;
        public IntPtr Reserved, Desktop, Title;
        public int X, Y, XSize, YSize, XCountChars, YCountChars, FillAttribute, Flags;
        public short ShowWindow, ReservedSize;
        public IntPtr ReservedBytes, StdInput, StdOutput, StdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct StartupInfoEx { public StartupInfo Info; public IntPtr Attributes; }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInformation { public IntPtr Process, Thread; public int ProcessId, ThreadId; }

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CreatePipe(out SafeFileHandle read, out SafeFileHandle write, IntPtr security, int size);

    [DllImport("kernel32.dll")]
    static extern int CreatePseudoConsole(Coord size, SafeFileHandle input, SafeFileHandle output, uint flags, out IntPtr console);

    [DllImport("kernel32.dll")]
    static extern void ClosePseudoConsole(IntPtr console);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returnSize);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "CreateProcessW")]
    static extern bool CreateProcess(string program, StringBuilder commandLine, IntPtr processSecurity, IntPtr threadSecurity,
        bool inheritHandles, uint flags, IntPtr environment, string folder, ref StartupInfoEx startup, out ProcessInformation process);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetExitCodeProcess(IntPtr process, out uint code);

    static void Check(bool worked) { if (!worked) throw new Win32Exception(Marshal.GetLastWin32Error()); }

    public static long Run(string commandLine, short columns, short rows, bool slow)
    {
        SafeFileHandle keysRead, keysWrite, screenRead, screenWrite;
        Check(CreatePipe(out keysRead, out keysWrite, IntPtr.Zero, 0));
        Check(CreatePipe(out screenRead, out screenWrite, IntPtr.Zero, 0));
        Coord size = new Coord();
        size.X = columns;
        size.Y = rows;
        IntPtr console;
        Marshal.ThrowExceptionForHR(CreatePseudoConsole(size, keysRead, screenWrite, 0, out console));

        IntPtr process = Start(commandLine, console);
        keysRead.Close();
        screenWrite.Close();

        Thread typing = new Thread(delegate() { PassKeys(new FileStream(keysWrite, FileAccess.Write, 1)); });
        typing.IsBackground = true;
        typing.Start();
        Thread showing = new Thread(delegate() { PassScreen(new FileStream(screenRead, FileAccess.Read, 1), slow); });
        showing.Start();

        WaitForSingleObject(process, 0xFFFFFFFF);
        uint code;
        Check(GetExitCodeProcess(process, out code));
        // Windows first sends what the screen still owes, so the other thread must go on reading meanwhile.
        ClosePseudoConsole(console);
        showing.Join();
        return code;
    }

    static IntPtr Start(string commandLine, IntPtr console)
    {
        IntPtr size = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref size);
        StartupInfoEx startup = new StartupInfoEx();
        startup.Attributes = Marshal.AllocHGlobal(size);
        Check(InitializeProcThreadAttributeList(startup.Attributes, 1, 0, ref size));
        Check(UpdateProcThreadAttribute(startup.Attributes, 0, PseudoConsoleAttribute, console,
            new IntPtr(IntPtr.Size), IntPtr.Zero, IntPtr.Zero));
        startup.Info.Size = Marshal.SizeOf(typeof(StartupInfoEx));
        // Without this the program gets this script's own pipes in place of the console.
        startup.Info.Flags = UseStdHandles;
        ProcessInformation process;
        Check(CreateProcess(null, new StringBuilder(commandLine), IntPtr.Zero, IntPtr.Zero, false,
            ExtendedStartupInfo, IntPtr.Zero, null, ref startup, out process));
        return process.Process;
    }

    static void PassKeys(Stream keys)
    {
        Stream typed = Console.OpenStandardInput();
        byte[] buffer = new byte[256];
        try
        {
            int count;
            while ((count = typed.Read(buffer, 0, buffer.Length)) > 0)
            {
                keys.Write(buffer, 0, count);
                keys.Flush();
            }
        }
        catch (IOException)
        {
            // The program ended before it read the last key.
        }
    }

    static void PassScreen(Stream screen, bool slow)
    {
        Stream shown = Console.OpenStandardOutput();
        byte[] buffer = new byte[slow ? SlowBytes : 65536];
        try
        {
            int count;
            while ((count = screen.Read(buffer, 0, buffer.Length)) > 0)
            {
                shown.Write(buffer, 0, count);
                shown.Flush();
                if (slow) Thread.Sleep(SlowPause);
            }
        }
        catch (IOException)
        {
            // Windows can report the end of a closed pipe as an error.
        }
    }
}
'@

$commandLine = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($CommandLine64))
$code = [PseudoConsole]::Run($commandLine, $Columns, $Rows, ($Pace -eq 'slow'))
[Console]::Error.WriteLine("exit:$code")
[Environment]::Exit(0)
