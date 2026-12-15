export const TOTAL_STAT_POINTS = 20;
export const STAT_MIN = 1;
export const STAT_MAX = 10;

export const STAT_DEFINITIONS = [
  {
    key: 'trion',
    label: 'トリオン量',
    en: 'TRION',
    desc: '最大HP、シューター総弾数・リロード速度、シールド耐久値に直結',
  },
  {
    key: 'attack',
    label: '攻撃力',
    en: 'ATTACK',
    desc: '近接斬撃ダメージ、弾丸の威力・シールド貫通力に影響',
  },
  {
    key: 'mobility',
    label: '機動力',
    en: 'MOBILITY',
    desc: '移動速度、ジャンプ力、ステップ（回避）のクールダウンに影響',
  },
  {
    key: 'technique',
    label: '技術・操作精度',
    en: 'TECHNIQUE',
    desc: 'トリガー切替硬直の短縮、弾の集弾性・ハウンド誘導精度に影響',
  },
];

export const STAT_PRESETS = {
  balanced: { trion: 5, attack: 5, mobility: 5, technique: 5 },
  attacker: { trion: 4, attack: 7, mobility: 6, technique: 3 },
  shooter:  { trion: 7, attack: 5, mobility: 3, technique: 5 },
  mobility: { trion: 4, attack: 4, mobility: 8, technique: 4 },
};

export const DEFAULT_LOADOUT = {
  main: ['kogetsu', 'asteroid', 'meteora', 'ibis'],
  sub:  ['shield', 'senku', 'grasshopper', 'bagworm'],
};

/**
 * 個性豊かなおすすめトリガー編成プリセット（トリガー8枠＋20ptステータス連動）。
 */
export const RECOMMENDED_BUILDS = [
  {
    id: 'senku_ace',
    name: '旋空エース',
    badge: '近接一閃',
    color: 'cyan',
    desc: '弧月＋旋空の15m一閃を軸に、グラスホッパーで間合いを制圧しシールドで固める王道アタッカー編成。',
    stats: { trion: 5, attack: 7, mobility: 5, technique: 3 },
    loadout: {
      main: ['kogetsu', 'asteroid', 'shield', 'none'],
      sub:  ['senku', 'grasshopper', 'shield', 'bagworm'],
    },
  },
  {
    id: 'stealth_scorpion',
    name: '変幻スコーピオン',
    badge: '超高速奇襲',
    color: 'emerald',
    desc: '両手スコーピオン＋グラスホッパー＋バッグワーム！レーダーから消えて立体機動で死角から斬り刻む忍者型。',
    stats: { trion: 4, attack: 5, mobility: 8, technique: 3 },
    loadout: {
      main: ['scorpion', 'grasshopper', 'shield', 'none'],
      sub:  ['scorpion', 'bagworm', 'grasshopper', 'shield'],
    },
  },
  {
    id: 'barrage_shooter',
    name: '精密シューター',
    badge: '弾幕・追尾',
    color: 'cyan',
    desc: '高トリオン×高技術でアステロイド連射とハウンド追尾弾を切れ目なく浴びせる中距離制圧ビルド。',
    stats: { trion: 7, attack: 4, mobility: 3, technique: 6 },
    loadout: {
      main: ['asteroid', 'hound', 'shield', 'none'],
      sub:  ['hound', 'asteroid', 'shield', 'bagworm'],
    },
  },
  {
    id: 'meteora_bomber',
    name: '爆撃メテオラ',
    badge: '更地化火力',
    color: 'amber',
    desc: '圧倒的トリオン量で両手メテオラを連発！市街地の遮蔽物ごと吹き飛ばすトリオンモンスター構成。',
    stats: { trion: 8, attack: 6, mobility: 3, technique: 3 },
    loadout: {
      main: ['meteora', 'asteroid', 'shield', 'none'],
      sub:  ['meteora', 'shield', 'grasshopper', 'none'],
    },
  },
  {
    id: 'phantom_sniper',
    name: '孤高スナイパー',
    badge: '隠密狙撃',
    color: 'red',
    desc: 'バッグワームで気配を消し、グラスホッパーで屋上を確保。アイビス2.4倍スコープでシールドごと撃ち抜く一撃必殺型。',
    stats: { trion: 5, attack: 8, mobility: 4, technique: 3 },
    loadout: {
      main: ['ibis', 'asteroid', 'shield', 'none'],
      sub:  ['bagworm', 'grasshopper', 'shield', 'hound'],
    },
  },
  {
    id: 'tamakoma_all',
    name: '万能オールラウンダー',
    badge: '全距離対応',
    color: 'purple',
    desc: '近距離は弧月＆旋空、中距離はメテオラ＆ハウンド、機動にグラスホッパーを備えた変幻自在の万能エース編成。',
    stats: { trion: 6, attack: 5, mobility: 5, technique: 4 },
    loadout: {
      main: ['kogetsu', 'meteora', 'hound', 'shield'],
      sub:  ['senku', 'grasshopper', 'shield', 'bagworm'],
    },
  },
  {
    id: 'raygust_vanguard',
    name: '鉄壁レイガスト',
    badge: '変形＋スラスター',
    color: 'cyan',
    desc: 'メインにレイガスト、サブに専用オプション「スラスター」を同時起動！盾を構えてジェット突進し、F変形でブレード連撃を叩き込む前衛エース構成。',
    stats: { trion: 7, attack: 5, mobility: 4, technique: 4 },
    loadout: {
      main: ['raygust', 'asteroid', 'hound', 'none'],
      sub:  ['thruster', 'shield', 'grasshopper', 'bagworm'],
    },
  },
];

export const GAME_MODES = [
  {
    id: '1v1',
    name: '1vs1 タイマン戦',
    desc: 'プレイヤー vs CPU（1対1の純粋なトリガー勝負）',
    teamSize: 1,
  },
  {
    id: '3v3',
    name: '3vs3 チーム戦',
    desc: '味方AI 2機と連携して敵3機の全滅を狙う部隊戦',
    teamSize: 3,
  },
];

export const AI_DIFFICULTIES = [
  {
    id: 'easy',
    name: 'EASY（初級）',
    desc: '練習・操作慣れ向け。敵の命中精度と攻撃頻度が控えめ',
    aimJitter: 1.45,
    damageMult: 0.62,
    attackInterval: 1.05,
    turnSpeed: 5.2,
    useFullAttack: false,
  },
  {
    id: 'normal',
    name: 'NORMAL（標準）',
    desc: 'バランスの良い実戦難易度。攻防の駆け引きを楽しめる',
    aimJitter: 0.72,
    damageMult: 0.78,
    attackInterval: 0.58,
    turnSpeed: 6.8,
    useFullAttack: true,
  },
  {
    id: 'hard',
    name: 'HARD（A級）',
    desc: '高反応・高精度の本格派。フルアタックや集中シールドを多用',
    aimJitter: 0.24,
    damageMult: 1.0,
    attackInterval: 0.18,
    turnSpeed: 9.0,
    useFullAttack: true,
  },
];

export function getDifficultyDef(id) {
  return AI_DIFFICULTIES.find((d) => d.id === id) || AI_DIFFICULTIES[1];
}

export const PHYSICS = {
  GRAVITY: -28,
  PLAYER_RADIUS: 0.55,
  PLAYER_HEIGHT: 1.85,
  EYE_HEIGHT: 1.52,
  TRION_LEAK_THRESHOLD: 0.30,
  TRION_LEAK_SPEED_MULT: 0.84,
  RADAR_RANGE: 65,
};

export const TEAMS = {
  ALLY: 'ally',
  ENEMY: 'enemy',
};

/**
 * ステータス値（各1〜10）から実戦パラメータを算出する共通関数。
 * 極振り一強を防ぎ、どのステータス配分にも明確な長所と弱点が出る緩やかなカーブに調整。
 */
export function computeDerivedStats(stats) {
  const trion = stats.trion ?? 5;
  const attack = stats.attack ?? 5;
  const mobility = stats.mobility ?? 5;
  const technique = stats.technique ?? 5;

  return {
    maxTrion: Math.round(155 + trion * 15),                 // 170 .. 230(基準) .. 305
    maxEnergy: Math.round(65 + trion * 7),                  // 72  .. 100(基準) .. 135
    energyRegenPerSec: 9.0 + trion * 1.4,                   // 10.4 .. 16.0 .. 23.0 /s
    shieldMaxHp: Math.round(80 + trion * 12),               // 92  .. 140(基準) .. 200
    shieldRegenPerSec: 9.0 + trion * 1.5,                   // 10.5 .. 16.5 .. 24.0 /s
    reloadMult: 0.85 + trion * 0.03,                        // 0.88 .. 1.00 .. 1.15
    bonusCubes: Math.floor((trion - 1) / 3),                // 0 .. 1(基準) .. 3 extra cubes
    attackMult: 0.80 + attack * 0.04,                       // 0.84 .. 1.00(基準) .. 1.20
    shieldPierce: 0.05 + attack * 0.015,                    // 6.5% .. 12.5% .. 20%
    moveSpeed: 7.3 + mobility * 0.30,                       // 7.6  .. 8.8(基準) .. 10.3 m/s
    jumpVelocity: 9.5 + mobility * 0.28,                    // 9.78 .. 10.9 .. 12.3 m/s
    stepSpeed: 19.0 + mobility * 0.70,                      // 19.7 .. 22.5 .. 26.0 m/s
    stepCooldown: Math.max(0.85, 1.70 - mobility * 0.08),   // 1.62s .. 1.30s .. 0.90s
    switchDelay: Math.max(0.11, 0.365 - technique * 0.025), // 0.34s .. 0.24s .. 0.115s
    spreadRad: Math.max(0.010, 0.060 - technique * 0.005),  // 0.055 .. 0.035 .. 0.010 rad
    homingTurnRate: 1.9 + technique * 0.32,                 // 2.22 .. 3.50 .. 5.10 rad/s
    lockOnTime: Math.max(0.20, 0.60 - technique * 0.04),    // 0.56s .. 0.40s .. 0.20s
  };
}
