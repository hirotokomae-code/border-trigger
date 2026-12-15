/**
 * データ駆動型マップ定義レジストリ。
 * 新しいマップはここにブロック・スポーン地点・環境設定を追加するだけで生成可能。
 */
export const MAPS = {
  cyber_arena: {
    id: 'cyber_arena',
    name: 'ボーダー訓練室',
    enName: 'CYBER ARENA',
    desc: 'ネオングリッドと幾何学遮蔽物の高視認性サイバー空間',
    size: 84,
    wallHeight: 10,
    skyColor: 0x050b16,
    fogColor: 0x071222,
    fogDensity: 0.011,
    floorColor: 0x091628,
    gridColor: 0x1ee3ff,
    gridSubColor: 0x103554,
    ambientLight: 0x8ad8ff,
    ambientIntensity: 0.9,
    dirLight: 0xffffff,
    dirIntensity: 1.1,
    spawns: {
      ally: [
        { x: 0, y: 0, z: 32, yaw: 0 },
        { x: -10, y: 0, z: 34, yaw: 0 },
        { x: 10, y: 0, z: 34, yaw: 0 },
      ],
      enemy: [
        { x: 0, y: 0, z: -32, yaw: Math.PI },
        { x: 10, y: 0, z: -34, yaw: Math.PI },
        { x: -10, y: 0, z: -34, yaw: Math.PI },
      ],
    },
    // [x, y, z, w, h, d, style, destructibleHp?]
    solids: [
      // 中央高台 + スロープ段差
      { x: 0, y: 0.75, z: 0, w: 12, h: 1.5, d: 12, color: 0x102944, edge: 0x38d9ff },
      { x: 0, y: 0.35, z: 7.5, w: 5, h: 0.7, d: 3, color: 0x133352, edge: 0x34f5a8 },
      { x: 0, y: 0.35, z: -7.5, w: 5, h: 0.7, d: 3, color: 0x133352, edge: 0x34f5a8 },
      { x: 0, y: 2.6, z: 0, w: 3.2, h: 2.2, d: 3.2, color: 0x173c61, edge: 0x38d9ff },

      // 対称ピラー（4本）
      { x: -16, y: 3.0, z: -14, w: 3.4, h: 6.0, d: 3.4, color: 0x0f2540, edge: 0x38d9ff },
      { x: 16,  y: 3.0, z: -14, w: 3.4, h: 6.0, d: 3.4, color: 0x0f2540, edge: 0x38d9ff },
      { x: -16, y: 3.0, z: 14,  w: 3.4, h: 6.0, d: 3.4, color: 0x0f2540, edge: 0x38d9ff },
      { x: 16,  y: 3.0, z: 14,  w: 3.4, h: 6.0, d: 3.4, color: 0x0f2540, edge: 0x38d9ff },

      // サイバー遮蔽ウォール（左右サイド）
      { x: -24, y: 1.5, z: 0, w: 2.0, h: 3.0, d: 14, color: 0x122b49, edge: 0x34f5a8 },
      { x: 24,  y: 1.5, z: 0, w: 2.0, h: 3.0, d: 14, color: 0x122b49, edge: 0x34f5a8 },

      // 前衛ローカバー（破壊可能なエネルギーバリア）
      { x: -8, y: 1.1, z: 18, w: 5.5, h: 2.2, d: 1.1, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 75 },
      { x: 8,  y: 1.1, z: 18, w: 5.5, h: 2.2, d: 1.1, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 75 },
      { x: -8, y: 1.1, z: -18, w: 5.5, h: 2.2, d: 1.1, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 75 },
      { x: 8,  y: 1.1, z: -18, w: 5.5, h: 2.2, d: 1.1, color: 0x1b4f6e, edge: 0x34f5a8, destructibleHp: 75 },

      // サイド高台（立体機動用）
      { x: -30, y: 1.4, z: -22, w: 8, h: 2.8, d: 8, color: 0x102845, edge: 0x38d9ff },
      { x: -30, y: 0.7, z: -16.5, w: 4, h: 1.4, d: 3, color: 0x153559, edge: 0x38d9ff },
      { x: 30,  y: 1.4, z: 22,  w: 8, h: 2.8, d: 8, color: 0x102845, edge: 0x38d9ff },
      { x: 30,  y: 0.7, z: 16.5, w: 4, h: 1.4, d: 3, color: 0x153559, edge: 0x38d9ff },
    ],
  },

  urban_city: {
    id: 'urban_city',
    name: '市街地（三門市風）',
    enName: 'URBAN CITY',
    desc: 'ビル群・路地・屋上階段・破壊可能な塀を備えた立体市街地',
    size: 96,
    wallHeight: 14,
    skyColor: 0x1a2638,
    fogColor: 0x1b293d,
    fogDensity: 0.0095,
    floorColor: 0x262d38,
    gridColor: 0x4f647d,
    gridSubColor: 0x333c4a,
    ambientLight: 0xdbeafe,
    ambientIntensity: 0.95,
    dirLight: 0xfff3db,
    dirIntensity: 1.25,
    spawns: {
      ally: [
        { x: 0, y: 0, z: 38, yaw: 0 },
        { x: -14, y: 0, z: 39, yaw: 0 },
        { x: 14, y: 0, z: 39, yaw: 0 },
      ],
      enemy: [
        { x: 0, y: 0, z: -38, yaw: Math.PI },
        { x: 14, y: 0, z: -39, yaw: Math.PI },
        { x: -14, y: 0, z: -39, yaw: Math.PI },
      ],
    },
    solids: [
      // 北西・南東の中層ビル（屋上アクセス階段付き）
      { x: -20, y: 3.0, z: -14, w: 12, h: 6.0, d: 12, color: 0x394558, edge: 0x7dd3fc },
      { x: -12.5, y: 0.75, z: -10, w: 3, h: 1.5, d: 3.5, color: 0x4b5563 },
      { x: -12.5, y: 1.5,  z: -13.5, w: 3, h: 3.0, d: 3.5, color: 0x4b5563 },
      { x: -12.5, y: 2.25, z: -17.0, w: 3, h: 4.5, d: 3.5, color: 0x4b5563 },

      { x: 20, y: 3.0, z: 14, w: 12, h: 6.0, d: 12, color: 0x394558, edge: 0x7dd3fc },
      { x: 12.5, y: 0.75, z: 10, w: 3, h: 1.5, d: 3.5, color: 0x4b5563 },
      { x: 12.5, y: 1.5,  z: 13.5, w: 3, h: 3.0, d: 3.5, color: 0x4b5563 },
      { x: 12.5, y: 2.25, z: 17.0, w: 3, h: 4.5, d: 3.5, color: 0x4b5563 },

      // 北東・南西の低層商業ビル（登れるテラス）
      { x: 22, y: 2.0, z: -18, w: 12, h: 4.0, d: 10, color: 0x475266, edge: 0x94a3b8 },
      { x: 14.5, y: 1.0, z: -18, w: 3, h: 2.0, d: 4, color: 0x5b6475 },
      { x: -22, y: 2.0, z: 18, w: 12, h: 4.0, d: 10, color: 0x475266, edge: 0x94a3b8 },
      { x: -14.5, y: 1.0, z: 18, w: 3, h: 2.0, d: 4, color: 0x5b6475 },

      // 外周ランドマーク高層ビル（視線遮断＋市街地シルエット）
      { x: -36, y: 6.5, z: 0, w: 10, h: 13, d: 14, color: 0x2c3647, edge: 0x64748b },
      { x: 36,  y: 6.5, z: 0, w: 10, h: 13, d: 14, color: 0x2c3647, edge: 0x64748b },

      // 中央交差点の陸橋ブロック＋破壊可能コンクリート塀
      { x: 0, y: 1.6, z: 0, w: 7, h: 3.2, d: 7, color: 0x434d5e, edge: 0x38d9ff },
      { x: 0, y: 0.8, z: 5.2, w: 3.5, h: 1.6, d: 3.2, color: 0x525d70 },
      { x: 0, y: 0.8, z: -5.2, w: 3.5, h: 1.6, d: 3.2, color: 0x525d70 },

      // 破壊可能コンクリート塀・バリケード（攻撃で破壊可能！）
      { x: -7.5, y: 1.15, z: 2.5,  w: 5.0, h: 2.3, d: 1.0, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 60 },
      { x: 7.5,  y: 1.15, z: -2.5, w: 5.0, h: 2.3, d: 1.0, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 60 },
      { x: 0,    y: 1.15, z: 21,   w: 9.0, h: 2.3, d: 1.1, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 75 },
      { x: 0,    y: 1.15, z: -21,  w: 9.0, h: 2.3, d: 1.1, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 75 },
      { x: -18,  y: 1.1,  z: 0,    w: 1.1, h: 2.2, d: 8.0, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 65 },
      { x: 18,   y: 1.1,  z: 0,    w: 1.1, h: 2.2, d: 8.0, color: 0x6b7280, edge: 0xf59e0b, destructibleHp: 65 },

      // 路地カバー（破壊可能コンテナ）
      { x: -9, y: 1.0, z: 27, w: 4.5, h: 2.0, d: 2.2, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 55 },
      { x: 9,  y: 1.0, z: -27, w: 4.5, h: 2.0, d: 2.2, color: 0x52657a, edge: 0xf59e0b, destructibleHp: 55 },
    ],
  },
};

export const MAP_LIST = Object.values(MAPS);

export function getMapDef(id) {
  return MAPS[id] || MAPS.cyber_arena;
}
