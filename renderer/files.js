/* Transferencia direta de arquivos grandes (F4): RTCDataChannel dedicado, em fluxo,
   disco -> memoria em blocos -> disco, SHA-256, retomada por offset e cancelamento. */
(() => {
  const $ = id => document.getElementById(id);
  const CHUNK = 256 * 1024;
  const HIGH_WATER = 3 * 1024 * 1024;
  const MAX_SIZE = 8 * 1024 * 1024 * 1024 * 1024; // 8 TB, apenas sanidade numerica
  const RESUME_TTL = 120000;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const fmtBytes = n => {
    if (!Number.isFinite(n) || n < 0) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0, v = n;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return String(i === 0 ? Math.round(v) : v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)).replace('.', ',') + ' ' + units[i];
  };
  const fmtEta = s => !Number.isFinite(s) || s < 0 ? '—' : s < 60 ? Math.ceil(s) + ' s' : s < 3600 ? Math.floor(s / 60) + ' min ' + Math.ceil(s % 60) + ' s' : Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min';
  const safeName = name => String(name || 'arquivo.bin').replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '_').replace(/[. ]+$/g, '').slice(0, 120) || 'arquivo.bin';
  const sendSafe = (conn, message) => { try { if (conn?.open) { conn.send(message); return true; } } catch {} return false; };
  const toBytes = data => {
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    return null;
  };
  class BigFiles {
    constructor(room, error) {
      this.room = room; this.error = error;
      this.outgoing = new Map();
      this.incoming = new Map();
      this.resume = new Map();
      this.offers = [];
      this.currentOffer = null;
      this.cards = new Map();
      this.hashCache = new Map();
      this.hasDesktop = typeof window.desktop?.transferHashFile === 'function' && typeof window.desktop?.transferPrepareIncoming === 'function';
      this.batch = 0;
      $('file-button').onclick = () => this.openSendDialog();
      $('send-file-input').onchange = event => { const file = event.target.files?.[0]; if (file) this.setChosenFile(file); event.target.value = ''; };
      $('send-file-submit').onclick = event => { event.preventDefault(); this.submitSend(); };
      $('send-file-form').onsubmit = event => { event.preventDefault(); this.submitSend(); };
      $('incoming-accept').onclick = () => this.acceptCurrentOffer();
      $('incoming-decline').onclick = () => this.declineCurrentOffer('declined');
      $('incoming-folder').onclick = () => this.chooseFolderForOffer();
      $('incoming-file-dialog').addEventListener('cancel', event => { event.preventDefault(); this.declineCurrentOffer('declined'); });
      $('send-file-dialog').addEventListener('close', () => { /* mantem o arquivo escolhido apenas enquanto o dialogo esta aberto */ this.chosen = null; this.paintSendDialog(); });
      room.addEventListener('transfer-connection', event => this.acceptConnection(event.detail));
      room.addEventListener('state', ({ detail }) => this.onRoomState(detail));
      room.addEventListener('members', () => { this.paintRecipients(); this.refreshButton(); });
      room.addEventListener('connected', () => { this.refreshButton(); });
      room.addEventListener('member-left', ({ detail }) => this.onMemberLeft(detail.id));
      // Arrastar e soltar um arquivo na janela.
      let dragDepth = 0;
      window.addEventListener('dragenter', event => { if (!this.canSend()) return; if (![...(event.dataTransfer?.types || [])].includes('Files')) return; event.preventDefault(); dragDepth++; $('drop-overlay').hidden = false; });
      window.addEventListener('dragover', event => { if (!this.canSend()) return; if ([...(event.dataTransfer?.types || [])].includes('Files')) event.preventDefault(); });
      window.addEventListener('dragleave', () => { if (dragDepth > 0) dragDepth--; if (dragDepth <= 0) { dragDepth = 0; $('drop-overlay').hidden = true; } });
      window.addEventListener('drop', event => {
        dragDepth = 0; $('drop-overlay').hidden = true;
        if (!this.canSend()) return;
        const file = event.dataTransfer?.files?.[0];
        if (!file) return;
        event.preventDefault();
        this.openSendDialog(file);
      });
      this.refreshButton();
    }
    activeRoom() { return ['host', 'guest'].includes(this.room.role) && ['waiting', 'connected'].includes(this.room.state); }
    canSend() { return this.activeRoom() && this.hasDesktop && this.otherMembers().length > 0; }
    otherMembers() { return this.room.list().filter(person => person.id !== this.room.peer?.id); }
    memberName(id) { return this.room.members.get(id)?.name || 'Participante'; }
    refreshButton() {
      const button = $('file-button');
      if (!button) return;
      const can = this.canSend();
      button.disabled = !can;
      button.title = !this.hasDesktop ? 'Transferência de arquivos grandes disponível no aplicativo para PC' : can ? 'Transferir arquivo grande (sem limite de tamanho)' : 'Entre em uma sala com outra pessoa para transferir arquivos';
    }
    onRoomState(state) {
      this.refreshButton();
      if (state === 'offline' || state === 'connecting') {
        for (const record of this.outgoing.values()) if (!['done', 'error', 'cancelled'].includes(record.status)) this.cancelOutgoing(record, state === 'offline' ? 'Você saiu da sala.' : 'Sala reiniciada.', false);
        for (const item of [...this.incoming.values()]) this.failIncoming(item, 'Conexão encerrada.', false);
        for (const key of [...this.resume.keys()]) this.expireResume(key);
        this.clearOffers();
        this.refreshButton();
      }
    }
    /* ---------------- envio ---------------- */
    openSendDialog(preset) {
      if (!this.hasDesktop) return this.error('A transferência de arquivos grandes está disponível no aplicativo para PC.');
      if (!this.canSend()) return this.error('Entre em uma sala com outra pessoa para transferir arquivos.');
      this.chosen = null; this.batch++;
      $('send-file-input').value = '';
      this.paintRecipients();
      this.paintSendDialog();
      if (preset) this.setChosenFile(preset);
      const dialog = $('send-file-dialog');
      if (!dialog.open) dialog.showModal();
    }
    setChosenFile(file) {
      this.chosen = file;
      this.batch++;
      const path = window.desktop.filePath?.(file) || '';
      const token = this.batch;
      this.paintSendDialog();
      $('send-file-info').textContent = `${file.name} · ${fmtBytes(file.size)} · lendo do disco e calculando SHA-256…`;
      const job = this.hasDesktop && path ? window.desktop.transferHashFile(path) : Promise.resolve({ ok: false });
      job.then(result => {
        if (token !== this.batch || this.chosen !== file) return;
        if (result?.ok) $('send-file-info').textContent = `${file.name} · ${fmtBytes(result.size)} · SHA-256 ${result.hash.slice(0, 12)}… (verificado ao final)`;
        else $('send-file-info').textContent = `${file.name} · ${fmtBytes(file.size)} · não foi possível ler o arquivo no disco.`;
        this.paintSendDialog();
      }).catch(() => { if (token === this.batch) $('send-file-info').textContent = `${file.name} · ${fmtBytes(file.size)}`; });
    }
    paintSendDialog() {
      const submit = $('send-file-submit');
      const hasRecipients = this.otherMembers().length > 0;
      submit.disabled = !this.chosen || !hasRecipients || !this.hasDesktop;
      if (!this.chosen) $('send-file-info').textContent = 'Nenhum arquivo escolhido. Qualquer tamanho; os dados vão direto para quem recebe.';
    }
    paintRecipients() {
      const select = $('send-file-recipient');
      if (!select) return;
      const previous = select.value;
      const others = this.otherMembers();
      select.replaceChildren();
      if (others.length > 1) { const option = document.createElement('option'); option.value = '*'; option.textContent = `Todos os participantes (${others.length})`; select.append(option); }
      for (const person of others) { const option = document.createElement('option'); option.value = person.id; option.textContent = person.name + (person.host ? ' · Host' : ''); select.append(option); }
      if ([...select.options].some(option => option.value === previous)) select.value = previous;
      if (!others.length) { const option = document.createElement('option'); option.value = ''; option.textContent = 'Ninguém na sala ainda'; select.append(option); }
      this.paintSendDialog();
    }
    async submitSend() {
      const file = this.chosen;
      if (!file) return;
      if (!this.canSend()) return this.error('Entre em uma sala com outra pessoa para transferir arquivos.');
      const target = $('send-file-recipient').value;
      if (!target) return;
      if (!file.size) return this.error('O arquivo está vazio.');
      if (file.size > MAX_SIZE) return this.error('Arquivo grande demais para este aplicativo.');
      const path = window.desktop.filePath?.(file) || '';
      if (!path) return this.error('Não foi possível localizar o arquivo no disco. Escolha-o novamente pelo botão.');
      const targets = target === '*' ? this.otherMembers().map(person => person.id) : [target];
      if (!targets.length) return;
      $('send-file-dialog').close();
      let shared = null;
      const hashJob = () => { if (!shared) shared = window.desktop.transferHashFile(path); return shared; };
      for (const peerId of targets) {
        const record = {
          transferId: crypto.randomUUID(), peerId, file, path, name: safeName(file.name), size: file.size, hash: '',
          sent: 0, status: 'preparing', conn: null, cancelled: false, attempts: 0, sharedHash: hashJob,
          startedAt: Date.now(), sampleAt: Date.now(), sampleBytes: 0, speed: 0, action: 'cancel'
        };
        this.outgoing.set(record.transferId, record);
        record.card = this.addCard('out', record.transferId, record.name, `Para ${this.memberName(peerId)}`);
        record.paint = () => this.paintOutgoing(record);
        procedure: {
          try {
            const digest = await record.sharedHash();
            if (record.cancelled) break procedure;
            if (!digest?.ok || !/^[a-f0-9]{64}$/.test(digest.hash)) throw new Error(digest?.error || 'Não foi possível ler o arquivo no disco.');
            if (digest.size !== record.size) throw new Error('O arquivo mudou de tamanho depois de escolhido.');
            record.hash = digest.hash;
            this.connectOutgoing(record);
          } catch (error) { this.failOutgoing(record, error.message || 'Falha ao preparar o arquivo.'); }
        }
      }
    }
    bindConnection(conn) {
      if (conn.__glupBound) return;
      conn.__glupBound = true;
      conn.on('data', data => this.onData(conn, data));
      conn.on('close', () => this.onConnClosed(conn));
      conn.on('error', () => this.onConnClosed(conn));
    }
    acceptConnection(conn) {
      this.bindConnection(conn);
      this.refreshButton();
    }
    onData(conn, data) {
      if (!conn || typeof conn !== 'object') return;
      if (data && typeof data === 'object' && !(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) {
        if (typeof data.type !== 'string' || typeof data.transferId !== 'string' || data.transferId.length > 80) return;
        this.onControl(conn, data);
        return;
      }
      const bytes = toBytes(data);
      if (!bytes) return;
      const item = [...this.incoming.values()].find(entry => entry.conn === conn && entry.active && entry.transferId);
      if (!item) return;
      this.enqueueChunk(item, bytes);
    }
    connectOutgoing(record) {
      if (record.cancelled) return;
      record.status = 'connecting'; record.conn = null; this.paintOutgoing(record);
      let conn;
      try { conn = this.room.connectTransfer(record.peerId); }
      catch (error) { return this.failOutgoing(record, error.message || 'Participante indisponível.'); }
      if (!conn) return this.failOutgoing(record, 'Participante indisponível.');
      record.conn = conn; this.bindConnection(conn);
      const timer = setTimeout(() => { if (record.conn === conn && !['sending', 'waiting', 'verifying'].includes(record.status) && record.status !== 'accepted') { try { conn.close(); } catch {} this.onConnClosed(conn); } }, 20000);
      record.openTimer = timer;
      const start = () => {
        if (record.conn !== conn) return;
        clearTimeout(timer); record.openTimer = null;
        record.status = 'waiting'; this.paintOutgoing(record);
        sendSafe(conn, { type: 'offer', transferId: record.transferId, name: record.name, size: record.size, hash: record.hash, retry: record.attempts > 0 });
      };
      if (conn.open) start(); else { conn.on('open', start); conn.on('error', () => { clearTimeout(timer); }); }
    }
    onControl(conn, message) {
      if (message.type === 'offer') return this.onOffer(conn, message);
      const outgoing = this.outgoing.get(message.transferId);
      if (outgoing && outgoing.peerId === conn.peer) {
        if (message.type === 'accept') {
          if (outgoing.status === 'sending' || outgoing.status === 'verifying') return;
          const offset = message.offset;
          if (outgoing.conn !== conn || !Number.isInteger(offset) || offset < 0 || offset > outgoing.size) { try { conn.close(); } catch {} return; }
          if (message.token && typeof message.token === 'string') outgoing.token = message.token;
          this.streamOutgoing(outgoing, offset);
          return;
        }
        if (message.type === 'decline') { this.failOutgoing(outgoing, message.reason === 'space' ? 'Sem espaço em disco no destinatário.' : message.reason === 'prepare' ? 'O destinatário não pôde preparar o arquivo.' : 'O destinatário recusou o arquivo.', false); try { conn.close(); } catch {} return; }
        if (message.type === 'done') {
          if (outgoing.status === 'done') return;
          if (message.ok === true) {
            outgoing.status = 'done'; outgoing.sent = outgoing.size; outgoing.action = 'none';
            this.paintOutgoing(outgoing); this.closeConn(conn);
          } else {
            this.failOutgoing(outgoing, message.reason === 'hash' ? 'Falha na verificação SHA-256 no destinatário. O arquivo parcial foi apagado.' : message.reason === 'size' ? 'O arquivo chegou com tamanho diferente. Tente novamente.' : 'Não foi possível salvar o arquivo no destinatário.', false);
            this.closeConn(conn);
          }
          return;
        }
        if (message.type === 'cancel') { this.failOutgoing(outgoing, 'O destinatário cancelou a transferência.', false); this.closeConn(conn); return; }
        return;
      }
      // Mensagens para uma transferencia recebida (cancelamento vindo de quem envia).
      const resume = this.resume.get(message.transferId);
      if (resume && resume.peerId === conn.peer) {
        if (message.type === 'cancel') {
          clearTimeout(resume.expiry);
          this.resume.delete(message.transferId);
          window.desktop.transferCancelIncoming({ token: resume.token }).catch(() => {});
          this.paintCard(resume.card, { status: 'error', text: 'Cancelada por quem enviou.' });
          this.refreshList();
        }
        return;
      }
      const item = this.incoming.get(message.transferId);
      if (item && item.peerId === conn.peer && item.conn === conn) {
        if (message.type === 'cancel') { this.failIncoming(item, 'Cancelada por quem enviou.', true); return; }
        if (message.type === 'complete') {
          item.chain = item.chain.then(() => this.finishIncoming(item, message)).catch(() => {});
        }
      }
    }
    async streamOutgoing(record, offset) {
      if (record.conn?.open !== true) return;
      clearTimeout(record.openTimer);
      const conn = record.conn;
      record.status = 'sending'; record.sent = offset; record.baseOffset = offset; record.baseTime = Date.now(); record.sampleBytes = offset; record.sampleAt = Date.now();
      this.paintOutgoing(record);
      try {
        while (record.sent < record.size) {
          if (record.cancelled || record.conn !== conn || !conn.open) return;
          const dc = conn.dataChannel;
          const buffered = (dc && typeof dc.bufferedAmount === 'number') ? dc.bufferedAmount : (typeof conn.bufferSize === 'number' ? conn.bufferSize : 0);
          if (buffered > HIGH_WATER) { await sleep(35); continue; }
          const end = Math.min(record.size, record.sent + CHUNK);
          const buffer = await record.file.slice(record.sent, end).arrayBuffer();
          if (record.cancelled || record.conn !== conn || !conn.open) return;
          conn.send(buffer);
          record.sent = end;
          this.paintOutgoing(record);
        }
        if (record.cancelled || record.conn !== conn) return;
        record.status = 'verifying'; this.paintOutgoing(record);
        sendSafe(conn, { type: 'complete', transferId: record.transferId, size: record.size, hash: record.hash });
      } catch (error) {
        if (record.cancelled) return;
        this.pauseOutgoing(record, 'Falha ao ler ou enviar o arquivo.');
      }
    }
    paintOutgoing(record) {
      const size = record.size || 1;
      let percent = record.size ? Math.min(100, Math.floor(record.sent / record.size * 100)) : 0;
      const now = Date.now();
      if (record.status === 'sending') {
        if (now - record.sampleAt >= 500) {
          record.speed = Math.max(0, (record.sent - record.sampleBytes) * 1000 / (now - record.sampleAt));
          record.sampleBytes = record.sent; record.sampleAt = now;
        }
      }
      let text, title = `Para ${this.memberName(record.peerId)}`, tone = '';
      if (record.status === 'preparing') text = 'Calculando SHA-256 no disco…';
      else if (record.status === 'connecting') text = record.attempts ? `Reconectando… (tentativa ${record.attempts})` : 'Conectando ao participante…';
      else if (record.status === 'waiting') text = record.attempts ? 'Aguardando o destinatário retomar…' : 'Aguardando o destinatário aceitar…';
      else if (record.status === 'sending') {
        const remaining = record.speed > 0 ? (record.size - record.sent) / record.speed : NaN;
        text = `${fmtBytes(record.sent)} de ${fmtBytes(record.size)} · ${fmtBytes(record.speed)}/s · restam ${fmtEta(remaining)}`;
      } else if (record.status === 'verifying') text = 'Conferindo SHA-256 no destinatário…';
      else if (record.status === 'paused') { text = record.message || 'Conexão caiu. Retomando do ponto em que parou…'; tone = 'warn'; }
      else if (record.status === 'done') { text = `Enviado e verificado · ${fmtBytes(record.size)} · SHA-256 confere`; percent = 100; tone = 'ok'; }
      else if (record.status === 'error') { text = record.message || 'Falha na transferência.'; tone = 'bad'; }
      else if (record.status === 'cancelled') { text = record.message || 'Envio cancelado.'; tone = 'warn'; }
      else text = '';
      const action = record.cancelled || ['done'].includes(record.status) ? 'none' : record.status === 'paused' ? 'resume' : record.status === 'error' ? 'none' : 'cancel';
      this.paintCard(record.card, { percent, text, title, tone, action, onAction: () => action === 'resume' ? this.resumeOutgoing(record) : this.cancelOutgoing(record, 'Envio cancelado.') });
    }
    resumeOutgoing(record) {
      if (record.cancelled || record.status !== 'paused') return;
      record.attempts++;
      record.status = 'connecting';
      this.connectOutgoing(record);
    }
    pauseOutgoing(record, message) {
      if (record.cancelled || ['done', 'error', 'cancelled'].includes(record.status)) return;
      clearTimeout(record.openTimer); record.openTimer = null;
      const conn = record.conn; record.conn = null;
      if (conn) { try { conn.close(); } catch {} }
      if (this.outgoing.get(record.transferId) !== record) return;
      if (record.attempts < 2) {
        record.attempts++;
        record.status = 'paused'; record.message = `${message || 'Conexão interrompida.'} Retomando (tentativa ${record.attempts})…`;
        this.paintOutgoing(record);
        setTimeout(() => { const current = record.conn; if (!record.cancelled && record.status === 'paused' && record.conn === current) this.connectOutgoing(record); }, 1200 + record.attempts * 600);
      } else {
        record.status = 'paused'; record.message = `${message || 'Conexão interrompida.'} Toque em Retomar para continuar de onde parou.`;
        this.paintOutgoing(record);
      }
    }
    cancelOutgoing(record, message = 'Envio cancelado.', notify = true) {
      if (record.cancelled || ['done', 'error', 'cancelled'].includes(record.status)) return;
      record.cancelled = true; record.status = 'cancelled'; record.message = message;
      clearTimeout(record.openTimer); record.openTimer = null;
      const conn = record.conn; record.conn = null;
      if (conn) { if (notify) sendSafe(conn, { type: 'cancel', transferId: record.transferId }); try { conn.close(); } catch {} }
      this.paintOutgoing(record);
    }
    failOutgoing(record, message, notify = true) {
      if (['done', 'error', 'cancelled'].includes(record.status)) return;
      record.status = 'error'; record.message = message;
      clearTimeout(record.openTimer); record.openTimer = null;
      const conn = record.conn; record.conn = null;
      if (conn) { if (notify) sendSafe(conn, { type: 'cancel', transferId: record.transferId }); try { conn.close(); } catch {} }
      this.paintOutgoing(record);
    }
    closeConn(conn) { try { conn?.close(); } catch {} }
    onConnClosed(conn) {
      for (const record of this.outgoing.values()) {
        if (record.conn === conn) {
          if (['connecting', 'waiting', 'sending', 'verifying'].includes(record.status)) this.pauseOutgoing(record, 'Conexão interrompida.');
        }
      }
      for (const item of [...this.incoming.values()]) {
        if (item.conn === conn) this.pauseIncoming(item);
      }
      if (this.currentOffer?.conn === conn) { this.currentOffer = null; this.safeCloseDialog(); this.showNextOffer(); }
      this.offers = this.offers.filter(offer => offer.conn !== conn);
    }
    onMemberLeft(id) {
      for (const record of this.outgoing.values()) if (record.peerId === id && !['done', 'error', 'cancelled'].includes(record.status)) this.failOutgoing(record, `${this.memberName(id)} saiu da sala.`, false);
      for (const item of [...this.incoming.values()]) if (item.peerId === id) this.failIncoming(item, 'Quem enviou saiu da sala.', false);
      for (const [key, entry] of [...this.resume]) if (entry.peerId === id) this.expireResume(key);
      this.offers = this.offers.filter(offer => offer.conn.peer !== id);
      this.paintRecipients();
    }
    /* ---------------- recebimento ---------------- */
    onOffer(conn, message) {
      const { transferId, name, size, hash } = message;
      if (!/^[a-zA-Z0-9-]{8,64}$/.test(transferId)) return;
      if (typeof name !== 'string' || !name || name.length > 240) return;
      if (!Number.isInteger(size) || size <= 0 || size > MAX_SIZE) return;
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) return;
      if (!this.room.members.has(conn.peer)) { this.declineConn(conn, transferId, 'not-member'); return; }
      const offer = { transferId, name: safeName(name), size, hash };
      const resume = this.resume.get(transferId);
      if (resume) {
        if (resume.peerId !== conn.peer || resume.offer.hash !== hash || resume.offer.size !== size) { this.declineConn(conn, transferId, 'invalid-resume'); return; }
        this.reattachResume(conn, offer, resume).catch(() => {});
        return;
      }
      if (this.offers.length >= 4 || [...this.incoming.values()].some(item => item.peerId === conn.peer) || this.offers.some(existing => existing.conn.peer === conn.peer)) { this.declineConn(conn, transferId, 'busy'); return; }
      this.offers.push({ conn, offer });
      this.showNextOffer();
    }
    async reattachResume(conn, offer, resume) {
      clearTimeout(resume.expiry);
      try {
        await window.desktop.transferAcceptIncoming({ token: resume.token, resume: true, offset: resume.received });
      } catch { this.declineConn(conn, offer.transferId, 'resume'); return; }
      const item = { ...resume, conn, offer, active: true, chain: Promise.resolve(), pausedAt: 0 };
      this.removeFromResume(offer.transferId);
      this.incoming.set(offer.transferId, item);
      this.bindConnection(conn);
      if (!sendSafe(conn, { type: 'accept', transferId: offer.transferId, token: item.token, offset: item.received, resumed: true })) { this.pauseIncoming(item); return; }
      this.paintIncoming(item);
    }
    async showNextOffer() {
      if (this.currentOffer || !this.offers.length) return;
      const next = this.offers.shift();
      this.currentOffer = next;
      next.folder = '';
      const dialog = $('incoming-file-dialog');
      $('incoming-file-info').textContent = `${next.offer.name} · ${fmtBytes(next.offer.size)}`;
      $('incoming-folder').disabled = true; $('incoming-accept').disabled = true;
      $('incoming-space').hidden = true;
      const sender = $('incoming-sender'); sender.replaceChildren();
      const person = this.room.members.get(next.conn.peer) || { name: 'Participante' };
      sender.append(Glup.avatar(person));
      const who = document.createElement('div'); const strong = document.createElement('strong'); strong.textContent = person.name; const small = document.createElement('small'); small.textContent = 'quer enviar um arquivo direto para você'; who.append(strong, small); sender.append(who);
      $('incoming-destination').textContent = 'Preparando destino…';
      if (!dialog.open) dialog.showModal();
      try {
        next.prep = await window.desktop.transferPrepareIncoming({ name: next.offer.name, size: next.offer.size, folder: next.folder });
      } catch (error) {
        if (this.currentOffer === next) { this.currentOffer = null; this.safeCloseDialog(); this.declineConn(next.conn, next.offer.transferId, 'prepare'); this.showNextOffer(); }
        return;
      }
      if (this.currentOffer !== next) { window.desktop.transferCancelIncoming({ token: next.prep.token }).catch(() => {}); return; }
      this.paintOfferSpace(next);
      $('incoming-folder').disabled = false; $('incoming-accept').disabled = !next.prep.enough;
      if (!dialog.open) dialog.showModal();
    }
    paintOfferSpace(next) {
      const prep = next.prep;
      $('incoming-destination').textContent = `Salvar em: ${prep.folder}${prep.finalName && prep.finalName !== next.offer.name ? ' (como ' + prep.finalName + ')' : ''}`;
      const space = $('incoming-space');
      if (prep.enough) {
        space.hidden = true;
        $('incoming-accept').disabled = false;
      } else {
        space.hidden = false;
        space.textContent = `Espaço insuficiente em ${prep.folder}: livre ${fmtBytes(prep.free)}, necessário ${fmtBytes(prep.size)}. Escolha outra pasta para aceitar.`;
        $('incoming-accept').disabled = true;
      }
    }
    async chooseFolderForOffer() {
      const next = this.currentOffer; if (!next) return;
      let folder = null;
      try { folder = await window.desktop.transferChooseFolder(); } catch {}
      if (!folder || this.currentOffer !== next) return;
      const old = next.prep?.token;
      try {
        next.prep = await window.desktop.transferPrepareIncoming({ name: next.offer.name, size: next.offer.size, folder });
        next.folder = folder;
        if (old) window.desktop.transferCancelIncoming({ token: old }).catch(() => {});
        this.paintOfferSpace(next);
      } catch { this.error('Não foi possível usar essa pasta.'); }
    }
    safeCloseDialog() { const dialog = $('incoming-file-dialog'); if (dialog.open) dialog.close(); }
    async acceptCurrentOffer() {
      const next = this.currentOffer; if (!next || !next.prep) return;
      if (!next.prep.enough) return;
      this.currentOffer = null; this.safeCloseDialog();
      try { await window.desktop.transferAcceptIncoming({ token: next.prep.token }); }
      catch { this.declineConn(next.conn, next.offer.transferId, 'prepare'); this.showNextOffer(); return; }
      const item = {
        transferId: next.offer.transferId, conn: next.conn, peerId: next.conn.peer, offer: next.offer, token: next.prep.token,
        received: 0, active: true, chain: Promise.resolve(), startedAt: Date.now(), sampleAt: Date.now(), sampleBytes: 0, speed: 0
      };
      this.incoming.set(item.transferId, item);
      this.bindConnection(next.conn);
      item.card = this.addCard('in', item.transferId, next.offer.name, `De ${this.memberName(item.peerId)} · ${fmtBytes(next.offer.size)}`);
      this.paintIncoming(item);
      if (!sendSafe(next.conn, { type: 'accept', transferId: item.transferId, token: item.token, offset: 0 })) this.pauseIncoming(item);
      this.showNextOffer();
    }
    declineCurrentOffer(reason = 'declined') {
      const next = this.currentOffer; if (!next) return;
      this.currentOffer = null; this.safeCloseDialog();
      if (next.prep?.token) window.desktop.transferCancelIncoming({ token: next.prep.token }).catch(() => {});
      this.declineConn(next.conn, next.offer.transferId, reason);
      this.showNextOffer();
    }
    declineConn(conn, transferId, reason) { sendSafe(conn, { type: 'decline', transferId, reason }); setTimeout(() => { try { conn.close(); } catch {} }, 400); }
    clearOffers() {
      for (const offer of this.offers) { if (offer.prep?.token) window.desktop?.transferCancelIncoming?.({ token: offer.prep.token }).catch(() => {}); this.declineConn(offer.conn, offer.offer.transferId, 'room-closed'); }
      this.offers = [];
      if (this.currentOffer) { const next = this.currentOffer; this.currentOffer = null; if (next.prep?.token) window.desktop?.transferCancelIncoming?.({ token: next.prep.token }).catch(() => {}); this.declineConn(next.conn, next.offer.transferId, 'room-closed'); }
      this.safeCloseDialog();
    }
    enqueueChunk(item, bytes) {
      if (!item.active) return;
      if (bytes.byteLength === 0 || bytes.byteLength > 2 * 1024 * 1024) { item.chain = item.chain.then(() => this.failIncoming(item, 'Bloco inválido recebido.')); return; }
      item.chain = item.chain.then(async () => {
        if (!item.active || this.incoming.get(item.transferId) !== item) return;
        if (item.received + bytes.byteLength > item.offer.size) { await this.failIncoming(item, 'O arquivo recebido excede o tamanho anunciado.'); return; }
        try { await window.desktop.transferAppendIncoming({ token: item.token, offset: item.received, data: bytes }); }
        catch (error) { await this.failIncoming(item, 'Falha ao gravar no disco: ' + (error?.message || 'erro')); return; }
        item.received += bytes.byteLength;
        this.paintIncoming(item);
      }).catch(() => {});
    }
    paintIncoming(item) {
      const size = item.offer.size || 1;
      const percent = Math.min(100, Math.floor(item.received / size * 100));
      const now = Date.now();
      if (item.active && now - item.sampleAt >= 500) { item.speed = Math.max(0, (item.received - item.sampleBytes) * 1000 / (now - item.sampleAt)); item.sampleBytes = item.received; item.sampleAt = now; }
      const remaining = item.speed > 0 ? (size - item.received) / item.speed : NaN;
      this.paintCard(item.card, {
        percent, tone: '', action: 'cancel', onAction: () => this.cancelIncoming(item),
        text: `${fmtBytes(item.received)} de ${fmtBytes(item.offer.size)} · ${fmtBytes(item.speed)}/s · restam ${fmtEta(remaining)}`
      });
    }
    async finishIncoming(item, message) {
      if (this.incoming.get(item.transferId) !== item || !item.active) return;
      if (message.size !== item.offer.size || message.hash !== item.offer.hash || item.received !== item.offer.size) {
        await this.failIncoming(item, 'A verificação não confere: tamanho recebido difere do anunciado.');
        return;
      }
      let result;
      try { result = await window.desktop.transferFinalizeIncoming({ token: item.token, size: item.offer.size, hash: item.offer.hash }); }
      catch { result = { ok: false, reason: 'rename' }; }
      item.active = false;
      this.incoming.delete(item.transferId);
      if (result.ok) {
        item.status = 'done';
        this.paintCard(item.card, { percent: 100, tone: 'ok', action: 'folder', text: `Salvo em ${result.path} · SHA-256 conferido`, onAction: () => window.desktop.transferShowInFolder?.(result.path)?.catch?.(() => {}) });
        sendSafe(item.conn, { type: 'done', transferId: item.transferId, ok: true });
        this.room.emit('transfer-complete', { sender: item.peerId });
        setTimeout(() => { try { item.conn.close(); } catch {} }, 300);
      } else {
        item.status = 'error';
        const text = result.reason === 'hash' ? 'SHA-256 não confere. O arquivo parcial foi apagado.' : result.reason === 'size' ? 'Tamanho recebido difere do anunciado. O parcial foi apagado.' : result.reason === 'rename' ? 'Não foi possível salvar o arquivo na pasta de destino.' : 'Metadados inválidos. O parcial foi apagado.';
        this.paintCard(item.card, { tone: 'bad', action: 'none', text });
        sendSafe(item.conn, { type: 'done', transferId: item.transferId, ok: false, reason: result.reason || 'invalid' });
        setTimeout(() => { try { item.conn.close(); } catch {} }, 300);
      }
    }
    pauseIncoming(item) {
      if (!item.active || this.incoming.get(item.transferId) !== item) return;
      const conn = item.conn; item.conn = null; item.active = false;
      this.incoming.delete(item.transferId);
      if (conn) { try { conn.close(); } catch {} }
      const entry = { ...item, active: false, chain: Promise.resolve(), expiry: null };
      entry.expiry = setTimeout(() => this.expireResume(item.transferId), RESUME_TTL);
      this.resume.set(item.transferId, entry);
      this.paintCard(item.card, { tone: 'warn', action: 'cancel', onAction: () => this.expireResume(item.transferId, true), percent: Math.floor(item.received / item.offer.size * 100), text: `Conexão caiu em ${fmtBytes(item.received)} de ${fmtBytes(item.offer.size)}. Parcial guardado por 2 min; quem envia pode retomar.` });
    }
    removeFromResume(transferId) { const entry = this.resume.get(transferId); if (entry) clearTimeout(entry.expiry); this.resume.delete(transferId); return entry; }
    expireResume(transferId, byUser = false) {
      const entry = this.removeFromResume(transferId); if (!entry) return;
      window.desktop?.transferCancelIncoming?.({ token: entry.token }).catch(() => {});
      entry.status = 'error';
      this.paintCard(entry.card, { tone: 'warn', action: 'none', text: byUser ? 'Recebimento cancelado. O arquivo parcial foi apagado.' : 'Tempo para retomar esgotado. O arquivo parcial foi apagado.' });
    }
    async cancelIncoming(item) {
      if (this.resume.has(item.transferId)) { this.expireResume(item.transferId, true); sendSafe(item.conn, { type: 'cancel', transferId: item.transferId }); return; }
      if (this.incoming.get(item.transferId) !== item) return;
      item.active = false; this.incoming.delete(item.transferId);
      await this.failIncoming(item, 'Recebimento cancelado. O parcial foi apagado.', true);
    }
    async failIncoming(item, message, notifySender = true) {
      if (!item) return;
      item.active = false;
      if (this.incoming.get(item.transferId) === item) this.incoming.delete(item.transferId);
      if (this.resume.has(item.transferId)) { clearTimeout(this.resume.get(item.transferId).expiry); this.resume.delete(item.transferId); }
      if (notifySender && item.conn) { sendSafe(item.conn, { type: 'cancel', transferId: item.transferId }); }
      try { await window.desktop?.transferCancelIncoming?.({ token: item.token }); } catch {}
      this.paintCard(item.card, { tone: 'bad', action: 'none', text: message });
      setTimeout(() => { try { item.conn?.close(); } catch {} }, 200);
    }
    /* ---------------- cartoes ---------------- */
    addCard(direction, id, name, subtitle) {
      const list = $('transfer-list');
      const card = document.createElement('article');
      card.className = 'transfer-card ' + direction;
      card.dataset.transfer = id;
      const top = document.createElement('div'); top.className = 'transfer-top';
      const title = document.createElement('strong'); title.textContent = (direction === 'out' ? '↑ ' : '↓ ') + name;
      const pct = document.createElement('span'); pct.className = 'transfer-pct'; pct.textContent = '0%';
      top.append(title, pct);
      const sub = document.createElement('small'); sub.className = 'transfer-sub'; sub.textContent = subtitle;
      const bar = document.createElement('progress'); bar.max = 100; bar.value = 0;
      const bottom = document.createElement('div'); bottom.className = 'transfer-bottom';
      const meta = document.createElement('span'); meta.className = 'transfer-meta'; meta.textContent = 'Preparando…';
      const action = document.createElement('button'); action.type = 'button'; action.className = 'transfer-action'; action.textContent = 'Cancelar';
      bottom.append(meta, action);
      card.append(top, sub, bar, bottom);
      list.append(card);
      list.hidden = false;
      const data = { card, pct, bar, meta, sub, action, onAction: null, title };
      this.cards.set(id, data);
      action.onclick = () => { try { data.onAction?.(); } catch {} };
      // Limita o historico visual a 12 cartoes.
      while (list.children.length > 12) { const first = list.firstElementChild; this.cards.delete(first.dataset.transfer); first.remove(); }
      return data;
    }
    paintCard(data, state) {
      if (!data) return;
      if (state.percent != null) { data.bar.value = state.percent; data.pct.textContent = Math.round(state.percent) + '%'; }
      if (state.text != null) data.meta.textContent = state.text;
      if (state.title != null) data.sub.textContent = state.title;
      data.card.classList.toggle('ok', state.tone === 'ok');
      data.card.classList.toggle('warn', state.tone === 'warn');
      data.card.classList.toggle('bad', state.tone === 'bad');
      if (state.onAction) data.onAction = state.onAction;
      const action = state.action || 'none';
      data.action.hidden = action === 'none';
      data.action.textContent = action === 'resume' ? 'Retomar' : action === 'folder' ? 'Mostrar na pasta' : 'Cancelar';
      data.action.classList.toggle('primary', action === 'resume' || action === 'folder');
    }
    refreshList() { const list = $('transfer-list'); if (list && !list.children.length) list.hidden = true; }
  }
  Glup.BigFiles = BigFiles;
})();
