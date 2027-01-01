#if UNITY_EDITOR_WIN || (UNITY_STANDALONE_WIN && !UNITY_EDITOR)
using System;
using System.IO;
using System.Runtime.InteropServices;

namespace AlwaysDuo
{
    /// <summary>
    /// Creates a folder that only the current user can open. Inheriting is not enough: other tools,
    /// such as sandboxes, give their own accounts access to folders in the user profile.
    /// Uses Win32 because the .NET access lists are missing in .NET Standard 2.1.
    /// </summary>
    internal static class WindowsFolder
    {
        private const uint TokenQuery = 8;
        private const int TokenUser = 1;

        public static void CreatePrivate(string path)
        {
            string access = "D:P(A;OICI;FA;;;" + CurrentUser() + ")";
            Check(ConvertStringSecurityDescriptorToSecurityDescriptorW(access, 1, out IntPtr descriptor, IntPtr.Zero));
            try
            {
                var attributes = new SecurityAttributes { Length = Marshal.SizeOf<SecurityAttributes>(), Descriptor = descriptor };
                Check(CreateDirectoryW(path, ref attributes));
            }
            finally
            {
                LocalFree(descriptor);
            }
        }

        private static string CurrentUser()
        {
            Check(OpenProcessToken(GetCurrentProcess(), TokenQuery, out IntPtr token));
            IntPtr buffer = IntPtr.Zero;
            try
            {
                GetTokenInformation(token, TokenUser, IntPtr.Zero, 0, out int size);
                buffer = Marshal.AllocHGlobal(size);
                Check(GetTokenInformation(token, TokenUser, buffer, size, out size));
                Check(ConvertSidToStringSidW(Marshal.ReadIntPtr(buffer), out IntPtr text));
                string sid = Marshal.PtrToStringUni(text);
                LocalFree(text);
                return sid;
            }
            finally
            {
                Marshal.FreeHGlobal(buffer);
                CloseHandle(token);
            }
        }

        private static void Check(bool isOk)
        {
            if (!isOk)
            {
                throw new IOException("Could not make the session folder private: error " + Marshal.GetLastWin32Error());
            }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SecurityAttributes
        {
            public int Length;
            public IntPtr Descriptor;
            public int InheritHandle;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool CreateDirectoryW(string path, ref SecurityAttributes attributes);

        [DllImport("kernel32.dll")]
        private static extern IntPtr GetCurrentProcess();

        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr handle);

        [DllImport("kernel32.dll")]
        private static extern IntPtr LocalFree(IntPtr memory);

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string text, uint revision, out IntPtr descriptor, IntPtr size);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool GetTokenInformation(IntPtr token, int kind, IntPtr buffer, int size, out int needed);

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool ConvertSidToStringSidW(IntPtr sid, out IntPtr text);
    }
}
#endif
