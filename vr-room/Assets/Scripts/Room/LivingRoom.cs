using UnityEngine;
using UnityEngine.Rendering;

namespace AlwaysDuo.Room
{
    /// <summary>A plain living room in the evening. The player sits at the origin and faces +Z.</summary>
    public sealed class LivingRoom
    {
        public const float SeatHeight = 0.42f;
        public static readonly Vector3 PlayerEyes = new Vector3(0, 1.15f, 0);

        public Transform RobotSeat { get; }

        public LivingRoom(Transform root)
        {
            Material floor = Shapes.Surface(new Color(0.3f, 0.19f, 0.12f), 0.45f);
            Material wall = Shapes.Surface(new Color(0.52f, 0.42f, 0.34f));
            Material wood = Shapes.Surface(new Color(0.22f, 0.13f, 0.08f), 0.3f);
            Material fabric = Shapes.Surface(new Color(0.55f, 0.47f, 0.38f), 0.05f);
            Material purple = Shapes.Surface(new Color(0.24f, 0.13f, 0.27f), 0.05f);
            Material rug = Shapes.Surface(new Color(0.4f, 0.33f, 0.29f), 0);
            Material leaf = Shapes.Surface(new Color(0.12f, 0.24f, 0.1f), 0.2f);
            Material lampshade = Shapes.Glow(new Color(1, 0.72f, 0.42f));

            void Box(string name, Vector3 position, Vector3 size, Material material) =>
                Shapes.Solid(PrimitiveType.Cube, name, root, position, size, material);

            Box("Floor", new Vector3(0, -0.05f, 1), new Vector3(8, 0.1f, 8), floor);
            Box("Ceiling", new Vector3(0, 2.85f, 1), new Vector3(8, 0.1f, 8), wall);
            Box("Wall left", new Vector3(-4, 1.4f, 1), new Vector3(0.1f, 2.8f, 8), wall);
            Box("Wall right", new Vector3(4, 1.4f, 1), new Vector3(0.1f, 2.8f, 8), wall);
            Box("Wall front", new Vector3(0, 1.4f, 5), new Vector3(8, 2.8f, 0.1f), wall);
            Box("Wall back", new Vector3(0, 1.4f, -3), new Vector3(8, 2.8f, 0.1f), wall);
            Box("Rug", new Vector3(0, 0.005f, 1.6f), new Vector3(3.4f, 0.01f, 2.2f), rug);

            foreach (int side in new[] { -1, 1 })
            {
                var sky = Shapes.Solid(PrimitiveType.Quad, "Window", root, new Vector3(side * 3.94f, 1.55f, 2.2f), new Vector3(2.6f, 1.7f, 1), new Material(Shader.Find("AlwaysDuo/Dusk")));
                sky.localRotation = Quaternion.Euler(0, side * 90, 0);
                Box("Window top", new Vector3(side * 3.92f, 2.43f, 2.2f), new Vector3(0.08f, 0.08f, 2.76f), wood);
                Box("Window bottom", new Vector3(side * 3.92f, 0.67f, 2.2f), new Vector3(0.14f, 0.08f, 2.76f), wood);
                for (int i = -1; i <= 1; i++)
                {
                    Box("Window post", new Vector3(side * 3.92f, 1.55f, 2.2f + i * 1.34f), new Vector3(0.07f, 1.7f, 0.07f), wood);
                }

                Box("Table", new Vector3(side * 2.7f, 0.25f, 3.9f), new Vector3(0.5f, 0.5f, 0.5f), wood);
                Shapes.Solid(PrimitiveType.Cylinder, "Lamp foot", root, new Vector3(side * 2.7f, 0.62f, 3.9f), new Vector3(0.06f, 0.14f, 0.06f), wood);
                Shapes.Solid(PrimitiveType.Cylinder, "Lampshade", root, new Vector3(side * 2.7f, 0.87f, 3.9f), new Vector3(0.3f, 0.13f, 0.3f), lampshade);
                Light(root, LightType.Point, new Vector3(side * 2.6f, 1.15f, 3.6f), new Color(1, 0.66f, 0.38f), 1.5f, 5);
                Shapes.Solid(PrimitiveType.Cylinder, "Pot", root, new Vector3(side * 3.45f, 0.16f, 0.6f), new Vector3(0.32f, 0.16f, 0.32f), wood);
                for (int i = 0; i < 7; i++)
                {
                    Transform blade = Shapes.Solid(PrimitiveType.Sphere, "Leaf", root, new Vector3(side * 3.45f, 0.62f, 0.6f), new Vector3(0.1f, 0.75f, 0.03f), leaf);
                    blade.localRotation = Quaternion.Euler(0, i * 51, 0) * Quaternion.Euler(24, 0, 0);
                    blade.localPosition += blade.localRotation * new Vector3(0, 0.1f, 0);
                }
            }

            // The sofa carries both. Its seat ends before the knees.
            Box("Sofa base", new Vector3(0.35f, 0.14f, -0.05f), new Vector3(2.5f, 0.24f, 0.8f), fabric);
            for (int i = 0; i < 3; i++)
            {
                Box("Cushion", new Vector3(-0.45f + i * 0.8f, 0.34f, 0), new Vector3(0.78f, 0.16f, 0.72f), fabric);
                Box("Back", new Vector3(-0.45f + i * 0.8f, 0.64f, -0.42f), new Vector3(0.78f, 0.62f, 0.2f), fabric);
            }

            Box("Armrest left", new Vector3(-0.97f, 0.36f, -0.05f), new Vector3(0.22f, 0.62f, 0.82f), fabric);
            Box("Armrest right", new Vector3(1.67f, 0.36f, 0.2f), new Vector3(0.22f, 0.62f, 1.32f), fabric);
            Box("Long seat base", new Vector3(1.15f, 0.14f, 0.6f), new Vector3(0.82f, 0.24f, 0.5f), fabric);
            Box("Long seat", new Vector3(1.15f, 0.34f, 0.62f), new Vector3(0.78f, 0.16f, 0.5f), fabric);
            Shapes.Solid(PrimitiveType.Cube, "Pillow", root, new Vector3(1.32f, 0.6f, -0.2f), new Vector3(0.36f, 0.36f, 0.13f), purple).localRotation = Quaternion.Euler(-16, 0, 12);

            // To the right and in front, so that it is seen without turning away from the game.
            RobotSeat = Shapes.Pivot("Robot", root, new Vector3(0.92f, SeatHeight, 0.72f));
            RobotSeat.localRotation = Quaternion.Euler(0, -20, 0);

            Light sun = Light(root, LightType.Directional, Vector3.zero, new Color(1, 0.85f, 0.7f), 1, 0);
            sun.transform.localRotation = Quaternion.Euler(48, 35, 0);
            sun.shadows = LightShadows.Soft;
            sun.shadowStrength = 0.6f;
            // The glow of the screen on the two of them
            Light(root, LightType.Point, new Vector3(0.3f, 1.4f, 1.7f), new Color(0.85f, 0.85f, 1), 0.7f, 3);
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.62f, 0.54f, 0.52f);
            RenderSettings.ambientEquatorColor = new Color(0.52f, 0.43f, 0.38f);
            RenderSettings.ambientGroundColor = new Color(0.3f, 0.23f, 0.19f);
        }

        private static Light Light(Transform root, LightType type, Vector3 position, Color color, float intensity, float range)
        {
            var light = Shapes.Pivot("Light", root, position).gameObject.AddComponent<Light>();
            light.type = type;
            light.color = color;
            light.intensity = intensity;
            light.renderMode = LightRenderMode.ForcePixel;
            if (range > 0)
            {
                light.range = range;
            }

            return light;
        }
    }
}
