/**
 * Centralized gameplay & mission pacing constants for Operation Sankalp ("Break the Blockade").
 * Target full-mission duration for a skilled player: ~1:30 to 2:15.
 */
export const MISSION_BALANCE = {
  // Player primary 76mm gun & thermal cadence
  primaryFireCooldownSec: 0.28,
  primaryShellDamage: 12,
  gunHeatPerShot: 0.135,
  gunCoolPerSec: 0.36,
  gunOverheatLockSec: 1.5,

  // BrahMos supersonic missile
  brahmosCooldownSec: 9.0,
  brahmosBossDamage: 192, // ~40% of Mother-Craft 480 HP (finisher, not 1-shot)
  brahmosAoeDamage: 120,

  // Step 1: Patrol Line (~35-45s)
  patrolWave1Count: 3,
  patrolWave2Count: 2,
  patrolTotal: 5,
  patrolBoatHp: 72, // 6 primary hits (72 / 12)
  patrolBoatSpeed: 28,
  patrolFireIntervalSec: 3.4,
  patrolProjectileSpeed: 135,
  patrolProjectileDamage: 7,
  step1DroneCount: 2,

  // Step 2: Relay Buoys & Minefield (~35-45s)
  buoyCount: 3,
  buoyHp: 120, // 10 primary hits (120 / 12)
  buoyZPositions: [-900, -1020, -1140] as const,
  mineClustersPerBuoy: 8,
  step2MaxDrones: 4,
  step2DroneIntervalSec: 8.5,
  step2MissileIntervalSec: 9.5,

  // Step 3: Mother-Craft Boss (~40-50s)
  bossZ: -1520,
  bossHp: 480, // 40 primary hits, or Phase A + Phase B + BrahMos finisher
  bossPhaseBFraction: 0.5,
  bossPhaseAFireIntervalSec: 3.5,
  bossPhaseBFireIntervalSec: 2.2,
  bossPhaseADroneIntervalSec: 10.0,
  bossPhaseBDroneIntervalSec: 7.5,

  // Debrief & Medals
  speedRunThresholdSec: 135, // 02:15
} as const;
