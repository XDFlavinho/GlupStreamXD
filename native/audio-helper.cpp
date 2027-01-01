// GlupStreamXD - ajudante nativo de audio por aplicativo (Windows WASAPI process loopback).
// Modos:
//   probe [--pid N]            testa se este Windows permite captura por processo
//   watch [--exclude-root A,B] lista apps com sessao de audio + medidor (JSON por linha)
//   capture --pid N [--title T] captura a arvore do processo N e escreve PCM cru no stdout
// O aplicativo Electron inicia este executavel oculto e encerra ao fechar (stdin fecha -> sai).
#define UNICODE
#define _UNICODE
#define NOMINMAX
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <audiopolicy.h>
#include <endpointvolume.h>
#include <audioclientactivationparams.h>
#include <functiondiscoverykeys_devpkey.h>
#include <tlhelp32.h>
#include <io.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string>
#include <vector>
#include <map>
#include <set>
#include <algorithm>
#include <thread>

static std::string Utf8(const std::wstring& value) {
  if (value.empty()) return "";
  int size = WideCharToMultiByte(CP_UTF8, 0, value.data(), (int)value.size(), nullptr, 0, nullptr, nullptr);
  std::string out(size, '\0');
  WideCharToMultiByte(CP_UTF8, 0, value.data(), (int)value.size(), out.data(), size, nullptr, nullptr);
  return out;
}
static std::wstring Lower(std::wstring value) {
  for (auto& ch : value) ch = (wchar_t)towlower(ch);
  return value;
}
static std::string JsonEscape(const std::string& str) {
  std::string out;
  for (unsigned char ch : str) {
    if (ch == '"' || ch == '\\') { out += '\\'; out += (char)ch; }
    else if (ch == '\n') out += "\\n";
    else if (ch == '\r') out += "\\r";
    else if (ch == '\t') out += "\\t";
    else if (ch < 0x20) { char buf[8]; snprintf(buf, sizeof(buf), "\\u%04x", ch); out += buf; }
    else out += (char)ch;
  }
  return out;
}

// Encerra quando o processo Electron fecha o stdin (sem processo escondido depois).
static void StartStdinWatchdog() {
  std::thread([]() {
    HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
    if (!input || input == INVALID_HANDLE_VALUE) return;
    // So encerra por EOF quando o Electron mantem um pipe aberto (stdin e pipe).
    if (GetFileType(input) != FILE_TYPE_PIPE) return;
    char buffer[256];
    DWORD read = 0;
    while (ReadFile(input, buffer, sizeof(buffer), &read, nullptr) && read > 0) {}
    ExitProcess(0);
  }).detach();
}

static bool ProcessAlive(DWORD pid) {
  HANDLE h = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!h) return false;
  DWORD wait = WaitForSingleObject(h, 0);
  CloseHandle(h);
  return wait == WAIT_TIMEOUT;
}

static std::wstring ProcessPath(DWORD pid) {
  HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!h) return L"";
  wchar_t buffer[MAX_PATH * 4];
  DWORD size = (DWORD)(sizeof(buffer) / sizeof(buffer[0]));
  std::wstring result;
  if (QueryFullProcessImageNameW(h, 0, buffer, &size)) result.assign(buffer, size);
  CloseHandle(h);
  return result;
}

static std::wstring BaseName(const std::wstring& path) {
  size_t pos = path.find_last_of(L"\\/");
  return pos == std::wstring::npos ? path : path.substr(pos + 1);
}

static std::map<DWORD, DWORD> ProcessParents() {
  std::map<DWORD, DWORD> parents;
  HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snap == INVALID_HANDLE_VALUE) return parents;
  PROCESSENTRY32W entry;
  entry.dwSize = sizeof(entry);
  if (Process32FirstW(snap, &entry)) {
    do { parents[entry.th32ProcessID] = entry.th32ParentProcessID; } while (Process32NextW(snap, &entry));
  }
  CloseHandle(snap);
  return parents;
}

static bool IsShellBase(const std::wstring& base) {
  static const wchar_t* names[] = { L"explorer.exe", L"svchost.exe", L"services.exe", L"wininit.exe", L"winlogon.exe", L"cmd.exe", L"powershell.exe", L"pwsh.exe", L"windowsterminal.exe", L"conhost.exe", L"sihost.exe", L"taskhostw.exe", L"userinit.exe", L"smss.exe", L"csrss.exe", L"RuntimeBroker.exe" };
  std::wstring lower = Lower(base);
  for (auto* name : names) if (lower == Lower(name)) return true;
  return false;
}

static DWORD RootOf(DWORD pid, const std::map<DWORD, DWORD>& parents) {
  DWORD current = pid;
  for (int depth = 0; depth < 24; depth++) {
    auto it = parents.find(current);
    if (it == parents.end()) break;
    DWORD parent = it->second;
    if (!parent || parent == current || parent == 4) break;
    std::wstring parentPath = ProcessPath(parent);
    if (parentPath.empty()) break;
    if (IsShellBase(BaseName(parentPath))) break;
    current = parent;
  }
  return current;
}

static std::wstring FileDescription(const std::wstring& path) {
  DWORD dummy = 0;
  DWORD size = GetFileVersionInfoSizeW(path.c_str(), &dummy);
  if (!size) return L"";
  std::vector<BYTE> data(size);
  if (!GetFileVersionInfoW(path.c_str(), 0, size, data.data())) return L"";
  struct LangCodepage { WORD language; WORD codepage; };
  LangCodepage* translation = nullptr;
  UINT translationSize = 0;
  if (!VerQueryValueW(data.data(), L"\\VarFileInfo\\Translation", (LPVOID*)&translation, &translationSize) || translationSize < sizeof(LangCodepage)) return L"";
  wchar_t query[128];
  swprintf(query, 128, L"\\StringFileInfo\\%04x%04x\\FileDescription", translation[0].language, translation[0].codepage);
  wchar_t* description = nullptr;
  UINT descSize = 0;
  if (VerQueryValueW(data.data(), query, (LPVOID*)&description, &descSize) && description && descSize > 0) {
    return std::wstring(description);
  }
  return L"";
}

static std::string FriendlyName(const std::wstring& path) {
  std::wstring description = FileDescription(path);
  if (!description.empty()) return Utf8(description);
  std::wstring base = BaseName(path);
  size_t dot = base.find_last_of(L'.');
  if (dot != std::wstring::npos) base = base.substr(0, dot);
  return Utf8(base);
}

static bool ParseDw(const std::wstring& text, DWORD& value) {
  wchar_t* end = nullptr;
  unsigned long parsed = wcstoul(text.c_str(), &end, 10);
  if (!end || *end) return false;
  value = (DWORD)parsed;
  return true;
}

static std::set<DWORD> ParsePidList(const std::wstring& value) {
  std::set<DWORD> result;
  std::wstring token;
  for (size_t i = 0; i <= value.size(); i++) {
    if (i == value.size() || value[i] == L',') { DWORD pid = 0; if (ParseDw(token, pid)) result.insert(pid); token.clear(); }
    else token += value[i];
  }
  return result;
}

// ---------- Ativacao do cliente de captura ----------
class ActivationHandler : public IActivateAudioInterfaceCompletionHandler {
 public:
  HANDLE done = CreateEventW(nullptr, TRUE, FALSE, nullptr);
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
    // O Windows exige um callback "agil" (IAgileObject) para ActivateAudioInterfaceAsync.
    // Sem isso a ativacao falha com E_ILLEGAL_METHOD_CALL (0x8000000E), inclusive no Windows 11.
    if (riid == __uuidof(IUnknown) || riid == __uuidof(IActivateAudioInterfaceCompletionHandler) || riid == __uuidof(IAgileObject)) {
      *ppv = static_cast<void*>(static_cast<IActivateAudioInterfaceCompletionHandler*>(this));
      AddRef();
      return S_OK;
    }
    *ppv = nullptr;
    return E_NOINTERFACE;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)InterlockedIncrement(&ref); }
  ULONG STDMETHODCALLTYPE Release() override { ULONG left = (ULONG)InterlockedDecrement(&ref); if (!left) delete this; return left; }
  HRESULT STDMETHODCALLTYPE ActivateCompleted(IActivateAudioInterfaceAsyncOperation*) override { SetEvent(done); return S_OK; }
 private:
  LONG ref = 1;
};

struct CaptureFormat {
  UINT32 sampleRate = 48000;
  UINT16 channels = 2;
  UINT16 bits = 32;
  UINT16 blockAlign = 8;
  bool isFloat = true;
};

static HRESULT OpenProcessLoopback(DWORD pid, IAudioClient** outClient, CaptureFormat& formatOut, HRESULT* stageOut = nullptr) {
  if (stageOut) *stageOut = S_OK;
  PROPVARIANT pv;
  PropVariantInit(&pv);
  AUDIOCLIENT_ACTIVATION_PARAMS params = {};
  params.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
  params.ProcessLoopbackParams.TargetProcessId = pid;
  params.ProcessLoopbackParams.ProcessLoopbackMode = PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
  pv.vt = VT_BLOB;
  pv.blob.cbSize = sizeof(params);
  pv.blob.pBlobData = (BYTE*)&params;

  auto* handler = new ActivationHandler();
  IActivateAudioInterfaceAsyncOperation* operation = nullptr;
  HRESULT hr = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, __uuidof(IAudioClient), &pv, handler, &operation);
  if (FAILED(hr)) { if (stageOut) *stageOut = hr; handler->Release(); return hr; }
  DWORD waited = WaitForSingleObject(handler->done, 10000);
  if (waited != WAIT_OBJECT_0) { if (operation) operation->Release(); handler->Release(); if (stageOut) *stageOut = HRESULT_FROM_WIN32(WAIT_TIMEOUT); return HRESULT_FROM_WIN32(WAIT_TIMEOUT); }
  HRESULT activateResult = E_FAIL;
  IUnknown* unknown = nullptr;
  hr = operation->GetActivateResult(&activateResult, &unknown);
  if (operation) operation->Release();
  handler->Release();
  if (FAILED(hr)) { if (stageOut) *stageOut = hr; return hr; }
  if (FAILED(activateResult)) { if (unknown) unknown->Release(); if (stageOut) *stageOut = activateResult; return activateResult; }

  IAudioClient* client = nullptr;
  hr = unknown->QueryInterface(__uuidof(IAudioClient), (void**)&client);
  unknown->Release();
  if (FAILED(hr)) { if (stageOut) *stageOut = hr; return hr; }

  // O cliente virtual de loopback por processo nao implementa GetMixFormat (retorna E_NOTIMPL).
  // Usa um formato explicito (48 kHz, estereo, float 32 bits) e deixa o Windows converter.
  WAVEFORMATEX mix = {};
  mix.wFormatTag = WAVE_FORMAT_IEEE_FLOAT;
  mix.nChannels = 2;
  mix.nSamplesPerSec = 48000;
  mix.wBitsPerSample = 32;
  mix.nBlockAlign = (WORD)(mix.nChannels * mix.wBitsPerSample / 8);
  mix.nAvgBytesPerSec = mix.nSamplesPerSec * mix.nBlockAlign;
  mix.cbSize = 0;
  formatOut = CaptureFormat{};

  hr = client->Initialize(AUDCLNT_SHAREMODE_SHARED,
      AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
      200000, 0, &mix, nullptr);
  if (FAILED(hr)) { client->Release(); return hr; }
  *outClient = client;
  return S_OK;
}

// Notifica troca de dispositivo padrao para reiniciar a captura sem trocar de aplicativo.
class DeviceNotify : public IMMNotificationClient {
 public:
  HANDLE changed = CreateEventW(nullptr, TRUE, FALSE, nullptr);
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
    if (riid == __uuidof(IUnknown) || riid == __uuidof(IMMNotificationClient)) { *ppv = static_cast<IMMNotificationClient*>(this); AddRef(); return S_OK; }
    *ppv = nullptr; return E_NOINTERFACE;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)InterlockedIncrement(&ref); }
  ULONG STDMETHODCALLTYPE Release() override { ULONG left = (ULONG)InterlockedDecrement(&ref); if (!left) delete this; return left; }
  HRESULT STDMETHODCALLTYPE OnDeviceStateChanged(LPCWSTR, DWORD) override { return S_OK; }
  HRESULT STDMETHODCALLTYPE OnDeviceAdded(LPCWSTR) override { return S_OK; }
  HRESULT STDMETHODCALLTYPE OnDeviceRemoved(LPCWSTR) override { return S_OK; }
  HRESULT STDMETHODCALLTYPE OnDefaultDeviceChanged(EDataFlow flow, ERole role, LPCWSTR) override {
    if (flow == eRender && (role == eConsole || role == eMultimedia)) SetEvent(changed);
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE OnPropertyValueChanged(LPCWSTR, const PROPERTYKEY) override { return S_OK; }
 private:
  LONG ref = 1;
};

// ---------- probe ----------
static int RunProbe(DWORD pid) {
  IAudioClient* client = nullptr;
  CaptureFormat format;
  HRESULT stage = S_OK;
  HRESULT hr = OpenProcessLoopback(pid ? pid : GetCurrentProcessId(), &client, format, &stage);
  if (FAILED(hr)) {
    printf("{\"supported\":false,\"stage\":\"%s\",\"hr\":\"0x%08lX\"}\n", (stage == hr ? "open" : "initialize"), (unsigned long)hr);
    fflush(stdout);
    return 1;
  }
  client->Release();
  printf("{\"supported\":true,\"sampleRate\":%u,\"channels\":%u,\"bits\":%u,\"float\":%s}\n", format.sampleRate, format.channels, format.bits, format.isFloat ? "true" : "false");
  fflush(stdout);
  return 0;
}

// ---------- capture ----------
static int RunCapture(DWORD pid) {
  IAudioClient* client = nullptr;
  CaptureFormat format;
  HRESULT stage = S_OK;
  HRESULT hr = OpenProcessLoopback(pid, &client, format, &stage);
  if (FAILED(hr)) {
    fprintf(stderr, "{\"event\":\"error\",\"stage\":\"%s\",\"hr\":\"0x%08lX\"}\n", (stage == hr ? "open" : "initialize"), (unsigned long)hr);
    fflush(stderr);
    return 3;
  }
  IAudioCaptureClient* capture = nullptr;
  hr = client->GetService(__uuidof(IAudioCaptureClient), (void**)&capture);
  if (FAILED(hr)) { client->Release(); fprintf(stderr, "{\"event\":\"error\",\"stage\":\"service\",\"hr\":\"0x%08lX\"}\n", (unsigned long)hr); fflush(stderr); return 3; }
  HANDLE audioEvent = CreateEventW(nullptr, FALSE, FALSE, nullptr);
  hr = client->SetEventHandle(audioEvent);
  if (FAILED(hr)) { capture->Release(); client->Release(); fprintf(stderr, "{\"event\":\"error\",\"stage\":\"event\",\"hr\":\"0x%08lX\"}\n", (unsigned long)hr); fflush(stderr); return 3; }

  DeviceNotify* notify = new DeviceNotify();
  IMMDeviceEnumerator* enumerator = nullptr;
  if (SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, __uuidof(IMMDeviceEnumerator), (void**)&enumerator))) {
    enumerator->RegisterEndpointNotificationCallback(notify);
  }

  hr = client->Start();
  if (FAILED(hr)) {
    fprintf(stderr, "{\"event\":\"error\",\"stage\":\"start\",\"hr\":\"0x%08lX\"}\n", (unsigned long)hr); fflush(stderr);
    if (enumerator) { enumerator->UnregisterEndpointNotificationCallback(notify); enumerator->Release(); }
    notify->Release(); capture->Release(); client->Release();
    return 3;
  }

  // Cabecalho JSON seguido de PCM cru.
  printf("{\"sr\":%u,\"ch\":%u,\"bits\":%u,\"float\":%s,\"blockAlign\":%u}\n", format.sampleRate, format.channels, format.bits, format.isFloat ? "true" : "false", format.blockAlign);
  fflush(stdout);

  int exitCode = 0;
  DWORD lastAliveCheck = GetTickCount();
  for (;;) {
    DWORD waited = WaitForSingleObject(audioEvent, 150);
    if (waited == WAIT_OBJECT_0) {
      UINT32 packet = 0;
      while (SUCCEEDED(capture->GetNextPacketSize(&packet)) && packet > 0) {
        BYTE* data = nullptr;
        UINT32 frames = 0;
        DWORD flags = 0;
        if (FAILED(capture->GetBuffer(&data, &frames, &flags, nullptr, nullptr))) break;
        if (frames > 0) {
          UINT32 bytes = frames * format.blockAlign;
          if (flags & AUDCLNT_BUFFERFLAGS_SILENT) {
            std::vector<BYTE> silence(bytes, 0);
            fwrite(silence.data(), 1, bytes, stdout);
          } else if (data) {
            fwrite(data, 1, bytes, stdout);
          }
          fflush(stdout);
        }
        capture->ReleaseBuffer(frames);
      }
    }
    if (WaitForSingleObject(notify->changed, 0) == WAIT_OBJECT_0) {
      fprintf(stderr, "{\"event\":\"device-changed\"}\n"); fflush(stderr);
      exitCode = 2;
      break;
    }
    DWORD now = GetTickCount();
    if (now - lastAliveCheck > 500) {
      lastAliveCheck = now;
      if (!ProcessAlive(pid)) {
        fprintf(stderr, "{\"event\":\"target-exit\"}\n"); fflush(stderr);
        exitCode = 0;
        break;
      }
    }
  }
  client->Stop();
  if (enumerator) { enumerator->UnregisterEndpointNotificationCallback(notify); enumerator->Release(); }
  notify->Release();
  CloseHandle(audioEvent);
  capture->Release();
  client->Release();
  return exitCode;
}

// ---------- watch ----------
struct WatchItem {
  DWORD pid = 0;
  DWORD rootPid = 0;
  std::string path;
  std::string name;
  std::string title;
  double peak = 0;
};

static int RunWatch(const std::set<DWORD>& excludeRoots) {
  DWORD own = GetCurrentProcessId();
  IMMDeviceEnumerator* enumerator = nullptr;
  HRESULT hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, __uuidof(IMMDeviceEnumerator), (void**)&enumerator);
  if (FAILED(hr)) { printf("{\"type\":\"apps\",\"apps\":[],\"error\":\"enumerator\"}\n"); fflush(stdout); return 0; }
  for (;;) {
    std::map<DWORD, DWORD> parents = ProcessParents();
    std::vector<WatchItem> items;
    IMMDevice* device = nullptr;
    if (SUCCEEDED(enumerator->GetDefaultAudioEndpoint(eRender, eConsole, &device)) && device) {
      IAudioSessionManager2* manager = nullptr;
      if (SUCCEEDED(device->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr, (void**)&manager)) && manager) {
        IAudioSessionEnumerator* sessions = nullptr;
        if (SUCCEEDED(manager->GetSessionEnumerator(&sessions)) && sessions) {
          int count = 0;
          sessions->GetCount(&count);
          std::map<DWORD, size_t> byRoot;
          for (int i = 0; i < count; i++) {
            IAudioSessionControl* control = nullptr;
            if (FAILED(sessions->GetSession(i, &control)) || !control) continue;
            IAudioSessionControl2* control2 = nullptr;
            if (SUCCEEDED(control->QueryInterface(__uuidof(IAudioSessionControl2), (void**)&control2)) && control2) {
              bool systemSounds = control2->IsSystemSoundsSession() == S_OK;
              DWORD pid = 0;
              control2->GetProcessId(&pid);
              if (!systemSounds && pid > 4 && pid != own && ProcessAlive(pid)) {
                DWORD rootPid = RootOf(pid, parents);
                if (!excludeRoots.count(rootPid) && !excludeRoots.count(pid)) {
                  IAudioMeterInformation* meter = nullptr;
                  float peak = 0;
                  if (SUCCEEDED(control->QueryInterface(__uuidof(IAudioMeterInformation), (void**)&meter)) && meter) {
                    meter->GetPeakValue(&peak);
                    meter->Release();
                  }
                  std::wstring title;
                  LPWSTR displayName = nullptr;
                  if (SUCCEEDED(control->GetDisplayName(&displayName)) && displayName) {
                    title = displayName;
                    CoTaskMemFree(displayName);
                  }
                  auto existing = byRoot.find(rootPid);
                  if (existing == byRoot.end()) {
                    std::wstring rootPath = ProcessPath(rootPid);
                    if (rootPath.empty()) rootPath = ProcessPath(pid);
                    if (!rootPath.empty()) {
                      WatchItem item;
                      item.pid = pid;
                      item.rootPid = rootPid;
                      item.path = Utf8(rootPath);
                      item.name = FriendlyName(rootPath);
                      item.title = Utf8(title);
                      item.peak = peak;
                      byRoot[rootPid] = items.size();
                      items.push_back(item);
                    }
                  } else {
                    WatchItem& item = items[existing->second];
                    item.peak = std::max(item.peak, (double)peak);
                  }
                }
              }
              control2->Release();
            }
            control->Release();
          }
          sessions->Release();
        }
        manager->Release();
      }
      device->Release();
    }
    std::sort(items.begin(), items.end(), [](const WatchItem& a, const WatchItem& b) { return a.name < b.name; });
    std::string line = "{\"type\":\"apps\",\"apps\":[";
    for (size_t i = 0; i < items.size(); i++) {
      const WatchItem& item = items[i];
      if (i) line += ",";
      char peakBuf[32];
      snprintf(peakBuf, sizeof(peakBuf), "%.4f", item.peak);
      line += "{\"pid\":" + std::to_string(item.pid) + ",\"rootPid\":" + std::to_string(item.rootPid) + ",\"path\":\"" + JsonEscape(item.path) + "\",\"name\":\"" + JsonEscape(item.name) + "\",\"title\":\"" + JsonEscape(item.title) + "\",\"peak\":" + peakBuf + "}";
    }
    line += "]}\n";
    fwrite(line.data(), 1, line.size(), stdout);
    fflush(stdout);
    Sleep(250);
  }
}

int wmain(int argc, wchar_t** argv) {
  _setmode(_fileno(stdout), _O_BINARY);
  _setmode(_fileno(stdin), _O_BINARY);
  setvbuf(stdout, nullptr, _IONBF, 0);
  StartStdinWatchdog();
  HRESULT com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  (void)com;
  std::wstring mode = argc > 1 ? argv[1] : L"";
  DWORD pid = 0;
  std::set<DWORD> exclude;
  for (int i = 2; i < argc; i++) {
    std::wstring arg = argv[i];
    if (arg == L"--pid" && i + 1 < argc) { ParseDw(argv[++i], pid); }
    else if (arg == L"--exclude-root" && i + 1 < argc) { exclude = ParsePidList(argv[++i]); }
  }
  int result = 1;
  if (mode == L"probe") result = RunProbe(pid);
  else if (mode == L"capture") result = pid ? RunCapture(pid) : 2;
  else if (mode == L"watch") result = RunWatch(exclude);
  else { fprintf(stderr, "{\"event\":\"error\",\"message\":\"modo invalido\"}\n"); result = 2; }
  return result;
}
