using System;
using System.Threading;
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

        public static bool IsRunning => _server != null;

        /// <summary>Clears what is left of the last play session when domain reload is off.</summary>
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        private static void ResetStaticState()
        {
            Stop();
            _actions = new ActionList();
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

        /// <summary>
        /// Opens the local endpoint. Returns false on platforms other than desktop, or when it
        /// could not be opened (the reason is logged). Does nothing if it is already running.
        /// </summary>
        /// <param name="about">Short introduction for the AI: the game, its role and where to start.</param>
        /// <param name="gameName">Name shown to the AI. The product name if left out.</param>
        public static bool TryStart(string about = null, string gameName = null)
        {
#if UNITY_EDITOR || UNITY_STANDALONE
            if (IsRunning)
            {
                return true;
            }

            try
            {
                string name = string.IsNullOrWhiteSpace(gameName) ? Application.productName : gameName;
                _server = new GameServer(name, about, _actions, SynchronizationContext.Current, Debug.LogException);
            }
            catch (Exception e)
            {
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
            _server?.Dispose();
            _server = null;
        }

        private static void OnQuitting()
        {
            Stop();
        }
    }
}
