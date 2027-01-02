using System;
using System.Threading;
using System.Collections.Generic;
using UnityEngine.SceneManagement;
using UnityEngine;

namespace AlwaysDuo
{
    /// <summary>
    /// Entry point of the SDK. Register actions, then call <see cref="TryStart"/> once the player
    /// agreed to let their AI act in the game. Nothing is reachable before that.
    /// Call everything from the main thread.
    /// </summary>
    public static class AlwaysDuoGame
    {
        private static ActionList _actions = new ActionList();
        private static GameServer _server;
        private static GameTelemetry _telemetry;
        private static bool _allowEventImages;
        private static readonly Dictionary<string, StateValue> _states = new Dictionary<string, StateValue>(StringComparer.Ordinal);

        public static bool IsRunning => _server != null;
        public static string SessionId => _server?.SessionId;

        /// <summary>Clears what is left of the last play session when domain reload is off.</summary>
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        private static void ResetStaticState()
        {
            Stop();
            _actions = new ActionList();
            _states.Clear();
        }

        /// <summary>Adds an action, or replaces the one with the same ID. Works while running too.</summary>
        public static void Register(GameAction action)
        {
            _actions.Register(action);
        }

        public static bool Unregister(string id)
        {
            return _actions.Unregister(id);
        }

        /// <summary>Register an explicitly shared scalar (a side-effect-free getter). Source 0 is manual.</summary>
        public static void RegisterState(string id, Func<object> read, string label = null, string unit = null)
        {
            if (string.IsNullOrWhiteSpace(id) || id.Length > 32 || read == null)
                throw new ArgumentException("A state needs an ID of 1–32 characters and a getter.");
            _states[id] = new StateValue { Id = id, Read = read, Label = label, Unit = unit };
        }

        public static bool UnregisterState(string id) => _states.Remove(id);

        /// <summary>Bind a dynamically created object with marked state/event members after sharing starts.</summary>
        public static void Bind(MonoBehaviour behaviour) { if (behaviour) _telemetry?.Bind(behaviour); }
        public static void Unbind(MonoBehaviour behaviour) => _telemetry?.RemoveWhere(target => ReferenceEquals(target, behaviour));
        /// <summary>Record exactly one event with its state and frame. Update the game state first.</summary>
        public static long Emit(string type, string detail = null) => _telemetry?.Emit(type, detail) ?? 0;

        /// <summary>Optionally attach a separately approved capture of the exact event frame. A later frame is rejected.</summary>
        public static bool AttachEventImage(string sessionId, long seq, int frame, byte[] jpeg, int width, int height) =>
            _allowEventImages && sessionId != null && SessionId == sessionId &&
            (_telemetry?.AttachImage(seq, frame, jpeg, width, height) ?? false);

        private static bool Active(object target) => target is MonoBehaviour behaviour && behaviour && behaviour.isActiveAndEnabled;
        private static void BindScene(Scene scene, LoadSceneMode mode)
        {
            if (_telemetry == null || !scene.isLoaded) return;
            _telemetry.RemoveWhere(target => target is MonoBehaviour behaviour && !behaviour);
            foreach (var root in scene.GetRootGameObjects())
                foreach (var component in root.GetComponentsInChildren<MonoBehaviour>(true))
                    Bind(component);
        }

        /// <summary>
        /// Opens the local endpoint. Returns false on platforms other than desktop, or when it
        /// could not be opened (the reason is logged). Does nothing if it is already running.
        /// </summary>
        /// <param name="about">Short introduction for the AI: the game, its role and where to start.</param>
        /// <param name="gameName">Name shown to the AI. The product name if left out.</param>
        /// <param name="allowEventImages">Only enable after separate player approval of event image sharing.</param>
        public static bool TryStart(string about = null, string gameName = null, bool allowEventImages = false)
        {
#if UNITY_EDITOR || UNITY_STANDALONE
            if (IsRunning)
            {
                return true;
            }

            try
            {
                string name = string.IsNullOrWhiteSpace(gameName) ? Application.productName : gameName;
                _telemetry = new GameTelemetry(_states, () => Time.frameCount, Active, message => Debug.LogWarning("[AlwaysDuo] " + message), target => target is MonoBehaviour behaviour && behaviour);
                _server = new GameServer(name, about, _actions, SynchronizationContext.Current, Debug.LogException, _telemetry);
                // Only marked components are shared, and only after the player's approval.
                foreach (var component in UnityEngine.Object.FindObjectsByType<MonoBehaviour>(FindObjectsInactive.Include, FindObjectsSortMode.None))
                    Bind(component);
                SceneManager.sceneLoaded += BindScene;
                _allowEventImages = allowEventImages;
            }
            catch (Exception e)
            {
                Stop();
                Debug.LogError("[AlwaysDuo] Could not start: " + e.Message);
                return false;
            }

            Application.quitting += OnQuitting;
            return true;
#else
            return false;
#endif
        }

        /// <summary>Closes the endpoint. Registered actions stay for the next <see cref="TryStart"/>.</summary>
        public static void Stop()
        {
            Application.quitting -= OnQuitting;
            SceneManager.sceneLoaded -= BindScene;
            _allowEventImages = false;
            if (_server != null) _server.Dispose();
            else _telemetry?.Dispose();
            _server = null;
            _telemetry = null;
        }

        private static void OnQuitting()
        {
            Stop();
        }
    }
}
