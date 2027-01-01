using UnityEngine;
using UnityEngine.Rendering;

namespace AlwaysDuo.Room
{
    /// <summary>The curved screen. Shows one window of this PC, chosen by the player. Nothing of it leaves this app.</summary>
    public sealed class GameScreen : MonoBehaviour
    {
        private const float Radius = 3;
        private const float ArcDegrees = 62;
        private const float MaxHeight = 2.1f;
        private const float CenterHeight = 1.4f;
        private const float Frame = 0.02f;

        private Mesh _screen, _frame;
        private Material _material;
        private RenderTexture _picture;
        private int _shown;

        public static Vector3 Center => new Vector3(0, CenterHeight, Radius);
        public string Title { get; private set; }
        public int ShownFrames => _shown;

        private void Awake()
        {
            _screen = Part("Screen", _material = Shapes.Glow(new Color(0.02f, 0.025f, 0.035f)));
            _frame = Part("Frame", Shapes.Glow(new Color(0.75f, 0.85f, 1)));
            Shape(16 / 9f);
        }

        public void Show(PcWindow window)
        {
            Hide();
            Title = window.Title;
            WindowTap.Start(window.Handle);
        }

        public void Hide()
        {
            WindowTap.Stop();
            Release();
            Title = null;
            _shown = 0;
            _material.mainTexture = Texture2D.whiteTexture;
            _material.color = new Color(0.02f, 0.025f, 0.035f);
        }

        private void Update()
        {
            if (Title == null)
            {
                return;
            }

            if (!WindowTap.IsAlive)
            {
                if (WindowTap.Status < 0)
                {
                    Debug.LogError($"[AlwaysDuo] Could not capture the window: 0x{WindowTap.Status:X8}");
                }

                Hide();
                return;
            }

            int arrived = WindowTap.Arrived;
            if (arrived == _shown)
            {
                return;
            }

            Vector2Int size = WindowTap.Size();
            if (_picture == null || _picture.width != size.x || _picture.height != size.y)
            {
                Resize(size);
            }

            _shown = arrived;
            WindowTap.Copy();
            _picture.GenerateMips();
        }

        private void Resize(Vector2Int size)
        {
            Release();
            // Mipmaps keep small text calm when the head moves.
            _picture = new RenderTexture(size.x, size.y, 0, RenderTextureFormat.BGRA32, RenderTextureReadWrite.sRGB)
            {
                useMipMap = true,
                autoGenerateMips = false,
                filterMode = FilterMode.Trilinear,
                anisoLevel = 4,
                wrapMode = TextureWrapMode.Clamp,
            };
            _picture.Create();
            WindowTap.SetTarget(_picture);
            Shape((float)size.x / size.y);
            _material.mainTexture = _picture;
            _material.color = Color.white;
        }

        private void OnDestroy()
        {
            Hide();
        }

        private void Release()
        {
            if (_picture != null)
            {
                _picture.Release();
                Destroy(_picture);
                _picture = null;
            }
        }

        private Mesh Part(string name, Material material)
        {
            var part = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            part.transform.SetParent(transform, false);
            var mesh = new Mesh { name = name };
            part.GetComponent<MeshFilter>().sharedMesh = mesh;
            var view = part.GetComponent<MeshRenderer>();
            view.sharedMaterial = material;
            view.shadowCastingMode = ShadowCastingMode.Off;
            return mesh;
        }

        // As wide as the arc allows, unless a tall window would leave the room.
        private void Shape(float aspect)
        {
            float width = Mathf.Min(Radius * ArcDegrees * Mathf.Deg2Rad, MaxHeight * aspect);
            float height = width / aspect;
            Bend(_screen, Radius, width, height);
            Bend(_frame, Radius + 0.01f, width + 2 * Frame, height + 2 * Frame);
        }

        private static void Bend(Mesh mesh, float radius, float width, float height)
        {
            const int Columns = 48;
            var vertices = new Vector3[(Columns + 1) * 2];
            var uvs = new Vector2[vertices.Length];
            var triangles = new int[Columns * 6];
            for (int i = 0; i <= Columns; i++)
            {
                float u = (float)i / Columns;
                float angle = (u - 0.5f) * width / radius;
                for (int top = 0; top < 2; top++)
                {
                    vertices[i * 2 + top] = new Vector3(Mathf.Sin(angle) * radius, CenterHeight + (top - 0.5f) * height, Mathf.Cos(angle) * radius);
                    uvs[i * 2 + top] = new Vector2(u, 1 - top); // Windows starts at the top
                }

                if (i < Columns)
                {
                    int v = i * 2;
                    new[] { v, v + 1, v + 2, v + 2, v + 1, v + 3 }.CopyTo(triangles, i * 6);
                }
            }

            mesh.Clear();
            mesh.vertices = vertices;
            mesh.uv = uvs;
            mesh.triangles = triangles;
            mesh.RecalculateBounds();
        }
    }
}
