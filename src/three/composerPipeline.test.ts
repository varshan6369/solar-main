import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeAdaptiveHdrSamples,
  computeBoundedBloomSize,
  computeSolarFlareDprMetrics,
  FOUR_K_MSAA_PIXEL_THRESHOLD,
  MAX_BLOOM_MIP_BASE_PIXELS,
  QHD_MSAA_PIXEL_THRESHOLD,
  shouldSkipTargetResize,
} from './composerPipeline';

test('computeAdaptiveHdrSamples disables MSAA at 4K and caps 1440p cleanly', () => {
  // <= 1080p retains full requested samples up to hardware max
  assert.equal(computeAdaptiveHdrSamples(1920, 1080, 4, 4), 4);
  assert.equal(computeAdaptiveHdrSamples(1440, 900, 4, 4), 4);
  assert.equal(computeAdaptiveHdrSamples(1280, 720, 2, 4), 2);

  // 1440p caps at 2x MSAA to cut FBO bandwidth in half
  assert.equal(2560 * 1440 >= QHD_MSAA_PIXEL_THRESHOLD, true);
  assert.equal(computeAdaptiveHdrSamples(2560, 1440, 4, 4), 2);
  assert.equal(computeAdaptiveHdrSamples(2560, 1440, 1, 4), 1);

  // True 4K and 1440x900@2.53x (3644x2278) disable HDR MSAA completely (0)
  assert.equal(3840 * 2160 >= FOUR_K_MSAA_PIXEL_THRESHOLD, true);
  assert.equal(computeAdaptiveHdrSamples(3840, 2160, 4, 4), 0);
  assert.equal(computeAdaptiveHdrSamples(3644, 2278, 4, 4), 0);
  assert.equal(computeAdaptiveHdrSamples(1920, 1080, 0, 4), 0);
});

test('computeBoundedBloomSize keeps mip base <= 1280x720 pixel budget while preserving aspect ratio', () => {
  const fhd = computeBoundedBloomSize(1920, 1080);
  assert.equal(fhd.width * fhd.height <= MAX_BLOOM_MIP_BASE_PIXELS + 1500, true);
  assert.ok(Math.abs(fhd.width / fhd.height - 16 / 9) < 0.01);

  const uhd = computeBoundedBloomSize(3840, 2160);
  assert.equal(uhd.width, 1280);
  assert.equal(uhd.height, 720);

  const sd = computeBoundedBloomSize(800, 600);
  assert.deepEqual(sd, { width: 800, height: 600 });
});

test('shouldSkipTargetResize returns true only when width, height, and samples match identically', () => {
  assert.equal(shouldSkipTargetResize(3840, 2160, 0, 3840, 2160, 0), true);
  assert.equal(shouldSkipTargetResize(3840, 2160, 4, 3840, 2160, 0), false);
  assert.equal(shouldSkipTargetResize(2880, 1800, 0, 3644, 2278, 0), false);
});

test('computeSolarFlareDprMetrics bounds flare sprite radius and normalizes additive luminance at 4K', () => {
  const hd = computeSolarFlareDprMetrics(1);
  assert.equal(hd.pointSizeCap, 13.5);
  assert.equal(hd.luminanceScale, 1);

  const uhd = computeSolarFlareDprMetrics(2.53);
  assert.equal(uhd.pointSizeCap, 27);
  assert.equal(uhd.luminanceScale < 0.72, true);
  assert.equal(uhd.luminanceScale > 0.55, true);
});
