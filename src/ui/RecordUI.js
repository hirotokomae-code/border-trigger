import { BORDER_RANKS } from '../core/PlayerStatsManager.js';

/**
 * ボーダー戦績・ランク昇格・トリガー別戦型データモーダル＆ヘッダーランクバッジUI。
 */
export class RecordUI {
  constructor(statsManager) {
    this.stats = statsManager;
    this.activeTab = 'overview'; // 'overview' | 'triggers' | 'history'

    this.btnOpen = document.getElementById('btn-open-record');
    this.elHeaderRankLabel = document.getElementById('header-rank-label');
    this.elModal = document.getElementById('record-modal');
    this.btnClose = document.getElementById('btn-close-record');
    this.elTabs = document.getElementById('record-tabs');
    this.elBody = document.getElementById('record-body');
    this.btnReset = document.getElementById('btn-reset-record');

    this._init();
  }

  _init() {
    this.btnOpen?.addEventListener('click', () => this.open());
    this.btnClose?.addEventListener('click', () => this.close());
    this.elModal?.addEventListener('click', (e) => {
      if (e.target === this.elModal) this.close();
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.elModal && !this.elModal.classList.contains('hidden')) {
        this.close();
      }
    });

    this.elTabs?.querySelectorAll('[data-record-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.recordTab || 'overview';
        this.elTabs.querySelectorAll('[data-record-tab]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        this._renderBody();
      });
    });

    this.btnReset?.addEventListener('click', () => {
      if (!window.confirm('記録されているランク・戦績・トリガー別データをすべて初期化しますか？')) return;
      this.stats.resetAll();
      this.refreshHeaderBadge();
      this._renderBody();
    });

    this.refreshHeaderBadge();
  }

  refreshHeaderBadge() {
    const info = this.stats.getRankInfo();
    if (this.elHeaderRankLabel) {
      this.elHeaderRankLabel.textContent = `${info.current.name} · ${info.pts}pt`;
      this.elHeaderRankLabel.style.color = info.current.color;
    }
    if (this.btnOpen) {
      this.btnOpen.style.borderColor = `${info.current.color}88`;
    }
  }

  open() {
    if (!this.elModal) return;
    this.refreshHeaderBadge();
    this._renderBody();
    this.elModal.classList.remove('hidden');
  }

  close() {
    this.elModal?.classList.add('hidden');
  }

  _renderBody() {
    if (!this.elBody) return;
    if (this.activeTab === 'triggers') {
      this._renderTriggersTab();
    } else if (this.activeTab === 'history') {
      this._renderHistoryTab();
    } else {
      this._renderOverviewTab();
    }
  }

  _renderOverviewTab() {
    const d = this.stats.getData();
    const info = this.stats.getRankInfo();
    const winRate = d.totalMatches > 0 ? Math.round((d.wins / d.totalMatches) * 100) : 0;
    const avgDmg = d.totalMatches > 0 ? Math.round(d.totalDamage / d.totalMatches) : 0;
    const pct = Math.round(info.progress * 100);

    const ladderHtml = BORDER_RANKS.map((r, i) => {
      const reached = info.idx >= i;
      const isCur = info.idx === i;
      return `<div class="rank-step ${reached ? 'reached' : ''} ${isCur ? 'current' : ''}" style="--rk-col:${r.color}">
        <span class="rk-name">${r.name}</span>
        <span class="rk-pt">${r.minPts}pt</span>
      </div>`;
    }).join('');

    const modeCard = (title, m, extra = '') => {
      const wr = m.matches > 0 ? Math.round((m.wins / m.matches) * 100) : 0;
      return `<div class="record-mode-card">
        <div class="rmc-title">${title}</div>
        <div class="rmc-val">${m.wins}勝 / ${m.matches}戦 <span>(${wr}%)</span></div>
        ${extra ? `<div class="rmc-extra">${extra}</div>` : ''}
      </div>`;
    };

    this.elBody.innerHTML = `
      <div class="record-rank-hero" style="--rk-col:${info.current.color}">
        <div class="rrh-top">
          <div>
            <div class="rrh-tag">BORDER AGENT RANK</div>
            <div class="rrh-rank">${info.current.name}</div>
          </div>
          <div class="rrh-pts">
            <strong>${info.pts}</strong><span>RP</span>
            <small>${info.next ? `次の「${info.next.name}」まで あと ${info.remaining} pt` : '最高階級 S級 到達！'}</small>
          </div>
        </div>
        <div class="rrh-bar-bg">
          <div class="rrh-bar-fg" style="width:${pct}%"></div>
        </div>
        <div class="rank-ladder">${ladderHtml}</div>
      </div>

      <div class="record-kpi-grid">
        <div class="record-kpi"><span>通算戦績</span><strong>${d.wins}勝 ${d.losses}敗</strong><small>全 ${d.totalMatches} 戦</small></div>
        <div class="record-kpi"><span>通算勝率</span><strong>${winRate}%</strong><small>現在 ${d.winStreak} 連勝 / 最高 ${d.bestWinStreak} 連勝</small></div>
        <div class="record-kpi"><span>累計撃破数</span><strong>${d.totalKills}</strong><small>ベイルアウト撃破</small></div>
        <div class="record-kpi"><span>平均与ダメージ</span><strong>${avgDmg}</strong><small>累計 ${d.totalDamage.toLocaleString()} DMG</small></div>
      </div>

      <div class="record-section-title">モード別戦績・B級ランク戦累計ポイント</div>
      <div class="record-modes-grid">
        ${modeCard('ソロ CPU戦 (1v1 / 3v3)', d.modes.cpu)}
        ${modeCard('B級ランク戦 (3〜4部隊)', d.modes.rankWar, `累計部隊ポイント: ${d.rankWarTotalPoints || 0} pt`)}
        ${modeCard('オンライン PvP', d.modes.pvp)}
      </div>
    `;
  }

  _renderTriggersTab() {
    const list = this.stats.getTriggerBreakdown();
    if (list.length === 0) {
      this.elBody.innerHTML = `
        <div class="record-empty">
          まだトリガー別戦型データがありません。<br>
          CPU戦・B級ランク戦・オンラインPvPで1試合プレイすると、使用した全トリガーの勝率と戦績が自動記録されます！
        </div>
      `;
      return;
    }

    const rowsHtml = list
      .map(
        (t) => `
        <div class="record-trig-row" style="--trig-accent:${t.color}">
          <div class="rtr-name">
            <span class="rtr-dot"></span>
            <strong>${t.name}</strong>
            <small>${t.roleLabel}</small>
          </div>
          <div class="rtr-stats">
            <span>${t.matches}戦</span>
            <span>${t.wins}勝${t.losses}敗</span>
            <strong class="rtr-wr">${t.winRate}%</strong>
            <span class="rtr-dmg">平均 ${t.avgDamage} DMG</span>
          </div>
          <div class="rtr-bar-bg">
            <div class="rtr-bar-fg" style="width:${t.winRate}%"></div>
          </div>
        </div>
      `
      )
      .join('');

    this.elBody.innerHTML = `
      <div class="record-section-title">使用トリガー別 勝率・戦型データ（全${list.length}種記録済み・使用回数順）</div>
      <div class="record-trig-list">${rowsHtml}</div>
    `;
  }

  _renderHistoryTab() {
    const hist = this.stats.getData().history || [];
    if (hist.length === 0) {
      this.elBody.innerHTML = `
        <div class="record-empty">
          まだ戦闘履歴がありません。<br>
          対戦を終了すると直近12試合の結果・撃破数・獲得RP・使用トリガーが自動で記録されます。
        </div>
      `;
      return;
    }

    const itemsHtml = hist
      .map((h) => {
        const trigText = h.triggers && h.triggers.length ? h.triggers.join(' / ') : '—';
        return `
          <div class="record-hist-row ${h.victory ? 'win' : 'lose'}">
            <span class="rhr-badge">${h.victory ? 'WIN' : 'LOSE'}</span>
            <div class="rhr-main">
              <div class="rhr-title">${h.modeLabel} <span>// ${h.mapName}</span></div>
              <div class="rhr-sub">${h.date} · 主装備: ${trigText}</div>
            </div>
            <div class="rhr-nums">
              <span>撃破 ${h.kills} · ${h.damage} DMG</span>
              <strong class="rhr-rp">+${h.earnedPts} RP${h.isRankWar ? ` (部隊${h.rankWarPts}pt)` : ''}</strong>
            </div>
          </div>
        `;
      })
      .join('');

    this.elBody.innerHTML = `
      <div class="record-section-title">直近の戦闘履歴（最新${hist.length}戦）</div>
      <div class="record-hist-list">${itemsHtml}</div>
    `;
  }
}
