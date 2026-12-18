/**
 * BORDER TRIGGER — 統合 HTTP 静的配信 + WebSocket オンラインPvP サーバー
 * 単一ポート (process.env.PORT || 8123) で静的ファイルと WebSocket (/ws) を同時待ち受け。
 * ローカルLAN対戦・Render / Railway / Fly.io / Glitch 等のクラウド公開にそのまま対応。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT) || 8123;
const ROOT_DIR = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const FORMAT_CONFIG = {
  '1v1':   { teamSize: 1, teams: ['A', 'B'], isRankWar: false },
  '2v2':   { teamSize: 2, teams: ['A', 'B'], isRankWar: false },
  '3v3':   { teamSize: 3, teams: ['A', 'B'], isRankWar: false },
  'rank3': { teamSize: 1, teams: ['A', 'B', 'C'], isRankWar: true },
  'rank4': { teamSize: 1, teams: ['A', 'B', 'C', 'D'], isRankWar: true },
};

const VALID_MAPS = new Set(['cyber_arena', 'urban_city', 'shopping_mall', 'riverbank']);
const VALID_WEATHERS = new Set(['clear', 'fog', 'blackout']);
const VALID_CPU_DIFFS = new Set(['easy', 'normal', 'hard']);
const VALID_CPU_PRESETS = new Set(['random', 'allrounder', 'attacker', 'shooter', 'sniper', 'raygust', 'custom']);
const CPU_PRESET_LABELS = {
  random: 'ランダム',
  allrounder: 'バランス型',
  attacker: 'アタッカー特化',
  shooter: 'シューター特化',
  sniper: 'スナイパー型',
  raygust: 'レイガスト突撃',
  custom: 'カスタム編成',
};
const DEFAULT_CPU_LOADOUT = {
  main: ['kogetsu', 'asteroid', 'meteora', 'shield'],
  sub: ['senku', 'hound', 'grasshopper', 'bagworm'],
};
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const AI_PRESETS = {
  attacker: {
    role: 'attacker',
    tag: '近接',
    stats: { trion: 4, attack: 7, mobility: 6, technique: 3 },
    loadout: {
      main: ['kogetsu', 'scorpion', 'shield', 'none'],
      sub: ['senku', 'scorpion', 'shield', 'bagworm'],
    },
  },
  shooter: {
    role: 'shooter',
    tag: '射手',
    stats: { trion: 7, attack: 5, mobility: 3, technique: 5 },
    loadout: {
      main: ['asteroid', 'viper', 'shield', 'none'],
      sub: ['hound', 'shield', 'bagworm', 'asteroid'],
    },
  },
  allrounder: {
    role: 'allrounder',
    tag: '万能',
    stats: { trion: 5, attack: 5, mobility: 5, technique: 5 },
    loadout: {
      main: ['kogetsu', 'asteroid', 'shield', 'none'],
      sub: ['lead_bullet', 'shield', 'hound', 'bagworm'],
    },
  },
  sniper: {
    role: 'sniper',
    tag: '狙撃',
    stats: { trion: 5, attack: 7, mobility: 4, technique: 4 },
    loadout: {
      main: ['ibis', 'egret', 'asteroid', 'shield'],
      sub: ['bagworm', 'shield', 'grasshopper', 'none'],
    },
  },
  raygust: {
    role: 'raygust',
    tag: '突撃',
    stats: { trion: 7, attack: 5, mobility: 4, technique: 4 },
    loadout: {
      main: ['raygust', 'asteroid', 'shield', 'none'],
      sub: ['thruster', 'shield', 'bagworm', 'none'],
    },
  },
};
const AI_ROLE_POOL = ['attacker', 'shooter', 'allrounder', 'sniper', 'raygust'];

function computeMaxTrion(stats) {
  const t = Math.max(1, Math.min(10, Number(stats?.trion) || 5));
  return Math.round(155 + t * 15);
}

function sanitizeStats(stats) {
  const s = {
    trion: Math.max(1, Math.min(10, Math.round(Number(stats?.trion) || 5))),
    attack: Math.max(1, Math.min(10, Math.round(Number(stats?.attack) || 5))),
    mobility: Math.max(1, Math.min(10, Math.round(Number(stats?.mobility) || 5))),
    technique: Math.max(1, Math.min(10, Math.round(Number(stats?.technique) || 5))),
  };
  let sum = s.trion + s.attack + s.mobility + s.technique;
  while (sum > 20) {
    for (const k of ['attack', 'mobility', 'trion', 'technique']) {
      if (sum > 20 && s[k] > 1) {
        s[k]--;
        sum--;
      }
    }
  }
  return s;
}

function sanitizeLoadout(loadout) {
  const fallbackMain = ['kogetsu', 'asteroid', 'meteora', 'ibis'];
  const fallbackSub = ['shield', 'senku', 'grasshopper', 'bagworm'];
  const clean = (arr, fb) =>
    Array.isArray(arr) && arr.length === 4
      ? arr.map((x, i) => (typeof x === 'string' && x.length <= 24 ? x : fb[i]))
      : [...fb];
  return {
    main: clean(loadout?.main, fallbackMain),
    sub: clean(loadout?.sub, fallbackSub),
  };
}

function sanitizeName(name, fallback) {
  const cleaned = String(name || '')
    .replace(/[<>&"']/g, '')
    .trim()
    .slice(0, 16);
  return cleaned || fallback;
}

// =========================================================================
// HTTP Static File Server
// =========================================================================
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, clients: clients.size }));
    return;
  }

  let relPath = decodeURIComponent(urlPath).replace(/^\/+/, '');
  if (!relPath) relPath = 'index.html';

  const fullPath = path.resolve(ROOT_DIR, relPath);
  if (!fullPath.startsWith(ROOT_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

// =========================================================================
// WebSocket Real-Time PvP Server
// =========================================================================
const wss = new WebSocketServer({ server });

let nextClientSeq = 1;
const clients = new Map(); // clientId -> clientObj
const rooms = new Map(); // roomId -> roomObj
const quickQueues = {
  '1v1': [],
  '2v2': [],
  '3v3': [],
  'rank3': [],
  'rank4': [],
};

function send(client, payload) {
  if (!client || !client.ws || client.ws.readyState !== WebSocket.OPEN) return;
  try {
    client.ws.send(JSON.stringify(payload));
  } catch {
    // Ignore transient socket errors
  }
}

function broadcastRoom(room, payload, excludeId = null) {
  const raw = JSON.stringify(payload);
  for (const m of room.members) {
    if (excludeId && m.id === excludeId) continue;
    const c = clients.get(m.id);
    if (c && c.ws && c.ws.readyState === WebSocket.OPEN) {
      try {
        c.ws.send(raw);
      } catch {
        // Ignore
      }
    }
  }
}

function generateRoomId() {
  for (let tries = 0; tries < 200; tries++) {
    let id = '';
    for (let i = 0; i < 4; i++) {
      id += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!rooms.has(id)) return id;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

function serializeRoom(room) {
  return {
    roomId: room.id,
    format: room.format,
    teamSize: room.teamSize,
    teams: room.teams,
    isRankWar: Boolean(room.isRankWar),
    mapId: room.mapId,
    weatherId: room.weatherId || 'clear',
    cpuDifficulty: room.cpuDifficulty || 'normal',
    cpuPreset: room.cpuPreset || 'random',
    cpuLoadout: room.cpuLoadout || DEFAULT_CPU_LOADOUT,
    hostId: room.hostId,
    state: room.state,
    isQuickMatch: Boolean(room.isQuickMatch),
    members: room.members.map((m) => ({
      id: m.id,
      name: m.name,
      team: m.team,
      ready: m.ready,
      isHost: m.id === room.hostId,
      stats: m.stats,
      loadout: m.loadout,
    })),
  };
}

function removeFromQuickQueues(clientId) {
  for (const fmt of Object.keys(quickQueues)) {
    const q = quickQueues[fmt];
    const idx = q.findIndex((item) => item.clientId === clientId);
    if (idx >= 0) {
      q.splice(idx, 1);
      broadcastQuickQueueStatus(fmt);
    }
  }
}

function broadcastQuickQueueStatus(format) {
  const q = quickQueues[format];
  const fcfg = FORMAT_CONFIG[format] || FORMAT_CONFIG['1v1'];
  const needed = fcfg.teamSize * fcfg.teams.length;
  for (const item of q) {
    const c = clients.get(item.clientId);
    if (c) {
      send(c, {
        type: 'quick_status',
        format,
        waitingCount: q.length,
        neededCount: needed,
        canFillAi: format !== '1v1' && q.length >= 1,
        waitedSec: Math.floor((Date.now() - item.joinedAt) / 1000),
      });
    }
  }
}

function createRoomForClients(
  format,
  mapId,
  weatherId,
  hostClient,
  isQuickMatch = false,
  cpuDifficulty = 'normal',
  cpuPreset = 'random',
  cpuLoadout = null
) {
  const fcfg = FORMAT_CONFIG[format] || FORMAT_CONFIG['1v1'];
  const roomId = generateRoomId();
  const room = {
    id: roomId,
    format: FORMAT_CONFIG[format] ? format : '1v1',
    teamSize: fcfg.teamSize,
    teams: [...fcfg.teams],
    isRankWar: fcfg.isRankWar,
    mapId: VALID_MAPS.has(mapId) ? mapId : 'cyber_arena',
    weatherId: VALID_WEATHERS.has(weatherId) ? weatherId : 'clear',
    cpuDifficulty: VALID_CPU_DIFFS.has(cpuDifficulty) ? cpuDifficulty : 'normal',
    cpuPreset: VALID_CPU_PRESETS.has(cpuPreset) ? cpuPreset : 'random',
    cpuLoadout: cpuLoadout ? sanitizeLoadout(cpuLoadout) : { main: [...DEFAULT_CPU_LOADOUT.main], sub: [...DEFAULT_CPU_LOADOUT.sub] },
    hostId: hostClient.id,
    state: 'lobby', // 'lobby' | 'playing' | 'ended'
    isQuickMatch,
    members: [],
    match: null,
  };
  rooms.set(roomId, room);
  return room;
}

/**
 * ルーム内で対戦ルール（人数・部隊数）が変更された際、参加メンバーを新しい有効チームへ安全に再配置する。
 */
function rebalanceRoomMembersForFormat(room) {
  const counts = {};
  for (const t of room.teams) counts[t] = 0;

  const needReassign = [];
  for (const m of room.members) {
    if (room.teams.includes(m.team) && counts[m.team] < room.teamSize) {
      counts[m.team]++;
    } else {
      needReassign.push(m);
    }
  }
  for (const m of needReassign) {
    let bestTeam = room.teams[0];
    let bestCount = Infinity;
    for (const t of room.teams) {
      if (counts[t] < room.teamSize && counts[t] < bestCount) {
        bestCount = counts[t];
        bestTeam = t;
      }
    }
    m.team = bestTeam;
    counts[bestTeam]++;
  }
}

function pickBalancedTeam(room) {
  let best = null;
  let bestCount = Infinity;
  for (const t of room.teams) {
    const cnt = room.members.filter((m) => m.team === t).length;
    if (cnt < room.teamSize && cnt < bestCount) {
      bestCount = cnt;
      best = t;
    }
  }
  return best;
}

function addMemberToRoom(room, client, profile) {
  const team = pickBalancedTeam(room);
  if (!team) return false;
  const member = {
    id: client.id,
    name: sanitizeName(profile?.name, `AGENT-${client.seq}`),
    team,
    ready: client.id === room.hostId,
    stats: sanitizeStats(profile?.stats),
    loadout: sanitizeLoadout(profile?.loadout),
  };
  room.members.push(member);
  client.roomId = room.id;
  return true;
}

function leaveCurrentRoom(client, isDisconnect = false) {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  client.roomId = null;
  if (!room) return;

  const idx = room.members.findIndex((m) => m.id === client.id);
  const removed = idx >= 0 ? room.members.splice(idx, 1)[0] : null;

  if (room.members.length === 0) {
    rooms.delete(room.id);
    return;
  }

  // ホスト引き継ぎ
  let hostChanged = false;
  if (room.hostId === client.id) {
    room.hostId = room.members[0].id;
    room.members[0].ready = true;
    hostChanged = true;
  }

  if (room.state === 'playing' && room.match && removed) {
    // 対戦中切断は該当機体を即ベイルアウト扱いにして試合進行を維持
    const f = room.match.fighters.get(client.id);
    if (f && f.alive) {
      f.alive = false;
      f.trion = 0;
      broadcastRoom(room, {
        type: 'player_disconnected',
        fighterId: client.id,
        name: removed.name,
        newHostId: room.hostId,
        hostChanged,
      });
      checkMatchWinCondition(room);
    } else if (hostChanged) {
      broadcastRoom(room, {
        type: 'host_changed',
        newHostId: room.hostId,
      });
    }
  } else {
    broadcastRoom(room, {
      type: 'room_update',
      room: serializeRoom(room),
      notice: removed ? `${removed.name} が退出しました` : undefined,
    });
  }
}

function startRoomMatch(room) {
  if (room.state === 'playing') return;
  const teamSize = room.teamSize;
  const fightersList = [];
  const fightersMap = new Map();

  room.teams.forEach((team, tIdx) => {
    const members = room.members.filter((m) => m.team === team);
    let slot = 0;
    for (const m of members) {
      const maxTrion = computeMaxTrion(m.stats);
      const entry = {
        id: m.id,
        name: m.name,
        team,
        slot,
        isAI: false,
        role: 'player',
        stats: m.stats,
        loadout: m.loadout,
        maxTrion,
        trion: maxTrion,
        alive: true,
        kills: 0,
        damageDealt: 0,
        damageTaken: 0,
      };
      fightersList.push(entry);
      fightersMap.set(entry.id, entry);
      slot++;
    }
    // 足りない枠をAI（CPU）で自動補充（ルーム設定のCPU装備プリセット／カスタム編成を反映）
    const chosenPreset = VALID_CPU_PRESETS.has(room.cpuPreset) ? room.cpuPreset : 'random';
    const isCustomCpu = chosenPreset === 'custom' && room.cpuLoadout;
    while (slot < teamSize) {
      const roleKey = chosenPreset !== 'random' && AI_PRESETS[chosenPreset]
        ? chosenPreset
        : AI_ROLE_POOL[(slot + tIdx + Math.floor(Math.random() * AI_ROLE_POOL.length)) % AI_ROLE_POOL.length];
      const preset = AI_PRESETS[roleKey] || AI_PRESETS.allrounder;
      const statsObj = isCustomCpu ? { trion: 5, attack: 5, mobility: 5, technique: 5 } : { ...preset.stats };
      const loadoutObj = isCustomCpu
        ? { main: [...room.cpuLoadout.main], sub: [...room.cpuLoadout.sub] }
        : { main: [...preset.loadout.main], sub: [...preset.loadout.sub] };
      const maxTrion = computeMaxTrion(statsObj);
      const aiId = `ai_${team}_${slot}`;
      const roleTag = isCustomCpu ? 'カスタム' : preset.tag || '万能';
      const entry = {
        id: aiId,
        name: `CPU-${team}${slot + 1} [${roleTag}]`,
        team,
        slot,
        isAI: true,
        role: isCustomCpu ? 'custom' : preset.role,
        stats: statsObj,
        loadout: loadoutObj,
        maxTrion,
        trion: maxTrion,
        alive: true,
        kills: 0,
        damageDealt: 0,
        damageTaken: 0,
      };
      fightersList.push(entry);
      fightersMap.set(entry.id, entry);
      slot++;
    }
  });

  room.state = 'playing';
  room.match = {
    startedAt: Date.now(),
    fighters: fightersMap,
    ended: false,
  };

  broadcastRoom(room, {
    type: 'match_start',
    roomId: room.id,
    format: room.format,
    teamSize: room.teamSize,
    teams: room.teams,
    isRankWar: Boolean(room.isRankWar),
    mapId: room.mapId,
    weatherId: room.weatherId || 'clear',
    cpuDifficulty: room.cpuDifficulty || 'normal',
    cpuPreset: room.cpuPreset || 'random',
    cpuLoadout: room.cpuLoadout || DEFAULT_CPU_LOADOUT,
    hostId: room.hostId,
    fighters: fightersList,
  });
}

function checkMatchWinCondition(room) {
  if (!room.match || room.match.ended) return;
  const aliveByTeam = {};
  for (const t of room.teams) aliveByTeam[t] = 0;
  for (const f of room.match.fighters.values()) {
    if (f.alive && aliveByTeam[f.team] !== undefined) aliveByTeam[f.team]++;
  }
  const survivingTeams = room.teams.filter((t) => aliveByTeam[t] > 0);
  if (survivingTeams.length <= 1) {
    room.match.ended = true;
    room.state = 'ended';
    const survivorTeam = survivingTeams[0] || room.teams[0];
    const elapsedSec = Math.max(1, (Date.now() - room.match.startedAt) / 1000);

    // 部隊別ポイント集計（B級ランク戦：撃破+1pt / 最終生存+2pt）
    const squadScores = room.teams.map((t) => {
      const members = Array.from(room.match.fighters.values()).filter((f) => f.team === t);
      const kills = members.reduce((s, f) => s + f.kills, 0);
      const damage = Math.round(members.reduce((s, f) => s + f.damageDealt, 0));
      const survived = aliveByTeam[t] > 0;
      const survivalBonus = room.isRankWar && survived ? 2 : 0;
      return {
        team: t,
        kills,
        survivalBonus,
        points: kills + survivalBonus,
        survived,
        damage,
      };
    });

    squadScores.sort((a, b) => {
      if (room.isRankWar) {
        if (b.points !== a.points) return b.points - a.points;
        if (b.survived !== a.survived) return (b.survived ? 1 : 0) - (a.survived ? 1 : 0);
        return b.damage - a.damage;
      }
      return (b.survived ? 1 : 0) - (a.survived ? 1 : 0);
    });

    const winnerTeam = room.isRankWar ? squadScores[0].team : survivorTeam;
    const scoreboard = Array.from(room.match.fighters.values()).map((f) => ({
      id: f.id,
      name: f.name,
      team: f.team,
      isAI: f.isAI,
      alive: f.alive,
      kills: f.kills,
      damageDealt: Math.round(f.damageDealt),
      trion: f.trion,
      maxTrion: f.maxTrion,
    }));

    broadcastRoom(room, {
      type: 'match_over',
      winnerTeam,
      isRankWar: Boolean(room.isRankWar),
      squadScores,
      elapsedSec,
      scoreboard,
    });
  }
}

function tryLaunchQuickMatch(format, forceAiFill = false) {
  const q = quickQueues[format];
  const fcfg = FORMAT_CONFIG[format] || FORMAT_CONFIG['1v1'];
  const needed = fcfg.teamSize * fcfg.teams.length;
  if (!q || q.length === 0) return;

  if (q.length >= needed) {
    const batch = q.splice(0, needed);
    const firstClient = clients.get(batch[0].clientId);
    if (!firstClient) return;
    const room = createRoomForClients(format, batch[0].mapId, batch[0].weatherId, firstClient, true);
    for (const item of batch) {
      const c = clients.get(item.clientId);
      if (c) addMemberToRoom(room, c, item);
    }
    broadcastQuickQueueStatus(format);
    startRoomMatch(room);
    return;
  }

  if (forceAiFill && format !== '1v1' && q.length >= 1) {
    const batch = q.splice(0, Math.min(q.length, needed));
    const firstClient = clients.get(batch[0].clientId);
    if (!firstClient) return;
    const room = createRoomForClients(format, batch[0].mapId, batch[0].weatherId, firstClient, true);
    for (const item of batch) {
      const c = clients.get(item.clientId);
      if (c) addMemberToRoom(room, c, item);
    }
    broadcastQuickQueueStatus(format);
    startRoomMatch(room);
  }
}

// クイックマッチ待機タイマー（2v2/3v3/ランク戦で2人以上が15秒待機したらAI補充で自動開始）
setInterval(() => {
  const now = Date.now();
  for (const fmt of ['2v2', '3v3', 'rank3', 'rank4']) {
    const q = quickQueues[fmt];
    if (q.length >= 2 && now - q[0].joinedAt >= 15000) {
      tryLaunchQuickMatch(fmt, true);
    } else if (q.length > 0) {
      broadcastQuickQueueStatus(fmt);
    }
  }
}, 2000);

wss.on('connection', (ws) => {
  const seq = nextClientSeq++;
  const clientId = `p_${seq}_${Math.random().toString(36).slice(2, 6)}`;
  const client = {
    id: clientId,
    seq,
    ws,
    roomId: null,
  };
  clients.set(clientId, client);

  send(client, {
    type: 'welcome',
    clientId,
    serverVersion: '1.3.0',
  });

  ws.on('message', (rawBuf) => {
    let msg;
    try {
      msg = JSON.parse(rawBuf.toString('utf8'));
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'ping':
        send(client, { type: 'pong', t: msg.t });
        break;

      case 'create_room': {
        removeFromQuickQueues(client.id);
        leaveCurrentRoom(client);
        const fmt = FORMAT_CONFIG[msg.format] ? msg.format : '1v1';
        const room = createRoomForClients(
          fmt,
          msg.mapId,
          msg.weatherId,
          client,
          false,
          msg.cpuDifficulty,
          msg.cpuPreset,
          msg.cpuLoadout
        );
        addMemberToRoom(room, client, msg);
        send(client, { type: 'room_joined', room: serializeRoom(room) });
        break;
      }

      case 'join_room': {
        removeFromQuickQueues(client.id);
        leaveCurrentRoom(client);
        const code = String(msg.roomId || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          send(client, { type: 'error', message: `ルーム「${code}」が見つかりません。` });
          break;
        }
        if (room.state === 'playing') {
          send(client, { type: 'error', message: 'このルームはすでに対戦中です。' });
          break;
        }
        if (room.members.length >= room.teamSize * room.teams.length) {
          send(client, { type: 'error', message: 'このルームは満員です。' });
          break;
        }
        addMemberToRoom(room, client, msg);
        send(client, { type: 'room_joined', room: serializeRoom(room) });
        broadcastRoom(room, {
          type: 'room_update',
          room: serializeRoom(room),
          notice: `${room.members[room.members.length - 1].name} が参加しました！`,
        }, client.id);
        break;
      }

      case 'leave_room':
        removeFromQuickQueues(client.id);
        leaveCurrentRoom(client);
        send(client, { type: 'left_room' });
        break;

      case 'quick_match': {
        removeFromQuickQueues(client.id);
        leaveCurrentRoom(client);
        const fmt = FORMAT_CONFIG[msg.format] ? msg.format : '1v1';
        quickQueues[fmt].push({
          clientId: client.id,
          name: sanitizeName(msg.name, `AGENT-${client.seq}`),
          mapId: VALID_MAPS.has(msg.mapId) ? msg.mapId : 'cyber_arena',
          weatherId: VALID_WEATHERS.has(msg.weatherId) ? msg.weatherId : 'clear',
          stats: sanitizeStats(msg.stats),
          loadout: sanitizeLoadout(msg.loadout),
          joinedAt: Date.now(),
        });
        broadcastQuickQueueStatus(fmt);
        tryLaunchQuickMatch(fmt, false);
        break;
      }

      case 'quick_force_start': {
        for (const fmt of ['2v2', '3v3', 'rank3', 'rank4']) {
          if (quickQueues[fmt].some((item) => item.clientId === client.id)) {
            tryLaunchQuickMatch(fmt, true);
            break;
          }
        }
        break;
      }

      case 'cancel_quick':
        removeFromQuickQueues(client.id);
        send(client, { type: 'quick_cancelled' });
        break;

      case 'update_profile': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state === 'playing') break;
        const m = room.members.find((x) => x.id === client.id);
        if (!m) break;
        if (msg.name) m.name = sanitizeName(msg.name, m.name);
        if (msg.stats) m.stats = sanitizeStats(msg.stats);
        if (msg.loadout) m.loadout = sanitizeLoadout(msg.loadout);
        broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) });
        break;
      }

      case 'switch_team': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'lobby') break;
        const m = room.members.find((x) => x.id === client.id);
        if (!m) break;
        const target = room.teams.includes(msg.team) ? msg.team : room.teams[0];
        const targetCount = room.members.filter((x) => x.team === target).length;
        if (m.team !== target && targetCount < room.teamSize) {
          m.team = target;
          broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) });
        }
        break;
      }

      case 'set_map': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'lobby' || room.hostId !== client.id) break;
        if (VALID_MAPS.has(msg.mapId)) {
          room.mapId = msg.mapId;
          broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) });
        }
        break;
      }

      case 'set_weather': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'lobby' || room.hostId !== client.id) break;
        if (VALID_WEATHERS.has(msg.weatherId)) {
          room.weatherId = msg.weatherId;
          broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) });
        }
        break;
      }

      case 'update_room_settings': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'lobby' || room.hostId !== client.id) break;
        let changed = false;
        const changes = [];

        if (msg.format && FORMAT_CONFIG[msg.format] && msg.format !== room.format) {
          const fcfg = FORMAT_CONFIG[msg.format];
          const maxSlots = fcfg.teamSize * fcfg.teams.length;
          if (room.members.length > maxSlots) {
            send(client, {
              type: 'error',
              message: `現在の参加人数（${room.members.length}人）が選択ルールの上限（${maxSlots}人）を超えています。`,
            });
            send(client, { type: 'room_update', room: serializeRoom(room) });
            break;
          }
          room.format = msg.format;
          room.teamSize = fcfg.teamSize;
          room.teams = [...fcfg.teams];
          room.isRankWar = fcfg.isRankWar;
          rebalanceRoomMembersForFormat(room);
          changed = true;
          const fmtLabel =
            msg.format === 'rank3' ? 'B級ランク3部隊' : msg.format === 'rank4' ? 'B級ランク4部隊' : msg.format.toUpperCase();
          changes.push(`ルール→${fmtLabel}`);
        }

        if (msg.mapId && VALID_MAPS.has(msg.mapId) && msg.mapId !== room.mapId) {
          room.mapId = msg.mapId;
          changed = true;
          changes.push('ステージ変更');
        }

        if (msg.weatherId && VALID_WEATHERS.has(msg.weatherId) && msg.weatherId !== room.weatherId) {
          room.weatherId = msg.weatherId;
          changed = true;
          changes.push('天候変更');
        }

        if (msg.cpuDifficulty && VALID_CPU_DIFFS.has(msg.cpuDifficulty) && msg.cpuDifficulty !== room.cpuDifficulty) {
          room.cpuDifficulty = msg.cpuDifficulty;
          changed = true;
          const dLabel = msg.cpuDifficulty === 'easy' ? 'LV.1' : msg.cpuDifficulty === 'hard' ? 'LV.3' : 'LV.2';
          changes.push(`CPU強さ→${dLabel}`);
        }

        if (msg.cpuPreset && VALID_CPU_PRESETS.has(msg.cpuPreset) && msg.cpuPreset !== room.cpuPreset) {
          room.cpuPreset = msg.cpuPreset;
          changed = true;
          changes.push(`CPU装備→${CPU_PRESET_LABELS[msg.cpuPreset] || msg.cpuPreset}`);
        }

        if (msg.cpuLoadout) {
          room.cpuLoadout = sanitizeLoadout(msg.cpuLoadout);
          changed = true;
          if (!changes.some((c) => c.startsWith('CPU装備'))) {
            changes.push('CPUカスタム編成更新');
          }
        }

        if (changed) {
          broadcastRoom(room, {
            type: 'room_update',
            room: serializeRoom(room),
            notice: `ホストがルーム設定を変更しました（${changes.join(' / ')}）`,
          });
        }
        break;
      }

      case 'set_ready': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'lobby') break;
        const m = room.members.find((x) => x.id === client.id);
        if (!m) break;
        m.ready = Boolean(msg.ready);
        broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) });
        break;
      }

      case 'start_match': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'lobby' || room.hostId !== client.id) break;
        if (room.format === '1v1' && room.members.length < 2) {
          send(client, { type: 'error', message: '1vs1対戦は2人揃ってから開始してください。' });
          break;
        }
        const notReady = room.members.filter((m) => m.id !== room.hostId && !m.ready);
        if (notReady.length > 0) {
          send(client, { type: 'error', message: '未準備のプレイヤーがいます（全員READYで開始可能）。' });
          break;
        }
        startRoomMatch(room);
        break;
      }

      case 'return_lobby': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room) break;
        if (room.state === 'ended') {
          room.state = 'lobby';
          room.match = null;
          for (const m of room.members) {
            m.ready = m.id === room.hostId;
          }
        }
        broadcastRoom(room, { type: 'room_update', room: serializeRoom(room) });
        break;
      }

      // ---- 戦闘中リアルタイム同期 ----
      case 'state': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'playing') break;
        msg.id = client.id;
        broadcastRoom(room, msg, client.id);
        break;
      }

      case 'ai_states': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'playing' || room.hostId !== client.id) break;
        broadcastRoom(room, msg, client.id);
        break;
      }

      case 'action': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'playing') break;
        if (!msg.actorId) msg.actorId = client.id;
        broadcastRoom(room, msg, client.id);
        break;
      }

      case 'damage_report': {
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || room.state !== 'playing' || !room.match || room.match.ended) break;
        const target = room.match.fighters.get(msg.targetId);
        const attacker = room.match.fighters.get(msg.attackerId);
        if (!target || !target.alive) break;

        // 権限チェック：自機またはホスト管轄AIからの報告のみ受理
        const validSender =
          msg.attackerId === client.id ||
          (attacker && attacker.isAI && room.hostId === client.id) ||
          msg.targetId === client.id;
        if (!validSender) break;

        const rawApplied = Math.max(0, Math.min(250, Math.round(Number(msg.applied) || 0)));
        const applied = Math.min(target.trion, rawApplied);
        target.trion = Math.max(0, target.trion - applied);
        target.damageTaken += applied;

        if (attacker && attacker.id !== target.id) {
          attacker.damageDealt += applied;
        }

        let bailedOut = false;
        if (target.trion <= 0 && target.alive) {
          target.alive = false;
          bailedOut = true;
          if (attacker && attacker.id !== target.id) {
            attacker.kills += 1;
          }
        }

        broadcastRoom(room, {
          type: 'damage_event',
          attackerId: msg.attackerId,
          targetId: msg.targetId,
          applied,
          blocked: Boolean(msg.blocked),
          shieldHp: Math.max(0, Number(msg.shieldHp) || 0),
          shieldBroken: Boolean(msg.shieldBroken),
          hitPos: msg.hitPos || null,
          trion: target.trion,
          alive: target.alive,
          bailedOut,
          attackerKills: attacker ? attacker.kills : 0,
          attackerDamageDealt: attacker ? Math.round(attacker.damageDealt) : 0,
        });

        if (bailedOut) {
          checkMatchWinCondition(room);
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    removeFromQuickQueues(client.id);
    leaveCurrentRoom(client, true);
    clients.delete(client.id);
  });
});

function getLanAddresses() {
  const addrs = [];
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal) {
        addrs.push(info.address);
      }
    }
  }
  return addrs;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`========================================================`);
  console.log(`  BORDER TRIGGER — HTTP + WebSocket PvP Server`);
  console.log(`  Local : http://localhost:${PORT}`);
  for (const ip of getLanAddresses()) {
    console.log(`  LAN   : http://${ip}:${PORT}`);
  }
  console.log(`========================================================`);
});
