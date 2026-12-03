/**
 * Shared HTTP, CORS, Auth, Rate-Limiting, Validation, and Sanitization utilities.
 */

const { URL } = require("url");

const DEFAULT_HEADERS = {
    "Accept": "application/json, text/plain, */*",
    "User-Agent": "CommanderDraftChallenge/8.3 (https://github.com/CrackersLad/commander-challenge; contact@edhchallenge.com)",
    "Accept-Language": "en-US,en;q=0.9"
};

const ROOM_ID_RE = /^[A-Za-z0-9_-]{3,32}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const SHORT_CODE_RE = /^[A-Za-z0-9_-]{5,15}$/;
const SET_CODE_RE = /^[a-z0-9]{2,6}$/;
const COLLECTION_ID_RE = /^\d{1,12}$/;
const DISCORD_WEBHOOK_RE = /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;
const API_KEY_RE = /^[A-Za-z0-9_-]{10,256}$/;

const BASE_ALLOWED_ORIGINS = [
    "https://edhchallenge.com",
    "https://www.edhchallenge.com",
    "https://commander-challenge.web.app",
    "https://commander-challenge.firebaseapp.com"
];

const ALLOWED_ORIGINS_SET = new Set(BASE_ALLOWED_ORIGINS);
const EMULATOR_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

class HttpError extends Error {
    constructor(statusCode, publicMessage, details = null) {
        super(publicMessage);
        this.name = "HttpError";
        this.statusCode = statusCode;
        this.publicMessage = publicMessage;
        this.details = details;
    }
}

function getAllowedOrigins() {
    if (process.env.FUNCTIONS_EMULATOR === "true") {
        return [
            ...BASE_ALLOWED_ORIGINS,
            "http://127.0.0.1:8089",
            "http://localhost:8089",
            "http://127.0.0.1:5000",
            "http://localhost:5000",
            "http://127.0.0.1:5002",
            "http://localhost:5002",
            "https://127.0.0.1:5000",
            "https://localhost:5000"
        ];
    }
    return [...BASE_ALLOWED_ORIGINS];
}

function isOriginAllowed(origin) {
    if (typeof origin !== "string" || !origin) return false;
    if (ALLOWED_ORIGINS_SET.has(origin)) return true;
    if (process.env.FUNCTIONS_EMULATOR === "true" && EMULATOR_ORIGIN_RE.test(origin)) {
        return true;
    }
    return false;
}

/**
 * Applies strict origin-allowlisted CORS headers and handles OPTIONS / disallowed methods.
 * Returns true if request processing should continue, false if response has already been sent.
 */
function applyCors(req, res, allowedMethods = ["GET", "POST", "OPTIONS"]) {
    const methods = Array.isArray(allowedMethods)
        ? allowedMethods.map(m => String(m).toUpperCase())
        : String(allowedMethods).split(",").map(m => m.trim().toUpperCase()).filter(Boolean);

    const setHeader = typeof res.set === "function"
        ? res.set.bind(res)
        : (typeof res.setHeader === "function" ? res.setHeader.bind(res) : () => {});

    setHeader("Vary", "Origin");

    const origin = req.headers?.origin || req.headers?.Origin;
    if (origin !== undefined) {
        if (!isOriginAllowed(origin)) {
            res.status(403).json({ error: "Origin not allowed." });
            return false;
        }
        setHeader("Access-Control-Allow-Origin", origin);
        setHeader("Access-Control-Allow-Methods", methods.join(", "));
        setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Firebase-AppCheck");
        setHeader("Access-Control-Max-Age", "3600");
    }

    if (req.method === "OPTIONS") {
        res.status(204).send("");
        return false;
    }

    if (!methods.includes(req.method)) {
        res.status(405).json({ error: "Method not allowed." });
        return false;
    }

    return true;
}

function isAnonymousToken(decodedToken) {
    const provider = decodedToken?.firebase?.sign_in_provider;
    return !provider || provider === "anonymous";
}

/**
 * Verifies a Firebase Bearer ID Token from Authorization header.
 * Fails closed if Admin SDK is uninitialized or token is missing/invalid/revoked.
 */
async function verifyBearerToken(req, admin, { allowAnonymous = false, optional = false, checkRevoked = true } = {}) {
    const authHeader = req.headers?.authorization || req.headers?.Authorization;
    if (!authHeader) {
        if (optional) return null;
        throw new HttpError(401, "Missing authorization token.");
    }

    if (typeof authHeader !== "string") {
        throw new HttpError(401, "Invalid authorization header.");
    }

    const match = authHeader.match(/^Bearer\s+([A-Za-z0-9._-]+)$/);
    if (!match || match[1].length < 10 || match[1].length > 8192) {
        throw new HttpError(401, "Invalid or malformed Bearer token.");
    }

    const idToken = match[1];
    if (!admin || !Array.isArray(admin.apps) || admin.apps.length === 0 || typeof admin.auth !== "function") {
        throw new HttpError(401, "Authentication service unavailable.");
    }

    let decoded;
    try {
        decoded = await admin.auth().verifyIdToken(idToken, checkRevoked);
    } catch (err) {
        throw new HttpError(401, "Invalid or revoked authentication token.");
    }

    if (!decoded || !decoded.uid) {
        throw new HttpError(401, "Invalid authentication token payload.");
    }

    if (!allowAnonymous && isAnonymousToken(decoded)) {
        throw new HttpError(403, "Authenticated non-anonymous account required.");
    }

    return decoded;
}

// Sliding/fixed-window in-memory rate limiter
const rateLimitStore = new Map();

function checkRateLimit(key, maxRequests, windowMs) {
    const now = Date.now();
    if (rateLimitStore.size > 5000) {
        for (const [k, v] of rateLimitStore.entries()) {
            if (now > v.resetAt) rateLimitStore.delete(k);
        }
    }
    let entry = rateLimitStore.get(key);
    if (!entry || now > entry.resetAt) {
        entry = { count: 0, resetAt: now + windowMs };
        rateLimitStore.set(key, entry);
    }
    entry.count += 1;
    return {
        allowed: entry.count <= maxRequests,
        remaining: Math.max(0, maxRequests - entry.count),
        retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
    };
}

function resetRateLimits() {
    rateLimitStore.clear();
}

/**
 * Atomic RTDB-backed rate limiter with in-memory fallback when DB is unavailable.
 */
async function enforceRateLimit(bucket, key, limits, db = null) {
    const maxRequests = Math.max(1, Number(limits?.maxRequests || 30));
    const windowMs = Math.max(1000, Number(limits?.windowMs || 60000));
    const minIntervalMs = Math.max(0, Number(limits?.minIntervalMs || 0));

    const safeBucket = String(bucket || "default").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || "default";
    const safeKey = String(key || "anon").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128) || "anon";

    if (db && typeof db.ref === "function") {
        const ref = db.ref(`rate_limits/${safeBucket}/${safeKey}`);
        const now = Date.now();
        try {
            const tx = await ref.transaction((current) => {
                if (!current || typeof current !== "object" || (now - (current.windowStart || 0) >= windowMs)) {
                    return { count: 1, windowStart: now, lastAt: now };
                }
                if (minIntervalMs > 0 && (now - (current.lastAt || 0) < minIntervalMs)) {
                    return undefined;
                }
                if ((current.count || 0) >= maxRequests) {
                    return undefined;
                }
                return {
                    count: (current.count || 0) + 1,
                    windowStart: current.windowStart,
                    lastAt: now
                };
            });
            if (!tx || !tx.committed) {
                throw new HttpError(429, "Rate limit exceeded. Please wait and try again.");
            }
            return true;
        } catch (err) {
            if (err instanceof HttpError) throw err;
            // Fallback to in-memory limiter if RTDB transaction fails unexpectedly
        }
    }

    const memResult = checkRateLimit(`${safeBucket}:${safeKey}`, maxRequests, windowMs);
    if (!memResult.allowed) {
        throw new HttpError(429, "Rate limit exceeded. Please wait and try again.");
    }
    return true;
}

function isSafeHttpsUrl(rawUrl, allowedHosts = null, { maxLen = 2048, allowEmulatorHttpLocalhost = false } = {}) {
    if (typeof rawUrl !== "string") return false;
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > maxLen) return false;
    if (/[\x00-\x1F\x7F<>\s]/.test(trimmed)) return false;
    try {
        const parsed = new URL(trimmed);
        if (parsed.username || parsed.password) return false;
        const hostname = parsed.hostname.toLowerCase();
        const isEmulatorLocal = allowEmulatorHttpLocalhost &&
            process.env.FUNCTIONS_EMULATOR === "true" &&
            parsed.protocol === "http:" &&
            (hostname === "localhost" || hostname === "127.0.0.1");

        if (parsed.protocol !== "https:" && !isEmulatorLocal) {
            return false;
        }
        if (allowedHosts && !isEmulatorLocal) {
            const hostSet = allowedHosts instanceof Set
                ? allowedHosts
                : new Set(Array.from(allowedHosts).map(h => String(h).toLowerCase()));
            if (!hostSet.has(hostname)) return false;
        }
        return true;
    } catch (_) {
        return false;
    }
}

function normalizeSafeHttpsUrl(rawUrl, allowedHosts = null, opts = {}) {
    if (!isSafeHttpsUrl(rawUrl, allowedHosts, opts)) return null;
    try {
        const normalized = new URL(rawUrl.trim()).toString();
        if (/[\x00-\x1F\x7F<>\s]/.test(normalized)) return null;
        return normalized;
    } catch (_) {
        return null;
    }
}

function escapeDiscordMarkdown(str, maxLen = 120) {
    if (typeof str !== "string") return "";
    return str
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
        .replace(/[\r\n]+/g, " ")
        .replace(/@/g, "@\u200B")
        .replace(/([\\*_`~|>[\]()])/g, "\\$1")
        .trim()
        .slice(0, maxLen);
}

function sanitizeText(val, { maxLen = 200, stripNewlines = true, fieldName = "field", required = false, truncate = false } = {}) {
    if (val === undefined || val === null) {
        if (required) {
            throw new HttpError(400, `Missing required '${fieldName}' field.`);
        }
        return "";
    }
    if (typeof val !== "string") {
        throw new HttpError(400, `Invalid '${fieldName}': expected string.`);
    }
    let cleaned = val.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
    if (stripNewlines) {
        cleaned = cleaned.replace(/[\r\n]+/g, " ");
    }
    cleaned = cleaned.trim();
    if (required && !cleaned) {
        throw new HttpError(400, `Missing required '${fieldName}' field.`);
    }
    if (cleaned.length > maxLen) {
        if (truncate) {
            cleaned = cleaned.slice(0, maxLen);
        } else {
            throw new HttpError(400, `'${fieldName}' exceeds maximum length (${maxLen}).`);
        }
    }
    return cleaned;
}

/**
 * Performs a fetch request with automatic retries on HTTP 429 (Too Many Requests)
 * and HTTP 503 (Service Unavailable) using exponential backoff with jitter and Retry-After header support.
 *
 * @param {string} url The URL to fetch.
 * @param {object} [options={}] Fetch options.
 * @param {number} [maxRetries=2] Maximum number of retries for 429/503/transient errors.
 * @returns {Promise<Response>}
 */
async function fetchWithRetry(url, options = {}, maxRetries = 2) {
    const timeoutMs = options.timeoutMs || 8000;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        const fetchOptions = {
            ...options,
            headers: {
                ...DEFAULT_HEADERS,
                ...(options.headers || {})
            },
            signal: options.signal || controller.signal
        };

        try {
            const res = await fetch(url, fetchOptions);
            clearTimeout(timeoutId);

            if (res.status === 429 || res.status === 503) {
                if (attempt === maxRetries) {
                    console.warn(`[WARN] 429/503 persists after ${maxRetries} retries for URL: ${url}`);
                    return res;
                }

                // Check for Retry-After header
                const retryAfterHeader = res.headers.get("retry-after");
                let delayMs = 0;
                if (retryAfterHeader) {
                    const parsedSeconds = parseInt(retryAfterHeader, 10);
                    if (!isNaN(parsedSeconds) && parsedSeconds > 0) {
                        delayMs = Math.min(4000, parsedSeconds * 1000);
                    }
                }

                // Rate limit cooldown backoff: minimum 3.5s so Archidekt sliding window clears
                if (!delayMs || delayMs <= 0) {
                    const baseBackoff = 3500 * (attempt + 1);
                    const jitter = Math.floor(Math.random() * 500);
                    delayMs = Math.min(9000, baseBackoff + jitter);
                }

                console.warn(`[RATE LIMIT 429] Received 429 for ${url}. Backing off ${delayMs}ms (attempt ${attempt + 1}/${maxRetries})...`);
                await new Promise(resolve => setTimeout(resolve, delayMs));
                continue;
            }

            return res;
        } catch (err) {
            clearTimeout(timeoutId);
            const isTimeout = err.name === "AbortError" || err.name === "TimeoutError";
            if (attempt === maxRetries) {
                throw err;
            }

            const backoff = 600 * (attempt + 1) + Math.floor(Math.random() * 200);
            console.warn(`[HTTP ERROR] ${isTimeout ? "Timeout" : err.message} for ${url}. Retrying in ${backoff}ms (attempt ${attempt + 1}/${maxRetries})...`);
            await new Promise(resolve => setTimeout(resolve, backoff));
        }
    }
}

/**
 * Runs an array of async task functions with bounded concurrency and optional spacing delay.
 *
 * @template T
 * @param {Array<() => Promise<T>>} taskFns Array of factory functions returning promises.
 * @param {number} [concurrency=1] Maximum number of tasks running in parallel.
 * @param {number} [delayBetweenTasksMs=350] Delay in milliseconds before launching the next task batch.
 * @returns {Promise<Array<T>>}
 */
async function runWithConcurrency(taskFns, concurrency = 1, delayBetweenTasksMs = 350, onProgress = null) {
    const results = [];
    for (let i = 0; i < taskFns.length; i += concurrency) {
        const chunk = taskFns.slice(i, i + concurrency);
        const chunkResults = await Promise.all(chunk.map(fn => fn()));
        results.push(...chunkResults);
        if (typeof onProgress === "function") {
            try {
                onProgress(results.length, taskFns.length);
            } catch (e) {}
        }
        if (i + concurrency < taskFns.length && delayBetweenTasksMs > 0) {
            await new Promise(resolve => setTimeout(resolve, delayBetweenTasksMs));
        }
    }
    return results;
}

module.exports = {
    DEFAULT_HEADERS,
    ROOM_ID_RE,
    SAFE_ID_RE,
    SHORT_CODE_RE,
    SET_CODE_RE,
    COLLECTION_ID_RE,
    DISCORD_WEBHOOK_RE,
    API_KEY_RE,
    HttpError,
    getAllowedOrigins,
    isOriginAllowed,
    applyCors,
    isAnonymousToken,
    verifyBearerToken,
    checkRateLimit,
    resetRateLimits,
    enforceRateLimit,
    isSafeHttpsUrl,
    normalizeSafeHttpsUrl,
    escapeDiscordMarkdown,
    sanitizeText,
    fetchWithRetry,
    runWithConcurrency
};
