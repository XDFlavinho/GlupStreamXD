/* Transmissao de tela por qualquer participante aprovado, em grade, com audio apenas do aplicativo escolhido. */
(() => {
  const el = id => document.getElementById(id);
  const fmtTime = seconds => {
    if (!Number.isFinite(seconds) || seconds < 0) return '—';
    const s = Math.round(seconds);
    return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  };
  class Stream {
    constructor(room, error) {
      this.room = room; this.error = error;
      this.epoch = 0; this.starting = false; this.local = null; this.tiles = new Map(); this.calls = new Map();
      this.placed = new Map(); this.requested = new Map(); this.focused = null; this.congestion = 1;
      this.audio = new Glup.AppAudio(error);
      this.audio.init().then(() => this.update());
      this.audio.addEventListener('change', () => { if (this.audio.capturing && this.local) this.clearAlert(); this.update(); });
      this.audio.addEventListener('restarted', () => { this.clearAlert(); this.update(); });
      this.audio.addEventListener('capture-stopped', event => this.onAudioStopped(event.detail || {}));
      this.audio.addEventListener('apps', () => this.update());
      el('start-stream').onclick = () => this.start();
      el('stop-stream').onclick = () => this.stop();
      el('app-audio-button').onclick = () => this.audio.openDialog();
      el('app-audio-change').onclick = () => this.audio.openDialog();
      el('app-audio-off').onclick = () => { this.audio.select(null); };
      el('app-audio-gain').oninput = () => this.audio.setGain(el('app-audio-gain').value);
      el('audio-none').onclick = () => { this.audio.select(null); this.audio.closeDialog(); };
      el('audio-stop-now').onclick = () => { this.audio.select(null); this.audio.closeDialog(); };
      el('audio-dialog').addEventListener('close', () => { if (!this.local) this.audio.watchStop(); });
      desktop.onSources(sources => {
        const list = el('sources'); list.replaceChildren();
        for (const source of sources) {
          const button = document.createElement('button'); button.type = 'button';
          const image = document.createElement('img'); image.src = source.thumbnail; image.alt = '';
          const name = document.createElement('span'); name.textContent = source.name;
          button.append(image, name);
          button.onclick = () => { desktop.chooseSource(source.id); el('source-dialog').close(); };
          list.append(button);
        }
        if (!el('source-dialog').open) el('source-dialog').showModal();
      });
      const cancel = () => { this.captureCancelled = true; desktop.chooseSource(null); el('source-dialog').close(); };
      el('cancel-source').onclick = cancel;
      el('source-dialog').addEventListener('cancel', cancel);
      desktop.onCaptureExpired(() => el('source-dialog').close());

      room.addEventListener('call', ({ detail }) => this.receive(detail));
      room.addEventListener('stream-start', ({ detail }) => this.onStreamStart(detail));
      room.addEventListener('stream-stop', ({ detail }) => this.onStreamStop(detail));
      room.addEventListener('stream-force-stop', ({ detail }) => this.onForceStop(detail));
      room.addEventListener('stream-request', ({ detail }) => { if (this.local && detail.streamId === this.local.streamId && detail.from !== this.selfId()) this.callViewer(detail.from, this.local.streamId, true); });
      room.addEventListener('members', () => { this.updateOwnerLabels(); this.reconcile(false); this.update(); });
      room.addEventListener('member-joined', ({ detail }) => { if (this.local) for (const [key] of this.placed) if (key.endsWith(':' + detail.id)) this.placed.delete(key); this.reconcile(true); });
      room.addEventListener('member-left', ({ detail }) => this.onMemberLeft(detail.id));
      room.addEventListener('connected', () => { this.reconcile(true); this.update(); });
      room.addEventListener('interrupted', () => this.dropRemote());
      room.addEventListener('state', ({ detail }) => { if (detail === 'offline') { this.stop(false); this.dropRemote(); } this.update(); });
      for (const id of ['low-latency', 'auto-quality', 'resolution', 'fps', 'bandwidth']) el(id).addEventListener('change', () => { this.tune(); this.update(); });
      this.latencyTimer = setInterval(() => this.adapt(), 2500);
      this.previewTimer = setInterval(() => {
        if (this.local) {
          const settings = this.local.stream.getVideoTracks()[0]?.getSettings() || {};
          el('stream-stats').hidden = false;
          el('stream-stats').textContent = `Sua captura: ${settings.width || '—'} × ${settings.height || '—'} · até ${Math.round(settings.frameRate || 0)} FPS · ${Math.max(0, this.room.members.size - 1)} participante(s) · ${this.tiles.size} transmissão(ões) na sala`;
        } else if (this.audio.watching) this.audio.refreshUi();
        if (this.audio.watching) this.audio.updateMeters();
      }, 1000);
      this.update();
    }
    selfId() { return this.room.peer?.id || null; }
    /* ---------------- interface ---------------- */
    update() {
      const role = this.room.role;
      const inRoom = ['host', 'guest'].includes(role) && ['waiting', 'connected', 'connecting', 'reconnecting'].includes(this.room.state);
      const activeRoom = ['waiting', 'connected'].includes(this.room.state) && ['host', 'guest'].includes(role);
      const supported = !Glup.mobile && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
      const hasLocal = !!this.local;
      const controls = el('host-controls');
      controls.hidden = !activeRoom && !hasLocal;
      el('start-stream').hidden = hasLocal;
      el('start-stream').disabled = !activeRoom || !supported || hasLocal || this.starting;
      el('stop-stream').hidden = !hasLocal;
      for (const id of ['resolution', 'fps', 'bandwidth']) el(id).disabled = hasLocal || this.starting;
      el('app-audio-gain').value = el('app-audio-gain').value || '100';
      el('stream-empty').hidden = this.tiles.size > 0;
      if (!activeRoom && !inRoom) el('stream-hint').textContent = 'Crie ou entre em uma sala para começar.';
      else if (!supported) el('stream-hint').textContent = 'Este aparelho não permite transmitir a tela. Você pode assistir às transmissões normalmente.';
      else if (role === 'host' && this.room.state === 'waiting') el('stream-hint').textContent = 'Você já pode transmitir. Quando alguém entrar, também poderá compartilhar a própria tela.';
      else if (hasLocal) el('stream-hint').textContent = 'Sua transmissão está ativa. Você pode continuar assistindo às outras telas.';
      else el('stream-hint').textContent = 'Escolha uma tela ou janela em Iniciar Transmissão. Qualquer pessoa da sala também pode transmitir.';
      if (!supported && activeRoom && !hasLocal) {
        const hints = el('stream-hint').textContent;
        this.layout();
        if (!this.tiles.size) el('stream-hint').textContent = hints;
      }
      this.audio.refreshUi();
      this.layout();
    }
    layout() {
      const grid = el('stream-grid');
      if (!grid) return;
      const hasTiles = this.tiles.size > 0;
      grid.hidden = !hasTiles;
      if (this.focused && !this.tiles.has(this.focused)) this.focused = null;
      grid.classList.toggle('focus-mode', !!this.focused);
      for (const [streamId, tile] of this.tiles) {
        const focused = this.focused === streamId;
        tile.el.classList.toggle('focused', focused);
        tile.focusBtn.textContent = focused ? 'Voltar à grade' : 'Ampliar';
        tile.focusBtn.setAttribute('aria-pressed', String(focused));
      }
      el('stream-empty').hidden = hasTiles;
    }
    updateOwnerLabels() {
      for (const tile of this.tiles.values()) {
        const person = this.room.members.get(tile.ownerId) || (tile.local ? this.room.profile : null) || { name: 'Participante', photo: '' };
        const strong = document.createElement('strong'); strong.textContent = (person.name || 'Visitante') + (tile.local ? ' · você' : '');
        const small = document.createElement('small'); small.textContent = tile.local ? 'sua transmissão' : 'está transmitindo';
        tile.owner.replaceChildren(Glup.avatar(person), strong, small);
        if (tile.volumeRange) tile.volumeRange.setAttribute('aria-label', 'Volume da transmissão de ' + (person.name || 'Visitante'));
        if (tile.stopBtn) tile.stopBtn.title = 'Parar a transmissão de ' + (person.name || 'Visitante');
      }
    }
    setAlert(message, actions = []) {
      const box = el('stream-alert'); if (!box) return;
      box.replaceChildren();
      const text = document.createElement('span'); text.textContent = message; box.append(text);
      for (const spec of actions) {
        const button = document.createElement('button'); button.type = 'button'; button.textContent = spec.label; if (spec.primary) button.className = 'primary';
        button.onclick = () => { try { spec.action(); } catch {} };
        box.append(button);
      }
      box.hidden = false;
    }
    clearAlert() { const box = el('stream-alert'); if (box) { box.hidden = true; box.replaceChildren(); } }
    /* ---------------- captura local ---------------- */
    limits() {
      const viewers = Math.max(1, this.room.members.size - 1);
      const remote = [...this.tiles.values()].filter(tile => !tile.local).length;
      const activeStreams = Math.max(1, remote + (this.local ? 1 : 0));
      const budget = Number(el('bandwidth').value || 12) * 1000000;
      const factor = activeStreams >= 3 ? 0.6 : activeStreams === 2 ? 0.8 : 1;
      const bitrate = Math.max(150000, Math.floor(budget * 0.75 * (this.congestion || 1) * factor / viewers - 96000));
      const auto = el('auto-quality').checked;
      const requested = Number(el('resolution').value);
      const selected = el('low-latency').checked ? Math.min(720, requested) : requested;
      let height = selected;
      if (auto) height = Math.min(selected, bitrate < 500000 ? 360 : bitrate < 1100000 ? 480 : (viewers >= 4 || activeStreams >= 3) ? 720 : selected);
      let fps = Number(el('fps').value);
      if (auto) { if (bitrate < 400000) fps = Math.min(fps, 15); else if (viewers >= 4 || activeStreams >= 3) fps = Math.min(fps, 24); }
      const reduced = auto && (height < requested || fps < Number(el('fps').value));
      return { bitrate, height, fps, viewers, budget, activeStreams, requested, reduced, auto };
    }
    async tune() {
      if (!this.local) return;
      if (this.tuning) { this.tuneAgain = true; return; }
      this.tuning = true;
      const stream = this.local.stream, limits = this.limits();
      const track = stream.getVideoTracks()[0];
      if (track) track.contentHint = el('low-latency').checked ? 'motion' : 'detail';
      try {
        if (track) await track.applyConstraints({ height: { max: limits.height }, width: { max: Math.round(limits.height * 16 / 9) }, frameRate: { max: limits.fps } });
        for (const { media, local } of this.calls.values()) {
          if (!local) continue;
          for (const sender of media.peerConnection?.getSenders() || []) {
            if (!sender.track) continue;
            const params = sender.getParameters(); if (!params.encodings?.length) continue;
            if (sender.track.kind === 'video') {
              params.encodings[0].maxBitrate = limits.bitrate;
              params.encodings[0].maxFramerate = limits.fps;
              params.degradationPreference = el('low-latency').checked ? 'maintain-framerate' : 'balanced';
            } else if (sender.track.kind === 'audio') params.encodings[0].maxBitrate = 96000;
            try { await sender.setParameters(params); } catch { /* Renegociacao em andamento. */ }
          }
        }
        const viewers = Math.max(0, this.room.members.size - 1);
        el('budget-info').textContent = `Até ${(limits.bitrate / 1000000).toFixed(2)} Mb/s de vídeo por espectador · ${limits.height}p / ${limits.fps} FPS${limits.reduced ? ' · qualidade reduzida automaticamente' : ''} · ${limits.activeStreams} transmissão(ões) ativa(s) · ${viewers} espectador(es). Reserva de 25% para voz, arquivos e variações. O teto é uma meta, não um medidor do upload da operadora.`;
      } catch { if (this.local === stream) this.error('A fonte não aceitou o limite de qualidade. Pare e escolha outra resolução.'); }
      finally { this.tuning = false; if (this.tuneAgain) { this.tuneAgain = false; this.tune(); } }
    }
    buffer(pc) { for (const receiver of pc?.getReceivers() || []) try { if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = el('low-latency').checked ? 30 : null; } catch {} }
    async adapt() {
      if (!this.local || !el('auto-quality').checked || this.adapting) return;
      this.adapting = true; const local = this.local;
      try {
        let congested = false, samples = 0;
        const outgoing = [...this.calls.values()].filter(record => record.local && record.media.peerConnection);
        const reports = await Promise.allSettled(outgoing.map(record => record.media.peerConnection.getStats()));
        for (const result of reports) if (result.status === 'fulfilled' && result.value) {
          samples++;
          result.value.forEach(report => {
            if (report.type === 'remote-inbound-rtp' && ((report.roundTripTime || 0) > 0.3 || (report.fractionLost || 0) > 0.04)) congested = true;
            if (report.type === 'outbound-rtp' && report.qualityLimitationReason === 'cpu') congested = true;
          });
        }
        if (this.local !== local || !samples) return;
        const old = this.congestion;
        this.congestion = congested ? Math.max(0.35, old * 0.8) : Math.min(1, old + 0.025);
        if (Math.abs(old - this.congestion) > 0.01) this.tune();
      } catch {} finally { this.adapting = false; }
    }
    async start() {
      if (this.starting || this.local || !['host', 'guest'].includes(this.room.role) || !['waiting', 'connected'].includes(this.room.state)) return;
      if (Glup.mobile || typeof navigator.mediaDevices?.getDisplayMedia !== 'function') return this.error('Este aparelho não permite transmitir a tela. Você pode assistir às transmissões normalmente.');
      const epoch = ++this.epoch; this.captureCancelled = false; this.starting = true; this.update();
      let captured = null;
      try {
        const height = Number(el('resolution').value), fps = Number(el('fps').value);
        captured = await navigator.mediaDevices.getDisplayMedia({ video: { height: { ideal: height }, width: { ideal: Math.round(height * 16 / 9) }, frameRate: { ideal: fps } }, audio: false });
        if (epoch !== this.epoch) { captured.getTracks().forEach(t => t.stop()); return; }
        const videoTrack = captured.getVideoTracks()[0];
        if (!videoTrack) throw new Error('Sem video');
        videoTrack.contentHint = 'detail';
        videoTrack.addEventListener('ended', () => this.stop());
        const streamId = (crypto.randomUUID ? crypto.randomUUID() : 'st-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
        // A trilha de audio (se houver) vem exclusivamente do ajudante por aplicativo. Nunca ha audio do sistema.
        let audioResult = { track: null, warning: null };
        try { audioResult = await this.audio.attach(); }
        catch (e) { audioResult = { track: null, warning: 'Áudio do aplicativo indisponível: ' + (e.message || 'falha') + '. O vídeo continua sem áudio do PC.' }; }
        if (epoch !== this.epoch) { captured.getTracks().forEach(t => t.stop()); this.audio.detach().catch(() => {}); return; }
        const streamTrack = audioResult.track || null;
        const stream = new MediaStream([videoTrack, ...(streamTrack ? [streamTrack] : [])]);
        this.local = { stream, streamId, title: videoTrack.label || 'Tela', hasAudio: !!streamTrack, startedAt: Date.now(), audioTrack: streamTrack };
        this.addTile({ streamId, ownerId: this.selfId(), stream, meta: { id: streamId, hasAudio: this.local.hasAudio, title: this.local.title, startedAt: this.local.startedAt }, local: true });
        this.clearAlert();
        if (audioResult.warning) this.setAlert(audioResult.warning, [{ label: 'Escolher aplicativo', primary: true, action: () => this.audio.openDialog() }]);
        const sent = this.room.send({ type: 'stream-start', stream: { id: streamId, hasAudio: this.local.hasAudio, title: this.local.title.slice(0, 80), quality: Number(el('resolution').value) <= 480 ? 'low' : 'high', startedAt: this.local.startedAt } });
        if (!sent && this.room.role === 'guest') throw new Error('Não foi possível anunciar a transmissão.');
        await this.tune();
        this.reconcile(true);
      } catch (e) {
        captured?.getTracks().forEach(t => t.stop());
        if (this.local) this.destroyLocal();
        if (epoch === this.epoch) this.error(this.captureCancelled || e?.name === 'NotAllowedError' || e?.name === 'AbortError' ? 'Você precisa permitir o compartilhamento de tela.' : (e?.message === 'Não foi possível anunciar a transmissão.' ? e.message : 'Não foi possível capturar a tela. Tente outra fonte.'));
      } finally { if (epoch === this.epoch) { this.starting = false; this.update(); } }
    }
    stop(sendStop = true) {
      this.congestion = 1; this.epoch++; this.starting = false;
      if (el('source-dialog').open) { desktop.chooseSource(null); el('source-dialog').close(); }
      const local = this.local;
      if (!local) { this.audio.detach().catch(() => {}); this.clearAlert(); this.update(); return; }
      if (sendStop && ['connected', 'waiting'].includes(this.room.state)) {
        try { if (this.room.role === 'host' || this.room.role === 'guest') this.room.send({ type: 'stream-stop', streamId: local.streamId }); } catch {}
      }
      this.destroyLocal(local);
    }
    destroyLocal(local = this.local) {
      if (!local) return;
      if (this.local === local) this.local = null;
      for (const [key, record] of [...this.calls]) if (record.local && record.streamId === local.streamId) { this.calls.delete(key); try { record.media.close(); } catch {} }
      for (const key of [...this.placed.keys()]) if (key.startsWith(local.streamId + ':')) this.placed.delete(key);
      this.removeTile(local.streamId);
      local.stream?.getVideoTracks().forEach(track => { try { track.stop(); } catch {} });
      this.audio.detach().catch(() => {});
      this.clearAlert();
      el('stream-stats').hidden = true;
      this.update();
    }
    onAudioStopped(detail) {
      if (!this.local) return;
      const name = this.audio.selected?.name || 'aplicativo';
      if (detail.reason === 'start-failed') {
        this.setAlert(`Não foi possível capturar o áudio de ${name}${detail.message ? ' (' + detail.message + ')' : ''}. O vídeo continua sem som do PC.`, [
          { label: 'Tentar novamente', primary: true, action: () => this.audio.retry() },
          { label: 'Escolher outro aplicativo', action: () => this.audio.openDialog() }
        ]);
      } else if (detail.reason === 'not-open') {
        this.setAlert(`O aplicativo ${name} não está aberto com áudio agora. Abra-o e toque em Retomar; o vídeo continua sem som do PC.`, [
          { label: 'Retomar', primary: true, action: () => this.audio.retry() },
          { label: 'Escolher outro aplicativo', action: () => this.audio.openDialog() }
        ]);
      } else {
        this.setAlert(`Áudio do aplicativo parou (${name}). O vídeo continua sem som do PC.`, [
          { label: 'Retomar', primary: true, action: () => this.audio.retry() },
          { label: 'Escolher outro aplicativo', action: () => this.audio.openDialog() }
        ]);
      }
    }
    /* ---------------- tiles ---------------- */
    addTile({ streamId, ownerId, stream, meta, local }) {
      let tile = this.tiles.get(streamId);
      if (tile) {
        if (stream && tile.stream !== stream) { tile.stream = stream; tile.video.srcObject = stream; tile.placeholder.hidden = true; }
        tile.ownerId = ownerId || tile.ownerId; tile.local = tile.local || !!local;
        this.updateOwnerLabels(); this.layout(); return tile;
      }
      const article = document.createElement('article'); article.className = 'stream-tile' + (local ? ' own' : ''); article.dataset.stream = streamId;
      const mediaBox = document.createElement('div'); mediaBox.className = 'stream-media';
      const video = document.createElement('video'); video.autoplay = true; video.playsInline = true; video.setAttribute('playsinline', '');
      const placeholder = document.createElement('div'); placeholder.className = 'stream-placeholder'; placeholder.textContent = local ? 'Sua transmissão' : 'Conectando ao vídeo…';
      const soundBtn = document.createElement('button'); soundBtn.type = 'button'; soundBtn.className = 'tile-sound'; soundBtn.textContent = 'Ativar som'; soundBtn.hidden = true;
      mediaBox.append(video, placeholder, soundBtn);
      const bar = document.createElement('div'); bar.className = 'stream-tile-bar';
      const owner = document.createElement('div'); owner.className = 'stream-owner';
      const actions = document.createElement('div'); actions.className = 'stream-tile-actions';
      const tileData = { streamId, ownerId, stream: stream || null, meta: meta || {}, local: !!local, video, placeholder, soundBtn, owner, actions, volume: 1 };
      soundBtn.onclick = () => { video.muted = false; video.volume = tileData.volume; video.play().then(() => { soundBtn.hidden = true; }).catch(() => { if (tileData.muteBtn) tileData.muteBtn.textContent = 'Mudo'; }); };
      if (!local) {
        const volumeRange = document.createElement('input'); volumeRange.type = 'range'; volumeRange.min = '0'; volumeRange.max = '100'; volumeRange.value = '100'; volumeRange.className = 'tile-volume';
        const muteBtn = document.createElement('button'); muteBtn.type = 'button'; muteBtn.className = 'tile-btn';
        const renderMute = () => { muteBtn.textContent = video.muted || tileData.volume === 0 ? 'Ouvir' : 'Mudo'; muteBtn.setAttribute('aria-pressed', String(video.muted || tileData.volume === 0)); };
        volumeRange.oninput = () => { tileData.volume = Number(volumeRange.value) / 100; video.volume = tileData.volume; if (tileData.volume > 0 && video.muted) { video.muted = false; video.play().catch(() => {}); } renderMute(); };
        muteBtn.onclick = () => { const willMute = !(video.muted || tileData.volume === 0); if (willMute) { video.muted = true; } else { video.muted = false; video.volume = tileData.volume || 1; if (tileData.volume === 0) { tileData.volume = 1; volumeRange.value = '100'; video.volume = 1; } video.play().catch(() => {}); } renderMute(); };
        tileData.volumeRange = volumeRange; tileData.muteBtn = muteBtn;
        actions.append(volumeRange, muteBtn);
        renderMute();
      }
      const focusBtn = document.createElement('button'); focusBtn.type = 'button'; focusBtn.className = 'tile-btn tile-focus'; focusBtn.textContent = 'Ampliar'; focusBtn.onclick = () => this.toggleFocus(streamId);
      tileData.focusBtn = focusBtn;
      actions.append(focusBtn);
      if (this.room.role === 'host' && !local) {
        const stopBtn = document.createElement('button'); stopBtn.type = 'button'; stopBtn.className = 'tile-btn danger'; stopBtn.textContent = 'Parar';
        stopBtn.onclick = () => { if (this.room.forceStopStream(streamId)) el('stream-alert').hidden = true; };
        tileData.stopBtn = stopBtn; actions.append(stopBtn);
      }
      bar.append(owner, actions);
      article.append(mediaBox, bar);
      mediaBox.addEventListener('dblclick', () => this.toggleFocus(streamId));
      tileData.el = article; tileData.video = video;
      video.muted = !!local;
      if (stream) {
        video.srcObject = stream; placeholder.hidden = true;
        if (!local) {
          const playing = video.play();
          if (playing?.catch) playing.catch(() => { video.muted = true; soundBtn.hidden = false; tileData.muteBtn && (tileData.muteBtn.textContent = 'Ouvir'); video.play().catch(() => {}); });
        }
      }
      this.tiles.set(streamId, tileData);
      el('stream-grid').append(article);
      this.updateOwnerLabels();
      this.layout();
      return tileData;
    }
    removeTile(streamId) {
      const tile = this.tiles.get(streamId); if (!tile) return;
      try { tile.video.pause(); tile.video.srcObject = null; } catch {}
      tile.el.remove(); this.tiles.delete(streamId);
      if (this.focused === streamId) this.focused = null;
      this.layout();
    }
    toggleFocus(streamId) { this.focused = this.focused === streamId ? null : streamId; this.layout(); }
    setTilePlaceholder(tile, text) { if (!tile) return; tile.placeholder.textContent = text; tile.placeholder.hidden = false; }
    /* ---------------- fluxos remotos ---------------- */
    onStreamStart(info) {
      if (!info || !info.id || info.ownerId === this.selfId()) return;
      if (!this.tiles.has(info.id)) this.addTile({ streamId: info.id, ownerId: info.ownerId, stream: null, meta: info, local: false });
      else { const tile = this.tiles.get(info.id); if (!tile.stream && tile.ownerId === info.ownerId) this.setTilePlaceholder(tile, 'Conectando ao vídeo…'); }
      setTimeout(() => { if (this.room.remoteStreams.has(info.id) && !this.calls.has(info.id)) this.requestStream(info.id); }, 1200);
      this.update();
    }
    onStreamStop(detail) {
      if (!detail || typeof detail.streamId !== 'string') return;
      if (this.local && this.local.streamId === detail.streamId && detail.ownerId === this.selfId()) { this.destroyLocal(); return; }
      this.removeRemoteStream(detail.streamId);
    }
    onForceStop(detail) {
      if (!detail || typeof detail.streamId !== 'string') return;
      if (this.local && this.local.streamId === detail.streamId) {
        this.destroyLocal();
        this.setAlert('O host encerrou a sua transmissão. A sala continua conectada.', []);
        return;
      }
      this.removeRemoteStream(detail.streamId);
    }
    removeRemoteStream(streamId) {
      const record = this.calls.get(streamId);
      if (record) { this.calls.delete(streamId); try { record.media.close(); } catch {} }
      this.requested.delete(streamId); this.removeTile(streamId); this.update();
    }
    dropRemote() {
      for (const [key, record] of [...this.calls]) if (!record.local) { this.calls.delete(key); try { record.media.close(); } catch {} }
      for (const streamId of [...this.tiles.keys()]) { const tile = this.tiles.get(streamId); if (!tile.local) this.removeTile(streamId); }
      this.requested.clear(); this.update();
    }
    onMemberLeft(id) {
      for (const [key, record] of [...this.calls]) {
        if (record.local && record.peerId === id) { this.calls.delete(key); try { record.media.close(); } catch {} this.placed.delete(key); }
      }
      for (const [streamId, tile] of [...this.tiles]) if (!tile.local && tile.ownerId === id) this.removeRemoteStream(streamId);
      this.updateOwnerLabels(); this.update();
    }
    requestStream(streamId) {
      const info = this.room.remoteStreams.get(streamId);
      if (!info || info.ownerId === this.selfId()) return;
      const last = this.requested.get(streamId) || 0;
      if (Date.now() - last < 2500) return;
      this.requested.set(streamId, Date.now());
      try { this.room.requestStream(streamId); } catch {}
    }
    reconcile(force) {
      if (!['host', 'guest'].includes(this.room.role)) return;
      if (!['waiting', 'connected'].includes(this.room.state)) return;
      if (this.local) {
        const streamId = this.local.streamId;
        for (const member of this.room.members.values()) if (member.id !== this.selfId()) this.callViewer(member.id, streamId, !!force);
      }
      if (this.room.state === 'connected') {
        for (const info of this.room.remoteStreams.values()) {
          if (info.ownerId === this.selfId()) continue;
          let tile = this.tiles.get(info.id);
          if (!tile) tile = this.addTile({ streamId: info.id, ownerId: info.ownerId, stream: null, meta: info, local: false });
          const call = this.calls.get(info.id);
          if (!call || !tile.stream) this.requestStream(info.id);
        }
      }
    }
    callViewer(peerId, streamId, force = false) {
      const local = this.local;
      if (!local || local.streamId !== streamId || !peerId || peerId === this.selfId() || !this.room.members.has(peerId)) return;
      const key = `${streamId}:${peerId}`;
      const existing = this.calls.get(key);
      if (existing) {
        const state = existing.media.peerConnection?.connectionState;
        if (!force || state === 'connected' || state === 'connecting') return;
        try { existing.media.close(); } catch {}
        this.calls.delete(key);
      }
      const last = this.placed.get(key) || 0;
      if (!force && Date.now() - last < 3500) return;
      this.placed.set(key, Date.now());
      const media = this.room.callStream(peerId, local.stream, { streamId, title: local.title, hasAudio: local.hasAudio, startedAt: local.startedAt, quality: Number(el('resolution').value) <= 480 ? 'low' : 'high' });
      if (!media) return;
      const record = { media, streamId, peerId, local: true };
      this.calls.set(key, record);
      this.bind(record, key);
      this.tune();
    }
    receive(media) {
      const meta = media.metadata || {};
      const streamId = typeof meta.streamId === 'string' ? meta.streamId : '';
      if (meta.kind !== 'screen' || !streamId || meta.protocol !== Glup.PROTOCOL) { try { media.close(); } catch {} return; }
      const existing = this.calls.get(streamId);
      if (existing) { this.calls.delete(streamId); try { existing.media.close(); } catch {} }
      const info = this.room.remoteStreams.get(streamId) || { id: streamId, ownerId: media.peer, hasAudio: meta.hasAudio === true, title: String(meta.title || ''), startedAt: meta.startedAt };
      let tile = this.tiles.get(streamId);
      if (!tile) tile = this.addTile({ streamId, ownerId: info.ownerId || media.peer, stream: null, meta: info, local: false });
      const record = { media, streamId, peerId: media.peer, local: false };
      this.calls.set(streamId, record);
      this.bind(record, streamId);
      media.on('stream', stream => {
        if (this.calls.get(streamId) !== record) return;
        const current = this.tiles.get(streamId) || tile;
        current.stream = stream; current.video.srcObject = stream; current.placeholder.hidden = true;
        current.video.muted = false; current.video.volume = current.volume;
        const playing = current.video.play();
        if (playing?.catch) playing.catch(() => { current.video.muted = true; current.soundBtn.hidden = false; current.muteBtn && (current.muteBtn.textContent = 'Ouvir'); current.video.play().catch(() => {}); });
        this.buffer(media.peerConnection);
        this.tune();
      });
      try { media.answer(); } catch { /* conexao fechada */ }
    }
    bind(record, key) {
      const { media, streamId, peerId, local } = record;
      const tile = local ? null : this.tiles.get(streamId);
      record.timer = setTimeout(() => {
        if (this.calls.get(key) !== record) return;
        const state = media.peerConnection?.connectionState;
        if (state === 'connected') return;
        this.calls.delete(key); try { media.close(); } catch {}
        if (local) { this.placed.delete(key); }
        else {
          const t = this.tiles.get(streamId);
          if (t) { t.stream = null; t.video.srcObject = null; this.setTilePlaceholder(t, 'Reconectando ao vídeo…'); }
          setTimeout(() => { if (this.room.remoteStreams.has(streamId) && !this.calls.has(streamId)) { this.requested.delete(streamId); this.requestStream(streamId); } }, 1200);
        }
      }, 22000);
      media.peerConnection?.addEventListener('connectionstatechange', () => {
        const state = media.peerConnection.connectionState;
        if (state === 'connected') { clearTimeout(record.timer); this.buffer(media.peerConnection); this.tune(); }
      });
      media.on('close', () => {
        if (this.calls.get(key) !== record) return;
        clearTimeout(record.timer); this.calls.delete(key);
        if (local) {
          this.placed.delete(key);
          const stillLocal = this.local?.streamId === streamId;
          if (stillLocal) setTimeout(() => { if (this.local?.streamId === streamId && this.room.members.has(peerId)) this.callViewer(peerId, streamId, false); }, 2600);
        } else {
          const t = this.tiles.get(streamId);
          if (t && this.room.remoteStreams.has(streamId)) {
            t.stream = null; t.video.srcObject = null; this.setTilePlaceholder(t, 'Reconectando ao vídeo…');
            setTimeout(() => { if (this.room.remoteStreams.has(streamId) && !this.calls.has(streamId)) { this.requested.delete(streamId); this.requestStream(streamId); } }, 1500);
          } else this.removeTile(streamId);
        }
      });
      media.on('error', () => {
        if (this.calls.get(key) !== record) return;
        clearTimeout(record.timer); this.calls.delete(key);
        if (local) { this.placed.delete(key); }
        else if (this.room.remoteStreams.has(streamId) && !this.calls.has(streamId)) {
          const t = this.tiles.get(streamId); if (t) { t.stream = null; t.video.srcObject = null; this.setTilePlaceholder(t, 'Reconectando ao vídeo…'); }
          setTimeout(() => { this.requested.delete(streamId); this.requestStream(streamId); }, 2000);
        } else this.removeTile(streamId);
      });
      // O primeiro frame pode chegar depois de 'stream'; se ja houver stream, garante a reproducao.
      if (!local && media.stream) {
        const any = media.stream.getVideoTracks()[0];
        if (any && tile) { tile.stream = media.stream; tile.video.srcObject = media.stream; tile.placeholder.hidden = true; tile.video.play().catch(() => {}); }
      }
    }
  }
  window.Glup.Stream = Stream;
})();
