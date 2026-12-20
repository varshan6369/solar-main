import * as THREE from 'three';
import { GasCloudType, InterstellarGasCloudEntry, REAL_GAS_CLOUDS } from '../astronomy/gasClouds';
import { GLSL_SIMPLEX_NOISE_3D } from './glslNoise';
import { NeighborhoodControlsState } from './stellarModels';

export interface GasCloudAssembly {
  entry: InterstellarGasCloudEntry;
  root: THREE.Group;
  hitProxy: THREE.Mesh;
  update: (
    ambientTime: number,
    localCameraPos: THREE.Vector3,
    controls: NeighborhoodControlsState,
    visibilityGain: number,
    isHovered: boolean
  ) => void;
  dispose: () => void;
}

export interface GasCloudsBuildResult {
  root: THREE.Group;
  assemblies: GasCloudAssembly[];
  byId: Record<string, GasCloudAssembly>;
  interactables: THREE.Object3D[];
  update: (
    ambientTime: number,
    localCameraPos: THREE.Vector3,
    controls: NeighborhoodControlsState,
    visibilityGain: number,
    hoveredCloudId: string | null
  ) => void;
  dispose: () => void;
}

function cloudModeFloat(t: GasCloudType): number {
  switch (t) {
    case 'warm-ionized':
      return 0.0;
    case 'molecular-dark':
      return 1.0;
    case 'reflection':
      return 2.0;
    case 'hii-emission':
      return 3.0;
    case 'supernova-remnant':
      return 4.0;
  }
}

function createGasCloudVolumeMaterial(
  entry: InterstellarGasCloudEntry,
  seed: number,
  isDarkDustLane: boolean
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPrimaryColor: { value: new THREE.Color(entry.primaryColorHex) },
      uSecondaryColor: { value: new THREE.Color(entry.secondaryColorHex) },
      uOpacity: { value: entry.opticalOpacity },
      uTime: { value: 0 },
      uSeed: { value: seed },
      uMode: { value: cloudModeFloat(entry.cloudType) },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
      uProximityFade: { value: 1.0 },
      uHover: { value: 0.0 },
      uIsDarkLane: { value: isDarkDustLane ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying float vCamDist;
      void main() {
        vUv = uv;
        vLocalDir = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vCamDist = length(mvPos.xyz);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uPrimaryColor;
      uniform vec3 uSecondaryColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uSeed;
      uniform float uMode;
      uniform float uGain;
      uniform float uEnhanced;
      uniform float uProximityFade;
      uniform float uHover;
      uniform float uIsDarkLane;

      varying vec3 vLocalDir;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying float vCamDist;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        // Near-camera fade prevents harsh clipping arcs when flying through large shells (e.g. Gum Nebula -> Vela Pulsar)
        float camFade = smoothstep(14.0, 72.0, vCamDist);
        float effOpacity = uOpacity * uProximityFade * camFade * uGain * (1.0 + uHover * 0.65);
        if (effOpacity <= 0.0015) discard;

        float ndotv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        if (ndotv < 0.05) discard;
        // Deep feathered limb taper so volumetric shells never read as sharp oval balls
        float softEnvelope = pow(clamp(ndotv, 0.0, 1.0), 2.15) * smoothstep(0.04, 0.52, ndotv);
        if (uMode <= 3.5 && softEnvelope * effOpacity < 0.002) discard;

        // Soft 3D filamentary warp using 2-evaluation domain warp + distant detail LOD
        vec3 p = vLocalDir * 2.2 + vec3(uSeed, uSeed * 0.71, -uSeed * 0.43);
        float nA = snoise(p + vec3(uTime * 0.008, 0.0, 0.0));
        float nB = snoise(p + vec3(5.2, 1.3 - uTime * 0.006, 2.8));
        vec3 q = vec3(nA, nB, nA - nB) * 0.58;
        float f = clamp(fbm3(p * 1.35 + q * 1.75) * 0.5 + 0.5, 0.0, 1.0);
        float fine = vCamDist > 90.0 ? f : (snoise(p * 3.2 - q) * 0.5 + 0.5);

        // Higher threshold picks out organic wispy filaments instead of filling the whole sphere
        float filament = smoothstep(0.46, 0.88, f * 0.76 + fine * 0.24);

        if (uMode > 3.5) {
          // Supernova remnant / Gum Nebula H-alpha shell: broken, gossamer shock filaments without hard sphere rings
          float edgeFade = smoothstep(0.05, 0.48, ndotv);
          float rimBand = pow(clamp(1.0 - ndotv, 0.0, 1.0), 1.65) * edgeFade;
          float shellBreakup = smoothstep(0.38, 0.82, f * 0.68 + fine * 0.32);
          softEnvelope = mix(softEnvelope * 0.26, rimBand * shellBreakup, 0.68);
          float shockRidge = 1.0 - smoothstep(0.0, 0.20, abs(f - 0.52));
          filament = clamp(shockRidge * 0.78 + smoothstep(0.60, 0.94, fine) * 0.3, 0.0, 1.0) * shellBreakup;
        } else if (uIsDarkLane > 0.5) {
          // Cold molecular dust filament extinction
          filament = smoothstep(0.50, 0.88, f * 0.8 + fine * 0.2);
        }

        vec3 baseCol = mix(uSecondaryColor, uPrimaryColor, clamp(f * 1.15 + 0.1, 0.0, 1.0));
        if (uEnhanced > 0.5) {
          baseCol = mix(baseCol, baseCol * 1.28 + vec3(0.08, 0.06, 0.1), 0.55);
        }

        float alpha = filament * softEnvelope * effOpacity * 0.62;
        if (alpha <= 0.001) discard;
        if (uIsDarkLane > 0.5) {
          // Dark absorption core with subtle warm sub-mm rim scatter
          vec3 dustCol = mix(vec3(0.025, 0.014, 0.008), baseCol * 0.42, fine * 0.65);
          gl_FragColor = vec4(dustCol, clamp(alpha * 1.35, 0.0, 0.44));
        } else {
          float coreGlow = (uMode > 2.5 && uMode < 3.5) ? (1.05 + 0.32 * pow(ndotv, 2.4)) : 1.0;
          gl_FragColor = vec4(baseCol * coreGlow, clamp(alpha, 0.0, 0.36));
        }
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: isDarkDustLane ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
}

function createGasCloudFilamentPlaneMaterial(
  entry: InterstellarGasCloudEntry,
  seed: number,
  isDarkDustLane: boolean
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPrimaryColor: { value: new THREE.Color(entry.primaryColorHex) },
      uSecondaryColor: { value: new THREE.Color(entry.secondaryColorHex) },
      uOpacity: { value: entry.opticalOpacity },
      uTime: { value: 0 },
      uSeed: { value: seed },
      uMode: { value: cloudModeFloat(entry.cloudType) },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
      uProximityFade: { value: 1.0 },
      uHover: { value: 0.0 },
      uIsDarkLane: { value: isDarkDustLane ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vCamDist;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vCamDist = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uPrimaryColor;
      uniform vec3 uSecondaryColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uSeed;
      uniform float uMode;
      uniform float uGain;
      uniform float uEnhanced;
      uniform float uProximityFade;
      uniform float uHover;
      uniform float uIsDarkLane;

      varying vec2 vUv;
      varying float vCamDist;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        float camFade = smoothstep(14.0, 68.0, vCamDist);
        float effOpacity = uOpacity * uProximityFade * camFade * uGain * (1.0 + uHover * 0.65);
        if (effOpacity <= 0.0015) discard;

        vec2 p2 = (vUv - 0.5) * 2.0;
        float r = length(p2);
        if (r >= 1.0) discard;

        float radial = exp(-r * r * 3.1) * smoothstep(1.0, 0.52, r);
        if (radial * effOpacity < 0.002) discard;
        vec3 np = vec3(p2 * 2.1, uSeed + uTime * 0.006);
        vec3 warp = vCamDist > 95.0
          ? vec3(0.0)
          : vec3(
              snoise(np + vec3(1.7, 3.2, 0.4)),
              snoise(np + vec3(6.1, -1.9, 2.2)),
              0.0
            ) * 0.55;
        float f = clamp(fbm3(np * 1.9 + warp * 1.6) * 0.5 + 0.5, 0.0, 1.0);
        float wisps = smoothstep(0.32, 0.86, f);

        vec3 col = mix(uSecondaryColor, uPrimaryColor, clamp(f * 1.2 + 0.08, 0.0, 1.0));
        if (uEnhanced > 0.5) col *= 1.25;

        float alpha = radial * wisps * effOpacity * 0.78;
        if (uIsDarkLane > 0.5) {
          gl_FragColor = vec4(mix(vec3(0.02, 0.012, 0.007), col * 0.35, wisps * 0.5), clamp(alpha * 1.35, 0.0, 0.52));
        } else {
          float centerBoost = (uMode > 2.5 && uMode < 3.5) ? exp(-r * r * 10.0) * 0.42 : 0.0;
          gl_FragColor = vec4(col * (1.0 + centerBoost), clamp(alpha + centerBoost * effOpacity * 0.36, 0.0, 0.46));
        }
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: isDarkDustLane ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
}

export function buildRealGasCloudAssemblies(): GasCloudsBuildResult {
  const root = new THREE.Group();
  root.name = 'real-interstellar-gas-clouds';

  const sharedSphereGeo = new THREE.SphereGeometry(1, 32, 24);
  const sharedPlaneGeo = new THREE.PlaneGeometry(2.4, 2.4);
  const sharedHitGeo = new THREE.SphereGeometry(1, 10, 8);
  const disposables: Array<{ dispose: () => void }> = [sharedSphereGeo, sharedPlaneGeo, sharedHitGeo];

  const assemblies: GasCloudAssembly[] = [];
  const byId: Record<string, GasCloudAssembly> = {};
  const interactables: THREE.Object3D[] = [];
  const scratchLocal = new THREE.Vector3();

  REAL_GAS_CLOUDS.forEach((entry, idx) => {
    const cloudRoot = new THREE.Group();
    cloudRoot.name = `gas-cloud-${entry.id}`;
    cloudRoot.position.set(entry.positionLy.x, entry.positionLy.y, entry.positionLy.z);

    const bodyGroup = new THREE.Group();
    bodyGroup.scale.set(
      entry.radiusLy * entry.shapeScale[0],
      entry.radiusLy * entry.shapeScale[1],
      entry.radiusLy * entry.shapeScale[2]
    );
    bodyGroup.rotation.set(
      entry.orientationEulerRad[0],
      entry.orientationEulerRad[1],
      entry.orientationEulerRad[2]
    );
    cloudRoot.add(bodyGroup);

    const seedBase = (idx + 1) * 7.31;
    const isDark = entry.cloudType === 'molecular-dark';
    const materials: THREE.ShaderMaterial[] = [];

    // Outer diffuse envelope shell
    const outerMat = createGasCloudVolumeMaterial(entry, seedBase, isDark);
    const outerMesh = new THREE.Mesh(sharedSphereGeo, outerMat);
    outerMesh.renderOrder = -2;
    bodyGroup.add(outerMesh);
    materials.push(outerMat);

    // Inner nested filamentary core (adds 3D depth parallax)
    const innerMat = createGasCloudVolumeMaterial(
      entry,
      seedBase + 13.7,
      entry.cloudType === 'reflection' ? true : isDark
    );
    innerMat.uniforms.uOpacity.value = entry.opticalOpacity * 1.15;
    const innerMesh = new THREE.Mesh(sharedSphereGeo, innerMat);
    innerMesh.scale.set(0.68, 0.74, 0.64);
    innerMesh.rotation.set(0.45, 0.85, -0.32);
    innerMesh.renderOrder = -2;
    bodyGroup.add(innerMesh);
    materials.push(innerMat);

    // Crossed filament sheets for crisp astrophysical nebula veil structure from all angles
    const sheetAngles: Array<[number, number, number]> = [
      [0.25, 0.15, 0.0],
      [Math.PI * 0.46, 0.55, 0.3],
    ];
    for (let s = 0; s < sheetAngles.length; s++) {
      const sheetMat = createGasCloudFilamentPlaneMaterial(
        entry,
        seedBase + 29.3 + s * 11.1,
        isDark && s === 1
      );
      const sheetMesh = new THREE.Mesh(sharedPlaneGeo, sheetMat);
      sheetMesh.rotation.set(sheetAngles[s][0], sheetAngles[s][1], sheetAngles[s][2]);
      sheetMesh.renderOrder = -2;
      bodyGroup.add(sheetMesh);
      materials.push(sheetMat);
    }

    // Subtle astrometric highlight boundary loop on hover
    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      ringPts.push(new THREE.Vector3(Math.cos(a) * entry.radiusLy, 0, Math.sin(a) * entry.radiusLy));
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
    const ringMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(entry.primaryColorHex),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const hoverRing = new THREE.LineLoop(ringGeo, ringMat);
    hoverRing.rotation.x = Math.PI * 0.12;
    cloudRoot.add(hoverRing);

    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitProxy = new THREE.Mesh(sharedHitGeo, hitMat);
    hitProxy.scale.setScalar(Math.max(entry.radiusLy * 0.85, 8.0));
    hitProxy.userData.gasCloudId = entry.id;
    // Do not intercept clicks inside Sol/inner local clouds unless zoomed out
    hitProxy.visible = entry.distanceLy > 25;
    cloudRoot.add(hitProxy);

    disposables.push(...materials, ringGeo, ringMat, hitMat);
    root.add(cloudRoot);

    const asm: GasCloudAssembly = {
      entry,
      root: cloudRoot,
      hitProxy,
      update: (ambientTime, localCameraPos, controls, visibilityGain, isHovered) => {
        const camOriginDist = localCameraPos.length();
        const distToCam = scratchLocal.copy(localCameraPos).sub(cloudRoot.position).length();
        // Suppress nearby warm clouds inside < 14 ly so inner Sol & neighbor star clusters stay crystal clear,
        // and gradually reveal deep catalog nebulae once zoomed outward past 14-22 ly.
        const isInnerWarmCloud = entry.distanceLy < 15;
        const radialGate = isInnerWarmCloud
          ? THREE.MathUtils.smoothstep(camOriginDist, 14, 24)
          : THREE.MathUtils.smoothstep(camOriginDist, 14, 22);
        const innerClearMin = entry.cloudType === 'warm-ionized' ? entry.radiusLy * 0.55 : entry.radiusLy * 0.25;
        const innerClearMax = entry.cloudType === 'warm-ionized' ? entry.radiusLy * 1.45 : entry.radiusLy * 0.85;
        const proximityFade = THREE.MathUtils.smoothstep(distToCam, innerClearMin, innerClearMax);
        const effVis = visibilityGain * radialGate * proximityFade;

        cloudRoot.visible = controls.showGasClouds && effVis > 0.005;
        if (!cloudRoot.visible) return;

        hitProxy.visible = entry.distanceLy > 25 && effVis > 0.22;
        ringMat.opacity = isHovered ? 0.45 * effVis : 0;

        for (let i = 0; i < materials.length; i++) {
          const u = materials[i].uniforms;
          u.uTime.value = ambientTime;
          u.uGain.value = controls.starGain;
          u.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
          u.uProximityFade.value = effVis;
          u.uHover.value = isHovered ? 1.0 : 0.0;
        }
      },
      dispose: () => {
        // Disposables tracked centrally
      },
    };

    assemblies.push(asm);
    byId[entry.id] = asm;
    if (entry.distanceLy > 25) {
      interactables.push(hitProxy);
    }
  });

  return {
    root,
    assemblies,
    byId,
    interactables,
    update: (ambientTime, localCameraPos, controls, visibilityGain, hoveredCloudId) => {
      const camOriginDist = localCameraPos.length();
      const anyCloudGate = THREE.MathUtils.smoothstep(camOriginDist, 13.5, 22);
      root.visible = controls.showGasClouds && visibilityGain > 0.005 && anyCloudGate > 0.005;
      if (!root.visible) return;
      for (let i = 0; i < assemblies.length; i++) {
        const asm = assemblies[i];
        asm.update(
          ambientTime,
          localCameraPos,
          controls,
          visibilityGain,
          hoveredCloudId === asm.entry.id
        );
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
