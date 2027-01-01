using System;
using System.IO;

namespace AlwaysDuo.Room
{
    /// <summary>The window that the AlwaysDuo app shares with the AI. See app/src/shared-window.js.</summary>
    internal sealed class SharedWindow
    {
        private readonly string _path = Path.Combine(
            Environment.GetEnvironmentVariable("ALWAYSDUO_SESSIONS")
                ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".alwaysduo", "sessions"),
            "shared-window");

        private string _last;

        /// <summary>True once for every start of sharing.</summary>
        public bool TryTakeNew(out IntPtr window)
        {
            window = IntPtr.Zero;
            string text;
            try
            {
                text = File.ReadAllText(_path);
            }
            catch (IOException)
            {
                return false; // Nothing is shared, or it is being written
            }

            string[] parts = text.Split(' ');
            if (text == _last || parts.Length != 2 || parts[1].Length != 32 || !long.TryParse(parts[0], out long handle))
            {
                return false;
            }

            _last = text;
            window = new IntPtr(handle);
            return true;
        }
    }
}
