/* Capturas "depois" (C1): telas T01-T18 em janelas/zooms variados + mobile simulado. Roda oculto (GLUP_TEST=1). */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { _electron } = require('playwright');
const root = path.join(__dirname, '..');
const outArg = process.argv.find(arg => arg.startsWith('--out='));
const out = outArg ? outArg.slice(6) : path.join(root, 'relatorios', 'prints', 'depois');
fs.mkdirSync(out, { recursive: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function launch(name, base) {
  const userData = path.join(base, 'user-' + name);
  fs.mkdirSync(userData, { recursive: true });
  const app = await _electron.launch({ args: [root, '--user-data-dir=' + userData], cwd: root, env: { ...process.env, GLUP_TEST: '1', GLUP_TEST_DOWNLOAD: path.join(base, 'dl-' + name) } });
  const page = await app.firstWindow();
  page.on('pageerror', error => console.log(`[${name}] PAGEERROR`, error.message));
  await page.waitForLoadState('domcontentloaded');
  return { app, page, name };
}
async function size(client, width, height, zoom = 1) {
  await client.app.evaluate(({ BrowserWindow }, { width, height, zoom }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setContentSize(width, height);
    win.webContents.setZoomFactor(zoom);
  }, { width, height, zoom });
  await client.page.waitForTimeout(400);
}
async function shot(client, name) {
  await client.page.waitForTimeout(300);
  // Com um <dialog> modal aberto no meio da sessao, capturePage() pode omitir a camada superior
  // (janela oculta redimensionada): nesse caso usa o screenshot da pagina (CDP), que inclui o dialogo.
  const hasDialog = await client.page.evaluate(() => !!document.querySelector('dialog[open]'));
  if (hasDialog) {
    await client.page.screenshot({ path: path.join(out, name + '.png') });
    console.log('SHOT ' + name);
    return;
  }
  // capturePage mostra exatamente o que a janela Electron renderiza (inclui zoom/DPI reais).
  const base64 = await client.app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const image = await win.webContents.capturePage();
    return image.toPNG().toString('base64');
  });
  fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(base64, 'base64'));
  console.log('SHOT ' + name);
}
async function mobileSize(client, width, height, mobile = true) {
  await client.app.evaluate(({ BrowserWindow }, { width, height, mobile }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.webContents.setZoomFactor(1);
    win.setContentSize(width, height);
    win.webContents.executeJavaScript(`document.documentElement.dataset.mobile = '${mobile}';`);
  }, { width, height, mobile });
  await client.page.waitForTimeout(450);
}
async function closeDialogs(page) { await page.evaluate(() => { for (const dialog of document.querySelectorAll('dialog[open]')) { try { dialog.close(); } catch {} } }); }

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'glup-prints-'));
  const host = await launch('host', base);
  const guest = await launch('guest', base);
  try {
    for (const client of [host, guest]) await client.page.waitForFunction(() => window.Glup?.app && document.getElementById('welcome-dialog')?.open, null, { timeout: 20000 });

    // ---- T08: Como funciona (primeira abertura) ----
    for (const [w, h, z] of [[820, 600, 1], [820, 600, 1.25], [820, 600, 1.5], [1100, 720, 1], [1920, 1080, 1]]) {
      await size(host, w, h, z);
      await shot(host, `T08-como-funciona-${w}x${h}-z${Math.round(z * 100)}`);
    }
    await size(host, 1100, 720, 1);
    await host.page.fill('#welcome-name', 'Flavio (host)');
    await host.page.click('#welcome-save');
    await guest.page.fill('#welcome-name', 'Bia (convidada)');
    await guest.page.click('#welcome-save');
    await host.page.waitForFunction(() => !document.getElementById('welcome-dialog').open);
    await guest.page.waitForFunction(() => !document.getElementById('welcome-dialog').open);

    // ---- T01-T07: tela inicial ----
    for (const [w, h, z] of [[820, 600, 1], [820, 600, 1.25], [820, 600, 1.5], [1100, 720, 1], [1100, 720, 1.25], [1100, 720, 1.5], [1920, 1080, 1]]) {
      await size(host, w, h, z);
      await shot(host, `T01-T07-inicial-${w}x${h}-z${Math.round(z * 100)}`);
    }

    // ---- Mobile: janela real 390x844 com data-mobile=true (como o WebView Android) ----
    const mobile = async (w, h) => mobileSize(guest, w, h, true);
    const unmobile = async () => mobileSize(guest, 1100, 720, false);
    await mobile(390, 844);
    await shot(guest, 'M01-inicial-390x844');
    await guest.page.evaluate(() => Glup.openWelcome());
    await guest.page.waitForTimeout(300);
    await shot(guest, 'M02-como-funciona-390x844');
    await guest.page.click('#welcome-save');
    await guest.page.waitForTimeout(200);
    await unmobile();

    // ---- F2: host cria, convidada entra e pede aprovacao ----
    await size(host, 1100, 720, 1);
    await host.page.click('#create');
    await host.page.waitForFunction(() => /^#\d{4}$/.test(document.getElementById('room-id').textContent.trim()), null, { timeout: 30000 });
    const code = (await host.page.textContent('#room-id')).trim();
    await guest.page.click('#stream-tab').catch(() => {});
    await guest.page.click('#chat-tab');
    await guest.page.fill('#room-input', code);
    await guest.page.click('#join');
    await guest.page.waitForFunction(() => !document.getElementById('pending-box').hidden, null, { timeout: 20000 });
    await host.page.waitForSelector('#join-request-dialog[open]', { timeout: 20000 });
    await size(host, 1100, 720, 1);
    await shot(host, 'T09-pedido-entrada-host-1100x720-z100');
    await size(host, 820, 600, 1);
    await shot(host, 'T09-pedido-entrada-host-820x600-z100');
    await size(guest, 820, 600, 1);
    await shot(guest, 'T10-convidada-aguardando-820x600-z100');
    await mobile(390, 844);
    await shot(guest, 'M03-aguardando-390x844');
    await unmobile();
    await size(host, 1100, 720, 1);
    await host.page.click('#join-request-accept');
    await guest.page.waitForFunction(() => document.getElementById('status').dataset.state === 'connected', null, { timeout: 20000 });
    await host.page.waitForFunction(() => document.getElementById('status').dataset.state === 'connected', null, { timeout: 20000 });

    // ---- chat + cartao de transferencia ----
    await guest.page.click('#chat-tab');
    await guest.page.fill('#message', 'Oi! Cheguei pelo código ' + code + ' 😄');
    await guest.page.press('#message', 'Enter');
    await wait(300);
    await host.page.fill('#message', 'Bem-vinda! Já pode transmitir a sua tela também.');
    await host.page.press('#message', 'Enter');
    await wait(300);
    const small = path.join(base, 'foto-do-evento.jpg'); fs.writeFileSync(small, crypto.randomBytes(2 * 1024 * 1024 + 17));
    await guest.page.click('#file-button');
    await guest.page.waitForSelector('#send-file-dialog[open]');
    await guest.page.setInputFiles('#send-file-input', small);
    await guest.page.waitForFunction(() => document.getElementById('send-file-info').textContent.includes('SHA-256'), null, { timeout: 10000 });
    await guest.page.click('#send-file-submit');
    await host.page.waitForSelector('#incoming-file-dialog[open]', { timeout: 15000 });
    await size(host, 1100, 720, 1);
    await shot(host, 'T16-convite-transferencia-1100x720-z100');
    await size(host, 820, 600, 1.25);
    await shot(host, 'T16-convite-transferencia-820x600-z125');
    await size(host, 1100, 720, 1);
    await host.page.click('#incoming-accept');
    await host.page.waitForFunction(() => [...document.querySelectorAll('#transfer-list .transfer-card.in')].some(c => c.classList.contains('ok')), null, { timeout: 30000 });
    await guest.page.waitForFunction(() => [...Glup.app.files.outgoing.values()].some(r => r.status === 'done'), null, { timeout: 30000 });

    for (const [w, h, z] of [[820, 600, 1], [820, 600, 1.25], [820, 600, 1.5], [1100, 720, 1], [1100, 720, 1.25], [1100, 720, 1.5], [1920, 1080, 1]]) {
      await size(host, w, h, z);
      await shot(host, `T11-chat-sala-${w}x${h}-z${Math.round(z * 100)}`);
    }
    await size(host, 1100, 720, 1);

    // ---- F3: transmissao dos dois lados ----
    await host.page.click('#stream-tab');
    await host.page.click('#start-stream');
    await host.page.waitForSelector('#source-dialog[open] #sources button', { timeout: 15000 });
    await host.page.locator('#sources button').first().click();
    await host.page.waitForSelector('#stream-grid .stream-tile.own', { timeout: 15000 });
    await guest.page.click('#stream-tab');
    await guest.page.click('#start-stream');
    await guest.page.waitForSelector('#source-dialog[open] #sources button', { timeout: 15000 });
    await guest.page.locator('#sources button').first().click();
    await guest.page.waitForSelector('#stream-grid .stream-tile.own', { timeout: 20000 });
    await host.page.waitForFunction(() => { const tiles = [...document.querySelectorAll('#stream-grid .stream-tile:not(.own) video')]; return tiles.length >= 1 && tiles.some(v => v.srcObject && v.videoWidth > 0); }, null, { timeout: 25000 });
    await wait(800);
    for (const [w, h, z] of [[820, 600, 1], [820, 600, 1.25], [820, 600, 1.5], [1100, 720, 1], [1100, 720, 1.25], [1100, 720, 1.5], [1920, 1080, 1]]) {
      await size(host, w, h, z);
      await host.page.evaluate(() => { document.getElementById('stream-panel').scrollTop = 0; });
      await shot(host, `T12-transmissao-controles-${w}x${h}-z${Math.round(z * 100)}`);
      await host.page.evaluate(() => { document.getElementById('stream-grid').scrollIntoView({ block: 'start' }); });
      await shot(host, `T13-transmissao-grade-${w}x${h}-z${Math.round(z * 100)}`);
    }
    await size(host, 1100, 720, 1);
    await host.page.locator('#stream-grid .stream-tile.own .tile-focus').click();
    await wait(300);
    await shot(host, 'T14-transmissao-foco-1100x720-z100');
    await host.page.locator('#stream-grid .stream-tile.focused .tile-focus').click();
    await wait(200);

    // ---- F1: dialogo de audio por aplicativo (lista apps quando suportado; aviso honesto se nao) ----
    await host.page.evaluate(() => { document.getElementById('stream-panel').scrollTop = 0; });
    await host.page.click('#app-audio-button');
    await host.page.waitForSelector('#audio-dialog[open]');
    await host.page.waitForFunction(() => {
      const note = document.getElementById('audio-unsupported'); const apps = document.getElementById('audio-apps');
      if (!note || !apps) return false;
      if (note.hidden === false) return true;
      return apps.hidden === false && (document.querySelectorAll('#audio-apps .audio-app-row').length > 0 || apps.querySelector('.dialog-description'));
    }, null, { timeout: 8000 });
    await wait(500);
    await shot(host, 'T15-audio-aplicativo-1100x720-z100');
    await size(host, 820, 600, 1.25);
    await shot(host, 'T15-audio-aplicativo-820x600-z125');
    await size(host, 1100, 720, 1);
    await host.page.click('#audio-dialog [data-close="audio-dialog"]');

    // ---- F4: dialogo de envio ----
    await host.page.click('#chat-tab');
    await host.page.click('#file-button');
    await host.page.waitForSelector('#send-file-dialog[open]');
    await host.page.setInputFiles('#send-file-input', small);
    await host.page.waitForFunction(() => document.getElementById('send-file-info').textContent.includes('SHA-256'), null, { timeout: 10000 });
    await shot(host, 'T16-enviar-arquivo-1100x720-z100');
    await size(host, 820, 600, 1.5);
    await shot(host, 'T16-enviar-arquivo-820x600-z150');
    await host.page.click('#send-file-dialog [data-close="send-file-dialog"]');
    await size(host, 1100, 720, 1);

    // ---- dialogs various ----
    const dialogShots = [['people-button', 'people-dialog', 'T18-participantes'], ['stats-button', 'stats-dialog', 'T18-estatisticas'], ['settings-button', 'settings-dialog', 'T18-config'], ['help-button', 'help-dialog', 'T17-ajuda']];
    for (const [button, dialog, label] of dialogShots) {
      await host.page.click('#' + button);
      await host.page.waitForSelector(`#${dialog}[open]`);
      await wait(300);
      await shot(host, `${label}-1100x720-z100`);
      await size(host, 820, 600, 1.5);
      await shot(host, `${label}-820x600-z150`);
      await size(host, 1100, 720, 1);
      await closeDialogs(host.page);
    }
    await host.page.click('#profile-button');
    await host.page.waitForSelector('#profile-dialog[open]');
    await shot(host, 'T18-perfil-1100x720-z100');
    await closeDialogs(host.page);

    // ---- mobile em sala ----
    await size(guest, 1100, 720, 1);
    await mobile(390, 844);
    await guest.page.evaluate(() => document.getElementById('chat-tab').click());
    await wait(300);
    await shot(guest, 'M04-chat-390x844');
    await guest.page.evaluate(() => document.getElementById('stream-tab').click());
    await wait(300);
    await shot(guest, 'M05-transmissao-390x844');
    await guest.page.evaluate(() => { document.getElementById('stream-grid')?.scrollIntoView({ block: 'start' }); });
    await shot(guest, 'M06-transmissao-grade-390x844');
    await guest.page.click('#app-audio-button').catch(() => {});
    await wait(300);
    if (await guest.page.evaluate(() => document.getElementById('audio-dialog').open)) { await shot(guest, 'M07-audio-390x844'); await closeDialogs(guest.page); }
    await mobile(844, 390);
    await guest.page.evaluate(() => document.getElementById('chat-tab').click());
    await wait(300);
    await shot(guest, 'M08-paisagem-844x390');
    await mobile(390, 500);
    await shot(guest, 'M09-teclado-390x500');
    await unmobile();

    console.log('PRINTS EM: ' + out);
  } catch (error) {
    console.error('FALHA', error);
    process.exitCode = 1;
  } finally {
    await host.app.close().catch(() => {});
    await guest.app.close().catch(() => {});
  }
})();
