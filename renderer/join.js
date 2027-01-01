/* Aprovacao de entrada (F2) e tela inicial "Como funciona" com nome/foto opcionais (F5). */
(() => {
  const $ = id => document.getElementById(id);
  const SEEN_KEY = 'glup-welcome-seen';

  // ---------------- F2: pedido de entrada no host ----------------
  const queue = [];
  let current = null;
  let expiryTimer = null;

  function renderRequest() {
    const dialog = $('join-request-dialog');
    if (!current) { if (dialog.open) dialog.close(); return; }
    const preview = $('join-request-preview'); preview.replaceChildren();
    preview.append(Glup.avatar(current.profile));
    const strong = document.createElement('strong'); strong.textContent = current.profile?.name || 'Visitante';
    const small = document.createElement('small'); small.textContent = 'quer entrar na sala';
    preview.append(strong, small);
    $('join-request-text').textContent = `${current.profile?.name || 'Visitante'} está pedindo para entrar. Aceitar libera chat, voz, transmissão e arquivos para esta pessoa. Sem resposta, o pedido expira em 60 segundos.`;
    if (!dialog.open) dialog.showModal();
    clearTimeout(expiryTimer);
    const wait = Math.max(0, (current.expiresAt || 0) - Date.now());
    expiryTimer = setTimeout(() => { if (current) { const id = current.requestId; current = null; showRoom.remove(id); nextRequest(); } }, wait + 400);
  }
  const showRoom = { remove(id) { const index = queue.findIndex(item => item.requestId === id); if (index >= 0) queue.splice(index, 1); } };
  function nextRequest() { current = queue.shift() || null; renderRequest(); }
  function closeCurrent() { clearTimeout(expiryTimer); current = null; const dialog = $('join-request-dialog'); if (dialog.open) dialog.close(); nextRequest(); }

  $('join-request-accept').onclick = () => {
    if (!current) return;
    const id = current.requestId;
    room.acceptJoin(id);
    closeCurrent();
  };
  $('join-request-reject').onclick = () => {
    if (!current) return;
    const id = current.requestId;
    room.rejectJoin(id);
    closeCurrent();
  };
  $('join-request-dialog').addEventListener('cancel', event => { event.preventDefault(); $('join-request-reject').click(); });

  room.addEventListener('join-request', ({ detail }) => {
    if (!detail || typeof detail.requestId !== 'string') return;
    if (!queue.some(item => item.requestId === detail.requestId) && current?.requestId !== detail.requestId) queue.push(detail);
    if (!current) nextRequest();
  });
  room.addEventListener('join-request-cancelled', ({ detail }) => {
    showRoom.remove(detail?.requestId);
    if (current?.requestId === detail?.requestId) closeCurrent();
  });

  // Convidado aguardando aprovacao
  const showPending = message => {
    $('pending-text').textContent = typeof message === 'string' && message ? message : 'Aguardando o host aceitar…';
    $('pending-box').hidden = false;
  };
  const hidePending = () => { $('pending-box').hidden = true; };
  room.addEventListener('join-pending', ({ detail }) => showPending(detail?.message));
  room.addEventListener('join-cancelled', () => hidePending());
  room.addEventListener('connected', () => hidePending());
  room.addEventListener('state', ({ detail }) => { if (detail === 'offline' || detail === 'connected') hidePending(); });
  room.addEventListener('error', () => { hidePending(); if (!current && !queue.length) { const dialog = $('join-request-dialog'); if (dialog.open) dialog.close(); } });
  room.addEventListener('ended', () => { hidePending(); });
  $('cancel-join').onclick = () => {
    hidePending();
    if (room.role === 'guest' && !['offline', 'connected'].includes(room.state)) {
      room.cancelJoin();
      room.leave();
    }
  };

  // ---------------- F5: tela inicial "Como funciona" ----------------
  let welcomeDraft = null;
  let welcomePhotoReady = false;
  let welcomeBusy = false;

  function paintWelcomePreview() {
    const name = $('welcome-name').value.trim() || 'Visitante';
    const photo = welcomeDraft ?? Glup.app?.extras?.profile?.photo ?? '';
    const target = $('welcome-preview'); target.replaceChildren(Glup.avatar({ name, photo }));
  }
  function resetWelcome() {
    const profile = Glup.app?.extras?.profile || { name: '', photo: '' };
    welcomeDraft = null; welcomePhotoReady = false;
    $('welcome-name').value = profile.name === 'Visitante' ? '' : profile.name;
    $('welcome-photo').value = '';
    let seen = false; try { seen = localStorage.getItem(SEEN_KEY) === 'true'; } catch {}
    $('welcome-hide').checked = !seen;
    paintWelcomePreview();
  }
  function openWelcome() {
    const dialog = $('welcome-dialog');
    resetWelcome();
    if (!dialog.open) {
      dialog.showModal();
      // O foco automatico no campo de nome rolava o dialogo no celular e escondia o passo 1.
      dialog.scrollTop = 0;
      requestAnimationFrame(() => { dialog.scrollTop = 0; });
    }
  }
  $('welcome-name').oninput = () => paintWelcomePreview();
  $('welcome-photo').onchange = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      $('welcome-save').disabled = true;
      welcomeDraft = await Glup.imageFile(file, 128, 40000);
      welcomePhotoReady = true;
      paintWelcomePreview();
    } catch (error) { showError(error.message); }
    finally { $('welcome-save').disabled = false; }
  };
  $('welcome-remove-photo').onclick = () => { welcomeDraft = ''; welcomePhotoReady = true; $('welcome-photo').value = ''; paintWelcomePreview(); };
  $('welcome-form').onsubmit = event => {
    event.preventDefault();
    if (welcomeBusy) return;
    welcomeBusy = true;
    const currentProfile = Glup.app?.extras?.profile || { name: 'Visitante', photo: '' };
    const name = $('welcome-name').value.trim();
    const photo = welcomePhotoReady ? (welcomeDraft || '') : (welcomeDraft ?? currentProfile.photo);
    const profile = Glup.cleanProfile({ name: name || (photo ? 'Visitante' : 'Visitante'), photo });
    try {
      localStorage.setItem('glup-profile-v2', JSON.stringify(profile));
      if ($('welcome-hide').checked) localStorage.setItem(SEEN_KEY, 'true'); else localStorage.removeItem(SEEN_KEY);
      Glup.app?.extras?.applyProfile(profile);
      $('welcome-dialog').close();
    } catch { showError('Não foi possível salvar seu perfil neste dispositivo.'); }
    finally { welcomeBusy = false; }
  };
  $('welcome-dialog').addEventListener('close', () => {
    // Fechar sem salvar (Esc) respeita a escolha "não mostrar novamente".
    try { if ($('welcome-hide').checked) localStorage.setItem(SEEN_KEY, 'true'); } catch {}
  });
  $('welcome-dialog').addEventListener('cancel', event => { event.preventDefault(); $('welcome-dialog').close(); });
  $('open-welcome').onclick = () => { const help = $('help-dialog'); if (help.open) help.close(); openWelcome(); };

  window.Glup.openWelcome = openWelcome;
  // Abre na primeira vez depois que os modulos carregarem (defer).
  let seen = false; try { seen = localStorage.getItem(SEEN_KEY) === 'true'; } catch { seen = false; }
  if (!seen) setTimeout(() => { if (!document.querySelector('dialog[open]')) openWelcome(); }, 350);
})();
