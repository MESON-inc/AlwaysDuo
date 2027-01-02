using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace AlwaysDuo
{
    /// <summary>A scalar that the player has agreed to share. Read only on the game thread.</summary>
    internal sealed class StateValue
    {
        public string Id, Label, Unit;
        public Func<object> Read;
    }

    // Each GameServer owns a separate telemetry session; data is never carried over after Stop.
    internal sealed class GameTelemetry : IDisposable
    {
        private const int MaxEvents = 32, MaxValues = 16, MaxImages = 8, MaxImageBytes = 512 * 1024;
        private readonly object _gate = new object();
        private readonly Queue<JObject> _events = new Queue<JObject>();
        private readonly SortedDictionary<long, byte[]> _images = new SortedDictionary<long, byte[]>();
        private readonly IDictionary<string, StateValue> _manual;
        private readonly Func<int> _frame;
        private readonly Action<string> _warn;
        private readonly Func<object, bool> _alive;
        private readonly HashSet<string> _warnings = new HashSet<string>();
        private readonly TelemetryBindings _bindings;
        private readonly int _mainThread = Thread.CurrentThread.ManagedThreadId;
        private TaskCompletionSource<bool> _changed = Signal();
        private long _seq;
        private bool _closed, _reading;

        public GameTelemetry(IDictionary<string, StateValue> manual, Func<int> frame, Func<object, bool> active, Action<string> warn, Func<object, bool> alive = null)
        {
            _manual = manual;
            _frame = frame;
            _warn = warn;
            _alive = alive;
            _bindings = new TelemetryBindings((type, detail, source) => Emit(type, detail, source), WarnOnce, active);
        }

        private static TaskCompletionSource<bool> Signal() => new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        private void WarnOnce(string message) { if (_warnings.Add(message)) _warn(message); }
        internal static string Limit(string value, int max) => value == null ? "" : value.Length <= max ? value : value.Substring(0, max);
        public void Bind(object target) => _bindings.Bind(target);
        public void RemoveWhere(Predicate<object> predicate) => _bindings.RemoveWhere(predicate);

        // Invoked on the Unity main thread. No reflection or gameplay callbacks on socket threads.
        public JObject Snapshot()
        {
            var values = new JArray();
            if (_reading || _closed) return new JObject { ["values"] = values };
            _reading = true;
            try
            {
                foreach (StateValue item in _manual.Values.ToArray())
                {
                    if (values.Count >= MaxValues) break;
                    try
                    {
                        object value = item.Read();
                        if (value != null && !IsScalar(value.GetType())) { WarnOnce("Unsupported state type: " + item.Id); continue; }
                        values.Add(Value(0, item.Id, item.Label, item.Unit, Convert.ToString(value, CultureInfo.InvariantCulture)));
                    }
                    catch (Exception) { WarnOnce("Cannot read state: " + item.Id); }
                }
                if (_alive != null) _bindings.RemoveWhere(target => !_alive(target));
                foreach (var item in _bindings.Snapshot())
                {
                    if (values.Count >= MaxValues) break;
                    values.Add(Value(item.source, item.id, item.label, item.unit, item.value));
                }
                return new JObject { ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["frame"] = _frame(), ["values"] = values };
            }
            finally { _reading = false; }
        }

        private static bool IsScalar(Type type) => type.IsEnum || type == typeof(string) || type == typeof(decimal) ||
            (type.IsPrimitive && type != typeof(IntPtr) && type != typeof(UIntPtr));
        private static JObject Value(int source, string id, string label, string unit, string value) => new JObject {
            ["source"] = source, ["id"] = Limit(id, 32), ["label"] = Limit(label, 40), ["unit"] = Limit(unit, 12), ["value"] = Limit(value, 80)
        };

        public long Emit(string type, string detail, int source = 0)
        {
            if (Thread.CurrentThread.ManagedThreadId != _mainThread || _closed || _reading || _bindings.IsReading || string.IsNullOrWhiteSpace(type)) return 0;
            JObject state = Snapshot();
            lock (_gate)
            {
                if (_closed) return 0;
                var entry = new JObject {
                    ["seq"] = ++_seq, ["type"] = Limit(type, 64), ["detail"] = Limit(detail, 160), ["source"] = source,
                    ["at"] = state["at"], ["frame"] = state["frame"], ["state"] = state, ["image"] = JValue.CreateNull()
                };
                if (_events.Count == MaxEvents) _images.Remove((long)_events.Dequeue()["seq"]);
                _events.Enqueue(entry);
                _changed.TrySetResult(true);
                _changed = Signal();
                return _seq;
            }
        }

        // Optional exact game-frame attachment, supplied by the developer's approved capture path.
        // Do not infer that an unrelated window screenshot or a later frame is the event image.
        public bool AttachImage(long seq, int frame, byte[] jpeg, int width, int height)
        {
            if (Thread.CurrentThread.ManagedThreadId != _mainThread || jpeg == null || jpeg.Length < 4 ||
                jpeg.Length > MaxImageBytes || width < 1 || height < 1 || Math.Max(width, height) > 1280 ||
                jpeg[0] != 255 || jpeg[1] != 216 || jpeg[jpeg.Length-2] != 255 || jpeg[jpeg.Length-1] != 217) return false;
            lock (_gate)
            {
                if (_closed || _images.ContainsKey(seq)) return false;
                var entry = _events.FirstOrDefault(e => (long)e["seq"] == seq);
                if (entry == null || (int)entry["frame"] != frame) return false;
                _images[seq] = (byte[])jpeg.Clone();
                entry["image"] = new JObject { ["frame"] = frame, ["width"] = width, ["height"] = height, ["at"] = entry["at"] };
                while (_images.Count > MaxImages)
                {
                    long oldest = _images.Keys.First();
                    _images.Remove(oldest);
                    var previous = _events.FirstOrDefault(e => (long)e["seq"] == oldest);
                    if (previous != null) previous["image"] = JValue.CreateNull();
                }
                return true;
            }
        }

        public JObject ReadImage(long seq)
        {
            lock (_gate)
            {
                if (_closed) return new JObject { ["status"] = "offline" };
                if (!_images.TryGetValue(seq, out var jpeg))
                    return new JObject { ["status"] = "unavailable", ["seq"] = seq };
                var entry = _events.First(e => (long)e["seq"] == seq);
                var info = (JObject)entry["image"].DeepClone();
                info["data"] = Convert.ToBase64String(jpeg);
                return new JObject { ["status"] = "ok", ["seq"] = seq, ["image"] = info };
            }
        }

        // A cursor is scoped to the game ID by the CLI. Each read returns a compact snapshot;
        // on overload report missed events rather than silently pretending all were delivered.
        public async Task WaitAsync(long after, int seconds)
        {
            Task signal;
            lock (_gate)
            {
                if (_closed || _seq != after) return;
                signal = _changed.Task;
            }
            using (var timeout = new CancellationTokenSource())
            {
                await Task.WhenAny(signal, Task.Delay(TimeSpan.FromSeconds(seconds), timeout.Token)).ConfigureAwait(false);
                timeout.Cancel();
            }
        }

        public JObject Read(long? after)
        {
            JObject state = Snapshot();
            lock (_gate)
            {
                if (_closed) return new JObject { ["status"] = "offline" };
                if (after.HasValue && (after.Value < 0 || after.Value > _seq))
                    return new JObject { ["status"] = "invalid_cursor" };
                long cursor = after ?? _seq;
                long missed = _events.Count == 0 ? 0 : Math.Max(0, (long)_events.Peek()["seq"] - cursor - 1);
                var events = new JArray(_events.Where(e => (long)e["seq"] > cursor).Select(e => e.DeepClone()));
                return new JObject { ["status"] = events.Count != 0 ? "event" : after.HasValue ? "tick" : "live",
                    ["cursor"] = _seq, ["missed"] = missed, ["state"] = state, ["events"] = events, ["image"] = JValue.CreateNull() };
            }
        }

        public void Dispose()
        {
            lock (_gate)
            {
                _closed = true;
                _events.Clear();
                _images.Clear();
                _changed.TrySetResult(false);
            }
            _bindings.Dispose();
        }
    }
}
