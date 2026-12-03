import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getDatabase, connectDatabaseEmulator } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-database.js";
import { getFunctions, connectFunctionsEmulator } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-functions.js";
import { getAuth, GoogleAuthProvider, OAuthProvider, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";

export const firebaseConfig = {
  apiKey: "AIzaSyAgz3iXNpyrBuLF_v2dl1LkcpAzF24j7so",
  authDomain: "commander-challenge.firebaseapp.com",
  databaseURL: "https://commander-challenge-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "commander-challenge",
  storageBucket: "commander-challenge.firebasestorage.app",
  messagingSenderId: "579721236208",
  appId: "1:579721236208:web:fe4b4de3bb543734bf7c35"
};

export const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const functions = getFunctions(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const discordProvider = new OAuthProvider('oidc.discord');
discordProvider.addScope('identify');
discordProvider.addScope('email');

const FUNCTION_NAME_RE = /^[A-Za-z0-9_-]+$/;
const isLocalHost = typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');

function resolveEmulatorConfig() {
  if (!isLocalHost) return { active: false, cfg: null };

  const cfg = typeof window !== 'undefined' ? window.__FIREBASE_EMULATORS__ : null;
  let queryFlag = false;
  try {
    queryFlag = new URLSearchParams(location.search || '').get('emulator') === '1';
    if (queryFlag && typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('mtg_use_emulators', '1');
    }
  } catch (_) {}

  let sessionFlag = false;
  try {
    sessionFlag = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('mtg_use_emulators') === '1';
  } catch (_) {}

  const active = Boolean(cfg || queryFlag || sessionFlag);
  return { active, cfg: (cfg && typeof cfg === 'object') ? cfg : {} };
}

const emulatorState = resolveEmulatorConfig();
export const isEmulatorMode = emulatorState.active;

export function isEmulatorActive() {
  return isEmulatorMode;
}

const emuCfg = emulatorState.cfg || {};

function parseEmulatorEndpoint(serviceCfg, hostKey, portKey, defaultPort) {
  const rawDefaultHost = (emuCfg.host && typeof emuCfg.host === 'string') ? emuCfg.host : '127.0.0.1';
  const defaultHost = rawDefaultHost.replace(/^https?:\/\//i, '').replace(/:\d+$/, '').replace(/\/.*$/, '') || '127.0.0.1';
  let host = serviceCfg?.host ?? emuCfg[hostKey] ?? defaultHost;
  let port = serviceCfg?.port ?? emuCfg[portKey];

  if (typeof host === 'string') {
    const clean = host.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    const m = clean.match(/^(\[[^\]]+\]|[^:]+):(\d+)$/);
    if (m) {
      host = m[1];
      if (port === undefined || port === null || port === '') {
        port = Number(m[2]);
      }
    } else if (clean) {
      host = clean;
    } else {
      host = defaultHost;
    }
  } else {
    host = defaultHost;
  }

  const parsedPort = Number(port ?? defaultPort);
  return {
    host: host || '127.0.0.1',
    port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : defaultPort
  };
}

const { host: authHost, port: authPort } = parseEmulatorEndpoint(emuCfg.auth, 'authHost', 'authPort', 9099);
const { host: dbHost, port: dbPort } = parseEmulatorEndpoint(emuCfg.database, 'databaseHost', 'databasePort', 9000);
const { host: fnHost, port: fnPort } = parseEmulatorEndpoint(emuCfg.functions, 'functionsHost', 'functionsPort', 5001);

if (isEmulatorMode && !globalThis.__MTG_EMULATORS_CONNECTED__) {
  globalThis.__MTG_EMULATORS_CONNECTED__ = true;
  connectAuthEmulator(auth, `http://${authHost}:${authPort}`, { disableWarnings: true });
  connectDatabaseEmulator(db, dbHost, dbPort);
  connectFunctionsEmulator(functions, fnHost, fnPort);
}

export function getFunctionUrl(name) {
  const cleanName = String(name || '').replace(/^\/+/, '');
  if (!FUNCTION_NAME_RE.test(cleanName)) {
    throw new Error(`Invalid Cloud Function name: ${name}`);
  }
  if (isEmulatorMode) {
    if (typeof window !== 'undefined' && window.__FIREBASE_EMULATORS__?.useRelativeUrls) {
      return `/${cleanName}`;
    }
    return `http://${fnHost}:${fnPort}/commander-challenge/us-central1/${cleanName}`;
  }
  return `https://us-central1-commander-challenge.cloudfunctions.net/${cleanName}`;
}

if (typeof window !== 'undefined') {
  window.getFunctionUrl = getFunctionUrl;
}
