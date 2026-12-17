import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GAME_MODES, TEAMS, SQUAD_META, getDifficultyDef, getWeatherDef } from '../config/constants.js';
import { getMapDef } from '../config/maps.js';
import { PhysicsWorld } from './PhysicsWorld.js';
import { MapBuilder } from '../world/MapBuilder.js';
import { EffectsManager } from '../world/EffectsManager.js';
import { Fighter } from '../entities/Fighter.js';
import { TriggerSystem } from '../combat/TriggerSystem.js';
import { AIController, AI_ARCHETYPES } from '../ai/AIController.js';
import { SoundManager } from '../audio/SoundManager.js';

/**
 * Three.jsシーン・TPSカメラ・試合進行・物理・トリガー・AIを統合するコアゲームエンジン。
 */
export class GameEngine {
  constructor(container, input, hud, events, onMatchFinished) {
    this.container = container;
    this.input = input;
    this.hud = hud;
    this.events = events;
    this.onMatchFinished = onMatchFinished;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 340);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.0));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    // ステージの静的シャドウは初期フレームのみベイクし、毎フレームの影再描画負荷をゼロ化
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    // 高品質時のみPMREM環境マップを保持（通常60FPS・軽量時はオフにしてシェーダー負荷削減）
    this._envTexture = null;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this._envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch {
      this._envTexture = null;
    }

    // ポストプロセッシング＆グラフィック品質（low=軽量 / medium=60FPS標準 / high=Bloom高品質）
    this.graphicsQuality = 'medium';
    this.bloomEnabled = false;
    this.composer = null;
    this.bloomPass = null;
    this._initPostProcessing();
    this.setGraphicsQuality(this._loadSavedQuality());

    this.physics = new PhysicsWorld();
    this.effects = new EffectsManager(this.scene);
    this.triggers = new TriggerSystem(this.scene, this.physics, this.effects, this.events);
    this.sound = new SoundManager();

    this.mapGroup = null;
    this.fighters = [];
    this.aiControllers = [];
    this.player = null;

    this.mode = 'menu'; // 'menu' | 'playing' | 'ending' | 'finished'
    this.paused = false;
    this.elapsedSec = 0;
    this.endDelayTimer = 0;
    this.matchVictory = false;
    this.menuOrbitAngle = 0;

    // オンラインPvP & B級ランク戦状態
    this.isPvP = false;
    this.isRankWar = false;
    this.weatherId = 'clear';
    this.squadTeams = [TEAMS.ALLY, TEAMS.ENEMY];
    this.squadPoints = {};
    this._pvpSquadScores = null;
    this.net = null;
    this.pvpHostId = null;
    this.myNetTeam = 'A';
    this._netStateAccum = 0;
    this._netAiAccum = 0;
    this._pvpFinalScoreboard = null;

    this.mouseSensitivity = 0.0023;
    this.aimAssistEnabled = true;
    this.aimAssistActive = false;
    this._closeCamFactor = 0;
    this._selfOpacity = 1.0;
    this._cameraShake = 0;
    this._camSmoothPos = new THREE.Vector3();
    this._camSmoothLook = new THREE.Vector3();
    this._camSmoothReady = false;
    this._fpsFrames = 0;
    this._fpsAccum = 0;
    this._currentFps = 60;
    this._losBarAccum = 0;
    this._worldClock = 0;
    this._lastTime = performance.now();

    this._setupEvents();
    window.addEventListener('resize', () => this._onResize());

    // タイトル背景としてボーダー訓練室をロード
    this._loadPreviewMap('cyber_arena');
    this._loop();
  }

  _loadSavedQuality() {
    try {
      const q = localStorage.getItem('border_trigger_gfx_quality');
      if (q === 'low' || q === 'medium' || q === 'high') return q;
    } catch {
      // Ignore storage errors
    }
    return 'medium';
  }

  /**
   * グラフィック品質（low=軽量 / medium=60FPS標準 / high=Bloom有）を切り替え、滑らかな60FPSを維持する。
   */
  setGraphicsQuality(level) {
    const q = level === 'low' || level === 'high' ? level : 'medium';
    this.graphicsQuality = q;
    try {
      localStorage.setItem('border_trigger_gfx_quality', q);
    } catch {
      // Ignore
    }

    const dpr = window.devicePixelRatio || 1;
    if (q === 'low') {
      // 軽量モード：影OFF・Bloom OFF・環境マップOFF・PixelRatio 1.0・動的ライトOFF
      this.bloomEnabled = false;
      this.renderer.shadowMap.enabled = false;
      this.renderer.setPixelRatio(1);
      this.scene.environment = null;
    } else if (q === 'medium') {
      // 60FPS標準モード：静的ベイク影ON・Bloom OFF（直接描画で最速）・PixelRatio最大1.0
      this.bloomEnabled = false;
      this.renderer.shadowMap.enabled = true;
      this.renderer.setPixelRatio(Math.min(dpr, 1.0));
      this.scene.environment = null;
    } else {
      // 高品質モード：静的ベイク影ON・軽量半解像度Bloom ON・環境マップON・PixelRatio上限1.25
      this.bloomEnabled = true;
      this.renderer.shadowMap.enabled = true;
      this.renderer.setPixelRatio(Math.min(dpr, 1.25));
      this.scene.environment = this._envTexture;
      this.scene.environmentIntensity = 0.30;
      if (this.bloomPass) {
        this.bloomPass.strength = 0.24;
        this.bloomPass.radius = 0.28;
        this.bloomPass.threshold = 0.86;
      }
    }

    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
    }
    if (this.effects) {
      this.effects.setDynamicLightsEnabled(q === 'high');
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  addCameraShake(amount) {
    this._cameraShake = Math.min(0.42, Math.max(this._cameraShake, amount));
  }

  _initPostProcessing() {
    try {
      const w = window.innerWidth;
      const h = window.innerHeight;
      // samples:0（MSAA 4x HalfFloat廃止）＋半解像度Bloomで高品質モードも大幅に軽量化
      const rt = new THREE.WebGLRenderTarget(w, h, {
        samples: 0,
      });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.setPixelRatio(1);
      this.composer.setSize(w, h);

      const renderPass = new RenderPass(this.scene, this.camera);
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(Math.floor(w * 0.5), Math.floor(h * 0.5)), 0.24, 0.28, 0.86);
      const outputPass = new OutputPass();

      this.composer.addPass(renderPass);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(outputPass);
    } catch {
      this.composer = null;
    }
  }

  _renderFrame() {
    if (this.bloomEnabled && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  _setupEvents() {
    this.events.on('playerHit', ({ target, damage, blocked, position }) => {
      this.hud.flashHit();
      this.sound.playHit(Boolean(blocked));
      const hitPos = position || (target ? target.getCenterPosition() : null);
      if (hitPos) {
        this.hud.spawnDamagePopup(hitPos, damage, blocked, this.camera);
      }
      if (!blocked && damage > 0) {
        this.hud.registerComboHit(damage);
      }
    });

    this.events.on('playerDamaged', ({ blocked }) => {
      this.hud.flashDamage();
      this.addCameraShake(blocked ? 0.05 : 0.14);
      if (blocked) this.sound.playHit(true);
    });

    this.events.on('sfx', (ev) => {
      if (!ev) return;
      if (ev.type === 'slotSwitch') this.sound.playSlotSwitch();
      else if (ev.type === 'modeToggle') this.sound.playModeToggle();
      else if (ev.type === 'step') this.sound.playStep();
      else if (ev.type === 'slash') {
        this.sound.playSlash(ev.isHeavy, ev.isSenku);
        if (ev.isSenku) this.addCameraShake(0.15);
      } else if (ev.type === 'shoot') {
        this.sound.playShoot(ev.triggerId);
        if (ev.triggerId === 'ibis') this.addCameraShake(0.12);
      } else if (ev.type === 'grasshopper') this.sound.playGrasshopper();
      else if (ev.type === 'explosion') {
        this.sound.playExplosion();
        this.addCameraShake(0.16);
      } else if (ev.type === 'shieldBreak') {
        this.sound.playShieldBreak();
        this.addCameraShake(0.18);
      }
    });

    this.events.on('banner', ({ text }) => {
      this.hud.showBanner(text);
    });

    this.events.on('feed', ({ text, type }) => {
      this.hud.pushFeed(text, type);
    });

    this.events.on('bailout', ({ victim, attacker }) => {
      const by = attacker ? `（撃破: ${attacker.name}）` : '';
      const ptNote = this.isRankWar && attacker && attacker.team !== victim.team ? ' [+1pt]' : '';
      if (this.isRankWar && !this.isPvP && attacker && attacker.team !== victim.team) {
        this.squadPoints[attacker.team] = (this.squadPoints[attacker.team] || 0) + 1;
      }
      this.hud.pushFeed(`⚡ ${victim.name} がベイルアウト！${by}${ptNote}`, 'bailout');
      this.sound.playBailOut();
      if (victim.isPlayer) {
        this.hud.showBanner('TRION DEPLETED — BAIL OUT!', 2.2);
      }
    });

    // ---- オンラインPvPイベント購読 ----
    this.events.on('net:state', (s) => {
      if (!this.isPvP || (this.mode !== 'playing' && this.mode !== 'ending')) return;
      const f = this.fighters.find((x) => x.id === s.id);
      if (f && f.isRemote) f.applyRemoteState(s);
    });

    this.events.on('net:aiStates', (msg) => {
      if (!this.isPvP || !Array.isArray(msg?.states)) return;
      for (const s of msg.states) {
        const f = this.fighters.find((x) => x.id === s.id);
        if (f && f.isRemote) f.applyRemoteState(s);
      }
    });

    this.events.on('net:action', (action) => {
      if (!this.isPvP || (this.mode !== 'playing' && this.mode !== 'ending')) return;
      this.triggers.replayRemoteAction(action, this.fighters);
    });

    this.events.on('net:damageEvent', (ev) => {
      if (!this.isPvP) return;
      this._applyNetworkDamageEvent(ev);
    });

    this.events.on('net:playerDisconnected', (ev) => {
      if (!this.isPvP) return;
      const f = this.fighters.find((x) => x.id === ev.fighterId);
      if (f && f.alive) {
        f.trion = 0;
        f.alive = false;
        f.bailedOut = true;
        f.shieldActive = false;
        f.bagwormActive = false;
        f.model.root.visible = false;
        this.effects.spawnBailOut(f.position.clone(), f.team);
        this.sound.playBailOut();
        this.hud.pushFeed(`🔌 ${ev.name || f.name} が切断（ベイルアウト扱い）`, 'warn');
      }
      if (ev.hostChanged && ev.newHostId) {
        this._handleHostPromotion(ev.newHostId);
      }
    });

    this.events.on('net:hostChanged', (ev) => {
      if (!this.isPvP || !ev?.newHostId) return;
      this._handleHostPromotion(ev.newHostId);
    });

    this.events.on('net:matchOver', (ev) => {
      if (!this.isPvP || this.mode === 'finished') return;
      this._pvpFinalScoreboard = ev.scoreboard || null;
      this._pvpSquadScores = Array.isArray(ev.squadScores) ? ev.squadScores : null;
      if (Array.isArray(ev.scoreboard)) {
        for (const row of ev.scoreboard) {
          const f = this.fighters.find((x) => x.id === row.id);
          if (f) {
            f.kills = row.kills ?? f.kills;
            f.damageDealt = row.damageDealt ?? f.damageDealt;
            f.alive = Boolean(row.alive);
            f.trion = row.trion ?? f.trion;
          }
        }
      }
      this.matchVictory = ev.winnerTeam === this.myNetTeam;
      if (typeof ev.elapsedSec === 'number') this.elapsedSec = ev.elapsedSec;
      if (this.mode !== 'ending') {
        this.mode = 'ending';
        this.endDelayTimer = 1.65;
      }
    });
  }

  isPvPHost() {
    return Boolean(this.isPvP && this.net && this.pvpHostId === this.net.clientId);
  }

  _handleHostPromotion(newHostId) {
    this.pvpHostId = newHostId;
    if (this.isPvPHost()) {
      const diffDef = getDifficultyDef('normal');
      for (const f of this.fighters) {
        if (f.isAI && f.alive && f.isRemote) {
          f.isRemote = false;
          this.aiControllers.push(new AIController(f, f.aiRole || 'allrounder', diffDef));
        }
      }
      this.hud.pushFeed('★ ホスト権限を引き継ぎました', 'normal');
    }
  }

  _applyNetworkDamageEvent(ev) {
    const target = this.fighters.find((x) => x.id === ev.targetId);
    const attacker = this.fighters.find((x) => x.id === ev.attackerId);
    if (!target) return;

    target.trion = Math.max(0, Math.round(ev.trion));
    target.shieldHp = Math.max(0, Number(ev.shieldHp) || 0);
    if (attacker && attacker.id !== target.id) {
      attacker.kills = ev.attackerKills ?? attacker.kills;
      attacker.damageDealt = ev.attackerDamageDealt ?? attacker.damageDealt;
    }

    const hitPos = Array.isArray(ev.hitPos)
      ? new THREE.Vector3(ev.hitPos[0], ev.hitPos[1], ev.hitPos[2])
      : target.getCenterPosition();

    if (ev.blocked) {
      const fwd = target.getForwardVector();
      this.effects.spawnShieldBlock(
        target.getCenterPosition().addScaledVector(fwd, 0.95),
        target.shieldSource === 'raygust' ? 0x38bdf8 : 0x22ff88,
        hitPos
      );
      target.model.triggerShieldPulse();
    }

    if (ev.shieldBroken) {
      target.shieldActive = false;
      target.shieldBrokenTimer = 3.5;
      this.sound.playShieldBreak();
      this.hud.pushFeed(`${target.name} のシールドが破壊された！（再展開3.5秒不可）`, 'warn');
      if (target.isPlayer) this.addCameraShake(0.18);
    }

    if (ev.applied > 0) {
      target.model.triggerHitFlash();
    }

    if (target.isPlayer && (ev.applied > 0 || ev.blocked)) {
      this.events.emit('playerDamaged', { amount: ev.applied, blocked: Boolean(ev.blocked) });
      if (attacker && attacker.id === target.id && ev.applied > 0) {
        this.hud.pushFeed(`⚠ メテオラの至近爆風を受けた！ (-${ev.applied})`, 'warn');
      }
    }

    if (attacker && attacker.isPlayer && attacker.id !== target.id) {
      this.events.emit('playerHit', {
        target,
        damage: ev.applied,
        blocked: Boolean(ev.blocked),
        position: hitPos,
      });
    }

    if (ev.bailedOut && target.alive) {
      target.alive = false;
      target.bailedOut = true;
      target.shieldActive = false;
      target.bagwormActive = false;
      target.model.root.visible = false;
      this.effects.spawnBailOut(target.position.clone(), target.team);
      this.events.emit('bailout', { victim: target, attacker });
    }
  }

  _clearSceneWorld() {
    this.triggers.clear();
    this.triggers.pvpCallbacks = null;
    this.effects.clear();
    this._camSmoothReady = false;
    for (const f of this.fighters) {
      this.scene.remove(f.model.root);
    }
    this.fighters = [];
    this.aiControllers = [];
    this.player = null;
    this.isPvP = false;
    this.isRankWar = false;
    this.weatherId = 'clear';
    this.squadTeams = [TEAMS.ALLY, TEAMS.ENEMY];
    this.squadPoints = {};
    this._pvpSquadScores = null;
    this.pvpHostId = null;
    this._pvpFinalScoreboard = null;
    this._netStateAccum = 0;
    this._netAiAccum = 0;

    if (this.mapGroup) {
      this.scene.remove(this.mapGroup);
      this.mapGroup = null;
    }
  }

  _loadPreviewMap(mapId) {
    this._clearSceneWorld();
    const mapDef = getMapDef(mapId);
    this.mapGroup = MapBuilder.build(this.scene, this.physics, mapDef);
    this.renderer.shadowMap.needsUpdate = true;
    this.mode = 'menu';
  }

  startMatch(config) {
    this._clearSceneWorld();

    const mapDef = getMapDef(config.mapId);
    const modeDef = GAME_MODES.find((m) => m.id === config.modeId) || GAME_MODES[0];
    const diffDef = getDifficultyDef(config.difficultyId);
    const allyDiffDef = getDifficultyDef('normal');
    const weatherId = config.weatherId || 'clear';
    this.weatherId = weatherId;
    this.isRankWar = Boolean(modeDef.isRankWar);
    this.mapGroup = MapBuilder.build(this.scene, this.physics, mapDef, weatherId);

    // プレイヤー生成（部隊A / 自部隊）
    const playerSpawn = mapDef.spawns.ally[0];
    this.player = new Fighter({
      id: 'player',
      name: 'PLAYER (YOU)',
      team: TEAMS.ALLY,
      netTeam: 'A',
      isPlayer: true,
      appearanceIndex: 0,
      stats: config.stats,
      loadout: config.loadout,
      spawn: playerSpawn,
    });
    this.fighters.push(this.player);
    this.scene.add(this.player.model.root);

    if (this.isRankWar) {
      // B級ランク戦（3部隊 or 4部隊バトルロイヤル・撃破+1pt＆最終生存+2pt）
      const squadCount = modeDef.squadCount || 3;
      this.squadTeams =
        squadCount === 4
          ? [TEAMS.ALLY, TEAMS.ENEMY, TEAMS.SQUAD_C, TEAMS.SQUAD_D]
          : [TEAMS.ALLY, TEAMS.ENEMY, TEAMS.SQUAD_C];
      this.squadPoints = {};
      for (const st of this.squadTeams) this.squadPoints[st] = 0;

      const cpuPreset = config.cpuPresetId || 'random';
      const rolePool = ['attacker', 'shooter', 'allrounder', 'sniper', 'raygust'];
      const pickCpuRole = (fallbackRole) => {
        if (cpuPreset !== 'random' && AI_ARCHETYPES[cpuPreset]) return cpuPreset;
        if (cpuPreset === 'random') {
          return rolePool[Math.floor(Math.random() * rolePool.length)];
        }
        return fallbackRole;
      };
      const roleShortName = { attacker: '近接', shooter: '射手', allrounder: '万能', sniper: '狙撃', raygust: '突撃' };
      const rB = pickCpuRole('attacker');
      const rC = pickCpuRole('shooter');
      const rD = pickCpuRole('allrounder');

      const rivalSpecs = [
        { team: TEAMS.ENEMY,   netTeam: 'B', spawn: (mapDef.spawns.enemy || mapDef.spawns.ally)[0],  role: rB, name: `赤部隊 [${roleShortName[rB] || rB}]` },
        { team: TEAMS.SQUAD_C, netTeam: 'C', spawn: (mapDef.spawns.squadC || mapDef.spawns.enemy)[0], role: rC, name: `橙部隊 [${roleShortName[rC] || rC}]` },
        { team: TEAMS.SQUAD_D, netTeam: 'D', spawn: (mapDef.spawns.squadD || mapDef.spawns.enemy)[0], role: rD, name: `紫部隊 [${roleShortName[rD] || rD}]` },
      ];
      for (let i = 0; i < squadCount - 1; i++) {
        const spec = rivalSpecs[i];
        const arch = AI_ARCHETYPES[spec.role];
        const rival = new Fighter({
          id: `rival_${spec.netTeam}`,
          name: spec.name,
          team: spec.team,
          netTeam: spec.netTeam,
          isPlayer: false,
          appearanceIndex: i + 1,
          damageScale: diffDef.damageMult,
          stats: arch.stats,
          loadout: arch.loadout,
          spawn: spec.spawn,
        });
        this.fighters.push(rival);
        this.scene.add(rival.model.root);
        this.aiControllers.push(new AIController(rival, arch.role, diffDef));
      }
    } else {
      this.squadTeams = [TEAMS.ALLY, TEAMS.ENEMY];
      this.squadPoints = { [TEAMS.ALLY]: 0, [TEAMS.ENEMY]: 0 };

      // 味方AI（3vs3時）
      const allyArchetypes = ['attacker', 'shooter'];
      const allyNames = ['ALLY-01 [近接]', 'ALLY-02 [射手]'];
      for (let i = 1; i < modeDef.teamSize; i++) {
        const arch = AI_ARCHETYPES[allyArchetypes[(i - 1) % allyArchetypes.length]];
        const ally = new Fighter({
          id: `ally_${i}`,
          name: allyNames[(i - 1) % allyNames.length],
          team: TEAMS.ALLY,
          netTeam: 'A',
          isPlayer: false,
          appearanceIndex: i,
          damageScale: allyDiffDef.damageMult,
          stats: arch.stats,
          loadout: arch.loadout,
          spawn: mapDef.spawns.ally[i],
        });
        this.fighters.push(ally);
        this.scene.add(ally.model.root);
        this.aiControllers.push(new AIController(ally, arch.role, allyDiffDef));
      }

      // 敵AI（選択したCPU装備プリセットを反映：ランダム時は毎回多様な戦型を配置）
      const cpuPreset = config.cpuPresetId || 'random';
      const rolePool = ['attacker', 'shooter', 'allrounder', 'sniper', 'raygust'];
      let enemyOrder;
      if (cpuPreset !== 'random' && AI_ARCHETYPES[cpuPreset]) {
        enemyOrder = Array(modeDef.teamSize).fill(cpuPreset);
      } else if (modeDef.teamSize === 1) {
        enemyOrder = [rolePool[Math.floor(Math.random() * rolePool.length)]];
      } else {
        enemyOrder = ['attacker', 'shooter', 'sniper'];
      }
      const roleShortName = {
        attacker: '近接',
        shooter: '射手',
        allrounder: '万能',
        sniper: '狙撃',
        raygust: '突撃',
      };
      const enemyNames = enemyOrder.map((r, idx) =>
        modeDef.teamSize === 1
          ? `CPU [${diffDef.name.split('（')[0]} / ${roleShortName[r] || r}]`
          : `ENEMY-0${idx + 1} [${roleShortName[r] || r}]`
      );

      for (let i = 0; i < modeDef.teamSize; i++) {
        const arch = AI_ARCHETYPES[enemyOrder[i]];
        const enemy = new Fighter({
          id: `enemy_${i}`,
          name: enemyNames[i],
          team: TEAMS.ENEMY,
          netTeam: 'B',
          isPlayer: false,
          appearanceIndex: i,
          damageScale: diffDef.damageMult,
          stats: arch.stats,
          loadout: arch.loadout,
          spawn: mapDef.spawns.enemy[i],
        });
        this.fighters.push(enemy);
        this.scene.add(enemy.model.root);
        this.aiControllers.push(new AIController(enemy, arch.role, diffDef));
      }
    }

    this.elapsedSec = 0;
    this.endDelayTimer = 0;
    this.mode = 'playing';
    this.paused = false;

    const weatherDef = getWeatherDef(weatherId);
    this.hud.initMatch(modeDef, mapDef, this.player, this.fighters, { isRankWar: this.isRankWar, weatherName: weatherDef.name });
    document.getElementById('hud-ping-pill')?.classList.add('hidden');
    this.hud.show();
    this.hud.showBanner(
      this.isRankWar ? `B級ランク戦（${modeDef.squadCount}部隊） — TRIGGER ON!` : 'TRIGGER ON — COMBAT START',
      2.0
    );
    this.hud.pushFeed(`ステージ「${mapDef.name}」/ 視界「${weatherDef.name}」で戦闘開始！`, 'normal');

    this.sound.unlock();
    this.sound.playTriggerOn();
    this.sound.startBgm();

    this.input.enabled = true;
    this.input.requestPointerLock();
  }

  /**
   * オンラインPvP対戦を開始する（1vs1 / 2vs2 / 3vs3・AI自動補充対応）。
   */
  startPvPMatch(matchPayload, net) {
    this._clearSceneWorld();

    this.isPvP = true;
    this.isRankWar = Boolean(matchPayload.isRankWar);
    this.weatherId = matchPayload.weatherId || 'clear';
    this.net = net;
    this.pvpHostId = matchPayload.hostId;

    const mapDef = getMapDef(matchPayload.mapId);
    const fmtLabel =
      matchPayload.format === 'rank3'
        ? 'ONLINE B級ランク戦 (3部隊)'
        : matchPayload.format === 'rank4'
          ? 'ONLINE B級ランク戦 (4部隊)'
          : `ONLINE ${String(matchPayload.format || '1v1').toUpperCase()} PvP`;
    const modeDef = {
      id: `pvp_${matchPayload.format}`,
      name: fmtLabel,
      teamSize: matchPayload.teamSize || 1,
      isRankWar: this.isRankWar,
    };
    this.mapGroup = MapBuilder.build(this.scene, this.physics, mapDef, this.weatherId);
    this.renderer.shadowMap.needsUpdate = true;

    const meEntry = matchPayload.fighters.find((f) => f.id === net.clientId);
    this.myNetTeam = meEntry ? meEntry.team : 'A';
    const netTeams = Array.isArray(matchPayload.teams) && matchPayload.teams.length > 0 ? matchPayload.teams : ['A', 'B'];
    const otherNetTeams = netTeams.filter((t) => t !== this.myNetTeam);
    const visualEnemySlots = [TEAMS.ENEMY, TEAMS.SQUAD_C, TEAMS.SQUAD_D];
    const netToVisualTeam = { [this.myNetTeam]: TEAMS.ALLY };
    otherNetTeams.forEach((t, idx) => {
      netToVisualTeam[t] = visualEnemySlots[idx % visualEnemySlots.length];
    });
    this.squadTeams = netTeams.map((t) => netToVisualTeam[t]);

    const amHost = this.isPvPHost();
    const aiDiff = getDifficultyDef('normal');

    for (const entry of matchPayload.fighters) {
      const isMe = entry.id === net.clientId;
      const visualTeam = netToVisualTeam[entry.team] || TEAMS.ENEMY;
      const spawnPool =
        entry.team === 'A'
          ? mapDef.spawns.ally
          : entry.team === 'B'
            ? mapDef.spawns.enemy
            : entry.team === 'C'
              ? mapDef.spawns.squadC || mapDef.spawns.enemy
              : mapDef.spawns.squadD || mapDef.spawns.enemy;
      const spawn = spawnPool[entry.slot % spawnPool.length];
      const isLocalAI = Boolean(entry.isAI && amHost);
      const isRemote = !isMe && !isLocalAI;

      const fighter = new Fighter({
        id: entry.id,
        name: isMe ? `${entry.name} (YOU)` : entry.name,
        team: visualTeam,
        netTeam: entry.team,
        isPlayer: isMe,
        isRemote,
        isAI: Boolean(entry.isAI),
        aiRole: entry.role || 'allrounder',
        appearanceIndex: entry.slot || 0,
        damageScale: entry.isAI ? aiDiff.damageMult : 1.0,
        stats: entry.stats,
        loadout: entry.loadout,
        spawn,
      });

      this.fighters.push(fighter);
      this.scene.add(fighter.model.root);
      if (isMe) this.player = fighter;
      if (isLocalAI) {
        this.aiControllers.push(new AIController(fighter, entry.role || 'allrounder', aiDiff));
      }
    }

    // TriggerSystemにPvPネットワークコールバックを接続
    this.triggers.pvpCallbacks = {
      onAction: (actionPayload) => {
        if (this.net) this.net.sendAction(actionPayload);
      },
      onWallDamage: (solidIndex, damage, solid = null) => {
        if (this.net) {
          this.net.sendAction({
            actorId: this.net.clientId,
            kind: 'wall_damage',
            solidIndex,
            solidId: solid ? solid.id : undefined,
            damage: Math.round(damage),
            hpAfter: solid ? Math.max(0, Math.round(solid.destructibleHp)) : undefined,
            destroyed: solid ? Boolean(solid.destroyed) : false,
          });
        }
      },
      onHit: ({ target, attacker, rawDamage, fromPos, extraPierce, shieldDamageBonus, hitPos }) => {
        if (!this.net || !target || !target.alive) return;
        const evalRes = target.evaluateIncomingDamage(rawDamage, attacker, fromPos, extraPierce, shieldDamageBonus);
        this.net.sendDamageReport({
          attackerId: attacker ? attacker.id : this.net.clientId,
          targetId: target.id,
          applied: evalRes.applied,
          blocked: evalRes.blocked,
          shieldHp: evalRes.shieldHpAfter,
          shieldBroken: evalRes.shieldBroken,
          hitPos: hitPos ? [hitPos.x, hitPos.y, hitPos.z] : null,
        });
      },
    };

    this.elapsedSec = 0;
    this.endDelayTimer = 0;
    this.mode = 'playing';
    this.paused = false;

    const weatherDef = getWeatherDef(this.weatherId);
    this.hud.initMatch(modeDef, mapDef, this.player, this.fighters, { isRankWar: this.isRankWar, weatherName: weatherDef.name });
    document.getElementById('hud-ping-pill')?.classList.remove('hidden');
    this.hud.show();
    this.hud.showBanner(`ONLINE PvP [${matchPayload.roomId}] — TRIGGER ON!`, 2.0);
    this.hud.pushFeed(`オンライン対戦開始！（ルーム ${matchPayload.roomId} / ${mapDef.name} / ${weatherDef.name}）`, 'normal');

    this.sound.unlock();
    this.sound.playTriggerOn();
    this.sound.startBgm();

    this.input.enabled = true;
    this.input.requestPointerLock();
  }

  returnToMenu() {
    this.sound.stopBgm();
    this.input.enabled = false;
    this.input.exitPointerLock();
    this.hud.hide();
    this._loadPreviewMap('cyber_arena');
  }

  setPaused(paused) {
    if (this.mode !== 'playing') return;
    this.paused = paused;
    this.hud.setPaused(paused);
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(w, h);
    }
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this._lastTime) / 1000);
    const dt = Math.min(0.05, rawDt);
    this._lastTime = now;
    this._worldClock += dt;

    // 軽量FPSカウンター（0.35秒ごとに移動平均を更新）
    this._fpsFrames++;
    this._fpsAccum += rawDt;
    if (this._fpsAccum >= 0.35) {
      this._currentFps = Math.round(this._fpsFrames / this._fpsAccum);
      this._fpsFrames = 0;
      this._fpsAccum = 0;
      if (this.hud && this.hud.updatePerfStats) {
        const ping = this.isPvP && this.net ? this.net.pingMs : null;
        this.hud.updatePerfStats(this._currentFps, ping);
      }
    }

    if (this.mapGroup && this.mapGroup.userData.update) {
      this.mapGroup.userData.update(dt, this._worldClock);
    }

    if (this.mode === 'menu') {
      this.menuOrbitAngle += dt * 0.14;
      const r = 34;
      this.camera.position.set(Math.cos(this.menuOrbitAngle) * r, 16, Math.sin(this.menuOrbitAngle) * r);
      this.camera.lookAt(0, 2, 0);
      this._renderFrame();
      return;
    }

    if ((this.mode === 'playing' || this.mode === 'ending') && (this.isPvP || !this.paused)) {
      this._stepSimulation(dt);
    }

    this._renderFrame();
  }

  _stepSimulation(dt) {
    if (this.mode === 'playing') {
      this.elapsedSec += dt;
    }

    // 1. プレイヤー入力＆更新
    const rawFrameInput = this.input.consumeFrame();
    const frameInput = this.isPvP && this.paused
      ? {
          forward: 0, right: 0, mouseDX: 0, mouseDY: 0,
          mainDown: false, subDown: false,
          mainJustPressed: false, mainJustReleased: false,
          subJustPressed: false, subJustReleased: false,
          jumpPressed: false, stepPressed: false, mainModeTogglePressed: false, subModeTogglePressed: false,
          pendingMainSlot: null, pendingSubSlot: null, pendingSubDelta: 0,
        }
      : rawFrameInput;

    if (this.player && this.player.alive) {
      const sensMult = this.player.isScoped() ? 0.42 : 1.0;
      this.player.yaw -= frameInput.mouseDX * this.mouseSensitivity * sensMult;
      this.player.pitch = Math.max(
        -1.08,
        Math.min(1.08, this.player.pitch - frameInput.mouseDY * this.mouseSensitivity * sensMult)
      );

      // Shift入力：鉛弾拘束中は22ENGパージ → レイガスト＋スラスター連動突進 → グラスホッパー水平ステップ（通常Shiftステップは廃止）
      const purgedLead = frameInput.stepPressed && this.player.leadStacks > 0
        ? this.player.tryPurgeLeadWeights(this.effects, this.events)
        : false;
      const thrusterStepUsed = !purgedLead && frameInput.stepPressed
        ? this.triggers.tryTriggerLinkedThruster(this.player, frameInput)
        : false;
      const ghStepUsed = !purgedLead && !thrusterStepUsed && frameInput.stepPressed
        ? this.triggers.tryTriggerGrasshopperStep(this.player, frameInput)
        : false;
      this.player.updateMovement(
        dt,
        {
          forward: frameInput.forward,
          right: frameInput.right,
          jump: frameInput.jumpPressed,
          step: false,
        },
        this.physics,
        this.effects
      );
      if (ghStepUsed && this.sound) {
        this.sound.playStep();
      }

      // カメラを最新プレイヤー座標へ同期し、画面中央クロスヘアの照準ワールド座標を計算
      this._updateTPSCamera(this.player, dt);
      const aimPoint = this._computeCrosshairAimPoint();

      this.triggers.updateFighterTriggers(this.player, frameInput, dt, this.fighters, aimPoint, this.aimAssistEnabled);

      // PvP時：自機の状態を25Hz（40ms間隔）で送信
      if (this.isPvP && this.net) {
        this._netStateAccum += dt;
        if (this._netStateAccum >= 0.04) {
          this._netStateAccum = 0;
          this.net.sendState(this.player.serializeNetState());
        }
      }
    } else {
      // プレイヤーがベイルアウト後（3v3残存味方観戦 or 終了演出カメラ）
      const anchor = this.fighters.find((f) => f.alive && f.team === TEAMS.ALLY) || this.player;
      if (anchor) {
        this.menuOrbitAngle += dt * 0.5;
        this.camera.position.set(
          anchor.position.x + Math.cos(this.menuOrbitAngle) * 11,
          anchor.position.y + 7.5,
          anchor.position.z + Math.sin(this.menuOrbitAngle) * 11
        );
        this.camera.lookAt(anchor.position.x, anchor.position.y + 1.4, anchor.position.z);
      }
    }

    // 2. AI行動＆移動＆トリガー更新（PvP時はホストのみAI補充枠を演算）
    for (const ai of this.aiControllers) {
      if (!ai.fighter.alive) continue;
      const decision = ai.update(dt, this.fighters, this.physics);
      const aiThrusterUsed = decision.move.step
        ? this.triggers.tryTriggerLinkedThruster(ai.fighter, decision.move)
        : false;
      if (!aiThrusterUsed && decision.move.step) {
        this.triggers.tryTriggerGrasshopperStep(ai.fighter, decision.move);
      }
      ai.fighter.updateMovement(
        dt,
        { ...decision.move, step: false },
        this.physics,
        this.effects
      );
      this.triggers.updateFighterTriggers(ai.fighter, decision.trigger, dt, this.fighters, decision.aimPoint);
    }

    // PvPホスト時：補充AIの状態を20Hz（50ms間隔）で同期配信
    if (this.isPvP && this.net && this.isPvPHost() && this.aiControllers.length > 0) {
      this._netAiAccum += dt;
      if (this._netAiAccum >= 0.05) {
        this._netAiAccum = 0;
        const states = this.aiControllers
          .filter((ai) => ai.fighter.alive)
          .map((ai) => ai.fighter.serializeNetState());
        if (states.length > 0) this.net.sendAiStates(states);
      }
    }

    // 2.5 オンラインPvPリモート機体の滑らかな補間更新（Lerp / Slerp）
    if (this.isPvP) {
      for (const f of this.fighters) {
        if (f.isRemote && f.alive) {
          f.updateRemoteInterpolation(dt, this.effects);
        }
      }
    }

    // 3. プロジェクタイル・エスクード/スパイダー設置物・障害物振動・エフェクト更新
    this.triggers.updateDeployables(dt, this.fighters);
    this.triggers.updateProjectiles(dt, this.fighters);
    this.physics.update(dt);
    if (this.physics.shadowDirty) {
      this.physics.shadowDirty = false;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.effects.update(dt);

    // 3.5 頭上3Dトリオンバーの更新（LOSレイキャスト判定を15Hzへ間引いてCPU負荷削減）
    this._losBarAccum += dt;
    const recalcLos = this._losBarAccum >= 0.066;
    if (recalcLos) this._losBarAccum = 0;
    const viewerEye = this.player ? this.player.getEyePosition() : this.camera.position;
    for (const f of this.fighters) {
      if (f.isPlayer) continue;
      if (!f.alive) {
        f.model.updateOverheadBar(this.camera, 0, false);
        continue;
      }
      if (recalcLos || f._lastBarVis === undefined) {
        const isAlly = f.team === TEAMS.ALLY;
        f._lastBarVis =
          isAlly ||
          (!f.bagwormActive && !f.chameleonActive && this.physics.hasLineOfSight(viewerEye, f.getCenterPosition()));
      }
      f.model.updateOverheadBar(this.camera, f.trion / f.maxTrion, f._lastBarVis);
    }

    // 4. HUD & レーダー更新
    this.hud.setAimAssistActive(this.aimAssistActive);
    this.hud.update(dt, this.elapsedSec, this.player, this.fighters, this.physics, this.camera);

    // 5. 勝敗判定（オフラインCPU戦／B級ランク戦はローカル判定／オンラインPvPはサーバー確定のnet:matchOverで終了）
    if (this.mode === 'playing' && !this.isPvP) {
      if (this.isRankWar) {
        const survivingSquads = this.squadTeams.filter((st) =>
          this.fighters.some((f) => f.team === st && f.alive)
        );
        if (survivingSquads.length <= 1) {
          this.mode = 'ending';
          this.endDelayTimer = 1.65;
          const survivor = survivingSquads[0] || TEAMS.ALLY;
          const scores = this.squadTeams.map((st) => {
            const members = this.fighters.filter((f) => f.team === st);
            const kills = members.reduce((s, f) => s + f.kills, 0);
            const damage = Math.round(members.reduce((s, f) => s + f.damageDealt, 0));
            const survived = st === survivor && members.some((f) => f.alive);
            const survivalBonus = survived ? 2 : 0;
            const meta = SQUAD_META[st] || SQUAD_META.enemy;
            return {
              team: meta.code,
              visualTeam: st,
              label: st === TEAMS.ALLY ? 'あなた (TEAM A)' : meta.label,
              kills,
              survivalBonus,
              points: kills + survivalBonus,
              survived,
              damage,
            };
          });
          scores.sort((a, b) => {
            if (b.points !== a.points) return b.points - a.points;
            if (b.survived !== a.survived) return (b.survived ? 1 : 0) - (a.survived ? 1 : 0);
            return b.damage - a.damage;
          });
          this._pvpSquadScores = scores;
          this.matchVictory = scores[0].visualTeam === TEAMS.ALLY;
        }
      } else {
        const aliveAllies = this.fighters.filter((f) => f.team === TEAMS.ALLY && f.alive).length;
        const aliveEnemies = this.fighters.filter((f) => f.team === TEAMS.ENEMY && f.alive).length;

        if (aliveEnemies === 0 || aliveAllies === 0) {
          this.mode = 'ending';
          this.matchVictory = aliveEnemies === 0;
          this.endDelayTimer = 1.65; // ベイルアウト光の柱を見届ける余韻
        }
      }
    } else if (this.mode === 'ending') {
      this.endDelayTimer -= dt;
      if (this.endDelayTimer <= 0) {
        const wasPvP = this.isPvP;
        const wasRankWar = this.isRankWar;
        const squadScores = this._pvpSquadScores;
        this.mode = 'finished';
        this.sound.stopBgm();
        this.sound.playResult(this.matchVictory);
        this.input.enabled = false;
        this.input.exitPointerLock();
        this.hud.hide();
        if (this.onMatchFinished) {
          this.onMatchFinished({
            victory: this.matchVictory,
            elapsedSec: this.elapsedSec,
            player: this.player,
            fighters: this.fighters,
            isPvP: wasPvP,
            isRankWar: wasRankWar,
            squadScores,
            myNetTeam: this.myNetTeam,
          });
        }
      }
    }
  }

  /**
   * 肩越し背面TPSカメラ（フレームレート非依存の指数ダンピング補間＋壁裏回避＋近距離引き＋スコープ倍率）
   */
  _updateTPSCamera(fighter, dt = 0.016) {
    const damp = (speed) => 1 - Math.exp(-speed * dt);
    const scoped = fighter.isScoped();
    const speedBoost = fighter.stepTimer > 0 || (!fighter.grounded && fighter.velocity.y > 6);
    const targetFov = scoped ? fighter.getScopeFov() : speedBoost ? 71 : 64;
    if (Math.abs(this.camera.fov - targetFov) > 0.08) {
      this.camera.fov += (targetFov - this.camera.fov) * damp(12);
      this.camera.updateProjectionMatrix();
    }

    // 最寄りの生存敵との距離を計測（近距離時のカメラ引き・自キャラ半透明化に使用）
    let nearestEnemyDist = Infinity;
    for (const f of this.fighters) {
      if (!f.alive || f.team === fighter.team) continue;
      const d = fighter.position.distanceTo(f.position);
      if (d < nearestEnemyDist) nearestEnemyDist = d;
    }

    const targetCloseFactor = scoped ? 0 : Math.max(0, Math.min(1, (7.2 - nearestEnemyDist) / 5.0));
    this._closeCamFactor += (targetCloseFactor - this._closeCamFactor) * damp(8);

    let desiredPos;
    let desiredLook;
    let hit = null;
    let actualDist = 0;

    if (scoped) {
      // スコープ覗き込み時は自機モデルを完全非表示にし、一人称アイポイントから視差ゼロで精密照準
      desiredPos = new THREE.Vector3(fighter.position.x, fighter.position.y + 1.56, fighter.position.z);
      desiredLook = desiredPos.clone().addScaledVector(fighter.getAimDirection(), 60);
    } else {
      const pivotY = 1.68 + this._closeCamFactor * 0.36;
      const shoulderOffset = 0.76 + this._closeCamFactor * 0.24;
      const pivot = new THREE.Vector3(fighter.position.x, fighter.position.y + pivotY, fighter.position.z);
      const right = new THREE.Vector3(Math.cos(fighter.yaw), 0, -Math.sin(fighter.yaw));
      const shoulderTarget = pivot.clone().addScaledVector(right, shoulderOffset);

      const cosP = Math.cos(fighter.pitch);
      const sinP = Math.sin(fighter.pitch);
      // カメラはキャラクターの背面方向 (+sin(yaw), -sin(pitch), +cos(yaw)) へ配置
      const backDir = new THREE.Vector3(
        Math.sin(fighter.yaw) * cosP,
        -sinP,
        Math.cos(fighter.yaw) * cosP
      ).normalize();

      const idealDist = 4.75 + this._closeCamFactor * 1.45;
      hit = this.physics.raycast(shoulderTarget, backDir, idealDist);
      actualDist = hit ? Math.max(0.65, hit.distance - 0.25) : idealDist;

      desiredPos = shoulderTarget.clone().addScaledVector(backDir, actualDist);
      desiredPos.y = Math.max(0.45, desiredPos.y);
      desiredLook = shoulderTarget.clone().addScaledVector(fighter.getAimDirection(), 42);
    }

    // 指数ダンピングによる滑らか追従（試合開始直後・スコープ切替直後・壁衝突時は即追従してめり込み防止）
    if (!this._camSmoothReady || scoped || desiredPos.distanceToSquared(this._camSmoothPos) > 36) {
      this._camSmoothPos.copy(desiredPos);
      this._camSmoothLook.copy(desiredLook);
      this._camSmoothReady = true;
    } else {
      const posSpeed = hit ? 38 : 22;
      this._camSmoothPos.lerp(desiredPos, damp(posSpeed));
      this._camSmoothLook.lerp(desiredLook, damp(28));
    }

    this.camera.position.copy(this._camSmoothPos);

    // 爆発・狙撃・被弾時の軽快なタクティカルカメラシェイク
    if (this._cameraShake > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this._cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this._cameraShake;
      this._cameraShake = Math.max(0, this._cameraShake - dt * 1.15);
    }

    this.camera.lookAt(this._camSmoothLook);

    // スコープ覗き込み中は自キャラを完全非表示にして一切映らないようにする
    fighter.model.root.visible = fighter.alive && !scoped;

    // 非スコープ時：近距離戦（敵が6m以内）や壁際でカメラが近づいたときに自キャラを半透明化して照準を見やすくする
    let targetOpacity = 1.0;
    if (!scoped && (actualDist < 3.4 || nearestEnemyDist < 5.8)) {
      const distAlpha = actualDist < 3.4 ? 0.28 + ((actualDist - 0.65) / 2.75) * 0.52 : 1.0;
      const enemyAlpha = nearestEnemyDist < 5.8 ? 0.34 + Math.max(0, (nearestEnemyDist - 1.8) / 4.0) * 0.56 : 1.0;
      targetOpacity = Math.min(distAlpha, enemyAlpha);
    }
    this._selfOpacity += (targetOpacity - this._selfOpacity) * damp(11);
    fighter.model.setSelfOpacity(this._selfOpacity);
  }

  /**
   * 画面中央クロスヘアのレイから正確な3D照準ポイントを算出。
   * エイムアシスト有効時は照準付近の敵へ弱く吸い付かせる。
   */
  _computeCrosshairAimPoint() {
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const hit = this.physics.raycast(origin, dir, 90);
    const rawPoint = hit ? hit.point : origin.clone().addScaledVector(dir, 90);

    this.aimAssistActive = false;
    if (!this.aimAssistEnabled || !this.player || !this.player.alive) {
      return rawPoint;
    }

    // スナイパー（アイビス・ライトニング・イーグレット）の仕様：
    // 腰撃ち（非スコープ）時はエイムアシストを完全無効化。スコープ覗き込み（ADS）時のみ微弱アシスト有効。
    const activeSniper = this.player.getActiveSniperId ? this.player.getActiveSniperId() : null;
    const isScoped = this.player.isScoped();
    if (activeSniper && !isScoped) {
      return rawPoint;
    }

    const playerEye = this.player.getEyePosition();
    const maxAngleRad = ((activeSniper ? 2.6 : 8.5) * Math.PI) / 180;
    const maxAssistDist = activeSniper ? 105 : 62;
    const pullStrength = activeSniper ? 0.36 : 0.78;
    const minCos = Math.cos(maxAngleRad);

    let bestTarget = null;
    let bestDot = minCos;
    let bestCenter = null;

    for (const f of this.fighters) {
      if (!f.alive || f.team === this.player.team) continue;
      const center = f.getCenterPosition();
      const toEnemyFromCam = new THREE.Vector3().subVectors(center, origin);
      const dist = toEnemyFromCam.length();
      if (dist > maxAssistDist || dist < 1.0) continue;

      const dot = dir.dot(toEnemyFromCam.divideScalar(dist));
      if (dot > bestDot && this.physics.hasLineOfSight(playerEye, center)) {
        bestDot = dot;
        bestTarget = f;
        bestCenter = center;
      }
    }

    if (bestTarget && bestCenter) {
      this.aimAssistActive = true;
      // 敵の移動方向へわずかに先読みしつつ吸い付かせる（スナイパーADS時は微弱補正のみ）
      const leadPos = bestCenter.clone().addScaledVector(bestTarget.velocity, activeSniper ? 0.03 : 0.08);
      const rawAtEnemyDist = origin.clone().addScaledVector(dir, origin.distanceTo(bestCenter));
      return rawAtEnemyDist.lerp(leadPos, pullStrength);
    }

    return rawPoint;
  }
}
