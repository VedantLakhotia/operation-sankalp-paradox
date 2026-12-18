import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type ModelKey = 'destroyer' | 'tanker' | 'patrol' | 'drone';

const MODEL_PATHS: Record<ModelKey, string> = {
  destroyer: '/models/sovremenny-class_destroyer.glb',
  tanker: '/models/cargo_ship.glb',
  patrol: '/models/m21_patrol_boat.glb',
  drone: '/models/iranian_shahed-136_military_drone.glb',
};

export interface NormalizedModelConfig {
  targetLength: number;
  /** Fraction of bounding box height submerged below y = 0 waterline. */
  draftFraction: number;
  /** Optional extra Y rotation (radians) if a model's bow faces +Z instead of -Z. */
  yawOffset?: number;
}

export interface NormalizedAsset {
  root: THREE.Group;
  length: number;
  beam: number;
  height: number;
}

// These GLBs are static. Bake node transforms once, before attaching animated equipment.
function batchShip(scene: THREE.Group) {
  scene.updateMatrixWorld(true);
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  scene.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
    const index = geometry.index;
    if (index && node.matrixWorld.determinant() < 0) {
      for (let i = 0; i < index.count; i += 3) {
        const first = index.getX(i);
        index.setX(i, index.getX(i + 2));
        index.setX(i + 2, first);
      }
    }
    const list = batches.get(node.material) ?? [];
    list.push(geometry);
    batches.set(node.material, list);
  });
  const result = new THREE.Group();
  for (const [material, parts] of batches) {
    const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts);
    if (!geometry) return scene;
    result.add(new THREE.Mesh(geometry, material));
  }
  return result;
}

export class FleetAssetManager {
  private loader = new GLTFLoader();
  private templates = new Map<ModelKey, THREE.Group>();

  /**
   * Preloads all 4 Phase 1+ .glb assets concurrently and reports progress.
   */
  async preloadAll(onProgress?: (loaded: number, total: number, label: string) => void): Promise<void> {
    const entries = Object.entries(MODEL_PATHS) as [ModelKey, string][];
    let loaded = 0;

    await Promise.all(
      entries.map(async ([key, path]) => {
        const gltf = await this.loader.loadAsync(path);
        this.templates.set(key, key === 'destroyer' || key === 'patrol' ? batchShip(gltf.scene) : gltf.scene);
        loaded += 1;
        onProgress?.(loaded, entries.length, key);
      })
    );
  }

  /**
   * Clones a preloaded model, auto-normalizes its scale, centers X/Z,
   * aligns its waterline at y = 0 (with realistic draft), and aligns bow forward (-Z).
   */
  instantiateNormalized(key: ModelKey, config: NormalizedModelConfig): NormalizedAsset {
    const template = this.templates.get(key);
    if (!template) {
      throw new Error(`Model "${key}" has not been preloaded.`);
    }

    const clone = template.clone(true);

    // Keep flash state local to each vessel.
    const owned = new Set<THREE.Material>();
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = key !== 'patrol' && key !== 'drone';
        mesh.receiveShadow = key !== 'patrol';

        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => (m ? m.clone() : m));
        } else if (mesh.material) {
          mesh.material = mesh.material.clone();
        }

        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of materials) {
          if (mat) owned.add(mat);
          if (mat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const std = mat as THREE.MeshStandardMaterial;
            std.envMapIntensity = 1.15;
            std.needsUpdate = true;
          }
        }
      }
    });

    // Step 1: Measure initial bounding box to detect primary length axis
    clone.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(clone);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);

    const orientationWrapper = new THREE.Group();
    orientationWrapper.add(clone);

    // Align longest horizontal axis with Z (forward = -Z)
    if (rawSize.x > rawSize.z) {
      clone.rotation.y = Math.PI / 2;
    }
    // Both source hulls taper toward +Z. Normalize the bow before applying
    // role-specific heading (the flagship starts facing the escort).
    if (key === 'destroyer' || key === 'patrol') clone.rotation.y += Math.PI;
    if (config.yawOffset) {
      clone.rotation.y += config.yawOffset;
    }

    // Step 2: Re-measure after orientation alignment & scale uniformly to targetLength
    orientationWrapper.updateMatrixWorld(true);
    const alignedBox = new THREE.Box3().setFromObject(orientationWrapper);
    const alignedSize = new THREE.Vector3();
    alignedBox.getSize(alignedSize);

    const currentLength = Math.max(alignedSize.z, 0.001);
    const scaleFactor = config.targetLength / currentLength;
    orientationWrapper.scale.setScalar(scaleFactor);

    // Step 3: Center X/Z at 0 and place waterline at y = 0
    orientationWrapper.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(orientationWrapper);
    const scaledCenter = new THREE.Vector3();
    const scaledSize = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    scaledBox.getSize(scaledSize);

    orientationWrapper.position.x -= scaledCenter.x;
    orientationWrapper.position.z -= scaledCenter.z;
    orientationWrapper.position.y -= scaledBox.min.y + scaledSize.y * config.draftFraction;

    const root = new THREE.Group();
    root.add(orientationWrapper);
    root.userData.bounds = { beam: scaledSize.x, length: scaledSize.z };
    root.addEventListener('removed', () => owned.forEach(material => material.dispose()));

    return {
      root,
      length: scaledSize.z,
      beam: scaledSize.x,
      height: scaledSize.y,
    };
  }
}
