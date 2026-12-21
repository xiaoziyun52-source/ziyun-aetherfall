// WebAudio 全合成音效：无外部音频文件。首次用户交互后初始化，M 静音。
class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.noiseBuf = null;
    this.padNodes = null;
    this.lastPlay = {}; // 同类音效节流，避免叠爆
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.42;
    // 简单压缩，防止多音效叠加爆音
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(this.ctx.destination);
    // 预生成噪声缓冲
    const len = this.ctx.sampleRate * 1.2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.startPad();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.42, this.ctx.currentTime, 0.03);
    }
  }

  // 环境 pad：低音量双振荡 + 缓慢滤波扫动，营造夜林氛围
  startPad() {
    if (!this.ctx || this.padNodes) return;
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0.0;
    gain.gain.setTargetAtTime(0.035, ctx.currentTime, 2.5);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain).connect(filter.frequency);
    const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 110;      // A2
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 164.81;  // E3
    const o3 = ctx.createOscillator(); o3.type = 'triangle'; o3.frequency.value = 220.5;
    const g3 = ctx.createGain(); g3.gain.value = 0.35;
    o1.connect(filter); o2.connect(filter); o3.connect(g3).connect(filter);
    filter.connect(gain).connect(this.master);
    o1.start(); o2.start(); o3.start(); lfo.start();
    this.padNodes = { gain, o1, o2, o3, lfo };
  }

  throttle(key, ms) {
    const now = performance.now();
    if (this.lastPlay[key] && now - this.lastPlay[key] < ms) return true;
    this.lastPlay[key] = now;
    return false;
  }

  tone({ type = 'sine', from = 440, to = null, dur = 0.2, vol = 0.2, delay = 0, curve = 'exp' }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, from), t0);
    if (to !== null) {
      if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
      else osc.frequency.linearRampToValueAtTime(Math.max(20, to), t0 + dur);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise({ dur = 0.3, vol = 0.2, delay = 0, filterType = 'lowpass', from = 1200, to = 200, q = 0.7 }) {
    if (!this.ctx || !this.noiseBuf) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, to), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0, Math.random() * 0.8);
    src.stop(t0 + dur + 0.05);
  }

  // ---------- 游戏音效 ----------
  shoot() { // 火球发射
    if (this.throttle('shoot', 70)) return;
    this.noise({ dur: 0.22, vol: 0.10, filterType: 'bandpass', from: 500, to: 1800, q: 1.2 });
    this.tone({ type: 'sawtooth', from: 320, to: 90, dur: 0.18, vol: 0.045 });
  }
  hit() {
    if (this.throttle('hit', 60)) return;
    this.noise({ dur: 0.12, vol: 0.13, from: 900, to: 240 });
    this.tone({ type: 'triangle', from: 210, to: 80, dur: 0.12, vol: 0.10 });
  }
  explosion(big = false) {
    if (this.throttle('boom', 90)) return;
    this.noise({ dur: big ? 0.85 : 0.42, vol: big ? 0.34 : 0.20, from: big ? 1600 : 1100, to: 60 });
    this.tone({ type: 'sine', from: big ? 130 : 110, to: 34, dur: big ? 0.8 : 0.4, vol: big ? 0.34 : 0.20 });
  }
  frost() {
    this.noise({ dur: 0.55, vol: 0.16, filterType: 'highpass', from: 2600, to: 5200 });
    this.tone({ type: 'sine', from: 1560, to: 2340, dur: 0.4, vol: 0.07 });
    this.tone({ type: 'sine', from: 2093, to: 3136, dur: 0.5, vol: 0.05, delay: 0.06 });
    this.tone({ type: 'triangle', from: 880, to: 440, dur: 0.35, vol: 0.06 });
  }
  blink() {
    this.tone({ type: 'sine', from: 520, to: 1560, dur: 0.22, vol: 0.12 });
    this.tone({ type: 'sine', from: 1040, to: 2093, dur: 0.26, vol: 0.06, delay: 0.04 });
    this.noise({ dur: 0.25, vol: 0.05, filterType: 'bandpass', from: 900, to: 3200, q: 2 });
  }
  dash() {
    if (this.throttle('dash', 150)) return;
    this.noise({ dur: 0.2, vol: 0.09, filterType: 'bandpass', from: 600, to: 2400, q: 1.4 });
  }
  meteorWarn() {
    this.tone({ type: 'sine', from: 1800, to: 700, dur: 0.7, vol: 0.05 });
  }
  meteorFall() {
    if (this.throttle('mfall', 160)) return;
    this.noise({ dur: 0.5, vol: 0.10, filterType: 'bandpass', from: 2400, to: 500, q: 1.6 });
  }
  shadowBolt() {
    if (this.throttle('shadow', 120)) return;
    this.tone({ type: 'sawtooth', from: 740, to: 220, dur: 0.3, vol: 0.05 });
    this.tone({ type: 'sine', from: 1108, to: 554, dur: 0.28, vol: 0.045 });
  }
  hurt() {
    if (this.throttle('hurt', 140)) return;
    this.tone({ type: 'square', from: 180, to: 90, dur: 0.16, vol: 0.09 });
    this.noise({ dur: 0.14, vol: 0.10, from: 700, to: 200 });
  }
  shieldHit() {
    if (this.throttle('shield', 120)) return;
    this.tone({ type: 'sine', from: 1318, to: 987, dur: 0.22, vol: 0.09 });
  }
  pickup(heal = true) {
    const base = heal ? 659 : 784;
    this.tone({ type: 'sine', from: base, to: base, dur: 0.14, vol: 0.10 });
    this.tone({ type: 'sine', from: base * 1.5, to: base * 1.5, dur: 0.22, vol: 0.10, delay: 0.08 });
  }
  enemyDie() {
    if (this.throttle('edie', 90)) return;
    this.tone({ type: 'triangle', from: 392, to: 98, dur: 0.32, vol: 0.09 });
    this.noise({ dur: 0.25, vol: 0.06, filterType: 'highpass', from: 1800, to: 3800 });
  }
  swing() {
    if (this.throttle('swing', 130)) return;
    this.noise({ dur: 0.14, vol: 0.06, filterType: 'bandpass', from: 1800, to: 600, q: 2 });
  }
  charge() {
    this.tone({ type: 'sawtooth', from: 82, to: 165, dur: 0.55, vol: 0.10 });
    this.noise({ dur: 0.55, vol: 0.07, from: 300, to: 900 });
  }
  horn(boss = false) { // 波次号角
    const notes = boss ? [196, 196, 294] : [262, 392];
    notes.forEach((f, i) => {
      this.tone({ type: 'sawtooth', from: f, to: f, dur: 0.55, vol: 0.055, delay: i * 0.22 });
      this.tone({ type: 'triangle', from: f * 2, to: f * 2, dur: 0.5, vol: 0.05, delay: i * 0.22 });
    });
  }
  bossRoar() {
    this.tone({ type: 'sawtooth', from: 98, to: 55, dur: 1.1, vol: 0.16 });
    this.tone({ type: 'square', from: 147, to: 73, dur: 1.0, vol: 0.07 });
    this.noise({ dur: 1.0, vol: 0.10, from: 500, to: 90 });
  }
  portal() {
    if (this.throttle('portal', 200)) return;
    this.tone({ type: 'sine', from: 330, to: 990, dur: 0.45, vol: 0.05 });
    this.tone({ type: 'sine', from: 495, to: 1480, dur: 0.45, vol: 0.03, delay: 0.05 });
  }
  uiClick() { this.tone({ type: 'sine', from: 880, to: 1175, dur: 0.12, vol: 0.08 }); }
  denied() { this.tone({ type: 'square', from: 196, to: 147, dur: 0.16, vol: 0.06 }); }
  victory() {
    [523, 659, 784, 1047].forEach((f, i) => {
      this.tone({ type: 'triangle', from: f, to: f, dur: 0.65, vol: 0.13, delay: i * 0.17 });
      this.tone({ type: 'sine', from: f * 2, to: f * 2, dur: 0.5, vol: 0.04, delay: i * 0.17 });
    });
    this.tone({ type: 'triangle', from: 1319, to: 1319, dur: 1.1, vol: 0.11, delay: 0.72 });
  }
  defeat() {
    [392, 370, 330, 262].forEach((f, i) => {
      this.tone({ type: 'triangle', from: f, to: f * 0.97, dur: 0.7, vol: 0.12, delay: i * 0.26 });
    });
    this.tone({ type: 'sine', from: 131, to: 98, dur: 1.6, vol: 0.12, delay: 0.9 });
  }
}

export const audio = new GameAudio();
