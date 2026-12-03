import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

const require = createRequire(import.meta.url);
const admin = require(path.join(REPO_ROOT, 'functions', 'node_modules', 'firebase-admin'));
const puppeteer = require(path.join(REPO_ROOT, 'node_modules', 'puppeteer-core'));

export const PROJECT_ID = 'commander-challenge';
export const RTDB_NAMESPACE = 'commander-challenge-default-rtdb';
export const FUNCTIONS_REGION = 'us-central1';
export const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

export const ID_PATTERNS = {
  roomId: /^[A-Za-z0-9_-]{3,32}$/,
  draftId: /^[A-Za-z0-9_-]{3,48}$/,
  lookupCode: /^[A-Za-z0-9_-]{5,15}$/,
  collectionId: /^\d{1,12}$/,
  setCode: /^[a-z0-9]{2,6}$/
};

export const BLOCKED_PRODUCTION_HOSTS = [
  'firebasedatabase.app',
  'firebaseio.com',
  'cloudfunctions.net',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'edhchallenge.com',
  'commander-challenge.web.app',
  'commander-challenge.firebaseapp.com',
  'formsubmit.co',
  'discord.com',
  'discordapp.com',
  'generativelanguage.googleapis.com'
];

export const EXTERNAL_API_HOSTS_TO_ABORT = [
  'api.scryfall.com',
  'cards.scryfall.io',
  'archidekt.com',
  'api.moxfield.com',
  'moxfield.com',
  'edhrec.com',
  'api.edhrec.com'
];

function readRepoFirebaseJson() {
  try {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'firebase.json'), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function resolveEmulatorConfig() {
  const fbJson = readRepoFirebaseJson();
  const emu = fbJson.emulators || {};

  const dbHost = process.env.FIREBASE_DATABASE_EMULATOR_HOST ||
    `127.0.0.1:${emu.database?.port || 9200}`;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    `127.0.0.1:${emu.auth?.port || 9299}`;
  const fnHost = process.env.FUNCTIONS_EMULATOR_HOST ||
    `127.0.0.1:${emu.functions?.port || 5201}`;
  const hostingPort = parseInt(
    process.env.E2E_HOSTING_PORT || String(emu.hosting?.port || 5200),
    10
  );
  const hostingOrigin = `http://127.0.0.1:${hostingPort}`;

  return {
    projectId: PROJECT_ID,
    namespace: RTDB_NAMESPACE,
    region: FUNCTIONS_REGION,
    dbHost,
    authHost,
    fnHost,
    hostingPort,
    hostingOrigin,
    dbUrl: `http://${dbHost}/?ns=${RTDB_NAMESPACE}`,
    authBaseUrl: `http://${authHost}/identitytoolkit.googleapis.com/v1`,
    functionsBaseUrl: `http://${fnHost}/${PROJECT_ID}/${FUNCTIONS_REGION}`
  };
}

export const CONFIG = resolveEmulatorConfig();

// Ensure firebase-admin always targets local emulators
process.env.FIREBASE_DATABASE_EMULATOR_HOST = CONFIG.dbHost;
process.env.FIREBASE_AUTH_EMULATOR_HOST = CONFIG.authHost;
process.env.GCLOUD_PROJECT = PROJECT_ID;

let adminAppInstance = null;

export function getAdminApp() {
  if (!adminAppInstance) {
    if (admin.apps.length > 0) {
      adminAppInstance = admin.apps[0];
    } else {
      adminAppInstance = admin.initializeApp({
        projectId: PROJECT_ID,
        databaseURL: `http://${CONFIG.dbHost}/?ns=${RTDB_NAMESPACE}`
      });
    }
  }
  return adminAppInstance;
}

export function adminDb() {
  return getAdminApp().database();
}

export function adminAuth() {
  return getAdminApp().auth();
}

export async function adminSeed(dbPath, value) {
  const clean = String(dbPath).replace(/^\/+/, '');
  await adminDb().ref(clean).set(value);
}

export async function adminUpdate(dbPath, updates) {
  const clean = String(dbPath).replace(/^\/+/, '');
  await adminDb().ref(clean).update(updates);
}

export async function adminRead(dbPath) {
  const clean = String(dbPath).replace(/^\/+/, '');
  const snap = await adminDb().ref(clean).once('value');
  return snap.val();
}

export async function adminRemove(dbPath) {
  const clean = String(dbPath).replace(/^\/+/, '');
  await adminDb().ref(clean).remove();
}

// ==================== AUTH EMULATOR REST HELPERS ====================

let userSeq = 0;

export async function createUser(opts = {}) {
  userSeq += 1;
  const email = opts.email || `e2e_${Date.now()}_${userSeq}_${Math.random().toString(36).slice(2, 7)}@example.test`;
  const password = opts.password || 'TestPassw0rd!123';
  const displayName = opts.displayName || `E2EUser_${userSeq}`;
  const emailVerified = opts.emailVerified !== undefined ? Boolean(opts.emailVerified) : true;

  const signUpRes = await fetch(`${CONFIG.authBaseUrl}/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
      displayName,
      returnSecureToken: true
    })
  });
  const signUpData = await signUpRes.json();
  if (!signUpRes.ok) {
    throw new Error(`Auth signUp failed (${signUpRes.status}): ${JSON.stringify(signUpData)}`);
  }

  const uid = signUpData.localId;
  if (emailVerified || opts.disabled !== undefined) {
    await adminAuth().updateUser(uid, {
      emailVerified,
      displayName,
      ...(opts.disabled !== undefined ? { disabled: Boolean(opts.disabled) } : {})
    });
  }

  // Re-sign-in so email_verified claim is reflected in the returned idToken
  const signedIn = await signInWithPassword(email, password);
  return {
    uid: signedIn.uid,
    email,
    password,
    displayName,
    idToken: signedIn.idToken,
    refreshToken: signedIn.refreshToken,
    isAnonymous: false
  };
}

export async function signInWithPassword(email, password) {
  const res = await fetch(`${CONFIG.authBaseUrl}/accounts:signInWithPassword?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Auth signInWithPassword failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return {
    uid: data.localId,
    email: data.email,
    idToken: data.idToken,
    refreshToken: data.refreshToken
  };
}

export async function signInAnonymously() {
  const res = await fetch(`${CONFIG.authBaseUrl}/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Auth signInAnonymously failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return {
    uid: data.localId,
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    isAnonymous: true
  };
}

export async function revokeUserTokens(uid) {
  await adminAuth().revokeRefreshTokens(uid);
}

export async function deleteUser(uid) {
  try {
    await adminAuth().deleteUser(uid);
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') {
      throw err;
    }
  }
}

// ==================== RTDB EMULATOR REST HELPERS ====================

function buildRtdbUrl(dbPath, idToken = null) {
  const clean = String(dbPath).replace(/^\/+/, '').replace(/\.json$/, '');
  const qs = new URLSearchParams({ ns: RTDB_NAMESPACE });
  if (idToken) qs.set('auth', idToken);
  return `http://${CONFIG.dbHost}/${clean}.json?${qs.toString()}`;
}

async function rtdbRequest(method, dbPath, { body = undefined, idToken = null } = {}) {
  const url = buildRtdbUrl(dbPath, idToken);
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data };
}

export function rtdbGet(dbPath, idToken = null) {
  return rtdbRequest('GET', dbPath, { idToken });
}

export function rtdbPut(dbPath, body, idToken = null) {
  return rtdbRequest('PUT', dbPath, { body, idToken });
}

export function rtdbPatch(dbPath, body, idToken = null) {
  return rtdbRequest('PATCH', dbPath, { body, idToken });
}

export function rtdbDelete(dbPath, idToken = null) {
  return rtdbRequest('DELETE', dbPath, { idToken });
}

export function assertRtdbDenied(res, label = 'RTDB operation') {
  assert.ok(
    res.status === 401 || res.status === 403,
    `${label}: expected 401/403 permission denied, got HTTP ${res.status} (${JSON.stringify(res.data)})`
  );
}

export function assertRtdbAllowed(res, label = 'RTDB operation') {
  assert.ok(
    res.ok && res.status >= 200 && res.status < 300,
    `${label}: expected 2xx allowed, got HTTP ${res.status} (${JSON.stringify(res.data)})`
  );
}

// ==================== CLOUD FUNCTIONS V2 HELPERS ====================

export function functionUrl(name) {
  return `${CONFIG.functionsBaseUrl}/${name}`;
}

export function hostingUrl(relPath = '/') {
  const p = relPath.startsWith('/') ? relPath : `/${relPath}`;
  return `${CONFIG.hostingOrigin}${p}`;
}

export async function callFunction(name, data = {}, idToken = null, origin = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
  if (origin) headers['Origin'] = origin;

  const res = await fetch(functionUrl(name), {
    method: 'POST',
    headers,
    body: JSON.stringify({ data })
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return {
    status: res.status,
    ok: res.ok,
    headers: res.headers,
    body,
    result: body?.result,
    error: body?.error
  };
}

export async function httpRequest(pathOrUrl, options = {}) {
  let targetUrl = pathOrUrl;
  if (!/^https?:\/\//i.test(pathOrUrl)) {
    targetUrl = hostingUrl(pathOrUrl);
  }
  const parsed = new URL(targetUrl);
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error(`Refusing non-local httpRequest target: ${targetUrl}`);
  }

  const headers = { ...(options.headers || {}) };
  let body = options.body;
  if (body !== undefined && typeof body !== 'string' && !(body instanceof Buffer)) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    body = JSON.stringify(body);
  }

  const res = await fetch(targetUrl, {
    method: options.method || 'GET',
    headers,
    body,
    redirect: options.redirect || 'manual'
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  return {
    status: res.status,
    ok: res.ok,
    headers: res.headers,
    text,
    json
  };
}

// ==================== PUPPETEER GUARDED BROWSER ====================

let sharedBrowser = null;

export async function getBrowser() {
  if (!sharedBrowser || !sharedBrowser.connected) {
    sharedBrowser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--window-size=1280,900'
      ]
    });
  }
  return sharedBrowser;
}

export async function closeBrowser() {
  if (sharedBrowser) {
    try {
      await sharedBrowser.close();
    } catch {
      // ignore close errors
    }
    sharedBrowser = null;
  }
}

export function isBlockedProductionHost(hostname) {
  const h = (hostname || '').toLowerCase();
  return BLOCKED_PRODUCTION_HOSTS.some((blocked) => h === blocked || h.endsWith(`.${blocked}`));
}

export function isExternalApiHost(hostname) {
  const h = (hostname || '').toLowerCase();
  return EXTERNAL_API_HOSTS_TO_ABORT.some((apiHost) => h === apiHost || h.endsWith(`.${apiHost}`));
}

export async function withGuardedPage(fn, options = {}) {
  const browser = await getBrowser();
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1280, height: 900 });

  const blockedRequests = [];
  const abortedExternalRequests = [];
  const dialogs = [];
  const pageErrors = [];
  const consoleErrors = [];

  await page.evaluateOnNewDocument((emuCfg) => {
    window.__FIREBASE_EMULATORS__ = emuCfg;
  }, {
    authHost: CONFIG.authHost,
    databaseHost: CONFIG.dbHost,
    functionsHost: CONFIG.fnHost,
    hostingPort: CONFIG.hostingPort,
    projectId: CONFIG.projectId,
    databaseUrl: CONFIG.dbUrl
  });

  page.on('dialog', async (dialog) => {
    dialogs.push({ type: dialog.type(), message: dialog.message() });
    try {
      await dialog.dismiss();
    } catch {
      // ignore
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err?.message || String(err));
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    const reqUrl = req.url();
    if (options.requestInterceptor) {
      try {
        const handled = await options.requestInterceptor(req);
        if (handled === true) return;
      } catch {
        // fall through to standard guard
      }
    }

    if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl.startsWith('about:')) {
      return req.continue();
    }

    let parsed;
    try {
      parsed = new URL(reqUrl);
    } catch {
      return req.abort('blockedbyclient');
    }

    const host = parsed.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost') {
      return req.continue();
    }

    // Allow Firebase Web SDK ESM & Google Fonts static assets required to boot SPA
    if (
      (host === 'www.gstatic.com' && parsed.pathname.startsWith('/firebasejs/')) ||
      host === 'fonts.googleapis.com' ||
      host === 'fonts.gstatic.com'
    ) {
      return req.continue();
    }

    if (isBlockedProductionHost(host)) {
      blockedRequests.push({ url: reqUrl, resourceType: req.resourceType(), method: req.method() });
      return req.abort('blockedbyclient');
    }

    if (isExternalApiHost(host)) {
      abortedExternalRequests.push({ url: reqUrl, resourceType: req.resourceType() });
      return req.abort('blockedbyclient');
    }

    // Fail-closed: block any other unexpected external network request
    blockedRequests.push({ url: reqUrl, resourceType: req.resourceType(), method: req.method() });
    return req.abort('blockedbyclient');
  });

  let fnFailed = false;
  try {
    return await fn({
      page,
      context,
      blockedRequests,
      abortedExternalRequests,
      dialogs,
      pageErrors,
      consoleErrors,
      hostingUrl,
      assertNoXss: async (label = 'XSS check') => {
        const xssVal = await page.evaluate(() => window.__xss);
        assert.equal(xssVal, undefined, `${label}: window.__xss was triggered (${JSON.stringify(xssVal)})`);
        if (!options.allowDialogs) {
          assert.equal(
            dialogs.length,
            0,
            `${label}: unexpected browser dialog triggered: ${JSON.stringify(dialogs)}`
          );
        }
      },
      assertNoProductionRequests: (label = 'Production network guard') => {
        assert.equal(
          blockedRequests.length,
          0,
          `${label}: attempted outbound request(s) to blocked live/external hosts: ${JSON.stringify(blockedRequests)}`
        );
      }
    });
  } catch (err) {
    fnFailed = true;
    throw err;
  } finally {
    try {
      await context.close();
    } catch {
      // ignore
    }
    if (!fnFailed && options.failOnBlockedProduction !== false && blockedRequests.length > 0) {
      assert.equal(
        blockedRequests.length,
        0,
        `Production Network Guard triggered! Blocked outbound request(s): ${JSON.stringify(blockedRequests)}`
      );
    }
  }
}

// ==================== STATIC SERVER.JS HELPER ====================

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, '127.0.0.1');
  });
}

export async function startStaticServer(preferredPort = 8289) {
  const freePreferred = await isPortFree(preferredPort);
  const requestedPort = freePreferred ? preferredPort : 8290;

  const proc = spawn(process.execPath, [path.join(REPO_ROOT, 'server.js')], {
    cwd: REPO_ROOT,
    env: { ...process.env, PORT: String(requestedPort) },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let actualPort = null;
  let logs = '';

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Timed out waiting for server.js startup. Logs:\n${logs}`));
    }, 8000);

    const onData = (chunk) => {
      const text = chunk.toString();
      logs += text;
      const match = logs.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) {
        actualPort = parseInt(match[1], 10);
        clearTimeout(timeout);
        resolve();
      }
    };

    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.once('exit', (code) => {
      if (!actualPort) {
        clearTimeout(timeout);
        reject(new Error(`server.js exited prematurely (${code}). Logs:\n${logs}`));
      }
    });
  });

  const baseUrl = `http://127.0.0.1:${actualPort}`;
  return {
    port: actualPort,
    baseUrl,
    process: proc,
    isAlive: () => proc.exitCode === null && !proc.killed,
    stop: async () => {
      if (proc.exitCode === null && !proc.killed) {
        if (process.platform === 'win32') {
          await new Promise((res) => {
            const killer = spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
            killer.once('exit', () => res());
            killer.once('error', () => {
              try { proc.kill('SIGKILL'); } catch {}
              res();
            });
          });
        } else {
          proc.kill('SIGTERM');
        }
      }
    }
  };
}

export function uniqueId(prefix = 'e2e') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function waitUntil(predicateFn, timeoutMs = 5000, intervalMs = 150) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await predicateFn();
    if (res) return res;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return null;
}
