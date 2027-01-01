/* Sala em estrela para controle: o host autentica a origem, aprova entradas e distribui o estado.
   Mídia e arquivos grandes vão direto de participante para participante por WebRTC/PeerJS. */
(() => {
  const ICE = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:80?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }
  ];
  const MAX_VIEWERS = 10;
  const MAX_PENDING = 3;
  const PROTOCOL = 4;
  const PENDING_TIMEOUT = 60000;
  const REACTIONS = ['👍', '💜', '😂', '😮', '🎉', '👏'];
  const MESSAGE_ID = /^[a-zA-Z0-9_-]{6,64}$/;
  const cleanReply = value => {
    if (!value || typeof value !== 'object' || !MESSAGE_ID.test(value.id || '')) return null;
    if (typeof value.name !== 'string' || typeof value.text !== 'string') return null;
    const name = value.name.trim().slice(0, 24) || 'Participante';
    const text = value.text.trim().slice(0, 140);
    return text ? { id: value.id, name, text } : null;
  };

  const imageOK = (value, max = 50000) => typeof value === 'string' && value.length <= max && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
  const cleanProfile = value => ({
    name: typeof value?.name === 'string' ? value.name.trim().slice(0, 24) || 'Visitante' : 'Visitante',
    photo: imageOK(value?.photo, 60000) ? value.photo : ''
  });
  const randomHex = bytes => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), b => b.toString(16).padStart(2, '0')).join('');
  const randomCode = () => String(crypto.getRandomValues(new Uint16Array(1))[0] % 10000).padStart(4, '0');
  const randomFullRoom = () => 'glup-' + randomHex(6);
  const parseShortCode = value => {
    const raw = String(value || '').trim();
    if (!raw) return null;
    const compact = raw.replace(/\s+/g, '');
    if (!/^#?\d{4}$/.test(compact)) return null;
    return 'glup-' + compact.replace(/^#/, '');
  };
  const parseRoom = value => {
    const raw = String(value || '').trim();
    const short = parseShortCode(raw);
    if (short) return short;
    const id = raw.toLowerCase().replace(/^glupstreamxd:\/\//, '').replace(/\/$/, '');
    return /^glup-[a-z0-9]{4,32}$/.test(id) ? id : null;
  };
  const shortCodeOf = id => {
    const match = /^glup-(\d{4})$/.exec(String(id || ''));
    return match ? '#' + match[1] : null;
  };
  const clientId = () => {
    try {
      let id = localStorage.getItem('glup-client-id');
      if (!/^[a-f0-9-]{20,64}$/i.test(id || '')) {
        id = crypto.randomUUID();
        localStorage.setItem('glup-client-id', id);
      }
      return id;
    } catch { return 'anon-' + randomHex(8); }
  };
  // Códigos curtos têm só 4 dígitos: limita tentativas erradas feitas neste aparelho.
  const CODE_FAILS_KEY = 'glup-code-fails-v1';
  const MAX_CODE_FAILS = 5, CODE_FAIL_WINDOW = 10 * 60 * 1000;
  const codeFails = () => {
    try { const list = JSON.parse(localStorage.getItem(CODE_FAILS_KEY) || '[]'); return Array.isArray(list) ? list.filter(t => Number.isFinite(t)) : []; } catch { return []; }
  };
  const recentCodeFails = (now = Date.now()) => codeFails().filter(t => now - t < CODE_FAIL_WINDOW);
  const safeStream = value => {
    if (!value || typeof value !== 'object') return null;
    const id = typeof value.id === 'string' && /^[a-zA-Z0-9:_-]{6,80}$/.test(value.id) ? value.id : null;
    if (!id) return null;
    return {
      id,
      hasAudio: value.hasAudio === true,
      title: typeof value.title === 'string' ? value.title.slice(0, 80) : '',
      quality: value.quality === 'low' ? 'low' : 'high',
      startedAt: Number.isFinite(value.startedAt) ? value.startedAt : Date.now()
    };
  };

  class Room extends EventTarget {
    constructor() {
      super();
      this.links = new Map();
      this.members = new Map();
      this.profile = cleanProfile({ name: 'Visitante' });
      this.state = 'offline';
      this.generation = 0;
      this.role = null;
      this.peer = null;
      this.payload = { sent: 0, received: 0 };
      this.remoteStreams = new Map();
      this.streams = new Map();
      this.pending = new Map();
      this.blockedClients = new Set();
      this.clientId = clientId();
      this.roomId = null;
      this.shortCode = true;
    }
    emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
    status(state) { this.state = state; this.emit('state', state); }
    get conn() { return this.role === 'guest' ? this.links.get(this.target)?.conn : undefined; }
    get remote() { return this.role === 'guest' ? this.target : [...this.links.values()].find(link => link.ready)?.conn?.peer; }
    get viewerCount() { return [...this.links.values()].filter(link => link.ready).length; }
    get code() { return shortCodeOf(this.roomId) || this.roomId || ''; }
    list() { return [...this.members.values()]; }
    setProfile(profile) {
      this.profile = cleanProfile(profile);
      if (this.role === 'host' && this.peer?.id) {
        this.members.set(this.peer.id, { id: this.peer.id, ...this.profile, host: true });
        this.roster();
      } else if (this.state === 'connected' || this.role === 'guest') this.send({ type: 'profile', profile: this.profile });
    }
    start(role, target, password = '') {
      this.leave();
      this.blocked = new Set();
      this.blockedClients = new Set();
      this.pending = new Map();
      this.streams = new Map();
      this.remoteStreams = new Map();
      this.password = String(password).slice(0, 64);
      this.salt = crypto.randomUUID();
      this.sessionSecret = null;
      this.expectedSecret = null;
      this.role = role;
      this.target = target;
      this.roomId = null;
      this.shortCode = true;
      this.payload = { sent: 0, received: 0 };
      this.startedAt = Date.now();
      this.authFails = [];
      this.authPausedUntil = 0;
      this.clientAuthFails = new Map();
      this.status('connecting');
      const epoch = this.generation;
      this.authKey = role === 'host' && this.password ? passwordKey(this.password, this.salt) : null;
      this.heartbeat = setInterval(() => this.pingLinks(epoch), 2000);
      if (role === 'host') this.startHost(epoch);
      else this.startGuest(epoch, target);
    }
    startHost(epoch, attempt = 0) {
      if (epoch !== this.generation) return;
      let id;
      if (attempt >= 20) {
        id = randomFullRoom();
        this.shortCode = false;
      } else {
        id = 'glup-' + randomCode();
        this.shortCode = true;
      }
      const peer = new Peer(id, { host: '0.peerjs.com', port: 443, secure: true, path: '/', config: { iceServers: ICE, iceTransportPolicy: 'all' }, debug: 0 });
      this.peer = peer;
      let opened = false;
      this.initialTimer = setTimeout(() => {
        if (epoch === this.generation && this.state === 'connecting') this.fail('Não foi possível conectar ao servidor. Verifique sua internet.');
      }, 20000);
      peer.on('open', peerId => {
        if (epoch !== this.generation) return;
        opened = true;
        this.roomId = peerId;
        this.sessionSecret = randomHex(24);
        clearTimeout(this.initialTimer);
        clearInterval(this.brokerRetry);
        this.brokerRetry = null;
        clearTimeout(this.brokerDeadline);
        this.emit('room', peerId);
        if (attempt >= 20) this.emit('code-fallback', 'Não foi possível sortear um código curto livre. Use o convite completo.');
        this.members.set(peerId, { id: peerId, ...this.profile, host: true });
        this.roster();
        this.status('waiting');
      });
      peer.on('connection', conn => {
        if (epoch !== this.generation) return conn.close();
        if (conn.metadata?.kind === 'transfer') return this.acceptTransfer(conn);
        if (this.role !== 'host') return conn.close();
        if (conn.metadata?.protocol !== PROTOCOL) {
          return this.rejectConn(conn, 'Atualize o aplicativo para entrar nesta sala.');
        }
        if (this.blocked.has(conn.peer) || this.links.has(conn.peer)) {
          return this.rejectConn(conn, this.blocked.has(conn.peer) ? 'Você foi removido desta sala pelo host.' : 'Sala cheia: o limite é de 10 espectadores.');
        }
        if (this.viewerCount >= MAX_VIEWERS) return this.rejectConn(conn, 'Sala cheia: o limite é de 10 espectadores.');
        if (this.links.size >= MAX_VIEWERS + MAX_PENDING + 2) return this.rejectConn(conn, 'O host está ocupado, tente de novo.');
        this.bind(conn);
      });
      peer.on('call', call => this.handleCall(call));
      peer.on('disconnected', () => { if (epoch === this.generation) this.reconnectBroker(); });
      peer.on('error', error => {
        if (epoch !== this.generation) return;
        if (!opened && error.type === 'unavailable-id' && attempt < 21) {
          clearTimeout(this.initialTimer);
          try { peer.destroy(); } catch {}
          if (this.peer === peer) this.peer = null;
          return this.startHost(epoch, attempt + 1);
        }
        if (this.recovery) return;
        const active = [...this.links.values()].some(link => link.ready);
        if (active && ['network', 'server-error', 'socket-error', 'socket-closed'].includes(error.type)) return this.reconnectBroker();
        if (active) return this.emit('error', 'Falha em uma conexão. Os demais participantes continuam na sala.');
        this.fail(error.type === 'unavailable-id' ? 'Não foi possível reservar um código para a sala. Tente novamente.' : 'Não foi possível conectar ao servidor. Verifique sua internet.');
      });
    }
    startGuest(epoch) {
      if (shortCodeOf(this.target)) {
        const fails = recentCodeFails();
        if (fails.length >= MAX_CODE_FAILS) {
          const wait = Math.max(1, Math.ceil((Math.min(...fails) + CODE_FAIL_WINDOW - Date.now()) / 1000));
          return this.fail(`Muitas tentativas com códigos errados. Aguarde ${wait} segundos antes de tentar novamente.`);
        }
      }
      const peer = this.peer = new Peer(undefined, { host: '0.peerjs.com', port: 443, secure: true, path: '/', config: { iceServers: ICE, iceTransportPolicy: 'all' }, debug: 0 });
      this.initialTimer = setTimeout(() => {
        if (epoch === this.generation && this.state === 'connecting') this.fail('Não foi possível conectar ao servidor. Verifique sua internet.');
      }, 20000);
      peer.on('open', () => {
        if (epoch !== this.generation) return;
        clearTimeout(this.initialTimer);
        this.emit('room', this.target);
        if (!this.links.has(this.target)) this.dial();
      });
      peer.on('connection', conn => {
        if (epoch !== this.generation) return conn.close();
        if (conn.metadata?.kind === 'transfer') return this.acceptTransfer(conn);
        return conn.close();
      });
      peer.on('call', call => this.handleCall(call));
      peer.on('disconnected', () => { if (epoch === this.generation) this.reconnectBroker(); });
      peer.on('error', error => {
        if (epoch !== this.generation || this.recovery) return;
        const active = [...this.links.values()].some(link => link.ready);
        if (active && ['network', 'server-error', 'socket-error', 'socket-closed'].includes(error.type)) return this.reconnectBroker();
        if (error.type === 'peer-unavailable') {
          if (shortCodeOf(this.target)) {
            try { localStorage.setItem(CODE_FAILS_KEY, JSON.stringify([...recentCodeFails(), Date.now()])); } catch {}
            const left = Math.max(0, MAX_CODE_FAILS - recentCodeFails().length);
            return this.fail(left > 0 ? `Não existe sala com esse código. Tentativas restantes: ${left}.` : 'Não existe sala com esse código. Muitas tentativas erradas; aguarde alguns minutos.');
          }
          return this.fail('Sala não encontrada. Confira o convite com o host.');
        }
        if (active) return this.emit('error', 'Falha em uma conexão. Os demais participantes continuam na sala.');
        this.fail('Não foi possível conectar ao servidor. Verifique sua internet.');
      });
    }
    handleCall(call) {
      const kind = call.metadata?.kind;
      const link = this.links.get(call.peer);
      if (this.role === 'host' && kind === 'voice') {
        if (link?.ready) this.emit('voice-call', call);
        else call.close();
        return;
      }
      if (kind === 'screen') {
        const meta = call.metadata || {};
        const stream = this.remoteStreams.get(meta.streamId);
        const validId = typeof meta.streamId === 'string' && /^[a-zA-Z0-9:_-]{6,80}$/.test(meta.streamId);
        // Qualquer participante aprovado pode transmitir; a chamada chega direto pelo WebRTC.
        const allowed = validId && this.members.has(call.peer) && meta.protocol === PROTOCOL && meta.sessionSecret === this.sessionSecret && (!stream || stream.ownerId === call.peer);
        if (!allowed) return call.close();
        if (!stream) {
          const info = { id: meta.streamId, hasAudio: meta.hasAudio === true, title: typeof meta.title === 'string' ? meta.title.slice(0, 80) : '', quality: meta.quality === 'low' ? 'low' : 'high', startedAt: Number.isFinite(meta.startedAt) ? meta.startedAt : Date.now(), ownerId: call.peer };
          this.remoteStreams.set(info.id, info);
          this.emit('stream-start', info);
        }
        return this.emit('call', call);
      }
      call.close();
    }
    callStream(peerId, stream, meta = {}) {
      if (!this.peer?.open || !this.sessionSecret || !this.members.has(peerId) || peerId === this.peer.id) return null;
      try {
        return this.peer.call(peerId, stream, { metadata: { ...meta, kind: 'screen', protocol: PROTOCOL, sessionSecret: this.sessionSecret, hasAudio: meta.hasAudio === true, title: String(meta.title || '').slice(0, 80), quality: meta.quality === 'low' ? 'low' : 'high', startedAt: meta.startedAt || Date.now() } });
      } catch { return null; }
    }
    bind(conn) {
      const epoch = this.generation;
      const link = { conn, ready: false, lastSeen: Date.now(), profile: cleanProfile(null), rate: [], lastSticker: 0, lastProfile: 0, authFails: 0, clientId: null, pending: null };
      this.links.set(conn.peer, link);
      const current = () => epoch === this.generation && this.links.get(conn.peer) === link;
      link.timer = setTimeout(() => {
        if (current() && !link.ready) {
          this.drop(conn.peer, true);
          if (this.role === 'guest' && !this.recovery) this.fail('A sala não respondeu. Verifique a rede ou se o host está na versão mais recente.');
        }
      }, this.recovery ? 5000 : 20000);
      conn.on('open', () => {
        if (!current()) return;
        if (this.role === 'guest') {
          const hello = { type: 'hello', protocol: PROTOCOL, profile: this.profile, clientId: this.clientId };
          if (this.expectedSecret) hello.sessionSecret = this.expectedSecret;
          this.rawSend(conn, hello);
        }
      });
      conn.on('data', data => {
        if (!current() || !data || typeof data !== 'object' || typeof data.type !== 'string') return;
        let size;
        try { size = JSON.stringify(data).length; } catch { return; }
        if (size > 300000) return;
        this.payload.received += new TextEncoder().encode(JSON.stringify(data)).length;
        link.lastSeen = Date.now();
        this.handle(link, data);
      });
      conn.on('close', () => { if (current()) this.drop(conn.peer, true); });
      conn.on('error', error => {
        if (!current()) return;
        if (error?.type === 'message-too-big') {
          this.emit('error', 'Esta imagem não pôde ser enviada. A sala continua conectada; tente uma imagem menor.');
          return;
        }
        this.drop(conn.peer, true);
      });
    }
    rejectConn(conn, message, delay = 500) {
      const timer = setTimeout(() => { try { conn.close(); } catch {} }, 3000);
      const send = () => {
        try { this.rawSend(conn, { type: 'rejected', message }); } catch {}
        setTimeout(() => { clearTimeout(timer); try { conn.close(); } catch {} }, delay);
      };
      if (conn.open) send(); else conn.on('open', send);
    }
    async handle(link, data) {
      const id = link.conn.peer;
      if (link.dead || link.rejected) return;
      if (this.role === 'guest') return this.handleGuest(link, data);
      return this.handleHost(link, data);
    }
    async handleGuest(link, data) {
      if (data.type === 'rejected') return this.fail(typeof data.message === 'string' ? data.message.slice(0, 180) : 'A sala recusou a conexão.');
      if (data.type === 'pending') {
        this.status('connecting');
        this.emit('join-pending', { message: typeof data.message === 'string' ? data.message : 'Aguardando o host aceitar...', requestId: data.requestId });
        return;
      }
      if (data.type === 'challenge' && !link.ready && !link.authBusy) {
        if (typeof data.salt !== 'string' || data.salt.length > 64 || typeof data.nonce !== 'string' || data.nonce.length > 64 || link.challenged) return;
        link.challenged = true;
        link.authBusy = true;
        try {
          const key = await passwordKey(this.password, data.salt);
          const proof = await signPassword(key, data.nonce + '|' + this.target + '|' + this.peer.id);
          if (this.links.get(link.conn.peer) === link) this.rawSend(link.conn, { type: 'hello', protocol: PROTOCOL, profile: this.profile, clientId: this.clientId, proof });
        } catch {
          if (this.links.get(link.conn.peer) === link) this.fail('Não foi possível verificar a senha. Atualize o aplicativo.');
        } finally { link.authBusy = false; }
        return;
      }
      if (data.type === 'welcome' && !link.ready) {
        if (data.protocol !== PROTOCOL) return this.fail('Atualize o aplicativo para entrar nesta sala.');
        if (this.expectedSecret && data.sessionSecret !== this.expectedSecret) return this.fail('A sala não pôde ser confirmada. Peça um novo convite ao host.');
        if (typeof data.sessionSecret !== 'string' || data.sessionSecret.length < 16) return this.fail('A sala respondeu em um formato antigo. Atualize o aplicativo.');
        link.ready = true;
        clearTimeout(link.timer);
        this.stopRecovery();
        if (shortCodeOf(this.target)) { try { localStorage.removeItem(CODE_FAILS_KEY); } catch {} }
        this.expectedSecret = data.sessionSecret;
        this.sessionSecret = data.sessionSecret;
        this.roomId = data.roomId || this.target;
        this.shortCode = !!shortCodeOf(this.roomId);
        this.acceptRoster(data.members);
        this.remoteStreams.clear();
        if (Array.isArray(data.streams)) for (const stream of data.streams) {
          const clean = safeStream(stream);
          if (clean && stream.ownerId) this.remoteStreams.set(clean.id, { ...clean, ownerId: stream.ownerId });
        }
        this.status('connected');
        this.emit('room', this.roomId);
        this.emit('connected', { id: link.conn.peer });
        this.emit('stream-list', [...this.remoteStreams.values()]);
        return;
      }
      if (!link.ready) return;
      if (data.type === 'ping' && typeof data.id === 'string' && data.id.length < 100) return this.rawSend(link.conn, { type: 'pong', id: data.id });
      if (data.type === 'pong' && data.id === link.pingId) {
        link.rtt = Math.round(performance.now() - link.pingAt);
        this.emit('ping', link.rtt || 0);
        return;
      }
      if (data.type === 'bye') {
        this.leave();
        this.emit('ended', 'A sala foi encerrada pelo host.');
        return;
      }
      if (data.type.startsWith('file-') && filePacketOK(data)) return this.emit('file', data);
      if (data.type === 'voice-state' && typeof data.active === 'boolean') return this.emit('voice-state', data);
      if (data.type === 'roster') return this.acceptRoster(data.members);
      if (data.type === 'stream-list') {
        this.remoteStreams.clear();
        if (Array.isArray(data.streams)) for (const stream of data.streams) {
          const clean = safeStream(stream);
          if (clean && stream.ownerId) this.remoteStreams.set(clean.id, { ...clean, ownerId: stream.ownerId });
        }
        return this.emit('stream-list', [...this.remoteStreams.values()]);
      }
      if (data.type === 'stream-start') {
        const stream = safeStream(data.stream);
        if (stream && typeof data.ownerId === 'string' && this.members.has(data.ownerId)) {
          const info = { ...stream, ownerId: data.ownerId };
          this.remoteStreams.set(stream.id, info);
          this.emit('stream-start', info);
        }
        return;
      }
      if (data.type === 'stream-stop' && typeof data.streamId === 'string') {
        this.remoteStreams.delete(data.streamId);
        this.emit('stream-stop', { streamId: data.streamId, ownerId: data.ownerId, reason: data.reason });
        return;
      }
      if (data.type === 'stream-request' && typeof data.streamId === 'string') this.emit('stream-request', data);
      if (data.type === 'stream-force-stop' && typeof data.streamId === 'string') {
        this.remoteStreams.delete(data.streamId);
        this.emit('stream-force-stop', { streamId: data.streamId });
        return;
      }
      if (['chat', 'sticker', 'typing', 'reaction'].includes(data.type) && this.validMessage(data)) this.emit('data', data);
    }
    async handleHost(link, data) {
      const id = link.conn.peer;
      if (data.type === 'hello' && !link.ready) {
        const clientId = typeof data.clientId === 'string' && /^[a-zA-Z0-9-]{8,80}$/.test(data.clientId) ? data.clientId : null;
        if (this.authKey && !link.authenticated) {
          if (this.authPausedUntil > Date.now()) return this.rejectConn(link.conn, 'Muitas tentativas. Aguarde um pouco.');
          if (clientId && (this.blockedClients.has(clientId) || (this.clientAuthFails.get(clientId) || 0) >= 3)) {
            return this.rejectConn(link.conn, 'Senha incorreta. Muitas tentativas; aguarde ou fale com o host.');
          }
          let key;
          try { key = await this.authKey; } catch { return this.rejectConn(link.conn, 'Não foi possível conferir a senha.'); }
          if (this.links.get(id) !== link) return;
          if (!link.nonce) {
            if (typeof data.proof === 'string') return this.rejectConn(link.conn, 'Senha incorreta. Confira com o host e tente novamente.');
            link.nonce = crypto.randomUUID();
            return this.rawSend(link.conn, { type: 'challenge', salt: this.salt, nonce: link.nonce });
          }
          link.authBusy = true;
          let valid = false;
          try { valid = /^[0-9a-f]{64}$/.test(data.proof) && await verifyPassword(key, data.proof, link.nonce + '|' + this.peer.id + '|' + id); } catch {}
          if (this.links.get(id) !== link) return;
          link.authBusy = false;
          if (!valid) {
            const now = Date.now();
            this.authFails = this.authFails.filter(time => now - time < 60000);
            this.authFails.push(now);
            if (this.authFails.length >= 8) this.authPausedUntil = now + 120000;
            if (clientId) this.clientAuthFails.set(clientId, (this.clientAuthFails.get(clientId) || 0) + 1);
            return this.rejectConn(link.conn, 'Senha incorreta. Confira com o host e tente novamente.');
          }
          link.authenticated = true;
        }
        if (data.protocol !== PROTOCOL) return this.rejectConn(link.conn, 'Atualize o aplicativo para entrar nesta sala.');
        if (clientId && this.blockedClients.has(clientId)) return this.rejectConn(link.conn, 'Você foi removido desta sala pelo host.');
        link.clientId = clientId;
        link.profile = cleanProfile(data.profile);
        const secretResume = typeof data.sessionSecret === 'string' && this.sessionSecret && data.sessionSecret === this.sessionSecret;
        if (secretResume) return this.admit(link);
        if (this.authKey && link.authenticated) return this.admit(link);
        if (this.pending.size >= MAX_PENDING) return this.rejectConn(link.conn, 'O host está ocupado, tente de novo.');
        const requestId = crypto.randomUUID();
        const timer = setTimeout(() => {
          const pending = this.pending.get(requestId);
          if (!pending) return;
          this.pending.delete(requestId);
          pending.link.pending = null;
          this.rejectConn(pending.link.conn, 'O host não respondeu.');
          this.emit('join-request-cancelled', { requestId });
        }, PENDING_TIMEOUT);
        const pending = { requestId, peerId: id, link, timer, expiresAt: Date.now() + PENDING_TIMEOUT, profile: link.profile };
        link.pending = requestId;
        this.pending.set(requestId, pending);
        this.rawSend(link.conn, { type: 'pending', requestId, message: 'Aguardando o host aceitar...' });
        this.emit('join-request', { requestId, peerId: id, profile: link.profile, expiresAt: pending.expiresAt });
        return;
      }
      if (data.type === 'join-cancel') {
        if (link.pending) {
          const pending = this.pending.get(link.pending);
          if (pending) { clearTimeout(pending.timer); this.pending.delete(link.pending); this.emit('join-request-cancelled', { requestId: link.pending }); }
          link.pending = null;
        }
        return this.drop(id, false);
      }
      if (!link.ready) return;
      if (data.type === 'ping' && typeof data.id === 'string' && data.id.length < 100) return this.rawSend(link.conn, { type: 'pong', id: data.id });
      if (data.type === 'pong' && data.id === link.pingId) {
        link.rtt = Math.round(performance.now() - link.pingAt);
        this.emit('ping', Math.max(0, ...[...this.links.values()].map(item => item.rtt || 0)));
        return;
      }
      if (data.type === 'bye') return this.drop(id, false);
      if (data.type.startsWith('file-') && filePacketOK(data)) {
        this.emit('file', { ...data, sender: id });
        this.relayFile({ ...data, sender: id });
        return;
      }
      if (data.type === 'voice-state' && typeof data.active === 'boolean') {
        const packet = { type: 'voice-state', active: data.active, sender: id };
        for (const item of this.links.values()) if (item.ready) this.rawSend(item.conn, packet);
        this.emit('voice-state', packet);
        return;
      }
      if (data.type === 'profile') {
        if (Date.now() - link.lastProfile < 500) return;
        link.lastProfile = Date.now();
        link.profile = cleanProfile(data.profile);
        this.members.set(id, { id, ...link.profile, host: false });
        this.roster();
        return;
      }
      if (data.type === 'stream-start') {
        const stream = safeStream(data.stream);
        if (!stream) return;
        const existing = this.remoteStreams.get(stream.id);
        if (existing && existing.ownerId !== id) return;
        for (const [sid, info] of [...this.remoteStreams]) if (info.ownerId === id && sid !== stream.id) {
          this.remoteStreams.delete(sid);
          this.broadcastHost({ type: 'stream-stop', streamId: sid, ownerId: id, reason: 'replaced' });
          this.emit('stream-stop', { streamId: sid, ownerId: id, reason: 'replaced' });
        }
        const info = { ...stream, ownerId: id };
        this.remoteStreams.set(stream.id, info);
        this.broadcastHost({ type: 'stream-start', stream: info, ownerId: id });
        this.emit('stream-start', info);
        return;
      }
      if (data.type === 'stream-stop' && typeof data.streamId === 'string') {
        const info = this.remoteStreams.get(data.streamId);
        if (!info || info.ownerId !== id) return;
        this.remoteStreams.delete(data.streamId);
        this.broadcastHost({ type: 'stream-stop', streamId: data.streamId, ownerId: id, reason: 'stopped' });
        this.emit('stream-stop', { streamId: data.streamId, ownerId: id, reason: 'stopped' });
        return;
      }
      if (data.type === 'stream-request' && typeof data.streamId === 'string') {
        if (Date.now() - (link.lastRequest || 0) < 500) return;
        link.lastRequest = Date.now();
        const info = this.remoteStreams.get(data.streamId);
        if (!info || info.ownerId === id) return;
        if (info.ownerId === this.peer.id) this.emit('stream-request', { streamId: data.streamId, from: id });
        else {
          const owner = this.links.get(info.ownerId);
          if (owner?.ready) this.rawSend(owner.conn, { type: 'stream-request', streamId: data.streamId, from: id });
        }
        return;
      }
      if (['chat', 'sticker', 'typing', 'reaction'].includes(data.type) && this.validMessage(data)) {
        const now = Date.now();
        link.rate = link.rate.filter(time => now - time < 1000);
        if (link.rate.length >= 12) return;
        if (data.type === 'sticker' && now - link.lastSticker < 800) return;
        if (data.type === 'sticker') link.lastSticker = now;
        link.rate.push(now);
        this.publish(data, id);
      }
    }
    admit(link) {
      const id = link.conn.peer;
      if (link.ready) return;
      link.ready = true;
      clearTimeout(link.timer);
      const timer = link.pending && this.pending.get(link.pending)?.timer;
      if (timer) clearTimeout(timer);
      if (link.pending) { this.pending.delete(link.pending); this.emit('join-request-cancelled', { requestId: link.pending }); link.pending = null; }
      this.members.set(id, { id, ...link.profile, host: false });
      this.rawSend(link.conn, {
        type: 'welcome', protocol: PROTOCOL, members: this.list(), hostId: this.peer.id,
        sessionSecret: this.sessionSecret, roomId: this.roomId,
        streams: [...this.remoteStreams.values()]
      });
      this.roster();
      this.status('connected');
      this.emit('member-joined', this.members.get(id));
      this.emit('connected', { id });
    }
    acceptJoin(requestId) {
      if (this.role !== 'host') return false;
      const pending = this.pending.get(requestId);
      if (!pending) return false;
      pending.link.profile = pending.profile;
      this.admit(pending.link);
      return true;
    }
    rejectJoin(requestId, message = 'O host recusou a entrada.') {
      if (this.role !== 'host') return false;
      const pending = this.pending.get(requestId);
      if (!pending) return false;
      clearTimeout(pending.timer);
      this.pending.delete(requestId);
      pending.link.pending = null;
      this.rejectConn(pending.link.conn, message);
      this.emit('join-request-cancelled', { requestId });
      return true;
    }
    cancelJoin() {
      if (this.role !== 'guest') return;
      const link = this.links.get(this.target);
      if (link?.ready) return;
      try { if (link?.conn?.open) this.rawSend(link.conn, { type: 'join-cancel' }); } catch {}
      this.leave();
      this.emit('join-cancelled');
    }
    requestStream(streamId) {
      const info = this.remoteStreams.get(streamId);
      if (!info) return;
      if (this.role === 'host') {
        if (info.ownerId === this.peer.id) this.emit('stream-request', { streamId, from: this.peer.id });
        else {
          const owner = this.links.get(info.ownerId);
          if (owner?.ready) this.rawSend(owner.conn, { type: 'stream-request', streamId, from: this.peer.id });
        }
      } else if (this.state === 'connected') this.send({ type: 'stream-request', streamId });
    }
    forceStopStream(streamId) {
      if (this.role !== 'host' || typeof streamId !== 'string') return false;
      const info = this.remoteStreams.get(streamId);
      if (!info) return false;
      this.remoteStreams.delete(streamId);
      this.broadcastHost({ type: 'stream-force-stop', streamId });
      this.emit('stream-force-stop', { streamId });
      return true;
    }
    broadcastHost(packet) {
      for (const link of this.links.values()) if (link.ready) this.rawSend(link.conn, packet);
    }
    acceptTransfer(conn) {
      const meta = conn.metadata || {};
      const id = conn.peer;
      if (meta.protocol !== PROTOCOL || meta.sessionSecret !== this.sessionSecret || !this.members.has(id)) {
        return this.rejectConn(conn, 'Transferência não autorizada.');
      }
      if (!conn.open) conn.on('open', () => this.emit('transfer-connection', conn));
      else this.emit('transfer-connection', conn);
    }
    connectTransfer(peerId) {
      if (!this.peer?.open || !this.members.has(peerId) || peerId === this.peer.id) throw new Error('Participante indisponível para transferência.');
      if (!this.sessionSecret) throw new Error('Sala ainda não está pronta.');
      return this.peer.connect(peerId, { reliable: true, serialization: 'binary', metadata: { protocol: PROTOCOL, kind: 'transfer', sessionSecret: this.sessionSecret } });
    }
    pingLinks(epoch) {
      if (epoch !== this.generation) return;
      for (const [id, link] of [...this.links]) {
        if (!link.ready) continue;
        if (Date.now() - link.lastSeen > 8500) { this.drop(id, true); continue; }
        link.pingId = crypto.randomUUID();
        link.pingAt = performance.now();
        this.rawSend(link.conn, { type: 'ping', id: link.pingId });
      }
    }
    dial() {
      if (!this.peer?.open || this.links.has(this.target)) return;
      this.bind(this.peer.connect(this.target, { reliable: true, serialization: 'binary', metadata: { protocol: PROTOCOL } }));
    }
    validMessage(data) {
      if (data.type === 'chat') {
        if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 4000) return false;
        if (data.id != null && !MESSAGE_ID.test(data.id)) return false;
        if (data.reply != null && !cleanReply(data.reply)) return false;
        return true;
      }
      if (data.type === 'sticker') {
        if (!((typeof data.sticker === 'string' && /^(wave|love|laugh|wow|gg|party|coffee|clap)$/.test(data.sticker)) || imageOK(data.image))) return false;
        return data.id == null || MESSAGE_ID.test(data.id);
      }
      if (data.type === 'reaction') return MESSAGE_ID.test(data.target || '') && (data.emoji === '' || REACTIONS.includes(data.emoji));
      return ['typing', 'stream-stop'].includes(data.type);
    }
    publish(data, sender) {
      const packet = { type: data.type, sender, time: Date.now() };
      if (data.type === 'chat') {
        packet.text = data.text;
        if (MESSAGE_ID.test(data.id || '')) packet.id = data.id;
        const reply = cleanReply(data.reply); if (reply) packet.reply = reply;
      }
      if (data.type === 'sticker') {
        if (imageOK(data.image)) packet.image = data.image; else packet.sticker = data.sticker;
        if (MESSAGE_ID.test(data.id || '')) packet.id = data.id;
      }
      if (data.type === 'reaction') { packet.target = data.target; packet.emoji = data.emoji === '' ? '' : (REACTIONS.includes(data.emoji) ? data.emoji : ''); }
      if (data.type === 'typing') packet.active = data.active === true;
      let delivered = true;
      for (const link of this.links.values()) if (link.ready && !this.rawSend(link.conn, packet)) delivered = false;
      this.emit('data', packet);
      return delivered;
    }
    sendFile(data) {
      if (!filePacketOK(data)) return false;
      const packet = { ...data, sender: this.peer?.id };
      if (this.role === 'host') { this.emit('file', packet); return true; }
      return this.rawSend(this.conn, packet);
    }
    relayFile(packet) {
      let ok = true;
      for (const link of this.links.values()) if (link.ready && !this.rawSend(link.conn, packet)) ok = false;
      return ok;
    }
    voiceState(active) {
      const packet = { type: 'voice-state', active: !!active, sender: this.peer?.id };
      if (this.role === 'host') {
        for (const link of this.links.values()) if (link.ready) this.rawSend(link.conn, packet);
        this.emit('voice-state', packet);
      } else this.rawSend(this.conn, packet);
    }
    rawSend(conn, data) {
      if (!conn?.open || (conn.dataChannel?.bufferedAmount || 0) > 512000) return false;
      try {
        const bytes = new TextEncoder().encode(JSON.stringify(data)).length;
        if (conn.serialization === 'json' && bytes >= 16300) {
          this.emit('error', 'Um participante está com transporte antigo. Atualize todos para a versão mais recente; a sala foi mantida aberta.');
          return false;
        }
        conn.send(data);
        if (!conn.open) return false;
        this.payload.sent += bytes;
        return true;
      } catch { return false; }
    }
    send(data) {
      if (this.role === 'host') {
        if (data.type === 'stream-start') {
          const stream = safeStream(data.stream);
          if (!stream) return false;
          for (const [sid, info] of this.remoteStreams) if (info.ownerId === this.peer.id && sid !== stream.id) {
            this.remoteStreams.delete(sid);
            this.broadcastHost({ type: 'stream-stop', streamId: sid, ownerId: this.peer.id, reason: 'replaced' });
          }
          const info = { ...stream, ownerId: this.peer.id };
          this.remoteStreams.set(stream.id, info);
          this.broadcastHost({ type: 'stream-start', stream: info, ownerId: this.peer.id });
          return true;
        }
        if (data.type === 'stream-stop' && typeof data.streamId === 'string') {
          const info = this.remoteStreams.get(data.streamId);
          if (!info || info.ownerId !== this.peer.id) return false;
          this.remoteStreams.delete(data.streamId);
          this.broadcastHost({ type: 'stream-stop', streamId: data.streamId, ownerId: this.peer.id, reason: 'stopped' });
          return true;
        }
        if (['chat', 'sticker', 'typing', 'reaction'].includes(data.type) && this.validMessage(data)) { this.publish(data, this.peer.id); return true; }
        if (data.type === 'bye') { this.broadcastHost({ type: 'bye' }); return true; }
        return false;
      }
      return this.rawSend(this.conn, data);
    }
    roster() {
      if (this.role !== 'host') return;
      const members = this.list();
      for (const link of this.links.values()) if (link.ready) this.rawSend(link.conn, { type: 'roster', members });
      this.emit('members', members);
    }
    acceptRoster(values) {
      if (!Array.isArray(values) || values.length > 11) return;
      this.members.clear();
      for (const value of values) if (typeof value?.id === 'string' && value.id.length < 100) {
        this.members.set(value.id, { id: value.id, ...cleanProfile(value), host: value.id === (this.role === 'guest' ? this.target : this.peer?.id) });
      }
      this.emit('members', this.list());
    }
    kick(id) {
      const link = this.links.get(id);
      if (this.role !== 'host' || id === this.peer?.id || !link?.ready || link.rejected) return false;
      this.blocked.add(id);
      if (link.clientId) this.blockedClients.add(link.clientId);
      link.rejected = true;
      this.rawSend(link.conn, { type: 'rejected', message: 'Você foi expulso da sala pelo host.' });
      for (const [sid, info] of [...this.remoteStreams]) if (info.ownerId === id) {
        this.remoteStreams.delete(sid);
        this.broadcastHost({ type: 'stream-stop', streamId: sid, ownerId: id, reason: 'kicked' });
      }
      setTimeout(() => { if (this.links.get(id) === link) this.drop(id, false); }, 250);
      return true;
    }
    drop(id, unexpected) {
      const link = this.links.get(id);
      if (!link) return;
      this.links.delete(id);
      clearTimeout(link.timer);
      try { link.conn.close(); } catch {}
      if (link.pending) {
        const pending = this.pending.get(link.pending);
        if (pending) { clearTimeout(pending.timer); this.pending.delete(link.pending); this.emit('join-request-cancelled', { requestId: link.pending }); }
        link.pending = null;
      }
      const member = this.members.get(id);
      this.members.delete(id);
      if (member) this.emit('member-left', { id, name: member?.name || 'Visitante' });
      for (const [sid, info] of [...this.remoteStreams]) if (info.ownerId === id) {
        this.remoteStreams.delete(sid);
        if (this.role === 'host') this.broadcastHost({ type: 'stream-stop', streamId: sid, ownerId: id, reason: 'left' });
        this.emit('stream-stop', { streamId: sid, ownerId: id, reason: 'left' });
      }
      if (this.role === 'host') {
        this.roster();
        this.status(this.viewerCount ? 'connected' : 'waiting');
      } else if (unexpected) this.recover();
    }
    recover() {
      if (!this.peer || this.role !== 'guest' || this.recovery) return;
      const link = this.links.get(this.target);
      this.links.delete(this.target);
      if (link) { clearTimeout(link.timer); try { link.conn.close(); } catch {} }
      this.status('reconnecting');
      this.emit('interrupted');
      this.recovery = setTimeout(() => this.fail('A conexão caiu. Não foi possível reconectar em 10 segundos.'), 10000);
      const attempt = () => { try { if (this.peer?.disconnected) this.peer.reconnect(); else this.dial(); } catch {} };
      this.retry = setInterval(attempt, 1000);
      attempt();
    }
    reconnectBroker() {
      if (!this.peer || this.brokerRetry) return;
      const attempt = () => { try { if (this.peer?.disconnected && !this.peer.destroyed) this.peer.reconnect(); } catch {} };
      this.brokerRetry = setInterval(attempt, 1000);
      attempt();
      this.brokerDeadline = setTimeout(() => {
        clearInterval(this.brokerRetry);
        this.brokerRetry = null;
        if (this.viewerCount) this.emit('error', 'O servidor de sinalização não respondeu. As conexões abertas continuam, mas novas entradas podem falhar.');
        else this.fail('Não foi possível conectar ao servidor. Verifique sua internet.');
      }, 10000);
    }
    stopRecovery() {
      clearTimeout(this.recovery);
      clearInterval(this.retry);
      this.recovery = null;
    }
    fail(message) {
      this.leave();
      this.emit('error', message);
    }
    leave(notify = false) {
      if (notify) this.send({ type: 'bye' });
      this.generation++;
      clearTimeout(this.initialTimer);
      clearInterval(this.heartbeat);
      clearInterval(this.brokerRetry);
      clearTimeout(this.brokerDeadline);
      this.brokerRetry = null;
      this.stopRecovery();
      for (const pending of this.pending.values()) clearTimeout(pending.timer);
      this.pending.clear();
      const peer = this.peer;
      this.peer = null;
      this.password = '';
      this.authKey = null;
      this.sessionSecret = null;
      this.expectedSecret = null;
      for (const link of this.links.values()) { clearTimeout(link.timer); try { link.conn.close(); } catch {} }
      this.links.clear();
      this.members.clear();
      this.remoteStreams.clear();
      this.streams.clear();
      this.role = null;
      try { peer?.destroy(); } catch {}
      this.status('offline');
      this.emit('members', []);
    }
  }
  async function passwordKey(password, salt) {
    const input = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 100000, hash: 'SHA-256' }, input, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
  }
  const hex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
  async function signPassword(key, value) { return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))); }
  async function verifyPassword(key, proof, value) { return crypto.subtle.verify('HMAC', key, Uint8Array.from(proof.match(/../g), b => parseInt(b, 16)), new TextEncoder().encode(value)); }
  function filePacketOK(p) {
    if (typeof p.id !== 'string' || !/^[a-z0-9-]{10,50}$/.test(p.id)) return false;
    if (p.type === 'file-start') return ['file', 'gif', 'audio'].includes(p.kind) && typeof p.name === 'string' && p.name.length <= 120 && Number.isInteger(p.size) && p.size > 0 && p.size <= (p.kind === 'gif' ? 1048576 : p.kind === 'audio' ? 524288 : 4194304) && typeof p.mime === 'string' && p.mime.length < 80 && /^[a-f0-9]{64}$/.test(p.hash);
    if (p.type === 'file-chunk') return Number.isInteger(p.index) && p.index >= 0 && p.index < 512 && typeof p.chunk === 'string' && p.chunk.length <= 10924 && /^[A-Za-z0-9+/]+={0,2}$/.test(p.chunk);
    return p.type === 'file-end' || p.type === 'file-cancel';
  }
  window.Glup = {
    passwordKey, signPassword, verifyPassword, filePacketOK, Room, parseRoom, parseShortCode, shortCodeOf,
    ICE, MAX_VIEWERS, PROTOCOL, cleanProfile, imageOK, randomCode, clientId
  };
})();
