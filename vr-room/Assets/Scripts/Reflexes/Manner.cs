using System;

namespace AlwaysDuo.Room
{
    /// <summary>
    /// How an emotion colours everything the body does. Emotions are blended by mixing these
    /// numbers, so a weak feeling is a small change and not another animation.
    /// </summary>
    public struct Manner
    {
        public float Energy;     // Size of bounces and idle movement. 1 is calm
        public float Tempo;      // Speed of bounces in Hz
        public float HeadPitch;  // Degrees, positive looks down
        public float HeadRoll;   // Degrees
        public float Lean;       // Degrees, positive leans forward
        public float ArmLift;    // Degrees, both arms to the front
        public float ArmSpread;  // Degrees, both arms to the side
        public float EyeOpen;    // 1 is normal
        public float EyeSmile;   // 0 to 1, the lower lid pushes up
        public float Brow;       // -1 worried, 1 angry
        public float MouthCurve; // -1 to 1
        public float MouthOpen;  // 0 to 1

        public static Manner Of(Emotion emotion)
        {
            switch (emotion)
            {
                case Emotion.Happy:
                    return new Manner { Energy = 2f, Tempo = 1.1f, HeadPitch = -4, HeadRoll = 6, Lean = 0, ArmLift = 12, ArmSpread = 12, EyeOpen = 1, EyeSmile = 0.8f, MouthCurve = 1, MouthOpen = 0.15f };
                case Emotion.Excited:
                    return new Manner { Energy = 4.5f, Tempo = 2.2f, HeadPitch = -8, HeadRoll = 0, Lean = 7, ArmLift = 45, ArmSpread = 25, EyeOpen = 1.15f, EyeSmile = 0.45f, MouthCurve = 1, MouthOpen = 0.6f };
                case Emotion.Surprised:
                    return new Manner { Energy = 0.6f, Tempo = 0.5f, HeadPitch = -10, HeadRoll = 0, Lean = -11, ArmLift = 35, ArmSpread = 35, EyeOpen = 1.3f, EyeSmile = 0, MouthCurve = 0, MouthOpen = 0.75f };
                case Emotion.Worried:
                    return new Manner { Energy = 1.3f, Tempo = 0.8f, HeadPitch = 5, HeadRoll = -5, Lean = 9, ArmLift = 38, ArmSpread = -6, EyeOpen = 1.1f, EyeSmile = 0, Brow = -0.8f, MouthCurve = -0.45f, MouthOpen = 0.05f };
                case Emotion.Sad:
                    return new Manner { Energy = 0.4f, Tempo = 0.25f, HeadPitch = 20, HeadRoll = -7, Lean = 12, ArmLift = -4, ArmSpread = -4, EyeOpen = 0.65f, EyeSmile = 0, Brow = -1, MouthCurve = -0.9f, MouthOpen = 0 };
                case Emotion.Frustrated:
                    return new Manner { Energy = 1.6f, Tempo = 1.6f, HeadPitch = 8, HeadRoll = 0, Lean = 5, ArmLift = 18, ArmSpread = 20, EyeOpen = 0.85f, EyeSmile = 0, Brow = 0.9f, MouthCurve = -0.6f, MouthOpen = 0.05f };
                case Emotion.Thinking:
                    return new Manner { Energy = 0.7f, Tempo = 0.3f, HeadPitch = -3, HeadRoll = 13, Lean = 2, ArmLift = 14, ArmSpread = 0, EyeOpen = 0.8f, EyeSmile = 0, MouthCurve = -0.1f, MouthOpen = 0 };
                default:
                    return new Manner { Energy = 1, Tempo = 0.45f, EyeOpen = 1, MouthCurve = 0.45f };
            }
        }

        public static Manner Lerp(Manner a, Manner b, float t)
        {
            float Mix(float x, float y) => x + (y - x) * t;
            return new Manner
            {
                Energy = Mix(a.Energy, b.Energy),
                Tempo = Mix(a.Tempo, b.Tempo),
                HeadPitch = Mix(a.HeadPitch, b.HeadPitch),
                HeadRoll = Mix(a.HeadRoll, b.HeadRoll),
                Lean = Mix(a.Lean, b.Lean),
                ArmLift = Mix(a.ArmLift, b.ArmLift),
                ArmSpread = Mix(a.ArmSpread, b.ArmSpread),
                EyeOpen = Mix(a.EyeOpen, b.EyeOpen),
                EyeSmile = Mix(a.EyeSmile, b.EyeSmile),
                Brow = Mix(a.Brow, b.Brow),
                MouthCurve = Mix(a.MouthCurve, b.MouthCurve),
                MouthOpen = Mix(a.MouthOpen, b.MouthOpen),
            };
        }
    }

    /// <summary>A feeling that stays for a while and then calms down by itself.</summary>
    public sealed class Mood
    {
        private const float HoldSeconds = 4;

        private float _peak;
        private float _age;

        public Emotion Emotion { get; private set; } = Emotion.Neutral;

        public float Intensity
        {
            get
            {
                float fading = Math.Max(0, _age - Hold);
                float value = _peak * (float)Math.Pow(0.5, fading / HalfLife);
                return value < 0.05f ? 0 : value;
            }
        }

        // A fright passes quickly. Sadness stays.
        private float Hold => Emotion == Emotion.Surprised ? 1.2f : HoldSeconds;
        private float HalfLife => Emotion == Emotion.Surprised ? 0.8f : Emotion == Emotion.Sad ? 12 : 8;

        public void Feel(Emotion emotion, float intensity)
        {
            Emotion = emotion;
            _peak = Math.Min(1, Math.Max(0, intensity));
            _age = 0;
        }

        public void Update(float dt)
        {
            _age += dt;
            if (Intensity == 0)
            {
                Emotion = Emotion.Neutral;
            }
        }

        public Manner Manner => Manner.Lerp(Manner.Of(Emotion.Neutral), Manner.Of(Emotion), Intensity);
    }
}
