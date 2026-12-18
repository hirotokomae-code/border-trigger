import { TEAMS } from '../config/constants.js';
import { getTriggerDef } from '../config/triggers.js';

const CAREER_STORAGE_KEY = 'border_trigger_career_v1';
const MAX_HISTORY = 12;

/**
 * ボーダー階級・昇格テーブル（C級 → B級 → A級 → S級）
 */
export const BORDER_RANKS = [
  { id: 'c_trainee', tier: 'C級', name: 'C級 訓練生', minPts: 0,    color: '#94a3b8' },
  { id: 'c_agent',   tier: 'C級', name: 'C級 隊員',   minPts: 100,  color: '#cbd5e1' },
  { id: 'b_low',     tier: 'B級', name: 'B級 下位',   minPts: 250,  color: '#38d9ff' },
  { id: 'b_mid',     tier: 'B級', name: 'B級 中位',   minPts: 500,  color: '#22d3ee' },
  { id: 'b_top',     tier: 'B級', name: 'B級 上位',   minPts: 900,  color: '#34f5a8' },
  { id: 'a_agent',   tier: 'A級', name: 'A級 隊員',   minPts: 1500, color: '#fbbf24' },
  { id: 'a_ace',     tier: 'A級', name: 'A級 エース', minPts: 2500, color: '#f97316' },
  { id: 's_rank',    tier: 'S級', name: 'S級 ボーダー', minPts: 4000, color: '#f43f5e' },
];

export function getRankInfo(rankPoints) {
  const pts = Math.max(0, Math.floor(Number(rankPoints) || 0));
  let idx = 0;
  for (let i = BORDER_RANKS.length - 1; i >= 0; i--) {
    if (pts >= BORDER_RANKS[i].minPts) {
      idx = i;
      break;
    }
  }
  const current = BORDER_RANKS[idx];
  const next = BORDER_RANKS[idx + 1] || null;
  const progress = next
    ? Math.max(0, Math.min(1, (pts - current.minPts) / Math.max(1, next.minPts - current.minPts)))
    : 1;
  const remaining = next ? Math.max(0, next.minPts - pts) : 0;
  return { idx, pts, current, next, progress, remaining };
}

function createEmptyCareer() {
  return {
    version: 1,
    rankPoints: 0,
    totalMatches: 0,
    wins: 0,
    losses: 0,
    winStreak: 0,
    bestWinStreak: 0,
    totalKills: 0,
    totalDamage: 0,
    rankWarTotalPoints: 0,
    modes: {
      cpu:     { matches: 0, wins: 0 },
      rankWar: { matches: 0, wins: 0, points: 0 },
      pvp:     { matches: 0, wins: 0 },
    },
    triggers: {}, // triggerId -> { matches, wins, kills, damage }
    history: [],  // 最新12試合の記録
  };
}

/**
 * プレイヤーの通算戦績・使用トリガー別勝率・B級ランク戦累計ポイント・
 * ランク昇格（C級→B級→A級→S級）を localStorage へ永続保存・集計するマネージャ。
 */
export class PlayerStatsManager {
  constructor() {
    this.data = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(CAREER_STORAGE_KEY);
      if (!raw) return createEmptyCareer();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return createEmptyCareer();
      const base = createEmptyCareer();
      return {
        ...base,
        ...parsed,
        modes: {
          cpu: { ...base.modes.cpu, ...(parsed.modes?.cpu || {}) },
          rankWar: { ...base.modes.rankWar, ...(parsed.modes?.rankWar || {}) },
          pvp: { ...base.modes.pvp, ...(parsed.modes?.pvp || {}) },
        },
        triggers: parsed.triggers && typeof parsed.triggers === 'object' ? parsed.triggers : {},
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [],
      };
    } catch {
      return createEmptyCareer();
    }
  }

  _save() {
    try {
      localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota errors
    }
  }

  getData() {
    return this.data;
  }

  getRankInfo() {
    return getRankInfo(this.data.rankPoints);
  }

  /**
   * 試合結果を集計・保存し、今回獲得RPと昇格情報を返す。
   */
  recordMatch(resultData) {
    if (!resultData || resultData.isTraining) return null;

    const victory = Boolean(resultData.victory);
    const isPvP = Boolean(resultData.isPvP);
    const isRankWar = Boolean(resultData.isRankWar);
    const player = resultData.player || null;
    const kills = Math.max(0, Math.round(player?.kills || 0));
    const damage = Math.max(0, Math.round(player?.damageDealt || 0));
    const elapsedSec = Math.max(1, Math.round(resultData.elapsedSec || 0));

    // B級ランク戦の自部隊ポイント抽出
    let rankWarPts = 0;
    if (isRankWar && Array.isArray(resultData.squadScores)) {
      const mine = resultData.squadScores.find(
        (sq) => sq.visualTeam === TEAMS.ALLY || (isPvP && sq.team === (resultData.myNetTeam || 'A'))
      );
      if (mine) rankWarPts = Math.max(0, Math.round(mine.points || 0));
    }

    const beforeRank = getRankInfo(this.data.rankPoints);

    // 戦績更新
    this.data.totalMatches += 1;
    if (victory) {
      this.data.wins += 1;
      this.data.winStreak += 1;
      if (this.data.winStreak > this.data.bestWinStreak) {
        this.data.bestWinStreak = this.data.winStreak;
      }
    } else {
      this.data.losses += 1;
      this.data.winStreak = 0;
    }
    this.data.totalKills += kills;
    this.data.totalDamage += damage;

    // モード別集計
    if (isPvP) {
      this.data.modes.pvp.matches += 1;
      if (victory) this.data.modes.pvp.wins += 1;
    } else if (isRankWar) {
      this.data.modes.rankWar.matches += 1;
      if (victory) this.data.modes.rankWar.wins += 1;
    } else {
      this.data.modes.cpu.matches += 1;
      if (victory) this.data.modes.cpu.wins += 1;
    }
    if (isRankWar) {
      this.data.modes.rankWar.points = (this.data.modes.rankWar.points || 0) + rankWarPts;
      this.data.rankWarTotalPoints = (this.data.rankWarTotalPoints || 0) + rankWarPts;
    }

    // ボーダーランクポイント（RP）算出
    const basePts = victory
      ? isPvP ? 55 : isRankWar ? 45 : 35
      : isPvP ? 18 : 10;
    const killPts = kills * 12;
    const dmgPts = Math.min(25, Math.floor(damage / 50) * 3);
    const rwBonus = isRankWar ? rankWarPts * 8 : 0;
    const streakBonus = victory && this.data.winStreak >= 2 ? Math.min(5, this.data.winStreak - 1) * 5 : 0;
    const earnedPts = basePts + killPts + dmgPts + rwBonus + streakBonus;

    this.data.rankPoints += earnedPts;
    const afterRank = getRankInfo(this.data.rankPoints);
    const promoted = afterRank.idx > beforeRank.idx;

    // 使用トリガー別戦型データの蓄積（装備していたユニークなトリガー全枠へ計上）
    const equippedMain = Array.isArray(player?.loadout?.main) ? player.loadout.main : [];
    const equippedSub = Array.isArray(player?.loadout?.sub) ? player.loadout.sub : [];
    const uniqueTriggers = Array.from(new Set([...equippedMain, ...equippedSub].filter((id) => id && id !== 'none')));
    for (const tid of uniqueTriggers) {
      if (!this.data.triggers[tid]) {
        this.data.triggers[tid] = { matches: 0, wins: 0, kills: 0, damage: 0 };
      }
      const entry = this.data.triggers[tid];
      entry.matches += 1;
      if (victory) entry.wins += 1;
      entry.kills += kills;
      entry.damage += damage;
    }

    // 戦闘履歴へ追加（最新12件）
    const primaryNames = equippedMain
      .filter((id) => id && id !== 'none')
      .slice(0, 3)
      .map((id) => getTriggerDef(id).shortName);

    const now = new Date();
    const dateStr = `${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    this.data.history.unshift({
      date: dateStr,
      victory,
      modeLabel: resultData.modeLabel || (isPvP ? 'ONLINE PvP' : isRankWar ? 'B級ランク戦' : 'CPU戦'),
      mapName: resultData.mapName || 'CYBER ARENA',
      kills,
      damage,
      elapsedSec,
      rankWarPts,
      earnedPts,
      triggers: primaryNames,
      isPvP,
      isRankWar,
    });
    if (this.data.history.length > MAX_HISTORY) {
      this.data.history.length = MAX_HISTORY;
    }

    this._save();

    return {
      earnedPts,
      breakdown: { basePts, killPts, dmgPts, rwBonus, streakBonus },
      beforeRank,
      afterRank,
      promoted,
      winStreak: this.data.winStreak,
      rankWarPts,
    };
  }

  /**
   * 使用トリガー別の戦績一覧を使用回数順で返す。
   */
  getTriggerBreakdown() {
    return Object.entries(this.data.triggers)
      .map(([id, st]) => {
        const def = getTriggerDef(id);
        const matches = st.matches || 0;
        const wins = st.wins || 0;
        const winRate = matches > 0 ? Math.round((wins / matches) * 100) : 0;
        const avgDamage = matches > 0 ? Math.round((st.damage || 0) / matches) : 0;
        return {
          id,
          name: def.name,
          shortName: def.shortName,
          roleLabel: def.roleLabel,
          color: `#${(Number(def.color) || 0x38d9ff).toString(16).padStart(6, '0')}`,
          matches,
          wins,
          losses: Math.max(0, matches - wins),
          winRate,
          kills: st.kills || 0,
          avgDamage,
        };
      })
      .sort((a, b) => b.matches - a.matches || b.winRate - a.winRate);
  }

  resetAll() {
    this.data = createEmptyCareer();
    this._save();
  }
}
