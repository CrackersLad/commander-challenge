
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
        window.setDeckCardsStatusFilter = typeof setDeckCardsStatusFilter === 'function' ? setDeckCardsStatusFilter : () => {};
        window.clearDeckSearch = typeof clearDeckSearch === 'function' ? clearDeckSearch : () => {};
        window.clearInventorySearch = typeof clearInventorySearch === 'function' ? clearInventorySearch : () => {};
        window.exportCSV = typeof exportCSV === 'function' ? exportCSV : () => {};
        window.copyToClipboard = typeof copyToClipboard === 'function' ? copyToClipboard : () => {};
        window.refreshActiveCollection = typeof refreshActiveCollection === 'function' ? refreshActiveCollection : () => {};
        window.clearSavedCollection = typeof clearSavedCollection === 'function' ? clearSavedCollection : () => {};
        window.openCommandersModal = typeof openCommandersModal === 'function' ? openCommandersModal : () => {};
        window.closeCommandersModal = typeof closeCommandersModal === 'function' ? closeCommandersModal : () => {};
        window.copyCommandersList = typeof copyCommandersList === 'function' ? copyCommandersList : () => {};
        window.exportCommandersCSV = typeof exportCommandersCSV === 'function' ? exportCommandersCSV : () => {};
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
                const res = await fetch('./commander-cards-cache.json?v=12.17');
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