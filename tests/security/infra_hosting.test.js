const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT_REPO = path.resolve(__dirname, '..', '..');
const { server, ROOT_DIR } = require('../../server.js');

let basePort;

function rawRequest(method, rawPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: basePort,
        method,
        path: rawPath,
        headers
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
            byteLength: Buffer.concat(chunks).length
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test.before(async () => {
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      basePort = server.address().port;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

// ============================================================
// 1. server.js HTTP Security & Hardening Tests (F-INFRA-01)
// ============================================================

test('server.js serves / and /index.html with security headers and without wildcard CORS', async () => {
  for (const p of ['/', '/index.html']) {
    const res = await rawRequest('GET', p);
    assert.equal(res.status, 200, `GET ${p} should return 200`);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.ok(res.headers['permissions-policy'], 'Permissions-Policy should be set');
    assert.equal(res.headers['access-control-allow-origin'], undefined, `Wildcard CORS must not be set on ${p}`);
  }
});

test('server.js serves /forge-engine/res/index.list with CORS enabled', async () => {
  const res = await rawRequest('GET', '/forge-engine/res/index.list');
  assert.equal(res.status, 200);
  assert.equal(res.headers['access-control-allow-origin'], '*');
  assert.ok(res.body.length > 0);
});

test('server.js returns 400 on malformed percent-encoding and null bytes without crashing', async () => {
  for (const badPath of ['/%E0%A4%A', '/%ZZ', '/index.html%00.txt']) {
    const res = await rawRequest('GET', badPath);
    assert.equal(res.status, 400, `Expected 400 for ${badPath}, got ${res.status}`);
  }
  const alive = await rawRequest('GET', '/');
  assert.equal(alive.status, 200, 'Server must stay alive after malformed URLs');
});

test('server.js blocks path traversal, sibling-prefix bypass, and dotfiles', async () => {
  for (const trav of ['/../package.json', '/..%2fpackage.json', '/../deploy.js', '/../public-sibling/test', '/app/../../package.json']) {
    const res = await rawRequest('GET', trav);
    assert.equal(res.status, 403, `Expected 403 for traversal path ${trav}, got ${res.status}`);
  }
  for (const dot of ['/.env', '/.git/config', '/forge-engine/.hidden']) {
    const res = await rawRequest('GET', dot);
    assert.equal(res.status, 404, `Expected 404 for dotfile path ${dot}, got ${res.status}`);
  }
});

test('server.js disables dynamic directory listing and dynamic index.list generation', async () => {
  for (const dir of ['/forge-engine/decks/', '/forge-engine/', '/arena-v1-backup/']) {
    const res = await rawRequest('GET', dir);
    assert.equal(res.status, 403, `Expected 403 for directory ${dir}, got ${res.status}`);
  }
  const missingIndexList = await rawRequest('GET', '/forge-engine/decks/index.list');
  assert.equal(missingIndexList.status, 404, 'Non-existent index.list must not be dynamically generated');
});

test('server.js validates HTTP Range requests strictly and rejects invalid/NaN/negative ranges with 416', async () => {
  const indexSize = fs.statSync(path.join(ROOT_DIR, 'index.html')).size;

  const valid = await rawRequest('GET', '/index.html', { Range: 'bytes=0-9' });
  assert.equal(valid.status, 206);
  assert.equal(valid.byteLength, 10);
  assert.equal(valid.headers['content-range'], `bytes 0-9/${indexSize}`);

  const suffix = await rawRequest('GET', '/index.html', { Range: 'bytes=-10' });
  assert.equal(suffix.status, 206);
  assert.equal(suffix.byteLength, 10);

  for (const badRange of ['bytes=abc-def', 'bytes=-10-5', 'bytes=0--5', 'bytes=999999999-', 'invalid', 'bytes=-', 'bytes=-0']) {
    const res = await rawRequest('GET', '/index.html', { Range: badRange });
    assert.equal(res.status, 416, `Expected 416 for Range "${badRange}", got ${res.status}`);
  }

  const alive = await rawRequest('GET', '/');
  assert.equal(alive.status, 200, 'Server must stay alive after malformed Range headers');
});

test('server.js enforces method allowlist (405), empty HEAD body, and non-echoing 404', async () => {
  for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const res = await rawRequest(m, '/index.html');
    assert.equal(res.status, 405, `Expected 405 for ${m}, got ${res.status}`);
  }

  const headFull = await rawRequest('HEAD', '/index.html');
  assert.equal(headFull.status, 200);
  assert.equal(headFull.byteLength, 0, 'HEAD response must have empty body');

  const headRange = await rawRequest('HEAD', '/index.html', { Range: 'bytes=0-9' });
  assert.equal(headRange.status, 206);
  assert.equal(headRange.byteLength, 0, 'HEAD range response must have empty body');

  const notFound = await rawRequest('GET', '/nonexistent_probe_marker_98765');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.body.includes('nonexistent_probe_marker_98765'), false, '404 must not echo reqPath');
});

// ============================================================
// 2. deploy.js Security & Input Validation Checks (F-INFRA-01)
// ============================================================

test('deploy.js uses execFileSync without execSync or shell: true and validates flags/notes', () => {
  const deploySrc = fs.readFileSync(path.join(ROOT_REPO, 'deploy.js'), 'utf8');
  assert.equal(deploySrc.includes('execSync'), false, 'deploy.js must not use execSync');
  assert.equal(/shell\s*:\s*true/.test(deploySrc), false, 'deploy.js must not use shell: true');
  assert.ok(deploySrc.includes('execFileSync'), 'deploy.js must use execFileSync');

  const runDeployExpectFail = (args, label) => {
    let failed = false;
    try {
      execFileSync(process.execPath, [path.join(ROOT_REPO, 'deploy.js'), ...args], {
        cwd: ROOT_REPO,
        stdio: 'pipe'
      });
    } catch (err) {
      failed = err.status !== 0;
    }
    assert.equal(failed, true, `deploy.js should exit non-zero for ${label}`);
  };

  runDeployExpectFail([], 'empty notes');
  runDeployExpectFail(['--unknown-flag', 'release notes'], 'unknown flag');
  runDeployExpectFail(['bad\x07notes'], 'control character in notes');
  runDeployExpectFail(['a'.repeat(1001)], 'oversized notes (>1000 chars)');
});

// ============================================================
// 3. firebase.json Hosting, Ignores & Emulators (F-HOST-01)
// ============================================================

test('firebase.json configures security headers, CSP, asset ignores, Forge CORS removal, and emulators', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT_REPO, 'firebase.json'), 'utf8'));

  // Ignores
  assert.ok(Array.isArray(cfg.hosting?.ignore));
  assert.ok(cfg.hosting.ignore.includes('**/arena-v1-backup/**'), 'Must ignore **/arena-v1-backup/**');
  assert.ok(
    cfg.hosting.ignore.includes('**/forge-engine/forge-gui-desktop-2.0.14-jar-with-dependencies.jar'),
    'Must ignore unused 39MB forge JAR'
  );

  // Global security header rule using regex: ".*" (required for Windows superstatic & prod)
  const globalRule = cfg.hosting.headers.find((h) => h.regex === '.*');
  assert.ok(globalRule, 'Global security header rule must use "regex": ".*"');

  const headerMap = Object.fromEntries(globalRule.headers.map((h) => [h.key.toLowerCase(), h.value]));
  assert.equal(headerMap['x-content-type-options'], 'nosniff');
  assert.equal(headerMap['x-frame-options'], 'DENY');
  assert.equal(headerMap['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.ok(headerMap['permissions-policy']);
  assert.match(headerMap['strict-transport-security'], /max-age=31536000/);

  const csp = headerMap['content-security-policy'];
  assert.ok(csp, 'Content-Security-Policy must be present');
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("base-uri 'self'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.equal(csp.includes("'unsafe-eval'"), false, 'CSP must not allow unsafe-eval');

  for (const origin of [
    'https://www.gstatic.com',
    'https://apis.google.com',
    'https://accounts.google.com',
    'https://commander-challenge.firebaseapp.com',
    'https://*.firebasedatabase.app',
    'https://us-central1-commander-challenge.cloudfunctions.net',
    'https://comparedecks-v3miuc3wbq-uc.a.run.app',
    'https://api.scryfall.com',
    'https://cards.scryfall.io',
    'https://svgs.scryfall.io',
    'https://storage.googleapis.com',
    'https://archidekt.com',
    'https://api.moxfield.com',
    'https://arena.edhchallenge.com',
    'https://*.googleusercontent.com',
    'https://cdn.discordapp.com'
  ]) {
    assert.ok(csp.includes(origin), `CSP must allow verified active origin ${origin}`);
  }

  // Regression guard: Firebase OAuth popup/iframe requires https://apis.google.com in script-src & frame-src
  const cspDirectives = Object.fromEntries(
    csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
      const [name, ...vals] = d.split(/\s+/);
      return [name, vals];
    })
  );
  assert.ok(
    cspDirectives['script-src']?.includes('https://apis.google.com'),
    'CSP script-src must allow https://apis.google.com for Firebase Google/OAuth popup sign-in'
  );
  assert.ok(
    cspDirectives['frame-src']?.includes('https://commander-challenge.firebaseapp.com') &&
    cspDirectives['frame-src']?.includes('https://accounts.google.com'),
    'CSP frame-src must allow Firebase authDomain and Google OAuth iframe origins'
  );

  // Forge rules must NOT emit Access-Control-Allow-Origin: *
  for (const target of ['/forge-engine/patches.jar', '/forge-engine/**']) {
    const rule = cfg.hosting.headers.find((h) => h.source === target);
    assert.ok(rule, `Expected header rule for ${target}`);
    const hasWildcardCors = rule.headers.some((h) => h.key.toLowerCase() === 'access-control-allow-origin');
    assert.equal(hasWildcardCors, false, `${target} must not have Access-Control-Allow-Origin`);
  }

  // Emulators
  assert.equal(cfg.emulators?.auth?.port, 9099);
  assert.equal(cfg.emulators?.functions?.port, 5001);
  assert.equal(cfg.emulators?.database?.port, 9000);
  assert.equal(cfg.emulators?.hosting?.port, 5000);
  assert.equal(cfg.emulators?.singleProjectMode, true);
});

// ============================================================
// 4. CI Workflow, functions/.gitignore, functions/package.json
// ============================================================

test('deploy.yml gates deploy on security tests with least-privilege permissions', () => {
  const yml = fs.readFileSync(path.join(ROOT_REPO, '.github', 'workflows', 'deploy.yml'), 'utf8');
  assert.match(yml, /permissions:\s*\r?\n\s*contents:\s*read/);
  assert.match(yml, /npm --prefix functions test/);
  assert.match(yml, /node --test tests\/security\/infra_hosting\.test\.js/);
  assert.match(yml, /firebase emulators:exec --only database,auth[^\n]*tests\/security\/database\.rules\.test\.js/);
  assert.match(yml, /needs:\s*test/);
  assert.match(yml, /github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
});

test('functions/.gitignore ignores .env files and functions/package.json defines test script without axios', () => {
  const gitignore = fs.readFileSync(path.join(ROOT_REPO, 'functions', '.gitignore'), 'utf8');
  assert.match(gitignore, /^\.env$/m);
  assert.match(gitignore, /^\.env\.\*$/m);
  assert.match(gitignore, /^!\.env\.example$/m);
  assert.match(gitignore, /^\.runtimeconfig\.json$/m);

  const fnPkg = JSON.parse(fs.readFileSync(path.join(ROOT_REPO, 'functions', 'package.json'), 'utf8'));
  assert.equal(fnPkg.scripts?.test, 'node --test test/*.test.js');
  assert.equal(fnPkg.dependencies?.axios, undefined, 'Unused axios dependency must be removed');
  assert.equal(fnPkg.devDependencies?.axios, undefined);
});

// ============================================================
// 5. Live Hosting Emulator HTTP Header Verification (optional env)
// ============================================================

test('Live Hosting Emulator serves security headers and omits wildcard CORS on Forge paths', {
  skip: !process.env.HOSTING_EMULATOR_URL
    ? 'Set HOSTING_EMULATOR_URL=http://127.0.0.1:5000 (e.g. via firebase emulators:exec --only hosting,auth)'
    : false
}, async () => {
  const baseUrl = process.env.HOSTING_EMULATOR_URL.replace(/\/$/, '');
  for (const p of ['/', '/index.html', '/script.js', '/service-worker.js', '/forge-engine/index.list']) {
    const res = await fetch(`${baseUrl}${p}`);
    assert.equal(res.status, 200, `Hosting emulator GET ${p} failed with ${res.status}`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', `Missing nosniff on ${p}`);
    assert.equal(res.headers.get('x-frame-options'), 'DENY', `Missing X-Frame-Options on ${p}`);
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', `Missing Referrer-Policy on ${p}`);
    assert.ok(res.headers.get('permissions-policy'), `Missing Permissions-Policy on ${p}`);
    assert.ok(res.headers.get('strict-transport-security'), `Missing HSTS on ${p}`);
    assert.ok(res.headers.get('content-security-policy'), `Missing CSP on ${p}`);
  }

  const forgeRes = await fetch(`${baseUrl}/forge-engine/index.list`);
  assert.equal(forgeRes.status, 200);
  assert.equal(forgeRes.headers.get('access-control-allow-origin'), null, 'Hosting emulator must not emit wildcard CORS on /forge-engine/**');
});
