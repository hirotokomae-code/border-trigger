import * as THREE from 'three';
import { TEAMS } from '../config/constants.js';
import { ProceduralTextures } from './ProceduralTextures.js';

/**
 * Bloom対応の高品質VFXシステム。
 * 斬撃光トレイル・ソフトグロースプライト・動的フラッシュ光源プール・
 * 緑ハニカム波紋・オレンジトリオン漏出・メテオラ爆炎・大迫力ベイルアウト演出を管理する。
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.cubeGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    this.glowTex = ProceduralTextures.softGlowSprite();
    this.dynamicLightsEnabled = true;

    // 戦闘時の動的フラッシュ照明プール（visibleを切り替えずintensity=0管理にすることでThree.jsシェーダー再コンパイルスパイクを完全防止！）
    this.lightPool = [];
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0x38d9ff, 0, 18, 1.8);
      light.visible = true;
      this.scene.add(light);
      this.lightPool.push({ light, age: 0, life: 0, peak: 0 });
    }
    this._lightCursor = 0;

    // 高頻度パーティクル（火花・斬撃粒子・トレイル・鉛弾破片・瓦礫デブリ・爆煙等）用オブジェクトプール（220体）
    // 都度 new Mesh / new Material / scene.add-remove を行わず GC スパイクを完全防止
    this.cubePool = [];
    for (let i = 0; i < 220; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.cubeGeo, mat);
      mesh.visible = false;
      this.cubePool.push({
        mesh,
        mat,
        active: false,
        age: 0,
        life: 0.3,
        vel: new THREE.Vector3(),
        gravity: 0,
        rotX: 0,
        rotY: 0,
        baseScale: 1,
        scaleX: 1,
        scaleY: 1,
        scaleZ: 1,
        shrink: true,
        bounceFloor: false,
        baseOpacity: 0.95,
      });
    }
    this._cubeCursor = 0;

    // 障害物へ貼り付くレッドバレット鉛の重り（共有ジオメトリ・マテリアルで軽量描画、最大16個）
    this._leadWeightGeo = new THREE.BoxGeometry(0.50, 0.50, 0.50);
    this._leadWeightEdgeGeo = new THREE.EdgesGeometry(this._leadWeightGeo);
    this._leadWeightMat = new THREE.MeshLambertMaterial({
      color: 0x16141f,
      emissive: new THREE.Color(0x2d1646),
      emissiveIntensity: 0.55,
    });
    this._leadWeightEdgeMat = new THREE.LineBasicMaterial({
      color: 0x7c3aed,
      transparent: true,
      opacity: 0.8,
    });
    this._leadObstacleWeights = [];
  }

  _spawnPooledCube(pos, colorHex, opts = {}) {
    // 空きスロット探索（満杯ならリングバッファ最古を再利用）
    let slot = null;
    for (let i = 0; i < this.cubePool.length; i++) {
      const idx = (this._cubeCursor + i) % this.cubePool.length;
      if (!this.cubePool[idx].active) {
        slot = this.cubePool[idx];
        this._cubeCursor = (idx + 1) % this.cubePool.length;
        break;
      }
    }
    if (!slot) {
      slot = this.cubePool[this._cubeCursor];
      this._cubeCursor = (this._cubeCursor + 1) % this.cubePool.length;
    }

    if (!slot.mesh.parent) {
      this.scene.add(slot.mesh);
    }
    slot.active = true;
    slot.age = 0;
    slot.life = opts.life ?? 0.34;
    slot.vel.set(opts.vx ?? 0, opts.vy ?? 0, opts.vz ?? 0);
    slot.gravity = opts.gravity ?? 0;
    slot.rotX = opts.rotX ?? 8;
    slot.rotY = opts.rotY ?? 6;
    slot.baseScale = opts.scale ?? 1;
    slot.scaleX = opts.scaleX ?? slot.baseScale;
    slot.scaleY = opts.scaleY ?? slot.baseScale;
    slot.scaleZ = opts.scaleZ ?? slot.baseScale;
    slot.shrink = opts.shrink !== false;
    slot.bounceFloor = Boolean(opts.bounceFloor);
    slot.baseOpacity = opts.opacity ?? 0.95;

    slot.mat.color.setHex(colorHex).multiplyScalar(opts.emissiveBoost ?? 1.4);
    slot.mat.opacity = slot.baseOpacity;
    slot.mat.blending = opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    slot.mat.depthWrite = !opts.additive;
    slot.mesh.position.copy(pos);
    slot.mesh.rotation.set(0, 0, 0);
    slot.mesh.scale.set(slot.scaleX, slot.scaleY, slot.scaleZ);
    slot.mesh.visible = true;
  }

  setDynamicLightsEnabled(enabled) {
    this.dynamicLightsEnabled = Boolean(enabled);
    if (!this.dynamicLightsEnabled) {
      for (const slot of this.lightPool) {
        slot.light.intensity = 0;
        slot.life = 0;
      }
    }
  }

  spawnDynamicLight(pos, color, intensity = 16, distance = 18, life = 0.18) {
    if (!this.dynamicLightsEnabled) return;
    const slot = this.lightPool[this._lightCursor % this.lightPool.length];
    this._lightCursor++;
    slot.light.position.copy(pos);
    slot.light.color.setHex(color);
    slot.light.distance = distance;
    slot.light.intensity = intensity;
    slot.peak = intensity;
    slot.age = 0;
    slot.life = life;
  }

  clear() {
    for (const item of this.items) {
      this.scene.remove(item.mesh);
      if (item.disposeGeo && item.mesh.geometry) item.mesh.geometry.dispose();
      if (item.mesh.material && typeof item.mesh.material.dispose === 'function') item.mesh.material.dispose();
    }
    this.items = [];
    for (const slot of this.cubePool) {
      slot.active = false;
      slot.mesh.visible = false;
      if (slot.mesh.parent) this.scene.remove(slot.mesh);
    }
    for (const slot of this.lightPool) {
      slot.light.intensity = 0;
      slot.life = 0;
    }
    for (const w of this._leadObstacleWeights) {
      if (w.group && w.group.parent) w.group.parent.remove(w.group);
    }
    this._leadObstacleWeights = [];
  }

  /**
   * 弧月・スコーピオンの多層発光斬撃トレイル＆粒子
   */
  spawnSlashArc(origin, yaw, pitch, range, arcDeg, color, isHeavy = false) {
    const rad = (arcDeg * Math.PI) / 180;
    const innerR = Math.max(0.42, range * (isHeavy ? 0.30 : 0.45));
    const outerR = range * (isHeavy ? 1.15 : 0.98);
    const tiltZ = (Math.random() - 0.5) * 0.55;

    // 外殻発光アーク（彩度を保ちつつ白飛びさせないバランス）
    const outerGeo = new THREE.RingGeometry(innerR, outerR, 24, 1, Math.PI * 0.5 - rad * 0.5, rad);
    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(isHeavy ? 1.45 : 1.25),
      transparent: true,
      opacity: isHeavy ? 0.80 : 0.68,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    outerMesh.position.copy(origin);
    outerMesh.rotation.order = 'YXZ';
    outerMesh.rotation.y = yaw;
    outerMesh.rotation.x = -Math.PI / 2 + pitch * 0.35;
    outerMesh.rotation.z = tiltZ;
    this.scene.add(outerMesh);

    this.items.push({
      mesh: outerMesh,
      age: 0,
      life: isHeavy ? 0.38 : 0.24,
      disposeGeo: true,
      update: (it, _dt, t) => {
        const s = 0.88 + t * (isHeavy ? 0.55 : 0.32);
        it.mesh.scale.setScalar(s);
        it.mesh.material.opacity = (1 - t) * (isHeavy ? 0.92 : 0.78);
      },
    });

    // 白熱コア刃エッジ（スラッシュの鋭さを演出）
    const coreGeo = new THREE.RingGeometry(outerR * 0.88, outerR * 1.0, 24, 1, Math.PI * 0.5 - rad * 0.46, rad * 0.92);
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xcffafe).multiplyScalar(1.45),
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.copy(origin);
    coreMesh.rotation.copy(outerMesh.rotation);
    this.scene.add(coreMesh);

    this.items.push({
      mesh: coreMesh,
      age: 0,
      life: isHeavy ? 0.28 : 0.16,
      disposeGeo: true,
      update: (it, _dt, t) => {
        it.mesh.scale.setScalar(0.92 + t * 0.45);
        it.mesh.material.opacity = (1 - t) * 0.95;
      },
    });

    // 斬撃軌道に沿って飛び散る光の粒子
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const moteCount = isHeavy ? 12 : 6;
    for (let i = 0; i < moteCount; i++) {
      const a = (i / Math.max(1, moteCount - 1) - 0.5) * rad;
      const p = origin
        .clone()
        .addScaledVector(fwd, Math.cos(a) * range * 0.85)
        .addScaledVector(right, Math.sin(a) * range * 0.85);
      p.y += (Math.random() - 0.5) * 0.4;
      this._spawnSingleMote(p, color, 0.28 + Math.random() * 0.15, 0.75);
    }
  }

  /**
   * 両手スコーピオン連結「マンティス」のしなる超伸縮エメラルド結晶鞭＆広範囲斬撃演出
   */
  spawnMantisWhip(origin, yaw, pitch, range = 9.5, arcDeg = 108, swingSign = 1) {
    this.spawnDynamicLight(origin, 0x22ff99, 26, 20, 0.26);

    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const rad = (arcDeg * Math.PI) / 180;

    // 1. 広範囲エメラルド鎌アーク（外殻＋白熱コア）
    const outerGeo = new THREE.RingGeometry(range * 0.28, range * 1.04, 30, 1, Math.PI * 0.5 - rad * 0.5, rad);
    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x22ff99).multiplyScalar(1.48),
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    outerMesh.position.copy(origin);
    outerMesh.rotation.order = 'YXZ';
    outerMesh.rotation.y = yaw;
    outerMesh.rotation.x = -Math.PI / 2 + pitch * 0.35;
    outerMesh.rotation.z = swingSign * 0.16;
    this.scene.add(outerMesh);

    this.items.push({
      mesh: outerMesh,
      age: 0,
      life: 0.42,
      disposeGeo: true,
      update: (it, _dt, t) => {
        it.mesh.scale.setScalar(0.86 + t * 0.32);
        it.mesh.material.opacity = (1 - t) * 0.84;
      },
    });

    // 2. しなって回り込むS字状の結晶鞭ブレード（マンティス特有の柔軟連結刃）
    const pts = [];
    const segs = 12;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const dist = 0.55 + u * (range * 0.98);
      // 根元から外へ膨らみ、先端が鎌のように内側へ鋭くフックする曲線
      const curveLat = Math.sin(u * Math.PI * 1.35) * range * 0.22 * swingSign;
      const curveY = Math.sin(u * Math.PI) * 0.35 + u * Math.sin(pitch) * range * 0.45;
      const p = origin
        .clone()
        .addScaledVector(fwd, dist)
        .addScaledVector(right, curveLat);
      p.y += curveY;
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const whipGeo = new THREE.TubeGeometry(curve, 24, 0.11, 6, false);
    const whipMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xa7ffdf).multiplyScalar(1.55),
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const whipMesh = new THREE.Mesh(whipGeo, whipMat);
    this.scene.add(whipMesh);

    this.items.push({
      mesh: whipMesh,
      age: 0,
      life: 0.34,
      disposeGeo: true,
      update: (it, _dt, t) => {
        it.mesh.material.opacity = (1 - t) * 0.96;
      },
    });

    // 3. 鞭の軌跡に沿って飛び散る結晶パーティクル
    for (let i = 0; i < 16; i++) {
      const a = (i / 15 - 0.5) * rad;
      const r = range * (0.45 + Math.random() * 0.55);
      const p = origin
        .clone()
        .addScaledVector(fwd, Math.cos(a) * r)
        .addScaledVector(right, Math.sin(a) * r);
      p.y += (Math.random() - 0.5) * 0.55;
      this._spawnSingleMote(p, i % 2 === 0 ? 0x22ff99 : 0xc8ffea, 0.34 + Math.random() * 0.18, 0.85);
    }
  }

  _spawnSingleMote(pos, color, life = 0.35, scale = 0.7) {
    this._spawnPooledCube(pos, color, {
      life,
      scale,
      emissiveBoost: 1.8,
      vx: (Math.random() - 0.5) * 4.5,
      vy: Math.random() * 2.8 + 0.5,
      vz: (Math.random() - 0.5) * 4.5,
      rotX: 9,
      rotY: 7,
      opacity: 0.95,
    });
  }

  /**
   * 高速ステップ時のバーストリング
   */
  spawnStepBurst(pos, team) {
    const color = team === TEAMS.ALLY ? 0x34f5a8 : 0xff6b81;
    const geo = new THREE.RingGeometry(0.25, 0.58, 18);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.8),
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.rotation.x = -Math.PI / 2;
    this.scene.add(mesh);

    this.items.push({
      mesh,
      age: 0,
      life: 0.30,
      disposeGeo: true,
      update: (it, _dt, t) => {
        it.mesh.scale.setScalar(1 + t * 2.5);
        it.mesh.material.opacity = (1 - t) * 0.85;
      },
    });
  }

  /**
   * ステップ／スラスター時の半透明シルエット残像メッシュ
   */
  spawnAfterimage(pos, yaw, team, isThruster = false) {
    const color = isThruster ? 0x38d9ff : team === TEAMS.ALLY ? 0x26e29c : 0xff4d6d;
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.25),
      transparent: true,
      opacity: isThruster ? 0.52 : 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.55, 4, 8), mat);
    torso.position.y = 1.18;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), mat);
    head.position.y = 1.66;
    group.add(torso, head);
    group.position.copy(pos);
    group.rotation.y = yaw;
    this.scene.add(group);

    this.items.push({
      mesh: group,
      age: 0,
      life: isThruster ? 0.30 : 0.22,
      update: (it, _dt, t) => {
        mat.opacity = (1 - t) * (isThruster ? 0.52 : 0.36);
        it.mesh.scale.setScalar(1 + t * 0.08);
      },
    });
  }

  /**
   * レイガスト「スラスター」の青白いジェット噴射炎＆光条バーニア演出
   */
  spawnThrusterJet(pos, moveDir, lightBurst = false) {
    if (!lightBurst) {
      this.spawnDynamicLight(pos, 0x38d9ff, 22, 16, 0.22);
    }

    const backDir = moveDir.clone().negate().normalize();
    const count = lightBurst ? 3 : 9;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(i % 2 === 0 ? 0x38d9ff : 0xe0f8ff).multiplyScalar(1.55),
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.cubeGeo, mat);
      mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.55,
        pos.y + (Math.random() - 0.5) * 0.55,
        pos.z + (Math.random() - 0.5) * 0.55
      );
      mesh.scale.set(0.55, 0.55, 1.8);
      mesh.lookAt(mesh.position.clone().add(backDir));
      const vel = backDir
        .clone()
        .multiplyScalar(12 + Math.random() * 10)
        .add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3));
      this.scene.add(mesh);

      this.items.push({
        mesh,
        vel,
        age: 0,
        life: 0.24 + Math.random() * 0.12,
        update: (it, dt, t) => {
          it.mesh.position.addScaledVector(it.vel, dt);
          it.mesh.material.opacity = (1 - t) * 0.9;
          it.mesh.scale.setScalar(Math.max(0.1, 1 - t * 0.8));
        },
      });
    }
  }

  /**
   * ハウンド追尾弾の曲線軌道に残る黄金色の光の軌跡ドット
   */
  spawnHoundTrailDot(pos, color = 0xffb84d) {
    const mat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: new THREE.Color(color).multiplyScalar(1.35),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(pos);
    sp.scale.set(0.32, 0.32, 1);
    this.scene.add(sp);

    this.items.push({
      mesh: sp,
      age: 0,
      life: 0.26,
      update: (it, _dt, t) => {
        const s = 0.32 * (1 - t * 0.75);
        it.mesh.scale.set(s, s, 1);
        it.mesh.material.opacity = (1 - t) * 0.72;
      },
    });
  }

  /**
   * グラスホッパー：鮮烈な黄緑色に発光する六角形ジャンプパッド＆拡散波紋
   */
  spawnGrasshopperPad(pos) {
    this.spawnDynamicLight(pos, 0x84ff2e, 14, 10, 0.25);

    const group = new THREE.Group();
    const padGeo = new THREE.CylinderGeometry(0.95, 0.95, 0.06, 6);
    const padMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x84ff2e).multiplyScalar(1.35),
      transparent: true,
      opacity: 0.76,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(padGeo),
      new THREE.LineBasicMaterial({ color: 0xeeffbf })
    );
    const waveRing = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.15, 6),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xb6ff4d).multiplyScalar(1.4),
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    waveRing.rotation.x = -Math.PI / 2;
    group.add(new THREE.Mesh(padGeo, padMat), edge, waveRing);
    group.position.copy(pos);
    this.scene.add(group);

    this.items.push({
      mesh: group,
      age: 0,
      life: 0.65,
      update: (it, dt, t) => {
        it.mesh.rotation.y += 2.6 * dt;
        waveRing.scale.setScalar(1 + t * 2.2);
        waveRing.material.opacity = (1 - t) * 0.9;
        padMat.opacity = (1 - t) * 0.76;
      },
    });
  }

  /**
   * メテオラ：巨大な光のドーム爆発＋衝撃波リング＋上昇する爆煙パーティクル
   */
  spawnExplosion(center, radius = 5.4) {
    this.spawnDynamicLight(center, 0xff2a6d, 38, 28, 0.40);

    // 半球ドーム状の高輝度エネルギー爆発
    const domeGeo = new THREE.SphereGeometry(0.6, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.65);
    const domeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xe11d48).multiplyScalar(1.55),
      transparent: true,
      opacity: 0.80,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.set(center.x, Math.max(0.05, center.y - 0.5), center.z);
    this.scene.add(dome);

    this.items.push({
      mesh: dome,
      age: 0,
      life: 0.48,
      disposeGeo: true,
      update: (it, _dt, t) => {
        const s = 0.8 + t * (radius / 0.6);
        it.mesh.scale.setScalar(s);
        it.mesh.material.opacity = (1 - t) * 0.8;
      },
    });

    // 衝撃波リング
    const ringGeo = new THREE.RingGeometry(0.4, 0.95, 28);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff9e4d).multiplyScalar(1.6),
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(center.x, Math.max(0.15, center.y), center.z);
    ring.rotation.x = -Math.PI / 2;
    this.scene.add(ring);

    this.items.push({
      mesh: ring,
      age: 0,
      life: 0.50,
      disposeGeo: true,
      update: (it, _dt, t) => {
        it.mesh.scale.setScalar(1 + t * radius * 1.25);
        it.mesh.material.opacity = (1 - t) * 0.9;
      },
    });

    // 上昇する爆煙パーティクル（ソフトグロースプライト）
    for (let i = 0; i < 8; i++) {
      const smokeMat = new THREE.SpriteMaterial({
        map: this.glowTex,
        color: i % 2 === 0 ? 0x5c2434 : 0xff7b4d,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const smoke = new THREE.Sprite(smokeMat);
      smoke.position.set(
        center.x + (Math.random() - 0.5) * 2.4,
        center.y + Math.random() * 1.2,
        center.z + (Math.random() - 0.5) * 2.4
      );
      const baseS = 1.6 + Math.random() * 1.6;
      smoke.scale.set(baseS, baseS, 1);
      const vy = 2.6 + Math.random() * 3.0;
      this.scene.add(smoke);
      this.items.push({
        mesh: smoke,
        age: 0,
        life: 0.72 + Math.random() * 0.28,
        update: (it, dt, t) => {
          it.mesh.position.y += vy * dt;
          const s = baseS * (1 + t * 1.1);
          it.mesh.scale.set(s, s, 1);
          it.mesh.material.opacity = (1 - t) * 0.65;
        },
      });
    }

    this.spawnHitSpark(center, 0xff4d79, 14);
  }

  /**
   * 旋空弧月：超長リーチ（15m級）の伸長エネルギー刃＋扇状巨大光波
   */
  spawnSenkuSlash(origin, yaw, pitch, range = 15.5, arcDeg = 85) {
    this.spawnDynamicLight(origin, 0x38e8ff, 26, 24, 0.28);
    this.spawnSlashArc(origin, yaw, pitch, range, arcDeg, 0x38e8ff, true);

    const beamGeo = new THREE.BoxGeometry(0.32, 0.24, range);
    const beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xe6fbff).multiplyScalar(2.4),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    const fwd = new THREE.Vector3(-Math.sin(yaw), Math.sin(pitch) * 0.3, -Math.cos(yaw)).normalize();
    beam.position.copy(origin).addScaledVector(fwd, range * 0.5);
    beam.rotation.order = 'YXZ';
    beam.rotation.y = yaw;
    this.scene.add(beam);

    this.items.push({
      mesh: beam,
      age: 0,
      life: 0.40,
      disposeGeo: true,
      update: (it, _dt, t) => {
        it.mesh.scale.set(1 + t * 3.0, 1 - t * 0.65, 1);
        it.mesh.material.opacity = (1 - t) * 0.96;
      },
    });
  }

  /**
   * スナイパー狙撃ビーム：瞬間エネルギー閃光＋位置特定可能な1.8秒残る太めの白い弾道トレイル
   */
  spawnSniperBeam(from, to, color = 0xf43f5e) {
    const dist = from.distanceTo(to);
    if (dist < 0.1) return;

    const createRay = (radius, col, mult, life, baseOpacity = 0.96, slowFade = false) => {
      const geo = new THREE.CylinderGeometry(radius, radius, dist, 8);
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(col).multiplyScalar(mult),
        transparent: true,
        opacity: baseOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(from).lerp(to, 0.5);
      mesh.lookAt(to);
      this.scene.add(mesh);

      this.items.push({
        mesh,
        age: 0,
        life,
        disposeGeo: true,
        update: (it, _dt, t) => {
          if (slowFade) {
            // 発砲後しばらく太く白く残り、1.8秒かけて位置バレ用の煙状トレイルとして徐々に消える
            const w = Math.max(0.18, 1 - t * 0.72);
            it.mesh.scale.set(w, w, 1);
            const alphaCurve = t < 0.28 ? 1.0 : Math.max(0, 1 - (t - 0.28) / 0.72);
            it.mesh.material.opacity = alphaCurve * baseOpacity;
          } else {
            const w = Math.max(0.04, 1 - t);
            it.mesh.scale.set(w, w, 1);
            it.mesh.material.opacity = (1 - t) * baseOpacity;
          }
        },
      });
    };

    // 1. 武器色の瞬間エネルギー外殻（0.45秒）
    createRay(0.20, color, 1.5, 0.45, 0.92, false);
    // 2. 位置特定用の太めの白い弾道トレイル（1.80秒間空中に残存）
    createRay(0.14, 0xffffff, 1.35, 1.80, 0.84, true);
    // 3. 白熱芯（1.15秒）
    createRay(0.055, 0xffffff, 1.85, 1.15, 0.96, false);
  }

  /**
   * 射撃時のシャープなマズルフラッシュ（ソフトグロースプライト＋一瞬の動的照り返し）
   */
  spawnMuzzleFlash(pos, color = 0x38d9ff, scale = 1.0) {
    this.spawnDynamicLight(pos, color, 12 * scale, 12, 0.10);

    const mat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: new THREE.Color(color).multiplyScalar(1.35),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    const baseS = 0.65 * scale;
    sprite.scale.set(baseS, baseS, 1);
    this.scene.add(sprite);

    this.items.push({
      mesh: sprite,
      age: 0,
      life: 0.10,
      update: (it, _dt, t) => {
        const s = baseS * (1 + t * 0.85);
        it.mesh.scale.set(s, s, 1);
        it.mesh.material.opacity = (1 - t) * 0.92;
      },
    });
  }

  /**
   * ヒット時の高輝度トリオンキューブ＆火花スパーク（オブジェクトプール利用）
   */
  spawnHitSpark(pos, color = 0x38d9ff, count = 8) {
    for (let i = 0; i < count; i++) {
      this._spawnPooledCube(pos, color, {
        life: 0.32 + Math.random() * 0.18,
        scale: 1.0,
        emissiveBoost: 1.38,
        gravity: 17,
        vx: (Math.random() - 0.5) * 11,
        vy: Math.random() * 5.5 + 1.8,
        vz: (Math.random() - 0.5) * 11,
        rotX: 10,
        rotY: 8,
        opacity: 0.95,
      });
    }
  }

  /**
   * レッドバレット（鉛弾）命中時の鈍く重い金属衝撃＆暗紫ショック波演出
   */
  spawnLeadImpact(pos) {
    const ringGeo = new THREE.RingGeometry(0.18, 0.36, 14);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x6d28d9,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(pos);
    ring.rotation.x = -Math.PI / 2;
    this.scene.add(ring);
    this.items.push({
      mesh: ring,
      age: 0,
      life: 0.36,
      disposeGeo: true,
      update: (it, _dt, t) => {
        it.mesh.scale.setScalar(1 + t * 3.4);
        it.mesh.material.opacity = (1 - t) * 0.85;
      },
    });

    for (let i = 0; i < 10; i++) {
      this._spawnPooledCube(pos, i % 3 === 0 ? 0x5b21b6 : 0x16141f, {
        life: 0.48 + Math.random() * 0.2,
        scale: 0.95 + Math.random() * 0.65,
        emissiveBoost: 1.0,
        gravity: 26,
        vx: (Math.random() - 0.5) * 6.0,
        vy: Math.random() * 2.5 + 0.4,
        vz: (Math.random() - 0.5) * 6.0,
        rotX: 6,
        rotY: 5,
        shrink: false,
        opacity: 0.95,
      });
    }
  }

  /**
   * 障害物にレッドバレットが命中した際、壁を壊さず黒い鉛の重りブロックを貼り付ける演出（共有リソース軽量版）
   */
  spawnLeadObstacleWeight(hitPoint, normal, solid = null, duration = 8.5) {
    this.spawnLeadImpact(hitPoint);

    // 最大16個まで維持（古いものから自動回収してFPSを維持）
    while (this._leadObstacleWeights.length >= 16) {
      const oldest = this._leadObstacleWeights.shift();
      if (oldest && oldest.group && oldest.group.parent) {
        oldest.group.parent.remove(oldest.group);
      }
    }

    const group = new THREE.Group();
    const cube = new THREE.Mesh(this._leadWeightGeo, this._leadWeightMat);
    const edges = new THREE.LineSegments(this._leadWeightEdgeGeo, this._leadWeightEdgeMat);
    group.add(cube, edges);

    const n = normal && normal.lengthSq && normal.lengthSq() > 0.01
      ? normal.clone().normalize()
      : new THREE.Vector3(0, 1, 0);
    group.position.copy(hitPoint).addScaledVector(n, 0.18);
    group.rotation.set(
      (Math.random() - 0.5) * 0.45,
      (Math.random() - 0.5) * 0.65,
      (Math.random() - 0.5) * 0.45
    );
    const targetScale = 0.85 + Math.random() * 0.35;
    group.scale.setScalar(0.22);
    this.scene.add(group);

    this._leadObstacleWeights.push({
      group,
      solid,
      age: 0,
      life: duration,
      targetScale,
    });
  }

  /**
   * 鉛の重りが砕けて解除された時の破片飛散演出（オブジェクトプール利用）
   */
  spawnLeadShatter(pos) {
    const tmp = new THREE.Vector3();
    for (let i = 0; i < 16; i++) {
      tmp.set(
        pos.x + (Math.random() - 0.5) * 0.6,
        pos.y + (Math.random() - 0.5) * 1.1,
        pos.z + (Math.random() - 0.5) * 0.6
      );
      this._spawnPooledCube(tmp, i % 4 === 0 ? 0x7c3aed : 0x1e1b29, {
        life: 0.52 + Math.random() * 0.2,
        scale: 1.1 + Math.random() * 0.9,
        emissiveBoost: 1.0,
        gravity: 24,
        vx: (Math.random() - 0.5) * 10.5,
        vy: Math.random() * 5.2 + 1.5,
        vz: (Math.random() - 0.5) * 10.5,
        rotX: 9,
        rotY: 7,
        opacity: 0.95,
      });
    }
  }

  /**
   * 鉛弾拘束中の重い足音・沈み込みダスト演出
   */
  spawnLeadDust(pos) {
    const geo = new THREE.RingGeometry(0.14, 0.34, 12);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x3b2f4a,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.rotation.x = -Math.PI / 2;
    this.scene.add(mesh);
    this.items.push({
      mesh,
      age: 0,
      life: 0.34,
      disposeGeo: true,
      update: (it, _dt, t) => {
        it.mesh.scale.setScalar(1 + t * 2.2);
        it.mesh.material.opacity = (1 - t) * 0.55;
      },
    });
  }

  /**
   * 緑ハニカムシールド被弾時の二重六角形リップル波紋
   */
  spawnShieldBlock(pos, color = 0x22ff88, lookTarget = null) {
    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      const geo = new THREE.RingGeometry(0.16 + ringIdx * 0.12, 0.28 + ringIdx * 0.12, 6);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(ringIdx === 0 ? 0xa7ffcf : color).multiplyScalar(2.0),
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pos);
      if (lookTarget) mesh.lookAt(lookTarget);
      else mesh.lookAt(pos.x, pos.y + 0.4, pos.z + 5);
      this.scene.add(mesh);

      this.items.push({
        mesh,
        age: 0,
        life: 0.28 + ringIdx * 0.10,
        disposeGeo: true,
        update: (it, dt, t) => {
          it.mesh.scale.setScalar(1 + t * (3.2 + ringIdx * 1.4));
          it.mesh.rotation.z += dt * (ringIdx === 0 ? 3.5 : -2.5);
          it.mesh.material.opacity = (1 - t) * 0.92;
        },
      });
    }
  }

  /**
   * HP30%以下のトリオン漏出（オブジェクトプール利用）
   */
  spawnTrionLeak(pos) {
    const tmp = new THREE.Vector3();
    for (let i = 0; i < 2; i++) {
      const isCore = i === 0;
      tmp.set(
        pos.x + (Math.random() - 0.5) * 0.72,
        pos.y + (Math.random() - 0.35) * 0.8,
        pos.z + (Math.random() - 0.5) * 0.72
      );
      this._spawnPooledCube(tmp, isCore ? 0xff8c2b : 0xffbd4a, {
        life: 0.55 + Math.random() * 0.25,
        scale: isCore ? 0.55 : 0.9,
        emissiveBoost: 1.35,
        vx: (Math.random() - 0.5) * 1.8,
        vy: 1.5 + Math.random() * 2.1,
        vz: (Math.random() - 0.5) * 1.8,
        rotX: 3,
        rotY: 5,
        opacity: 0.88,
      });
    }
  }

  /**
   * バッグワーム起動時のデジタルクローキング粒子（オブジェクトプール利用）
   */
  spawnCloakParticle(pos) {
    const tmp = new THREE.Vector3(
      pos.x + (Math.random() - 0.5) * 0.85,
      pos.y + (Math.random() - 0.5) * 1.1,
      pos.z + (Math.random() - 0.5) * 0.85
    );
    this._spawnPooledCube(tmp, 0x9b6dff, {
      life: 0.42,
      scaleX: 0.55,
      scaleY: 0.25,
      scaleZ: 0.55,
      emissiveBoost: 1.6,
      vy: 1.2,
      rotX: 0,
      rotY: 0,
      shrink: false,
      opacity: 0.72,
    });
  }

  /**
   * 障害物被弾時の軽量破片チップ＆火花（オブジェクトプール利用）
   */
  spawnWallHitChips(pos, color = 0x94a3b8) {
    const tmp = new THREE.Vector3();
    for (let i = 0; i < 3; i++) {
      tmp.set(
        pos.x + (Math.random() - 0.5) * 0.5,
        pos.y + (Math.random() - 0.5) * 0.5,
        pos.z + (Math.random() - 0.5) * 0.5
      );
      this._spawnPooledCube(tmp, i === 0 ? 0xff9b3d : color, {
        life: 0.34 + Math.random() * 0.18,
        scale: i === 0 ? 0.65 : 1.05,
        emissiveBoost: i === 0 ? 1.5 : 0.95,
        gravity: 18,
        vx: (Math.random() - 0.5) * 7.5,
        vy: 2.2 + Math.random() * 4.2,
        vz: (Math.random() - 0.5) * 7.5,
        rotX: 9,
        rotY: 8,
        shrink: true,
        bounceFloor: true,
        opacity: 0.92,
      });
    }
  }

  /**
   * 破壊可能な遮蔽物・建物が崩壊する軽量デブリ＆爆煙演出（完全オブジェクトプール利用）
   */
  spawnWallShatter(center, color = 0x94a3b8, w = 3, h = 2.5, d = 2, tier = 'medium') {
    const tmp = new THREE.Vector3();
    const isLarge = tier === 'large' || h >= 4.5 || Math.max(w, d) >= 9;
    const isSmall = tier === 'small' && !isLarge;
    const debrisCount = isLarge ? 16 : isSmall ? 8 : 12;
    const smokeCount = isLarge ? 7 : isSmall ? 3 : 5;
    const spreadX = Math.min(8, Math.max(1.4, w * 0.65));
    const spreadY = Math.min(6, Math.max(1.2, h * 0.6));
    const spreadZ = Math.min(8, Math.max(1.4, d * 0.65));

    // 1. 飛び散って地面で弾む簡略化破片ブロック（数秒後に自動フェードアウト）
    for (let i = 0; i < debrisCount; i++) {
      tmp.set(
        center.x + (Math.random() - 0.5) * spreadX,
        Math.max(0.35, center.y + (Math.random() - 0.5) * spreadY),
        center.z + (Math.random() - 0.5) * spreadZ
      );
      const baseSc = isLarge ? 3.2 + Math.random() * 2.4 : isSmall ? 1.8 + Math.random() * 1.1 : 2.3 + Math.random() * 1.6;
      this._spawnPooledCube(tmp, i % 4 === 0 ? 0xff8a2b : color, {
        life: (isLarge ? 1.8 : 1.35) + Math.random() * 0.65,
        scaleX: baseSc * (0.75 + Math.random() * 0.6),
        scaleY: baseSc * (0.65 + Math.random() * 0.55),
        scaleZ: baseSc * (0.75 + Math.random() * 0.6),
        emissiveBoost: i % 4 === 0 ? 1.45 : 0.9,
        gravity: 22,
        vx: (Math.random() - 0.5) * (isLarge ? 17 : 12),
        vy: (isLarge ? 5.0 : 3.2) + Math.random() * (isLarge ? 9.5 : 6.5),
        vz: (Math.random() - 0.5) * (isLarge ? 17 : 12),
        rotX: 5 + Math.random() * 5,
        rotY: 4 + Math.random() * 5,
        shrink: false,
        bounceFloor: true,
        opacity: 0.96,
      });
    }

    // 2. 立ち昇る軽量爆煙・砂塵キューブ（プール再利用）
    for (let i = 0; i < smokeCount; i++) {
      tmp.set(
        center.x + (Math.random() - 0.5) * spreadX * 0.85,
        Math.max(0.6, center.y + (Math.random() - 0.4) * spreadY * 0.6),
        center.z + (Math.random() - 0.5) * spreadZ * 0.85
      );
      const smokeSc = isLarge ? 6.5 + Math.random() * 4.5 : 3.6 + Math.random() * 2.4;
      this._spawnPooledCube(tmp, i % 2 === 0 ? 0x64748b : 0x94a3b8, {
        life: (isLarge ? 1.45 : 0.95) + Math.random() * 0.45,
        scale: smokeSc,
        emissiveBoost: 0.85,
        gravity: -2.6,
        vx: (Math.random() - 0.5) * 4.2,
        vy: 1.8 + Math.random() * 3.0,
        vz: (Math.random() - 0.5) * 4.2,
        rotX: 1.2,
        rotY: 1.4,
        shrink: false,
        bounceFloor: false,
        opacity: 0.42,
      });
    }
  }

  /**
   * 大迫力ベイルアウト（緊急脱出）演出：
   * 1) 粉砕された無数の光粒子が螺旋を描いて上空へ高速吸い上げ
   * 2) 二重発光光柱が天空へ貫通
   * 3) 上空に輝くベイルアウト・ゲートリングが開く
   */
  spawnBailOut(pos, team) {
    const color = team === TEAMS.ALLY ? 0x38e8ff : 0xff6b8b;
    this.spawnDynamicLight(new THREE.Vector3(pos.x, pos.y + 3, pos.z), color, 42, 32, 0.75);

    // 1. 中心の白熱光柱
    const coreGeo = new THREE.CylinderGeometry(0.28, 0.72, 54, 16, 1, true);
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffffff).multiplyScalar(2.4),
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const corePillar = new THREE.Mesh(coreGeo, coreMat);
    corePillar.position.set(pos.x, 27, pos.z);
    this.scene.add(corePillar);

    this.items.push({
      mesh: corePillar,
      age: 0,
      life: 1.65,
      disposeGeo: true,
      update: (it, _dt, t) => {
        const radial = t < 0.16 ? 0.4 + t * 5 : Math.max(0.03, 1.2 * (1 - (t - 0.16) / 0.84));
        it.mesh.scale.set(radial, 1, radial);
        it.mesh.material.opacity = Math.max(0, 1 - t * 0.95);
      },
    });

    // 外殻オーラ光柱
    const auraGeo = new THREE.CylinderGeometry(0.75, 1.45, 54, 16, 1, true);
    const auraMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.8),
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const auraPillar = new THREE.Mesh(auraGeo, auraMat);
    auraPillar.position.set(pos.x, 27, pos.z);
    this.scene.add(auraPillar);

    this.items.push({
      mesh: auraPillar,
      age: 0,
      life: 1.5,
      disposeGeo: true,
      update: (it, dt, t) => {
        it.mesh.rotation.y += dt * 4;
        const radial = t < 0.2 ? 0.6 + t * 3.5 : Math.max(0.05, 1.3 * (1 - (t - 0.2) / 0.8));
        it.mesh.scale.set(radial, 1, radial);
        it.mesh.material.opacity = (1 - t) * 0.55;
      },
    });

    // 2. 地面の衝撃リング＆上空のベイルアウト・ゲートリング
    const groundRingGeo = new THREE.RingGeometry(0.5, 1.3, 28);
    const groundRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(2.0),
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const groundRing = new THREE.Mesh(groundRingGeo, groundRingMat);
    groundRing.position.set(pos.x, pos.y + 0.16, pos.z);
    groundRing.rotation.x = -Math.PI / 2;
    this.scene.add(groundRing);

    this.items.push({
      mesh: groundRing,
      age: 0,
      life: 1.1,
      disposeGeo: true,
      update: (it, _dt, t) => {
        it.mesh.scale.setScalar(1 + t * 6.0);
        it.mesh.material.opacity = (1 - t) * 0.92;
      },
    });

    const skyGateGeo = new THREE.RingGeometry(2.2, 3.3, 6);
    const skyGateMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(2.2),
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const skyGate = new THREE.Mesh(skyGateGeo, skyGateMat);
    skyGate.position.set(pos.x, 30, pos.z);
    skyGate.rotation.x = Math.PI / 2;
    this.scene.add(skyGate);

    this.items.push({
      mesh: skyGate,
      age: 0,
      life: 1.65,
      disposeGeo: true,
      update: (it, dt, t) => {
        it.mesh.rotation.z += dt * 2.8;
        const s = t < 0.25 ? t * 4.5 : 1.125 + (t - 0.25) * 0.8;
        it.mesh.scale.setScalar(Math.max(0.1, s));
        it.mesh.material.opacity = t < 0.7 ? 0.95 : (1 - (t - 0.7) / 0.3) * 0.95;
      },
    });

    // 3. 粉々になって螺旋状に空へ吸い上げられる42個の光粒子
    for (let i = 0; i < 42; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(i % 3 === 0 ? 0xffffff : color).multiplyScalar(2.0),
        transparent: true,
        opacity: 0.96,
        toneMapped: false,
      });
      const shard = new THREE.Mesh(this.cubeGeo, mat);
      const startAngle = (i / 42) * Math.PI * 2 + Math.random() * 0.5;
      const startRadius = 0.25 + Math.random() * 1.15;
      const startY = pos.y + Math.random() * 1.9;
      shard.position.set(
        pos.x + Math.cos(startAngle) * startRadius,
        startY,
        pos.z + Math.sin(startAngle) * startRadius
      );
      const riseSpeed = 16 + Math.random() * 24;
      const spinSpeed = (Math.random() < 0.5 ? 1 : -1) * (4 + Math.random() * 4);
      const sc = 0.7 + Math.random() * 1.1;
      shard.scale.setScalar(sc);
      this.scene.add(shard);

      this.items.push({
        mesh: shard,
        age: 0,
        life: 1.2 + Math.random() * 0.48,
        update: (it, dt, t) => {
          const ang = startAngle + it.age * spinSpeed;
          const r = startRadius * (1 - t * 0.72);
          it.mesh.position.x = pos.x + Math.cos(ang) * r;
          it.mesh.position.z = pos.z + Math.sin(ang) * r;
          it.mesh.position.y += riseSpeed * (0.6 + t * 1.2) * dt;
          it.mesh.rotation.y += 9 * dt;
          it.mesh.rotation.x += 7 * dt;
          it.mesh.scale.setScalar(Math.max(0.06, sc * (1 - t * 0.75)));
          it.mesh.material.opacity = 1 - t;
        },
      });
    }
  }

  update(dt) {
    // 動的フラッシュ光源の減衰更新
    for (const slot of this.lightPool) {
      if (slot.life > 0) {
        slot.age += dt;
        const t = Math.min(1, slot.age / slot.life);
        slot.light.intensity = slot.peak * (1 - t) * (1 - t);
        if (slot.age >= slot.life) {
          slot.life = 0;
          slot.light.intensity = 0;
        }
      }
    }

    // プール済みキューブパーティクルの一括高速更新（ゼロアロケーション）
    for (let i = 0; i < this.cubePool.length; i++) {
      const p = this.cubePool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.life;
      if (p.gravity !== 0) p.vel.y -= p.gravity * dt;
      p.mesh.position.x += p.vel.x * dt;
      p.mesh.position.y += p.vel.y * dt;
      p.mesh.position.z += p.vel.z * dt;
      if (p.bounceFloor && p.mesh.position.y < 0.2) {
        p.mesh.position.y = 0.2;
        p.vel.y *= -0.35;
      }
      p.mesh.rotation.x += p.rotX * dt;
      p.mesh.rotation.y += p.rotY * dt;
      if (p.shrink) {
        const s = Math.max(0.05, 1 - t);
        p.mesh.scale.set(p.scaleX * s, p.scaleY * s, p.scaleZ * s);
      }
      p.mat.opacity = (1 - t) * p.baseOpacity;
    }

    // 障害物に貼り付いた鉛の重りのポップ・寿命・壁破壊連動消滅を更新
    for (let i = this._leadObstacleWeights.length - 1; i >= 0; i--) {
      const w = this._leadObstacleWeights[i];
      w.age += dt;
      const wallGone = Boolean(w.solid && w.solid.destroyed);
      if (wallGone || w.age >= w.life) {
        if (w.group.parent) w.group.parent.remove(w.group);
        if (!wallGone) this.spawnLeadShatter(w.group.position);
        this._leadObstacleWeights.splice(i, 1);
        continue;
      }
      if (w.age < 0.12) {
        const k = w.age / 0.12;
        const s = 0.22 + (w.targetScale - 0.22) * (1 - Math.pow(1 - k, 3));
        w.group.scale.setScalar(s);
      } else if (w.life - w.age < 0.45) {
        const s = w.targetScale * Math.max(0.05, (w.life - w.age) / 0.45);
        w.group.scale.setScalar(s);
      } else {
        w.group.scale.setScalar(w.targetScale);
      }
    }

    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = Math.min(1, it.age / it.life);
      if (it.update) it.update(it, dt, t);
      if (it.age >= it.life) {
        this.scene.remove(it.mesh);
        if (it.disposeGeo && it.mesh.geometry) it.mesh.geometry.dispose();
        if (it.mesh.material && typeof it.mesh.material.dispose === 'function') it.mesh.material.dispose();
        this.items.splice(i, 1);
      }
    }
  }
}
