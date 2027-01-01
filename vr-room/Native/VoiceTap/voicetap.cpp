// How loud one app (a process and its children) is right now. Only the level leaves this
// file: samples are neither kept nor handed out.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <mmdeviceapi.h>
#include <tlhelp32.h>
#include <wrl/client.h>
#include <wrl/implements.h>
#include <atomic>
#include <cmath>
#include <string>
#include <thread>
#include <vector>

using Microsoft::WRL::ComPtr;

namespace {

constexpr DWORD kQuietAfterMs = 60; // A silent process may deliver no packets at all.
constexpr DWORD kActivateTimeoutMs = 5000;
constexpr DWORD kRetryMs = 2000;

std::thread worker;
HANDLE stopEvent = nullptr;
std::atomic<float> level{0.0f};
std::atomic<long> status{S_FALSE}; // S_FALSE: the app is not running, S_OK: capturing, else the error

struct Activation : Microsoft::WRL::RuntimeClass<
    Microsoft::WRL::RuntimeClassFlags<Microsoft::WRL::ClassicCom>,
    Microsoft::WRL::FtmBase, IActivateAudioInterfaceCompletionHandler> {
    HANDLE done = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    ~Activation() { CloseHandle(done); }
    STDMETHODIMP ActivateCompleted(IActivateAudioInterfaceAsyncOperation*) override {
        SetEvent(done);
        return S_OK;
    }
};

HRESULT Activate(DWORD pid, ComPtr<IAudioClient>& client) {
    AUDIOCLIENT_ACTIVATION_PARAMS params = {};
    params.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    params.ProcessLoopbackParams.TargetProcessId = pid;
    params.ProcessLoopbackParams.ProcessLoopbackMode = PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
    PROPVARIANT variant = {};
    variant.vt = VT_BLOB;
    variant.blob.cbSize = sizeof(params);
    variant.blob.pBlobData = reinterpret_cast<BYTE*>(&params);

    auto handler = Microsoft::WRL::Make<Activation>();
    ComPtr<IActivateAudioInterfaceAsyncOperation> operation;
    HRESULT hr = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
        __uuidof(IAudioClient), &variant, handler.Get(), &operation);
    if (FAILED(hr)) return hr;
    if (WaitForSingleObject(handler->done, kActivateTimeoutMs) != WAIT_OBJECT_0)
        return HRESULT_FROM_WIN32(ERROR_TIMEOUT);

    HRESULT result = E_FAIL;
    ComPtr<IUnknown> unknown;
    hr = operation->GetActivateResult(&result, &unknown);
    if (FAILED(hr)) return hr;
    if (FAILED(result)) return result;
    return unknown.As(&client);
}

HRESULT Drain(IAudioCaptureClient* capture) {
    UINT32 frames = 0;
    HRESULT hr;
    while (SUCCEEDED(hr = capture->GetNextPacketSize(&frames)) && frames > 0) {
        BYTE* data = nullptr;
        DWORD flags = 0;
        hr = capture->GetBuffer(&data, &frames, &flags, nullptr, nullptr);
        if (FAILED(hr)) return hr;
        double sum = 0;
        if (!(flags & AUDCLNT_BUFFERFLAGS_SILENT)) {
            const auto* samples = reinterpret_cast<const INT16*>(data);
            for (UINT32 i = 0; i < frames * 2; i++) {
                const double value = samples[i] / 32768.0;
                sum += value * value;
            }
        }
        level = frames ? static_cast<float>(std::sqrt(sum / (frames * 2.0))) : 0.0f;
        hr = capture->ReleaseBuffer(frames);
        if (FAILED(hr)) return hr;
    }
    return hr;
}

// The process that started the others of the same name. 0 if there is none.
DWORD FindApp(const std::wstring& exe) {
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshot == INVALID_HANDLE_VALUE) return 0;
    std::vector<PROCESSENTRY32W> found;
    PROCESSENTRY32W entry = {sizeof(entry)};
    for (BOOL more = Process32FirstW(snapshot, &entry); more; more = Process32NextW(snapshot, &entry))
        if (_wcsicmp(entry.szExeFile, exe.c_str()) == 0) found.push_back(entry);
    CloseHandle(snapshot);
    for (const auto& process : found) {
        bool isChild = false;
        for (const auto& other : found) isChild |= other.th32ProcessID == process.th32ParentProcessID;
        if (!isChild) return process.th32ProcessID;
    }
    return 0;
}

// Returns when the process ends, on Stop, or on an error.
HRESULT Capture(DWORD pid, HANDLE process) {
    ComPtr<IAudioClient> client;
    HRESULT hr = Activate(pid, client);
    if (FAILED(hr)) return hr;

    WAVEFORMATEX format = {};
    format.wFormatTag = WAVE_FORMAT_PCM;
    format.nChannels = 2;
    format.nSamplesPerSec = 48000;
    format.wBitsPerSample = 16;
    format.nBlockAlign = 4;
    format.nAvgBytesPerSec = 48000 * 4;
    hr = client->Initialize(AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK, 200000, 0, &format, nullptr);
    if (FAILED(hr)) return hr;

    ComPtr<IAudioCaptureClient> capture;
    hr = client->GetService(IID_PPV_ARGS(&capture));
    if (FAILED(hr)) return hr;
    HANDLE ready = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    hr = client->SetEventHandle(ready);
    if (SUCCEEDED(hr)) hr = client->Start();
    if (SUCCEEDED(hr)) status = S_OK;

    const HANDLE events[] = {stopEvent, process, ready};
    while (SUCCEEDED(hr)) {
        const DWORD wait = WaitForMultipleObjects(3, events, FALSE, kQuietAfterMs);
        if (wait == WAIT_OBJECT_0 || wait == WAIT_OBJECT_0 + 1) break;
        if (wait == WAIT_TIMEOUT) level = 0.0f;
        else hr = Drain(capture.Get());
    }
    client->Stop();
    CloseHandle(ready);
    return hr;
}

void Run(std::wstring exe) {
    const HRESULT com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    do {
        HRESULT hr = S_FALSE;
        if (const DWORD pid = FindApp(exe)) {
            if (HANDLE process = OpenProcess(SYNCHRONIZE, FALSE, pid)) {
                hr = Capture(pid, process);
                CloseHandle(process);
            } else {
                hr = HRESULT_FROM_WIN32(GetLastError());
            }
        }
        level = 0.0f;
        status = FAILED(hr) ? hr : S_FALSE;
    } while (WaitForSingleObject(stopEvent, kRetryMs) == WAIT_TIMEOUT);
    if (SUCCEEDED(com)) CoUninitialize();
}

} // namespace

// Call Start and Stop from one thread.
extern "C" __declspec(dllexport) void VoiceTap_Stop() {
    if (!worker.joinable()) return;
    SetEvent(stopEvent);
    worker.join();
    CloseHandle(stopEvent);
    stopEvent = nullptr;
}

extern "C" __declspec(dllexport) void VoiceTap_Start(const wchar_t* exe) {
    VoiceTap_Stop();
    stopEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    status = S_FALSE;
    worker = std::thread(Run, std::wstring(exe));
}

extern "C" __declspec(dllexport) float VoiceTap_Level() { return level; }
extern "C" __declspec(dllexport) long VoiceTap_Status() { return status; }
