import * as THREE from 'three';

export interface CoastlineHandle {
  group: THREE.Group;
  update: (delta: number, elapsed: number) => void;
  dispose: () => void;
}

function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function seededRand(seed: number): number {
  const n = Math.sin(seed * 91.3458) * 47453.5453;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number, octaves = 5): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let i = 0; i < octaves; i++) {
    value += amplitude * valueNoise2D(x * frequency, z * frequency);
    frequency *= 2.04;
    amplitude *= 0.5;
  }
  return value;
}

function ridgeNoise2D(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise2D(x * frequency, z * frequency) * 2 - 1);
    value += amplitude * n * n;
    frequency *= 2.1;
    amplitude *= 0.5;
  }
  return value;
}

/** Shared channel curve matching water.ts shoreline gradient. */
export function getChannelCenter(z: number): number {
  return Math.sin(z * 0.0011) * 75 + Math.cos(z * 0.0023) * 30;
}

function sampleTerrainHeight(x: number, z: number): number {
  const seaFlare = THREE.MathUtils.smoothstep(-z, 1350, 2600) * 320;
  const channelHalfWidth = 310 + seaFlare;
  const channelCenter = getChannelCenter(z);
  const distFromCenter = Math.abs(x - channelCenter);

  if (distFromCenter <= channelHalfWidth) {
    return -18 + (distFromCenter / channelHalfWidth) * 14;
  }

  const bankDist = distFromCenter - channelHalfWidth;
  const beachRamp = THREE.MathUtils.smoothstep(bankDist, 0, 140);
  const inlandRamp = THREE.MathUtils.smoothstep(bankDist, 70, 900);
  const openSeaTaper = 1 - THREE.MathUtils.smoothstep(-z, 2000, 2750);

  const macro = fbm2D(x * 0.002 + 12.4, z * 0.002 - 7.1, 5);
  const ridges = ridgeNoise2D(x * 0.0052 - 3.2, z * 0.0052 + 9.8, 5);
  const detail = fbm2D(x * 0.015 + 4.2, z * 0.015 - 2.9, 3);
  const strata = Math.sin((macro * 90 + ridges * 45) * 0.24) * 3.8;

  const rawElevation = (macro * 125 + ridges * 165 + detail * 22 + strata) * (0.28 + 0.72 * inlandRamp);
  return -4 + beachRamp * (rawElevation + 12) * openSeaTaper;
}

/**
 * Builds sculpted coastal cliffs, wet/dry sand shorelines, instanced rock/scrub props,
 * distant headlands, and coastal radar/lighthouse landmarks.
 */
export function createCoastline(): CoastlineHandle {
  const group = new THREE.Group();
  group.name = 'CoastlineGroup';

  const disposables: { dispose: () => void }[] = [];

  // 1. Sculpted Coastal Terrain with Wet Sand -> Dry Sand -> Rugged Mountain Peaks
  const terrainGeo = new THREE.PlaneGeometry(3800, 5600, 190, 230);
  terrainGeo.rotateX(-Math.PI / 2);

  const pos = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const wetSandColor = new THREE.Color('#5e4832');
  const drySandColor = new THREE.Color('#d4b484');
  const ochreRockColor = new THREE.Color('#8c5f3d');
  const darkBasaltColor = new THREE.Color('#3b322e');
  const peakHighlightColor = new THREE.Color('#6b5c52');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const height = sampleTerrainHeight(x, z);
    pos.setY(i, height);

    const rockNoise = fbm2D(x * 0.016, z * 0.016, 3);
    if (height < 2.2) {
      // Wet darker sand near waterline
      const wetT = THREE.MathUtils.clamp((height + 3) / 5.2, 0, 1);
      tmpColor.copy(wetSandColor).lerp(drySandColor, wetT * 0.35);
    } else if (height < 14) {
      // Warm dry coastal sand transitioning to sandstone
      const sandT = THREE.MathUtils.clamp((height - 2.2) / 11.8, 0, 1);
      tmpColor.copy(drySandColor).lerp(ochreRockColor, sandT * 0.65 + rockNoise * 0.2);
    } else if (height < 68) {
      const rockT = THREE.MathUtils.clamp((height - 14) / 54, 0, 1);
      tmpColor.copy(ochreRockColor).lerp(darkBasaltColor, rockT * 0.62 + rockNoise * 0.22);
    } else {
      const peakT = THREE.MathUtils.clamp((height - 68) / 110, 0, 1);
      tmpColor.copy(darkBasaltColor).lerp(peakHighlightColor, peakT * 0.65 + rockNoise * 0.2);
    }

    const strataBand = Math.sin(height * 0.44 + rockNoise * 3.8) * 0.055;
    colors[i * 3] = THREE.MathUtils.clamp(tmpColor.r + strataBand, 0, 1);
    colors[i * 3 + 1] = THREE.MathUtils.clamp(tmpColor.g + strataBand * 0.85, 0, 1);
    colors[i * 3 + 2] = THREE.MathUtils.clamp(tmpColor.b + strataBand * 0.7, 0, 1);
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.04,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = true;
  group.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat);

  // Match PlaneGeometry's actual triangle diagonal, including steep bank edges.
  function ground(x: number, z: number) {
    const { width, height, widthSegments: cols, heightSegments: rows } = terrainGeo.parameters;
    const u = THREE.MathUtils.clamp((x / width + 0.5) * cols, 0, cols);
    const v = THREE.MathUtils.clamp((z / height + 0.5) * rows, 0, rows);
    const i = Math.min(Math.floor(u), cols - 1), j = Math.min(Math.floor(v), rows - 1);
    const a = j * (cols + 1) + i, b = a + cols + 1;
    const dx = u - i, dz = v - j;
    return dx + dz <= 1
      ? pos.getY(a) * (1 - dx - dz) + pos.getY(a + 1) * dx + pos.getY(b) * dz
      : pos.getY(b + 1) * (dx + dz - 1) + pos.getY(a + 1) * (1 - dz) + pos.getY(b) * (1 - dx);
  }

  // 2. Instanced Dark Shoreline Rocks Clustered Near Cliff Edges & Waterlines (1 draw call)
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x3b322e,
    roughness: 0.92,
    metalness: 0.05,
    flatShading: true,
  });
  const CLUSTER_COUNT = 26;
  const ROCKS_PER_CLUSTER = 7;
  const ROCK_COUNT = CLUSTER_COUNT * ROCKS_PER_CLUSTER;
  const rockInstances = new THREE.InstancedMesh(rockGeo, rockMat, ROCK_COUNT);
  rockInstances.castShadow = false;
  rockInstances.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let c = 0; c < CLUSTER_COUNT; c++) {
    const side = c % 2 === 0 ? -1 : 1;
    const clusterZ = -2220 + seededRand(c * 4.3 + 1.7) * 3100;
    const center = getChannelCenter(clusterZ);
    const clusterBankOffset = 302 + seededRand(c * 9.1 + 3.2) * 55;

    for (let r = 0; r < ROCKS_PER_CLUSTER; r++) {
      const idx = c * ROCKS_PER_CLUSTER + r;
      const z = clusterZ + (seededRand(idx * 3.1 + 1) - 0.5) * 64;
      const bankOffset = clusterBankOffset + (seededRand(idx * 7.3 + 2) - 0.35) * 32;
      const x = center + side * bankOffset;
      const y = ground(x, z);

      const isAnchor = r === 0;
      const baseScale = isAnchor ? 11 + seededRand(idx * 5.7) * 9 : 2.5 + seededRand(idx * 5.7) * 8.5;
      const sx = baseScale * (0.85 + seededRand(idx * 2.3) * 0.55);
      const sy = baseScale * (0.55 + seededRand(idx * 2.9) * 0.65);
      const sz = baseScale * (0.85 + seededRand(idx * 8.1) * 0.55);

      dummy.position.set(x, y - sy * 0.14, z);
      dummy.rotation.set(
        seededRand(idx * 1.3) * 0.5,
        seededRand(idx * 4.7) * Math.PI * 2,
        seededRand(idx * 6.1) * 0.5
      );
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rockInstances.setMatrixAt(idx, dummy.matrix);
    }
  }
  rockInstances.instanceMatrix.needsUpdate = true;
  group.add(rockInstances);
  disposables.push(rockGeo, rockMat);

  // 3. Instanced Sparse Coastal Scrub / Bushes (1 draw call)
  const scrubGeo = new THREE.IcosahedronGeometry(1, 0);
  const scrubMat = new THREE.MeshStandardMaterial({
    color: 0x4b5e36,
    roughness: 0.95,
    flatShading: true,
  });
  const SCRUB_COUNT = 120;
  const scrubInstances = new THREE.InstancedMesh(scrubGeo, scrubMat, SCRUB_COUNT);

  for (let i = 0; i < SCRUB_COUNT; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -2100 + seededRand(i * 11.7 + 9) * 2900;
    const center = getChannelCenter(z);
    const bankOffset = 365 + seededRand(i * 13.3 + 4) * 220;
    const x = center + side * bankOffset;
    const y = ground(x, z);

    const s = 2.5 + seededRand(i * 3.9) * 4.5;
    dummy.position.set(x, y + s * 0.12, z);
    dummy.rotation.set(0, seededRand(i * 2.1) * Math.PI * 2, 0);
    dummy.scale.set(s * 1.25, s * 0.85, s * 1.25);
    dummy.updateMatrix();
    scrubInstances.setMatrixAt(i, dummy.matrix);
  }
  scrubInstances.instanceMatrix.needsUpdate = true;
  group.add(scrubInstances);
  disposables.push(scrubGeo, scrubMat);

  // 4. Sculpted Distant Mountain Islands on the Far Horizon (1 draw call)
  const islandGeo = new THREE.ConeGeometry(1, 1, 12, 4);
  const islandPos = islandGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < islandPos.count; i++) {
    const vx = islandPos.getX(i);
    const vy = islandPos.getY(i);
    const vz = islandPos.getZ(i);
    const ridge = ridgeNoise2D(vx * 1.9 + 3.1, vz * 1.9 - 2.4, 3);
    const heightFrac = THREE.MathUtils.clamp(vy + 0.5, 0, 1);
    const xzScale = 0.85 + ridge * 0.38;
    const yOffset = vy + ridge * 0.22 * heightFrac;
    islandPos.setXYZ(i, vx * xzScale, yOffset, vz * xzScale);
  }
  islandGeo.computeVertexNormals();

  const islandMat = new THREE.MeshStandardMaterial({
    color: 0x47454a,
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  });
  const ISLAND_SPECS = [
    { x: -1250, z: -3400, rx: 460, ry: 210, rz: 360 },
    { x: 1180, z: -3600, rx: 520, ry: 240, rz: 400 },
    { x: -220, z: -4150, rx: 620, ry: 185, rz: 350 },
    { x: 1650, z: -2600, rx: 380, ry: 190, rz: 320 },
    { x: -1680, z: -2500, rx: 410, ry: 175, rz: 310 },
  ];
  const islandInstances = new THREE.InstancedMesh(islandGeo, islandMat, ISLAND_SPECS.length);
  ISLAND_SPECS.forEach((sp, idx) => {
    dummy.position.set(sp.x, sp.ry * 0.32 - 6, sp.z);
    dummy.rotation.set(0, idx * 1.1, 0);
    dummy.scale.set(sp.rx, sp.ry, sp.rz);
    dummy.updateMatrix();
    islandInstances.setMatrixAt(idx, dummy.matrix);
  });
  islandInstances.instanceMatrix.needsUpdate = true;
  group.add(islandInstances);
  disposables.push(islandGeo, islandMat);

  // 5. Coastal Landmarks: Radar Outposts + Distant Lighthouse
  const radarDishes: THREE.Mesh[] = [];
  const baseGeo = new THREE.BoxGeometry(26, 12, 26);
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x3f3a36, roughness: 0.85 });
  const dishGeo = new THREE.BoxGeometry(16, 4, 2.5);
  const dishMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.35 });
  const beaconGeo = new THREE.SphereGeometry(2.2, 8, 8);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });

  for (const [ox, oz] of [[-440, -620], [450, -1350]]) {
    const oy = ground(ox, oz) + 4;
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set(ox, oy, oz);
    const dish = new THREE.Mesh(dishGeo, dishMat);
    dish.position.set(ox, oy + 10, oz);
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(ox + 10, oy + 9, oz + 10);
    group.add(base, dish, beacon);
    radarDishes.push(dish);
  }
  disposables.push(baseGeo, baseMat, dishGeo, dishMat, beaconGeo, beaconMat);

  // Lighthouse on Northern Headland
  const lhTowerGeo = new THREE.CylinderGeometry(3.2, 5.2, 34, 10);
  const lhTowerMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 });
  const lhLampGeo = new THREE.SphereGeometry(3.4, 10, 10);
  const lhLampMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const lhX = 565;
  const lhZ = -2050;
  const lhY = ground(lhX, lhZ);

  const lhTower = new THREE.Mesh(lhTowerGeo, lhTowerMat);
  lhTower.position.set(lhX, lhY + 15, lhZ);
  const lhLamp = new THREE.Mesh(lhLampGeo, lhLampMat);
  lhLamp.position.set(lhX, lhY + 34, lhZ);
  group.add(lhTower, lhLamp);
  disposables.push(lhTowerGeo, lhTowerMat, lhLampGeo, lhLampMat);

  // 6. Far-End Mother-Craft Blockade Zone (Flanking Sea Stacks, Landmark, Marker Buoys & Silhouettes)
  const blockadeZone = createBlockadeEndingZone(disposables, rockGeo, rockMat);
  group.add(blockadeZone.group);

  return {
    group,
    update: (delta: number, elapsed: number) => {
      for (const d of radarDishes) {
        d.rotation.y += delta * 1.4;
      }
      const pulse = 0.65 + Math.sin(elapsed * 2.8) * 0.35;
      lhLamp.scale.setScalar(0.85 + pulse * 0.3);
      blockadeZone.update(elapsed);
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}

/**
 * Builds the far-end blockade arena framing around z = -1520..-2280:
 * - Flanking rocky headlands / sea stacks (reusing rockGeo/rockMat via InstancedMesh)
 * - Coastal watchtower with blinking red aviation beacon
 * - Anchored blockade marker buoys, pulsing perimeter arc, and distant rig/cargo silhouettes
 */
function createBlockadeEndingZone(
  disposables: { dispose: () => void }[],
  rockGeo: THREE.BufferGeometry,
  rockMat: THREE.Material
): { group: THREE.Group; update: (elapsed: number) => void } {
  const zoneGroup = new THREE.Group();
  zoneGroup.name = 'BlockadeEndingZone';
  const dummy = new THREE.Object3D();

  // A. Flanking Sea Stacks / Headlands outside the playable strafing lane
  const STACK_SPECS = [
    { x: -385, z: -1610, sx: 68, sy: 46, sz: 62 },
    { x: 405, z: -1560, sx: 76, sy: 54, sz: 68 },
    { x: 355, z: -1810, sx: 58, sy: 38, sz: 54 },
    { x: -435, z: -1830, sx: 52, sy: 32, sz: 48 },
  ];
  const stackInstances = new THREE.InstancedMesh(rockGeo, rockMat, STACK_SPECS.length);
  STACK_SPECS.forEach((st, idx) => {
    dummy.position.set(st.x, st.sy * 0.35 - 4, st.z);
    dummy.rotation.set(0.08 * idx, idx * 1.4, 0.05);
    dummy.scale.set(st.sx, st.sy, st.sz);
    dummy.updateMatrix();
    stackInstances.setMatrixAt(idx, dummy.matrix);
  });
  stackInstances.instanceMatrix.needsUpdate = true;
  stackInstances.receiveShadow = true;
  zoneGroup.add(stackInstances);

  // B. Coastal Watchtower + Blinking Red Aviation Beacon on West Sea Stack
  const towerGeo = new THREE.CylinderGeometry(2.8, 5.5, 36, 8);
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x2f3540, roughness: 0.8 });
  const tower = new THREE.Mesh(towerGeo, towerMat);
  tower.position.set(-385, 42, -1610);
  zoneGroup.add(tower);

  const avBeaconGeo = new THREE.SphereGeometry(2.8, 10, 10);
  const avBeaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const avBeacon = new THREE.Mesh(avBeaconGeo, avBeaconMat);
  avBeacon.position.set(-385, 62, -1610);
  zoneGroup.add(avBeacon);

  const avBeaconLight = new THREE.PointLight(0xff3b2f, 45, 220, 1.5);
  avBeaconLight.position.set(-385, 62, -1610);
  zoneGroup.add(avBeaconLight);
  disposables.push(towerGeo, towerMat, avBeaconGeo, avBeaconMat);

  // C. Floating Blockade Marker Buoys & Amber/Red Warning Lights along back edge (z ~ -1705..-1762)
  const BUOY_SPECS = [
    { x: -245, z: -1705 },
    { x: -165, z: -1735 },
    { x: -82, z: -1755 },
    { x: 0, z: -1762 },
    { x: 82, z: -1755 },
    { x: 165, z: -1735 },
    { x: 245, z: -1705 },
  ];
  const buoyHullGeo = new THREE.CylinderGeometry(2.2, 3.0, 5.0, 8);
  const buoyHullMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.35 });
  const buoyLightGeo = new THREE.SphereGeometry(1.15, 8, 8);
  const buoyLightMat = new THREE.MeshBasicMaterial({ color: 0xff6b2b });

  const buoyHulls = new THREE.InstancedMesh(buoyHullGeo, buoyHullMat, BUOY_SPECS.length);
  const buoyLights = new THREE.InstancedMesh(buoyLightGeo, buoyLightMat, BUOY_SPECS.length);

  BUOY_SPECS.forEach((bp, idx) => {
    dummy.position.set(bp.x, 1.8, bp.z);
    dummy.rotation.set(0, idx * 0.6, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    buoyHulls.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(bp.x, 5.2, bp.z);
    dummy.updateMatrix();
    buoyLights.setMatrixAt(idx, dummy.matrix);
  });
  buoyHulls.instanceMatrix.needsUpdate = true;
  buoyLights.instanceMatrix.needsUpdate = true;
  zoneGroup.add(buoyHulls, buoyLights);

  // Subtle amber/red beacon glow reflecting on water near the Mother-Craft
  const arenaGlowLight = new THREE.PointLight(0xff6b2b, 55, 360, 1.4);
  arenaGlowLight.position.set(0, 18, -1620);
  zoneGroup.add(arenaGlowLight);

  // Soft pulsing blockade perimeter arc behind the arena
  const boundaryGeo = new THREE.RingGeometry(245, 251, 48, 1, Math.PI * 0.14, Math.PI * 0.72);
  const boundaryMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const boundaryArc = new THREE.Mesh(boundaryGeo, boundaryMat);
  boundaryArc.rotation.x = -Math.PI / 2;
  boundaryArc.position.set(0, 0.94, -1515);
  zoneGroup.add(boundaryArc);
  disposables.push(buoyHullGeo, buoyHullMat, buoyLightGeo, buoyLightMat, boundaryGeo, boundaryMat);

  // D. Distant Moored Oil-Rig & Cargo Silhouettes on the Outer Flanks
  const rigMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.4 });
  const rigDeckGeo = new THREE.BoxGeometry(44, 6, 36);
  const rigLegGeo = new THREE.CylinderGeometry(2.2, 2.6, 26, 6);
  const rigMastGeo = new THREE.ConeGeometry(4.5, 28, 4);
  const rigBeaconMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

  for (const [rx, rz] of [
    [-390, -2120],
    [430, -2280],
  ]) {
    const rig = new THREE.Group();
    const deck = new THREE.Mesh(rigDeckGeo, rigMat);
    deck.position.y = 14;
    const mast = new THREE.Mesh(rigMastGeo, rigMat);
    mast.position.set(0, 31, 0);
    const tip = new THREE.Mesh(buoyLightGeo, rigBeaconMat);
    tip.position.set(0, 46, 0);
    rig.add(deck, mast, tip);

    for (const [lx, lz] of [
      [-16, -12],
      [16, -12],
      [-16, 12],
      [16, 12],
    ]) {
      const leg = new THREE.Mesh(rigLegGeo, rigMat);
      leg.position.set(lx, 5, lz);
      rig.add(leg);
    }
    rig.position.set(rx, 0, rz);
    zoneGroup.add(rig);
  }
  disposables.push(rigMat, rigDeckGeo, rigLegGeo, rigMastGeo, rigBeaconMat);

  return {
    group: zoneGroup,
    update: (elapsed: number) => {
      const blink = Math.sin(elapsed * 4.2) > 0.15;
      avBeacon.visible = blink;
      avBeaconLight.intensity = blink ? 48 : 8;
      boundaryMat.opacity = 0.16 + Math.sin(elapsed * 2.6) * 0.08;
      buoyLightMat.color.setHex(Math.sin(elapsed * 3.0) > 0 ? 0xff6b2b : 0xfbbf24);
    },
  };
}
