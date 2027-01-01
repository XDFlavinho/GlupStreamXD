(() => {
  const REACTIONS = ['👍', '💜', '😂', '😮', '🎉', '👏'];
  const MESSAGE_ID = /^[a-zA-Z0-9_-]{6,64}$/;
  const newId = () => 'm-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));

  class Chat {
    constructor(room, error) {
      this.room = room; this.error = error; this.list = document.querySelector('#messages'); this.input = document.querySelector('#message'); this.typing = document.querySelector('#typing'); this.typers = new Map();
      this.byId = new Map(); this.session = []; this.replyTo = null;
      this.replyBar = document.querySelector('#reply-bar'); this.replyLabel = document.querySelector('#reply-label'); this.replyText = document.querySelector('#reply-preview-text');
      document.querySelector('#chat-form').onsubmit = event => { event.preventDefault(); this.send(); };
      // No celular com teclado aberto, mantem o campo de mensagem visivel na tela.
      this.input.addEventListener('focus', () => { setTimeout(() => { try { this.input.scrollIntoView({ block: 'nearest' }); } catch {} }, 80); });
      this.input.addEventListener('keydown', event => { if (event.key === 'Escape' && this.replyTo) { event.preventDefault(); this.clearReply(); } });
      this.input.oninput = () => { if (Date.now() - (this.lastTyped || 0) > 700) { room.send({ type: 'typing', active: true }); this.lastTyped = Date.now(); } clearTimeout(this.localTyping); this.localTyping = setTimeout(() => room.send({ type: 'typing', active: false }), 1000); };
      document.querySelector('#reply-cancel').onclick = () => this.clearReply();
      document.querySelector('#chat-export').onclick = () => this.export();
      room.addEventListener('data', ({ detail }) => {
        if (detail.type === 'chat' || detail.type === 'sticker') { this.add(detail); this.typers.delete(detail.sender); this.renderTyping(); }
        if (detail.type === 'reaction') this.react(detail);
        if (detail.type === 'typing' && detail.sender !== room.peer?.id) { if (detail.active) this.typers.set(detail.sender, Date.now()); else this.typers.delete(detail.sender); this.renderTyping(); }
      });
      this.typingInterval = setInterval(() => this.renderTyping(), 1000);
      room.addEventListener('state', ({ detail }) => { const enabled = detail === 'connected' || (room.role === 'host' && detail === 'waiting'); this.input.disabled = !enabled; document.querySelector('#send').disabled = !enabled; document.querySelector('#stickers-button').disabled = !enabled; if (!enabled) { this.typers.clear(); this.renderTyping(); this.clearReply(); } });
      const dialog = document.querySelector('#stickers-dialog');
      document.querySelector('#stickers-button').onclick = () => dialog.showModal();
      for (const [key, [emoji, label]] of Object.entries(Glup.STICKERS)) { const button = document.createElement('button'); button.className = 'sticker-choice'; const face = document.createElement('span'); face.textContent = emoji; const text = document.createElement('small'); text.textContent = label; button.append(face, text); button.onclick = () => { this.sendSticker({ sticker: key }); dialog.close(); }; document.querySelector('#sticker-grid').append(button); }
      document.querySelector('#sticker-file').onchange = async event => { try { const image = await Glup.imageFile(event.target.files[0], 256, 50000); this.sendSticker({ image }); dialog.close(); } catch (e) { error(e.message); } event.target.value = ''; };
    }
    selfId() { return this.room.peer?.id; }
    renderTyping() { const now = Date.now(); for (const [id, time] of this.typers) if (now - time > 2500) this.typers.delete(id); const names = [...this.typers.keys()].map(id => this.room.members.get(id)?.name || 'Alguém'); this.typing.textContent = names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' e outros estão digitando…' : names.length === 1 ? ' está digitando…' : ' estão digitando…') : ''; }
    remember(entry) { this.session.push({ time: Date.now(), ...entry }); if (this.session.length > 500) this.session.splice(0, this.session.length - 500); }
    reset() {
      for (const row of this.list.children) row.cleanup?.();
      this.list.replaceChildren(); this.input.value = ''; this.typers.clear(); this.byId.clear(); this.session = []; this.clearReply(); this.renderTyping(); clearTimeout(this.localTyping);
    }
    trim() { while (this.list.children.length > 200) { const first = this.list.firstElementChild; if (first.dataset.id) this.byId.delete(first.dataset.id); first.cleanup?.(); first.remove(); } }
    system(text) { const line = document.createElement('p'); line.className = 'system'; line.textContent = text; this.list.append(line); this.remember({ kind: 'system', text }); this.trim(); this.list.scrollTop = this.list.scrollHeight; }
    baseRow(data, own, profile) {
      const row = document.createElement('article'); row.className = 'message ' + (own ? 'own' : ''); row.append(Glup.avatar(profile));
      const body = document.createElement('div'); body.className = 'message-body';
      const meta = document.createElement('div'); meta.className = 'message-meta';
      const name = document.createElement('strong'); name.textContent = profile.name + (own ? ' · Você' : '');
      const time = document.createElement('time'); time.textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      meta.append(name, time); body.append(meta);
      return { row, body };
    }
    add(data) {
      document.querySelector('#chat-empty').hidden = true;
      const own = data.sender === this.room.peer?.id; const profile = this.room.members.get(data.sender) || { name: 'Participante' };
      const { row, body } = this.baseRow(data, own, profile);
      const id = typeof data.id === 'string' && MESSAGE_ID.test(data.id) ? data.id : '';
      if (id) row.dataset.id = id;
      let historyText = '';
      if (data.type === 'chat' && data.reply && typeof data.reply === 'object' && typeof data.reply.name === 'string' && typeof data.reply.text === 'string') {
        const reply = document.createElement('blockquote'); reply.className = 'reply-preview';
        const who = document.createElement('strong'); who.textContent = data.reply.name.slice(0, 24);
        const what = document.createElement('span'); what.textContent = data.reply.text.slice(0, 140);
        reply.append(who, what); body.append(reply);
      }
      if (data.type === 'sticker') {
        if (Glup.imageOK(data.image)) { const img = document.createElement('img'); img.className = 'chat-sticker'; img.src = data.image; img.alt = 'Figurinha de ' + profile.name; img.loading = 'lazy'; body.append(img); historyText = '[Figurinha]'; }
        else if (Glup.STICKERS[data.sticker]) { const sticker = document.createElement('div'); sticker.className = 'emoji-sticker'; const face = document.createElement('span'); face.textContent = Glup.STICKERS[data.sticker][0]; const label = document.createElement('small'); label.textContent = Glup.STICKERS[data.sticker][1]; sticker.append(face, label); body.append(sticker); historyText = `[Figurinha] ${Glup.STICKERS[data.sticker][0]} ${Glup.STICKERS[data.sticker][1]}`; }
      } else if (data.type === 'attachment') { body.append(data.element); row.cleanup = data.cleanup; historyText = '[Anexo]'; }
      else if (data.type === 'chat') { const text = document.createElement('p'); text.textContent = data.text; body.append(text); historyText = data.text; }

      if (id && (data.type === 'chat' || data.type === 'sticker')) {
        const tools = document.createElement('div'); tools.className = 'message-tools';
        if (data.type === 'chat') {
          const replyBtn = document.createElement('button'); replyBtn.type = 'button'; replyBtn.className = 'msg-action'; replyBtn.textContent = '↩ Responder'; replyBtn.setAttribute('aria-label', 'Responder a ' + profile.name);
          replyBtn.onclick = () => this.setReply(id); tools.append(replyBtn);
        }
        const reactBtn = document.createElement('button'); reactBtn.type = 'button'; reactBtn.className = 'msg-action'; reactBtn.textContent = '😊 Reagir'; reactBtn.setAttribute('aria-label', 'Reagir à mensagem de ' + profile.name);
        const picker = document.createElement('div'); picker.className = 'reaction-picker'; picker.hidden = true;
        for (const emoji of REACTIONS) { const b = document.createElement('button'); b.type = 'button'; b.textContent = emoji; b.setAttribute('aria-label', 'Reagir com ' + emoji); b.onclick = () => { picker.hidden = true; this.sendReaction(id, emoji); }; picker.append(b); }
        reactBtn.onclick = () => { picker.hidden = !picker.hidden; };
        tools.append(reactBtn);
        const reactionsBox = document.createElement('div'); reactionsBox.className = 'reactions'; reactionsBox.hidden = true;
        body.append(tools, picker, reactionsBox);
        this.byId.set(id, { row, body, reactionsBox, reactionsMap: new Map(), text: historyText.slice(0, 140), author: profile.name, own });
      }
      row.append(body); this.list.append(row); this.trim(); this.list.scrollTop = this.list.scrollHeight;
      if (data.type !== 'attachment') this.remember({ kind: data.type === 'sticker' ? 'sticker' : 'text', name: profile.name, own, text: historyText });
      if (!own && document.querySelector('#chat-panel').hidden) { const badge = document.querySelector('#unread'); badge.textContent = String(Math.min(99, Number(badge.textContent || 0) + 1)); badge.hidden = false; }
    }
    react(data) {
      const entry = this.byId.get(data.target); if (!entry) return;
      if (data.emoji === '') entry.reactionsMap.delete(data.sender); else entry.reactionsMap.set(data.sender, data.emoji);
      this.renderReactions(data.target, entry);
    }
    renderReactions(id, entry) {
      const counts = new Map();
      for (const [sender, emoji] of entry.reactionsMap) { if (!counts.has(emoji)) counts.set(emoji, []); counts.get(emoji).push(this.room.members.get(sender)?.name || 'Alguém'); }
      entry.reactionsBox.replaceChildren(); entry.reactionsBox.hidden = counts.size === 0;
      for (const [emoji, names] of counts) {
        const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'reaction-chip' + (entry.reactionsMap.get(this.selfId()) === emoji ? ' mine' : '');
        chip.title = names.join(', '); chip.setAttribute('aria-label', emoji + ' — ' + names.join(', '));
        chip.textContent = emoji + ' ' + names.length;
        chip.onclick = () => this.sendReaction(id, emoji);
        entry.reactionsBox.append(chip);
      }
    }
    sendReaction(targetId, emoji) {
      const entry = this.byId.get(targetId); if (!entry) return;
      const next = entry.reactionsMap.get(this.selfId()) === emoji ? '' : emoji;
      if (!this.room.send({ type: 'reaction', target: targetId, emoji: next })) this.error('Não foi possível enviar a reação. Confira a conexão.');
    }
    setReply(id) {
      const entry = this.byId.get(id); if (!entry || !entry.text) return;
      this.replyTo = { id, name: entry.author, text: entry.text };
      this.replyLabel.textContent = 'Respondendo a ' + entry.author;
      this.replyText.textContent = entry.text;
      this.replyBar.hidden = false; this.input.focus();
    }
    clearReply() { this.replyTo = null; this.replyBar.hidden = true; this.replyLabel.textContent = ''; this.replyText.textContent = ''; }
    exportText() {
      const roomLabel = this.room.roomId || '';
      const header = ['GlupStreamXD — conversa', roomLabel ? 'Sala: ' + roomLabel : '', 'Exportado em: ' + new Date().toLocaleString('pt-BR'), '----------------------------------------', ''];
      const lines = this.session.map(entry => {
        const time = new Date(entry.time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        if (entry.kind === 'system') return `[${time}] * ${entry.text}`;
        return `[${time}] ${entry.name}${entry.own ? ' (você)' : ''}: ${entry.text}`;
      });
      return [...header, ...lines].join('\r\n') + '\r\n';
    }
    async export() {
      const text = this.exportText();
      const name = 'glup-conversa-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.txt';
      try {
        const bytes = new TextEncoder().encode(text); let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const saved = await desktop.saveFile(name, btoa(binary));
        if (saved) this.system('Conversa exportada: ' + name);
      } catch { this.error('Não foi possível exportar a conversa.'); }
    }
    sendSticker(content) { if (Date.now() - (this.lastSticker || 0) < 850) return; if (this.room.send({ type: 'sticker', ...content, id: newId() })) this.lastSticker = Date.now(); else this.error('Não foi possível enviar a figurinha a todos. Confira a conexão e se todos estão na versão mais recente.'); }
    send() {
      const text = this.input.value.trim(); if (!text || text.length > 4000) return;
      const packet = { type: 'chat', text, id: newId() };
      if (this.replyTo) packet.reply = { ...this.replyTo };
      if (this.room.send(packet)) { this.input.value = ''; this.clearReply(); this.room.send({ type: 'typing', active: false }); this.input.focus(); }
      else this.error('A conexão está ocupada. Tente enviar novamente.');
    }
  }
  window.Glup.Chat = Chat;
})();
