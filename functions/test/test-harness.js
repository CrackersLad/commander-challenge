if (!process.env.FIREBASE_CONFIG) {
    process.env.FIREBASE_CONFIG = JSON.stringify({
        projectId: "commander-challenge",
        databaseURL: "https://commander-challenge-default-rtdb.europe-west1.firebasedatabase.app"
    });
}

const EventEmitter = require("events");
const http = require("http");
const admin = require("firebase-admin");
const fftFactory = require("firebase-functions-test");

const INCREMENT_SENTINEL = Symbol("ServerValue.increment");

function isValidRtdbPath(pathStr) {
    if (typeof pathStr !== "string") return false;
    const segments = pathStr.split("/").filter(Boolean);
    for (const seg of segments) {
        if (/[.#$\[\]]/.test(seg)) return false;
    }
    return true;
}

function deepClone(val) {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val !== "object") return val;
    if (Array.isArray(val)) return val.map(deepClone);
    const out = {};
    for (const [k, v] of Object.entries(val)) {
        if (v !== undefined) out[k] = deepClone(v);
    }
    return out;
}

function createSnapshot(val, key = null) {
    return {
        key,
        exists() {
            return val !== null && val !== undefined;
        },
        val() {
            return deepClone(val);
        },
        forEach(cb) {
            if (val && typeof val === "object" && !Array.isArray(val)) {
                for (const [k, v] of Object.entries(val)) {
                    cb(createSnapshot(v, k));
                }
            }
        }
    };
}

class MockDatabase {
    constructor(initialData = {}) {
        this.root = deepClone(initialData);
        this.accessLog = [];
    }

    reset(initialData = {}) {
        this.root = deepClone(initialData);
        this.accessLog = [];
    }

    _getAt(pathStr) {
        const parts = pathStr.split("/").filter(Boolean);
        let cur = this.root;
        for (const p of parts) {
            if (cur === null || cur === undefined || typeof cur !== "object") return null;
            cur = cur[p];
        }
        return cur === undefined ? null : cur;
    }

    _setAt(pathStr, value) {
        if (value && typeof value === "object" && value[INCREMENT_SENTINEL] !== undefined) {
            const curVal = Number(this._getAt(pathStr) || 0);
            value = curVal + value[INCREMENT_SENTINEL];
        }
        const parts = pathStr.split("/").filter(Boolean);
        if (parts.length === 0) {
            this.root = value === null ? {} : deepClone(value);
            return;
        }
        if (value === null || value === undefined) {
            let cur = this.root;
            for (let i = 0; i < parts.length - 1; i++) {
                if (!cur || typeof cur !== "object") return;
                cur = cur[parts[i]];
            }
            if (cur && typeof cur === "object") {
                delete cur[parts[parts.length - 1]];
            }
            return;
        }
        let cur = this.root;
        for (let i = 0; i < parts.length - 1; i++) {
            if (!cur[parts[i]] || typeof cur[parts[i]] !== "object" || Array.isArray(cur[parts[i]])) {
                cur[parts[i]] = {};
            }
            cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = deepClone(value);
    }

    _applyUpdate(basePath, updatesObj) {
        for (const [relPath, val] of Object.entries(updatesObj || {})) {
            const fullPath = basePath ? `${basePath}/${relPath}` : relPath;
            if (!isValidRtdbPath(fullPath)) {
                throw new Error(`Invalid RTDB path in update: ${fullPath}`);
            }
            if (val && typeof val === "object" && val[INCREMENT_SENTINEL] !== undefined) {
                const curVal = Number(this._getAt(fullPath) || 0);
                this._setAt(fullPath, curVal + val[INCREMENT_SENTINEL]);
            } else {
                this._setAt(fullPath, val);
            }
        }
    }

    ref(pathStr = "") {
        const cleanPath = String(pathStr || "").replace(/^\/+|\/+$/g, "");
        if (!isValidRtdbPath(cleanPath)) {
            throw new Error(`Invalid RTDB path: ${cleanPath}`);
        }
        const self = this;
        const makeRef = (p) => ({
            key: p ? p.split("/").pop() : null,
            child(sub) {
                const next = p ? `${p}/${String(sub).replace(/^\/+|\/+$/g, "")}` : String(sub).replace(/^\/+|\/+$/g, "");
                if (!isValidRtdbPath(next)) {
                    throw new Error(`Invalid RTDB child path: ${next}`);
                }
                return makeRef(next);
            },
            async once() {
                self.accessLog.push({ op: "once", path: p });
                return createSnapshot(self._getAt(p), this.key);
            },
            async get() {
                self.accessLog.push({ op: "get", path: p });
                return createSnapshot(self._getAt(p), this.key);
            },
            async set(val) {
                self.accessLog.push({ op: "set", path: p });
                self._setAt(p, val);
            },
            async update(obj) {
                self.accessLog.push({ op: "update", path: p });
                self._applyUpdate(p, obj);
            },
            async remove() {
                self.accessLog.push({ op: "remove", path: p });
                self._setAt(p, null);
            },
            push(val) {
                const pushId = `-push_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
                const childRef = makeRef(p ? `${p}/${pushId}` : pushId);
                if (val !== undefined) {
                    self._setAt(p ? `${p}/${pushId}` : pushId, val);
                }
                return childRef;
            },
            async transaction(updateFn) {
                self.accessLog.push({ op: "transaction", path: p });
                const current = deepClone(self._getAt(p));
                const next = updateFn(current);
                if (next === undefined) {
                    return { committed: false, snapshot: createSnapshot(self._getAt(p), this.key) };
                }
                self._setAt(p, next);
                return { committed: true, snapshot: createSnapshot(self._getAt(p), this.key) };
            }
        });
        return makeRef(cleanPath);
    }
}

function createTestHarness() {
    const db = new MockDatabase();
    const tokens = new Map();
    const users = new Map();
    const sentMessages = [];
    const fetchCalls = [];
    let fetchHandler = null;
    let httpStubHandler = null;
    let geminiCalls = [];
    let geminiResponseText = JSON.stringify({
        overallAssessment: "Mock Gemini assessment.",
        deckArchetype: "Midrange",
        hasImprovements: false,
        noImprovementsReason: "Already optimal",
        suggestions: []
    });

    // Mock @google/genai before loading functions
    const genaiPath = require.resolve("@google/genai");
    require.cache[genaiPath] = {
        id: genaiPath,
        filename: genaiPath,
        loaded: true,
        exports: {
            GoogleGenAI: class MockGoogleGenAI {
                constructor({ apiKey }) {
                    this.apiKey = apiKey;
                    this.models = {
                        generateContent: async (args) => {
                            geminiCalls.push({ apiKey: this.apiKey, args });
                            return { text: geminiResponseText };
                        }
                    };
                }
            }
        }
    };

    // Ensure FIREBASE_CONFIG is set for firebase-functions-test offline DataSnapshot helpers
    if (!process.env.FIREBASE_CONFIG) {
        process.env.FIREBASE_CONFIG = JSON.stringify({
            projectId: "commander-challenge",
            databaseURL: "https://commander-challenge-default-rtdb.europe-west1.firebasedatabase.app"
        });
    }

    const mockApp = {
        name: "[DEFAULT]",
        options: {
            projectId: "commander-challenge",
            databaseURL: "https://commander-challenge-default-rtdb.europe-west1.firebasedatabase.app"
        }
    };

    // Patch firebase-admin via defineProperty (firebase-admin v12 uses prototype getters)
    Object.defineProperty(admin, "initializeApp", {
        configurable: true,
        writable: true,
        value: () => mockApp
    });
    Object.defineProperty(admin, "apps", {
        configurable: true,
        get() { return [mockApp]; }
    });

    const dbFn = () => db;
    dbFn.ServerValue = {
        increment(delta) {
            return { [INCREMENT_SENTINEL]: delta };
        }
    };
    Object.defineProperty(admin, "database", {
        configurable: true,
        writable: true,
        value: dbFn
    });

    const authMock = {
        async verifyIdToken(token, checkRevoked = false) {
            const entry = tokens.get(token);
            if (!entry) {
                const err = new Error("Invalid ID token");
                err.code = "auth/argument-error";
                throw err;
            }
            if (checkRevoked && entry.revoked) {
                const err = new Error("Token revoked");
                err.code = "auth/id-token-revoked";
                throw err;
            }
            return deepClone(entry.claims);
        },
        async getUser(uid) {
            const rec = users.get(uid);
            if (!rec) {
                const err = new Error("User not found");
                err.code = "auth/user-not-found";
                throw err;
            }
            return deepClone(rec);
        },
        async getUsers(identifiers) {
            const found = [];
            for (const item of identifiers || []) {
                if (users.has(item.uid)) found.push(deepClone(users.get(item.uid)));
            }
            return { users: found, notFound: [] };
        }
    };
    Object.defineProperty(admin, "auth", {
        configurable: true,
        writable: true,
        value: () => authMock
    });

    const messagingMock = {
        async sendEachForMulticast(msg) {
            sentMessages.push(deepClone(msg));
            return {
                successCount: Array.isArray(msg.tokens) ? msg.tokens.length : 0,
                failureCount: 0,
                responses: (msg.tokens || []).map(() => ({ success: true }))
            };
        }
    };
    Object.defineProperty(admin, "messaging", {
        configurable: true,
        writable: true,
        value: () => messagingMock
    });

    globalThis.fetch = async (url, options = {}) => {
        fetchCalls.push({ url: String(url), options });
        if (typeof fetchHandler === "function") {
            return fetchHandler(String(url), options);
        }
        return {
            ok: true,
            status: 200,
            headers: new Map(),
            async json() { return {}; },
            async text() { return ""; }
        };
    };

    const origHttpRequest = http.request;
    http.request = (opts, cb) => {
        if (typeof httpStubHandler === "function") {
            return httpStubHandler(opts, cb);
        }
        return origHttpRequest(opts, cb);
    };

    const fft = fftFactory();

    function invokeHttp(handler, { method = "GET", path = "/", query = {}, headers = {}, body = undefined } = {}) {
        return new Promise((resolve, reject) => {
            const normalizedHeaders = {};
            for (const [k, v] of Object.entries(headers || {})) {
                normalizedHeaders[k.toLowerCase()] = v;
            }

            const req = new EventEmitter();
            req.method = method.toUpperCase();
            req.path = path;
            req.url = path;
            req.originalUrl = path;
            req.query = { ...query };
            req.headers = normalizedHeaders;
            req.body = body;
            req.ip = "127.0.0.1";
            req.socket = { remoteAddress: "127.0.0.1" };
            req.get = (name) => normalizedHeaders[String(name).toLowerCase()];

            const res = new EventEmitter();
            res.statusCode = 200;
            res._headers = {};
            res.chunks = [];
            res.body = undefined;
            res.redirectLocation = null;
            res.finished = false;

            res.status = (code) => {
                res.statusCode = code;
                return res;
            };
            res.set = (k, v) => {
                res._headers[String(k).toLowerCase()] = String(v);
                return res;
            };
            res.setHeader = (k, v) => {
                res._headers[String(k).toLowerCase()] = String(v);
            };
            res.getHeader = (k) => res._headers[String(k).toLowerCase()];
            res.removeHeader = (k) => {
                delete res._headers[String(k).toLowerCase()];
            };
            res.json = (obj) => {
                res._headers["content-type"] = "application/json";
                res.body = obj;
                res.end(JSON.stringify(obj));
                return res;
            };
            res.send = (val) => {
                res.body = val;
                res.end(val);
                return res;
            };
            res.redirect = (code, target) => {
                if (typeof code === "string") {
                    res.statusCode = 302;
                    res.redirectLocation = code;
                } else {
                    res.statusCode = code;
                    res.redirectLocation = target;
                }
                res._headers["location"] = res.redirectLocation;
                res.end("");
                return res;
            };
            res.write = (chunk) => {
                res.chunks.push(String(chunk));
                return true;
            };
            res.flushHeaders = () => {};
            res.flush = () => {};
            res.end = (chunk) => {
                if (chunk !== undefined && res.body === undefined) {
                    res.body = chunk;
                }
                if (!res.finished) {
                    res.finished = true;
                    res.emit("finish");
                }
                return res;
            };

            res.once("finish", () => {
                resolve({
                    status: res.statusCode,
                    headers: res._headers,
                    body: res.body,
                    chunks: res.chunks,
                    text: res.chunks.join(""),
                    redirectLocation: res.redirectLocation
                });
            });

            Promise.resolve(handler(req, res)).catch(reject);
        });
    }

    function resetAll(initialData = {}) {
        db.reset(initialData);
        tokens.clear();
        users.clear();
        sentMessages.length = 0;
        fetchCalls.length = 0;
        geminiCalls.length = 0;
        fetchHandler = null;
        httpStubHandler = null;
    }

    return {
        db,
        tokens,
        users,
        sentMessages,
        fetchCalls,
        geminiCalls,
        fft,
        invokeHttp,
        resetAll,
        setFetchHandler(fn) { fetchHandler = fn; },
        setHttpStubHandler(fn) { httpStubHandler = fn; },
        setGeminiResponseText(txt) { geminiResponseText = txt; }
    };
}

module.exports = { createTestHarness };
