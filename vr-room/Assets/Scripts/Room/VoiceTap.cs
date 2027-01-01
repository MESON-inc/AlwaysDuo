using System;
using System.Runtime.InteropServices;

namespace AlwaysDuo.Room
{
    /// <summary>How loud the app is that the AI talks through. See Native/VoiceTap.</summary>
    internal sealed class VoiceTap : IDisposable
    {
        private const int NotRunning = 1; // S_FALSE

        public VoiceTap(string exe)
        {
            VoiceTap_Start(exe);
        }

        public float Level => VoiceTap_Level();
        public bool IsListening => VoiceTap_Status() == 0;

        /// <summary>An HRESULT, or 0 if nothing is wrong.</summary>
        public int Error
        {
            get
            {
                int status = VoiceTap_Status();
                return status == NotRunning ? 0 : status;
            }
        }

        public void Dispose()
        {
            VoiceTap_Stop();
        }

        [DllImport("VoiceTap", CharSet = CharSet.Unicode)]
        private static extern void VoiceTap_Start(string exe);

        [DllImport("VoiceTap")]
        private static extern void VoiceTap_Stop();

        [DllImport("VoiceTap")]
        private static extern float VoiceTap_Level();

        [DllImport("VoiceTap")]
        private static extern int VoiceTap_Status();
    }
}
