import * as THREE from 'three';
import { TEAMS, SQUAD_META } from '../config/constants.js';
import { getTriggerDef } from '../config/triggers.js';
import { RadarUI } from './RadarUI.js';

/**
 * 戦闘中タクティカルHUDマネージャ。
 */
export class BattleHUD {
  constructor() {
    this.root = document.getElementById('battle-hud');
    this.elAllyRoster = document.getElementById('hud-team-ally');
    this.elEnemyRoster = document.getElementById('hud-team-enemy');
    this.elModeLabel = document.getElementById('hud-mode-label');
    this.elMapLabel = document.getElementById('hud-map-label');
    this.elTimer = document.getElementById('hud-timer');

    this.elMainPalette = document.getElementById('hud-main-palette');
    this.elSubPalette = document.getElementById('hud-sub-palette');
    this.elMainMode = document.getElementById('hud-main-mode');
    this.elSubMode = document.getElementById('hud-sub-mode');

    this.elTrionText = document.getElementById('hud-trion-text');
    this.elTrionFill = document.getElementById('hud-trion-fill');
    this.elTrionLag = document.getElementById('hud-trion-lag');
    this.elStepFill = document.getElementById('hud-step-fill');
    this.elShieldFill = document.getElementById('hud-shield-fill');
    this.elEnergyFill = document.getElementById('hud-energy-fill');
    this.elLeakWarn = document.getElementById('hud-trion-leak');
    this.elFullAttack = document.getElementById('hud-full-attack');
    this.elLeadWarn = document.getElementById('hud-lead-warning');
    this.elLeadText = document.getElementById('hud-lead-text');
    this.elLeadFill = document.getElementById('hud-lead-fill');

    this.elCrosshair = document.getElementById('crosshair');
    this.elHitMarker = document.getElementById('hit-marker');
    this.elDamageFlash = document.getElementById('damage-flash');
    this.elPinchNoise = document.getElementById('pinch-noise');
    this.elScopeOverlay = document.getElementById('sniper-scope-overlay');
    this.elDamagePopupLayer = document.getElementById('damage-popup-layer');
    this.elComboWidget = document.getElementById('combo-widget');
    this.elComboCount = document.getElementById('combo-count');
    this.elComboDmg = document.getElementById('combo-dmg');
    this.elLockon = document.getElementById('lockon-reticle');
    this.elLockonLabel = document.getElementById('lockon-label');
    this.elChargeWrap = document.getElementById('charge-bar-wrap');
    this.elChargeFill = document.getElementById('charge-bar-fill');
    this.elBanner = document.getElementById('combat-status-banner');
    this.elFeed = document.getElementById('event-feed');
    this.elPerfBadge = document.getElementById('hud-perf-badge');

    this.elPauseOverlay = document.getElementById('pause-overlay');
    this.btnResume = document.getElementById('btn-resume');
    this.btnBackSetup = document.getElementById('btn-back-setup');

    this.radar = new RadarUI();

    this.hitTimer = 0;
    this.damageFlashTimer = 0;
    this.bannerTimer = 0;
    this.comboHits = 0;
    this.comboDamage = 0;
    this.comboTimer = 0;
    this._projVec = new THREE.Vector3();
    this._prevHudCache = {};

    // ダメージ数値ポップアップ用DOMオブジェクトプール（20個を再利用しDOM生成・破棄スパイクを防止）
    this._dmgPool = [];
    this._dmgPoolCursor = 0;
    if (this.elDamagePopupLayer) {
      for (let i = 0; i < 20; i++) {
        const el = document.createElement('div');
        el.className = 'dmg-popup hidden';
        this.elDamagePopupLayer.appendChild(el);
        this._dmgPool.push({ el, timer: null });
      }
    }

    this.perfVisible = this._loadPerfVisible();
    this.setPerfVisible(this.perfVisible);
  }

  _loadPerfVisible() {
    try {
      const v = localStorage.getItem('border_trigger_show_perf');
      if (v === '0') return false;
    } catch {
      // Ignore storage errors
    }
    return true;
  }

  setPerfVisible(visible) {
    this.perfVisible = Boolean(visible);
    try {
      localStorage.setItem('border_trigger_show_perf', this.perfVisible ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    if (this.elPerfBadge) {
      this.elPerfBadge.classList.toggle('hidden', !this.perfVisible);
    }
  }

  updatePerfStats(fps, pingMs = null) {
    if (!this.elPerfBadge || !this.perfVisible) return;
    const safeFps = Math.max(1, Math.min(999, Math.round(fps || 0)));
    const pingText = typeof pingMs === 'number' && pingMs >= 0 ? `${Math.round(pingMs)}ms` : 'LOCAL';
    this.elPerfBadge.textContent = `${safeFps} FPS · ${pingText}`;
    this.elPerfBadge.classList.toggle('perf-good', safeFps >= 50);
    this.elPerfBadge.classList.toggle('perf-warn', safeFps >= 30 && safeFps < 50);
    this.elPerfBadge.classList.toggle('perf-low', safeFps < 30);
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
    this.elPauseOverlay.classList.add('hidden');
  }

  setPaused(paused) {
    this.elPauseOverlay.classList.toggle('hidden', !paused);
  }

  initMatch(modeDef, mapDef, player, fighters, extra = {}) {
    this.elModeLabel.textContent = modeDef.name;
    const wTag = extra.weatherName && extra.weatherName !== '通常視界 (CLEAR)' ? ` // ${extra.weatherName}` : '';
    this.elMapLabel.textContent = `${mapDef.enName}${wTag}`;
    this.elFeed.innerHTML = '';
    for (const slot of this._dmgPool) {
      if (slot.timer) { clearTimeout(slot.timer); slot.timer = null; }
      slot.el.className = 'dmg-popup hidden';
    }
    this.comboHits = 0;
    this.comboDamage = 0;
    this.comboTimer = 0;
    if (this.elComboWidget) this.elComboWidget.classList.add('hidden');
    if (this.elPinchNoise) this.elPinchNoise.classList.add('hidden');
    this._buildPalettes(player);
    this._buildRosters(fighters);
    if (this.radar && this.radar.setMapSize) {
      this.radar.setMapSize(mapDef && mapDef.size);
    }
  }

  refreshPalettes(player) {
    if (!player) return;
    this._buildPalettes(player);
  }

  _buildPalettes(player) {
    const mainKeys = ['1', '2', '3', '4'];
    const subKeys = ['Z', 'X', 'C', 'V'];

    const build = (container, slots, keys) => {
      container.innerHTML = '';
      for (let i = 0; i < 4; i++) {
        const def = getTriggerDef(slots[i]);
        const el = document.createElement('div');
        el.className = 'palette-slot';
        el.dataset.index = String(i);
        el.innerHTML = `
          <span class="slot-link-badge">LINKED</span>
          <span class="slot-key">[${keys[i]}]</span>
          <div class="slot-name">${def.shortName}</div>
          <div class="slot-type">${def.roleLabel}</div>
        `;
        container.appendChild(el);
      }
    };

    build(this.elMainPalette, player.loadout.main, mainKeys);
    build(this.elSubPalette, player.loadout.sub, subKeys);
  }

  _buildRosters(fighters) {
    this.elAllyRoster.innerHTML = '';
    this.elEnemyRoster.innerHTML = '';

    for (const f of fighters) {
      const chip = document.createElement('div');
      const sqClass = f.team === TEAMS.SQUAD_C ? 'enemy squad-c' : f.team === TEAMS.SQUAD_D ? 'enemy squad-d' : f.team !== TEAMS.ALLY ? 'enemy' : '';
      chip.className = `roster-chip ${sqClass}`;
      chip.id = `roster-${f.id}`;
      const sqHex = (SQUAD_META[f.team] && SQUAD_META[f.team].hex) || '#ff4d6d';
      chip.innerHTML = `
        <div class="roster-name">
          <span>${f.name}</span>
          <span class="roster-state">ACTIVE</span>
        </div>
        <div class="roster-hp-bg"><div class="roster-hp-fg" style="width:100%${f.team !== TEAMS.ALLY ? `;background:${sqHex}` : ''}"></div></div>
      `;
      if (f.team === TEAMS.ALLY) this.elAllyRoster.appendChild(chip);
      else this.elEnemyRoster.appendChild(chip);
    }
  }

  setAimAssistActive(active) {
    if (this.elCrosshair) {
      this.elCrosshair.classList.toggle('assisted', Boolean(active));
    }
  }

  flashHit() {
    this.hitTimer = 0.16;
    this.elHitMarker.classList.add('show');
    if (this.elCrosshair) {
      this.elCrosshair.classList.add('fired');
      setTimeout(() => this.elCrosshair?.classList.remove('fired'), 110);
    }
  }

  /**
   * 3D命中座標をスクリーン座標へ投影してフローティングダメージ数値を表示（DOMプール再利用）
   */
  spawnDamagePopup(worldPos, damage, blocked, camera) {
    if (!this._dmgPool.length || !camera || !worldPos) return;
    this._projVec.copy(worldPos).project(camera);
    if (this._projVec.z >= 1) return;

    const sx = (this._projVec.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 26;
    const sy = (-this._projVec.y * 0.5 + 0.5) * window.innerHeight + (Math.random() - 0.5) * 16;

    const slot = this._dmgPool[this._dmgPoolCursor % this._dmgPool.length];
    this._dmgPoolCursor++;
    if (slot.timer) clearTimeout(slot.timer);

    const el = slot.el;
    const isHeavy = damage >= 45;
    el.className = 'dmg-popup hidden';
    void el.offsetWidth;
    el.className = `dmg-popup ${blocked ? 'blocked' : isHeavy ? 'critical' : ''}`;
    el.textContent = blocked ? (damage > 0 ? `GUARD -${damage}` : 'GUARD') : `-${damage}`;
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    slot.timer = setTimeout(() => {
      el.className = 'dmg-popup hidden';
      slot.timer = null;
    }, 820);
  }

  registerComboHit(damage) {
    this.comboHits += 1;
    this.comboDamage += damage;
    this.comboTimer = 2.6;
    if (this.elComboWidget && this.comboHits >= 2) {
      this.elComboWidget.classList.remove('hidden');
      this.elComboCount.textContent = `${this.comboHits} HIT COMBO`;
      this.elComboDmg.textContent = `TOTAL ${Math.round(this.comboDamage)} DMG`;
      this.elComboWidget.classList.remove('pop');
      void this.elComboWidget.offsetWidth;
      this.elComboWidget.classList.add('pop');
    }
  }

  flashDamage() {
    this.damageFlashTimer = 0.24;
    if (this.elDamageFlash) this.elDamageFlash.classList.add('show');
  }

  showBanner(text, duration = 1.6) {
    this.elBanner.textContent = text;
    this.elBanner.classList.remove('hidden');
    this.bannerTimer = duration;
  }

  pushFeed(text, type = 'normal') {
    const item = document.createElement('div');
    item.className = `feed-item ${type}`;
    item.textContent = text;
    this.elFeed.prepend(item);
    while (this.elFeed.children.length > 5) {
      this.elFeed.removeChild(this.elFeed.lastChild);
    }
    setTimeout(() => {
      if (item.parentNode) item.remove();
    }, 5500);
  }

  update(dt, elapsedSec, player, fighters, physics, camera) {
    if (!player) return;

    // タイマー（変化した秒だけDOM更新）
    const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const ss = String(Math.floor(elapsedSec % 60)).padStart(2, '0');
    const timerStr = `${mm}:${ss}`;
    if (this._prevHudCache.timer !== timerStr) {
      this._prevHudCache.timer = timerStr;
      this.elTimer.textContent = timerStr;
    }

    // ヒットマーカー・被弾フラッシュ・バナー減衰
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.elHitMarker.classList.remove('show');
    }
    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= dt;
      if (this.damageFlashTimer <= 0 && this.elDamageFlash) {
        this.elDamageFlash.classList.remove('show');
      }
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.elBanner.classList.add('hidden');
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboHits = 0;
        this.comboDamage = 0;
        if (this.elComboWidget) this.elComboWidget.classList.add('hidden');
      }
    }

    // トリオンゲージ（値が変わった時だけDOM更新）
    const pct = Math.max(0, (player.trion / player.maxTrion) * 100);
    const trionStr = `${Math.round(player.trion)} / ${player.maxTrion}`;
    if (this._prevHudCache.trion !== trionStr) {
      this._prevHudCache.trion = trionStr;
      this.elTrionText.textContent = trionStr;
      this.elTrionFill.style.width = `${pct}%`;
      this.elTrionLag.style.width = `${pct}%`;
    }
    this.elTrionFill.classList.toggle('low', player.trionLeak);

    this.elLeakWarn.classList.toggle('hidden', !player.trionLeak);
    if (this.elPinchNoise) {
      this.elPinchNoise.classList.toggle('hidden', !player.trionLeak || !player.alive);
    }
    this.elFullAttack.classList.toggle('hidden', !player.isFullAttackReady());

    // 機動ゲージ（グラスホッパー起動時はスタック残量／スラスター連動時は冷却回復率／未装備時は0%）
    let mobPct = 0;
    const ghHand = player.getActiveGrasshopperHand ? player.getActiveGrasshopperHand() : null;
    const thHand = player.getThrusterLinkedHand ? player.getThrusterLinkedHand() : null;
    if (ghHand) {
      mobPct = (player.grasshopperCharges / Math.max(1, player.grasshopperMaxCharges)) * 100;
    } else if (thHand) {
      const thDef = getTriggerDef('thruster');
      const maxCd = (thDef.cooldown || 3.0) / Math.max(0.5, player.derived.reloadMult);
      mobPct = Math.max(0, 1 - (player.cooldowns[thHand] || 0) / maxCd) * 100;
    }
    this.elStepFill.style.width = `${Math.max(0, Math.min(100, mobPct))}%`;
    const shieldBroken = player.shieldBrokenTimer > 0;
    const shieldPct = shieldBroken
      ? Math.max(0, (1 - player.shieldBrokenTimer / 3.5) * 100)
      : Math.max(0, (player.shieldHp / player.shieldMaxHp) * 100);
    this.elShieldFill.style.width = `${shieldPct}%`;
    this.elShieldFill.classList.toggle('broken', shieldBroken);
    if (this.elEnergyFill) {
      const energyPct = Math.max(0, (player.energy / player.maxEnergy) * 100);
      this.elEnergyFill.style.width = `${energyPct}%`;
    }

    if (this.elLeadWarn) {
      const bound = player.leadStacks > 0 && player.alive;
      this.elLeadWarn.classList.toggle('hidden', !bound);
      this.elLeadWarn.classList.toggle('heavy', player.leadStacks >= 3);
      if (bound) {
        const pctLead = Math.max(0, Math.min(100, (player.leadTimer / Math.max(0.1, player.leadMaxDuration || 8.5)) * 100));
        if (this.elLeadText) {
          this.elLeadText.textContent = player.leadStacks >= 3
            ? `⚠ IMMOBILIZED / 鉛弾・重度拘束 (Lv.${player.leadStacks}) ${player.leadTimer.toFixed(1)}s`
            : `⚠ HEAVY / LEAD BOUND (鉛弾拘束 Lv.${player.leadStacks}) ${player.leadTimer.toFixed(1)}s`;
        }
        if (this.elLeadFill) {
          this.elLeadFill.style.width = `${pctLead}%`;
        }
      }
    }

    // Main / Sub パレットハイライト（弧月＋旋空 / レイガスト＋スラスター / 射撃・狙撃＋レッドバレット連動中はLINKED発光）
    const switching = player.switchLockTimer > 0;
    const isLinked = Boolean(
      (player.getSenkuLinkedHand && player.getSenkuLinkedHand()) ||
      (player.getThrusterLinkedHand && player.getThrusterLinkedHand()) ||
      (player.getLeadBulletLinkedHand && player.getLeadBulletLinkedHand())
    );
    const mainFlash = Boolean(player.optionFlashTimers && player.optionFlashTimers.main > 0);
    const subFlash = Boolean(player.optionFlashTimers && player.optionFlashTimers.sub > 0);
    this._updatePaletteHighlight(this.elMainPalette, player.activeMainSlot, switching, isLinked, mainFlash);
    this._updatePaletteHighlight(this.elSubPalette, player.activeSubSlot, switching, isLinked, subFlash);

    const nextMainMode = this._describeMode(player, 'main');
    if (this._prevHudCache.mainMode !== nextMainMode) {
      this._prevHudCache.mainMode = nextMainMode;
      this.elMainMode.textContent = nextMainMode;
    }
    const nextSubMode = this._describeMode(player, 'sub');
    if (this._prevHudCache.subMode !== nextSubMode) {
      this._prevHudCache.subMode = nextSubMode;
      this.elSubMode.textContent = nextSubMode;
    }
    const activeSniper = player.getActiveSniperId ? player.getActiveSniperId() : null;
    const scoped = player.isScoped();
    // スナイパー装備時の腰撃ち（非スコープ）およびスコープ覗き込み中は通常クロスヘアを非表示！
    if (this.elCrosshair) {
      this.elCrosshair.classList.toggle('hidden', Boolean(activeSniper));
    }
    if (this.elScopeOverlay) {
      this.elScopeOverlay.classList.toggle('hidden', !scoped);
      if (scoped) {
        const tag = this.elScopeOverlay.querySelector('.scope-tag');
        if (tag) {
          const sid = player.getActiveSniperId();
          tag.textContent =
            sid === 'lightning'
              ? 'LIGHTNING LIGHT SCOPE // 1.8x'
              : sid === 'egret'
                ? 'EGRET LONG-RANGE SCOPE // 2.8x'
                : 'IBIS OPTICAL SCOPE // 2.4x';
        }
      }
    }

    // チャージバー表示
    const maxCharge = Math.max(player.chargeProgress.main, player.chargeProgress.sub);
    if (maxCharge > 0.04) {
      this.elChargeWrap.classList.remove('hidden');
      this.elChargeFill.style.width = `${maxCharge * 100}%`;
    } else {
      this.elChargeWrap.classList.add('hidden');
    }

    // ハウンド ロックオンレティクルの3D→2D投影
    if (player.lockedTarget && player.lockedTarget.alive && camera) {
      this._projVec.copy(player.lockedTarget.getCenterPosition()).project(camera);
      if (this._projVec.z < 1) {
        const sx = (this._projVec.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-this._projVec.y * 0.5 + 0.5) * window.innerHeight;
        this.elLockon.classList.remove('hidden');
        this.elLockon.style.left = `${sx}px`;
        this.elLockon.style.top = `${sy}px`;
        this.elLockonLabel.textContent =
          player.lockProgress >= 0.99 ? 'LOCKED [HOUND]' : `LOCK ${Math.round(player.lockProgress * 100)}%`;
      } else {
        this.elLockon.classList.add('hidden');
      }
    } else {
      this.elLockon.classList.add('hidden');
    }

    // チーム生存状況バー更新
    for (const f of fighters) {
      const chip = document.getElementById(`roster-${f.id}`);
      if (!chip) continue;
      chip.classList.toggle('bailed', !f.alive);
      const stateEl = chip.querySelector('.roster-state');
      const hpEl = chip.querySelector('.roster-hp-fg');
      stateEl.textContent = f.alive ? `${Math.round(f.trion)}` : 'BAIL OUT';
      hpEl.style.width = `${Math.max(0, (f.trion / f.maxTrion) * 100)}%`;
    }

    // 2Dサイバーレーダー更新
    this.radar.render(player, fighters, physics, dt);
  }

  _updatePaletteHighlight(container, activeIdx, switching, isLinked = false, linkFlash = false) {
    const children = container.children;
    for (let i = 0; i < children.length; i++) {
      const isAct = i === activeIdx;
      children[i].classList.toggle('active', isAct);
      children[i].classList.toggle('switching', switching && isAct);
      children[i].classList.toggle('linked', isLinked && isAct);
      children[i].classList.toggle('link-flash', linkFlash && isAct);
    }
  }

  _describeMode(player, hand) {
    const id = player.getActiveTriggerId(hand);
    const cd = player.cooldowns[hand] || 0;
    const keyTag = hand === 'main' ? '[F]' : '[R]';
    const compactTag = player.isShieldCompact && player.isShieldCompact() && player.shieldHand === hand ? ' (射撃時縮小)' : '';
    if (id === 'raygust') {
      const m = player.getRaygustMode(hand);
      const thHand = player.getThrusterLinkedHand ? player.getThrusterLinkedHand() : null;
      if (m.id === 'shield' && player.shieldBrokenTimer > 0) {
        return `⚠ シールド破壊中 (再展開まで ${player.shieldBrokenTimer.toFixed(1)}s)`;
      }
      if (thHand) {
        const thCd = player.cooldowns[thHand] || 0;
        const thText = thCd > 0.05 ? `スラスター冷却(${thCd.toFixed(1)}s)` : 'Shift/強斬撃:スラスター突進(20ENG)';
        return m.id === 'blade'
          ? `LINKED ${keyTag} ブレード / ${thText}`
          : `LINKED ${keyTag} シールド${compactTag} / ${thText}`;
      }
      return m.id === 'blade'
        ? `${keyTag} ブレード (短押し:連撃 / 長押し:強斬撃)`
        : `${keyTag} シールド (押下:高耐久物理盾)${compactTag}`;
    }
    if (id === 'thruster') {
      const linked = Boolean(player.getThrusterLinkedHand && player.getThrusterLinkedHand());
      if (cd > 0.05) {
        return `${linked ? 'LINKED ' : ''}スラスター冷却中 (${cd.toFixed(1)}s) / 消費20ENG`;
      }
      return linked
        ? 'LINKED【レイガスト連動】Shiftステップ／強斬撃で自動突進 (20ENG)'
        : '押下でジェット突進＆体当たり攻撃 (38DMG / 20ENG)';
    }
    if (id === 'shield') {
      if (player.shieldBrokenTimer > 0) {
        return `⚠ SHIELD BROKEN (再展開まで ${player.shieldBrokenTimer.toFixed(1)}s)`;
      }
      return `${keyTag} ${player.getShieldMode(hand).label}${compactTag}`;
    }
    if (id === 'asteroid' || id === 'hound' || id === 'meteora' || id === 'viper' || id === 'ibis' || id === 'lightning' || id === 'egret') {
      const m = player.getShooterMode(id, hand);
      const leadHand = player.getLeadBulletLinkedHand ? player.getLeadBulletLinkedHand() : null;
      const isLead = Boolean(leadHand && leadHand !== hand);
      const leadTag = isLead ? 'LINKED【鉛弾・盾貫通】' : '';
      if (id === 'viper') {
        if (player.charging[hand]) {
          const pct = Math.round(player.chargeProgress[hand] * 100);
          return `${leadTag}${keyTag} ${m.label} / 変化度 ${pct}% (威力一定)`;
        }
        return `${leadTag}${keyTag} ${m.label} / 長押し:変化度調整`;
      }
      if (id === 'ibis' || id === 'lightning' || id === 'egret') {
        const cost = getTriggerDef(id).trionCost + (isLead ? (getTriggerDef('lead_bullet').extraSniperCost || 10) : 0);
        const adsHint = m.id === 'hip' ? '・腰撃ち照準無/拡散' : '・ADS精密射撃';
        const heavyHint = id === 'ibis' ? (m.id === 'scope' ? '・重量移動-75%' : '・重量移動-55%') : '';
        return cd > 0.05
          ? `${leadTag}${keyTag} ${m.label} / 装填中 ${cd.toFixed(1)}s${heavyHint} (${cost}ENG)`
          : `${leadTag}${keyTag} ${m.label}${adsHint}${heavyHint} (${cost}ENG)`;
      }
      const extraShooter = getTriggerDef('lead_bullet').extraShooterCost || 16;
      return isLead ? `${leadTag}${keyTag} ${m.label} (+${extraShooter}ENG・超低速)` : `${keyTag} ${m.label}`;
    }
    if (id === 'lead_bullet') {
      const linked = Boolean(player.getLeadBulletLinkedHand && player.getLeadBulletLinkedHand());
      return linked
        ? 'LINKED【鉛弾稼働中】盾完全貫通・超低速弾 (+16/+24ENG)'
        : '射撃・狙撃トリガーと同時選択(LINKED)で鉛弾化！(+16/+24ENG)';
    }
    if (id === 'chameleon') {
      return player.chameleonActive
        ? '光学迷彩 稼働中（目視透明・レーダーは映る / 5.0ENG/s）'
        : '押下で目視透明化（高速解除0.08s / 5.0ENG/s）';
    }
    if (id === 'escudo') {
      const m = player.getEscudoMode(hand);
      return cd > 0.05
        ? `${keyTag} ${m.label} / 冷却中 (${cd.toFixed(1)}s)`
        : `${keyTag} ${m.label} (耐久110・最大2枚・16ENG)`;
    }
    if (id === 'spider') {
      return cd > 0.05
        ? `スパイダー冷却中 (${cd.toFixed(1)}s) / 消費14ENG`
        : '押下でワイヤー陣展開（敵-40%減速・14ENG）';
    }
    if (id === 'bagworm') {
      return player.bagwormActive
        ? 'ステルス稼働中 (消費6.0ENG/s・レーダー非表示)'
        : 'ステルス一時停止 (押下で起動 / 6.0ENG/s)';
    }
    if (id === 'grasshopper') {
      const m = player.getGrasshopperMode(hand);
      return `${keyTag} ${m.label} / 残${player.grasshopperCharges}/${player.grasshopperMaxCharges} (${m.cost}ENG・Shift即ステップ)`;
    }
    if (id === 'senku') {
      const linked = Boolean(player.getSenkuLinkedHand && player.getSenkuLinkedHand());
      if (cd > 0.05) {
        return `${linked ? 'LINKED ' : ''}旋空冷却中 (${cd.toFixed(1)}s) / 消費24ENG`;
      }
      return linked
        ? 'LINKED【弧月連動】弧月の長押しチャージで自動発動！(24ENG)'
        : '反対の手に「弧月」を起動して連動発動 (LINKED必須・24ENG)';
    }
    if (id === 'kogetsu') {
      const senkuHand = player.getSenkuLinkedHand ? player.getSenkuLinkedHand() : null;
      if (senkuHand) {
        const sCd = player.cooldowns[senkuHand] || 0;
        if (player.charging[hand] && sCd <= 0) {
          const pct = Math.round(player.chargeProgress[hand] * 100);
          return pct >= 99 ? 'LINKED【旋空】発動OK！離して14.5m一閃 (24ENG)' : `LINKED 旋空チャージ ${pct}%...`;
        }
        return sCd > 0.05
          ? `LINKED【旋空】冷却中 (${sCd.toFixed(1)}s) / 短押し:連撃`
          : 'LINKED【旋空】短押し:連撃 / 長押し:旋空一閃 (24ENG)';
      }
      return '短押し:連撃 / 長押し:高威力斬撃';
    }
    if (id === 'scorpion') {
      if (player.hasDualScorpionActive && player.hasDualScorpionActive()) {
        if (player.charging[hand]) {
          const pct = Math.round(player.chargeProgress[hand] * 100);
          return pct >= 99
            ? '★ マンティス連結完了！離して9.5m伸縮刃 (16ENG)'
            : `マンティス連結チャージ ${pct}%...`;
        }
        return cd > 0.35
          ? `マンティス冷却中 (${cd.toFixed(1)}s) / 両手連結可`
          : '★ 両手【マンティス】使用可！長押し:9.5m伸縮刃 (16ENG)';
      }
      return '押しっぱなし連続攻撃専用 / 機動力+10% (両手装備でマンティス解放)';
    }
    return '';
  }
}
