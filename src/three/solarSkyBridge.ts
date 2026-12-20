import * as THREE from 'three';
import { OBLIQUITY_J2000_RAD } from '../astronomy/coords';

export const SOLAR_BRIDGE_TERMINATION_R = 560;
export const SOLAR_BRIDGE_HELIOPAUSE_R = 680;
export const SOLAR_BRIDGE_BOWSHOCK_R = 810;
export const SOLAR_BRIDGE_FADE_START = 540;
export const SOLAR_BRIDGE_FADE_END = 880;
// Unified continuous scale factor: 1 ly in Neighborhood == 500 units in outer Solar space
export const SOLAR_TO_NB_SCALE = 500;
export const SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD = 920; // 920 / 500 = 1.84 ly (clears 44 AU Kuiper outer edge)
export const NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD = 1.66; // 1.66 * 500 = 830 units (clean hysteresis)
export const SHOW_NB_IN_SOLAR_ENTER_DIST = 285;
export const SHOW_NB_IN_SOLAR_EXIT_DIST = 252;

/**
 * Hysteresis gate preventing damped zoom from chattering neighborhood stars
 * on/off at the Heliopause boundary inside outer Solar view.
 */
export function computeShowNbInSolarHysteresis(
  solarCamDistSun: number,
  prevShowNbInSolar: boolean,
  viewMode: string,
  isWarping: boolean
): boolean {
  if (viewMode !== 'solar' || isWarping) return false;
  if (!prevShowNbInSolar && solarCamDistSun >= SHOW_NB_IN_SOLAR_ENTER_DIST) return true;
  if (prevShowNbInSolar && solarCamDistSun < SHOW_NB_IN_SOLAR_EXIT_DIST) return false;
  return prevShowNbInSolar;
}

// Real IBEX / Voyager interstellar wind inflow nose direction in Ecliptic J2000 scene coords (~lon 255 deg, lat +5 deg)
const INTERSTELLAR_NOSE_DIR = new THREE.Vector3(-0.258, 0.087, 0.962).normalize();

export interface SolarSkyBridgeAssembly {
  root: THREE.Group;
  getVisibility: () => number;
  update: (camDistToSun: number, rawDt: number, ambientTime?: number) => number;
  dispose: () => void;
}

function createCircleLoop(radius: number, colorHex: number, opacity: number): {
  line: THREE.LineLoop;
  geo: THREE.BufferGeometry;
  mat: THREE.LineBasicMaterial;
} {
  const segs = 128;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return { line: new THREE.LineLoop(geo, mat), geo, mat };
}

function createHeliopauseSheathMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalDir;
      varying vec3 vViewDir;
      varying float vCamDist;
      void main() {
        vLocalDir = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vCamDist = length(mvPos.xyz);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vNormal;
      varying vec3 vLocalDir;
      varying vec3 vViewDir;
      varying float vCamDist;

      void main() {
        if (uOpacity <= 0.002) discard;

        // Smoothly dissolve fragments near the camera so crossing the Heliopause wall never clips or flashes
        float nearFade = smoothstep(32.0, 155.0, vCamDist);
        if (nearFade <= 0.002) discard;

        // Soft Fresnel rim so the Heliopause never forms an opaque sphere wall
        float ndotv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float fresnel = pow(clamp(1.0 - ndotv, 0.0, 1.0), 2.15);

        // Interstellar bow nose (+Z in local oriented frame) glows slightly stronger than elongated tail (-Z)
        float bowFocus = smoothstep(-0.75, 0.92, vLocalDir.z);
        float streamlines = 0.72 + 0.28 * sin(acos(clamp(vLocalDir.z, -1.0, 1.0)) * 9.0 - uTime * 0.45);
        float alpha = (0.14 + 0.86 * fresnel) * (0.34 + 0.66 * bowFocus) * streamlines * uOpacity * nearFade;

        vec3 noseCol = vec3(0.24, 0.78, 0.98);
        vec3 tailCol = vec3(0.16, 0.56, 0.72);
        vec3 col = mix(tailCol, noseCol, bowFocus);

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.28));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

export function createSolarSkyBridge(): SolarSkyBridgeAssembly {
  const root = new THREE.Group();
  root.name = 'solar-to-neighborhood-sky-bridge';
  root.visible = false;

  const disposables: Array<{ dispose: () => void }> = [];

  // Layer 1: Termination Shock inner astrometric sphere boundary (Voyager 1 crossing zone)
  const termEqRing = createCircleLoop(SOLAR_BRIDGE_TERMINATION_R, 0x38bdf8, 0);
  const termMeridianA = createCircleLoop(SOLAR_BRIDGE_TERMINATION_R, 0x38bdf8, 0);
  termMeridianA.line.rotation.x = Math.PI * 0.5;
  const termMeridianB = createCircleLoop(SOLAR_BRIDGE_TERMINATION_R, 0x38bdf8, 0);
  termMeridianB.line.rotation.z = Math.PI * 0.5;
  root.add(termEqRing.line, termMeridianA.line, termMeridianB.line);
  disposables.push(
    termEqRing.geo,
    termEqRing.mat,
    termMeridianA.geo,
    termMeridianA.mat,
    termMeridianB.geo,
    termMeridianB.mat
  );

  // Layer 2: Asymmetric Heliopause wind-swept sheath + astrometric equator/meridian arcs
  const helioBowGroup = new THREE.Group();
  helioBowGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), INTERSTELLAR_NOSE_DIR);
  root.add(helioBowGroup);

  const sheathGeo = new THREE.SphereGeometry(1, 56, 36);
  const sheathPos = sheathGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sheathPos.count; i++) {
    const x = sheathPos.getX(i);
    const y = sheathPos.getY(i);
    const z = sheathPos.getZ(i);
    // Compress upwind nose slightly, stretch downwind heliotail smoothly
    const zSculpt = z >= 0 ? z * 0.88 : z * 1.38;
    const radialTaper = z >= 0 ? 1.0 - 0.06 * z : 1.0 + 0.08 * Math.min(1, -z);
    sheathPos.setXYZ(
      i,
      x * SOLAR_BRIDGE_HELIOPAUSE_R * radialTaper,
      y * SOLAR_BRIDGE_HELIOPAUSE_R * 0.92 * radialTaper,
      zSculpt * SOLAR_BRIDGE_HELIOPAUSE_R
    );
  }
  sheathGeo.computeVertexNormals();
  const sheathMat = createHeliopauseSheathMaterial();
  const sheathMesh = new THREE.Mesh(sheathGeo, sheathMat);
  sheathMesh.renderOrder = -1;
  helioBowGroup.add(sheathMesh);
  disposables.push(sheathGeo, sheathMat);

  const helioRing = createCircleLoop(SOLAR_BRIDGE_HELIOPAUSE_R, 0x2dd4bf, 0);
  const helioMeridian = createCircleLoop(SOLAR_BRIDGE_HELIOPAUSE_R, 0x2dd4bf, 0);
  helioMeridian.line.rotation.z = Math.PI * 0.5;
  helioMeridian.line.scale.set(1.0, 1.0, 1.12);
  helioBowGroup.add(helioRing.line, helioMeridian.line);
  disposables.push(helioRing.geo, helioRing.mat, helioMeridian.geo, helioMeridian.mat);

  // Layer 3: Outer Interstellar Bow Wave & ICRS Celestial Equator reference rings
  const bowRing = createCircleLoop(SOLAR_BRIDGE_BOWSHOCK_R, 0x60a5fa, 0);
  bowRing.line.scale.set(0.95, 1.0, 1.15);
  helioBowGroup.add(bowRing.line);
  disposables.push(bowRing.geo, bowRing.mat);

  const icrsEqRing = createCircleLoop(330, 0x2dd4bf, 0);
  icrsEqRing.line.rotation.x = -OBLIQUITY_J2000_RAD;
  root.add(icrsEqRing.line);
  disposables.push(icrsEqRing.geo, icrsEqRing.mat);

  let currentVisibility = 0;

  return {
    root,
    getVisibility: () => currentVisibility,
    update: (camDistToSun, rawDt, ambientTime = 0) => {
      const targetVis = THREE.MathUtils.smoothstep(
        camDistToSun,
        SOLAR_BRIDGE_FADE_START,
        SOLAR_BRIDGE_FADE_END
      );
      currentVisibility = THREE.MathUtils.damp(currentVisibility, targetVis, 8, rawDt);

      // Gradual Heliosphere reveal: whisper-faint near Overview (228), clearly navigable across 250..460,
      // then gently dissolving between 480..720 as Sol becomes a single star node in interstellar space.
      const helioFadeIn = THREE.MathUtils.smoothstep(camDistToSun, 185, 270);
      const helioFadeOut = 1.0 - THREE.MathUtils.smoothstep(camDistToSun, 470, SOLAR_BRIDGE_FADE_END);
      const helioFactor = helioFadeIn * helioFadeOut;

      const tsFadeIn = THREE.MathUtils.smoothstep(camDistToSun, 170, 235);
      const tsFadeOut = 1.0 - THREE.MathUtils.smoothstep(camDistToSun, 390, 620);
      const tsFactor = tsFadeIn * tsFadeOut;

      const bowFadeIn = THREE.MathUtils.smoothstep(camDistToSun, 230, 320);
      const bowFactor = bowFadeIn * helioFadeOut;

      if (currentVisibility <= 0.004 && helioFactor <= 0.002 && tsFactor <= 0.002) {
        root.visible = false;
        return currentVisibility;
      }

      root.visible = helioFactor > 0.002 || tsFactor > 0.002;
      sheathMat.uniforms.uTime.value = ambientTime;
      sheathMat.uniforms.uOpacity.value = 0.25 * helioFactor;

      termEqRing.mat.opacity = 0.14 * tsFactor;
      termMeridianA.mat.opacity = 0.07 * tsFactor;
      termMeridianB.mat.opacity = 0.07 * tsFactor;

      helioRing.mat.opacity = 0.18 * helioFactor;
      helioMeridian.mat.opacity = 0.09 * helioFactor;

      bowRing.mat.opacity = 0.09 * bowFactor;
      icrsEqRing.mat.opacity = 0.07 * bowFactor;

      return currentVisibility;
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
