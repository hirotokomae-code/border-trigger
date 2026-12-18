import * as THREE from 'three';
import { PHYSICS, COMBAT_CONFIG, NET_CONFIG, computeDerivedStats } from '../config/constants.js';
import { TRIGGER_CATEGORIES, getTriggerDef, isAttackTrigger } from '../config/triggers.js';
import { CharacterModel } from './CharacterModel.js';

/**
 * プレイヤー・AI共通の戦闘キャラクターエンティティ。
 */
export class Fighter {
  constructor(config) {
    this.id = config.id;
    this.name = config.name;
    this.team = config.team;
    this.netTeam = config.netTeam || null;
    this.isPlayer = Boolean(config.isPlayer);
    this.isRemote = Boolean(config.isRemote);
    this.isAI = Boolean(config.isAI);
    this.aiRole = config.aiRole || 'allrounder';
    this.isTrainingDummy = Boolean(config.isTrainingDummy);
    this.isInvincible = Boolean(config.isInvincible);
    this.dummyReviveTimer = 0;
    this.damageScale = config.damageScale ?? 1.0;

    this.stats = { ...config.stats };
    this.derived = computeDerivedStats(this.stats);
    this.loadout = {
      main: [...config.loadout.main],
      sub: [...config.loadout.sub],
    };

    // トランスフォーム & 物理
    this.position = new THREE.Vector3(config.spawn.x, config.spawn.y, config.spawn.z);
    this.velocity = new THREE.Vector3();
    this.yaw = config.spawn.yaw || 0;
    this.pitch = 0;
    this.grounded = true;

    // オンラインPvP補間ターゲット（Lerp / Slerp用）
    this.netTarget = {
      pos: this.position.clone(),
      vel: new THREE.Vector3(),
      yaw: this.yaw,
      pitch: 0,
      initialized: false,
    };

    // 戦闘パラメータ（トリオン体HP・トリガー消費エネルギー・シールド）
    this.maxTrion = this.derived.maxTrion;
    this.trion = this.maxTrion;
    this.maxEnergy = this.derived.maxEnergy;
    this.energy = this.maxEnergy;
    this.energyRegenPerSec = this.derived.energyRegenPerSec;
    this.energyRegenDelayTimer = 0;
    this.shieldMaxHp = this.derived.shieldMaxHp;
    this.shieldHp = this.shieldMaxHp;
    this.shieldBrokenTimer = 0;

    // グラスホッパーのスタック管理（最大2チャージ・3秒ごとに1回復）
    const ghDef = getTriggerDef('grasshopper');
    this.grasshopperMaxCharges = ghDef.maxCharges || 2;
    this.grasshopperCharges = this.grasshopperMaxCharges;
    this.grasshopperRegenTimer = 0;
    this.alive = true;
    this.bailedOut = false;
    this.trionLeak = false;
    this.leakEmitAccum = 0;
    this.cloakEmitAccum = 0;

    // トリガー起動状態（同時起動: Main 1 + Sub 1）
    this.activeMainSlot = this._findFirstNonEmpty(this.loadout.main);
    this.activeSubSlot = this._findFirstNonEmpty(this.loadout.sub);
    this.switchLockTimer = 0;

    // トリガーモードは MAIN(右手) / SUB(左手) で完全独立管理（FとRで片手のみ切り替わる）
    const makeDefaultModes = () => ({
      shield: 0,
      asteroid: 0,
      hound: 0,
      meteora: 0,
      viper: 0,
      ibis: 0,
      lightning: 0,
      egret: 0,
      raygust: 0,
      escudo: 0,
      grasshopper: 0,
    });
    this.triggerModes = {
      main: makeDefaultModes(),
      sub: makeDefaultModes(),
    };

    // 手別クールダウン・チャージ状態・連動オプション発光タイマー
    this.cooldowns = { main: 0, sub: 0 };
    this.charging = { main: false, sub: false };
    this.chargeTime = { main: 0, sub: 0 };
    this.chargeProgress = { main: 0, sub: 0 };
    this.comboIndex = { main: 0, sub: 0 };
    this.optionFlashTimers = { main: 0, sub: 0 };

    // 防御・ステルス・ワイヤー・鉛弾拘束状態
    this.shieldActive = false;
    this.shieldHand = null;
    this.shieldSource = 'shield'; // 'shield' | 'raygust'
    this.shieldShootTimer = 0; // シールド展開中に射撃した際の縮小タイマー
    this.bagwormActive = false;
    this.chameleonActive = false;
    this.wireSpeedMult = 1.0;
    this.leadStacks = 0;
    this.leadTimer = 0;
    this.leadMaxDuration = 8.5;
    this.leadDamageAccum = 0;
    this._leadDustAccum = 0;

    // 高速移動（グラスホッパー・ステップ ＆ スラスター噴射）
    this.stepTimer = 0;
    this.stepDir = new THREE.Vector3();
    this.grasshopperStepSpeed = 23;
    this.thrusterActive = false;
    this.thrusterSpeed = 28;
    this.thrusterRecoveryLock = 0.20;
    this._thrusterHitIds = new Set();
    this._afterimageAccum = 0;

    // ハウンド用ロックオン状態
    this.lockedTarget = null;
    this.lockProgress = 0;

    // 戦績
    this.kills = 0;
    this.damageDealt = 0;
    this.damageTaken = 0;

    // 3Dモデル（隊員ごとの髪色バリエーション対応）
    this.model = new CharacterModel(this.team, this.isPlayer, config.appearanceIndex || 0);
    this.model.root.position.copy(this.position);
    this.model.root.rotation.y = this.yaw;

    this._syncPassiveStates();
  }

  _findFirstNonEmpty(slots) {
    const idx = slots.findIndex((id) => id && id !== 'none');
    return idx >= 0 ? idx : 0;
  }

  getActiveTriggerId(hand) {
    const slot = hand === 'main' ? this.activeMainSlot : this.activeSubSlot;
    return this.loadout[hand][slot] || 'none';
  }

  getActiveTriggerDef(hand) {
    return getTriggerDef(this.getActiveTriggerId(hand));
  }

  isFullAttackReady() {
    const mId = this.getActiveTriggerId('main');
    const sId = this.getActiveTriggerId('sub');
    const isRaygustShield = (hand, id) => id === 'raygust' && this.getRaygustMode(hand).id === 'shield';
    return (
      isAttackTrigger(mId) &&
      isAttackTrigger(sId) &&
      !isRaygustShield('main', mId) &&
      !isRaygustShield('sub', sId)
    );
  }

  _resolveModeHand(triggerId, hand) {
    if (hand === 'main' || hand === 'sub') return hand;
    if ((triggerId === 'shield' || triggerId === 'raygust') && (this.shieldHand === 'main' || this.shieldHand === 'sub')) {
      return this.shieldHand;
    }
    if (this.getActiveTriggerId('main') === triggerId) return 'main';
    if (this.getActiveTriggerId('sub') === triggerId) return 'sub';
    return 'main';
  }

  getShieldMode(hand = null) {
    const h = this._resolveModeHand('shield', hand);
    const def = getTriggerDef('shield');
    return def.modes[this.triggerModes[h].shield % def.modes.length];
  }

  getRaygustMode(hand = null) {
    const h = this._resolveModeHand('raygust', hand);
    const def = getTriggerDef('raygust');
    return def.modes[this.triggerModes[h].raygust % def.modes.length];
  }

  getEscudoMode(hand = null) {
    const h = this._resolveModeHand('escudo', hand);
    const def = getTriggerDef('escudo');
    return def.modes[this.triggerModes[h].escudo % def.modes.length];
  }

  getGrasshopperMode(hand = null) {
    const h = this._resolveModeHand('grasshopper', hand);
    const def = getTriggerDef('grasshopper');
    return def.modes[this.triggerModes[h].grasshopper % def.modes.length];
  }

  getActiveGrasshopperHand() {
    if (this.getActiveTriggerId('main') === 'grasshopper') return 'main';
    if (this.getActiveTriggerId('sub') === 'grasshopper') return 'sub';
    return null;
  }

  getShooterMode(triggerId, hand = null) {
    const def = getTriggerDef(triggerId);
    if (!def.modes) return null;
    const h = this._resolveModeHand(triggerId, hand);
    const idx = this.triggerModes[h][triggerId] || 0;
    return def.modes[idx % def.modes.length];
  }

  getActiveSniperId() {
    const m = this.getActiveTriggerId('main');
    const s = this.getActiveTriggerId('sub');
    if (m === 'ibis' || m === 'lightning' || m === 'egret') return m;
    if (s === 'ibis' || s === 'lightning' || s === 'egret') return s;
    return null;
  }

  isScoped() {
    const m = this.getActiveTriggerId('main');
    const s = this.getActiveTriggerId('sub');
    const isSniper = (id) => id === 'ibis' || id === 'lightning' || id === 'egret';
    if (isSniper(m) && this.triggerModes.main[m] === 1) return true;
    if (isSniper(s) && this.triggerModes.sub[s] === 1) return true;
    return false;
  }

  getScopeFov() {
    const m = this.getActiveTriggerId('main');
    const s = this.getActiveTriggerId('sub');
    const isSniper = (id) => id === 'ibis' || id === 'lightning' || id === 'egret';
    let id = null;
    if (isSniper(m) && this.triggerModes.main[m] === 1) id = m;
    else if (isSniper(s) && this.triggerModes.sub[s] === 1) id = s;
    if (!id) return 64;
    const def = getTriggerDef(id);
    return (def.modes && def.modes[1] && def.modes[1].fov) || 26;
  }

  hasKogetsuActive() {
    return this.getActiveTriggerId('main') === 'kogetsu' || this.getActiveTriggerId('sub') === 'kogetsu';
  }

  hasRaygustActive() {
    return this.getActiveTriggerId('main') === 'raygust' || this.getActiveTriggerId('sub') === 'raygust';
  }

  hasDualScorpionActive() {
    return this.getActiveTriggerId('main') === 'scorpion' && this.getActiveTriggerId('sub') === 'scorpion';
  }

  /**
   * 原作準拠パッシブ連動：片手に weaponId、反対の手に optionId が同時選択されていればオプション側の手を返す。
   */
  getLinkedOptionHand(weaponId, optionId) {
    const m = this.getActiveTriggerId('main');
    const s = this.getActiveTriggerId('sub');
    if (m === weaponId && s === optionId) return 'sub';
    if (s === weaponId && m === optionId) return 'main';
    return null;
  }

  getSenkuLinkedHand() {
    return this.getLinkedOptionHand('kogetsu', 'senku');
  }

  getThrusterLinkedHand() {
    return this.getLinkedOptionHand('raygust', 'thruster');
  }

  /**
   * レッドバレット（鉛弾）連動判定：片手にシューター/スナイパー、もう片方に lead_bullet が選択されていれば鉛弾側の手を返す。
   */
  getLeadBulletLinkedHand() {
    const m = this.getActiveTriggerId('main');
    const s = this.getActiveTriggerId('sub');
    const isRanged = (id) => {
      const def = getTriggerDef(id);
      return def.category === TRIGGER_CATEGORIES.SHOOTER || def.category === TRIGGER_CATEGORIES.SNIPER;
    };
    if (s === 'lead_bullet' && isRanged(m)) return 'sub';
    if (m === 'lead_bullet' && isRanged(s)) return 'main';
    return null;
  }

  clearLeadWeights(effects = null) {
    if (this.leadStacks <= 0) return;
    this.leadStacks = 0;
    this.leadTimer = 0;
    this.leadDamageAccum = 0;
    if (effects && effects.spawnLeadShatter) {
      effects.spawnLeadShatter(this.getCenterPosition());
    }
  }

  /**
   * 鉛弾拘束中のトリオン消費による強制解除アクション（Shift入力で22ENG消費して鉛を粉砕）。
   */
  tryPurgeLeadWeights(effects, events) {
    if (this.leadStacks <= 0) return false;
    const lbDef = getTriggerDef('lead_bullet');
    const cost = lbDef.purgeEnergyCost || 22;
    if (!this.hasEnergy(cost)) {
      if (this.isPlayer && events) {
        events.emit('banner', { text: `鉛弾拘束中！ステップ不可（強制解除には ${cost} ENG必要）` });
      }
      return true;
    }
    this.consumeEnergy(cost);
    this.clearLeadWeights(effects);
    if (events) {
      events.emit('sfx', { type: 'shieldBreak' });
      if (this.isPlayer) {
        events.emit('banner', { text: `鉛弾パージ！ENG消費で拘束解除（-${cost} ENG）` });
      }
    }
    return true;
  }

  /**
   * レッドバレット命中処理：シールド・レイガストを完全貫通し、極小ダメージ＋鉛の重りスタックを付与。
   */
  applyLeadHit(stacks = 1, attacker = null, effects = null, events = null) {
    if (!this.alive) return { applied: 0, blocked: false, leadStacks: 0 };
    const lbDef = getTriggerDef('lead_bullet');
    const prevStacks = this.leadStacks;
    const maxS = lbDef.maxStacks || 4;
    this.leadStacks = Math.min(maxS, this.leadStacks + Math.max(1, stacks));
    this.leadMaxDuration = lbDef.bindDuration || 8.5;
    this.leadTimer = this.leadMaxDuration;
    if (prevStacks === 0) {
      this.leadDamageAccum = 0;
    }

    // 1ダメージの極小チップダメージ（シールド耐久は削らず素通り！）
    const chip = Math.min(Math.max(0, Math.round(this.trion) - 1), lbDef.chipDamage || 1);
    if (chip > 0) {
      this.trion = Math.max(1, Math.round(this.trion) - chip);
      this.damageTaken += chip;
      if (attacker && attacker !== this) {
        attacker.damageDealt += chip;
      }
    }
    this.model.triggerHitFlash();

    if (effects && effects.spawnLeadImpact) {
      effects.spawnLeadImpact(this.getCenterPosition());
    }
    if (events) {
      if (this.isPlayer) {
        events.emit('playerDamaged', { amount: chip, blocked: false });
        events.emit('banner', {
          text: this.leadStacks >= 3
            ? `⚠ 鉛弾・重度拘束 (Lv.${this.leadStacks})！移動不能（グラスホッパーで機動可／Shift+22ENGで解除）`
            : `⚠ 鉛弾付着 (Lv.${this.leadStacks})！鈍足化（グラスホッパー機動可／Shift+22ENGで解除）`,
        });
      } else if (attacker && attacker.isPlayer && prevStacks < 3 && this.leadStacks >= 3) {
        events.emit('banner', { text: `鉛弾・重度拘束成立！${this.name} を地面に縫い付けた！` });
      }
    }
    return { applied: chip, blocked: false, leadStacks: this.leadStacks };
  }

  triggerOptionFlash(hand, duration = 0.55) {
    if (hand === 'main' || hand === 'sub') {
      this.optionFlashTimers[hand] = Math.max(this.optionFlashTimers[hand], duration);
    }
  }

  switchSlot(hand, newSlot) {
    if (!this.alive) return false;
    const clamped = ((newSlot % 4) + 4) % 4;
    const current = hand === 'main' ? this.activeMainSlot : this.activeSubSlot;
    if (clamped === current) return false;

    if (hand === 'main') this.activeMainSlot = clamped;
    else this.activeSubSlot = clamped;

    // 技術ステータスで短縮される切替硬直
    this.switchLockTimer = this.derived.switchDelay;
    this.charging[hand] = false;
    this.chargeTime[hand] = 0;
    this.chargeProgress[hand] = 0;

    this._syncPassiveStates();
    return true;
  }

  cycleSlot(hand, delta) {
    const current = hand === 'main' ? this.activeMainSlot : this.activeSubSlot;
    return this.switchSlot(hand, current + delta);
  }

  notifyRangedFire() {
    this.shieldShootTimer = COMBAT_CONFIG.SHIELD_COMPACT_DURATION;
  }

  isShieldCompact() {
    return Boolean(this.shieldActive && this.shieldShootTimer > 0);
  }

  toggleMode(hand = 'main') {
    const h = hand === 'sub' ? 'sub' : 'main';
    const id = this.getActiveTriggerId(h);
    const prefix = h === 'main' ? 'MAIN(右手)' : 'SUB(左手)';
    const modes = this.triggerModes[h];

    if (id === 'raygust') {
      modes.raygust = (modes.raygust + 1) % 2;
      return `${prefix} レイガスト: ${this.getRaygustMode(h).label}`;
    }
    if (id === 'ibis' || id === 'lightning' || id === 'egret') {
      modes[id] = (modes[id] + 1) % 2;
      return `${prefix} ${getTriggerDef(id).name}: ${this.getShooterMode(id, h).label}`;
    }
    if (id === 'viper') {
      modes.viper = (modes.viper + 1) % 3;
      return `${prefix} バイパー: ${this.getShooterMode('viper', h).label}`;
    }
    if (id === 'meteora') {
      modes.meteora = (modes.meteora + 1) % 2;
      return `${prefix} メテオラ: ${this.getShooterMode('meteora', h).label}`;
    }
    if (id === 'asteroid') {
      modes.asteroid = (modes.asteroid + 1) % 2;
      return `${prefix} アステロイド: ${this.getShooterMode('asteroid', h).label}`;
    }
    if (id === 'hound') {
      modes.hound = (modes.hound + 1) % 2;
      return `${prefix} ハウンド: ${this.getShooterMode('hound', h).label}`;
    }
    if (id === 'shield') {
      modes.shield = (modes.shield + 1) % 2;
      return `${prefix} シールド: ${this.getShieldMode(h).label}`;
    }
    if (id === 'escudo') {
      modes.escudo = (modes.escudo + 1) % 3;
      return `${prefix} エスクード: ${this.getEscudoMode(h).label}`;
    }
    if (id === 'grasshopper') {
      modes.grasshopper = (modes.grasshopper + 1) % 2;
      return `${prefix} グラスホッパー: ${this.getGrasshopperMode(h).label}`;
    }
    return null;
  }

  _syncPassiveStates() {
    const mainId = this.getActiveTriggerId('main');
    const subId = this.getActiveTriggerId('sub');
    this.bagwormActive = mainId === 'bagworm' || subId === 'bagworm';
    if (mainId !== 'chameleon' && subId !== 'chameleon') {
      this.chameleonActive = false;
    }
    const hasDefenseCapable =
      mainId === 'shield' || subId === 'shield' || mainId === 'raygust' || subId === 'raygust';
    if (!hasDefenseCapable) {
      this.shieldActive = false;
      this.shieldHand = null;
    }
    for (const sid of ['ibis', 'lightning', 'egret']) {
      if (mainId !== sid) this.triggerModes.main[sid] = 0;
      if (subId !== sid) this.triggerModes.sub[sid] = 0;
    }
  }

  getEyePosition(out = new THREE.Vector3()) {
    return out.set(this.position.x, this.position.y + PHYSICS.EYE_HEIGHT, this.position.z);
  }

  getCenterPosition(out = new THREE.Vector3()) {
    return out.set(this.position.x, this.position.y + 1.05, this.position.z);
  }

  getForwardVector(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
  }

  getAimDirection(out = new THREE.Vector3()) {
    const cosPitch = Math.cos(this.pitch);
    return out
      .set(-Math.sin(this.yaw) * cosPitch, Math.sin(this.pitch), -Math.cos(this.yaw) * cosPitch)
      .normalize();
  }

  /**
   * グラスホッパーの「高速ステップ（水平回避）」を発動する。
   */
  activateGrasshopperStep(dir, speed, duration, hopUp, effects) {
    this.thrusterActive = false;
    this.grasshopperStepSpeed = speed;
    this.stepTimer = duration;
    this.stepDir.copy(dir).normalize();
    this.velocity.y = Math.max(this.velocity.y, hopUp || 2.8);
    this._afterimageAccum = 0;
    if (effects) {
      effects.spawnStepBurst(this.getCenterPosition(), this.team);
      effects.spawnAfterimage(this.position, this.yaw, this.team, false);
    }
  }

  /**
   * レイガスト専用オプション「スラスター」の超高速ジェット噴射を発動する。
   */
  activateThruster(dir, speed, duration, effects, recoveryLock = 0.20) {
    this.thrusterActive = true;
    this.thrusterSpeed = speed;
    this.thrusterRecoveryLock = recoveryLock;
    this._thrusterHitIds.clear();
    this.stepTimer = duration;
    this.stepDir.copy(dir).normalize();
    this._afterimageAccum = 0;
    this.model.triggerThrusterFlame(duration + 0.12);
    if (effects) {
      effects.spawnThrusterJet(this.getCenterPosition(), this.stepDir);
      effects.spawnAfterimage(this.position, this.yaw, this.team, true);
    }
  }

  /**
   * 移動・ジャンプ・高速ステップ・パッシブ消費を更新する。
   */
  updateMovement(dt, moveInput, physics, effects) {
    if (!this.alive) return;

    this.cooldowns.main = Math.max(0, this.cooldowns.main - dt);
    this.cooldowns.sub = Math.max(0, this.cooldowns.sub - dt);
    this.optionFlashTimers.main = Math.max(0, this.optionFlashTimers.main - dt);
    this.optionFlashTimers.sub = Math.max(0, this.optionFlashTimers.sub - dt);
    this.switchLockTimer = Math.max(0, this.switchLockTimer - dt);
    this.shieldBrokenTimer = Math.max(0, this.shieldBrokenTimer - dt);
    this.shieldShootTimer = Math.max(0, this.shieldShootTimer - dt);
    this.energyRegenDelayTimer = Math.max(0, this.energyRegenDelayTimer - dt);

    // グラスホッパーのスタック回復
    const ghDef = getTriggerDef('grasshopper');
    if (this.grasshopperCharges < this.grasshopperMaxCharges) {
      this.grasshopperRegenTimer += dt * this.derived.reloadMult;
      const regenTime = ghDef.chargeRegenTime || 3.0;
      if (this.grasshopperRegenTimer >= regenTime) {
        this.grasshopperRegenTimer -= regenTime;
        this.grasshopperCharges = Math.min(this.grasshopperMaxCharges, this.grasshopperCharges + 1);
      }
    } else {
      this.grasshopperRegenTimer = 0;
    }

    // シールド非展開かつ破壊クールダウン終了後に耐久値が回復
    if (!this.shieldActive && this.shieldBrokenTimer <= 0 && this.shieldHp < this.shieldMaxHp) {
      this.shieldHp = Math.min(this.shieldMaxHp, this.shieldHp + this.derived.shieldRegenPerSec * dt);
    }

    // カメレオン（完全光学迷彩：8.5ENG/s消費）またはバッグワーム（6.5ENG/s消費）
    if (this.chameleonActive) {
      const cDef = getTriggerDef('chameleon');
      this.energy = Math.max(0, this.energy - cDef.drainPerSec * dt);
      if (this.energy <= 0.1) {
        this.chameleonActive = false;
      }
    } else if (this.bagwormActive) {
      const def = getTriggerDef('bagworm');
      this.energy = Math.max(0, this.energy - def.drainPerSec * dt);
      if (this.energy <= 0.1) {
        this.bagwormActive = false;
      } else if (effects) {
        this.cloakEmitAccum += dt;
        if (this.cloakEmitAccum >= 0.22) {
          this.cloakEmitAccum = 0;
          effects.spawnCloakParticle(this.getCenterPosition());
        }
      }
    } else if (this.energy < this.maxEnergy && this.energyRegenDelayTimer <= 0) {
      this.energy = Math.min(this.maxEnergy, this.energy + this.energyRegenPerSec * dt);
    }

    // 簡易部位ダメージ（トリオン30%以下でトリオン漏出＆機動低下）
    this.trionLeak = this.trion / this.maxTrion <= PHYSICS.TRION_LEAK_THRESHOLD;
    if (this.trionLeak && effects) {
      this.leakEmitAccum += dt;
      if (this.leakEmitAccum >= 0.14) {
        this.leakEmitAccum = 0;
        effects.spawnTrionLeak(this.getCenterPosition());
      }
    }

    // 鉛弾（レッドバレット）の拘束タイマー減衰と自然解除
    if (this.leadStacks > 0) {
      this.leadTimer -= dt;
      if (this.leadTimer <= 0) {
        this.clearLeadWeights(effects);
      }
    }

    // 移動速度の算出（スコーピオン機動力補正 & アイビス重量ペナルティ & トリオン漏出 & 鉛弾重りデバフ）
    let speed = this.derived.moveSpeed;
    const activeMainId = this.getActiveTriggerId('main');
    const activeSubId = this.getActiveTriggerId('sub');
    if (activeMainId === 'scorpion' || activeSubId === 'scorpion') {
      speed *= getTriggerDef('scorpion').mobilityBonus;
    }
    if (activeMainId === 'ibis' || activeSubId === 'ibis') {
      speed *= getTriggerDef('ibis').mobilityMult ?? 0.45;
    }
    if (this.trionLeak) {
      speed *= PHYSICS.TRION_LEAK_SPEED_MULT;
    }
    if (this.shieldActive) {
      speed *= COMBAT_CONFIG.SHIELD_MOVE_SPEED_MULT;
    }
    if (this.isScoped()) {
      const sniperId = this.getActiveSniperId();
      if (sniperId === 'ibis') {
        speed *= getTriggerDef('ibis').scopedMoveMult ?? 0.55;
      } else {
        speed *= sniperId === 'lightning' ? COMBAT_CONFIG.SCOPED_SPEED_LIGHTNING : COMBAT_CONFIG.SCOPED_SPEED_DEFAULT;
      }
    }
    if (this.wireSpeedMult !== 1.0) {
      speed *= this.wireSpeedMult;
    }
    let leadJumpMult = 1.0;
    if (this.leadStacks > 0) {
      const tier = Math.min(3, this.leadStacks);
      const penalty = COMBAT_CONFIG.LEAD_STACK_PENALTIES[tier];
      speed *= penalty.speedMult;
      leadJumpMult = penalty.jumpMult;
    }

    // 入力方向をワールド空間へ変換
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3()
      .addScaledVector(forward, moveInput.forward || 0)
      .addScaledVector(right, moveInput.right || 0);
    if (wish.lengthSq() > 0.001) wish.normalize();

    // 通常Shiftステップは廃止（高速水平回避はグラスホッパー／突進はスラスターで発動）
    if (this.stepTimer > 0) {
      this.stepTimer = Math.max(0, this.stepTimer - dt);
      const boostSpeed = this.thrusterActive ? this.thrusterSpeed : (this.grasshopperStepSpeed || this.derived.stepSpeed);
      this.velocity.x = this.stepDir.x * boostSpeed;
      this.velocity.z = this.stepDir.z * boostSpeed;

      // ステップ・スラスター中の連続残像メッシュ生成
      if (effects) {
        this._afterimageAccum += dt;
        const interval = this.thrusterActive ? 0.055 : 0.085;
        if (this._afterimageAccum >= interval) {
          this._afterimageAccum = 0;
          effects.spawnAfterimage(this.position, this.yaw, this.team, this.thrusterActive);
          if (this.thrusterActive) {
            effects.spawnThrusterJet(this.getCenterPosition(), this.stepDir, true);
          }
        }
      }
      if (this.stepTimer <= 0) {
        if (this.thrusterActive) {
          // スラスター噴射終了時のわずかな着地・姿勢立て直し硬直
          this.switchLockTimer = Math.max(this.switchLockTimer, this.thrusterRecoveryLock);
        }
        this.thrusterActive = false;
      }
    } else {
      const accel = this.grounded ? 16 : 6;
      const alpha = 1 - Math.exp(-accel * dt);
      const targetVx = wish.x * speed;
      const targetVz = wish.z * speed;
      this.velocity.x += (targetVx - this.velocity.x) * alpha;
      this.velocity.z += (targetVz - this.velocity.z) * alpha;
    }

    // ジャンプ（鉛弾拘束時は跳躍低下／3発以上でジャンプ不可）
    if (moveInput.jump && this.grounded && leadJumpMult > 0) {
      this.velocity.y = this.derived.jumpVelocity * leadJumpMult;
      this.grounded = false;
    }

    // 鉛弾付着中の重そうな足元ダスト演出
    if (this.leadStacks > 0 && effects && effects.spawnLeadDust && this.grounded) {
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (horizSpeed > 0.35 || this.leadStacks >= 3) {
        this._leadDustAccum += dt;
        if (this._leadDustAccum >= (this.leadStacks >= 3 ? 0.42 : 0.24)) {
          this._leadDustAccum = 0;
          effects.spawnLeadDust(this.position.clone().add(new THREE.Vector3(0, 0.14, 0)));
        }
      }
    }

    // 重力
    this.velocity.y += PHYSICS.GRAVITY * dt;

    // コリジョン解決
    this.grounded = physics.resolveCharacter(this.position, this.velocity, dt);

    // モデル更新
    this.model.update(dt, this);
  }

  hasEnergy(amount) {
    return this.energy >= amount;
  }

  consumeEnergy(amount) {
    this.energy = Math.max(0, this.energy - amount);
    if (amount > 0) {
      this.energyRegenDelayTimer = Math.max(this.energyRegenDelayTimer, COMBAT_CONFIG.ENERGY_REGEN_DELAY);
    }
  }

  /**
   * オンラインPvP用：現在状態をコンパクトにシリアライズ（20〜30Hz送信）
   */
  serializeNetState() {
    return {
      id: this.id,
      x: Math.round(this.position.x * 100) / 100,
      y: Math.round(this.position.y * 100) / 100,
      z: Math.round(this.position.z * 100) / 100,
      vx: Math.round(this.velocity.x * 10) / 10,
      vy: Math.round(this.velocity.y * 10) / 10,
      vz: Math.round(this.velocity.z * 10) / 10,
      yaw: Math.round(this.yaw * 100) / 100,
      pitch: Math.round(this.pitch * 100) / 100,
      gr: this.grounded ? 1 : 0,
      st: Math.round(this.stepTimer * 100) / 100,
      th: this.thrusterActive ? 1 : 0,
      ms: this.activeMainSlot,
      ss: this.activeSubSlot,
      sh: this.shieldActive ? 1 : 0,
      shC: this.isShieldCompact() ? 1 : 0,
      shH: this.shieldHand || '',
      shS: this.shieldSource || 'shield',
      shM: this.triggerModes[this._resolveModeHand('shield', this.shieldHand)].shield || 0,
      rgM: this.triggerModes[this._resolveModeHand('raygust', this.shieldHand)].raygust || 0,
      bw: this.bagwormActive ? 1 : 0,
      ch: this.chameleonActive ? 1 : 0,
      sc: this.isScoped() ? 1 : 0,
      shp: Math.round(this.shieldHp),
      sb: Math.round(this.shieldBrokenTimer * 10) / 10,
      ld: this.leadStacks,
      lt: Math.round(this.leadTimer * 10) / 10,
    };
  }

  /**
   * オンラインPvP用：受信したリモート状態を補間ターゲットへ反映
   */
  applyRemoteState(s) {
    if (!s || !this.alive) return;
    if (typeof s.x === 'number' && typeof s.y === 'number' && typeof s.z === 'number') {
      this.netTarget.pos.set(s.x, s.y, s.z);
      this.netTarget.sincePacket = 0;
      if (!this.netTarget.initialized) {
        this.position.copy(this.netTarget.pos);
        this.netTarget.initialized = true;
      }
    }
    if (typeof s.vx === 'number') {
      this.netTarget.vel.set(s.vx, s.vy || 0, s.vz || 0);
    }
    if (typeof s.yaw === 'number') this.netTarget.yaw = s.yaw;
    if (typeof s.pitch === 'number') this.netTarget.pitch = s.pitch;

    this.grounded = Boolean(s.gr);
    this.stepTimer = Number(s.st) || 0;
    this.thrusterActive = Boolean(s.th);
    if (typeof s.ms === 'number') this.activeMainSlot = s.ms;
    if (typeof s.ss === 'number') this.activeSubSlot = s.ss;
    this.shieldActive = Boolean(s.sh);
    this.shieldShootTimer = s.shC ? 0.35 : 0;
    this.shieldHand = s.shH || null;
    this.shieldSource = s.shS || 'shield';
    if (typeof s.shM === 'number') {
      this.triggerModes.main.shield = s.shM;
      this.triggerModes.sub.shield = s.shM;
    }
    if (typeof s.rgM === 'number') {
      this.triggerModes.main.raygust = s.rgM;
      this.triggerModes.sub.raygust = s.rgM;
    }
    const scVal = s.sc ? 1 : 0;
    this.triggerModes.main.ibis = scVal;
    this.triggerModes.sub.ibis = scVal;
    if (typeof s.bw !== 'undefined') {
      this.bagwormActive = Boolean(s.bw);
    } else {
      this.bagwormActive =
        this.getActiveTriggerId('main') === 'bagworm' ||
        this.getActiveTriggerId('sub') === 'bagworm';
    }
    this.chameleonActive = Boolean(s.ch);
    if (typeof s.sc !== 'undefined') {
      const mId = this.getActiveTriggerId('main');
      const sId = this.getActiveTriggerId('sub');
      const isSn = (id) => id === 'ibis' || id === 'lightning' || id === 'egret';
      if (isSn(mId)) this.triggerModes.main[mId] = s.sc ? 1 : 0;
      if (isSn(sId)) this.triggerModes.sub[sId] = s.sc ? 1 : 0;
    }
    if (typeof s.shp === 'number') this.shieldHp = s.shp;
    if (typeof s.sb === 'number') this.shieldBrokenTimer = s.sb;
    if (typeof s.ld === 'number') this.leadStacks = s.ld;
    if (typeof s.lt === 'number') this.leadTimer = s.lt;
  }

  /**
   * オンラインPvP用：リモートプレイヤーの速度外挿（予測）＋フレームレート非依存指数補間（Lerp / 角度補間）
   */
  updateRemoteInterpolation(dt, effects) {
    if (!this.alive) return;
    // パケット間の微小な揺らぎを最大0.12秒の速度外挿で予測し、ワープ・震えを抑制
    this.netTarget.sincePacket = Math.min(0.18, (this.netTarget.sincePacket || 0) + dt);
    if (this.netTarget.sincePacket <= NET_CONFIG.EXTRAPOLATION_MAX_SEC) {
      this.netTarget.pos.x += this.netTarget.vel.x * dt * NET_CONFIG.EXTRAPOLATION_FACTOR;
      this.netTarget.pos.z += this.netTarget.vel.z * dt * NET_CONFIG.EXTRAPOLATION_FACTOR;
    }

    const dist = this.position.distanceTo(this.netTarget.pos);
    if (dist > NET_CONFIG.SNAP_TELEPORT_DIST) {
      this.position.copy(this.netTarget.pos);
    } else {
      const posAlpha = 1 - Math.exp(-16 * dt);
      this.position.lerp(this.netTarget.pos, posAlpha);
    }
    this.velocity.lerp(this.netTarget.vel, 1 - Math.exp(-14 * dt));

    let yawDiff = this.netTarget.yaw - this.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const rotAlpha = 1 - Math.exp(-18 * dt);
    this.yaw += yawDiff * rotAlpha;
    this.pitch += (this.netTarget.pitch - this.pitch) * rotAlpha;

    this.trionLeak = this.trion / this.maxTrion <= PHYSICS.TRION_LEAK_THRESHOLD;
    if (this.trionLeak && effects) {
      this.leakEmitAccum += dt;
      if (this.leakEmitAccum >= 0.16) {
        this.leakEmitAccum = 0;
        effects.spawnTrionLeak(this.getCenterPosition());
      }
    }
    if (this.bagwormActive && effects) {
      this.cloakEmitAccum += dt;
      if (this.cloakEmitAccum >= 0.24) {
        this.cloakEmitAccum = 0;
        effects.spawnCloakParticle(this.getCenterPosition());
      }
    }
    if (this.stepTimer > 0 && effects) {
      this._afterimageAccum += dt;
      const interval = this.thrusterActive ? 0.065 : 0.095;
      if (this._afterimageAccum >= interval) {
        this._afterimageAccum = 0;
        effects.spawnAfterimage(this.position, this.yaw, this.team, this.thrusterActive);
      }
    }

    this.model.update(dt, this);
  }

  /**
   * 正面シールド／レイガスト盾による防御・貫通・耐久減少の共通計算（重複排除）。
   */
  _computeFrontalShieldDefense(rawDamage, attacker, hitFromPos, extraPierce = 0, shieldDamageBonus = 1.0) {
    let damage = rawDamage;
    let blocked = false;
    let shieldHpAfter = this.shieldHp;
    let shieldBroken = false;
    let isRaygust = false;
    let mode = null;
    let fwd = null;

    if (this.shieldActive && this.shieldHp > 0 && hitFromPos) {
      const toAttack = new THREE.Vector3().subVectors(hitFromPos, this.position);
      toAttack.y = 0;
      if (toAttack.lengthSq() > 0.001) {
        toAttack.normalize();
        fwd = this.getForwardVector();
        const dot = fwd.dot(toAttack);
        isRaygust = this.shieldSource === 'raygust';
        mode = isRaygust ? this.getRaygustMode(this.shieldHand) : this.getShieldMode(this.shieldHand);
        let blockAngle = mode.blockAngleDeg || 155;
        if (this.isShieldCompact()) blockAngle = Math.min(blockAngle, COMBAT_CONFIG.SHIELD_COMPACT_MAX_ANGLE_DEG);
        const dmgMult = mode.damageMult || 0.45;
        const minDot = Math.cos(((blockAngle * 0.5) * Math.PI) / 180);

        if (dot >= minDot) {
          blocked = true;
          const pierce = Math.min(COMBAT_CONFIG.SHIELD_MAX_PIERCE, (attacker ? attacker.derived.shieldPierce : 0.1) + extraPierce);
          const shieldAbsorb = damage * dmgMult * (1 + extraPierce * 0.9) * shieldDamageBonus;
          shieldHpAfter = Math.max(0, this.shieldHp - shieldAbsorb);
          const leakFactor = isRaygust
            ? pierce * COMBAT_CONFIG.SHIELD_LEAK_RAYGUST
            : mode.id === 'focused'
              ? pierce * COMBAT_CONFIG.SHIELD_LEAK_FOCUSED
              : pierce * COMBAT_CONFIG.SHIELD_LEAK_WIDE;
          damage = shieldHpAfter > 0 ? damage * leakFactor : damage * COMBAT_CONFIG.SHIELD_BROKEN_FALLBACK_MULT;
          shieldBroken = shieldHpAfter <= 0;
        }
      }
    }

    return { damage, blocked, shieldHpAfter, shieldBroken, isRaygust, mode, fwd };
  }

  /**
   * オンラインPvP用：シールド軽減・貫通・破壊を計算してサーバー報告用データを返す（HP自体は変更しない）
   */
  evaluateIncomingDamage(rawDamage, attacker, hitFromPos, extraPierce = 0, shieldDamageBonus = 1.0) {
    if (!this.alive) {
      return { applied: 0, blocked: false, shieldHpAfter: this.shieldHp, shieldBroken: false };
    }
    const defRes = this._computeFrontalShieldDefense(rawDamage, attacker, hitFromPos, extraPierce, shieldDamageBonus);
    const applied = Math.max(0, Math.round(defRes.damage));
    return {
      applied,
      blocked: defRes.blocked,
      shieldHpAfter: defRes.shieldHpAfter,
      shieldBroken: defRes.shieldBroken,
    };
  }

  /**
   * ダメージ適用（シールド防御判定・貫通・破壊CD・ベイルアウト判定を含む）
   * トリオンHPは敵からの実ダメージでのみ減少し、与ダメージ集計と1:1で一致させる。
   */
  applyDamage(rawDamage, attacker, hitFromPos, effects, events, extraPierce = 0, shieldDamageBonus = 1.0) {
    if (!this.alive) return { applied: 0, blocked: false, bailedOut: false };

    const defRes = this._computeFrontalShieldDefense(rawDamage, attacker, hitFromPos, extraPierce, shieldDamageBonus);
    const damage = defRes.damage;
    const blocked = defRes.blocked;

    if (blocked) {
      this.shieldHp = defRes.shieldHpAfter;
      if (effects && defRes.fwd) {
        effects.spawnShieldBlock(
          this.getCenterPosition().addScaledVector(defRes.fwd, 0.95),
          defRes.isRaygust ? 0x38bdf8 : defRes.mode.id === 'focused' ? 0x10ff70 : 0x22ff88,
          hitFromPos
        );
      }
      this.model.triggerShieldPulse();

      if (defRes.shieldBroken) {
        this.shieldActive = false;
        this.shieldBrokenTimer = getTriggerDef('shield').breakCooldown || 3.5;
        if (events) {
          events.emit('sfx', { type: 'shieldBreak' });
          events.emit('feed', { text: `${this.name} のシールドが破壊された！（再展開3.5秒不可）`, type: 'warn' });
        }
      }
    }

    const rawApplied = Math.max(0, Math.round(damage));
    const applied = this.isInvincible ? 0 : Math.min(Math.round(this.trion), rawApplied);
    if (!this.isInvincible) {
      this.trion = Math.max(0, Math.round(this.trion) - applied);
      this.damageTaken += applied;
      if (attacker && attacker !== this) {
        attacker.damageDealt += applied;
      }
    } else {
      this.trion = this.maxTrion;
    }
    if (applied > 0) {
      this.model.triggerHitFlash();
      // 鉛弾拘束中に一定量（35ダメージ）以上の実ダメージを受けると鉛の重りが砕けて解除
      if (this.leadStacks > 0) {
        this.leadDamageAccum += applied;
        const threshold = getTriggerDef('lead_bullet').breakDamageThreshold || 35;
        if (this.leadDamageAccum >= threshold) {
          this.clearLeadWeights(effects);
        }
      }
    }

    if (this.isPlayer && applied > 0 && events) {
      events.emit('playerDamaged', { amount: applied, blocked });
    }

    let bailedOut = false;
    if (this.trion <= 0 && this.alive) {
      if (this.isTrainingDummy) {
        // トレーニングダミーはベイルアウトせず、2秒後にその場で全回復復活する
        this.alive = false;
        this.bailedOut = false;
        this.dummyReviveTimer = 2.0;
        this.shieldActive = false;
        this.bagwormActive = false;
        this.model.triggerHitFlash();
        if (effects) {
          effects.spawnHitSpark(this.getCenterPosition(), 0x38d9ff, 14);
        }
        if (events) {
          events.emit('sfx', { type: 'shieldBreak' });
          events.emit('feed', { text: `${this.name} 撃破判定（2秒後に全回復復活）`, type: 'info' });
        }
      } else {
        this.alive = false;
        this.bailedOut = true;
        this.shieldActive = false;
        this.bagwormActive = false;
        this.model.root.visible = false;
        bailedOut = true;

        if (attacker && attacker !== this) {
          attacker.kills += 1;
        }
        if (effects) {
          effects.spawnBailOut(this.position.clone(), this.team);
        }
        if (events) {
          events.emit('bailout', { victim: this, attacker });
        }
      }
    }

    return { applied, rawApplied, blocked, bailedOut };
  }

  /**
   * トレーニングダミーのその場全回復復活処理。
   */
  reviveTrainingDummy(effects = null) {
    this.alive = true;
    this.bailedOut = false;
    this.dummyReviveTimer = 0;
    this.trion = this.maxTrion;
    this.energy = this.maxEnergy;
    this.shieldHp = this.shieldMaxHp;
    this.shieldBrokenTimer = 0;
    this.clearLeadWeights(effects);
    this.model.root.visible = true;
    if (effects) {
      effects.spawnHitSpark(this.getCenterPosition(), 0x34f5a8, 10);
    }
  }
}
