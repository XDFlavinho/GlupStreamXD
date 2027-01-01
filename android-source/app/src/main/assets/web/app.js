/* Inicialização compartilhada. No Android, somente o modo espectador aparece. */
const $ = selector => document.querySelector(selector);
const room = new Glup.Room();
function showError(message) { $('#error-text').textContent = message; $('#error').hidden = false; }
const extras = new Glup.Extras(room, showError);
const chat = new Glup.Chat(room, showError);
const stream = new Glup.Stream(room, showError);
const transfers = new Glup.Transfers(room, chat, showError);
const files = new Glup.BigFiles(room, showError);
const voice = new Glup.Voice(room, showError);
const enhancements = new Glup.Enhancements(room, chat, transfers, voice, showError);
const microphoneSettings = new Glup.Microphone(showError);
const stats = new Glup.Stats(room, stream, voice);
window.Glup.app = { extras, chat, stream, transfers, files, voice, enhancements, microphoneSettings, stats };
const labels = { offline: 'Desconectado', connecting: 'Conectando…', waiting: 'Aguardando espectadores', connected: 'Conectado', reconnecting: 'Reconectando…' };
let roomId = null;
$('#close-error').onclick = () => { $('#error').hidden = true; };
function start(role, id) {
  $('#error').hidden = true; chat.reset(); $('#chat-empty').hidden = false; roomId = id || null;
  room.start(role, id, role === 'host' ? $('#host-password').value : $('#join-password').value);
  $('#host-password').value = ''; $('#join-password').value = '';
  if (role === 'host') { voice.prepareHost(); chat.system('Você entrou na sala. O histórico é temporário.'); }
}
$('#create').onclick = () => start('host');
$('#join-form').onsubmit = event => {
  event.preventDefault();
  const raw = $('#room-input').value.trim();
  const id = Glup.parseRoom(raw);
  if (!id) return showError('Digite o código curto (ex.: #1234 ou 1234), o ID da sala ou o convite completo (glupstreamxd://…).');
  if (!window.RTCPeerConnection || !crypto.randomUUID) return showError('Atualize o Android System WebView para usar este aplicativo.');
  $('#room-input').blur();
  start('guest', id);
};
window.disconnectRoom = () => { joiningPending = false; room.leave(true); chat.reset(); $('#chat-empty').hidden = false; };
let joiningPending = false;
room.addEventListener('join-pending', () => { joiningPending = true; $('#room-card').hidden = true; $('.connect-card').hidden = false; document.body.classList.add('pending-join'); });
window.hasRoom = () => room.state !== 'offline';
window.pauseAppMedia = () => { microphoneSettings.stop(); voice.leave(); enhancements.cancelRecording(); $('#record-dialog').close(); };
$('#disconnect').onclick = window.disconnectRoom;
room.addEventListener('state', ({ detail: state }) => {
  $('#status').textContent = labels[state]; $('#status').dataset.state = state;
  $('#create').disabled = state !== 'offline'; $('#join').disabled = state !== 'offline'; $('#room-input').disabled = state !== 'offline';
  if (state !== 'connecting') joiningPending = false;
  const pending = joiningPending && state === 'connecting';
  $('#disconnect').disabled = state === 'offline'; $('#room-card').hidden = state === 'offline' || pending; $('.connect-card').hidden = state !== 'offline' && !pending;
  document.body.classList.toggle('pending-join', pending);
  document.body.classList.toggle('in-room', state === 'connected' || state === 'waiting' || state === 'reconnecting'); window.GlupAndroid?.keepAwake(state === 'connected');
  if (state === 'offline') { roomId = null; $('#room-id').textContent = '—'; $('#room-role').textContent = ''; $('#room-code-hint').hidden = true; }
  if (state !== 'connected') { $('#ping').textContent = '— ms'; $('#quality').className = 'quality'; }
});
function showRoomIdentity(id) {
  roomId = id;
  const short = Glup.shortCodeOf(id);
  $('#room-id').textContent = short || id;
  $('#room-id').dataset.full = id;
  const hint = $('#room-code-hint');
  if (short) { hint.textContent = `Código curto digite com ou sem # · ID completo: ${id}`; hint.hidden = false; }
  else { hint.textContent = `ID completo: ${id} · não foi possível gerar código curto, use o convite`; hint.hidden = false; }
  $('#copy-id').textContent = short ? 'Copiar código' : 'Copiar ID';
  $('#copy-id').title = short ? `Copiar ${short}` : 'Copiar ID da sala';
  $('#copy-link').title = 'Copiar convite completo (glupstreamxd://…)';
  $('#room-role').textContent = room.role === 'host' ? 'VOCÊ É O HOST' : 'VOCÊ ESTÁ NA SALA';
}
room.addEventListener('room', ({ detail: id }) => showRoomIdentity(id));
room.addEventListener('connected', () => { if (room.role === 'guest') chat.system('Conectado ao host. Agora você também pode transmitir a tela e enviar arquivos grandes.'); });
room.addEventListener('member-joined', ({ detail }) => chat.system(detail.name + ' entrou na sala.'));
room.addEventListener('member-left', ({ detail }) => { if (room.role === 'host') chat.system(detail.name + ' saiu da sala.'); });
room.addEventListener('members', ({ detail }) => { $('#peer-label').textContent = detail.length ? detail.length + ' pessoas na sala' : 'Até 10 espectadores'; });
room.addEventListener('interrupted', () => chat.system('Conexão interrompida. Tentando reconectar por 10 segundos…'));
room.addEventListener('ended', ({ detail }) => { chat.reset(); showError(detail); });
room.addEventListener('error', ({ detail }) => showError(detail));
room.addEventListener('code-fallback', ({ detail }) => showError(detail));
room.addEventListener('ping', ({ detail: ping }) => { $('#ping').textContent = ping + ' ms'; $('#quality').className = 'quality ' + (ping < 80 ? 'excellent' : ping < 180 ? 'good' : 'poor'); $('#quality').title = room.role === 'host' ? 'Maior ping entre os espectadores' : 'Ping até o host'; });
async function copy(button, invite = false) {
  if (!roomId || !room.code) return;
  const value = invite ? 'glupstreamxd://' + roomId : room.code;
  try { await desktop.copy(value); const old = button.textContent; button.textContent = 'Copiado!'; setTimeout(() => button.textContent = old, 1600); }
  catch { showError('Não foi possível copiar. Selecione e copie manualmente.'); }
}
$('#copy-id').onclick = event => copy(event.currentTarget, false);
$('#copy-link').onclick = event => copy(event.currentTarget, true);
$('#copy-qr').onclick = () => {
  if (!roomId || !room.code) return;
  const invite = 'glupstreamxd://' + roomId;
  const short = Glup.shortCodeOf(roomId);
  try {
    if (typeof qrcode !== 'function') throw new Error('Gerador de QR indisponível.');
    const qr = qrcode(0, 'M'); qr.addData(invite); qr.make();
    $('#qr-image').src = qr.createDataURL(8, 4);
  } catch { showError('Não foi possível gerar o QR Code.'); return; }
  $('#qr-code-text').textContent = short ? `${short} · ${roomId}` : roomId;
  $('#qr-invite-text').textContent = invite;
  $('#qr-dialog').showModal();
};
$('#qr-copy').onclick = event => copy(event.currentTarget, true);
for (const tab of document.querySelectorAll('[data-tab]')) tab.onclick = () => {
  for (const other of document.querySelectorAll('[data-tab]')) { const active = other === tab; other.classList.toggle('active', active); other.setAttribute('aria-selected', active); }
  $('#chat-panel').hidden = tab.dataset.tab !== 'chat'; $('#stream-panel').hidden = tab.dataset.tab !== 'stream';
  if (tab.dataset.tab === 'chat') { $('#unread').hidden = true; $('#unread').textContent = '0'; }
  lucide.createIcons();
};
function invitation(value) {
  const id = Glup.parseRoom(value);
  if (!id) return;
  if (room.state !== 'offline') return showError('Saia da sala atual antes de abrir outro convite.');
  $('#room-input').value = Glup.shortCodeOf(id) || id;
  $('#room-input').focus();
}
desktop.onInvite(invitation);
desktop.initialInvite().then(id => { if (id) invitation('glupstreamxd://' + id + '/'); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && room.role === 'guest' && room.state === 'connected') {
    const link = room.links.get(room.target);
    if (!link || Date.now() - link.lastSeen > 8500) room.recover();
    stream.reconcile(true);
  }
});
window.addEventListener('beforeunload', () => { enhancements.cancelRecording(); voice.stop(); stream.stop(false); room.leave(true); });
lucide.createIcons();
