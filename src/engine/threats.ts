import { hull, separation } from './hulls';
import * as THREE from 'three';
import { FleetAssetManager } from './assetManager';
import { createShipWake, WakeHandle } from './wakes';
import { NavalAudioEngine } from './audio';
import { MISSION_BALANCE } from '../game/balance';
import { STORY } from '../game/story';
import type {
  CountermeasureId,
  MissionId,
  MissionStep,
  RadarBlip,
  ThreatSummary,
} from '../types/fleet';

export interface TankerTarget {
  id: string;
  mesh: THREE.Group;
  integrity: number;
  destroyed: boolean;
  worldPos: THREE.Vector3;
  damagePoints: THREE.Vector3[];
  fireLight?: THREE.PointLight;
}

interface MineEntity {
  id: number;
  group: THREE.Group;
  ring: THREE.Mesh;
  revealed: boolean;
  x: number;
  z: number;
  driftX: number;
  driftZ: number;
  phase: number;
}

interface UsvEntity {
  id: number;
  group: THREE.Group;
  wake: WakeHandle;
  x: number;
  z: number;
  speed: number;
  hp: number;
  maxHp: number;
  targetId: string;
  bobPhase: number;
  strafeSign: number;
  fireTimer: number;
}

interface EnemyProjectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
}

interface MissileEntity {
  id: number;
  group: THREE.Group;
  trail: THREE.Line;
  trailPositions: Float32Array;
  pos: THREE.Vector3;
  speed: number;
  targetId: string;
  cruiseAlt: number;
  divertedTo: THREE.Vector3 | null;
}

interface DroneEntity {
  id: number;
  group: THREE.Group;
  pos: THREE.Vector3;
  state: 'loiter' | 'dive' | 'scrambled';
  loiterTimer: number;
  orbitAngle: number;
  orbitRadius: number;
  orbitCenterZOffset: number;
  targetId: string;
  speed: number;
  hp: number;
  scrambleVel: THREE.Vector3;
}

interface BrahMosEntity {
  group: THREE.Group;
  trail: THREE.Line;
  trailPositions: Float32Array;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  targetType: 'boss' | 'buoy' | 'usv' | 'drone' | 'missile' | 'point';
  targetId: number;
  fallbackPos: THREE.Vector3;
}

interface BossCorvetteEntity {
  group: THREE.Group;
  shieldMesh: THREE.Mesh;
  muzzleGlow: THREE.Mesh;
  chargeRing: THREE.Mesh;
  alertRing: THREE.Mesh;
  wake: WakeHandle;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  fireTimer: number;
  droneTimer: number;
  flareTimer: number;
  phase: number;
  inPhaseB: boolean;
  dying: boolean;
  dyingTimer: number;
  deathBlastStep: number;
}

interface RelayBuoyEntity {
  id: number;
  group: THREE.Group;
  ring: THREE.Mesh;
  beacon: THREE.Mesh;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  phase: number;
}

interface TracerBolt {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

interface PlayerShell {
  mesh: THREE.Mesh;
  streak: THREE.Line;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
}

interface ExplosionEffect {
  group: THREE.Group;
  fireball: THREE.Mesh;
  core: THREE.Mesh;
  smoke: THREE.Mesh;
  shockwave: THREE.Mesh;
  debris: { mesh: THREE.Mesh; vel: THREE.Vector3 }[];
  age: number;
  duration: number;
}

interface DamageSmokeParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  isFire: boolean;
}

export class ThreatDirector {
  private scene: THREE.Scene;
  private assets: FleetAssetManager;
  private audio: NavalAudioEngine;
  private root = new THREE.Group();
  private nextId = 1;

  private mines: MineEntity[] = [];
  private usvs: UsvEntity[] = [];
  private missiles: MissileEntity[] = [];
  private drones: DroneEntity[] = [];
  private buoys: RelayBuoyEntity[] = [];
  private brahmosMissiles: BrahMosEntity[] = [];
  private bossCorvette: BossCorvetteEntity | null = null;
  private tracers: TracerBolt[] = [];
  private enemyProjectiles: EnemyProjectile[] = [];
  private playerShells: PlayerShell[] = [];
  private explosions: ExplosionEffect[] = [];
  private damageParticles: DamageSmokeParticle[] = [];
  private oilSlicks = new Map<string, THREE.Mesh>();
  private hitFlashes = new Map<THREE.Object3D, number>();

  // Countermeasure active states
  private ciwsTimer = 0;
  private ciwsFireAccum = 0;
  private ciwsAudioAccum = 0;

  private ewTimer = 0;
  private ewDome: THREE.Mesh;

  private kavachTimer = 0;
  private kavachGroup = new THREE.Group();
  private kavachDecoyPos = new THREE.Vector3();

  private sonarSweepTimer = 0;
  private sonarWave: THREE.Mesh;
  private sonarWaveOrigin = new THREE.Vector3();

  private missileTimer = 18;
  private droneTimer = 12;
  private smokeSpawnTimer = 0;
  private neutralizedCount = 0;
  private score = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private missionElapsed = 0;
  private scrapeCooldown = 0;

  // 3-Step "Break the Blockade" Mission State (and Stage 2 Convoy Escort)
  private missionId: MissionId = 1;
  private missionStep: MissionStep = 1;
  private escortWaveTimer = 12;
  private patrolKills = 0;
  private readonly patrolTotal = MISSION_BALANCE.patrolTotal;
  private patrolWave2Spawned = false;
  private buoyKills = 0;
  private readonly buoyTotal = MISSION_BALANCE.buoyCount;
  private brahmosCharge = 0;
  private mineHitsTaken = 0;
  private missionComplete = false;
  private lastPlayerZ = 0;

  // Shared geometries & materials
  private mineBodyGeo = new THREE.SphereGeometry(1.75, 14, 12);
  private mineHornGeo = new THREE.ConeGeometry(0.32, 0.9, 6);
  private mineMat = new THREE.MeshStandardMaterial({
    color: 0x15191e,
    roughness: 0.55,
    metalness: 0.65,
  });
  private mineRingGeo = new THREE.RingGeometry(2.5, 3.1, 24);

  private missileBodyGeo = new THREE.CylinderGeometry(0.55, 0.55, 7.5, 10);
  private missileNoseGeo = new THREE.ConeGeometry(0.55, 2.0, 10);
  private missileFlameGeo = new THREE.ConeGeometry(0.75, 3.6, 8);
  private missileBodyMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.7,
    roughness: 0.3,
  });
  private missileFlameMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });

  private explosionGeo = new THREE.SphereGeometry(1, 14, 12);
  private shockwaveGeo = new THREE.RingGeometry(0.75, 1.0, 28);
  private debrisGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
  private debrisMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.7,
    metalness: 0.4,
  });
  private tracerGeo = new THREE.BoxGeometry(0.35, 0.35, 6.5);
  private tracerMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  private shellGeo = new THREE.SphereGeometry(0.95, 8, 8);
  private shellMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
  private enemyProjGeo = new THREE.SphereGeometry(1.15, 8, 8);
  private enemyProjMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
  private bossProjGeo = new THREE.SphereGeometry(1.55, 8, 8);
  private bossProjMat = new THREE.MeshBasicMaterial({ color: 0xff4d1f });
  private scorchGeo = new THREE.CircleGeometry(6.5, 14);
  private scorchMat = new THREE.MeshBasicMaterial({
    color: 0x0b0e12,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private particleGeo = new THREE.SphereGeometry(1.4, 8, 8);
  private oilGeo = new THREE.CircleGeometry(28, 24);
  private oilMat = new THREE.MeshBasicMaterial({
    color: 0x070a0e,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });

  constructor(scene: THREE.Scene, assets: FleetAssetManager, audio: NavalAudioEngine) {
    this.scene = scene;
    this.assets = assets;
    this.audio = audio;
    this.root.name = 'ThreatDirector';
    this.scene.add(this.root);

    this.missileBodyGeo.rotateX(Math.PI / 2);
    this.missileNoseGeo.rotateX(-Math.PI / 2);
    this.missileFlameGeo.rotateX(Math.PI / 2);
    this.mineRingGeo.rotateX(-Math.PI / 2);
    this.oilGeo.rotateX(-Math.PI / 2);
    this.shockwaveGeo.rotateX(-Math.PI / 2);
    this.scorchGeo.rotateX(-Math.PI / 2);

    // EW Jammer translucent cyan dome
    const ewGeo = new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const ewMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.BackSide,
      uniforms: { time: { value: 0 }, strength: { value: 0 } },
      vertexShader: `
        varying float height;
        void main() {
          height = position.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying float height;
        uniform float time, strength;
        void main() {
          float ripple = pow(0.5 + 0.5 * cos(height * 36. - time * 5.), 10.);
          float rim = exp(-height * 45.);
          gl_FragColor = vec4(0.13, 0.82, 1., (rim + ripple * 0.32 + 0.04) * strength);
        }`,
    });
    this.ewDome = new THREE.Mesh(ewGeo, ewMat);
    this.ewDome.visible = false;
    this.root.add(this.ewDome);

    // P-8I Sonar Sweep expanding green wave
    const sweepGeo = new THREE.RingGeometry(0.88, 1.0, 48, 1, -Math.PI * 0.42, Math.PI * 0.84);
    sweepGeo.rotateX(-Math.PI / 2);
    sweepGeo.rotateY(Math.PI); // open toward -Z
    const sweepMat = new THREE.MeshBasicMaterial({
      color: 0x22ff88,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    this.sonarWave = new THREE.Mesh(sweepGeo, sweepMat);
    this.sonarWave.visible = false;
    this.root.add(this.sonarWave);

    // Kavach Chaff Decoy group
    this.kavachGroup.visible = false;
    this.root.add(this.kavachGroup);
  }

  /** Finds the closest active threat near a camera ray for crisp aim-assist + lead prediction. */
  findAimAssistTarget(ray: THREE.Ray): { pos: THREE.Vector3; vel: THREE.Vector3; label: string } | null {
    let bestPos: THREE.Vector3 | null = null;
    let bestVel = new THREE.Vector3();
    let bestLabel = '';
    let bestRayDist = 28;
    const tmp = new THREE.Vector3();

    if (this.bossCorvette) {
      tmp.set(this.bossCorvette.x, 7, this.bossCorvette.z);
      const d = ray.distanceToPoint(tmp);
      if (d < bestRayDist + 14) {
        bestRayDist = d;
        bestPos = tmp.clone();
        bestVel.set(Math.cos(this.bossCorvette.phase) * 14, 0, -14);
        bestLabel = 'CORVETTE';
      }
    }

    for (const b of this.buoys) {
      tmp.set(b.x, 4, b.z);
      const d = ray.distanceToPoint(tmp);
      if (d < bestRayDist + 8) {
        bestRayDist = d;
        bestPos = tmp.clone();
        bestVel.set(0, 0, 0);
        bestLabel = 'RELAY BUOY';
      }
    }
    for (const u of this.usvs) {
      tmp.set(u.x, 2.2, u.z);
      const d = ray.distanceToPoint(tmp);
      if (d < bestRayDist) {
        bestRayDist = d;
        bestPos = tmp.clone();
        const yaw = u.group.rotation.y;
        bestVel.set(-Math.sin(yaw) * u.speed, 0, -Math.cos(yaw) * u.speed);
        bestLabel = 'USV';
      }
    }
    for (const dr of this.drones) {
      if (dr.state === 'scrambled') continue;
      const d = ray.distanceToPoint(dr.pos);
      if (d < bestRayDist) {
        bestRayDist = d;
        bestPos = dr.pos.clone();
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(dr.group.quaternion);
        bestVel.copy(fwd).multiplyScalar(dr.speed);
        bestLabel = 'DRONE';
      }
    }
    for (const ms of this.missiles) {
      if (ms.divertedTo) continue;
      const d = ray.distanceToPoint(ms.pos);
      if (d < bestRayDist) {
        bestRayDist = d;
        bestPos = ms.pos.clone();
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(ms.group.quaternion);
        bestVel.copy(fwd).multiplyScalar(ms.speed);
        bestLabel = 'MISSILE';
      }
    }
    for (const m of this.mines) {
      if (!m.revealed) continue;
      tmp.set(m.x, 0.5, m.z);
      const d = ray.distanceToPoint(tmp);
      if (d < bestRayDist) {
        bestRayDist = d;
        bestPos = tmp.clone();
        bestVel.set(m.driftX, 0, m.driftZ);
        bestLabel = 'MINE';
      }
    }

    return bestPos ? { pos: bestPos, vel: bestVel, label: bestLabel } : null;
  }

  /** Returns active threats + attack targets for 60 FPS 2D tactical brackets & objective signposting. */
  getOverlayTargets(playerPos: THREE.Vector3, tankers: TankerTarget[]): {
    worldPos: THREE.Vector3;
    targetPos?: THREE.Vector3;
    label: string;
    dist: number;
    hpFrac?: number;
    isPrimaryObjective?: boolean;
  }[] {
    const out: {
      worldPos: THREE.Vector3;
      targetPos?: THREE.Vector3;
      label: string;
      dist: number;
      hpFrac?: number;
      isPrimaryObjective?: boolean;
    }[] = [];
    if (this.bossCorvette) {
      const p = new THREE.Vector3(this.bossCorvette.x, 14, this.bossCorvette.z);
      out.push({
        worldPos: p,
        label: this.missionStep < 3 ? 'FLAGSHIP [SHIELD]' : 'FLAGSHIP',
        dist: Math.round(p.distanceTo(playerPos)),
        hpFrac: Math.max(0, this.bossCorvette.hp / this.bossCorvette.maxHp),
        isPrimaryObjective: this.missionStep === 3,
      });
    }
    for (const b of this.buoys) {
      const p = new THREE.Vector3(b.x, 8, b.z);
      out.push({
        worldPos: p,
        label: 'BUOY',
        dist: Math.round(p.distanceTo(playerPos)),
        hpFrac: Math.max(0, b.hp / b.maxHp),
        isPrimaryObjective: this.missionStep === 2,
      });
    }
    for (const u of this.usvs) {
      const p = new THREE.Vector3(u.x, 5, u.z);
      const tgt = tankers.find((t) => t.id === u.targetId && !t.destroyed);
      out.push({
        worldPos: p,
        targetPos: tgt?.worldPos.clone(),
        label: 'BOAT',
        hpFrac: Math.max(0, u.hp / u.maxHp),
        dist: Math.round(p.distanceTo(playerPos)),
        isPrimaryObjective: this.missionStep === 1,
      });
    }
    for (const dr of this.drones) {
      if (dr.state === 'scrambled') continue;
      const tgt = tankers.find((t) => t.id === dr.targetId && !t.destroyed);
      out.push({
        worldPos: dr.pos.clone(),
        targetPos: dr.state === 'dive' ? tgt?.worldPos.clone() : undefined,
        label: 'DRONE',
        dist: Math.round(dr.pos.distanceTo(playerPos)),
      });
    }
    for (const ms of this.missiles) {
      if (ms.divertedTo) continue;
      const tgt = tankers.find((t) => t.id === ms.targetId && !t.destroyed);
      out.push({
        worldPos: ms.pos.clone(),
        targetPos: tgt?.worldPos.clone(),
        label: 'MISSILE',
        dist: Math.round(ms.pos.distanceTo(playerPos)),
      });
    }
    return out;
  }

  /** Fires a 76mm OTO Melara ballistic shell with glowing tracer streak. */
  firePlayerShell(muzzlePos: THREE.Vector3, targetPos: THREE.Vector3, silent = false): void {
    this.shotsFired += 1;
    const speed = 310;
    const toTarget = targetPos.clone().sub(muzzlePos);
    const dist = Math.max(10, toTarget.length());
    const flightTime = dist / speed;

    const vel = toTarget.divideScalar(flightTime);
    vel.y += 0.5 * 18 * flightTime;

    const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    mesh.position.copy(muzzlePos);
    this.root.add(mesh);

    const streakGeo = new THREE.BufferGeometry().setFromPoints([
      muzzlePos.clone(),
      muzzlePos.clone(),
    ]);
    const streakMat = new THREE.LineBasicMaterial({
      color: 0xffb703,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    const streak = new THREE.Line(streakGeo, streakMat);
    this.root.add(streak);

    this.playerShells.push({
      mesh,
      streak,
      pos: muzzlePos.clone(),
      prevPos: muzzlePos.clone(),
      vel,
      life: 3.0,
    });
    if (!silent) {
      this.audio.playDeckGun();
    }
  }

  /** Vertical-Launch Barak-8 SAM: intercepts the closest airborne drone or cruise missile. */
  fireBarakSam(launchPos: THREE.Vector3, onKillFeed?: (event: string) => void): boolean {
    let targetPos: THREE.Vector3 | null = null;
    let hitMissile: MissileEntity | null = null;
    let hitDrone: DroneEntity | null = null;
    let bestDist = Infinity;

    for (const ms of this.missiles) {
      if (ms.divertedTo) continue;
      const d = ms.pos.distanceTo(launchPos);
      if (d < bestDist) {
        bestDist = d;
        targetPos = ms.pos.clone();
        hitMissile = ms;
        hitDrone = null;
      }
    }
    for (const dr of this.drones) {
      if (dr.state === 'scrambled') continue;
      const d = dr.pos.distanceTo(launchPos);
      if (d < bestDist) {
        bestDist = d;
        targetPos = dr.pos.clone();
        hitDrone = dr;
        hitMissile = null;
      }
    }

    if (!targetPos) return false;

    // Draw instant smoky-cyan VLS intercept streak
    const mid = launchPos.clone().lerp(targetPos, 0.5);
    mid.y += 45;
    const curve = new THREE.QuadraticBezierCurve3(launchPos.clone(), mid, targetPos.clone());
    const pts = curve.getPoints(16);
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, depthWrite: false, opacity: 0.95 });
    const streak = new THREE.Line(geo, mat);
    this.root.add(streak);
    window.setTimeout(() => {
      geo.dispose();
      mat.dispose();
      this.root.remove(streak);
    }, 450);

    this.audio.playKavachPop();
    this.audio.playHitMarker();

    if (hitMissile) {
      this.neutralizedCount += 1;
      this.score += 250;
      this.spawnExplosion(hitMissile.pos.clone(), false);
      onKillFeed?.('+250 BARAK-8 MISSILE KILL');
      hitMissile.trail.geometry.dispose();
      (hitMissile.trail.material as THREE.Material).dispose();
      this.root.remove(hitMissile.group);
      this.root.remove(hitMissile.trail);
      this.missiles.splice(this.missiles.indexOf(hitMissile), 1);
    } else if (hitDrone) {
      this.neutralizedCount += 1;
      this.score += 200;
      this.spawnExplosion(hitDrone.pos.clone(), false);
      onKillFeed?.('+200 BARAK-8 DRONE KILL');
      this.root.remove(hitDrone.group);
      this.drones.splice(this.drones.indexOf(hitDrone), 1);
    }

    return true;
  }

  private spawnWaterSplash(pos: THREE.Vector3): void {
    this.audio.playWaterSplash();
    const group = new THREE.Group();
    group.position.set(pos.x, 0.2, pos.z);
    const fireMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      opacity: 0.7,
      side: THREE.DoubleSide,
    });

    const fireball = new THREE.Mesh(this.explosionGeo, fireMat);
    const core = new THREE.Mesh(this.explosionGeo, coreMat);
    const smoke = new THREE.Mesh(this.explosionGeo, smokeMat);
    smoke.position.y = 2.5;
    const shockwave = new THREE.Mesh(this.shockwaveGeo, ringMat);
    shockwave.position.y = 0.25;

    group.add(fireball, core, smoke, shockwave);
    this.root.add(group);
    this.explosions.push({
      group,
      fireball,
      core,
      smoke,
      shockwave,
      debris: [],
      age: 0,
      duration: 0.55,
    });
  }

  seedInitialThreats(anchorZ: number): void {
    if (this.missionId === 2) {
      // Stage 2: Convoy Escort — mines down the strait + initial patrol boats & harassing drones
      this.spawnPatrolBoat(-125, anchorZ - 360, MISSION_BALANCE.patrolBoatSpeed);
      this.spawnPatrolBoat(120, anchorZ - 460, MISSION_BALANCE.patrolBoatSpeed + 1);
      const dummyTarget: TankerTarget = {
        id: 'player',
        mesh: new THREE.Group(),
        integrity: 100,
        destroyed: false,
        worldPos: new THREE.Vector3(0, 0, anchorZ),
        damagePoints: [],
      };
      for (let i = 0; i < 2; i++) {
        this.spawnDrone(anchorZ - 320, [dummyTarget]);
      }
      for (const mz of [-500, -860, -1220]) {
        this.spawnMineCluster(mz, 6);
      }
      return;
    }

    // Step 1: Wave 1 (3 patrolling boats spread across front third of strait) + 2 harassing drones
    this.spawnStep1PatrolBoats(anchorZ);
    const dummyTarget: TankerTarget = {
      id: 'player',
      mesh: new THREE.Group(),
      integrity: 100,
      destroyed: false,
      worldPos: new THREE.Vector3(0, 0, anchorZ),
      damagePoints: [],
    };
    for (let i = 0; i < MISSION_BALANCE.step1DroneCount; i++) {
      this.spawnDrone(anchorZ - 260, [dummyTarget]);
    }

    // Step 2 minefield rings around Relay Buoy zone (further down the strait)
    for (const bz of MISSION_BALANCE.buoyZPositions) {
      this.spawnMineCluster(bz, MISSION_BALANCE.mineClustersPerBuoy);
    }

    // Step 3: Shielded Mother-Craft at far end of the strait
    this.spawnBossCorvette();
  }

  private spawnPatrolBoat(x: number, z: number, speed: number): void {
    z = Math.max(z, -1830);
    const asset = this.assets.instantiateNormalized('patrol', {
      targetLength: 28,
      draftFraction: 0.14,
    });
    const wake = createShipWake(asset.length, asset.beam, 0.34);
    asset.root.add(wake.mesh);
    asset.root.position.set(x, 0, z);
    this.root.add(asset.root);

    this.usvs.push({
      id: this.nextId++,
      group: asset.root,
      wake,
      x,
      z,
      speed,
      hp: MISSION_BALANCE.patrolBoatHp,
      maxHp: MISSION_BALANCE.patrolBoatHp,
      targetId: 'player',
      bobPhase: Math.random() * Math.PI * 2,
      strafeSign: Math.random() < 0.5 ? -1 : 1,
      fireTimer: 1.5 + Math.random() * 2.0,
    });
  }

  private spawnStep1PatrolBoats(anchorZ: number): void {
    const specs = [
      { x: -135, z: anchorZ - 280, speed: MISSION_BALANCE.patrolBoatSpeed },
      { x: 125, z: anchorZ - 400, speed: MISSION_BALANCE.patrolBoatSpeed + 2 },
      { x: -30, z: anchorZ - 520, speed: MISSION_BALANCE.patrolBoatSpeed + 1 },
    ];
    for (const sp of specs) {
      this.spawnPatrolBoat(sp.x, sp.z, sp.speed);
    }
  }

  private spawnPatrolWave2(playerZ: number): void {
    const baseZ = Math.min(playerZ - 260, -420);
    this.spawnPatrolBoat(-210, baseZ, MISSION_BALANCE.patrolBoatSpeed + 3);
    this.spawnPatrolBoat(210, baseZ - 90, MISSION_BALANCE.patrolBoatSpeed + 3);
  }

  private spawnRelayBuoys(): void {
    const specs = [
      { x: -140, z: MISSION_BALANCE.buoyZPositions[0] },
      { x: 145, z: MISSION_BALANCE.buoyZPositions[1] },
      { x: -105, z: MISSION_BALANCE.buoyZPositions[2] },
    ];
    const bodyGeo = new THREE.CylinderGeometry(3.2, 4.2, 11, 10);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.7,
      metalness: 0.6,
      roughness: 0.3,
    });
    const beaconGeo = new THREE.SphereGeometry(3.4, 12, 12);
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const ringGeo = new THREE.RingGeometry(12, 14.5, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });

    let remaining = specs.length;
    for (const sp of specs) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.y = 4.5;
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.y = 12.5;
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.6;
      group.add(body, beacon, ring);
      group.addEventListener('removed', () => {
        if (--remaining === 0) {
          for (const resource of [bodyGeo, bodyMat, beaconGeo, beaconMat, ringGeo, ringMat]) resource.dispose();
        }
      });
      group.position.set(sp.x, 0, sp.z);
      this.root.add(group);

      this.buoys.push({
        id: this.nextId++,
        group,
        ring,
        beacon,
        x: sp.x,
        z: sp.z,
        hp: MISSION_BALANCE.buoyHp,
        maxHp: MISSION_BALANCE.buoyHp,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  reset(convoyZ: number, missionId: MissionId = 1): void {
    for (const m of this.mines) this.root.remove(m.group);
    for (const b of this.buoys) this.root.remove(b.group);
    for (const u of this.usvs) {
      u.wake.dispose();
      this.root.remove(u.group);
    }
    for (const ms of this.missiles) {
      ms.trail.geometry.dispose();
      (ms.trail.material as THREE.Material).dispose();
      this.root.remove(ms.group);
      this.root.remove(ms.trail);
    }
    for (const d of this.drones) this.root.remove(d.group);
    for (const bm of this.brahmosMissiles) {
      bm.trail.geometry.dispose();
      (bm.trail.material as THREE.Material).dispose();
      this.root.remove(bm.group);
      this.root.remove(bm.trail);
    }
    if (this.bossCorvette) {
      this.bossCorvette.wake.dispose();
      this.root.remove(this.bossCorvette.group);
      this.bossCorvette = null;
    }
    for (const tr of this.tracers) this.root.remove(tr.mesh);
    for (const ep of this.enemyProjectiles) this.root.remove(ep.mesh);
    for (const sh of this.playerShells) {
      sh.streak.geometry.dispose();
      (sh.streak.material as THREE.Material).dispose();
      this.root.remove(sh.mesh);
      this.root.remove(sh.streak);
    }
    for (const ex of this.explosions) {
      (ex.fireball.material as THREE.Material).dispose();
      (ex.core.material as THREE.Material).dispose();
      (ex.smoke.material as THREE.Material).dispose();
      (ex.shockwave.material as THREE.Material).dispose();
      this.root.remove(ex.group);
    }
    for (const dp of this.damageParticles) {
      (dp.mesh.material as THREE.Material).dispose();
      this.root.remove(dp.mesh);
    }
    for (const slick of this.oilSlicks.values()) this.root.remove(slick);

    this.mines = [];
    this.usvs = [];
    this.missiles = [];
    this.drones = [];
    this.buoys = [];
    this.brahmosMissiles = [];
    this.tracers = [];
    this.enemyProjectiles = [];
    this.playerShells = [];
    this.explosions = [];
    this.damageParticles = [];
    this.oilSlicks.clear();
    this.hitFlashes.clear();

    this.ciwsTimer = 0;
    this.ewTimer = 0;
    this.kavachTimer = 0;
    this.sonarSweepTimer = 0;
    this.ewDome.visible = false;
    this.sonarWave.visible = false;
    this.kavachGroup.visible = false;

    this.missileTimer = 18;
    this.droneTimer = 12;
    this.neutralizedCount = 0;
    this.score = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.missionElapsed = 0;
    this.scrapeCooldown = 0;
    this.missionId = missionId;
    this.missionStep = 1;
    this.escortWaveTimer = 12;
    this.patrolKills = 0;
    this.patrolWave2Spawned = false;
    this.buoyKills = 0;
    this.brahmosCharge = 0;
    this.mineHitsTaken = 0;
    this.missionComplete = false;
    this.seedInitialThreats(convoyZ);
  }

  triggerCountermeasure(
    id: CountermeasureId,
    playerPos: THREE.Vector3,
    convoyZ: number
  ): void {
    switch (id) {
      case 'ciws':
        this.ciwsTimer = 3.5;
        this.ciwsFireAccum = 0;
        this.ciwsAudioAccum = 0;
        this.audio.playCiwsBurst();
        break;
      case 'ew':
        this.ewTimer = 5.0;
        this.ewDome.visible = true;
        this.ewDome.position.copy(playerPos);
        this.ewDome.scale.setScalar(20);
        this.audio.playEwJammer();
        break;
      case 'kavach': {
        this.kavachTimer = 6.0;
        // Auto-target closest incoming cruise missile to deploy decoy near its flight path
        let closestMissile: MissileEntity | null = null;
        let closestDist = Infinity;
        for (const ms of this.missiles) {
          if (ms.divertedTo) continue;
          const d = Math.hypot(ms.pos.x, ms.pos.z - convoyZ);
          if (d < closestDist) {
            closestDist = d;
            closestMissile = ms;
          }
        }
        if (closestMissile) {
          const offsetSide = closestMissile.pos.x >= 0 ? 95 : -95;
          this.kavachDecoyPos.set(offsetSide, 14, convoyZ - 80);
          closestMissile.divertedTo = this.kavachDecoyPos.clone();
        } else {
          this.kavachDecoyPos.set(playerPos.x + (playerPos.x < 0 ? -75 : 75), 14, convoyZ - 40);
        }
        this.buildKavachCloud(this.kavachDecoyPos);
        this.audio.playKavachPop();
        // Seduce any other active cruise missiles toward the chaff cloud
        for (const ms of this.missiles) {
          ms.divertedTo = this.kavachDecoyPos.clone();
        }
        break;
      }
      case 'sonar':
        this.sonarSweepTimer = 4.5;
        this.sonarWave.visible = true;
        this.sonarWaveOrigin.set(playerPos.x, 0.45, playerPos.z);
        this.sonarWave.position.copy(this.sonarWaveOrigin);
        this.sonarWave.scale.setScalar(15);
        this.audio.playSonarPing(true);
        break;
    }
  }

  /** Launches a supersonic VLS BrahMos missile locked onto the enemy nearest the cursor ray. */
  launchBrahMos(
    launchPos: THREE.Vector3,
    aimRay: THREE.Ray,
    fallbackPoint: THREE.Vector3
  ): boolean {
    let targetType: BrahMosEntity['targetType'] = 'point';
    let targetId = 0;
    let bestRayDist = 90;
    const tmp = new THREE.Vector3();

    if (this.bossCorvette) {
      tmp.set(this.bossCorvette.x, 8, this.bossCorvette.z);
      const d = aimRay.distanceToPoint(tmp);
      if (d < bestRayDist) {
        bestRayDist = d;
        targetType = 'boss';
      }
    }
    for (const b of this.buoys) {
      tmp.set(b.x, 4, b.z);
      const d = aimRay.distanceToPoint(tmp);
      if (d < bestRayDist) {
        bestRayDist = d;
        targetType = 'buoy';
        targetId = b.id;
      }
    }
    for (const u of this.usvs) {
      tmp.set(u.x, 2, u.z);
      const d = aimRay.distanceToPoint(tmp);
      if (d < bestRayDist) {
        bestRayDist = d;
        targetType = 'usv';
        targetId = u.id;
      }
    }
    for (const dr of this.drones) {
      if (dr.state === 'scrambled') continue;
      const d = aimRay.distanceToPoint(dr.pos);
      if (d < bestRayDist) {
        bestRayDist = d;
        targetType = 'drone';
        targetId = dr.id;
      }
    }
    for (const ms of this.missiles) {
      if (ms.divertedTo) continue;
      const d = aimRay.distanceToPoint(ms.pos);
      if (d < bestRayDist) {
        bestRayDist = d;
        targetType = 'missile';
        targetId = ms.id;
      }
    }

    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.75, 10.5, 10),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.25 })
    );
    body.rotation.x = Math.PI / 2;
    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.75, 2.6, 10),
      new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.6, roughness: 0.3 })
    );
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -6.5;
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(1.1, 5.5, 8),
      new THREE.MeshBasicMaterial({ color: 0xffaa33 })
    );
    flame.rotation.x = Math.PI / 2;
    flame.position.z = 7.2;
    group.add(body, nose, flame);
    group.addEventListener('removed', () => {
      for (const part of [body, nose, flame]) {
        part.geometry.dispose();
        part.material.dispose();
      }
    });
    group.position.copy(launchPos);
    this.root.add(group);

    const trailCount = 24;
    const trailPositions = new Float32Array(trailCount * 3);
    for (let i = 0; i < trailCount; i++) {
      trailPositions[i * 3] = launchPos.x;
      trailPositions[i * 3 + 1] = launchPos.y;
      trailPositions[i * 3 + 2] = launchPos.z;
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trailMat = new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, depthWrite: false, opacity: 1.0 });
    const trail = new THREE.Line(trailGeo, trailMat);
    this.root.add(trail);

    this.audio.playBrahMosLaunch();

    this.brahmosMissiles.push({
      group,
      trail,
      trailPositions,
      pos: launchPos.clone(),
      vel: new THREE.Vector3(0, 110, 0),
      age: 0,
      targetType,
      targetId,
      fallbackPos: fallbackPoint.clone(),
    });
    return true;
  }

  private spawnBossCorvette(): void {
    const asset = this.assets.instantiateNormalized('destroyer', {
      targetLength: 108,
      draftFraction: 0.14,
      yawOffset: Math.PI, // facing southward toward player
    });
    const wake = createShipWake(asset.length, asset.beam);
    wake.mesh.rotation.y = Math.PI;
    asset.root.add(wake.mesh);

    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(2.8, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xff2a2a })
    );
    beacon.position.set(0, 26, 0);
    const bossLight = new THREE.PointLight(0xff2a2a, 55, 140, 1.5);
    bossLight.position.set(0, 26, 0);

    // A continuous rim avoids subpixel wireframe shimmer at long range.
    const shieldGeo = new THREE.SphereGeometry(62, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58);
    const shieldMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 } },
      vertexShader: `
        varying vec3 n, eye;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.);
          n = normalMatrix * normal;
          eye = -view.xyz;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        varying vec3 n, eye;
        uniform float time;
        void main() {
          float rim = pow(1. - clamp(dot(normalize(n), normalize(eye)), 0., 1.), 2.);
          gl_FragColor = vec4(0.12, 0.75, 1., 0.09 + rim * (0.62 + 0.1 * sin(time * 2.)));
        }`,
    });
    const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    shieldMesh.position.set(0, -2, 0);

    // Pre-salvo telegraph muzzle glow & charge ring (bow/deck facing player)
    const muzzleGlow = new THREE.Mesh(
      new THREE.SphereGeometry(4.2, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xffaa33, transparent: true, depthWrite: false, opacity: 0.9 })
    );
    muzzleGlow.position.set(0, 11, 34);
    muzzleGlow.visible = false;

    const chargeRing = new THREE.Mesh(
      new THREE.RingGeometry(4.5, 6.8, 24),
      new THREE.MeshBasicMaterial({
        color: 0xff5a1f,
        transparent: true,
        depthWrite: false,
        opacity: 0.85,
        side: THREE.DoubleSide,
      })
    );
    chargeRing.position.set(0, 11, 34);
    chargeRing.visible = false;

    // Phase B enraged pulsing alert ring around hull
    const alertRing = new THREE.Mesh(
      new THREE.RingGeometry(46, 51, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        depthWrite: false,
        opacity: 0.6,
        side: THREE.DoubleSide,
      })
    );
    alertRing.rotation.x = -Math.PI / 2;
    alertRing.position.set(0, 1.2, 0);
    alertRing.visible = false;

    asset.root.add(beacon, bossLight, shieldMesh, muzzleGlow, chargeRing, alertRing);
    asset.root.addEventListener('removed', () => {
      for (const part of [beacon, shieldMesh, muzzleGlow, chargeRing, alertRing]) {
        part.geometry.dispose();
        part.material.dispose();
      }
    });

    const x = 0;
    const z = MISSION_BALANCE.bossZ;
    asset.root.position.set(x, 0, z);
    this.root.add(asset.root);

    this.bossCorvette = {
      group: asset.root,
      shieldMesh,
      muzzleGlow,
      chargeRing,
      alertRing,
      wake,
      x,
      z,
      hp: MISSION_BALANCE.bossHp,
      maxHp: MISSION_BALANCE.bossHp,
      fireTimer: MISSION_BALANCE.bossPhaseAFireIntervalSec,
      droneTimer: MISSION_BALANCE.bossPhaseADroneIntervalSec,
      flareTimer: 4.5,
      phase: 0,
      inPhaseB: false,
      dying: false,
      dyingTimer: 0,
      deathBlastStep: 0,
    };
  }

  private buildKavachCloud(center: THREE.Vector3): void {
    while (this.kavachGroup.children.length > 0) {
      const ch = this.kavachGroup.children[0];
      if ((ch as THREE.Mesh).isMesh) {
        const mesh = ch as THREE.Mesh;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      this.kavachGroup.remove(ch);
    }
    this.kavachGroup.position.copy(center);
    this.kavachGroup.visible = true;

    for (let i = 0; i < 6; i++) {
      const flare = new THREE.Mesh(
        new THREE.SphereGeometry(1.8, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xfff3b0 })
      );
      flare.position.set(
        (Math.random() - 0.5) * 32,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 32
      );
      this.kavachGroup.add(flare);
    }
  }

  private pickLivingTanker(tankers: TankerTarget[]): TankerTarget | null {
    const alive = tankers.filter((t) => !t.destroyed);
    if (alive.length === 0) return null;
    return alive[Math.floor(Math.random() * alive.length)];
  }

  private applyTankerDamage(
    target: TankerTarget,
    _allTankers: TankerTarget[],
    damage: number,
    impactPos: THREE.Vector3,
    onDamage: (id: string, dmg: number) => void,
    onImpactShake: (intensity: number) => void
  ): void {
    const wasAbove50 = target.integrity >= 50;
    onDamage(target.id, damage);
    this.audio.playHullImpact();
    if (wasAbove50 && target.integrity < 50) {
      this.audio.playBridgeAlarm();
    }
    this.spawnExplosion(impactPos, false);
    onImpactShake(1.6);

    if (target.destroyed) return;
    // Record localized impact point on the tanker & attach scorch mark decal
    const localOffset = new THREE.Vector3(
      THREE.MathUtils.clamp(impactPos.x - target.worldPos.x, -11, 11),
      8.5,
      THREE.MathUtils.clamp(impactPos.z - target.worldPos.z, -48, 48)
    );
    target.damagePoints.push(localOffset);

    const scorch = new THREE.Mesh(this.scorchGeo, this.scorchMat);
    scorch.position.copy(localOffset);
    scorch.name = 'impact-scorch';
    target.mesh.add(scorch);

    if (!target.fireLight) {
      const fireLight = new THREE.PointLight(0xff6a1a, 65, 140, 1.5);
      fireLight.position.copy(localOffset).add(new THREE.Vector3(0, 4, 0));
      target.mesh.add(fireLight);
      target.fireLight = fireLight;
    }
  }

  private spawnMineCluster(centerZ: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(this.mineBodyGeo, this.mineMat);
      group.add(body);

      const hornDirs = [
        [0, 1, 0],
        [1, 0.4, 0],
        [-1, 0.4, 0],
        [0, 0.4, 1],
        [0, 0.4, -1],
        [0.7, 0.7, 0.7],
      ];
      for (const [hx, hy, hz] of hornDirs) {
        const horn = new THREE.Mesh(this.mineHornGeo, this.mineMat);
        const dir = new THREE.Vector3(hx, hy, hz).normalize();
        horn.position.copy(dir).multiplyScalar(2.3);
        horn.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        group.add(horn);
      }

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xff3b30,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(this.mineRingGeo, ringMat);
      ring.position.y = 2.6;
      group.add(ring);
      group.addEventListener('removed', () => ringMat.dispose());

      const x = (Math.random() - 0.5) * 300;
      const z = centerZ + (Math.random() - 0.5) * 140;
      group.position.set(x, -2.6, z);
      this.root.add(group);

      this.mines.push({
        id: this.nextId++,
        group,
        ring,
        revealed: false,
        x,
        z,
        driftX: (Math.random() - 0.5) * 0.6,
        driftZ: (Math.random() - 0.5) * 0.6,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private spawnCruiseMissile(tankers: TankerTarget[], origin?: THREE.Vector3): void {
    const target = this.pickLivingTanker(tankers);
    if (!target) return;

    const side = Math.random() < 0.5 ? -1 : 1;
    const startPos = origin
      ? origin.clone()
      : new THREE.Vector3(
          side * 420,
          52,
          target.worldPos.z - 180 + (Math.random() - 0.5) * 160
        );

    const group = new THREE.Group();
    const body = new THREE.Mesh(this.missileBodyGeo, this.missileBodyMat);
    const nose = new THREE.Mesh(this.missileNoseGeo, this.missileBodyMat);
    nose.position.z = -4.75;
    const flame = new THREE.Mesh(this.missileFlameGeo, this.missileFlameMat);
    flame.position.z = 5.3;
    group.add(body, nose, flame);
    group.position.copy(startPos);
    this.root.add(group);

    const trailCount = 18;
    const trailPositions = new Float32Array(trailCount * 3);
    for (let i = 0; i < trailCount; i++) {
      trailPositions[i * 3] = startPos.x;
      trailPositions[i * 3 + 1] = startPos.y;
      trailPositions[i * 3 + 2] = startPos.z;
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trailMat = new THREE.LineBasicMaterial({
      color: 0xff5a2a,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    const trail = new THREE.Line(trailGeo, trailMat);
    this.root.add(trail);

    this.audio.playMissileWhoosh();

    this.missiles.push({
      id: this.nextId++,
      group,
      trail,
      trailPositions,
      pos: startPos.clone(),
      speed: 62,
      targetId: target.id,
      cruiseAlt: 3.8,
      divertedTo: this.kavachTimer > 0 ? this.kavachDecoyPos.clone() : null,
    });
  }

  private spawnBossSalvo(
    bc: BossCorvetteEntity,
    playerWorldPos: THREE.Vector3,
    tankers: TankerTarget[]
  ): void {
    const count = bc.inPhaseB ? 3 : 2;
    const startOrigin = new THREE.Vector3(bc.x, 8.5, bc.z + 28);
    const baseDir = new THREE.Vector3(
      playerWorldPos.x - startOrigin.x,
      3.5 - startOrigin.y,
      playerWorldPos.z - startOrigin.z
    ).normalize();

    for (let s = 0; s < count; s++) {
      const spread = (s - (count - 1) / 2) * 0.14;
      const dir = baseDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
      const projMesh = new THREE.Mesh(this.bossProjGeo, this.bossProjMat);
      projMesh.position.copy(startOrigin);
      this.root.add(projMesh);
      this.enemyProjectiles.push({
        mesh: projMesh,
        pos: startOrigin.clone(),
        vel: dir.multiplyScalar(MISSION_BALANCE.patrolProjectileSpeed * 1.18),
        life: 6.0,
      });
    }

    // Launch a homing cruise missile from the Mother-Craft deck so Jammer/Chaff counterplay shines
    this.spawnCruiseMissile(tankers, new THREE.Vector3(bc.x, 14, bc.z + 18));
  }

  private beginBossDeath(
    bc: BossCorvetteEntity,
    onImpactShake: (intensity: number) => void,
    onKillFeed?: (event: string) => void,
    isBrahMos = false
  ): void {
    if (bc.dying) return;
    bc.dying = true;
    bc.dyingTimer = 0;
    bc.deathBlastStep = 1;
    bc.hp = 0;
    bc.muzzleGlow.visible = false;
    bc.chargeRing.visible = false;
    bc.alertRing.visible = false;
    this.neutralizedCount += 1;
    this.score += 500;
    this.spawnExplosion(new THREE.Vector3(bc.x, 8, bc.z), false);
    onImpactShake(isBrahMos ? 3.2 : 2.6);
    onKillFeed?.(isBrahMos ? '+500 BRAHMOS MOTHER-CRAFT KILL!' : '+500 MOTHER-CRAFT SUNK!');
  }

  private spawnDrone(convoyZ: number, tankers: TankerTarget[], origin?: THREE.Vector3): void {
    const target = this.pickLivingTanker(tankers);
    if (!target) return;

    const asset = this.assets.instantiateNormalized('drone', {
      targetLength: 10,
      draftFraction: 0.5,
    });

    const orbitAngle = Math.random() * Math.PI * 2;
    const orbitRadius = 115 + Math.random() * 65;
    const alt = origin ? origin.y : 72 + Math.random() * 20;
    const x = origin ? origin.x : Math.cos(orbitAngle) * orbitRadius;
    const z = origin ? origin.z : convoyZ - 40 + Math.sin(orbitAngle) * orbitRadius;

    asset.root.position.set(x, alt, z);
    this.root.add(asset.root);

    this.drones.push({
      id: this.nextId++,
      group: asset.root,
      pos: new THREE.Vector3(x, alt, z),
      state: 'loiter',
      loiterTimer: 6 + Math.random() * 4,
      orbitAngle,
      orbitRadius,
      orbitCenterZOffset: -40 + (Math.random() - 0.5) * 140,
      targetId: target.id,
      speed: 44,
      hp: 2,
      scrambleVel: new THREE.Vector3(),
    });
  }

  private spawnExplosion(pos: THREE.Vector3, underwater = false): void {
    const group = new THREE.Group();
    group.position.copy(pos);

    const fireMat = new THREE.MeshBasicMaterial({
      color: underwater ? 0x93c5fd : 0xff6b1a,
      transparent: true,
      depthWrite: false,
      opacity: 0.95,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xfff7ed,
      transparent: true,
      depthWrite: false,
      opacity: 1.0,
    });
    const smokeMat = new THREE.MeshBasicMaterial({
      color: underwater ? 0xf8fafc : 0x1e293b,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: underwater ? 0xbae6fd : 0x6ee7ff,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });

    const fireball = new THREE.Mesh(this.explosionGeo, fireMat);
    const core = new THREE.Mesh(this.explosionGeo, coreMat);
    const smoke = new THREE.Mesh(this.explosionGeo, smokeMat);
    smoke.position.y = 3;
    const shockwave = new THREE.Mesh(this.shockwaveGeo, ringMat);
    shockwave.position.y = Math.max(0.4, 1.0 - pos.y + 0.5);

    const debris: { mesh: THREE.Mesh; vel: THREE.Vector3 }[] = [];
    for (let i = 0; i < 8; i++) {
      const dMesh = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      const angle = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 16 + Math.random() * 22;
      debris.push({
        mesh: dMesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 18 + Math.random() * 22, Math.sin(angle) * spd),
      });
      group.add(dMesh);
    }

    group.add(fireball, core, smoke, shockwave);
    this.root.add(group);

    this.audio.playExplosion(underwater);

    this.explosions.push({
      group,
      fireball,
      core,
      smoke,
      shockwave,
      debris,
      age: 0,
      duration: 1.1,
    });
  }

  private spawnDamageSmoke(pos: THREE.Vector3): void {
    const isFire = Math.random() < 0.42;
    const mat = new THREE.MeshBasicMaterial({
      color: isFire ? 0xff6a1a : 0x1a202c,
      transparent: true,
      depthWrite: false,
      opacity: isFire ? 0.9 : 0.72,
    });
    const p = new THREE.Mesh(this.particleGeo, mat);
    p.position.copy(pos);
    p.scale.setScalar(isFire ? 1.4 : 2.8);
    this.root.add(p);
    this.damageParticles.push({
      mesh: p,
      vel: new THREE.Vector3((Math.random() - 0.5) * 6, isFire ? 9 : 14, (Math.random() - 0.5) * 6),
      age: 0,
      maxAge: isFire ? 0.75 : 1.35,
      isFire,
    });
  }

  private triggerHitFlash(root: THREE.Object3D, subtleWarm = false): void {
    this.hitFlashes.set(root, subtleWarm ? 0.07 : 0.09);
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (std && std.isMeshStandardMaterial) {
            if (std.userData.origEmissive === undefined) {
              std.userData.origEmissive = std.emissive.getHex();
              std.userData.origEmissiveIntensity = std.emissiveIntensity;
            }
            std.emissive.setHex(subtleWarm ? 0xffa05a : 0xffbb88);
            std.emissiveIntensity = subtleWarm ? 0.18 : 0.32;
          }
        }
      }
    });
  }

  private handlePatrolSunk(
    tankers: TankerTarget[],
    onRadioAlert?: (text: string, tone: 'info' | 'alert' | 'success') => void
  ): void {
    if (this.missionId !== 1) {
      this.brahmosCharge = Math.min(100, this.brahmosCharge + 25);
      return;
    }
    if (this.missionStep !== 1) return;
    this.patrolKills = Math.min(this.patrolTotal, this.patrolKills + 1);
    this.brahmosCharge = Math.min(
      100,
      Math.round((this.patrolKills / this.patrolTotal) * 100)
    );

    // Spawn Wave 2 flanking patrol boats after first 2 sink
    if (this.patrolKills >= 2 && !this.patrolWave2Spawned) {
      this.patrolWave2Spawned = true;
      this.spawnPatrolWave2(this.lastPlayerZ);
      this.spawnDrone(this.lastPlayerZ - 140, tankers);
      onRadioAlert?.('RADAR: 2 flanking patrol boats + drone reinforcing!', 'alert');
    }

    if (this.patrolKills >= this.patrolTotal) {
      this.missionStep = 2;
      this.audio.playBridgeAlarm();
      this.spawnRelayBuoys();
      this.spawnDrone(MISSION_BALANCE.buoyZPositions[0], tankers);
      this.spawnDrone(MISSION_BALANCE.buoyZPositions[1], tankers);
      this.spawnCruiseMissile(tankers);
      onRadioAlert?.(STORY.dispatches.step1Cleared, 'alert');
    }
  }

  private handleBuoyDestroyed(
    tankers: TankerTarget[],
    onRadioAlert?: (text: string, tone: 'info' | 'alert' | 'success') => void
  ): void {
    if (this.missionStep !== 2) return;
    this.buoyKills = Math.min(this.buoyTotal, this.buoyKills + 1);

    if (this.buoyTotal - this.buoyKills === 1) {
      onRadioAlert?.(STORY.dispatches.oneBuoyLeft, 'info');
    }

    if (this.buoyKills >= this.buoyTotal) {
      this.missionStep = 3;
      this.brahmosCharge = 100;
      if (this.bossCorvette) {
        this.bossCorvette.shieldMesh.visible = false;
      }
      this.audio.playBridgeAlarm();
      this.spawnDrone(MISSION_BALANCE.bossZ + 220, tankers);
      onRadioAlert?.(STORY.dispatches.step2Cleared, 'success');
    }
  }

  update(
    delta: number,
    elapsed: number,
    convoyZ: number,
    playerWorldPos: THREE.Vector3,
    playerYaw: number,
    tankers: TankerTarget[],
    onDamage: (tankerId: string, damage: number) => void,
    onImpactShake: (intensity: number) => void,
    onKillFeed?: (event: string) => void,
    onRadioAlert?: (text: string, tone: 'info' | 'alert' | 'success') => void,
    onWorldPopup?: (worldPos: THREE.Vector3, text: string, color: string) => void,
    onPlayerPush?: (dx: number, dz: number, speedScale?: number, bounceBack?: boolean) => void
  ): ThreatSummary {
    const sonarRadius = 220;
    this.missionElapsed += delta;
    this.lastPlayerZ = playerWorldPos.z;

    // Update white emissive hit-flashes on ships/buoys
    for (const [obj, remaining] of this.hitFlashes.entries()) {
      const next = remaining - delta;
      if (next <= 0) {
        this.hitFlashes.delete(obj);
        obj.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              const std = m as THREE.MeshStandardMaterial;
              if (std && std.isMeshStandardMaterial && std.userData.origEmissive !== undefined) {
                std.emissive.setHex(std.userData.origEmissive as number);
                std.emissiveIntensity = std.userData.origEmissiveIntensity as number;
              }
            }
          }
        });
      } else {
        this.hitFlashes.set(obj, next);
      }
    }

    // Step-based pressure spawns
    if (this.missionId === 2) {
      this.escortWaveTimer -= delta;
      if (this.escortWaveTimer <= 0) {
        this.escortWaveTimer = 13.5;
        if (this.usvs.length < 3) {
          const lane = Math.random() < 0.5 ? -130 : 130;
          this.spawnPatrolBoat(lane, convoyZ - 420, MISSION_BALANCE.patrolBoatSpeed);
          onRadioAlert?.('RADAR: Hostile patrol craft intercepting convoy!', 'alert');
        }
      }
      this.droneTimer -= delta;
      if (this.droneTimer <= 0) {
        this.droneTimer = 11.0;
        if (this.drones.length < 3) {
          this.spawnDrone(convoyZ - 320, tankers);
        }
      }
      this.missileTimer -= delta;
      if (this.missileTimer <= 0) {
        this.missileTimer = 16.0;
        if (this.missiles.length < 2) {
          this.spawnCruiseMissile(tankers);
          this.audio.playBridgeAlarm();
          onRadioAlert?.('ESM: Anti-ship missile targeting merchant convoy!', 'alert');
        }
      }
    } else if (this.missionStep === 2) {
      this.missileTimer -= delta;
      if (this.missileTimer <= 0) {
        this.spawnCruiseMissile(tankers);
        this.audio.playBridgeAlarm();
        onRadioAlert?.('ESM: Anti-ship cruise missile inbound!', 'alert');
        this.missileTimer = MISSION_BALANCE.step2MissileIntervalSec;
      }

      this.droneTimer -= delta;
      if (this.droneTimer <= 0) {
        if (this.drones.length < MISSION_BALANCE.step2MaxDrones) {
          this.spawnDrone(convoyZ - 120, tankers);
          onRadioAlert?.('RADAR: Shahed-136 drone inbound!', 'alert');
        }
        this.droneTimer = MISSION_BALANCE.step2DroneIntervalSec;
      }
    }

    // 2. Countermeasure Updates
    // [1] AK-630 CIWS Barrage
    if (this.ciwsTimer > 0) {
      this.ciwsTimer -= delta;
      this.ciwsFireAccum += delta;
      this.ciwsAudioAccum += delta;
      if (this.ciwsAudioAccum >= 0.72) {
        this.ciwsAudioAccum = 0;
        this.audio.playCiwsBurst();
      }

      if (this.ciwsFireAccum >= 0.06) {
        this.ciwsFireAccum = 0;
        // Auto-target nearest USV or Drone within 520m of INS Kolkata
        let bestPos: THREE.Vector3 | null = null;
        let bestDist = 520;
        let hitUsv: UsvEntity | null = null;
        let hitDrone: DroneEntity | null = null;

        for (const u of this.usvs) {
          const d = Math.hypot(u.x - playerWorldPos.x, u.z - playerWorldPos.z);
          if (d < bestDist) {
            bestDist = d;
            bestPos = new THREE.Vector3(u.x, 1.5, u.z);
            hitUsv = u;
            hitDrone = null;
          }
        }
        for (const dr of this.drones) {
          if (dr.state === 'scrambled') continue;
          const d = dr.pos.distanceTo(playerWorldPos);
          if (d < bestDist) {
            bestDist = d;
            bestPos = dr.pos.clone();
            hitDrone = dr;
            hitUsv = null;
          }
        }

        if (bestPos) {
          const muzzle = new THREE.Vector3(playerWorldPos.x, 8.5, playerWorldPos.z - 12);
          const dir = bestPos.clone().sub(muzzle).normalize();
          const tracer = new THREE.Mesh(this.tracerGeo, this.tracerMat);
          tracer.position.copy(muzzle);
          tracer.lookAt(muzzle.clone().add(dir));
          this.root.add(tracer);
          this.tracers.push({ mesh: tracer, vel: dir.multiplyScalar(320), life: 0.45 });

          if (hitUsv) {
            hitUsv.hp -= 12;
            if (hitUsv.hp <= 0) {
              this.neutralizedCount += 1;
              this.score += 150;
              this.spawnExplosion(new THREE.Vector3(hitUsv.x, 1.5, hitUsv.z), false);
              onImpactShake(0.6);
              hitUsv.wake.dispose();
              this.root.remove(hitUsv.group);
              this.usvs.splice(this.usvs.indexOf(hitUsv), 1);
              this.handlePatrolSunk(tankers, onRadioAlert);
            }
          } else if (hitDrone) {
            hitDrone.hp -= 1;
            if (hitDrone.hp <= 0) {
              this.neutralizedCount += 1;
              this.spawnExplosion(hitDrone.pos.clone(), false);
              this.root.remove(hitDrone.group);
              this.drones.splice(this.drones.indexOf(hitDrone), 1);
            }
          }
        }
      }
    }

    // Update player 76mm ballistic shells + tracer streaks & check hits against all 4 threat types
    for (let i = this.playerShells.length - 1; i >= 0; i--) {
      const sh = this.playerShells[i];
      sh.life -= delta;
      sh.prevPos.copy(sh.pos);
      sh.vel.y -= 18 * delta;
      sh.pos.addScaledVector(sh.vel, delta);
      sh.mesh.position.copy(sh.pos);

      const sPos = sh.streak.geometry.attributes.position as THREE.BufferAttribute;
      const tail = sh.pos.clone().addScaledVector(sh.vel, -0.055);
      sPos.setXYZ(0, tail.x, tail.y, tail.z);
      sPos.setXYZ(1, sh.pos.x, sh.pos.y, sh.pos.z);
      sPos.needsUpdate = true;

      let hit = false;

      // Hit Boss Corvette / Mother-Craft?
      if (!hit && this.bossCorvette && !this.bossCorvette.dying) {
        const bc = this.bossCorvette;
        if (Math.hypot(sh.pos.x - bc.x, sh.pos.z - bc.z) < 42 && sh.pos.y < 22) {
          this.shotsHit += 1;
          this.audio.playHitMarker();
          if (this.missionStep < 3) {
            onWorldPopup?.(sh.pos.clone(), 'SHIELD ACTIVE', '#38bdf8');
          } else {
            bc.hp -= MISSION_BALANCE.primaryShellDamage;
            this.score += 50;
            this.spawnExplosion(sh.pos.clone(), false);
            onImpactShake(0.6);
            if (!bc.inPhaseB && bc.hp > 0 && bc.hp <= bc.maxHp * MISSION_BALANCE.bossPhaseBFraction) {
              bc.inPhaseB = true;
              this.audio.playBridgeAlarm();
              onRadioAlert?.(STORY.dispatches.bossPhaseB, 'alert');
            }
            if (bc.hp <= 0) {
              onWorldPopup?.(new THREE.Vector3(bc.x, 16, bc.z), '+500 MOTHER-CRAFT SUNK!', '#fbbf24');
              this.beginBossDeath(bc, onImpactShake, onKillFeed, false);
            } else {
              this.triggerHitFlash(bc.group, true);
              onWorldPopup?.(sh.pos.clone(), `-${MISSION_BALANCE.primaryShellDamage} HIT`, '#f87171');
            }
          }
          hit = true;
        }
      }

      // Hit Relay Buoy?
      if (!hit) {
        for (let j = this.buoys.length - 1; j >= 0; j--) {
          const b = this.buoys[j];
          if (Math.hypot(sh.pos.x - b.x, sh.pos.z - b.z) < 24 && sh.pos.y < 18) {
            this.shotsHit += 1;
            b.hp -= MISSION_BALANCE.primaryShellDamage;
            this.audio.playHitMarker();
            this.spawnExplosion(sh.pos.clone(), false);
            onImpactShake(0.5);
            if (b.hp <= 0) {
              this.neutralizedCount += 1;
              this.score += 250;
              const hitP = new THREE.Vector3(b.x, 6, b.z);
              this.spawnExplosion(hitP, false);
              onImpactShake(1.2);
              onWorldPopup?.(hitP, '+250 RELAY BUOY DESTROYED', '#22d3ee');
              onKillFeed?.('+250 RELAY BUOY DESTROYED');
              this.hitFlashes.delete(b.group);
              this.root.remove(b.group);
              this.buoys.splice(j, 1);
              this.handleBuoyDestroyed(tankers, onRadioAlert);
            } else {
              this.triggerHitFlash(b.group);
              onWorldPopup?.(sh.pos.clone(), `-${MISSION_BALANCE.primaryShellDamage} BUOY`, '#22d3ee');
            }
            hit = true;
            break;
          }
        }
      }

      // Hit USV / Patrol Boat?
      if (!hit) {
        for (let j = this.usvs.length - 1; j >= 0; j--) {
          const u = this.usvs[j];
          if (Math.hypot(sh.pos.x - u.x, sh.pos.z - u.z) < 22 && sh.pos.y < 16) {
            this.shotsHit += 1;
            u.hp -= MISSION_BALANCE.primaryShellDamage;
            this.audio.playHitMarker();
            const hitP = new THREE.Vector3(u.x, 4, u.z);
            this.spawnExplosion(hitP, false);
            onImpactShake(0.35);
            if (u.hp <= 0) {
              this.neutralizedCount += 1;
              this.score += 150;
              onWorldPopup?.(hitP, '+150 PATROL BOAT SUNK', '#38bdf8');
              onKillFeed?.('+150 PATROL BOAT SUNK');
              this.hitFlashes.delete(u.group);
              u.wake.dispose();
              this.root.remove(u.group);
              this.usvs.splice(j, 1);
              this.handlePatrolSunk(tankers, onRadioAlert);
            } else {
              this.triggerHitFlash(u.group);
              onWorldPopup?.(hitP, `-${MISSION_BALANCE.primaryShellDamage} HIT`, '#38bdf8');
            }
            hit = true;
            break;
          }
        }
      }

      // Hit Drone?
      if (!hit) {
        for (let j = this.drones.length - 1; j >= 0; j--) {
          const dr = this.drones[j];
          if (sh.pos.distanceTo(dr.pos) < 22) {
            this.shotsHit += 1;
            this.neutralizedCount += 1;
            this.score += 200;
            this.audio.playHitMarker();
            this.spawnExplosion(dr.pos.clone(), false);
            onWorldPopup?.(dr.pos.clone(), '+200 DRONE', '#fbbf24');
            onKillFeed?.('+200 SHAHED-136 SPLASHED');
            this.root.remove(dr.group);
            this.drones.splice(j, 1);
            hit = true;
            break;
          }
        }
      }

      // Hit Cruise Missile?
      if (!hit) {
        for (let j = this.missiles.length - 1; j >= 0; j--) {
          const ms = this.missiles[j];
          if (sh.pos.distanceTo(ms.pos) < 22) {
            this.shotsHit += 1;
            this.neutralizedCount += 1;
            this.score += 250;
            this.audio.playHitMarker();
            this.spawnExplosion(ms.pos.clone(), false);
            onWorldPopup?.(ms.pos.clone(), '+250 INTERCEPT', '#34d399');
            onKillFeed?.('+250 MISSILE INTERCEPTED');
            ms.trail.geometry.dispose();
            (ms.trail.material as THREE.Material).dispose();
            this.root.remove(ms.group);
            this.root.remove(ms.trail);
            this.missiles.splice(j, 1);
            hit = true;
            break;
          }
        }
      }

      // Hit Revealed Mine? (HE splash also clears nearby mines within 24m)
      if (!hit) {
        for (let j = this.mines.length - 1; j >= 0; j--) {
          const m = this.mines[j];
          if (!m.revealed) continue;
          if (Math.hypot(sh.pos.x - m.x, sh.pos.z - m.z) < 24 && sh.pos.y < 12) {
            this.shotsHit += 1;
            this.neutralizedCount += 1;
            this.score += 100;
            this.audio.playHitMarker();
            const hitP = new THREE.Vector3(m.x, 2, m.z);
            this.spawnExplosion(hitP, true);
            onWorldPopup?.(hitP, '+100 MINE', '#fbbf24');
            onKillFeed?.('+100 MINE DETONATED');
            this.root.remove(m.group);
            this.mines.splice(j, 1);
            hit = true;
            break;
          }
        }
      }

      if (hit || sh.pos.y <= 0 || sh.life <= 0) {
        if (!hit && sh.pos.y <= 0) {
          this.spawnWaterSplash(sh.pos);
        }
        sh.streak.geometry.dispose();
        (sh.streak.material as THREE.Material).dispose();
        this.root.remove(sh.mesh);
        this.root.remove(sh.streak);
        this.playerShells.splice(i, 1);
      }
    }

    // Update tracer bolts
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= delta;
      tr.mesh.position.addScaledVector(tr.vel, delta);
      if (tr.life <= 0) {
        this.root.remove(tr.mesh);
        this.tracers.splice(i, 1);
      }
    }

    // [2] DRDO EW Jammer Dome (centered on INS Kolkata)
    if (this.ewTimer > 0) {
      this.ewTimer -= delta;
      this.ewDome.position.copy(playerWorldPos);
      const scale = THREE.MathUtils.lerp(this.ewDome.scale.x, 420, delta * 2.8);
      this.ewDome.scale.setScalar(scale);
      const field = (this.ewDome.material as THREE.ShaderMaterial).uniforms;
      field.time.value = elapsed;
      field.strength.value = Math.min(0.52, this.ewTimer);

      // Scramble drones and reduce missile accuracy
      for (const dr of this.drones) {
        if (dr.state !== 'scrambled') {
          dr.state = 'scrambled';
          dr.scrambleVel.set((Math.random() - 0.5) * 45, -18, (Math.random() - 0.5) * 45);
        }
      }
      for (const ms of this.missiles) {
        if (!ms.divertedTo && Math.random() < delta * 0.85) {
          ms.divertedTo = new THREE.Vector3(
            ms.pos.x + (Math.random() < 0.5 ? -220 : 220),
            0,
            ms.pos.z - 120
          );
        }
      }
      if (this.ewTimer <= 0) this.ewDome.visible = false;
    }

    // [3] Kavach Chaff Decoy
    if (this.kavachTimer > 0) {
      this.kavachTimer -= delta;
      this.kavachGroup.rotation.y += delta * 0.4;
      if (this.kavachTimer <= 0) this.kavachGroup.visible = false;
    }

    // [4] P-8I Sonar Sweep
    if (this.sonarSweepTimer > 0) {
      this.sonarSweepTimer -= delta;
      const sweepRadius = (4.5 - this.sonarSweepTimer) * 145;
      this.sonarWave.scale.setScalar(Math.max(15, sweepRadius));
      (this.sonarWave.material as THREE.MeshBasicMaterial).opacity = Math.min(0.65, this.sonarSweepTimer * 0.25);

      for (let i = this.mines.length - 1; i >= 0; i--) {
        const m = this.mines[i];
        const dist = Math.hypot(m.x - this.sonarWaveOrigin.x, m.z - this.sonarWaveOrigin.z);
        if (dist <= sweepRadius + 15) {
          m.revealed = true;
          // Detonate/neutralize mines in the forward sweep cone
          if (m.z <= this.sonarWaveOrigin.z + 40) {
            this.neutralizedCount += 1;
            this.spawnExplosion(new THREE.Vector3(m.x, 1, m.z), true);
            this.root.remove(m.group);
            this.mines.splice(i, 1);
          }
        }
      }
      if (this.sonarSweepTimer <= 0) this.sonarWave.visible = false;
    }

    // Update Supersonic BrahMos VLS Missiles
    for (let i = this.brahmosMissiles.length - 1; i >= 0; i--) {
      const bm = this.brahmosMissiles[i];
      bm.age += delta;

      let targetPos = bm.fallbackPos;
      if (bm.targetType === 'boss' && this.bossCorvette) {
        targetPos = new THREE.Vector3(this.bossCorvette.x, 5, this.bossCorvette.z);
      } else if (bm.targetType === 'buoy') {
        const b = this.buoys.find((x) => x.id === bm.targetId);
        if (b) targetPos = new THREE.Vector3(b.x, 4, b.z);
      } else if (bm.targetType === 'usv') {
        const u = this.usvs.find((x) => x.id === bm.targetId);
        if (u) targetPos = new THREE.Vector3(u.x, 2, u.z);
      } else if (bm.targetType === 'drone') {
        const dr = this.drones.find((x) => x.id === bm.targetId);
        if (dr) targetPos = dr.pos.clone();
      } else if (bm.targetType === 'missile') {
        const ms = this.missiles.find((x) => x.id === bm.targetId);
        if (ms) targetPos = ms.pos.clone();
      }

      if (bm.age < 0.45) {
        // Vertical VLS boost
        bm.pos.addScaledVector(bm.vel, delta);
        bm.group.lookAt(bm.pos.clone().add(bm.vel));
      } else {
        const dir = targetPos.clone().sub(bm.pos).normalize();
        bm.vel.copy(dir).multiplyScalar(195);
        bm.pos.addScaledVector(bm.vel, delta);
        bm.group.lookAt(bm.pos.clone().add(dir));
      }
      bm.group.position.copy(bm.pos);

      const arr = bm.trailPositions;
      for (let k = arr.length - 3; k >= 3; k -= 3) {
        arr[k] = arr[k - 3];
        arr[k + 1] = arr[k - 2];
        arr[k + 2] = arr[k - 1];
      }
      arr[0] = bm.pos.x;
      arr[1] = bm.pos.y;
      arr[2] = bm.pos.z;
      bm.trail.geometry.attributes.position.needsUpdate = true;

      if (bm.pos.distanceTo(targetPos) < 22 || bm.age > 6.0) {
        this.spawnExplosion(bm.pos.clone(), false);
        onImpactShake(2.4);
        this.audio.playHitMarker();

        if (this.bossCorvette && !this.bossCorvette.dying && bm.pos.distanceTo(new THREE.Vector3(this.bossCorvette.x, 4, this.bossCorvette.z)) < 54) {
          if (this.missionStep < 3) {
            onWorldPopup?.(bm.pos.clone(), 'SHIELD DEFLECTED!', '#38bdf8');
          } else {
            this.bossCorvette.hp -= MISSION_BALANCE.brahmosBossDamage;
            this.score += 200;
            if (!this.bossCorvette.inPhaseB && this.bossCorvette.hp > 0 && this.bossCorvette.hp <= this.bossCorvette.maxHp * MISSION_BALANCE.bossPhaseBFraction) {
              this.bossCorvette.inPhaseB = true;
              this.audio.playBridgeAlarm();
              onRadioAlert?.(STORY.dispatches.bossPhaseB, 'alert');
            }
            if (this.bossCorvette.hp <= 0) {
              this.beginBossDeath(this.bossCorvette, onImpactShake, onKillFeed, true);
            } else {
              this.triggerHitFlash(this.bossCorvette.group, true);
              onKillFeed?.('+200 BRAHMOS DIRECT HIT');
            }
          }
        }
        for (let j = this.buoys.length - 1; j >= 0; j--) {
          const b = this.buoys[j];
          if (Math.hypot(b.x - bm.pos.x, b.z - bm.pos.z) < 42) {
            this.neutralizedCount += 1;
            this.score += 250;
            onKillFeed?.('+250 BRAHMOS BUOY KILL');
            this.root.remove(b.group);
            this.buoys.splice(j, 1);
            this.handleBuoyDestroyed(tankers, onRadioAlert);
          }
        }
        // AoE blast destroys nearby USVs/Drones/Missiles
        for (let j = this.usvs.length - 1; j >= 0; j--) {
          const u = this.usvs[j];
          if (Math.hypot(u.x - bm.pos.x, u.z - bm.pos.z) < 42) {
            this.neutralizedCount += 1;
            this.score += 150;
            onKillFeed?.('+150 BRAHMOS PATROL KILL');
            u.wake.dispose();
            this.root.remove(u.group);
            this.usvs.splice(j, 1);
            this.handlePatrolSunk(tankers, onRadioAlert);
          }
        }
        for (let j = this.drones.length - 1; j >= 0; j--) {
          const dr = this.drones[j];
          if (dr.pos.distanceTo(bm.pos) < 42) {
            this.neutralizedCount += 1;
            this.score += 200;
            onKillFeed?.('+200 BRAHMOS DRONE KILL');
            this.root.remove(dr.group);
            this.drones.splice(j, 1);
          }
        }
        for (let j = this.missiles.length - 1; j >= 0; j--) {
          const ms = this.missiles[j];
          if (ms.pos.distanceTo(bm.pos) < 42) {
            this.neutralizedCount += 1;
            this.score += 250;
            onKillFeed?.('+250 BRAHMOS INTERCEPT');
            ms.trail.geometry.dispose();
            (ms.trail.material as THREE.Material).dispose();
            this.root.remove(ms.group);
            this.root.remove(ms.trail);
            this.missiles.splice(j, 1);
          }
        }

        bm.trail.geometry.dispose();
        (bm.trail.material as THREE.Material).dispose();
        this.root.remove(bm.group);
        this.root.remove(bm.trail);
        this.brahmosMissiles.splice(i, 1);
      }
    }

    // Update Hostile Mother-Craft Boss
    if (this.bossCorvette) {
      const bc = this.bossCorvette;

      if (bc.dying) {
        bc.dyingTimer += delta;
        bc.group.position.y -= delta * 5.2;
        bc.group.rotation.z += delta * 0.24;

        if (bc.deathBlastStep === 1 && bc.dyingTimer >= 0.42) {
          bc.deathBlastStep = 2;
          this.spawnExplosion(new THREE.Vector3(bc.x - 14, 7, bc.z + 10), false);
          onImpactShake(1.6);
        } else if (bc.deathBlastStep === 2 && bc.dyingTimer >= 0.88) {
          bc.deathBlastStep = 3;
          this.spawnExplosion(new THREE.Vector3(bc.x + 12, 4, bc.z - 8), true);
          onImpactShake(2.0);
        } else if (bc.dyingTimer >= 1.35) {
          this.missionComplete = true;
          bc.wake.dispose();
          this.root.remove(bc.group);
          this.bossCorvette = null;
        }
      } else {
        const speedMult = this.missionStep < 3 ? 0.42 : bc.inPhaseB ? 0.96 : 0.58;
        bc.phase += delta * speedMult;
        bc.x = THREE.MathUtils.damp(bc.x, Math.sin(bc.phase) * (this.missionStep < 3 ? 115 : 138), 6, delta);
        bc.group.position.set(bc.x, 0.85 + Math.sin(elapsed * 1.4) * 0.35, bc.z);
        bc.group.rotation.y = THREE.MathUtils.damp(bc.group.rotation.y,
          Math.atan2(playerWorldPos.x - bc.x, Math.abs(playerWorldPos.z - bc.z) + 10) * 0.32, 5, delta);
        bc.group.rotation.z = Math.cos(bc.phase) * 0.045;
        bc.wake.update(elapsed, bc.inPhaseB ? 1.85 : 1.35);

        if (bc.shieldMesh.visible) {
          (bc.shieldMesh.material as THREE.ShaderMaterial).uniforms.time.value = elapsed;

          // Occasional slow warning flare while shielded so it feels alive from afar
          bc.flareTimer -= delta;
          if (bc.flareTimer <= 0) {
            bc.flareTimer = 7.5;
            this.spawnExplosion(new THREE.Vector3(bc.x, 18, bc.z + 24), false);
          }
        }

        // Phase B enraged visual cues: pulsing red alert ring + hull smoke/sparks
        if (bc.inPhaseB) {
          bc.alertRing.visible = true;
          const pulse = 1 + Math.sin(elapsed * 6.5) * 0.08;
          bc.alertRing.scale.setScalar(pulse);
          if (Math.random() < delta * 6.5) {
            this.spawnDamageSmoke(new THREE.Vector3(bc.x + (Math.random() - 0.5) * 28, 9, bc.z + (Math.random() - 0.5) * 32));
          }
        }

        if (this.missionStep >= 3) {
          bc.fireTimer -= delta;

          // ~0.6s pre-salvo muzzle glow & charge ring telegraph
          if (bc.fireTimer > 0 && bc.fireTimer <= 0.62) {
            const chargeT = 1 - bc.fireTimer / 0.62;
            bc.muzzleGlow.visible = true;
            bc.muzzleGlow.scale.setScalar(0.75 + chargeT * 0.9);
            bc.chargeRing.visible = true;
            bc.chargeRing.scale.setScalar(1.6 - chargeT * 0.85);
          } else {
            bc.muzzleGlow.visible = false;
            bc.chargeRing.visible = false;
          }

          if (bc.fireTimer <= 0) {
            bc.fireTimer = bc.inPhaseB
              ? MISSION_BALANCE.bossPhaseBFireIntervalSec
              : MISSION_BALANCE.bossPhaseAFireIntervalSec;
            this.spawnBossSalvo(bc, playerWorldPos, tankers);
          }

          bc.droneTimer -= delta;
          if (bc.droneTimer <= 0) {
            bc.droneTimer = bc.inPhaseB
              ? MISSION_BALANCE.bossPhaseBDroneIntervalSec
              : MISSION_BALANCE.bossPhaseADroneIntervalSec;
            const launchCount = bc.inPhaseB ? 2 : 1;
            for (let d = 0; d < launchCount && this.drones.length < 4; d++) {
              this.spawnDrone(
                bc.z + 180,
                tankers,
                new THREE.Vector3(bc.x + (d - 0.5) * 24, 24, bc.z + 16)
              );
            }
          }
        }
      }
    }

    // Update Relay Buoys (Step 2)
    for (const b of this.buoys) {
      b.group.position.y = Math.sin(elapsed * 2.1 + b.phase) * 0.45;
      b.ring.scale.setScalar(0.92 + Math.sin(elapsed * 4.2 + b.phase) * 0.14);
      b.beacon.scale.setScalar(0.88 + Math.sin(elapsed * 6.0 + b.phase) * 0.22);
    }

    // 3. Update Mines & Track Nearest Mine
    let minesRevealed = 0;
    let nearestMineDistance = Infinity;
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.x += m.driftX * delta;
      m.z += m.driftZ * delta;

      const distPlayer = Math.hypot(m.x - playerWorldPos.x, m.z - playerWorldPos.z);
      if (distPlayer < nearestMineDistance) nearestMineDistance = distPlayer;

      if (!m.revealed) {
        if (distPlayer <= sonarRadius) {
          m.revealed = true;
          onRadioAlert?.('SONAR: Submerged minefield detected ahead', 'info');
        } else {
          for (const t of tankers) {
            if (!t.destroyed && Math.hypot(m.x - t.worldPos.x, m.z - t.worldPos.z) <= sonarRadius * 0.6) {
              m.revealed = true;
              onRadioAlert?.('SONAR: Submerged minefield detected ahead', 'info');
              break;
            }
          }
        }
      }

      if (m.revealed) {
        minesRevealed += 1;
        const targetY = -0.35 + Math.sin(elapsed * 2.4 + m.phase) * 0.22;
        m.group.position.set(m.x, THREE.MathUtils.lerp(m.group.position.y, targetY, delta * 3.5), m.z);
        const pulse = 0.88 + Math.sin(elapsed * 4.5 + m.phase) * 0.16;
        m.ring.scale.setScalar(pulse);
        (m.ring.material as THREE.MeshBasicMaterial).opacity = 0.62;
      } else {
        m.group.position.set(m.x, -2.6, m.z);
        (m.ring.material as THREE.MeshBasicMaterial).opacity = 0;
      }

      if (distPlayer < 22) {
        this.mineHitsTaken += 1;
        this.neutralizedCount += 1;
        this.spawnExplosion(new THREE.Vector3(m.x, 1, m.z), true);
        onDamage('player', 18);
        onImpactShake(1.2);
        this.root.remove(m.group);
        this.mines.splice(i, 1);
        continue;
      }

      let hit = false;
      for (const t of tankers) {
        if (t.destroyed || t.id === 'player') continue;
        if (Math.hypot(m.x - t.worldPos.x, m.z - t.worldPos.z) < 28) {
          this.applyTankerDamage(
            t,
            tankers,
            22,
            new THREE.Vector3(m.x, 2, m.z),
            onDamage,
            onImpactShake
          );
          hit = true;
          break;
        }
      }

      if (hit || m.z > convoyZ + 650) {
        this.root.remove(m.group);
        this.mines.splice(i, 1);
      }
    }

    // 4. Update USV Swarms
    for (let i = this.usvs.length - 1; i >= 0; i--) {
      const u = this.usvs[i];
      let target = tankers.find((t) => t.id === u.targetId && !t.destroyed);
      if (!target) {
        target = this.pickLivingTanker(tankers) ?? undefined;
        if (target) u.targetId = target.id;
      }
      if (!target) {
        u.wake.dispose();
        this.root.remove(u.group);
        this.usvs.splice(i, 1);
        continue;
      }

      const dx = target.worldPos.x - u.x;
      const dz = target.worldPos.z - u.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.1) {
        // Strafe laterally around medium range (140-210m) so boats maneuver and fire back
        const dirX = dx / dist;
        const dirZ = dz / dist;
        const perpX = -dirZ * u.strafeSign;
        const perpZ = dirX * u.strafeSign;
        const radialWeight = -0.5 + 0.7 * THREE.MathUtils.smoothstep(dist, 110, 150)
          + 0.65 * THREE.MathUtils.smoothstep(dist, 180, 220);
        const strafeWeight = 0.75;
        let sepX = 0;
        let sepZ = 0;

        // Soft steering separation from nearby patrol boats so they flank naturally
        for (let k = 0; k < this.usvs.length; k++) {
          if (k === i) continue;
          const other = this.usvs[k];
          const sx = u.x - other.x;
          const sz = u.z - other.z;
          const sd = Math.hypot(sx, sz);
          const softRange = 44; // (10 + 10) * 2.2
          if (sd > 0.01 && sd < softRange) {
            const w = (1 - sd / softRange) * 1.15;
            sepX += (sx / sd) * w;
            sepZ += (sz / sd) * w;
          }
        }
        // Soft steering separation from Mother-Craft and Tankers/Player
        if (this.bossCorvette) {
          const sx = u.x - this.bossCorvette.x;
          const sz = u.z - this.bossCorvette.z;
          const sd = Math.hypot(sx, sz);
          const softRange = 96; // (10 + 34) * 2.2
          if (sd > 0.01 && sd < softRange) {
            const w = (1 - sd / softRange) * 1.4;
            sepX += (sx / sd) * w;
            sepZ += (sz / sd) * w;
          }
        }
        for (const t of tankers) {
          if (t.destroyed) continue;
          const sx = u.x - t.worldPos.x;
          const sz = u.z - t.worldPos.z;
          const sd = Math.hypot(sx, sz);
          const rOther = t.id === 'player' ? 22 : 28;
          const softRange = (10 + rOther) * 2.2;
          if (sd > 0.01 && sd < softRange) {
            const w = (1 - sd / softRange) * 1.1;
            sepX += (sx / sd) * w;
            sepZ += (sz / sd) * w;
          }
        }

        const moveX = dirX * radialWeight + perpX * strafeWeight + sepX;
        const moveZ = dirZ * radialWeight + perpZ * strafeWeight + sepZ;
        const moveLen = Math.hypot(moveX, moveZ) || 1;
        const vx = (moveX / moveLen) * u.speed;
        const vz = (moveZ / moveLen) * u.speed;
        u.x = THREE.MathUtils.clamp(u.x + vx * delta, -255, 255);
        u.z = THREE.MathUtils.clamp(u.z + vz * delta, -1850, 450);
        const turn = Math.atan2(-vx, -vz) - u.group.rotation.y;
        u.group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-7 * delta));
      }

      // Patrol boat fires visible glowing red/orange projectiles at player
      if (dist < 420 && this.ewTimer <= 0) {
        u.fireTimer -= delta;
        if (u.fireTimer <= 0) {
          u.fireTimer = MISSION_BALANCE.patrolFireIntervalSec;
          const startPos = new THREE.Vector3(u.x, 3.2, u.z);
          const aim = new THREE.Vector3(playerWorldPos.x, 3.5, playerWorldPos.z);
          const dir = aim.sub(startPos).normalize();
          const projMesh = new THREE.Mesh(this.enemyProjGeo, this.enemyProjMat);
          projMesh.position.copy(startPos);
          this.root.add(projMesh);
          this.enemyProjectiles.push({
            mesh: projMesh,
            pos: startPos,
            vel: dir.multiplyScalar(MISSION_BALANCE.patrolProjectileSpeed),
            life: 4.0,
          });
        }
      }

      u.group.position.set(u.x, 0.32 + Math.sin(elapsed * 1.8 + u.bobPhase) * 0.16, u.z);
      u.wake.update(elapsed, 1.6);

      if (dist < 26 && target.id !== 'player') {
        this.applyTankerDamage(
          target,
          tankers,
          14,
          new THREE.Vector3(u.x, 2, u.z),
          onDamage,
          onImpactShake
        );
        u.wake.dispose();
        this.root.remove(u.group);
        this.usvs.splice(i, 1);
      }
    }

    // Resolve against the current pose after steering. Convoy lanes and boss route
    // are prescribed, so move the escort first and let smaller craft yield.
    this.scrapeCooldown = Math.max(0, this.scrapeCooldown - delta);
    const fixed = tankers.filter(t => !t.destroyed && t.id !== 'player')
      .map(t => hull(t.worldPos.x, t.worldPos.z, 0, t.mesh.userData.bounds));
    const boss = this.bossCorvette;
    const flagship = boss && !boss.dying
      ? hull(boss.x, boss.z, boss.group.rotation.y, boss.group.userData.bounds) : null;
    if (flagship) fixed.push(flagship);
    const escort = tankers.find(t => t.id === 'player');
    const player = hull(playerWorldPos.x, playerWorldPos.z, playerYaw,
      escort?.mesh.userData.bounds ?? { length: 135, beam: 20 });
    const scrape = (damage: number) => {
      if (this.scrapeCooldown > 0) return;
      this.scrapeCooldown = 0.75;
      onDamage('player', damage);
      onImpactShake(0.4);
    };
    for (const obstacle of fixed) {
      const push = separation(player, obstacle);
      if (!push) continue;
      onPlayerPush?.(push.x, push.z, 0.7, true);
      player.x = playerWorldPos.x;
      player.z = playerWorldPos.z;
      if (obstacle === flagship) scrape(5);
    }
    fixed.push(player);
    const boats = this.usvs.map(u => hull(u.x, u.z, u.group.rotation.y, u.group.userData.bounds));
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (let i = 0; i < boats.length; i++) {
        const a = boats[i];
        for (let j = 0; j < i; j++) {
          const b = boats[j];
          const push = separation(a, b);
          if (!push) continue;
          a.x += push.x / 2;
          a.z += push.z / 2;
          b.x -= push.x / 2;
          b.z -= push.z / 2;
          moved = true;
        }
        for (const obstacle of fixed) {
          const push = separation(a, obstacle);
          if (!push) continue;
          a.x += push.x;
          a.z += push.z;
          if (obstacle === player) scrape(4);
          moved = true;
        }
      }
      if (!moved) break;
    }
    boats.forEach((a, i) => {
      const u = this.usvs[i];
      u.group.position.x = u.x = a.x;
      u.group.position.z = u.z = a.z;
    });

    // 4b. Update Enemy Patrol Boat Projectiles (deflected by EW Jammer / Chaff)
    for (let i = this.enemyProjectiles.length - 1; i >= 0; i--) {
      const ep = this.enemyProjectiles[i];
      ep.life -= delta;
      ep.pos.addScaledVector(ep.vel, delta);
      ep.mesh.position.copy(ep.pos);

      if (this.ewTimer > 0 || this.kavachTimer > 0) {
        ep.vel.x += (Math.random() - 0.5) * 90 * delta;
        ep.vel.y -= 18 * delta;
      }

      const dPlayer = Math.hypot(ep.pos.x - playerWorldPos.x, ep.pos.z - playerWorldPos.z);
      if (dPlayer < 20) {
        onDamage('player', MISSION_BALANCE.patrolProjectileDamage);
        onImpactShake(0.45);
        this.spawnExplosion(ep.pos.clone(), false);
        this.root.remove(ep.mesh);
        this.enemyProjectiles.splice(i, 1);
        continue;
      }

      if (ep.life <= 0 || ep.pos.y <= 0) {
        this.root.remove(ep.mesh);
        this.enemyProjectiles.splice(i, 1);
      }
    }

    // 5. Update Cruise Missiles
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const ms = this.missiles[i];
      let target = tankers.find((t) => t.id === ms.targetId && !t.destroyed);
      if (!target && !ms.divertedTo) {
        target = this.pickLivingTanker(tankers) ?? undefined;
        if (target) ms.targetId = target.id;
      }
      if (!target && !ms.divertedTo) {
        ms.trail.geometry.dispose();
        (ms.trail.material as THREE.Material).dispose();
        this.root.remove(ms.group);
        this.root.remove(ms.trail);
        this.missiles.splice(i, 1);
        continue;
      }

      const aimPos = ms.divertedTo
        ? ms.divertedTo
        : new THREE.Vector3(target!.worldPos.x, ms.cruiseAlt, target!.worldPos.z);

      const toTarget = aimPos.clone().sub(ms.pos);
      const dist = toTarget.length();

      if (dist > 0.1) {
        const dir = toTarget.normalize();
        ms.pos.addScaledVector(dir, ms.speed * delta);
        if (!ms.divertedTo) {
          ms.pos.y = THREE.MathUtils.lerp(ms.pos.y, ms.cruiseAlt, delta * 1.8);
        }
        ms.group.position.copy(ms.pos);
        ms.group.lookAt(ms.pos.clone().add(dir));
      }

      const arr = ms.trailPositions;
      for (let k = arr.length - 3; k >= 3; k -= 3) {
        arr[k] = arr[k - 3];
        arr[k + 1] = arr[k - 2];
        arr[k + 2] = arr[k - 1];
      }
      arr[0] = ms.pos.x;
      arr[1] = ms.pos.y;
      arr[2] = ms.pos.z;
      ms.trail.geometry.attributes.position.needsUpdate = true;

      if (dist < 18) {
        if (ms.divertedTo) {
          this.neutralizedCount += 1;
          this.spawnExplosion(ms.pos.clone(), false);
        } else if (target) {
          this.applyTankerDamage(
            target,
            tankers,
            20,
            ms.pos.clone(),
            onDamage,
            onImpactShake
          );
        }
        ms.trail.geometry.dispose();
        (ms.trail.material as THREE.Material).dispose();
        this.root.remove(ms.group);
        this.root.remove(ms.trail);
        this.missiles.splice(i, 1);
      }
    }

    // 6. Update Shahed-136 Drones
    for (let i = this.drones.length - 1; i >= 0; i--) {
      const d = this.drones[i];
      if (d.state === 'scrambled') {
        d.pos.addScaledVector(d.scrambleVel, delta);
        d.group.position.copy(d.pos);
        d.group.rotation.z += delta * 4.5;
        if (d.pos.y <= 0.5) {
          this.neutralizedCount += 1;
          this.spawnExplosion(new THREE.Vector3(d.pos.x, 1, d.pos.z), true);
          this.root.remove(d.group);
          this.drones.splice(i, 1);
        }
        continue;
      }

      let target = tankers.find((t) => t.id === d.targetId && !t.destroyed);
      if (!target) {
        target = this.pickLivingTanker(tankers) ?? undefined;
        if (target) d.targetId = target.id;
      }
      if (!target) {
        this.root.remove(d.group);
        this.drones.splice(i, 1);
        continue;
      }

      if (d.state === 'loiter') {
        d.loiterTimer -= delta;
        d.orbitAngle += delta * 0.55;
        const nextX = Math.cos(d.orbitAngle) * d.orbitRadius;
        const nextZ = convoyZ + d.orbitCenterZOffset + Math.sin(d.orbitAngle) * d.orbitRadius;
        const nextPos = new THREE.Vector3(nextX, d.pos.y, nextZ);
        const dir = nextPos.clone().sub(d.pos).normalize();

        d.pos.copy(nextPos);
        d.group.position.copy(d.pos);
        d.group.lookAt(d.pos.clone().add(dir));
        d.group.rotateZ(0.28);

        if (d.loiterTimer <= 0) {
          d.state = 'dive';
        }
      } else {
        const aimPos = new THREE.Vector3(target.worldPos.x, 5.5, target.worldPos.z);
        const toTarget = aimPos.clone().sub(d.pos);
        const dist = toTarget.length();
        const dir = toTarget.normalize();
        d.pos.addScaledVector(dir, d.speed * delta);
        d.group.position.copy(d.pos);
        d.group.lookAt(d.pos.clone().add(dir));

        if (dist < 16) {
          this.applyTankerDamage(
            target,
            tankers,
            16,
            d.pos.clone(),
            onDamage,
            onImpactShake
          );
          this.root.remove(d.group);
          this.drones.splice(i, 1);
        }
      }
    }

    // 7. Localized Tanker Smoke, Deck Fire & Surface Oil Slicks (< 60% or damaged)
    this.smokeSpawnTimer += delta;
    for (const t of tankers) {
      if (t.destroyed) continue;
      if (t.fireLight) {
        t.fireLight.intensity = 55 + Math.sin(elapsed * 16 + t.worldPos.x) * 20;
      }
      if (t.integrity < 75 || t.damagePoints.length > 0) {
        if (t.integrity < 60) {
          let slick = this.oilSlicks.get(t.id);
          if (!slick) {
            slick = new THREE.Mesh(this.oilGeo, this.oilMat);
            this.root.add(slick);
            this.oilSlicks.set(t.id, slick);
          }
          slick.position.set(t.worldPos.x, 0.14, t.worldPos.z + 18);
        }

        if (this.smokeSpawnTimer >= 0.12) {
          const emitPts =
            t.damagePoints.length > 0 ? t.damagePoints : [new THREE.Vector3(0, 8, 0)];
          const pt = emitPts[Math.floor(Math.random() * emitPts.length)];
          const isFire = Math.random() < 0.38;
          const mat = new THREE.MeshBasicMaterial({
            color: isFire ? 0xff6a1a : 0x1a202c,
            transparent: true,
            depthWrite: false,
            opacity: isFire ? 0.88 : 0.65,
          });
          const p = new THREE.Mesh(this.particleGeo, mat);
          p.position.set(
            t.worldPos.x + pt.x + (Math.random() - 0.5) * 4,
            pt.y + (isFire ? 0 : 2),
            t.worldPos.z + pt.z + (Math.random() - 0.5) * 4
          );
          p.scale.setScalar(isFire ? 1.2 : 2.5);
          this.root.add(p);
          this.damageParticles.push({
            mesh: p,
            vel: new THREE.Vector3(4 + (Math.random() - 0.5) * 3, isFire ? 8 : 13, 6),
            age: 0,
            maxAge: isFire ? 0.6 : 2.3,
            isFire,
          });
        }
      }
    }
    if (this.smokeSpawnTimer >= 0.14) this.smokeSpawnTimer = 0;

    for (let i = this.damageParticles.length - 1; i >= 0; i--) {
      const dp = this.damageParticles[i];
      dp.age += delta;
      const frac = dp.age / dp.maxAge;
      if (frac >= 1) {
        (dp.mesh.material as THREE.Material).dispose();
        this.root.remove(dp.mesh);
        this.damageParticles.splice(i, 1);
        continue;
      }
      dp.mesh.position.addScaledVector(dp.vel, delta);
      if (!dp.isFire) {
        dp.mesh.scale.addScalar(delta * 2.2);
      }
      (dp.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - frac) * (dp.isFire ? 0.85 : 0.6);
    }

    // 8. Multi-Layered Explosions, Shockwaves & Debris
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.age += delta;
      const t = ex.age / ex.duration;
      if (t >= 1) {
        (ex.fireball.material as THREE.Material).dispose();
        (ex.core.material as THREE.Material).dispose();
        (ex.smoke.material as THREE.Material).dispose();
        (ex.shockwave.material as THREE.Material).dispose();
        this.root.remove(ex.group);
        this.explosions.splice(i, 1);
        continue;
      }
      const fireScale = 2 + t * 18;
      ex.fireball.scale.setScalar(fireScale);
      (ex.fireball.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.92;

      const coreScale = 1.2 + (1 - t) * 7;
      ex.core.scale.setScalar(coreScale);
      (ex.core.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * 2.1);

      const smokeScale = 3 + t * 26;
      ex.smoke.scale.set(smokeScale * 0.8, smokeScale * 1.4, smokeScale * 0.8);
      ex.smoke.position.y = 3 + t * 22;
      (ex.smoke.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.62;

      ex.shockwave.scale.setScalar(3 + t * 34);
      (ex.shockwave.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.78;

      for (const d of ex.debris) {
        d.vel.y -= 36 * delta;
        d.mesh.position.addScaledVector(d.vel, delta);
        d.mesh.rotation.x += delta * 6;
        d.mesh.rotation.y += delta * 5;
      }
    }

    // Build Radar Blips relative to INS Kolkata
    const blips: RadarBlip[] = [];
    if (this.bossCorvette) {
      blips.push({
        dx: this.bossCorvette.x - playerWorldPos.x,
        dz: this.bossCorvette.z - playerWorldPos.z,
        kind: 'boss',
      });
    }
    for (const b of this.buoys) {
      blips.push({
        dx: b.x - playerWorldPos.x,
        dz: b.z - playerWorldPos.z,
        kind: 'buoy',
      });
    }
    for (const u of this.usvs) {
      blips.push({ dx: u.x - playerWorldPos.x, dz: u.z - playerWorldPos.z, kind: 'usv' });
    }
    for (const ms of this.missiles) {
      blips.push({ dx: ms.pos.x - playerWorldPos.x, dz: ms.pos.z - playerWorldPos.z, kind: 'missile' });
    }
    for (const dr of this.drones) {
      blips.push({ dx: dr.pos.x - playerWorldPos.x, dz: dr.pos.z - playerWorldPos.z, kind: 'drone' });
    }
    for (const m of this.mines) {
      if (m.revealed) {
        blips.push({ dx: m.x - playerWorldPos.x, dz: m.z - playerWorldPos.z, kind: 'mine' });
      }
    }
    if (this.missionId === 2) {
      for (const t of tankers) {
        if (!t.destroyed && t.id !== 'player') {
          blips.push({ dx: t.worldPos.x - playerWorldPos.x, dz: t.worldPos.z - playerWorldPos.z, kind: 'tanker' });
        }
      }
    }

    const objectiveText =
      this.missionStep === 1
        ? STORY.objectives[1].title(this.patrolKills, this.patrolTotal)
        : this.missionStep === 2
          ? STORY.objectives[2].title(this.buoyKills, this.buoyTotal)
          : STORY.objectives[3].title();

    const targetsRemaining =
      this.missionStep === 1
        ? Math.max(0, this.patrolTotal - this.patrolKills)
        : this.missionStep === 2
          ? Math.max(0, this.buoyTotal - this.buoyKills)
          : this.bossCorvette
            ? 1
            : 0;

    return {
      minesRevealed,
      usvActive: this.usvs.length,
      missilesActive: this.missiles.length,
      dronesActive: this.drones.length,
      missileLockWarning: this.missiles.some((m) => !m.divertedTo),
      minefieldWarning: minesRevealed > 0 && nearestMineDistance < 220,
      nearestMineDistance,
      neutralizedCount: this.neutralizedCount,
      targetsRemaining,
      score: this.score,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      sectorNumber: this.missionStep,
      missionStep: this.missionStep,
      objectiveText,
      patrolKills: this.patrolKills,
      patrolTotal: this.patrolTotal,
      buoyKills: this.buoyKills,
      buoyTotal: this.buoyTotal,
      brahmosCharge: this.brahmosCharge,
      bossShieldActive: this.missionStep < 3,
      bossHealthPercent: this.bossCorvette
        ? Math.max(0, Math.round((this.bossCorvette.hp / this.bossCorvette.maxHp) * 100))
        : null,
      bossShieldPercent: this.missionStep < 3 ? 100 : 0,
      brahmosReady:
        this.missionStep === 3 &&
        this.bossCorvette !== null &&
        this.bossCorvette.inPhaseB,
      mineHitsTaken: this.mineHitsTaken,
      missionComplete: this.missionComplete,
      radar: { playerYaw, blips },
    };
  }

  dispose(): void {
    this.mineBodyGeo.dispose();
    this.mineHornGeo.dispose();
    this.mineMat.dispose();
    this.mineRingGeo.dispose();
    this.missileBodyGeo.dispose();
    this.missileNoseGeo.dispose();
    this.missileFlameGeo.dispose();
    this.missileBodyMat.dispose();
    this.missileFlameMat.dispose();
    this.explosionGeo.dispose();
    this.shockwaveGeo.dispose();
    this.debrisGeo.dispose();
    this.debrisMat.dispose();
    this.tracerGeo.dispose();
    this.tracerMat.dispose();
    this.shellGeo.dispose();
    this.shellMat.dispose();
    this.enemyProjGeo.dispose();
    this.enemyProjMat.dispose();
    this.bossProjGeo.dispose();
    this.bossProjMat.dispose();
    this.scorchGeo.dispose();
    this.scorchMat.dispose();
    this.particleGeo.dispose();
    this.oilGeo.dispose();
    this.oilMat.dispose();
    this.ewDome.geometry.dispose();
    (this.ewDome.material as THREE.Material).dispose();
    this.sonarWave.geometry.dispose();
    (this.sonarWave.material as THREE.Material).dispose();
    for (const u of this.usvs) u.wake.dispose();
    if (this.bossCorvette) this.bossCorvette.wake.dispose();
    for (const bm of this.brahmosMissiles) {
      bm.trail.geometry.dispose();
      (bm.trail.material as THREE.Material).dispose();
    }
    for (const ms of this.missiles) {
      ms.trail.geometry.dispose();
      (ms.trail.material as THREE.Material).dispose();
    }
    for (const dp of this.damageParticles) {
      (dp.mesh.material as THREE.Material).dispose();
    }
    this.scene.remove(this.root);
  }
}
