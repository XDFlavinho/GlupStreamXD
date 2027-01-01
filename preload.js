const { contextBridge, ipcRenderer } = require('electron');
let webUtils = null;
try { webUtils = require('electron').webUtils; } catch { webUtils = null; }
// A ponte expoe somente acoes especificas, sem acesso generico ao Node ou IPC.
function listen(channel, callback) {
  const handler = (_, value) => callback(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}
contextBridge.exposeInMainWorld('desktop', {
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  openRelease: () => ipcRenderer.invoke('open-release'),
  openAudioSettings: () => ipcRenderer.invoke('audio-settings'),
  openMicrophoneSettings: () => ipcRenderer.invoke('microphone-settings'),
  copy: value => ipcRenderer.invoke('copy', value),
  saveFile: (name, data) => ipcRenderer.invoke('save-file', name, data),
  openPayPal: () => ipcRenderer.invoke('open-paypal'),
  openLivePix: () => ipcRenderer.invoke('open-livepix'),
  saveApk: () => ipcRenderer.invoke('save-apk'),
  initialInvite: () => ipcRenderer.invoke('initial-invite'),
  onInvite: callback => listen('invite', callback),
  onSources: callback => listen('capture-sources', callback),
  onCaptureExpired: callback => listen('capture-expired', callback),
  chooseSource: id => ipcRenderer.send('capture-choice', id),
  // Audio por aplicativo (ajudante nativo)
  audioProbe: () => ipcRenderer.invoke('audio-probe'),
  audioWatchStart: () => ipcRenderer.invoke('audio-watch-start'),
  audioWatchStop: () => ipcRenderer.invoke('audio-watch-stop'),
  audioStart: pid => ipcRenderer.invoke('audio-start', pid),
  audioStop: () => ipcRenderer.invoke('audio-stop'),
  onAudioApps: callback => listen('audio-apps', callback),
  onAudioData: callback => listen('app-audio-data', callback),
  onAudioStatus: callback => listen('app-audio-status', callback),
  // Transferencia direta em fluxo (arquivos grandes)
  filePath: file => { try { return webUtils && file ? webUtils.getPathForFile(file) || '' : ''; } catch { return ''; } },
  transferHashFile: filePath => ipcRenderer.invoke('transfer-hash-file', filePath),
  transferChooseFolder: () => ipcRenderer.invoke('transfer-choose-folder'),
  transferPrepareIncoming: payload => ipcRenderer.invoke('transfer-prepare-incoming', payload),
  transferAcceptIncoming: payload => ipcRenderer.invoke('transfer-accept-incoming', payload),
  transferAppendIncoming: payload => ipcRenderer.invoke('transfer-append-incoming', payload),
  transferFinalizeIncoming: payload => ipcRenderer.invoke('transfer-finalize-incoming', payload),
  transferCancelIncoming: payload => ipcRenderer.invoke('transfer-cancel-incoming', payload),
  transferShowInFolder: target => ipcRenderer.invoke('transfer-show-in-folder', target)
});
