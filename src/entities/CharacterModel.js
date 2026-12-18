import * as THREE from 'three';
import { TEAMS, SQUAD_META } from '../config/constants.js';
import { getTriggerDef } from '../config/triggers.js';
import {
  createHoneycombShieldMaterial,
  createBagwormCloakMaterial,
  buildHandVisuals,
  createShieldMesh,
  createRaygustGuardMesh,
  createBagwormMesh,
  createLeadWeights,
} from './TriggerWeaponMeshes.js';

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

    // 人型アバターは軽量な MeshLambertMaterial＋接地コンタクトシャドウに統一（6機同時描画のGPU負荷を激減）
    this.jacketMat = new THREE.MeshLambertMaterial({ color: jacketColor });
    this.jacketSubMat = new THREE.MeshLambertMaterial({ color: jacketSub });
    this.pantsMat = new THREE.MeshLambertMaterial({ color: pantsColor });
    this.bootsMat = new THREE.MeshLambertMaterial({ color: bootsColor });
    this.skinMat = new THREE.MeshLambertMaterial({ color: skinColor });
    this.hairMat = new THREE.MeshLambertMaterial({ color: hairColor });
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

    const makeMesh = (geo, mat) => this._mesh(geo, mat);
    this.mainVisual = buildHandVisuals('main', makeMesh);
    this.subVisual = buildHandVisuals('sub', makeMesh);
    this.mainWeaponPivot.add(this.mainVisual.group);
    this.subWeaponPivot.add(this.subVisual.group);

    // 緑色ハニカムシールド（通常）＆ 青色大型エネルギー盾（レイガスト・シールド展開時）
    this.shieldMat = createHoneycombShieldMaterial();
    this.shieldMesh = createShieldMesh(this.shieldMat);
    this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);

    this.raygustShieldMesh = createRaygustGuardMesh();
    this.raygustShieldMesh.visible = false;
    this.root.add(this.raygustShieldMesh);

    // バッグワーム（首元〜背中・肩全体を覆うフード付きタクティカルマント）
    this.bagwormMat = createBagwormCloakMaterial();
    this.bagwormMesh = createBagwormMesh(this.bagwormMat);
    this.bagwormMesh.visible = false;
    this.upperBody.add(this.bagwormMesh);

    // レッドバレット（鉛弾）付着時の黒い金属の重り3Dメッシュ群（1〜4スタック対応）
    this.leadWeightMeshes = createLeadWeights();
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
    // 接地コンタクトシャドウ（groundShadow）があるため、キャラ細部パーツの動的シャドウ描画をオフにして大幅軽量化
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = false;
    m.receiveShadow = false;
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

    // 両手の3D武器モデルを同時に同期（メイン・サブ同時起動＋レッドバレット連動キューブ黒色化＋スナイパーADS反射光＆レーザー）
    const leadHand = fighter.getLeadBulletLinkedHand ? fighter.getLeadBulletLinkedHand() : null;
    const isScopedNow = fighter.isScoped ? fighter.isScoped() : false;
    const mainScoped = isScopedNow && isSniperId(mainTrig) && fighter.triggerModes?.main?.[mainTrig] === 1;
    const subScoped = isScopedNow && isSniperId(subTrig) && fighter.triggerModes?.sub?.[subTrig] === 1;
    this._syncHandVisual(this.mainVisual, mainTrig, fighter.chargeProgress.main, dt, this._deployAnim.main, this.mainSwingTimer > 0, fighter.shieldActive && fighter.shieldHand === 'main', leadHand === 'sub', mainScoped);
    this._syncHandVisual(this.subVisual, subTrig, fighter.chargeProgress.sub, dt, this._deployAnim.sub, this.subSwingTimer > 0, fighter.shieldActive && fighter.shieldHand === 'sub', leadHand === 'main', subScoped);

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

  _syncHandVisual(vis, triggerId, charge, dt, deployT, isSwinging, isBlockingThisHand, leadLinked = false, isScoped = false) {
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
      if (vis.laserSight) {
        vis.laserSight.visible = Boolean(isScoped);
        if (vis.laserSightMat) {
          vis.laserSightMat.color.setHex(def.color).multiplyScalar(1.35);
          vis.laserSightMat.opacity = 0.28 + Math.sin(this.shaderTime * 14) * 0.06;
        }
      }
      if (vis.scopeGlint) {
        vis.scopeGlint.visible = Boolean(isScoped);
        if (isScoped) {
          const glintPulse = 0.88 + Math.sin(this.shaderTime * 18) * 0.24;
          vis.scopeGlint.scale.setScalar(glintPulse);
          vis.scopeGlint.rotation.z = this.shaderTime * 2.2;
          if (vis.glintCrossMat) {
            vis.glintCrossMat.color.setHex(def.color).multiplyScalar(1.6);
          }
        }
      }
    }
  }
}
