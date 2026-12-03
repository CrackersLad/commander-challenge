// Shared client-side security & session hygiene helpers (ES module + window.MTGSecurity global)

const DEFAULT_SHORT_LINK_HOSTS = new Set([
    'edhchallenge.com',
    'www.edhchallenge.com',
    'commander-challenge.web.app',
    'commander-challenge.firebaseapp.com',
    'archidekt.com',
    'www.archidekt.com',
    'moxfield.com',
    'www.moxfield.com'
]);

const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '`': '&#96;'
};

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const SINGLE_SLASH_RELATIVE_RE = /^\/(?!\/)[^\s\\]*$/;
const FUNCTION_NAME_RE = /^[A-Za-z0-9_-]+$/;

export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>"'`]/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

export function sanitizeHTML(str) {
    return escapeHtml(str);
}

export function safeHttpUrl(url, fallback = '#', options = {}) {
    if (typeof url !== 'string') return fallback;
    const trimmed = url.trim();
    if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return fallback;

    if (options && options.allowRelative && SINGLE_SLASH_RELATIVE_RE.test(trimmed)) {
        return trimmed;
    }

    try {
        const parsed = new URL(trimmed);
        if (options && options.httpsOnly === true) {
            return parsed.protocol === 'https:' ? parsed.href : fallback;
        }
        return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : fallback;
    } catch (_) {
        return fallback;
    }
}

export function validateShortLinkTarget(rawUrl) {
    if (typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return null;

    if (SINGLE_SLASH_RELATIVE_RE.test(trimmed)) {
        return trimmed;
    }

    try {
        const parsed = new URL(trimmed);
        if (parsed.username || parsed.password) return null;

        const host = parsed.hostname.toLowerCase();
        const winLoc = typeof window !== 'undefined' ? window.location : null;
        const winHost = winLoc && typeof winLoc.hostname === 'string' ? winLoc.hostname.toLowerCase() : '';
        const isLocalDev = winHost === 'localhost' || winHost === '127.0.0.1';

        if (parsed.protocol === 'http:') {
            return (isLocalDev && host === winHost) ? parsed.href : null;
        }

        if (parsed.protocol !== 'https:') return null;

        if (DEFAULT_SHORT_LINK_HOSTS.has(host)) return parsed.href;
        if (winLoc && winLoc.protocol === 'https:' && winHost && host === winHost) return parsed.href;
        if (isLocalDev && host === winHost) return parsed.href;
        return null;
    } catch (_) {
        return null;
    }
}

export async function getAuthHeaders(authInstance, extraHeaders = {}) {
    const headers = { ...(extraHeaders || {}) };
    const authObj = authInstance || (typeof window !== 'undefined' ? window.auth : null);
    const user = authObj && authObj.currentUser ? authObj.currentUser : null;
    if (user && typeof user.getIdToken === 'function') {
        const token = await user.getIdToken();
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }
    }
    return headers;
}

export function clearAuthSessionStorage() {
    const exactLocalKeys = [
        'roomCode',
        'playerId',
        'isHost',
        'joinedRooms',
        'gemini_api_key',
        'playerName',
        'playerAvatar',
        'guestName',
        'guestPlayerId',
        'cmdr_guest_name',
        'cmdr_guest_history',
        'mtg_auth_uid'
    ];

    try {
        if (typeof localStorage !== 'undefined') {
            exactLocalKeys.forEach((key) => localStorage.removeItem(key));
            const allKeys = (typeof localStorage.key === 'function' && typeof localStorage.length === 'number')
                ? Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
                : Object.keys(localStorage);
            allKeys.forEach((key) => {
                if (typeof key === 'string' && key.startsWith('archidekt_')) {
                    localStorage.removeItem(key);
                }
            });
        }
    } catch (_) {}

    try {
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem('gemini_api_key');
            sessionStorage.removeItem('draftTabPlayerId');
        }
    } catch (_) {}
}

export function getGeminiApiKey() {
    try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem('gemini_api_key') !== null) {
            localStorage.removeItem('gemini_api_key');
        }
    } catch (_) {}

    try {
        if (typeof sessionStorage !== 'undefined') {
            return sessionStorage.getItem('gemini_api_key') || '';
        }
    } catch (_) {}
    return '';
}

export function setGeminiApiKey(key) {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem('gemini_api_key');
        }
    } catch (_) {}

    try {
        if (typeof sessionStorage === 'undefined') return;
        const trimmed = typeof key === 'string' ? key.trim() : '';
        if (trimmed) {
            sessionStorage.setItem('gemini_api_key', trimmed);
        } else {
            sessionStorage.removeItem('gemini_api_key');
        }
    } catch (_) {}
}

const delegatedRegistry = new WeakMap();

export function delegateEvent(rootEl, eventType, selector, handler) {
    if (!rootEl || typeof handler !== 'function' || typeof selector !== 'string' || !selector) {
        return () => {};
    }
    let perType = delegatedRegistry.get(rootEl);
    if (!perType) {
        perType = new Map();
        delegatedRegistry.set(rootEl, perType);
    }
    const key = `${eventType}::${selector}`;
    if (perType.has(key)) {
        rootEl.removeEventListener(eventType, perType.get(key));
    }
    const listener = (event) => {
        const match = event.target && typeof event.target.closest === 'function'
            ? event.target.closest(selector)
            : null;
        if (match && rootEl.contains(match)) {
            handler(event, match);
        }
    };
    perType.set(key, listener);
    rootEl.addEventListener(eventType, listener);
    return () => {
        rootEl.removeEventListener(eventType, listener);
        perType.delete(key);
    };
}

export function setSafeText(el, value) {
    if (!el) return;
    el.textContent = (value === null || value === undefined) ? '' : String(value);
}

export function getFunctionUrl(name) {
    if (typeof window !== 'undefined' && typeof window.getFunctionUrl === 'function') {
        return window.getFunctionUrl(name);
    }
    const cleanName = String(name || '').replace(/^\/+/, '');
    if (!FUNCTION_NAME_RE.test(cleanName)) {
        throw new Error(`Invalid Cloud Function name: ${name}`);
    }

    const loc = typeof location !== 'undefined' ? location : (typeof window !== 'undefined' ? window.location : null);
    const isLocalHost = Boolean(loc && (loc.hostname === 'localhost' || loc.hostname === '127.0.0.1'));
    let emulatorRequested = false;
    let emuCfg = null;

    if (isLocalHost) {
        emuCfg = typeof window !== 'undefined' ? window.__FIREBASE_EMULATORS__ : null;
        let queryFlag = false;
        try {
            queryFlag = Boolean(loc && new URLSearchParams(loc.search || '').get('emulator') === '1');
        } catch (_) {}
        let sessionFlag = false;
        try {
            sessionFlag = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('mtg_use_emulators') === '1';
        } catch (_) {}
        emulatorRequested = Boolean(emuCfg || queryFlag || sessionFlag);
    }

    if (isLocalHost && emulatorRequested) {
        if (emuCfg && typeof emuCfg === 'object' && emuCfg.useRelativeUrls) {
            return `/${cleanName}`;
        }
        const rawDefaultHost = (emuCfg && typeof emuCfg === 'object' && typeof emuCfg.host === 'string') ? emuCfg.host : '127.0.0.1';
        const defaultHost = rawDefaultHost.replace(/^https?:\/\//i, '').replace(/:\d+$/, '').replace(/\/.*$/, '') || '127.0.0.1';
        let fnHost = (emuCfg && typeof emuCfg === 'object' && (emuCfg.functions?.host ?? emuCfg.functionsHost ?? defaultHost)) || defaultHost;
        let fnPort = (emuCfg && typeof emuCfg === 'object') ? (emuCfg.functions?.port ?? emuCfg.functionsPort) : undefined;
        if (typeof fnHost === 'string') {
            const clean = fnHost.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
            const m = clean.match(/^(\[[^\]]+\]|[^:]+):(\d+)$/);
            if (m) {
                fnHost = m[1];
                if (fnPort === undefined || fnPort === null || fnPort === '') {
                    fnPort = Number(m[2]);
                }
            } else {
                fnHost = clean || defaultHost;
            }
        } else {
            fnHost = defaultHost;
        }
        const parsedPort = Number(fnPort ?? 5001);
        const finalPort = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 5001;
        return `http://${fnHost}:${finalPort}/commander-challenge/us-central1/${cleanName}`;
    }

    return `https://us-central1-commander-challenge.cloudfunctions.net/${cleanName}`;
}

const MTGSecurity = Object.freeze({
    escapeHtml,
    sanitizeHTML,
    safeHttpUrl,
    validateShortLinkTarget,
    getAuthHeaders,
    clearAuthSessionStorage,
    getGeminiApiKey,
    setGeminiApiKey,
    delegateEvent,
    setSafeText,
    getFunctionUrl
});

if (typeof window !== 'undefined') {
    window.MTGSecurity = MTGSecurity;
    if (typeof window.escapeHtml !== 'function') window.escapeHtml = escapeHtml;
    if (typeof window.sanitizeHTML !== 'function') window.sanitizeHTML = sanitizeHTML;
}

if (typeof document !== 'undefined') {
    const bindHistoryBack = () => {
        document.querySelectorAll('[data-action="history-back"]').forEach((btn) => {
            if (btn.dataset && btn.dataset.historyBackBound === '1') return;
            if (btn.dataset) btn.dataset.historyBackBound = '1';
            btn.addEventListener('click', () => {
                if (typeof window !== 'undefined' && window.history) {
                    window.history.back();
                }
            });
        });
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindHistoryBack);
    } else {
        bindHistoryBack();
    }
}

export default MTGSecurity;
