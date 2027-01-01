const { app, BrowserWindow, ipcMain, desktopCapturer, session, clipboard, dialog, shell } = require('electron');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const updates = require('./renderer/updates.js');
const page = pathToFileURL(path.join(__dirname, 'renderer/index.html')).href;
let win, pendingCapture, invitation;
const roomPattern = /^glup-[a-z0-9]{4,32}$/;
const invitePattern = /^glupstreamxd:\/\/(glup-[a-z0-9]{4,32})\/?$/i;
const PIX = '00020126360014br.gov.bcb.pix0114+55169940941255204000053039865802BR5910F3D_STUDIO6009Sao Paulo610901227-20062240520daqr11985267866003686304367B';
function readInvite(value) {
  const match = invitePattern.exec(value || '');
  return match ? match[1].toLowerCase() : null;
}
function receiveInvite(argv) {
  const id = argv.map(readInvite).find(Boolean);
  if (!id) return;
  invitation = id;
  if (win && !win.webContents.isLoading()) win.webContents.send('invite', id);
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
}
function trusted(event) {
  return win && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && event.senderFrame.url === page;
}
function finishCapture(id) {
  if (!pendingCapture) return;
  const { callback, sources, timer } = pendingCapture;
  pendingCapture = null;
  clearTimeout(timer);
  const source = sources.find(s => s.id === id);
  // O usuario escolhe a fonte; nunca capturamos uma tela automaticamente e nunca devolvemos audio do sistema.
  try { callback(source ? { video: source } : {}); } catch { /* Janela encerrada. */ }
}

// ---------------------------------------------------------------------------
// Ajudante nativo de audio por aplicativo (WASAPI process loopback).
// ---------------------------------------------------------------------------
const helperPath = () => app.isPackaged ? path.join(process.resourcesPath, 'audio-helper.exe') : path.join(__dirname, 'native', 'audio-helper.exe');
const audio = { probe: null, watch: null, capture: null, capturePid: null, restarting: 0, stopRequested: false, iconCache: new Map(), appsTimer: null };
function helperExists() { try { return fs.existsSync(helperPath()); } catch { return false; } }
function runHelper(args, timeout = 8000) {
  return new Promise(resolve => {
    if (!helperExists()) return resolve({ code: -1, stdout: '', stderr: '', missing: true });
    let child;
    try { child = spawn(helperPath(), args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (error) { return resolve({ code: -1, stdout: '', stderr: String(error.message || error) }); }
    let stdout = '', stderr = '', done = false;
    const timer = setTimeout(() => { try { child.kill(); } catch {} if (!done) { done = true; resolve({ code: -2, stdout, stderr, timeout: true }); } }, timeout);
    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); if (stdout.length > 65536) child.kill(); });
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
    child.on('error', error => { if (done) return; done = true; clearTimeout(timer); resolve({ code: -1, stdout, stderr: String(error.message || error) }); });
    child.on('close', code => { if (done) return; done = true; clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}
async function probeAudio() {
  if (audio.probe) return audio.probe;
  audio.probe = (async () => {
    if (!helperExists()) return { supported: false, reason: 'missing', message: 'Ajudante de audio nao encontrado.' };
    const result = await runHelper(['probe'], 8000);
    try {
      const line = result.stdout.split(/\r?\n/).find(l => l.trim().startsWith('{'));
      const parsed = line ? JSON.parse(line) : null;
      if (parsed?.supported) return { supported: true, format: { sampleRate: parsed.sampleRate, channels: parsed.channels, bits: parsed.bits, float: parsed.float === true } };
      return { supported: false, reason: result.missing ? 'missing' : 'unsupported', hr: parsed?.hr || '', stage: parsed?.stage || '' };
    } catch { return { supported: false, reason: 'error' }; }
  })();
  return audio.probe;
}
async function iconFor(appPath) {
  if (!appPath) return '';
  if (audio.iconCache.has(appPath)) return audio.iconCache.get(appPath);
  let icon = '';
  try { icon = (await app.getFileIcon(appPath, { size: 'small' })).toDataURL(); } catch { icon = ''; }
  if (audio.iconCache.size > 200) audio.iconCache.clear();
  audio.iconCache.set(appPath, icon);
  return icon;
}
function stopWatch() {
  clearTimeout(audio.appsTimer); audio.appsTimer = null;
  const child = audio.watch; audio.watch = null;
  if (child) { try { child.kill(); } catch {} }
}
function startWatch() {
  stopWatch();
  if (!helperExists()) return { ok: false };
  const child = spawn(helperPath(), ['watch', '--exclude-root', String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  audio.watch = child;
  let buffer = '', pending = [];
  const flush = async (apps) => {
    if (!win || child !== audio.watch) return;
    const enriched = await Promise.all(apps.slice(0, 40).map(async item => ({ ...item, icon: await iconFor(item.path) })));
    if (!win || child !== audio.watch) return;
    if (!win.isDestroyed()) win.webContents.send('audio-apps', { apps: enriched });
  };
  child.stdout.on('data', chunk => {
    buffer += chunk.toString('utf8');
    if (buffer.length > 1048576) buffer = '';
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1);
      if (!line) continue;
      try { const parsed = JSON.parse(line); if (parsed?.type === 'apps' && Array.isArray(parsed.apps)) pending = parsed.apps; } catch {}
    }
    if (!audio.appsTimer) audio.appsTimer = setTimeout(() => { audio.appsTimer = null; flush(pending); }, 150);
  });
  child.on('error', () => {});
  child.on('close', () => { if (child === audio.watch) audio.watch = null; });
  return { ok: true };
}
function stopCapture(notify = false) {
  audio.stopRequested = !notify;
  const child = audio.capture; audio.capture = null;
  if (child) { try { child.kill(); } catch {} }
  audio.capturePid = null;
  if (notify && win && !win.isDestroyed()) win.webContents.send('app-audio-status', { state: 'stopped', intentional: true });
}
function startCapture(pid) {
  return new Promise((resolve, reject) => {
    if (!win) return reject(new Error('Janela fechada.'));
    if (!Number.isInteger(pid) || pid <= 0) return reject(new Error('Aplicativo invalido.'));
    stopCapture(false);
    if (!helperExists()) return reject(new Error('Ajudante de audio nao encontrado.'));
    const child = spawn(helperPath(), ['capture', '--pid', String(pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    audio.capture = child; audio.capturePid = pid; audio.stopRequested = false;
    let headerDone = false, lineBuffer = Buffer.alloc(0), stderrBuffer = '';
    let headerFormat = null;
    const readyTimer = setTimeout(() => { if (child === audio.capture && !headerDone) { try { child.kill(); } catch {} reject(new Error('O audio do aplicativo nao iniciou.')); } }, 8000);
    child.stdout.on('data', chunk => {
      if (child !== audio.capture) return;
      if (!headerDone) {
        lineBuffer = Buffer.concat([lineBuffer, chunk]);
        const nl = lineBuffer.indexOf(0x0a);
        if (nl < 0) { if (lineBuffer.length > 4096) { clearTimeout(readyTimer); child.kill(); reject(new Error('Resposta invalida do ajudante.')); } return; }
        try { headerFormat = JSON.parse(lineBuffer.subarray(0, nl).toString('utf8')); } catch { clearTimeout(readyTimer); child.kill(); return reject(new Error('Formato de audio invalido.')); }
        headerDone = true; clearTimeout(readyTimer);
        if (win && !win.isDestroyed()) win.webContents.send('app-audio-status', { state: 'running', pid, format: headerFormat });
        const rest = lineBuffer.subarray(nl + 1);
        if (rest.length && win && !win.isDestroyed()) win.webContents.send('app-audio-data', rest);
        resolve({ ok: true, format: headerFormat });
        return;
      }
      if (win && !win.isDestroyed()) win.webContents.send('app-audio-data', chunk);
    });
    child.stderr.on('data', chunk => { stderrBuffer = (stderrBuffer + chunk.toString('utf8')).slice(-4096); });
    child.on('error', error => { clearTimeout(readyTimer); if (!headerDone) reject(error); });
    child.on('close', code => {
      clearTimeout(readyTimer);
      if (child !== audio.capture) return;
      audio.capture = null; const pidClosed = audio.capturePid; audio.capturePid = null;
      if (!headerDone) { reject(new Error('O audio do aplicativo nao iniciou (codigo ' + code + ').')); return; }
      if (audio.stopRequested) { audio.stopRequested = false; return; }
      let event = 'exit';
      try { const lines = stderrBuffer.split(/\r?\n/).filter(l => l.trim().startsWith('{')); if (lines.length) event = JSON.parse(lines[lines.length - 1]).event || 'exit'; } catch {}
      if (code === 2 && event === 'device-changed' && audio.restarting < 5) {
        audio.restarting++;
        if (win && !win.isDestroyed()) win.webContents.send('app-audio-status', { state: 'restarting', pid: pidClosed });
        setTimeout(() => { if (win && !win.isDestroyed() && !audio.capture && audio.capturePid === null && audio.restarting <= 5) startCapture(pidClosed).then(() => { audio.restarting = 0; }).catch(() => { if (win && !win.isDestroyed()) win.webContents.send('app-audio-status', { state: 'stopped', reason: 'device-changed', pid: pidClosed }); }); }, 350);
        return;
      }
      audio.restarting = 0;
      if (win && !win.isDestroyed()) win.webContents.send('app-audio-status', { state: 'stopped', reason: event, code, pid: pidClosed });
    });
  });
}

// ---------------------------------------------------------------------------
// Transferencia direta em fluxo: disco de origem -> P2P -> disco de destino.
// ---------------------------------------------------------------------------
const transfers = new Map();
const finishedFiles = new Set();
// Pastas de destino permitidas: Downloads padrao ou pastas escolhidas pelo usuario no dialogo nativo.
const chosenFolders = new Set();
const safeFileName = name => (String(name || '').replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '_').replace(/[. ]+$/g, '').slice(0, 120) || 'arquivo.bin');
async function uniquePath(folder, clean) {
  const ext = path.extname(clean), base = clean.slice(0, clean.length - ext.length) || 'arquivo';
  let candidate = path.join(folder, clean), index = 1;
  while (true) {
    try { await fsp.access(candidate); candidate = path.join(folder, `${base} (${index++})${ext}`); }
    catch { return candidate; }
  }
}
async function freeSpace(folder) {
  try { const stat = await fsp.statfs(folder); return Number(stat.bsize) * Number(stat.bavail); } catch { return null; }
}
async function hashFileStream(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    let size = 0;
    stream.on('data', chunk => { size += chunk.length; hash.update(chunk); });
    stream.on('error', reject);
    stream.on('end', () => resolve({ size, hash: hash.digest('hex') }));
  });
}
async function closeSession(session, remove = true) {
  if (!session) return;
  if (session.handle) { try { await session.handle.close(); } catch {} session.handle = null; }
  if (remove && session.partPath) { try { await fsp.unlink(session.partPath); } catch {} }
}
async function cleanupTransfers() {
  for (const session of transfers.values()) await closeSession(session, true).catch(() => {});
  transfers.clear();
}
async function prepareIncoming(payload) {
  const name = safeFileName(payload?.name);
  const size = Number(payload?.size);
  if (!Number.isFinite(size) || !Number.isInteger(size) || size <= 0) throw new Error('Tamanho invalido.');
  let folder = typeof payload?.folder === 'string' ? payload.folder : '';
  if (folder) {
    if (!chosenFolders.has(folder)) throw new Error('Pasta nao autorizada.');
    const st = await fsp.stat(folder).catch(() => null); if (!st || !st.isDirectory()) throw new Error('Pasta invalida.');
  } else folder = app.getPath('downloads');
  await fsp.mkdir(folder, { recursive: true });
  const finalPath = await uniquePath(folder, name);
  const partPath = finalPath + '.glup-part';
  const free = await freeSpace(folder);
  const token = crypto.randomUUID();
  const allowRetry = payload?.retry === true;
  const session = { token, folder, finalPath, partPath, name, size, allowed: true, handle: null, written: 0, allowRetry };
  transfers.set(token, session);
  return { token, folder, finalPath, finalName: path.basename(finalPath), free, enough: free == null ? true : free >= size, size };
}
async function acceptIncoming(payload) {
  const session = transfers.get(payload?.token);
  if (!session) throw new Error('Transferencia expirada.');
  if (session.handle) { try { await session.handle.close(); } catch {} session.handle = null; }
  if (payload?.resume === true) {
    // Retomada: mantem o arquivo parcial e continua exatamente do offset confirmado.
    const offset = Number(payload?.offset);
    if (!Number.isInteger(offset) || offset < 0 || offset > session.size) throw new Error('Posicao de retomada invalida.');
    const stat = await fsp.stat(session.partPath).catch(() => null);
    if (!stat || stat.size < offset) throw new Error('Arquivo parcial ausente ou menor que o esperado.');
    session.handle = await fsp.open(session.partPath, 'r+');
    if (stat.size > offset) await session.handle.truncate(offset);
    session.written = offset;
    return { ok: true, finalName: path.basename(session.finalPath), offset };
  }
  session.handle = await fsp.open(session.partPath, 'w');
  session.written = 0;
  return { ok: true, finalName: path.basename(session.finalPath), offset: 0 };
}
async function appendIncoming(payload) {
  const session = transfers.get(payload?.token);
  if (!session || !session.handle) throw new Error('Transferencia nao aceita.');
  const offset = Number(payload?.offset);
  if (!Number.isInteger(offset) || offset < 0 || offset > session.size) throw new Error('Posicao invalida.');
  const data = payload?.data;
  if (!(data instanceof Uint8Array) || data.byteLength === 0 || data.byteLength > 16 * 1024 * 1024 || offset + data.byteLength > session.size) throw new Error('Bloco invalido.');
  const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  let written = 0;
  while (written < buffer.length) {
    const result = await session.handle.write(buffer, written, buffer.length - written, offset + written);
    written += result.bytesWritten;
    if (result.bytesWritten <= 0) throw new Error('Falha ao gravar no disco.');
  }
  session.written += written;
  return { ok: true, written: session.written };
}
async function finalizeIncoming(payload) {
  const session = transfers.get(payload?.token);
  if (!session) throw new Error('Transferencia expirada.');
  const size = Number(payload?.size), expectedHash = String(payload?.hash || '');
  if (!/^[a-f0-9]{64}$/.test(expectedHash) || size !== session.size) { await closeSession(session, true); transfers.delete(session.token); return { ok: false, reason: 'invalid' }; }
  if (session.handle) { try { await session.handle.close(); } catch {} session.handle = null; }
  const stat = await fsp.stat(session.partPath).catch(() => null);
  if (!stat || stat.size !== size) { await closeSession(session, true); transfers.delete(session.token); return { ok: false, reason: 'size' }; }
  const digest = await hashFileStream(session.partPath).catch(() => null);
  if (!digest || digest.hash !== expectedHash) { await closeSession(session, true); transfers.delete(session.token); return { ok: false, reason: 'hash' }; }
  const finalPath = await uniquePath(session.folder, session.name);
  try { await fsp.rename(session.partPath, finalPath); }
  catch (error) { await closeSession(session, false); transfers.delete(session.token); return { ok: false, reason: 'rename', message: String(error.message || error) }; }
  transfers.delete(session.token);
  finishedFiles.add(finalPath);
  return { ok: true, path: finalPath, name: path.basename(finalPath) };
}
async function cancelIncoming(payload) {
  const session = transfers.get(payload?.token);
  if (!session) return { ok: true };
  await closeSession(session, true);
  transfers.delete(session.token);
  return { ok: true };
}

// Em testes automatizados, Downloads vai para uma pasta temporaria (nao mexe nos arquivos do usuario).
if (process.env.GLUP_TEST === '1' && process.env.GLUP_TEST_DOWNLOAD) {
  try { fs.mkdirSync(process.env.GLUP_TEST_DOWNLOAD, { recursive: true }); app.setPath('downloads', process.env.GLUP_TEST_DOWNLOAD); } catch {}
}
// Em desenvolvimento permitimos duas instancias para testar host e convidado.
if (app.isPackaged && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_, argv) => receiveInvite(argv));
  app.on('open-url', (event, url) => { event.preventDefault(); receiveInvite([url]); });
  app.on('before-quit', () => { stopWatch(); stopCapture(false); cleanupTransfers().catch(() => {}); });
  app.whenReady().then(() => {
    if (app.isPackaged) app.setAsDefaultProtocolClient('glupstreamxd');
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      // Electron tambem solicita "media" sem camera/microfone para display capture.
      const microphone = permission === 'media' && details.isMainFrame && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio';
      const display = permission === 'media' && details.isMainFrame && Array.isArray(details.mediaTypes) && details.mediaTypes.length === 0;
      callback(wc === win?.webContents && wc.getURL() === page && (microphone || display || ['display-capture', 'fullscreen'].includes(permission)));
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) => wc === win?.webContents && wc.getURL() === page && (['display-capture', 'fullscreen'].includes(permission) || (permission === 'media' && details.mediaType === 'audio')));
    session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      if (request.frame !== win?.webContents.mainFrame || request.frame?.url !== page || pendingCapture) return callback({});
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 280, height: 158 } });
        // Nunca ha audio de loopback do sistema: a trilha de audio vem apenas do ajudante por aplicativo.
        pendingCapture = { callback, sources, timer: setTimeout(() => { finishCapture(); win?.webContents.send('capture-expired'); }, 60000) };
        win.webContents.send('capture-sources', sources.map(s => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL() })));
      } catch { callback({}); }
    });
    ipcMain.handle('check-updates', event => { if (!trusted(event)) throw new Error('Origem invalida.'); return updates.check(app.getVersion()); });
    ipcMain.handle('open-release', event => { if (!trusted(event)) throw new Error('Origem invalida.'); return shell.openExternal(updates.PAGE); });
    ipcMain.handle('audio-settings', event => { if (!trusted(event)) throw new Error('Origem invalida.'); return shell.openExternal('ms-settings:sound'); });
    ipcMain.handle('microphone-settings', event => { if (!trusted(event)) throw new Error('Origem invalida.'); return shell.openExternal('ms-settings:privacy-microphone'); });
    ipcMain.handle('copy', (event, value) => {
      if (!trusted(event) || typeof value !== 'string' || !(roomPattern.test(value) || /^#?\d{4}$/.test(value) || readInvite(value) || value === PIX)) throw new Error('Conteudo invalido.');
      clipboard.writeText(value);
    });
    ipcMain.handle('open-livepix', event => { if (!trusted(event)) throw new Error('Origem invalida.'); return shell.openExternal('https://livepix.gg/xdflaviooo'); });
    ipcMain.handle('open-paypal', event => { if (!trusted(event)) throw new Error('Origem invalida.'); return shell.openExternal('https://www.paypal.com/donate/?business=VADDFNG6AF3D8&no_recurring=0&item_name=Obrigado+pela+sua+ajuda&currency_code=BRL'); });
    ipcMain.handle('save-file', async (event, name, base64) => { if (!trusted(event) || typeof name !== 'string' || typeof base64 !== 'string' || base64.length > 5592408 || (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64))) throw new Error('Arquivo invalido.'); const clean = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120) || 'anexo.bin'; const result = await dialog.showSaveDialog(win, { title: 'Salvar anexo', defaultPath: path.join(app.getPath('downloads'), clean) }); if (result.canceled || !result.filePath) return false; await fsp.writeFile(result.filePath, Buffer.from(base64, 'base64')); return true; });
    ipcMain.handle('save-apk', async event => {
      if (!trusted(event)) throw new Error('Origem invalida.');
      const source = app.isPackaged ? path.join(process.resourcesPath, 'GlupStreamXD-Android.apk') : path.join(__dirname, 'android', 'GlupStreamXD-Android-2.2.1.apk');
      const result = await dialog.showSaveDialog(win, { title: 'Salvar APK para instalar no celular', defaultPath: path.join(app.getPath('downloads'), 'GlupStreamXD-Android-2.2.1.apk'), filters: [{ name: 'Aplicativo Android', extensions: ['apk'] }] });
      if (result.canceled || !result.filePath) return null;
      await fsp.copyFile(source, result.filePath); return true;
    });
    ipcMain.handle('initial-invite', event => trusted(event) ? invitation : null);
    ipcMain.on('capture-choice', (event, id) => { if (trusted(event)) finishCapture(typeof id === 'string' ? id : undefined); });

    // Audio por aplicativo
    ipcMain.handle('audio-probe', event => { if (!trusted(event)) throw new Error('Origem invalida.'); return probeAudio(); });
    ipcMain.handle('audio-watch-start', event => { if (!trusted(event)) throw new Error('Origem invalida.'); return startWatch(); });
    ipcMain.handle('audio-watch-stop', event => { if (!trusted(event)) throw new Error('Origem invalida.'); stopWatch(); return { ok: true }; });
    ipcMain.handle('audio-start', async (event, pid) => {
      if (!trusted(event)) throw new Error('Origem invalida.');
      const probe = await probeAudio();
      if (!probe.supported) return { ok: false, reason: probe.reason || 'unsupported', message: 'Este Windows nao permite isolar o audio por aplicativo.' };
      try { const format = await startCapture(Number(pid)); return { ok: true, format }; }
      catch (error) { return { ok: false, reason: 'start', message: String(error.message || error) }; }
    });
    ipcMain.handle('audio-stop', event => { if (!trusted(event)) throw new Error('Origem invalida.'); stopCapture(true); return { ok: true }; });

    // Transferencia em fluxo
    ipcMain.handle('transfer-hash-file', async (event, filePath) => {
      if (!trusted(event)) throw new Error('Origem invalida.');
      if (typeof filePath !== 'string' || !filePath || filePath.length > 32768) throw new Error('Arquivo invalido.');
      const stat = await fsp.stat(filePath).catch(() => null);
      if (!stat || !stat.isFile()) return { ok: false, error: 'Arquivo nao encontrado.' };
      try { const digest = await hashFileStream(filePath); return { ok: true, size: digest.size, hash: digest.hash }; }
      catch (error) { return { ok: false, error: String(error.message || error) }; }
    });
    ipcMain.handle('transfer-choose-folder', async event => {
      if (!trusted(event)) throw new Error('Origem invalida.');
      const result = await dialog.showOpenDialog(win, { title: 'Escolher pasta para salvar o arquivo', properties: ['openDirectory', 'createDirectory'] });
      if (result.canceled || !result.filePaths[0]) return null;
      chosenFolders.add(result.filePaths[0]);
      return result.filePaths[0];
    });
    ipcMain.handle('transfer-prepare-incoming', (event, payload) => { if (!trusted(event)) throw new Error('Origem invalida.'); return prepareIncoming(payload); });
    ipcMain.handle('transfer-accept-incoming', (event, payload) => { if (!trusted(event)) throw new Error('Origem invalida.'); return acceptIncoming(payload); });
    ipcMain.handle('transfer-append-incoming', (event, payload) => { if (!trusted(event)) throw new Error('Origem invalida.'); return appendIncoming(payload); });
    ipcMain.handle('transfer-finalize-incoming', (event, payload) => { if (!trusted(event)) throw new Error('Origem invalida.'); return finalizeIncoming(payload); });
    ipcMain.handle('transfer-cancel-incoming', (event, payload) => { if (!trusted(event)) throw new Error('Origem invalida.'); return cancelIncoming(payload); });
    ipcMain.handle('transfer-show-in-folder', (event, target) => {
      if (!trusted(event)) throw new Error('Origem invalida.');
      if (typeof target !== 'string' || !finishedFiles.has(target)) return false;
      shell.showItemInFolder(target); return true;
    });

    // Em testes automatizados (GLUP_TEST=1) a janela nasce oculta e sem throttling.
    const testMode = process.env.GLUP_TEST === '1';
    win = new BrowserWindow({ width: 1100, height: 720, minWidth: testMode ? 200 : 820, minHeight: testMode ? 200 : 600, show: !testMode, backgroundColor: '#121212', title: 'GlupStreamXD', icon: path.join(__dirname, 'assets/icon.ico'), autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: !testMode } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.on('closed', () => { finishCapture(); stopWatch(); stopCapture(false); cleanupTransfers().catch(() => {}); win = null; });
    receiveInvite(process.argv);
    win.loadURL(page);
  });
  app.on('window-all-closed', () => app.quit());
}
