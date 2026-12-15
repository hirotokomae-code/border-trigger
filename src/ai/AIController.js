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
      sub:  ['scorpion', 'shield', 'bagworm', 'none'],
    },
  },
  shooter: {
    role: 'shooter',
    label: 'シューター型',
    stats: { trion: 7, attack: 5, mobility: 3, technique: 5 },
    loadout: {
      main: ['asteroid', 'hound', 'shield', 'none'],
      sub:  ['hound', 'shield', 'bagworm', 'asteroid'],
    },
  },
  allrounder: {
    role: 'allrounder',
    label: 'オールラウンダー型',
    stats: { trion: 5, attack: 5, mobility: 5, technique: 5 },
    loadout: {
      main: ['kogetsu', 'asteroid', 'shield', 'none'],
      sub:  ['hound', 'shield', 'bagworm', 'none'],
    },
  },
};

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

      // 難易度に応じた人間らしいエイム誤差を更新
      this.aimErrorTimer -= dt;
      if (this.aimErrorTimer <= 0) {
        this.aimErrorTimer = 0.45 + Math.random() * 0.35;
        const j = this.difficulty.aimJitter;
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
      if (toPatrol.length() < 3.5) {
        this.patrolPoint.set((Math.random() - 0.5) * 34, 0, (Math.random() - 0.5) * 34);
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

      // カメレオン起動中の敵は至近距離（5m以内）で視線が通っていない限り捕捉不可
      if (other.chameleonActive) {
        if (!hasLOS || dist > 5.0) continue;
      }
      // バッグワーム起動中の敵は、視線が通っていて前方視界内にいない限り捕捉しにくい
      if (other.bagwormActive) {
        const dir = new THREE.Vector3().subVectors(other.position, f.position).normalize();
        const inFront = fwd.dot(dir) > 0.25;
        if (!hasLOS || (!inFront && dist > 10)) continue;
      } else if (!hasLOS && dist > PHYSICS.RADAR_RANGE * 0.75) {
        continue;
      }

      const score = dist + (hasLOS ? 0 : 14);
      if (score < bestScore) {
        bestScore = score;
        best = other;
      }
    }

    this.target = best;
  }

  _decideCombat(dt, dist, hasLOS, move, trigger) {
    const f = this.fighter;
    const mainMelee = this._findSlot('main', (d) => d.category === TRIGGER_CATEGORIES.MELEE);
    const mainShooter = this._findSlot('main', (d) => d.category === TRIGGER_CATEGORIES.SHOOTER);
    const subMelee = this._findSlot('sub', (d) => d.category === TRIGGER_CATEGORIES.MELEE);
    const subShooter = this._findSlot('sub', (d) => d.category === TRIGGER_CATEGORIES.SHOOTER);
    const subShield = this._findSlot('sub', (d) => d.category === TRIGGER_CATEGORIES.DEFENSE);
    const mainShield = this._findSlot('main', (d) => d.category === TRIGGER_CATEGORIES.DEFENSE);
    const subBagworm = this._findSlot('sub', (d) => d.id === 'bagworm');

    // シールド防御トリガー判断（低HP・被弾中・近距離で一時的にガード）
    if (this.shieldHoldTimer > 0) {
      this.shieldHoldTimer -= dt;
    } else if (hasLOS && f.shieldHp > f.shieldMaxHp * 0.45 && dist < 26 && Math.random() < 0.015) {
      this.shieldHoldTimer = 0.75 + Math.random() * 0.65;
    }

    const wantGuard = this.shieldHoldTimer > 0 && f.shieldBrokenTimer <= 0 && f.shieldHp > 12;

    if (this.role === 'attacker') {
      // アタッカー型：積極的に距離を詰める
      if (dist > 3.2) {
        move.forward = 1;
        move.right = this.strafeSign * (dist < 14 ? 0.65 : 0.25);
        if (dist > 7 && dist < 22 && Math.random() < 0.025) move.step = true;
      } else {
        move.forward = 0.25;
        move.right = this.strafeSign * 0.85;
      }

      if (mainMelee >= 0 && f.activeMainSlot !== mainMelee) {
        trigger.pendingMainSlot = mainMelee;
      }

      if (dist > 22 && !hasLOS && subBagworm >= 0) {
        if (f.activeSubSlot !== subBagworm) trigger.pendingSubSlot = subBagworm;
      } else if (wantGuard && dist > 4.2 && subShield >= 0) {
        if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
        trigger.subDown = true;
      } else if (dist <= 5.5 && subMelee >= 0) {
        // 至近距離フルアタック！
        if (f.activeSubSlot !== subMelee) trigger.pendingSubSlot = subMelee;
      }

      // 近接攻撃タイミング
      if (dist <= 4.3 && hasLOS) {
        this._pulseAttack('main', dt, trigger, 0.14);
        if (this.difficulty.useFullAttack && f.getActiveTriggerDef('sub').category === TRIGGER_CATEGORIES.MELEE) {
          this._pulseAttack('sub', dt, trigger, 0.12);
        }
      }
      return;
    }

    if (this.role === 'shooter') {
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

      if (mainShooter >= 0 && f.activeMainSlot !== mainShooter) {
        trigger.pendingMainSlot = mainShooter;
      }

      if (wantGuard && subShield >= 0) {
        if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
        trigger.subDown = true;
        // 集中シールドを織り交ぜる
        if (f.getShieldMode().id !== 'focused' && Math.random() < 0.08) {
          trigger.modeTogglePressed = true;
        }
      } else if (subShooter >= 0 && hasLOS) {
        if (f.activeSubSlot !== subShooter) trigger.pendingSubSlot = subShooter;
      }

      if (hasLOS && dist < 48) {
        this._pulseAttack('main', dt, trigger, 0.32);
        if (this.difficulty.useFullAttack && !wantGuard && f.getActiveTriggerDef('sub').category === TRIGGER_CATEGORIES.SHOOTER) {
          this._pulseAttack('sub', dt, trigger, 0.36);
        }
      }
      return;
    }

    // オールラウンダー型：距離で近接と射撃を切替
    if (dist <= 8.5 && mainMelee >= 0) {
      if (f.activeMainSlot !== mainMelee) trigger.pendingMainSlot = mainMelee;
      move.forward = dist > 3.1 ? 1 : 0.2;
      move.right = this.strafeSign * 0.7;
      if (wantGuard && subShield >= 0) {
        if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
        trigger.subDown = true;
      }
      if (dist <= 4.3 && hasLOS) {
        this._pulseAttack('main', dt, trigger, 0.16);
      }
    } else {
      if (mainShooter >= 0 && f.activeMainSlot !== mainShooter) {
        trigger.pendingMainSlot = mainShooter;
      }
      move.forward = dist > 20 || !hasLOS ? 0.85 : 0.15;
      move.right = this.strafeSign * 0.75;
      if (wantGuard && (subShield >= 0 || mainShield >= 0)) {
        if (subShield >= 0) {
          if (f.activeSubSlot !== subShield) trigger.pendingSubSlot = subShield;
          trigger.subDown = true;
        }
      } else if (subShooter >= 0 && hasLOS) {
        if (f.activeSubSlot !== subShooter) trigger.pendingSubSlot = subShooter;
      }
      if (hasLOS && dist < 45) {
        this._pulseAttack('main', dt, trigger, 0.26);
        if (this.difficulty.useFullAttack && !wantGuard && f.getActiveTriggerDef('sub').category === TRIGGER_CATEGORIES.SHOOTER) {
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
