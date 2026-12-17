import * as THREE from 'three';
import { TEAMS, SQUAD_META } from '../config/constants.js';
import { getTriggerDef } from '../config/triggers.js';

/**
 * 鮮やかなエメラルドグリーンの正六角形ハニカムバリア用シェーダー。
 * - 被弾時の波紋（uHitPulse）
 * - 耐久値減少に応じたヒビ割れ（uDamage: 0〜1）をリアルタイム描画
 */
function createHoneycombShieldMaterial() {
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
function createBagwormCloakMaterial() {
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

const ALLY_HAIR_COLORS = [0x1b2334, 0x3b2a24, 0xc8d4e3];
const ENEMY_HAIR_COLORS = [0x5e1d26, 0x2a1f2d, 0x7c5a38];

/**
 * ボーダー隊員風タクティカルアバター（全関節＋半透明SFバイザー＋全11種トリガー3Dモデル＆展開・変形アニメーション）。
 */
export class CharacterModel {
  constructor(team, isPlayer = false, appearanceIndex = 0) {
    this.root = new THREE.Group();
    this.team = team;
    this.isPlayer = isPlayer;

    const isAlly = team === TEAMS.ALLY;
    const sq = SQUAD_META[team] || (isAlly ? SQUAD_META.ally : SQUAD_META.enemy);
    const jacketColor = sq.jacket;
    const jacketSub = sq.jacketSub;
    const pantsColor = isAlly ? 0x101826 : 0x191318;
    const bootsColor = 0x151a22;
    const accentHex = sq.accent;
    const emblemHex = sq.emblem;
    const visorHex = sq.visor;
    const skinColor = 0xf0cbb0;
    const hairPalette = isAlly ? ALLY_HAIR_COLORS : ENEMY_HAIR_COLORS;
    const hairColor = hairPalette[appearanceIndex % hairPalette.length];

    this.jacketMat = new THREE.MeshStandardMaterial({
      color: jacketColor,
      roughness: 0.64,
      metalness: 0.14,
    });
    this.jacketSubMat = new THREE.MeshStandardMaterial({
      color: jacketSub,
      roughness: 0.54,
      metalness: 0.20,
    });
    this.pantsMat = new THREE.MeshStandardMaterial({
      color: pantsColor,
      roughness: 0.76,
      metalness: 0.06,
    });
    this.bootsMat = new THREE.MeshStandardMaterial({
      color: bootsColor,
      roughness: 0.52,
      metalness: 0.22,
    });
    this.skinMat = new THREE.MeshStandardMaterial({
      color: skinColor,
      roughness: 0.72,
      metalness: 0.02,
    });
    this.hairMat = new THREE.MeshStandardMaterial({
      color: hairColor,
      roughness: 0.56,
      metalness: 0.08,
    });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: isAlly ? 0x152238 : 0x45121d });
    this.eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

    // 半透明発光SFバイザー（敵：赤系 / 味方：シアン系）
    this.visorMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(visorHex).multiplyScalar(1.22),
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    // 全身を走る細いトリオン回路ライン＆隊章エンブレム
    this.lineMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: new THREE.Color(accentHex),
      emissiveIntensity: 0.85,
      roughness: 0.3,
      metalness: 0.15,
    });
    this.emblemMat = new THREE.MeshStandardMaterial({
      color: emblemHex,
      emissive: new THREE.Color(emblemHex),
      emissiveIntensity: 0.9,
      roughness: 0.28,
    });

    // 接地コンタクトシャドウ
    const shadowGeo = new THREE.CircleGeometry(0.58, 20);
    shadowGeo.rotateX(-Math.PI / 2);
    this.groundShadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    );
    this.groundShadow.position.y = 0.025;
    this.root.add(this.groundShadow);

    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    // ---------------------------------------------------------
    // 1. 胴体・腰（ハイカラー隊服＋胸部プロテクター＋腰ベルト＋隊章＋トリオン回路ライン）
    // ---------------------------------------------------------
    this.upperBody = new THREE.Group();
    this.upperBody.position.set(0, 0.88, 0);
    this.bodyGroup.add(this.upperBody);

    const waist = this._mesh(new THREE.CylinderGeometry(0.165, 0.155, 0.25, 12), this.jacketMat);
    waist.scale.set(1.12, 1, 0.72);
    waist.position.y = 0.125;
    const chest = this._mesh(new THREE.CylinderGeometry(0.205, 0.165, 0.35, 12), this.jacketMat);
    chest.scale.set(1.14, 1, 0.74);
    chest.position.y = 0.40;
    const shoulderBridge = this._mesh(new THREE.CapsuleGeometry(0.082, 0.30, 6, 10), this.jacketSubMat);
    shoulderBridge.rotation.z = Math.PI / 2;
    shoulderBridge.position.set(0, 0.525, 0);
    this.upperBody.add(waist, chest, shoulderBridge);

    // 胸部プロテクター（別パーツ）＆トリオン回路ライン
    const chestProtector = this._mesh(new THREE.BoxGeometry(0.32, 0.24, 0.05), this.jacketSubMat);
    chestProtector.position.set(0, 0.41, -0.128);
    const backProtector = this._mesh(new THREE.BoxGeometry(0.28, 0.28, 0.05), this.jacketSubMat);
    backProtector.position.set(0, 0.39, 0.125);
    const zipLine = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.48, 0.02), this.lineMat);
    zipLine.position.set(0, 0.32, -0.155);
    const chestLine = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.022, 0.28), this.lineMat);
    chestLine.position.set(0, 0.49, 0);
    const backCircuit = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.36, 0.02), this.lineMat);
    backCircuit.position.set(0, 0.37, 0.155);
    const badgeChest = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), this.emblemMat);
    badgeChest.position.set(-0.11, 0.44, -0.158);
    badgeChest.scale.set(1.0, 1.2, 0.35);
    this.upperBody.add(chestProtector, backProtector, zipLine, chestLine, backCircuit, badgeChest);

    // ハイカラー立ち襟＋首
    const collar = this._mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.105, 12), this.jacketSubMat);
    collar.position.set(0, 0.595, 0);
    const collarTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.116, 0.018, 12), this.lineMat);
    collarTrim.position.set(0, 0.642, 0);
    const neck = this._mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.11, 10), this.skinMat);
    neck.position.set(0, 0.66, 0);
    this.upperBody.add(collar, collarTrim, neck);

    // 腰ベルト＋隊服フラップ＋サイドホルスター
    const belt = this._mesh(new THREE.CylinderGeometry(0.175, 0.18, 0.068, 12), this.bootsMat);
    belt.scale.set(1.12, 1, 0.75);
    belt.position.set(0, 0.02, 0);
    const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 0.03), this.lineMat);
    beltBuckle.position.set(0, 0.02, -0.135);
    const skirtBack = this._mesh(new THREE.BoxGeometry(0.36, 0.22, 0.045), this.jacketMat);
    skirtBack.position.set(0, -0.095, 0.115);
    skirtBack.rotation.x = 0.14;
    const skirtSideL = this._mesh(new THREE.BoxGeometry(0.045, 0.19, 0.21), this.jacketMat);
    skirtSideL.position.set(-0.195, -0.085, 0.01);
    skirtSideL.rotation.z = -0.11;
    const skirtSideR = skirtSideL.clone();
    skirtSideR.position.x = 0.195;
    skirtSideR.rotation.z = 0.11;
    this.upperBody.add(belt, beltBuckle, skirtBack, skirtSideL, skirtSideR);

    // ---------------------------------------------------------
    // 2. 頭部（人間の顔＋立体毛束ヘア＋半透明発光SFバイザーゴーグル）
    // ---------------------------------------------------------
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.80, 0);
    this.upperBody.add(this.headGroup);

    const skull = this._mesh(new THREE.SphereGeometry(0.132, 16, 14), this.skinMat);
    skull.scale.set(0.95, 1.08, 0.98);
    const jaw = this._mesh(new THREE.ConeGeometry(0.095, 0.10, 10), this.skinMat);
    jaw.rotation.x = Math.PI;
    jaw.position.set(0, -0.115, -0.015);
    const earL = this._mesh(new THREE.SphereGeometry(0.032, 8, 8), this.skinMat);
    earL.scale.set(0.55, 1.15, 0.85);
    earL.position.set(-0.122, -0.01, 0.01);
    const earR = earL.clone();
    earR.position.x = 0.122;
    this.headGroup.add(skull, jaw, earL, earR);

    // 目＆眉（バイザー越しに透けて見える）
    const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const sx of [-1, 1]) {
      const eyeWhite = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.034, 0.012), this.eyeWhiteMat);
      eyeWhite.position.set(sx * 0.050, -0.012, -0.118);
      eyeWhite.rotation.y = sx * -0.18;
      const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.030, 0.016), this.eyeMat);
      pupil.position.set(sx * 0.049, -0.013, -0.121);
      pupil.rotation.y = sx * -0.18;
      const catchLight = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.010, 0.018), catchlightMat);
      catchLight.position.set(sx * 0.044, -0.005, -0.123);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.011, 0.014), this.hairMat);
      brow.position.set(sx * 0.052, 0.026, -0.121);
      brow.rotation.z = sx * -0.09;
      this.headGroup.add(eyeWhite, pupil, catchLight, brow);
    }

    // 半透明発光SFタクティカルバイザー＆側面通信ユニット
    const visorArc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.138, 0.138, 0.064, 16, 1, true, Math.PI * 0.68, Math.PI * 0.64),
      this.visorMat
    );
    visorArc.position.set(0, -0.006, -0.008);
    const visorFrameTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.012, 16, 1, true, Math.PI * 0.66, Math.PI * 0.68),
      this.lineMat
    );
    visorFrameTop.position.set(0, 0.026, -0.008);
    const commL = this._mesh(new THREE.BoxGeometry(0.028, 0.055, 0.065), this.jacketSubMat);
    commL.position.set(-0.135, -0.005, 0.005);
    const commR = commL.clone();
    commR.position.x = 0.135;
    this.headGroup.add(visorArc, visorFrameTop, commL, commR);

    // 立体ヘアスタイル
    const hairCrown = this._mesh(new THREE.SphereGeometry(0.144, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), this.hairMat);
    hairCrown.scale.set(1.0, 1.05, 1.05);
    hairCrown.position.set(0, 0.02, 0.015);
    this.headGroup.add(hairCrown);

    const lockGeo = new THREE.ConeGeometry(0.048, 0.16, 6);
    const backLocks = [
      [0, -0.03, 0.135, 0.25, 0],
      [-0.065, -0.03, 0.12, 0.22, -0.25],
      [0.065, -0.03, 0.12, 0.22, 0.25],
      [-0.115, -0.01, 0.05, 0.12, -0.35],
      [0.115, -0.01, 0.05, 0.12, 0.35],
    ];
    for (const [lx, ly, lz, rx, rz] of backLocks) {
      const l = this._mesh(lockGeo, this.hairMat);
      l.position.set(lx, ly, lz);
      l.rotation.set(Math.PI + rx, 0, rz);
      this.headGroup.add(l);
    }

    const bangGeo = new THREE.ConeGeometry(0.038, 0.12, 5);
    const bangs = [
      [-0.01, 0.06, -0.13, -0.18, 0.16],
      [-0.065, 0.055, -0.115, -0.14, -0.22],
      [0.062, 0.055, -0.115, -0.14, 0.24],
    ];
    for (const [bx, by, bz, rx, rz] of bangs) {
      const b = this._mesh(bangGeo, this.hairMat);
      b.position.set(bx, by, bz);
      b.rotation.set(Math.PI + rx, 0, rz);
      this.headGroup.add(b);
    }

    const spike = this._mesh(new THREE.ConeGeometry(0.034, 0.10, 5), this.hairMat);
    spike.position.set(0.02, 0.16, 0.02);
    spike.rotation.set(-0.32, 0, -0.28);
    this.headGroup.add(spike);

    // ---------------------------------------------------------
    // 3. 両脚（股関節 → 膝関節 → 足首関節の3段関節）
    // ---------------------------------------------------------
    this.leftLeg = this._createArticulatedLeg(-0.115, 0.86);
    this.rightLeg = this._createArticulatedLeg(0.115, 0.86);
    this.bodyGroup.add(this.leftLeg.hip, this.rightLeg.hip);

    // ---------------------------------------------------------
    // 4. 両腕（肩アーマー付き肩関節 → 肘関節 → 手首関節の3段関節）
    // ---------------------------------------------------------
    this.leftArm = this._createArticulatedArm(-0.265, 0.51, -1);
    this.rightArm = this._createArticulatedArm(0.265, 0.51, 1);
    this.upperBody.add(this.leftArm.shoulder, this.rightArm.shoulder);

    // 両手それぞれの独立トリガー3Dモデル（メイン・サブ同時起動を完全視覚化！）
    this.mainWeaponPivot = this.rightArm.wrist;
    this.subWeaponPivot = this.leftArm.wrist;

    this.mainVisual = this._buildHandVisuals('main');
    this.subVisual = this._buildHandVisuals('sub');
    this.mainWeaponPivot.add(this.mainVisual.group);
    this.subWeaponPivot.add(this.subVisual.group);

    // 緑色ハニカムシールド（通常）＆ 青色大型エネルギー盾（レイガスト・シールド展開時）
    this.shieldMat = createHoneycombShieldMaterial();
    this.shieldMesh = this._createShieldMesh();
    this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);

    this.raygustShieldMesh = this._createRaygustGuardMesh();
    this.raygustShieldMesh.visible = false;
    this.root.add(this.raygustShieldMesh);

    // バッグワーム（首元〜背中・肩全体を覆うフード付きタクティカルマント）
    this.bagwormMat = createBagwormCloakMaterial();
    this.bagwormMesh = this._createBagwormMesh();
    this.bagwormMesh.visible = false;
    this.upperBody.add(this.bagwormMesh);

    // レッドバレット（鉛弾）付着時の黒い金属の重り3Dメッシュ群（1〜4スタック対応）
    this.leadWeightMeshes = this._createLeadWeights();
    for (const lw of this.leadWeightMeshes) {
      lw.visible = false;
      this.bodyGroup.add(lw);
    }

    // 頭上3Dトリオンバー
    this.overheadBar = null;
    if (!isPlayer) {
      this.overheadBar = this._createOverheadBar(accentHex);
      this.root.add(this.overheadBar.group);
    }

    // アニメーション＆展開ステート
    this.animTime = 0;
    this.shaderTime = 0;
    this.mainSwingTimer = 0;
    this.subSwingTimer = 0;
    this.mainRecoilTimer = 0;
    this.subRecoilTimer = 0;
    this.hitFlashTimer = 0;
    this.hitFlinchTimer = 0;
    this.senkuFlashTimer = 0;
    this.mantisFlashTimer = 0;
    this.thrusterFxTimer = 0;

    // 武器の展開アニメーション進捗（0→1で「シュッ！」と伸びる）
    this._lastTriggerId = { main: null, sub: null };
    this._deployAnim = { main: 1, sub: 1 };
    this._raygustMorph = 0; // 0 = Blade, 1 = Shield
    this._currentSelfOpacity = 1.0;

    // 自キャラ半透明化＋バッグワーム光学迷彩用マテリアル収集
    this._bodyFadeMaterials = [];
    const seen = new Set();
    this.bodyGroup.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m === this.bagwormMat || seen.has(m)) continue;
        seen.add(m);
        this._bodyFadeMaterials.push({
          mat: m,
          baseOpacity: m.opacity ?? 1,
          baseTransparent: Boolean(m.transparent),
          baseDepthWrite: m.depthWrite !== undefined ? m.depthWrite : true,
        });
      }
    });
  }

  _mesh(geo, mat) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  _createArticulatedLeg(x, y) {
    const hip = new THREE.Group();
    hip.position.set(x, y, 0);

    const thigh = this._mesh(new THREE.CapsuleGeometry(0.076, 0.25, 6, 10), this.pantsMat);
    thigh.position.y = -0.20;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.40, 0);
    hip.add(knee);

    const shin = this._mesh(new THREE.CapsuleGeometry(0.066, 0.23, 6, 10), this.pantsMat);
    shin.position.y = -0.17;
    const sideLine = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.28, 0.018), this.lineMat);
    sideLine.position.set(x < 0 ? -0.068 : 0.068, -0.17, 0);
    knee.add(shin, sideLine);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.36, 0);
    knee.add(ankle);

    const boot = this._mesh(new THREE.BoxGeometry(0.13, 0.11, 0.24), this.bootsMat);
    boot.position.set(0, -0.04, -0.045);
    const bootTrim = new THREE.Mesh(new THREE.BoxGeometry(0.134, 0.018, 0.244), this.lineMat);
    bootTrim.position.set(0, 0.01, -0.045);
    ankle.add(boot, bootTrim);

    return { hip, knee, ankle };
  }

  _createArticulatedArm(x, y, sideSign) {
    const shoulder = new THREE.Group();
    shoulder.position.set(x, y, 0);

    // スタイリッシュなコンパクト肩アーマー＋発光エンブレム
    const cap = this._mesh(new THREE.BoxGeometry(0.135, 0.10, 0.155), this.jacketSubMat);
    cap.position.set(sideSign * 0.015, 0.005, 0);
    cap.rotation.z = -sideSign * 0.16;
    const capEmblem = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.048, 0.048), this.emblemMat);
    capEmblem.position.set(sideSign * 0.085, 0.005, 0);
    const upper = this._mesh(new THREE.CapsuleGeometry(0.055, 0.16, 6, 8), this.jacketMat);
    upper.position.y = -0.14;
    shoulder.add(cap, capEmblem, upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.27, 0);
    shoulder.add(elbow);

    const forearm = this._mesh(new THREE.CapsuleGeometry(0.052, 0.15, 6, 8), this.jacketSubMat);
    forearm.position.y = -0.12;
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.022, 10), this.lineMat);
    cuff.position.y = -0.21;
    elbow.add(forearm, cuff);

    const wrist = new THREE.Group();
    wrist.position.set(0, -0.265, -0.02);
    elbow.add(wrist);

    const hand = this._mesh(new THREE.SphereGeometry(0.046, 8, 8), this.bootsMat);
    wrist.add(hand);

    return { shoulder, elbow, wrist };
  }

  _buildHandVisuals(hand) {
    const group = new THREE.Group();

    // 1. 弧月（黒いSF柄＋鍔＋白銀〜青白く「シュッ！」と伸長する刀身）
    const kogetsu = new THREE.Group();
    const kHilt = this._mesh(
      new THREE.CylinderGeometry(0.024, 0.026, 0.30, 8),
      new THREE.MeshStandardMaterial({ color: 0x0e1420, roughness: 0.45, metalness: 0.5 })
    );
    kHilt.rotation.x = Math.PI / 2;
    const kGuard = this._mesh(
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

    // 4. アイビス（重厚な大型SFスナイパーライフル＋赤いレーザーサイト照準線）
    const ibis = new THREE.Group();
    const rifleBody = this._mesh(
      new THREE.BoxGeometry(0.11, 0.16, 0.92),
      new THREE.MeshStandardMaterial({ color: 0x162033, metalness: 0.65, roughness: 0.30 })
    );
    rifleBody.position.set(0, 0.04, -0.34);
    const rifleStock = this._mesh(
      new THREE.BoxGeometry(0.08, 0.14, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 })
    );
    rifleStock.position.set(0, 0.01, 0.24);
    const rifleBarrel = this._mesh(
      new THREE.CylinderGeometry(0.032, 0.046, 1.62, 8),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.24 })
    );
    rifleBarrel.rotation.x = Math.PI / 2;
    rifleBarrel.position.set(0, 0.06, -1.26);
    const muzzleBrake = this._mesh(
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
    const scopeTube = this._mesh(
      new THREE.CylinderGeometry(0.038, 0.042, 0.44, 10),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.65, roughness: 0.25 })
    );
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, 0.175, -0.38);

    // 銃口から前方へ伸びる細いレーザーサイト（アイビス赤 / ライトニング青 / イーグレット金）
    const laserGeo = new THREE.CylinderGeometry(0.006, 0.006, 42, 5);
    laserGeo.rotateX(Math.PI / 2);
    laserGeo.translate(0, 0, -21);
    const laserSightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff2a55).multiplyScalar(1.4),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const laserSight = new THREE.Mesh(laserGeo, laserSightMat);
    laserSight.position.set(0, 0.06, -2.14);
    ibis.add(rifleBody, rifleStock, rifleBarrel, muzzleBrake, rifleRail, scopeTube, laserSight);
    ibis.visible = false;
    group.add(ibis);

    // 5. 旋空・グラスホッパー：手元のホログラム発動リング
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
    const rgHilt = this._mesh(
      new THREE.BoxGeometry(0.10, 0.16, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x1b2638, metalness: 0.72, roughness: 0.28 })
    );
    const rgNozzle = this._mesh(
      new THREE.CylinderGeometry(0.048, 0.065, 0.12, 8),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.22 })
    );
    rgNozzle.rotation.x = Math.PI / 2;
    rgNozzle.position.set(0, 0.01, 0.21);

    // 変形するエネルギー本体（ブレード：細長く厚い光刃 ⇔ シールド：幅広エネルギー大盾）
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

    // スラスター噴射炎（柄後方から激しく噴き出す青白い二重ジェットバーニア！）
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

    // 7. 通常シールド待機時：手首の六角形エメラルド・エミッター（同時起動が3Dで即わかる！）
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
      holoRing,
      ringMat,
      raygust,
      rgEnergy,
      thrusterFlame,
      shieldEmitter,
    };
  }

  _createShieldMesh() {
    const group = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.95), this.shieldMat);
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

  _createRaygustGuardMesh() {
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
    // 盾を構えたままスラスター噴射した際の背面バーニア炎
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

  _createBagwormMesh() {
    const group = new THREE.Group();
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.34), this.bagwormMat);
    hood.position.set(0, 0.81, 0.04);
    const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 0.40), this.bagwormMat);
    shoulders.position.set(0, 0.54, 0.04);
    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.04, 0.08), this.bagwormMat);
    cape.position.set(0, 0.04, 0.21);
    cape.rotation.x = 0.16;
    group.add(hood, shoulders, cape);
    return group;
  }

  _createLeadWeights() {
    const leadMat = new THREE.MeshStandardMaterial({
      color: 0x16141e,
      emissive: new THREE.Color(0x2d1646),
      emissiveIntensity: 0.55,
      roughness: 0.38,
      metalness: 0.78,
    });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.75 });
    const specs = [
      // Lv1: 右脚・足首に張り付く黒い鉛ブロック
      { geo: new THREE.BoxGeometry(0.34, 0.36, 0.34), pos: [0.22, 0.34, 0.04], rot: [0.18, 0.4, 0.12] },
      // Lv2: 左肩・胴体横に張り付く重い鉛塊
      { geo: new THREE.BoxGeometry(0.42, 0.38, 0.36), pos: [-0.28, 1.24, -0.06], rot: [-0.2, 0.35, -0.25] },
      // Lv3: 左足首を地面に縫い付ける巨大な鉛の重り
      { geo: new THREE.DodecahedronGeometry(0.32, 0), pos: [-0.24, 0.30, 0.08], rot: [0.3, 0.2, 0.5] },
      // Lv4: 背中〜右肩を押し潰す特大の鉛塊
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

  _createOverheadBar(accentColor) {
    const group = new THREE.Group();
    group.position.set(0, 2.28, 0);

    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.14, 0.12),
      new THREE.MeshBasicMaterial({ color: 0x040a14, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.06, 0.07),
      new THREE.MeshBasicMaterial({ color: accentColor, side: THREE.DoubleSide })
    );
    fill.position.z = 0.01;
    group.add(bg, fill);
    return { group, fill };
  }

  updateOverheadBar(camera, hpRatio, visible) {
    if (!this.overheadBar) return;
    this.overheadBar.group.visible = visible;
    if (!visible) return;
    const clamped = Math.max(0.001, Math.min(1, hpRatio));
    this.overheadBar.fill.scale.x = clamped;
    this.overheadBar.fill.position.x = -(1 - clamped) * 0.53;
    this.overheadBar.group.lookAt(camera.position);
  }

  setSelfOpacity(alpha) {
    if (!this.isPlayer) return;
    this._currentSelfOpacity = Math.max(0.22, Math.min(1.0, alpha));
  }

  triggerSwing(hand) {
    if (hand === 'main') this.mainSwingTimer = 0.26;
    else this.subSwingTimer = 0.26;
  }

  triggerSenkuExtend() {
    this.senkuFlashTimer = 0.36;
  }

  triggerMantisExtend() {
    this.mantisFlashTimer = 0.34;
  }

  triggerThrusterFlame(duration = 0.32) {
    this.thrusterFxTimer = Math.max(this.thrusterFxTimer, duration);
  }

  triggerRecoil(hand) {
    if (hand === 'main') this.mainRecoilTimer = 0.16;
    else this.subRecoilTimer = 0.16;
  }

  triggerHitFlash() {
    this.hitFlashTimer = 0.18;
    this.hitFlinchTimer = 0.22;
  }

  triggerShieldPulse() {
    this.shieldMat.uniforms.uHitPulse.value = 1.0;
  }

  update(dt, fighter) {
    this.shaderTime += dt;
    this.shieldMat.uniforms.uTime.value = this.shaderTime;
    this.shieldMat.uniforms.uHitPulse.value = Math.max(0, this.shieldMat.uniforms.uHitPulse.value - dt * 3.8);
    this.shieldMat.uniforms.uDamage.value = Math.max(0, 1 - fighter.shieldHp / Math.max(1, fighter.shieldMaxHp));
    this.bagwormMat.uniforms.uTime.value = this.shaderTime;

    if (this.senkuFlashTimer > 0) this.senkuFlashTimer = Math.max(0, this.senkuFlashTimer - dt);
    if (this.mantisFlashTimer > 0) this.mantisFlashTimer = Math.max(0, this.mantisFlashTimer - dt);
    if (this.thrusterFxTimer > 0) this.thrusterFxTimer = Math.max(0, this.thrusterFxTimer - dt);

    this.root.position.copy(fighter.position);
    this.root.rotation.y = fighter.yaw;

    // 接地シャドウ
    const airScale = Math.max(0.35, 1 - fighter.position.y * 0.08);
    this.groundShadow.scale.setScalar(airScale);
    this.groundShadow.material.opacity = fighter.grounded ? 0.36 : 0.16 * airScale;

    // 被弾時のトリオンノイズ明滅＆仰け反り
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      const flicker = Math.sin(this.shaderTime * 65) > 0 ? 0.85 : 0.35;
      this.jacketSubMat.emissive.setHex(0xff8c38);
      this.jacketSubMat.emissiveIntensity = (this.hitFlashTimer / 0.18) * flicker;
    } else if (this.jacketSubMat.emissiveIntensity > 0) {
      this.jacketSubMat.emissiveIntensity = 0;
    }

    let flinchLean = 0;
    if (this.hitFlinchTimer > 0) {
      this.hitFlinchTimer = Math.max(0, this.hitFlinchTimer - dt);
      flinchLean = Math.sin((this.hitFlinchTimer / 0.22) * Math.PI) * 0.28;
    }

    // 自キャラ半透明化 ＋ カメレオン完全光学迷彩 ＋ バッグワーム光学迷彩の統合適用
    let stealthAlpha = 1.0;
    if (fighter.chameleonActive) {
      stealthAlpha = (fighter.isPlayer || fighter.team === TEAMS.ALLY) ? 0.24 : 0.05;
    } else if (fighter.bagwormActive) {
      stealthAlpha = 0.56 + Math.sin(this.shaderTime * 9.0) * 0.08;
    }
    const finalAlpha = Math.min(this.isPlayer ? this._currentSelfOpacity : 1.0, stealthAlpha);
    const faded = finalAlpha < 0.97;
    for (const item of this._bodyFadeMaterials) {
      item.mat.transparent = faded ? true : item.baseTransparent;
      item.mat.opacity = item.baseOpacity * finalAlpha;
      item.mat.depthWrite = faded ? false : item.baseDepthWrite;
    }

    const horizSpeed = Math.hypot(fighter.velocity.x, fighter.velocity.z);
    // フレームレート非依存の指数補間（60fps/120fps/低FPSでも均一な滑らかさで遷移）
    const lerpK = 1 - Math.exp(-13 * dt);
    const armK = 1 - Math.exp(-18 * dt);

    let targetUpperTwist = 0.12;
    let targetUpperLean = -0.06;

    if (!fighter.grounded) {
      // ジャンプ・空中姿勢（足首も伸ばしてダイナミックに）
      this.bodyGroup.position.y += (0.04 - this.bodyGroup.position.y) * lerpK;
      this.leftLeg.hip.rotation.x += (0.58 - this.leftLeg.hip.rotation.x) * lerpK;
      this.leftLeg.knee.rotation.x += (-0.85 - this.leftLeg.knee.rotation.x) * lerpK;
      this.leftLeg.ankle.rotation.x += (-0.35 - this.leftLeg.ankle.rotation.x) * lerpK;
      this.rightLeg.hip.rotation.x += (-0.25 - this.rightLeg.hip.rotation.x) * lerpK;
      this.rightLeg.knee.rotation.x += (-0.52 - this.rightLeg.knee.rotation.x) * lerpK;
      this.rightLeg.ankle.rotation.x += (-0.25 - this.rightLeg.ankle.rotation.x) * lerpK;
      targetUpperLean = -0.15;
    } else if (horizSpeed > 0.35) {
      // 走行・ダッシュモーション（膝・足首連動＋前傾＋上半身ひねり）
      this.animTime += dt * Math.min(18, horizSpeed * 1.48);
      const s = Math.sin(this.animTime);
      const c = Math.cos(this.animTime);

      this.leftLeg.hip.rotation.x = s * 0.72;
      this.leftLeg.knee.rotation.x = -Math.max(0.10, -c * 0.85 + 0.18);
      this.leftLeg.ankle.rotation.x = -s * 0.25;
      this.rightLeg.hip.rotation.x = -s * 0.72;
      this.rightLeg.knee.rotation.x = -Math.max(0.10, c * 0.85 + 0.18);
      this.rightLeg.ankle.rotation.x = s * 0.25;

      this.bodyGroup.position.y = Math.abs(s) * 0.055 - 0.03;
      targetUpperLean = fighter.stepTimer > 0 ? -0.26 : -0.15;
      targetUpperTwist = -s * 0.18;
    } else {
      // 待機時の戦闘構え（軽く膝を曲げ、呼吸に合わせて揺れる）
      const breath = Math.sin(this.shaderTime * 2.5);
      this.bodyGroup.position.y += (-0.045 + breath * 0.016 - this.bodyGroup.position.y) * lerpK;
      this.leftLeg.hip.rotation.x += (0.20 - this.leftLeg.hip.rotation.x) * lerpK;
      this.leftLeg.knee.rotation.x += (-0.36 - this.leftLeg.knee.rotation.x) * lerpK;
      this.leftLeg.ankle.rotation.x += (0.16 - this.leftLeg.ankle.rotation.x) * lerpK;
      this.rightLeg.hip.rotation.x += (-0.12 - this.rightLeg.hip.rotation.x) * lerpK;
      this.rightLeg.knee.rotation.x += (-0.28 - this.rightLeg.knee.rotation.x) * lerpK;
      this.rightLeg.ankle.rotation.x += (0.12 - this.rightLeg.ankle.rotation.x) * lerpK;
      targetUpperTwist = 0.14;
      targetUpperLean = -0.06 + breath * 0.015;
    }

    // 腕の基本構え（両手前方 +X 回転 ＋ スナイパー3種両手狙撃構え）
    const mainTrig = fighter.getActiveTriggerId('main');
    const subTrig = fighter.getActiveTriggerId('sub');
    const isSniperId = (id) => id === 'ibis' || id === 'lightning' || id === 'egret';
    const isRangedId = (id) => id === 'asteroid' || id === 'hound' || id === 'meteora' || id === 'viper' || isSniperId(id);
    const mainIsRanged = isRangedId(mainTrig);
    const subIsRanged = isRangedId(subTrig);
    const holdingIbisMain = isSniperId(mainTrig);
    const holdingIbisSub = isSniperId(subTrig);

    let rShoulderX = fighter.shieldActive && fighter.shieldHand === 'main' ? 1.18 : mainIsRanged ? 1.12 : 0.44;
    let rShoulderZ = 0.08;
    let rElbowX = fighter.shieldActive && fighter.shieldHand === 'main' ? 0.28 : mainIsRanged ? 0.34 : 0.78;

    let lShoulderX = fighter.shieldActive && fighter.shieldHand === 'sub' ? 1.18 : subIsRanged ? 1.12 : 0.44;
    let lShoulderZ = -0.08;
    let lElbowX = fighter.shieldActive && fighter.shieldHand === 'sub' ? 0.28 : subIsRanged ? 0.34 : 0.78;

    // アイビス装備時：反対の手が添えて両手構え姿勢に！
    if (holdingIbisMain && !fighter.shieldActive && this.subSwingTimer <= 0) {
      rShoulderX = 1.28;
      rElbowX = 0.25;
      lShoulderX = 1.16;
      lShoulderZ = 0.26;
      lElbowX = 0.52;
      targetUpperTwist = 0.26;
    } else if (holdingIbisSub && !fighter.shieldActive && this.mainSwingTimer <= 0) {
      lShoulderX = 1.28;
      lElbowX = 0.25;
      rShoulderX = 1.16;
      rShoulderZ = -0.26;
      rElbowX = 0.52;
      targetUpperTwist = -0.26;
    } else if (horizSpeed > 0.35 && fighter.grounded) {
      // 走行モーション：手を前に構えてリズミカルに振る
      const s = Math.sin(this.animTime);
      if (!mainIsRanged && !(fighter.shieldActive && fighter.shieldHand === 'main')) {
        rShoulderX = 0.62 + s * 0.28;
        rElbowX = 1.05 + s * 0.14;
      }
      if (!subIsRanged && !(fighter.shieldActive && fighter.shieldHand === 'sub')) {
        lShoulderX = 0.62 - s * 0.28;
        lElbowX = 1.05 - s * 0.14;
      }
    } else if (!fighter.grounded) {
      if (!mainIsRanged) { rShoulderX = 0.78; rElbowX = 0.85; }
      if (!subIsRanged) { lShoulderX = 0.78; lElbowX = 0.85; }
    }

    // 斬撃＆射撃反動モーション
    if (this.mainSwingTimer > 0) {
      this.mainSwingTimer = Math.max(0, this.mainSwingTimer - dt);
      const p = 1 - this.mainSwingTimer / 0.26;
      rShoulderX = 2.25 - p * 2.15;
      rShoulderZ = 0.45 - p * 0.85;
      rElbowX = 0.30;
      targetUpperTwist = -0.45 + p * 0.92;
    } else if (this.mainRecoilTimer > 0) {
      this.mainRecoilTimer = Math.max(0, this.mainRecoilTimer - dt);
      const k = this.mainRecoilTimer / 0.16;
      rShoulderX = (holdingIbisMain ? 1.48 : 1.22) + k * (holdingIbisMain ? 0.38 : 0.22);
      rElbowX = 0.24;
      targetUpperTwist = 0.22;
      if (holdingIbisMain) flinchLean += k * 0.12;
    }

    if (this.subSwingTimer > 0) {
      this.subSwingTimer = Math.max(0, this.subSwingTimer - dt);
      const p = 1 - this.subSwingTimer / 0.26;
      lShoulderX = 2.25 - p * 2.15;
      lShoulderZ = -0.45 + p * 0.85;
      lElbowX = 0.30;
      targetUpperTwist = 0.45 - p * 0.92;
    } else if (this.subRecoilTimer > 0) {
      this.subRecoilTimer = Math.max(0, this.subRecoilTimer - dt);
      const k = this.subRecoilTimer / 0.16;
      lShoulderX = (holdingIbisSub ? 1.48 : 1.22) + k * (holdingIbisSub ? 0.38 : 0.22);
      lElbowX = 0.24;
      targetUpperTwist = -0.22;
      if (holdingIbisSub) flinchLean += k * 0.12;
    }

    this.upperBody.rotation.y += (targetUpperTwist - this.upperBody.rotation.y) * lerpK;
    this.upperBody.rotation.x += (targetUpperLean + flinchLean - this.upperBody.rotation.x) * lerpK;
    this.headGroup.rotation.y = -this.upperBody.rotation.y * 0.78;
    this.headGroup.rotation.x = Math.max(-0.4, Math.min(0.4, fighter.pitch * 0.45));

    this.rightArm.shoulder.rotation.x += (rShoulderX - this.rightArm.shoulder.rotation.x) * armK;
    this.rightArm.shoulder.rotation.z += (rShoulderZ - this.rightArm.shoulder.rotation.z) * armK;
    this.rightArm.elbow.rotation.x += (rElbowX - this.rightArm.elbow.rotation.x) * armK;

    this.leftArm.shoulder.rotation.x += (lShoulderX - this.leftArm.shoulder.rotation.x) * armK;
    this.leftArm.shoulder.rotation.z += (lShoulderZ - this.leftArm.shoulder.rotation.z) * armK;
    this.leftArm.elbow.rotation.x += (lElbowX - this.leftArm.elbow.rotation.x) * armK;

    // 武器ピボット角度補正（手を前に出したまま武器がまっすぐ前方を向く）
    const rTotalX = this.rightArm.shoulder.rotation.x + this.rightArm.elbow.rotation.x;
    const lTotalX = this.leftArm.shoulder.rotation.x + this.leftArm.elbow.rotation.x;
    this.mainWeaponPivot.rotation.x = -rTotalX * (mainIsRanged ? 0.94 : 0.65);
    this.subWeaponPivot.rotation.x = -lTotalX * (subIsRanged ? 0.94 : 0.65);

    // 武器展開アニメーションのトリガー検知（切替時に0→1へ「シュッ！」と実体化）
    for (const [hand, tid] of [['main', mainTrig], ['sub', subTrig]]) {
      if (this._lastTriggerId[hand] !== tid) {
        this._lastTriggerId[hand] = tid;
        this._deployAnim[hand] = 0.01;
      } else {
        this._deployAnim[hand] = Math.min(1, this._deployAnim[hand] + dt * 5.6);
      }
    }

    // レイガストのブレード(0) ⇔ シールド(1) 連続変形補間
    const targetMorph = fighter.getRaygustMode().id === 'shield' ? 1 : 0;
    this._raygustMorph += (targetMorph - this._raygustMorph) * (1 - Math.exp(-12 * dt));

    // 鉛弾（レッドバレット）付着時の3D重り表示＆重度拘束（Lv3+）での姿勢沈み込み演出
    const leadStacks = fighter.leadStacks || 0;
    for (let i = 0; i < this.leadWeightMeshes.length; i++) {
      this.leadWeightMeshes[i].visible = i < leadStacks;
    }
    if (leadStacks >= 3) {
      this.bodyGroup.position.y = -0.24;
      this.upperBody.rotation.x += 0.32;
      this.leftLeg.knee.rotation.x += 0.58;
      this.rightLeg.knee.rotation.x += 0.58;
    } else if (leadStacks > 0) {
      this.bodyGroup.position.y = -0.08;
      this.upperBody.rotation.x += 0.12;
    } else {
      this.bodyGroup.position.y = 0;
    }

    // 両手の3D武器モデルを同時に同期（メイン・サブ同時起動＋レッドバレット連動キューブ黒色化！）
    const leadHand = fighter.getLeadBulletLinkedHand ? fighter.getLeadBulletLinkedHand() : null;
    this._syncHandVisual(this.mainVisual, mainTrig, fighter.chargeProgress.main, dt, this._deployAnim.main, this.mainSwingTimer > 0, fighter.shieldActive && fighter.shieldHand === 'main', leadHand === 'sub');
    this._syncHandVisual(this.subVisual, subTrig, fighter.chargeProgress.sub, dt, this._deployAnim.sub, this.subSwingTimer > 0, fighter.shieldActive && fighter.shieldHand === 'sub', leadHand === 'main');

    // 大型シールド展開ビジュアル（射撃併用時はシールドを小さく絞る！）
    const compactFire = fighter.isShieldCompact ? fighter.isShieldCompact() : false;
    if (fighter.shieldActive && fighter.shieldSource === 'raygust') {
      this.shieldMesh.visible = false;
      this.raygustShieldMesh.visible = true;
      const pulse = 1 + Math.sin(this.shaderTime * 16) * 0.015;
      const targetScale = (compactFire ? 0.62 : 1.0) * pulse;
      const nextS = this.raygustShieldMesh.scale.x + (targetScale - this.raygustShieldMesh.scale.x) * Math.min(1, dt * 16);
      this.raygustShieldMesh.scale.setScalar(nextS);
      const st = this.raygustShieldMesh.userData.thruster;
      if (st) {
        st.visible = this.thrusterFxTimer > 0;
        if (st.visible) {
          st.scale.set(1, 0.85 + Math.random() * 0.45, 1);
        }
      }
    } else if (fighter.shieldActive) {
      this.raygustShieldMesh.visible = false;
      this.shieldMesh.visible = true;
      const focused = fighter.getShieldMode(fighter.shieldHand).id === 'focused';
      const baseSx = focused ? 0.56 : 1.04;
      const baseSy = focused ? 0.60 : 1.02;
      const fireScale = compactFire ? (focused ? 0.74 : 0.54) : 1.0;
      const targetSx = baseSx * fireScale;
      const targetSy = baseSy * fireScale;
      this.shieldMesh.scale.x += (targetSx - this.shieldMesh.scale.x) * Math.min(1, dt * 16);
      this.shieldMesh.scale.y += (targetSy - this.shieldMesh.scale.y) * Math.min(1, dt * 16);
      this.shieldMat.uniforms.uOpacity.value = focused || compactFire ? 0.78 : 0.56;
      this.shieldMat.uniforms.uColor.value.setHex(focused ? 0x10e870 : 0x1dd684);
    } else {
      this.shieldMesh.visible = false;
      this.raygustShieldMesh.visible = false;
    }

    // バッグワーム外套 & カメレオン時の接地影非表示
    this.bagwormMesh.visible = fighter.bagwormActive && !fighter.chameleonActive;
    this.groundShadow.visible = !fighter.chameleonActive;
  }

  _syncHandVisual(vis, triggerId, charge, dt, deployT, isSwinging, isBlockingThisHand, leadLinked = false) {
    const def = getTriggerDef(triggerId);
    const easeOut = 1 - Math.pow(1 - deployT, 3);
    const isSniper = triggerId === 'ibis' || triggerId === 'lightning' || triggerId === 'egret';

    vis.kogetsu.visible = triggerId === 'kogetsu';
    vis.scorpion.visible = triggerId === 'scorpion';
    vis.cubeCluster.visible = triggerId === 'asteroid' || triggerId === 'hound' || triggerId === 'meteora' || triggerId === 'viper';
    vis.ibis.visible = isSniper;
    vis.holoRing.visible =
      triggerId === 'senku' ||
      triggerId === 'grasshopper' ||
      triggerId === 'thruster' ||
      triggerId === 'escudo' ||
      triggerId === 'spider' ||
      triggerId === 'chameleon' ||
      triggerId === 'lead_bullet';
    vis.raygust.visible = triggerId === 'raygust' && !isBlockingThisHand;
    vis.shieldEmitter.visible = triggerId === 'shield' && !isBlockingThisHand;

    // 1. 弧月：起動時に刀身が「シュッ！」と伸長 ＋ 旋空発動時は数倍の長さに瞬間伸長！
    if (vis.kogetsu.visible) {
      const senkuBoost = this.senkuFlashTimer > 0 ? 1 + (this.senkuFlashTimer / 0.36) * 5.2 : 1.0;
      vis.kBladePivot.scale.set(1, 1, Math.max(0.05, easeOut * senkuBoost));
      vis.kSenkuAura.material.opacity = this.senkuFlashTimer > 0 ? (this.senkuFlashTimer / 0.36) * 0.72 : 0;
    }

    // 2. スコーピオン：非攻撃時は短く収納、斬撃・チャージ時に鋭く伸長（両手マンティス時は超伸縮！）
    if (vis.scorpion.visible) {
      const mantisBoost = this.mantisFlashTimer > 0 ? 1 + (this.mantisFlashTimer / 0.34) * 5.0 : 1.0;
      const targetLen = (isSwinging ? 1.38 : 0.42 + charge * 0.95) * mantisBoost;
      const cur = vis.sBladePivot.scale.z;
      vis.sBladePivot.scale.set(1, 1, (cur + (targetLen - cur) * Math.min(1, dt * 24)) * easeOut);
    }

    // 3. レイガスト：ブレード(細長) ⇔ シールド(幅広盾)の連続変形 ＋ スラスターバーニア炎！
    if (vis.raygust.visible) {
      const m = this._raygustMorph;
      const sx = THREE.MathUtils.lerp(0.06, 0.62, m) * easeOut;
      const sy = THREE.MathUtils.lerp(0.20, 0.84, m) * easeOut;
      const sz = THREE.MathUtils.lerp(1.20, 0.08, m) * easeOut;
      const pz = THREE.MathUtils.lerp(-0.74, -0.34, m);
      vis.rgEnergy.scale.set(Math.max(0.02, sx), Math.max(0.02, sy), Math.max(0.02, sz));
      vis.rgEnergy.position.set(0, 0.02, pz);

      const jetOn = this.thrusterFxTimer > 0;
      vis.thrusterFlame.visible = jetOn;
      if (jetOn) {
        const flicker = 0.85 + Math.random() * 0.45;
        vis.thrusterFlame.scale.set(1, 1, flicker);
        vis.thrusterFlame.rotation.z += dt * 18;
      }
    }

    // 4. シールド待機時エミッター回転
    if (vis.shieldEmitter.visible) {
      vis.shieldEmitter.rotation.z += dt * 1.8;
      vis.shieldEmitter.scale.setScalar(easeOut);
    }

    // 5. 旋空・グラスホッパーリング
    if (vis.holoRing.visible) {
      vis.ringMat.color.setHex(def.color).multiplyScalar(1.25);
      vis.holoRing.rotation.z += dt * 4.2;
      vis.holoRing.scale.setScalar(easeOut);
    }

    // 6. シューター浮遊キューブ群（レッドバレット連動時は重厚な黒〜暗紫の鉛キューブに変化！）
    if (vis.cubeCluster.visible) {
      if (leadLinked) {
        vis.cubeMat.color.setHex(0x241c33);
      } else {
        vis.cubeMat.color.setHex(def.color).multiplyScalar(1.24);
      }
      vis.cubeCluster.rotation.z += dt * (2.2 + charge * 6.5);
      vis.cubeCluster.rotation.y += dt * 1.5;
      const expand = (1.0 + charge * 1.45) * easeOut;
      for (const sc of vis.subCubes) {
        sc.position.copy(sc.userData.base).multiplyScalar(expand);
      }
      vis.cubeCluster.scale.setScalar(triggerId === 'meteora' ? 1.24 : 0.98);
    }

    // 7. スナイパー3種展開スケール＆色（アイビス重大型・赤 / ライトニング軽量・青 / イーグレット長砲身・金）
    if (vis.ibis.visible) {
      const s = 0.5 + 0.5 * easeOut;
      if (triggerId === 'lightning') {
        vis.ibis.scale.set(s * 0.86, s * 0.86, s * 0.78);
      } else if (triggerId === 'egret') {
        vis.ibis.scale.set(s * 0.94, s * 0.94, s * 1.16);
      } else {
        vis.ibis.scale.setScalar(s);
      }
      if (vis.rifleRailMat) vis.rifleRailMat.color.setHex(def.color).multiplyScalar(1.3);
      if (vis.laserSightMat) vis.laserSightMat.color.setHex(def.color).multiplyScalar(1.4);
    }
  }
}
