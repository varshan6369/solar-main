import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFiveTierFromSignals,
  classifyGpuTierFromProbe,
  computeHardwareSignature,
  computePercentile95,
  createFrameBudgetMachine,
  createGpuTimerProbe,
  FALLBACK_COOLDOWN_MS,
  frameBudget,
  FRAME_EMA_TARGET_MS,
  FRAME_P95_TARGET_MS,
  type HardwareProbeSignals,
  isSoftwareRendererHint,
  MIN_RENDER_SCALE,
  recordWallClockSample,
} from './frameBudget';

function makeSignals(overrides: Partial<HardwareProbeSignals> = {}): HardwareProbeSignals {
  return {
    webgl2Supported: true,
    maxTextureSize: 8192,
    maxRenderbufferSize: 8192,
    maxSamples: 4,
    maxAnisotropy: 16,
    hasFloatRenderTargets: true,
    screenWidth: 1920,
    screenHeight: 1080,
    devicePixelRatio: 1,
    hardwareConcurrency: 8,
    deviceMemoryGb: 16,
    rendererHint: 'Apple GPU',
    prefersReducedMotion: false,
    saveData: false,
    gpuProbeMs: 1.8,
    ...overrides,
  };
}

test('PR2: software GL hints classify strictly as fallback', () => {
  assert.equal(isSoftwareRendererHint('Google SwiftShader'), true);
  assert.equal(isSoftwareRendererHint('llvmpipe (LLVM 15.0.7, 256 bits)'), true);
  assert.equal(isSoftwareRendererHint('Apple GPU'), false);
  assert.equal(
    classifyGpuTierFromProbe({ probeMs: 1.2, rendererHint: 'SwiftShader', isMobile: false }),
    'fallback'
  );
  assert.equal(
    classifyGpuTierFromProbe({ probeMs: 2.1, rendererHint: 'Apple GPU', isMobile: false }),
    'high'
  );
  assert.equal(
    classifyGpuTierFromProbe({ probeMs: 7.5, rendererHint: 'Apple GPU', isMobile: false }),
    'low-power'
  );
  assert.equal(
    classifyGpuTierFromProbe({ probeMs: 19.0, rendererHint: 'Unknown', isMobile: false }),
    'fallback'
  );
});

test('M2: five-tier hardware probe classifier respects capabilities, preferences, and software GL', () => {
  assert.equal(classifyFiveTierFromSignals(makeSignals()), 'ultra');
  assert.equal(
    classifyFiveTierFromSignals(makeSignals({ rendererHint: 'Google SwiftShader' })),
    'minimal'
  );
  assert.equal(
    classifyFiveTierFromSignals(makeSignals({ webgl2Supported: false })),
    'minimal'
  );
  assert.equal(
    classifyFiveTierFromSignals(makeSignals({ gpuProbeMs: 3.8 })),
    'ultra'
  );
  assert.equal(
    classifyFiveTierFromSignals(makeSignals({ gpuProbeMs: 4.8 })),
    'high'
  );
  assert.equal(
    classifyFiveTierFromSignals(makeSignals({ hardwareConcurrency: 4, deviceMemoryGb: 4 })),
    'medium'
  );
  assert.equal(
    classifyFiveTierFromSignals(makeSignals({ hardwareConcurrency: 2, deviceMemoryGb: 2 })),
    'low'
  );
  assert.equal(
    classifyFiveTierFromSignals(makeSignals({ prefersReducedMotion: true })),
    'medium'
  );
  assert.equal(
    classifyFiveTierFromSignals(makeSignals({ saveData: true })),
    'low'
  );
  assert.equal(
    classifyFiveTierFromSignals(makeSignals({ maxTextureSize: 1024 })),
    'minimal'
  );
});

test('M2: hardware signature is deterministic and tracks coarse capability changes', () => {
  const sigA = computeHardwareSignature(makeSignals());
  const sigB = computeHardwareSignature(makeSignals({ screenWidth: 2560, screenHeight: 1440 }));
  const sigLow = computeHardwareSignature(makeSignals({ hardwareConcurrency: 2, deviceMemoryGb: 2 }));
  const sigSw = computeHardwareSignature(makeSignals({ rendererHint: 'SwiftShader' }));
  assert.equal(sigA, sigB);
  assert.notEqual(sigA, sigLow);
  assert.notEqual(sigA, sigSw);
});

test('PR2: frameBudget targets and p95 percentile math', () => {
  assert.equal(FRAME_EMA_TARGET_MS, 17.5);
  assert.equal(FRAME_P95_TARGET_MS, 20.0);
  const samples = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(computePercentile95(samples), 95);
  assert.equal(typeof frameBudget.cpu.atmosphere, 'number');
  assert.equal(typeof frameBudget.drawCalls, 'number');
});

test('M2: governor lowers renderScale down to 0.6 first before stepping down quality tier', () => {
  const m = createFrameBudgetMachine('high');
  let now = 1000;
  let sawScaleDropBeforeTierDrop = false;
  let steppedDownTier = false;
  const seenScales: number[] = [];

  for (let i = 0; i < 400; i++) {
    now += 32;
    const res = recordWallClockSample(m, 32, now, false);
    if (res.scaleChanged && res.nextQualityTier === 'high') {
      sawScaleDropBeforeTierDrop = true;
      seenScales.push(res.nextRenderScale);
    }
    if (res.changed && res.nextQualityTier === 'medium') {
      steppedDownTier = true;
      assert.equal(
        res.prevRenderScale,
        MIN_RENDER_SCALE,
        `expected renderScale to reach ${MIN_RENDER_SCALE} before dropping from high to medium`
      );
      break;
    }
  }

  assert.equal(sawScaleDropBeforeTierDrop, true);
  assert.ok(seenScales.includes(MIN_RENDER_SCALE), `expected renderScale to hit ${MIN_RENDER_SCALE}, saw ${seenScales}`);
  assert.equal(steppedDownTier, true);
  assert.equal(m.qualityTier, 'medium');
  assert.equal(m.tier, 'low-power');

  // Feed fast 10ms frames DURING the 10s cooldown lock -> must NOT step back up yet
  const cooldownEnd = m.cooldownUntilMs;
  assert.equal(cooldownEnd - now <= FALLBACK_COOLDOWN_MS && cooldownEnd > now, true);
  while (now + 10 < cooldownEnd) {
    now += 10;
    recordWallClockSample(m, 10, now, false);
    assert.equal(m.qualityTier, 'medium', 'Must remain locked during 10s cooldown');
  }

  // After cooldown expires + sustained 10s 60 Hz headroom (16.67ms, p95 < 18, max < 25), step-up back to high is allowed
  let steppedBackUp = false;
  for (let i = 0; i < 900; i++) {
    now += 16.67;
    const res = recordWallClockSample(m, 16.67, now, false);
    if (res.changed && res.nextQualityTier === 'high') {
      steppedBackUp = true;
      break;
    }
  }
  assert.equal(steppedBackUp, true);
  assert.equal(m.qualityTier, 'high');
  assert.equal(m.tier, 'high');
});

test('PR2: 60 Hz step-up resets when a >=25ms spike occurs inside the recovery window', () => {
  const m = createFrameBudgetMachine('medium');
  m.cooldownUntilMs = 0;
  let now = 5_000;
  for (let i = 0; i < 200; i++) {
    now += 16.67;
    recordWallClockSample(m, 16.67, now, false);
  }
  assert.ok(m.fastAccumMs > 0);
  now += 26;
  recordWallClockSample(m, 26, now, false);
  assert.equal(m.fastAccumMs, 0);
  assert.equal(m.qualityTier, 'medium');
});

test('PR2: EXT_disjoint_timer_query_webgl2 probe degrades gracefully when null/unsupported', () => {
  const probe = createGpuTimerProbe(null);
  assert.equal(probe.supported, false);
  probe.beginFrame();
  probe.endFrame();
  assert.equal(probe.pollMs(), null);
  probe.dispose();
});
