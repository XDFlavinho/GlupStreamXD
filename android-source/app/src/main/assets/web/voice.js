/* Voz em estrela. No host, cada espectador recebe uma mistura que exclui a própria voz. */
(() => {
  const $=id=>document.getElementById(id);
  const lowBuffer=pc=>{for(const receiver of pc?.getReceivers()||[])try{if('jitterBufferTarget' in receiver)receiver.jitterBufferTarget=30;}catch{}};
  class Voice {
    constructor(room,error) {
      this.room=room;this.error=error;this.calls=new Map();this.sources=new Map();this.outputs=new Map();this.epoch=0;
      $('voice-join').onclick=()=>this.join();$('voice-leave').onclick=()=>this.leave();$('voice-mute').onclick=()=>this.mute();
      $('voice-resume').onclick=()=>this.resume();
      room.addEventListener('voice-call',e=>this.accept(e.detail));
      room.addEventListener('voice-state',e=>{if(this.room.role==='host' && e.detail?.active===false && e.detail.sender)this.close(e.detail.sender);});
      room.addEventListener('member-left',e=>this.close(e.detail.id));
      room.addEventListener('state',e=>{if(['offline','reconnecting'].includes(e.detail))this.stop();this.update();});
      document.addEventListener('visibilitychange',()=>{if(document.hidden && Glup.mobile)this.leave();});
    }
    context() {
      if(!this.ctx || this.ctx.state==='closed'){this.ctx=new AudioContext({latencyHint:'interactive'});this.listen=this.ctx.createGain();this.listen.gain.value=this.local?1:0;this.listen.connect(this.ctx.destination);}
      return this.ctx;
    }
    prepareHost(){this.context().resume().catch(()=>{$('voice-resume').hidden=false;});}
    async resume(){try{await this.ctx?.resume();await this.audio?.play();$('voice-resume').hidden=true;}catch{this.error('Toque novamente para ativar o som da voz.');}}
    async join() {
      if(this.local || this.joining || !['waiting','connected'].includes(this.room.state))return;
      this.joining=true;this.update();const epoch=++this.epoch;let media;
      try {
        this.context();await this.ctx.resume();media=await Glup.microphone();
        if(epoch!==this.epoch){media.getTracks().forEach(t=>t.stop());return;}
        this.local=media;this.muted=false;media.getAudioTracks()[0].onended=()=>this.leave();
        if(this.room.role==='host'){this.setSource(this.room.peer.id,media);this.listen.gain.value=1;}
        else{const call=this.room.peer.call(this.room.target,media,{metadata:{kind:'voice',protocol:3}});if(!call)throw new Error();this.bind(call);}
        this.room.voiceState(true);
      }catch(e){media?.getTracks().forEach(t=>t.stop());this.leave();this.error(Glup.microphoneError(e));}
      finally{this.joining=false;this.update();}
    }
    setSource(id,media){this.sources.get(id)?.disconnect();const source=this.context().createMediaStreamSource(media);this.sources.set(id,source);if(id!==this.room.peer.id)source.connect(this.listen);this.remix();}
    remix(){for(const [id,output] of this.outputs){for(const source of this.sources.values())try{source.disconnect(output.mixer);}catch{}for(const [from,source] of this.sources)if(from!==id)source.connect(output.mixer);}}
    accept(call){
      if(this.room.role!=='host' || !this.room.links.get(call.peer)?.ready){call.close();return;}
      // Se o convidado saiu e voltou para a voz antes de a chamada antiga fechar, troca a antiga pela nova.
      if(this.calls.has(call.peer))this.close(call.peer);
      const ctx=this.context(),output=ctx.createMediaStreamDestination(),mixer=ctx.createDynamicsCompressor();mixer.threshold.value=-12;mixer.knee.value=12;mixer.ratio.value=4;mixer.attack.value=0.003;mixer.release.value=0.15;mixer.connect(output);this.outputs.set(call.peer,{mixer,stream:output.stream});this.remix();
      this.bind(call);call.answer(output.stream);ctx.resume().catch(()=>{$('voice-resume').hidden=false;});
    }
    anchor(record,media){
      try{record.anchor?.pause();if(record.anchor)record.anchor.srcObject=null;record.anchor?.remove();}catch{}
      // No host, a trilha remota do WebRTC só começa a ser decodificada quando um media element a consome;
      // o elemento fica mudo e oculto (a audição e a mistura continuam no WebAudio).
      const el=document.createElement('audio');el.hidden=true;el.muted=true;el.autoplay=true;el.srcObject=media;record.anchor=el;document.body.appendChild(el);el.play().catch(()=>{});
    }
    bind(call){
      const record={media:call};this.calls.set(call.peer,record);
      record.timer=setTimeout(()=>{if(this.calls.get(call.peer)===record && call.peerConnection?.connectionState!=='connected'){this.close(call.peer);if(this.room.role==='guest')this.leave();this.error('A voz não conectou. Toque em Entrar na voz para tentar novamente.');}},20000);
      const tune=async()=>{const pc=call.peerConnection;lowBuffer(pc);for(const sender of pc?.getSenders()||[]){if(sender.track?.kind!=='audio')continue;try{const p=sender.getParameters();if(p.encodings?.length){p.encodings[0].maxBitrate=32000;await sender.setParameters(p);}}catch{}}};
      call.on('stream',media=>{if(this.calls.get(call.peer)!==record)return;clearTimeout(record.timer);if(this.room.role==='host'){this.anchor(record,media);this.setSource(call.peer,media);}else{this.audio?.pause();this.audio=new Audio();this.audio.srcObject=media;this.audio.autoplay=true;this.audio.play().catch(()=>{$('voice-resume').hidden=false;});}tune();this.update();});
      call.on('close',()=>{if(this.calls.get(call.peer)===record){this.close(call.peer);if(this.room.role==='guest')this.leave();}});
      call.on('error',()=>{if(this.calls.get(call.peer)===record){this.close(call.peer);if(this.room.role==='guest')this.leave();this.error('A voz deste participante foi interrompida; chat e vídeo continuam.');}});
      call.peerConnection?.addEventListener('connectionstatechange',()=>{if(call.peerConnection.connectionState==='connected'){clearTimeout(record.timer);tune();}if(call.peerConnection.connectionState==='failed'){this.close(call.peer);if(this.room.role==='guest')this.leave();}});
      tune();this.update();
    }
    mute(){if(!this.local)return;this.muted=!this.muted;this.local.getAudioTracks().forEach(t=>t.enabled=!this.muted);this.update();}
    close(id){const record=this.calls.get(id);this.calls.delete(id);clearTimeout(record?.timer);try{record?.anchor?.pause();if(record?.anchor)record.anchor.srcObject=null;record?.anchor?.remove();}catch{}record?.media.close();this.sources.get(id)?.disconnect();this.sources.delete(id);const output=this.outputs.get(id);if(output)for(const source of this.sources.values())try{source.disconnect(output.mixer);}catch{}output?.mixer.disconnect();output?.stream.getTracks().forEach(t=>t.stop());this.outputs.delete(id);this.update();}
    leave(){this.epoch++;const local=this.local;this.local=null;local?.getTracks().forEach(t=>{t.onended=null;t.stop();});this.sources.get(this.room.peer?.id)?.disconnect();this.sources.delete(this.room.peer?.id);if(this.listen)this.listen.gain.value=0;if(this.room.role!=='host'){for(const id of [...this.calls.keys()])this.close(id);this.audio?.pause();if(this.audio)this.audio.srcObject=null;}if(local)this.room.voiceState(false);this.muted=false;this.update();}
    stop(){this.leave();for(const id of [...this.calls.keys()])this.close(id);this.sources.clear();this.outputs.clear();this.ctx?.close().catch(()=>{});this.ctx=null;this.listen=null;this.audio?.pause();this.audio=null;$('voice-resume').hidden=true;}
    update(){const enabled=['connected','waiting'].includes(this.room.state);$('voice-join').disabled=!enabled||this.joining;$('voice-join').hidden=!!this.local;$('voice-mute').hidden=!this.local;$('voice-leave').hidden=!this.local;$('voice-mute').textContent=this.muted?'Ativar mic':'Silenciar mic';$('voice-status').textContent=this.local?(this.muted?'Microfone silenciado':'Microfone ligado')+(this.room.role==='host'?` · ${this.calls.size} na voz`:''):'Microfone desligado';$('voice-status').classList.toggle('mic-on',!!this.local&&!this.muted);}
  }
  Object.assign(Glup,{Voice,lowBuffer});
})();
