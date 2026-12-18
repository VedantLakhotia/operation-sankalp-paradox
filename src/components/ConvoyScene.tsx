import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createEnvironment } from '../engine/environment';
import { FleetAssetManager } from '../engine/assetManager';
import { createShipWake, WakeHandle } from '../engine/wakes';
import { NavalAudioEngine } from '../engine/audio';
import { PlayerController } from '../engine/playerController';
import { TankerTarget, ThreatDirector } from '../engine/threats';
import { MISSION_BALANCE } from '../game/balance';
import type {
  CameraMode,
  CountermeasureId,
  LoadProgress,
  MissionId,
  MissionState,
  PlayerTelemetry,
  ThreatSummary,
  TimeOfDayMode,
} from '../types/fleet';
import { STORY } from '../game/story';

interface ConvoySceneProps {
  helm: React.RefObject<Set<string>>;
  missionId: MissionId;
  cameraMode: CameraMode;
  timeOfDay: TimeOfDayMode;
  missionState: MissionState;
  muted: boolean;
  restartToken: number;
  countermeasureRequest: { id: CountermeasureId; seq: number } | null;
  brahmosRequestSeq: number;
  systemCue?: { kind: 'cooldown' | 'ready'; seq: number } | null;
  onRequestBrahMos: () => void;
  onLoadProgress: (progress: LoadProgress) => void;
  onPlayerDamage: (hullIntegrity: number) => void;
  onPlayerDestroyed: () => void;
  onMissionComplete: () => void;
  onTelemetryUpdate: (telemetry: PlayerTelemetry) => void;
  onThreatUpdate: (summary: ThreatSummary) => void;
  onKillFeed?: (event: string) => void;
  onRadioAlert?: (text: string, tone: 'info' | 'alert' | 'success') => void;
}

export const ConvoyScene: React.FC<ConvoySceneProps> = ({
  helm,
  missionId,
  cameraMode,
  timeOfDay,
  missionState,
  muted,
  restartToken,
  countermeasureRequest,
  brahmosRequestSeq,
  systemCue,
  onRequestBrahMos,
  onLoadProgress,
  onPlayerDamage,
  onPlayerDestroyed,
  onMissionComplete,
  onTelemetryUpdate,
  onThreatUpdate,
  onKillFeed,
  onRadioAlert,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  const missionIdRef = useRef<MissionId>(missionId);
  const missionStateRef = useRef<MissionState>(missionState);
  const missionStepRef = useRef<1 | 2 | 3>(1);
  const transitionRef = useRef<{ active: boolean; progress: number }>({ active: false, progress: 1 });
  const resetCallbackRef = useRef<(() => void) | null>(null);
  const triggerCmRef = useRef<((id: CountermeasureId) => void) | null>(null);
  const triggerBrahMosRef = useRef<(() => void) | null>(null);
  const audioRef = useRef<NavalAudioEngine | null>(null);
  const setTimeOfDayRef = useRef<((mode: TimeOfDayMode) => void) | null>(null);
  const timeOfDayMountedRef = useRef(false);

  const callbacksRef = useRef({
    onLoadProgress,
    onPlayerDamage,
    onPlayerDestroyed,
    onMissionComplete,
    onTelemetryUpdate,
    onThreatUpdate,
    onKillFeed,
    onRadioAlert,
    onRequestBrahMos,
  });
  callbacksRef.current = {
    onLoadProgress,
    onPlayerDamage,
    onPlayerDestroyed,
    onMissionComplete,
    onTelemetryUpdate,
    onThreatUpdate,
    onKillFeed,
    onRadioAlert,
    onRequestBrahMos,
  };

  useEffect(() => {
    missionIdRef.current = missionId;
    if (missionStateRef.current === 'briefing') {
      resetCallbackRef.current?.();
    }
  }, [missionId]);

  useEffect(() => {
    if (cameraModeRef.current !== cameraMode) {
      cameraModeRef.current = cameraMode;
      transitionRef.current = { active: true, progress: 0 };
      audioRef.current?.playSystemReport('ready');
    }
  }, [cameraMode]);

  useEffect(() => {
    const prev = missionStateRef.current;
    missionStateRef.current = missionState;
    if (missionState === 'active') {
      audioRef.current?.unlock();
      if (prev !== 'active' && prev !== 'paused') {
        audioRef.current?.playMissionStart();
      }
    } else if (missionState === 'failed' && prev !== 'failed') {
      audioRef.current?.playMissionFailed();
    }
    audioRef.current?.setBgmState(missionState, missionStepRef.current);
  }, [missionState]);

  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    setTimeOfDayRef.current?.(timeOfDay);
    if (timeOfDayMountedRef.current) {
      audioRef.current?.playSystemReport('ready');
    } else {
      timeOfDayMountedRef.current = true;
    }
  }, [timeOfDay]);

  useEffect(() => {
    if (systemCue) {
      audioRef.current?.unlock();
      audioRef.current?.playSystemReport(systemCue.kind);
    }
  }, [systemCue]);

  useEffect(() => {
    if (restartToken > 0) {
      resetCallbackRef.current?.();
    }
  }, [restartToken]);

  useEffect(() => {
    if (countermeasureRequest) {
      audioRef.current?.unlock();
      triggerCmRef.current?.(countermeasureRequest.id);
    }
  }, [countermeasureRequest]);

  useEffect(() => {
    if (brahmosRequestSeq > 0) {
      audioRef.current?.unlock();
      triggerBrahMosRef.current?.();
    }
  }, [brahmosRequestSeq]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let animationFrameId = 0;

    const audio = new NavalAudioEngine();
    audioRef.current = audio;

    const unlockAudio = () => audio.unlock();
    let dashRequested = false;
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'Space' && !e.repeat && missionStateRef.current === 'active') {
        dashRequested = true;
      }
      if (e.key.toLowerCase() === 'f' && !e.repeat && missionStateRef.current === 'active') {
        callbacksRef.current.onRequestBrahMos();
      }
      audio.unlock();
      keys.add(e.key.toLowerCase());
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
    };
    const onWindowBlur = () => {
      keys.clear();
      helm.current.clear();
      isFiringHeld = false;
      isShiftHeld = false;
      controls.mouseButtons.LEFT = null as unknown as THREE.MOUSE;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('pointerdown', unlockAudio, { passive: true });

    // 1. Renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !window.matchMedia('(pointer: coarse)').matches;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // 2. Scene & Camera
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      52,
      container.clientWidth / container.clientHeight,
      2,
      9500
    );
    // Start in Elevated Unobstructed Tactical Naval Combat View
    camera.position.set(-135, 118, 115);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.touches.ONE = null as unknown as THREE.TOUCH;
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.maxPolarAngle = Math.PI * 0.488;
    controls.minDistance = 24;
    controls.maxDistance = 1550;
    controls.mouseButtons = {
      LEFT: null as unknown as THREE.MOUSE,
      MIDDLE: THREE.MOUSE.ROTATE,
      RIGHT: null as unknown as THREE.MOUSE,
    };
    controls.target.set(5, 0, -145);
    controls.update();

    // 3. Direct hardware-accelerated rendering (no heavy post-processing for smooth FPS)

    // 4. Environment & Fleet
    const env = createEnvironment(scene, renderer);
    setTimeOfDayRef.current = env.setTimeOfDay;
    env.setTimeOfDay(timeOfDay);
    const assetManager = new FleetAssetManager();
    const threatDirector = new ThreatDirector(scene, assetManager, audio);

    let playerController: PlayerController | null = null;
    let playerWake: WakeHandle | null = null;
    let kolkataRadarMesh: THREE.Mesh | null = null;
    let kolkataTurretGroup: THREE.Group | null = null;
    let shakeIntensity = 0;
    let cameraBank = 0;
    let cameraRecoil = 0;
    let dashPullBack = 0;

    const playerTarget: TankerTarget = {
      id: 'player',
      mesh: new THREE.Group(),
      integrity: 100,
      destroyed: false,
      worldPos: new THREE.Vector3(0, 0, 0),
      damagePoints: [],
    };

    const sonarGeo = new THREE.RingGeometry(0.985, 1.0, 64);
    sonarGeo.rotateX(-Math.PI / 2);
    const sonarMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      depthWrite: false,
      opacity: 0.34,
      side: THREE.DoubleSide,
    });
    const sonarRingMesh = new THREE.Mesh(sonarGeo, sonarMat);
    sonarRingMesh.position.y = 0.25;
    sonarRingMesh.visible = false;
    scene.add(sonarRingMesh);

    // Subtle cyan tactical ring tightly around INS Kolkata (D63)
    const shipRingGeo = new THREE.RingGeometry(16, 28, 80);
    shipRingGeo.rotateX(-Math.PI / 2);
    const shipRingMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 } },
      vertexShader: `
        varying vec2 coord;
        void main() {
          coord = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 coord;
        uniform float time;
        void main() {
          float r = length(coord);
          float phase = fract(time * 0.55);
          float line = 1. - smoothstep(0.15, 0.7, abs(r - 26.));
          float ripple = exp(-abs(r - 17. - phase * 10.)) * sin(phase * 3.14159);
          gl_FragColor = vec4(0.14, 0.81, 1., line * 0.42 + ripple * 0.34);
        }`,
    });
    const shipRingMesh = new THREE.Mesh(shipRingGeo, shipRingMat);
    shipRingMesh.position.y = 0.35;
    shipRingMesh.visible = false;
    scene.add(shipRingMesh);

    // Stage 2: Extraction / Safe Zone marker at z = -1550
    const safeZoneGeo = new THREE.RingGeometry(155, 165, 48);
    safeZoneGeo.rotateX(-Math.PI / 2);
    const safeZoneMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const safeZoneMesh = new THREE.Mesh(safeZoneGeo, safeZoneMat);
    safeZoneMesh.position.set(0, 1, -1550);
    // Paired approach beacons frame the two merchant lanes.
    const gateGeo = new THREE.CylinderGeometry(0.7, 2.4, 42, 12);
    const gateMat = new THREE.MeshBasicMaterial({ color: 0x69ffcd });
    for (const side of [-1, 1]) {
      for (let row = 0; row < 3; row++) {
        const beacon = new THREE.Mesh(gateGeo, gateMat);
        beacon.scale.y = 1 - row * 0.2;
        beacon.position.set(side * (118 + row * 12), 19 * beacon.scale.y, row * 58);
        safeZoneMesh.add(beacon);
      }
    }
    safeZoneMesh.visible = false;
    scene.add(safeZoneMesh);

    interface ConvoyTankerState {
      name: string;
      target: TankerTarget;
      wake: WakeHandle;
      laneX: number;
      z: number;
    }
    const convoyTankers: ConvoyTankerState[] = [];
    let fleetLoaded = false;

    const syncConvoyTankers = (mId: MissionId) => {
      for (const ct of convoyTankers) {
        ct.wake.dispose();
        scene.remove(ct.target.mesh);
      }
      convoyTankers.length = 0;
      safeZoneMesh.visible = mId === 2;
      if (mId !== 2 || !fleetLoaded) return;

      const specs = [
        { id: 'tanker-1', name: 'MT DESH VAIBHAV', x: -68, z: -135 },
        { id: 'tanker-2', name: 'MT SWARNA JAYANTI', x: 68, z: -195 },
      ];
      for (const sp of specs) {
        const asset = assetManager.instantiateNormalized('tanker', {
          targetLength: 118,
          draftFraction: 0.14,
        });
        const wake = createShipWake(asset.length, asset.beam, 0.42);
        asset.root.add(wake.mesh);
        asset.root.position.set(sp.x, 0.4, sp.z);
        scene.add(asset.root);
        convoyTankers.push({
          name: sp.name,
          wake,
          laneX: sp.x,
          z: sp.z,
          target: {
            id: sp.id,
            mesh: asset.root,
            integrity: 100,
            destroyed: false,
            worldPos: new THREE.Vector3(sp.x, 0, sp.z),
            damagePoints: [],
          },
        });
      }
    };

    const courseLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const courseLineMat = new THREE.LineDashedMaterial({
      color: 0x22d3ee,
      dashSize: 8,
      gapSize: 5,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    });
    const courseLine = new THREE.Line(courseLineGeo, courseLineMat);
    courseLine.visible = false;
    scene.add(courseLine);

    // Open Sea Arena boundary markers removed in Hunter-Killer pivot (ocean & cliffs remain)

    // 3D Mouse Aiming Reticle (Glowing Cyan Ballistic Circle) + Muzzle Flash
    const aimReticleGeo = new THREE.RingGeometry(4.8, 7.2, 28);
    aimReticleGeo.rotateX(-Math.PI / 2);
    const aimReticleMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const aimReticleMesh = new THREE.Mesh(aimReticleGeo, aimReticleMat);
    aimReticleMesh.visible = false;
    scene.add(aimReticleMesh);

    // Predictive Target Lead Reticle for moving USVs/Drones/Missiles
    const leadReticleGeo = new THREE.RingGeometry(3.2, 4.6, 20);
    leadReticleGeo.rotateX(-Math.PI / 2);
    const leadReticleMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const leadReticleMesh = new THREE.Mesh(leadReticleGeo, leadReticleMat);
    leadReticleMesh.visible = false;
    scene.add(leadReticleMesh);

    // Pooled White Bow-Spray Foam Particles (180 particles)
    const SPRAY_COUNT = 180;
    const sprayPositions = new Float32Array(SPRAY_COUNT * 3);
    const sprayVels = new Float32Array(SPRAY_COUNT * 3);
    const sprayAges = new Float32Array(SPRAY_COUNT);
    for (let i = 0; i < SPRAY_COUNT; i++) {
      sprayAges[i] = Math.random();
      sprayPositions[i * 3 + 1] = -20;
    }
    const sprayGeo = new THREE.BufferGeometry();
    sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPositions, 3));
    const sprayMat = new THREE.PointsMaterial({
      color: 0xf1f5f9,
      size: 2.1,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
    scene.add(sprayPoints);
    let sprayCursor = 0;
    const emitBowSpray = (bx: number, bz: number, yaw: number, speed: number) => {
      if (speed < 4) return;
      const idx = sprayCursor;
      sprayCursor = (sprayCursor + 1) % SPRAY_COUNT;
      const side = Math.random() < 0.5 ? -1 : 1;
      sprayPositions[idx * 3] = bx + (Math.random() - 0.5) * 3;
      sprayPositions[idx * 3 + 1] = 0.6;
      sprayPositions[idx * 3 + 2] = bz + (Math.random() - 0.5) * 3;

      const outAngle = yaw + side * (Math.PI * 0.42);
      const outSpd = 6 + Math.random() * 8;
      sprayVels[idx * 3] = -Math.sin(outAngle) * outSpd;
      sprayVels[idx * 3 + 1] = 3.5 + Math.random() * 4.5;
      sprayVels[idx * 3 + 2] = -Math.cos(outAngle) * outSpd;
      sprayAges[idx] = 0;
    };

    const muzzleFlashGeo = new THREE.SphereGeometry(3.2, 10, 10);
    const muzzleFlashMat = new THREE.MeshBasicMaterial({
      color: 0xffb703,
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    const muzzleFlashMesh = new THREE.Mesh(muzzleFlashGeo, muzzleFlashMat);
    muzzleFlashMesh.visible = false;
    scene.add(muzzleFlashMesh);

    let aimPoint: THREE.Vector3 | null = null;
    let aimLocked = false;
    let isFiringHeld = false;
    let firePointer = -1;
    let gunCooldown = 0;
    let gunHeat = 0;
    let gunOverheatTimer = 0;
    let muzzleFlashTimer = 0;

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2(0, 0);
    const oceanPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint = new THREE.Vector3();

    const updateAimFromPointer = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onCanvasPointerMove = (e: PointerEvent) => {
      updateAimFromPointer(e.clientX, e.clientY);
    };

    const onCanvasPointerDown = (e: PointerEvent) => {
      if (missionStateRef.current !== 'active') return;
      audio.unlock();
      updateAimFromPointer(e.clientX, e.clientY);

      if (e.button === 0 && !e.shiftKey) {
        firePointer = e.pointerId;
        isFiringHeld = true;
      } else if (e.button === 2) {
        callbacksRef.current.onRequestBrahMos();
      }
    };

    let isShiftHeld = false;
    const onKeyShiftSync = (e: KeyboardEvent) => {
      isShiftHeld = e.shiftKey;
      controls.mouseButtons.LEFT = e.shiftKey
        ? THREE.MOUSE.ROTATE
        : (null as unknown as THREE.MOUSE);
    };
    window.addEventListener('keydown', onKeyShiftSync);
    window.addEventListener('keyup', onKeyShiftSync);

    const onCanvasPointerUp = (e: PointerEvent) => {
      if (e.pointerId === firePointer && (e.button === 0 || e.type === 'pointercancel')) {
        firePointer = -1;
        isFiringHeld = false;
      }
    };

    const onCanvasContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    renderer.domElement.addEventListener('pointermove', onCanvasPointerMove);
    renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);
    renderer.domElement.addEventListener('contextmenu', onCanvasContextMenu);
    window.addEventListener('pointerup', onCanvasPointerUp);
    window.addEventListener('pointercancel', onCanvasPointerUp);

    triggerCmRef.current = (id: CountermeasureId) => {
      const px = playerController?.x ?? 0;
      const pz = playerController?.z ?? 0;
      threatDirector.triggerCountermeasure(
        id,
        new THREE.Vector3(px, 0, pz),
        pz
      );
    };

    triggerBrahMosRef.current = () => {
      const px = playerController?.x ?? 0;
      const pz = playerController?.z ?? 0;
      raycaster.setFromCamera(pointerNdc, camera);
      const launchPos = new THREE.Vector3(px, 12, pz - 12);
      const fallback = aimPoint ? aimPoint.clone() : new THREE.Vector3(px, 2, pz - 250);
      threatDirector.launchBrahMos(launchPos, raycaster.ray, fallback);
      shakeIntensity = Math.max(shakeIntensity, 1.35);
      cameraRecoil = Math.min(1.0, cameraRecoil + 0.85);
    };

    const resetSimulation = () => {
      if (!fleetLoaded) return;
      playerController?.reset();
      playerTarget.integrity = 100;
      playerTarget.destroyed = false;
      playerTarget.damagePoints = [];
      playerTarget.fireLight?.removeFromParent();
      playerTarget.fireLight = undefined;
      for (const child of [...playerTarget.mesh.children]) {
        if (child.name === 'impact-scorch') child.removeFromParent();
      }
      playerTarget.worldPos.set(0, 0, 0);
      shakeIntensity = 0;
      cameraBank = 0;
      cameraRecoil = 0;
      dashPullBack = 0;
      isFiringHeld = false;
      gunCooldown = 0;
      gunHeat = 0;
      gunOverheatTimer = 0;
      dashRequested = false;
      missionVictorySent = false;

      worldPopups.length = 0;
      hitMarkerTimer = 0;
      damageVignette = 0;
      missionStepRef.current = 1;
      syncConvoyTankers(missionIdRef.current);
      threatDirector.reset(0, missionIdRef.current);
      if (missionStateRef.current === 'active') {
        audio.resetBgm();
      }

      camera.position.set(0, 56, 155);
      controls.target.set(0, 8, -95);
      controls.update();
    };

    resetCallbackRef.current = resetSimulation;

    const spawnFleet = async () => {
      try {
        await assetManager.preloadAll((loaded, total, label) => {
          if (disposed) return;
          callbacksRef.current.onLoadProgress({
            loaded,
            total,
            currentAsset: label,
            ready: false,
          });
        });

        if (disposed) return;

        // INS Kolkata (D63) + Navigation Lights, Bridge Glow & Rotating Top Mast Radar
        const kolkata = assetManager.instantiateNormalized('destroyer', {
          targetLength: 135,
          draftFraction: 0.14,
        });
        playerWake = createShipWake(kolkata.length, kolkata.beam);
        kolkata.root.add(playerWake.mesh);

        // Port (Red) & Starboard (Green) Navigation Lights
        const navLightGeo = new THREE.SphereGeometry(0.85, 8, 8);
        const portLight = new THREE.Mesh(
          navLightGeo,
          new THREE.MeshBasicMaterial({ color: 0xff2a2a })
        );
        portLight.position.set(-7.5, 12.5, -14);
        const stbdLight = new THREE.Mesh(
          navLightGeo,
          new THREE.MeshBasicMaterial({ color: 0x22ff66 })
        );
        stbdLight.position.set(7.5, 12.5, -14);

        // Warm Bridge Cabin Windows & Night Ops Light
        const bridgeGlow = new THREE.Mesh(
          new THREE.BoxGeometry(5.5, 1.4, 2.2),
          new THREE.MeshBasicMaterial({ color: 0xffd27d })
        );
        bridgeGlow.position.set(0, 14.5, -18);
        const bridgePointLight = new THREE.PointLight(0xffcf70, 28, 85, 1.6);
        bridgePointLight.position.set(0, 16, -18);

        // Rotating Top Mast Radar Array
        kolkataRadarMesh = new THREE.Mesh(
          new THREE.BoxGeometry(8.5, 1.1, 1.4),
          new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.7, roughness: 0.3 })
        );
        kolkataRadarMesh.position.set(0, 25.5, -6);

        // Rotating 76mm OTO Melara Bow Turret
        kolkataTurretGroup = new THREE.Group();
        kolkataTurretGroup.position.set(0, 8.8, -36);
        const turretDome = new THREE.Mesh(
          new THREE.BoxGeometry(4.2, 2.6, 5.2),
          new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.4 })
        );
        const turretBarrel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.38, 8.5, 8),
          new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.3 })
        );
        turretBarrel.rotation.x = Math.PI / 2;
        turretBarrel.position.set(0, 0.3, -5.5);
        kolkataTurretGroup.add(turretDome, turretBarrel);

        kolkata.root.add(
          portLight,
          stbdLight,
          bridgeGlow,
          bridgePointLight,
          kolkataRadarMesh,
          kolkataTurretGroup
        );
        scene.add(kolkata.root);
        playerController = new PlayerController(kolkata.root, playerWake, {
          startX: 0,
          startZ: 0,
          arenaHalfWidth: 275,
          arenaMinZ: -1850,
          arenaMaxZ: 450,
        });
        playerTarget.mesh = kolkata.root;

        fleetLoaded = true;
        syncConvoyTankers(missionIdRef.current);
        threatDirector.reset(0, missionIdRef.current);

        callbacksRef.current.onLoadProgress({
          loaded: 4,
          total: 4,
          currentAsset: 'complete',
          ready: true,
        });
      } catch (err) {
        if (disposed) return;
        callbacksRef.current.onLoadProgress({
          loaded: 0,
          total: 4,
          currentAsset: 'error',
          ready: false,
          error: err instanceof Error ? err.message : 'Failed to load 3D fleet assets',
        });
      }
    };

    // StrictMode immediately tears down the first mount in development.
    queueMicrotask(() => { if (!disposed) void spawnFleet(); });

    const chaseLocalOffset = new THREE.Vector3(0, 56, 155);
    const chaseLocalLook = new THREE.Vector3(0, 8, -95);
    const bridgeLocalOffset = new THREE.Vector3(0, 28, 68);
    const bridgeLocalLook = new THREE.Vector3(0, 8, -140);
    const overviewOffset = new THREE.Vector3(0, 240, 320);
    const overviewLook = new THREE.Vector3(0, 0, -80);
    const yAxis = new THREE.Vector3(0, 1, 0);

    const desiredCamPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();
    const tempVec = new THREE.Vector3();
    const prevCamPos = new THREE.Vector3();
    const backDir = new THREE.Vector3();
    const playerWorldPos = new THREE.Vector3();

    const clock = new THREE.Clock();
    let elapsed = 0;
    let hudSyncTimer = 0;
    let sonarPingTimer = 0;
    let missionVictorySent = false;
    let damageVignette = 0;

    interface ScreenPopup {
      worldPos: THREE.Vector3;
      text: string;
      color: string;
      age: number;
    }
    const worldPopups: ScreenPopup[] = [];
    let hitMarkerTimer = 0;
    const hitMarkerWorldPos = new THREE.Vector3();
    const projVec = new THREE.Vector3();

    const handleEntityDamage = (targetId: string, damage: number) => {
      if (targetId !== 'player') {
        const ct = convoyTankers.find((x) => x.target.id === targetId);
        if (!ct || ct.target.destroyed) return;
        ct.target.integrity = Math.max(0, Math.round(ct.target.integrity - damage));
        if (ct.target.integrity <= 0) {
          ct.target.destroyed = true;
          ct.wake.dispose();
          scene.remove(ct.target.mesh);
          audio.playBridgeAlarm();
          callbacksRef.current.onRadioAlert?.(`MAYDAY: ${ct.name} SUNK!`, 'alert');
          if (convoyTankers.every((x) => x.target.destroyed)) {
            callbacksRef.current.onPlayerDestroyed();
          }
        }
        return;
      }
      if (!playerController || playerTarget.destroyed) return;
      const nextHull = playerController.takeDamage(damage);
      playerTarget.integrity = nextHull;
      if (nextHull <= 0) {
        playerTarget.destroyed = true;
        callbacksRef.current.onPlayerDestroyed();
      }
      damageVignette = 0.85;
      callbacksRef.current.onPlayerDamage(nextHull);
    };

    const handleImpactShake = (intensity: number) => {
      shakeIntensity = Math.min(2.8, Math.max(shakeIntensity, intensity));
    };

    const simulate = (delta: number) => {
      elapsed += delta;

      const waterUniforms = env.water.material.uniforms;
      if (waterUniforms['time']) {
        waterUniforms['time'].value += delta * 0.85;
      }
      env.updateAtmosphere(delta, elapsed);

      // Wave-synced ocean swell sampler for realistic naval buoyancy
      const sampleWave = (wx: number, wz: number) =>
        Math.sin(wx * 0.035 + elapsed * 1.4) * 0.45 +
        Math.cos(wz * 0.028 + elapsed * 1.15) * 0.42;

      // Update pooled white bow-spray foam particles
      for (let i = 0; i < SPRAY_COUNT; i++) {
        sprayAges[i] += delta * 1.45;
        if (sprayAges[i] < 1.0) {
          sprayVels[i * 3 + 1] -= 14 * delta;
          sprayPositions[i * 3] += sprayVels[i * 3] * delta;
          sprayPositions[i * 3 + 1] += sprayVels[i * 3 + 1] * delta;
          sprayPositions[i * 3 + 2] += sprayVels[i * 3 + 2] * delta;
          if (sprayPositions[i * 3 + 1] < 0.1) sprayPositions[i * 3 + 1] = 0.1;
        } else {
          sprayPositions[i * 3 + 1] = -20;
        }
      }
      sprayGeo.attributes.position.needsUpdate = true;

      const isActive = missionStateRef.current === 'active' && fleetLoaded;

      // 1. Snappy WASD / Arrow Helm + Space Evasive Dash
      let lastSpeedKnots = 0;
      let lastHeadingDeg = 0;
      let lastTelegraph: PlayerTelemetry['telegraph'] = 'IDLE';

      if (playerController && isActive) {
        const dash = helm.current.delete('dash');
        const input = helm.current.size ? new Set([...keys, ...helm.current]) : keys;
        const step = playerController.update(delta, elapsed, input, dashRequested || dash, sampleWave);
        dashRequested = false;

        lastSpeedKnots = step.speedKnots;
        lastHeadingDeg = step.headingDeg;
        lastTelegraph = step.telegraph;

        playerTarget.worldPos.copy(playerController.worldPos);
        playerWorldPos.copy(playerController.worldPos);

        if (kolkataRadarMesh) {
          kolkataRadarMesh.rotation.y += delta * 3.2;
        }
        audio.setTurbineSpeed(Math.abs(playerController.speed) / 40);

        // Bow-spray foam particles + extra foam burst on Spacebar Evasive Dash
        emitBowSpray(step.bowX, step.bowZ, playerController.yaw, Math.abs(playerController.speed));
        if (Math.abs(playerController.speed) > 22) {
          emitBowSpray(step.bowX, step.bowZ, playerController.yaw, Math.abs(playerController.speed));
        }
        if (step.dashTriggered) {
          for (let b = 0; b < 28; b++) {
            emitBowSpray(
              playerController.x - Math.sin(playerController.yaw) * (20 + Math.random() * 45),
              playerController.z - Math.cos(playerController.yaw) * (20 + Math.random() * 45),
              playerController.yaw,
              60
            );
          }
          shakeIntensity = Math.max(shakeIntensity, 0.45);
        }

        // Update INS Kolkata tactical ring & 3D mouse aiming reticle + predictive Lead Reticle
        shipRingMesh.position.set(playerController.x, 0.94, playerController.z);
        shipRingMat.uniforms.time.value = elapsed;

        raycaster.setFromCamera(pointerNdc, camera);
        const snap = threatDirector.findAimAssistTarget(raycaster.ray);
        if (snap) {
          aimPoint = snap.pos.clone();
          aimLocked = true;
          const distToTarget = aimPoint.distanceTo(playerWorldPos);
          const leadTime = distToTarget / 310;
          const leadPos = aimPoint.clone().addScaledVector(snap.vel, leadTime);
          leadReticleMesh.visible = snap.vel.lengthSq() > 4;
          leadReticleMesh.position.set(leadPos.x, Math.max(0.94, leadPos.y), leadPos.z);
          leadReticleMesh.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.12);
          aimPoint.copy(leadPos);
        } else if (raycaster.ray.intersectPlane(oceanPlane, hitPoint)) {
          aimPoint = hitPoint.clone();
          aimLocked = false;
          leadReticleMesh.visible = false;
        }

        if (aimPoint) {
          aimReticleMesh.visible = true;
          aimReticleMesh.position.set(aimPoint.x, Math.max(0.94, aimPoint.y), aimPoint.z);
          aimReticleMat.color.setHex(aimLocked ? 0xff3b30 : 0x22d3ee);
          aimReticleMesh.scale.setScalar(
            aimLocked ? 1.25 + Math.sin(elapsed * 8) * 0.15 : 1.0
          );

          if (kolkataTurretGroup) {
            const worldAimYaw = Math.atan2(
              -(aimPoint.x - playerController.x),
              -(aimPoint.z - playerController.z)
            );
            kolkataTurretGroup.rotation.y = worldAimYaw - playerController.yaw;
          }

          const linePos = courseLine.geometry.attributes.position as THREE.BufferAttribute;
          const turretX = playerController.x - Math.sin(playerController.yaw) * 36;
          const turretZ = playerController.z - Math.cos(playerController.yaw) * 36;
          linePos.setXYZ(0, turretX, 8.8, turretZ);
          linePos.setXYZ(1, aimPoint.x, Math.max(0.5, aimPoint.y), aimPoint.z);
          linePos.needsUpdate = true;
          courseLine.computeLineDistances();
          courseLine.visible = true;
        }

        // Fire 76mm OTO Melara main gun with thermal cadence
        gunCooldown = Math.max(0, gunCooldown - delta);
        if (gunOverheatTimer > 0) {
          gunOverheatTimer = Math.max(0, gunOverheatTimer - delta);
          gunHeat = Math.max(0, gunHeat - MISSION_BALANCE.gunCoolPerSec * 1.4 * delta);
        } else {
          gunHeat = Math.max(0, gunHeat - MISSION_BALANCE.gunCoolPerSec * delta);
        }

        if (isFiringHeld && gunCooldown <= 0 && gunOverheatTimer <= 0 && aimPoint) {
          gunCooldown = MISSION_BALANCE.primaryFireCooldownSec;
          gunHeat = Math.min(1, gunHeat + MISSION_BALANCE.gunHeatPerShot);
          if (gunHeat >= 1) {
            gunOverheatTimer = MISSION_BALANCE.gunOverheatLockSec;
            worldPopups.push({
              worldPos: new THREE.Vector3(playerController.x, 18, playerController.z),
              text: 'CANNON COOLING...',
              color: '#fbbf24',
              age: 0,
            });
          }
          const muzzlePos = new THREE.Vector3(
            playerController.x - Math.sin(playerController.yaw) * 36,
            8.8,
            playerController.z - Math.cos(playerController.yaw) * 36
          );
          threatDirector.firePlayerShell(muzzlePos, aimPoint, false);
          muzzleFlashMesh.position.copy(muzzlePos);
          muzzleFlashMesh.visible = true;
          muzzleFlashTimer = 0.09;
          shakeIntensity = Math.max(shakeIntensity, 0.25);
          cameraRecoil = Math.min(0.6, cameraRecoil + 0.28);
        }

        if (muzzleFlashTimer > 0) {
          muzzleFlashTimer -= delta;
          muzzleFlashMat.opacity = Math.max(0, muzzleFlashTimer / 0.1);
          if (muzzleFlashTimer <= 0) muzzleFlashMesh.visible = false;
        }

        const targetRadius = 220;
        const nextRadius = THREE.MathUtils.lerp(sonarRingMesh.scale.x, targetRadius, delta * 3.0);
        sonarRingMesh.scale.setScalar(nextRadius);
        sonarRingMesh.position.set(playerController.x, 0.88, playerController.z);
        sonarMat.opacity = 0.14;

        // Dynamic Speed FOV (51° -> 57° during Evasive Dash) + subtle pull-back & banking
        const dashActive = playerController.dashTimer > 0;
        const targetFov = 51 + THREE.MathUtils.clamp(Math.abs(playerController.speed) / 76, 0, 1) * 6;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, delta * 4.8);
          camera.updateProjectionMatrix();
        }

        const steerInput =
          (input.has('a') || input.has('arrowleft') ? 1 : 0) -
          (input.has('d') || input.has('arrowright') ? 1 : 0);
        cameraBank = THREE.MathUtils.lerp(cameraBank, steerInput * 0.036, delta * 5.0);
        cameraRecoil = Math.max(0, cameraRecoil - delta * 3.2);
        const targetDashPull = dashActive ? 12 : 0;
        dashPullBack = THREE.MathUtils.lerp(dashPullBack, targetDashPull, delta * 5.0);

        // Follow translation immediately, then damp the heading and mode offsets.
        camera.position.x += step.dx;
        camera.position.z += step.dz;
        controls.target.x += step.dx;
        controls.target.z += step.dz;
      } else {
        dashRequested = false;
        helm.current.clear();
        isFiringHeld = false;
        if (missionStateRef.current === 'briefing' && playerController) {
          // Hero 3/4 angle with gentle continuous drift, framing INS Kolkata on the open right half
          const orbitAngle = 0.62 + Math.sin(elapsed * 0.12) * 0.28;
          camera.position.set(
            playerController.x + Math.sin(orbitAngle) * 96,
            34 + Math.sin(elapsed * 0.32) * 2.5,
            playerController.z + Math.cos(orbitAngle) * 96
          );
          const rightX = Math.cos(orbitAngle);
          const rightZ = -Math.sin(orbitAngle);
          controls.target.set(
            playerController.x - rightX * 30,
            9,
            playerController.z - 6 - rightZ * 30
          );
          playerWake?.update(elapsed, 1.35);
        }
        if (playerController) {
          shipRingMesh.position.set(playerController.x, 0.94, playerController.z);
          sonarRingMesh.position.set(playerController.x, 0.88, playerController.z);
          playerWorldPos.copy(playerController.worldPos);
        }
      }

      const showTacticalRings = missionStateRef.current !== 'briefing';
      shipRingMesh.visible = showTacticalRings;
      sonarRingMesh.visible = showTacticalRings;

      // 2. Stage 2 Convoy Movement + Threats & Countermeasures
      const isStage2 = missionIdRef.current === 2;
      if (isActive && isStage2) {
        safeZoneMesh.visible = true;
        safeZoneMat.opacity = 0.38 + Math.sin(elapsed * 2.8) * 0.12;
        for (let idx = 0; idx < convoyTankers.length; idx++) {
          const ct = convoyTankers[idx];
          if (ct.target.destroyed) continue;
          ct.z -= 18 * delta;
          ct.target.worldPos.set(ct.laneX, 0, ct.z);
          ct.target.mesh.position.set(ct.laneX, 0.4 + Math.sin(elapsed * 1.4 + idx) * 0.25, ct.z);
          ct.wake.update(elapsed, 1.0);
        }
      }

      const activeTargets: TankerTarget[] = isStage2
        ? [...convoyTankers.map((c) => c.target), playerTarget]
        : [playerTarget];

      const threatAnchorZ = playerController ? playerController.z : 0;
      const playerYaw = playerController ? playerController.yaw : 0;
      const threatSummary = isActive
        ? threatDirector.update(
            delta,
            elapsed,
            threatAnchorZ,
            playerWorldPos,
            playerYaw,
            activeTargets,
            handleEntityDamage,
            handleImpactShake,
            (event) => {
              audio.playKillReport();
              callbacksRef.current.onKillFeed?.(event);
            },
            (text, tone) => {
              audio.playRadioBeep(tone);
              callbacksRef.current.onRadioAlert?.(text, tone);
            },
            (worldPos, text, color) => {
              worldPopups.push({ worldPos, text, color, age: 0 });
              hitMarkerWorldPos.copy(worldPos);
              hitMarkerTimer = 0.22;
            },
            (dx, dz, speedScale, bounceBack) => {
              if (!playerController) return;
              playerController.applySeparation(dx, dz, speedScale, bounceBack);
              const moveX = playerController.x - playerWorldPos.x;
              const moveZ = playerController.z - playerWorldPos.z;
              camera.position.x += moveX;
              camera.position.z += moveZ;
              controls.target.x += moveX;
              controls.target.z += moveZ;
              shipRingMesh.position.set(playerController.x, 0.94, playerController.z);
              sonarRingMesh.position.set(playerController.x, 0.88, playerController.z);
              playerWorldPos.copy(playerController.worldPos);
              playerTarget.worldPos.copy(playerController.worldPos);
            }
          )
        : null;
      if (threatSummary) {
        if (isStage2) {
          const living = convoyTankers.filter((c) => !c.target.destroyed);
          const convoyAlive = living.length;
          const convoyTotal = convoyTankers.length;
          const convoyHullPercent =
            convoyTotal > 0
              ? Math.round(
                  convoyTankers.reduce((sum, c) => sum + c.target.integrity, 0) / convoyTotal
                )
              : 0;
          const bestZ = living.reduce((minZ, c) => Math.min(minZ, c.z), -165);
          const escortProgress = Math.min(
            100,
            Math.max(0, Math.round(((-165 - bestZ) / (-165 - -1550)) * 100))
          );
          threatSummary.convoyAlive = convoyAlive;
          threatSummary.convoyTotal = convoyTotal;
          threatSummary.convoyHullPercent = convoyHullPercent;
          threatSummary.escortProgress = escortProgress;
          threatSummary.objectiveText = STORY.stage2.objectiveTitle(escortProgress);

          if (living.some((c) => c.z <= -1550) && !missionVictorySent) {
            missionVictorySent = true;
            audio.playMissionVictory();
            callbacksRef.current.onMissionComplete();
          }
        } else {
          if (threatSummary.missionStep !== missionStepRef.current) {
            missionStepRef.current = threatSummary.missionStep;
            audio.setBgmState(missionStateRef.current, threatSummary.missionStep);
          }
          if (threatSummary.missionComplete && !missionVictorySent) {
            missionVictorySent = true;
            audio.playMissionVictory();
            callbacksRef.current.onMissionComplete();
          }
        }
      }

      // Subtle twilight/boss-zone atmospheric contrast as player approaches Phase 3
      const bossBlend = THREE.MathUtils.smoothstep(-playerWorldPos.z, 1050, 1480);
      env.setBossZoneBlend(bossBlend);

      // Sonar PING cadence speeds up when mines are close
      if (threatSummary && threatSummary.minesRevealed > 0) {
        const pingInterval = THREE.MathUtils.clamp(
          threatSummary.nearestMineDistance / 90,
          0.65,
          2.6
        );
        sonarPingTimer += delta;
        if (sonarPingTimer >= pingInterval) {
          sonarPingTimer = 0;
          audio.playSonarPing(threatSummary.nearestMineDistance < 120);
        }
      }

      // 5. Ship-Relative Chase Camera & Mode Transitions [V]
      if (isActive && !isShiftHeld) {
        const isTransition = transitionRef.current.active;
        const posAlpha = 1 - Math.exp(-(isTransition ? 6.5 : 9) * delta);
        const lookAlpha = 1 - Math.exp(-(isTransition ? 7.5 : 9) * delta);

        if (cameraModeRef.current === 'tactical' || cameraModeRef.current === 'bridge') {
          const isBridge = cameraModeRef.current === 'bridge';
          tempVec
            .copy(isBridge ? bridgeLocalOffset : chaseLocalOffset)
            .applyAxisAngle(yAxis, playerYaw)
            .add(playerWorldPos);
          desiredCamPos.copy(tempVec);

          tempVec
            .copy(isBridge ? bridgeLocalLook : chaseLocalLook)
            .applyAxisAngle(yAxis, playerYaw)
            .add(playerWorldPos);
          desiredTarget.copy(tempVec);
        } else {
          desiredCamPos
            .copy(overviewOffset)
            .applyAxisAngle(yAxis, playerYaw)
            .add(playerWorldPos);
          desiredTarget
            .copy(overviewLook)
            .applyAxisAngle(yAxis, playerYaw)
            .add(playerWorldPos);
        }

        camera.position.lerp(desiredCamPos, posAlpha);
        controls.target.lerp(desiredTarget, lookAlpha);

        if (isTransition) {
          transitionRef.current.progress = Math.min(1, transitionRef.current.progress + delta * 1.6);
          if (transitionRef.current.progress >= 1) {
            transitionRef.current.active = false;
          }
        }
      }

      return { isActive, isStage2, activeTargets, threatSummary, lastSpeedKnots, lastHeadingDeg, lastTelegraph };
    };

    const animate = () => {
      if (disposed) return;
      animationFrameId = requestAnimationFrame(animate);

      // Keep each collision step short even when a frame stalls. Bound catch-up
      // after a tab switch, and submit just one WebGL frame and HUD update.
      const delta = Math.min(clock.getDelta(), 0.2);
      const steps = Math.max(1, Math.ceil(delta / 0.05));
      let frame = simulate(delta / steps);
      for (let i = 1; i < steps && !missionVictorySent && !playerTarget.destroyed; i++) {
        if (frame.isStage2 && convoyTankers.every(c => c.target.destroyed)) break;
        frame = simulate(delta / steps);
      }
      const { isActive, isStage2, activeTargets, threatSummary, lastSpeedKnots, lastHeadingDeg, lastTelegraph } = frame;
      controls.update();

      // Apply subtle banking, dash pull-back, and directional cannon recoil
      prevCamPos.copy(camera.position);
      if (isActive && (cameraModeRef.current === 'tactical' || cameraModeRef.current === 'bridge')) {
        backDir.copy(camera.position).sub(controls.target).normalize();
        camera.position.addScaledVector(backDir, dashPullBack + cameraRecoil * 3.5);
        camera.rotateZ(cameraBank);
      }

      // Subtle camera shake on nearby impacts
      if (shakeIntensity > 0.01) {
        const sx = (Math.random() - 0.5) * shakeIntensity;
        const sy = (Math.random() - 0.5) * shakeIntensity * 0.7;
        camera.position.x += sx;
        camera.position.y += sy;
        renderer.render(scene, camera);
        camera.position.x -= sx;
        camera.position.y -= sy;
        shakeIntensity = Math.max(0, shakeIntensity - delta * 3.8);
      } else {
        renderer.render(scene, camera);
      }
      camera.position.copy(prevCamPos);

      // 6. Render 60 FPS 2D Tactical Overlay (Target Brackets, Hit-Markers, Popups, Vignette)
      const overlay = overlayCanvasRef.current;
      if (overlay) {
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (overlay.width !== w || overlay.height !== h) {
          overlay.width = w;
          overlay.height = h;
        }
        const ctx = overlay.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);

          // Subtle cinematic edge vignette (pulses red on hull damage)
          const baseVignette = ctx.createRadialGradient(w / 2, h / 2, w * 0.34, w / 2, h / 2, w * 0.74);
          baseVignette.addColorStop(0, 'rgba(4, 8, 15, 0)');
          baseVignette.addColorStop(1, 'rgba(4, 8, 15, 0.38)');
          ctx.fillStyle = baseVignette;
          ctx.fillRect(0, 0, w, h);

          if (damageVignette > 0.01) {
            damageVignette = Math.max(0, damageVignette - delta * 1.4);
            const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.72);
            grad.addColorStop(0, 'rgba(220, 38, 38, 0)');
            grad.addColorStop(1, `rgba(220, 38, 38, ${(damageVignette * 0.45).toFixed(2)})`);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, w, h);
          }

          if (isActive) {
            // Projected Enemy Target Brackets, Attack Vector Lines & Off-Screen Edge Chevrons
            const targets = threatDirector.getOverlayTargets(playerWorldPos, activeTargets);
            ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            // Identify ONLY the single nearest active primary objective target
            let nearestObjectiveTarget: (typeof targets)[number] | null = null;
            for (const t of targets) {
              if (t.isPrimaryObjective && (!nearestObjectiveTarget || t.dist < nearestObjectiveTarget.dist)) {
                nearestObjectiveTarget = t;
              }
            }

            const drawPillLabel = (
              label: string,
              lx: number,
              ly: number,
              textColor: string,
              borderColor = 'rgba(148, 163, 184, 0.25)'
            ) => {
              const padX = 5;
              const pillH = 14;
              const tw = ctx.measureText(label).width;
              const pw = tw + padX * 2;
              const rx = lx - pw / 2;
              const ry = ly - pillH / 2;
              ctx.save();
              ctx.fillStyle = 'rgba(7, 11, 18, 0.76)';
              ctx.strokeStyle = borderColor;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.roundRect(rx, ry, pw, pillH, 2);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = textColor;
              ctx.fillText(label, lx, ly + 0.5);
              ctx.restore();
            };

            for (const tgt of targets) {
              projVec.copy(tgt.worldPos).project(camera);
              const behindCam = projVec.z > 1;
              let sx = (projVec.x * 0.5 + 0.5) * w;
              let sy = (-projVec.y * 0.5 + 0.5) * h;
              if (behindCam) {
                sx = w - sx;
                sy = h - sy;
              }

              sx = Math.round(sx);
              sy = Math.round(sy);
              const isNearestObjective = tgt === nearestObjectiveTarget;
              const offScreen = behindCam || sx < 24 || sx > w - 24 || sy < 24 || sy > h - 24;
              if (offScreen) {
                const cx = Math.min(w - 56, Math.max(56, sx));
                const cy = Math.min(h - 68, Math.max(68, sy));
                if (isNearestObjective) {
                  const ang = Math.atan2(sy - h / 2, sx - w / 2);
                  ctx.save();
                  ctx.translate(cx, cy);
                  ctx.rotate(ang);
                  ctx.fillStyle = '#F59E0B';
                  ctx.beginPath();
                  ctx.moveTo(9, 0);
                  ctx.lineTo(-5, -5);
                  ctx.lineTo(-2, 0);
                  ctx.lineTo(-5, 5);
                  ctx.closePath();
                  ctx.fill();
                  ctx.restore();
                  drawPillLabel(`${tgt.label} · ${tgt.dist}m`, cx, cy - 15, '#E6EDF3', 'rgba(245, 158, 11, 0.55)');
                }
                continue;
              }

              // Single crisp floating diamond marker on the single nearest objective target
              if (isNearestObjective) {
                const bob = Math.sin(elapsed * 4.5) * 3;
                const dy = sy - 30 + bob;
                ctx.save();
                ctx.strokeStyle = '#F59E0B';
                ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.moveTo(sx, dy - 6);
                ctx.lineTo(sx + 6, dy);
                ctx.lineTo(sx, dy + 6);
                ctx.lineTo(sx - 6, dy);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();
              }

              const isBoss = tgt.label.startsWith('FLAGSHIP');
              const r = isBoss ? 15 : 9;
              ctx.strokeStyle = isBoss ? 'rgba(239, 68, 68, 0.88)' : 'rgba(239, 68, 68, 0.65)';
              ctx.lineWidth = isBoss ? 1.8 : 1.2;

              ctx.beginPath();
              ctx.moveTo(sx, sy - r);
              ctx.lineTo(sx + r, sy);
              ctx.lineTo(sx, sy + r);
              ctx.lineTo(sx - r, sy);
              ctx.closePath();
              ctx.stroke();

              if (w >= 900 || isNearestObjective || tgt.dist < 240) drawPillLabel(
                `${tgt.label} · ${tgt.dist}m`,
                sx,
                sy - r - 10,
                '#E6EDF3',
                isBoss ? 'rgba(239, 68, 68, 0.5)' : 'rgba(148, 163, 184, 0.25)'
              );

              if (aimLocked && aimPoint && tgt.worldPos.distanceTo(aimPoint) < 42) {
                const pulse = 2.5 + Math.sin(elapsed * 12) * 2;
                const br = r + 6 + pulse;
                const len = 6;
                ctx.save();
                ctx.strokeStyle = '#F59E0B';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(sx - br, sy - br + len);
                ctx.lineTo(sx - br, sy - br);
                ctx.lineTo(sx - br + len, sy - br);
                ctx.moveTo(sx + br - len, sy - br);
                ctx.lineTo(sx + br, sy - br);
                ctx.lineTo(sx + br, sy - br + len);
                ctx.moveTo(sx - br, sy + br - len);
                ctx.lineTo(sx - br, sy + br);
                ctx.lineTo(sx - br + len, sy + br);
                ctx.moveTo(sx + br - len, sy + br);
                ctx.lineTo(sx + br, sy + br);
                ctx.lineTo(sx + br, sy + br - len);
                ctx.stroke();
                ctx.restore();
                drawPillLabel('[F] BRAHMOS', sx, sy + r + 16, '#F59E0B', 'rgba(245, 158, 11, 0.55)');
              }

              if (tgt.hpFrac !== undefined) {
                const bw = 44;
                ctx.fillStyle = 'rgba(0,0,0,0.6)';
                ctx.fillRect(sx - bw / 2, sy + r + 4, bw, 4);
                ctx.fillStyle = tgt.label.includes('[SHIELD]') ? '#38bdf8' : '#f43f5e';
                ctx.fillRect(sx - bw / 2, sy + r + 4, bw * tgt.hpFrac, 4);
              }
            }

            // Stage 2: Subtle tanker labels so player can track convoy ships
            if (isStage2) {
              for (const ct of convoyTankers) {
                if (ct.target.destroyed) continue;
                projVec.set(ct.laneX, 14, ct.z).project(camera);
                if (projVec.z <= 1) {
                  const tx = (projVec.x * 0.5 + 0.5) * w;
                  const ty = (-projVec.y * 0.5 + 0.5) * h;
                  drawPillLabel(
                    `${ct.name} · ${ct.target.integrity}%`,
                    tx,
                    ty - 14,
                    '#38BDF8',
                    'rgba(56, 189, 248, 0.4)'
                  );
                }
              }
            }

            // Crisp Hit-Marker X flash
            if (hitMarkerTimer > 0) {
              hitMarkerTimer -= delta;
              projVec.copy(hitMarkerWorldPos).project(camera);
              if (projVec.z <= 1) {
                const hx = (projVec.x * 0.5 + 0.5) * w;
                const hy = (-projVec.y * 0.5 + 0.5) * h;
                ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(1, hitMarkerTimer * 5)})`;
                ctx.lineWidth = 2.2;
                ctx.beginPath();
                ctx.moveTo(hx - 10, hy - 10);
                ctx.lineTo(hx - 4, hy - 4);
                ctx.moveTo(hx + 10, hy - 10);
                ctx.lineTo(hx + 4, hy - 4);
                ctx.moveTo(hx - 10, hy + 10);
                ctx.lineTo(hx - 4, hy + 4);
                ctx.moveTo(hx + 10, hy + 10);
                ctx.lineTo(hx + 4, hy + 4);
                ctx.stroke();
              }
            }

            // Floating Score & Kill Popups
            ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
            for (let i = worldPopups.length - 1; i >= 0; i--) {
              const pop = worldPopups[i];
              pop.age += delta;
              if (pop.age >= 1.15) {
                worldPopups.splice(i, 1);
                continue;
              }
              projVec.copy(pop.worldPos).project(camera);
              if (projVec.z > 1) continue;
              const px = (projVec.x * 0.5 + 0.5) * w;
              const py = (-projVec.y * 0.5 + 0.5) * h - pop.age * 38;
              ctx.globalAlpha = Math.max(0, 1 - pop.age / 1.15);
              ctx.fillStyle = pop.color;
              ctx.fillText(pop.text, px, py);
              ctx.globalAlpha = 1;
            }
          }
        }
      }

      // 7. Throttled HUD Telemetry Sync (~10 Hz)
      hudSyncTimer += delta;
      if (threatSummary && (hudSyncTimer >= 0.1 || missionVictorySent || playerTarget.destroyed)) {
        hudSyncTimer = 0;
        callbacksRef.current.onTelemetryUpdate({
          speedKnots: lastSpeedKnots,
          headingDeg: lastHeadingDeg,
          telegraph: lastTelegraph,
          hullIntegrity: playerController?.hullIntegrity ?? 100,
          dashCooldown: playerController?.dashCooldown ?? 0,
          dashMaxCooldown: playerController?.dashMaxCooldown ?? 3.2,
          isDashing: (playerController?.dashTimer ?? 0) > 0,
        });
        callbacksRef.current.onThreatUpdate(threatSummary);
      }
    };

    animate();

    const handleResize = () => {
      if (!container) return;
      const width = container.clientWidth;
      const height = container.clientHeight;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };

    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('pointerdown', unlockAudio);
      renderer.domElement.removeEventListener('pointermove', onCanvasPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
      renderer.domElement.removeEventListener('contextmenu', onCanvasContextMenu);
      window.removeEventListener('pointerup', onCanvasPointerUp);
      window.removeEventListener('pointercancel', onCanvasPointerUp);
      window.removeEventListener('keydown', onKeyShiftSync);
      window.removeEventListener('keyup', onKeyShiftSync);
      controls.dispose();
      for (const ct of convoyTankers) {
        ct.wake.dispose();
        scene.remove(ct.target.mesh);
      }
      gateGeo.dispose();
      gateMat.dispose();
      safeZoneGeo.dispose();
      safeZoneMat.dispose();
      playerWake?.dispose();
      sonarGeo.dispose();
      sonarMat.dispose();
      shipRingGeo.dispose();
      shipRingMat.dispose();
      aimReticleGeo.dispose();
      aimReticleMat.dispose();
      leadReticleGeo.dispose();
      leadReticleMat.dispose();
      sprayGeo.dispose();
      sprayMat.dispose();
      muzzleFlashGeo.dispose();
      muzzleFlashMat.dispose();
      courseLineGeo.dispose();
      courseLineMat.dispose();
      threatDirector.dispose();
      env.dispose();
      renderer.dispose();
      audio.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full cursor-crosshair" />
      <canvas
        ref={overlayCanvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full z-[5]"
      />
    </div>
  );
};
