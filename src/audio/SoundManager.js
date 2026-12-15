/**
 * Web Audio API による外部アセット不要のSFタクティカル効果音(SE)＆BGMシンセサイザー。
 * ブラウザの自動再生制限に対応し、最初のユーザー操作で AudioContext を安全に有効化する。
 */
export class SoundManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.seGain = null;
    this.bgmGain = null;

    this.muted = false;
    this.bgmEnabled = true;
    this.volume = 0.7;

    this._bgmTimer = null;
    this._bgmStep = 0;
    this._noiseBuffer = null;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      this.seGain = this.ctx.createGain();
      this.seGain.gain.value = 0.85;
      this.seGain.connect(this.masterGain);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.24;
      this.bgmGain.connect(this.masterGain);

      this._createNoiseBuffer();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 1.2;
    const buf = this.ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buf;
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setBgmEnabled(enabled) {
    this.bgmEnabled = Boolean(enabled);
    if (!this.bgmEnabled) {
      this.stopBgm();
    }
  }

  _ready() {
    if (this.muted) return false;
    this.unlock();
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  // ------------------------------------------------------------------
  // 戦闘用サイバーBGM（軽量ステップシーケンサー）
  // ------------------------------------------------------------------
  startBgm() {
    if (!this.bgmEnabled) return;
    this.unlock();
    if (this._bgmTimer) return;

    // ボーダー防衛戦風の緊迫感あるサイバーアルペジオ (128 BPM 16分音符 ≒ 117ms)
    const bassNotes = [110, 110, 130.81, 110, 98, 98, 123.47, 146.83];
    const leadNotes = [440, 0, 523.25, 659.25, 587.33, 0, 523.25, 392, 440, 0, 659.25, 783.99, 659.25, 587.33, 523.25, 0];

    this._bgmStep = 0;
    this._bgmTimer = setInterval(() => {
      if (!this.bgmEnabled || this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const step = this._bgmStep++;

      // パルスベース (8分ごと)
      if (step % 2 === 0) {
        const freq = bassNotes[Math.floor(step / 2) % bassNotes.length];
        this._tone(freq, 'sawtooth', 0.14, 0.16, this.bgmGain, 320);
      }

      // サイバーシンセリード
      const lead = leadNotes[step % leadNotes.length];
      if (lead > 0) {
        this._tone(lead, 'triangle', 0.09, 0.08, this.bgmGain, 1600);
      }

      // 軽いハイハット刻み
      if (step % 2 === 1 && this._noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this._noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 6500;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.035, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
        src.connect(hp).connect(g).connect(this.bgmGain);
        src.start(now);
        src.stop(now + 0.04);
      }
    }, 125);
  }

  stopBgm() {
    if (this._bgmTimer) {
      clearInterval(this._bgmTimer);
      this._bgmTimer = null;
    }
  }

  _tone(freq, type, duration, gainVal, dest, filterFreq = 0) {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    if (filterFreq > 0) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterFreq;
      osc.connect(f).connect(g).connect(dest);
    } else {
      osc.connect(g).connect(dest);
    }
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  // ------------------------------------------------------------------
  // 個別タクティカル効果音 (SE)
  // ------------------------------------------------------------------

  /** TRIGGER ON 起動音 */
  playTriggerOn() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const freqs = [392, 523.25, 783.99, 1046.5];
    freqs.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.055);
      g.gain.setValueAtTime(0.001, now + i * 0.055);
      g.gain.linearRampToValueAtTime(0.18, now + i * 0.055 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.24);
      osc.connect(g).connect(this.seGain);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.26);
    });
  }

  /** スロット切替クリック */
  playSlotSwitch() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.045);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g).connect(this.seGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** モード切替音 (F) */
  playModeToggle() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    [620, 930].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.05);
      g.gain.setValueAtTime(0.12, now + idx * 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.05 + 0.08);
      osc.connect(g).connect(this.seGain);
      osc.start(now + idx * 0.05);
      osc.stop(now + idx * 0.05 + 0.09);
    });
  }

  /** 高速ステップ回避音 */
  playStep() {
    if (!this._ready() || !this._noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, now);
    bp.frequency.exponentialRampToValueAtTime(480, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    src.connect(bp).connect(g).connect(this.seGain);
    src.start(now);
    src.stop(now + 0.18);
  }

  /** 斬撃音（弧月・スコーピオン・旋空） */
  playSlash(isHeavy = false, isSenku = false) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const dur = isSenku ? 0.38 : isHeavy ? 0.28 : 0.15;

    // 金属＆エネルギーのスイープ
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isSenku ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(isSenku ? 1350 : isHeavy ? 960 : 780, now);
    osc.frequency.exponentialRampToValueAtTime(isSenku ? 140 : 190, now + dur);
    g.gain.setValueAtTime(isSenku ? 0.28 : isHeavy ? 0.22 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g).connect(this.seGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // 風切りノイズ
    if (this._noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this._noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isSenku ? 2600 : 2000, now);
      bp.frequency.exponentialRampToValueAtTime(500, now + dur);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(isSenku ? 0.28 : 0.16, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(bp).connect(ng).connect(this.seGain);
      src.start(now);
      src.stop(now + dur + 0.02);
    }
  }

  /** 射撃発射音（アステロイド / ハウンド / メテオラ / アイビス） */
  playShoot(triggerId = 'asteroid') {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;

    if (triggerId === 'ibis') {
      // アイビス：重厚な高出力狙撃音
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.42);
      g.gain.setValueAtTime(0.38, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      osc.connect(g).connect(this.seGain);
      osc.start(now);
      osc.stop(now + 0.46);

      if (this._noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this._noiseBuffer;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3400, now);
        lp.frequency.exponentialRampToValueAtTime(300, now + 0.36);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.32, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
        src.connect(lp).connect(ng).connect(this.seGain);
        src.start(now);
        src.stop(now + 0.38);
      }
      return;
    }

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (triggerId === 'meteora') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(310, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.16);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    } else if (triggerId === 'hound') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.13);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    } else {
      // アステロイド
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.09);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    }
    osc.connect(g).connect(this.seGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  /** グラスホッパー跳躍音 */
  playGrasshopper() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.18);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g).connect(this.seGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /** メテオラ＆壁破壊の爆発音 */
  playExplosion() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.48);
    sg.gain.setValueAtTime(0.38, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    sub.connect(sg).connect(this.seGain);
    sub.start(now);
    sub.stop(now + 0.52);

    if (this._noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this._noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, now);
      lp.frequency.exponentialRampToValueAtTime(160, now + 0.45);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      src.connect(lp).connect(ng).connect(this.seGain);
      src.start(now);
      src.stop(now + 0.48);
    }
  }

  /** ヒット確認 / シールド防御音 */
  playHit(blocked = false) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (blocked) {
      // 硬質な六角シールド弾き音
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1420, now);
      osc.frequency.exponentialRampToValueAtTime(860, now + 0.11);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    } else {
      // ヒット確認ティック音
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1250, now);
      osc.frequency.exponentialRampToValueAtTime(1650, now + 0.05);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    }
    osc.connect(g).connect(this.seGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  /** シールド破壊音 */
  playShieldBreak() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    [1320, 990, 660, 440].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + idx * 0.035);
      g.gain.setValueAtTime(0.14, now + idx * 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.035 + 0.14);
      osc.connect(g).connect(this.seGain);
      osc.start(now + idx * 0.035);
      osc.stop(now + idx * 0.035 + 0.16);
    });
  }

  /** ベイルアウト緊急脱出の光柱音 */
  playBailOut() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(2200, now + 0.72);
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.28, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    osc.connect(g).connect(this.seGain);
    osc.start(now);
    osc.stop(now + 0.88);
  }

  /** 勝敗リザルトファンファーレ */
  playResult(victory) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const notes = victory ? [523.25, 659.25, 783.99, 1046.5] : [392, 349.23, 311.13, 261.63];
    notes.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.11);
      g.gain.setValueAtTime(0.18, now + i * 0.11);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.36);
      osc.connect(g).connect(this.seGain);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.38);
    });
  }
}
