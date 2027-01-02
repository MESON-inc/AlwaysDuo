using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace AlwaysDuo
{
    /// <summary>
    /// Answers the CLI on 127.0.0.1, one request per connection (AD1, see skill/PROTOCOL.md).
    /// Sockets are served by the thread pool. Actions run on the main thread.
    /// </summary>
    internal sealed class GameServer : IDisposable
    {
        private const int MaxLine = 200;
        private const int MaxBody = 262144;
        private const int MaxReply = 1048576; // The CLI reads no more.
        private const int MaxClients = 16;
        private const int ReadTimeoutMs = 1500;
        private const int StartTimeoutMs = 5000;

        private readonly ActionList _actions;
        private readonly GameTelemetry _telemetry;
        private readonly SynchronizationContext _main;
        private readonly Action<Exception> _report;
        private readonly string _game;
        private readonly string _about;
        private readonly SessionFolder _folder = new SessionFolder();
        private readonly TcpListener _listener = new TcpListener(IPAddress.Loopback, 0);
        private readonly HashSet<TcpClient> _clients = new HashSet<TcpClient>();
        private volatile bool _stopped;
        public string SessionId => _folder.Session;

        public GameServer(string game, string about, ActionList actions, SynchronizationContext main, Action<Exception> report, GameTelemetry telemetry = null)
        {
            _game = game;
            _about = about ?? "";
            _actions = actions;
            _telemetry = telemetry;
            _main = main ?? throw new InvalidOperationException("Start it from the main thread");
            _report = report;
            _listener.Start();
            try
            {
                _folder.Publish(((IPEndPoint)_listener.LocalEndpoint).Port);
            }
            catch
            {
                Dispose();
                throw;
            }

            string root = SessionFolder.Root();
            Task.Run(() => SessionFolder.RemoveLeftovers(root, _folder.Session));
            Task.Run(AcceptAsync);
        }

        public void Dispose()
        {
            _stopped = true;
            _listener.Stop();
            lock (_clients)
            {
                foreach (TcpClient client in _clients)
                {
                    client.Close();
                }
            }

            _telemetry?.Dispose();
            _folder.Remove();
        }

        private async Task AcceptAsync()
        {
            while (!_stopped)
            {
                TcpClient client;
                try
                {
                    client = await _listener.AcceptTcpClientAsync().ConfigureAwait(false);
                }
                catch (Exception e)
                {
                    if (_stopped)
                    {
                        return;
                    }

                    // A client that vanished while connecting must not end the loop.
                    _report(e);
                    await Task.Delay(100).ConfigureAwait(false);
                    continue;
                }

                _ = ServeAsync(client);
            }
        }

        private async Task ServeAsync(TcpClient client)
        {
            lock (_clients)
            {
                if (_stopped || _clients.Count >= MaxClients)
                {
                    client.Close();
                    return;
                }

                _clients.Add(client);
            }

            NetworkStream stream = null;
            try
            {
                stream = client.GetStream();
                JObject reply;
                // Closing the socket ends a read that takes too long.
                using (var timeout = new Timer(_ => client.Close(), null, ReadTimeoutMs, Timeout.Infinite))
                {
                    string[] request = (await ReadLineAsync(stream).ConfigureAwait(false)).Split(' ');
                    if (!IsAuthorized(request))
                    {
                        return;
                    }

                    if (request.Length == 3 && request[2] == "state")
                    {
                        reply = Describe();
                    }
                    else if (request.Length == 3 && request[2] == "snapshot" && _telemetry != null)
                    {
                        timeout.Change(Timeout.Infinite, Timeout.Infinite);
                        reply = await CaptureTelemetry(null, 0).ConfigureAwait(false);
                    }
                    else if (request.Length == 5 && request[2] == "events" && _telemetry != null &&
                        long.TryParse(request[3], out long cursor) && cursor >= 0 &&
                        int.TryParse(request[4], out int seconds) && seconds >= 1 && seconds <= 30)
                    {
                        timeout.Change(Timeout.Infinite, Timeout.Infinite);
                        reply = await CaptureTelemetry(cursor, seconds).ConfigureAwait(false);
                    }
                    else if (request.Length == 4 && request[2] == "event-image" && _telemetry != null &&
                        long.TryParse(request[3], out long eventSeq) && eventSeq > 0)
                    {
                        reply = _telemetry.ReadImage(eventSeq);
                    }
                    else if (TryReadRunSize(request, out int size))
                    {
                        byte[] body = await ReadAsync(stream, size).ConfigureAwait(false);
                        timeout.Change(Timeout.Infinite, Timeout.Infinite);
                        reply = await RunAsync(request[3], body).ConfigureAwait(false);
                    }
                    else
                    {
                        return;
                    }
                }

                byte[] data = Encoding.UTF8.GetBytes(reply.ToString(Formatting.None));
                if (data.Length > MaxReply)
                {
                    _report(new InvalidOperationException("The reply is over 1 MiB and was left out: " + data.Length + " bytes"));
                    reply = Reply((string)reply["status"], "The action ran, but its answer was over 1 MiB and was left out.");
                    data = Encoding.UTF8.GetBytes(reply.ToString(Formatting.None));
                }

                var packet = new byte[data.Length + 4];
                packet[0] = (byte)(data.Length >> 24);
                packet[1] = (byte)(data.Length >> 16);
                packet[2] = (byte)(data.Length >> 8);
                packet[3] = (byte)data.Length;
                Buffer.BlockCopy(data, 0, packet, 4, data.Length);
                await stream.WriteAsync(packet, 0, packet.Length).ConfigureAwait(false);
            }
            catch (Exception e) when (stream == null || IsDisconnect(e))
            {
                // The client left or was too slow.
            }
            catch (Exception e)
            {
                _report(e);
            }
            finally
            {
                lock (_clients)
                {
                    _clients.Remove(client);
                }

                client.Close();
            }
        }

        private JObject Describe()
        {
            return new JObject
            {
                ["protocol"] = "alwaysduo.game/1",
                ["session"] = _folder.Session,
                ["game"] = _game,
                ["about"] = _about,
                ["actions"] = _actions.Describe(),
                ["telemetry"] = _telemetry != null,
            };
        }

        private async Task<JObject> CaptureTelemetry(long? cursor, int seconds)
        {
            if (cursor.HasValue)
                await _telemetry.WaitAsync(cursor.Value, seconds).ConfigureAwait(false);
            if (_stopped) return Reply("offline", null);
            var done = new TaskCompletionSource<JObject>(TaskCreationOptions.RunContinuationsAsynchronously);
            int claimed = 0;
            _main.Post(_ =>
            {
                if (Interlocked.CompareExchange(ref claimed, 1, 0) != 0) return;
                if (_stopped) { done.TrySetResult(Reply("offline", null)); return; }
                try { done.TrySetResult(_telemetry.Read(cursor)); }
                catch (Exception e) { _report(e); done.TrySetResult(Reply("unavailable", null)); }
            }, null);
            await Task.WhenAny(done.Task, Task.Delay(StartTimeoutMs)).ConfigureAwait(false);
            if (Interlocked.CompareExchange(ref claimed, 1, 0) == 0)
                return Reply("not_responding", null);
            return await done.Task.ConfigureAwait(false);
        }

        /// <summary>One at a time, never queued: "busy" and "not_responding" mean that nothing was run.</summary>
        private async Task<JObject> RunAsync(string id, byte[] body)
        {
            if (!_actions.TryGet(id, out _))
            {
                return Reply("unknown_action", null);
            }

            JObject args;
            try
            {
                args = body.Length == 0 ? new JObject() : ParseArgs(body);
            }
            catch (JsonException e)
            {
                return Reply("invalid_args", e.Message);
            }

            if (!_actions.TryBegin())
            {
                return Reply("busy", null);
            }

            try
            {
                var done = new TaskCompletionSource<JObject>(TaskCreationOptions.RunContinuationsAsynchronously);
                int claimed = 0;
                _main.Post(_ =>
                {
                    if (Interlocked.CompareExchange(ref claimed, 1, 0) == 0)
                    {
                        OnMainThread(id, args, done);
                    }
                }, null);

                // A paused game must not act on a request the AI has already given up on.
                await Task.WhenAny(done.Task, Task.Delay(StartTimeoutMs)).ConfigureAwait(false);
                if (Interlocked.CompareExchange(ref claimed, 1, 0) == 0)
                {
                    return Reply("not_responding", null);
                }

                return await done.Task.ConfigureAwait(false);
            }
            finally
            {
                _actions.End();
            }
        }

        // JObject.Parse would turn text that looks like a date into another text.
        private static JObject ParseArgs(byte[] body)
        {
            var text = new StringReader(Encoding.UTF8.GetString(body));
            using (var reader = new JsonTextReader(text) { DateParseHandling = DateParseHandling.None })
            {
                JObject args = JObject.Load(reader);
                while (reader.Read())
                {
                    // Throws if anything but a comment follows.
                }

                return args;
            }
        }

        private void OnMainThread(string id, JObject args, TaskCompletionSource<JObject> done)
        {
            // The game may have stopped, or changed its actions, since the request came in.
            if (_stopped || !_actions.TryGet(id, out GameAction action))
            {
                done.SetResult(Reply("unknown_action", null));
                return;
            }

            _ = ExecuteAsync(action, args, done);
        }

        private async Task ExecuteAsync(GameAction action, JObject args, TaskCompletionSource<JObject> done)
        {
            JObject reply;
            try
            {
                GameResult result = await action.Execute(args);
                if (result == null)
                {
                    throw new InvalidOperationException("The action returned no result: " + action.Id);
                }

                reply = Reply(result.IsSuccess ? "ok" : "failed", result.Message);
                if (result.Data != null)
                {
                    reply["result"] = result.Data;
                }
            }
            catch (Exception e)
            {
                // The text may hold paths or names, so it stays in the log of the game.
                _report(e);
                reply = Reply("unknown", "An error in the game ended the action. It may have run in part: check the game before you try again.");
            }

            done.SetResult(reply);
        }

        private static JObject Reply(string status, string message)
        {
            var reply = new JObject { ["status"] = status };
            if (!string.IsNullOrEmpty(message))
            {
                reply["message"] = message;
            }

            return reply;
        }

        private static bool IsDisconnect(Exception e)
        {
            return e is IOException || e is ObjectDisposedException; // Disposed after a timeout
        }

        private bool IsAuthorized(string[] request)
        {
            bool isRequest = request.Length >= 3 && request[0] == "AD1";
            return isRequest && IsKey(request[1]);
        }

        // run ACTION SIZE
        private static bool TryReadRunSize(string[] request, out int size)
        {
            size = 0;
            bool isRun = request.Length == 5 && request[2] == "run";
            bool isNumber = isRun && int.TryParse(request[4], out size);
            return isNumber && size >= 0 && size <= MaxBody;
        }

        // Takes the same time wherever the first difference is.
        private bool IsKey(string text)
        {
            string key = _folder.Key;
            int difference = text.Length ^ key.Length;
            for (int i = 0; i < text.Length && i < key.Length; i++)
            {
                difference |= text[i] ^ key[i];
            }

            return difference == 0;
        }

        // Byte by byte, so that nothing of the body is consumed.
        private static async Task<string> ReadLineAsync(NetworkStream stream)
        {
            var line = new StringBuilder(MaxLine);
            while (line.Length < MaxLine)
            {
                byte value = (await ReadAsync(stream, 1).ConfigureAwait(false))[0];
                if (value == '\n')
                {
                    return line.ToString();
                }

                line.Append((char)value);
            }

            throw new IOException("Request too long");
        }

        private static async Task<byte[]> ReadAsync(NetworkStream stream, int size)
        {
            var data = new byte[size];
            for (int read = 0; read < size;)
            {
                int count = await stream.ReadAsync(data, read, size - read).ConfigureAwait(false);
                if (count == 0)
                {
                    throw new IOException("Connection closed");
                }

                read += count;
            }

            return data;
        }
    }
}
