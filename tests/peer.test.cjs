/* Testes unitarios do protocolo 4 (F2/F3/F4) sem rede: PeerJS simulado. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const source = fs.readFileSync(path.join(__dirname, '../renderer/peer.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup() {
  let counter = 0; const timers = new Map();
  class Conn extends EventEmitter {
    constructor(peer) { super(); this.peer = peer; this.serialization = 'binary'; this.metadata = { protocol: 4 }; this.open = true; this.sent = []; this.dataChannel = { bufferedAmount: 0 }; }
    send(data) { if (!this.open) throw new Error('fechado'); this.sent.push(data); }
    close() { if (!this.open) return; this.open = false; this.emit('close'); }
  }
  class Peer extends EventEmitter {
    constructor(id, options) { super(); this.id = id || 'guest-id'; this.options = options; this.open = true; this.calls = []; }
    connect(id, options) { this.lastConnectOptions = options; const conn = new Conn(id); conn.metadata = options?.metadata || {}; return conn; }
    call(id, stream, options) { const call = { peer: id, stream, metadata: options?.metadata || {}, localStream: stream, closed: false, close() { this.closed = true; }, on() {}, answer() {} }; this.calls.push(call); return call; }
    destroy() { this.destroyed = true; } reconnect() { this.disconnected = false; }
  }
  const store = new Map();
  const localStorage = { getItem: key => store.has(key) ? store.get(key) : null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) };
  const sandbox = {
    window: {}, EventTarget, CustomEvent, Peer, crypto, performance, Date, TextEncoder, localStorage,
    setTimeout: (fn, ms) => { timers.set(++counter, { fn, ms }); return counter; },
    clearTimeout: id => timers.delete(id),
    setInterval: (fn, ms) => { timers.set(++counter, { fn, ms }); return counter; },
    clearInterval: id => timers.delete(id)
  };
  vm.runInNewContext(source, sandbox);
  const api = sandbox.window.Glup;
  const events = []; // log unico por setup(): os testes desestruturam `events` antes de chamar host().
  function host(password = '') {
    events.length = 0;
    const room = new api.Room();
    for (const type of ['join-request', 'join-request-cancelled', 'member-joined', 'member-left', 'stream-start', 'stream-stop', 'stream-force-stop', 'stream-list', 'data', 'members', 'room', 'connected', 'error', 'state', 'transfer-connection']) room.addEventListener(type, event => events.push({ type, detail: event.detail }));
    room.start('host', null, password);
    room.peer.emit('open', room.peer.id);
    return { room, events };
  }
  async function requestJoin(room, id, extra = {}) {
    const conn = new Conn(id); conn.metadata = { protocol: 4 };
    room.peer.emit('connection', conn);
    conn.emit('open');
    conn.emit('data', { type: 'hello', protocol: 4, profile: { name: id }, clientId: 'client-' + id + '-0000', ...extra });
    await tick();
    return conn;
  }
  async function admit(room, events, id, profile = id) {
    const conn = await requestJoin(room, id, { profile: { name: profile } });
    const request = [...events].reverse().find(event => event.type === 'join-request');
    assert.ok(request, 'host deveria emitir join-request');
    assert.equal(room.acceptJoin(request.detail.requestId), true);
    return conn;
  }
  return { ...api, timers, store, Conn, Peer, host, requestJoin, admit, events };
}

test('F2: parseRoom aceita codigo curto com/sem #, ID e convite; rejeita links externos', () => {
  const { parseRoom, parseShortCode, shortCodeOf } = setup();
  assert.equal(parseRoom('#1234'), 'glup-1234');
  assert.equal(parseRoom('1234'), 'glup-1234');
  assert.equal(parseRoom('  12 34 '), 'glup-1234');
  assert.equal(parseRoom('glup-1234'), 'glup-1234');
  assert.equal(parseRoom('glupstreamxd://glup-1234/'), 'glup-1234');
  assert.equal(parseRoom('GLUPSTREAMXD://GLUP-1234'), 'glup-1234');
  assert.equal(parseRoom('glupstreamxd://glup-a8f3k2/'), 'glup-a8f3k2');
  for (const bad of ['https://evil/glup-1234', 'glup-12', 'glup-a8f3k2?x=1', '', '#12a4', '12345', 'glup-1234/../x']) assert.equal(parseRoom(bad), null, bad);
  assert.equal(parseShortCode('12x4'), null);
  assert.equal(shortCodeOf('glup-0042'), '#0042');
  assert.equal(shortCodeOf('glup-abcdef'), null);
});

test('imagem e perfil: SVG, URL externa e tamanho excessivo sao recusados; foto 40 KB aceita', () => {
  const { imageOK, cleanProfile } = setup();
  assert.equal(imageOK('https://a/image.png'), false);
  assert.equal(imageOK('data:image/svg+xml;base64,AAAA'), false);
  assert.equal(imageOK('data:image/webp;base64,' + 'A'.repeat(65000), 60000), false);
  assert.equal(imageOK('data:image/webp;base64,' + 'A'.repeat(40000), 60000), true);
  assert.equal(cleanProfile({ name: 'Ana', photo: 'data:image/webp;base64,' + 'A'.repeat(40000) }).photo.length > 39000, true);
  assert.equal(cleanProfile({ name: 'x', photo: 'data:image/webp;base64,' + 'A'.repeat(65000) }).photo, '');
});

test('F2: host gera codigo curto glup-NNNN e sessionSecret; convidado pede aprovacao e recebe welcome', async () => {
  const { host, events, requestJoin } = setup();
  const { room } = host();
  assert.match(room.peer.id, /^glup-\d{4}$/);
  assert.equal(room.code, '#' + room.peer.id.slice(5));
  assert.ok(room.sessionSecret && room.sessionSecret.length >= 32);
  const conn = await requestJoin(room, 'convidado-1');
  assert.equal(conn.sent[0].type, 'pending');
  const request = events.find(event => event.type === 'join-request');
  assert.ok(request);
  assert.equal(request.detail.profile.name, 'convidado-1');
  assert.equal(room.acceptJoin(request.detail.requestId), true);
  const welcome = conn.sent.find(packet => packet.type === 'welcome');
  assert.equal(welcome.protocol, 4);
  assert.equal(welcome.roomId, room.peer.id);
  assert.equal(welcome.sessionSecret, room.sessionSecret);
  assert.equal(room.members.has('convidado-1'), true);
  room.leave();
});

test('F2: host recusa entrada e convidado recebe o motivo; codigo errado limita tentativas locais', async () => {
  const { Room, host, events, requestJoin, store } = setup();
  const { room } = host();
  const conn = await requestJoin(room, 'recusado');
  const request = events.find(event => event.type === 'join-request');
  assert.equal(room.rejectJoin(request.detail.requestId, 'O host recusou a entrada.'), true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(conn.sent.some(packet => packet.type === 'rejected' && /recusou/.test(packet.message)), true);
  assert.equal(room.members.has('recusado'), false);
  room.leave();
  // 5 codigos errados recentes bloqueiam novas tentativas no mesmo aparelho.
  store.set('glup-code-fails-v1', JSON.stringify([Date.now(), Date.now(), Date.now(), Date.now(), Date.now()]));
  const guest = new Room(); let error = null;
  guest.addEventListener('error', event => { error = event.detail; });
  guest.start('guest', 'glup-1234');
  await tick();
  assert.match(error, /Muitas tentativas/);
  assert.equal(guest.state, 'offline');
});

test('F2: convidado recebe pending e welcome; protocolo antigo e recusado', async () => {
  const { Room, host, requestJoin, events } = setup();
  const { room } = host();
  const guest = new Room(); const seen = [];
  for (const type of ['join-pending', 'connected', 'members', 'stream-list', 'error']) guest.addEventListener(type, event => seen.push({ type, detail: event.detail }));
  guest.start('guest', 'glup-1234');
  guest.peer.emit('open', 'guest-id');
  const conn = guest.peer; const link = guest.links.get('glup-1234');
  assert.ok(link);
  link.conn.emit('open');
  assert.equal(link.conn.sent[0].type, 'hello');
  assert.equal(link.conn.sent[0].protocol, 4);
  link.conn.emit('data', { type: 'pending', requestId: 'r1', message: 'Aguardando o host aceitar...' });
  assert.ok(seen.some(event => event.type === 'join-pending'));
  link.conn.emit('data', { type: 'welcome', protocol: 4, roomId: 'glup-1234', sessionSecret: 's'.repeat(32), members: [{ id: 'glup-1234', name: 'Host', host: true }, { id: 'guest-id', name: 'Convidado' }], streams: [{ id: 'stream-1', ownerId: 'glup-1234', hasAudio: false, title: 'Tela' }] });
  assert.equal(guest.state, 'connected');
  assert.equal(guest.sessionSecret, 's'.repeat(32));
  assert.equal(guest.remoteStreams.get('stream-1').ownerId, 'glup-1234');
  assert.equal(seen.some(event => event.type === 'stream-list'), true);
  guest.leave();
  // protocolo antigo no host
  const oldConn = await requestJoin(room, 'antigo', { protocol: 2 });
  const rejected = oldConn.sent.find(packet => packet.type === 'rejected');
  assert.match(rejected.message, /Atualize/);
  assert.equal(room.links.get('antigo')?.ready, false);
  room.leave();
});

test('F2: sala aceita 10 participantes aprovados e recusa o 11o sem afetar os demais', async () => {
  const { host, events, admit, requestJoin } = setup();
  const { room } = host();
  for (let i = 0; i < 10; i++) await admit(room, events, 'peer-' + i);
  assert.equal(room.viewerCount, 10);
  assert.equal(room.members.size, 11);
  const extra = await requestJoin(room, 'peer-extra');
  assert.equal(extra.sent[0].type, 'rejected');
  assert.match(extra.sent[0].message, /Sala cheia/);
  assert.equal(room.viewerCount, 10);
  assert.equal(room.state, 'connected');
  room.leave();
});

test('F3: host retransmite stream de convidado, substitui anterior e qualquer membro pode transmitir', async () => {
  const { host, events, admit } = setup();
  const { room } = host();
  const a = await admit(room, events, 'convidado-a', 'Ana');
  const b = await admit(room, events, 'convidado-b', 'Bia');
  a.emit('data', { type: 'stream-start', stream: { id: 'stream-aaaaaa', hasAudio: true, title: 'Tela da Ana', quality: 'high', startedAt: 1 } });
  assert.equal(room.remoteStreams.get('stream-aaaaaa').ownerId, 'convidado-a');
  const relay = b.sent.find(packet => packet.type === 'stream-start');
  assert.equal(relay.ownerId, 'convidado-a');
  a.emit('data', { type: 'stream-start', stream: { id: 'stream-bbbbbb', title: 'Janela', startedAt: 2 } });
  assert.equal(room.remoteStreams.has('stream-aaaaaa'), false);
  assert.equal(room.remoteStreams.has('stream-bbbbbb'), true);
  assert.ok(b.sent.some(packet => packet.type === 'stream-stop' && packet.streamId === 'stream-aaaaaa'));
  // Host forca parada da transmissao de A
  assert.equal(room.forceStopStream('stream-bbbbbb'), true);
  assert.ok(b.sent.some(packet => packet.type === 'stream-force-stop' && packet.streamId === 'stream-bbbbbb'));
  assert.ok(a.sent.some(packet => packet.type === 'stream-force-stop' && packet.streamId === 'stream-bbbbbb'));
  // Convidado nao pode forcar parada
  a.emit('data', { type: 'stream-force-stop', streamId: 'x' });
  assert.equal(room.forceStopStream('inexistente'), false);
  room.leave();
});

test('F3: chamada de tela entre convidados exige membro + sessionSecret; o host nao precisa estar na chamada', async () => {
  const { host, events, admit } = setup();
  const { room } = host();
  await admit(room, events, 'convidado-a');
  await admit(room, events, 'convidado-b');
  const received = [];
  room.addEventListener('call', event => received.push(event.detail));
  const good = { kind: 'screen', protocol: 4, sessionSecret: room.sessionSecret, streamId: 'stream-cccccc', hasAudio: false, title: 'Tela' };
  room.handleCall({ peer: 'convidado-b', metadata: good, closed: false, close() { this.closed = true; } });
  assert.equal(received.length, 1);
  assert.equal(room.remoteStreams.get('stream-cccccc').ownerId, 'convidado-b');
  const bad = { peer: 'estranho', metadata: good, close() { this.closed = true; } };
  room.handleCall(bad); assert.equal(bad.closed, true);
  const wrongSecret = { peer: 'convidado-a', metadata: { ...good, streamId: 'stream-dddddd', sessionSecret: 'x' }, close() { this.closed = true; } };
  room.handleCall(wrongSecret); assert.equal(wrongSecret.closed, true);
  assert.equal(room.remoteStreams.has('stream-dddddd'), false);
  // sessionSecret vai no metadata de callStream, sem o remetente conseguir sobrescrever
  const call = room.callStream('convidado-b', { id: 'media' }, { streamId: 'stream-eeeeee', kind: 'hack', protocol: 99, sessionSecret: 'falso' });
  assert.equal(call.metadata.kind, 'screen');
  assert.equal(call.metadata.protocol, 4);
  assert.equal(call.metadata.sessionSecret, room.sessionSecret);
  assert.equal(call.metadata.streamId, 'stream-eeeeee');
  room.leave();
});

test('F3/F2: mensagens de chat nao podem forjar remetente e saturacao de envio nao fecha conexoes', async () => {
  const { host, events, admit } = setup();
  const { room } = host();
  const a = await admit(room, events, 'convidado-a');
  const b = await admit(room, events, 'convidado-b');
  a.emit('data', { type: 'chat', text: 'oi', sender: room.peer.id });
  await tick();
  const received = b.sent.find(packet => packet.type === 'chat');
  assert.equal(received.sender, 'convidado-a');
  assert.equal(received.text, 'oi');
  a.dataChannel = { bufferedAmount: 600000 };
  assert.equal(room.send({ type: 'chat', text: 'nao deve sair' }), true); // host ainda entrega localmente
  a.emit('data', { type: 'chat', text: 'bloqueado' });
  assert.equal(a.open, true);
  assert.equal(b.open, true);
  room.leave();
});

test('chat: resposta, reacao e remocao de reacao sao validadas e retransmitidas sem forjar remetente', async () => {
  const { host, events, admit } = setup();
  const { room } = host();
  const a = await admit(room, events, 'convidado-a');
  const b = await admit(room, events, 'convidado-b');
  a.emit('data', { type: 'chat', text: 'pergunta', id: 'm-abcdef12' }); await tick();
  let received = b.sent.find(packet => packet.type === 'chat');
  assert.equal(received.id, 'm-abcdef12');
  a.emit('data', { type: 'chat', text: 'resposta', id: 'm-abcdef13', reply: { id: 'm-abcdef12', name: 'B', text: 'pergunta' } }); await tick();
  received = b.sent.filter(packet => packet.type === 'chat').pop();
  assert.equal(received.reply.text, 'pergunta');
  assert.equal(received.sender, 'convidado-a');
  a.emit('data', { type: 'reaction', target: 'm-abcdef12', emoji: '💜' }); await tick();
  let reaction = b.sent.find(packet => packet.type === 'reaction');
  assert.equal(reaction.emoji, '💜'); assert.equal(reaction.target, 'm-abcdef12'); assert.equal(reaction.sender, 'convidado-a');
  const before = b.sent.length;
  a.emit('data', { type: 'reaction', target: 'x', emoji: '💜' });
  a.emit('data', { type: 'reaction', target: 'm-abcdef12', emoji: '<script>' });
  a.emit('data', { type: 'chat', text: 'ok', id: 'm-abcdef14', reply: { id: 'bad id', name: 'B', text: 'x' } });
  await tick();
  assert.equal(b.sent.length, before);
  room.send({ type: 'reaction', target: 'm-abcdef12', emoji: '' }); await tick();
  reaction = b.sent.filter(packet => packet.type === 'reaction').pop();
  assert.equal(reaction.emoji, ''); assert.equal(reaction.sender, room.peer.id);
  room.leave();
});

test('F4: conexao de transferencia dedicada valida protocolo, segredo e participante', () => {
  const { host, events, admit, Conn } = setup();
  // setup() nao expoe Conn no retorno publico; usamos o peer do host para simular conexoes
  const { room } = host();
  return admit(room, events, 'convidado-t').then(() => {
    const accepted = [];
    room.addEventListener('transfer-connection', event => accepted.push(event.detail));
    const okConn = new (room.peer.constructor === Function ? Object : Object)();
    // usa conexao simulada pelo proprio peer.connect do convidado
    const conn = room.peer.connect('convidado-t', { reliable: true, serialization: 'binary', metadata: { protocol: 4, kind: 'transfer', sessionSecret: room.sessionSecret } });
    assert.equal(conn.metadata.kind, 'transfer');
    room.acceptTransfer(conn);
    assert.equal(accepted.length, 1);
    const dataConn = room.connectTransfer('convidado-t');
    assert.equal(dataConn.metadata.kind, 'transfer');
    assert.equal(dataConn.metadata.sessionSecret, room.sessionSecret);
    const forged = new Conn('convidado-t'); forged.metadata = { protocol: 4, kind: 'transfer', sessionSecret: 'errado' };
    room.acceptTransfer(forged);
    assert.equal(forged.sent[0]?.type, 'rejected');
    assert.equal(accepted.length, 1);
    const intruder = room.peer.connect('intruso', { metadata: { protocol: 4, kind: 'transfer', sessionSecret: room.sessionSecret } });
    room.acceptTransfer(intruder);
    assert.equal(intruder.sent[0]?.type, 'rejected');
    assert.throws(() => room.connectTransfer('intruso'));
    room.leave();
  });
});

test('F2: sessao retomada com o mesmo sessionSecret entra sem novo pedido de aprovacao', async () => {
  const { host, events, admit, requestJoin } = setup();
  const { room } = host();
  const first = await admit(room, events, 'convidado-r');
  assert.equal(first.open, true);
  // Queda e retorno: novo Peer (mesmo clientId) e hello com sessionSecret da sala.
  first.close();
  await tick();
  const before = events.filter(event => event.type === 'join-request').length;
  const again = await requestJoin(room, 'convidado-r', { clientId: 'client-convidado-r-0000', sessionSecret: room.sessionSecret });
  assert.equal(events.filter(event => event.type === 'join-request').length, before);
  assert.equal(again.sent.some(packet => packet.type === 'welcome'), true);
  room.leave();
});

test('Pix preservado com CRC integro', () => {
  const code = fs.readFileSync(path.join(__dirname, '../renderer/extras.js'), 'utf8');
  const pix = /const PIX = '([^']+)'/.exec(code)[1];
  let crc = 65535; for (const ch of pix.slice(0, -4)) { crc ^= ch.charCodeAt(0) << 8; for (let i = 0; i < 8; i++) crc = (crc & 32768) ? ((crc << 1) ^ 0x1021) & 65535 : (crc << 1) & 65535; }
  assert.equal(crc.toString(16).toUpperCase(), pix.slice(-4));
});

test('limpeza: sair da sala encerra timers e conexoes', async () => {
  const { host, events, admit, timers } = setup();
  const { room } = host();
  const a = await admit(room, events, 'convidado-z');
  room.leave();
  assert.equal(room.state, 'offline');
  assert.equal(a.open, false);
  assert.equal(timers.size, 0);
});
