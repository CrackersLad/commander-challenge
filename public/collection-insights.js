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

        window.fetchCollectionInsights = typeof fetchCollectionInsights === 'function' ? fetchCollectionInsights : () => {};
