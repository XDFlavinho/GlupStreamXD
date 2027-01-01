/* Teste ponta a ponta da voz (GLUP_TEST=1) com microfone/audio falsos do Chromium:
   host e convidado reais, fala nos dois sentidos, sair/voltar a voz e ordem invertida.
   Regressao: no host, o audio remoto do WebRTC precisa de um <audio> oculto para ser decodificado. */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { _electron } = require('playwright');
const root = path.join(__dirname, '..');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function launch(name, base) {
  const userData = path.join(base, 'user-' + name);
  fs.mkdirSync(userData, { recursive: true });
  const logs = [];
  const app = await _electron.launch({
    // --mute-audio: o microfone falso do Chromium e a voz remota nao podem sair nos alto-falantes de quem roda o teste.
    args: [root, '--user-data-dir=' + userData, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
    cwd: root,
    env: { ...process.env, GLUP_TEST: '1', GLUP_TEST_DOWNLOAD: path.join(base, name + '-dl') }
  });
  const page = await app.firstWindow();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${name}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => logs.push(`[${name}] PAGEERROR: ${e.message}`));
  await page.waitForLoadState('domcontentloaded');
  return { app, page, logs, name };
}

// Mede o audio que chega no host (WebAudio + inbound-rtp) e no convidado (inbound-rtp + elemento de audio).
const probe = client => client.page.evaluate(async () => {
  const v = Glup.app.voice;
  const rec = [...v.calls.values()][0];
  const out = { role: v.room.role, calls: v.calls.size, outputs: v.outputs.size, anchors: document.querySelectorAll('body > audio[hidden]').length, local: !!v.local };
  if (!rec) return out;
  const pc = rec.media.peerConnection;
  const read = async () => {
    const stats = await pc.getStats(); let r = { bytes: 0, samples: 0, energy: 0 };
    for (const s of stats.values()) if (s.type === 'inbound-rtp' && s.kind === 'audio') r = { bytes: s.bytesReceived || 0, samples: s.totalSamplesReceived || 0, energy: s.totalAudioEnergy || 0 };
    return r;
  };
  const before = await read();
  let rms = null;
  const guestId = v.room.role === 'host' ? [...v.sources.keys()].find(id => id !== v.room.peer.id) : null;
  const source = guestId ? v.sources.get(guestId) : null;
  if (source) {
    const an = v.ctx.createAnalyser(); an.fftSize = 2048; source.connect(an);
    const data = new Float32Array(an.fftSize); let sum = 0, n = 0; const t0 = performance.now();
    while (performance.now() - t0 < 1500) { an.getFloatTimeDomainData(data); for (const x of data) { sum += x * x; n++; } await new Promise(r => setTimeout(r, 40)); }
    source.disconnect(an); rms = Math.sqrt(sum / Math.max(1, n));
  } else await new Promise(r => setTimeout(r, 1500));
  const after = await read();
  out.anchor = rec.anchor ? { muted: rec.anchor.muted, paused: rec.anchor.paused, inDom: document.body.contains(rec.anchor) } : null;
  out.audioEl = v.audio ? { paused: v.audio.paused, readyState: v.audio.readyState } : null;
  out.inbound = { samplesDelta: after.samples - before.samples, bytesDelta: after.bytes - before.bytes, energyDelta: +(after.energy - before.energy).toFixed(4) };
  out.rms = rms;
  return out;
});

async function waitVoice(client, connected = true) {
  await client.page.waitForFunction(expected => [...Glup.app.voice.calls.values()].some(rec => (rec.media.peerConnection?.connectionState === 'connected') === expected), connected, { timeout: 20000 });
  await wait(900);
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'glup-voice-'));
  const host = await launch('host', base);
  const guest = await launch('guest', base);
  const results = [];
  const step = async (name, fn) => {
    try { const detail = await fn(); results.push({ name, pass: true }); console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    catch (error) { results.push({ name, pass: false }); console.log('FAIL ' + name + ' — ' + (error && error.message || error)); }
  };
  try {
    await step('sala conectada com microfones falsos', async () => {
      for (const c of [host, guest]) {
        await c.page.waitForFunction(() => window.Glup?.app && document.getElementById('welcome-dialog')?.open, null, { timeout: 15000 });
        await c.page.click('#welcome-save');
        await c.page.waitForFunction(() => !document.getElementById('welcome-dialog').open);
      }
      await host.page.click('#create');
      await host.page.waitForFunction(() => /^#\d{4}$/.test(document.getElementById('room-id').textContent.trim()), null, { timeout: 30000 });
      const code = (await host.page.textContent('#room-id')).trim();
      await guest.page.fill('#room-input', code.replace('#', ''));
      await guest.page.click('#join');
      await host.page.waitForSelector('#join-request-dialog[open]', { timeout: 20000 });
      await host.page.click('#join-request-accept');
      for (const c of [host, guest]) await c.page.waitForFunction(() => document.getElementById('status').dataset.state === 'connected', null, { timeout: 20000 });
      return code;
    });

    await step('host entra na voz primeiro, convidado depois: os dois ouvem (dois sentidos)', async () => {
      await host.page.click('#voice-join'); await wait(1200);
      await guest.page.click('#voice-join');
      await waitVoice(host); await waitVoice(guest);
      const h = await probe(host); const g = await probe(guest);
      assert.equal(h.calls, 1); assert.equal(h.outputs, 1); assert.equal(h.anchors, 1);
      assert.ok(h.anchor && h.anchor.muted === true && h.anchor.paused === false && h.anchor.inDom, 'ancora de audio do host: ' + JSON.stringify(h.anchor));
      assert.ok(h.inbound.samplesDelta > 1000, 'host sem amostras decodificadas: ' + JSON.stringify(h.inbound));
      assert.ok(h.rms > 0.001, 'host nao ouve o convidado no WebAudio: rms=' + h.rms);
      assert.ok(g.inbound.samplesDelta > 1000 && g.inbound.energyDelta > 0.001, 'convidado nao ouve o host: ' + JSON.stringify(g.inbound));
      assert.ok(g.audioEl && g.audioEl.paused === false, 'elemento de audio do convidado pausado');
      return `host rms=${h.rms.toFixed(4)} amostras=${h.inbound.samplesDelta}; convidado energia=${g.inbound.energyDelta}`;
    });

    await step('convidado sai da voz: host fecha a chamada e remove a ancora', async () => {
      await guest.page.click('#voice-leave');
      await host.page.waitForFunction(() => Glup.app.voice.calls.size === 0 && Glup.app.voice.outputs.size === 0 && document.querySelectorAll('body > audio[hidden]').length === 0, null, { timeout: 5000 });
      const g = await guest.page.evaluate(() => ({ local: !!Glup.app.voice.local, calls: Glup.app.voice.calls.size }));
      assert.equal(g.local, false); assert.equal(g.calls, 0);
      return 'limpo no host e no convidado';
    });

    await step('convidado volta para a voz: nova chamada conecta e os dois continuam se ouvindo', async () => {
      await guest.page.click('#voice-join');
      await waitVoice(host); await waitVoice(guest);
      const h = await probe(host); const g = await probe(guest);
      assert.equal(h.calls, 1); assert.equal(h.anchors, 1);
      assert.ok(h.inbound.samplesDelta > 1000 && h.rms > 0.001, 'host nao ouve apos voltar: ' + JSON.stringify({ inbound: h.inbound, rms: h.rms }));
      assert.ok(g.inbound.samplesDelta > 1000 && g.inbound.energyDelta > 0.001, 'convidado nao ouve apos voltar: ' + JSON.stringify(g.inbound));
      return `host rms=${h.rms.toFixed(4)}; convidado energia=${g.inbound.energyDelta}`;
    });

    await step('convidado entra primeiro (host ainda fora da voz) e host entra depois: os dois se ouvem', async () => {
      await guest.page.click('#voice-leave');
      await host.page.waitForFunction(() => Glup.app.voice.calls.size === 0, null, { timeout: 5000 });
      await host.page.click('#voice-leave'); await wait(400);
      await guest.page.click('#voice-join');
      await waitVoice(host); await waitVoice(guest);
      const hostBefore = await probe(host);
      assert.equal(hostBefore.local, false); assert.equal(hostBefore.anchors, 1);
      assert.ok(hostBefore.inbound.samplesDelta > 1000 && hostBefore.rms > 0.001, 'host fora da voz nao recebe o convidado: ' + JSON.stringify({ inbound: hostBefore.inbound, rms: hostBefore.rms }));
      await host.page.click('#voice-join');
      await waitVoice(host); await waitVoice(guest);
      const h = await probe(host); const g = await probe(guest);
      assert.equal(h.local, true); assert.ok(h.rms > 0.001, 'host nao ouve o convidado depois de entrar: rms=' + h.rms);
      assert.ok(g.inbound.samplesDelta > 1000 && g.inbound.energyDelta > 0.001, 'convidado nao ouve o host depois que ele entra: ' + JSON.stringify(g.inbound));
      return `host rms=${h.rms.toFixed(4)}; convidado energia=${g.inbound.energyDelta}`;
    });

    await step('sem erros de pagina nas duas janelas', async () => {
      const errors = [...host.logs, ...guest.logs].filter(line => !/AudioContext|audio device/.test(line));
      assert.deepEqual(errors, []);
      return 'nenhum';
    });
  } finally {
    await host.app.close().catch(() => {});
    await guest.app.close().catch(() => {});
    await wait(300);
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
  const passed = results.filter(r => r.pass).length;
  console.log(`\nRESULTADO: ${passed}/${results.length} passaram`);
  process.exitCode = passed === results.length && results.length >= 5 ? 0 : 1;
})().catch(error => { console.error('ERRO GERAL', error); process.exitCode = 1; });
