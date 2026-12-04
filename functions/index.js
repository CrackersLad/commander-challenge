const http = require("http");
const https = require("https");
const crypto = require("crypto");
const { URL } = require("url");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onValueUpdated, onValueCreated, onValueDeleted, onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const {
    DEFAULT_HEADERS,
    ROOM_ID_RE,
    SAFE_ID_RE,
    SET_CODE_RE,
    DISCORD_WEBHOOK_RE,
    HttpError,
    getAllowedOrigins,
    applyCors,
    verifyBearerToken,
    checkRateLimit,
    enforceRateLimit,
    isSafeHttpsUrl,
    normalizeSafeHttpsUrl,
    escapeDiscordMarkdown,
    sanitizeText,
    fetchWithRetry
} = require("./http.js");
if (!admin.apps.length) {
    admin.initializeApp();
}

const MAX_SET_PAGES = 25;
const activeSimulations = new Map();
const ALLOWED_DISCORD_DECK_HOSTS = ["archidekt.com", "www.archidekt.com", "moxfield.com", "www.moxfield.com"];
const RESERVED_PROTO_KEYS = new Set([
    "__proto__",
    "constructor",
    "prototype",
    "toString",
    "valueOf",
    "hasOwnProperty",
    "isPrototypeOf",
    "propertyIsEnumerable",
    "toLocaleString",
    "__defineGetter__",
    "__defineSetter__",
    "__lookupGetter__",
    "__lookupSetter__"
]);

function isPlainObject(val) {
    return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function assertValidRoomId(roomId) {
    if (typeof roomId !== "string" || !ROOM_ID_RE.test(roomId)) {
        throw new HttpsError("invalid-argument", "Invalid room ID format.");
    }
}

function assertValidSafeId(id, label = "ID") {
    if (typeof id !== "string" || !SAFE_ID_RE.test(id) || RESERVED_PROTO_KEYS.has(id)) {
        throw new HttpsError("invalid-argument", `Invalid ${label} format.`);
    }
}

function parseStrictNumber(val) {
    if (typeof val === "number") {
        return Number.isFinite(val) ? val : null;
    }
    if (typeof val === "string") {
        const trimmed = val.trim();
        if (!trimmed) return null;
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

function clampInt(val, min, max, fallback) {
    if (val === undefined || val === null || val === "") return fallback;
    const parsed = Number(val);
    if (!Number.isFinite(parsed)) return fallback;
    const intVal = Math.trunc(parsed);
    if (intVal < min) return min;
    if (intVal > max) return max;
    return intVal;
}

function clampFloat(val, min, max, fallback) {
    if (val === undefined || val === null || val === "") return fallback;
    const parsed = Number(val);
    if (!Number.isFinite(parsed)) return fallback;
    if (parsed < min) return min;
    if (parsed > max) return max;
    return parsed;
}

function sanitizeDraftSettings(rawSettings, existingCreatedAt = null, { allowIndependent = false, initialStatus = "rolling" } = {}) {
    if (!isPlainObject(rawSettings)) {
        throw new HttpsError("invalid-argument", "Invalid settings object.");
    }

    const allowedModes = ["commander_draft", "set_draft", "prerelease_sealed"];
    const draftMode = rawSettings.draftMode !== undefined ? String(rawSettings.draftMode) : "commander_draft";
    if (!allowedModes.includes(draftMode)) {
        throw new HttpsError("invalid-argument", "Invalid draftMode.");
    }

    const allowedFormats = allowIndependent
        ? ["independent", "async_draft", "snake_draft", "burn_draft", "prerelease_sealed"]
        : ["async_draft", "snake_draft", "burn_draft", "prerelease_sealed"];
    const defaultFormat = draftMode === "prerelease_sealed" ? "prerelease_sealed" : (allowIndependent ? "independent" : "async_draft");
    const draftFormat = rawSettings.draftFormat !== undefined ? String(rawSettings.draftFormat) : defaultFormat;
    if (!allowedFormats.includes(draftFormat)) {
        throw new HttpsError("invalid-argument", "Unsupported draftFormat.");
    }

    const currency = rawSettings.currency === "usd" ? "usd" : "eur";
    const allowedSelectionModes = ["both", "random", "manual"];
    const selectionMode = allowedSelectionModes.includes(rawSettings.selectionMode) ? rawSettings.selectionMode : "both";

    let draftSet = "";
    if (rawSettings.draftSet !== undefined && rawSettings.draftSet !== null && rawSettings.draftSet !== "") {
        if (typeof rawSettings.draftSet !== "string" || rawSettings.draftSet.trim().length > 60 || !/^[A-Za-z0-9\s:'-]{1,60}$/.test(rawSettings.draftSet.trim())) {
            throw new HttpsError("invalid-argument", "Invalid draftSet format.");
        }
        draftSet = rawSettings.draftSet.trim();
    }

    let draftSetName = "";
    if (rawSettings.draftSetName !== undefined && rawSettings.draftSetName !== null) {
        if (typeof rawSettings.draftSetName !== "string") {
            throw new HttpsError("invalid-argument", "Invalid draftSetName.");
        }
        draftSetName = rawSettings.draftSetName.replace(/[\x00-\x1F\x7F]/g, "").trim().slice(0, 80);
    }

    const customBannedCards = typeof rawSettings.customBannedCards === "string"
        ? rawSettings.customBannedCards.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").slice(0, 2000)
        : "";
    const customAllowedCards = typeof rawSettings.customAllowedCards === "string"
        ? rawSettings.customAllowedCards.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").slice(0, 2000)
        : "";

    let numOptions = clampInt(rawSettings.numOptions, 1, 10, 3);
    if (draftFormat === "burn_draft" && numOptions < 2) numOptions = 2;

    return {
        draftMode,
        draftFormat,
        draftSet,
        draftSetName,
        currency,
        budget: clampFloat(rawSettings.budget, 0, 10000, 0),
        deckBudget: clampFloat(rawSettings.deckBudget, 0, 100000, 50),
        includeCmdr: rawSettings.includeCmdr !== undefined ? Boolean(rawSettings.includeCmdr) : true,
        minRank: clampInt(rawSettings.minRank, 0, 100000, 0),
        maxRank: clampInt(rawSettings.maxRank, 0, 100000, 0),
        noPartner: Boolean(rawSettings.noPartner),
        numOptions,
        packsPerPlayer: clampInt(rawSettings.packsPerPlayer, 1, 6, 3),
        packSize: clampInt(rawSettings.packSize, 1, 20, 15),
        snakePoolSize: clampInt(rawSettings.snakePoolSize, 2, 30, 15),
        maxRerolls: clampInt(rawSettings.maxRerolls, 0, 20, 1),
        selectionMode,
        blindDraft: Boolean(rawSettings.blindDraft),
        maxBracket: clampInt(rawSettings.maxBracket, 0, 5, 5),
        customBannedCards,
        customAllowedCards,
        createdAt: existingCreatedAt || Date.now(),
        status: initialStatus,
        revealed: false
    };
}

function extractAll(obj, results = []) {
    if (!obj) return results;
    if (obj.cardviews && Array.isArray(obj.cardviews)) results.push(...obj.cardviews);
    if (Array.isArray(obj)) {
        for (let item of obj) extractAll(item, results);
    } else if (typeof obj === 'object') {
        for (let key in obj) {
            if (key !== 'container') extractAll(obj[key], results);
        }
        if (obj.container) extractAll(obj.container, results);
    }
    return results;
}

async function performArchiveSync() {
    try {
        let edhrecDataMap = new Map();

        for (let i = 0; i <= 30; i++) {
            let url = i === 0
                ? "https://json.edhrec.com/pages/commanders/year.json"
                : `https://json.edhrec.com/pages/commanders/year-past2years-${i}.json`;

            let res = await fetch(url);
            if (!res.ok) res = await fetch(`https://json.edhrec.com/pages/commanders/year-${i}.json`);
            if (!res.ok) break;

            const data = await res.json();
            const rawCards = extractAll(data);

            rawCards.forEach(c => {
                if (c.name && c.num_decks) {
                    const deckCount = parseInt(c.num_decks);
                    if (!edhrecDataMap.has(c.name) || edhrecDataMap.get(c.name) < deckCount) {
                        edhrecDataMap.set(c.name, deckCount);
                    }
                }
            });
            await new Promise(r => setTimeout(r, 50));
        }

        const sortedEdhrec = Array.from(edhrecDataMap.entries()).sort((a, b) => b[1] - a[1]);
        let finalRanks = {};
        sortedEdhrec.forEach(([fullName, count], index) => {
            const rank = index + 1;
            finalRanks[fullName] = rank;
            if (fullName.includes(" // ")) {
                fullName.split(" // ").forEach(part => {
                    const p = part.trim();
                    if (!finalRanks[p]) finalRanks[p] = rank;
                });
            }
        });

        let scryCards = [];
        let sUrl = "https://api.scryfall.com/cards/search?q=is:commander+-is:digital";
        let retries = 0;

        while (sUrl) {
            const res = await fetch(sUrl);
            if (!res.ok) {
                if (retries < 3) {
                    retries++;
                    console.warn(`Scryfall fetch failed (${res.status}). Retrying in ${retries * 2}s...`);
                    await new Promise(r => setTimeout(r, 2000 * retries));
                    continue;
                }
                throw new Error(`Scryfall API failed after 3 retries: ${res.statusText}`);
            }
            retries = 0;
            const data = await res.json();
            if (data.data) scryCards.push(...data.data);
            sUrl = data.has_more ? data.next_page : null;
            await new Promise(r => setTimeout(r, 100)); // Respect Scryfall's 100ms rate limit
        }

        let finalArray = scryCards.map(c => {
            let img1 = c.image_uris?.normal || (c.card_faces && c.card_faces[0].image_uris?.normal) || "";
            let img2 = (c.card_faces && c.card_faces[1] && c.card_faces[1].image_uris?.normal) || null;
            if (!img1) return null;

            const nameMatch = c.name.includes(" // ") ? c.name.split(" // ")[0] : c.name;
            const rank = finalRanks[c.name] || finalRanks[nameMatch] || 99999;

            return {
                name: c.name,
                image1: img1,
                image2: img2,
                prices: { usd: parseFloat(c.prices?.usd || 9999), eur: parseFloat(c.prices?.eur || 9999) },
                rank_edhrec: rank,
                color_identity: c.color_identity || [],
                isPartner: !!(c.keywords?.includes("Partner") || (c.type_line && c.type_line.includes("Background"))),
                scryfall_uri: c.scryfall_uri || "https://scryfall.com"
            };
        }).filter(x => x !== null);

        finalArray.sort((a, b) => a.rank_edhrec - b.rank_edhrec);
        await admin.database().ref('global_archives').set({ lastUpdated: Date.now(), cards: finalArray });
        console.log("--- SUCCESS: ARCHIVE SYNC COMPLETE ---");
    } catch (err) { console.error("FATAL ERROR:", err.message); throw err; }
}

async function verifyIsAdmin(auth) {
    if (!auth || !auth.uid) {
        throw new HttpsError("unauthenticated", "The function must be called while authenticated.");
    }
    const provider = auth.token?.firebase?.sign_in_provider;
    if (!provider || provider === "anonymous") {
        throw new HttpsError("permission-denied", "Anonymous accounts cannot access admin functions.");
    }
    if (provider === "password" && auth.token?.email_verified !== true) {
        throw new HttpsError("permission-denied", "Verified email required for admin access.");
    }

    let userRecord;
    try {
        userRecord = await admin.auth().getUser(auth.uid);
    } catch (err) {
        throw new HttpsError("unauthenticated", "Unable to verify user session.");
    }
    if (!userRecord || userRecord.disabled) {
        throw new HttpsError("permission-denied", "Account is disabled.");
    }
    if (userRecord.tokensValidAfterTime) {
        const validAfterSec = Math.floor(new Date(userRecord.tokensValidAfterTime).getTime() / 1000);
        if ((auth.token?.auth_time || 0) < validAfterSec) {
            throw new HttpsError("unauthenticated", "Session has been revoked. Please sign in again.");
        }
    }

    const adminRef = admin.database().ref(`admins/${auth.uid}`);
    const adminSnap = await adminRef.once("value");
    if (!adminSnap.exists() || adminSnap.val() !== true) {
        console.log(`Admin verification failed for UID: ${auth.uid}`);
        throw new HttpsError("permission-denied", "You do not have sufficient permissions to perform this action.");
    }
}

exports.buildWeeklyArchives = onSchedule({
    schedule: "every sunday 00:00",
    timeoutSeconds: 540,
    memory: "1GiB",
    cpu: 1
}, async (event) => {
    await performArchiveSync();
});

exports.cleanupInactiveRooms = onSchedule({
    schedule: "every 6 hours",
    timeoutSeconds: 300,
    memory: "512MiB",
    cpu: 1
}, async (event) => {
    const db = admin.database();
    const now = Date.now();
    const maxGhostRoomAgeMs = 6 * 60 * 60 * 1000; // 6 hours for ghost/empty rooms with ZERO players

    try {
        const roomsSnap = await db.ref('rooms').once('value');
        if (roomsSnap.exists()) {
            const updates = {};
            roomsSnap.forEach(child => {
                const room = child.val();
                const code = child.key;
                if (!room || typeof code !== "string" || !ROOM_ID_RE.test(code)) return;

                const playerCount = room.players ? Object.keys(room.players).length : 0;
                // STRICT SAFETY: Do NOT prune any room that has players!
                if (playerCount > 0) return;

                let createdAt = room.settings?.createdAt || room.createdAt || null;
                // Only prune if completely empty (0 players) and older than 6 hours
                if (playerCount === 0 && (!createdAt || (now - createdAt > maxGhostRoomAgeMs))) {
                    updates[`rooms/${code}`] = null;
                    updates[`webhooks/${code}`] = null;
                    updates[`room_secret_picks/${code}`] = null;
                }
            });

            if (Object.keys(updates).length > 0) {
                console.log(`[cleanupInactiveRooms] Pruning ${Object.keys(updates).length} empty room nodes (0 players).`);
                await db.ref().update(updates);
            }
        }

        const draftsSnap = await db.ref('booster_drafts').once('value');
        if (draftsSnap.exists()) {
            const draftUpdates = {};
            draftsSnap.forEach(child => {
                const draft = child.val();
                const draftId = child.key;
                if (!draft) return;

                const draftPlayerCount = draft.players ? Object.keys(draft.players).length : 0;
                // STRICT SAFETY: Do NOT prune any draft that has players!
                if (draftPlayerCount > 0) return;

                const createdAt = draft.createdAt || null;
                if (draftPlayerCount === 0 && (!createdAt || (now - createdAt > maxGhostRoomAgeMs))) {
                    draftUpdates[`booster_drafts/${draftId}`] = null;
                }
            });
            if (Object.keys(draftUpdates).length > 0) {
                console.log(`[cleanupInactiveRooms] Pruning ${Object.keys(draftUpdates).length} empty draft nodes (0 players).`);
                await db.ref().update(draftUpdates);
            }
        }
    } catch (err) {
        console.error("[cleanupInactiveRooms] Error during room cleanup:", err);
    }
});

// Feedback & Bug Reports endpoint -> saves in DB and optionally dispatches to configured FEEDBACK_WEBHOOK_URL
exports.submitFeedback = onRequest({ cors: false, timeoutSeconds: 60 }, async (req, res) => {
    if (!applyCors(req, res, ["POST", "OPTIONS"])) return;

    try {
        let decoded = null;
        try {
            decoded = await verifyBearerToken(req, admin, { allowAnonymous: true, optional: true, checkRevoked: true });
        } catch (authErr) {
            if (authErr instanceof HttpError) {
                return res.status(authErr.statusCode).json({ error: authErr.publicMessage });
            }
            return res.status(401).json({ error: "Invalid authentication token." });
        }

        const rawIp = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || req.ip || "unknown").split(",")[0].trim();
        const ipHash = crypto.createHash("sha256").update(rawIp).digest("hex").slice(0, 16);
        const rateKey = decoded?.uid ? `uid_${decoded.uid}` : `ip_${ipHash}`;
        const rateCheck = checkRateLimit(`fb:${rateKey}`, 5, 15 * 60 * 1000);
        if (!rateCheck.allowed) {
            return res.status(429).json({ error: "Too many feedback submissions. Please try again later." });
        }

        const body = req.body;
        if (!isPlainObject(body)) {
            return res.status(400).json({ error: "Invalid request body." });
        }

        const { name, email, category, message, appVersion, pageUrl } = body;

        const cleanMessage = sanitizeText(message, { maxLen: 4000, stripNewlines: false, fieldName: "message", required: true });
        const cleanName = name !== undefined && name !== null && name !== ""
            ? sanitizeText(name, { maxLen: 100, fieldName: "name" })
            : "Anonymous";
        const cleanEmail = email !== undefined && email !== null && email !== ""
            ? sanitizeText(email, { maxLen: 150, fieldName: "email" })
            : "";
        const cleanCategory = category !== undefined && category !== null && category !== ""
            ? sanitizeText(category, { maxLen: 50, fieldName: "category" })
            : "General Feedback";
        const cleanAppVersion = appVersion !== undefined && appVersion !== null && appVersion !== ""
            ? sanitizeText(appVersion, { maxLen: 20, fieldName: "appVersion" })
            : "12.2";
        const cleanPageUrl = pageUrl !== undefined && pageUrl !== null && pageUrl !== ""
            ? sanitizeText(pageUrl, { maxLen: 250, fieldName: "pageUrl" })
            : "";

        const feedbackId = `fb_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const timestamp = Date.now();
        const cleanPayload = {
            id: feedbackId,
            name: cleanName,
            email: cleanEmail,
            category: cleanCategory,
            message: cleanMessage,
            appVersion: cleanAppVersion,
            pageUrl: cleanPageUrl,
            timestamp,
            uid: decoded?.uid || null,
            ipHash
        };

        await admin.database().ref(`feedback/${feedbackId}`).set(cleanPayload);

        const webhookUrl = process.env.FEEDBACK_WEBHOOK_URL;
        if (webhookUrl && isSafeHttpsUrl(webhookUrl)) {
            try {
                await fetchWithRetry(webhookUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", "Accept": "application/json" },
                    body: JSON.stringify({
                        id: feedbackId,
                        category: cleanPayload.category,
                        name: cleanPayload.name,
                        message: cleanPayload.message,
                        appVersion: cleanPayload.appVersion,
                        timestamp: new Date(timestamp).toUTCString()
                    }),
                    timeoutMs: 5000
                }, 1);
            } catch (dispatchErr) {
                console.warn("[submitFeedback] Optional webhook dispatch warning (data saved in DB):", dispatchErr.message);
            }
        }

        return res.status(200).json({ success: true, id: feedbackId });
    } catch (err) {
        if (err instanceof HttpError) {
            return res.status(err.statusCode).json({ error: err.publicMessage });
        }
        console.error("[submitFeedback] Error recording feedback:", err);
        return res.status(500).json({ error: "Failed to record feedback." });
    }
});

exports.manualArchiveSync = onCall({ cors: getAllowedOrigins(), timeoutSeconds: 540, memory: "1GiB", cpu: 1 }, async (request) => {
    await verifyIsAdmin(request.auth);
    await performArchiveSync();
    return { success: true };
});

exports.checkAdminStatus = onCall({ cors: getAllowedOrigins() }, async (request) => {
    if (!request.auth || !request.auth.uid) {
        throw new HttpsError("unauthenticated", "The function must be called while authenticated.");
    }
    const provider = request.auth.token?.firebase?.sign_in_provider;
    if (!provider || provider === "anonymous") {
        return { isAdmin: false };
    }
    if (provider === "password" && request.auth.token?.email_verified !== true) {
        return { isAdmin: false };
    }

    let userRecord;
    try {
        userRecord = await admin.auth().getUser(request.auth.uid);
    } catch (e) {
        throw new HttpsError("unauthenticated", "Unable to verify user session.");
    }
    if (!userRecord || userRecord.disabled) {
        return { isAdmin: false };
    }
    if (userRecord.tokensValidAfterTime) {
        const validAfterSec = Math.floor(new Date(userRecord.tokensValidAfterTime).getTime() / 1000);
        if ((request.auth.token?.auth_time || 0) < validAfterSec) {
            throw new HttpsError("unauthenticated", "Session has been revoked. Please sign in again.");
        }
    }

    const adminSnap = await admin.database().ref(`admins/${request.auth.uid}`).once("value");
    return { isAdmin: adminSnap.exists() && adminSnap.val() === true };
});

exports.getAdminData = onCall({ cors: getAllowedOrigins() }, async (request) => {
    await verifyIsAdmin(request.auth);

    const db = admin.database();
    const [roomsSnap, statsSnap, usersSnap] = await Promise.all([
        db.ref("rooms").once("value"),
        db.ref("stats").once("value"),
        db.ref("users").once("value")
    ]);

    const rawUsers = usersSnap.val() || {};
    const providerByUid = {};

    try {
        const uids = Object.keys(rawUsers);
        for (let i = 0; i < uids.length; i += 100) {
            const batchUids = uids.slice(i, i + 100).map(uid => ({ uid }));
            const userRecords = await admin.auth().getUsers(batchUids);

            userRecords.users.forEach(record => {
                let provider = "Unknown";
                if (record.providerData && record.providerData.length > 0) {
                    const pid = record.providerData[0].providerId;
                    if (pid === "google.com") provider = "Google";
                    else if (pid === "oidc.discord") provider = "Discord";
                    else provider = pid;
                }
                providerByUid[record.uid] = provider;
            });
        }
    } catch (e) {
        console.error("Failed to fetch auth providers for users:", e);
    }

    const redactedUsers = {};
    for (const [uid, uData] of Object.entries(rawUsers)) {
        if (!uData || typeof uData !== "object") continue;
        const fcmMap = (uData.fcmTokens && typeof uData.fcmTokens === "object") ? uData.fcmTokens : {};
        const pushPlatforms = Array.from(new Set(
            Object.values(fcmMap).map(v => (typeof v === "string" && v.trim()) ? v.trim() : "Legacy")
        ));
        const redactedFcmTokens = {};
        Object.values(fcmMap).forEach((v, idx) => {
            redactedFcmTokens[`redacted_${idx}`] = (typeof v === "string" && v.trim()) ? v.trim() : "Legacy";
        });

        redactedUsers[uid] = {
            profile: {
                nickname: uData.profile?.nickname || null,
                provider: uData.profile?.provider || providerByUid[uid] || "Unknown"
            },
            stats: {
                wins: Number(uData.stats?.wins || 0)
            },
            pushPlatforms,
            hasPushTokens: Object.keys(fcmMap).length > 0,
            fcmTokens: redactedFcmTokens
        };
    }

    const rawRooms = roomsSnap.val() || {};
    const redactedRooms = {};
    for (const [code, room] of Object.entries(rawRooms)) {
        if (!room || typeof room !== "object") continue;
        const redactedPlayers = {};
        if (room.players && typeof room.players === "object") {
            for (const [pId, pData] of Object.entries(room.players)) {
                if (!pData || typeof pData !== "object") continue;
                redactedPlayers[pId] = {
                    name: pData.name || "Unknown",
                    isHost: Boolean(pData.isHost)
                };
            }
        }
        redactedRooms[code] = {
            settings: room.settings ? {
                createdAt: room.settings.createdAt || null,
                status: room.settings.status || "waiting",
                draftFormat: room.settings.draftFormat || null,
                draftMode: room.settings.draftMode || null
            } : null,
            players: redactedPlayers
        };
    }

    return {
        rooms: redactedRooms,
        stats: statsSnap.val() || {},
        users: redactedUsers
    };
});

exports.adminDeleteRoom = onCall({ cors: getAllowedOrigins() }, async (request) => {
    await verifyIsAdmin(request.auth);

    const roomId = request.data?.roomId;
    assertValidRoomId(roomId);

    const db = admin.database();
    await db.ref(`rooms/${roomId}`).remove();
    await db.ref(`webhooks/${roomId}`).remove();
    await db.ref(`room_secret_picks/${roomId}`).remove();

    return { success: true };
});

exports.adminPruneRooms = onCall({ cors: getAllowedOrigins() }, async (request) => {
    await verifyIsAdmin(request.auth);

    const db = admin.database();
    const snap = await db.ref("rooms").once("value");
    const rooms = snap.val() || {};
    let deletedCount = 0;
    const now = Date.now();
    const thirtyDays = 30 * 24 * 60 * 60 * 1000;
    const updates = {};

    for (const [code, data] of Object.entries(rooms)) {
        if (!ROOM_ID_RE.test(code)) continue;
        const pCount = data.players ? Object.keys(data.players).length : 0;
        let cTime = now;
        if (data.settings && data.settings.createdAt) cTime = data.settings.createdAt;
        else if (data.players) {
            const hostEntry = Object.entries(data.players).find(([k, v]) => v.isHost);
            if (hostEntry) {
                const parsedTime = parseInt(hostEntry[0], 10);
                if (!isNaN(parsedTime) && parsedTime > 1600000000000) cTime = parsedTime;
            }
        }
        if (pCount === 0 || (now - cTime > thirtyDays) || !data.settings) {
            updates[`rooms/${code}`] = null;
            updates[`webhooks/${code}`] = null;
            updates[`room_secret_picks/${code}`] = null;
            deletedCount++;
        }
    }
    if (deletedCount > 0) {
        await db.ref().update(updates);
    }
    return { deletedCount };
});

exports.adminViewRoom = onCall({ cors: getAllowedOrigins() }, async (request) => {
    await verifyIsAdmin(request.auth);

    const roomId = request.data?.roomId;
    assertValidRoomId(roomId);

    const snap = await admin.database().ref(`rooms/${roomId}`).once("value");
    return { room: snap.val() };
});

let cachedScryfallSets = null;
let cachedSetsTime = 0;

async function resolveScryfallSetCode(input) {
    if (!cachedScryfallSets || (Date.now() - cachedSetsTime > 3600000)) {
        try {
            const res = await fetch('https://api.scryfall.com/sets', {
                headers: { 'User-Agent': 'CommanderChallenge/1.0', 'Accept': 'application/json' }
            });
            if (res.ok) {
                const json = await res.json();
                cachedScryfallSets = json.data || [];
                cachedSetsTime = Date.now();
            }
        } catch (e) {
            console.warn("Could not fetch Scryfall sets list:", e.message);
        }
    }

    if (!input) {
        if (cachedScryfallSets && cachedScryfallSets.length > 0) {
            const today = new Date();
            const released = cachedScryfallSets.filter(s =>
                ['core', 'expansion', 'masters', 'draft_innovation', 'commander'].includes(s.set_type) &&
                new Date(s.released_at) <= today &&
                s.card_count > 40
            ).sort((a, b) => new Date(b.released_at) - new Date(a.released_at));
            if (released[0]) return released[0].code;
        }
        return 'dsk';
    }

    const raw = String(input).trim().toLowerCase();
    if (SET_CODE_RE.test(raw)) {
        return raw;
    }

    if (cachedScryfallSets && cachedScryfallSets.length > 0) {
        const exact = cachedScryfallSets.find(s => s.code.toLowerCase() === raw || s.name.toLowerCase() === raw);
        if (exact && SET_CODE_RE.test(exact.code.toLowerCase())) return exact.code.toLowerCase();

        const partial = cachedScryfallSets.find(s => s.name.toLowerCase().includes(raw) || raw.includes(s.name.toLowerCase()));
        if (partial && SET_CODE_RE.test(partial.code.toLowerCase())) return partial.code.toLowerCase();
    }

    const commonMap = {
        'duskmourn': 'dsk',
        'bloomburrow': 'blb',
        'modern horizons 3': 'mh3',
        'outlaws of thunder junction': 'otj',
        'outlaws': 'otj',
        'the lost caverns of ixalan': 'lci',
        'ixalan': 'lci',
        'wilds of eldraine': 'woe',
        'eldraine': 'woe',
        'commander masters': 'cmm',
        'murders at karlov manor': 'mkm',
        'karlov': 'mkm',
        'phyrexia: all will be one': 'one',
        'phyrexia': 'one',
        'march of the machine': 'mom',
        'dominaria united': 'dmu',
        'innistrad: midnight hunt': 'mid',
        'innistrad: crimson vow': 'vow',
        'kamigawa: neon dynasty': 'neo'
    };

    for (const [nameKey, codeVal] of Object.entries(commonMap)) {
        if (raw.includes(nameKey) || nameKey.includes(raw)) {
            return codeVal;
        }
    }

    const fallback = raw.replace(/[^a-z0-9]/g, "").substring(0, 6);
    return SET_CODE_RE.test(fallback) ? fallback : "";
}

async function fetchBoosterCardsForSet(setCode) {
    const cleanSet = await resolveScryfallSetCode(setCode);
    if (!cleanSet || !SET_CODE_RE.test(cleanSet)) {
        throw new HttpsError("invalid-argument", "A valid MTG set code is required.");
    }
    const boosterCards = [];
    const fetchHeaders = { 'User-Agent': 'CommanderChallenge/1.0', 'Accept': 'application/json' };
    let sUrl = `https://api.scryfall.com/cards/search?q=set%3A${encodeURIComponent(cleanSet)}+is%3Abooster+-is:basic`;
    let res = await fetch(sUrl, { headers: fetchHeaders });
    if (!res.ok) {
        sUrl = `https://api.scryfall.com/cards/search?q=set%3A${encodeURIComponent(cleanSet)}+-is:basic`;
        res = await fetch(sUrl, { headers: fetchHeaders });
    }

    let pageCount = 0;
    while (sUrl && pageCount < MAX_SET_PAGES) {
        pageCount++;
        if (!res) res = await fetch(sUrl, { headers: fetchHeaders });
        if (!res.ok) break;
        const data = await res.json();
        if (data.data) boosterCards.push(...data.data);
        const nextPage = data.has_more ? data.next_page : null;
        sUrl = (typeof nextPage === "string" && nextPage.startsWith("https://api.scryfall.com/")) ? nextPage : null;
        res = null;
        if (sUrl) await new Promise(r => setTimeout(r, 100));
    }
    return boosterCards;
}

async function fetchSetCardsByRarity(setCode) {
    const cleanSet = await resolveScryfallSetCode(setCode);
    if (!cleanSet || !SET_CODE_RE.test(cleanSet)) {
        throw new HttpsError('invalid-argument', 'A valid MTG set code is required.');
    }

    const commons = [];
    const uncommons = [];
    const rares = [];
    const mythics = [];
    const allCards = [];
    const fetchHeaders = { 'User-Agent': 'CommanderChallenge/1.0', 'Accept': 'application/json' };

    let sUrl = `https://api.scryfall.com/cards/search?q=set%3A${encodeURIComponent(cleanSet)}+is%3Abooster+-is:basic`;
    let res = await fetch(sUrl, { headers: fetchHeaders });

    if (!res.ok) {
        sUrl = `https://api.scryfall.com/cards/search?q=set%3A${encodeURIComponent(cleanSet)}+-is:basic`;
        res = await fetch(sUrl, { headers: fetchHeaders });
    }

    if (!res.ok) {
        sUrl = `https://api.scryfall.com/cards/search?q=set%3A${encodeURIComponent(cleanSet)}`;
        res = await fetch(sUrl, { headers: fetchHeaders });
    }

    if (!res.ok) {
        throw new HttpsError('not-found', `Could not find cards for set "${cleanSet}". Please choose another set.`);
    }

    let pageCount = 0;
    while (sUrl && pageCount < MAX_SET_PAGES) {
        pageCount++;
        if (!res) res = await fetch(sUrl, { headers: fetchHeaders });
        if (!res.ok) break;

        const data = await res.json();
        if (data.data && Array.isArray(data.data)) {
            data.data.forEach(card => {
                const formattedCard = {
                    name: card.name,
                    image_uris: { normal: card.image_uris?.normal || (card.card_faces?.[0]?.image_uris?.normal) || "" },
                    card_faces: card.card_faces ? card.card_faces.map(face => ({ image_uris: { normal: face.image_uris?.normal || "" } })) : null,
                    prices: { usd: parseFloat(card.prices?.usd || 0), eur: parseFloat(card.prices?.eur || 0) },
                    color_identity: card.color_identity || [],
                    scryfall_uri: card.scryfall_uri || "https://scryfall.com",
                    cmc: card.cmc || 0,
                    type_line: card.type_line || "",
                    rarity: card.rarity || 'common'
                };
                allCards.push(formattedCard);
                if (card.rarity === 'common') commons.push(formattedCard);
                else if (card.rarity === 'uncommon') uncommons.push(formattedCard);
                else if (card.rarity === 'rare') rares.push(formattedCard);
                else if (card.rarity === 'mythic') mythics.push(formattedCard);
                else commons.push(formattedCard);
            });
        }
        const nextPage = data.has_more ? data.next_page : null;
        sUrl = (typeof nextPage === "string" && nextPage.startsWith("https://api.scryfall.com/")) ? nextPage : null;
        res = null;
        if (sUrl) await new Promise(r => setTimeout(r, 100));
    }

    const allRaresMythics = [...rares, ...mythics];
    if (allCards.length === 0) {
        throw new HttpsError('not-found', `No playable cards found for set code "${cleanSet}".`);
    }

    return {
        commons: commons.length > 0 ? commons : allCards,
        uncommons: uncommons.length > 0 ? uncommons : allCards,
        rares: rares.length > 0 ? rares : allCards,
        mythics: mythics.length > 0 ? mythics : (rares.length > 0 ? rares : allCards),
        allRaresMythics: allRaresMythics.length > 0 ? allRaresMythics : allCards,
        allCards
    };
}

let cachedArchives = null;
let archivesFetchTime = 0;

exports.hostStartInteractiveDraft = onCall({ cors: getAllowedOrigins() }, async (request) => {
    const { roomId, settings } = request.data || {};
    if (!roomId || !settings) {
        throw new HttpsError("invalid-argument", "Room ID and settings are required.");
    }

    const players = await verifyIsHost(roomId, request.auth);
    const db = admin.database();

    let playerIds = Object.keys(players);
    const N = playerIds.length;
    if (N === 0) {
        throw new HttpsError("failed-precondition", "Cannot start a draft with no players.");
    }

    const createdAtSnap = await db.ref(`rooms/${roomId}/settings/createdAt`).once("value");
    const existingCreatedAt = createdAtSnap.exists() ? createdAtSnap.val() : null;
    const cleanSettings = sanitizeDraftSettings(settings, existingCreatedAt, { allowIndependent: false, initialStatus: "rolling" });

    // Randomize the player order for the draft (Fisher-Yates shuffle)
    for (let i = playerIds.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [playerIds[i], playerIds[j]] = [playerIds[j], playerIds[i]];
    }

    const formatCard = (c) => ({
        name: c.name,
        image_uris: { normal: c.image_uris?.normal || c.card_faces?.[0]?.image_uris?.normal || "" },
        card_faces: c.card_faces ? c.card_faces.map(face => ({ image_uris: { normal: face.image_uris?.normal || "" } })) : null,
        prices: { usd: parseFloat(c.prices?.usd || 9999), eur: parseFloat(c.prices?.eur || 9999) },
        display_rank: c.display_rank !== undefined ? c.display_rank : (c.rank_edhrec || null),
        color_identity: c.color_identity || [],
        scryfall_uri: c.scryfall_uri || "https://scryfall.com",
        cmc: c.cmc || 0,
        type_line: c.type_line || ""
    });

    const numOptions = cleanSettings.numOptions;
    const currency = cleanSettings.currency;
    const budget = cleanSettings.budget;
    const noPartner = cleanSettings.noPartner;
    const maxRank = cleanSettings.maxRank;
    const minRank = cleanSettings.minRank;
    let pool = [];

    const clearBlindUpdates = {
        [`room_secret_picks/${roomId}`]: null
    };
    for (const pId of playerIds) {
        clearBlindUpdates[`rooms/${roomId}/players/${pId}/blindLocked`] = null;
        clearBlindUpdates[`rooms/${roomId}/players/${pId}/hasLockedCommander`] = null;
    }

    const activeDraftPayload = {
        format: cleanSettings.draftFormat,
        createdAt: Date.now(),
        isComplete: false,
        playerOrder: playerIds,
        draftMode: cleanSettings.draftMode,
        settingsOverride: {}
    };

    if (cleanSettings.draftFormat === "prerelease_sealed" || cleanSettings.draftMode === "prerelease_sealed") {
        if (!cleanSettings.draftSet) {
            throw new HttpsError("invalid-argument", "A set must be selected for Prerelease Sealed.");
        }
        const resolvedSet = await resolveScryfallSetCode(cleanSettings.draftSet);
        if (!resolvedSet || !SET_CODE_RE.test(resolvedSet)) {
            throw new HttpsError("invalid-argument", "Invalid draftSet code.");
        }
        cleanSettings.draftSet = resolvedSet;
        if (!cleanSettings.draftSetName) cleanSettings.draftSetName = resolvedSet.toUpperCase();

        const { commons, uncommons, rares, mythics, allRaresMythics } = await fetchSetCardsByRarity(resolvedSet);

        const playerPools = {};
        const playerUpdates = {};
        const pickRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];

        for (const playerId of playerIds) {
            const playerSealedPool = [];
            for (let pack = 0; pack < 6; pack++) {
                const packCards = [];
                const isMythic = mythics.length > 0 && Math.random() < 0.125;
                const rareCard = isMythic ? pickRandom(mythics) : pickRandom(rares.length > 0 ? rares : allRaresMythics);
                packCards.push(rareCard);

                const usedInPack = new Set([rareCard.name]);
                for (let u = 0; u < 3; u++) {
                    let uncom;
                    let attempts = 0;
                    do {
                        uncom = pickRandom(uncommons);
                        attempts++;
                    } while (usedInPack.has(uncom.name) && attempts < 30);
                    usedInPack.add(uncom.name);
                    packCards.push(uncom);
                }

                for (let c = 0; c < 10; c++) {
                    let com;
                    let attempts = 0;
                    do {
                        com = pickRandom(commons);
                        attempts++;
                    } while (usedInPack.has(com.name) && attempts < 50);
                    usedInPack.add(com.name);
                    packCards.push(com);
                }

                playerSealedPool.push(...packCards);
            }

            const promoCard = pickRandom(allRaresMythics);
            playerSealedPool.push({ ...promoCard, isPromo: true });

            playerPools[playerId] = playerSealedPool;
            playerUpdates[`rooms/${roomId}/players/${playerId}/sealedPool`] = playerSealedPool;
        }

        activeDraftPayload.playerPools = playerPools;
        activeDraftPayload.draftGoal = 1;
        activeDraftPayload.draftMode = "prerelease_sealed";
        activeDraftPayload.format = "independent";

        const sealedSettings = {
            ...cleanSettings,
            draftFormat: "prerelease_sealed",
            draftMode: "prerelease_sealed",
            numOptions: 1,
            maxRerolls: 0,
            selectionMode: "manual",
            budget: 0,
            deckBudget: 0,
            minRank: 0,
            maxRank: 0,
            noPartner: false,
            blindDraft: false,
            status: "rolling",
            revealed: false
        };
        activeDraftPayload.settingsOverride = sealedSettings;

        const updates = {
            ...clearBlindUpdates,
            [`rooms/${roomId}/settings`]: sealedSettings,
            [`rooms/${roomId}/activeDraft`]: activeDraftPayload,
            ...playerUpdates
        };

        await db.ref().update(updates);
        await db.ref("stats").update({ commandersRolled: admin.database.ServerValue.increment(N * 1) });

        return { success: true };

    } else if (cleanSettings.draftMode === "set_draft") {
        if (!cleanSettings.draftSet) {
            throw new HttpsError("invalid-argument", "A set must be selected for Set Draft.");
        }
        if (!["async_draft", "snake_draft", "burn_draft"].includes(cleanSettings.draftFormat)) {
            throw new HttpsError("invalid-argument", `Unsupported draftFormat '${cleanSettings.draftFormat}' for set_draft.`);
        }
        const resolvedSet = await resolveScryfallSetCode(cleanSettings.draftSet);
        if (!resolvedSet || !SET_CODE_RE.test(resolvedSet)) {
            throw new HttpsError("invalid-argument", "Invalid draftSet code.");
        }
        cleanSettings.draftSet = resolvedSet;

        pool = await fetchBoosterCardsForSet(resolvedSet);
        if (!pool || pool.length === 0) {
            throw new HttpsError("not-found", `No cards found for set ${resolvedSet}`);
        }

        const existingNames = new Set();
        const packs = [];
        const totalPacks = N * cleanSettings.packsPerPlayer;

        for (let i = 0; i < totalPacks; i++) {
            const packCards = [];
            for (let j = 0; j < cleanSettings.packSize; j++) {
                let card; let attempts = 0;
                do {
                    card = pool[Math.floor(Math.random() * pool.length)];
                    attempts++;
                } while (existingNames.has(card.name) && attempts < 100);
                packCards.push(formatCard(card));
                existingNames.add(card.name);
            }
            packs.push({ id: `pack_${i}`, cards: packCards });
        }

        if (cleanSettings.draftFormat === "async_draft") {
            const queues = {};
            const drafted = {};
            playerIds.forEach((id) => {
                queues[id] = [];
                drafted[id] = [];
            });
            for (let i = 0; i < totalPacks; i++) {
                const playerIndex = i % N;
                queues[playerIds[playerIndex]].push(packs[i]);
            }
            activeDraftPayload.queues = queues;
            activeDraftPayload.drafted = drafted;
            activeDraftPayload.draftGoal = cleanSettings.packsPerPlayer * cleanSettings.packSize;
        } else if (cleanSettings.draftFormat === "snake_draft") {
            const pickOrder = [];
            const rounds = numOptions;
            for (let round = 0; round < rounds; round++) {
                const roundOrder = [...playerIds];
                if (round % 2 !== 0) roundOrder.reverse();
                pickOrder.push(...roundOrder);
            }

            const drafted = Object.fromEntries(playerIds.map(id => [id, []]));

            activeDraftPayload.pool = packs.flat().map(p => p.cards).flat();
            activeDraftPayload.pickOrder = pickOrder;
            activeDraftPayload.turn = 0;
            activeDraftPayload.drafted = drafted;
            activeDraftPayload.draftGoal = rounds;
        } else if (cleanSettings.draftFormat === "burn_draft") {
            const queues = {};
            const drafted = {};
            playerIds.forEach((id, i) => {
                queues[id] = [packs[i]];
                drafted[id] = [];
            });
            activeDraftPayload.queues = queues;
            activeDraftPayload.drafted = drafted;
            activeDraftPayload.draftGoal = 1;
        }

        const updates = {
            ...clearBlindUpdates,
            [`rooms/${roomId}/settings`]: cleanSettings,
            [`rooms/${roomId}/activeDraft`]: activeDraftPayload
        };
        await db.ref().update(updates);
        await db.ref("stats").update({ commandersRolled: admin.database.ServerValue.increment(N * numOptions) });

        return { success: true };

    } else {
        if (!["async_draft", "snake_draft", "burn_draft"].includes(cleanSettings.draftFormat)) {
            throw new HttpsError("invalid-argument", `Unsupported draftFormat '${cleanSettings.draftFormat}' for commander_draft.`);
        }

        const now = Date.now();
        if (!cachedArchives || (now - archivesFetchTime > 12 * 60 * 60 * 1000)) {
            const archivesSnap = await db.ref("global_archives/cards").once("value");
            cachedArchives = archivesSnap.val() || [];
            archivesFetchTime = now;
        }
        const archives = cachedArchives;

        pool = archives.filter(card => {
            const price = currency === "eur" ? card.prices.eur : card.prices.usd;
            if (budget !== 0 && price >= budget) return false;
            if (noPartner && card.isPartner) return false;
            if (maxRank !== 0 && card.rank_edhrec < maxRank) return false;
            if (minRank !== 0 && card.rank_edhrec > minRank) return false;
            return true;
        }).map(formatCard);

        let requiredPool = N * numOptions;
        if (cleanSettings.draftFormat === "snake_draft") {
            requiredPool = Math.max(cleanSettings.snakePoolSize, N * numOptions);
        }

        if (pool.length < requiredPool) {
            throw new HttpsError("failed-precondition", `Not enough commanders in the Archives for this draft! Found ${pool.length}, need ${requiredPool}.`);
        }

        if (cleanSettings.draftFormat === "async_draft") {
            const existingNames = new Set();
            const packs = [];
            for (let i = 0; i < N; i++) {
                const packCards = [];
                for (let j = 0; j < numOptions; j++) {
                    let card; let attempts = 0;
                    do {
                        card = pool[Math.floor(Math.random() * pool.length)];
                        attempts++;
                    } while (existingNames.has(card.name) && attempts < 100);

                    packCards.push(formatCard(card));
                    existingNames.add(card.name);
                }
                packs.push({ id: `pack_${i}`, cards: packCards });
            }

            const queues = {};
            const drafted = {};
            playerIds.forEach((id, i) => {
                queues[id] = [packs[i]];
                drafted[id] = [];
            });

            activeDraftPayload.queues = queues;
            activeDraftPayload.drafted = drafted;
            activeDraftPayload.draftGoal = numOptions;
        } else if (cleanSettings.draftFormat === "snake_draft") {
            const existingNames = new Set();
            const poolCards = [];
            const poolSize = Math.min(30, Math.max(cleanSettings.snakePoolSize, N * numOptions));

            for (let i = 0; i < poolSize; i++) {
                let card; let attempts = 0;
                do {
                    card = pool[Math.floor(Math.random() * pool.length)];
                    attempts++;
                } while (existingNames.has(card.name) && attempts < 100);

                poolCards.push(formatCard(card));
                existingNames.add(card.name);
            }

            const pickOrder = [];
            const rounds = numOptions;
            for (let round = 0; round < rounds; round++) {
                const roundOrder = [...playerIds];
                if (round % 2 !== 0) roundOrder.reverse();
                pickOrder.push(...roundOrder);
            }

            const drafted = Object.fromEntries(playerIds.map(id => [id, []]));

            activeDraftPayload.pool = poolCards;
            activeDraftPayload.pickOrder = pickOrder;
            activeDraftPayload.turn = 0;
            activeDraftPayload.drafted = drafted;
            activeDraftPayload.draftGoal = rounds;
        } else if (cleanSettings.draftFormat === "burn_draft") {
            const existingNames = new Set();
            const packs = [];
            for (let i = 0; i < N; i++) {
                const packCards = [];
                for (let j = 0; j < numOptions; j++) {
                    let card; let attempts = 0;
                    do {
                        card = pool[Math.floor(Math.random() * pool.length)];
                        attempts++;
                    } while (existingNames.has(card.name) && attempts < 100);

                    packCards.push(formatCard(card));
                    existingNames.add(card.name);
                }
                packs.push({ id: `pack_${i}`, cards: packCards });
            }

            const queues = {};
            const drafted = {};
            playerIds.forEach((id, i) => {
                queues[id] = [packs[i]];
                drafted[id] = [];
            });

            activeDraftPayload.queues = queues;
            activeDraftPayload.drafted = drafted;
            activeDraftPayload.draftGoal = 1;
        }

        await db.ref().update({
            ...clearBlindUpdates,
            [`rooms/${roomId}/settings`]: cleanSettings,
            [`rooms/${roomId}/activeDraft`]: activeDraftPayload
        });
        await db.ref("stats").update({ commandersRolled: admin.database.ServerValue.increment(N * numOptions) });
    }

    return { success: true };
});

function resolveLegacyRoomHostUid(players) {
    if (!isPlainObject(players)) return null;
    const entries = Object.entries(players).filter(([, p]) => isPlainObject(p));
    if (entries.length === 0) return null;

    const hostEntry = entries.find(([k, p]) => {
        const candidateUid = typeof p.uid === "string" && p.uid ? p.uid : k;
        return p.isHost === true && SAFE_ID_RE.test(candidateUid) && !RESERVED_PROTO_KEYS.has(candidateUid);
    });
    if (hostEntry) {
        return (typeof hostEntry[1].uid === "string" && hostEntry[1].uid) ? hostEntry[1].uid : hostEntry[0];
    }

    const sorted = entries
        .map(([k, p]) => ({
            uid: (typeof p.uid === "string" && p.uid) ? p.uid : k,
            joinedAt: Number(p.joinedAt) || 0
        }))
        .filter((e) => SAFE_ID_RE.test(e.uid) && !RESERVED_PROTO_KEYS.has(e.uid))
        .sort((a, b) => a.joinedAt - b.joinedAt);
    return sorted[0]?.uid || null;
}

function buildLegacyRoomBackfillUpdates(code, room) {
    const updates = {};
    if (!ROOM_ID_RE.test(code) || !isPlainObject(room)) return { updates, resolvedHostUid: null };

    const players = isPlainObject(room.players) ? room.players : {};
    const existingHostUid = (typeof room.hostUid === "string" && SAFE_ID_RE.test(room.hostUid) && !RESERVED_PROTO_KEYS.has(room.hostUid))
        ? room.hostUid
        : null;
    const resolvedHostUid = existingHostUid || resolveLegacyRoomHostUid(players);
    const existingMembers = isPlainObject(room.memberUids) ? room.memberUids : {};

    if (!existingHostUid && resolvedHostUid) {
        updates[`rooms/${code}/hostUid`] = resolvedHostUid;
        if (existingMembers[resolvedHostUid] !== true) {
            updates[`rooms/${code}/memberUids/${resolvedHostUid}`] = true;
        }
        updates[`users/${resolvedHostUid}/joinedRooms/${code}`] = true;

        const hostPlayerEntry = Object.entries(players).find(([k, p]) => isPlainObject(p) && (p.uid === resolvedHostUid || k === resolvedHostUid));
        if (hostPlayerEntry && hostPlayerEntry[1].isHost !== true) {
            updates[`rooms/${code}/players/${hostPlayerEntry[0]}/isHost`] = true;
        }
    }

    for (const [pKey, p] of Object.entries(players)) {
        if (!isPlainObject(p)) continue;
        const pUid = (typeof p.uid === "string" && SAFE_ID_RE.test(p.uid) && !RESERVED_PROTO_KEYS.has(p.uid))
            ? p.uid
            : (SAFE_ID_RE.test(pKey) && !RESERVED_PROTO_KEYS.has(pKey) ? pKey : null);
        if (!pUid) continue;
        if (existingMembers[pUid] !== true) {
            updates[`rooms/${code}/memberUids/${pUid}`] = true;
        }
        if (!existingHostUid) {
            updates[`users/${pUid}/joinedRooms/${code}`] = true;
        }
    }

    return { updates, resolvedHostUid };
}

async function verifyIsHost(roomId, auth) {
    if (!auth || !auth.uid) throw new HttpsError("unauthenticated", "Not authenticated.");
    assertValidRoomId(roomId);
    const db = admin.database();
    const [hostUidSnap, playersSnap] = await Promise.all([
        db.ref(`rooms/${roomId}/hostUid`).once("value"),
        db.ref(`rooms/${roomId}/players`).once("value")
    ]);
    const players = playersSnap.val() || {};
    if (hostUidSnap.exists()) {
        if (hostUidSnap.val() !== auth.uid) {
            throw new HttpsError("permission-denied", "Only the Host can perform this action.");
        }
        return players;
    }

    // Legacy pre-v12.3 room without hostUid: resolve once from players and backfill
    const legacyHostUid = resolveLegacyRoomHostUid(players);
    if (!legacyHostUid || legacyHostUid !== auth.uid) {
        throw new HttpsError("permission-denied", "Only the Host can perform this action.");
    }
    const { updates } = buildLegacyRoomBackfillUpdates(roomId, { players });
    if (Object.keys(updates).length > 0) {
        await db.ref().update(updates);
    }
    return players;
}

exports.hostKickPlayer = onCall({ cors: getAllowedOrigins() }, async (request) => {
    const { roomId, targetId } = request.data || {};
    if (!roomId || !targetId) throw new HttpsError("invalid-argument", "Missing parameters.");
    assertValidSafeId(targetId, "targetId");
    const players = await verifyIsHost(roomId, request.auth);

    const targetPlayer = Object.hasOwn(players, targetId) ? players[targetId] : null;
    if (!targetPlayer) {
        throw new HttpsError("not-found", "Target player not found.");
    }
    if (targetId === request.auth.uid || targetPlayer.uid === request.auth.uid) {
        throw new HttpsError("failed-precondition", "Host cannot kick themselves.");
    }

    const updates = {
        [`rooms/${roomId}/players/${targetId}`]: null
    };
    const targetUid = targetPlayer.uid || targetId;
    if (SAFE_ID_RE.test(targetUid) && !RESERVED_PROTO_KEYS.has(targetUid)) {
        updates[`rooms/${roomId}/memberUids/${targetUid}`] = null;
        updates[`room_secret_picks/${roomId}/${targetUid}`] = null;
        updates[`users/${targetUid}/joinedRooms/${roomId}`] = null;
    }

    await admin.database().ref().update(updates);
    return { success: true };
});

exports.hostClearPlayer = onCall({ cors: getAllowedOrigins() }, async (request) => {
    const { roomId, targetId } = request.data || {};
    if (!roomId || !targetId) throw new HttpsError("invalid-argument", "Missing parameters.");
    assertValidSafeId(targetId, "targetId");
    const players = await verifyIsHost(roomId, request.auth);

    const targetPlayer = Object.hasOwn(players, targetId) ? players[targetId] : null;
    if (!targetPlayer) {
        throw new HttpsError("not-found", "Target player not found.");
    }

    const updates = {
        [`rooms/${roomId}/players/${targetId}/selected`]: null,
        [`rooms/${roomId}/players/${targetId}/hasLockedCommander`]: null,
        [`rooms/${roomId}/players/${targetId}/blindLocked`]: null,
        [`rooms/${roomId}/players/${targetId}/image`]: null,
        [`rooms/${roomId}/players/${targetId}/display_rank`]: null,
        [`rooms/${roomId}/players/${targetId}/scryfall_uri`]: null,
        [`rooms/${roomId}/players/${targetId}/color_identity`]: null,
        [`rooms/${roomId}/players/${targetId}/companion`]: null,
        [`rooms/${roomId}/players/${targetId}/deck`]: null,
        [`rooms/${roomId}/players/${targetId}/deckPrice`]: null,
        [`rooms/${roomId}/players/${targetId}/lockedDeckPrice`]: null,
        [`rooms/${roomId}/players/${targetId}/deckSize`]: null,
        [`rooms/${roomId}/players/${targetId}/deckSalt`]: null,
        [`rooms/${roomId}/players/${targetId}/deckBracket`]: null,
        [`rooms/${roomId}/players/${targetId}/wotcBracket`]: null,
        [`rooms/${roomId}/players/${targetId}/legalityViolations`]: null,
        [`rooms/${roomId}/players/${targetId}/isLegal`]: null,
        [`rooms/${roomId}/players/${targetId}/generated`]: null,
        [`rooms/${roomId}/players/${targetId}/rerollCount`]: 0,
        [`rooms/${roomId}/players/${targetId}/sealedPool`]: null
    };
    const targetUid = targetPlayer.uid || targetId;
    if (SAFE_ID_RE.test(targetUid) && !RESERVED_PROTO_KEYS.has(targetUid)) {
        updates[`room_secret_picks/${roomId}/${targetUid}`] = null;
    }

    await admin.database().ref().update(updates);
    return { success: true };
});

exports.hostResetLobby = onCall({ cors: getAllowedOrigins() }, async (request) => {
    const { roomId } = request.data || {};
    if (!roomId) throw new HttpsError("invalid-argument", "Missing parameters.");
    const players = await verifyIsHost(roomId, request.auth);

    const updates = {};
    Object.keys(players).forEach(id => {
        updates[`rooms/${roomId}/players/${id}/generated`] = null;
        updates[`rooms/${roomId}/players/${id}/selected`] = null;
        updates[`rooms/${roomId}/players/${id}/hasLockedCommander`] = null;
        updates[`rooms/${roomId}/players/${id}/blindLocked`] = null;
        updates[`rooms/${roomId}/players/${id}/deck`] = null;
        updates[`rooms/${roomId}/players/${id}/deckPrice`] = null;
        updates[`rooms/${roomId}/players/${id}/lockedDeckPrice`] = null;
        updates[`rooms/${roomId}/players/${id}/deckSize`] = null;
        updates[`rooms/${roomId}/players/${id}/deckSalt`] = null;
        updates[`rooms/${roomId}/players/${id}/deckBracket`] = null;
        updates[`rooms/${roomId}/players/${id}/wotcBracket`] = null;
        updates[`rooms/${roomId}/players/${id}/legalityViolations`] = null;
        updates[`rooms/${roomId}/players/${id}/isLegal`] = null;
        updates[`rooms/${roomId}/players/${id}/rerollCount`] = 0;
        updates[`rooms/${roomId}/players/${id}/image`] = null;
        updates[`rooms/${roomId}/players/${id}/sealedPool`] = null;
    });
    updates[`rooms/${roomId}/settings/status`] = "waiting";
    updates[`rooms/${roomId}/settings/revealed`] = false;
    updates[`rooms/${roomId}/activeDraft`] = null;
    updates[`rooms/${roomId}/meetup`] = null;
    updates[`room_secret_picks/${roomId}`] = null;

    await admin.database().ref().update(updates);
    return { success: true };
});

exports.hostDeclareWinner = onCall({ cors: getAllowedOrigins() }, async (request) => {
    const { roomId, winnerId } = request.data || {};
    if (!roomId || !winnerId) throw new HttpsError("invalid-argument", "Missing parameters.");
    assertValidSafeId(winnerId, "winnerId");
    const players = await verifyIsHost(roomId, request.auth);

    const winner = Object.hasOwn(players, winnerId) ? players[winnerId] : null;
    if (!winner) throw new HttpsError("not-found", "Winner not found.");

    const db = admin.database();
    const secretPicksSnap = await db.ref(`room_secret_picks/${roomId}`).once("value");
    const secretPicks = secretPicksSnap.val() || {};

    const winnerSecretKey = winner.uid || winnerId;
    const winnerSecret = Object.hasOwn(secretPicks, winnerSecretKey) ? secretPicks[winnerSecretKey] : null;
    const winnerCommander = winner.selected || winnerSecret?.selected || "Unknown";
    const winnerDeck = winner.deck || winnerSecret?.deck || null;
    const winnerName = winner.name || "Unknown";

    const historyId = Date.now().toString();
    const historyRecord = {
        date: Date.now(),
        winnerId,
        winnerName,
        commander: winnerCommander,
        deck: winnerDeck,
        participants: {}
    };

    Object.entries(players).forEach(([id, p]) => {
        if (!p || typeof p !== "object" || !SAFE_ID_RE.test(id) || RESERVED_PROTO_KEYS.has(id)) return;
        const pSecretKey = p.uid || id;
        const pSecret = Object.hasOwn(secretPicks, pSecretKey) ? secretPicks[pSecretKey] : null;
        const pCommander = p.selected || pSecret?.selected;
        if (pCommander) {
            historyRecord.participants[id] = {
                name: p.name || "Unknown",
                commander: pCommander,
                price: p.lockedDeckPrice !== undefined ? p.lockedDeckPrice : (p.deckPrice || pSecret?.deckPrice || 0),
                salt: p.deckSalt || pSecret?.deckSalt || 0
            };
        }
    });

    const winnerUid = winner.uid;
    if (winnerUid && SAFE_ID_RE.test(winnerUid) && !RESERVED_PROTO_KEYS.has(winnerUid)) {
        const userStatsRef = db.ref(`users/${winnerUid}/stats`);
        await userStatsRef.child("wins").transaction(current => (current || 0) + 1);

        const winRecord = { commander: winnerCommander, date: Date.now(), room: roomId };
        await userStatsRef.child("win_history").push(winRecord);
    }

    const updates = {};
    updates[`rooms/${roomId}/history/${historyId}`] = historyRecord;
    updates[`rooms/${roomId}/settings/status`] = "waiting";
    updates[`rooms/${roomId}/settings/revealed`] = false;
    updates[`rooms/${roomId}/meetup`] = null;
    updates[`rooms/${roomId}/activeDraft`] = null;
    updates[`room_secret_picks/${roomId}`] = null;

    try {
        await db.ref(`hall_of_fame/records/${roomId}_${historyId}`).set({
            ...historyRecord,
            roomCode: roomId
        });
    } catch (hofErr) {
        console.warn("[hostDeclareWinner] Non-fatal Hall of Fame index write error:", hofErr.message);
    }

    Object.keys(players).forEach(id => {
        updates[`rooms/${roomId}/players/${id}/generated`] = null;
        updates[`rooms/${roomId}/players/${id}/selected`] = null;
        updates[`rooms/${roomId}/players/${id}/hasLockedCommander`] = null;
        updates[`rooms/${roomId}/players/${id}/blindLocked`] = null;
        updates[`rooms/${roomId}/players/${id}/deck`] = null;
        updates[`rooms/${roomId}/players/${id}/deckPrice`] = null;
        updates[`rooms/${roomId}/players/${id}/lockedDeckPrice`] = null;
        updates[`rooms/${roomId}/players/${id}/deckSize`] = null;
        updates[`rooms/${roomId}/players/${id}/deckSalt`] = null;
        updates[`rooms/${roomId}/players/${id}/deckBracket`] = null;
        updates[`rooms/${roomId}/players/${id}/wotcBracket`] = null;
        updates[`rooms/${roomId}/players/${id}/legalityViolations`] = null;
        updates[`rooms/${roomId}/players/${id}/isLegal`] = null;
        updates[`rooms/${roomId}/players/${id}/rerollCount`] = 0;
        updates[`rooms/${roomId}/players/${id}/image`] = null;
        updates[`rooms/${roomId}/players/${id}/sealedPool`] = null;
    });

    await db.ref().update(updates);
    return { success: true, winnerName };
});

function generateRoomCode(len = 4) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.randomBytes(len);
    let out = "";
    for (let i = 0; i < len; i++) {
        out += chars.charAt(bytes[i] % chars.length);
    }
    return out;
}

function sanitizePlayerProfile(rawPlayer) {
    if (!isPlainObject(rawPlayer)) {
        throw new HttpsError("invalid-argument", "Player profile object is required.");
    }
    if (typeof rawPlayer.name !== "string") {
        throw new HttpsError("invalid-argument", "Player name is required.");
    }
    const cleanName = rawPlayer.name.replace(/[\x00-\x1F\x7F]/g, "").trim();
    if (!cleanName || cleanName.length > 32) {
        throw new HttpsError("invalid-argument", "Player name must be between 1 and 32 characters.");
    }
    const cleanAvatar = typeof rawPlayer.avatar === "string"
        ? normalizeSafeHttpsUrl(rawPlayer.avatar)
        : null;
    return { name: cleanName, avatar: cleanAvatar };
}

exports.createRoom = onCall({ cors: getAllowedOrigins() }, async (request) => {
    if (!request.auth || !request.auth.uid) {
        throw new HttpsError("unauthenticated", "Not authenticated.");
    }
    const uid = request.auth.uid;
    assertValidSafeId(uid, "uid");

    const { roomId: rawRoomId, settings: rawSettings, player: rawPlayer } = request.data || {};
    const { name, avatar } = sanitizePlayerProfile(rawPlayer);
    const cleanSettings = rawSettings
        ? sanitizeDraftSettings(rawSettings, Date.now(), { allowIndependent: true, initialStatus: "waiting" })
        : sanitizeDraftSettings({}, Date.now(), { allowIndependent: true, initialStatus: "waiting" });

    const db = admin.database();
    let roomId = null;

    if (rawRoomId !== undefined && rawRoomId !== null && rawRoomId !== "") {
        assertValidRoomId(rawRoomId);
        roomId = rawRoomId;
        const existing = await db.ref(`rooms/${roomId}`).once("value");
        if (existing.exists()) {
            throw new HttpsError("already-exists", "A playgroup with that code already exists.");
        }
    } else {
        for (let attempt = 0; attempt < 5; attempt++) {
            const candidate = generateRoomCode(4);
            const existing = await db.ref(`rooms/${candidate}`).once("value");
            if (!existing.exists()) {
                roomId = candidate;
                break;
            }
        }
        if (!roomId) {
            throw new HttpsError("aborted", "Could not allocate unique room code. Please try again.");
        }
    }

    const roomPayload = {
        hostUid: uid,
        memberUids: { [uid]: true },
        settings: cleanSettings,
        players: {
            [uid]: {
                uid,
                name,
                avatar,
                isHost: true,
                online: true,
                joinedAt: Date.now()
            }
        }
    };

    const tx = await db.ref(`rooms/${roomId}`).transaction(cur => (cur === null ? roomPayload : undefined));
    if (!tx || !tx.committed) {
        throw new HttpsError("already-exists", "A playgroup with that code already exists.");
    }

    await db.ref(`users/${uid}/joinedRooms/${roomId}`).set(true);
    return { success: true, roomId, playerId: uid };
});

exports.joinRoom = onCall({ cors: getAllowedOrigins() }, async (request) => {
    if (!request.auth || !request.auth.uid) {
        throw new HttpsError("unauthenticated", "Not authenticated.");
    }
    const uid = request.auth.uid;
    assertValidSafeId(uid, "uid");

    const { roomId, player: rawPlayer } = request.data || {};
    assertValidRoomId(roomId);
    const { name, avatar } = sanitizePlayerProfile(rawPlayer);

    const db = admin.database();
    let abortReason = null;
    let resultPlayerId = uid;
    let resultIsHost = false;
    let resultStatus = "waiting";

    const tx = await db.ref(`rooms/${roomId}`).transaction((room) => {
        abortReason = null;
        if (!room || !room.settings) {
            abortReason = { code: "not-found", message: "Playgroup not found." };
            return undefined;
        }

        const players = room.players || {};
        const existingEntry = Object.hasOwn(players, uid)
            ? [uid, players[uid]]
            : Object.entries(players).find(([, p]) => p && p.uid === uid);

        if (!room.memberUids || typeof room.memberUids !== "object") {
            room.memberUids = {};
        }

        // Preserve host ownership and memberUids for legacy pre-v12.3 rooms without hostUid
        if (!room.hostUid) {
            const legacyHostUid = resolveLegacyRoomHostUid(players);
            if (legacyHostUid) {
                room.hostUid = legacyHostUid;
                room.memberUids[legacyHostUid] = true;
            }
            for (const [pKey, p] of Object.entries(players)) {
                if (!p || typeof p !== "object") continue;
                const pUid = (typeof p.uid === "string" && SAFE_ID_RE.test(p.uid) && !RESERVED_PROTO_KEYS.has(p.uid))
                    ? p.uid
                    : (SAFE_ID_RE.test(pKey) && !RESERVED_PROTO_KEYS.has(pKey) ? pKey : null);
                if (pUid) room.memberUids[pUid] = true;
            }
        }

        const isHost = room.hostUid === uid;
        resultIsHost = isHost;
        resultStatus = room.settings.status || "waiting";

        room.memberUids[uid] = true;

        if (existingEntry) {
            const playerId = existingEntry[0];
            resultPlayerId = playerId;
            const existingPlayer = existingEntry[1] && typeof existingEntry[1] === "object"
                ? existingEntry[1]
                : {};
            room.players[playerId] = {
                ...existingPlayer,
                uid,
                name,
                avatar,
                online: true,
                isHost
            };
        } else {
            if (room.settings.status === "rolling" && room.settings.draftFormat !== "independent") {
                abortReason = { code: "failed-precondition", message: "An interactive draft is currently in progress." };
                return undefined;
            }
            if (Object.keys(players).length >= 6) {
                abortReason = { code: "resource-exhausted", message: "Playgroup is full (max 6 players)." };
                return undefined;
            }
            resultPlayerId = uid;
            if (!room.players || typeof room.players !== "object") {
                room.players = {};
            }
            room.players[uid] = {
                uid,
                name,
                avatar,
                isHost,
                online: true,
                joinedAt: Date.now()
            };
        }

        return room;
    });

    if (!tx || !tx.committed) {
        if (abortReason) {
            throw new HttpsError(abortReason.code, abortReason.message);
        }
        throw new HttpsError("aborted", "Could not join playgroup. Please try again.");
    }

    await db.ref(`users/${uid}/joinedRooms/${roomId}`).set(true);
    return {
        success: true,
        roomId,
        playerId: resultPlayerId,
        isHost: resultIsHost,
        status: resultStatus
    };
});

exports.getMyRooms = onCall({ cors: getAllowedOrigins() }, async (request) => {
    if (!request.auth || !request.auth.uid) {
        throw new HttpsError("unauthenticated", "Not authenticated.");
    }
    const uid = request.auth.uid;
    assertValidSafeId(uid, "uid");

    const db = admin.database();
    const [joinedSnap, migratedSnap] = await Promise.all([
        db.ref(`users/${uid}/joinedRooms`).once("value"),
        db.ref(`users/${uid}/joinedRoomsMigratedAt`).once("value")
    ]);
    const joinedMap = joinedSnap.val() || {};
    const codeSet = new Set(Object.keys(joinedMap).filter(code => ROOM_ID_RE.test(code)).slice(0, 50));

    const migrationUpdates = {};
    const scannedRoomsByCode = new Map();

    // One-time legacy room discovery & backfill for pre-v12.3 rooms (missing hostUid / memberUids / joinedRooms)
    if (!migratedSnap.exists() || codeSet.size === 0) {
        const allRoomsSnap = await db.ref("rooms").once("value");
        const allRooms = allRoomsSnap.val() || {};
        for (const [code, room] of Object.entries(allRooms)) {
            if (!ROOM_ID_RE.test(code) || !isPlainObject(room) || !room.settings) continue;
            const players = isPlainObject(room.players) ? room.players : {};
            const myEntry = Object.entries(players).find(([k, p]) => k === uid || p?.uid === uid);
            const isMember = room.hostUid === uid || room.memberUids?.[uid] === true || Boolean(myEntry);
            if (!isMember) continue;

            if (codeSet.size < 50) {
                codeSet.add(code);
                scannedRoomsByCode.set(code, room);
            }

            const { updates } = buildLegacyRoomBackfillUpdates(code, room);
            Object.assign(migrationUpdates, updates);
            if (joinedMap[code] !== true) {
                migrationUpdates[`users/${uid}/joinedRooms/${code}`] = true;
            }
        }
        if (!migratedSnap.exists()) {
            migrationUpdates[`users/${uid}/joinedRoomsMigratedAt`] = Date.now();
        }
    }

    const codes = Array.from(codeSet).slice(0, 50);

    const roomSnaps = await Promise.all(codes.map(async code => {
        if (scannedRoomsByCode.has(code)) {
            const room = scannedRoomsByCode.get(code);
            return {
                code,
                hostUid: room.hostUid || null,
                isMemberFlag: room.memberUids?.[uid] === true,
                memberUids: room.memberUids || {},
                settings: room.settings,
                players: room.players || {}
            };
        }
        const [hostSnap, memberSnap, settingsSnap, playersSnap] = await Promise.all([
            db.ref(`rooms/${code}/hostUid`).once("value"),
            db.ref(`rooms/${code}/memberUids/${uid}`).once("value"),
            db.ref(`rooms/${code}/settings`).once("value"),
            db.ref(`rooms/${code}/players`).once("value")
        ]);
        return {
            code,
            hostUid: hostSnap.val(),
            isMemberFlag: memberSnap.val() === true,
            memberUids: memberSnap.val() === true ? { [uid]: true } : {},
            settings: settingsSnap.val(),
            players: playersSnap.val() || {}
        };
    }));

    const rooms = [];
    const staleUpdates = {};

    for (const item of roomSnaps) {
        const playerList = Object.values(item.players || {});
        const myEntry = Object.entries(item.players || {}).find(([k, p]) => k === uid || p?.uid === uid);
        const isMember = item.hostUid === uid || item.isMemberFlag || Boolean(myEntry);

        if (!item.settings || !isMember) {
            staleUpdates[`users/${uid}/joinedRooms/${item.code}`] = null;
            continue;
        }

        // Backfill any legacy room found via joinedRooms that still lacks hostUid or memberUids[uid]
        let effectiveHostUid = item.hostUid;
        if (!effectiveHostUid || !item.isMemberFlag) {
            const { updates, resolvedHostUid } = buildLegacyRoomBackfillUpdates(item.code, {
                hostUid: item.hostUid,
                memberUids: item.memberUids,
                players: item.players
            });
            Object.assign(migrationUpdates, updates);
            if (!effectiveHostUid && resolvedHostUid) {
                effectiveHostUid = resolvedHostUid;
            }
        }

        const hostPlayer = playerList.find(p => p && (p.uid === effectiveHostUid || p.isHost));
        const allLocked = item.settings.revealed === true || (playerList.length > 0 && playerList.every(p => p && typeof p.selected === "string" && p.selected.trim()));
        const isBlindHidden = Boolean(item.settings.blindDraft === true && !allLocked);
        const playersPreview = Object.entries(item.players || {})
            .filter(([, p]) => isPlainObject(p))
            .map(([pId, p]) => {
                const isMe = pId === uid || p.uid === uid;
                const hidePick = isBlindHidden && !isMe;
                const rawPrice = typeof p.deckPrice === "number"
                    ? p.deckPrice
                    : (typeof p.lockedDeckPrice === "number" ? p.lockedDeckPrice : null);
                return {
                    id: pId,
                    name: typeof p.name === "string" && p.name.trim() ? p.name.trim() : "Player",
                    isHost: p.uid === effectiveHostUid || pId === effectiveHostUid || (effectiveHostUid ? false : p.isHost === true),
                    isMe,
                    selected: hidePick ? null : (typeof p.selected === "string" && p.selected.trim() ? p.selected.trim() : null),
                    image: hidePick ? null : (typeof p.image === "string" && p.image.trim() ? p.image.trim() : null),
                    hasPicked: Boolean(typeof p.selected === "string" && p.selected.trim()),
                    blindHidden: hidePick,
                    hasDeck: Boolean(typeof p.deck === "string" && p.deck.trim()),
                    deckPrice: rawPrice,
                    deckSize: typeof p.deckSize === "number" ? p.deckSize : null,
                    isLegal: typeof p.isLegal === "boolean" ? p.isLegal : null
                };
            })
            .sort((a, b) => (b.isMe ? 1 : 0) - (a.isMe ? 1 : 0) || (b.isHost ? 1 : 0) - (a.isHost ? 1 : 0));

        rooms.push({
            code: item.code,
            createdAt: item.settings.createdAt || 0,
            status: item.settings.status || "waiting",
            draftFormat: item.settings.draftFormat || "independent",
            draftMode: item.settings.draftMode || "commander_draft",
            currency: item.settings.currency || "eur",
            deckBudget: typeof item.settings.deckBudget === "number"
                ? item.settings.deckBudget
                : (typeof item.settings.budget === "number" ? item.settings.budget : null),
            blindDraft: Boolean(item.settings.blindDraft),
            revealed: Boolean(item.settings.revealed),
            playerCount: playerList.length,
            hostName: hostPlayer?.name || "Host",
            isHost: effectiveHostUid === uid,
            myPlayerId: myEntry ? myEntry[0] : uid,
            players: playersPreview
        });
    }

    if (Object.keys(migrationUpdates).length > 0) {
        await db.ref().update(migrationUpdates);
    }

    if (Object.keys(staleUpdates).length > 0) {
        db.ref().update(staleUpdates).catch(() => {});
    }

    rooms.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return { rooms };
});

exports.hostSetWebhook = onCall({ cors: getAllowedOrigins() }, async (request) => {
    const { roomId, url } = request.data || {};
    await verifyIsHost(roomId, request.auth);

    const db = admin.database();
    if (url === null || url === undefined || (typeof url === "string" && url.trim() === "")) {
        await db.ref(`webhooks/${roomId}`).remove();
        return { success: true };
    }

    if (typeof url !== "string") {
        throw new HttpsError("invalid-argument", "Invalid Discord webhook URL.");
    }
    const trimmed = url.trim();
    if (trimmed.length >= 200 || !DISCORD_WEBHOOK_RE.test(trimmed)) {
        throw new HttpsError("invalid-argument", "Invalid Discord webhook URL format.");
    }

    await db.ref(`webhooks/${roomId}/url`).set(trimmed);
    return { success: true };
});

exports.hostGetWebhook = onCall({ cors: getAllowedOrigins() }, async (request) => {
    const { roomId } = request.data || {};
    await verifyIsHost(roomId, request.auth);

    const snap = await admin.database().ref(`webhooks/${roomId}/url`).once("value");
    return { url: snap.val() || null };
});

exports.hostRefreshRoomPrices = onCall({ cors: getAllowedOrigins() }, async (request) => {
    const { roomId, priceUpdates } = request.data || {};
    const players = await verifyIsHost(roomId, request.auth);

    if (!isPlainObject(priceUpdates)) {
        throw new HttpsError("invalid-argument", "Invalid priceUpdates payload.");
    }
    const keys = Object.keys(priceUpdates);
    if (keys.length === 0 || keys.length > 6) {
        throw new HttpsError("invalid-argument", "priceUpdates must contain 1..6 player entries.");
    }

    const dbUpdates = {};
    let updatedCount = 0;

    for (const pId of keys) {
        assertValidSafeId(pId, "playerId");
        const upd = priceUpdates[pId];
        if (!Object.hasOwn(players, pId) || !players[pId]) {
            throw new HttpsError("not-found", `Player '${pId}' not found in room.`);
        }
        if (!isPlainObject(upd)) {
            throw new HttpsError("invalid-argument", `Invalid update payload for player '${pId}'.`);
        }

        if (upd.deckPrice !== undefined) {
            const val = parseStrictNumber(upd.deckPrice);
            if (val === null || val < 0 || val > 1000000) {
                throw new HttpsError("invalid-argument", "Invalid deckPrice.");
            }
            dbUpdates[`rooms/${roomId}/players/${pId}/deckPrice`] = val;
        }
        if (upd.lockedDeckPrice !== undefined) {
            if (upd.lockedDeckPrice === null) {
                dbUpdates[`rooms/${roomId}/players/${pId}/lockedDeckPrice`] = null;
            } else {
                const val = parseStrictNumber(upd.lockedDeckPrice);
                if (val === null || val < 0 || val > 1000000) {
                    throw new HttpsError("invalid-argument", "Invalid lockedDeckPrice.");
                }
                if (players[pId].lockedDeckPrice === undefined) {
                    dbUpdates[`rooms/${roomId}/players/${pId}/lockedDeckPrice`] = val;
                }
            }
        }
        if (upd.deckBracket !== undefined) {
            if (upd.deckBracket === null) {
                dbUpdates[`rooms/${roomId}/players/${pId}/deckBracket`] = null;
            } else {
                const val = parseStrictNumber(upd.deckBracket);
                if (val === null || !Number.isInteger(val) || val < 0 || val > 5) {
                    throw new HttpsError("invalid-argument", "Invalid deckBracket.");
                }
                dbUpdates[`rooms/${roomId}/players/${pId}/deckBracket`] = val;
            }
        }
        if (upd.wotcBracket !== undefined) {
            if (upd.wotcBracket === null) {
                dbUpdates[`rooms/${roomId}/players/${pId}/wotcBracket`] = null;
            } else {
                const val = parseStrictNumber(upd.wotcBracket);
                if (val === null || !Number.isInteger(val) || val < 0 || val > 5) {
                    throw new HttpsError("invalid-argument", "Invalid wotcBracket.");
                }
                dbUpdates[`rooms/${roomId}/players/${pId}/wotcBracket`] = val;
            }
        }
        if (upd.isLegal !== undefined) {
            if (typeof upd.isLegal !== "boolean") {
                throw new HttpsError("invalid-argument", "Invalid isLegal.");
            }
            dbUpdates[`rooms/${roomId}/players/${pId}/isLegal`] = upd.isLegal;
        }
        if (upd.deckSize !== undefined) {
            const val = parseStrictNumber(upd.deckSize);
            if (val === null || !Number.isInteger(val) || val < 0 || val > 500) {
                throw new HttpsError("invalid-argument", "Invalid deckSize.");
            }
            dbUpdates[`rooms/${roomId}/players/${pId}/deckSize`] = val;
        }
        if (upd.deckSalt !== undefined) {
            const val = parseStrictNumber(upd.deckSalt);
            if (val === null || val < 0 || val > 1000) {
                throw new HttpsError("invalid-argument", "Invalid deckSalt.");
            }
            dbUpdates[`rooms/${roomId}/players/${pId}/deckSalt`] = val;
        }
        if (upd.legalityViolations !== undefined) {
            if (upd.legalityViolations === null) {
                dbUpdates[`rooms/${roomId}/players/${pId}/legalityViolations`] = null;
            } else if (Array.isArray(upd.legalityViolations) && upd.legalityViolations.length <= 50) {
                dbUpdates[`rooms/${roomId}/players/${pId}/legalityViolations`] = upd.legalityViolations.map(v => {
                    if (typeof v !== "string") throw new HttpsError("invalid-argument", "Invalid legalityViolation entry.");
                    return v.slice(0, 200);
                });
            } else {
                throw new HttpsError("invalid-argument", "Invalid legalityViolations.");
            }
        }
        if (upd.image !== undefined) {
            if (upd.image === null || upd.image === "") {
                dbUpdates[`rooms/${roomId}/players/${pId}/image`] = null;
            } else {
                const normalizedImg = normalizeSafeHttpsUrl(upd.image);
                if (!normalizedImg) {
                    throw new HttpsError("invalid-argument", "Invalid image URL.");
                }
                dbUpdates[`rooms/${roomId}/players/${pId}/image`] = normalizedImg;
            }
        }
        updatedCount++;
    }

    if (Object.keys(dbUpdates).length > 0) {
        await admin.database().ref().update(dbUpdates);
    }
    return { success: true, updatedCount };
});

const VALID_COLOR_CODES = new Set(["W", "U", "B", "R", "G", "C"]);

function sanitizeBlindPickData(pickData) {
    if (!isPlainObject(pickData)) {
        throw new HttpsError("invalid-argument", "pickData object is required.");
    }
    if (typeof pickData.selected !== "string" || !pickData.selected.trim() || pickData.selected.trim().length > 160) {
        throw new HttpsError("invalid-argument", "Valid 'selected' commander name is required.");
    }

    const clean = {
        selected: pickData.selected.replace(/[\x00-\x1F\x7F]/g, "").trim(),
        updatedAt: Date.now()
    };

    if (pickData.image !== undefined && pickData.image !== null && pickData.image !== "") {
        const normalizedImg = normalizeSafeHttpsUrl(pickData.image);
        if (!normalizedImg) {
            throw new HttpsError("invalid-argument", "Invalid pick image URL.");
        }
        clean.image = normalizedImg;
    }
    if (pickData.scryfall_uri !== undefined && pickData.scryfall_uri !== null && pickData.scryfall_uri !== "") {
        const normalizedScry = normalizeSafeHttpsUrl(pickData.scryfall_uri);
        if (!normalizedScry) {
            throw new HttpsError("invalid-argument", "Invalid scryfall_uri.");
        }
        clean.scryfall_uri = normalizedScry;
    }
    if (pickData.display_rank !== undefined && pickData.display_rank !== null) {
        const rank = parseStrictNumber(pickData.display_rank);
        if (rank === null) throw new HttpsError("invalid-argument", "Invalid display_rank.");
        clean.display_rank = rank;
    }
    if (Array.isArray(pickData.color_identity)) {
        clean.color_identity = pickData.color_identity.slice(0, 5)
            .map(c => String(c || "").toUpperCase())
            .filter(c => VALID_COLOR_CODES.has(c));
    }
    if (typeof pickData.card_set === "string") clean.card_set = pickData.card_set.slice(0, 16);
    if (typeof pickData.collector_number === "string") clean.collector_number = pickData.collector_number.slice(0, 24);
    if (typeof pickData.scryfall_id === "string") clean.scryfall_id = pickData.scryfall_id.slice(0, 64);

    if (isPlainObject(pickData.companion) && typeof pickData.companion.name === "string" && pickData.companion.name.trim()) {
        clean.companion = {
            name: pickData.companion.name.replace(/[\x00-\x1F\x7F]/g, "").trim().slice(0, 120),
            image: typeof pickData.companion.image === "string" ? normalizeSafeHttpsUrl(pickData.companion.image) : null,
            color_identity: Array.isArray(pickData.companion.color_identity)
                ? pickData.companion.color_identity.slice(0, 5).map(c => String(c || "").toUpperCase()).filter(c => VALID_COLOR_CODES.has(c))
                : []
        };
    }

    if (pickData.deck !== undefined && pickData.deck !== null && pickData.deck !== "") {
        const normalizedDeck = normalizeSafeHttpsUrl(pickData.deck);
        if (!normalizedDeck) {
            throw new HttpsError("invalid-argument", "Invalid deck URL.");
        }
        clean.deck = normalizedDeck;
    }
    if (pickData.deckPrice !== undefined && pickData.deckPrice !== null) {
        const val = parseStrictNumber(pickData.deckPrice);
        if (val === null || val < 0 || val > 1000000) {
            throw new HttpsError("invalid-argument", "Invalid deckPrice.");
        }
        clean.deckPrice = val;
    }
    if (pickData.lockedDeckPrice !== undefined && pickData.lockedDeckPrice !== null) {
        const val = parseStrictNumber(pickData.lockedDeckPrice);
        if (val === null || val < 0 || val > 1000000) {
            throw new HttpsError("invalid-argument", "Invalid lockedDeckPrice.");
        }
        clean.lockedDeckPrice = val;
    }
    if (typeof pickData.isLegal === "boolean") clean.isLegal = pickData.isLegal;
    if (pickData.deckSize !== undefined && pickData.deckSize !== null) {
        const val = parseStrictNumber(pickData.deckSize);
        if (val === null || !Number.isInteger(val) || val < 0 || val > 500) {
            throw new HttpsError("invalid-argument", "Invalid deckSize.");
        }
        clean.deckSize = val;
    }
    if (pickData.deckSalt !== undefined && pickData.deckSalt !== null) {
        const val = parseStrictNumber(pickData.deckSalt);
        if (val === null || val < 0 || val > 1000) {
            throw new HttpsError("invalid-argument", "Invalid deckSalt.");
        }
        clean.deckSalt = val;
    }
    if (pickData.deckBracket !== undefined && pickData.deckBracket !== null) {
        const val = parseStrictNumber(pickData.deckBracket);
        if (val === null || !Number.isInteger(val) || val < 0 || val > 5) {
            throw new HttpsError("invalid-argument", "Invalid deckBracket.");
        }
        clean.deckBracket = val;
    }
    if (pickData.wotcBracket !== undefined && pickData.wotcBracket !== null) {
        const val = parseStrictNumber(pickData.wotcBracket);
        if (val === null || !Number.isInteger(val) || val < 0 || val > 5) {
            throw new HttpsError("invalid-argument", "Invalid wotcBracket.");
        }
        clean.wotcBracket = val;
    }
    if (Array.isArray(pickData.legalityViolations)) {
        clean.legalityViolations = pickData.legalityViolations.slice(0, 50).map(v => String(v || "").slice(0, 200));
    }

    return clean;
}

async function performBlindReveal(roomId, playersMap = null) {
    const db = admin.database();
    const [playersSnap, picksSnap] = await Promise.all([
        playersMap ? Promise.resolve({ val: () => playersMap }) : db.ref(`rooms/${roomId}/players`).once("value"),
        db.ref(`room_secret_picks/${roomId}`).once("value")
    ]);
    const players = playersSnap.val() || {};
    const secretPicks = picksSnap.val() || {};
    const updates = {
        [`rooms/${roomId}/settings/revealed`]: true,
        [`room_secret_picks/${roomId}`]: null
    };

    let revealedCount = 0;
    for (const [pKey, pData] of Object.entries(players)) {
        const uid = pData?.uid || pKey;
        const pick = Object.hasOwn(secretPicks, uid) ? secretPicks[uid] : null;
        if (!pick) continue;

        const copyFields = [
            "selected", "image", "display_rank", "scryfall_uri", "color_identity",
            "card_set", "collector_number", "scryfall_id", "companion",
            "deck", "deckPrice", "lockedDeckPrice", "isLegal", "deckSize",
            "deckSalt", "deckBracket", "wotcBracket", "legalityViolations"
        ];
        for (const field of copyFields) {
            if (pick[field] !== undefined) {
                updates[`rooms/${roomId}/players/${pKey}/${field}`] = pick[field];
            }
        }
        updates[`rooms/${roomId}/players/${pKey}/blindLocked`] = true;
        updates[`rooms/${roomId}/players/${pKey}/hasLockedCommander`] = true;
        revealedCount++;
    }

    await db.ref().update(updates);
    return revealedCount;
}

exports.submitBlindPick = onCall({ cors: getAllowedOrigins() }, async (request) => {
    if (!request.auth || !request.auth.uid) {
        throw new HttpsError("unauthenticated", "Not authenticated.");
    }
    const uid = request.auth.uid;
    assertValidSafeId(uid, "uid");

    const { roomId, pickData } = request.data || {};
    assertValidRoomId(roomId);

    const db = admin.database();
    const roomSnap = await db.ref(`rooms/${roomId}`).once("value");
    if (!roomSnap.exists()) {
        throw new HttpsError("not-found", "Playgroup not found.");
    }
    const room = roomSnap.val();
    const players = room.players || {};
    const playerEntry = Object.hasOwn(players, uid)
        ? [uid, players[uid]]
        : Object.entries(players).find(([, p]) => p && p.uid === uid);

    const isMember = room.hostUid === uid || (room.memberUids && Object.hasOwn(room.memberUids, uid) && room.memberUids[uid] === true) || Boolean(playerEntry);
    if (!isMember || !playerEntry) {
        throw new HttpsError("permission-denied", "Only room members can submit a blind pick.");
    }
    if (room.settings?.blindDraft !== true) {
        throw new HttpsError("failed-precondition", "This room is not configured for a blind draft.");
    }
    if (room.settings?.revealed === true) {
        throw new HttpsError("failed-precondition", "Blind draft picks have already been revealed.");
    }

    const cleanPick = sanitizeBlindPickData(pickData);
    const playerKey = playerEntry[0];

    await db.ref().update({
        [`room_secret_picks/${roomId}/${uid}`]: cleanPick,
        [`rooms/${roomId}/players/${playerKey}/blindLocked`]: true,
        [`rooms/${roomId}/players/${playerKey}/hasLockedCommander`]: true,
        [`rooms/${roomId}/players/${playerKey}/generated`]: null,
        [`rooms/${roomId}/players/${playerKey}/rerollCount`]: 0
    });

    const picksSnap = await db.ref(`room_secret_picks/${roomId}`).once("value");
    const secretPicks = picksSnap.val() || {};
    const allLocked = Object.entries(players).every(([pKey, p]) => {
        const pUid = p?.uid || pKey;
        return Boolean((Object.hasOwn(secretPicks, pUid) && secretPicks[pUid]) || p?.selected);
    });

    if (allLocked) {
        await performBlindReveal(roomId, players);
    }

    return { success: true, revealed: allLocked };
});

exports.revealBlindPicks = onCall({ cors: getAllowedOrigins() }, async (request) => {
    const { roomId } = request.data || {};
    const players = await verifyIsHost(roomId, request.auth);
    const revealedCount = await performBlindReveal(roomId, players);
    return { success: true, revealedCount };
});

async function sendDiscordWebhook(roomId, content) {
    if (typeof roomId !== "string" || !ROOM_ID_RE.test(roomId)) return;
    if (typeof content !== "string" || !content.trim()) return;

    const snap = await admin.database().ref(`webhooks/${roomId}/url`).once("value");
    const url = snap.val();
    if (typeof url !== "string" || url.length >= 200 || !DISCORD_WEBHOOK_RE.test(url)) return;

    const safeContent = content.slice(0, 2000);
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);

        await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                content: safeContent,
                username: "Commander Archives",
                allowed_mentions: { parse: [] }
            }),
            signal: controller.signal
        });
        clearTimeout(timeout);
    } catch (e) {
        console.error("Discord webhook error:", e.message);
    }
}

async function sendDirectNotification(uid, payload, throwOnFail = false) {
    const db = admin.database();
    const tokensSnap = await db.ref(`users/${uid}/fcmTokens`).once('value');
    if (!tokensSnap.exists()) {
        if (throwOnFail) throw new Error("No push tokens found for user.");
        return;
    }

    let targetTokens = Object.keys(tokensSnap.val());
    if (targetTokens.length === 0) {
        if (throwOnFail) throw new Error("Push token array is empty.");
        return;
    }

    const message = {
        notification: {
            title: payload.title,
            body: payload.body,
        },
        android: {
            notification: {
                channelId: 'default'
            }
        },
        data: {
            url: payload.url || `/`
        },
        tokens: targetTokens
    };

    try {
        const response = await admin.messaging().sendEachForMulticast(message);
        let errors = [];
        if (response.failureCount > 0) {
            const tokenRemovals = {};
            response.responses.forEach((resp, idx) => {
                if (!resp.success && (resp.error.code === 'messaging/invalid-registration-token' || resp.error.code === 'messaging/registration-token-not-registered')) {
                    errors.push(resp.error.message);
                    const deadToken = targetTokens[idx];
                    tokenRemovals[`users/${uid}/fcmTokens/${deadToken}`] = null;
                }
            });
            if (Object.keys(tokenRemovals).length > 0) {
                await db.ref().update(tokenRemovals);
            }
            if (response.successCount === 0 && throwOnFail) {
                throw new Error(`FCM Rejected Message: ${errors[0]}`);
            }
        }
        return `Success: ${response.successCount}, Fails: ${response.failureCount}`;
    } catch (error) {
        console.error('Error sending direct message:', error);
        if (throwOnFail) throw error;
    }
}

async function sendRoomNotification(roomId, payload, excludeUid = null) {
    const db = admin.database();
    const playersSnap = await db.ref(`rooms/${roomId}/players`).once('value');
    if (!playersSnap.exists()) return;

    const players = playersSnap.val();
    let targetTokens = [];
    let tokenToUidMap = {};

    for (const [playerId, playerObj] of Object.entries(players)) {
        if (!SAFE_ID_RE.test(playerId) || RESERVED_PROTO_KEYS.has(playerId)) continue;
        const uid = playerObj?.uid;
        if (uid && SAFE_ID_RE.test(uid) && !RESERVED_PROTO_KEYS.has(uid) && uid !== excludeUid) {
            const tokensSnap = await db.ref(`users/${uid}/fcmTokens`).once('value');
            if (tokensSnap.exists()) {
                Object.keys(tokensSnap.val()).forEach(token => {
                    targetTokens.push(token);
                    tokenToUidMap[token] = uid;
                });
            }
        }
    }

    if (targetTokens.length === 0) return;

    const message = {
        notification: {
            title: payload.title,
            body: payload.body,
        },
        android: {
            notification: {
                channelId: 'default'
            }
        },
        data: {
            url: payload.url || `/?room=${roomId}`
        },
        tokens: targetTokens
    };

    try {
        const response = await admin.messaging().sendEachForMulticast(message);
        console.log(`Sent ${response.successCount} push notifications successfully.`);

        // Automatically clean up invalid/expired tokens to prevent database bloat
        if (response.failureCount > 0) {
            const tokenRemovals = {};
            response.responses.forEach((resp, idx) => {
                if (!resp.success && (resp.error.code === 'messaging/invalid-registration-token' || resp.error.code === 'messaging/registration-token-not-registered')) {
                    const deadToken = targetTokens[idx];
                    const deadUid = tokenToUidMap[deadToken];
                    if (deadUid) tokenRemovals[`users/${deadUid}/fcmTokens/${deadToken}`] = null;
                }
            });
            if (Object.keys(tokenRemovals).length > 0) {
                await db.ref().update(tokenRemovals);
                console.log(`Pruned ${Object.keys(tokenRemovals).length} dead FCM tokens.`);
            }
        }
    } catch (error) {
        console.error('Error sending multicast message:', error);
    }
}

exports.notifyDraftStarted = onValueUpdated({ ref: "/rooms/{roomId}/settings/status", instance: "commander-challenge-default-rtdb", region: "europe-west1" }, async (event) => {
    const roomId = event.params?.roomId;
    if (!ROOM_ID_RE.test(roomId || "")) return;
    const before = event.data.before.val();
    const after = event.data.after.val();
    if (before !== "waiting" || after !== "rolling") return;

    await sendDiscordWebhook(roomId, `🎲 **A new Commander Draft has begun!**\nJoin the playgroup: https://edhchallenge.com/?room=${roomId}`);

    return sendRoomNotification(roomId, {
        title: "Draft Started! 🎲",
        body: "The Host has started a new Commander Draft! Enter the Archives.",
        url: `/?room=${roomId}`
    });
});

exports.pingPlayer = onCall({ cors: getAllowedOrigins() }, async (request) => {
    if (!request.auth || !request.auth.uid) {
        throw new HttpsError("unauthenticated", "Not authenticated.");
    }
    const { roomId, targetId, pingerName } = request.data || {};
    if (!roomId || !targetId) throw new HttpsError("invalid-argument", "Missing parameters.");
    assertValidRoomId(roomId);
    assertValidSafeId(targetId, "targetId");

    const cleanPingerName = (typeof pingerName === "string" && pingerName.trim())
        ? pingerName.replace(/[\x00-\x1F\x7F]/g, "").trim().slice(0, 32)
        : "Someone";

    const db = admin.database();
    const roomSnap = await db.ref(`rooms/${roomId}`).once("value");
    if (!roomSnap.exists()) {
        throw new HttpsError("not-found", "Room not found.");
    }
    const room = roomSnap.val() || {};
    const players = room.players || {};
    const callerUid = request.auth.uid;
    const isCallerMember = room.hostUid === callerUid ||
        (room.memberUids && Object.hasOwn(room.memberUids, callerUid) && room.memberUids[callerUid] === true) ||
        (Object.hasOwn(players, callerUid) && Boolean(players[callerUid])) ||
        Object.values(players).some(p => p && p.uid === callerUid);

    if (!isCallerMember) {
        throw new HttpsError("permission-denied", "Only members of the room can ping players.");
    }

    const targetPlayer = Object.hasOwn(players, targetId) ? players[targetId] : null;
    if (!targetPlayer) throw new HttpsError("not-found", "Player not found.");

    // Atomic 1 ping per day per target per room
    const today = new Date().toISOString().split("T")[0];
    const pingRef = db.ref(`rooms/${roomId}/pings/${targetId}/${today}`);
    const tx = await pingRef.transaction(current => {
        if (current) return undefined;
        return { timestamp: Date.now(), by: callerUid };
    });
    if (!tx || !tx.committed) {
        throw new HttpsError("resource-exhausted", "This player has already been pinged today.");
    }

    let actionNeeded = "take action in the draft";
    if (!targetPlayer.selected && !targetPlayer.blindLocked) {
        actionNeeded = "pick your commander";
    } else if (!targetPlayer.deck) {
        actionNeeded = "submit your deck link";
    } else {
        actionNeeded = "make your deck legal and under budget";
    }

    const title = "Ping! 🔔";
    const body = `${cleanPingerName} is waiting for you to ${actionNeeded}!`;

    if (targetPlayer.uid && SAFE_ID_RE.test(targetPlayer.uid)) {
        await sendDirectNotification(targetPlayer.uid, {
            title, body, url: `/?room=${roomId}`
        });
    }

    const safeTargetMd = escapeDiscordMarkdown(targetPlayer.name || "Player", 32);
    const safePingerMd = escapeDiscordMarkdown(cleanPingerName, 32);
    await sendDiscordWebhook(roomId, `🔔 **${safeTargetMd}**, you have been pinged by **${safePingerMd}**! Please ${actionNeeded}.\nhttps://edhchallenge.com/?room=${roomId}`);

    return { success: true };
});

exports.adminTestPing = onCall({ cors: getAllowedOrigins() }, async (request) => {
    await verifyIsAdmin(request.auth);

    const targetUid = request.data?.targetUid;
    assertValidSafeId(targetUid, "targetUid");

    try {
        const debugMsg = await sendDirectNotification(targetUid, {
            title: "Admin Test Ping! 🔔",
            body: "This is a test push notification from the Admin console.",
            url: "/"
        }, true);
        return { success: true, debug: debugMsg };
    } catch (e) {
        console.error("[adminTestPing] Error sending test notification:", e);
        throw new HttpsError("internal", "Failed to send test push notification.");
    }
});

exports.onRoomCreated = onValueCreated({ ref: "/rooms/{roomId}", instance: "commander-challenge-default-rtdb", region: "europe-west1" }, async (event) => {
    const data = event.data.val();

    if (!data || !data.settings) {
        return admin.database().ref(`rooms/${event.params.roomId}`).remove();
    }

    await admin.database().ref("stats").update({ activeRooms: admin.database.ServerValue.increment(1) });
});

exports.onRoomDeleted = onValueDeleted({ ref: "/rooms/{roomId}", instance: "commander-challenge-default-rtdb", region: "europe-west1" }, async (event) => {
    const roomId = event.params?.roomId;
    const db = admin.database();
    if (roomId && ROOM_ID_RE.test(roomId)) {
        await db.ref(`room_secret_picks/${roomId}`).remove();
    }
    const deleted = event.data.val();
    if (!deleted || !deleted.settings) return null;
    await db.ref("stats").update({ activeRooms: admin.database.ServerValue.increment(-1) });
});

exports.onPlayerJoined = onValueCreated({ ref: "/rooms/{roomId}/players/{playerId}", instance: "commander-challenge-default-rtdb", region: "europe-west1" }, async (event) => {
    await admin.database().ref("stats").update({ totalPlayers: admin.database.ServerValue.increment(1) });
});

exports.logCommandersRolled = onCall({ cors: getAllowedOrigins() }, async (request) => {
    if (!request.auth || !request.auth.uid) throw new HttpsError("unauthenticated", "Not authenticated.");
    const count = request.data?.count;
    if (!Number.isInteger(count) || count < 1 || count > 10) {
        throw new HttpsError("invalid-argument", "Invalid roll count.");
    }
    const rate = checkRateLimit(`roll:${request.auth.uid}`, 20, 60 * 1000);
    if (!rate.allowed) {
        throw new HttpsError("resource-exhausted", "Rate limit exceeded. Please wait before rolling again.");
    }
    await admin.database().ref("stats").update({ commandersRolled: admin.database.ServerValue.increment(count) });
    return { success: true };
});

exports.notifyPlayerProgress = onValueUpdated({ ref: "/rooms/{roomId}/players/{playerId}", instance: "commander-challenge-default-rtdb", region: "europe-west1" }, async (event) => {
    const roomId = event.params?.roomId;
    if (!ROOM_ID_RE.test(roomId || "")) return;

    const before = event.data.before.val() || {};
    const after = event.data.after.val() || {};
    if (!after.name) return;

    let title = null;
    let body = null;

    const roomSnap = await admin.database().ref(`rooms/${roomId}`).once("value");
    const roomData = roomSnap.val();
    if (!roomData) return;

    const isBlind = roomData.settings?.blindDraft === true;
    const players = roomData.players || {};
    const allLocked = Object.values(players).every(p => p.selected);
    const hideInfo = isBlind && !allLocked;

    const safeNameMd = escapeDiscordMarkdown(String(after.name), 32);

    if (!before.selected && after.selected) {
        const selectedStr = String(after.selected);
        const safeSelectedMd = escapeDiscordMarkdown(selectedStr, 120);
        title = "Commander Locked In! 🔒";
        body = hideInfo ? `${after.name} has locked in a mysterious Commander!` : `${after.name} has chosen ${selectedStr}!`;

        const firstCmdr = selectedStr.split(" // ")[0].trim();
        const edhrecSlug = firstCmdr.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const edhrecLink = `https://edhrec.com/commanders/${edhrecSlug}`;
        const discordMsg = hideInfo ? `🔒 **${safeNameMd}** has locked in a mysterious Commander!` : `🔒 **${safeNameMd}** has chosen **${safeSelectedMd}**!\n${edhrecLink}`;
        await sendDiscordWebhook(roomId, discordMsg);

        if (allLocked) {
            const revealMsg = `🎉 **${isBlind ? "All Commanders Revealed!" : "All Commanders Locked In!"}** 🎉\n${isBlind ? "The Blind Draft is complete! The board is now revealed." : "Everyone has chosen their commanders. Time to brew!"}\nhttps://edhchallenge.com/?room=${roomId}`;
            await sendDiscordWebhook(roomId, revealMsg);

            title = isBlind ? "All Commanders Revealed! 🎭" : "Draft Phase Complete! 🎉";
            body = isBlind ? "The Blind Draft is over! Check the board to see the matchups." : "Everyone has locked in their commanders.";
        }
    } else if (after.deck) {
        const maxBudget = roomData.settings?.deckBudget !== undefined ? parseFloat(roomData.settings?.deckBudget) : 50;

        const beforePrice = before.lockedDeckPrice !== undefined ? before.lockedDeckPrice : (before.deckPrice || 0);
        const afterPrice = after.lockedDeckPrice !== undefined ? after.lockedDeckPrice : (after.deckPrice || 0);

        const wasReady = before.deck && before.isLegal && (maxBudget === 0 || beforePrice <= maxBudget);
        const isReady = after.isLegal && (maxBudget === 0 || afterPrice <= maxBudget);

        const normalizedDeckUrl = normalizeSafeHttpsUrl(after.deck, ALLOWED_DISCORD_DECK_HOSTS);
        const safeDeckUrl = normalizedDeckUrl ? `<${normalizedDeckUrl}>` : "(Invalid deck URL)";
        const deckLinkDisplay = hideInfo ? "*(Deck link hidden until all players lock in their commanders!)*" : safeDeckUrl;

        if (!wasReady && isReady) {
            title = "Ready for Battle! ✅";
            body = `${after.name}'s deck is fully legal and under budget!`;
            await sendDiscordWebhook(roomId, `✅ **${safeNameMd}**'s deck is fully legal, under budget, and **Ready for Battle**!\n${deckLinkDisplay}`);
        } else if (!before.deck && after.deck && !isReady) {
            title = "Deck Sealed! 🛡️";
            body = `${after.name} has submitted a deck link.`;
            await sendDiscordWebhook(roomId, `🛡️ **${safeNameMd}** has sealed their deck!\n${deckLinkDisplay}`);
        }
    }

    if (title && body) {
        return sendRoomNotification(roomId, {
            title, body, url: `/?room=${roomId}`
        }, after.uid);
    }
});

exports.notifyBattleScheduled = onValueWritten({ ref: "/rooms/{roomId}/meetup", instance: "commander-challenge-default-rtdb", region: "europe-west1" }, async (event) => {
    const roomId = event.params?.roomId;
    if (!ROOM_ID_RE.test(roomId || "")) return;

    const before = event.data.before.val();
    const after = event.data.after.val();

    if (!after) return;

    if (!before || before.date !== after.date) {
        const dateObj = new Date(after.date);
        const dateStr = dateObj.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
        const safeFormat = escapeDiscordMarkdown(String(after.format || "Commander"), 60);
        const safePrize = escapeDiscordMarkdown(String(after.prize || "Glory"), 80);
        const safeLocation = after.location ? escapeDiscordMarkdown(String(after.location), 80) : "";

        let discordMsg = `📅 **Battle Scheduled!**\n**Date:** ${dateStr}\n**Format:** ${safeFormat}\n**Prize:** ${safePrize}`;
        if (safeLocation) discordMsg += `\n**Location:** ${safeLocation}`;
        await sendDiscordWebhook(roomId, discordMsg);

        return sendRoomNotification(roomId, {
            title: "Battle Scheduled! 📅",
            body: `A match is set for ${dateStr}. Format: ${safeFormat}`,
            url: `/?room=${roomId}`
        });
    }

    if (before && after && before.date === after.date) {
        const beforeCant = before.cantMakeIt || {};
        const afterCant = after.cantMakeIt || {};
        const allKeys = new Set([...Object.keys(beforeCant), ...Object.keys(afterCant)]);

        for (const playerId of allKeys) {
            if (!SAFE_ID_RE.test(playerId) || RESERVED_PROTO_KEYS.has(playerId)) continue;
            const wasCantMakeIt = Object.hasOwn(beforeCant, playerId) ? beforeCant[playerId] : undefined;
            const isCantMakeIt = Object.hasOwn(afterCant, playerId) ? afterCant[playerId] : undefined;
            if (wasCantMakeIt !== isCantMakeIt) {
                const playerSnap = await admin.database().ref(`rooms/${roomId}/players/${playerId}`).once("value");
                const pData = playerSnap.val();
                if (pData && pData.name) {
                    const safePName = escapeDiscordMarkdown(String(pData.name), 32);
                    if (!wasCantMakeIt && isCantMakeIt) {
                        await sendDiscordWebhook(roomId, `⚠️ **${safePName}** can no longer make the scheduled date!`);
                        await sendRoomNotification(roomId, {
                            title: "Battle Update ⚠️",
                            body: `${pData.name} can no longer make the scheduled date!`,
                            url: `/?room=${roomId}`
                        }, pData.uid);
                    } else if (wasCantMakeIt && !isCantMakeIt) {
                        await sendDiscordWebhook(roomId, `✅ **${safePName}** can make the scheduled date again!`);
                        await sendRoomNotification(roomId, {
                            title: "Battle Update ✅",
                            body: `${pData.name} can make the scheduled date again!`,
                            url: `/?room=${roomId}`
                        }, pData.uid);
                    }
                }
            }
        }
    }
});

exports.notifyWinnerDeclared = onValueCreated({ ref: "/rooms/{roomId}/history/{historyId}", instance: "commander-challenge-default-rtdb", region: "europe-west1" }, async (event) => {
    const roomId = event.params?.roomId;
    if (!ROOM_ID_RE.test(roomId || "")) return;

    const history = event.data.val();
    if (!history || typeof history.commander !== "string" || typeof history.winnerName !== "string") {
        return;
    }

    const edhrecSlug = history.commander.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const edhrecLink = `https://edhrec.com/commanders/${edhrecSlug}`;
    const safeWinner = escapeDiscordMarkdown(history.winnerName, 40);
    const safeCommander = escapeDiscordMarkdown(history.commander, 120);
    await sendDiscordWebhook(roomId, `🏆 **${safeWinner}** has claimed victory with **${safeCommander}**!\n${edhrecLink}\nCongratulations to the champion!`);

    return sendRoomNotification(roomId, {
        title: "Winner Declared! 🏆",
        body: `${history.winnerName} has claimed victory with ${history.commander}!`,
        url: `/?room=${roomId}`
    });
});

exports.adminClearTokens = onCall({ cors: getAllowedOrigins() }, async (request) => {
    await verifyIsAdmin(request.auth);

    const targetUid = request.data?.targetUid;
    assertValidSafeId(targetUid, "targetUid");

    await admin.database().ref(`users/${targetUid}/fcmTokens`).remove();
    return { success: true };
});

exports.getDeckPrice = onCall({ cors: getAllowedOrigins(), timeoutSeconds: 60, memory: "256MiB" }, async (request) => {
    if (!request.auth || !request.auth.uid) {
        throw new HttpsError("unauthenticated", "Not authenticated.");
    }
    const rate = checkRateLimit(`price:${request.auth.uid}`, 30, 60 * 1000);
    if (!rate.allowed) {
        throw new HttpsError("resource-exhausted", "Rate limit exceeded. Please wait a moment.");
    }

    const { deckUrl } = request.data || {};
    if (typeof deckUrl !== "string" || !deckUrl.trim() || deckUrl.length > 500) {
        throw new HttpsError("invalid-argument", "A valid 'deckUrl' string is required.");
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(deckUrl.trim());
    } catch (_) {
        throw new HttpsError("invalid-argument", "Invalid deck URL.");
    }
    if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
        throw new HttpsError("invalid-argument", "Only HTTPS deck URLs without credentials are supported.");
    }

    const host = parsedUrl.hostname.toLowerCase();
    const isArchidekt = host === "archidekt.com" || host === "www.archidekt.com";
    const isMoxfield = host === "moxfield.com" || host === "www.moxfield.com";
    if (!isArchidekt && !isMoxfield) {
        throw new HttpsError("invalid-argument", "Only Moxfield and Archidekt URLs are supported.");
    }

    try {
        if (isArchidekt) {
            const archMatch = parsedUrl.pathname.match(/^\/(?:api\/)?decks\/(\d{1,12})(?:\/|$)/);
            const deckId = archMatch ? archMatch[1] : null;
            if (!deckId) throw new HttpsError("invalid-argument", "Invalid Archidekt URL.");

            const response = await fetchWithRetry(`https://archidekt.com/api/decks/${deckId}/`, {
                headers: {
                    ...DEFAULT_HEADERS,
                    "Referer": "https://archidekt.com/"
                },
                timeoutMs: 8000
            }, 2);
            if (!response.ok) {
                if (response.status === 404) throw new HttpsError("not-found", "Archidekt deck not found. Ensure it is public.");
                if (response.status === 429) throw new HttpsError("resource-exhausted", "Archidekt rate limit reached. Please wait a moment.");
                throw new HttpsError("internal", "Failed to fetch deck data from Archidekt.");
            }
            return await response.json();
        }

        if (isMoxfield) {
            const moxMatch = parsedUrl.pathname.match(/^\/decks\/([A-Za-z0-9_-]{4,64})(?:\/|$)/);
            const deckId = moxMatch ? moxMatch[1] : null;
            if (!deckId) throw new HttpsError("invalid-argument", "Invalid Moxfield URL.");

            const response = await fetchWithRetry(`https://api.moxfield.com/v2/decks/all/${deckId}`, {
                headers: {
                    ...DEFAULT_HEADERS,
                    "Referer": "https://www.moxfield.com/"
                },
                timeoutMs: 8000
            }, 2);
            if (!response.ok) {
                if (response.status === 403) throw new HttpsError("permission-denied", "Moxfield blocked automated access (Cloudflare). Use \"Paste Decklist Text\" to import.");
                if (response.status === 404) throw new HttpsError("not-found", "Moxfield deck not found. Ensure it is public.");
                throw new HttpsError("internal", "Failed to fetch deck data from Moxfield.");
            }
            return await response.json();
        }
    } catch (error) {
        if (error instanceof HttpsError) throw error;
        console.error("Deck price fetch error:", error);
        throw new HttpsError("internal", "Failed to fetch deck data from the source API.");
    }

    throw new HttpsError("unknown", "Could not process the provided URL.");
});

// ==================== ARCHIDEKT COMPARATOR & COLLECTION TOOLS ====================
const archidekt = require("./archidekt.js");
exports.shortenUrl = archidekt.shortenUrl;
exports.getSets = archidekt.getSets;
exports.checkSetProgress = archidekt.checkSetProgress;
exports.getCollectionInsights = archidekt.getCollectionInsights;
exports.compareDecks = archidekt.compareDecks;
exports.getDeckName = archidekt.getDeckName;
exports.suggestImprovements = archidekt.suggestImprovements;
exports.searchCommanderDecks = archidekt.searchCommanderDecks;
exports.summarizeMatch = archidekt.summarizeMatch;
exports.recommendCardsFromEnteredDecks = archidekt.recommendCardsFromEnteredDecks;

// ==================== HEADLESS FORGE MATCH SIMULATION PROXY ====================
exports.simulateStream = onRequest({ cors: false, timeoutSeconds: 300, memory: "256MiB" }, async (req, res) => {
    if (!applyCors(req, res, ["POST", "OPTIONS"])) return;

    let decoded;
    try {
        decoded = await verifyBearerToken(req, admin, { allowAnonymous: false, checkRevoked: true });
    } catch (err) {
        if (err instanceof HttpError) {
            return res.status(err.statusCode).json({ error: err.publicMessage });
        }
        return res.status(401).json({ error: "Authentication required." });
    }

    const rate = checkRateLimit(`sim:${decoded.uid}`, 12, 5 * 60 * 1000);
    if (!rate.allowed) {
        return res.status(429).json({ error: "Too many simulation requests. Please wait a few minutes." });
    }

    const body = req.body;
    if (!isPlainObject(body)) {
        return res.status(400).json({ error: "Invalid simulation request payload." });
    }

    let serializedLength = 0;
    try {
        serializedLength = Buffer.byteLength(JSON.stringify(body), "utf8");
    } catch (_) {
        return res.status(400).json({ error: "Invalid JSON payload." });
    }
    if (serializedLength > 262144) {
        return res.status(413).json({ error: "Simulation payload exceeds 256 KB limit." });
    }

    const games = body.games !== undefined ? Number(body.games) : 1;
    if (!Number.isInteger(games) || games !== 1) {
        return res.status(400).json({ error: "Invalid 'games' parameter (must be 1)." });
    }

    if (!Array.isArray(body.decks) || body.decks.length < 2 || body.decks.length > 4) {
        return res.status(400).json({ error: "Simulation requires between 2 and 4 decks." });
    }

    const sanitizedDecks = [];
    for (let i = 0; i < body.decks.length; i++) {
        const d = body.decks[i];
        if (!isPlainObject(d)) {
            return res.status(400).json({ error: `Invalid deck entry at index ${i}.` });
        }
        if (typeof d.name !== "string" || !d.name.trim() || d.name.trim().length > 64) {
            return res.status(400).json({ error: `Invalid deck name at index ${i}.` });
        }
        if (d.commander !== undefined && d.commander !== null && (typeof d.commander !== "string" || d.commander.length > 120)) {
            return res.status(400).json({ error: `Invalid commander at index ${i}.` });
        }
        if (typeof d.deckContent !== "string" || !d.deckContent.trim() || d.deckContent.length > 20000) {
            return res.status(400).json({ error: `Invalid deckContent at index ${i}.` });
        }
        sanitizedDecks.push({
            name: d.name.replace(/[\x00-\x1F\x7F]/g, "").trim(),
            commander: d.commander ? d.commander.replace(/[\x00-\x1F\x7F]/g, "").trim() : "",
            deckContent: d.deckContent
        });
    }

    const forgeHost = process.env.FORGE_SIM_HOST;
    if (!forgeHost || !/^[A-Za-z0-9.-]{1,253}$/.test(forgeHost)) {
        console.error("[simulateStream] FORGE_SIM_HOST is not configured or invalid.");
        return res.status(503).json({ error: "Simulation service is not configured." });
    }

    const currentActive = activeSimulations.get(decoded.uid) || 0;
    if (currentActive >= 2) {
        return res.status(429).json({ error: "Maximum concurrent simulations reached for your account." });
    }
    activeSimulations.set(decoded.uid, currentActive + 1);

    let cleanedUp = false;
    const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        const count = activeSimulations.get(decoded.uid) || 1;
        if (count <= 1) activeSimulations.delete(decoded.uid);
        else activeSimulations.set(decoded.uid, count - 1);
    };

    res.set("Content-Type", "text/event-stream");
    res.set("Cache-Control", "no-cache");
    res.set("Connection", "keep-alive");
    res.set("X-Accel-Buffering", "no");
    if (res.flushHeaders) res.flushHeaders();

    const postData = JSON.stringify({
        format: "Commander",
        games: 1,
        decks: sanitizedDecks
    });

    const useHttps = process.env.FORGE_SIM_PROTOCOL === "https";
    const transport = useHttps ? https : http;
    const defaultPort = useHttps ? "443" : "8080";
    const port = clampInt(process.env.FORGE_SIM_PORT || defaultPort, 1, 65535, 8080);

    const headers = {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(postData)
    };
    if (process.env.FORGE_SIM_SECRET) {
        headers["X-Forge-Secret"] = process.env.FORGE_SIM_SECRET;
    }

    const proxyReq = transport.request({
        hostname: forgeHost,
        port,
        path: "/api/simulate/stream",
        method: "POST",
        headers,
        timeout: 280000
    }, (proxyRes) => {
        proxyRes.on("data", (chunk) => {
            res.write(chunk);
            if (res.flush) res.flush();
        });
        proxyRes.on("end", () => {
            cleanup();
            res.end();
        });
        proxyRes.on("error", (err) => {
            console.error("Error reading from Forge simulation stream:", err.message);
            cleanup();
            res.write(`data: ${JSON.stringify({ type: "error", message: "Simulation engine connection error." })}\n\n`);
            res.end();
        });
    });

    res.on("close", () => {
        cleanup();
        if (typeof proxyReq.destroy === "function") proxyReq.destroy();
    });

    proxyReq.on("error", (err) => {
        console.error("Error proxying to Forge simulation engine:", err.message);
        cleanup();
        res.write(`data: ${JSON.stringify({ type: "error", message: "Simulation engine connection error." })}\n\n`);
        res.end();
    });

    proxyReq.on("timeout", () => {
        cleanup();
        if (typeof proxyReq.destroy === "function") proxyReq.destroy();
        res.write(`data: ${JSON.stringify({ type: "error", message: "Simulation request timed out." })}\n\n`);
        res.end();
    });

    proxyReq.write(postData);
    proxyReq.end();
});


