/* Fumaca do pacote buildado: abre o EXE do win-unpacked oculto (GLUP_TEST=1), confere tela inicial e recursos extras. */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { _electron } = require('playwright');
const root = path.join(__dirname, '..');
const exe = process.env.GLUP_EXE || path.join(root, 'dist', 'win-unpacked', 'GlupStreamXD.exe');
(async () => {
  assert.ok(fs.existsSync(exe), 'EXE do pacote existe');
  const res = path.join(path.dirname(exe), 'resources');
  for (const extra of ['audio-helper.exe', 'GlupStreamXD-Android.apk', 'app.asar']) assert.ok(fs.existsSync(path.join(res, extra)), extra + ' presente em resources');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'glup-pkg-'));
  const app = await _electron.launch({ executablePath: exe, args: ['--user-data-dir=' + userData], env: { ...process.env, GLUP_TEST: '1', GLUP_TEST_DOWNLOAD: path.join(userData, 'downloads') } });
  const page = await app.firstWindow();
  const logs = [];
  page.on('console', m => { if (m.type() === 'error') logs.push(m.text()); });
  page.on('pageerror', e => logs.push('PAGEERROR: ' + e.message));
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => ({
    title: document.title,
    welcomeOpen: document.getElementById('welcome-dialog')?.open,
    version: document.querySelector('.version')?.textContent,
    hasBigFiles: typeof Glup?.BigFiles,
    hasApp: !!window.Glup?.app,
    audioLabel: document.getElementById('app-audio-label')?.textContent,
    bg: getComputedStyle(document.documentElement).getPropertyValue('--purple').trim(),
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  }));
  console.log(JSON.stringify(info, null, 2));
  assert.equal(info.welcomeOpen, true);
  assert.ok(['function', 'object'].includes(info.hasBigFiles));
  assert.equal(info.bg.toLowerCase(), '#441c5a');
  assert.equal(info.accent.toLowerCase(), '#fbe3c1');
  assert.deepEqual(logs, []);
  await app.close();
  fs.rmSync(userData, { recursive: true, force: true });
  console.log('PASS pacote buildado abre oculto, mostra Como funciona e traz helper/APK');
})().catch(e => { console.error(e); process.exit(1); });
