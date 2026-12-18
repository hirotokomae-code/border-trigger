import * as THREE from 'three';

/**
 * キャラクターが装備・展開するトリガー武器・シールド・バッグワーム外套・鉛弾重りの
 * 3Dメッシュ＆シェーダー生成ファクトリ群。
 */

/**
 * 鮮やかなエメラルドグリーンの正六角形ハニカムバリア用シェーダー。
 * - 被弾時の波紋（uHitPulse）
 * - 耐久値減少に応じたヒビ割れ（uDamage: 0〜1）をリアルタイム描画
 */
export function createHoneycombShieldMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x16df84) },
      uCoreColor: { value: new THREE.Color(0x7effc6) },
      uOpacity: { value: 0.58 },
      uHitPulse: { value: 0 },
      uDamage: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uCoreColor;
      uniform float uOpacity;
      uniform float uHitPulse;
      uniform float uDamage;
      varying vec2 vUv;

      float hexDist(vec2 p) {
        p = abs(p);
        float c = dot(p, normalize(vec2(1.0, 1.7320508)));
        return max(c, p.x);
      }

      float hexGrid(vec2 uv, float scale) {
        vec2 p = uv * scale;
        vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float d = 0.5 - hexDist(gv);
        return smoothstep(0.02, 0.085, d);
      }

      // 耐久低下時に現れるギザギザのヒビ割れパターン
      float crackPattern(vec2 p) {
        float ang = atan(p.y, p.x);
        float r = length(p);
        float rays = abs(sin(ang * 5.0 + sin(r * 14.0) * 0.65));
        float branch = abs(sin(ang * 11.0 - r * 9.0));
        float line1 = smoothstep(0.045, 0.008, rays) * smoothstep(0.95, 0.12, r);
        float line2 = smoothstep(0.03, 0.005, branch) * smoothstep(0.75, 0.25, r);
        return clamp(line1 + line2 * 0.7, 0.0, 1.0);
      }

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float edgeDist = max(abs(centered.x), abs(centered.y));
        float hexEdge = 1.0 - hexGrid(vUv + vec2(0.0, -uTime * 0.07), 9.0);

        float wave = 0.5 + 0.5 * sin(vUv.y * 12.0 - uTime * 4.5);
        float ripple = smoothstep(0.24, 0.0, abs(length(centered) - (1.0 - uHitPulse) * 1.15)) * uHitPulse;
        float rim = smoothstep(0.76, 1.0, edgeDist);

        // 耐久値が65%を下回るとヒビ割れが徐々に浮かび上がる
        float crackVis = smoothstep(0.32, 0.92, uDamage);
        float cracks = crackPattern(centered) * crackVis;

        float alpha = (0.12 + hexEdge * 0.50 + rim * 0.58 + wave * 0.08 + ripple * 0.78 + cracks * 0.65) * uOpacity;
        vec3 col = mix(uColor, uCoreColor, clamp(hexEdge * 0.5 + rim * 0.7 + ripple, 0.0, 1.0));
        col = mix(col, vec3(1.0, 0.78, 0.35), cracks * 0.85);
        col *= (0.96 + rim * 0.35 + ripple * 0.65 + cracks * 0.45);

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}

/**
 * バッグワーム用のデジタル光学迷彩・走査線外套シェーダー。
 */
export function createBagwormCloakMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        float scan = sin(vUv.y * 54.0 - uTime * 8.5) * 0.5 + 0.5;
        vec2 cell = floor(vUv * vec2(14.0, 22.0));
        float glitch = step(0.91, hash(cell + floor(uTime * 7.0)));
        vec3 base = vec3(0.06, 0.09, 0.16);
        vec3 trim = vec3(0.45, 0.34, 0.95);
        vec3 col = mix(base, trim, scan * 0.24 + glitch * 0.68);
        float alpha = 0.54 + scan * 0.18 + glitch * 0.22;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 片手（MAIN / SUB）ごとの全トリガー3Dモデル群を構築する。
 */
export function buildHandVisuals(hand, makeMesh) {
  const group = new THREE.Group();

  // 1. 弧月（黒いSF柄＋鍔＋白銀〜青白く「シュッ！」と伸長する刀身）
  const kogetsu = new THREE.Group();
  const kHilt = makeMesh(
    new THREE.CylinderGeometry(0.024, 0.026, 0.30, 8),
    new THREE.MeshStandardMaterial({ color: 0x0e1420, roughness: 0.45, metalness: 0.5 })
  );
  kHilt.rotation.x = Math.PI / 2;
  const kGuard = makeMesh(
    new THREE.CylinderGeometry(0.072, 0.072, 0.024, 8),
    new THREE.MeshStandardMaterial({ color: 0x26c6ee, metalness: 0.72, roughness: 0.22 })
  );
  kGuard.rotation.x = Math.PI / 2;
  kGuard.position.set(0, 0, -0.15);

  const kBladePivot = new THREE.Group();
  kBladePivot.position.set(0, 0, -0.16);
  const kSpine = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, 0.058, 1.38),
    new THREE.MeshStandardMaterial({ color: 0xdaf4ff, metalness: 0.8, roughness: 0.18 })
  );
  kSpine.position.set(0, 0.012, -0.69);
  const kEdge = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.034, 1.40),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x52e8ff).multiplyScalar(1.32), toneMapped: false })
  );
  kEdge.position.set(0, -0.022, -0.69);
  const kSenkuAura = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.14, 1.42),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x7ef8ff).multiplyScalar(1.65),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  kSenkuAura.position.set(0, 0, -0.70);
  kBladePivot.add(kSpine, kEdge, kSenkuAura);
  kogetsu.add(kHilt, kGuard, kBladePivot);
  kogetsu.visible = false;
  group.add(kogetsu);

  // 2. スコーピオン（手首・甲から直接伸びる半透明エメラルド結晶ブレード＋伸縮アニメ）
  const scorpion = new THREE.Group();
  const sEmitter = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.065, 0),
    new THREE.MeshBasicMaterial({ color: 0x22ff99, transparent: true, opacity: 0.85, toneMapped: false })
  );
  const sBladePivot = new THREE.Group();
  const sBlade = new THREE.Mesh(
    new THREE.ConeGeometry(0.082, 1.18, 4),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x1cf592).multiplyScalar(1.25),
      transparent: true,
      opacity: 0.84,
      toneMapped: false,
    })
  );
  sBlade.rotation.x = -Math.PI / 2;
  sBlade.scale.set(0.38, 1, 1.2);
  sBlade.position.set(0, 0, -0.59);
  const sInner = new THREE.Mesh(
    new THREE.ConeGeometry(0.042, 1.12, 4),
    new THREE.MeshBasicMaterial({ color: 0xc2ffe0, transparent: true, opacity: 0.9, toneMapped: false })
  );
  sInner.rotation.copy(sBlade.rotation);
  sInner.position.copy(sBlade.position);
  sBladePivot.add(sBlade, sInner);
  scorpion.add(sEmitter, sBladePivot);
  scorpion.visible = false;
  group.add(scorpion);

  // 3. シューター（アステロイド青 / ハウンド黄金 / メテオラ深紅マゼンタの浮遊キューブ群）
  const cubeCluster = new THREE.Group();
  const cubeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x28d6ff).multiplyScalar(1.22),
    transparent: true,
    opacity: 0.86,
    toneMapped: false,
  });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
  const subGeo = new THREE.BoxGeometry(0.115, 0.115, 0.115);
  const subEdge = new THREE.EdgesGeometry(subGeo);
  const subCubes = [];
  for (let ix = -1; ix <= 1; ix += 2) {
    for (let iy = -1; iy <= 1; iy += 2) {
      for (let iz = -1; iz <= 1; iz += 2) {
        const holder = new THREE.Group();
        holder.add(new THREE.Mesh(subGeo, cubeMat), new THREE.LineSegments(subEdge, edgeMat));
        holder.userData.base = new THREE.Vector3(ix * 0.082, iy * 0.082, iz * 0.082 - 0.36);
        holder.position.copy(holder.userData.base);
        cubeCluster.add(holder);
        subCubes.push(holder);
      }
    }
  }
  cubeCluster.visible = false;
  group.add(cubeCluster);

  // 4. スナイパーライフル（アイビス / ライトニング / イーグレット共通骨格＋色切替レーザーサイト）
  const ibis = new THREE.Group();
  const rifleBody = makeMesh(
    new THREE.BoxGeometry(0.11, 0.16, 0.92),
    new THREE.MeshStandardMaterial({ color: 0x162033, metalness: 0.65, roughness: 0.30 })
  );
  rifleBody.position.set(0, 0.04, -0.34);
  const rifleStock = makeMesh(
    new THREE.BoxGeometry(0.08, 0.14, 0.34),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 })
  );
  rifleStock.position.set(0, 0.01, 0.24);
  const rifleBarrel = makeMesh(
    new THREE.CylinderGeometry(0.032, 0.046, 1.62, 8),
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.24 })
  );
  rifleBarrel.rotation.x = Math.PI / 2;
  rifleBarrel.position.set(0, 0.06, -1.26);
  const muzzleBrake = makeMesh(
    new THREE.BoxGeometry(0.09, 0.09, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7 })
  );
  muzzleBrake.position.set(0, 0.06, -2.08);
  const rifleRailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xf43f5e).multiplyScalar(1.3), toneMapped: false });
  const rifleRail = new THREE.Mesh(
    new THREE.BoxGeometry(0.038, 0.038, 1.38),
    rifleRailMat
  );
  rifleRail.position.set(0, 0.11, -1.08);
  const scopeTube = makeMesh(
    new THREE.CylinderGeometry(0.038, 0.042, 0.44, 10),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.65, roughness: 0.25 })
  );
  scopeTube.rotation.x = Math.PI / 2;
  scopeTube.position.set(0, 0.175, -0.38);

  const laserGeo = new THREE.CylinderGeometry(0.008, 0.008, 85, 5);
  laserGeo.rotateX(Math.PI / 2);
  laserGeo.translate(0, 0, -42.5);
  const laserSightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff2a55).multiplyScalar(1.35),
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const laserSight = new THREE.Mesh(laserGeo, laserSightMat);
  laserSight.position.set(0, 0.06, -2.14);
  laserSight.visible = false;

  // スコープ覗き込み（ADS）時のレンズ反射光（グリント）：相手から狙撃位置を察知可能にするカウンター要素
  const scopeGlint = new THREE.Group();
  scopeGlint.position.set(0, 0.175, -0.64);
  const glintCoreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffffff).multiplyScalar(2.0),
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const glintCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), glintCoreMat);
  const glintCrossMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff4d6d).multiplyScalar(1.6),
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const glintFlareH = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.032, 0.032), glintCrossMat);
  const glintFlareV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.44, 0.032), glintCrossMat);
  scopeGlint.add(glintCore, glintFlareH, glintFlareV);
  scopeGlint.visible = false;

  ibis.add(rifleBody, rifleStock, rifleBarrel, muzzleBrake, rifleRail, scopeTube, laserSight, scopeGlint);
  ibis.visible = false;
  group.add(ibis);

  // 5. 旋空・グラスホッパー・オプション系：手元のホログラム発動リング
  const holoRing = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x45e8ff).multiplyScalar(1.25),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    toneMapped: false,
  });
  const r1 = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.17, 6), ringMat);
  const r2 = new THREE.Mesh(new THREE.RingGeometry(0.20, 0.23, 18), ringMat);
  holoRing.add(r1, r2);
  holoRing.position.set(0, 0.02, -0.22);
  holoRing.visible = false;
  group.add(holoRing);

  // 6. レイガスト（ブレード⇔シールド連続変形モデル ＋ 柄後方のスラスター噴射炎バーニア）
  const raygust = new THREE.Group();
  const rgHilt = makeMesh(
    new THREE.BoxGeometry(0.10, 0.16, 0.34),
    new THREE.MeshStandardMaterial({ color: 0x1b2638, metalness: 0.72, roughness: 0.28 })
  );
  const rgNozzle = makeMesh(
    new THREE.CylinderGeometry(0.048, 0.065, 0.12, 8),
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.22 })
  );
  rgNozzle.rotation.x = Math.PI / 2;
  rgNozzle.position.set(0, 0.01, 0.21);

  const rgEnergyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x28b8ff).multiplyScalar(1.22),
    transparent: true,
    opacity: 0.82,
    toneMapped: false,
  });
  const rgEnergyGeo = new THREE.BoxGeometry(1, 1, 1);
  const rgEnergy = new THREE.Mesh(rgEnergyGeo, rgEnergyMat);
  const rgEnergyFrame = new THREE.LineSegments(
    new THREE.EdgesGeometry(rgEnergyGeo),
    new THREE.LineBasicMaterial({ color: 0xe0f7ff })
  );
  rgEnergy.add(rgEnergyFrame);

  const thrusterFlame = new THREE.Group();
  thrusterFlame.position.set(0, 0.01, 0.26);
  const jetOuter = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 1.35, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x38d9ff).multiplyScalar(1.65),
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  jetOuter.rotation.x = Math.PI / 2;
  jetOuter.position.z = 0.68;
  const jetCore = new THREE.Mesh(
    new THREE.ConeGeometry(0.075, 0.95, 8),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xeefaff).multiplyScalar(1.8),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  jetCore.rotation.x = Math.PI / 2;
  jetCore.position.z = 0.48;
  thrusterFlame.add(jetOuter, jetCore);
  thrusterFlame.visible = false;

  raygust.add(rgHilt, rgNozzle, rgEnergy, thrusterFlame);
  raygust.visible = false;
  group.add(raygust);

  // 7. 通常シールド待機時：手首の六角形エメラルド・エミッター
  const shieldEmitter = new THREE.Group();
  const seHex = new THREE.Mesh(
    new THREE.CircleGeometry(0.24, 6),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x1ee88c).multiplyScalar(1.2),
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  const seRim = new THREE.Mesh(
    new THREE.RingGeometry(0.22, 0.26, 6),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x7effc6).multiplyScalar(1.3),
      side: THREE.DoubleSide,
      toneMapped: false,
    })
  );
  shieldEmitter.add(seHex, seRim);
  shieldEmitter.position.set(hand === 'main' ? 0.08 : -0.08, 0.02, -0.26);
  shieldEmitter.visible = false;
  group.add(shieldEmitter);

  return {
    group,
    kogetsu,
    kBladePivot,
    kSenkuAura,
    scorpion,
    sBladePivot,
    cubeCluster,
    cubeMat,
    subCubes,
    ibis,
    rifleRailMat,
    laserSight,
    laserSightMat,
    scopeGlint,
    glintCrossMat,
    holoRing,
    ringMat,
    raygust,
    rgEnergy,
    thrusterFlame,
    shieldEmitter,
  };
}

export function createShieldMesh(shieldMat) {
  const group = new THREE.Group();
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.95), shieldMat);
  const frame = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(2.1, 1.95, 0.03)),
    new THREE.LineBasicMaterial({
      color: new THREE.Color(0x2ef090).multiplyScalar(1.2),
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
    })
  );
  group.add(panel, frame);
  group.position.set(0, 1.14, -1.06);
  return group;
}

export function createRaygustGuardMesh() {
  const group = new THREE.Group();
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0ea5e9),
    emissiveIntensity: 0.68,
    transparent: true,
    opacity: 0.66,
    roughness: 0.20,
    metalness: 0.45,
    side: THREE.DoubleSide,
  });
  const mainPlate = new THREE.Mesh(new THREE.BoxGeometry(1.78, 1.98, 0.08), panelMat);
  const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.78, 0.07), panelMat);
  wingL.position.set(-1.04, 0, 0.14);
  wingL.rotation.y = 0.38;
  const wingR = wingL.clone();
  wingR.position.x = 1.04;
  wingR.rotation.y = -0.38;
  const frame = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.78, 1.98, 0.08)),
    new THREE.LineBasicMaterial({ color: 0xe0f2fe })
  );
  const shieldThruster = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 1.45, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x38d9ff).multiplyScalar(1.65),
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  shieldThruster.rotation.x = Math.PI / 2;
  shieldThruster.position.set(0, -0.05, 0.85);
  shieldThruster.visible = false;
  group.userData.thruster = shieldThruster;
  group.add(mainPlate, wingL, wingR, frame, shieldThruster);
  group.position.set(0, 1.12, -1.08);
  return group;
}

export function createBagwormMesh(bagwormMat) {
  const group = new THREE.Group();
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.34), bagwormMat);
  hood.position.set(0, 0.81, 0.04);
  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 0.40), bagwormMat);
  shoulders.position.set(0, 0.54, 0.04);
  const cape = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.04, 0.08), bagwormMat);
  cape.position.set(0, 0.04, 0.21);
  cape.rotation.x = 0.16;
  group.add(hood, shoulders, cape);
  return group;
}

export function createLeadWeights() {
  const leadMat = new THREE.MeshStandardMaterial({
    color: 0x16141e,
    emissive: new THREE.Color(0x2d1646),
    emissiveIntensity: 0.55,
    roughness: 0.38,
    metalness: 0.78,
  });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.75 });
  const specs = [
    { geo: new THREE.BoxGeometry(0.34, 0.36, 0.34), pos: [0.22, 0.34, 0.04], rot: [0.18, 0.4, 0.12] },
    { geo: new THREE.BoxGeometry(0.42, 0.38, 0.36), pos: [-0.28, 1.24, -0.06], rot: [-0.2, 0.35, -0.25] },
    { geo: new THREE.DodecahedronGeometry(0.32, 0), pos: [-0.24, 0.30, 0.08], rot: [0.3, 0.2, 0.5] },
    { geo: new THREE.BoxGeometry(0.48, 0.44, 0.44), pos: [0.24, 1.32, 0.18], rot: [0.22, -0.35, 0.16] },
  ];
  return specs.map((sp) => {
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(sp.geo, leadMat);
    mesh.castShadow = true;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(sp.geo), edgeMat);
    g.add(mesh, edges);
    g.position.set(...sp.pos);
    g.rotation.set(...sp.rot);
    return g;
  });
}
