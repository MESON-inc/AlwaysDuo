namespace AlwaysDuo.Room
{
    /// <summary>What the brain (the AI) feels. How the body shows it is up to the reflexes.</summary>
    public enum Emotion
    {
        Neutral,
        Happy,
        Excited,
        Surprised,
        Worried,
        Sad,
        Frustrated,
        Thinking,
    }

    public enum Attention
    {
        /// <summary>The reflexes decide: mostly the screen, the player now and then.</summary>
        Auto,
        Screen,
        Player,
    }

    public enum Gesture
    {
        None,
        Nod,
        ShakeHead,
        Wave,
        Clap,
        Cheer,
        PointAtScreen,
    }
}
