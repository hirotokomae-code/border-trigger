import { TEAMS } from '../config/constants.js';

/**
 * 勝敗・戦績・ベイルアウト状況を表示するリザルト画面。
 */
export class ResultUI {
  constructor(onRematch, onReturnSetup) {
    this.elScreen = document.getElementById('result-screen');
    this.elBanner = document.getElementById('result-banner');
    this.elSubtitle = document.getElementById('result-subtitle');
    this.elStatsGrid = document.getElementById('result-stats-grid');
    this.elRankCard = document.getElementById('result-rank-card');
    this.elRoster = document.getElementById('result-roster');
    this.btnRematch = document.getElementById('btn-rematch');
    this.btnReturnSetup = document.getElementById('btn-return-setup');

    this.btnRematch.addEventListener('click', () => {
      this.hide();
      if (onRematch) onRematch();
    });
    this.btnReturnSetup.addEventListener('click', () => {
      this.hide();
      if (onReturnSetup) onReturnSetup();
    });
  }

  show({ victory, elapsedSec, player, fighters, isPvP = false, isRankWar = false, squadScores = null, myNetTeam = 'A', careerSummary = null }) {
    this.elBanner.textContent = victory
      ? isRankWar ? 'RANK #1 — VICTORY' : 'VICTORY'
      : isRankWar ? 'RANK WAR FINISHED' : 'DEFEAT';
    this.elBanner.classList.toggle('defeat', !victory);
    this.elSubtitle.textContent = isRankWar
      ? victory
        ? 'B級ランク戦 ポイント首位獲得！ — 部隊勝利'
        : 'B級ランク戦 終了 — 最終ポイント集計結果'
      : victory
        ? isPvP
          ? '相手チームの全機ベイルアウトを確認 — オンライン対戦勝利！'
          : '敵部隊の全機ベイルアウトを確認 — 作戦完了'
        : isPvP
          ? '味方チームの全機がベイルアウト — オンライン対戦敗北'
          : '味方部隊の全機がベイルアウト — シミュレーション終了';

    if (this.btnRematch) {
      this.btnRematch.textContent = isPvP ? 'ロビーへ戻る' : '同じ設定で再戦';
    }
    if (this.btnReturnSetup) {
      this.btnReturnSetup.textContent = isPvP ? 'タイトル（編成画面）へ戻る' : 'ステータス・トリガー再編成';
    }

    const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const ss = String(Math.floor(elapsedSec % 60)).padStart(2, '0');

    this.elStatsGrid.innerHTML = `
      <div class="result-stat-box"><span>戦闘時間</span><strong>${mm}:${ss}</strong></div>
      <div class="result-stat-box"><span>あなたの撃破数</span><strong>${player ? player.kills : 0}</strong></div>
      <div class="result-stat-box"><span>与ダメージ合計</span><strong>${player ? Math.round(player.damageDealt) : 0}</strong></div>
    `;

    // ボーダーランク進捗＆昇格演出カード
    if (this.elRankCard) {
      if (careerSummary && careerSummary.afterRank) {
        const { earnedPts, breakdown, beforeRank, afterRank, promoted, winStreak } = careerSummary;
        const pct = Math.round(afterRank.progress * 100);
        const parts = [`基本 +${breakdown.basePts}`];
        if (breakdown.killPts > 0) parts.push(`撃破 +${breakdown.killPts}`);
        if (breakdown.dmgPts > 0) parts.push(`与ダメ +${breakdown.dmgPts}`);
        if (breakdown.rwBonus > 0) parts.push(`ランク戦Pt +${breakdown.rwBonus}`);
        if (breakdown.streakBonus > 0) parts.push(`${winStreak}連勝 +${breakdown.streakBonus}`);

        this.elRankCard.classList.remove('hidden');
        this.elRankCard.classList.toggle('promoted', Boolean(promoted));
        this.elRankCard.style.setProperty('--rk-col', afterRank.current.color);
        this.elRankCard.innerHTML = `
          ${promoted ? `<div class="rank-up-banner">★ RANK UP! ${beforeRank.current.name} → ${afterRank.current.name} ★</div>` : ''}
          <div class="rrc-head">
            <div class="rrc-rank">
              <span class="rrc-tag">BORDER RANK</span>
              <strong>${afterRank.current.name}</strong>
            </div>
            <div class="rrc-gain">
              <strong>+${earnedPts} RP</strong>
              <span>累計 ${afterRank.pts} pt${afterRank.next ? ` / 次階級まであと ${afterRank.remaining} pt` : ' (MAX)'}</span>
            </div>
          </div>
          <div class="rrc-bar-bg"><div class="rrc-bar-fg" style="width:${pct}%"></div></div>
          <div class="rrc-breakdown">${parts.join(' · ')}</div>
        `;
      } else {
        this.elRankCard.classList.add('hidden');
      }
    }

    this.elRoster.innerHTML = '';

    // B級ランク戦（3〜4部隊）：部隊別ポイント順位表を先頭に表示
    if (isRankWar && Array.isArray(squadScores) && squadScores.length > 0) {
      const rankWrap = document.createElement('div');
      rankWrap.className = 'rankwar-standings';
      squadScores.forEach((sq, idx) => {
        const isMine = sq.visualTeam === TEAMS.ALLY || (isPvP && sq.team === myNetTeam);
        const row = document.createElement('div');
        row.className = `rankwar-row ${idx === 0 ? 'first' : ''} ${isMine ? 'mine' : ''}`;
        const label = sq.label || `TEAM ${sq.team}${isMine ? ' (YOU)' : ''}`;
        row.innerHTML = `
          <span class="rw-pos">#${idx + 1}</span>
          <strong>${label}</strong>
          <span class="rw-pts">${sq.points} pt</span>
          <span class="rw-detail">撃破 ${sq.kills}pt${sq.survivalBonus ? ` + 生存 ${sq.survivalBonus}pt` : ''}</span>
        `;
        rankWrap.appendChild(row);
      });
      this.elRoster.appendChild(rankWrap);
    }

    for (const f of fighters) {
      const row = document.createElement('div');
      row.className = `result-row ${f.team !== TEAMS.ALLY ? 'enemy' : ''}`;
      row.innerHTML = `
        <strong>${f.name}</strong>
        <span>${f.alive ? 'SURVIVED' : 'BAIL OUT'}</span>
        <span>撃破: ${f.kills}</span>
        <span>与ダメ: ${Math.round(f.damageDealt)}</span>
      `;
      this.elRoster.appendChild(row);
    }

    this.elScreen.classList.remove('hidden');
  }

  hide() {
    this.elScreen.classList.add('hidden');
  }
}
