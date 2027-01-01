/* Arquivos em blocos pequenos e ritmados: mensagens/voz não esperam um arquivo inteiro. */
(() => {
  const $ = id => document.getElementById(id), CHUNK = 8192;
  const base64 = bytes => { let text=''; for(const byte of bytes) text+=String.fromCharCode(byte); return btoa(text); };
  const decode = value => Uint8Array.from(atob(value),c=>c.charCodeAt(0));
  const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const safeName = name => (String(name).replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g,'_').replace(/[. ]+$/g,'').slice(0,120) || 'anexo.bin');
  class Transfers {
    constructor(room, chat, error) {
      this.room=room; this.chat=chat; this.error=error; this.incoming=new Map(); this.urls=new Map(); this.epoch=0;
      room.addEventListener('file',e=>this.receive(e.detail));
      room.addEventListener('state',e=>{ if(e.detail==='offline' || e.detail==='reconnecting') this.reset(); });
      room.addEventListener('member-left',e=>{ for(const [key,item] of this.incoming) if(item.sender===e.detail.id) this.abort(key,true); });
      $('cancel-transfer').onclick=()=>this.cancel();
      this.sweeper=setInterval(()=>{for(const [key,item] of this.incoming) if(Date.now()-item.updated>30000) this.abort(key,true);},5000);
    }
    reset() { this.epoch++; this.outgoing=null; this.incoming.clear(); for(const {cleanup} of this.urls.values()) cleanup(); this.urls.clear(); $('transfer-status').hidden=true; }
    progress(text) { $('transfer-status').hidden=false; $('transfer-progress').textContent=text; $('cancel-transfer').hidden=!this.outgoing; }
    cancel() { const item=this.outgoing; this.outgoing=null; if(item) this.room.sendFile({type:'file-cancel',id:item.id}); this.progress('Envio cancelado.'); }
    abort(key,relay=false) { const item=this.incoming.get(key); if(!item)return; this.incoming.delete(key); if(relay && this.room.role==='host') this.room.relayFile({type:'file-cancel',id:item.id,sender:item.sender}); if(item.sender===this.room.peer?.id) this.outgoing=null; this.progress('Transferência cancelada ou interrompida; a sala continua conectada.'); }
    async send(file,kind='file') {
      if(this.outgoing) return this.error('Aguarde ou cancele o envio atual.');
      const limit=kind==='gif'?1048576:kind==='audio'?524288:4194304;
      if(!file || !file.size || file.size>limit) return this.error(`Escolha ${kind==='gif'?'um GIF de até 1 MB':kind==='audio'?'um áudio de até 512 KB':'um arquivo de até 4 MB'}.`);
      if(!['connected','waiting'].includes(this.room.state) || (this.room.role==='host' && !this.room.viewerCount))return this.error('Conecte ao menos um participante antes de enviar arquivos.');
      const item=this.outgoing={id:crypto.randomUUID()}, epoch=this.epoch;
      try {
        this.progress('Preparando arquivo…'); const bytes=new Uint8Array(await file.arrayBuffer());
        if(kind==='gif' && !/^GIF8[79]a$/.test(new TextDecoder().decode(bytes.slice(0,6)))) throw new Error('O arquivo não é um GIF válido.');
        const digest=await hash(bytes); if(this.outgoing!==item || epoch!==this.epoch)return;
        if(!this.room.sendFile({type:'file-start',id:item.id,kind,name:safeName(file.name),mime:file.type||'application/octet-stream',size:bytes.length,hash:digest}))throw new Error('Não foi possível iniciar o envio.');
        for(let offset=0,index=0;offset<bytes.length;offset+=CHUNK,index++) {
          if(this.outgoing!==item || epoch!==this.epoch)return;
          const deadline=Date.now()+10000;
          while([...this.room.links.values()].some(l=>l.ready && (l.conn.dataChannel?.bufferedAmount>65536 || l.conn.bufferSize>8))) { if(Date.now()>deadline)throw new Error('A rede está ocupada. Tente novamente quando o envio de vídeo estiver menor.'); await new Promise(r=>setTimeout(r,50)); if(this.outgoing!==item || epoch!==this.epoch)return; }
          if(!this.room.sendFile({type:'file-chunk',id:item.id,index,chunk:base64(bytes.slice(offset,offset+CHUNK))}))throw new Error('A conexão ficou ocupada. O envio foi cancelado.');
          this.progress(`Enviando ${safeName(file.name)} · ${Math.min(100,Math.round((offset+CHUNK)/bytes.length*100))}%`);
          const viewers=this.room.role==='host'?Math.max(1,this.room.viewerCount):10;
          const budget=Number($('bandwidth').value||12)*1000000/8;
          await new Promise(r=>setTimeout(r,Math.max(50,Math.ceil(CHUNK*viewers/(budget*0.12)*1000))));
        }
        if(this.outgoing!==item || epoch!==this.epoch)return;
        if(!this.room.sendFile({type:'file-end',id:item.id}))throw new Error('Não foi possível finalizar o envio.');
        this.outgoing=null; this.progress('Arquivo enviado. Os destinatários verificam a integridade antes de exibir.');
      } catch(e) { if(epoch===this.epoch) { this.cancel(); this.error(e.message||'Falha ao enviar arquivo.'); } }
    }
    async receive(p) {
      if(!Glup.filePacketOK(p) || !this.room.members.has(p.sender))return;
      const key=p.sender+':'+p.id, epoch=this.epoch;
      if(p.type==='file-start') {
        if(this.incoming.has(key))return;
        if(this.incoming.size>=3 || [...this.incoming.values()].some(x=>x.sender===p.sender)) { if(this.room.role==='host') this.room.relayFile({type:'file-cancel',id:p.id,sender:p.sender}); return; }
        const item={...p,chunks:[],received:0,updated:Date.now()}; this.incoming.set(key,item);
        if(this.room.role==='host' && !this.room.relayFile(p))this.abort(key,true);
        return;
      }
      if(p.type==='file-cancel') { if(p.sender===this.room.peer?.id && this.outgoing?.id===p.id){this.outgoing=null;this.progress('Envio cancelado pela sala.');} this.abort(key,this.room.role==='host'); return; }
      const item=this.incoming.get(key); if(!item)return;
      item.updated=Date.now();
      if(p.type==='file-chunk') {
        let bytes; try { bytes=decode(p.chunk); } catch { return this.abort(key,true); }
        if(p.index!==item.chunks.length || bytes.length>CHUNK || item.received+bytes.length>item.size) return this.abort(key,true);
        item.chunks.push(bytes); item.received+=bytes.length;
        if(this.room.role==='host' && !this.room.relayFile(p))return this.abort(key,true);
        if(!this.outgoing)this.progress(`Recebendo ${safeName(item.name)} · ${Math.round(item.received/item.size*100)}%`);
        return;
      }
      if(p.type==='file-end') {
        if(item.finishing)return; item.finishing=true;
        if(item.received!==item.size)return this.abort(key,true);
        const bytes=new Uint8Array(item.size);let offset=0;for(const part of item.chunks){bytes.set(part,offset);offset+=part.length;}
        if(await hash(bytes)!==item.hash) return this.abort(key,true);
        if(epoch!==this.epoch || this.incoming.get(key)!==item)return;
        if(item.kind==='gif' && !/^GIF8[79]a$/.test(new TextDecoder().decode(bytes.slice(0,6))))return this.abort(key,true);
        if(item.kind==='audio' && !/^audio\/(webm|ogg|mp4|wav)(;codecs=[a-z0-9,-]+)?$/.test(item.mime))return this.abort(key,true);
        if(this.room.role==='host' && !this.room.relayFile(p))return this.abort(key,true);
        this.incoming.delete(key);this.show(item,bytes);
        if(!this.outgoing)this.progress('Arquivo recebido e verificado.');
        this.room.emit('transfer-complete',{sender:p.sender});
      }
    }
    show(item,bytes) {
      const type=item.kind==='gif'?'image/gif':item.kind==='audio'?item.mime:'application/octet-stream';
      const blob=new Blob([bytes],{type}),url=URL.createObjectURL(blob),box=document.createElement('div');box.className='attachment';
      const cleanup=()=>{for(const audio of box.querySelectorAll('audio')){audio.pause();audio.removeAttribute('src');}bytes=null;URL.revokeObjectURL(url);this.urls.delete(url);box.replaceChildren(Object.assign(document.createElement('span'),{textContent:'Arquivo liberado da memória.'}));};
      this.urls.set(url,{size:bytes.length,cleanup});
      let total=[...this.urls.values()].reduce((sum,x)=>sum+x.size,0);for(const value of this.urls.values()){if(total<=32*1048576)break;total-=value.size;value.cleanup();}
      if(item.kind==='gif') {const img=document.createElement('img');img.className='chat-sticker';img.alt=safeName(item.name);img.loading='lazy'; if(localStorage.getItem('glup-reduce-motion')==='true'){const open=document.createElement('button');open.textContent='Mostrar GIF';open.onclick=()=>{img.src=url;open.replaceWith(img);};box.append(open);}else{img.src=url;box.append(img);}}
      if(item.kind==='audio'){const audio=document.createElement('audio');audio.src=url;audio.controls=true;audio.preload='metadata';box.append(audio);}
      const label=document.createElement('small');label.textContent=`${safeName(item.name)} · ${(bytes.length/1024).toFixed(0)} KB`;box.append(label);
      const save=document.createElement('button');save.textContent='Salvar arquivo';save.onclick=async()=>{if(!bytes)return;try{await desktop.saveFile(safeName(item.name),base64(bytes));}catch{this.error('Não foi possível salvar o arquivo.');}};box.append(save);
      this.chat.add({type:'attachment',sender:item.sender,element:box,cleanup});
    }
  }
  Object.assign(Glup,{Transfers,safeName});
})();
