using UnityEngine;
using UnityEngine.XR;
using UnityEngine.XR.Management;

namespace AlwaysDuo.Room
{
    /// <summary>
    /// The headset. Puts the player on the sofa, wherever they really sit. Reads the pose from the
    /// XR module directly, which goes on while the game has the keyboard focus.
    /// </summary>
    public sealed class PlayerHead : MonoBehaviour
    {
        private const float SettleSeconds = 1;

        private Transform _seat; // Moves the tracking space
        private float _tracked;

        public Camera Camera { get; private set; }
        public bool IsInVr { get; private set; }

        private void Awake()
        {
            _seat = Shapes.Pivot("Tracking space", transform, Vector3.zero);
            Camera = Shapes.Pivot("Head", _seat, LivingRoom.PlayerEyes).gameObject.AddComponent<Camera>();
            Camera.nearClipPlane = 0.05f;
            Camera.farClipPlane = 30;
            Camera.clearFlags = CameraClearFlags.SolidColor;
            Camera.backgroundColor = Color.black;
        }

        public bool TryEnterVr()
        {
            XRManagerSettings manager = XRGeneralSettings.Instance != null ? XRGeneralSettings.Instance.Manager : null;
            if (manager == null)
            {
                return false;
            }

            if (manager.activeLoader == null)
            {
                manager.InitializeLoaderSync();
            }

            if (manager.activeLoader == null)
            {
                return false; // No headset, or Link is not running
            }

            manager.StartSubsystems();
            _tracked = 0;
            return IsInVr = true;
        }

        public void Recenter()
        {
            if (!IsInVr)
            {
                return;
            }

            Transform head = Camera.transform;
            Quaternion turn = Quaternion.Euler(0, -head.localEulerAngles.y, 0);
            _seat.localRotation = turn;
            _seat.localPosition = LivingRoom.PlayerEyes - turn * head.localPosition;
        }

        private void OnEnable()
        {
            Application.onBeforeRender += Track; // Again with the latest pose
        }

        private void OnDisable()
        {
            Application.onBeforeRender -= Track;
        }

        private void Update()
        {
            if (!IsInVr)
            {
                return;
            }

            bool isTracked = Track(out _);
            if (isTracked && _tracked < SettleSeconds)
            {
                _tracked += Time.unscaledDeltaTime;
                if (_tracked >= SettleSeconds)
                {
                    Recenter();
                }
            }
        }

        private void OnDestroy()
        {
            if (IsInVr)
            {
                XRGeneralSettings.Instance.Manager.StopSubsystems();
                XRGeneralSettings.Instance.Manager.DeinitializeLoader();
            }
        }

        private void Track()
        {
            if (IsInVr)
            {
                Track(out _);
            }
        }

        private bool Track(out Vector3 position)
        {
            InputDevice headset = InputDevices.GetDeviceAtXRNode(XRNode.CenterEye);
            bool isTracked = headset.TryGetFeatureValue(CommonUsages.centerEyePosition, out position)
                & headset.TryGetFeatureValue(CommonUsages.centerEyeRotation, out Quaternion rotation);
            if (isTracked)
            {
                Camera.transform.SetLocalPositionAndRotation(position, rotation);
            }

            return isTracked;
        }
    }
}
