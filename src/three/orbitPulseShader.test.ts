import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import {
  attachOrbitArcLengthAttribute,
  createKeplerianOrbitMaterial,
  isKeplerianOrbitMaterial,
  updateKeplerianOrbitPulse,
} from './orbitPulseShader';

describe('orbitPulseShader', () => {
  it('computes normalized [0..1) arc-length on a closed circle loop', () => {
    const segs = 64;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * 10, 0, Math.sin(a) * 10));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    attachOrbitArcLengthAttribute(geo, true);
    const arc = geo.getAttribute('aArc') as THREE.BufferAttribute;

    assert.equal(arc.count, segs);
    assert.equal(arc.getX(0), 0);
    for (let i = 0; i < segs; i++) {
      const v = arc.getX(i);
      assert.ok(Number.isFinite(v), `arc[${i}] must be finite`);
      assert.ok(v >= 0 && v < 1, `arc[${i}]=${v} must be in [0, 1)`);
      if (i > 0) {
        assert.ok(v > arc.getX(i - 1), `arc must strictly increase at ${i}`);
      }
    }
    assert.ok(Math.abs(arc.getX(segs / 2) - 0.5) < 1e-4);
    geo.dispose();
  });

  it('handles duplicate and non-finite vertices without NaN propagation', () => {
    const positions = new Float32Array([
      0, 0, 0,
      0, 0, 0, // duplicate
      NaN, 0, 0, // non-finite
      10, 0, 0,
      10, 0, 0, // duplicate close
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    attachOrbitArcLengthAttribute(geo, true);
    const arc = geo.getAttribute('aArc') as THREE.BufferAttribute;

    assert.equal(arc.count, 5);
    for (let i = 0; i < arc.count; i++) {
      const v = arc.getX(i);
      assert.ok(Number.isFinite(v), `arc[${i}] must stay finite`);
      assert.ok(v >= 0 && v < 1, `arc[${i}]=${v} must be bounded in [0, 1)`);
    }
    geo.dispose();
  });

  it('creates seam-free NormalBlending orbit material with uFade and clamped bloom', () => {
    const mat = createKeplerianOrbitMaterial({
      color: 0x38bdf8,
      opacity: 0.42,
      fade: 0.75,
      flowSpeed: 0.05,
    });

    assert.ok(isKeplerianOrbitMaterial(mat));
    assert.equal(mat.blending, THREE.NormalBlending);
    assert.equal(mat.transparent, true);
    assert.equal(mat.depthWrite, false);
    assert.equal(mat.opacity, 0.42);
    assert.equal(mat.uniforms.uFade.value, 0.75);
    assert.ok('uDashCount' in mat.uniforms);

    // Ensure wraparound seam strobe fix is present and scalar vArc varying is gone
    assert.ok(mat.vertexShader.includes('varying vec2 vArcVec;'));
    assert.ok(!mat.vertexShader.includes('varying float vArc;'));
    assert.ok(mat.fragmentShader.includes('atan(vArcVec.y, vArcVec.x)'));
    assert.ok(mat.fragmentShader.includes('uFade'));
    assert.ok(mat.fragmentShader.includes('clamp(baseTint * lumGain, vec3(0.0), vec3(0.92))'));

    // Verify drop-in .color and .opacity accessors
    mat.color = new THREE.Color(0xfbbf24);
    assert.ok(mat.uniforms.uColor.value.equals(new THREE.Color(0xfbbf24)));
    mat.opacity = 0.65;
    assert.equal(mat.uniforms.uOpacity.value, 0.65);

    mat.dispose();
  });

  it('updates pulse uniforms safely and respects reducedMotion', () => {
    const mat = createKeplerianOrbitMaterial({ color: '#7dd3fc' });

    updateKeplerianOrbitPulse(mat, 12.5, 1.8, false, -0.25);
    assert.equal(mat.uniforms.uTime.value, 12.5);
    assert.equal(mat.uniforms.uEmphasis.value, 1);
    assert.ok(Math.abs(mat.uniforms.uBodyArc.value - 0.75) < 1e-6);

    updateKeplerianOrbitPulse(mat, 42.0, -0.4, true, 2.3);
    assert.equal(mat.uniforms.uTime.value, 0);
    assert.equal(mat.uniforms.uEmphasis.value, 0);
    assert.ok(Math.abs(mat.uniforms.uBodyArc.value - 0.3) < 1e-6);

    // Non-orbit materials are safely ignored
    const plain = new THREE.LineBasicMaterial({ color: 0xffffff });
    assert.equal(isKeplerianOrbitMaterial(plain), false);
    assert.doesNotThrow(() => updateKeplerianOrbitPulse(plain, 5, 0.5, false, 0.2));

    plain.dispose();
    mat.dispose();
  });
});
