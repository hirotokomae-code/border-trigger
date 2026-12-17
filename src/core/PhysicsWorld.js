import * as THREE from 'three';
import { PHYSICS } from '../config/constants.js';

/**
 * 軽量AABB衝突・段差登り・レイキャスト・視線(LOS)判定・破壊可能ブロック管理。
 * 60fps維持のため、純粋な数学AABB判定で高速に処理する。
 */
export class PhysicsWorld {
  constructor() {
    this.solids = [];
    this.halfSize = 58;
    this.wallHeight = 12;
    this.shadowDirty = false;
    this._shakingSolids = [];
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();
    this._tmpD = new THREE.Vector3();
  }

  reset(mapSize, wallHeight) {
    this.solids = [];
    this._shakingSolids = [];
    this.shadowDirty = false;
    this.halfSize = mapSize / 2;
    this.wallHeight = wallHeight;
  }

  /**
   * 被弾して揺れている障害物のみ軽量に振動アニメーション更新する。
   */
  update(dt) {
    if (this._shakingSolids.length === 0) return;
    for (let i = this._shakingSolids.length - 1; i >= 0; i--) {
      const s = this._shakingSolids[i];
      if (!s || s.destroyed || !s.mesh) {
        this._shakingSolids.splice(i, 1);
        continue;
      }
      s.shakeTimer -= dt;
      if (s.shakeTimer <= 0) {
        s.shakeTimer = 0;
        if (typeof s.baseX === 'number') {
          s.mesh.position.set(s.baseX, s.baseY, s.baseZ);
          if (s.edgeMesh) s.edgeMesh.position.set(s.baseX, s.baseY, s.baseZ);
        }
        this._shakingSolids.splice(i, 1);
      } else if (typeof s.baseX === 'number') {
        const amp = (s.shakeAmp || 0.08) * (s.shakeTimer / 0.16);
        const ox = (Math.random() - 0.5) * 2 * amp;
        const oz = (Math.random() - 0.5) * 2 * amp;
        s.mesh.position.set(s.baseX + ox, s.baseY, s.baseZ + oz);
        if (s.edgeMesh) s.edgeMesh.position.set(s.baseX + ox, s.baseY, s.baseZ + oz);
      }
    }
  }

  addSolid(box) {
    this.solids.push(box);
  }

  /**
   * キャラクター（円柱近似）の移動とAABB衝突を解決する。
   */
  resolveCharacter(pos, vel, dt, radius = PHYSICS.PLAYER_RADIUS, height = PHYSICS.PLAYER_HEIGHT) {
    let grounded = false;

    // 1. 水平移動 (X, Z)
    pos.x += vel.x * dt;
    pos.z += vel.z * dt;

    // マップ外周クランプ
    const bound = this.halfSize - radius - 0.15;
    if (pos.x < -bound) { pos.x = -bound; vel.x = 0; }
    if (pos.x > bound)  { pos.x = bound;  vel.x = 0; }
    if (pos.z < -bound) { pos.z = -bound; vel.z = 0; }
    if (pos.z > bound)  { pos.z = bound;  vel.z = 0; }

    // 水平AABB / OBB押し戻し（低い段差や斜めスロープはスムーズに登る）
    const stepUpMax = 0.85;
    for (let i = 0; i < this.solids.length; i++) {
      const b = this.solids[i];
      if (b.destroyed) continue;

      if (b.isOBB) {
        if (
          pos.x + radius < b.minX || pos.x - radius > b.maxX ||
          pos.z + radius < b.minZ || pos.z - radius > b.maxZ ||
          pos.y + height < b.minY - 0.1 || pos.y > b.maxY + 0.35
        ) {
          continue;
        }
        if (this._resolveCharacterOBB(pos, vel, radius, height, b)) {
          grounded = true;
        }
        continue;
      }

      if (pos.y + height <= b.minY + 0.05 || pos.y >= b.maxY - 0.05) continue;

      const closestX = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        // 低い段差なら自動で登る（階段・スロープ対応）
        const stepDiff = b.maxY - pos.y;
        if (stepDiff > 0 && stepDiff <= stepUpMax && vel.y <= 1.5) {
          pos.y = b.maxY;
          vel.y = Math.max(0, vel.y);
          grounded = true;
          continue;
        }

        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          // 完全に内部に入り込んだ場合は最短軸へ押し出し
          const penLeft = Math.abs(pos.x - b.minX);
          const penRight = Math.abs(b.maxX - pos.x);
          const penBack = Math.abs(pos.z - b.minZ);
          const penFront = Math.abs(b.maxZ - pos.z);
          const m = Math.min(penLeft, penRight, penBack, penFront);
          if (m === penLeft) pos.x = b.minX - radius;
          else if (m === penRight) pos.x = b.maxX + radius;
          else if (m === penBack) pos.z = b.minZ - radius;
          else pos.z = b.maxZ + radius;
        }
      }
    }

    // 2. 垂直移動 (Y)
    const prevY = pos.y;
    pos.y += vel.y * dt;

    if (pos.y <= 0) {
      pos.y = 0;
      vel.y = 0;
      grounded = true;
    }

    for (let i = 0; i < this.solids.length; i++) {
      const b = this.solids[i];
      if (b.destroyed || b.isOBB) continue;

      if (
        pos.x + radius <= b.minX ||
        pos.x - radius >= b.maxX ||
        pos.z + radius <= b.minZ ||
        pos.z - radius >= b.maxZ
      ) {
        continue;
      }

      // 上面に着地
      if (vel.y <= 0 && prevY >= b.maxY - 0.15 && pos.y <= b.maxY) {
        pos.y = b.maxY;
        vel.y = 0;
        grounded = true;
      }
      // 天井に頭をぶつけた
      else if (vel.y > 0 && prevY + height <= b.minY + 0.15 && pos.y + height >= b.minY) {
        pos.y = b.minY - height;
        vel.y = 0;
      }
    }

    // OBBの最終垂直スナップ（斜めスロープからの着地・追従を安定化）
    for (let i = 0; i < this.solids.length; i++) {
      const b = this.solids[i];
      if (b.destroyed || !b.isOBB) continue;
      if (
        pos.x + radius < b.minX || pos.x - radius > b.maxX ||
        pos.z + radius < b.minZ || pos.z - radius > b.maxZ
      ) {
        continue;
      }
      if (this._snapCharacterToOBBTop(pos, vel, prevY, b)) {
        grounded = true;
      }
    }

    return grounded;
  }

  /**
   * 傾斜・任意角度OBB（斜めエスクード等）に対するキャラクター衝突解決。
   * 上面が傾斜している場合（normal.y > 0.45）はスロープとして滑らかに登れる。
   */
  _resolveCharacterOBB(pos, vel, radius, height, b) {
    let grounded = false;
    const sampleHeights = [0.45, 1.05, height - 0.32];
    const pWorld = this._tmpA;
    const pLocal = this._tmpB;
    const clamped = this._tmpC;
    const pushWorld = this._tmpD;
    const hx = b.halfExtents.x;
    const hy = b.halfExtents.y;
    const hz = b.halfExtents.z;

    for (let s = 0; s < sampleHeights.length; s++) {
      pWorld.set(pos.x, pos.y + sampleHeights[s], pos.z);
      pLocal.copy(pWorld).sub(b.center).applyQuaternion(b.invQuat);

      clamped.set(
        Math.max(-hx, Math.min(hx, pLocal.x)),
        Math.max(-hy, Math.min(hy, pLocal.y)),
        Math.max(-hz, Math.min(hz, pLocal.z))
      );

      const dx = pLocal.x - clamped.x;
      const dy = pLocal.y - clamped.y;
      const dz = pLocal.z - clamped.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq >= radius * radius) continue;

      let pushLen = 0;
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        pushLen = radius - dist;
        pushWorld.set(dx / dist, dy / dist, dz / dist);
      } else {
        // 内部に入り込んだ場合は最短面法線へ押し出し
        const px = hx - Math.abs(pLocal.x);
        const py = hy - Math.abs(pLocal.y);
        const pz = hz - Math.abs(pLocal.z);
        if (pz <= px && pz <= py) {
          pushWorld.set(0, 0, pLocal.z >= 0 ? 1 : -1);
          pushLen = pz + radius;
        } else if (px <= py) {
          pushWorld.set(pLocal.x >= 0 ? 1 : -1, 0, 0);
          pushLen = px + radius;
        } else {
          pushWorld.set(0, pLocal.y >= 0 ? 1 : -1, 0);
          pushLen = py + radius;
        }
      }

      pushWorld.applyQuaternion(b.quat).normalize();

      if (pushWorld.y > 0.45 && vel.y <= 2.2) {
        // 歩行可能なスロープ／上面：水平を止めずに上へ持ち上げる
        const lift = pushLen / Math.max(0.45, pushWorld.y);
        if (lift <= 0.95) {
          pos.y += Math.max(0.01, lift * 0.72);
          vel.y = Math.max(0, vel.y);
          grounded = true;
          continue;
        }
      }

      if (pushWorld.y < -0.55) {
        // 斜めカバーの裏面・天井面：頭ぶつけ＋水平押し出し
        pos.x += pushWorld.x * pushLen;
        pos.z += pushWorld.z * pushLen;
        if (vel.y > 0) vel.y = 0;
      } else {
        pos.x += pushWorld.x * pushLen;
        pos.z += pushWorld.z * pushLen;
      }
    }

    return grounded;
  }

  /**
   * 足元下向きレイで傾斜エスクード上面への着地・スロープ歩行を安定スナップする。
   */
  _snapCharacterToOBBTop(pos, vel, prevY, b) {
    if (vel.y > 1.8) return false;
    const probeTop = Math.max(prevY, pos.y) + 0.85;
    const maxDrop = probeTop - (pos.y - 0.25);
    if (maxDrop <= 0.05) return false;

    const rayO = this._tmpA.set(pos.x, probeTop, pos.z);
    const rayD = this._tmpB.set(0, -1, 0);
    const hit = this._intersectOBB(rayO, rayD, b, maxDrop);
    if (!hit || hit.normal.y <= 0.45) return false;

    const surfaceY = probeTop - hit.t;
    if (surfaceY <= pos.y + 0.85 && surfaceY >= pos.y - 0.28) {
      pos.y = surfaceY;
      vel.y = 0;
      return true;
    }
    return false;
  }

  /**
   * 3Dレイと全AABBの最近接交差を返す。
   * カメラ衝突・弾丸判定・視線(LOS)判定に使用。
   */
  raycast(origin, dir, maxDist = 100) {
    let bestT = maxDist;
    let bestSolid = null;
    const hitNormal = new THREE.Vector3();

    // 地面 (y = 0)
    if (dir.y < -0.0001) {
      const tFloor = -origin.y / dir.y;
      if (tFloor >= 0 && tFloor < bestT) {
        bestT = tFloor;
        bestSolid = { isFloor: true };
        hitNormal.set(0, 1, 0);
      }
    }

    // 外周壁
    const bnd = this.halfSize;
    if (Math.abs(dir.x) > 0.0001) {
      for (const wallX of [-bnd, bnd]) {
        const t = (wallX - origin.x) / dir.x;
        if (t > 0 && t < bestT) {
          const y = origin.y + dir.y * t;
          const z = origin.z + dir.z * t;
          if (y >= 0 && y <= this.wallHeight && Math.abs(z) <= bnd) {
            bestT = t;
            bestSolid = { isBoundary: true };
            hitNormal.set(wallX < 0 ? 1 : -1, 0, 0);
          }
        }
      }
    }
    if (Math.abs(dir.z) > 0.0001) {
      for (const wallZ of [-bnd, bnd]) {
        const t = (wallZ - origin.z) / dir.z;
        if (t > 0 && t < bestT) {
          const y = origin.y + dir.y * t;
          const x = origin.x + dir.x * t;
          if (y >= 0 && y <= this.wallHeight && Math.abs(x) <= bnd) {
            bestT = t;
            bestSolid = { isBoundary: true };
            hitNormal.set(0, 0, wallZ < 0 ? 1 : -1);
          }
        }
      }
    }

    // 各AABB / OBBブロック
    for (let i = 0; i < this.solids.length; i++) {
      const b = this.solids[i];
      if (b.destroyed) continue;

      if (b.isOBB) {
        const obbHit = this._intersectOBB(origin, dir, b, bestT);
        if (obbHit && obbHit.t < bestT) {
          bestT = obbHit.t;
          bestSolid = b;
          hitNormal.copy(obbHit.normal);
        }
        continue;
      }

      const t = this._intersectBox(origin, dir, b, bestT);
      if (t !== null && t < bestT) {
        bestT = t;
        bestSolid = b;
        // 法線を簡易推定
        const hx = origin.x + dir.x * t;
        const hy = origin.y + dir.y * t;
        const hz = origin.z + dir.z * t;
        const eps = 0.02;
        if (Math.abs(hx - b.minX) < eps) hitNormal.set(-1, 0, 0);
        else if (Math.abs(hx - b.maxX) < eps) hitNormal.set(1, 0, 0);
        else if (Math.abs(hy - b.minY) < eps) hitNormal.set(0, -1, 0);
        else if (Math.abs(hy - b.maxY) < eps) hitNormal.set(0, 1, 0);
        else if (Math.abs(hz - b.minZ) < eps) hitNormal.set(0, 0, -1);
        else hitNormal.set(0, 0, 1);
      }
    }

    if (!bestSolid) return null;

    return {
      distance: bestT,
      point: origin.clone().addScaledVector(dir, bestT),
      normal: hitNormal,
      solid: bestSolid,
    };
  }

  _intersectBox(o, d, b, maxT) {
    let tmin = 0;
    let tmax = maxT;

    if (Math.abs(d.x) < 1e-6) {
      if (o.x < b.minX || o.x > b.maxX) return null;
    } else {
      const inv = 1 / d.x;
      let t1 = (b.minX - o.x) * inv;
      let t2 = (b.maxX - o.x) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    if (Math.abs(d.y) < 1e-6) {
      if (o.y < b.minY || o.y > b.maxY) return null;
    } else {
      const inv = 1 / d.y;
      let t1 = (b.minY - o.y) * inv;
      let t2 = (b.maxY - o.y) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    if (Math.abs(d.z) < 1e-6) {
      if (o.z < b.minZ || o.z > b.maxZ) return null;
    } else {
      const inv = 1 / d.z;
      let t1 = (b.minZ - o.z) * inv;
      let t2 = (b.maxZ - o.z) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    return tmin >= 0 ? tmin : null;
  }

  /**
   * レイとOBB（任意回転・傾斜ボックス）の交差距離とワールド法線を返す。
   */
  _intersectOBB(origin, dir, b, maxT) {
    const localO = this._tmpC.copy(origin).sub(b.center).applyQuaternion(b.invQuat);
    const localD = this._tmpD.copy(dir).applyQuaternion(b.invQuat);
    const localBox = {
      minX: -b.halfExtents.x,
      maxX: b.halfExtents.x,
      minY: -b.halfExtents.y,
      maxY: b.halfExtents.y,
      minZ: -b.halfExtents.z,
      maxZ: b.halfExtents.z,
    };
    const t = this._intersectBox(localO, localD, localBox, maxT);
    if (t === null) return null;

    const hx = localO.x + localD.x * t;
    const hy = localO.y + localD.y * t;
    const hz = localO.z + localD.z * t;
    const dx = Math.abs(Math.abs(hx) - b.halfExtents.x);
    const dy = Math.abs(Math.abs(hy) - b.halfExtents.y);
    const dz = Math.abs(Math.abs(hz) - b.halfExtents.z);
    const normal = new THREE.Vector3();
    if (dx <= dy && dx <= dz) normal.set(hx >= 0 ? 1 : -1, 0, 0);
    else if (dy <= dx && dy <= dz) normal.set(0, hy >= 0 ? 1 : -1, 0);
    else normal.set(0, 0, hz >= 0 ? 1 : -1);
    normal.applyQuaternion(b.quat).normalize();
    return { t, normal };
  }

  /**
   * 2点間に遮蔽物がないか（Line of Sight）を判定する。
   */
  hasLineOfSight(from, to) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const dist = dir.length();
    if (dist < 0.05) return true;
    dir.divideScalar(dist);
    const hit = this.raycast(from, dir, dist - 0.1);
    return hit === null;
  }

  /**
   * 破壊可能な遮蔽物にダメージを与える（段階的黒ずみ・ヒビ発光・ヒット振動・即時消滅＆破片演出）。
   */
  damageSolid(solid, amount, scene, effects, hitPoint = null) {
    if (!solid || solid.destroyed || !solid.destructibleHp) return false;
    if (amount <= 0) return false;

    solid.destructibleHp = Math.max(0, solid.destructibleHp - amount);
    return this._applySolidVisualAndCollapse(solid, scene, effects, hitPoint);
  }

  /**
   * オンラインPvP用：送信側が確定した残HP・破壊フラグへ強制同期する。
   */
  syncSolidDamage(solid, damage, hpAfter, forceDestroyed, scene, effects) {
    if (!solid || solid.destroyed) return false;
    if (typeof hpAfter === 'number' && Number.isFinite(hpAfter)) {
      solid.destructibleHp = Math.max(0, Math.min(solid.destructibleHp || solid.maxHp, hpAfter));
    } else if (damage > 0) {
      solid.destructibleHp = Math.max(0, (solid.destructibleHp || 0) - damage);
    }
    if (forceDestroyed) solid.destructibleHp = 0;
    return this._applySolidVisualAndCollapse(solid, scene, effects, null);
  }

  _applySolidVisualAndCollapse(solid, scene, effects, hitPoint = null) {
    const ratio = Math.max(0, solid.destructibleHp / Math.max(1, solid.maxHp));

    // 未損傷時は共有マテリアルを使い、初被弾時のみ軽量クローンして独立したダメージ表現を適用
    if (!solid.isEscudo && !solid._matCloned) {
      if (solid.mesh && solid.mesh.material) {
        solid.mesh.material = solid.mesh.material.clone();
        solid._baseColor = solid.mesh.material.color ? solid.mesh.material.color.clone() : new THREE.Color(0xffffff);
      }
      if (solid.edgeMesh && solid.edgeMesh.material) {
        solid.edgeMesh.material = solid.edgeMesh.material.clone();
      }
      solid._matCloned = true;
    }

    const targetMat = solid.slabMat || (solid.mesh && solid.mesh.material);
    if (targetMat) {
      if (solid.isEscudo && targetMat.emissive) {
        if (ratio <= 0.32) {
          targetMat.emissive.setHex(0xff3b5c);
          targetMat.emissiveIntensity = 0.9;
        } else if (ratio <= 0.65) {
          targetMat.emissive.setHex(0xf59e0b);
          targetMat.emissiveIntensity = 0.7;
        } else {
          targetMat.emissive.setHex(0x38bdf8);
          targetMat.emissiveIntensity = 0.65;
        }
      } else {
        // 残りHPが減るほど焦げ・黒ずみ＋ヒビ割れ赤熱発光が強まる
        if (targetMat.color && solid._baseColor) {
          const shade = 0.38 + ratio * 0.62;
          targetMat.color.copy(solid._baseColor).multiplyScalar(shade);
        }
        if (targetMat.emissive) {
          targetMat.emissive.setHex(ratio <= 0.35 ? 0xff2e2e : 0xff7b29);
          targetMat.emissiveIntensity = 0.16 + (1 - ratio) * 0.62;
        }
        if (solid.edgeMesh && solid.edgeMesh.material && solid.edgeMesh.material.color) {
          solid.edgeMesh.material.color.setHex(ratio <= 0.35 ? 0xff3b5c : 0xf59e0b);
          solid.edgeMesh.material.opacity = Math.min(1, 0.78 + (1 - ratio) * 0.22);
        }
      }
    }

    // エスクード頭上3D耐久バーの更新
    if (solid.hpBarFill) {
      solid.hpBarFill.scale.x = Math.max(0.001, ratio);
      solid.hpBarFill.position.x = -(1 - ratio) * 1.1;
      if (solid.hpBarFill.material && solid.hpBarFill.material.color) {
        solid.hpBarFill.material.color.setHex(ratio <= 0.32 ? 0xff3b5c : ratio <= 0.65 ? 0xf59e0b : 0x38e8ff);
      }
    }

    if (solid.destructibleHp <= 0) {
      solid.destroyed = true;
      solid.shakeTimer = 0;
      if (solid.mesh) {
        if (solid.mesh.castShadow) this.shadowDirty = true;
        solid.mesh.visible = false;
        if (solid.mesh.parent) solid.mesh.parent.remove(solid.mesh);
        else if (scene) scene.remove(solid.mesh);
      }
      if (solid.edgeMesh) {
        solid.edgeMesh.visible = false;
        if (solid.edgeMesh.parent) solid.edgeMesh.parent.remove(solid.edgeMesh);
        else if (scene) scene.remove(solid.edgeMesh);
      }
      if (effects) {
        const center = new THREE.Vector3(
          (solid.minX + solid.maxX) * 0.5,
          (solid.minY + solid.maxY) * 0.5,
          (solid.minZ + solid.maxZ) * 0.5
        );
        effects.spawnWallShatter(
          center,
          solid.color || 0x94a3b8,
          solid.w || (solid.maxX - solid.minX),
          solid.h || (solid.maxY - solid.minY),
          solid.d || (solid.maxZ - solid.minZ),
          solid.tier || 'medium'
        );
      }
      return true;
    }

    // 被弾時の軽い振動＋破片チップ火花
    if (!solid.isEscudo && typeof solid.baseX === 'number') {
      if (solid.shakeTimer <= 0) this._shakingSolids.push(solid);
      solid.shakeTimer = 0.16;
      solid.shakeAmp = solid.tier === 'large' ? 0.14 : 0.09;
    }
    if (effects && effects.spawnWallHitChips) {
      const chipPos = hitPoint || new THREE.Vector3(
        (solid.minX + solid.maxX) * 0.5,
        (solid.minY + solid.maxY) * 0.5,
        (solid.minZ + solid.maxZ) * 0.5
      );
      effects.spawnWallHitChips(chipPos, solid.color || 0x94a3b8);
    }
    return false;
  }
}
