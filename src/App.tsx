import { useCallback, useEffect, useRef, useState } from 'react';
import { ConvoyScene } from './components/ConvoyScene';
import { TacticalHud } from './components/TacticalHud';
import { MISSION_BALANCE } from './game/balance';
import { STORY } from './game/story';
import {
  getSavedCallsign,
  loadLeaderboard,
  recordSortieRun,
  updateSortieCallsign,
  type LeaderboardEntry,
  type SortieRank,
} from './game/leaderboard';
import {
  COUNTERMEASURES,
  type CameraMode,
  type CountermeasureId,
  type LoadProgress,
  type MissionId,
  type MissionState,
  type PlayerTelemetry,
  type RadioMessage,
  type ThreatSummary,
  type TimeOfDayMode,
} from './types/fleet';

const INITIAL_COOLDOWNS: Record<CountermeasureId, number> = {
  ciws: 0,
  ew: 0,
  kavach: 0,
  sonar: 0,
};

const STAGE2_UNLOCK_KEY = 'operation_sankalp_stage2_unlocked_v1';

function readStage2Unlocked(): boolean {
  try {
    return window.localStorage.getItem(STAGE2_UNLOCK_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveStage2Unlocked(): void {
  try {
    window.localStorage.setItem(STAGE2_UNLOCK_KEY, 'true');
  } catch {
    // Ignore storage failures
  }
}

const ENGAGED_MESSAGES: Record<CountermeasureId, string> = {
  ciws: 'AK-630 CIWS STORM ENGAGED',
  ew: 'DRDO EW JAMMER ACTIVE',
  kavach: 'KAVACH CHAFF DEPLOYED',
  sonar: 'SONAR PULSE SCANNING MINES',
};

export function App() {
  const [cameraMode, setCameraMode] = useState<CameraMode>('tactical');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDayMode>('sunset');
  const [missionId, setMissionId] = useState<MissionId>(1);
  const [stage2Unlocked, setStage2Unlocked] = useState<boolean>(() => readStage2Unlocked());
  const helm = useRef(new Set<string>());
  const [missionState, setMissionState] = useState<MissionState>('briefing');
  const [muted, setMuted] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showRecords, setShowRecords] = useState<boolean>(false);
  const [showHowToPlay, setShowHowToPlay] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [cooldowns, setCooldowns] = useState<Record<CountermeasureId, number>>(INITIAL_COOLDOWNS);
  const [brahmosCooldown, setBrahmosCooldown] = useState<number>(0);
  const [countermeasureRequest, setCountermeasureRequest] = useState<{
    id: CountermeasureId;
    seq: number;
  } | null>(null);
  const [brahmosRequestSeq, setBrahmosRequestSeq] = useState<number>(0);
  const [systemCue, setSystemCue] = useState<{ kind: 'cooldown' | 'ready'; seq: number } | null>(
    null
  );
  const [combo, setCombo] = useState<number>(1);
  const [maxCombo, setMaxCombo] = useState<number>(1);
  const comboTimeoutRef = useRef<number | null>(null);
  const [restartToken, setRestartToken] = useState<number>(0);
  const [statusBanner, setStatusBanner] = useState<{
    text: string;
    tone: 'info' | 'warn';
  } | null>(null);
  const [radioLog, setRadioLog] = useState<RadioMessage[]>([
    { id: 1, text: 'WNC: Strike craft standing by. Weapons free.', tone: 'info' },
  ]);
  const [radioToast, setRadioToast] = useState<RadioMessage | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() => loadLeaderboard());
  const [callsign, setCallsign] = useState<string>(() => getSavedCallsign());
  const [latestRunId, setLatestRunId] = useState<string | null>(null);
  const [showFirstRunHint, setShowFirstRunHint] = useState<boolean>(true);
  const victoryRecordedRef = useRef<boolean>(false);
  const radioIdRef = useRef(2);
  const lastDispatchTextRef = useRef<string>('');
  const bannerTimeoutRef = useRef<number | null>(null);
  const radioToastTimeoutRef = useRef<number | null>(null);

  const [telemetry, setTelemetry] = useState<PlayerTelemetry>({
    speedKnots: 0,
    headingDeg: 0,
    telegraph: 'IDLE',
    hullIntegrity: 100,
    dashCooldown: 0,
    dashMaxCooldown: 3.2,
    isDashing: false,
  });
  const [threats, setThreats] = useState<ThreatSummary>({
    minesRevealed: 0,
    usvActive: 0,
    missilesActive: 0,
    dronesActive: 0,
    missileLockWarning: false,
    minefieldWarning: false,
    nearestMineDistance: Infinity,
    neutralizedCount: 0,
    targetsRemaining: 0,
    score: 0,
    shotsFired: 0,
    shotsHit: 0,
    sectorNumber: 1,
    missionStep: 1,
    objectiveText: STORY.objectives[1].title(0, MISSION_BALANCE.patrolTotal),
    patrolKills: 0,
    patrolTotal: MISSION_BALANCE.patrolTotal,
    buoyKills: 0,
    buoyTotal: MISSION_BALANCE.buoyCount,
    brahmosCharge: 0,
    bossShieldActive: true,
    bossHealthPercent: null,
    bossShieldPercent: 100,
    brahmosReady: false,
    mineHitsTaken: 0,
    missionComplete: false,
    radar: { playerYaw: 0, blips: [] },
  });

  const [loadProgress, setLoadProgress] = useState<LoadProgress>({
    loaded: 0,
    total: 4,
    currentAsset: 'initializing',
    ready: false,
  });

  const showBanner = useCallback((text: string, tone: 'info' | 'warn') => {
    setStatusBanner({ text, tone });
    if (bannerTimeoutRef.current !== null) {
      window.clearTimeout(bannerTimeoutRef.current);
    }
    bannerTimeoutRef.current = window.setTimeout(() => {
      setStatusBanner(null);
    }, 1550);
  }, []);

  const pushRadio = useCallback((text: string, tone: 'info' | 'alert' | 'success') => {
    const id = radioIdRef.current++;
    setRadioLog((prev) => [...prev.slice(-1), { id, text, tone }]);
  }, []);

  const pushRadioDispatch = useCallback(
    (text: string, tone: 'info' | 'alert' | 'success') => {
      if (lastDispatchTextRef.current === text) return;
      lastDispatchTextRef.current = text;
      const id = radioIdRef.current++;
      const msg: RadioMessage = { id, text, tone };
      setRadioLog([msg]);
      setRadioToast(msg);
      if (radioToastTimeoutRef.current !== null) {
        window.clearTimeout(radioToastTimeoutRef.current);
      }
      radioToastTimeoutRef.current = window.setTimeout(() => {
        setRadioToast(null);
        lastDispatchTextRef.current = '';
      }, 4000);
    },
    []
  );

  const handleDeployFleet = useCallback(() => {
    if (missionId === 2 && !stage2Unlocked) return;
    setShowHowToPlay(false);
    setShowRecords(false);
    setMissionState('active');
    if (missionId === 2) {
      showBanner('CONVOY ESCORT ACTIVE — PROTECT MERCHANT TANKERS', 'info');
      pushRadioDispatch(STORY.stage2.launchDispatch, 'info');
    } else {
      showBanner('HUNTER-KILLER SORTIE ACTIVE — WEAPONS FREE', 'info');
      pushRadioDispatch(STORY.dispatches.launch, 'info');
    }
  }, [missionId, stage2Unlocked, pushRadioDispatch, showBanner]);

  const toggleCamera = useCallback(() => {
    setCameraMode((prev) =>
      prev === 'tactical' ? 'bridge' : prev === 'bridge' ? 'sea-level' : 'tactical'
    );
  }, []);

  const toggleTimeOfDay = useCallback(() => {
    setTimeOfDay((prev) => {
      const next: TimeOfDayMode = prev === 'sunset' ? 'daylight' : 'sunset';
      showBanner(
        next === 'sunset' ? 'SECTOR 2 · DUSK OPTICS' : 'SECTOR 1 · DAYLIGHT OPTICS',
        'info'
      );
      return next;
    });
  }, [showBanner]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => !prev);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const navKeyboard = (
      navigator as Navigator & {
        keyboard?: { lock?: (keys?: string[]) => Promise<void>; unlock?: () => void };
      }
    ).keyboard;
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        try {
          await navKeyboard?.lock?.(['Escape']);
        } catch {
          // Keyboard Lock API unsupported or blocked; fullscreen still works normally
        }
      } else {
        try {
          navKeyboard?.unlock?.();
        } catch {
          // Ignore unlock errors
        }
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen restrictions in embedded/unsupported views
    }
  }, []);

  const togglePause = useCallback(() => {
    setMissionState((prev) => {
      if (prev === 'active') return 'paused';
      if (prev === 'paused') return 'active';
      return prev;
    });
  }, []);

  const activateCountermeasure = useCallback(
    (id: CountermeasureId) => {
      if (missionState !== 'active' || !loadProgress.ready) return;
      const spec = COUNTERMEASURES.find((c) => c.id === id);
      if (!spec) return;

      if ((cooldowns[id] ?? 0) > 0) {
        setSystemCue((prev) => ({ kind: 'cooldown', seq: (prev?.seq ?? 0) + 1 }));
        showBanner(`${spec.shortLabel} RECHARGING (${cooldowns[id].toFixed(1)}s)`, 'warn');
        return;
      }

      setCooldowns((prev) => ({ ...prev, [id]: spec.cooldownSec }));
      setCountermeasureRequest((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }));
      showBanner(ENGAGED_MESSAGES[id], 'info');
    },
    [cooldowns, loadProgress.ready, missionState, showBanner]
  );

  const handleLoadProgress = useCallback((progress: LoadProgress) => {
    setLoadProgress(progress);
  }, []);

  const handlePlayerDamage = useCallback((hullIntegrity: number) => {
    setTelemetry((prev) => ({ ...prev, hullIntegrity }));
  }, []);

  const handlePlayerDestroyed = useCallback(() => {
    setMissionState('failed');
  }, []);

  const handleMissionComplete = useCallback(() => {
    setMissionState('victory');
    if (missionId === 2) {
      showBanner('SAFE PASSAGE SECURED — CONVOY EXTRACTED!', 'info');
      pushRadioDispatch(STORY.stage2.victoryOutcome, 'success');
    } else {
      showBanner('BLOCKADE BROKEN — MOTHER-CRAFT SUNK!', 'info');
      pushRadioDispatch(STORY.dispatches.victory, 'success');
    }
  }, [missionId, pushRadioDispatch, showBanner]);

  const handleRequestBrahMos = useCallback(() => {
    if (missionState !== 'active' || !loadProgress.ready) return;
    if (brahmosCooldown > 0) {
      setSystemCue((prev) => ({ kind: 'cooldown', seq: (prev?.seq ?? 0) + 1 }));
      showBanner(`BRAHMOS RELOADING (${brahmosCooldown.toFixed(1)}s)`, 'warn');
      return;
    }
    setBrahmosCooldown(MISSION_BALANCE.brahmosCooldownSec);
    setBrahmosRequestSeq((s) => s + 1);
    showBanner('SUPERSONIC BRAHMOS STRIKE LAUNCHED!', 'info');
  }, [brahmosCooldown, loadProgress.ready, missionState, showBanner]);

  const handleKillFeed = useCallback(
    (event: string) => {
      setCombo((c) => {
        const next = Math.min(4, c + 1);
        setMaxCombo((m) => Math.max(m, next));
        return next;
      });
      if (comboTimeoutRef.current !== null) {
        window.clearTimeout(comboTimeoutRef.current);
      }
      comboTimeoutRef.current = window.setTimeout(() => {
        setCombo(1);
      }, 7000);
      showBanner(`HIT CONFIRMED · ${event}`, 'info');
      pushRadio(`BRAVO ZULU: ${event}`, 'success');
    },
    [pushRadio, showBanner]
  );

  const handleRestart = useCallback(
    (targetMissionId?: MissionId) => {
      const nextMission = targetMissionId ?? missionId;
      if (targetMissionId !== undefined) {
        setMissionId(targetMissionId);
      }
      victoryRecordedRef.current = false;
      setLatestRunId(null);
      setElapsedSeconds(0);
      setCooldowns(INITIAL_COOLDOWNS);
      setBrahmosCooldown(0);
      setCombo(1);
      setMaxCombo(1);
      setTelemetry({
        speedKnots: 0,
        headingDeg: 0,
        telegraph: 'IDLE',
        hullIntegrity: 100,
        dashCooldown: 0,
        dashMaxCooldown: 3.2,
        isDashing: false,
      });
      lastDispatchTextRef.current = '';
      setStatusBanner(null);
      setRadioToast(null);
      pushRadioDispatch(
        nextMission === 2 ? STORY.stage2.launchDispatch : STORY.dispatches.launch,
        'info'
      );
      setMissionState('active');
      setRestartToken((n) => n + 1);
    },
    [missionId, pushRadioDispatch]
  );

  const handleStartStage2 = useCallback(() => {
    handleRestart(2);
  }, [handleRestart]);

  const handleExitToMenu = useCallback(() => {
    victoryRecordedRef.current = false;
    setLatestRunId(null);
    setElapsedSeconds(0);
    setCooldowns(INITIAL_COOLDOWNS);
    setBrahmosCooldown(0);
    setCombo(1);
    setMaxCombo(1);
    setTelemetry({
      speedKnots: 0,
      headingDeg: 0,
      telegraph: 'IDLE',
      hullIntegrity: 100,
      dashCooldown: 0,
      dashMaxCooldown: 3.2,
      isDashing: false,
    });
    if (bannerTimeoutRef.current !== null) {
      window.clearTimeout(bannerTimeoutRef.current);
      bannerTimeoutRef.current = null;
    }
    if (radioToastTimeoutRef.current !== null) {
      window.clearTimeout(radioToastTimeoutRef.current);
      radioToastTimeoutRef.current = null;
    }
    lastDispatchTextRef.current = '';
    setStatusBanner(null);
    setRadioToast(null);
    setShowHowToPlay(false);
    setShowRecords(false);
    setMissionState('briefing');
    setRestartToken((n) => n + 1);
  }, []);

  const handleCallsignChange = useCallback(
    (raw: string) => {
      const upper = raw.toUpperCase().slice(0, 12);
      setCallsign(upper);
      if (latestRunId && upper.trim().length >= 3) {
        setLeaderboard(updateSortieCallsign(latestRunId, upper));
      }
    },
    [latestRunId]
  );

  // Record completed sortie to Top-5 localStorage leaderboard on Victory
  useEffect(() => {
    if (missionState !== 'victory') return;
    if (victoryRecordedRef.current) return;
    victoryRecordedRef.current = true;

    const medalCleanHull = telemetry.hullIntegrity > 75 && threats.mineHitsTaken === 0;
    const medalSpeedRun = elapsedSeconds < MISSION_BALANCE.speedRunThresholdSec;
    const medalCount = 1 + (medalCleanHull ? 1 : 0) + (medalSpeedRun ? 1 : 0);
    const rank: SortieRank = medalCount === 3 ? 'S' : medalCount === 2 ? 'A' : 'B';

    const { entries, newEntryId } = recordSortieRun(
      callsign,
      threats.score,
      elapsedSeconds,
      rank
    );
    setLeaderboard(entries);
    setLatestRunId(newEntryId);

    if (missionId === 1) {
      saveStage2Unlocked();
      setStage2Unlocked(true);
    }
  }, [
    missionState,
    missionId,
    callsign,
    threats.score,
    threats.mineHitsTaken,
    telemetry.hullIntegrity,
    elapsedSeconds,
  ]);

  // Auto-dismiss first-run micro-hint once player starts moving or firing
  useEffect(() => {
    if (!showFirstRunHint || missionState !== 'active') return;
    if (threats.shotsFired > 0 || telemetry.speedKnots > 3) {
      setShowFirstRunHint(false);
    }
  }, [showFirstRunHint, missionState, threats.shotsFired, telemetry.speedKnots]);

  // Clean up any active UI timeouts on unmount
  useEffect(() => {
    return () => {
      if (bannerTimeoutRef.current !== null) window.clearTimeout(bannerTimeoutRef.current);
      if (radioToastTimeoutRef.current !== null) window.clearTimeout(radioToastTimeoutRef.current);
      if (comboTimeoutRef.current !== null) window.clearTimeout(comboTimeoutRef.current);
    };
  }, []);

  // Stopwatch timer (counts up for S-Rank Speed Run scoring)
  useEffect(() => {
    if (!loadProgress.ready || missionState !== 'active') return;
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [loadProgress.ready, missionState]);

  // Cooldown tick (10 Hz)
  useEffect(() => {
    if (!loadProgress.ready || missionState !== 'active') return;
    const interval = window.setInterval(() => {
      setCooldowns((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const key of Object.keys(next) as CountermeasureId[]) {
          if (next[key] > 0) {
            next[key] = Math.max(0, Number((next[key] - 0.1).toFixed(1)));
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setBrahmosCooldown((prev) =>
        prev > 0 ? Math.max(0, Number((prev - 0.1).toFixed(1))) : 0
      );
    }, 100);
    return () => window.clearInterval(interval);
  }, [loadProgress.ready, missionState]);

  // Sync fullscreen state & auto-pause if the player switches tabs mid-mission
  useEffect(() => {
    const onFullscreenChange = () => {
      const activeFs = Boolean(document.fullscreenElement);
      setIsFullscreen(activeFs);
      if (!activeFs) {
        try {
          (
            navigator as Navigator & { keyboard?: { unlock?: () => void } }
          ).keyboard?.unlock?.();
        } catch {
          // Ignore unlock errors
        }
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        setMissionState((prev) => (prev === 'active' ? 'paused' : prev));
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Single centralized keyboard handler: [F11 / Alt+Enter] fullscreen, [ESC] priority (modals > active pause), [P] pause, [H] how-to-play, [V/T/M/R/1-4]
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === 'F11' || (e.altKey && e.key === 'Enter')) {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        // Priority 1: Close any open modal
        if (showHowToPlay || showRecords) {
          setShowHowToPlay(false);
          setShowRecords(false);
          return;
        }
        // Priority 2: Start Screen or Debrief -> do nothing
        if (missionState === 'briefing' || missionState === 'victory' || missionState === 'failed') {
          return;
        }
        // Priority 3: Active gameplay / paused -> toggle Pause
        togglePause();
        return;
      }

      const k = e.key.toLowerCase();
      if (k === 'p') {
        if (missionState === 'active' || missionState === 'paused') {
          togglePause();
        }
        return;
      }
      if (k === 'h' && missionState === 'briefing') {
        setShowHowToPlay((prev) => !prev);
        setShowRecords(false);
        return;
      }
      if (k === 'r' && (missionState === 'paused' || missionState === 'victory' || missionState === 'failed')) {
        handleRestart();
        return;
      }
      if (k === 'm') toggleMute();
      if (k === 'v') toggleCamera();
      if (k === 't') toggleTimeOfDay();
      if (k === '1') activateCountermeasure('ciws');
      if (k === '2') activateCountermeasure('ew');
      if (k === '3') activateCountermeasure('kavach');
      if (k === '4') activateCountermeasure('sonar');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    missionState,
    showHowToPlay,
    showRecords,
    handleRestart,
    toggleFullscreen,
    togglePause,
    toggleMute,
    toggleCamera,
    toggleTimeOfDay,
    activateCountermeasure,
  ]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#040911]">
      <ConvoyScene
        helm={helm}
        missionId={missionId}
        cameraMode={cameraMode}
        timeOfDay={timeOfDay}
        missionState={missionState}
        muted={muted}
        restartToken={restartToken}
        countermeasureRequest={countermeasureRequest}
        brahmosRequestSeq={brahmosRequestSeq}
        systemCue={systemCue}
        onRequestBrahMos={handleRequestBrahMos}
        onLoadProgress={handleLoadProgress}
        onPlayerDamage={handlePlayerDamage}
        onPlayerDestroyed={handlePlayerDestroyed}
        onMissionComplete={handleMissionComplete}
        onTelemetryUpdate={setTelemetry}
        onThreatUpdate={setThreats}
        onKillFeed={handleKillFeed}
        onRadioAlert={pushRadioDispatch}
      />

      <TacticalHud
        helm={helm}
        assetsReady={loadProgress.ready}
        missionId={missionId}
        cameraMode={cameraMode}
        timeOfDay={timeOfDay}
        missionState={missionState}
        muted={muted}
        elapsedSeconds={elapsedSeconds}
        cooldowns={cooldowns}
        brahmosCooldown={brahmosCooldown}
        telemetry={telemetry}
        threats={threats}
        combo={combo}
        maxCombo={maxCombo}
        radioLog={radioLog}
        radioToast={radioToast}
        statusBanner={statusBanner}
        leaderboard={leaderboard}
        callsign={callsign}
        latestRunId={latestRunId}
        showFirstRunHint={showFirstRunHint}
        onDismissFirstRunHint={() => setShowFirstRunHint(false)}
        onCallsignChange={handleCallsignChange}
        stage2Unlocked={stage2Unlocked}
        onSelectMission={setMissionId}
        onStartStage2={handleStartStage2}
        onDeployFleet={handleDeployFleet}
        onToggleCamera={toggleCamera}
        onToggleTimeOfDay={toggleTimeOfDay}
        onToggleMute={toggleMute}
        onTogglePause={togglePause}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        showRecords={showRecords}
        setShowRecords={setShowRecords}
        showHowToPlay={showHowToPlay}
        setShowHowToPlay={setShowHowToPlay}
        onActivateCountermeasure={activateCountermeasure}
        onRequestBrahMos={handleRequestBrahMos}
        onRestart={() => handleRestart()}
        onExitToMenu={handleExitToMenu}
      />

      {!loadProgress.ready && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#040911]/92 backdrop-blur-md">
          <div className="hud-panel rounded-[3px] p-6 w-96 text-center space-y-3">
            <div className="text-[11px] font-mono tracking-[0.24em] text-[#38BDF8] uppercase">
              WESTERN NAVAL COMMAND
            </div>
            <h2 className="font-display text-4xl font-bold tracking-[0.12em] text-[#E6EDF3]">
              OPERATION SANKALP
            </h2>

            {loadProgress.error ? (
              <p className="text-xs font-mono text-rose-400">{loadProgress.error}</p>
            ) : (
              <>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-all duration-300"
                    style={{
                      width: `${Math.round((loadProgress.loaded / loadProgress.total) * 100)}%`,
                    }}
                  />
                </div>
                <p className="text-[11px] font-mono text-sky-300/80 uppercase">
                  LOADING FLEET ASSETS ({loadProgress.loaded}/{loadProgress.total}) ·{' '}
                  {loadProgress.currentAsset}
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

export default App;
