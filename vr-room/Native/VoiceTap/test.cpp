// Three apps play at once: two at different levels, one silent. Each must be heard alone,
// through a child process too, and again after it was restarted.
// Usage: voicetap_test            runs the check. The tones are almost inaudible
//        voicetap_test APP.exe    prints the level of a running app for ten seconds
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <audioclient.h>
#include <mmdeviceapi.h>
#include <wrl/client.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>

extern "C" void VoiceTap_Start(const wchar_t* exe);
extern "C" void VoiceTap_Stop();
extern "C" float VoiceTap_Level();
extern "C" long VoiceTap_Status();

using Microsoft::WRL::ComPtr;

static int Play(float amplitude) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    ComPtr<IMMDeviceEnumerator> devices;
    ComPtr<IMMDevice> device;
    ComPtr<IAudioClient> client;
    ComPtr<IAudioRenderClient> render;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&devices))) ||
        FAILED(devices->GetDefaultAudioEndpoint(eRender, eConsole, &device)) ||
        FAILED(device->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, &client))) return 1;
    WAVEFORMATEX format = {WAVE_FORMAT_IEEE_FLOAT, 2, 48000, 48000 * 8, 8, 32, 0};
    if (FAILED(client->Initialize(AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 2000000, 0, &format, nullptr)) ||
        FAILED(client->GetService(IID_PPV_ARGS(&render)))) return 1;
    UINT32 size = 0;
    client->GetBufferSize(&size);
    client->Start();
    double phase = 0;
    while (true) { // Until the parent ends this process
        UINT32 padding = 0;
        client->GetCurrentPadding(&padding);
        float* data = nullptr;
        const UINT32 frames = size - padding;
        if (SUCCEEDED(render->GetBuffer(frames, reinterpret_cast<BYTE**>(&data)))) {
            for (UINT32 i = 0; i < frames; i++) {
                data[i * 2] = data[i * 2 + 1] = amplitude * static_cast<float>(std::sin(phase));
                phase += 6.283185307 * 440 / 48000;
            }
            render->ReleaseBuffer(frames, 0);
        }
        Sleep(20);
    }
}

static std::wstring Folder() {
    wchar_t path[MAX_PATH];
    GetTempPathW(MAX_PATH, path);
    return path;
}

static HANDLE Spawn(const std::wstring& path, const std::wstring& args, HANDLE job) {
    std::wstring line = L"\"" + path + L"\" " + args;
    STARTUPINFOW startup = {sizeof(startup)};
    PROCESS_INFORMATION process = {};
    if (!CreateProcessW(nullptr, line.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &startup, &process))
        return nullptr;
    if (job) AssignProcessToJobObject(job, process.hProcess); // Children stay in it
    CloseHandle(process.hThread);
    return process.hProcess;
}

// An app is a copy of this program under its own name.
static std::wstring App(const wchar_t* name) {
    wchar_t self[MAX_PATH];
    GetModuleFileNameW(nullptr, self, MAX_PATH);
    const std::wstring path = Folder() + name;
    CopyFileW(self, path.c_str(), FALSE);
    std::wstring dll = self;
    dll = dll.substr(0, dll.find_last_of(L'\\') + 1) + L"VoiceTap.dll";
    CopyFileW(dll.c_str(), (Folder() + L"VoiceTap.dll").c_str(), FALSE);
    return path;
}

static float Loudest() {
    float highest = 0;
    for (int i = 0; i < 50; i++) {
        highest = std::max(highest, VoiceTap_Level());
        Sleep(10);
    }
    return highest;
}

static bool Hears(const wchar_t* app, float low, float high) {
    VoiceTap_Start(app);
    Sleep(1000);
    const float level = Loudest();
    const long status = VoiceTap_Status();
    VoiceTap_Stop();
    std::printf("%ls status 0x%08lx level %.5f\n", app, status, level);
    return status == S_OK && level >= low && level <= high;
}

int wmain(int argc, wchar_t** argv) {
    if (argc == 3 && std::wstring(argv[1]) == L"--play") return Play(static_cast<float>(_wtof(argv[2])));
    if (argc == 3 && std::wstring(argv[1]) == L"--child") { // Plays from a child, as browsers do
        wchar_t self[MAX_PATH];
        GetModuleFileNameW(nullptr, self, MAX_PATH);
        WaitForSingleObject(Spawn(self, std::wstring(L"--play ") + argv[2], nullptr), INFINITE);
        return 0;
    }
    if (argc == 2) {
        VoiceTap_Start(argv[1]);
        for (int i = 0; i < 100; i++) {
            Sleep(100);
            std::printf("0x%08lx %.5f\n", VoiceTap_Status(), VoiceTap_Level());
        }
        VoiceTap_Stop();
        return 0;
    }
    HANDLE job = CreateJobObjectW(nullptr, nullptr); // Ends the players with this process
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit = {};
    limit.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limit, sizeof(limit));
    HANDLE again = CreateJobObjectW(nullptr, nullptr);
    SetInformationJobObject(again, JobObjectExtendedLimitInformation, &limit, sizeof(limit));

    const std::wstring loud = App(L"voicetap_loud.exe");
    Spawn(loud, L"--child 0.004", again);
    Spawn(App(L"voicetap_quiet.exe"), L"--play 0.001", job);
    Spawn(App(L"voicetap_silent.exe"), L"--play 0", job);
    Sleep(1000);
    // RMS of a sine is its amplitude / sqrt(2): 0.00283 and 0.00071
    bool ok = Hears(L"voicetap_loud.exe", 0.0024f, 0.0032f);
    ok &= Hears(L"voicetap_quiet.exe", 0.0005f, 0.0009f);
    ok &= Hears(L"voicetap_silent.exe", 0, 0.0001f);

    VoiceTap_Start(L"voicetap_loud.exe");
    Sleep(500);
    TerminateJobObject(again, 0);
    Sleep(500);
    const long gone = VoiceTap_Status();
    Spawn(loud, L"--play 0.004", job);
    Sleep(3500);
    const float back = Loudest();
    VoiceTap_Stop();
    std::printf("ended 0x%08lx, back %.5f\n", gone, back);
    ok &= gone == S_FALSE && back > 0.0024f;
    std::puts(ok ? "PASS" : "FAIL");
    return ok ? 0 : 1;
}
