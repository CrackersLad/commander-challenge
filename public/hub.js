import { db, auth, functions } from './firebase-setup.js?v=12.7';
import { ref, get } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-database.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-functions.js";
import { escapeHtml, safeHttpUrl, delegateEvent } from './security-utils.js?v=12.7';

export function initHubModule(utils, state, coreUi) {
    const { playSound, switchView, sanitizeHTML, getRoomCreationTime, getArchives, showToast, getColorBadges } = utils;
    const { initDashboard, initLobby } = coreUi;

    window.toggleNavMenu = (menuId, event) => {
        if (event) {
            event.stopPropagation();
            event.preventDefault();
        }
        const menu = document.getElementById(menuId);
        if (!menu) return;
        const isVisible = menu.style.display === 'block';
        window.closeAllNavMenus();
        if (!isVisible) {
            menu.style.display = 'block';
        }
    };

    window.closeAllNavMenus = () => {
        document.querySelectorAll('.nav-popup-menu').forEach(m => m.style.display = 'none');
    };

    document.addEventListener('click', () => {
        window.closeAllNavMenus();
    });

    document.addEventListener('touchstart', (e) => {
        if (!e.target.closest('.nav-dropdown-wrapper')) {
            window.closeAllNavMenus();
        }
    }, { passive: true });

    const INTENT_PANEL_MAP = {
        play: 'section-play',
        draft: 'section-draft',
        collection: 'section-collection',
        inspire: 'section-rolls'
    };

    const SECTION_INTENT_MAP = {
        'section-play': 'play',
        'section-draft': 'draft',
        'section-collection': 'collection',
        'section-rolls': 'inspire'
    };

    window.selectLandingIntent = (intent) => {
        const panelId = INTENT_PANEL_MAP[intent] || 'section-play';
        document.querySelectorAll('.intent-card[role="tab"]').forEach(tab => {
            const isActive = tab.dataset.intent === intent;
            tab.classList.toggle('active', isActive);
            tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });
        document.querySelectorAll('.intent-panel[role="tabpanel"]').forEach(panel => {
            const isActive = panel.id === panelId;
            panel.classList.toggle('active', isActive);
            if (isActive) panel.removeAttribute('hidden');
            else panel.setAttribute('hidden', '');
        });
        try { sessionStorage.setItem('mtg_landing_intent', intent); } catch (e) {}
    };

    // Keyboard arrow-key navigation across the 4 landing intent tabs
    const intentTablist = document.querySelector('.intent-selector-grid[role="tablist"]');
    if (intentTablist) {
        intentTablist.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            const tabs = Array.from(intentTablist.querySelectorAll('.intent-card[role="tab"]'));
            const idx = tabs.indexOf(document.activeElement);
            if (idx === -1) return;
            e.preventDefault();
            const nextIdx = e.key === 'ArrowRight' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
            const nextTab = tabs[nextIdx];
            window.selectLandingIntent(nextTab.dataset.intent);
            nextTab.focus();
        });
    }

    // Restore last selected landing intent on load if valid
    try {
        const savedIntent = sessionStorage.getItem('mtg_landing_intent');
        if (savedIntent && INTENT_PANEL_MAP[savedIntent]) {
            window.selectLandingIntent(savedIntent);
        }
    } catch (e) {}

    window.scrollToSection = (sectionId) => {
        const landing = document.getElementById('view-landing');
        if (landing && !landing.classList.contains('active')) {
            if (typeof switchView === 'function') switchView('view-landing');
            else if (typeof window.switchView === 'function') window.switchView('view-landing');
        }
        const mappedIntent = SECTION_INTENT_MAP[sectionId];
        if (mappedIntent) {
            window.selectLandingIntent(mappedIntent);
        }
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    window.quickRollCommander = async () => {
        playSound('sfx-click');
        const archives = await getArchives();
        if (!archives || archives.length === 0) return showToast("Archives not loaded yet. Try again in a moment.", true);

        const existingOverlay = document.getElementById('quickRollOverlay');
        if (existingOverlay) existingOverlay.remove();

        const overlay = document.createElement('div');
        overlay.id = 'quickRollOverlay';
        overlay.className = 'modal-overlay show';
        overlay.style.display = 'flex';
        overlay.style.zIndex = '9999';
        overlay.innerHTML = `
            <div class="modal-content" id="quickRollModalContent" style="background: #1a1a1a; padding: 20px; border-radius: 8px; border: 1px solid var(--gold); text-align: center; max-width: 400px; width: 90%; transition: transform 0.2s ease-out, opacity 0.2s ease-out;">
                <h3 style="color: var(--gold); margin-top: 0; font-family: Cinzel;">Quick Roll</h3>
                <div id="quickRollCardContainer">
                    <h4 id="quickRollCardName" style="color: white; margin-bottom: 15px; height: 22px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">&nbsp;</h4>
                    <div id="quickRollCardImage" style="height: 50vh; display:flex; align-items:center; justify-content:center;">
                    <img src="" class="commander-img" loading="eager" style="max-height: 50vh; margin-bottom: 10px; transition: filter 0.05s ease, transform 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);">
                    </div>
                </div>
                <div id="quickRollButtons" style="display: none; flex-direction: column; gap: 10px; justify-content: center; margin-top: 15px;"></div>
            </div>
        `;
        document.body.appendChild(overlay);

        const cardNameEl = document.getElementById('quickRollCardName');
        const cardImageContainer = document.getElementById('quickRollCardImage');
        const buttonsEl = document.getElementById('quickRollButtons');
        const modalContentEl = document.getElementById('quickRollModalContent');

        let animationDuration = 2500;
        let startTime = Date.now();
        let interval = 50;
        
        // 1. Pick the final card ahead of time
        const finalCard = archives[Math.floor(Math.random() * archives.length)];
        
        // 2. Preload the final card's images immediately so it's ready when the spin ends
        let preImg1 = finalCard.image_uris?.normal || (finalCard.card_faces && finalCard.card_faces[0].image_uris?.normal) || finalCard.image1;
        let preImg2 = (finalCard.card_faces && finalCard.card_faces[1] && finalCard.card_faces[1].image_uris?.normal) || finalCard.image2 || null;
        if (preImg1) new Image().src = preImg1;
        if (preImg2) new Image().src = preImg2;

        function animateRoll() {
            if (!document.body.contains(overlay) || !overlay.classList.contains('show')) return;

            const elapsedTime = Date.now() - startTime;
            if (elapsedTime < animationDuration) {
                // 3. Use preloaded pool for smooth spinning frames, fallback to full archives
                const pool = (window.preloadedRollCards && window.preloadedRollCards.length > 0) ? window.preloadedRollCards : archives;
                const randomCard = pool[Math.floor(Math.random() * pool.length)];

                cardNameEl.textContent = randomCard.name || '';
                const imgEl = cardImageContainer.querySelector('img');
                const imgUrl = randomCard.image_uris?.normal || (randomCard.card_faces && randomCard.card_faces[0].image_uris?.normal) || randomCard.image1;
                if (imgEl) {
                    const safeSpinImg = safeHttpUrl(imgUrl, 'card_back.webp', { allowRelative: true });
                    imgEl.src = safeSpinImg;
                    imgEl.style.filter = 'blur(4px) brightness(1.2)';
                    setTimeout(() => { if(imgEl) imgEl.style.filter = 'none'; }, Math.max(20, interval - 20));
                }
                
                playSound('sfx-click');

                interval = 50 + (elapsedTime / animationDuration) * 250;
                setTimeout(animateRoll, interval);
            } else {
                showFinalCard(finalCard);
            }
        }

        function showFinalCard(card) {
            playSound('sfx-reveal');
            modalContentEl.style.transform = 'scale(1.05)';
            setTimeout(() => modalContentEl.style.transform = 'scale(1)', 200);

            const rawName = String(card.name || '');
            let img1 = safeHttpUrl(card.image_uris?.normal || (card.card_faces && card.card_faces[0].image_uris?.normal) || card.image1, 'card_back.webp', { allowRelative: true });
            let rawImg2 = (card.card_faces && card.card_faces[1] && card.card_faces[1].image_uris?.normal) || card.image2 || null;
            let img2 = rawImg2 ? safeHttpUrl(rawImg2, '', { allowRelative: true }) : null;
            const edhrecSlug = rawName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
            const edhrecLink = safeHttpUrl(`https://edhrec.com/commanders/${edhrecSlug}`, 'https://edhrec.com');

            cardNameEl.textContent = rawName;

            let imageHtml = img2 
                ? `<div class="scene" style="margin:0 auto;"><div class="card-3d" id="quickroll-card3d"><a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" class="card-face card-face-front quickroll-link" style="display:block;"><img src="${escapeHtml(img1)}" class="commander-img" loading="lazy" style="max-height: 50vh;"></a><a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" class="card-face card-face-back quickroll-link" style="display:block;"><img src="${escapeHtml(img2)}" class="commander-img" loading="lazy" style="max-height: 50vh;"></a></div></div><button type="button" id="quickRollFlipBtn" class="flip-btn" style="margin: 10px auto;">🔄 Flip Card</button>` 
                : `<a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" class="quickroll-link"><img src="${escapeHtml(img1)}" class="commander-img" loading="lazy" style="max-height: 50vh; margin-bottom: 10px;"></a>`;
            
            cardImageContainer.innerHTML = imageHtml;
            cardImageContainer.querySelectorAll('.quickroll-link').forEach((a) => {
                a.addEventListener('click', () => playSound('sfx-click'));
            });
            const flipBtn = document.getElementById('quickRollFlipBtn');
            if (flipBtn) {
                flipBtn.onclick = (event) => window.flipCard3D('quickroll-card3d', event);
            }

            buttonsEl.innerHTML = `
                <div style="display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;">
                    <button id="quickRollBrewBtn" class="select-btn" style="flex: 1; padding: 9px 10px; font-size: 0.84rem; background: linear-gradient(135deg, #f59e0b, #d97706); border-color: #fbbf24; color: #111; font-weight: 800;">🛠️ Brew in Builder</button>
                    <button id="quickRollInspectBtn" class="secondary-btn" style="flex: 1; padding: 9px 10px; font-size: 0.84rem; border-color: var(--gold); color: var(--gold);">🔍 3D & Rulings</button>
                </div>
                <div style="display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;">
                    <button id="quickRollCollectionBtn" class="secondary-btn" style="flex: 1.2; padding: 8px 10px; font-size: 0.82rem; border-color: #38bdf8; color: #38bdf8;">🔄 Check Collection</button>
                    <button id="quickRollAgainBtn" class="select-btn" style="flex: 1; padding: 8px 10px; font-size: 0.84rem;">🎲 Roll Again</button>
                    <button id="closeQuickRollBtn" class="select-btn" style="flex: 0.7; padding: 8px 10px; font-size: 0.84rem; background: transparent; border: 1px solid #ff4444; color: #ff9999;">Close</button>
                </div>
            `;
            buttonsEl.style.display = 'flex';
            buttonsEl.style.flexDirection = 'column';
            buttonsEl.style.gap = '8px';

            const close = () => { playSound('sfx-click'); overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 300); };
            document.getElementById('closeQuickRollBtn').onclick = close;
            document.getElementById('quickRollAgainBtn').onclick = () => { close(); setTimeout(() => window.quickRollCommander(), 300); };
            document.getElementById('quickRollInspectBtn').onclick = () => {
                playSound('sfx-click');
                if (window.openCardInspector) window.openCardInspector(card);
            };
            document.getElementById('quickRollBrewBtn').onclick = () => {
                close();
                if (window.openDeckBuilderView) {
                    window.openDeckBuilderView({ preloadDeckText: `1 ${card.name} *CMDR*`, deckName: `${card.name} Brew` });
                }
            };
            document.getElementById('quickRollCollectionBtn').onclick = () => {
                close();
                if (window.openCollectionTab) {
                    window.openCollectionTab('comparator', { preloadDeck: `1 ${card.name} *CMDR*`, deckName: `${card.name} Shell` });
                }
            };
        }

        animateRoll();
    };

    const quickRollBtn = document.getElementById('quickRollBtn');
    if (quickRollBtn) {
        quickRollBtn.onclick = window.quickRollCommander;
    }

    let localPrecons = null;
    async function loadPreconData() {
        if (localPrecons && localPrecons.length > 0) return localPrecons;
        try {
            const res = await fetch('./commander-precons.json?v=12.7');
            if (res.ok) {
                localPrecons = await res.json();
                return localPrecons;
            }
        } catch (e) {
            console.warn("Could not load commander-precons.json:", e);
        }
        return [];
    }

    window.quickRollPrecon = async () => {
        playSound('sfx-click');
        const precons = await loadPreconData();
        if (!precons || precons.length === 0) {
            const notifyFn = showToast || utils?.showToast || alert;
            return notifyFn("Precons not loaded yet. Try again in a moment.", true);
        }

        const existingOverlay = document.getElementById('quickRollOverlay');
        if (existingOverlay) existingOverlay.remove();

        const overlay = document.createElement('div');
        overlay.id = 'quickRollOverlay';
        overlay.className = 'modal-overlay show';
        overlay.style.display = 'flex';
        overlay.style.zIndex = '9999';
        overlay.innerHTML = `
            <div class="modal-content" id="quickRollModalContent" style="background: #121815; padding: 20px 22px; border-radius: 12px; border: 1px solid #10b981; text-align: center; max-width: 450px; width: 92%; max-height: 92vh; overflow-y: auto; transition: transform 0.2s ease-out, opacity 0.2s ease-out; box-shadow: 0 10px 40px rgba(0,0,0,0.8), 0 0 25px rgba(16, 185, 129, 0.25);">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 8px;">
                    <span style="color: #34d399; font-weight: 700; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 1px;">📦 Commander Precon</span>
                    <span id="quickRollPreconSet" style="font-size: 0.75rem; background: rgba(255,255,255,0.1); padding: 2px 8px; border-radius: 6px; color:#cbd5e1;">&nbsp;</span>
                </div>
                <h3 id="quickRollDeckName" style="color: #fff; margin: 0 0 4px 0; font-family: Cinzel; font-size: 1.25rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Rolling Precon...</h3>
                <div id="quickRollCardContainer">
                    <h4 id="quickRollCardName" style="color: #34d399; margin: 0 0 8px 0; font-size: 0.95rem; height: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">&nbsp;</h4>
                    <div id="quickRollCardImage" style="height: 42vh; display:flex; align-items:center; justify-content:center;">
                        <img src="" class="commander-img" loading="eager" style="max-height: 42vh; border-radius: 12px; margin-bottom: 6px; transition: filter 0.05s ease, transform 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);">
                    </div>
                </div>
                <div id="quickRollPreconBadges" style="margin-top: 6px; display: flex; justify-content: center; gap: 6px;"></div>
                <div id="quickRollPreconStrategy" style="display: none; margin: 10px 0 6px 0; background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.35); border-radius: 10px; padding: 10px 12px; text-align: left; box-shadow: 0 4px 15px rgba(0,0,0,0.4);">
                    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px; gap: 8px;">
                        <span style="font-size: 0.74rem; font-weight: 700; color: #34d399; text-transform: uppercase; letter-spacing: 0.5px; display: flex; align-items: center; gap: 4px;">
                            ⚔️ Strategy & Playstyle
                        </span>
                        <span id="quickRollPreconThemeBadge" style="font-size: 0.72rem; font-weight: 600; background: rgba(52, 211, 153, 0.18); color: #a7f3d0; padding: 2px 8px; border-radius: 12px; border: 1px solid rgba(52, 211, 153, 0.3); white-space: nowrap;"></span>
                    </div>
                    <p id="quickRollPreconStrategyText" style="margin: 0; font-size: 0.83rem; color: #f1f5f9; line-height: 1.4; font-style: italic;"></p>
                </div>
                <div id="quickRollButtons" style="display: none; flex-direction: column; gap: 8px; justify-content: center; margin-top: 12px;"></div>
            </div>
        `;
        document.body.appendChild(overlay);

        const deckNameEl = document.getElementById('quickRollDeckName');
        const cardNameEl = document.getElementById('quickRollCardName');
        const setTagEl = document.getElementById('quickRollPreconSet');
        const cardImageContainer = document.getElementById('quickRollCardImage');
        const badgesEl = document.getElementById('quickRollPreconBadges');
        const buttonsEl = document.getElementById('quickRollButtons');
        const modalContentEl = document.getElementById('quickRollModalContent');

        let animationDuration = 2500;
        let startTime = Date.now();
        let interval = 50;

        // Pick final precon ahead of time
        const finalPrecon = precons[Math.floor(Math.random() * precons.length)];

        // Preload final precon commander image
        if (finalPrecon.image) {
            new Image().src = finalPrecon.image;
        }

        function animateRoll() {
            if (!document.body.contains(overlay) || !overlay.classList.contains('show')) return;

            const elapsedTime = Date.now() - startTime;
            if (elapsedTime < animationDuration) {
                const randomPrecon = precons[Math.floor(Math.random() * precons.length)];

                deckNameEl.textContent = randomPrecon.name || '';
                cardNameEl.textContent = randomPrecon.commander || '';
                setTagEl.textContent = `${(randomPrecon.code || '').toUpperCase()} • ${randomPrecon.releaseDate?.slice(0,4) || ''}`;

                const imgEl = cardImageContainer.querySelector('img');
                if (imgEl && randomPrecon.image) {
                    imgEl.src = safeHttpUrl(randomPrecon.image, 'card_back.webp', { allowRelative: true });
                    imgEl.style.filter = 'blur(4px) brightness(1.2)';
                    setTimeout(() => { if (imgEl) imgEl.style.filter = 'none'; }, Math.max(20, interval - 20));
                }

                playSound('sfx-click');

                interval = 50 + (elapsedTime / animationDuration) * 250;
                setTimeout(animateRoll, interval);
            } else {
                showFinalPrecon(finalPrecon);
            }
        }

        function showFinalPrecon(precon) {
            playSound('sfx-reveal');
            modalContentEl.style.transform = 'scale(1.05)';
            setTimeout(() => modalContentEl.style.transform = 'scale(1)', 200);

            deckNameEl.textContent = precon.name || '';
            cardNameEl.textContent = precon.commander || '';
            setTagEl.textContent = `${(precon.code || '').toUpperCase()} • ${precon.releaseDate || ''}`;

            const edhrecSlug = String(precon.name || '').toLowerCase()
                .replace(/['\u2019]/g, '')
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '');
            const edhrecPreconUrl = safeHttpUrl(`https://edhrec.com/precon/${edhrecSlug}`, 'https://edhrec.com');
            const safePreconImg = safeHttpUrl(precon.image, 'card_back.webp', { allowRelative: true });

            cardImageContainer.innerHTML = `
                <a id="preconImgLink" href="${escapeHtml(edhrecPreconUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; text-decoration: none;" title="Open ${escapeHtml(precon.name)} on EDHREC">
                    <img src="${escapeHtml(safePreconImg)}" class="commander-img" loading="lazy" style="max-height: 42vh; border-radius: 12px; margin-bottom: 6px; box-shadow: 0 10px 25px rgba(0,0,0,0.6); transition: transform 0.2s ease; cursor: pointer;">
                </a>
            `;
            document.getElementById('preconImgLink')?.addEventListener('click', () => playSound('sfx-click'));

            const colorBadgesFn = (typeof getColorBadges !== 'undefined' && getColorBadges) || utils?.getColorBadges || window.getColorBadges;
            if (colorBadgesFn && precon.colors) {
                badgesEl.innerHTML = `<div class="mana-container" style="margin:0;">${colorBadgesFn(precon.colors)}</div>`;
            }

            const strategyEl = document.getElementById('quickRollPreconStrategy');
            const themeBadgeEl = document.getElementById('quickRollPreconThemeBadge');
            const strategyTextEl = document.getElementById('quickRollPreconStrategyText');

            if (strategyEl && (precon.strategy || precon.theme)) {
                if (themeBadgeEl) themeBadgeEl.textContent = precon.theme || 'Precon Archetype';
                if (strategyTextEl) strategyTextEl.textContent = `"${precon.strategy || 'Command this precon with its focused synergies, building a dominating board to secure victory.'}"`;
                strategyEl.style.display = 'block';
            } else if (strategyEl) {
                strategyEl.style.display = 'none';
            }

            buttonsEl.innerHTML = `
                <div style="display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;">
                    <button id="playtestPreconArenaBtn" class="select-btn" style="flex: 1.1; padding: 9px 10px; font-size: 0.82rem; background: linear-gradient(135deg, #ef4444, #b91c1c); border-color: #f87171; font-weight: 800;" title="Playtest this full 100-card Precon in Commander Arena">
                        ⚔️ Playtest in Arena
                    </button>
                    <button id="editPreconBuilderBtn" class="select-btn" style="flex: 1; padding: 9px 10px; font-size: 0.82rem; background: linear-gradient(135deg, #f59e0b, #d97706); border-color: #fbbf24; color: #111; font-weight: 800;" title="Open in Native Deck Builder">
                        🛠️ Edit in Builder
                    </button>
                </div>
                <div style="display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;">
                    <button id="comparePreconCollBtn" class="secondary-btn" style="flex: 1; padding: 8px 10px; font-size: 0.8rem; border-color: #38bdf8; color: #38bdf8;" title="Compare this Precon against your owned collection">
                        🔄 Compare Owned
                    </button>
                    <button id="printPreconProxiesBtn" class="secondary-btn" style="flex: 1; padding: 8px 10px; font-size: 0.8rem; border-color: #a855f7; color: #e9d5ff;" title="Generate 3x3 printable proxy sheets">
                        🖨️ Print Proxies
                    </button>
                </div>
                <div style="display: flex; gap: 8px; justify-content: center;">
                    <a id="edhrecPreconBtn" href="${escapeHtml(edhrecPreconUrl)}" target="_blank" rel="noopener noreferrer" class="select-btn" style="flex: 1.2; padding: 8px 10px; font-size: 0.82rem; text-decoration: none; text-align: center; display: inline-flex; align-items: center; justify-content: center; gap: 5px; background: #059669; border-color: #10b981;" title="View official decklist & upgrades on EDHREC">
                        📈 EDHREC ↗
                    </a>
                    <button id="copyPreconDecklistBtn" class="select-btn" style="flex: 1; padding: 8px 10px; font-size: 0.82rem;" title="Copy exact decklist with card art & basic lands for Moxfield or Tabletop Simulator">
                        📋 Copy (${Number(precon.cardCount) || 100})
                    </button>
                </div>
                <div style="display: flex; gap: 8px; justify-content: center;">
                    <button id="inspectPreconCmdrBtn" class="secondary-btn" style="flex: 1; padding: 8px 12px; font-size: 0.85rem; border-color: var(--gold); color: var(--gold);">
                        🔍 3D Inspect
                    </button>
                    <button id="preconRollAgainBtn" class="select-btn" style="flex: 1; padding: 8px 12px; font-size: 0.85rem;">
                        🎲 Roll Again
                    </button>
                    <button id="closePreconRollBtn" class="secondary-btn" style="flex: 0.7; padding: 8px 12px; font-size: 0.85rem; border-color: #ff4444; color: #ff9999;">
                        Close
                    </button>
                </div>
            `;
            buttonsEl.style.display = 'flex';
            document.getElementById('edhrecPreconBtn')?.addEventListener('click', () => playSound('sfx-click'));

            const open3D = () => {
                playSound('sfx-click');
                if (window.openCardInspector) {
                    window.openCardInspector(precon.scryfallId || precon.commander);
                } else {
                    window.open(`https://scryfall.com/search?q=${encodeURIComponent(precon.commander)}`, '_blank', 'noopener,noreferrer');
                }
            };

            const inspectBtn = document.getElementById('inspectPreconCmdrBtn');
            if (inspectBtn) {
                inspectBtn.onclick = open3D;
            }

            const close = () => { 
                playSound('sfx-click'); 
                overlay.classList.remove('show'); 
                setTimeout(() => overlay.remove(), 300); 
            };

            document.getElementById('closePreconRollBtn').onclick = close;
            document.getElementById('preconRollAgainBtn').onclick = () => { 
                close(); 
                setTimeout(() => window.quickRollPrecon(), 300); 
            };

            const fallbackDeckText = precon.decklist || `1 ${precon.commander} *CMDR*`;
            document.getElementById('playtestPreconArenaBtn').onclick = () => {
                close();
                if (window.openCommanderArena) {
                    window.openCommanderArena(fallbackDeckText, precon.name);
                }
            };
            document.getElementById('editPreconBuilderBtn').onclick = () => {
                close();
                if (window.openDeckBuilderView) {
                    window.openDeckBuilderView({ preloadDeckText: fallbackDeckText, deckName: precon.name });
                }
            };
            document.getElementById('comparePreconCollBtn').onclick = () => {
                close();
                if (window.openCollectionTab) {
                    window.openCollectionTab('comparator', { preloadDeck: fallbackDeckText, deckName: precon.name });
                }
            };
            document.getElementById('printPreconProxiesBtn').onclick = () => {
                close();
                if (window.openProxyPrinterModal) {
                    const parsedCards = fallbackDeckText.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
                        const m = line.match(/^(\d+)[xX]?\s+(.+?)(\s+\([a-zA-Z0-9]+\).*)?(\s+\*[A-Z]+\*)?$/);
                        return m ? { quantity: parseInt(m[1], 10) || 1, name: m[2].trim() } : { quantity: 1, name: line.replace(/\*CMDR\*/gi, '').trim() };
                    });
                    window.openProxyPrinterModal(parsedCards, `Precon Proxies: ${precon.name}`);
                }
            };

            document.getElementById('copyPreconDecklistBtn').onclick = () => {
                if (precon.decklist) {
                    navigator.clipboard.writeText(precon.decklist).then(() => {
                        showToast(`📋 Copied "${precon.name}" decklist with exact card art (Moxfield/TTS format)!`, false, 3000);
                    });
                } else {
                    navigator.clipboard.writeText(edhrecPreconUrl).then(() => {
                        showToast(`📋 Copied EDHREC precon link to clipboard!`, false, 2500);
                    });
                }
            };
        }

        animateRoll();
    };

    const quickRollPreconBtn = document.getElementById('quickRollPreconBtn');
    if (quickRollPreconBtn) {
        quickRollPreconBtn.onclick = window.quickRollPrecon;
    }

    window.goToMainMenu = () => {
        playSound('sfx-click');
        state.currentRoom = null;
        localStorage.removeItem('roomCode');
        if (state.activeRoomListener) { state.activeRoomListener(); state.activeRoomListener = null; }
        if (state.activePlayerListener) { state.activePlayerListener(); state.activePlayerListener = null; }
        switchView('view-landing');
        window.history.pushState({}, '', window.location.pathname);
        window.loadMyPlaygroups();
    };

    const ROOM_CODE_RE = /^[A-Za-z0-9_-]{3,32}$/;

    function renderEmptyPlaygroups(listEl) {
        listEl.innerHTML = `
            <div class="empty-state-box">
                <div class="empty-state-icon" aria-hidden="true">
                    <svg class="ui-icon ui-icon-lg"><use href="#ico-swords"></use></svg>
                </div>
                <h3 class="empty-state-title">No active playgroups</h3>
                <p class="empty-state-desc">Host a new Commander Challenge room or enter a 4-letter code below to join your friends.</p>
                <button type="button" class="select-btn" data-action="host-challenge">Host Challenge</button>
            </div>
        `;
    }

    const playgroupsListEl = document.getElementById('myPlaygroupsList');
    if (playgroupsListEl) {
        delegateEvent(playgroupsListEl, 'click', '[data-action]', (_event, target) => {
            const action = target.dataset.action;
            if (action === 'host-challenge') {
                if (window.startCommanderChallenge) window.startCommanderChallenge();
                else document.getElementById('createBtn')?.click();
            } else if (action === 'retry-playgroups') {
                window.loadMyPlaygroups();
            }
        });
    }

    window.loadMyPlaygroups = async () => {
        const container = document.getElementById('myPlaygroupsContainer');
        const listEl = document.getElementById('myPlaygroupsList');
        if (!container || !listEl) return;

        const currentUid = auth.currentUser ? auth.currentUser.uid : null;
        const sideBadge = document.getElementById('cdSidebarRoomBadge');
        if (!currentUid) {
            renderEmptyPlaygroups(listEl);
            container.style.display = '';
            if (sideBadge) sideBadge.style.display = 'none';
            return;
        }

        listEl.setAttribute('aria-busy', 'true');
        listEl.innerHTML = '<div class="skeleton-stack"><div class="skeleton-card"><div class="skeleton-line w-40"></div><div class="skeleton-line w-65"></div></div></div>';
        container.style.display = '';

        try {
            let roomSummaries = [];
            let usedFallback = false;

            try {
                const getMyRoomsFn = httpsCallable(functions, 'getMyRooms');
                const res = await getMyRoomsFn();
                const rawList = Array.isArray(res?.data?.rooms)
                    ? res.data.rooms
                    : (Array.isArray(res?.data) ? res.data : []);
                roomSummaries = rawList.filter(r => r && ROOM_CODE_RE.test(r.code || r.roomId || ''));
            } catch (callableErr) {
                usedFallback = true;
                console.warn("getMyRooms callable unavailable, falling back to per-room joinedRooms:", callableErr);
            }

            if (usedFallback) {
                const candidateCodes = new Set();
                try {
                    const joinedSnap = await get(ref(db, `users/${currentUid}/joinedRooms`));
                    if (joinedSnap.exists()) {
                        const joinedMap = joinedSnap.val() || {};
                        Object.entries(joinedMap).forEach(([c, v]) => {
                            if (v && ROOM_CODE_RE.test(c)) candidateCodes.add(c);
                        });
                    }
                } catch (_) {}

                const savedRoom = localStorage.getItem('roomCode') || state.currentRoom;
                if (savedRoom && ROOM_CODE_RE.test(savedRoom)) candidateCodes.add(savedRoom);

                const roomSnaps = await Promise.all(Array.from(candidateCodes).slice(0, 25).map(async (code) => {
                    try {
                        const snap = await get(ref(db, `rooms/${code}`));
                        if (!snap.exists()) return null;
                        const data = snap.val();
                        if (!data?.settings || !data?.players) return null;
                        const isMember = data.hostUid === currentUid ||
                            data.memberUids?.[currentUid] === true ||
                            Boolean(data.players[currentUid]) ||
                            Object.values(data.players).some(p => p && p.uid === currentUid);
                        if (!isMember) return null;
                        const myEntry = data.players[currentUid]
                            ? [currentUid, data.players[currentUid]]
                            : Object.entries(data.players).find(([, p]) => p && p.uid === currentUid);
                        const hostPlayer = Object.values(data.players).find(p => p && (p.uid === data.hostUid || p.isHost));
                        const pVals = Object.values(data.players || {});
                        const allLocked = data.settings?.revealed === true || (pVals.length > 0 && pVals.every(p => p && p.selected));
                        const isBlindHidden = Boolean(data.settings?.blindDraft === true && !allLocked);
                        const playersPreview = Object.entries(data.players).map(([pId, p]) => {
                            const isMe = pId === currentUid || p?.uid === currentUid;
                            const hidePick = isBlindHidden && !isMe;
                            return {
                                id: pId,
                                name: p?.name || 'Player',
                                isHost: p?.uid === data.hostUid || pId === data.hostUid || p?.isHost === true,
                                isMe,
                                selected: hidePick ? null : (p?.selected || null),
                                image: hidePick ? null : (p?.image || null),
                                hasPicked: Boolean(p?.selected),
                                blindHidden: hidePick,
                                hasDeck: Boolean(p?.deck),
                                deckPrice: typeof p?.deckPrice === 'number' ? p.deckPrice : (typeof p?.lockedDeckPrice === 'number' ? p.lockedDeckPrice : null),
                                deckSize: typeof p?.deckSize === 'number' ? p.deckSize : null,
                                isLegal: typeof p?.isLegal === 'boolean' ? p.isLegal : null
                            };
                        });
                        return {
                            code,
                            createdAt: getRoomCreationTime(data) || 0,
                            status: data.settings?.status || 'waiting',
                            currency: data.settings?.currency || 'eur',
                            deckBudget: data.settings?.deckBudget ?? data.settings?.budget ?? null,
                            blindDraft: Boolean(data.settings?.blindDraft),
                            revealed: Boolean(data.settings?.revealed),
                            playerCount: Object.keys(data.players).length,
                            hostName: hostPlayer?.name || 'Unknown',
                            isHost: data.hostUid === currentUid,
                            myPlayerId: myEntry ? myEntry[0] : currentUid,
                            players: playersPreview
                        };
                    } catch (_) {
                        return null;
                    }
                }));

                roomSummaries = roomSnaps.filter(Boolean);
            }

            const podTitleEl = document.getElementById('cdPodTitle');
            const podCodePillEl = document.getElementById('cdPodCodePill');
            const podStepsEl = document.getElementById('cdPodSteps');
            const podActionBtn = document.getElementById('cdPodActionBtn');

            const resetPodHeader = () => {
                if (podTitleEl) podTitleEl.textContent = 'Your Playgroup Pods';
                if (podCodePillEl) {
                    podCodePillEl.textContent = '';
                    podCodePillEl.style.display = 'none';
                }
                if (podStepsEl) {
                    podStepsEl.querySelectorAll('span').forEach(s => s.classList.toggle('on', s.dataset.step === 'lock'));
                }
                if (podActionBtn) {
                    podActionBtn.textContent = 'New room';
                    podActionBtn.className = 'secondary-btn cd-btn-xs';
                    podActionBtn.onclick = () => document.getElementById('createBtn')?.click();
                }
            };

            listEl.removeAttribute('aria-busy');
            if (roomSummaries.length === 0) {
                resetPodHeader();
                renderEmptyPlaygroups(listEl);
                container.style.display = '';
                if (sideBadge) sideBadge.style.display = 'none';
                return;
            }

            // Deduplicate and sort newest first
            const uniqueRooms = [];
            const seenCodes = new Set();
            roomSummaries.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            roomSummaries.forEach(r => {
                const c = r.code || r.roomId;
                if (c && !seenCodes.has(c)) {
                    seenCodes.add(c);
                    uniqueRooms.push({ ...r, code: c });
                }
            });

            if (sideBadge) {
                sideBadge.textContent = String(uniqueRooms.length);
                sideBadge.style.display = 'inline-block';
            }

            const statRoomsEl = document.getElementById('stat-rooms');
            if (statRoomsEl && (statRoomsEl.textContent === '0' || statRoomsEl.textContent === '--')) {
                statRoomsEl.textContent = String(uniqueRooms.length);
            }

            const openPodRoom = (room) => {
                playSound('sfx-click');
                state.currentRoom = room.code;
                localStorage.setItem('roomCode', room.code);
                state.isHost = room.isHost === true;
                const resolvedPlayerId = room.myPlayerId || currentUid;
                if (resolvedPlayerId) {
                    state.currentPlayerId = resolvedPlayerId;
                    localStorage.setItem('playerId', resolvedPlayerId);
                }
                room.status === 'rolling' ? initDashboard() : initLobby();
            };

            const preferredCode = localStorage.getItem('roomCode');
            let activeIndex = Math.max(0, uniqueRooms.findIndex(r => r.code === preferredCode));

            const renderActivePod = () => {
                const room = uniqueRooms[activeIndex] || uniqueRooms[0];
                const players = Array.isArray(room.players) ? room.players : [];
                const currSym = room.currency === 'usd' ? '$' : '€';

                // Determine real pod phase for step pills
                const allPicked = players.length > 0 && players.every(p => p.hasPicked);
                const allDecks = players.length > 0 && players.every(p => p.hasDeck);
                const activeStep = room.status !== 'rolling'
                    ? 'rules'
                    : (allDecks ? 'simulate' : (allPicked ? 'lock' : 'roll'));

                if (podTitleEl) {
                    const hostLabel = room.hostName && room.hostName !== 'Unknown' ? `${room.hostName}'s Pod` : 'Active Playgroup Pod';
                    podTitleEl.textContent = hostLabel;
                }
                if (podCodePillEl) {
                    podCodePillEl.textContent = room.code.split('').join(' ');
                    podCodePillEl.style.display = 'inline-flex';
                }
                if (podStepsEl) {
                    podStepsEl.querySelectorAll('span').forEach(s => {
                        s.classList.toggle('on', s.dataset.step === activeStep);
                    });
                }
                if (podActionBtn) {
                    podActionBtn.textContent = 'Open room';
                    podActionBtn.className = 'select-btn cd-btn-xs';
                    podActionBtn.onclick = () => openPodRoom(room);
                }

                listEl.innerHTML = '';

                if (players.length > 0) {
                    const grid = document.createElement('div');
                    grid.className = 'cd-pod-cmdr-grid';

                    players.forEach(p => {
                        const card = document.createElement('div');
                        card.className = 'cd-pod-cmdr-card';
                        card.title = `Open room ${room.code}`;
                        card.onclick = () => openPodRoom(room);

                        const safeImg = safeHttpUrl(p.image, '');
                        const isBlind = Boolean(p.blindHidden && p.hasPicked);
                        const cmdrLabel = isBlind
                            ? 'Secret Commander'
                            : (p.selected || (room.status === 'rolling' ? 'Rolling commander…' : 'In lobby'));
                        const playerLabel = p.isMe ? `${p.name} (you)` : p.name;

                        let barPct = 22;
                        let barClass = '';
                        let statusClass = '';
                        let statusText = room.status === 'rolling' ? 'Choosing…' : 'Waiting in lobby';

                        if (p.hasDeck) {
                            barPct = 100;
                            barClass = 'is-ready';
                            statusClass = 'is-ready';
                            const priceStr = typeof p.deckPrice === 'number' ? `${currSym}${p.deckPrice.toFixed(2)}` : 'Deck';
                            statusText = `${priceStr} · Ready`;
                        } else if (p.hasPicked) {
                            barPct = 62;
                            statusClass = 'is-building';
                            statusText = isBlind ? 'Locked · Secret' : (typeof p.deckSize === 'number' ? `${p.deckSize}/100 · Building` : 'Commander locked');
                        }

                        const badgeHtml = p.isHost
                            ? '<span class="cd-pod-cmdr-badge is-host">Host</span>'
                            : (p.hasDeck ? '<span class="cd-pod-cmdr-badge">Ready</span>' : '');

                        const artHtml = safeImg
                            ? `<div class="cd-pod-cmdr-art"><img src="${escapeHtml(safeImg)}" alt="${escapeHtml(cmdrLabel)}" loading="lazy">${badgeHtml}</div>`
                            : `<div class="cd-pod-cmdr-art is-placeholder"><svg class="ui-icon" aria-hidden="true"><use href="#${isBlind ? 'ico-lock' : 'ico-crown'}"></use></svg>${badgeHtml}</div>`;

                        card.innerHTML = `
                            ${artHtml}
                            <div class="cd-pod-cmdr-meta">
                                <span class="cd-pod-cmdr-name">${escapeHtml(cmdrLabel)}</span>
                                <span class="cd-pod-cmdr-player">${escapeHtml(playerLabel)}</span>
                            </div>
                            <div class="cd-pod-cmdr-bar ${barClass}"><i style="width:${barPct}%;"></i></div>
                            <span class="cd-pod-cmdr-status ${statusClass}">${escapeHtml(statusText)}</span>
                        `;
                        grid.appendChild(card);
                    });

                    listEl.appendChild(grid);
                } else {
                    const fallbackCard = document.createElement('div');
                    fallbackCard.className = 'playgroup-rejoin-card';
                    fallbackCard.onclick = () => openPodRoom(room);
                    fallbackCard.innerHTML = `
                        <div class="playgroup-card-left">
                            <span class="playgroup-card-code">${escapeHtml(room.code)}</span>
                            <span class="playgroup-card-players"><svg class="ui-icon" aria-hidden="true"><use href="#ico-users"></use></svg> ${Number(room.playerCount) || 0}/6 Players</span>
                        </div>
                        <div class="playgroup-card-right">
                            <div class="playgroup-card-host">Host: <span>${escapeHtml(room.hostName || 'Host')}</span></div>
                            <div class="playgroup-card-status">${room.status === 'rolling' ? 'Drafting' : 'Waiting'}</div>
                        </div>
                    `;
                    listEl.appendChild(fallbackCard);
                }

                // Multi-pod switcher pills if user is in more than one room
                if (uniqueRooms.length > 1) {
                    const switcher = document.createElement('div');
                    switcher.className = 'cd-pod-switcher';
                    uniqueRooms.forEach((r, idx) => {
                        const pill = document.createElement('button');
                        pill.type = 'button';
                        pill.className = `cd-pod-switch-pill${idx === activeIndex ? ' active' : ''}`;
                        pill.innerHTML = `<strong>${escapeHtml(r.code)}</strong> <span>${Number(r.playerCount) || 0}/6 · ${escapeHtml(r.hostName || 'Host')}</span>`;
                        pill.onclick = () => {
                            playSound('sfx-click');
                            activeIndex = idx;
                            renderActivePod();
                        };
                        switcher.appendChild(pill);
                    });
                    listEl.appendChild(switcher);
                }
            };

            renderActivePod();
        } catch (err) {
            console.error(err);
            listEl.removeAttribute('aria-busy');
            listEl.innerHTML = `
                <div class="error-state-box">
                    <div class="error-state-icon" aria-hidden="true">
                        <svg class="ui-icon ui-icon-lg"><use href="#ico-alert"></use></svg>
                    </div>
                    <h3 class="error-state-title">Couldn't load playgroups</h3>
                    <p class="error-state-desc">We couldn't reach the room server. Check your connection and try again.</p>
                    <button type="button" class="secondary-btn" data-action="retry-playgroups">Retry</button>
                </div>
            `;
        }
    };
}