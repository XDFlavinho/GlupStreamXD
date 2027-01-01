(() => {
  const $=id=>document.getElementById(id);
  class Enhancements {
    constructor(room,chat,transfers,voice,error) {
      this.room=room;this.chat=chat;this.transfers=transfers;this.voice=voice;this.error=error;this.recordEpoch=0;
      $('settings-button').onclick=()=>$('settings-dialog').showModal();
      $('settings-profile').onclick=()=>{ $('settings-dialog').close(); $('profile-dialog').showModal(); };
      const themes=['dark','brand','light','cream','midnight','forest','ocean','sunset','rose','contrast'];let theme=localStorage.getItem('glup-theme')||'dark';if(!themes.includes(theme))theme='dark';
      $('theme').value=theme;document.documentElement.dataset.theme=theme;
      $('theme').onchange=()=>{document.documentElement.dataset.theme=$('theme').value;localStorage.setItem('glup-theme',$('theme').value);Glup.app?.stats?.render?.();};
      $('reduce-motion').checked=localStorage.getItem('glup-reduce-motion')==='true';$('reduce-motion').onchange=()=>localStorage.setItem('glup-reduce-motion',$('reduce-motion').checked);
      $('sound-enabled').checked=localStorage.getItem('glup-sound')!=='false';$('sound-volume').value=localStorage.getItem('glup-volume')||'25';
      $('sound-enabled').onchange=()=>localStorage.setItem('glup-sound',$('sound-enabled').checked);
      $('sound-volume').oninput=()=>localStorage.setItem('glup-volume',$('sound-volume').value);
      $('sound-test').onclick=()=>this.sound('message');
      document.addEventListener('pointerdown',()=>{if(!this.soundContext)this.soundContext=new AudioContext({latencyHint:'interactive'});if(this.soundContext.state!=='running')this.soundContext.resume().catch(()=>{});});
      room.addEventListener('data',e=>{if(['chat','sticker'].includes(e.detail.type)&&e.detail.sender!==room.peer?.id)this.sound('message');});
      room.addEventListener('member-joined',()=>this.sound('join'));room.addEventListener('member-left',()=>this.sound('leave'));room.addEventListener('transfer-complete',()=>this.sound('done'));
      $('emoji-button').onclick=()=>$('emoji-dialog').showModal();
      for(const emoji of ['😀','😂','🤣','😊','😍','🥰','😎','🤔','😢','😭','😡','😮','🤯','🥳','😴','🙏','👍','👎','👏','👋','🤝','💪','❤️','💜','🔥','✨','🎉','🎮','🚀','💯','👀','✅','❌','☕','🍿','🐱']){const b=document.createElement('button');b.textContent=emoji;b.setAttribute('aria-label',emoji);b.onclick=()=>{const input=$('message');if(input.value.length+emoji.length<=4000){input.setRangeText(emoji,input.selectionStart,input.selectionEnd,'end');$('emoji-dialog').close();input.focus();}};$('emoji-grid').append(b);}
      $('attachment-button').onclick=()=>$('attachment-file').click();$('attachment-file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)transfers.send(f);};
      $('gif-file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f){$('stickers-dialog').close();transfers.send(f,'gif');}};
      $('clear-chat').onclick=()=>{chat.reset();$('chat-empty').hidden=false;};
      $('record-button').onclick=()=>this.record();$('record-stop').onclick=()=>{if(this.recorder?.state==='recording')this.recorder.stop();};$('record-discard').onclick=()=>$('record-dialog').close();$('record-close').onclick=()=>$('record-dialog').close();
      $('record-dialog').addEventListener('close',()=>this.cancelRecording());
      $('record-send').onclick=()=>{const file=this.recordFile;if(file){$('record-dialog').close();transfers.send(file,'audio');}};
      room.addEventListener('state',e=>{const enabled=['waiting','connected'].includes(e.detail);for(const id of ['emoji-button','attachment-button','record-button'])$(id).disabled=!enabled;if(!enabled){$('record-dialog').close();this.cancelRecording();}});
      document.addEventListener('visibilitychange',()=>{if(document.hidden&&Glup.mobile){$('record-dialog').close();this.cancelRecording();}});
    }
    sound(kind){
      if(!$('sound-enabled').checked || Date.now()-(this.lastSound||0)<350 || !this.soundContext || this.soundContext.state!=='running')return;
      this.lastSound=Date.now();const ctx=this.soundContext,volume=Number($('sound-volume').value)/100*0.16;
      const notes={message:[740,988],join:[523,659,784],leave:[659,440],done:[784,1046]}[kind]||[740];
      notes.forEach((hz,i)=>{const oscillator=ctx.createOscillator(),gain=ctx.createGain(),start=ctx.currentTime+i*0.08;oscillator.type='sine';oscillator.frequency.value=hz;gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(volume,start+0.015);gain.gain.exponentialRampToValueAtTime(0.001,start+0.12);oscillator.connect(gain);gain.connect(ctx.destination);oscillator.start(start);oscillator.stop(start+0.13);oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};});
    }
    async record(){
      if(!window.MediaRecorder)return this.error('Este dispositivo não oferece gravação de áudio. Atualize o WebView.');
      if(this.transfers.outgoing)return this.error('Aguarde o envio atual antes de gravar.');
      this.cancelRecording();const epoch=++this.recordEpoch;
      $('record-status').textContent='Preparando microfone…';$('record-preview').hidden=true;$('record-send').hidden=true;$('record-stop').hidden=false;$('record-stop').disabled=true;$('record-dialog').showModal();
      let media;
      try{
        media=await Glup.microphone();if(epoch!==this.recordEpoch){media.getTracks().forEach(t=>t.stop());return;}this.recordMedia=media;
        const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(m=>MediaRecorder.isTypeSupported(m));if(!mime)throw new Error('Formato de gravação não disponível.');
        const recorder=this.recorder=new MediaRecorder(media,{mimeType:mime,audioBitsPerSecond:32000}),parts=[];let size=0;const started=Date.now();
        recorder.ondataavailable=e=>{if(e.data.size){parts.push(e.data);size+=e.data.size;if(size>500000&&recorder.state==='recording')recorder.stop();}};
        recorder.onerror=()=>{this.error('A gravação foi interrompida. Tente novamente.');$('record-dialog').close();};
        recorder.onstop=()=>{media.getTracks().forEach(t=>t.stop());clearInterval(this.recordTimer);if(epoch!==this.recordEpoch)return;const blob=new Blob(parts,{type:mime});if(!blob.size||blob.size>524288){this.error('O áudio está vazio ou excedeu o limite.');$('record-dialog').close();return;}this.recordFile=new File([blob],'audio-'+new Date().toISOString().replace(/[:.]/g,'-')+(mime.includes('mp4')?'.m4a':mime.includes('ogg')?'.ogg':'.webm'),{type:mime});this.previewUrl=URL.createObjectURL(blob);$('record-preview').src=this.previewUrl;$('record-preview').hidden=false;$('record-stop').hidden=true;$('record-send').hidden=false;$('record-status').textContent='Ouça a prévia e escolha Enviar áudio.';};
        recorder.start(250);$('record-stop').disabled=false;$('record-status').textContent='Gravando · 0 / 60 s';this.recordTimer=setInterval(()=>{const seconds=Math.floor((Date.now()-started)/1000);$('record-status').textContent=`Gravando · ${seconds} / 60 s`;if(seconds>=60&&recorder.state==='recording')recorder.stop();},250);
      }catch(e){media?.getTracks().forEach(t=>t.stop());if(epoch===this.recordEpoch){$('record-dialog').close();this.error(e.message==='Formato de gravação não disponível.'?e.message:Glup.microphoneError(e));}}
    }
    cancelRecording(){this.recordEpoch++;clearInterval(this.recordTimer);if(this.recorder?.state==='recording')this.recorder.stop();this.recordMedia?.getTracks().forEach(t=>t.stop());this.recordMedia=null;this.recorder=null;this.recordFile=null;$('record-preview').pause();$('record-preview').removeAttribute('src');if(this.previewUrl)URL.revokeObjectURL(this.previewUrl);this.previewUrl=null;}
  }
  Glup.Enhancements=Enhancements;
})();
