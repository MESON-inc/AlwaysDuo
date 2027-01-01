using System.Linq;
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
        private const float SearchSeconds = 1;
        private const string NothingChosen = "AlwaysDuoでゲームの共有を始めると、ここに映ります\n\nAlwaysDuoを使わないときは、PCの「AlwaysDuo Room」の\nウィンドウ左側「2. 大画面に映すゲーム」で選んでください";
        private const string NoPicture = "ゲームの映像を待っています\n\n最小化していたら元に戻してください\n排他的フルスクリーンなら、ボーダーレスに変えてください";
        private const string WindowGone = "ゲームのウィンドウが閉じました\n\nまた開けば、自動で映します";

        private Mesh _screen, _frame;
        private Material _material;
        private RenderTexture _picture;
        private int _shown;
        private PcWindow _window;
        private TextMesh _hint;
        private float _untilSearch;

        public static Vector3 Center => new Vector3(0, CenterHeight, Radius);
        /// <summary>The chosen window, also while it is gone. Null if none is chosen.</summary>
        public string Title => _window.Title;
        public int ShownFrames => _shown;

        private void Awake()
        {
            _screen = Part("Screen", _material = Shapes.Glow(new Color(0.02f, 0.025f, 0.035f)));
            _frame = Part("Frame", Shapes.Glow(new Color(0.75f, 0.85f, 1)));
            Shape(16 / 9f);
            _hint = new GameObject("Hint").AddComponent<TextMesh>();
            _hint.transform.SetParent(transform, false);
            _hint.transform.localPosition = Center + Vector3.back * 0.1f;
            _hint.font = Font.CreateDynamicFontFromOSFont("Yu Gothic UI", 64);
            _hint.GetComponent<MeshRenderer>().sharedMaterial = _hint.font.material;
            _hint.fontSize = 64;
            _hint.characterSize = 0.02f;
            _hint.anchor = TextAnchor.MiddleCenter;
            _hint.alignment = TextAlignment.Center;
            _hint.color = new Color(0.75f, 0.8f, 0.88f);
            _hint.text = NothingChosen;
        }

        public void Show(PcWindow window)
        {
            Hide();
            _window = window;
            _hint.text = NoPicture;
            Debug.Log("[AlwaysDuo] Big screen: window chosen");
            WindowTap.Start(window.Handle);
        }

        public void Hide()
        {
            Darken(NothingChosen);
            _window = default;
        }

        private void Darken(string hint)
        {
            WindowTap.Stop();
            Release();
            _shown = 0;
            _material.mainTexture = Texture2D.whiteTexture;
            _material.color = new Color(0.02f, 0.025f, 0.035f);
            _hint.text = hint;
        }

        private void Update()
        {
            if (Title == null)
            {
                return;
            }

            if (!WindowTap.IsAlive)
            {
                Follow();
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

        // Games replace their window when they change the resolution or start from a launcher.
        private void Follow()
        {
            if (WindowTap.Status < 0)
            {
                Debug.LogError($"[AlwaysDuo] Could not capture the window: 0x{WindowTap.Status:X8}");
                Darken($"このウィンドウは取り込めませんでした (0x{WindowTap.Status:X8})\n\n自動でやり直しています");
                _untilSearch = SearchSeconds;
            }
            else if (_shown > 0)
            {
                Debug.Log("[AlwaysDuo] Big screen: the window is gone, looking for the next one");
                Darken(WindowGone);
                _untilSearch = 0;
            }

            _untilSearch -= Time.unscaledDeltaTime;
            if (_untilSearch > 0)
            {
                return;
            }

            _untilSearch = SearchSeconds;
            PcWindow next = WindowTap.Windows()
                .Where(w => w.Process == _window.Process || w.Title == _window.Title)
                .OrderByDescending(w => w.Title == _window.Title)
                .ThenByDescending(w => w.Process == _window.Process)
                .FirstOrDefault();
            if (next.Title != null)
            {
                Show(next);
            }
        }

        private void Resize(Vector2Int size)
        {
            Debug.Log($"[AlwaysDuo] Big screen: picture of {size.x} x {size.y}");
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
            _hint.text = "";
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
