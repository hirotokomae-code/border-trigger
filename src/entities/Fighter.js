import * as THREE from 'three';
import { PHYSICS, computeDerivedStats } from '../config/constants.js';
import { getTriggerDef, isAttackTrigger } from '../config/triggers.js';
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

    // トリガーモード（シールド広範囲⇔集中 / シューター / バイパー3軌道 / スナイパー3種 / レイガスト変形 / エスクード3角度）
    this.triggerModes = {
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
    };

    // 手別クールダウン・チャージ状態
    this.cooldowns = { main: 0, sub: 0 };
    this.charging = { main: false, sub: false };
    this.chargeTime = { main: 0, sub: 0 };
    this.chargeProgress = { main: 0, sub: 0 };
    this.comboIndex = { main: 0, sub: 0 };

    // 防御・ステルス・ワイヤー状態
    this.shieldActive = false;
    this.shieldHand = null;
    this.shieldSource = 'shield'; // 'shield' | 'raygust'
    this.shieldShootTimer = 0; // シールド展開中に射撃した際の縮小タイマー
    this.bagwormActive = false;
    this.chameleonActive = false;
    this.wireSpeedMult = 1.0;

    // 高速ステップ（回避）＆ スラスター噴射（専用オプション枠で発動）
    this.stepTimer = 0;
    this.stepCooldownTimer = 0;
    this.stepDir = new THREE.Vector3();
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
    const isRaygustShield = (id) => id === 'raygust' && this.getRaygustMode().id === 'shield';
    return (
      isAttackTrigger(mId) &&
      isAttackTrigger(sId) &&
      !isRaygustShield(mId) &&
      !isRaygustShield(sId)
    );
  }

  getShieldMode() {
    const def = getTriggerDef('shield');
    return def.modes[this.triggerModes.shield % def.modes.length];
  }

  getRaygustMode() {
    const def = getTriggerDef('raygust');
    return def.modes[this.triggerModes.raygust % def.modes.length];
  }

  getEscudoMode() {
    const def = getTriggerDef('escudo');
    return def.modes[this.triggerModes.escudo % def.modes.length];
  }

  getShooterMode(triggerId) {
    const def = getTriggerDef(triggerId);
    if (!def.modes) return null;
    const idx = this.triggerModes[triggerId] || 0;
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
    const id = this.getActiveSniperId();
    return Boolean(id && this.triggerModes[id] === 1);
  }

  getScopeFov() {
    const id = this.getActiveSniperId();
    if (!id || !this.isScoped()) return 64;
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
    this.shieldShootTimer = 0.55;
  }

  isShieldCompact() {
    return Boolean(this.shieldActive && this.shieldShootTimer > 0);
  }

  toggleMode(hand = 'main') {
    const id = this.getActiveTriggerId(hand);
    const prefix = hand === 'main' ? 'MAIN(右手)' : 'SUB(左手)';

    if (id === 'raygust') {
      this.triggerModes.raygust = (this.triggerModes.raygust + 1) % 2;
      return `${prefix} レイガスト: ${this.getRaygustMode().label}`;
    }
    if (id === 'ibis' || id === 'lightning' || id === 'egret') {
      this.triggerModes[id] = (this.triggerModes[id] + 1) % 2;
      return `${prefix} ${getTriggerDef(id).name}: ${this.getShooterMode(id).label}`;
    }
    if (id === 'viper') {
      this.triggerModes.viper = (this.triggerModes.viper + 1) % 3;
      return `${prefix} バイパー: ${this.getShooterMode('viper').label}`;
    }
    if (id === 'meteora') {
      this.triggerModes.meteora = (this.triggerModes.meteora + 1) % 2;
      return `${prefix} メテオラ: ${this.getShooterMode('meteora').label}`;
    }
    if (id === 'asteroid') {
      this.triggerModes.asteroid = (this.triggerModes.asteroid + 1) % 2;
      return `${prefix} アステロイド: ${this.getShooterMode('asteroid').label}`;
    }
    if (id === 'hound') {
      this.triggerModes.hound = (this.triggerModes.hound + 1) % 2;
      return `${prefix} ハウンド: ${this.getShooterMode('hound').label}`;
    }
    if (id === 'shield') {
      this.triggerModes.shield = (this.triggerModes.shield + 1) % 2;
      return `${prefix} シールド: ${this.getShieldMode().label}`;
    }
    if (id === 'escudo') {
      this.triggerModes.escudo = (this.triggerModes.escudo + 1) % 3;
      return `${prefix} エスクード: ${this.getEscudoMode().label}`;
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
      if (mainId !== sid && subId !== sid) {
        this.triggerModes[sid] = 0;
      }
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
    this.switchLockTimer = Math.max(0, this.switchLockTimer - dt);
    this.stepCooldownTimer = Math.max(0, this.stepCooldownTimer - dt);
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

    // 移動速度の算出（スコーピオン機動力補正 & トリオン漏出ペナルティ）
    let speed = this.derived.moveSpeed;
    if (this.getActiveTriggerId('main') === 'scorpion' || this.getActiveTriggerId('sub') === 'scorpion') {
      speed *= getTriggerDef('scorpion').mobilityBonus;
    }
    if (this.trionLeak) {
      speed *= PHYSICS.TRION_LEAK_SPEED_MULT;
    }
    if (this.shieldActive) {
      speed *= 0.82;
    }
    if (this.isScoped()) {
      speed *= this.getActiveSniperId() === 'lightning' ? 0.78 : 0.58;
    }
    if (this.wireSpeedMult !== 1.0) {
      speed *= this.wireSpeedMult;
    }

    // 入力方向をワールド空間へ変換
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3()
      .addScaledVector(forward, moveInput.forward || 0)
      .addScaledVector(right, moveInput.right || 0);
    if (wish.lengthSq() > 0.001) wish.normalize();

    // 高速ステップ発動（Shiftは通常ステップ。スラスターは専用トリガー枠から発動）
    if (moveInput.step && this.stepCooldownTimer <= 0 && this.stepTimer <= 0) {
      this.thrusterActive = false;
      this.stepTimer = 0.19;
      this.stepCooldownTimer = this.derived.stepCooldown;
      this.stepDir.copy(wish.lengthSq() > 0.01 ? wish : forward);
      this._afterimageAccum = 0;

      if (effects) {
        effects.spawnStepBurst(this.getCenterPosition(), this.team);
        effects.spawnAfterimage(this.position, this.yaw, this.team, false);
      }
    }

    if (this.stepTimer > 0) {
      this.stepTimer = Math.max(0, this.stepTimer - dt);
      const boostSpeed = this.thrusterActive ? this.thrusterSpeed : this.derived.stepSpeed;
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
      const targetVx = wish.x * speed;
      const targetVz = wish.z * speed;
      this.velocity.x += (targetVx - this.velocity.x) * Math.min(1, accel * dt);
      this.velocity.z += (targetVz - this.velocity.z) * Math.min(1, accel * dt);
    }

    // ジャンプ
    if (moveInput.jump && this.grounded) {
      this.velocity.y = this.derived.jumpVelocity;
      this.grounded = false;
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
      this.energyRegenDelayTimer = Math.max(this.energyRegenDelayTimer, 0.65);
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
      yaw: Math.round(this.yaw * 1000) / 1000,
      pitch: Math.round(this.pitch * 1000) / 1000,
      gr: this.grounded ? 1 : 0,
      st: Math.round(this.stepTimer * 100) / 100,
      th: this.thrusterActive ? 1 : 0,
      ms: this.activeMainSlot,
      ss: this.activeSubSlot,
      sh: this.shieldActive ? 1 : 0,
      shC: this.isShieldCompact() ? 1 : 0,
      shH: this.shieldHand || '',
      shS: this.shieldSource || 'shield',
      shM: this.triggerModes.shield || 0,
      rgM: this.triggerModes.raygust || 0,
      bw: this.bagwormActive ? 1 : 0,
      ch: this.chameleonActive ? 1 : 0,
      sc: this.isScoped() ? 1 : 0,
      shp: Math.round(this.shieldHp),
      sb: Math.round(this.shieldBrokenTimer * 10) / 10,
    };
  }

  /**
   * オンラインPvP用：受信したリモート状態を補間ターゲットへ反映
   */
  applyRemoteState(s) {
    if (!s || !this.alive) return;
    if (typeof s.x === 'number' && typeof s.y === 'number' && typeof s.z === 'number') {
      this.netTarget.pos.set(s.x, s.y, s.z);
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
    if (typeof s.shM === 'number') this.triggerModes.shield = s.shM;
    if (typeof s.rgM === 'number') this.triggerModes.raygust = s.rgM;
    this.triggerModes.ibis = s.sc ? 1 : 0;
    this.bagwormActive = Boolean(s.bw);
    this.chameleonActive = Boolean(s.ch);
    if (typeof s.shp === 'number') this.shieldHp = s.shp;
    if (typeof s.sb === 'number') this.shieldBrokenTimer = s.sb;
  }

  /**
   * オンラインPvP用：リモートプレイヤーの滑らかな位置・回転補間（Lerp / 角度補間）
   */
  updateRemoteInterpolation(dt, effects) {
    if (!this.alive) return;
    const dist = this.position.distanceTo(this.netTarget.pos);
    if (dist > 10) {
      this.position.copy(this.netTarget.pos);
    } else {
      const posAlpha = Math.min(1, dt * 16);
      this.position.lerp(this.netTarget.pos, posAlpha);
    }
    this.velocity.lerp(this.netTarget.vel, Math.min(1, dt * 14));

    let yawDiff = this.netTarget.yaw - this.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.yaw += yawDiff * Math.min(1, dt * 18);
    this.pitch += (this.netTarget.pitch - this.pitch) * Math.min(1, dt * 18);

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
   * オンラインPvP用：シールド軽減・貫通・破壊を計算してサーバー報告用データを返す（HP自体は変更しない）
   */
  evaluateIncomingDamage(rawDamage, attacker, hitFromPos, extraPierce = 0, shieldDamageBonus = 1.0) {
    if (!this.alive) {
      return { applied: 0, blocked: false, shieldHpAfter: this.shieldHp, shieldBroken: false };
    }
    let damage = rawDamage;
    let blocked = false;
    let shieldHpAfter = this.shieldHp;
    let shieldBroken = false;

    if (this.shieldActive && this.shieldHp > 0 && hitFromPos) {
      const toAttack = new THREE.Vector3().subVectors(hitFromPos, this.position);
      toAttack.y = 0;
      if (toAttack.lengthSq() > 0.001) {
        toAttack.normalize();
        const fwd = this.getForwardVector();
        const dot = fwd.dot(toAttack);
        const isRaygust = this.shieldSource === 'raygust';
        const mode = isRaygust ? this.getRaygustMode() : this.getShieldMode();
        let blockAngle = mode.blockAngleDeg || 155;
        if (this.isShieldCompact()) blockAngle = Math.min(blockAngle, 108);
        const dmgMult = mode.damageMult || 0.45;
        const minDot = Math.cos(((blockAngle * 0.5) * Math.PI) / 180);

        if (dot >= minDot) {
          blocked = true;
          const pierce = Math.min(0.85, (attacker ? attacker.derived.shieldPierce : 0.1) + extraPierce);
          const shieldAbsorb = damage * dmgMult * (1 + extraPierce * 0.9) * shieldDamageBonus;
          shieldHpAfter = Math.max(0, this.shieldHp - shieldAbsorb);
          const leakFactor = isRaygust ? pierce * 0.12 : mode.id === 'focused' ? pierce * 0.12 : pierce * 0.48;
          damage = shieldHpAfter > 0 ? damage * leakFactor : damage * 0.65;
          shieldBroken = shieldHpAfter <= 0;
        }
      }
    }

    const applied = Math.max(0, Math.round(damage));
    return { applied, blocked, shieldHpAfter, shieldBroken };
  }

  /**
   * ダメージ適用（シールド防御判定・貫通・破壊CD・ベイルアウト判定を含む）
   * トリオンHPは敵からの実ダメージでのみ減少し、与ダメージ集計と1:1で一致させる。
   */
  applyDamage(rawDamage, attacker, hitFromPos, effects, events, extraPierce = 0, shieldDamageBonus = 1.0) {
    if (!this.alive) return { applied: 0, blocked: false, bailedOut: false };

    let damage = rawDamage;
    let blocked = false;

    // シールド正面防御判定
    if (this.shieldActive && this.shieldHp > 0 && hitFromPos) {
      const toAttack = new THREE.Vector3().subVectors(hitFromPos, this.position);
      toAttack.y = 0;
      if (toAttack.lengthSq() > 0.001) {
        toAttack.normalize();
        const fwd = this.getForwardVector();
        const dot = fwd.dot(toAttack);
        const isRaygust = this.shieldSource === 'raygust';
        const mode = isRaygust ? this.getRaygustMode() : this.getShieldMode();
        let blockAngle = mode.blockAngleDeg || 155;
        if (this.isShieldCompact()) blockAngle = Math.min(blockAngle, 108);
        const dmgMult = mode.damageMult || 0.45;
        const minDot = Math.cos(((blockAngle * 0.5) * Math.PI) / 180);

        if (dot >= minDot) {
          blocked = true;
          const pierce = Math.min(0.85, (attacker ? attacker.derived.shieldPierce : 0.1) + extraPierce);
          const shieldAbsorb = damage * dmgMult * (1 + extraPierce * 0.9) * shieldDamageBonus;
          this.shieldHp = Math.max(0, this.shieldHp - shieldAbsorb);

          // レイガスト（シールドモード）と集中シールドは貫通ダメージを極限までカット
          const leakFactor = isRaygust ? pierce * 0.12 : mode.id === 'focused' ? pierce * 0.12 : pierce * 0.48;
          damage = this.shieldHp > 0 ? damage * leakFactor : damage * 0.65;

          if (effects) {
            effects.spawnShieldBlock(
              this.getCenterPosition().addScaledVector(fwd, 0.95),
              isRaygust ? 0x38bdf8 : mode.id === 'focused' ? 0x10ff70 : 0x22ff88,
              hitFromPos
            );
          }
          this.model.triggerShieldPulse();

          if (this.shieldHp <= 0) {
            this.shieldActive = false;
            this.shieldBrokenTimer = getTriggerDef('shield').breakCooldown || 3.5;
            if (events) {
              events.emit('sfx', { type: 'shieldBreak' });
              events.emit('feed', { text: `${this.name} のシールドが破壊された！（再展開3.5秒不可）`, type: 'warn' });
            }
          }
        }
      }
    }

    const rawApplied = Math.max(0, Math.round(damage));
    const applied = Math.min(Math.round(this.trion), rawApplied);
    this.trion = Math.max(0, Math.round(this.trion) - applied);
    this.damageTaken += applied;
    if (attacker && attacker !== this) {
      attacker.damageDealt += applied;
    }
    if (applied > 0) this.model.triggerHitFlash();

    if (this.isPlayer && applied > 0 && events) {
      events.emit('playerDamaged', { amount: applied, blocked });
    }

    let bailedOut = false;
    if (this.trion <= 0 && this.alive) {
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

    return { applied, blocked, bailedOut };
  }
}
