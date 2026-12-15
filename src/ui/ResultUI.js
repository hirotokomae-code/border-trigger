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

  show({ victory, elapsedSec, player, fighters, isPvP = false }) {
    this.elBanner.textContent = victory ? 'VICTORY' : 'DEFEAT';
    this.elBanner.classList.toggle('defeat', !victory);
    this.elSubtitle.textContent = victory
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

    this.elRoster.innerHTML = '';
    for (const f of fighters) {
      const row = document.createElement('div');
      row.className = `result-row ${f.team === TEAMS.ENEMY ? 'enemy' : ''}`;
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
