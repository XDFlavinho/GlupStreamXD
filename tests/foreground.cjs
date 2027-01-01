/* Teste em primeiro plano (janelas visiveis): valida as melhorias novas (temas, QR Code,
   respostas/reações/exportar, diagnostico) com duas instancias reais e salva capturas.
   Uso: node tests/foreground.cjs [--out=<pasta>] */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron } = require('playwright');
const root = path.join(__dirname, '..');
const outArg = process.argv.find(arg => arg.startsWith('--out='));
const out = outArg ? outArg.slice(6) : path.join(root, 'relatorios', 'prints', 'novos');
fs.mkdirSync(out, { recursive: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const results = [];
const ok = (name, detail = '') => { results.push({ name, pass: true }); console.log('PASS ' + name + (detail ? ' — ' + detail : '')); };
const fail = (name, error) => { results.push({ name, pass: false }); console.log('FAIL ' + name + ' — ' + (error && error.message || error)); };
async function step(name, fn) { try { const detail = await fn(); if (detail !== false) ok(name, detail || ''); } catch (error) { fail(name, error); } }

async function launch(name, base) {
  const userData = path.join(base, 'user-' + name);
  fs.mkdirSync(userData, { recursive: true });
  const logs = [];
  // Sem GLUP_TEST: janela real, visivel, primeiro plano.
  const env = { ...process.env }; delete env.GLUP_TEST; delete env.GLUP_TEST_DOWNLOAD;
  const app = await _electron.launch({ args: [root, '--user-data-dir=' + userData], cwd: root, env });
  const page = await app.firstWindow();
  page.on('pageerror', error => logs.push(`[${name}] PAGEERROR: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error' && !/AudioContext|audio device/.test(message.text())) logs.push(`[${name}] ${message.type()}: ${message.text()}`); });
  await page.waitForLoadState('domcontentloaded');
  return { app, page, name, logs };
}

async function shot(client, name) {
  await client.page.waitForTimeout(350);
  const base64 = await client.app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.focus();
    const image = await win.webContents.capturePage();
    return image.toPNG().toString('base64');
  });
  fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(base64, 'base64'));
  console.log('SHOT ' + name);
}
async function setWindow(client, width, height, mobile = false) {
  await client.app.evaluate(({ BrowserWindow }, { width, height }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setContentSize(width, height);
    win.center();
  }, { width, height });
  if (mobile) await client.page.evaluate(() => { document.documentElement.dataset.mobile = 'true'; });
  await client.page.waitForTimeout(350);
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'glup-fg-'));
  const host = await launch('host', base);
  const guest = await launch('guest', base);
  try {
    await step('abre as duas janelas visiveis com "Como funciona" na primeira vez', async () => {
      for (const client of [host, guest]) await client.page.waitForFunction(() => window.Glup?.app && document.getElementById('welcome-dialog')?.open, null, { timeout: 20000 });
      return 'duas janelas em primeiro plano';
    });

    await step('perfil opcional e criacao de sala com codigo curto', async () => {
      await host.page.fill('#welcome-name', 'Flavio (teste)');
      await host.page.click('#welcome-save');
      await guest.page.fill('#welcome-name', 'Convidado (teste)');
      await guest.page.click('#welcome-save');
      for (const client of [host, guest]) await client.page.waitForFunction(() => !document.getElementById('welcome-dialog').open);
      await host.page.click('#create');
      await host.page.waitForFunction(() => /^#\d{4}$/.test(document.getElementById('room-id').textContent.trim()), null, { timeout: 30000 });
      await setWindow(host, 1280, 800);
      await setWindow(guest, 1000, 700);
      return 'sala ' + (await host.page.textContent('#room-id')).trim();
    });
    const code = (await host.page.textContent('#room-id')).trim();

    await step('QR Code do convite abre dialogo e gera imagem local', async () => {
      await host.page.click('#copy-qr');
      await host.page.waitForSelector('#qr-dialog[open]', { timeout: 5000 });
      await wait(300);
      const qr = await host.page.evaluate(() => ({ w: document.getElementById('qr-image').naturalWidth, invite: document.getElementById('qr-invite-text').textContent }));
      if (!qr.w || !/^glupstreamxd:\/\/glup-\d{4}$/.test(qr.invite)) throw new Error('QR invalido: ' + JSON.stringify(qr));
      await shot(host, 'F01-qr-code-convite');
      await host.page.click('#qr-dialog .dialog-actions [data-close="qr-dialog"]');
      return `QR ${qr.w}px · ${qr.invite}`;
    });

    await step('seletor de temas mostra 10 opcoes e aplica Roxo & Creme', async () => {
      await host.page.click('#settings-button');
      await host.page.waitForSelector('#settings-dialog[open]');
      await host.page.selectOption('#theme', 'brand');
      await wait(200);
      await shot(host, 'F02-config-tema-brand');
      const total = await host.page.locator('#theme option').count();
      await host.page.click('#settings-dialog [data-close="settings-dialog"]');
      if (total !== 10) throw new Error('temas: ' + total);
      return total + ' temas';
    });

    await step('convidado entra, host aprova e conectam', async () => {
      await guest.page.fill('#room-input', code.replace('#', ''));
      await guest.page.click('#join');
      await host.page.waitForSelector('#join-request-dialog[open]', { timeout: 20000 });
      await shot(host, 'F03-pedido-de-entrada');
      await host.page.click('#join-request-accept');
      for (const client of [host, guest]) await client.page.waitForFunction(() => document.getElementById('status').dataset.state === 'connected', null, { timeout: 20000 });
      return 'conectados';
    });

    await step('chat: resposta com citacao e reacoes ao vivo', async () => {
      await guest.page.fill('#message', 'Alguem consegue ver minha tela?');
      await guest.page.press('#message', 'Enter');
      await host.page.waitForFunction(() => [...document.querySelectorAll('#messages .message p')].some(p => p.textContent === 'Alguem consegue ver minha tela?'), null, { timeout: 8000 });
      await host.page.locator('#messages .message', { hasText: 'Alguem consegue ver minha tela?' }).first().locator('.msg-action', { hasText: 'Responder' }).click();
      await host.page.waitForSelector('#reply-bar:not([hidden])');
      await host.page.fill('#message', 'Sim, consigo ver e ouvir. Pode transmitir!');
      await host.page.press('#message', 'Enter');
      await guest.page.waitForFunction(() => [...document.querySelectorAll('#messages .message')].some(m => m.querySelector('.reply-preview')?.textContent.includes('Alguem consegue ver')), null, { timeout: 8000 });
      await guest.page.locator('#messages .message', { hasText: 'Sim, consigo ver' }).first().locator('.msg-action', { hasText: 'Reagir' }).click();
      await guest.page.locator('#messages .message', { hasText: 'Sim, consigo ver' }).first().locator('.reaction-picker button', { hasText: '💜' }).click();
      await host.page.waitForFunction(() => [...document.querySelectorAll('#messages .message')].some(m => m.querySelector('.reaction-chip')?.textContent.startsWith('💜 1')), null, { timeout: 8000 });
      await guest.page.locator('#messages .message', { hasText: 'Sim, consigo ver' }).first().locator('.reaction-picker button', { hasText: '🎉' }).click().catch(() => {});
      await wait(300);
      await shot(host, 'F04-chat-resposta-e-reacao');
      await shot(guest, 'F05-chat-no-convidado');
      return 'resposta citada e reação 💜 visível nos dois';
    });

    await step('temas novos aplicam e podem ser fotografados', async () => {
      const themes = ['brand', 'light', 'cream', 'midnight', 'forest', 'ocean', 'sunset', 'rose', 'contrast'];
      for (const theme of themes) {
        await host.page.evaluate(t => { const s = document.getElementById('theme'); s.value = t; s.dispatchEvent(new Event('change', { bubbles: true })); }, theme);
        await wait(200);
        await shot(host, 'F06-tema-' + theme);
      }
      return themes.join(', ');
    });

    await step('exportar conversa e copiar diagnostico sem segredos', async () => {
      const data = await host.page.evaluate(() => ({ text: Glup.app.chat.exportText(), diag: Glup.app.stats.diagnosticsText() }));
      if (!data.text.includes('Alguem consegue ver minha tela?') || !data.text.includes('Sim, consigo ver')) throw new Error('exportacao sem mensagens');
      const secret = await host.page.evaluate(() => Glup.app.room?.sessionSecret || '');
      if (secret && (data.diag.includes(secret) || data.text.includes(secret))) throw new Error('segredo vazou');
      if (/sessionSecret/i.test(data.diag)) throw new Error('diagnostico cita sessao');
      return 'texto com ' + data.text.split('\r\n').length + ' linhas; diagnostico sem segredos';
    });

    await step('QR Code no layout de celular (390x844)', async () => {
      await setWindow(host, 390, 844, true);
      await host.page.click('#copy-qr');
      await host.page.waitForSelector('#qr-dialog[open]', { timeout: 5000 });
      await wait(300);
      await shot(host, 'F07-mobile-qr-code');
      await host.page.click('#qr-dialog .dialog-actions [data-close="qr-dialog"]');
      await host.page.evaluate(() => { delete document.documentElement.dataset.mobile; });
      return 'ok';
    });

    await step('sem erros de pagina nas duas janelas', async () => {
      const errors = [...host.logs, ...guest.logs];
      if (errors.length) throw new Error(errors.slice(0, 4).join(' | '));
      return 'nenhum';
    });
  } finally {
    await host.app.close().catch(() => {});
    await guest.app.close().catch(() => {});
    await wait(500);
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
  const passed = results.filter(r => r.pass).length;
  console.log('\nRESULTADO: ' + passed + '/' + results.length + ' passaram');
  console.log('CAPTURAS: ' + out);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
