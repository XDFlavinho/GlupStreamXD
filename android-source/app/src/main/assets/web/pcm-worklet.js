/* Converte PCM cru do ajudante nativo em uma trilha de audio WebRTC continua.
   Quando nao ha dados (app fechou/trocando), a saida fica em silencio - nunca usa audio do sistema. */
class GlupPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.srcRate = 48000;
    this.ctxRate = sampleRate;
    this.channels = 2;
    this.bits = 32;
    this.isFloat = true;
    this.capacity = 0;
    this.left = new Float32Array(0);
    this.right = new Float32Array(0);
    this.readPos = 0;
    this.writePos = 0;
    this.length = 0;
    this.frac = 0;
    this.levelAcc = 0;
    this.levelCount = 0;
    this.port.onmessage = event => this.onMessage(event.data);
  }
  ensureCapacity() {
    const needed = Math.max(4096, Math.round(this.ctxRate * 3));
    if (this.capacity >= needed) return;
    const oldLeft = this.left, oldRight = this.right, oldLength = this.length;
    const oldStart = this.readPos;
    this.left = new Float32Array(needed);
    this.right = new Float32Array(needed);
    for (let i = 0; i < oldLength; i++) {
      const index = (oldStart + i) % oldLeft.length;
      this.left[i] = oldLeft[index];
      this.right[i] = oldRight[index];
    }
    this.readPos = 0;
    this.writePos = oldLength % needed;
    this.length = oldLength;
    this.capacity = needed;
  }
  onMessage(message) {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'format') {
      this.srcRate = Math.max(8000, Math.min(192000, Number(message.sampleRate) || 48000));
      this.channels = Math.max(1, Math.min(8, Number(message.channels) || 2));
      this.bits = Number(message.bits) || 32;
      this.isFloat = message.float === true;
      this.ensureCapacity();
      return;
    }
    if (message.type === 'clear') { this.readPos = 0; this.writePos = 0; this.length = 0; this.frac = 0; return; }
    if (message.type !== 'pcm' || !message.buffer) return;
    try { this.pushPcm(message.buffer); } catch {}
  }
  pushPcm(buffer) {
    const view = new DataView(buffer);
    const bytesPerSample = this.bits === 8 ? 1 : this.bits / 8;
    const frameBytes = bytesPerSample * this.channels;
    if (frameBytes <= 0) return;
    const frames = Math.floor(buffer.byteLength / frameBytes);
    if (frames <= 0) return;
    this.ensureCapacity();
    const read = (offset) => {
      if (this.bits === 32 && this.isFloat) return view.getFloat32(offset, true);
      if (this.bits === 16) return view.getInt16(offset, true) / 32768;
      if (this.bits === 32) return view.getInt32(offset, true) / 2147483648;
      if (this.bits === 8) return (view.getInt8(offset) - 128) / 128;
      if (this.bits === 24) {
        const b0 = view.getUint8(offset), b1 = view.getUint8(offset + 1), b2 = view.getInt8(offset + 2);
        return ((b2 << 16) | (b1 << 8) | b0) / 8388608;
      }
      return 0;
    };
    for (let f = 0; f < frames; f++) {
      const base = f * frameBytes;
      let left, right;
      if (this.channels === 1) { left = right = read(base); }
      else { left = read(base); right = read(base + bytesPerSample); }
      // Se o buffer de saida estiver cheio, descarta o mais antigo para manter o audio atual.
      if (this.length >= this.capacity) {
        this.readPos = (this.readPos + 1) % this.capacity;
        this.length--;
      }
      this.left[this.writePos] = left;
      this.right[this.writePos] = right;
      this.writePos = (this.writePos + 1) % this.capacity;
      this.length++;
    }
  }
  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || !output[0]) return true;
    const outL = output[0], outR = output[1] || output[0];
    const frames = outL.length;
    const step = this.srcRate / this.ctxRate;
    let peak = 0;
    for (let i = 0; i < frames; i++) {
      let l = 0, r = 0;
      if (this.capacity > 0 && this.length > 1) {
        const pos = this.readPos + this.frac;
        const i0 = Math.floor(pos) % this.capacity;
        const i1 = (i0 + 1) % this.capacity;
        const mix = pos - Math.floor(pos);
        l = this.left[i0] * (1 - mix) + this.left[i1] * mix;
        r = this.right[i0] * (1 - mix) + this.right[i1] * mix;
        this.frac += step;
        while (this.frac >= 1 && this.length > 0) {
          this.frac -= 1;
          this.readPos = (this.readPos + 1) % this.capacity;
          this.length--;
        }
      }
      outL[i] = l;
      outR[i] = r;
      const amp = Math.max(Math.abs(l), Math.abs(r));
      if (amp > peak) peak = amp;
    }
    this.levelAcc = Math.max(this.levelAcc, peak);
    this.levelCount++;
    if (this.levelCount >= 6) {
      this.port.postMessage({ type: 'level', value: Math.min(1, this.levelAcc) });
      this.levelAcc = 0;
      this.levelCount = 0;
    }
    return true;
  }
}
registerProcessor('glup-pcm', GlupPcmProcessor);
