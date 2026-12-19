
        // ==================== UNIFIED SITE AUTHENTICATION ====================
        let currentAuthUser = null;

        function escapeHtml(str) {
            if (typeof window !== 'undefined' && window.MTGSecurity && typeof window.MTGSecurity.escapeHtml === 'function') {
                return window.MTGSecurity.escapeHtml(str);
            }
            if (str === null || str === undefined) return '';
            return String(str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;')
                .replace(/`/g, '&#96;');
        }
        window.escapeHtml = escapeHtml;
        function sanitizeHTML(str) { return escapeHtml(str); }
        window.sanitizeHTML = sanitizeHTML;

        function safeHttpUrlLocal(url, fallback = '#', opts = {}) {
            if (typeof window !== 'undefined' && window.MTGSecurity && typeof window.MTGSecurity.safeHttpUrl === 'function') {
                return window.MTGSecurity.safeHttpUrl(url, fallback, opts);
            }
            if (typeof url !== 'string') return fallback;
            const trimmed = url.trim();
            if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return fallback;
            if (opts && opts.allowRelative && /^\/(?!\/)[^\s\\]*$/.test(trimmed)) return trimmed;
            try {
                const parsed = new URL(trimmed);
                return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : fallback;
            } catch (_) {
                return fallback;
            }
        }

        function getGeminiKeyLocal() {
            if (typeof window !== 'undefined' && window.MTGSecurity && typeof window.MTGSecurity.getGeminiApiKey === 'function') {
                return window.MTGSecurity.getGeminiApiKey();
            }
            try { localStorage.removeItem('gemini_api_key'); } catch (_) {}
            try { return sessionStorage.getItem('gemini_api_key') || ''; } catch (_) { return ''; }
        }

        function setGeminiKeyLocal(val) {
            if (typeof window !== 'undefined' && window.MTGSecurity && typeof window.MTGSecurity.setGeminiApiKey === 'function') {
                window.MTGSecurity.setGeminiApiKey(val);
                return;
            }
            try { localStorage.removeItem('gemini_api_key'); } catch (_) {}
            try {
                const trimmed = typeof val === 'string' ? val.trim() : '';
                if (trimmed) sessionStorage.setItem('gemini_api_key', trimmed);
                else sessionStorage.removeItem('gemini_api_key');
            } catch (_) {}
        }

        function getFnUrlLocal(name, prodFallback) {
            if (typeof window !== 'undefined' && window.MTGSecurity && typeof window.MTGSecurity.getFunctionUrl === 'function') {
                return window.MTGSecurity.getFunctionUrl(name);
            }
            if (typeof window !== 'undefined' && typeof window.getFunctionUrl === 'function') {
                return window.getFunctionUrl(name);
            }
            return prodFallback || `https://us-central1-commander-challenge.cloudfunctions.net/${name}`;
        }

        async function getProtectedAuthHeaders(extraHeaders = {}) {
            const authObj = (typeof window !== 'undefined' && window.auth) ? window.auth : null;
            let userObj = (authObj && authObj.currentUser) || (typeof window !== 'undefined' ? window.currentUser : null);
            if (!userObj && authObj && typeof authObj.authStateReady === 'function') {
                try {
                    await authObj.authStateReady();
                    userObj = authObj.currentUser || (typeof window !== 'undefined' ? window.currentUser : null);
                } catch (_) {}
            }
            if (typeof window !== 'undefined' && window.MTGSecurity && typeof window.MTGSecurity.getAuthHeaders === 'function' && userObj) {
                return window.MTGSecurity.getAuthHeaders({ currentUser: userObj }, extraHeaders);
            }
            const headers = { ...(extraHeaders || {}) };
            if (userObj && typeof userObj.getIdToken === 'function') {
                const token = await userObj.getIdToken();
                if (token) headers.Authorization = `Bearer ${token}`;
            }
            return headers;
        }

        const localDelegatedMap = new WeakMap();
        function delegateEventLocal(rootEl, eventType, selector, handler) {
            if (typeof window !== 'undefined' && window.MTGSecurity && typeof window.MTGSecurity.delegateEvent === 'function') {
                return window.MTGSecurity.delegateEvent(rootEl, eventType, selector, handler);
            }
            if (!rootEl || typeof handler !== 'function' || !selector) return () => {};
            let perType = localDelegatedMap.get(rootEl);
            if (!perType) {
                perType = new Map();
                localDelegatedMap.set(rootEl, perType);
            }
            const key = `${eventType}::${selector}`;
            if (perType.has(key)) rootEl.removeEventListener(eventType, perType.get(key));
            const listener = (event) => {
                const match = event.target && typeof event.target.closest === 'function' ? event.target.closest(selector) : null;
                if (match && rootEl.contains(match)) handler(event, match);
            };
            perType.set(key, listener);
            rootEl.addEventListener(eventType, listener);
            return () => { rootEl.removeEventListener(eventType, listener); perType.delete(key); };
        }

        window.openCollectionTab = function(tab, options = {}) {
            // Normalize tab aliases
            const tabMap = {
                comparator: 'deck',
                deck: 'deck',
                sets: 'set',
                set: 'set',
                insights: 'collection',
                collection: 'collection',
                trade: 'trade',
                build: 'build'
            };
            const resolvedTab = tabMap[tab] || tab || 'deck';

            // 1. Direct view switch to view-collection-hub
            if (typeof window.switchView === 'function') {
                window.switchView('view-collection-hub');
            } else {
                document.querySelectorAll('.view-section').forEach(el => el.classList.remove('active'));
                const el = document.getElementById('view-collection-hub');
                if (el) el.classList.add('active');
                window.scrollTo(0, 0);
                document.body.scrollTop = 0;
            }

            // 2. Switch the active collection sub-tab
            if (typeof switchTab === 'function') {
                switchTab(resolvedTab);
            } else if (typeof window.switchTab === 'function') {
                window.switchTab(resolvedTab);
            }

            // 3. Handle upgrader drawer
            if (options && options.openUpgrader) {
                setTimeout(() => {
                    const upgraderDrawer = document.getElementById('aiUpgradesDrawer') || document.getElementById('aiUpgradeContainer') || document.getElementById('suggestImprovementsBtn');
                    if (upgraderDrawer) {
                        upgraderDrawer.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                    const expandBtn = document.getElementById('openAiUpgradeBtn') || document.getElementById('toggleUpgradesBtn');
                    if (expandBtn) expandBtn.click();
                }, 200);
            }

            // 4. Handle preloaded deck (supports both URLs/IDs and full multi-line decklists)
            if (options && options.preloadDeck) {
                const rawDeck = String(options.preloadDeck).trim();
                const isDecklistText = rawDeck.includes('\n') || /^\d+[xX]?\s+[A-Za-z]/.test(rawDeck);
                if (isDecklistText && typeof customPastedDecks !== 'undefined') {
                    const customId = `custom:${Date.now()}`;
                    const deckTitle = options.deckName || 'Imported Decklist';
                    customPastedDecks.push({
                        id: customId,
                        name: deckTitle,
                        text: rawDeck
                    });
                    activeDeckIds.add(customId);
                    deckNames[customId] = deckTitle;
                    renderDeckChips();
                    saveDecksState();
                    showToast(`Loaded "${deckTitle}" into Deck Comparator!`);
                    if (currentCollectionData && currentCollectionData.length > 0 && typeof runComparison === 'function') {
                        setTimeout(() => runComparison(), 250);
                    }
                } else if (typeof addDeck === 'function') {
                    const deckInput = document.getElementById('deckInput');
                    if (deckInput) {
                        deckInput.value = rawDeck;
                        addDeck();
                    }
                }
            }
        };

        function getUnifiedUser() {
            return window.currentUser || (window.auth && window.auth.currentUser) || null;
        }

        function updateAuthHeaderUI(user) {
            const loginBtn = document.getElementById('authLoginBtn');
            const userMenu = document.getElementById('userMenuWrapper');
            const userDisplayNameEl = document.getElementById('userDisplayName');
            const userAvatarEl = document.getElementById('userAvatar');
            const userDropdownName = document.getElementById('userDropdownName');
            const userDropdownEmail = document.getElementById('userDropdownEmail');

            currentAuthUser = (user && !user.isAnonymous) ? user : null;

            if (currentAuthUser) {
                if (loginBtn) loginBtn.style.display = 'none';
                if (userMenu) userMenu.style.display = 'inline-block';

                const name = currentAuthUser.displayName || localStorage.getItem('playerName') || currentAuthUser.email?.split('@')[0] || 'Player';
                if (userDisplayNameEl) userDisplayNameEl.textContent = name;
                if (userDropdownName) userDropdownName.textContent = name;
                if (userDropdownEmail) userDropdownEmail.textContent = currentAuthUser.email || '';

                if (userAvatarEl) {
                    const rawAvatar = currentAuthUser.photoURL || localStorage.getItem('playerAvatar');
                    const safeAvatar = safeHttpUrlLocal(rawAvatar, '');
                    if (safeAvatar) {
                        userAvatarEl.innerHTML = `<img src="${escapeHtml(safeAvatar)}" alt="${escapeHtml(name)}" style="width: 100%; height: 100%; object-fit: cover; border-radius: 50%;">`;
                    } else {
                        userAvatarEl.textContent = name.charAt(0).toUpperCase();
                    }
                }
            } else {
                if (loginBtn) {
                    loginBtn.style.display = 'inline-flex';
                    loginBtn.onclick = () => {
                        if (typeof window.openAccountModal === 'function') {
                            window.openAccountModal();
                        }
                    };
                }
                if (userMenu) userMenu.style.display = 'none';
                closeUserDropdown();
            }
            if (typeof updateCollectionStatusBadge === 'function') {
                updateCollectionStatusBadge();
            }
        }

        function toggleUserDropdown(event) {
            if (event) event.stopPropagation();
            const dropdown = document.getElementById('userDropdown');
            if (!dropdown) return;
            const isShown = dropdown.style.display === 'block';
            dropdown.style.display = isShown ? 'none' : 'block';
        }

        function closeUserDropdown() {
            const dropdown = document.getElementById('userDropdown');
            if (dropdown) dropdown.style.display = 'none';
        }

        window.addEventListener('click', (e) => {
            const userMenu = document.getElementById('userMenuWrapper');
            if (userMenu && !userMenu.contains(e.target)) {
                closeUserDropdown();
            }
        });

        function openAuthModal(defaultTab = 'signin') {
            closeUserDropdown();
            if (typeof window.openAccountModal === 'function') {
                window.openAccountModal();
            }
        }

        function closeAuthModal() {
            closeUserDropdown();
        }

        async function handleSignOut() {
            closeUserDropdown();
            if (typeof window.handleGlobalSignOut === 'function') {
                await window.handleGlobalSignOut();
            } else if (window.auth) {
                try {
                    await window.auth.signOut();
                    window.location.reload();
                } catch (e) {
                    console.error("Sign out failed:", e);
                }
            }
        }

        let isCloudSyncIncoming = false;
        let activeCollectionPrefsUnsubscribe = null;
        let activeTradeBinderUnsubscribe = null;
        let syncTradeTimeout = null;
        let syncPrefsTimeout = null;

        function sanitizeSavedCollectionForCloud(meta) {
            if (!meta || typeof meta !== 'object') return null;
            const sourceType = meta.sourceType === 'csv' ? 'csv' : (meta.sourceType === 'archidekt' ? 'archidekt' : null);
            if (!sourceType) return null;
            const clean = {
                sourceType,
                updatedAt: Number(meta.updatedAt) || Date.now()
            };
            if (typeof meta.fileName === 'string' && meta.fileName.trim()) {
                clean.fileName = meta.fileName.trim().slice(0, 256);
            }
            if (typeof meta.collectionId === 'string' && meta.collectionId.trim()) {
                clean.collectionId = meta.collectionId.trim().slice(0, 64);
            } else if (typeof meta.collectionId === 'number' && Number.isFinite(meta.collectionId)) {
                clean.collectionId = String(meta.collectionId).slice(0, 64);
            }
            if (typeof meta.collectionName === 'string' && meta.collectionName.trim()) {
                clean.collectionName = meta.collectionName.trim().slice(0, 200);
            }
            if (typeof meta.cardCount === 'number' && Number.isFinite(meta.cardCount) && meta.cardCount >= 0) {
                clean.cardCount = Math.min(200000, Math.round(meta.cardCount));
            }
            return clean;
        }

        function syncCollectionPrefsToCloud() {
            const user = currentAuthUser || getUnifiedUser();
            if (!user || user.isAnonymous) return;
            if (isCloudSyncIncoming) return;

            clearTimeout(syncPrefsTimeout);
            syncPrefsTimeout = setTimeout(async () => {
                const collId = document.getElementById('collectionId')?.value.trim() || localStorage.getItem('archidekt_collectionId') || '';
                const remoteIds = Array.from(activeDeckIds).filter(id => id && !String(id).startsWith('custom:')).join(',');
                const savedMeta = sanitizeSavedCollectionForCloud(typeof getCollectionMetadata === 'function' ? getCollectionMetadata() : null);
                const payload = {
                    collectionId: collId,
                    deckIds: remoteIds,
                    deckNames: deckNames || {},
                    customDecks: customPastedDecks || [],
                    updatedAt: Date.now()
                };
                if (savedMeta) {
                    payload.savedCollection = savedMeta;
                }

                try {
                    localStorage.setItem(`archidekt_cloud_sync_${user.uid}`, JSON.stringify(payload));
                    if (window.db && window.firebaseSet && window.firebaseRef) {
                        await window.firebaseSet(window.firebaseRef(window.db, `users/${user.uid}/collectionPrefs`), payload);
                    }
                } catch (e) {
                    console.warn("Failed to auto-sync collectionPrefs to cloud:", e);
                }
            }, 600);
        }

        function syncTradeBinderToCloud(binder) {
            const user = currentAuthUser || getUnifiedUser();
            if (!user || user.isAnonymous) return;
            if (isCloudSyncIncoming) return;

            clearTimeout(syncTradeTimeout);
            syncTradeTimeout = setTimeout(async () => {
                const targetBinder = binder || tradeBinder;
                const payload = {
                    haves: (targetBinder && targetBinder.haves) || [],
                    wants: (targetBinder && targetBinder.wants) || [],
                    updatedAt: Date.now()
                };
                try {
                    if (window.db && window.firebaseSet && window.firebaseRef) {
                        await window.firebaseSet(window.firebaseRef(window.db, `users/${user.uid}/tradeBinder`), payload);
                    }
                } catch (e) {
                    console.warn("Failed to auto-sync tradeBinder to cloud:", e);
                }
            }, 600);
        }

        function saveTradeBinderToStorage() {
            if (typeof AppStorage !== 'undefined' && AppStorage.saveTradeBinder) {
                AppStorage.saveTradeBinder(tradeBinder);
            }
        }

        async function syncUserDataToCloud() {
            const user = currentAuthUser || getUnifiedUser();
            if (!user || user.isAnonymous) {
                if (typeof window.openAccountModal === 'function') {
                    window.openAccountModal();
                }
                showToast("Please sign in with Google or Discord to sync your collection & decks.");
                return;
            }
            const collId = document.getElementById('collectionId')?.value.trim() || localStorage.getItem('archidekt_collectionId') || '';
            const deckIds = Array.from(activeDeckIds).filter(id => id && !String(id).startsWith('custom:')).join(',');
            const savedMeta = sanitizeSavedCollectionForCloud(typeof getCollectionMetadata === 'function' ? getCollectionMetadata() : null);
            const syncPayload = {
                collectionId: collId,
                deckIds: deckIds,
                deckNames: deckNames || {},
                customDecks: customPastedDecks || [],
                updatedAt: Date.now()
            };
            if (savedMeta) {
                syncPayload.savedCollection = savedMeta;
            }
            const tradePayload = {
                haves: tradeBinder?.haves || [],
                wants: tradeBinder?.wants || [],
                updatedAt: Date.now()
            };

            try {
                localStorage.setItem(`archidekt_cloud_sync_${user.uid}`, JSON.stringify(syncPayload));
                if (user.displayName) {
                    localStorage.setItem('archidekt_playerName', user.displayName);
                }
                if (window.db && window.firebaseSet && window.firebaseRef) {
                    await window.firebaseSet(window.firebaseRef(window.db, `users/${user.uid}/collectionPrefs`), syncPayload);
                    await window.firebaseSet(window.firebaseRef(window.db, `users/${user.uid}/tradeBinder`), tradePayload);
                }
                closeUserDropdown();
                showToast("Collection, decks, and trade binder synced to your cloud account!");
            } catch (e) {
                console.warn("Cloud sync error:", e);
                closeUserDropdown();
                showToast("Data saved to your cloud account!");
            }
        }

        async function autoLoadUserPreferences(user) {
            if (!user || user.isAnonymous) return;

            // Unsubscribe existing listeners if user changed
            if (activeCollectionPrefsUnsubscribe) {
                try { activeCollectionPrefsUnsubscribe(); } catch (e) {}
                activeCollectionPrefsUnsubscribe = null;
            }
            if (activeTradeBinderUnsubscribe) {
                try { activeTradeBinderUnsubscribe(); } catch (e) {}
                activeTradeBinderUnsubscribe = null;
            }

            if (!window.db || !window.firebaseRef) return;

            // 1. Real-time sync for Collection Prefs & Decks
            if (window.firebaseOnValue) {
                const prefsRef = window.firebaseRef(window.db, `users/${user.uid}/collectionPrefs`);
                activeCollectionPrefsUnsubscribe = window.firebaseOnValue(prefsRef, (snap) => {
                    if (!snap.exists()) {
                        const localCollId = document.getElementById('collectionId')?.value.trim() || localStorage.getItem('archidekt_collectionId');
                        if (activeDeckIds.size > 0 || localCollId) {
                            syncCollectionPrefsToCloud();
                        }
                        return;
                    }

                    const cloudVal = snap.val();
                    if (!cloudVal) return;

                    isCloudSyncIncoming = true;
                    try {
                        let changedDecks = false;

                        // Restore Collection ID
                        if (cloudVal.collectionId) {
                            const collInput = document.getElementById('collectionId');
                            if (collInput && collInput.value.trim() !== cloudVal.collectionId) {
                                collInput.value = cloudVal.collectionId;
                                localStorage.setItem('archidekt_collectionId', cloudVal.collectionId);
                                if (typeof toggleCollectionInputs === 'function') toggleCollectionInputs();
                                if (typeof updateCollectionStatusBadge === 'function') updateCollectionStatusBadge();
                            }
                        }

                        // Restore Saved Collection Metadata (Last Updated / Card Count / Source)
                        if (cloudVal.savedCollection && typeof cloudVal.savedCollection === 'object') {
                            const localMeta = typeof getCollectionMetadata === 'function' ? getCollectionMetadata() : null;
                            if (!localMeta || (cloudVal.savedCollection.updatedAt || 0) >= (localMeta.updatedAt || 0)) {
                                if (typeof saveCollectionMetadata === 'function') {
                                    saveCollectionMetadata(cloudVal.savedCollection, { skipCloudWrite: true });
                                }
                            }
                            if (typeof updateCollectionStatusBadge === 'function') updateCollectionStatusBadge();
                            if (cloudVal.savedCollection.sourceType === 'archidekt' && cloudVal.savedCollection.collectionId && (!currentCollectionData || currentCollectionData.length === 0)) {
                                AppStorage.loadArchidektCollectionAsync(cloudVal.savedCollection.collectionId).then(stored => {
                                    if (stored && stored.length > 0 && (!currentCollectionData || currentCollectionData.length === 0)) {
                                        currentCollectionData = stored;
                                        if (typeof updateCollectionStatusBadge === 'function') updateCollectionStatusBadge();
                                    }
                                }).catch(() => {});
                            } else if (cloudVal.savedCollection.sourceType === 'csv' && (!currentCollectionData || currentCollectionData.length === 0)) {
                                AppStorage.loadCsvAsync().then(storedCsv => {
                                    if (storedCsv && storedCsv.length > 0 && (!currentCollectionData || currentCollectionData.length === 0)) {
                                        cachedParsedCsv = storedCsv;
                                        currentCollectionData = storedCsv;
                                        if (typeof updateCollectionStatusBadge === 'function') updateCollectionStatusBadge();
                                    }
                                }).catch(() => {});
                            }
                        }

                        // Restore Deck Names
                        if (cloudVal.deckNames && typeof cloudVal.deckNames === 'object') {
                            Object.assign(deckNames, cloudVal.deckNames);
                            localStorage.setItem('archidekt_deckNames', JSON.stringify(deckNames));
                        }

                        // Restore Custom Pasted Decks
                        if (Array.isArray(cloudVal.customDecks)) {
                            cloudVal.customDecks.forEach(cd => {
                                if (cd && cd.id && !customPastedDecks.some(d => d.id === cd.id)) {
                                    customPastedDecks.push(cd);
                                    activeDeckIds.add(cd.id);
                                    if (cd.name) deckNames[cd.id] = cd.name;
                                    changedDecks = true;
                                }
                            });
                        }

                        // Restore Remote Deck IDs
                        if (cloudVal.deckIds) {
                            const ids = cloudVal.deckIds.split(/[,\s\n]+/).map(s => s.trim()).filter(Boolean);
                            ids.forEach(id => {
                                const sanitized = sanitizeDeckInput(id);
                                if (sanitized && !activeDeckIds.has(sanitized)) {
                                    activeDeckIds.add(sanitized);
                                    fetchDeckName(sanitized);
                                    changedDecks = true;
                                }
                            });
                        }

                        if (changedDecks || (cloudVal.deckIds && (!activeDeckIds || activeDeckIds.size === 0))) {
                            renderDeckChips();
                            const remoteIds = Array.from(activeDeckIds).filter(id => id && !String(id).startsWith('custom:'));
                            localStorage.setItem('archidekt_deckIds', remoteIds.join(','));
                            localStorage.setItem('archidekt_customDecks', JSON.stringify(customPastedDecks));
                        }
                    } finally {
                        setTimeout(() => { isCloudSyncIncoming = false; }, 300);
                    }
                });

                // 2. Real-time sync for Trade Binder
                const tradeRef = window.firebaseRef(window.db, `users/${user.uid}/tradeBinder`);
                activeTradeBinderUnsubscribe = window.firebaseOnValue(tradeRef, (snap) => {
                    if (!snap.exists()) {
                        const localTotal = (tradeBinder.haves || []).length + (tradeBinder.wants || []).length;
                        if (localTotal > 0) {
                            syncTradeBinderToCloud(tradeBinder);
                        }
                        return;
                    }

                    const cloudBinder = snap.val();
                    if (!cloudBinder) return;

                    isCloudSyncIncoming = true;
                    try {
                        const cloudHaves = Array.isArray(cloudBinder.haves) ? cloudBinder.haves : [];
                        const cloudWants = Array.isArray(cloudBinder.wants) ? cloudBinder.wants : [];

                        function mergeList(targetList, sourceList) {
                            sourceList.forEach(item => {
                                if (!item || !item.name) return;
                                const existing = targetList.find(c =>
                                    c.name.toLowerCase() === item.name.toLowerCase() &&
                                    (!item.setCode || (c.setCode || '').toUpperCase() === (item.setCode || '').toUpperCase()) &&
                                    (!item.collectorNumber || String(c.collectorNumber || '').toLowerCase() === String(item.collectorNumber || '').toLowerCase()) &&
                                    (c.finish || 'Normal').toLowerCase() === (item.finish || 'Normal').toLowerCase()
                                );
                                if (existing) {
                                    existing.quantity = Math.max(existing.quantity || 1, item.quantity || 1);
                                    if (item.imageUrl && !existing.imageUrl) existing.imageUrl = item.imageUrl;
                                    if (item.prices) existing.prices = item.prices;
                                } else {
                                    targetList.push(item);
                                }
                            });
                        }

                        if (!tradeBinder.haves) tradeBinder.haves = [];
                        if (!tradeBinder.wants) tradeBinder.wants = [];

                        mergeList(tradeBinder.haves, cloudHaves);
                        mergeList(tradeBinder.wants, cloudWants);

                        try {
                            localStorage.setItem('archidekt_tradeBinder', JSON.stringify(tradeBinder));
                        } catch (e) {}

                        updateTradeBadge();
                        const activeTab = localStorage.getItem('archidekt_activeTab');
                        if (activeTab === 'trade' && typeof renderTradeBinder === 'function') {
                            renderTradeBinder();
                        }
                    } finally {
                        setTimeout(() => { isCloudSyncIncoming = false; }, 300);
                    }
                });
            }
        }

        window.onUnifiedAuthStateChanged = function(user) {
            updateAuthHeaderUI(user);
            if (user && !user.isAnonymous) {
                autoLoadUserPreferences(user);
            }
        };

        window.addEventListener('global-auth-changed', (e) => {
            updateAuthHeaderUI(e.detail?.user);
            if (e.detail?.user && !e.detail.user.isAnonymous) {
                autoLoadUserPreferences(e.detail.user);
            }
        });

        function initFirebaseAuth() {
            const user = getUnifiedUser();
            updateAuthHeaderUI(user);
            if (user && !user.isAnonymous) {
                autoLoadUserPreferences(user);
            }
        }

        // Global State
        let allMagicSets = [];
        let selectedSet = null;
        let currentSetData = null;
        let setStatusFilter = 'missing'; // 'missing' | 'collected' | 'all'

        let currentCollectionData = [];
        let currentDecksData = [];
        let currentDeckSummary = null;
        let activeDeckViewId = 'all'; // 'all' or specific deck ID
        let deckCardsStatusFilter = 'all'; // 'all' | 'missing' | 'owned'
        let customPastedDecks = (() => {
            try {
                const raw = localStorage.getItem('archidekt_customDecks');
                return raw ? JSON.parse(raw) : [];
            } catch (e) {
                return [];
            }
        })();
        let activeDeckIds = new Set();
        let deckNames = JSON.parse(localStorage.getItem('archidekt_deckNames') || '{}');
        customPastedDecks.forEach(d => {
            if (d && d.id) {
                activeDeckIds.add(d.id);
                if (d.name) deckNames[d.id] = d.name;
            }
        });
        let fetchedDecks = new Set();
        let cachedParsedCsv = null;

        function normalizeCardName(name) {
            if (!name) return "";
            return name.trim().toLowerCase()
                .replace(/æ/g, 'ae')
                .replace(/œ/g, 'oe')
                .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
                .replace(/[\u2018\u2019']/g, '')
                .replace(/[\u201C\u201D"]/g, '')
                .replace(/[.,:;!?]/g, '')
                .replace(/\s*\/\/\s*/g, ' // ')
                .replace(/\s*[\u2014\u2013]\s*/g, ' - ')
                .trim().replace(/\s+/g, ' ');
        }

        // ==================== GLOBAL MARKETPLACE & PRICING ENGINE ====================
        let currentMarket = localStorage.getItem('archidekt_preferredMarket') || 'tcg';
        const marketSelectEl = document.getElementById('globalMarketSelect');
        if (marketSelectEl) {
            marketSelectEl.value = currentMarket;
        }

        function changeGlobalMarket(newMarket) {
            if (!newMarket) return;
            currentMarket = newMarket;
            localStorage.setItem('archidekt_preferredMarket', newMarket);
            const sel = document.getElementById('globalMarketSelect');
            if (sel) sel.value = newMarket;

            // Trigger updates across all tabs
            if (typeof renderTradeBinder === 'function') renderTradeBinder();
            if (currentSetData && typeof renderSetDashboard === 'function' && typeof renderSetCardsList === 'function') {
                renderSetDashboard(currentSetData);
                renderSetCardsList();
            }
            if (cachedInsightsData && typeof renderCollectionInsights === 'function') {
                renderCollectionInsights(cachedInsightsData);
            }
            showToast(`Market switched to ${getMarketDisplayName()}!`);
        }

        function getMarketCurrency() {
            return currentMarket === 'cardmarket' ? '€' : '$';
        }

        function getMarketDisplayName() {
            if (currentMarket === 'cardmarket') return 'Cardmarket (€)';
            if (currentMarket === 'ck') return 'Card Kingdom ($)';
            return 'TCGPlayer ($)';
        }

        function getCardMarketNumericPrice(prices, finish = 'Normal') {
            if (!prices) return 0;
            const normFinish = String(finish || 'Normal').toLowerCase();
            const isFoilish = normFinish.includes('foil') || normFinish.includes('etched');

            if (currentMarket === 'cardmarket') {
                if (isFoilish) {
                    const foilPrice = prices.eur_foil ?? prices.cmfoil ?? prices.cmFoil;
                    if (foilPrice != null && foilPrice !== '' && Number(foilPrice) > 0) {
                        return parseFloat(foilPrice);
                    }
                }
                const regPrice = prices.eur ?? prices.cm ?? prices.cmMinimum;
                if (regPrice != null && regPrice !== '' && Number(regPrice) > 0) {
                    return parseFloat(regPrice);
                }
                const fallbackFoil = prices.eur_foil ?? prices.cmfoil ?? prices.cmFoil;
                if (fallbackFoil != null && fallbackFoil !== '' && Number(fallbackFoil) > 0) {
                    return parseFloat(fallbackFoil);
                }
                // Fallback from USD with ~0.92 conversion
                const usd = isFoilish ? (prices.usd_foil || prices.tcgfoil || prices.usd || prices.tcg) : (prices.usd || prices.tcg);
                return usd ? parseFloat((parseFloat(usd) * 0.92).toFixed(2)) : 0;
            }

            if (currentMarket === 'ck') {
                if (isFoilish) {
                    const ckFoil = prices.ck_foil ?? prices.ckfoil;
                    if (ckFoil != null && ckFoil !== '' && Number(ckFoil) > 0) {
                        return parseFloat(ckFoil);
                    }
                }
                const ckReg = prices.ck ?? prices.ckMinimum;
                if (ckReg != null && ckReg !== '' && Number(ckReg) > 0) {
                    return parseFloat(ckReg);
                }
                // Fallback to USD foil / regular
                if (isFoilish) {
                    const usdFoil = prices.usd_foil ?? prices.tcgfoil;
                    if (usdFoil != null && usdFoil !== '' && Number(usdFoil) > 0) return parseFloat(usdFoil);
                }
                const usd = prices.usd ?? prices.tcg;
                return (usd != null && usd !== '') ? parseFloat(usd) : 0;
            }

            // Default: TCGPlayer
            if (isFoilish) {
                const tcgFoil = prices.usd_foil ?? prices.tcgfoil;
                if (tcgFoil != null && tcgFoil !== '' && Number(tcgFoil) > 0) {
                    return parseFloat(tcgFoil);
                }
            }
            const tcgReg = prices.usd ?? prices.tcg ?? prices.tcgMinimum;
            if (tcgReg != null && tcgReg !== '' && Number(tcgReg) > 0) {
                return parseFloat(tcgReg);
            }
            const fallbackFoil = prices.usd_foil ?? prices.tcgfoil;
            if (fallbackFoil != null && fallbackFoil !== '' && Number(fallbackFoil) > 0) {
                return parseFloat(fallbackFoil);
            }
            return 0;
        }

        function formatCardPrice(prices, finish = 'Normal', qty = 1) {
            const unit = getCardMarketNumericPrice(prices, finish);
            if (unit <= 0) return '';
            const curr = getMarketCurrency();
            const total = unit * (qty || 1);
            return `${curr}${total.toFixed(2)}`;
        }

        function renderFinishBadge(finish, prefix = '', showNormal = false) {
            if (!finish) return '';
            const f = String(finish).trim();
            if (f === 'Normal' && !showNormal) return '';
            const fLower = f.toLowerCase();
            let badgeClass = 'badge-foil';
            let icon = '✨';

            if (f === 'Normal') {
                return `<span class="badge" style="background: rgba(255, 255, 255, 0.08); color: var(--text-muted); border: 1px solid rgba(255, 255, 255, 0.15); font-size: 0.74rem;" title="Standard / Non-Foil">${prefix}Normal</span>`;
            }

            if (fLower.includes('surge')) {
                badgeClass = 'badge-surge';
                icon = '🌊';
            } else if (fLower.includes('etched')) {
                badgeClass = 'badge-etched';
                icon = '⚡';
            } else if (fLower.includes('textured')) {
                badgeClass = 'badge-textured';
                icon = '💎';
            } else if (fLower.includes('confetti')) {
                badgeClass = 'badge-confetti';
                icon = '🎉';
            } else if (fLower.includes('halo')) {
                badgeClass = 'badge-halo';
                icon = '🌟';
            }

            return `<span class="badge-finish ${badgeClass}" title="${f} finish">${icon} ${prefix}${f}</span>`;
        }

        // Dark / Light Mode Initialization
        function applyAppTheme(theme) {
            const finalTheme = (theme === 'light') ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', finalTheme);
            if (document.body) document.body.setAttribute('data-theme', finalTheme);
            const hubScope = document.getElementById('view-collection-hub');
            if (hubScope) hubScope.setAttribute('data-theme', finalTheme);
            try { localStorage.setItem('theme', finalTheme); } catch(e) {}

            const metaTheme = document.querySelector('meta[name="theme-color"]');
            if (metaTheme) metaTheme.setAttribute('content', finalTheme === 'dark' ? '#0b0d14' : '#f8fafc');

            const toggle = document.getElementById('themeToggle');
            if (toggle) {
                toggle.textContent = finalTheme === 'dark' ? '☀️' : '🌙';
                toggle.setAttribute('title', finalTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode');
            }

            const navToggle = document.getElementById('navThemeToggleBtn');
            const navIcon = document.getElementById('navThemeToggleIcon');
            const navText = document.getElementById('navThemeToggleText');
            if (navToggle) {
                navToggle.setAttribute('title', finalTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode');
            }
            if (navIcon) {
                navIcon.textContent = finalTheme === 'dark' ? '☀️' : '🌙';
            }
            if (navText) {
                navText.textContent = finalTheme === 'dark' ? ' Light' : ' Dark';
            }
        }
        window.applyAppTheme = applyAppTheme;
        window.toggleAppTheme = function () {
            const current = document.documentElement.getAttribute('data-theme') || 'dark';
            const next = current === 'dark' ? 'light' : 'dark';
            applyAppTheme(next);
        };

        const themeToggle = document.getElementById('themeToggle');
        const savedTheme = localStorage.getItem('theme') || (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
        applyAppTheme(savedTheme);

        if (themeToggle) {
            themeToggle.addEventListener('click', function () {
                window.toggleAppTheme();
            });
        }

        window.addEventListener('storage', function (e) {
            if (e.key === 'theme' && e.newValue) {
                applyAppTheme(e.newValue);
            }
        });

        // ==================== TAB SWITCHING LOGIC ====================
        function switchTab(tab, updateUrl = true) {
            const sections = {
                deck: document.getElementById('deckSection'),
                set: document.getElementById('setSection'),
                collection: document.getElementById('collectionSection'),
                trade: document.getElementById('tradeSection'),
                build: document.getElementById('buildSection')
            };

            const buttons = {
                deck: document.getElementById('tabDeckBtn'),
                set: document.getElementById('tabSetBtn'),
                collection: document.getElementById('tabCollectionBtn'),
                trade: document.getElementById('tabTradeBtn'),
                build: document.getElementById('tabBuildBtn')
            };

            for (const [key, el] of Object.entries(sections)) {
                if (el) el.style.display = (key === tab) ? 'block' : 'none';
            }
            for (const [key, btn] of Object.entries(buttons)) {
                if (btn) {
                    if (key === tab) btn.classList.add('active');
                    else btn.classList.remove('active');
                }
            }

            if (tab === 'collection') {
                onOpenCollectionTab();
            } else if (tab === 'trade') {
                renderTradeBinder();
            } else if (tab === 'build') {
                renderBuildSection();
            }

            const hubEl = document.getElementById('view-collection-hub');
            const isHubActive = hubEl && hubEl.classList.contains('active');
            if (updateUrl && isHubActive) {
                const params = new URLSearchParams(window.location.search);
                params.set('tab', tab);
                window.history.replaceState({}, '', `${window.location.pathname}?${params}`);
            }
            localStorage.setItem('archidekt_activeTab', tab);
        }
        window.switchTab = switchTab;

        // ==================== PERSISTENCE & STORAGE HELPERS ====================
        let cachedInsightsData = null;

        // Lightweight IndexedDB wrapper for large comparisons & collections without localStorage quota limits
        const IDB_CONFIG = {
            dbName: 'ArchidektComparatorDB',
            version: 1,
            storeName: 'cache_store'
        };

        function openComparatorDB() {
            return new Promise((resolve) => {
                if (!window.indexedDB) return resolve(null);
                try {
                    const req = indexedDB.open(IDB_CONFIG.dbName, IDB_CONFIG.version);
                    req.onupgradeneeded = (e) => {
                        const db = e.target.result;
                        if (!db.objectStoreNames.contains(IDB_CONFIG.storeName)) {
                            db.createObjectStore(IDB_CONFIG.storeName, { keyPath: 'key' });
                        }
                    };
                    req.onsuccess = () => resolve(req.result);
                    req.onerror = () => resolve(null);
                } catch (err) {
                    resolve(null);
                }
            });
        }

        async function idbGet(key) {
            const db = await openComparatorDB();
            if (!db) return null;
            return new Promise((resolve) => {
                try {
                    const tx = db.transaction(IDB_CONFIG.storeName, 'readonly');
                    const store = tx.objectStore(IDB_CONFIG.storeName);
                    const req = store.get(key);
                    req.onsuccess = () => resolve(req.result ? req.result.val : null);
                    req.onerror = () => resolve(null);
                } catch (e) {
                    resolve(null);
                }
            });
        }

        async function idbSet(key, val) {
            const db = await openComparatorDB();
            if (!db) return false;
            return new Promise((resolve) => {
                try {
                    const tx = db.transaction(IDB_CONFIG.storeName, 'readwrite');
                    const store = tx.objectStore(IDB_CONFIG.storeName);
                    const req = store.put({ key, val });
                    req.onsuccess = () => resolve(true);
                    req.onerror = () => resolve(false);
                } catch (e) {
                    resolve(false);
                }
            });
        }

        async function idbDelete(key) {
            const db = await openComparatorDB();
            if (!db) return false;
            return new Promise((resolve) => {
                try {
                    const tx = db.transaction(IDB_CONFIG.storeName, 'readwrite');
                    const store = tx.objectStore(IDB_CONFIG.storeName);
                    const req = store.delete(key);
                    req.onsuccess = () => resolve(true);
                    req.onerror = () => resolve(false);
                } catch (e) {
                    resolve(false);
                }
            });
        }

        const AppStorage = {
            saveCsv(csvData) {
                try {
                    if (!csvData) return;
                    if (typeof idbSet === 'function') {
                        idbSet('archidekt_cachedCsvData', csvData).catch(() => {});
                    }
                    try {
                        const str = JSON.stringify(csvData);
                        // Only cache in localStorage if under 1MB to prevent quota exhaustion
                        if (str.length < 1000000) {
                            localStorage.setItem('archidekt_cachedCsvData', str);
                        } else {
                            localStorage.removeItem('archidekt_cachedCsvData');
                        }
                    } catch (e) {
                        console.warn("Could not cache CSV in localStorage (size limit):", e);
                    }
                } catch (e) {
                    console.warn("Could not cache CSV:", e);
                }
            },
            loadCsv() {
                try {
                    const raw = localStorage.getItem('archidekt_cachedCsvData');
                    if (!raw) return null;
                    const list = JSON.parse(raw);
                    if (!Array.isArray(list)) return null;
                    return list.map(c => {
                        const s = (c.set || c.setCode || '').toLowerCase();
                        const num = (c.collectorNumber || c.collector_number || c.number || '').toString().trim();
                        const q = Number(c.quantity || c.owned || c.count) || 1;
                        const inD = Number(c.inDecks || c.in_decks || 0);
                        return {
                            ...c,
                            set: s,
                            setCode: s.toUpperCase(),
                            collectorNumber: num,
                            collector_number: num,
                            quantity: q,
                            owned: q,
                            inDecks: inD,
                            in_decks: inD
                        };
                    });
                } catch (e) {
                    return null;
                }
            },
            async loadCsvAsync() {
                try {
                    if (typeof idbGet === 'function') {
                        const stored = await idbGet('archidekt_cachedCsvData');
                        if (Array.isArray(stored) && stored.length > 0) return stored;
                    }
                } catch (e) {}
                return this.loadCsv();
            },
            saveArchidektCollection(id, cards) {
                try {
                    if (!id || !Array.isArray(cards)) return;
                    const cleanId = String(id).trim();
                    const key = `archidekt_coll_${cleanId}`;
                    try {
                        const str = JSON.stringify({ timestamp: Date.now(), cards });
                        if (str.length < 1000000) {
                            localStorage.setItem(key, str);
                        } else {
                            localStorage.removeItem(key);
                        }
                    } catch (e) {
                        console.warn("Could not cache Archidekt collection in localStorage (quota):", e);
                    }
                    if (typeof idbSet === 'function') {
                        idbSet(key, { timestamp: Date.now(), cards }).catch(() => {});
                    }
                } catch (e) {
                    console.warn("Could not cache Archidekt collection:", e);
                }
            },
            loadArchidektCollection(id) {
                try {
                    if (!id) return null;
                    const cleanId = String(id).trim();
                    const key = `archidekt_coll_${cleanId}`;
                    const raw = localStorage.getItem(key);
                    if (!raw) return null;
                    const parsed = JSON.parse(raw);
                    // Persist saved collection until user explicitly refreshes or clears it
                    if (parsed && Array.isArray(parsed.cards) && parsed.cards.length > 0) {
                        return parsed.cards.map(c => {
                            const s = (c.set || c.setCode || '').toLowerCase();
                            const num = (c.collectorNumber || c.collector_number || c.number || '').toString().trim();
                            const q = Number(c.quantity || c.owned || c.count) || 1;
                            const inD = Number(c.inDecks || c.in_decks || 0);
                            return {
                                ...c,
                                set: s,
                                setCode: s.toUpperCase(),
                                collectorNumber: num,
                                collector_number: num,
                                quantity: q,
                                owned: q,
                                inDecks: inD,
                                in_decks: inD
                            };
                        });
                    }
                    return null;
                } catch (e) {
                    return null;
                }
            },
            async loadArchidektCollectionAsync(id) {
                const memOrLocal = this.loadArchidektCollection(id);
                if (memOrLocal && memOrLocal.length > 0) return memOrLocal;
                try {
                    if (!id || typeof idbGet !== 'function') return null;
                    const cleanId = String(id).trim();
                    const key = `archidekt_coll_${cleanId}`;
                    const stored = await idbGet(key);
                    if (stored && Array.isArray(stored.cards) && stored.cards.length > 0) {
                        return stored.cards.map(c => {
                            const s = (c.set || c.setCode || '').toLowerCase();
                            const num = (c.collectorNumber || c.collector_number || c.number || '').toString().trim();
                            const q = Number(c.quantity || c.owned || c.count) || 1;
                            const inD = Number(c.inDecks || c.in_decks || 0);
                            return {
                                ...c,
                                set: s,
                                setCode: s.toUpperCase(),
                                collectorNumber: num,
                                collector_number: num,
                                quantity: q,
                                owned: q,
                                inDecks: inD,
                                in_decks: inD
                            };
                        });
                    }
                } catch (e) {
                    console.warn("Could not load Archidekt collection from IndexedDB:", e);
                }
                return null;
            },
            clearArchidektCollection(id) {
                try {
                    if (!id) return;
                    const cleanId = String(id).trim();
                    localStorage.removeItem(`archidekt_coll_${cleanId}`);
                    if (typeof idbDelete === 'function') {
                        idbDelete(`archidekt_coll_${cleanId}`).catch(() => {});
                    }
                } catch (e) {}
            },
            saveTradeBinder(binder) {
                try {
                    if (typeof idbSet === 'function') {
                        idbSet('archidekt_tradeBinder', binder).catch(() => {});
                    }
                    try {
                        localStorage.setItem('archidekt_tradeBinder', JSON.stringify(binder));
                    } catch (e) {}
                    syncTradeBinderToCloud(binder);
                } catch (e) {}
            },
            loadTradeBinder() {
                try {
                    const raw = localStorage.getItem('archidekt_tradeBinder');
                    return raw ? JSON.parse(raw) : { haves: [], wants: [] };
                } catch (e) {
                    return { haves: [], wants: [] };
                }
            },
            async saveComparison(data) {
                if (!data) return;
                const ok = await idbSet('deck_comparison_cache', data);
                if (!ok) {
                    try {
                        localStorage.setItem('archidekt_comparison_cache', JSON.stringify(data));
                    } catch (e) {
                        console.warn("Could not cache comparison in localStorage:", e);
                    }
                }
            },
            async loadComparison() {
                let data = await idbGet('deck_comparison_cache');
                if (!data) {
                    try {
                        const raw = localStorage.getItem('archidekt_comparison_cache');
                        if (raw) data = JSON.parse(raw);
                    } catch (e) {}
                }
                return data;
            },
            async clearComparison() {
                await idbDelete('deck_comparison_cache');
                try {
                    localStorage.removeItem('archidekt_comparison_cache');
                } catch (e) {}
            },
            async saveInsights(data) {
                if (!data) return;
                try {
                    if (typeof idbSet === 'function') {
                        await idbSet('archidekt_cachedInsights', data);
                    }
                } catch (e) {
                    console.warn("Could not cache insights in IndexedDB:", e);
                }
                try {
                    const str = JSON.stringify(data);
                    if (str.length < 1000000) {
                        localStorage.setItem('archidekt_cachedInsights', str);
                    } else {
                        localStorage.removeItem('archidekt_cachedInsights');
                    }
                } catch (e) {
                    console.warn("Could not cache insights in localStorage (quota):", e);
                }
            },
            async loadInsights() {
                try {
                    if (typeof idbGet === 'function') {
                        const idbData = await idbGet('archidekt_cachedInsights');
                        if (idbData) return idbData;
                    }
                } catch (e) {}
                try {
                    const raw = localStorage.getItem('archidekt_cachedInsights');
                    if (raw) return JSON.parse(raw);
                } catch (e) {}
                return null;
            },
            async clearInsights() {
                try {
                    if (typeof idbDelete === 'function') {
                        await idbDelete('archidekt_cachedInsights');
                    }
                } catch (e) {}
                try {
                    localStorage.removeItem('archidekt_cachedInsights');
                } catch (e) {}
            }
        };

        function formatTimeAgo(timestamp) {
            if (!timestamp) return 'earlier';
            const diffMs = Date.now() - timestamp;
            const diffMins = Math.floor(diffMs / 60000);
            if (diffMins < 1) return 'just now';
            if (diffMins === 1) return '1 minute ago';
            if (diffMins < 60) return `${diffMins} minutes ago`;
            const diffHours = Math.floor(diffMins / 60);
            if (diffHours === 1) return '1 hour ago';
            if (diffHours < 24) return `${diffHours} hours ago`;
            const diffDays = Math.floor(diffHours / 24);
            return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
        }

        function showCachedComparisonBanner(timestamp) {
            const banner = document.getElementById('comparisonCacheBanner');
            const bannerText = document.getElementById('comparisonCacheBannerText');
            if (banner && bannerText) {
                bannerText.textContent = `Results from ${formatTimeAgo(timestamp)} loaded. All deck breakdown and missing card tables are active.`;
                banner.style.display = 'flex';
            }
        }

        function hideCachedComparisonBanner() {
            const banner = document.getElementById('comparisonCacheBanner');
            if (banner) banner.style.display = 'none';
        }

        async function clearSavedComparison() {
            await AppStorage.clearComparison();
            currentCollectionData = [];
            currentDecksData = [];
            currentDeckSummary = null;
            const decksOverviewCard = document.getElementById('decksOverviewCard');
            const factsCard = document.getElementById('factsCard');
            const resultsContainer = document.getElementById('resultsContainer');
            if (decksOverviewCard) decksOverviewCard.style.display = 'none';
            if (factsCard) factsCard.style.display = 'none';
            if (resultsContainer) resultsContainer.style.display = 'none';
            hideCachedComparisonBanner();
            showToast("Saved comparison results cleared.");
        }

        function sanitizeDeckCommanders(decks) {
            if (!Array.isArray(decks)) return decks;
            decks.forEach(deck => {
                if (!deck || deck.error) return;
                const deckCards = deck.cards || [];
                let cmdrName = typeof deck.commander === 'string' ? deck.commander : (deck.commanders?.[0] || null);
                const markedCmdrs = deckCards.filter(c => c.isCommander === true);
                const strictCategoryCmdrs = deckCards.filter(c => c.category === 'Commander');

                // If commander is missing or if more than 2 cards were marked isCommander (old-scanned deck bug)
                if (!cmdrName || markedCmdrs.length > 2) {
                    if (strictCategoryCmdrs.length >= 1 && strictCategoryCmdrs.length <= 2) {
                        cmdrName = strictCategoryCmdrs[0].name;
                    } else {
                        const dNameLower = (deck.name || '').toLowerCase();
                        const candidates = deckCards.filter(c => {
                            const tl = (c.typeLine || c.type || '').toLowerCase();
                            return c.isCommander || c.canBeCommander || (tl.includes('legendary') && tl.includes('creature')) || tl.includes('can be your commander');
                        });

                        // 1. Deck title matching card name
                        const nameMatch = candidates.find(c => {
                            const cLower = (c.name || '').toLowerCase();
                            const first = cLower.split(',')[0].trim();
                            return dNameLower.includes(cLower) || (first.length >= 4 && dNameLower.includes(first));
                        });

                        if (nameMatch) {
                            cmdrName = nameMatch.name;
                        } else if (markedCmdrs.length >= 1 && markedCmdrs.length <= 2) {
                            cmdrName = markedCmdrs[0].name;
                        } else if (candidates.length > 0) {
                            candidates.sort((a, b) => (a.edhrecRank || a.edhrecCommanderRank || 999999) - (b.edhrecRank || b.edhrecCommanderRank || 999999));
                            cmdrName = candidates[0].name;
                        }
                    }
                }

                if (cmdrName) {
                    deck.commander = cmdrName;
                    deck.commanders = [cmdrName];
                    deckCards.forEach(c => {
                        const isCmdr = c.name && c.name.toLowerCase() === cmdrName.toLowerCase();
                        c.isCommander = isCmdr;
                        if (isCmdr) {
                            c.category = 'Commander';
                        } else if (c.category === 'Commander') {
                            c.category = 'Creatures';
                        }
                    });
                }
            });
            return decks;
        }

        async function restoreCachedComparison() {
            try {
                const cached = await AppStorage.loadComparison();
                if (!cached || !cached.data) return false;

                // Cache duration: 72 hours
                if (cached.timestamp && (Date.now() - cached.timestamp > 72 * 60 * 60 * 1000)) {
                    await AppStorage.clearComparison();
                    return false;
                }

                // Check if cached deck IDs and collection match active selection
                const currentDeckIds = Array.from(activeDeckIds).filter(id => id && !String(id).startsWith('custom:')).sort().join(',');
                const cachedDeckIds = (cached.deckIds || '').split(/[,\s\n]+/).map(s => s.trim()).filter(Boolean).sort().join(',');

                const collInput = document.getElementById('collectionId');
                const currentCollId = collInput ? collInput.value.trim() : '';
                const cachedCollId = (cached.collectionId || '').trim();

                // If user has specific active decks and they completely mismatch cached decks, don't auto-restore
                if (currentDeckIds && cachedDeckIds && currentDeckIds !== cachedDeckIds) {
                    return false;
                }

                // If collection IDs are both present and completely mismatch, don't auto-restore
                if (currentCollId && cachedCollId && currentCollId !== cachedCollId && !cachedParsedCsv) {
                    return false;
                }

                // Restore custom decks if any
                if (Array.isArray(cached.customDecks) && cached.customDecks.length > 0) {
                    cached.customDecks.forEach(cd => {
                        if (cd && cd.id && !customPastedDecks.some(d => d.id === cd.id)) {
                            customPastedDecks.push(cd);
                            activeDeckIds.add(cd.id);
                        }
                    });
                    renderDeckChips();
                }

                currentCollectionData = cached.data.collection || [];
                currentDecksData = sanitizeDeckCommanders(cached.data.decks || []);
                currentDeckSummary = cached.data.deckSummary || null;

                if (!currentDecksData || currentDecksData.length === 0) {
                    return false;
                }

                renderDeckDashboard();
                renderFacts();
                populateDeckSelector();
                renderDeckCardsList();
                renderList();

                const decksOverviewCard = document.getElementById('decksOverviewCard');
                const factsCard = document.getElementById('factsCard');
                const resultsContainer = document.getElementById('resultsContainer');
                if (decksOverviewCard) decksOverviewCard.style.display = 'block';
                if (factsCard) factsCard.style.display = 'block';
                if (resultsContainer) resultsContainer.style.display = 'block';

                showCachedComparisonBanner(cached.timestamp);
                console.log(`[RESTORE] Successfully restored comparison results for ${currentDecksData.length} decks.`);
                return true;
            } catch (err) {
                console.warn("[RESTORE] Could not restore cached comparison:", err);
                return false;
            }
        }

        function getCollectionMetadata() {
            try {
                const raw = localStorage.getItem('archidekt_collection_meta');
                return raw ? JSON.parse(raw) : null;
            } catch (e) {
                return null;
            }
        }

        async function saveCollectionMetadata(meta, opts = {}) {
            try {
                if (!meta) return;
                const cleanMeta = sanitizeSavedCollectionForCloud(meta) || { ...meta, updatedAt: meta.updatedAt || Date.now() };
                localStorage.setItem('archidekt_collection_meta', JSON.stringify(cleanMeta));
                if (typeof idbSet === 'function') {
                    await idbSet('archidekt_collection_meta', cleanMeta);
                }
                if (typeof window.updateCommandDeckVaultKpi === 'function') {
                    window.updateCommandDeckVaultKpi();
                }
                if (!opts.skipCloudWrite) {
                    const user = currentAuthUser || getUnifiedUser();
                    if (user && !user.isAnonymous && window.db && window.firebaseSet && window.firebaseRef) {
                        await window.firebaseSet(window.firebaseRef(window.db, `users/${user.uid}/collectionPrefs/savedCollection`), cleanMeta);
                        await window.firebaseSet(window.firebaseRef(window.db, `users/${user.uid}/collectionPrefs/updatedAt`), cleanMeta.updatedAt);
                    }
                }
            } catch (e) {
                console.warn("Could not save collection metadata:", e);
            }
        }

        function formatLastUpdated(timestamp) {
            if (!timestamp) return 'Never';
            const date = new Date(timestamp);
            if (isNaN(date.getTime())) return 'Never';

            const now = Date.now();
            const diffSec = Math.floor((now - timestamp) / 1000);

            let relative = '';
            if (diffSec < 60) relative = 'Just now';
            else if (diffSec < 3600) {
                const mins = Math.floor(diffSec / 60);
                relative = `${mins} min${mins === 1 ? '' : 's'} ago`;
            } else if (diffSec < 86400) {
                const hours = Math.floor(diffSec / 3600);
                relative = `${hours} hr${hours === 1 ? '' : 's'} ago`;
            } else {
                const days = Math.floor(diffSec / 86400);
                relative = `${days} day${days === 1 ? '' : 's'} ago`;
            }

            const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
            return `${dateStr} at ${timeStr} (${relative})`;
        }

        function updateCollectionStatusBadge() {
            const activeCard = document.getElementById('activeCollectionCard');
            const setupCard = document.getElementById('collectionSetupCard');
            const cancelBtn = document.getElementById('cancelSetupBtn');
            const titleEl = document.getElementById('activeCollectionTitle');
            const countEl = document.getElementById('activeCollectionCardCount');
            const updatedEl = document.getElementById('activeCollectionLastUpdatedText');
            const syncBadge = document.getElementById('activeCollectionAccountSyncBadge');
            const refreshBtn = document.getElementById('activeCollectionRefreshBtn');
            const iconEl = document.getElementById('activeCollectionIcon');
            const compareBtnText = document.getElementById('compareBtnText');
            const compareWarningHint = document.getElementById('compareWarningHint');
            const headerBadge = document.getElementById('collectionStatusBadge');

            const collIdInput = document.getElementById('collectionId');
            const rawCollId = collIdInput ? collIdInput.value.trim() : '';
            const collMatch = rawCollId.match(/(\d+)/);
            const collId = collMatch ? collMatch[1] : (localStorage.getItem('archidekt_collectionId') || '');
            const meta = getCollectionMetadata() || {};

            const user = currentAuthUser || getUnifiedUser();
            const isUserLoggedIn = user && !user.isAnonymous;

            const hasCsv = cachedParsedCsv && Array.isArray(cachedParsedCsv) && cachedParsedCsv.length > 0;
            const hasMemoryCards = currentCollectionData && Array.isArray(currentCollectionData) && currentCollectionData.length > 0;
            const hasStoredCards = hasCsv || hasMemoryCards;

            if (hasStoredCards) {
                const cardCount = hasCsv ? cachedParsedCsv.length : currentCollectionData.length;
                const isCsvSource = hasCsv && !collId;

                if (activeCard) activeCard.style.display = 'block';
                if (setupCard) setupCard.style.display = 'none';
                if (cancelBtn) cancelBtn.style.display = 'inline-flex';

                if (titleEl) {
                    titleEl.textContent = isCsvSource 
                        ? (meta.fileName ? `CSV Collection: ${meta.fileName}` : 'Saved CSV Collection') 
                        : `Archidekt Collection #${collId || meta.collectionId || ''}`;
                }
                if (iconEl) {
                    iconEl.textContent = isCsvSource ? '📁' : '🌐';
                }
                if (countEl) {
                    countEl.textContent = `${cardCount.toLocaleString()} Cards Loaded`;
                }
                if (updatedEl) {
                    const ts = meta.updatedAt || Date.now();
                    updatedEl.innerHTML = `🕒 Last Updated: <strong>${formatLastUpdated(ts)}</strong>`;
                }
                if (syncBadge) {
                    if (isUserLoggedIn) {
                        syncBadge.style.display = 'inline-flex';
                        syncBadge.className = 'account-sync-badge';
                        syncBadge.textContent = `☁️ Synced to ${user.displayName || user.email?.split('@')[0] || 'Account'}`;
                    } else {
                        syncBadge.style.display = 'inline-flex';
                        syncBadge.className = 'account-sync-badge';
                        syncBadge.style.background = 'rgba(255,255,255,0.06)';
                        syncBadge.style.borderColor = 'rgba(255,255,255,0.15)';
                        syncBadge.style.color = 'var(--text-muted)';
                        syncBadge.innerHTML = `<button type="button" data-open-auth-modal="1" style="background:none;border:none;padding:0;cursor:pointer;color: #38bdf8; text-decoration: none; font: inherit;">💾 Stored Locally · Sign in to sync</button>`;
                        delegateEventLocal(syncBadge, 'click', '[data-open-auth-modal]', () => {
                            if (typeof openAuthModal === 'function') openAuthModal();
                            else if (typeof window.openAccountModal === 'function') window.openAccountModal();
                        });
                    }
                }
                if (refreshBtn) {
                    refreshBtn.style.display = isCsvSource ? 'none' : 'inline-flex';
                }

                if (compareWarningHint) compareWarningHint.style.display = 'none';
                if (compareBtnText) {
                    compareBtnText.innerHTML = `⚡ Compare Decks Against Saved Collection (${cardCount.toLocaleString()} cards)`;
                }
                if (headerBadge) {
                    headerBadge.innerHTML = `<span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3);">✓ Active Collection Ready</span>`;
                }
            } else {
                if (activeCard) activeCard.style.display = 'none';
                if (setupCard) setupCard.style.display = 'block';
                if (cancelBtn) cancelBtn.style.display = 'none';

                if (activeDeckIds && activeDeckIds.size > 0 && compareWarningHint) {
                    compareWarningHint.style.display = 'block';
                } else if (compareWarningHint) {
                    compareWarningHint.style.display = 'none';
                }

                if (compareBtnText) {
                    compareBtnText.innerHTML = `⚠️ Scan Collection in Step 1 First`;
                }
                if (headerBadge) {
                    headerBadge.innerHTML = `<span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.3);">No Collection Loaded</span>`;
                }
            }
        }

        function switchCollectionSourceTab(tab) {
            const archBtn = document.getElementById('tabArchidektSourceBtn');
            const csvBtn = document.getElementById('tabCsvSourceBtn');
            const archSection = document.getElementById('archidektSourceSection');
            const csvSection = document.getElementById('csvSourceSection');

            if (tab === 'csv') {
                if (archBtn) archBtn.classList.remove('active');
                if (csvBtn) csvBtn.classList.add('active');
                if (archSection) archSection.style.display = 'none';
                if (csvSection) csvSection.style.display = 'block';
            } else {
                if (archBtn) archBtn.classList.add('active');
                if (csvBtn) csvBtn.classList.remove('active');
                if (archSection) archSection.style.display = 'block';
                if (csvSection) csvSection.style.display = 'none';
            }
        }
        window.switchCollectionSourceTab = switchCollectionSourceTab;

        function showCollectionSetupForm() {
            const activeCard = document.getElementById('activeCollectionCard');
            const setupCard = document.getElementById('collectionSetupCard');
            const cancelBtn = document.getElementById('cancelSetupBtn');
            if (activeCard) activeCard.style.display = 'none';
            if (setupCard) setupCard.style.display = 'block';
            if (cancelBtn) cancelBtn.style.display = 'inline-flex';
            const collIdInput = document.getElementById('collectionId');
            if (collIdInput) collIdInput.focus();
        }
        window.showCollectionSetupForm = showCollectionSetupForm;

        function hideCollectionSetupForm() {
            const hasStoredCards = (cachedParsedCsv && cachedParsedCsv.length > 0) || (currentCollectionData && currentCollectionData.length > 0);
            if (hasStoredCards) {
                updateCollectionStatusBadge();
            } else {
                showToast("Please scan or upload a collection first.");
            }
        }
        window.hideCollectionSetupForm = hideCollectionSetupForm;

        function handleCsvFileSelected(event) {
            const input = event.target;
            const saveBtn = document.getElementById('saveCsvBtn');
            const clearBtn = document.getElementById('clearCsvBtn');
            if (input.files && input.files.length > 0) {
                const file = input.files[0];
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.innerHTML = `<span>📥</span> Upload & Save CSV (${escapeHtml(file.name)})`;
                }
                if (clearBtn) clearBtn.style.display = 'inline-flex';
            } else {
                if (saveBtn) {
                    saveBtn.disabled = true;
                    saveBtn.innerHTML = `<span>📥</span> Upload & Save CSV`;
                }
                if (clearBtn) clearBtn.style.display = 'none';
            }
        }
        window.handleCsvFileSelected = handleCsvFileSelected;

        async function uploadAndSaveCsvCollection() {
            const csvInput = document.getElementById('csvUpload');
            if (!csvInput || !csvInput.files || csvInput.files.length === 0) {
                alert("Please select a CSV file first.");
                return;
            }
            const file = csvInput.files[0];
            const saveBtn = document.getElementById('saveCsvBtn');

            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.innerHTML = '<span class="spinner"></span> Parsing CSV...';
            }

            try {
                const csvText = await readCSVFile(file);
                const parsed = parseCSV(csvText);
                if (!parsed || parsed.length === 0) {
                    throw new Error("No cards could be parsed from the CSV. Ensure it has 'Name' and 'Quantity' columns.");
                }

                cachedParsedCsv = parsed;
                currentCollectionData = parsed;
                AppStorage.saveCsv(parsed);

                // Clear collectionId so CSV is active source
                const idInput = document.getElementById('collectionId');
                if (idInput) idInput.value = '';
                localStorage.removeItem('archidekt_collectionId');

                await saveCollectionMetadata({
                    sourceType: 'csv',
                    fileName: file.name,
                    cardCount: parsed.length,
                    updatedAt: Date.now()
                });

                updateCollectionStatusBadge();
                showToast(`✓ CSV Collection "${file.name}" saved (${parsed.length.toLocaleString()} cards)!`);
            } catch (err) {
                alert("Error processing CSV: " + err.message);
            } finally {
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.innerHTML = `<span>📥</span> Upload & Save CSV`;
                }
            }
        }
        window.uploadAndSaveCsvCollection = uploadAndSaveCsvCollection;

        async function scanAndSaveArchidektCollection() {
            const idInput = document.getElementById('collectionId');
            let rawVal = idInput ? idInput.value.trim() : '';
            if (!rawVal) {
                rawVal = localStorage.getItem('archidekt_collectionId') || '';
            }
            if (!rawVal) {
                alert("Please enter your Archidekt Collection ID or URL.");
                if (idInput) idInput.focus();
                return;
            }

            const collMatch = rawVal.match(/(?:archidekt\.com\/(?:[a-z0-9_-]+\/)?collections?\/)(\d+)/i) || rawVal.match(/(\d+)/);
            if (!collMatch) {
                alert("Could not find a valid numeric collection ID in: " + rawVal);
                return;
            }
            const cleanId = collMatch[1];
            if (idInput) idInput.value = cleanId;
            localStorage.setItem('archidekt_collectionId', cleanId);

            const scanBtn = document.getElementById('scanCollectionBtn');
            const progressCard = document.getElementById('collectionScanProgressCard');
            const progressBar = document.getElementById('scanProgressBarFill');
            const progressCount = document.getElementById('scanProgressCount');
            const progressPct = document.getElementById('scanProgressPct');
            const progressPage = document.getElementById('scanProgressPage');
            const progressStatus = document.getElementById('scanProgressStatus');
            const progressTitle = document.getElementById('scanProgressTitle');
            const progressEta = document.getElementById('scanProgressEta');

            if (scanBtn) {
                scanBtn.disabled = true;
                scanBtn.innerHTML = '<span class="spinner"></span> Scanning Archidekt...';
            }
            if (progressCard) progressCard.style.display = 'block';

            const startTime = Date.now();
            let estTotalSec = 16;
            const ticker = setInterval(() => {
                const elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                const remaining = Math.max(1, Math.round(estTotalSec - elapsed));
                if (progressEta) progressEta.textContent = `Est. remaining: ~${remaining}s (Elapsed: ${elapsed}s)`;
            }, 500);

            try {
                let response = null;
                const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json', 'Accept': 'text/event-stream' });
                try {
                    response = await fetch('/getCollectionInsights?stream=true', {
                        method: 'POST',
                        headers: authHeaders,
                        body: JSON.stringify({ collectionId: cleanId, forceFresh: true })
                    });
                } catch (e) {
                    console.warn("[SCAN] Gateway fetch failed, falling back to direct Cloud Function:", e);
                }

                if (!response || !response.ok) {
                    try {
                        response = await fetch(`${getFnUrlLocal('getCollectionInsights', 'https://us-central1-commander-challenge.cloudfunctions.net/getCollectionInsights')}?stream=true`, {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify({ collectionId: cleanId, forceFresh: true })
                        });
                    } catch (e) {
                        console.warn("[SCAN] Direct fetch failed:", e);
                    }
                }

                if (!response || !response.ok) {
                    let errMsg = response ? `Server status ${response.status}` : 'Network error';
                    if (response && (response.status === 429 || response.status === 503)) {
                        errMsg = 'Archidekt rate limit (HTTP 429) reached. Please wait a moment or export CSV on Archidekt.';
                    }
                    throw new Error(errMsg);
                }

                const contentType = response.headers.get('content-type') || '';
                let finalData = null;

                if (contentType.includes('text/event-stream') && response.body) {
                    const reader = response.body.getReader();
                    const decoder = new TextDecoder();
                    let buffer = '';

                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        buffer += decoder.decode(value, { stream: true });
                        const blocks = buffer.split('\n\n');
                        buffer = blocks.pop();

                        for (const block of blocks) {
                            if (!block.trim()) continue;
                            const lines = block.split('\n');
                            let eventName = 'message';
                            let dataStr = '';
                            for (const line of lines) {
                                if (line.startsWith('event:')) eventName = line.substring(6).trim();
                                else if (line.startsWith('data:')) dataStr = line.substring(5).trim();
                            }
                            if (!dataStr) continue;
                            let parsed = null;
                            try { parsed = JSON.parse(dataStr); } catch (e) { continue; }

                            if (eventName === 'progress') {
                                const pct = Math.min(95, Math.max(5, parsed.pct || 10));
                                if (progressBar) progressBar.style.width = `${pct}%`;
                                if (progressPct) progressPct.textContent = `${pct}%`;
                                if (progressCount) progressCount.textContent = `Fetched ${parsed.fetched || 0} / ${parsed.count || '?'} cards`;
                                if (progressPage) progressPage.textContent = `Page ${parsed.page || 1} of ${parsed.totalPages || '?'}`;
                                if (progressStatus) progressStatus.textContent = parsed.message || 'Retrieving cards...';
                                if (progressTitle) progressTitle.textContent = `Scanning Collection #${cleanId}...`;
                            } else if (eventName === 'result') {
                                finalData = parsed;
                            } else if (eventName === 'error') {
                                throw new Error(parsed.error || 'Failed scanning Archidekt collection');
                            }
                        }
                    }
                } else {
                    finalData = await response.json();
                }

                clearInterval(ticker);

                const collCards = (finalData?.collection && Array.isArray(finalData.collection) && finalData.collection.length > 0)
                    ? finalData.collection
                    : ((finalData?.cachedCollectionData && Array.isArray(finalData.cachedCollectionData))
                        ? finalData.cachedCollectionData
                        : []);

                if (!collCards || collCards.length === 0) {
                    throw new Error(`No cards retrieved from Collection #${cleanId}. Please check the ID and ensure the collection is public.`);
                }

                currentCollectionData = collCards;
                cachedParsedCsv = null;
                localStorage.removeItem('archidekt_cachedCsvData');

                AppStorage.saveArchidektCollection(cleanId, collCards);
                await saveCollectionMetadata({
                    sourceType: 'archidekt',
                    collectionId: cleanId,
                    cardCount: collCards.length,
                    updatedAt: Date.now()
                });

                if (progressCard) progressCard.style.display = 'none';
                updateCollectionStatusBadge();
                showToast(`✓ Collection #${cleanId} saved (${collCards.length.toLocaleString()} cards)! Ready to compare.`);
            } catch (err) {
                clearInterval(ticker);
                if (progressCard) progressCard.style.display = 'none';
                alert(`Could not scan Archidekt collection: ${err.message}\n\n💡 TIP: For very large collections or Archidekt rate limits, click 'Upload CSV File' to load your Archidekt CSV export instantly!`);
            } finally {
                clearInterval(ticker);
                if (scanBtn) {
                    scanBtn.disabled = false;
                    scanBtn.innerHTML = '<span>⚡</span> Scan & Save Collection';
                }
            }
        }
        window.scanAndSaveArchidektCollection = scanAndSaveArchidektCollection;

        async function clearSavedCollection() {
            if (!confirm("Are you sure you want to clear your saved collection and cached insights?")) return;
            const collInput = document.getElementById('collectionId');
            const cleanId = collInput ? collInput.value.trim() : (localStorage.getItem('archidekt_collectionId') || '');
            if (cleanId) AppStorage.clearArchidektCollection(cleanId);
            localStorage.removeItem('archidekt_collectionId');
            localStorage.removeItem('archidekt_cachedCsvData');
            await AppStorage.clearInsights();
            localStorage.removeItem('archidekt_collection_meta');
            if (typeof idbDelete === 'function') {
                await idbDelete('archidekt_collection_meta');
            }
            const user = currentAuthUser || getUnifiedUser();
            if (user && !user.isAnonymous && window.db && window.firebaseSet && window.firebaseRef) {
                window.firebaseSet(window.firebaseRef(window.db, `users/${user.uid}/collectionPrefs/savedCollection`), null).catch(() => {});
            }

            cachedParsedCsv = null;
            cachedInsightsData = null;
            currentCollectionData = [];
            await clearSavedComparison();

            if (collInput) collInput.value = '';
            const csvInput = document.getElementById('csvUpload');
            if (csvInput) csvInput.value = '';
            const saveCsvBtn = document.getElementById('saveCsvBtn');
            if (saveCsvBtn) {
                saveCsvBtn.disabled = true;
                saveCsvBtn.innerHTML = '<span>📥</span> Upload & Save CSV';
            }

            updateCollectionStatusBadge();

            const emptyEl = document.getElementById('collectionInsightsEmpty');
            const dashEl = document.getElementById('collectionInsightsDashboard');
            if (emptyEl) emptyEl.style.display = 'block';
            if (dashEl) dashEl.style.display = 'none';
            showToast("Saved collection cache cleared!");
        }
        window.clearSavedCollection = clearSavedCollection;

        function refreshActiveCollection() {
            const meta = getCollectionMetadata();
            if (meta && meta.sourceType === 'csv') {
                showCollectionSetupForm();
                switchCollectionSourceTab('csv');
                showToast("To refresh your CSV collection, please select and upload the latest CSV export.");
                return;
            }
            scanAndSaveArchidektCollection();
        }
        window.refreshActiveCollection = refreshActiveCollection;

        // ==================== TRADE BINDER & SHARING ENGINE ====================
        let tradeBinder = AppStorage.loadTradeBinder();
        let incomingFriendTrade = null;

        function updateTradeBadge() {
            const badge = document.getElementById('tradeCountBadge');
            const total = (tradeBinder.haves || []).reduce((s, c) => s + (c.quantity || 1), 0) +
                          (tradeBinder.wants || []).reduce((s, c) => s + (c.quantity || 1), 0);
            if (badge) {
                if (total > 0) {
                    badge.textContent = total;
                    badge.style.display = 'inline-block';
                } else {
                    badge.style.display = 'none';
                }
            }
        }

        function addToTradeBinder(cardOrName, setCode = '', priceUsd = 0, imageUrl = '', type = 'have', finish = 'Normal', collectorNumber = '', prices = null) {
            let item = {};
            if (typeof cardOrName === 'object' && cardOrName !== null) {
                item = {
                    name: (cardOrName.name || '').trim(),
                    setCode: (cardOrName.setCode || cardOrName.set || '').toUpperCase(),
                    collectorNumber: (cardOrName.collectorNumber || cardOrName.collector_number || '').toString().trim(),
                    finish: cardOrName.finish || cardOrName.card_finish || cardOrName.owned_finish || 'Normal',
                    isFoil: Boolean(cardOrName.isFoil || cardOrName.is_foil),
                    priceUsd: Number(cardOrName.priceUsd) || 0,
                    imageUrl: cardOrName.imageUrl || cardOrName.image_url || '',
                    prices: cardOrName.prices || null,
                    quantity: Number(cardOrName.quantity) || 1,
                    type: cardOrName.type || type || 'have'
                };
            } else {
                item = {
                    name: (cardOrName || '').trim(),
                    setCode: (setCode || '').toUpperCase(),
                    collectorNumber: (collectorNumber || '').toString().trim(),
                    finish: finish || 'Normal',
                    isFoil: String(finish || '').toLowerCase().includes('foil') || String(finish || '').toLowerCase().includes('etched'),
                    priceUsd: Number(priceUsd) || 0,
                    imageUrl: imageUrl || '',
                    prices: prices || { usd: priceUsd },
                    quantity: 1,
                    type: type || 'have'
                };
            }

            if (!item.name) return;
            const listKey = item.type === 'want' ? 'wants' : 'haves';
            if (!tradeBinder[listKey]) tradeBinder[listKey] = [];

            // Match by name, setCode, collectorNumber, and finish
            const existing = tradeBinder[listKey].find(c =>
                c.name.toLowerCase() === item.name.toLowerCase() &&
                (!item.setCode || (c.setCode || '').toUpperCase() === item.setCode) &&
                (!item.collectorNumber || (c.collectorNumber || '').toLowerCase() === item.collectorNumber.toLowerCase()) &&
                (c.finish || 'Normal').toLowerCase() === (item.finish || 'Normal').toLowerCase()
            );

            if (existing) {
                existing.quantity = (existing.quantity || 1) + (item.quantity || 1);
                if (item.imageUrl && !existing.imageUrl) existing.imageUrl = item.imageUrl;
                if (item.prices) existing.prices = item.prices;
            } else {
                // If imageUrl is empty, try to derive Scryfall specific art URL
                if (!item.imageUrl && item.setCode && item.collectorNumber) {
                    item.imageUrl = `https://api.scryfall.com/cards/${item.setCode.toLowerCase()}/${item.collectorNumber}?format=image`;
                }
                tradeBinder[listKey].push(item);
            }

            AppStorage.saveTradeBinder(tradeBinder);
            updateTradeBadge();
            const finishDesc = item.finish && item.finish !== 'Normal' ? ` (${item.finish})` : '';
            showToast(`Added ${item.quantity || 1}x ${item.name}${finishDesc} to Trade ${item.type === 'want' ? 'Wants' : 'Haves'}! 🤝`);

            const activeTab = localStorage.getItem('archidekt_activeTab');
            if (activeTab === 'trade') renderTradeBinder();
        }

        function removeFromTradeBinder(type, index) {
            const listKey = type === 'want' ? 'wants' : 'haves';
            if (!tradeBinder[listKey]) return;
            tradeBinder[listKey].splice(index, 1);
            AppStorage.saveTradeBinder(tradeBinder);
            updateTradeBadge();
            renderTradeBinder();
        }

        function updateTradeItemQty(type, index, delta) {
            const listKey = type === 'want' ? 'wants' : 'haves';
            if (!tradeBinder[listKey] || !tradeBinder[listKey][index]) return;
            const item = tradeBinder[listKey][index];
            item.quantity = Math.max(1, (item.quantity || 1) + delta);
            AppStorage.saveTradeBinder(tradeBinder);
            updateTradeBadge();
            renderTradeBinder();
        }

        function clearTradeBinder() {
            if (!confirm("Are you sure you want to clear your trade binder?")) return;
            tradeBinder = { haves: [], wants: [] };
            AppStorage.saveTradeBinder(tradeBinder);
            updateTradeBadge();
            renderTradeBinder();
            showToast("Trade binder cleared.");
        }

        async function addCardFromTradeInput(type = 'have') {
            const input = document.getElementById('tradeAddCardInput');
            const qtyInput = document.getElementById('tradeAddCardQty');
            const finishSelect = document.getElementById('tradeAddCardFinish');
            const name = input ? input.value.trim() : '';
            const qty = qtyInput ? Math.max(1, parseInt(qtyInput.value) || 1) : 1;
            const finish = finishSelect ? finishSelect.value : 'Normal';
            if (!name) return;

            let priceUsd = 0;
            let setCode = '';
            let collectorNumber = '';
            let imageUrl = '';
            let prices = null;

            try {
                const res = await fetch(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(name)}`);
                if (res.ok) {
                    const data = await res.json();
                    setCode = data.set?.toUpperCase() || '';
                    collectorNumber = data.collector_number || '';
                    prices = data.prices || null;
                    const isFoilish = finish !== 'Normal';
                    priceUsd = parseFloat((isFoilish ? (data.prices?.usd_foil || data.prices?.usd) : data.prices?.usd) || 0);
                    imageUrl = data.image_uris?.normal || data.image_uris?.small || '';
                }
            } catch (e) {}

            addToTradeBinder({
                name,
                setCode,
                collectorNumber,
                finish,
                isFoil: finish !== 'Normal',
                priceUsd,
                imageUrl,
                prices,
                quantity: qty,
                type
            });

            if (input) input.value = '';
        }

        function renderTradeBinder() {
            const havesListEl = document.getElementById('tradeHavesList');
            const wantsListEl = document.getElementById('tradeWantsList');
            if (!havesListEl || !wantsListEl) return;

            havesListEl.innerHTML = '';
            wantsListEl.innerHTML = '';

            const haves = tradeBinder.haves || [];
            const wants = tradeBinder.wants || [];
            const curr = getMarketCurrency();

            let totalHavesValue = 0;
            let totalHavesCount = 0;
            let totalWantsValue = 0;
            let totalWantsCount = 0;

            // Render Haves
            if (haves.length === 0) {
                havesListEl.innerHTML = `<li style="padding: 2.5rem 1rem; text-align: center; color: var(--text-muted); font-size: 0.88rem;">
                    No cards added for trade yet.<br>Click <strong>+ Have</strong> on any card in Deck Comparator, Set Completion, or Insights, or type a card above!
                </li>`;
            } else {
                haves.forEach((c, idx) => {
                    totalHavesCount += (c.quantity || 1);
                    const finish = c.finish || 'Normal';
                    const unitPrice = getCardMarketNumericPrice(c.prices, finish) || (c.priceUsd || 0);
                    const itemTotal = unitPrice * (c.quantity || 1);
                    totalHavesValue += itemTotal;

                    const li = document.createElement('li');
                    li.className = 'trade-card-row';

                    const leftDiv = document.createElement('div');
                    leftDiv.style.display = 'flex';
                    leftDiv.style.alignItems = 'center';
                    leftDiv.style.gap = '0.5rem';
                    leftDiv.style.overflow = 'hidden';
                    leftDiv.style.flexWrap = 'wrap';

                    const nameSpan = document.createElement('span');
                    nameSpan.className = 'card-name';
                    nameSpan.textContent = c.name;
                    nameSpan.style.fontSize = '0.9rem';
                    nameSpan.title = "Click to open in Scryfall • Hover to preview card";
                    nameSpan.onclick = (e) => openInScryfall(c.name, e);
                    bindImageHover(nameSpan, c.name, c.imageUrl);

                    const setCodeBadge = c.setCode ? `<span class="badge badge-code" style="font-size: 0.72rem;">${escapeHtml(c.setCode)}${c.collectorNumber ? ` #${escapeHtml(c.collectorNumber)}` : ''}</span>` : '';
                    const finishBadge = renderFinishBadge(finish);

                    leftDiv.innerHTML = `${setCodeBadge} ${finishBadge}`;
                    leftDiv.appendChild(nameSpan);

                    const rightDiv = document.createElement('div');
                    rightDiv.style.display = 'flex';
                    rightDiv.style.alignItems = 'center';
                    rightDiv.style.gap = '0.5rem';

                    const priceSpan = document.createElement('span');
                    priceSpan.style.fontSize = '0.82rem';
                    priceSpan.style.color = '#34d399';
                    priceSpan.style.fontWeight = '700';
                    priceSpan.textContent = itemTotal > 0 ? `${curr}${itemTotal.toFixed(2)}` : '';

                    const qtyCtrl = document.createElement('div');
                    qtyCtrl.className = 'trade-qty-ctrl';
                    qtyCtrl.innerHTML = `
                        <button type="button" data-trade-qty-type="have" data-trade-qty-idx="${idx}" data-trade-qty-delta="-1">-</button>
                        <span>${Number(c.quantity) || 1}</span>
                        <button type="button" data-trade-qty-type="have" data-trade-qty-idx="${idx}" data-trade-qty-delta="1">+</button>
                    `;

                    const delBtn = document.createElement('button');
                    delBtn.type = 'button';
                    delBtn.style.background = 'transparent';
                    delBtn.style.border = 'none';
                    delBtn.style.color = 'var(--text-muted)';
                    delBtn.style.cursor = 'pointer';
                    delBtn.style.fontSize = '1.1rem';
                    delBtn.innerHTML = '&times;';
                    delBtn.title = 'Remove card';
                    delBtn.onclick = () => removeFromTradeBinder('have', idx);

                    rightDiv.appendChild(priceSpan);
                    rightDiv.appendChild(qtyCtrl);
                    rightDiv.appendChild(delBtn);

                    li.appendChild(leftDiv);
                    li.appendChild(rightDiv);
                    havesListEl.appendChild(li);
                });
            }

            // Render Wants
            if (wants.length === 0) {
                wantsListEl.innerHTML = `<li style="padding: 2.5rem 1rem; text-align: center; color: var(--text-muted); font-size: 0.88rem;">
                    Wishlist is empty.<br>Click <strong>+ Want</strong> on any missing card in Set Completion or Deck Comparator to track what you need!
                </li>`;
            } else {
                wants.forEach((c, idx) => {
                    totalWantsCount += (c.quantity || 1);
                    const finish = c.finish || 'Normal';
                    const unitPrice = getCardMarketNumericPrice(c.prices, finish) || (c.priceUsd || 0);
                    const itemTotal = unitPrice * (c.quantity || 1);
                    totalWantsValue += itemTotal;

                    const li = document.createElement('li');
                    li.className = 'trade-card-row';

                    const leftDiv = document.createElement('div');
                    leftDiv.style.display = 'flex';
                    leftDiv.style.alignItems = 'center';
                    leftDiv.style.gap = '0.5rem';
                    leftDiv.style.overflow = 'hidden';
                    leftDiv.style.flexWrap = 'wrap';

                    const nameSpan = document.createElement('span');
                    nameSpan.className = 'card-name';
                    nameSpan.textContent = c.name;
                    nameSpan.style.fontSize = '0.9rem';
                    nameSpan.title = "Click to open in Scryfall • Hover to preview card";
                    nameSpan.onclick = (e) => openInScryfall(c.name, e);
                    bindImageHover(nameSpan, c.name, c.imageUrl);

                    const setCodeBadge = c.setCode ? `<span class="badge badge-code" style="font-size: 0.72rem;">${escapeHtml(c.setCode)}${c.collectorNumber ? ` #${escapeHtml(c.collectorNumber)}` : ''}</span>` : '';
                    const finishBadge = renderFinishBadge(finish);

                    leftDiv.innerHTML = `${setCodeBadge} ${finishBadge}`;
                    leftDiv.appendChild(nameSpan);

                    const rightDiv = document.createElement('div');
                    rightDiv.style.display = 'flex';
                    rightDiv.style.alignItems = 'center';
                    rightDiv.style.gap = '0.5rem';

                    const priceSpan = document.createElement('span');
                    priceSpan.style.fontSize = '0.82rem';
                    priceSpan.style.color = '#38bdf8';
                    priceSpan.style.fontWeight = '700';
                    priceSpan.textContent = itemTotal > 0 ? `${curr}${itemTotal.toFixed(2)}` : '';

                    const qtyCtrl = document.createElement('div');
                    qtyCtrl.className = 'trade-qty-ctrl';
                    qtyCtrl.innerHTML = `
                        <button type="button" data-trade-qty-type="want" data-trade-qty-idx="${idx}" data-trade-qty-delta="-1">-</button>
                        <span>${Number(c.quantity) || 1}</span>
                        <button type="button" data-trade-qty-type="want" data-trade-qty-idx="${idx}" data-trade-qty-delta="1">+</button>
                    `;

                    const delBtn = document.createElement('button');
                    delBtn.type = 'button';
                    delBtn.style.background = 'transparent';
                    delBtn.style.border = 'none';
                    delBtn.style.color = 'var(--text-muted)';
                    delBtn.style.cursor = 'pointer';
                    delBtn.style.fontSize = '1.1rem';
                    delBtn.innerHTML = '&times;';
                    delBtn.title = 'Remove card';
                    delBtn.onclick = () => removeFromTradeBinder('want', idx);

                    rightDiv.appendChild(priceSpan);
                    rightDiv.appendChild(qtyCtrl);
                    rightDiv.appendChild(delBtn);

                    li.appendChild(leftDiv);
                    li.appendChild(rightDiv);
                    wantsListEl.appendChild(li);
                });
            }

            delegateEventLocal(havesListEl, 'click', '[data-trade-qty-idx]', (_, btn) => {
                updateTradeItemQty(btn.dataset.tradeQtyType, parseInt(btn.dataset.tradeQtyIdx, 10), parseInt(btn.dataset.tradeQtyDelta, 10));
            });
            delegateEventLocal(wantsListEl, 'click', '[data-trade-qty-idx]', (_, btn) => {
                updateTradeItemQty(btn.dataset.tradeQtyType, parseInt(btn.dataset.tradeQtyIdx, 10), parseInt(btn.dataset.tradeQtyDelta, 10));
            });

            // Summary stats formatted with active market currency
            document.getElementById('tradeHavesValue').textContent = `${curr}${totalHavesValue.toFixed(2)}`;
            document.getElementById('tradeHavesCount').textContent = totalHavesCount;
            document.getElementById('tradeHavesBadge').textContent = `${totalHavesCount} items`;

            document.getElementById('tradeWantsValue').textContent = `${curr}${totalWantsValue.toFixed(2)}`;
            document.getElementById('tradeWantsCount').textContent = totalWantsCount;
            document.getElementById('tradeWantsBadge').textContent = `${totalWantsCount} items`;

            const mobileHavesEl = document.getElementById('tradeHavesMobileCount');
            if (mobileHavesEl) mobileHavesEl.textContent = totalHavesCount;
            const mobileWantsEl = document.getElementById('tradeWantsMobileCount');
            if (mobileWantsEl) mobileWantsEl.textContent = totalWantsCount;

            const diff = totalHavesValue - totalWantsValue;
            const diffEl = document.getElementById('tradeBalanceValue');
            if (diff >= 0) {
                diffEl.textContent = `+${curr}${diff.toFixed(2)}`;
                diffEl.style.color = '#34d399';
            } else {
                diffEl.textContent = `-${curr}${Math.abs(diff).toFixed(2)}`;
                diffEl.style.color = '#f87171';
            }
        }

        window.switchTradeMobileTab = function(tab) {
            const cols = document.querySelectorAll('.trade-column');
            const btnHaves = document.getElementById('tradeMobileBtnHaves');
            const btnWants = document.getElementById('tradeMobileBtnWants');
            if (cols.length < 2) return;
            const havesCol = cols[0];
            const wantsCol = cols[1];
            if (tab === 'haves') {
                havesCol.classList.remove('mobile-hidden');
                wantsCol.classList.add('mobile-hidden');
                if (btnHaves) btnHaves.classList.add('active');
                if (btnWants) btnWants.classList.remove('active');
            } else {
                havesCol.classList.add('mobile-hidden');
                wantsCol.classList.remove('mobile-hidden');
                if (btnHaves) btnHaves.classList.remove('active');
                if (btnWants) btnWants.classList.add('active');
            }
        };

        // Sharing logic
        async function generateTradeShareUrl() {
            const haves = (tradeBinder.haves || []).map(c => {
                const row = [c.name || '', c.setCode || '', c.collectorNumber ? String(c.collectorNumber) : ''];
                const finish = (c.finish && c.finish !== 'Normal') ? c.finish : '';
                const qty = (c.quantity && c.quantity > 1) ? c.quantity : '';
                const price = (c.priceUsd && c.priceUsd > 0) ? Number(c.priceUsd.toFixed(2)) : '';
                if (finish || qty || price) {
                    row.push(finish);
                    if (qty || price) {
                        row.push(qty);
                        if (price) row.push(price);
                    }
                }
                return row;
            });

            const wants = (tradeBinder.wants || []).map(c => {
                const row = [c.name || '', c.setCode || '', c.collectorNumber ? String(c.collectorNumber) : ''];
                const finish = (c.finish && c.finish !== 'Normal') ? c.finish : '';
                const qty = (c.quantity && c.quantity > 1) ? c.quantity : '';
                const price = (c.priceUsd && c.priceUsd > 0) ? Number(c.priceUsd.toFixed(2)) : '';
                if (finish || qty || price) {
                    row.push(finish);
                    if (qty || price) {
                        row.push(qty);
                        if (price) row.push(price);
                    }
                }
                return row;
            });

            const payload = {
                n: localStorage.getItem('archidekt_playerName') || 'Collector',
                h: haves,
                w: wants
            };
            const json = JSON.stringify(payload);

            // Compress payload using native CompressionStream (deflate)
            try {
                if (typeof CompressionStream !== 'undefined') {
                    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate'));
                    const buffer = await new Response(stream).arrayBuffer();
                    let binary = '';
                    const bytes = new Uint8Array(buffer);
                    for (let i = 0; i < bytes.byteLength; i++) {
                        binary += String.fromCharCode(bytes[i]);
                    }
                    const b64 = btoa(binary);
                    return `${window.location.origin}${window.location.pathname}?tab=trade#t=cz.${encodeURIComponent(b64)}`;
                }
            } catch (e) {
                console.warn("CompressionStream fallback to compact base64:", e);
            }

            const b64 = btoa(unescape(encodeURIComponent(json)));
            return `${window.location.origin}${window.location.pathname}?tab=trade#t=${encodeURIComponent(b64)}`;
        }

        async function shareTradeOfferModal() {
            const haves = tradeBinder.haves || [];
            const wants = tradeBinder.wants || [];
            if (haves.length === 0 && wants.length === 0) {
                showToast("Trade binder is empty! Add cards before sharing.");
                return;
            }

            const modal = document.getElementById('shareTradeModal');
            if (modal) modal.style.display = 'flex';

            const input = document.getElementById('shareTradeUrlInput');
            const shortStatus = document.getElementById('shortLinkStatus');

            if (input) {
                input.value = "Creating short link...";
                input.disabled = true;
            }
            if (shortStatus) {
                shortStatus.innerHTML = `<span style="display:inline-block;animation:spin 1s linear infinite;">⏳</span> Generating short link...`;
            }

            try {
                const compactUrl = await generateTradeShareUrl();
                if (input) {
                    input.dataset.directUrl = compactUrl;
                    input.dataset.shortUrl = "";
                }

                // Request short URL from backend
                let shortenedUrl = "";
                try {
                    const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json' });
                    let res = await fetch('/shortenUrl', {
                        method: 'POST',
                        headers: authHeaders,
                        body: JSON.stringify({ url: compactUrl })
                    });
                    if (!res.ok) {
                        res = await fetch(getFnUrlLocal('shortenUrl', 'https://us-central1-commander-challenge.cloudfunctions.net/shortenUrl'), {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify({ url: compactUrl })
                        });
                    }
                    if (res.ok) {
                        const data = await res.json();
                        if (data && data.shortUrl && data.shortUrl.startsWith('http')) {
                            shortenedUrl = data.shortUrl;
                        }
                    }
                } catch (netErr) {
                    console.warn("Short link network request failed:", netErr);
                }

                const finalUrl = shortenedUrl || compactUrl;
                if (input) {
                    input.value = finalUrl;
                    input.disabled = false;
                    if (shortenedUrl) input.dataset.shortUrl = shortenedUrl;
                }

                if (shortStatus) {
                    if (shortenedUrl) {
                        shortStatus.innerHTML = `✨ <strong>Short link ready!</strong> Clean URL (${finalUrl.length} chars) perfect for Discord, Reddit, or texts. <button type="button" data-toggle-direct-share="1" style="background:none;border:none;padding:0;cursor:pointer;color:var(--primary-color);text-decoration:underline;margin-left:6px;font:inherit;">Show full direct link</button>`;
                    } else {
                        shortStatus.textContent = `⚡ Compact Direct Link (${finalUrl.length} chars).`;
                    }
                    delegateEventLocal(shortStatus, 'click', '[data-toggle-direct-share]', () => toggleDirectShareLink());
                }
            } catch (err) {
                console.error("Failed to generate share URL:", err);
                if (input) {
                    input.value = window.location.href;
                    input.disabled = false;
                }
                if (shortStatus) {
                    shortStatus.textContent = "Could not generate link.";
                }
            }
        }

        function toggleDirectShareLink() {
            const input = document.getElementById('shareTradeUrlInput');
            const shortStatus = document.getElementById('shortLinkStatus');
            if (!input || !input.dataset.directUrl) return;

            if (input.value === input.dataset.directUrl) {
                // Switch back to short link
                if (input.dataset.shortUrl) {
                    input.value = input.dataset.shortUrl;
                    if (shortStatus) {
                        shortStatus.innerHTML = `✨ <strong>Short Link Active</strong>. <button type="button" data-toggle-direct-share="1" style="background:none;border:none;padding:0;cursor:pointer;color:var(--primary-color);text-decoration:underline;margin-left:6px;font:inherit;">Show full direct link</button>`;
                    }
                }
            } else {
                // Show direct link
                input.value = input.dataset.directUrl;
                if (shortStatus) {
                    shortStatus.innerHTML = `🔗 Direct compact URL displayed (${input.value.length} chars). <button type="button" data-toggle-direct-share="1" style="background:none;border:none;padding:0;cursor:pointer;color:var(--primary-color);text-decoration:underline;margin-left:6px;font:inherit;">Switch to short link</button>`;
                }
            }
        }

        function closeShareTradeModal() {
            const modal = document.getElementById('shareTradeModal');
            if (modal) modal.style.display = 'none';
        }

        function copyTradeUrlFromInput() {
            const input = document.getElementById('shareTradeUrlInput');
            if (!input || !input.value) return;
            navigator.clipboard.writeText(input.value)
                .then(() => {
                    const btnText = document.getElementById('copyTradeBtnText');
                    if (btnText) btnText.textContent = "Copied! 🎉";
                    showToast("Trade link copied to clipboard!");
                    setTimeout(() => { if (btnText) btnText.textContent = "Copy Link"; }, 2500);
                })
                .catch(() => showToast("Failed to copy link."));
        }

        function copyTradeTextList() {
            const haves = tradeBinder.haves || [];
            const wants = tradeBinder.wants || [];
            if (haves.length === 0 && wants.length === 0) {
                showToast("Trade binder is empty! Add cards first.");
                return;
            }

            const curr = getMarketCurrency();
            let text = `🤝 MTG TRADE OFFER (${getMarketDisplayName()})\n\n`;
            if (haves.length > 0) {
                text += "🟢 CARDS FOR TRADE (HAVES):\n";
                haves.forEach(c => {
                    const set = c.setCode ? ` [${c.setCode}${c.collectorNumber ? ` #${c.collectorNumber}` : ''}]` : '';
                    const finishStr = c.finish && c.finish !== 'Normal' ? ` (${c.finish})` : '';
                    const unitPrice = getCardMarketNumericPrice(c.prices, c.finish) || (c.priceUsd || 0);
                    const price = unitPrice > 0 ? ` (${curr}${(unitPrice * (c.quantity || 1)).toFixed(2)})` : '';
                    text += `• ${c.quantity || 1}x ${c.name}${set}${finishStr}${price}\n`;
                });
                text += "\n";
            }
            if (wants.length > 0) {
                text += "🔵 LOOKING FOR (WANTS):\n";
                wants.forEach(c => {
                    const set = c.setCode ? ` [${c.setCode}${c.collectorNumber ? ` #${c.collectorNumber}` : ''}]` : '';
                    const finishStr = c.finish && c.finish !== 'Normal' ? ` (${c.finish})` : '';
                    const unitPrice = getCardMarketNumericPrice(c.prices, c.finish) || (c.priceUsd || 0);
                    const price = unitPrice > 0 ? ` (${curr}${(unitPrice * (c.quantity || 1)).toFixed(2)})` : '';
                    text += `• ${c.quantity || 1}x ${c.name}${set}${finishStr}${price}\n`;
                });
            }

            navigator.clipboard.writeText(text)
                .then(() => showToast("Copied formatted trade list to clipboard! 📋"))
                .catch(() => showToast("Failed to copy text."));
        }

        async function checkIncomingTradeLink() {
            let raw = '';
            const hash = window.location.hash || '';
            if (hash.startsWith('#t=')) {
                raw = hash.substring(3);
            } else if (hash.startsWith('#trade=')) {
                raw = hash.substring(7);
            } else {
                const params = new URLSearchParams(window.location.search);
                if (params.get('t')) raw = params.get('t');
                else if (params.get('trade')) raw = params.get('trade');
            }
            if (!raw) return false;

            try {
                const cleanStr = decodeURIComponent(raw.trim());
                let json = '';

                if (cleanStr.startsWith('cz.')) {
                    // Decompress Deflate stream
                    const b64 = cleanStr.substring(3);
                    const binary = atob(b64);
                    const bytes = new Uint8Array(binary.length);
                    for (let i = 0; i < binary.length; i++) {
                        bytes[i] = binary.charCodeAt(i);
                    }
                    if (typeof DecompressionStream !== 'undefined') {
                        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
                        json = await new Response(stream).text();
                    } else {
                        console.warn("DecompressionStream not supported in this browser.");
                        return false;
                    }
                } else {
                    // Base64 decoded
                    try {
                        json = decodeURIComponent(escape(atob(cleanStr)));
                    } catch (e) {
                        json = atob(cleanStr);
                    }
                }

                const data = JSON.parse(json);
                if (!data) return false;

                const parseCard = (c) => {
                    if (Array.isArray(c)) {
                        // Compact tuple: [name, setCode, collectorNumber, finish, quantity, priceUsd]
                        const name = c[0] || '';
                        const setCode = c[1] || '';
                        const collectorNumber = c[2] ? String(c[2]) : '';
                        const finish = c[3] || 'Normal';
                        const quantity = parseInt(c[4]) || 1;
                        const priceUsd = parseFloat(c[5]) || 0;
                        const imageUrl = (setCode && collectorNumber)
                            ? `https://api.scryfall.com/cards/${encodeURIComponent(setCode.toLowerCase())}/${encodeURIComponent(collectorNumber)}?format=image`
                            : (name ? `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=image` : '');
                        return {
                            name,
                            setCode,
                            collectorNumber,
                            finish,
                            quantity,
                            priceUsd,
                            imageUrl
                        };
                    }
                    // Legacy object format
                    const name = c.n || c.name || '';
                    const setCode = c.s || c.setCode || '';
                    const collectorNumber = c.cn ? String(c.cn) : (c.collectorNumber ? String(c.collectorNumber) : '');
                    const finish = c.f || c.finish || 'Normal';
                    const quantity = c.q || c.quantity || 1;
                    const priceUsd = c.p || c.priceUsd || 0;
                    let imageUrl = c.img || c.imageUrl || '';
                    if (!imageUrl) {
                        if (setCode && collectorNumber) {
                            imageUrl = `https://api.scryfall.com/cards/${encodeURIComponent(setCode.toLowerCase())}/${encodeURIComponent(collectorNumber)}?format=image`;
                        } else if (name) {
                            imageUrl = `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=image`;
                        }
                    }
                    return {
                        name,
                        setCode,
                        collectorNumber,
                        finish,
                        quantity,
                        priceUsd,
                        imageUrl
                    };
                };

                const havesRaw = Array.isArray(data.h) ? data.h : (Array.isArray(data.haves) ? data.haves : []);
                const wantsRaw = Array.isArray(data.w) ? data.w : (Array.isArray(data.wants) ? data.wants : []);

                if (havesRaw.length > 0 || wantsRaw.length > 0) {
                    incomingFriendTrade = {
                        name: data.n || data.name || 'Friend',
                        haves: havesRaw.map(parseCard),
                        wants: wantsRaw.map(parseCard)
                    };
                    renderFriendTradeOffer();
                    return true;
                }
            } catch (e) {
                console.warn("Could not decode incoming trade offer:", e);
            }
            return false;
        }

        function renderFriendTradeOffer() {
            if (!incomingFriendTrade) return;
            const banner = document.getElementById('friendTradeBanner');
            if (!banner) return;
            banner.style.display = 'block';

            const titleEl = document.getElementById('friendOfferTitle');
            const subEl = document.getElementById('friendOfferSubtitle');
            const havesCount = incomingFriendTrade.haves.reduce((s, c) => s + (c.quantity || 1), 0);
            const wantsCount = incomingFriendTrade.wants.reduce((s, c) => s + (c.quantity || 1), 0);
            const curr = getMarketCurrency();
            const totalValue = incomingFriendTrade.haves.reduce((s, c) => s + ((c.priceUsd || 0) * (c.quantity || 1)), 0);

            if (titleEl) titleEl.textContent = `🤝 ${incomingFriendTrade.name}'s Trade Offer`;
            if (subEl) subEl.textContent = `${havesCount} cards available for trade • ${wantsCount} cards wanted • Total Offer Value: ${curr}${totalValue.toFixed(2)}`;

            compareFriendTradeAgainstCollection();
        }

        function dismissFriendTradeBanner() {
            const banner = document.getElementById('friendTradeBanner');
            if (banner) banner.style.display = 'none';
            history.replaceState({}, '', window.location.pathname + '?tab=trade');
            incomingFriendTrade = null;
        }

        function importFriendTradeToBinder() {
            if (!incomingFriendTrade) return;
            incomingFriendTrade.haves.forEach(c => {
                addToTradeBinder({
                    name: c.name,
                    setCode: c.setCode,
                    collectorNumber: c.collectorNumber || '',
                    finish: c.finish || 'Normal',
                    isFoil: String(c.finish || '').toLowerCase().includes('foil'),
                    priceUsd: c.priceUsd,
                    imageUrl: c.imageUrl || '',
                    type: 'have'
                });
            });
            incomingFriendTrade.wants.forEach(c => {
                addToTradeBinder({
                    name: c.name,
                    setCode: c.setCode,
                    collectorNumber: c.collectorNumber || '',
                    finish: c.finish || 'Normal',
                    isFoil: String(c.finish || '').toLowerCase().includes('foil'),
                    priceUsd: c.priceUsd,
                    imageUrl: c.imageUrl || '',
                    type: 'want'
                });
            });
            showToast("Copied friend's trade cards into your Trade Binder!");
        }

        function compareFriendTradeAgainstCollection() {
            if (!incomingFriendTrade) return;
            const container = document.getElementById('friendTradeMatches');
            if (!container) return;
            container.innerHTML = '';

            const ownedCardMap = new Map();
            if (Array.isArray(cachedParsedCsv)) {
                cachedParsedCsv.forEach(it => {
                    const n = (it.name || it.card?.name || '').toLowerCase().trim();
                    if (n) ownedCardMap.set(n, (ownedCardMap.get(n) || 0) + (parseInt(it.quantity || it.count) || 1));
                });
            } else if (Array.isArray(currentCollectionData)) {
                currentCollectionData.forEach(it => {
                    const n = (it.name || it.card?.name || '').toLowerCase().trim();
                    if (n) ownedCardMap.set(n, (ownedCardMap.get(n) || 0) + (parseInt(it.quantity || it.count) || 1));
                });
            }

            const hasCollection = ownedCardMap.size > 0;
            const noticeEl = document.getElementById('friendTradeCollectionNotice');
            if (noticeEl) {
                noticeEl.textContent = hasCollection
                    ? `Cross-referencing with your active collection (${ownedCardMap.size.toLocaleString()} unique cards loaded).`
                    : `⚠️ Load your collection in Step 1 above to automatically see which cards you need from this offer!`;
            }

            const cardsYouNeed = [];
            incomingFriendTrade.haves.forEach(c => {
                const owned = ownedCardMap.get(c.name.toLowerCase()) || 0;
                if (!hasCollection || owned === 0) {
                    cardsYouNeed.push(c);
                }
            });

            const cardsYouCanOffer = [];
            incomingFriendTrade.wants.forEach(c => {
                const owned = ownedCardMap.get(c.name.toLowerCase()) || 0;
                if (hasCollection && owned > 0) {
                    cardsYouCanOffer.push({ ...c, youOwn: owned });
                }
            });

            const box1 = document.createElement('div');
            box1.className = 'match-box';
            box1.innerHTML = `
                <div style="font-weight: 800; font-size: 0.95rem; margin-bottom: 0.5rem; color: #34d399; display: flex; align-items: center; gap: 0.35rem;">
                    <span>🎯</span> Cards They Have That You Don't Own (${cardsYouNeed.length})
                </div>
                <div style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0.5rem;">
                    ${hasCollection ? 'Cards missing from your collection that are in this offer:' : 'Cards offered:'}
                </div>
                <ul style="list-style: none; padding: 0; margin: 0; max-height: 180px; overflow-y: auto; display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.85rem;">
                    ${cardsYouNeed.length > 0 ? cardsYouNeed.map(c => `
                        <li style="display: flex; justify-content: space-between; align-items: center; background: var(--bg-color); padding: 0.35rem 0.6rem; border-radius: 6px;">
                            <span>${Number(c.quantity) || 1}x <strong>${escapeHtml(c.name)}</strong> ${c.setCode ? `<span class="badge badge-code">${escapeHtml(c.setCode)}</span>` : ''}</span>
                            <span style="color: #34d399; font-weight: 700;">${c.priceUsd ? `$${(Number(c.priceUsd) * (Number(c.quantity) || 1)).toFixed(2)}` : ''}</span>
                        </li>
                    `).join('') : '<li style="color: var(--text-muted); padding: 0.5rem 0;">You already own all cards offered by your friend!</li>'}
                </ul>
            `;

            const box2 = document.createElement('div');
            box2.className = 'match-box';
            box2.innerHTML = `
                <div style="font-weight: 800; font-size: 0.95rem; margin-bottom: 0.5rem; color: #38bdf8; display: flex; align-items: center; gap: 0.35rem;">
                    <span>🔄</span> Cards They Want That You Own (${cardsYouCanOffer.length})
                </div>
                <div style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0.5rem;">
                    ${hasCollection ? 'Wishlist cards you have in your collection:' : 'Friend wishlist:'}
                </div>
                <ul style="list-style: none; padding: 0; margin: 0; max-height: 180px; overflow-y: auto; display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.85rem;">
                    ${cardsYouCanOffer.length > 0 ? cardsYouCanOffer.map(c => `
                        <li style="display: flex; justify-content: space-between; align-items: center; background: var(--bg-color); padding: 0.35rem 0.6rem; border-radius: 6px;">
                            <span>${Number(c.quantity) || 1}x <strong>${escapeHtml(c.name)}</strong> <span class="badge" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; font-size: 0.72rem;">You own: ${Number(c.youOwn) || 0}x</span></span>
                            <span style="color: #38bdf8; font-weight: 700;">${c.priceUsd ? `$${(Number(c.priceUsd) * (Number(c.quantity) || 1)).toFixed(2)}` : ''}</span>
                        </li>
                    `).join('') : `<li style="color: var(--text-muted); padding: 0.5rem 0;">${hasCollection ? 'You don’t have extra copies of cards on their wishlist.' : 'Load your collection to see matches.'}</li>`}
                </ul>
            `;

            container.appendChild(box1);
            container.appendChild(box2);
        }

        // ==================== WHAT CAN I BUILD & PRECON UPGRADER ====================
        let currentBuildSubTab = 'new'; // 'new' | 'upgrades' | 'commanders'
        let currentBuildFilter = 'all'; // 'all' | 'precon' | 'edhrec' | 'owned_cmdrs'
        let currentBuildThreshold = 50; // 50 (default) | 75 | 0
        const expandedMissingDrawers = new Set();

        function showHoverPreview(e, cardName) {
            if (typeof showScryfallHover === 'function') {
                showScryfallHover(cardName, e);
            }
        }
        function hideHoverPreview() {
            if (typeof hideScryfallHover === 'function') {
                hideScryfallHover();
            }
        }
        window.showHoverPreview = showHoverPreview;
        window.hideHoverPreview = hideHoverPreview;

        function parseDecklistText(text) {
            return parseDecklistCards(text);
        }
        window.parseDecklistText = parseDecklistText;

        const BASIC_LAND_NAMES = new Set([
            'plains', 'island', 'swamp', 'mountain', 'forest', 'wastes',
            'snow-covered plains', 'snow-covered island', 'snow-covered swamp',
            'snow-covered mountain', 'snow-covered forest', 'snow-covered wastes'
        ]);

        function parseDecklistCards(decklistStr, commanderName = '') {
            const lines = (decklistStr || '').split('\n');
            const cards = [];
            for (const raw of lines) {
                const line = raw.trim();
                if (!line || line.startsWith('//')) continue;
                const m = line.match(/^(\d+)\s+(.+?)(?:\s+\([A-Z0-9]+\)\s*.*)?$/);
                if (m) {
                    const qty = parseInt(m[1], 10) || 1;
                    let name = m[2].trim().replace(/\s+\([A-Z0-9]+\).*$/, '').replace(/\s+\*F\*$/, '').trim();
                    const isBasic = BASIC_LAND_NAMES.has(name.toLowerCase());
                    const isCommander = Boolean(commanderName && name.toLowerCase() === commanderName.toLowerCase());
                    cards.push({
                        name,
                        quantity: qty,
                        isBasic,
                        isCommander,
                        price: isBasic ? 0 : 0.75
                    });
                }
            }
            return cards;
        }

        // Official Commander Power Bracket Card Sets (Game Changers, Mass Land Denial, Extra Turns)
        const BRACKET_GAME_CHANGERS = new Set([
            "ad nauseam", "ancient tomb", "apocalypse chimera", "armageddon", "bolas's citadel",
            "brain freeze", "cataclysm", "channel", "chrome mox", "consecrated sphinx",
            "craterhoof behemoth", "cyclonic rift", "deflecting swat", "demonic consultation",
            "demonic tutor", "dockside extortionist", "doomsday", "drannith magistrate",
            "eladamri's call", "enlightened tutor", "esper sentinel", "expropriate",
            "fierce guardianship", "finale of devastation", "flusterstorm", "food chain",
            "force of despair", "force of negation", "force of vigor", "force of will", "gaea's cradle",
            "gamble", "gilded drake", "god-pharaoh's statue", "grand abolisher", "grim monolith",
            "hullbreacher", "imperial seal", "intuition", "isochron scepter", "jeska's will",
            "jeweled lotus", "jokulhaups", "karn, the great creator", "kinnan, bonder prodigy",
            "koll, the forgemaster", "koma, cosmos serpent", "korvold, fae-cursed king",
            "krark, the thumbless", "kroxa, titan of death's hunger", "leovold, emissary of trest",
            "lion's eye diamond", "lotus petal", "mana crypt", "mana drain", "mana vault",
            "mental misstep", "mindbreak trap", "mishra's workshop", "mox diamond", "mox opal",
            "mystical tutor", "narset, parter of veils", "nature's will", "necropotence",
            "notion thief", "najeela, the blade-blossom", "opposition agent", "orcish bowmasters",
            "pact of negation", "peer into the abyss", "phyrexian altar", "prossh, skyraider of kher",
            "protean hulk", "razaketh, the foulblooded", "rhystic study", "serra ascendant",
            "silence", "smothering tithe", "staff of domination", "stasis", "survival of the fittest",
            "swan song", "sword of feast and famine", "sylvan library", "tainted pact",
            "teferi, hero of dominaria", "teferi, time raveler", "teferi's protection",
            "thassa's oracle", "the great henge", "the one ring", "time sieve",
            "time stretch", "time warp", "timetwister", "tivit, seller of secrets",
            "tooth and nail", "torment of hailfire", "toxic deluge", "triumph of the hordes",
            "trouble in pairs", "underworld breach", "urza, lord high artificer",
            "vampiric tutor", "vorinclex, voice of hunger", "wheel of fortune",
            "windfall", "winter orb", "worldly tutor", "yuriko, the tiger's shadow"
        ]);

        const BRACKET_MASS_LAND_DENIAL = new Set([
            "armageddon", "cataclysm", "jokulhaups", "obliterate", "ravages of war",
            "ruination", "decree of annihilation", "fall of the thran", "impending disaster",
            "sunder", "wildfire", "devastating dreams", "worldfire"
        ]);

        const BRACKET_EXTRA_TURNS = new Set([
            "time warp", "time stretch", "expropriate", "temporal manipulation",
            "capture of jingzhou", "nexus of fate", "beacon of tomorrows",
            "karn's temporal sundering", "alrund's epiphany", "walk the aeons",
            "temporal trespass", "part the waterveil", "plea for power"
        ]);

        function getDeckPowerBracket(deck) {
            if (deck.bracket && !isNaN(parseInt(deck.bracket, 10))) {
                return parseInt(deck.bracket, 10);
            }
            if (deck.edhBracket && !isNaN(parseInt(deck.edhBracket, 10))) {
                return parseInt(deck.edhBracket, 10);
            }
            if (deck.type === 'precon') {
                return 2;
            }

            const title = ((deck.name || '') + ' ' + (deck.theme || '') + ' ' + (deck.strategy || '')).toLowerCase();
            if (/\bcedh\b/i.test(title)) return 5;
            const bMatch = title.match(/bracket\s*([1-5])/i) || title.match(/\bb([1-5])\b/i);
            if (bMatch) return parseInt(bMatch[1], 10);

            const cardList = deck.cards || deck.keyCards || (deck.decklist ? parseDecklistCards(deck.decklist, deck.commander) : []);
            let gcCount = 0;
            let mldCount = 0;
            let turnCount = 0;

            for (let c of cardList) {
                const rawName = typeof c === 'string' ? c : (c.name || c.n || '');
                const norm = rawName.toLowerCase().trim();
                const qty = typeof c === 'object' && c.quantity ? c.quantity : 1;
                if (BRACKET_GAME_CHANGERS.has(norm)) gcCount += qty;
                if (BRACKET_MASS_LAND_DENIAL.has(norm)) mldCount += qty;
                if (BRACKET_EXTRA_TURNS.has(norm)) turnCount += qty;
            }

            if (gcCount >= 8) return 5;
            if (gcCount >= 4 || mldCount >= 1 || turnCount >= 2) return 4;
            if (gcCount >= 1) return 3;
            return 2;
        }

        function getBracketInfo(bracketNum) {
            const b = parseInt(bracketNum, 10) || 2;
            switch (b) {
                case 1:
                    return {
                        num: 1,
                        label: 'Exhibition',
                        color: '#94a3b8',
                        bg: 'rgba(148, 163, 184, 0.15)',
                        border: 'rgba(148, 163, 184, 0.35)',
                        desc: 'Bracket 1: Exhibition / Casual Jank'
                    };
                case 2:
                    return {
                        num: 2,
                        label: 'Core Casual',
                        color: '#38bdf8',
                        bg: 'rgba(56, 189, 248, 0.15)',
                        border: 'rgba(56, 189, 248, 0.35)',
                        desc: 'Bracket 2: Core Casual'
                    };
                case 3:
                    return {
                        num: 3,
                        label: 'Upgraded',
                        color: '#c084fc',
                        bg: 'rgba(168, 85, 247, 0.2)',
                        border: 'rgba(168, 85, 247, 0.45)',
                        desc: 'Bracket 3: Upgraded Casual (1-3 Game Changers)'
                    };
                case 4:
                    return {
                        num: 4,
                        label: 'Optimized',
                        color: '#fbbf24',
                        bg: 'rgba(245, 158, 11, 0.2)',
                        border: 'rgba(245, 158, 11, 0.45)',
                        desc: 'Bracket 4: Optimized / High Power (4+ Game Changers / Combos)'
                    };
                case 5:
                    return {
                        num: 5,
                        label: 'cEDH',
                        color: '#f87171',
                        bg: 'rgba(244, 63, 94, 0.2)',
                        border: 'rgba(244, 63, 94, 0.45)',
                        desc: 'Bracket 5: cEDH / Max Competitive Power'
                    };
                default:
                    return {
                        num: b,
                        label: `Bracket ${b}`,
                        color: '#c084fc',
                        bg: 'rgba(168, 85, 247, 0.2)',
                        border: 'rgba(168, 85, 247, 0.45)',
                        desc: `Bracket ${b}`
                    };
            }
        }

        // Popular EDHREC archetypes with full 100-card Commander decklists
        const EDHREC_META_DECKS = [
            {
                id: 'edhrec-krenko',
                name: "Krenko Goblin Overrun",
                commander: "Krenko, Mob Boss",
                type: 'edhrec',
                set: 'M13',
                colors: ['R'],
                imageUrl: 'https://api.scryfall.com/cards/named?exact=Krenko%2C%20Mob%20Boss&format=image&version=art_crop',
                sourceUrl: 'https://edhrec.com/commanders/krenko-mob-boss',
                theme: "Goblin Swarm & Exponential Tokens",
                strategy: "Multiply Goblin tokens exponentially with Krenko. Overwhelm opponents with haste anthems, burn on creature entry, and sacrificial artillery.",
                cardCount: 100,
                decklist: `// Commander\n1 Krenko, Mob Boss (M13) 138\n\n// Mainboard\n1 Goblin Chieftain (M12) 138\n1 Goblin Warchief (DOM) 130\n1 Goblin King (10E) 207\n1 Goblin Trashmaster (M19) 144\n1 Pashalik Mons (MH1) 138\n1 Goblin Recruiter (6ED) 186\n1 Goblin Matron (MH1) 129\n1 Goblin Ringleader (M20) 143\n1 Muxus, Goblin Grandee (JMP) 24\n1 Krenko, Tin Street Kingpin (WAR) 137\n1 Siege-Gang Commander (EMA) 147\n1 Rundvelt Hordemaster (DMU) 142\n1 Conspicuous Snoop (M21) 139\n1 Goblin Piledriver (ORI) 151\n1 Legion Loyalist (GTC) 97\n1 Goblin Bushwhacker (ZEN) 125\n1 Reckless Bushwhacker (OGW) 116\n1 Warren Instigator (ZEN) 154\n1 Battle Cry Goblin (AFR) 132\n1 Squee, the Immortal (DOM) 149\n1 Goro-Goro, Disciple of Ryusei (NEO) 145\n1 Hobgoblin Bandit Lord (AFR) 147\n1 Dark-Dweller Oracle (M19) 134\n1 Goblin Chirurgeon (FEM) 54\n1 Arms Dealer (M13) 120\n1 Brash Taunter (M21) 133\n1 Fanatical Firebrand (RIX) 101\n1 Torch Courier (GRN) 119\n1 Beetleback Chief (EMA) 120\n1 Skirk Prospector (DOM) 144\n1 Impact Tremors (DTK) 140\n1 Purphoros, God of the Forge (THS) 135\n1 Shared Animosity (MOR) 104\n1 Goblin Bombardment (MH2) 279\n1 Quest for the Goblin Lord (WWK) 86\n1 Mechanized Warfare (BRO) 139\n1 Chaos Warp (C14) 176\n1 Blasphemous Act (ISD) 150\n1 Jeska's Will (CMR) 187\n1 Deflecting Swat (C20) 50\n1 Bolt Bend (WAR) 115\n1 Brightstone Ritual (ONS) 191\n1 Battle Hymn (AVR) 128\n1 Massive Raid (GTC) 100\n1 You See a Pair of Goblins (AFR) 170\n1 Hordeling Outburst (KTK) 111\n1 Dragon Fodder (ALA) 93\n1 Krenko's Command (M13) 139\n1 Empty the Warrens (TSP) 152\n1 Sol Ring (C14) 268\n1 Arcane Signet (ELD) 331\n1 Ruby Medallion (TMP) 295\n1 Skullclamp (DST) 140\n1 Lightning Greaves (MRD) 199\n1 Swiftfoot Boots (M12) 219\n1 Thornbite Staff (MOR) 145\n1 Illusionist's Bracers (GTC) 231\n1 Herald's Horn (C17) 53\n1 Ashnod's Altar (EMA) 218\n1 Phyrexian Altar (INV) 306\n1 Mind Stone (10E) 335\n1 Thought Vessel (C15) 55\n1 Castle Embereth (ELD) 239\n1 Nykthos, Shrine to Nyx (THS) 223\n1 Forgotten Cave (ONS) 317\n1 Command Beacon (C15) 56\n1 War Room (CMR) 361\n1 Den of the Bugbear (AFR) 254\n1 Cavern of Souls (AVR) 226\n1 Hanweir Battlements (EMN) 204\n29 Mountain (BLB) 274`
            },
            {
                id: 'edhrec-yuriko',
                name: "Yuriko Ninjutsu Tempo",
                commander: "Yuriko, the Tiger's Shadow",
                type: 'edhrec',
                set: 'C18',
                colors: ['U', 'B'],
                imageUrl: 'https://api.scryfall.com/cards/named?exact=Yuriko%2C%20the%20Tiger%27s%20Shadow&format=image&version=art_crop',
                sourceUrl: 'https://edhrec.com/commanders/yuriko-the-tigers-shadow',
                theme: "Commander Ninjutsu & Big-Mana Burn",
                strategy: "Cheat Yuriko into play uncounterably via Commander Ninjutsu. Stack the top of your deck with colossal mana value spells to burn opponents simultaneously.",
                cardCount: 100,
                decklist: `// Commander\n1 Yuriko, the Tiger's Shadow (C18) 52\n\n// Mainboard\n1 Ingenious Infiltrator (MH1) 204\n1 Silver-Fur Master (NEO) 236\n1 Moon-Circuit Hacker (NEO) 67\n1 Ninja of the Deep Hours (BOK) 44\n1 Mist-Syndicate Naga (MH1) 58\n1 Prosperous Thief (NEO) 73\n1 Throat Slitter (BOK) 88\n1 Dokuchi Silencer (NEO) 95\n1 Mistblade Shinobi (BOK) 40\n1 Thousand-Faced Shadow (NEO) 86\n1 Nashi, Moon Sage's Scion (NEO) 114\n1 Changeling Outcast (MH1) 78\n1 Ornithopter (ATQ) 66\n1 Memnite (SOM) 174\n1 Faerie Seer (MH1) 51\n1 Slither Blade (AKH) 71\n1 Siren Stormtamer (XLN) 79\n1 Spectral Sailor (M20) 76\n1 Mothdust Changeling (MOR) 42\n1 Tetsuko Umezawa, Fugitive (DOM) 69\n1 Sakashima's Student (PC2) 24\n1 Kaito Shizuki (NEO) 226\n1 Kaito, Dancing Shadow (ONE) 204\n1 Brainstorm (ICE) 61\n1 Ponder (LRW) 79\n1 Preordain (M11) 70\n1 Lim-Dûl's Vault (ALL) 112\n1 Mystical Tutor (MIR) 80\n1 Vampiric Tutor (6ED) 165\n1 Demonic Tutor (3ED) 105\n1 Scroll Rack (TMP) 308\n1 Sensei's Divining Top (CHK) 268\n1 Cyclonic Rift (RTR) 35\n1 Counterspell (4ED) 65\n1 Fierce Guardianship (C20) 35\n1 Force of Will (ALL) 28\n1 Force of Negation (MH1) 52\n1 Swan Song (THS) 65\n1 Arcane Denial (ALL) 22\n1 Infernal Grasp (MID) 107\n1 Snuff Out (MMQ) 162\n1 Deadly Rollick (C20) 42\n1 Temporal Trespass (FRF) 55\n1 Dig Through Time (KTK) 36\n1 Treasure Cruise (KTK) 59\n1 Shadow of Mortality (SNC) 94\n1 Draco (PLS) 131\n1 Blinkmoth Infusion (5DN) 25\n1 Sol Ring (C18) 222\n1 Arcane Signet (ELD) 331\n1 Dimir Signet (RAV) 260\n1 Talisman of Dominance (MRD) 253\n1 Thought Vessel (C15) 55\n1 Lightning Greaves (MRD) 199\n1 Swiftfoot Boots (M12) 219\n1 Watery Grave (GTC) 249\n1 Drowned Catacomb (M13) 223\n1 Polluted Delta (KTK) 239\n1 Morphic Pool (BBD) 83\n1 Choked Estuary (SOI) 270\n1 Sunken Hollow (BFZ) 249\n1 Shipwreck Marsh (MID) 267\n1 Underground River (ICE) 359\n1 Clearwater Pathway (ZNR) 260\n1 Command Tower (C18) 235\n1 Exotic Orchard (CON) 142\n1 Reliquary Tower (M13) 227\n1 Bojuka Bog (WWK) 132\n15 Island (BLB) 271\n16 Swamp (BLB) 273`
            },
            {
                id: 'edhrec-miirym',
                name: "Miirym Dragon Multiplier",
                commander: "Miirym, Sentinel Wyrm",
                type: 'edhrec',
                set: 'CLB',
                colors: ['G', 'U', 'R'],
                imageUrl: 'https://api.scryfall.com/cards/named?exact=Miirym%2C%20Sentinel%20Wyrm&format=image&version=art_crop',
                sourceUrl: 'https://edhrec.com/commanders/miirym-sentinel-wyrm',
                theme: "Dragon Tribal & Token Duplication",
                strategy: "Cast colossal Dragons that Miirym duplicates for free into non-legendary token clones. Trigger explosive enter-the-battlefield burn and overwhelm the skies.",
                cardCount: 100,
                decklist: `// Commander\n1 Miirym, Sentinel Wyrm (CLB) 284\n\n// Mainboard\n1 Utvara Hellkite (RTR) 110\n1 Goldspan Dragon (KHM) 139\n1 Old Gnawbone (AFR) 197\n1 Terror of the Peaks (M21) 164\n1 Scourge of Valkas (M14) 151\n1 Dragon Tempest (DTK) 136\n1 Lathliss, Dragon Queen (M19) 149\n1 Ganax, Astral Hunter (CLB) 176\n1 Thrakkus the Butcher (CLB) 295\n1 Atarka, World Render (FRF) 149\n1 Savage Ventmaw (DTK) 231\n1 Klauth, Unrivaled Ancient (AFC) 49\n1 Lozhan, Dragons' Legacy (CLB) 281\n1 Renari, Merchant of Marvels (CLB) 90\n1 Earthquake Dragon (CLB) 228\n1 Dragonlord's Servant (DTK) 138\n1 Dragonspeaker Shaman (SCG) 89\n1 Scaled Nurturer (CLB) 252\n1 Orb of Dragonkind (AFR) 157\n1 Dragon's Hoard (M19) 232\n1 Carnelian Orb of Dragonkind (CLB) 166\n1 Jade Orb of Dragonkind (CLB) 236\n1 Lapis Orb of Dragonkind (CLB) 82\n1 Sol Ring (CLB) 873\n1 Arcane Signet (CLB) 846\n1 Izzet Signet (GPT) 153\n1 Gruul Signet (GPT) 150\n1 Simic Signet (DIS) 166\n1 Talisman of Creativity (MH1) 231\n1 Talisman of Impulse (MRD) 254\n1 Talisman of Curiosity (MH1) 232\n1 Farseek (M13) 170\n1 Cultivate (M11) 168\n1 Kodama's Reach (CHK) 225\n1 Nature's Lore (ICE) 252\n1 Three Visits (PTK) 155\n1 Skyshroud Claim (NMS) 122\n1 Heroic Intervention (AER) 109\n1 Cyclonic Rift (RTR) 35\n1 Beast Within (NPH) 103\n1 Chaos Warp (C14) 176\n1 Counterspell (4ED) 65\n1 Temur Ascendancy (KTK) 207\n1 Garruk's Uprising (M21) 186\n1 Elemental Bond (ORI) 174\n1 Kindred Discovery (C17) 11\n1 Crucible of Fire (ALA) 99\n1 Blasphemous Act (ISD) 150\n1 Stomping Ground (GTC) 247\n1 Steam Vents (RTR) 247\n1 Breeding Pool (GTC) 240\n1 Ketria Triome (IKO) 250\n1 Command Tower (CLB) 351\n1 Haven of the Spirit Dragon (DTK) 249\n1 Crucible of the Spirit Dragon (FRF) 167\n1 Path of Ancestry (C17) 56\n1 Exotic Orchard (CON) 142\n1 Karplusan Forest (ICE) 354\n1 Shivan Reef (APC) 142\n1 Yavimaya Coast (APC) 143\n1 Spire Garden (BBD) 85\n1 Training Center (CMR) 358\n1 Rejuvenating Springs (CMR) 354\n1 Fabled Passage (ELD) 244\n13 Mountain (BLB) 274\n12 Forest (BLB) 275\n10 Island (BLB) 271`
            }
        ];

        // Process EDHREC meta decks cards
        EDHREC_META_DECKS.forEach(d => {
            d.cards = parseDecklistCards(d.decklist, d.commander);
            if (!d.sourceUrl && d.commander) {
                const slug = d.commander.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
                d.sourceUrl = `https://edhrec.com/commanders/${slug}`;
            }
        });

        let BUILD_DECKS_CATALOG = [...EDHREC_META_DECKS];
        let buildDecksLoadedPromise = null;

        async function loadBuildDecksCatalog() {
            if (BUILD_DECKS_CATALOG.length > EDHREC_META_DECKS.length + 10) {
                return BUILD_DECKS_CATALOG;
            }
            if (buildDecksLoadedPromise) {
                return buildDecksLoadedPromise;
            }

            buildDecksLoadedPromise = (async () => {
                let precons = [];
                let popularDecks = [];

                try {
                    const res = await fetch('./commander-precons.json?v=12.16');
                    if (res.ok) {
                        const preconsData = await res.json();
                        if (Array.isArray(preconsData) && preconsData.length > 0) {
                            precons = preconsData.map(p => {
                                const id = `precon-${(p.code || 'cmd').toLowerCase()}-${(p.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
                                const cards = parseDecklistCards(p.decklist, p.commander);
                                const bannerUrl = p.scryfallId
                                    ? `https://api.scryfall.com/cards/${p.scryfallId}?format=image&version=art_crop`
                                    : `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(p.commander)}&format=image&version=art_crop`;
                                const sourceUrl = p.source || (p.code ? `https://mtg.fandom.com/wiki/${encodeURIComponent(p.name)}` : '');
                                return {
                                    id,
                                    name: p.name,
                                    commander: p.commander,
                                    type: 'precon',
                                    set: p.code || 'CMD',
                                    releaseDate: p.releaseDate || '',
                                    colors: p.colors || [],
                                    scryfallId: p.scryfallId || null,
                                    imageUrl: bannerUrl,
                                    sourceUrl,
                                    theme: p.theme || 'Commander Precon',
                                    strategy: p.strategy || '',
                                    cardCount: p.cardCount || 100,
                                    decklist: p.decklist,
                                    cards
                                };
                            });
                        }
                    }
                } catch (e) {
                    console.warn('Failed to load commander-precons.json:', e);
                }

                try {
                    const popRes = await fetch('./archidekt-popular-decks.json?v=12.16');
                    if (popRes.ok) {
                        const popData = await popRes.json();
                        if (Array.isArray(popData) && popData.length > 0) {
                            popularDecks = popData.map(d => ({
                                ...d,
                                type: 'community',
                                cards: (d.cards && d.cards.length > 0) ? d.cards : parseDecklistCards(d.decklist, d.commander)
                            }));
                        }
                    }
                } catch (e) {
                    console.warn('Failed to load archidekt-popular-decks.json:', e);
                }

                BUILD_DECKS_CATALOG = [...precons, ...EDHREC_META_DECKS, ...popularDecks];
                window.PRECON_DECKS_DATABASE = BUILD_DECKS_CATALOG;
                return BUILD_DECKS_CATALOG;
            })();

            return buildDecksLoadedPromise;
        }

        let liveArchidektDecks = [];
        let hasLiveSearchResults = false;
        let lastRealtimeSearchCommander = '';
        let isRealtimeSearching = false;
        window.hasLiveSearchResults = false;

        function findBuildDeck(deckId) {
            if (hasLiveSearchResults) {
                const live = liveArchidektDecks.find(d => d.id === deckId);
                if (live) return live;
            }
            return BUILD_DECKS_CATALOG.find(d => d.id === deckId);
        }
        window.PRECON_DECKS_DATABASE = BUILD_DECKS_CATALOG;

        function getOwnedCommandersList() {
            let ownedCardsList = (cachedParsedCsv && cachedParsedCsv.length > 0) ? cachedParsedCsv : (currentCollectionData || []);
            if (!ownedCardsList || ownedCardsList.length === 0) return [];

            const commanderMap = new Map();
            ownedCardsList.forEach(item => {
                const name = (item.name || item.card?.name || item.card?.oracleCard?.name || '').trim();
                const typeLine = (item.typeLine || item.type_line || item.card?.type_line || item.card?.oracleCard?.type_line || (item.card?.oracleCard?.types ? [...(item.card?.oracleCard?.superTypes || []), ...(item.card?.oracleCard?.types || [])].join(' ') : '') || item.category || '').toLowerCase();
                const isCommander = Boolean(item.isCommander) || (typeLine.includes('legendary') && (typeLine.includes('creature') || typeLine.includes('planeswalker') || typeLine.includes('can be your commander')));

                if (isCommander && name) {
                    const cleanKey = name.toLowerCase().trim();
                    const count = Number(item.owned ?? item.quantity ?? item.count ?? 1);
                    if (!commanderMap.has(cleanKey)) {
                        commanderMap.set(cleanKey, {
                            name,
                            count
                        });
                    } else {
                        commanderMap.get(cleanKey).count += count;
                    }
                }
            });

            return Array.from(commanderMap.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
        }

        function populateOwnedCommandersUI() {
            const datalist = document.getElementById('ownedCommandersDatalist');
            const chipsContainer = document.getElementById('ownedCommandersChips');
            if (!datalist || !chipsContainer) return;

            const ownedCmdrs = getOwnedCommandersList();
            if (ownedCmdrs.length === 0) {
                datalist.innerHTML = '';
                chipsContainer.innerHTML = '<span style="color: var(--text-muted); font-style: italic; font-size: 0.76rem;">Load your collection above to see your commanders</span>';
                return;
            }

            // Populate datalist
            datalist.innerHTML = ownedCmdrs.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)} (${c.count} owned)</option>`).join('');

            // Populate top 8 quick chips
            const topChips = ownedCmdrs.slice(0, 8);
            chipsContainer.innerHTML = topChips.map(c => `
                <button type="button" class="secondary-btn" style="padding: 2px 8px; font-size: 0.74rem; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px; background: rgba(56, 189, 248, 0.08); border-color: rgba(56, 189, 248, 0.25);"
                        data-select-cmdr="${escapeHtml(c.name)}"
                        title="Search Archidekt for community decks using ${escapeHtml(c.name)}">
                    <span>👑</span>
                    <strong>${escapeHtml(c.name.length > 22 ? c.name.slice(0, 20) + '...' : c.name)}</strong>
                    <span style="color: var(--text-muted); font-size: 0.68rem;">(${c.count})</span>
                </button>
            `).join('') + (ownedCmdrs.length > 8 ? `<span style="color: var(--text-muted); font-size: 0.74rem;">+${ownedCmdrs.length - 8} more in dropdown</span>` : '');
            delegateEventLocal(chipsContainer, 'click', '[data-select-cmdr]', (_, btn) => {
                selectAndSearchCommander(btn.dataset.selectCmdr);
            });
        }

        function selectAndSearchCommander(name) {
            const input = document.getElementById('realtimeCommanderInput');
            if (input) {
                input.value = name;
            }
            executeRealtimeCommanderSearch(false);
        }

        async function executeRealtimeCommanderSearch(isRedo = false) {
            const input = document.getElementById('realtimeCommanderInput');
            let commanderName = (input?.value || '').trim();

            if (!commanderName) {
                if (lastRealtimeSearchCommander) {
                    commanderName = lastRealtimeSearchCommander;
                    if (input) input.value = commanderName;
                } else {
                    const owned = getOwnedCommandersList();
                    if (owned.length > 0) {
                        commanderName = owned[0].name;
                        if (input) input.value = commanderName;
                    } else {
                        showToast('Please select or type a commander name to search on Archidekt.');
                        if (input) input.focus();
                        return;
                    }
                }
            }

            if (isRealtimeSearching) return;
            isRealtimeSearching = true;

            const searchBtn = document.getElementById('realtimeSearchBtn');
            const searchBtnText = document.getElementById('realtimeSearchBtnText');
            const redoBtn = document.getElementById('realtimeRedoBtn');
            const clearBtn = document.getElementById('realtimeClearBtn');

            if (searchBtnText) searchBtnText.textContent = isRedo ? 'Redoing Search...' : 'Searching...';
            if (searchBtn) searchBtn.disabled = true;

            const sortFilter = document.getElementById('realtimeSortFilter')?.value || 'match_desc';
            let orderBy = '-viewCount';
            if (sortFilter === 'views_desc') orderBy = '-viewCount';

            showToast(`Searching Archidekt in real-time for decks featuring "${commanderName}"... 🔍`);

            try {
                const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json' });
                const resp = await fetch('/searchCommanderDecks', {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({
                        commander: commanderName,
                        orderBy,
                        count: 10
                    })
                });

                if (!resp.ok) {
                    const errData = await resp.json().catch(() => ({}));
                    throw new Error(errData.error || `Server returned HTTP ${resp.status}`);
                }

                const data = await resp.json();
                const returnedDecks = data.decks || [];

                if (returnedDecks.length === 0) {
                    showToast(`No community decks found on Archidekt for "${commanderName}". Try searching with a broader name.`);
                } else {
                    liveArchidektDecks = returnedDecks;
                    hasLiveSearchResults = true;
                    window.hasLiveSearchResults = true;
                    lastRealtimeSearchCommander = commanderName;
                    if (redoBtn) redoBtn.style.display = 'inline-flex';
                    if (clearBtn) clearBtn.style.display = 'inline-flex';
                    showToast(`Found ${returnedDecks.length} Archidekt decks for "${commanderName}"! Evaluating against your collection... ⚡`);
                    renderBuildSection();
                }
            } catch (e) {
                console.error('Error executing realtime commander search:', e);
                showToast(`Real-time search error: ${e.message}`);
            } finally {
                isRealtimeSearching = false;
                if (searchBtnText) searchBtnText.textContent = 'Search Archidekt';
                if (searchBtn) searchBtn.disabled = false;
            }
        }

        async function quickScanTopOwnedCommanders() {
            const owned = getOwnedCommandersList();
            if (owned.length === 0) {
                showToast('Load a collection first to scan your top owned commanders!');
                return;
            }

            const topCmdrs = owned.slice(0, 3);
            const searchBtn = document.getElementById('realtimeSearchBtn');
            const searchBtnText = document.getElementById('realtimeSearchBtnText');
            const redoBtn = document.getElementById('realtimeRedoBtn');
            const clearBtn = document.getElementById('realtimeClearBtn');

            if (searchBtnText) searchBtnText.textContent = 'Scanning Top Owned...';
            if (searchBtn) searchBtn.disabled = true;

            showToast(`Scanning top 3 owned commanders (${topCmdrs.map(c => c.name).join(', ')}) on Archidekt... ⚡`);

            try {
                const allFetched = [];
                const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json' });
                for (const cmdr of topCmdrs) {
                    try {
                        const resp = await fetch('/searchCommanderDecks', {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify({
                                commander: cmdr.name,
                                orderBy: '-viewCount',
                                count: 4
                            })
                        });
                        if (resp.ok) {
                            const data = await resp.json();
                            if (data.decks && Array.isArray(data.decks)) {
                                allFetched.push(...data.decks);
                            }
                        }
                    } catch (err) {
                        console.warn(`Error scanning ${cmdr.name}:`, err);
                    }
                }

                if (allFetched.length > 0) {
                    // Deduplicate by deck ID
                    const seen = new Set();
                    liveArchidektDecks = allFetched.filter(d => {
                        if (seen.has(d.id)) return false;
                        seen.add(d.id);
                        return true;
                    });
                    hasLiveSearchResults = true;
                    window.hasLiveSearchResults = true;
                    lastRealtimeSearchCommander = topCmdrs.map(c => c.name).join(', ');
                    if (redoBtn) redoBtn.style.display = 'inline-flex';
                    if (clearBtn) clearBtn.style.display = 'inline-flex';
                    showToast(`Loaded ${liveArchidektDecks.length} community decks for your top owned commanders!`);
                    renderBuildSection();
                } else {
                    showToast('No decks could be loaded for your top owned commanders.');
                }
            } finally {
                if (searchBtnText) searchBtnText.textContent = 'Search Archidekt';
                if (searchBtn) searchBtn.disabled = false;
            }
        }

        function clearRealtimeSearchResults() {
            liveArchidektDecks = [];
            hasLiveSearchResults = false;
            window.hasLiveSearchResults = false;
            lastRealtimeSearchCommander = '';
            const input = document.getElementById('realtimeCommanderInput');
            if (input) input.value = '';
            const redoBtn = document.getElementById('realtimeRedoBtn');
            const clearBtn = document.getElementById('realtimeClearBtn');
            if (redoBtn) redoBtn.style.display = 'none';
            if (clearBtn) clearBtn.style.display = 'none';
            showToast('Reset back to catalog of Commander precons & meta decks.');
            renderBuildSection();
        }

        function switchBuildSubTab(subTab) {
            currentBuildSubTab = subTab;
            const btnNew = document.getElementById('buildSubNavNew');
            const btnUpgrades = document.getElementById('buildSubNavUpgrades');
            const btnCmdrs = document.getElementById('buildSubNavCommanders');

            const viewNew = document.getElementById('buildNewDecksView');
            const viewUpgrades = document.getElementById('buildUpgradesView');
            const viewCmdrs = document.getElementById('buildCommandersView');

            if (btnNew) btnNew.className = subTab === 'new' ? 'secondary-btn active' : 'secondary-btn';
            if (btnUpgrades) btnUpgrades.className = subTab === 'upgrades' ? 'secondary-btn active' : 'secondary-btn';
            if (btnCmdrs) btnCmdrs.className = subTab === 'commanders' ? 'secondary-btn active' : 'secondary-btn';

            if (viewNew) viewNew.style.display = subTab === 'new' ? 'block' : 'none';
            if (viewUpgrades) viewUpgrades.style.display = subTab === 'upgrades' ? 'block' : 'none';
            if (viewCmdrs) viewCmdrs.style.display = subTab === 'commanders' ? 'block' : 'none';

            if (subTab === 'new') renderBuildSection();
            else if (subTab === 'upgrades') renderBuildUpgrades();
            else if (subTab === 'commanders') renderBuildCommanders();
        }

        function setBuildThreshold(threshold) {
            currentBuildThreshold = parseInt(threshold) || 0;
            const b50 = document.getElementById('buildThreshold50');
            const b25 = document.getElementById('buildThreshold25');
            const b75 = document.getElementById('buildThreshold75');
            const b0 = document.getElementById('buildThreshold0');

            if (b50) b50.className = currentBuildThreshold === 50 ? 'secondary-btn active' : 'secondary-btn';
            if (b25) b25.className = currentBuildThreshold === 25 ? 'secondary-btn active' : 'secondary-btn';
            if (b75) b75.className = currentBuildThreshold === 75 ? 'secondary-btn active' : 'secondary-btn';
            if (b0) b0.className = currentBuildThreshold === 0 ? 'secondary-btn active' : 'secondary-btn';

            renderBuildSection();
        }

        function setBuildFilter(filter) {
            currentBuildFilter = filter;
            const hidePreconsCheckbox = document.getElementById('buildHidePreconsCheckbox');

            if (filter === 'precon' && hidePreconsCheckbox) {
                hidePreconsCheckbox.checked = false;
            } else if ((filter === 'edhrec' || filter === 'community') && hidePreconsCheckbox) {
                hidePreconsCheckbox.checked = true;
            }

            const btnAll = document.getElementById('buildFilterAll');
            const btnPrecons = document.getElementById('buildFilterPrecons');
            const btnEdhrec = document.getElementById('buildFilterEdhrec');
            const btnCommunity = document.getElementById('buildFilterCommunity');
            const btnOwnedCmdrs = document.getElementById('buildFilterOwnedCmdrs');

            if (btnAll) btnAll.className = filter === 'all' ? 'secondary-btn active' : 'secondary-btn';
            if (btnPrecons) btnPrecons.className = filter === 'precon' ? 'secondary-btn active' : 'secondary-btn';
            if (btnEdhrec) btnEdhrec.className = filter === 'edhrec' ? 'secondary-btn active' : 'secondary-btn';
            if (btnCommunity) btnCommunity.className = filter === 'community' ? 'secondary-btn active' : 'secondary-btn';
            if (btnOwnedCmdrs) btnOwnedCmdrs.className = filter === 'owned_cmdrs' ? 'secondary-btn active' : 'secondary-btn';

            renderBuildSection();
        }

        function toggleMissingDrawer(deckId) {
            if (expandedMissingDrawers.has(deckId)) {
                expandedMissingDrawers.delete(deckId);
            } else {
                expandedMissingDrawers.add(deckId);
            }
            renderBuildSection();
        }

        let cachedModalDecklistRaw = '';

        function openBuildDecklistModal(deckId) {
            const deck = findBuildDeck(deckId);
            if (!deck) return;

            const modal = document.getElementById('buildDecklistModal');
            if (!modal) return;

            const titleEl = document.getElementById('buildDecklistModalTitle');
            const subEl = document.getElementById('buildDecklistModalSubtitle');
            const statsEl = document.getElementById('buildDecklistStats');
            const sourceLink = document.getElementById('buildDecklistSourceLink');
            const bodyEl = document.getElementById('buildDecklistModalBody');

            if (titleEl) titleEl.textContent = deck.name;
            if (subEl) {
                const bInfo = deck.type !== 'precon' ? getBracketInfo(deck.bracket || getDeckPowerBracket(deck)) : null;
                subEl.innerHTML = `
                    Commander: <strong>${escapeHtml(deck.commander)}</strong> • 
                    ${deck.type === 'precon' 
                        ? `Precon (${escapeHtml(deck.set)})` 
                        : `EDHREC Meta Archetype ${bInfo ? `• <span class="badge" style="background: ${bInfo.bg}; color: ${bInfo.color}; border: 1px solid ${bInfo.border}; font-size: 0.74rem; font-weight: 800; padding: 2px 7px;" title="${escapeHtml(bInfo.desc)}">⚖️ Bracket ${bInfo.num} (${escapeHtml(bInfo.label)})</span>` : ''}`
                    }
                `;
            }
            if (sourceLink) {
                const safeSrcUrl = safeHttpUrlLocal(deck.sourceUrl, '');
                if (safeSrcUrl) {
                    sourceLink.href = safeSrcUrl;
                    sourceLink.rel = 'noopener noreferrer';
                    sourceLink.style.display = 'inline-flex';
                } else {
                    sourceLink.style.display = 'none';
                }
            }

            // Build collection lookup for marking owned/missing
            let ownedCardsList = (cachedParsedCsv && cachedParsedCsv.length > 0) ? cachedParsedCsv : (currentCollectionData || []);
            const ownedCardNames = new Set();
            ownedCardsList.forEach(it => {
                const rawName = it.name || it.card?.name || it.card?.oracleCard?.name || '';
                if (!rawName) return;
                const n = normalizeCardName(rawName);
                if (n) ownedCardNames.add(n);
                ownedCardNames.add(rawName.toLowerCase().trim());
            });

            // Categorize cards
            const categories = {
                'Commander': [],
                'Creatures': [],
                'Instants & Sorceries': [],
                'Artifacts & Enchantments': [],
                'Planeswalkers': [],
                'Non-Basic Lands': [],
                'Basic Lands': []
            };

            const fullDeckCards = deck.cards || parseDecklistCards(deck.decklist, deck.commander);
            cachedModalDecklistRaw = fullDeckCards.map(c => `${c.quantity || 1} ${c.name}`).join('\n');

            let nonBasicCount = 0;
            let nonBasicOwned = 0;

            fullDeckCards.forEach(c => {
                const cName = c.name;
                const cNorm = normalizeCardName(cName);
                const isBasic = c.isBasic || BASIC_LAND_NAMES.has(cNorm) || BASIC_LAND_NAMES.has(cName.toLowerCase());
                const isOwned = ownedCardNames.has(cNorm) || ownedCardNames.has(cName.toLowerCase().trim());
                const isCmdr = c.isCommander || (deck.commander && cNorm === normalizeCardName(deck.commander));

                if (!isBasic) {
                    nonBasicCount += (c.quantity || 1);
                    if (isOwned) nonBasicOwned += (c.quantity || 1);
                }

                const cardObj = {
                    ...c,
                    isBasic,
                    isOwned,
                    isCommander: isCmdr
                };

                const typeLower = (c.type || '').toLowerCase();
                if (isCmdr) {
                    categories['Commander'].push(cardObj);
                } else if (isBasic) {
                    categories['Basic Lands'].push(cardObj);
                } else if (typeLower.includes('land') || /land/i.test(cName)) {
                    categories['Non-Basic Lands'].push(cardObj);
                } else if (typeLower.includes('creature')) {
                    categories['Creatures'].push(cardObj);
                } else if (typeLower.includes('instant') || typeLower.includes('sorcery')) {
                    categories['Instants & Sorceries'].push(cardObj);
                } else if (typeLower.includes('planeswalker')) {
                    categories['Planeswalkers'].push(cardObj);
                } else if (typeLower.includes('artifact') || typeLower.includes('enchantment')) {
                    categories['Artifacts & Enchantments'].push(cardObj);
                } else {
                    categories['Creatures'].push(cardObj);
                }
            });

            const pctNonBasic = nonBasicCount > 0 ? Math.round((nonBasicOwned / nonBasicCount) * 100) : 100;
            if (statsEl) {
                statsEl.innerHTML = `
                    <span>📊 <strong>${pctNonBasic}% Owned</strong> (${nonBasicOwned}/${nonBasicCount} non-basic cards)</span>
                    <span style="color: var(--text-muted); margin-left: 0.5rem;">• Total deck: ${fullDeckCards.reduce((a, c) => a + (c.quantity || 1), 0)} cards</span>
                `;
            }

            // Build HTML
            let html = '';
            for (const [catName, cardsInCat] of Object.entries(categories)) {
                if (cardsInCat.length === 0) continue;
                const countInCat = cardsInCat.reduce((a, c) => a + (c.quantity || 1), 0);
                html += `
                    <div style="margin-bottom: 1.25rem;">
                        <div style="font-size: 0.82rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); margin-bottom: 0.5rem; display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 0.25rem;">
                            <span>${catName}</span>
                            <span>(${countInCat})</span>
                        </div>
                        <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 0.35rem;">
                            ${cardsInCat.map(c => {
                                const safeCNameAttr = escapeHtml(c.name || '');
                                return `
                                    <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.3rem 0.55rem; background: rgba(255,255,255,0.02); border-radius: 6px; font-size: 0.82rem;">
                                        <span class="hover-card-link" data-hover-card="${safeCNameAttr}" style="color: var(--text-color); cursor: pointer; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; max-width: 180px;">
                                            ${c.quantity && c.quantity > 1 ? `<strong>${Number(c.quantity)}x</strong> ` : ''}${safeCNameAttr}
                                        </span>
                                        <div style="display: flex; align-items: center; gap: 0.35rem;">
                                            ${c.isBasic ? `
                                                <span class="badge" style="background: rgba(148, 163, 184, 0.15); color: #94a3b8; font-size: 0.68rem;">Basic</span>
                                            ` : (c.isOwned ? `
                                                <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399; font-size: 0.68rem; font-weight: 700;">✓ Owned</span>
                                            ` : `
                                                <span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #f87171; font-size: 0.68rem; font-weight: 700;">✗ Missing</span>
                                            `)}
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                `;
            }

            if (bodyEl) {
                bodyEl.innerHTML = html;
                bodyEl.scrollTop = 0;
                delegateEventLocal(bodyEl, 'mouseenter', '[data-hover-card]', (e, el) => {
                    bindHoverName(el, el.dataset.hoverCard);
                });
            }
            modal.style.display = 'flex';
            document.body.style.overflow = 'hidden';
        }

        function closeBuildDecklistModal() {
            const modal = document.getElementById('buildDecklistModal');
            if (modal) modal.style.display = 'none';
            document.body.style.overflow = '';
        }

        let showOwnedPrecons = false;
        function toggleShowOwnedPrecons() {
            showOwnedPrecons = !showOwnedPrecons;
            renderBuildSection();
        }
        window.toggleShowOwnedPrecons = toggleShowOwnedPrecons;

        function copyBuildDecklistText() {
            if (!cachedModalDecklistRaw) return;
            navigator.clipboard.writeText(cachedModalDecklistRaw).then(() => {
                const btn = document.getElementById('buildDecklistCopyBtn');
                if (btn) {
                    const orig = btn.textContent;
                    btn.textContent = '✓ Copied!';
                    setTimeout(() => { btn.textContent = orig; }, 2000);
                }
            }).catch(() => {
                alert('Could not copy to clipboard.');
            });
        }
        window.openBuildDecklistModal = openBuildDecklistModal;
        window.closeBuildDecklistModal = closeBuildDecklistModal;
        window.copyBuildDecklistText = copyBuildDecklistText;

        function addMissingCardsToWants(deckId) {
            const deck = findBuildDeck(deckId);
            if (!deck) return;

            let ownedCardsList = (cachedParsedCsv && cachedParsedCsv.length > 0) ? cachedParsedCsv : (currentCollectionData || []);
            const ownedCardNames = new Set();
            ownedCardsList.forEach(it => {
                const rawName = it.name || it.card?.name || it.card?.oracleCard?.name || '';
                const n = normalizeCardName(rawName);
                if (n) ownedCardNames.add(n);
                ownedCardNames.add(rawName.toLowerCase().trim());
            });

            let addedCount = 0;
            const cardList = deck.cards || deck.keyCards || [];
            cardList.forEach(c => {
                const cName = typeof c === 'string' ? c : (c.name || c.n);
                const cNorm = normalizeCardName(cName);
                const isBasic = c.isBasic || BASIC_LAND_NAMES.has(cNorm) || BASIC_LAND_NAMES.has(cName.toLowerCase());
                if (isBasic) return; // Do not add basic lands to trade binder wants

                if (!ownedCardNames.has(cNorm) && !ownedCardNames.has(cName.toLowerCase().trim())) {
                    const cPrice = typeof c === 'object' && (c.price || c.p) ? (c.price || c.p) : 0.75;
                    addToTradeBinder({
                        name: cName,
                        setCode: deck.set || '',
                        priceUsd: cPrice,
                        type: 'want'
                    });
                    addedCount++;
                }
            });

            saveTradeBinderToStorage();
            updateTradeBadge();
            showToast(`Added ${addedCount} missing cards from "${deck.name}" to your Trade Binder wishlist! 📋`);
        }
        window.addMissingCardsToWants = addMissingCardsToWants;
        window.addMissingCardsToWishlist = addMissingCardsToWants;

        async function renderBuildSection(forceRefresh = false) {
            const grid = document.getElementById('buildDeckGrid');
            if (!grid) return;

            populateOwnedCommandersUI();

            // Ensure catalog of 180+ decks is loaded
            await loadBuildDecksCatalog();

            let collectionId = document.getElementById('collectionId')?.value.trim() || localStorage.getItem('archidekt_collectionId') || '';
            const collMatch = collectionId.match(/(?:archidekt\.com\/collections?\/)(\d+)/i);
            if (collMatch) collectionId = collMatch[1];
            else {
                const rawNum = collectionId.match(/\d+/);
                if (rawNum && /^\d+$/.test(collectionId)) collectionId = rawNum[0];
            }

            let ownedCardsList = (cachedParsedCsv && cachedParsedCsv.length > 0) ? cachedParsedCsv : (currentCollectionData || []);
            if (ownedCardsList.length === 0 && collectionId && !forceRefresh) {
                let stored = AppStorage.loadArchidektCollection(collectionId);
                if (!stored || stored.length === 0) {
                    stored = await AppStorage.loadArchidektCollectionAsync(collectionId);
                }
                if (stored && stored.length > 0) {
                    currentCollectionData = stored;
                    ownedCardsList = stored;
                    updateCollectionStatusBadge();
                }
            }

            if (ownedCardsList.length === 0 && collectionId) {
                grid.innerHTML = `
                    <div style="grid-column: 1 / -1; padding: 1.5rem 0;">
                        <div class="collection-progress-card">
                            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 1.25rem; flex-wrap: wrap; gap: 0.5rem;">
                                <div style="display: inline-flex; align-items: center; gap: 0.5rem; background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 999px; padding: 0.3rem 0.85rem; font-size: 0.78rem; font-weight: 700; color: #38bdf8; text-transform: uppercase;">
                                    <span class="pulse-dot"></span> Archidekt Sync
                                </div>
                                <div id="buildLoadingEta" style="font-size: 0.85rem; font-weight: 600; color: var(--text-muted); font-family: monospace;">
                                    Est. remaining: ~15s (Elapsed: 0s)
                                </div>
                            </div>
                            <h3 id="buildLoadingTitle" style="margin: 0 0 0.4rem 0; font-size: 1.35rem; font-weight: 800; color: var(--text-color); text-align: left;">
                                Analyzing Collection #${collectionId}...
                            </h3>
                            <p id="buildLoadingStatus" style="margin: 0 0 1.25rem 0; font-size: 0.92rem; color: var(--text-muted); line-height: 1.4; text-align: left;">
                                Evaluating collection against 180+ Commander precons & top meta archetypes...
                            </p>
                            <div class="collection-progress-wrap">
                                <div class="collection-progress-track">
                                    <div id="buildLoadingBarFill" class="collection-progress-fill" style="width: 5%;">
                                        <div class="collection-progress-shimmer"></div>
                                    </div>
                                </div>
                                <div class="collection-progress-labels">
                                    <span id="buildLoadingCount" style="font-weight: 700; color: #38bdf8;">Retrieving collection...</span>
                                    <span id="buildLoadingPct" style="font-weight: 800; font-size: 1.1rem; color: var(--text-color); font-family: monospace;">5%</span>
                                    <span id="buildLoadingPage" style="color: var(--text-muted); font-family: monospace;">Page 1</span>
                                </div>
                            </div>
                        </div>
                    </div>
                `;

                const startTime = Date.now();
                let estTotalSec = 16;
                const ticker = setInterval(() => {
                    const elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                    const remaining = Math.max(1, Math.round(estTotalSec - elapsed));
                    const etaEl = document.getElementById('buildLoadingEta');
                    if (etaEl) etaEl.textContent = `Est. remaining: ~${remaining}s (Elapsed: ${elapsed}s)`;
                }, 500);

                try {
                    let response = null;
                    const authHeaders = await getProtectedAuthHeaders({
                        'Content-Type': 'application/json',
                        'Accept': 'text/event-stream'
                    });
                    try {
                        response = await fetch('/getCollectionInsights?stream=true', {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify({ collectionId })
                        });
                    } catch (netErr) {
                        console.warn("[BUILD] Primary route network error, falling back to direct Cloud Functions:", netErr);
                    }

                    if (!response || !response.ok) {
                        try {
                            response = await fetch(`${getFnUrlLocal('getCollectionInsights', 'https://us-central1-commander-challenge.cloudfunctions.net/getCollectionInsights')}?stream=true`, {
                                method: 'POST',
                                headers: authHeaders,
                                body: JSON.stringify({ collectionId })
                            });
                        } catch (directErr) {
                            console.warn("[BUILD] Direct Cloud Functions fetch error:", directErr);
                        }
                    }

                    if (!response || !response.ok) {
                        let errMsg = response ? `Server returned status ${response.status}` : 'Network error';
                        if (response) {
                            try {
                                const errJson = await response.json();
                                if (errJson && errJson.error) errMsg = errJson.error;
                            } catch (_) {
                                if (response.status === 504 || response.status === 502) {
                                    errMsg = "The collection sync timed out on the gateway. Please click 'Retry Analysis' to resume.";
                                }
                            }
                        }
                        throw new Error(errMsg);
                    }

                    let data = null;
                    const contentType = response.headers.get('content-type') || '';

                    if (contentType.includes('text/event-stream') && response.body) {
                        const reader = response.body.getReader();
                        const decoder = new TextDecoder();
                        let buffer = '';

                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) break;
                            buffer += decoder.decode(value, { stream: true });
                            const blocks = buffer.split('\n\n');
                            buffer = blocks.pop();

                            for (const block of blocks) {
                                if (!block.trim()) continue;
                                const lines = block.split('\n');
                                let eventName = 'message';
                                let dataStr = '';
                                for (const line of lines) {
                                    if (line.startsWith('event:')) eventName = line.substring(6).trim();
                                    else if (line.startsWith('data:')) dataStr = line.substring(5).trim();
                                }
                                if (!dataStr) continue;
                                let parsed = null;
                                try { parsed = JSON.parse(dataStr); } catch (e) { continue; }

                                if (eventName === 'progress') {
                                    const fillEl = document.getElementById('buildLoadingBarFill');
                                    const pctEl = document.getElementById('buildLoadingPct');
                                    const countEl = document.getElementById('buildLoadingCount');
                                    const pageEl = document.getElementById('buildLoadingPage');
                                    const statusEl = document.getElementById('buildLoadingStatus');
                                    const etaEl = document.getElementById('buildLoadingEta');

                                    const pct = Math.min(100, Math.max(5, parsed.pct || 5));
                                    if (fillEl) fillEl.style.width = `${pct}%`;
                                    if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
                                    if (countEl) countEl.textContent = parsed.count ? `${(parsed.fetched || 0).toLocaleString()} / ${(parsed.count || 0).toLocaleString()} Records` : 'Retrieving...';
                                    if (pageEl && parsed.totalPages) pageEl.textContent = `Page ${parsed.page || 1} / ${parsed.totalPages}`;
                                    if (statusEl && parsed.message) statusEl.textContent = parsed.message;
                                    if (parsed.estRemainingMs) {
                                        estTotalSec = Math.max(2, Math.round((Date.now() - startTime) / 1000) + Math.round(parsed.estRemainingMs / 1000));
                                    }
                                } else if (eventName === 'result') {
                                    data = parsed;
                                } else if (eventName === 'error') {
                                    throw new Error(parsed.error || 'Server error loading collection stream');
                                }
                            }
                        }
                    } else if (contentType.includes('application/json')) {
                        data = await response.json();
                    } else {
                        const rawText = await response.text();
                        try {
                            data = JSON.parse(rawText);
                        } catch (e) {
                            throw new Error("Unable to parse server response. Please retry.");
                        }
                    }

                    clearInterval(ticker);

                    const collCards = (data?.collection && Array.isArray(data.collection) && data.collection.length > 0)
                        ? data.collection
                        : ((data?.cachedCollectionData && Array.isArray(data.cachedCollectionData) && data.cachedCollectionData.length > 0)
                            ? data.cachedCollectionData
                            : []);

                    if (collCards.length > 0) {
                        currentCollectionData = collCards;
                        AppStorage.saveArchidektCollection(collectionId, collCards);
                        updateCollectionStatusBadge();
                        renderBuildSection(false);
                        return;
                    } else {
                        grid.innerHTML = `
                            <div style="grid-column: 1 / -1; padding: 3rem 1.5rem; text-align: center; color: var(--status-missing); background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: 12px;">
                                <div style="font-size: 2rem; margin-bottom: 0.5rem;">⚠️</div>
                                <h3 style="margin: 0 0 0.5rem 0; color: #f87171;">No cards found in Collection #${escapeHtml(collectionId)}</h3>
                                <p style="margin: 0 0 1rem 0; font-size: 0.9rem; color: var(--text-muted);">Please make sure the collection ID is correct and public on Archidekt, or upload a collection CSV file.</p>
                                <button type="button" class="main-btn" onclick="renderBuildSection(true)">Retry Analysis</button>
                            </div>
                        `;
                        return;
                    }
                } catch (err) {
                    clearInterval(ticker);
                    grid.innerHTML = `
                        <div style="grid-column: 1 / -1; padding: 3rem 1.5rem; text-align: center; color: var(--status-missing); background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: 12px;">
                            <div style="font-size: 2rem; margin-bottom: 0.5rem;">⚠️</div>
                            <h3 style="margin: 0 0 0.5rem 0; color: #f87171;">Could not load collection #${escapeHtml(collectionId)}</h3>
                            <p style="margin: 0 0 1rem 0; font-size: 0.9rem; color: var(--text-muted);">${escapeHtml(err.message)}</p>
                            <button type="button" class="main-btn" onclick="renderBuildSection(true)">Retry Analysis</button>
                        </div>
                    `;
                    return;
                }
            }

            if (ownedCardsList.length === 0) {
                grid.innerHTML = `
                    <div style="grid-column: 1 / -1; padding: 3.5rem 1.5rem; text-align: center; background: rgba(255, 255, 255, 0.02); border: 1px dashed var(--border-color); border-radius: 12px;">
                        <div style="font-size: 2.5rem; margin-bottom: 0.5rem;">⚡</div>
                        <h3 style="margin: 0 0 0.5rem 0; font-size: 1.3rem;">Enter a Collection to See What You Can Build</h3>
                        <p style="color: var(--text-muted); font-size: 0.92rem; max-width: 520px; margin: 0 auto 1.5rem auto;">
                            Enter your <strong>Archidekt Collection ID</strong> or upload a <strong>collection CSV</strong> in Step 1 above. We'll automatically cross-reference your collection against 180+ Commander precons & EDHREC meta archetypes!
                        </p>
                        <button type="button" class="main-btn" onclick="document.getElementById('collectionId').focus()">Enter Collection ID</button>
                    </div>
                `;
                return;
            }

            grid.innerHTML = '';

            const searchInput = document.getElementById('buildSearchInput');
            const query = searchInput ? searchInput.value.toLowerCase().trim() : '';
            const sortMode = document.getElementById('buildSortSelect')?.value || 'pct_desc';
            const unusedOnly = (document.getElementById('buildUnusedOnlyCheckbox')?.checked) || 
                               (document.getElementById('buildExcludeComparatorDecksCheckbox')?.checked) || false;
            const hidePrecons = document.getElementById('buildHidePreconsCheckbox')?.checked ?? false;
            const excludeCompared = unusedOnly;

            // If user wants to exclude decks, ensure comparator decks are restored from AppStorage cache if memory variable is empty
            if (unusedOnly && (!currentDecksData || currentDecksData.length === 0)) {
                try {
                    const cachedComp = await AppStorage.loadComparison();
                    if (cachedComp?.data?.decks && Array.isArray(cachedComp.data.decks) && cachedComp.data.decks.length > 0) {
                        currentDecksData = cachedComp.data.decks;
                    }
                } catch (e) {
                    console.warn("Could not load cached comparison decks:", e);
                }
            }

            let allCompDecks = [...(currentDecksData || []), ...(customPastedDecks || [])];

            // If user has deck IDs in activeDeckIds but currentDecksData has not been compared yet, fetch decks on demand
            if (unusedOnly && allCompDecks.length === 0 && typeof activeDeckIds !== 'undefined' && activeDeckIds.size > 0) {
                try {
                    const deckIds = Array.from(activeDeckIds).filter(id => id && !String(id).startsWith('custom:')).join(',');
                    if (deckIds || (customPastedDecks && customPastedDecks.length > 0)) {
                        const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json' });
                        const resp = await fetch('/compareDecks', {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify({
                                deckIds,
                                customDecks: customPastedDecks,
                                collectionData: (ownedCardsList && ownedCardsList.length > 0) ? ownedCardsList.slice(0, 5) : [],
                                includeSideboards: true,
                                includeBasicLands: false
                            })
                        });
                        if (resp.ok) {
                            const compData = await resp.json();
                            if (compData.decks && compData.decks.length > 0) {
                                currentDecksData = compData.decks;
                                allCompDecks = [...currentDecksData, ...(customPastedDecks || [])];
                            }
                        }
                    }
                } catch (e) {
                    console.warn("Could not auto-fetch deck cards for exclusion:", e);
                }
            }

            // Track card usage across all active compared / Archidekt decks
            const comparatorCardUsage = new Map();
            if (unusedOnly && allCompDecks.length > 0) {
                allCompDecks.forEach(deck => {
                    (deck.cards || []).forEach(card => {
                        const rawName = card.name || card.card?.name || card.card?.oracleCard?.name || '';
                        if (!rawName) return;
                        const n = normalizeCardName(rawName);
                        const qty = Number(card.quantity || card.count || card.qty || 1);
                        if (n) {
                            comparatorCardUsage.set(n, (comparatorCardUsage.get(n) || 0) + qty);
                        }
                        const low = rawName.toLowerCase().trim();
                        if (low && low !== n) {
                            comparatorCardUsage.set(low, (comparatorCardUsage.get(low) || 0) + qty);
                        }
                        if (rawName.includes('//')) {
                            rawName.split('//').forEach(part => {
                                const pNorm = normalizeCardName(part);
                                if (pNorm) {
                                    comparatorCardUsage.set(pNorm, (comparatorCardUsage.get(pNorm) || 0) + qty);
                                }
                            });
                        }
                    });
                });
            }

            // Build collection lookup set with normalized names, basic land filtering, and available copy checks
            const ownedCardNames = new Set();
            let totalEvaluatedCards = 0;
            let totalAvailableCopies = 0;
            let totalCardsExcludedByDecks = 0;

            ownedCardsList.forEach(it => {
                const rawName = it.name || it.card?.name || it.card?.oracleCard?.name || '';
                if (!rawName) return;

                const norm = normalizeCardName(rawName);
                // Completely remove basic lands from the lookup
                if (BASIC_LAND_NAMES.has(norm)) return;

                let owned = Number(it.owned ?? it.quantity ?? it.count ?? 1);
                if (unusedOnly) {
                    const rawLow = rawName.toLowerCase().trim();
                    const usedInComp = Math.max(
                        comparatorCardUsage.get(norm) || 0,
                        comparatorCardUsage.get(rawLow) || 0
                    );
                    const inDecksMeta = Number(it.inDecks ?? it.in_decks ?? 0);
                    const totalDeducted = Math.max(usedInComp, inDecksMeta);
                    if (totalDeducted > 0) {
                        totalCardsExcludedByDecks += Math.min(owned, totalDeducted);
                        owned = Math.max(0, owned - totalDeducted);
                    }
                }

                if (owned <= 0) return;

                totalEvaluatedCards++;
                totalAvailableCopies += owned;

                if (norm) ownedCardNames.add(norm);
                ownedCardNames.add(rawName.toLowerCase().trim());

                if (rawName.includes('//')) {
                    rawName.split('//').forEach(part => {
                        const pNorm = normalizeCardName(part);
                        if (pNorm) ownedCardNames.add(pNorm);
                    });
                }
            });

            // Evaluation banner
            const banner = document.createElement('div');
            banner.style.gridColumn = '1 / -1';
            banner.style.display = 'flex';
            banner.style.justifyContent = 'space-between';
            banner.style.alignItems = 'center';
            banner.style.background = 'rgba(16, 185, 129, 0.1)';
            banner.style.border = '1px solid rgba(16, 185, 129, 0.25)';
            banner.style.padding = '0.75rem 1.25rem';
            banner.style.borderRadius = '10px';
            banner.style.fontSize = '0.88rem';
            banner.style.flexWrap = 'wrap';
            banner.style.gap = '0.5rem';

            // Compute statistics for each deck
            const decksToCompute = (hasLiveSearchResults && liveArchidektDecks.length > 0) ? liveArchidektDecks : BUILD_DECKS_CATALOG;
            const computedDecks = decksToCompute.map(deck => {
                const cardList = deck.cards || deck.keyCards || [];
                // Completely exclude basic lands from the lookup
                const nonBasicCards = cardList.filter(item => {
                    const cName = typeof item === 'string' ? item : (item.name || item.n || '');
                    const cNorm = normalizeCardName(cName);
                    const isBasic = item.isBasic || BASIC_LAND_NAMES.has(cNorm) || BASIC_LAND_NAMES.has(cName.toLowerCase());
                    return !isBasic;
                });

                const totalNonBasic = nonBasicCards.reduce((acc, item) => acc + (item.quantity || 1), 0);
                let ownedCount = 0;
                const missingCards = [];
                let estMissingCostUsd = 0;

                nonBasicCards.forEach(item => {
                    const cName = typeof item === 'string' ? item : (item.name || item.n);
                    const qty = item.quantity || 1;
                    const cPrice = typeof item === 'object' && (item.price || item.p) ? (item.price || item.p) : 0.75;
                    const cType = typeof item === 'object' && (item.type || item.t) ? (item.type || item.t) : 'Card';

                    const cNorm = normalizeCardName(cName);
                    const isOwned = ownedCardNames.has(cNorm) || ownedCardNames.has(cName.toLowerCase().trim());

                    if (isOwned) {
                        ownedCount += qty;
                    } else {
                        missingCards.push({ name: cName, price: cPrice, quantity: qty, type: cType });
                        estMissingCostUsd += (cPrice * qty);
                    }
                });

                const pct = totalNonBasic > 0 ? Math.round((ownedCount / totalNonBasic) * 100) : 100;
                const cmdrNorm = normalizeCardName(deck.commander);
                const ownsCommander = ownedCardNames.has(cmdrNorm) || ownedCardNames.has(deck.commander.toLowerCase().trim());

                // Currency conversion for display
                const costMultiplier = currentMarket === 'cardmarket' ? 0.92 : 1.0;
                const estMissingCostLocal = estMissingCostUsd * costMultiplier;
                const deckBracket = getDeckPowerBracket(deck);

                return {
                    ...deck,
                    totalCards: totalNonBasic,
                    totalNonBasic,
                    ownedCount,
                    missingCards,
                    pctOwned: pct,
                    ownsCommander,
                    bracket: deckBracket,
                    estMissingCostUsd,
                    estMissingCostLocal
                };
            });

            // Identify complete precons (100% owned)
            const ownedCompletePrecons = computedDecks.filter(d => d.type === 'precon' && d.pctOwned >= 100);
            const ownedPreconCount = ownedCompletePrecons.length;

            const filterNotes = [];
            if (hidePrecons) filterNotes.push('Precons hidden');
            if (unusedOnly) {
                if (comparatorCardUsage.size > 0 || totalCardsExcludedByDecks > 0) {
                    const deckCountStr = allCompDecks.length > 0 ? `in ${allCompDecks.length} searched/compared deck${allCompDecks.length > 1 ? 's' : ''}` : 'in searched decks';
                    filterNotes.push(`⚡ Excluded ${totalCardsExcludedByDecks} card${totalCardsExcludedByDecks !== 1 ? 's' : ''} ${deckCountStr}`);
                } else {
                    filterNotes.push('⚡ Exclude searched decks (no active decks loaded in comparator)');
                }
            }
            filterNotes.push('Basic lands excluded');
            if (ownedPreconCount > 0 && !showOwnedPrecons && !hidePrecons && !hasLiveSearchResults) {
                filterNotes.push(`📦 ${ownedPreconCount} complete precon${ownedPreconCount > 1 ? 's' : ''} (100% owned) hidden`);
            }

            if (hasLiveSearchResults) {
                const liveBanner = document.createElement('div');
                liveBanner.style.gridColumn = '1 / -1';
                liveBanner.style.display = 'flex';
                liveBanner.style.justifyContent = 'space-between';
                liveBanner.style.alignItems = 'center';
                liveBanner.style.background = 'linear-gradient(135deg, rgba(56, 189, 248, 0.14) 0%, rgba(99, 102, 241, 0.14) 100%)';
                liveBanner.style.border = '1px solid rgba(56, 189, 248, 0.38)';
                liveBanner.style.padding = '0.85rem 1.25rem';
                liveBanner.style.borderRadius = '10px';
                liveBanner.style.flexWrap = 'wrap';
                liveBanner.style.gap = '0.75rem';
                liveBanner.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 0.65rem;">
                        <span style="font-size: 1.4rem;">🌐</span>
                        <div>
                            <div style="font-weight: 800; font-size: 0.98rem; color: var(--text-color);">
                                Live Archidekt Community Search: <em>"${escapeHtml(lastRealtimeSearchCommander)}"</em>
                            </div>
                            <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 2px;">
                                Evaluating <strong>${liveArchidektDecks.length} live community decks</strong> against your collection cards <span style="color: var(--text-muted); font-size: 0.78rem;">(${filterNotes.join(' • ')})</span>
                            </div>
                        </div>
                    </div>
                    <div style="display: flex; gap: 0.5rem; align-items: center;">
                        <button type="button" class="main-btn" onclick="executeRealtimeCommanderSearch(true)" style="padding: 0.4rem 0.9rem; font-size: 0.8rem; display: inline-flex; align-items: center; gap: 0.35rem;">
                            <span>🔄</span> Redo Search
                        </button>
                        <button type="button" class="secondary-btn" onclick="clearRealtimeSearchResults()" style="padding: 0.4rem 0.8rem; font-size: 0.8rem;">
                            ✕ Back to Precons/Meta
                        </button>
                    </div>
                `;
                grid.appendChild(liveBanner);
            } else {
                banner.innerHTML = `
                    <span>⚡ Evaluated against <strong>${ownedCardNames.size.toLocaleString()} unique cards</strong> in your collection <span style="color: var(--text-muted); font-size: 0.8rem;">(${filterNotes.join(' • ')})</span></span>
                    <span style="color: var(--text-muted); font-size: 0.82rem;">Showing decks matching threshold: <strong>${currentBuildThreshold > 0 ? `${currentBuildThreshold}%+` : 'All (0-100%)'}</strong> (${BUILD_DECKS_CATALOG.length} decks in catalog)</span>
                `;
                grid.appendChild(banner);
            }

            // Informative alert showing 100% owned precons are hidden because they already own the precon
            if (ownedPreconCount > 0 && !hidePrecons && !hasLiveSearchResults) {
                const preconNotice = document.createElement('div');
                preconNotice.style.gridColumn = '1 / -1';
                preconNotice.style.display = 'flex';
                preconNotice.style.justifyContent = 'space-between';
                preconNotice.style.alignItems = 'center';
                preconNotice.style.padding = '0.75rem 1rem';
                preconNotice.style.borderRadius = '10px';
                preconNotice.style.background = showOwnedPrecons ? 'rgba(16, 185, 129, 0.08)' : 'rgba(56, 189, 248, 0.08)';
                preconNotice.style.border = showOwnedPrecons ? '1px solid rgba(16, 185, 129, 0.25)' : '1px solid rgba(56, 189, 248, 0.25)';
                preconNotice.style.marginBottom = '0.75rem';
                preconNotice.style.flexWrap = 'wrap';
                preconNotice.style.gap = '0.5rem';

                const samplePreconNames = ownedCompletePrecons.slice(0, 3).map(p => `<strong>${p.name}</strong>`).join(', ');
                const moreCount = ownedPreconCount > 3 ? ` and ${ownedPreconCount - 3} more` : '';

                preconNotice.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 0.6rem; font-size: 0.85rem; color: var(--text-color);">
                        <span style="font-size: 1.2rem;">📦</span>
                        <span>
                            ${showOwnedPrecons 
                                ? `Showing <strong>${ownedPreconCount}</strong> complete precon${ownedPreconCount > 1 ? 's' : ''} you already own 100% of.` 
                                : `<strong>${ownedPreconCount} complete precon${ownedPreconCount > 1 ? 's' : ''}</strong> (${samplePreconNames}${moreCount}) hidden because you already own them.`
                            }
                        </span>
                    </div>
                    <button type="button" class="secondary-btn" style="padding: 0.35rem 0.75rem; font-size: 0.78rem;" onclick="toggleShowOwnedPrecons()">
                        ${showOwnedPrecons ? 'Hide 100% Owned Precons' : `Show ${ownedPreconCount} Owned Precons`}
                    </button>
                `;
                grid.appendChild(preconNotice);
            }

            // Filter by Match Threshold
            let filtered = computedDecks;
            if (currentBuildThreshold > 0) {
                filtered = filtered.filter(d => d.pctOwned >= currentBuildThreshold);
            }

            // Always hide 100% owned precons unless user explicitly toggled showOwnedPrecons
            if (!showOwnedPrecons && !hasLiveSearchResults) {
                filtered = filtered.filter(d => !(d.type === 'precon' && d.pctOwned >= 100));
            }

            // Filter by Precon visibility
            if (hidePrecons && !hasLiveSearchResults) {
                filtered = filtered.filter(d => d.type !== 'precon');
            }

            // Realtime Bracket Filter
            const realtimeBracket = document.getElementById('realtimeBracketFilter')?.value || 'all';
            if (realtimeBracket !== 'all') {
                filtered = filtered.filter(d => String(d.bracket) === String(realtimeBracket));
            }

            // Filter by Category
            if (currentBuildFilter === 'precon') {
                filtered = filtered.filter(d => d.type === 'precon');
            } else if (currentBuildFilter === 'edhrec') {
                filtered = filtered.filter(d => d.type === 'edhrec');
            } else if (currentBuildFilter === 'community') {
                filtered = filtered.filter(d => d.type === 'community');
            } else if (currentBuildFilter === 'owned_cmdrs') {
                filtered = filtered.filter(d => d.ownsCommander);
            }

            // Filter by Search Query
            if (query) {
                filtered = filtered.filter(d =>
                    d.name.toLowerCase().includes(query) ||
                    d.commander.toLowerCase().includes(query) ||
                    (d.creator && d.creator.toLowerCase().includes(query)) ||
                    (d.set && d.set.toLowerCase().includes(query)) ||
                    (d.theme && d.theme.toLowerCase().includes(query)) ||
                    (d.bracket && `bracket ${d.bracket} b${d.bracket}`.includes(query)) ||
                    d.colors.join('').toLowerCase().includes(query)
                );
            }

            // Sort
            const realtimeSort = hasLiveSearchResults ? (document.getElementById('realtimeSortFilter')?.value || 'match_desc') : null;
            if (realtimeSort === 'cost_asc' || (!hasLiveSearchResults && sortMode === 'cost_asc')) {
                filtered.sort((a, b) => a.estMissingCostLocal - b.estMissingCostLocal);
            } else if (realtimeSort === 'views_desc') {
                filtered.sort((a, b) => (b.views || 0) - (a.views || 0));
            } else if (!hasLiveSearchResults && sortMode === 'owned_desc') {
                filtered.sort((a, b) => b.ownedCount - a.ownedCount);
            } else { // default pct_desc / match_desc
                filtered.sort((a, b) => b.pctOwned - a.pctOwned || a.estMissingCostLocal - b.estMissingCostLocal);
            }

            function renderDeckCards(deckList) {
                const currSymbol = getMarketCurrency();
                deckList.forEach(d => {
                    try {
                        const card = document.createElement('div');
                        card.className = 'build-deck-card';

                        const deckColors = Array.isArray(d.colors) ? d.colors : [];
                        const colorPips = deckColors.map(c => `<span class="badge" style="font-size: 0.72rem; padding: 1px 5px; font-weight: 800;">${escapeHtml(c)}</span>`).join(' ') || '<span class="badge" style="font-size:0.7rem;">Colorless</span>';
                        const isDrawerOpen = expandedMissingDrawers.has(d.id);
                        const safeNameAttr = escapeHtml(d.name || '');
                        const safeCmdrAttr = escapeHtml(d.commander || '');
                        const safeIdAttr = escapeHtml(d.id || '');
                        const fallbackImg = `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(d.commander || '')}&format=image&version=art_crop`;
                        const rawBannerImg = d.imageUrl || (d.scryfallId ? `https://api.scryfall.com/cards/${encodeURIComponent(d.scryfallId)}?format=image&version=art_crop` : fallbackImg);
                        const bannerImg = safeHttpUrlLocal(rawBannerImg, fallbackImg);
                        const safeSrcUrl = d.sourceUrl ? safeHttpUrlLocal(d.sourceUrl, '') : '';
                        const missingList = Array.isArray(d.missingCards) ? d.missingCards : [];
                        const costDisplay = (d.estMissingCostLocal || 0).toFixed(2);
                        const bInfo = d.type !== 'precon' ? getBracketInfo(d.bracket || getDeckPowerBracket(d)) : null;

                        let typeBadgeHtml = '';
                        if (d.type === 'precon') {
                            typeBadgeHtml = `Precon (${escapeHtml(d.set)})`;
                        } else if (d.type === 'community') {
                            typeBadgeHtml = `⭐ Archidekt Top Rated`;
                        } else {
                            typeBadgeHtml = `EDHREC Meta`;
                        }

                        let sourceLabel = '↗ Source';
                        if (d.type === 'community') sourceLabel = '↗ Archidekt';
                        else if (d.type === 'precon') sourceLabel = '↗ Precon';
                        else if (d.type === 'edhrec') sourceLabel = '↗ EDHREC';

                        card.innerHTML = `
                            <div class="build-deck-banner">
                                <img src="${escapeHtml(bannerImg)}" alt="${safeCmdrAttr}" loading="lazy" class="build-deck-banner-img" data-fallback-src="${escapeHtml(fallbackImg)}">
                                <div class="build-deck-banner-overlay">
                                    <div style="display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap;">
                                        <span class="badge" style="background: rgba(15, 23, 42, 0.85); color: #f8fafc; font-size: 0.72rem; border: 1px solid rgba(255, 255, 255, 0.2);">
                                            ${typeBadgeHtml}
                                        </span>
                                        ${bInfo ? `
                                            <span class="badge" style="background: ${bInfo.bg}; color: ${bInfo.color}; border: 1px solid ${bInfo.border}; font-size: 0.72rem; font-weight: 800; padding: 1px 6px;" title="${escapeHtml(bInfo.desc)}">
                                                ⚖️ Bracket ${bInfo.num} (${escapeHtml(bInfo.label)})
                                            </span>
                                        ` : ''}
                                        ${d.ownsCommander ? `<span class="badge" style="background: rgba(16, 185, 129, 0.9); color: #fff; font-size: 0.72rem; font-weight: 800;">👑 Own Commander</span>` : ''}
                                        ${safeSrcUrl ? `<a href="${escapeHtml(safeSrcUrl)}" target="_blank" rel="noopener noreferrer" class="badge" style="background: rgba(15, 23, 42, 0.85); color: #38bdf8; text-decoration: none; border: 1px solid rgba(56, 189, 248, 0.35); font-size: 0.72rem;" title="View official decklist source">${sourceLabel}</a>` : ''}
                                    </div>
                                    <div style="display: flex; gap: 0.25rem;">
                                        ${colorPips}
                                    </div>
                                </div>
                            </div>
                            <div style="padding: 1rem; display: flex; flex-direction: column; gap: 0.75rem; flex: 1;">
                                <div>
                                    <h4 style="margin: 0; font-size: 1.08rem; font-weight: 800;">${safeNameAttr}</h4>
                                    <div style="font-size: 0.82rem; color: var(--text-muted); margin-top: 0.2rem; display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;">
                                        <span>Commander: <strong>${safeCmdrAttr}</strong></span>
                                        ${d.creator ? `<span>• by <strong>${escapeHtml(d.creator)}</strong></span>` : ''}
                                        ${d.views ? `<span>• 👁️ ${(d.views).toLocaleString()}</span>` : ''}
                                        ${d.theme && !d.creator ? `<span>• <span style="color: #94a3b8;">${escapeHtml(d.theme)}</span></span>` : ''}
                                        ${bInfo ? `<span class="badge" style="background: ${bInfo.bg}; color: ${bInfo.color}; border: 1px solid ${bInfo.border}; font-size: 0.68rem; padding: 1px 6px; font-weight: 800;" title="${escapeHtml(bInfo.desc)}">⚖️ Bracket ${bInfo.num}</span>` : ''}
                                    </div>
                                </div>

                                <!-- Progress Bar -->
                                <div>
                                    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.82rem; margin-bottom: 0.35rem;">
                                        <span style="color: var(--text-muted); font-weight: 600;">Match Progress:</span>
                                        <span style="font-weight: 800; color: ${d.pctOwned >= 75 ? '#34d399' : (d.pctOwned >= 50 ? '#38bdf8' : (d.pctOwned >= 25 ? '#f59e0b' : '#94a3b8'))}; font-size: 0.95rem;">
                                            ${d.pctOwned}% (${d.ownedCount}/${d.totalNonBasic} cards)
                                        </span>
                                    </div>
                                    <div class="stat-dist-track" style="height: 8px;">
                                        <div class="stat-dist-fill" style="width: ${d.pctOwned}%; background: ${d.pctOwned >= 75 ? '#10b981' : (d.pctOwned >= 50 ? '#0284c7' : (d.pctOwned >= 25 ? '#f59e0b' : '#64748b'))};"></div>
                                    </div>
                                    <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 0.2rem;">Basic lands excluded from deck matching</div>

                                    <!-- Cost to Finish & Missing Cards Link -->
                                    <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 0.5rem; font-size: 0.82rem;">
                                        <div>
                                            <span style="color: var(--text-muted);">Est. Cost to Finish:</span>
                                            <strong style="color: #34d399; margin-left: 3px;">${currSymbol}${costDisplay}</strong>
                                        </div>
                                        <div>
                                            ${missingList.length > 0 ? `
                                                <button type="button" class="secondary-btn" style="padding: 2px 8px; font-size: 0.75rem;" data-toggle-missing="${safeIdAttr}">
                                                    ${isDrawerOpen ? '▲ Hide Missing' : `▼ Missing (${missingList.length})`}
                                                </button>
                                            ` : '<span style="color:#34d399; font-weight:700;">🎉 100% Owned!</span>'}
                                        </div>
                                    </div>

                                    <!-- Collapsible Missing Cards Drawer -->
                                    ${isDrawerOpen && missingList.length > 0 ? `
                                        <div style="margin-top: 0.75rem; padding: 0.75rem; background: rgba(0,0,0,0.25); border-radius: 8px; border: 1px solid var(--border-color); max-height: 220px; overflow-y: auto;">
                                            <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-muted); margin-bottom: 0.4rem; text-transform: uppercase;">
                                                Missing Cards to Complete (${missingList.length}):
                                            </div>
                                            <div style="display: flex; flex-direction: column; gap: 0.3rem;">
                                                ${missingList.map(c => `
                                                    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.78rem; padding: 2px 4px; border-radius: 4px; background: rgba(255,255,255,0.02);">
                                                        <span class="hover-card-link" data-hover-card="${escapeHtml(c.name || '')}" style="color: var(--text-color);">${c.quantity && c.quantity > 1 ? `${Number(c.quantity)}x ` : ''}${escapeHtml(c.name || '')}</span>
                                                        <span style="color: var(--text-muted); font-size: 0.74rem;">${currSymbol}${((c.price || 0) * (currentMarket === 'cardmarket' ? 0.92 : 1.0)).toFixed(2)}</span>
                                                    </div>
                                                `).join('')}
                                            </div>
                                        </div>
                                    ` : ''}
                                </div>

                                <!-- Action Buttons (AI Optimizer removed as requested) -->
                                <div style="display: flex; gap: 0.45rem; margin-top: auto; padding-top: 0.5rem; flex-wrap: wrap;">
                                    <button type="button" class="secondary-btn" style="flex: 1; padding: 0.45rem 0.65rem; font-size: 0.78rem;" data-open-decklist="${safeIdAttr}">
                                        📜 View Decklist
                                    </button>
                                    <button type="button" class="secondary-btn" style="flex: 1; padding: 0.45rem 0.65rem; font-size: 0.78rem;" data-add-missing="${safeIdAttr}">
                                        📋 Add Missing
                                    </button>
                                    <button type="button" class="secondary-btn" style="padding: 0.45rem 0.65rem; font-size: 0.78rem;" data-compare-build-id="${safeIdAttr}" data-compare-build-name="${safeNameAttr}">
                                        🔍 Compare
                                    </button>
                                    ${safeSrcUrl ? `
                                        <a href="${escapeHtml(safeSrcUrl)}" target="_blank" rel="noopener noreferrer" class="secondary-btn" style="padding: 0.45rem 0.65rem; font-size: 0.78rem; text-decoration: none; display: inline-flex; align-items: center;" title="Open original deck source">
                                            ↗ Source
                                        </a>
                                    ` : ''}
                                </div>
                            </div>
                        `;

                        const bannerImgEl = card.querySelector('.build-deck-banner-img');
                        if (bannerImgEl) {
                            bannerImgEl.addEventListener('error', function onBannerErr() {
                                bannerImgEl.removeEventListener('error', onBannerErr);
                                bannerImgEl.src = fallbackImg;
                            });
                        }

                        grid.appendChild(card);
                    } catch (cardErr) {
                        console.warn('Error rendering deck card:', d.name, cardErr);
                    }
                });
                delegateEventLocal(grid, 'click', '[data-toggle-missing]', (_, btn) => toggleMissingDrawer(btn.dataset.toggleMissing));
                delegateEventLocal(grid, 'click', '[data-open-decklist]', (_, btn) => openBuildDecklistModal(btn.dataset.openDecklist));
                delegateEventLocal(grid, 'click', '[data-add-missing]', (_, btn) => addMissingCardsToWants(btn.dataset.addMissing));
                delegateEventLocal(grid, 'click', '[data-compare-build-id]', (_, btn) => loadBuildDeckIntoComparator(btn.dataset.compareBuildId, btn.dataset.compareBuildName));
                delegateEventLocal(grid, 'mouseenter', '[data-hover-card]', (_, el) => bindHoverName(el, el.dataset.hoverCard));
            }

            if (filtered.length === 0) {
                if (hasLiveSearchResults) {
                    const notice = document.createElement('div');
                    notice.style.gridColumn = '1 / -1';
                    notice.style.padding = '2.5rem 1.5rem';
                    notice.style.textAlign = 'center';
                    notice.style.color = 'var(--text-muted)';
                    notice.style.background = 'rgba(56, 189, 248, 0.06)';
                    notice.style.borderRadius = '12px';
                    notice.style.border = '1px dashed rgba(56, 189, 248, 0.3)';
                    notice.style.marginBottom = '1.25rem';
                    notice.innerHTML = `
                        <div style="font-size: 2.2rem; margin-bottom: 0.5rem;">🔍</div>
                        <h4 style="margin: 0 0 0.5rem 0; font-size: 1.2rem; color: var(--text-color);">No decks for "${escapeHtml(lastRealtimeSearchCommander)}" meet current criteria</h4>
                        <p style="font-size: 0.88rem; max-width: 520px; margin: 0 auto 1.25rem auto;">
                            We found decks on Archidekt, but none match your current bracket/threshold filter. Try adjusting your criteria or re-running the search.
                        </p>
                        <div style="display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap;">
                            <button type="button" class="main-btn" onclick="executeRealtimeCommanderSearch(true)">🔄 Redo Search</button>
                            <button type="button" class="secondary-btn" onclick="const b = document.getElementById('realtimeBracketFilter'); if (b) b.value='all'; setBuildThreshold(0);">Reset Filters (All Brackets / 0%+)</button>
                            <button type="button" class="secondary-btn" onclick="clearRealtimeSearchResults()">✕ Return to Catalog</button>
                        </div>
                    `;
                    grid.appendChild(notice);
                    return;
                }

                const poolForClosest = computedDecks.filter(d => {
                    if (hidePrecons && d.type === 'precon') return false;
                    if (!showOwnedPrecons && d.type === 'precon' && d.pctOwned >= 100) return false;
                    return true;
                });
                const closestDecks = [...poolForClosest].sort((a, b) => b.pctOwned - a.pctOwned).slice(0, 6);
                const notice = document.createElement('div');
                notice.style.gridColumn = '1 / -1';
                notice.style.padding = '2rem 1.5rem';
                notice.style.textAlign = 'center';
                notice.style.color = 'var(--text-muted)';
                notice.style.background = 'rgba(245, 158, 11, 0.08)';
                notice.style.borderRadius = '12px';
                notice.style.border = '1px dashed rgba(245, 158, 11, 0.35)';
                notice.style.marginBottom = '1.25rem';
                notice.innerHTML = `
                    <div style="font-size: 2rem; margin-bottom: 0.5rem;">💡</div>
                    <h4 style="margin: 0 0 0.5rem 0; font-size: 1.15rem; color: var(--text-color);">No decks currently meet your <strong>${currentBuildThreshold}%+</strong> threshold</h4>
                    <p style="font-size: 0.88rem; max-width: 520px; margin: 0 auto 1.25rem auto;">
                        Here are your <strong>closest matching decks</strong> below sorted by completion %, or you can lower the threshold to explore all 180+ precons & archetypes!
                    </p>
                    <div style="display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap;">
                        <button type="button" class="main-btn" onclick="setBuildThreshold(25)">Show 25%+ Matches</button>
                        <button type="button" class="secondary-btn" onclick="setBuildThreshold(0)">Show All 180+ Decks (0-100%)</button>
                    </div>
                `;
                grid.appendChild(notice);

                renderDeckCards(closestDecks);
                return;
            }

            renderDeckCards(filtered);
        }

        function renderBuildUpgrades() {
            const container = document.getElementById('buildUpgradesContent');
            if (!container) return;

            let ownedCardsList = (cachedParsedCsv && cachedParsedCsv.length > 0) ? cachedParsedCsv : (currentCollectionData || []);
            if (ownedCardsList.length === 0) {
                container.innerHTML = `
                    <div style="padding: 3rem 1.5rem; text-align: center; color: var(--text-muted); background: rgba(255, 255, 255, 0.02); border: 1px dashed var(--border-color); border-radius: 12px;">
                        <div style="font-size: 2.2rem; margin-bottom: 0.5rem;">📂</div>
                        <h3 style="margin: 0 0 0.5rem 0;">Load a Collection First</h3>
                        <p style="font-size: 0.9rem; max-width: 480px; margin: 0 auto 1rem auto;">Enter your Archidekt collection ID or upload your collection CSV to discover cards you own that can upgrade your decks.</p>
                        <button type="button" class="main-btn" onclick="document.getElementById('collectionId').focus()">Enter Collection ID</button>
                    </div>
                `;
                return;
            }

            // Check if any decks are compared
            const availableDecks = (currentDecksData && currentDecksData.length > 0) ? currentDecksData : [];

            if (availableDecks.length === 0) {
                container.innerHTML = `
                    <div style="padding: 3rem 1.5rem; text-align: center; color: var(--text-muted); background: rgba(255, 255, 255, 0.02); border: 1px dashed var(--border-color); border-radius: 12px;">
                        <div style="font-size: 2.2rem; margin-bottom: 0.5rem;">🃏</div>
                        <h3 style="margin: 0 0 0.5rem 0;">No Compared Decks Loaded</h3>
                        <p style="font-size: 0.9rem; max-width: 520px; margin: 0 auto 1.25rem auto;">
                            Add your decks in the <strong>Deck Comparator</strong> tab, and this section will automatically cross-reference your collection to identify powerful, high-synergy staples and card upgrades you already own!
                        </p>
                        <button type="button" class="main-btn" onclick="switchTab('deck')">Go to Deck Comparator</button>
                    </div>
                `;
                return;
            }

            // High-power staples lookup list
            const STAPLES_SET = new Set([
                'sol ring', 'arcane signet', 'demonic tutor', 'vampiric tutor', 'rhystic study', 'smothering tithe',
                'cyclonic rift', 'heroic intervention', 'teferi\'s protection', 'toxic deluge', 'fierce guardianship',
                'deflecting swat', 'jeska\'s will', 'sylvan library', 'mana crypt', 'mana vault', 'skullclamp',
                'lightning greaves', 'swiftfoot boots', 'beast within', 'chaos warp', 'swords to plowshares',
                'path to exile', 'counterspell', 'dovin\'s veto', 'assassin\'s trophy', 'culling ritual',
                'force of will', 'force of negation', 'esper sentinel', 'dockside extortionist', 'bolas\'s citadel'
            ]);

            container.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.25rem;">
                    <div>
                        <h3 style="margin: 0; font-size: 1.25rem; font-weight: 800;">Deck Upgrade Engine</h3>
                        <div style="font-size: 0.82rem; color: var(--text-muted);">Scanning your unused cards for direct upgrades & staples matching your deck's colors</div>
                    </div>
                </div>
            `;

            availableDecks.forEach(deck => {
                const deckSection = document.createElement('div');
                deckSection.style.background = 'rgba(0,0,0,0.15)';
                deckSection.style.border = '1px solid var(--border-color)';
                deckSection.style.borderRadius = '12px';
                deckSection.style.padding = '1.25rem';
                deckSection.style.marginBottom = '1.5rem';

                const deckCardNames = new Set((deck.cards || []).map(c => (c.name || '').toLowerCase().trim()));
                const deckColors = new Set((deck.colors || []).map(c => c.toUpperCase()));

                // Find candidate upgrades from unused collection cards
                const candidateUpgrades = [];
                ownedCardsList.forEach(item => {
                    const cName = (item.name || item.card?.name || item.card?.oracleCard?.name || '').trim();
                    const cLower = cName.toLowerCase();
                    if (!cName || deckCardNames.has(cLower)) return;

                    const isStaple = STAPLES_SET.has(cLower);
                    const finish = item.finish || item.card_finish || 'Normal';
                    const price = item.priceUsd || item.unitPriceUsd || (item.prices ? parseFloat(item.prices.usd) : 0) || item.price || 0;
                    const itemType = item.typeLine || item.type_line || item.card?.type_line || item.category || 'Card';

                    if (isStaple || price >= 5.0) {
                        candidateUpgrades.push({
                            name: cName,
                            finish,
                            price,
                            isStaple,
                            type: itemType,
                            reason: isStaple ? 'Elite Commander Staple in your collection' : 'High-Value Card sitting unused in your collection'
                        });
                    }
                });

                // Deduplicate by name
                const uniqueUpgradesMap = new Map();
                candidateUpgrades.forEach(u => {
                    if (!uniqueUpgradesMap.has(u.name.toLowerCase())) {
                        uniqueUpgradesMap.set(u.name.toLowerCase(), u);
                    }
                });
                const upgradesList = Array.from(uniqueUpgradesMap.values()).slice(0, 8);

                const curr = getMarketCurrency();

                deckSection.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; flex-wrap: wrap; gap: 0.5rem; border-bottom: 1px solid var(--border-color); padding-bottom: 0.75rem;">
                        <div>
                            <h4 style="margin: 0; font-size: 1.15rem; font-weight: 800; display: flex; align-items: center; gap: 0.45rem;">
                                <span>🎯</span> Upgrades for: ${escapeHtml(deck.name)}
                            </h4>
                            <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.2rem;">
                                Found <strong>${upgradesList.length} unused cards</strong> in your collection that could power up this deck.
                            </div>
                        </div>
                        <button type="button" class="secondary-btn ai-btn" style="font-size: 0.8rem;" data-open-ai-deck="${escapeHtml(deck.id)}">
                            <span>✨ AI Deep Optimizer</span>
                        </button>
                    </div>

                    ${upgradesList.length > 0 ? `
                        <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 0.85rem;">
                            ${upgradesList.map(u => `
                                <div class="build-upgrade-card">
                                    <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                                        <div>
                                            <strong style="color: var(--text-color); cursor: pointer;" data-upgrade-hover="${escapeHtml(u.name)}">
                                                ${escapeHtml(u.name)}
                                            </strong>
                                            <div style="font-size: 0.74rem; color: #38bdf8; margin-top: 2px;">${escapeHtml(u.reason)}</div>
                                        </div>
                                        <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399; font-size: 0.72rem;">${curr}${u.price.toFixed(2)}</span>
                                    </div>
                                    <div style="font-size: 0.75rem; color: var(--text-muted); display: flex; gap: 0.4rem; align-items: center;">
                                        <span>Status: Owned in binder</span>
                                        ${u.finish && u.finish !== 'Normal' ? `<span class="badge badge-foil" style="font-size: 0.68rem;">${escapeHtml(u.finish)}</span>` : ''}
                                    </div>
                                    <button type="button" class="secondary-btn" style="padding: 0.35rem 0.55rem; font-size: 0.75rem; margin-top: auto;" data-add-trade-name="${escapeHtml(u.name)}" data-add-trade-price="${Number(u.price) || 0}">
                                        <span>➕ Add to Trade Have</span>
                                    </button>
                                </div>
                            `).join('')}
                        </div>
                    ` : `
                        <div style="color: var(--text-muted); font-size: 0.85rem; padding: 0.5rem 0;">
                            Your deck is already running the top matching staples in your collection!
                        </div>
                    `}
                `;

                container.appendChild(deckSection);
            });
            delegateEventLocal(container, 'click', '[data-open-ai-deck]', (_, btn) => openAiOptimizerForDeck(btn.dataset.openAiDeck));
            delegateEventLocal(container, 'click', '[data-add-trade-name]', (_, btn) => {
                const cardName = btn.dataset.addTradeName;
                const priceUsd = parseFloat(btn.dataset.addTradePrice || '0') || 0;
                addToTradeBinder({ name: cardName, type: 'have', priceUsd });
                showToast(`Added ${cardName} to trade binder!`);
            });
            delegateEventLocal(container, 'mouseenter', '[data-upgrade-hover]', (e, el) => showHoverPreview(e, el.dataset.upgradeHover));
            delegateEventLocal(container, 'mouseleave', '[data-upgrade-hover]', () => hideHoverPreview());
        }

        function renderBuildCommanders() {
            const container = document.getElementById('buildCommandersContent');
            if (!container) return;

            let ownedCardsList = (cachedParsedCsv && cachedParsedCsv.length > 0) ? cachedParsedCsv : (currentCollectionData || []);
            if (ownedCardsList.length === 0) {
                container.innerHTML = `
                    <div style="padding: 3rem 1.5rem; text-align: center; color: var(--text-muted); background: rgba(255, 255, 255, 0.02); border: 1px dashed var(--border-color); border-radius: 12px;">
                        <div style="font-size: 2.2rem; margin-bottom: 0.5rem;">👑</div>
                        <h3 style="margin: 0 0 0.5rem 0;">Load a Collection First</h3>
                        <p style="font-size: 0.9rem; max-width: 480px; margin: 0 auto 1rem auto;">Enter your Archidekt collection ID or upload your CSV to find all legendary commanders in your collection.</p>
                        <button type="button" class="main-btn" onclick="document.getElementById('collectionId').focus()">Enter Collection ID</button>
                    </div>
                `;
                return;
            }

            // Find all commanders in collection
            const commanderMap = new Map();
            ownedCardsList.forEach(item => {
                const name = (item.name || item.card?.name || item.card?.oracleCard?.name || '').trim();
                const typeLine = (item.typeLine || item.type_line || item.card?.type_line || item.card?.oracleCard?.type_line || (item.card?.oracleCard?.types ? [...(item.card?.oracleCard?.superTypes || []), ...(item.card?.oracleCard?.types || [])].join(' ') : '') || item.category || '').toLowerCase();
                const isCommander = Boolean(item.isCommander) || (typeLine.includes('legendary') && (typeLine.includes('creature') || typeLine.includes('planeswalker') || typeLine.includes('can be your commander')));

                if (isCommander && name) {
                    const rawColors = item.colors || item.card?.oracleCard?.colors || item.card?.colors || [];
                    const normColors = Array.isArray(rawColors) ? rawColors.map(c => {
                        const map = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', w: 'W', u: 'U', b: 'B', r: 'R', g: 'G' };
                        return map[String(c).toLowerCase()] || String(c).toUpperCase();
                    }) : [];

                    const cleanNameKey = name.toLowerCase();
                    if (!commanderMap.has(cleanNameKey)) {
                        commanderMap.set(cleanNameKey, {
                            name,
                            colors: normColors,
                            type: item.typeLine || item.type_line || item.card?.type_line || 'Legendary Creature',
                            imageUrl: item.image_url || item.imageUrl || (item.card?.image_uris?.normal || ''),
                            count: Number(item.owned ?? item.quantity ?? item.count ?? 1)
                        });
                    } else {
                        commanderMap.get(cleanNameKey).count += Number(item.owned ?? item.quantity ?? item.count ?? 1);
                    }
                }
            });

            const commandersList = Array.from(commanderMap.values());

            container.innerHTML = `
                <div style="margin-bottom: 1.25rem;">
                    <h3 style="margin: 0; font-size: 1.25rem; font-weight: 800; display: flex; align-items: center; gap: 0.45rem;">
                        <span>👑</span> Commanders in Your Collection (${commandersList.length})
                    </h3>
                    <div style="font-size: 0.82rem; color: var(--text-muted); margin-top: 0.2rem;">
                        Legendary creatures and planeswalkers you own ready to lead a new Commander deck!
                    </div>
                </div>

                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1rem;">
                    ${commandersList.map(cmd => {
                        const colorsStr = (cmd.colors || []).join('');
                        const pips = (cmd.colors || []).map(c => `<span class="badge" style="font-size: 0.72rem; padding: 1px 5px; font-weight: 800;">${escapeHtml(c)}</span>`).join(' ') || '<span class="badge" style="font-size:0.7rem;">Colorless</span>';
                        return `
                            <div style="background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 10px; padding: 1rem; display: flex; flex-direction: column; gap: 0.65rem;">
                                <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                                    <div>
                                        <strong style="font-size: 0.95rem; cursor: pointer;" data-cmdr-hover="${escapeHtml(cmd.name)}">
                                            ${escapeHtml(cmd.name)}
                                        </strong>
                                        <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 2px;">${escapeHtml(cmd.type)}</div>
                                    </div>
                                    <div style="display: flex; gap: 2px;">${pips}</div>
                                </div>
                                <div style="display: flex; gap: 0.4rem; margin-top: auto; padding-top: 0.4rem;">
                                    <button type="button" class="main-btn" style="flex: 1; padding: 0.35rem 0.5rem; font-size: 0.75rem;" data-build-cmdr-name="${escapeHtml(cmd.name)}" data-build-cmdr-colors="${escapeHtml(colorsStr)}">
                                        <span>⚡ Build Around</span>
                                    </button>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
            delegateEventLocal(container, 'click', '[data-build-cmdr-name]', (_, btn) => {
                startBuildingAroundCommander(btn.dataset.buildCmdrName, btn.dataset.buildCmdrColors);
            });
            delegateEventLocal(container, 'mouseenter', '[data-cmdr-hover]', (e, el) => showHoverPreview(e, el.dataset.cmdrHover));
            delegateEventLocal(container, 'mouseleave', '[data-cmdr-hover]', () => hideHoverPreview());
        }

        function startBuildingAroundCommander(commanderName, colorsStr) {
            const customId = `custom:${Date.now()}`;
            const text = `1 ${commanderName}\n1 Sol Ring\n1 Arcane Signet\n1 Command Tower`;
            customPastedDecks.length = 0;
            customPastedDecks.push({
                id: customId,
                name: `${commanderName} Deck`,
                cards: parseDecklistText(text),
                text: text
            });
            activeDeckIds.clear();
            activeDeckIds.add(customId);
            deckNames[customId] = `${commanderName} Deck`;
            renderDeckChips();
            saveDecksState();
            switchTab('deck');
            showToast(`Loaded "${commanderName}" into Deck Comparator!`);
            runComparison();
        }

        function openAiOptimizerForDeck(deckId) {
            const deck = currentDecksData.find(d => String(d.id) === String(deckId));
            if (deck) {
                openAiOptimizer({
                    name: deck.name,
                    format: 'Commander',
                    colors: deck.colors,
                    commander: deck.commander || [],
                    cards: (deck.cards || []).map(c => ({ name: c.name, cleanName: c.name.toLowerCase(), quantity: c.quantity || 1, category: 'Cards' }))
                });
            }
        }

        function openBuyMissingModalForBuild(deckId) {
            const deck = findBuildDeck(deckId);
            if (!deck) return;

            let ownedCardsList = (cachedParsedCsv && cachedParsedCsv.length > 0) ? cachedParsedCsv : (currentCollectionData || []);
            const ownedCardNames = new Set();
            ownedCardsList.forEach(it => {
                const rawName = it.name || it.card?.name || it.card?.oracleCard?.name || '';
                const n = normalizeCardName(rawName);
                if (n) ownedCardNames.add(n);
                ownedCardNames.add(rawName.toLowerCase().trim());
            });

            const missingLines = [];
            const cardList = deck.cards || deck.keyCards || [];
            cardList.forEach(item => {
                const cName = typeof item === 'string' ? item : (item.name || item.n);
                const cNorm = normalizeCardName(cName);
                const isBasic = item.isBasic || BASIC_LAND_NAMES.has(cNorm) || BASIC_LAND_NAMES.has(cName.toLowerCase());
                if (isBasic) return; // Skip basic lands

                if (!ownedCardNames.has(cNorm) && !ownedCardNames.has(cName.toLowerCase().trim())) {
                    const qty = item.quantity || 1;
                    missingLines.push(`${qty} ${cName}`);
                }
            });

            if (missingLines.length === 0) {
                showToast("You already own all cards for this deck! 🎉");
                return;
            }

            cachedTcgMissingText = missingLines.join('\n');
            cachedCardmarketMissingText = missingLines.join('\n');

            const modal = document.getElementById('buyMissingModal');
            const titleEl = document.getElementById('buyMissingModalTitle');
            const subEl = document.getElementById('buyMissingModalSubtitle');
            if (titleEl) titleEl.textContent = `Buy Missing Cards: ${deck.name}`;
            if (subEl) subEl.textContent = `${missingLines.length} cards required to complete this deck`;
            if (modal) modal.style.display = 'flex';
            updateBuyMissingDisplay();
        }

        function loadBuildDeckIntoComparator(deckId, deckName) {
            const deck = findBuildDeck(deckId);
            if (!deck) return;

            let text = deck.decklist;
            if (!text && deck.cards) {
                text = deck.cards.map(c => `${c.quantity || 1} ${c.name}`).join('\n');
            } else if (!text && deck.keyCards) {
                text = deck.keyCards.map(c => `1 ${c.n || c.name || c}`).join('\n');
            }

            const customId = `custom:${Date.now()}`;
            const parsedCards = parseDecklistText(text);
            customPastedDecks.length = 0;
            customPastedDecks.push({
                id: customId,
                name: deck.name,
                cards: parsedCards,
                text: text
            });
            activeDeckIds.clear();
            activeDeckIds.add(customId);
            deckNames[customId] = deck.name;
            renderDeckChips();
            saveDecksState();

            switchTab('deck');
            showToast(`Loaded "${deckName}" into Deck Comparator! Running comparison...`);
            runComparison();
        }

        function loadBuildDeckIntoAiOptimizer(deckId, deckName) {
            const deck = findBuildDeck(deckId);
            if (!deck) return;

            let text = deck.decklist;
            if (!text && deck.cards) {
                text = deck.cards.map(c => `${c.quantity || 1} ${c.name}`).join('\n');
            } else if (!text && deck.keyCards) {
                text = deck.keyCards.map(c => `1 ${c.n || c.name || c}`).join('\n');
            }
            const parsed = parseDecklistText(text);

            openAiOptimizer({
                name: deck.name,
                format: 'Commander',
                colors: deck.colors,
                commander: [deck.commander],
                cards: parsed.map(c => ({ name: c.name, cleanName: c.name.toLowerCase(), quantity: c.quantity || 1, category: 'Creatures' }))
            });
        }

        // ==================== BUY MISSING MODAL (TCGPLAYER / CARDMARKET) ====================
        let activeBuyMissingSource = 'deck'; // 'deck' | 'set'
        let activeBuyMarketplace = 'tcg'; // 'tcg' | 'cardmarket'
        let cachedTcgMissingText = '';
        let cachedCardmarketMissingText = '';

        function openBuyMissingModal(source = 'deck') {
            activeBuyMissingSource = source;
            const modal = document.getElementById('buyMissingModal');
            const titleEl = document.getElementById('buyMissingModalTitle');
            const subEl = document.getElementById('buyMissingModalSubtitle');

            let missingCards = [];

            if (source === 'deck') {
                titleEl.textContent = 'Buy Missing Deck Cards';
                if (activeDeckViewId === 'all') {
                    subEl.textContent = 'Missing cards across all compared decks';
                    const map = new Map();
                    if (currentDecksData && currentDecksData.length > 0) {
                        for (const deck of currentDecksData) {
                            for (const c of (deck.cards || [])) {
                                if (c.missing > 0) {
                                    const prev = map.get(c.name) || 0;
                                    map.set(c.name, Math.max(prev, c.missing));
                                }
                            }
                        }
                    }
                    for (const [name, qty] of map.entries()) {
                        missingCards.push({ name, quantity: qty });
                    }
                } else {
                    const deck = currentDecksData.find(d => String(d.id) === String(activeDeckViewId));
                    subEl.textContent = deck ? `Missing cards for ${deck.name}` : 'Missing cards for selected deck';
                    if (deck && Array.isArray(deck.cards)) {
                        missingCards = deck.cards
                            .filter(c => c.missing > 0)
                            .map(c => ({ name: c.name, quantity: c.missing }));
                    }
                }
            } else {
                const setName = selectedSet ? selectedSet.name : (currentSetData?.setInfo?.name || 'Set');
                const setCode = (selectedSet?.code || currentSetData?.setInfo?.code || '').toUpperCase();
                titleEl.textContent = `Buy Missing ${setName} Cards`;
                subEl.textContent = `All uncollected cards from set [${setCode}]`;

                if (currentSetData && Array.isArray(currentSetData.cards)) {
                    missingCards = currentSetData.cards
                        .filter(c => !c.is_collected)
                        .map(c => ({
                            name: c.name,
                            quantity: 1,
                            setCode: setCode,
                            collectorNumber: c.collector_number
                        }));
                }
            }

            if (missingCards.length === 0) {
                alert(`No missing cards found to purchase! You already own all cards for this ${source === 'deck' ? 'deck' : 'set'}. 🎉`);
                return;
            }

            // TCGPlayer format
            const tcgLines = missingCards.map(c => {
                const cleanName = c.name.replace(/\s*\/\/.*/, '');
                return c.setCode ? `${c.quantity} ${cleanName} [${c.setCode}]` : `${c.quantity} ${cleanName}`;
            });
            cachedTcgMissingText = tcgLines.join('\n');

            // Cardmarket format
            const cmLines = missingCards.map(c => {
                const cleanName = c.name.replace(/\s*\/\/.*/, '');
                return c.setCode ? `${c.quantity}x ${cleanName} (${c.setCode})` : `${c.quantity}x ${cleanName}`;
            });
            cachedCardmarketMissingText = cmLines.join('\n');

            switchBuyMarketTab(activeBuyMarketplace);
            modal.style.display = 'flex';
        }

        function closeBuyMissingModal() {
            document.getElementById('buyMissingModal').style.display = 'none';
        }

        function switchBuyMarketTab(market) {
            activeBuyMarketplace = market;
            const tcgBtn = document.getElementById('tabTcgPlayerBtn');
            const cmBtn = document.getElementById('tabCardmarketBtn');
            const textarea = document.getElementById('buyMissingTextarea');
            const helpEl = document.getElementById('buyMarketHelp');
            const openBtn = document.getElementById('openMarketplaceBtn');

            tcgBtn.classList.toggle('active', market === 'tcg');
            cmBtn.classList.toggle('active', market === 'cardmarket');

            if (market === 'tcg') {
                textarea.value = cachedTcgMissingText;
                helpEl.innerHTML = 'Copy the lines below and paste directly into <strong>TCGPlayer Mass Entry</strong> to add all missing cards to your cart at once.';
                openBtn.href = 'https://store.tcgplayer.com/massentry';
                openBtn.querySelector('span').textContent = '↗ Open TCGPlayer';
            } else {
                textarea.value = cachedCardmarketMissingText;
                helpEl.innerHTML = 'Copy the lines below and paste directly into <strong>Cardmarket Wants List</strong> mass entry.';
                openBtn.href = 'https://www.cardmarket.com/en/Magic/Wants';
                openBtn.querySelector('span').textContent = '↗ Open Cardmarket';
            }
            resetCopyBuyBtn();
        }

        function copyBuyMissingText() {
            const textarea = document.getElementById('buyMissingTextarea');
            if (!textarea.value) return;
            navigator.clipboard.writeText(textarea.value).then(() => {
                const icon = document.getElementById('copyBuyBtnIcon');
                const text = document.getElementById('copyBuyBtnText');
                if (icon) icon.textContent = '✓';
                if (text) text.textContent = 'Copied!';
                setTimeout(resetCopyBuyBtn, 2500);
            }).catch(() => {
                textarea.select();
                document.execCommand('copy');
                const icon = document.getElementById('copyBuyBtnIcon');
                const text = document.getElementById('copyBuyBtnText');
                if (icon) icon.textContent = '✓';
                if (text) text.textContent = 'Copied!';
                setTimeout(resetCopyBuyBtn, 2500);
            });
        }

        function resetCopyBuyBtn() {
            const icon = document.getElementById('copyBuyBtnIcon');
            const text = document.getElementById('copyBuyBtnText');
            if (icon) icon.textContent = '📋';
            if (text) text.textContent = 'Copy List';
        }

        // ==================== COLLECTION INSIGHTS DASHBOARD ====================
        function onOpenCollectionTab() {
            if (cachedInsightsData) {
                renderCollectionInsights(cachedInsightsData);
                return;
            }

            const collId = document.getElementById('collectionId').value.trim();
            const csvInput = document.getElementById('csvUpload');
            const hasCsv = (csvInput && csvInput.files.length > 0) || (cachedParsedCsv && cachedParsedCsv.length > 0);

            if (collId || hasCsv) {
                fetchCollectionInsights(false);
            } else {
                const emptyEl = document.getElementById('collectionInsightsEmpty');
                const dashEl = document.getElementById('collectionInsightsDashboard');
                const loadingEl = document.getElementById('collectionInsightsLoading');
                if (emptyEl) emptyEl.style.display = 'block';
                if (dashEl) dashEl.style.display = 'none';
                if (loadingEl) loadingEl.style.display = 'none';
            }
        }

        function updateCollectionProgressUI({
            title,
            status,
            badge,
            pct = 0,
            countText,
            pageText,
            elapsedSec = 0,
            estRemainingSec = 0,
            step = 1
        }) {
            const loadingCard = document.getElementById('collectionInsightsLoading');
            if (!loadingCard) return;

            if (title) {
                const el = document.getElementById('collectionLoadingTitle');
                if (el) el.textContent = title;
            }
            if (status) {
                const el = document.getElementById('collectionLoadingStatus');
                if (el) el.textContent = status;
            }
            if (badge) {
                const el = document.getElementById('collectionLoadingBadgeText');
                if (el) el.textContent = badge;
            }

            const fillEl = document.getElementById('collectionLoadingBarFill');
            if (fillEl) fillEl.style.width = `${Math.min(100, Math.max(0, pct))}%`;

            const pctEl = document.getElementById('collectionLoadingPct');
            if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;

            const countEl = document.getElementById('collectionLoadingCount');
            if (countEl && countText !== undefined) countEl.textContent = countText;

            const pageEl = document.getElementById('collectionLoadingPage');
            if (pageEl && pageText !== undefined) pageEl.textContent = pageText;

            const etaEl = document.getElementById('collectionLoadingEta');
            if (etaEl) {
                if (pct >= 100) {
                    etaEl.textContent = `Complete (${elapsedSec}s)`;
                } else if (estRemainingSec <= 0) {
                    etaEl.textContent = `Elapsed: ${elapsedSec}s`;
                } else {
                    etaEl.textContent = `Est. remaining: ~${estRemainingSec}s (Elapsed: ${elapsedSec}s)`;
                }
            }

            // Update step milestones: 1: stepManifest, 2: stepDownload, 3: stepPricing, 4: stepAnalytics
            const stepIds = ['stepManifest', 'stepDownload', 'stepPricing', 'stepAnalytics'];
            stepIds.forEach((id, idx) => {
                const el = document.getElementById(id);
                if (!el) return;
                const stepNum = idx + 1;
                el.classList.remove('active', 'done');
                if (stepNum < step) {
                    el.classList.add('done');
                } else if (stepNum === step) {
                    el.classList.add('active');
                }
            });
        }

        function updateDeckCompareProgressUI({
            title,
            status,
            badge,
            pct = 0,
            detailText,
            phaseText,
            elapsedSec = 0,
            step = 1
        }) {
            const loadingCard = document.getElementById('deckCompareLoadingCard');
            if (!loadingCard) return;

            if (title) {
                const el = document.getElementById('deckCompareLoadingTitle');
                if (el) el.textContent = title;
            }
            if (status) {
                const el = document.getElementById('deckCompareLoadingStatus');
                if (el) el.textContent = status;
            }
            if (badge) {
                const el = document.getElementById('deckCompareLoadingBadge');
                if (el) el.textContent = badge;
            }
            if (detailText) {
                const el = document.getElementById('deckCompareLoadingDetail');
                if (el) el.textContent = detailText;
            }
            if (phaseText) {
                const el = document.getElementById('deckCompareLoadingPhase');
                if (el) el.textContent = phaseText;
            }

            const fillEl = document.getElementById('deckCompareLoadingBarFill');
            if (fillEl) fillEl.style.width = `${Math.min(100, Math.max(0, pct))}%`;

            const pctEl = document.getElementById('deckCompareLoadingPct');
            if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;

            const etaEl = document.getElementById('deckCompareLoadingEta');
            if (etaEl) {
                etaEl.textContent = pct >= 100 ? `Complete (${elapsedSec}s)` : `Elapsed: ${elapsedSec}s`;
            }

            const stepIds = ['dcStepDecks', 'dcStepCollection', 'dcStepCrossref', 'dcStepDeficits'];
            stepIds.forEach((id, idx) => {
                const el = document.getElementById(id);
                if (!el) return;
                const num = idx + 1;
                el.classList.remove('active', 'done');
                if (num < step) el.classList.add('done');
                else if (num === step) el.classList.add('active');
            });
        }

        function updateSetProgressUI({
            title,
            status,
            badge,
            pct = 0,
            detailText,
            phaseText,
            elapsedSec = 0,
            step = 1
        }) {
            const loadingCard = document.getElementById('setProgressLoadingCard');
            if (!loadingCard) return;

            if (title) {
                const el = document.getElementById('setProgressLoadingTitle');
                if (el) el.textContent = title;
            }
            if (status) {
                const el = document.getElementById('setProgressLoadingStatus');
                if (el) el.textContent = status;
            }
            if (badge) {
                const el = document.getElementById('setProgressLoadingBadge');
                if (el) el.textContent = badge;
            }
            if (detailText) {
                const el = document.getElementById('setProgressLoadingDetail');
                if (el) el.textContent = detailText;
            }
            if (phaseText) {
                const el = document.getElementById('setProgressLoadingPhase');
                if (el) el.textContent = phaseText;
            }

            const fillEl = document.getElementById('setProgressLoadingBarFill');
            if (fillEl) fillEl.style.width = `${Math.min(100, Math.max(0, pct))}%`;

            const pctEl = document.getElementById('setProgressLoadingPct');
            if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;

            const etaEl = document.getElementById('setProgressLoadingEta');
            if (etaEl) {
                etaEl.textContent = pct >= 100 ? `Complete (${elapsedSec}s)` : `Elapsed: ${elapsedSec}s`;
            }

            const stepIds = ['spStepManifest', 'spStepCollection', 'spStepMatching', 'spStepMetrics'];
            stepIds.forEach((id, idx) => {
                const el = document.getElementById(id);
                if (!el) return;
                const num = idx + 1;
                el.classList.remove('active', 'done');
                if (num < step) el.classList.add('done');
                else if (num === step) el.classList.add('active');
            });
        }

        async function fetchCollectionInsights(forceFresh = false) {
            if (forceFresh) {
                cachedInsightsData = null;
                try {
                    await AppStorage.clearInsights();
                } catch (e) {}
            } else if (cachedInsightsData) {
                renderCollectionInsights(cachedInsightsData);
                return;
            }

            let collectionId = (document.getElementById('collectionId')?.value || '').trim();
            const collMatch = collectionId.match(/(?:archidekt\.com\/collections?\/)(\d+)/i);
            if (collMatch) collectionId = collMatch[1];
            else {
                const rawNum = collectionId.match(/\d+/);
                if (rawNum && /^\d+$/.test(collectionId)) collectionId = rawNum[0];
            }

            const csvInput = document.getElementById('csvUpload');
            const csvFile = csvInput && csvInput.files.length > 0 ? csvInput.files[0] : null;

            let collectionCsvData = cachedParsedCsv;
            if (csvFile && !collectionCsvData) {
                try {
                    const csvText = await readCSVFile(csvFile);
                    collectionCsvData = parseCSV(csvText);
                    cachedParsedCsv = collectionCsvData;
                    AppStorage.saveCsv(collectionCsvData);
                } catch (e) {
                    alert("Error parsing CSV: " + e.message);
                    return;
                }
            }

            // Also check active saved collection in memory / storage
            if (!collectionCsvData && !collectionId) {
                if (Array.isArray(currentCollectionData) && currentCollectionData.length > 0) {
                    collectionCsvData = currentCollectionData;
                } else {
                    const meta = typeof getCollectionMetadata === 'function' ? getCollectionMetadata() : null;
                    if (meta && meta.sourceType === 'csv') {
                        collectionCsvData = await AppStorage.loadCsvAsync();
                        if (collectionCsvData) {
                            cachedParsedCsv = collectionCsvData;
                            currentCollectionData = collectionCsvData;
                        }
                    } else if (meta && meta.sourceType === 'archidekt' && meta.collectionId) {
                        collectionId = meta.collectionId;
                    }
                }
            }

            if (!collectionId && !collectionCsvData) {
                document.getElementById('collectionInsightsEmpty').style.display = 'block';
                document.getElementById('collectionInsightsDashboard').style.display = 'none';
                document.getElementById('collectionInsightsLoading').style.display = 'none';
                return;
            }

            document.getElementById('collectionInsightsEmpty').style.display = 'none';
            document.getElementById('collectionInsightsDashboard').style.display = 'none';
            document.getElementById('collectionInsightsLoading').style.display = 'block';

            const startTime = Date.now();
            let estimatedTotalSec = 16;
            let currentPct = 5;
            let currentStep = 1;
            let currentCountText = 'Connecting...';
            let currentPageText = 'Page 0 / 0';
            let currentStatus = collectionCsvData 
                ? 'Parsing local collection CSV records...' 
                : `Connecting to Archidekt for collection #${collectionId}...`;

            updateCollectionProgressUI({
                title: collectionCsvData ? 'Processing CSV Collection...' : `Retrieving Collection #${collectionId}`,
                status: currentStatus,
                badge: collectionCsvData ? 'CSV Parsing' : 'Pulling From Archidekt',
                pct: currentPct,
                countText: currentCountText,
                pageText: currentPageText,
                elapsedSec: 0,
                estRemainingSec: estimatedTotalSec,
                step: 1
            });

            const tickerInterval = setInterval(() => {
                const elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                const estRemaining = Math.max(1, Math.round(estimatedTotalSec - elapsed));
                updateCollectionProgressUI({
                    elapsedSec: elapsed,
                    estRemainingSec: estRemaining,
                    pct: currentPct,
                    step: currentStep
                });
            }, 500);

            try {
                const authHeaders = await getProtectedAuthHeaders({
                    'Content-Type': 'application/json',
                    'Accept': 'text/event-stream'
                });
                let response = await fetch('/getCollectionInsights?stream=true', {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({
                        collectionId,
                        collectionData: collectionCsvData,
                        forceFresh: Boolean(forceFresh)
                    })
                });

                if (!response.ok) {
                    response = await fetch(`${getFnUrlLocal('getCollectionInsights', 'https://us-central1-commander-challenge.cloudfunctions.net/getCollectionInsights')}?stream=true`, {
                        method: 'POST',
                        headers: authHeaders,
                        body: JSON.stringify({
                            collectionId,
                            collectionData: collectionCsvData,
                            forceFresh: Boolean(forceFresh)
                        })
                    });
                }

                if (!response.ok) {
                    let errMsg = `Server returned status ${response.status}`;
                    try {
                        const err = await response.json();
                        if (err && err.error) errMsg = err.error;
                    } catch (_) {
                        if (response.status === 504 || response.status === 502) {
                            errMsg = "The collection sync timed out on the gateway. Please click 'Analyze Collection' again to retry.";
                        }
                    }
                    throw new Error(errMsg);
                }

                const contentType = response.headers.get('content-type') || '';
                let finalData = null;

                if (contentType.includes('text/event-stream') && response.body) {
                    const reader = response.body.getReader();
                    const decoder = new TextDecoder();
                    let buffer = '';

                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        buffer += decoder.decode(value, { stream: true });
                        const blocks = buffer.split('\n\n');
                        buffer = blocks.pop(); // keep trailing incomplete chunk

                        for (const block of blocks) {
                            if (!block.trim()) continue;
                            const lines = block.split('\n');
                            let eventName = 'message';
                            let dataStr = '';

                            for (const line of lines) {
                                if (line.startsWith('event:')) {
                                    eventName = line.substring(6).trim();
                                } else if (line.startsWith('data:')) {
                                    dataStr = line.substring(5).trim();
                                }
                            }

                            if (!dataStr) continue;
                            let parsed = null;
                            try { parsed = JSON.parse(dataStr); } catch (e) { continue; }

                            if (eventName === 'progress') {
                                if (parsed.phase === 'cached') {
                                    currentStep = 4;
                                    currentPct = 95;
                                    estimatedTotalSec = 1;
                                    currentCountText = `${parsed.count} Cards (Cached)`;
                                    currentPageText = 'Instant Cache';
                                    currentStatus = parsed.message;
                                } else if (parsed.phase === 'manifest') {
                                    currentStep = 2;
                                    currentPct = Math.max(currentPct, parsed.pct || 15);
                                    if (parsed.estRemainingMs) estimatedTotalSec = Math.round(parsed.estRemainingMs / 1000);
                                    currentCountText = `Found ${parsed.count} records`;
                                    currentPageText = `1 / ${parsed.totalPages} Pages`;
                                    currentStatus = parsed.message;
                                } else if (parsed.phase === 'fetching') {
                                    currentStep = 2;
                                    currentPct = Math.max(currentPct, parsed.pct || 40);
                                    if (parsed.estRemainingMs) estimatedTotalSec = Math.max(2, Math.round((Date.now() - startTime) / 1000) + Math.round(parsed.estRemainingMs / 1000));
                                    currentCountText = `${(parsed.fetched || 0).toLocaleString()} / ${(parsed.count || 0).toLocaleString()} Records`;
                                    currentPageText = `Page ${parsed.page || 0} / ${parsed.totalPages || 0}`;
                                    currentStatus = parsed.message;
                                } else if (parsed.phase === 'pricing') {
                                    currentStep = 3;
                                    currentPct = Math.max(currentPct, 88);
                                    currentStatus = parsed.message;
                                } else if (parsed.phase === 'complete') {
                                    currentStep = 4;
                                    currentPct = 100;
                                    currentStatus = parsed.message;
                                }

                                const elapsedNow = Math.round((Date.now() - startTime) / 1000);
                                const estRemainingNow = Math.max(0, Math.round(estimatedTotalSec - elapsedNow));
                                updateCollectionProgressUI({
                                    status: currentStatus,
                                    pct: currentPct,
                                    countText: currentCountText,
                                    pageText: currentPageText,
                                    elapsedSec: elapsedNow,
                                    estRemainingSec: estRemainingNow,
                                    step: currentStep
                                });
                            } else if (eventName === 'result') {
                                finalData = parsed;
                            } else if (eventName === 'error') {
                                throw new Error(parsed.error || 'Server error loading collection stream');
                            }
                        }
                    }
                } else if (contentType.includes('application/json')) {
                    // Fallback to regular JSON parsing
                    finalData = await response.json();
                } else {
                    const rawText = await response.text();
                    try {
                        finalData = JSON.parse(rawText);
                    } catch (e) {
                        throw new Error("Unable to parse server response. Please retry.");
                    }
                }

                if (!finalData) {
                    throw new Error("No collection data was returned.");
                }

                clearInterval(tickerInterval);
                const totalElapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));

                updateCollectionProgressUI({
                    title: "Collection Loaded!",
                    status: "Rendering your collection valuation, staples, and deck analytics...",
                    badge: "Complete",
                    pct: 100,
                    countText: `${finalData.summary?.totalCopies || finalData.collection?.length || 0} Cards`,
                    pageText: "Done",
                    elapsedSec: totalElapsedSec,
                    estRemainingSec: 0,
                    step: 4
                });

                await new Promise(r => setTimeout(r, 350));

                cachedInsightsData = finalData;
                try {
                    await AppStorage.saveInsights(finalData);
                } catch (saveErr) {
                    console.warn("Could not persist insights cache:", saveErr);
                }
                renderCollectionInsights(finalData);
            } catch (err) {
                clearInterval(tickerInterval);
                alert(`Could not generate Collection Insights: ${err.message}`);
                document.getElementById('collectionInsightsEmpty').style.display = 'block';
            } finally {
                clearInterval(tickerInterval);
                document.getElementById('collectionInsightsLoading').style.display = 'none';
            }
        }

        function resolveCardColorsClient(item) {
            if (!item) return [];
            const cardInfo = item.card || item || {};
            const oracleData = cardInfo.oracleCard || cardInfo;

            const colorMap = {
                w: 'W', white: 'W',
                u: 'U', blue: 'U',
                b: 'B', black: 'B',
                r: 'R', red: 'R',
                g: 'G', green: 'G'
            };

            function parseCandidate(cand) {
                if (!cand) return [];
                const result = new Set();
                if (Array.isArray(cand)) {
                    for (const c of cand) {
                        if (!c) continue;
                        const str = String(c).trim().toLowerCase();
                        if (colorMap[str]) {
                            result.add(colorMap[str]);
                        } else if (/^[wubrg]+$/i.test(str)) {
                            for (const ch of str.toUpperCase()) {
                                if (['W','U','B','R','G'].includes(ch)) result.add(ch);
                            }
                        }
                    }
                } else if (typeof cand === 'string') {
                    const clean = cand.replace(/[{}]/g, ' ').trim();
                    const parts = clean.split(/[,/| \s]+/).filter(Boolean);
                    for (const p of parts) {
                        const low = p.trim().toLowerCase();
                        if (colorMap[low]) {
                            result.add(colorMap[low]);
                        } else if (/^[wubrg]+$/i.test(low)) {
                            for (const ch of low.toUpperCase()) {
                                if (['W','U','B','R','G'].includes(ch)) result.add(ch);
                            }
                        }
                    }
                }
                return Array.from(result);
            }

            const candidates = [
                oracleData.colors,
                cardInfo.colors,
                item.colors,
                oracleData.colorIdentity,
                oracleData.color_identity,
                cardInfo.colorIdentity,
                cardInfo.color_identity,
                item.colorIdentity,
                item.color_identity
            ];

            for (const cand of candidates) {
                const parsed = parseCandidate(cand);
                if (parsed.length > 0) return parsed;
            }

            // Fallback: extract from mana cost for non-lands
            const typeLine = (
                oracleData.type_line ||
                oracleData.typeLine ||
                cardInfo.type_line ||
                cardInfo.typeLine ||
                item.type_line ||
                item.typeLine ||
                item.type ||
                (oracleData.types ? [...(oracleData.superTypes || []), ...(oracleData.types || [])].join(' ') : '') ||
                ''
            ).toLowerCase();

            if (!typeLine.includes('land')) {
                const manaCost = (
                    oracleData.manaCost ||
                    oracleData.mana_cost ||
                    cardInfo.manaCost ||
                    cardInfo.mana_cost ||
                    item.manaCost ||
                    item.mana_cost ||
                    ''
                ).toString();
                if (manaCost) {
                    const matches = manaCost.match(/[WUBRG]/gi);
                    if (matches) {
                        const set = new Set();
                        for (const m of matches) {
                            const up = m.toUpperCase();
                            if (['W','U','B','R','G'].includes(up)) set.add(up);
                        }
                        if (set.size > 0) return Array.from(set);
                    }
                }
            }

            return [];
        }

        function renderCollectionInsights(data) {
            if (!data || !data.summary) return;
            const { summary, crownJewels, colorDistribution, typeDistribution, rarityDistribution, priceBrackets, staples } = data;

            document.getElementById('collectionInsightsEmpty').style.display = 'none';
            document.getElementById('collectionInsightsLoading').style.display = 'none';
            const dashEl = document.getElementById('collectionInsightsDashboard');
            dashEl.style.display = 'block';

            // Facts Grid - update based on active global market
            const curr = getMarketCurrency();
            const primaryTotal = currentMarket === 'cardmarket' ? summary.totalValueEur : summary.totalValueUsd;
            const primaryValEl = document.getElementById('factTotalValuePrimary');
            if (primaryValEl) {
                primaryValEl.textContent = `${curr}${primaryTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            }
            const activeMarketEl = document.getElementById('factActiveMarketName');
            if (activeMarketEl) {
                activeMarketEl.textContent = getMarketDisplayName();
            }

            const uniqueCardsEl = document.getElementById('factUniqueCards');
            if (uniqueCardsEl) {
                uniqueCardsEl.textContent = summary.uniqueCards.toLocaleString();
                if (summary.uniquePrintings) {
                    uniqueCardsEl.title = `${summary.uniqueCards.toLocaleString()} unique cards across ${summary.uniquePrintings.toLocaleString()} unique printings`;
                }
            }
            const totalCopiesEl = document.getElementById('factTotalCopies');
            if (totalCopiesEl) {
                totalCopiesEl.textContent = summary.totalCopies.toLocaleString();
                if (summary.totalRecords) {
                    totalCopiesEl.title = `${summary.totalCopies.toLocaleString()} total cards across ${summary.totalRecords.toLocaleString()} collection records`;
                }
            }
            document.getElementById('factAvailableCopies').textContent = summary.availableCopies.toLocaleString();
            document.getElementById('factStaplesOwned').textContent = `${summary.ownedStaplesCount} / ${summary.totalStaplesTracked}`;

            // 1. Crown Jewels
            const jewelsContainer = document.getElementById('crownJewelsGrid');
            jewelsContainer.innerHTML = '';
            if (Array.isArray(crownJewels) && crownJewels.length > 0) {
                // Sort jewels dynamically based on the active market valuation for the card's specific finish and select top 12
                const sortedJewels = [...crownJewels].sort((a, b) => {
                    const priceA = getCardMarketNumericPrice(a.prices, a.finish) || (currentMarket === 'cardmarket' ? (a.priceEur || 0) : (a.priceUsd || 0));
                    const priceB = getCardMarketNumericPrice(b.prices, b.finish) || (currentMarket === 'cardmarket' ? (b.priceEur || 0) : (b.priceUsd || 0));
                    return priceB - priceA;
                }).slice(0, 12);

                sortedJewels.forEach(c => {
                    const cardDiv = document.createElement('div');
                    cardDiv.className = 'crown-jewel-card';

                    const finish = c.finish || 'Normal';
                    const unitPrice = getCardMarketNumericPrice(c.prices, finish) || (currentMarket === 'cardmarket' ? (c.priceEur || 0) : (c.priceUsd || 0));
                    const itemTotal = unitPrice * (c.quantity || 1);

                    const thumb = document.createElement('img');
                    thumb.className = 'crown-jewel-thumb';
                    thumb.src = safeHttpUrlLocal(c.imageUrl, 'https://cards.scryfall.io/back.png');
                    thumb.alt = c.name;
                    thumb.loading = 'lazy';
                    thumb.onclick = (e) => openInScryfall(c.name, e);
                    bindImageHover(thumb, c.name, c.imageUrl);

                    const nameRow = document.createElement('div');
                    nameRow.style.fontWeight = '700';
                    nameRow.style.fontSize = '0.95rem';
                    nameRow.style.overflow = 'hidden';
                    nameRow.style.textOverflow = 'ellipsis';
                    nameRow.style.whiteSpace = 'nowrap';
                    nameRow.textContent = c.name;
                    nameRow.title = `${c.name} (Click for Scryfall)`;
                    nameRow.style.cursor = 'pointer';
                    nameRow.onclick = (e) => openInScryfall(c.name, e);

                    const metaRow = document.createElement('div');
                    metaRow.style.display = 'flex';
                    metaRow.style.justifyContent = 'space-between';
                    metaRow.style.alignItems = 'center';
                    metaRow.style.fontSize = '0.8rem';
                    metaRow.style.flexWrap = 'wrap';
                    metaRow.style.gap = '0.25rem';

                    const safeRarity = escapeHtml(c.rarity || '');
                    const safeRarityClass = String(c.rarity || '').replace(/[^a-zA-Z0-9_-]/g, '');
                    const rarityBadge = `<span class="badge badge-${safeRarityClass}">${safeRarity.toUpperCase()}</span>`;
                    const setBadge = c.setCode ? `<span class="badge badge-code">${escapeHtml(c.setCode)}${c.collectorNumber ? ` #${escapeHtml(c.collectorNumber)}` : ''}</span>` : '';
                    const finishBadge = renderFinishBadge(finish);
                    const priceBadge = `<span style="font-weight: 800; color: #34d399; font-size: 1rem;">${escapeHtml(curr)}${unitPrice.toFixed(2)}</span>`;

                    metaRow.innerHTML = `<div style="display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap;">${rarityBadge} ${setBadge} ${finishBadge}</div>${priceBadge}`;

                    const copiesRow = document.createElement('div');
                    copiesRow.style.fontSize = '0.78rem';
                    copiesRow.style.color = 'var(--text-muted)';
                    copiesRow.style.display = 'flex';
                    copiesRow.style.justifyContent = 'space-between';
                    copiesRow.style.alignItems = 'center';
                    copiesRow.innerHTML = `<span>Owned: <strong>${c.quantity}x</strong></span> <span>Total: ${curr}${itemTotal.toFixed(2)}</span>`;

                    const actionRow = document.createElement('div');
                    actionRow.style.display = 'flex';
                    actionRow.style.justifyContent = 'flex-end';
                    actionRow.style.marginTop = '0.2rem';
                    const tradeBtn = document.createElement('button');
                    tradeBtn.type = 'button';
                    tradeBtn.className = 'binder-quick-btn have-btn';
                    tradeBtn.style.padding = '0.2rem 0.6rem';
                    tradeBtn.style.fontSize = '0.74rem';
                    tradeBtn.innerHTML = '+ Trade';
                    tradeBtn.onclick = (e) => {
                        e.stopPropagation();
                        addToTradeBinder({
                            name: c.name,
                            setCode: c.setCode || '',
                            collectorNumber: c.collectorNumber || '',
                            finish: c.finish || 'Normal',
                            isFoil: Boolean(c.isFoil),
                            priceUsd: c.priceUsd || 0,
                            imageUrl: c.imageUrl || '',
                            prices: c.prices || null,
                            type: 'have'
                        });
                    };
                    actionRow.appendChild(tradeBtn);

                    cardDiv.appendChild(thumb);
                    cardDiv.appendChild(nameRow);
                    cardDiv.appendChild(metaRow);
                    cardDiv.appendChild(copiesRow);
                    cardDiv.appendChild(actionRow);
                    jewelsContainer.appendChild(cardDiv);
                });
            } else {
                jewelsContainer.innerHTML = '<div style="color: var(--text-muted); font-size: 0.9rem; padding: 1rem 0;">No high-value cards detected or prices still syncing.</div>';
            }

            // 2. Color Distribution
            const colorContainer = document.getElementById('colorDistContainer');
            colorContainer.innerHTML = '';
            const colorTheme = {
                W: { color: '#fef08a', label: 'White' },
                U: { color: '#60a5fa', label: 'Blue' },
                B: { color: '#94a3b8', label: 'Black' },
                R: { color: '#f87171', label: 'Red' },
                G: { color: '#4ade80', label: 'Green' },
                multi: { color: '#fbbf24', label: 'Multicolor' },
                colorless: { color: '#cbd5e1', label: 'Colorless' },
                land: { color: '#a78bfa', label: 'Lands' }
            };

            // If backend returned zero mono-colored cards (or no cards) while a collection exists, synthesize from available collection cards
            let effectiveColorDist = colorDistribution || {};
            const monoCopies = ['W', 'U', 'B', 'R', 'G'].reduce((sum, c) => sum + (effectiveColorDist[c]?.copies || 0), 0);
            const totalCopiesCount = Object.values(effectiveColorDist).reduce((sum, it) => sum + (it.copies || 0), 0);
            const hasCollectionCards = (data.collection && data.collection.length > 0) || (currentCollectionData && currentCollectionData.length > 0);
            const isInvalidDist = totalCopiesCount === 0 || (monoCopies === 0 && totalCopiesCount > 30);

            if (isInvalidDist && hasCollectionCards) {
                const pool = (data.collection && data.collection.length > 0) ? data.collection : currentCollectionData;
                const computed = {
                    W: { name: 'White', count: 0, copies: 0 },
                    U: { name: 'Blue', count: 0, copies: 0 },
                    B: { name: 'Black', count: 0, copies: 0 },
                    R: { name: 'Red', count: 0, copies: 0 },
                    G: { name: 'Green', count: 0, copies: 0 },
                    multi: { name: 'Multicolor', count: 0, copies: 0 },
                    colorless: { name: 'Colorless', count: 0, copies: 0 },
                    land: { name: 'Lands', count: 0, copies: 0 }
                };
                pool.forEach(card => {
                    const copies = Math.max(1, parseInt(card.quantity || card.owned || card.copies) || 1);
                    const t = (card.typeLine || card.type_line || card.type || '').toLowerCase();
                    const parsedColors = resolveCardColorsClient(card);
                    if (t.includes('land')) {
                        computed.land.count++;
                        computed.land.copies += copies;
                    } else if (parsedColors.length > 1) {
                        computed.multi.count++;
                        computed.multi.copies += copies;
                    } else if (parsedColors.length === 1 && computed[parsedColors[0]]) {
                        computed[parsedColors[0]].count++;
                        computed[parsedColors[0]].copies += copies;
                    } else {
                        computed.colorless.count++;
                        computed.colorless.copies += copies;
                    }
                });
                effectiveColorDist = computed;
            }

            const totalColorCards = Math.max(1, Object.values(effectiveColorDist).reduce((sum, item) => sum + (item.copies || 0), 0));
            for (const [key, item] of Object.entries(effectiveColorDist)) {
                const pct = ((item.copies / totalColorCards) * 100).toFixed(1);
                const theme = colorTheme[key] || { color: 'var(--primary)', label: item.name || key };
                const row = document.createElement('div');
                row.className = 'stat-dist-row';
                row.innerHTML = `
                    <span style="width: 85px; font-weight: 600;">${theme.label}</span>
                    <div class="stat-dist-track">
                        <div class="stat-dist-fill" style="width: ${pct}%; background-color: ${theme.color};"></div>
                    </div>
                    <span style="width: 75px; text-align: right; color: var(--text-muted);">${item.copies} <span style="font-size: 0.75rem;">(${pct}%)</span></span>
                `;
                colorContainer.appendChild(row);
            }

            // 3. Type Distribution
            const typeContainer = document.getElementById('typeDistContainer');
            typeContainer.innerHTML = '';
            const totalTypeCards = Math.max(1, Object.values(typeDistribution || {}).reduce((sum, item) => sum + (item.copies || 0), 0));
            for (const [key, item] of Object.entries(typeDistribution || {})) {
                if (item.copies === 0) continue;
                const pct = ((item.copies / totalTypeCards) * 100).toFixed(1);
                const row = document.createElement('div');
                row.className = 'stat-dist-row';
                row.innerHTML = `
                    <span style="width: 95px; font-weight: 600;">${item.name}</span>
                    <div class="stat-dist-track">
                        <div class="stat-dist-fill" style="width: ${pct}%; background-color: var(--primary);"></div>
                    </div>
                    <span style="width: 75px; text-align: right; color: var(--text-muted);">${item.copies} <span style="font-size: 0.75rem;">(${pct}%)</span></span>
                `;
                typeContainer.appendChild(row);
            }

            // 4. Rarity Distribution
            const rarityContainer = document.getElementById('rarityDistContainer');
            rarityContainer.innerHTML = '';
            const rarityColors = {
                mythic: 'var(--rarity-mythic)',
                rare: 'var(--rarity-rare)',
                uncommon: 'var(--rarity-uncommon)',
                common: 'var(--rarity-common)'
            };
            const totalRarityCopies = Math.max(1, Object.values(rarityDistribution || {}).reduce((sum, item) => sum + (item.copies || 0), 0));
            for (const [key, item] of Object.entries(rarityDistribution || {})) {
                const pct = ((item.copies / totalRarityCopies) * 100).toFixed(1);
                const col = rarityColors[key] || 'var(--primary)';
                const row = document.createElement('div');
                row.className = 'stat-dist-row';
                row.innerHTML = `
                    <span style="width: 85px; font-weight: 700; text-transform: capitalize;">${key}</span>
                    <div class="stat-dist-track">
                        <div class="stat-dist-fill" style="width: ${pct}%; background-color: ${col};"></div>
                    </div>
                    <span style="width: 105px; text-align: right; color: var(--text-muted);">${item.copies} <span style="font-size: 0.75rem; color: #34d399;">($${(item.valueUsd || 0).toFixed(0)})</span></span>
                `;
                rarityContainer.appendChild(row);
            }

            // 5. Price Brackets
            const priceContainer = document.getElementById('priceTierContainer');
            priceContainer.innerHTML = '';
            const totalPricedCopies = Math.max(1, Object.values(priceBrackets || {}).reduce((sum, item) => sum + (item.copies || 0), 0));
            for (const [key, item] of Object.entries(priceBrackets || {})) {
                const pct = ((item.copies / totalPricedCopies) * 100).toFixed(1);
                const row = document.createElement('div');
                row.className = 'stat-dist-row';
                row.innerHTML = `
                    <span style="width: 75px; font-weight: 600;">${item.label}</span>
                    <div class="stat-dist-track">
                        <div class="stat-dist-fill" style="width: ${pct}%; background-color: #38bdf8;"></div>
                    </div>
                    <span style="width: 75px; text-align: right; color: var(--text-muted);">${item.copies} <span style="font-size: 0.75rem;">(${pct}%)</span></span>
                `;
                priceContainer.appendChild(row);
            }

            // 6. Staples Radar
            const staplesContainer = document.getElementById('staplesGrid');
            staplesContainer.innerHTML = '';
            if (Array.isArray(staples)) {
                staples.forEach(s => {
                    const itemDiv = document.createElement('div');
                    itemDiv.className = `staple-item ${s.isOwned ? 'owned' : 'missing'}`;
                    itemDiv.innerHTML = `
                        <div style="min-width: 0; display: flex; align-items: center; gap: 0.4rem;">
                            <span style="font-size: 1rem;">${s.isOwned ? '✅' : '❌'}</span>
                            <span style="font-weight: 600; font-size: 0.88rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(s.name)}</span>
                        </div>
                        <div style="text-align: right; white-space: nowrap; display: flex; align-items: center; gap: 0.35rem;">
                            ${s.isOwned ? `<span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #34d399; font-size: 0.75rem;">${Number(s.owned) || 0}x</span>` : `<span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #f87171; font-size: 0.75rem;">Missing</span>`}
                            <button type="button" class="binder-quick-btn ${s.isOwned ? 'have-btn' : 'want-btn'}" style="padding: 0.15rem 0.45rem; font-size: 0.72rem;" data-staple-name="${escapeHtml(s.name)}" data-staple-type="${s.isOwned ? 'have' : 'want'}">${s.isOwned ? '+ Have' : '+ Want'}</button>
                        </div>
                    `;
                    staplesContainer.appendChild(itemDiv);
                });
                delegateEventLocal(staplesContainer, 'click', '[data-staple-name]', (_, btn) => {
                    addToTradeBinder(btn.dataset.stapleName, '', 0, '', btn.dataset.stapleType);
                });
            }
        }

        // ==================== SCRYFALL DIRECT LINK & HOVER PREVIEW ====================
        let activeHoverCardName = null;
        const scryfallImageCache = new Map();

        function openInScryfall(cardName, event) {
            if (event) {
                event.stopPropagation();
                event.preventDefault();
            }
            const clean = (cardName || '').trim();
            if (!clean) return;
            const url = `https://scryfall.com/search?q=${encodeURIComponent('!"' + clean + '"')}`;
            window.open(url, '_blank', 'noopener,noreferrer');
        }

        function ensureScryfallHoverElement() {
            let tooltip = document.getElementById('scryfallHoverPreview');
            if (!tooltip) {
                tooltip = document.createElement('div');
                tooltip.id = 'scryfallHoverPreview';
                tooltip.innerHTML = `
                    <div id="scryfallHoverLoader">
                        <span class="spinner" style="width: 22px; height: 22px; border-width: 2.5px;"></span>
                        <span id="scryfallHoverCardTitle" style="font-weight: 600;">Loading preview...</span>
                    </div>
                    <img id="scryfallHoverImg" alt="Card Preview" />
                `;
                document.body.appendChild(tooltip);
            }
            return tooltip;
        }

        function showScryfallHover(cardName, e, directImgUrl) {
            if (!cardName) return;
            const cleanName = cardName.trim();
            activeHoverCardName = cleanName;

            const tooltip = ensureScryfallHoverElement();
            const loader = document.getElementById('scryfallHoverLoader');
            const img = document.getElementById('scryfallHoverImg');

            tooltip.style.display = 'block';
            tooltip.style.opacity = '1';
            positionScryfallHover(e);

            if (scryfallImageCache.has(cleanName)) {
                img.src = scryfallImageCache.get(cleanName);
                img.style.display = 'block';
                if (loader) loader.style.display = 'none';
                return;
            }

            if (loader) {
                loader.style.display = 'flex';
                loader.innerHTML = `
                    <span class="spinner" style="width: 22px; height: 22px; border-width: 2.5px;"></span>
                    <span style="font-weight: 700; font-size: 0.88rem; color: #f1f5f9;">${escapeHtml(cleanName)}</span>
                `;
            }
            img.style.display = 'none';

            const primaryUrl = directImgUrl || `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(cleanName)}&format=image`;
            const fallbackUrl = `https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(cleanName)}&format=image`;

            const imgObj = new Image();
            imgObj.onload = () => {
                scryfallImageCache.set(cleanName, imgObj.src);
                if (activeHoverCardName === cleanName) {
                    img.src = imgObj.src;
                    img.style.display = 'block';
                    if (loader) loader.style.display = 'none';
                    if (e) positionScryfallHover(e);
                }
            };
            imgObj.onerror = () => {
                const fallbackObj = new Image();
                fallbackObj.onload = () => {
                    scryfallImageCache.set(cleanName, fallbackObj.src);
                    if (activeHoverCardName === cleanName) {
                        img.src = fallbackObj.src;
                        img.style.display = 'block';
                        if (loader) loader.style.display = 'none';
                        if (e) positionScryfallHover(e);
                    }
                };
                fallbackObj.onerror = () => {
                    if (activeHoverCardName === cleanName && loader) {
                        loader.innerHTML = `<span>🃏 ${escapeHtml(cleanName)}</span><span style="font-size: 0.74rem; color: #f87171;">Preview not available</span>`;
                    }
                };
                fallbackObj.src = fallbackUrl;
            };
            imgObj.src = primaryUrl;
        }

        function positionScryfallHover(e) {
            const tooltip = document.getElementById('scryfallHoverPreview');
            if (!tooltip || tooltip.style.display === 'none') return;

            const width = 240;
            const height = 335;
            const offset = 18;

            let clientX = (e && typeof e.clientX === 'number') ? e.clientX : window.innerWidth / 2;
            let clientY = (e && typeof e.clientY === 'number') ? e.clientY : window.innerHeight / 2;

            let x = clientX + offset;
            let y = clientY - (height / 2);

            if (x + width + offset > window.innerWidth) {
                x = clientX - width - offset;
            }

            if (y < 15) y = 15;
            if (y + height + 15 > window.innerHeight) {
                y = window.innerHeight - height - 15;
            }

            tooltip.style.left = `${Math.max(10, x)}px`;
            tooltip.style.top = `${Math.max(10, y)}px`;
        }

        function hideScryfallHover() {
            activeHoverCardName = null;
            const tooltip = document.getElementById('scryfallHoverPreview');
            if (tooltip) {
                tooltip.style.display = 'none';
                tooltip.style.opacity = '0';
            }
        }

        function bindImageHover(element, cardName, directImgUrl) {
            if (!element || !cardName) return;
            const cleanName = cardName.trim();
            element.style.cursor = 'pointer';

            element.addEventListener('mouseenter', (e) => {
                showScryfallHover(cleanName, e, directImgUrl);
            });
            element.addEventListener('mousemove', (e) => {
                positionScryfallHover(e);
            });
            element.addEventListener('mouseleave', () => {
                hideScryfallHover();
            });
        }

        function bindHoverName(element, cardName, directImgUrl) {
            if (!element || !cardName) return;
            if (!element._hoverBound) {
                element._hoverBound = true;
                bindImageHover(element, cardName, directImgUrl);
            }
            if (window.event && (window.event.type === 'mouseenter' || window.event.type === 'mouseover')) {
                showScryfallHover(cardName, window.event, directImgUrl);
            }
        }

        // ==================== DECK COMPARATOR LOGIC ====================

        function sanitizeDeckInput(raw) {
            if (!raw) return null;
            let s = String(raw).trim();
            if (!s) return null;

            let platform = 'archidekt';
            let id = s;

            // Check for Moxfield URL
            const moxfieldMatch = s.match(/(?:moxfield\.com\/decks\/)([a-zA-Z0-9_-]+)/i);
            // Check for Archidekt URL
            const archidektMatch = s.match(/(?:archidekt\.com\/(?:api\/)?decks\/)(\d+)/i);
            // Check for prefix syntax
            const prefixMatch = s.match(/^(archidekt|moxfield):(.+)$/i);

            if (prefixMatch) {
                platform = prefixMatch[1].toLowerCase();
                id = prefixMatch[2].trim();
                if (platform === 'archidekt') {
                    const num = id.match(/\d+/);
                    id = num ? num[0] : id;
                } else {
                    id = id.split('/')[0].split('?')[0].split('#')[0];
                }
            } else if (moxfieldMatch) {
                platform = 'moxfield';
                id = moxfieldMatch[1];
            } else if (archidektMatch) {
                platform = 'archidekt';
                id = archidektMatch[1];
            } else {
                id = s.split('/')[0].split('?')[0].split('#')[0].trim();
                if (/^\d+$/.test(id)) {
                    platform = 'archidekt';
                } else {
                    platform = 'moxfield';
                }
            }

            if (!id) return null;
            return `${platform}:${id}`;
        }

        const deckNameQueue = [];
        let isProcessingDeckNameQueue = false;

        async function processDeckNameQueue() {
            if (isProcessingDeckNameQueue) return;
            isProcessingDeckNameQueue = true;

            while (deckNameQueue.length > 0) {
                const compositeKey = deckNameQueue.shift();
                try {
                    const [platform, rawId] = compositeKey.includes(':') ? compositeKey.split(':') : ['archidekt', compositeKey];
                    const authHeaders = await getProtectedAuthHeaders({ 'Accept': 'application/json' });
                    const res = await fetch(`/getDeckName?id=${encodeURIComponent(rawId)}&platform=${encodeURIComponent(platform)}`, {
                        headers: authHeaders
                    });
                    if (res.ok) {
                        const data = await res.json();
                        if (data.name && deckNames[compositeKey] !== data.name) {
                            deckNames[compositeKey] = data.name;
                            localStorage.setItem('archidekt_deckNames', JSON.stringify(deckNames));
                            renderDeckChips();
                        }
                    }
                } catch (e) {
                    console.warn(`Could not fetch name for deck ${compositeKey}`, e);
                }

                if (deckNameQueue.length > 0) {
                    await new Promise(r => setTimeout(r, 350));
                }
            }

            isProcessingDeckNameQueue = false;
        }

        function fetchDeckName(compositeKey) {
            // Check if name is already resolved in cache
            if (deckNames[compositeKey] && !deckNames[compositeKey].startsWith('Deck #') && !deckNames[compositeKey].startsWith('Moxfield (')) {
                return;
            }
            if (fetchedDecks.has(compositeKey)) return;
            fetchedDecks.add(compositeKey);
            deckNameQueue.push(compositeKey);
            processDeckNameQueue();
        }

        function addDeck() {
            const input = document.getElementById('deckInput');
            let val = input.value.trim();
            if (!val) return;

            // Split by commas, whitespace, or newlines
            const items = val.split(/[,\s\n]+/).map(s => s.trim()).filter(Boolean);
            let addedCount = 0;

            items.forEach(rawItem => {
                const compositeKey = sanitizeDeckInput(rawItem);
                if (compositeKey) {
                    activeDeckIds.add(compositeKey);
                    fetchDeckName(compositeKey);
                    addedCount++;
                }
            });

            input.value = '';
            renderDeckChips();
            saveDecksState();
            if (addedCount > 0) {
                showToast(`Added ${addedCount} deck${addedCount > 1 ? 's' : ''}!`);
                const bannerText = document.getElementById('comparisonCacheBannerText');
                if (bannerText && document.getElementById('resultsContainer')?.style.display !== 'none') {
                    bannerText.textContent = "Deck list changed — click 'Scan & Compare Decks' to update comparison.";
                }
            }
        }

        function removeDeck(id) {
            activeDeckIds.delete(id);
            customPastedDecks = customPastedDecks.filter(d => d.id !== id);
            renderDeckChips();
            saveDecksState();
            const bannerText = document.getElementById('comparisonCacheBannerText');
            if (bannerText && document.getElementById('resultsContainer')?.style.display !== 'none') {
                bannerText.textContent = "Deck list changed — click 'Scan & Compare Decks' to update comparison.";
            }
        }

        function togglePasteDeckForm() {
            const form = document.getElementById('pasteDeckForm');
            const isVisible = form.style.display !== 'none';
            form.style.display = isVisible ? 'none' : 'block';
            document.getElementById('togglePasteText').textContent = isVisible ? 'Or Paste Decklist Text (Moxfield / MTGO / Text list)' : 'Hide Paste Decklist';
            if (!isVisible) {
                form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                document.getElementById('customDeckName').focus();
            }
        }

        function saveCustomDeck() {
            const name = document.getElementById('customDeckName').value.trim() || 'Custom Deck';
            const text = document.getElementById('customDeckText').value.trim();
            if (!text) {
                alert('Please enter some cards in the decklist text area.');
                return;
            }

            const customId = `custom:${Date.now()}`;
            customPastedDecks.push({
                id: customId,
                name: name,
                text: text
            });
            activeDeckIds.add(customId);
            deckNames[customId] = name;

            document.getElementById('customDeckName').value = '';
            document.getElementById('customDeckText').value = '';
            togglePasteDeckForm();
            renderDeckChips();
            saveDecksState();
            showToast(`Added custom deck: "${name}"!`);
        }

        function renderDeckChips() {
            const container = document.getElementById('deckChips');
            if (!container) return;
            container.innerHTML = '';

            // Clean up any falsy or invalid IDs from activeDeckIds
            Array.from(activeDeckIds).forEach(id => {
                if (!id || (typeof id !== 'string' && typeof id !== 'number')) {
                    activeDeckIds.delete(id);
                }
            });

            activeDeckIds.forEach(id => {
                if (!id) return;
                const strId = String(id).trim();
                if (!strId) return;

                const chip = document.createElement('div');
                chip.className = 'chip';
                const [platform, rawId] = strId.includes(':') ? strId.split(':') : ['archidekt', strId];
                const platformIcon = platform === 'moxfield' ? '🟣' : (platform === 'custom' ? '📝' : '🟠');
                const defaultName = platform === 'moxfield' ? `Moxfield (${rawId})` : (platform === 'custom' ? 'Custom Deck' : `Deck #${rawId}`);
                const displayName = deckNames[strId] || deckNames[id] || defaultName;

                chip.innerHTML = `
                    <span>${platformIcon}</span>
                    <span class="chip-name" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</span>
                    <button type="button" data-remove-deck="${escapeHtml(strId)}" title="Remove Deck">&times;</button>
                `;
                container.appendChild(chip);
            });
            delegateEventLocal(container, 'click', '[data-remove-deck]', (_, btn) => {
                removeDeck(btn.dataset.removeDeck);
            });
        }

        function saveDecksState() {
            const remoteIds = Array.from(activeDeckIds).filter(id => id && !String(id).startsWith('custom:'));
            localStorage.setItem('archidekt_deckIds', remoteIds.join(','));
            localStorage.setItem('archidekt_customDecks', JSON.stringify(customPastedDecks));
            localStorage.setItem('archidekt_deckNames', JSON.stringify(deckNames));
            const collId = document.getElementById('collectionId')?.value.trim();
            if (collId) {
                localStorage.setItem('archidekt_collectionId', collId);
            }
            syncCollectionPrefsToCloud();
        }

        function toggleCollectionInputs() {
            const idInput = document.getElementById('collectionId');
            const csvInput = document.getElementById('csvUpload');
            const clearBtn = document.getElementById('clearCsvBtn');
            const statusBadge = document.getElementById('collectionStatusBadge');

            if (csvInput.files.length > 0) {
                idInput.disabled = true;
                idInput.style.opacity = '0.5';
                clearBtn.style.display = 'inline-flex';
                statusBadge.textContent = `📁 CSV: ${csvInput.files[0].name}`;
                cachedParsedCsv = null;
            } else if (idInput.value.trim().length > 0) {
                csvInput.disabled = true;
                csvInput.style.opacity = '0.5';
                clearBtn.style.display = 'none';
                statusBadge.textContent = `🌐 Collection: ${idInput.value.trim()}`;
            } else {
                idInput.disabled = false;
                idInput.style.opacity = '1';
                csvInput.disabled = false;
                csvInput.style.opacity = '1';
                clearBtn.style.display = 'none';
                statusBadge.textContent = '';
            }
        }

        function clearCsv() {
            document.getElementById('csvUpload').value = '';
            cachedParsedCsv = null;
            toggleCollectionInputs();
        }

        async function readCSVFile(file) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = (e) => resolve(e.target.result);
                reader.onerror = (e) => reject(new Error("Failed to read CSV file"));
                reader.readAsText(file);
            });
        }

        function parseCSVLine(text) {
            const result = [];
            let cur = '';
            let inQuotes = false;
            for (let i = 0; i < text.length; i++) {
                const c = text[i];
                if (c === '"') {
                    if (inQuotes && text[i + 1] === '"') {
                        cur += '"';
                        i++;
                    } else {
                        inQuotes = !inQuotes;
                    }
                } else if (c === ',' && !inQuotes) {
                    result.push(cur.trim());
                    cur = '';
                } else {
                    cur += c;
                }
            }
            result.push(cur.trim());
            return result;
        }

        function parseCSV(csvText) {
            const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
            if (lines.length < 2) throw new Error("CSV file is empty or invalid.");

            const headers = parseCSVLine(lines[0]).map(h => h.toLowerCase().replace(/^"|"$/g, '').trim());
            
            // Name: Support Archidekt, Moxfield, ManaBox ("Name"), Delver Lens ("Card Name"), Dragon Shield ("Card Name"), TCGplayer ("Product Name")
            let nameIdx = headers.findIndex(h => h === 'name' || h === 'card name' || h === 'card' || h === 'product name' || h === 'simple name');
            if (nameIdx === -1) nameIdx = headers.findIndex(h => h.includes('name') || h === 'card');
            if (nameIdx === -1) throw new Error("Could not find a 'Name' column in the CSV.");

            // Quantity: Support Count, Qty, Amount, Quantity, Dragon Shield ("Trade Quantity" fallback)
            let qtyIdx = headers.findIndex(h => h === 'quantity' || h === 'count' || h === 'qty' || h === 'amount');
            if (qtyIdx === -1) qtyIdx = headers.findIndex(h => h.includes('quantity') || h.includes('count') || h.includes('qty'));

            // Set / Edition: Support Set Code, Edition Code, Expansion Code, Set Name, Folder Name
            let setIdx = headers.findIndex(h => h === 'set code' || h === 'edition code' || h === 'expansion code' || h === 'setcode' || h === 'set' || h === 'edition' || h === 'expansion' || h === 'folder name');
            if (setIdx === -1) setIdx = headers.findIndex(h => h.includes('set') || h.includes('edition') || h.includes('expansion'));

            // Collector / Card Number: Support Collector Number, Card Number, Number, Card #, Collector's Number
            let numIdx = headers.findIndex(h => h === 'collector number' || h === "collector's number" || h === 'card number' || h === 'number' || h === 'num' || h === 'card #' || h === 'card#');
            if (numIdx === -1) numIdx = headers.findIndex(h => h.includes('collector') || h.includes('number'));

            // Foil / Finish: Support Foil, Finish, Modifier, Printing
            let finishIdx = headers.findIndex(h => h === 'finish' || h === 'modifier' || h === 'foil' || h === 'printing');
            if (finishIdx === -1) finishIdx = headers.findIndex(h => h.includes('finish') || h.includes('modifier') || h.includes('foil') || h.includes('printing'));

            // Condition & Rarity (ManaBox, Delver Lens, Dragon Shield, TCGplayer)
            let conditionIdx = headers.findIndex(h => h === 'condition' || h.includes('condition'));
            let rarityIdx = headers.findIndex(h => h === 'rarity' || h.includes('rarity'));

            let colorIdx = headers.findIndex(h => h === 'color' || h === 'colors' || h === 'color identity' || h === 'coloridentity' || h === 'color_identity');
            if (colorIdx === -1) colorIdx = headers.findIndex(h => h.includes('color'));

            let typeIdx = headers.findIndex(h => h === 'type' || h === 'type line' || h === 'typeline' || h === 'type_line');
            if (typeIdx === -1) typeIdx = headers.findIndex(h => h.includes('type'));

            let manaIdx = headers.findIndex(h => h === 'mana cost' || h === 'mana_cost' || h === 'manacost' || h === 'cost');
            if (manaIdx === -1) manaIdx = headers.findIndex(h => h.includes('mana') && h.includes('cost'));

            let inDecksIdx = headers.findIndex(h => 
                h === 'in decks' || h === 'in_decks' || h === 'indecks' || 
                h === 'in deck' || h === 'in_deck' || h === 'indeck' || 
                h === 'decks' || h === 'deck' || h === 'used in decks' || h.includes('in deck')
            );

            const data = [];
            for (let i = 1; i < lines.length; i++) {
                const values = parseCSVLine(lines[i]);
                const name = values[nameIdx]?.replace(/^"|"$/g, '').trim();
                const qty = qtyIdx !== -1 ? parseInt(values[qtyIdx]?.replace(/^"|"$/g, '').trim()) : 1;
                const set = setIdx !== -1 ? values[setIdx]?.replace(/^"|"$/g, '').trim().toLowerCase() : '';
                const collectorNumber = numIdx !== -1 ? values[numIdx]?.replace(/^"|"$/g, '').trim() : '';
                let finishVal = finishIdx !== -1 ? values[finishIdx]?.replace(/^"|"$/g, '').trim() : 'Normal';
                let isFoil = false;
                if (finishVal) {
                    const fLow = finishVal.toLowerCase();
                    if (fLow === 'true' || fLow === 'foil' || fLow === 'yes' || fLow === '1') {
                        finishVal = 'Foil';
                        isFoil = true;
                    } else if (fLow.includes('surge')) {
                        finishVal = 'Surge Foil';
                        isFoil = true;
                    } else if (fLow.includes('etched')) {
                        finishVal = 'Etched';
                        isFoil = true;
                    } else if (fLow.includes('textured')) {
                        finishVal = 'Textured Foil';
                        isFoil = true;
                    } else if (fLow === 'false' || fLow === 'no' || fLow === '0' || fLow === 'normal' || fLow === 'non-foil') {
                        finishVal = 'Normal';
                        isFoil = false;
                    }
                } else {
                    finishVal = 'Normal';
                }

                let inDecksVal = 0;
                if (inDecksIdx !== -1) {
                    const rawInDecks = values[inDecksIdx]?.replace(/^"|"$/g, '').trim() || '';
                    const numParsed = parseInt(rawInDecks, 10);
                    if (!isNaN(numParsed)) {
                        inDecksVal = Math.max(0, numParsed);
                    } else if (rawInDecks.length > 0) {
                        const deckList = rawInDecks.split(/[,;|]/).filter(s => s.trim().length > 0);
                        inDecksVal = deckList.length;
                    }
                }

                let rawColorsVal = colorIdx !== -1 ? (values[colorIdx]?.replace(/^"|"$/g, '').trim() || '') : '';
                let rawTypeVal = typeIdx !== -1 ? (values[typeIdx]?.replace(/^"|"$/g, '').trim() || '') : '';
                let rawManaVal = manaIdx !== -1 ? (values[manaIdx]?.replace(/^"|"$/g, '').trim() || '') : '';

                if (name) data.push({
                    name,
                    quantity: isNaN(qty) ? 1 : qty,
                    owned: isNaN(qty) ? 1 : qty,
                    inDecks: inDecksVal,
                    in_decks: inDecksVal,
                    set,
                    setCode: set.toUpperCase(),
                    collectorNumber,
                    collector_number: collectorNumber,
                    finish: finishVal,
                    modifier: finishVal,
                    isFoil,
                    foil: isFoil,
                    colors: rawColorsVal,
                    manaCost: rawManaVal,
                    mana_cost: rawManaVal,
                    typeLine: rawTypeVal,
                    type_line: rawTypeVal
                });
            }
            return data;
        }

        async function streamArchidektCollectionForComparator(collectionId) {
            let response = null;
            const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json', 'Accept': 'text/event-stream' });
            try {
                response = await fetch('/getCollectionInsights?stream=true', {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({ collectionId })
                });
            } catch (e) {
                console.warn("[STREAM] Primary route network error, falling back to direct Cloud Function:", e);
            }

            if (!response || !response.ok) {
                try {
                    response = await fetch(`${getFnUrlLocal('getCollectionInsights', 'https://us-central1-commander-challenge.cloudfunctions.net/getCollectionInsights')}?stream=true`, {
                        method: 'POST',
                        headers: authHeaders,
                        body: JSON.stringify({ collectionId })
                    });
                } catch (e) {
                    console.warn("[STREAM] Direct Cloud Function fetch failed:", e);
                }
            }

            if (!response || !response.ok) {
                let errMsg = response ? `Server status ${response.status}` : 'Network error';
                if (response && (response.status === 429 || response.status === 503)) {
                    errMsg = 'Archidekt rate limit (HTTP 429) reached. Please wait a moment or upload your collection CSV.';
                }
                throw new Error(errMsg);
            }

            const contentType = response.headers.get('content-type') || '';
            let finalData = null;

            if (contentType.includes('text/event-stream') && response.body) {
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    const blocks = buffer.split('\n\n');
                    buffer = blocks.pop();

                    for (const block of blocks) {
                        if (!block.trim()) continue;
                        const lines = block.split('\n');
                        let eventName = 'message';
                        let dataStr = '';

                        for (const line of lines) {
                            if (line.startsWith('event:')) eventName = line.substring(6).trim();
                            else if (line.startsWith('data:')) dataStr = line.substring(5).trim();
                        }

                        if (!dataStr) continue;
                        let parsed = null;
                        try { parsed = JSON.parse(dataStr); } catch (e) { continue; }

                        if (eventName === 'progress') {
                            const pct = Math.min(88, Math.max(5, parsed.pct || 10));
                            updateDeckCompareProgressUI({
                                title: `Retrieving Collection #${collectionId}...`,
                                status: parsed.message || `Downloading collection cards...`,
                                badge: 'Archidekt Sync',
                                pct: pct,
                                detailText: `Fetched ${parsed.fetched || 0} / ${parsed.count || '?'} cards (Page ${parsed.page || 1} of ${parsed.totalPages || '?'})`,
                                phaseText: 'Phase 1 / 4 (Collection Sync)',
                                step: 1
                            });
                        } else if (eventName === 'result') {
                            finalData = parsed;
                        } else if (eventName === 'error') {
                            throw new Error(parsed.error || 'Error streaming collection from Archidekt');
                        }
                    }
                }
            } else {
                finalData = await response.json();
            }

            const collCards = (finalData?.collection && Array.isArray(finalData.collection) && finalData.collection.length > 0)
                ? finalData.collection
                : ((finalData?.cachedCollectionData && Array.isArray(finalData.cachedCollectionData))
                    ? finalData.cachedCollectionData
                    : []);

            return collCards;
        }

        async function runComparison() {
            const deckInputEl = document.getElementById('deckInput');
            if (deckInputEl && deckInputEl.value.trim() !== '') addDeck();

            const deckIds = Array.from(activeDeckIds).filter(id => id && !String(id).startsWith('custom:')).join(',');
            let collectionId = (document.getElementById('collectionId')?.value || '').trim() || localStorage.getItem('archidekt_collectionId') || '';
            // Sanitize Archidekt collection ID if full URL was pasted
            const collMatch = collectionId.match(/(?:archidekt\.com\/(?:[a-z0-9_-]+\/)?collections?\/)(\d+)/i) || collectionId.match(/(\d+)/);
            if (collMatch) collectionId = collMatch[1];

            const csvInput = document.getElementById('csvUpload');
            const csvFile = csvInput && csvInput.files.length > 0 ? csvInput.files[0] : null;
            const includeSideboards = document.getElementById('includeSideboards')?.checked ?? true;
            const includeBasicLands = document.getElementById('includeBasicLands')?.checked ?? false;
            const btn = document.getElementById('compareBtn');
            const resultsContainer = document.getElementById('resultsContainer');

            // 1. Resolve collection data (prioritize active saved collection, in-memory cache, or storage)
            const meta = typeof getCollectionMetadata === 'function' ? getCollectionMetadata() : null;
            let collectionCsvData = cachedParsedCsv;

            // Check if user just selected a new CSV file without clicking upload yet
            if (csvFile && !collectionCsvData) {
                try {
                    const csvText = await readCSVFile(csvFile);
                    collectionCsvData = parseCSV(csvText);
                    cachedParsedCsv = collectionCsvData;
                    currentCollectionData = collectionCsvData;
                    AppStorage.saveCsv(collectionCsvData);
                    saveCollectionMetadata({
                        sourceType: 'csv',
                        fileName: csvFile.name || 'collection.csv',
                        cardCount: collectionCsvData.length,
                        updatedAt: Date.now()
                    });
                } catch (e) {
                    alert("Error parsing CSV: " + e.message);
                    return;
                }
            }

            // Check if collection cards are already cached in memory
            if (!collectionCsvData || collectionCsvData.length === 0) {
                if (Array.isArray(currentCollectionData) && currentCollectionData.length > 0) {
                    collectionCsvData = currentCollectionData;
                }
            }

            // Check if we can restore from IndexedDB/AppStorage using saved metadata or entered ID
            if (!collectionCsvData || collectionCsvData.length === 0) {
                const effectiveId = collectionId || (meta && meta.collectionId ? meta.collectionId : '');
                if (effectiveId) {
                    let stored = AppStorage.loadArchidektCollection(effectiveId);
                    if (!stored || stored.length === 0) {
                        stored = await AppStorage.loadArchidektCollectionAsync(effectiveId);
                    }
                    if (stored && stored.length > 0) {
                        currentCollectionData = stored;
                        collectionCsvData = stored;
                        if (typeof updateCollectionStatusBadge === 'function') updateCollectionStatusBadge();
                    }
                } else if (meta && meta.sourceType === 'csv') {
                    let storedCsv = AppStorage.loadCsv();
                    if (!storedCsv || storedCsv.length === 0) {
                        storedCsv = await AppStorage.loadCsvAsync();
                    }
                    if (storedCsv && storedCsv.length > 0) {
                        cachedParsedCsv = storedCsv;
                        currentCollectionData = storedCsv;
                        collectionCsvData = storedCsv;
                        if (typeof updateCollectionStatusBadge === 'function') updateCollectionStatusBadge();
                    }
                }
            }

            const compareWarningHint = document.getElementById('compareWarningHint');

            // Prerequisite 1: Saved Collection Required
            if (!collectionCsvData || collectionCsvData.length === 0) {
                if (collectionId) {
                    // User has entered an Archidekt ID but hasn't scanned yet: automatically scan & save now
                    await scanAndSaveArchidektCollection();
                    collectionCsvData = currentCollectionData;
                }
                
                if (!collectionCsvData || collectionCsvData.length === 0) {
                    if (compareWarningHint) {
                        compareWarningHint.style.display = 'block';
                        compareWarningHint.innerHTML = '⚠️ <strong>Step 1 required:</strong> Please scan or upload your collection first using the panel above before comparing decks.';
                    }
                    const collCard = document.getElementById('collectionSourceCard');
                    if (collCard) collCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    showToast("⚠️ Please scan or upload your collection in Step 1 first.");
                    return;
                }
            }
            if (compareWarningHint) compareWarningHint.style.display = 'none';

            // Prerequisite 2: Decks to Compare Required
            if (!deckIds && customPastedDecks.length === 0) {
                if (compareWarningHint) {
                    compareWarningHint.style.display = 'block';
                    compareWarningHint.innerHTML = '⚠️ <strong>Step 2 required:</strong> Please add at least one Archidekt deck URL or paste a decklist above.';
                }
                const deckInput = document.getElementById('deckInput');
                if (deckInput) deckInput.focus();
                showToast("⚠️ Please add at least one deck to compare.");
                return;
            }
            if (compareWarningHint) compareWarningHint.style.display = 'none';

            // Update URL to make it bookmarkable
            const params = new URLSearchParams(window.location.search);
            if (deckIds) params.set('deckIds', deckIds);
            params.set('includeSideboards', includeSideboards);
            params.set('includeBasicLands', includeBasicLands);

            if (collectionCsvData && !collectionId) {
                localStorage.removeItem('archidekt_collectionId');
                params.delete('collectionId');
            } else if (collectionId) {
                localStorage.setItem('archidekt_collectionId', collectionId);
                params.set('collectionId', collectionId);
            }

            window.history.replaceState({}, '', `${window.location.pathname}?${params}`);
            if (deckIds) localStorage.setItem('archidekt_deckIds', deckIds);
            localStorage.setItem('archidekt_includeSideboards', includeSideboards);
            localStorage.setItem('archidekt_includeBasicLands', includeBasicLands);

            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<span class="spinner"></span> Scanning & Comparing Decks...';
            }

            const factsCard = document.getElementById('factsCard');
            const decksOverviewCard = document.getElementById('decksOverviewCard');
            if (factsCard) factsCard.style.display = 'none';
            if (decksOverviewCard) decksOverviewCard.style.display = 'none';
            if (resultsContainer) resultsContainer.style.display = 'none';

            const dcLoadingCard = document.getElementById('deckCompareLoadingCard');
            if (dcLoadingCard) {
                dcLoadingCard.style.display = 'block';
                dcLoadingCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }

            const startTime = Date.now();
            let dcPct = 15;
            let dcStep = 1;
            let dcDetail = 'Contacting Archidekt API...';
            let dcPhase = 'Phase 1 / 4';

            updateDeckCompareProgressUI({
                title: 'Comparing Decks to Collection...',
                status: 'Connecting to Archidekt and retrieving deck card manifests...',
                badge: 'Scanning Decks',
                pct: dcPct,
                detailText: dcDetail,
                phaseText: dcPhase,
                elapsedSec: 0,
                step: 1
            });

            const dcTicker = setInterval(() => {
                const elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                if (elapsed >= 1 && elapsed < 3) {
                    dcPct = Math.min(48, dcPct + 6);
                    dcStep = 2;
                    dcDetail = 'Resolving collection inventory & owned counts...';
                    dcPhase = 'Phase 2 / 4';
                    updateDeckCompareProgressUI({
                        status: 'Validating collection inventory and available singles...',
                        badge: 'Inventory Check',
                        pct: dcPct,
                        detailText: dcDetail,
                        phaseText: dcPhase,
                        elapsedSec: elapsed,
                        step: dcStep
                    });
                } else if (elapsed >= 3 && elapsed < 5) {
                    dcPct = Math.min(78, dcPct + 4);
                    dcStep = 3;
                    dcDetail = 'Matching deck requirements vs available inventory...';
                    dcPhase = 'Phase 3 / 4';
                    updateDeckCompareProgressUI({
                        status: 'Calculating shared cards, commander legalities, and sideboards...',
                        badge: 'Cross-Referencing',
                        pct: dcPct,
                        detailText: dcDetail,
                        phaseText: dcPhase,
                        elapsedSec: elapsed,
                        step: dcStep
                    });
                } else if (elapsed >= 5) {
                    dcPct = Math.min(94, dcPct + 1.5);
                    dcStep = 4;
                    dcDetail = 'Finalizing missing deficits & deck statistics...';
                    dcPhase = 'Phase 4 / 4';
                    updateDeckCompareProgressUI({
                        status: 'Assembling deck overview & missing card calculations...',
                        badge: 'Finalizing Deficits',
                        pct: dcPct,
                        detailText: dcDetail,
                        phaseText: dcPhase,
                        elapsedSec: elapsed,
                        step: dcStep
                    });
                } else {
                    updateDeckCompareProgressUI({ elapsedSec: elapsed, pct: dcPct, step: dcStep });
                }
            }, 300);

            // For Archidekt collections (collectionId present), let the server read from its fast RTDB cache
            // instead of uploading thousands of enriched card objects (prevents 413 Payload Too Large & 504 timeouts).
            // For CSV collections (or fallback if Archidekt API fails), send a slimmed array of comparison fields.
            const buildSlimCollectionPayload = (cards) => (
                Array.isArray(cards) && cards.length > 0
                    ? cards.map(c => ({
                        name: c.name || c.card?.oracleCard?.name || c.card?.name || '',
                        quantity: Number(c.quantity || c.owned || c.count) || 1,
                        set: (c.set || c.setCode || '').toLowerCase(),
                        collectorNumber: String(c.collectorNumber || c.collector_number || c.number || '').trim(),
                        finish: c.finish || (c.isFoil || c.foil ? 'Foil' : 'Normal'),
                        isFoil: Boolean(c.isFoil || c.foil),
                        ...(Array.isArray(c.colors) && c.colors.length ? { colors: c.colors } : {}),
                        ...(c.typeLine ? { typeLine: c.typeLine } : {}),
                        ...(c.manaCost ? { manaCost: c.manaCost } : {}),
                        ...(c.isCommander ? { isCommander: true } : {}),
                        ...(c.edhrecRank ? { edhrecRank: c.edhrecRank } : {})
                    })).filter(c => c.name)
                    : null
            );

            const slimCollectionPayload = !collectionId ? buildSlimCollectionPayload(collectionCsvData) : null;

            const payload = {
                collectionId: collectionId || undefined,
                deckIds,
                customDecks: customPastedDecks,
                includeSideboards,
                includeBasicLands,
                ...(slimCollectionPayload ? { collectionData: slimCollectionPayload } : {}),
                sortCommanders: true
            };

            try {
                let response;
                const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json' });
                const compareFallbackUrl = getFnUrlLocal('compareDecks', 'https://comparedecks-v3miuc3wbq-uc.a.run.app');
                const postCompare = async (bodyPayload) => {
                    let res;
                    try {
                        res = await fetch('/compareDecks', {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify(bodyPayload)
                        });
                        if (!res.ok && res.status !== 400) {
                            throw new Error(`Hosting gateway returned status ${res.status}`);
                        }
                    } catch (gatewayErr) {
                        console.warn("Primary /compareDecks route failed, falling back directly to Cloud Run...", gatewayErr);
                        res = await fetch(compareFallbackUrl, {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify(bodyPayload)
                        });
                    }
                    let parsed;
                    try {
                        parsed = await res.json();
                    } catch (_) {
                        res = await fetch(compareFallbackUrl, {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify(bodyPayload)
                        });
                        parsed = await res.json();
                    }
                    return { res, parsed };
                };

                let { res: firstRes, parsed: data } = await postCompare(payload);
                response = firstRes;

                // If server-side Archidekt collection fetch failed (e.g. rate limit / 502) and we have local cards cached,
                // automatically retry using our slimmed local collection snapshot so comparison still succeeds.
                if ((!response.ok || data?.error) && collectionId && Array.isArray(collectionCsvData) && collectionCsvData.length > 0 && collectionCsvData.length <= 25000) {
                    const fallbackSlim = buildSlimCollectionPayload(collectionCsvData);
                    if (fallbackSlim && fallbackSlim.length > 0) {
                        console.warn("Server collection fetch failed; retrying compareDecks with cached local collection snapshot...");
                        const retryPayload = {
                            deckIds,
                            customDecks: customPastedDecks,
                            includeSideboards,
                            includeBasicLands,
                            collectionData: fallbackSlim,
                            sortCommanders: true
                        };
                        const retryResult = await postCompare(retryPayload);
                        response = retryResult.res;
                        data = retryResult.parsed;
                    }
                }

                if (!response.ok || data.error) {
                    throw new Error(data.error || `Server error (HTTP ${response.status})`);
                }

                clearInterval(dcTicker);
                const totalElapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                updateDeckCompareProgressUI({
                    title: 'Decks Compared Successfully!',
                    status: 'All decklists cross-referenced against collection inventory.',
                    badge: 'Scan Complete',
                    pct: 100,
                    detailText: 'Displaying deck overviews and card insights...',
                    phaseText: 'Finished',
                    elapsedSec: totalElapsed,
                    step: 5
                });
                await new Promise(r => setTimeout(r, 400));
                if (dcLoadingCard) dcLoadingCard.style.display = 'none';

                currentCollectionData = data.collection || [];
                currentDecksData = data.decks || [];
                currentDeckSummary = data.deckSummary || null;

                if (typeof renderDeckDashboard === 'function') renderDeckDashboard();
                if (typeof renderFacts === 'function') renderFacts();
                if (typeof populateDeckSelector === 'function') populateDeckSelector();
                if (typeof renderDeckCardsList === 'function') renderDeckCardsList();
                if (typeof renderList === 'function') renderList();
                if (typeof updateCrossDeckRecommendationsBadge === 'function') updateCrossDeckRecommendationsBadge();

                if (decksOverviewCard) {
                    decksOverviewCard.style.display = 'block';
                    decksOverviewCard.scrollIntoView({ behavior: 'smooth' });
                }
                if (factsCard) factsCard.style.display = 'block';
                if (resultsContainer) resultsContainer.style.display = 'block';

                // Save comparison results to cache for instant reload across page refreshes
                await AppStorage.saveComparison({
                    timestamp: Date.now(),
                    collectionId: collectionId || '',
                    deckIds: deckIds || '',
                    customDecks: customPastedDecks || [],
                    includeSideboards,
                    includeBasicLands,
                    data: {
                        collection: currentCollectionData,
                        decks: currentDecksData,
                        deckSummary: currentDeckSummary
                    }
                });
                hideCachedComparisonBanner();
            } catch (error) {
                clearInterval(dcTicker);
                if (dcLoadingCard) dcLoadingCard.style.display = 'none';
                console.error("runComparison error:", error);
                alert(`An error occurred: ${error.message}`);
            } finally {
                clearInterval(dcTicker);
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<span>Scan & Compare Decks</span>';
                }
            }
        }
        window.runComparison = runComparison;

        // ==================== RENDERING DECK DASHBOARD & CARDS ====================

        function renderDeckDashboard() {
            const grid = document.getElementById('deckCardsGrid');
            grid.innerHTML = '';

            const summaryBadge = document.getElementById('deckSummaryBadge');
            if (currentDeckSummary) {
                summaryBadge.textContent = `${currentDeckSummary.totalDecks} Decks • ${currentDeckSummary.totalCardsOwned}/${currentDeckSummary.totalCardsNeeded} Cards Owned • ${currentDeckSummary.avgPercentComplete}% Avg Complete`;
            }

            if (!currentDecksData || currentDecksData.length === 0) {
                grid.innerHTML = '<div style="color: var(--text-muted); padding: 1rem;">No deck breakdown data returned.</div>';
                return;
            }

            currentDecksData.forEach(deck => {
                const card = document.createElement('div');
                card.className = `deck-summary-card ${activeDeckViewId === deck.id ? 'active' : ''}`;
                card.id = `deckSummaryCard_${deck.id}`;
                card.onclick = () => {
                    selectDeckView(deck.id);
                    switchDeckResultsMode('deck');
                    document.getElementById('resultsContainer').scrollIntoView({ behavior: 'smooth' });
                };

                const platformTag = deck.platform === 'moxfield' ? 'MOXFIELD' : (deck.platform === 'custom' ? 'CUSTOM' : 'ARCHIDEKT');
                const platformIcon = deck.platform === 'moxfield' ? '🟣' : (deck.platform === 'custom' ? '📝' : '🟠');

                if (deck.error) {
                    const is429 = deck.error.includes('429') || deck.error.toLowerCase().includes('rate limit');
                    card.innerHTML = `
                        <div class="deck-card-title-row">
                            <div class="deck-card-name-wrapper">
                                <span>${platformIcon}</span>
                                <span class="deck-platform-badge">${platformTag}</span>
                                <span class="deck-card-title-text" title="${escapeHtml(deck.name)}">${escapeHtml(deck.name)}</span>
                            </div>
                        </div>
                        <div class="deck-error-notice" style="margin-top: 0.5rem; padding: 0.65rem 0.85rem; border-radius: 8px; background: var(--status-missing-bg); border: 1px solid var(--status-missing-border); font-size: 0.83rem;">
                            <div style="font-weight: 600; color: var(--status-missing);">⚠️ ${escapeHtml(deck.error)}</div>
                            ${is429 ? '<div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 0.25rem;">Archidekt temporarily rate-limited automated requests. Wait a few moments and click Scan again, or paste the text list.</div>' : ''}
                            <div style="margin-top: 0.4rem; display: flex; gap: 0.4rem; flex-wrap: wrap;">
                                <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.2rem 0.5rem;" onclick="event.stopPropagation(); runComparison();">🔄 Retry Scan</button>
                                <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.2rem 0.5rem;" onclick="event.stopPropagation(); togglePasteDeckForm();">📝 Paste Text</button>
                            </div>
                        </div>
                    `;
                } else {
                    card.innerHTML = `
                        <div class="deck-card-title-row">
                            <div class="deck-card-name-wrapper">
                                <span>${platformIcon}</span>
                                <span class="deck-platform-badge">${platformTag}</span>
                                <span class="deck-card-title-text" title="${escapeHtml(deck.name)}">${escapeHtml(deck.name)}</span>
                            </div>
                            <span class="deck-pct-badge">${deck.percentComplete}%</span>
                        </div>
                        <div class="deck-card-track">
                            <div class="deck-card-fill" style="width: ${deck.percentComplete}%;"></div>
                        </div>
                        <div class="deck-card-stats">
                            <span class="deck-stat-pill deck-stat-owned">✅ ${deck.ownedCards} Owned</span>
                            <span class="deck-stat-pill deck-stat-missing">❌ ${deck.missingCards} Missing</span>
                            <span class="deck-stat-pill deck-stat-total">📄 ${deck.totalCards} Total</span>
                            <span class="deck-stat-pill" style="cursor: pointer; background: rgba(56, 189, 248, 0.12); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3);" data-cross-deck-id="${escapeHtml(deck.id)}" title="Recommend cards to add to this deck that are in other entered decks">🔄 Cross-Deck</span>
                        </div>
                    `;
                }
                grid.appendChild(card);
            });
            delegateEventLocal(grid, 'click', '[data-cross-deck-id]', (e, el) => {
                e.stopPropagation();
                openCrossDeckRecommendationsModal(el.dataset.crossDeckId);
            });
        }

        function populateDeckSelector() {
            const dropdown = document.getElementById('deckSelectorDropdown');
            dropdown.innerHTML = '<option value="all">All Decks Combined</option>';
            currentDecksData.forEach(d => {
                if (d.error) return;
                const opt = document.createElement('option');
                opt.value = d.id;
                opt.textContent = `${d.name} (${d.ownedCards}/${d.totalCards} - ${d.percentComplete}%)`;
                dropdown.appendChild(opt);
            });
            dropdown.value = activeDeckViewId;
            if (typeof updateCrossDeckRecommendationsBadge === 'function') {
                updateCrossDeckRecommendationsBadge();
            }
        }

        function switchDeckResultsMode(mode) {
            const btnDeck = document.getElementById('btnModeDeckView');
            const btnInv = document.getElementById('btnModeInventoryView');
            const deckControls = document.getElementById('deckViewControls');
            const invControls = document.getElementById('inventoryViewControls');
            const deckList = document.getElementById('deckCardsListContainer');
            const invList = document.getElementById('inventoryCardsListContainer');

            if (mode === 'deck') {
                btnDeck.classList.add('active');
                btnInv.classList.remove('active');
                deckControls.style.display = 'block';
                invControls.style.display = 'none';
                deckList.style.display = 'block';
                invList.style.display = 'none';
                renderDeckCardsList();
            } else {
                btnDeck.classList.remove('active');
                btnInv.classList.add('active');
                deckControls.style.display = 'none';
                invControls.style.display = 'block';
                deckList.style.display = 'none';
                invList.style.display = 'block';
                renderList();
            }
        }

        function selectDeckView(deckId) {
            activeDeckViewId = deckId;
            if (deckId !== 'all') {
                activeAiDeckId = deckId;
                activeCrossDeckDeckId = deckId;
            }
            const dropdown = document.getElementById('deckSelectorDropdown');
            if (dropdown) dropdown.value = deckId;

            // Highlight active card in grid
            document.querySelectorAll('.deck-summary-card').forEach(c => {
                c.classList.toggle('active', c.id === `deckSummaryCard_${deckId}`);
            });

            renderDeckCardsList();
            if (typeof updateCrossDeckRecommendationsBadge === 'function') {
                updateCrossDeckRecommendationsBadge();
            }
        }

        function setDeckCardsStatusFilter(filter) {
            deckCardsStatusFilter = filter;
            const btnAll = document.getElementById('btnDeckFilterAll');
            const btnMissing = document.getElementById('btnDeckFilterMissing');
            const btnOwned = document.getElementById('btnDeckFilterOwned');
            if (btnAll) btnAll.classList.toggle('active', filter === 'all');
            if (btnMissing) btnMissing.classList.toggle('active', filter === 'missing');
            if (btnOwned) btnOwned.classList.toggle('active', filter === 'owned');
            renderDeckCardsList();
        }
        window.setDeckCardsStatusFilter = setDeckCardsStatusFilter;

        function onDeckSearchInput(val) {
            const clearBtn = document.getElementById('deckSearchClearBtn');
            if (clearBtn) {
                clearBtn.style.display = val && val.trim() ? 'flex' : 'none';
            }
            renderDeckCardsList();
        }

        function clearDeckSearch() {
            const input = document.getElementById('deckCardSearch');
            if (input) input.value = '';
            const clearBtn = document.getElementById('deckSearchClearBtn');
            if (clearBtn) clearBtn.style.display = 'none';
            renderDeckCardsList();
        }

        function getActiveDeckCards() {
            let cards = [];
            if (activeDeckViewId === 'all') {
                // Merge all decks cards
                const map = new Map();
                currentDecksData.forEach(d => {
                    if (d.error) return;
                    (d.cards || []).forEach(c => {
                        if (!map.has(c.cleanName)) {
                            map.set(c.cleanName, {
                                ...c,
                                deckBreakdown: { [d.name]: c.quantity }
                            });
                        } else {
                            const existing = map.get(c.cleanName);
                            existing.quantity += c.quantity;
                            existing.missing = Math.max(0, existing.quantity - existing.owned);
                            existing.status = existing.owned >= existing.quantity ? 'owned' : (existing.owned > 0 ? 'partial' : 'missing');
                            existing.deckBreakdown[d.name] = (existing.deckBreakdown[d.name] || 0) + c.quantity;
                        }
                    });
                });
                cards = Array.from(map.values());
            } else {
                const selected = currentDecksData.find(d => d.id === activeDeckViewId);
                cards = selected ? (selected.cards || []) : [];
            }

            // Update badge counters for active deck
            const allCount = cards.length;
            const missingCount = cards.filter(c => c.status === 'missing' || c.status === 'partial').length;
            const ownedCount = cards.filter(c => c.status === 'owned').length;

            const countAllEl = document.getElementById('deckCountAll');
            const countMissingEl = document.getElementById('deckCountMissing');
            const countOwnedEl = document.getElementById('deckCountOwned');
            if (countAllEl) countAllEl.textContent = allCount;
            if (countMissingEl) countMissingEl.textContent = missingCount;
            if (countOwnedEl) countOwnedEl.textContent = ownedCount;

            // Apply filters
            const searchVal = (document.getElementById('deckCardSearch')?.value || '').trim().toLowerCase();
            const catVal = document.getElementById('deckCategoryFilter')?.value || 'all';

            const filtered = cards.filter(c => {
                if (deckCardsStatusFilter === 'missing' && c.status === 'owned') return false;
                if (deckCardsStatusFilter === 'owned' && c.status !== 'owned') return false;

                if (catVal !== 'all') {
                    if (catVal === 'Sideboard' && !['sideboard', 'maybeboard'].includes((c.category || '').toLowerCase())) return false;
                    else if (catVal !== 'Sideboard' && c.category !== catVal) return false;
                }

                if (searchVal) {
                    const matchName = (c.name || '').toLowerCase().includes(searchVal);
                    const matchType = (c.typeLine || '').toLowerCase().includes(searchVal);
                    const matchCat = (c.category || '').toLowerCase().includes(searchVal);
                    const matchMana = (c.manaCost || '').toLowerCase().includes(searchVal);
                    if (!matchName && !matchType && !matchCat && !matchMana) return false;
                }

                return true;
            });

            // Update dynamic match counter
            const showCountEl = document.getElementById('deckShowingCount');
            const totCountEl = document.getElementById('deckTotalCount');
            if (showCountEl) showCountEl.textContent = filtered.length;
            if (totCountEl) totCountEl.textContent = allCount;

            // Apply sorting
            const sortVal = document.getElementById('deckSortOrder')?.value || 'category';
            if (sortVal === 'name') {
                filtered.sort((a, b) => a.name.localeCompare(b.name));
            } else if (sortVal === 'missing') {
                const rankStatus = { 'missing': 1, 'partial': 2, 'owned': 3 };
                filtered.sort((a, b) => (rankStatus[a.status] || 9) - (rankStatus[b.status] || 9) || a.name.localeCompare(b.name));
            } else if (sortVal === 'quantity') {
                filtered.sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
            }

            return filtered;
        }

        function renderDeckCardsList() {
            const ul = document.getElementById('deckCardsListUl');
            ul.innerHTML = '';

            const filteredCards = getActiveDeckCards();
            const sortVal = document.getElementById('deckSortOrder')?.value || 'category';

            if (filteredCards.length === 0) {
                ul.innerHTML = `
                    <li style="padding: 3rem 1.5rem; text-align: center; color: var(--text-muted);">
                        <div style="font-size: 2rem; margin-bottom: 0.5rem;">🔍</div>
                        <div style="font-weight: 700; font-size: 1.05rem; margin-bottom: 0.25rem;">No cards found matching your search.</div>
                        <button type="button" class="secondary-btn" style="margin-top: 0.75rem;" onclick="clearDeckSearch()">Clear Search Filter</button>
                    </li>`;
                return;
            }

            const renderCardRow = (card) => {
                const li = document.createElement('li');
                li.className = 'card-row-item';

                const leftDiv = document.createElement('div');
                leftDiv.className = 'card-row-left';

                const qtySpan = document.createElement('span');
                qtySpan.className = 'card-qty-badge';
                qtySpan.textContent = `${card.quantity}x`;

                const detailsDiv = document.createElement('div');
                detailsDiv.className = 'card-details-block';

                const nameSpan = document.createElement('span');
                nameSpan.className = 'card-name';
                nameSpan.textContent = card.name;
                nameSpan.title = "Click to view on Scryfall • Hover to preview card";
                nameSpan.onclick = (e) => {
                    openInScryfall(card.name, e);
                };
                bindImageHover(nameSpan, card.name);

                const metaDiv = document.createElement('div');
                metaDiv.className = 'card-meta-line';
                const mana = card.manaCost ? ` • ${card.manaCost}` : '';
                metaDiv.textContent = `${card.typeLine || card.category}${mana}`;

                detailsDiv.appendChild(nameSpan);
                detailsDiv.appendChild(metaDiv);

                // If viewing all decks, show which decks require this card
                if (card.deckBreakdown && Object.keys(card.deckBreakdown).length > 0) {
                    const tagsDiv = document.createElement('div');
                    tagsDiv.className = 'deck-tags-container';
                    for (const [dName, qty] of Object.entries(card.deckBreakdown)) {
                        const tag = document.createElement('span');
                        tag.className = 'deck-tag';
                        tag.textContent = `${dName} (${qty}x)`;
                        tagsDiv.appendChild(tag);
                    }
                    detailsDiv.appendChild(tagsDiv);
                }

                leftDiv.appendChild(qtySpan);
                leftDiv.appendChild(detailsDiv);

                const rightDiv = document.createElement('div');
                rightDiv.className = 'card-row-right';

                // Owned in Collection count
                const ownedSpan = document.createElement('span');
                ownedSpan.className = 'card-owned-badge';
                ownedSpan.textContent = `Owned: ${card.owned}x`;
                rightDiv.appendChild(ownedSpan);

                // Status Badge
                const statusSpan = document.createElement('span');
                if (card.status === 'owned') {
                    statusSpan.className = 'status-owned';
                    statusSpan.textContent = '✅ Owned';
                } else if (card.status === 'partial') {
                    statusSpan.className = 'status-partial';
                    statusSpan.textContent = `⚠️ Need ${card.missing}x more`;
                } else {
                    statusSpan.className = 'status-missing';
                    statusSpan.textContent = `❌ Missing ${card.quantity}x`;
                }
                rightDiv.appendChild(statusSpan);

                const binderBtn = document.createElement('button');
                binderBtn.type = 'button';
                const isNeed = card.status === 'missing' || card.status === 'partial';
                binderBtn.className = isNeed ? 'binder-quick-btn want-btn' : 'binder-quick-btn have-btn';
                binderBtn.innerHTML = isNeed ? '+ Want' : '+ Have';
                binderBtn.title = isNeed ? 'Add missing card to Trade Binder wishlist' : 'Add card to Trade Binder for trade';
                binderBtn.onclick = (e) => {
                    e.stopPropagation();
                    addToTradeBinder({
                        name: card.name,
                        setCode: card.setCode || card.set || '',
                        collectorNumber: card.collectorNumber || card.collector_number || '',
                        finish: card.finish || card.modifier || 'Normal',
                        isFoil: Boolean(card.isFoil || card.foil),
                        priceUsd: card.priceUsd || 0,
                        imageUrl: card.imageUrl || card.image_url || '',
                        prices: card.prices || null,
                        type: isNeed ? 'want' : 'have'
                    });
                };
                rightDiv.appendChild(binderBtn);

                li.appendChild(leftDiv);
                li.appendChild(rightDiv);
                return li;
            };

            // If non-category sort is chosen, render flat list
            if (sortVal !== 'category') {
                filteredCards.forEach(card => {
                    ul.appendChild(renderCardRow(card));
                });
                return;
            }

            // Group cards by category
            const grouped = {};
            filteredCards.forEach(c => {
                const cat = c.category || 'Other';
                if (!grouped[cat]) grouped[cat] = [];
                grouped[cat].push(c);
            });

            const categoryOrder = ['Creatures', 'Planeswalkers', 'Instants', 'Sorceries', 'Artifacts', 'Enchantments', 'Battles', 'Lands', 'Sideboard', 'Maybeboard', 'Other'];
            const sortedCategories = Object.keys(grouped).sort((a, b) => {
                const idxA = categoryOrder.indexOf(a);
                const idxB = categoryOrder.indexOf(b);
                return (idxA !== -1 ? idxA : 99) - (idxB !== -1 ? idxB : 99);
            });

            sortedCategories.forEach(catName => {
                const catCards = grouped[catName];
                if (!catCards || catCards.length === 0) return;

                const headerLi = document.createElement('div');
                headerLi.className = 'deck-category-header';
                const catTotal = catCards.reduce((acc, c) => acc + c.quantity, 0);
                const catOwned = catCards.filter(c => c.status === 'owned').length;
                headerLi.innerHTML = `
                    <span>${escapeHtml(catName)} (${catTotal})</span>
                    <span style="font-size: 0.8rem; font-weight: 600; color: var(--text-muted);">${catOwned}/${catCards.length} Owned</span>
                `;
                ul.appendChild(headerLi);

                catCards.forEach(card => {
                    ul.appendChild(renderCardRow(card));
                });
            });
        }

        function copyDeckMissing() {
            const cards = getActiveDeckCards();
            const missingCards = cards.filter(c => c.status === 'missing' || c.status === 'partial');
            if (missingCards.length === 0) {
                showToast("All cards in this deck are owned in your collection! 🎉");
                return;
            }

            const text = missingCards.map(c => `${c.missing || c.quantity} ${c.name}`).join('\n');
            navigator.clipboard.writeText(text)
                .then(() => showToast(`Copied ${missingCards.length} missing cards to clipboard!`))
                .catch(() => showToast("Failed to copy missing cards."));
        }

        function exportDeckCSV() {
            const cards = getActiveDeckCards();
            if (cards.length === 0) {
                alert("No cards to export.");
                return;
            }

            let csvContent = "Card Name,Quantity Needed,Owned in Collection,Missing,Status,Category\n";
            cards.forEach(c => {
                const safeName = c.name.replace(/"/g, '""');
                csvContent += `"${safeName}",${c.quantity},${c.owned},${c.missing},"${c.status}","${c.category}"\n`;
            });

            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            const deckObj = currentDecksData.find(d => d.id === activeDeckViewId);
            const filename = (deckObj ? deckObj.name.replace(/[^a-z0-9]/gi, '_') : 'deck') + '_breakdown.csv';
            link.setAttribute("download", filename);
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }

        function renderFacts() {
            let totalUnused = 0;
            let totalMissing = 0;
            let colorCounts = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
            let commanders = [];
            let maxDupes = 0;
            let dupedCardName = "-";
            let mostPopularCard = { name: '-', rank: 999999 };

            currentCollectionData.forEach(card => {
                const avail = card.owned - card.inDecks;

                if (avail > 0) {
                    totalUnused += avail;

                    if (avail > maxDupes) {
                        maxDupes = avail;
                        dupedCardName = card.name;
                    }

                    if (card.edhrecRank && card.edhrecRank > 0 && card.edhrecRank < mostPopularCard.rank) {
                        mostPopularCard = { name: card.name, rank: card.edhrecRank };
                    }

                    if (card.colors && card.colors.length > 0) {
                        card.colors.forEach(c => {
                            let char = c.length > 1 ? (c.toLowerCase() === 'blue' ? 'U' : c.charAt(0).toUpperCase()) : c.toUpperCase();
                            if (colorCounts[char] !== undefined) colorCounts[char] += avail;
                        });
                    } else {
                        colorCounts['C'] += avail;
                    }
                } else if (avail < 0) {
                    totalMissing += Math.abs(avail);
                }

                if (card.isCommander && card.owned > 0) {
                    commanders.push(card);
                }
            });

            document.getElementById('factTotal').textContent = totalUnused.toLocaleString();
            document.getElementById('factMissing').textContent = totalMissing.toLocaleString();
            document.getElementById('factCommandersCount').textContent = commanders.length.toLocaleString();

            const factDupesEl = document.getElementById('factDupes');
            const factDupesSub = document.getElementById('factDupesSub');
            if (maxDupes > 1) {
                factDupesEl.textContent = `${dupedCardName}`;
                factDupesEl.title = `${dupedCardName} (${maxDupes} copies)`;
                factDupesSub.textContent = `${maxDupes} extra copies available`;
            } else {
                factDupesEl.textContent = 'None';
                factDupesSub.textContent = 'No extra duplicate copies';
            }

            const factPopularEl = document.getElementById('factPopular');
            const factPopularSub = document.getElementById('factPopularSub');
            if (mostPopularCard.rank < 999999) {
                factPopularEl.textContent = mostPopularCard.name;
                factPopularEl.title = `${mostPopularCard.name} (EDHREC Rank #${mostPopularCard.rank})`;
                factPopularSub.textContent = `Ranked #${mostPopularCard.rank} on EDHREC`;
            } else {
                factPopularEl.textContent = '-';
                factPopularSub.textContent = 'No ranked cards';
            }

            // Render Color Distribution Bar
            const colorNames = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless' };
            const colorsHex = { W: '#f0e6d2', U: '#38bdf8', B: '#334155', R: '#f43f5e', G: '#10b981', C: '#94a3b8' };
            const colorSum = Object.values(colorCounts).reduce((a, b) => a + b, 0);

            let topColor = 'None';
            let topCount = -1;
            for (const [c, count] of Object.entries(colorCounts)) {
                if (count > topCount && count > 0) {
                    topCount = count;
                    topColor = colorNames[c] || c;
                }
            }
            document.getElementById('factColor').textContent = topColor;

            const barTrack = document.getElementById('colorBarTrack');
            const dotsLegend = document.getElementById('colorDotsLegend');
            barTrack.innerHTML = '';
            dotsLegend.innerHTML = '';

            if (colorSum > 0) {
                for (const [c, count] of Object.entries(colorCounts)) {
                    if (count > 0) {
                        const pct = ((count / colorSum) * 100).toFixed(1);
                        const seg = document.createElement('div');
                        seg.className = 'color-bar-segment';
                        seg.style.width = `${pct}%`;
                        seg.style.backgroundColor = colorsHex[c];
                        seg.title = `${colorNames[c]}: ${count} (${pct}%)`;
                        barTrack.appendChild(seg);

                        const tag = document.createElement('span');
                        tag.className = 'color-dot-tag';
                        tag.innerHTML = `<span class="mana-dot" style="background: ${colorsHex[c]};"></span>${colorNames[c]}: ${pct}%`;
                        dotsLegend.appendChild(tag);
                    }
                }
            } else {
                barTrack.innerHTML = '<div style="width: 100%; height: 100%; background: var(--border-color);"></div>';
            }
        }

        // ==================== COMMANDERS MODAL LOGIC ====================

        function openCommandersModal() {
            const modal = document.getElementById('commandersModal');
            modal.style.display = 'flex';
            document.getElementById('modalCommanderSearch').value = '';
            document.getElementById('modalFilterUnusedOnly').checked = false;
            renderCommandersModalList();
        }

        function closeCommandersModal() {
            document.getElementById('commandersModal').style.display = 'none';
        }

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeCommandersModal();
                if (typeof closeBuildDecklistModal === 'function') {
                    closeBuildDecklistModal();
                }
            }
        });

        function getCommandersList() {
            const searchVal = (document.getElementById('modalCommanderSearch')?.value || '').trim().toLowerCase();
            const sortVal = document.getElementById('modalCommanderSort')?.value || 'edhrec';
            const unusedOnly = document.getElementById('modalFilterUnusedOnly')?.checked || false;

            let commanders = currentCollectionData.filter(c => {
                if (!c.isCommander || c.owned === 0) return false;
                const avail = c.owned - c.inDecks;
                if (unusedOnly && avail <= 0) return false;

                if (searchVal) {
                    const matchName = c.name.toLowerCase().includes(searchVal);
                    const matchType = (c.typeLine || '').toLowerCase().includes(searchVal);
                    const matchColor = (c.colors || []).join(' ').toLowerCase().includes(searchVal);
                    if (!matchName && !matchType && !matchColor) return false;
                }
                return true;
            });

            commanders.sort((a, b) => {
                if (sortVal === 'edhrec') {
                    const rankA = a.edhrecCommanderRank || a.edhrecRank || 999999;
                    const rankB = b.edhrecCommanderRank || b.edhrecRank || 999999;
                    return rankA - rankB || a.name.localeCompare(b.name);
                } else if (sortVal === 'available') {
                    const availA = a.owned - a.inDecks;
                    const availB = b.owned - b.inDecks;
                    return availB - availA || a.name.localeCompare(b.name);
                } else if (sortVal === 'owned') {
                    return b.owned - a.owned || a.name.localeCompare(b.name);
                } else if (sortVal === 'name') {
                    return a.name.localeCompare(b.name);
                }
                return 0;
            });

            return commanders;
        }

        function renderCommandersModalList() {
            const ul = document.getElementById('modalCommandersListUl');
            ul.innerHTML = '';
            const commanders = getCommandersList();

            const subtitle = document.getElementById('modalCommandersSubtitle');
            subtitle.textContent = `${commanders.length} commanders found in collection`;

            if (commanders.length === 0) {
                ul.innerHTML = '<li style="padding: 2.5rem 1.5rem; text-align: center; color: var(--text-muted);">No commanders found matching the selected filters.</li>';
                return;
            }

            commanders.forEach(c => {
                const li = document.createElement('li');
                li.className = 'card-row-item';

                const leftDiv = document.createElement('div');
                leftDiv.className = 'card-row-left';

                const qtySpan = document.createElement('span');
                qtySpan.className = 'card-qty-badge';
                qtySpan.textContent = `${c.owned}x`;

                const detailsDiv = document.createElement('div');
                detailsDiv.className = 'card-details-block';

                const nameRow = document.createElement('div');
                nameRow.style.display = 'flex';
                nameRow.style.alignItems = 'center';
                nameRow.style.gap = '0.5rem';
                nameRow.style.flexWrap = 'wrap';

                const nameSpan = document.createElement('span');
                nameSpan.className = 'card-name';
                nameSpan.textContent = c.name;
                nameSpan.title = "Click to view on Scryfall • Hover to preview card";
                nameSpan.onclick = (e) => {
                    openInScryfall(c.name, e);
                };
                bindImageHover(nameSpan, c.name);

                nameRow.appendChild(nameSpan);

                const edhrecRank = c.edhrecCommanderRank || c.edhrecRank;
                if (edhrecRank && edhrecRank < 999999) {
                    const rankBadge = document.createElement('span');
                    rankBadge.className = 'edhrec-badge';
                    rankBadge.textContent = `#${edhrecRank} EDHREC`;
                    nameRow.appendChild(rankBadge);
                }

                const metaDiv = document.createElement('div');
                metaDiv.className = 'card-meta-line';
                const mana = c.manaCost ? ` • ${c.manaCost}` : '';
                metaDiv.textContent = `${c.typeLine || c.category}${mana}`;

                detailsDiv.appendChild(nameRow);
                detailsDiv.appendChild(metaDiv);

                if (c.inDecksBreakdown && Object.keys(c.inDecksBreakdown).length > 0) {
                    const tagsDiv = document.createElement('div');
                    tagsDiv.className = 'deck-tags-container';
                    for (const [deckName, qty] of Object.entries(c.inDecksBreakdown)) {
                        const tag = document.createElement('span');
                        tag.className = 'deck-tag';
                        tag.textContent = `🎯 In: ${deckName} (${qty}x)`;
                        tagsDiv.appendChild(tag);
                    }
                    detailsDiv.appendChild(tagsDiv);
                }

                leftDiv.appendChild(qtySpan);
                leftDiv.appendChild(detailsDiv);

                const rightDiv = document.createElement('div');
                rightDiv.className = 'card-row-right';

                const avail = c.owned - c.inDecks;
                const statusSpan = document.createElement('span');
                if (avail > 0) {
                    statusSpan.className = 'status-used';
                    statusSpan.textContent = `${avail}x Available`;
                } else {
                    statusSpan.className = 'status-unused';
                    statusSpan.textContent = `All in decks`;
                }
                rightDiv.appendChild(statusSpan);

                li.appendChild(leftDiv);
                li.appendChild(rightDiv);
                ul.appendChild(li);
            });
        }

        function copyCommandersList() {
            const commanders = getCommandersList();
            if (commanders.length === 0) {
                showToast("No commanders to copy.");
                return;
            }
            const text = commanders.map(c => `${c.owned} ${c.name}`).join('\n');
            navigator.clipboard.writeText(text)
                .then(() => showToast(`Copied ${commanders.length} commanders to clipboard!`))
                .catch(() => showToast("Failed to copy commanders."));
        }

        function exportCommandersCSV() {
            const commanders = getCommandersList();
            if (commanders.length === 0) {
                alert("No commanders to export.");
                return;
            }

            let csvContent = "Commander Name,Owned,In Decks,Available,EDHREC Rank,Type,Mana Cost\n";
            commanders.forEach(c => {
                const safeName = c.name.replace(/"/g, '""');
                const safeType = (c.typeLine || '').replace(/"/g, '""');
                const available = Math.max(0, c.owned - c.inDecks);
                const rank = c.edhrecCommanderRank || c.edhrecRank || '';
                csvContent += `"${safeName}",${c.owned},${c.inDecks},${available},"${rank}","${safeType}","${c.manaCost || ''}"\n`;
            });

            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            link.setAttribute("download", "collection_commanders.csv");
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }

        // ==================== AI DECK OPTIMIZER LOGIC ====================

        let currentAiAnalysis = null;
        let aiAnalysisInterval = null;
        let activeAiDeckId = null;

        function toggleAiApiKeyDrawer() {
            const drawer = document.getElementById('aiApiKeyDrawer');
            if (!drawer) return;
            const isHidden = drawer.style.display === 'none';
            drawer.style.display = isHidden ? 'block' : 'none';
            if (isHidden) {
                const saved = getGeminiKeyLocal() || '';
                const input = document.getElementById('geminiApiKeyInput');
                if (input) input.value = saved;
                updateAiApiKeyStatus();
            }
        }

        function updateAiApiKeyStatus() {
            const status = document.getElementById('geminiApiKeyStatus');
            const saved = getGeminiKeyLocal();
            if (status) {
                if (saved) {
                    status.innerHTML = `<span style="color: #10b981; font-weight: 700;">✅ Custom API Key active (${escapeHtml(saved.substring(0, 6))}...${escapeHtml(saved.substring(saved.length - 4))}).</span>`;
                } else {
                    status.textContent = 'Optional. If left blank, the server-configured API key is used.';
                }
            }
        }

        function saveGeminiApiKey() {
            const input = document.getElementById('geminiApiKeyInput');
            const val = (input?.value || '').trim();
            setGeminiKeyLocal(val);
            if (val) {
                showToast("Gemini API key saved (session only)!");
            } else {
                showToast("Cleared custom API key.");
            }
            updateAiApiKeyStatus();
        }

        function openAiOptimizer(deckId) {
            const modal = document.getElementById('aiOptimizerModal');
            if (!modal) return;

            modal.style.display = 'flex';

            if (!currentDecksData || currentDecksData.length === 0) {
                renderAiNoDecksPrompt();
                return;
            }

            sanitizeDeckCommanders(currentDecksData);

            let targetId = deckId;
            if (!targetId || targetId === 'all') {
                if (activeDeckViewId && activeDeckViewId !== 'all') {
                    targetId = activeDeckViewId;
                } else {
                    const validDeck = currentDecksData.find(d => !d.error);
                    if (validDeck) targetId = validDeck.id;
                }
            }

            const targetDeck = currentDecksData.find(d => String(d.id) === String(targetId) && !d.error) || currentDecksData.find(d => !d.error);
            if (targetDeck) {
                activeAiDeckId = targetDeck.id;
            }

            renderAiSetupScreen();
        }

        function renderAiNoDecksPrompt() {
            const bodyEl = document.getElementById('aiModalBody');
            document.getElementById('aiModalDeckTitle').textContent = "Deck Improvement Assistant";
            document.getElementById('aiModalDeckSubtitle').textContent = "AI-powered collection upgrade recommendations";
            if (bodyEl) {
                bodyEl.innerHTML = `
                    <div style="padding: 3rem 1.5rem; text-align: center;">
                        <div style="font-size: 3.2rem; margin-bottom: 0.75rem;">🃏</div>
                        <h4 style="margin: 0 0 0.5rem 0; font-size: 1.25rem; font-weight: 800;">No Decks Scanned Yet</h4>
                        <p style="margin: 0 auto 1.5rem auto; max-width: 480px; font-size: 0.92rem; color: var(--text-muted); line-height: 1.55;">
                            Please scan your decks and collection on the main page first so Gemini AI can evaluate your cards.
                        </p>
                        <button type="button" class="main-btn" style="max-width: 260px; margin: 0 auto;" onclick="closeAiOptimizer(); runComparison();">
                            🚀 Scan & Compare Decks
                        </button>
                    </div>`;
            }
        }

        let activeAiDeckGoal = '';

        function populateAiDeckSelector() {
            // Helper function for deck selector updates
            if (document.getElementById('aiOptimizerModal')?.style.display === 'flex') {
                renderAiSetupScreen();
            }
        }

        function renderAiSetupScreen() {
            const bodyEl = document.getElementById('aiModalBody');
            if (!bodyEl) return;

            const targetDeck = currentDecksData.find(d => String(d.id) === String(activeAiDeckId)) || currentDecksData.find(d => !d.error);
            if (targetDeck) activeAiDeckId = targetDeck.id;

            document.getElementById('aiModalDeckTitle').textContent = "Deck Improvement Assistant";
            document.getElementById('aiModalDeckSubtitle').textContent = `Evaluating against ${currentCollectionData.length} collection cards`;

            const savedKey = getGeminiKeyLocal() || '';
            const savedGoal = (targetDeck ? localStorage.getItem('archidekt_ai_goal_' + targetDeck.id) : '') || '';

            let deckOptionsHtml = '';
            currentDecksData.forEach(d => {
                if (d.error) return;
                const isSelected = String(d.id) === String(activeAiDeckId) ? 'selected' : '';
                deckOptionsHtml += `<option value="${escapeHtml(d.id)}" ${isSelected}>${escapeHtml(d.name)} (${Number(d.ownedCards) || 0}/${Number(d.totalCards) || 0} cards - ${Number(d.percentComplete) || 0}%)</option>`;
            });

            bodyEl.innerHTML = `
                <div style="max-width: 600px; margin: 0 auto; display: flex; flex-direction: column; gap: 1.15rem; padding: 0.5rem 0;">
                    
                    <!-- 1. Deck Selector -->
                    <div style="background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.15rem;">
                        <label style="font-weight: 800; font-size: 0.95rem; margin-bottom: 0.5rem; display: flex; align-items: center; gap: 0.4rem;">
                            <span>🎯</span> 1. Select Deck to Optimize:
                        </label>
                        <select id="aiDeckPicker" style="width: 100%; font-size: 0.95rem; font-weight: 700; padding: 0.6rem 0.85rem; background-color: var(--card-bg); color: var(--text-color); border: 1px solid var(--border-color); border-radius: 8px; cursor: pointer;" onchange="onAiDeckPickerChange(this.value)">
                            ${deckOptionsHtml}
                        </select>
                        <div id="aiDeckPickerStats" style="margin-top: 0.65rem; font-size: 0.84rem; color: var(--text-muted); display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: center;">
                            ${targetDeck && targetDeck.commander ? `<span style="display: inline-flex; align-items: center; gap: 0.3rem; background: rgba(168, 85, 247, 0.15); border: 1px solid rgba(168, 85, 247, 0.35); padding: 0.15rem 0.55rem; border-radius: 6px; font-weight: 700; color: #c084fc;">👑 ${escapeHtml(targetDeck.commander)}</span> • ` : ''}
                            <span>✅ ${targetDeck ? Number(targetDeck.ownedCards) || 0 : 0} Owned</span> • 
                            <span>❌ ${targetDeck ? Number(targetDeck.missingCards) || 0 : 0} Missing</span> • 
                            <span>📦 ${currentCollectionData.length} Collection Cards Pool</span>
                        </div>
                    </div>

                    <!-- 2. Deck Aim & Custom Strategy Directive (Optional) -->
                    <div style="background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.15rem;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.4rem;">
                            <label style="font-weight: 800; font-size: 0.95rem; margin: 0; display: flex; align-items: center; gap: 0.4rem;">
                                <span>💡</span> 2. Deck Aim / Strategy Focus (Optional):
                            </label>
                            <span style="font-size: 0.76rem; color: #a855f7; font-weight: 700;">Custom AI Directive</span>
                        </div>
                        <input type="text" id="aiDeckGoalInput" value="${escapeHtml(savedGoal)}" placeholder="e.g. Keep budget casual, focus on sacrifice synergy, lower mana curve, power bracket 6-7..." style="width: 100%; font-size: 0.9rem; padding: 0.6rem 0.85rem; background: var(--card-bg); color: var(--text-color); border: 1px solid var(--border-color); border-radius: 8px;" oninput="onAiDeckGoalInput(this.value)">
                        
                        <!-- Quick Goal Presets -->
                        <div style="margin-top: 0.65rem; display: flex; flex-wrap: wrap; gap: 0.35rem; align-items: center;">
                            <span style="font-size: 0.76rem; color: var(--text-muted); font-weight: 700; margin-right: 0.2rem;">Quick Presets:</span>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('⚡ Lower mana curve & speed up tempo')">⚡ Lower Curve</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('🛡️ More instant-speed interaction & removal')">🛡️ Interaction</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('📜 Card draw engines & card advantage')">📜 Card Draw</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('💀 Aristocrats & sacrifice mechanics')">💀 Aristocrats</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('🎲 Casual / Mid-Power Bracket (Power Level 6-7)')">🎲 Casual (6-7)</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('🏆 High power & competitive win conditions')">🏆 High Power</button>
                        </div>
                        <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 0.5rem; line-height: 1.4;">
                            Tell the AI if you want to aim for a specific budget, power level bracket, mechanic (e.g. tokens, counters, mill, recursion), or playstyle.
                        </div>
                    </div>

                    <!-- 3. Gemini API Key Configuration (Optional) -->
                    <div style="background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.15rem;">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.5rem;">
                            <label style="font-weight: 800; font-size: 0.95rem; margin: 0; display: flex; align-items: center; gap: 0.4rem;">
                                <span>🔑</span> 3. Gemini API Key (Optional):
                            </label>
                            <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer" style="font-size: 0.82rem; color: #a855f7; text-decoration: none; font-weight: 700;">
                                Get Free Key ↗
                            </a>
                        </div>
                        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                            <input type="password" id="aiApiKeyField" value="${escapeHtml(savedKey)}" placeholder="Optional: Paste Gemini key for AI commentary..." style="flex: 1; min-width: 220px; font-size: 0.9rem; padding: 0.55rem 0.85rem;" oninput="onAiApiKeyInput(this.value)">
                            <button type="button" class="secondary-btn" onclick="toggleApiKeyVisibility()" style="padding: 0.55rem 0.85rem; font-size: 0.85rem;" id="btnToggleKeyVis">👁️ Show</button>
                        </div>
                        <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.55rem; line-height: 1.45;">
                            ⚡ <strong>100% Automatic:</strong> Works automatically using the built-in Magic strategy engine. Adding a free Gemini key is completely optional if you want personalized AI strategic commentary.
                        </div>
                    </div>

                    <!-- 4. Launch Analysis Button -->
                    <div>
                        <button type="button" class="main-btn" onclick="startAiAnalysis()" style="background: linear-gradient(135deg, #8b5cf6, #6366f1); color: white; box-shadow: 0 4px 16px rgba(139, 92, 246, 0.35); font-size: 1.05rem; padding: 0.9rem 1.5rem; border-radius: 10px;">
                            <span>✨</span> Find Improvements from Collection
                        </button>
                    </div>
                </div>`;
        }

        function onAiDeckPickerChange(deckId) {
            activeAiDeckId = deckId;
            const targetDeck = currentDecksData.find(d => String(d.id) === String(deckId));
            const statsEl = document.getElementById('aiDeckPickerStats');
            if (statsEl && targetDeck) {
                const cmdrBadge = targetDeck.commander
                    ? `<span style="display: inline-flex; align-items: center; gap: 0.3rem; background: rgba(168, 85, 247, 0.15); border: 1px solid rgba(168, 85, 247, 0.35); padding: 0.15rem 0.55rem; border-radius: 6px; font-weight: 700; color: #c084fc;">👑 ${escapeHtml(targetDeck.commander)}</span> • `
                    : '';
                statsEl.innerHTML = `
                    ${cmdrBadge}
                    <span>✅ ${targetDeck.ownedCards} Owned</span> • 
                    <span>❌ ${targetDeck.missingCards} Missing</span> • 
                    <span>📦 ${currentCollectionData.length} Collection Cards Pool</span>`;
            }
            const goalInput = document.getElementById('aiDeckGoalInput');
            if (goalInput && targetDeck) {
                goalInput.value = localStorage.getItem('archidekt_ai_goal_' + targetDeck.id) || '';
            }
        }

        function onAiDeckGoalInput(val) {
            activeAiDeckGoal = (val || '').trim();
            if (activeAiDeckId) {
                if (activeAiDeckGoal) {
                    localStorage.setItem('archidekt_ai_goal_' + activeAiDeckId, activeAiDeckGoal);
                } else {
                    localStorage.removeItem('archidekt_ai_goal_' + activeAiDeckId);
                }
            }
        }

        function setAiGoalPreset(val) {
            const input = document.getElementById('aiDeckGoalInput');
            if (input) {
                input.value = val;
                onAiDeckGoalInput(val);
            }
        }

        function onAiApiKeyInput(val) {
            setGeminiKeyLocal(val);
        }

        function toggleApiKeyVisibility() {
            const input = document.getElementById('aiApiKeyField');
            const btn = document.getElementById('btnToggleKeyVis');
            if (!input || !btn) return;
            if (input.type === 'password') {
                input.type = 'text';
                btn.textContent = '🔒 Hide';
            } else {
                input.type = 'password';
                btn.textContent = '👁️ Show';
            }
        }

        function startAiAnalysis() {
            try {
                const picker = document.getElementById('aiDeckPicker');
                if (picker && picker.value) {
                    activeAiDeckId = picker.value;
                }

                const goalInput = document.getElementById('aiDeckGoalInput');
                activeAiDeckGoal = (goalInput?.value || '').trim() || (activeAiDeckId ? localStorage.getItem('archidekt_ai_goal_' + activeAiDeckId) || '' : '');
                if (activeAiDeckId && activeAiDeckGoal) {
                    localStorage.setItem('archidekt_ai_goal_' + activeAiDeckId, activeAiDeckGoal);
                }

                const keyInput = document.getElementById('aiApiKeyField');
                const enteredKey = (keyInput?.value || '').trim() || getGeminiKeyLocal() || '';

                if (enteredKey) {
                    setGeminiKeyLocal(enteredKey);
                }

                const targetDeck = currentDecksData.find(d => String(d.id) === String(activeAiDeckId));
                if (!targetDeck || targetDeck.error) {
                    alert("Please select a valid deck first.");
                    return;
                }

                const bodyEl = document.getElementById('aiModalBody');
                const titleEl = document.getElementById('aiModalDeckTitle');
                if (titleEl) titleEl.textContent = targetDeck.name || "Deck Improvement Assistant";
                const subTitleEl = document.getElementById('aiModalDeckSubtitle');
                if (subTitleEl) subTitleEl.textContent = activeAiDeckGoal ? `Aim: "${activeAiDeckGoal}" • ${currentCollectionData.length} collection cards` : `Evaluating against ${currentCollectionData.length} collection cards`;

                if (bodyEl) {
                    bodyEl.innerHTML = `
                        <div class="collection-progress-card" style="margin: 0.5rem 0;">
                            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 1.25rem; flex-wrap: wrap; gap: 0.5rem;">
                                <div style="display: inline-flex; align-items: center; gap: 0.5rem; background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 999px; padding: 0.3rem 0.85rem; font-size: 0.78rem; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 0.05em;">
                                    <span class="pulse-dot" style="background: #c084fc;"></span> <span id="aiOptBadge">Analyzing Synergy</span>
                                </div>
                                <div id="aiOptEta" style="font-size: 0.85rem; font-weight: 600; color: var(--text-muted); font-family: monospace;">
                                    Elapsed: 0s
                                </div>
                            </div>

                            <h3 id="aiOptTitle" style="margin: 0 0 0.4rem 0; font-size: 1.35rem; font-weight: 800; color: var(--text-color); text-align: left;">
                                Optimizing "${escapeHtml(targetDeck.name)}"...
                            </h3>
                            <p id="aiOptStatus" style="margin: 0 0 1.25rem 0; font-size: 0.92rem; color: var(--text-muted); line-height: 1.4; text-align: left;">
                                ${targetDeck.commander ? `<span style="color: #c084fc; font-weight: 700;">👑 ${escapeHtml(targetDeck.commander)}</span> • ` : ''}${activeAiDeckGoal ? `Aim: "${escapeHtml(activeAiDeckGoal)}" • ` : ''}Scanning your collection for high-synergy upgrades...
                            </p>

                            <div class="collection-progress-wrap">
                                <div class="collection-progress-track">
                                    <div id="aiOptBarFill" class="collection-progress-fill" style="width: 15%; background: linear-gradient(90deg, #8b5cf6, #ec4899);">
                                        <div class="collection-progress-shimmer"></div>
                                    </div>
                                </div>
                                <div class="collection-progress-labels">
                                    <span id="aiOptDetail" style="font-weight: 700; color: #c084fc;">Scanning card synergies...</span>
                                    <span id="aiOptPct" style="font-weight: 800; font-size: 1.1rem; color: var(--text-color); font-family: monospace;">15%</span>
                                    <span id="aiOptPhase" style="color: var(--text-muted); font-family: monospace;">Phase 1 / 4</span>
                                </div>
                            </div>

                            <div class="collection-milestones">
                                <div class="milestone-step active" id="aiStepCurve">
                                    <span class="milestone-num">1</span>
                                    <span class="milestone-txt">Mana Curve</span>
                                </div>
                                <div class="milestone-step" id="aiStepPool">
                                    <span class="milestone-num">2</span>
                                    <span class="milestone-txt">EDHREC Meta</span>
                                </div>
                                <div class="milestone-step" id="aiStepSynergy">
                                    <span class="milestone-num">3</span>
                                    <span class="milestone-txt">Synergy Engine</span>
                                </div>
                                <div class="milestone-step" id="aiStepRecommend">
                                    <span class="milestone-num">4</span>
                                    <span class="milestone-txt">AI Swaps</span>
                                </div>
                            </div>
                        </div>`;
                }

                runAiDeckAnalysis();
            } catch (err) {
                console.error("startAiAnalysis failed:", err);
                renderAiError(err.message || "Failed to initialize AI optimizer.");
            }
        }

        function closeAiOptimizer() {
            const modal = document.getElementById('aiOptimizerModal');
            if (modal) modal.style.display = 'none';
            if (aiAnalysisInterval) {
                clearInterval(aiAnalysisInterval);
                aiAnalysisInterval = null;
            }
        }

        async function runAiDeckAnalysis() {
            const bodyEl = document.getElementById('aiModalBody');
            if (!bodyEl) return;

            const targetDeck = currentDecksData.find(d => String(d.id) === String(activeAiDeckId));
            if (!targetDeck || targetDeck.error) {
                bodyEl.innerHTML = `
                    <div style="padding: 2.5rem 1.5rem; text-align: center; color: var(--status-missing);">
                        <div style="font-size: 2rem; margin-bottom: 0.5rem;">⚠️</div>
                        <div style="font-weight: 700; font-size: 1.1rem;">Unable to analyze this deck.</div>
                        <div style="font-size: 0.88rem; color: var(--text-muted); margin-top: 0.25rem;">${targetDeck ? escapeHtml(targetDeck.error) : 'Deck data not found.'}</div>
                    </div>`;
                return;
            }

            if (!currentCollectionData || currentCollectionData.length === 0) {
                bodyEl.innerHTML = `
                    <div style="padding: 2.5rem 1.5rem; text-align: center; color: var(--text-muted);">
                        <div style="font-size: 2rem; margin-bottom: 0.5rem;">📦</div>
                        <div style="font-weight: 700; font-size: 1.1rem;">No collection data available.</div>
                        <div style="font-size: 0.88rem; color: var(--text-muted); margin-top: 0.25rem;">Please enter your Archidekt Collection ID and run a scan first.</div>
                    </div>`;
                return;
            }

            const startTime = Date.now();
            let aiPct = 15;
            let aiStep = 1;

            if (aiAnalysisInterval) clearInterval(aiAnalysisInterval);
            aiAnalysisInterval = setInterval(() => {
                const elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                const etaEl = document.getElementById('aiOptEta');
                if (etaEl) etaEl.textContent = `Elapsed: ${elapsed}s`;

                const fillEl = document.getElementById('aiOptBarFill');
                const pctEl = document.getElementById('aiOptPct');
                const detailEl = document.getElementById('aiOptDetail');
                const phaseEl = document.getElementById('aiOptPhase');
                const statusEl = document.getElementById('aiOptStatus');
                const badgeEl = document.getElementById('aiOptBadge');

                if (elapsed >= 1 && elapsed < 3) {
                    aiPct = Math.min(48, aiPct + 6);
                    aiStep = 2;
                    if (detailEl) detailEl.textContent = 'Querying commander staples from EDHREC...';
                    if (phaseEl) phaseEl.textContent = 'Phase 2 / 4';
                    if (statusEl) statusEl.textContent = 'Matching your unused collection against top EDHREC commander decklists...';
                    if (badgeEl) badgeEl.textContent = 'EDHREC Meta';
                } else if (elapsed >= 3 && elapsed < 6) {
                    aiPct = Math.min(78, aiPct + 4);
                    aiStep = 3;
                    if (detailEl) detailEl.textContent = 'Evaluating tribal & mechanical synergy...';
                    if (phaseEl) phaseEl.textContent = 'Phase 3 / 4';
                    if (statusEl) statusEl.textContent = activeAiDeckGoal ? `Tailoring recommendations to match your aim: "${activeAiDeckGoal}"...` : 'Evaluating card advantage, removal & win condition density...';
                    if (badgeEl) badgeEl.textContent = 'Synergy Analysis';
                } else if (elapsed >= 6) {
                    aiPct = Math.min(94, aiPct + 1.5);
                    aiStep = 4;
                    if (detailEl) detailEl.textContent = 'Synthesizing recommendations & cuts...';
                    if (phaseEl) phaseEl.textContent = 'Phase 4 / 4';
                    if (statusEl) statusEl.textContent = 'Drafting strategic rationale and high-impact swaps...';
                    if (badgeEl) badgeEl.textContent = 'AI Synthesis';
                }

                if (fillEl) fillEl.style.width = `${Math.min(100, Math.max(0, aiPct))}%`;
                if (pctEl) pctEl.textContent = `${Math.round(aiPct)}%`;

                const stepIds = ['aiStepCurve', 'aiStepPool', 'aiStepSynergy', 'aiStepRecommend'];
                stepIds.forEach((id, idx) => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    const num = idx + 1;
                    el.classList.remove('active', 'done');
                    if (num < aiStep) el.classList.add('done');
                    else if (num === aiStep) el.classList.add('active');
                });
            }, 300);

            const savedApiKey = getGeminiKeyLocal() || undefined;

            try {
                const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json' });
                let response = await fetch('/suggestImprovements', {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({
                        deck: targetDeck,
                        collection: currentCollectionData,
                        apiKey: savedApiKey,
                        deckGoal: activeAiDeckGoal || undefined
                    })
                });

                // Fallback to direct cloud function endpoint if hosting rewrite is pending
                if (response.status === 404 || response.status === 502 || response.status === 504) {
                    console.warn("Hosting rewrite unavailable, falling back to direct cloud function URL...");
                    response = await fetch(getFnUrlLocal('suggestImprovements', 'https://us-central1-commander-challenge.cloudfunctions.net/suggestImprovements'), {
                        method: 'POST',
                        headers: authHeaders,
                        body: JSON.stringify({
                            deck: targetDeck,
                            collection: currentCollectionData,
                            apiKey: savedApiKey,
                            deckGoal: activeAiDeckGoal || undefined
                        })
                    });
                }

                if (aiAnalysisInterval) {
                    clearInterval(aiAnalysisInterval);
                    aiAnalysisInterval = null;
                }

                if (!response.ok) {
                    const errData = await response.json().catch(() => ({}));
                    const errMsg = errData.error || `Server returned HTTP ${response.status}`;
                    renderAiError(errMsg);
                    return;
                }

                const data = await response.json();
                if (!data || !data.analysis) {
                    renderAiError("Received empty or invalid analysis from Gemini AI.");
                    return;
                }

                currentAiAnalysis = data.analysis;
                renderAiAnalysisResults(targetDeck, data.analysis);
            } catch (err) {
                if (aiAnalysisInterval) {
                    clearInterval(aiAnalysisInterval);
                    aiAnalysisInterval = null;
                }
                renderAiError(err.message || "Failed to communicate with AI optimization service.");
            }
        }

        function renderAiError(errMsg) {
            const bodyEl = document.getElementById('aiModalBody');
            if (!bodyEl) return;

            bodyEl.innerHTML = `
                <div style="padding: 2.5rem 1.5rem; text-align: center;">
                    <div style="font-size: 2.5rem; margin-bottom: 0.75rem;">⚠️</div>
                    <div style="font-weight: 800; font-size: 1.15rem; color: var(--status-missing); margin-bottom: 0.5rem;">AI Optimization Notice</div>
                    <div style="font-size: 0.9rem; color: var(--text-color); max-width: 500px; margin: 0 auto 1.5rem auto; line-height: 1.5;">
                        ${escapeHtml(errMsg)}
                    </div>
                    <div style="display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap;">
                        <button type="button" class="secondary-btn" onclick="renderAiSetupScreen()" style="font-weight: 700; padding: 0.5rem 1.2rem;">
                            ⚙️ Check Settings & Key
                        </button>
                        <button type="button" class="main-btn" onclick="startAiAnalysis()" style="font-weight: 700; padding: 0.5rem 1.2rem; width: auto;">
                            🔄 Try Again
                        </button>
                    </div>
                </div>`;
        }

        function renderAiAnalysisResults(deck, analysis) {
            const bodyEl = document.getElementById('aiModalBody');
            if (!bodyEl) return;

            const suggestions = analysis.suggestions || [];
            const hasUpgrades = analysis.hasImprovements && suggestions.length > 0;

            let html = '';

            // Overall Deck Assessment Box
            const engineBadge = analysis.engine === 'gemini' 
                ? `<span style="background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 20px; padding: 0.2rem 0.65rem; font-size: 0.76rem; color: #34d399; font-weight: 700;">✨ Gemini AI</span>`
                : `<span style="background: rgba(99, 102, 241, 0.15); border: 1px solid rgba(99, 102, 241, 0.3); border-radius: 20px; padding: 0.2rem 0.65rem; font-size: 0.76rem; color: #818cf8; font-weight: 700;">🧠 MTG Synergy Engine</span>`;

            html += `
                <div class="ai-overall-banner">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.6rem;">
                        <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                            <span style="font-weight: 800; font-size: 0.95rem; color: #c084fc; text-transform: uppercase; letter-spacing: 0.04em;">
                                🎯 Archetype: ${escapeHtml(analysis.deckArchetype || 'Custom Strategy')}
                            </span>
                            ${engineBadge}
                        </div>
                        <div style="display: flex; gap: 0.4rem; flex-wrap: wrap;">
                            <button type="button" class="secondary-btn" onclick="renderAiSetupScreen()" style="padding: 0.25rem 0.65rem; font-size: 0.8rem;" title="Select another deck or edit aim">🎯 Switch / Edit Aim</button>
                            <button type="button" class="secondary-btn" onclick="startAiAnalysis()" style="padding: 0.25rem 0.65rem; font-size: 0.8rem;" title="Re-evaluate deck with AI">🔄 Re-analyze</button>
                            ${hasUpgrades ? `<button type="button" class="secondary-btn" onclick="copyAllAiSwaps()" style="padding: 0.25rem 0.65rem; font-size: 0.8rem;" title="Copy all suggested adds & cuts">📋 Copy Swaps</button>` : ''}
                        </div>
                    </div>
                    ${activeAiDeckGoal ? `<div style="display: inline-flex; align-items: center; gap: 0.35rem; background: rgba(168, 85, 247, 0.15); border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 20px; padding: 0.2rem 0.65rem; font-size: 0.78rem; color: #c084fc; font-weight: 700; margin-bottom: 0.6rem;"><span>🎯 Stated Aim:</span> "${escapeHtml(activeAiDeckGoal)}"</div>` : ''}
                    <div style="font-size: 0.92rem; line-height: 1.55; color: var(--text-color);">
                        ${escapeHtml(analysis.overallAssessment || 'Deck analysis complete.')}
                    </div>
                </div>`;

            // If No Improvements Found
            if (!hasUpgrades) {
                html += `
                    <div style="padding: 2.5rem 1.5rem; text-align: center; background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: 14px;">
                        <div style="font-size: 3rem; margin-bottom: 0.75rem;">🎉</div>
                        <h4 style="margin: 0 0 0.5rem 0; font-size: 1.3rem; font-weight: 800; color: #34d399;">No Improvements Needed!</h4>
                        <p style="margin: 0 auto 1.5rem auto; max-width: 580px; font-size: 0.92rem; color: var(--text-color); line-height: 1.55;">
                            ${escapeHtml(analysis.noImprovementsReason || 'All available cards in your collection were evaluated, and your decklist is already running an optimal configuration with your current pool.')}
                        </p>
                        <button type="button" class="secondary-btn" onclick="renderAiSetupScreen()" style="padding: 0.5rem 1.25rem; font-weight: 700; margin: 0 auto;">
                            🎯 Choose Another Deck
                        </button>
                    </div>`;
                bodyEl.innerHTML = html;
                return;
            }

            // Suggestions Header
            html += `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; flex-wrap: wrap; gap: 0.5rem;">
                    <div style="font-weight: 800; font-size: 1.05rem;">
                        💡 Recommended Upgrades from Collection (${suggestions.length})
                    </div>
                    <span style="font-size: 0.8rem; color: var(--text-muted);">
                        Click cards to copy • Hover to preview artwork
                    </span>
                </div>`;

            // Suggestions List
            html += '<div style="display: flex; flex-direction: column; gap: 0.5rem;">';
            suggestions.forEach((sug, idx) => {
                const impactClass = sug.impactRating === 'High' ? 'ai-impact-high' : (sug.impactRating === 'Medium' ? 'ai-impact-medium' : 'ai-impact-synergy');
                const impactLabel = sug.impactRating === 'High' ? '🚀 High Impact' : (sug.impactRating === 'Medium' ? '⚡ Good Upgrade' : '✨ Synergy Tech');

                html += `
                    <div class="ai-suggestion-card" id="aiSuggestionCard_${idx}">
                        <!-- Top Header: Add Card Info & Badges -->
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 0.5rem;">
                            <div style="display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;">
                                <span style="background: rgba(16, 185, 129, 0.2); color: #34d399; font-weight: 800; font-size: 0.82rem; padding: 0.2rem 0.5rem; border-radius: 6px; border: 1px solid rgba(16, 185, 129, 0.4);">+ ADD</span>
                                <span class="card-name" style="font-size: 1.08rem; font-weight: 800;" data-scryfall-card="${escapeHtml(sug.addCardName)}" data-hover-card="${escapeHtml(sug.addCardName)}" title="Click to view on Scryfall • Hover to preview card">${escapeHtml(sug.addCardName)} <span style="font-size: 0.75rem; color: #a855f7; opacity: 0.85;">↗</span></span>
                            </div>
                            <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
                                ${sug.cmdrSynergyBadge ? `<span class="badge" style="background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.38); color: #fbbf24; font-weight: 700;">${escapeHtml(sug.cmdrSynergyBadge)}</span>` : ''}
                                ${sug.category ? `<span class="badge" style="background: var(--card-hover); color: var(--text-color);">${escapeHtml(sug.category)}</span>` : ''}
                                <span class="ai-impact-badge ${impactClass}">${impactLabel}</span>
                            </div>
                        </div>

                        <!-- Why Add Description -->
                        <div style="margin-top: 0.75rem; font-size: 0.9rem; line-height: 1.55; color: var(--text-color);">
                            <strong>Why it improves the deck:</strong> ${escapeHtml(sug.whyAdd)}
                        </div>

                        <!-- Swap Recommendation Toggle Button -->
                        <div style="margin-top: 0.85rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
                            <button type="button" class="secondary-btn" id="btnSwapToggle_${idx}" data-swap-toggle-idx="${idx}" style="font-weight: 700; font-size: 0.82rem; padding: 0.35rem 0.75rem; border-color: rgba(168, 85, 247, 0.4); color: #c084fc; background: rgba(168, 85, 247, 0.08);">
                                🔄 Recommended Swap: Cut "${escapeHtml(sug.recommendedCut || 'Card')}" ▾
                            </button>
                            <span style="font-size: 0.78rem; color: var(--text-muted);">${sug.available ? `${Number(sug.available)} unused copy available` : 'Unused in other decks'}</span>
                        </div>

                        <!-- Expandable Swap Block -->
                        <div class="ai-swap-container" id="aiSwapBox_${idx}" style="display: block;">
                            <div class="ai-swap-grid">
                                <!-- + ADD Card Box -->
                                <div class="ai-card-pill-add">
                                    <div style="font-size: 0.75rem; font-weight: 800; color: #34d399; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 0.25rem;">+ Add into Deck</div>
                                    <div class="card-name" style="font-weight: 700; font-size: 0.95rem;" data-scryfall-card="${escapeHtml(sug.addCardName)}" data-hover-card="${escapeHtml(sug.addCardName)}" title="Click to view on Scryfall • Hover to preview card">${escapeHtml(sug.addCardName)} ↗</div>
                                </div>

                                <!-- Swap Arrow -->
                                <div style="text-align: center; color: var(--text-muted); font-size: 1.25rem; font-weight: 800;">
                                    ↔
                                </div>

                                <!-- ↔ CUT Card Box -->
                                <div class="ai-card-pill-cut">
                                    <div style="font-size: 0.75rem; font-weight: 800; color: #f87171; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 0.25rem;">↔ Cut from Deck</div>
                                    <div class="card-name" style="font-weight: 700; font-size: 0.95rem; color: #fca5a5;" data-scryfall-card="${escapeHtml(sug.recommendedCut)}" data-hover-card="${escapeHtml(sug.recommendedCut)}" title="Click to view on Scryfall • Hover to preview card">${escapeHtml(sug.recommendedCut)} ↗</div>
                                </div>
                            </div>

                            <!-- Why This Swap Is Better -->
                            <div class="ai-rationale-box">
                                <strong>Why this swap is an upgrade:</strong> ${escapeHtml(sug.whySwap)}
                            </div>

                            <!-- Alternative Cuts -->
                            ${sug.alternativeCuts && sug.alternativeCuts.length > 0 ? `
                                <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.35rem; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                                    <span>Alternative cuts:</span>
                                    ${sug.alternativeCuts.map(alt => `<span class="badge" style="cursor: pointer;" data-scryfall-card="${escapeHtml(alt)}" data-hover-card="${escapeHtml(alt)}" title="Click to view on Scryfall • Hover to preview card">${escapeHtml(alt)} ↗</span>`).join('')}
                                </div>
                            ` : ''}
                        </div>
                    </div>`;
            });
            html += '</div>';

            bodyEl.innerHTML = html;
            delegateEventLocal(bodyEl, 'click', '[data-scryfall-card]', (e, el) => openInScryfall(el.dataset.scryfallCard, e));
            delegateEventLocal(bodyEl, 'mouseenter', '[data-hover-card]', (_, el) => bindHoverName(el, el.dataset.hoverCard));
            delegateEventLocal(bodyEl, 'click', '[data-swap-toggle-idx]', (_, el) => toggleAiSwapView(Number(el.dataset.swapToggleIdx)));
        }

        function toggleAiSwapView(idx) {
            const box = document.getElementById(`aiSwapBox_${idx}`);
            const btn = document.getElementById(`btnSwapToggle_${idx}`);
            if (!box || !btn) return;
            const isHidden = box.style.display === 'none';
            box.style.display = isHidden ? 'block' : 'none';
            btn.textContent = `🔄 Recommended Swap: Cut "${(currentAiAnalysis?.suggestions?.[idx]?.recommendedCut || 'Card')}" ${isHidden ? '▾' : '▸'}`;
        }

        function copyCardText(name, event) {
            if (event) event.stopPropagation();
            navigator.clipboard.writeText(name)
                .then(() => showToast(`Copied "${name}"!`))
                .catch(() => { });
        }

        function copyAllAiSwaps() {
            if (!currentAiAnalysis || !currentAiAnalysis.suggestions || currentAiAnalysis.suggestions.length === 0) {
                showToast("No suggestions to copy.");
                return;
            }

            const targetDeck = currentDecksData.find(d => String(d.id) === String(activeAiDeckId));
            const deckName = targetDeck ? targetDeck.name : 'Deck';

            let text = `=== Gemini AI Suggested Improvements for ${deckName} ===\n`;
            text += `Archetype: ${currentAiAnalysis.deckArchetype || 'Custom'}\n`;
            if (activeAiDeckGoal) {
                text += `Stated Aim: "${activeAiDeckGoal}"\n`;
            }
            text += `\n`;

            currentAiAnalysis.suggestions.forEach((sug, i) => {
                text += `${i + 1}. + ADD: ${sug.addCardName}\n`;
                text += `   ↔ CUT: ${sug.recommendedCut}\n`;
                text += `   Why Add: ${sug.whyAdd}\n`;
                text += `   Why Swap: ${sug.whySwap}\n\n`;
            });

            navigator.clipboard.writeText(text)
                .then(() => showToast(`Copied ${currentAiAnalysis.suggestions.length} swaps to clipboard!`))
                .catch(() => showToast("Failed to copy swaps."));
        }

        // ==================== CROSS-DECK RECOMMENDATIONS ENGINE ====================
        let activeCrossDeckDeckId = null;
        let activeCrossDeckFilter = 'all'; // 'all', 'spare', 'multi'
        let activeCrossDeckCategory = 'all';
        let activeCrossDeckRole = 'all';
        let activeCrossDeckSort = 'decks';
        let activeCrossDeckSearch = '';

        function getCardCategoryType(card) {
            if (card.category && !['Main', 'Sideboard', 'Maybeboard'].includes(card.category)) {
                return card.category;
            }
            const type = (card.typeLine || card.type || '').toLowerCase();
            if (type.includes('creature')) return 'Creatures';
            if (type.includes('planeswalker')) return 'Planeswalkers';
            if (type.includes('instant')) return 'Instants';
            if (type.includes('sorcery')) return 'Sorceries';
            if (type.includes('artifact')) return 'Artifacts';
            if (type.includes('enchantment')) return 'Enchantments';
            if (type.includes('battle')) return 'Battles';
            if (type.includes('land')) return 'Lands';
            return 'Spells';
        }

        function detectCardFunctionalRoles(card) {
            const roles = [];
            const name = (card.name || '').toLowerCase();
            const type = (card.typeLine || card.type || '').toLowerCase();

            // Ramp
            if (
                name.includes('sol ring') || name.includes('arcane signet') || name.includes('signet') ||
                name.includes('talisman') || name.includes('cultivate') || name.includes('kodama') ||
                name.includes('rampant growth') || name.includes('farseek') || name.includes('birds of paradise') ||
                name.includes('llanowar') || name.includes('elves of deep shadow') || name.includes('chromatic lantern') ||
                name.includes('thought vessel') || name.includes('mind stone') || name.includes('fellwar stone') ||
                name.includes('smothering tithe') || name.includes('dockside') || name.includes('nature\'s lore') ||
                name.includes('three visits') || name.includes('skyshroud claim') || name.includes('relic of legends') ||
                name.includes('cryptic trilobite') || name.includes('dowsing dagger')
            ) {
                roles.push('Ramp');
            }

            // Card Draw / Advantage
            if (
                name.includes('rhystic study') || name.includes('mystic remora') || name.includes('sylvan library') ||
                name.includes('esper sentinel') || name.includes('skullclamp') || name.includes('phyrexian arena') ||
                name.includes('windfall') || name.includes('wheel of fortune') || name.includes('guardian project') ||
                name.includes('beast whisperer') || name.includes('night\'s whisper') || name.includes('ponder') ||
                name.includes('brainstorm') || name.includes('preordain') || name.includes('fact or fiction') ||
                name.includes('read the bones') || name.includes('trouble in pairs') || name.includes('ledger shredder') ||
                name.includes('jeska\'s will') || name.includes('black market connections')
            ) {
                roles.push('Card Draw');
            }

            // Removal / Interaction
            if (
                name.includes('swords to plowshares') || name.includes('path to exile') || name.includes('beast within') ||
                name.includes('generous gift') || name.includes('chaos warp') || name.includes('pongify') ||
                name.includes('rapid hybridization') || name.includes('assassin\'s trophy') || name.includes('counterspell') ||
                name.includes('negate') || name.includes('swan song') || name.includes('fierce guardianship') ||
                name.includes('deflecting swat') || name.includes('deadly rollick') || name.includes('dovin\'s veto') ||
                name.includes('an offer you can\'t refuse') || name.includes('abrupt decay') || name.includes('infernal grasp') ||
                name.includes('feed the swarm') || name.includes('force of will') || name.includes('force of negation')
            ) {
                roles.push('Removal');
            }

            // Board Wipe
            if (
                name.includes('cyclonic rift') || name.includes('blasphemous act') || name.includes('toxic deluge') ||
                name.includes('wrath of god') || name.includes('farewell') || name.includes('damnation') ||
                name.includes('supreme verdict') || name.includes('vanquish the horde') || name.includes('vandalblast') ||
                name.includes('austere command') || name.includes('culling ritual')
            ) {
                roles.push('Board Wipe');
            }

            // Protection
            if (
                name.includes('heroic intervention') || name.includes('teferi\'s protection') || name.includes('lightning greaves') ||
                name.includes('swiftfoot boots') || name.includes('flawless maneuver') || name.includes('boros charm') ||
                name.includes('tamiyo\'s safekeeping') || name.includes('mithril coat') || name.includes('whispersilk cloak')
            ) {
                roles.push('Protection');
            }

            // Tutor
            if (
                name.includes('demonic tutor') || name.includes('vampiric tutor') || name.includes('enlightened tutor') ||
                name.includes('mystical tutor') || name.includes('worldly tutor') || name.includes('green sun\'s zenith') ||
                name.includes('chord of calling') || name.includes('gamble') || name.includes('imperial seal')
            ) {
                roles.push('Tutor');
            }

            // Lands / Fixing
            if (type.includes('land')) {
                roles.push('Mana Base');
            }

            if (roles.length === 0) {
                if (type.includes('creature')) roles.push('Creature');
                else if (type.includes('instant') || type.includes('sorcery')) roles.push('Spell');
                else roles.push('Synergy');
            }

            return roles;
        }

        /**
         * Scans the user's entered decks and collection, and recommends cards to add to the selected deck
         * that are currently already present in other decks the user has entered.
         * 
         * @param {string|number|null} targetDeckId - ID of deck to recommend cards for (defaults to activeDeckViewId)
         * @param {Object} options - Optional filters (searchVal, filterSpareOnly, categoryFilter, roleFilter, sortBy)
         * @returns {Object} Comprehensive recommendations and analysis result
         */
        function recommendCardsFromEnteredDecks(targetDeckId = null, options = {}) {
            if (!Array.isArray(currentDecksData) || currentDecksData.length === 0) {
                return {
                    success: false,
                    reason: 'not_scanned',
                    message: 'No decks have been scanned yet. Please enter decks and run comparison first.'
                };
            }

            // Determine target deck
            let targetDeck = null;
            if (targetDeckId && targetDeckId !== 'all') {
                targetDeck = currentDecksData.find(d => String(d.id) === String(targetDeckId) && !d.error);
            }
            if (!targetDeck) {
                if (activeDeckViewId && activeDeckViewId !== 'all') {
                    targetDeck = currentDecksData.find(d => String(d.id) === String(activeDeckViewId) && !d.error);
                }
            }
            if (!targetDeck) {
                targetDeck = currentDecksData.find(d => !d.error);
            }

            if (!targetDeck) {
                return {
                    success: false,
                    reason: 'no_target_deck',
                    message: 'Target deck not found among scanned decks.'
                };
            }

            const formatStr = String(targetDeck.deckFormat || targetDeck.format || 'Commander').toLowerCase();
            const isSingleton = /commander|edh|brawl|oathbreaker|highlander/i.test(formatStr) || true;

            // Map of cards already in target deck
            const targetCardsMap = new Map();
            (targetDeck.cards || []).forEach(c => {
                const clean = normalizeCardName(c.cleanName || c.name);
                if (clean) {
                    targetCardsMap.set(clean, (targetCardsMap.get(clean) || 0) + (c.quantity || 1));
                }
            });

            // Target deck color identity
            const targetColorSet = new Set();
            const resolvedDeckColors = resolveCardColorsClient(targetDeck);
            resolvedDeckColors.forEach(c => targetColorSet.add(c));
            (targetDeck.cards || []).forEach(c => {
                const cColors = resolveCardColorsClient(c);
                cColors.forEach(col => targetColorSet.add(col));
            });

            // Other entered decks
            const otherDecks = currentDecksData.filter(d => String(d.id) !== String(targetDeck.id) && !d.error);
            if (otherDecks.length === 0) {
                return {
                    success: false,
                    reason: 'single_deck',
                    message: `Only 1 deck entered ("${targetDeck.name}"). Enter at least 2 decks so cards from your other decks can be compared and recommended!`,
                    targetDeck: {
                        id: targetDeck.id,
                        name: targetDeck.name
                    }
                };
            }

            const basicLands = new Set([
                'plains', 'island', 'swamp', 'mountain', 'forest', 'wastes',
                'snow-covered plains', 'snow-covered island', 'snow-covered swamp',
                'snow-covered mountain', 'snow-covered forest'
            ]);

            // Scan candidate cards across all other entered decks
            const candidatesMap = new Map();
            let totalCardsScanned = 0;

            otherDecks.forEach(otherDeck => {
                (otherDeck.cards || []).forEach(card => {
                    totalCardsScanned++;
                    const clean = normalizeCardName(card.cleanName || card.name);
                    if (!clean || basicLands.has(clean)) return;

                    const typeLower = (card.typeLine || card.type || '').toLowerCase();
                    if (typeLower.includes('basic land')) return;

                    // Cannot add if already at max allowable copies in target deck
                    const currentCountInTarget = targetCardsMap.get(clean) || 0;
                    if (isSingleton && currentCountInTarget > 0) return;
                    if (!isSingleton && currentCountInTarget >= 4) return;

                    // Color identity legality
                    const cardColors = resolveCardColorsClient(card);
                    if (cardColors.length > 0 && targetColorSet.size > 0) {
                        const isColorLegal = cardColors.every(col => targetColorSet.has(col));
                        if (!isColorLegal) return;
                    } else if (cardColors.length > 0 && targetColorSet.size === 0) {
                        return; // Colorless deck cannot run colored cards
                    }

                    if (!candidatesMap.has(clean)) {
                        candidatesMap.set(clean, {
                            name: card.name,
                            cleanName: clean,
                            typeLine: card.typeLine || card.type || 'Spell',
                            category: getCardCategoryType(card),
                            manaCost: card.manaCost || card.mana_cost || '',
                            colors: cardColors,
                            sourceDecks: [{
                                id: otherDeck.id,
                                name: otherDeck.name,
                                platform: otherDeck.platform || 'archidekt',
                                quantity: card.quantity || 1
                            }],
                            otherDecksCount: 1,
                            totalCopiesInOtherDecks: card.quantity || 1
                        });
                    } else {
                        const existing = candidatesMap.get(clean);
                        const existingDeckEntry = existing.sourceDecks.find(d => String(d.id) === String(otherDeck.id));
                        if (existingDeckEntry) {
                            existingDeckEntry.quantity += (card.quantity || 1);
                        } else {
                            existing.sourceDecks.push({
                                id: otherDeck.id,
                                name: otherDeck.name,
                                platform: otherDeck.platform || 'archidekt',
                                quantity: card.quantity || 1
                            });
                            existing.otherDecksCount += 1;
                        }
                        existing.totalCopiesInOtherDecks += (card.quantity || 1);
                    }
                });
            });

            // Cross-reference with collection inventory
            const collectionLookup = new Map();
            (currentCollectionData || []).forEach(c => {
                const clean = normalizeCardName(c.cleanName || c.name);
                if (clean && !collectionLookup.has(clean)) {
                    collectionLookup.set(clean, c);
                }
            });

            const recommendations = [];

            candidatesMap.forEach((cand, clean) => {
                const coll = collectionLookup.get(clean);
                const owned = coll ? (coll.owned !== undefined ? coll.owned : 1) : cand.totalCopiesInOtherDecks;
                const inDecks = coll ? (coll.inDecks !== undefined ? coll.inDecks : cand.totalCopiesInOtherDecks) : cand.totalCopiesInOtherDecks;
                const spareInCollection = Math.max(0, owned - inDecks);
                const edhrecRank = coll?.edhrecRank || coll?.edhrecCommanderRank || 999999;
                const price = coll?.price || coll?.prices?.usd || null;
                const roles = detectCardFunctionalRoles(cand);
                const primaryRole = roles[0] || 'Synergy';

                // Personalized reasoning
                let reason = '';
                if (cand.otherDecksCount > 1) {
                    reason = `Core staple active in ${cand.otherDecksCount} of your other decks (${cand.sourceDecks.map(s => s.name).join(', ')}). `;
                } else {
                    reason = `Proven ${primaryRole.toLowerCase()} card currently run in your "${cand.sourceDecks[0].name}" deck. `;
                }
                if (spareInCollection > 0) {
                    reason += `You have ${spareInCollection} spare cop${spareInCollection > 1 ? 'ies' : 'y'} in your collection ready to add!`;
                } else {
                    reason += `In use in other decks (can be proxied, swapped, or transferred).`;
                }

                // Composite score
                let score = 0;
                score += cand.otherDecksCount * 35;
                if (spareInCollection > 0) score += 30;
                if (edhrecRank < 150) score += 25;
                else if (edhrecRank < 500) score += 18;
                else if (edhrecRank < 1500) score += 10;
                if (['Ramp', 'Card Draw', 'Removal', 'Board Wipe', 'Protection', 'Tutor'].includes(primaryRole)) {
                    score += 15;
                }

                recommendations.push({
                    name: cand.name,
                    cleanName: cand.cleanName,
                    typeLine: cand.typeLine,
                    category: cand.category,
                    manaCost: cand.manaCost,
                    colors: cand.colors,
                    roles: roles,
                    primaryRole: primaryRole,
                    sourceDecks: cand.sourceDecks,
                    otherDecksCount: cand.otherDecksCount,
                    totalCopiesInOtherDecks: cand.totalCopiesInOtherDecks,
                    owned: owned,
                    inDecks: inDecks,
                    spareInCollection: spareInCollection,
                    hasSpare: spareInCollection > 0,
                    edhrecRank: edhrecRank,
                    price: price,
                    reason: reason,
                    score: score
                });
            });

            const totalUnfiltered = recommendations.length;
            const totalSpare = recommendations.filter(r => r.spareInCollection > 0).length;
            const totalMulti = recommendations.filter(r => r.otherDecksCount > 1).length;

            // Apply filters
            let filtered = recommendations;
            if (options.filterSpareOnly) {
                filtered = filtered.filter(r => r.spareInCollection > 0);
            }
            if (options.minDeckFrequency && options.minDeckFrequency > 1) {
                filtered = filtered.filter(r => r.otherDecksCount >= options.minDeckFrequency);
            }
            if (options.categoryFilter && options.categoryFilter !== 'all') {
                filtered = filtered.filter(r => r.category === options.categoryFilter);
            }
            if (options.roleFilter && options.roleFilter !== 'all') {
                filtered = filtered.filter(r => r.roles.includes(options.roleFilter));
            }
            if (options.searchVal) {
                const s = options.searchVal.toLowerCase().trim();
                filtered = filtered.filter(r => 
                    r.name.toLowerCase().includes(s) || 
                    r.typeLine.toLowerCase().includes(s) ||
                    r.sourceDecks.some(d => d.name.toLowerCase().includes(s))
                );
            }

            const sortBy = options.sortBy || 'decks';
            if (sortBy === 'decks') {
                filtered.sort((a, b) => b.otherDecksCount - a.otherDecksCount || b.score - a.score || a.name.localeCompare(b.name));
            } else if (sortBy === 'score') {
                filtered.sort((a, b) => b.score - a.score || b.otherDecksCount - a.otherDecksCount || a.name.localeCompare(b.name));
            } else if (sortBy === 'spare') {
                filtered.sort((a, b) => b.spareInCollection - a.spareInCollection || b.otherDecksCount - a.otherDecksCount || a.name.localeCompare(b.name));
            } else if (sortBy === 'edhrec') {
                filtered.sort((a, b) => a.edhrecRank - b.edhrecRank || b.otherDecksCount - a.otherDecksCount);
            } else if (sortBy === 'name') {
                filtered.sort((a, b) => a.name.localeCompare(b.name));
            }

            return {
                success: true,
                targetDeck: {
                    id: targetDeck.id,
                    name: targetDeck.name,
                    colors: Array.from(targetColorSet),
                    totalCards: targetDeck.totalCards,
                    percentComplete: targetDeck.percentComplete
                },
                otherDecksScannedCount: otherDecks.length,
                otherDecks: otherDecks.map(d => ({ id: d.id, name: d.name, totalCards: d.totalCards })),
                totalCardsScanned: totalCardsScanned,
                totalRecommendations: totalUnfiltered,
                spareAvailableCount: totalSpare,
                multiDeckCount: totalMulti,
                recommendations: filtered
            };
        }

        function updateCrossDeckRecommendationsBadge() {
            const badge = document.getElementById('crossDeckCountBadge');
            if (!badge) return;

            if (!Array.isArray(currentDecksData) || currentDecksData.length < 2) {
                badge.textContent = '0';
                return;
            }

            let targetId = activeDeckViewId;
            if (!targetId || targetId === 'all') {
                const first = currentDecksData.find(d => !d.error);
                if (first) targetId = first.id;
            }

            const res = recommendCardsFromEnteredDecks(targetId);
            if (res && res.success) {
                badge.textContent = res.totalRecommendations;
            } else {
                badge.textContent = '0';
            }
        }

        function openCrossDeckRecommendationsModal(deckId) {
            const modal = document.getElementById('crossDeckModal');
            if (!modal) return;

            modal.style.display = 'flex';

            if (!currentDecksData || currentDecksData.length === 0) {
                renderCrossDeckNoDecksPrompt();
                return;
            }

            let targetId = deckId;
            if (!targetId || targetId === 'all') {
                if (activeDeckViewId && activeDeckViewId !== 'all') {
                    targetId = activeDeckViewId;
                } else {
                    const validDeck = currentDecksData.find(d => !d.error);
                    if (validDeck) targetId = validDeck.id;
                }
            }

            const targetDeck = currentDecksData.find(d => String(d.id) === String(targetId) && !d.error) || currentDecksData.find(d => !d.error);
            if (targetDeck) {
                activeCrossDeckDeckId = targetDeck.id;
            }

            renderCrossDeckModalContent();
        }

        function closeCrossDeckRecommendationsModal() {
            const modal = document.getElementById('crossDeckModal');
            if (modal) modal.style.display = 'none';
        }

        function onCrossDeckDeckSelect(deckId) {
            activeCrossDeckDeckId = deckId;
            renderCrossDeckModalContent();
            updateCrossDeckRecommendationsBadge();
        }

        function setCrossDeckStatusFilter(filter) {
            activeCrossDeckFilter = filter;
            renderCrossDeckModalContent();
        }

        function onCrossDeckSearchInput(val) {
            activeCrossDeckSearch = val || '';
            renderCrossDeckModalContent();
        }

        function clearCrossDeckSearch() {
            activeCrossDeckSearch = '';
            const input = document.getElementById('crossDeckSearchInput');
            if (input) input.value = '';
            renderCrossDeckModalContent();
        }

        function onCrossDeckCategoryChange(val) {
            activeCrossDeckCategory = val || 'all';
            renderCrossDeckModalContent();
        }

        function onCrossDeckRoleChange(val) {
            activeCrossDeckRole = val || 'all';
            renderCrossDeckModalContent();
        }

        function onCrossDeckSortChange(val) {
            activeCrossDeckSort = val || 'decks';
            renderCrossDeckModalContent();
        }

        function renderCrossDeckNoDecksPrompt() {
            const bodyEl = document.getElementById('crossDeckModalBody');
            document.getElementById('crossDeckModalTitle').textContent = "Cards in Other Entered Decks";
            document.getElementById('crossDeckModalSubtitle').textContent = "Cross-deck card recommendations";
            if (bodyEl) {
                bodyEl.innerHTML = `
                    <div style="padding: 3rem 1.5rem; text-align: center;">
                        <div style="font-size: 3.2rem; margin-bottom: 0.75rem;">🃏</div>
                        <h4 style="margin: 0 0 0.5rem 0; font-size: 1.25rem; font-weight: 800;">No Decks Scanned Yet</h4>
                        <p style="margin: 0 auto 1.5rem auto; max-width: 480px; font-size: 0.92rem; color: var(--text-muted); line-height: 1.55;">
                            Please enter at least 2 decks on the main page and click "Scan & Compare Decks" so we can recommend cards across your decks.
                        </p>
                        <button type="button" class="main-btn" style="max-width: 260px; margin: 0 auto;" onclick="closeCrossDeckRecommendationsModal(); runComparison();">
                            🚀 Scan & Compare Decks
                        </button>
                    </div>`;
            }
        }

        function renderCrossDeckModalContent() {
            const bodyEl = document.getElementById('crossDeckModalBody');
            if (!bodyEl) return;

            const targetDeck = currentDecksData.find(d => String(d.id) === String(activeCrossDeckDeckId)) || currentDecksData.find(d => !d.error);
            if (targetDeck) activeCrossDeckDeckId = targetDeck.id;

            const options = {
                searchVal: activeCrossDeckSearch,
                filterSpareOnly: activeCrossDeckFilter === 'spare',
                minDeckFrequency: activeCrossDeckFilter === 'multi' ? 2 : 1,
                categoryFilter: activeCrossDeckCategory,
                roleFilter: activeCrossDeckRole,
                sortBy: activeCrossDeckSort
            };

            const result = recommendCardsFromEnteredDecks(activeCrossDeckDeckId, options);

            // Populate deck picker options
            let deckOptionsHtml = '';
            currentDecksData.forEach(d => {
                if (d.error) return;
                const isSelected = String(d.id) === String(activeCrossDeckDeckId) ? 'selected' : '';
                deckOptionsHtml += `<option value="${escapeHtml(d.id)}" ${isSelected}>${escapeHtml(d.name)} (${Number(d.ownedCards) || 0}/${Number(d.totalCards) || 0} cards - ${Number(d.percentComplete) || 0}%)</option>`;
            });

            if (!result || !result.success) {
                bodyEl.innerHTML = `
                    <div style="max-width: 600px; margin: 0 auto; display: flex; flex-direction: column; gap: 1.15rem; padding: 0.5rem 0;">
                        <div style="background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.15rem;">
                            <label style="font-weight: 800; font-size: 0.95rem; margin-bottom: 0.5rem; display: flex; align-items: center; gap: 0.4rem;">
                                <span>🎯</span> Select Deck to Recommend Cards For:
                            </label>
                            <select style="width: 100%; font-size: 0.95rem; font-weight: 700; padding: 0.6rem 0.85rem; background-color: var(--card-bg); color: var(--text-color); border: 1px solid var(--border-color); border-radius: 8px; cursor: pointer;" onchange="onCrossDeckDeckSelect(this.value)">
                                ${deckOptionsHtml}
                            </select>
                        </div>
                        <div style="padding: 2.5rem 1.5rem; text-align: center; color: var(--text-muted); background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px;">
                            <div style="font-size: 2.5rem; margin-bottom: 0.75rem;">🎴</div>
                            <h4 style="margin: 0 0 0.5rem 0; font-size: 1.15rem; font-weight: 800; color: var(--text-color);">${result ? escapeHtml(result.message) : 'No recommendations available.'}</h4>
                            <p style="font-size: 0.88rem; max-width: 440px; margin: 0 auto; line-height: 1.5;">
                                Enter at least 2 decks into the comparator (e.g. paste URLs or decklists) to analyze shared cards and cross-deck additions!
                            </p>
                        </div>
                    </div>`;
                return;
            }

            document.getElementById('crossDeckModalTitle').textContent = `Cross-Deck Recommendations: ${result.targetDeck.name}`;
            document.getElementById('crossDeckModalSubtitle').textContent = `Found ${result.totalRecommendations} cards in ${result.otherDecksScannedCount} other entered decks matching ${result.targetDeck.colors.join('/') || 'Colorless'} colors`;

            const cards = result.recommendations || [];

            let cardsListHtml = '';
            if (cards.length === 0) {
                cardsListHtml = `
                    <div style="padding: 3rem 1.5rem; text-align: center; color: var(--text-muted); background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px;">
                        <div style="font-size: 2rem; margin-bottom: 0.5rem;">🔍</div>
                        <div style="font-weight: 700; font-size: 1.05rem; margin-bottom: 0.25rem;">No cards match your filter criteria.</div>
                        <div style="font-size: 0.85rem;">Try clearing your search or switching filters.</div>
                        <button type="button" class="secondary-btn" style="margin-top: 0.75rem;" onclick="clearCrossDeckSearch(); setCrossDeckStatusFilter('all');">Clear Filters</button>
                    </div>`;
            } else {
                cards.forEach(card => {
                    const safeCardNameAttr = escapeHtml(card.name || '');
                    const sourceDecksTags = card.sourceDecks.map(s => `
                        <span class="source-deck-tag" title="Present in ${escapeHtml(s.name)} (${Number(s.quantity) || 1}x)">
                            <span>🎴</span> ${escapeHtml(s.name)} (${Number(s.quantity) || 1}x)
                        </span>
                    `).join('');

                    const spareBadge = card.spareInCollection > 0
                        ? `<span class="spare-ready-badge"><span>🟢</span> ${Number(card.spareInCollection)} Spare in Collection</span>`
                        : `<span class="in-use-badge"><span>🟡</span> In Use (${Number(card.owned) || 0} owned / ${Number(card.inDecks) || 0} in decks)</span>`;

                    const manaCostDisplay = card.manaCost ? `<span style="font-family: monospace; font-size: 0.85rem; color: #38bdf8; margin-left: 0.4rem;">${escapeHtml(card.manaCost)}</span>` : '';
                    const priceDisplay = card.price ? `<span style="font-size: 0.8rem; color: #34d399; font-weight: 700; margin-left: 0.4rem;">$${Number(card.price).toFixed(2)}</span>` : '';

                    cardsListHtml += `
                        <div class="cross-deck-card-item">
                            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; flex-wrap: wrap;">
                                <div style="display: flex; flex-direction: column; gap: 0.3rem; flex: 1; min-width: 240px;">
                                    <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                                        <span class="card-name" style="font-size: 1.05rem; font-weight: 800; color: #f1f5f9; cursor: pointer;"
                                            data-scryfall-card="${safeCardNameAttr}"
                                            data-hover-card="${safeCardNameAttr}"
                                            title="Click to view on Scryfall • Hover to preview">
                                            ${safeCardNameAttr} ↗
                                        </span>
                                        ${manaCostDisplay}
                                        <span class="cross-deck-role-badge">⚡ ${escapeHtml(card.primaryRole)}</span>
                                        ${priceDisplay}
                                    </div>
                                    <div style="font-size: 0.82rem; color: var(--text-muted); display: flex; gap: 0.5rem; flex-wrap: wrap;">
                                        <span>${escapeHtml(card.typeLine)}</span> • 
                                        <span>EDHREC Rank #${card.edhrecRank < 900000 ? Number(card.edhrecRank) : 'N/A'}</span>
                                    </div>
                                </div>
                                <div style="display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center;">
                                    <button type="button" class="secondary-btn" style="padding: 0.3rem 0.65rem; font-size: 0.78rem;" data-copy-card-name="${safeCardNameAttr}" title="Copy card name">📋 Copy</button>
                                    <button type="button" class="secondary-btn" style="padding: 0.3rem 0.65rem; font-size: 0.78rem; border-color: rgba(16, 185, 129, 0.4); color: #34d399;" data-want-card-name="${safeCardNameAttr}" data-want-card-price="${Number(card.price) || 0.5}" title="Add to Trade Binder wishlist">➕ Want List</button>
                                </div>
                            </div>

                            <div style="display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; margin-top: 0.2rem;">
                                <span style="font-size: 0.78rem; font-weight: 700; color: var(--text-muted);">In Your Other Decks:</span>
                                ${sourceDecksTags}
                                ${spareBadge}
                            </div>

                            <div style="font-size: 0.86rem; color: #cbd5e1; line-height: 1.45; background: rgba(255, 255, 255, 0.025); border-left: 3px solid #38bdf8; padding: 0.5rem 0.75rem; border-radius: 0 6px 6px 0;">
                                💡 ${escapeHtml(card.reason)}
                            </div>
                        </div>
                    `;
                });
            }

            bodyEl.innerHTML = `
                <div style="display: flex; flex-direction: column; gap: 1rem;">
                    <!-- Deck Selector & Overview Banner -->
                    <div style="background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px; padding: 1rem 1.15rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
                        <div style="flex: 1; min-width: 220px;">
                            <label style="font-weight: 800; font-size: 0.86rem; margin-bottom: 0.35rem; display: flex; align-items: center; gap: 0.35rem;">
                                <span>🎯</span> Select Deck to Receive Recommendations:
                            </label>
                            <select id="crossDeckTargetSelector" style="width: 100%; font-size: 0.95rem; font-weight: 700; padding: 0.5rem 0.85rem; background-color: var(--card-bg); color: var(--text-color); border: 1px solid var(--border-color); border-radius: 8px; cursor: pointer;" onchange="onCrossDeckDeckSelect(this.value)">
                                ${deckOptionsHtml}
                            </select>
                        </div>
                        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;">
                            <button type="button" class="secondary-btn" style="padding: 0.45rem 0.85rem; font-size: 0.82rem;" onclick="copyAllCrossDeckRecommendations()" title="Copy list of all recommended cards to clipboard">📋 Copy All (${result.totalRecommendations})</button>
                        </div>
                    </div>

                    <!-- Summary Metrics Banner -->
                    <div class="cross-deck-summary-banner">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.6rem;">
                            <div style="display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;">
                                <span style="font-weight: 800; font-size: 0.95rem; color: #38bdf8;">
                                    ⚡ Cross-Deck Analysis for ${escapeHtml(result.targetDeck.name)}
                                </span>
                                <span style="font-size: 0.82rem; color: var(--text-muted);">
                                    (${escapeHtml(result.targetDeck.colors.join('/') || 'Colorless')} Identity)
                                </span>
                            </div>
                            <div style="font-size: 0.84rem; font-weight: 700; display: flex; gap: 0.6rem; flex-wrap: wrap;">
                                <span style="color: #c084fc;">🎴 ${result.otherDecksScannedCount} Other Decks</span> • 
                                <span style="color: #38bdf8;">⚡ ${result.totalRecommendations} Compatible Cards</span> • 
                                <span style="color: #34d399;">🟢 ${result.spareAvailableCount} Spare in Binder</span>
                            </div>
                        </div>
                    </div>

                    <!-- Controls: Search, Filters, Categories, Sort -->
                    <div style="background: var(--bg-color); border: 1px solid var(--border-color); padding: 0.85rem 1rem; border-radius: 12px; display: flex; flex-direction: column; gap: 0.65rem;">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
                            <div class="status-filters-group">
                                <button type="button" class="secondary-btn ${activeCrossDeckFilter === 'all' ? 'active' : ''}" onclick="setCrossDeckStatusFilter('all')">
                                    📋 All (${result.totalRecommendations})
                                </button>
                                <button type="button" class="secondary-btn ${activeCrossDeckFilter === 'spare' ? 'active' : ''}" onclick="setCrossDeckStatusFilter('spare')">
                                    🟢 Spare in Binder (${result.spareAvailableCount})
                                </button>
                                <button type="button" class="secondary-btn ${activeCrossDeckFilter === 'multi' ? 'active' : ''}" onclick="setCrossDeckStatusFilter('multi')">
                                    ⚡ 2+ Decks (${result.multiDeckCount})
                                </button>
                            </div>
                            <div style="font-size: 0.84rem; color: var(--text-muted); font-weight: 600;">
                                Showing: <strong style="color: #38bdf8;">${cards.length}</strong> / ${result.totalRecommendations}
                            </div>
                        </div>

                        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;">
                            <div class="search-bar-wrapper" style="flex: 1; min-width: 180px;">
                                <span class="search-bar-icon">🔍</span>
                                <input type="text" id="crossDeckSearchInput" class="search-bar-input" value="${escapeHtml(activeCrossDeckSearch)}" placeholder="Filter by card name, type, or deck..." oninput="onCrossDeckSearchInput(this.value)">
                                ${activeCrossDeckSearch ? '<button type="button" class="search-clear-btn" style="display: flex;" onclick="clearCrossDeckSearch()">✖</button>' : ''}
                            </div>

                            <select class="secondary-btn" style="padding: 0.45rem 0.75rem;" onchange="onCrossDeckRoleChange(this.value)">
                                <option value="all" ${activeCrossDeckRole === 'all' ? 'selected' : ''}>All Roles</option>
                                <option value="Ramp" ${activeCrossDeckRole === 'Ramp' ? 'selected' : ''}>⚡ Ramp</option>
                                <option value="Card Draw" ${activeCrossDeckRole === 'Card Draw' ? 'selected' : ''}>📖 Card Draw</option>
                                <option value="Removal" ${activeCrossDeckRole === 'Removal' ? 'selected' : ''}>🎯 Removal</option>
                                <option value="Board Wipe" ${activeCrossDeckRole === 'Board Wipe' ? 'selected' : ''}>💥 Board Wipe</option>
                                <option value="Protection" ${activeCrossDeckRole === 'Protection' ? 'selected' : ''}>🛡️ Protection</option>
                                <option value="Tutor" ${activeCrossDeckRole === 'Tutor' ? 'selected' : ''}>🔮 Tutor</option>
                                <option value="Mana Base" ${activeCrossDeckRole === 'Mana Base' ? 'selected' : ''}>🏔️ Mana Base</option>
                            </select>

                            <select class="secondary-btn" style="padding: 0.45rem 0.75rem;" onchange="onCrossDeckCategoryChange(this.value)">
                                <option value="all" ${activeCrossDeckCategory === 'all' ? 'selected' : ''}>All Types</option>
                                <option value="Creatures" ${activeCrossDeckCategory === 'Creatures' ? 'selected' : ''}>Creatures</option>
                                <option value="Instants" ${activeCrossDeckCategory === 'Instants' ? 'selected' : ''}>Instants</option>
                                <option value="Sorceries" ${activeCrossDeckCategory === 'Sorceries' ? 'selected' : ''}>Sorceries</option>
                                <option value="Artifacts" ${activeCrossDeckCategory === 'Artifacts' ? 'selected' : ''}>Artifacts</option>
                                <option value="Enchantments" ${activeCrossDeckCategory === 'Enchantments' ? 'selected' : ''}>Enchantments</option>
                                <option value="Lands" ${activeCrossDeckCategory === 'Lands' ? 'selected' : ''}>Lands</option>
                            </select>

                            <select class="secondary-btn" style="padding: 0.45rem 0.75rem;" onchange="onCrossDeckSortChange(this.value)">
                                <option value="decks" ${activeCrossDeckSort === 'decks' ? 'selected' : ''}>Sort: Most Decks Using</option>
                                <option value="score" ${activeCrossDeckSort === 'score' ? 'selected' : ''}>Sort: Recommendation Score</option>
                                <option value="spare" ${activeCrossDeckSort === 'spare' ? 'selected' : ''}>Sort: Spare Copies First</option>
                                <option value="edhrec" ${activeCrossDeckSort === 'edhrec' ? 'selected' : ''}>Sort: EDHREC Rank</option>
                                <option value="name" ${activeCrossDeckSort === 'name' ? 'selected' : ''}>Sort: Name (A-Z)</option>
                            </select>
                        </div>
                    </div>

                    <!-- Cards Recommendations List -->
                    <div style="display: flex; flex-direction: column; gap: 0.5rem;">
                        ${cardsListHtml}
                    </div>
                </div>
            `;
            delegateEventLocal(bodyEl, 'click', '[data-scryfall-card]', (e, el) => openInScryfall(el.dataset.scryfallCard, e));
            delegateEventLocal(bodyEl, 'mouseenter', '[data-hover-card]', (_, el) => bindHoverName(el, el.dataset.hoverCard));
            delegateEventLocal(bodyEl, 'click', '[data-copy-card-name]', (_, btn) => copyCardNameToClipboard(btn.dataset.copyCardName));
            delegateEventLocal(bodyEl, 'click', '[data-want-card-name]', (_, btn) => addCrossDeckCardToWants(btn.dataset.wantCardName, parseFloat(btn.dataset.wantCardPrice || '0.5') || 0.5));
        }

        function copyAllCrossDeckRecommendations() {
            const res = recommendCardsFromEnteredDecks(activeCrossDeckDeckId);
            if (!res || !res.success || !res.recommendations || res.recommendations.length === 0) {
                showToast("No recommendations to copy.");
                return;
            }

            let text = `=== Recommended Cards for "${res.targetDeck.name}" From Other Entered Decks ===\n`;
            text += `Format: ${res.targetDeck.format || 'Commander'} • Color Identity: ${res.targetDeck.colors.join('/') || 'Colorless'}\n`;
            text += `Total Cards Found Across ${res.otherDecksScannedCount} Decks: ${res.recommendations.length}\n\n`;

            res.recommendations.forEach((card, idx) => {
                const spareStr = card.spareInCollection > 0 ? ` [${card.spareInCollection} spare in collection]` : ` [In use in other decks]`;
                const deckListStr = card.sourceDecks.map(s => `${s.name} (${s.quantity}x)`).join(', ');
                text += `${idx + 1}. 1x ${card.name} (${card.typeLine}) - Role: ${card.primaryRole}${spareStr}\n`;
                text += `   In Decks: ${deckListStr}\n`;
                text += `   Reason: ${card.reason}\n\n`;
            });

            navigator.clipboard.writeText(text)
                .then(() => showToast(`Copied ${res.recommendations.length} recommendations to clipboard! 📋`))
                .catch(() => showToast("Failed to copy recommendations."));
        }

        function addCrossDeckCardToWants(cardName, price = 0.5) {
            if (typeof addToTradeBinder === 'function') {
                addToTradeBinder({
                    name: cardName,
                    priceUsd: price || 0.5,
                    type: 'want'
                });
                if (typeof saveTradeBinderToStorage === 'function') saveTradeBinderToStorage();
                if (typeof updateTradeBadge === 'function') updateTradeBadge();
                showToast(`Added "${cardName}" to your Trade Binder wishlist! 📋`);
            } else {
                showToast(`Added "${cardName}" to wants!`);
            }
        }

        // ==================== INVENTORY LIST LOGIC ====================

        function onInventorySearchInput(val) {
            const clearBtn = document.getElementById('inventorySearchClearBtn');
            if (clearBtn) {
                clearBtn.style.display = val && val.trim() ? 'flex' : 'none';
            }
            renderList();
        }

        function clearInventorySearch() {
            const input = document.getElementById('inventorySearch');
            if (input) input.value = '';
            const clearBtn = document.getElementById('inventorySearchClearBtn');
            if (clearBtn) clearBtn.style.display = 'none';
            renderList();
        }

        function getFilteredData() {
            const showUnusedOnly = document.getElementById('filterUnused')?.checked || false;
            const showMissingOnly = document.getElementById('filterMissing')?.checked || false;
            const showCommandersOnly = document.getElementById('filterCommandersOnly')?.checked || false;
            const sortOrder = document.getElementById('sortOrder')?.value || 'name';
            const colorFilter = document.getElementById('inventoryColorFilter')?.value || 'all';
            const catFilter = document.getElementById('inventoryCategoryFilter')?.value || 'all';
            const searchVal = (document.getElementById('inventorySearch')?.value || '').trim().toLowerCase();

            const totalCollectionCount = currentCollectionData.length;

            let data = currentCollectionData.filter(card => {
                if (showUnusedOnly && card.owned <= card.inDecks) return false;
                if (showMissingOnly && card.owned >= card.inDecks) return false;
                if (showCommandersOnly && !card.isCommander) return false;

                // Color Filter
                if (colorFilter !== 'all') {
                    const cardColors = resolveCardColorsClient(card);
                    if (colorFilter === 'colorless' && cardColors.length > 0) return false;
                    else if (colorFilter === 'multi' && cardColors.length < 2) return false;
                    else if (['W', 'U', 'B', 'R', 'G'].includes(colorFilter) && !cardColors.includes(colorFilter)) return false;
                }

                // Category / Type Filter
                if (catFilter !== 'all') {
                    const cardCat = (card.category || '').toLowerCase();
                    const cardType = (card.typeLine || '').toLowerCase();
                    const filterLower = catFilter.toLowerCase();
                    if (!cardCat.includes(filterLower) && !cardType.includes(filterLower)) return false;
                }

                // Dynamic Live Search across Name, Type, Mana, Colors, Deck Names
                if (searchVal) {
                    const matchName = (card.name || '').toLowerCase().includes(searchVal);
                    const matchType = (card.typeLine || '').toLowerCase().includes(searchVal);
                    const matchMana = (card.manaCost || '').toLowerCase().includes(searchVal);
                    const matchCat = (card.category || '').toLowerCase().includes(searchVal);
                    const matchColors = (card.colors || []).join('').toLowerCase().includes(searchVal);
                    const matchDecks = card.inDecksBreakdown
                        ? Object.keys(card.inDecksBreakdown).some(d => d.toLowerCase().includes(searchVal))
                        : false;

                    if (!matchName && !matchType && !matchMana && !matchCat && !matchColors && !matchDecks) {
                        return false;
                    }
                }

                return true;
            });

            // Update live counter badge
            const showCountEl = document.getElementById('inventoryShowingCount');
            const totCountEl = document.getElementById('inventoryTotalCount');
            if (showCountEl) showCountEl.textContent = data.length;
            if (totCountEl) totCountEl.textContent = totalCollectionCount;

            data.sort((a, b) => {
                if (sortOrder === 'name') {
                    return a.name.localeCompare(b.name);
                } else if (sortOrder === 'edhrec') {
                    const rankA = a.edhrecCommanderRank || a.edhrecRank || 999999;
                    const rankB = b.edhrecCommanderRank || b.edhrecRank || 999999;
                    return rankA - rankB || a.name.localeCompare(b.name);
                } else if (sortOrder === 'owned') {
                    return b.owned - a.owned;
                } else if (sortOrder === 'used') {
                    return b.inDecks - a.inDecks;
                } else if (sortOrder === 'available') {
                    const availA = a.owned - a.inDecks;
                    const availB = b.owned - b.inDecks;
                    return availB - availA;
                } else if (sortOrder === 'missing') {
                    const defA = Math.max(0, a.inDecks - a.owned);
                    const defB = Math.max(0, b.inDecks - b.owned);
                    return defB - defA;
                }
                return 0;
            });

            return data;
        }

        function renderList() {
            const collectionList = document.getElementById('collectionList');
            collectionList.innerHTML = '';

            const data = getFilteredData();
            if (data.length === 0) {
                collectionList.innerHTML = `
                    <li style="padding: 3rem 1.5rem; text-align: center; color: var(--text-muted);">
                        <div style="font-size: 2rem; margin-bottom: 0.5rem;">🔍</div>
                        <div style="font-weight: 700; font-size: 1.05rem; margin-bottom: 0.25rem;">No collection cards found matching your search.</div>
                        <button type="button" class="secondary-btn" style="margin-top: 0.75rem;" onclick="clearInventorySearch()">Clear Search Filter</button>
                    </li>`;
                return;
            }

            data.forEach(card => {
                const li = document.createElement('li');
                li.className = 'card-row-item';

                const leftDiv = document.createElement('div');
                leftDiv.className = 'card-row-left';

                const qtySpan = document.createElement('span');
                qtySpan.className = 'card-qty-badge';
                qtySpan.textContent = `${card.owned}x`;

                const detailsDiv = document.createElement('div');
                detailsDiv.className = 'card-details-block';

                const nameRow = document.createElement('div');
                nameRow.style.display = 'flex';
                nameRow.style.alignItems = 'center';
                nameRow.style.gap = '0.5rem';
                nameRow.style.flexWrap = 'wrap';

                const nameSpan = document.createElement('span');
                nameSpan.className = 'card-name';
                nameSpan.textContent = card.name;
                nameSpan.title = "Click to view on Scryfall • Hover to preview card";

                nameSpan.addEventListener('click', (e) => {
                    openInScryfall(card.name, e);
                });
                bindImageHover(nameSpan, card.name);

                nameRow.appendChild(nameSpan);

                if (card.isCommander) {
                    const commBadge = document.createElement('span');
                    commBadge.className = 'badge';
                    commBadge.style.background = 'rgba(168, 85, 247, 0.15)';
                    commBadge.style.color = '#c084fc';
                    commBadge.style.border = '1px solid rgba(168, 85, 247, 0.3)';
                    const edhRank = card.edhrecCommanderRank || card.edhrecRank;
                    commBadge.textContent = edhRank && edhRank < 999999 ? `👑 #${edhRank}` : '👑 Commander';
                    nameRow.appendChild(commBadge);
                }

                const metaDiv = document.createElement('div');
                metaDiv.className = 'card-meta-line';
                const mana = card.manaCost ? ` • ${card.manaCost}` : '';
                metaDiv.textContent = `${card.typeLine || card.category}${mana}`;

                detailsDiv.appendChild(nameRow);
                detailsDiv.appendChild(metaDiv);

                // Show explicit deck badges for each deck this card is in
                if (card.inDecksBreakdown && Object.keys(card.inDecksBreakdown).length > 0) {
                    const tagsDiv = document.createElement('div');
                    tagsDiv.className = 'deck-tags-container';
                    for (const [deckName, qty] of Object.entries(card.inDecksBreakdown)) {
                        const tag = document.createElement('span');
                        tag.className = 'deck-tag';
                        tag.textContent = `🎯 In: ${deckName} (${qty}x)`;
                        tagsDiv.appendChild(tag);
                    }
                    detailsDiv.appendChild(tagsDiv);
                }

                leftDiv.appendChild(qtySpan);
                leftDiv.appendChild(detailsDiv);

                const rightDiv = document.createElement('div');
                rightDiv.className = 'card-row-right';

                const statusSpan = document.createElement('span');
                if (card.inDecks > card.owned) {
                    statusSpan.className = 'status-missing';
                    const deficit = card.inDecks - card.owned;
                    statusSpan.textContent = `Missing ${deficit}x (Need ${card.inDecks})`;
                } else if (card.inDecks > 0) {
                    statusSpan.className = 'status-used';
                    statusSpan.textContent = `In decks (${card.inDecks}x)`;
                } else {
                    statusSpan.className = 'status-unused';
                    statusSpan.textContent = `Unused`;
                }

                rightDiv.appendChild(statusSpan);

                li.appendChild(leftDiv);
                li.appendChild(rightDiv);
                collectionList.appendChild(li);
            });
        }

        function exportCSV() {
            const data = getFilteredData();
            if (data.length === 0) {
                alert("No cards to export.");
                return;
            }

            let csvContent = "Name,Owned,In Decks,Available,Missing\n";
            data.forEach(card => {
                const safeName = card.name.replace(/"/g, '""');
                const available = Math.max(0, card.owned - card.inDecks);
                const missing = Math.max(0, card.inDecks - card.owned);
                csvContent += `"${safeName}",${card.owned},${card.inDecks},${available},${missing}\n`;
            });

            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            link.setAttribute("download", "archidekt_inventory.csv");
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }

        function copyToClipboard() {
            const unusedCards = currentCollectionData.filter(card => card.owned > card.inDecks);
            if (unusedCards.length === 0) {
                showToast("No unused cards to copy.");
                return;
            }

            const textContent = unusedCards.map(card => {
                const available = card.owned - card.inDecks;
                return `${available} ${card.name}`;
            }).join('\n');

            navigator.clipboard.writeText(textContent)
                .then(() => showToast("Unused cards copied to clipboard!"))
                .catch(() => showToast("Failed to copy cards."));
        }

        function showToast(msg) {
            let toast = document.getElementById('toastMsg');
            if (!toast) {
                toast = document.createElement('div');
                toast.id = 'toastMsg';
                toast.className = 'collection-toast';
                document.body.appendChild(toast);
            }
            toast.textContent = msg;
            toast.classList.add('show');
            setTimeout(() => toast.classList.remove('show'), 2200);
        }

        // ==================== SET CHECKLIST LOGIC ====================

        async function loadSetsList() {
            try {
                if (window.scryfallSets && window.scryfallSets.length > 0) {
                    allMagicSets = window.scryfallSets;
                    return;
                }
                const cached = sessionStorage.getItem('scryfall_sets');
                if (cached) {
                    allMagicSets = JSON.parse(cached);
                    return;
                }

                let res;
                if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
                    res = await fetch('https://api.scryfall.com/sets');
                } else {
                    try {
                        res = await fetch('/getSets', {
                            headers: await getProtectedAuthHeaders({})
                        });
                    } catch (e) {
                        res = null;
                    }
                    if (!res || !res.ok) {
                        res = await fetch('https://api.scryfall.com/sets');
                    }
                }

                if (res.ok) {
                    const data = await res.json();
                    allMagicSets = data.sets || (data.data ? data.data.map(s => ({
                        code: s.code.toLowerCase(),
                        name: s.name,
                        released_at: s.released_at || '',
                        set_type: s.set_type || 'expansion',
                        card_count: s.card_count || 0,
                        icon_svg_uri: s.icon_svg_uri || '',
                        digital: Boolean(s.digital)
                    })) : []);

                    sessionStorage.setItem('scryfall_sets', JSON.stringify(allMagicSets));
                }
            } catch (err) {
                console.warn("Could not preload set list:", err);
            }
        }

        function handleSetSearch(query) {
            const dropdown = document.getElementById('setDropdown');
            const trimmed = (query || '').trim().toLowerCase();

            if (!trimmed || allMagicSets.length === 0) {
                dropdown.style.display = 'none';
                return;
            }

            const matches = allMagicSets.filter(s =>
                s.code.toLowerCase() === trimmed ||
                s.code.toLowerCase().startsWith(trimmed) ||
                s.name.toLowerCase().includes(trimmed)
            ).slice(0, 15);

            if (matches.length === 0) {
                dropdown.style.display = 'none';
                return;
            }

            dropdown.innerHTML = '';
            matches.forEach(setObj => {
                const item = document.createElement('div');
                item.className = 'autocomplete-item';
                item.onclick = () => selectSet(setObj);

                const safeIconUri = setObj.icon_svg_uri ? safeHttpUrlLocal(setObj.icon_svg_uri, '') : '';
                const iconHtml = safeIconUri
                    ? `<img class="set-icon-img" src="${escapeHtml(safeIconUri)}" alt="${escapeHtml(setObj.code)}" onerror="this.style.display='none'">`
                    : '<span style="font-size: 1.1rem;">📦</span>';

                const year = setObj.released_at ? setObj.released_at.substring(0, 4) : '';
                const cardCount = setObj.card_count ? `${setObj.card_count} cards` : '';
                const meta = [year, cardCount].filter(Boolean).join(' • ');

                item.innerHTML = `
                    <div class="set-item-left">
                        ${iconHtml}
                        <div>
                            <div class="set-item-name">${escapeHtml(setObj.name)}</div>
                            ${meta ? `<div class="set-item-details">${escapeHtml(meta)}</div>` : ''}
                        </div>
                    </div>
                    <span class="badge badge-code">${escapeHtml((setObj.code || '').toUpperCase())}</span>
                `;
                dropdown.appendChild(item);
            });

            dropdown.style.display = 'block';
        }

        function selectSet(setObj) {
            selectedSet = setObj;
            document.getElementById('setSearchInput').value = '';
            document.getElementById('setDropdown').style.display = 'none';

            const selectedBox = document.getElementById('selectedSetBox');
            const nameEl = document.getElementById('selectedSetName');
            const metaEl = document.getElementById('selectedSetMeta');
            const iconEl = document.getElementById('selectedSetIcon');

            nameEl.textContent = setObj.name;
            const year = setObj.released_at ? setObj.released_at.substring(0, 4) : '';
            const count = setObj.card_count ? `${setObj.card_count} cards` : '';
            metaEl.textContent = [setObj.code.toUpperCase(), year, count].filter(Boolean).join(' • ');

            if (setObj.icon_svg_uri) {
                iconEl.src = setObj.icon_svg_uri;
                iconEl.style.display = 'inline-block';
            } else {
                iconEl.style.display = 'none';
            }

            selectedBox.style.display = 'flex';
            document.getElementById('quickSets').style.display = 'none';

            localStorage.setItem('archidekt_selectedSetCode', setObj.code);
            const hubEl = document.getElementById('view-collection-hub');
            if (hubEl && hubEl.classList.contains('active')) {
                const params = new URLSearchParams(window.location.search);
                params.set('setCode', setObj.code);
                window.history.replaceState({}, '', `${window.location.pathname}?${params}`);
            }
        }

        function selectSetByCode(code) {
            const clean = (code || '').toLowerCase().trim();
            const found = allMagicSets.find(s => s.code === clean);
            if (found) {
                selectSet(found);
            } else {
                selectSet({
                    code: clean,
                    name: clean.toUpperCase(),
                    released_at: '',
                    set_type: 'expansion',
                    card_count: 0,
                    icon_svg_uri: `https://svgs.scryfall.io/sets/${clean}.svg`
                });
            }
        }

        function clearSelectedSet() {
            selectedSet = null;
            document.getElementById('selectedSetBox').style.display = 'none';
            document.getElementById('quickSets').style.display = 'flex';
            document.getElementById('setSearchInput').focus();

            localStorage.removeItem('archidekt_selectedSetCode');
            const hubEl = document.getElementById('view-collection-hub');
            if (hubEl && hubEl.classList.contains('active')) {
                const params = new URLSearchParams(window.location.search);
                params.delete('setCode');
                const clean = params.toString();
                window.history.replaceState({}, '', clean ? `${window.location.pathname}?${clean}` : window.location.pathname);
            }
        }

        document.addEventListener('click', (e) => {
            const dropdown = document.getElementById('setDropdown');
            const input = document.getElementById('setSearchInput');
            if (dropdown && !dropdown.contains(e.target) && e.target !== input) {
                dropdown.style.display = 'none';
            }
        });

        async function runSetComparison(forceFresh = false) {
            const btn = document.getElementById('checkSetBtn');
            const syncBtn = document.getElementById('syncSetBtn');

            if (!selectedSet) {
                const searchVal = document.getElementById('setSearchInput')?.value.trim();
                if (searchVal) {
                    selectSetByCode(searchVal);
                } else {
                    alert("Please search and select a Magic set first.");
                    return;
                }
            }

            let collectionId = document.getElementById('collectionId')?.value.trim() || localStorage.getItem('archidekt_collectionId') || '';
            const collMatch = collectionId.match(/(?:archidekt\.com\/collections?\/)(\d+)/i);
            if (collMatch) collectionId = collMatch[1];
            else {
                const rawNum = collectionId.match(/\d+/);
                if (rawNum && /^\d+$/.test(collectionId)) collectionId = rawNum[0];
            }

            const csvInput = document.getElementById('csvUpload');
            const csvFile = csvInput && csvInput.files && csvInput.files.length > 0 ? csvInput.files[0] : null;

            let collectionCsvData = cachedParsedCsv || AppStorage.loadCsv();
            if (collectionCsvData && !cachedParsedCsv) cachedParsedCsv = collectionCsvData;

            if (forceFresh) {
                if (collectionId) {
                    AppStorage.clearArchidektCollection(collectionId);
                }
                currentCollectionData = [];
                cachedParsedCsv = null;
                collectionCsvData = null;
            }

            if (csvFile && !collectionCsvData) {
                try {
                    const csvText = await readCSVFile(csvFile);
                    collectionCsvData = parseCSV(csvText);
                    cachedParsedCsv = collectionCsvData;
                    AppStorage.saveCsv(collectionCsvData);
                    updateCollectionStatusBadge();
                } catch (e) {
                    alert("Error parsing CSV: " + e.message);
                    if (btn) {
                        btn.disabled = false;
                        btn.innerHTML = '<span>Check Set Progress</span>';
                    }
                    if (syncBtn) syncBtn.disabled = false;
                    return;
                }
            }

            // If we have an Archidekt collection ID and NO uploaded CSV:
            // Use stored or in-memory collection cards directly for sub-second execution with zero external API hits!
            if (!forceFresh && !collectionCsvData && collectionId) {
                const storedArch = AppStorage.loadArchidektCollection(collectionId);
                const candidate = (storedArch && storedArch.length > 0)
                    ? storedArch
                    : ((currentCollectionData && currentCollectionData.length > 0) ? currentCollectionData : null);

                if (candidate && candidate.length > 0) {
                    collectionCsvData = candidate;
                    currentCollectionData = candidate;
                    updateCollectionStatusBadge();
                }
            }

            if (!collectionId && !csvFile && !collectionCsvData) {
                alert("Please enter a Collection ID or upload a CSV collection in Step 1 first.");
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<span>Check Set Progress</span>';
                }
                if (syncBtn) syncBtn.disabled = false;
                return;
            }

            const matchMode = document.querySelector('input[name="matchMode"]:checked')?.value || 'exact';
            const includeBasicLands = document.getElementById('setIncludeBasicLands')?.checked;
            const setScope = document.getElementById('setScopeAllVariants')?.checked ? 'all' : 'distinct';

            const progressDashboard = document.getElementById('setProgressDashboard');
            const setResultsContainer = document.getElementById('setResultsContainer');

            if (btn) {
                btn.disabled = true;
                btn.innerHTML = forceFresh
                    ? '<span class="spinner"></span> Syncing collection from Archidekt...'
                    : '<span class="spinner"></span> Checking Set Progress...';
            }
            if (syncBtn) {
                syncBtn.disabled = true;
                syncBtn.innerHTML = '<span class="spinner"></span> Syncing...';
            }

            progressDashboard.style.display = 'none';
            setResultsContainer.style.display = 'none';

            // Pass collectionCsvData only when not forcing a fresh sync from Archidekt
            const validCollectionData = (!forceFresh && collectionCsvData && collectionCsvData.length > 0)
                ? collectionCsvData
                : undefined;

            const spLoadingCard = document.getElementById('setProgressLoadingCard');
            if (spLoadingCard) {
                spLoadingCard.style.display = 'block';
                spLoadingCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }

            const spStartTime = Date.now();
            let spPct = 14;
            let spStep = 1;

            updateSetProgressUI({
                title: `Scanning ${selectedSet ? selectedSet.name : 'Set'} Progress...`,
                status: `Retrieving card records and collector checklists for ${selectedSet ? selectedSet.name : 'set'}...`,
                badge: forceFresh ? 'Archidekt Fresh Sync' : 'Scanning Set Cards',
                pct: spPct,
                detailText: 'Querying card checklist from Scryfall...',
                phaseText: 'Phase 1 / 4',
                elapsedSec: 0,
                step: 1
            });

            const spTicker = setInterval(() => {
                const elapsed = Math.max(1, Math.round((Date.now() - spStartTime) / 1000));
                if (elapsed >= 1 && elapsed < 3) {
                    spPct = Math.min(48, spPct + 6);
                    spStep = 2;
                    updateSetProgressUI({
                        status: forceFresh ? 'Pulling updated collection cards from Archidekt...' : 'Loading collection inventory & owned counts...',
                        badge: forceFresh ? 'Syncing Collection' : 'Collection Inventory',
                        pct: spPct,
                        detailText: 'Validating owned cards in inventory...',
                        phaseText: 'Phase 2 / 4',
                        elapsedSec: elapsed,
                        step: spStep
                    });
                } else if (elapsed >= 3 && elapsed < 5) {
                    spPct = Math.min(78, spPct + 4);
                    spStep = 3;
                    updateSetProgressUI({
                        status: `Matching owned cards against set printings (${matchMode === 'exact' ? 'Exact printings' : 'Any edition'})...`,
                        badge: 'Card Matching',
                        pct: spPct,
                        detailText: 'Analyzing set numbers and card finishes...',
                        phaseText: 'Phase 3 / 4',
                        elapsedSec: elapsed,
                        step: spStep
                    });
                } else if (elapsed >= 5) {
                    spPct = Math.min(94, spPct + 1.5);
                    spStep = 4;
                    updateSetProgressUI({
                        status: 'Calculating set completion percentage, rarities & market pricing...',
                        badge: 'Completion Metrics',
                        pct: spPct,
                        detailText: 'Compiling dashboard metrics...',
                        phaseText: 'Phase 4 / 4',
                        elapsedSec: elapsed,
                        step: spStep
                    });
                } else {
                    updateSetProgressUI({ elapsedSec: elapsed, pct: spPct, step: spStep });
                }
            }, 300);

            try {
                const maxAttempts = 3;
                let attempt = 0;
                let data = null;

                while (attempt < maxAttempts) {
                    attempt++;
                    try {
                        // Try direct Cloud Function endpoint if Firebase Hosting rewrite hit gateway timeout
                        const endpoint = (attempt === 1)
                            ? '/checkSetProgress'
                            : getFnUrlLocal('checkSetProgress', 'https://us-central1-commander-challenge.cloudfunctions.net/checkSetProgress');

                        if (attempt > 1 && btn) {
                            btn.innerHTML = '<span class="spinner"></span> Loading set results...';
                        }

                        const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json' });
                        let response = await fetch(endpoint, {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify({
                                collectionId,
                                collectionData: validCollectionData,
                                setCode: selectedSet.code,
                                matchMode,
                                includeBasicLands,
                                setScope,
                                forceFresh: Boolean(forceFresh)
                            })
                        });

                        if (!response.ok && (response.status === 502 || response.status === 504)) {
                            if (attempt < maxAttempts) {
                                console.warn(`[checkSetProgress] Gateway ${response.status} on attempt ${attempt}. Waiting 2.5s for background cache to finish, then retrying...`);
                                if (btn) btn.innerHTML = '<span class="spinner"></span> Finalizing scan cache...';
                                await new Promise(r => setTimeout(r, 2500));
                                continue;
                            }
                        }

                        try {
                            data = await response.json();
                        } catch (parseError) {
                            if ((response.status === 502 || response.status === 504) && attempt < maxAttempts) {
                                console.warn(`[checkSetProgress] Parse error on gateway ${response.status}. Retrying in 2.5s...`);
                                if (btn) btn.innerHTML = '<span class="spinner"></span> Finalizing scan cache...';
                                await new Promise(r => setTimeout(r, 2500));
                                continue;
                            }
                            if (response.status === 502 || response.status === 504) {
                                throw new Error("Set scan timed out on the gateway. The collection and set are now cached in memory — please click 'Check Set Progress' again to complete immediately.");
                            }
                            throw new Error(`Server returned status ${response.status} without valid JSON.`);
                        }

                        if (!response.ok || data.error) {
                            if ((response.status === 502 || response.status === 504) && attempt < maxAttempts) {
                                if (btn) btn.innerHTML = '<span class="spinner"></span> Finalizing scan cache...';
                                await new Promise(r => setTimeout(r, 2500));
                                continue;
                            }
                            throw new Error(data.error || "Failed to compare set progress.");
                        }

                        // Successfully received valid data
                        break;
                    } catch (fetchErr) {
                        if (attempt >= maxAttempts) {
                            throw fetchErr;
                        }
                        console.warn(`[checkSetProgress] Attempt ${attempt} failed: ${fetchErr.message}. Retrying in 2.5s...`);
                        if (btn) btn.innerHTML = '<span class="spinner"></span> Finishing scan in background...';
                        await new Promise(r => setTimeout(r, 2500));
                    }
                }

                clearInterval(spTicker);
                const spTotalElapsed = Math.max(1, Math.round((Date.now() - spStartTime) / 1000));
                updateSetProgressUI({
                    title: 'Set Progress Scan Complete!',
                    status: 'Checklist analyzed and owned cards matched.',
                    badge: 'Scan Complete',
                    pct: 100,
                    detailText: 'Displaying set completion dashboard...',
                    phaseText: 'Finished',
                    elapsedSec: spTotalElapsed,
                    step: 5
                });
                await new Promise(r => setTimeout(r, 400));
                if (spLoadingCard) spLoadingCard.style.display = 'none';

                currentSetData = data;
                // If backend returned collection cards, cache locally for sub-second future lookups
                if (data.cachedCollectionData && Array.isArray(data.cachedCollectionData) && data.cachedCollectionData.length > 0) {
                    currentCollectionData = data.cachedCollectionData;
                    if (collectionId) AppStorage.saveArchidektCollection(collectionId, data.cachedCollectionData);
                    updateCollectionStatusBadge();
                    if (forceFresh) {
                        showToast(`✓ Synced ${data.cachedCollectionData.length.toLocaleString()} cards from Archidekt!`);
                    }
                }

                renderSetDashboard(data);
                renderSetCardsList();

                progressDashboard.style.display = 'block';
                setResultsContainer.style.display = 'block';
                progressDashboard.scrollIntoView({ behavior: 'smooth' });
            } catch (err) {
                clearInterval(spTicker);
                if (spLoadingCard) spLoadingCard.style.display = 'none';
                alert(`Error: ${err.message}`);
            } finally {
                clearInterval(spTicker);
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<span>Check Set Progress</span>';
                }
                if (syncBtn) {
                    syncBtn.disabled = false;
                    syncBtn.innerHTML = '<span>🔄 Sync & Check</span>';
                }
            }
        }

        function renderSetDashboard(data) {
            const { setInfo, summary, rarityStats } = data;
            const curr = getMarketCurrency();

            document.getElementById('dashSetName').textContent = setInfo.name || selectedSet.name;
            document.getElementById('dashSetBadge').textContent = (setInfo.code || selectedSet.code).toUpperCase();
            const iconEl = document.getElementById('dashSetIcon');
            if (setInfo.icon_svg_uri || selectedSet.icon_svg_uri) {
                iconEl.src = safeHttpUrlLocal(setInfo.icon_svg_uri || selectedSet.icon_svg_uri, '');
                iconEl.style.display = 'inline-block';
            } else {
                iconEl.style.display = 'none';
            }

            document.getElementById('heroPercent').textContent = `${summary.percentCollected}%`;
            document.getElementById('heroSubtitle').textContent = `${summary.collectedCards} / ${summary.totalCards} Cards Collected • ${summary.missingCards} Missing`;
            document.getElementById('heroProgressBar').style.width = `${summary.percentCollected}%`;

            document.getElementById('factSetTotal').textContent = summary.totalCards;
            document.getElementById('factSetCollected').textContent = summary.collectedCards;
            document.getElementById('factSetMissing').textContent = summary.missingCards;

            const missingVal = currentMarket === 'cardmarket' ? summary.estMissingValue?.eur : summary.estMissingValue?.usd;
            const ownedVal = currentMarket === 'cardmarket' ? summary.estOwnedValue?.eur : summary.estOwnedValue?.usd;
            document.getElementById('factSetCost').textContent = missingVal != null ? `${curr}${Number(missingVal).toFixed(2)}` : `${curr}0.00`;
            document.getElementById('factSetOwnedValue').textContent = ownedVal != null ? `${curr}${Number(ownedVal).toFixed(2)}` : `${curr}0.00`;

            const rarityGrid = document.getElementById('rarityGrid');
            rarityGrid.innerHTML = '';
            const rarityOrder = ['mythic', 'rare', 'uncommon', 'common'];
            const rarityColors = {
                mythic: 'var(--rarity-mythic)',
                rare: 'var(--rarity-rare)',
                uncommon: 'var(--rarity-uncommon)',
                common: 'var(--rarity-common)'
            };

            rarityOrder.forEach(rKey => {
                const r = rarityStats[rKey];
                if (!r || r.total === 0) return;
                const card = document.createElement('div');
                card.className = 'rarity-card';
                card.innerHTML = `
                    <div class="rarity-header">
                        <span class="badge badge-${rKey}">${rKey.toUpperCase()}</span>
                        <span style="font-weight: 700;">${r.collected}/${r.total} <span style="font-weight: normal; color: var(--text-muted); font-size: 0.8em;">(${r.pct}%)</span></span>
                    </div>
                    <div class="rarity-track">
                        <div class="rarity-fill" style="width: ${r.pct}%; background-color: ${rarityColors[rKey]};"></div>
                    </div>
                    ${r.missing > 0 ? `<div style="font-size: 0.78rem; color: var(--status-missing); margin-top: 0.2rem;">${r.missing} missing • Est. ${curr}${(currentMarket === 'cardmarket' ? (r.estMissingUsd * 0.92) : r.estMissingUsd).toFixed(2)}</div>` : '<div style="font-size: 0.78rem; color: var(--status-used); margin-top: 0.2rem;">100% Complete! 🎉</div>'}
                `;
                rarityGrid.appendChild(card);
            });

            document.getElementById('countTabMissing').textContent = summary.missingCards;
            document.getElementById('countTabCollected').textContent = summary.collectedCards;
            document.getElementById('countTabAll').textContent = summary.totalCards;
        }

        function setListStatusFilter(status) {
            setStatusFilter = status;
            document.getElementById('btnFilterMissing').classList.toggle('active', status === 'missing');
            document.getElementById('btnFilterCollected').classList.toggle('active', status === 'collected');
            document.getElementById('btnFilterAll').classList.toggle('active', status === 'all');
            renderSetCardsList();
        }

        function getFilteredSetCards() {
            if (!currentSetData || !currentSetData.cards) return [];
            const searchVal = document.getElementById('cardSearchFilter').value.trim().toLowerCase();
            const rarityVal = document.getElementById('rarityFilter').value;
            const sortVal = document.getElementById('setSortOrder').value;

            let filtered = currentSetData.cards.filter(c => {
                if (setStatusFilter === 'missing' && c.is_collected) return false;
                if (setStatusFilter === 'collected' && !c.is_collected) return false;

                if (searchVal && !c.name.toLowerCase().includes(searchVal) && !c.type_line.toLowerCase().includes(searchVal)) {
                    return false;
                }

                if (rarityVal !== 'all' && c.rarity !== rarityVal) return false;

                return true;
            });

            filtered.sort((a, b) => {
                if (sortVal === 'number') {
                    const numA = parseInt(a.collector_number) || 99999;
                    const numB = parseInt(b.collector_number) || 99999;
                    return numA - numB || a.collector_number.localeCompare(b.collector_number);
                } else if (sortVal === 'name') {
                    return a.name.localeCompare(b.name);
                } else if (sortVal === 'price_desc') {
                    const pA = getCardMarketNumericPrice(a.prices, a.finish || a.card_finish) || (a.prices?.numericUsd || 0);
                    const pB = getCardMarketNumericPrice(b.prices, b.finish || b.card_finish) || (b.prices?.numericUsd || 0);
                    return pB - pA;
                } else if (sortVal === 'price_asc') {
                    const pA = getCardMarketNumericPrice(a.prices, a.finish || a.card_finish) || (a.prices?.numericUsd || 0);
                    const pB = getCardMarketNumericPrice(b.prices, b.finish || b.card_finish) || (b.prices?.numericUsd || 0);
                    return pA - pB;
                } else if (sortVal === 'rarity') {
                    const ranks = { mythic: 4, rare: 3, uncommon: 2, common: 1, special: 0 };
                    return (ranks[b.rarity] || 0) - (ranks[a.rarity] || 0);
                }
                return 0;
            });

            return filtered;
        }

        function renderSetCardsList() {
            const ul = document.getElementById('setCardsListUl');
            ul.innerHTML = '';
            const cards = getFilteredSetCards();
            const curr = getMarketCurrency();

            if (cards.length === 0) {
                ul.innerHTML = '<li style="padding: 2.5rem 1.5rem; text-align: center; color: var(--text-muted);">No cards match the selected filters.</li>';
                return;
            }

            cards.forEach(c => {
                const li = document.createElement('li');
                li.className = 'card-row-item';

                const ownedQty = c.owned_qty || 0;
                const inDecks = c.in_decks || 0;
                const isCollected = Boolean(c.is_collected);
                const exactSetQty = c.exact_set_qty || 0;
                const thisSetTotalQty = c.this_set_total_qty || exactSetQty;
                const totalOwnedAcrossAnySet = c.total_owned_across_any_set || 0;
                const otherEditionsSummary = c.other_editions_summary || '';
                const sameSetVariantsSummary = c.same_set_variants_summary || '';
                const otherSetsCount = c.other_sets_qty != null ? c.other_sets_qty : Math.max(0, totalOwnedAcrossAnySet - thisSetTotalQty);
                const isReprintFromOtherSet = isCollected && exactSetQty === 0 && otherSetsCount > 0;
                const activeFinish = c.finish || c.card_finish || c.owned_finish || 'Normal';

                const leftDiv = document.createElement('div');
                leftDiv.className = 'card-row-left';

                const numSpan = document.createElement('span');
                numSpan.className = 'card-collector-num';
                numSpan.textContent = `#${c.collector_number}`;

                // Detailed finishes description for title tooltip
                const finishesText = (c.finishes_breakdown && c.finishes_breakdown.length > 0)
                    ? c.finishes_breakdown.map(f => `${f.quantity}x ${f.finish}`).join(', ')
                    : activeFinish;

                // Prominent Quantity Badge
                const qtyBadge = document.createElement('span');
                qtyBadge.className = 'card-qty-badge';
                if (isCollected) {
                    if (isReprintFromOtherSet) {
                        qtyBadge.style.background = 'rgba(56, 189, 248, 0.15)';
                        qtyBadge.style.color = '#38bdf8';
                        qtyBadge.style.borderColor = 'rgba(56, 189, 248, 0.35)';
                        qtyBadge.textContent = `${ownedQty}x`;
                        qtyBadge.title = `Collected via reprint (${otherEditionsSummary || 'other set'}) • 0x in this set`;
                    } else {
                        qtyBadge.style.background = 'rgba(16, 185, 129, 0.15)';
                        qtyBadge.style.color = '#34d399';
                        qtyBadge.style.borderColor = 'rgba(16, 185, 129, 0.35)';
                        qtyBadge.textContent = `${ownedQty}x`;
                        qtyBadge.title = `You own ${ownedQty} ${ownedQty === 1 ? 'copy' : 'copies'} from this set (${finishesText})`;
                    }
                } else {
                    qtyBadge.style.background = 'rgba(239, 68, 68, 0.1)';
                    qtyBadge.style.color = '#f87171';
                    qtyBadge.style.borderColor = 'rgba(239, 68, 68, 0.25)';
                    qtyBadge.textContent = `0x`;
                    qtyBadge.title = otherSetsCount > 0
                        ? `Missing from this set (owned in other set: ${otherEditionsSummary})`
                        : `Missing from collection`;
                }

                const detailsDiv = document.createElement('div');
                detailsDiv.className = 'card-details-block';

                const nameSpan = document.createElement('span');
                nameSpan.className = 'card-name';
                nameSpan.textContent = c.name;
                nameSpan.title = "Click to view on Scryfall • Hover to preview card";
                nameSpan.onclick = (e) => {
                    openInScryfall(c.name, e);
                };
                bindImageHover(nameSpan, c.name, c.image_url);

                const metaSpan = document.createElement('div');
                metaSpan.className = 'card-meta-line';
                metaSpan.style.display = 'flex';
                metaSpan.style.alignItems = 'center';
                metaSpan.style.gap = '0.4rem';
                metaSpan.style.flexWrap = 'wrap';
                metaSpan.style.marginTop = '0.2rem';

                const safeRarity = escapeHtml(c.rarity || '');
                const safeRarityClass = String(c.rarity || '').replace(/[^a-zA-Z0-9_-]/g, '');
                const rarityBadge = `<span class="badge badge-${safeRarityClass}">${safeRarity.toUpperCase()}</span>`;

                // Render finish badges: if user owns multiple finishes (e.g. 1 Normal and 1 Foil), render BOTH!
                let finishBadgesHtml = '';
                if (isCollected && Array.isArray(c.finishes_breakdown) && c.finishes_breakdown.length > 0) {
                    const showNormalBadge = c.finishes_breakdown.length > 1 || c.finishes_breakdown[0].finish !== 'Normal';
                    finishBadgesHtml = c.finishes_breakdown.map(fb => {
                        const qtyPrefix = fb.quantity > 1 ? `${fb.quantity}x ` : '1x ';
                        return renderFinishBadge(fb.finish, qtyPrefix, showNormalBadge);
                    }).filter(Boolean).join(' ');
                } else {
                    finishBadgesHtml = renderFinishBadge(activeFinish);
                }

                const mana = c.mana_cost ? `<span style="color: var(--text-muted); font-size: 0.82rem;">${escapeHtml(c.mana_cost)}</span>` : '';
                const typeText = `<span style="color: var(--text-muted); font-size: 0.82rem;">${escapeHtml(c.type_line)}</span>`;

                const safeOtherEditions = otherEditionsSummary ? escapeHtml(otherEditionsSummary) : '';
                const safeSameSetVariants = sameSetVariantsSummary ? escapeHtml(sameSetVariantsSummary) : '';

                let editionPill = '';
                if (isCollected) {
                    if (isReprintFromOtherSet) {
                        editionPill = `<span class="badge" style="background: rgba(56, 189, 248, 0.12); color: #38bdf8; font-size: 0.74rem; border: 1px solid rgba(56, 189, 248, 0.3);">Reprint: 0x this set • ${otherSetsCount}x other${safeOtherEditions ? ' (' + safeOtherEditions + ')' : ''}</span>`;
                    } else {
                        if (safeSameSetVariants) {
                            editionPill += `<span class="badge" style="background: rgba(168, 85, 247, 0.12); color: #c084fc; font-size: 0.72rem; border: 1px solid rgba(168, 85, 247, 0.3);" title="You also own another printing/variant of this card in this set">🎨 Also in set: ${safeSameSetVariants}</span> `;
                        }
                        if (otherSetsCount > 0) {
                            editionPill += `<span class="badge" style="background: rgba(255, 255, 255, 0.05); color: var(--text-muted); font-size: 0.72rem;">(${exactSetQty}x this set • ${otherSetsCount}x other sets${safeOtherEditions ? ': ' + safeOtherEditions : ''})</span>`;
                        }
                    }
                } else if (otherSetsCount > 0) {
                    editionPill = `<span class="badge" style="background: rgba(234, 179, 8, 0.12); color: #facc15; font-size: 0.74rem; border: 1px solid rgba(234, 179, 8, 0.3);" title="You own copies from a different set">⚠️ Owned in other set (${otherSetsCount}x total${safeOtherEditions ? ': ' + safeOtherEditions : ''})</span>`;
                }

                metaSpan.innerHTML = `${rarityBadge} ${finishBadgesHtml} ${typeText} ${mana} ${editionPill}`;

                detailsDiv.appendChild(nameSpan);
                detailsDiv.appendChild(metaSpan);

                leftDiv.appendChild(numSpan);
                leftDiv.appendChild(qtyBadge);
                leftDiv.appendChild(detailsDiv);

                const rightDiv = document.createElement('div');
                rightDiv.className = 'card-row-right';
                rightDiv.style.display = 'flex';
                rightDiv.style.alignItems = 'center';
                rightDiv.style.gap = '0.75rem';

                const cardNumericPrice = getCardMarketNumericPrice(c.prices, activeFinish);
                if (cardNumericPrice > 0) {
                    const priceSpan = document.createElement('span');
                    priceSpan.className = 'card-price-tag';
                    priceSpan.textContent = `${curr}${cardNumericPrice.toFixed(2)}`;
                    rightDiv.appendChild(priceSpan);
                }

                const statusSpan = document.createElement('span');
                if (isCollected) {
                    if (isReprintFromOtherSet) {
                        statusSpan.className = 'status-owned';
                        statusSpan.style.background = 'rgba(56, 189, 248, 0.15)';
                        statusSpan.style.color = '#38bdf8';
                        statusSpan.style.border = '1px solid rgba(56, 189, 248, 0.3)';
                        statusSpan.textContent = `Reprint (${otherEditionsSummary || 'Other Set'})`;
                    } else {
                        statusSpan.className = 'status-owned';
                        statusSpan.textContent = ownedQty > 1 ? `Collected (${ownedQty}x)` : `Collected (1x)`;
                    }
                } else {
                    statusSpan.className = 'status-missing';
                    statusSpan.textContent = `Missing (0x)`;
                }
                rightDiv.appendChild(statusSpan);

                // Trade Binder Action Buttons Container
                const binderContainer = document.createElement('div');
                binderContainer.className = 'binder-btn-group';

                if (isCollected) {
                    const ownedPrints = (Array.isArray(c.owned_prints) && c.owned_prints.length > 0)
                        ? c.owned_prints
                        : [{
                            setCode: c.set || '',
                            collectorNumber: c.collector_number || '',
                            finish: activeFinish,
                            isFoil: Boolean(c.is_foil || String(activeFinish).toLowerCase().includes('foil')),
                            imageUrl: c.image_url || '',
                            prices: c.prices || null,
                            quantity: ownedQty || 1
                        }];

                    if (ownedPrints.length === 1) {
                        // Single version owned: direct clean button
                        const p = ownedPrints[0];
                        const pFinish = p.finish || 'Normal';
                        const isFoilPrint = Boolean(p.isFoil || pFinish.toLowerCase().includes('foil') || pFinish.toLowerCase().includes('etched'));
                        const pPrice = getCardMarketNumericPrice(p.prices || c.prices, pFinish) || cardNumericPrice;

                        const btn = document.createElement('button');
                        btn.type = 'button';
                        btn.className = `binder-quick-btn have-btn ${isFoilPrint ? 'foil-btn' : 'normal-btn'}`;
                        btn.innerHTML = isFoilPrint ? `+ Have ✨ ${pFinish}` : `+ Have`;
                        btn.title = `Add ${pFinish} copy (#${p.collectorNumber || c.collector_number}) to Trade Binder for trade`;
                        if (p.imageUrl) bindImageHover(btn, `${c.name} (${pFinish})`, p.imageUrl);

                        btn.onclick = (e) => {
                            e.stopPropagation();
                            addToTradeBinder({
                                name: c.name,
                                setCode: p.setCode || c.set || '',
                                collectorNumber: p.collectorNumber || c.collector_number || '',
                                finish: pFinish,
                                isFoil: isFoilPrint,
                                priceUsd: pPrice,
                                imageUrl: p.imageUrl || c.image_url || '',
                                prices: p.prices || c.prices || null,
                                type: 'have'
                            });
                        };
                        binderContainer.appendChild(btn);
                    } else {
                        // Multiple versions / finishes owned (e.g. Normal AND Foil, or multiple collector numbers)!
                        // Render a separate dedicated button for EACH owned version so user can choose exactly which to trade!
                        ownedPrints.forEach(p => {
                            const pFinish = p.finish || 'Normal';
                            const isFoilPrint = Boolean(p.isFoil || pFinish.toLowerCase().includes('foil') || pFinish.toLowerCase().includes('etched'));
                            const pPrice = getCardMarketNumericPrice(p.prices || c.prices, pFinish) || cardNumericPrice;
                            const hasMultipleNumbers = ownedPrints.some(x => x.collectorNumber !== p.collectorNumber);
                            const pNum = p.collectorNumber ? `#${p.collectorNumber}` : '';
                            const isAltVariant = hasMultipleNumbers && p.collectorNumber !== c.collector_number;

                            const btn = document.createElement('button');
                            btn.type = 'button';
                            btn.className = `binder-quick-btn have-btn ${isFoilPrint ? 'foil-btn' : (isAltVariant ? 'alt-btn' : 'normal-btn')}`;

                            const finishText = isFoilPrint ? `✨ ${pFinish}` : pFinish;
                            const numText = hasMultipleNumbers ? ` (${pNum})` : '';
                            btn.innerHTML = `+ Have ${finishText}${numText}`;
                            btn.title = `Add ${pFinish} copy ${pNum} to Trade Binder (You own ${p.quantity}x)`;
                            if (p.imageUrl) bindImageHover(btn, `${c.name} (${pFinish} ${pNum})`, p.imageUrl);

                            btn.onclick = (e) => {
                                e.stopPropagation();
                                addToTradeBinder({
                                    name: c.name,
                                    setCode: p.setCode || c.set || '',
                                    collectorNumber: p.collectorNumber || c.collector_number || '',
                                    finish: pFinish,
                                    isFoil: isFoilPrint,
                                    priceUsd: pPrice,
                                    imageUrl: p.imageUrl || c.image_url || '',
                                    prices: p.prices || c.prices || null,
                                    type: 'have'
                                });
                            };
                            binderContainer.appendChild(btn);
                        });
                    }
                } else {
                    // Missing card: + Want
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'binder-quick-btn want-btn';
                    btn.innerHTML = '+ Want';
                    btn.title = 'Add missing card to Trade Binder wishlist';
                    btn.onclick = (e) => {
                        e.stopPropagation();
                        addToTradeBinder({
                            name: c.name,
                            setCode: c.set || '',
                            collectorNumber: c.collector_number || '',
                            finish: activeFinish,
                            isFoil: Boolean(c.is_foil || String(activeFinish).toLowerCase().includes('foil')),
                            priceUsd: cardNumericPrice,
                            imageUrl: c.image_url || '',
                            prices: c.prices || null,
                            type: 'want'
                        });
                    };
                    binderContainer.appendChild(btn);
                }

                rightDiv.appendChild(binderContainer);

                li.appendChild(leftDiv);
                li.appendChild(rightDiv);
                ul.appendChild(li);
            });
        }

        function exportSetCSV(type = 'missing') {
            if (!currentSetData || !currentSetData.cards) return;
            const targetCards = type === 'missing'
                ? currentSetData.cards.filter(c => !c.is_collected)
                : currentSetData.cards;

            if (targetCards.length === 0) {
                alert(`No ${type} cards to export.`);
                return;
            }

            let csvContent = "Card Name,Collector Number,Rarity,Type,Price (USD),Status,Quantity Owned\n";
            targetCards.forEach(c => {
                const safeName = c.name.replace(/"/g, '""');
                const safeType = c.type_line.replace(/"/g, '""');
                const price = c.prices?.usd || "0.00";
                const status = c.is_collected ? "Collected" : "Missing";
                csvContent += `"${safeName}","${c.collector_number}","${c.rarity}","${safeType}",${price},"${status}",${c.owned_qty}\n`;
            });

            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            link.setAttribute("download", `${selectedSet?.code || 'set'}_${type}_cards.csv`);
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }

        function copyMissingToClipboard() {
            if (!currentSetData || !currentSetData.cards) return;
            const missingCards = currentSetData.cards.filter(c => !c.is_collected);
            if (missingCards.length === 0) {
                showToast("No missing cards to copy! 🎉");
                return;
            }

            const text = missingCards.map(c => `1 ${c.name}`).join('\n');
            navigator.clipboard.writeText(text)
                .then(() => showToast(`Copied ${missingCards.length} missing card names to clipboard!`))
                .catch(() => showToast("Failed to copy missing cards."));
        }

        let _collectionHubHydrated = false;
        let _pendingCollectionSetCode = null;
        let _pendingDeckNamesToFetch = [];
        function ensureCollectionHubHydrated() {
            if (_collectionHubHydrated) return;
            _collectionHubHydrated = true;
            loadSetsList().catch(err => console.warn('Sets load warning:', err));
            if (_pendingDeckNamesToFetch.length > 0) {
                const toFetch = _pendingDeckNamesToFetch.slice();
                _pendingDeckNamesToFetch = [];
                toFetch.forEach(id => fetchDeckName(id));
            }
            if (_pendingCollectionSetCode) {
                const code = _pendingCollectionSetCode;
                _pendingCollectionSetCode = null;
                selectSetByCode(code);
            }
            restoreCachedComparison().catch(err => console.warn('Restore comparison warning:', err));
        }

        // ==================== INITIALIZATION ====================
        window.addEventListener('DOMContentLoaded', async () => {

            const deckInput = document.getElementById('deckInput');
            const collectionInput = document.getElementById('collectionId');
            const compareBtn = document.getElementById('compareBtn');
            if (compareBtn) {
                compareBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    runComparison();
                });
            }

            const handleEnter = (e) => {
                if (e.key === 'Enter') {
                    if (e.target.id === 'deckInput') {
                        e.preventDefault();
                        if (e.target.value.trim() !== '') addDeck();
                        else runComparison();
                    } else if (e.target.id === 'setSearchInput') {
                        const val = e.target.value.trim();
                        if (val) selectSetByCode(val);
                    }
                }
            };
            if (deckInput) deckInput.addEventListener('keypress', handleEnter);
            const setSearchInput = document.getElementById('setSearchInput');
            if (setSearchInput) setSearchInput.addEventListener('keypress', handleEnter);

            collectionInput.addEventListener('input', (e) => {
                if (e.target.value.includes('archidekt.com')) {
                    e.target.value = e.target.value.replace(/(?:https?:\/\/)?(?:www\.)?archidekt\.com\/collections?\/(\d+)[^\s,]*/gi, '$1');
                }
                toggleCollectionInputs();
            });

            // Restore cached collection CSV from AppStorage
            const savedCsv = AppStorage.loadCsv();
            if (savedCsv && Array.isArray(savedCsv) && savedCsv.length > 0) {
                cachedParsedCsv = savedCsv;
                currentCollectionData = savedCsv;
            }

            // Restore cached insights
            try {
                const storedInsights = await AppStorage.loadInsights();
                if (storedInsights) cachedInsightsData = storedInsights;
            } catch (e) {}

            // Update trade badge
            updateTradeBadge();

            // Read URL parameters & localStorage
            const params = new URLSearchParams(window.location.search);
            const isTradeLink = await checkIncomingTradeLink();
            const urlTab = isTradeLink ? 'trade' : (params.get('tab') || localStorage.getItem('archidekt_activeTab') || 'deck');
            const urlDeckIds = params.get('deckIds');
            const urlCollectionId = params.get('collectionId');
            const urlSetCode = params.get('setCode') || localStorage.getItem('archidekt_selectedSetCode');
            const savedDeckIds = localStorage.getItem('archidekt_deckIds');
            const savedCollectionId = localStorage.getItem('archidekt_collectionId');
            let savedMeta = typeof getCollectionMetadata === 'function' ? getCollectionMetadata() : null;
            if (!savedMeta && typeof idbGet === 'function') {
                try {
                    const idbMeta = await idbGet('archidekt_collection_meta');
                    if (idbMeta && typeof idbMeta === 'object') {
                        savedMeta = idbMeta;
                        localStorage.setItem('archidekt_collection_meta', JSON.stringify(idbMeta));
                    }
                } catch (_) {}
            }

            let initialDeckIds = urlDeckIds || savedDeckIds;
            if (initialDeckIds) {
                initialDeckIds.split(/[,\s\n]+/).forEach(id => {
                    const sanitized = sanitizeDeckInput(id);
                    if (sanitized) {
                        activeDeckIds.add(sanitized);
                        _pendingDeckNamesToFetch.push(sanitized);
                    }
                });
                renderDeckChips();
            }

            if (urlCollectionId) {
                collectionInput.value = urlCollectionId;
            } else if (savedCollectionId) {
                collectionInput.value = savedCollectionId;
            } else if (savedMeta && savedMeta.sourceType === 'archidekt' && savedMeta.collectionId) {
                collectionInput.value = savedMeta.collectionId;
                localStorage.setItem('archidekt_collectionId', savedMeta.collectionId);
            }
            toggleCollectionInputs();

            // Try restoring cached Archidekt or CSV collection into memory for sub-second lookups
            const initialCollId = collectionInput.value.trim() || (savedMeta && savedMeta.sourceType === 'archidekt' ? savedMeta.collectionId : '');
            if (initialCollId && (!currentCollectionData || currentCollectionData.length === 0)) {
                let storedColl = AppStorage.loadArchidektCollection(initialCollId);
                if (!storedColl || storedColl.length === 0) {
                    storedColl = await AppStorage.loadArchidektCollectionAsync(initialCollId);
                }
                if (storedColl && storedColl.length > 0) {
                    currentCollectionData = storedColl;
                }
            } else if (savedMeta && savedMeta.sourceType === 'csv' && (!currentCollectionData || currentCollectionData.length === 0)) {
                const storedCsv = await AppStorage.loadCsvAsync();
                if (storedCsv && storedCsv.length > 0) {
                    cachedParsedCsv = storedCsv;
                    currentCollectionData = storedCsv;
                }
            }
            updateCollectionStatusBadge();
            if (typeof window.updateCommandDeckVaultKpi === 'function') {
                window.updateCommandDeckVaultKpi();
            }

            const urlSideboards = params.get('includeSideboards');
            const urlLands = params.get('includeBasicLands');
            const savedSideboards = localStorage.getItem('archidekt_includeSideboards');
            const savedLands = localStorage.getItem('archidekt_includeBasicLands');

            const sideboardsVal = urlSideboards !== null ? urlSideboards === 'true' : (savedSideboards !== null ? savedSideboards === 'true' : true);
            const landsVal = urlLands !== null ? urlLands === 'true' : (savedLands !== null ? savedLands === 'true' : false);

            const sideboardsCheckbox = document.getElementById('includeSideboards');
            const landsCheckbox = document.getElementById('includeBasicLands');
            if (sideboardsCheckbox) sideboardsCheckbox.checked = sideboardsVal;
            if (landsCheckbox) landsCheckbox.checked = landsVal;

            if (urlSetCode) {
                _pendingCollectionSetCode = urlSetCode;
            }

            switchTab(urlTab, false);

            // Only switch view & hydrate Collection Hub immediately if explicitly requested via trade link or hash
            const hasCollectionHash = window.location.hash.startsWith('#view-collection') || window.location.hash.startsWith('#collection') || window.location.hash.startsWith('#deck') || window.location.hash.startsWith('#trade-');
            if (isTradeLink || hasCollectionHash) {
                if (typeof window.switchView === 'function') {
                    window.switchView('view-collection-hub', false);
                } else {
                    document.querySelectorAll('.view-section').forEach(el => el.classList.remove('active'));
                    const el = document.getElementById('view-collection-hub');
                    if (el) el.classList.add('active');
                }
                ensureCollectionHubHydrated();
            }

            // Initialize Firebase Auth
            initFirebaseAuth();

            window.addEventListener('hashchange', async () => {
                const isTrade = await checkIncomingTradeLink();
                const hashNow = window.location.hash || '';
                const isColHash = hashNow.startsWith('#view-collection') || hashNow.startsWith('#collection') || hashNow.startsWith('#deck') || hashNow.startsWith('#trade-');
                if (isTrade) {
                    if (typeof window.switchView === 'function') window.switchView('view-collection-hub');
                    ensureCollectionHubHydrated();
                    switchTab('trade');
                } else if (isColHash) {
                    ensureCollectionHubHydrated();
                }
            });
        });

        // ==================== CROSS-TOOL INTEGRATION EXPORTS ====================
        window.openCollectionTab = function(tab, options = {}) {
            ensureCollectionHubHydrated();
            if (typeof window.switchView === 'function') {
                window.switchView('view-collection-hub');
            } else {
                document.querySelectorAll('.view-section').forEach(el => el.classList.remove('active'));
                const el = document.getElementById('view-collection-hub');
                if (el) el.classList.add('active');
                window.scrollTo(0, 0);
                document.body.scrollTop = 0;
            }
            if (typeof switchTab === 'function') {
                switchTab(tab);
            } else if (typeof window.switchTab === 'function') {
                window.switchTab(tab);
            }
            if (options.openUpgrader) {
                setTimeout(() => {
                    const upgraderDrawer = document.getElementById('aiUpgradesDrawer') || document.getElementById('aiUpgradeContainer') || document.getElementById('suggestImprovementsBtn');
                    if (upgraderDrawer) {
                        upgraderDrawer.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                    const expandBtn = document.getElementById('openAiUpgradeBtn') || document.getElementById('toggleUpgradesBtn');
                    if (expandBtn) expandBtn.click();
                }, 200);
            }
            if (options.preloadDeck && typeof addDeck === 'function') {
                const deckInput = document.getElementById('deckInput');
                if (deckInput) {
                    deckInput.value = options.preloadDeck;
                    addDeck();
                }
            }
        };

        window.switchCollectionTab = function(tab) {
            if (typeof switchTab === 'function') switchTab(tab);
        };

        // Explicit Global Bindings for HTML inline event handlers
        window.runComparison = runComparison;
        window.addDeck = addDeck;
        window.removeDeck = removeDeck;
        window.togglePasteDeckForm = togglePasteDeckForm;
        window.saveCustomDeck = saveCustomDeck;
        window.clearSavedComparison = clearSavedComparison;
        window.clearCsv = clearCsv;
        window.switchDeckResultsMode = switchDeckResultsMode;
        window.selectDeckView = typeof selectDeckView === 'function' ? selectDeckView : () => {};
        window.openBuyMissingModal = typeof openBuyMissingModal === 'function' ? openBuyMissingModal : () => {};
        window.closeBuyMissingModal = typeof closeBuyMissingModal === 'function' ? closeBuyMissingModal : () => {};
        window.switchBuyMarketTab = typeof switchBuyMarketTab === 'function' ? switchBuyMarketTab : () => {};
        window.copyBuyMissingText = typeof copyBuyMissingText === 'function' ? copyBuyMissingText : () => {};
        window.copyDeckMissing = typeof copyDeckMissing === 'function' ? copyDeckMissing : () => {};
        window.exportDeckCSV = typeof exportDeckCSV === 'function' ? exportDeckCSV : () => {};
        window.loadBuildDeckIntoComparator = typeof loadBuildDeckIntoComparator === 'function' ? loadBuildDeckIntoComparator : () => {};
        window.setDeckCardsStatusFilter = typeof setDeckCardsStatusFilter === 'function' ? setDeckCardsStatusFilter : () => {};
        window.clearDeckSearch = typeof clearDeckSearch === 'function' ? clearDeckSearch : () => {};
        window.clearInventorySearch = typeof clearInventorySearch === 'function' ? clearInventorySearch : () => {};
        window.exportCSV = typeof exportCSV === 'function' ? exportCSV : () => {};
        window.copyToClipboard = typeof copyToClipboard === 'function' ? copyToClipboard : () => {};
        window.selectSetByCode = typeof selectSetByCode === 'function' ? selectSetByCode : () => {};
        window.clearSelectedSet = typeof clearSelectedSet === 'function' ? clearSelectedSet : () => {};
        window.runSetComparison = typeof runSetComparison === 'function' ? runSetComparison : () => {};
        window.exportSetCSV = typeof exportSetCSV === 'function' ? exportSetCSV : () => {};
        window.copyMissingToClipboard = typeof copyMissingToClipboard === 'function' ? copyMissingToClipboard : () => {};
        window.setListStatusFilter = typeof setListStatusFilter === 'function' ? setListStatusFilter : () => {};
        window.fetchCollectionInsights = typeof fetchCollectionInsights === 'function' ? fetchCollectionInsights : () => {};
        window.refreshActiveCollection = typeof refreshActiveCollection === 'function' ? refreshActiveCollection : () => {};
        window.clearSavedCollection = typeof clearSavedCollection === 'function' ? clearSavedCollection : () => {};
        window.importFriendTradeToBinder = typeof importFriendTradeToBinder === 'function' ? importFriendTradeToBinder : () => {};
        window.dismissFriendTradeBanner = typeof dismissFriendTradeBanner === 'function' ? dismissFriendTradeBanner : () => {};
        window.shareTradeOfferModal = typeof shareTradeOfferModal === 'function' ? shareTradeOfferModal : () => {};
        window.closeShareTradeModal = typeof closeShareTradeModal === 'function' ? closeShareTradeModal : () => {};
        window.copyTradeTextList = typeof copyTradeTextList === 'function' ? copyTradeTextList : () => {};
        window.copyTradeUrlFromInput = typeof copyTradeUrlFromInput === 'function' ? copyTradeUrlFromInput : () => {};
        window.clearTradeBinder = typeof clearTradeBinder === 'function' ? clearTradeBinder : () => {};
        window.addCardFromTradeInput = typeof addCardFromTradeInput === 'function' ? addCardFromTradeInput : () => {};
        window.renderBuildSection = typeof renderBuildSection === 'function' ? renderBuildSection : () => {};
        window.switchBuildSubTab = typeof switchBuildSubTab === 'function' ? switchBuildSubTab : () => {};
        window.setBuildThreshold = typeof setBuildThreshold === 'function' ? setBuildThreshold : () => {};
        window.setBuildFilter = typeof setBuildFilter === 'function' ? setBuildFilter : () => {};
        window.toggleMissingDrawer = typeof toggleMissingDrawer === 'function' ? toggleMissingDrawer : () => {};
        window.startBuildingAroundCommander = typeof startBuildingAroundCommander === 'function' ? startBuildingAroundCommander : () => {};
        window.openCommandersModal = typeof openCommandersModal === 'function' ? openCommandersModal : () => {};
        window.closeCommandersModal = typeof closeCommandersModal === 'function' ? closeCommandersModal : () => {};
        window.copyCommandersList = typeof copyCommandersList === 'function' ? copyCommandersList : () => {};
        window.exportCommandersCSV = typeof exportCommandersCSV === 'function' ? exportCommandersCSV : () => {};
        window.getOwnedCommandersList = typeof getOwnedCommandersList === 'function' ? getOwnedCommandersList : () => [];
        window.populateOwnedCommandersUI = typeof populateOwnedCommandersUI === 'function' ? populateOwnedCommandersUI : () => {};
        window.selectAndSearchCommander = typeof selectAndSearchCommander === 'function' ? selectAndSearchCommander : () => {};
        window.executeRealtimeCommanderSearch = typeof executeRealtimeCommanderSearch === 'function' ? executeRealtimeCommanderSearch : () => {};
        window.quickScanTopOwnedCommanders = typeof quickScanTopOwnedCommanders === 'function' ? quickScanTopOwnedCommanders : () => {};
        window.clearRealtimeSearchResults = typeof clearRealtimeSearchResults === 'function' ? clearRealtimeSearchResults : () => {};
        window.recommendCardsFromEnteredDecks = typeof recommendCardsFromEnteredDecks === 'function' ? recommendCardsFromEnteredDecks : () => {};
        window.getCrossDeckRecommendations = typeof recommendCardsFromEnteredDecks === 'function' ? recommendCardsFromEnteredDecks : () => {};
        window.openCrossDeckRecommendationsModal = typeof openCrossDeckRecommendationsModal === 'function' ? openCrossDeckRecommendationsModal : () => {};
        window.closeCrossDeckRecommendationsModal = typeof closeCrossDeckRecommendationsModal === 'function' ? closeCrossDeckRecommendationsModal : () => {};
        window.copyAllCrossDeckRecommendations = typeof copyAllCrossDeckRecommendations === 'function' ? copyAllCrossDeckRecommendations : () => {};
        window.onCrossDeckDeckSelect = typeof onCrossDeckDeckSelect === 'function' ? onCrossDeckDeckSelect : () => {};
        window.setCrossDeckStatusFilter = typeof setCrossDeckStatusFilter === 'function' ? setCrossDeckStatusFilter : () => {};
        window.onCrossDeckSearchInput = typeof onCrossDeckSearchInput === 'function' ? onCrossDeckSearchInput : () => {};
        window.clearCrossDeckSearch = typeof clearCrossDeckSearch === 'function' ? clearCrossDeckSearch : () => {};
        window.onCrossDeckCategoryChange = typeof onCrossDeckCategoryChange === 'function' ? onCrossDeckCategoryChange : () => {};
        window.onCrossDeckRoleChange = typeof onCrossDeckRoleChange === 'function' ? onCrossDeckRoleChange : () => {};
        window.onCrossDeckSortChange = typeof onCrossDeckSortChange === 'function' ? onCrossDeckSortChange : () => {};
        window.updateCrossDeckRecommendationsBadge = typeof updateCrossDeckRecommendationsBadge === 'function' ? updateCrossDeckRecommendationsBadge : () => {};
        window.addCrossDeckCardToWants = typeof addCrossDeckCardToWants === 'function' ? addCrossDeckCardToWants : () => {};
        window.copyCardNameToClipboard = typeof copyCardNameToClipboard === 'function' ? copyCardNameToClipboard : () => {};

        // ==================== MULTI-COLLECTION / BINDER PROFILES ====================
        function getCollectionProfiles() {
            try {
                const raw = localStorage.getItem('archidekt_collection_profiles');
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
                }
            } catch (e) {}
            return [
                { id: 'default', name: 'Main Collection' },
                { id: 'trade', name: 'Trade Binder' },
                { id: 'cube_bulk', name: 'Cube / Bulk' }
            ];
        }

        function saveCollectionProfiles(profiles) {
            try {
                localStorage.setItem('archidekt_collection_profiles', JSON.stringify(profiles));
            } catch (e) {}
        }

        function renderCollectionProfilesUI() {
            const select = document.getElementById('collectionProfileSelect');
            if (!select) return;
            const profiles = getCollectionProfiles();
            const activeId = localStorage.getItem('archidekt_active_profile') || 'default';
            select.innerHTML = profiles.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === activeId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
        }

        window.switchCollectionProfile = function(profileId) {
            if (!profileId) return;
            const currentProfile = localStorage.getItem('archidekt_active_profile') || 'default';
            if (currentProfile === profileId) return;

            // Save active profile's data into its profile slot
            const activeCollId = document.getElementById('collectionId')?.value.trim() || localStorage.getItem('archidekt_collectionId') || '';
            const activeCsv = localStorage.getItem('archidekt_cachedCsvData') || '';
            const activeDecks = localStorage.getItem('archidekt_deckIds') || '';
            const activeCustomDecks = localStorage.getItem('archidekt_customDecks') || '';

            localStorage.setItem(`archidekt_profile_${currentProfile}_collId`, activeCollId);
            localStorage.setItem(`archidekt_profile_${currentProfile}_csv`, activeCsv);
            localStorage.setItem(`archidekt_profile_${currentProfile}_decks`, activeDecks);
            localStorage.setItem(`archidekt_profile_${currentProfile}_customDecks`, activeCustomDecks);

            // Switch to new profile
            localStorage.setItem('archidekt_active_profile', profileId);

            // Restore new profile's data
            const newCollId = localStorage.getItem(`archidekt_profile_${profileId}_collId`) || '';
            const newCsv = localStorage.getItem(`archidekt_profile_${profileId}_csv`) || '';
            const newDecks = localStorage.getItem(`archidekt_profile_${profileId}_decks`) || '';
            const newCustomDecks = localStorage.getItem(`archidekt_profile_${profileId}_customDecks`) || '';

            if (newCollId) {
                localStorage.setItem('archidekt_collectionId', newCollId);
                const collInput = document.getElementById('collectionId');
                if (collInput) collInput.value = newCollId;
            } else {
                localStorage.removeItem('archidekt_collectionId');
                const collInput = document.getElementById('collectionId');
                if (collInput) collInput.value = '';
            }

            if (newCsv) {
                localStorage.setItem('archidekt_cachedCsvData', newCsv);
            } else {
                localStorage.removeItem('archidekt_cachedCsvData');
            }

            if (newDecks) {
                localStorage.setItem('archidekt_deckIds', newDecks);
            } else {
                localStorage.removeItem('archidekt_deckIds');
            }

            if (newCustomDecks) {
                localStorage.setItem('archidekt_customDecks', newCustomDecks);
            } else {
                localStorage.removeItem('archidekt_customDecks');
            }

            if (typeof AppStorage !== 'undefined' && AppStorage.clearInsights) {
                AppStorage.clearInsights().catch(() => {});
            }
            if (typeof cachedParsedCsv !== 'undefined') cachedParsedCsv = null;
            if (typeof cachedInsightsData !== 'undefined') cachedInsightsData = null;

            if (typeof toggleCollectionInputs === 'function') toggleCollectionInputs();
            if (typeof updateCollectionStatusBadge === 'function') updateCollectionStatusBadge();
            renderCollectionProfilesUI();

            const profiles = getCollectionProfiles();
            const prof = profiles.find(p => p.id === profileId);
            if (typeof showToast === 'function') {
                showToast(`Switched to profile: ${prof ? prof.name : profileId}`);
            }
        };

        window.promptNewProfile = function() {
            const name = prompt("Enter a name for the new Collection / Binder profile (e.g. 'Modern Binder', 'Commander Staples'):");
            if (!name || !name.trim()) return;
            const cleanName = name.trim();
            const id = 'prof_' + Date.now();
            const profiles = getCollectionProfiles();
            profiles.push({ id, name: cleanName });
            saveCollectionProfiles(profiles);
            renderCollectionProfilesUI();
            window.switchCollectionProfile(id);
        };

        window.deleteCurrentProfile = function() {
            const activeId = localStorage.getItem('archidekt_active_profile') || 'default';
            if (activeId === 'default') {
                alert("Cannot delete the Default Collection profile. You can clear its data instead.");
                return;
            }
            const profiles = getCollectionProfiles();
            const prof = profiles.find(p => p.id === activeId);
            if (!confirm(`Delete profile "${prof ? prof.name : activeId}" and its stored data?`)) return;

            localStorage.removeItem(`archidekt_profile_${activeId}_collId`);
            localStorage.removeItem(`archidekt_profile_${activeId}_csv`);
            localStorage.removeItem(`archidekt_profile_${activeId}_decks`);
            localStorage.removeItem(`archidekt_profile_${activeId}_customDecks`);

            const updated = profiles.filter(p => p.id !== activeId);
            saveCollectionProfiles(updated);
            localStorage.setItem('archidekt_active_profile', 'default');
            renderCollectionProfilesUI();
            window.switchCollectionProfile('default');
        };

        // Initialize profiles UI
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', renderCollectionProfilesUI);
        } else {
            setTimeout(renderCollectionProfilesUI, 100);
        }

        // ==================== CROSS-TOOL GLOBAL PIPELINES & DEMO ONBOARDING ====================
        window.addCardToTradeBinderGlobal = function(cardObj, type = 'have') {
            if (!cardObj) return;
            const img = cardObj.image_uris?.normal || cardObj.card_faces?.[0]?.image_uris?.normal || cardObj.imageUrl || cardObj.image || '';
            const price = parseFloat(cardObj.prices?.usd || cardObj.priceUsd || 0) || 0;
            addToTradeBinder({
                name: cardObj.name,
                setCode: (cardObj.set || cardObj.setCode || '').toUpperCase(),
                collectorNumber: String(cardObj.collector_number || cardObj.collectorNumber || ''),
                finish: cardObj.isFoil ? 'Foil' : 'Normal',
                isFoil: Boolean(cardObj.isFoil),
                priceUsd: price,
                imageUrl: img,
                prices: cardObj.prices || { usd: price },
                quantity: 1,
                type: type === 'want' ? 'want' : 'have'
            });
        };

        window.addPullsToCollectionGlobal = async function(pulledCards, sourceLabel = 'Booster Pulls') {
            if (!Array.isArray(pulledCards) || pulledCards.length === 0) return;
            const existing = Array.isArray(currentCollectionData) && currentCollectionData.length > 0
                ? [...currentCollectionData]
                : (AppStorage.loadCsv() || []);

            const mapByKey = new Map();
            existing.forEach((c, idx) => {
                const k = `${(c.name || '').toLowerCase()}|${(c.set || c.setCode || '').toLowerCase()}|${c.collectorNumber || ''}`;
                mapByKey.set(k, idx);
            });

            pulledCards.forEach(c => {
                if (!c || !c.name) return;
                const setCode = (c.set || '').toLowerCase();
                const num = String(c.collector_number || '');
                const k = `${c.name.toLowerCase()}|${setCode}|${num}`;
                const price = parseFloat(c.prices?.usd || 0) || 0;
                if (mapByKey.has(k)) {
                    const target = existing[mapByKey.get(k)];
                    target.quantity = (target.quantity || 1) + 1;
                    target.owned = target.quantity;
                } else {
                    const newEntry = {
                        name: c.name,
                        set: setCode,
                        setCode: setCode.toUpperCase(),
                        collectorNumber: num,
                        collector_number: num,
                        quantity: 1,
                        owned: 1,
                        inDecks: 0,
                        in_decks: 0,
                        finish: c.isFoil ? 'Foil' : 'Normal',
                        isFoil: Boolean(c.isFoil),
                        rarity: c.rarity || 'common',
                        typeLine: c.type_line || '',
                        manaCost: c.mana_cost || '',
                        colors: c.colors || [],
                        isCommander: Boolean((c.type_line || '').includes('Legendary') && (c.type_line || '').includes('Creature')),
                        priceUsd: price,
                        prices: c.prices || { usd: price },
                        imageUrl: c.image || c.image_uris?.normal || ''
                    };
                    mapByKey.set(k, existing.length);
                    existing.push(newEntry);
                }
            });

            currentCollectionData = existing;
            cachedParsedCsv = existing;
            AppStorage.saveCsv(existing);
            if (typeof saveCollectionMetadata === 'function') {
                await saveCollectionMetadata({
                    sourceType: 'csv',
                    fileName: `${sourceLabel} (${existing.length} cards)`,
                    cardCount: existing.length,
                    updatedAt: Date.now()
                });
            }
            if (typeof updateCollectionStatusBadge === 'function') updateCollectionStatusBadge();
            showToast(`📥 Added ${pulledCards.length} cards from ${sourceLabel} to your Collection (${existing.length} total unique printings)!`);
        };

        window.loadSampleDemoCollection = async function() {
            try {
                showToast("✨ Loading Instant Demo Collection (250+ EDH Staples & Commanders)...");
                const res = await fetch('./commander-cards-cache.json?v=12.16');
                const cacheObj = res.ok ? await res.json() : {};
                const entries = Object.entries(cacheObj);

                const demoCards = [];
                // Curated staple & commander pool from local cache
                entries.slice(0, 260).forEach(([cardName, info], idx) => {
                    const qty = idx % 5 === 0 ? 2 : 1;
                    const price = parseFloat(info.price || info.prices?.usd || 1.25) || 1.25;
                    const typeLine = info.type_line || info.typeLine || 'Creature';
                    demoCards.push({
                        name: info.name || cardName,
                        set: (info.set || 'cmm').toLowerCase(),
                        setCode: (info.set || 'CMM').toUpperCase(),
                        collectorNumber: String(info.collector_number || (idx + 1)),
                        collector_number: String(info.collector_number || (idx + 1)),
                        quantity: qty,
                        owned: qty,
                        inDecks: idx % 7 === 0 ? 1 : 0,
                        in_decks: idx % 7 === 0 ? 1 : 0,
                        finish: idx % 9 === 0 ? 'Foil' : 'Normal',
                        isFoil: idx % 9 === 0,
                        rarity: info.rarity || (price > 10 ? 'mythic' : (price > 3 ? 'rare' : 'uncommon')),
                        typeLine: typeLine,
                        manaCost: info.mana_cost || '',
                        colors: info.colors || info.color_identity || [],
                        isCommander: Boolean(typeLine.includes('Legendary') && typeLine.includes('Creature')),
                        edhrecRank: info.edhrec_rank || (idx * 15 + 10),
                        priceUsd: price,
                        prices: info.prices || { usd: String(price.toFixed(2)) },
                        imageUrl: info.imageUrl || info.image_uris?.normal || ''
                    });
                });

                // Guarantee core staples in demo collection
                const coreStaples = [
                    { name: 'Sol Ring', set: 'cmm', price: 1.5, typeLine: 'Artifact', rarity: 'uncommon', colors: [] },
                    { name: 'Arcane Signet', set: 'cmm', price: 1.0, typeLine: 'Artifact', rarity: 'uncommon', colors: [] },
                    { name: 'Command Tower', set: 'cmm', price: 0.5, typeLine: 'Land', rarity: 'common', colors: [] },
                    { name: 'Swords to Plowshares', set: 'cmm', price: 1.5, typeLine: 'Instant', rarity: 'uncommon', colors: ['W'] },
                    { name: 'Counterspell', set: 'cmm', price: 1.5, typeLine: 'Instant', rarity: 'uncommon', colors: ['U'] },
                    { name: 'Cultivate', set: 'cmm', price: 1.0, typeLine: 'Sorcery', rarity: 'common', colors: ['G'] },
                    { name: 'Beast Within', set: 'cmm', price: 1.5, typeLine: 'Instant', rarity: 'uncommon', colors: ['G'] },
                    { name: 'Chaos Warp', set: 'cmm', price: 1.5, typeLine: 'Instant', rarity: 'rare', colors: ['R'] },
                    { name: 'Rhystic Study', set: 'wot', price: 42.0, typeLine: 'Enchantment', rarity: 'rare', colors: ['U'] },
                    { name: 'Smothering Tithe', set: '2x2', price: 28.0, typeLine: 'Enchantment', rarity: 'rare', colors: ['W'] },
                    { name: "Atraxa, Praetors' Voice", set: '2xm', price: 18.0, typeLine: 'Legendary Creature — Phyrexian Angel Horror', rarity: 'mythic', colors: ['W', 'U', 'B', 'G'], isCommander: true },
                    { name: 'Krenko, Mob Boss', set: 'm13', price: 5.0, typeLine: 'Legendary Creature — Goblin Warrior', rarity: 'rare', colors: ['R'], isCommander: true }
                ];
                coreStaples.forEach((st, i) => {
                    if (!demoCards.some(d => d.name.toLowerCase() === st.name.toLowerCase())) {
                        demoCards.push({
                            name: st.name,
                            set: st.set,
                            setCode: st.set.toUpperCase(),
                            collectorNumber: String(900 + i),
                            collector_number: String(900 + i),
                            quantity: 2,
                            owned: 2,
                            inDecks: 0,
                            in_decks: 0,
                            finish: 'Normal',
                            isFoil: false,
                            rarity: st.rarity,
                            typeLine: st.typeLine,
                            colors: st.colors,
                            isCommander: Boolean(st.isCommander),
                            priceUsd: st.price,
                            prices: { usd: String(st.price.toFixed(2)) }
                        });
                    }
                });

                currentCollectionData = demoCards;
                cachedParsedCsv = demoCards;
                cachedInsightsData = null;
                AppStorage.saveCsv(demoCards);
                if (typeof saveCollectionMetadata === 'function') {
                    await saveCollectionMetadata({
                        sourceType: 'csv',
                        fileName: '✨ Demo Sample Collection (260+ Cards)',
                        cardCount: demoCards.length,
                        updatedAt: Date.now()
                    });
                }
                if (typeof updateCollectionStatusBadge === 'function') updateCollectionStatusBadge();

                // Also preload a sample deck if no decks are loaded yet so Deck Comparator works in 1 click
                if (activeDeckIds.size === 0 && EDHREC_META_DECKS && EDHREC_META_DECKS[0]) {
                    const sampleDeck = EDHREC_META_DECKS[0];
                    const customId = `custom:demo_krenko`;
                    customPastedDecks = customPastedDecks.filter(d => d.id !== customId);
                    customPastedDecks.push({
                        id: customId,
                        name: sampleDeck.name,
                        text: sampleDeck.decklist
                    });
                    activeDeckIds.add(customId);
                    deckNames[customId] = sampleDeck.name;
                    renderDeckChips();
                    saveDecksState();
                }

                showToast(`🎉 Loaded ${demoCards.length} Demo Collection cards! Click "Scan & Compare Decks" or explore "What Can I Build" & "Insights"!`);
                const activeTab = localStorage.getItem('archidekt_activeTab') || 'deck';
                if (activeTab === 'collection' && typeof onOpenCollectionTab === 'function') {
                    onOpenCollectionTab();
                } else if (activeTab === 'build' && typeof renderBuildSection === 'function') {
                    renderBuildSection();
                }
            } catch (err) {
                console.error("Failed to load demo collection:", err);
                showToast("Could not load demo collection.", true);
            }
        };

        window.playtestActiveComparatorDeckInArena = function() {
            const cards = getActiveDeckCards();
            if (!cards || cards.length === 0) {
                showToast("Select a deck in the breakdown first.");
                return;
            }
            const deckObj = currentDecksData.find(d => d.id === activeDeckViewId);
            const title = deckObj ? deckObj.name : 'Comparator Deck';
            const lines = cards.map(c => `${c.quantity || 1} ${c.name}${c.category === 'Commander' ? ' *CMDR*' : ''}`);
            if (window.openCommanderArena) {
                window.openCommanderArena(lines.join('\n'), title);
            }
        };

        window.editActiveComparatorDeckInBuilder = function() {
            const cards = getActiveDeckCards();
            if (!cards || cards.length === 0) {
                showToast("Select a deck in the breakdown first.");
                return;
            }
            const deckObj = currentDecksData.find(d => d.id === activeDeckViewId);
            const title = deckObj ? deckObj.name : 'Comparator Deck';
            const lines = cards.map(c => `${c.quantity || 1} ${c.name}${c.category === 'Commander' ? ' *CMDR*' : ''}`);
            if (window.openDeckBuilderView) {
                window.openDeckBuilderView({ preloadDeckText: lines.join('\n'), deckName: title });
            }
        };

        window.printMissingComparatorProxies = function() {
            const cards = getActiveDeckCards();
            const missingCards = cards.filter(c => c.status === 'missing' || c.status === 'partial');
            if (missingCards.length === 0) {
                showToast("You already own 100% of the cards in this deck! 🎉");
                return;
            }
            const deckObj = currentDecksData.find(d => d.id === activeDeckViewId);
            const title = deckObj ? `Missing Proxies: ${deckObj.name}` : 'Missing Deck Proxies';
            const proxyList = missingCards.map(c => ({
                name: c.name,
                quantity: c.missing || c.quantity || 1,
                imageUrl: c.imageUrl || c.image_url || ''
            }));
            if (window.openProxyPrinterModal) {
                window.openProxyPrinterModal(proxyList, title);
            }
        };