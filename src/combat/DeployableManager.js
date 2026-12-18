import * as THREE from 'three';
import { COMBAT_CONFIG } from '../config/constants.js';

/**
 * 設置型トリガー（エスクード物理盾・スパイダー立体ワイヤー陣）の生成・寿命・毎フレーム更新を管理する専用モジュール。
 */
export class DeployableManager {
  constructor(scene, physics) {
    this.scene = scene;
    this.physics = physics;
    this.escudos = [];
    this.wireZones = [];
  }

  clear() {
    for (const e of this.escudos) {
      if (e.solid) e.solid.destroyed = true;
      if (e.mesh) this.scene.remove(e.mesh);
    }
    this.escudos = [];
    for (const z of this.wireZones) {
      if (z.mesh) this.scene.remove(z.mesh);
    }
    this.wireZones = [];
  }

  spawnEscudoWall(ownerId, team, pos, yaw, def, modeId = 'vertical') {
    const maxActive = def.maxActive || 2;
    const owned = this.escudos.filter((e) => e.ownerId === ownerId && !e.solid.destroyed);
    while (owned.length >= maxActive) {
      const oldest = owned.shift();
      this.removeEscudo(oldest);
    }

    const mode = (def.modes && def.modes.find((m) => m.id === modeId)) || (def.modes && def.modes[0]) || {
      id: 'vertical',
      tiltDeg: 0,
      length: 2.85,
      thickness: 0.56,
    };

    const w = 3.4;
    const h = mode.length || 2.85;
    const d = mode.thickness || 0.56;
    const tiltRad = ((mode.tiltDeg || 0) * Math.PI) / 180;
    const sink = tiltRad !== 0 ? 0.16 : 0;
    const baseY = Math.max(0, pos.y);
    const anchor = new THREE.Vector3(pos.x, baseY, pos.z);

    // 任意の水平向き(yaw)＋垂直/斜め傾斜(tiltRad)のOBB姿勢を構築
    const euler = new THREE.Euler(tiltRad, yaw, 0, 'YXZ');
    const quat = new THREE.Quaternion().setFromEuler(euler);
    const invQuat = quat.clone().invert();
    const halfExtents = new THREE.Vector3(w * 0.5, h * 0.5, d * 0.5);
    const center = new THREE.Vector3(0, h * 0.5 - sink, 0).applyQuaternion(quat).add(anchor);
    const topWorld = new THREE.Vector3(0, h - sink, 0).applyQuaternion(quat).add(anchor);

    // 回転OBBを包むワールドAABBを算出（広域判定・破壊時エフェクト中心に使用）
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    const corner = new THREE.Vector3();
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          corner.set(sx * halfExtents.x, sy * halfExtents.y, sz * halfExtents.z)
            .applyQuaternion(quat)
            .add(center);
          if (corner.x < minX) minX = corner.x;
          if (corner.x > maxX) maxX = corner.x;
          if (corner.y < minY) minY = corner.y;
          if (corner.y > maxY) maxY = corner.y;
          if (corner.z < minZ) minZ = corner.z;
          if (corner.z > maxZ) maxZ = corner.z;
        }
      }
    }

    const rootGroup = new THREE.Group();
    rootGroup.position.copy(anchor);

    const pivotGroup = new THREE.Group();
    pivotGroup.quaternion.copy(quat);
    pivotGroup.scale.set(1, 0.05, 1);

    const slabGeo = new THREE.BoxGeometry(w, h, d);
    const slabMat = new THREE.MeshStandardMaterial({
      color: 0x0f2d4a,
      emissive: new THREE.Color(0x1680b8),
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.55,
    });
    const slab = new THREE.Mesh(slabGeo, slabMat);
    slab.position.set(0, h * 0.5 - sink, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(slabGeo),
      new THREE.LineBasicMaterial({ color: 0x7ef0ff })
    );
    slab.add(edge);
    pivotGroup.add(slab);

    // エスクード頭上の3D耐久値バー（斜め展開時も水平で見やすく表示）
    const hpBarGroup = new THREE.Group();
    hpBarGroup.position.copy(topWorld).sub(anchor);
    hpBarGroup.position.y += 0.32;
    hpBarGroup.rotation.y = yaw;
    const barBg = new THREE.Mesh(
      new THREE.BoxGeometry(2.26, 0.16, 0.08),
      new THREE.MeshBasicMaterial({ color: 0x050b16, transparent: true, opacity: 0.82 })
    );
    const hpBarFill = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.11, 0.10),
      new THREE.MeshBasicMaterial({ color: 0x38e8ff })
    );
    hpBarGroup.add(barBg, hpBarFill);
    rootGroup.add(pivotGroup, hpBarGroup);

    this.scene.add(rootGroup);

    const wallHp = def.wallHp || 110;
    const solid = {
      isOBB: true,
      center,
      halfExtents,
      quat,
      invQuat,
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
      color: 0x38bdf8,
      isEscudo: true,
      escudoModeId: mode.id,
      slabMat,
      hpBarFill,
      destructibleHp: wallHp,
      maxHp: wallHp,
      destroyed: false,
      mesh: rootGroup,
    };
    this.physics.addSolid(solid);
    this.escudos.push({
      ownerId,
      team,
      solid,
      mesh: rootGroup,
      pivot: pivotGroup,
      life: def.duration || 18,
      riseT: 0,
      baseY,
      height: h,
    });
  }

  removeEscudo(entry) {
    if (!entry) return;
    entry.solid.destroyed = true;
    if (entry.mesh) this.scene.remove(entry.mesh);
    const idx = this.escudos.indexOf(entry);
    if (idx >= 0) this.escudos.splice(idx, 1);
  }

  spawnSpiderZone(ownerId, team, centerPos, def) {
    const maxActive = def.maxActive || 3;
    const owned = this.wireZones.filter((z) => z.ownerId === ownerId);
    while (owned.length >= maxActive) {
      const oldest = owned.shift();
      this.removeWireZone(oldest);
    }

    const r = def.radius || 4.6;
    const meshGroup = new THREE.Group();
    meshGroup.position.set(centerPos.x, Math.max(0.05, centerPos.y), centerPos.z);

    // 立体ワイヤー陣の張られた光線群（玉狛ワイヤー演出）
    const wireMat = new THREE.LineBasicMaterial({
      color: 0xd8b4fe,
      transparent: true,
      opacity: 0.78,
    });
    const pts = [];
    for (let i = 0; i < 12; i++) {
      const a1 = (i / 12) * Math.PI * 2;
      const a2 = a1 + 1.85 + (i % 3) * 0.45;
      const h1 = 0.25 + (i % 4) * 0.45;
      const h2 = 0.35 + ((i + 2) % 4) * 0.45;
      pts.push(
        new THREE.Vector3(Math.cos(a1) * r, h1, Math.sin(a1) * r),
        new THREE.Vector3(Math.cos(a2) * r, h2, Math.sin(a2) * r)
      );
    }
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    meshGroup.add(new THREE.LineSegments(lineGeo, wireMat));

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.14, r, 28),
      new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    meshGroup.add(ring);
    this.scene.add(meshGroup);

    this.wireZones.push({
      ownerId,
      team,
      center: centerPos.clone(),
      radius: r,
      life: def.duration || 20,
      mesh: meshGroup,
    });
  }

  removeWireZone(zone) {
    if (!zone) return;
    if (zone.mesh) this.scene.remove(zone.mesh);
    const idx = this.wireZones.indexOf(zone);
    if (idx >= 0) this.wireZones.splice(idx, 1);
  }

  /**
   * エスクードのせり上がり＆寿命管理・スパイダーワイヤー陣の敵減速/味方加速を毎フレーム更新。
   */
  update(dt, fighters) {
    for (let i = this.escudos.length - 1; i >= 0; i--) {
      const e = this.escudos[i];
      if (e.solid.destroyed) {
        this.escudos.splice(i, 1);
        continue;
      }
      e.riseT = Math.min(1, e.riseT + dt * 6.5);
      const scaleY = 0.05 + 0.95 * (1 - Math.pow(1 - e.riseT, 3));
      if (e.pivot) {
        e.pivot.scale.set(1, scaleY, 1);
      } else {
        e.mesh.scale.set(1, scaleY, 1);
        e.mesh.position.y = e.baseY + (e.height * scaleY) * 0.5;
      }
      e.life -= dt;
      if (e.life <= 0) {
        this.removeEscudo(e);
      }
    }

    for (let i = this.wireZones.length - 1; i >= 0; i--) {
      const z = this.wireZones[i];
      z.life -= dt;
      if (z.life <= 0) {
        this.removeWireZone(z);
        continue;
      }
      for (const f of fighters) {
        if (!f.alive) continue;
        const dx = f.position.x - z.center.x;
        const dz = f.position.z - z.center.z;
        if (dx * dx + dz * dz <= z.radius * z.radius && Math.abs(f.position.y - z.center.y) < 3.4) {
          if (f.team === z.team) {
            f.wireSpeedMult = Math.max(f.wireSpeedMult, COMBAT_CONFIG.WIRE_ALLY_SPEED_MULT);
          } else {
            f.wireSpeedMult = Math.min(f.wireSpeedMult, COMBAT_CONFIG.WIRE_ENEMY_SPEED_MULT);
          }
        }
      }
    }
  }
}
