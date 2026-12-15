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
      squadC: [
        { x: -34, y: 0, z: 0, yaw: -Math.PI / 2 },
        { x: -34, y: 0, z: 10, yaw: -Math.PI / 2 },
        { x: -34, y: 0, z: -10, yaw: -Math.PI / 2 },
      ],
      squadD: [
        { x: 34, y: 0, z: 0, yaw: Math.PI / 2 },
        { x: 34, y: 0, z: -10, yaw: Math.PI / 2 },
        { x: 34, y: 0, z: 10, yaw: Math.PI / 2 },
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
      squadC: [
        { x: -38, y: 0, z: 24, yaw: -Math.PI / 2 },
        { x: -38, y: 0, z: 12, yaw: -Math.PI / 2 },
        { x: -38, y: 0, z: -24, yaw: -Math.PI / 2 },
      ],
      squadD: [
        { x: 38, y: 0, z: -24, yaw: Math.PI / 2 },
        { x: 38, y: 0, z: -12, yaw: Math.PI / 2 },
        { x: 38, y: 0, z: 24, yaw: Math.PI / 2 },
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

  shopping_mall: {
    id: 'shopping_mall',
    name: 'ショッピングモール',
    enName: 'MIKADO MALL',
    desc: '吹き抜け2階回廊・柱・破壊可能ショーケースが密集する屋内立体戦場',
    size: 86,
    wallHeight: 13,
    skyColor: 0x0d1424,
    fogColor: 0x101a2e,
    fogDensity: 0.011,
    floorColor: 0x1c2536,
    gridColor: 0x38d9ff,
    gridSubColor: 0x26344b,
    ambientLight: 0xe0f2fe,
    ambientIntensity: 1.0,
    dirLight: 0xfff5e4,
    dirIntensity: 1.15,
    spawns: {
      ally: [
        { x: 0, y: 0, z: 34, yaw: 0 },
        { x: -12, y: 0, z: 34, yaw: 0 },
        { x: 12, y: 0, z: 34, yaw: 0 },
      ],
      enemy: [
        { x: 0, y: 0, z: -34, yaw: Math.PI },
        { x: 12, y: 0, z: -34, yaw: Math.PI },
        { x: -12, y: 0, z: -34, yaw: Math.PI },
      ],
      squadC: [
        { x: -34, y: 0, z: 0, yaw: -Math.PI / 2 },
        { x: -34, y: 0, z: 10, yaw: -Math.PI / 2 },
        { x: -34, y: 0, z: -10, yaw: -Math.PI / 2 },
      ],
      squadD: [
        { x: 34, y: 0, z: 0, yaw: Math.PI / 2 },
        { x: 34, y: 0, z: -10, yaw: Math.PI / 2 },
        { x: 34, y: 0, z: 10, yaw: Math.PI / 2 },
      ],
    },
    solids: [
      // 2階外周バルコニー（4辺の吹き抜け回廊：y=4.2に立てる！）
      { x: 0, y: 4.0, z: -32, w: 68, h: 0.6, d: 10, color: 0x293548, edge: 0x38d9ff },
      { x: 0, y: 4.0, z: 32,  w: 68, h: 0.6, d: 10, color: 0x293548, edge: 0x38d9ff },
      { x: -32, y: 4.0, z: 0, w: 10, h: 0.6, d: 54, color: 0x293548, edge: 0x38d9ff },
      { x: 32,  y: 4.0, z: 0, w: 10, h: 0.6, d: 54, color: 0x293548, edge: 0x38d9ff },

      // 2階へ登る大階段（南北2基・東西2基）
      { x: -18, y: 0.6, z: 22, w: 4.2, h: 1.2, d: 3.0, color: 0x3b4a62, edge: 0x7dd3fc },
      { x: -18, y: 1.35, z: 24.5, w: 4.2, h: 2.7, d: 3.0, color: 0x3b4a62, edge: 0x7dd3fc },
      { x: -18, y: 2.1, z: 27.0, w: 4.2, h: 4.2, d: 3.0, color: 0x3b4a62, edge: 0x7dd3fc },

      { x: 18, y: 0.6, z: -22, w: 4.2, h: 1.2, d: 3.0, color: 0x3b4a62, edge: 0x7dd3fc },
      { x: 18, y: 1.35, z: -24.5, w: 4.2, h: 2.7, d: 3.0, color: 0x3b4a62, edge: 0x7dd3fc },
      { x: 18, y: 2.1, z: -27.0, w: 4.2, h: 4.2, d: 3.0, color: 0x3b4a62, edge: 0x7dd3fc },

      { x: 22, y: 0.6, z: 16, w: 3.0, h: 1.2, d: 4.2, color: 0x3b4a62, edge: 0x7dd3fc },
      { x: 24.5, y: 1.35, z: 16, w: 3.0, h: 2.7, d: 4.2, color: 0x3b4a62, edge: 0x7dd3fc },
      { x: 27.0, y: 2.1, z: 16, w: 3.0, h: 4.2, d: 4.2, color: 0x3b4a62, edge: 0x7dd3fc },

      { x: -22, y: 0.6, z: -16, w: 3.0, h: 1.2, d: 4.2, color: 0x3b4a62, edge: 0x7dd3fc },
      { x: -24.5, y: 1.35, z: -16, w: 3.0, h: 2.7, d: 4.2, color: 0x3b4a62, edge: 0x7dd3fc },
      { x: -27.0, y: 2.1, z: -16, w: 3.0, h: 4.2, d: 4.2, color: 0x3b4a62, edge: 0x7dd3fc },

      // 中央アトリウム噴水ステージ＆シンボル柱
      { x: 0, y: 0.6, z: 0, w: 10, h: 1.2, d: 10, color: 0x1e3552, edge: 0x38d9ff },
      { x: 0, y: 2.4, z: 0, w: 2.6, h: 2.4, d: 2.6, color: 0x264466, edge: 0x34f5a8 },

      // モール支柱（8本：近接の角待ち・射線切りに最適）
      { x: -14, y: 4.5, z: -14, w: 2.4, h: 9.0, d: 2.4, color: 0x253247, edge: 0x64748b },
      { x: 14,  y: 4.5, z: -14, w: 2.4, h: 9.0, d: 2.4, color: 0x253247, edge: 0x64748b },
      { x: -14, y: 4.5, z: 14,  w: 2.4, h: 9.0, d: 2.4, color: 0x253247, edge: 0x64748b },
      { x: 14,  y: 4.5, z: 14,  w: 2.4, h: 9.0, d: 2.4, color: 0x253247, edge: 0x64748b },

      // 破壊可能ショーケース＆インフォメーションカウンター
      { x: 0, y: 1.0, z: 14, w: 7.0, h: 2.0, d: 1.6, color: 0x334e6e, edge: 0x38e8ff, destructibleHp: 55 },
      { x: 0, y: 1.0, z: -14, w: 7.0, h: 2.0, d: 1.6, color: 0x334e6e, edge: 0x38e8ff, destructibleHp: 55 },
      { x: -14, y: 1.0, z: 0, w: 1.6, h: 2.0, d: 7.0, color: 0x334e6e, edge: 0xf59e0b, destructibleHp: 55 },
      { x: 14,  y: 1.0, z: 0, w: 1.6, h: 2.0, d: 7.0, color: 0x334e6e, edge: 0xf59e0b, destructibleHp: 55 },
      { x: -26, y: 5.2, z: 0, w: 1.0, h: 1.8, d: 10.0, color: 0x3b4d68, edge: 0xf59e0b, destructibleHp: 45 },
      { x: 26,  y: 5.2, z: 0, w: 1.0, h: 1.8, d: 10.0, color: 0x3b4d68, edge: 0xf59e0b, destructibleHp: 45 },
    ],
  },

  riverbank: {
    id: 'riverbank',
    name: '三門市・河川敷＆大橋',
    enName: 'MIKADO RIVERBANK',
    desc: '開けた川原と巨大な三門大橋の上下2層で遠距離狙撃と橋下近接が交錯',
    size: 104,
    wallHeight: 14,
    skyColor: 0x101c30,
    fogColor: 0x132238,
    fogDensity: 0.0085,
    floorColor: 0x1f2d28,
    gridColor: 0x38bdf8,
    gridSubColor: 0x263832,
    ambientLight: 0xdbeafe,
    ambientIntensity: 0.96,
    dirLight: 0xfff3db,
    dirIntensity: 1.25,
    spawns: {
      ally: [
        { x: 0, y: 0, z: 42, yaw: 0 },
        { x: -16, y: 0, z: 42, yaw: 0 },
        { x: 16, y: 0, z: 42, yaw: 0 },
      ],
      enemy: [
        { x: 0, y: 0, z: -42, yaw: Math.PI },
        { x: 16, y: 0, z: -42, yaw: Math.PI },
        { x: -16, y: 0, z: -42, yaw: Math.PI },
      ],
      squadC: [
        { x: -42, y: 0, z: 14, yaw: -Math.PI / 2 },
        { x: -42, y: 0, z: 24, yaw: -Math.PI / 2 },
        { x: -42, y: 0, z: -14, yaw: -Math.PI / 2 },
      ],
      squadD: [
        { x: 42, y: 0, z: -14, yaw: Math.PI / 2 },
        { x: 42, y: 0, z: -24, yaw: Math.PI / 2 },
        { x: 42, y: 0, z: 14, yaw: Math.PI / 2 },
      ],
    },
    solids: [
      // 巨大な三門大橋（東西を横断する高架デッキ：y=5.4！）
      { x: 0, y: 5.1, z: 0, w: 60, h: 0.8, d: 11, color: 0x3b4758, edge: 0x7dd3fc },

      // 橋脚（4本の太いコンクリート柱：橋下の近接遮蔽エリア）
      { x: -20, y: 2.35, z: -3.6, w: 3.2, h: 4.7, d: 2.6, color: 0x475569, edge: 0x94a3b8 },
      { x: -20, y: 2.35, z: 3.6,  w: 3.2, h: 4.7, d: 2.6, color: 0x475569, edge: 0x94a3b8 },
      { x: 20,  y: 2.35, z: -3.6, w: 3.2, h: 4.7, d: 2.6, color: 0x475569, edge: 0x94a3b8 },
      { x: 20,  y: 2.35, z: 3.6,  w: 3.2, h: 4.7, d: 2.6, color: 0x475569, edge: 0x94a3b8 },
      { x: 0,   y: 2.35, z: 0,    w: 4.0, h: 4.7, d: 4.0, color: 0x475569, edge: 0x38d9ff },

      // 橋へ登る東西アプローチ階段
      { x: -32, y: 0.7,  z: 0, w: 4.0, h: 1.4, d: 8.5, color: 0x4b5563 },
      { x: -35, y: 1.4,  z: 0, w: 4.0, h: 2.8, d: 8.5, color: 0x4b5563 },
      { x: -38, y: 2.1,  z: 0, w: 4.0, h: 4.2, d: 8.5, color: 0x4b5563 },
      { x: -31, y: 2.6,  z: 0, w: 2.5, h: 5.2, d: 8.5, color: 0x526074 },

      { x: 32,  y: 0.7,  z: 0, w: 4.0, h: 1.4, d: 8.5, color: 0x4b5563 },
      { x: 35,  y: 1.4,  z: 0, w: 4.0, h: 2.8, d: 8.5, color: 0x4b5563 },
      { x: 38,  y: 2.1,  z: 0, w: 4.0, h: 4.2, d: 8.5, color: 0x4b5563 },
      { x: 31,  y: 2.6,  z: 0, w: 2.5, h: 5.2, d: 8.5, color: 0x526074 },

      // 河川敷の土手・堤防高台（南北サイド：狙撃ポジション）
      { x: -24, y: 1.2, z: 26, w: 16, h: 2.4, d: 7, color: 0x2b3e36, edge: 0x34f5a8 },
      { x: -24, y: 0.6, z: 21.5, w: 8, h: 1.2, d: 2.6, color: 0x334a40 },
      { x: 24,  y: 1.2, z: -26, w: 16, h: 2.4, d: 7, color: 0x2b3e36, edge: 0x34f5a8 },
      { x: 24,  y: 0.6, z: -21.5, w: 8, h: 1.2, d: 2.6, color: 0x334a40 },

      // 河川敷の破壊可能テトラポッド・工事バリケード
      { x: -10, y: 1.1, z: 18, w: 5.5, h: 2.2, d: 1.5, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 70 },
      { x: 12,  y: 1.1, z: 18, w: 5.5, h: 2.2, d: 1.5, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 70 },
      { x: -12, y: 1.1, z: -18, w: 5.5, h: 2.2, d: 1.5, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 70 },
      { x: 10,  y: 1.1, z: -18, w: 5.5, h: 2.2, d: 1.5, color: 0x64748b, edge: 0xf59e0b, destructibleHp: 70 },
      // 橋上の車列カバー（破壊可能）
      { x: -8, y: 6.3, z: -2.2, w: 4.5, h: 1.6, d: 2.0, color: 0x475569, edge: 0xf59e0b, destructibleHp: 55 },
      { x: 8,  y: 6.3, z: 2.2,  w: 4.5, h: 1.6, d: 2.0, color: 0x475569, edge: 0xf59e0b, destructibleHp: 55 },
    ],
  },
};

export const MAP_LIST = Object.values(MAPS);

export function getMapDef(id) {
  return MAPS[id] || MAPS.cyber_arena;
}
