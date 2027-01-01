using UnityEngine;

namespace AlwaysDuo.Room
{
    /// <summary>Whatever can show a <see cref="RobotPose"/>. Implement it to bring another model.</summary>
    public interface IRobotBody
    {
        Transform Head { get; }
        void Apply(in RobotPose pose);
    }

    /// <summary>The first robot, made of simple solids. It sits at the origin of its parent and faces forward.</summary>
    public sealed class RobotBody : IRobotBody
    {
        private static readonly int Eyes = Shader.PropertyToID("_Eyes");
        private static readonly int Mouth = Shader.PropertyToID("_Mouth");
        private static readonly int Look = Shader.PropertyToID("_Look");

        private readonly Transform _body, _head;
        private readonly Arm _left, _right;
        private readonly Material _face;

        public Transform Head => _head;

        public RobotBody(Transform seat)
        {
            Material white = Shapes.Surface(new Color(0.88f, 0.87f, 0.84f), 0.6f);
            Material joint = Shapes.Surface(new Color(0.16f, 0.17f, 0.19f), 0.4f);
            Material glow = Shapes.Glow(new Color(0.25f, 0.85f, 1));
            _face = new Material(Shader.Find("AlwaysDuo/RobotFace"));

            foreach (int side in new[] { -1, 1 })
            {
                Transform hip = Shapes.Pivot("Leg", seat, new Vector3(side * 0.075f, 0.06f, 0.04f));
                Shapes.Solid(PrimitiveType.Capsule, "Thigh", hip, new Vector3(0, 0, 0.09f), new Vector3(0.085f, 0.1f, 0.085f), white).localRotation = Quaternion.Euler(90, 0, 0);
                Shapes.Solid(PrimitiveType.Sphere, "Knee", hip, new Vector3(0, 0, 0.19f), Vector3.one * 0.08f, joint);
                Shapes.Solid(PrimitiveType.Capsule, "Shin", hip, new Vector3(0, -0.09f, 0.2f), new Vector3(0.075f, 0.08f, 0.075f), white);
                Shapes.Solid(PrimitiveType.Sphere, "Foot", hip, new Vector3(0, -0.18f, 0.235f), new Vector3(0.095f, 0.07f, 0.15f), white);
            }

            _body = Shapes.Pivot("Body", seat, new Vector3(0, 0.05f, 0));
            Shapes.Solid(PrimitiveType.Sphere, "Hips", _body, new Vector3(0, 0.02f, 0), new Vector3(0.2f, 0.13f, 0.17f), joint);
            Shapes.Ball("Chest", _body, new Vector3(0, 0.145f, 0), new Vector3(0.25f, 0.27f, 0.21f), white);
            Shapes.Solid(PrimitiveType.Cube, "Backpack", _body, new Vector3(0, 0.16f, -0.1f), new Vector3(0.14f, 0.15f, 0.07f), white);
            Shapes.Solid(PrimitiveType.Sphere, "Light", _body, new Vector3(0, 0.155f, 0.1f), new Vector3(0.045f, 0.045f, 0.02f), glow);
            Shapes.Solid(PrimitiveType.Cylinder, "Neck", _body, new Vector3(0, 0.285f, 0), new Vector3(0.07f, 0.025f, 0.07f), joint);
            _left = new Arm(_body, -1, white, joint);
            _right = new Arm(_body, 1, white, joint);

            _head = Shapes.Pivot("Head", _body, new Vector3(0, 0.3f, 0));
            Shapes.Ball("Shell", _head, new Vector3(0, 0.13f, 0), new Vector3(0.36f, 0.29f, 0.3f), white);
            Shapes.Ball("Visor", _head, new Vector3(0, 0.125f, 0.047f), new Vector3(0.29f, 0.215f, 0.235f), _face);
            foreach (int side in new[] { -1, 1 })
            {
                Shapes.Solid(PrimitiveType.Cylinder, "Ear", _head, new Vector3(side * 0.178f, 0.13f, 0), new Vector3(0.1f, 0.016f, 0.1f), joint).localRotation = Quaternion.Euler(0, 0, 90);
                Shapes.Solid(PrimitiveType.Cylinder, "Ear light", _head, new Vector3(side * 0.193f, 0.13f, 0), new Vector3(0.05f, 0.004f, 0.05f), glow).localRotation = Quaternion.Euler(0, 0, 90);
            }
        }

        public void Apply(in RobotPose pose)
        {
            _body.localPosition = new Vector3(0, 0.05f + pose.Lift, 0);
            _body.localRotation = Quaternion.Euler(pose.BodyPitch, pose.BodyYaw, pose.BodyRoll);
            _head.localRotation = Quaternion.Euler(pose.HeadPitch, pose.HeadYaw, pose.HeadRoll);
            _left.Apply(pose.Left);
            _right.Apply(pose.Right);
            FacePose face = pose.Face;
            _face.SetVector(Eyes, new Vector4(face.EyeOpen, face.EyeSmile, face.Brow));
            _face.SetVector(Mouth, new Vector4(face.MouthCurve, face.MouthOpen));
            _face.SetVector(Look, new Vector4(face.LookX, face.LookY));
        }

        private sealed class Arm
        {
            private readonly int _side;
            private readonly Transform _shoulder, _elbow;

            public Arm(Transform body, int side, Material white, Material joint)
            {
                _side = side;
                _shoulder = Shapes.Pivot("Arm", body, new Vector3(side * 0.135f, 0.215f, 0));
                Shapes.Solid(PrimitiveType.Sphere, "Shoulder", _shoulder, Vector3.zero, Vector3.one * 0.085f, joint);
                Shapes.Solid(PrimitiveType.Capsule, "Upper arm", _shoulder, new Vector3(0, -0.07f, 0), new Vector3(0.062f, 0.065f, 0.062f), white);
                _elbow = Shapes.Pivot("Elbow", _shoulder, new Vector3(0, -0.135f, 0));
                Shapes.Solid(PrimitiveType.Sphere, "Joint", _elbow, Vector3.zero, Vector3.one * 0.058f, joint);
                Shapes.Solid(PrimitiveType.Capsule, "Forearm", _elbow, new Vector3(0, -0.06f, 0), new Vector3(0.066f, 0.058f, 0.066f), white);
                Shapes.Solid(PrimitiveType.Sphere, "Hand", _elbow, new Vector3(0, -0.135f, 0), new Vector3(0.07f, 0.075f, 0.07f), joint);
            }

            public void Apply(in ArmPose pose)
            {
                _shoulder.localRotation = Quaternion.AngleAxis(-pose.Lift, Vector3.right) * Quaternion.AngleAxis(_side * pose.Spread, Vector3.forward);
                _elbow.localRotation = Quaternion.AngleAxis(-pose.Elbow, Vector3.right);
            }
        }
    }
}
