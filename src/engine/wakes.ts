import * as THREE from 'three';

export interface WakeHandle {
  mesh: THREE.Mesh;
  update: (elapsedTime: number, speedFactor?: number) => void;
  dispose: () => void;
}

const WAKE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    // Keep the ribbon above the maximum 0.74 swell even as the parent pitches.
    world.y = 0.86;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const WAKE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uOpacity;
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

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.1;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    // vUv.y = 1 is at the stern (-Z edge of plane) and vUv.y = 0 is at the far tail (+Z edge)
    float dist = 1.0 - vUv.y;
    float lat = (vUv.x - 0.5) * 2.0;

    // Crisp, smoothly tapered V-shaped Kelvin wake + twin stern foam ribbons
    float wakeHalfWidth = mix(0.16, 0.92, pow(dist, 0.74)) * (1.0 - smoothstep(0.72, 1.0, dist) * 0.35);
    float absLat = abs(lat);

    float armDist = abs(absLat - wakeHalfWidth * 0.78);
    float kelvinArms = (1.0 - smoothstep(0.0, 0.18, armDist)) * (1.0 - smoothstep(0.5, 1.0, dist));
    float centerWash = (1.0 - smoothstep(0.0, wakeHalfWidth * 0.56, absLat)) * (1.0 - smoothstep(0.15, 0.94, dist));

    vec2 flowUv = vec2(lat * 5.6, dist * 18.0 - uTime * (1.8 + uSpeed * 1.1));
    float foamNoise = fbm(flowUv);
    float fineBubbles = noise(flowUv * 3.1 + vec2(0.0, -uTime * 1.35));

    float foamMask = (kelvinArms * 1.05 + centerWash * 0.95) * smoothstep(0.2, 0.72, foamNoise * 0.75 + fineBubbles * 0.45);
    float longitudinalFade = smoothstep(0.0, 0.04, dist) * (1.0 - smoothstep(0.38, 1.0, dist));

    float speedBoost = clamp(0.25 + uSpeed * 0.48, 0.18, 1.65);
    float alpha = clamp(foamMask * longitudinalFade * uOpacity * speedBoost, 0.0, 0.78);
    if (alpha < 0.01) discard;

    vec3 foamColor = mix(vec3(0.72, 0.92, 0.98), vec3(0.97, 0.99, 1.0), foamNoise);
    gl_FragColor = vec4(foamColor, alpha);
  }
`;

/**
 * Creates an animated white foam V-wake ribbon anchored behind a ship's stern.
 */
export function createShipWake(shipLength: number, shipBeam: number, opacity = 0.52): WakeHandle {
  const wakeWidth = Math.max(shipBeam * 2.15, 11.5);
  const wakeLength = Math.max(shipLength * 1.35, 52);

  const geometry = new THREE.PlaneGeometry(wakeWidth, wakeLength, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0, wakeLength * 0.5 + shipLength * 0.42);

  const uniforms = {
    uTime: { value: Math.random() * 20 },
    uSpeed: { value: 1.0 },
    uOpacity: { value: opacity },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: WAKE_VERTEX_SHADER,
    fragmentShader: WAKE_FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geometry, material);

  mesh.renderOrder = 3;

  return {
    mesh,
    update: (elapsedTime: number, speedFactor = 1.0) => {
      uniforms.uTime.value = elapsedTime;
      uniforms.uSpeed.value = speedFactor;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
