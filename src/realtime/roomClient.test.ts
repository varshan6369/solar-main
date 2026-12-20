import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PLANETARIUM_STATE,
  ExplorationRoomClient,
  extrapolateSyncedJd,
  extractRoomCode,
  generateRoomCode,
  isServerlessHost,
  resolveRoomWsOrigin,
} from './roomClient.ts';

describe('ExplorationRoomClient & Utilities', () => {
  it('normalizes configured VITE_WS_ORIGIN schemes cleanly', () => {
    assert.equal(resolveRoomWsOrigin('https://ws.helios.app/'), 'wss://ws.helios.app');
    assert.equal(resolveRoomWsOrigin('http://localhost:3000/'), 'ws://localhost:3000');
    assert.equal(resolveRoomWsOrigin('wss://rooms.example.com'), 'wss://rooms.example.com');
    assert.equal(resolveRoomWsOrigin('rooms.example.com'), 'wss://rooms.example.com');
    assert.equal(resolveRoomWsOrigin(''), 'ws://localhost:3000');
    assert.equal(resolveRoomWsOrigin('not-a-url@invalid'), 'ws://localhost:3000');
    assert.equal(resolveRoomWsOrigin('bad host with spaces'), 'ws://localhost:3000');
  });

  it('extracts room codes from plain input and pasted invite URLs', () => {
    assert.equal(extractRoomCode('xk92mp'), 'XK92MP');
    assert.equal(extractRoomCode('https://lucifer-solar.vercel.app/?room=xk92mp'), 'XK92MP');
    assert.equal(extractRoomCode('https://lucifer-solar.vercel.app/?foo=1&room=AB12CD#x'), 'AB12CD');
    assert.equal(extractRoomCode('https://lucifer-solar.vercel.app/'), '');
  });

  it('detects serverless deployment hostnames accurately', () => {
    assert.equal(isServerlessHost('lucifer-solar.vercel.app'), true);
    assert.equal(isServerlessHost('helios.netlify.app'), true);
    assert.equal(isServerlessHost('localhost'), false);
    assert.equal(isServerlessHost('example.run.app'), false);
  });

  it('generates valid 6-character alphanumeric room codes', () => {
    const code = generateRoomCode();
    assert.match(code, /^[A-Z2-9]{6}$/);
  });

  it('extrapolates synced Julian Date only while playing and bounded by 30s', () => {
    const base = {
      ...DEFAULT_PLANETARIUM_STATE,
      simJd: 2460000,
      speedDaysPerSec: 2,
      isPlaying: true,
      updatedAt: 1000,
    };
    assert.equal(extrapolateSyncedJd(base, 3000), 2460004);
    assert.equal(extrapolateSyncedJd({ ...base, isPlaying: false }, 3000), 2460000);
    assert.equal(extrapolateSyncedJd(base, 120_000), 2460060);
  });

  it('initializes with disconnected snapshot and null transport', () => {
    const client = new ExplorationRoomClient();
    const snap = client.getSnapshot();
    assert.equal(snap.status, 'disconnected');
    assert.equal(snap.pendingIntent, null);
    assert.equal(snap.transport, null);
    assert.equal(snap.diagnostic, null);
    assert.equal(snap.roomCode, null);
    assert.equal(snap.authReady, false);
    assert.equal(snap.authUser, null);
  });

  it('rejects invalid explicit room codes on createRoom and joinRoom', () => {
    const client = new ExplorationRoomClient();
    client.createRoom({ roomCode: 'ab', callsign: 'Pilot' });
    assert.equal(client.getSnapshot().status, 'error');
    assert.equal(client.getSnapshot().errorKind, 'invalid_input');

    client.joinRoom('ab', 'Pilot');
    assert.equal(client.getSnapshot().status, 'error');
    assert.equal(client.getSnapshot().errorKind, 'invalid_input');
    assert.match(client.getSnapshot().error ?? '', /4–10/);
  });

  it('clears state cleanly on cancelPending() and leave()', () => {
    const client = new ExplorationRoomClient();
    client.joinRoom('ab', 'Pilot');
    client.cancelPending();
    assert.equal(client.getSnapshot().status, 'disconnected');
    assert.equal(client.getSnapshot().pendingIntent, null);

    client.join('ab', 'Pilot');
    client.leave();
    const snap = client.getSnapshot();
    assert.equal(snap.status, 'disconnected');
    assert.equal(snap.transport, null);
    assert.equal(snap.error, null);
    assert.equal(snap.roomCode, null);
  });

  it('signs in anonymously as guest on serverless hosts (success)', async () => {
    let authCb: ((u: { uid: string; isAnonymous?: boolean } | null) => void) | null = null;
    const authObj: { currentUser: { uid: string; isAnonymous?: boolean } | null } = {
      currentUser: null,
    };
    const client = new ExplorationRoomClient({
      firebaseLoader: async () => ({
        auth: authObj,
        googleProvider: {},
        onAuthStateChanged: (_auth, cb) => {
          authCb = cb;
          return () => {
            authCb = null;
          };
        },
        signInAnonymously: async () => {
          const user = { uid: 'guest-uid-1', isAnonymous: true };
          authObj.currentUser = user;
          authCb?.(user);
          return { user };
        },
        signInWithPopup: async () => {
          throw new Error('should not call Google popup during guest sign-in');
        },
      }),
    });

    const ok = await client.signInAsGuest();
    assert.equal(ok, true);
    const snap = client.getSnapshot();
    assert.equal(snap.authUser?.uid, 'guest-uid-1');
    assert.equal(snap.authUser?.isAnonymous, true);
    assert.equal(snap.error, null);
    assert.equal(snap.guestAuthDisabled, false);
  });

  it('upgrades guest to Google via linkWithPopup preserving UID', async () => {
    const guestUser = { uid: 'same-uid-123', isAnonymous: true };
    const authObj: { currentUser: { uid: string; isAnonymous?: boolean; email?: string | null } | null } = {
      currentUser: guestUser,
    };
    let linkCalled = 0;
    const client = new ExplorationRoomClient({
      firebaseLoader: async () => ({
        auth: authObj,
        googleProvider: { id: 'google' },
        onAuthStateChanged: () => () => {},
        signInAnonymously: async () => ({ user: guestUser }),
        signInWithPopup: async () => {
          throw new Error('must use linkWithPopup instead of signInWithPopup');
        },
        linkWithPopup: async (user) => {
          linkCalled += 1;
          const upgraded = { uid: user.uid, isAnonymous: false, email: 'pilot@example.com' };
          authObj.currentUser = upgraded;
          return { user: upgraded };
        },
      }),
    });

    const ok = await client.upgradeGuestToGoogle();
    assert.equal(ok, true);
    assert.equal(linkCalled, 1);
    assert.equal(client.getSnapshot().authUser?.uid, 'same-uid-123');
    assert.equal(client.getSnapshot().authUser?.isAnonymous, false);
    assert.equal(client.getSnapshot().authUser?.email, 'pilot@example.com');
  });

  it('handles auth/credential-already-in-use by saving credential and switching via signInWithCredential with zero second popup', async () => {
    const guestUser = { uid: 'guest-uid-x', isAnonymous: true };
    const authObj: { currentUser: { uid: string; isAnonymous?: boolean; email?: string | null } | null } = {
      currentUser: guestUser,
    };
    const fakeCred = { providerId: 'google.com', token: 'saved-oauth-cred' };
    let popupCount = 0;
    let credSwitchCount = 0;
    const client = new ExplorationRoomClient({
      firebaseLoader: async () => ({
        auth: authObj,
        googleProvider: { id: 'google' },
        GoogleAuthProvider: {
          credentialFromError: () => fakeCred,
        },
        onAuthStateChanged: () => () => {},
        signInAnonymously: async () => ({ user: guestUser }),
        signInWithPopup: async () => {
          popupCount += 1;
          throw new Error('must not open second popup');
        },
        linkWithPopup: async () => {
          popupCount += 1;
          throw Object.assign(new Error('already in use'), { code: 'auth/credential-already-in-use' });
        },
        signInWithCredential: async (_auth, cred) => {
          assert.equal(cred, fakeCred);
          credSwitchCount += 1;
          const switched = { uid: 'existing-google-uid', isAnonymous: false, email: 'linked@example.com' };
          authObj.currentUser = switched;
          return { user: switched };
        },
      }),
    });

    const upgradeOk = await client.upgradeGuestToGoogle();
    assert.equal(upgradeOk, false);
    assert.equal(popupCount, 1);
    assert.equal(client.getSnapshot().hasPendingGoogleLink, true);

    const switchedOk = await client.completePendingCredentialSwitch();
    assert.equal(switchedOk, true);
    assert.equal(popupCount, 1); // ZERO second popup!
    assert.equal(credSwitchCount, 1);
    assert.equal(client.getSnapshot().hasPendingGoogleLink, false);
    assert.equal(client.getSnapshot().authUser?.uid, 'existing-google-uid');
  });

  it('clears pendingIntent without error on auth/popup-closed-by-user and supports signOutAccount', async () => {
    let signedOut = 0;
    const authObj: { currentUser: { uid: string; isAnonymous?: boolean } | null } = {
      currentUser: { uid: 'u1', isAnonymous: false },
    };
    const client = new ExplorationRoomClient({
      firebaseLoader: async () => ({
        auth: authObj,
        googleProvider: {},
        onAuthStateChanged: () => () => {},
        signInAnonymously: async () => ({ user: { uid: 'guest-2' } }),
        signInWithPopup: async () => {
          throw Object.assign(new Error('Closed'), { code: 'auth/popup-closed-by-user' });
        },
        signOut: async () => {
          signedOut += 1;
          authObj.currentUser = null;
        },
      }),
    });

    const ok = await client.signInWithGoogle();
    assert.equal(ok, false);
    assert.equal(client.getSnapshot().error, null);
    assert.equal(client.getSnapshot().pendingIntent, null);

    await client.signOutAccount();
    assert.equal(signedOut, 1);
    assert.equal(client.getSnapshot().authUser, null);
    assert.equal(client.getSnapshot().diagnostic, 'auth_required');
  });

  it('surfaces disabled anonymous provider explanation on auth/operation-not-allowed while keeping Google sign-in working', async () => {
    let authCb: ((u: { uid: string; displayName?: string | null } | null) => void) | null = null;
    const authObj: { currentUser: { uid: string; displayName?: string | null } | null } = {
      currentUser: null,
    };
    const client = new ExplorationRoomClient({
      firebaseLoader: async () => ({
        auth: authObj,
        googleProvider: {},
        onAuthStateChanged: (_auth, cb) => {
          authCb = cb;
          return () => {
            authCb = null;
          };
        },
        signInAnonymously: async () => {
          throw Object.assign(new Error('Firebase: Error (auth/operation-not-allowed).'), {
            code: 'auth/operation-not-allowed',
          });
        },
        signInWithPopup: async () => {
          const user = { uid: 'google-uid-1', displayName: 'Cassini' };
          authObj.currentUser = user;
          authCb?.(user);
          return { user };
        },
      }),
    });

    const guestOk = await client.signInAsGuestForServerlessRooms();
    assert.equal(guestOk, false);
    assert.equal(client.getSnapshot().guestAuthDisabled, true);
    assert.match(client.getSnapshot().error ?? '', /Anonymous/i);
    assert.match(client.getSnapshot().error ?? '', /Google/i);

    const googleOk = await client.signInForServerlessRooms();
    assert.equal(googleOk, true);
    assert.equal(client.getSnapshot().guestAuthDisabled, false);
    assert.equal(client.getSnapshot().error, null);
  });

  it('surfaces popup-blocked guidance cleanly when Google popup is blocked', async () => {
    const client = new ExplorationRoomClient({
      firebaseLoader: async () => ({
        auth: { currentUser: null },
        googleProvider: {},
        onAuthStateChanged: () => () => {},
        signInAnonymously: async () => ({ user: { uid: 'guest-2' } }),
        signInWithPopup: async () => {
          throw Object.assign(new Error('Popup blocked'), { code: 'auth/popup-blocked' });
        },
      }),
    });

    const ok = await client.signInForServerlessRooms();
    assert.equal(ok, false);
    assert.match(client.getSnapshot().error ?? '', /popup/i);
  });
});
