import * as THREE from 'three';
import { ProceduralTextures } from './ProceduralTextures.js';

/**
 * マップ定義データ(maps.js)から高品質な3Dステージ・ライティング・ソフトシャドウ・
 * ランドマーク（訓練室ドローン＆ホログラム / 市街地ボーダー本部ビル＆空のトリオンゲート）を生成する。
 */
export class MapBuilder {
  static build(scene, physics, mapDef, weatherId = 'clear') {
    const group = new THREE.Group();
    group.name = 'map-root';
    const animatedProps = [];

    physics.reset(mapDef.size, mapDef.wallHeight);

    const isFog = weatherId === 'fog';
    const isBlackout = weatherId === 'blackout';

    const skyHex = isBlackout ? 0x02040a : isFog ? 0x263547 : mapDef.skyColor;
    const fogHex = isBlackout ? 0x02050c : isFog ? 0x2b3d52 : mapDef.fogColor;
    const fogDen = isBlackout ? 0.022 : isFog ? 0.044 : mapDef.fogDensity;

    scene.background = new THREE.Color(skyHex);
    scene.fog = new THREE.FogExp2(fogHex, fogDen);

    // =========================================================
    // 0. プロシージャル・スカイドーム（停電時は暗闇演出のため非表示）
    // =========================================================
    if (!isBlackout) {
      const skyDome = this._buildSkyDome(mapDef.id, animatedProps);
      group.add(skyDome);
    }

    // 空間の奥行きを演出する環境アンビエント粒子（1ドローコール軽量）
    const ambientMotes = this._buildAmbientMotes(mapDef, animatedProps);
    group.add(ambientMotes);

    // =========================================================
    // 1. 多灯ライティング＋ソフトシャドウ設定（天候・停電ギミック反映）
    // =========================================================
    const lightScale = isBlackout ? 0.12 : isFog ? 0.72 : 1.0;

    const hemi = new THREE.HemisphereLight(
      mapDef.ambientLight,
      mapDef.id === 'cyber_arena' ? 0x051529 : 0x161d29,
      mapDef.ambientIntensity * 0.95 * lightScale
    );
    group.add(hemi);

    const sun = new THREE.DirectionalLight(mapDef.dirLight, mapDef.dirIntensity * 1.25 * lightScale);
    sun.position.set(34, 62, 28);
    sun.castShadow = !isBlackout;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 160;
    const sc = mapDef.size * 0.62;
    sun.shadow.camera.left = -sc;
    sun.shadow.camera.right = sc;
    sun.shadow.camera.top = sc;
    sun.shadow.camera.bottom = -sc;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    group.add(sun);

    const rimLight = new THREE.DirectionalLight(
      mapDef.id === 'cyber_arena' ? 0x38d9ff : 0x818cf8,
      0.55 * lightScale
    );
    rimLight.position.set(-30, 24, -36);
    group.add(rimLight);

    // 中央エリアを立体的に照らすポイントライト（停電時は非常灯風の微弱シアン光のみ）
    const centerLight = new THREE.PointLight(
      isBlackout ? 0x1e3a5f : mapDef.id === 'cyber_arena' ? 0x38e8ff : 0xffcfa0,
      (mapDef.id === 'cyber_arena' ? 35 : 22) * (isBlackout ? 0.22 : lightScale),
      46,
      1.6
    );
    centerLight.position.set(0, 11, 0);
    group.add(centerLight);

    // =========================================================
    // 2. 光沢PBRフロア（訓練室パネル反射 / 雨上がりの濡れアスファルト反射）
    // =========================================================
    const isCyber = mapDef.id === 'cyber_arena';
    const floorTex = isCyber
      ? ProceduralTextures.cyberFloor()
      : ProceduralTextures.urbanAsphalt();
    const floorRoughTex = isCyber
      ? ProceduralTextures.cyberFloorRoughness()
      : ProceduralTextures.urbanAsphaltRoughness();

    const floorGeo = new THREE.PlaneGeometry(mapDef.size, mapDef.size);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughnessMap: floorRoughTex,
      roughness: isCyber ? 0.55 : 0.92,
      metalness: isCyber ? 0.48 : 0.22,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    group.add(floor);

    // =========================================================
    // 3. 外周ウォール（ネオンライン＋デジタルスタンド）
    // =========================================================
    const half = mapDef.size / 2;
    const h = mapDef.wallHeight;
    const wallMat = new THREE.MeshStandardMaterial({
      color: mapDef.id === 'cyber_arena' ? 0x07182c : 0x1e2838,
      roughness: 0.42,
      metalness: 0.45,
      transparent: true,
      opacity: 0.9,
    });
    const borderEdgeMat = new THREE.LineBasicMaterial({
      color: mapDef.id === 'cyber_arena' ? 0x38e8ff : 0x64748b,
      transparent: true,
      opacity: 0.8,
    });

    const wallSpecs = [
      { x: 0, z: -half, w: mapDef.size, d: 0.7 },
      { x: 0, z: half, w: mapDef.size, d: 0.7 },
      { x: -half, z: 0, w: 0.7, d: mapDef.size },
      { x: half, z: 0, w: 0.7, d: mapDef.size },
    ];

    for (const w of wallSpecs) {
      const geo = new THREE.BoxGeometry(w.w, h, w.d);
      const mesh = new THREE.Mesh(geo, wallMat);
      mesh.position.set(w.x, h / 2, w.z);
      mesh.receiveShadow = true;
      group.add(mesh);

      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), borderEdgeMat);
      edges.position.copy(mesh.position);
      group.add(edges);
    }

    // =========================================================
    // 4. 遮蔽物・建物・破壊可能ブロックの構築
    // =========================================================
    const hazardTex = ProceduralTextures.destructibleBarrier();
    const buildingTexA = ProceduralTextures.buildingFacade('#7dd3fc');
    const buildingTexB = ProceduralTextures.buildingFacade('#fde68a');
    const buildingRoughTex = ProceduralTextures.buildingRoughness();
    const roofBeaconMats = [];

    mapDef.solids.forEach((s, idx) => {
      const geo = new THREE.BoxGeometry(s.w, s.h, s.d);
      let mat;

      if (s.destructibleHp) {
        mat = new THREE.MeshStandardMaterial({
          map: hazardTex,
          color: mapDef.id === 'cyber_arena' ? 0x5bd9ff : 0xd4d9e2,
          roughness: 0.45,
          metalness: 0.25,
          emissive: new THREE.Color(mapDef.id === 'cyber_arena' ? 0x0a4a5e : 0x3b1f06),
          emissiveIntensity: 0.32,
        });
      } else if (mapDef.id === 'urban_city' && s.h >= 3.2) {
        mat = new THREE.MeshStandardMaterial({
          map: idx % 2 === 0 ? buildingTexA : buildingTexB,
          roughnessMap: buildingRoughTex,
          roughness: 0.85,
          metalness: 0.36,
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          color: s.color,
          roughness: mapDef.id === 'cyber_arena' ? 0.28 : 0.65,
          metalness: mapDef.id === 'cyber_arena' ? 0.55 : 0.18,
        });
      }

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(s.x, s.y, s.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      let edgeMesh = null;
      if (s.edge) {
        const edgeMat = new THREE.LineBasicMaterial({
          color: s.edge,
          transparent: true,
          opacity: s.destructibleHp ? 0.95 : 0.78,
        });
        edgeMesh = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
        edgeMesh.position.copy(mesh.position);
        group.add(edgeMesh);
      }

      // 市街地のビル屋上に空調機・アンテナ・点滅する赤い航空障害灯を追加
      if (mapDef.id === 'urban_city' && !s.destructibleHp && s.h >= 4.0 && s.w >= 8) {
        const roofY = s.y + s.h * 0.5;
        const roofUnit = new THREE.Mesh(
          new THREE.BoxGeometry(2.2, 0.9, 1.8),
          new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.35 })
        );
        roofUnit.position.set(s.x - s.w * 0.25, roofY + 0.45, s.z - s.d * 0.2);
        roofUnit.castShadow = true;
        group.add(roofUnit);

        const antenna = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.05, 2.8, 6),
          new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.3 })
        );
        antenna.position.set(s.x + s.w * 0.34, roofY + 1.4, s.z + s.d * 0.3);
        const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b5c });
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), beaconMat);
        beacon.position.set(s.x + s.w * 0.34, roofY + 2.85, s.z + s.d * 0.3);
        group.add(antenna, beacon);
        roofBeaconMats.push({ mat: beaconMat, offset: idx * 0.9 });
      }

      physics.addSolid({
        id: `solid_${idx}`,
        x: s.x,
        y: s.y,
        z: s.z,
        w: s.w,
        h: s.h,
        d: s.d,
        minX: s.x - s.w / 2,
        maxX: s.x + s.w / 2,
        minY: s.y - s.h / 2,
        maxY: s.y + s.h / 2,
        minZ: s.z - s.d / 2,
        maxZ: s.z + s.d / 2,
        color: s.color,
        destructibleHp: s.destructibleHp || 0,
        maxHp: s.destructibleHp || 0,
        destroyed: false,
        mesh,
        edgeMesh,
      });
    });

    if (roofBeaconMats.length > 0) {
      animatedProps.push((_dt, elapsed) => {
        for (const b of roofBeaconMats) {
          const on = Math.sin(elapsed * 3.0 + b.offset) > 0.15;
          b.mat.color.setHex(on ? 0xff3b5c : 0x3a0f18);
        }
      });
    }

    // =========================================================
    // 5. マップ固有の環境ディテール・ランドマーク演出
    // =========================================================
    if (mapDef.id === 'cyber_arena') {
      this._addCyberArenaDetails(group, mapDef, animatedProps);
    } else if (mapDef.id === 'urban_city') {
      this._addUrbanCityDetails(group, mapDef, animatedProps);
    } else if (mapDef.id === 'shopping_mall') {
      this._addShoppingMallDetails(group, mapDef, animatedProps);
    } else if (mapDef.id === 'riverbank') {
      this._addRiverbankDetails(group, mapDef, animatedProps);
    }

    group.userData.update = (dt, elapsed) => {
      for (const fn of animatedProps) fn(dt, elapsed);
    };

    scene.add(group);
    return group;
  }

  /**
   * 星空・月・シティヘイズ／サイバーオーロラを描く軽量スカイドームシェーダー
   */
  static _buildSkyDome(mapId, animatedProps) {
    const isCyber = mapId === 'cyber_arena';
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uIsCyber: { value: isCyber ? 1.0 : 0.0 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIsCyber;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y, 0.0, 1.0);

          if (uIsCyber > 0.5) {
            // 訓練室：深いサイバーインディゴ＋上空デジタルオーロラ帯
            vec3 horizon = vec3(0.03, 0.12, 0.22);
            vec3 zenith = vec3(0.015, 0.035, 0.08);
            vec3 col = mix(horizon, zenith, pow(h, 0.55));

            float band = sin(d.x * 9.0 + uTime * 0.4) * cos(d.z * 9.0 - uTime * 0.3);
            float aurora = smoothstep(0.12, 0.45, h) * (1.0 - smoothstep(0.45, 0.85, h));
            col += vec3(0.04, 0.22, 0.30) * max(0.0, band) * aurora;
            gl_FragColor = vec4(col, 1.0);
            return;
          }

          // 市街地（三門市の夜）：深い夜空＋地平線の街明かり＋星空＋月
          vec3 horizon = vec3(0.11, 0.17, 0.28);
          vec3 midSky = vec3(0.045, 0.075, 0.15);
          vec3 zenith = vec3(0.015, 0.025, 0.065);
          vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.28, h));
          col = mix(col, zenith, smoothstep(0.24, 0.82, h));

          // 地平線にわずかなシアン＆暖色の都市光
          float cityGlow = exp(-abs(d.y) * 9.5);
          col += vec3(0.09, 0.11, 0.16) * cityGlow;

          // 瞬く星空
          if (h > 0.08) {
            vec2 starUv = floor(vec2(atan(d.z, d.x) * 42.0, asin(d.y) * 42.0));
            float s = hash(starUv);
            if (s > 0.992) {
              float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + s * 80.0);
              col += vec3(0.85, 0.92, 1.0) * twinkle * smoothstep(0.08, 0.28, h);
            }
          }

          // 淡く光る月（北西の夜空）
          vec3 moonDir = normalize(vec3(-0.48, 0.42, -0.77));
          float moonDot = dot(d, moonDir);
          float moonDisc = smoothstep(0.9985, 0.9992, moonDot);
          float moonHalo = pow(max(0.0, moonDot), 80.0) * 0.35;
          col += vec3(0.95, 0.97, 1.0) * moonDisc + vec3(0.35, 0.48, 0.72) * moonHalo;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const dome = new THREE.Mesh(new THREE.SphereGeometry(185, 24, 16), skyMat);
    animatedProps.push((_dt, elapsed) => {
      skyMat.uniforms.uTime.value = elapsed;
    });
    return dome;
  }

  /**
   * 空間に漂う環境パーティクル（奥行き感＆空気感アップ・1ドローコール）
   */
  static _buildAmbientMotes(mapDef, animatedProps) {
    const count = 130;
    const positions = new Float32Array(count * 3);
    const half = mapDef.size * 0.46;
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * half * 2;
      positions[i * 3 + 1] = 0.8 + Math.random() * 14;
      positions[i * 3 + 2] = (Math.random() - 0.5) * half * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: ProceduralTextures.softGlowSprite(),
      color: mapDef.id === 'cyber_arena' ? 0x38e8ff : 0xbfd8ff,
      size: mapDef.id === 'cyber_arena' ? 0.38 : 0.32,
      transparent: true,
      opacity: mapDef.id === 'cyber_arena' ? 0.55 : 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    animatedProps.push((dt) => {
      points.rotation.y += dt * 0.015;
    });
    return points;
  }

  static _addCyberArenaDetails(group, mapDef, animatedProps) {
    const half = mapDef.size / 2;

    // 1. 中央フロア上空のホログラフィック・ボーダーエンブレム投影
    const emblemTex = ProceduralTextures.borderEmblem();
    const emblemMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(11.5, 11.5),
      new THREE.MeshBasicMaterial({
        map: emblemTex,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    emblemMesh.rotation.x = -Math.PI / 2;
    emblemMesh.position.set(0, 1.54, 0);
    group.add(emblemMesh);

    // 外周デジタル観客席＆壁面ホログラムエンブレム
    const wallEmblemMat = new THREE.MeshBasicMaterial({
      map: emblemTex,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const wallPanels = [
      { pos: [0, 6.2, -half + 0.5], ry: 0 },
      { pos: [0, 6.2, half - 0.5], ry: Math.PI },
    ];
    for (const wp of wallPanels) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), wallEmblemMat);
      m.position.set(...wp.pos);
      m.rotation.y = wp.ry;
      group.add(m);
    }

    // 外周上部のデジタル観覧ギャラリー（段差ネオンリング）
    const standMat = new THREE.MeshStandardMaterial({
      color: 0x0b1f38,
      emissive: 0x093152,
      emissiveIntensity: 0.55,
      roughness: 0.4,
      metalness: 0.6,
    });
    const neonStripMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff });
    for (const side of [-1, 1]) {
      const stand = new THREE.Mesh(new THREE.BoxGeometry(mapDef.size - 4, 2.2, 4.5), standMat);
      stand.position.set(0, mapDef.wallHeight + 1.1, side * (half + 2.4));
      group.add(stand);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(mapDef.size - 6, 0.16, 0.2), neonStripMat);
      strip.position.set(0, mapDef.wallHeight + 0.25, side * (half - 0.1));
      group.add(strip);
    }

    // 2. 宙を巡回する観測ドローン（4機）
    const droneBodyMat = new THREE.MeshStandardMaterial({ color: 0xe2f3ff, metalness: 0.7, roughness: 0.25 });
    const droneRingMat = new THREE.MeshBasicMaterial({ color: 0x34f5a8, side: THREE.DoubleSide });
    for (let i = 0; i < 4; i++) {
      const drone = new THREE.Group();
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 0), droneBodyMat);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.12, 18), droneRingMat);
      ring.rotation.x = Math.PI / 2;
      drone.add(core, ring);
      group.add(drone);

      const baseAngle = (i * Math.PI) / 2;
      const radius = 25 + (i % 2) * 7;
      const height = 11.5 + (i % 2) * 3.5;

      animatedProps.push((dt, elapsed) => {
        const a = baseAngle + elapsed * 0.24 * (i % 2 === 0 ? 1 : -1);
        drone.position.set(Math.cos(a) * radius, height + Math.sin(elapsed * 2 + i) * 0.9, Math.sin(a) * radius);
        core.rotation.y += dt * 1.8;
        ring.rotation.z -= dt * 2.2;
      });
    }

    // 中央ホログラム回転アニメーション
    animatedProps.push((dt) => {
      emblemMesh.rotation.z += dt * 0.18;
    });
  }

  static _addUrbanCityDetails(group, mapDef, animatedProps) {
    // 1. 交差点アスファルト：道路の白線（外側路肩ライン＋中央破線＋横断歩道）
    const whiteLineMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.62 });
    const yellowMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.55 });

    // 外側の道路白線（南北・東西の車道境界）
    for (const side of [-4.2, 4.2]) {
      for (const seg of [-28, 28]) {
        const edgeNS = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 34), whiteLineMat);
        edgeNS.rotation.x = -Math.PI / 2;
        edgeNS.position.set(side, 0.032, seg);
        const edgeEW = new THREE.Mesh(new THREE.PlaneGeometry(34, 0.18), whiteLineMat);
        edgeEW.rotation.x = -Math.PI / 2;
        edgeEW.position.set(seg, 0.032, side);
        group.add(edgeNS, edgeEW);
      }
    }

    for (let z = -42; z <= 42; z += 5.5) {
      if (Math.abs(z) < 9.5) continue;
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 2.6), whiteLineMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(0, 0.032, z);
      group.add(dash);
    }
    for (let x = -42; x <= 42; x += 5.5) {
      if (Math.abs(x) < 9.5) continue;
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.24), yellowMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(x, 0.032, 0);
      group.add(dash);
    }
    // 4方向の横断歩道
    for (let i = -3; i <= 3; i++) {
      const s1 = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 2.5), whiteLineMat);
      s1.rotation.x = -Math.PI / 2;
      s1.position.set(i * 1.05, 0.035, 9.5);
      const s2 = s1.clone();
      s2.position.set(i * 1.05, 0.035, -9.5);
      const s3 = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.55), whiteLineMat);
      s3.rotation.x = -Math.PI / 2;
      s3.position.set(9.5, 0.035, i * 1.05);
      const s4 = s3.clone();
      s4.position.set(-9.5, 0.035, i * 1.05);
      group.add(s1, s2, s3, s4);
    }

    // 2. 街灯＆地面の光だまり（三門市の夜の雰囲気）
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.55, roughness: 0.45 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe8a3 });
    const lightPoolGeo = new THREE.CircleGeometry(3.2, 18);
    lightPoolGeo.rotateX(-Math.PI / 2);
    const lightPoolMat = new THREE.MeshBasicMaterial({
      color: 0xffd27d,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const lampPositions = [
      [-6.2, 18], [6.2, 18], [-6.2, -18], [6.2, -18],
      [-28, 6.2], [28, -6.2],
    ];
    for (const [lx, lz] of lampPositions) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 6.2, 8), poleMat);
      pole.position.set(lx, 3.1, lz);
      pole.castShadow = true;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.1), poleMat);
      const dirX = lx < 0 ? 1 : -1;
      arm.position.set(lx + dirX * 0.5, 6.15, lz);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.30), lampMat);
      head.position.set(lx + dirX * 0.85, 6.08, lz);
      const pool = new THREE.Mesh(lightPoolGeo, lightPoolMat);
      pool.position.set(lx + dirX * 0.85, 0.04, lz);
      group.add(pole, arm, head, pool);
    }

    // 2.5 中央交差点の信号機（4基・赤/青が交互に点灯）
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.4 });
    const signalLamps = [];
    const signalCorners = [
      { x: -5.8, z: 7.4, ry: 0, phase: 0 },
      { x: 5.8, z: -7.4, ry: Math.PI, phase: 0 },
      { x: 5.8, z: 7.4, ry: -Math.PI / 2, phase: 1 },
      { x: -5.8, z: -7.4, ry: Math.PI / 2, phase: 1 },
    ];
    for (const sc of signalCorners) {
      const sigGroup = new THREE.Group();
      sigGroup.position.set(sc.x, 0, sc.z);
      sigGroup.rotation.y = sc.ry;

      const sPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.2, 8), poleMat);
      sPole.position.y = 2.6;
      sPole.castShadow = true;
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.36, 0.24), housingMat);
      box.position.set(0.65, 4.95, 0);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 0.08), poleMat);
      bar.position.set(0.35, 4.95, 0);

      const greenMat = new THREE.MeshBasicMaterial({ color: 0x10e888 });
      const yellowSigMat = new THREE.MeshBasicMaterial({ color: 0x3a2d12 });
      const redMat = new THREE.MeshBasicMaterial({ color: 0xff3b5c });

      const gLamp = new THREE.Mesh(new THREE.CircleGeometry(0.10, 12), greenMat);
      gLamp.position.set(0.35, 4.95, 0.13);
      const yLamp = new THREE.Mesh(new THREE.CircleGeometry(0.10, 12), yellowSigMat);
      yLamp.position.set(0.65, 4.95, 0.13);
      const rLamp = new THREE.Mesh(new THREE.CircleGeometry(0.10, 12), redMat);
      rLamp.position.set(0.95, 4.95, 0.13);

      sigGroup.add(sPole, bar, box, gLamp, yLamp, rLamp);
      group.add(sigGroup);
      signalLamps.push({ greenMat, redMat, phase: sc.phase });
    }

    animatedProps.push((_dt, elapsed) => {
      const cycle = Math.floor(elapsed / 8) % 2;
      for (const s of signalLamps) {
        const isGreen = cycle === s.phase;
        s.greenMat.color.setHex(isGreen ? 0x14f08a : 0x0d2b1f);
        s.redMat.color.setHex(isGreen ? 0x36101a : 0xff3b5c);
      }
    });

    // 3. ネオン看板（建物側面）
    const signs = [
      { text: '三門防衛線', bg: '#081829', fg: '#38e8ff', pos: [-13.9, 4.4, -14], ry: Math.PI / 2 },
      { text: 'TRION LAB', bg: '#180c2e', fg: '#c084fc', pos: [13.9, 4.4, 14], ry: -Math.PI / 2 },
      { text: 'BORDER CAFE', bg: '#261408', fg: '#ffb84d', pos: [22, 3.3, -12.9], ry: 0 },
      { text: 'MIKADO 24H', bg: '#07241c', fg: '#34f5a8', pos: [-22, 3.3, 12.9], ry: Math.PI },
    ];
    for (const sg of signs) {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(4.4, 1.65),
        new THREE.MeshBasicMaterial({ map: ProceduralTextures.neonSign(sg.text, sg.bg, sg.fg) })
      );
      mesh.position.set(...sg.pos);
      mesh.rotation.y = sg.ry;
      group.add(mesh);
    }

    // 4. 遠景ランドマーク：巨大ボーダー本部ビル（三門市象徴！）
    const hqGroup = new THREE.Group();
    hqGroup.position.set(0, 0, -92);

    const hqMat = new THREE.MeshStandardMaterial({
      color: 0x162235,
      metalness: 0.65,
      roughness: 0.3,
    });
    const hqGlow = new THREE.MeshBasicMaterial({ color: 0x38e8ff });

    const baseTower = new THREE.Mesh(new THREE.BoxGeometry(36, 42, 26), hqMat);
    baseTower.position.y = 21;
    const midTower = new THREE.Mesh(new THREE.BoxGeometry(24, 34, 20), hqMat);
    midTower.position.y = 58;
    const spire = new THREE.Mesh(new THREE.BoxGeometry(11, 24, 11), hqMat);
    spire.position.y = 86;

    // 本部の発光縦ライン
    for (const ox of [-9, 0, 9]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.7, 74, 0.7), hqGlow);
      strip.position.set(ox, 42, 13.3);
      hqGroup.add(strip);
    }
    const topRing = new THREE.Mesh(new THREE.BoxGeometry(13, 1.2, 13), hqGlow);
    topRing.position.y = 95;
    hqGroup.add(baseTower, midTower, spire, topRing);
    group.add(hqGroup);

    // 周囲の遠景シルエットビル群
    const bgMat = new THREE.MeshStandardMaterial({ color: 0x131c2b, roughness: 0.8 });
    const bgSpecs = [
      [-68, 22, -72, 18, 44, 18],
      [66, 26, -74, 20, 52, 18],
      [-76, 18, 20, 16, 36, 22],
      [76, 20, 26, 16, 40, 20],
      [-50, 16, 78, 22, 32, 16],
      [52, 20, 78, 20, 40, 18],
    ];
    for (const [x, y, z, w, h, d] of bgSpecs) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bgMat);
      b.position.set(x, y, z);
      group.add(b);
    }

    // 5. 空に不気味に浮かぶトリオンゲート（門）！
    const gateGroup = new THREE.Group();
    gateGroup.position.set(22, 34, -38);
    gateGroup.rotation.x = Math.PI / 2 - 0.25;
    gateGroup.rotation.y = -0.3;

    const gateCore = new THREE.Mesh(
      new THREE.CircleGeometry(6.8, 32),
      new THREE.MeshBasicMaterial({
        color: 0x160829,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      })
    );
    const gateInnerRing = new THREE.Mesh(
      new THREE.RingGeometry(6.6, 8.2, 32),
      new THREE.MeshBasicMaterial({
        color: 0xc026d3,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      })
    );
    const gateOuterRing = new THREE.Mesh(
      new THREE.RingGeometry(9.2, 10.1, 6),
      new THREE.MeshBasicMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      })
    );
    gateGroup.add(gateCore, gateInnerRing, gateOuterRing);
    group.add(gateGroup);

    animatedProps.push((dt, elapsed) => {
      gateOuterRing.rotation.z += dt * 0.45;
      gateInnerRing.rotation.z -= dt * 0.7;
      const pulse = 1 + Math.sin(elapsed * 2.4) * 0.06;
      gateInnerRing.scale.setScalar(pulse);
    });
  }

  /**
   * ショッピングモール（MIKADO MALL）の屋内吹き抜けアーチ・天井ネオン梁・ホログラム店舗看板
   */
  static _addShoppingMallDetails(group, mapDef, animatedProps) {
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.35 });
    const neonMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff });
    const warmMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });

    // 吹き抜け天井の鉄骨アーチ＆ネオン照明ライン
    for (let z = -30; z <= 30; z += 15) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(74, 0.7, 0.9), beamMat);
      beam.position.set(0, 12.6, z);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(66, 0.14, 0.24), z === 0 ? neonMat : warmMat);
      strip.position.set(0, 12.15, z);
      group.add(beam, strip);
    }

    // 2階回廊のガラス手すり（吹き抜け内側）
    const railMat = new THREE.MeshBasicMaterial({
      color: 0x38d9ff,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    });
    const railSpecs = [
      { x: 0, z: -27.1, w: 54, d: 0.12 },
      { x: 0, z: 27.1,  w: 54, d: 0.12 },
      { x: -27.1, z: 0, w: 0.12, d: 54 },
      { x: 27.1,  z: 0, w: 0.12, d: 54 },
    ];
    for (const r of railSpecs) {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(r.w, 1.0, r.d), railMat);
      glass.position.set(r.x, 4.8, r.z);
      group.add(glass);
    }

    // 中央アトリウム上空の回転ホログラムリング
    const atriumRing = new THREE.Mesh(
      new THREE.TorusGeometry(6.8, 0.12, 8, 36),
      new THREE.MeshBasicMaterial({ color: 0x38d9ff, transparent: true, opacity: 0.75 })
    );
    atriumRing.rotation.x = Math.PI / 2;
    atriumRing.position.set(0, 8.8, 0);
    group.add(atriumRing);

    // 店舗ネオン看板
    const signColors = [0x38e8ff, 0x34f5a8, 0xf59e0b, 0xf43f5e];
    const signCoords = [
      { x: -38, z: -18, ry: Math.PI / 2 },
      { x: -38, z: 18,  ry: Math.PI / 2 },
      { x: 38,  z: -18, ry: -Math.PI / 2 },
      { x: 38,  z: 18,  ry: -Math.PI / 2 },
    ];
    signCoords.forEach((sc, idx) => {
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(8.5, 1.6, 0.25),
        new THREE.MeshBasicMaterial({ color: signColors[idx % signColors.length] })
      );
      sign.position.set(sc.x, 7.6, sc.z);
      sign.rotation.y = sc.ry;
      group.add(sign);
    });

    animatedProps.push((dt, elapsed) => {
      atriumRing.rotation.z += dt * 0.6;
      atriumRing.position.y = 8.8 + Math.sin(elapsed * 1.8) * 0.35;
    });
  }

  /**
   * 三門市・河川敷＆大橋（MIKADO RIVERBANK）の水面帯・橋梁アーチ・河川敷街灯
   */
  static _addRiverbankDetails(group, mapDef, animatedProps) {
    // 河川敷中央を東西に流れる夜の水面ストリップ（視覚演出）
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0b2a4a,
      emissive: new THREE.Color(0x0a3d66),
      emissiveIntensity: 0.45,
      roughness: 0.16,
      metalness: 0.78,
    });
    const riverStrip = new THREE.Mesh(new THREE.PlaneGeometry(mapDef.size - 2, 16), waterMat);
    riverStrip.rotation.x = -Math.PI / 2;
    riverStrip.position.set(0, 0.03, 0);
    group.add(riverStrip);

    // 三門大橋のトラスアーチ＆ケーブル装飾（東西60m）
    const archMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.28 });
    const bridgeGlowMat = new THREE.MeshBasicMaterial({ color: 0x38d9ff });
    for (const zSide of [-5.3, 5.3]) {
      // 橋上ガードレール＋発光ライン
      const rail = new THREE.Mesh(new THREE.BoxGeometry(60, 0.9, 0.22), archMat);
      rail.position.set(0, 6.0, zSide);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(60, 0.12, 0.26), bridgeGlowMat);
      glow.position.set(0, 6.45, zSide);
      group.add(rail, glow);

      // 主塔2基
      for (const tx of [-18, 18]) {
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.9, 10.5, 0.9), archMat);
        pylon.position.set(tx, 10.2, zSide);
        const topLight = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfde68a }));
        topLight.position.set(tx, 15.6, zSide);
        group.add(pylon, topLight);
      }
    }

    // 河川敷の街灯
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    for (const lx of [-28, 0, 28]) {
      for (const lz of [-28, 28]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 6.8, 8), poleMat);
        pole.position.set(lx, 3.4, lz);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.24, 0.42), lampMat);
        lamp.position.set(lx, 6.8, lz);
        group.add(pole, lamp);
      }
    }

    animatedProps.push((_dt, elapsed) => {
      waterMat.emissiveIntensity = 0.38 + Math.sin(elapsed * 2.1) * 0.1;
    });
  }
}
