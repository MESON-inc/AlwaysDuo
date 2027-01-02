using System;
using System.Linq;
using AlwaysDuo.Room;

// The reflexes without Unity: dotnet run --project vr-room/Tests
int failures = 0;
void Check(string name, bool ok)
{
    Console.WriteLine((ok ? "ok   " : "FAIL ") + name);
    failures += ok ? 0 : 1;
}

const float Dt = 1 / 72f;
var room = new Senses { ScreenYaw = 0, PlayerYaw = -70, PlayerPitch = -8 };
RobotPose Run(RobotReflexes robot, float seconds, Senses senses, Action<RobotPose> each = null)
{
    RobotPose pose = default;
    for (float t = 0; t < seconds; t += Dt)
    {
        pose = robot.Update(Dt, senses);
        each?.Invoke(pose);
    }

    return pose;
}

float[] All(RobotPose p) => new[]
{
    p.Lift, p.BodyYaw, p.BodyPitch, p.BodyRoll, p.HeadYaw, p.HeadPitch, p.HeadRoll, p.Left.Lift, p.Left.Spread, p.Left.Elbow,
    p.Right.Lift, p.Right.Spread, p.Right.Elbow, p.Face.EyeOpen, p.Face.EyeSmile, p.Face.Brow, p.Face.MouthCurve, p.Face.MouthOpen, p.Face.LookX, p.Face.LookY,
};

{
    var robot = new RobotReflexes(1);
    int blinks = 0, glances = 0;
    bool closed = false, atPlayer = false;
    float still = 0, longest = 0, last = 0;
    Run(robot, 120, room, p =>
    {
        if (p.Face.EyeOpen < 0.2f && !closed) blinks++;
        closed = p.Face.EyeOpen < 0.2f;
        if (robot.IsLookingAtPlayer && !atPlayer) glances++;
        atPlayer = robot.IsLookingAtPlayer;
        still = Math.Abs(p.HeadPitch - last) < 0.0005f ? still + Dt : 0;
        longest = Math.Max(longest, still);
        last = p.HeadPitch;
    });
    Check($"lives without the brain: {blinks} blinks, {glances} glances in two minutes", blinks is > 15 and < 70 && glances is > 5 and < 25);
    Check($"never freezes: {longest:0.00} s", longest < 0.3f);
}

foreach (Emotion emotion in Enum.GetValues<Emotion>())
{
    foreach (Gesture gesture in Enum.GetValues<Gesture>())
    {
        var robot = new RobotReflexes(2);
        Run(robot, 1, room);
        robot.Feel(emotion, 1);
        robot.Do(gesture);
        RobotPose before = robot.Update(Dt, room);
        float fastest = 0;
        bool finite = true;
        Run(robot, 4, room, p =>
        {
            finite &= All(p).All(float.IsFinite);
            fastest = new[] { p.HeadPitch - before.HeadPitch, p.HeadYaw - before.HeadYaw, p.BodyPitch - before.BodyPitch, p.Left.Lift - before.Left.Lift, p.Right.Lift - before.Right.Lift }
                .Select(Math.Abs).Append(fastest).Max();
            before = p;
        });
        if (!finite || fastest > 14 || robot.Gesture != Gesture.None)
            Check($"{emotion} with {gesture} moves without a jump: {fastest:0.0} degrees in a frame", false);
    }
}
Check("every emotion with every gesture moves without a jump, and ends", failures == 0);

{
    float[][] shapes = Enum.GetValues<Emotion>().Select(emotion =>
    {
        var robot = new RobotReflexes(3);
        robot.Feel(emotion, 1);
        RobotPose p = Run(robot, emotion == Emotion.Surprised ? 0.8f : 2, room);
        return new[] { p.Face.EyeSmile, p.Face.Brow, p.Face.MouthCurve, p.Face.MouthOpen, p.BodyPitch / 20, p.Left.Lift / 60 };
    }).ToArray();
    float closest = float.MaxValue;
    for (int i = 0; i < shapes.Length; i++)
        for (int j = 0; j < i; j++)
            closest = Math.Min(closest, shapes[i].Zip(shapes[j], (a, b) => Math.Abs(a - b)).Sum());
    Check($"emotions look different: {closest:0.00}", closest > 0.4f);
}

{
    var weak = new RobotReflexes(4);
    var strong = new RobotReflexes(4);
    weak.Feel(Emotion.Excited, 0.3f);
    strong.Feel(Emotion.Excited, 1);
    Check("a strong feeling moves the arms further", Run(strong, 2, room).Left.Lift > Run(weak, 2, room).Left.Lift + 10);
    Run(strong, 60, room);
    Check("a feeling calms down by itself", strong.Emotion == Emotion.Neutral && strong.Intensity == 0);
    strong.Feel(Emotion.Surprised, 1);
    Run(strong, 6, room);
    Check("a fright passes quickly", strong.Emotion == Emotion.Neutral);
}

{
    var robot = new RobotReflexes(5);
    Run(robot, 1, room);
    Senses voice = room;
    voice.VoiceLevel = 0.08f;
    float first = -1, t = 0;
    Run(robot, 1, voice, p => { t += Dt; if (first < 0 && p.Face.MouthOpen > 0.4f) first = t; });
    Check($"the mouth follows the voice: {first * 1000:0} ms", first is > 0 and < 0.06f && robot.IsSpeaking);
    Check("and closes with it", Run(robot, 0.5f, room).Face.MouthOpen < 0.1f);
    voice.VoiceLevel = 0.002f;
    Run(robot, 1, voice);
    Check("noise is not a voice", !robot.IsSpeaking);
}

{
    var robot = new RobotReflexes(6);
    Run(robot, 1, room);
    Senses looked = room;
    looked.IsPlayerLooking = true;
    RobotPose p = Run(robot, 1.2f, looked);
    Check($"looks back at the player: {p.BodyYaw + p.HeadYaw:0} of -70 degrees", p.BodyYaw + p.HeadYaw < -60);
    robot.LookAt(Attention.Screen, 5);
    p = Run(robot, 1.5f, looked);
    Check("the brain can overrule where it looks", Math.Abs(p.BodyYaw + p.HeadYaw) < 15);
}

{
    var timer = new SeatTimer();
    bool Wait(bool isWorn, bool isTracked, float seconds)
    {
        bool isSeated = false;
        for (float t = 0; t < seconds; t += Dt) isSeated |= timer.Tick(isWorn, isTracked, Dt);
        return isSeated;
    }

    Check("a headset on the desk does not set the seat", !Wait(false, true, 5));
    Check("nor does a pose that is not tracked", !Wait(true, false, 5));
    Check("nor a short moment", !Wait(true, true, 0.5f));
    Check("a worn headset does", Wait(true, true, 1));
    Check("only once, also when tracking is lost for a moment", !Wait(true, true, 5) && !Wait(true, false, 1) && !Wait(true, true, 5));
    Check("again after taking it off", !Wait(false, true, 1) && Wait(true, true, 1.5f));
    timer.Restart();
    Check("again when the origin moved", Wait(true, true, 1.5f));
}

return failures == 0 ? 0 : 1;
