/* Fumaca de carregamento: abre o Electron oculto, coleta erros e imprime o estado da tela inicial. */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron } = require('playwright');
const root = path.join(__dirname, '..');
(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'glup-smoke-'));
  const app = await _electron.launch({ args: [root, '--user-data-dir=' + userData], cwd: root, env: { ...process.env, GLUP_TEST: '1' } });
  const page = await app.firstWindow();
  const logs = [];
  page.on('console', message => logs.push(message.type() + ': ' + message.text()));
  page.on('pageerror', error => logs.push('PAGEERROR: ' + error.message));
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => ({
    title: document.title,
    welcomeOpen: document.getElementById('welcome-dialog')?.open,
    version: document.querySelector('.version')?.textContent,
    hasBigFiles: typeof Glup?.BigFiles,
    hasApp: !!window.Glup?.app,
    error: document.getElementById('error')?.hidden ? null : document.getElementById('error-text')?.textContent,
    audioLabel: document.getElementById('app-audio-label')?.textContent
  }));
  console.log(JSON.stringify(info, null, 2));
  console.log(logs.join('\n'));
  await page.screenshot({ path: path.join(os.tmpdir(), 'glup-smoke.png') });
  await app.close();
  fs.rmSync(userData, { recursive: true, force: true });
})().catch(error => { console.error(error); process.exit(1); });
