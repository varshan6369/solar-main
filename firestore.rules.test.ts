/**
 * M6 — Firestore Security Rules Emulator Test Suite
 *
 * Covers the full v11 §9 matrix (11 scenarios):
 *   1. Room create (valid, invalid display name, userRooms 1-room limit, expired pointer bypass)
 *   2. Atomic join (2-doc tx, missing room, expired room)
 *   3. Full room rejection (memberCount == maxPlayers)
 *   4. Passcode protection (correct hash, wrong hash, missing lock doc, expired lock doc)
 *   5. Ship hull allowlist (all 18 SHIP_HULL_IDS allowed; legacy voyager1 & junk rejected)
 *   6. Ownership, publicRooms directory mutations & host migration handoff
 *   7. Host reconciliation & stale-peer prune (> 2m)
 *   8. Listing rules (rooms list denied; publicRooms exact client query allowed)
 *   9. Legacy docs missing memberCount/maxPlayers/expiresAt still work via .get() defaults
 *  10. Unicode display names (Zoë, Devanagari, Thai allowed; zero-width/bidi/HTML rejected)
 *  11. Join / leave transaction access-call budget sanity check
 *
 * Run on a machine with Java 11+ and firebase-tools:
 *   firebase emulators:exec --only firestore "npm run test:rules"
 */
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { SHIP_HULL_IDS } from './src/three/playerSpaceship.ts';

const PROJECT_ID = 'helios-rules-test';
const FUTURE_TS = () => Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
const PAST_TS = () => Timestamp.fromMillis(Date.now() - 60_000);
const VALID_HASH = 'a'.repeat(64);
const WRONG_HASH = 'b'.repeat(64);

function makeRoomDoc(code: string, hostUid: string, overrides: Record<string, unknown> = {}) {
  return {
    roomCode: code,
    hostUid,
    roomName: 'Helios Observatory',
    isPublic: true,
    maxPlayers: 4,
    memberCount: 1,
    leaderPeerId: hostUid,
    presenterLocked: false,
    laserActive: false,
    updatedAt: Date.now(),
    expiresAt: FUTURE_TS(),
    ...overrides,
  };
}

function makePeerDoc(uid: string, overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    uid,
    callsign: 'Explorer',
    color: '#38bdf8',
    tier: 'solar',
    targetLabel: 'Earth',
    shipActive: true,
    shipHull: 'interceptor',
    shipBoosting: false,
    joinedAt: now,
    lastSeenAt: Timestamp.fromMillis(now),
    expiresAt: FUTURE_TS(),
    ...overrides,
  };
}

function makePublicRoomDoc(code: string, hostUid: string, overrides: Record<string, unknown> = {}) {
  return {
    roomCode: code,
    roomName: 'Helios Observatory',
    hostUid,
    hostCallsign: 'Explorer',
    isPublic: true,
    passcodeProtected: false,
    memberCount: 1,
    maxPlayers: 4,
    updatedAt: Timestamp.fromMillis(Date.now()),
    expiresAt: FUTURE_TS(),
    ...overrides,
  };
}

function makeUserRoomDoc(code: string, overrides: Record<string, unknown> = {}) {
  const now = Timestamp.fromMillis(Date.now());
  return {
    roomCode: code,
    createdAt: now,
    updatedAt: now,
    expiresAt: FUTURE_TS(),
    ...overrides,
  };
}

let testEnv: RulesTestEnvironment;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

after(async () => {
  await testEnv.cleanup();
});

describe('Firestore Rules Matrix (M6 / v11 §9)', () => {
  it('1. Create room: valid succeeds, invalid roomName fails, 2nd active room blocked, expired userRooms pointer bypassed', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();

    // Valid atomic create (room + peer + publicRooms + userRooms)
    await assertSucceeds(
      runTransaction(alice, async (tx) => {
        tx.set(doc(alice, 'rooms/ALPHA1'), makeRoomDoc('ALPHA1', 'alice'));
        tx.set(doc(alice, 'rooms/ALPHA1/peers/alice'), makePeerDoc('alice'));
        tx.set(doc(alice, 'publicRooms/ALPHA1'), makePublicRoomDoc('ALPHA1', 'alice'));
        tx.set(doc(alice, 'userRooms/alice'), makeUserRoomDoc('ALPHA1'));
      })
    );

    // Invalid display name rejected
    await assertFails(
      setDoc(doc(alice, 'rooms/BADNM1'), makeRoomDoc('BADNM1', 'alice', { roomName: 'Bad<script>' }))
    );

    // Second active hosted room denied because userRooms/alice points to unexpired ALPHA1
    await assertFails(
      runTransaction(alice, async (tx) => {
        tx.set(doc(alice, 'rooms/ALPHA2'), makeRoomDoc('ALPHA2', 'alice'));
        tx.set(doc(alice, 'rooms/ALPHA2/peers/alice'), makePeerDoc('alice'));
      })
    );

    // Expired userRooms pointer bypassed cleanly
    const bob = testEnv.authenticatedContext('bob').firestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, 'userRooms/bob'), makeUserRoomDoc('OLD999', { expiresAt: PAST_TS() }));
    });
    await assertSucceeds(
      runTransaction(bob, async (tx) => {
        tx.set(doc(bob, 'rooms/BOB101'), makeRoomDoc('BOB101', 'bob'));
        tx.set(doc(bob, 'rooms/BOB101/peers/bob'), makePeerDoc('bob'));
        tx.set(doc(bob, 'userRooms/bob'), makeUserRoomDoc('BOB101'));
      })
    );
  });

  it('2. Atomic join: 2-doc tx succeeds; missing or expired room fails', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'rooms/JOIN01'), makeRoomDoc('JOIN01', 'host1', { memberCount: 1, maxPlayers: 4 }));
      await setDoc(doc(db, 'rooms/JOIN01/peers/host1'), makePeerDoc('host1'));
      await setDoc(doc(db, 'rooms/EXPR01'), makeRoomDoc('EXPR01', 'host1', { expiresAt: PAST_TS() }));
    });

    const guest = testEnv.authenticatedContext('guest1').firestore();
    await assertSucceeds(
      runTransaction(guest, async (tx) => {
        tx.set(doc(guest, 'rooms/JOIN01/peers/guest1'), makePeerDoc('guest1'));
        tx.update(doc(guest, 'rooms/JOIN01'), { memberCount: 2, updatedAt: Date.now() });
      })
    );

    // Missing room fails
    await assertFails(
      setDoc(doc(guest, 'rooms/NOPE99/peers/guest1'), makePeerDoc('guest1'))
    );

    // Expired room fails
    await assertFails(
      runTransaction(guest, async (tx) => {
        tx.set(doc(guest, 'rooms/EXPR01/peers/guest1'), makePeerDoc('guest1'));
        tx.update(doc(guest, 'rooms/EXPR01'), { memberCount: 2, updatedAt: Date.now() });
      })
    );
  });

  it('3. Full room denies new join when memberCount == maxPlayers', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'rooms/FULL01'), makeRoomDoc('FULL01', 'host1', { memberCount: 2, maxPlayers: 2 }));
      await setDoc(doc(db, 'rooms/FULL01/peers/host1'), makePeerDoc('host1'));
      await setDoc(doc(db, 'rooms/FULL01/peers/p2'), makePeerDoc('p2'));
    });

    const late = testEnv.authenticatedContext('p3').firestore();
    await assertFails(
      runTransaction(late, async (tx) => {
        tx.set(doc(late, 'rooms/FULL01/peers/p3'), makePeerDoc('p3'));
        tx.update(doc(late, 'rooms/FULL01'), { memberCount: 3, updatedAt: Date.now() });
      })
    );
  });

  it('4. Passcode protection fails closed on wrong hash, missing lock, or expired lock', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, 'rooms/LOCK01'),
        makeRoomDoc('LOCK01', 'host1', { passcodeProtected: true, passcodeSalt: '0123456789abcdef' })
      );
      await setDoc(doc(db, 'rooms/LOCK01/lock/config'), {
        passcodeHash: VALID_HASH,
        updatedAt: Date.now(),
        expiresAt: FUTURE_TS(),
      });
      await setDoc(
        doc(db, 'rooms/LOCKEX'),
        makeRoomDoc('LOCKEX', 'host1', { passcodeProtected: true, passcodeSalt: '0123456789abcdef' })
      );
      await setDoc(doc(db, 'rooms/LOCKEX/lock/config'), {
        passcodeHash: VALID_HASH,
        updatedAt: Date.now(),
        expiresAt: PAST_TS(),
      });
      await setDoc(
        doc(db, 'rooms/LOCKMS'),
        makeRoomDoc('LOCKMS', 'host1', { passcodeProtected: true, passcodeSalt: '0123456789abcdef' })
      );
    });

    const u = testEnv.authenticatedContext('joiner').firestore();
    // Wrong hash denied
    await assertFails(
      runTransaction(u, async (tx) => {
        tx.set(doc(u, 'rooms/LOCK01/peers/joiner'), makePeerDoc('joiner', { joinHash: WRONG_HASH }));
        tx.update(doc(u, 'rooms/LOCK01'), { memberCount: 2, updatedAt: Date.now() });
      })
    );
    // Expired lock denied (fail-closed)
    await assertFails(
      runTransaction(u, async (tx) => {
        tx.set(doc(u, 'rooms/LOCKEX/peers/joiner'), makePeerDoc('joiner', { joinHash: VALID_HASH }));
        tx.update(doc(u, 'rooms/LOCKEX'), { memberCount: 2, updatedAt: Date.now() });
      })
    );
    // Missing lock denied (fail-closed)
    await assertFails(
      runTransaction(u, async (tx) => {
        tx.set(doc(u, 'rooms/LOCKMS/peers/joiner'), makePeerDoc('joiner', { joinHash: VALID_HASH }));
        tx.update(doc(u, 'rooms/LOCKMS'), { memberCount: 2, updatedAt: Date.now() });
      })
    );
    // Correct hash succeeds
    await assertSucceeds(
      runTransaction(u, async (tx) => {
        tx.set(doc(u, 'rooms/LOCK01/peers/joiner'), makePeerDoc('joiner', { joinHash: VALID_HASH }));
        tx.update(doc(u, 'rooms/LOCK01'), { memberCount: 2, updatedAt: Date.now() });
      })
    );
  });

  it('5. Ship hull allowlist accepts all 18 SHIP_HULL_IDS and rejects legacy voyager1 & junk', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'rooms/HULL01'), makeRoomDoc('HULL01', 'host1', { maxPlayers: 16 }));
      await setDoc(doc(db, 'rooms/HULL01/peers/host1'), makePeerDoc('host1'));
    });

    const host = testEnv.authenticatedContext('host1').firestore();
    for (const hull of SHIP_HULL_IDS) {
      await assertSucceeds(
        updateDoc(doc(host, 'rooms/HULL01/peers/host1'), {
          shipHull: hull,
          lastSeenAt: Timestamp.fromMillis(Date.now()),
        })
      );
    }
    await assertFails(
      updateDoc(doc(host, 'rooms/HULL01/peers/host1'), { shipHull: 'voyager1' })
    );
    await assertFails(
      updateDoc(doc(host, 'rooms/HULL01/peers/host1'), { shipHull: 'deathstar' })
    );
  });

  it('6. Ownership, publicRooms mutations & clean host handoff', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'rooms/OWNR01'), makeRoomDoc('OWNR01', 'host1', { memberCount: 2 }));
      await setDoc(doc(db, 'rooms/OWNR01/peers/host1'), makePeerDoc('host1'));
      await setDoc(doc(db, 'rooms/OWNR01/peers/next1'), makePeerDoc('next1'));
      await setDoc(doc(db, 'publicRooms/OWNR01'), makePublicRoomDoc('OWNR01', 'host1', { memberCount: 2 }));
    });

    const intruder = testEnv.authenticatedContext('intruder').firestore();
    await assertFails(updateDoc(doc(intruder, 'publicRooms/OWNR01'), { roomName: 'Hijacked' }));

    const nextHost = testEnv.authenticatedContext('next1').firestore();
    // Non-host cannot overwrite hostUid while host is active
    await assertFails(updateDoc(doc(nextHost, 'rooms/OWNR01'), { hostUid: 'next1', updatedAt: Date.now() }));

    // Current host hands off cleanly in a batch (rooms + publicRooms updated together)
    const oldHost = testEnv.authenticatedContext('host1').firestore();
    const handoff = writeBatch(oldHost);
    handoff.update(doc(oldHost, 'rooms/OWNR01'), { hostUid: 'next1', updatedAt: Date.now() });
    handoff.update(doc(oldHost, 'publicRooms/OWNR01'), {
      hostUid: 'next1',
      hostCallsign: 'NextHost',
      updatedAt: Timestamp.fromMillis(Date.now()),
    });
    await assertSucceeds(handoff.commit());
  });

  it('7. Host reconciliation & stale-peer prune (> 2m) succeed while active peer prune is denied', async () => {
    const staleTs = Timestamp.fromMillis(Date.now() - 180_000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'rooms/PRUN01'), makeRoomDoc('PRUN01', 'host1', { memberCount: 3 }));
      await setDoc(doc(db, 'rooms/PRUN01/peers/host1'), makePeerDoc('host1'));
      await setDoc(doc(db, 'rooms/PRUN01/peers/active2'), makePeerDoc('active2'));
      await setDoc(doc(db, 'rooms/PRUN01/peers/stale3'), makePeerDoc('stale3', { lastSeenAt: staleTs }));
    });

    const host = testEnv.authenticatedContext('host1').firestore();
    await assertFails(deleteDoc(doc(host, 'rooms/PRUN01/peers/active2')));
    await assertSucceeds(
      runTransaction(host, async (tx) => {
        tx.delete(doc(host, 'rooms/PRUN01/peers/stale3'));
        tx.update(doc(host, 'rooms/PRUN01'), { memberCount: 2, updatedAt: Date.now() });
      })
    );
  });

  it('8. rooms list is denied; publicRooms exact client directory query succeeds', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'publicRooms/PUB001'), makePublicRoomDoc('PUB001', 'host1'));
    });

    const user = testEnv.authenticatedContext('reader').firestore();
    await assertFails(getDocs(collection(user, 'rooms')));

    const q = query(
      collection(user, 'publicRooms'),
      where('isPublic', '==', true),
      where('updatedAt', '>=', Timestamp.fromMillis(Date.now() - 180_000)),
      orderBy('updatedAt', 'desc'),
      limit(20)
    );
    const snap = await assertSucceeds(getDocs(q));
    assert.equal(snap.size, 1);
  });

  it('9. Legacy room docs missing memberCount/maxPlayers/expiresAt still allow atomic join', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'rooms/LEG001'), {
        roomCode: 'LEG001',
        hostUid: 'host1',
        leaderPeerId: 'host1',
        presenterLocked: false,
        laserActive: false,
        updatedAt: Date.now(),
      });
    });

    const user = testEnv.authenticatedContext('u_legacy').firestore();
    await assertSucceeds(
      runTransaction(user, async (tx) => {
        tx.set(doc(user, 'rooms/LEG001/peers/u_legacy'), makePeerDoc('u_legacy'));
        tx.update(doc(user, 'rooms/LEG001'), { memberCount: 1, updatedAt: Date.now() });
      })
    );
  });

  it('10. Unicode names (Zoë, Devanagari, Thai) allowed; zero-width & bidi chars rejected', async () => {
    const db = testEnv.authenticatedContext('uni1').firestore();
    for (const [idx, name] of ['Zoë Observatory', 'नमस्ते तारे', 'สวัสดี'].entries()) {
      const code = `UNI00${idx}`;
      await assertSucceeds(
        runTransaction(db, async (tx) => {
          tx.set(doc(db, `rooms/${code}`), makeRoomDoc(code, 'uni1', { roomName: name }));
          tx.set(doc(db, `rooms/${code}/peers/uni1`), makePeerDoc('uni1', { callsign: name }));
        })
      );
      await testEnv.clearFirestore();
    }

    await assertFails(
      setDoc(doc(db, 'rooms/ZW0001'), makeRoomDoc('ZW0001', 'uni1', { roomName: 'Bad\u200BName' }))
    );
    await assertFails(
      setDoc(doc(db, 'rooms/BD0001'), makeRoomDoc('BD0001', 'uni1', { roomName: 'Bad\u202EName' }))
    );
  });

  it('11. Join & leave transaction completes inside Firestore rules access-call limits', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, 'rooms/LIM001'),
        makeRoomDoc('LIM001', 'host1', {
          memberCount: 1,
          passcodeProtected: true,
          passcodeSalt: '0123456789abcdef',
        })
      );
      await setDoc(doc(db, 'rooms/LIM001/lock/config'), {
        passcodeHash: VALID_HASH,
        updatedAt: Date.now(),
        expiresAt: FUTURE_TS(),
      });
    });

    const p = testEnv.authenticatedContext('p_lim').firestore();
    await assertSucceeds(
      runTransaction(p, async (tx) => {
        tx.set(doc(p, 'rooms/LIM001/peers/p_lim'), makePeerDoc('p_lim', { joinHash: VALID_HASH }));
        tx.update(doc(p, 'rooms/LIM001'), { memberCount: 2, updatedAt: Date.now() });
      })
    );
    await assertSucceeds(
      runTransaction(p, async (tx) => {
        tx.delete(doc(p, 'rooms/LIM001/peers/p_lim'));
        tx.update(doc(p, 'rooms/LIM001'), { memberCount: 1, updatedAt: Date.now() });
      })
    );
  });
});
