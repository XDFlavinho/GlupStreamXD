/* Audio por aplicativo: escolha do app (nome, icone, medidor) e trilha WebRTC continua.
   Nenhum caminho aqui usa loopback do sistema inteiro. */
(() => {
  const $ = id => document.getElementById(id);
  const STORAGE_KEY = 'glup-audio-app-v1';
  class AppAudio extends EventTarget {
    constructor(error) {
      super();
      this.error = error;
      this.probe = { supported: false, reason: 'loading' };
      this.apps = [];
      this.selected = this.loadSelection();
      this.active = false;
      this.capturing = false;
      this.node = null;
      this.ctx = null;
      this.gainNode = null;
      this.track = null;
      this.format = null;
      this.preBuffer = [];
      this.level = 0;
      this.watching = false;
      this.dialogSignature = '';
      this.rows = new Map();
      this.lastStatus = 'idle';
      const api = window.desktop || {};
      api.onAudioApps?.(payload => {
        if (!payload || !Array.isArray(payload.apps)) return;
        this.apps = payload.apps;
        const match = this.selected ? this.apps.find(app => app.path === this.selected.path) : null;
        if (match) { this.selected = { ...this.selected, pid: match.pid, rootPid: match.rootPid, name: match.name, icon: match.icon || this.selected.icon, matched: true }; }
        else if (this.selected) this.selected = { ...this.selected, matched: false };
        this.emit('apps');
        this.renderApps();
        this.updateMeters();
        if (this.selected) this.refreshUi();
      });
      api.onAudioData?.(chunk => this.onPcm(chunk));
      api.onAudioStatus?.(status => this.onStatus(status));
    }
    emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
    loadSelection() {
      try {
        const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (value && typeof value.path === 'string' && typeof value.name === 'string') return { path: value.path.slice(0, 500), name: value.name.slice(0, 80), icon: typeof value.icon === 'string' && value.icon.startsWith('data:image/') ? value.icon : '', pid: null, rootPid: null, matched: false };
      } catch {}
      return null;
    }
    saveSelection() {
      try {
        if (this.selected) localStorage.setItem(STORAGE_KEY, JSON.stringify({ path: this.selected.path, name: this.selected.name, icon: this.selected.icon || '' }));
        else localStorage.removeItem(STORAGE_KEY);
      } catch {}
    }
    async init() {
      const api = window.desktop || {};
      try { this.probe = api.audioProbe ? await api.audioProbe() : { supported: false, reason: 'platform' }; }
      catch { this.probe = { supported: false, reason: 'error' }; }
      if (!this.probe.supported) { this.selected = null; this.saveSelection(); }
      this.refreshUi();
      this.emit('change');
      return this.probe;
    }
    async watchStart() {
      if (this.watching || !this.probe.supported) return;
      const api = window.desktop || {};
      if (!api.audioWatchStart) return;
      try { this.watching = true; await api.audioWatchStart(); } catch { this.watching = false; }
    }
    async watchStop() {
      if (!this.watching) return;
      this.watching = false;
      try { await window.desktop?.audioWatchStop?.(); } catch {}
    }
    label() {
      if (!this.selected) return 'Áudio do aplicativo: Nenhum';
      return `Áudio do aplicativo: ${this.selected.name}`;
    }
    refreshUi() {
      const label = $('app-audio-label');
      if (label) label.textContent = this.label();
      const now = $('app-audio-now');
      if (!now) return;
      const selected = this.selected;
      const show = !!selected;
      now.hidden = !show;
      if (!show) return;
      const icon = $('app-audio-icon');
      if (selected.icon) { icon.src = selected.icon; icon.hidden = false; } else { icon.removeAttribute('src'); icon.hidden = true; }
      $('app-audio-name').textContent = selected.name;
      let state = 'Sem áudio do PC';
      if (!this.probe.supported) state = 'Não suportado neste Windows — sem áudio do PC';
      else if (this.capturing) state = 'Capturando somente este aplicativo';
      else if (this.active) state = this.selected.matched ? 'Áudio do aplicativo parou' : 'Aplicativo fechado — áudio parado';
      else state = selected.matched ? 'Pronto para capturar (só este app)' : 'Abra o aplicativo para capturar o som';
      $('app-audio-state').textContent = state;
      $('app-audio-state').classList.toggle('warn', this.active && this.probe.supported && !this.capturing);
      const meter = $('app-audio-meter');
      if (meter) meter.value = Math.round((this.capturing ? this.level : 0) * 100);
      $('app-audio-off').hidden = !selected || this.active;
    }
    // --- dialogo de escolha ---
    async openDialog() {
      const dialog = $('audio-dialog');
      if (!dialog) return;
      if (this.probe.reason === 'loading') await this.init();
      if (!dialog.open) dialog.showModal();
      this.renderDialog();
      if (this.probe.supported) {
        await this.watchStart();
        this.renderApps(true);
      }
    }
    renderDialog() {
      const note = $('audio-unsupported');
      if (!note) return;
      if (this.probe.supported) { note.hidden = true; $('audio-apps').hidden = false; $('audio-list-hint').hidden = false; }
      else {
        note.hidden = false;
        const detail = [this.probe.stage ? 'etapa ' + this.probe.stage : '', this.probe.hr || ''].filter(Boolean).join(', ');
        note.textContent = this.probe.reason === 'missing' ? 'O ajudante de áudio por aplicativo não foi encontrado nesta instalação. A transmissão segue sem áudio do PC — o som do sistema nunca é usado.' : 'Este Windows não permite isolar o áudio por aplicativo (captura por processo indisponível neste build' + (detail ? ' — ' + detail : '') + '). A transmissão segue sem áudio do PC — o som do sistema nunca é usado.';
        $('audio-apps').hidden = true; $('audio-list-hint').hidden = true;
      }
      $('audio-stop-now').hidden = !this.capturing;
      this.renderApps(true);
      this.refreshUi();
    }
    renderApps(force = false) {
      const container = $('audio-apps');
      if (!container) return;
      const signature = this.apps.map(app => app.path).join('|');
      if (force || signature !== this.dialogSignature) {
        this.dialogSignature = signature;
        container.replaceChildren(); this.rows.clear();
        if (!this.apps.length) {
          const empty = document.createElement('p'); empty.className = 'dialog-description'; empty.textContent = this.probe.supported ? 'Nenhum aplicativo com sessão de áudio aberto agora. Abra o app com som e ele aparece aqui.' : '';
          container.append(empty);
        }
        for (const app of this.apps) {
          const row = document.createElement('button'); row.type = 'button'; row.className = 'audio-app-row'; row.title = app.path;
          const icon = document.createElement('img'); if (app.icon) icon.src = app.icon; else icon.hidden = true;
          const text = document.createElement('span'); text.className = 'audio-app-name'; text.textContent = app.name || 'Aplicativo';
          const path = document.createElement('small'); path.textContent = app.path.split(/[\\/]/).pop() || '';
          const meter = document.createElement('meter'); meter.min = 0; meter.max = 100; meter.value = 0; meter.setAttribute('aria-label', 'Nível de ' + (app.name || 'aplicativo'));
          const wrap = document.createElement('span'); wrap.className = 'audio-app-text'; wrap.append(text, path);
          row.append(icon, wrap, meter);
          row.onclick = () => { this.select(app); this.closeDialog(); };
          container.append(row);
          this.rows.set(app.path, { row, meter, app });
        }
      }
      for (const [appPath, row] of this.rows) {
        row.row.classList.toggle('selected', !!this.selected && this.selected.path === appPath);
        row.app = this.apps.find(app => app.path === appPath) || row.app;
      }
      this.updateMeters();
    }
    updateMeters() {
      for (const [, row] of this.rows) {
        const cur = this.apps.find(app => app.path === row.app.path) || row.app;
        row.meter.value = Math.max(0, Math.min(100, Math.round((Number(cur.peak) || 0) * 100)));
        row.row.classList.toggle('selected', !!this.selected && this.selected.path === row.app.path);
      }
      this.refreshUi();
    }
    closeDialog() {
      const dialog = $('audio-dialog');
      if (dialog?.open) dialog.close();
      if (!this.active) this.watchStop();
    }
    select(app) {
      if (app && !this.probe.supported) return;
      if (!app) { this.selected = null; }
      else { this.selected = { path: String(app.path || ''), name: String(app.name || 'Aplicativo').slice(0, 80), icon: app.icon || '', pid: app.pid, rootPid: app.rootPid ?? app.pid, matched: true }; }
      this.saveSelection();
      this.emit('change');
      if (this.active) {
        // Troca de aplicativo em tempo real: mesma trilha WebRTC, sem renegociar nem derrubar a sala.
        if (!this.selected) this.stopCapture(false);
        else this.switchCapture(this.selected.rootPid);
      }
      this.refreshUi();
    }
    async createPipeline(format) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) throw new Error('AudioContext indisponivel.');
      let ctx;
      try { ctx = new Context({ sampleRate: format.sampleRate || 48000, latencyHint: 'interactive' }); } catch { ctx = new Context(); }
      await ctx.audioWorklet.addModule('pcm-worklet.js');
      const node = new AudioWorkletNode(ctx, 'glup-pcm', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      const gain = ctx.createGain(); gain.gain.value = Number($('app-audio-gain')?.value || 100) / 100;
      const destination = ctx.createMediaStreamDestination();
      node.connect(gain); gain.connect(destination);
      node.port.onmessage = event => { if (event.data?.type === 'level') { this.level = Number(event.data.value) || 0; this.refreshUi(); } };
      node.port.postMessage({ type: 'format', sampleRate: format.sampleRate || 48000, channels: format.channels || 2, bits: format.bits || 32, float: format.float === true || format.isFloat === true });
      try { await ctx.resume(); } catch {}
      this.ctx = ctx; this.node = node; this.gainNode = gain; this.destination = destination;
      this.track = destination.stream.getAudioTracks()[0] || null;
      return this.track;
    }
    async destroyPipeline() {
      if (this.ctx) { try { await this.ctx.close(); } catch {} }
      this.ctx = null; this.node = null; this.gainNode = null; this.destination = null; this.track = null;
      this.preBuffer = [];
    }
    onPcm(chunk) {
      if (!chunk || !this.node || !this.capturing) return;
      let copy;
      try {
        const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
        copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      } catch { return; }
      this.node.port.postMessage({ type: 'pcm', buffer: copy }, [copy]);
    }
    onStatus(status) {
      if (!status || !this.active) return;
      if (status.state === 'running') {
        this.capturing = true;
        if (status.format) this.applyFormat(status.format);
        this.lastStatus = 'running'; this.refreshUi(); this.emit('change');
      } else if (status.state === 'restarting') {
        this.capturing = false; this.lastStatus = 'restarting'; this.refreshUi(); this.emit('change');
      } else if (status.state === 'stopped') {
        if (status.intentional) return;
        if (!this.capturing && this.lastStatus !== 'running' && this.lastStatus !== 'restarting') return;
        this.capturing = false; this.level = 0; this.lastStatus = 'stopped';
        this.refreshUi(); this.emit('change');
        this.emit('capture-stopped', { reason: status.reason || 'exit', pid: status.pid });
      }
    }
    applyFormat(format) {
      this.format = format;
      this.node?.port.postMessage({ type: 'format', sampleRate: format.sampleRate || format.sr || 48000, channels: format.channels || format.ch || 2, bits: format.bits || 32, float: format.float === true || format.isFloat === true });
    }
    async startCapture(pid, existingPipeline = false) {
      const api = window.desktop || {};
      if (!api.audioStart) throw new Error('Captura por aplicativo indisponivel.');
      const result = await api.audioStart(Number(pid));
      if (!result?.ok) throw new Error(result?.message || 'Nao foi possivel capturar o audio deste aplicativo.');
      if (!existingPipeline) await this.createPipeline(result.format || { sampleRate: 48000, channels: 2, bits: 32, float: true });
      else this.applyFormat(result.format || this.format || { sampleRate: 48000, channels: 2, bits: 32, float: true });
      this.capturing = true; this.lastStatus = 'running';
      this.refreshUi(); this.emit('change');
    }
    async stopCapture(intentional = true) {
      const was = this.capturing;
      this.capturing = false; this.level = 0;
      try { await window.desktop?.audioStop?.(); } catch {}
      if (was) this.emit('change');
      this.refreshUi();
    }
    async switchCapture(pid) {
      try {
        await this.stopCapture(true);
        // o status "stopped" intencional e ignorado; em seguida inicia o novo app na mesma trilha
        this.capturing = false;
        await this.startCapture(pid, true);
        this.emit('restarted');
      } catch (error) {
        this.capturing = false; this.lastStatus = 'failed'; this.refreshUi(); this.emit('change');
        this.emit('capture-stopped', { reason: 'start-failed', message: error.message });
      }
    }
    // Chamado pelo Stream ao iniciar uma transmissao local.
    async attach() {
      this.active = true;
      this.watchStart();
      if (!this.selected || !this.probe.supported) { this.refreshUi(); return { track: null, warning: null }; }
      const appName = this.selected.name;
      // Garante a lista de apps atualizada para achar o processo pelo caminho.
      let match = this.apps.find(app => app.path === this.selected.path);
      if (!match) {
        await this.watchStart();
        await new Promise(resolve => setTimeout(resolve, 450));
        match = this.apps.find(app => app.path === this.selected.path);
      }
      if (!match) {
        this.selected = { ...this.selected, matched: false, pid: null, rootPid: null };
        this.refreshUi();
        return { track: null, warning: `Abra o aplicativo ${appName} para capturar o áudio dele. A transmissão começou sem áudio do PC.` };
      }
      this.selected = { ...this.selected, pid: match.pid, rootPid: match.rootPid, matched: true, name: match.name || this.selected.name, icon: match.icon || this.selected.icon };
      try {
        await this.startCapture(this.selected.rootPid, false);
        return { track: this.track, warning: null };
      } catch (error) {
        await this.destroyPipeline();
        this.capturing = false; this.refreshUi();
        return { track: null, warning: `Não foi possível capturar o áudio de ${this.selected.name}: ${error.message || 'falha'}. O vídeo continua sem áudio do PC.` };
      }
    }
    async detach() {
      this.active = false;
      await this.stopCapture(true);
      await this.destroyPipeline();
      this.watching = false;
      try { await window.desktop?.audioWatchStop?.(); } catch {}
      this.refreshUi();
    }
    async retry() {
      if (!this.selected || !this.active) return;
      await this.watchStart();
      let match = this.apps.find(app => app.path === this.selected.path);
      if (!match) { await new Promise(resolve => setTimeout(resolve, 500)); match = this.apps.find(app => app.path === this.selected.path); }
      if (!match) { this.selected = { ...this.selected, matched: false }; this.refreshUi(); this.emit('capture-stopped', { reason: 'not-open' }); return; }
      this.selected = { ...this.selected, pid: match.pid, rootPid: match.rootPid, matched: true, name: match.name || this.selected.name, icon: match.icon || this.selected.icon };
      try {
        if (!this.node) await this.startCapture(match.rootPid, false);
        else { await this.stopCapture(true); await this.startCapture(match.rootPid, true); }
        this.emit('restarted');
      } catch (error) {
        this.capturing = false; this.lastStatus = 'failed'; this.refreshUi();
        this.emit('capture-stopped', { reason: 'start-failed', message: error.message });
      }
    }
    setGain(percent) {
      const value = Math.max(0, Math.min(200, Number(percent) || 0)) / 100;
      if (this.gainNode) this.gainNode.gain.value = value;
    }
  }
  Glup.AppAudio = AppAudio;
})();
