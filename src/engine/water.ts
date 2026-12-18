import * as THREE from 'three';

export interface CoastalWaterHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  setPreset: (preset: {
    deepColor: number;
    midColor: number;
    shallowColor: number;
    sunColor: number;
    skyColor: number;
    fogColor: number;
    fogDensity: number;
    sunDirection: THREE.Vector3;
    specularStrength: number;
  }) => void;
  dispose: () => void;
}

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float time;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);

    // Subtle multi-directional vertex swell for living ocean motion
    float w1 = sin(worldPosition.x * 0.032 + time * 1.35) * 0.32;
    float w2 = cos(worldPosition.z * 0.026 + time * 1.08) * 0.28;
    float w3 = sin((worldPosition.x + worldPosition.z) * 0.055 - time * 1.65) * 0.14;
    worldPosition.y += w1 + w2 + w3;

    vWorldPos = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float time;
  uniform vec3 sunDirection;
  uniform vec3 sunColor;
  uniform vec3 waterDeepColor;
  uniform vec3 waterMidColor;
  uniform vec3 waterShallowColor;
  uniform vec3 skyReflectColor;
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform float specularStrength;

  varying vec3 vWorldPos;
  varying vec2 vUv;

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

  // Multi-directional animated wave height: two blended angled wave layers + smooth swells
  float waveHeight(vec2 p, float t) {
    float h = 0.0;
    // Layer 1: primary angled ocean swell
    vec2 d1 = normalize(vec2(0.86, 0.51));
    h += sin(dot(p, d1) * 0.085 + t * 1.45) * 0.42;
    // Layer 2: secondary cross-angled swell
    vec2 d2 = normalize(vec2(-0.54, 0.84));
    h += sin(dot(p, d2) * 0.115 - t * 1.18) * 0.32;
    // Broad secondary ripples
    h += sin(p.x * 0.17 - p.y * 0.15 + t * 1.85) * 0.14;
    h += noise(p * 0.12 + vec2(t * 0.32, -t * 0.26)) * 0.34;
    h += noise(p * 0.28 + vec2(-t * 0.44, t * 0.36)) * 0.14;
    return h;
  }

  // Matches the Strait channel curve & outward sea-mouth flare in coastline.ts
  float getChannelBankDistance(vec3 wp) {
    float channelCenter = sin(wp.z * 0.0011) * 75.0 + cos(wp.z * 0.0023) * 30.0;
    float distFromCenter = abs(wp.x - channelCenter);
    float seaFlare = smoothstep(1350.0, 2600.0, -wp.z) * 320.0;
    // Cliffs taper out north of z = -2000 into open sea
    float openSeaFade = 1.0 - smoothstep(2000.0, 2750.0, -wp.z);
    // Effective bank distance (smaller = closer to shore)
    float bankDist = (310.0 + seaFlare) - distFromCenter;
    return mix(450.0, bankDist, openSeaFade);
  }

  void main() {
    vec2 wp = vWorldPos.xz;

    // 1. Finite-difference procedural normal from multi-directional ripples
    float eps = 0.55;
    float hC = waveHeight(wp, time);
    float hX = waveHeight(wp + vec2(eps, 0.0), time);
    float hZ = waveHeight(wp + vec2(0.0, eps), time);
    vec3 normal = normalize(vec3((hC - hX) * 0.95, 1.0, (hC - hZ) * 0.95));

    // 2. View & Fresnel reflection
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.6);
    fresnel = clamp(0.06 + fresnel * 0.72, 0.0, 0.82);

    // 3. Layered coastal depth gradient: deep offshore -> rich teal mid-water -> aqua shoreline
    float bankDist = getChannelBankDistance(vWorldPos);
    float shallowMask = 1.0 - smoothstep(10.0, 145.0, bankDist);
    float midMask = 1.0 - smoothstep(95.0, 285.0, bankDist);

    vec3 baseWater = mix(waterDeepColor, waterMidColor, midMask);
    baseWater = mix(baseWater, waterShallowColor, shallowMask * 0.88);

    // Subtle crest brightening
    float crest = smoothstep(0.15, 0.95, hC);
    baseWater += waterShallowColor * crest * 0.14;

    // Sky reflection blend
    vec3 color = mix(baseWater, skyReflectColor, fresnel * 0.65);

    // 4. Crisp specular sunlight glints across wave crests
    vec3 lightDir = normalize(sunDirection);
    vec3 halfVec = normalize(lightDir + viewDir);
    float specTight = pow(max(dot(normal, halfVec), 0.0), 190.0);
    float specBroad = pow(max(dot(normal, halfVec), 0.0), 28.0);
    color += sunColor * (specTight * 0.72 + specBroad * 0.09) * specularStrength
      * mix(0.32, 1.0, smoothstep(40.0, 360.0, length(cameraPosition - vWorldPos)));

    // 5. Soft semi-transparent white/pale-aqua shoreline foam blending into wet sand
    float shoreNoise = noise(wp * 0.11 + vec2(time * 0.28, -time * 0.2));
    float shorePulse = sin(bankDist * 0.15 - time * 1.8 + shoreNoise * 2.6) * 0.5 + 0.5;
    float shoreBand = 1.0 - smoothstep(-6.0, 26.0, bankDist);
    float foamMask = shoreBand * smoothstep(0.32, 0.82, shorePulse * 0.7 + shoreNoise * 0.45);
    vec3 shoreFoamColor = mix(vec3(0.76, 0.91, 0.93), vec3(0.95, 0.98, 1.0), shoreNoise);
    color = mix(color, shoreFoamColor, clamp(foamMask * 0.56, 0.0, 0.58));

    // 6. Exponential squared horizon fog matching scene.fog
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * dist * dist);
    color = mix(color, fogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function createCoastalWater(): CoastalWaterHandle {
  const geometry = new THREE.PlaneGeometry(14000, 14000, 96, 96);
  geometry.rotateX(-Math.PI / 2);

  const uniforms = {
    time: { value: 0 },
    sunDirection: { value: new THREE.Vector3(0.4, 0.5, -0.7).normalize() },
    sunColor: { value: new THREE.Color(0xfff1d6) },
    waterDeepColor: { value: new THREE.Color(0x072448) },
    waterMidColor: { value: new THREE.Color(0x0b6b82) },
    waterShallowColor: { value: new THREE.Color(0x28b8b8) },
    skyReflectColor: { value: new THREE.Color(0x6ec3e8) },
    fogColor: { value: new THREE.Color(0x9fd3ea) },
    fogDensity: { value: 0.00022 },
    specularStrength: { value: 1.0 },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    uniforms,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = 0;
  mesh.name = 'CoastalWater';

  return {
    mesh,
    material,
    setPreset: (preset) => {
      uniforms.waterDeepColor.value.setHex(preset.deepColor);
      uniforms.waterMidColor.value.setHex(preset.midColor);
      uniforms.waterShallowColor.value.setHex(preset.shallowColor);
      uniforms.sunColor.value.setHex(preset.sunColor);
      uniforms.skyReflectColor.value.setHex(preset.skyColor);
      uniforms.fogColor.value.setHex(preset.fogColor);
      uniforms.fogDensity.value = preset.fogDensity;
      uniforms.sunDirection.value.copy(preset.sunDirection).normalize();
      uniforms.specularStrength.value = preset.specularStrength;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
