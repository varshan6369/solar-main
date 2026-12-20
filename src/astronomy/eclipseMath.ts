export type EclipseKind = 'none' | 'partial' | 'annular' | 'total';

export interface EclipseShadowResult {
  /** Fraction of solar disk still visible [0 = deep umbra totality, 1 = unoccluded] */
  illumination: number;
  /** Fraction of solar disk occluded [0..1] */
  obscuration: number;
  /** True when receiver lies inside the full umbral shadow cone */
  inUmbra: boolean;
  /** True when receiver lies inside penumbral or antumbral partial shadow */
  inPenumbra: boolean;
  kind: EclipseKind;
}

export interface EclipsePreset {
  id: string;
  label: string;
  dateLabel: string;
  kind: 'solar' | 'lunar';
  epochJd: number;
  focusBodyId: 'earth' | 'moon';
  summary: string;
}

/** Real published NASA/JPL eclipse epochs (TT/UTC approx JD) for instant inspection. */
export const ECLIPSE_PRESETS: readonly EclipsePreset[] = [
  {
    id: 'solar-2026-08-12',
    label: 'Total Solar Eclipse',
    dateLabel: '2026-08-12 17:47 UTC',
    kind: 'solar',
    epochJd: 2461265.241,
    focusBodyId: 'earth',
    summary: 'Totality path across Greenland, Iceland, and northern Spain.',
  },
  {
    id: 'lunar-2026-03-03',
    label: 'Total Lunar Eclipse',
    dateLabel: '2026-03-03 11:33 UTC',
    kind: 'lunar',
    epochJd: 2461102.981,
    focusBodyId: 'moon',
    summary: 'Blood Moon totality visible across the Pacific, Americas, and East Asia.',
  },
  {
    id: 'solar-2024-04-08',
    label: 'Great North American Solar Eclipse',
    dateLabel: '2024-04-08 18:17 UTC',
    kind: 'solar',
    epochJd: 2460409.262,
    focusBodyId: 'earth',
    summary: 'Total solar eclipse crossing Mexico, the United States, and Canada.',
  },
  {
    id: 'solar-2027-08-02',
    label: 'Long Totality Solar Eclipse',
    dateLabel: '2027-08-02 10:07 UTC',
    kind: 'solar',
    epochJd: 2461619.921,
    focusBodyId: 'earth',
    summary: 'Over 6 minutes of totality passing across Gibraltar, Egypt, and Arabia.',
  },
];

/**
 * Exact analytical dual-cone solar eclipse occlusion (area overlap of two angular disks).
 * Works in any consistent length unit (km, AU, or Three.js scene units).
 */
export function computeEclipseShadowFactor(
  sunPos: readonly [number, number, number],
  sunRadius: number,
  occluderPos: readonly [number, number, number],
  occluderRadius: number,
  receiverPos: readonly [number, number, number]
): EclipseShadowResult {
  const rsx = sunPos[0] - receiverPos[0];
  const rsy = sunPos[1] - receiverPos[1];
  const rsz = sunPos[2] - receiverPos[2];
  const dSun = Math.hypot(rsx, rsy, rsz);

  const rox = occluderPos[0] - receiverPos[0];
  const roy = occluderPos[1] - receiverPos[1];
  const roz = occluderPos[2] - receiverPos[2];
  const dOcc = Math.hypot(rox, roy, roz);

  if (dSun <= 1e-9 || dOcc <= 1e-9 || dOcc >= dSun) {
    return { illumination: 1, obscuration: 0, inUmbra: false, inPenumbra: false, kind: 'none' };
  }

  const cosSep = Math.max(-1, Math.min(1, (rsx * rox + rsy * roy + rsz * roz) / (dSun * dOcc)));
  if (cosSep <= 0) {
    return { illumination: 1, obscuration: 0, inUmbra: false, inPenumbra: false, kind: 'none' };
  }

  const sep = Math.acos(cosSep);
  const aSun = Math.asin(Math.min(1, sunRadius / dSun));
  const aOcc = Math.asin(Math.min(1, occluderRadius / dOcc));

  // No overlap
  if (sep >= aSun + aOcc) {
    return { illumination: 1, obscuration: 0, inUmbra: false, inPenumbra: false, kind: 'none' };
  }

  // Total eclipse (umbra): occluder completely covers solar disk
  if (aOcc >= aSun && sep <= aOcc - aSun) {
    return { illumination: 0, obscuration: 1, inUmbra: true, inPenumbra: false, kind: 'total' };
  }

  // Annular eclipse (antumbra): smaller occluder sits entirely inside solar disk
  if (aSun > aOcc && sep <= aSun - aOcc) {
    const obsc = Math.max(0, Math.min(1, (aOcc * aOcc) / (aSun * aSun)));
    return {
      illumination: 1 - obsc,
      obscuration: obsc,
      inUmbra: false,
      inPenumbra: true,
      kind: 'annular',
    };
  }

  // Partial overlap (penumbra): exact circle-circle intersection area
  const r1 = aSun;
  const r2 = aOcc;
  const d = sep;
  const part1 =
    r1 * r1 * Math.acos(Math.max(-1, Math.min(1, (d * d + r1 * r1 - r2 * r2) / (2 * d * r1))));
  const part2 =
    r2 * r2 * Math.acos(Math.max(-1, Math.min(1, (d * d + r2 * r2 - r1 * r1) / (2 * d * r2))));
  const radical = Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2));
  const overlapArea = part1 + part2 - 0.5 * Math.sqrt(radical);
  const sunArea = Math.PI * r1 * r1;
  const obsc = sunArea > 0 ? Math.max(0, Math.min(1, overlapArea / sunArea)) : 0;

  return {
    illumination: 1 - obsc,
    obscuration: obsc,
    inUmbra: false,
    inPenumbra: obsc > 1e-4,
    kind: obsc > 1e-4 ? 'partial' : 'none',
  };
}
