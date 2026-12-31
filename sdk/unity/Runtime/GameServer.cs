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
        private const int MaxClients = 16;
        private const int ReadTimeoutMs = 1500;
        private const int StartTimeoutMs = 5000;

        private readonly ActionList _actions;
        private readonly SynchronizationContext _main;
        private readonly Action<Exception> _report;
        private readonly string _game;
        private readonly string _about;
        private readonly SessionFolder _folder = new SessionFolder();
        private readonly TcpListener _listener = new TcpListener(IPAddress.Loopback, 0);
        private readonly HashSet<TcpClient> _clients = new HashSet<TcpClient>();
        private volatile bool _stopped;
        private int _running;

        public GameServer(string game, string about, ActionList actions, SynchronizationContext main, Action<Exception> report)
        {
            _game = game;
            _about = about ?? "";
            _actions = actions;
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

            try
            {
                NetworkStream stream = client.GetStream();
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
                var packet = new byte[data.Length + 4];
                packet[0] = (byte)(data.Length >> 24);
                packet[1] = (byte)(data.Length >> 16);
                packet[2] = (byte)(data.Length >> 8);
                packet[3] = (byte)data.Length;
                Buffer.BlockCopy(data, 0, packet, 4, data.Length);
                await stream.WriteAsync(packet, 0, packet.Length).ConfigureAwait(false);
            }
            catch (Exception e) when (IsDisconnect(e))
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
            };
        }

        /// <summary>One at a time, never queued: "busy" and "not_responding" mean that nothing was run.</summary>
        private async Task<JObject> RunAsync(string id, byte[] body)
        {
            if (!_actions.TryGet(id, out GameAction action))
            {
                return Reply("unknown_action", null);
            }

            JObject args;
            try
            {
                args = body.Length == 0 ? new JObject() : JObject.Parse(Encoding.UTF8.GetString(body));
            }
            catch (JsonException e)
            {
                return Reply("invalid_args", e.Message);
            }

            if (Interlocked.CompareExchange(ref _running, 1, 0) != 0)
            {
                return Reply("busy", null);
            }

            try
            {
                var done = new TaskCompletionSource<GameResult>(TaskCreationOptions.RunContinuationsAsynchronously);
                int claimed = 0;
                _main.Post(_ =>
                {
                    if (Interlocked.CompareExchange(ref claimed, 1, 0) == 0)
                    {
                        OnMainThread(action, args, done);
                    }
                }, null);

                // A paused game must not act on a request the AI has already given up on.
                await Task.WhenAny(done.Task, Task.Delay(StartTimeoutMs)).ConfigureAwait(false);
                if (Interlocked.CompareExchange(ref claimed, 1, 0) == 0)
                {
                    return Reply("not_responding", null);
                }

                GameResult result = await done.Task.ConfigureAwait(false);
                JObject reply = Reply(result.IsSuccess ? "ok" : "failed", result.Message);
                if (result.Data != null)
                {
                    reply["result"] = result.Data;
                }

                return reply;
            }
            finally
            {
                Interlocked.Exchange(ref _running, 0);
            }
        }

        private void OnMainThread(GameAction action, JObject args, TaskCompletionSource<GameResult> done)
        {
            if (_stopped)
            {
                done.SetResult(GameResult.Failure("The game stopped sharing."));
                return;
            }

            _ = ExecuteAsync(action, args, done);
        }

        private async Task ExecuteAsync(GameAction action, JObject args, TaskCompletionSource<GameResult> done)
        {
            try
            {
                GameResult result = await action.Execute(args);
                done.SetResult(result ?? GameResult.Failure("The action returned no result."));
            }
            catch (Exception e)
            {
                _report(e);
                done.TrySetResult(GameResult.Failure(e.Message));
            }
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
            // GetStream throws InvalidOperationException if the client has already left.
            // ObjectDisposedException, after a timeout, derives from it.
            return e is IOException || e is InvalidOperationException;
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
