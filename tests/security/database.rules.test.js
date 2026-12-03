const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DB_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const NAMESPACE = process.env.RTDB_NAMESPACE || 'demo-commander-challenge-default-rtdb';

if (!DB_HOST || !AUTH_HOST) {
  throw new Error(
    'FIREBASE_DATABASE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST must be set. ' +
    'Run via: firebase emulators:exec --only database,auth --project demo-commander-challenge "node --test tests/security/database.rules.test.js"'
  );
}

async function createEmulatorUser(email, password) {
  const payload = email
    ? { email, password, returnSecureToken: true }
    : { returnSecureToken: true };
  const res = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }
  );
  const data = await res.json();
  assert.equal(res.status, 200, `Auth emulator signUp failed: ${JSON.stringify(data)}`);
  return { uid: data.localId, token: data.idToken };
}

async function dbReq(method, dbPath, { token = null, owner = false, body = undefined } = {}) {
  const cleanPath = dbPath.startsWith('/') ? dbPath : `/${dbPath}`;
  let url = `http://${DB_HOST}${cleanPath}.json?ns=${encodeURIComponent(NAMESPACE)}`;
  const headers = { 'Content-Type': 'application/json' };
  if (owner) {
    headers.Authorization = 'Bearer owner';
  } else if (token) {
    url += `&auth=${encodeURIComponent(token)}`;
  }

  const init = {
    method,
    headers
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  const text = await res.text();
  let parsed = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // leave raw text
  }
  return { status: res.status, data: parsed };
}

function assertAllowed(res, context) {
  assert.equal(res.status, 200, `Expected 200 ALLOW for ${context}, got ${res.status}: ${JSON.stringify(res.data)}`);
}

function assertDenied(res, context) {
  assert.ok(
    res.status === 401 || res.status === 403,
    `Expected 401/403 DENY for ${context}, got ${res.status}: ${JSON.stringify(res.data)}`
  );
}

let anonUser;
let hostUser;
let memberUser;
let outsiderUser;

test.before(async () => {
  const rulesJson = fs.readFileSync(path.resolve(__dirname, '..', '..', 'database.rules.json'), 'utf8');
  const rulesRes = await fetch(
    `http://${DB_HOST}/.settings/rules.json?ns=${encodeURIComponent(NAMESPACE)}`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer owner'
      },
      body: rulesJson
    }
  );
  assert.equal(rulesRes.status, 200, `Failed to load database.rules.json into RTDB emulator: ${await rulesRes.text()}`);

  anonUser = await createEmulatorUser();
  hostUser = await createEmulatorUser('host@test.local', 'Password123!');
  memberUser = await createEmulatorUser('member@test.local', 'Password123!');
  outsiderUser = await createEmulatorUser('outsider@test.local', 'Password123!');

  // Reset entire database via owner bypass
  assertAllowed(await dbReq('DELETE', '/', { owner: true }), 'reset root');
});

// 1. F-RTDB-01: /webhooks/$roomId
test('1. F-RTDB-01: /webhooks/$roomId denies all client reads and writes (unauth, anon, host, member)', async () => {
  await dbReq('PUT', '/webhooks/ROOM1', { owner: true, body: { url: 'https://discord.com/api/webhooks/1/abc' } });
  await dbReq('PUT', '/rooms/ROOM1', {
    owner: true,
    body: {
      hostUid: hostUser.uid,
      memberUids: { [hostUser.uid]: true, [memberUser.uid]: true },
      settings: { status: 'waiting' }
    }
  });

  for (const [label, token] of [
    ['unauth', null],
    ['anon', anonUser.token],
    ['host', hostUser.token],
    ['member', memberUser.token]
  ]) {
    assertDenied(await dbReq('GET', '/webhooks/ROOM1', { token }), `GET webhook as ${label}`);
    assertDenied(
      await dbReq('PUT', '/webhooks/ROOM1', { token, body: { url: 'https://discord.com/api/webhooks/2/xyz' } }),
      `PUT webhook as ${label}`
    );
    assertDenied(
      await dbReq('PATCH', '/webhooks/ROOM1', { token, body: { url: 'https://discord.com/api/webhooks/3/xyz' } }),
      `PATCH webhook as ${label}`
    );
    assertDenied(await dbReq('DELETE', '/webhooks/ROOM1', { token }), `DELETE webhook as ${label}`);
  }
});

// 2. F-RTDB-04: /hall_of_fame read
test('2. F-RTDB-04: /hall_of_fame and /hall_of_fame/records allow unauthenticated read', async () => {
  await dbReq('PUT', '/hall_of_fame/records/rec1', {
    owner: true,
    body: { winner: 'Alice', commander: 'Atraxa', date: '2026-11-01' }
  });
  assertAllowed(await dbReq('GET', '/hall_of_fame'), 'GET /hall_of_fame unauth');
  assertAllowed(await dbReq('GET', '/hall_of_fame/records'), 'GET /hall_of_fame/records unauth');
});

// 3. F-RTDB-04: /hall_of_fame write denied
test('3. F-RTDB-04: /hall_of_fame/records denies client PUT, PATCH, DELETE (anon and auth)', async () => {
  for (const [label, token] of [['unauth', null], ['anon', anonUser.token], ['host', hostUser.token]]) {
    assertDenied(
      await dbReq('PUT', '/hall_of_fame/records/rec2', { token, body: { winner: 'Fake', date: '2026-11-19' } }),
      `PUT /hall_of_fame/records/rec2 as ${label}`
    );
    assertDenied(
      await dbReq('PATCH', '/hall_of_fame/records', { token, body: { rec2: { winner: 'Fake' } } }),
      `PATCH /hall_of_fame/records as ${label}`
    );
    assertDenied(
      await dbReq('DELETE', '/hall_of_fame/records/rec1', { token }),
      `DELETE /hall_of_fame/records/rec1 as ${label}`
    );
  }
});

// 4. F-RTDB-06: private admin/system paths denied
test('4. F-RTDB-06: /short_links, /cached_collections, /admins, /feedback deny all client reads & writes', async () => {
  await dbReq('PUT', '/short_links/abcde', { owner: true, body: { url: 'https://edhchallenge.com/?room=1' } });
  await dbReq('PUT', '/cached_collections/123', { owner: true, body: { cards: [] } });
  await dbReq('PUT', `/admins/${hostUser.uid}`, { owner: true, body: true });
  await dbReq('PUT', '/feedback/fb1', { owner: true, body: { text: 'hello' } });

  for (const p of ['/short_links', '/short_links/abcde', '/cached_collections', '/cached_collections/123', '/admins', '/feedback']) {
    for (const [label, token] of [['unauth', null], ['host', hostUser.token]]) {
      assertDenied(await dbReq('GET', p, { token }), `GET ${p} as ${label}`);
      assertDenied(await dbReq('PUT', p, { token, body: { x: 1 } }), `PUT ${p} as ${label}`);
      assertDenied(await dbReq('DELETE', p, { token }), `DELETE ${p} as ${label}`);
    }
  }
});

// 5. F-RTDB-06: /stats, /global_archives public read
test('5. F-RTDB-06: /stats and /global_archives allow unauthenticated read', async () => {
  await dbReq('PUT', '/stats', { owner: true, body: { totalDrafts: 42 } });
  await dbReq('PUT', '/global_archives/cards', { owner: true, body: { SolRing: 10 } });

  assertAllowed(await dbReq('GET', '/stats'), 'GET /stats unauth');
  assertAllowed(await dbReq('GET', '/global_archives'), 'GET /global_archives unauth');
});

// 6. F-RTDB-06: /stats, /global_archives write denied
test('6. F-RTDB-06: /stats and /global_archives deny authenticated client writes', async () => {
  for (const p of ['/stats', '/global_archives']) {
    assertDenied(await dbReq('PUT', p, { token: hostUser.token, body: { totalDrafts: 999 } }), `PUT ${p}`);
    assertDenied(await dbReq('PATCH', p, { token: hostUser.token, body: { hacked: true } }), `PATCH ${p}`);
    assertDenied(await dbReq('DELETE', p, { token: hostUser.token }), `DELETE ${p}`);
  }
});

// 7. F-RTDB-05: /users/$uid read isolation
test('7. F-RTDB-05: /users/$uid allows owner read and denies other UID / unauth', async () => {
  await dbReq('PUT', `/users/${hostUser.uid}/profile`, {
    owner: true,
    body: { nickname: 'HostPlayer', provider: 'Google', updatedAt: 1700000000 }
  });
  assertAllowed(await dbReq('GET', `/users/${hostUser.uid}`, { token: hostUser.token }), 'owner GET /users/$uid');
  assertDenied(await dbReq('GET', `/users/${hostUser.uid}`, { token: memberUser.token }), 'other GET /users/$uid');
  assertDenied(await dbReq('GET', `/users/${hostUser.uid}`), 'unauth GET /users/$uid');
});

// 8. F-RTDB-05: /users/$uid root write denied
test('8. F-RTDB-05: /users/$uid root denies direct PUT by owner', async () => {
  assertDenied(
    await dbReq('PUT', `/users/${hostUser.uid}`, {
      token: hostUser.token,
      body: { profile: { nickname: 'A' }, stats: { wins: 99 } }
    }),
    'owner PUT /users/$uid root'
  );
});

// 9. F-RTDB-05: /users/$uid/stats & wins write denied
test('9. F-RTDB-05: /users/$uid/stats/wins and /users/$uid/wins deny owner writes', async () => {
  assertDenied(
    await dbReq('PUT', `/users/${hostUser.uid}/stats/wins`, { token: hostUser.token, body: 999 }),
    'owner PUT stats/wins'
  );
  assertDenied(
    await dbReq('PUT', `/users/${hostUser.uid}/wins`, { token: hostUser.token, body: 999 }),
    'owner PUT wins'
  );
});

// 10. F-RTDB-05: /users/$uid/profile validation
test('10. F-RTDB-05: /users/$uid/profile validates allowed fields and rejects wins/oversized nickname', async () => {
  assertAllowed(
    await dbReq('PUT', `/users/${hostUser.uid}/profile`, {
      token: hostUser.token,
      body: { nickname: 'ValidNick', provider: 'Discord', updatedAt: 1700000100 }
    }),
    'owner valid PUT profile'
  );
  assertDenied(
    await dbReq('PATCH', `/users/${hostUser.uid}/profile`, {
      token: hostUser.token,
      body: { wins: 500 }
    }),
    'owner PATCH profile with unknown key wins'
  );
  assertDenied(
    await dbReq('PUT', `/users/${hostUser.uid}/profile`, {
      token: hostUser.token,
      body: { nickname: 'X'.repeat(65), provider: 'Google' }
    }),
    'owner PUT profile with >64 char nickname'
  );
});

// 11. F-RTDB-05: collectionPrefs, tradeBinder, fcmTokens, joinedRooms
test('11. F-RTDB-05: /users/$uid subtrees enforce schema, empty binder support, and cross-UID isolation', async () => {
  assertAllowed(
    await dbReq('PUT', `/users/${hostUser.uid}/collectionPrefs`, {
      token: hostUser.token,
      body: {
        collectionId: '12345',
        deckIds: '1,2',
        deckNames: { '1': 'Atraxa' },
        customDecks: [{ id: 'c1', name: 'My Custom', text: '1 Sol Ring' }],
        savedCollection: { sourceType: 'archidekt', collectionId: '12345', cardCount: 100, updatedAt: 1700000200 },
        updatedAt: 1700000200
      }
    }),
    'owner valid PUT collectionPrefs'
  );
  assertAllowed(
    await dbReq('DELETE', `/users/${hostUser.uid}/collectionPrefs/savedCollection`, { token: hostUser.token }),
    'owner DELETE savedCollection'
  );
  assertDenied(
    await dbReq('PATCH', `/users/${hostUser.uid}/collectionPrefs`, {
      token: hostUser.token,
      body: { unexpectedProp: 'bad' }
    }),
    'owner PATCH collectionPrefs with unknown key'
  );

  // Empty haves/wants (RTDB strips []) + populated
  assertAllowed(
    await dbReq('PUT', `/users/${hostUser.uid}/tradeBinder`, {
      token: hostUser.token,
      body: { haves: [], wants: [], updatedAt: 1700000300 }
    }),
    'owner PUT empty tradeBinder'
  );
  assertAllowed(
    await dbReq('PUT', `/users/${hostUser.uid}/tradeBinder`, {
      token: hostUser.token,
      body: { haves: [{ name: 'Sol Ring' }], wants: [{ name: 'Mana Crypt' }], updatedAt: 1700000400 }
    }),
    'owner PUT populated tradeBinder'
  );

  const validToken = 'fcm_token_example_1234567890';
  assertAllowed(
    await dbReq('PUT', `/users/${hostUser.uid}/fcmTokens/${validToken}`, { token: hostUser.token, body: 'web' }),
    'owner PUT valid fcmToken'
  );
  assertDenied(
    await dbReq('PUT', `/users/${hostUser.uid}/fcmTokens/short`, { token: hostUser.token, body: 'web' }),
    'owner PUT too-short fcmToken'
  );

  assertAllowed(
    await dbReq('PUT', `/users/${hostUser.uid}/joinedRooms/ABCD`, { token: hostUser.token, body: true }),
    'owner PUT valid joinedRooms'
  );
  assertDenied(
    await dbReq('PUT', `/users/${hostUser.uid}/joinedRooms/BAD!`, { token: hostUser.token, body: true }),
    'owner PUT invalid roomId in joinedRooms'
  );
  assertDenied(
    await dbReq('PUT', `/users/${memberUser.uid}/joinedRooms/ABCD`, { token: hostUser.token, body: true }),
    'cross-UID PUT joinedRooms'
  );
});

// 12. F-RTDB-02: /rooms root denied
test('12. F-RTDB-02: /rooms root denies unauth and auth GET/PUT', async () => {
  assertDenied(await dbReq('GET', '/rooms'), 'unauth GET /rooms');
  assertDenied(await dbReq('GET', '/rooms', { token: hostUser.token }), 'auth GET /rooms');
  assertDenied(await dbReq('PUT', '/rooms', { token: hostUser.token, body: {} }), 'auth PUT /rooms');
});

// 13. F-RTDB-02: invalid roomId or malformed create denied
test('13. F-RTDB-02: /rooms/$roomId rejects invalid roomId, missing settings, or mismatched hostUid', async () => {
  assertDenied(
    await dbReq('PUT', '/rooms/BAD!', {
      token: hostUser.token,
      body: { hostUid: hostUser.uid, memberUids: { [hostUser.uid]: true }, settings: { status: 'waiting' } }
    }),
    'PUT /rooms/BAD! invalid key'
  );
  assertDenied(
    await dbReq('PUT', '/rooms/R1', {
      token: hostUser.token,
      body: { hostUid: hostUser.uid, memberUids: { [hostUser.uid]: true } }
    }),
    'PUT /rooms/R1 without settings'
  );
  assertDenied(
    await dbReq('PUT', '/rooms/R2', {
      token: hostUser.token,
      body: { hostUid: memberUser.uid, memberUids: { [hostUser.uid]: true }, settings: { status: 'waiting' } }
    }),
    'PUT /rooms/R2 with wrong hostUid'
  );
});

// 14. F-RTDB-02: valid room create
test('14. F-RTDB-02: /rooms/ABCD allows valid creation by host', async () => {
  assertAllowed(
    await dbReq('PUT', '/rooms/ABCD', {
      token: hostUser.token,
      body: {
        hostUid: hostUser.uid,
        createdAt: 1700001000,
        memberUids: { [hostUser.uid]: true },
        settings: { status: 'waiting', draftMode: 'commander' },
        players: {
          [hostUser.uid]: { name: 'Host', uid: hostUser.uid, isHost: true, online: true }
        }
      }
    }),
    'Host valid PUT /rooms/ABCD'
  );

  // Host adds memberUser to memberUids and players for subsequent tests
  assertAllowed(
    await dbReq('PUT', `/rooms/ABCD/memberUids/${memberUser.uid}`, { token: hostUser.token, body: true }),
    'Host adds memberUser to memberUids'
  );
  assertAllowed(
    await dbReq('PUT', `/rooms/ABCD/players/${memberUser.uid}`, {
      token: memberUser.token,
      body: { name: 'Member', uid: memberUser.uid, isHost: false, online: true }
    }),
    'Member joins /rooms/ABCD/players'
  );
});

// 15. F-RTDB-02: room read isolation
test('15. F-RTDB-02: /rooms/ABCD allows Host/Member read and denies Outsider/Unauth', async () => {
  assertAllowed(await dbReq('GET', '/rooms/ABCD', { token: hostUser.token }), 'Host GET /rooms/ABCD');
  assertAllowed(await dbReq('GET', '/rooms/ABCD', { token: memberUser.token }), 'Member GET /rooms/ABCD');
  assertDenied(await dbReq('GET', '/rooms/ABCD', { token: outsiderUser.token }), 'Outsider GET /rooms/ABCD');
  assertDenied(await dbReq('GET', '/rooms/ABCD'), 'Unauth GET /rooms/ABCD');
});

// 16. F-RTDB-02: room deletion host-only
test('16. F-RTDB-02: /rooms/ABCD denies Member DELETE and allows Host DELETE', async () => {
  assertDenied(await dbReq('DELETE', '/rooms/ABCD', { token: memberUser.token }), 'Member DELETE /rooms/ABCD');
  assertAllowed(await dbReq('DELETE', '/rooms/ABCD', { token: hostUser.token }), 'Host DELETE /rooms/ABCD');

  // Re-create /rooms/ABCD for remaining room tests
  assertAllowed(
    await dbReq('PUT', '/rooms/ABCD', {
      token: hostUser.token,
      body: {
        hostUid: hostUser.uid,
        createdAt: 1700001000,
        memberUids: { [hostUser.uid]: true, [memberUser.uid]: true },
        settings: { status: 'waiting', draftMode: 'commander' },
        players: {
          [hostUser.uid]: { name: 'Host', uid: hostUser.uid, isHost: true, online: true },
          [memberUser.uid]: { name: 'Member', uid: memberUser.uid, isHost: false, online: true }
        }
      }
    }),
    'Re-create /rooms/ABCD'
  );
});

// 17. F-RTDB-02: settings host-only + validation
test('17. F-RTDB-02: /rooms/ABCD/settings allows valid Host writes and denies Member or invalid status', async () => {
  assertDenied(
    await dbReq('PATCH', '/rooms/ABCD/settings', { token: memberUser.token, body: { status: 'rolling' } }),
    'Member PATCH settings'
  );
  assertAllowed(
    await dbReq('PATCH', '/rooms/ABCD/settings', { token: hostUser.token, body: { status: 'rolling', budget: 50 } }),
    'Host valid PATCH settings'
  );
  assertDenied(
    await dbReq('PATCH', '/rooms/ABCD/settings', { token: hostUser.token, body: { status: 'hacked' } }),
    'Host invalid status PATCH settings'
  );
});

// 18. F-RTDB-02: meetup & cantMakeIt
test('18. F-RTDB-02: /rooms/ABCD/meetup is host-only while cantMakeIt/$uid allows member own toggle', async () => {
  assertDenied(
    await dbReq('PUT', '/rooms/ABCD/meetup', {
      token: memberUser.token,
      body: { date: '2026-12-01', format: 'Commander', prize: 'Pack' }
    }),
    'Member PUT meetup'
  );
  assertAllowed(
    await dbReq('PUT', '/rooms/ABCD/meetup', {
      token: hostUser.token,
      body: { date: '2026-12-01', format: 'Commander', prize: 'Pack' }
    }),
    'Host PUT meetup'
  );
  assertAllowed(
    await dbReq('PUT', `/rooms/ABCD/meetup/cantMakeIt/${memberUser.uid}`, { token: memberUser.token, body: true }),
    'Member PUT own cantMakeIt'
  );
  assertDenied(
    await dbReq('PUT', `/rooms/ABCD/meetup/cantMakeIt/${hostUser.uid}`, { token: memberUser.token, body: true }),
    'Member PUT other cantMakeIt'
  );
  assertAllowed(
    await dbReq('DELETE', '/rooms/ABCD/meetup', { token: hostUser.token }),
    'Host DELETE meetup'
  );
});

// 19. F-RTDB-02: players/$playerId ownership, anti-escalation, anti-ghost
test('19. F-RTDB-02: /rooms/ABCD/players/$playerId enforces ownership, blocks isHost/uid tamper, blocks cross-player & ghost writes', async () => {
  assertAllowed(
    await dbReq('PATCH', `/rooms/ABCD/players/${memberUser.uid}`, {
      token: memberUser.token,
      body: { selected: 'Kenrith, the Returned King', deck: 'https://archidekt.com/decks/1' }
    }),
    'Member PATCH own selected/deck'
  );
  assertDenied(
    await dbReq('PATCH', `/rooms/ABCD/players/${memberUser.uid}`, {
      token: memberUser.token,
      body: { isHost: true }
    }),
    'Member escalate isHost: true'
  );
  assertDenied(
    await dbReq('PATCH', `/rooms/ABCD/players/${memberUser.uid}`, {
      token: memberUser.token,
      body: { uid: hostUser.uid }
    }),
    'Member tamper uid'
  );
  assertDenied(
    await dbReq('PATCH', `/rooms/ABCD/players/${hostUser.uid}`, {
      token: memberUser.token,
      body: { selected: 'Hijacked' }
    }),
    'Member edit Host player'
  );
  assertDenied(
    await dbReq('DELETE', `/rooms/ABCD/players/${hostUser.uid}`, { token: memberUser.token }),
    'Member delete Host player'
  );
  // Ghost player onDisconnect after removal
  assertDenied(
    await dbReq('PUT', `/rooms/ABCD/players/${outsiderUser.uid}/online`, { token: outsiderUser.token, body: false }),
    'Ghost onDisconnect online=false on non-existent player'
  );
});

// 20. F-RTDB-02: interactive draft completion generated write
test('20. F-RTDB-02: /rooms/ABCD/players/$other/generated allows member write only while activeDraft exists', async () => {
  // Without activeDraft -> denied
  assertDenied(
    await dbReq('PUT', `/rooms/ABCD/players/${hostUser.uid}/generated`, {
      token: memberUser.token,
      body: [{ name: 'Atraxa' }]
    }),
    'Member PUT host generated without activeDraft'
  );

  // Create activeDraft -> allowed
  assertAllowed(
    await dbReq('PUT', '/rooms/ABCD/activeDraft', {
      token: hostUser.token,
      body: { format: 'snake', playerOrder: [hostUser.uid, memberUser.uid] }
    }),
    'Host create activeDraft'
  );
  assertAllowed(
    await dbReq('PUT', `/rooms/ABCD/players/${hostUser.uid}/generated`, {
      token: memberUser.token,
      body: [{ name: 'Atraxa' }]
    }),
    'Member PUT host generated during activeDraft'
  );
  assertDenied(
    await dbReq('PUT', `/rooms/ABCD/players/${memberUser.uid}/generated`, {
      token: memberUser.token,
      body: 'not-an-array'
    }),
    'Member PUT malformed string generated'
  );
  assertDenied(
    await dbReq('PUT', `/rooms/ABCD/players/${memberUser.uid}/generated`, {
      token: memberUser.token,
      body: [{ missingName: true }]
    }),
    'Member PUT generated card missing name'
  );
});

// 21. F-RTDB-02: history, pings & room creation OR-cascade prevention (BUG-M1-02)
test('21. F-RTDB-02: /rooms/ABCD/history & pings deny writes, and initial room PUT forbids history/pings/secretPicks/unknown keys', async () => {
  for (const [label, token] of [['host', hostUser.token], ['member', memberUser.token]]) {
    assertDenied(
      await dbReq('PUT', '/rooms/ABCD/history/h1', { token, body: { winner: 'Fake', date: '2026-11-19' } }),
      `${label} PUT history`
    );
    assertDenied(
      await dbReq('PATCH', '/rooms/ABCD/pings', { token, body: { target: 1 } }),
      `${label} PATCH pings`
    );
  }

  // BUG-M1-02: initial room creation OR-cascade cannot forge history, pings, secretPicks, or unknown fields
  assertDenied(
    await dbReq('PUT', '/rooms/R_FORGE_HIST', {
      token: hostUser.token,
      body: {
        hostUid: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        settings: { status: 'waiting' },
        history: { h1: { winner: 'Forged' } }
      }
    }),
    'PUT /rooms/R_FORGE_HIST with forged history'
  );
  assertDenied(
    await dbReq('PUT', '/rooms/R_FORGE_PING', {
      token: hostUser.token,
      body: {
        hostUid: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        settings: { status: 'waiting' },
        pings: { p1: 12345 }
      }
    }),
    'PUT /rooms/R_FORGE_PING with forged pings'
  );
  assertDenied(
    await dbReq('PUT', '/rooms/R_FORGE_SEC', {
      token: hostUser.token,
      body: {
        hostUid: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        settings: { status: 'waiting' },
        secretPicks: { [hostUser.uid]: { selected: 'Leaked' } }
      }
    }),
    'PUT /rooms/R_FORGE_SEC with forged secretPicks'
  );
  assertDenied(
    await dbReq('PUT', '/rooms/R_FORGE_UNK', {
      token: hostUser.token,
      body: {
        hostUid: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        settings: { status: 'waiting' },
        unexpectedRootProp: { evil: true }
      }
    }),
    'PUT /rooms/R_FORGE_UNK with unknown top-level child'
  );
});

// 22. F-RTDB-02: secretPicks moved to /room_secret_picks/$roomId/$uid (BUG-M1-01)
test('22. F-RTDB-02: /room_secret_picks/$roomId/$uid enforces strict owner-only read & member-only write, and /rooms/$roomId/secretPicks is blocked', async () => {
  // Legacy /rooms/$roomId/secretPicks writes must be denied
  assertDenied(
    await dbReq('PUT', `/rooms/ABCD/secretPicks/${memberUser.uid}`, {
      token: memberUser.token,
      body: { selected: 'Legacy' }
    }),
    'Member PUT legacy /rooms/ABCD/secretPicks'
  );
  assertDenied(
    await dbReq('PUT', `/rooms/ABCD/secretPicks/${hostUser.uid}`, {
      token: hostUser.token,
      body: { selected: 'LegacyHost' }
    }),
    'Host PUT legacy /rooms/ABCD/secretPicks'
  );

  // Owner members can write & read their own /room_secret_picks/$roomId/$uid
  assertAllowed(
    await dbReq('PUT', `/room_secret_picks/ABCD/${memberUser.uid}`, {
      token: memberUser.token,
      body: { selected: 'Urza, Lord High Artificer' }
    }),
    'Member PUT own /room_secret_picks'
  );
  assertAllowed(
    await dbReq('PUT', `/room_secret_picks/ABCD/${hostUser.uid}`, {
      token: hostUser.token,
      body: { commander: 'Atraxa, Praetors\' Voice' }
    }),
    'Host PUT own /room_secret_picks (commander payload)'
  );
  assertAllowed(
    await dbReq('GET', `/room_secret_picks/ABCD/${memberUser.uid}`, { token: memberUser.token }),
    'Member GET own /room_secret_picks'
  );

  // Explicit cross-UID GET denials (including fellow room member!)
  assertDenied(
    await dbReq('GET', `/room_secret_picks/ABCD/${memberUser.uid}`, { token: hostUser.token }),
    'Host GET member /room_secret_picks (cross-UID read must fail)'
  );
  assertDenied(
    await dbReq('GET', `/room_secret_picks/ABCD/${hostUser.uid}`, { token: memberUser.token }),
    'Member GET host /room_secret_picks (cross-UID read must fail)'
  );
  assertDenied(
    await dbReq('GET', `/room_secret_picks/ABCD/${memberUser.uid}`, { token: outsiderUser.token }),
    'Outsider GET member /room_secret_picks'
  );
  assertDenied(
    await dbReq('GET', `/room_secret_picks/ABCD/${memberUser.uid}`),
    'Unauth GET /room_secret_picks'
  );
  assertDenied(
    await dbReq('GET', '/room_secret_picks/ABCD', { token: hostUser.token }),
    'Host GET /room_secret_picks/$roomId parent'
  );

  // Cross-UID and non-member PUT denials
  assertDenied(
    await dbReq('PUT', `/room_secret_picks/ABCD/${hostUser.uid}`, {
      token: memberUser.token,
      body: { selected: 'Tampered' }
    }),
    'Member PUT host /room_secret_picks'
  );
  assertDenied(
    await dbReq('PUT', `/room_secret_picks/ABCD/${outsiderUser.uid}`, {
      token: outsiderUser.token,
      body: { selected: 'Intruder' }
    }),
    'Outsider PUT own /room_secret_picks without room membership'
  );
});

// 23. F-RTDB-03: /booster_drafts root denied
test('23. F-RTDB-03: /booster_drafts root denies unauth and auth GET/PUT', async () => {
  assertDenied(await dbReq('GET', '/booster_drafts'), 'unauth GET /booster_drafts');
  assertDenied(await dbReq('GET', '/booster_drafts', { token: hostUser.token }), 'auth GET /booster_drafts');
  assertDenied(await dbReq('PUT', '/booster_drafts', { token: hostUser.token, body: {} }), 'auth PUT /booster_drafts');
});

// 24. F-RTDB-03: /booster_drafts/DRFT create & read
test('24. F-RTDB-03: /booster_drafts/DRFT enforces valid creation and member-only read', async () => {
  assertDenied(
    await dbReq('PUT', '/booster_drafts/DRFT_BAD', {
      token: hostUser.token,
      body: {
        code: 'DRFT_BAD',
        format: 'standard',
        status: 'lobby',
        hostId: memberUser.uid,
        memberUids: { [hostUser.uid]: true }
      }
    }),
    'PUT /booster_drafts/DRFT_BAD with mismatched hostId'
  );

  assertAllowed(
    await dbReq('PUT', '/booster_drafts/DRFT', {
      token: hostUser.token,
      body: {
        code: 'DRFT',
        format: 'standard',
        setCode: 'fdn',
        packsPerPlayer: 3,
        timerSeconds: 60,
        status: 'lobby',
        hostId: hostUser.uid,
        createdAt: 1700002000,
        memberUids: { [hostUser.uid]: true },
        players: {
          [hostUser.uid]: { id: hostUser.uid, name: 'Host', isHost: true }
        }
      }
    }),
    'Host valid PUT /booster_drafts/DRFT'
  );

  assertAllowed(await dbReq('GET', '/booster_drafts/DRFT', { token: hostUser.token }), 'Host GET /booster_drafts/DRFT');
  assertDenied(await dbReq('GET', '/booster_drafts/DRFT', { token: outsiderUser.token }), 'Outsider GET /booster_drafts/DRFT');
  assertDenied(await dbReq('GET', '/booster_drafts/DRFT'), 'Unauth GET /booster_drafts/DRFT');
});

// 25. F-RTDB-03: booster_drafts memberUids self-join in lobby vs drafting
test('25. F-RTDB-03: /booster_drafts/DRFT/memberUids/$uid allows self-join in lobby, blocks adding others, blocks join in drafting', async () => {
  assertAllowed(
    await dbReq('PUT', `/booster_drafts/DRFT/memberUids/${memberUser.uid}`, {
      token: memberUser.token,
      body: true
    }),
    'Member self-join in lobby'
  );
  assertAllowed(
    await dbReq('PUT', `/booster_drafts/DRFT/players/${memberUser.uid}`, {
      token: memberUser.token,
      body: { id: memberUser.uid, name: 'Member', isHost: false }
    }),
    'Member writes own player in lobby'
  );
  assertDenied(
    await dbReq('PUT', `/booster_drafts/DRFT/memberUids/${outsiderUser.uid}`, {
      token: memberUser.token,
      body: true
    }),
    'Member attempts to add another UID'
  );

  // Non-host member cannot transition status from lobby -> drafting
  assertDenied(
    await dbReq('PATCH', '/booster_drafts/DRFT', { token: memberUser.token, body: { status: 'drafting' } }),
    'Member attempts lobby -> drafting status tamper'
  );

  // Transition to drafting -> outsider cannot self-join anymore
  assertAllowed(
    await dbReq('PATCH', '/booster_drafts/DRFT', { token: hostUser.token, body: { status: 'drafting' } }),
    'Host transitions draft to drafting'
  );
  assertDenied(
    await dbReq('PUT', `/booster_drafts/DRFT/memberUids/${outsiderUser.uid}`, {
      token: outsiderUser.token,
      body: true
    }),
    'Outsider self-join during drafting'
  );
});

// 26. F-RTDB-03: booster_drafts scoped gameplay writes vs Option B tamper protections (BUG-M1-03)
test('26. F-RTDB-03: /booster_drafts/DRFT allows scoped member picks, blocks host/status/pool/membership tampering, restricts delete to host', async () => {
  // Permitted multi-path active-draft member pick + pack passing
  assertAllowed(
    await dbReq('PATCH', '/booster_drafts/DRFT', {
      token: memberUser.token,
      body: {
        currentRound: 1,
        activePlayerId: memberUser.uid,
        [`players/${memberUser.uid}/pool`]: [{ name: 'Sol Ring' }],
        [`players/${memberUser.uid}/hasPickedInRound`]: true,
        [`players/${memberUser.uid}/remainingPassedPack`]: null,
        [`players/${hostUser.uid}/currentPack`]: [{ name: 'Arcane Signet' }],
        [`players/${hostUser.uid}/hasPickedInRound`]: false,
        [`players/${hostUser.uid}/remainingPassedPack`]: null
      }
    }),
    'Member multi-path active-draft pick & pack pass'
  );

  // BUG-M1-03 negative checks: non-host member cannot delete host player/membership, mutate status, or write another player's pool
  assertDenied(
    await dbReq('DELETE', `/booster_drafts/DRFT/players/${hostUser.uid}`, { token: memberUser.token }),
    'Member DELETE host player entry'
  );
  assertDenied(
    await dbReq('DELETE', `/booster_drafts/DRFT/memberUids/${hostUser.uid}`, { token: memberUser.token }),
    'Member DELETE host memberUids entry'
  );
  assertDenied(
    await dbReq('PATCH', '/booster_drafts/DRFT', { token: memberUser.token, body: { status: 'complete' } }),
    'Member PATCH status -> complete (Option B host-only)'
  );
  assertDenied(
    await dbReq('PATCH', '/booster_drafts/DRFT', { token: memberUser.token, body: { status: 'lobby' } }),
    'Member PATCH status -> lobby'
  );
  assertDenied(
    await dbReq('PATCH', '/booster_drafts/DRFT', { token: memberUser.token, body: { completedAt: 1700003000 } }),
    'Member PATCH completedAt'
  );
  assertDenied(
    await dbReq('PUT', `/booster_drafts/DRFT/players/${hostUser.uid}/pool`, {
      token: memberUser.token,
      body: [{ name: 'Tampered' }]
    }),
    'Member PUT host player pool'
  );
  assertDenied(
    await dbReq('PATCH', '/booster_drafts/DRFT', {
      token: memberUser.token,
      body: { hostId: memberUser.uid }
    }),
    'Member tamper hostId'
  );
  assertDenied(
    await dbReq('DELETE', '/booster_drafts/DRFT', { token: memberUser.token }),
    'Member DELETE /booster_drafts/DRFT'
  );

  // Host can complete and delete the draft
  assertAllowed(
    await dbReq('PATCH', '/booster_drafts/DRFT', { token: hostUser.token, body: { status: 'complete', completedAt: 1700003000 } }),
    'Host completes draft'
  );
  assertAllowed(
    await dbReq('DELETE', '/booster_drafts/DRFT', { token: hostUser.token }),
    'Host DELETE /booster_drafts/DRFT'
  );
});
