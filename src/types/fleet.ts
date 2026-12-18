export type CameraMode = 'tactical' | 'bridge' | 'sea-level';
export type TimeOfDayMode = 'daylight' | 'sunset';
export type MissionState = 'briefing' | 'active' | 'paused' | 'victory' | 'failed';
export type MissionId = 1 | 2;
export type MissionStep = 1 | 2 | 3;
export type SectorNumber = 1 | 2 | 3;
export type CountermeasureId = 'ciws' | 'ew' | 'kavach' | 'sonar';
export type TelegraphOrder = 'BOOST' | 'FLANK' | 'FULL' | 'HALF' | 'IDLE' | 'REV';

export interface CountermeasureSpec {
  id: CountermeasureId;
  key: string;
  name: string;
  shortLabel: string;
  cooldownSec: number;
  subtitle: string;
  tooltip: string;
}

export const COUNTERMEASURES: CountermeasureSpec[] = [
  {
    id: 'ciws',
    key: '1',
    name: 'AK-630 CIWS',
    shortLabel: 'CIWS',
    cooldownSec: 5,
    subtitle: 'ANTI-DRONE BURST',
    tooltip: 'Rapid anti-drone & boat rotary fire',
  },
  {
    id: 'ew',
    key: '2',
    name: 'DRDO EW JAMMER',
    shortLabel: 'JAMMER',
    cooldownSec: 8,
    subtitle: '4s DEFLECTION',
    tooltip: 'Deflects incoming missiles & drones for 4s',
  },
  {
    id: 'kavach',
    key: '3',
    name: 'KAVACH CHAFF',
    shortLabel: 'CHAFF',
    cooldownSec: 7,
    subtitle: 'BREAK LOCK-ON',
    tooltip: 'Breaks enemy missile lock with flare cloud',
  },
  {
    id: 'sonar',
    key: '4',
    name: 'SONAR PING',
    shortLabel: 'SONAR',
    cooldownSec: 6,
    subtitle: '5s MINE REVEAL',
    tooltip: 'Reveals submerged mines with red rings for 5s',
  },
];

export interface RadarBlip {
  dx: number;
  dz: number;
  kind: 'usv' | 'missile' | 'drone' | 'mine' | 'boss' | 'buoy' | 'tanker';
}

export interface RadarSnapshot {
  playerYaw: number;
  blips: RadarBlip[];
}

export interface RadioMessage {
  id: number;
  text: string;
  tone: 'info' | 'alert' | 'success';
}

export interface ThreatSummary {
  minesRevealed: number;
  usvActive: number;
  missilesActive: number;
  dronesActive: number;
  missileLockWarning: boolean;
  minefieldWarning: boolean;
  nearestMineDistance: number;
  neutralizedCount: number;
  targetsRemaining: number;
  score: number;
  shotsFired: number;
  shotsHit: number;
  sectorNumber: SectorNumber;
  missionStep: MissionStep;
  objectiveText: string;
  patrolKills: number;
  patrolTotal: number;
  buoyKills: number;
  buoyTotal: number;
  brahmosCharge: number;
  bossShieldActive: boolean;
  bossHealthPercent: number | null;
  bossShieldPercent: number | null;
  brahmosReady: boolean;
  mineHitsTaken: number;
  missionComplete: boolean;
  convoyAlive?: number;
  convoyTotal?: number;
  convoyHullPercent?: number;
  escortProgress?: number;
  radar: RadarSnapshot;
}

export interface PlayerTelemetry {
  speedKnots: number;
  headingDeg: number;
  telegraph: TelegraphOrder;
  hullIntegrity: number;
  dashCooldown: number;
  dashMaxCooldown: number;
  isDashing: boolean;
}

export interface LoadProgress {
  loaded: number;
  total: number;
  currentAsset: string;
  ready: boolean;
  error?: string;
}
