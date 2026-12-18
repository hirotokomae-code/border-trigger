import * as THREE from 'three';

const SHARED_CUBE_GEO = new THREE.BoxGeometry(0.24, 0.24, 0.24);
const SHARED_EDGE_GEO = new THREE.EdgesGeometry(SHARED_CUBE_GEO);
const SHARED_ORB_GEO = new THREE.SphereGeometry(0.24, 12, 10);
const SHARED_ORB_SHELL_GEO = new THREE.IcosahedronGeometry(0.32, 0);
const SHARED_ORB_EDGE_GEO = new THREE.EdgesGeometry(SHARED_ORB_SHELL_GEO);
const SHARED_TRAIL_GEO = new THREE.CylinderGeometry(0.025, 0.085, 1.9, 6);
SHARED_TRAIL_GEO.rotateX(Math.PI / 2);
SHARED_TRAIL_GEO.translate(0, 0, -0.95);

// 色・鉛弾種別ごとの共有マテリアルキャッシュ（弾発射ごとのGPUマテリアル生成とGCスパイクをゼロ化）
const PROJECTILE_MAT_CACHE = new Map();
const SHARED_EDGE_WHITE = new THREE.LineBasicMaterial({ color: 0xffffff });
const SHARED_EDGE_LEAD = new THREE.LineBasicMaterial({ color: 0x9333ea });
const _WORLD_UP = new THREE.Vector3(0, 1, 0);
const _TMP_LOOK = new THREE.Vector3();

function getCachedProjectileMats(colorHex, isLeadBullet) {
  const key = isLeadBullet ? 'lead' : String(colorHex);
  let entry = PROJECTILE_MAT_CACHE.get(key);
  if (!entry) {
    entry = {
      bodyMat: new THREE.MeshBasicMaterial({
        color: isLeadBullet ? new THREE.Color(0x181422) : new THREE.Color(colorHex).multiplyScalar(1.32),
        transparent: !isLeadBullet,
        opacity: isLeadBullet ? 1.0 : 0.94,
        toneMapped: false,
      }),
      edgeMat: isLeadBullet ? SHARED_EDGE_LEAD : SHARED_EDGE_WHITE,
      trailMat: new THREE.MeshBasicMaterial({
        color: isLeadBullet ? new THREE.Color(0x4c1d95) : new THREE.Color(colorHex).multiplyScalar(1.22),
        transparent: true,
        opacity: isLeadBullet ? 0.72 : 0.44,
        blending: isLeadBullet ? THREE.NormalBlending : THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    };
    PROJECTILE_MAT_CACHE.set(key, entry);
  }
  return entry;
}

/**
 * オブジェクトプール再利用対応のシューター弾プロジェクタイル（アステロイド・ハウンド・バイパー・メテオラ・鉛弾）。
 */
export class Projectile {
  constructor(options) {
    this.position = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    this.curveRight = new THREE.Vector3();
    this.curveUp = new THREE.Vector3();
    this.curveTargetPos = new THREE.Vector3();
    this._hasCurveTarget = false;

    // プール再利用可能な固定3Dメッシュ階層（キューブ型と球体型をvisible切替で使い回し）
    this.mesh = new THREE.Group();
    this.cubeGroup = new THREE.Group();
    const initMats = getCachedProjectileMats(0x38d9ff, false);
    this._cubeMesh = new THREE.Mesh(SHARED_CUBE_GEO, initMats.bodyMat);
    this._cubeEdge = new THREE.LineSegments(SHARED_EDGE_GEO, initMats.edgeMat);
    this._orbMesh = new THREE.Mesh(SHARED_ORB_GEO, initMats.bodyMat);
    this._orbEdge = new THREE.LineSegments(SHARED_ORB_EDGE_GEO, initMats.edgeMat);
    this.cubeGroup.add(this._cubeMesh, this._cubeEdge, this._orbMesh, this._orbEdge);
    this.mesh.add(this.cubeGroup);

    this.trailMesh = new THREE.Mesh(SHARED_TRAIL_GEO, initMats.trailMat);
    this.mesh.add(this.trailMesh);

    if (options) this.reset(options);
  }

  reset(options) {
    this.owner = options.owner;
    this.team = options.owner.team;
    this.triggerId = options.triggerId;
    this.position.copy(options.origin);
    this.direction.copy(options.direction).normalize();
    this.speed = options.speed;
    this.damage = options.damage;
    this.life = options.lifetime;
    this.age = 0;
    this.alive = true;

    this.homing = Boolean(options.homing);
    this.target = options.target || null;
    this.turnRate = options.turnRate || 3.2;
    this.curved = Boolean(options.curved);
    this.curvePattern = options.curvePattern || 'curve_right';
    this.curveStrength = typeof options.curveStrength === 'number'
      ? Math.max(0.2, Math.min(2.5, options.curveStrength))
      : 1.0;
    if (options.curveTargetPos) {
      this.curveTargetPos.copy(options.curveTargetPos);
      this._hasCurveTarget = true;
    } else {
      this._hasCurveTarget = false;
    }
    if (this.curved) {
      this.curveRight.crossVectors(this.direction, _WORLD_UP);
      if (this.curveRight.lengthSq() < 0.001) this.curveRight.set(1, 0, 0);
      else this.curveRight.normalize();
      this.curveUp.crossVectors(this.curveRight, this.direction).normalize();
    }
    this.explosive = Boolean(options.explosive);
    this.blastRadius = options.blastRadius || 0;
    this.selfDamageMult = options.selfDamageMult || 0;
    this.shieldDamageMult = options.shieldDamageMult || 1.0;
    this.wallDamageMult = options.wallDamageMult || 1.15;
    this.isLeadBullet = Boolean(options.isLeadBullet);
    this.leadStacks = options.leadStacks || 1;
    this.color = this.isLeadBullet ? 0x261f33 : (options.color || 0x38d9ff);
    this.isVisualOnly = Boolean(options.isVisualOnly);
    this.pvpCallbacks = options.pvpCallbacks || null;
    this._ribbonAccum = 0;

    // 共有マテリアルと形状を差し替え（新規メモリ確保ゼロ）
    const mats = getCachedProjectileMats(this.color, this.isLeadBullet);
    this._cubeMesh.material = mats.bodyMat;
    this._cubeEdge.material = mats.edgeMat;
    this._orbMesh.material = mats.bodyMat;
    this._orbEdge.material = mats.edgeMat;
    this.trailMesh.material = mats.trailMat;

    this._cubeMesh.visible = !this.explosive;
    this._cubeEdge.visible = !this.explosive;
    this._orbMesh.visible = this.explosive;
    this._orbEdge.visible = this.explosive;

    if (this.explosive) this.trailMesh.scale.set(1.5, 1.5, 1.35);
    else if (this.isLeadBullet) this.trailMesh.scale.set(1.25, 1.25, 1.15);
    else this.trailMesh.scale.set(1, 1, 1);

    this.cubeGroup.rotation.set(0, 0, 0);
    this.mesh.position.copy(this.position);
    _TMP_LOOK.copy(this.position).add(this.direction);
    this.mesh.lookAt(_TMP_LOOK);
    this.mesh.visible = true;
    return this;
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
      } else if (this.age < bendDuration + 1.45 && this._hasCurveTarget) {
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
        if (this.isLeadBullet && effects.spawnLeadImpact) effects.spawnLeadImpact(impactPos);
        else effects.spawnHitSpark(impactPos, this.color, 6);
      } else if (this.isLeadBullet) {
        // レッドバレット：シールド＆レイガストを完全貫通して鉛の重りを直接付着！
        if (this.pvpCallbacks) {
          this.pvpCallbacks.onAction({
            actorId: this.owner.id,
            kind: 'lead_hit',
            targetId: hitFighter.id,
            stacks: this.leadStacks,
            hitPos: [impactPos.x, impactPos.y, impactPos.z],
          });
          if (effects.spawnLeadImpact) effects.spawnLeadImpact(impactPos);
        } else {
          const res = hitFighter.applyLeadHit(this.leadStacks, this.owner, effects, events);
          if (this.owner.isPlayer && events) {
            events.emit('playerHit', { target: hitFighter, damage: res.applied, rawDamage: res.rawApplied ?? res.applied, blocked: false, position: impactPos });
          }
        }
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
          events.emit('playerHit', { target: hitFighter, damage: res.applied, rawDamage: res.rawApplied ?? res.applied, blocked: res.blocked, position: impactPos });
        }
      }
      this.alive = false;
      return;
    }

    if (wallHit) {
      if (this.explosive) {
        this._detonate(wallHit.point, physics, fighters, scene, effects, events, wallHit);
      } else if (this.isLeadBullet) {
        // レッドバレットは障害物を破壊せず、障害物に命中時は黒い鉛の重りを貼り付け、地面・外周壁では消滅する
        const hitObstacle = Boolean(wallHit.solid && !wallHit.solid.isFloor && !wallHit.solid.isBoundary);
        if (hitObstacle && effects.spawnLeadObstacleWeight) {
          effects.spawnLeadObstacleWeight(wallHit.point, wallHit.normal, wallHit.solid);
        } else if (effects.spawnLeadImpact) {
          effects.spawnLeadImpact(wallHit.point);
        }
      } else {
        effects.spawnHitSpark(wallHit.point, this.color, 4);
        if (!this.isVisualOnly && wallHit.solid && wallHit.solid.destructibleHp) {
          const wallDmg = this.damage * this.wallDamageMult;
          const collapsed = physics.damageSolid(wallHit.solid, wallDmg, scene, effects, wallHit.point);
          if (events) {
            if (this.owner && this.owner.isPlayer) {
              events.emit('obstacleHit', { damage: Math.round(wallDmg), collapsed });
            }
            if (collapsed) events.emit('sfx', { type: 'shieldBreak' });
          }
          if (this.pvpCallbacks) {
            const idx = physics.solids.indexOf(wallHit.solid);
            if (idx >= 0) this.pvpCallbacks.onWallDamage(idx, wallDmg, wallHit.solid);
          }
        }
      }
      this.alive = false;
      return;
    }

    // 移動とキューブ回転・トレイル向き追従（ゼロアロケーション）
    this.position.addScaledVector(this.direction, stepDist);
    this.mesh.position.copy(this.position);
    _TMP_LOOK.copy(this.position).add(this.direction);
    this.mesh.lookAt(_TMP_LOOK);
    this.cubeGroup.rotation.x += 8 * dt;
    this.cubeGroup.rotation.y += 10 * dt;

    // ハウンド＆バイパー＆鉛弾の軌道ラインを粒子で残す
    if ((this.homing || this.curved || this.isLeadBullet) && effects) {
      this._ribbonAccum += dt;
      if (this._ribbonAccum >= (this.isLeadBullet ? 0.045 : 0.032)) {
        this._ribbonAccum = 0;
        effects.spawnHoundTrailDot(this.position, this.isLeadBullet ? 0x5b21b6 : this.color);
      }
    }
  }

  /**
   * メテオラの着弾範囲爆発（敵へ距離減衰AoEダメージ＋周囲の破壊可能壁を一掃。鉛弾時は障害物ダメージ0＋重り付着）
   */
  _detonate(center, physics, fighters, scene, effects, events, wallHit = null) {
    if (this.isLeadBullet) {
      const hitObstacle = Boolean(wallHit && wallHit.solid && !wallHit.solid.isFloor && !wallHit.solid.isBoundary);
      if (hitObstacle && effects.spawnLeadObstacleWeight) {
        effects.spawnLeadObstacleWeight(wallHit.point, wallHit.normal, wallHit.solid);
      } else if (effects.spawnLeadImpact) {
        effects.spawnLeadImpact(center);
      }
    } else {
      effects.spawnExplosion(center, this.blastRadius);
    }
    if (events) events.emit('sfx', { type: 'explosion' });
    if (this.isVisualOnly) return;

    // 範囲内の全障害物へ爆発ダメージ（レッドバレット連動時は障害物ダメージ0・破壊しない）
    if (!this.isLeadBullet) {
      for (let sIdx = 0; sIdx < physics.solids.length; sIdx++) {
        const solid = physics.solids[sIdx];
        if (solid.destroyed || !solid.destructibleHp) continue;
        const sx = Math.max(solid.minX, Math.min(center.x, solid.maxX));
        const sy = Math.max(solid.minY, Math.min(center.y, solid.maxY));
        const sz = Math.max(solid.minZ, Math.min(center.z, solid.maxZ));
        const dist = Math.hypot(center.x - sx, center.y - sy, center.z - sz);
        if (dist <= this.blastRadius) {
          const falloff = 1 - (dist / Math.max(0.1, this.blastRadius)) * 0.4;
          const wallDmg = this.damage * this.wallDamageMult * falloff;
          const collapsed = physics.damageSolid(solid, wallDmg, scene, effects, new THREE.Vector3(sx, sy, sz));
          if (events) {
            if (this.owner && this.owner.isPlayer) {
              events.emit('obstacleHit', { damage: Math.round(wallDmg), collapsed });
            }
            if (collapsed) events.emit('sfx', { type: 'shieldBreak' });
          }
          if (this.pvpCallbacks) {
            this.pvpCallbacks.onWallDamage(sIdx, wallDmg, solid);
          }
        }
      }
    }

    // 範囲内の敵へ距離減衰ダメージ＋吹き飛ばし（鉛弾メテオラ時はシールド貫通の広域重り付着！）
    for (const f of fighters) {
      if (!f.alive || f.team === this.team) continue;
      const dist = f.getCenterPosition().distanceTo(center);
      if (dist > this.blastRadius) continue;

      if (this.isLeadBullet) {
        if (this.pvpCallbacks) {
          this.pvpCallbacks.onAction({
            actorId: this.owner.id,
            kind: 'lead_hit',
            targetId: f.id,
            stacks: this.leadStacks,
            hitPos: [f.position.x, f.position.y + 1.0, f.position.z],
          });
        } else {
          const res = f.applyLeadHit(this.leadStacks, this.owner, effects, events);
          if (this.owner.isPlayer && events) {
            events.emit('playerHit', { target: f, damage: res.applied, rawDamage: res.rawApplied ?? res.applied, blocked: false, position: f.getCenterPosition() });
          }
        }
        continue;
      }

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
          events.emit('playerHit', { target: f, damage: res.applied, rawDamage: res.rawApplied ?? res.applied, blocked: res.blocked, position: f.getCenterPosition() });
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
