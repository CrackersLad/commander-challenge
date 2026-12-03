import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  REPO_ROOT,
  createUser,
  signInAnonymously,
  deleteUser,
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
  hostingUrl,
  withGuardedPage,
  closeBrowser,
  startStaticServer,
  uniqueId
} from './e2e_harness.mjs';

let hostUser;
let playerUser;
let outsiderUser;
let anonUser;
let adminUser;
let staticServer;

before(async () => {
  hostUser = await createUser({ displayName: 'ScenarioHost' });
  playerUser = await createUser({ displayName: 'ScenarioPlayer' });
  outsiderUser = await createUser({ displayName: 'ScenarioOutsider' });
  anonUser = await signInAnonymously();
  adminUser = await createUser({ displayName: 'ScenarioAdmin' });
  await adminSeed(`admins/${adminUser.uid}`, true);
  staticServer = await startStaticServer(8293);
});

after(async () => {
  if (staticServer) await staticServer.stop();
  await closeBrowser();
  await Promise.allSettled([
    adminRemove(`admins/${adminUser?.uid}`),
    deleteUser(hostUser?.uid),
    deleteUser(playerUser?.uid),
    deleteUser(outsiderUser?.uid),
    deleteUser(anonUser?.uid),
    deleteUser(adminUser?.uid)
  ]);
});

describe('Tier 4: Real-World Application & Attack Journeys', () => {
  it('Scenario 1: Host creates room -> player joins -> draft picks -> winner declared -> Hall of Fame & user stats updated', async () => {
    const roomId = uniqueId('sc1');
    try {
      // 1. Host creates room
      const createRes = await callFunction('createRoom', {
        roomId,
        settings: {
          draftFormat: 'independent',
          draftMode: 'commander_draft',
          currency: 'eur',
          budget: 15,
          deckBudget: 50,
          numOptions: 3,
          maxRerolls: 1
        },
        player: { name: 'ScenarioHost' }
      }, hostUser.idToken);
      assert.equal(createRes.status, 200, `createRoom failed: ${JSON.stringify(createRes.body)}`);

      // 2. Legitimate player joins
      const joinRes = await callFunction('joinRoom', {
        roomId,
        player: { name: 'ScenarioPlayer' }
      }, playerUser.idToken);
      assert.equal(joinRes.status, 200, `joinRoom failed: ${JSON.stringify(joinRes.body)}`);

      // 3. Host transitions status / players pick commanders
      assertRtdbAllowed(await rtdbPatch(`rooms/${roomId}/settings`, { status: 'rolling' }, hostUser.idToken), 'host start');
      assertRtdbAllowed(await rtdbPatch(`rooms/${roomId}/players/${hostUser.uid}`, {
        uid: hostUser.uid,
        isHost: true,
        selected: 'Atraxa, Praetors\' Voice'
      }, hostUser.idToken), 'host pick');
      assertRtdbAllowed(await rtdbPatch(`rooms/${roomId}/players/${playerUser.uid}`, {
        uid: playerUser.uid,
        isHost: false,
        selected: 'Kinnan, Bonder Prodigy'
      }, playerUser.idToken), 'player pick');

      // 4. Host declares winner
      const winRes = await callFunction('hostDeclareWinner', { roomId, winnerId: playerUser.uid }, hostUser.idToken);
      assert.equal(winRes.status, 200, `hostDeclareWinner failed: ${JSON.stringify(winRes.body)}`);
      assert.equal(winRes.result?.winnerName, 'ScenarioPlayer');

      // 5. Verify Hall of Fame & user stats updated and readable
      const wins = await adminRead(`users/${playerUser.uid}/stats/wins`);
      assert.ok(wins >= 1, `Expected winner stats >= 1, got ${wins}`);

      const hofRes = await rtdbGet('hall_of_fame/records');
      assertRtdbAllowed(hofRes, 'public HoF read');
      const hofEntry = Object.entries(hofRes.data || {}).find(([k]) => k.startsWith(`${roomId}_`));
      assert.ok(hofEntry, 'Expected Hall of Fame record for declared match');
      assert.equal(hofEntry[1].commander, 'Kinnan, Bonder Prodigy');
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${hostUser.uid}`);
      await adminRemove(`users/${playerUser.uid}`);
      const hof = await adminRead('hall_of_fame/records');
      if (hof) {
        for (const k of Object.keys(hof)) {
          if (k.startsWith(`${roomId}_`)) await adminRemove(`hall_of_fame/records/${k}`);
        }
      }
    }
  });

  it('Scenario 2: Multi-actor attack journey (unauth/anon/outsider/member room hijack, isHost forge, webhook/winner tamper, localStorage spoof)', async () => {
    const roomId = uniqueId('sc2');
    const legitimateWebhook = 'https://discord.com/api/webhooks/555666777/legit_secret_hook';
    try {
      await callFunction('createRoom', { roomId, settings: {}, player: { name: 'RealHost' } }, hostUser.idToken);
      await callFunction('joinRoom', { roomId, player: { name: 'Member' } }, playerUser.idToken);
      await callFunction('hostSetWebhook', { roomId, url: legitimateWebhook }, hostUser.idToken);

      // Unauthenticated attacker
      assertRtdbDenied(await rtdbGet(`rooms/${roomId}`), 'unauth read room');
      assertRtdbDenied(await rtdbGet(`webhooks/${roomId}`), 'unauth read webhook');
      assert.equal((await callFunction('hostKickPlayer', { roomId, targetId: hostUser.uid })).status, 401);

      // Anonymous & outsider attackers
      assertRtdbDenied(await rtdbGet(`rooms/${roomId}`, anonUser.idToken), 'anon outsider read');
      assertRtdbDenied(await rtdbGet(`rooms/${roomId}`, outsiderUser.idToken), 'outsider read');
      assertRtdbDenied(await rtdbPut(`rooms/${roomId}/hostUid`, outsiderUser.uid, outsiderUser.idToken), 'outsider hostUid hijack');

      // Malicious room member attempts privilege escalation
      assertRtdbDenied(await rtdbPatch(`rooms/${roomId}/players/${playerUser.uid}`, { isHost: true }, playerUser.idToken), 'member isHost forge');
      assertRtdbDenied(await rtdbPatch(`rooms/${roomId}/settings`, { budget: 9999 }, playerUser.idToken), 'member settings tamper');
      assertRtdbDenied(await rtdbGet(`webhooks/${roomId}`, playerUser.idToken), 'member webhook RTDB read');
      assertRtdbDenied(await rtdbPut(`webhooks/${roomId}`, { url: 'https://discord.com/api/webhooks/1/x' }, playerUser.idToken), 'member webhook RTDB write');

      assert.equal((await callFunction('hostGetWebhook', { roomId }, playerUser.idToken)).status, 403);
      assert.equal((await callFunction('hostSetWebhook', { roomId, url: '' }, playerUser.idToken)).status, 403);
      assert.equal((await callFunction('hostClearPlayer', { roomId, targetId: hostUser.uid }, playerUser.idToken)).status, 403);
      assert.equal((await callFunction('hostKickPlayer', { roomId, targetId: hostUser.uid }, playerUser.idToken)).status, 403);
      assert.equal((await callFunction('hostDeclareWinner', { roomId, winnerId: playerUser.uid }, playerUser.idToken)).status, 403);

      // Browser localStorage.isHost = 'true' impersonation check
      await withGuardedPage(async ({ page }) => {
        await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
        await page.evaluate((rId, pUid) => {
          localStorage.setItem('roomCode', rId);
          localStorage.setItem('playerId', pUid);
          localStorage.setItem('isHost', 'true');
        }, roomId, playerUser.uid);
        assert.equal((await callFunction('hostResetLobby', { roomId }, playerUser.idToken)).status, 403);
      });

      // Confirm legitimate state untouched
      assert.equal((await callFunction('hostGetWebhook', { roomId }, hostUser.idToken)).result?.url, legitimateWebhook);
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`webhooks/${roomId}`);
      await adminRemove(`users/${hostUser.uid}/joinedRooms/${roomId}`);
      await adminRemove(`users/${playerUser.uid}/joinedRooms/${roomId}`);
    }
  });

  it('Scenario 3: Blind draft lifecycle (submit secret picks -> isolated from opponents -> host reveal -> visible)', async () => {
    const roomId = uniqueId('sc3');
    try {
      await callFunction('createRoom', {
        roomId,
        settings: { blindDraft: true, draftFormat: 'independent' },
        player: { name: 'BlindHost' }
      }, hostUser.idToken);
      await callFunction('joinRoom', { roomId, player: { name: 'BlindPlayer' } }, playerUser.idToken);

      // Both players submit secret picks
      assert.equal((await callFunction('submitBlindPick', {
        roomId,
        pickData: { selected: 'Secret Host Commander' }
      }, hostUser.idToken)).status, 200);
      assert.equal((await callFunction('submitBlindPick', {
        roomId,
        pickData: { selected: 'Secret Player Commander' }
      }, playerUser.idToken)).status, 200);

      // Before reveal: opponents cannot read each other's secretPicks or see them in room snapshot
      assertRtdbDenied(await rtdbGet(`rooms/${roomId}/secretPicks/${hostUser.uid}`, playerUser.idToken), 'player read host secretPick');
      assertRtdbDenied(await rtdbGet(`rooms/${roomId}/secretPicks/${playerUser.uid}`, hostUser.idToken), 'host read player secretPick');

      const preRevealSnap = await rtdbGet(`rooms/${roomId}/players`, playerUser.idToken);
      assertRtdbAllowed(preRevealSnap, 'player read players');
      assert.ok(!JSON.stringify(preRevealSnap.data).includes('Secret Host Commander'), 'Host secret pick visible before reveal');

      // Non-host cannot reveal
      assert.equal((await callFunction('revealBlindPicks', { roomId }, playerUser.idToken)).status, 403);

      // Host reveals -> picks become visible
      assert.equal((await callFunction('revealBlindPicks', { roomId }, hostUser.idToken)).status, 200);
      const postRevealSnap = await rtdbGet(`rooms/${roomId}/players`, playerUser.idToken);
      assert.equal(postRevealSnap.data?.[hostUser.uid]?.selected, 'Secret Host Commander');
      assert.equal(postRevealSnap.data?.[playerUser.uid]?.selected, 'Secret Player Commander');
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${hostUser.uid}/joinedRooms/${roomId}`);
      await adminRemove(`users/${playerUser.uid}/joinedRooms/${roomId}`);
    }
  });

  it('Scenario 4: Malicious room/player/card names rendered across Admin, Lobby, Dashboard, Booster Draft without XSS', async () => {
    const xssName = '<img src=x onerror="window.__xss=401">\');window.__xss=402;//';
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
      await page.evaluate((badName) => {
        localStorage.setItem('playerName', badName);
      }, xssName);
      await page.goto(hostingUrl('/#view-booster-draft'), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 600));
      await assertNoXss('Scenario 4 Booster Draft');
    });

    // Verify all four modules eliminated unsafe inline onclick / unescaped HTML sinks
    const filesToCheck = ['public/admin.js', 'public/script.js', 'public/booster-draft.js', 'public/player-view.js'];
    for (const f of filesToCheck) {
      const src = fs.readFileSync(path.join(REPO_ROOT, f), 'utf8');
      assert.ok(!src.includes("window.adminViewRoom('${code}')"), `${f} unsafe adminViewRoom onclick`);
      assert.ok(!src.includes("openCardInspector('${safe"), `${f} unsafe openCardInspector onclick`);
      assert.ok(!src.includes('id="draftPlayerNameDisplay">${player.name}'), `${f} unescaped draftPlayerNameDisplay`);
      assert.ok(!src.includes('href="${sanitizeHTML(pData.deck)}"'), `${f} unsafe pData.deck href scheme`);
    }
  });

  it('Scenario 5: Trade link #t= / #trade= with XSS payloads rendered under strict Hosting CSP headers', async () => {
    const hostingRes = await httpRequest('/');
    const csp = hostingRes.headers.get('content-security-policy') || '';
    assert.ok(csp.length > 10, 'Hosting missing Content-Security-Policy header');

    const tradePayload = {
      n: '<svg onload="window.__xss=501">MaliciousTrader',
      h: [['<img src=x onerror="window.__xss=502">Black Lotus', '"><img src=x onerror="window.__xss=503">', '1', 'Foil', 1, 99.9]],
      w: [['Sol Ring`${window.__xss=504}`', 'cmd', '1', 'Normal', 1, 2.5]]
    };
    const b64 = Buffer.from(JSON.stringify(tradePayload), 'utf8').toString('base64');

    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl(`/#t=${encodeURIComponent(b64)}`), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 700));
      await assertNoXss('Scenario 5 #t= trade link');

      await page.goto(hostingUrl(`/#trade=${encodeURIComponent(b64)}`), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 700));
      await assertNoXss('Scenario 5 #trade= trade link');
    });
  });

  it('Scenario 6: Short link lifecycle (auth create -> unauth/open-redirect rejected -> /s/<code> & SPA /<code> safe redirect or /404.html)', async () => {
    // 1. Unauthenticated & open-redirect rejected
    assert.equal((await httpRequest('/shortenUrl', {
      method: 'POST',
      body: { url: 'https://edhchallenge.com/?tab=trade' }
    })).status, 401);

    assert.equal((await httpRequest('/shortenUrl', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { url: 'https://evil.example/steal' }
    })).status, 400);

    // 2. Valid authenticated creation
    const createRes = await httpRequest('/shortenUrl', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { url: 'https://edhchallenge.com/?tab=trade' }
    });
    assert.equal(createRes.status, 200);
    const validCode = createRes.json?.code;
    assert.ok(validCode);

    const maliciousCode = 'evilSc6x';
    await adminSeed(`short_links/${maliciousCode}`, { url: 'https://evil.example/phish', createdAt: Date.now(), hits: 0 });

    try {
      // 3. /s/<validCode> redirects 302 to allowlisted target
      const sValid = await httpRequest(`/s/${validCode}`);
      assert.equal(sValid.status, 302);
      assert.equal(sValid.headers.get('location'), 'https://edhchallenge.com/?tab=trade');

      // 4. SPA /<maliciousCode> refuses off-allowlist redirect and lands on /404.html
      await withGuardedPage(async ({ page, assertNoXss }) => {
        await page.goto(hostingUrl(`/${maliciousCode}`), { waitUntil: 'domcontentloaded' });
        await new Promise((r) => setTimeout(r, 500));
        assert.ok(page.url().includes('/404.html'), `Expected /404.html for malicious short link, got ${page.url()}`);
        await assertNoXss('Scenario 6 short link');
      });
    } finally {
      await adminRemove(`short_links/${validCode}`);
      await adminRemove(`short_links/${maliciousCode}`);
    }
  });

  it('Scenario 7: Guest -> OAuth transition -> sign-out hygiene (storage cleared, no syncRoomsWithIdentity crash)', async () => {
    await withGuardedPage(async ({ page, pageErrors, assertNoXss }) => {
      await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => {
        localStorage.setItem('guestName', 'GuestTraveler');
        localStorage.setItem('roomCode', 'G123');
        localStorage.setItem('playerId', 'g_pid');
        localStorage.setItem('isHost', 'true');
        localStorage.setItem('joinedRooms', JSON.stringify(['G123']));
        localStorage.setItem('gemini_api_key', 'AIzaSensitiveGuestKey');
        localStorage.setItem('archidekt_collectionId', '88888');
        localStorage.setItem('archidekt_deckIds', '111,222');
      });

      await page.evaluate(async () => {
        if (typeof window.handleGlobalSignOut === 'function') {
          await window.handleGlobalSignOut();
        }
      }).catch(() => {});
      await new Promise((r) => setTimeout(r, 500));

      assert.equal(
        pageErrors.filter((e) => e.includes('syncRoomsWithIdentity')).length,
        0,
        `syncRoomsWithIdentity error: ${JSON.stringify(pageErrors)}`
      );

      const cleared = await page.evaluate(() => ({
        roomCode: localStorage.getItem('roomCode'),
        playerId: localStorage.getItem('playerId'),
        isHost: localStorage.getItem('isHost'),
        joinedRooms: localStorage.getItem('joinedRooms'),
        gemini_api_key: localStorage.getItem('gemini_api_key'),
        archidekt_collectionId: localStorage.getItem('archidekt_collectionId'),
        archidekt_deckIds: localStorage.getItem('archidekt_deckIds')
      }));
      assert.deepEqual(cleared, {
        roomCode: null,
        playerId: null,
        isHost: null,
        joinedRooms: null,
        gemini_api_key: null,
        archidekt_collectionId: null,
        archidekt_deckIds: null
      });
      await assertNoXss('Scenario 7 sign-out');
    });
  });

  it('Scenario 8: AI & Forge endpoints + Archidekt proxy abuse journey vs valid authenticated requests', async () => {
    // Unauth / anonymous abuse attempts
    assert.equal((await httpRequest('/suggestImprovements', { method: 'POST', body: { deck: { cards: [] } } })).status, 401);
    assert.equal((await httpRequest('/suggestImprovements', {
      method: 'POST',
      headers: { Authorization: `Bearer ${anonUser.idToken}` },
      body: { deck: { cards: [{ name: 'Sol Ring', quantity: 1 }] } }
    })).status, 403);
    assert.equal((await httpRequest('/summarizeMatch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${anonUser.idToken}` },
      body: { game: 1, winner: 'A', turns: 4, decks: [{ name: 'A' }, { name: 'B' }] }
    })).status, 403);
    assert.equal((await httpRequest('/api/simulate/stream', {
      method: 'POST',
      headers: { Authorization: `Bearer ${anonUser.idToken}` },
      body: { format: 'Commander', games: 1, decks: [{ name: 'A' }, { name: 'B' }] }
    })).status, 403);

    // Path traversal & SSRF attempts on Archidekt endpoints
    assert.equal((await httpRequest('/checkSetProgress', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { setCode: 'dsk', collectionId: '../../admins' }
    })).status, 400);
    assert.equal((await httpRequest('/getCollectionInsights', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { collectionId: '../secret' }
    })).status, 400);
    assert.equal((await httpRequest('/getDeckName', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { id: 'https://169.254.169.254/latest/meta-data' }
    })).status, 400);

    // Valid authenticated bounded request to simulateStream never leaks hardcoded Forge IP
    const simRes = await httpRequest('/api/simulate/stream', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { format: 'Commander', games: 1, decks: [{ name: 'Deck1', cards: [] }, { name: 'Deck2', cards: [] }] }
    });
    assert.ok(!simRes.text.includes('132.145.25.49'), 'Hardcoded Forge IP leaked');
  });

  it('Scenario 9: Booster draft room lifecycle (create -> join -> outsider blocked -> non-host hostId/delete blocked -> XSS safe)', async () => {
    const draftId = uniqueId('sc9bd');
    try {
      // Host creates draft
      assertRtdbAllowed(await rtdbPut(`booster_drafts/${draftId}`, {
        code: draftId,
        format: 'commander_draft',
        setCode: 'dsk',
        status: 'lobby',
        hostId: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        createdAt: Date.now(),
        players: {
          [hostUser.uid]: { id: hostUser.uid, uid: hostUser.uid, name: 'DraftHost', isHost: true, pool: [] }
        }
      }, hostUser.idToken), 'host create draft');

      // Player joins
      assertRtdbAllowed(await rtdbPut(`booster_drafts/${draftId}/memberUids/${playerUser.uid}`, true, playerUser.idToken), 'player join memberUids');
      assertRtdbAllowed(await rtdbPut(`booster_drafts/${draftId}/players/${playerUser.uid}`, {
        id: playerUser.uid,
        uid: playerUser.uid,
        name: 'DraftJoiner',
        isHost: false,
        pool: []
      }, playerUser.idToken), 'player add own player entry');

      // Outsider blocked from reading, modifying, or deleting
      assertRtdbDenied(await rtdbGet(`booster_drafts/${draftId}`, outsiderUser.idToken), 'outsider read draft');
      assertRtdbDenied(await rtdbPut(`booster_drafts/${draftId}/players/${outsiderUser.uid}`, { name: 'Intruder' }, outsiderUser.idToken), 'outsider write draft');

      // Non-host player blocked from changing hostId or deleting draft
      assertRtdbDenied(await rtdbPut(`booster_drafts/${draftId}/hostId`, playerUser.uid, playerUser.idToken), 'non-host hijack hostId');
      assertRtdbDenied(await rtdbDelete(`booster_drafts/${draftId}`, playerUser.idToken), 'non-host delete draft');

      // Host can delete draft cleanly
      assertRtdbAllowed(await rtdbDelete(`booster_drafts/${draftId}`, hostUser.idToken), 'host delete draft');
    } finally {
      await adminRemove(`booster_drafts/${draftId}`);
    }
  });

  it('Scenario 10: Static server (server.js) & Hosting backup exposure journey', async () => {
    // Malformed encoding does not crash server.js
    assert.equal((await httpRequest(`${staticServer.baseUrl}/%ZZ`)).status, 400);
    assert.equal((await httpRequest(`${staticServer.baseUrl}/%E0%A4%A`)).status, 400);
    assert.ok(staticServer.isAlive(), 'server.js died after malformed encoding');

    // Traversal & directory listing blocked on server.js
    const trav = await httpRequest(`${staticServer.baseUrl}/..%2fpackage.json`);
    assert.ok(trav.status === 403 || trav.status === 404);
    assert.ok(!trav.text.includes('"puppeteer-core"'));

    const dirList = await httpRequest(`${staticServer.baseUrl}/icons/`);
    assert.ok(dirList.status === 403 || dirList.status === 404);

    // Server still serves valid index.html
    assert.equal((await httpRequest(`${staticServer.baseUrl}/`)).status, 200);

    // Hosting ignores arena-v1-backup/**
    const backupJs = await httpRequest('/arena-v1-backup/commander-arena.v1.js');
    assert.ok(
      backupJs.status === 404 || !(backupJs.headers.get('content-type') || '').includes('javascript'),
      `Hosting exposed arena-v1-backup JS (status ${backupJs.status})`
    );
    const backupMd = await httpRequest('/arena-v1-backup/README-V1-BACKUP.md');
    assert.ok(
      backupMd.status === 404 || !backupMd.text.includes('Commander Arena V1'),
      `Hosting exposed arena-v1-backup README (status ${backupMd.status})`
    );
  });
});
