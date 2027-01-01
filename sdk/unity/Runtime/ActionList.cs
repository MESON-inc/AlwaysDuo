using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading;
using Newtonsoft.Json.Linq;

namespace AlwaysDuo
{
    /// <summary>Registered actions. Changed on the main thread, read by connections.</summary>
    internal sealed class ActionList
    {
        private readonly SortedDictionary<string, GameAction> _actions = new SortedDictionary<string, GameAction>(StringComparer.Ordinal);

        private int _running;

        /// <summary>One action at a time, also when sharing stops and starts again in the meantime.</summary>
        public bool TryBegin()
        {
            return Interlocked.CompareExchange(ref _running, 1, 0) == 0;
        }

        public void End()
        {
            Interlocked.Exchange(ref _running, 0);
        }

        public void Register(GameAction action)
        {
            if (action == null)
            {
                throw new ArgumentNullException(nameof(action));
            }

            // The ID is part of a one-line ASCII request.
            if (action.Id == null || !Regex.IsMatch(action.Id, @"\A[a-z0-9][a-z0-9._-]{0,63}\z"))
            {
                throw new ArgumentException("Invalid action ID: " + action.Id, nameof(action));
            }

            if (action.Execute == null)
            {
                throw new ArgumentException("Execute is required: " + action.Id, nameof(action));
            }

            lock (_actions)
            {
                _actions[action.Id] = action;
            }
        }

        public bool Unregister(string id)
        {
            lock (_actions)
            {
                return _actions.Remove(id);
            }
        }

        public bool TryGet(string id, out GameAction action)
        {
            lock (_actions)
            {
                return _actions.TryGetValue(id, out action);
            }
        }

        public JArray Describe()
        {
            var list = new JArray();
            lock (_actions)
            {
                foreach (GameAction action in _actions.Values)
                {
                    var item = new JObject { ["id"] = action.Id, ["description"] = action.Description ?? "" };
                    if (action.ArgsSchema != null)
                    {
                        item["argsSchema"] = action.ArgsSchema.DeepClone();
                    }

                    list.Add(item);
                }
            }

            return list;
        }
    }
}
