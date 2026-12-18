import { EventBus } from './core/EventBus.js';
import { InputManager } from './core/InputManager.js';
import { GameEngine } from './core/GameEngine.js';
import { PlayerStatsManager } from './core/PlayerStatsManager.js';
import { NetworkManager } from './net/NetworkManager.js';
import { SetupUI } from './ui/SetupUI.js';
import { LobbyUI } from './ui/LobbyUI.js';
import { BattleHUD } from './ui/BattleHUD.js';
import { ResultUI } from './ui/ResultUI.js';
import { TrainingUI } from './ui/TrainingUI.js';
import { RecordUI } from './ui/RecordUI.js';
import { TouchControlsUI } from './ui/TouchControlsUI.js';

/**
 * アプリケーションエントリーポイント。
 * 状態遷移: SetupUI (/ LobbyUI) -> GameEngine(BattleHUD) -> ResultUI
 */
function bootstrap() {
  const container = document.getElementById('game-container');
  const events = new EventBus();
  const hud = new BattleHUD();
  const input = new InputManager(container);
  const net = new NetworkManager(events);
  const career = new PlayerStatsManager();
  const recordUI = new RecordUI(career);

  let lastMatchConfig = null;
  let lastMatchWasPvP = false;

  const cloneMatchConfig = (cfg) => ({
    stats: { ...cfg.stats },
    loadout: {
      main: [...cfg.loadout.main],
      sub: [...cfg.loadout.sub],
    },
    modeId: cfg.modeId,
    mapId: cfg.mapId,
    weatherId: cfg.weatherId || 'clear',
    difficultyId: cfg.difficultyId,
    cpuPresetId: cfg.cpuPresetId || 'random',
    cpuLoadout: cfg.cpuLoadout
      ? {
          main: [...cfg.cpuLoadout.main],
          sub: [...cfg.cpuLoadout.sub],
        }
      : null,
  });

  const resultUI = new ResultUI(
    () => {
      if (lastMatchWasPvP) {
        // オンラインPvP：「ロビーへ戻る」
        engine.returnToMenu();
        setupUI.show();
        if (net.connected && net.currentRoom) {
          net.returnToLobby();
          lobbyUI.showLobbyModal();
        }
        return;
      }
      const cfg = lastMatchConfig ? cloneMatchConfig(lastMatchConfig) : setupUI.getConfig();
      lastMatchConfig = cloneMatchConfig(cfg);
      setupUI.applyConfig(cfg);
      engine.startMatch(cloneMatchConfig(cfg));
    },
    () => {
      if (lastMatchWasPvP) {
        net.leaveRoom();
        lobbyUI.hideAllModals();
      }
      engine.returnToMenu();
      if (lastMatchConfig) {
        setupUI.applyConfig(lastMatchConfig);
      }
      setupUI.show();
    }
  );

  const engine = new GameEngine(container, input, hud, events, (resultData) => {
    lastMatchWasPvP = Boolean(resultData?.isPvP);
    const careerSummary = career.recordMatch(resultData);
    recordUI.refreshHeaderBadge();
    resultUI.show({ ...resultData, careerSummary });
  });

  let lobbyUI = null;
  let trainingUI = null;

  const setupUI = new SetupUI(
    (config) => {
      lastMatchWasPvP = false;
      lastMatchConfig = cloneMatchConfig(config);
      setupUI.hide();
      resultUI.hide();
      engine.startMatch(cloneMatchConfig(lastMatchConfig));
      if (config.modeId === 'training' && trainingUI) {
        trainingUI.show(lastMatchConfig.loadout, {
          infiniteTrion: engine.trainingInfiniteTrion,
          dummyMode: engine.trainingDummyMode,
        });
      } else if (trainingUI) {
        trainingUI.hide();
      }
    },
    (changedConfig) => {
      if (lobbyUI) lobbyUI.syncProfileIfInLobby(changedConfig);
    }
  );

  trainingUI = new TrainingUI({
    events,
    onToggleInfiniteTrion: (enabled) => engine.setTrainingInfiniteTrion(enabled),
    onChangeDummyMode: (mode) => engine.setTrainingDummyMode(mode),
    onResetArena: () => engine.resetTrainingArena(),
    onUpdateLoadout: (nextLoadout) => {
      engine.updateTrainingPlayerLoadout(nextLoadout);
      setupUI.updateLoadoutOnly(nextLoadout);
      if (lastMatchConfig) {
        lastMatchConfig.loadout = {
          main: [...nextLoadout.main],
          sub: [...nextLoadout.sub],
        };
      }
    },
    onExitTraining: () => {
      trainingUI.hide();
      engine.returnToMenu();
      if (lastMatchConfig) setupUI.applyConfig(lastMatchConfig);
      setupUI.show();
    },
    openTriggerPicker: (opts) => setupUI.openCustomTriggerPicker(opts),
    onModalStateChange: (isOpen, resumePointer = false) => {
      if (engine.mode !== 'playing' || !engine.isTraining) return;
      engine.paused = isOpen;
      if (!isOpen && resumePointer) {
        input.requestPointerLock();
      }
    },
  });

  events.on('training:distance', ({ dist, label }) => {
    trainingUI?.updateDistance(dist, label);
  });
  events.on('training:ended', () => {
    trainingUI?.hide();
  });

  lobbyUI = new LobbyUI(
    net,
    events,
    () => setupUI.getConfig(),
    (build) => setupUI.applyBuildPreset(build),
    (opts) => setupUI.openCustomTriggerPicker(opts)
  );

  // オンラインPvP試合開始イベントで即座に出撃
  events.on('net:matchStart', (matchPayload) => {
    lastMatchWasPvP = true;
    setupUI.hide();
    resultUI.hide();
    lobbyUI.hideAllModals();
    trainingUI?.hide();
    engine.startPvPMatch(matchPayload, net);
  });

  // 対戦終了後に誰かがロビーへ戻した場合、リザルト画面を閉じてロビーへ合流
  events.on('net:room', ({ room }) => {
    if (room && room.state === 'lobby' && engine.mode === 'finished') {
      resultUI.hide();
      engine.returnToMenu();
      setupUI.show();
    }
  });

  events.on('net:disconnected', () => {
    if (engine.isPvP && engine.mode === 'playing') {
      hud.pushFeed('⚠ サーバーとの通信が切断されました（再接続を試行中...）', 'warn');
    }
  });

  // オンライン接続開始（オフライン時でもCPU戦はそのまま遊べる）
  net.connect();

  // スマホ・タブレット向け仮想タッチ操作UI（端末自動判定＋設定で手動切替可）
  const touchControls = new TouchControlsUI(input, () => {
    if (engine.mode === 'playing') {
      engine.setPaused(!engine.paused);
    }
  });

  // Pointer Lock 解除時の一時停止メニュー連携（タッチモード時・トレーニング編成/メニュー操作時は除外）
  input.onLockChange = (locked) => {
    if (engine.mode === 'playing' && !input.touchMode) {
      if (locked && trainingUI) {
        trainingUI.cursorUnlockedForMenu = false;
      }
      if (!locked && trainingUI && (trainingUI.loadoutModalOpen || trainingUI.cursorUnlockedForMenu)) {
        return;
      }
      engine.setPaused(!locked);
    }
  };

  // Pointer Lock 無効環境でも ESC / P キーで一時停止メニューを開閉可能にする
  input.onPauseToggle = () => {
    const manualEl = document.getElementById('manual-modal');
    if (manualEl && !manualEl.classList.contains('hidden')) {
      manualEl.classList.add('hidden');
      return;
    }
    if (trainingUI && trainingUI.loadoutModalOpen) {
      trainingUI.closeLoadoutModal(true);
      return;
    }
    if (engine.mode === 'playing') {
      engine.setPaused(!engine.paused);
    }
  };

  hud.btnResume.addEventListener('click', () => {
    engine.setPaused(false);
    if (!input.touchMode) {
      input.requestPointerLock();
    }
  });

  hud.btnBackSetup.addEventListener('click', () => {
    if (engine.isPvP) {
      net.leaveRoom();
      lobbyUI.hideAllModals();
    }
    engine.returnToMenu();
    if (lastMatchConfig) {
      setupUI.applyConfig(lastMatchConfig);
    }
    setupUI.show();
  });

  // ポーズ画面のマウス感度スライダー＆エイムアシスト切替連携
  const sensSlider = document.getElementById('mouse-sens-slider');
  const sensVal = document.getElementById('mouse-sens-val');
  if (sensSlider && sensVal) {
    sensSlider.addEventListener('input', () => {
      const mult = parseFloat(sensSlider.value) || 1.0;
      engine.mouseSensitivity = 0.0023 * mult;
      sensVal.textContent = `${mult.toFixed(1)}x`;
    });
  }

  const touchToggle = document.getElementById('touch-ui-toggle');
  const syncTouchToggleLabel = (on) => {
    if (!touchToggle) return;
    touchToggle.checked = on;
    const labelSpan = touchToggle.parentElement?.querySelector('span');
    if (labelSpan) {
      labelSpan.textContent = `スマホ・タッチ仮想パッド（${on ? 'ON' : 'OFF'}）`;
    }
  };
  syncTouchToggleLabel(touchControls.enabled);
  if (touchToggle) {
    touchToggle.addEventListener('change', () => {
      touchControls.setEnabled(touchToggle.checked, true);
      syncTouchToggleLabel(touchToggle.checked);
    });
  }

  const assistToggle = document.getElementById('aim-assist-toggle');
  if (assistToggle) {
    assistToggle.addEventListener('change', () => {
      engine.aimAssistEnabled = assistToggle.checked;
      const labelSpan = assistToggle.parentElement?.querySelector('span');
      if (labelSpan) {
        labelSpan.textContent = `エイムアシスト＆近接自動追尾（${assistToggle.checked ? 'ON' : 'OFF'}）`;
      }
    });
  }

  const perfToggle = document.getElementById('perf-counter-toggle');
  const syncPerfToggleLabel = (on) => {
    if (!perfToggle) return;
    perfToggle.checked = on;
    const labelSpan = perfToggle.parentElement?.querySelector('span');
    if (labelSpan) {
      labelSpan.textContent = `FPS / Ping カウンター表示（${on ? 'ON' : 'OFF'}）`;
    }
  };
  syncPerfToggleLabel(hud.perfVisible);
  if (perfToggle) {
    perfToggle.addEventListener('change', () => {
      hud.setPerfVisible(perfToggle.checked);
      syncPerfToggleLabel(perfToggle.checked);
    });
  }

  const qualityBtns = document.querySelectorAll('#gfx-quality-group .quality-btn');
  const btnLiteMode = document.getElementById('btn-lite-mode');
  const syncQualityUi = (level) => {
    qualityBtns.forEach((b) => b.classList.toggle('active', b.dataset.quality === level));
    if (btnLiteMode) {
      const isLite = level === 'low';
      btnLiteMode.classList.toggle('active', isLite);
      btnLiteMode.textContent = isLite ? '⚡ 軽量: ON' : '⚡ 軽量: OFF';
    }
  };
  syncQualityUi(engine.graphicsQuality);
  qualityBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const level = btn.dataset.quality;
      engine.setGraphicsQuality(level);
      syncQualityUi(level);
    });
  });
  if (btnLiteMode) {
    btnLiteMode.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = engine.graphicsQuality === 'low' ? 'medium' : 'low';
      engine.setGraphicsQuality(next);
      syncQualityUi(next);
      hud.showBanner(next === 'low' ? '⚡ 軽量モード ON（影OFF・最軽量描画）' : '60FPS 標準モードに復帰');
    });
  }

  // サウンドミュート・音量・BGMトグル連携
  const btnSound = document.getElementById('btn-toggle-sound');
  if (btnSound) {
    btnSound.addEventListener('click', () => {
      engine.sound.unlock();
      const nextMuted = !engine.sound.muted;
      engine.sound.setMuted(nextMuted);
      btnSound.textContent = nextMuted ? '🔇 音声 OFF' : '🔊 音声 ON';
      btnSound.classList.toggle('muted', nextMuted);
      if (!nextMuted) engine.sound.playSlotSwitch();
    });
  }

  const volSlider = document.getElementById('sound-vol-slider');
  const volVal = document.getElementById('sound-vol-val');
  if (volSlider && volVal) {
    volSlider.addEventListener('input', () => {
      const pct = parseInt(volSlider.value, 10) || 0;
      engine.sound.setVolume(pct / 100);
      volVal.textContent = `${pct}%`;
    });
  }

  const bgmToggle = document.getElementById('bgm-toggle');
  if (bgmToggle) {
    bgmToggle.addEventListener('change', () => {
      engine.sound.setBgmEnabled(bgmToggle.checked);
      if (bgmToggle.checked && engine.mode === 'playing') {
        engine.sound.startBgm();
      }
      const labelSpan = bgmToggle.parentElement?.querySelector('span');
      if (labelSpan) {
        labelSpan.textContent = `戦闘BGM（${bgmToggle.checked ? 'ON' : 'OFF'}）`;
      }
    });
  }

  // 説明書モーダル開閉・タブ切替
  const manualModal = document.getElementById('manual-modal');
  const openManual = () => manualModal.classList.remove('hidden');
  const closeManual = () => manualModal.classList.add('hidden');

  document.getElementById('btn-open-manual')?.addEventListener('click', openManual);
  document.getElementById('btn-pause-manual')?.addEventListener('click', openManual);
  document.getElementById('btn-close-manual')?.addEventListener('click', closeManual);

  manualModal?.addEventListener('click', (e) => {
    if (e.target === manualModal) closeManual();
  });

  document.querySelectorAll('#manual-tabs .manual-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const target = tabBtn.dataset.tab;
      document.querySelectorAll('#manual-tabs .manual-tab').forEach((b) =>
        b.classList.toggle('active', b === tabBtn)
      );
      document.querySelectorAll('#manual-modal .manual-pane').forEach((pane) =>
        pane.classList.toggle('active', pane.dataset.pane === target)
      );
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && manualModal && !manualModal.classList.contains('hidden')) {
      closeManual();
    }
  });

  // キャンバス直接クリックでPointer Lock再取得（戦闘中・PC操作時のみ）
  container.addEventListener('click', () => {
    if (engine.mode === 'playing' && !input.touchMode && !input.isPointerLocked) {
      engine.setPaused(false);
      input.requestPointerLock();
    }
  });
}

bootstrap();
