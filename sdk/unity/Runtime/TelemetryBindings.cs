using System;
using System.Collections.Generic;
using System.Globalization;
using System.Reflection;
using System.Threading;

namespace AlwaysDuo
{
    [Serializable]
    internal sealed class SharedValue
    {
        public int source;
        public string id, label, unit, value;
    }

    // A binding and its subscription belong to just one sharing session.
    internal sealed class TelemetryBindings : IDisposable
    {
        const BindingFlags Members = BindingFlags.Instance | BindingFlags.Public |
                                     BindingFlags.NonPublic | BindingFlags.DeclaredOnly;
        // Bound each state snapshot and the event history retained in memory.
        const int MaxValues = 16;

        sealed class Layout
        {
            public readonly List<(MemberInfo member, GameStateAttribute state)> states = new();
            public readonly List<(EventInfo member, GameEventAttribute signal)> events = new();
        }

        sealed class Source
        {
            public object target;
            public int number;
            public Layout layout;
            public readonly List<(EventInfo member, Delegate handler)> subscriptions = new();
        }

        readonly Dictionary<Type, Layout> layouts = new();
        readonly List<Source> sources = new();
        readonly HashSet<string> warnings = new();
        readonly Action<string, string, int> emit;
        readonly Action<string> warn;
        readonly Func<object, bool> active;
        readonly int mainThread = Thread.CurrentThread.ManagedThreadId;
        int nextSource;
        bool reading, disposed;

        public TelemetryBindings(Action<string, string, int> emit, Action<string> warn, Func<object, bool> active)
        {
            this.emit = emit;
            this.warn = warn;
            this.active = active;
        }

        void WarnOnce(string message)
        {
            if (warnings.Add(message)) warn(message);
        }

        static bool Scalar(Type type) => type.IsEnum || type == typeof(string) ||
            type == typeof(decimal) || (type.IsPrimitive && type != typeof(IntPtr) && type != typeof(UIntPtr));

        Layout Inspect(Type type)
        {
            if (layouts.TryGetValue(type, out var cached)) return cached;
            var layout = new Layout();
            layouts.Add(type, layout);
            for (var t = type; t != null && t != typeof(object) && t.FullName != "UnityEngine.MonoBehaviour"; t = t.BaseType)
            {
                foreach (var field in t.GetFields(Members))
                    AddState(layout, field, field.FieldType);
                foreach (var property in t.GetProperties(Members))
                    AddState(layout, property, property.CanRead && property.GetIndexParameters().Length == 0
                        ? property.PropertyType : null);
                foreach (var member in t.GetEvents(Members))
                {
                    var signal = member.GetCustomAttribute<GameEventAttribute>(false);
                    if (signal != null) layout.events.Add((member, signal));
                }
            }
            return layout;
        }

        void AddState(Layout layout, MemberInfo member, Type type)
        {
            var state = member.GetCustomAttribute<GameStateAttribute>(false);
            if (state == null) return;
            if (type != null && Scalar(type)) layout.states.Add((member, state));
            else WarnOnce($"Expected a readable scalar on {member.DeclaringType}.{member.Name}");
        }

        public void Bind(object target)
        {
            if (disposed || target == null) return;
            var layout = Inspect(target.GetType());
            if (layout.states.Count == 0 && layout.events.Count == 0) return;
            foreach (var existing in sources)
                if (ReferenceEquals(existing.target, target)) return;
            var source = new Source { target = target, number = ++nextSource, layout = layout };
            sources.Add(source);
            foreach (var (member, signal) in layout.events)
            {
                var name = member.Name;
                var id = string.IsNullOrWhiteSpace(signal.Id) ? name : signal.Id;
                var label = string.IsNullOrWhiteSpace(signal.Label) ? name : signal.Label;
                void Notify(object argument)
                {
                    if (Thread.CurrentThread.ManagedThreadId != mainThread || disposed || reading ||
                        source.target == null || !active(source.target)) return;
                    var detail = argument == null ? label : label + " " + Format(argument);
                    emit(id, detail, source.number);
                }
                var handler = Handler(member.EventHandlerType, Notify);
                if (handler == null)
                {
                    WarnOnce($"Unsupported event signature on {member.DeclaringType}.{name}");
                    continue;
                }
                try
                {
                    member.GetAddMethod(true).Invoke(target, new object[] { handler });
                    source.subscriptions.Add((member, handler));
                }
                catch (Exception) { WarnOnce($"Cannot subscribe to {member.DeclaringType}.{name}"); }
            }
        }

        // Explicit delegates also work on AOT platforms without generating code at runtime.
        static Delegate Handler(Type type, Action<object> notify)
        {
            if (type == typeof(Action)) return new Action(() => notify(null));
            if (type == typeof(Action<int>)) return new Action<int>(value => notify(value));
            if (type == typeof(Action<long>)) return new Action<long>(value => notify(value));
            if (type == typeof(Action<float>)) return new Action<float>(value => notify(value));
            if (type == typeof(Action<double>)) return new Action<double>(value => notify(value));
            if (type == typeof(Action<bool>)) return new Action<bool>(value => notify(value));
            if (type == typeof(Action<string>)) return new Action<string>(value => notify(value));
            return null;
        }

        static string Format(object value) => Convert.ToString(value, CultureInfo.InvariantCulture);

        public bool IsReading => reading;

        public List<SharedValue> Snapshot()
        {
            if (disposed || reading || sources.Count == 0) return new List<SharedValue>();
            var values = new List<SharedValue>();
            reading = true;
            try
            {
                foreach (var source in sources)
                {
                    if (!active(source.target)) continue;
                    foreach (var (member, state) in source.layout.states)
                    {
                        if (values.Count == MaxValues)
                        {
                            WarnOnce($"Sharing at most {MaxValues} state values per snapshot");
                            return values;
                        }
                        try
                        {
                            var value = member is FieldInfo field ? field.GetValue(source.target) :
                                ((PropertyInfo)member).GetValue(source.target);
                            values.Add(new SharedValue {
                                source = source.number,
                                id = GameTelemetry.Limit(string.IsNullOrWhiteSpace(state.Id) ? member.Name : state.Id, 32),
                                label = GameTelemetry.Limit(state.Label, 40),
                                unit = GameTelemetry.Limit(state.Unit, 12),
                                value = GameTelemetry.Limit(Format(value), 80)
                            });
                        }
                        catch (Exception) { WarnOnce($"Cannot read {member.DeclaringType}.{member.Name}"); }
                    }
                }
                return values;
            }
            finally { reading = false; }
        }

        public void RemoveWhere(Predicate<object> remove)
        {
            for (var i = sources.Count - 1; i >= 0; i--)
            {
                var source = sources[i];
                if (!remove(source.target)) continue;
                sources.RemoveAt(i);
                var target = source.target;
                source.target = null;
                foreach (var (member, handler) in source.subscriptions)
                {
                    try { member.GetRemoveMethod(true).Invoke(target, new object[] { handler }); }
                    catch (Exception) { WarnOnce($"Cannot unsubscribe from {member.DeclaringType}.{member.Name}"); }
                }
            }
        }

        public void Dispose()
        {
            disposed = true;
            RemoveWhere(_ => true);
        }
    }
}
