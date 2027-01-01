/* Capturas "antes" (C1) usando o app 2.1.1 original extraido do EXE (copia temp com janela oculta).
   Mostra a tela inicial e dialogos que existiam antes das correcoes. */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron } = require('playwright');
const original = process.env.GLUP_ANTES_DIR;
if (!original) { console.error('Defina GLUP_ANTES_DIR com a pasta extraida do app 2.1.1'); process.exit(1); }
const out = path.join(__dirname, '..', 'relatorios', 'prints', 'antes');
fs.mkdirSync(out, { recursive: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'glup-antes-'));
  const app = await _electron.launch({ args: [original, '--user-data-dir=' + path.join(base, 'ud')], cwd: original, env: { ...process.env, GLUP_TEST: '1' } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await wait(1200);
  const size = async (width, height, zoom = 1) => {
    await app.evaluate(({ BrowserWindow }, { width, height, zoom }) => { const win = BrowserWindow.getAllWindows()[0]; win.setContentSize(width, height); win.webContents.setZoomFactor(zoom); }, { width, height, zoom });
    await page.waitForTimeout(400);
  };
  const shot = async name => {
    await page.waitForTimeout(300);
    const base64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(base64, 'base64'));
    console.log('SHOT ' + name);
  };
  try {
    for (const [w, h, z] of [[820, 600, 1], [820, 600, 1.25], [820, 600, 1.5], [1100, 720, 1], [1100, 720, 1.25], [1100, 720, 1.5], [1920, 1080, 1]]) {
      await size(w, h, z);
      await shot(`T01-inicial-${w}x${h}-z${Math.round(z * 100)}`);
    }
    await size(1100, 720, 1);
    for (const [button, dialog, label] of [['settings-button', 'settings-dialog', 'T18-config'], ['help-button', 'help-dialog', 'T17-ajuda'], ['profile-button', 'profile-dialog', 'T18-perfil']]) {
      await page.click('#' + button);
      await page.waitForSelector(`#${dialog}[open]`);
      await wait(300);
      await shot(`${label}-1100x720-z100`);
      await size(820, 600, 1.5);
      await shot(`${label}-820x600-z150`);
      await size(1100, 720, 1);
      await page.evaluate(id => { const d = document.getElementById(id); if (d?.open) d.close(); }, dialog);
    }
    console.log('PRINTS ANTES EM: ' + out);
  } catch (error) {
    console.error('FALHA', error);
    process.exitCode = 1;
  } finally {
    await app.close().catch(() => {});
  }
})();
