import * as THREE from 'three';
import { PHYSICS } from '../config/constants.js';
import { TRIGGER_CATEGORIES, getTriggerDef } from '../config/triggers.js';

/**
 * 装備トリガー構成に応じたAIプリセット（1v1 / 3v3で使用）。
 * 全機20ptステータス配分ルールに準拠。
 */
export const AI_ARCHETYPES = {
  attacker: {
    role: 'attacker',
    label: 'アタッカー型',
    stats: { trion: 4, attack: 7, mobility: 6, technique: 3 },
    loadout: {
      main: ['kogetsu', 'scorpion', 'shield', 'none'],
      sub:  ['senku', 'scorpion', 'shield', 'bagworm'],
    },
  },
  shooter: {
    role: 'shooter',
    label: 'シューター型',
    stats: { trion: 7, attack: 5, mobility: 3, technique: 5 },
    loadout: {
      main: ['asteroid', 'viper', 'shield', 'none'],
      sub:  ['hound', 'shield', 'bagworm', 'asteroid'],
    },
  },
  allrounder: {
    role: 'allrounder',
    label: 'オールラウンダー型',
    stats: { trion: 5, attack: 5, mobility: 5, technique: 5 },
    loadout: {
      main: ['kogetsu', 'asteroid', 'shield', 'none'],
      sub:  ['lead_bullet', 'shield', 'hound', 'bagworm'],
    },
  },
  sniper: {
    role: 'sniper',
    label: 'スナイパー型',
    stats: { trion: 5, attack: 7, mobility: 4, technique: 4 },
    loadout: {
      main: ['ibis', 'egret', 'asteroid', 'shield'],
      sub:  ['bagworm', 'shield', 'grasshopper', 'none'],
    },
  },
  raygust: {
    role: 'raygust',
    label: 'レイガスト突撃型',
    stats: { trion: 7, attack: 5, mobility: 4, technique: 4 },
    loadout: {
      main: ['raygust', 'asteroid', 'shield', 'none'],
      sub:  ['thruster', 'shield', 'bagworm', 'none'],
    },
  },
};

/**
 * 任意に組まれたカスタムCPU編成（MAIN4+SUB4）から最適なAI戦型ロールを自動推定する。
 */
export function inferAiRoleFromLoadout(loadout) {
  const all = [...(loadout?.main || []), ...(loadout?.sub || [])].filter((id) => id && id !== 'none');
  const hasSniper = all.some((id) => getTriggerDef(id).category === TRIGGER_CATEGORIES.SNIPER);
  const hasMelee = all.some((id) => getTriggerDef(id).category === TRIGGER_CATEGORIES.MELEE);
  const hasShooter = all.some((id) => getTriggerDef(id).category === TRIGGER_CATEGORIES.SHOOTER);
  const hasRaygust = all.includes('raygust');
  const hasThruster = all.includes('thruster');

  if (hasRaygust && hasThruster && !hasSniper) return 'raygust';
  if (hasSniper && !hasMelee && !hasRaygust) return 'sniper';
  if ((hasMelee || hasRaygust) && !hasShooter && !hasSniper) return hasRaygust && !hasMelee ? 'raygust' : 'attacker';
  if (hasShooter && !hasMelee && !hasRaygust && !hasSniper) return 'shooter';
  return 'allrounder';
}

export function getAiStatsForRole(role) {
  return AI_ARCHETYPES[role]?.stats || AI_ARCHETYPES.allrounder.stats;
}

/**
 * 装備しているトリガーに応じた戦術行動を行うAIコントローラ。
 * - アタッカー型：遮蔽やステップで距離を詰め、シールドで弾を受けつつ近接斬撃
 * - シューター型：中遠距離を保ちつつ横移動・アステロイド/ハウンド弾幕・集中シールド
 * - バッグワーム中の敵は視界外ではレーダー捕捉できない（公平な索敵ロジック）
 */
export class AIController {
  constructor(fighter, role = 'allrounder', difficulty = null) {
    this.fighter = fighter;
    this.role = role;
    this.difficulty = difficulty || {
      aimJitter: 0.72,
      attackInterval: 0.58,
      turnSpeed: 6.8,
      useFullAttack: true,
    };

    this.strafeSign = Math.random() < 0.5 ? 1 : -1;
    this.strafeTimer = 1.2 + Math.random() * 1.4;
    this.thinkTimer = 0;
    this.target = null;
    this.lastKnownPos = null;

    this.prevMainDown = false;
    this.prevSubDown = false;
    this.chargeHoldTimer = { main: 0, sub: 0 };
    this.attackPauseTimer = { main: 0.4 + Math.random() * 0.5, sub: 0.6 + Math.random() * 0.6 };
    this.aimError = new THREE.Vector3();
    this.aimErrorTimer = 0;
    this.shieldHoldTimer = 0;
    this.patrolPoint = new THREE.Vector3(
      (Math.random() - 0.5) * 24,
      0,
      (Math.random() - 0.5) * 24
    );
  }

  _findSlot(hand, predicate) {
    const slots = this.fighter.loadout[hand];
    for (let i = 0; i < slots.length; i++) {
      const def = getTriggerDef(slots[i]);
      if (predicate(def)) return i;
    }
    return -1;
  }

  update(dt, allFighters, physics) {
    const f = this.fighter;
    if (!f.alive) {
      return {
        move: { forward: 0, right: 0, jump: false, step: false },
        trigger: {},
        aimPoint: null,
      };
    }

    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeSign *= -1;
      this.strafeTimer = 1.1 + Math.random() * 1.8;
    }

    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = 0.28 + Math.random() * 0.16;
      this._selectTarget(allFighters, physics);
    }

    const move = { forward: 0, right: 0, jump: false, step: false };
    const trigger = {
      mainDown: false,
      subDown: false,
      mainJustPressed: false,
      mainJustReleased: false,
      subJustPressed: false,
      subJustReleased: false,
      pendingMainSlot: null,
      pendingSubSlot: null,
      pendingSubDelta: 0,
      modeTogglePressed: false,
    };

    let aimPoint = null;

    if (this.target && this.target.alive) {
      const eye = f.getEyePosition();
      const targetCenter = this.target.getCenterPosition();
      const toTarget = new THREE.Vector3().subVectors(targetCenter, eye);
      const dist = toTarget.length();
      const hasLOS = physics.hasLineOfSight(eye, targetCenter);

      if (hasLOS) {
        this.lastKnownPos = targetCenter.clone();
      }

      // 難易度に応じた人間らしいエイム誤差を更新（バッグワーム・カメレオン中の敵は捕捉精度が低下）
      this.aimErrorTimer -= dt;
      if (this.aimErrorTimer <= 0) {
        this.aimErrorTimer = 0.45 + Math.random() * 0.35;
        let j = this.difficulty.aimJitter;
        if (this.target.bagwormActive) j *= 1.3;
        if (this.target.chameleonActive) j *= 1.45;
        this.aimError.set(
          (Math.random() - 0.5) * 2 * j,
          (Math.random() - 0.5) * j * 0.7,
          (Math.random() - 0.5) * 2 * j
        );
      }

      // ターゲット方向へ滑らかに旋回
      const desiredYaw = Math.atan2(-toTarget.x, -toTarget.z);
      const desiredPitch = Math.max(-0.65, Math.min(0.65, Math.asin(Math.max(-1, Math.min(1, toTarget.y / Math.max(0.1, dist))))));
      f.yaw = this._lerpAngle(f.yaw, desiredYaw, Math.min(1, dt * this.difficulty.turnSpeed));
      f.pitch += (desiredPitch - f.pitch) * Math.min(1, dt * this.difficulty.turnSpeed);
      aimPoint = targetCenter.clone().add(this.aimError);

      // 役割別の距離取り・トリガー選択・攻撃・シールド判断
      this._decideCombat(dt, dist, hasLOS, move, trigger, physics);
    } else {
      // 敵未発見時：バッグワームがあれば起動して中央付近を索敵移動
      const bagSub = this._findSlot('sub', (d) => d.id === 'bagworm');
      if (bagSub >= 0 && f.activeSubSlot !== bagSub) {
        trigger.pendingSubSlot = bagSub;
      }

      const toPatrol = new THREE.Vector3().subVectors(this.patrolPoint, f.position);
      toPatrol.y = 0;
      const roamSpan = Math.max(36, (physics.halfSize || 50) * 1.45);
      if (toPatrol.length() < 4.0) {
        this.patrolPoint.set((Math.random() - 0.5) * roamSpan, 0, (Math.random() - 0.5) * roamSpan);
      } else {
        const desiredYaw = Math.atan2(-toPatrol.x, -toPatrol.z);
        f.yaw = this._lerpAngle(f.yaw, desiredYaw, Math.min(1, dt * 5));
        f.pitch *= 0.9;
        move.forward = 0.85;
      }
    }

    // 壁回避（正面の障害物を検知したら横移動＋ジャンプ）
    const fwd = f.getForwardVector();
    const probe = physics.raycast(f.getCenterPosition(), fwd, 2.2);
    if (probe && !probe.solid.isFloor && move.forward > 0.1) {
      move.right = this.strafeSign;
      if (f.grounded && Math.random() < 0.08) move.jump = true;
    }

    // エッジ判定生成（pressed / released）
    trigger.mainJustPressed = trigger.mainDown && !this.prevMainDown;
    trigger.mainJustReleased = !trigger.mainDown && this.prevMainDown;
    trigger.subJustPressed = trigger.subDown && !this.prevSubDown;
    trigger.subJustReleased = !trigger.subDown && this.prevSubDown;

    this.prevMainDown = trigger.mainDown;
    this.prevSubDown = trigger.subDown;

    return { move, trigger, aimPoint };
  }

  _selectTarget(allFighters, physics) {
    const f = this.fighter;
    const eye = f.getEyePosition();
    const fwd = f.getForwardVector();

    let best = null;
    let bestScore = Infinity;

    for (const other of allFighters) {
      if (!other.alive || other.team === f.team) continue;

      const dist = f.position.distanceTo(other.position);
      const hasLOS = physics.hasLineOfSight(eye, other.getCenterPosition());

      // 原作準拠レーダー索敵：バッグワーム起動中の敵のみレーダーから消え、視界外では見失いやすい
      if (other.bagwormActive) {
        const dir = new THREE.Vector3().subVectors(other.position, f.position).normalize();
        const inFront = fwd.dot(dir) > 0.3;
        if (!hasLOS || (!inFront && dist > 8.5)) continue;
      }
      // バッグワーム非起動の敵は距離・遮蔽・カメレオンに関係なくレーダーで大まかな位置を把握可能
      const score = dist + (hasLOS ? 0 : 12) + (other.chameleonActive ? 10 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = other;
      }
    }

    this.target = best;
  }

  _decideCombat(dt, dist, hasLOS, move, trigger) {
    const f = this.fighter;
    const mainMelee = this._findSlot('main', (d) => d.category === TRIGGER_CATEGORIES.MELEE || d.category === TRIGGER_CATEGORIES.HYBRID);
    const mainShooter = this._findSlot('main', (d) => d.category === TRIGGER_CATEGORIES.SHOOTER);
    const mainSniper = this._findSlot('main', (d) => d.category === TRIGGER_CATEGORIES.SNIPER);
    const subMelee = this._findSlot('sub', (d) => d.category === TRIGGER_CATEGORIES.MELEE || d.category === TRIGGER_CATEGORIES.HYBRID);
    const subShooter = this._findSlot('sub', (d) => d.category === TRIGGER_CATEGORIES.SHOOTER);
    const subSniper = this._findSlot('sub', (d) => d.category === TRIGGER_CATEGORIES.SNIPER);
    const subShield = this._findSlot('sub', (d) => d.category === TRIGGER_CATEGORIES.DEFENSE);
    const mainShield = this._findSlot('main', (d) => d.category === TRIGGER_CATEGORIES.DEFENSE);
    const subBagworm = this._findSlot('sub', (d) => d.id === 'bagworm');
    const mainBagworm = this._findSlot('main', (d) => d.id === 'bagworm');
    const subLeadBullet = this._findSlot('sub', (d) => d.id === 'lead_bullet');
    const mainLeadBullet = this._findSlot('main', (d) => d.id === 'lead_bullet');
    const subSenku = this._findSlot('sub', (d) => d.id === 'senku');
    const mainKogetsu = this._findSlot('main', (d) => d.id === 'kogetsu');
    const subEscudo = this._findSlot('sub', (d) => d.id === 'escudo');
    const mainEscudo = this._findSlot('main', (d) => d.id === 'escudo');
    const subSpider = this._findSlot('sub', (d) => d.id === 'spider');
    const mainSpider = this._findSlot('main', (d) => d.id === 'spider');
    const subChameleon = this._findSlot('sub', (d) => d.id === 'chameleon');
    const mainChameleon = this._findSlot('main', (d) => d.id === 'chameleon');
    const subGrasshopper = this._findSlot('sub', (d) => d.id === 'grasshopper');
    const mainGrasshopper = this._findSlot('main', (d) => d.id === 'grasshopper');
    const targetBound = Boolean(this.target && this.target.leadStacks >= 2);
    const targetShielding = Boolean(this.target && this.target.shieldActive);

    // シールド防御トリガー判断（CPUレベルに応じて反応・ガード頻度が変化）
    const shieldRate = this.difficulty.shieldRate ?? 0.016;
    const stepRate = this.difficulty.stepRate ?? 0.024;
    if (this.shieldHoldTimer > 0) {
      this.shieldHoldTimer -= dt;
    } else if (hasLOS && f.shieldHp > f.shieldMaxHp * 0.45 && dist < 28 && Math.random() < shieldRate) {
      this.shieldHoldTimer = 0.75 + Math.random() * 0.65;
    }

    const wantGuard = this.shieldHoldTimer > 0 && f.shieldBrokenTimer <= 0 && f.shieldHp > 12;

    // 汎用オプショントリガー活用（エスクード・スパイダー・カメレオン・グラスホッパー）
    if (hasLOS && dist > 10 && dist < 34 && f.energy > 34) {
      if (wantGuard && subEscudo >= 0 && f.cooldowns.sub <= 0 && Math.random() < 0.04) {
        if (f.activeSubSlot !== subEscudo) trigger.pendingSubSlot = subEscudo;
        else trigger.subDown = true;
      } else if (wantGuard && mainEscudo >= 0 && mainMelee < 0 && mainShooter < 0 && f.cooldowns.main <= 0 && Math.random() < 0.04) {
        if (f.activeMainSlot !== mainEscudo) trigger.pendingMainSlot = mainEscudo;
        else trigger.mainDown = true;
      }
    }
    if (hasLOS && dist < 13 && f.energy > 28) {
      if (subSpider >= 0 && f.cooldowns.sub <= 0 && Math.random() < 0.035) {
        if (f.activeSubSlot !== subSpider) trigger.pendingSubSlot = subSpider;
        else trigger.subDown = true;
      } else if (mainSpider >= 0 && mainMelee < 0 && f.cooldowns.main <= 0 && Math.random() < 0.035) {
        if (f.activeMainSlot !== mainSpider) trigger.pendingMainSlot = mainSpider;
        else trigger.mainDown = true;
      }
    }
    if (!f.chameleonActive && dist > 15 && dist < 34 && f.energy > 45 && Math.random() < 0.012) {
      if (subChameleon >= 0) {
        if (f.activeSubSlot !== subChameleon) trigger.pendingSubSlot = subChameleon;
        else trigger.subDown = true;
      } else if (mainChameleon >= 0 && mainMelee < 0 && mainShooter < 0) {
        if (f.activeMainSlot !== mainChameleon) trigger.pendingMainSlot = mainChameleon;
        else trigger.mainDown = true;
      }
    }
    if (f.grasshopperCharges > 0 && f.energy > 22 && dist > 9 && dist < 26 && Math.random() < stepRate * 0.7) {
      if (subGrasshopper >= 0) {
        if (f.activeSubSlot !== subGrasshopper) trigger.pendingSubSlot = subGrasshopper;
        move.step = true;
      } else if (mainGrasshopper >= 0 && mainMelee < 0 && mainShooter < 0) {
        if (f.activeMainSlot !== mainGrasshopper) trigger.pendingMainSlot = mainGrasshopper;
        move.step = true;
      }
    }

    if (this.role === 'sniper') {
      const sniperHand = mainSniper >= 0 ? 'main' : subSniper >= 0 ? 'sub' : 'main';
      const sniperSlot = sniperHand === 'main' ? mainSniper : subSniper;
      const closeHand = mainShooter >= 0 ? 'main' : subShooter >= 0 ? 'sub' : mainMelee >= 0 ? 'main' : null;
      const closeSlot = closeHand === 'main' ? (mainShooter >= 0 ? mainShooter : mainMelee) : subShooter;
      if (dist < 13 && closeHand && closeSlot >= 0) {
        // 接近されたら射撃または近接＋引き撃ちで迎撃
        move.forward = -1.0;
        move.right = this.strafeSign * 0.9;
        if (Math.random() < stepRate * 1.4) move.step = true;
        if (closeHand === 'main' && f.activeMainSlot !== closeSlot) trigger.pendingMainSlot = closeSlot;
        if (closeHand === 'sub' && f.activeSubSlot !== closeSlot) trigger.pendingSubSlot = closeSlot;
        if (wantGuard && subShield >= 0 && closeHand !== 'sub') {
          if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
          trigger.subDown = true;
        }
        if (hasLOS) this._pulseAttack(closeHand, dt, trigger, 0.24);
      } else {
        // 26〜52mの狙撃レンジを維持し、スコープ覗き込み狙撃
        if (dist < 24) {
          move.forward = -0.85;
          move.right = this.strafeSign * 0.6;
        } else if (dist > 54 || !hasLOS) {
          move.forward = 0.75;
          move.right = this.strafeSign * 0.35;
        } else {
          move.forward = 0;
          move.right = this.strafeSign * 0.45;
        }
        if (sniperSlot >= 0) {
          if (sniperHand === 'main' && f.activeMainSlot !== sniperSlot) trigger.pendingMainSlot = sniperSlot;
          if (sniperHand === 'sub' && f.activeSubSlot !== sniperSlot) trigger.pendingSubSlot = sniperSlot;
        }
        if (sniperHand === 'main') {
          if (!hasLOS && subBagworm >= 0 && f.activeSubSlot !== subBagworm) {
            trigger.pendingSubSlot = subBagworm;
          } else if (wantGuard && subShield >= 0) {
            if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
            trigger.subDown = true;
          } else if (subLeadBullet >= 0 && hasLOS && f.energy > 45 && !targetBound && targetShielding) {
            if (f.activeSubSlot !== subLeadBullet) trigger.pendingSubSlot = subLeadBullet;
          }
        } else if (mainBagworm >= 0 && !hasLOS && f.activeMainSlot !== mainBagworm) {
          trigger.pendingMainSlot = mainBagworm;
        }
        // スコープを覗いて精密狙撃（腰撃ち拡散を回避）
        if (hasLOS && !f.isScoped() && f.getActiveSniperId()) {
          if (sniperHand === 'main') trigger.mainModeTogglePressed = true;
          else trigger.subModeTogglePressed = true;
        }
        if (hasLOS && dist < 85 && f.isScoped()) {
          this._pulseAttack(sniperHand, dt, trigger, 0.14);
        }
      }
      return;
    }

    if (this.role === 'raygust') {
      const mainRay = this._findSlot('main', (d) => d.id === 'raygust');
      const subRay = this._findSlot('sub', (d) => d.id === 'raygust');
      const rayHand = mainRay >= 0 ? 'main' : subRay >= 0 ? 'sub' : 'main';
      const raySlot = rayHand === 'main' ? mainRay : subRay;
      const otherHand = rayHand === 'main' ? 'sub' : 'main';
      const thrusterSlot = this._findSlot(otherHand, (d) => d.id === 'thruster');
      if (raySlot >= 0) {
        if (rayHand === 'main' && f.activeMainSlot !== raySlot) trigger.pendingMainSlot = raySlot;
        if (rayHand === 'sub' && f.activeSubSlot !== raySlot) trigger.pendingSubSlot = raySlot;
      }
      if (thrusterSlot >= 0) {
        if (otherHand === 'sub' && f.activeSubSlot !== thrusterSlot) trigger.pendingSubSlot = thrusterSlot;
        if (otherHand === 'main' && f.activeMainSlot !== thrusterSlot) trigger.pendingMainSlot = thrusterSlot;
      }

      if (dist > 4.2) {
        move.forward = 1.0;
        move.right = this.strafeSign * 0.35;
        // 遠〜中距離はシールドモードで構えながらスラスター突進！
        if (f.getRaygustMode(rayHand).id !== 'shield') {
          if (rayHand === 'main') trigger.mainModeTogglePressed = true;
          else trigger.subModeTogglePressed = true;
        }
        if (hasLOS) {
          if (rayHand === 'main') trigger.mainDown = true;
          else trigger.subDown = true;
        }
        if (dist < 24 && Math.random() < stepRate * 1.5) move.step = true;
      } else {
        move.forward = 0.3;
        move.right = this.strafeSign * 0.75;
        // 至近距離はブレードモードへ変形して斬撃！
        if (f.getRaygustMode(rayHand).id !== 'blade') {
          if (rayHand === 'main') trigger.mainModeTogglePressed = true;
          else trigger.subModeTogglePressed = true;
        }
        if (hasLOS) this._pulseAttack(rayHand, dt, trigger, 0.18);
      }
      return;
    }

    if (this.role === 'attacker') {
      const atkHand = mainMelee >= 0 ? 'main' : subMelee >= 0 ? 'sub' : 'main';
      const atkSlot = atkHand === 'main' ? mainMelee : subMelee;
      // アタッカー型：積極的に距離を詰める
      if (dist > 3.2) {
        move.forward = 1;
        move.right = this.strafeSign * (dist < 14 ? 0.65 : 0.25);
        if (dist > 7 && dist < 22 && Math.random() < 0.025) move.step = true;
      } else {
        move.forward = 0.25;
        move.right = this.strafeSign * 0.85;
      }

      if (atkSlot >= 0) {
        if (atkHand === 'main' && f.activeMainSlot !== atkSlot) trigger.pendingMainSlot = atkSlot;
        if (atkHand === 'sub' && f.activeSubSlot !== atkSlot) trigger.pendingSubSlot = atkSlot;
      }

      // 弧月＋旋空の中距離一閃狙い
      const canSenku = mainKogetsu >= 0 && subSenku >= 0 && dist > 5.0 && dist < 13.8 && hasLOS && f.energy >= 26 && f.cooldowns.sub <= 0;
      if (canSenku) {
        if (f.activeMainSlot !== mainKogetsu) trigger.pendingMainSlot = mainKogetsu;
        if (f.activeSubSlot !== subSenku) trigger.pendingSubSlot = subSenku;
        this._pulseAttack('main', dt, trigger, 0.50);
        return;
      }

      if (atkHand === 'main') {
        if (dist > 22 && !hasLOS && subBagworm >= 0) {
          if (f.activeSubSlot !== subBagworm) trigger.pendingSubSlot = subBagworm;
        } else if (wantGuard && dist > 4.2 && subShield >= 0) {
          if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
          trigger.subDown = true;
        } else if (dist <= 9.2 && subMelee >= 0) {
          // 至近距離フルアタック＆マンティス！
          if (f.activeSubSlot !== subMelee) trigger.pendingSubSlot = subMelee;
        }
      } else if (wantGuard && dist > 4.2 && mainShield >= 0) {
        if (f.activeMainSlot !== mainShield) trigger.pendingMainSlot = mainShield;
        trigger.mainDown = true;
      }

      // 両手スコーピオン マンティス中距離攻撃
      if (f.hasDualScorpionActive() && dist > 4.2 && dist <= 9.2 && hasLOS && f.energy >= 18) {
        this._pulseAttack('main', dt, trigger, 0.48);
        return;
      }

      // 近接攻撃タイミング
      if (dist <= 4.3 && hasLOS) {
        this._pulseAttack(atkHand, dt, trigger, 0.14);
        if (atkHand === 'main' && this.difficulty.useFullAttack && f.getActiveTriggerDef('sub').category === TRIGGER_CATEGORIES.MELEE) {
          this._pulseAttack('sub', dt, trigger, 0.12);
        }
      }
      return;
    }

    if (this.role === 'shooter') {
      const primaryHand = mainShooter >= 0 ? 'main' : subShooter >= 0 ? 'sub' : 'main';
      const primarySlot = primaryHand === 'main' ? mainShooter : subShooter;
      // シューター型：16〜28mの適正レンジを維持
      if (dist < 13) {
        move.forward = -0.9;
        move.right = this.strafeSign * 0.9;
        if (dist < 7 && Math.random() < 0.04) move.step = true;
      } else if (dist > 28 || !hasLOS) {
        move.forward = 0.85;
        move.right = this.strafeSign * 0.4;
      } else {
        move.forward = 0;
        move.right = this.strafeSign * 0.85;
        if (Math.random() < 0.015) move.step = true;
      }

      if (primarySlot >= 0) {
        if (primaryHand === 'main' && f.activeMainSlot !== primarySlot) trigger.pendingMainSlot = primarySlot;
        if (primaryHand === 'sub' && f.activeSubSlot !== primarySlot) trigger.pendingSubSlot = primarySlot;
      }

      if (primaryHand === 'main') {
        if (wantGuard && subShield >= 0) {
          if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
          trigger.subDown = true;
          if (f.getShieldMode('sub').id !== 'focused' && Math.random() < 0.08) {
            trigger.subModeTogglePressed = true;
          }
        } else if (subLeadBullet >= 0 && hasLOS && f.energy > 34 && !targetBound && targetShielding) {
          if (f.activeSubSlot !== subLeadBullet) trigger.pendingSubSlot = subLeadBullet;
        } else if (subShooter >= 0 && hasLOS) {
          if (f.activeSubSlot !== subShooter) trigger.pendingSubSlot = subShooter;
        }
      } else if (wantGuard && mainShield >= 0) {
        if (f.activeMainSlot !== mainShield) trigger.pendingMainSlot = mainShield;
        trigger.mainDown = true;
      } else if (mainLeadBullet >= 0 && hasLOS && f.energy > 34 && !targetBound && targetShielding) {
        if (f.activeMainSlot !== mainLeadBullet) trigger.pendingMainSlot = mainLeadBullet;
      }

      if (hasLOS && dist < 48) {
        this._pulseAttack(primaryHand, dt, trigger, 0.32);
        if (primaryHand === 'main' && this.difficulty.useFullAttack && !wantGuard && f.getActiveTriggerDef('sub').category === TRIGGER_CATEGORIES.SHOOTER) {
          this._pulseAttack('sub', dt, trigger, 0.36);
        }
      }
      return;
    }

    // オールラウンダー型：距離に応じてスナイパー／近接／射撃を自在に切替（片手編成にも対応）
    if (dist > 28 && (mainSniper >= 0 || subSniper >= 0) && hasLOS) {
      const snHand = mainSniper >= 0 ? 'main' : 'sub';
      const snSlot = snHand === 'main' ? mainSniper : subSniper;
      if (snHand === 'main' && f.activeMainSlot !== snSlot) trigger.pendingMainSlot = snSlot;
      if (snHand === 'sub' && f.activeSubSlot !== snSlot) trigger.pendingSubSlot = snSlot;
      move.forward = 0;
      move.right = this.strafeSign * 0.4;
      if (!f.isScoped() && f.getActiveSniperId()) {
        if (snHand === 'main') trigger.mainModeTogglePressed = true;
        else trigger.subModeTogglePressed = true;
      }
      if (f.isScoped()) this._pulseAttack(snHand, dt, trigger, 0.14);
      return;
    }

    // 弧月＋旋空がある場合は中距離で旋空弧月も狙う
    if (mainKogetsu >= 0 && subSenku >= 0 && dist > 5.5 && dist < 13.8 && hasLOS && f.energy >= 28 && f.cooldowns.sub <= 0) {
      if (f.activeMainSlot !== mainKogetsu) trigger.pendingMainSlot = mainKogetsu;
      if (f.activeSubSlot !== subSenku) trigger.pendingSubSlot = subSenku;
      move.forward = 0.5;
      move.right = this.strafeSign * 0.5;
      this._pulseAttack('main', dt, trigger, 0.50);
      return;
    }

    if (dist <= 8.5 && (mainMelee >= 0 || subMelee >= 0)) {
      const mHand = mainMelee >= 0 ? 'main' : 'sub';
      const mSlot = mHand === 'main' ? mainMelee : subMelee;
      if (mHand === 'main' && f.activeMainSlot !== mSlot) trigger.pendingMainSlot = mSlot;
      if (mHand === 'sub' && f.activeSubSlot !== mSlot) trigger.pendingSubSlot = mSlot;
      move.forward = dist > 3.1 ? 1 : 0.2;
      move.right = this.strafeSign * 0.7;
      if (wantGuard && mHand === 'main' && subShield >= 0) {
        if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
        trigger.subDown = true;
      }
      if (dist <= 4.3 && hasLOS) {
        this._pulseAttack(mHand, dt, trigger, 0.16);
      }
    } else {
      const rHand = mainShooter >= 0 ? 'main' : subShooter >= 0 ? 'sub' : mainSniper >= 0 ? 'main' : subSniper >= 0 ? 'sub' : null;
      const rSlot = rHand === 'main'
        ? (mainShooter >= 0 ? mainShooter : mainSniper)
        : (subShooter >= 0 ? subShooter : subSniper);
      if (rHand === 'main' && rSlot >= 0 && f.activeMainSlot !== rSlot) {
        trigger.pendingMainSlot = rSlot;
      } else if (rHand === 'sub' && rSlot >= 0 && f.activeSubSlot !== rSlot) {
        trigger.pendingSubSlot = rSlot;
      }
      move.forward = dist > 20 || !hasLOS ? 0.85 : 0.15;
      move.right = this.strafeSign * 0.75;
      if (wantGuard && (subShield >= 0 || mainShield >= 0)) {
        if (subShield >= 0 && rHand !== 'sub') {
          if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
          trigger.subDown = true;
        } else if (mainShield >= 0 && rHand !== 'main') {
          if (f.activeMainSlot !== mainShield) trigger.pendingMainSlot = mainShield;
          trigger.mainDown = true;
        }
      } else if (rHand === 'main' && subLeadBullet >= 0 && hasLOS && f.energy > 30 && (!targetBound && (targetShielding || (this.target && this.target.leadStacks === 0 && dist < 30)))) {
        // 敵がシールド展開中または未拘束なら、レッドバレット連動で足止めを狙う
        if (f.activeSubSlot !== subLeadBullet) trigger.pendingSubSlot = subLeadBullet;
      } else if (rHand === 'main' && subShooter >= 0 && hasLOS) {
        // 敵を鉛弾で足止めできたら通常火力（ハウンド等）や近接へ切り替えてトドメ！
        if (f.activeSubSlot !== subShooter) trigger.pendingSubSlot = subShooter;
      }
      if (hasLOS && dist < 45 && rHand) {
        this._pulseAttack(rHand, dt, trigger, 0.26);
        if (rHand === 'main' && this.difficulty.useFullAttack && !wantGuard && f.getActiveTriggerDef('sub').category === TRIGGER_CATEGORIES.SHOOTER) {
          this._pulseAttack('sub', dt, trigger, 0.34);
        }
      }
    }
  }

  _pulseAttack(hand, dt, trigger, holdDuration) {
    const f = this.fighter;
    if (this.attackPauseTimer[hand] > 0) {
      this.attackPauseTimer[hand] -= dt;
      this.chargeHoldTimer[hand] = 0;
      return;
    }
    if (f.cooldowns[hand] > 0) {
      this.chargeHoldTimer[hand] = 0;
      return;
    }
    this.chargeHoldTimer[hand] += dt;
    if (this.chargeHoldTimer[hand] < holdDuration) {
      if (hand === 'main') trigger.mainDown = true;
      else trigger.subDown = true;
    } else {
      // 離して発射 / 斬撃実行し、難易度に応じた自然なインターバルを挟む
      this.chargeHoldTimer[hand] = 0;
      this.attackPauseTimer[hand] = this.difficulty.attackInterval * (0.75 + Math.random() * 0.65);
      if (hand === 'main') trigger.mainDown = false;
      else trigger.subDown = false;
    }
  }

  _lerpAngle(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }
}
