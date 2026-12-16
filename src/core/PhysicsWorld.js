import * as THREE from 'three';
import { PHYSICS } from '../config/constants.js';

/**
 * 軽量AABB衝突・段差登り・レイキャスト・視線(LOS)判定・破壊可能ブロック管理。
 * 60fps維持のため、純粋な数学AABB判定で高速に処理する。
 */
export class PhysicsWorld {
  constructor() {
    this.solids = [];
    this.halfSize = 42;
    this.wallHeight = 10;
  }

  reset(mapSize, wallHeight) {
    this.solids = [];
    this.halfSize = mapSize / 2;
    this.wallHeight = wallHeight;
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

    // 水平AABB押し戻し（低い段差はステップアップ可能）
    const stepUpMax = 0.85;
    for (let i = 0; i < this.solids.length; i++) {
      const b = this.solids[i];
      if (b.destroyed) continue;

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
      if (b.destroyed) continue;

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

    return grounded;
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

    // 各AABBブロック
    for (let i = 0; i < this.solids.length; i++) {
      const b = this.solids[i];
      if (b.destroyed) continue;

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
   * 破壊可能な遮蔽物にダメージを与える。
   */
  damageSolid(solid, amount, scene, effects) {
    if (!solid || solid.destroyed || !solid.destructibleHp) return false;
    solid.destructibleHp = Math.max(0, solid.destructibleHp - amount);
    const ratio = Math.max(0, solid.destructibleHp / Math.max(1, solid.maxHp));

    // エスクードまたは通常破壊可能壁のダメージ発光・色変化
    const targetMat = solid.slabMat || (solid.mesh && solid.mesh.material);
    if (targetMat && targetMat.emissive) {
      if (solid.isEscudo) {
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
        targetMat.emissive.setHex(0xff7b29);
        targetMat.emissiveIntensity = 0.25 + (1 - ratio) * 0.55;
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
      if (solid.mesh) scene.remove(solid.mesh);
      if (solid.edgeMesh) scene.remove(solid.edgeMesh);
      if (effects) {
        const center = new THREE.Vector3(
          (solid.minX + solid.maxX) * 0.5,
          (solid.minY + solid.maxY) * 0.5,
          (solid.minZ + solid.maxZ) * 0.5
        );
        effects.spawnWallShatter(center, solid.color || 0x94a3b8);
      }
      return true;
    }
    return false;
  }
}
