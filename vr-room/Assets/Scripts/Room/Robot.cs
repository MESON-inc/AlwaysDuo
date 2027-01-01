using System;
using UnityEngine;

namespace AlwaysDuo.Room
{
    /// <summary>Connects senses, reflexes and body.</summary>
    public sealed class Robot : MonoBehaviour
    {
        private const float LookingCosine = 0.9f; // About 25 degrees

        private IRobotBody _body;
        private Transform _player;
        private Func<float> _voice;

        public RobotReflexes Reflexes { get; } = new RobotReflexes(Environment.TickCount);
        public bool IsPlayerLooking { get; private set; }

        public void Init(IRobotBody body, Transform player, Func<float> voice)
        {
            _body = body;
            _player = player;
            _voice = voice;
        }

        private void Update()
        {
            Vector3 head = _body.Head.position;
            IsPlayerLooking = Vector3.Dot(_player.forward, (head - _player.position).normalized) > LookingCosine;
            Vector2 screen = Direction(GameScreen.Center - head);
            Vector2 player = Direction(_player.position - head);
            _body.Apply(Reflexes.Update(Time.deltaTime, new Senses
            {
                VoiceLevel = _voice(),
                ScreenYaw = screen.x,
                ScreenPitch = screen.y,
                PlayerYaw = player.x,
                PlayerPitch = player.y,
                IsPlayerLooking = IsPlayerLooking,
            }));
        }

        // Yaw and pitch as seen from the seat
        private Vector2 Direction(Vector3 way)
        {
            way = transform.InverseTransformDirection(way);
            float flat = new Vector2(way.x, way.z).magnitude;
            return new Vector2(Mathf.Atan2(way.x, way.z), -Mathf.Atan2(way.y, flat)) * Mathf.Rad2Deg;
        }
    }
}
