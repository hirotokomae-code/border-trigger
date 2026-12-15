import { MAP_LIST } from '../config/maps.js';
import { RECOMMENDED_BUILDS, WEATHER_MODES, computeDerivedStats } from '../config/constants.js';
import { getTriggerDef } from '../config/triggers.js';

const CALLSIGN_KEY = 'border_trigger_callsign_v1';

/**
 * オンラインPvP（合言葉ルーム・クイックマッチ・待機ロビー・ルーム内編成変更・Ping表示）を統括するUI。
 */
export class LobbyUI {
  constructor(net, events, getSetupConfig, applyBuildPreset = null) {
    this.net = net;
    this.events = events;
    this.getSetupConfig = getSetupConfig;
    this.applyBuildPreset = applyBuildPreset;

    this.playTab = 'cpu'; // 'cpu' | 'pvp'
    this.pvpFormat = '1v1'; // '1v1' | '2v2' | '3v3'
    this.room = null;
    this.editingInLobby = false;

    // 接続状態インジケータ
    this.elHeaderNetStatus = document.getElementById('net-status-pill');
    this.elHudNetStatus = document.getElementById('hud-ping-pill');

    // Setup画面内タブ切替
    this.tabBtns = document.querySelectorAll('#play-mode-tabs .play-tab-btn');
    this.elCpuPanel = document.getElementById('cpu-settings-panel');
    this.elPvpPanel = document.getElementById('pvp-settings-panel');
    this.elFooterSortie = document.getElementById('btn-sortie');

    // PvP入力要素
    this.elCallsign = document.getElementById('pvp-callsign-input');
    this.pvpFormatBtns = document.querySelectorAll('#pvp-format-selector .pvp-fmt-btn');
    this.btnQuickMatch = document.getElementById('btn-pvp-quick');
    this.btnCreateRoom = document.getElementById('btn-pvp-create');
    this.elJoinRoomInput = document.getElementById('pvp-join-room-input');
    this.btnJoinRoom = document.getElementById('btn-pvp-join');
    this.elPvpError = document.getElementById('pvp-inline-error');

    // ロビーモーダル
    this.elLobbyModal = document.getElementById('pvp-lobby-modal');
    this.elLobbyCode = document.getElementById('lobby-room-code');
    this.btnCopyCode = document.getElementById('btn-copy-room-code');
    this.elLobbyFormat = document.getElementById('lobby-format-badge');
    this.elLobbyMapSelect = document.getElementById('lobby-map-select');
    this.elLobbyWeatherSelect = document.getElementById('lobby-weather-select');
    this.elLobbyTeamsGrid = document.getElementById('lobby-teams-grid');
    this.elLobbyNotice = document.getElementById('lobby-notice');
    this.btnToggleReady = document.getElementById('btn-lobby-ready');
    this.btnStartMatch = document.getElementById('btn-lobby-start');
    this.btnLeaveRoom = document.getElementById('btn-lobby-leave');

    // ロビー内編成プレビュー＆詳細編集切替
    this.elLobbyLoadoutSummary = document.getElementById('lobby-loadout-summary');
    this.elLobbyQuickBuilds = document.getElementById('lobby-quick-builds');
    this.btnLobbyEditLoadout = document.getElementById('btn-lobby-edit-loadout');
    this.elLobbyEditingBar = document.getElementById('lobby-editing-bar');
    this.elLobbyEditingRoomText = document.getElementById('lobby-editing-room-text');
    this.btnReturnToLobbyFromEdit = document.getElementById('btn-return-lobby-from-edit');

    // クイックマッチ待機モーダル
    this.elQuickModal = document.getElementById('pvp-quick-modal');
    this.elQuickFormat = document.getElementById('quick-format-label');
    this.elQuickStatus = document.getElementById('quick-status-text');
    this.elQuickTimer = document.getElementById('quick-wait-timer');
    this.btnQuickForceAi = document.getElementById('btn-quick-force-ai');
    this.btnQuickCancel = document.getElementById('btn-quick-cancel');

    this._init();
  }

  _init() {
    // 保存済みプレイヤー名復元
    if (this.elCallsign) {
      try {
        const saved = localStorage.getItem(CALLSIGN_KEY);
        if (saved) this.elCallsign.value = saved;
      } catch {
        // Ignore
      }
      this.elCallsign.addEventListener('input', () => {
        try {
          localStorage.setItem(CALLSIGN_KEY, this.elCallsign.value.trim().slice(0, 16));
        } catch {
          // Ignore
        }
        if (this.room && this.room.state === 'lobby') {
          this.syncProfileIfInLobby();
        }
      });
    }

    // ロビー内ワンクリックおすすめ編成ボタン生成
    if (this.elLobbyQuickBuilds) {
      this.elLobbyQuickBuilds.innerHTML = '';
      for (const build of RECOMMENDED_BUILDS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `lobby-build-chip tone-${build.color}`;
        btn.textContent = build.name;
        btn.title = `${build.name}：${build.desc}`;
        btn.addEventListener('click', () => {
          if (this.applyBuildPreset) {
            this.applyBuildPreset(build);
          }
          this._renderOwnLoadoutPreview();
          this._setLobbyNotice(`「${build.name}」に変更しました（ルームへ即時反映済み）`, false);
        });
        this.elLobbyQuickBuilds.appendChild(btn);
      }
    }

    // ロビーから編成画面へ一時切替（ルームに参加したまま編集）
    this.btnLobbyEditLoadout?.addEventListener('click', () => {
      if (!this.room || this.room.state !== 'lobby') return;
      this.editingInLobby = true;
      this.hideLobbyModal();
      this._updateEditingBar();
      this.elLobbyEditingBar?.classList.remove('hidden');
    });

    this.btnReturnToLobbyFromEdit?.addEventListener('click', () => {
      this.editingInLobby = false;
      this.elLobbyEditingBar?.classList.add('hidden');
      this.syncProfileIfInLobby();
      if (this.room && this.room.state === 'lobby') {
        this._renderLobby(this.room);
        this.showLobbyModal();
      }
    });

    // ロビー用マップ選択肢生成
    if (this.elLobbyMapSelect) {
      this.elLobbyMapSelect.innerHTML = '';
      for (const m of MAP_LIST) {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = `${m.name} (${m.enName})`;
        this.elLobbyMapSelect.appendChild(opt);
      }
      this.elLobbyMapSelect.addEventListener('change', () => {
        this.net.setMap(this.elLobbyMapSelect.value);
      });
    }

    // ロビー用天候・視界ギミック選択肢生成
    if (this.elLobbyWeatherSelect) {
      this.elLobbyWeatherSelect.innerHTML = '';
      for (const w of WEATHER_MODES) {
        const opt = document.createElement('option');
        opt.value = w.id;
        opt.textContent = w.name;
        this.elLobbyWeatherSelect.appendChild(opt);
      }
      this.elLobbyWeatherSelect.addEventListener('change', () => {
        this.net.setWeather(this.elLobbyWeatherSelect.value);
      });
    }

    // CPU戦 / オンラインPvP タブ切替
    this.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setPlayTab(btn.dataset.tab === 'pvp' ? 'pvp' : 'cpu');
      });
    });

    // PvP人数フォーマット切替
    this.pvpFormatBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.pvpFormat = btn.dataset.format || '1v1';
        this.pvpFormatBtns.forEach((b) => b.classList.toggle('selected', b === btn));
      });
    });

    // クイックマッチ
    this.btnQuickMatch?.addEventListener('click', () => {
      if (!this._ensureConnected()) return;
      this._setError('');
      const cfg = this._buildProfilePayload();
      this.net.startQuickMatch({ ...cfg, format: this.pvpFormat });
      this.showQuickModal(this.pvpFormat);
    });

    // 部屋を作る
    this.btnCreateRoom?.addEventListener('click', () => {
      if (!this._ensureConnected()) return;
      this._setError('');
      const cfg = this._buildProfilePayload();
      this.net.createRoom({ ...cfg, format: this.pvpFormat });
    });

    // 合言葉で参加
    const doJoin = () => {
      if (!this._ensureConnected()) return;
      const code = (this.elJoinRoomInput?.value || '').trim().toUpperCase();
      if (code.length < 4) {
        this._setError('4桁のルームID（合言葉）を入力してください。');
        return;
      }
      this._setError('');
      const cfg = this._buildProfilePayload();
      this.net.joinRoom({ ...cfg, roomId: code });
    };
    this.btnJoinRoom?.addEventListener('click', doJoin);
    this.elJoinRoomInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doJoin();
    });

    // ロビーボタン
    this.btnCopyCode?.addEventListener('click', () => {
      if (!this.room) return;
      navigator.clipboard?.writeText(this.room.roomId).catch(() => {});
      this.btnCopyCode.textContent = 'COPIED!';
      setTimeout(() => {
        if (this.btnCopyCode) this.btnCopyCode.textContent = 'コピー';
      }, 1400);
    });

    this.btnToggleReady?.addEventListener('click', () => {
      if (!this.room) return;
      const me = this.room.members.find((m) => m.id === this.net.clientId);
      if (!me) return;
      this.net.setReady(!me.ready);
    });

    this.btnStartMatch?.addEventListener('click', () => {
      this._setLobbyNotice('');
      this.net.startMatch();
    });

    this.btnLeaveRoom?.addEventListener('click', () => {
      this.editingInLobby = false;
      this.net.leaveRoom();
      this.hideAllModals();
    });

    // クイックマッチキャンセル / AI補充開始
    this.btnQuickCancel?.addEventListener('click', () => {
      this.net.cancelQuickMatch();
      this.hideQuickModal();
    });

    this.btnQuickForceAi?.addEventListener('click', () => {
      this.net.forceQuickStart();
    });

    // ネットワークイベント購読
    this.events.on('net:status', (st) => this._updateStatusIndicators(st));
    this.events.on('net:error', ({ message }) => {
      if (this.elLobbyModal && !this.elLobbyModal.classList.contains('hidden')) {
        this._setLobbyNotice(`⚠ ${message}`, true);
      } else {
        this._setError(message);
      }
    });
    this.events.on('net:room', ({ room, notice }) => {
      this.room = room;
      this.hideQuickModal();
      this._renderLobby(room, notice);
      this._updateEditingBar();
      if (room.state === 'lobby' && !this.editingInLobby) {
        this.showLobbyModal();
      }
    });
    this.events.on('net:left', () => {
      this.room = null;
      this.editingInLobby = false;
      this.hideAllModals();
    });
    this.events.on('net:quickStatus', (st) => {
      this._updateQuickModal(st);
    });
    this.events.on('net:quickCancelled', () => {
      this.hideQuickModal();
    });
    this.events.on('net:matchStart', () => {
      this.editingInLobby = false;
      this.hideAllModals();
    });
  }

  /**
   * ルーム待機中（ロビー表示中／編成変更中）にステータスや武器が変わったら即座にサーバーへ同期する。
   */
  syncProfileIfInLobby(overrideConfig = null) {
    if (!this.net.connected || !this.room || this.room.state !== 'lobby') return;
    const cfg = overrideConfig || this.getSetupConfig();
    this.net.updateProfile({
      name: this.getCallsign(),
      stats: cfg.stats,
      loadout: cfg.loadout,
    });
    this._renderOwnLoadoutPreview(cfg);
  }

  _updateEditingBar() {
    if (!this.elLobbyEditingRoomText || !this.room) return;
    const totalSlots = this.room.teamSize * (Array.isArray(this.room.teams) ? this.room.teams.length : 2);
    this.elLobbyEditingRoomText.textContent =
      `ルーム [${this.room.roomId}] 待機中（${this.room.members.length}/${totalSlots}人）— ステータス・トリガーを自由に変更できます（自動同期）`;
  }

  _renderOwnLoadoutPreview(overrideConfig = null) {
    if (!this.elLobbyLoadoutSummary) return;
    const cfg = overrideConfig || this.getSetupConfig();
    const st = cfg.stats;
    const d = computeDerivedStats(st);
    const mainNames = cfg.loadout.main
      .filter((id) => id && id !== 'none')
      .map((id) => getTriggerDef(id).shortName);
    const subNames = cfg.loadout.sub
      .filter((id) => id && id !== 'none')
      .map((id) => getTriggerDef(id).shortName);

    this.elLobbyLoadoutSummary.innerHTML = `
      <div class="lobby-stat-chips">
        <span>トリオン <strong>${st.trion}</strong> (HP ${d.maxTrion})</span>
        <span>攻撃 <strong>${st.attack}</strong> (x${d.attackMult.toFixed(2)})</span>
        <span>機動 <strong>${st.mobility}</strong></span>
        <span>技術 <strong>${st.technique}</strong></span>
      </div>
      <div class="lobby-weapon-rows">
        <div><em class="main-color">MAIN</em> ${mainNames.length ? mainNames.join(' · ') : '未装備'}</div>
        <div><em class="sub-color">SUB</em> ${subNames.length ? subNames.join(' · ') : '未装備'}</div>
      </div>
    `;
  }

  getCallsign() {
    const raw = (this.elCallsign?.value || '').trim().slice(0, 16);
    return raw || 'BORDER-AGENT';
  }

  _buildProfilePayload() {
    const cfg = this.getSetupConfig();
    return {
      name: this.getCallsign(),
      mapId: cfg.mapId,
      weatherId: cfg.weatherId || 'clear',
      stats: cfg.stats,
      loadout: cfg.loadout,
    };
  }

  _ensureConnected() {
    if (!this.net.connected) {
      this._setError('サーバー未接続です。サーバー起動後にリロードするか数秒お待ちください。');
      this.net.connect();
      return false;
    }
    return true;
  }

  setPlayTab(tab) {
    this.playTab = tab;
    this.tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    this.elCpuPanel?.classList.toggle('hidden', tab !== 'cpu');
    this.elPvpPanel?.classList.toggle('hidden', tab !== 'pvp');
    if (this.elFooterSortie) {
      this.elFooterSortie.classList.toggle('hidden', tab !== 'cpu');
    }
  }

  _setError(msg) {
    if (!this.elPvpError) return;
    this.elPvpError.textContent = msg || '';
    this.elPvpError.classList.toggle('hidden', !msg);
  }

  _setLobbyNotice(msg, isError = false) {
    if (!this.elLobbyNotice) return;
    this.elLobbyNotice.textContent = msg || '';
    this.elLobbyNotice.classList.toggle('error', isError);
  }

  _updateStatusIndicators({ connected, pingMs }) {
    const text = connected
      ? `● ONLINE${pingMs !== null ? `  ${pingMs}ms` : ''}`
      : '● OFFLINE (CPU戦のみ)';
    if (this.elHeaderNetStatus) {
      this.elHeaderNetStatus.textContent = text;
      this.elHeaderNetStatus.classList.toggle('online', connected);
    }
    if (this.elHudNetStatus) {
      this.elHudNetStatus.textContent = connected
        ? `ONLINE ${pingMs !== null ? `${pingMs}ms` : '--ms'}`
        : 'OFFLINE';
      this.elHudNetStatus.classList.toggle('online', connected);
    }
  }

  showLobbyModal() {
    this.elLobbyModal?.classList.remove('hidden');
  }

  hideLobbyModal() {
    this.elLobbyModal?.classList.add('hidden');
  }

  showQuickModal(format) {
    if (this.elQuickFormat) {
      this.elQuickFormat.textContent = `${format.toUpperCase()} クイックマッチ`;
    }
    if (this.elQuickStatus) {
      this.elQuickStatus.textContent = '対戦相手を検索中...';
    }
    if (this.elQuickTimer) {
      this.elQuickTimer.textContent = '待機時間: 0秒';
    }
    this.btnQuickForceAi?.classList.toggle('hidden', format === '1v1');
    this.elQuickModal?.classList.remove('hidden');
  }

  _updateQuickModal(st) {
    if (this.elQuickFormat) {
      this.elQuickFormat.textContent = `${String(st.format || '').toUpperCase()} クイックマッチ`;
    }
    if (this.elQuickStatus) {
      const hint = st.format !== '1v1' ? '（15秒待機または下のボタンでAI補充開始可）' : '';
      this.elQuickStatus.textContent = `待機中: ${st.waitingCount} / ${st.neededCount} 人 ${hint}`;
    }
    if (this.elQuickTimer) {
      this.elQuickTimer.textContent = `待機時間: ${st.waitedSec || 0}秒`;
    }
    this.btnQuickForceAi?.classList.toggle('hidden', !st.canFillAi);
  }

  hideQuickModal() {
    this.elQuickModal?.classList.add('hidden');
  }

  hideAllModals() {
    this.hideLobbyModal();
    this.hideQuickModal();
    this.elLobbyEditingBar?.classList.add('hidden');
  }

  _renderLobby(room, notice) {
    const teams = Array.isArray(room.teams) && room.teams.length > 0 ? room.teams : ['A', 'B'];
    const totalSlots = room.teamSize * teams.length;
    if (this.elLobbyCode) this.elLobbyCode.textContent = room.roomId;
    if (this.elLobbyFormat) {
      const fmtText = room.format === 'rank3' ? 'B級ランク3部隊' : room.format === 'rank4' ? 'B級ランク4部隊' : room.format.toUpperCase();
      this.elLobbyFormat.textContent = `${fmtText} (${room.members.length}/${totalSlots}人)`;
    }

    const isHost = room.hostId === this.net.clientId;
    if (this.elLobbyMapSelect) {
      this.elLobbyMapSelect.value = room.mapId;
      this.elLobbyMapSelect.disabled = !isHost;
    }
    if (this.elLobbyWeatherSelect) {
      this.elLobbyWeatherSelect.value = room.weatherId || 'clear';
      this.elLobbyWeatherSelect.disabled = !isHost;
    }

    const teamStyles = {
      A: { label: 'TEAM A（青）', cls: 'team-a-col', colorCls: 'main-color' },
      B: { label: 'TEAM B（赤）', cls: 'team-b-col', colorCls: 'enemy-color' },
      C: { label: 'TEAM C（橙）', cls: 'team-c-col', colorCls: 'squad-c-color' },
      D: { label: 'TEAM D（紫）', cls: 'team-d-col', colorCls: 'squad-d-color' },
    };

    if (this.elLobbyTeamsGrid) {
      this.elLobbyTeamsGrid.innerHTML = '';
      this.elLobbyTeamsGrid.dataset.teamCount = String(teams.length);
      for (const teamKey of teams) {
        const st = teamStyles[teamKey] || teamStyles.B;
        const col = document.createElement('div');
        col.className = `lobby-team-col ${st.cls}`;

        const head = document.createElement('div');
        head.className = 'lobby-team-head';
        head.innerHTML = `<span class="${st.colorCls}">${st.label}</span>`;
        const switchBtn = document.createElement('button');
        switchBtn.type = 'button';
        switchBtn.className = 'btn-chip';
        switchBtn.textContent = `TEAM ${teamKey} へ`;
        switchBtn.addEventListener('click', () => this.net.switchTeam(teamKey));
        head.appendChild(switchBtn);

        const list = document.createElement('div');
        list.className = 'lobby-member-list';
        const teamMembers = room.members.filter((m) => m.team === teamKey);
        for (let i = 0; i < room.teamSize; i++) {
          const m = teamMembers[i];
          const card = document.createElement('div');
          if (m) {
            const isMe = m.id === this.net.clientId;
            card.className = `lobby-member-card ${isMe ? 'me' : ''} ${m.ready ? 'ready' : ''}`;
            card.innerHTML = `
              <div class="lm-name">
                <span>${m.name}${isMe ? ' (YOU)' : ''}</span>
                ${m.isHost ? '<span class="lm-host">HOST</span>' : ''}
              </div>
              <span class="lm-status ${m.ready ? 'ready' : ''}">${m.isHost ? 'HOST' : m.ready ? 'READY' : 'WAIT'}</span>
            `;
          } else {
            card.className = 'lobby-member-card empty';
            card.innerHTML = `
              <div class="lm-name"><span>空き枠${room.format !== '1v1' ? '（開始時にAI自動補充）' : '（対戦相手待機中）'}</span></div>
              <span class="lm-status ai">${room.format !== '1v1' ? 'AI FILL' : 'OPEN'}</span>
            `;
          }
          list.appendChild(card);
        }

        col.append(head, list);
        this.elLobbyTeamsGrid.appendChild(col);
      }
    }

    this._renderOwnLoadoutPreview();

    const me = room.members.find((m) => m.id === this.net.clientId);
    if (this.btnToggleReady) {
      this.btnToggleReady.classList.toggle('hidden', isHost);
      if (me) {
        this.btnToggleReady.textContent = me.ready ? '✓ 準備完了（解除）' : '準備完了 (READY)';
        this.btnToggleReady.classList.toggle('ready-on', me.ready);
      }
    }

    if (this.btnStartMatch) {
      this.btnStartMatch.classList.toggle('hidden', !isHost);
      const allGuestsReady = room.members.every((m) => m.isHost || m.ready);
      const hasEnough = room.format === '1v1' ? room.members.length >= 2 : room.members.length >= 1;
      const aiCount = totalSlots - room.members.length;
      this.btnStartMatch.disabled = !(allGuestsReady && hasEnough);
      this.btnStartMatch.textContent =
        room.format !== '1v1' && aiCount > 0
          ? `出撃開始（空き${aiCount}枠をAI補充）`
          : '出撃開始 (START MATCH)';
    }

    if (notice) {
      this._setLobbyNotice(notice, false);
    } else if (room.format === '1v1' && room.members.length < 2) {
      this._setLobbyNotice('ルームIDを友達に共有してください（2人揃うと出撃できます）', false);
    } else if (!room.members.every((m) => m.isHost || m.ready)) {
      this._setLobbyNotice('ゲストプレイヤーが「準備完了」を押すと出撃できます', false);
    } else {
      this._setLobbyNotice(isHost ? '準備完了！「出撃開始」を押して戦闘開始！' : 'ホストの出撃開始を待っています...', false);
    }
  }
}
