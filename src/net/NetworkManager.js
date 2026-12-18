/**
 * オンラインPvP用 WebSocket 通信マネージャ。
 * window.location.host から自動的に ws:// または wss:// URL を生成し、
 * ローカルLAN対戦とクラウド公開（Render/Railway/Fly.io/Glitch）に共通対応する。
 */
export class NetworkManager {
  constructor(events) {
    this.events = events;
    this.ws = null;
    this.connected = false;
    this.clientId = null;
    this.pingMs = null;
    this.currentRoom = null;
    this.inQuickQueue = false;

    this._pingTimer = null;
    this._reconnectTimer = null;
    this._destroyed = false;
  }

  getWsUrl() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  connect() {
    if (this._destroyed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    let url;
    try {
      url = this.getWsUrl();
      this.ws = new WebSocket(url);
    } catch {
      this._scheduleReconnect();
      return;
    }

    this.ws.addEventListener('open', () => {
      this.connected = true;
      this._startPingLoop();
      this._emitStatus();
    });

    this.ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      this._handleMessage(msg);
    });

    this.ws.addEventListener('close', () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.pingMs = null;
      this.inQuickQueue = false;
      this._stopPingLoop();
      this._emitStatus();
      if (wasConnected) {
        this.events.emit('net:disconnected', {});
      }
      this._scheduleReconnect();
    });

    this.ws.addEventListener('error', () => {
      // closeイベント側で再接続を処理する
    });
  }

  _scheduleReconnect() {
    if (this._destroyed || this._reconnectTimer) return;
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this.connect();
    }, 3000);
  }

  _startPingLoop() {
    this._stopPingLoop();
    const sendPing = () => {
      if (this.connected) {
        this.send({ type: 'ping', t: performance.now() });
      }
    };
    sendPing();
    this._pingTimer = setInterval(sendPing, 2500);
  }

  _stopPingLoop() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _emitStatus() {
    this.events.emit('net:status', {
      connected: this.connected,
      pingMs: this.pingMs,
      clientId: this.clientId,
    });
  }

  send(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  _handleMessage(msg) {
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'welcome':
        this.clientId = msg.clientId;
        this._emitStatus();
        break;

      case 'pong':
        if (typeof msg.t === 'number') {
          this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
          this._emitStatus();
        }
        break;

      case 'error':
        this.events.emit('net:error', { message: msg.message || '通信エラーが発生しました。' });
        break;

      case 'room_joined':
      case 'room_update':
        this.inQuickQueue = false;
        this.currentRoom = msg.room;
        this.events.emit('net:room', { room: msg.room, notice: msg.notice || null });
        break;

      case 'left_room':
        this.currentRoom = null;
        this.inQuickQueue = false;
        this.events.emit('net:left', {});
        break;

      case 'quick_status':
        this.inQuickQueue = true;
        this.events.emit('net:quickStatus', msg);
        break;

      case 'quick_cancelled':
        this.inQuickQueue = false;
        this.events.emit('net:quickCancelled', {});
        break;

      case 'match_start':
        this.inQuickQueue = false;
        this.events.emit('net:matchStart', msg);
        break;

      case 'state':
        this.events.emit('net:state', msg);
        break;

      case 'ai_states':
        this.events.emit('net:aiStates', msg);
        break;

      case 'action':
        this.events.emit('net:action', msg);
        break;

      case 'damage_event':
        this.events.emit('net:damageEvent', msg);
        break;

      case 'player_disconnected':
        this.events.emit('net:playerDisconnected', msg);
        break;

      case 'host_changed':
        this.events.emit('net:hostChanged', msg);
        break;

      case 'match_over':
        this.events.emit('net:matchOver', msg);
        break;
    }
  }

  // ---- Room & Matchmaking API ----
  createRoom({ name, format, mapId, weatherId, cpuDifficulty, cpuPreset, cpuLoadout, stats, loadout }) {
    return this.send({ type: 'create_room', name, format, mapId, weatherId, cpuDifficulty, cpuPreset, cpuLoadout, stats, loadout });
  }

  joinRoom({ roomId, name, stats, loadout }) {
    return this.send({ type: 'join_room', roomId, name, stats, loadout });
  }

  leaveRoom() {
    this.currentRoom = null;
    this.inQuickQueue = false;
    return this.send({ type: 'leave_room' });
  }

  startQuickMatch({ name, format, mapId, weatherId, stats, loadout }) {
    return this.send({ type: 'quick_match', name, format, mapId, weatherId, stats, loadout });
  }

  forceQuickStart() {
    return this.send({ type: 'quick_force_start' });
  }

  cancelQuickMatch() {
    this.inQuickQueue = false;
    return this.send({ type: 'cancel_quick' });
  }

  updateProfile({ name, stats, loadout }) {
    return this.send({ type: 'update_profile', name, stats, loadout });
  }

  switchTeam(team) {
    return this.send({ type: 'switch_team', team });
  }

  setMap(mapId) {
    return this.send({ type: 'set_map', mapId });
  }

  setWeather(weatherId) {
    return this.send({ type: 'set_weather', weatherId });
  }

  updateRoomSettings(settings) {
    return this.send({ type: 'update_room_settings', ...settings });
  }

  setReady(ready) {
    return this.send({ type: 'set_ready', ready: Boolean(ready) });
  }

  startMatch() {
    return this.send({ type: 'start_match' });
  }

  returnToLobby() {
    return this.send({ type: 'return_lobby' });
  }

  // ---- In-Match Real-Time API ----
  sendState(state) {
    return this.send({ type: 'state', ...state });
  }

  sendAiStates(states) {
    return this.send({ type: 'ai_states', states });
  }

  sendAction(action) {
    return this.send({ type: 'action', ...action });
  }

  sendDamageReport(report) {
    return this.send({ type: 'damage_report', ...report });
  }
}
