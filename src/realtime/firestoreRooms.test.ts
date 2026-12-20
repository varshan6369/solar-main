import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CALLSIGN_MAX_LENGTH,
  clampMaxPlayers,
  createFirestoreUsageCounter,
  createPasscodeSalt,
  createPoseQuotaScheduler,
  createThrottledErrorReporter,
  DISPLAY_NAME_PATTERN_SOURCE,
  DISPLAY_NAME_REGEX,
  ensurePeerDocOnVisibilityReturn,
  FIRESTORE_CROWDED_PEER_THRESHOLD,
  FIRESTORE_ERROR_THROTTLE_MS,
  FIRESTORE_HEARTBEAT_MS,
  FIRESTORE_INDEX_FRESH_WINDOW_MS,
  FIRESTORE_INDEX_HEARTBEAT_MS,
  FIRESTORE_PEER_STALE_MS,
  FIRESTORE_POSE_THROTTLE_CROWDED_MS,
  FIRESTORE_POSE_THROTTLE_MS,
  FIRESTORE_REQUEST_TIMEOUT_MS,
  FIRESTORE_TTL_MS,
  FIRESTORE_TTL_REFRESH_MS,
  getEffectivePoseThrottleMs,
  hashRoomPasscode,
  hasSignificantPoseChange,
  isDocExpired,
  isPeerStale,
  isQuotaExceededError,
  isValidDisplayName,
  mapFirestoreErrorMessage,
  normalizeDisplayName,
  POSE_ORIENTATION_THRESHOLD_RAD,
  POSE_POSITION_THRESHOLD_UNITS,
  raceWithTimeout,
  retryCreateWithCodeCollisions,
  ROOM_NAME_MAX_LENGTH,
  sanitizePasscode,
  verifyPasscodeLock,
} from './firestoreSyncUtils.ts';
import { SHIP_HULL_IDS } from '../three/playerSpaceship.ts';
import type { RoomPosePayload } from './roomClient.ts';

describe('FirestoreSyncUtils visible error reporting', () => {
  it('maps permission-denied, resource-exhausted, timeout, and unavailable to plain-language messages', () => {
    const perm = mapFirestoreErrorMessage(
      Object.assign(new Error('PERMISSION_DENIED'), { code: 'permission-denied' }),
      'Position sync failed'
    );
    assert.match(perm, /permission denied/i);

    const quota = mapFirestoreErrorMessage(
      Object.assign(new Error('Resource exhausted'), { code: 'resource-exhausted' }),
      'Chat sync'
    );
    assert.match(quota, /quota reached/i);
    assert.equal(isQuotaExceededError({ code: 'resource-exhausted' }), true);
    assert.equal(isQuotaExceededError({ code: 'unavailable' }), false);

    const timeout = mapFirestoreErrorMessage(
      Object.assign(new Error('deadline-exceeded'), { code: 'deadline-exceeded' }),
      'Create room'
    );
    assert.match(timeout, /timed out/i);

    const unavail = mapFirestoreErrorMessage(
      Object.assign(new Error('Service unavailable'), { code: 'unavailable' }),
      'Room sync'
    );
    assert.match(unavail, /temporarily unavailable/i);
  });

  it('emits at most one alert per 10 seconds for repeated failures and zero alerts on success', () => {
    assert.equal(FIRESTORE_ERROR_THROTTLE_MS, 10_000);
    let now = 100_000;
    const alerts: string[] = [];
    const reporter = createThrottledErrorReporter(
      (msg) => alerts.push(msg),
      FIRESTORE_ERROR_THROTTLE_MS,
      () => now
    );

    assert.equal(alerts.length, 0);
    for (let i = 0; i < 5; i++) {
      reporter.report({ code: 'unavailable', message: 'offline' }, 'Heartbeat sync');
      now += 1500;
    }
    assert.equal(alerts.length, 1);

    now += 10_000;
    const emittedSecond = reporter.report(
      { code: 'permission-denied', message: 'denied' },
      'Position sync'
    );
    assert.equal(emittedSecond, true);
    assert.equal(alerts.length, 2);
    assert.match(alerts[1], /permission denied/i);
  });
});

describe('FirestoreSyncUtils M4 Spark quota constants & presence lifecycle', () => {
  it('exports M4 constants (30s heartbeat, 120s stale, 60s index, 180s window, 24h TTL, 10m refresh, 12s timeout)', () => {
    assert.equal(FIRESTORE_HEARTBEAT_MS, 30_000);
    assert.equal(FIRESTORE_PEER_STALE_MS, 120_000);
    assert.equal(FIRESTORE_INDEX_HEARTBEAT_MS, 60_000);
    assert.equal(FIRESTORE_INDEX_FRESH_WINDOW_MS, 180_000);
    assert.equal(FIRESTORE_TTL_MS, 24 * 60 * 60 * 1000);
    assert.equal(FIRESTORE_TTL_REFRESH_MS, 10 * 60 * 1000);
    assert.equal(FIRESTORE_REQUEST_TIMEOUT_MS, 12_000);
    assert.equal(FIRESTORE_POSE_THROTTLE_MS, 1_000);
    assert.equal(FIRESTORE_POSE_THROTTLE_CROWDED_MS, 2_000);
    assert.equal(FIRESTORE_CROWDED_PEER_THRESHOLD, 5);
    assert.equal(getEffectivePoseThrottleMs(4), 1_000);
    assert.equal(getEffectivePoseThrottleMs(5), 2_000);
  });

  it('evicts peers past 120s stale cutoff and evaluates expiresAt accurately', () => {
    const now = 500_000;
    assert.equal(isPeerStale(now - 119_999, now), false);
    assert.equal(isPeerStale(now - 120_001, now), true);

    assert.equal(isDocExpired(undefined, now), false);
    assert.equal(isDocExpired(now + 1000, now), false);
    assert.equal(isDocExpired(now - 1, now), true);
    assert.equal(isDocExpired({ toMillis: () => now - 50 }, now), true);
    assert.equal(isDocExpired({ seconds: Math.floor((now + 5000) / 1000), nanoseconds: 0 }, now), false);
  });

  it('tracks dev-only usage counter reads/writes cleanly', () => {
    const counter = createFirestoreUsageCounter(() => 1000);
    counter.addReads(3);
    counter.addWrites(2);
    assert.deepEqual(counter.getSnapshot(), { reads: 3, writes: 2, startedAt: 1000 });
    counter.reset();
    assert.deepEqual(counter.getSnapshot(), { reads: 0, writes: 0, startedAt: 1000 });
  });

  it('re-creates peer doc when returning to visible tab with missing doc, refreshes when present, ignores hidden', async () => {
    let recreated = 0;
    let refreshed = 0;

    assert.equal(
      await ensurePeerDocOnVisibilityReturn({
        visibilityState: 'hidden',
        peerExists: async () => false,
        recreatePeerDoc: async () => {
          recreated += 1;
        },
        touchHeartbeat: async () => {
          refreshed += 1;
        },
      }),
      'ignored'
    );
    assert.equal(
      await ensurePeerDocOnVisibilityReturn({
        visibilityState: 'visible',
        peerExists: async () => false,
        recreatePeerDoc: async () => {
          recreated += 1;
        },
        touchHeartbeat: async () => {
          refreshed += 1;
        },
      }),
      'recreated'
    );
    assert.equal(
      await ensurePeerDocOnVisibilityReturn({
        visibilityState: 'visible',
        peerExists: async () => true,
        recreatePeerDoc: async () => {
          recreated += 1;
        },
        touchHeartbeat: async () => {
          refreshed += 1;
        },
      }),
      'refreshed'
    );
    assert.equal(recreated, 1);
    assert.equal(refreshed, 1);
  });
});

describe('FirestoreSyncUtils quota scheduler, timeout & retry', () => {
  const basePose: RoomPosePayload = {
    tier: 'solar',
    targetLabel: 'Earth',
    exoplanetName: null,
    exoplanetMode: null,
    cameraPos: [10, 2, -20],
    cameraTarget: [10, 2, -30],
    shipActive: true,
    shipHull: 'interceptor',
    shipBoosting: false,
  };

  it('suppresses sub-threshold pose changes and triggers on significant movement or rotation', () => {
    const tinyShift: RoomPosePayload = {
      ...basePose,
      cameraPos: [10 + POSE_POSITION_THRESHOLD_UNITS * 0.4, 2, -20],
      cameraTarget: [10 + POSE_POSITION_THRESHOLD_UNITS * 0.4, 2, -30],
    };
    assert.equal(hasSignificantPoseChange(basePose, tinyShift), false);

    const moved: RoomPosePayload = {
      ...basePose,
      cameraPos: [10 + POSE_POSITION_THRESHOLD_UNITS * 1.5, 2, -20],
      cameraTarget: [10 + POSE_POSITION_THRESHOLD_UNITS * 1.5, 2, -30],
    };
    assert.equal(hasSignificantPoseChange(basePose, moved), true);

    const rotated: RoomPosePayload = {
      ...basePose,
      cameraTarget: [
        10 + Math.sin(POSE_ORIENTATION_THRESHOLD_RAD * 2) * 10,
        2,
        -20 - Math.cos(POSE_ORIENTATION_THRESHOLD_RAD * 2) * 10,
      ],
    };
    assert.equal(hasSignificantPoseChange(basePose, rotated), true);
  });

  it('produces zero pose writes and 2 heartbeats over 60 idle seconds, halts on quota exhaustion, and resumes', () => {
    let simNow = 0;
    let poseWrites = 0;
    let heartbeatWrites = 0;

    const scheduler = createPoseQuotaScheduler({
      poseThrottleMs: FIRESTORE_POSE_THROTTLE_MS,
      heartbeatMs: FIRESTORE_HEARTBEAT_MS,
      nowFn: () => simNow,
      onWritePose: () => {
        poseWrites += 1;
      },
      onWriteHeartbeat: () => {
        heartbeatWrites += 1;
      },
    });
    scheduler.setInitialPose(basePose, simNow);

    for (let step = 1; step <= 600; step++) {
      simNow = step * 100;
      const jitter = Math.sin(step) * (POSE_POSITION_THRESHOLD_UNITS * 0.25);
      scheduler.trySendPose({
        ...basePose,
        cameraPos: [10 + jitter, 2, -20],
        cameraTarget: [10 + jitter, 2, -30],
      });
      if (simNow % FIRESTORE_HEARTBEAT_MS === 0) {
        scheduler.tickHeartbeat();
      }
    }

    assert.equal(poseWrites, 0);
    assert.equal(heartbeatWrites, 2);

    // Moving ship produces writes
    for (let s = 1; s <= 3; s++) {
      simNow += 1000;
      scheduler.trySendPose({
        ...basePose,
        cameraPos: [10 + s * 2, 2, -20],
        cameraTarget: [10 + s * 2, 2, -30],
      });
    }
    assert.equal(poseWrites, 3);

    // Quota exhaustion halt latch stops both pose writes and heartbeats
    scheduler.halt();
    assert.equal(scheduler.isHalted(), true);
    simNow += 60_000;
    assert.equal(
      scheduler.trySendPose({ ...basePose, cameraPos: [99, 2, -20], cameraTarget: [99, 2, -30] }),
      'halted'
    );
    assert.equal(scheduler.tickHeartbeat(), false);
    assert.equal(poseWrites, 3);
    assert.equal(heartbeatWrites, 2);

    scheduler.resume();
    assert.equal(scheduler.isHalted(), false);
  });

  it('raceWithTimeout returns timedOut and triggers onLateResolve when slow promise finishes later', async () => {
    let lateValue: string | null = null;
    const fast = await raceWithTimeout(Promise.resolve('ok'), 100);
    assert.deepEqual(fast, { timedOut: false, value: 'ok' });

    let resolveSlow!: (v: string) => void;
    const slowPromise = new Promise<string>((resolve) => {
      resolveSlow = resolve;
    });
    const res = await raceWithTimeout(slowPromise, 15, (v) => {
      lateValue = v;
    });
    assert.equal(res.timedOut, true);
    assert.equal(lateValue, null);
    resolveSlow('ROOM42');
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(lateValue, 'ROOM42');
  });

  it('retryCreateWithCodeCollisions retries up to 3 attempts on collision and aborts immediately on non-collision error', async () => {
    const codes = ['AAA111', 'BBB222', 'CCC333'];
    let idx = 0;
    const out = await retryCreateWithCodeCollisions({
      maxAttempts: 3,
      generateCode: () => codes[idx++],
      attempt: async (code, i) => {
        if (i < 2) throw Object.assign(new Error('collision'), { code: 'collision' });
        return `created:${code}`;
      },
      isCollisionError: (err) => (err as { code?: string }).code === 'collision',
    });
    assert.equal(out.code, 'CCC333');
    assert.equal(out.attempts, 3);
    assert.equal(out.value, 'created:CCC333');

    let attempts = 0;
    await assert.rejects(() =>
      retryCreateWithCodeCollisions({
        maxAttempts: 3,
        generateCode: () => 'ZZZ999',
        attempt: async () => {
          attempts += 1;
          throw new Error('permission-denied');
        },
        isCollisionError: () => false,
      })
    );
    assert.equal(attempts, 1);
  });
});

describe('Unicode normalization & room limits', () => {
  it('preserves accented, Devanagari, and Thai names while stripping zero-width/bidi/control chars', () => {
    assert.equal(normalizeDisplayName('Zoë\u200B  Lab\u202E', ROOM_NAME_MAX_LENGTH), 'Zoë Lab');
    assert.equal(normalizeDisplayName('नमस्ते तारे', CALLSIGN_MAX_LENGTH), 'नमस्ते तारे');
    assert.equal(normalizeDisplayName('สวัสดี', CALLSIGN_MAX_LENGTH), 'สวัสดี');
    assert.equal(isValidDisplayName('Zoë Lab', ROOM_NAME_MAX_LENGTH), true);
    assert.equal(isValidDisplayName('Bad\u200BName', ROOM_NAME_MAX_LENGTH), false);
    assert.equal(isValidDisplayName('Bad<script>', ROOM_NAME_MAX_LENGTH), false);
    assert.equal(DISPLAY_NAME_REGEX.test('नमस्ते'), true);
    assert.equal(clampMaxPlayers(1), 2);
    assert.equal(clampMaxPlayers(99), 16);
    assert.equal(clampMaxPlayers(6), 6);
  });
});

describe('Passcodes, hull drift parity, Unicode regex parity & firestore.rules checks', () => {
  it('verifies correct passcode, wrong passcode, and missing passcode against salted SHA-256 lock hash', async () => {
    const salt = createPasscodeSalt();
    assert.match(salt, /^[a-f0-9]{32}$/);

    const expectedHash = await hashRoomPasscode(salt, 'apollo-11');
    assert.match(expectedHash, /^[a-f0-9]{64}$/);
    assert.equal(await verifyPasscodeLock(salt, expectedHash, '  apollo-11  '), 'allow');
    assert.equal(await verifyPasscodeLock(salt, expectedHash, 'voyager-2'), 'wrong_passcode');
    assert.equal(await verifyPasscodeLock(salt, expectedHash, ''), 'missing_passcode');
    assert.equal(await verifyPasscodeLock(salt, expectedHash, null), 'missing_passcode');
    assert.equal(sanitizePasscode('   '), '');
  });

  it('enforces write-only lock doc, non-filter publicRooms list, denied rooms list, .get() defaults, and membership rules', () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

    // Write-only lock config unreadable by clients & verified via hasValidPasscodeForJoin (fail-closed)
    assert.match(rules, /match \/lock\/\{lockId\}[\s\S]*allow read: if false;/);
    assert.match(rules, /function hasValidPasscodeForJoin\(roomCode, peerData\)/);
    assert.match(rules, /peerData\.joinHash == get\(\/databases\/\$\(database\)\/documents\/rooms\/\$\(roomCode\)\/lock\/config\)\.data\.passcodeHash/);
    assert.match(rules, /isNotExpired\(get\(\/databases\/\$\(database\)\/documents\/rooms\/\$\(roomCode\)\/lock\/config\)\.data\)/);

    // Non-filter publicRooms list rule & denied rooms list rule
    assert.match(rules, /match \/publicRooms\/\{roomCode\}[\s\S]*allow list: if isSignedIn\(\) && resource\.data\.isPublic == true;/);
    assert.match(rules, /match \/rooms\/\{roomCode\}[\s\S]*allow list: if false;/);
    assert.match(rules, /match \/userRooms\/\{userId\}[\s\S]*allow list: if false;/);

    // Atomic capacity & legacy .get() defaults
    assert.match(rules, /resource\.data\.get\('memberCount', 0\) \+ 1/);
    assert.match(rules, /resource\.data\.get\('maxPlayers', 16\)/);
    assert.doesNotMatch(rules, /\?\s*resource\.data/); // no ternary operator in rules

    // Membership checks present across subcollections and room updates
    const membershipMatches = rules.match(/isRoomMember\(roomCode\)/g) ?? [];
    assert.ok(membershipMatches.length >= 12);
    assert.doesNotMatch(rules, /\(isOwner\(peerUid\) \|\| isRoomMember\(roomCode\)\)/);
  });

  it('keeps SHIP_HULL_IDS, firestore.rules shipHull allowlist, and firebase-blueprint.json enum strictly in sync', () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const rulesMatch = rules.match(/data\.shipHull\s+in\s+\[([\s\S]*?)\]/);
    assert.ok(rulesMatch, 'Could not locate "data.shipHull in [...]" allowlist in firestore.rules');
    const rulesHulls = Array.from(rulesMatch[1].matchAll(/'([^']+)'/g), (m) => m[1]);

    const blueprint = JSON.parse(readFileSync(resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')) as {
      entities?: { MultiplayerPeer?: { properties?: { shipHull?: { enum?: string[] } } } };
    };
    const blueprintHulls = blueprint.entities?.MultiplayerPeer?.properties?.shipHull?.enum;
    assert.ok(Array.isArray(blueprintHulls), 'Could not locate MultiplayerPeer.shipHull.enum in firebase-blueprint.json');

    const codeHulls = [...SHIP_HULL_IDS];
    assert.equal(codeHulls.length, 18, `Expected 18 SHIP_HULL_IDS, got ${codeHulls.length}`);
    assert.deepEqual(rulesHulls, codeHulls, 'firestore.rules shipHull allowlist drifted from SHIP_HULL_IDS');
    assert.deepEqual(blueprintHulls, codeHulls, 'firebase-blueprint.json shipHull enum drifted from SHIP_HULL_IDS');
    assert.ok(!(rulesHulls as readonly string[]).includes('voyager1'), 'Legacy voyager1 typo must not exist in rules');
  });

  it('keeps Unicode display-name regex strictly identical across client, firestore.rules, and firebase-blueprint.json', () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const rulesMatch = rules.match(/function isValidDisplayName[\s\S]*?val\.matches\('((?:\\.|[^'\\])*)'\)/);
    assert.ok(rulesMatch, 'Could not locate isValidDisplayName regex in firestore.rules');
    // Unescape single-quoted rules string literal for direct comparison with JS source string
    const unescapedRulesPattern = rulesMatch[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');

    const blueprint = JSON.parse(readFileSync(resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')) as {
      entities?: { MultiplayerRoom?: { properties?: { roomName?: { pattern?: string } } } };
    };
    const blueprintPattern = blueprint.entities?.MultiplayerRoom?.properties?.roomName?.pattern;
    assert.ok(blueprintPattern, 'Could not locate MultiplayerRoom.roomName.pattern in firebase-blueprint.json');

    assert.equal(unescapedRulesPattern, DISPLAY_NAME_PATTERN_SOURCE, 'firestore.rules display-name regex drifted from client');
    assert.equal(blueprintPattern, DISPLAY_NAME_PATTERN_SOURCE, 'firebase-blueprint.json display-name regex drifted from client');
  });
});
