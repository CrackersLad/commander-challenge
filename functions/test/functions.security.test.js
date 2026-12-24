const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const EventEmitter = require("events");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { createTestHarness } = require("./test-harness.js");

// Initialize offline test harness BEFORE requiring Cloud Functions modules
const harness = createTestHarness();
process.env.FUNCTIONS_EMULATOR = "false";

const httpSec = require("../http.js");
const setsMod = require("../sets.js");
const insightsMod = require("../insights.js");
const archidektMod = require("../archidekt.js");
const funcs = require("../index.js");

function makeAuthCtx(uid, provider = "google.com", extraToken = {}) {
    return {
        uid,
        token: {
            auth_time: Math.floor(Date.now() / 1000) - 60,
            email_verified: true,
            firebase: { sign_in_provider: provider },
            ...extraToken
        }
    };
}

function registerUserAndToken(tokenStr, uid, provider = "google.com", opts = {}) {
    const authTime = opts.authTime ?? Math.floor(Date.now() / 1000) - 60;
    const claims = {
        uid,
        auth_time: authTime,
        email_verified: opts.emailVerified !== undefined ? opts.emailVerified : true,
        firebase: { sign_in_provider: provider }
    };
    harness.tokens.set(tokenStr, {
        revoked: Boolean(opts.tokenRevoked),
        claims
    });
    harness.users.set(uid, {
        uid,
        disabled: Boolean(opts.disabled),
        tokensValidAfterTime: opts.tokensValidAfterTime || null,
        providerData: provider === "anonymous" ? [] : [{ providerId: provider }]
    });
}

describe("Milestone 2 Cloud Functions Security Hardening", () => {
    let savedEnv;

    beforeEach(() => {
        savedEnv = { ...process.env };
        process.env.FUNCTIONS_EMULATOR = "false";
        delete process.env.FORGE_SIM_HOST;
        delete process.env.GEMINI_API_KEY;
        delete process.env.FEEDBACK_WEBHOOK_URL;
        httpSec.resetRateLimits();
        archidektMod._internals.collectionRefreshCooldowns.clear();
        harness.resetAll();
    });

    afterEach(() => {
        process.env = savedEnv;
    });

    describe("F-CF-01: Host Verification, Draft Bounds & Room/Blind Callables", () => {
        it("createRoom -> joinRoom -> getMyRooms permitted lifecycle & member isolation", async () => {
            const createRoom = harness.fft.wrap(funcs.createRoom);
            const joinRoom = harness.fft.wrap(funcs.joinRoom);
            const getMyRooms = harness.fft.wrap(funcs.getMyRooms);

            await assert.rejects(
                () => createRoom({ data: { player: { name: "Anon" } }, auth: undefined }),
                (err) => err.code === "unauthenticated"
            );

            await assert.rejects(
                () => createRoom({ data: { roomId: "../bad", player: { name: "Host" } }, auth: makeAuthCtx("host_1") }),
                (err) => err.code === "invalid-argument"
            );

            const created = await createRoom({
                data: {
                    roomId: "ROOM1",
                    settings: { draftMode: "commander_draft", draftFormat: "async_draft", blindDraft: true, malicious: "drop" },
                    player: { name: "HostPlayer", avatar: "https://edhchallenge.com/a.png" }
                },
                auth: makeAuthCtx("host_1")
            });
            assert.equal(created.success, true);
            assert.equal(created.roomId, "ROOM1");
            assert.equal(harness.db.root.rooms.ROOM1.hostUid, "host_1");
            assert.equal(harness.db.root.rooms.ROOM1.memberUids.host_1, true);
            assert.equal(harness.db.root.rooms.ROOM1.settings.malicious, undefined);

            const joined = await joinRoom({
                data: { roomId: "ROOM1", player: { name: "HostPlayer" } }, // same display name, different UID!
                auth: makeAuthCtx("guest_2", "anonymous")
            });
            assert.equal(joined.success, true);
            assert.equal(joined.isHost, false);
            assert.equal(joined.playerId, "guest_2");
            assert.equal(harness.db.root.rooms.ROOM1.players.guest_2.isHost, false);

            // Seed a stale room ID in joinedRooms and ensure getMyRooms prunes it
            harness.db.root.users.guest_2.joinedRooms.DEAD99 = true;
            const myRooms = await getMyRooms({ data: {}, auth: makeAuthCtx("guest_2", "anonymous") });
            assert.equal(myRooms.rooms.length, 1);
            assert.equal(myRooms.rooms[0].code, "ROOM1");
            assert.equal(myRooms.rooms[0].isHost, false);
        });

        it("verifyIsHost ignores forged players/*/isHost and rejects path traversal", async () => {
            harness.resetAll({
                rooms: {
                    ROOM1: {
                        hostUid: "real_host",
                        memberUids: { real_host: true, attacker_uid: true },
                        settings: { status: "waiting", createdAt: 1000 },
                        players: {
                            real_host: { uid: "real_host", name: "RealHost", isHost: true },
                            attacker_uid: { uid: "attacker_uid", name: "Attacker", isHost: true } // forged!
                        }
                    }
                }
            });

            const kick = harness.fft.wrap(funcs.hostKickPlayer);
            const reset = harness.fft.wrap(funcs.hostResetLobby);
            const declare = harness.fft.wrap(funcs.hostDeclareWinner);
            const setWebhook = harness.fft.wrap(funcs.hostSetWebhook);

            // Attacker with forged players/*/isHost = true MUST be rejected
            await assert.rejects(
                () => kick({ data: { roomId: "ROOM1", targetId: "real_host" }, auth: makeAuthCtx("attacker_uid") }),
                (err) => err.code === "permission-denied"
            );
            await assert.rejects(
                () => reset({ data: { roomId: "ROOM1" }, auth: makeAuthCtx("attacker_uid") }),
                (err) => err.code === "permission-denied"
            );
            await assert.rejects(
                () => declare({ data: { roomId: "ROOM1", winnerId: "attacker_uid" }, auth: makeAuthCtx("attacker_uid") }),
                (err) => err.code === "permission-denied"
            );
            await assert.rejects(
                () => setWebhook({ data: { roomId: "ROOM1", url: "https://discord.com/api/webhooks/123456/abcdef" }, auth: makeAuthCtx("attacker_uid") }),
                (err) => err.code === "permission-denied"
            );

            // Path traversal IDs rejected
            await assert.rejects(
                () => kick({ data: { roomId: "../ROOM1", targetId: "attacker_uid" }, auth: makeAuthCtx("real_host") }),
                (err) => err.code === "invalid-argument"
            );
            await assert.rejects(
                () => kick({ data: { roomId: "ROOM1", targetId: "attacker/../../users" }, auth: makeAuthCtx("real_host") }),
                (err) => err.code === "invalid-argument"
            );

            // Real host can kick attacker and clean up memberUids, room_secret_picks, joinedRooms
            harness.db.root.room_secret_picks = { ROOM1: { attacker_uid: { selected: "Sol Ring" } } };
            harness.db.root.users = { attacker_uid: { joinedRooms: { ROOM1: true } } };
            const res = await kick({ data: { roomId: "ROOM1", targetId: "attacker_uid" }, auth: makeAuthCtx("real_host") });
            assert.equal(res.success, true);
            assert.equal(harness.db.root.rooms.ROOM1.players.attacker_uid, undefined);
            assert.equal(harness.db.root.rooms.ROOM1.memberUids.attacker_uid, undefined);
            assert.equal(harness.db.root.room_secret_picks?.ROOM1?.attacker_uid, undefined);
            assert.equal(harness.db.root.rooms.ROOM1.secretPicks, undefined);
            assert.equal(harness.db.root.users.attacker_uid.joinedRooms?.ROOM1, undefined);
        });

        it("hostStartInteractiveDraft strips injected keys, preserves createdAt, clamps bounds & rejects invalid formats", async () => {
            harness.resetAll({
                global_archives: {
                    cards: Array.from({ length: 40 }, (_, i) => ({
                        name: `Commander ${i}`,
                        image1: `https://cards.scryfall.io/${i}.jpg`,
                        prices: { usd: 1, eur: 1 },
                        rank_edhrec: 100 + i,
                        color_identity: ["U"],
                        isPartner: false,
                        scryfall_uri: `https://scryfall.com/card/${i}`
                    }))
                },
                rooms: {
                    ROOM2: {
                        hostUid: "host_2",
                        memberUids: { host_2: true, p2: true },
                        settings: { createdAt: 1234567890, status: "waiting" },
                        players: {
                            host_2: { uid: "host_2", name: "Host", isHost: true },
                            p2: { uid: "p2", name: "P2", isHost: false }
                        }
                    }
                }
            });

            const startDraft = harness.fft.wrap(funcs.hostStartInteractiveDraft);

            // Reject unsupported draftFormat
            await assert.rejects(
                () => startDraft({
                    data: { roomId: "ROOM2", settings: { draftMode: "commander_draft", draftFormat: "evil_mode" } },
                    auth: makeAuthCtx("host_2")
                }),
                (err) => err.code === "invalid-argument"
            );

            // Reject invalid draftSet
            await assert.rejects(
                () => startDraft({
                    data: { roomId: "ROOM2", settings: { draftMode: "set_draft", draftFormat: "async_draft", draftSet: "dsk;DROP" } },
                    auth: makeAuthCtx("host_2")
                }),
                (err) => err.code === "invalid-argument"
            );

            // Oversized numOptions/packsPerPlayer clamped, unknown keys stripped, createdAt preserved
            const res = await startDraft({
                data: {
                    roomId: "ROOM2",
                    settings: {
                        draftMode: "commander_draft",
                        draftFormat: "snake_draft",
                        numOptions: 999,
                        packsPerPlayer: 999,
                        packSize: 999,
                        snakePoolSize: 999,
                        injectedAdminFlag: true,
                        createdAt: 1
                    }
                },
                auth: makeAuthCtx("host_2")
            });
            assert.equal(res.success, true);
            const savedSettings = harness.db.root.rooms.ROOM2.settings;
            assert.equal(savedSettings.createdAt, 1234567890);
            assert.equal(savedSettings.numOptions, 10);
            assert.equal(savedSettings.packsPerPlayer, 6);
            assert.equal(savedSettings.packSize, 20);
            assert.equal(savedSettings.snakePoolSize, 30);
            assert.equal(savedSettings.injectedAdminFlag, undefined);
            assert.equal(savedSettings.status, "rolling");
        });

        it("hostSetWebhook/hostGetWebhook, hostRefreshRoomPrices (9 fields), and blind draft isolation", async () => {
            harness.resetAll({
                rooms: {
                    BLIND1: {
                        hostUid: "h1",
                        memberUids: { h1: true, p2: true },
                        settings: { status: "rolling", blindDraft: true, createdAt: 5000 },
                        players: {
                            h1: { uid: "h1", name: "Host", isHost: true },
                            p2: { uid: "p2", name: "Player2", isHost: false }
                        }
                    }
                }
            });

            const setWh = harness.fft.wrap(funcs.hostSetWebhook);
            const getWh = harness.fft.wrap(funcs.hostGetWebhook);
            const refreshPrices = harness.fft.wrap(funcs.hostRefreshRoomPrices);
            const submitBlind = harness.fft.wrap(funcs.submitBlindPick);
            const revealBlind = harness.fft.wrap(funcs.revealBlindPicks);

            await assert.rejects(
                () => setWh({ data: { roomId: "BLIND1", url: "https://evil.com/hook" }, auth: makeAuthCtx("h1") }),
                (err) => err.code === "invalid-argument"
            );
            await setWh({ data: { roomId: "BLIND1", url: "https://discord.com/api/webhooks/123456789/validToken_123" }, auth: makeAuthCtx("h1") });
            const whRes = await getWh({ data: { roomId: "BLIND1" }, auth: makeAuthCtx("h1") });
            assert.equal(whRes.url, "https://discord.com/api/webhooks/123456789/validToken_123");

            await refreshPrices({
                data: {
                    roomId: "BLIND1",
                    priceUpdates: {
                        p2: {
                            deckPrice: 42.5,
                            lockedDeckPrice: 42.5,
                            deckBracket: 2,
                            wotcBracket: 3,
                            isLegal: true,
                            deckSize: 100,
                            deckSalt: 12.3,
                            legalityViolations: [],
                            image: "https://cards.scryfall.io/art.jpg"
                        }
                    }
                },
                auth: makeAuthCtx("h1")
            });
            assert.equal(harness.db.root.rooms.BLIND1.players.p2.deckPrice, 42.5);
            assert.equal(harness.db.root.rooms.BLIND1.players.p2.wotcBracket, 3);

            // Blind pick 1 -> stored only in room_secret_picks, NOT on rooms/BLIND1/secretPicks or players/h1/selected
            const pick1 = await submitBlind({
                data: { roomId: "BLIND1", pickData: { selected: "Atraxa", image: "https://cards.scryfall.io/atraxa.jpg", color_identity: ["W", "U", "B", "G"] } },
                auth: makeAuthCtx("h1")
            });
            assert.equal(pick1.revealed, false);
            assert.equal(harness.db.root.rooms.BLIND1.players.h1.selected, undefined);
            assert.equal(harness.db.root.rooms.BLIND1.players.h1.blindLocked, true);
            assert.equal(harness.db.root.rooms.BLIND1.secretPicks, undefined);
            assert.equal(harness.db.root.room_secret_picks.BLIND1.h1.selected, "Atraxa");

            // Non-host cannot trigger revealBlindPicks
            await assert.rejects(
                () => revealBlind({ data: { roomId: "BLIND1" }, auth: makeAuthCtx("p2") }),
                (err) => err.code === "permission-denied"
            );

            // Blind pick 2 -> all locked -> auto-reveals and clears room_secret_picks
            const pick2 = await submitBlind({
                data: { roomId: "BLIND1", pickData: { selected: "Krenko", color_identity: ["R"] } },
                auth: makeAuthCtx("p2")
            });
            assert.equal(pick2.revealed, true);
            assert.equal(harness.db.root.rooms.BLIND1.players.h1.selected, "Atraxa");
            assert.equal(harness.db.root.rooms.BLIND1.players.p2.selected, "Krenko");
            assert.equal(harness.db.root.rooms.BLIND1.settings.revealed, true);
            assert.equal(harness.db.root.rooms.BLIND1.secretPicks, undefined);
            assert.equal(harness.db.root.room_secret_picks?.BLIND1, undefined);
        });
    });

    describe("F-CF-02: Admin Auth Hardening & Data Redaction", () => {
        it("rejects anonymous, unverified password, disabled, revoked, and non-admin callers; redacts getAdminData", async () => {
            harness.resetAll({
                admins: { admin_uid: true },
                users: {
                    admin_uid: {
                        profile: { nickname: "Admin" },
                        stats: { wins: 5, win_history: { a: 1 } },
                        fcmTokens: { "SECRET_FCM_TOKEN_ABC123": "web", "SECRET_FCM_TOKEN_XYZ": "android" },
                        tradeBinder: [{ name: "Black Lotus" }],
                        collectionPrefs: { apiKey: "secret" },
                        joinedRooms: { ROOM1: true }
                    }
                },
                room_secret_picks: {
                    ROOM1: { admin_uid: { selected: "Hidden" } }
                },
                rooms: {
                    ROOM1: {
                        hostUid: "admin_uid",
                        settings: { createdAt: 1000, status: "waiting", draftMode: "commander_draft", draftFormat: "async_draft" },
                        players: { admin_uid: { name: "Admin", isHost: true, uid: "admin_uid" } },
                        activeDraft: { pool: [] },
                        history: { h1: {} }
                    }
                }
            });

            registerUserAndToken("tok_admin_123456", "admin_uid", "google.com");
            registerUserAndToken("tok_anon_admin_123", "admin_uid", "anonymous");
            registerUserAndToken("tok_normal_12345", "normal_uid", "google.com");
            registerUserAndToken("tok_disabled_123", "disabled_uid", "google.com", { disabled: true });
            harness.db.root.admins.disabled_uid = true;
            harness.db.root.admins.revoked_uid = true;
            const revokedAt = new Date(Date.now() + 60_000).toISOString();
            registerUserAndToken("tok_revoked_1234", "revoked_uid", "google.com", {
                tokensValidAfterTime: revokedAt,
                authTime: Math.floor(Date.now() / 1000) - 10
            });

            const getAdminData = harness.fft.wrap(funcs.getAdminData);
            const checkAdminStatus = harness.fft.wrap(funcs.checkAdminStatus);
            const adminDeleteRoom = harness.fft.wrap(funcs.adminDeleteRoom);
            const adminTestPing = harness.fft.wrap(funcs.adminTestPing);

            await assert.rejects(
                () => getAdminData({ data: {}, auth: makeAuthCtx("admin_uid", "anonymous") }),
                (err) => err.code === "permission-denied"
            );
            await assert.rejects(
                () => getAdminData({ data: {}, auth: makeAuthCtx("admin_uid", "password", { email_verified: false }) }),
                (err) => err.code === "permission-denied"
            );
            await assert.rejects(
                () => getAdminData({ data: {}, auth: makeAuthCtx("disabled_uid", "google.com") }),
                (err) => err.code === "permission-denied"
            );
            await assert.rejects(
                () => getAdminData({ data: {}, auth: makeAuthCtx("revoked_uid", "google.com", { auth_time: Math.floor(Date.now() / 1000) - 10 }) }),
                (err) => err.code === "unauthenticated"
            );
            await assert.rejects(
                () => getAdminData({ data: {}, auth: makeAuthCtx("normal_uid", "google.com") }),
                (err) => err.code === "permission-denied"
            );

            const anonStatus = await checkAdminStatus({ data: {}, auth: makeAuthCtx("admin_uid", "anonymous") });
            assert.equal(anonStatus.isAdmin, false);

            const adminResult = await getAdminData({ data: {}, auth: makeAuthCtx("admin_uid", "google.com") });
            const serialized = JSON.stringify(adminResult);
            assert.equal(serialized.includes("SECRET_FCM_TOKEN_ABC123"), false);
            assert.equal(serialized.includes("SECRET_FCM_TOKEN_XYZ"), false);
            assert.equal(serialized.includes("Black Lotus"), false);
            assert.equal(adminResult.users.admin_uid.hasPushTokens, true);
            assert.deepEqual(adminResult.users.admin_uid.pushPlatforms, ["web", "android"]);
            assert.equal(adminResult.rooms.ROOM1.secretPicks, undefined);
            assert.equal(adminResult.rooms.ROOM1.activeDraft, undefined);

            await assert.rejects(
                () => adminDeleteRoom({ data: { roomId: "../users" }, auth: makeAuthCtx("admin_uid", "google.com") }),
                (err) => err.code === "invalid-argument"
            );

            // adminTestPing sanitizes FCM error
            await assert.rejects(
                () => adminTestPing({ data: { targetUid: "nonexistent_uid" }, auth: makeAuthCtx("admin_uid", "google.com") }),
                (err) => err.code === "internal" && err.message === "Failed to send test push notification."
            );
        });
    });

    describe("F-CF-03: simulateStream, suggestImprovements & summarizeMatch", () => {
        it("simulateStream enforces auth, non-anonymous, method, schema, FORGE_SIM_HOST 503, and sanitizes SSE errors", async () => {
            registerUserAndToken("tok_user_123456", "u1", "google.com");
            registerUserAndToken("tok_anon_123456", "a1", "anonymous");
            registerUserAndToken("tok_revoked_1234", "u2", "google.com", { tokenRevoked: true });

            // 405 GET
            const getRes = await harness.invokeHttp(funcs.simulateStream, {
                method: "GET",
                headers: { origin: "https://edhchallenge.com" }
            });
            assert.equal(getRes.status, 405);

            // 401 missing / revoked token
            const noAuthRes = await harness.invokeHttp(funcs.simulateStream, { method: "POST", body: {} });
            assert.equal(noAuthRes.status, 401);
            const revRes = await harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_revoked_1234" },
                body: {}
            });
            assert.equal(revRes.status, 401);

            // 403 anonymous
            const anonRes = await harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_123456" },
                body: {}
            });
            assert.equal(anonRes.status, 403);

            // 400 invalid body
            const badBodyRes = await harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_user_123456" },
                body: { games: 10, decks: [{ name: "A", deckContent: "1 Sol Ring" }] }
            });
            assert.equal(badBodyRes.status, 400);

            const validBody = {
                format: "Commander",
                games: 1,
                decks: [
                    { name: "Deck A", commander: "Krenko", deckContent: "1 Krenko, Mob Boss" },
                    { name: "Deck B", commander: "Atraxa", deckContent: "1 Atraxa" }
                ]
            };

            // 503 when FORGE_SIM_HOST is not set (before SSE headers!)
            const unconfRes = await harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_user_123456" },
                body: validBody
            });
            assert.equal(unconfRes.status, 503);
            assert.equal(unconfRes.body.error, "Simulation service is not configured.");

            // Configured FORGE_SIM_HOST -> error sanitized on connection error
            process.env.FORGE_SIM_HOST = "forge.internal.local";
            harness.setHttpStubHandler((opts, cb) => {
                const reqEmitter = new EventEmitter();
                reqEmitter.write = () => {};
                reqEmitter.destroy = () => {};
                reqEmitter.end = () => {
                    process.nextTick(() => reqEmitter.emit("error", new Error("connect ECONNREFUSED 10.20.30.40:8080")));
                };
                return reqEmitter;
            });

            const errStreamRes = await harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_user_123456" },
                body: validBody
            });
            assert.equal(errStreamRes.status, 200);
            assert.equal(errStreamRes.text.includes("10.20.30.40"), false);
            assert.equal(errStreamRes.text.includes("Simulation engine connection error."), true);
        });

        it("suggestImprovements & summarizeMatch enforce Bearer auth, block anon server key, allow BYOK, enforce schema & rate limits", async () => {
            registerUserAndToken("tok_user_123456", "u1", "google.com");
            registerUserAndToken("tok_anon_123456", "a1", "anonymous");
            process.env.GEMINI_API_KEY = "SERVER_SECRET_GEMINI_KEY_123456";

            const suggestHandler = archidektMod._handlers.createSuggestImprovementsHandler({
                fetchCommanderCommonCards: async () => ({ totalDecks: 0, rank: null, cards: new Map(), cardList: [] })
            });
            const summarizeHandler = archidektMod._handlers.createSummarizeMatchHandler();

            const validSuggestBody = {
                deck: { name: "Test Deck", cards: [{ name: "Sol Ring", typeLine: "Artifact", quantity: 1 }] },
                collection: [{ name: "Arcane Signet", typeLine: "Artifact", owned: 1, inDecks: 0 }],
                deckGoal: "Ramp"
            };

            // 401 unauthenticated
            assert.equal((await harness.invokeHttp(suggestHandler, { method: "POST", body: validSuggestBody })).status, 401);
            assert.equal((await harness.invokeHttp(summarizeHandler, { method: "POST", body: { winner: "A" } })).status, 401);

            // 403 anonymous without clientApiKey
            assert.equal((await harness.invokeHttp(suggestHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_123456" },
                body: validSuggestBody
            })).status, 403);
            assert.equal((await harness.invokeHttp(summarizeHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_123456" },
                body: { winner: "A" }
            })).status, 403);
            assert.equal(harness.geminiCalls.length, 0);

            // Anonymous WITH valid clientApiKey uses ONLY clientApiKey (never server key)
            const byokRes = await harness.invokeHttp(suggestHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_123456" },
                body: { ...validSuggestBody, apiKey: "USER_BYOK_KEY_1234567890" }
            });
            assert.equal(byokRes.status, 200);
            assert.equal(harness.geminiCalls[0].apiKey, "USER_BYOK_KEY_1234567890");

            // Invalid apiKey format -> 400
            assert.equal((await harness.invokeHttp(suggestHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_123456" },
                body: { ...validSuggestBody, apiKey: "bad" }
            })).status, 400);

            // Signed-in non-anonymous user with server GEMINI_API_KEY succeeds
            const sumRes = await harness.invokeHttp(summarizeHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_user_123456" },
                body: { game: 1, winner: "Alice", turns: 8, decks: [{ name: "Alice" }, { name: "Bob" }], matchLog: "Turn 1 Sol Ring" }
            });
            assert.equal(sumRes.status, 200);
            assert.equal(sumRes.body.success, true);

            // Non-string type confusion in summarizeMatch -> 400 (no TypeError)
            const typeConfRes = await harness.invokeHttp(summarizeHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_user_123456" },
                body: { winner: "Alice", matchLog: { bad: true } }
            });
            assert.equal(typeConfRes.status, 400);

            // Rapid second valid server-key call triggers 429 rate limit
            const rateLimitedRes = await harness.invokeHttp(summarizeHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_user_123456" },
                body: { game: 2, winner: "Bob", turns: 6, decks: [{ name: "Bob" }] }
            });
            assert.equal(rateLimitedRes.status, 429);
        });
    });

    describe("F-CF-04: shortenUrl Open Redirect, GET Fallthrough & Path Injection", () => {
        it("rejects GET creation fallthrough, invalid codes, open redirects, and X-Forwarded-Host spoofing", async () => {
            registerUserAndToken("tok_anon_123456", "a1", "anonymous");
            const shortenHandler = archidektMod._handlers.createShortenUrlHandler();

            // GET without code MUST return 400 and NEVER create a link
            const getFallthrough = await harness.invokeHttp(shortenHandler, {
                method: "GET",
                path: "/shortenUrl",
                query: { url: "https://evil.com/phish" }
            });
            assert.equal(getFallthrough.status, 400);
            assert.equal(harness.db.root.short_links, undefined);

            // Invalid lookupCode path traversal / multi-segment rejected
            assert.equal((await harness.invokeHttp(shortenHandler, { method: "GET", query: { code: "../users" } })).status, 400);
            assert.equal((await harness.invokeHttp(shortenHandler, { method: "GET", path: "/s/abc12/extra" })).status, 400);

            // Unauthenticated POST -> 401
            assert.equal((await harness.invokeHttp(shortenHandler, {
                method: "POST",
                body: { url: "https://edhchallenge.com/?tab=trade" }
            })).status, 401);

            // Disallowed schemes & hosts -> 400
            for (const badUrl of ["javascript:alert(1)", "data:text/html,<h1>x</h1>", "https://evil.com/phish", "https://user:pass@edhchallenge.com/"]) {
                const r = await harness.invokeHttp(shortenHandler, {
                    method: "POST",
                    headers: { authorization: "Bearer tok_anon_123456" },
                    body: { url: badUrl }
                });
                assert.equal(r.status, 400, `Expected 400 for ${badUrl}`);
            }

            // Valid POST ignores X-Forwarded-Host and stores in RTDB
            const okPost = await harness.invokeHttp(shortenHandler, {
                method: "POST",
                headers: {
                    authorization: "Bearer tok_anon_123456",
                    "x-forwarded-host": "evil-spoofed.com"
                },
                body: { url: "https://edhchallenge.com/?tab=trade#t=abc123" }
            });
            assert.equal(okPost.status, 200);
            assert.equal(okPost.body.shortUrl.startsWith("https://edhchallenge.com/"), true);
            assert.equal(okPost.body.shortUrl.includes("evil-spoofed.com"), false);

            // Resolve via /s/<code> and ?code=<code>&json=true
            const code = okPost.body.code;
            const getJson = await harness.invokeHttp(shortenHandler, { method: "GET", query: { code, json: "true" } });
            assert.equal(getJson.status, 200);
            assert.equal(getJson.body.targetUrl, "https://edhchallenge.com/?tab=trade#t=abc123");

            const getRedir = await harness.invokeHttp(shortenHandler, { method: "GET", path: `/s/${code}` });
            assert.equal(getRedir.status, 302);
            assert.equal(getRedir.redirectLocation, "https://edhchallenge.com/?tab=trade#t=abc123");

            // Poisoned legacy RTDB target URL blocked on GET
            harness.db.root.short_links.EVIL99 = { url: "javascript:alert(1)" };
            const poisonedGet = await harness.invokeHttp(shortenHandler, { method: "GET", query: { code: "EVIL99" } });
            assert.equal(poisonedGet.status, 404);
        });
    });

    describe("F-CF-05: Collection Traversal, Set Validation & Proxy Auth/Bounds", () => {
        it("fetchArchidektCollection blocks ../ path traversal before fs/fetch/RTDB & enforces 60s forceFresh cooldown", async () => {
            await assert.rejects(
                () => archidektMod.fetchArchidektCollection("../etc/passwd"),
                (err) => err instanceof httpSec.HttpError && err.statusCode === 400
            );
            await assert.rejects(
                () => archidektMod.fetchArchidektCollection("123/../../x"),
                (err) => err instanceof httpSec.HttpError && err.statusCode === 400
            );
            assert.equal(harness.fetchCalls.length, 0);
            assert.equal(harness.db.accessLog.length, 0);

            // Permitted fetch + 60s forceFresh cooldown
            const tmpCacheFile = path.join(os.tmpdir(), "archidekt_coll_999001.json");
            try { if (fs.existsSync(tmpCacheFile)) fs.unlinkSync(tmpCacheFile); } catch (_) {}

            let callCount = 0;
            const mockFetch = async () => {
                callCount++;
                return {
                    ok: true,
                    status: 200,
                    headers: new Map(),
                    async json() { return { count: 1, results: [{ id: 1, card: { oracleCard: { name: "Sol Ring" } } }] }; }
                };
            };
            const cards = await archidektMod.fetchArchidektCollection("999001", { forceFresh: true }, null, { fetchWithRetry: mockFetch });
            assert.equal(cards.length, 1);
            assert.equal(callCount, 1);

            await assert.rejects(
                () => archidektMod.fetchArchidektCollection("999001", { forceFresh: true }, null, { fetchWithRetry: mockFetch }),
                (err) => err instanceof httpSec.HttpError && err.statusCode === 429
            );
            try { if (fs.existsSync(tmpCacheFile)) fs.unlinkSync(tmpCacheFile); } catch (_) {}
        });

        it("sets.js validates setCode, Scryfall pagination origin, and omits errBody", async () => {
            await assert.rejects(
                () => setsMod.fetchSetCards("lea OR t:creature"),
                /Invalid set code/
            );
            assert.equal(harness.fetchCalls.length, 0);

            harness.setFetchHandler(async (url) => {
                if (url.includes("/sets")) {
                    return { ok: true, status: 200, headers: new Map(), async json() { return { data: [] }; } };
                }
                return {
                    ok: false,
                    status: 500,
                    headers: new Map(),
                    async text() { return "INTERNAL_SCRYFALL_STACK_TRACE_SECRET"; }
                };
            });

            await assert.rejects(
                () => setsMod.fetchSetCards("zzz"),
                (err) => err.message.includes("HTTP 500") && !err.message.includes("INTERNAL_SCRYFALL_STACK_TRACE_SECRET")
            );
        });

        it("safeParseDeckIdentifier blocks .includes() bypass & getCollectionInsights validates BEFORE SSE headers", async () => {
            assert.equal(archidektMod._internals.safeParseDeckIdentifier("https://evil.com/moxfield.com/decks/abc12345"), null);
            assert.equal(archidektMod._internals.safeParseDeckIdentifier("https://evil.com/archidekt.com/decks/12345"), null);
            assert.deepEqual(archidektMod._internals.safeParseDeckIdentifier("https://moxfield.com/decks/abc_12345"), {
                platform: "moxfield",
                id: "abc_12345",
                compositeKey: "moxfield:abc_12345"
            });

            registerUserAndToken("tok_anon_123456", "a1", "anonymous");
            const insightsHandler = archidektMod._handlers.createGetCollectionInsightsHandler();

            // Even with ?stream=true, invalid collectionId MUST return 400 JSON before SSE headers
            const badStreamRes = await harness.invokeHttp(insightsHandler, {
                method: "POST",
                query: { stream: "true" },
                headers: { authorization: "Bearer tok_anon_123456", accept: "text/event-stream" },
                body: { collectionId: "../bad" }
            });
            assert.equal(badStreamRes.status, 400);
            assert.equal(badStreamRes.headers["content-type"], "application/json");
        });
    });

    describe("F-CF-06: pingPlayer Concurrency, submitFeedback, getDeckPrice, Triggers & CORS", () => {
        it("pingPlayer enforces auth/membership, atomic 1/day transaction under Promise.all, and escapes Discord markdown", async () => {
            harness.resetAll({
                webhooks: { ROOMP: { url: "https://discord.com/api/webhooks/123456789/abc_def" } },
                rooms: {
                    ROOMP: {
                        hostUid: "u1",
                        memberUids: { u1: true, u2: true },
                        settings: { status: "rolling", createdAt: 1000 },
                        players: {
                            u1: { uid: "u1", name: "Caller", isHost: true },
                            u2: { uid: "u2", name: "[Target](https://evil.com) @everyone", isHost: false }
                        }
                    }
                }
            });

            const ping = harness.fft.wrap(funcs.pingPlayer);

            await assert.rejects(
                () => ping({ data: { roomId: "ROOMP", targetId: "u2" }, auth: undefined }),
                (err) => err.code === "unauthenticated"
            );
            await assert.rejects(
                () => ping({ data: { roomId: "ROOMP", targetId: "u2" }, auth: makeAuthCtx("outsider") }),
                (err) => err.code === "permission-denied"
            );

            // Concurrent ping race -> exactly 1 succeeds, 1 fails with resource-exhausted
            const results = await Promise.allSettled([
                ping({ data: { roomId: "ROOMP", targetId: "u2", pingerName: "**Evil**\n@everyone" }, auth: makeAuthCtx("u1") }),
                ping({ data: { roomId: "ROOMP", targetId: "u2", pingerName: "**Evil**\n@everyone" }, auth: makeAuthCtx("u1") })
            ]);
            const fulfilled = results.filter(r => r.status === "fulfilled");
            const rejected = results.filter(r => r.status === "rejected");
            assert.equal(fulfilled.length, 1);
            assert.equal(rejected.length, 1);
            assert.equal(rejected[0].reason.code, "resource-exhausted");

            const discordCall = harness.fetchCalls.find(c => c.url.includes("discord.com/api/webhooks/"));
            assert.ok(discordCall);
            const payload = JSON.parse(discordCall.options.body);
            assert.equal(payload.content.includes("\\[Target\\]\\(https://evil.com\\)"), true);
            assert.equal(payload.content.includes("@\u200Beveryone"), true);
        });

        it("submitFeedback rejects non-string types, hashes IP, and never calls formsubmit.co", async () => {
            const badType = await harness.invokeHttp(funcs.submitFeedback, {
                method: "POST",
                body: { message: "Valid msg", name: { notAString: true } }
            });
            assert.equal(badType.status, 400);

            const okFb = await harness.invokeHttp(funcs.submitFeedback, {
                method: "POST",
                headers: { "x-forwarded-for": "203.0.113.99" },
                body: { name: "Tester", category: "Bug", message: "Great app!" }
            });
            assert.equal(okFb.status, 200);
            const saved = harness.db.root.feedback[okFb.body.id];
            assert.equal(saved.ip, undefined);
            assert.ok(saved.ipHash);
            assert.equal(saved.ipHash.includes("203.0.113.99"), false);
            assert.equal(harness.fetchCalls.some(c => c.url.includes("formsubmit.co") || c.url.includes("crackerslad")), false);
        });

        it("getDeckPrice requires auth, rejects .includes() URL bypass, and sanitizes internal errors", async () => {
            const getDeckPrice = harness.fft.wrap(funcs.getDeckPrice);

            await assert.rejects(
                () => getDeckPrice({ data: { deckUrl: "https://moxfield.com/decks/abc123" }, auth: undefined }),
                (err) => err.code === "unauthenticated"
            );
            await assert.rejects(
                () => getDeckPrice({ data: { deckUrl: "https://evil.com/moxfield.com/decks/abc123" }, auth: makeAuthCtx("u1") }),
                (err) => err.code === "invalid-argument"
            );

            harness.setFetchHandler(async () => {
                throw new Error("ECONNREFUSED internal-host:9999");
            });
            await assert.rejects(
                () => getDeckPrice({ data: { deckUrl: "https://archidekt.com/decks/12345" }, auth: makeAuthCtx("u1") }),
                (err) => err.code === "internal" && !err.message.includes("internal-host:9999")
            );
        });

        it("onRoomDeleted only decrements activeRooms when deleted room had settings", async () => {
            harness.resetAll({ stats: { activeRooms: 5 } });
            const onRoomDeleted = harness.fft.wrap(funcs.onRoomDeleted);

            await onRoomDeleted({ data: harness.fft.database.makeDataSnapshot({ players: {} }, "rooms/GHOST1"), params: { roomId: "GHOST1" } });
            assert.equal(harness.db.root.stats.activeRooms, 5);

            await onRoomDeleted({ data: harness.fft.database.makeDataSnapshot({ settings: { status: "waiting" } }, "rooms/REAL1"), params: { roomId: "REAL1" } });
            assert.equal(harness.db.root.stats.activeRooms, 4);
        });

        it("notifyWinnerDeclared null-guards missing fields and escapes Discord markdown", async () => {
            harness.resetAll({
                webhooks: { ROOMW: { url: "https://discord.com/api/webhooks/123456789/abc_def" } }
            });
            const notifyWinner = harness.fft.wrap(funcs.notifyWinnerDeclared);

            // Null/missing history fields do not throw
            await notifyWinner({
                data: harness.fft.database.makeDataSnapshot({ winnerName: "Alice" }, "rooms/ROOMW/history/h1"),
                params: { roomId: "ROOMW", historyId: "h1" }
            });
            assert.equal(harness.fetchCalls.length, 0);

            await notifyWinner({
                data: harness.fft.database.makeDataSnapshot({ winnerName: "[A](https://evil.com)", commander: "Krenko @everyone" }, "rooms/ROOMW/history/h2"),
                params: { roomId: "ROOMW", historyId: "h2" }
            });
            assert.equal(harness.fetchCalls.length, 1);
            const payload = JSON.parse(harness.fetchCalls[0].options.body);
            assert.equal(payload.content.includes("\\[A\\]\\(https://evil.com\\)"), true);
            assert.equal(payload.content.includes("@\u200Beveryone"), true);
        });

        it("CORS allowlist rejects disallowed origins, allows edhchallenge.com, and gates localhost on FUNCTIONS_EMULATOR", async () => {
            const getSets = archidektMod._handlers.createGetSetsHandler({ fetchAllSets: async () => [] });

            const evilRes = await harness.invokeHttp(getSets, {
                method: "GET",
                headers: { origin: "https://evil.com" }
            });
            assert.equal(evilRes.status, 403);
            assert.equal(evilRes.headers["access-control-allow-origin"], undefined);

            const prodRes = await harness.invokeHttp(getSets, {
                method: "OPTIONS",
                headers: { origin: "https://edhchallenge.com" }
            });
            assert.equal(prodRes.status, 204);
            assert.equal(prodRes.headers["access-control-allow-origin"], "https://edhchallenge.com");
            assert.equal(prodRes.headers["access-control-allow-headers"], "Authorization, Content-Type, X-Firebase-AppCheck");

            // Localhost rejected when FUNCTIONS_EMULATOR !== 'true'
            const localBlocked = await harness.invokeHttp(getSets, {
                method: "GET",
                headers: { origin: "http://localhost:8089" }
            });
            assert.equal(localBlocked.status, 403);

            // Localhost allowed when FUNCTIONS_EMULATOR === 'true'
            process.env.FUNCTIONS_EMULATOR = "true";
            const localAllowed = await harness.invokeHttp(getSets, {
                method: "GET",
                headers: { origin: "http://localhost:8089" }
            });
            assert.equal(localAllowed.status, 200);
            assert.equal(localAllowed.headers["access-control-allow-origin"], "http://localhost:8089");
        });
    });

    describe("Expanded M2 Coverage: Emulator Short Links, Room/Blind Lifecycle, Admin, Limits & Handlers", () => {
        it("shortenUrl & isSafeHttpsUrl allow http://127.0.0.1 & http://localhost ONLY in emulator mode", async () => {
            registerUserAndToken("tok_anon_emu_123", "a_emu", "anonymous");
            const shortenHandler = archidektMod._handlers.createShortenUrlHandler();

            // Production mode (FUNCTIONS_EMULATOR === 'false' / undefined) strictly rejects http localhost/127.0.0.1
            process.env.FUNCTIONS_EMULATOR = "false";
            assert.equal(
                httpSec.isSafeHttpsUrl("http://127.0.0.1:5000/?tab=trade", ["edhchallenge.com"], { allowEmulatorHttpLocalhost: true }),
                false
            );
            assert.equal(
                httpSec.isSafeHttpsUrl("http://localhost:8089/?tab=trade", ["edhchallenge.com"], { allowEmulatorHttpLocalhost: true }),
                false
            );
            const prod127 = await harness.invokeHttp(shortenHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_emu_123" },
                body: { url: "http://127.0.0.1:5000/?tab=trade#t=xyz" }
            });
            assert.equal(prod127.status, 400);

            delete process.env.FUNCTIONS_EMULATOR;
            const prodUndefLocal = await harness.invokeHttp(shortenHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_emu_123" },
                body: { url: "http://localhost:8089/?tab=trade#t=xyz" }
            });
            assert.equal(prodUndefLocal.status, 400);

            // Emulator mode (FUNCTIONS_EMULATOR === 'true') allows http://127.0.0.1:* and http://localhost:* while still blocking evil hosts
            process.env.FUNCTIONS_EMULATOR = "true";
            assert.equal(
                httpSec.isSafeHttpsUrl("http://127.0.0.1:5000/?tab=trade", ["edhchallenge.com"], { allowEmulatorHttpLocalhost: true }),
                true
            );
            assert.equal(
                httpSec.isSafeHttpsUrl("http://127.0.0.1:5000/?tab=trade", ["edhchallenge.com"], { allowEmulatorHttpLocalhost: false }),
                false
            );
            assert.equal(
                httpSec.isSafeHttpsUrl("http://evil.com/?tab=trade", ["edhchallenge.com"], { allowEmulatorHttpLocalhost: true }),
                false
            );

            const emu127 = await harness.invokeHttp(shortenHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_emu_123", origin: "http://127.0.0.1:5000" },
                body: { url: "http://127.0.0.1:5000/?tab=trade#t=emu1" }
            });
            assert.equal(emu127.status, 200);
            assert.equal(emu127.body.shortUrl.startsWith("http://127.0.0.1:5000/"), true);

            const emuLocalhost = await harness.invokeHttp(shortenHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_emu_123", origin: "http://localhost:8089" },
                body: { url: "http://localhost:8089/?tab=trade#t=emu2" }
            });
            assert.equal(emuLocalhost.status, 200);
            assert.equal(emuLocalhost.body.targetUrl, "http://localhost:8089/?tab=trade#t=emu2");

            const emuEvil = await harness.invokeHttp(shortenHandler, {
                method: "POST",
                headers: { authorization: "Bearer tok_anon_emu_123" },
                body: { url: "https://evil.com/phish" }
            });
            assert.equal(emuEvil.status, 400);

            const resolved = await harness.invokeHttp(shortenHandler, {
                method: "GET",
                query: { code: emu127.body.code, json: "true" }
            });
            assert.equal(resolved.status, 200);
            assert.equal(resolved.body.targetUrl, "http://127.0.0.1:5000/?tab=trade#t=emu1");
        });

        it("room_secret_picks isolation, host reveal, cleanup on clear/reset/start/declareWinner/onRoomDeleted, and Unknown name fallback", async () => {
            harness.resetAll({
                stats: { activeRooms: 2 },
                global_archives: {
                    cards: Array.from({ length: 20 }, (_, i) => ({
                        name: `Cmdr ${i}`,
                        prices: { usd: 1, eur: 1 },
                        rank_edhrec: 50 + i,
                        color_identity: ["G"],
                        isPartner: false
                    }))
                },
                rooms: {
                    BLIND_FLOW: {
                        hostUid: "h1",
                        memberUids: { h1: true, p2: true },
                        settings: { status: "rolling", blindDraft: true, revealed: false, createdAt: 1000 },
                        players: {
                            h1: { uid: "h1", name: "Host", isHost: true },
                            p2: { uid: "p2", isHost: false } // deliberately missing name to verify || "Unknown"
                        }
                    }
                }
            });

            const submitBlind = harness.fft.wrap(funcs.submitBlindPick);
            const revealBlind = harness.fft.wrap(funcs.revealBlindPicks);
            const clearPlayer = harness.fft.wrap(funcs.hostClearPlayer);
            const resetLobby = harness.fft.wrap(funcs.hostResetLobby);
            const declareWinner = harness.fft.wrap(funcs.hostDeclareWinner);
            const startDraft = harness.fft.wrap(funcs.hostStartInteractiveDraft);
            const onRoomDeleted = harness.fft.wrap(funcs.onRoomDeleted);

            // Non-member & non-blind rejections
            await assert.rejects(
                () => submitBlind({ data: { roomId: "BLIND_FLOW", pickData: { selected: "Sol Ring" } }, auth: undefined }),
                (err) => err.code === "unauthenticated"
            );
            await assert.rejects(
                () => submitBlind({ data: { roomId: "BLIND_FLOW", pickData: { selected: "Sol Ring" } }, auth: makeAuthCtx("outsider") }),
                (err) => err.code === "permission-denied"
            );

            // Player 1 submits blind pick -> stored at room_secret_picks/BLIND_FLOW/h1, NOT in rooms/BLIND_FLOW/secretPicks
            await submitBlind({
                data: { roomId: "BLIND_FLOW", pickData: { selected: "Muldrotha", deck: "https://archidekt.com/decks/12345", wotcBracket: 0 } },
                auth: makeAuthCtx("h1")
            });
            assert.equal(harness.db.root.rooms.BLIND_FLOW.secretPicks, undefined);
            assert.equal(harness.db.root.room_secret_picks.BLIND_FLOW.h1.selected, "Muldrotha");
            assert.equal(harness.db.root.room_secret_picks.BLIND_FLOW.h1.wotcBracket, 0);

            // hostClearPlayer permission & cleanup of room_secret_picks
            await assert.rejects(
                () => clearPlayer({ data: { roomId: "BLIND_FLOW", targetId: "h1" }, auth: makeAuthCtx("p2") }),
                (err) => err.code === "permission-denied"
            );
            await clearPlayer({ data: { roomId: "BLIND_FLOW", targetId: "h1" }, auth: makeAuthCtx("h1") });
            assert.equal(harness.db.root.room_secret_picks?.BLIND_FLOW?.h1, undefined);
            assert.equal(harness.db.root.rooms.BLIND_FLOW.players.h1.blindLocked, undefined);

            // Resubmit p2 only and test host manual revealBlindPicks
            await submitBlind({
                data: { roomId: "BLIND_FLOW", pickData: { selected: "Yuriko", deckPrice: 35 } },
                auth: makeAuthCtx("p2")
            });
            assert.equal(harness.db.root.room_secret_picks.BLIND_FLOW.p2.selected, "Yuriko");
            const revRes = await revealBlind({ data: { roomId: "BLIND_FLOW" }, auth: makeAuthCtx("h1") });
            assert.equal(revRes.success, true);
            assert.equal(revRes.revealedCount, 1);
            assert.equal(harness.db.root.rooms.BLIND_FLOW.players.p2.selected, "Yuriko");
            assert.equal(harness.db.root.rooms.BLIND_FLOW.settings.revealed, true);
            assert.equal(harness.db.root.room_secret_picks?.BLIND_FLOW, undefined);
            assert.equal(harness.db.root.rooms.BLIND_FLOW.secretPicks, undefined);

            // Post-reveal submitBlindPick MUST be rejected with failed-precondition
            await assert.rejects(
                () => submitBlind({ data: { roomId: "BLIND_FLOW", pickData: { selected: "CounterPick" } }, auth: makeAuthCtx("p2") }),
                (err) => err.code === "failed-precondition"
            );
            assert.equal(harness.db.root.rooms.BLIND_FLOW.players.p2.selected, "Yuriko");

            // Reset revealed flag to simulate new round, submit unrevealed pick for p2 again, then test hostResetLobby clears room_secret_picks
            harness.db.root.rooms.BLIND_FLOW.settings.revealed = false;
            await submitBlind({
                data: { roomId: "BLIND_FLOW", pickData: { selected: "Urza" } },
                auth: makeAuthCtx("p2")
            });
            assert.equal(harness.db.root.room_secret_picks.BLIND_FLOW.p2.selected, "Urza");
            await assert.rejects(
                () => resetLobby({ data: { roomId: "BLIND_FLOW" }, auth: makeAuthCtx("p2") }),
                (err) => err.code === "permission-denied"
            );
            await resetLobby({ data: { roomId: "BLIND_FLOW" }, auth: makeAuthCtx("h1") });
            assert.equal(harness.db.root.room_secret_picks?.BLIND_FLOW, undefined);
            assert.equal(harness.db.root.rooms.BLIND_FLOW.settings.status, "waiting");

            // Submit unrevealed pick for p2 (whose name is missing), then hostDeclareWinner reads fallback & uses "Unknown"
            await submitBlind({
                data: { roomId: "BLIND_FLOW", pickData: { selected: "Kinnan", deck: "https://moxfield.com/decks/kinnan1" } },
                auth: makeAuthCtx("p2")
            });
            const winRes = await declareWinner({ data: { roomId: "BLIND_FLOW", winnerId: "p2" }, auth: makeAuthCtx("h1") });
            assert.equal(winRes.success, true);
            assert.equal(winRes.winnerName, "Unknown");
            const historyEntries = Object.values(harness.db.root.rooms.BLIND_FLOW.history || {});
            assert.equal(historyEntries.length, 1);
            assert.equal(historyEntries[0].winnerName, "Unknown");
            assert.equal(historyEntries[0].commander, "Kinnan");
            assert.equal(historyEntries[0].participants.p2.name, "Unknown");
            assert.equal(harness.db.root.users.p2.stats.wins, 1);
            assert.equal(harness.db.root.room_secret_picks?.BLIND_FLOW, undefined);
            assert.equal(harness.db.root.rooms.BLIND_FLOW.secretPicks, undefined);

            // Seed room_secret_picks, then hostStartInteractiveDraft clears it
            harness.db.root.room_secret_picks = { BLIND_FLOW: { h1: { selected: "StalePick" } } };
            await startDraft({
                data: {
                    roomId: "BLIND_FLOW",
                    settings: { draftMode: "commander_draft", draftFormat: "async_draft", blindDraft: false }
                },
                auth: makeAuthCtx("h1")
            });
            assert.equal(harness.db.root.room_secret_picks?.BLIND_FLOW, undefined);
            assert.equal(harness.db.root.rooms.BLIND_FLOW.secretPicks, undefined);

            // Non-blind room rejects submitBlindPick with failed-precondition
            await assert.rejects(
                () => submitBlind({ data: { roomId: "BLIND_FLOW", pickData: { selected: "Sol Ring" } }, auth: makeAuthCtx("h1") }),
                (err) => err.code === "failed-precondition"
            );

            // onRoomDeleted cleans up room_secret_picks/${roomId} even if room lacked settings (without decrementing activeRooms), and decrements when settings existed
            harness.db.root.room_secret_picks = {
                GHOST_ROOM: { u1: { selected: "SecretGhost" } },
                BLIND_FLOW: { h1: { selected: "SecretReal" } }
            };
            await onRoomDeleted({ data: harness.fft.database.makeDataSnapshot({ players: {} }, "rooms/GHOST_ROOM"), params: { roomId: "GHOST_ROOM" } });
            assert.equal(harness.db.root.room_secret_picks?.GHOST_ROOM, undefined);
            assert.equal(harness.db.root.stats.activeRooms, 2);

            await onRoomDeleted({ data: harness.fft.database.makeDataSnapshot({ settings: { status: "waiting" } }, "rooms/BLIND_FLOW"), params: { roomId: "BLIND_FLOW" } });
            assert.equal(harness.db.root.room_secret_picks?.BLIND_FLOW, undefined);
            assert.equal(harness.db.root.stats.activeRooms, 1);
        });

        it("joinRoom enforces rolling-draft blocking (except independent) and 6-player room cap", async () => {
            harness.resetAll({
                rooms: {
                    INTER1: {
                        hostUid: "h1",
                        memberUids: { h1: true },
                        settings: { status: "rolling", draftFormat: "async_draft", createdAt: 1000 },
                        players: { h1: { uid: "h1", name: "Host", isHost: true } }
                    },
                    IND1: {
                        hostUid: "h1",
                        memberUids: { h1: true },
                        settings: { status: "rolling", draftFormat: "independent", createdAt: 1000 },
                        players: { h1: { uid: "h1", name: "Host", isHost: true } }
                    },
                    FULL6: {
                        hostUid: "p1",
                        memberUids: { p1: true, p2: true, p3: true, p4: true, p5: true, p6: true },
                        settings: { status: "waiting", draftFormat: "async_draft", createdAt: 1000 },
                        players: {
                            p1: { uid: "p1", name: "P1", isHost: true },
                            p2: { uid: "p2", name: "P2" },
                            p3: { uid: "p3", name: "P3" },
                            p4: { uid: "p4", name: "P4" },
                            p5: { uid: "p5", name: "P5" },
                            p6: { uid: "p6", name: "P6" }
                        }
                    }
                }
            });

            const joinRoom = harness.fft.wrap(funcs.joinRoom);

            await assert.rejects(
                () => joinRoom({ data: { roomId: "INTER1", player: { name: "Late" } }, auth: makeAuthCtx("u_late") }),
                (err) => err.code === "failed-precondition"
            );

            const indJoin = await joinRoom({ data: { roomId: "IND1", player: { name: "Joiner" } }, auth: makeAuthCtx("u_ind") });
            assert.equal(indJoin.success, true);

            await assert.rejects(
                () => joinRoom({ data: { roomId: "FULL6", player: { name: "Seventh" } }, auth: makeAuthCtx("u7") }),
                (err) => err.code === "resource-exhausted"
            );

            // Existing member can still rejoin a 6-player room
            const rejoin = await joinRoom({ data: { roomId: "FULL6", player: { name: "P2Updated" } }, auth: makeAuthCtx("p2") });
            assert.equal(rejoin.success, true);
            assert.equal(harness.db.root.rooms.FULL6.players.p2.name, "P2Updated");
        });

        it("hostRefreshRoomPrices enforces host auth, lockedDeckPrice immutability, and wotcBracket 0..5 bounds", async () => {
            harness.resetAll({
                rooms: {
                    PRICER: {
                        hostUid: "h1",
                        memberUids: { h1: true, p2: true },
                        settings: { status: "waiting", createdAt: 1000 },
                        players: {
                            h1: { uid: "h1", name: "Host", isHost: true },
                            p2: { uid: "p2", name: "P2", isHost: false, lockedDeckPrice: 50 }
                        }
                    }
                }
            });

            const refreshPrices = harness.fft.wrap(funcs.hostRefreshRoomPrices);

            await assert.rejects(
                () => refreshPrices({ data: { roomId: "PRICER", priceUpdates: { p2: { deckPrice: 10 } } }, auth: makeAuthCtx("p2") }),
                (err) => err.code === "permission-denied"
            );
            await assert.rejects(
                () => refreshPrices({ data: { roomId: "PRICER", priceUpdates: { ghost: { deckPrice: 10 } } }, auth: makeAuthCtx("h1") }),
                (err) => err.code === "not-found"
            );
            await assert.rejects(
                () => refreshPrices({ data: { roomId: "PRICER", priceUpdates: { p2: { wotcBracket: -1 } } }, auth: makeAuthCtx("h1") }),
                (err) => err.code === "invalid-argument"
            );
            await assert.rejects(
                () => refreshPrices({ data: { roomId: "PRICER", priceUpdates: { p2: { wotcBracket: 6 } } }, auth: makeAuthCtx("h1") }),
                (err) => err.code === "invalid-argument"
            );

            // wotcBracket = 0 accepted; lockedDeckPrice stays 50 (immutable once set unless explicitly nulled)
            const ok = await refreshPrices({
                data: {
                    roomId: "PRICER",
                    priceUpdates: {
                        p2: { deckPrice: 99, lockedDeckPrice: 10, wotcBracket: 0 }
                    }
                },
                auth: makeAuthCtx("h1")
            });
            assert.equal(ok.success, true);
            assert.equal(harness.db.root.rooms.PRICER.players.p2.deckPrice, 99);
            assert.equal(harness.db.root.rooms.PRICER.players.p2.lockedDeckPrice, 50);
            assert.equal(harness.db.root.rooms.PRICER.players.p2.wotcBracket, 0);
        });

        it("adminPruneRooms, adminViewRoom & adminClearTokens enforce admin auth and cleanup", async () => {
            const oldTime = Date.now() - (40 * 24 * 60 * 60 * 1000);
            const recentTime = Date.now() - 1000;
            harness.resetAll({
                admins: { admin_uid: true },
                users: {
                    target_u: { fcmTokens: { tok1: "web" } }
                },
                webhooks: {
                    EMPTY1: { url: "https://discord.com/api/webhooks/1/a" },
                    ACTIVE1: { url: "https://discord.com/api/webhooks/2/b" }
                },
                room_secret_picks: {
                    EMPTY1: { u1: { selected: "OldPick" } },
                    OLD1: { u1: { selected: "StalePick" } }
                },
                rooms: {
                    EMPTY1: { settings: { createdAt: recentTime }, players: {} },
                    OLD1: { settings: { createdAt: oldTime }, players: { u1: { name: "U1" } } },
                    NOSET1: { players: { u1: { name: "U1" } } },
                    ACTIVE1: { settings: { createdAt: recentTime }, players: { u1: { name: "U1" } } }
                }
            });
            registerUserAndToken("tok_adm", "admin_uid", "google.com");
            registerUserAndToken("tok_usr", "normal_uid", "google.com");

            const prune = harness.fft.wrap(funcs.adminPruneRooms);
            const viewRoom = harness.fft.wrap(funcs.adminViewRoom);
            const clearTokens = harness.fft.wrap(funcs.adminClearTokens);

            await assert.rejects(() => prune({ data: {}, auth: makeAuthCtx("normal_uid") }), (err) => err.code === "permission-denied");
            await assert.rejects(() => viewRoom({ data: { roomId: "ACTIVE1" }, auth: makeAuthCtx("normal_uid") }), (err) => err.code === "permission-denied");
            await assert.rejects(() => clearTokens({ data: { targetUid: "target_u" }, auth: makeAuthCtx("normal_uid") }), (err) => err.code === "permission-denied");

            const pruneRes = await prune({ data: {}, auth: makeAuthCtx("admin_uid") });
            assert.equal(pruneRes.deletedCount, 3);
            assert.equal(harness.db.root.rooms.EMPTY1, undefined);
            assert.equal(harness.db.root.rooms.OLD1, undefined);
            assert.equal(harness.db.root.rooms.NOSET1, undefined);
            assert.equal(harness.db.root.webhooks.EMPTY1, undefined);
            assert.equal(harness.db.root.room_secret_picks?.EMPTY1, undefined);
            assert.equal(harness.db.root.room_secret_picks?.OLD1, undefined);
            assert.ok(harness.db.root.rooms.ACTIVE1);
            assert.ok(harness.db.root.webhooks.ACTIVE1);

            const viewRes = await viewRoom({ data: { roomId: "ACTIVE1" }, auth: makeAuthCtx("admin_uid") });
            assert.equal(viewRes.room.players.u1.name, "U1");

            const clearRes = await clearTokens({ data: { targetUid: "target_u" }, auth: makeAuthCtx("admin_uid") });
            assert.equal(clearRes.success, true);
            assert.equal(harness.db.root.users.target_u.fcmTokens, undefined);
        });

        it("simulateStream enforces 413 payload size (>256KB) and max-2 concurrent streams per UID", async () => {
            registerUserAndToken("tok_sim_conc", "u_sim_conc", "google.com");
            process.env.FORGE_SIM_HOST = "forge.internal.local";

            const oversizedBody = {
                games: 1,
                decks: [
                    { name: "D1", deckContent: "1 Sol Ring" },
                    { name: "D2", deckContent: "A".repeat(270000) }
                ]
            };
            const tooBigRes = await harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_sim_conc" },
                body: oversizedBody
            });
            assert.equal(tooBigRes.status, 413);

            // Hold 2 open streams simultaneously, confirm 3rd returns 429, then close them and confirm 4th succeeds
            const pendingStreams = [];
            harness.setHttpStubHandler((opts, cb) => {
                const reqEmitter = new EventEmitter();
                reqEmitter.write = () => {};
                reqEmitter.destroy = () => {};
                reqEmitter.end = () => {
                    const proxyRes = new EventEmitter();
                    pendingStreams.push(proxyRes);
                    process.nextTick(() => cb(proxyRes));
                };
                return reqEmitter;
            });

            const validBody = {
                games: 1,
                decks: [
                    { name: "Deck A", deckContent: "1 Krenko" },
                    { name: "Deck B", deckContent: "1 Atraxa" }
                ]
            };

            const p1 = harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_sim_conc" },
                body: validBody
            });
            const p2 = harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_sim_conc" },
                body: validBody
            });
            // Wait a tick for both streams to enter activeSimulations
            await new Promise(r => setTimeout(r, 20));

            const thirdRes = await harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_sim_conc" },
                body: validBody
            });
            assert.equal(thirdRes.status, 429);

            // Close first stream -> slot freed
            pendingStreams[0].emit("data", "data: {\"type\":\"done\"}\n\n");
            pendingStreams[0].emit("end");
            const r1 = await p1;
            assert.equal(r1.status, 200);

            // Close second stream as well and verify a new stream works
            pendingStreams[1].emit("end");
            const r2 = await p2;
            assert.equal(r2.status, 200);

            const p4 = harness.invokeHttp(funcs.simulateStream, {
                method: "POST",
                headers: { authorization: "Bearer tok_sim_conc" },
                body: validBody
            });
            await new Promise(r => setTimeout(r, 20));
            pendingStreams[2].emit("end");
            const r4 = await p4;
            assert.equal(r4.status, 200);
        });

        it("Archidekt/insights HTTP handlers enforce auth, validation, Scryfall URL regex safety & sanitized errors", async () => {
            registerUserAndToken("tok_http_u1", "http_u1", "google.com");
            const authHeader = { authorization: "Bearer tok_http_u1" };

            // insights.js validates SET_CODE_RE & COLLECTOR_NUMBER_RE before Scryfall URL interpolation
            const insightsResult = await insightsMod.computeCollectionInsights([
                {
                    card: {
                        oracleCard: { name: "Sol Ring", type_line: "Artifact" },
                        prices: { tcg: 1.5 }
                    },
                    set: "../../evil",
                    collectorNumber: "1/../../admin"
                },
                {
                    card: {
                        oracleCard: { name: "Arcane Signet", type_line: "Artifact" },
                        prices: { tcg: 1.0 }
                    },
                    set: "cmr",
                    collectorNumber: "297"
                }
            ]);
            const solCrown = insightsResult.crownJewels.find(c => c.name === "Sol Ring");
            const arcCrown = insightsResult.crownJewels.find(c => c.name === "Arcane Signet");
            assert.equal(solCrown.imageUrl, "https://api.scryfall.com/cards/named?exact=Sol%20Ring&format=image");
            assert.equal(arcCrown.imageUrl, "https://api.scryfall.com/cards/cmr/297?format=image");

            // 1. compareDecks
            const compareHandler = archidektMod._handlers.createCompareDecksHandler({
                fetchArchidektCollection: async () => [{ card: { oracleCard: { name: "Sol Ring" } }, quantity: 1 }]
            });
            assert.equal((await harness.invokeHttp(compareHandler, { method: "POST", body: {} })).status, 401);
            assert.equal((await harness.invokeHttp(compareHandler, {
                method: "POST", headers: authHeader,
                body: { collectionId: "../bad", customDecks: [{ name: "D", text: "1 Sol Ring" }] }
            })).status, 400);
            assert.equal((await harness.invokeHttp(compareHandler, {
                method: "POST", headers: authHeader,
                body: { collectionId: "12345", deckIds: "https://evil.com/moxfield.com/decks/abc123" }
            })).status, 400);
            const okCompare = await harness.invokeHttp(compareHandler, {
                method: "POST", headers: authHeader,
                body: { collectionId: "12345", customDecks: [{ name: "Test", text: "1 Sol Ring" }], sortCommanders: false }
            });
            assert.equal(okCompare.status, 200);
            assert.equal(okCompare.body.decks.length, 1);

            // 2. getDeckName
            const deckNameHandler = archidektMod._handlers.createGetDeckNameHandler({
                fetchWithRetry: async () => ({ ok: true, status: 200, async json() { return { name: "My Cool Deck" }; } })
            });
            assert.equal((await harness.invokeHttp(deckNameHandler, { method: "GET", query: { id: "123" } })).status, 401);
            assert.equal((await harness.invokeHttp(deckNameHandler, {
                method: "GET", headers: authHeader, query: { id: "123", platform: "evil" }
            })).status, 400);
            const okName = await harness.invokeHttp(deckNameHandler, {
                method: "GET", headers: authHeader, query: { id: "987654", platform: "archidekt" }
            });
            assert.equal(okName.status, 200);
            assert.equal(okName.body.name, "My Cool Deck");

            // 3. searchCommanderDecks
            const searchHandler = archidektMod._handlers.createSearchCommanderDecksHandler({
                fetchWithRetry: async (url) => {
                    if (url.includes("/api/decks/v3/")) return { ok: false, status: 500 };
                    return { ok: true, status: 200, async json() { return {}; } };
                }
            });
            assert.equal((await harness.invokeHttp(searchHandler, { method: "POST", body: { commander: "Atraxa" } })).status, 401);
            assert.equal((await harness.invokeHttp(searchHandler, {
                method: "POST", headers: authHeader, body: { commander: "Atraxa", count: 99 }
            })).status, 400);
            assert.equal((await harness.invokeHttp(searchHandler, {
                method: "POST", headers: authHeader, body: { commander: "Atraxa", orderBy: ";DROP" }
            })).status, 400);
            const upstream502 = await harness.invokeHttp(searchHandler, {
                method: "POST", headers: authHeader, body: { commander: "Atraxa", count: 2 }
            });
            assert.equal(upstream502.status, 502);

            // 4. recommendCardsFromEnteredDecks
            const recHandler = archidektMod._handlers.createRecommendCardsHandler();
            assert.equal((await harness.invokeHttp(recHandler, { method: "POST", body: { decks: [] } })).status, 401);
            assert.equal((await harness.invokeHttp(recHandler, {
                method: "POST", headers: authHeader, body: { decks: [] }
            })).status, 400);
            const okRec = await harness.invokeHttp(recHandler, {
                method: "POST", headers: authHeader,
                body: {
                    targetDeckId: "d1",
                    decks: [
                        { id: "d1", name: "Deck 1", colors: ["U"], cards: [{ name: "Counterspell", quantity: 1, colors: ["U"] }] },
                        { id: "d2", name: "Deck 2", colors: ["U"], cards: [{ name: "Rhystic Study", quantity: 1, colors: ["U"] }] }
                    ]
                }
            });
            assert.equal(okRec.status, 200);
            assert.equal(okRec.body.success, true);
            assert.equal(okRec.body.recommendations.some(r => r.name === "Rhystic Study"), true);

            // 5. checkSetProgress
            const setProgressHandler = archidektMod._handlers.createCheckSetProgressHandler({
                fetchArchidektCollection: async () => [],
                fetchSetCards: async () => { throw new Error("INTERNAL_DB_SECRET_ERR"); },
                fetchAllSets: async () => [],
                compareCollectionToSet: async () => ({})
            });
            assert.equal((await harness.invokeHttp(setProgressHandler, { method: "POST", body: {} })).status, 401);
            assert.equal((await harness.invokeHttp(setProgressHandler, {
                method: "POST", headers: authHeader, body: { setCode: "bad code!", collectionId: "123" }
            })).status, 400);
            const setErrRes = await harness.invokeHttp(setProgressHandler, {
                method: "POST", headers: authHeader, body: { setCode: "dsk", collectionId: "123" }
            });
            assert.equal(setErrRes.status, 500);
            assert.equal(setErrRes.body.error, "Failed to check set progress.");
            assert.equal(JSON.stringify(setErrRes.body).includes("INTERNAL_DB_SECRET_ERR"), false);
        });

        it("logCommandersRolled & onRoomCreated enforce validation, rate limits, and malformed room cleanup", async () => {
            harness.resetAll({ stats: { commandersRolled: 0, activeRooms: 0 } });
            const logRolled = harness.fft.wrap(funcs.logCommandersRolled);
            const onRoomCreated = harness.fft.wrap(funcs.onRoomCreated);

            await assert.rejects(() => logRolled({ data: { count: 3 }, auth: undefined }), (err) => err.code === "unauthenticated");
            await assert.rejects(() => logRolled({ data: { count: 0 }, auth: makeAuthCtx("u_roll") }), (err) => err.code === "invalid-argument");
            await assert.rejects(() => logRolled({ data: { count: 11 }, auth: makeAuthCtx("u_roll") }), (err) => err.code === "invalid-argument");

            const r1 = await logRolled({ data: { count: 4 }, auth: makeAuthCtx("u_roll") });
            assert.equal(r1.success, true);
            assert.equal(harness.db.root.stats.commandersRolled, 4);

            // 20/min rate limit enforcement
            for (let i = 0; i < 20; i++) {
                const ok = await logRolled({ data: { count: 1 }, auth: makeAuthCtx("u_roll_rl") });
                assert.equal(ok.success, true);
            }
            await assert.rejects(
                () => logRolled({ data: { count: 1 }, auth: makeAuthCtx("u_roll_rl") }),
                (err) => err.code === "resource-exhausted"
            );

            // onRoomCreated removes malformed room lacking settings without incrementing activeRooms
            harness.db.root.rooms = { BAD1: { players: {} }, GOOD1: { settings: { status: "waiting" } } };
            await onRoomCreated({ data: harness.fft.database.makeDataSnapshot({ players: {} }, "rooms/BAD1"), params: { roomId: "BAD1" } });
            assert.equal(harness.db.root.rooms.BAD1, undefined);
            assert.equal(harness.db.root.stats.activeRooms, 0);

            await onRoomCreated({ data: harness.fft.database.makeDataSnapshot({ settings: { status: "waiting" } }, "rooms/GOOD1"), params: { roomId: "GOOD1" } });
            assert.equal(harness.db.root.stats.activeRooms, 1);
        });
    });

    describe("Iteration 2 Security Remediations (Regression Suite)", () => {
        it("notifyPlayerProgress neutralizes Discord markdown/URL breakout and non-deck hosts", async () => {
            harness.resetAll({
                webhooks: { DISCRD1: { url: "https://discord.com/api/webhooks/123456789/abc_def" } },
                rooms: {
                    DISCRD1: {
                        hostUid: "h1",
                        settings: { blindDraft: false, deckBudget: 100 },
                        players: {
                            h1: { uid: "h1", name: "Alice", selected: "Atraxa", isLegal: true, deckPrice: 50 }
                        }
                    }
                }
            });

            const notifyProgress = harness.fft.wrap(funcs.notifyPlayerProgress);

            // Evil breakout payload with >\n[Click here](...)
            await notifyProgress({
                data: {
                    before: harness.fft.database.makeDataSnapshot({ name: "Alice", selected: "Atraxa" }, "rooms/DISCRD1/players/h1"),
                    after: harness.fft.database.makeDataSnapshot({
                        name: "Alice",
                        selected: "Atraxa",
                        isLegal: true,
                        deckPrice: 50,
                        deck: "https://evil.com/x>\n[Click here](https://evil.com)"
                    }, "rooms/DISCRD1/players/h1")
                },
                params: { roomId: "DISCRD1", playerId: "h1" }
            });
            assert.equal(harness.fetchCalls.length, 1);
            const evilPayload = JSON.parse(harness.fetchCalls[0].options.body);
            assert.equal(evilPayload.content.includes("[Click here]"), false);
            assert.equal(evilPayload.content.includes("https://evil.com"), false);
            assert.equal(evilPayload.content.includes("(Invalid deck URL)"), true);

            // Non-deck HTTPS host (e.g. google.com) is also rejected for Discord deck preview
            await notifyProgress({
                data: {
                    before: harness.fft.database.makeDataSnapshot({ name: "Alice", selected: "Atraxa" }, "rooms/DISCRD1/players/h1"),
                    after: harness.fft.database.makeDataSnapshot({
                        name: "Alice",
                        selected: "Atraxa",
                        isLegal: false,
                        deck: "https://google.com/phish"
                    }, "rooms/DISCRD1/players/h1")
                },
                params: { roomId: "DISCRD1", playerId: "h1" }
            });
            assert.equal(harness.fetchCalls.length, 2);
            const nonDeckPayload = JSON.parse(harness.fetchCalls[1].options.body);
            assert.equal(nonDeckPayload.content.includes("https://google.com"), false);
            assert.equal(nonDeckPayload.content.includes("(Invalid deck URL)"), true);

            // Valid Archidekt URL is normalized and wrapped in <...>
            await notifyProgress({
                data: {
                    before: harness.fft.database.makeDataSnapshot({ name: "Alice", selected: "Atraxa" }, "rooms/DISCRD1/players/h1"),
                    after: harness.fft.database.makeDataSnapshot({
                        name: "Alice",
                        selected: "Atraxa",
                        isLegal: true,
                        deckPrice: 40,
                        deck: "HTTPS://ARCHIDEKT.COM/decks/12345"
                    }, "rooms/DISCRD1/players/h1")
                },
                params: { roomId: "DISCRD1", playerId: "h1" }
            });
            assert.equal(harness.fetchCalls.length, 3);
            const validPayload = JSON.parse(harness.fetchCalls[2].options.body);
            assert.equal(validPayload.content.includes("<https://archidekt.com/decks/12345>"), true);
        });

        it("rejects prototype-property keys (__proto__, constructor, toString, valueOf, hasOwnProperty) across player endpoints", async () => {
            harness.resetAll({
                rooms: {
                    PROTO1: {
                        hostUid: "h1",
                        memberUids: { h1: true, p2: true },
                        settings: { status: "waiting", createdAt: 1000 },
                        players: {
                            h1: { uid: "h1", name: "Host", isHost: true },
                            p2: { uid: "p2", name: "P2", isHost: false }
                        }
                    }
                }
            });

            const refreshPrices = harness.fft.wrap(funcs.hostRefreshRoomPrices);
            const declareWinner = harness.fft.wrap(funcs.hostDeclareWinner);
            const kickPlayer = harness.fft.wrap(funcs.hostKickPlayer);
            const clearPlayer = harness.fft.wrap(funcs.hostClearPlayer);
            const pingPlayer = harness.fft.wrap(funcs.pingPlayer);

            const protoPayloads = ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty"];

            for (const badKey of protoPayloads) {
                const priceBody = JSON.parse(`{"${badKey}":{"deckPrice":123}}`);
                await assert.rejects(
                    () => refreshPrices({ data: { roomId: "PROTO1", priceUpdates: priceBody }, auth: makeAuthCtx("h1") }),
                    (err) => err.code === "invalid-argument"
                );
                assert.equal(({}).deckPrice, undefined);

                await assert.rejects(
                    () => declareWinner({ data: { roomId: "PROTO1", winnerId: badKey }, auth: makeAuthCtx("h1") }),
                    (err) => err.code === "invalid-argument"
                );
                await assert.rejects(
                    () => kickPlayer({ data: { roomId: "PROTO1", targetId: badKey }, auth: makeAuthCtx("h1") }),
                    (err) => err.code === "invalid-argument"
                );
                await assert.rejects(
                    () => clearPlayer({ data: { roomId: "PROTO1", targetId: badKey }, auth: makeAuthCtx("h1") }),
                    (err) => err.code === "invalid-argument"
                );
                await assert.rejects(
                    () => pingPlayer({ data: { roomId: "PROTO1", targetId: badKey }, auth: makeAuthCtx("p2") }),
                    (err) => err.code === "invalid-argument"
                );
            }
            assert.equal(harness.db.root.rooms.PROTO1.pings, undefined);
            assert.equal(harness.db.root.rooms.PROTO1.history, undefined);
        });

        it("rejects boolean/blank/array/object numeric coercion in hostRefreshRoomPrices and sanitizeBlindPickData", async () => {
            harness.resetAll({
                rooms: {
                    NUM1: {
                        hostUid: "h1",
                        memberUids: { h1: true, p2: true },
                        settings: { status: "rolling", blindDraft: true, revealed: false, createdAt: 1000 },
                        players: {
                            h1: { uid: "h1", name: "Host", isHost: true },
                            p2: { uid: "p2", name: "P2", isHost: false, wotcBracket: 2 }
                        }
                    }
                }
            });

            const refreshPrices = harness.fft.wrap(funcs.hostRefreshRoomPrices);
            const submitBlind = harness.fft.wrap(funcs.submitBlindPick);

            const badValues = ["", "   ", false, true, [], {}];
            for (const badVal of badValues) {
                for (const field of ["wotcBracket", "deckBracket", "deckSize", "deckPrice", "lockedDeckPrice", "deckSalt"]) {
                    await assert.rejects(
                        () => refreshPrices({ data: { roomId: "NUM1", priceUpdates: { p2: { [field]: badVal } } }, auth: makeAuthCtx("h1") }),
                        (err) => err.code === "invalid-argument",
                        `hostRefreshRoomPrices should reject ${field}=${JSON.stringify(badVal)}`
                    );
                    await assert.rejects(
                        () => submitBlind({ data: { roomId: "NUM1", pickData: { selected: "Atraxa", [field]: badVal } }, auth: makeAuthCtx("p2") }),
                        (err) => err.code === "invalid-argument",
                        `submitBlindPick should reject ${field}=${JSON.stringify(badVal)}`
                    );
                }
            }

            // null still deletes explicitly nullable fields in hostRefreshRoomPrices
            const nullDel = await refreshPrices({
                data: { roomId: "NUM1", priceUpdates: { p2: { wotcBracket: null } } },
                auth: makeAuthCtx("h1")
            });
            assert.equal(nullDel.success, true);
            assert.equal(harness.db.root.rooms.NUM1.players.p2.wotcBracket, undefined);
        });

        it("handles forceFresh string coercion cleanly and shares cooldown across leading-zero collectionIds", async () => {
            registerUserAndToken("tok_coll_u1", "coll_u1", "google.com");
            const authHeader = { authorization: "Bearer tok_coll_u1" };

            let seenForceFresh = [];
            const insightsHandler = archidektMod._handlers.createGetCollectionInsightsHandler({
                fetchArchidektCollection: async (id, opts) => {
                    seenForceFresh.push({ fn: "insights", id, forceFresh: opts.forceFresh });
                    return [];
                }
            });
            const compareHandler = archidektMod._handlers.createCompareDecksHandler({
                fetchArchidektCollection: async (id, opts) => {
                    seenForceFresh.push({ fn: "compare", id, forceFresh: opts.forceFresh });
                    return [{ card: { oracleCard: { name: "Sol Ring" } }, quantity: 1 }];
                }
            });

            await harness.invokeHttp(insightsHandler, {
                method: "POST", headers: authHeader,
                body: { collectionId: "12345", forceFresh: "false" }
            });
            await harness.invokeHttp(insightsHandler, {
                method: "POST", query: { stream: "true" },
                headers: { ...authHeader, accept: "text/event-stream" },
                body: { collectionId: "12345", forceFresh: "false" }
            });
            await harness.invokeHttp(compareHandler, {
                method: "POST", headers: authHeader,
                body: { collectionId: "12345", forceFresh: "false", customDecks: [{ name: "D", text: "1 Sol Ring" }] }
            });
            await harness.invokeHttp(compareHandler, {
                method: "POST", headers: authHeader,
                body: { collectionId: "12345", forceFresh: "true", customDecks: [{ name: "D", text: "1 Sol Ring" }] }
            });

            assert.deepEqual(seenForceFresh, [
                { fn: "insights", id: "12345", forceFresh: false },
                { fn: "insights", id: "12345", forceFresh: false },
                { fn: "compare", id: "12345", forceFresh: false },
                { fn: "compare", id: "12345", forceFresh: true }
            ]);

            // Leading-zero bypass blocked in fetchArchidektCollection cooldown
            const tmpCacheFile = path.join(os.tmpdir(), "archidekt_coll_777888.json");
            try { if (fs.existsSync(tmpCacheFile)) fs.unlinkSync(tmpCacheFile); } catch (_) {}

            let fetchCalls = 0;
            const mockFetch = async () => {
                fetchCalls++;
                return {
                    ok: true,
                    status: 200,
                    headers: new Map(),
                    async json() { return { count: 1, results: [{ id: 1, card: { oracleCard: { name: "Sol Ring" } } }] }; }
                };
            };

            await archidektMod.fetchArchidektCollection("777888", { forceFresh: true }, null, { fetchWithRetry: mockFetch });
            assert.equal(fetchCalls, 1);

            await assert.rejects(
                () => archidektMod.fetchArchidektCollection("0777888", { forceFresh: true }, null, { fetchWithRetry: mockFetch }),
                (err) => err instanceof httpSec.HttpError && err.statusCode === 429
            );
            assert.equal(fetchCalls, 1);
            try { if (fs.existsSync(tmpCacheFile)) fs.unlinkSync(tmpCacheFile); } catch (_) {}
        });

        it("joinRoom enforces 6-player limit atomically via transaction under concurrent calls", async () => {
            harness.resetAll({
                rooms: {
                    RACE5: {
                        hostUid: "u1",
                        memberUids: { u1: true, u2: true, u3: true, u4: true, u5: true },
                        settings: { status: "waiting", draftFormat: "async_draft", createdAt: 1000 },
                        players: {
                            u1: { uid: "u1", name: "P1", isHost: true },
                            u2: { uid: "u2", name: "P2" },
                            u3: { uid: "u3", name: "P3" },
                            u4: { uid: "u4", name: "P4" },
                            u5: { uid: "u5", name: "P5" }
                        }
                    }
                }
            });

            const joinRoom = harness.fft.wrap(funcs.joinRoom);
            const results = await Promise.allSettled([
                joinRoom({ data: { roomId: "RACE5", player: { name: "P6" } }, auth: makeAuthCtx("u6") }),
                joinRoom({ data: { roomId: "RACE5", player: { name: "P7" } }, auth: makeAuthCtx("u7") })
            ]);

            const fulfilled = results.filter(r => r.status === "fulfilled");
            const rejected = results.filter(r => r.status === "rejected");
            assert.equal(fulfilled.length, 1);
            assert.equal(rejected.length, 1);
            assert.equal(rejected[0].reason.code, "resource-exhausted");
            assert.equal(Object.keys(harness.db.root.rooms.RACE5.players).length, 6);
            assert.equal(harness.db.accessLog.some(a => a.op === "transaction" && a.path === "rooms/RACE5"), true);
        });

        it("hostDeclareWinner resolves room_secret_picks via winner.uid || winnerId fallback", async () => {
            harness.resetAll({
                rooms: {
                    LEG1: {
                        hostUid: "h1",
                        memberUids: { h1: true },
                        settings: { status: "rolling", blindDraft: true, createdAt: 1000 },
                        players: {
                            h1: { uid: "h1", name: "Host", isHost: true },
                            legacyP2: { name: "LegacyP2", isHost: false } // no .uid property
                        }
                    }
                },
                room_secret_picks: {
                    LEG1: {
                        legacyP2: { selected: "Yuriko, the Tiger's Shadow", deckPrice: 44 }
                    }
                }
            });

            const declareWinner = harness.fft.wrap(funcs.hostDeclareWinner);
            const res = await declareWinner({ data: { roomId: "LEG1", winnerId: "legacyP2" }, auth: makeAuthCtx("h1") });
            assert.equal(res.success, true);

            const history = Object.values(harness.db.root.rooms.LEG1.history || {});
            assert.equal(history.length, 1);
            assert.equal(history[0].commander, "Yuriko, the Tiger's Shadow");
            assert.equal(history[0].participants.legacyP2.commander, "Yuriko, the Tiger's Shadow");
            assert.equal(history[0].participants.legacyP2.price, 44);
        });

        it("rejects javascript: image_url in insights.js/sets.js, blocks // & javascript: in safeParseDeckIdentifier, and cleans up in cleanupInactiveRooms", async () => {
            // 1. insights.js & sets.js reject javascript: image URLs
            const insightsRes = await insightsMod.computeCollectionInsights([
                {
                    name: "Sol Ring",
                    set: "cmr",
                    collectorNumber: "297",
                    image_url: "javascript:alert(1)",
                    prices: { tcg: 2.0 },
                    type_line: "Artifact"
                }
            ]);
            assert.equal(insightsRes.crownJewels[0].imageUrl, "https://api.scryfall.com/cards/cmr/297?format=image");

            const lookup = setsMod.buildCollectionLookup([
                {
                    name: "Sol Ring",
                    set: "cmr",
                    collectorNumber: "297",
                    scryfall_image: "javascript:alert(1)"
                }
            ], []);
            const solEntry = lookup.byName.get("sol ring");
            assert.equal(solEntry.printDetails[0].imageUrl, "https://api.scryfall.com/cards/cmr/297?format=image");

            // 2. safeParseDeckIdentifier rejects // and javascript:
            assert.equal(archidektMod._internals.safeParseDeckIdentifier("//evil.com/archidekt.com/decks/1"), null);
            assert.equal(archidektMod._internals.safeParseDeckIdentifier("javascript:alert(1)//archidekt.com/decks/1"), null);
            assert.equal(archidektMod._internals.safeParseDeckIdentifier("data:text/html,archidekt.com/decks/1"), null);

            // 3. cleanupInactiveRooms clears room_secret_picks and skips malformed keys
            const oldTime = Date.now() - (12 * 60 * 60 * 1000);
            harness.resetAll({
                rooms: {
                    OLD_EMPTY: { settings: { createdAt: oldTime }, players: {} }
                },
                webhooks: {
                    OLD_EMPTY: { url: "https://discord.com/api/webhooks/1/a" }
                },
                room_secret_picks: {
                    OLD_EMPTY: { u1: { selected: "SecretCmdr" } }
                }
            });
            const cleanupFn = harness.fft.wrap(funcs.cleanupInactiveRooms);
            await cleanupFn({});
            assert.equal(harness.db.root.rooms.OLD_EMPTY, undefined);
            assert.equal(harness.db.root.webhooks.OLD_EMPTY, undefined);
            assert.equal(harness.db.root.room_secret_picks?.OLD_EMPTY, undefined);
        });

        it("recovers and backfills legacy pre-v12.3 rooms (missing hostUid, memberUids, joinedRooms) without weakening host auth", async () => {
            harness.resetAll({
                rooms: {
                    LEGACY1: {
                        settings: { status: "rolling", createdAt: 1700000000000, draftFormat: "independent" },
                        players: {
                            p_legacy_host_1: { uid: "legacy_host_uid", name: "Ollie", isHost: true, joinedAt: 1000 },
                            p_legacy_friend_2: { uid: "legacy_friend_uid", name: "Sam", isHost: false, joinedAt: 2000 }
                        }
                    },
                    OTHER99: {
                        settings: { status: "waiting", createdAt: 1700000005000 },
                        players: {
                            p_stranger: { uid: "stranger_uid", name: "Stranger", isHost: true, joinedAt: 1000 }
                        }
                    }
                }
            });

            const getMyRooms = harness.fft.wrap(funcs.getMyRooms);
            const joinRoom = harness.fft.wrap(funcs.joinRoom);
            const resetLobby = harness.fft.wrap(funcs.hostResetLobby);

            // 1. Host discovers their legacy room via getMyRooms (even with empty users/*/joinedRooms)
            const hostRooms = await getMyRooms({ data: {}, auth: makeAuthCtx("legacy_host_uid") });
            assert.equal(hostRooms.rooms.length, 1);
            assert.equal(hostRooms.rooms[0].code, "LEGACY1");
            assert.equal(hostRooms.rooms[0].isHost, true);
            assert.equal(hostRooms.rooms[0].myPlayerId, "p_legacy_host_1");

            // 2. Backfill populated hostUid, memberUids, and users/*/joinedRooms for host + friends (not strangers)
            assert.equal(harness.db.root.rooms.LEGACY1.hostUid, "legacy_host_uid");
            assert.equal(harness.db.root.rooms.LEGACY1.memberUids.legacy_host_uid, true);
            assert.equal(harness.db.root.rooms.LEGACY1.memberUids.legacy_friend_uid, true);
            assert.equal(harness.db.root.users.legacy_host_uid.joinedRooms.LEGACY1, true);
            assert.equal(harness.db.root.users.legacy_friend_uid.joinedRooms.LEGACY1, true);
            assert.equal(harness.db.root.rooms.OTHER99.hostUid, undefined);

            // 3. Friend discovers LEGACY1 with isHost: false and is blocked from host-only actions
            const friendRooms = await getMyRooms({ data: {}, auth: makeAuthCtx("legacy_friend_uid") });
            assert.equal(friendRooms.rooms.length, 1);
            assert.equal(friendRooms.rooms[0].code, "LEGACY1");
            assert.equal(friendRooms.rooms[0].isHost, false);
            assert.equal(friendRooms.rooms[0].myPlayerId, "p_legacy_friend_2");

            await assert.rejects(
                () => resetLobby({ data: { roomId: "LEGACY1" }, auth: makeAuthCtx("legacy_friend_uid") }),
                (err) => err.code === "permission-denied"
            );

            // 4. Re-joining an unmigrated legacy room via joinRoom preserves hostUid and isHost
            harness.resetAll({
                rooms: {
                    LEGACY2: {
                        settings: { status: "waiting", createdAt: 1700000000000 },
                        players: {
                            p_old_host: { uid: "host_uid_2", name: "Host2", isHost: true, joinedAt: 1000 }
                        }
                    }
                }
            });
            const rejoined = await joinRoom({
                data: { roomId: "LEGACY2", player: { name: "Host2" } },
                auth: makeAuthCtx("host_uid_2")
            });
            assert.equal(rejoined.isHost, true);
            assert.equal(rejoined.playerId, "p_old_host");
            assert.equal(harness.db.root.rooms.LEGACY2.hostUid, "host_uid_2");
            assert.equal(harness.db.root.rooms.LEGACY2.memberUids.host_uid_2, true);
        });

        it("compareCollectionToSet separates same-set collector numbers (#66 vs #206) in distinct and all modes", async () => {
            const prefetchedAllSets = [{ code: "tst", name: "Test Set", released_at: "2025-01-01", set_type: "expansion", card_count: 250 }];
            const prefetchedSetCards = {
                setInfo: prefetchedAllSets[0],
                cards: [
                    {
                        id: "c66", name: "Dreaded Bat-Cloud", cleanName: "dreaded bat-cloud",
                        set: "tst", collector_number: "66", rarity: "rare", type_line: "Creature — Bat",
                        mana_cost: "{2}{B}", colors: ["B"], color_identity: ["B"],
                        image_url: "https://cards.scryfall.io/normal/66.jpg",
                        scryfall_uri: "https://scryfall.com/card/tst/66",
                        finish: "Normal", is_foil: false, possible_finishes: ["nonfoil"],
                        prices: { numericUsd: 2, numericEur: 1.5 }, is_basic_land: false
                    },
                    {
                        id: "c206", name: "Dreaded Bat-Cloud", cleanName: "dreaded bat-cloud",
                        set: "tst", collector_number: "206", rarity: "rare", type_line: "Creature — Bat",
                        mana_cost: "{2}{B}", colors: ["B"], color_identity: ["B"],
                        image_url: "https://cards.scryfall.io/normal/206.jpg",
                        scryfall_uri: "https://scryfall.com/card/tst/206",
                        finish: "Normal", is_foil: false, possible_finishes: ["nonfoil"],
                        prices: { numericUsd: 5, numericEur: 4 }, is_basic_land: false
                    }
                ]
            };
            const collectionItems = [
                { name: "Dreaded Bat-Cloud", setCode: "tst", collectorNumber: "66", quantity: 3, finish: "Normal" },
                { name: "Dreaded Bat-Cloud", setCode: "tst", collectorNumber: "206", quantity: 1, finish: "Normal" }
            ];

            // 1. Distinct mode: 1 row (#66), exact_card_qty = 3, owned_qty = 4 total in set, same_set_variants_summary includes 1x #206
            const distinctRes = await setsMod.compareCollectionToSet({
                collectionItems, setCode: "tst", matchMode: "exact", setScope: "distinct",
                prefetchedSetCards, prefetchedAllSets
            });
            assert.equal(distinctRes.cards.length, 1);
            assert.equal(distinctRes.cards[0].collector_number, "66");
            assert.equal(distinctRes.cards[0].exact_card_qty, 3);
            assert.equal(distinctRes.cards[0].owned_qty, 4);
            assert.equal(distinctRes.cards[0].same_set_variants_owned.length, 1);
            assert.equal(distinctRes.cards[0].same_set_variants_owned[0].collectorNumber, "206");
            assert.equal(distinctRes.cards[0].same_set_variants_owned[0].quantity, 1);
            assert.match(distinctRes.cards[0].same_set_variants_summary, /1x #206/);

            // 2. All variants mode (exact AND name): #66 has 3x, #206 has 1x (never merged to 4x on both rows)
            for (const mode of ["exact", "name"]) {
                const allRes = await setsMod.compareCollectionToSet({
                    collectionItems, setCode: "tst", matchMode: mode, setScope: "all",
                    prefetchedSetCards, prefetchedAllSets
                });
                assert.equal(allRes.cards.length, 2);
                const row66 = allRes.cards.find(c => c.collector_number === "66");
                const row206 = allRes.cards.find(c => c.collector_number === "206");
                assert.equal(row66.owned_qty, 3);
                assert.equal(row66.exact_card_qty, 3);
                assert.match(row66.same_set_variants_summary, /1x #206/);
                assert.equal(row206.owned_qty, 1);
                assert.equal(row206.exact_card_qty, 1);
                assert.match(row206.same_set_variants_summary, /3x #66/);
            }
        });
    });
});
