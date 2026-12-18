import { getTriggerDef } from '../config/triggers.js';
import { TRAINING_DUMMY_MODES } from '../ai/TrainingDummyController.js';

function hexColor(num) {
  return `#${(Number(num) || 0x38d9ff).toString(16).padStart(6, '0')}`;
}

/**
 * トレーニングモード専用の計測UI・開閉式メニュー・その場トリガー編成変更モーダルを管理するUIクラス。
 */
export class TrainingUI {
  constructor({
    events,
    onToggleInfiniteTrion,
    onChangeDummyMode,
    onResetArena,
    onUpdateLoadout,
    onExitTraining,
    openTriggerPicker,
    onModalStateChange,
  }) {
    this.events = events;
    this.onToggleInfiniteTrion = onToggleInfiniteTrion;
    this.onChangeDummyMode = onChangeDummyMode;
    this.onResetArena = onResetArena;
    this.onUpdateLoadout = onUpdateLoadout;
    this.onExitTraining = onExitTraining;
    this.openTriggerPicker = openTriggerPicker;
    this.onModalStateChange = onModalStateChange;

    this.active = false;
    this.menuOpen = true;
    this.loadoutModalOpen = false;
    this.cursorUnlockedForMenu = false;
    this.infiniteTrion = true;
    this.dummyMode = 'stand';
    this.currentLoadout = {
      main: ['kogetsu', 'asteroid', 'meteora', 'ibis'],
      sub: ['shield', 'senku', 'grasshopper', 'bagworm'],
    };

    // ダメージ＆5秒ローリングDPS計測状態
    this.lastEnemyDamage = 0;
    this.lastEnemyTag = '';
    this.lastWallDamage = 0;
    this.lastWallBroken = false;
    this.hitLog = []; // { time: sec, dmg: number }
    this.targetDistance = 0;
    this.targetLabel = 'DUMMY-01';

    // DOM参照
    this.elRoot = document.getElementById('training-hud-root');
    this.elLastHit = document.getElementById('train-last-hit');
    this.elLastWall = document.getElementById('train-last-wall');
    this.elDps5s = document.getElementById('train-dps-5s');
    this.elDist = document.getElementById('train-target-dist');
    this.btnQuickReset = document.getElementById('btn-train-quick-reset');

    this.elMenuPanel = document.getElementById('training-menu-panel');
    this.btnMenuToggle = document.getElementById('btn-train-menu-toggle');
    this.elMenuBody = document.getElementById('training-menu-body');
    this.btnInfTrion = document.getElementById('btn-train-inf-trion');
    this.elDummyModeGroup = document.getElementById('train-dummy-mode-group');
    this.btnReset = document.getElementById('btn-train-reset');
    this.btnOpenLoadout = document.getElementById('btn-train-loadout');
    this.btnExit = document.getElementById('btn-train-exit');

    // 即時トリガー編成変更モーダル
    this.elLoadoutModal = document.getElementById('training-loadout-modal');
    this.elModalMainSlots = document.getElementById('train-modal-main-slots');
    this.elModalSubSlots = document.getElementById('train-modal-sub-slots');
    this.btnModalClose = document.getElementById('btn-train-loadout-close');
    this.btnModalDone = document.getElementById('btn-train-loadout-done');

    this._init();
  }

  _init() {
    this.btnMenuToggle?.addEventListener('click', () => {
      this.menuOpen = !this.menuOpen;
      this._renderMenuCollapse();
    });

    this.btnInfTrion?.addEventListener('click', () => {
      this.infiniteTrion = !this.infiniteTrion;
      this._renderInfTrion();
      if (this.onToggleInfiniteTrion) this.onToggleInfiniteTrion(this.infiniteTrion);
    });

    if (this.elDummyModeGroup) {
      this.elDummyModeGroup.innerHTML = '';
      for (const m of TRAINING_DUMMY_MODES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'train-mode-btn';
        btn.dataset.dummyMode = m.id;
        btn.title = m.desc;
        btn.textContent = m.label;
        btn.addEventListener('click', () => {
          this.setDummyMode(m.id);
          if (this.onChangeDummyMode) this.onChangeDummyMode(m.id);
        });
        this.elDummyModeGroup.appendChild(btn);
      }
    }

    const handleReset = () => {
      this.resetMetrics();
      if (this.onResetArena) this.onResetArena();
    };
    this.btnQuickReset?.addEventListener('click', handleReset);
    this.btnReset?.addEventListener('click', handleReset);

    this.btnOpenLoadout?.addEventListener('click', () => this.openLoadoutModal());
    this.btnExit?.addEventListener('click', () => {
      this.closeLoadoutModal(false);
      if (this.onExitTraining) this.onExitTraining();
    });

    this.btnModalClose?.addEventListener('click', () => this.closeLoadoutModal(true));
    this.btnModalDone?.addEventListener('click', () => this.closeLoadoutModal(true));
    this.elLoadoutModal?.addEventListener('click', (e) => {
      if (e.target === this.elLoadoutModal) this.closeLoadoutModal(true);
    });

    // イベント購読（対人＆対障害物ダメージ）
    this.events.on('playerHit', (ev) => {
      if (!this.active || !ev) return;
      const dmg = Math.max(0, Math.round(ev.rawDamage ?? ev.damage ?? 0));
      const nowSec = performance.now() / 1000;
      this.lastEnemyDamage = dmg;
      this.lastEnemyTag = ev.blocked ? '盾ガード' : dmg <= 1 ? '鉛弾/極小' : '';
      if (dmg > 0) {
        this.hitLog.push({ time: nowSec, dmg });
      }
      this._renderMetrics(nowSec);
    });

    this.events.on('obstacleHit', (ev) => {
      if (!this.active || !ev) return;
      this.lastWallDamage = Math.max(0, Math.round(ev.damage || 0));
      this.lastWallBroken = Boolean(ev.collapsed);
      this._renderMetrics(performance.now() / 1000);
    });

    // キーボードショートカット（M / Tab で即時トリガー編成、T でメニュー開閉・ポインターロック解除）
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      // ピッカーが開いている時はそちらの Escape に任せる
      const pickerEl = document.getElementById('trigger-picker-modal');
      const pickerOpen = pickerEl && !pickerEl.classList.contains('hidden');
      if (pickerOpen) return;

      if (e.code === 'KeyM' || e.code === 'Tab') {
        e.preventDefault();
        if (this.loadoutModalOpen) this.closeLoadoutModal(true);
        else this.openLoadoutModal();
        return;
      }

      if (e.code === 'KeyT') {
        e.preventDefault();
        if (document.pointerLockElement) {
          this.cursorUnlockedForMenu = true;
          document.exitPointerLock?.();
          if (!this.menuOpen) {
            this.menuOpen = true;
            this._renderMenuCollapse();
          }
        } else {
          this.cursorUnlockedForMenu = false;
          this.menuOpen = !this.menuOpen;
          this._renderMenuCollapse();
        }
        return;
      }

      if (e.code === 'Escape' && this.loadoutModalOpen) {
        e.preventDefault();
        this.closeLoadoutModal(true);
      }
    });
  }

  show(loadout, { infiniteTrion = true, dummyMode = 'stand' } = {}) {
    this.active = true;
    this.menuOpen = true;
    this.infiniteTrion = infiniteTrion;
    this.dummyMode = dummyMode;
    this.currentLoadout = {
      main: [...loadout.main],
      sub: [...loadout.sub],
    };
    this.resetMetrics();
    this._renderInfTrion();
    this.setDummyMode(dummyMode);
    this._renderMenuCollapse();
    this.elRoot?.classList.remove('hidden');
  }

  hide() {
    this.active = false;
    this.closeLoadoutModal(false);
    this.elRoot?.classList.add('hidden');
  }

  setDummyMode(mode) {
    this.dummyMode = mode;
    this.elDummyModeGroup?.querySelectorAll('.train-mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dummyMode === mode);
    });
  }

  resetMetrics() {
    this.lastEnemyDamage = 0;
    this.lastEnemyTag = '';
    this.lastWallDamage = 0;
    this.lastWallBroken = false;
    this.hitLog = [];
    this._renderMetrics(performance.now() / 1000);
  }

  updateDistance(distMeters, label = 'DUMMY-01') {
    if (!this.active) return;
    this.targetDistance = distMeters;
    this.targetLabel = label;
    this._renderMetrics(performance.now() / 1000);
  }

  _renderMetrics(nowSec) {
    // 直近5秒ウィンドウ内のヒットのみ残す
    const cutoff = nowSec - 5.0;
    while (this.hitLog.length > 0 && this.hitLog[0].time < cutoff) {
      this.hitLog.shift();
    }
    let total5s = 0;
    for (let i = 0; i < this.hitLog.length; i++) {
      total5s += this.hitLog[i].dmg;
    }
    let dps = 0;
    if (this.hitLog.length > 0) {
      const span = Math.max(1.0, Math.min(5.0, nowSec - this.hitLog[0].time));
      dps = total5s / span;
    }

    if (this.elLastHit) {
      this.elLastHit.textContent =
        this.lastEnemyDamage > 0
          ? `${this.lastEnemyDamage} DMG${this.lastEnemyTag ? ` (${this.lastEnemyTag})` : ''}`
          : '-- DMG';
    }
    if (this.elLastWall) {
      this.elLastWall.textContent =
        this.lastWallDamage > 0
          ? `${this.lastWallDamage} DMG${this.lastWallBroken ? ' [破壊]' : ''}`
          : '-- DMG';
    }
    if (this.elDps5s) {
      this.elDps5s.textContent = `${total5s} DMG  /  ${dps.toFixed(1)} DPS`;
    }
    if (this.elDist) {
      this.elDist.textContent =
        this.targetDistance > 0 ? `${this.targetDistance.toFixed(1)} m (${this.targetLabel})` : '-- m';
    }
  }

  _renderInfTrion() {
    if (!this.btnInfTrion) return;
    this.btnInfTrion.textContent = `トリオン無限 [ ${this.infiniteTrion ? 'ON' : 'OFF'} ]`;
    this.btnInfTrion.classList.toggle('active', this.infiniteTrion);
  }

  _renderMenuCollapse() {
    this.elMenuBody?.classList.toggle('hidden', !this.menuOpen);
    if (this.btnMenuToggle) {
      this.btnMenuToggle.textContent = this.menuOpen
        ? '⚙ TRAINING MENU [T] ▾'
        : '⚙ TRAINING MENU [T] ▸';
    }
  }

  openLoadoutModal() {
    if (!this.active || !this.elLoadoutModal) return;
    this.loadoutModalOpen = true;
    this._renderLoadoutModalSlots();
    this.elLoadoutModal.classList.remove('hidden');
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    if (this.onModalStateChange) this.onModalStateChange(true);
  }

  closeLoadoutModal(resume = false) {
    if (!this.loadoutModalOpen) return;
    this.loadoutModalOpen = false;
    this.elLoadoutModal?.classList.add('hidden');
    if (this.onModalStateChange) this.onModalStateChange(false, resume);
  }

  _renderLoadoutModalSlots() {
    const renderHand = (hand, container, labels) => {
      if (!container) return;
      container.innerHTML = '';
      for (let i = 0; i < 4; i++) {
        const tid = this.currentLoadout[hand][i] || 'none';
        const def = getTriggerDef(tid);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cpu-slot-btn train-slot-btn ${tid === 'none' ? 'is-empty' : ''}`;
        btn.dataset.trainHand = hand;
        btn.dataset.trainSlot = String(i);
        btn.style.setProperty('--trig-accent', hexColor(def.color));
        btn.innerHTML = `
          <span class="csb-key">${labels[i]}</span>
          <span class="csb-name">${tid === 'none' ? '— 未装備 —' : def.name}</span>
          <span class="train-slot-role">${tid === 'none' ? '選択' : def.roleLabel}</span>
          <span class="csb-caret">▾</span>
        `;
        btn.addEventListener('click', () => {
          if (!this.openTriggerPicker) return;
          const handTitle = hand === 'main' ? 'MAIN（右手）' : 'SUB（左手）';
          this.openTriggerPicker({
            title: `トレーニング ${handTitle} スロット [${labels[i]}] を即時変更`,
            hand,
            currentId: tid,
            onSelect: (chosenId) => {
              this.currentLoadout[hand][i] = chosenId;
              this._renderLoadoutModalSlots();
              if (this.onUpdateLoadout) {
                this.onUpdateLoadout({
                  main: [...this.currentLoadout.main],
                  sub: [...this.currentLoadout.sub],
                });
              }
            },
          });
        });
        container.appendChild(btn);
      }
    };

    renderHand('main', this.elModalMainSlots, ['1', '2', '3', '4']);
    renderHand('sub', this.elModalSubSlots, ['Z', 'X', 'C', 'V']);
  }
}
