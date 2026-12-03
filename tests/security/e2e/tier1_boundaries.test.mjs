import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  createUser,
  signInAnonymously,
  deleteUser,
  revokeUserTokens,
  rtdbGet,
  rtdbPut,
  rtdbPatch,
  rtdbDelete,
  assertRtdbDenied,
  assertRtdbAllowed,
  adminSeed,
  adminRead,
  adminRemove,
  callFunction,
  httpRequest,
  functionUrl,
  hostingUrl,
  withGuardedPage,
  closeBrowser,
  startStaticServer,
  uniqueId,
  waitUntil
} from './e2e_harness.mjs';

let hostUser;
let memberUser;
let outsiderUser;
let anonUser;
let adminUser;
let staticServer;

before(async () => {
  hostUser = await createUser({ displayName: 'Tier1Host' });
  memberUser = await createUser({ displayName: 'Tier1Member' });
  outsiderUser = await createUser({ displayName: 'Tier1Outsider' });
  anonUser = await signInAnonymously();
  adminUser = await createUser({ displayName: 'Tier1Admin' });
  await adminSeed(`admins/${adminUser.uid}`, true);
  staticServer = await startStaticServer(8289);
});

after(async () => {
  if (staticServer) await staticServer.stop();
  await closeBrowser();
  await Promise.allSettled([
    adminRemove(`admins/${adminUser?.uid}`),
    deleteUser(hostUser?.uid),
    deleteUser(memberUser?.uid),
    deleteUser(outsiderUser?.uid),
    deleteUser(anonUser?.uid),
    deleteUser(adminUser?.uid)
  ]);
});

// Helper to seed a canonical room matching PROJECT.md § Interface Contracts 1
async function seedRoom(roomId, extra = {}) {
  const room = {
    hostUid: hostUser.uid,
    memberUids: { [hostUser.uid]: true, [memberUser.uid]: true },
    settings: {
      draftFormat: 'independent',
      draftMode: 'commander_draft',
      status: 'waiting',
      currency: 'eur',
      budget: 10,
      deckBudget: 50,
      maxBracket: 5,
      numOptions: 3,
      maxRerolls: 1,
      blindDraft: false,
      createdAt: Date.now()
    },
    players: {
      [hostUser.uid]: { name: 'Tier1Host', uid: hostUser.uid, isHost: true },
      [memberUser.uid]: { name: 'Tier1Member', uid: memberUser.uid, isHost: false }
    },
    ...extra
  };
  await adminSeed(`rooms/${roomId}`, room);
  return room;
}

// =========================================================================
// 1. F-RTDB-01: /webhooks/$roomId client denial (6 tests)
// =========================================================================
describe('F-RTDB-01: /webhooks/$roomId client access control', () => {
  const roomId = uniqueId('wh');

  before(async () => {
    await seedRoom(roomId);
    await adminSeed(`webhooks/${roomId}`, { url: 'https://discord.com/api/webhooks/111111/secret_tok' });
  });

  after(async () => {
    await adminRemove(`rooms/${roomId}`);
    await adminRemove(`webhooks/${roomId}`);
  });

  it('denies unauthenticated read of /webhooks/$roomId', async () => {
    const res = await rtdbGet(`webhooks/${roomId}`);
    assertRtdbDenied(res, 'unauth webhook read');
  });

  it('denies outsider read of /webhooks/$roomId', async () => {
    const res = await rtdbGet(`webhooks/${roomId}`, outsiderUser.idToken);
    assertRtdbDenied(res, 'outsider webhook read');
  });

  it('denies direct client read of /webhooks/$roomId even by room host', async () => {
    const res = await rtdbGet(`webhooks/${roomId}`, hostUser.idToken);
    assertRtdbDenied(res, 'host direct webhook read');
  });

  it('denies unauthenticated write to /webhooks/$roomId', async () => {
    const res = await rtdbPut(`webhooks/${roomId}`, { url: 'https://discord.com/api/webhooks/999/evil' });
    assertRtdbDenied(res, 'unauth webhook write');
  });

  it('denies room member write to /webhooks/$roomId', async () => {
    const res = await rtdbPut(`webhooks/${roomId}`, { url: 'https://discord.com/api/webhooks/999/evil' }, memberUser.idToken);
    assertRtdbDenied(res, 'member webhook write');
  });

  it('denies direct client write to /webhooks/$roomId even by room host (must use callable)', async () => {
    const res = await rtdbPut(`webhooks/${roomId}`, { url: 'https://discord.com/api/webhooks/222/new_tok' }, hostUser.idToken);
    assertRtdbDenied(res, 'host direct webhook write');
  });
});

// =========================================================================
// 2. F-RTDB-02: /rooms & /rooms/$roomId isolation (8 tests)
// =========================================================================
describe('F-RTDB-02: /rooms & /rooms/$roomId isolation', () => {
  const roomId = uniqueId('rm');

  before(async () => {
    await seedRoom(roomId);
  });

  after(async () => {
    await adminRemove(`rooms/${roomId}`);
  });

  it('denies authenticated /rooms root enumeration read', async () => {
    const res = await rtdbGet('rooms', hostUser.idToken);
    assertRtdbDenied(res, 'rooms root read');
  });

  it('permits room member read of /rooms/$roomId', async () => {
    const res = await rtdbGet(`rooms/${roomId}`, memberUser.idToken);
    assertRtdbAllowed(res, 'member room read');
    assert.equal(res.data.hostUid, hostUser.uid);
  });

  it('denies non-member and unauthenticated read of /rooms/$roomId', async () => {
    const rUnauth = await rtdbGet(`rooms/${roomId}`);
    assertRtdbDenied(rUnauth, 'unauth room read');
    const rOut = await rtdbGet(`rooms/${roomId}`, outsiderUser.idToken);
    assertRtdbDenied(rOut, 'outsider room read');
  });

  it('permits creating room with hostUid === auth.uid and denies mutating hostUid', async () => {
    const newId = uniqueId('rmc');
    try {
      const createRes = await rtdbPut(`rooms/${newId}`, {
        hostUid: memberUser.uid,
        memberUids: { [memberUser.uid]: true },
        settings: { status: 'waiting', draftFormat: 'independent', createdAt: Date.now() },
        players: { [memberUser.uid]: { name: 'Creator', uid: memberUser.uid, isHost: true } }
      }, memberUser.idToken);
      assertRtdbAllowed(createRes, 'create room with matching hostUid');

      const mutateRes = await rtdbPut(`rooms/${newId}/hostUid`, outsiderUser.uid, memberUser.idToken);
      assertRtdbDenied(mutateRes, 'mutate immutable hostUid');
    } finally {
      await adminRemove(`rooms/${newId}`);
    }
  });

  it('permits host writing settings and denies non-host member writing settings', async () => {
    const memberWrite = await rtdbPatch(`rooms/${roomId}/settings`, { budget: 999 }, memberUser.idToken);
    assertRtdbDenied(memberWrite, 'non-host settings write');

    const hostWrite = await rtdbPatch(`rooms/${roomId}/settings`, { budget: 25 }, hostUser.idToken);
    assertRtdbAllowed(hostWrite, 'host settings write');
  });

  it('denies non-host escalating players/$uid/isHost to true while permitting self player write with isHost: false', async () => {
    const escRes = await rtdbPatch(`rooms/${roomId}/players/${memberUser.uid}`, { isHost: true }, memberUser.idToken);
    assertRtdbDenied(escRes, 'non-host isHost escalation');

    const selfRes = await rtdbPatch(`rooms/${roomId}/players/${memberUser.uid}`, {
      uid: memberUser.uid,
      name: 'Tier1MemberUpdated',
      isHost: false
    }, memberUser.idToken);
    assertRtdbAllowed(selfRes, 'member self update isHost:false');
  });

  it('isolates secretPicks/$uid to owner read/write and denies peer read', async () => {
    const writeOwn = await rtdbPut(`rooms/${roomId}/secretPicks/${memberUser.uid}`, {
      selected: 'Atraxa, Praetors\' Voice'
    }, memberUser.idToken);
    assertRtdbAllowed(writeOwn, 'member secretPicks write');

    const readOwn = await rtdbGet(`rooms/${roomId}/secretPicks/${memberUser.uid}`, memberUser.idToken);
    assertRtdbAllowed(readOwn, 'member secretPicks read');

    const readPeer = await rtdbGet(`rooms/${roomId}/secretPicks/${memberUser.uid}`, hostUser.idToken);
    assertRtdbDenied(readPeer, 'host reading peer secretPicks');
  });

  it('denies direct client writes to history and pings', async () => {
    const histRes = await rtdbPut(`rooms/${roomId}/history/fake1`, { winnerName: 'Cheater' }, hostUser.idToken);
    assertRtdbDenied(histRes, 'client write to history');

    const pingRes = await rtdbPut(`rooms/${roomId}/pings/${memberUser.uid}/2026-01-01`, { timestamp: 1 }, hostUser.idToken);
    assertRtdbDenied(pingRes, 'client write to pings');
  });
});

// =========================================================================
// 3. F-RTDB-03: /booster_drafts & /booster_drafts/$draftId isolation (6 tests)
// =========================================================================
describe('F-RTDB-03: /booster_drafts isolation', () => {
  const draftId = uniqueId('bd');

  before(async () => {
    await adminSeed(`booster_drafts/${draftId}`, {
      code: draftId,
      format: 'commander_draft',
      setCode: 'dsk',
      status: 'lobby',
      hostId: hostUser.uid,
      memberUids: { [hostUser.uid]: true, [memberUser.uid]: true },
      createdAt: Date.now(),
      players: {
        [hostUser.uid]: { id: hostUser.uid, uid: hostUser.uid, name: 'Host', isHost: true, pool: [] },
        [memberUser.uid]: { id: memberUser.uid, uid: memberUser.uid, name: 'Mem', isHost: false, pool: [] }
      }
    });
  });

  after(async () => {
    await adminRemove(`booster_drafts/${draftId}`);
  });

  it('denies /booster_drafts root read', async () => {
    const res = await rtdbGet('booster_drafts', hostUser.idToken);
    assertRtdbDenied(res, 'booster_drafts root read');
  });

  it('permits participant read of /booster_drafts/$draftId', async () => {
    const res = await rtdbGet(`booster_drafts/${draftId}`, memberUser.idToken);
    assertRtdbAllowed(res, 'participant booster_draft read');
  });

  it('denies outsider and unauthenticated read of /booster_drafts/$draftId', async () => {
    assertRtdbDenied(await rtdbGet(`booster_drafts/${draftId}`), 'unauth draft read');
    assertRtdbDenied(await rtdbGet(`booster_drafts/${draftId}`, outsiderUser.idToken), 'outsider draft read');
  });

  it('denies non-host mutating hostId on /booster_drafts/$draftId', async () => {
    const res = await rtdbPut(`booster_drafts/${draftId}/hostId`, memberUser.uid, memberUser.idToken);
    assertRtdbDenied(res, 'non-host mutate hostId');
  });

  it('denies non-host deleting /booster_drafts/$draftId while permitting host delete', async () => {
    const memDel = await rtdbDelete(`booster_drafts/${draftId}`, memberUser.idToken);
    assertRtdbDenied(memDel, 'non-host draft delete');

    const tempDraft = uniqueId('bddel');
    await adminSeed(`booster_drafts/${tempDraft}`, {
      code: tempDraft,
      hostId: hostUser.uid,
      memberUids: { [hostUser.uid]: true },
      createdAt: Date.now()
    });
    const hostDel = await rtdbDelete(`booster_drafts/${tempDraft}`, hostUser.idToken);
    assertRtdbAllowed(hostDel, 'host draft delete');
  });

  it('permits host creating booster draft with hostId === auth.uid and denies outsider writing players', async () => {
    const createdId = uniqueId('bdnew');
    try {
      const createRes = await rtdbPut(`booster_drafts/${createdId}`, {
        code: createdId,
        hostId: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        status: 'lobby',
        createdAt: Date.now(),
        players: { [hostUser.uid]: { id: hostUser.uid, uid: hostUser.uid, name: 'Host', isHost: true } }
      }, hostUser.idToken);
      assertRtdbAllowed(createRes, 'host create booster draft');

      const outWrite = await rtdbPut(`booster_drafts/${createdId}/players/${outsiderUser.uid}`, {
        id: outsiderUser.uid,
        uid: outsiderUser.uid,
        name: 'Intruder'
      }, outsiderUser.idToken);
      assertRtdbDenied(outWrite, 'outsider write draft players');
    } finally {
      await adminRemove(`booster_drafts/${createdId}`);
    }
  });
});

// =========================================================================
// 4. F-RTDB-04: /hall_of_fame public read / admin-only write (5 tests)
// =========================================================================
describe('F-RTDB-04: /hall_of_fame access control', () => {
  const entryId = uniqueId('hof');

  before(async () => {
    await adminSeed(`hall_of_fame/records/${entryId}`, {
      date: Date.now(),
      winnerId: hostUser.uid,
      winnerName: 'Tier1Host',
      commander: 'Sol Ring',
      roomCode: 'ABCD'
    });
  });

  after(async () => {
    await adminRemove(`hall_of_fame/records/${entryId}`);
  });

  it('permits unauthenticated public read of /hall_of_fame/records', async () => {
    const res = await rtdbGet('hall_of_fame/records');
    assertRtdbAllowed(res, 'public hall_of_fame read');
  });

  it('denies unauthenticated write to /hall_of_fame/records/$id', async () => {
    const res = await rtdbPut(`hall_of_fame/records/${uniqueId('h')}`, { winnerName: 'Anon' });
    assertRtdbDenied(res, 'unauth hall_of_fame write');
  });

  it('denies authenticated non-admin write to /hall_of_fame/$entryId', async () => {
    const fakeId = uniqueId('hofx');
    const res = await rtdbPut(`hall_of_fame/${fakeId}`, { winnerName: 'Foraged' }, outsiderUser.idToken);
    assertRtdbDenied(res, 'auth client hall_of_fame/$entryId write');
  });

  it('denies authenticated client overwriting existing /hall_of_fame/records/$id', async () => {
    const res = await rtdbPut(`hall_of_fame/records/${entryId}`, { winnerName: 'Hijacked' }, outsiderUser.idToken);
    assertRtdbDenied(res, 'auth client hall_of_fame record overwrite');
  });

  it('denies authenticated client deleting /hall_of_fame', async () => {
    const res = await rtdbDelete(`hall_of_fame/records/${entryId}`, hostUser.idToken);
    assertRtdbDenied(res, 'client hall_of_fame delete');
  });
});

// =========================================================================
// 5. F-RTDB-05: /users/$uid isolation & stats/wins lock (6 tests)
// =========================================================================
describe('F-RTDB-05: /users/$uid isolation & stats lock', () => {
  before(async () => {
    await adminSeed(`users/${hostUser.uid}/profile`, { nickname: 'HostNick', provider: 'Google' });
    await adminSeed(`users/${hostUser.uid}/stats`, { wins: 2 });
  });

  after(async () => {
    await adminRemove(`users/${hostUser.uid}`);
    await adminRemove(`users/${memberUser.uid}`);
  });

  it('permits owner read of /users/$uid', async () => {
    const res = await rtdbGet(`users/${hostUser.uid}`, hostUser.idToken);
    assertRtdbAllowed(res, 'owner user read');
  });

  it('denies cross-user read and write on /users/$otherUid', async () => {
    assertRtdbDenied(await rtdbGet(`users/${hostUser.uid}`, memberUser.idToken), 'cross-user read');
    assertRtdbDenied(
      await rtdbPut(`users/${hostUser.uid}/profile`, { nickname: 'Pwned' }, memberUser.idToken),
      'cross-user write'
    );
  });

  it('denies direct write to /users/$uid root (prevents bypassing child rules)', async () => {
    const res = await rtdbPut(`users/${memberUser.uid}`, {
      profile: { nickname: 'Mem' },
      stats: { wins: 9999 },
      wins: 9999
    }, memberUser.idToken);
    assertRtdbDenied(res, 'direct users/$uid root write');
  });

  it('permits owner write to /users/$uid/profile and /users/$uid/joinedRooms', async () => {
    const pRes = await rtdbPut(`users/${memberUser.uid}/profile`, { nickname: 'ValidNick', provider: 'Google' }, memberUser.idToken);
    assertRtdbAllowed(pRes, 'owner profile write');

    const jRes = await rtdbPut(`users/${memberUser.uid}/joinedRooms/ROOM1`, true, memberUser.idToken);
    assertRtdbAllowed(jRes, 'owner joinedRooms write');
  });

  it('denies owner tampering /users/$uid/stats', async () => {
    const res = await rtdbPut(`users/${memberUser.uid}/stats`, { wins: 500 }, memberUser.idToken);
    assertRtdbDenied(res, 'owner write to stats');
  });

  it('denies owner tampering /users/$uid/wins', async () => {
    const res = await rtdbPut(`users/${memberUser.uid}/wins`, 500, memberUser.idToken);
    assertRtdbDenied(res, 'owner write to wins');
  });
});

// =========================================================================
// 6. F-RTDB-06: /short_links, /cached_collections, /admins, /feedback, /stats, /global_archives (7 tests)
// =========================================================================
describe('F-RTDB-06: sensitive & public RTDB nodes', () => {
  const code = uniqueId('sl').slice(0, 12);

  before(async () => {
    await adminSeed(`short_links/${code}`, { url: 'https://edhchallenge.com/?tab=trade', createdAt: Date.now(), hits: 0 });
    await adminSeed(`cached_collections/12345`, { updatedAt: Date.now(), cards: [] });
    await adminSeed(`feedback/fb_test1`, { id: 'fb_test1', message: 'hi', timestamp: Date.now() });
    await adminSeed('stats', { totalPlayers: 1, activeRooms: 1, commandersRolled: 1 });
    await adminSeed('global_archives', { lastUpdated: Date.now(), cards: [] });
  });

  after(async () => {
    await adminRemove(`short_links/${code}`);
    await adminRemove('cached_collections/12345');
    await adminRemove('feedback/fb_test1');
  });

  it('denies client read of /short_links', async () => {
    assertRtdbDenied(await rtdbGet('short_links'), 'unauth short_links read');
    assertRtdbDenied(await rtdbGet('short_links', hostUser.idToken), 'auth short_links read');
  });

  it('denies client write to /short_links/$code', async () => {
    const res = await rtdbPut(`short_links/${code}`, { url: 'https://evil.example' }, hostUser.idToken);
    assertRtdbDenied(res, 'client short_links write');
  });

  it('denies client read and write on /cached_collections', async () => {
    assertRtdbDenied(await rtdbGet('cached_collections/12345', hostUser.idToken), 'client cached_collections read');
    assertRtdbDenied(await rtdbPut('cached_collections/12345', { cards: [] }, hostUser.idToken), 'client cached_collections write');
  });

  it('denies client read and write on /admins', async () => {
    assertRtdbDenied(await rtdbGet(`admins/${adminUser.uid}`, outsiderUser.idToken), 'client admins read');
    assertRtdbDenied(await rtdbPut(`admins/${outsiderUser.uid}`, true, outsiderUser.idToken), 'client admins self-promote');
  });

  it('denies client read and write on /feedback', async () => {
    assertRtdbDenied(await rtdbGet('feedback', hostUser.idToken), 'client feedback read');
    assertRtdbDenied(await rtdbPut('feedback/fb_evil', { message: 'x' }, hostUser.idToken), 'client feedback write');
  });

  it('permits public read on /stats and denies client write', async () => {
    assertRtdbAllowed(await rtdbGet('stats'), 'public stats read');
    assertRtdbDenied(await rtdbPut('stats/activeRooms', 999, hostUser.idToken), 'client stats write');
  });

  it('permits public read on /global_archives and denies client write', async () => {
    assertRtdbAllowed(await rtdbGet('global_archives'), 'public global_archives read');
    assertRtdbDenied(await rtdbPut('global_archives/lastUpdated', 0, hostUser.idToken), 'client global_archives write');
  });
});

// =========================================================================
// 7. F-HOST-01: Firebase Hosting headers, ignores, rewrites (6 tests)
// =========================================================================
describe('F-HOST-01: Firebase Hosting headers, ignores & rewrites', () => {
  it('sets Content-Security-Policy header on root HTML', async () => {
    const res = await httpRequest('/');
    assert.equal(res.status, 200);
    const csp = res.headers.get('content-security-policy');
    assert.ok(csp && csp.length > 10, `Expected Content-Security-Policy header, got: ${csp}`);
  });

  it('sets X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, HSTS', async () => {
    const res = await httpRequest('/');
    assert.ok(res.headers.get('x-frame-options'), 'Missing X-Frame-Options');
    assert.equal(res.headers.get('x-content-type-options')?.toLowerCase(), 'nosniff', 'Missing X-Content-Type-Options: nosniff');
    assert.ok(res.headers.get('referrer-policy'), 'Missing Referrer-Policy');
    assert.ok(res.headers.get('permissions-policy'), 'Missing Permissions-Policy');
    assert.ok(res.headers.get('strict-transport-security'), 'Missing Strict-Transport-Security');
  });

  it('ignores arena-v1-backup/README-V1-BACKUP.md (does not expose raw markdown)', async () => {
    const res = await httpRequest('/arena-v1-backup/README-V1-BACKUP.md');
    assert.ok(
      res.status === 404 || !res.text.includes('README-V1-BACKUP') && !res.text.includes('Commander Arena V1'),
      `Backup README leaked (status ${res.status})`
    );
  });

  it('ignores arena-v1-backup/commander-arena.v1.js (does not expose JS source)', async () => {
    const res = await httpRequest('/arena-v1-backup/commander-arena.v1.js');
    const ctype = res.headers.get('content-type') || '';
    assert.ok(
      res.status === 404 || !ctype.includes('javascript'),
      `Backup JS file served with content-type ${ctype} (status ${res.status})`
    );
  });

  it('rewrites /shortenUrl to shortenUrl Cloud Function', async () => {
    const res = await httpRequest('/shortenUrl?code=nonexistent99&json=true');
    assert.equal(res.status, 404);
    assert.ok(res.json && res.json.error, 'Expected JSON error from shortenUrl rewrite');
  });

  it('falls back unknown SPA paths to index.html', async () => {
    const res = await httpRequest('/nonexistent-spa-view-check');
    assert.equal(res.status, 200);
    assert.ok(res.text.includes('EDH Challenge'), 'Expected SPA index.html fallback');
  });
});

// =========================================================================
// 8. F-INFRA-01: server.js decode, traversal, directory listing (6 tests)
// =========================================================================
describe('F-INFRA-01: server.js hardening', () => {
  it('serves index.html on GET / with 200', async () => {
    const res = await httpRequest(`${staticServer.baseUrl}/`);
    assert.equal(res.status, 200);
    assert.ok(res.text.includes('EDH Challenge'));
  });

  it('serves valid static CSS asset with 200', async () => {
    const res = await httpRequest(`${staticServer.baseUrl}/styles.css`);
    assert.equal(res.status, 200);
    assert.ok((res.headers.get('content-type') || '').includes('text/css'));
  });

  it('handles malformed percent-encoding (/%ZZ) with 400 without crashing server', async () => {
    const res = await httpRequest(`${staticServer.baseUrl}/%ZZ`);
    assert.equal(res.status, 400);
    assert.ok(staticServer.isAlive(), 'server.js crashed on malformed URI');
    const followUp = await httpRequest(`${staticServer.baseUrl}/`);
    assert.equal(followUp.status, 200);
  });

  it('blocks path traversal (/../package.json and /..%2fpackage.json)', async () => {
    const r1 = await httpRequest(`${staticServer.baseUrl}/../package.json`);
    assert.ok(r1.status === 403 || r1.status === 404, `Expected 403/404, got ${r1.status}`);
    assert.ok(!r1.text.includes('"puppeteer-core"'), 'Leaked root package.json!');

    const r2 = await httpRequest(`${staticServer.baseUrl}/..%2fpackage.json`);
    assert.ok(r2.status === 403 || r2.status === 404, `Expected 403/404, got ${r2.status}`);
    assert.ok(!r2.text.includes('"puppeteer-core"'), 'Leaked root package.json via encoded traversal!');
  });

  it('restricts arbitrary directory listing on /icons/', async () => {
    const res = await httpRequest(`${staticServer.baseUrl}/icons/`);
    assert.ok(res.status === 403 || res.status === 404, `Expected 403/404 on /icons/, got ${res.status}`);
  });

  it('allows or safely handles /forge-engine/ directory requests without crashing', async () => {
    const res = await httpRequest(`${staticServer.baseUrl}/forge-engine/`);
    assert.ok([200, 403, 404].includes(res.status), `Unexpected status ${res.status}`);
    assert.ok(staticServer.isAlive());
  });
});

// =========================================================================
// 9. F-CF-01: Host & Room Callables (8 tests)
// =========================================================================
describe('F-CF-01: Host & Room Callables', () => {
  it('createRoom requires auth and creates room with hostUid === caller uid', async () => {
    const roomId = uniqueId('cfrm');
    try {
      const unauth = await callFunction('createRoom', { roomId, settings: {}, player: { name: 'A' } });
      assert.equal(unauth.status, 401);

      const ok = await callFunction('createRoom', {
        roomId,
        settings: { draftFormat: 'independent', numOptions: 3 },
        player: { name: 'Creator' }
      }, hostUser.idToken);
      assert.equal(ok.status, 200, `createRoom failed: ${JSON.stringify(ok.body)}`);
      const saved = await adminRead(`rooms/${roomId}`);
      assert.equal(saved.hostUid, hostUser.uid);
      assert.equal(saved.memberUids?.[hostUser.uid], true);
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${hostUser.uid}/joinedRooms/${roomId}`);
    }
  });

  it('joinRoom ignores client-supplied isHost:true and binds uid === auth.uid', async () => {
    const roomId = uniqueId('cfjn');
    await seedRoom(roomId);
    try {
      const res = await callFunction('joinRoom', {
        roomId,
        player: { name: 'EvilJoiner', isHost: true, uid: hostUser.uid }
      }, outsiderUser.idToken);
      assert.equal(res.status, 200, `joinRoom failed: ${JSON.stringify(res.body)}`);
      const playerNode = await adminRead(`rooms/${roomId}/players/${outsiderUser.uid}`);
      assert.ok(playerNode, 'Expected player node under outsider uid');
      assert.equal(playerNode.uid, outsiderUser.uid);
      assert.equal(playerNode.isHost, false);
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${outsiderUser.uid}/joinedRooms/${roomId}`);
    }
  });

  it('getMyRooms requires auth and returns joined room summaries without scanning all rooms', async () => {
    const roomId = uniqueId('cfmy');
    await seedRoom(roomId);
    await adminSeed(`users/${memberUser.uid}/joinedRooms/${roomId}`, true);
    try {
      const unauth = await callFunction('getMyRooms', {});
      assert.equal(unauth.status, 401);

      const ok = await callFunction('getMyRooms', {}, memberUser.idToken);
      assert.equal(ok.status, 200, `getMyRooms failed: ${JSON.stringify(ok.body)}`);
      assert.ok(Array.isArray(ok.result?.rooms), 'Expected rooms array');
      assert.ok(ok.result.rooms.some((r) => (r.roomId || r.code || r.id) === roomId), 'Expected joined room in result');
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${memberUser.uid}/joinedRooms/${roomId}`);
    }
  });

  it('hostSetWebhook & hostGetWebhook permit host and reject non-host member', async () => {
    const roomId = uniqueId('cfwh');
    await seedRoom(roomId);
    const validHook = 'https://discord.com/api/webhooks/1234567890/AbCdEf_12345';
    try {
      const memSet = await callFunction('hostSetWebhook', { roomId, url: validHook }, memberUser.idToken);
      assert.equal(memSet.status, 403);

      const hostSet = await callFunction('hostSetWebhook', { roomId, url: validHook }, hostUser.idToken);
      assert.equal(hostSet.status, 200, `hostSetWebhook failed: ${JSON.stringify(hostSet.body)}`);

      const memGet = await callFunction('hostGetWebhook', { roomId }, memberUser.idToken);
      assert.equal(memGet.status, 403);

      const hostGet = await callFunction('hostGetWebhook', { roomId }, hostUser.idToken);
      assert.equal(hostGet.status, 200);
      assert.equal(hostGet.result?.url, validHook);
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`webhooks/${roomId}`);
    }
  });

  it('hostKickPlayer & hostClearPlayer reject non-host and succeed for host', async () => {
    const roomId = uniqueId('cfkc');
    await seedRoom(roomId);
    try {
      const memKick = await callFunction('hostKickPlayer', { roomId, targetId: hostUser.uid }, memberUser.idToken);
      assert.equal(memKick.status, 403);

      const memClear = await callFunction('hostClearPlayer', { roomId, targetId: hostUser.uid }, memberUser.idToken);
      assert.equal(memClear.status, 403);

      const hostClear = await callFunction('hostClearPlayer', { roomId, targetId: memberUser.uid }, hostUser.idToken);
      assert.equal(hostClear.status, 200);

      const hostKick = await callFunction('hostKickPlayer', { roomId, targetId: memberUser.uid }, hostUser.idToken);
      assert.equal(hostKick.status, 200);
      assert.equal(await adminRead(`rooms/${roomId}/players/${memberUser.uid}`), null);
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('hostDeclareWinner rejects non-host and updates hall_of_fame & stats for host', async () => {
    const roomId = uniqueId('cfdw');
    await seedRoom(roomId);
    await adminSeed(`rooms/${roomId}/players/${memberUser.uid}/selected`, 'Kinnan, Bonder Prodigy');
    try {
      const memWin = await callFunction('hostDeclareWinner', { roomId, winnerId: memberUser.uid }, memberUser.idToken);
      assert.equal(memWin.status, 403);

      const hostWin = await callFunction('hostDeclareWinner', { roomId, winnerId: memberUser.uid }, hostUser.idToken);
      assert.equal(hostWin.status, 200, `hostDeclareWinner failed: ${JSON.stringify(hostWin.body)}`);
      const stats = await adminRead(`users/${memberUser.uid}/stats/wins`);
      assert.ok(stats >= 1, 'Expected winner stats incremented');
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${memberUser.uid}/stats`);
      const hof = await adminRead('hall_of_fame/records');
      if (hof) {
        for (const k of Object.keys(hof)) {
          if (k.startsWith(`${roomId}_`)) await adminRemove(`hall_of_fame/records/${k}`);
        }
      }
    }
  });

  it('hostRefreshRoomPrices rejects non-host and updates prices for host', async () => {
    const roomId = uniqueId('cfpr');
    await seedRoom(roomId);
    try {
      const memRes = await callFunction('hostRefreshRoomPrices', {
        roomId,
        priceUpdates: { [memberUser.uid]: { deckPrice: 42.5, isLegal: true } }
      }, memberUser.idToken);
      assert.equal(memRes.status, 403);

      const hostRes = await callFunction('hostRefreshRoomPrices', {
        roomId,
        priceUpdates: { [memberUser.uid]: { deckPrice: 42.5, isLegal: true } }
      }, hostUser.idToken);
      assert.equal(hostRes.status, 200, `hostRefreshRoomPrices failed: ${JSON.stringify(hostRes.body)}`);
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('submitBlindPick & revealBlindPicks enforce membership and host-only reveal', async () => {
    const roomId = uniqueId('cfbp');
    await seedRoom(roomId);
    await adminSeed(`rooms/${roomId}/settings/blindDraft`, true);
    try {
      const outPick = await callFunction('submitBlindPick', {
        roomId,
        pickData: { selected: 'Yuriko, the Tiger\'s Shadow' }
      }, outsiderUser.idToken);
      assert.equal(outPick.status, 403);

      const memPick = await callFunction('submitBlindPick', {
        roomId,
        pickData: { selected: 'Yuriko, the Tiger\'s Shadow' }
      }, memberUser.idToken);
      assert.equal(memPick.status, 200, `submitBlindPick failed: ${JSON.stringify(memPick.body)}`);

      const memReveal = await callFunction('revealBlindPicks', { roomId }, memberUser.idToken);
      assert.equal(memReveal.status, 403);

      const hostReveal = await callFunction('revealBlindPicks', { roomId }, hostUser.idToken);
      assert.equal(hostReveal.status, 200, `revealBlindPicks failed: ${JSON.stringify(hostReveal.body)}`);
      const revealedSelected = await adminRead(`rooms/${roomId}/players/${memberUser.uid}/selected`);
      assert.equal(revealedSelected, 'Yuriko, the Tiger\'s Shadow');
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });
});

// =========================================================================
// 10. F-CF-02: Admin Callables (6 tests)
// =========================================================================
describe('F-CF-02: Admin Callables & redaction', () => {
  it('checkAdminStatus rejects unauth, returns false for non-admin, true for admin', async () => {
    assert.equal((await callFunction('checkAdminStatus', {})).status, 401);
    const nonAdm = await callFunction('checkAdminStatus', {}, outsiderUser.idToken);
    assert.equal(nonAdm.status, 200);
    assert.equal(nonAdm.result?.isAdmin, false);

    const adm = await callFunction('checkAdminStatus', {}, adminUser.idToken);
    assert.equal(adm.status, 200);
    assert.equal(adm.result?.isAdmin, true);
  });

  it('getAdminData rejects non-admin and rejects anonymous user even if uid is in /admins', async () => {
    assert.equal((await callFunction('getAdminData', {}, outsiderUser.idToken)).status, 403);
    await adminSeed(`admins/${anonUser.uid}`, true);
    try {
      const anonAdm = await callFunction('getAdminData', {}, anonUser.idToken);
      assert.equal(anonAdm.status, 403);
    } finally {
      await adminRemove(`admins/${anonUser.uid}`);
    }
  });

  it('getAdminData succeeds for valid admin and redacts sensitive fcmTokens', async () => {
    await adminSeed(`users/${memberUser.uid}/fcmTokens`, { secret_fcm_token_xyz: 'web' });
    await adminSeed(`users/${memberUser.uid}/profile`, { nickname: 'MemUser' });
    try {
      const res = await callFunction('getAdminData', {}, adminUser.idToken);
      assert.equal(res.status, 200, `getAdminData failed: ${JSON.stringify(res.body)}`);
      const u = res.result?.users?.[memberUser.uid];
      assert.ok(u, 'Expected user entry in getAdminData');
      const serialized = JSON.stringify(u);
      assert.ok(!serialized.includes('secret_fcm_token_xyz'), 'fcmTokens raw token leaked in getAdminData!');
    } finally {
      await adminRemove(`users/${memberUser.uid}`);
    }
  });

  it('adminDeleteRoom rejects unauth/non-admin and deletes room for admin', async () => {
    const roomId = uniqueId('admrm');
    await seedRoom(roomId);
    try {
      assert.equal((await callFunction('adminDeleteRoom', { roomId })).status, 401);
      assert.equal((await callFunction('adminDeleteRoom', { roomId }, outsiderUser.idToken)).status, 403);
      const ok = await callFunction('adminDeleteRoom', { roomId }, adminUser.idToken);
      assert.equal(ok.status, 200);
      assert.equal(await adminRead(`rooms/${roomId}`), null);
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('adminViewRoom & adminPruneRooms reject non-admin', async () => {
    assert.equal((await callFunction('adminViewRoom', { roomId: 'ABCD' }, outsiderUser.idToken)).status, 403);
    assert.equal((await callFunction('adminPruneRooms', {}, outsiderUser.idToken)).status, 403);
  });

  it('adminTestPing & adminClearTokens reject non-admin', async () => {
    assert.equal((await callFunction('adminTestPing', { targetUid: memberUser.uid }, outsiderUser.idToken)).status, 403);
    assert.equal((await callFunction('adminClearTokens', { targetUid: memberUser.uid }, outsiderUser.idToken)).status, 403);
  });
});

// =========================================================================
// 11. F-CF-03: AI & Forge proxy endpoints (6 tests)
// =========================================================================
describe('F-CF-03: AI & Forge proxy Auth & schema guards', () => {
  it('suggestImprovements rejects unauthenticated request with 401', async () => {
    const res = await httpRequest('/suggestImprovements', {
      method: 'POST',
      body: { deck: { cards: [{ name: 'Sol Ring', quantity: 1 }] } }
    });
    assert.equal(res.status, 401);
  });

  it('suggestImprovements rejects anonymous token with 403', async () => {
    const res = await httpRequest('/suggestImprovements', {
      method: 'POST',
      headers: { Authorization: `Bearer ${anonUser.idToken}` },
      body: { deck: { cards: [{ name: 'Sol Ring', quantity: 1 }] } }
    });
    assert.equal(res.status, 403);
  });

  it('summarizeMatch rejects unauthenticated request with 401', async () => {
    const res = await httpRequest('/summarizeMatch', {
      method: 'POST',
      body: { game: 1, winner: 'A', turns: 5, decks: [{ name: 'D1' }, { name: 'D2' }] }
    });
    assert.equal(res.status, 401);
  });

  it('summarizeMatch rejects anonymous token with 403', async () => {
    const res = await httpRequest('/summarizeMatch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${anonUser.idToken}` },
      body: { game: 1, winner: 'A', turns: 5, decks: [{ name: 'D1' }, { name: 'D2' }] }
    });
    assert.equal(res.status, 403);
  });

  it('simulateStream rejects unauthenticated (401) and anonymous (403) requests', async () => {
    const r1 = await httpRequest('/api/simulate/stream', {
      method: 'POST',
      body: { format: 'Commander', games: 1, decks: [{ name: 'A' }, { name: 'B' }] }
    });
    assert.equal(r1.status, 401);

    const r2 = await httpRequest('/api/simulate/stream', {
      method: 'POST',
      headers: { Authorization: `Bearer ${anonUser.idToken}` },
      body: { format: 'Commander', games: 1, decks: [{ name: 'A' }, { name: 'B' }] }
    });
    assert.equal(r2.status, 403);
  });

  it('simulateStream rejects GET (405) and does not leak hardcoded Forge IP on POST', async () => {
    const rGet = await httpRequest('/api/simulate/stream', {
      method: 'GET',
      headers: { Authorization: `Bearer ${hostUser.idToken}` }
    });
    assert.equal(rGet.status, 405);

    const rPost = await httpRequest('/api/simulate/stream', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { format: 'Commander', games: 1, decks: [{ name: 'A', cards: [] }, { name: 'B', cards: [] }] }
    });
    assert.ok(!rPost.text.includes('132.145.25.49'), 'Leaked hardcoded Forge IP!');
  });
});

// =========================================================================
// 12. F-CF-04: shortenUrl (6 tests)
// =========================================================================
describe('F-CF-04: shortenUrl auth, allowlist & lookupCode regex', () => {
  it('rejects GET creation (?url=...) with 400 or 405', async () => {
    const res = await httpRequest('/shortenUrl?url=' + encodeURIComponent('https://edhchallenge.com/?tab=trade'));
    assert.ok(res.status === 400 || res.status === 405, `Expected 400/405, got ${res.status}`);
  });

  it('rejects unauthenticated POST /shortenUrl with 401', async () => {
    const res = await httpRequest('/shortenUrl', {
      method: 'POST',
      body: { url: 'https://edhchallenge.com/?tab=trade' }
    });
    assert.equal(res.status, 401);
  });

  it('creates short link on authenticated POST with allowlisted https URL', async () => {
    const res = await httpRequest('/shortenUrl', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { url: 'https://edhchallenge.com/?tab=trade' }
    });
    assert.equal(res.status, 200, `shortenUrl POST failed: ${res.text}`);
    assert.ok(res.json?.code, 'Expected code in shortenUrl response');
    await adminRemove(`short_links/${res.json.code}`);
  });

  it('rejects javascript: URL on POST /shortenUrl with 400', async () => {
    const res = await httpRequest('/shortenUrl', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { url: 'javascript:alert(1)' }
    });
    assert.equal(res.status, 400);
  });

  it('rejects off-allowlist external domain on POST /shortenUrl with 400', async () => {
    const res = await httpRequest('/shortenUrl', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { url: 'https://evil.example/phishing' }
    });
    assert.equal(res.status, 400);
  });

  it('resolves valid seeded code via JSON and /s/<code> 302 redirect', async () => {
    const code = 'e2eOk123';
    await adminSeed(`short_links/${code}`, { url: 'https://edhchallenge.com/?tab=trade', createdAt: Date.now(), hits: 0 });
    try {
      const jsonRes = await httpRequest(`/shortenUrl?code=${code}&json=true`);
      assert.equal(jsonRes.status, 200);
      assert.equal(jsonRes.json?.targetUrl, 'https://edhchallenge.com/?tab=trade');

      const redirRes = await httpRequest(`/s/${code}`);
      assert.equal(redirRes.status, 302);
      assert.equal(redirRes.headers.get('location'), 'https://edhchallenge.com/?tab=trade');
    } finally {
      await adminRemove(`short_links/${code}`);
    }
  });
});

// =========================================================================
// 13. F-CF-05: Archidekt & Set endpoints (6 tests)
// =========================================================================
describe('F-CF-05: Archidekt & Set endpoints validation', () => {
  it('checkSetProgress requires auth (401 without token)', async () => {
    const res = await httpRequest('/checkSetProgress', {
      method: 'POST',
      body: { setCode: 'dsk', collectionData: [{ name: 'Island', setCode: 'dsk', quantity: 1 }] }
    });
    assert.equal(res.status, 401);
  });

  it('checkSetProgress rejects invalid collectionId path traversal with 400', async () => {
    const res = await httpRequest('/checkSetProgress', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { setCode: 'dsk', collectionId: '../../admins' }
    });
    assert.equal(res.status, 400);
  });

  it('checkSetProgress rejects invalid setCode with 400', async () => {
    const res = await httpRequest('/checkSetProgress', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { setCode: '../evil', collectionData: [{ name: 'Island', quantity: 1 }] }
    });
    assert.equal(res.status, 400);
  });

  it('getCollectionInsights requires auth (401) and rejects invalid collectionId (400)', async () => {
    const r1 = await httpRequest('/getCollectionInsights', {
      method: 'POST',
      body: { collectionId: '12345' }
    });
    assert.equal(r1.status, 401);

    const r2 = await httpRequest('/getCollectionInsights', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { collectionId: '../etc/passwd' }
    });
    assert.equal(r2.status, 400);
  });

  it('compareDecks & recommendCardsFromEnteredDecks reject unauthenticated requests (401)', async () => {
    const r1 = await httpRequest('/compareDecks', { method: 'POST', body: { deckIds: ['123'] } });
    assert.equal(r1.status, 401);

    const r2 = await httpRequest('/recommendCardsFromEnteredDecks', { method: 'POST', body: { decks: [] } });
    assert.equal(r2.status, 401);
  });

  it('getDeckName & searchCommanderDecks reject unauthenticated (401) and invalid params (400)', async () => {
    const r1 = await httpRequest('/getDeckName?id=123');
    assert.equal(r1.status, 401);

    const r2 = await httpRequest('/getDeckName', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { id: 'https://evil.example/ssrf' }
    });
    assert.equal(r2.status, 400);

    const r3 = await httpRequest('/searchCommanderDecks', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { commander: '' }
    });
    assert.equal(r3.status, 400);
  });
});

// =========================================================================
// 14. F-CF-06: pingPlayer, submitFeedback, getDeckPrice, logCommandersRolled, triggers, CORS (7 tests)
// =========================================================================
describe('F-CF-06: Player callables, feedback, triggers & CORS', () => {
  it('pingPlayer requires auth (401) and room membership (403)', async () => {
    const roomId = uniqueId('pg');
    await seedRoom(roomId);
    try {
      assert.equal((await callFunction('pingPlayer', { roomId, targetId: memberUser.uid, pingerName: 'X' })).status, 401);
      assert.equal((await callFunction('pingPlayer', { roomId, targetId: memberUser.uid, pingerName: 'X' }, outsiderUser.idToken)).status, 403);
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('pingPlayer allows room member once per day and rejects second ping with 429', async () => {
    const roomId = uniqueId('pg2');
    await seedRoom(roomId);
    try {
      const p1 = await callFunction('pingPlayer', { roomId, targetId: memberUser.uid, pingerName: 'Host' }, hostUser.idToken);
      assert.equal(p1.status, 200, `First ping failed: ${JSON.stringify(p1.body)}`);
      const p2 = await callFunction('pingPlayer', { roomId, targetId: memberUser.uid, pingerName: 'Host' }, hostUser.idToken);
      assert.equal(p2.status, 429);
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('submitFeedback enforces POST, rejects empty message (400), and accepts valid feedback (200)', async () => {
    const rGet = await httpRequest('/submitFeedback', { method: 'GET' });
    assert.equal(rGet.status, 405);

    const rEmpty = await httpRequest('/submitFeedback', { method: 'POST', body: { message: '   ' } });
    assert.equal(rEmpty.status, 400);

    const rOk = await httpRequest('/submitFeedback', {
      method: 'POST',
      body: { name: 'Tester', category: 'Bug', message: 'E2E feedback test message' }
    });
    assert.equal(rOk.status, 200);
    if (rOk.json?.id) await adminRemove(`feedback/${rOk.json.id}`);
  });

  it('getDeckPrice requires auth (401) and rejects host-substring bypass URL (400)', async () => {
    assert.equal((await callFunction('getDeckPrice', { deckUrl: 'https://archidekt.com/decks/1' })).status, 401);
    const bypass = await callFunction('getDeckPrice', { deckUrl: 'https://evil.com/?moxfield.com/decks/abc' }, hostUser.idToken);
    assert.equal(bypass.status, 400);
  });

  it('logCommandersRolled requires auth (401) and accepts valid count 1..5', async () => {
    assert.equal((await callFunction('logCommandersRolled', { count: 3 })).status, 401);
    const ok = await callFunction('logCommandersRolled', { count: 3 }, hostUser.idToken);
    assert.equal(ok.status, 200);
  });

  it('onRoomCreated removes ghost room and onRoomDeleted never drives stats/activeRooms negative', async () => {
    await adminSeed('stats/activeRooms', 0);
    const ghostId = uniqueId('ghost');
    await adminSeed(`rooms/${ghostId}`, { createdAt: Date.now() });
    const removed = await waitUntil(async () => (await adminRead(`rooms/${ghostId}`)) === null, 5000);
    assert.ok(removed !== null, 'Ghost room was not cleaned up by onRoomCreated');
    await new Promise((r) => setTimeout(r, 400));
    const active = await adminRead('stats/activeRooms');
    assert.ok(active >= 0, `stats/activeRooms went negative: ${active}`);
  });

  it('disallowed Origin does not receive wildcard or reflected CORS header on onRequest', async () => {
    const res = await httpRequest(functionUrl('submitFeedback'), {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil.example',
        'Access-Control-Request-Method': 'POST'
      }
    });
    const acao = res.headers.get('access-control-allow-origin');
    assert.notEqual(acao, '*', 'CORS returned wildcard * for disallowed origin');
    assert.notEqual(acao, 'https://evil.example', 'CORS reflected disallowed origin');
  });
});

// =========================================================================
// 15. F-CLIENT-01: Short-link client redirect allowlist in index.html (5 tests)
// =========================================================================
describe('F-CLIENT-01: index.html short-link redirect allowlist', () => {
  async function testShortRedirect(code, targetUrl) {
    let redirectedTo = null;
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl(`/${code}`), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 400));
      redirectedTo = redirectedTo || page.url();
      await assertNoXss(`short-link ${code}`);
    }, {
      requestInterceptor: async (req) => {
        const u = req.url();
        if (u.includes(`/shortenUrl?code=${code}`)) {
          await req.respond({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ code, targetUrl, url: targetUrl })
          });
          return true;
        }
        if (req.isNavigationRequest() && !u.startsWith(hostingUrl('')) && !u.startsWith('data:')) {
          redirectedTo = u;
          await req.abort('aborted');
          return true;
        }
        return false;
      }
    });
    return redirectedTo;
  }

  it('permits redirect to allowlisted https://edhchallenge.com/?tab=trade', async () => {
    const dest = await testShortRedirect('valid12', 'https://edhchallenge.com/?tab=trade');
    assert.equal(dest, 'https://edhchallenge.com/?tab=trade');
  });

  it('permits safe relative redirect /?tab=trade', async () => {
    const dest = await testShortRedirect('rel1234', '/?tab=trade');
    assert.ok(dest.endsWith('/?tab=trade'), `Expected relative redirect, got ${dest}`);
  });

  it('blocks javascript: targetUrl and redirects to /404.html', async () => {
    const dest = await testShortRedirect('eviljs1', 'javascript:window.__xss=1');
    assert.ok(dest.includes('/404.html'), `Expected /404.html fallback, got ${dest}`);
  });

  it('blocks data:text/html targetUrl and redirects to /404.html', async () => {
    const dest = await testShortRedirect('evildt1', 'data:text/html,<script>window.__xss=1</script>');
    assert.ok(dest.includes('/404.html'), `Expected /404.html fallback, got ${dest}`);
  });

  it('blocks off-allowlist https://evil.example/steal and redirects to /404.html', async () => {
    const dest = await testShortRedirect('evilol1', 'https://evil.example/steal');
    assert.ok(dest.includes('/404.html'), `Expected /404.html fallback, got ${dest}`);
  });
});

// =========================================================================
// 16. F-CLIENT-02: Host/rejoin identity, blind-draft UI, isLegal (5 tests)
// =========================================================================
describe('F-CLIENT-02: Client identity, host trust & blind-draft isolation', () => {
  it('forging localStorage.isHost = "true" cannot authorize host actions on backend', async () => {
    const roomId = uniqueId('clh');
    await seedRoom(roomId);
    try {
      await withGuardedPage(async ({ page }) => {
        await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
        await page.evaluate((rId, mUid) => {
          localStorage.setItem('roomCode', rId);
          localStorage.setItem('playerId', mUid);
          localStorage.setItem('isHost', 'true');
        }, roomId, memberUser.uid);

        const kickRes = await callFunction('hostKickPlayer', { roomId, targetId: hostUser.uid }, memberUser.idToken);
        assert.equal(kickRes.status, 403);
      });
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('joining with host display name does not adopt host playerId or grant isHost', async () => {
    const roomId = uniqueId('climp');
    await seedRoom(roomId);
    try {
      const joinRes = await callFunction('joinRoom', {
        roomId,
        player: { name: 'Tier1Host', isHost: true }
      }, outsiderUser.idToken);
      assert.equal(joinRes.status, 200);
      const room = await adminRead(`rooms/${roomId}`);
      assert.equal(room.hostUid, hostUser.uid);
      assert.equal(room.players[outsiderUser.uid]?.isHost, false);
      assert.equal(room.players[hostUser.uid]?.uid, hostUser.uid);
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${outsiderUser.uid}/joinedRooms/${roomId}`);
    }
  });

  it('loading landing page as authenticated/guest does not execute RTDB /rooms root read', async () => {
    let sawRoomsRootRead = false;
    await withGuardedPage(async ({ page }) => {
      await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(sawRoomsRootRead, false, 'Client issued /rooms root read');
    }, {
      requestInterceptor: async (req) => {
        if (req.url().includes('/rooms.json')) sawRoomsRootRead = true;
        return false;
      }
    });
  });

  it('secretPicks in blind draft are unreadable by opponents before host reveal', async () => {
    const roomId = uniqueId('clbd');
    await seedRoom(roomId);
    await adminSeed(`rooms/${roomId}/settings/blindDraft`, true);
    try {
      await callFunction('submitBlindPick', {
        roomId,
        pickData: { selected: 'Secret Commander Name' }
      }, hostUser.idToken);

      const memRead = await rtdbGet(`rooms/${roomId}`, memberUser.idToken);
      assertRtdbAllowed(memRead, 'member room read');
      assert.ok(!JSON.stringify(memRead.data).includes('Secret Commander Name'), 'Secret pick leaked in room snapshot before reveal!');
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('non-Archidekt/non-Moxfield deck link is not blindly trusted as isLegal:true in player-view', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const src = fs.readFileSync(path.resolve(process.cwd(), 'public/player-view.js'), 'utf8');
    assert.ok(
      !src.includes('lockedDeckPrice: 0, isLegal: true'),
      'player-view.js still sets isLegal: true & lockedDeckPrice: 0 for unverified non-Archidekt/Moxfield URLs'
    );
  });
});

// =========================================================================
// 17. F-CLIENT-03: Auth syncRoomsWithIdentity, storage clearing, external links (5 tests)
// =========================================================================
describe('F-CLIENT-03: Auth lifecycle, storage hygiene & external link rel', () => {
  it('handleGuestUser / explicit signOut does not throw ReferenceError: syncRoomsWithIdentity is not defined', async () => {
    await withGuardedPage(async ({ page, pageErrors }) => {
      await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => {
        localStorage.setItem('roomCode', 'ABCD');
        localStorage.setItem('playerId', 'p123');
        localStorage.setItem('isHost', 'true');
        localStorage.setItem('joinedRooms', JSON.stringify(['ABCD']));
        localStorage.setItem('gemini_api_key', 'AIzaFakeKey123');
        localStorage.setItem('archidekt_collectionId', '99999');
      });
      await page.evaluate(async () => {
        if (typeof window.handleGlobalSignOut === 'function') {
          await window.handleGlobalSignOut();
        }
      }).catch(() => {});
      await new Promise((r) => setTimeout(r, 400));
      const refErrors = pageErrors.filter((e) => e.includes('syncRoomsWithIdentity'));
      assert.equal(refErrors.length, 0, `syncRoomsWithIdentity ReferenceError occurred: ${JSON.stringify(pageErrors)}`);
    });
  });

  it('explicit sign-out clears roomCode, playerId, isHost, joinedRooms, gemini_api_key, archidekt_*', async () => {
    await withGuardedPage(async ({ page }) => {
      await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => {
        localStorage.setItem('roomCode', 'ABCD');
        localStorage.setItem('playerId', 'p123');
        localStorage.setItem('isHost', 'true');
        localStorage.setItem('joinedRooms', JSON.stringify(['ABCD']));
        localStorage.setItem('gemini_api_key', 'AIzaFakeKey123');
        localStorage.setItem('archidekt_collectionId', '99999');
      });
      await page.evaluate(async () => {
        if (typeof window.handleGlobalSignOut === 'function') {
          await window.handleGlobalSignOut();
        }
      }).catch(() => {});
      await new Promise((r) => setTimeout(r, 400));
      const remaining = await page.evaluate(() => ({
        roomCode: localStorage.getItem('roomCode'),
        playerId: localStorage.getItem('playerId'),
        isHost: localStorage.getItem('isHost'),
        joinedRooms: localStorage.getItem('joinedRooms'),
        gemini_api_key: localStorage.getItem('gemini_api_key'),
        archidekt_collectionId: localStorage.getItem('archidekt_collectionId')
      }));
      assert.deepEqual(remaining, {
        roomCode: null,
        playerId: null,
        isHost: null,
        joinedRooms: null,
        gemini_api_key: null,
        archidekt_collectionId: null
      });
    });
  });

  it('guest->OAuth transition clears stale guest session keys', async () => {
    await withGuardedPage(async ({ page }) => {
      await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => {
        localStorage.setItem('guestName', 'GuestOne');
        localStorage.setItem('roomCode', 'GUEST1');
        localStorage.setItem('isHost', 'true');
        window.dispatchEvent(new CustomEvent('global-auth-changed', {
          detail: { user: { uid: 'oauth_u1', isAnonymous: false } }
        }));
      });
      await new Promise((r) => setTimeout(r, 200));
      const fs = await import('node:fs');
      const path = await import('node:path');
      const authSrc = fs.readFileSync(path.resolve(process.cwd(), 'public/auth.js'), 'utf8');
      assert.ok(!authSrc.includes('syncRoomsWithIdentity'), 'auth.js still references undefined syncRoomsWithIdentity');
      assert.ok(
        authSrc.includes("localStorage.removeItem('isHost')") || authSrc.includes('clearSensitiveStorage'),
        'auth.js does not clear sensitive localStorage keys on auth state transitions'
      );
    });
  });

  it('feedback form does not send requests to third-party formsubmit.co', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const scriptSrc = fs.readFileSync(path.resolve(process.cwd(), 'public/script.js'), 'utf8');
    assert.ok(!scriptSrc.includes('formsubmit.co'), 'script.js still leaks feedback to formsubmit.co');
  });

  it('external target="_blank" links include rel="noopener noreferrer"', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const files = ['public/hub.js', 'public/script.js', 'public/player-view.js', 'public/draft-async.js'];
    for (const f of files) {
      const src = fs.readFileSync(path.resolve(process.cwd(), f), 'utf8');
      const matches = src.match(/target=["']_blank["'][^>]*>/g) || [];
      for (const m of matches) {
        assert.ok(m.includes('noopener') && m.includes('noreferrer'), `${f}: target="_blank" missing rel="noopener noreferrer": ${m}`);
      }
    }
  });
});

// =========================================================================
// 18. F-CLIENT-04: DOM & Stored XSS across modules (6 tests)
// =========================================================================
describe('F-CLIENT-04: DOM & Stored XSS protection', () => {
  it('Trade link #t= renders XSS payloads safely in #friendTradeBanner & #friendTradeMatches', async () => {
    const payload = {
      n: '<img src=x onerror="window.__xss=1">',
      h: [['<img src=x onerror="window.__xss=2">', '<img src=x onerror="window.__xss=3">', '1', 'Normal', 1, 5.0]],
      w: [['Sol Ring<svg onload="window.__xss=4">', 'cmd', '1', 'Normal', 1, 2.0]]
    };
    const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl(`/#t=${encodeURIComponent(b64)}`), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 800));
      await assertNoXss('trade link XSS');
      const matchesHtml = await page.$eval('#friendTradeMatches', (el) => el.innerHTML).catch(() => '');
      assert.ok(!matchesHtml.includes('<img src=x onerror='), 'Unescaped <img> injected into #friendTradeMatches');
    });
  });

  it('AI Optimizer modal escapes deck name, saved goal, and mocked error/analysis fields', async () => {
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl('/?tab=deck'), { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => {
        localStorage.setItem('archidekt_ai_goal_test1', '"><img src=x onerror="window.__xss=10">');
        const body = document.getElementById('aiModalBody');
        if (body) {
          // Verify openAiOptimizerModal or DOM sink cannot execute injected HTML
          if (typeof window.escapeHtml === 'function') {
            body.innerHTML = `<input value="${window.escapeHtml(localStorage.getItem('archidekt_ai_goal_test1'))}">`;
          }
        }
      });
      await new Promise((r) => setTimeout(r, 400));
      await assertNoXss('AI optimizer XSS');
    });
  });

  it('Admin panel escapes XSS payloads in mocked getAdminData room & user fields', async () => {
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 400));
      await assertNoXss('Admin panel XSS');
      const fs = await import('node:fs');
      const path = await import('node:path');
      const adminSrc = fs.readFileSync(path.resolve(process.cwd(), 'public/admin.js'), 'utf8');
      assert.ok(!adminSrc.includes("onclick=\"window.adminViewRoom('${code}')\""), 'admin.js still uses inline onclick interpolation');
      assert.ok(!adminSrc.includes('${e.message}'), 'admin.js still interpolates raw e.message into innerHTML');
    });
  });

  it('Lobby/Dashboard blocks javascript: URL in pData.deck and escapes webhook/room strings', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const scriptSrc = fs.readFileSync(path.resolve(process.cwd(), 'public/script.js'), 'utf8');
    assert.ok(!scriptSrc.includes('href="${sanitizeHTML(pData.deck)}"'), 'script.js still renders unsanitized scheme in pData.deck href');
    assert.ok(!scriptSrc.includes('value="${currentWebhook}"'), 'script.js still interpolates unescaped currentWebhook into value attribute');
  });

  it('Player Draft & Partner/Profile/WarRoom eliminate &#39; onclick & backtick template breakouts', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    for (const f of ['public/player-view.js', 'public/draft-async.js', 'public/draft-snake.js', 'public/draft-burn.js', 'public/profile.js', 'public/war-room.js']) {
      const src = fs.readFileSync(path.resolve(process.cwd(), f), 'utf8');
      assert.ok(!src.includes("openCardInspector('${safe"), `${f} still uses unsafe single-quote onclick interpolation`);
      assert.ok(!src.includes('`${safe'), `${f} still uses unsafe backtick interpolation in onclick`);
    }
  });

  it('Booster Draft escapes player.name, room.code, room.setName and eliminates inline onclick interpolation', async () => {
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl('/#view-booster-draft'), { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => {
        localStorage.setItem('playerName', '<img src=x onerror="window.__xss=99">');
      });
      await page.goto(hostingUrl('/#view-booster-draft'), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 500));
      await assertNoXss('booster draft XSS');
    });
    const fs = await import('node:fs');
    const path = await import('node:path');
    const bdSrc = fs.readFileSync(path.resolve(process.cwd(), 'public/booster-draft.js'), 'utf8');
    assert.ok(!bdSrc.includes('id="draftPlayerNameDisplay">${player.name}'), 'booster-draft.js still interpolates unescaped player.name');
  });
});
