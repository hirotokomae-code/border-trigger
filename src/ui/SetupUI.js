import {
  TOTAL_STAT_POINTS,
  STAT_MIN,
  STAT_MAX,
  STAT_DEFINITIONS,
  STAT_PRESETS,
  DEFAULT_LOADOUT,
  DEFAULT_CPU_LOADOUT,
  RECOMMENDED_BUILDS,
  GAME_MODES,
  WEATHER_MODES,
  AI_DIFFICULTIES,
  CPU_PRESETS,
  computeDerivedStats,
} from '../config/constants.js';
import { TRIGGER_LIST, TRIGGERS, TRIGGER_CATEGORIES, getTriggerDef } from '../config/triggers.js';
import { MAP_LIST, MAPS } from '../config/maps.js';
import { AI_ARCHETYPES } from '../ai/AIController.js';

const PICKER_CATEGORIES = [
  { id: 'all',     label: 'すべて',           match: (t) => t.id !== 'none' },
  { id: 'melee',   label: '⚔ 近接・変形',     match: (t) => t.category === TRIGGER_CATEGORIES.MELEE || t.category === TRIGGER_CATEGORIES.HYBRID || t.id === 'senku' || t.id === 'thruster' },
  { id: 'shooter', label: '🔷 シューター',     match: (t) => t.category === TRIGGER_CATEGORIES.SHOOTER },
  { id: 'sniper',  label: '🎯 スナイパー',     match: (t) => t.category === TRIGGER_CATEGORIES.SNIPER },
  { id: 'defense', label: '🛡 防御・障壁',     match: (t) => t.category === TRIGGER_CATEGORIES.DEFENSE || t.id === 'escudo' || t.id === 'raygust' },
  { id: 'option',  label: '✨ 隠密・機動・罠・鉛弾', match: (t) => t.id === 'bagworm' || t.id === 'chameleon' || t.id === 'grasshopper' || t.id === 'spider' || t.id === 'lead_bullet' },
];

function hexColor(num) {
  return `#${(Number(num) || 0x38d9ff).toString(16).padStart(6, '0')}`;
}

const STORAGE_KEY = 'border_trigger_setup_v1';
const SAVED_BUILDS_KEY = 'border_trigger_saved_builds_v1';
const MAX_SAVED_BUILDS = 8;

function cloneLoadout(lo, fallback = DEFAULT_LOADOUT) {
  const src = lo || fallback;
  return {
    main: [0, 1, 2, 3].map((i) => (src.main && TRIGGERS[src.main[i]] ? src.main[i] : fallback.main[i])),
    sub: [0, 1, 2, 3].map((i) => (src.sub && TRIGGERS[src.sub[i]] ? src.sub[i] : fallback.sub[i])),
  };
}

function cloneConfig(cfg) {
  return {
    stats: { ...cfg.stats },
    loadout: cloneLoadout(cfg.loadout, DEFAULT_LOADOUT),
    modeId: cfg.modeId,
    mapId: cfg.mapId,
    weatherId: cfg.weatherId || 'clear',
    difficultyId: cfg.difficultyId,
    cpuPresetId: cfg.cpuPresetId || 'random',
    cpuLoadout: cloneLoadout(cfg.cpuLoadout, DEFAULT_CPU_LOADOUT),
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
      cpuPresetId: 'random',
      cpuLoadout: cloneLoadout(DEFAULT_CPU_LOADOUT, DEFAULT_CPU_LOADOUT),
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
    this.elCpuPresetSelector = document.getElementById('cpu-preset-selector');
    this.elCpuCustomBox = document.getElementById('cpu-custom-loadout-box');
    this.elCpuCustomTitle = document.getElementById('cpu-custom-title');
    this.elCpuMainSlots = document.getElementById('cpu-main-slots');
    this.elCpuSubSlots = document.getElementById('cpu-sub-slots');
    this.btnCpuCopyPlayer = document.getElementById('btn-cpu-copy-player');
    this.btnCpuRandomLoadout = document.getElementById('btn-cpu-random-loadout');
    this.elFooterSummary = document.getElementById('setup-footer-summary');
    this.btnSortie = document.getElementById('btn-sortie');

    // ビジュアル・トリガー選択ピッカーモーダル
    this.elPickerModal = document.getElementById('trigger-picker-modal');
    this.elPickerTitle = document.getElementById('trigger-picker-title');
    this.elPickerTabs = document.getElementById('trigger-picker-tabs');
    this.elPickerGrid = document.getElementById('trigger-picker-grid');
    this.btnPickerClear = document.getElementById('btn-picker-clear');
    this.btnPickerClose = document.getElementById('btn-picker-close');
    this._pickerTarget = null; // { hand, slotIdx, keyLabel }
    this._pickerCategory = 'all';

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
      if (saved && CPU_PRESETS.some((p) => p.id === saved.cpuPresetId)) {
        this.state.cpuPresetId = saved.cpuPresetId;
      }
      if (saved && saved.cpuLoadout) {
        this.state.cpuLoadout = cloneLoadout(saved.cpuLoadout, DEFAULT_CPU_LOADOUT);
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

  /**
   * トレーニングモード中の即時編成変更をセットアップ画面とlocalStorageにも同期する。
   */
  updateLoadoutOnly(nextLoadout) {
    if (!nextLoadout) return;
    this.state.loadout = cloneLoadout(nextLoadout, DEFAULT_LOADOUT);
    this._renderLoadout();
    this._saveState(true);
  }

  _updateFooterSummary() {
    if (!this.elFooterSummary) return;
    const mode = GAME_MODES.find((m) => m.id === this.state.modeId) || GAME_MODES[0];
    const map = MAPS[this.state.mapId] || MAP_LIST[0];
    const weather = WEATHER_MODES.find((w) => w.id === this.state.weatherId) || WEATHER_MODES[0];
    const diff = AI_DIFFICULTIES.find((d) => d.id === this.state.difficultyId) || AI_DIFFICULTIES[1];
    const cpuP = CPU_PRESETS.find((p) => p.id === this.state.cpuPresetId) || CPU_PRESETS[0];
    this.elFooterSummary.textContent = `${mode.name}  //  ${map.name} (${weather.id.toUpperCase()})  //  CPU: ${diff.name} / ${cpuP.name}`;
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

    this.btnCpuCopyPlayer?.addEventListener('click', () => {
      this._syncLoadoutFromDom();
      this.state.cpuLoadout = cloneLoadout(this.state.loadout, DEFAULT_CPU_LOADOUT);
      this.state.cpuPresetId = 'custom';
      this._renderCpuPresets();
      this._renderCpuCustomLoadout();
      this._saveState();
    });

    this.btnCpuRandomLoadout?.addEventListener('click', () => {
      this.state.cpuLoadout = this._generateRandomCpuLoadout();
      this.state.cpuPresetId = 'custom';
      this._renderCpuPresets();
      this._renderCpuCustomLoadout();
      this._saveState();
    });

    this._initPickerModal();
    this._renderStats();
    this._renderLoadout();
    this._renderRecommendedBuilds();
    this._renderSavedBuilds();
    this._renderModes();
    this._renderMaps();
    this._renderWeathers();
    this._renderDifficulties();
    this._renderCpuPresets();
    this._renderCpuCustomLoadout();
    this._updateFooterSummary();
    this._showTriggerInfo(this.state.loadout.main[0]);
  }

  _generateRandomCpuLoadout() {
    const allIds = TRIGGER_LIST.filter((t) => t.id !== 'none').map((t) => t.id);
    const offenseIds = TRIGGER_LIST.filter(
      (t) =>
        t.category === TRIGGER_CATEGORIES.MELEE ||
        t.category === TRIGGER_CATEGORIES.SHOOTER ||
        t.category === TRIGGER_CATEGORIES.SNIPER ||
        t.category === TRIGGER_CATEGORIES.HYBRID
    ).map((t) => t.id);
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const main = [pick(offenseIds), pick(allIds), pick(allIds), pick(allIds)];
    const sub = [pick(allIds), pick(allIds), pick(allIds), pick(allIds)];
    return { main, sub };
  }

  _initPickerModal() {
    if (!this.elPickerModal) return;
    this.btnPickerClose?.addEventListener('click', () => this._closeTriggerPicker());
    this.btnPickerClear?.addEventListener('click', () => {
      if (this._pickerTarget) {
        this._selectTriggerForTarget('none');
      }
    });
    this.elPickerModal.addEventListener('click', (e) => {
      if (e.target === this.elPickerModal) this._closeTriggerPicker();
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && !this.elPickerModal.classList.contains('hidden')) {
        this._closeTriggerPicker();
      }
    });
  }

  _openTriggerPicker(hand, slotIdx, keyLabel) {
    if (!this.elPickerModal) return;
    const handTitle = hand === 'main' ? 'MAIN（右手）' : 'SUB（左手）';
    this.openCustomTriggerPicker({
      title: `${handTitle} スロット [${keyLabel}] のトリガーを選択`,
      hand,
      currentId: this.state.loadout[hand][slotIdx],
      onSelect: (triggerId) => {
        this.state.loadout[hand][slotIdx] = TRIGGERS[triggerId] ? triggerId : 'none';
        this._renderLoadout();
        this._showTriggerInfo(this.state.loadout[hand][slotIdx]);
        this._saveState();
      },
    });
  }

  /**
   * 外部（CPUカスタム編成・オンラインロビー等）からも共通のビジュアルトリガー選択モーダルを開ける汎用API。
   */
  openCustomTriggerPicker({ title, hand = 'main', currentId = 'none', onSelect }) {
    if (!this.elPickerModal) return;
    this._pickerTarget = { hand, currentId, onSelect };
    if (this.elPickerTitle) {
      this.elPickerTitle.textContent = title || 'トリガーを選択';
    }
    this._renderPickerTabs();
    this._renderPickerGrid();
    this.elPickerModal.classList.remove('hidden');
  }

  _closeTriggerPicker() {
    this.elPickerModal?.classList.add('hidden');
    this._pickerTarget = null;
  }

  _selectTriggerForTarget(triggerId) {
    if (!this._pickerTarget) return;
    const safeId = TRIGGERS[triggerId] ? triggerId : 'none';
    const cb = this._pickerTarget.onSelect;
    this._closeTriggerPicker();
    if (cb) cb(safeId);
  }

  _renderPickerTabs() {
    if (!this.elPickerTabs) return;
    this.elPickerTabs.innerHTML = '';
    for (const cat of PICKER_CATEGORIES) {
      const count = TRIGGER_LIST.filter(cat.match).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `picker-tab-btn ${this._pickerCategory === cat.id ? 'active' : ''}`;
      btn.textContent = `${cat.label} (${count})`;
      btn.addEventListener('click', () => {
        this._pickerCategory = cat.id;
        this._renderPickerTabs();
        this._renderPickerGrid();
      });
      this.elPickerTabs.appendChild(btn);
    }
  }

  _renderPickerGrid() {
    if (!this.elPickerGrid || !this._pickerTarget) return;
    const { hand, currentId } = this._pickerTarget;
    const cat = PICKER_CATEGORIES.find((c) => c.id === this._pickerCategory) || PICKER_CATEGORIES[0];
    const items = TRIGGER_LIST.filter((t) => t.allowedHands.includes(hand) && cat.match(t));

    this.elPickerGrid.innerHTML = '';
    for (const t of items) {
      const card = document.createElement('button');
      card.type = 'button';
      const isEquipped = t.id === currentId;
      const accent = hexColor(t.color);
      card.className = `picker-trigger-card ${isEquipped ? 'equipped' : ''}`;
      card.style.setProperty('--trig-accent', accent);
      card.dataset.triggerId = t.id;

      const tagsHtml = (t.tags || []).slice(0, 3).map((tag) => `<span class="ptc-tag">${tag}</span>`).join('');
      card.innerHTML = `
        <div class="ptc-head">
          <strong class="ptc-name">${t.name}</strong>
          <span class="ptc-role">${isEquipped ? '★ 装備中' : t.roleLabel}</span>
        </div>
        <p class="ptc-desc">${t.description}</p>
        <div class="ptc-tags">${tagsHtml}</div>
      `;
      card.addEventListener('click', () => this._selectTriggerForTarget(t.id));
      this.elPickerGrid.appendChild(card);
    }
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
      const tid = this.state.loadout[hand][i] || 'none';
      const def = getTriggerDef(tid);
      const accent = hexColor(def.color);

      const row = document.createElement('div');
      row.className = 'slot-row';

      const idxEl = document.createElement('span');
      idxEl.className = 'slot-index';
      idxEl.textContent = labels[i];

      const pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = `slot-pick-btn ${tid === 'none' ? 'is-empty' : ''}`;
      pickBtn.dataset.triggerId = tid;
      pickBtn.style.setProperty('--trig-accent', accent);
      pickBtn.innerHTML = `
        <span class="spb-dot"></span>
        <span class="spb-name">${tid === 'none' ? '— 未装備 —' : def.name}</span>
        <span class="spb-role">${tid === 'none' ? '選択' : def.roleLabel}</span>
        <span class="spb-caret">▾</span>
      `;
      pickBtn.addEventListener('click', () => this._openTriggerPicker(hand, i, labels[i]));
      pickBtn.addEventListener('focus', () => this._showTriggerInfo(tid));
      row.addEventListener('mouseenter', () => this._showTriggerInfo(tid));

      row.append(idxEl, pickBtn);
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

  _renderCpuPresets() {
    if (!this.elCpuPresetSelector) return;
    this.elCpuPresetSelector.innerHTML = '';
    for (const preset of CPU_PRESETS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `select-card ${this.state.cpuPresetId === preset.id ? 'selected' : ''}`;
      card.dataset.cpuPreset = preset.id;
      card.innerHTML = `
        <div class="select-card-title">${preset.name}</div>
        <div class="select-card-sub">${preset.desc}</div>
      `;
      card.addEventListener('click', () => {
        this.state.cpuPresetId = preset.id;
        // 戦型プリセット選択時はその基本装備をカスタム枠にもプレビュー反映（後から1枠だけ変えやすい）
        if (AI_ARCHETYPES[preset.id]?.loadout) {
          this.state.cpuLoadout = cloneLoadout(AI_ARCHETYPES[preset.id].loadout, DEFAULT_CPU_LOADOUT);
        }
        this._renderCpuPresets();
        this._renderCpuCustomLoadout();
        this._saveState();
      });
      this.elCpuPresetSelector.appendChild(card);
    }
  }

  _renderCpuCustomLoadout() {
    if (!this.elCpuMainSlots || !this.elCpuSubSlots) return;
    const isCustom = this.state.cpuPresetId === 'custom';
    const presetDef = CPU_PRESETS.find((p) => p.id === this.state.cpuPresetId) || CPU_PRESETS[0];
    this.elCpuCustomBox?.classList.toggle('is-custom-active', isCustom);

    // プリセット選択時はその戦型の装備を参考表示、枠をクリックすると即カスタム編成へ移行して全19種から変更可能
    const displayLoadout =
      !isCustom && AI_ARCHETYPES[this.state.cpuPresetId]?.loadout
        ? AI_ARCHETYPES[this.state.cpuPresetId].loadout
        : this.state.cpuLoadout;

    if (this.elCpuCustomTitle) {
      this.elCpuCustomTitle.textContent = isCustom
        ? 'CPUカスタム編成【有効】（全19種・枠クリックで変更）'
        : this.state.cpuPresetId === 'random'
          ? 'CPUトリガー個別選択（枠クリックでカスタム編成へ切替）'
          : `CPU装備プレビュー：${presetDef.name}（枠クリックで個別変更）`;
    }

    const renderSlots = (hand, container, labels) => {
      container.innerHTML = '';
      for (let i = 0; i < 4; i++) {
        const tid = (displayLoadout[hand] && displayLoadout[hand][i]) || 'none';
        const def = getTriggerDef(tid);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cpu-slot-btn ${tid === 'none' ? 'is-empty' : ''}`;
        btn.dataset.cpuHand = hand;
        btn.dataset.cpuSlot = String(i);
        btn.dataset.triggerId = tid;
        btn.style.setProperty('--trig-accent', hexColor(def.color));
        btn.innerHTML = `
          <span class="csb-key">${labels[i]}</span>
          <span class="csb-name">${tid === 'none' ? '未装備' : def.name}</span>
          <span class="csb-caret">▾</span>
        `;
        btn.addEventListener('mouseenter', () => this._showTriggerInfo(tid));
        btn.addEventListener('click', () => {
          const handTitle = hand === 'main' ? 'CPU MAIN（右手）' : 'CPU SUB（左手）';
          this.openCustomTriggerPicker({
            title: `${handTitle} スロット [${labels[i]}] のトリガーを選択（全19種）`,
            hand,
            currentId: tid,
            onSelect: (chosenId) => {
              if (!isCustom && AI_ARCHETYPES[this.state.cpuPresetId]?.loadout) {
                this.state.cpuLoadout = cloneLoadout(AI_ARCHETYPES[this.state.cpuPresetId].loadout, DEFAULT_CPU_LOADOUT);
              }
              this.state.cpuLoadout[hand][i] = chosenId;
              this.state.cpuPresetId = 'custom';
              this._renderCpuPresets();
              this._renderCpuCustomLoadout();
              this._showTriggerInfo(chosenId);
              this._saveState();
            },
          });
        });
        container.appendChild(btn);
      }
    };

    renderSlots('main', this.elCpuMainSlots, ['1', '2', '3', '4']);
    renderSlots('sub', this.elCpuSubSlots, ['Z', 'X', 'C', 'V']);
  }

  _syncLoadoutFromDom() {
    const mainEls = this.elMainSlots.querySelectorAll('[data-trigger-id]');
    const subEls = this.elSubSlots.querySelectorAll('[data-trigger-id]');
    if (mainEls.length === 4) {
      this.state.loadout.main = Array.from(mainEls, (el) => el.dataset.triggerId || 'none');
    }
    if (subEls.length === 4) {
      this.state.loadout.sub = Array.from(subEls, (el) => el.dataset.triggerId || 'none');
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
    this._renderCpuPresets();
    this._renderCpuCustomLoadout();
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
