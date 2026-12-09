// 風切り音：白い雑音をフィルターで削って作る。速いほど高く大きく
export class WindAudio {
  constructor() { this.ctx = null; this.muted = false; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);

    // ヒューという高めの音
    this.bp = ctx.createBiquadFilter();
    this.bp.type = 'bandpass'; this.bp.Q.value = 0.9; this.bp.frequency.value = 400;
    this.gHi = ctx.createGain(); this.gHi.gain.value = 0;
    src.connect(this.bp).connect(this.gHi).connect(this.master);

    // ゴーという低い音
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass'; this.lp.frequency.value = 180;
    this.gLo = ctx.createGain(); this.gLo.gain.value = 0;
    src.connect(this.lp).connect(this.gLo).connect(this.master);
    src.start();
  }

  update(airspeed, gust) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = airspeed;
    this.bp.frequency.setTargetAtTime(220 + v * 48 + gust * 120, t, 0.12);
    this.gHi.gain.setTargetAtTime(Math.min(0.45, 0.0011 * v * v) * (1 + 0.35 * gust), t, 0.08);
    this.gLo.gain.setTargetAtTime(Math.min(0.9, 0.0035 * v * v) * (1 + 0.5 * gust), t, 0.1);
  }

  thud(strength) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(1.5, 0.3 + strength * 0.25), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.6);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }
}
