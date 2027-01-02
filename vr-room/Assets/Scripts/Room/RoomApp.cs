using System;
using System.Collections;
using System.Globalization;
using System.IO;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace AlwaysDuo.Room
{
    /// <summary>
    /// Puts the room together and shows the controls on the PC screen.
    /// Options for tests: -novr stays on the PC, -connect lets the AI in at once,
    /// -snapshot FOLDER TITLE shows that window, and saves what is seen after two seconds.
    /// </summary>
    public sealed class RoomApp : MonoBehaviour
    {
        private const string VoiceAppKey = "VoiceApp";
        private const string DefaultVoiceApp = "ChatGPT.exe"; // The desktop app that dots runs in

        private PlayerHead _player;
        private GameScreen _screen;
        private Robot _robot;
        private VoiceTap _voice;
        private string _voiceApp;
        private Vector2 _scroll;
        private bool _isFolded;
        private PcWindow[] _windows = Array.Empty<PcWindow>();
        private float _untilRefresh;
        private readonly SharedWindow _shared = new SharedWindow();

        private void Awake()
        {
            Application.runInBackground = true; // The game has the focus
            QualitySettings.vSyncCount = 0;
            Application.targetFrameRate = 72; // Without a headset. With one, the headset sets the pace
            var room = new LivingRoom(transform);
            _player = new GameObject("Player").AddComponent<PlayerHead>();
            _screen = new GameObject("Game screen").AddComponent<GameScreen>();
            _voiceApp = PlayerPrefs.GetString(VoiceAppKey, DefaultVoiceApp);
            _voice = new VoiceTap(_voiceApp);
            _robot = room.RobotSeat.gameObject.AddComponent<Robot>();
            _robot.Init(new RobotBody(room.RobotSeat), _player.Camera.transform, () => _voice.Level);

            AlwaysDuoGame.Register(RobotActions.React(_robot.Reflexes));
            AlwaysDuoGame.Register(RobotActions.State(Describe));
        }

        private void Start()
        {
            string[] options = Environment.GetCommandLineArgs();
            if (!options.Contains("-novr"))
            {
                _player.TryEnterVr();
            }

            if (options.Contains("-connect"))
            {
                Connect();
            }

            int snapshot = Array.IndexOf(options, "-snapshot");
            if (snapshot >= 0 && snapshot + 2 < options.Length)
            {
                StartCoroutine(Snapshot(options[snapshot + 1], options[snapshot + 2]));
            }
        }

        private IEnumerator Snapshot(string folder, string title)
        {
            PcWindow window = default;
            while (window.Title == null) // The test gives up, not this
            {
                yield return null;
                window = WindowTap.Windows().FirstOrDefault(w => w.Title == title);
            }

            _screen.Show(window);
            yield return new WaitUntil(() => _screen.ShownFrames > 0);
            int first = _screen.ShownFrames;
            yield return new WaitForSecondsRealtime(2);
            int frames = _screen.ShownFrames - first;
            var view = new RenderTexture(1440, 1000, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 4 };
            _player.Camera.fieldOfView = 80;
            _player.Camera.transform.rotation = Quaternion.Euler(4, 10, 0);
            _player.Camera.targetTexture = view;
            _player.Camera.Render();
            Save(view, Path.Combine(folder, "view.png"));
            File.WriteAllText(Path.Combine(folder, "done.txt"), (frames / 2f).ToString(CultureInfo.InvariantCulture));
            _player.Camera.targetTexture = null;
        }

        private static void Save(RenderTexture source, string path)
        {
            RenderTexture.active = source;
            var picture = new Texture2D(source.width, source.height, TextureFormat.RGB24, false);
            picture.ReadPixels(new Rect(0, 0, source.width, source.height), 0, 0);
            RenderTexture.active = null;
            File.WriteAllBytes(path, picture.EncodeToPNG());
        }

        private void Update()
        {
            _untilRefresh -= Time.unscaledDeltaTime;
            if (_untilRefresh <= 0)
            {
                _untilRefresh = 1;
                _windows = WindowTap.Windows();
                FollowSharing();
            }
        }

        // The last choice counts: a new share replaces what was picked here, and the other way round.
        // When sharing stops, the player goes on playing, so the picture stays.
        private void FollowSharing()
        {
            if (!_shared.TryTakeNew(out IntPtr handle))
            {
                return;
            }

            PcWindow window = _windows.FirstOrDefault(w => w.Handle == handle);
            if (window.Title != null)
            {
                _screen.Show(window);
            }
        }

        private void OnDestroy()
        {
            AlwaysDuoGame.Stop();
            _voice.Dispose();
        }

        private static void Connect()
        {
            AlwaysDuoGame.TryStart(RobotActions.About, "AlwaysDuo Room");
        }

        private JObject Describe()
        {
            RobotReflexes robot = _robot.Reflexes;
            return new JObject
            {
                ["emotion"] = RobotActions.Name(robot.Emotion),
                ["intensity"] = Math.Round(robot.Intensity, 2),
                ["gesture"] = RobotActions.Name(robot.Gesture),
                ["playerLooksAtYou"] = _robot.IsPlayerLooking,
                ["voice"] = !_voice.IsListening ? "app_not_found" : robot.IsSpeaking ? "speaking" : "silent",
                ["screenShowsGame"] = _screen.ShownFrames > 0,
                ["playerIsInVr"] = _player.IsInVr,
            };
        }

        private void OnGUI()
        {
            float scale = Mathf.Max(1, Screen.height / 720f);
            GUI.matrix = Matrix4x4.Scale(new Vector3(scale, scale, 1));
            if (!_isFolded)
            {
                DrawMenu(Screen.height / scale - 24);
            }
            else if (GUI.Button(new Rect(12, 12, 70, 24), "メニュー"))
            {
                _isFolded = false;
            }

            // Last, so that a space typed into the text field is already used
            if (Event.current.type == EventType.KeyDown && Event.current.keyCode == KeyCode.Space)
            {
                _player.Recenter("asked by the player");
            }
        }

        private void DrawMenu(float height)
        {
            GUILayout.BeginArea(new Rect(12, 12, 380, height), GUI.skin.box);

            GUILayout.BeginHorizontal();
            GUILayout.Label("1. ヘッドセット");
            if (GUILayout.Button("たたむ", GUILayout.Width(60)))
            {
                _isFolded = true;
            }

            GUILayout.EndHorizontal();
            if (!_player.IsInVr)
            {
                if (GUILayout.Button("VRを開始（先にMeta Horizon Linkを接続）"))
                {
                    _player.TryEnterVr();
                }
            }
            else if (GUILayout.Button("座った位置と正面を合わせる（スペースキー）"))
            {
                _player.Recenter("asked by the player");
            }

            GUILayout.Space(8);
            GUILayout.Label("2. 大画面に映すゲーム: " + (_screen.Title ?? "未選択"));
            GUILayout.Label("AlwaysDuoで共有すると自動で映ります。ここでも選べます。");
            _scroll = GUILayout.BeginScrollView(_scroll, GUILayout.Height(220));
            foreach (PcWindow window in _windows)
            {
                if (GUILayout.Button(Short(window.Title)))
                {
                    _screen.Show(window);
                }
            }

            GUILayout.EndScrollView();
            if (_screen.Title != null && GUILayout.Button("映すのをやめる"))
            {
                _screen.Hide();
            }

            GUILayout.Space(8);
            GUILayout.Label("3. AIの声が出るアプリ: " + VoiceStatus());
            GUILayout.BeginHorizontal();
            _voiceApp = GUILayout.TextField(_voiceApp, 64);
            if (GUILayout.Button("変更", GUILayout.Width(60)) && _voiceApp.Trim().Length > 0)
            {
                _voiceApp = _voiceApp.Trim();
                PlayerPrefs.SetString(VoiceAppKey, _voiceApp);
                _voice.Dispose();
                _voice = new VoiceTap(_voiceApp);
            }

            GUILayout.EndHorizontal();
            GUILayout.HorizontalSlider(Mathf.Sqrt(_voice.Level), 0, 0.6f);

            GUILayout.Space(8);
            GUILayout.Label("4. AIにロボットを動かしてもらう");
            if (!AlwaysDuoGame.IsRunning)
            {
                if (GUILayout.Button("許可する"))
                {
                    Connect();
                }
            }
            else if (GUILayout.Button("許可中。やめる"))
            {
                AlwaysDuoGame.Stop();
            }

            GUILayout.Label($"今の気持ち: {RobotActions.Name(_robot.Reflexes.Emotion)} {_robot.Reflexes.Intensity:0.0}");
            GUILayout.EndArea();
        }

        private string VoiceStatus()
        {
            return _voice.Error != 0 ? $"取り込めません (0x{_voice.Error:X8})" : _voice.IsListening ? "聞いています" : "起動を待っています";
        }

        private static string Short(string title)
        {
            return title.Length <= 44 ? title : title.Substring(0, 43) + "…";
        }
    }
}
