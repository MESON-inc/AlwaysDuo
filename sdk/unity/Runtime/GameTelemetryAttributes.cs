using System;


namespace AlwaysDuo
{
    /// <summary>Share a scalar field or side-effect-free property without emitting change events.</summary>
    [AttributeUsage(AttributeTargets.Field | AttributeTargets.Property, Inherited = false)]
    public sealed class GameStateAttribute :
#if UNITY_2017_1_OR_NEWER
        UnityEngine.Scripting.PreserveAttribute
#else
        System.Attribute
#endif
    {
        public string Label { get; }
        public string Unit { get; set; }
        public string Id { get; set; }

        public GameStateAttribute(string label = null) => Label = label;
    }

    /// <summary>Subscribe to a main-thread C# event while local sharing is active.</summary>
    [AttributeUsage(AttributeTargets.Event, Inherited = false)]
    public sealed class GameEventAttribute :
#if UNITY_2017_1_OR_NEWER
        UnityEngine.Scripting.PreserveAttribute
#else
        System.Attribute
#endif
    {
        public string Label { get; }
        public string Id { get; set; }

        public GameEventAttribute(string label = null) => Label = label;
    }
}
