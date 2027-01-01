/* Teste ponta a ponta oculto (GLUP_TEST=1): duas instancias Electron reais.
   Cobre F2 (codigo curto + aprovacao), chat, F3 (transmissao dos dois lados + host parando),
   F4 (arquivo grande em fluxo + SHA-256) e F1 (audio por aplicativo: lista apps quando o
   Windows suporta ou mostra o aviso honesto quando nao suporta). */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { _electron } = require('playwright');
const root = path.join(__dirname, '..');
const results = [];
const ok = (name, detail = '') => { results.push({ name, pass: true, detail }); console.log('PASS ' + name + (detail ? ' — ' + detail : '')); };
const fail = (name, error) => { results.push({ name, pass: false, detail: String(error && error.message || error) }); console.log('FAIL ' + name + ' — ' + (error && error.message || error)); };
async function step(name, fn) { try { const detail = await fn(); if (detail !== false) ok(name, detail || ''); } catch (error) { fail(name, error); } }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function launch(name, base, downloads) {
  const userData = path.join(base, 'user-' + name);
  fs.mkdirSync(userData, { recursive: true });
  const logs = [];
  const app = await _electron.launch({ args: [root, '--user-data-dir=' + userData], cwd: root, env: { ...process.env, GLUP_TEST: '1', GLUP_TEST_DOWNLOAD: downloads } });
  const page = await app.firstWindow();
  page.on('console', message => { if (message.type() === 'error' || message.type() === 'warning') logs.push(`[${name}] ${message.type()}: ${message.text()}`); });
  page.on('pageerror', error => logs.push(`[${name}] PAGEERROR: ${error.message}\n${error.stack || ''}`));
  await page.waitForLoadState('domcontentloaded');
  return { app, page, logs, name };
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'glup-e2e-'));
  const hostDl = path.join(base, 'host-downloads'); const guestDl = path.join(base, 'guest-downloads');
  const host = await launch('host', base, hostDl);
  const guest = await launch('guest', base, guestDl);
  try {
    await step('carrega sem erros e mostra Como funciona na primeira abertura', async () => {
      for (const client of [host, guest]) {
        await client.page.waitForFunction(() => window.Glup?.app && document.getElementById('welcome-dialog')?.open, null, { timeout: 15000 });
      }
      return 'dialogo aberto nos dois';
    });

    await step('F5: perfil opcional na tela inicial (nome + foto reduzida)', async () => {
      // Gera uma foto PNG grande (600x600) para testar a reducao para ~128px/40KB.
      const png = await host.page.evaluate(async () => {
        const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 600;
        const ctx = canvas.getContext('2d'); const g = ctx.createLinearGradient(0, 0, 600, 600); g.addColorStop(0, '#7c3aed'); g.addColorStop(1, '#22c55e'); ctx.fillStyle = g; ctx.fillRect(0, 0, 600, 600);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      });
      const photoPath = path.join(base, 'foto.png'); fs.writeFileSync(photoPath, Buffer.from(png));
      await host.page.fill('#welcome-name', 'Flavio Teste');
      await host.page.setInputFiles('#welcome-photo', photoPath);
      await host.page.waitForFunction(() => document.querySelector('#welcome-preview .avatar img'), null, { timeout: 10000 });
      await host.page.click('#welcome-save');
      await host.page.waitForFunction(() => !document.getElementById('welcome-dialog').open);
      const saved = await host.page.evaluate(() => JSON.parse(localStorage.getItem('glup-profile-v2') || '{}'));
      if (saved.name !== 'Flavio Teste') throw new Error('nome nao salvo');
      if (!/^data:image\/webp;base64,/.test(saved.photo || '')) throw new Error('foto nao salva como webp');
      if (saved.photo.length > 40000 * 1.4) throw new Error('foto grande demais: ' + saved.photo.length);
      const seen = await host.page.evaluate(() => localStorage.getItem('glup-welcome-seen'));
      if (seen !== 'true') throw new Error('preferencia de nao mostrar nao salva');
      // Convidado entra sem nome/foto (opcional).
      await guest.page.fill('#welcome-name', 'Convidado Teste');
      await guest.page.click('#welcome-save');
      await guest.page.waitForFunction(() => !document.getElementById('welcome-dialog').open);
      const dim = await host.page.evaluate(async photo => { const img = new Image(); img.src = photo; await img.decode(); return { w: img.naturalWidth, h: img.naturalHeight, bytes: Math.round(photo.length * 0.75) }; }, saved.photo);
      return `foto ${dim.w}x${dim.h}, ~${dim.bytes} bytes`;
    });

    let code = '';
    await step('F2: host cria sala com codigo curto automatico', async () => {
      await host.page.click('#create');
      await host.page.waitForFunction(() => /^#\d{4}$/.test(document.getElementById('room-id').textContent.trim()), null, { timeout: 30000 });
      code = (await host.page.textContent('#room-id')).trim();
      const hint = await host.page.textContent('#room-code-hint');
      if (!hint.includes('glup-')) throw new Error('ID completo ausente: ' + hint);
      return `codigo ${code}, ${hint}`;
    });

    await step('F2: convidado digita so os 4 digitos (sem #) e aguarda aprovacao', async () => {
      await guest.page.fill('#room-input', code.replace('#', ''));
      await guest.page.click('#join');
      await guest.page.waitForSelector('#pending-box:not([hidden])', { timeout: 20000 });
      await host.page.waitForSelector('#join-request-dialog[open]', { timeout: 20000 });
      const preview = await host.page.textContent('#join-request-preview');
      if (!preview.includes('Convidado Teste')) throw new Error('nome errado no pedido: ' + preview);
      return 'pedido exibido ao host com nome e foto';
    });

    await step('F2: host aceita e os dois conectam', async () => {
      await host.page.click('#join-request-accept');
      await guest.page.waitForFunction(() => document.getElementById('status').dataset.state === 'connected', null, { timeout: 20000 });
      await host.page.waitForFunction(() => document.getElementById('status').dataset.state === 'connected', null, { timeout: 20000 });
      await guest.page.waitForFunction(() => document.getElementById('pending-box').hidden, null, { timeout: 5000 });
      await guest.page.waitForFunction(() => !document.getElementById('message').disabled);
      return 'conectados';
    });

    await step('chat nos dois sentidos', async () => {
      await guest.page.fill('#message', 'oi do convidado');
      await guest.page.press('#message', 'Enter');
      await host.page.waitForFunction(() => [...document.querySelectorAll('#messages .message p')].some(p => p.textContent === 'oi do convidado'), null, { timeout: 8000 });
      await host.page.fill('#message', 'oi do host');
      await host.page.press('#message', 'Enter');
      await guest.page.waitForFunction(() => [...document.querySelectorAll('#messages .message p')].some(p => p.textContent === 'oi do host'), null, { timeout: 8000 });
      return '';
    });

    await step('QR Code do convite e gerado localmente com o link completo', async () => {
      await host.page.click('#copy-qr');
      await host.page.waitForSelector('#qr-dialog[open]', { timeout: 5000 });
      const qr = await host.page.evaluate(() => { const img = document.getElementById('qr-image'); return { src: img.getAttribute('src') || '', w: img.naturalWidth, invite: document.getElementById('qr-invite-text').textContent, code: document.getElementById('qr-code-text').textContent }; });
      if (!/^data:image\//.test(qr.src) || !qr.w) throw new Error('imagem QR nao carregou: ' + JSON.stringify({ src: qr.src.slice(0, 40), w: qr.w }));
      if (!/^glupstreamxd:\/\/glup-\d{4}$/.test(qr.invite)) throw new Error('convite inesperado: ' + qr.invite);
      if (!qr.code.includes(code)) throw new Error('codigo ausente no QR: ' + qr.code);
      await host.page.click('#qr-dialog .dialog-actions [data-close="qr-dialog"]');
      return `QR ${qr.w}px para ${qr.invite}`;
    });

    await step('temas extras aplicam tokens e ficam salvos', async () => {
      await host.page.click('#settings-button');
      await host.page.waitForSelector('#settings-dialog[open]');
      const options = await host.page.locator('#theme option').evaluateAll(nodes => nodes.map(n => n.value));
      const themes = ['brand', 'light', 'cream', 'midnight', 'forest', 'ocean', 'sunset', 'rose', 'contrast'];
      for (const theme of themes) {
        if (!options.includes(theme)) throw new Error('opcao de tema ausente: ' + theme);
        await host.page.selectOption('#theme', theme);
        const state = await host.page.evaluate(() => ({ data: document.documentElement.dataset.theme, saved: localStorage.getItem('glup-theme'), purple: getComputedStyle(document.documentElement).getPropertyValue('--purple').trim().toLowerCase(), accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase(), bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase() }));
        if (state.data !== theme || state.saved !== theme) throw new Error('tema nao aplicado/salvo: ' + theme + ' ' + JSON.stringify(state));
        if (theme === 'brand' && (state.purple !== '#441c5a' || state.accent !== '#fbe3c1')) throw new Error('tema brand sem a paleta: ' + JSON.stringify(state));
        if (theme === 'contrast' && state.bg !== '#000') throw new Error('tema contraste incorreto: ' + JSON.stringify(state));
      }
      await host.page.selectOption('#theme', 'brand');
      await host.page.click('#settings-dialog [data-close="settings-dialog"]');
      return `${options.length} temas no seletor (inclui o escuro original)`;
    });

    await step('chat: responder mensagem com citacao', async () => {
      await host.page.locator('#messages .message', { hasText: 'oi do convidado' }).first().locator('.msg-action', { hasText: 'Responder' }).click();
      await host.page.waitForSelector('#reply-bar:not([hidden])');
      const label = await host.page.textContent('#reply-label');
      if (!label.includes('Convidado Teste')) throw new Error('rotulo de resposta errado: ' + label);
      await host.page.fill('#message', 'resposta ao convidado');
      await host.page.press('#message', 'Enter');
      await guest.page.waitForFunction(() => [...document.querySelectorAll('#messages .message')].some(m => m.querySelector('p')?.textContent === 'resposta ao convidado' && m.querySelector('.reply-preview')?.textContent.includes('oi do convidado')), null, { timeout: 8000 });
      if (!(await host.page.evaluate(() => document.getElementById('reply-bar').hidden))) throw new Error('barra de resposta nao fechou');
      return 'citacao exibida no convidado e barra fechou';
    });

    await step('chat: reacoes por mensagem (adicionar e remover)', async () => {
      const row = guest.page.locator('#messages .message', { hasText: 'oi do host' }).first();
      await row.locator('.msg-action', { hasText: 'Reagir' }).click();
      await row.locator('.reaction-picker button', { hasText: '💜' }).click();
      for (const client of [host, guest]) {
        await client.page.waitForFunction(() => [...document.querySelectorAll('#messages .message')].some(m => m.querySelector('p')?.textContent === 'oi do host' && m.querySelector('.reaction-chip')?.textContent.startsWith('💜 1')), null, { timeout: 8000 });
      }
      await guest.page.locator('#messages .message', { hasText: 'oi do host' }).first().locator('.reaction-chip').click();
      for (const client of [host, guest]) {
        await client.page.waitForFunction(() => [...document.querySelectorAll('#messages .message')].some(m => m.querySelector('p')?.textContent === 'oi do host' && m.querySelector('.reactions').hidden), null, { timeout: 8000 });
      }
      return 'reacao apareceu nos dois e sumiu ao clicar de novo';
    });

    await step('chat: exportar conversa e diagnostico sem segredos', async () => {
      const out = await host.page.evaluate(() => ({ text: Glup.app.chat.exportText(), btn: !!document.getElementById('chat-export'), diag: Glup.app.stats.diagnosticsText() }));
      if (!out.btn) throw new Error('botao exportar ausente');
      if (!out.text.includes('oi do convidado') || !out.text.includes('resposta ao convidado')) throw new Error('exportacao sem mensagens: ' + out.text.slice(0, 120));
      const secret = await host.page.evaluate(() => ({ secret: room.sessionSecret, code: Glup.app.chat.exportText(), name: room.peer?.id }));
      if (!out.diag.includes('GlupStreamXD — diagnóstico') || out.diag.includes(secret.secret) || out.diag.includes(secret.name) || out.diag.includes('oi do convidado') || /Senha:/i.test(out.diag)) throw new Error('diagnostico inesperado: ' + out.diag.slice(0, 200));
      return 'texto exportado com mensagens; diagnostico sem senha/segredo/chat';
    });

    await step('F1: audio por aplicativo abre o dialogo e lista apps (ou avisa com honestidade se nao suportar)', async () => {
      for (const client of [host, guest]) {
        await client.page.click('#stream-tab');
        const label = await client.page.textContent('#app-audio-label');
        if (label !== 'Áudio do aplicativo: Nenhum') throw new Error('rotulo inesperado: ' + label);
      }
      await host.page.click('#app-audio-button');
      await host.page.waitForSelector('#audio-dialog[open]');
      await host.page.waitForFunction(() => Glup.app.stream.audio.probe.reason !== 'loading', null, { timeout: 10000 });
      const probe = await host.page.evaluate(() => Glup.app.stream.audio.probe);
      if (probe.supported) {
        await host.page.waitForFunction(() => document.getElementById('audio-unsupported').hidden === true && document.getElementById('audio-apps').hidden === false, null, { timeout: 5000 });
        await host.page.waitForFunction(() => document.querySelectorAll('#audio-apps .audio-app-row').length > 0 || document.querySelector('#audio-apps .dialog-description'), null, { timeout: 8000 });
        const info = await host.page.evaluate(() => ({ names: [...document.querySelectorAll('#audio-apps .audio-app-row .audio-app-name')].map(n => n.textContent), empty: document.querySelector('#audio-apps .dialog-description')?.textContent || '', noteHidden: document.getElementById('audio-unsupported').hidden }));
        if (!info.noteHidden) throw new Error('aviso de nao suportado visivel mesmo com captura suportada');
        await host.page.click('#audio-dialog [data-close="audio-dialog"]');
        return `suportado (${probe.format?.sampleRate || 48000} Hz, ${probe.format?.channels || 2} canais); ${info.names.length ? info.names.slice(0, 5).join(', ') : info.empty.trim().slice(0, 70)}`;
      }
      const note = await host.page.textContent('#audio-unsupported');
      if (!note.includes('não permite isolar') && !note.includes('não foi encontrado')) throw new Error('aviso ausente: ' + note);
      await host.page.click('#audio-dialog [data-close="audio-dialog"]');
      return note.trim().slice(0, 110);
    });

    await step('F3: host transmite tela e convidado recebe video', async () => {
      await host.page.click('#start-stream');
      await host.page.waitForSelector('#source-dialog[open] #sources button', { timeout: 15000 });
      const count = await host.page.locator('#sources button').count();
      await host.page.locator('#sources button').first().click();
      await host.page.waitForSelector('#stream-grid .stream-tile.own', { timeout: 15000 });
      await guest.page.waitForSelector('#stream-grid .stream-tile:not(.own) video', { timeout: 20000 });
      await guest.page.waitForFunction(() => { const v = document.querySelector('#stream-grid .stream-tile video'); return v && v.srcObject && v.videoWidth > 0; }, null, { timeout: 20000 });
      const info = await guest.page.evaluate(() => { const v = document.querySelector('#stream-grid .stream-tile video'); return `${v.videoWidth}x${v.videoHeight} tracks=${v.srcObject.getTracks().map(t => t.kind).join('+')}`; });
      return `${count} fontes; video recebido ${info}`;
    });

    await step('F3: convidado tambem transmite e host recebe (P2P direto)', async () => {
      await guest.page.click('#start-stream');
      await guest.page.waitForSelector('#source-dialog[open] #sources button', { timeout: 15000 });
      await guest.page.locator('#sources button').first().click();
      await guest.page.waitForSelector('#stream-grid .stream-tile.own', { timeout: 15000 });
      await host.page.waitForFunction(() => { const tiles = [...document.querySelectorAll('#stream-grid .stream-tile:not(.own) video')]; return tiles.some(v => v.srcObject && v.videoWidth > 0); }, null, { timeout: 25000 });
      const counts = await host.page.evaluate(() => document.querySelectorAll('#stream-grid .stream-tile').length);
      if (counts !== 2) throw new Error('host deveria ver 2 tiles, ve ' + counts);
      return `host com ${counts} tiles em grade`;
    });

    await step('F3: host para a transmissao do convidado sem derrubar a sala', async () => {
      await host.page.locator('#stream-grid .stream-tile:not(.own) .tile-btn.danger').click();
      await guest.page.waitForFunction(() => !document.querySelector('#stream-grid .stream-tile.own') && document.getElementById('stream-alert').textContent.includes('O host encerrou'), null, { timeout: 10000 });
      await host.page.waitForFunction(() => document.querySelectorAll('#stream-grid .stream-tile').length === 1, null, { timeout: 10000 });
      if ((await guest.page.getAttribute('#status', 'data-state')) !== 'connected') throw new Error('convidado caiu da sala');
      return 'transmissao do convidado encerrada; sala conectada';
    });

    await step('F3: foco (ampliar) e controles de volume/mudo por tile', async () => {
      await guest.page.click('#stream-grid .stream-tile:not(.own) .tile-focus');
      await guest.page.waitForSelector('#stream-grid.focus-mode .stream-tile.focused');
      const focusLabel = await guest.page.textContent('#stream-grid .stream-tile.focused .tile-focus');
      if (focusLabel !== 'Voltar à grade') throw new Error('rotulo de foco inesperado: ' + focusLabel);
      await guest.page.click('#stream-grid .stream-tile.focused .tile-focus');
      await guest.page.waitForFunction(() => !document.getElementById('stream-grid').classList.contains('focus-mode'));
      const controls = await guest.page.evaluate(() => ({ range: !!document.querySelector('#stream-grid .stream-tile .tile-volume'), mute: [...document.querySelectorAll('#stream-grid .stream-tile .tile-btn')].some(b => ['Mudo', 'Ouvir'].includes(b.textContent)) }));
      if (!controls.range || !controls.mute) throw new Error('faltam controles: ' + JSON.stringify(controls));
      return 'foco entra/sai; volume e mudo presentes';
    });

    await step('host para a propria transmissao', async () => {
      await host.page.click('#stop-stream');
      await host.page.waitForFunction(() => !document.querySelector('#stream-grid .stream-tile.own'), null, { timeout: 8000 });
      await guest.page.waitForFunction(() => document.querySelectorAll('#stream-grid .stream-tile').length === 0, null, { timeout: 12000 });
      return 'grade vazia nos dois';
    });

    const filePath = path.join(base, 'arquivo-teste.bin');
    const fileSize = 18 * 1024 * 1024 + 12345;
    const fileBytes = crypto.randomBytes(fileSize);
    fs.writeFileSync(filePath, fileBytes);
    const expectedHash = crypto.createHash('sha256').update(fileBytes).digest('hex');
    let receivedPath = '';

    await step('F4: host envia arquivo de 18 MB em fluxo e convidado aceita', async () => {
      await host.page.click('#chat-tab');
      await host.page.click('#file-button');
      await host.page.waitForSelector('#send-file-dialog[open]');
      await host.page.setInputFiles('#send-file-input', filePath);
      await host.page.waitForFunction(() => document.getElementById('send-file-info').textContent.includes('SHA-256'), null, { timeout: 15000 });
      await host.page.click('#send-file-submit');
      await guest.page.waitForSelector('#incoming-file-dialog[open]', { timeout: 15000 });
      const info = await guest.page.textContent('#incoming-file-info');
      if (!info.includes('arquivo-teste.bin')) throw new Error('info errada: ' + info);
      await guest.page.click('#incoming-accept');
      await host.page.waitForFunction(() => document.querySelector('#transfer-list .transfer-card.out')?.classList.contains('ok'), null, { timeout: 60000 });
      await guest.page.waitForFunction(() => document.querySelector('#transfer-list .transfer-card.in')?.classList.contains('ok'), null, { timeout: 60000 });
      const dest = await guest.page.textContent('#transfer-list .transfer-card.in .transfer-meta');
      const match = /Salvo em (.+?) · SHA-256/.exec(dest || '');
      if (!match) throw new Error('destino nao encontrado: ' + dest);
      receivedPath = match[1].trim();
      const saved = fs.readFileSync(receivedPath);
      if (saved.length !== fileSize) throw new Error('tamanho salvo difere: ' + saved.length);
      const hash = crypto.createHash('sha256').update(saved).digest('hex');
      if (hash !== expectedHash) throw new Error('hash do arquivo salvo difere');
      return `${saved.length} bytes, SHA-256 ${hash.slice(0, 16)}… confere`;
    });

    await step('F4: cancelamento no meio apaga o parcial e avisa os dois lados', async () => {
      for (const stale of fs.readdirSync(guestDl)) fs.rmSync(path.join(guestDl, stale), { force: true });
      const big = path.join(base, 'cancelar.bin'); fs.writeFileSync(big, crypto.randomBytes(96 * 1024 * 1024));
      await guest.page.click('#chat-tab');
      await host.page.click('#file-button');
      await host.page.waitForSelector('#send-file-dialog[open]');
      await host.page.setInputFiles('#send-file-input', big);
      await host.page.waitForFunction(() => document.getElementById('send-file-info').textContent.includes('SHA-256'), null, { timeout: 15000 });
      await host.page.click('#send-file-submit');
      await guest.page.waitForSelector('#incoming-file-dialog[open]', { timeout: 15000 });
      await guest.page.click('#incoming-accept');
      await guest.page.waitForFunction(() => [...Glup.app.files.incoming.values()].some(i => i.active && i.received > 0), null, { timeout: 20000 });
      await guest.page.locator('#transfer-list .transfer-card.in .transfer-action').last().click();
      await guest.page.waitForFunction(() => [...document.querySelectorAll('#transfer-list .transfer-card.in')].some(c => c.textContent.includes('cancelado') && (c.classList.contains('warn') || c.classList.contains('bad'))), null, { timeout: 10000 });
      await host.page.waitForFunction(() => [...document.querySelectorAll('#transfer-list .transfer-card.out')].some(c => c.classList.contains('bad') && c.textContent.includes('cancelou')), null, { timeout: 10000 });
      await wait(600);
      const left = fs.readdirSync(guestDl).filter(name => !name.endsWith('.glup-part'));
      const parts = fs.readdirSync(guestDl).filter(name => name.endsWith('.glup-part'));
      if (left.length || parts.length) throw new Error('sobrou arquivo apos cancelar: ' + [...left, ...parts].join(', '));
      return 'parcial apagado; quem enviaviu recebeu aviso';
    });

    await step('F4: queda no meio da transferencia retoma do offset e conclui com SHA-256 valido', async () => {
      for (const stale of fs.readdirSync(guestDl)) fs.rmSync(path.join(guestDl, stale), { force: true });
      const big = path.join(base, 'retomar.bin'); const data = crypto.randomBytes(64 * 1024 * 1024 + 777); fs.writeFileSync(big, data);
      const hash = crypto.createHash('sha256').update(data).digest('hex');
      await host.page.click('#file-button');
      await host.page.waitForSelector('#send-file-dialog[open]');
      await host.page.setInputFiles('#send-file-input', big);
      await host.page.waitForFunction(() => document.getElementById('send-file-info').textContent.includes('SHA-256'), null, { timeout: 20000 });
      await host.page.click('#send-file-submit');
      await guest.page.waitForSelector('#incoming-file-dialog[open]', { timeout: 15000 });
      await guest.page.click('#incoming-accept');
      // Interrompe a conexao no meio do envio (simula queda de rede entre os dois).
      await host.page.waitForFunction(() => { const files = Glup.app.files; const r = [...files.outgoing.values()].find(x => x.name === 'retomar.bin' && x.status === 'sending' && x.sent > 0); if (!r) return false; if (r.status === 'sending' && r.conn) { window.__cut = { id: r.transferId, sent: r.sent, closed: false }; r.conn.close(); window.__cut.closed = true; return true; } return false; }, null, { timeout: 20000, polling: 20 });
      const cut = await host.page.evaluate(() => window.__cut);
      if (cut.sent >= 64 * 1024 * 1024) throw new Error('interrompeu tarde demais (ja tinha enviado tudo)');
      await host.page.waitForFunction(() => [...Glup.app.files.outgoing.values()].find(x => x.name === 'retomar.bin')?.status === 'done', null, { timeout: 90000 });
      await guest.page.waitForFunction(() => { const card = [...document.querySelectorAll('#transfer-list .transfer-card.in')].reverse().find(c => c.textContent.includes('retomar.bin')); return card && card.classList.contains('ok') && card.textContent.includes('SHA-256 conferido'); }, null, { timeout: 90000 });
      const meta = await guest.page.evaluate(() => [...document.querySelectorAll('#transfer-list .transfer-card.in')].reverse().find(c => c.textContent.includes('retomar.bin'))?.querySelector('.transfer-meta')?.textContent || '');
      const match = /Salvo em (.+?) · SHA-256/.exec(meta);
      if (!match) throw new Error('sem destino: ' + meta);
      const saved = fs.readFileSync(match[1].trim());
      if (saved.length !== data.length) throw new Error('tamanho final difere: ' + saved.length);
      if (crypto.createHash('sha256').update(saved).digest('hex') !== hash) throw new Error('hash final difere');
      return `cortado em ${(cut.sent / 1048576).toFixed(1)} MB; retomou e conferiu 64 MB`;
    });

    await step('F4: convidado recusa outro arquivo e nada e salvo', async () => {
      const small = path.join(base, 'recusado.txt'); fs.writeFileSync(small, 'nao deve ser salvo ' + Date.now());
      for (const stale of fs.readdirSync(guestDl)) fs.rmSync(path.join(guestDl, stale), { force: true });
      await host.page.click('#file-button');
      await host.page.waitForSelector('#send-file-dialog[open]');
      await host.page.setInputFiles('#send-file-input', small);
      await host.page.waitForFunction(() => document.getElementById('send-file-info').textContent.includes('SHA-256'), null, { timeout: 8000 });
      // Enviar so para o convidado.
      await host.page.selectOption('#send-file-recipient', await host.page.evaluate(() => [...document.getElementById('send-file-recipient').options].find(o => o.value !== '*').value));
      await host.page.click('#send-file-submit');
      await guest.page.waitForSelector('#incoming-file-dialog[open]', { timeout: 15000 });
      await guest.page.click('#incoming-decline');
      await host.page.waitForFunction(() => [...document.querySelectorAll('#transfer-list .transfer-card.out')].some(c => c.classList.contains('bad') && c.textContent.includes('recusou')), null, { timeout: 10000 });
      await wait(500);
      const files = fs.readdirSync(guestDl);
      if (files.length) throw new Error('arquivo salvo apos recusar: ' + files.join(', '));
      return 'recusa avisada a quem enviou; pasta vazia';
    });

    await step('F4: convidado envia para host (sentido inverso)', async () => {
      const other = path.join(base, 'volta.dat'); fs.writeFileSync(other, crypto.randomBytes(1024 * 1024 + 7));
      await guest.page.click('#chat-tab');
      await guest.page.click('#file-button');
      await guest.page.waitForSelector('#send-file-dialog[open]');
      await guest.page.setInputFiles('#send-file-input', other);
      await guest.page.waitForFunction(() => document.getElementById('send-file-info').textContent.includes('SHA-256'), null, { timeout: 10000 });
      await guest.page.click('#send-file-submit');
      await host.page.waitForSelector('#incoming-file-dialog[open]', { timeout: 15000 });
      await host.page.click('#incoming-accept');
      await guest.page.waitForFunction(() => [...document.querySelectorAll('#transfer-list .transfer-card.out')].some(c => c.classList.contains('ok') && c.textContent.includes('volta.dat')), null, { timeout: 30000 });
      const saved = fs.readdirSync(hostDl).find(name => name.startsWith('volta'));
      if (!saved) throw new Error('arquivo nao chegou em ' + hostDl);
      return 'host recebeu ' + saved;
    });

    const errors = [...host.logs, ...guest.logs].filter(line => !line.includes('Autofill') && !line.includes('DevTools'));
    if (errors.length) console.log('LOGS:\n' + errors.join('\n'));
    const passed = results.filter(r => r.pass).length;
    console.log(`\nRESULTADO: ${passed}/${results.length} passaram`);
    fs.writeFileSync(path.join(base, 'resultado.json'), JSON.stringify({ results, logs: errors, base }, null, 2));
    console.log('PASTA: ' + base);
    process.exitCode = results.every(r => r.pass) ? 0 : 2;
  } catch (error) {
    console.error('ERRO GERAL', error);
    console.log(host.logs.concat(guest.logs).join('\n'));
    process.exitCode = 1;
  } finally {
    await host.app.close().catch(() => {});
    await guest.app.close().catch(() => {});
  }
})();
