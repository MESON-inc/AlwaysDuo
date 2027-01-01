using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using AOT;
using UnityEngine;

namespace AlwaysDuo.Room
{
    public readonly struct PcWindow
    {
        public IntPtr Handle { get; }
        public uint Process { get; }
        public string Title { get; }

        public PcWindow(IntPtr handle, uint process, string title)
        {
            Handle = handle;
            Process = process;
            Title = title;
        }
    }

    /// <summary>The picture of one window of this PC. See Native/WindowTap. Only one at a time.</summary>
    internal static class WindowTap
    {
        [UnmanagedFunctionPointer(CallingConvention.StdCall, CharSet = CharSet.Unicode)]
        private delegate void Found(IntPtr window, uint process, string title);

        private static readonly Found OnFound = Add; // Keeps the callback alive
        private static readonly List<PcWindow> List = new List<PcWindow>();

        /// <summary>False once the window was closed, or if it could not be captured.</summary>
        public static bool IsAlive
        {
            get
            {
                int status = WindowTap_Status();
                return status == 0 || status == Pending;
            }
        }

        public static int Status => WindowTap_Status();
        public static int Arrived => WindowTap_Arrived();

        private const int Pending = unchecked((int)0x8000000A);

        public static PcWindow[] Windows()
        {
            List.Clear();
            WindowTap_List(OnFound);
            List.Sort((a, b) => string.Compare(a.Title, b.Title, StringComparison.CurrentCultureIgnoreCase));
            return List.ToArray();
        }

        public static void Start(IntPtr window)
        {
            WindowTap_Start(window);
        }

        public static void Stop()
        {
            WindowTap_Stop();
        }

        public static Vector2Int Size()
        {
            WindowTap_Size(out int width, out int height);
            return new Vector2Int(width, height);
        }

        public static void SetTarget(RenderTexture texture)
        {
            WindowTap_SetTarget(texture.GetNativeTexturePtr());
        }

        /// <summary>Copies the newest picture to the target, in order with other rendering.</summary>
        public static void Copy()
        {
            GL.IssuePluginEvent(WindowTap_CopyEvent(), 0);
        }

        [MonoPInvokeCallback(typeof(Found))]
        private static void Add(IntPtr window, uint process, string title)
        {
            List.Add(new PcWindow(window, process, title));
        }

        [DllImport("WindowTap")]
        private static extern void WindowTap_List(Found found);

        [DllImport("WindowTap")]
        private static extern void WindowTap_Start(IntPtr window);

        [DllImport("WindowTap")]
        private static extern void WindowTap_Stop();

        [DllImport("WindowTap")]
        private static extern int WindowTap_Status();

        [DllImport("WindowTap")]
        private static extern int WindowTap_Arrived();

        [DllImport("WindowTap")]
        private static extern void WindowTap_Size(out int width, out int height);

        [DllImport("WindowTap")]
        private static extern void WindowTap_SetTarget(IntPtr texture);

        [DllImport("WindowTap")]
        private static extern IntPtr WindowTap_CopyEvent();
    }
}
