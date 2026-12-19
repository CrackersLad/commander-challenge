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
