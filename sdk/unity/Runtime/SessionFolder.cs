using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace AlwaysDuo
{
    /// <summary>
    /// The folder where the CLI finds this game: ~/.alwaysduo/sessions/game-SESSION. It holds the
    /// port and a key that is new for every session. Other programs of the same user are trusted.
    /// See skill/PROTOCOL.md.
    /// </summary>
    internal sealed class SessionFolder
    {
        private const string PortFile = "ipc-v1";
        private const string KeyFile = "access.key";

        private readonly string _path;

        public string Session { get; } = Guid.NewGuid().ToString("N");

        /// <summary>Never log this.</summary>
        public string Key { get; } = CreateKey();

        public SessionFolder()
        {
            _path = Path.Combine(Root(), "game-" + Session);
        }

        public static string Root()
        {
            string root = Environment.GetEnvironmentVariable("ALWAYSDUO_SESSIONS");
            if (string.IsNullOrEmpty(root))
            {
                string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                root = Path.Combine(home, ".alwaysduo", "sessions");
            }

            if (!Path.IsPathRooted(root))
            {
                throw new IOException("Expected an absolute sessions path");
            }

            return root;
        }

        public void Publish(int port)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_path));
            CreatePrivate(_path);
            Write(KeyFile, Key);
            Write(PortFile, port.ToString()); // Last, because it makes the game discoverable.
        }

        public void Remove()
        {
            Remove(_path);
        }

        /// <summary>Removes sessions of games that were killed. Slow, so keep it off the main thread.</summary>
        public static void RemoveLeftovers(string root, string current)
        {
            if (!Directory.Exists(root))
            {
                return;
            }

            foreach (string path in Directory.GetDirectories(root, "game-*"))
            {
                string name = Path.GetFileName(path);
                bool isOther = Regex.IsMatch(name, @"\Agame-[0-9a-f]{32}\z") && name != "game-" + current;
                if (isOther && IsDead(path))
                {
                    Remove(path);
                }
            }
        }

        // Another game may be running, or just starting: only a refused port proves that it is gone.
        private static bool IsDead(string path)
        {
            try
            {
                int port = int.Parse(File.ReadAllText(Path.Combine(path, PortFile)));
                using (var client = new TcpClient(AddressFamily.InterNetwork))
                {
                    client.Connect(IPAddress.Loopback, port);
                }
            }
            catch (SocketException e)
            {
                return e.SocketErrorCode == SocketError.ConnectionRefused;
            }
            catch (Exception)
            {
                return false;
            }

            return false;
        }

        // Only our own files. An unexpected file keeps the folder.
        private static void Remove(string path)
        {
            try
            {
                File.Delete(Path.Combine(path, PortFile));
                File.Delete(Path.Combine(path, KeyFile));
                Directory.Delete(path);
            }
            catch (IOException)
            {
                // Harmless: the port is closed, and the next start tries again.
            }
            catch (UnauthorizedAccessException)
            {
            }
        }

        private void Write(string name, string text)
        {
            using (var file = new FileStream(Path.Combine(_path, name), FileMode.CreateNew, FileAccess.Write))
            {
                byte[] bytes = Encoding.ASCII.GetBytes(text);
                file.Write(bytes, 0, bytes.Length);
            }
        }

        private static string CreateKey()
        {
            var bytes = new byte[32];
            using (var random = RandomNumberGenerator.Create())
            {
                random.GetBytes(bytes);
            }

            return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
        }

        // In the Editor the build target does not tell which system this runs on.
        private static void CreatePrivate(string path)
        {
#if UNITY_EDITOR_WIN || (UNITY_STANDALONE_WIN && !UNITY_EDITOR)
            WindowsFolder.CreatePrivate(path);
#else
            Directory.CreateDirectory(path);
            if (chmod(path, 0x1C0) != 0) // 0700
            {
                throw new IOException("Could not make the session folder private");
            }
#endif
        }

#if !(UNITY_EDITOR_WIN || (UNITY_STANDALONE_WIN && !UNITY_EDITOR))
        [DllImport("libc", SetLastError = true)]
        private static extern int chmod(string path, uint mode);
#endif
    }
}
