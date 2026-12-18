import * as THREE from 'three';
import { createCoastalWater } from './water';
import { createCoastline } from './coastline';
import type { TimeOfDayMode } from '../types/fleet';

export interface EnvironmentRig {
  water: { material: THREE.ShaderMaterial };
  sunDirection: THREE.Vector3;
  setTimeOfDay: (mode: TimeOfDayMode) => void;
  setBossZoneBlend: (blend: number) => void;
  updateAtmosphere: (delta: number, elapsed: number) => void;
  dispose: () => void;
}

interface LightingPreset {
  elevationDeg: number;
  azimuthDeg: number;
  skyTop: number;
  skyHorizon: number;
  sunGlow: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  envIntensity: number;
  waterDeep: number;
  waterMid: number;
  waterShallow: number;
  waterSun: number;
  waterSpecular: number;
  exposure: number;
}

const LIGHTING_PRESETS: Record<TimeOfDayMode, LightingPreset> = {
  daylight: {
    elevationDeg: 38,
    azimuthDeg: 195,
    skyTop: 0x1d6fd6,
    skyHorizon: 0xa6ddf5,
    sunGlow: 0xfff5d6,
    fogColor: 0x9bd4ee,
    fogDensity: 0.00024,
    sunColor: 0xfff4e0,
    sunIntensity: 3.1,
    hemiSky: 0x93d5ff,
    hemiGround: 0x0e566e,
    hemiIntensity: 1.05,
    envIntensity: 0.95,
    waterDeep: 0x062d59,
    waterMid: 0x0a718a,
    waterShallow: 0x1b8f9c,
    waterSun: 0xfff3d1,
    waterSpecular: 1.05,
    exposure: 1.05,
  },
  sunset: {
    elevationDeg: 8.5,
    azimuthDeg: 212,
    skyTop: 0x2b2d5c,
    skyHorizon: 0xf4975c,
    sunGlow: 0xffd27a,
    fogColor: 0xd18a6c,
    fogDensity: 0.00027,
    sunColor: 0xffb86b,
    sunIntensity: 2.75,
    hemiSky: 0xf7b281,
    hemiGround: 0x0e2c3e,
    hemiIntensity: 0.88,
    envIntensity: 0.82,
    waterDeep: 0x051c33,
    waterMid: 0x0a4b5c,
    waterShallow: 0x16646b,
    waterSun: 0xffb85c,
    waterSpecular: 1.25,
    exposure: 1.02,
  },
};

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = vec4(position + cameraPosition, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.07 + vec2(13.1, -7.4);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);

    // Rayleigh zenith-to-horizon gradient + atmospheric horizon haze
    vec3 sky = mix(uHorizonColor, uTopColor, pow(h, 0.48));
    float horizonHaze = pow(1.0 - h, 5.5);
    sky = mix(sky, uHorizonColor * 1.08, horizonHaze * 0.45);

    // Mie forward scattering halo + crisp sun disc
    vec3 sunDirN = normalize(uSunDir);
    float sunDot = max(dot(dir, sunDirN), 0.0);
    sky += uSunColor * pow(sunDot, 5.0) * 0.24;
    sky += uSunColor * pow(sunDot, 42.0) * 0.42;
    float disc = smoothstep(0.99935, 0.99985, sunDot);
    sky += uSunColor * disc * 1.8;

    // High-altitude drifting cirrus cloud wisps (safe denominator: dir.y > 0.04)
    if (dir.y > 0.04) {
      vec2 skyUv = dir.xz / (max(dir.y, 0.04) + 0.18);
      vec2 drift = vec2(uTime * 0.008, -uTime * 0.003);
      float c1 = fbm(skyUv * 0.85 + drift);
      float c2 = fbm(skyUv * 1.9 - drift * 1.4);
      float cirrus = smoothstep(0.46, 0.82, c1 * 0.65 + c2 * 0.35);
      float altFade = smoothstep(0.025, 0.24, dir.y) * (1.0 - smoothstep(0.68, 0.98, dir.y) * 0.35);
      vec3 cirrusColor = mix(uHorizonColor * 1.15, uSunColor * 1.05, pow(sunDot, 3.0) * 0.65);
      sky = mix(sky, cirrusColor, cirrus * altFade * 0.44);
    }

    // Low drifting banks with a shaded base and a feathered sunlit crest.
    float band = smoothstep(0.01, 0.085, h) * (1.0 - smoothstep(0.12, 0.32, h));
    if (band > 0.0) {
      vec2 uv = dir.xz * 6.0 / (0.6 + h) + vec2(uTime * 0.014, 0.0);
      float density = fbm(uv) * 0.76 + fbm(uv * 2.8 - uTime * 0.008) * 0.24;
      vec3 cloud = mix(uHorizonColor * 0.78, uSunColor, smoothstep(0.04, 0.19, h));
      sky = mix(sky, cloud, band * smoothstep(0.39, 0.69, density) * 0.72);
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

/**
 * Creates the full coastal Strait of Hormuz environment:
 * - Gradient sky dome + matching exponential fog
 * - Layered procedural clouds
 * - Layered coastal water shader
 * - Sculpted coastline terrain + instanced rocks/scrub/headlands
 * - 2 sector lighting presets (daylight, sunset)
 */
export function createEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer): EnvironmentRig {
  const sunDirection = new THREE.Vector3(0.4, 0.5, -0.7).normalize();

  // 1. Atmospheric Sky Dome
  const skyGeo = new THREE.SphereGeometry(9000, 32, 20);
  const skyUniforms = {
    uTopColor: { value: new THREE.Color(LIGHTING_PRESETS.sunset.skyTop) },
    uHorizonColor: { value: new THREE.Color(LIGHTING_PRESETS.sunset.skyHorizon) },
    uSunColor: { value: new THREE.Color(LIGHTING_PRESETS.sunset.sunGlow) },
    uSunDir: { value: sunDirection.clone() },
    uTime: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  // 3. Key Directional Sunlight + Hemisphere Fill (1024x1024 shadow map for smooth FPS)
  const sunLight = new THREE.DirectionalLight(0xfff4e0, 3.1);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 60;
  sunLight.shadow.camera.far = 2000;
  const shadowExtent = 520;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);

  const hemiLight = new THREE.HemisphereLight(0x93d5ff, 0x0e566e, 1.05);
  scene.add(hemiLight);

  // 4. Layered Coastal Water + Sculpted Coastline & Instanced Props
  const water = createCoastalWater();
  scene.add(water.mesh);

  const coastline = createCoastline();
  scene.add(coastline.group);

  let currentMode: TimeOfDayMode = 'sunset';
  let currentBossBlend = 0;
  const twilightFogColor = new THREE.Color(0x3a476b);
  const baseFogColor = new THREE.Color();
  const baseHorizonColor = new THREE.Color();

  // Apply Lighting Preset
  const setTimeOfDay = (mode: TimeOfDayMode) => {
    currentMode = mode === 'daylight' ? 'daylight' : 'sunset';
    const p = LIGHTING_PRESETS[currentMode] ?? LIGHTING_PRESETS.sunset;
    const phi = THREE.MathUtils.degToRad(90 - p.elevationDeg);
    const theta = THREE.MathUtils.degToRad(p.azimuthDeg);
    sunDirection.setFromSphericalCoords(1, phi, theta).normalize();

    skyUniforms.uTopColor.value.setHex(p.skyTop);
    skyUniforms.uHorizonColor.value.setHex(p.skyHorizon);
    skyUniforms.uSunColor.value.setHex(p.sunGlow);
    skyUniforms.uSunDir.value.copy(sunDirection);

    scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);
    scene.environmentIntensity = p.envIntensity;

    sunLight.position.copy(sunDirection).multiplyScalar(850);
    sunLight.color.setHex(p.sunColor);
    sunLight.intensity = p.sunIntensity;

    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;

    water.setPreset({
      deepColor: p.waterDeep,
      midColor: p.waterMid,
      shallowColor: p.waterShallow,
      sunColor: p.waterSun,
      skyColor: p.skyHorizon,
      fogColor: p.fogColor,
      fogDensity: p.fogDensity,
      sunDirection,
      specularStrength: p.waterSpecular,
    });

    renderer.toneMappingExposure = p.exposure;
    setBossZoneBlend(currentBossBlend);
  };

  const setBossZoneBlend = (blend: number) => {
    currentBossBlend = THREE.MathUtils.clamp(blend, 0, 1);
    const p = LIGHTING_PRESETS[currentMode] ?? LIGHTING_PRESETS.daylight;
    const t = currentBossBlend * 0.42;

    baseFogColor.setHex(p.fogColor).lerp(twilightFogColor, t);
    baseHorizonColor.setHex(p.skyHorizon).lerp(twilightFogColor, t * 0.85);
    const blendedDensity = p.fogDensity + currentBossBlend * 0.000035;

    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(baseFogColor);
      scene.fog.density = blendedDensity;
    }
    skyUniforms.uHorizonColor.value.copy(baseHorizonColor);
    water.material.uniforms.fogColor.value.copy(baseFogColor);
    water.material.uniforms.fogDensity.value = blendedDensity;
    sunLight.intensity = p.sunIntensity * (1 - currentBossBlend * 0.16);
  };

  setTimeOfDay('sunset');

  return {
    water: { material: water.material },
    sunDirection,
    setTimeOfDay,
    setBossZoneBlend,
    updateAtmosphere: (delta: number, elapsed: number) => {
      skyUniforms.uTime.value = elapsed;
      coastline.update(delta, elapsed);

    },
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      water.dispose();
      coastline.dispose();
    },
  };
}
