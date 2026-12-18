import * as THREE from 'three';
import { CAMERA_CONFIG } from '../config/constants.js';

/**
 * 肩越し背面TPSカメラ・一人称スコープ視点・近距離引き・壁裏回避・カメラシェイク・
 * クロスヘア照準レイ＆エイムアシストを担当する専用カメラコントローラ。
 */
export class CameraController {
  constructor(camera, physics) {
    this.camera = camera;
    this.physics = physics;
    this.shake = 0;
    this.closeFactor = 0;
    this.selfOpacity = 1.0;
    this.smoothPos = new THREE.Vector3();
    this.smoothLook = new THREE.Vector3();
    this.smoothReady = false;
    this.aimAssistActive = false;
  }

  reset() {
    this.shake = 0;
    this.closeFactor = 0;
    this.selfOpacity = 1.0;
    this.smoothReady = false;
    this.aimAssistActive = false;
  }

  addShake(amount) {
    this.shake = Math.min(0.42, Math.max(this.shake, amount));
  }

  /**
   * プレイヤー視点（通常TPS／一人称スコープ）を毎フレーム滑らかに更新する。
   */
  update(fighter, fighters, dt = 0.016) {
    const damp = (speed) => 1 - Math.exp(-speed * dt);
    const scoped = fighter.isScoped();
    const speedBoost = fighter.stepTimer > 0 || (!fighter.grounded && fighter.velocity.y > 6);
    const targetFov = scoped ? fighter.getScopeFov() : speedBoost ? CAMERA_CONFIG.BOOST_FOV : CAMERA_CONFIG.BASE_FOV;
    if (Math.abs(this.camera.fov - targetFov) > 0.08) {
      this.camera.fov += (targetFov - this.camera.fov) * damp(12);
      this.camera.updateProjectionMatrix();
    }

    // 最寄りの生存敵との距離を計測（近距離時のカメラ引き・自キャラ半透明化に使用）
    let nearestEnemyDist = Infinity;
    for (const f of fighters) {
      if (!f.alive || f.team === fighter.team) continue;
      const d = fighter.position.distanceTo(f.position);
      if (d < nearestEnemyDist) nearestEnemyDist = d;
    }

    const targetCloseFactor = scoped
      ? 0
      : Math.max(0, Math.min(1, (CAMERA_CONFIG.CLOSE_ENEMY_START_DIST - nearestEnemyDist) / CAMERA_CONFIG.CLOSE_ENEMY_RANGE));
    this.closeFactor += (targetCloseFactor - this.closeFactor) * damp(8);

    let desiredPos;
    let desiredLook;
    let hit = null;
    let actualDist = 0;

    if (scoped) {
      // スコープ覗き込み時は自機モデルを完全非表示にし、一人称アイポイントから視差ゼロで精密照準
      desiredPos = new THREE.Vector3(fighter.position.x, fighter.position.y + CAMERA_CONFIG.SCOPE_EYE_HEIGHT, fighter.position.z);
      desiredLook = desiredPos.clone().addScaledVector(fighter.getAimDirection(), CAMERA_CONFIG.SCOPE_LOOK_DIST);
    } else {
      const pivotY = CAMERA_CONFIG.PIVOT_Y_BASE + this.closeFactor * CAMERA_CONFIG.PIVOT_Y_CLOSE_ADD;
      const shoulderOffset = CAMERA_CONFIG.SHOULDER_OFFSET_BASE + this.closeFactor * CAMERA_CONFIG.SHOULDER_OFFSET_CLOSE_ADD;
      const pivot = new THREE.Vector3(fighter.position.x, fighter.position.y + pivotY, fighter.position.z);
      const right = new THREE.Vector3(Math.cos(fighter.yaw), 0, -Math.sin(fighter.yaw));
      const shoulderTarget = pivot.clone().addScaledVector(right, shoulderOffset);

      const cosP = Math.cos(fighter.pitch);
      const sinP = Math.sin(fighter.pitch);
      const backDir = new THREE.Vector3(
        Math.sin(fighter.yaw) * cosP,
        -sinP,
        Math.cos(fighter.yaw) * cosP
      ).normalize();

      const idealDist = CAMERA_CONFIG.IDEAL_DIST_BASE + this.closeFactor * CAMERA_CONFIG.IDEAL_DIST_CLOSE_ADD;
      hit = this.physics.raycast(shoulderTarget, backDir, idealDist);
      actualDist = hit ? Math.max(CAMERA_CONFIG.MIN_WALL_DIST, hit.distance - CAMERA_CONFIG.WALL_PUSH_MARGIN) : idealDist;

      desiredPos = shoulderTarget.clone().addScaledVector(backDir, actualDist);
      desiredPos.y = Math.max(0.45, desiredPos.y);
      desiredLook = shoulderTarget.clone().addScaledVector(fighter.getAimDirection(), 42);
    }

    // 指数ダンピングによる滑らか追従（試合開始直後・スコープ切替直後・壁衝突時は即追従してめり込み防止）
    if (!this.smoothReady || scoped || desiredPos.distanceToSquared(this.smoothPos) > 36) {
      this.smoothPos.copy(desiredPos);
      this.smoothLook.copy(desiredLook);
      this.smoothReady = true;
    } else {
      const posSpeed = hit ? 38 : 22;
      this.smoothPos.lerp(desiredPos, damp(posSpeed));
      this.smoothLook.lerp(desiredLook, damp(28));
    }

    this.camera.position.copy(this.smoothPos);

    // 爆発・狙撃・被弾時の軽快なタクティカルカメラシェイク
    if (this.shake > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 1.15);
    }

    this.camera.lookAt(this.smoothLook);

    // スコープ覗き込み中は自キャラを完全非表示にして一切映らないようにする
    fighter.model.root.visible = fighter.alive && !scoped;

    // 非スコープ時：近距離戦や壁際でカメラが近づいたときに自キャラを半透明化して照準を見やすくする
    let targetOpacity = 1.0;
    if (!scoped && (actualDist < CAMERA_CONFIG.SELF_FADE_CAM_DIST || nearestEnemyDist < CAMERA_CONFIG.SELF_FADE_ENEMY_DIST)) {
      const distAlpha = actualDist < CAMERA_CONFIG.SELF_FADE_CAM_DIST
        ? 0.28 + ((actualDist - CAMERA_CONFIG.MIN_WALL_DIST) / (CAMERA_CONFIG.SELF_FADE_CAM_DIST - CAMERA_CONFIG.MIN_WALL_DIST)) * 0.52
        : 1.0;
      const enemyAlpha = nearestEnemyDist < CAMERA_CONFIG.SELF_FADE_ENEMY_DIST
        ? 0.34 + Math.max(0, (nearestEnemyDist - 1.8) / 4.0) * 0.56
        : 1.0;
      targetOpacity = Math.min(distAlpha, enemyAlpha);
    }
    this.selfOpacity += (targetOpacity - this.selfOpacity) * damp(11);
    fighter.model.setSelfOpacity(this.selfOpacity);
  }

  /**
   * 画面中央クロスヘアのレイから正確な3D照準ポイントを算出。
   * スナイパー腰撃ち時はアシスト完全無効、ADS時のみ微弱アシスト。
   */
  computeCrosshairAimPoint(player, fighters, aimAssistEnabled) {
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const hit = this.physics.raycast(origin, dir, CAMERA_CONFIG.AIM_RAY_DIST);
    const rawPoint = hit ? hit.point : origin.clone().addScaledVector(dir, CAMERA_CONFIG.AIM_RAY_DIST);

    this.aimAssistActive = false;
    if (!aimAssistEnabled || !player || !player.alive) {
      return rawPoint;
    }

    const activeSniper = player.getActiveSniperId ? player.getActiveSniperId() : null;
    const isScoped = player.isScoped();
    if (activeSniper && !isScoped) {
      return rawPoint;
    }

    const playerEye = player.getEyePosition();
    const maxAngleDeg = activeSniper ? CAMERA_CONFIG.ASSIST_SNIPER_ANGLE_DEG : CAMERA_CONFIG.ASSIST_NORMAL_ANGLE_DEG;
    const maxAssistDist = activeSniper ? CAMERA_CONFIG.ASSIST_SNIPER_MAX_DIST : CAMERA_CONFIG.ASSIST_NORMAL_MAX_DIST;
    const pullStrength = activeSniper ? CAMERA_CONFIG.ASSIST_SNIPER_PULL : CAMERA_CONFIG.ASSIST_NORMAL_PULL;
    const leadSec = activeSniper ? CAMERA_CONFIG.ASSIST_SNIPER_LEAD_TIME : CAMERA_CONFIG.ASSIST_NORMAL_LEAD_TIME;
    const minCos = Math.cos((maxAngleDeg * Math.PI) / 180);

    let bestTarget = null;
    let bestDot = minCos;
    let bestCenter = null;

    for (const f of fighters) {
      if (!f.alive || f.team === player.team) continue;
      const center = f.getCenterPosition();
      const toEnemyFromCam = new THREE.Vector3().subVectors(center, origin);
      const dist = toEnemyFromCam.length();
      if (dist > maxAssistDist || dist < 1.0) continue;

      const dot = dir.dot(toEnemyFromCam.divideScalar(dist));
      if (dot > bestDot && this.physics.hasLineOfSight(playerEye, center)) {
        bestDot = dot;
        bestTarget = f;
        bestCenter = center;
      }
    }

    if (bestTarget && bestCenter) {
      this.aimAssistActive = true;
      const leadPos = bestCenter.clone().addScaledVector(bestTarget.velocity, leadSec);
      const rawAtEnemyDist = origin.clone().addScaledVector(dir, origin.distanceTo(bestCenter));
      return rawAtEnemyDist.lerp(leadPos, pullStrength);
    }

    return rawPoint;
  }
}
