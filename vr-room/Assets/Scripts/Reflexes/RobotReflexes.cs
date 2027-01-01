using System;

namespace AlwaysDuo.Room
{
    /// <summary>What the body senses in one frame. Directions are degrees as seen from the robot's seat.</summary>
    public struct Senses
    {
        public float VoiceLevel; // RMS of the AI's voice, 0 to 1
        public float ScreenYaw, ScreenPitch;
        public float PlayerYaw, PlayerPitch;
        public bool IsPlayerLooking; // At the robot
    }

    /// <summary>
    /// The spinal cord: turns feelings into movement, and keeps the body alive while the brain
    /// is busy. It never waits for the AI.
    /// </summary>
    public sealed class RobotReflexes
    {
        private const float VoiceFloor = 0.004f; // Below this it is noise
        private const float VoiceFull = 0.12f;
        private const float MaxHeadYaw = 65;

        private readonly Random _random;
        private readonly Mood _mood = new Mood();
        private Manner _manner = Manner.Of(Emotion.Neutral);
        private float _time, _beat;

        private Attention _wish;
        private float _wishLeft;
        private bool _looksAtPlayer;
        private float _glanceLeft = 3;
        private float _stareSeconds;
        private float _gazeYaw, _gazePitch, _bodyYaw;
        private bool _hasGaze;

        private float _blinkIn = 2, _blinkAge = 1;
        private float _voice, _speech, _nod;
        private float _sinceVoice = 10;

        private Gesture _gesture;
        private float _gestureAge;

        public RobotReflexes(int seed)
        {
            _random = new Random(seed);
            _time = Range(0, 100); // Two robots should not breathe together
        }

        public Emotion Emotion => _mood.Emotion;
        public float Intensity => _mood.Intensity;
        public Gesture Gesture => _gesture;
        public bool IsSpeaking => _sinceVoice < 0.6f;
        public bool IsLookingAtPlayer => _looksAtPlayer;

        public void Feel(Emotion emotion, float intensity)
        {
            _mood.Feel(emotion, intensity);
        }

        public void LookAt(Attention attention, float seconds)
        {
            _wish = attention;
            _wishLeft = seconds;
        }

        public void Do(Gesture gesture)
        {
            _gesture = gesture;
            _gestureAge = 0;
        }

        public RobotPose Update(float dt, Senses senses)
        {
            dt = Math.Min(dt, 0.1f); // A hitch must not throw the body around
            _time += dt;
            _mood.Update(dt);
            _manner = Manner.Lerp(_manner, _mood.Manner, Ease(_mood.Emotion == Emotion.Surprised ? 16 : 5, dt));
            _beat += dt * _manner.Tempo;
            Listen(dt, senses.VoiceLevel);
            ChooseTarget(dt, senses);

            RobotPose pose = Posture();
            Gaze(ref pose, dt, senses);
            Face(ref pose, dt);
            ApplyGesture(ref pose, dt);
            return pose;
        }

        private void Listen(float dt, float level)
        {
            float target = Clamp01((level - VoiceFloor) / (VoiceFull - VoiceFloor));
            target = (float)Math.Sqrt(target); // Quiet speech should be visible too
            bool starts = target > 0.25f && _voice < 0.12f;
            _voice += (target - _voice) * Ease(target > _voice ? 45 : 18, dt);
            _sinceVoice = target > 0.08f ? 0 : _sinceVoice + dt;
            _speech += ((IsSpeaking ? 1 : 0) - _speech) * Ease(6, dt);
            _nod = starts ? Range(2, 6) : _nod * (1 - Ease(7, dt)); // Stress a new word with the head
        }

        private void ChooseTarget(float dt, Senses senses)
        {
            _wishLeft -= dt;
            _stareSeconds = senses.IsPlayerLooking ? _stareSeconds + dt : 0;
            if (_wishLeft > 0 && _wish != Attention.Auto)
            {
                _looksAtPlayer = _wish == Attention.Player;
                _glanceLeft = 1;
                return;
            }

            _glanceLeft -= dt;
            // Being looked at is answered after a moment, but not stared back at for ever.
            if (_stareSeconds > 0.25f && _stareSeconds - dt <= 0.25f)
            {
                _looksAtPlayer = true;
                _glanceLeft = Range(2, 4);
            }
            else if (_glanceLeft <= 0)
            {
                _looksAtPlayer = !_looksAtPlayer;
                bool isChatting = IsSpeaking || senses.IsPlayerLooking;
                _glanceLeft = _looksAtPlayer
                    ? isChatting ? Range(1.5f, 3.5f) : Range(0.7f, 1.4f)
                    : isChatting ? Range(2, 4) : Range(6, 14);
            }
        }

        private RobotPose Posture()
        {
            float energy = _manner.Energy;
            float breath = Sin(_time * 0.24f);
            float bounce = Math.Abs(Sin(_beat * 0.5f)); // Lands at every beat
            float talk = _speech * Wander(1.3f, 7);
            var pose = new RobotPose
            {
                Lift = 0.003f * breath + 0.005f * (energy - 0.4f) * bounce,
                BodyPitch = _manner.Lean + 0.8f * breath + 1.5f * talk,
                BodyRoll = energy * 0.9f * Wander(0.13f, 1) + energy * 0.6f * Sin(_beat * 0.5f),
                HeadPitch = _manner.HeadPitch + energy * 1.2f * Wander(0.17f, 2) + _nod,
                HeadRoll = _manner.HeadRoll * Lean(0.06f) + energy * 1.3f * Wander(0.11f, 3) + 3 * talk,
            };
            pose.Left = Arm(4, 1);
            pose.Right = Arm(5, -1);
            return pose;
        }

        private ArmPose Arm(int channel, int side)
        {
            float energy = _manner.Energy;
            float talk = _speech * (0.5f + 0.5f * Wander(0.7f, channel + 10));
            return new ArmPose
            {
                Lift = 22 + _manner.ArmLift + energy * 2 * Wander(0.15f, channel) + energy * 1.5f * Sin(_beat + side * 0.06f) + 16 * talk,
                Spread = 12 + _manner.ArmSpread + energy * 1.2f * Wander(0.12f, channel + 20) + 7 * talk,
                Elbow = 48 + 0.4f * _manner.ArmLift + 14 * talk,
            };
        }

        private void Gaze(ref RobotPose pose, float dt, Senses senses)
        {
            float yaw = _looksAtPlayer ? senses.PlayerYaw : senses.ScreenYaw;
            float pitch = _looksAtPlayer ? senses.PlayerPitch : senses.ScreenPitch;
            if (!_looksAtPlayer)
            {
                yaw += 5 * Wander(0.21f, 30); // Follows something on the screen
                pitch += 3 * Wander(0.19f, 31);
            }

            if (!_hasGaze)
            {
                _gazeYaw = yaw;
                _gazePitch = pitch;
                _hasGaze = true;
            }

            _gazeYaw += (yaw - _gazeYaw) * Ease(7, dt);
            _gazePitch += (pitch - _gazePitch) * Ease(7, dt);
            // The body follows a little, and later than the head.
            _bodyYaw += (_gazeYaw * 0.35f - _bodyYaw) * Ease(2.5f, dt);
            pose.BodyYaw = _bodyYaw;
            pose.HeadYaw = Clamp(_gazeYaw - _bodyYaw, -MaxHeadYaw, MaxHeadYaw);
            pose.HeadPitch += _gazePitch - 0.6f * pose.BodyPitch; // The head stays level while the body leans
            // The eyes are there first.
            pose.Face.LookX = Clamp((yaw - _gazeYaw) / 20 + 0.15f * Wander(0.4f, 32), -1, 1);
            pose.Face.LookY = Clamp((_gazePitch - pitch) / 15 + 0.1f * Wander(0.35f, 33), -1, 1);
            if (_mood.Emotion == Emotion.Thinking && !IsSpeaking)
            {
                pose.Face.LookY = Math.Max(pose.Face.LookY, 0.7f * _mood.Intensity);
            }
        }

        private void Face(ref RobotPose pose, float dt)
        {
            _blinkIn -= dt;
            _blinkAge += dt;
            if (_blinkIn <= 0)
            {
                _blinkAge = 0;
                _blinkIn = _random.NextDouble() < 0.15 ? 0.3f : Range(2, 6); // Sometimes twice
            }

            float lid = Clamp01(Math.Abs(_blinkAge - 0.07f) / 0.07f);
            pose.Face.EyeOpen = _manner.EyeOpen * lid;
            pose.Face.EyeSmile = _manner.EyeSmile;
            pose.Face.Brow = _manner.Brow;
            pose.Face.MouthCurve = _manner.MouthCurve;
            // While it talks the voice moves the mouth, not the feeling.
            float rest = _manner.MouthOpen * (1 - _speech);
            pose.Face.MouthOpen = Clamp01(Math.Max(rest, _voice));
        }

        private void ApplyGesture(ref RobotPose pose, float dt)
        {
            if (_gesture == Gesture.None)
            {
                return;
            }

            float length = Length(_gesture);
            _gestureAge += dt;
            if (_gestureAge >= length)
            {
                _gesture = Gesture.None;
                return;
            }

            float t = _gestureAge;
            float weight = Smooth(Math.Min(t / 0.25f, (length - t) / 0.35f));
            switch (_gesture)
            {
                case Gesture.Nod:
                    pose.HeadPitch += weight * 11 * (1 - (float)Math.Cos(t * 2 * Math.PI * 1.8)) * 0.8f;
                    break;
                case Gesture.ShakeHead:
                    pose.HeadYaw += weight * 20 * Sin(t * 1.7f);
                    break;
                case Gesture.Wave:
                    Blend(ref pose.Right, weight, 150, 30 + 18 * Sin(t * 2.2f), 30 + 15 * Sin(t * 2.2f));
                    break;
                case Gesture.Clap:
                    float gap = 9 * (1 + Sin(t * 3.2f));
                    Blend(ref pose.Left, weight, 72, gap - 16, 35);
                    Blend(ref pose.Right, weight, 72, gap - 16, 35);
                    break;
                case Gesture.Cheer:
                    float pump = 10 * Sin(t * 2.4f);
                    Blend(ref pose.Left, weight, 165 + pump, 24, 12);
                    Blend(ref pose.Right, weight, 165 + pump, 24, 12);
                    pose.Lift += weight * 0.03f * Math.Abs(Sin(t * 1.2f));
                    break;
                case Gesture.PointAtScreen:
                    Blend(ref pose.Right, weight, 96 + 3 * Sin(t * 1.5f), 2, 0);
                    pose.BodyPitch += weight * 5;
                    break;
            }
        }

        private static float Length(Gesture gesture)
        {
            switch (gesture)
            {
                case Gesture.Nod: return 1.3f;
                case Gesture.ShakeHead: return 1.5f;
                case Gesture.PointAtScreen: return 2.6f;
                default: return 2.2f;
            }
        }

        private static void Blend(ref ArmPose arm, float weight, float lift, float spread, float elbow)
        {
            arm.Lift += (lift - arm.Lift) * weight;
            arm.Spread += (spread - arm.Spread) * weight;
            arm.Elbow += (elbow - arm.Elbow) * weight;
        }

        // A smooth value from about -1 to 1 that does not repeat noticeably.
        private float Wander(float hertz, int channel)
        {
            float shift = channel * 1.7f;
            return 0.6f * Sin(_time * hertz + shift) + 0.4f * Sin(_time * hertz * 2.37f + shift * 3.1f);
        }

        // The head tilts to one side for a while, then to the other.
        private float Lean(float hertz)
        {
            return Clamp(Sin(_time * hertz) * 4, -1, 1);
        }

        private float Range(float min, float max)
        {
            return min + (float)_random.NextDouble() * (max - min);
        }

        // One turn per unit
        private static float Sin(float turns)
        {
            return (float)Math.Sin(turns * 2 * Math.PI);
        }

        // Share of the way to go in this frame, whatever the frame rate is
        private static float Ease(float speed, float dt)
        {
            return 1 - (float)Math.Exp(-speed * dt);
        }

        private static float Smooth(float t)
        {
            t = Clamp01(t);
            return t * t * (3 - 2 * t);
        }

        private static float Clamp01(float value)
        {
            return Clamp(value, 0, 1);
        }

        private static float Clamp(float value, float min, float max)
        {
            return Math.Min(max, Math.Max(min, value));
        }
    }
}
