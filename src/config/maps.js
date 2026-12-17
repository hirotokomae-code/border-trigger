/**
 * データ駆動型マップ定義レジストリ（全4ステージ拡張版・全障害物破壊対応）。
 * 地面と外周エネルギー障壁を除く全ブロックが耐久値（小/中/大）を持ち、
 * 攻撃でダメージ演出・崩壊破壊が可能。
 */
export const MAPS = {
  cyber_arena: {
    id: 'cyber_arena',
    name: 'ボーダー訓練室',
    enName: 'CYBER ARENA',
    desc: '広大なネオングリッド空間・全遮蔽物＆高台が破壊可能な戦術アリーナ',
    size: 116,
    wallHeight: 12,
    skyColor: 0x050b16,
    fogColor: 0x071222,
    fogDensity: 0.0085,
    floorColor: 0x091628,
    gridColor: 0x1ee3ff,
    gridSubColor: 0x103554,
    ambientLight: 0x8ad8ff,
    ambientIntensity: 0.9,
    dirLight: 0xffffff,
    dirIntensity: 1.1,
    spawns: {
      ally: [
        { x: 0, y: 0, z: 46, yaw: 0 },
        { x: -14, y: 0, z: 48, yaw: 0 },
        { x: 14, y: 0, z: 48, yaw: 0 },
      ],
      enemy: [
        { x: 0, y: 0, z: -46, yaw: Math.PI },
        { x: 14, y: 0, z: -48, yaw: Math.PI },
        { x: -14, y: 0, z: -48, yaw: Math.PI },
      ],
      squadC: [
        { x: -46, y: 0, z: 0, yaw: -Math.PI / 2 },
        { x: -46, y: 0, z: 14, yaw: -Math.PI / 2 },
        { x: -46, y: 0, z: -14, yaw: -Math.PI / 2 },
      ],
      squadD: [
        { x: 46, y: 0, z: 0, yaw: Math.PI / 2 },
        { x: 46, y: 0, z: -14, yaw: Math.PI / 2 },
        { x: 46, y: 0, z: 14, yaw: Math.PI / 2 },
      ],
    },
    solids: [
      // 中央高台 + 4方向スロープ段差 + 中央コア柱
      { x: 0, y: 0.75, z: 0, w: 14, h: 1.5, d: 14, color: 0x102944, edge: 0x38d9ff, destructibleHp: 280, tier: 'large' },
      { x: 0, y: 0.35, z: 8.5, w: 5.5, h: 0.7, d: 3, color: 0x133352, edge: 0x34f5a8, destructibleHp: 90, tier: 'small' },
      { x: 0, y: 0.35, z: -8.5, w: 5.5, h: 0.7, d: 3, color: 0x133352, edge: 0x34f5a8, destructibleHp: 90, tier: 'small' },
      { x: -8.5, y: 0.35, z: 0, w: 3, h: 0.7, d: 5.5, color: 0x133352, edge: 0x34f5a8, destructibleHp: 90, tier: 'small' },
      { x: 8.5, y: 0.35, z: 0, w: 3, h: 0.7, d: 5.5, color: 0x133352, edge: 0x34f5a8, destructibleHp: 90, tier: 'small' },
      { x: 0, y: 2.8, z: 0, w: 3.6, h: 2.6, d: 3.6, color: 0x173c61, edge: 0x38d9ff, destructibleHp: 170, tier: 'medium' },

      // 対称大型ピラー（4本・中〜高耐久）
      { x: -20, y: 3.4, z: -18, w: 3.8, h: 6.8, d: 3.8, color: 0x0f2540, edge: 0x38d9ff, destructibleHp: 220, tier: 'medium' },
      { x: 20,  y: 3.4, z: -18, w: 3.8, h: 6.8, d: 3.8, color: 0x0f2540, edge: 0x38d9ff, destructibleHp: 220, tier: 'medium' },
      { x: -20, y: 3.4, z: 18,  w: 3.8, h: 6.8, d: 3.8, color: 0x0f2540, edge: 0x38d9ff, destructibleHp: 220, tier: 'medium' },
      { x: 20,  y: 3.4, z: 18,  w: 3.8, h: 6.8, d: 3.8, color: 0x0f2540, edge: 0x38d9ff, destructibleHp: 220, tier: 'medium' },

      // サイバー遮蔽ウォール（左右＆南北サイド・中耐久）
      { x: -32, y: 1.7, z: 0,   w: 2.2, h: 3.4, d: 15, color: 0x122b49, edge: 0x34f5a8, destructibleHp: 165, tier: 'medium' },
      { x: 32,  y: 1.7, z: 0,   w: 2.2, h: 3.4, d: 15, color: 0x122b49, edge: 0x34f5a8, destructibleHp: 165, tier: 'medium' },
      { x: -16, y: 1.5, z: 33,  w: 9.0, h: 3.0, d: 1.8, color: 0x122b49, edge: 0x38d9ff, destructibleHp: 150, tier: 'medium' },
      { x: 16,  y: 1.5, z: 33,  w: 9.0, h: 3.0, d: 1.8, color: 0x122b49, edge: 0x38d9ff, destructibleHp: 150, tier: 'medium' },
      { x: -16, y: 1.5, z: -33, w: 9.0, h: 3.0, d: 1.8, color: 0x122b49, edge: 0x38d9ff, destructibleHp: 150, tier: 'medium' },
      { x: 16,  y: 1.5, z: -33, w: 9.0, h: 3.0, d: 1.8, color: 0x122b49, edge: 0x38d9ff, destructibleHp: 150, tier: 'medium' },

      // 前衛＆中距離ローカバー（低耐久エネルギーバリア＆小型キューブ遮蔽）
      { x: -10, y: 1.1, z: 23,  w: 6.0, h: 2.2, d: 1.1, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 65, tier: 'small', hazard: true },
      { x: 10,  y: 1.1, z: 23,  w: 6.0, h: 2.2, d: 1.1, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 65, tier: 'small', hazard: true },
      { x: -10, y: 1.1, z: -23, w: 6.0, h: 2.2, d: 1.1, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 65, tier: 'small', hazard: true },
      { x: 10,  y: 1.1, z: -23, w: 6.0, h: 2.2, d: 1.1, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 65, tier: 'small', hazard: true },
      { x: 0,   y: 1.1, z: 36,  w: 7.0, h: 2.2, d: 1.2, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 70, tier: 'small', hazard: true },
      { x: 0,   y: 1.1, z: -36, w: 7.0, h: 2.2, d: 1.2, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 70, tier: 'small', hazard: true },
      { x: -22, y: 1.0, z: 6,   w: 2.6, h: 2.0, d: 2.6, color: 0x1b4f6e, edge: 0x38d9ff, destructibleHp: 60, tier: 'small', hazard: true },
      { x: 22,  y: 1.0, z: -6,  w: 2.6, h: 2.0, d: 2.6, color: 0x1b4f6e, edge: 0x38d9ff, destructibleHp: 60, tier: 'small', hazard: true },
      { x: -34, y: 1.05, z: 18, w: 5.0, h: 2.1, d: 1.2, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 65, tier: 'small', hazard: true },
      { x: 34,  y: 1.05, z: -18, w: 5.0, h: 2.1, d: 1.2, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 65, tier: 'small', hazard: true },

      // 四隅の立体狙撃高台＋昇降段差（大型＋小型）
      { x: -38, y: 1.5, z: -30, w: 10, h: 3.0, d: 10, color: 0x102845, edge: 0x38d9ff, destructibleHp: 260, tier: 'large' },
      { x: -38, y: 0.75, z: -23.5, w: 4.5, h: 1.5, d: 3.2, color: 0x153559, edge: 0x38d9ff, destructibleHp: 95, tier: 'small' },
      { x: 38,  y: 1.5, z: 30,  w: 10, h: 3.0, d: 10, color: 0x102845, edge: 0x38d9ff, destructibleHp: 260, tier: 'large' },
      { x: 38,  y: 0.75, z: 23.5, w: 4.5, h: 1.5, d: 3.2, color: 0x153559, edge: 0x38d9ff, destructibleHp: 95, tier: 'small' },
      { x: 38,  y: 1.5, z: -30, w: 9, h: 3.0, d: 9, color: 0x102845, edge: 0x38d9ff, destructibleHp: 240, tier: 'large' },
      { x: -38, y: 1.5, z: 30,  w: 9, h: 3.0, d: 9, color: 0x102845, edge: 0x38d9ff, destructibleHp: 240, tier: 'large' },
    ],
  },

  urban_city: {
    id: 'urban_city',
    name: '市街地（三門市風）',
    enName: 'URBAN CITY',
    desc: '拡張された三門市街地・ビル群も塀もすべて破壊して更地化できる立体戦場',
    size: 132,
    wallHeight: 16,
    skyColor: 0x1a2638,
    fogColor: 0x1b293d,
    fogDensity: 0.0072,
    floorColor: 0x262d38,
    gridColor: 0x4f647d,
    gridSubColor: 0x333c4a,
    ambientLight: 0xdbeafe,
    ambientIntensity: 0.95,
    dirLight: 0xfff3db,
    dirIntensity: 1.25,
    spawns: {
      ally: [
        { x: 0, y: 0, z: 54, yaw: 0 },
        { x: -18, y: 0, z: 55, yaw: 0 },
        { x: 18, y: 0, z: 55, yaw: 0 },
      ],
      enemy: [
        { x: 0, y: 0, z: -54, yaw: Math.PI },
        { x: 18, y: 0, z: -55, yaw: Math.PI },
        { x: -18, y: 0, z: -55, yaw: Math.PI },
      ],
      squadC: [
        { x: -54, y: 0, z: 26, yaw: -Math.PI / 2 },
        { x: -54, y: 0, z: 10, yaw: -Math.PI / 2 },
        { x: -54, y: 0, z: -26, yaw: -Math.PI / 2 },
      ],
      squadD: [
        { x: 54, y: 0, z: -26, yaw: Math.PI / 2 },
        { x: 54, y: 0, z: -10, yaw: Math.PI / 2 },
        { x: 54, y: 0, z: 26, yaw: Math.PI / 2 },
      ],
    },
    solids: [
      // 北西・南東の中層ビル（高耐久・屋上アクセス階段付き）
      { x: -25, y: 3.2, z: -18, w: 13, h: 6.4, d: 13, color: 0x394558, edge: 0x7dd3fc, destructibleHp: 320, tier: 'large' },
      { x: -17.0, y: 0.8, z: -14, w: 3.2, h: 1.6, d: 3.5, color: 0x4b5563, destructibleHp: 110, tier: 'medium' },
      { x: -17.0, y: 1.6, z: -17.5, w: 3.2, h: 3.2, d: 3.5, color: 0x4b5563, destructibleHp: 130, tier: 'medium' },
      { x: -17.0, y: 2.4, z: -21.0, w: 3.2, h: 4.8, d: 3.5, color: 0x4b5563, destructibleHp: 150, tier: 'medium' },

      { x: 25, y: 3.2, z: 18, w: 13, h: 6.4, d: 13, color: 0x394558, edge: 0x7dd3fc, destructibleHp: 320, tier: 'large' },
      { x: 17.0, y: 0.8, z: 14, w: 3.2, h: 1.6, d: 3.5, color: 0x4b5563, destructibleHp: 110, tier: 'medium' },
      { x: 17.0, y: 1.6, z: 17.5, w: 3.2, h: 3.2, d: 3.5, color: 0x4b5563, destructibleHp: 130, tier: 'medium' },
      { x: 17.0, y: 2.4, z: 21.0, w: 3.2, h: 4.8, d: 3.5, color: 0x4b5563, destructibleHp: 150, tier: 'medium' },

      // 北東・南西の低層商業ビル（屋上テラス）
      { x: 27, y: 2.2, z: -24, w: 13, h: 4.4, d: 11, color: 0x475266, edge: 0x94a3b8, destructibleHp: 280, tier: 'large' },
      { x: 19.0, y: 1.1, z: -24, w: 3.2, h: 2.2, d: 4.2, color: 0x5b6475, destructibleHp: 115, tier: 'medium' },
      { x: -27, y: 2.2, z: 24, w: 13, h: 4.4, d: 11, color: 0x475266, edge: 0x94a3b8, destructibleHp: 280, tier: 'large' },
      { x: -19.0, y: 1.1, z: 24, w: 3.2, h: 2.2, d: 4.2, color: 0x5b6475, destructibleHp: 115, tier: 'medium' },

      // 外周ランドマーク高層ビル（4棟・最高耐久だが集中爆撃で崩壊可能！）
      { x: -46, y: 6.5, z: 0,   w: 11, h: 13, d: 15, color: 0x2c3647, edge: 0x64748b, destructibleHp: 400, tier: 'large' },
      { x: 46,  y: 6.5, z: 0,   w: 11, h: 13, d: 15, color: 0x2c3647, edge: 0x64748b, destructibleHp: 400, tier: 'large' },
      { x: -42, y: 4.5, z: -42, w: 11, h: 9.0, d: 11, color: 0x334155, edge: 0x7dd3fc, destructibleHp: 340, tier: 'large' },
      { x: 42,  y: 4.5, z: 42,  w: 11, h: 9.0, d: 11, color: 0x334155, edge: 0x7dd3fc, destructibleHp: 340, tier: 'large' },
      { x: 42,  y: 3.5, z: -42, w: 10, h: 7.0, d: 10, color: 0x3b485d, edge: 0x94a3b8, destructibleHp: 300, tier: 'large' },
      { x: -42, y: 3.5, z: 42,  w: 10, h: 7.0, d: 10, color: 0x3b485d, edge: 0x94a3b8, destructibleHp: 300, tier: 'large' },

      // 中央交差点の陸橋ブロック＋スロープ
      { x: 0, y: 1.6, z: 0, w: 8, h: 3.2, d: 8, color: 0x434d5e, edge: 0x38d9ff, destructibleHp: 220, tier: 'medium' },
      { x: 0, y: 0.8, z: 5.8, w: 3.8, h: 1.6, d: 3.4, color: 0x525d70, destructibleHp: 110, tier: 'medium' },
      { x: 0, y: 0.8, z: -5.8, w: 3.8, h: 1.6, d: 3.4, color: 0x525d70, destructibleHp: 110, tier: 'medium' },

      // 路地の低層小屋・ガレージ（中耐久）
      { x: -16, y: 1.7, z: -40, w: 7.5, h: 3.4, d: 6.5, color: 0x475569, edge: 0x94a3b8, destructibleHp: 175, tier: 'medium' },
      { x: 16,  y: 1.7, z: 40,  w: 7.5, h: 3.4, d: 6.5, color: 0x475569, edge: 0x94a3b8, destructibleHp: 175, tier: 'medium' },
      { x: -34, y: 1.6, z: -6,  w: 5.5, h: 3.2, d: 6.0, color: 0x475569, edge: 0x94a3b8, destructibleHp: 165, tier: 'medium' },
      { x: 34,  y: 1.6, z: 6,   w: 5.5, h: 3.2, d: 6.0, color: 0x475569, edge: 0x94a3b8, destructibleHp: 165, tier: 'medium' },

      // 破壊可能コンクリート塀・バリケード・コンテナ群（低耐久・即粉砕可能！）
      { x: -9.5, y: 1.15, z: 3.0,  w: 5.5, h: 2.3, d: 1.1, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 60, tier: 'small', hazard: true },
      { x: 9.5,  y: 1.15, z: -3.0, w: 5.5, h: 2.3, d: 1.1, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 60, tier: 'small', hazard: true },
      { x: 0,    y: 1.15, z: 26,   w: 10.0, h: 2.3, d: 1.2, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 75, tier: 'small', hazard: true },
      { x: 0,    y: 1.15, z: -26,  w: 10.0, h: 2.3, d: 1.2, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 75, tier: 'small', hazard: true },
      { x: -23,  y: 1.1,  z: 0,    w: 1.2, h: 2.2, d: 9.0, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 65, tier: 'small', hazard: true },
      { x: 23,   y: 1.1,  z: 0,    w: 1.2, h: 2.2, d: 9.0, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 65, tier: 'small', hazard: true },
      { x: -11,  y: 1.0,  z: 36,   w: 4.8, h: 2.0, d: 2.3, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: 11,   y: 1.0,  z: -36,  w: 4.8, h: 2.0, d: 2.3, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: 10,   y: 1.0,  z: 44,   w: 4.4, h: 2.0, d: 2.2, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: -10,  y: 1.0,  z: -44,  w: 4.4, h: 2.0, d: 2.2, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: -38,  y: 1.0,  z: 16,   w: 4.5, h: 2.0, d: 2.2, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: 38,   y: 1.0,  z: -16,  w: 4.5, h: 2.0, d: 2.2, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: -14,  y: 1.05, z: 13,   w: 3.2, h: 2.1, d: 2.0, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 50, tier: 'small', hazard: true },
      { x: 14,   y: 1.05, z: -13,  w: 3.2, h: 2.1, d: 2.0, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 50, tier: 'small', hazard: true },
    ],
  },

  shopping_mall: {
    id: 'shopping_mall',
    name: 'ショッピングモール',
    enName: 'MIKADO MALL',
    desc: '広大な屋内吹き抜けモール・2階回廊や支柱も破壊可能な多層戦場',
    size: 118,
    wallHeight: 15,
    skyColor: 0x0d1424,
    fogColor: 0x101a2e,
    fogDensity: 0.0085,
    floorColor: 0x1c2536,
    gridColor: 0x38d9ff,
    gridSubColor: 0x26344b,
    ambientLight: 0xe0f2fe,
    ambientIntensity: 1.0,
    dirLight: 0xfff5e4,
    dirIntensity: 1.15,
    spawns: {
      ally: [
        { x: 0, y: 0, z: 48, yaw: 0 },
        { x: -16, y: 0, z: 48, yaw: 0 },
        { x: 16, y: 0, z: 48, yaw: 0 },
      ],
      enemy: [
        { x: 0, y: 0, z: -48, yaw: Math.PI },
        { x: 16, y: 0, z: -48, yaw: Math.PI },
        { x: -16, y: 0, z: -48, yaw: Math.PI },
      ],
      squadC: [
        { x: -48, y: 0, z: 0, yaw: -Math.PI / 2 },
        { x: -48, y: 0, z: 14, yaw: -Math.PI / 2 },
        { x: -48, y: 0, z: -14, yaw: -Math.PI / 2 },
      ],
      squadD: [
        { x: 48, y: 0, z: 0, yaw: Math.PI / 2 },
        { x: 48, y: 0, z: -14, yaw: Math.PI / 2 },
        { x: 48, y: 0, z: 14, yaw: Math.PI / 2 },
      ],
    },
    solids: [
      // 2階外周バルコニー（8分割デッキで部分破壊可能！）
      { x: -22, y: 4.0, z: -42, w: 42, h: 0.7, d: 11, color: 0x293548, edge: 0x38d9ff, destructibleHp: 280, tier: 'large' },
      { x: 22,  y: 4.0, z: -42, w: 42, h: 0.7, d: 11, color: 0x293548, edge: 0x38d9ff, destructibleHp: 280, tier: 'large' },
      { x: -22, y: 4.0, z: 42,  w: 42, h: 0.7, d: 11, color: 0x293548, edge: 0x38d9ff, destructibleHp: 280, tier: 'large' },
      { x: 22,  y: 4.0, z: 42,  w: 42, h: 0.7, d: 11, color: 0x293548, edge: 0x38d9ff, destructibleHp: 280, tier: 'large' },
      { x: -42, y: 4.0, z: -18, w: 11, h: 0.7, d: 36, color: 0x293548, edge: 0x38d9ff, destructibleHp: 280, tier: 'large' },
      { x: -42, y: 4.0, z: 18,  w: 11, h: 0.7, d: 36, color: 0x293548, edge: 0x38d9ff, destructibleHp: 280, tier: 'large' },
      { x: 42,  y: 4.0, z: -18, w: 11, h: 0.7, d: 36, color: 0x293548, edge: 0x38d9ff, destructibleHp: 280, tier: 'large' },
      { x: 42,  y: 4.0, z: 18,  w: 11, h: 0.7, d: 36, color: 0x293548, edge: 0x38d9ff, destructibleHp: 280, tier: 'large' },

      // 2階へ登る大階段（南北2基・東西2基・中耐久）
      { x: -22, y: 0.65, z: 29,   w: 4.6, h: 1.3, d: 3.4, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 120, tier: 'medium' },
      { x: -22, y: 1.4,  z: 32.2, w: 4.6, h: 2.8, d: 3.4, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 140, tier: 'medium' },
      { x: -22, y: 2.15, z: 35.4, w: 4.6, h: 4.3, d: 3.4, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 160, tier: 'medium' },

      { x: 22, y: 0.65, z: -29,   w: 4.6, h: 1.3, d: 3.4, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 120, tier: 'medium' },
      { x: 22, y: 1.4,  z: -32.2, w: 4.6, h: 2.8, d: 3.4, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 140, tier: 'medium' },
      { x: 22, y: 2.15, z: -35.4, w: 4.6, h: 4.3, d: 3.4, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 160, tier: 'medium' },

      { x: 29,   y: 0.65, z: 20, w: 3.4, h: 1.3, d: 4.6, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 120, tier: 'medium' },
      { x: 32.2, y: 1.4,  z: 20, w: 3.4, h: 2.8, d: 4.6, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 140, tier: 'medium' },
      { x: 35.4, y: 2.15, z: 20, w: 3.4, h: 4.3, d: 4.6, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 160, tier: 'medium' },

      { x: -29,   y: 0.65, z: -20, w: 3.4, h: 1.3, d: 4.6, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 120, tier: 'medium' },
      { x: -32.2, y: 1.4,  z: -20, w: 3.4, h: 2.8, d: 4.6, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 140, tier: 'medium' },
      { x: -35.4, y: 2.15, z: -20, w: 3.4, h: 4.3, d: 4.6, color: 0x3b4a62, edge: 0x7dd3fc, destructibleHp: 160, tier: 'medium' },

      // 中央アトリウム噴水ステージ＆シンボル柱
      { x: 0, y: 0.6, z: 0, w: 12, h: 1.2, d: 12, color: 0x1e3552, edge: 0x38d9ff, destructibleHp: 240, tier: 'large' },
      { x: 0, y: 2.5, z: 0, w: 3.0, h: 2.6, d: 3.0, color: 0x264466, edge: 0x34f5a8, destructibleHp: 165, tier: 'medium' },

      // モール支柱（8本：中耐久）
      { x: -18, y: 4.8, z: -18, w: 2.6, h: 9.6, d: 2.6, color: 0x253247, edge: 0x64748b, destructibleHp: 195, tier: 'medium' },
      { x: 18,  y: 4.8, z: -18, w: 2.6, h: 9.6, d: 2.6, color: 0x253247, edge: 0x64748b, destructibleHp: 195, tier: 'medium' },
      { x: -18, y: 4.8, z: 18,  w: 2.6, h: 9.6, d: 2.6, color: 0x253247, edge: 0x64748b, destructibleHp: 195, tier: 'medium' },
      { x: 18,  y: 4.8, z: 18,  w: 2.6, h: 9.6, d: 2.6, color: 0x253247, edge: 0x64748b, destructibleHp: 195, tier: 'medium' },
      { x: -32, y: 2.0, z: 0,   w: 2.8, h: 4.0, d: 6.5, color: 0x2b3b54, edge: 0x38d9ff, destructibleHp: 160, tier: 'medium' },
      { x: 32,  y: 2.0, z: 0,   w: 2.8, h: 4.0, d: 6.5, color: 0x2b3b54, edge: 0x38d9ff, destructibleHp: 160, tier: 'medium' },

      // 破壊可能ショーケース＆キオスク＆カウンター（低耐久・多数配置！）
      { x: 0,   y: 1.0, z: 19,  w: 8.0, h: 2.0, d: 1.8, color: 0x334e6e, edge: 0x38e8ff, destructibleHp: 60, tier: 'small', hazard: true },
      { x: 0,   y: 1.0, z: -19, w: 8.0, h: 2.0, d: 1.8, color: 0x334e6e, edge: 0x38e8ff, destructibleHp: 60, tier: 'small', hazard: true },
      { x: -19, y: 1.0, z: 0,   w: 1.8, h: 2.0, d: 8.0, color: 0x334e6e, edge: 0xf59e0b, destructibleHp: 60, tier: 'small', hazard: true },
      { x: 19,  y: 1.0, z: 0,   w: 1.8, h: 2.0, d: 8.0, color: 0x334e6e, edge: 0xf59e0b, destructibleHp: 60, tier: 'small', hazard: true },
      { x: -10, y: 1.0, z: 32,  w: 5.5, h: 2.0, d: 1.8, color: 0x334e6e, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: 10,  y: 1.0, z: -32, w: 5.5, h: 2.0, d: 1.8, color: 0x334e6e, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: 12,  y: 1.0, z: 30,  w: 4.2, h: 2.0, d: 2.2, color: 0x3b4d68, edge: 0x38e8ff, destructibleHp: 55, tier: 'small', hazard: true },
      { x: -12, y: 1.0, z: -30, w: 4.2, h: 2.0, d: 2.2, color: 0x3b4d68, edge: 0x38e8ff, destructibleHp: 55, tier: 'small', hazard: true },
      { x: -34, y: 5.2, z: 0,   w: 1.1, h: 1.8, d: 12.0, color: 0x3b4d68, edge: 0xf59e0b, destructibleHp: 50, tier: 'small', hazard: true },
      { x: 34,  y: 5.2, z: 0,   w: 1.1, h: 1.8, d: 12.0, color: 0x3b4d68, edge: 0xf59e0b, destructibleHp: 50, tier: 'small', hazard: true },
      { x: 0,   y: 5.2, z: -36, w: 12.0, h: 1.8, d: 1.1, color: 0x3b4d68, edge: 0x38e8ff, destructibleHp: 50, tier: 'small', hazard: true },
      { x: 0,   y: 5.2, z: 36,  w: 12.0, h: 1.8, d: 1.1, color: 0x3b4d68, edge: 0x38e8ff, destructibleHp: 50, tier: 'small', hazard: true },
    ],
  },

  riverbank: {
    id: 'riverbank',
    name: '三門市・河川敷＆大橋',
    enName: 'MIKADO RIVERBANK',
    desc: '広大な河川敷と三門大橋・橋桁からテトラポッドまで全て粉砕可能な遠近複合戦場',
    size: 140,
    wallHeight: 16,
    skyColor: 0x101c30,
    fogColor: 0x132238,
    fogDensity: 0.0065,
    floorColor: 0x1f2d28,
    gridColor: 0x38bdf8,
    gridSubColor: 0x263832,
    ambientLight: 0xdbeafe,
    ambientIntensity: 0.96,
    dirLight: 0xfff3db,
    dirIntensity: 1.25,
    spawns: {
      ally: [
        { x: 0, y: 0, z: 56, yaw: 0 },
        { x: -20, y: 0, z: 56, yaw: 0 },
        { x: 20, y: 0, z: 56, yaw: 0 },
      ],
      enemy: [
        { x: 0, y: 0, z: -56, yaw: Math.PI },
        { x: 20, y: 0, z: -56, yaw: Math.PI },
        { x: -20, y: 0, z: -56, yaw: Math.PI },
      ],
      squadC: [
        { x: -56, y: 0, z: 18, yaw: -Math.PI / 2 },
        { x: -56, y: 0, z: 30, yaw: -Math.PI / 2 },
        { x: -56, y: 0, z: -18, yaw: -Math.PI / 2 },
      ],
      squadD: [
        { x: 56, y: 0, z: -18, yaw: Math.PI / 2 },
        { x: 56, y: 0, z: -30, yaw: Math.PI / 2 },
        { x: 56, y: 0, z: 18, yaw: Math.PI / 2 },
      ],
    },
    solids: [
      // 巨大な三門大橋（3スパン分割・集中砲火で橋面ごと破壊可能！）
      { x: -28, y: 5.1, z: 0, w: 28, h: 0.9, d: 12, color: 0x3b4758, edge: 0x7dd3fc, destructibleHp: 320, tier: 'large' },
      { x: 0,   y: 5.1, z: 0, w: 28, h: 0.9, d: 12, color: 0x3b4758, edge: 0x7dd3fc, destructibleHp: 340, tier: 'large' },
      { x: 28,  y: 5.1, z: 0, w: 28, h: 0.9, d: 12, color: 0x3b4758, edge: 0x7dd3fc, destructibleHp: 320, tier: 'large' },

      // 橋脚（橋下の近接遮蔽柱・中〜高耐久）
      { x: -26, y: 2.35, z: -4.0, w: 3.4, h: 4.7, d: 2.8, color: 0x475569, edge: 0x94a3b8, destructibleHp: 210, tier: 'medium' },
      { x: -26, y: 2.35, z: 4.0,  w: 3.4, h: 4.7, d: 2.8, color: 0x475569, edge: 0x94a3b8, destructibleHp: 210, tier: 'medium' },
      { x: 26,  y: 2.35, z: -4.0, w: 3.4, h: 4.7, d: 2.8, color: 0x475569, edge: 0x94a3b8, destructibleHp: 210, tier: 'medium' },
      { x: 26,  y: 2.35, z: 4.0,  w: 3.4, h: 4.7, d: 2.8, color: 0x475569, edge: 0x94a3b8, destructibleHp: 210, tier: 'medium' },
      { x: 0,   y: 2.35, z: 0,    w: 4.4, h: 4.7, d: 4.4, color: 0x475569, edge: 0x38d9ff, destructibleHp: 240, tier: 'medium' },

      // 橋へ登る東西アプローチ階段
      { x: -44, y: 0.7,  z: 0, w: 4.2, h: 1.4, d: 9.0, color: 0x4b5563, destructibleHp: 130, tier: 'medium' },
      { x: -47, y: 1.4,  z: 0, w: 4.2, h: 2.8, d: 9.0, color: 0x4b5563, destructibleHp: 150, tier: 'medium' },
      { x: -50, y: 2.1,  z: 0, w: 4.2, h: 4.2, d: 9.0, color: 0x4b5563, destructibleHp: 170, tier: 'medium' },
      { x: -43, y: 2.6,  z: 0, w: 2.8, h: 5.2, d: 9.0, color: 0x526074, destructibleHp: 180, tier: 'medium' },

      { x: 44, y: 0.7,  z: 0, w: 4.2, h: 1.4, d: 9.0, color: 0x4b5563, destructibleHp: 130, tier: 'medium' },
      { x: 47, y: 1.4,  z: 0, w: 4.2, h: 2.8, d: 9.0, color: 0x4b5563, destructibleHp: 150, tier: 'medium' },
      { x: 50, y: 2.1,  z: 0, w: 4.2, h: 4.2, d: 9.0, color: 0x4b5563, destructibleHp: 170, tier: 'medium' },
      { x: 43, y: 2.6,  z: 0, w: 2.8, h: 5.2, d: 9.0, color: 0x526074, destructibleHp: 180, tier: 'medium' },

      // 河川敷の土手・堤防高台（4箇所：狙撃ポジション）
      { x: -32, y: 1.3, z: 34,   w: 18, h: 2.6, d: 8, color: 0x2b3e36, edge: 0x34f5a8, destructibleHp: 260, tier: 'large' },
      { x: -32, y: 0.65, z: 28.8, w: 8, h: 1.3, d: 2.8, color: 0x334a40, destructibleHp: 95, tier: 'small' },
      { x: 32,  y: 1.3, z: -34,  w: 18, h: 2.6, d: 8, color: 0x2b3e36, edge: 0x34f5a8, destructibleHp: 260, tier: 'large' },
      { x: 32,  y: 0.65, z: -28.8, w: 8, h: 1.3, d: 2.8, color: 0x334a40, destructibleHp: 95, tier: 'small' },
      { x: 34,  y: 1.2, z: 36,   w: 14, h: 2.4, d: 7, color: 0x2b3e36, edge: 0x34f5a8, destructibleHp: 230, tier: 'large' },
      { x: -34, y: 1.2, z: -36,  w: 14, h: 2.4, d: 7, color: 0x2b3e36, edge: 0x34f5a8, destructibleHp: 230, tier: 'large' },

      // 河川敷の監視小屋・倉庫（中耐久）
      { x: 0, y: 1.7, z: 38,  w: 8.0, h: 3.4, d: 6.0, color: 0x3d4f5c, edge: 0x7dd3fc, destructibleHp: 180, tier: 'medium' },
      { x: 0, y: 1.7, z: -38, w: 8.0, h: 3.4, d: 6.0, color: 0x3d4f5c, edge: 0x7dd3fc, destructibleHp: 180, tier: 'medium' },

      // 河川敷の破壊可能テトラポッド・工事バリケード・コンテナ（低耐久・多数配置）
      { x: -13, y: 1.1, z: 22,  w: 6.0, h: 2.2, d: 1.6, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 65, tier: 'small', hazard: true },
      { x: 14,  y: 1.1, z: 22,  w: 6.0, h: 2.2, d: 1.6, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 65, tier: 'small', hazard: true },
      { x: -14, y: 1.1, z: -22, w: 6.0, h: 2.2, d: 1.6, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 65, tier: 'small', hazard: true },
      { x: 13,  y: 1.1, z: -22, w: 6.0, h: 2.2, d: 1.6, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 65, tier: 'small', hazard: true },
      { x: -16, y: 1.05, z: 46, w: 5.2, h: 2.1, d: 2.2, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 60, tier: 'small', hazard: true },
      { x: 16,  y: 1.05, z: -46, w: 5.2, h: 2.1, d: 2.2, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 60, tier: 'small', hazard: true },
      { x: -46, y: 1.05, z: 22, w: 2.4, h: 2.1, d: 5.5, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 60, tier: 'small', hazard: true },
      { x: 46,  y: 1.05, z: -22, w: 2.4, h: 2.1, d: 5.5, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 60, tier: 'small', hazard: true },
      // 橋上の車列カバー（破壊可能）
      { x: -14, y: 6.3, z: -2.4, w: 5.0, h: 1.6, d: 2.2, color: 0x475569, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: 14,  y: 6.3, z: 2.4,  w: 5.0, h: 1.6, d: 2.2, color: 0x475569, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
      { x: 0,   y: 6.3, z: -2.2, w: 4.6, h: 1.6, d: 2.0, color: 0x475569, edge: 0xf59e0b, destructibleHp: 55, tier: 'small', hazard: true },
    ],
  },
};

export const MAP_LIST = Object.values(MAPS);

export function getMapDef(id) {
  return MAPS[id] || MAPS.cyber_arena;
}
