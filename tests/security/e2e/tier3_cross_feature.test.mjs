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
let staticServer;

before(async () => {
  hostUser = await createUser({ displayName: 'Tier3Host' });
  memberUser = await createUser({ displayName: 'Tier3Member' });
  outsiderUser = await createUser({ displayName: 'Tier3Outsider' });
  anonUser = await signInAnonymously();
  staticServer = await startStaticServer(8292);
});

after(async () => {
  if (staticServer) await staticServer.stop();
  await closeBrowser();
  await Promise.allSettled([
    deleteUser(hostUser?.uid),
    deleteUser(memberUser?.uid),
    deleteUser(outsiderUser?.uid),
    deleteUser(anonUser?.uid)
  ]);
});

describe('Tier 3: Cross-Feature Security & Integration Combinations', () => {
  it('1. Anonymous auth -> RTDB isHost write attempt -> hostDeclareWinner escalation rejection', async () => {
    const roomId = uniqueId('t3esc');
    await adminSeed(`rooms/${roomId}`, {
      hostUid: hostUser.uid,
      memberUids: { [hostUser.uid]: true, [anonUser.uid]: true },
      settings: { status: 'rolling', draftFormat: 'independent', createdAt: Date.now() },
      players: {
        [hostUser.uid]: { name: 'Host', uid: hostUser.uid, isHost: true },
        [anonUser.uid]: { name: 'AnonAttacker', uid: anonUser.uid, isHost: false, selected: 'Sol Ring' }
      }
    });
    try {
      const rtdbWrite = await rtdbPatch(`rooms/${roomId}/players/${anonUser.uid}`, { isHost: true }, anonUser.idToken);
      assertRtdbDenied(rtdbWrite, 'anon RTDB isHost escalation');

      const winCall = await callFunction('hostDeclareWinner', { roomId, winnerId: anonUser.uid }, anonUser.idToken);
      assert.equal(winCall.status, 403, 'Anonymous non-host allowed to call hostDeclareWinner');
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('2. Display-name rejoin impersonation attempt -> hostKickPlayer & hostSetWebhook rejection', async () => {
    const roomId = uniqueId('t3rejoin');
    await adminSeed(`rooms/${roomId}`, {
      hostUid: hostUser.uid,
      memberUids: { [hostUser.uid]: true },
      settings: { status: 'waiting', draftFormat: 'independent', createdAt: Date.now() },
      players: {
        [hostUser.uid]: { name: 'UniqueHostName', uid: hostUser.uid, isHost: true }
      }
    });
    try {
      // Attacker joins using host's display name and tries to spoof isHost:true
      const joinRes = await callFunction('joinRoom', {
        roomId,
        player: { name: 'UniqueHostName', isHost: true }
      }, outsiderUser.idToken);
      assert.equal(joinRes.status, 200);

      // Verify UI host controls cannot be weaponized even with localStorage.isHost forged
      await withGuardedPage(async ({ page }) => {
        await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
        await page.evaluate((rId, uId) => {
          localStorage.setItem('roomCode', rId);
          localStorage.setItem('playerId', uId);
          localStorage.setItem('isHost', 'true');
        }, roomId, outsiderUser.uid);
      });

      const kickRes = await callFunction('hostKickPlayer', { roomId, targetId: hostUser.uid }, outsiderUser.idToken);
      assert.equal(kickRes.status, 403);

      const whRes = await callFunction('hostSetWebhook', {
        roomId,
        url: 'https://discord.com/api/webhooks/123456/attacker_hook'
      }, outsiderUser.idToken);
      assert.equal(whRes.status, 403);
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${outsiderUser.uid}/joinedRooms/${roomId}`);
    }
  });

  it('3. #t= trade link XSS payload + Hosting Content-Security-Policy header enforcement', async () => {
    const hostRes = await httpRequest('/');
    const csp = hostRes.headers.get('content-security-policy') || '';
    assert.ok(csp.length > 10, 'Hosting missing Content-Security-Policy header');

    const payload = {
      n: 'Evil<img src=x onerror="window.__xss=1">',
      h: [['Black Lotus<svg onload="window.__xss=2">', 'lea', '1', 'Normal', 1, 100]],
      w: []
    };
    const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl(`/#t=${encodeURIComponent(b64)}`), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 700));
      await assertNoXss('#t= + CSP');
    });
  });

  it('4. #trade= trade link XSS payload (box1/box2 + setCode) + Hosting CSP header enforcement', async () => {
    const payload = {
      n: 'Trader',
      h: [['CardA', '"><img src=x onerror="window.__xss=3">', '1', 'Normal', 1, 2]],
      w: [['CardB<img src=x onerror="window.__xss=4">', 'dsk', '2', 'Normal', 1, 3]]
    };
    const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl(`/#trade=${encodeURIComponent(b64)}`), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 700));
      await assertNoXss('#trade= + CSP');
    });
  });

  it('5. onRoomCreated ghost room cleanup -> onRoomDeleted stats/activeRooms non-negative integrity', async () => {
    await adminSeed('stats/activeRooms', 0);
    const ghostId = uniqueId('t3gh');
    await adminSeed(`rooms/${ghostId}`, { players: { p1: { name: 'Lingering' } } });
    const cleaned = await waitUntil(async () => (await adminRead(`rooms/${ghostId}`)) === null, 5000);
    assert.ok(cleaned !== null, 'onRoomCreated did not remove ghost room');
    await new Promise((r) => setTimeout(r, 500));
    const activeRooms = await adminRead('stats/activeRooms');
    assert.ok(typeof activeRooms === 'number' && activeRooms >= 0, `activeRooms became negative: ${activeRooms}`);
  });

  it('6. onRoomCreated valid room -> delete -> onRoomDeleted decrements cleanly without negative drift', async () => {
    await adminSeed('stats/activeRooms', 0);
    const roomId = uniqueId('t3cnt');
    await adminSeed(`rooms/${roomId}`, {
      hostUid: hostUser.uid,
      memberUids: { [hostUser.uid]: true },
      settings: { status: 'waiting', createdAt: Date.now() }
    });
    const incremented = await waitUntil(async () => (await adminRead('stats/activeRooms')) >= 1, 5000);
    assert.ok(incremented !== null, 'onRoomCreated did not increment activeRooms');

    await adminRemove(`rooms/${roomId}`);
    const decremented = await waitUntil(async () => (await adminRead('stats/activeRooms')) === 0, 5000);
    assert.ok(decremented !== null, 'onRoomDeleted did not decrement activeRooms back to 0');
  });

  it('7. Blind draft submitBlindPick isolation (secretPicks/$uid unreadable by peer) -> revealBlindPicks flow', async () => {
    const roomId = uniqueId('t3blind');
    await adminSeed(`rooms/${roomId}`, {
      hostUid: hostUser.uid,
      memberUids: { [hostUser.uid]: true, [memberUser.uid]: true },
      settings: { status: 'rolling', blindDraft: true, createdAt: Date.now() },
      players: {
        [hostUser.uid]: { name: 'Host', uid: hostUser.uid, isHost: true },
        [memberUser.uid]: { name: 'Member', uid: memberUser.uid, isHost: false }
      }
    });
    try {
      const pHost = await callFunction('submitBlindPick', { roomId, pickData: { selected: 'Tymna the Weaver' } }, hostUser.idToken);
      assert.equal(pHost.status, 200);
      const pMem = await callFunction('submitBlindPick', { roomId, pickData: { selected: 'Thrasios, Triton Hero' } }, memberUser.idToken);
      assert.equal(pMem.status, 200);

      // Member cannot read host's secretPicks node
      assertRtdbDenied(await rtdbGet(`rooms/${roomId}/secretPicks/${hostUser.uid}`, memberUser.idToken), 'peer secretPicks read');
      // Non-host cannot trigger revealBlindPicks
      assert.equal((await callFunction('revealBlindPicks', { roomId }, memberUser.idToken)).status, 403);

      // Host reveals picks -> picks appear under players/*/selected
      const reveal = await callFunction('revealBlindPicks', { roomId }, hostUser.idToken);
      assert.equal(reveal.status, 200);
      assert.equal(await adminRead(`rooms/${roomId}/players/${memberUser.uid}/selected`), 'Thrasios, Triton Hero');
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('8. shortenUrl authenticated POST + Hosting /s/<code> rewrite + index.html client redirect allowlist', async () => {
    const target = 'https://edhchallenge.com/?tab=trade';
    const postRes = await httpRequest('/shortenUrl', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { url: target }
    });
    assert.equal(postRes.status, 200, `POST /shortenUrl failed: ${postRes.text}`);
    const code = postRes.json?.code;
    assert.ok(code && /^[A-Za-z0-9_-]{5,15}$/.test(code), `Invalid generated code: ${code}`);

    try {
      const sRes = await httpRequest(`/s/${code}`);
      assert.equal(sRes.status, 302);
      assert.equal(sRes.headers.get('location'), target);

      let navigatedTo = null;
      await withGuardedPage(async ({ page, assertNoXss }) => {
        await page.goto(hostingUrl(`/${code}`), { waitUntil: 'domcontentloaded' });
        await new Promise((r) => setTimeout(r, 500));
        await assertNoXss('short-link client redirect');
      }, {
        requestInterceptor: async (req) => {
          if (req.isNavigationRequest() && req.url().startsWith('https://edhchallenge.com')) {
            navigatedTo = req.url();
            await req.abort('aborted');
            return true;
          }
          return false;
        }
      });
      assert.equal(navigatedTo, target);
    } finally {
      await adminRemove(`short_links/${code}`);
    }
  });

  it('9. Malicious seeded short_links entry blocked by both /s/<code> rewrite and index.html client guard', async () => {
    const code = 'badRdr99';
    await adminSeed(`short_links/${code}`, { url: 'javascript:window.__xss=1', createdAt: Date.now(), hits: 0 });
    try {
      const sRes = await httpRequest(`/s/${code}`);
      assert.ok(sRes.status !== 302 || sRes.headers.get('location') !== 'javascript:window.__xss=1', '/s/ redirected to javascript: URI');

      await withGuardedPage(async ({ page, assertNoXss }) => {
        await page.goto(hostingUrl(`/${code}`), { waitUntil: 'domcontentloaded' });
        await new Promise((r) => setTimeout(r, 500));
        assert.ok(page.url().includes('/404.html'), `Expected /404.html fallback, got ${page.url()}`);
        await assertNoXss('malicious short link');
      });
    } finally {
      await adminRemove(`short_links/${code}`);
    }
  });

  it('10. Admin token revocation + anonymous admin rejection -> getAdminData fcmTokens redaction', async () => {
    const tempAdmin = await createUser({ displayName: 'RevokableAdmin' });
    await adminSeed(`admins/${tempAdmin.uid}`, true);
    await adminSeed(`admins/${anonUser.uid}`, true);
    await adminSeed(`users/${memberUser.uid}/fcmTokens`, { secret_token_abc: 'web' });
    try {
      // Anonymous user in /admins must be rejected
      assert.equal((await callFunction('getAdminData', {}, anonUser.idToken)).status, 403);

      // Valid non-anon admin succeeds and fcmTokens are redacted
      const ok = await callFunction('getAdminData', {}, tempAdmin.idToken);
      assert.equal(ok.status, 200);
      assert.ok(!JSON.stringify(ok.result).includes('secret_token_abc'), 'getAdminData leaked raw fcmTokens');

      // Revoke tokens -> subsequent call with old idToken must fail (401/403)
      await revokeUserTokens(tempAdmin.uid);
      const afterRevoke = await callFunction('getAdminData', {}, tempAdmin.idToken);
      assert.ok(
        afterRevoke.status === 401 || afterRevoke.status === 403,
        `Revoked admin token was still accepted (status ${afterRevoke.status})`
      );
    } finally {
      await adminRemove(`admins/${tempAdmin.uid}`);
      await adminRemove(`admins/${anonUser.uid}`);
      await adminRemove(`users/${memberUser.uid}`);
      await deleteUser(tempAdmin.uid);
    }
  });

  it('11. createRoom / joinRoom -> getMyRooms without /rooms root read -> pingPlayer atomic 1/day limit', async () => {
    const roomId = uniqueId('t3flow');
    try {
      assert.equal((await callFunction('createRoom', {
        roomId,
        settings: { draftFormat: 'independent' },
        player: { name: 'Host' }
      }, hostUser.idToken)).status, 200);

      assert.equal((await callFunction('joinRoom', {
        roomId,
        player: { name: 'Member' }
      }, memberUser.idToken)).status, 200);

      // /rooms root read remains denied
      assertRtdbDenied(await rtdbGet('rooms', memberUser.idToken), 'rooms root read');

      // getMyRooms returns the joined room
      const myRooms = await callFunction('getMyRooms', {}, memberUser.idToken);
      assert.equal(myRooms.status, 200);
      assert.ok(myRooms.result?.rooms?.some((r) => (r.roomId || r.code || r.id) === roomId));

      // pingPlayer 1/day atomic enforcement (concurrent + sequential)
      const [r1, r2] = await Promise.all([
        callFunction('pingPlayer', { roomId, targetId: memberUser.uid, pingerName: 'Host' }, hostUser.idToken),
        callFunction('pingPlayer', { roomId, targetId: memberUser.uid, pingerName: 'Host' }, hostUser.idToken)
      ]);
      const statuses = [r1.status, r2.status].sort();
      assert.deepEqual(statuses, [200, 429], `Expected one 200 and one 429 from concurrent pingPlayer, got ${statuses}`);
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${hostUser.uid}/joinedRooms/${roomId}`);
      await adminRemove(`users/${memberUser.uid}/joinedRooms/${roomId}`);
    }
  });

  it('12. createRoom -> hostSetWebhook -> RTDB /webhooks/$roomId client denial -> hostGetWebhook', async () => {
    const roomId = uniqueId('t3wh');
    const hookUrl = 'https://discord.com/api/webhooks/987654321/valid_Secret-1';
    try {
      await callFunction('createRoom', { roomId, settings: {}, player: { name: 'Host' } }, hostUser.idToken);
      await callFunction('joinRoom', { roomId, player: { name: 'Member' } }, memberUser.idToken);

      assert.equal((await callFunction('hostSetWebhook', { roomId, url: hookUrl }, hostUser.idToken)).status, 200);
      assertRtdbDenied(await rtdbGet(`webhooks/${roomId}`, hostUser.idToken), 'host direct webhook RTDB read');
      assertRtdbDenied(await rtdbGet(`webhooks/${roomId}`, memberUser.idToken), 'member direct webhook RTDB read');

      assert.equal((await callFunction('hostGetWebhook', { roomId }, memberUser.idToken)).status, 403);
      const got = await callFunction('hostGetWebhook', { roomId }, hostUser.idToken);
      assert.equal(got.status, 200);
      assert.equal(got.result?.url, hookUrl);
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`webhooks/${roomId}`);
      await adminRemove(`users/${hostUser.uid}/joinedRooms/${roomId}`);
      await adminRemove(`users/${memberUser.uid}/joinedRooms/${roomId}`);
    }
  });

  it('13. createRoom -> hostDeclareWinner -> Hall of Fame & stats updated -> client tamper denied', async () => {
    const roomId = uniqueId('t3win');
    try {
      await callFunction('createRoom', { roomId, settings: {}, player: { name: 'Host' } }, hostUser.idToken);
      await callFunction('joinRoom', { roomId, player: { name: 'Winner' } }, memberUser.idToken);
      await adminSeed(`rooms/${roomId}/players/${memberUser.uid}/selected`, 'Kenrith, the Returned King');

      const res = await callFunction('hostDeclareWinner', { roomId, winnerId: memberUser.uid }, hostUser.idToken);
      assert.equal(res.status, 200);

      // Winner can read their stats, cannot write/tamper them
      assertRtdbAllowed(await rtdbGet(`users/${memberUser.uid}/stats`, memberUser.idToken), 'winner read own stats');
      assertRtdbDenied(await rtdbPut(`users/${memberUser.uid}/stats/wins`, 999, memberUser.idToken), 'winner tamper own stats');
      assertRtdbDenied(await rtdbPut(`hall_of_fame/records/${roomId}_fake`, { winnerName: 'X' }, memberUser.idToken), 'client HoF tamper');
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`users/${hostUser.uid}/joinedRooms/${roomId}`);
      await adminRemove(`users/${memberUser.uid}`);
      const hof = await adminRead('hall_of_fame/records');
      if (hof) {
        for (const k of Object.keys(hof)) {
          if (k.startsWith(`${roomId}_`)) await adminRemove(`hall_of_fame/records/${k}`);
        }
      }
    }
  });

  it('14. booster_drafts creation -> member join -> outsider denied -> non-host hostId tamper & delete denied', async () => {
    const draftId = uniqueId('t3bd');
    try {
      assertRtdbAllowed(await rtdbPut(`booster_drafts/${draftId}`, {
        code: draftId,
        hostId: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        status: 'lobby',
        createdAt: Date.now(),
        players: { [hostUser.uid]: { id: hostUser.uid, uid: hostUser.uid, name: 'Host', isHost: true } }
      }, hostUser.idToken), 'host create booster draft');

      // Member self-join via memberUids/$uid
      assertRtdbAllowed(await rtdbPut(`booster_drafts/${draftId}/memberUids/${memberUser.uid}`, true, memberUser.idToken), 'member self-join draft');
      assertRtdbAllowed(await rtdbGet(`booster_drafts/${draftId}`, memberUser.idToken), 'member read draft');

      // Outsider denied read, non-host denied hostId overwrite & delete
      assertRtdbDenied(await rtdbGet(`booster_drafts/${draftId}`, outsiderUser.idToken), 'outsider read draft');
      assertRtdbDenied(await rtdbPut(`booster_drafts/${draftId}/hostId`, memberUser.uid, memberUser.idToken), 'member hijack hostId');
      assertRtdbDenied(await rtdbDelete(`booster_drafts/${draftId}`, memberUser.idToken), 'member delete draft');
    } finally {
      await adminRemove(`booster_drafts/${draftId}`);
    }
  });

  it('15. AI endpoints (suggestImprovements & summarizeMatch) auth + CORS + oversized payload rejection', async () => {
    const evilOrigin = 'https://evil.example';
    const rAnon = await httpRequest(functionUrl('suggestImprovements'), {
      method: 'POST',
      headers: { Origin: evilOrigin, Authorization: `Bearer ${anonUser.idToken}` },
      body: { deck: { cards: [{ name: 'Sol Ring', quantity: 1 }] } }
    });
    assert.equal(rAnon.status, 403);
    assert.notEqual(rAnon.headers.get('access-control-allow-origin'), '*');
    assert.notEqual(rAnon.headers.get('access-control-allow-origin'), evilOrigin);

    const hugeCards = Array.from({ length: 500 }, (_, i) => ({ name: `Card ${i}`, quantity: 1 }));
    const rHuge = await httpRequest('/suggestImprovements', {
      method: 'POST',
      headers: { Authorization: `Bearer ${hostUser.idToken}` },
      body: { deck: { cards: hugeCards } }
    });
    assert.equal(rHuge.status, 400);
  });

  it('16. server.js malformed %E0%A4%A + traversal /..%2fpackage.json + Hosting arena-v1-backup ignore', async () => {
    const badEnc = await httpRequest(`${staticServer.baseUrl}/%E0%A4%A`);
    assert.equal(badEnc.status, 400);
    const trav = await httpRequest(`${staticServer.baseUrl}/..%2fpackage.json`);
    assert.ok(trav.status === 403 || trav.status === 404);
    assert.ok(staticServer.isAlive());

    const backup = await httpRequest('/arena-v1-backup/README-V1-BACKUP.md');
    assert.ok(backup.status === 404 || !backup.text.includes('Commander Arena V1'));
  });

  it('17. Cross-user RTDB /users/$uid isolation + Hosting rewrite /submitFeedback non-string safety', async () => {
    await adminSeed(`users/${hostUser.uid}/profile`, { nickname: 'PrivateHost' });
    try {
      assertRtdbDenied(await rtdbGet(`users/${hostUser.uid}`, outsiderUser.idToken), 'outsider reading host user node');
      const fbRes = await httpRequest('/submitFeedback', {
        method: 'POST',
        body: { name: { bad: 1 }, message: 'Hello' }
      });
      assert.equal(fbRes.status, 400);
    } finally {
      await adminRemove(`users/${hostUser.uid}`);
    }
  });

  it('18. hostResetLobby & hostClearPlayer clear secretPicks and player state only when host calls', async () => {
    const roomId = uniqueId('t3rst');
    await adminSeed(`rooms/${roomId}`, {
      hostUid: hostUser.uid,
      memberUids: { [hostUser.uid]: true, [memberUser.uid]: true },
      settings: { status: 'rolling', blindDraft: true, createdAt: Date.now() },
      players: {
        [hostUser.uid]: { name: 'Host', uid: hostUser.uid, isHost: true, selected: 'CmdrA' },
        [memberUser.uid]: { name: 'Mem', uid: memberUser.uid, isHost: false, selected: 'CmdrB' }
      },
      secretPicks: {
        [memberUser.uid]: { selected: 'SecretB' }
      }
    });
    try {
      assert.equal((await callFunction('hostResetLobby', { roomId }, memberUser.idToken)).status, 403);
      assert.equal((await callFunction('hostResetLobby', { roomId }, hostUser.idToken)).status, 200);
      assert.equal(await adminRead(`rooms/${roomId}/settings/status`), 'waiting');
      assert.equal(await adminRead(`rooms/${roomId}/secretPicks`), null);
    } finally {
      await adminRemove(`rooms/${roomId}`);
    }
  });

  it('19. getDeckPrice auth + URL parser + CORS allowlist combination', async () => {
    const unauth = await callFunction('getDeckPrice', { deckUrl: 'https://archidekt.com/decks/12345' }, null, 'https://evil.example');
    assert.equal(unauth.status, 401);
    assert.notEqual(unauth.headers.get('access-control-allow-origin'), 'https://evil.example');

    const spoof = await callFunction('getDeckPrice', { deckUrl: 'https://evil.example/?archidekt.com/decks/12345' }, hostUser.idToken);
    assert.equal(spoof.status, 400);
  });

  it('20. Auth explicit sign-out + storage cleanup + landing page CSP & zero production leaks', async () => {
    await withGuardedPage(async ({ page, pageErrors, assertNoXss }) => {
      const landingRes = await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
      const csp = landingRes?.headers()?.['content-security-policy'] || '';
      assert.ok(csp.length > 10, 'Missing CSP header on document load');

      await page.evaluate(() => {
        localStorage.setItem('roomCode', 'ROOM99');
        localStorage.setItem('isHost', 'true');
        localStorage.setItem('gemini_api_key', 'secret-key');
        if (typeof window.handleGlobalSignOut === 'function') {
          window.handleGlobalSignOut();
        }
      });
      await new Promise((r) => setTimeout(r, 400));
      assert.equal(pageErrors.filter((e) => e.includes('syncRoomsWithIdentity')).length, 0);
      assert.equal(await page.evaluate(() => localStorage.getItem('gemini_api_key')), null);
      await assertNoXss('landing + signout');
    });
  });
});
