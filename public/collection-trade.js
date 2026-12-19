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

        window.importFriendTradeToBinder = typeof importFriendTradeToBinder === 'function' ? importFriendTradeToBinder : () => {};
        window.dismissFriendTradeBanner = typeof dismissFriendTradeBanner === 'function' ? dismissFriendTradeBanner : () => {};
        window.shareTradeOfferModal = typeof shareTradeOfferModal === 'function' ? shareTradeOfferModal : () => {};
        window.closeShareTradeModal = typeof closeShareTradeModal === 'function' ? closeShareTradeModal : () => {};
        window.copyTradeTextList = typeof copyTradeTextList === 'function' ? copyTradeTextList : () => {};
        window.copyTradeUrlFromInput = typeof copyTradeUrlFromInput === 'function' ? copyTradeUrlFromInput : () => {};
        window.clearTradeBinder = typeof clearTradeBinder === 'function' ? clearTradeBinder : () => {};
        window.addCardFromTradeInput = typeof addCardFromTradeInput === 'function' ? addCardFromTradeInput : () => {};
