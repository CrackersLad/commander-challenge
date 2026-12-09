import { db, auth, functions } from './firebase-setup.js?v=12.10';
import { fetchDeckPriceLocal } from './deck-parser.js?v=12.10';
import { ref, get, update, onValue } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-database.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-functions.js";
import { escapeHtml, safeHttpUrl, delegateEvent } from './security-utils.js?v=12.10';

export function initPlayerViewModule(utils, state) {
    const { playSound, showToast, showConfirm, switchView, attachScrollListener, getArchives } = utils;
    let isSearchingManually = false;

    async function saveCommanderSelection(pickPayload) {
        const settingsSnap = await get(ref(db, `rooms/${state.currentRoom}/settings`));
        const s = settingsSnap.val() || {};
        if (s.blindDraft === true && s.revealed !== true) {
            const submitBlindFn = httpsCallable(functions, 'submitBlindPick');
            const res = await submitBlindFn({ roomId: state.currentRoom, pickData: pickPayload });
            if (res?.data?.revealed) {
                showToast("All commanders locked! Blind Draft revealed!", false, 3500, true);
            } else {
                showToast("Blind pick locked secretly! Waiting for other players.", false, 3500, true);
            }
            return { blind: true, revealed: Boolean(res?.data?.revealed) };
        }
        await update(ref(db, `rooms/${state.currentRoom}/players/${state.currentPlayerId}`), pickPayload);
        return { blind: false, revealed: true };
    }

    function debounce(func, wait) {
        let timeout;
        return function(...args) { clearTimeout(timeout); timeout = setTimeout(() => func.apply(this, args), wait); };
    }

    function getColorBadges(colors) {
        if (!colors || colors.length === 0) return `<span class="mana-badge mana-C">C</span>`;
        return colors.map(c => {
            const safeC = escapeHtml(String(c || '').replace(/[^A-Za-z0-9]/g, ''));
            return `<span class="mana-badge mana-${safeC}">${safeC}</span>`;
        }).join('');
    }

    function formatCardData(card) {
        return {
            name: card.name, image_uris: { normal: card.image1 },
            card_faces: card.image2 ? [ {image_uris: {normal: card.image1}}, {image_uris: {normal: card.image2}} ] : null,
            prices: card.prices, display_rank: card.rank_edhrec, color_identity: card.color_identity, scryfall_uri: card.scryfall_uri
        };
    }

    async function fetchOneFromPool(s, existingNamesSet) {
        const archives = await getArchives();
        if(!archives) throw new Error("Could not download archives from database.");
        let pool = archives.filter(c => {
            let price = s.currency === 'eur' ? c.prices.eur : c.prices.usd;
            if (parseFloat(s.budget) !== 0 && price >= parseFloat(s.budget)) return false;
            if (s.noPartner && c.isPartner) return false;
            if (existingNamesSet.has(c.name)) return false;
            if (s.maxRank !== 0 && c.rank_edhrec < s.maxRank) return false;
            if (s.minRank !== 0 && c.rank_edhrec > s.minRank) return false;
            return true;
        });
        if(pool.length === 0) return { error: true };
        return formatCardData(pool[Math.floor(Math.random() * pool.length)]);
    }

    async function rollCommanders() {
        playSound('sfx-click'); const btn = document.getElementById('rollBtn');
        const container = document.getElementById('content');
        if(btn) { btn.disabled = true; btn.innerHTML = '<span class="mana-spinner"></span> Sifting...'; }
        try {
            const settingsSnap = await get(ref(db, `rooms/${state.currentRoom}/settings`));
            const s = settingsSnap.val(); const numOpts = s.numOptions || 3;
            const archives = await getArchives(); if(!archives) throw new Error("Could not download archives.");
            let pool = archives.filter(c => {
                let price = s.currency === 'eur' ? c.prices.eur : c.prices.usd;
                if (parseFloat(s.budget) !== 0 && price >= parseFloat(s.budget)) return false;
                if (s.noPartner && c.isPartner) return false;
                if (s.maxRank !== 0 && c.rank_edhrec < s.maxRank) return false;
                if (s.minRank !== 0 && c.rank_edhrec > s.minRank) return false;
                return true;
            });

            if (pool.length === 0) { showToast("The Archives are empty! Ask Host to relax settings.", true); if(btn) { btn.disabled = false; btn.innerHTML = "Reveal Commanders"; } return; }

            let list = []; let existingNames = new Set();
            for(let i=0; i < numOpts; i++) {
                let card; let attempts = 0;
                do { card = pool[Math.floor(Math.random() * pool.length)]; attempts++; } while(existingNames.has(card.name) && attempts < 50);
                list.push(formatCardData(card)); existingNames.add(card.name);
            }
            
            // Pack cracking animation
            const { playBoosterPackReveal } = await import('./pack-animation.js?v=12.10');
            playBoosterPackReveal(container, async () => {
                await update(ref(db, `rooms/${state.currentRoom}/players/${state.currentPlayerId}`), { generated: list, rerollCount: 0 });
                try { const logRollFn = httpsCallable(functions, 'logCommandersRolled'); logRollFn({ count: numOpts }); } catch(e) {}
            }, playSound);
        } catch (err) { showToast("Error reading the archives. Check console.", true); if(btn) { btn.disabled = false; btn.innerHTML = "Reveal Commanders"; } }
    }

    async function renderInitialChoice(container, s) {
        const mode = s.selectionMode || 'both';
        let html = `<div style="display:flex; flex-direction:column; gap:20px; align-items:center; margin-top: 30px;">`;
        if (mode === 'both' || mode === 'random') html += `<button id="rollBtn" class="select-btn" style="width:auto; padding:20px 40px; font-size:1.3rem;">Reveal Commanders</button>`;
        if (mode === 'both') html += `<p style="color:#aaa; margin:0; font-family:Cinzel;">- OR -</p>`;
        if (mode === 'both' || mode === 'manual') html += `<button id="manualBtn" class="select-btn" style="width:auto; padding:15px 30px; font-size:1rem; background:#444; border-color:#666;">Search Specific Commander</button>`;

        html += `<div style="margin-top: 20px; background: #111; padding: 20px; border-radius: 8px; border: 1px solid #333; width: 90%; max-width: 600px; box-sizing: border-box;">
            <p id="poolCountText" style="color:var(--gold); font-family:Cinzel; margin:0 0 15px 0; font-size:1.1rem;"><span class="mana-spinner"></span> Sifting Archives...</p>
            <button id="showPoolBtn" class="secondary-btn" style="padding: 8px 15px; font-size: 0.9rem; display:none;">Show Eligible Commanders</button>
            <div id="poolGrid" style="display:none; flex-wrap:wrap; gap:6px; justify-content:center; margin-top: 20px;"></div></div></div>`;
        
        container.innerHTML = html;
        if(document.getElementById('rollBtn')) document.getElementById('rollBtn').onclick = () => { rollCommanders(); };
        if(document.getElementById('manualBtn')) document.getElementById('manualBtn').onclick = () => { isSearchingManually = true; renderManualSearch(container, s); };

        const archives = await getArchives();
        let pool = archives ? archives.filter(c => {
            let price = s.currency === 'eur' ? c.prices.eur : c.prices.usd;
            if (parseFloat(s.budget) !== 0 && price >= parseFloat(s.budget)) return false;
            if (s.noPartner && c.isPartner) return false;
            if (s.maxRank !== 0 && c.rank_edhrec < s.maxRank) return false;
            if (s.minRank !== 0 && c.rank_edhrec > s.minRank) return false;
            return true;
        }) : [];

        const poolCountText = document.getElementById('poolCountText'); const showBtn = document.getElementById('showPoolBtn'); const grid = document.getElementById('poolGrid');
        if (poolCountText) poolCountText.innerHTML = `Eligible Commanders in Archives: <span style="color:white;">${pool.length}</span>`;
        if (showBtn && pool.length > 0) {
            showBtn.style.display = 'inline-block';
            showBtn.onclick = () => {
                playSound('sfx-click');
                if (grid.style.display === 'none') {
                    grid.style.display = 'flex'; showBtn.innerText = "Hide Pool";
                    if (grid.innerHTML.trim() === "") {
                        let gridHtml = '';
                        pool.forEach(c => {
                            const img = safeHttpUrl(c.image_uris?.normal || c.image1, 'card_back.webp', { allowRelative: true });
                            gridHtml += `<div class="pool-card-wrapper" title="${escapeHtml(c.name)}"><img src="${escapeHtml(img)}" class="pool-card-img" loading="lazy"></div>`;
                        });
                        grid.innerHTML = gridHtml;
                    }
                } else { grid.style.display = 'none'; showBtn.innerText = "Show Eligible Commanders"; }
            };
        }
    }

    async function renderManualSearch(container, s) {
        const archives = await getArchives();
        container.innerHTML = `
            <div style="display:flex; flex-direction:column; align-items:center; gap:15px; margin-top:20px;">
                <h3 style="color:var(--gold); font-family:Cinzel; margin:0;">Search Commander</h3>
                <input type="text" id="manualInput" placeholder="Type commander name..." autocomplete="off" style="width:90%; max-width:350px; padding:12px; border-radius:5px; border:1px solid #555; background:#222; color:white; font-size:1.1rem;">
                <div id="searchResults" style="width:90%; max-width:350px; max-height:350px; overflow-y:auto; background:#151515; border:1px solid #333; border-radius:5px; display:none;"></div>
                <button id="backToRollBtn" class="select-btn" style="background:#444; border-color:#666; width:auto; padding:10px 30px; margin-top:10px;">Back</button>
            </div>`;

        document.getElementById('backToRollBtn').onclick = () => { isSearchingManually = false; renderInitialChoice(container, s); };
        const input = document.getElementById('manualInput'); const resultsDiv = document.getElementById('searchResults'); input.focus();

        input.oninput = debounce(() => {
            const val = input.value.trim().toLowerCase(); if (val.length < 2) { resultsDiv.style.display = 'none'; return; }
            const filtered = archives.filter(c => {
                if (!c.name.toLowerCase().includes(val)) return false;
                let price = s.currency === 'eur' ? c.prices.eur : c.prices.usd;
                if (parseFloat(s.budget) !== 0 && price >= parseFloat(s.budget)) return false;
                if (s.noPartner && c.isPartner) return false;
                if (s.maxRank !== 0 && c.rank_edhrec < s.maxRank) return false;
                if (s.minRank !== 0 && c.rank_edhrec > s.minRank) return false;
                return true;
            }).sort((a, b) => a.rank_edhrec - b.rank_edhrec).slice(0, 20);

            resultsDiv.innerHTML = "";
            if (filtered.length === 0) resultsDiv.innerHTML = `<div style="padding:15px; color:#888; text-align:center;">No eligible commanders found.</div>`;
            else {
                filtered.forEach(c => {
                    const div = document.createElement('div'); div.className = 'search-result-item';
                    let priceStr = s.currency === 'eur' ? `€${c.prices.eur}` : `$${c.prices.usd}`;
                    const safeThumb = safeHttpUrl(c.image1, 'card_back.webp', { allowRelative: true });
                    div.innerHTML = `<img src="${escapeHtml(safeThumb)}" style="width:50px; border-radius:4px;" loading="lazy"><div style="text-align:left;"><div style="color:white; font-weight:bold; font-size:0.95rem;">${escapeHtml(c.name)}</div><div style="font-size:0.8rem; color:#aaa;">Rank #${Number(c.rank_edhrec) || 0} • <span style="color:#2ecc71;">${escapeHtml(priceStr)}</span></div></div>`;
                    div.onclick = () => {
                        playSound('sfx-click'); showConfirm("Confirm Selection", `Select ${c.name} as your commander?`, async () => {
                            playSound('sfx-choose');
                            try {
                                await saveCommanderSelection({
                                    selected: c.name,
                                    image: c.image1,
                                    display_rank: c.rank_edhrec,
                                    scryfall_uri: c.scryfall_uri,
                                    color_identity: c.color_identity || [],
                                    generated: null,
                                    rerollCount: 0
                                });
                            } catch (err) {
                                showToast(err?.message || "Failed to save commander selection.", true);
                            }
                        });
                    };
                    resultsDiv.appendChild(div);
                });
            }
            resultsDiv.style.display = 'block';
        }, 300);
    }

    function renderSelectionScreen(list, currentRerollCount, maxRerollsAllowed, s) {
        const container = document.getElementById('content'); const isInitialRender = container.querySelectorAll('.option-card').length === 0;
        const canReroll = currentRerollCount < maxRerollsAllowed; const rerollsRemaining = maxRerollsAllowed - currentRerollCount;

        const createCardDiv = (card, i) => {
            let img1 = safeHttpUrl(card.image_uris?.normal || (card.card_faces && card.card_faces[0].image_uris?.normal) || card.image1, 'card_back.webp', { allowRelative: true });
            let rawImg2 = (card.card_faces && card.card_faces[1] && card.card_faces[1].image_uris?.normal) || card.image2 || null;
            let img2 = rawImg2 ? safeHttpUrl(rawImg2, '', { allowRelative: true }) : null;
            let priceString = "Price N/A";
            if (card.prices) { if (s.currency === 'eur' && card.prices.eur !== 9999) priceString = `€${card.prices.eur}`; else if (s.currency === 'usd' && card.prices.usd !== 9999) priceString = `$${card.prices.usd}`; }
            
            const safeCardName = escapeHtml(card.name);
            const edhrecSlug = String(card.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
            const edhrecLink = safeHttpUrl(`https://edhrec.com/commanders/${edhrecSlug}`, 'https://edhrec.com');
            const cardDiv = document.createElement('div'); cardDiv.className = 'option-card'; cardDiv.setAttribute('data-name', card.name || ''); 
            
            let imageHtml = img2
                ? `<div class="scene"><div class="card-3d" id="card3d-${i}"><a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" style="display:block;" class="card-face card-face-front cmdr-ext-link"><img src="${escapeHtml(img1)}" class="commander-img" loading="lazy"></a><a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" style="display:block;" class="card-face card-face-back cmdr-ext-link"><img src="${escapeHtml(img2)}" class="commander-img" loading="lazy"></a></div></div><button type="button" class="flip-btn" data-flip-id="card3d-${i}">🔄 Flip Card</button>`
                : `<a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" class="cmdr-ext-link"><img id="img-${i}" src="${escapeHtml(img1)}" class="commander-img" loading="lazy"></a>`;

            cardDiv.innerHTML = `
                <div class="option-card-header">
                    <span class="option-rank-pill">Rank #${Number(card.display_rank) || 0}</span>
                    <div class="mana-container" style="margin:0;">${getColorBadges(card.color_identity)}</div>
                </div>
                <div class="option-card-img-wrapper">
                    ${imageHtml}
                </div>
                <div class="option-card-body">
                    <h3 class="option-card-title" title="${safeCardName}">${safeCardName}</h3>
                    <div class="option-card-price">${escapeHtml(priceString)}</div>
                </div>
                <div class="option-card-actions">
                    <button type="button" class="select-btn select-cmdr-cta" data-idx="${i}">⚔️ Select Commander</button>
                    <button type="button" class="inspect-action-btn" data-card-name="${safeCardName}">✨ 3D Inspect</button>
                    ${canReroll ? `<button type="button" class="reroll-btn" data-idx="${i}" id="btn-reroll-${i}">🎲 Reroll Slot (${rerollsRemaining} left)</button>` : ''}
                </div>
            `;

            cardDiv.querySelectorAll('.cmdr-ext-link').forEach((a) => {
                a.addEventListener('click', () => playSound('sfx-click'));
            });
            const flipBtn = cardDiv.querySelector('.flip-btn');
            if (flipBtn) {
                flipBtn.onclick = (event) => window.flipCard3D(flipBtn.dataset.flipId, event);
            }
            const inspectBtn = cardDiv.querySelector('.inspect-action-btn');
            if (inspectBtn) {
                inspectBtn.onclick = () => window.openCardInspector?.(card.name);
            }

            cardDiv.querySelector('.select-btn').onclick = () => {
                playSound('sfx-click'); 
                showConfirm("Seal Your Champion?", `Are you sure you want to lock in ${card.name} as your commander?`, () => {
                    handlePartnerSelection(card, img1);
                });
            };

            const rerollBtn = cardDiv.querySelector(`#btn-reroll-${i}`);
            if (rerollBtn) {
                rerollBtn.onclick = async () => {
                    playSound('sfx-click'); showConfirm("Risk the Archives?", `Are you sure you want to reroll this slot? You have ${rerollsRemaining} reroll(s) remaining!`, async () => {
                        playSound('sfx-click'); rerollBtn.disabled = true; rerollBtn.innerHTML = '<span class="mana-spinner"></span> Sifting...'; cardDiv.classList.remove('revealed'); cardDiv.classList.add('fading-out'); 
                        try {
                            const currentS = (await get(ref(db, `rooms/${state.currentRoom}/settings`))).val();
                            const newCard = await fetchOneFromPool(currentS, new Set(list.map(c => c.name)));
                            if (newCard.error) { showToast("The Archives are empty! Settings are too strict.", true); rerollBtn.disabled = false; rerollBtn.innerHTML = `Reroll Slot (${rerollsRemaining} left)`; cardDiv.classList.remove('fading-out'); cardDiv.classList.add('revealed'); return; }
                            list[i] = newCard; await update(ref(db, `rooms/${state.currentRoom}/players/${state.currentPlayerId}`), { generated: list, rerollCount: currentRerollCount + 1 });
                        } catch (err) { showToast("Error rerolling.", true); }
                    });
                };
            }
            return cardDiv;
        };

        if (isInitialRender) {
            container.innerHTML = ""; list.forEach((card, i) => { const cardDiv = createCardDiv(card, i); container.appendChild(cardDiv); setTimeout(() => { playSound('sfx-reveal'); cardDiv.classList.add('revealed'); }, i * 1200 + 100); });
        } else {
            list.forEach((card, i) => {
                const existingCard = container.children[i];
                if (!existingCard || existingCard.getAttribute('data-name') !== (card.name || '')) {
                    const newCardDiv = createCardDiv(card, i); if (existingCard) container.replaceChild(newCardDiv, existingCard); else container.appendChild(newCardDiv);
                    setTimeout(() => { playSound('sfx-reveal'); newCardDiv.classList.add('revealed'); }, 50);
                } else {
                    const updatedCardDiv = createCardDiv(card, i); updatedCardDiv.classList.add('revealed'); updatedCardDiv.style.transition = 'none'; 
                    container.replaceChild(updatedCardDiv, existingCard); setTimeout(() => { updatedCardDiv.style.transition = ''; }, 50);
                }
            });
        }
        attachScrollListener('content', 'player-scroll-left', 'player-scroll-right');
    }

    async function renderInteractiveDraft(activeDraft, container, s, players) {
        if (activeDraft.isComplete) { container.innerHTML = `<div style="display:flex; flex-direction:column; align-items:center; margin-top:50px;"><h2 style="color:var(--gold); font-family:Cinzel;">Finalizing Draft...</h2><span class="mana-spinner"></span></div>`; return; }
        if (activeDraft.format === 'async_draft') { const { renderAsyncDraft } = await import('./draft-async.js?v=12.10'); renderAsyncDraft(activeDraft, container, s, state.currentPlayerId, players, utils); } 
        else if (activeDraft.format === 'snake_draft') { const { renderSnakeDraft } = await import('./draft-snake.js?v=12.10'); renderSnakeDraft(activeDraft, container, s, state.currentPlayerId, players, utils); } 
        else if (activeDraft.format === 'burn_draft') { const { renderBurnDraft } = await import('./draft-burn.js?v=12.10'); renderBurnDraft(activeDraft, container, s, state.currentPlayerId, players, utils); }
    }

    function renderFinalSelection(list, s) {
        const container = document.getElementById('content'); container.innerHTML = `<div style="width:100%; text-align:center; margin-bottom: 20px;"><h2 style="color:var(--gold); font-family:Cinzel;">Draft Complete!</h2><p style="color:#aaa;">Choose your champion from the commanders you drafted.</p></div>`;
        const cardContainer = document.createElement('div'); cardContainer.style.display = 'flex'; cardContainer.style.flexWrap = 'wrap'; cardContainer.style.justifyContent = 'center'; cardContainer.style.gap = '30px'; cardContainer.style.width = '100%';
        
        list.forEach((card, i) => {
            let img1 = safeHttpUrl(card.image_uris?.normal || (card.card_faces && card.card_faces[0].image_uris?.normal) || card.image1, 'card_back.webp', { allowRelative: true });
            let rawImg2 = (card.card_faces && card.card_faces[1] && card.card_faces[1].image_uris?.normal) || card.image2 || null;
            let img2 = rawImg2 ? safeHttpUrl(rawImg2, '', { allowRelative: true }) : null;
            let priceString = "Price N/A"; if (card.prices) { if (s.currency === 'eur' && card.prices.eur !== 9999) priceString = `€${card.prices.eur}`; else if (s.currency === 'usd' && card.prices.usd !== 9999) priceString = `$${card.prices.usd}`; }
            const safeCardName = escapeHtml(card.name);
            const edhrecSlug = String(card.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
            const edhrecLink = safeHttpUrl(`https://edhrec.com/commanders/${edhrecSlug}`, 'https://edhrec.com');
            const cardDiv = document.createElement('div'); cardDiv.className = 'option-card revealed'; cardDiv.style.transition = 'none'; cardDiv.style.transform = 'none'; cardDiv.style.opacity = '1';
            
            let imageHtml = img2
                ? `<div class="scene"><div class="card-3d" id="final-card3d-${i}"><a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" style="display:block;" class="card-face card-face-front cmdr-ext-link"><img src="${escapeHtml(img1)}" class="commander-img" loading="lazy"></a><a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" style="display:block;" class="card-face card-face-back cmdr-ext-link"><img src="${escapeHtml(img2)}" class="commander-img" loading="lazy"></a></div></div><button type="button" class="flip-btn" data-flip-id="final-card3d-${i}">🔄 Flip Card</button>`
                : `<a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" class="cmdr-ext-link"><img id="final-img-${i}" src="${escapeHtml(img1)}" class="commander-img" loading="lazy"></a>`;

            cardDiv.innerHTML = `${imageHtml}<p class="price-tag" style="margin-top: 15px;">${escapeHtml(priceString)}</p><div class="mana-container">${getColorBadges(card.color_identity)}</div><p class="rank-tag" style="color:var(--gold); font-weight:bold; font-size: 1rem; margin-bottom: 15px;">EDHREC Rank: #${Number(card.display_rank) || 0}</p><button type="button" class="select-btn" data-idx="${i}">Lock In ${safeCardName}</button>`;
            cardDiv.querySelectorAll('.cmdr-ext-link').forEach((a) => {
                a.addEventListener('click', () => playSound('sfx-click'));
            });
            const flipBtn = cardDiv.querySelector('.flip-btn');
            if (flipBtn) {
                flipBtn.onclick = (event) => window.flipCard3D(flipBtn.dataset.flipId, event);
            }
            cardDiv.querySelector('.select-btn').onclick = () => { 
                playSound('sfx-click'); 
                showConfirm("Seal Your Champion?", `Are you sure you want to lock in ${card.name} as your commander? This choice is final.`, () => { 
                    handlePartnerSelection(card, img1);
                }); 
            };
            cardContainer.appendChild(cardDiv);
        });
        container.appendChild(cardContainer); attachScrollListener('content', 'player-scroll-left', 'player-scroll-right');
    }

    function renderFinalForm(data) {
        const container = document.getElementById('content');
        const safeSelected = escapeHtml(data.selected);
        const edhrecSlug = String(data.selected || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const edhrecLink = safeHttpUrl(`https://edhrec.com/commanders/${edhrecSlug}`, 'https://edhrec.com');
        const safeImg = safeHttpUrl(data.image, 'card_back.webp', { allowRelative: true });

        container.innerHTML = `
            <div class="form-container">
                <h2 style="color:var(--gold); font-family:Cinzel; margin-bottom:10px;">Commander Selected</h2>
                <h3 style="font-family:Cinzel; color:white; font-size:1.6rem; margin-bottom:5px;">${safeSelected}</h3>
                <div class="mana-container">${getColorBadges(data.color_identity)}</div>
                <p style="margin: 0 0 15px 0; font-size: 1.1rem; color: #d4af37; font-weight:bold;">EDHREC Rank: ${data.display_rank ? `#${Number(data.display_rank)}` : "Unranked"}</p>
                <a id="finalFormEdhrecLink" href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" title="View on EDHREC"><img src="${escapeHtml(safeImg)}" class="final-commander-img" loading="lazy"></a><br><br>
                
                <div style="display: flex; gap: 10px; justify-content: center; margin-bottom: 25px; flex-wrap: wrap;">
                    <button id="brewMoxfield" class="secondary-btn" style="padding: 8px 12px; font-size: 0.85rem; border-color: #dfb2f4; color: #dfb2f4; box-shadow: 0 0 10px rgba(223, 178, 244, 0.2);">☕ Brew on Moxfield</button>
                    <button id="brewArchidekt" class="secondary-btn" style="padding: 8px 12px; font-size: 0.85rem; border-color: #00b0f0; color: #00b0f0; box-shadow: 0 0 10px rgba(0, 176, 240, 0.2);">📐 Brew on Archidekt</button>
                </div>

                <p style="font-family:Cinzel; color:var(--gold);">Submit Deck Link</p>
                <input type="text" id="linkIn" value="${data.deck ? escapeHtml(data.deck) : ''}" placeholder="Moxfield / Archidekt URL..." style="width:80%; max-width:300px; font-size: 16px;">
                <br><button id="saveDeckBtn" class="select-btn">Save & Calculate Price</button>
            </div>`;

        document.getElementById('finalFormEdhrecLink')?.addEventListener('click', () => playSound('sfx-click'));

        document.getElementById('brewMoxfield').onclick = () => {
            playSound('sfx-click');
            const setPart = data.card_set ? ` (${data.card_set.toUpperCase()})` : '';
            const numPart = data.collector_number ? ` ${data.collector_number}` : '';
            const decklist = `1 ${data.selected}${setPart}${numPart} *CMDR*`;
            const url = `https://www.moxfield.com/import?c=${encodeURIComponent(decklist)}`;
            window.open(url, '_blank', 'noopener,noreferrer');
            showToast("Opening Moxfield importer with exact card art...", false, 3000, true);
        };

        document.getElementById('brewArchidekt').onclick = async () => {
            playSound('sfx-click');
            const btn = document.getElementById('brewArchidekt');
            const originalText = btn.innerHTML;
            btn.innerHTML = '<span class="mana-spinner"></span> Loading...';
            btn.disabled = true;
            
            try {
                let scryfallId = data.scryfall_id;
                if (!scryfallId) {
                    const nameMatch = data.selected.includes(" // ") ? data.selected.split(" // ")[0] : data.selected;
                    const res = await fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(nameMatch)}`);
                    if (!res.ok) throw new Error("Card not found");
                    const scryData = await res.json();
                    scryfallId = scryData.id;
                }
                
                const payload = [{ "c": "c", "f": 0, "q": 1, "u": scryfallId }];
                window.open(`https://archidekt.com/sandbox?deck=${encodeURIComponent(JSON.stringify(payload))}`, '_blank', 'noopener,noreferrer');
                showToast("Archidekt Sandbox created!", false, 3000, true);
            } catch(e) {
                const setPart = data.card_set ? ` (${data.card_set.toUpperCase()})` : '';
                const numPart = data.collector_number ? ` ${data.collector_number}` : '';
                navigator.clipboard.writeText(`${data.selected}${setPart}${numPart}`).then(() => {
                    showToast("Commander copied! Paste into Archidekt.", false, 4000, true);
                    window.open('https://www.archidekt.com/', '_blank', 'noopener,noreferrer');
                });
            } finally {
                btn.innerHTML = originalText;
                btn.disabled = false;
            }
        };

        document.getElementById('saveDeckBtn').onclick = async () => {
            playSound('sfx-click'); const link = document.getElementById('linkIn').value.trim(); const lowerLink = link.toLowerCase();
            if (!link) return showToast("Please enter a URL.", true);
            const validatedLink = safeHttpUrl(link, '');
            if (!validatedLink) {
                return showToast("Invalid URL. Must start with http:// or https://", true);
            }
            const s = (await get(ref(db, `rooms/${state.currentRoom}/settings`))).val() || {};
            const isBlindHidden = s.blindDraft === true && s.revealed !== true;

            if (lowerLink.includes("archidekt.com") || lowerLink.includes("moxfield.com")) {
                const btn = document.getElementById('saveDeckBtn'); btn.innerHTML = '<span class="mana-spinner"></span> Calculating...'; btn.disabled = true;
                showToast(lowerLink.includes("moxfield.com") ? "Calculating deck price... (Moxfield APIs may take a few seconds)" : "Calculating deck price...", false, 0);
                try {
                    const res = await fetchDeckPriceLocal(validatedLink, s.currency, s.includeCmdr, data.selected);
                    if (res.error) { showToast(res.error, true); } else {
                        const maxDeckBudget = s.deckBudget !== undefined ? parseFloat(s.deckBudget) : 50;
                        const maxBracket = s.maxBracket !== undefined ? parseFloat(s.maxBracket) : 0;
                        const isSizeLegal = res.isLegal === true;
                        const isBracketLegal = maxBracket === 0 || !res.deckBracket || res.deckBracket <= maxBracket;
                        const overallLegal = isSizeLegal && isBracketLegal;
                        const isUnderBudget = maxDeckBudget === 0 || (res.total || 0) <= maxDeckBudget;

                        let updates = { deck: validatedLink, deckPrice: res.total || 0, isLegal: overallLegal, deckSize: res.deckSize, deckSalt: res.deckSalt, deckBracket: res.deckBracket };
                        if (res.commanderArt) updates.image = res.commanderArt;
                        if (overallLegal && isUnderBudget && data.lockedDeckPrice === undefined) updates.lockedDeckPrice = res.total || 0;

                        if (isBlindHidden) {
                            const submitBlindFn = httpsCallable(functions, 'submitBlindPick');
                            await submitBlindFn({
                                roomId: state.currentRoom,
                                pickData: {
                                    selected: data.selected,
                                    image: updates.image || data.image || null,
                                    display_rank: data.display_rank ?? null,
                                    scryfall_uri: data.scryfall_uri || null,
                                    color_identity: data.color_identity || [],
                                    card_set: data.card_set || '',
                                    collector_number: data.collector_number || '',
                                    scryfall_id: data.scryfall_id || '',
                                    companion: data.companion || null,
                                    ...updates
                                }
                            });
                        } else {
                            await update(ref(db, `rooms/${state.currentRoom}/players/${state.currentPlayerId}`), updates);
                        }
                        
                        if (!isBracketLegal) {
                            showToast(`Deck saved! ⚠️ Note: Deck is Bracket ${res.deckBracket}, exceeding lobby limit of ${maxBracket}.`, true, 5000);
                        } else {
                            showToast("Deck sealed and priced!", false, 3000, true);
                        }
                        setTimeout(() => window.closePlayerView(), 1200); 
                    }
                } catch (e) { showToast("Calculation failed. Check URL.", true); } finally { btn.innerHTML = "Save & Calculate Price"; btn.disabled = false; }
            } else {
                showConfirm("Unverified Deck URL", "Automatic legality and price verification only work with Archidekt and Moxfield. External links will be marked as unverified (0 price, requires manual host approval). Do you want to proceed?", async () => {
                    const unverifiedUpdates = { deck: validatedLink, deckPrice: 0, isLegal: false };
                    if (isBlindHidden) {
                        const submitBlindFn = httpsCallable(functions, 'submitBlindPick');
                        await submitBlindFn({
                            roomId: state.currentRoom,
                            pickData: {
                                selected: data.selected,
                                image: data.image || null,
                                display_rank: data.display_rank ?? null,
                                scryfall_uri: data.scryfall_uri || null,
                                color_identity: data.color_identity || [],
                                ...unverifiedUpdates
                            }
                        });
                    } else {
                        await update(ref(db, `rooms/${state.currentRoom}/players/${state.currentPlayerId}`), unverifiedUpdates);
                    }
                    showToast("Deck saved (unverified external URL — requires host approval or Archidekt/Moxfield).", false, 3500, true);
                    setTimeout(() => window.closePlayerView(), 1000);
                });
            }
        };
    }

    window.flipCard3D = (cardId, event) => { if(event) { event.preventDefault(); event.stopPropagation(); } playSound('sfx-click'); const card = document.getElementById(cardId); if (card) card.classList.toggle('is-flipped'); };

    window.interactiveDraftAction = async (actionType, payload, event) => {
        if (event && event.target) {
            const cardEl = event.target.closest('.option-card');
            if (cardEl) {
                document.querySelectorAll('.option-card .select-btn').forEach(btn => btn.disabled = true);
                if (actionType === 'burn_pick') {
                    playSound('sfx-click');
                    cardEl.classList.add('card-burn-effect');
                } else {
                    playSound('sfx-choose');
                    cardEl.classList.add('card-pick-effect');
                }
                await new Promise(r => setTimeout(r, 550));
            }
        }
        if (actionType === 'async_pick') { const { handleAsyncPick } = await import('./draft-async.js?v=12.10'); await handleAsyncPick(payload, state.currentRoom, state.currentPlayerId, utils); } 
        else if (actionType === 'snake_pick') { const { handleSnakePick } = await import('./draft-snake.js?v=12.10'); await handleSnakePick(payload, state.currentRoom, state.currentPlayerId, utils); } 
        else if (actionType === 'burn_pick') { const { handleBurnPick } = await import('./draft-burn.js?v=12.10'); await handleBurnPick(payload, state.currentRoom, state.currentPlayerId, utils); }
    };

    async function handlePartnerSelection(card, img1) {
        if (!card.isPartner) {
            playSound('sfx-choose');
            try {
                await saveCommanderSelection({ 
                    selected: card.name, 
                    image: img1, 
                    display_rank: card.display_rank, 
                    scryfall_uri: card.scryfall_uri, 
                    color_identity: card.color_identity || [], 
                    card_set: card.set || '', 
                    collector_number: card.collector_number || '', 
                    scryfall_id: card.id || '', 
                    generated: null, 
                    rerollCount: 0 
                });
            } catch (err) {
                showToast(err?.message || "Failed to save commander selection.", true);
            }
            return;
        }

        showConfirm("Partner / Background Detected!", `"${card.name}" can be paired with another Partner or Background. Would you like to roll and choose a Companion Partner?`, async () => {
            try {
                showToast("Rolling eligible partner companions...", false, 2000);
                const archives = await getArchives();
                const settingsSnap = await get(ref(db, `rooms/${state.currentRoom}/settings`));
                const s = settingsSnap.val() || {};
                
                const eligiblePartners = (archives || []).filter(c => {
                    if (!c.isPartner || c.name === card.name) return false;
                    let price = s.currency === 'eur' ? c.prices?.eur : c.prices?.usd;
                    if (parseFloat(s.budget) !== 0 && price >= parseFloat(s.budget)) return false;
                    return true;
                });

                if (eligiblePartners.length === 0) {
                    showToast("No additional partners match room budget. Sealing solo commander.", true, 3500);
                    sealSolo(card, img1);
                    return;
                }

                const companions = eligiblePartners.sort(() => Math.random() - 0.5).slice(0, 3).map(formatCardData);
                renderPartnerCompanionModal(card, img1, companions);
            } catch(e) {
                console.error("Partner roll error:", e);
                sealSolo(card, img1);
            }
        }, () => {
            sealSolo(card, img1);
        });
    }

    async function sealSolo(card, img1) {
        playSound('sfx-choose');
        try {
            await saveCommanderSelection({ 
                selected: card.name, 
                image: img1, 
                display_rank: card.display_rank, 
                scryfall_uri: card.scryfall_uri, 
                color_identity: card.color_identity || [], 
                card_set: card.set || '', 
                collector_number: card.collector_number || '', 
                scryfall_id: card.id || '', 
                generated: null, 
                rerollCount: 0 
            });
        } catch (err) {
            showToast(err?.message || "Failed to seal commander.", true);
        }
    }

    function renderPartnerCompanionModal(card1, img1, companions) {
        let modal = document.getElementById('partnerCompanionModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'partnerCompanionModal';
            modal.className = 'inspect-modal-overlay';
            document.body.appendChild(modal);
        }

        modal.style.display = 'flex';
        modal.innerHTML = `
            <div class="inspect-modal-backdrop" data-action="close-companion-modal"></div>
            <div class="inspect-modal-container" style="max-width: 900px; width: 95%;">
                <button type="button" class="inspect-close-btn" data-action="close-companion-modal">✕</button>
                <div style="padding: 25px; text-align: center; width: 100%; box-sizing: border-box;">
                    <h2 style="font-family: Cinzel; color: var(--gold); margin: 0 0 5px 0;">⚔️ Choose Your Companion Partner</h2>
                    <p style="color: #aaa; margin: 0 0 20px 0; font-size: 0.95rem;">
                        Primary Commander: <strong style="color: white;">${escapeHtml(card1.name)}</strong>
                    </p>

                    <div style="display: flex; flex-wrap: wrap; justify-content: center; gap: 20px; margin-bottom: 25px;">
                        ${companions.map((comp, idx) => {
                            const compImg = safeHttpUrl(comp.image1 || comp.image_uris?.normal, 'card_back.webp', { allowRelative: true });
                            return `
                            <div class="option-card revealed partner-comp-card" style="width: 220px; padding: 12px; transition: transform 0.15s ease;">
                                <img src="${escapeHtml(compImg)}" style="width: 100%; border-radius: 8px;" alt="${escapeHtml(comp.name)}">
                                <h4 style="margin: 10px 0 5px 0; color: white; font-size: 0.95rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(comp.name)}</h4>
                                <div class="mana-container">${getColorBadges(comp.color_identity)}</div>
                                <button type="button" class="select-btn" data-action="confirm-companion" data-comp-idx="${idx}" style="width: 100%; margin-top: 10px; padding: 8px 12px; font-size: 0.85rem;">
                                    Pair with ${escapeHtml(comp.name)}
                                </button>
                            </div>
                            `;
                        }).join('')}
                    </div>

                    <button type="button" class="secondary-btn" data-action="seal-solo-companion" style="padding: 8px 20px; font-size: 0.9rem;">
                        Skip Companion (Play ${escapeHtml(card1.name)} Solo)
                    </button>
                </div>
            </div>
        `;

        modal.querySelectorAll('.partner-comp-card').forEach((cardEl) => {
            cardEl.addEventListener('mouseenter', () => { cardEl.style.transform = 'translateY(-6px)'; });
            cardEl.addEventListener('mouseleave', () => { cardEl.style.transform = 'none'; });
        });

        delegateEvent(modal, 'click', '[data-action]', async (_event, target) => {
            const action = target.dataset.action;
            if (action === 'close-companion-modal') {
                modal.style.display = 'none';
                return;
            }
            if (action === 'seal-solo-companion') {
                modal.style.display = 'none';
                await sealSolo(card1, img1);
                return;
            }
            if (action === 'confirm-companion') {
                const idx = Number(target.dataset.compIdx);
                const comp = companions[idx];
                if (!comp) return;
                modal.style.display = 'none';
                playSound('sfx-choose');

                const dualName = `${card1.name} // ${comp.name}`;
                const combinedColors = Array.from(new Set([...(card1.color_identity || []), ...(comp.color_identity || [])]));

                try {
                    await saveCommanderSelection({ 
                        selected: dualName, 
                        image: img1, 
                        display_rank: card1.display_rank, 
                        scryfall_uri: card1.scryfall_uri, 
                        color_identity: combinedColors, 
                        card_set: card1.set || '', 
                        collector_number: card1.collector_number || '', 
                        scryfall_id: card1.id || '', 
                        companion: {
                            name: comp.name,
                            image: comp.image1 || comp.image_uris?.normal || null,
                            color_identity: comp.color_identity || []
                        },
                        generated: null, 
                        rerollCount: 0 
                    });
                    showToast(`👑 Locked in dual commanders: ${dualName}!`, false, 3500, true);
                } catch (err) {
                    showToast(err?.message || "Failed to seal dual commanders.", true);
                }
            }
        });
    }

    window.openPlayerView = async () => {
        playSound('sfx-click'); switchView('view-player'); getArchives(); isSearchingManually = false;
        if (state.activePlayerListener) { state.activePlayerListener(); state.activePlayerListener = null; }
        
        const settingsSnap = await get(ref(db, `rooms/${state.currentRoom}/settings`)); const s = settingsSnap.val() || {}; const maxRerollsAllowed = s.maxRerolls !== undefined ? s.maxRerolls : 1;
        get(ref(db, `rooms/${state.currentRoom}/players/${state.currentPlayerId}`)).then(snap => {
            const pName = snap.val()?.name || 'Player';
            document.getElementById('playerTitle').textContent = pName + "'s Challenge";
        });

        // Listen for changes in the room data
        state.activePlayerListener = onValue(ref(db, `rooms/${state.currentRoom}`), async (snap) => {
            const roomData = snap.val() || {}; const currentS = roomData.settings || s; const data = roomData.players?.[state.currentPlayerId] || {}; const activeDraft = roomData.activeDraft;
            if (!document.getElementById('view-player').classList.contains('active')) return;
            const container = document.getElementById('content');

            if (data.selected) {
                isSearchingManually = false;
                renderFinalForm(data);
            } else if (data.blindLocked && currentS.blindDraft === true && currentS.revealed !== true && auth.currentUser?.uid) {
                isSearchingManually = false;
                try {
                    const secretSnap = await get(ref(db, `room_secret_picks/${state.currentRoom}/${auth.currentUser.uid}`));
                    const secretData = secretSnap.val();
                    if (secretData && secretData.selected) {
                        renderFinalForm({ ...data, ...secretData });
                        return;
                    }
                } catch (_) {}
                container.innerHTML = `<div class="form-container"><h2 style="color:var(--gold); font-family:Cinzel;">🔒 Blind Pick Locked</h2><p style="color:#aaa;">Your commander pick is safely hidden until all players lock in or the Host reveals the draft.</p></div>`;
            }
            else if (activeDraft && currentS.draftFormat !== 'independent') { isSearchingManually = false; renderInteractiveDraft(activeDraft, container, currentS, roomData.players); }
            else if (data.generated) {
                isSearchingManually = false;
                if (activeDraft?.draftMode === 'set_draft' || currentS.draftMode === 'set_draft') { window.renderDeckBuilder(data.generated, container); }
                else if (currentS.draftFormat !== 'independent') { renderFinalSelection(data.generated, currentS); } 
                else { renderSelectionScreen(data.generated, data.rerollCount || 0, currentS.maxRerolls !== undefined ? currentS.maxRerolls : maxRerollsAllowed, currentS); }
            }
            else { if (!isSearchingManually) { renderInitialChoice(container, currentS); } }
        });
    };

    window.closePlayerView = () => { playSound('sfx-click'); if (state.activePlayerListener) { state.activePlayerListener(); state.activePlayerListener = null; } switchView('view-dashboard'); };
}