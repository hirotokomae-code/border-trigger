import * as THREE from 'three';

/**
 * トレーニングモード専用の練習ターゲット（ダミー）制御コントローラ。
 * 4つの動作パターンをリアルタイムに切り替え可能：
 * - stand   : 静止（立ち）— 単発ダメージ・射程・鉛弾スタック検証用
 * - shield  : シールド展開（常時防御）— 盾削り・メテオラ爆風・鉛弾貫通確認用
 * - move    : 移動（左右ストレイフ＋定期ステップ）— 狙撃＆偏差射撃練習用
 * - bagworm : バッグワーム起動 — レーダー隠蔽・復帰の挙動確認用
 */
export const TRAINING_DUMMY_MODES = [
  { id: 'stand',   label: '静止',         desc: 'その場で静止（ダメージ・射程・鉛弾検証）' },
  { id: 'shield',  label: 'シールド',     desc: '常時シールド展開（盾削り・鉛弾貫通検証）' },
  { id: 'move',    label: '移動',         desc: '左右ストレイフ＆ステップ（狙撃・偏差練習）' },
  { id: 'bagworm', label: 'バッグワーム', desc: 'バッグワーム常時起動（レーダー隠蔽確認）' },
];

export const TRAINING_DUMMY_LOADOUT = {
  main: ['shield', 'none', 'none', 'none'],
  sub:  ['shield', 'bagworm', 'grasshopper', 'none'],
};

export const TRAINING_DUMMY_STATS = {
  trion: 5,
  attack: 5,
  mobility: 5,
  technique: 5,
};

export class TrainingDummyController {
  constructor(fighter, anchorPos, initialYaw = 0, strafePhase = 0) {
    this.fighter = fighter;
    this.anchorPos = anchorPos.clone();
    this.initialYaw = initialYaw;
    this.mode = 'stand'; // 'stand' | 'shield' | 'move' | 'bagworm'
    this.strafePhase = strafePhase;
    this.stepCooldown = 2.4 + Math.random() * 1.2;
    this.shieldRecoverTimer = 0;
  }

  setMode(mode) {
    const valid = TRAINING_DUMMY_MODES.some((m) => m.id === mode);
    this.mode = valid ? mode : 'stand';
    const f = this.fighter;
    if (!f) return;

    if (this.mode === 'bagworm') {
      f.activeSubSlot = 1; // bagworm
      f.bagwormActive = true;
      f.shieldActive = false;
    } else if (this.mode === 'shield') {
      f.activeSubSlot = 0; // shield
      f.bagwormActive = false;
      f.shieldBrokenTimer = 0;
      f.shieldHp = f.shieldMaxHp;
      f.shieldActive = true;
      f.shieldHand = 'sub';
      f.shieldSource = 'shield';
    } else if (this.mode === 'move') {
      f.activeSubSlot = 2; // grasshopper
      f.bagwormActive = false;
      f.shieldActive = false;
    } else {
      f.activeSubSlot = 0;
      f.bagwormActive = false;
      f.shieldActive = false;
    }
  }

  resetToAnchor(effects = null) {
    const f = this.fighter;
    if (!f) return;
    f.reviveTrainingDummy(effects);
    f.position.copy(this.anchorPos);
    f.velocity.set(0, 0, 0);
    f.yaw = this.initialYaw;
    f.pitch = 0;
    f.grounded = true;
    f.stepTimer = 0;
    this.shieldRecoverTimer = 0;
    this.setMode(this.mode);
  }

  update(dt, player, physics, effects = null) {
    const f = this.fighter;
    if (!f) {
      return { move: { forward: 0, right: 0, jump: false, step: false }, trigger: {}, aimPoint: null };
    }

    // 撃破後2秒でその場全回復復活（ベイルアウトで消えない）
    if (!f.alive) {
      f.dummyReviveTimer = Math.max(0, (f.dummyReviveTimer || 0) - dt);
      if (f.dummyReviveTimer <= 0) {
        f.reviveTrainingDummy(effects);
        this.setMode(this.mode);
      }
      return { move: { forward: 0, right: 0, jump: false, step: false }, trigger: {}, aimPoint: null };
    }

    // ダミーは常にエネルギー潤沢（バッグワーム・グラスホッパー維持用）
    f.energy = f.maxEnergy;
    f.grasshopperCharges = f.grasshopperMaxCharges;

    // プレイヤー方向を向く
    if (player && player.alive) {
      const dx = player.position.x - f.position.x;
      const dz = player.position.z - f.position.z;
      if (dx * dx + dz * dz > 0.04) {
        f.yaw = Math.atan2(-dx, -dz);
      }
    }
    f.pitch = 0;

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
      mainModeTogglePressed: false,
      subModeTogglePressed: false,
    };

    if (this.mode === 'shield') {
      if (f.activeSubSlot !== 0) trigger.pendingSubSlot = 0;
      // シールド破壊後は1.6秒で再展開して検証しやすくする
      if (f.shieldBrokenTimer > 1.6) {
        f.shieldBrokenTimer = 1.6;
      }
      if (f.shieldBrokenTimer <= 0) {
        if (f.shieldHp <= 4) f.shieldHp = f.shieldMaxHp;
        trigger.subDown = true;
      }
      f.bagwormActive = false;
    } else if (this.mode === 'bagworm') {
      if (f.activeSubSlot !== 1) trigger.pendingSubSlot = 1;
      f.bagwormActive = true;
    } else if (this.mode === 'move') {
      if (f.activeSubSlot !== 2) trigger.pendingSubSlot = 2;
      f.bagwormActive = false;

      // アンカー中心に左右へ滑らかにストレイフ（一定範囲から離れすぎたら中央へ戻る）
      this.strafePhase += dt * 1.45;
      const lateralSin = Math.sin(this.strafePhase);
      move.right = lateralSin >= 0 ? 0.95 : -0.95;

      // アンカーから離れすぎた場合は緩やかに引き戻す
      const offset = new THREE.Vector3().subVectors(this.anchorPos, f.position);
      const fwd = f.getForwardVector();
      const rightVec = new THREE.Vector3(Math.cos(f.yaw), 0, -Math.sin(f.yaw));
      const fwdErr = offset.dot(fwd);
      const rightErr = offset.dot(rightVec);
      if (Math.abs(fwdErr) > 2.2) {
        move.forward = Math.max(-0.8, Math.min(0.8, fwdErr * 0.35));
      }
      if (Math.abs(rightErr) > 6.8) {
        move.right = rightErr > 0 ? 1.0 : -1.0;
      }

      // 定期的にグラスホッパー水平ステップ（鉛弾拘束中は重りの効果が見えるよう頻度を落とす）
      this.stepCooldown -= dt;
      if (this.stepCooldown <= 0 && f.leadStacks === 0) {
        this.stepCooldown = 2.8 + Math.random() * 1.4;
        move.step = true;
      }
    } else {
      // stand（静止）
      f.bagwormActive = false;
      f.shieldActive = false;
    }

    return { move, trigger, aimPoint: player ? player.getCenterPosition() : null };
  }
}
