/**
 * スマホ・タブレット向けマルチタッチ仮想コントローラUI。
 * - 左スティック：360度アナログ移動
 * - 右エリアドラッグ：TPS視点カメラ操作（Pointer Lock不要）
 * - MAIN / SUB / JUMP / STEP / MODE(F) / MENU ボタン
 * - 画面下部のMAIN・SUBスロットパレット直接タップ切替
 */
export class TouchControlsUI {
  constructor(input, onPausePressed) {
    this.input = input;
    this.onPausePressed = onPausePressed;

    this.elLayer = document.getElementById('touch-controls-layer');
    this.elLookPad = document.getElementById('touch-look-pad');
    this.elJoyZone = document.getElementById('touch-joy-zone');
    this.elJoyBase = document.getElementById('touch-joy-base');
    this.elJoyKnob = document.getElementById('touch-joy-knob');

    this.btnMain = document.getElementById('touch-btn-main');
    this.btnSub = document.getElementById('touch-btn-sub');
    this.btnJump = document.getElementById('touch-btn-jump');
    this.btnStep = document.getElementById('touch-btn-step');
    this.btnMode = document.getElementById('touch-btn-mode');
    this.btnSubMode = document.getElementById('touch-btn-sub-mode');
    this.btnPause = document.getElementById('touch-btn-pause');

    this.elMainPalette = document.getElementById('hud-main-palette');
    this.elSubPalette = document.getElementById('hud-sub-palette');

    this.joyTouchId = null;
    this.joyOriginX = 0;
    this.joyOriginY = 0;
    this.joyMaxRadius = 44;

    this.lookTouchId = null;
    this.lookLastX = 0;
    this.lookLastY = 0;
    this.lookSensitivity = 2.05;

    this.enabled = false;
    this._bindEvents();
    this.setEnabled(this.detectTouchDevice());
  }

  detectTouchDevice() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('touch') === '1') return true;
      if (params.get('touch') === '0') return false;
      const saved = localStorage.getItem('border_trigger_touch_ui');
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch {
      // Ignore
    }
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const hasTouch = 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0;
    return Boolean(coarse && hasTouch);
  }

  setEnabled(enabled, persist = false) {
    this.enabled = Boolean(enabled);
    this.input.setTouchMode(this.enabled);
    if (this.elLayer) {
      this.elLayer.classList.toggle('hidden', !this.enabled);
    }
    document.body.classList.toggle('touch-mode', this.enabled);
    if (persist) {
      try {
        localStorage.setItem('border_trigger_touch_ui', this.enabled ? '1' : '0');
      } catch {
        // Ignore
      }
    }
    if (!this.enabled) {
      this._resetAllTouches();
    }
  }

  _resetAllTouches() {
    this.joyTouchId = null;
    this.lookTouchId = null;
    this.input.setTouchMove(0, 0);
    this.input.setTouchMain(false);
    this.input.setTouchSub(false);
    if (this.elJoyKnob) {
      this.elJoyKnob.style.transform = 'translate(-50%, -50%)';
    }
    this.btnMain?.classList.remove('pressed');
    this.btnSub?.classList.remove('pressed');
  }

  _bindEvents() {
    // 1. 左バーチャルスティック（マルチタッチID追跡）
    if (this.elJoyZone) {
      this.elJoyZone.addEventListener(
        'touchstart',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          if (this.joyTouchId !== null) return;
          const t = e.changedTouches[0];
          this.joyTouchId = t.identifier;
          const rect = this.elJoyBase.getBoundingClientRect();
          this.joyOriginX = rect.left + rect.width / 2;
          this.joyOriginY = rect.top + rect.height / 2;
          this._updateJoystick(t.clientX, t.clientY);
        },
        { passive: false }
      );

      this.elJoyZone.addEventListener(
        'touchmove',
        (e) => {
          if (!this.enabled || this.joyTouchId === null) return;
          e.preventDefault();
          for (const t of e.changedTouches) {
            if (t.identifier === this.joyTouchId) {
              this._updateJoystick(t.clientX, t.clientY);
              break;
            }
          }
        },
        { passive: false }
      );

      const endJoy = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === this.joyTouchId) {
            this.joyTouchId = null;
            this.input.setTouchMove(0, 0);
            if (this.elJoyKnob) {
              this.elJoyKnob.style.transform = 'translate(-50%, -50%)';
            }
            break;
          }
        }
      };
      this.elJoyZone.addEventListener('touchend', endJoy, { passive: true });
      this.elJoyZone.addEventListener('touchcancel', endJoy, { passive: true });
    }

    // 2. 右側カメラ視点操作パッド
    if (this.elLookPad) {
      this.elLookPad.addEventListener(
        'touchstart',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          if (this.lookTouchId !== null) return;
          const t = e.changedTouches[0];
          this.lookTouchId = t.identifier;
          this.lookLastX = t.clientX;
          this.lookLastY = t.clientY;
        },
        { passive: false }
      );

      this.elLookPad.addEventListener(
        'touchmove',
        (e) => {
          if (!this.enabled || this.lookTouchId === null) return;
          e.preventDefault();
          for (const t of e.changedTouches) {
            if (t.identifier === this.lookTouchId) {
              const dx = (t.clientX - this.lookLastX) * this.lookSensitivity;
              const dy = (t.clientY - this.lookLastY) * this.lookSensitivity;
              this.lookLastX = t.clientX;
              this.lookLastY = t.clientY;
              this.input.addTouchLook(dx, dy);
              break;
            }
          }
        },
        { passive: false }
      );

      const endLook = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === this.lookTouchId) {
            this.lookTouchId = null;
            break;
          }
        }
      };
      this.elLookPad.addEventListener('touchend', endLook, { passive: true });
      this.elLookPad.addEventListener('touchcancel', endLook, { passive: true });
    }

    // 3. MAIN / SUB ホールド対応ボタン（長押しチャージ・シールド展開に完全対応）
    this._bindHoldButton(this.btnMain, (down) => this.input.setTouchMain(down));
    this._bindHoldButton(this.btnSub, (down) => this.input.setTouchSub(down));

    // 4. JUMP / STEP / MODE-M(F) / MODE-S(R) / MENU タップボタン
    this._bindTapButton(this.btnJump, () => this.input.triggerTouchJump());
    this._bindTapButton(this.btnStep, () => this.input.triggerTouchStep());
    this._bindTapButton(this.btnMode, () => this.input.triggerTouchMainMode());
    this._bindTapButton(this.btnSubMode, () => this.input.triggerTouchSubMode());
    this._bindTapButton(this.btnPause, () => {
      this._resetAllTouches();
      if (this.onPausePressed) this.onPausePressed();
    });

    // 5. MAIN / SUB パレットスロットの直接タップ切替（クリック・タッチ両対応）
    const bindPaletteTap = (container, hand) => {
      if (!container) return;
      const handler = (e) => {
        const slotEl = e.target.closest('.palette-slot');
        if (!slotEl) return;
        const idx = parseInt(slotEl.dataset.index, 10);
        if (Number.isNaN(idx)) return;
        e.preventDefault();
        e.stopPropagation();
        if (hand === 'main') this.input.selectMainSlot(idx);
        else this.input.selectSubSlot(idx);
      };
      container.addEventListener('touchstart', handler, { passive: false });
      container.addEventListener('mousedown', (e) => {
        if (!this.enabled) return;
        handler(e);
      });
    };
    bindPaletteTap(this.elMainPalette, 'main');
    bindPaletteTap(this.elSubPalette, 'sub');

    window.addEventListener('blur', () => this._resetAllTouches());
  }

  _updateJoystick(clientX, clientY) {
    let dx = clientX - this.joyOriginX;
    let dy = clientY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    const maxR = this.joyMaxRadius;
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    if (this.elJoyKnob) {
      this.elJoyKnob.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
    }

    const normX = Math.abs(dx) < 6 ? 0 : dx / maxR;
    const normFwd = Math.abs(dy) < 6 ? 0 : -dy / maxR;
    this.input.setTouchMove(normX, normFwd);
  }

  _bindHoldButton(btn, onChange) {
    if (!btn) return;
    let activeTouchId = null;

    btn.addEventListener(
      'touchstart',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        if (activeTouchId !== null) return;
        activeTouchId = e.changedTouches[0].identifier;
        btn.classList.add('pressed');
        onChange(true);
      },
      { passive: false }
    );

    const endTouch = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === activeTouchId) {
          activeTouchId = null;
          btn.classList.remove('pressed');
          onChange(false);
          break;
        }
      }
    };
    btn.addEventListener('touchend', endTouch, { passive: true });
    btn.addEventListener('touchcancel', endTouch, { passive: true });

    // テスト・タブレットのマウスクリック互換
    btn.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add('pressed');
      onChange(true);
    });
    window.addEventListener('mouseup', () => {
      if (btn.classList.contains('pressed') && activeTouchId === null) {
        btn.classList.remove('pressed');
        onChange(false);
      }
    });
  }

  _bindTapButton(btn, onTap) {
    if (!btn) return;
    btn.addEventListener(
      'touchstart',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('pressed');
        onTap();
        setTimeout(() => btn.classList.remove('pressed'), 130);
      },
      { passive: false }
    );
    btn.addEventListener('click', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      e.stopPropagation();
      onTap();
    });
  }
}
