namespace AlwaysDuo.Room
{
    /// <summary>
    /// One frame of the body, without saying how the robot is built. Angles in degrees.
    /// Yaw is positive to the robot's right, pitch is positive down or forward.
    /// </summary>
    public struct RobotPose
    {
        public float Lift; // Metres
        public float BodyYaw, BodyPitch, BodyRoll;
        public float HeadYaw, HeadPitch, HeadRoll; // Relative to the body
        public ArmPose Left, Right;
        public FacePose Face;
    }

    public struct ArmPose
    {
        public float Lift;   // 0 hangs down, 90 points forward, 180 points up
        public float Spread; // Away from the body
        public float Elbow;  // 0 is straight
    }

    public struct FacePose
    {
        public float EyeOpen, EyeSmile, Brow, MouthCurve, MouthOpen;
        public float LookX, LookY; // -1 to 1, robot's right and up
    }
}
