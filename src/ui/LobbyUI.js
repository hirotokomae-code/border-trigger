import { MAP_LIST } from '../config/maps.js';

const CALLSIGN_KEY = 'border_trigger_callsign_v1';

/**
 * オンラインPvP（合言葉ルーム・クイックマッチ・待機ロビー・Ping表示）を統括するUI。
 */
export class LobbyUI {
  constructor(net, events, getSetupConfig) {
    this.net = net;
    this.events = events;
    this.getSetupConfig = getSetupConfig;

    this.playTab = 'cpu'; // 'cpu' | 'pvp'
    this.pvpFormat = '1v1'; // '1v1' | '2v2' | '3v3'
    this.room = null;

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
    this.elLobbyTeamA = document.getElementById('lobby-team-a');
    this.elLobbyTeamB = document.getElementById('lobby-team-b');
    this.elLobbyNotice = document.getElementById('lobby-notice');
    this.btnJoinTeamA = document.getElementById('btn-join-team-a');
    this.btnJoinTeamB = document.getElementById('btn-join-team-b');
    this.btnToggleReady = document.getElementById('btn-lobby-ready');
    this.btnStartMatch = document.getElementById('btn-lobby-start');
    this.btnLeaveRoom = document.getElementById('btn-lobby-leave');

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
      });
    }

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

    this.btnJoinTeamA?.addEventListener('click', () => this.net.switchTeam('A'));
    this.btnJoinTeamB?.addEventListener('click', () => this.net.switchTeam('B'));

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
      if (room.state === 'lobby') {
        this.showLobbyModal();
      }
    });
    this.events.on('net:left', () => {
      this.room = null;
      this.hideAllModals();
    });
    this.events.on('net:quickStatus', (st) => {
      this._updateQuickModal(st);
    });
    this.events.on('net:quickCancelled', () => {
      this.hideQuickModal();
    });
    this.events.on('net:matchStart', () => {
      this.hideAllModals();
    });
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
  }

  _renderLobby(room, notice) {
    if (this.elLobbyCode) this.elLobbyCode.textContent = room.roomId;
    if (this.elLobbyFormat) {
      this.elLobbyFormat.textContent = `${room.format.toUpperCase()} (${room.members.length}/${room.teamSize * 2}人)`;
    }

    const isHost = room.hostId === this.net.clientId;
    if (this.elLobbyMapSelect) {
      this.elLobbyMapSelect.value = room.mapId;
      this.elLobbyMapSelect.disabled = !isHost;
    }

    const renderTeam = (container, teamKey) => {
      if (!container) return;
      container.innerHTML = '';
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
            <div class="lm-name"><span>空き枠${room.teamSize > 1 ? '（開始時にAI自動補充）' : '（対戦相手待機中）'}</span></div>
            <span class="lm-status ai">${room.teamSize > 1 ? 'AI FILL' : 'OPEN'}</span>
          `;
        }
        container.appendChild(card);
      }
    };

    renderTeam(this.elLobbyTeamA, 'A');
    renderTeam(this.elLobbyTeamB, 'B');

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
      const aiCount = room.teamSize * 2 - room.members.length;
      this.btnStartMatch.disabled = !(allGuestsReady && hasEnough);
      this.btnStartMatch.textContent =
        room.teamSize > 1 && aiCount > 0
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
