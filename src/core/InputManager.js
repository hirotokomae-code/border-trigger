/**
 * キーボード・マウス・Pointer Lock API を一元管理する入力マネージャ。
 */
export class InputManager {
  constructor(domElement) {
    this.domElement = domElement;
    this.keys = new Set();
    this.isPointerLocked = false;
    this.enabled = false;
    this.touchMode = false;

    this.mouseDX = 0;
    this.mouseDY = 0;

    // タッチ操作用アナログ入力（キーボード入力と合成）
    this.touchForward = 0;
    this.touchRight = 0;

    this.mainDown = false;
    this.subDown = false;
    this.mainJustPressed = false;
    this.mainJustReleased = false;
    this.subJustPressed = false;
    this.subJustReleased = false;

    this.jumpPressed = false;
    this.stepPressed = false;
    this.mainModeTogglePressed = false;
    this.subModeTogglePressed = false;
    this.pendingMainSlot = null;
    this.pendingSubSlot = null;
    this.pendingSubDelta = 0;

    this.onLockChange = null;
    this.onPauseToggle = null;

    this._bindEvents();
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (!this.enabled) return;
      this.keys.add(e.code);

      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) this.jumpPressed = true;
      }
      if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
        this.stepPressed = true;
      }

      // Main slots: 1-4
      if (!e.repeat) {
        if (e.code === 'Digit1') this.pendingMainSlot = 0;
        else if (e.code === 'Digit2') this.pendingMainSlot = 1;
        else if (e.code === 'Digit3') this.pendingMainSlot = 2;
        else if (e.code === 'Digit4') this.pendingMainSlot = 3;
        // Sub slots: Q/E cycle or Z/X/C/V direct
        else if (e.code === 'KeyQ') this.pendingSubDelta -= 1;
        else if (e.code === 'KeyE') this.pendingSubDelta += 1;
        else if (e.code === 'KeyZ') this.pendingSubSlot = 0;
        else if (e.code === 'KeyX') this.pendingSubSlot = 1;
        else if (e.code === 'KeyC') this.pendingSubSlot = 2;
        else if (e.code === 'KeyV') this.pendingSubSlot = 3;
        // Mode toggle: F = MAIN(右手)専用 / R = SUB(左手)専用
        else if (e.code === 'KeyF') this.mainModeTogglePressed = true;
        else if (e.code === 'KeyR') this.subModeTogglePressed = true;
        // Pause toggle (works even when Pointer Lock is unavailable)
        else if ((e.code === 'Escape' || e.code === 'KeyP') && !this.isPointerLocked) {
          if (this.onPauseToggle) this.onPauseToggle();
        }
      }
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onMouseMove = (e) => {
      if (!this.enabled || !this.isPointerLocked) return;
      // 異常なスパイクを抑制
      const dx = Math.max(-180, Math.min(180, e.movementX || 0));
      const dy = Math.max(-180, Math.min(180, e.movementY || 0));
      this.mouseDX += dx;
      this.mouseDY += dy;
    };

    this._onMouseDown = (e) => {
      if (!this.enabled || !this.isPointerLocked) return;
      if (e.button === 0) {
        this.mainDown = true;
        this.mainJustPressed = true;
      } else if (e.button === 2) {
        this.subDown = true;
        this.subJustPressed = true;
      } else if (e.button === 1) {
        e.preventDefault();
        this.mainModeTogglePressed = true;
      }
    };

    this._onMouseUp = (e) => {
      if (e.button === 0 && this.mainDown) {
        this.mainDown = false;
        this.mainJustReleased = true;
      } else if (e.button === 2 && this.subDown) {
        this.subDown = false;
        this.subJustReleased = true;
      }
    };

    this._onWheel = (e) => {
      if (!this.enabled || !this.isPointerLocked) return;
      if (Math.abs(e.deltaY) > 4) {
        this.pendingSubDelta += e.deltaY > 0 ? 1 : -1;
      }
    };

    this._onContextMenu = (e) => {
      if (this.enabled) e.preventDefault();
    };

    this._onPointerLockChange = () => {
      this.isPointerLocked = document.pointerLockElement === this.domElement;
      if (!this.isPointerLocked) {
        this.resetButtons();
      }
      if (this.onLockChange) this.onLockChange(this.isPointerLocked);
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('contextmenu', this._onContextMenu);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
  }

  requestPointerLock() {
    if (this.touchMode) return;
    if (this.domElement && this.domElement.requestPointerLock) {
      try {
        const res = this.domElement.requestPointerLock();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore browser rejections when pointer lock is unavailable
      }
    }
  }

  setTouchMode(enabled) {
    this.touchMode = Boolean(enabled);
    if (this.touchMode) {
      this.exitPointerLock();
    }
  }

  setTouchMove(right, forward) {
    this.touchRight = Math.max(-1, Math.min(1, Number(right) || 0));
    this.touchForward = Math.max(-1, Math.min(1, Number(forward) || 0));
  }

  addTouchLook(dx, dy) {
    if (!this.enabled) return;
    this.mouseDX += Math.max(-180, Math.min(180, dx));
    this.mouseDY += Math.max(-180, Math.min(180, dy));
  }

  setTouchMain(down) {
    if (!this.enabled) return;
    const next = Boolean(down);
    if (next && !this.mainDown) this.mainJustPressed = true;
    else if (!next && this.mainDown) this.mainJustReleased = true;
    this.mainDown = next;
  }

  setTouchSub(down) {
    if (!this.enabled) return;
    const next = Boolean(down);
    if (next && !this.subDown) this.subJustPressed = true;
    else if (!next && this.subDown) this.subJustReleased = true;
    this.subDown = next;
  }

  triggerTouchJump() {
    if (this.enabled) this.jumpPressed = true;
  }

  triggerTouchStep() {
    if (this.enabled) this.stepPressed = true;
  }

  triggerTouchMainMode() {
    if (this.enabled) this.mainModeTogglePressed = true;
  }

  triggerTouchSubMode() {
    if (this.enabled) this.subModeTogglePressed = true;
  }

  triggerTouchModeToggle() {
    this.triggerTouchMainMode();
  }

  selectMainSlot(idx) {
    if (this.enabled && idx >= 0 && idx < 4) this.pendingMainSlot = idx;
  }

  selectSubSlot(idx) {
    if (this.enabled && idx >= 0 && idx < 4) this.pendingSubSlot = idx;
  }

  exitPointerLock() {
    if (document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  resetButtons() {
    this.keys.clear();
    this.touchForward = 0;
    this.touchRight = 0;
    this.mainDown = false;
    this.subDown = false;
    this.mainJustPressed = false;
    this.mainJustReleased = false;
    this.subJustPressed = false;
    this.subJustReleased = false;
    this.jumpPressed = false;
    this.stepPressed = false;
    this.mainModeTogglePressed = false;
    this.subModeTogglePressed = false;
    this.pendingMainSlot = null;
    this.pendingSubSlot = null;
    this.pendingSubDelta = 0;
  }

  consumeFrame() {
    const keyFwd = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const keyRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const snapshot = {
      forward: Math.max(-1, Math.min(1, keyFwd + this.touchForward)),
      right: Math.max(-1, Math.min(1, keyRight + this.touchRight)),
      mouseDX: this.mouseDX,
      mouseDY: this.mouseDY,
      mainDown: this.mainDown,
      subDown: this.subDown,
      mainJustPressed: this.mainJustPressed,
      mainJustReleased: this.mainJustReleased,
      subJustPressed: this.subJustPressed,
      subJustReleased: this.subJustReleased,
      jumpPressed: this.jumpPressed,
      stepPressed: this.stepPressed,
      mainModeTogglePressed: this.mainModeTogglePressed,
      subModeTogglePressed: this.subModeTogglePressed,
      pendingMainSlot: this.pendingMainSlot,
      pendingSubSlot: this.pendingSubSlot,
      pendingSubDelta: this.pendingSubDelta,
    };

    this.mouseDX = 0;
    this.mouseDY = 0;
    this.mainJustPressed = false;
    this.mainJustReleased = false;
    this.subJustPressed = false;
    this.subJustReleased = false;
    this.jumpPressed = false;
    this.stepPressed = false;
    this.mainModeTogglePressed = false;
    this.subModeTogglePressed = false;
    this.pendingMainSlot = null;
    this.pendingSubSlot = null;
    this.pendingSubDelta = 0;

    return snapshot;
  }
}
