/**
 * Real-sky 3D extragalactic point layer backed by `/api/catalog/2mrs` (with seamless fallback
 * to the curated NED/CF4 landmark galaxy, cluster & supercluster snapshot).
 * Positions sit at exact Galactic Cartesian coordinates scaled in Mpc.
 */

import * as THREE from 'three';
import {
  type GalaxyCatalogDataset,
  type GalaxyCatalogSource,
  LANDMARK_GALAXY_CATALOG,
} from '../astronomy/galaxyCatalog';

export interface RealGalaxyLayerHandle {
  group: THREE.Group;
  getSource: () => GalaxyCatalogSource;
  setPixelRatio: (pixelRatio: number) => void;
  dispose: () => void;
}

const DEFAULT_PIXEL_RATIO =
  typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

function buildPointsFromCatalog(
  dataset: GalaxyCatalogDataset,
  unitsPerMpc: number,
  pointSize: number,
  pixelRatio: number
): THREE.Points {
  const count = dataset.galaxies.length;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizeScales = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const g = dataset.galaxies[i];
    const i3 = i * 3;
    // Map Galactic Cartesian (X=GC, Y=rot, Z=NGP) into Three.js Y-up
    positions[i3] = g.gxMpc * unitsPerMpc;
    positions[i3 + 1] = g.gzMpc * unitsPerMpc;
    positions[i3 + 2] = -g.gyMpc * unitsPerMpc;

    if (g.kind === 'supercluster') {
      colors[i3] = 1.0;
      colors[i3 + 1] = 0.78;
      colors[i3 + 2] = 0.45;
      sizeScales[i] = 1.55;
    } else if (g.kind === 'cluster') {
      colors[i3] = 0.68;
      colors[i3 + 1] = 0.85;
      colors[i3 + 2] = 1.0;
      sizeScales[i] = 1.25;
    } else {
      colors[i3] = 0.86;
      colors[i3 + 1] = 0.91;
      colors[i3 + 2] = 1.0;
      sizeScales[i] = 0.92;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSizeScale', new THREE.BufferAttribute(sizeScales, 1));

  // Circular soft-glow ShaderMaterial (eliminates square untextured PointsMaterial boxes)
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uBaseSize: { value: pointSize },
      uPixelRatio: { value: pixelRatio },
      uOpacity: { value: 0.68 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aSizeScale;
      uniform float uBaseSize;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vFade;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = max(14.0, -mv.z);
        float pr = min(2.0, max(1.0, uPixelRatio));
        gl_PointSize = clamp(uBaseSize * aSizeScale * pr * (180.0 / d), 1.5, 9.5 * pr);
        vColor = color;
        vFade = smoothstep(1800.0, 260.0, d);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vFade;
      void main() {
        if (vFade <= 0.004) discard;
        vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
        float r = length(uv);
        if (r > 1.0) discard;
        float edgeMask = smoothstep(1.0, 0.34, r);
        float core = exp(-r * r * 18.0);
        float halo = exp(-r * 3.8) * edgeMask;
        float lum = (core * 0.72 + halo * 0.28) * uOpacity * vFade;
        if (lum <= 0.004) discard;
        vec3 col = mix(vColor, vec3(1.0, 0.96, 0.88), clamp(core * 0.38, 0.0, 0.5));
        gl_FragColor = vec4(clamp(col * lum, vec3(0.0), vec3(0.75)), clamp(lum, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geo, mat);
  pts.name = 'real-galaxy-catalog-layer';
  return pts;
}

export function createRealGalaxyLayer(unitsPerMpc = 1.4, pointSize = 3.4): RealGalaxyLayerHandle {
  const group = new THREE.Group();
  group.name = 'real-galaxy-catalog-group';

  let currentPixelRatio = DEFAULT_PIXEL_RATIO;
  let currentSource: GalaxyCatalogSource = LANDMARK_GALAXY_CATALOG.source;
  let activePoints = buildPointsFromCatalog(
    LANDMARK_GALAXY_CATALOG,
    unitsPerMpc,
    pointSize,
    currentPixelRatio
  );
  group.add(activePoints);
  let disposed = false;

  if (typeof fetch === 'function') {
    void fetch('/api/catalog/2mrs?limit=1500')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GalaxyCatalogDataset | null) => {
        if (disposed || !data || !Array.isArray(data.galaxies) || data.galaxies.length < 10) {
          return;
        }
        const nextPoints = buildPointsFromCatalog(data, unitsPerMpc, pointSize, currentPixelRatio);
        group.remove(activePoints);
        activePoints.geometry.dispose();
        (activePoints.material as THREE.Material).dispose();
        activePoints = nextPoints;
        currentSource = data.source;
        group.add(activePoints);
      })
      .catch(() => {
        // Keep curated landmark snapshot seamlessly
      });
  }

  return {
    group,
    getSource: () => currentSource,
    setPixelRatio: (pixelRatio: number) => {
      currentPixelRatio = Math.max(1, Math.min(pixelRatio, 2));
      const mat = activePoints.material as THREE.ShaderMaterial;
      if (mat.uniforms?.uPixelRatio) {
        mat.uniforms.uPixelRatio.value = currentPixelRatio;
      }
    },
    dispose: () => {
      disposed = true;
      group.remove(activePoints);
      activePoints.geometry.dispose();
      (activePoints.material as THREE.Material).dispose();
    },
  };
}
