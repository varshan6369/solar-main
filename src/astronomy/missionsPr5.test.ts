import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  computeEuropaClipperCruiseState,
  computeSmallBodyScenePos,
  latLonToSpherePos,
  PR5_MISSIONS,
  PR5_SMALL_BODIES,
} from './missionsPr5';

test('PR5: verified orbital elements & rotation parameters for 67P and Itokawa', () => {
  const c67p = PR5_SMALL_BODIES['67p'];
  assert.equal(c67p.semiMajorAxisAU, 3.463);
  assert.equal(c67p.eccentricity, 0.641);
  assert.equal(c67p.inclinationDeg, 7.04);
  assert.equal(c67p.orbitalPeriodYears, 6.44);
  assert.equal(c67p.rotationPeriodHours, 12.4);
  assert.equal(c67p.axialTiltDeg, 52.0);

  const ito = PR5_SMALL_BODIES.itokawa;
  assert.equal(ito.semiMajorAxisAU, 1.324);
  assert.equal(ito.eccentricity, 0.28);
  assert.equal(ito.inclinationDeg, 1.62);
  assert.equal(ito.rotationPeriodHours, 12.132);
  assert.equal(ito.axialTiltDeg, -89.0);

  const p67 = computeSmallBodyScenePos('67p', 2461385.5);
  const pIto = computeSmallBodyScenePos('itokawa', 2461385.5);
  assert.ok(p67.every(Number.isFinite));
  assert.ok(pIto.every(Number.isFinite));
});

test('PR5: Europa Clipper cruise state (Dec 2026) and Perseverance Jezero pin', () => {
  const clipper = PR5_MISSIONS['europa-clipper'];
  assert.equal(clipper.statusLabel, 'In cruise · Arrives Jupiter April 11, 2030');
  assert.equal(clipper.trajectoryDisclosure, 'Planned 2030+ tour (49 Europa flybys)');
  // Dec 11, 2026 is JD ~2461385.5 (post–Dec 3, 2026 EGA)
  const cruise = computeEuropaClipperCruiseState(2461385.5);
  assert.equal(cruise.statusLabel, 'In cruise · Arrives Jupiter April 11, 2030');
  assert.ok(cruise.estimatedAuFromSun > 1.0 && cruise.estimatedAuFromSun < 1.2);

  const persy = PR5_MISSIONS.perseverance;
  assert.equal(persy.statusLabel, 'Jezero Crater — Octavia E. Butler Landing Site');
  assert.equal(persy.landingCoords?.latDeg, 18.4447);
  assert.equal(persy.landingCoords?.lonDeg, 77.4508);
  const pos = latLonToSpherePos(18.4447, 77.4508, 1.0);
  assert.ok(Math.abs(Math.hypot(...pos) - 1.0) < 1e-6);
});

test('PR4/PR5: measured lazy payload assets exist, have valid magic headers, and stay inside size budgets', () => {
  const glbs = [
    'public/models/europa_clipper.glb',
    'public/models/perseverance.glb',
    'public/models/67p.glb',
    'public/models/itokawa.glb',
  ];
  let totalBytes = 0;
  for (const p of glbs) {
    const buf = fs.readFileSync(p);
    assert.ok(buf.length > 1000 && buf.length < 400 * 1024, `${p} must be < 400 KB (got ${buf.length})`);
    assert.equal(buf.readUInt32LE(0), 0x46546c67, `${p} must have glTF magic`);
    assert.equal(buf.readUInt32LE(4), 2, `${p} must be glTF v2`);
    totalBytes += buf.length;
  }

  const exr = fs.readFileSync('public/textures/svs_milkyway_1k.exr');
  assert.equal(exr.readUInt32LE(0), 20000630, 'EXR magic must match 20000630');
  assert.ok(exr.length < 3 * 1024 * 1024, '1K EXR must be < 3 MB');
  totalBytes += exr.length;

  for (const pngPath of ['public/textures/mars_mola_2k_rg8.png', 'public/textures/moon_lola_2k_rg8.png']) {
    const png = fs.readFileSync(pngPath);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 2048, `${pngPath} width must be 2048`);
    assert.equal(png.readUInt32BE(20), 1024, `${pngPath} height must be 1024`);
    totalBytes += png.length;
  }

  // Combined optional lazy payload must stay well under 9 MB ceiling
  assert.ok(totalBytes <= 9 * 1024 * 1024, `Total lazy payload ${totalBytes} exceeds 9 MB ceiling`);
});

test('PR5: mission and small-body labels contain no Cyrillic homoglyphs', () => {
  const cyrillicRe = /[\u0400-\u04FF]/;
  for (const m of Object.values(PR5_MISSIONS)) {
    const text = `${m.name} ${m.operator} ${m.statusLabel} ${m.trajectoryDisclosure}`;
    assert.ok(!cyrillicRe.test(text), `Mission ${m.id} contains unexpected Cyrillic characters`);
    assert.ok(/^[\x20-\x7E·–—°]+$/.test(text), `Mission ${m.id} contains unexpected non-ASCII glyph in: ${text}`);
  }
  for (const b of Object.values(PR5_SMALL_BODIES)) {
    const text = `${b.name} ${b.classification}`;
    assert.ok(!cyrillicRe.test(text), `Small body ${b.id} contains unexpected Cyrillic characters`);
  }
});
