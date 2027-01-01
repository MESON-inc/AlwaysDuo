using UnityEngine;

namespace AlwaysDuo.Room
{
    /// <summary>Simple solids. The room and the robot are made of nothing else.</summary>
    internal static class Shapes
    {
        private static Mesh _ball;

        public static Transform Pivot(string name, Transform parent, Vector3 position)
        {
            var pivot = new GameObject(name).transform;
            pivot.SetParent(parent, false);
            pivot.localPosition = position;
            return pivot;
        }

        public static Transform Solid(PrimitiveType type, string name, Transform parent, Vector3 position, Vector3 size, Material material)
        {
            GameObject solid = GameObject.CreatePrimitive(type);
            solid.name = name;
            Object.DestroyImmediate(solid.GetComponent<Collider>());
            solid.transform.SetParent(parent, false);
            solid.transform.localPosition = position;
            solid.transform.localScale = size;
            solid.GetComponent<Renderer>().sharedMaterial = material;
            return solid.transform;
        }

        /// <summary>A sphere with a smooth outline, for what is seen up close.</summary>
        public static Transform Ball(string name, Transform parent, Vector3 position, Vector3 size, Material material)
        {
            Transform ball = Solid(PrimitiveType.Sphere, name, parent, position, size, material);
            ball.GetComponent<MeshFilter>().sharedMesh = _ball != null ? _ball : _ball = SmoothSphere(64, 40);
            return ball;
        }

        private static Mesh SmoothSphere(int columns, int rows)
        {
            var points = new Vector3[(columns + 1) * (rows + 1)];
            var triangles = new int[columns * rows * 6];
            for (int y = 0, i = 0, t = 0; y <= rows; y++)
            {
                for (int x = 0; x <= columns; x++, i++)
                {
                    points[i] = Quaternion.Euler(90 - 180f * y / rows, 360f * x / columns, 0) * Vector3.forward * 0.5f;
                    if (x < columns && y < rows)
                    {
                        int up = i + columns + 1;
                        new[] { i, i + 1, up, up, i + 1, up + 1 }.CopyTo(triangles, t);
                        t += 6;
                    }
                }
            }

            var mesh = new Mesh { name = "Smooth sphere", vertices = points, triangles = triangles };
            mesh.normals = System.Array.ConvertAll(points, p => p.normalized);
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Material Surface(Color color, float smoothness = 0.15f)
        {
            return new Material(Resources.Load<Material>("Surface")) { color = color }.With("_Glossiness", smoothness);
        }

        public static Material Glow(Color color)
        {
            return new Material(Shader.Find("AlwaysDuo/GameScreen")) { color = color, mainTexture = Texture2D.whiteTexture };
        }

        private static Material With(this Material material, string property, float value)
        {
            material.SetFloat(property, value);
            return material;
        }
    }
}
