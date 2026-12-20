import test from 'node:test';
import assert from 'node:assert/strict';
import { compute67pPerihelionJd, EVENT_TIMELINE_ITEMS } from './eventTimeline';
import { PR5_SMALL_BODIES } from './missionsPr5';

test('EVENT_TIMELINE_ITEMS are sorted chronologically with valid JDs', () => {
  assert.ok(EVENT_TIMELINE_ITEMS.length >= 6);
  for (let i = 0; i < EVENT_TIMELINE_ITEMS.length; i++) {
    const ev = EVENT_TIMELINE_ITEMS[i];
    assert.ok(Number.isFinite(ev.epochJd));
    assert.ok(ev.label.length > 0 && ev.shortLabel.length > 0 && ev.dateLabel.length > 0);
    if (i > 0) {
      assert.ok(
        ev.epochJd >= EVENT_TIMELINE_ITEMS[i - 1].epochJd,
        `Expected ${ev.id} to be ordered after ${EVENT_TIMELINE_ITEMS[i - 1].id}`
      );
    }
  }
});

test('Europa Clipper arrival event matches verified April 11, 2030 epoch', () => {
  const joi = EVENT_TIMELINE_ITEMS.find((e) => e.id === 'europa-clipper-joi-2030');
  assert.ok(joi);
  assert.equal(joi.dateLabel, 'Apr 11, 2030');
  assert.equal(joi.epochJd, 2462602.5);
  assert.match(joi.summary, /49 Europa flybys/);
});

test('compute67pPerihelionJd returns a mean anomaly near 0 degrees', () => {
  const afterJd = 2461041.5;
  const periJd = compute67pPerihelionJd(afterJd);
  assert.ok(periJd >= afterJd);
  const spec = PR5_SMALL_BODIES['67p'];
  const nDegPerDay = 360 / (spec.orbitalPeriodYears * 365.25);
  const meanAnomaly = (((spec.meanAnomalyEpochDeg + nDegPerDay * (periJd - 2451545.0)) % 360) + 360) % 360;
  const distFromZero = Math.min(meanAnomaly, 360 - meanAnomaly);
  assert.ok(distFromZero < 0.01, `Expected mean anomaly near 0°, got ${meanAnomaly}`);
});
