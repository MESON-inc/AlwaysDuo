using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEditor.XR.Management;
using UnityEditor.XR.Management.Metadata;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.XR.Management;

namespace AlwaysDuo.Room
{
    /// <summary>For batch mode: Setup writes the settings and the scene, Build makes the app, Preview draws pictures.</summary>
    public static class RoomBuild
    {
        private const string ScenePath = "Assets/Room.unity";
        private const string SurfacePath = "Assets/Resources/Surface.mat";
        private const string XrPath = "Assets/XR/XRGeneralSettings.asset";

        public static void Setup()
        {
            PlayerSettings.companyName = "MESON";
            PlayerSettings.productName = "AlwaysDuo Room";
            PlayerSettings.bundleVersion = "0.1.0";
            PlayerSettings.colorSpace = ColorSpace.Linear;
            PlayerSettings.runInBackground = true;
            PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
            PlayerSettings.defaultScreenWidth = 1280;
            PlayerSettings.defaultScreenHeight = 720;
            PlayerSettings.resizableWindow = true;
            PlayerSettings.SetScriptingBackend(NamedBuildTarget.Standalone, ScriptingImplementation.Mono2x);
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.StandaloneWindows64, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.StandaloneWindows64, new[] { GraphicsDeviceType.Direct3D11 }); // WindowTap needs it
            QualitySettings.antiAliasing = 4;
            QualitySettings.pixelLightCount = 4;
            QualitySettings.shadowDistance = 10;

            if (!File.Exists(SurfacePath))
            {
                AssetDatabase.CreateAsset(new Material(Shader.Find("Standard")), SurfacePath);
            }

            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
            new GameObject("Room").AddComponent<RoomApp>();
            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            SetUpXr();
            AssetDatabase.SaveAssets();
        }

        public static void Build()
        {
            BuildReport report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = "Build/AlwaysDuoRoom.exe",
                target = BuildTarget.StandaloneWindows64,
            });
            if (report.summary.result != BuildResult.Succeeded)
            {
                throw new Exception("Build failed: " + report.summary.totalErrors + " errors");
            }
        }

        /// <summary>Draws every emotion and gesture, and the view from the sofa, to Build/preview.</summary>
        public static void Preview()
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
            var root = new GameObject("Room").transform;
            var room = new LivingRoom(root);
            var body = new RobotBody(room.RobotSeat);
            var camera = new GameObject("Camera").AddComponent<Camera>();
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.nearClipPlane = 0.05f;
            camera.allowMSAA = true;
            Directory.CreateDirectory("Build/preview");
            var senses = new Senses { ScreenYaw = -2, ScreenPitch = -14, PlayerYaw = -108, PlayerPitch = -16 };

            RobotPose Pose(Emotion emotion, Gesture gesture, Attention look, float gestureAt)
            {
                var robot = new RobotReflexes(7);
                robot.Feel(emotion, 1);
                robot.LookAt(look, 10);
                float wait = emotion == Emotion.Surprised ? 0.7f : 1.5f;
                RobotPose pose = default;
                for (float t = 0; t < wait; t += 0.01f)
                {
                    pose = robot.Update(0.01f, senses);
                }

                robot.Do(gesture);
                for (float t = 0; t < gestureAt || pose.Face.EyeOpen < 0.5f; t += 0.01f)
                {
                    pose = robot.Update(0.01f, senses);
                }

                return pose;
            }

            Vector3 robotHead = room.RobotSeat.position + new Vector3(0, 0.3f, 0);
            camera.fieldOfView = 36;
            camera.transform.position = robotHead + new Vector3(-0.7f, 0.18f, 1);
            camera.transform.LookAt(robotHead);
            foreach (Emotion emotion in Enum.GetValues(typeof(Emotion)))
            {
                body.Apply(Pose(emotion, Gesture.None, Attention.Screen, 0));
                Save(camera, "emotion-" + RobotActions.Name(emotion), 480, 480);
            }

            foreach (Gesture gesture in Enum.GetValues(typeof(Gesture)))
            {
                if (gesture != Gesture.None)
                {
                    body.Apply(Pose(Emotion.Happy, gesture, Attention.Screen, 0.8f));
                    Save(camera, "gesture-" + RobotActions.Name(gesture), 480, 480);
                }
            }

            camera.fieldOfView = 75;
            camera.transform.position = LivingRoom.PlayerEyes;
            camera.transform.rotation = Quaternion.Euler(4, 14, 0);
            var screen = new GameObject("Game screen").AddComponent<GameScreen>();
            screen.SendMessage("Awake");
            body.Apply(Pose(Emotion.Excited, Gesture.None, Attention.Screen, 0));
            Save(camera, "sofa", 1440, 1000);
            camera.fieldOfView = 50;
            camera.transform.LookAt(robotHead);
            body.Apply(Pose(Emotion.Happy, Gesture.None, Attention.Player, 0));
            Save(camera, "sofa-look", 1000, 800);
            camera.fieldOfView = 62;
            camera.transform.position = new Vector3(-0.9f, 1.75f, -1.5f);
            camera.transform.LookAt(new Vector3(0.5f, 0.95f, 1.5f));
            Save(camera, "behind", 1440, 900);
        }

        private static void Save(Camera camera, string name, int width, int height)
        {
            var target = new RenderTexture(width, height, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 4 };
            camera.targetTexture = target;
            camera.Render();
            RenderTexture.active = target;
            var picture = new Texture2D(width, height, TextureFormat.RGB24, false);
            picture.ReadPixels(new Rect(0, 0, width, height), 0, 0);
            File.WriteAllBytes("Build/preview/" + name + ".png", picture.EncodeToPNG());
            RenderTexture.active = null;
            camera.targetTexture = null;
            target.Release();
        }

        private static void SetUpXr()
        {
            var all = AssetDatabase.LoadAssetAtPath<XRGeneralSettingsPerBuildTarget>(XrPath);
            if (all == null)
            {
                Directory.CreateDirectory("Assets/XR");
                all = ScriptableObject.CreateInstance<XRGeneralSettingsPerBuildTarget>();
                AssetDatabase.CreateAsset(all, XrPath);
            }

            EditorBuildSettings.AddConfigObject(XRGeneralSettings.k_SettingsKey, all, true);
            if (!all.HasManagerSettingsForBuildTarget(BuildTargetGroup.Standalone))
            {
                all.CreateDefaultManagerSettingsForBuildTarget(BuildTargetGroup.Standalone);
            }

            XRGeneralSettings settings = all.SettingsForBuildTarget(BuildTargetGroup.Standalone);
            settings.InitManagerOnStart = false; // RoomApp decides, so that tests never wake the headset
            if (!XRPackageMetadataStore.AssignLoader(settings.Manager, "UnityEngine.XR.OpenXR.OpenXRLoader", BuildTargetGroup.Standalone))
            {
                throw new Exception("Could not assign the OpenXR loader");
            }

            EditorUtility.SetDirty(all);
            EditorUtility.SetDirty(settings);
        }
    }
}
