import {
  TOTAL_STAT_POINTS,
  STAT_MIN,
  STAT_MAX,
  STAT_DEFINITIONS,
  STAT_PRESETS,
  DEFAULT_LOADOUT,
  RECOMMENDED_BUILDS,
  GAME_MODES,
  WEATHER_MODES,
  AI_DIFFICULTIES,
  computeDerivedStats,
} from '../config/constants.js';
import { TRIGGER_LIST, TRIGGERS, getTriggerDef } from '../config/triggers.js';
import { MAP_LIST, MAPS } from '../config/maps.js';

const STORAGE_KEY = 'border_trigger_setup_v1';
const SAVED_BUILDS_KEY = 'border_trigger_saved_builds_v1';
const MAX_SAVED_BUILDS = 8;

function cloneConfig(cfg) {
  return {
    stats: { ...cfg.stats },
    loadout: {
      main: [...cfg.loadout.main],
      sub: [...cfg.loadout.sub],
    },
    modeId: cfg.modeId,
    mapId: cfg.mapId,
    weatherId: cfg.weatherId || 'clear',
    difficultyId: cfg.difficultyId,
  };
}

/**
 * 出撃前セットアップ画面（20ptステータス配分 / Main4+Sub4トリガー編成 / マップ・モード選択）。
 */
export class SetupUI {
  constructor(onSortie, onConfigChange = null) {
    this.onSortie = onSortie;
    this.onConfigChange = onConfigChange;

    this.state = {
      stats: { ...STAT_PRESETS.balanced },
      loadout: {
        main: [...DEFAULT_LOADOUT.main],
        sub: [...DEFAULT_LOADOUT.sub],
      },
      modeId: '1v1',
      mapId: 'cyber_arena',
      weatherId: 'clear',
      difficultyId: 'normal',
    };
    this._loadSavedState();

    this.elScreen = document.getElementById('setup-screen');
    this.elPointsLeft = document.getElementById('stat-points-left');
    this.elPointsTotal = document.getElementById('stat-points-total');
    this.elStatSliders = document.getElementById('stat-sliders');
    this.elDerived = document.getElementById('derived-stats');
    this.elMainSlots = document.getElementById('main-slots');
    this.elSubSlots = document.getElementById('sub-slots');
    this.elRecommended = document.getElementById('recommended-builds');
    this.elBuildNameInput = document.getElementById('build-name-input');
    this.btnSaveBuild = document.getElementById('btn-save-build');
    this.elSavedBuildsList = document.getElementById('saved-builds-list');
    this.elSavedBuildsCount = document.getElementById('saved-builds-count');
    this.elInfoBox = document.getElementById('trigger-info-box');
    this.elModeSelector = document.getElementById('mode-selector');
    this.elMapSelector = document.getElementById('map-selector');
    this.elWeatherSelector = document.getElementById('weather-selector');
    this.elDifficultySelector = document.getElementById('difficulty-selector');
    this.elFooterSummary = document.getElementById('setup-footer-summary');
    this.btnSortie = document.getElementById('btn-sortie');

    this.savedBuilds = this._loadSavedBuilds();
    this._init();
  }

  _loadSavedBuilds() {
    try {
      const raw = localStorage.getItem(SAVED_BUILDS_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr
        .filter((b) => b && typeof b.name === 'string' && b.loadout && b.stats)
        .slice(0, MAX_SAVED_BUILDS);
    } catch {
      return [];
    }
  }

  _persistSavedBuilds() {
    try {
      localStorage.setItem(SAVED_BUILDS_KEY, JSON.stringify(this.savedBuilds));
    } catch {
      // Ignore storage errors
    }
  }

  _loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && saved.stats) {
        const keys = ['trion', 'attack', 'mobility', 'technique'];
        const vals = keys.map((k) => Number(saved.stats[k]));
        const validStats =
          vals.every((v) => Number.isInteger(v) && v >= STAT_MIN && v <= STAT_MAX) &&
          vals.reduce((a, b) => a + b, 0) <= TOTAL_STAT_POINTS;
        if (validStats) {
          this.state.stats = {
            trion: vals[0],
            attack: vals[1],
            mobility: vals[2],
            technique: vals[3],
          };
        }
      }
      if (saved && saved.loadout) {
        for (const hand of ['main', 'sub']) {
          if (Array.isArray(saved.loadout[hand]) && saved.loadout[hand].length === 4) {
            this.state.loadout[hand] = saved.loadout[hand].map((id, i) =>
              TRIGGERS[id] ? id : DEFAULT_LOADOUT[hand][i]
            );
          }
        }
      }
      if (saved && GAME_MODES.some((m) => m.id === saved.modeId)) {
        this.state.modeId = saved.modeId;
      }
      if (saved && MAPS[saved.mapId]) {
        this.state.mapId = saved.mapId;
      }
      if (saved && WEATHER_MODES.some((w) => w.id === saved.weatherId)) {
        this.state.weatherId = saved.weatherId;
      }
      if (saved && AI_DIFFICULTIES.some((d) => d.id === saved.difficultyId)) {
        this.state.difficultyId = saved.difficultyId;
      }
    } catch {
      // Ignore storage errors
    }
  }

  _saveState(silent = false) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage errors
    }
    this._updateFooterSummary();
    if (!silent && this.onConfigChange) {
      this.onConfigChange(cloneConfig(this.state));
    }
  }

  /**
   * 外部UI（オンラインロビー等）からおすすめ編成を即時適用する。
   */
  applyBuildPreset(build) {
    if (!build) return;
    this._applyBuild(build);
  }

  _updateFooterSummary() {
    if (!this.elFooterSummary) return;
    const mode = GAME_MODES.find((m) => m.id === this.state.modeId) || GAME_MODES[0];
    const map = MAPS[this.state.mapId] || MAP_LIST[0];
    const weather = WEATHER_MODES.find((w) => w.id === this.state.weatherId) || WEATHER_MODES[0];
    const diff = AI_DIFFICULTIES.find((d) => d.id === this.state.difficultyId) || AI_DIFFICULTIES[1];
    this.elFooterSummary.textContent = `${mode.name}  //  ${map.name} (${weather.id.toUpperCase()})  //  AI: ${diff.name}`;
  }

  _init() {
    this.elPointsTotal.textContent = String(TOTAL_STAT_POINTS);

    // プリセットボタン
    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.preset;
        if (STAT_PRESETS[key]) {
          this.state.stats = { ...STAT_PRESETS[key] };
          this._renderStats();
          this._saveState();
        }
      });
    });

    this.btnSortie.addEventListener('click', () => {
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      if (this.onSortie) {
        this.onSortie(this.getConfig());
      }
    });

    if (this.btnSaveBuild) {
      this.btnSaveBuild.addEventListener('click', () => this._saveCurrentBuild());
    }
    if (this.elBuildNameInput) {
      this.elBuildNameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this._saveCurrentBuild();
        }
      });
    }

    this._renderStats();
    this._renderLoadout();
    this._renderRecommendedBuilds();
    this._renderSavedBuilds();
    this._renderModes();
    this._renderMaps();
    this._renderWeathers();
    this._renderDifficulties();
    this._updateFooterSummary();
    this._showTriggerInfo(this.state.loadout.main[0]);
  }

  getPointsUsed() {
    return Object.values(this.state.stats).reduce((sum, v) => sum + v, 0);
  }

  getPointsRemaining() {
    return TOTAL_STAT_POINTS - this.getPointsUsed();
  }

  _adjustStat(key, delta) {
    const curr = this.state.stats[key];
    const next = curr + delta;
    if (next < STAT_MIN || next > STAT_MAX) return;
    if (delta > 0 && this.getPointsRemaining() < delta) return;
    this.state.stats[key] = next;
    this._renderStats();
    this._saveState();
  }

  _renderStats() {
    const remaining = this.getPointsRemaining();
    this.elPointsLeft.textContent = String(remaining);
    this.elPointsLeft.style.color = remaining > 0 ? '#ffb84d' : '#34f5a8';

    this.elStatSliders.innerHTML = '';
    for (const def of STAT_DEFINITIONS) {
      const val = this.state.stats[def.key];
      const row = document.createElement('div');
      row.className = 'stat-row';

      row.innerHTML = `
        <div class="stat-row-top">
          <div>
            <span class="stat-name">${def.label}</span>
            <span class="stat-en">${def.en}</span>
          </div>
          <div class="stat-controls">
            <button type="button" class="stat-btn" data-act="dec">-</button>
            <span class="stat-value">${val}</span>
            <button type="button" class="stat-btn" data-act="inc">+</button>
          </div>
        </div>
        <div class="stat-bar-bg">
          <div class="stat-bar-fg" style="width:${(val / STAT_MAX) * 100}%"></div>
        </div>
        <div class="stat-desc">${def.desc}</div>
      `;

      const btnDec = row.querySelector('[data-act="dec"]');
      const btnInc = row.querySelector('[data-act="inc"]');
      btnDec.disabled = val <= STAT_MIN;
      btnInc.disabled = val >= STAT_MAX || remaining <= 0;

      btnDec.addEventListener('click', () => this._adjustStat(def.key, -1));
      btnInc.addEventListener('click', () => this._adjustStat(def.key, 1));

      this.elStatSliders.appendChild(row);
    }

    const d = computeDerivedStats(this.state.stats);
    this.elDerived.innerHTML = `
      <div class="derived-item"><span>最大トリオン(HP)</span><strong>${d.maxTrion}</strong></div>
      <div class="derived-item"><span>シールド耐久</span><strong>${d.shieldMaxHp}</strong></div>
      <div class="derived-item"><span>攻撃倍率</span><strong>x${d.attackMult.toFixed(2)}</strong></div>
      <div class="derived-item"><span>移動速度</span><strong>${d.moveSpeed.toFixed(1)} m/s</strong></div>
      <div class="derived-item"><span>ステップCD</span><strong>${d.stepCooldown.toFixed(2)}s</strong></div>
      <div class="derived-item"><span>切替硬直</span><strong>${d.switchDelay.toFixed(2)}s</strong></div>
    `;
  }

  _renderLoadout() {
    this._renderHandSlots('main', this.elMainSlots, ['1', '2', '3', '4']);
    this._renderHandSlots('sub', this.elSubSlots, ['Z', 'X', 'C', 'V']);
  }

  _renderHandSlots(hand, container, labels) {
    container.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const row = document.createElement('div');
      row.className = 'slot-row';

      const idxEl = document.createElement('span');
      idxEl.className = 'slot-index';
      idxEl.textContent = labels[i];

      const select = document.createElement('select');
      select.className = 'slot-select';

      for (const t of TRIGGER_LIST) {
        if (!t.allowedHands.includes(hand)) continue;
        const opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = t.id === 'none' ? '— 未装備 —' : `${t.name} [${t.roleLabel}]`;
        if (this.state.loadout[hand][i] === t.id) opt.selected = true;
        select.appendChild(opt);
      }

      const onSelectUpdate = () => {
        this.state.loadout[hand][i] = select.value;
        this._showTriggerInfo(select.value);
        this._saveState();
      };
      select.addEventListener('change', () => {
        onSelectUpdate();
        select.blur();
      });
      select.addEventListener('input', onSelectUpdate);
      select.addEventListener('focus', () => this._showTriggerInfo(select.value));
      row.addEventListener('mouseenter', () => this._showTriggerInfo(select.value));

      row.append(idxEl, select);
      container.appendChild(row);
    }
  }

  _renderRecommendedBuilds() {
    if (!this.elRecommended) return;
    this.elRecommended.innerHTML = '';
    for (const build of RECOMMENDED_BUILDS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `build-chip tone-${build.color}`;
      btn.innerHTML = `
        <span class="build-chip-name">${build.name}</span>
        <span class="build-chip-badge">${build.badge}</span>
      `;
      btn.addEventListener('mouseenter', () => this._showBuildInfo(build));
      btn.addEventListener('click', () => {
        this._applyBuild(build);
        this._showBuildInfo(build, '適用しました！');
      });
      this.elRecommended.appendChild(btn);
    }
  }

  _applyBuild(build) {
    if (build.stats) {
      this.state.stats = { ...build.stats };
    }
    if (build.loadout) {
      this.state.loadout = {
        main: build.loadout.main.map((id) => (TRIGGERS[id] ? id : 'none')),
        sub: build.loadout.sub.map((id) => (TRIGGERS[id] ? id : 'none')),
      };
    }
    this._renderStats();
    this._renderLoadout();
    this._saveState();
  }

  _showBuildInfo(build, statusText = '') {
    const mainNames = build.loadout.main.filter((id) => id !== 'none').map((id) => getTriggerDef(id).shortName).join(' / ');
    const subNames = build.loadout.sub.filter((id) => id !== 'none').map((id) => getTriggerDef(id).shortName).join(' / ');
    const st = build.stats;
    this.elInfoBox.innerHTML = `
      <div class="info-title">
        <span>${build.name} ${statusText ? `— ${statusText}` : ''}</span>
        <span>${build.badge || 'SAVED BUILD'}</span>
      </div>
      <p class="info-desc">${build.desc || `MAIN: ${mainNames || 'なし'} ／ SUB: ${subNames || 'なし'}`}</p>
      <div class="info-tags">
        <span class="info-tag">トリオン ${st.trion}</span>
        <span class="info-tag">攻撃 ${st.attack}</span>
        <span class="info-tag">機動 ${st.mobility}</span>
        <span class="info-tag">技術 ${st.technique}</span>
      </div>
    `;
  }

  _saveCurrentBuild() {
    this._syncLoadoutFromDom();
    const rawName = (this.elBuildNameInput?.value || '').trim();
    const name = rawName || `マイ編成 #${this.savedBuilds.length + 1}`;

    const entry = {
      id: `custom_${Date.now()}`,
      name,
      badge: 'マイ編成',
      stats: { ...this.state.stats },
      loadout: {
        main: [...this.state.loadout.main],
        sub: [...this.state.loadout.sub],
      },
    };

    // 同名の保存枠があれば上書き、なければ追加（最大8件）
    const existingIdx = this.savedBuilds.findIndex((b) => b.name === name);
    if (existingIdx >= 0) {
      this.savedBuilds[existingIdx] = entry;
    } else {
      if (this.savedBuilds.length >= MAX_SAVED_BUILDS) {
        this.savedBuilds.pop();
      }
      this.savedBuilds.unshift(entry);
    }

    if (this.elBuildNameInput) this.elBuildNameInput.value = '';
    this._persistSavedBuilds();
    this._renderSavedBuilds();
    this._showBuildInfo(entry, '保存しました！');
  }

  _deleteSavedBuild(idx) {
    this.savedBuilds.splice(idx, 1);
    this._persistSavedBuilds();
    this._renderSavedBuilds();
  }

  _renderSavedBuilds() {
    if (!this.elSavedBuildsList) return;
    if (this.elSavedBuildsCount) {
      this.elSavedBuildsCount.textContent = `${this.savedBuilds.length} / ${MAX_SAVED_BUILDS}`;
    }

    this.elSavedBuildsList.innerHTML = '';
    if (this.savedBuilds.length === 0) {
      this.elSavedBuildsList.innerHTML =
        '<span class="saved-empty">保存済みマイ編成はまだありません（名前を入れて「保存」で登録）</span>';
      return;
    }

    this.savedBuilds.forEach((build, idx) => {
      const chip = document.createElement('div');
      chip.className = 'saved-chip';

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'saved-chip-load';
      loadBtn.textContent = build.name;
      loadBtn.addEventListener('mouseenter', () => this._showBuildInfo(build));
      loadBtn.addEventListener('click', () => {
        this._applyBuild(build);
        this._showBuildInfo(build, '呼び出しました！');
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'saved-chip-del';
      delBtn.title = 'この編成を削除';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => this._deleteSavedBuild(idx));

      chip.append(loadBtn, delBtn);
      this.elSavedBuildsList.appendChild(chip);
    });
  }

  _showTriggerInfo(triggerId) {
    const def = getTriggerDef(triggerId);
    const tagsHtml = (def.tags || []).map((t) => `<span class="info-tag">${t}</span>`).join('');
    this.elInfoBox.innerHTML = `
      <div class="info-title">
        <span>${def.name}</span>
        <span>${def.roleLabel}</span>
      </div>
      <p class="info-desc">${def.description}</p>
      <div class="info-tags">${tagsHtml}</div>
    `;
  }

  _renderModes() {
    this.elModeSelector.innerHTML = '';
    for (const mode of GAME_MODES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `select-card ${this.state.modeId === mode.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="select-card-title">${mode.name}</div>
        <div class="select-card-sub">${mode.desc}</div>
      `;
      card.addEventListener('click', () => {
        this.state.modeId = mode.id;
        this._renderModes();
        this._saveState();
      });
      this.elModeSelector.appendChild(card);
    }
  }

  _renderMaps() {
    this.elMapSelector.innerHTML = '';
    for (const map of MAP_LIST) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `select-card ${this.state.mapId === map.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="select-card-title">${map.name}</div>
        <div class="select-card-sub">${map.desc}</div>
      `;
      card.addEventListener('click', () => {
        this.state.mapId = map.id;
        this._renderMaps();
        this._saveState();
      });
      this.elMapSelector.appendChild(card);
    }
  }

  _renderWeathers() {
    if (!this.elWeatherSelector) return;
    this.elWeatherSelector.innerHTML = '';
    for (const w of WEATHER_MODES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `select-card ${this.state.weatherId === w.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="select-card-title">${w.name.split(' ')[0]}</div>
        <div class="select-card-sub">${w.desc}</div>
      `;
      card.addEventListener('click', () => {
        this.state.weatherId = w.id;
        this._renderWeathers();
        this._saveState();
      });
      this.elWeatherSelector.appendChild(card);
    }
  }

  _renderDifficulties() {
    if (!this.elDifficultySelector) return;
    this.elDifficultySelector.innerHTML = '';
    for (const diff of AI_DIFFICULTIES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `select-card ${this.state.difficultyId === diff.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="select-card-title">${diff.name}</div>
        <div class="select-card-sub">${diff.desc}</div>
      `;
      card.addEventListener('click', () => {
        this.state.difficultyId = diff.id;
        this._renderDifficulties();
        this._saveState();
      });
      this.elDifficultySelector.appendChild(card);
    }
  }

  _syncLoadoutFromDom() {
    const mainSelects = this.elMainSlots.querySelectorAll('select');
    const subSelects = this.elSubSlots.querySelectorAll('select');
    if (mainSelects.length === 4) {
      this.state.loadout.main = Array.from(mainSelects, (s) => s.value);
    }
    if (subSelects.length === 4) {
      this.state.loadout.sub = Array.from(subSelects, (s) => s.value);
    }
  }

  /**
   * 再戦や編成復帰時に指定コンフィグとDOMを完全に一致させる。
   */
  applyConfig(config) {
    if (!config) return;
    this.state = cloneConfig(config);
    this._renderStats();
    this._renderLoadout();
    this._renderModes();
    this._renderMaps();
    this._renderWeathers();
    this._renderDifficulties();
    this._saveState(true);
  }

  getConfig() {
    this._syncLoadoutFromDom();
    this._saveState(true);
    return cloneConfig(this.state);
  }

  show() {
    this.elScreen.classList.remove('hidden');
  }

  hide() {
    this.elScreen.classList.add('hidden');
  }
}
