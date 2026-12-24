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
                const exactCardQty = c.exact_card_qty != null ? c.exact_card_qty : (c.exact_set_qty || 0);
                const exactSetQty = c.exact_set_qty || 0;
                const thisSetTotalQty = c.this_set_total_qty || exactSetQty;
                const totalOwnedAcrossAnySet = c.total_owned_across_any_set || 0;
                const otherEditionsSummary = c.other_editions_summary || '';
                const sameSetVariantsSummary = c.same_set_variants_summary || '';
                const sameSetVariantsOwned = Array.isArray(c.same_set_variants_owned) ? c.same_set_variants_owned : [];
                const otherSetsCount = c.other_sets_qty != null ? c.other_sets_qty : Math.max(0, totalOwnedAcrossAnySet - thisSetTotalQty);
                const isReprintFromOtherSet = isCollected && exactSetQty === 0 && otherSetsCount > 0;
                const hasMixedSameSetPrints = isCollected && !isReprintFromOtherSet && sameSetVariantsOwned.length > 0 && exactCardQty !== ownedQty;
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
                        if (hasMixedSameSetPrints && exactCardQty > 0) {
                            qtyBadge.textContent = `${exactCardQty}x`;
                            qtyBadge.title = `You own ${exactCardQty}x #${c.collector_number} plus ${sameSetVariantsSummary} (${ownedQty}x total in this set)`;
                        } else if (hasMixedSameSetPrints && exactCardQty === 0) {
                            qtyBadge.textContent = `${ownedQty}x`;
                            qtyBadge.title = `0x #${c.collector_number} • Owned as alt art in this set: ${sameSetVariantsSummary}`;
                        } else {
                            qtyBadge.textContent = `${ownedQty}x`;
                            qtyBadge.title = `You own ${ownedQty} ${ownedQty === 1 ? 'copy' : 'copies'} of #${c.collector_number} (${finishesText})`;
                        }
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
                            const variantLabel = (hasMixedSameSetPrints && exactCardQty === 0)
                                ? `🎨 Owned as: ${safeSameSetVariants} (0x #${escapeHtml(c.collector_number || '')})`
                                : (hasMixedSameSetPrints
                                    ? `🎨 +${safeSameSetVariants} (${ownedQty}x total in set)`
                                    : `🎨 Also in set: ${safeSameSetVariants}`);
                            editionPill += `<span class="badge" style="background: rgba(168, 85, 247, 0.12); color: #c084fc; font-size: 0.72rem; border: 1px solid rgba(168, 85, 247, 0.3);" title="Breakdown of collector numbers owned in this set">${variantLabel}</span> `;
                        }
                        if (otherSetsCount > 0) {
                            editionPill += `<span class="badge" style="background: rgba(255, 255, 255, 0.05); color: var(--text-muted); font-size: 0.72rem;">(${exactSetQty}x this set • ${otherSetsCount}x other sets${safeOtherEditions ? ': ' + safeOtherEditions : ''})</span>`;
                        }
                    }
                } else if (safeSameSetVariants) {
                    editionPill = `<span class="badge" style="background: rgba(168, 85, 247, 0.12); color: #c084fc; font-size: 0.74rem; border: 1px solid rgba(168, 85, 247, 0.3);" title="You own a different collector number / art of this card in this set">🎨 Owned as ${safeSameSetVariants}</span>`;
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
                        if (hasMixedSameSetPrints && exactCardQty > 0) {
                            statusSpan.textContent = `Collected (${exactCardQty}x #${c.collector_number} + ${sameSetVariantsSummary})`;
                        } else if (hasMixedSameSetPrints && exactCardQty === 0) {
                            statusSpan.textContent = `Collected (${sameSetVariantsSummary})`;
                        } else {
                            statusSpan.textContent = ownedQty > 1 ? `Collected (${ownedQty}x)` : `Collected (1x)`;
                        }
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

        window.selectSetByCode = typeof selectSetByCode === 'function' ? selectSetByCode : () => {};
        window.clearSelectedSet = typeof clearSelectedSet === 'function' ? clearSelectedSet : () => {};
        window.runSetComparison = typeof runSetComparison === 'function' ? runSetComparison : () => {};
        window.exportSetCSV = typeof exportSetCSV === 'function' ? exportSetCSV : () => {};
        window.copyMissingToClipboard = typeof copyMissingToClipboard === 'function' ? copyMissingToClipboard : () => {};
        window.setListStatusFilter = typeof setListStatusFilter === 'function' ? setListStatusFilter : () => {};
