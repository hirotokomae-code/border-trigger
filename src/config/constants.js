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

export const DEFAULT_CPU_LOADOUT = {
  main: ['kogetsu', 'asteroid', 'meteora', 'shield'],
  sub:  ['senku', 'hound', 'grasshopper', 'bagworm'],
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
    badge: 'マンティス＋奇襲',
    color: 'emerald',
    desc: '両手スコーピオンで長押し9.5m伸縮刃「マンティス」が発動可能！グラスホッパー＆バッグワームで死角から斬り刻む高機動アタッカー。',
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
  {
    id: 'viper_trickster',
    name: '変化弾バイパー',
    badge: '曲射・死角狙い',
    color: 'cyan',
    desc: 'バイパーの左右カーブ＆上空曲射で正面シールドを貫かず裏から撃ち抜くテクニカル射手。エスクードで即席カバーも展開可能。',
    stats: { trion: 6, attack: 5, mobility: 4, technique: 5 },
    loadout: {
      main: ['viper', 'asteroid', 'shield', 'none'],
      sub:  ['escudo', 'shield', 'grasshopper', 'bagworm'],
    },
  },
  {
    id: 'tamakoma_wire',
    name: '玉狛ワイヤー陣',
    badge: 'スパイダー戦法',
    color: 'purple',
    desc: 'スパイダーでワイヤー陣を張り敵の足を止めつつ、自分は+15%加速＆スコーピオン＋グラスホッパーで立体奇襲する玉狛第2スタイル！',
    stats: { trion: 5, attack: 5, mobility: 6, technique: 4 },
    loadout: {
      main: ['scorpion', 'raygust', 'asteroid', 'none'],
      sub:  ['spider', 'grasshopper', 'shield', 'bagworm'],
    },
  },
  {
    id: 'phantom_chameleon',
    name: '完全隠密アサシン',
    badge: 'カメレオン奇襲',
    color: 'emerald',
    desc: 'カメレオンの完全透明化で敵の背後へ忍び寄り、解除直後に弧月・スコーピオンやライトニングで奇襲を仕掛ける暗殺特化ビルド。',
    stats: { trion: 6, attack: 6, mobility: 5, technique: 3 },
    loadout: {
      main: ['kogetsu', 'lightning', 'shield', 'none'],
      sub:  ['chameleon', 'scorpion', 'grasshopper', 'shield'],
    },
  },
  {
    id: 'sniper_trinity',
    name: '三種スナイパー',
    badge: '遠距離制圧',
    color: 'red',
    desc: '速射のライトニング・長距離のイーグレット・必殺のアイビスを使い分け、エスクードで狙撃陣地まで構築する狙撃手特化構成。',
    stats: { trion: 6, attack: 6, mobility: 3, technique: 5 },
    loadout: {
      main: ['egret', 'lightning', 'ibis', 'asteroid'],
      sub:  ['bagworm', 'escudo', 'grasshopper', 'shield'],
    },
  },
  {
    id: 'lead_tactician',
    name: '鉛弾レッドバレット',
    badge: '盾貫通・拘束',
    color: 'purple',
    desc: 'アステロイドやアイビスと「レッドバレット」をLINKED連動！敵のシールドを完全貫通して黒い重りで足止めし、弧月や通常弾へ切り替えて仕留める三輪隊式ビルド。',
    stats: { trion: 6, attack: 5, mobility: 5, technique: 4 },
    loadout: {
      main: ['asteroid', 'kogetsu', 'ibis', 'shield'],
      sub:  ['lead_bullet', 'shield', 'grasshopper', 'bagworm'],
    },
  },
];

export const WEATHER_MODES = [
  {
    id: 'clear',
    name: '通常視界 (CLEAR)',
    desc: '標準のライティングと視界距離',
  },
  {
    id: 'fog',
    name: '濃霧 (DENSE FOG)',
    desc: '深い霧で遠距離視界が大幅に低下・近中距離戦が激化',
  },
  {
    id: 'blackout',
    name: '停電 (BLACKOUT)',
    desc: '暗闇の中でトリオン光とバイザーだけが浮かぶ夜間戦',
  },
];

export const GAME_MODES = [
  {
    id: '1v1',
    name: '1vs1 タイマン戦',
    desc: 'プレイヤー vs CPU（1対1の純粋なトリガー勝負）',
    teamSize: 1,
    squadCount: 2,
    isRankWar: false,
  },
  {
    id: '3v3',
    name: '3vs3 チーム戦',
    desc: '味方AI 2機と連携して敵3機の全滅を狙う部隊戦',
    teamSize: 3,
    squadCount: 2,
    isRankWar: false,
  },
  {
    id: 'rank3',
    name: 'B級ランク戦（3部隊）',
    desc: '三つ巴乱戦！撃破+1pt＆最終生存+2ptのポイント制',
    teamSize: 1,
    squadCount: 3,
    isRankWar: true,
  },
  {
    id: 'rank4',
    name: 'B級ランク戦（4部隊）',
    desc: '四つ巴大乱戦！漁夫の利と隠密が鍵のポイント制',
    teamSize: 1,
    squadCount: 4,
    isRankWar: true,
  },
  {
    id: 'training',
    name: 'TRAINING（トレーニング）',
    desc: '無制限・無敵・ダミー4行動・DPS＆距離計測・その場で編成変更',
    teamSize: 1,
    isTraining: true,
  },
];

export const AI_DIFFICULTIES = [
  {
    id: 'easy',
    name: 'LV.1（初級）',
    desc: '反応・精度・防御が控えめ。練習や操作慣れに最適',
    aimJitter: 1.45,
    damageMult: 0.62,
    attackInterval: 1.05,
    turnSpeed: 5.0,
    shieldRate: 0.008,
    stepRate: 0.010,
    useFullAttack: false,
  },
  {
    id: 'normal',
    name: 'LV.2（標準）',
    desc: 'バランスの良い実戦レベル。回避や盾の駆け引きを楽しめる',
    aimJitter: 0.72,
    damageMult: 0.78,
    attackInterval: 0.56,
    turnSpeed: 6.8,
    shieldRate: 0.017,
    stepRate: 0.025,
    useFullAttack: true,
  },
  {
    id: 'hard',
    name: 'LV.3（エース級）',
    desc: '高反応・高精度・積極回避。フルアタック＆集中シールド多用',
    aimJitter: 0.24,
    damageMult: 1.0,
    attackInterval: 0.18,
    turnSpeed: 9.2,
    shieldRate: 0.032,
    stepRate: 0.048,
    useFullAttack: true,
  },
];

export const CPU_PRESETS = [
  { id: 'random',     name: 'ランダム',       desc: '戦型を自動ミックス配置' },
  { id: 'allrounder', name: 'バランス型',     desc: '弧月＋弾幕＋鉛弾の万能型' },
  { id: 'attacker',   name: 'アタッカー特化', desc: '弧月・旋空・スコーピオン近接' },
  { id: 'shooter',    name: 'シューター特化', desc: 'アステロイド・ハウンド・バイパー' },
  { id: 'sniper',     name: 'スナイパー型',   desc: 'アイビス・イーグレット遠距離狙撃' },
  { id: 'raygust',    name: 'レイガスト突撃', desc: '物理盾＋スラスター高速突進' },
  { id: 'custom',     name: 'カスタム編成',   desc: '全19種トリガーからMAIN4+SUB4を自由設定' },
];

export function getCpuPresetDef(id) {
  return CPU_PRESETS.find((p) => p.id === id) || CPU_PRESETS[0];
}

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
  RADAR_RANGE: 95,
};

/**
 * 戦闘・移動補正・シールド・鉛弾・ワイヤーの調整用定数（マジックナンバー集約）。
 */
export const COMBAT_CONFIG = {
  SHIELD_MOVE_SPEED_MULT: 0.82,
  SHIELD_COMPACT_DURATION: 0.55,
  SHIELD_COMPACT_MAX_ANGLE_DEG: 108,
  SHIELD_MAX_PIERCE: 0.85,
  SHIELD_LEAK_RAYGUST: 0.12,
  SHIELD_LEAK_FOCUSED: 0.12,
  SHIELD_LEAK_WIDE: 0.48,
  SHIELD_BROKEN_FALLBACK_MULT: 0.65,
  ENERGY_REGEN_DELAY: 0.65,
  SCOPED_SPEED_LIGHTNING: 0.78,
  SCOPED_SPEED_DEFAULT: 0.58,
  WIRE_ALLY_SPEED_MULT: 1.15,
  WIRE_ENEMY_SPEED_MULT: 0.60,
  LEAD_STACK_PENALTIES: {
    1: { speedMult: 0.58, jumpMult: 0.55 },
    2: { speedMult: 0.44, jumpMult: 0.42 },
    3: { speedMult: 0.08, jumpMult: 0 },
  },
};

/**
 * TPSカメラ・一人称スコープ視点・エイムアシストの調整用定数。
 */
export const CAMERA_CONFIG = {
  BASE_FOV: 64,
  BOOST_FOV: 71,
  FAR_PLANE: 340,
  SCOPE_EYE_HEIGHT: 1.56,
  SCOPE_LOOK_DIST: 60,
  CLOSE_ENEMY_START_DIST: 7.2,
  CLOSE_ENEMY_RANGE: 5.0,
  PIVOT_Y_BASE: 1.68,
  PIVOT_Y_CLOSE_ADD: 0.36,
  SHOULDER_OFFSET_BASE: 0.76,
  SHOULDER_OFFSET_CLOSE_ADD: 0.24,
  IDEAL_DIST_BASE: 4.75,
  IDEAL_DIST_CLOSE_ADD: 1.45,
  MIN_WALL_DIST: 0.65,
  WALL_PUSH_MARGIN: 0.25,
  SELF_FADE_CAM_DIST: 3.4,
  SELF_FADE_ENEMY_DIST: 5.8,
  AIM_RAY_DIST: 90,
  ASSIST_SNIPER_ANGLE_DEG: 2.6,
  ASSIST_NORMAL_ANGLE_DEG: 8.5,
  ASSIST_SNIPER_MAX_DIST: 105,
  ASSIST_NORMAL_MAX_DIST: 62,
  ASSIST_SNIPER_PULL: 0.36,
  ASSIST_NORMAL_PULL: 0.78,
  ASSIST_SNIPER_LEAD_TIME: 0.03,
  ASSIST_NORMAL_LEAD_TIME: 0.08,
};

/**
 * オンラインPvP同期の送信頻度・補間定数。
 */
export const NET_CONFIG = {
  PLAYER_STATE_INTERVAL: 0.04, // 25Hz
  AI_STATE_INTERVAL: 0.05,     // 20Hz
  EXTRAPOLATION_MAX_SEC: 0.12,
  EXTRAPOLATION_FACTOR: 0.65,
  SNAP_TELEPORT_DIST: 10,
};

export const TEAMS = {
  ALLY: 'ally',
  ENEMY: 'enemy',
  SQUAD_C: 'squad_c',
  SQUAD_D: 'squad_d',
};

export const SQUAD_META = {
  ally:    { code: 'A', label: '自部隊',   hex: '#38d9ff', color: 0x38d9ff, jacket: 0x152742, jacketSub: 0x1e385c, visor: 0x2de8ff, accent: 0x1fd1f0, emblem: 0x26e29c },
  enemy:   { code: 'B', label: '赤部隊',   hex: '#ff4d6d', color: 0xff4d6d, jacket: 0x291821, jacketSub: 0x3c202e, visor: 0xff3b5c, accent: 0xf03e5c, emblem: 0xffa83e },
  squad_c: { code: 'C', label: '橙部隊',   hex: '#f59e0b', color: 0xf59e0b, jacket: 0x2c2212, jacketSub: 0x453418, visor: 0xffb84d, accent: 0xf59e0b, emblem: 0xfef08a },
  squad_d: { code: 'D', label: '紫部隊',   hex: '#c084fc', color: 0xc084fc, jacket: 0x231633, jacketSub: 0x36204f, visor: 0xd8b4fe, accent: 0xc084fc, emblem: 0x67e8f9 },
};

export function getWeatherDef(id) {
  return WEATHER_MODES.find((w) => w.id === id) || WEATHER_MODES[0];
}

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
