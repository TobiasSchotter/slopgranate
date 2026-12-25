// Synthesized cinematic pyrotechnic foley via Web Audio API (OFF by default, zero clinks)

export class SoundEngine {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.fuseSource = null;
    this.fuseGain = null;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (!this.enabled) this.stopFuse();
    return this.enabled;
  }

  _ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) this.ctx = new Ctx();
    }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
    return this.ctx;
  }

  startFuse() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    this.stopFuse();

    const dur = 2.0;
    const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const pop = Math.random() > 0.994 ? (Math.random() * 2 - 1) * 1.6 : 0;
      ch[i] = (Math.random() * 2 - 1) * 0.22 + pop;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2800;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 8200;

    const gain = ctx.createGain();
    gain.gain.value = 0.055;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    this.fuseSource = src;
    this.fuseGain = gain;
  }

  stopFuse() {
    if (this.fuseSource) {
      try { this.fuseSource.stop(); } catch (_) {}
      this.fuseSource.disconnect();
      this.fuseSource = null;
    }
    if (this.fuseGain) {
      this.fuseGain.disconnect();
      this.fuseGain = null;
    }
  }

  playExplosion() {
    this.stopFuse();
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 14;
    comp.ratio.value = 6;
    comp.connect(ctx.destination);

    // 1) Crisp supersonic pressure crack (0 - 110ms)
    const crackLen = Math.floor(ctx.sampleRate * 0.12);
    const crackBuf = ctx.createBuffer(1, crackLen, ctx.sampleRate);
    const cData = crackBuf.getChannelData(0);
    for (let i = 0; i < crackLen; i++) {
      cData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.017));
    }
    const crack = ctx.createBufferSource();
    crack.buffer = crackBuf;
    const crackBp = ctx.createBiquadFilter();
    crackBp.type = "bandpass";
    crackBp.frequency.value = 1650;
    crackBp.Q.value = 0.7;
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.75, now);
    crack.connect(crackBp);
    crackBp.connect(crackGain);
    crackGain.connect(comp);
    crack.start(now);

    // 2) Deep chest-thump sub-bass shockwave (86 Hz -> 20 Hz)
    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(86, now);
    sub.frequency.exponentialRampToValueAtTime(20, now + 0.9);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.85, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
    sub.connect(subGain);
    subGain.connect(comp);
    sub.start(now);
    sub.stop(now + 1.45);

    // 3) Cavernous brownian detonation roar (2.6s)
    const roarDur = 2.6;
    const roarLen = Math.floor(ctx.sampleRate * roarDur);
    const roarBuf = ctx.createBuffer(1, roarLen, ctx.sampleRate);
    const rData = roarBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < roarLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.038 * white) / 1.038;
      const env = Math.pow(1 - i / roarLen, 1.85);
      rData[i] = lastOut * 5.4 * env;
    }
    const roar = ctx.createBufferSource();
    roar.buffer = roarBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(720, now);
    lp.frequency.exponentialRampToValueAtTime(85, now + roarDur);
    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.74, now);
    roarGain.gain.exponentialRampToValueAtTime(0.001, now + roarDur);
    roar.connect(lp);
    lp.connect(roarGain);
    roarGain.connect(comp);
    roar.start(now);
  }

  playThrow() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.16;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI);
      d[i] = (Math.random() * 2 - 1) * env * 0.25;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(360, now);
    bp.frequency.exponentialRampToValueAtTime(1150, now + dur);
    bp.Q.value = 1.4;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  playBounce(intensity = 0.6) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const amp = Math.min(1, Math.max(0.12, intensity));

    // Heavy cast-iron thud
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(135 + amp * 45, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32 * amp, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);

    // Subtle metallic ring overtone
    const ring = ctx.createOscillator();
    ring.type = "sine";
    ring.frequency.setValueAtTime(420 + amp * 120, now);
    ring.frequency.exponentialRampToValueAtTime(290, now + 0.09);
    const rGain = ctx.createGain();
    rGain.gain.setValueAtTime(0.06 * amp, now);
    rGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    ring.connect(rGain);
    rGain.connect(ctx.destination);
    ring.start(now);
    ring.stop(now + 0.11);
  }

  playTargetHit(combo = 1) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitch = 320 * Math.pow(1.12, Math.min(combo - 1, 6));

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.45, now + 0.11);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playWaveClear() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [330, 440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.07;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    });
  }
}
