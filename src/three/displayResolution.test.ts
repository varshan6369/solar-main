import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeBloomBufferSize,
  computeShadowMapSpec,
  computeTargetPixelRatio,
  DESKTOP_720P_MAX_PIXELS,
  DESKTOP_1080P_MAX_PIXELS,
  DESKTOP_1440P_MAX_PIXELS,
  DESKTOP_4K_MAX_PIXELS,
  DESKTOP_MAX_DPR,
  detectIsMobileDevice,
  evaluateFourKSupport,
} from './displayResolution';

test('detectIsMobileDevice excludes desktop PCs and catches phones, tablets, and iPadOS desktop mode', () => {
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0), false);
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (X11; Linux x86_64)', 'Linux x86_64', 0), false);
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', 'MacIntel', 0), false);

  assert.equal(detectIsMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', 'iPhone', 5), true);
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Linux armv8l', 5), true);
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5), true);
});

test('software WebGL respects renderScale and DPR is governed strictly by capability tier without UA gating', () => {
  assert.equal(
    computeTargetPixelRatio({
      cssWidth: 1920,
      cssHeight: 1080,
      devicePixelRatio: 2,
      isMobileDevice: false,
      isSoftwareGl: true,
      gpuTier: 'high',
      maxRenderDim: 8192,
    }),
    1
  );

  assert.equal(
    computeTargetPixelRatio({
      cssWidth: 1920,
      cssHeight: 1080,
      devicePixelRatio: 2,
      isSoftwareGl: true,
      gpuTier: 'minimal',
      renderScale: 0.6,
      maxRenderDim: 8192,
    }),
    0.6
  );

  // High-tier viewport scales strictly by capability ceiling (DESKTOP_MAX_DPR), regardless of mobile UA flag
  assert.equal(
    computeTargetPixelRatio({
      cssWidth: 390,
      cssHeight: 844,
      devicePixelRatio: 3,
      isMobileDevice: true,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 4096,
    }),
    DESKTOP_MAX_DPR
  );

  // Medium and low tiers cap DPR progressively and apply renderScale
  assert.equal(
    computeTargetPixelRatio({
      cssWidth: 1920,
      cssHeight: 1080,
      devicePixelRatio: 2,
      isSoftwareGl: false,
      gpuTier: 'medium',
      renderScale: 0.9,
      maxRenderDim: 8192,
    }),
    1.35
  );
  assert.equal(
    computeTargetPixelRatio({
      cssWidth: 1920,
      cssHeight: 1080,
      devicePixelRatio: 2,
      isSoftwareGl: false,
      gpuTier: 'low',
      renderScale: 0.78,
      maxRenderDim: 8192,
    }),
    0.897
  );
});

test('desktop PCs with high-tier GPUs scale up to 2.0 DPR and stay within 4K pixel budget', () => {
  assert.equal(DESKTOP_MAX_DPR, 2.0);
  const cases = [
    { w: 1920, h: 1080, dpr: 1, expectedW: 3840, expectedH: 2160 },
    { w: 2560, h: 1440, dpr: 1, expectedW: 3840, expectedH: 2160 },
    { w: 3840, h: 2160, dpr: 1, expectedW: 3840, expectedH: 2160 },
    { w: 2560, h: 1440, dpr: 1.5, expectedW: 3840, expectedH: 2160 },
    { w: 1920, h: 1080, dpr: 2, expectedW: 3840, expectedH: 2160 },
    { w: 1536, h: 864, dpr: 2.5, expectedW: 3072, expectedH: 1728 },
  ];

  for (const c of cases) {
    const pr = computeTargetPixelRatio({
      cssWidth: c.w,
      cssHeight: c.h,
      devicePixelRatio: c.dpr,
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 8192,
    });
    assert.ok(pr <= 2.0, `${c.w}x${c.h}@${c.dpr}: DPR ${pr} exceeded 2.0 cap`);
    assert.ok(Math.abs(c.w * pr - c.expectedW) <= 2, `${c.w}x${c.h}@${c.dpr}: got width ${c.w * pr}`);
    assert.ok(Math.abs(c.h * pr - c.expectedH) <= 2, `${c.w}x${c.h}@${c.dpr}: got height ${c.h * pr}`);
  }

  // 5K Retina Mac/PC monitor stays clamped within 4K physical pixel budget
  const pr5k = computeTargetPixelRatio({
    cssWidth: 2560,
    cssHeight: 1440,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 16384,
  });
  assert.ok(2560 * pr5k * (1440 * pr5k) <= DESKTOP_4K_MAX_PIXELS + 100);

  // Respects lower hardware MAX_RENDERBUFFER_SIZE limit
  const prLimited = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 2048,
  });
  assert.ok(1920 * prLimited <= 2048 + 0.01);
});

test('low-power desktop PCs do not force supersampling above native DPR', () => {
  assert.ok(
    computeTargetPixelRatio({
      cssWidth: 1920,
      cssHeight: 1080,
      devicePixelRatio: 1,
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'low-power',
      maxRenderDim: 8192,
    }) <= 1
  );
});

test('bloom buffer scales cleanly across capability tiers without UA gating', () => {
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 2, 'ultra'), { width: 1920, height: 1080 });
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 2, 'high'), { width: 1920, height: 1080 });
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 1, 'medium'), { width: 720, height: 405 });
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 1, 'low'), { width: 640, height: 360 });
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 0.85, 'minimal'), { width: 576, height: 324 });
  // Legacy boolean/tier signature remains supported
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 2, false, 0), { width: 1920, height: 1080 });
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 1, false, 1), { width: 720, height: 405 });
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 0.85, false, 2), { width: 576, height: 324 });
});

test('shadow map precision scales strictly from capability tier and resolution preset', () => {
  const high = computeShadowMapSpec(false, false, 'high');
  assert.equal(high.enabled, true);
  assert.equal(high.mapSize, 2048);
  assert.ok(Math.abs(high.bias) < 0.0005);
  assert.ok(high.normalBias < 0.025);

  // Legacy mobile flag no longer throttles shadows on high-tier GPUs
  const highMobileFlag = computeShadowMapSpec(true, false, 'high');
  assert.equal(highMobileFlag.enabled, true);
  assert.equal(highMobileFlag.mapSize, 2048);

  const medium = computeShadowMapSpec(false, false, 'medium');
  assert.equal(medium.enabled, true);
  assert.equal(medium.mapSize, 1024);

  const low = computeShadowMapSpec(false, false, 'low');
  assert.equal(low.enabled, false);

  const minimal = computeShadowMapSpec(false, false, 'minimal');
  assert.equal(minimal.enabled, false);

  const swGl = computeShadowMapSpec(false, true, 'high');
  assert.equal(swGl.enabled, false);
  assert.equal(swGl.mapSize, 0);

  const preset720p = computeShadowMapSpec(false, false, 'high', '720p');
  assert.equal(preset720p.enabled, true);
  assert.equal(preset720p.mapSize, 1024);

  const preset4k = computeShadowMapSpec(false, false, 'high', '4k');
  assert.equal(preset4k.enabled, true);
  assert.equal(preset4k.mapSize, 2048);
});

test('evaluateFourKSupport unlocks 4K whenever WebGL maxRenderDim >= 3840px and gates only on physical WebGL buffer limits', () => {
  const eligible = evaluateFourKSupport({
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    hardwareConcurrency: 8,
    deviceMemoryGb: 16,
    saveData: false,
  });
  assert.equal(eligible.supported, true);

  // Capable hardware with mobile UA flag is unlocked
  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: true,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 8192,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
    }).supported,
    true
  );

  // Low RAM, low CPU core count (e.g. Firefox RFP / VMs), and Data Saver remain unlocked for explicit 4K opt-in
  const lowRam = evaluateFourKSupport({
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    hardwareConcurrency: 8,
    deviceMemoryGb: 2,
  });
  assert.equal(lowRam.supported, true);
  assert.match(lowRam.reason, /reduced-spec/i);

  const lowCpu = evaluateFourKSupport({
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    hardwareConcurrency: 2,
    deviceMemoryGb: 16,
  });
  assert.equal(lowCpu.supported, true);

  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 8192,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
      saveData: true,
    }).supported,
    true
  );

  // Physical WebGL driver limit below 3840px is the hard gate for 4K
  const belowLimit = evaluateFourKSupport({
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 2048,
    hardwareConcurrency: 8,
    deviceMemoryGb: 16,
  });
  assert.equal(belowLimit.supported, false);
  assert.match(belowLimit.reason, /3840px/);

  // Software GL and minimal tier remain unlocked with FPS advisory when maxRenderDim >= 3840
  const swGl = evaluateFourKSupport({
    isMobileDevice: false,
    isSoftwareGl: true,
    gpuTier: 'high',
    maxRenderDim: 8192,
    hardwareConcurrency: 8,
    deviceMemoryGb: 16,
  });
  assert.equal(swGl.supported, true);
  assert.match(swGl.reason, /software\/minimal/i);

  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'fallback',
      qualityTier: 'minimal',
      maxRenderDim: 8192,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
    }).supported,
    true
  );

  // Real hardware GPU with noisy cold-start 'low-power' probe still unlocks 4K button
  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'low-power',
      maxRenderDim: 8192,
      hardwareConcurrency: 8,
      deviceMemoryGb: 8,
    }).supported,
    true
  );
});

test('resolutionPreset honors explicit 4K across all capable buffers while keeping Auto conservative on low-spec/software WebGL', () => {
  const highSpecs = { hardwareConcurrency: 12, deviceMemoryGb: 16, saveData: false };
  const lowSpecs = { hardwareConcurrency: 2, deviceMemoryGb: 2, saveData: false };

  const pr720 = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '720p',
    systemSpecs: highSpecs,
  });
  assert.ok(1920 * pr720 * (1080 * pr720) <= DESKTOP_720P_MAX_PIXELS + 100);

  const pr1080 = computeTargetPixelRatio({
    cssWidth: 2560,
    cssHeight: 1440,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '1080p',
    systemSpecs: highSpecs,
  });
  assert.ok(Math.abs(2560 * pr1080 * (1440 * pr1080) - DESKTOP_1080P_MAX_PIXELS) < 5000);

  const pr1440 = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '1440p',
    systemSpecs: highSpecs,
  });
  assert.ok(Math.abs(1920 * pr1440 * (1080 * pr1440) - DESKTOP_1440P_MAX_PIXELS) < 5000);

  const pr4k = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '4k',
    systemSpecs: highSpecs,
  });
  assert.equal(pr4k, 2.0);
  assert.ok(1920 * pr4k * (1080 * pr4k) <= DESKTOP_4K_MAX_PIXELS + 100);

  // Explicit '4k' on low-spec PC, minimal tier, or software WebGL honors user choice when maxRenderDim >= 3840
  const pr4kLow = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '4k',
    systemSpecs: lowSpecs,
  });
  assert.equal(pr4kLow, 2.0);

  const pr4kSw = computeTargetPixelRatio({
    cssWidth: 1440,
    cssHeight: 900,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: true,
    gpuTier: 'minimal',
    renderScale: 0.6,
    maxRenderDim: 8192,
    resolutionPreset: '4k',
    systemSpecs: lowSpecs,
  });
  assert.ok(pr4kSw > 2.5, `Expected explicit 4K on software GL 1440x900 > 2.5x, got ${pr4kSw}`);

  // When WebGL driver maxRenderDim < 3840, 4K clamps safely below driver limit
  const pr4kDimLimited = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 2560,
    resolutionPreset: '4k',
    systemSpecs: highSpecs,
  });
  assert.ok(1920 * pr4kDimLimited <= 2560 + 0.01);

  // 'auto' on low-spec PC does not supersample above native DPR
  const prAutoLow = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: 'auto',
    systemSpecs: lowSpecs,
  });
  assert.equal(prAutoLow, 1);

  // Explicit '4k' on desktop PC with noisy 'low-power' probe still reaches 4K at 2.0 DPR
  const pr4kProbeLow = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'low-power',
    maxRenderDim: 8192,
    resolutionPreset: '4k',
    systemSpecs: highSpecs,
  });
  assert.equal(pr4kProbeLow, 2.0);
  const shadow4kProbeLow = computeShadowMapSpec(false, false, 'low-power', '4k');
  assert.equal(shadow4kProbeLow.enabled, true);
  assert.equal(shadow4kProbeLow.mapSize, 2048);

  // Explicit '4k' on 1440x900 and 1280x720 viewports scales DPR up to 4.0 to reach true 8.29 MP 4K
  const pr4k1440x900 = computeTargetPixelRatio({
    cssWidth: 1440,
    cssHeight: 900,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '4k',
    systemSpecs: highSpecs,
  });
  assert.ok(pr4k1440x900 > 2.5, `Expected 1440x900 4K DPR > 2.5, got ${pr4k1440x900}`);
  const px1440x900 = Math.round(1440 * pr4k1440x900) * Math.round(900 * pr4k1440x900);
  assert.ok(Math.abs(px1440x900 - DESKTOP_4K_MAX_PIXELS) < 15000);

  const pr4k1280x720 = computeTargetPixelRatio({
    cssWidth: 1280,
    cssHeight: 720,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '4k',
    systemSpecs: highSpecs,
  });
  assert.equal(pr4k1280x720, 3.0);
  assert.equal(1280 * pr4k1280x720, 3840);
  assert.equal(720 * pr4k1280x720, 2160);
});
