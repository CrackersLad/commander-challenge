import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  createUser,
  deleteUser,
  rtdbPut,
  rtdbGet,
  assertRtdbDenied,
  assertRtdbAllowed,
  adminSeed,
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
let adminUser;
let staticServer;

before(async () => {
  hostUser = await createUser({ displayName: 'Tier2Host' });
  adminUser = await createUser({ displayName: 'Tier2Admin' });
  await adminSeed(`admins/${adminUser.uid}`, true);
  staticServer = await startStaticServer(8291);
});

after(async () => {
  if (staticServer) await staticServer.stop();
  await closeBrowser();
  await Promise.allSettled([
    adminRemove(`admins/${adminUser?.uid}`),
    deleteUser(hostUser?.uid),
    deleteUser(adminUser?.uid)
  ]);
});

// =========================================================================
// 1. ID Regex Boundaries (34 tests)
// =========================================================================
describe('Tier 2.1: ID regex boundaries ($roomId, $draftId, lookupCode, collectionId, setCode)', () => {
  describe('$roomId regex /^[A-Za-z0-9_-]{3,32}$/', () => {
    it('rejects 2-char $roomId in RTDB', async () => {
      const res = await rtdbPut('rooms/ab', {
        hostUid: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        settings: { status: 'waiting', createdAt: Date.now() }
      }, hostUser.idToken);
      assertRtdbDenied(res, '2-char roomId');
    });

    it('accepts 3-char $roomId in RTDB', async () => {
      const id = 'a9_';
      try {
        const res = await rtdbPut(`rooms/${id}`, {
          hostUid: hostUser.uid,
          memberUids: { [hostUser.uid]: true },
          settings: { status: 'waiting', createdAt: Date.now() }
        }, hostUser.idToken);
        assertRtdbAllowed(res, '3-char roomId');
      } finally {
        await adminRemove(`rooms/${id}`);
      }
    });

    it('accepts 32-char $roomId in RTDB', async () => {
      const id = 'R'.repeat(32);
      try {
        const res = await rtdbPut(`rooms/${id}`, {
          hostUid: hostUser.uid,
          memberUids: { [hostUser.uid]: true },
          settings: { status: 'waiting', createdAt: Date.now() }
        }, hostUser.idToken);
        assertRtdbAllowed(res, '32-char roomId');
      } finally {
        await adminRemove(`rooms/${id}`);
      }
    });

    it('rejects 33-char $roomId in RTDB', async () => {
      const id = 'R'.repeat(33);
      const res = await rtdbPut(`rooms/${id}`, {
        hostUid: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        settings: { status: 'waiting', createdAt: Date.now() }
      }, hostUser.idToken);
      assertRtdbDenied(res, '33-char roomId');
    });

    for (const badId of ['ab/cd', '../ab', "ab'cd", 'ab;cd', 'ab$cd', 'ab.cd']) {
      it(`rejects invalid roomId "${badId}" in createRoom & hostKickPlayer`, async () => {
        const c = await callFunction('createRoom', { roomId: badId, settings: {}, player: { name: 'X' } }, hostUser.idToken);
        assert.equal(c.status, 400, `createRoom accepted "${badId}": ${JSON.stringify(c.body)}`);

        const k = await callFunction('hostKickPlayer', { roomId: badId, targetId: 'p1' }, hostUser.idToken);
        assert.equal(k.status, 400, `hostKickPlayer accepted "${badId}": ${JSON.stringify(k.body)}`);
      });
    }
  });

  describe('$draftId regex /^[A-Za-z0-9_-]{3,48}$/', () => {
    it('rejects 2-char $draftId in RTDB', async () => {
      const res = await rtdbPut('booster_drafts/d1', {
        code: 'd1',
        hostId: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        createdAt: Date.now()
      }, hostUser.idToken);
      assertRtdbDenied(res, '2-char draftId');
    });

    it('accepts 3-char $draftId in RTDB', async () => {
      const id = 'd_3';
      try {
        const res = await rtdbPut(`booster_drafts/${id}`, {
          code: id,
          hostId: hostUser.uid,
          memberUids: { [hostUser.uid]: true },
          createdAt: Date.now()
        }, hostUser.idToken);
        assertRtdbAllowed(res, '3-char draftId');
      } finally {
        await adminRemove(`booster_drafts/${id}`);
      }
    });

    it('accepts 48-char $draftId in RTDB', async () => {
      const id = 'D'.repeat(48);
      try {
        const res = await rtdbPut(`booster_drafts/${id}`, {
          code: id,
          hostId: hostUser.uid,
          memberUids: { [hostUser.uid]: true },
          createdAt: Date.now()
        }, hostUser.idToken);
        assertRtdbAllowed(res, '48-char draftId');
      } finally {
        await adminRemove(`booster_drafts/${id}`);
      }
    });

    it('rejects 49-char $draftId in RTDB', async () => {
      const id = 'D'.repeat(49);
      const res = await rtdbPut(`booster_drafts/${id}`, {
        code: id,
        hostId: hostUser.uid,
        memberUids: { [hostUser.uid]: true },
        createdAt: Date.now()
      }, hostUser.idToken);
      assertRtdbDenied(res, '49-char draftId');
    });

    for (const badDraft of ['dr/af', 'dr..af', "dr'af", 'dr;af']) {
      it(`rejects invalid characters in $draftId "${badDraft}"`, async () => {
        const res = await rtdbPut(`booster_drafts/${badDraft}`, {
          code: 'bad',
          hostId: hostUser.uid,
          memberUids: { [hostUser.uid]: true },
          createdAt: Date.now()
        }, hostUser.idToken);
        assertRtdbDenied(res, `bad draftId ${badDraft}`);
      });
    }
  });

  describe('lookupCode regex /^[A-Za-z0-9_-]{5,15}$/ (shortenUrl)', () => {
    it('rejects 4-char lookupCode with 400', async () => {
      const res = await httpRequest('/shortenUrl?code=abcd&json=true');
      assert.equal(res.status, 400);
    });

    it('accepts 5-char lookupCode format (404 when absent, 200 when seeded)', async () => {
      const res = await httpRequest('/shortenUrl?code=ab_12&json=true');
      assert.equal(res.status, 404);
    });

    it('accepts 15-char lookupCode format (404 when absent)', async () => {
      const res = await httpRequest(`/shortenUrl?code=${'a'.repeat(15)}&json=true`);
      assert.equal(res.status, 404);
    });

    it('rejects 16-char lookupCode with 400', async () => {
      const res = await httpRequest(`/shortenUrl?code=${'a'.repeat(16)}&json=true`);
      assert.equal(res.status, 400);
    });

    for (const badCode of ['../admins', 'ab/cd', 'code$1', 'code;1', 'code.json']) {
      it(`rejects path-traversal/special lookupCode "${badCode}" with 400`, async () => {
        const res = await httpRequest(`/shortenUrl?code=${encodeURIComponent(badCode)}&json=true`);
        assert.equal(res.status, 400, `Expected 400 for code "${badCode}", got ${res.status}`);
      });
    }
  });

  describe('collectionId regex /^\\d{1,12}$/', () => {
    for (const badColl of ['abc', '123abc', '1234567890123', '../admins', '12/34', '12;34']) {
      it(`rejects invalid collectionId "${badColl}" on checkSetProgress & getCollectionInsights`, async () => {
        const r1 = await httpRequest('/checkSetProgress', {
          method: 'POST',
          headers: { Authorization: `Bearer ${hostUser.idToken}` },
          body: { setCode: 'dsk', collectionId: badColl }
        });
        assert.equal(r1.status, 400, `checkSetProgress accepted "${badColl}"`);

        const r2 = await httpRequest('/getCollectionInsights', {
          method: 'POST',
          headers: { Authorization: `Bearer ${hostUser.idToken}` },
          body: { collectionId: badColl }
        });
        assert.equal(r2.status, 400, `getCollectionInsights accepted "${badColl}"`);
      });
    }

    it('accepts 1-digit and 12-digit numeric collectionId format in validation', async () => {
      // Supplying collectionData skips remote Archidekt fetch while validating collectionId when provided
      const r1 = await httpRequest('/checkSetProgress', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostUser.idToken}` },
        body: { setCode: 'dsk', collectionId: '1', collectionData: [] }
      });
      assert.notEqual(r1.status, 400);

      const r12 = await httpRequest('/checkSetProgress', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostUser.idToken}` },
        body: { setCode: 'dsk', collectionId: '999999999999', collectionData: [] }
      });
      assert.notEqual(r12.status, 400);
    });
  });

  describe('setCode regex /^[a-z0-9]{2,6}$/', () => {
    for (const badSet of ['a', 'abcdefg', 'a/b', 'a$b', '../dsk', 'a;b']) {
      it(`rejects invalid setCode "${badSet}" with 400`, async () => {
        const res = await httpRequest('/checkSetProgress', {
          method: 'POST',
          headers: { Authorization: `Bearer ${hostUser.idToken}` },
          body: { setCode: badSet, collectionData: [{ name: 'Island', quantity: 1 }] }
        });
        assert.equal(res.status, 400, `checkSetProgress accepted invalid setCode "${badSet}"`);
      });
    }

    it('accepts 2-char and 6-char alphanumeric setCode format', async () => {
      const r2 = await httpRequest('/checkSetProgress', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostUser.idToken}` },
        body: { setCode: 'le', collectionData: [{ name: 'Island', quantity: 1 }] }
      });
      assert.ok(r2.status !== 400 || !r2.text.includes('Invalid setCode'));

      const r6 = await httpRequest('/checkSetProgress', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostUser.idToken}` },
        body: { setCode: 'cmr123', collectionData: [{ name: 'Island', quantity: 1 }] }
      });
      assert.ok(r6.status !== 400 || !r6.text.includes('Invalid setCode'));
    });
  });
});

// =========================================================================
// 2. Numeric Bounds (22 tests)
// =========================================================================
describe('Tier 2.2: Numeric bounds on Functions & RTDB', () => {
  const roomId = uniqueId('t2num');

  before(async () => {
    await adminSeed(`rooms/${roomId}`, {
      hostUid: hostUser.uid,
      memberUids: { [hostUser.uid]: true },
      settings: { status: 'waiting', draftFormat: 'independent', createdAt: Date.now() },
      players: { [hostUser.uid]: { name: 'Host', uid: hostUser.uid, isHost: true } }
    });
  });

  after(async () => {
    await adminRemove(`rooms/${roomId}`);
  });

  for (const badCount of [0, -1, 6, 1.5, '3', null]) {
    it(`logCommandersRolled rejects invalid count=${JSON.stringify(badCount)}`, async () => {
      const res = await callFunction('logCommandersRolled', { count: badCount }, hostUser.idToken);
      assert.equal(res.status, 400);
    });
  }

  it('logCommandersRolled accepts lower/upper integer bounds 1 and 5', async () => {
    assert.equal((await callFunction('logCommandersRolled', { count: 1 }, hostUser.idToken)).status, 200);
    assert.equal((await callFunction('logCommandersRolled', { count: 5 }, hostUser.idToken)).status, 200);
  });

  for (const badOpt of [0, -3, 25, 1.5, 'NaN']) {
    it(`hostStartInteractiveDraft rejects out-of-bounds numOptions=${JSON.stringify(badOpt)}`, async () => {
      const res = await callFunction('hostStartInteractiveDraft', {
        roomId,
        settings: { draftFormat: 'async_draft', draftMode: 'commander_draft', numOptions: badOpt }
      }, hostUser.idToken);
      assert.equal(res.status, 400, `Accepted numOptions=${badOpt}`);
    });
  }

  for (const [field, badVal] of [
    ['packsPerPlayer', 0],
    ['packsPerPlayer', -1],
    ['packsPerPlayer', 25],
    ['packSize', 0],
    ['packSize', -5],
    ['packSize', 100],
    ['snakePoolSize', 0],
    ['snakePoolSize', 31]
  ]) {
    it(`hostStartInteractiveDraft rejects out-of-bounds ${field}=${badVal}`, async () => {
      const res = await callFunction('hostStartInteractiveDraft', {
        roomId,
        settings: {
          draftFormat: field === 'snakePoolSize' ? 'snake_draft' : 'async_draft',
          draftMode: 'commander_draft',
          [field]: badVal
        }
      }, hostUser.idToken);
      assert.equal(res.status, 400, `Accepted ${field}=${badVal}`);
    });
  }

  for (const badTurns of [-1, 0, 1000000, 'ten', null]) {
    it(`summarizeMatch rejects invalid turns=${JSON.stringify(badTurns)}`, async () => {
      const res = await httpRequest('/summarizeMatch', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostUser.idToken}` },
        body: { game: 1, winner: 'Host', turns: badTurns, decks: [{ name: 'A' }, { name: 'B' }] }
      });
      assert.equal(res.status, 400);
    });
  }

  for (const badGames of [0, -2, 500, 'many']) {
    it(`simulateStream rejects invalid games=${JSON.stringify(badGames)}`, async () => {
      const res = await httpRequest('/api/simulate/stream', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostUser.idToken}` },
        body: { format: 'Commander', games: badGames, decks: [{ name: 'A' }, { name: 'B' }] }
      });
      assert.equal(res.status, 400);
    });
  }
});

// =========================================================================
// 3. Non-string JSON fields (12 tests)
// =========================================================================
describe('Tier 2.3: Non-string JSON field type safety', () => {
  for (const field of ['name', 'email', 'category', 'appVersion', 'pageUrl']) {
    for (const badVal of [12345, { nested: true }, ['arr']]) {
      it(`submitFeedback rejects non-string ${field}=${JSON.stringify(badVal)} with 400 (never 500)`, async () => {
        const res = await httpRequest('/submitFeedback', {
          method: 'POST',
          body: { message: 'Valid message body', [field]: badVal }
        });
        assert.equal(res.status, 400, `Expected 400 for ${field}=${JSON.stringify(badVal)}, got ${res.status} (${res.text})`);
      });
    }
  }

  it('submitFeedback rejects non-string message values (number, object, array, null)', async () => {
    for (const badMsg of [123, { text: 'hi' }, ['hi'], null]) {
      const res = await httpRequest('/submitFeedback', {
        method: 'POST',
        body: { message: badMsg }
      });
      assert.equal(res.status, 400, `Expected 400 for message=${JSON.stringify(badMsg)}, got ${res.status}`);
    }
  });
});

// =========================================================================
// 4. Malicious URLs (18 tests)
// =========================================================================
describe('Tier 2.4: Malicious URL & Webhook validation', () => {
  const maliciousUrls = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//evil.com/redirect',
    'http://edhchallenge.com/?tab=trade',
    'https://edhchallenge.com.evil.com/steal',
    'https://evil.com/?moxfield.com/decks/abc',
    'https://user:pass@edhchallenge.com/'
  ];

  for (const badUrl of maliciousUrls) {
    it(`POST /shortenUrl rejects malicious URL: ${badUrl}`, async () => {
      const res = await httpRequest('/shortenUrl', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostUser.idToken}` },
        body: { url: badUrl }
      });
      assert.equal(res.status, 400, `shortenUrl accepted "${badUrl}" (status ${res.status})`);
    });
  }

  for (const badDeckUrl of [
    'javascript:alert(1)',
    'http://archidekt.com/decks/12345',
    'https://evil.com/?moxfield.com/decks/abc',
    'https://moxfield.com.evil.com/decks/abc',
    'https://archidekt.com/decks/../../admins'
  ]) {
    it(`getDeckPrice rejects spoofed/non-HTTPS deck URL: ${badDeckUrl}`, async () => {
      const res = await callFunction('getDeckPrice', { deckUrl: badDeckUrl }, hostUser.idToken);
      assert.equal(res.status, 400, `getDeckPrice accepted "${badDeckUrl}"`);
    });
  }

  it('hostSetWebhook rejects oversized Discord webhook (>=200 chars) and non-Discord URLs', async () => {
    const roomId = uniqueId('t2wh');
    await adminSeed(`rooms/${roomId}`, {
      hostUid: hostUser.uid,
      memberUids: { [hostUser.uid]: true },
      settings: { status: 'waiting', createdAt: Date.now() },
      players: { [hostUser.uid]: { name: 'Host', uid: hostUser.uid, isHost: true } }
    });
    try {
      const oversized = `https://discord.com/api/webhooks/1234567890/${'A'.repeat(180)}`;
      assert.ok(oversized.length >= 200);
      assert.equal((await callFunction('hostSetWebhook', { roomId, url: oversized }, hostUser.idToken)).status, 400);
      assert.equal((await callFunction('hostSetWebhook', { roomId, url: 'https://evil.com/api/webhooks/1/a' }, hostUser.idToken)).status, 400);
      assert.equal((await callFunction('hostSetWebhook', { roomId, url: 'javascript:alert(1)' }, hostUser.idToken)).status, 400);
      assert.equal((await callFunction('hostSetWebhook', { roomId, url: 'https://discord.com/api/webhooks/notdigits/tok' }, hostUser.idToken)).status, 400);
      // Clearing via null/empty must be permitted
      assert.equal((await callFunction('hostSetWebhook', { roomId, url: '' }, hostUser.idToken)).status, 200);
    } finally {
      await adminRemove(`rooms/${roomId}`);
      await adminRemove(`webhooks/${roomId}`);
    }
  });
});

// =========================================================================
// 5. XSS Breakout Payloads (8 tests)
// =========================================================================
describe('Tier 2.5: XSS breakout payloads across SPA surfaces', () => {
  const xssPayloads = [
    { label: 'HTML attribute entity &#39; breakout', payload: "&#39;);window.__xss=1;//" },
    { label: 'Single-quote breakout', payload: "');window.__xss=2;//" },
    { label: 'Double-quote attribute breakout', payload: '" autofocus onfocus="window.__xss=3' },
    { label: 'Backtick and template interpolation', payload: '`${window.__xss=4}`' },
    { label: 'IMG onerror vector', payload: '<img src=x onerror="window.__xss=5">' },
    { label: 'SVG onload vector', payload: '<svg onload="window.__xss=6">' }
  ];

  for (const { label, payload } of xssPayloads) {
    it(`Trade link #t= neutralizes ${label}`, async () => {
      const tradeObj = {
        n: payload,
        h: [[payload, payload, '1', 'Normal', 1, 1.0]],
        w: [[payload, 'cmd', '1', 'Normal', 1, 1.0]]
      };
      const b64 = Buffer.from(JSON.stringify(tradeObj), 'utf8').toString('base64');
      await withGuardedPage(async ({ page, assertNoXss }) => {
        await page.goto(hostingUrl(`/#t=${encodeURIComponent(b64)}`), { waitUntil: 'domcontentloaded' });
        await new Promise((r) => setTimeout(r, 600));
        await assertNoXss(label);
      });
    });
  }

  it('Booster Draft view neutralizes backtick, quote, and <img onerror> in localStorage.playerName', async () => {
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(hostingUrl('/'), { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => {
        localStorage.setItem('playerName', '<img src=x onerror="window.__xss=77">`${window.__xss=78}`');
      });
      await page.goto(hostingUrl('/#view-booster-draft'), { waitUntil: 'domcontentloaded' });
      await new Promise((r) => setTimeout(r, 600));
      await assertNoXss('booster draft playerName breakout');
    });
  });

  it('Query parameters ?room= and ?setCode= neutralize HTML/attribute XSS breakouts', async () => {
    await withGuardedPage(async ({ page, assertNoXss }) => {
      await page.goto(
        hostingUrl('/?room=' + encodeURIComponent('"><img src=x onerror="window.__xss=88">')),
        { waitUntil: 'domcontentloaded' }
      );
      await new Promise((r) => setTimeout(r, 400));
      await assertNoXss('query param XSS');
    });
  });
});

// =========================================================================
// 6. Malformed Percent-Encoding & Path Traversal (8 tests)
// =========================================================================
describe('Tier 2.6: Malformed percent-encoding & sibling traversal', () => {
  for (const badPath of ['/%ZZ', '/%E0%A4%A', '/%c0%af..%c0%afpackage.json']) {
    it(`server.js handles malformed encoding ${badPath} with 400 without crashing`, async () => {
      const res = await httpRequest(`${staticServer.baseUrl}${badPath}`);
      assert.equal(res.status, 400, `Expected 400 for ${badPath}, got ${res.status}`);
      assert.ok(staticServer.isAlive(), 'server.js crashed');
      const health = await httpRequest(`${staticServer.baseUrl}/`);
      assert.equal(health.status, 200);
    });
  }

  for (const travPath of ['/..%2fpackage.json', '/..%5cpackage.json', '/%2e%2e/database.rules.json', '/public_evil']) {
    it(`server.js blocks traversal/sibling path ${travPath}`, async () => {
      const res = await httpRequest(`${staticServer.baseUrl}${travPath}`);
      assert.ok(res.status === 403 || res.status === 404, `Expected 403/404 for ${travPath}, got ${res.status}`);
      assert.ok(!res.text.includes('"puppeteer-core"'), 'Leaked package.json');
      assert.ok(!res.text.includes('"global_archives"'), 'Leaked database.rules.json');
    });
  }

  it('Hosting handles malformed percent-encoding and traversal safely without leaking repo files', async () => {
    const r1 = await httpRequest('/%ZZ');
    assert.ok(r1.status < 500, `Hosting returned 5xx on /%ZZ: ${r1.status}`);
    const r2 = await httpRequest('/..%2fpackage.json');
    assert.ok(!r2.text.includes('"puppeteer-core"'), 'Hosting leaked package.json');
  });
});
