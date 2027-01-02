namespace AlwaysDuo.Room
{
    /// <summary>
    /// Says when to put the player on the sofa: once, after the headset has been worn and tracked
    /// without a break for a second. Taking it off, or a moved origin, makes it start again.
    /// </summary>
    public sealed class SeatTimer
    {
        private const float SettleSeconds = 1;

        private float _settled;
        private bool _isDone;

        public void Restart()
        {
            _settled = 0;
            _isDone = false;
        }

        public bool Tick(bool isWorn, bool isTracked, float seconds)
        {
            if (!isWorn)
            {
                Restart();
                return false;
            }

            if (_isDone)
            {
                return false; // Lost tracking for a moment: the seat is still right
            }

            _settled = isTracked ? _settled + seconds : 0;
            return _isDone = _settled >= SettleSeconds;
        }
    }
}
