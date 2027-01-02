using UnityEngine;
using UnityEngine.XR;
using UnityEngine.XR.Management;
using UnityEngine.XR.OpenXR;

namespace AlwaysDuo.Room
{
    /// <summary>
    /// The headset. Puts the player on the sofa, wherever they really sit. Reads the pose from the
    /// XR module directly, which goes on while the game has the keyboard focus.
    /// </summary>
    public sealed class PlayerHead : MonoBehaviour
    {
        private Transform _seat; // Moves the tracking space
        private readonly SeatTimer _timer = new SeatTimer();
        private XRInputSubsystem _input;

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
            _input = manager.activeLoader.GetLoadedSubsystem<XRInputSubsystem>();
            if (_input != null)
            {
                _input.trackingOriginUpdated += OnOriginMoved;
            }

            _timer.Restart();
            return IsInVr = true;
        }

        /// <summary>Makes where the head is now the eyes of someone on the sofa: place, height and direction.</summary>
        public void Recenter(string reason)
        {
            if (!IsInVr)
            {
                return;
            }

            Transform head = Camera.transform;
            Quaternion turn = Quaternion.Euler(0, -head.localEulerAngles.y, 0);
            _seat.localRotation = turn;
            _seat.localPosition = LivingRoom.PlayerEyes - turn * head.localPosition;
            Debug.Log($"[AlwaysDuo] Seat: {reason}, head was {head.localPosition.y:0.00} m above the origin");
        }

        private void OnEnable()
        {
            Application.onBeforeRender += TrackAgain; // Again with the latest pose
        }

        private void OnDisable()
        {
            Application.onBeforeRender -= TrackAgain;
        }

        private void Update()
        {
            if (!IsInVr)
            {
                return;
            }

            // Link does not tell whether the headset is worn, but it takes the focus away when it is
            // off, and while the Meta menu is open. So closing that menu also sits the player down.
            bool isWorn = OpenXRUtility.IsSessionFocused && OpenXRUtility.IsUserPresent;
            if (_timer.Tick(isWorn, Track(), Time.unscaledDeltaTime))
            {
                Recenter("headset settled");
            }
        }

        private void OnDestroy()
        {
            if (IsInVr)
            {
                if (_input != null)
                {
                    _input.trackingOriginUpdated -= OnOriginMoved;
                }

                XRGeneralSettings.Instance.Manager.StopSubsystems();
                XRGeneralSettings.Instance.Manager.DeinitializeLoader();
            }
        }

        private void OnOriginMoved(XRInputSubsystem input)
        {
            Debug.Log("[AlwaysDuo] Seat: the headset moved its origin");
            _timer.Restart();
        }

        private void TrackAgain()
        {
            if (IsInVr)
            {
                Track();
            }
        }

        // The headset can report a pose that it does not know yet, so ask whether it is a real one.
        private bool Track()
        {
            InputDevice headset = InputDevices.GetDeviceAtXRNode(XRNode.CenterEye);
            bool hasPose = headset.TryGetFeatureValue(CommonUsages.centerEyePosition, out Vector3 position)
                & headset.TryGetFeatureValue(CommonUsages.centerEyeRotation, out Quaternion rotation);
            if (hasPose)
            {
                Camera.transform.SetLocalPositionAndRotation(position, rotation);
            }

            const InputTrackingState Needed = InputTrackingState.Position | InputTrackingState.Rotation;
            return hasPose
                && headset.TryGetFeatureValue(CommonUsages.trackingState, out InputTrackingState state)
                && (state & Needed) == Needed;
        }
    }
}
