import * as THREE from 'three';

const SHARED_CUBE_GEO = new THREE.BoxGeometry(0.24, 0.24, 0.24);
const SHARED_EDGE_GEO = new THREE.EdgesGeometry(SHARED_CUBE_GEO);
const SHARED_ORB_GEO = new THREE.SphereGeometry(0.24, 12, 10);
const SHARED_ORB_SHELL_GEO = new THREE.IcosahedronGeometry(0.32, 0);
const SHARED_ORB_EDGE_GEO = new THREE.EdgesGeometry(SHARED_ORB_SHELL_GEO);
const SHARED_TRAIL_GEO = new THREE.CylinderGeometry(0.025, 0.085, 1.9, 6);
SHARED_TRAIL_GEO.rotateX(Math.PI / 2);
SHARED_TRAIL_GEO.translate(0, 0, -0.95);

/**
 * アステロイド通常弾・ハウンド追尾弾のキューブプロジェクタイル。
 */
export class Projectile {
  constructor(options) {
    this.owner = options.owner;
    this.team = options.owner.team;
    this.triggerId = options.triggerId;
    this.position = options.origin.clone();
    this.direction = options.direction.clone().normalize();
    this.speed = options.speed;
    this.damage = options.damage;
    this.life = options.lifetime;
    this.age = 0;
    this.alive = true;

    // ハウンド追尾・バイパー変化弾・メテオラ炸裂設定
    this.homing = Boolean(options.homing);
    this.target = options.target || null;
    this.turnRate = options.turnRate || 3.2;
    this.curved = Boolean(options.curved);
    this.curvePattern = options.curvePattern || 'curve_right';
    this.curveStrength = typeof options.curveStrength === 'number'
      ? Math.max(0.2, Math.min(2.5, options.curveStrength))
      : 1.0;
    this.curveTargetPos = options.curveTargetPos ? options.curveTargetPos.clone() : null;
    if (this.curved) {
      const worldUp = new THREE.Vector3(0, 1, 0);
      this.curveRight = new THREE.Vector3().crossVectors(this.direction, worldUp);
      if (this.curveRight.lengthSq() < 0.001) this.curveRight.set(1, 0, 0);
      else this.curveRight.normalize();
      this.curveUp = new THREE.Vector3().crossVectors(this.curveRight, this.direction).normalize();
    }
    this.explosive = Boolean(options.explosive);
    this.blastRadius = options.blastRadius || 0;
    this.selfDamageMult = options.selfDamageMult || 0;
    this.shieldDamageMult = options.shieldDamageMult || 1.0;
    this.wallDamageMult = options.wallDamageMult || 1.15;
    this.color = options.color || 0x38d9ff;
    this.isVisualOnly = Boolean(options.isVisualOnly);
    this.pvpCallbacks = options.pvpCallbacks || null;

    // 3Dメッシュ（メテオラは深紅マゼンタの高密度エネルギー球体／アステロイド・ハウンドは発光キューブ）
    this.mesh = new THREE.Group();
    this.cubeGroup = new THREE.Group();
    const bodyMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(this.color).multiplyScalar(1.32),
      transparent: true,
      opacity: 0.94,
      toneMapped: false,
    });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff });
    if (this.explosive) {
      this.cubeGroup.add(new THREE.Mesh(SHARED_ORB_GEO, bodyMat));
      this.cubeGroup.add(new THREE.LineSegments(SHARED_ORB_EDGE_GEO, edgeMat));
    } else {
      this.cubeGroup.add(new THREE.Mesh(SHARED_CUBE_GEO, bodyMat));
      this.cubeGroup.add(new THREE.LineSegments(SHARED_EDGE_GEO, edgeMat));
    }
    this.mesh.add(this.cubeGroup);
    this._ribbonAccum = 0;

    // 進行方向後方に伸びる控えめで美しい光条トレイル
    const trailMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(this.color).multiplyScalar(1.22),
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.trailMesh = new THREE.Mesh(SHARED_TRAIL_GEO, trailMat);
    if (this.explosive) this.trailMesh.scale.set(1.5, 1.5, 1.35);
    this.mesh.add(this.trailMesh);

    this.mesh.position.copy(this.position);
    this.mesh.lookAt(this.position.clone().add(this.direction));
  }

  update(dt, physics, fighters, scene, effects, events) {
    if (!this.alive) return;

    this.age += dt;
    if (this.age >= this.life) {
      this.alive = false;
      return;
    }

    // バイパー変化弾カーブ軌道（チャージ量に応じた curveStrength で変化度のみ伸縮・威力は一定）
    if (this.curved) {
      const s = this.curveStrength;
      const bendDuration = 0.14 + 0.17 * s;
      if (this.age < bendDuration) {
        const bend = new THREE.Vector3();
        if (this.curvePattern === 'curve_left') bend.copy(this.curveRight).multiplyScalar(-2.8 * s * dt);
        else if (this.curvePattern === 'arc_high') bend.copy(this.curveUp).multiplyScalar(3.0 * s * dt);
        else bend.copy(this.curveRight).multiplyScalar(2.8 * s * dt);
        this.direction.add(bend).normalize();
      } else if (this.age < bendDuration + 1.45 && this.curveTargetPos) {
        const desired = new THREE.Vector3().subVectors(this.curveTargetPos, this.position);
        if (desired.lengthSq() > 0.25) {
          desired.normalize();
          const maxTurn = (4.2 + 2.8 * s) * dt;
          const dot = Math.max(-1, Math.min(1, this.direction.dot(desired)));
          const angle = Math.acos(dot);
          if (angle > 0.001) {
            this.direction.lerp(desired, Math.min(1, maxTurn / angle)).normalize();
          }
        }
      }
    }

    // ハウンド追尾ステアリング
    if (this.homing && this.target && this.target.alive) {
      const desired = new THREE.Vector3()
        .subVectors(this.target.getCenterPosition(), this.position)
        .normalize();
      const maxTurn = this.turnRate * dt;
      const dot = Math.max(-1, Math.min(1, this.direction.dot(desired)));
      const angle = Math.acos(dot);
      if (angle > 0.001) {
        const t = Math.min(1, maxTurn / angle);
        this.direction.lerp(desired, t).normalize();
      }
    }

    const stepDist = this.speed * dt;
    const prevPos = this.position.clone();

    // 1. 地形・破壊可能壁とのレイ衝突判定
    const wallHit = physics.raycast(prevPos, this.direction, stepDist);
    let maxTravel = wallHit ? wallHit.distance : stepDist;

    // 2. 敵キャラクターとの衝突判定（線分 vs 円柱近似）
    let hitFighter = null;
    let hitFighterDist = maxTravel;

    for (const f of fighters) {
      if (!f.alive || f.team === this.team) continue;
      const hitD = this._intersectFighter(prevPos, this.direction, maxTravel, f);
      if (hitD !== null && hitD < hitFighterDist) {
        hitFighterDist = hitD;
        hitFighter = f;
      }
    }

    if (hitFighter) {
      const impactPos = prevPos.clone().addScaledVector(this.direction, hitFighterDist);
      if (this.explosive) {
        this._detonate(impactPos, physics, fighters, scene, effects, events);
      } else if (this.isVisualOnly) {
        effects.spawnHitSpark(impactPos, this.color, 6);
      } else if (this.pvpCallbacks) {
        this.pvpCallbacks.onHit({
          target: hitFighter,
          attacker: this.owner,
          rawDamage: this.damage,
          fromPos: prevPos,
          extraPierce: 0,
          shieldDamageBonus: 1.0,
          hitPos: impactPos,
        });
        effects.spawnHitSpark(impactPos, this.color, 7);
      } else {
        const res = hitFighter.applyDamage(this.damage, this.owner, prevPos, effects, events);
        effects.spawnHitSpark(impactPos, res.blocked ? 0x22ff88 : this.color, res.blocked ? 5 : 8);
        if (this.owner.isPlayer && events) {
          events.emit('playerHit', { target: hitFighter, damage: res.applied, blocked: res.blocked, position: impactPos });
        }
      }
      this.alive = false;
      return;
    }

    if (wallHit) {
      if (this.explosive) {
        this._detonate(wallHit.point, physics, fighters, scene, effects, events);
      } else {
        effects.spawnHitSpark(wallHit.point, this.color, 4);
        if (!this.isVisualOnly && wallHit.solid && wallHit.solid.destructibleHp) {
          const wallDmg = this.damage * this.wallDamageMult;
          physics.damageSolid(wallHit.solid, wallDmg, scene, effects);
          if (this.pvpCallbacks) {
            const idx = physics.solids.indexOf(wallHit.solid);
            if (idx >= 0) this.pvpCallbacks.onWallDamage(idx, wallDmg);
          }
        }
      }
      this.alive = false;
      return;
    }

    // 移動とキューブ回転・トレイル向き追従
    this.position.addScaledVector(this.direction, stepDist);
    this.mesh.position.copy(this.position);
    this.mesh.lookAt(this.position.clone().add(this.direction));
    this.cubeGroup.rotation.x += 8 * dt;
    this.cubeGroup.rotation.y += 10 * dt;

    // ハウンド＆バイパーの滑らかな曲線軌道ラインを光粒子で残す
    if ((this.homing || this.curved) && effects) {
      this._ribbonAccum += dt;
      if (this._ribbonAccum >= 0.032) {
        this._ribbonAccum = 0;
        effects.spawnHoundTrailDot(this.position, this.color);
      }
    }
  }

  /**
   * メテオラの着弾範囲爆発（敵へ距離減衰AoEダメージ＋周囲の破壊可能壁を一掃）
   */
  _detonate(center, physics, fighters, scene, effects, events) {
    effects.spawnExplosion(center, this.blastRadius);
    if (events) events.emit('sfx', { type: 'explosion' });
    if (this.isVisualOnly) return;

    // 範囲内の破壊可能壁へ大ダメージ
    for (let sIdx = 0; sIdx < physics.solids.length; sIdx++) {
      const solid = physics.solids[sIdx];
      if (solid.destroyed || !solid.destructibleHp) continue;
      const sx = Math.max(solid.minX, Math.min(center.x, solid.maxX));
      const sy = Math.max(solid.minY, Math.min(center.y, solid.maxY));
      const sz = Math.max(solid.minZ, Math.min(center.z, solid.maxZ));
      const dist = Math.hypot(center.x - sx, center.y - sy, center.z - sz);
      if (dist <= this.blastRadius) {
        const wallDmg = this.damage * this.wallDamageMult;
        physics.damageSolid(solid, wallDmg, scene, effects);
        if (this.pvpCallbacks) {
          this.pvpCallbacks.onWallDamage(sIdx, wallDmg);
        }
      }
    }

    // 範囲内の敵へ距離減衰ダメージ＋吹き飛ばし
    for (const f of fighters) {
      if (!f.alive || f.team === this.team) continue;
      const dist = f.getCenterPosition().distanceTo(center);
      if (dist > this.blastRadius) continue;

      const falloff = 1 - (dist / this.blastRadius) * 0.55;
      const dmg = this.damage * falloff;
      if (this.pvpCallbacks) {
        this.pvpCallbacks.onHit({
          target: f,
          attacker: this.owner,
          rawDamage: dmg,
          fromPos: center,
          extraPierce: 0,
          shieldDamageBonus: this.shieldDamageMult,
          hitPos: f.getCenterPosition(),
        });
      } else {
        const res = f.applyDamage(dmg, this.owner, center, effects, events, 0, this.shieldDamageMult);

        const push = new THREE.Vector3().subVectors(f.position, center);
        push.y = 0;
        if (push.lengthSq() > 0.001) {
          push.normalize();
          f.velocity.x += push.x * 9 * falloff;
          f.velocity.z += push.z * 9 * falloff;
          f.velocity.y += 4.5 * falloff;
        }

        if (this.owner.isPlayer && events) {
          events.emit('playerHit', { target: f, damage: res.applied, blocked: res.blocked, position: f.getCenterPosition() });
        }
      }
    }

    // メテオラの至近距離自爆リスク（爆風の至近距離に撃ち手自身がいる場合、自傷ダメージ）
    if (this.selfDamageMult > 0 && this.owner && this.owner.alive) {
      const selfDist = this.owner.getCenterPosition().distanceTo(center);
      if (selfDist <= this.blastRadius * 0.78) {
        const selfFalloff = 1 - (selfDist / this.blastRadius) * 0.45;
        const selfDmg = this.damage * this.selfDamageMult * selfFalloff;
        if (this.pvpCallbacks) {
          this.pvpCallbacks.onHit({
            target: this.owner,
            attacker: this.owner,
            rawDamage: selfDmg,
            fromPos: center,
            extraPierce: 0,
            shieldDamageBonus: this.shieldDamageMult,
            hitPos: this.owner.getCenterPosition(),
          });
        } else {
          const res = this.owner.applyDamage(selfDmg, this.owner, center, effects, events, 0, this.shieldDamageMult);
          if (this.owner.isPlayer && res.applied > 0 && events) {
            events.emit('feed', { text: `⚠ メテオラの至近爆風を受けた！ (-${res.applied})`, type: 'warn' });
          }
        }
      }
    }
  }

  _intersectFighter(origin, dir, maxDist, fighter) {
    // ターゲット中心への最近接点距離で簡易かつ正確に判定
    const center = fighter.getCenterPosition();
    const toCenter = new THREE.Vector3().subVectors(center, origin);
    const proj = toCenter.dot(dir);
    if (proj < -0.3 || proj > maxDist + 0.3) return null;

    const clamped = Math.max(0, Math.min(maxDist, proj));
    const closest = origin.clone().addScaledVector(dir, clamped);

    const dx = closest.x - fighter.position.x;
    const dz = closest.z - fighter.position.z;
    const horizDistSq = dx * dx + dz * dz;
    const hitRadius = fighter.shieldActive ? 0.95 : 0.68;

    if (horizDistSq <= hitRadius * hitRadius && closest.y >= fighter.position.y - 0.1 && closest.y <= fighter.position.y + 1.98) {
      return clamped;
    }
    return null;
  }
}
