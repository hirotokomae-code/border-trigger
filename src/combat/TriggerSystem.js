import * as THREE from 'three';
import { TRIGGER_CATEGORIES, getTriggerDef } from '../config/triggers.js';
import { Projectile } from '../entities/Projectile.js';
import { DeployableManager } from './DeployableManager.js';
import { replayRemoteAction as replayRemoteTriggerAction } from './RemoteActionReplayer.js';

/**
 * 同時起動制限（Main 1 + Sub 1）と全トリガーの戦闘ロジックを統括するシステム。
 * 設置物（エスクード・スパイダー）は DeployableManager、PvP再現は RemoteActionReplayer へ責務分離。
 */
export class TriggerSystem {
  constructor(scene, physics, effects, events) {
    this.scene = scene;
    this.physics = physics;
    this.effects = effects;
    this.events = events;
    this.projectiles = [];
    this._projectilePool = [];
    this.deployables = new DeployableManager(scene, physics);
    this.pvpCallbacks = null;
  }

  _acquireProjectile(options) {
    let proj = this._projectilePool.pop();
    if (proj) {
      proj.reset(options);
    } else {
      proj = new Projectile(options);
    }
    if (!proj.mesh.parent) {
      this.scene.add(proj.mesh);
    }
    this.projectiles.push(proj);
    return proj;
  }

  _releaseProjectile(proj) {
    proj.alive = false;
    proj.target = null;
    proj.owner = null;
    proj.pvpCallbacks = null;
    proj.mesh.visible = false;
    if (this._projectilePool.length < 96) {
      this._projectilePool.push(proj);
    } else if (proj.mesh.parent) {
      this.scene.remove(proj.mesh);
    }
  }

  clear() {
    for (const p of this.projectiles) {
      if (p.mesh.parent) this.scene.remove(p.mesh);
    }
    for (const p of this._projectilePool) {
      if (p.mesh.parent) this.scene.remove(p.mesh);
    }
    this.projectiles = [];
    this._projectilePool = [];
    this.deployables.clear();
  }

  /**
   * 1体のキャラクターのMain/Subトリガー入力を処理する。
   */
  updateFighterTriggers(fighter, input, dt, allFighters, aimTargetPoint = null, aimAssistEnabled = false) {
    if (!fighter.alive) return;

    // スロット切替処理
    let switched = false;
    if (input.pendingMainSlot !== null && input.pendingMainSlot !== undefined) {
      switched = fighter.switchSlot('main', input.pendingMainSlot) || switched;
    }
    if (input.pendingSubSlot !== null && input.pendingSubSlot !== undefined) {
      switched = fighter.switchSlot('sub', input.pendingSubSlot) || switched;
    }
    if (input.pendingSubDelta) {
      switched = fighter.cycleSlot('sub', input.pendingSubDelta) || switched;
    }
    if (switched && fighter.isPlayer && this.events) {
      this.events.emit('sfx', { type: 'slotSwitch' });
    }
    if (input.mainModeTogglePressed) {
      const msg = fighter.toggleMode('main');
      if (msg && fighter.isPlayer) {
        this.events.emit('banner', { text: msg });
        this.events.emit('sfx', { type: 'modeToggle' });
      }
    }
    if (input.subModeTogglePressed || input.modeTogglePressed) {
      const msg = fighter.toggleMode('sub');
      if (msg && fighter.isPlayer) {
        this.events.emit('banner', { text: msg });
        this.events.emit('sfx', { type: 'modeToggle' });
      }
    }

    // ハウンドのロックオン更新
    this._updateLockOn(fighter, dt, allFighters);

    // シールド展開状態リセット（入力に応じて再評価）
    let wantShield = false;
    let shieldHand = null;
    let shieldSource = 'shield';

    // 切替硬直中は使用不可
    if (fighter.switchLockTimer > 0) {
      fighter.shieldActive = false;
      fighter.shieldHand = null;
      return;
    }

    const hands = [
      {
        hand: 'main',
        down: Boolean(input.mainDown),
        pressed: Boolean(input.mainJustPressed),
        released: Boolean(input.mainJustReleased),
      },
      {
        hand: 'sub',
        down: Boolean(input.subDown),
        pressed: Boolean(input.subJustPressed),
        released: Boolean(input.subJustReleased),
      },
    ];

    for (const h of hands) {
      const triggerId = fighter.getActiveTriggerId(h.hand);
      const def = getTriggerDef(triggerId);

      // カメレオン（完全光学迷彩）起動中は他トリガー使用不可。別トリガー押下で自動解除して即座に移行
      if (fighter.chameleonActive && triggerId !== 'chameleon') {
        if (h.pressed) {
          fighter.chameleonActive = false;
          fighter.switchLockTimer = Math.max(fighter.switchLockTimer, 0.08);
          if (fighter.isPlayer && this.events) {
            this.events.emit('banner', { text: 'カメレオン解除（攻撃へ移行）' });
            this.events.emit('sfx', { type: 'modeToggle' });
          }
        }
        continue;
      }

      if (def.category === TRIGGER_CATEGORIES.DEFENSE) {
        if (h.pressed && fighter.shieldBrokenTimer > 0 && fighter.isPlayer && this.events) {
          this.events.emit('banner', {
            text: `シールド破壊中！（再展開まで ${fighter.shieldBrokenTimer.toFixed(1)}秒）`,
          });
        }
        if (h.down && fighter.shieldBrokenTimer <= 0 && fighter.shieldHp > 4) {
          wantShield = true;
          shieldHand = h.hand;
          shieldSource = 'shield';
        }
      } else if (def.category === TRIGGER_CATEGORIES.HYBRID) {
        // レイガスト：モードに応じてシールド展開 or ブレード斬撃（手別に独立管理）
        const rMode = fighter.getRaygustMode(h.hand);
        if (rMode.id === 'shield') {
          fighter.charging[h.hand] = false;
          fighter.chargeTime[h.hand] = 0;
          fighter.chargeProgress[h.hand] = 0;
          if (h.pressed && fighter.shieldBrokenTimer > 0 && fighter.isPlayer && this.events) {
            this.events.emit('banner', {
              text: `シールド破壊中！（再展開まで ${fighter.shieldBrokenTimer.toFixed(1)}秒）`,
            });
          }
          if (h.down && fighter.shieldBrokenTimer <= 0 && fighter.shieldHp > 4) {
            wantShield = true;
            shieldHand = h.hand;
            shieldSource = 'raygust';
          }
        } else {
          this._handleMelee(fighter, h, def, dt, allFighters, aimAssistEnabled, input);
        }
      } else if (def.category === TRIGGER_CATEGORIES.MELEE) {
        this._handleMelee(fighter, h, def, dt, allFighters, aimAssistEnabled, input);
      } else if (def.category === TRIGGER_CATEGORIES.SHOOTER) {
        this._handleShooter(fighter, h, def, dt, aimTargetPoint);
      } else if (def.category === TRIGGER_CATEGORIES.SNIPER) {
        this._handleSniper(fighter, h, def, allFighters, aimTargetPoint);
      } else if (def.category === TRIGGER_CATEGORIES.OPTION) {
        this._handleOption(fighter, h, def, input, allFighters);
      }
    }

    fighter.shieldActive = wantShield;
    fighter.shieldHand = shieldHand;
    fighter.shieldSource = shieldSource;
  }

  _updateLockOn(fighter, dt, allFighters) {
    const hasHound =
      fighter.getActiveTriggerId('main') === 'hound' ||
      fighter.getActiveTriggerId('sub') === 'hound';

    if (!hasHound) {
      fighter.lockedTarget = null;
      fighter.lockProgress = 0;
      return;
    }

    const def = getTriggerDef('hound');
    const eye = fighter.getEyePosition();
    const aimDir = fighter.getAimDirection();
    const minCos = Math.cos((def.lockAngleDeg * Math.PI) / 180);

    let bestTarget = null;
    let bestScore = -1;

    for (const other of allFighters) {
      if (!other.alive || other.team === fighter.team) continue;
      const toEnemy = new THREE.Vector3().subVectors(other.getCenterPosition(), eye);
      const dist = toEnemy.length();
      if (dist > def.lockRange || dist < 1.2) continue;
      toEnemy.divideScalar(dist);

      const dot = aimDir.dot(toEnemy);
      if (dot < minCos) continue;
      if (!this.physics.hasLineOfSight(eye, other.getCenterPosition())) continue;

      const score = dot - dist * 0.002;
      if (score > bestScore) {
        bestScore = score;
        bestTarget = other;
      }
    }

    if (bestTarget) {
      if (fighter.lockedTarget !== bestTarget) {
        fighter.lockedTarget = bestTarget;
        fighter.lockProgress = 0.25;
      }
      fighter.lockProgress = Math.min(1, fighter.lockProgress + dt / fighter.derived.lockOnTime);
    } else {
      fighter.lockedTarget = null;
      fighter.lockProgress = 0;
    }
  }

  /**
   * 原作準拠パッシブ連動：レイガスト＋スラスター同時選択時の Shift ステップを自動的にスラスター突進へ強化。
   * スラスター冷却中・エネルギー不足時は false を返し、通常ステップへ安全にフォールバックする。
   */
  tryTriggerLinkedThruster(fighter, moveInput) {
    if (!fighter || !fighter.alive) return false;
    if (fighter.switchLockTimer > 0 || fighter.stepTimer > 0) return false;
    const thrusterHand = fighter.getThrusterLinkedHand();
    if (!thrusterHand) return false;
    const def = getTriggerDef('thruster');
    if (fighter.cooldowns[thrusterHand] > 0) return false;
    if (!fighter.hasEnergy(def.trionCost)) {
      if (fighter.isPlayer && this.events) {
        this.events.emit('banner', { text: `エネルギー不足で通常ステップ（スラスター必要 ${def.trionCost} ENG）` });
      }
      return false;
    }
    this._executeThruster(fighter, thrusterHand, def, moveInput, true);
    return true;
  }

  /**
   * グラスホッパー起動中の Shift 入力ショートカット：即座にグラスホッパー「高速ステップ（水平回避）」を発動。
   */
  tryTriggerGrasshopperStep(fighter, moveInput) {
    if (!fighter || !fighter.alive) return false;
    // 鉛弾拘束（行動不能）中でもグラスホッパーの反発機動は使用可能！
    if (fighter.switchLockTimer > 0 || fighter.stepTimer > 0) return false;
    const ghHand = fighter.getActiveGrasshopperHand ? fighter.getActiveGrasshopperHand() : null;
    if (!ghHand) return false;
    const def = getTriggerDef('grasshopper');
    if (fighter.cooldowns[ghHand] > 0 || fighter.grasshopperCharges <= 0) return false;
    return this._executeGrasshopper(fighter, ghHand, def, moveInput, 'step');
  }

  /**
   * 弧月・スコーピオン・レイガスト(ブレード)の近接斬撃処理。
   * ・弧月＋旋空 連動時：弧月の長押しチャージで片手操作のまま「旋空弧月」が自動発動！
   * ・レイガスト＋スラスター 連動時：レイガスト強斬撃時にスラスター高速踏み込みが自動連動！
   * ・両手スコーピオン時：長押しチャージで「マンティス」発動！
   */
  _handleMelee(fighter, h, def, dt, allFighters, aimAssistEnabled = false, input = null) {
    if (fighter.cooldowns[h.hand] > 0) {
      fighter.charging[h.hand] = false;
      fighter.chargeTime[h.hand] = 0;
      fighter.chargeProgress[h.hand] = 0;
      return;
    }

    const mantisReady = def.id === 'scorpion' && fighter.hasDualScorpionActive();
    const senkuHand = def.id === 'kogetsu' ? fighter.getSenkuLinkedHand() : null;
    const thrusterHand = def.id === 'raygust' ? fighter.getThrusterLinkedHand() : null;

    // スコーピオン（片手）は連続攻撃専用：チャージ・強斬撃なしで押下／押しっぱなし中に即連撃！
    if (def.rapidOnly && !mantisReady) {
      fighter.charging[h.hand] = false;
      fighter.chargeTime[h.hand] = 0;
      fighter.chargeProgress[h.hand] = 0;
      if (h.down) {
        this._executeMeleeSlash(fighter, h.hand, def, false, allFighters, aimAssistEnabled);
      }
      return;
    }

    const requiredCharge = mantisReady ? (def.mantisChargeTime || 0.42) : def.chargeTime;

    if (h.pressed) {
      fighter.charging[h.hand] = true;
      fighter.chargeTime[h.hand] = 0;
    }

    if (fighter.charging[h.hand] && h.down) {
      fighter.chargeTime[h.hand] += dt;
      fighter.chargeProgress[h.hand] = Math.min(1, fighter.chargeTime[h.hand] / requiredCharge);
    }

    if (fighter.charging[h.hand] && (h.released || !h.down)) {
      const isHeavy = fighter.chargeTime[h.hand] >= requiredCharge;
      fighter.charging[h.hand] = false;
      fighter.chargeTime[h.hand] = 0;
      fighter.chargeProgress[h.hand] = 0;

      // 1. 弧月＋旋空 片手連動（長押しチャージで旋空弧月を自動発動）
      if (senkuHand && isHeavy) {
        const senkuDef = getTriggerDef('senku');
        if (fighter.cooldowns[senkuHand] <= 0 && fighter.hasEnergy(senkuDef.trionCost)) {
          this._executeSenku(fighter, senkuHand, senkuDef, allFighters, true);
          return;
        }
        if (fighter.cooldowns[senkuHand] <= 0 && !fighter.hasEnergy(senkuDef.trionCost) && fighter.isPlayer && this.events) {
          this.events.emit('banner', { text: `エネルギー不足で通常強斬撃（旋空必要 ${senkuDef.trionCost} ENG）` });
        }
      }

      // 2. レイガスト＋スラスター 片手連動（ブレード長押し強斬撃でジェット突進踏み込みを自動連動）
      if (thrusterHand && isHeavy) {
        const thDef = getTriggerDef('thruster');
        if (fighter.cooldowns[thrusterHand] <= 0 && fighter.hasEnergy(thDef.trionCost) && fighter.stepTimer <= 0) {
          this._executeThruster(fighter, thrusterHand, thDef, input || { forward: 1, right: 0 }, true, true);
        }
      }

      // 3. 両手スコーピオン マンティス（スコーピオンは強斬撃なし・通常連撃のみ）
      if (mantisReady && isHeavy) {
        this._executeMantisSlash(fighter, h.hand, def, allFighters, aimAssistEnabled);
      } else {
        this._executeMeleeSlash(fighter, h.hand, def, def.rapidOnly ? false : isHeavy, allFighters, aimAssistEnabled);
      }
    }
  }

  /**
   * 両手スコーピオン連結「マンティス」：両手の刃を繋ぎ合わせた9.5mのしなる中距離伸縮刃
   */
  _executeMantisSlash(fighter, hand, def, allFighters, aimAssistEnabled = false) {
    const cost = def.mantisCost || 16;
    if (!fighter.hasEnergy(cost)) {
      if (fighter.isPlayer && this.events) {
        this.events.emit('banner', { text: `エネルギー不足で通常連撃（マンティス必要 ${cost} ENG）` });
      }
      this._executeMeleeSlash(fighter, hand, def, false, allFighters, aimAssistEnabled);
      return;
    }

    fighter.consumeEnergy(cost);
    const trionReachBonus = def.trionReachScaling ? fighter.stats.trion * def.trionReachScaling * 2.0 : 0;
    const trionCdMult = Math.max(0.88, 1 - (fighter.stats.trion - 5) * 0.02);
    const cd = (def.mantisCooldown || 1.85) * trionCdMult;
    fighter.cooldowns.main = Math.max(fighter.cooldowns.main, cd);
    fighter.cooldowns.sub = Math.max(fighter.cooldowns.sub, cd);

    const range = (def.mantisRange || 9.5) + trionReachBonus;
    const arcDeg = def.mantisArcDeg || 108;
    const damage = (def.mantisDamage || 46) * fighter.derived.attackMult * fighter.damageScale;
    const swingSign = hand === 'main' ? 1 : -1;

    fighter.model.triggerSwing('main');
    fighter.model.triggerSwing('sub');
    fighter.model.triggerMantisExtend();

    const origin = fighter.getCenterPosition();
    const aimDir = fighter.getAimDirection();
    const flatFwd = new THREE.Vector3(-Math.sin(fighter.yaw), 0, -Math.cos(fighter.yaw)).normalize();

    // 踏み込み＋しなる鞭演出
    fighter.velocity.x += flatFwd.x * 5.0;
    fighter.velocity.z += flatFwd.z * 5.0;

    this.effects.spawnMantisWhip(origin, fighter.yaw, fighter.pitch, range, arcDeg, swingSign);

    if (fighter.isPlayer && this.events) {
      this.events.emit('sfx', { type: 'slash', isHeavy: true, isSenku: true });
      this.events.emit('banner', { text: 'マンティス発動！両手連結伸縮刃（9.5m）' });
    }

    if (this.pvpCallbacks) {
      this.pvpCallbacks.onAction({
        actorId: fighter.id,
        kind: 'mantis',
        hand,
        origin: [origin.x, origin.y, origin.z],
        yaw: fighter.yaw,
        pitch: fighter.pitch,
        range,
        arcDeg,
        swingSign,
      });
    }

    // 広範囲の敵へ柔軟刃斬撃判定（壁破壊より先に射線判定し、遮蔽物裏への貫通同時ヒットを防止）
    const minCos = Math.cos(((arcDeg * 0.5) * Math.PI) / 180);
    for (const enemy of allFighters) {
      if (!enemy.alive || enemy.team === fighter.team) continue;

      const enemyPos = enemy.getCenterPosition();
      const diff = new THREE.Vector3().subVectors(enemyPos, origin);
      const dist = diff.length();
      if (dist > range + 0.8 || Math.abs(diff.y) > 2.8) continue;

      const flatDiff = new THREE.Vector3(diff.x, 0, diff.z);
      if (flatDiff.lengthSq() > 0.001) {
        flatDiff.normalize();
        if (flatFwd.dot(flatDiff) < minCos) continue;
      }

      if (!this.physics.hasLineOfSight(origin, enemyPos)) continue;

      if (this.pvpCallbacks) {
        this.pvpCallbacks.onHit({
          target: enemy,
          attacker: fighter,
          rawDamage: damage,
          fromPos: origin,
          extraPierce: 0.22,
          shieldDamageBonus: 1.2,
          hitPos: enemyPos,
        });
        this.effects.spawnHitSpark(enemyPos, 0x22ff99, 12);
      } else {
        const res = enemy.applyDamage(damage, fighter, origin, this.effects, this.events, 0.22, 1.2);
        this.effects.spawnHitSpark(enemyPos, res.blocked ? 0x4deeea : 0x22ff99, 12);
        const kb = flatDiff.lengthSq() > 0.001 ? flatDiff : flatFwd;
        enemy.velocity.x += kb.x * 7.5;
        enemy.velocity.z += kb.z * 7.5;
        enemy.velocity.y += 2.6;

        if (fighter.isPlayer && this.events) {
          this.events.emit('playerHit', {
            target: enemy,
            damage: res.applied,
            rawDamage: res.rawApplied ?? res.applied,
            blocked: res.blocked,
            position: enemyPos,
          });
        }
      }
    }

    // 射線上の障害物・エスクードへの斬撃ダメージ（敵の射線判定後に適用）
    const wallHit = this.physics.raycast(origin, aimDir, range);
    if (wallHit && wallHit.solid && wallHit.solid.destructibleHp) {
      const wDmg = damage * 1.45;
      this._damageObstacle(wallHit.solid, wDmg, wallHit.point);
      this.effects.spawnHitSpark(wallHit.point, 0x22ff99, 10);
    }
  }

  _executeMeleeSlash(fighter, hand, def, isHeavy, allFighters, aimAssistEnabled = false) {
    // 両手スコーピオンの無限フルアタック連打は消費2.5ENG＆枯渇時のクールダウン延長で均衡化（片手は0ENG維持）
    let dualScorpionLowEnergy = false;
    if (
      def.id === 'scorpion' &&
      fighter.getActiveTriggerId('main') === 'scorpion' &&
      fighter.getActiveTriggerId('sub') === 'scorpion'
    ) {
      if (fighter.hasEnergy(2.5)) {
        fighter.consumeEnergy(2.5);
      } else {
        dualScorpionLowEnergy = true;
      }
    }

    // スコーピオンのトリオン量依存リーチ・連撃速度微補正（緩やかなカーブに調整）
    const trionReachBonus = def.trionReachScaling ? fighter.stats.trion * def.trionReachScaling : 0;
    const trionCdMult = def.id === 'scorpion' ? Math.max(0.88, 1 - (fighter.stats.trion - 5) * 0.02) : 1.0;

    const range = (isHeavy ? def.heavyRange : def.range) + trionReachBonus;
    const arcDeg = isHeavy ? def.heavyArcDeg : def.arcDeg;
    const baseDmg = isHeavy ? def.heavyDamage : def.damage;
    const damage = baseDmg * fighter.derived.attackMult * fighter.damageScale;

    let swingCd = (isHeavy ? def.heavyCooldown : def.cooldown) * trionCdMult;
    if (dualScorpionLowEnergy) {
      swingCd = Math.max(swingCd, 0.44);
    }
    fighter.cooldowns[hand] = swingCd;
    fighter.comboIndex[hand] = (fighter.comboIndex[hand] + 1) % 3;
    fighter.model.triggerSwing(hand);

    const origin = fighter.getCenterPosition();
    let aimDir = fighter.getAimDirection();
    let flatFwd = new THREE.Vector3(aimDir.x, 0, aimDir.z).normalize();

    // プレイヤー向け近接ソフト追尾（前方付近の敵へ自然に向き直り＆間合いを詰める）
    if (fighter.isPlayer) {
      let homedTarget = null;
      let bestScore = Infinity;

      if (aimAssistEnabled) {
        const searchRange = range + 2.4;
        const minConeCos = Math.cos((42 * Math.PI) / 180);

        for (const enemy of allFighters) {
          if (!enemy.alive || enemy.team === fighter.team) continue;
          const enemyPos = enemy.getCenterPosition();
          const diff = new THREE.Vector3().subVectors(enemyPos, origin);
          const dist = diff.length();
          if (dist > searchRange || Math.abs(diff.y) > 2.4) continue;

          const flatToEnemy = new THREE.Vector3(diff.x, 0, diff.z);
          if (flatToEnemy.lengthSq() > 0.001) {
            flatToEnemy.normalize();
            const dot = flatFwd.dot(flatToEnemy);
            if (dot < minConeCos) continue;
            if (!this.physics.hasLineOfSight(origin, enemyPos)) continue;

            // 正面近く・近い敵を優先
            const score = dist * (1.25 - dot * 0.5);
            if (score < bestScore) {
              bestScore = score;
              homedTarget = enemy;
            }
          }
        }
      }

      if (homedTarget) {
        const toTarget = new THREE.Vector3().subVectors(homedTarget.getCenterPosition(), origin);
        const horizDist = Math.hypot(toTarget.x, toTarget.z);
        if (horizDist > 0.05) {
          // 過度なホーミングを抑えつつ、近距離の当てやすさを適度に補助（58%補間）
          const targetYaw = Math.atan2(-toTarget.x, -toTarget.z);
          let yawDiff = targetYaw - fighter.yaw;
          while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
          while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
          fighter.yaw += yawDiff * 0.58;

          aimDir = fighter.getAimDirection();
          flatFwd = new THREE.Vector3(-Math.sin(fighter.yaw), 0, -Math.cos(fighter.yaw)).normalize();

          const gap = Math.max(0, horizDist - 1.8);
          const lunge = Math.min(isHeavy ? 8.5 : 6.5, gap * 2.6 + 1.8);
          fighter.velocity.x = flatFwd.x * lunge;
          fighter.velocity.z = flatFwd.z * lunge;
        }
      } else {
        const lunge = isHeavy ? 5.2 : 3.2;
        fighter.velocity.x += flatFwd.x * lunge;
        fighter.velocity.z += flatFwd.z * lunge;
      }
    }

    this.effects.spawnSlashArc(origin, fighter.yaw, fighter.pitch, range, arcDeg, def.color, isHeavy);
    if (def.id === 'scorpion') {
      this.effects.spawnHitSpark(origin.clone().addScaledVector(flatFwd, 1.3), 0x22ff99, 7);
    }
    if (fighter.isPlayer && this.events) {
      this.events.emit('sfx', { type: 'slash', isHeavy, isSenku: false });
    }
    if (this.pvpCallbacks) {
      this.pvpCallbacks.onAction({
        actorId: fighter.id,
        kind: 'slash',
        hand,
        triggerId: def.id,
        isHeavy,
        origin: [origin.x, origin.y, origin.z],
        yaw: fighter.yaw,
        pitch: fighter.pitch,
        range,
        arcDeg,
        color: def.color,
      });
    }

    // 範囲内の敵への斬撃判定（壁破壊より先に射線判定し、遮蔽物裏への貫通同時ヒットを防止）
    const minCos = Math.cos(((arcDeg * 0.5) * Math.PI) / 180);
    for (const enemy of allFighters) {
      if (!enemy.alive || enemy.team === fighter.team) continue;

      const enemyPos = enemy.getCenterPosition();
      const diff = new THREE.Vector3().subVectors(enemyPos, origin);
      const dist = diff.length();
      if (dist > range + 0.9 || Math.abs(diff.y) > 2.3) continue;

      const flatDiff = new THREE.Vector3(diff.x, 0, diff.z);
      if (flatDiff.lengthSq() > 0.001) {
        flatDiff.normalize();
        if (flatFwd.dot(flatDiff) < minCos) continue;
      }

      if (!this.physics.hasLineOfSight(origin, enemyPos)) continue;

      if (this.pvpCallbacks) {
        this.pvpCallbacks.onHit({
          target: enemy,
          attacker: fighter,
          rawDamage: damage,
          fromPos: origin,
          extraPierce: 0,
          shieldDamageBonus: 1.0,
          hitPos: enemyPos,
        });
        this.effects.spawnHitSpark(enemyPos, def.color, isHeavy ? 10 : 6);
      } else {
        const res = enemy.applyDamage(damage, fighter, origin, this.effects, this.events);
        this.effects.spawnHitSpark(enemyPos, res.blocked ? 0x4deeea : def.color, isHeavy ? 10 : 6);

        // ヒット時のわずかなノックバック
        const kb = flatDiff.lengthSq() > 0.001 ? flatDiff : flatFwd;
        enemy.velocity.x += kb.x * (isHeavy ? 8.5 : 4.2);
        enemy.velocity.z += kb.z * (isHeavy ? 8.5 : 4.2);

        if (fighter.isPlayer) {
          this.events.emit('playerHit', { target: enemy, damage: res.applied, rawDamage: res.rawApplied ?? res.applied, blocked: res.blocked, position: enemyPos });
        }
      }
    }

    // 前方の障害物への斬撃ダメージ（敵の射線判定後に適用）
    const wallHit = this.physics.raycast(origin, aimDir, range);
    if (wallHit && wallHit.solid && wallHit.solid.destructibleHp) {
      const wDmg = damage * (def.wallDamageMult || 1.35);
      this._damageObstacle(wallHit.solid, wDmg, wallHit.point);
      this.effects.spawnHitSpark(wallHit.point, def.color, 6);
    }
  }

  /**
   * アステロイド・ハウンド・メテオラ・バイパーの射撃処理
   */
  _handleShooter(fighter, h, def, dt, aimTargetPoint) {
    const mode = fighter.getShooterMode(def.id, h.hand);
    // バイパーは3種カーブモードすべてで短押し連射＆長押し斉射の両方を自然に使える
    const isSalvo = !def.curved && mode && mode.id === 'salvo';
    const reloadMult = fighter.derived.reloadMult;

    if (def.curved) {
      // バイパー：チャージで威力・弾数・消費ENG・CDは変えず、弾道の変化具合（curveStrength）だけを調整
      if (fighter.cooldowns[h.hand] > 0) {
        fighter.charging[h.hand] = false;
        fighter.chargeTime[h.hand] = 0;
        fighter.chargeProgress[h.hand] = 0;
        return;
      }
      const maxCharge = 0.65 / reloadMult;
      if (h.pressed) {
        fighter.charging[h.hand] = true;
        fighter.chargeTime[h.hand] = 0;
        fighter.chargeProgress[h.hand] = 0;
      }
      if (fighter.charging[h.hand] && h.down) {
        fighter.chargeTime[h.hand] += dt;
        fighter.chargeProgress[h.hand] = Math.min(1, fighter.chargeTime[h.hand] / maxCharge);
      }
      if (fighter.charging[h.hand] && (h.released || !h.down)) {
        const chargeRatio = fighter.chargeProgress[h.hand];
        // 短押し(0.0): ゆるやかなカーブ(0.30) 〜 フルチャージ(1.0): 大回りの鋭い変化弾(2.20)
        const curveStrength = 0.30 + chargeRatio * 1.90;
        const count = def.fixedCubes || 2;
        fighter.charging[h.hand] = false;
        fighter.chargeTime[h.hand] = 0;
        fighter.chargeProgress[h.hand] = 0;
        if (this._fireCubes(fighter, h.hand, def, count, aimTargetPoint, false, true, curveStrength)) {
          fighter.cooldowns[h.hand] = def.rapidCooldown / reloadMult;
        }
      }
      return;
    }

    if (!isSalvo) {
      // 分割連射（押している間テンポよく単発・2連射）
      fighter.charging[h.hand] = false;
      fighter.chargeTime[h.hand] = 0;
      fighter.chargeProgress[h.hand] = 0;

      if (h.down && fighter.cooldowns[h.hand] <= 0) {
        const count = def.id === 'hound' ? 2 : 1;
        if (this._fireCubes(fighter, h.hand, def, count, aimTargetPoint, false, h.pressed)) {
          fighter.cooldowns[h.hand] = def.rapidCooldown / reloadMult;
        }
      }
      return;
    }

    // 一斉発射モード（押し続けでキューブ生成 → 離すと一斉射出）
    if (fighter.cooldowns[h.hand] > 0) {
      fighter.charging[h.hand] = false;
      fighter.chargeTime[h.hand] = 0;
      fighter.chargeProgress[h.hand] = 0;
      return;
    }

    const maxCharge = 0.52 / reloadMult;
    if (h.pressed) {
      fighter.charging[h.hand] = true;
      fighter.chargeTime[h.hand] = 0;
    }

    if (fighter.charging[h.hand] && h.down) {
      fighter.chargeTime[h.hand] += dt;
      fighter.chargeProgress[h.hand] = Math.min(1, fighter.chargeTime[h.hand] / maxCharge);
    }

    if (fighter.charging[h.hand] && (h.released || !h.down)) {
      const ratio = Math.max(0.35, fighter.chargeProgress[h.hand]);
      const rawCount = def.explosive
        ? Math.max(3, Math.round((3 + Math.floor(fighter.derived.bonusCubes / 2)) * ratio))
        : Math.max(2, Math.round((def.baseCubes + fighter.derived.bonusCubes) * ratio));
      fighter.charging[h.hand] = false;
      fighter.chargeTime[h.hand] = 0;
      fighter.chargeProgress[h.hand] = 0;

      if (this._fireCubes(fighter, h.hand, def, rawCount, aimTargetPoint, true, true)) {
        fighter.cooldowns[h.hand] = def.salvoCooldown / reloadMult;
      }
    }
  }

  /**
   * アイビス：超高威力・高シールド貫通のスナイパー狙撃処理
   */
  _handleSniper(fighter, h, def, allFighters, aimTargetPoint) {
    if (!h.pressed || fighter.cooldowns[h.hand] > 0) return;

    const reloadMult = fighter.derived.reloadMult;
    const leadHand = fighter.getLeadBulletLinkedHand ? fighter.getLeadBulletLinkedHand() : null;
    const isLead = Boolean(leadHand && leadHand !== h.hand);
    const lbDef = isLead ? getTriggerDef('lead_bullet') : null;
    const totalCost = def.trionCost + (isLead ? (lbDef.extraSniperCost || 10) : 0);

    if (!fighter.hasEnergy(totalCost)) {
      if (fighter.isPlayer && this.events) {
        this.events.emit('banner', {
          text: isLead
            ? `エネルギー不足！（鉛弾狙撃必要 ${totalCost} ENG）`
            : `エネルギー不足！（${def.name}必要 ${totalCost} ENG）`,
        });
      }
      return;
    }

    fighter.cooldowns[h.hand] = def.cooldown / reloadMult;
    fighter.consumeEnergy(totalCost);
    if (isLead) fighter.triggerOptionFlash(leadHand, 0.55);
    fighter.notifyRangedFire();
    fighter.model.triggerRecoil(h.hand);

    const sideSign = h.hand === 'main' ? 1 : -1;
    const right = new THREE.Vector3(Math.cos(fighter.yaw), 0, -Math.sin(fighter.yaw));
    const muzzle = fighter.getEyePosition().addScaledVector(right, sideSign * 0.42);

    const dir = aimTargetPoint
      ? new THREE.Vector3().subVectors(aimTargetPoint, muzzle).normalize()
      : fighter.getAimDirection();

    // スコープ未覗き（腰撃ち）は大きくブレるため近距離での取り回しを重くする
    const scoped = fighter.isScoped();
    if (!scoped && def.hipfireSpread) {
      const sp = def.hipfireSpread;
      dir.x += (Math.random() - 0.5) * sp;
      dir.y += (Math.random() - 0.5) * sp;
      dir.z += (Math.random() - 0.5) * sp;
      dir.normalize();
    }

    // 鉛弾連動スナイパーは即着ビームではなく、回避可能な超低速の黒い実体弾（24m/s）として発射！
    if (isLead) {
      const leadSpeed = lbDef.sniperProjectileSpeed || 24;
      const leadLife = 4.6;
      const shotColor = 0x3b2f4a;
      const stacks = lbDef.sniperStacks || 2;
      this.effects.spawnMuzzleFlash(muzzle, shotColor, 1.35);
      this._acquireProjectile({
        owner: fighter,
        triggerId: def.id,
        origin: muzzle.clone(),
        direction: dir.clone(),
        speed: leadSpeed,
        damage: lbDef.chipDamage || 1,
        lifetime: leadLife,
        homing: false,
        target: null,
        turnRate: 0,
        curved: false,
        explosive: false,
        blastRadius: 0,
        selfDamageMult: 0,
        shieldDamageMult: 0,
        wallDamageMult: lbDef.wallDamageMult ?? 0.08,
        isLeadBullet: true,
        leadStacks: stacks,
        color: shotColor,
        pvpCallbacks: this.pvpCallbacks,
      });
      if (this.pvpCallbacks) {
        this.pvpCallbacks.onAction({
          actorId: fighter.id,
          kind: 'shoot',
          hand: h.hand,
          triggerId: def.id,
          baseOrigin: [muzzle.x, muzzle.y, muzzle.z],
          shots: [{ o: [muzzle.x, muzzle.y, muzzle.z], d: [dir.x, dir.y, dir.z] }],
          speed: leadSpeed,
          lifetime: leadLife,
          homing: false,
          targetId: null,
          turnRate: 0,
          curved: false,
          explosive: false,
          blastRadius: 0,
          isLeadBullet: true,
          leadStacks: stacks,
          color: shotColor,
        });
      }
      if (this.events) {
        this.events.emit('sfx', { type: 'shoot', triggerId: def.id });
      }
      return;
    }

    // 地形・破壊可能壁との交差
    const wallHit = this.physics.raycast(muzzle, dir, def.range);
    let maxDist = wallHit ? wallHit.distance : def.range;
    let hitEnemy = null;
    let hitEnemyDist = maxDist;
    let isHeadshot = false;

    for (const enemy of allFighters) {
      if (!enemy.alive || enemy.team === fighter.team) continue;
      const center = enemy.getCenterPosition();
      const toCenter = new THREE.Vector3().subVectors(center, muzzle);
      const proj = toCenter.dot(dir);
      if (proj < 0 || proj > hitEnemyDist) continue;
      const closest = muzzle.clone().addScaledVector(dir, proj);
      const dx = closest.x - enemy.position.x;
      const dz = closest.z - enemy.position.z;
      const r = enemy.shieldActive ? 0.95 : 0.72;
      if (dx * dx + dz * dz <= r * r && closest.y >= enemy.position.y - 0.1 && closest.y <= enemy.position.y + 2.0) {
        hitEnemyDist = proj;
        hitEnemy = enemy;
        // 頭部判定（ワンパンにならない1.35倍ボーナス・シールド非展開時）
        isHeadshot = !enemy.shieldActive && closest.y >= enemy.position.y + 1.48 && dx * dx + dz * dz <= 0.42 * 0.42;
      }
    }

    let damage = def.damage * fighter.derived.attackMult * fighter.damageScale;
    if (hitEnemy && isHeadshot) {
      damage *= def.headshotMult || 1.35;
    }
    // 近距離（10m未満）かつ非スコープ時は取り回し悪化による威力減衰
    if (hitEnemy && !scoped && def.closeRangePenaltyDist && hitEnemyDist < def.closeRangePenaltyDist) {
      damage *= def.closeRangeMult || 0.72;
    }
    let endPoint = muzzle.clone().addScaledVector(dir, maxDist);

    const beamColor = isLead ? 0x6d28d9 : def.color;
    const shieldDmgBonus = def.shieldDamageMult ?? 0.88;
    const pierceBonus = def.shieldPierceBonus ?? 0.24;
    if (hitEnemy) {
      endPoint = muzzle.clone().addScaledVector(dir, hitEnemyDist);
      if (isLead) {
        const stacks = lbDef.sniperStacks || 2;
        if (this.pvpCallbacks) {
          this.pvpCallbacks.onAction({
            actorId: fighter.id,
            kind: 'lead_hit',
            targetId: hitEnemy.id,
            stacks,
            hitPos: [endPoint.x, endPoint.y, endPoint.z],
          });
          if (this.effects.spawnLeadImpact) this.effects.spawnLeadImpact(endPoint);
        } else {
          const res = hitEnemy.applyLeadHit(stacks, fighter, this.effects, this.events);
          if (fighter.isPlayer && this.events) {
            this.events.emit('playerHit', { target: hitEnemy, damage: res.applied, rawDamage: res.rawApplied ?? res.applied, blocked: false, position: endPoint });
          }
        }
      } else if (this.pvpCallbacks) {
        this.pvpCallbacks.onHit({
          target: hitEnemy,
          attacker: fighter,
          rawDamage: damage,
          fromPos: muzzle,
          extraPierce: pierceBonus,
          shieldDamageBonus: shieldDmgBonus,
          hitPos: endPoint,
        });
        this.effects.spawnHitSpark(endPoint, isHeadshot ? 0xffffff : def.color, isHeadshot ? 16 : 12);
        if (isHeadshot && fighter.isPlayer && this.events) {
          this.events.emit('banner', { text: `🎯 HEADSHOT! (x${(def.headshotMult || 1.35).toFixed(2)})` });
        }
      } else {
        const res = hitEnemy.applyDamage(damage, fighter, muzzle, this.effects, this.events, pierceBonus, shieldDmgBonus);
        this.effects.spawnHitSpark(endPoint, res.blocked ? 0x4deeea : isHeadshot ? 0xffffff : def.color, isHeadshot ? 16 : 12);
        if (fighter.isPlayer && this.events) {
          if (isHeadshot && !res.blocked) {
            this.events.emit('banner', { text: `🎯 HEADSHOT! (${res.rawApplied ?? res.applied} DMG)` });
          }
          this.events.emit('playerHit', { target: hitEnemy, damage: res.applied, rawDamage: res.rawApplied ?? res.applied, blocked: res.blocked, position: endPoint });
        }
      }
    } else if (wallHit) {
      endPoint = wallHit.point;
      this.effects.spawnHitSpark(endPoint, beamColor, 8);
      if (wallHit.solid && wallHit.solid.destructibleHp) {
        // レッドバレット連動時は対物ダメージ極小、通常アイビス等は高対物破壊力！
        const wDmg = isLead ? 2 : damage * (def.wallDamageMult || 2.0);
        this._damageObstacle(wallHit.solid, wDmg, endPoint);
      }
    }

    this.effects.spawnMuzzleFlash(muzzle, beamColor, 1.5);
    this.effects.spawnSniperBeam(muzzle, endPoint, beamColor);
    if (this.pvpCallbacks) {
      this.pvpCallbacks.onAction({
        actorId: fighter.id,
        kind: 'sniper',
        hand: h.hand,
        muzzle: [muzzle.x, muzzle.y, muzzle.z],
        endPoint: [endPoint.x, endPoint.y, endPoint.z],
        color: beamColor,
      });
    }
    if (this.events) {
      this.events.emit('sfx', { type: 'shoot', triggerId: 'ibis' });
    }
  }

  /**
   * オプショントリガー処理（バッグワーム / グラスホッパー / 旋空弧月）
   */
  _handleOption(fighter, h, def, input, allFighters) {
    if (!h.pressed) return;

    if (def.id === 'chameleon') {
      if (!fighter.chameleonActive && !fighter.hasEnergy(10)) {
        if (fighter.isPlayer && this.events) {
          this.events.emit('banner', { text: 'エネルギー不足でカメレオンを起動できません！' });
        }
        return;
      }
      fighter.chameleonActive = !fighter.chameleonActive;
      if (fighter.chameleonActive) {
        fighter.shieldActive = false;
        fighter.bagwormActive = false;
      }
      if (fighter.isPlayer && this.events) {
        this.events.emit('banner', {
          text: fighter.chameleonActive
            ? `カメレオン：光学迷彩 起動（目視透明・レーダーには映る / ${def.drainPerSec.toFixed(1)}ENG/s）`
            : 'カメレオン：光学迷彩 解除',
        });
        this.events.emit('sfx', { type: 'modeToggle' });
      }
      return;
    }

    if (def.id === 'escudo') {
      if (fighter.cooldowns[h.hand] > 0) return;
      if (!fighter.hasEnergy(def.trionCost)) {
        if (fighter.isPlayer && this.events) {
          this.events.emit('banner', { text: `エネルギー不足！（エスクード必要 ${def.trionCost} ENG）` });
        }
        return;
      }
      fighter.cooldowns[h.hand] = def.cooldown / fighter.derived.reloadMult;
      fighter.consumeEnergy(def.trionCost);

      const fwd = fighter.getForwardVector();
      const escudoMode = fighter.getEscudoMode(h.hand);
      const spawnPos = fighter.position.clone().addScaledVector(fwd, escudoMode.forwardDist || 2.7);
      this.deployables.spawnEscudoWall(fighter.id, fighter.team, spawnPos, fighter.yaw, def, escudoMode.id);
      if (this.pvpCallbacks) {
        this.pvpCallbacks.onAction({
          actorId: fighter.id,
          kind: 'escudo',
          pos: [spawnPos.x, spawnPos.y, spawnPos.z],
          yaw: fighter.yaw,
          modeId: escudoMode.id,
        });
      }
      if (fighter.isPlayer && this.events) {
        this.events.emit('sfx', { type: 'modeToggle' });
        this.events.emit('banner', { text: `エスクード展開：${escudoMode.label}` });
      }
      return;
    }

    if (def.id === 'spider') {
      if (fighter.cooldowns[h.hand] > 0) return;
      if (!fighter.hasEnergy(def.trionCost)) {
        if (fighter.isPlayer && this.events) {
          this.events.emit('banner', { text: `エネルギー不足！（スパイダー必要 ${def.trionCost} ENG）` });
        }
        return;
      }
      fighter.cooldowns[h.hand] = def.cooldown / fighter.derived.reloadMult;
      fighter.consumeEnergy(def.trionCost);

      const fwd = fighter.getForwardVector();
      const centerPos = fighter.position.clone().addScaledVector(fwd, 2.0);
      this.deployables.spawnSpiderZone(fighter.id, fighter.team, centerPos, def);
      if (this.pvpCallbacks) {
        this.pvpCallbacks.onAction({
          actorId: fighter.id,
          kind: 'spider',
          pos: [centerPos.x, centerPos.y, centerPos.z],
        });
      }
      if (fighter.isPlayer && this.events) {
        this.events.emit('sfx', { type: 'grasshopper' });
        this.events.emit('banner', { text: 'スパイダー：ワイヤー陣展開（敵減速 / 味方加速）' });
      }
      return;
    }

    if (def.id === 'bagworm') {
      if (!fighter.bagwormActive && !fighter.hasEnergy(5)) {
        if (fighter.isPlayer && this.events) {
          this.events.emit('banner', { text: 'エネルギー不足でバッグワームを起動できません！' });
        }
        return;
      }
      fighter.bagwormActive = !fighter.bagwormActive;
      if (fighter.isPlayer) {
        this.events.emit('banner', {
          text: fighter.bagwormActive ? 'バッグワーム：ステルス起動（敵レーダー非表示 / 6.0ENG/s）' : 'バッグワーム：一時解除（敵レーダーに再表示）',
        });
        this.events.emit('sfx', { type: 'modeToggle' });
      }
      return;
    }

    if (def.id === 'lead_bullet') {
      if (fighter.isPlayer && this.events) {
        const linked = Boolean(fighter.getLeadBulletLinkedHand && fighter.getLeadBulletLinkedHand());
        this.events.emit('banner', {
          text: linked
            ? '🔗 レッドバレット連動中！射撃・狙撃でシールド貫通の鉛弾を発射！'
            : 'レッドバレット：もう片方の手で射撃／狙撃トリガーを選ぶとLINKED発動！',
        });
      }
      return;
    }

    if (def.id === 'grasshopper') {
      this._executeGrasshopper(fighter, h.hand, def, input, null);
      return;
    }

    if (def.id === 'thruster') {
      if (fighter.cooldowns[h.hand] > 0) return;
      if (!fighter.hasEnergy(def.trionCost)) {
        if (fighter.isPlayer && this.events) {
          this.events.emit('banner', { text: `エネルギー不足！（スラスター必要 ${def.trionCost} ENG）` });
        }
        return;
      }
      this._executeThruster(fighter, h.hand, def, input, Boolean(fighter.getThrusterLinkedHand()));
      return;
    }

    if (def.id === 'senku') {
      if (fighter.cooldowns[h.hand] > 0) return;
      const otherHand = h.hand === 'main' ? 'sub' : 'main';
      if (fighter.getActiveTriggerId(otherHand) !== 'kogetsu') {
        if (fighter.isPlayer && this.events) {
          this.events.emit('banner', { text: '旋空は反対の手に「弧月」を起動して使用してください（弧月長押しで自動連動）' });
        }
        return;
      }
      if (!fighter.hasEnergy(def.trionCost)) {
        if (fighter.isPlayer && this.events) {
          this.events.emit('banner', { text: `エネルギー不足！（旋空必要 ${def.trionCost} ENG）` });
        }
        return;
      }
      this._executeSenku(fighter, h.hand, def, allFighters, true);
      return;
    }
  }

  /**
   * グラスホッパー実行（高速水平ステップ / 上空立体跳躍の2モード対応・鉛弾拘束中でも発動可能！）
   */
  _executeGrasshopper(fighter, hand, def, input, forceModeId = null) {
    if (fighter.cooldowns[hand] > 0) return false;
    if (fighter.grasshopperCharges <= 0) {
      if (fighter.isPlayer && this.events) {
        this.events.emit('banner', { text: 'グラスホッパー：チャージ回復中！' });
      }
      return false;
    }

    const modeId = forceModeId || fighter.getGrasshopperMode(hand).id;
    const isStep = modeId === 'step';
    const cost = isStep ? (def.stepCost ?? 8) : (def.trionCost ?? 10);
    if (!fighter.hasEnergy(cost)) {
      if (fighter.isPlayer && this.events) {
        this.events.emit('banner', { text: `エネルギー不足！（グラスホッパー必要 ${cost} ENG）` });
      }
      return false;
    }

    fighter.grasshopperCharges = Math.max(0, fighter.grasshopperCharges - 1);
    fighter.cooldowns[hand] = (isStep ? def.cooldown : def.cooldown + 0.1) / fighter.derived.reloadMult;
    fighter.consumeEnergy(cost);

    const fwd = fighter.getForwardVector();
    const right = new THREE.Vector3(Math.cos(fighter.yaw), 0, -Math.sin(fighter.yaw));
    const wish = new THREE.Vector3()
      .addScaledVector(fwd, (input && input.forward) || 0)
      .addScaledVector(right, (input && input.right) || 0);
    if (wish.lengthSq() > 0.01) wish.normalize();
    else wish.copy(fwd);

    const padPos = fighter.position
      .clone()
      .add(new THREE.Vector3(0, isStep ? 0.55 : 0.15, 0))
      .addScaledVector(wish, isStep ? -0.45 : 0);
    this.effects.spawnGrasshopperPad(padPos);

    if (isStep) {
      const speed = Math.max(def.stepSpeed || 23, fighter.derived.stepSpeed * 1.05);
      fighter.activateGrasshopperStep(wish, speed, def.stepDuration || 0.20, def.stepHopUp || 2.8, this.effects);
    } else {
      fighter.velocity.x = wish.x * def.boostForward;
      fighter.velocity.z = wish.z * def.boostForward;
      fighter.velocity.y = def.boostUp;
      fighter.grounded = false;
    }

    if (this.pvpCallbacks) {
      this.pvpCallbacks.onAction({
        actorId: fighter.id,
        kind: 'grasshopper',
        pos: [padPos.x, padPos.y, padPos.z],
      });
      if (isStep) {
        const cp = fighter.getCenterPosition();
        this.pvpCallbacks.onAction({
          actorId: fighter.id,
          kind: 'step',
          pos: [cp.x, cp.y, cp.z],
        });
      }
    }

    if (fighter.isPlayer && this.events) {
      this.events.emit('sfx', { type: isStep ? 'step' : 'grasshopper' });
    }
    return true;
  }

  /**
   * スラスター実行（レイガスト片手連動 Shift / 強斬撃踏み込み / 直接押下 共通）
   */
  _executeThruster(fighter, optionHand, def, moveInput, isLinked = false, forwardOnly = false) {
    fighter.cooldowns[optionHand] = def.cooldown / fighter.derived.reloadMult;
    fighter.consumeEnergy(def.trionCost);
    fighter.triggerOptionFlash(optionHand, 0.58);

    const fwd = fighter.getForwardVector();
    const right = new THREE.Vector3(Math.cos(fighter.yaw), 0, -Math.sin(fighter.yaw));
    const wish = new THREE.Vector3();
    if (forwardOnly) {
      wish.copy(fwd);
    } else {
      wish
        .addScaledVector(fwd, (moveInput && moveInput.forward) || 0)
        .addScaledVector(right, (moveInput && moveInput.right) || 0);
      if (wish.lengthSq() > 0.01) wish.normalize();
      else wish.copy(fwd);
    }

    const speed = Math.max(def.boostSpeed || 28, fighter.derived.stepSpeed * 1.25);
    const dur = forwardOnly ? (def.boostDuration || 0.30) * 0.78 : (def.boostDuration || 0.30);
    fighter.activateThruster(wish, speed, dur, this.effects, def.recoveryLock || 0.20);

    if (this.pvpCallbacks) {
      const cp = fighter.getCenterPosition();
      this.pvpCallbacks.onAction({
        actorId: fighter.id,
        kind: 'thruster',
        pos: [cp.x, cp.y, cp.z],
        dir: [wish.x, wish.y, wish.z],
        duration: dur,
      });
    }

    if (this.events) {
      this.events.emit('sfx', { type: 'step' });
      if (fighter.isPlayer) {
        const label = forwardOnly
          ? '🔗 レイガスト連動：スラスター踏み込み強斬撃！'
          : isLinked
            ? '🔗 レイガスト連動：スラスター高速突進！'
            : 'スラスター：ジェット突進アタック！';
        this.events.emit('banner', { text: label });
      }
    }
  }

  /**
   * 旋空実行（弧月長押し片手連動 / 直接押下 共通）
   */
  _executeSenku(fighter, optionHand, def, allFighters, triggeredByLink = false) {
    const otherHand = optionHand === 'main' ? 'sub' : 'main';
    const hasKogetsu = fighter.getActiveTriggerId(otherHand) === 'kogetsu';
    const baseCd = hasKogetsu ? Math.max(2.0, def.cooldown - 0.6) : def.cooldown;
    fighter.cooldowns[optionHand] = baseCd / fighter.derived.reloadMult;
    if (hasKogetsu) {
      fighter.cooldowns[otherHand] = Math.max(fighter.cooldowns[otherHand], 0.55);
    }
    fighter.consumeEnergy(def.trionCost);
    fighter.triggerOptionFlash(optionHand, 0.58);
    fighter.model.triggerSwing(hasKogetsu ? otherHand : optionHand);
    if (hasKogetsu) fighter.model.triggerSenkuExtend();

    const origin = fighter.getCenterPosition();
    const aimDir = fighter.getAimDirection();
    const flatFwd = new THREE.Vector3(aimDir.x, 0, aimDir.z).normalize();
    const damage = def.damage * fighter.derived.attackMult * fighter.damageScale;

    this.effects.spawnSenkuSlash(origin, fighter.yaw, fighter.pitch, def.range, def.arcDeg);
    if (this.pvpCallbacks) {
      this.pvpCallbacks.onAction({
        actorId: fighter.id,
        kind: 'senku',
        hand: hasKogetsu ? otherHand : optionHand,
        origin: [origin.x, origin.y, origin.z],
        yaw: fighter.yaw,
        pitch: fighter.pitch,
        range: def.range,
        arcDeg: def.arcDeg,
      });
    }
    if (this.events) {
      this.events.emit('sfx', { type: 'slash', isHeavy: true, isSenku: true });
      if (fighter.isPlayer) {
        this.events.emit('banner', {
          text: triggeredByLink || hasKogetsu ? '🔗 旋空弧月 — LINKED SENKU SLASH!' : '旋空 — SENKU SLASH!',
        });
      }
    }

    // 1. まず敵への射線判定＆ダメージ処理を行う（障害物破壊より先に判定し、壁・エスクード裏への1撃貫通キルを防止）
    const minCos = Math.cos(((def.arcDeg * 0.5) * Math.PI) / 180);
    for (const enemy of allFighters) {
      if (!enemy.alive || enemy.team === fighter.team) continue;
      const enemyPos = enemy.getCenterPosition();
      const diff = new THREE.Vector3().subVectors(enemyPos, origin);
      const dist = diff.length();
      if (dist > def.range + 0.8 || Math.abs(diff.y) > 3.2) continue;

      const flatDiff = new THREE.Vector3(diff.x, 0, diff.z);
      if (flatDiff.lengthSq() > 0.001) {
        flatDiff.normalize();
        if (flatFwd.dot(flatDiff) < minCos) continue;
      }
      if (!this.physics.hasLineOfSight(origin, enemyPos)) continue;

      if (this.pvpCallbacks) {
        this.pvpCallbacks.onHit({
          target: enemy,
          attacker: fighter,
          rawDamage: damage,
          fromPos: origin,
          extraPierce: 0.22,
          shieldDamageBonus: 1.0,
          hitPos: enemyPos,
        });
        this.effects.spawnHitSpark(enemyPos, def.color, 14);
      } else {
        const res = enemy.applyDamage(damage, fighter, origin, this.effects, this.events, 0.22);
        this.effects.spawnHitSpark(enemyPos, res.blocked ? 0x4deeea : def.color, 14);
        const kb = flatDiff.lengthSq() > 0.001 ? flatDiff : flatFwd;
        enemy.velocity.x += kb.x * 11;
        enemy.velocity.z += kb.z * 11;

        if (fighter.isPlayer && this.events) {
          this.events.emit('playerHit', { target: enemy, damage: res.applied, rawDamage: res.rawApplied ?? res.applied, blocked: res.blocked, position: enemyPos });
        }
      }
    }

    // 2. 続いて旋空弧月の広範囲一閃：斬撃扇形内の全障害物へ高い対物ダメージを与えて薙ぎ払う
    const senkuWallDmg = damage * (def.wallDamageMult || 2.5);
    const senkuMinCos = Math.cos(((def.arcDeg * 0.55) * Math.PI) / 180);
    const hitSolids = new Set();
    const directWallHit = this.physics.raycast(origin, aimDir, def.range);
    if (directWallHit && directWallHit.solid && directWallHit.solid.destructibleHp) {
      hitSolids.add(directWallHit.solid);
      this._damageObstacle(directWallHit.solid, senkuWallDmg, directWallHit.point);
    }
    for (let i = 0; i < this.physics.solids.length; i++) {
      const solid = this.physics.solids[i];
      if (!solid || solid.destroyed || !solid.destructibleHp || hitSolids.has(solid)) continue;
      const cx = Math.max(solid.minX, Math.min(origin.x, solid.maxX));
      const cy = Math.max(solid.minY, Math.min(origin.y, solid.maxY));
      const cz = Math.max(solid.minZ, Math.min(origin.z, solid.maxZ));
      const dx = cx - origin.x;
      const dy = cy - origin.y;
      const dz = cz - origin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > def.range || Math.abs(dy) > 3.6) continue;
      const hLen = Math.hypot(dx, dz);
      if (hLen > 0.05) {
        const dot = (dx / hLen) * flatFwd.x + (dz / hLen) * flatFwd.z;
        if (dot < senkuMinCos) continue;
      }
      hitSolids.add(solid);
      this._damageObstacle(solid, senkuWallDmg, new THREE.Vector3(cx, cy, cz));
    }
  }

  _fireCubes(fighter, hand, def, count, aimTargetPoint, isSalvo, notifyLowEnergy = false, curveStrength = 1.0) {
    // 射撃コストはトリガーエネルギーから消費（レッドバレット連動時は追加消費＋弾速低下＋シールド貫通重り付着）
    const leadHand = fighter.getLeadBulletLinkedHand ? fighter.getLeadBulletLinkedHand() : null;
    const isLead = Boolean(leadHand && leadHand !== hand);
    const lbDef = isLead ? getTriggerDef('lead_bullet') : null;
    const baseCost = def.curved
      ? (def.rapidCost ?? def.trionCost)
      : (isSalvo ? (def.salvoCost ?? def.trionCost) : (def.rapidCost ?? def.trionCost));
    const cost = baseCost + (isLead ? (lbDef.extraShooterCost || 5) : 0);
    if (!fighter.hasEnergy(cost)) {
      if (notifyLowEnergy && fighter.isPlayer && this.events) {
        this.events.emit('banner', {
          text: isLead ? `エネルギー不足！（鉛弾連動必要 ${cost} ENG）` : `エネルギー不足！（必要 ${cost} ENG）`,
        });
      }
      return false;
    }
    fighter.consumeEnergy(cost);
    if (isLead) fighter.triggerOptionFlash(leadHand, 0.45);
    fighter.notifyRangedFire();

    const sideSign = hand === 'main' ? 1 : -1;
    const right = new THREE.Vector3(Math.cos(fighter.yaw), 0, -Math.sin(fighter.yaw));
    const baseOrigin = fighter.getEyePosition().addScaledVector(right, sideSign * 0.55);

    let baseDir;
    if (aimTargetPoint) {
      baseDir = new THREE.Vector3().subVectors(aimTargetPoint, baseOrigin).normalize();
    } else {
      baseDir = fighter.getAimDirection();
    }

    const homingTarget =
      def.homing && fighter.lockedTarget && fighter.lockProgress >= 0.45
        ? fighter.lockedTarget
        : null;

    const spread = fighter.derived.spreadRad * (isSalvo ? 1.55 : 0.85);
    const dmgPerCube = def.curved
      ? def.damagePerCube * fighter.derived.attackMult * fighter.damageScale
      : def.damagePerCube *
        fighter.derived.attackMult *
        fighter.damageScale *
        (def.explosive && isSalvo ? 0.65 : isSalvo ? 0.92 : 1.08);

    const projSpeed = def.projectileSpeed * (isLead ? (lbDef.speedMult || 0.38) : 1.0);
    const projLife = def.projectileLifetime * (isLead ? 1.55 : 1.0);
    const homingTurn = fighter.derived.homingTurnRate * (isLead && def.homing ? (lbDef.homingTurnMult || 0.45) : 1.0);
    const shotColor = isLead ? 0x3b2f4a : def.color;
    const finalDmg = isLead ? (lbDef.chipDamage || 1) : dmgPerCube;

    if (fighter.isPlayer && this.events) {
      this.events.emit('sfx', { type: 'shoot', triggerId: def.id });
    }
    this.effects.spawnMuzzleFlash(baseOrigin, shotColor, def.explosive ? 1.35 : 0.95);
    fighter.model.triggerRecoil(hand);

    const netShots = this.pvpCallbacks ? [] : null;

    for (let i = 0; i < count; i++) {
      // キューブ生成位置を少し散らして「浮遊キューブ群から放たれる」演出
      const angle = (i / Math.max(1, count)) * Math.PI * 2;
      const offsetR = count > 1 ? 0.28 : 0;
      const spawnPos = baseOrigin.clone();
      spawnPos.x += Math.cos(angle) * offsetR * right.x;
      spawnPos.z += Math.cos(angle) * offsetR * right.z;
      spawnPos.y += Math.sin(angle) * offsetR;

      const dir = baseDir.clone();
      // ハウンド斉射・メテオラ拡散は少し外側に広げる
      const spreadScale = (def.homing || def.explosive) && isSalvo ? 0.16 : spread;
      dir.x += (Math.random() - 0.5) * spreadScale;
      dir.y += (Math.random() - 0.5) * spreadScale + (def.homing && isSalvo ? 0.08 : 0);
      dir.z += (Math.random() - 0.5) * spreadScale;
      dir.normalize();

      if (netShots) {
        netShots.push({
          o: [spawnPos.x, spawnPos.y, spawnPos.z],
          d: [dir.x, dir.y, dir.z],
        });
      }

      const viperMode = def.curved ? fighter.getShooterMode('viper', hand) : null;
      const curvePattern = viperMode ? viperMode.id : 'curve_right';
      const curveTarget = def.curved
        ? (aimTargetPoint ? aimTargetPoint.clone() : baseOrigin.clone().addScaledVector(baseDir, 28))
        : null;

      this._acquireProjectile({
        owner: fighter,
        triggerId: def.id,
        origin: spawnPos,
        direction: dir,
        speed: projSpeed,
        damage: finalDmg,
        lifetime: projLife,
        homing: def.homing,
        target: homingTarget,
        turnRate: homingTurn,
        curved: def.curved,
        curvePattern,
        curveStrength,
        curveTargetPos: curveTarget,
        explosive: def.explosive,
        blastRadius: def.blastRadius,
        selfDamageMult: def.selfDamageMult || 0,
        shieldDamageMult: def.shieldDamageMult || 1.0,
        wallDamageMult: isLead ? (lbDef.wallDamageMult ?? 0.08) : (def.wallDamageMult ?? 1.15),
        isLeadBullet: isLead,
        leadStacks: isLead ? (lbDef.shooterStacks || 1) : 0,
        color: shotColor,
        pvpCallbacks: this.pvpCallbacks,
      });
    }

    if (this.pvpCallbacks && netShots.length > 0) {
      const viperMode = def.curved ? fighter.getShooterMode('viper', hand) : null;
      const ct = def.curved
        ? (aimTargetPoint ? [aimTargetPoint.x, aimTargetPoint.y, aimTargetPoint.z] : null)
        : null;
      this.pvpCallbacks.onAction({
        actorId: fighter.id,
        kind: 'shoot',
        hand,
        triggerId: def.id,
        baseOrigin: [baseOrigin.x, baseOrigin.y, baseOrigin.z],
        shots: netShots,
        speed: projSpeed,
        lifetime: projLife,
        homing: def.homing,
        targetId: homingTarget ? homingTarget.id : null,
        turnRate: homingTurn,
        curved: Boolean(def.curved),
        curvePattern: viperMode ? viperMode.id : 'curve_right',
        curveStrength: def.curved ? Math.round(curveStrength * 100) / 100 : 1,
        curveTargetPos: ct,
        explosive: def.explosive,
        blastRadius: def.blastRadius,
        isLeadBullet: isLead,
        leadStacks: isLead ? (lbDef.shooterStacks || 1) : 0,
        color: shotColor,
      });
    }
    return true;
  }

  /**
   * 設置型トリガー（エスクード・スパイダー）とスラスター突進の毎フレーム更新。
   */
  updateDeployables(dt, fighters) {
    for (const f of fighters) {
      f.wireSpeedMult = 1.0;
      // スラスター突進中の体当たり攻撃・壁破壊判定
      if (f.alive && f.thrusterActive && !f.isRemote) {
        this._updateThrusterAttack(f, fighters);
      }
    }
    this.deployables.update(dt, fighters);
  }

  /**
   * スラスタージェット突進中の敵体当たり＆破壊可能壁（エスクード含む）粉砕判定
   */
  _updateThrusterAttack(fighter, fighters) {
    const def = getTriggerDef('thruster');
    const origin = fighter.getCenterPosition();
    const rushDir = fighter.stepDir.lengthSq() > 0.01 ? fighter.stepDir : fighter.getForwardVector();
    const hitRadius = def.hitRadius || 1.65;
    const damage = (def.damage || 38) * fighter.derived.attackMult * fighter.damageScale;

    // 1. 進路上の障害物・エスクードを体当たりで粉砕！
    const wallHit = this.physics.raycast(origin, rushDir, 2.2);
    if (wallHit && wallHit.solid && wallHit.solid.destructibleHp) {
      const sIdx = this.physics.solids.indexOf(wallHit.solid);
      const wallKey = `wall_${sIdx}`;
      if (!fighter._thrusterHitIds.has(wallKey)) {
        fighter._thrusterHitIds.add(wallKey);
        const wDmg = def.wallDamage || 90;
        this._damageObstacle(wallHit.solid, wDmg, wallHit.point);
        this.effects.spawnHitSpark(wallHit.point, def.color, 10);
      }
    }

    // 2. 突進進路上の敵キャラクターへ体当たりダメージ＆大吹き飛ばし
    for (const enemy of fighters) {
      if (!enemy.alive || enemy.team === fighter.team) continue;
      if (fighter._thrusterHitIds.has(enemy.id)) continue;
      const enemyPos = enemy.getCenterPosition();
      const diff = new THREE.Vector3().subVectors(enemyPos, origin);
      const horizDist = Math.hypot(diff.x, diff.z);
      if (horizDist > hitRadius || Math.abs(diff.y) > 2.1) continue;

      fighter._thrusterHitIds.add(enemy.id);
      if (this.pvpCallbacks) {
        this.pvpCallbacks.onHit({
          target: enemy,
          attacker: fighter,
          rawDamage: damage,
          fromPos: origin,
          extraPierce: 0.10,
          shieldDamageBonus: def.shieldDamageMult || 1.35,
          hitPos: enemyPos,
        });
        this.effects.spawnHitSpark(enemyPos, def.color, 12);
      } else {
        const res = enemy.applyDamage(
          damage,
          fighter,
          origin,
          this.effects,
          this.events,
          0.10,
          def.shieldDamageMult || 1.35
        );
        this.effects.spawnHitSpark(enemyPos, res.blocked ? 0x4deeea : def.color, 12);
        const kb = rushDir.clone();
        kb.y = 0;
        if (kb.lengthSq() > 0.001) kb.normalize();
        enemy.velocity.x += kb.x * 13.0;
        enemy.velocity.z += kb.z * 13.0;
        enemy.velocity.y += 4.2;

        if (fighter.isPlayer && this.events) {
          this.events.emit('playerHit', {
            target: enemy,
            damage: res.applied,
            blocked: res.blocked,
            position: enemyPos,
          });
          this.events.emit('sfx', { type: 'slash', isHeavy: true, isSenku: false });
        }
      }
    }
  }

  _damageObstacle(solid, damage, hitPoint = null) {
    if (!solid || solid.destroyed || !solid.destructibleHp || damage <= 0) return false;
    const sIdx = this.physics.solids.indexOf(solid);
    const collapsed = this.physics.damageSolid(solid, damage, this.scene, this.effects, hitPoint);
    if (this.events) {
      this.events.emit('obstacleHit', { damage: Math.round(damage), collapsed });
      if (collapsed) this.events.emit('sfx', { type: 'shieldBreak' });
    }
    if (this.pvpCallbacks && sIdx >= 0) {
      this.pvpCallbacks.onWallDamage(sIdx, damage, solid);
    }
    return collapsed;
  }

  /**
   * オンラインPvP用：他プレイヤー・リモートAIの攻撃・スキルエフェクトをローカル画面へ再現する。
   */
  replayRemoteAction(action, fighters) {
    replayRemoteTriggerAction(action, fighters, {
      scene: this.scene,
      physics: this.physics,
      effects: this.effects,
      events: this.events,
      deployables: this.deployables,
      spawnProjectile: (opts) => this._acquireProjectile(opts),
    });
  }

  updateProjectiles(dt, fighters) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.update(dt, this.physics, fighters, this.scene, this.effects, this.events);
      if (!p.alive) {
        this._releaseProjectile(p);
        this.projectiles.splice(i, 1);
      }
    }
  }
}
