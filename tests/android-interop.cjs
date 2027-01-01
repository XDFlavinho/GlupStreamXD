/* Teste real Android x Windows: APK 2.2.1 rodando no emulador oficial (WebView) + GlupStreamXD 2.2.1 no PC.
   Conecta ao WebView por CDP direto (adb forward + WebSocket), sem Playwright no Android, e abre o PC em primeiro plano.
   Pre-requisito: emulador ligado com o app aberto. Uso: node tests/android-interop.cjs */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { _electron } = require('playwright');
const root = path.join(__dirname, '..');
const out = path.join(root, 'relatorios', 'prints', 'android-2.2.1');
fs.mkdirSync(out, { recursive: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const results = [];
const ok = (name, detail = '') => { results.push({ name, pass: true }); console.log('PASS ' + name + (detail ? ' — ' + detail : '')); };
const fail = (name, error) => { results.push({ name, pass: false }); console.log('FAIL ' + name + ' — ' + (error && error.message || error)); };
async function step(name, fn) { try { const detail = await fn(); if (detail !== false) ok(name, detail || ''); } catch (error) { fail(name, error); } }

const sdkAdb = path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const adb = fs.existsSync(sdkAdb) ? sdkAdb : 'adb';
const serial = process.env.GLUP_ANDROID_SERIAL || 'emulator-5554';
function adbCmd(args, opts = {}) { return execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8', ...opts }); }

async function openAndroid() {
  const pid = adbCmd(['shell', 'pidof', 'com.glupstreamxd.mobile']).trim().split(/\s+/)[0];
  if (!pid) throw new Error('App GlupStreamXD nao esta aberto no emulador');
  const unix = adbCmd(['shell', 'cat', '/proc/net/unix']);
  const name = 'webview_devtools_remote_' + pid;
  if (!unix.includes(name)) throw new Error('Socket de depuracao ausente: ' + name);
  const port = 9222;
  adbCmd(['forward', '--remove-all']);
  adbCmd(['forward', 'tcp:' + port, 'localabstract:' + name]);
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const target = list.find(item => item.type === 'page' && /index\.html/.test(item.url)) || list.find(item => item.type === 'page');
  if (!target || !target.webSocketDebuggerUrl) throw new Error('Pagina do WebView nao encontrada');
  return connectCdp(target.webSocketDebuggerUrl);
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const client = { ws, nextId: 0, pending: new Map() };
    ws.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.id && client.pending.has(message.id)) {
        const { resolve, reject } = client.pending.get(message.id); client.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
      }
    });
    ws.addEventListener('error', () => reject(new Error('WebSocket CDP falhou')));
    ws.addEventListener('open', () => {
      client.send = (method, params = {}) => new Promise((res, rej) => { const id = ++client.nextId; client.pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); });
      client.eval = async expression => {
        const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (result.exceptionDetails) throw new Error('Android JS: ' + (result.exceptionDetails.exception?.description || result.exceptionDetails.text));
        return result.result.value;
      };
      client.wait = async (expression, timeout = 15000) => {
        const start = Date.now();
        while (Date.now() - start < timeout) {
          try { if (await client.eval(expression)) return true; } catch {}
          await wait(150);
        }
        throw new Error('Timeout aguardando no Android: ' + expression.slice(0, 160));
      };
      client.shot = async name => {
        await wait(350);
        const result = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(result.data, 'base64'));
        console.log('SHOT ' + name + ' (Android)');
      };
      client.fill = (selector, value) => client.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      client.click = selector => client.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('sem elemento: ' + ${JSON.stringify(selector)}); el.click(); return true; })()`);
      client.clickText = (selector, text) => client.eval(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(n => n.textContent.includes(${JSON.stringify(text)})); if (!el) throw new Error('sem texto: ' + ${JSON.stringify(text)}); el.click(); return true; })()`);
      resolve(client);
    }, { once: true });
  });
}

async function shot(page, name) {
  await wait(350);
  await page.screenshot({ path: path.join(out, name + '.png') });
  console.log('SHOT ' + name + ' (PC)');
}

(async () => {
  const android = await openAndroid();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'glup-android-'));
  const userData = path.join(base, 'user-host'); fs.mkdirSync(userData, { recursive: true });
  const env = { ...process.env }; delete env.GLUP_TEST; delete env.GLUP_TEST_DOWNLOAD;
  const hostApp = await _electron.launch({ args: [root, '--user-data-dir=' + userData], cwd: root, env });
  const host = await hostApp.firstWindow();
  const hostLogs = [];
  host.on('pageerror', error => hostLogs.push('PAGEERROR: ' + error.message));
  await host.waitForLoadState('domcontentloaded');
  let code = '';
  try {
    await step('Android (APK 2.2.1) aberto no emulador com versao 2.2.1', async () => {
      await android.wait(`!!(window.Glup && Glup.app && document.querySelector('.version'))`, 15000);
      await wait(700); // join.js abre o boas-vindas 350 ms depois de iniciar; espera para nao pular o preenchimento do nome
      const info = await android.eval(`({ version: document.querySelector('.version')?.textContent, mobile: document.documentElement.dataset.mobile, size: innerWidth + 'x' + innerHeight, ua: /Android/.test(navigator.userAgent), uaText: navigator.userAgent.slice(-60), welcome: document.getElementById('welcome-dialog').open })`);
      if (info.version !== '2.2.1') throw new Error('versao no WebView: ' + info.version);
      if (!info.mobile || !info.ua) throw new Error('nao parece o layout Android: ' + JSON.stringify(info));
      if (info.welcome) {
        await android.fill('#welcome-name', 'Android Emulador');
        await android.click('#welcome-save');
        await android.wait(`!document.getElementById('welcome-dialog').open`);
      }
      await android.shot('A03-android-tela-inicial');
      return `V${info.version} · ${info.size} · Android real (${info.uaText})`;
    });

    await step('PC host cria sala em primeiro plano e mostra QR Code', async () => {
      await host.waitForFunction(() => window.Glup?.app && document.getElementById('welcome-dialog')?.open, null, { timeout: 15000 });
      await host.fill('#welcome-name', 'Host PC');
      await host.click('#welcome-save');
      await host.click('#create');
      await host.waitForFunction(() => /^#\d{4}$/.test(document.getElementById('room-id').textContent.trim()), null, { timeout: 30000 });
      code = (await host.textContent('#room-id')).trim();
      await host.click('#copy-qr');
      await host.waitForSelector('#qr-dialog[open]', { timeout: 5000 });
      const qr = await host.evaluate(() => ({ invite: document.getElementById('qr-invite-text').textContent, w: document.getElementById('qr-image').naturalWidth }));
      if (!qr.w) throw new Error('QR sem imagem');
      await shot(host, 'H01-pc-qr-code');
      await host.click('#qr-dialog .dialog-actions [data-close="qr-dialog"]');
      return 'sala ' + code + ' · QR ' + qr.invite;
    });

    await step('Android entra com o codigo curto e PC recebe o pedido com nome', async () => {
      await android.fill('#room-input', code.replace('#', ''));
      await android.click('#join');
      await android.wait(`!!document.querySelector('#pending-box:not([hidden])')`, 20000);
      await android.shot('A04-android-aguardando-aprovacao');
      await host.waitForSelector('#join-request-dialog[open]', { timeout: 20000 });
      const preview = await host.textContent('#join-request-preview');
      if (!preview.includes('Android Emulador')) throw new Error('pedido sem o nome do Android: ' + preview);
      await shot(host, 'H02-pc-pedido-do-android');
      await host.click('#join-request-accept');
      for (const page of [host]) await page.waitForFunction(() => document.getElementById('status').dataset.state === 'connected', null, { timeout: 25000 });
      await android.wait(`document.getElementById('status').dataset.state === 'connected' && document.getElementById('pending-box').hidden`, 25000);
      await android.shot('A05-android-conectado');
      return 'conectados via P2P (WebView real x Electron)';
    });

    await step('chat PC <-> Android com resposta citada e reacao', async () => {
      await android.fill('#message', 'Ola do emulador Android!');
      await android.eval(`document.getElementById('chat-form').requestSubmit()`);
      await host.waitForFunction(() => [...document.querySelectorAll('#messages .message p')].some(p => p.textContent === 'Ola do emulador Android!'), null, { timeout: 10000 });
      await host.locator('#messages .message', { hasText: 'Ola do emulador Android!' }).first().locator('.msg-action', { hasText: 'Responder' }).click();
      await host.waitForSelector('#reply-bar:not([hidden])');
      await host.fill('#message', 'Recebido no PC, tudo certo!');
      await host.press('#message', 'Enter');
      await android.wait(`[...document.querySelectorAll('#messages .message')].some(m => m.querySelector('.reply-preview')?.textContent.includes('Ola do emulador Android'))`, 10000);
      await android.clickText('#messages .message .msg-action', 'Reagir');
      await android.clickText('#messages .reaction-picker button', '💜');
      await host.waitForFunction(() => [...document.querySelectorAll('#messages .message')].some(m => m.querySelector('.reaction-chip')?.textContent.startsWith('💜 1')), null, { timeout: 10000 });
      await wait(500);
      await android.shot('A06-android-chat-resposta-reacao');
      await shot(host, 'H03-pc-chat-com-android');
      return 'mensagem, citacao e reacao 💜 sincronizadas';
    });

    await step('Android copia codigo/convite/diagnostico e exporta a conversa em .txt', async () => {
      const bridge = await android.eval(`({ code: GlupAndroid.copy('#1234'), invite: GlupAndroid.copy('glupstreamxd://glup-4321'), diag: GlupAndroid.copy('GlupStreamXD - diagnostico\\nlinha 2'), tooLong: GlupAndroid.copy('x'.repeat(8001)) })`);
      if (!bridge.code || !bridge.invite || !bridge.diag || bridge.tooLong !== false) throw new Error('ponte de copia inesperada: ' + JSON.stringify(bridge));
      await android.click('#stats-button');
      await android.wait(`document.getElementById('stats-dialog').open`);
      await android.click('#copy-diagnostics');
      await android.wait(`document.getElementById('stat-copy-status').textContent.includes('Diagnóstico copiado')`, 5000);
      await android.click('#stats-dialog [data-close="stats-dialog"]');
      await android.click('#chat-export');
      await android.wait(`[...document.querySelectorAll('#messages .system')].some(n => n.textContent.includes('Conversa exportada'))`, 8000);
      const name = adbCmd(['shell', 'ls', '-t', '/sdcard/Download/glup-conversa-*.txt']).trim().split(/\r?\n/)[0];
      if (!name) throw new Error('nenhum .txt exportado em Downloads');
      const text = adbCmd(['shell', 'cat', name]);
      adbCmd(['shell', 'rm', name]);
      if (!text.includes('Ola do emulador Android!') || !text.includes('Recebido no PC')) throw new Error('conteudo exportado incompleto: ' + text.slice(0, 160));
      return name + ' (' + text.length + ' caracteres, com as mensagens da sessao)';
    });

    await step('temas no Android: aplica Roxo & Creme e escuro de volta', async () => {
      await android.click('#settings-button');
      await android.wait(`document.getElementById('settings-dialog').open`);
      const options = await android.eval(`[...document.querySelectorAll('#theme option')].map(n => n.value)`);
      if (options.length !== 10) throw new Error('temas no Android: ' + options.length);
      await android.eval(`(() => { const s = document.getElementById('theme'); s.value = 'brand'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await android.click('#settings-dialog [data-close="settings-dialog"]');
      await android.shot('A07-android-tema-brand');
      await android.click('#settings-button');
      await android.eval(`(() => { const s = document.getElementById('theme'); s.value = 'dark'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await android.click('#settings-dialog [data-close="settings-dialog"]');
      return options.length + ' temas disponiveis tambem no APK';
    });

    await step('PC transmite tela e o Android recebe video ao vivo', async () => {
      await host.click('#stream-tab');
      await host.click('#start-stream');
      await host.waitForSelector('#source-dialog[open] #sources button', { timeout: 15000 });
      await host.locator('#sources button').first().click();
      await host.waitForSelector('#stream-grid .stream-tile.own', { timeout: 15000 });
      await android.click('#stream-tab');
      await android.wait(`!!document.querySelector('#stream-grid .stream-tile:not(.own) video')`, 25000);
      await android.wait(`(() => { const v = document.querySelector('#stream-grid .stream-tile:not(.own) video'); return !!(v && v.srcObject && v.videoWidth > 0); })()`, 25000);
      const info = await android.eval(`(() => { const v = document.querySelector('#stream-grid .stream-tile:not(.own) video'); return v.videoWidth + 'x' + v.videoHeight + ' tracks=' + v.srcObject.getTracks().map(t => t.kind).join('+'); })()`);
      await wait(800);
      await android.shot('A08-android-recebendo-transmissao');
      return 'video recebido no WebView do APK: ' + info;
    });

    await step('Android sai e PC continua na sala', async () => {
      await android.click('#disconnect');
      await host.waitForFunction(() => typeof room !== 'undefined' && room.members.size === 1, null, { timeout: 15000 });
      const state = await host.evaluate(() => room.state + ' · membros=' + room.members.size);
      return 'PC segue na sala: ' + state;
    });

    await step('sem erros de pagina no PC', async () => {
      if (hostLogs.length) throw new Error(hostLogs.slice(0, 3).join(' | '));
      return 'nenhum';
    });
  } finally {
    await hostApp.close().catch(() => {});
    try { android.ws.close(); } catch {}
    await wait(400);
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
  const passed = results.filter(r => r.pass).length;
  console.log('\nRESULTADO: ' + passed + '/' + results.length + ' passaram');
  console.log('CAPTURAS: ' + out);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
