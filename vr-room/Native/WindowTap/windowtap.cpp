// The picture of one window, straight into a texture of Unity (Direct3D 11).
// Windows.Graphics.Capture runs on a device of its own, so that it never waits for the
// renderer. A shared texture with a keyed mutex carries the newest picture across.
//
// Closing a capture session now and then never returns when its window has just died.
// So nobody waits for a worker: it reports the end first, cleans up last, and has no say
// any more once another one was started.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d11_4.h>
#include <dwmapi.h>
#include <dxgi1_2.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Metadata.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <algorithm>
#include <atomic>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include "IUnityInterface.h"
#include "IUnityGraphicsD3D11.h"

using winrt::com_ptr;
namespace capture = winrt::Windows::Graphics::Capture;
namespace direct3d = winrt::Windows::Graphics::DirectX::Direct3D11;

namespace {

constexpr auto kPixelFormat = winrt::Windows::Graphics::DirectX::DirectXPixelFormat::B8G8R8A8UIntNormalized;
constexpr auto kMinInterval = std::chrono::milliseconds(8); // Up to 120 pictures per second
constexpr DWORD kCloseCheckMs = 500;
constexpr DWORD kWriteWaitMs = 8;
constexpr DWORD kReadWaitMs = 2; // The renderer would rather show the last picture again

ID3D11Device* unityDevice = nullptr;
struct Job {
    HWND window;
    HANDLE stop = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    HANDLE ready = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    explicit Job(HWND w) : window(w) {}
    ~Job() { CloseHandle(stop); CloseHandle(ready); }
};

std::atomic<long> status{S_FALSE}; // S_FALSE: nothing to show, S_OK: capturing, else the error
std::atomic<int> arrived{0};

std::mutex lock; // Guards what follows, and who may write status and arrived
std::shared_ptr<Job> current;
HANDLE sharedHandle = nullptr;
UINT sharedWidth = 0, sharedHeight = 0;
com_ptr<ID3D11Texture2D> opened; // sharedHandle on the device of Unity
com_ptr<ID3D11Texture2D> target;

// The client area within the captured picture: no title bar, no border.
D3D11_BOX ClientArea(HWND window, UINT width, UINT height) {
    RECT frame = {}, client = {};
    POINT origin = {};
    D3D11_BOX box = {0, 0, 0, width, height, 1};
    if (FAILED(DwmGetWindowAttribute(window, DWMWA_EXTENDED_FRAME_BOUNDS, &frame, sizeof(frame))) ||
        !GetClientRect(window, &client) || !ClientToScreen(window, &origin)) return box;
    const LONG left = std::max(origin.x - frame.left, 0L), top = std::max(origin.y - frame.top, 0L);
    const LONG right = std::min(left + client.right, static_cast<LONG>(width));
    const LONG bottom = std::min(top + client.bottom, static_cast<LONG>(height));
    if (right - left < 16 || bottom - top < 16) return box;
    return {static_cast<UINT>(left), static_cast<UINT>(top), 0, static_cast<UINT>(right), static_cast<UINT>(bottom), 1};
}

class Capture {
public:
    explicit Capture(std::shared_ptr<Job> job) : job_(std::move(job)) {
        com_ptr<IDXGIDevice> unityDxgi;
        com_ptr<IDXGIAdapter> adapter;
        winrt::check_hresult(unityDevice->QueryInterface(unityDxgi.put()));
        winrt::check_hresult(unityDxgi->GetAdapter(adapter.put()));
        winrt::check_hresult(D3D11CreateDevice(adapter.get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr,
            D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION, device_.put(), nullptr, context_.put()));
        device_.as<ID3D11Multithread>()->SetMultithreadProtected(TRUE); // Shared with the capture API

        auto interop = winrt::get_activation_factory<capture::GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
        winrt::check_hresult(interop->CreateForWindow(job_->window, winrt::guid_of<capture::GraphicsCaptureItem>(), winrt::put_abi(item_)));
        com_ptr<::IInspectable> inspectable;
        winrt::check_hresult(CreateDirect3D11DeviceFromDXGIDevice(device_.as<IDXGIDevice>().get(), inspectable.put()));
        winrtDevice_ = inspectable.as<direct3d::IDirect3DDevice>();

        size_ = item_.Size();
        pool_ = capture::Direct3D11CaptureFramePool::CreateFreeThreaded(winrtDevice_, kPixelFormat, 2, size_);
        session_ = pool_.CreateCaptureSession(item_);
        using winrt::Windows::Foundation::Metadata::ApiInformation;
        const auto type = winrt::name_of<capture::GraphicsCaptureSession>();
        if (ApiInformation::IsPropertyPresent(type, L"IsCursorCaptureEnabled")) session_.IsCursorCaptureEnabled(false);
        if (ApiInformation::IsPropertyPresent(type, L"IsBorderRequired")) session_.IsBorderRequired(false);
        if (ApiInformation::IsPropertyPresent(type, L"MinUpdateInterval")) session_.MinUpdateInterval(kMinInterval);
    }

    // Returns when the window was closed, on Stop, or throws.
    void Run() {
        arrivedToken_ = pool_.FrameArrived([job = job_](auto&&, auto&&) { SetEvent(job->ready); });
        session_.StartCapture();
        Report(S_OK);
        const HANDLE events[] = {job_->stop, job_->ready};
        // The Closed event of the item needs a message loop, so look at the window instead.
        while (IsWindow(job_->window)) {
            const DWORD wait = WaitForMultipleObjects(2, events, FALSE, kCloseCheckMs);
            if (wait == WAIT_OBJECT_0) break;
            if (wait == WAIT_OBJECT_0 + 1) Take();
        }
    }

    void Report(HRESULT hr) {
        std::lock_guard guard(lock);
        if (current == job_) status = hr;
    }

    // May never return, see above.
    void Close() {
        pool_.FrameArrived(arrivedToken_);
        session_.Close();
        pool_.Close();
    }

private:
    void Take() {
        capture::Direct3D11CaptureFrame frame{nullptr};
        while (auto newer = pool_.TryGetNextFrame()) frame = newer;
        if (!frame) return;
        const auto content = frame.ContentSize();
        com_ptr<ID3D11Texture2D> picture;
        auto access = frame.Surface().as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
        winrt::check_hresult(access->GetInterface(IID_PPV_ARGS(picture.put())));
        D3D11_TEXTURE2D_DESC desc;
        picture->GetDesc(&desc);
        Hand(picture.get(), ClientArea(job_->window, std::min<UINT>(desc.Width, content.Width), std::min<UINT>(desc.Height, content.Height)));
        frame.Close();
        if (content.Width != size_.Width || content.Height != size_.Height) {
            size_ = content;
            if (size_.Width > 0 && size_.Height > 0) pool_.Recreate(winrtDevice_, kPixelFormat, 2, size_);
        }
    }

    void Hand(ID3D11Texture2D* picture, const D3D11_BOX& box) {
        const UINT width = box.right - box.left, height = box.bottom - box.top;
        if (!shared_ || width != width_ || height != height_) Share(width, height);
        if (mutex_->AcquireSync(0, kWriteWaitMs) != S_OK) return;
        context_->CopySubresourceRegion(shared_.get(), 0, 0, 0, 0, picture, 0, &box);
        context_->Flush();
        mutex_->ReleaseSync(0);
        std::lock_guard guard(lock);
        if (current == job_) arrived++;
    }

    void Share(UINT width, UINT height) {
        D3D11_TEXTURE2D_DESC desc = {};
        desc.Width = width_ = width;
        desc.Height = height_ = height;
        desc.MipLevels = desc.ArraySize = desc.SampleDesc.Count = 1;
        desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
        desc.BindFlags = D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET;
        desc.MiscFlags = D3D11_RESOURCE_MISC_SHARED_KEYEDMUTEX;
        shared_ = nullptr;
        winrt::check_hresult(device_->CreateTexture2D(&desc, nullptr, shared_.put()));
        mutex_ = shared_.as<IDXGIKeyedMutex>();
        HANDLE handle = nullptr;
        winrt::check_hresult(shared_.as<IDXGIResource>()->GetSharedHandle(&handle));
        std::lock_guard guard(lock);
        if (current != job_) return;
        sharedHandle = handle;
        sharedWidth = width;
        sharedHeight = height;
        opened = nullptr;
    }

    std::shared_ptr<Job> job_;
    winrt::event_token arrivedToken_;
    com_ptr<ID3D11Device> device_;
    com_ptr<ID3D11DeviceContext> context_;
    com_ptr<ID3D11Texture2D> shared_;
    com_ptr<IDXGIKeyedMutex> mutex_;
    UINT width_ = 0, height_ = 0;
    direct3d::IDirect3DDevice winrtDevice_{nullptr};
    capture::GraphicsCaptureItem item_{nullptr};
    capture::Direct3D11CaptureFramePool pool_{nullptr};
    capture::GraphicsCaptureSession session_{nullptr};
    winrt::Windows::Graphics::SizeInt32 size_{};
};

// With the lock held
void Forget() {
    sharedHandle = nullptr;
    sharedWidth = sharedHeight = 0;
    opened = nullptr;
}

void Work(std::shared_ptr<Job> job) {
    winrt::init_apartment(winrt::apartment_type::multi_threaded);
    std::unique_ptr<Capture> running;
    HRESULT hr = S_FALSE;
    try {
        running = std::make_unique<Capture>(job);
        running->Run();
    } catch (...) {
        hr = winrt::to_hresult();
    }
    {
        std::lock_guard guard(lock);
        if (current == job) {
            Forget();
            status = hr;
        }
    }
    try {
        if (running) running->Close();
    } catch (...) {} // Nothing left to lose
    running = nullptr;
    winrt::uninit_apartment();
}

// On the render thread of Unity
void UNITY_INTERFACE_API Copy(int) {
    std::lock_guard guard(lock);
    if (!sharedHandle || !target) return;
    if (!opened && FAILED(unityDevice->OpenSharedResource(sharedHandle, IID_PPV_ARGS(opened.put())))) return;
    D3D11_TEXTURE2D_DESC desc;
    target->GetDesc(&desc);
    if (desc.Width != sharedWidth || desc.Height != sharedHeight) return; // Unity is about to bring a new one
    auto mutex = opened.as<IDXGIKeyedMutex>();
    if (mutex->AcquireSync(0, kReadWaitMs) != S_OK) return;
    com_ptr<ID3D11DeviceContext> context;
    unityDevice->GetImmediateContext(context.put());
    context->CopySubresourceRegion(target.get(), 0, 0, 0, 0, opened.get(), 0, nullptr);
    mutex->ReleaseSync(0);
}

bool IsOffered(HWND window) {
    DWORD process = 0, cloaked = 0;
    GetWindowThreadProcessId(window, &process);
    DwmGetWindowAttribute(window, DWMWA_CLOAKED, &cloaked, sizeof(cloaked));
    const LONG_PTR style = GetWindowLongPtrW(window, GWL_EXSTYLE);
    const bool isTool = (style & WS_EX_TOOLWINDOW) != 0;
    return IsWindowVisible(window) && !cloaked && !isTool && process != GetCurrentProcessId() &&
        (!GetWindow(window, GW_OWNER) || (style & WS_EX_APPWINDOW));
}

} // namespace

extern "C" void UNITY_INTERFACE_EXPORT UNITY_INTERFACE_API UnityPluginLoad(IUnityInterfaces* unity) {
    if (auto* graphics = unity->Get<IUnityGraphicsD3D11>()) unityDevice = graphics->GetDevice();
}

#define EXPORT extern "C" __declspec(dllexport)

// Calls back with every window the player could choose.
EXPORT void WindowTap_List(void (__stdcall* found)(HWND window, DWORD process, const wchar_t* title)) {
    EnumWindows([](HWND window, LPARAM callback) -> BOOL {
        wchar_t title[256];
        if (IsOffered(window) && GetWindowTextW(window, title, 256) > 0) {
            DWORD process = 0;
            GetWindowThreadProcessId(window, &process);
            reinterpret_cast<void (__stdcall*)(HWND, DWORD, const wchar_t*)>(callback)(window, process, title);
        }
        return TRUE;
    }, reinterpret_cast<LPARAM>(found));
}

// Call what follows from one thread. Nothing here waits for the worker.
EXPORT void WindowTap_Stop() {
    std::lock_guard guard(lock);
    if (current) SetEvent(current->stop);
    current = nullptr;
    target = nullptr;
    Forget();
    status = S_FALSE;
    arrived = 0;
}

EXPORT void WindowTap_Start(HWND window) {
    WindowTap_Stop();
    std::lock_guard guard(lock);
    if (!unityDevice) { // Not Direct3D 11
        status = E_NOINTERFACE;
        return;
    }
    current = std::make_shared<Job>(window);
    status = E_PENDING;
    std::thread(Work, current).detach();
}

EXPORT long WindowTap_Status() { return status; }
EXPORT int WindowTap_Arrived() { return arrived; }

EXPORT void WindowTap_Size(int* width, int* height) {
    std::lock_guard guard(lock);
    *width = static_cast<int>(sharedWidth);
    *height = static_cast<int>(sharedHeight);
}

// A BGRA texture of exactly that size. It is kept until the next one, or Stop.
EXPORT void WindowTap_SetTarget(ID3D11Texture2D* texture) {
    std::lock_guard guard(lock);
    target.copy_from(texture);
}

EXPORT void* WindowTap_CopyEvent() { return reinterpret_cast<void*>(Copy); }
