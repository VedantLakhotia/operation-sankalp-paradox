import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  Circle,
  HelpCircle,
  Lock,
  LogOut,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Shield,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SonarRadar } from './SonarRadar';
import { MISSION_BALANCE } from '../game/balance';
import { STORY } from '../game/story';
import type { LeaderboardEntry } from '../game/leaderboard';
import {
  COUNTERMEASURES,
  type CameraMode,
  type CountermeasureId,
  type MissionId,
  type MissionState,
  type PlayerTelemetry,
  type RadioMessage,
  type ThreatSummary,
  type TimeOfDayMode,
} from '../types/fleet';

interface TacticalHudProps {
  assetsReady: boolean;
  helm: React.RefObject<Set<string>>;
  missionId: MissionId;
  cameraMode: CameraMode;
  timeOfDay: TimeOfDayMode;
  missionState: MissionState;
  muted: boolean;
  elapsedSeconds: number;
  cooldowns: Record<CountermeasureId, number>;
  brahmosCooldown: number;
  telemetry: PlayerTelemetry;
  threats: ThreatSummary;
  combo: number;
  maxCombo: number;
  radioLog: RadioMessage[];
  radioToast: RadioMessage | null;
  statusBanner: { text: string; tone: 'info' | 'warn' } | null;
  leaderboard: LeaderboardEntry[];
  callsign: string;
  latestRunId: string | null;
  showFirstRunHint: boolean;
  onDismissFirstRunHint: () => void;
  onCallsignChange: (val: string) => void;
  stage2Unlocked: boolean;
  onSelectMission: (id: MissionId) => void;
  onStartStage2: () => void;
  onDeployFleet: () => void;
  onToggleCamera: () => void;
  onToggleTimeOfDay: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  showRecords: boolean;
  setShowRecords: React.Dispatch<React.SetStateAction<boolean>>;
  showHowToPlay: boolean;
  setShowHowToPlay: React.Dispatch<React.SetStateAction<boolean>>;
  onActivateCountermeasure: (id: CountermeasureId) => void;
  onRequestBrahMos: () => void;
  onRestart: () => void;
  onExitToMenu: () => void;
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.max(0, seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const SortieLeaderboardTable: React.FC<{
  entries: LeaderboardEntry[];
  latestRunId: string | null;
}> = ({ entries, latestRunId }) => (
  <div className="rounded-[6px] bg-[#070d17]/90 border border-slate-400/20 p-3.5 font-ui tabular">
    <div className="flex items-center justify-between border-b border-slate-400/15 pb-2 mb-2.5">
      <span className="font-display text-xl font-bold tracking-[0.08em] text-[#E6EDF3] leading-none">
        TOP 5 SORTIE RECORDS
      </span>
      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#38BDF8]/10 border border-[#38BDF8]/25 text-[#38BDF8] tracking-wider">
        LOCAL LOG
      </span>
    </div>

    {/* Column Headers */}
    <div className="grid grid-cols-[32px_1fr_48px_64px_72px] items-center px-2.5 pb-1.5 text-[10px] font-semibold text-slate-400 tracking-wider uppercase">
      <span>#</span>
      <span>CALLSIGN</span>
      <span className="text-center">RANK</span>
      <span className="text-right">TIME</span>
      <span className="text-right">SCORE</span>
    </div>

    <div className="space-y-1.5">
      {entries.map((entry, idx) => {
        const isLatest = latestRunId !== null && entry.id === latestRunId;
        const rankNumColor =
          idx === 0
            ? 'text-[#F59E0B]'
            : idx === 1
              ? 'text-slate-200'
              : idx === 2
                ? 'text-amber-600'
                : 'text-slate-500';
        return (
          <div
            key={entry.id}
            className={`grid grid-cols-[32px_1fr_48px_64px_72px] items-center px-2.5 py-1.5 rounded-[4px] text-xs ${
              isLatest
                ? 'bg-[#38BDF8]/15 border border-[#38BDF8]/50 text-[#E6EDF3]'
                : 'bg-slate-900/55 border border-slate-400/10 text-slate-200'
            }`}
          >
            <span className={`font-bold ${isLatest ? 'text-[#38BDF8]' : rankNumColor}`}>
              #{idx + 1}
            </span>
            <div className="flex items-center gap-2 min-w-0 pr-2">
              <span className={`truncate font-semibold ${isLatest ? 'text-[#38BDF8]' : 'text-[#E6EDF3]'}`}>
                {entry.callsign}
              </span>
              {entry.isBenchmark && (
                <span className="shrink-0 text-[9px] font-medium px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-400 tracking-wide">
                  BENCHMARK
                </span>
              )}
            </div>
            <span className="text-center font-bold text-[#F59E0B]">{entry.rank}</span>
            <span className="text-right text-slate-300">{formatTimer(entry.timeSec)}</span>
            <span className={`text-right font-bold ${isLatest ? 'text-[#38BDF8]' : 'text-[#E6EDF3]'}`}>
              {entry.score}
            </span>
          </div>
        );
      })}
    </div>
  </div>
);

const ControlsReferenceGrid: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  if (compact) {
    return (
      <div className="grid grid-cols-2 gap-2 text-left font-ui text-[11px]">
        <div className="rounded-[4px] bg-slate-900/65 border border-slate-400/15 px-2.5 py-2 space-y-1.5">
          <div className="text-[9px] font-semibold text-slate-400 tracking-wider uppercase">
            Helm &amp; Combat
          </div>
          <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-slate-200">
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#38BDF8]">WASD</kbd>
              <span>Steer</span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#38BDF8]">SPACE</kbd>
              <span>Dash</span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">LMB</kbd>
              <span>Gun</span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#F59E0B]">F</kbd>
              <span>BrahMos</span>
            </span>
          </div>
        </div>
        <div className="rounded-[4px] bg-slate-900/65 border border-slate-400/15 px-2.5 py-2 space-y-1.5">
          <div className="text-[9px] font-semibold text-slate-400 tracking-wider uppercase">
            Systems &amp; Keys
          </div>
          <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-slate-200">
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#38BDF8]">1–4</kbd>
              <span>Systems</span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">V</kbd>
              <span>Cam</span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">T</kbd>
              <span>Optics</span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">R</kbd>
              <span>Restart</span>
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-left font-ui text-xs">
      <div className="rounded-[5px] bg-slate-900/65 border border-slate-400/15 px-3 py-2.5 space-y-1.5">
        <div className="text-[10px] font-semibold text-[#38BDF8] tracking-wider uppercase">
          Movement / Steering
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-slate-200">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#38BDF8]">WASD / Arrows</kbd>
            <span>Helm &amp; Throttle</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#38BDF8]">SPACE</kbd>
            <span>Evasive Dash</span>
          </span>
        </div>
      </div>

      <div className="rounded-[5px] bg-slate-900/65 border border-slate-400/15 px-3 py-2.5 space-y-1.5">
        <div className="text-[10px] font-semibold text-[#F59E0B] tracking-wider uppercase">
          Aim &amp; Attack
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-slate-200">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">Mouse</kbd>
            <span>Aim</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">LMB</kbd>
            <span>76mm Cannon</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#F59E0B]">RMB / F</kbd>
            <span>BrahMos Strike</span>
          </span>
        </div>
      </div>

      <div className="rounded-[5px] bg-slate-900/65 border border-slate-400/15 px-3 py-2.5 space-y-1.5">
        <div className="text-[10px] font-semibold text-slate-400 tracking-wider uppercase">
          Systems &amp; Utility
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-slate-200">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#38BDF8]">1–4</kbd>
            <span>CIWS / Jammer / Chaff / Sonar</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">V</kbd>
            <span>Cam</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">T</kbd>
            <span>Optics</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">M</kbd>
            <span>Mute</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">ESC/P</kbd>
            <span>Pause</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-[#E6EDF3]">R</kbd>
            <span>Restart</span>
          </span>
        </div>
      </div>
    </div>
  );
};

export const TacticalHud: React.FC<TacticalHudProps> = ({
  assetsReady,
  helm,
  missionId,
  cameraMode,
  timeOfDay,
  missionState,
  muted,
  elapsedSeconds,
  cooldowns,
  brahmosCooldown,
  telemetry,
  threats,
  combo,
  maxCombo: _maxCombo,
  radioLog: _radioLog,
  radioToast,
  statusBanner,
  leaderboard,
  callsign,
  latestRunId,
  showFirstRunHint,
  onDismissFirstRunHint,
  onCallsignChange,
  stage2Unlocked,
  onSelectMission,
  onStartStage2,
  onDeployFleet,
  onToggleCamera,
  onToggleTimeOfDay,
  onToggleMute,
  onTogglePause,
  isFullscreen,
  onToggleFullscreen,
  showRecords,
  setShowRecords,
  showHowToPlay,
  setShowHowToPlay,
  onActivateCountermeasure,
  onRequestBrahMos,
  onRestart,
  onExitToMenu,
}) => {
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [mobileNoticeDismissed, setMobileNoticeDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 950px), (pointer: coarse)');
    const sync = () => setIsMobileDevice(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const hullBarColor =
    telemetry.hullIntegrity > 60
      ? 'bg-[#38BDF8]'
      : telemetry.hullIntegrity > 30
        ? 'bg-[#F59E0B]'
        : 'bg-[#EF4444]';

  const medalBlockade = missionState === 'victory';
  const medalCleanHull =
    missionState === 'victory' && telemetry.hullIntegrity > 75 && threats.mineHitsTaken === 0;
  const medalSpeedRun =
    missionState === 'victory' && elapsedSeconds < MISSION_BALANCE.speedRunThresholdSec;
  const medalCount =
    (medalBlockade ? 1 : 0) + (medalCleanHull ? 1 : 0) + (medalSpeedRun ? 1 : 0);
  const overallRank = medalCount === 3 ? 'S' : medalCount === 2 ? 'A' : 'B';

  const dashCooldownFrac =
    telemetry.dashMaxCooldown > 0
      ? Math.min(1, telemetry.dashCooldown / telemetry.dashMaxCooldown)
      : 0;
  const brahmosCdFrac = Math.min(1, brahmosCooldown / MISSION_BALANCE.brahmosCooldownSec);

  return (
    <div className="hud-root pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 select-none font-tactical">
      {/* TOP EDGE: HULL/BRAHMOS (LEFT) + OBJECTIVE PANEL (CENTER) + RADAR (RIGHT) */}
      {missionState !== 'briefing' && (
      <div className="space-y-1.5">
        <header className="relative flex items-start justify-between gap-2">
          {/* TOP-LEFT: INS KOLKATA HULL + BRAHMOS CHARGE */}
          <div className="hud-top-left pointer-events-auto backdrop-blur-[6px] bg-[#070b12]/80 border border-slate-400/20 rounded-[3px] px-3 py-2 w-56 space-y-1.5 font-mono">
            <div className="flex items-center justify-between text-[10px] tracking-wider">
              <span className="text-[#E6EDF3] font-semibold">INS KOLKATA · D63</span>
              <span className="text-[#38BDF8] font-bold">{telemetry.hullIntegrity}%</span>
            </div>
            <div className="h-1 bg-slate-800/90 overflow-hidden rounded-[1px]">
              <div
                className={`h-full ${hullBarColor} transition-all duration-200`}
                style={{ width: `${telemetry.hullIntegrity}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[10px] tracking-wider pt-0.5">
              <span
                className={
                  threats.brahmosReady
                    ? 'text-[#F59E0B] font-bold animate-pulse'
                    : 'text-slate-300'
                }
              >
                {threats.brahmosReady ? '[F] BRAHMOS LOCK' : 'BRAHMOS CHARGE'}
              </span>
              <span className="text-[#F59E0B] font-bold">{threats.brahmosCharge}%</span>
            </div>
            <div className="h-1 bg-slate-800/90 overflow-hidden rounded-[1px]">
              <div
                className={`h-full transition-all duration-300 ${
                  threats.brahmosReady ? 'bg-[#EF4444] animate-pulse' : 'bg-[#F59E0B]'
                }`}
                style={{ width: `${threats.brahmosCharge}%` }}
              />
            </div>
          </div>

          {/* TOP-CENTER: COMPACT SINGLE-LINE OBJECTIVE PILL */}
          <div className="hud-top-center flex flex-col items-center gap-1">
            <div className="hud-objective-bar pointer-events-auto backdrop-blur-[6px] bg-[#070b12]/82 border border-slate-400/20 rounded-[3px] px-3.5 py-1.5 flex items-center gap-2.5 text-[11px] font-mono">
              <span className="hud-objective-title font-display text-base font-bold text-[#E6EDF3] tracking-[0.05em] leading-none whitespace-nowrap">
                <span className="hud-key text-[#38BDF8]">OBJECTIVE · </span>
                {threats.objectiveText}
              </span>
            </div>

            {/* STAGE 2: CONVOY INTEGRITY & ESCORT PROGRESS */}
            {missionId === 2 && missionState === 'active' && (
              <div className="backdrop-blur-[6px] bg-[#070b12]/85 border border-[#38BDF8]/35 rounded-[3px] px-3 py-1 flex items-center gap-3 text-[10px] font-mono whitespace-nowrap">
                <span className="text-[#E6EDF3] font-bold">
                  CONVOY:{' '}
                  <span className="text-[#38BDF8]">
                    {threats.convoyAlive ?? 2}/{threats.convoyTotal ?? 2} TANKERS
                  </span>{' '}
                  ({threats.convoyHullPercent ?? 100}%)
                </span>
                <span className="h-3 w-px bg-slate-500/30" />
                <span className="text-[#E6EDF3] font-bold">
                  ESCORT PROGRESS:{' '}
                  <span className="text-emerald-400">{threats.escortProgress ?? 0}%</span>
                </span>
                <div className="w-20 h-1.5 bg-slate-800/90 overflow-hidden rounded-[1px]">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-200"
                    style={{ width: `${threats.escortProgress ?? 0}%` }}
                  />
                </div>
              </div>
            )}

            {/* MOTHER-CRAFT BOSS HEALTH BAR (ACTIVE IN FLAGSHIP PHASE OR CLOSE RANGE) */}
            {(() => {
              const bossBlip = threats.radar.blips.find((b) => b.kind === 'boss');
              const bossInCloseRange = bossBlip ? Math.hypot(bossBlip.dx, bossBlip.dz) < 700 : false;
              const showBossBar =
                threats.bossHealthPercent !== null &&
                missionState === 'active' &&
                (threats.missionStep === 3 || bossInCloseRange);
              if (!showBossBar) return null;
              return (
                <div className="hud-boss-bar backdrop-blur-[6px] bg-[#070b12]/85 border border-[#EF4444]/40 rounded-[3px] px-3 py-1 flex items-center gap-2.5 w-80 text-[10px] font-mono">
                  <span className="font-bold text-[#EF4444] tracking-wider whitespace-nowrap flex items-center gap-1">
                    {threats.bossShieldActive && <Shield className="w-3 h-3 text-[#38BDF8]" />}
                    FLAGSHIP
                  </span>
                  <div className="flex-1 h-1.5 bg-slate-800/90 overflow-hidden rounded-[1px]">
                    <div
                      className={`h-full transition-all duration-200 ${
                        threats.bossShieldActive ? 'bg-[#38BDF8]' : 'bg-[#EF4444]'
                      }`}
                      style={{ width: `${threats.bossHealthPercent}%` }}
                    />
                  </div>
                  <span className="text-[#E6EDF3] font-bold whitespace-nowrap">
                    {threats.bossShieldActive ? 'SHIELDED' : `${threats.bossHealthPercent}%`}
                  </span>
                </div>
              );
            })()}
          </div>

          {/* TOP-RIGHT: COMPACT UTILITY + TIMER STRIP ABOVE RADAR */}
          <div className="hud-top-right flex flex-col items-end gap-1.5">
            <div className="hud-utility-strip pointer-events-auto backdrop-blur-[6px] bg-[#070b12]/80 border border-slate-400/20 rounded-[3px] px-2.5 py-1 flex items-center gap-2 text-[10px] font-mono whitespace-nowrap">
              <span className="font-bold text-[#E6EDF3] hidden sm:inline">{threats.score}</span>
              {combo > 1 && (
                <span className="border border-[#F59E0B]/60 bg-[#F59E0B]/15 rounded-[2px] px-1 py-0.5 text-[9px] font-bold text-[#F59E0B]">
                  x{combo}
                </span>
              )}
              <span className="font-bold text-[#38BDF8]">{formatTimer(elapsedSeconds)}</span>
              <span className="h-3.5 w-px bg-slate-500/25" />
              <button
                type="button"
                onClick={onToggleMute}
                title="Mute / Unmute Audio (M)"
                className="inline-flex items-center gap-1 text-[#E6EDF3]/80 hover:text-[#E6EDF3] transition cursor-pointer"
              >
                {muted ? (
                  <VolumeX className="w-3.5 h-3.5 text-[#EF4444]" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                )}
                <span className="text-slate-400">M</span>
              </button>
              <button
                type="button"
                onClick={onToggleTimeOfDay}
                title="Toggle Dusk / Day Optics (T)"
                className="inline-flex items-center gap-1 text-[#E6EDF3]/80 hover:text-[#E6EDF3] transition cursor-pointer"
              >
                <Sun className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                <span className="text-slate-400">T</span>
              </button>
              <button
                type="button"
                onClick={onToggleCamera}
                title="Cycle Camera (V)"
                className="inline-flex items-center gap-1 text-[#E6EDF3]/80 hover:text-[#E6EDF3] transition cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span className="hidden md:inline text-[#E6EDF3]">
                  {cameraMode === 'tactical'
                    ? 'CHASE'
                    : cameraMode === 'bridge'
                      ? 'BRIDGE'
                      : 'OVW'}
                </span>
                <span className="text-slate-400">V</span>
              </button>
              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen (F11)' : 'Maximize / Fullscreen (F11)'}
                className="inline-flex items-center gap-1 text-[#E6EDF3]/80 hover:text-[#E6EDF3] transition cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 text-[#E6EDF3]" />
                )}
              </button>
              {missionState === 'active' && (
                <button
                  type="button"
                  onClick={onTogglePause}
                  title="Pause Mission (ESC / P)"
                  className="inline-flex items-center gap-1 text-[#E6EDF3]/80 hover:text-[#E6EDF3] transition cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5 text-[#E6EDF3]" />
                  <span className="text-slate-400">ESC</span>
                </button>
              )}
            </div>
            <SonarRadar radar={threats.radar} />
            {threats.missileLockWarning && missionState === 'active' && (
              <div className="backdrop-blur-[6px] bg-[#1a080c]/85 border border-[#EF4444]/70 rounded-[3px] px-2.5 py-1 flex items-center gap-1.5 text-[10px] font-mono font-bold text-[#EF4444] animate-pulse">
                <AlertTriangle className="w-3 h-3" />
                <span>MISSILE LOCK</span>
              </div>
            )}
          </div>
        </header>

        {/* COMPACT TACTICAL CONFIRMATION TOAST */}
        {statusBanner && missionState === 'active' && (
          <div className="flex justify-center -mt-0.5 pointer-events-none">
            <div
              className={`backdrop-blur-[6px] rounded-[2px] px-2 py-0.5 text-[9px] leading-tight font-mono font-semibold tracking-widest border ${
                statusBanner.tone === 'warn'
                  ? 'bg-[#181006]/80 border-[#F59E0B]/45 text-[#F59E0B]'
                  : 'bg-[#070b12]/75 border-[#38BDF8]/30 text-[#E6EDF3]'
              }`}
            >
              {statusBanner.text}
            </div>
          </div>
        )}
      </div>
      )}

      {/* BOTTOM EDGE: RADIO SUBTITLE STRIP + FIRST-RUN MICRO-HINT + COMPACT TACTICAL WEAPON BAY */}
      {missionState !== 'briefing' && (
      <footer className="flex flex-col items-center gap-1.5">
        {/* SINGLE NON-BLOCKING RADIO DISPATCH SUBTITLE STRIP ABOVE WEAPON DOCK */}
        {radioToast && missionState === 'active' && (
          <div
            key={radioToast.id}
            className="hud-radio-strip flex justify-center pointer-events-none"
          >
            <div
              className={`backdrop-blur-[6px] rounded-[3px] px-3.5 py-1.5 max-w-[560px] flex items-center gap-2 text-[11px] font-mono border ${
                radioToast.tone === 'alert'
                  ? 'bg-[#17090c]/85 border-[#EF4444]/50 text-[#E6EDF3]'
                  : radioToast.tone === 'success'
                    ? 'bg-[#071512]/85 border-[#38BDF8]/50 text-[#E6EDF3]'
                    : 'bg-[#070b12]/85 border-slate-400/30 text-[#E6EDF3]'
              }`}
            >
              <Radio
                className={`w-3.5 h-3.5 shrink-0 ${
                  radioToast.tone === 'alert' ? 'text-[#EF4444]' : 'text-[#38BDF8]'
                }`}
              />
              <span>{radioToast.text}</span>
            </div>
          </div>
        )}
        {missionState === 'active' && (
          <div className="helm pointer-events-auto">
            {[['w', 'Ahead', '▲'], ['a', 'Port', '◀︎'], ['d', 'Starboard', '▶︎'], ['s', 'Astern', '▼']].map(([key, label, arrow]) => (
              <button key={key} type="button" aria-label={label}
                onPointerDown={e => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  helm.current.add(key);
                }}
                onLostPointerCapture={() => helm.current.delete(key)}
                onPointerCancel={() => helm.current.delete(key)}
              >
                {arrow}
              </button>
            ))}
          </div>
        )}
        {missionState === 'active' && showFirstRunHint && (
          <div className="pointer-events-auto backdrop-blur-[6px] bg-[#070b12]/80 border border-[#38BDF8]/35 rounded-[2px] px-3 py-1 flex items-center gap-2.5 text-[10px] font-mono text-[#E6EDF3]">
            <span>
              <span className="text-[#38BDF8] font-bold">TIP:</span> WASD to steer · Left-Click to fire 76mm Cannon · Sink Patrol Boats
            </span>
            <button
              type="button"
              onClick={onDismissFirstRunHint}
              title="Dismiss hint"
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
        <div className="hud-weapon-dock pointer-events-auto backdrop-blur-[6px] bg-[#070b12]/82 border border-slate-400/20 rounded-[3px] px-2 py-1.5 flex items-center gap-1.5 text-[10px] font-mono whitespace-nowrap">
          {/* TELEGRAPH / SPEED */}
          <span className="hud-telegraph-pill px-2 py-1 bg-slate-900/80 border border-slate-400/15 rounded-[2px] text-[#E6EDF3] font-semibold">
            {telemetry.telegraph} · {telemetry.speedKnots.toFixed(0)} KTS
          </span>

          {/* SPACE DASH */}
          <button type="button" onClick={() => helm.current.add('dash')}
            className="relative overflow-hidden px-2 py-1 bg-slate-900/80 border border-[#38BDF8]/30 rounded-[2px] text-[#38BDF8] font-bold">
            {dashCooldownFrac > 0 && (
              <div
                className="absolute inset-y-0 left-0 bg-[#38BDF8]/15"
                style={{ width: `${(1 - dashCooldownFrac) * 100}%` }}
              />
            )}
            <span className="relative">
              {telemetry.dashCooldown > 0
                ? `DASH ${telemetry.dashCooldown.toFixed(1)}s`
                : <><span className="hud-key">SPACE </span>DASH</>}
            </span>
          </button>

          <span className="hud-telegraph-sep h-4 w-px bg-slate-500/25 mx-0.5" />

          {/* [1]-[4] COUNTERMEASURES */}
          {COUNTERMEASURES.map((cm) => {
            const cd = cooldowns[cm.id] ?? 0;
            const cdFrac = Math.min(1, cd / cm.cooldownSec);
            const ready = cd <= 0 && missionState === 'active';

            return (
              <button
                key={cm.id}
                type="button"
                onClick={() => onActivateCountermeasure(cm.id)}
                title={cm.tooltip}
                className={`relative overflow-hidden rounded-[2px] px-2.5 py-1 border transition cursor-pointer ${
                  ready
                    ? 'border-slate-400/30 bg-slate-900/80 hover:border-[#38BDF8]/70 hover:bg-[#38BDF8]/15 text-[#E6EDF3]'
                    : 'border-slate-600/25 bg-slate-950/70 text-slate-400'
                }`}
              >
                {cd > 0 && (
                  <div
                    className="absolute inset-y-0 left-0 bg-[#38BDF8]/20"
                    style={{ width: `${(1 - cdFrac) * 100}%` }}
                  />
                )}
                <span className="relative font-bold">
                  <span className="hud-key text-[#38BDF8]">[{cm.key}]</span> {cm.shortLabel}
                  {cd > 0 ? ` ${cd.toFixed(0)}s` : ''}
                </span>
              </button>
            );
          })}

          {/* [F] BRAHMOS */}
          <button
            type="button"
            onClick={onRequestBrahMos}
            title="Right-Click or F: Supersonic BrahMos Strike"
            className={`relative overflow-hidden rounded-[2px] px-2.5 py-1 border transition cursor-pointer ${
              missionState !== 'active' || brahmosCooldown > 0
                ? 'border-slate-600/25 bg-slate-950/70 text-slate-400'
                : threats.brahmosReady
                  ? 'border-[#EF4444] bg-[#EF4444]/25 text-[#E6EDF3] animate-pulse'
                  : 'border-[#F59E0B]/60 bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 text-[#F59E0B]'
            }`}
          >
            {brahmosCooldown > 0 && (
              <div
                className="absolute inset-y-0 left-0 bg-[#F59E0B]/20"
                style={{ width: `${(1 - brahmosCdFrac) * 100}%` }}
              />
            )}
            <span className="relative font-bold">
              <span className="hud-key">[F] </span>BRAHMOS
              {brahmosCooldown > 0 && ` ${brahmosCooldown.toFixed(0)}s`}
            </span>
          </button>
        </div>
      </footer>
      )}

      {/* FULL-BLEED CINEMATIC TITLE SCREEN (LEFT-ALIGNED CONSOLE LAYOUT, NO MODAL CARD) */}
      {assetsReady && missionState === 'briefing' && (
        <div className="briefing pointer-events-auto fixed inset-0 z-20 flex flex-col justify-between bg-gradient-to-r from-[#04080f]/94 via-[#04080f]/62 via-40% to-transparent px-8 py-8 md:px-14 md:py-12">
          <div className="flex items-center justify-between gap-4">
            <div className="font-ui text-[11px] font-semibold tracking-[0.26em] text-[#38BDF8] uppercase">
              WESTERN NAVAL COMMAND • STRAIT OF HORMUZ
            </div>
            <div className="inline-flex items-center gap-1 rounded-[6px] bg-[#0a121e]/85 backdrop-blur-[10px] border border-[#94c5ff]/20 p-1 shrink-0">
              <button
                type="button"
                onClick={onToggleMute}
                title={muted ? 'Unmute Audio (M)' : 'Mute Audio (M)'}
                className="rounded-[4px] hover:bg-slate-800/80 p-1.5 text-[#E6EDF3] inline-flex items-center justify-center transition cursor-pointer"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-[#EF4444]" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[#38BDF8]" />
                )}
              </button>
              <span className="h-4 w-px bg-slate-500/25" />
              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen (F11)' : 'Maximize / Fullscreen (F11)'}
                className="rounded-[4px] hover:bg-slate-800/80 px-2.5 py-1.5 font-ui text-[11px] font-semibold tracking-wider text-[#E6EDF3] inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                )}
                <span className="hidden sm:inline">{isFullscreen ? 'EXIT FULLSCREEN' : 'MAXIMIZE'}</span>
              </button>
            </div>
          </div>

          <div className="w-[410px] max-w-full space-y-5">
            <div className="space-y-1.5">
              <div className="font-ui text-xs font-semibold tracking-[0.22em] text-[#F59E0B] uppercase">
                {missionId === 2 ? STORY.stage2.title : 'STAGE 1: BREAK THE BLOCKADE'}
              </div>
              <h1 className="font-display text-6xl md:text-7xl font-bold tracking-[0.08em] text-[#E6EDF3] leading-[0.9] uppercase">
                OPERATION SANKALP
              </h1>
              <p className="font-ui text-sm font-normal text-slate-200/85 tracking-normal">
                {missionId === 2
                  ? STORY.stage2.tagline
                  : 'INS Kolkata (D63) — Reopen the Strait of Hormuz.'}
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onSelectMission(1)}
                  className={`rounded-[5px] border px-3 py-2 font-ui text-[11px] font-semibold tracking-wider transition cursor-pointer whitespace-nowrap ${
                    missionId === 1
                      ? 'bg-[#38BDF8]/20 border-[#38BDF8]/85 text-[#E6EDF3]'
                      : 'bg-[#0a121e]/75 border-slate-400/20 text-slate-400 hover:border-slate-300/40 hover:text-[#E6EDF3]'
                  }`}
                >
                  STAGE 1 · BLOCKADE
                </button>
                <button
                  type="button"
                  onClick={() => onSelectMission(2)}
                  title={
                    stage2Unlocked
                      ? 'Stage 2: Convoy Escort'
                      : 'Preview Stage 2 (Complete Stage 1 to unlock)'
                  }
                  className={`rounded-[5px] border px-3 py-2 font-ui text-[11px] font-semibold tracking-wider transition inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    missionId === 2
                      ? 'bg-[#38BDF8]/20 border-[#38BDF8]/85 text-[#E6EDF3]'
                      : 'bg-[#0a121e]/75 border-slate-400/20 text-slate-400 hover:border-slate-300/40 hover:text-[#E6EDF3]'
                  }`}
                >
                  {!stage2Unlocked && <Lock className="w-3 h-3 text-[#F59E0B] shrink-0" />}
                  <span>STAGE 2 · CONVOY ESCORT</span>
                </button>
              </div>

              {(() => {
                const stageLocked = missionId === 2 && !stage2Unlocked;
                return (
                  <button
                    type="button"
                    disabled={stageLocked}
                    onClick={onDeployFleet}
                    className={`w-full rounded-[5px] border px-6 py-2.5 font-display text-2xl font-bold tracking-[0.14em] flex items-center justify-center gap-2.5 transition whitespace-nowrap ${
                      stageLocked
                        ? 'bg-slate-900/80 border-slate-500/35 text-slate-400 cursor-not-allowed'
                        : 'bg-[#38BDF8]/25 hover:bg-[#38BDF8]/35 border-[#38BDF8]/90 text-[#E6EDF3] cursor-pointer'
                    }`}
                  >
                    {stageLocked ? (
                      <>
                        <Lock className="w-4 h-4 text-[#F59E0B] shrink-0" />
                        <span>COMPLETE STAGE 1 TO UNLOCK</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current text-[#38BDF8]" />
                        <span>LAUNCH MISSION</span>
                      </>
                    )}
                  </button>
                );
              })()}

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowHowToPlay(true);
                    setShowRecords(false);
                  }}
                  className="h-9 rounded-[5px] bg-[#0a121e]/80 hover:bg-slate-800/85 border border-slate-400/25 px-2.5 font-ui text-[11px] font-semibold tracking-wider text-[#E6EDF3] inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                  <span>HOW TO PLAY</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowRecords(true);
                    setShowHowToPlay(false);
                  }}
                  className="h-9 rounded-[5px] bg-[#0a121e]/80 hover:bg-slate-800/85 border border-slate-400/25 px-2.5 font-ui text-[11px] font-semibold tracking-wider text-[#E6EDF3] inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <Award className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                  <span>RECORDS</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleTimeOfDay}
                  className="h-9 rounded-[5px] bg-[#0a121e]/80 hover:bg-slate-800/85 border border-slate-400/25 px-2.5 font-ui text-[11px] font-semibold tracking-wider text-[#E6EDF3] inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <Sun className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                  <span>{timeOfDay === 'daylight' ? 'DAY' : 'DUSK'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="font-ui text-[11px] font-medium text-slate-200/85 tracking-[0.09em]">
            WASD: MOVE &nbsp;·&nbsp; MOUSE: AIM &amp; FIRE &nbsp;·&nbsp; SPACE: DASH &nbsp;·&nbsp; 1–4: SYSTEMS &nbsp;·&nbsp; F: BRAHMOS &nbsp;·&nbsp; M: MUTE &nbsp;·&nbsp; ESC: PAUSE
          </div>
        </div>
      )}

      {/* MOBILE NOTICE SIGN: RECOMMENDED ON DESKTOP / LAPTOP + PLAY ANYWAY */}
      {assetsReady && missionState === 'briefing' && isMobileDevice && !mobileNoticeDismissed && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#04080f]/84 backdrop-blur-[6px] p-4">
          <div className="modal-glass border-t-2 border-t-[#F59E0B] w-full max-w-sm rounded-[8px] p-5 space-y-3.5 text-center">
            <div className="font-ui text-[10px] font-semibold tracking-[0.22em] text-[#F59E0B] uppercase flex items-center justify-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>COMMAND NOTICE</span>
            </div>
            <h2 className="font-display text-3xl font-bold tracking-[0.08em] text-[#E6EDF3] leading-none">
              BEST ON DESKTOP OR LAPTOP
            </h2>
            <p className="font-ui text-xs text-slate-300 leading-relaxed">
              Operation Sankalp is designed for a larger screen with precision mouse aiming and keyboard controls. Touch controls are enabled if you continue.
            </p>
            <button
              type="button"
              onClick={() => setMobileNoticeDismissed(true)}
              className="w-full h-10 rounded-[5px] bg-[#38BDF8]/25 hover:bg-[#38BDF8]/35 border border-[#38BDF8]/85 font-display text-xl font-bold tracking-[0.14em] text-[#E6EDF3] flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current text-[#38BDF8]" />
              <span>PLAY ANYWAY</span>
            </button>
          </div>
        </div>
      )}

      {/* CENTERED MODAL: RECORDS */}
      {assetsReady && missionState === 'briefing' && showRecords && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#04080f]/75 backdrop-blur-[6px] p-4">
          <div className="modal-glass border-t-2 border-t-[#F59E0B] w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-[8px] p-5 space-y-4">
            <div className="flex items-center justify-between gap-4 border-b border-slate-400/15 pb-3">
              <div>
                <div className="font-ui text-[10px] font-semibold tracking-[0.2em] text-[#F59E0B] uppercase">
                  WESTERN NAVAL COMMAND
                </div>
                <h2 className="font-display text-3xl font-bold tracking-[0.08em] text-[#E6EDF3] leading-none mt-0.5">
                  SORTIE RECORDS
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowRecords(false)}
                className="rounded-[5px] bg-slate-900/80 hover:bg-slate-800 border border-slate-400/25 px-3 py-1.5 font-ui text-[11px] font-semibold text-slate-300 hover:text-[#E6EDF3] inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                <span>CLOSE [ESC]</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <SortieLeaderboardTable entries={leaderboard} latestRunId={latestRunId} />
          </div>
        </div>
      )}

      {/* CENTERED MODAL: MISSION BRIEFING & HOW TO PLAY (2-COLUMN) */}
      {assetsReady && missionState === 'briefing' && showHowToPlay && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#04080f]/75 backdrop-blur-[6px] p-4">
          <div className="modal-glass border-t-2 border-t-[#F59E0B] w-full max-w-3xl max-h-[90dvh] overflow-y-auto rounded-[8px] p-5 md:p-6 space-y-4">
            <div className="flex items-center justify-between gap-4 border-b border-slate-400/15 pb-3">
              <div>
                <div className="font-ui text-[10px] font-semibold tracking-[0.2em] text-[#F59E0B] uppercase">
                  WESTERN NAVAL COMMAND · TACTICAL GUIDE
                </div>
                <h2 className="font-display text-3xl font-bold tracking-[0.08em] text-[#E6EDF3] leading-none mt-0.5">
                  MISSION BRIEFING &amp; HOW TO PLAY
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowHowToPlay(false)}
                className="rounded-[5px] bg-slate-900/80 hover:bg-slate-800 border border-slate-400/25 px-3 py-1.5 font-ui text-[11px] font-semibold text-slate-300 hover:text-[#E6EDF3] inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                <span>CLOSE [ESC]</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              {/* Left Column: Briefing & 3-Step Loop */}
              <div className="space-y-3">
                <div className="rounded-[5px] bg-slate-900/60 border border-slate-400/15 border-l-2 border-l-[#38BDF8] p-3.5 space-y-2.5 font-ui text-xs text-slate-200 leading-relaxed">
                  <div>
                    <div className="text-[10px] font-semibold text-[#F59E0B] tracking-wider uppercase">
                      Situation
                    </div>
                    <div>{STORY.briefing.situation}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold text-[#38BDF8] tracking-wider uppercase">
                      Vessel
                    </div>
                    <div>{STORY.briefing.vessel}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold text-slate-300 tracking-wider uppercase">
                      Mission Aim
                    </div>
                    <div>{STORY.briefing.missionAim}</div>
                  </div>
                </div>

                <div className="rounded-[5px] bg-slate-900/65 border border-slate-400/15 p-3.5 font-ui text-xs space-y-2">
                  <div className="text-[10px] font-semibold text-[#F59E0B] tracking-wider uppercase">
                    3-Step Mission Loop
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-200">
                    <span className="shrink-0 w-5 h-5 rounded-full bg-[#38BDF8]/15 border border-[#38BDF8]/50 text-[#38BDF8] text-[10px] font-bold flex items-center justify-center">
                      1
                    </span>
                    <span>Sink Patrol Boats &amp; Drones to charge BrahMos.</span>
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-200">
                    <span className="shrink-0 w-5 h-5 rounded-full bg-[#38BDF8]/15 border border-[#38BDF8]/50 text-[#38BDF8] text-[10px] font-bold flex items-center justify-center">
                      2
                    </span>
                    <span>
                      Ping mines (<strong className="text-[#38BDF8]">[4]</strong>) &amp; destroy Relay Buoys to drop Flagship shield.
                    </span>
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-200">
                    <span className="shrink-0 w-5 h-5 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/50 text-[#F59E0B] text-[10px] font-bold flex items-center justify-center">
                      3
                    </span>
                    <span>
                      Break Flagship below 50% &amp; finish with <strong className="text-[#F59E0B]">[F] BRAHMOS</strong>.
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Column: Controls */}
              <ControlsReferenceGrid />
            </div>
          </div>
        </div>
      )}

      {/* PAUSE OVERLAY */}
      {missionState === 'paused' && (
        <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-[#04080f]/75 backdrop-blur-[6px] p-4">
          <div className="modal-glass border-t-2 border-t-[#38BDF8] rounded-[8px] p-5 w-full max-w-md max-h-[90dvh] overflow-y-auto text-center space-y-4">
            <div>
              <div className="font-ui text-[10px] font-semibold tracking-[0.22em] text-[#38BDF8] uppercase">
                WESTERN NAVAL COMMAND
              </div>
              <h2 className="font-display text-4xl font-bold tracking-[0.1em] text-[#E6EDF3] leading-none mt-1">
                MISSION PAUSED
              </h2>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={onTogglePause}
                className="w-full h-10 rounded-[5px] bg-[#38BDF8]/25 hover:bg-[#38BDF8]/35 border border-[#38BDF8]/85 font-ui text-xs font-bold tracking-widest text-[#E6EDF3] inline-flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current text-[#38BDF8]" />
                <span>RESUME MISSION</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onRestart}
                  className="h-9 rounded-[5px] bg-slate-900/80 hover:bg-slate-800 border border-slate-400/25 font-ui text-xs font-semibold tracking-wider text-[#E6EDF3] inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>RESTART</span>
                </button>
                <button
                  type="button"
                  onClick={onExitToMenu}
                  className="h-9 rounded-[5px] bg-slate-900/80 hover:bg-[#EF4444]/15 border border-slate-400/25 hover:border-[#EF4444]/50 font-ui text-xs font-semibold tracking-wider text-slate-300 hover:text-[#EF4444] inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>EXIT TO MENU</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 font-ui text-[11px] font-medium">
              <button
                type="button"
                onClick={onToggleMute}
                className={`h-8 rounded-[4px] border px-2 inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  !muted
                    ? 'bg-[#38BDF8]/12 border-[#38BDF8]/40 text-[#E6EDF3]'
                    : 'bg-slate-900/75 border-slate-400/20 text-slate-400 hover:text-[#E6EDF3]'
                }`}
              >
                {muted ? (
                  <VolumeX className="w-3.5 h-3.5 text-[#EF4444]" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                )}
                <span>{muted ? 'MUTED' : 'SOUND ON'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleTimeOfDay}
                className="h-8 rounded-[4px] bg-slate-900/75 hover:bg-slate-800 border border-slate-400/25 px-2 text-[#E6EDF3] inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <Sun className="w-3.5 h-3.5 text-[#F59E0B]" />
                <span>{timeOfDay === 'daylight' ? 'DAY' : 'DUSK'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleFullscreen}
                className={`h-8 rounded-[4px] border px-2 inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  isFullscreen
                    ? 'bg-[#38BDF8]/12 border-[#38BDF8]/40 text-[#E6EDF3]'
                    : 'bg-slate-900/75 hover:bg-slate-800 border-slate-400/25 text-[#E6EDF3]'
                }`}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                )}
                <span>{isFullscreen ? 'WINDOWED' : 'MAXIMIZE'}</span>
              </button>
            </div>

            <ControlsReferenceGrid compact />
          </div>
        </div>
      )}

      {/* MISSION DEBRIEF OVERLAY */}
      {(missionState === 'victory' || missionState === 'failed') && (
        <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-[#04080f]/78 backdrop-blur-[6px] p-4">
          <div
            className={`modal-glass border-t-2 rounded-[8px] p-5 w-full max-w-lg max-h-[90dvh] overflow-y-auto text-center space-y-3.5 ${
              missionState === 'victory' ? 'border-t-[#F59E0B]' : 'border-t-[#EF4444]'
            }`}
          >
            <div>
              <div
                className={`inline-block font-ui text-[10px] font-semibold tracking-[0.2em] uppercase px-2.5 py-0.5 rounded ${
                  missionState === 'victory'
                    ? 'bg-[#38BDF8]/10 text-[#38BDF8] border border-[#38BDF8]/25'
                    : 'bg-[#EF4444]/10 text-[#EF4444] border border-[#EF4444]/25'
                }`}
              >
                WESTERN NAVAL COMMAND · DEBRIEF
              </div>
              <h2 className="font-display text-4xl font-bold tracking-[0.1em] text-[#E6EDF3] leading-none mt-2">
                {missionState === 'victory'
                  ? missionId === 2
                    ? STORY.stage2.victoryTitle
                    : STORY.debrief.victoryTitle
                  : STORY.debrief.defeatTitle}
              </h2>
            </div>

            {missionState === 'victory' ? (
              <p className="font-ui text-xs text-slate-200/90">
                {missionId === 2 ? STORY.stage2.victoryOutcome : STORY.debrief.victoryOutcome}
              </p>
            ) : (
              <div className="space-y-1 font-ui">
                <div className="text-xs font-semibold text-[#F59E0B]">
                  {missionId === 2 && (threats.convoyAlive ?? 1) === 0
                    ? STORY.stage2.defeatConvoyLost
                    : STORY.debrief.phaseLabels[threats.missionStep]}
                </div>
                <p className="text-xs text-slate-300">{STORY.debrief.defeatRadio}</p>
              </div>
            )}

            {missionState === 'victory' && (
              <div className="inline-flex items-center gap-2.5 rounded-[5px] bg-[#F59E0B]/15 border border-[#F59E0B]/50 px-3.5 py-1 font-display text-xl font-bold text-[#F59E0B] tracking-widest tabular">
                <span>RANK {overallRank}</span>
                <span className="text-slate-400 text-sm">·</span>
                <span className="font-ui text-xs font-semibold">{formatTimer(elapsedSeconds)}</span>
              </div>
            )}

            <div className="rounded-[6px] bg-slate-900/65 border border-slate-400/15 p-3 space-y-2 text-left font-ui text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[#E6EDF3]">
                  {medalBlockade ? (
                    <CheckCircle2 className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-600 shrink-0" />
                  )}
                  <span className="font-semibold">BLOCKADE BROKEN</span>
                </span>
                <span className="text-[11px] text-slate-400 whitespace-nowrap">Complete 3-step mission</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[#E6EDF3]">
                  {medalCleanHull ? (
                    <CheckCircle2 className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-600 shrink-0" />
                  )}
                  <span className="font-semibold">CLEAN HULL</span>
                </span>
                <span className="text-[11px] text-slate-400 whitespace-nowrap">&gt;75% hull &amp; 0 mine hits</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[#E6EDF3]">
                  {medalSpeedRun ? (
                    <CheckCircle2 className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-600 shrink-0" />
                  )}
                  <span className="font-semibold">SPEED RUN</span>
                </span>
                <span className="text-[11px] text-slate-400 whitespace-nowrap">Cleared under 02:15</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 font-ui tabular">
              <div className="rounded-[5px] bg-slate-900/65 border border-slate-400/15 py-2.5 px-2">
                <div className="text-[10px] font-semibold text-slate-400 tracking-wider">SCORE</div>
                <div className="text-lg font-bold text-[#38BDF8] mt-0.5">{threats.score}</div>
              </div>
              <div className="rounded-[5px] bg-slate-900/65 border border-slate-400/15 py-2.5 px-2">
                <div className="text-[10px] font-semibold text-slate-400 tracking-wider">ACCURACY</div>
                <div className="text-lg font-bold text-[#E6EDF3] mt-0.5">
                  {threats.shotsFired > 0
                    ? `${Math.round((threats.shotsHit / threats.shotsFired) * 100)}%`
                    : '0%'}
                </div>
              </div>
              <div className="rounded-[5px] bg-slate-900/65 border border-slate-400/15 py-2.5 px-2">
                <div className="text-[10px] font-semibold text-slate-400 tracking-wider">HULL</div>
                <div className="text-lg font-bold text-[#38BDF8] mt-0.5">
                  {telemetry.hullIntegrity}%
                </div>
              </div>
            </div>

            {missionState === 'victory' && (
              <div className="space-y-2.5 text-left">
                <div className="flex items-center justify-between gap-2 rounded-[5px] bg-slate-900/65 border border-slate-400/15 px-3 py-2 font-ui text-xs">
                  <label htmlFor="sortie-callsign" className="text-[10px] font-semibold text-slate-400 tracking-wider">
                    CALLSIGN
                  </label>
                  <input
                    id="sortie-callsign"
                    type="text"
                    value={callsign}
                    minLength={3}
                    maxLength={12}
                    onChange={(e) => onCallsignChange(e.target.value)}
                    placeholder="COMMANDER"
                    className="bg-transparent text-right font-ui font-bold text-[#38BDF8] tracking-wider outline-none border-b border-slate-600 focus:border-[#38BDF8] w-36 uppercase"
                  />
                </div>
                <SortieLeaderboardTable entries={leaderboard} latestRunId={latestRunId} />
              </div>
            )}

            {missionState === 'victory' && missionId === 1 && (
              <button
                type="button"
                onClick={onStartStage2}
                className="w-full h-10 rounded-[5px] bg-[#F59E0B]/20 hover:bg-[#F59E0B]/30 border border-[#F59E0B]/75 font-ui text-xs font-bold tracking-widest text-[#F59E0B] flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>NEXT: STAGE 2 — CONVOY ESCORT</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <button
                type="button"
                onClick={onRestart}
                className="h-10 rounded-[5px] bg-[#38BDF8]/25 hover:bg-[#38BDF8]/35 border border-[#38BDF8]/80 font-ui text-xs font-bold tracking-wider text-[#E6EDF3] inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{missionState === 'victory' ? 'PLAY AGAIN' : STORY.debrief.defeatButton}</span>
              </button>
              <button
                type="button"
                onClick={onExitToMenu}
                className="h-10 rounded-[5px] bg-slate-900/80 hover:bg-[#EF4444]/15 border border-slate-400/25 hover:border-[#EF4444]/50 font-ui text-xs font-semibold tracking-wider text-slate-300 hover:text-[#EF4444] inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>EXIT TO MENU</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
