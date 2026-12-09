import { auth, functions } from './firebase-setup.js?v=12.10';
import { httpsCallable } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-functions.js";
import { setSafeText, delegateEvent } from './security-utils.js?v=12.10';

let activeAdminSwitchView = null;
let adminAuthListenerBound = false;
let lastCheckedAdminUid = null;

function setAdminButtonsVisible(visible) {
    const sideBtn = document.getElementById('cdSidebarAdminBtn');
    const modalBtn = document.getElementById('accountModalAdminBtn');
    if (sideBtn) sideBtn.style.display = visible ? 'flex' : 'none';
    if (modalBtn) modalBtn.style.display = visible ? 'block' : 'none';
}

async function syncAdminButtonVisibility(user) {
    if (!user || user.isAnonymous) {
        lastCheckedAdminUid = null;
        setAdminButtonsVisible(false);
        return;
    }
    if (lastCheckedAdminUid === user.uid) return;
    lastCheckedAdminUid = user.uid;
    try {
        const checkAdminFn = httpsCallable(functions, 'checkAdminStatus');
        const result = await checkAdminFn();
        const isAdmin = result?.data?.isAdmin === true;
        if (auth.currentUser?.uid === user.uid) {
            setAdminButtonsVisible(isAdmin);
        }
    } catch (_) {
        setAdminButtonsVisible(false);
    }
}

function extractPushInfo(uData) {
    const platforms = new Set();
    let tokenCount = 0;

    if (Array.isArray(uData?.pushPlatforms)) {
        uData.pushPlatforms.forEach((p) => {
            if (typeof p === 'string' && p.trim()) platforms.add(p.trim());
        });
    } else if (typeof uData?.pushPlatforms === 'string' && uData.pushPlatforms.trim()) {
        uData.pushPlatforms.split(',').forEach((p) => {
            if (p.trim()) platforms.add(p.trim());
        });
    }

    if (typeof uData?.fcmTokenCount === 'number' && uData.fcmTokenCount > 0) {
        tokenCount = uData.fcmTokenCount;
    }

    const rawTokens = uData?.fcmTokens;
    if (rawTokens && typeof rawTokens === 'object' && !Array.isArray(rawTokens)) {
        if (typeof rawTokens.count === 'number' || Array.isArray(rawTokens.platforms) || rawTokens.redacted === true) {
            if (typeof rawTokens.count === 'number') {
                tokenCount = Math.max(tokenCount, rawTokens.count);
            }
            if (Array.isArray(rawTokens.platforms)) {
                rawTokens.platforms.forEach((p) => {
                    if (typeof p === 'string' && p.trim()) platforms.add(p.trim());
                });
            }
        } else {
            const entries = Object.values(rawTokens);
            if (entries.length > 0) {
                tokenCount = Math.max(tokenCount, entries.length);
                entries.forEach((v) => {
                    platforms.add(typeof v === 'string' && v.trim() ? v.trim() : 'Legacy');
                });
            }
        }
    }

    const hasPush = Boolean(uData?.hasPushTokens) || tokenCount > 0 || platforms.size > 0;
    let pushDisplay = 'None ❌';
    if (hasPush) {
        if (platforms.size > 0) {
            pushDisplay = Array.from(platforms)
                .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
                .join(', ') + ' ✅';
        } else {
            pushDisplay = `Configured (${tokenCount || 1}) ✅`;
        }
    }
    return { hasPush, pushDisplay };
}

function createEl(tag, opts = {}) {
    const el = document.createElement(tag);
    if (opts.id) el.id = opts.id;
    if (opts.className) el.className = opts.className;
    if (opts.type) el.type = opts.type;
    if (opts.style) el.style.cssText = opts.style;
    if (opts.title !== undefined) el.title = String(opts.title);
    if (opts.text !== undefined) setSafeText(el, opts.text);
    if (opts.dataset) {
        Object.entries(opts.dataset).forEach(([k, v]) => {
            el.dataset[k] = String(v);
        });
    }
    return el;
}

export function initAdminModule(utils) {
    const { showToast, switchView, getRoomCreationTime, playSound } = utils;
    activeAdminSwitchView = switchView;

    if (!adminAuthListenerBound) {
        adminAuthListenerBound = true;
        window.addEventListener('global-auth-changed', (e) => {
            const user = e?.detail?.user;
            if (!user || user.isAnonymous) {
                lastCheckedAdminUid = null;
                setAdminButtonsVisible(false);
                document.getElementById('adminStats')?.replaceChildren();
                document.getElementById('adminRoomList')?.replaceChildren();
                if (document.getElementById('view-admin')?.classList.contains('active') && typeof activeAdminSwitchView === 'function') {
                    activeAdminSwitchView('view-landing', false);
                }
            } else {
                syncAdminButtonVisibility(user);
            }
        });
        if (auth.currentUser && !auth.currentUser.isAnonymous) {
            syncAdminButtonVisibility(auth.currentUser);
        }
    }

    const syncBtn = document.getElementById('syncArchivesBtn');
    if (syncBtn) {
        syncBtn.onclick = () => window.adminSyncArchives();
    }
    const pruneBtn = document.getElementById('pruneRoomsBtn');
    if (pruneBtn) {
        pruneBtn.onclick = () => window.adminPruneRooms();
    }
    const exitBtn = document.getElementById('exitAdminBtn');
    if (exitBtn) {
        exitBtn.onclick = () => window.location.reload();
    }

    const listDivRef = document.getElementById('adminRoomList');
    if (listDivRef) {
        delegateEvent(listDivRef, 'click', 'button[data-action]', (_event, btn) => {
            const action = btn.dataset.action;
            if (action === 'tab-rooms') return window.switchAdminTab('rooms');
            if (action === 'tab-users') return window.switchAdminTab('users');
            if (action === 'view-room') return window.adminViewRoom(btn.dataset.roomCode);
            if (action === 'delete-room') return window.adminDeleteRoom(btn.dataset.roomCode);
            if (action === 'ping-user') return window.adminTestPing(btn.dataset.uid, btn);
            if (action === 'wipe-tokens') return window.adminClearTokens(btn.dataset.uid);
        });
    }

    window.enterAdminMode = async () => {
        const user = auth.currentUser;
        if (!user || user.isAnonymous) {
            showToast("Access Denied: You must sign in with a linked account to access Admin Mode.", true);
            return;
        }

        try {
            const checkAdminFn = httpsCallable(functions, 'checkAdminStatus');
            const result = await checkAdminFn();
            const isAdmin = result?.data?.isAdmin === true;

            if (isAdmin) {
                switchView('view-admin');
                initAdmin();
            } else {
                showToast("Access Denied: You do not have Admin privileges.", true);
            }
        } catch (e) {
            console.error("Admin check failed:", e);
            showToast("Error checking admin status.", true);
        }
    };

    window.adminTestPing = async (targetUid, btnEl = null) => {
        playSound('sfx-click');
        const btn = btnEl || Array.from(document.querySelectorAll('#adminRoomList button[data-action="ping-user"]'))
            .find((b) => b.dataset.uid === targetUid) || null;
        if (btn) {
            setSafeText(btn, "Sending...");
            btn.disabled = true;
        }

        try {
            const pingFn = httpsCallable(functions, 'adminTestPing');
            const res = await pingFn({ targetUid: targetUid });
            showToast(`Test ping sent! (${res?.data?.debug || 'OK'})`, false, 6000, true);
        } catch (e) {
            showToast("Ping failed: " + e.message, true);
        } finally {
            if (btn) {
                setSafeText(btn, "🔔 Ping");
                btn.disabled = false;
            }
        }
    };

    window.adminClearTokens = async (targetUid) => {
        if (confirm(`Wipe all push notification tokens for this user?`)) {
            playSound('sfx-click');
            try {
                const wipeFn = httpsCallable(functions, 'adminClearTokens');
                await wipeFn({ targetUid: targetUid });
                showToast("Tokens wiped!", false, 3000, true);
                initAdmin();
            } catch (e) {
                showToast("Failed to wipe tokens: " + e.message, true);
            }
        }
    };

    async function initAdmin() {
        const listDiv = document.getElementById('adminRoomList');
        const statsDiv = document.getElementById('adminStats');
        if (!listDiv) return;

        delegateEvent(listDiv, 'click', 'button[data-action]', (_event, btn) => {
            const action = btn.dataset.action;
            if (action === 'tab-rooms') return window.switchAdminTab('rooms');
            if (action === 'tab-users') return window.switchAdminTab('users');
            if (action === 'view-room') return window.adminViewRoom(btn.dataset.roomCode);
            if (action === 'delete-room') return window.adminDeleteRoom(btn.dataset.roomCode);
            if (action === 'ping-user') return window.adminTestPing(btn.dataset.uid, btn);
            if (action === 'wipe-tokens') return window.adminClearTokens(btn.dataset.uid);
        });

        const loadingP = createEl('p', {
            style: 'color:var(--gold); animation: blink 1s infinite;',
            text: 'Fetching global archives...'
        });
        listDiv.replaceChildren(loadingP);

        try {
            const getAdminDataFn = httpsCallable(functions, 'getAdminData');
            const result = await getAdminDataFn();
            const rooms = (result?.data?.rooms && typeof result.data.rooms === 'object') ? result.data.rooms : {};
            const stats = (result?.data?.stats && typeof result.data.stats === 'object') ? result.data.stats : {};
            const users = (result?.data?.users && typeof result.data.users === 'object') ? result.data.users : {};

            if (statsDiv) {
                const statsRow = createEl('div', {
                    style: 'display: flex; justify-content: space-around; text-align: center;'
                });
                const statItems = [
                    ['Total Players:', Number(stats.totalPlayers) || 0],
                    ['Active Rooms:', Number(stats.activeRooms) || 0],
                    ['Cmdrs Rolled:', Number(stats.commandersRolled) || 0],
                    ['Linked Users:', Object.keys(users).length]
                ];
                statItems.forEach(([labelText, valueNum]) => {
                    const box = createEl('div');
                    const strong = createEl('strong', { text: labelText });
                    const br = document.createElement('br');
                    const valSpan = createEl('span', {
                        style: 'color:var(--gold); font-size:1.2rem;',
                        text: String(valueNum)
                    });
                    box.append(strong, br, valSpan);
                    statsRow.appendChild(box);
                });
                statsDiv.replaceChildren(statsRow);
            }

            const frag = document.createDocumentFragment();

            const tabsRow = createEl('div', {
                style: 'display:flex; gap:10px; margin-bottom:20px; justify-content:center;'
            });
            const btnTabRooms = createEl('button', {
                id: 'btnTabRooms',
                type: 'button',
                className: 'select-btn',
                style: 'flex:1; padding:10px; background:var(--gold); color:black; border:1px solid var(--gold); font-weight:bold;',
                text: 'Active Rooms',
                dataset: { action: 'tab-rooms' }
            });
            const btnTabUsers = createEl('button', {
                id: 'btnTabUsers',
                type: 'button',
                className: 'select-btn',
                style: 'flex:1; padding:10px; background:#222; color:white; border:1px solid var(--gold); font-weight:bold;',
                text: 'Linked Users',
                dataset: { action: 'tab-users' }
            });
            tabsRow.append(btnTabRooms, btnTabUsers);
            frag.appendChild(tabsRow);

            const contentRooms = createEl('div', {
                id: 'contentRooms',
                style: 'display:block; width:100%; overflow-x:auto; padding-bottom:15px;'
            });

            const roomEntries = Object.entries(rooms);
            if (roomEntries.length === 0) {
                contentRooms.appendChild(createEl('p', { text: 'No active challenges found.' }));
            } else {
                const table = createEl('table', {
                    style: 'width:100%; border-collapse: collapse; color: #ccc; font-size: 0.9rem;'
                });
                const thead = createEl('thead');
                const headRow = createEl('tr', {
                    style: 'border-bottom: 1px solid #444; text-align:left; color:var(--gold); font-family:Cinzel;'
                });
                ['Code', 'Created', 'Host', 'Players', 'Status', 'Action'].forEach((col, idx) => {
                    headRow.appendChild(createEl('th', {
                        style: idx === 5 ? 'padding:10px; text-align:center;' : 'padding:10px;',
                        text: col
                    }));
                });
                thead.appendChild(headRow);
                table.appendChild(thead);

                const tbody = createEl('tbody');
                const sortedRooms = roomEntries.sort(([, a], [, b]) => {
                    const timeA = getRoomCreationTime(a) || 0;
                    const timeB = getRoomCreationTime(b) || 0;
                    return timeB - timeA;
                });

                sortedRooms.forEach(([code, data]) => {
                    if (!data || !data.settings) return;
                    const cTime = getRoomCreationTime(data);
                    const dateStr = cTime
                        ? new Date(cTime).toLocaleDateString() + ' ' + new Date(cTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'Unknown';
                    const players = (data.players && typeof data.players === 'object') ? data.players : {};
                    const playerValues = Object.values(players);
                    const pCount = Object.keys(players).length;
                    const host = playerValues.find(p => p && p.isHost)?.name || 'Unknown';
                    const status = String(data.settings?.status || 'waiting');
                    const playersList = playerValues.map(p => (p && p.name !== undefined && p.name !== null) ? String(p.name) : '').filter(Boolean).join(', ');

                    const tr = createEl('tr', { style: 'border-bottom: 1px solid #222;' });
                    tr.appendChild(createEl('td', {
                        style: 'padding:10px; font-weight:bold; color:#fff;',
                        title: 'Players: ' + playersList,
                        text: code
                    }));
                    tr.appendChild(createEl('td', {
                        style: 'padding:10px; color:#888;',
                        text: dateStr
                    }));
                    tr.appendChild(createEl('td', {
                        style: 'padding:10px;',
                        text: host
                    }));
                    tr.appendChild(createEl('td', {
                        style: 'padding:10px;',
                        text: `${pCount}/6`
                    }));
                    tr.appendChild(createEl('td', {
                        style: 'padding:10px; text-transform:capitalize;',
                        text: status
                    }));

                    const actionTd = createEl('td', { style: 'padding:10px; text-align:center;' });
                    const inspectBtn = createEl('button', {
                        type: 'button',
                        style: 'padding:5px 10px; font-size:0.75rem; background:transparent; border:1px solid var(--gold); color:var(--gold); margin-right:5px;',
                        text: 'Inspect',
                        dataset: { action: 'view-room', roomCode: code }
                    });
                    const deleteBtn = createEl('button', {
                        type: 'button',
                        style: 'padding:5px 10px; font-size:0.75rem; background:transparent; border:1px solid #ff4444; color:#ff9999;',
                        text: 'Delete',
                        dataset: { action: 'delete-room', roomCode: code }
                    });
                    actionTd.append(inspectBtn, deleteBtn);
                    tr.appendChild(actionTd);
                    tbody.appendChild(tr);
                });

                table.appendChild(tbody);
                contentRooms.appendChild(table);
            }
            frag.appendChild(contentRooms);

            const contentUsers = createEl('div', {
                id: 'contentUsers',
                style: 'display:none; width:100%; overflow-x:auto; padding-bottom:15px;'
            });

            const userEntries = Object.entries(users);
            if (userEntries.length === 0) {
                contentUsers.appendChild(createEl('p', { text: 'No linked users found.' }));
            } else {
                const uTable = createEl('table', {
                    style: 'width:100%; border-collapse: collapse; color: #ccc; font-size: 0.9rem;'
                });
                const uThead = createEl('thead');
                const uHeadRow = createEl('tr', {
                    style: 'border-bottom: 1px solid #444; text-align:left; color:var(--gold); font-family:Cinzel;'
                });
                ['User ID', 'Name', 'Linked Via', 'Total Wins', 'Push Alerts'].forEach((col) => {
                    uHeadRow.appendChild(createEl('th', { style: 'padding:10px;', text: col }));
                });
                uThead.appendChild(uHeadRow);
                uTable.appendChild(uThead);

                const uTbody = createEl('tbody');
                userEntries.forEach(([uid, uData]) => {
                    const name = uData?.profile?.nickname || 'Unknown';
                    const provider = uData?.profile?.provider || 'Unknown';
                    const wins = Number(uData?.stats?.wins) || 0;
                    const { hasPush, pushDisplay } = extractPushInfo(uData);

                    const tr = createEl('tr', { style: 'border-bottom: 1px solid #222;' });
                    tr.appendChild(createEl('td', {
                        style: 'padding:10px; font-family:monospace; font-size:0.8rem; color:#888;',
                        text: uid
                    }));
                    tr.appendChild(createEl('td', {
                        style: 'padding:10px; color:#fff; font-weight:bold;',
                        text: name
                    }));
                    tr.appendChild(createEl('td', {
                        style: 'padding:10px; color:#aaa;',
                        text: provider
                    }));
                    tr.appendChild(createEl('td', {
                        style: 'padding:10px;',
                        text: String(wins)
                    }));

                    const pushTd = createEl('td', { style: 'padding:10px;' });
                    pushTd.appendChild(document.createTextNode(pushDisplay));
                    if (hasPush) {
                        pushTd.appendChild(document.createElement('br'));
                        const pingBtn = createEl('button', {
                            type: 'button',
                            className: 'auth-sm-btn',
                            style: 'margin-top:5px; color:var(--gold); border-color:var(--gold);',
                            text: '🔔 Ping',
                            dataset: { action: 'ping-user', uid }
                        });
                        const wipeBtn = createEl('button', {
                            type: 'button',
                            className: 'auth-sm-btn',
                            style: 'margin-top:5px; margin-left:4px; color:#ff9999; border-color:#ff4444;',
                            text: 'Wipe',
                            dataset: { action: 'wipe-tokens', uid }
                        });
                        pushTd.append(pingBtn, wipeBtn);
                    }
                    tr.appendChild(pushTd);
                    uTbody.appendChild(tr);
                });

                uTable.appendChild(uTbody);
                contentUsers.appendChild(uTable);
            }
            frag.appendChild(contentUsers);

            listDiv.replaceChildren(frag);
        } catch (e) {
            const errP = createEl('p', {
                style: 'color:#ff4444;',
                text: `Error loading rooms: ${e?.message || 'Unknown error'}`
            });
            listDiv.replaceChildren(errP);
        }
    }

    window.switchAdminTab = (tab) => {
        const btnRooms = document.getElementById('btnTabRooms');
        const btnUsers = document.getElementById('btnTabUsers');
        const contentRooms = document.getElementById('contentRooms');
        const contentUsers = document.getElementById('contentUsers');

        if (!btnRooms || !btnUsers || !contentRooms || !contentUsers) return;

        if (tab === 'rooms') {
            contentRooms.style.display = 'block';
            contentUsers.style.display = 'none';
            btnRooms.style.background = 'var(--gold)'; btnRooms.style.color = 'black';
            btnUsers.style.background = '#222'; btnUsers.style.color = 'white';
        } else {
            contentRooms.style.display = 'none';
            contentUsers.style.display = 'block';
            btnUsers.style.background = 'var(--gold)'; btnUsers.style.color = 'black';
            btnRooms.style.background = '#222'; btnRooms.style.color = 'white';
        }
    };

    window.adminDeleteRoom = async (code) => {
        if (confirm(`⚠️ WARNING ⚠️\n\nAre you sure you want to PERMANENTLY DELETE room "${code}"?\nThis cannot be undone.`)) {
            try {
                const deleteFn = httpsCallable(functions, 'adminDeleteRoom');
                await deleteFn({ roomId: code });
                showToast(`Room ${code} wiped from archives.`, false, 3000, true);
                initAdmin();
            } catch (e) {
                showToast("Delete failed: " + e.message, true);
            }
        }
    };

    window.adminSyncArchives = async () => {
        if (!confirm(`⚠️ WARNING ⚠️\n\nManually trigger the full EDHREC/Scryfall scrape?\nThis may take up to 5 minutes.`)) return;
        const btn = document.getElementById('syncArchivesBtn');
        if (btn) {
            btn.disabled = true;
            const spinner = createEl('span', { className: 'mana-spinner' });
            btn.replaceChildren(spinner, document.createTextNode(' Syncing...'));
        }
        showToast("Manual archive sync started. Please wait...", false, 5000);
        try {
            const syncFn = httpsCallable(functions, 'manualArchiveSync');
            await syncFn();
            showToast("Archives synced successfully!", false, 3000, true);
            initAdmin();
        } catch (e) {
            showToast("Sync failed: " + e.message, true);
        } finally {
            if (btn) {
                btn.disabled = false;
                setSafeText(btn, "Sync Archives");
            }
        }
    };

    window.adminPruneRooms = async () => {
        if (!confirm(`⚠️ WARNING ⚠️\n\nPrune all abandoned rooms (0 players) and stale rooms older than 30 days?`)) return;
        try {
            const pruneFn = httpsCallable(functions, 'adminPruneRooms');
            const result = await pruneFn();
            const deletedCount = result?.data?.deletedCount || 0;
            if (deletedCount > 0) {
                showToast(`Pruned ${deletedCount} abandoned/old rooms.`, false, 3000, true);
                initAdmin();
            } else {
                showToast("No abandoned rooms found.", false, 3000, true);
            }
        } catch (e) {
            showToast("Prune failed: " + e.message, true);
        }
    };

    window.adminViewRoom = async (code) => {
        try {
            const viewFn = httpsCallable(functions, 'adminViewRoom');
            const result = await viewFn({ roomId: code });
            const data = result?.data?.room;
            if (!data) return showToast("Room not found.", true);

            let details = `Room: ${code}\nStatus: ${data.settings?.status}\nFormat: ${data.settings?.draftFormat}\n\nPlayers:\n`;
            if (data.players) {
                Object.values(data.players).forEach(p => {
                    details += `- ${p.name} ${p.isHost ? '(Host)' : ''}\n`;
                    if (p.selected) details += `  Cmdr: ${p.selected}\n`;
                    let priceStr = p.lockedDeckPrice !== undefined ? p.lockedDeckPrice : p.deckPrice;
                    if (p.deck) details += `  Deck: ${p.deck} (${data.settings?.currency === 'eur' ? '€' : '$'}${priceStr})\n`;
                });
            }
            alert(details);
        } catch (e) {
            showToast("Failed to fetch details.", true);
        }
    };
}
