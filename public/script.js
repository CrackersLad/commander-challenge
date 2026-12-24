import { db, auth, functions } from './firebase-setup.js?v=12.18';
import { fetchDeckPriceLocal } from './deck-parser.js?v=12.18';
import { getArchives } from './data-service.js?v=12.18';
import { initDeckActionsModule } from './deck-actions.js?v=12.18';
import { initRoomActionsModule } from './room-actions.js?v=12.18';
import { initPlayerViewModule } from './player-view.js?v=12.18';
import { initAdminModule } from './admin.js?v=12.18';
import { initCalendarModule } from './calendar.js?v=12.18';
import { initAuthModule } from './auth.js?v=12.18';
import { initHubModule } from './hub.js?v=12.18';
import { initProfileModule } from './profile.js?v=12.18';
import { initCardInspector, openCardInspector } from './card-inspector.js?v=12.18';
import { initWarRoom, openWarRoom } from './war-room.js?v=12.18';
import { initBoosterSimulatorModule, crackBoosterProduct, updateMarketAndCostDisplay, setSortMode, setFilterMode } from './booster-simulator.js?v=12.18';
import { initBoosterDraftModule } from './booster-draft.js?v=12.18';
import { buildGoogleCalendarUrl, downloadIcsFile, testDiscordWebhook } from './calendar-webhook-utils.js?v=12.18';
import { ref, set, get, onValue, update, remove, increment, runTransaction, onDisconnect } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-database.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-functions.js";
import { signInAnonymously } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import { escapeHtml, safeHttpUrl, getAuthHeaders, delegateEvent, getFunctionUrl } from './security-utils.js?v=12.18';

window.openCardInspector = openCardInspector;

window.db = db;
window.auth = auth;
window.functions = functions;
window.firebaseRef = ref;
window.firebaseGet = get;
window.firebaseSet = set;
window.firebaseUpdate = update;
window.firebaseOnValue = onValue;

// Optimize for mobile/WebView: Ensure viewport is set correctly

let currentRoom = localStorage.getItem('roomCode') || null;
let currentPlayerId = localStorage.getItem('playerId') || 'temp_' + Date.now().toString();
let currentPlayerName = localStorage.getItem('playerName') || "";
let currentPlayerAvatar = localStorage.getItem('playerAvatar') || null;
let isHost = false;

// --- GLOBAL EVENT LISTENERS ---

document.addEventListener('click', function(event) {
    // Dropdown toggle logic
    const moreActionsBtn = document.getElementById('moreActionsBtn');
    if (moreActionsBtn && moreActionsBtn.contains(event.target)) {
        document.getElementById('moreActionsDropdown').parentElement.classList.toggle('show');
        return;
    }

    // Close dropdown if clicking outside
    const dropdowns = document.getElementsByClassName("dropdown");
    for (let i = 0; i < dropdowns.length; i++) {
        const openDropdown = dropdowns[i];
        if (openDropdown.classList.contains('show') && !openDropdown.contains(event.target)) {
            openDropdown.classList.remove('show');
        }
    }

    // Modal background click
    if (event.target.classList.contains('modal-overlay')) {
        playSound('sfx-click');
        event.target.classList.remove('show');
        setTimeout(() => {
            event.target.style.display = 'none';
            if (event.target.id === 'quickRollOverlay') event.target.remove();
        }, 300);
    }
});

const initialNameInput = document.getElementById('playerNameInput');
if (initialNameInput && currentPlayerName) initialNameInput.value = currentPlayerName;

const initialGlobalName = document.getElementById('globalAccountName');
if (initialGlobalName && currentPlayerName) {
    initialGlobalName.innerText = currentPlayerName;
}
const initialGlobalAvatar = document.getElementById('globalAvatar');
const safeInitialAvatar = safeHttpUrl(currentPlayerAvatar, '');
if (initialGlobalAvatar && safeInitialAvatar) {
    initialGlobalAvatar.src = safeInitialAvatar;
    initialGlobalAvatar.style.display = 'block';
}

let activeRoomListener = null;
let activePlayerListener = null;
let activeUserProfileListener = null;
let isSearchingManually = false;

let scryfallSets = [];
let setNameToCodeMap = new Map();
let setsPromise = null;

function fetchAndPopulateSets() {
    if (!setsPromise) {
        setsPromise = new Promise(async (resolve) => {
            const setDatalist = document.getElementById('setList');
            try {
                const response = await fetch('https://api.scryfall.com/sets', {
                    headers: { 
                        'User-Agent': 'CommanderChallenge/1.0',
                        'Accept': 'application/json' 
                    }
                });
                if (!response.ok) throw new Error('Scryfall API for sets failed');
                const data = await response.json();
                const today = new Date();
                
                scryfallSets = (data.data || [])
                    .filter(set => ['core', 'expansion', 'masters', 'draft_innovation', 'funny', 'commander'].includes(set.set_type) && set.card_count > 30)
                    .sort((a, b) => new Date(b.released_at) - new Date(a.released_at));

                // Booster-eligible sets exclude preconstructed commander deck sets & digital-only releases
                const boosterSets = scryfallSets.filter(s => s.set_type !== 'commander' && !s.digital);
                const releasedSets = boosterSets.filter(s => new Date(s.released_at) <= today && s.card_count > 100);
                const newestSet = releasedSets[0] || boosterSets.filter(s => new Date(s.released_at) <= today && s.card_count > 40)[0] || boosterSets[0] || scryfallSets[0];
                window.latestReleasedSet = newestSet;
                window.latestQuickSets = releasedSets.slice(0, 7);

                let datalistHTML = '';
                let boosterDatalistHTML = '';
                setNameToCodeMap.clear();
                scryfallSets.forEach(set => {
                    datalistHTML += `<option value="${sanitizeHTML(set.name)}">${sanitizeHTML(set.code.toUpperCase())}</option>`;
                    if (set.set_type !== 'commander') {
                        boosterDatalistHTML += `<option value="${sanitizeHTML(set.name)} (${sanitizeHTML(set.code.toUpperCase())})"></option>`;
                    }
                    setNameToCodeMap.set(set.name.toLowerCase(), set.code.toLowerCase());
                    setNameToCodeMap.set(set.code.toLowerCase(), set.code.toLowerCase());
                });
                window.scryfallSets = scryfallSets;
                window.boosterSets = boosterSets;
                if (setDatalist) setDatalist.innerHTML = datalistHTML;
                const boosterDatalist = document.getElementById('boosterSetDatalist');
                if (boosterDatalist) boosterDatalist.innerHTML = boosterDatalistHTML;

                // Dynamically update Booster Simulator quick set chips with the newest releases
                const quickSetsContainer = document.getElementById('boosterQuickSets');
                const boosterSetInput = document.getElementById('boosterSetInput');
                if (quickSetsContainer && releasedSets.length > 0) {
                    const topSets = releasedSets.slice(0, 7);
                    quickSetsContainer.innerHTML = topSets.map((s, idx) => `
                        <button type="button" class="quick-set-chip ${idx === 0 ? 'active' : ''}" data-set="${escapeHtml(s.code)}">
                            ${escapeHtml(s.name.split(':')[0])} (${escapeHtml(String(s.code || '').toUpperCase())})
                        </button>
                    `).join('');

                    quickSetsContainer.querySelectorAll('.quick-set-chip').forEach(chip => {
                        chip.addEventListener('click', () => {
                            quickSetsContainer.querySelectorAll('.quick-set-chip').forEach(c => c.classList.remove('active'));
                            chip.classList.add('active');
                            const setCode = chip.dataset.set;
                            const setObj = (window.scryfallSets || []).find(s => s.code.toLowerCase() === setCode);
                            if (boosterSetInput) {
                                boosterSetInput.value = setObj ? `${setObj.name} (${setObj.code.toUpperCase()})` : setCode.toUpperCase();
                            }
                            if (typeof updateMarketAndCostDisplay === 'function') {
                                updateMarketAndCostDisplay();
                            }
                        });
                    });
                }

                // Auto-set the Booster Simulator input to the newest set if not yet customized
                if (boosterSetInput && newestSet && (!boosterSetInput.value || boosterSetInput.value.includes('Duskmourn'))) {
                    boosterSetInput.value = `${newestSet.name} (${newestSet.code.toUpperCase()})`;
                    const simView = document.getElementById('view-booster-simulator');
                    if (simView && simView.classList.contains('active') && typeof updateMarketAndCostDisplay === 'function') {
                        updateMarketAndCostDisplay();
                    }
                }

                // Notify other modules (like booster-draft) that dynamic sets are ready
                window.dispatchEvent(new CustomEvent('scryfallSetsLoaded', {
                    detail: { scryfallSets, boosterSets, releasedSets, newestSet }
                }));

                resolve();
            } catch (error) { console.error("Failed to fetch Scryfall sets:", error); resolve(); }
        });
    }
    return setsPromise;
}
fetchAndPopulateSets();

function resolveClientSet(rawInput) {
    if (!rawInput) {
        if (window.latestReleasedSet) {
            return { code: window.latestReleasedSet.code, name: window.latestReleasedSet.name };
        }
        return { code: 'dsk', name: 'Duskmourn: House of Horror' };
    }
    const raw = String(rawInput).trim();
    const rawLower = raw.toLowerCase();

    if (setNameToCodeMap.has(rawLower)) {
        const code = setNameToCodeMap.get(rawLower);
        const setObj = scryfallSets.find(s => s.code.toLowerCase() === code);
        return { code: code, name: setObj ? setObj.name : raw };
    }

    const found = scryfallSets.find(s => s.name.toLowerCase() === rawLower || s.code.toLowerCase() === rawLower);
    if (found) return { code: found.code, name: found.name };

    const partial = scryfallSets.find(s => s.name.toLowerCase().includes(rawLower) || rawLower.includes(s.name.toLowerCase()));
    if (partial) return { code: partial.code, name: partial.name };

    if (/^[a-z0-9]{3,5}$/i.test(raw)) {
        return { code: rawLower, name: raw.toUpperCase() };
    }

    if (window.latestReleasedSet) {
        return { code: window.latestReleasedSet.code, name: window.latestReleasedSet.name };
    }
    return { code: 'dsk', name: 'Duskmourn: House of Horror' };
}

function sanitizeHTML(str) {
    return escapeHtml(str);
}
window.sanitizeHTML = escapeHtml;
window.escapeHtml = escapeHtml;

function getColorBadges(colors) {
    if (!colors || colors.length === 0) return `<span class="mana-badge mana-C">C</span>`;
    return colors.map(c => {
        const safeC = sanitizeHTML(c);
        return `<span class="mana-badge mana-${safeC}">${safeC}</span>`;
    }).join('');
}

function getRoomCreationTime(data) {
    if(!data) return null;
    if(data.settings && data.settings.createdAt) return data.settings.createdAt;
    if(data.players) {
        const hostEntry = Object.entries(data.players).find(([k, v]) => v.isHost);
            if(hostEntry) {
                return hostEntry[1].joinedAt || null;
            }
    }
    return null;
}

onValue(ref(db, 'stats'), (snap) => {
    const data = snap.val() || { totalPlayers: 0, activeRooms: 0, commandersRolled: 0 };
    const pEl = document.getElementById('stat-players');
    const rEl = document.getElementById('stat-rooms');
    const cEl = document.getElementById('stat-rolled');
    
    if (pEl) pEl.innerText = Math.max(0, Number(data.totalPlayers) || 0);
    if (rEl) rEl.innerText = Math.max(0, Number(data.activeRooms) || 0);
    if (cEl) cEl.innerText = Math.max(0, Number(data.commandersRolled) || 0);
});

window.establishPresence = () => {
    if (currentRoom && currentPlayerId) {
        // Prevent recreating deleted rooms by ensuring the room exists first
        get(ref(db, `rooms/${currentRoom}/settings`)).then(snap => {
            if (snap.exists() && currentRoom) {
                const myStatusRef = ref(db, `rooms/${currentRoom}/players/${currentPlayerId}/online`);
                onDisconnect(myStatusRef).set(false).then(() => { set(myStatusRef, true); });
            }
        });
    }
};

onValue(ref(db, '.info/connected'), (snap) => {
    if (snap.val() === true) window.establishPresence();
});

const sfxToggle = document.getElementById('sfxToggle');

let isSfxMuted = localStorage.getItem('draft_sfx') === 'true';

function applyAudioUI() {
    if (!sfxToggle) return;
    if (isSfxMuted) {
        sfxToggle.innerText = "🔇 SFX"; sfxToggle.style.color = "#ff9999"; sfxToggle.style.borderColor = "#ff4444";
    } else {
        sfxToggle.innerText = "🔊 SFX"; sfxToggle.style.color = "var(--gold)"; sfxToggle.style.borderColor = "var(--gold)";
    }
}
applyAudioUI();

if (sfxToggle) {
    sfxToggle.onclick = () => {
        isSfxMuted = !isSfxMuted;
        localStorage.setItem('draft_sfx', isSfxMuted ? 'true' : 'false');
        applyAudioUI();
        if (!isSfxMuted) playSound('sfx-click');
    };
}

const draftFormatEl = document.getElementById('settingDraftFormat');
const selectionModeContainer = document.getElementById('selectionModeContainer');
const selectionModeEl = document.getElementById('settingSelectionMode');
const randomSettingsEl = document.getElementById('randomSettingsContainer');
const rerollsContainer = document.getElementById('rerollsContainer');
const numOptionsLabel = document.getElementById('numOptionsLabel');

function updateSettingsVisibility() {
    const draftFormatEl = document.getElementById('settingDraftFormat');
    const draftFormat = draftFormatEl?.value || 'independent';
    const isInteractive = draftFormat !== 'independent';

    const selectionModeContainer = document.getElementById('selectionModeContainer');
    const rerollsContainer = document.getElementById('rerollsContainer');
    const randomSettingsEl = document.getElementById('randomSettingsContainer');
    const snakePoolContainer = document.getElementById('snakePoolContainer');
    const numOptsContainer = document.getElementById('settingNumOptions') ? document.getElementById('settingNumOptions').parentElement : null;
    const numOptsEl = document.getElementById('settingNumOptions');
    const numOptionsLabel = document.getElementById('numOptionsLabel');
    const selectionModeEl = document.getElementById('settingSelectionMode');
    const blindDraftToggle = document.getElementById('settingBlindDraft')?.closest('.toggle-label');

    if (selectionModeContainer) selectionModeContainer.style.display = isInteractive ? 'none' : 'block';
    if (rerollsContainer) rerollsContainer.style.display = isInteractive ? 'none' : 'flex';
    if (randomSettingsEl) randomSettingsEl.style.display = 'block';
    if (snakePoolContainer) snakePoolContainer.style.display = (draftFormat === 'snake_draft') ? 'flex' : 'none';
    if (numOptsContainer) numOptsContainer.style.display = 'flex';
    if (numOptionsLabel) numOptionsLabel.innerText = (draftFormat === 'snake_draft') ? "Picks per Player (1-5):" : (isInteractive ? "Pack Size (1-5):" : "# Cards to Select From (1-5):");
    if (selectionModeEl) selectionModeEl.disabled = false;
    if (numOptsEl) numOptsEl.disabled = false;
    if (blindDraftToggle) blindDraftToggle.style.display = 'flex';

    if (draftFormat === 'burn_draft' && numOptsEl) {
        numOptsEl.options[0].disabled = true;
        if (numOptsEl.value === '1') { numOptsEl.value = '2'; }
    } else if (numOptsEl && numOptsEl.options[0]) {
        numOptsEl.options[0].disabled = false;
    }
}

const draftFormatSelect = document.getElementById('settingDraftFormat');
if (draftFormatSelect) draftFormatSelect.addEventListener('change', updateSettingsVisibility);
const selModeSelect = document.getElementById('settingSelectionMode');
if (selModeSelect) selModeSelect.addEventListener('change', updateSettingsVisibility);
updateSettingsVisibility();

window.setupAdvancedSettings = () => {
    const hostUI = document.getElementById('hostSettingsUI');
    if (!hostUI || document.getElementById('advancedToggleBtn')) return;

    hostUI.classList.add('hide-advanced');

    const toggleBtn = document.createElement('button');
    toggleBtn.id = 'advancedToggleBtn';
    toggleBtn.className = 'secondary-btn';
    toggleBtn.style.cssText = 'margin: 15px 0; width: 100%; padding: 10px; font-size: 0.95rem; border-color: #666; color: #ccc; background: rgba(0,0,0,0.4);';
    toggleBtn.innerHTML = '⚙️ Show Advanced Options ▼';

    toggleBtn.onclick = (e) => {
        e.preventDefault();
        const isHidden = hostUI.classList.contains('hide-advanced');
        if (isHidden) {
            hostUI.classList.remove('hide-advanced');
            toggleBtn.innerHTML = '⚙️ Hide Advanced Options ▲';
        } else {
            hostUI.classList.add('hide-advanced');
            toggleBtn.innerHTML = '⚙️ Show Advanced Options ▼';
        }
        if (window.playSound) window.playSound('sfx-click');
    };

    const advancedInputIds = [ 'settingSelectionMode', 'settingMaxBracket', 'toggleRank', 'settingNoPartner', 'settingBlindDraft', 'settingMaxRerolls', 'settingSnakePoolSize' ];
    advancedInputIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            let wrapper = null;
            // Find the most appropriate container to hide for each setting
            switch(id) {
                case 'settingSelectionMode':
                    wrapper = document.getElementById('selectionModeContainer');
                    break;
                case 'settingMaxRerolls':
                    wrapper = document.getElementById('rerollsContainer');
                    break;
                case 'settingSnakePoolSize':
                    wrapper = document.getElementById('snakePoolContainer');
                    break;
                case 'toggleRank':
                case 'settingNoPartner':
                case 'settingBlindDraft':
                    wrapper = el.closest('.toggle-label');
                    break;
                case 'settingMaxBracket':
                    wrapper = el.closest('.settings-input-group');
                    break;
            }

            if (wrapper && wrapper !== hostUI) wrapper.classList.add('advanced-section');
        }
    });

    const startBtn = document.getElementById('startDraftBtn');
    if (startBtn && hostUI.contains(startBtn)) startBtn.parentNode.insertBefore(toggleBtn, startBtn);
    else hostUI.appendChild(toggleBtn);
};

export function playSound(soundId) {
    // Web Vibration Haptics for mobile browsers
    if (typeof navigator !== 'undefined' && navigator.vibrate && navigator.userActivation?.hasBeenActive) {
        if (soundId === 'sfx-choose' || soundId === 'sfx-reveal') {
            try { navigator.vibrate(50); } catch(e) {}
        } else {
            try { navigator.vibrate(20); } catch(e) {}
        }
    }

    if (isSfxMuted) return; 
    const sound = document.getElementById(soundId);
    if (sound) { 
        sound.currentTime = 0; 
        const sfxVol = parseFloat(localStorage.getItem('draft_sfx_volume') || '0.7');
        const baseVol = soundId === 'sfx-choose' ? 0.35 : 0.2; 
        sound.volume = Math.max(0, Math.min(1, baseVol * (sfxVol / 0.7)));
        sound.play().catch(()=>{}); 
    }
}

sfxToggle.onclick = () => {
    isSfxMuted = !isSfxMuted; localStorage.setItem('draft_sfx', isSfxMuted); applyAudioUI(); playSound('sfx-click'); 
};

window.toggleAudioVolumeDropdown = (event) => {
    if (event) event.stopPropagation();
    const panel = document.getElementById('audioVolumePanel');
    if (panel) {
        panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    }
};

// Initialize audio volume sliders
const sfxVolSlider = document.getElementById('sfxVolSlider');
if (sfxVolSlider) {
    sfxVolSlider.value = localStorage.getItem('draft_sfx_volume') || '0.7';
    sfxVolSlider.oninput = (e) => {
        localStorage.setItem('draft_sfx_volume', e.target.value);
    };
}
const musicVolSlider = document.getElementById('musicVolSlider');
if (musicVolSlider) {
    musicVolSlider.value = localStorage.getItem('draft_music_volume') || '0.5';
    musicVolSlider.oninput = (e) => {
        localStorage.setItem('draft_music_volume', e.target.value);
        const bgMusic = document.getElementById('bgMusic');
        if (bgMusic) bgMusic.volume = parseFloat(e.target.value);
    };
}

// Mana Theme Management (Section 4.3)
window.setManaTheme = (themeName) => {
    if (!themeName || themeName === 'default') {
        document.documentElement.removeAttribute('data-mana-theme');
        localStorage.removeItem('draft_mana_theme');
        showToast("Theme: Default (Void)", false, 2000, true);
    } else {
        document.documentElement.setAttribute('data-mana-theme', themeName);
        localStorage.setItem('draft_mana_theme', themeName);
        const cap = themeName.charAt(0).toUpperCase() + themeName.slice(1);
        showToast(`Theme: ${cap}`, false, 2000, true);
    }
};

const savedManaTheme = localStorage.getItem('draft_mana_theme');
if (savedManaTheme) {
    document.documentElement.setAttribute('data-mana-theme', savedManaTheme);
}

// Global App Theme Management (Dark / Light Mode Fallback)
if (typeof window.applyAppTheme !== 'function') {
    window.applyAppTheme = function (theme) {
        const finalTheme = (theme === 'light') ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', finalTheme);
        if (document.body) document.body.setAttribute('data-theme', finalTheme);
        try { localStorage.setItem('theme', finalTheme); } catch(e) {}
        const navToggle = document.getElementById('navThemeToggleBtn');
        const navIcon = document.getElementById('navThemeToggleIcon');
        const navText = document.getElementById('navThemeToggleText');
        if (navToggle) navToggle.setAttribute('title', finalTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode');
        if (navIcon) navIcon.innerHTML = '<svg class="ui-icon" aria-hidden="true"><use href="#ico-sun"></use></svg>';
        if (navText) navText.textContent = finalTheme === 'dark' ? 'Light Mode' : 'Dark Mode';
    };
    window.toggleAppTheme = function () {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = current === 'dark' ? 'light' : 'dark';
        window.applyAppTheme(next);
    };
}

let toastTimeout;
function showToast(msg, isError = false, duration = 3000, isSuccess = false) {
    const toast = document.getElementById('toast-container');
    toast.innerText = msg;
    toast.className = 'toast show ' + (isError ? 'error' : (isSuccess ? 'success' : ''));
    clearTimeout(toastTimeout);
    if (duration > 0) {
        toastTimeout = setTimeout(() => toast.classList.remove('show'), duration);
    }
}

function switchView(viewId, pushState = true) {
    document.querySelectorAll('.view-section').forEach(el => el.classList.remove('active'));
    const viewEl = document.getElementById(viewId);
    if (viewEl) viewEl.classList.add('active');
    window.scrollTo(0, 0);
    document.body.scrollTop = 0;

    // Update navbar room context
    const navRoomBadge = document.getElementById('navRoomBadge');
    const navRoomCode = document.getElementById('navRoomCode');
    if (navRoomBadge && navRoomCode) {
        if (currentRoom && (viewId === 'view-lobby' || viewId === 'view-dashboard' || viewId === 'view-player')) {
            navRoomCode.innerText = currentRoom;
            navRoomBadge.style.display = 'flex';
        } else {
            navRoomBadge.style.display = 'none';
        }
    }

    if (pushState) {
        window.history.pushState({ viewId }, '', `#${viewId}`);
    }
    if (typeof window.syncCommandDeckNav === 'function') {
        window.syncCommandDeckNav(viewId);
    }
}
window.switchView = switchView;

// Command Deck Shell Controller (Sidebar active state, workspace title, vault KPI & shortcuts)
(function initCommandDeckShell() {
    const VIEW_TITLES = {
        'view-play-hub': 'Start a Lobby',
        'view-deck-hub': 'Decks & Collection',
        'view-lobby': 'Playgroup Lobby',
        'view-dashboard': 'Pod Draft Dashboard',
        'view-player': 'Commander Roll',
        'view-booster-draft': 'Booster Draft Pod',
        'view-booster-simulator': 'Pack & Box Cracker',
        'view-collection-hub': 'Collection & Decks Vault',
        'view-deck-builder': 'Deck Builder',
        'view-hall-of-fame': 'Hall of Fame',
        'view-profile': 'Challenger Profile',
        'view-admin': 'Admin Console'
    };

    function getDisplayPlayerName() {
        const g = document.getElementById('globalAccountName')?.textContent?.trim();
        const inp = document.getElementById('playerNameInput')?.value?.trim();
        if (g && g !== 'Guest') return g;
        if (inp) return inp;
        return g || 'Challenger';
    }

    function getGreetingPrefix() {
        const hr = new Date().getHours();
        if (hr < 12) return 'Good morning';
        if (hr < 18) return 'Good afternoon';
        return 'Good evening';
    }

    function refreshVaultKpi() {
        const countEl = document.getElementById('cdVaultCardCount');
        const subEl = document.getElementById('cdVaultCardSub');
        if (!countEl) return;
        try {
            let totalCards = 0;
            const profilesRaw = localStorage.getItem('mtg_collection_profiles_v1') || localStorage.getItem('collectionProfiles');
            if (profilesRaw) {
                const parsed = JSON.parse(profilesRaw);
                const activeKey = localStorage.getItem('mtg_active_collection_profile') || 'default';
                const prof = parsed?.[activeKey] || Object.values(parsed || {})[0];
                if (prof && typeof prof.cardCount === 'number') totalCards = prof.cardCount;
            }
            if (!totalCards) {
                const savedRaw = localStorage.getItem('archidekt_collection_meta')
                    || localStorage.getItem('mtg_saved_collection_meta')
                    || localStorage.getItem('savedCollectionMeta');
                if (savedRaw) {
                    const meta = JSON.parse(savedRaw);
                    if (meta && Number(meta.cardCount) > 0) totalCards = Number(meta.cardCount);
                }
            }
            if (totalCards > 0) {
                countEl.textContent = totalCards.toLocaleString();
                if (subEl) subEl.textContent = 'Cards synced in vault';
            }
        } catch (_) {}
    }
    window.updateCommandDeckVaultKpi = refreshVaultKpi;

    function syncSidebarIdentity() {
        const name = getDisplayPlayerName();
        const sideName = document.getElementById('cdSidebarAccountName');
        const sideInit = document.getElementById('cdSidebarAvatarInitial');
        if (sideName) sideName.textContent = name;
        if (sideInit) sideInit.textContent = (name.charAt(0) || 'G').toUpperCase();

        const activeView = document.querySelector('.view-section.active')?.id || 'view-landing';
        const titleEl = document.getElementById('cdWorkspaceTitle');
        if (titleEl && activeView === 'view-landing') {
            titleEl.textContent = name && name !== 'Guest' && name !== 'Challenger'
                ? `${getGreetingPrefix()}, ${name}`
                : 'Command Deck';
        }
    }

    window.syncCommandDeckNav = (viewId = 'view-landing', subTab = '') => {
        const navKey = viewId === 'view-collection-hub'
            ? (subTab === 'build' ? 'col-build' : 'col-deck')
            : viewId;

        document.querySelectorAll('#commandDeckSidebar .cd-nav-item[data-cd-nav]').forEach(btn => {
            const targets = (btn.getAttribute('data-cd-nav') || '').split(',');
            btn.classList.toggle('active', targets.includes(navKey));
        });

        const titleEl = document.getElementById('cdWorkspaceTitle');
        const dateEl = document.getElementById('cdWorkspaceDate');
        if (dateEl) {
            dateEl.textContent = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
        }
        if (titleEl) {
            if (viewId === 'view-landing') {
                syncSidebarIdentity();
            } else {
                titleEl.textContent = VIEW_TITLES[viewId] || 'Workspace';
            }
        }
        refreshVaultKpi();
    };

    window.openPlayHub = () => {
        playSound('sfx-click');
        switchView('view-play-hub');
    };

    window.openDeckHub = () => {
        playSound('sfx-click');
        switchView('view-deck-hub');
    };

    window.cdStartChallengeRoom = () => {
        const landing = document.getElementById('view-landing');
        if (landing && !landing.classList.contains('active')) {
            switchView('view-landing');
        }
        setTimeout(() => document.getElementById('createBtn')?.click(), 30);
    };

    window.cdJoinFromPlayHub = () => {
        const hubInput = document.getElementById('playHubRoomCodeInput');
        const mainInput = document.getElementById('roomCodeInput');
        const code = (hubInput?.value || '').trim().toUpperCase();
        if (!code) {
            if (hubInput) hubInput.focus();
            showToast('Enter a 4-letter room code to join.', true);
            return;
        }
        if (mainInput) mainInput.value = code;
        document.getElementById('joinBtn')?.click();
    };

    window.cdStartNewRoom = () => {
        window.openPlayHub();
    };

    window.cdOpenActiveOrHostRoom = () => {
        if (currentRoom) {
            const status = window.latestRoomData?.settings?.status;
            if (status === 'rolling') switchView('view-dashboard');
            else switchView('view-lobby');
            return;
        }
        switchView('view-landing');
        const podPanel = document.getElementById('myPlaygroupsContainer');
        if (podPanel) podPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    // Observe account name updates from auth.js & input changes
    const globalNameEl = document.getElementById('globalAccountName');
    if (globalNameEl && typeof MutationObserver !== 'undefined') {
        new MutationObserver(syncSidebarIdentity).observe(globalNameEl, { childList: true, characterData: true, subtree: true });
    }
    document.getElementById('playerNameInput')?.addEventListener('input', syncSidebarIdentity);

    // Single-key Quick Start shortcuts (A, D, R, B) when not typing in inputs or modals
    document.addEventListener('keydown', (e) => {
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
        const tag = (e.target?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
        const arenaOverlay = document.getElementById('commanderArenaOverlay');
        if (arenaOverlay && arenaOverlay.style.display !== 'none') return;
        if (document.querySelector('.modal-overlay.show')) return;

        const key = e.key.toLowerCase();
        if (key === 'n' && typeof window.openPlayHub === 'function') {
            e.preventDefault();
            window.openPlayHub();
        } else if (key === 'c' && typeof window.openDeckHub === 'function') {
            e.preventDefault();
            window.openDeckHub();
        } else if (key === 'r' && typeof window.quickRollCommander === 'function') {
            e.preventDefault();
            window.quickRollCommander();
        } else if (key === 'p' && typeof window.quickRollPrecon === 'function') {
            e.preventDefault();
            window.quickRollPrecon();
        }
    });

    setTimeout(() => {
        if (typeof window.openCollectionTab === 'function' && !window.openCollectionTab._cdWrapped) {
            const origOpenCol = window.openCollectionTab;
            const wrapped = function(tab, options) {
                const res = origOpenCol.apply(this, arguments);
                window.syncCommandDeckNav('view-collection-hub', tab);
                return res;
            };
            wrapped._cdWrapped = true;
            window.openCollectionTab = wrapped;
        }
        const activeId = document.querySelector('.view-section.active')?.id || 'view-landing';
        window.syncCommandDeckNav(activeId);
    }, 0);
})();
window.isMobileDevice = () => {
    return window.innerWidth <= 900 || ('ontouchstart' in window && window.innerWidth <= 1024) || /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
};

window._activeLaunchTab = 'url';
window._embedScaleMode = 'fit';

window.switchLaunchTab = (tab) => {
    window._activeLaunchTab = tab;
    const tabs = ['url', 'armory', 'text'];
    tabs.forEach(t => {
        const cap = t.charAt(0).toUpperCase() + t.slice(1);
        const btn = document.getElementById('tabLaunch' + cap);
        const content = document.getElementById('launchTabContent' + cap);
        if (btn) {
            if (t === tab) btn.classList.add('active-tab-chip');
            else btn.classList.remove('active-tab-chip');
        }
        if (content) {
            content.style.display = (t === tab) ? 'block' : 'none';
        }
    });
};

window.openPlaytesterLaunchModal = () => {
    if (window.isMobileDevice()) {
        showToast("⚔️ The Battle Arena requires a desktop/laptop screen and is not supported on mobile devices.", true, 4500);
        return;
    }

    // Populate Armory select with decks from current room or user's saved Armory
    const armorySelect = document.getElementById('launchArmorySelect');
    if (armorySelect) {
        armorySelect.innerHTML = '<option value="">-- Choose an Armory Deck --</option>';
        const players = window.latestRoomData?.players || {};
        let addedCount = 0;
        Object.entries(players).forEach(([pId, pData]) => {
            if (pData.deck || pData.selected) {
                const opt = document.createElement('option');
                const pName = pData.name || 'Player';
                const dName = pData.selected || 'Deck';
                opt.value = JSON.stringify({
                    name: `${pName}'s ${dName}`,
                    deck: pData.deck || (pData.selected ? `1 ${pData.selected} *CMDR*` : '')
                });
                opt.textContent = `🛡️ ${pName} — ${dName} ${pData.deckPrice ? `($${pData.deckPrice})` : ''}`;
                armorySelect.appendChild(opt);
                addedCount++;
            }
        });
        if (typeof window.getSavedArmoryDecks === 'function') {
            const savedDecks = window.getSavedArmoryDecks() || [];
            savedDecks.forEach(d => {
                if (d && d.text) {
                    const opt = document.createElement('option');
                    opt.value = JSON.stringify({
                        name: d.name || 'Saved Armory Deck',
                        deck: d.text
                    });
                    opt.textContent = `⚔️ [Armory] ${d.name} (${d.cardCount || 0} cards • B${d.bracket || 1})`;
                    armorySelect.appendChild(opt);
                    addedCount++;
                }
            });
        }
        if (addedCount === 0) {
            const emptyOpt = document.createElement('option');
            emptyOpt.value = "";
            emptyOpt.textContent = "(No drafted or saved Armory decks yet)";
            emptyOpt.disabled = true;
            armorySelect.appendChild(emptyOpt);
        }
    }

    const modal = document.getElementById('playtesterLaunchModal');
    if (modal) {
        modal.style.display = 'flex';
        setTimeout(() => modal.classList.add('show'), 10);
    }
};

window.closePlaytesterLaunchModal = () => {
    const modal = document.getElementById('playtesterLaunchModal');
    if (modal) {
        modal.classList.remove('show');
        setTimeout(() => modal.style.display = 'none', 250);
    }
};

window.openChangelogModal = () => {
    const modal = document.getElementById('changelogModal');
    if (modal) {
        modal.style.display = 'flex';
        setTimeout(() => modal.classList.add('show'), 10);
    }
};

window.closeChangelogModal = () => {
    const modal = document.getElementById('changelogModal');
    if (modal) {
        modal.classList.remove('show');
        setTimeout(() => modal.style.display = 'none', 250);
    }
};

window.openLegalModal = () => {
    const modal = document.getElementById('legalModal');
    if (modal) {
        modal.style.display = 'flex';
        setTimeout(() => modal.classList.add('show'), 10);
    }
};

window.closeLegalModal = () => {
    const modal = document.getElementById('legalModal');
    if (modal) {
        modal.classList.remove('show');
        setTimeout(() => modal.style.display = 'none', 250);
    }
};

window.openAboutModal = window.openLegalModal;

window.openFeedbackModal = () => {
    const modal = document.getElementById('feedbackModal');
    if (modal) {
        const nameInput = document.getElementById('feedbackName');
        if (nameInput && !nameInput.value && state.currentPlayerName) {
            nameInput.value = state.currentPlayerName;
        }
        modal.style.display = 'flex';
        setTimeout(() => modal.classList.add('show'), 10);
    }
};

window.closeFeedbackModal = () => {
    const modal = document.getElementById('feedbackModal');
    if (modal) {
        modal.classList.remove('show');
        setTimeout(() => modal.style.display = 'none', 250);
    }
};

window.handleFeedbackSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const btn = document.getElementById('feedbackSubmitBtn');
    const category = document.getElementById('feedbackCategory')?.value || 'General Feedback';
    const name = document.getElementById('feedbackName')?.value?.trim() || state.currentPlayerName || 'Anonymous';
    const email = document.getElementById('feedbackEmail')?.value?.trim() || '';
    const message = document.getElementById('feedbackMessage')?.value?.trim() || '';

    if (!message) {
        showToast("Please enter a description or message.", true);
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span class="mana-spinner" style="width:12px; height:12px;"></span> Sending...`;
    }

    let feedbackDelivered = false;
    let feedbackError = '';

    // Submit feedback strictly to our first-party /submitFeedback Cloud Function
    try {
        const primaryUrl = getFunctionUrl('submitFeedback');
        const fallbackUrl = '/submitFeedback';
        const headers = await getAuthHeaders(auth, { 'Content-Type': 'application/json' });
        const payload = JSON.stringify({
            name,
            email,
            category,
            message,
            appVersion: document.getElementById('appVersion')?.textContent || '12.2',
            pageUrl: window.location.href
        });

        let fbRes = await fetch(primaryUrl, { method: 'POST', headers, body: payload });
        if (!fbRes.ok && fbRes.status >= 500 && primaryUrl !== fallbackUrl) {
            fbRes = await fetch(fallbackUrl, { method: 'POST', headers, body: payload });
        }

        if (fbRes.ok) {
            feedbackDelivered = true;
        } else {
            const errJson = await fbRes.json().catch(() => ({}));
            feedbackError = errJson?.error || `HTTP ${fbRes.status}`;
        }
    } catch (err) {
        console.warn("Feedback submission error:", err);
        feedbackError = err?.message || 'Network error';
    }

    if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>Send to Developer ➔</span>`;
    }

    if (!feedbackDelivered) {
        showToast(`Failed to send feedback: ${feedbackError || 'Please try again.'}`, true, 4000);
        return;
    }

    playSound('sfx-choose');
    showToast("🎉 Thank you! Your feedback has been sent.", false, 4000, true);
    const msgEl = document.getElementById('feedbackMessage');
    if (msgEl) msgEl.value = '';
    window.closeFeedbackModal();
};


window.launchPlaytesterSession = ({ deckName = '', deckContent = '', opponentArchetype = 'tokens', autoStart = true, inDrawer = true } = {}) => {
    if (window.isMobileDevice()) {
        showToast("⚔️ The Battle Arena requires a desktop screen and is not supported on mobile devices.", true, 4500);
        return;
    }
    const arenaUrl = 'https://arena.edhchallenge.com';

    if (inDrawer) {
        const embedModal = document.getElementById('playtesterEmbedModal');
        const embedFrame = document.getElementById('playtesterEmbedFrame');
        const sessionBadge = document.getElementById('embedSessionBadge');

        if (!deckContent && !deckName) {
            if (embedFrame) embedFrame.src = arenaUrl;
        } else {
            if (embedFrame) embedFrame.name = 'playtesterEmbedTargetFrame';
            const form = document.createElement('form');
            form.method = 'POST';
            form.action = `${arenaUrl}/import`;
            form.target = 'playtesterEmbedTargetFrame';

            const addField = (n, v) => {
                const input = document.createElement('input');
                input.type = 'hidden';
                input.name = n;
                input.value = v;
                form.appendChild(input);
            };
            if (deckName) addField('deckName', deckName);
            if (deckContent) addField('deckContent', deckContent);
            if (opponentArchetype) addField('opponentArchetype', opponentArchetype);
            if (autoStart) addField('autoStart', '1');

            document.body.appendChild(form);
            form.submit();
            setTimeout(() => form.remove(), 1000);
        }

        if (sessionBadge) {
            sessionBadge.textContent = deckName ? `Table: ${deckName.substring(0, 24)}` : 'Arena: Active Table';
        }
        if (embedModal) {
            embedModal.style.display = 'flex';
        }
        showToast("⚔️ Connected to Battle Arena", false, 2500, true);
        return;
    }

    // Direct new tab launch
    if (!deckContent && !deckName) {
        window.open(arenaUrl, '_blank', 'noopener,noreferrer');
        return;
    }

    const form = document.createElement('form');
    form.method = 'POST';
    form.action = `${arenaUrl}/import`;
    form.target = '_blank';

    const addField = (n, v) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = n;
        input.value = v;
        form.appendChild(input);
    };

    if (deckName) addField('deckName', deckName);
    if (deckContent) addField('deckContent', deckContent);
    if (opponentArchetype) addField('opponentArchetype', opponentArchetype);
    if (autoStart) addField('autoStart', '1');

    document.body.appendChild(form);
    form.submit();
    setTimeout(() => form.remove(), 1000);
};

window.executePlaytesterLaunch = async () => {
    const tab = window._activeLaunchTab || 'url';
    const opponent = document.getElementById('launchOpponentArchetype')?.value || 'tokens';
    const inDrawer = !!document.getElementById('launchInDrawer')?.checked;

    let deckName = 'Solo Playtester Deck';
    let deckContent = '';

    if (tab === 'url') {
        const urlInput = document.getElementById('launchDeckUrl');
        const url = (urlInput?.value || '').trim();
        if (!url) {
            showToast("Please enter a deck URL from Moxfield, Archidekt, etc.", true);
            return;
        }
        deckName = 'Web Deck';
        deckContent = url;
    } else if (tab === 'armory') {
        const select = document.getElementById('launchArmorySelect');
        const val = select?.value;
        if (!val) {
            showToast("Please select an Armory deck.", true);
            return;
        }
        try {
            const parsed = JSON.parse(val);
            deckName = parsed.name || 'Armory Deck';
            deckContent = parsed.deck || '';
        } catch (e) {
            deckContent = val;
        }
    } else if (tab === 'text') {
        const textInput = document.getElementById('launchDeckText');
        const text = (textInput?.value || '').trim();
        if (!text) {
            showToast("Please paste your decklist or card names.", true);
            return;
        }
        deckName = 'Custom Decklist';
        deckContent = text;
    }

    window.closePlaytesterLaunchModal();
    window.launchPlaytesterSession({
        deckName,
        deckContent,
        opponentArchetype: opponent,
        autoStart: true,
        inDrawer
    });
};

window.openPlaytester = (deckName = '', deckContent = '', autoStart = false, opponentArchetype = 'tokens') => {
    // Launch directly into the modern Web Canvas backed by the Headless Card-Forge Rules Engine
    if (window.openCommanderArena) {
        if (deckContent || deckName) {
            window.openCommanderArena({ name: deckName, content: deckContent });
        } else {
            window.openCommanderArena();
        }
        return;
    }
    if (window.isMobileDevice()) {
        showToast("⚔️ The Battle Arena requires a desktop/laptop screen with keyboard & mouse and is not supported on mobile devices.", true, 4500);
        return;
    }
    if (!deckContent && !deckName) {
        window.openPlaytesterLaunchModal();
        return;
    }
    window.launchPlaytesterSession({
        deckName,
        deckContent,
        opponentArchetype: opponentArchetype || 'tokens',
        autoStart: autoStart !== false,
        inDrawer: true
    });
};

window.closeEmbeddedPlaytester = () => {
    if (confirm("Leave this AI Arena playtest table? Your session will remain active for 5 minutes before auto-closing.")) {
        const frame = document.getElementById('playtesterEmbedFrame');
        if (frame) frame.src = 'about:blank';
        const modal = document.getElementById('playtesterEmbedModal');
        if (modal) modal.style.display = 'none';
    }
};

window.toggleEmbedScale = () => {
    const frame = document.getElementById('playtesterEmbedFrame');
    const btn = document.getElementById('embedScaleBtn');
    if (!frame) return;

    if (window._embedScaleMode === 'fit') {
        window._embedScaleMode = 'zoom';
        frame.style.transform = 'scale(1.1)';
        frame.style.transformOrigin = 'top center';
        if (btn) btn.textContent = '🔍 Scale: 110%';
    } else {
        window._embedScaleMode = 'fit';
        frame.style.transform = 'none';
        if (btn) btn.textContent = '🔍 Scale: Fit';
    }
};

window.openEmbedInNewTab = () => {
    window.open('https://arena.edhchallenge.com', '_blank', 'noopener,noreferrer');
    const frame = document.getElementById('playtesterEmbedFrame');
    if (frame) frame.src = 'about:blank';
    const modal = document.getElementById('playtesterEmbedModal');
    if (modal) modal.style.display = 'none';
};

const dismissedInviteCodes = new Set();

function extractInviteRoomCode() {
    const params = new URLSearchParams(window.location.search);
    const queryRoom = (params.get('room') || '').trim();
    if (/^[A-Za-z0-9]{4}$/.test(queryRoom)) {
        return queryRoom.toUpperCase();
    }
    const hash = (window.location.hash || '').trim();
    const hashMatch = hash.match(/^#room-([A-Za-z0-9]{4})$/i);
    if (hashMatch) {
        return hashMatch[1].toUpperCase();
    }
    return null;
}

function isActivelyViewingRoom(roomCode) {
    if (!roomCode || !currentRoom || currentRoom.toUpperCase() !== roomCode.toUpperCase()) return false;
    const activeView = document.querySelector('.view-section.active');
    if (!activeView) return false;
    return activeView.id === 'view-lobby' || activeView.id === 'view-dashboard' || activeView.id === 'view-player';
}

function closeInviteWelcomeModal() {
    const existing = document.getElementById('cdInviteWelcomeModal');
    if (existing) existing.remove();
}

function openInviteWelcomeModal(roomCode) {
    const normalizedCode = String(roomCode || '').trim().toUpperCase();
    if (!/^[A-Za-z0-9]{4}$/.test(normalizedCode)) return;

    const codeInput = document.getElementById('roomCodeInput');
    if (codeInput) codeInput.value = normalizedCode;

    if (dismissedInviteCodes.has(normalizedCode)) return;
    if (isActivelyViewingRoom(normalizedCode)) return;

    const existing = document.getElementById('cdInviteWelcomeModal');
    if (existing && existing.dataset.roomCode === normalizedCode) return;
    if (existing) existing.remove();

    const prefillName = (
        currentPlayerName ||
        auth.currentUser?.displayName ||
        document.getElementById('playerNameInput')?.value ||
        ''
    ).trim();

    const backdrop = document.createElement('div');
    backdrop.id = 'cdInviteWelcomeModal';
    backdrop.className = 'cd-invite-modal-backdrop';
    backdrop.dataset.roomCode = normalizedCode;
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'cdInviteModalTitle');

    backdrop.innerHTML = `
        <div class="cd-invite-modal">
            <div class="cd-invite-badge">POD INVITE</div>
            <h2 id="cdInviteModalTitle" class="cd-invite-title">You've been invited to Pod ${escapeHtml(normalizedCode)}!</h2>
            <p class="cd-invite-subtitle">Enter your display name below to jump straight into the table.</p>
            <div class="cd-invite-field">
                <label for="cdInviteNameInput" class="cd-invite-label">Display Name</label>
                <input
                    type="text"
                    id="cdInviteNameInput"
                    class="cd-invite-input"
                    maxlength="15"
                    placeholder="Your player name"
                    value="${escapeHtml(prefillName)}"
                    autocomplete="nickname"
                />
            </div>
            <div class="cd-invite-actions">
                <button type="button" id="cdInviteJoinBtn" class="select-btn cd-invite-join-btn">⚔️ Join Pod Now</button>
                <button type="button" id="cdInviteCancelBtn" class="secondary-btn cd-invite-cancel-btn">Cancel</button>
            </div>
        </div>
    `;

    const dismiss = () => {
        playSound('sfx-click');
        dismissedInviteCodes.add(normalizedCode);
        backdrop.remove();
        const rcInput = document.getElementById('roomCodeInput');
        if (rcInput) rcInput.value = normalizedCode;
        const pnInput = document.getElementById('playerNameInput');
        if (pnInput) {
            pnInput.focus();
            if (typeof pnInput.scrollIntoView === 'function') {
                pnInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
    };

    const submitJoin = () => {
        const modalNameInput = backdrop.querySelector('#cdInviteNameInput');
        const enteredName = (modalNameInput?.value || '').trim();
        if (!enteredName) {
            showToast("Enter your display name to join the pod.", true);
            modalNameInput?.focus();
            return;
        }
        const pnInput = document.getElementById('playerNameInput');
        const rcInput = document.getElementById('roomCodeInput');
        if (pnInput) pnInput.value = enteredName;
        if (rcInput) rcInput.value = normalizedCode;
        backdrop.remove();
        const joinButton = document.getElementById('joinBtn');
        if (joinButton) joinButton.click();
    };

    backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) dismiss();
    });
    backdrop.querySelector('#cdInviteCancelBtn')?.addEventListener('click', dismiss);
    backdrop.querySelector('#cdInviteJoinBtn')?.addEventListener('click', submitJoin);
    backdrop.querySelector('#cdInviteNameInput')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            submitJoin();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            dismiss();
        }
    });

    document.body.appendChild(backdrop);
    setTimeout(() => {
        const nameEl = backdrop.querySelector('#cdInviteNameInput');
        if (nameEl) {
            nameEl.focus();
            if (nameEl.value) nameEl.select();
        }
    }, 30);
}
window.openInviteWelcomeModal = openInviteWelcomeModal;

function handleRouteFromUrl(push = false) {
    const hash = window.location.hash || '';
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    const inviteCode = extractInviteRoomCode();

    if (inviteCode) {
        const codeInput = document.getElementById('roomCodeInput');
        if (codeInput) codeInput.value = inviteCode;
        if (!isActivelyViewingRoom(inviteCode)) {
            switchView('view-landing', push);
            openInviteWelcomeModal(inviteCode);
        }
        return;
    }

    closeInviteWelcomeModal();

    if (hash.startsWith('#draft-') || hash === '#view-booster-draft' || hash === '#booster-draft') {
        switchView('view-booster-draft', push);
    } else if (hash === '#view-booster-simulator' || hash === '#booster-simulator') {
        switchView('view-booster-simulator', push);
    } else if (hash.startsWith('#t=') || hash.startsWith('#trade=') || params.get('t') || params.get('trade')) {
        switchView('view-collection-hub', push);
        if (typeof window.switchTab === 'function') {
            window.switchTab('trade', false);
        }
    } else if (hash === '#view-collection-hub' || hash.startsWith('#collection') || hash.startsWith('#deck') || hash.startsWith('#trade-')) {
        switchView('view-collection-hub', push);
        if (tab && typeof window.switchTab === 'function') {
            window.switchTab(tab, true);
        } else if (hash.startsWith('#deck') && typeof window.switchTab === 'function') {
            window.switchTab('deck', true);
        } else if (hash.startsWith('#collection') && typeof window.switchTab === 'function') {
            window.switchTab('collection', true);
        }
    } else {
        // Default clean state is landing view
        switchView('view-landing', push);
        // Clean up any stray collection tab or set parameters from address bar on landing
        if (params.has('tab') || params.has('setCode')) {
            params.delete('tab');
            params.delete('setCode');
            const cleanSearch = params.toString();
            window.history.replaceState({}, '', cleanSearch ? `${window.location.pathname}?${cleanSearch}` : window.location.pathname);
        }
    }
}
window.handleRouteFromUrl = handleRouteFromUrl;

window.addEventListener('popstate', (event) => {
    if (event.state && event.state.viewId) {
        switchView(event.state.viewId, false);
    } else {
        handleRouteFromUrl(false);
    }
});

window.addEventListener('hashchange', () => {
    handleRouteFromUrl(false);
});

window.openAccountModal = () => {
    playSound('sfx-click');
    const modal = document.getElementById('accountModal');
    modal.style.display = 'flex'; setTimeout(() => modal.classList.add('show'), 10);
};

window.openRulesModal = async () => {
    playSound('sfx-click');
    const modal = document.getElementById('rulesModal');
    const listDiv = document.getElementById('rulesList');
    modal.style.display = 'flex'; setTimeout(() => modal.classList.add('show'), 10);

    try {
        const snap = await get(ref(db, `rooms/${currentRoom}/settings`));
        const s = snap.val();
        if (!s) { listDiv.innerHTML = '<p style="color:#aaa;">No rules found.</p>'; return; }

        let curr = s.currency === 'usd' ? '$' : '€';
        let formatName = 'Independent';
        if (s.draftFormat === 'async_draft') formatName = 'Asynchronous Booster Draft';
        if (s.draftFormat === 'snake_draft') formatName = 'Face-Up Snake Draft';
        if (s.draftFormat === 'burn_draft') formatName = 'Blind Elimination Draft';

        let html = `
            <p style="margin: 8px 0;"><strong style="color:var(--gold);">Format:</strong> ${escapeHtml(formatName)}</p>
            ${s.draftSet ? `<p style="margin: 8px 0;"><strong style="color:var(--gold);">Set:</strong> ${escapeHtml(s.draftSetName || s.draftSet.toUpperCase())}</p>` : ''}
            <p style="margin: 8px 0;"><strong style="color:var(--gold);">Selection:</strong> ${s.selectionMode === 'both' ? 'Random & Manual' : (s.selectionMode === 'random' ? 'Random Only' : 'Manual Only')}</p>
            <p style="margin: 8px 0;"><strong style="color:var(--gold);">Cmdr Budget:</strong> ${parseFloat(s.budget) === 0 ? 'Any' : curr + s.budget}</p>
            <p style="margin: 8px 0;"><strong style="color:var(--gold);">Deck Limit:</strong> ${parseFloat(s.deckBudget) === 0 ? 'Any' : curr + s.deckBudget} <span style="font-size:0.8rem; color:#aaa;">(${s.includeCmdr !== false ? 'Includes' : 'Excludes'} Cmdr)</span></p>
            <p style="margin: 8px 0;"><strong style="color:var(--gold);">Max Bracket:</strong> ${s.maxBracket || 5}</p>
            <p style="margin: 8px 0;"><strong style="color:var(--gold);">EDHREC Rank:</strong> ${
                (s.maxRank === 0 && s.minRank === 0) ? 'Any' :
                (s.maxRank === 0) ? `Up to #${s.minRank}` :
                (s.minRank === 0) ? `#${s.maxRank} or worse` :
                `#${s.maxRank} - #${s.minRank}`
            }</p>
            <p style="margin: 8px 0;"><strong style="color:var(--gold);">Partners:</strong> ${s.noPartner ? 'Banned ❌' : 'Allowed ✅'}</p>
        `;
        
        if (s.draftFormat === 'independent') {
            html += `<p style="margin: 8px 0;"><strong style="color:var(--gold);">Options Given:</strong> ${s.numOptions}</p>
                     <p style="margin: 8px 0;"><strong style="color:var(--gold);">Rerolls Allowed:</strong> ${s.maxRerolls}</p>`;
        } else {
            html += `<p style="margin: 8px 0;"><strong style="color:var(--gold);">Pack Size:</strong> ${s.numOptions}</p>`;
        }
        
        if (s.blindDraft) html += `<p style="margin: 8px 0;"><strong style="color:var(--gold);">Blind Draft:</strong> Yes 🙈</p>`;

        listDiv.innerHTML = html;
    } catch(e) { listDiv.innerHTML = '<p style="color:#ff4444;">Failed to load rules.</p>'; }
};

window.copyRoomCode = () => {
    if(currentRoom) {
        const inviteUrl = `https://edhchallenge.com/?room=${currentRoom}`;
        navigator.clipboard.writeText(inviteUrl).then(() => { playSound('sfx-click'); showToast("Invite Link copied to clipboard!", false, 3000, true); });
    }
};

window.openWebhookModal = async () => {
    playSound('sfx-click');
    
    let currentWebhook = '';
    try {
        const getWebhookFn = httpsCallable(functions, 'hostGetWebhook');
        const res = await getWebhookFn({ roomId: currentRoom });
        currentWebhook = res?.data?.url || '';
    } catch (e) {
        console.warn("Could not read existing webhook:", e);
    }

    // Create a custom modal overlay to replace the native browser prompt
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay show';
    overlay.style.display = 'flex';
    overlay.style.zIndex = '9999';
    
    overlay.innerHTML = `
        <div class="modal-content" style="background: #1a1a1a; padding: 20px; border-radius: 8px; border: 1px solid var(--gold); text-align: center; max-width: 400px; width: 90%;">
            <h3 style="color: var(--gold); margin-top: 0; font-family: Cinzel;">Discord Webhook</h3>
            <p style="color: #ccc; font-size: 0.9rem; margin-bottom: 15px;">Enter your Discord Webhook URL below. Leave blank to remove.</p>
            <input type="text" id="customWebhookInput" value="${escapeHtml(currentWebhook)}" placeholder="https://discord.com/api/webhooks/..." style="width: 100%; padding: 10px; box-sizing: border-box; margin-bottom: 20px; background: #000; border: 1px solid #444; color: white; border-radius: 4px;">
            <div style="display: flex; gap: 10px; justify-content: center;">
                <button id="saveWebhookBtn" class="select-btn" style="flex: 1; padding: 10px;">Save</button>
                <button id="cancelWebhookBtn" class="select-btn" style="flex: 1; padding: 10px; background: transparent; border: 1px solid #ff4444; color: #ff9999;">Cancel</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(overlay);
    
    const input = document.getElementById('customWebhookInput');
    const saveBtn = document.getElementById('saveWebhookBtn');
    const cancelBtn = document.getElementById('cancelWebhookBtn');
    
    setTimeout(() => input.focus(), 50);

    const close = () => {
        playSound('sfx-click');
        overlay.classList.remove('show');
        setTimeout(() => overlay.remove(), 300);
    };

    cancelBtn.onclick = close;
    
    saveBtn.onclick = async () => {
        playSound('sfx-click');
        const urlToSave = input.value.trim();
        
        if (urlToSave && !/^https:\/\/discord\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(urlToSave)) {
            return showToast("Invalid Discord Webhook URL.", true);
        }
        
        saveBtn.disabled = true;
        saveBtn.innerText = "Saving...";
        
        try {
            const setWebhookFn = httpsCallable(functions, 'hostSetWebhook');
            await setWebhookFn({ roomId: currentRoom, url: urlToSave || null });
            showToast("Discord Webhook updated!", false, 3000, true);
            close();
        } catch(e) {
            showToast("Error saving webhook: " + (e?.message || 'Unknown error'), true);
            saveBtn.disabled = false;
            saveBtn.innerText = "Save";
        }
    };
};

function showConfirm(title, text, confirmCallback) {
    const overlay = document.getElementById('confirmModal');
    document.getElementById('modalTitle').innerText = title;
    document.getElementById('modalText').innerText = text;
    const btnConfirm = document.getElementById('modalConfirm');
    const btnCancel = document.getElementById('modalCancel');

    btnConfirm.onclick = () => {
        playSound('sfx-click'); overlay.classList.remove('show'); setTimeout(() => { overlay.style.display = 'none'; }, 300); confirmCallback(); 
    };
    btnCancel.onclick = () => {
        playSound('sfx-click'); overlay.classList.remove('show'); setTimeout(() => { overlay.style.display = 'none'; }, 300);
    };
    overlay.style.display = 'flex'; setTimeout(() => overlay.classList.add('show'), 10);
}

function clearSession() {
    localStorage.removeItem('roomCode');
    localStorage.removeItem('isHost');
}

window.leaveChallenge = () => {
    playSound('sfx-click');
    showConfirm(
        isHost ? "Disband Playgroup?" : "Leave Playgroup?", 
        isHost ? "As the Host, leaving will close the playgroup and kick everyone out. Are you sure?" : "Are you sure you want to leave this playgroup?", 
        async () => {
            playSound('sfx-click');
            const roomCode = currentRoom;
            const uid = auth.currentUser?.uid || null;
            
            const myStatusRef = ref(db, `rooms/${roomCode}/players/${currentPlayerId}/online`);
            onDisconnect(myStatusRef).cancel().catch(() => {});

            let isActuallyHost = isHost;
            try {
                if (roomCode && uid) {
                    const hostSnap = await get(ref(db, `rooms/${roomCode}/hostUid`));
                    if (hostSnap.exists()) {
                        isActuallyHost = hostSnap.val() === uid;
                    }
                }
            } catch (_) {}

            if (isActuallyHost) {
                await remove(ref(db, `rooms/${roomCode}`));
                if (uid) {
                    await remove(ref(db, `users/${uid}/joinedRooms/${roomCode}`)).catch(() => {});
                }
            } else {
                await remove(ref(db, `rooms/${roomCode}/players/${currentPlayerId}`));
                if (uid) {
                    await remove(ref(db, `rooms/${roomCode}/memberUids/${uid}`)).catch(() => {});
                    await remove(ref(db, `users/${uid}/joinedRooms/${roomCode}`)).catch(() => {});
                }
            }
            try {
                let joined = JSON.parse(localStorage.getItem('joinedRooms') || '[]');
                if (Array.isArray(joined)) {
                    localStorage.setItem('joinedRooms', JSON.stringify(joined.filter(c => c !== roomCode)));
                }
            } catch (_) {}

            clearSession();
            currentRoom = null; isHost = false;
            if (activeRoomListener) { activeRoomListener(); activeRoomListener = null; }
            if (activePlayerListener) { activePlayerListener(); activePlayerListener = null; }
            switchView('view-landing'); showToast("You have left the playgroup.");
            window.loadMyPlaygroups();
        }
    );
};

window.resetToLobby = () => {
    playSound('sfx-click');
    showConfirm("Return to Lobby?", "This will wipe all current rolls and return everyone to the waiting room. Are you sure?", async () => {
        playSound('sfx-choose');
        try {
            const resetFn = httpsCallable(functions, 'hostResetLobby');
            await resetFn({ roomId: currentRoom });
            showToast("Challenge Reset.", false, 3000, true);
        } catch(e) {
            showToast("Failed to reset lobby: " + e.message, true);
        }
    });
};

window.kickPlayer = (id) => {
    playSound('sfx-click');
    showConfirm("Kick Player?", "Are you sure you want to remove this player from the challenge?", async () => {
        playSound('sfx-click'); 
        try {
            const kickFn = httpsCallable(functions, 'hostKickPlayer');
            await kickFn({ roomId: currentRoom, targetId: id });
            showToast("Player removed.", false, 3000, true);
        } catch(e) {
            showToast("Failed to kick player: " + e.message, true);
        }
    });
};

window.clearPlayer = (id) => {
    playSound('sfx-click');
    showConfirm("Clear Selection?", "Force this player to reroll their commander?", async () => {
        playSound('sfx-choose');
        try {
            const clearFn = httpsCallable(functions, 'hostClearPlayer');
            await clearFn({ roomId: currentRoom, targetId: id });
            showToast("Player selection wiped.", false, 3000, true);
        } catch(e) {
            showToast("Failed to clear player: " + e.message, true);
        }
    });
};

window.pingPlayer = async (targetId, btnEl = null) => {
    playSound('sfx-click');
    const btn = btnEl || Array.from(document.querySelectorAll('button[data-action="ping-player"]'))
        .find((b) => b.dataset.playerId === targetId) || null;
    if (btn) {
        btn.disabled = true;
        btn.style.opacity = '0.5';
    }
    try {
        const pingFn = httpsCallable(functions, 'pingPlayer');
        await pingFn({ roomId: currentRoom, targetId: targetId, pingerName: currentPlayerName });
        showToast("Player pinged!", false, 3000, true);
    } catch(e) {
        showToast(e.message, true);
        if (btn) {
            btn.disabled = false;
            btn.style.opacity = '1';
        }
    }
};

window.refreshMyDeckPrice = async () => {
    playSound('sfx-click');
    const roomSnap = await get(ref(db, `rooms/${currentRoom}`));
    const roomData = roomSnap.val();
    const myData = roomData?.players?.[currentPlayerId];
    const settings = roomData?.settings;

    if (!myData || !myData.deck || !settings) {
        return showToast("Could not find your deck to refresh.", true);
    }

    const isMoxfield = myData.deck && myData.deck.toLowerCase().includes("moxfield.com");
    showToast(isMoxfield ? "Recalculating deck price... (Moxfield APIs may take a few seconds)" : "Recalculating deck price...", false, 0);
    try {
        const res = await fetchDeckPriceLocal(myData.deck, settings.currency || 'eur', settings.includeCmdr !== false, myData.selected);
        if (res && !res.error) {
            let updates = {
                deckPrice: res.total,
                isLegal: res.isLegal,
                deckSize: res.deckSize,
                deckSalt: res.deckSalt
            };
            if (res.commanderArt) updates.image = res.commanderArt;

            const maxDeckBudget = settings.deckBudget !== undefined ? parseFloat(settings.deckBudget) : 50;
            const isNowReady = res.isLegal && (maxDeckBudget === 0 || res.total <= maxDeckBudget);
            if (isNowReady && myData.lockedDeckPrice === undefined) {
                updates.lockedDeckPrice = res.total;
            }

            await update(ref(db, `rooms/${currentRoom}/players/${currentPlayerId}`), updates);

            showToast("Deck price updated!", false, 3000, true);
        } else {
            showToast(res.error || "Failed to update price.", true);
        }
    } catch (err) {
        console.error("Refresh failed for", myData.name, err);
        showToast("An error occurred during refresh.", true);
    }
};

window.lockMyDeckPrice = async () => {
    playSound('sfx-click');
    const snap = await get(ref(db, `rooms/${currentRoom}/players/${currentPlayerId}`));
    const myData = snap.val();
    if (!myData || myData.deckPrice === undefined) return showToast("No deck price to lock.", true);

    showConfirm(
        "Lock In Deck Cost?", 
        `This will overwrite your currently locked price with the current price of ${myData.deckPrice.toFixed(2)}. Are you sure?`, 
        async () => {
            playSound('sfx-choose');
            await update(ref(db, `rooms/${currentRoom}/players/${currentPlayerId}`), { lockedDeckPrice: myData.deckPrice });
            showToast("Deck price locked!", false, 3000, true);
        }
    );
};

window.copyMatchSummary = async () => {
    playSound('sfx-click');
    const snap = await get(ref(db, `rooms/${currentRoom}`));
    const data = snap.val();
    if (!data || !data.players) return showToast("No data to copy.", true);

    let text = `⚔️ Commander Draft Challenge (Room: ${currentRoom}) ⚔️\n`;
    const cTime = getRoomCreationTime(data);
    if (cTime) {
        text += `Created: ${new Date(cTime).toLocaleString()}\n`;
    }
    text += `Generated on: ${new Date().toLocaleString()}\n\n`;
    
    const players = data.players;
    const history = data.history || {};
    const winCounts = {};
    Object.values(history).forEach(h => {
        if (h.winnerId) winCounts[h.winnerId] = (winCounts[h.winnerId] || 0) + 1;
    });

    const sortedIds = Object.keys(players).sort((a,b) => {
        if(players[a].isHost) return -1;
        if(players[b].isHost) return 1;
        return (players[a].name || "").localeCompare(players[b].name || "");
    });

    const isBlind = data.settings?.blindDraft === true;
    const isRevealed = data.settings?.revealed === true;
    const allLocked = isRevealed || (Object.values(players).length > 0 && Object.values(players).every(p => p.selected));

    sortedIds.forEach(id => {
        const p = players[id];
        const hideInfo = isBlind && !allLocked && id !== currentPlayerId;
        let roleIcon = p.isHost ? '👑' : '👤';
        let trophyIcon = winCounts[id] ? ` ${'🏆'.repeat(winCounts[id])}` : '';
        let nameLabel = `${roleIcon}${trophyIcon} **${p.name}**`;

        if (p.selected) {
            let curr = data.settings?.currency === 'usd' ? '$' : '€';
            let priceText = p.lockedDeckPrice !== undefined ? ` (🔒 ${curr}${p.lockedDeckPrice.toFixed(2)})` : (p.deckPrice ? ` (${curr}${p.deckPrice.toFixed(2)})` : '');
            let saltText = p.deckSalt !== undefined ? ` [☣️ Salt: ${Number(p.deckSalt).toFixed(1)}]` : '';
            let legalText = p.deck ? (p.isLegal ? ' [✅ Legal]' : ' [⚠️ Illegal]') : '';

            if (hideInfo) {
                text += `${nameLabel}: ??? (Mysterious Commander)${priceText}${saltText}${legalText}\n   🔗 (Link hidden in Blind Draft)\n\n`;
            } else {
                const deckLink = p.deck ? `<${p.deck}>` : 'No Link';
                text += `${nameLabel}: **${p.selected}**${priceText}${saltText}${legalText}\n   🔗 ${deckLink}\n\n`;
            }
        } else if (p.blindLocked) {
            text += `${nameLabel}: 🔒 Locked (Blind Draft)\n\n`;
        }
        else text += `${nameLabel}: Drafting...\n\n`;
    });

    const inviteUrl = `https://edhchallenge.com/?room=${currentRoom}`;
    text += `\n\nJoin the challenge: <${inviteUrl}>`;

    navigator.clipboard.writeText(text).then(() => showToast("Match Summary copied!", false, 3000, true))
    .catch(() => showToast("Failed to copy.", true));
};

function trackJoinedRoom(code) {
    if (!code) return;
    let joined = JSON.parse(localStorage.getItem('joinedRooms') || '[]');
    if (!joined.includes(code)) {
        joined.push(code);
        localStorage.setItem('joinedRooms', JSON.stringify(joined));
    }
}

const createBtn = document.getElementById('createBtn');
if (createBtn) {
    createBtn.onclick = () => window.startCommanderChallenge();
}

window.startCommanderChallenge = async () => {
    playSound('sfx-click');

    const name = document.getElementById('playerNameInput')?.value.trim();
    if(!name) return showToast("Enter your player name at the top first so your playgroup knows who you are.", true);

    const savedSettingsStr = localStorage.getItem('hostDefaultSettings');
    const defaultSettings = savedSettingsStr ? JSON.parse(savedSettingsStr) : { budget: 10, currency: 'eur', deckBudget: 50, includeCmdr: true, maxRank: 1, minRank: 500, noPartner: true, numOptions: 3, maxRerolls: 1, selectionMode: 'both', draftFormat: 'independent', maxBracket: 5 };
    defaultSettings.status = 'waiting';

    try {
        if (!auth.currentUser) {
            await signInAnonymously(auth);
        }
        const safeAvatar = safeHttpUrl(currentPlayerAvatar, '') || null;
        const createRoomFn = httpsCallable(functions, 'createRoom');
        const res = await createRoomFn({
            settings: defaultSettings,
            player: { name, avatar: safeAvatar }
        });
        const roomCode = res?.data?.roomId;
        const pId = res?.data?.playerId || auth.currentUser?.uid;
        if (!roomCode || !pId) throw new Error("Room creation returned invalid response.");

        localStorage.setItem('roomCode', roomCode);
        localStorage.setItem('playerId', pId);
        localStorage.setItem('playerName', name);
        localStorage.removeItem('isHost');
        if (!auth.currentUser || auth.currentUser.isAnonymous) localStorage.setItem('guestName', name);
        currentRoom = roomCode; currentPlayerId = pId; currentPlayerName = name; isHost = true;
        trackJoinedRoom(roomCode);
        initLobby();
    } catch (err) {
        console.error("createRoom failed:", err);
        showToast("Failed to create playgroup: " + (err?.message || "Unknown error"), true);
    }
};

const joinBtn = document.getElementById('joinBtn');
if (joinBtn) {
    joinBtn.onclick = async () => {
        playSound('sfx-click');

        const name = document.getElementById('playerNameInput').value.trim();
        const code = document.getElementById('roomCodeInput').value.trim().toUpperCase();
        if(!name || !code) return showToast("Enter both your player name and a 4-character room code to join.", true);

        if (!/^[A-Za-z0-9_-]{3,32}$/.test(code)) {
            return showToast("Invalid room code format.", true);
        }

        try {
            if (!auth.currentUser) {
                await signInAnonymously(auth);
            }
            const safeAvatar = safeHttpUrl(currentPlayerAvatar, '') || null;
            const joinRoomFn = httpsCallable(functions, 'joinRoom');
            const res = await joinRoomFn({
                roomId: code,
                player: { name, avatar: safeAvatar }
            });
            const data = res?.data || {};
            const pId = data.playerId || auth.currentUser?.uid;

            localStorage.setItem('roomCode', code);
            localStorage.setItem('playerId', pId);
            localStorage.setItem('playerName', name);
            localStorage.removeItem('isHost');
            if (!auth.currentUser || auth.currentUser.isAnonymous) localStorage.setItem('guestName', name);

            currentRoom = code;
            currentPlayerId = pId;
            currentPlayerName = name;
            isHost = data.isHost === true;
            trackJoinedRoom(code);

            if (data.status === 'rolling') initDashboard();
            else initLobby();
        } catch (err) {
            console.error("joinRoom failed:", err);
            const msg = err?.message || `Could not join room "${code}".`;
            showToast(msg, true);
        }
    };
}

function syncSettingsToUI(s) {
    if (!s) return;
    if (document.getElementById('settingDraftFormat')) document.getElementById('settingDraftFormat').value = s.draftFormat || 'independent';
    if (document.getElementById('settingSelectionMode')) document.getElementById('settingSelectionMode').value = s.selectionMode || 'both';
    if (document.getElementById('settingCurrency')) document.getElementById('settingCurrency').value = s.currency || 'eur';
    if (document.getElementById('settingBudget')) document.getElementById('settingBudget').value = s.budget || 10;
    if (document.getElementById('settingDeckBudget')) document.getElementById('settingDeckBudget').value = s.deckBudget || 50;
    if (document.getElementById('settingIncludeCmdr')) document.getElementById('settingIncludeCmdr').checked = s.includeCmdr !== false;
    if (document.getElementById('settingMaxBracket')) document.getElementById('settingMaxBracket').value = s.maxBracket || 5;
    if (document.getElementById('settingMin')) document.getElementById('settingMin').value = s.maxRank || 1;
    if (document.getElementById('settingMax')) document.getElementById('settingMax').value = s.minRank || 500;
    if (document.getElementById('settingNumOptions')) document.getElementById('settingNumOptions').value = s.numOptions || 3;
    if (document.getElementById('settingSnakePoolSize')) document.getElementById('settingSnakePoolSize').value = s.snakePoolSize || 15;
    if (document.getElementById('settingMaxRerolls')) document.getElementById('settingMaxRerolls').value = s.maxRerolls || 1;
    if (document.getElementById('settingNoPartner')) document.getElementById('settingNoPartner').checked = s.noPartner || false;
    if (document.getElementById('settingBlindDraft')) document.getElementById('settingBlindDraft').checked = s.blindDraft || false;
    if (document.getElementById('settingCustomBannedCards')) document.getElementById('settingCustomBannedCards').value = s.customBannedCards || '';
    if (document.getElementById('settingCustomAllowedCards')) document.getElementById('settingCustomAllowedCards').value = s.customAllowedCards || '';
    if (document.getElementById('toggleCmdrBudget')) document.getElementById('toggleCmdrBudget').checked = s.budget > 0;
    if (document.getElementById('toggleDeckBudget')) document.getElementById('toggleDeckBudget').checked = s.deckBudget > 0;
    if (document.getElementById('toggleRank')) document.getElementById('toggleRank').checked = (s.minRank > 0 || s.maxRank > 0);

    updateSettingsVisibility(); 
    ['toggleCmdrBudget', 'toggleDeckBudget', 'toggleRank'].forEach(id => { 
        const el = document.getElementById(id); 
        if (el) el.dispatchEvent(new Event('change')); 
    });

    if (!isHost) {
        getArchives().then(archives => {
            if (archives) {
                const pool = archives.filter(card => {
                    const price = s.currency === 'eur' ? card.prices.eur : card.prices.usd;
                    if (s.budget !== 0 && price >= s.budget) return false;
                    if (s.noPartner && card.isPartner) return false;
                    if (s.maxRank !== 0 && card.rank_edhrec < s.maxRank) return false;
                    if (s.minRank !== 0 && card.rank_edhrec > s.minRank) return false;
                    return true;
                });
                const counterEl = document.getElementById('livePoolCounter');
                if (counterEl) {
                    counterEl.innerHTML = `Valid Commanders in Archives: <strong style="color:var(--gold);">${pool.length}</strong>`;
                }
            }
        });
    }
}

function applyLobbyHostUI() {
    const webhookPanel = document.getElementById('webhookPanel');
    if (webhookPanel) webhookPanel.style.display = isHost ? 'block' : 'none';

    const dropdown = document.getElementById('moreActionsDropdown');
    const existingBtn = document.getElementById('updateWebhookBtn');

    if (isHost) {
        document.getElementById('waitingMessage').style.display = 'none';
        if (document.getElementById('hostActionButtons')) document.getElementById('hostActionButtons').style.display = 'flex';
        document.querySelectorAll('#hostSettingsUI input, #hostSettingsUI select').forEach(el => el.disabled = false);

        if (typeof window.setupAdvancedSettings === 'function') window.setupAdvancedSettings();

        if (dropdown && !existingBtn) {
            const webhookBtn = document.createElement('a');
            webhookBtn.href = '#';
            webhookBtn.id = 'updateWebhookBtn';
            webhookBtn.innerText = '⚙️ Update Webhook';
            webhookBtn.onclick = (e) => {
                e.preventDefault();
                dropdown.parentElement.classList.remove('show');
                window.openWebhookModal();
            };
            dropdown.appendChild(webhookBtn);
        }
    } else {
        document.getElementById('waitingMessage').style.display = 'block';
        if (document.getElementById('hostActionButtons')) document.getElementById('hostActionButtons').style.display = 'none';
        document.querySelectorAll('#hostSettingsUI input, #hostSettingsUI select').forEach(el => el.disabled = true);
        if (existingBtn) existingBtn.remove();
    }
}

function computeRoomStepProgress(roomData) {
    const status = roomData?.settings?.status || 'waiting';
    const players = roomData?.players || {};
    const currentUid = auth.currentUser?.uid || null;
    const me = players[currentPlayerId]
        || Object.values(players).find(p => p && currentUid && p.uid === currentUid)
        || null;
    const playerList = Object.values(players).filter(Boolean);

    const hasPicked = Boolean(me && (me.selected || me.blindLocked));
    const hasDeck = Boolean(me && me.deck);
    const myDeckReady = Boolean(me && me.deck && me.isLegal === true);
    const allPicked = playerList.length > 0 && playerList.every(p => p.selected || p.blindLocked);
    const allDecksReady = playerList.length > 0 && playerList.every(p => p.deck && p.isLegal === true);

    let activeStep = 1;
    let nextActionHint = 'Waiting for host to start the draft';

    if (status === 'waiting') {
        activeStep = 1;
        nextActionHint = isHost
            ? 'Configure pod rules below and click Start Draft to begin'
            : 'Waiting for host to start the draft';
    } else if (!hasPicked) {
        activeStep = 1;
        nextActionHint = 'Click your card below to roll or pick your commander';
    } else if (!allPicked) {
        activeStep = 2;
        nextActionHint = hasDeck
            ? 'Commander & deck locked — waiting for the rest of the pod'
            : 'Commander locked! Waiting for pod picks — you can submit your decklist now';
    } else if (!hasDeck) {
        activeStep = 3;
        nextActionHint = 'Submit your decklist URL to lock in';
    } else if (!myDeckReady) {
        activeStep = 3;
        nextActionHint = 'Decklist needs attention — check legality & pod budget';
    } else if (!allDecksReady) {
        activeStep = 4;
        nextActionHint = 'Your deck is ready — waiting on remaining pod decks, or play & crown winner!';
    } else {
        activeStep = 4;
        nextActionHint = 'Pod ready — play your game and crown the winner!';
    }

    return { activeStep, nextActionHint };
}

function renderRoomStepper(containerEl, roomData) {
    if (!containerEl) return;

    // Ensure only one #cdRoomStepper exists in the DOM at a time
    const existingElsewhere = document.getElementById('cdRoomStepper');
    if (existingElsewhere && !containerEl.contains(existingElsewhere)) {
        existingElsewhere.remove();
    }

    let stepperEl = containerEl.querySelector('#cdRoomStepper');
    if (!stepperEl) {
        stepperEl = document.createElement('div');
        stepperEl.id = 'cdRoomStepper';
        stepperEl.className = 'cd-room-stepper';
        stepperEl.setAttribute('aria-label', 'Commander Challenge Progress');
        containerEl.insertBefore(stepperEl, containerEl.firstChild);
    }

    const { activeStep, nextActionHint } = computeRoomStepProgress(roomData);
    const steps = [
        { num: 1, label: '1. Pick / Roll Commander' },
        { num: 2, label: '2. Lock In' },
        { num: 3, label: '3. Submit Deck' },
        { num: 4, label: '4. Play & Crown Winner' }
    ];

    const stepsHtml = steps.map(step => {
        const stateClass = step.num < activeStep
            ? 'is-completed'
            : (step.num === activeStep ? 'is-active' : 'is-upcoming');
        const indicator = step.num < activeStep ? '✓' : String(step.num);
        return `
            <div class="cd-stepper-step ${stateClass}" data-step="${step.num}">
                <span class="cd-stepper-dot" aria-hidden="true">${indicator}</span>
                <span class="cd-stepper-label">${escapeHtml(step.label)}</span>
            </div>
        `;
    }).join('');

    stepperEl.innerHTML = `
        <div class="cd-stepper-track">${stepsHtml}</div>
        <div class="cd-stepper-hint">
            <span class="cd-stepper-hint-badge">NEXT</span>
            <span class="cd-stepper-hint-text">${escapeHtml(nextActionHint)}</span>
        </div>
    `;
}

function renderLobbyTrophyBanner(containerEl, roomData) {
    if (!containerEl) return;
    const history = roomData?.history;
    const existing = document.getElementById('cdLastWinnerBanner');

    if (!history || typeof history !== 'object') {
        if (existing) existing.remove();
        return;
    }

    const entries = Object.entries(history)
        .filter(([, h]) => h && typeof h === 'object' && (h.winnerName || h.winnerId))
        .map(([key, h]) => ({ id: key, ...h, sortTime: Number(h.date) || Number(key) || 0 }))
        .sort((a, b) => b.sortTime - a.sortTime);

    if (entries.length === 0) {
        if (existing) existing.remove();
        return;
    }

    const latest = entries[0];
    const trophyCount = entries.filter(e => e.winnerId && e.winnerId === latest.winnerId).length || 1;
    const trophyIcons = '🏆'.repeat(Math.min(trophyCount, 5)) + (trophyCount > 5 ? ` ×${trophyCount}` : '');
    const dateLabel = latest.date
        ? new Date(latest.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
        : '';

    let banner = containerEl.querySelector('#cdLastWinnerBanner');
    if (!banner) {
        banner = document.createElement('section');
        banner.id = 'cdLastWinnerBanner';
        banner.className = 'cd-trophy-banner';
        const stepper = containerEl.querySelector('#cdRoomStepper');
        if (stepper && stepper.nextSibling) {
            containerEl.insertBefore(banner, stepper.nextSibling);
        } else if (stepper) {
            containerEl.appendChild(banner);
        } else {
            containerEl.insertBefore(banner, containerEl.firstChild);
        }

        delegateEvent(banner, 'click', 'button[data-action]', (_event, btn) => {
            const action = btn.dataset.action;
            if (action === 'copy-winner-discord' && typeof window.copyLatestWinnerDiscord === 'function') {
                window.copyLatestWinnerDiscord();
            } else if (action === 'download-trophy-png' && typeof window.downloadTrophyCardPng === 'function') {
                window.downloadTrophyCardPng();
            } else if (action === 'start-pod-rematch' && typeof window.startPodRematch === 'function') {
                window.startPodRematch();
            }
        });
    }

    banner.innerHTML = `
        <div class="cd-trophy-banner-main">
            <div class="cd-trophy-emblem" aria-hidden="true">${trophyIcons}</div>
            <div class="cd-trophy-copy">
                <div class="cd-trophy-eyebrow">LATEST CHAMPION • SEASON TROPHY${dateLabel ? ` • ${escapeHtml(dateLabel)}` : ''}</div>
                <div class="cd-trophy-winner">
                    <strong>${escapeHtml(latest.winnerName || 'Champion')}</strong>
                    <span class="cd-trophy-count">${trophyCount} ${trophyCount === 1 ? 'Trophy' : 'Trophies'}</span>
                </div>
                <div class="cd-trophy-commander">Winning Commander: <span>${escapeHtml(latest.commander || 'Unknown Commander')}</span></div>
            </div>
        </div>
        <div class="cd-trophy-actions">
            <button type="button" class="secondary-btn cd-trophy-btn" data-action="copy-winner-discord">📋 Copy Discord Summary</button>
            <button type="button" class="secondary-btn cd-trophy-btn" data-action="download-trophy-png">🖼️ Download Trophy PNG</button>
            ${isHost ? `<button type="button" class="select-btn cd-trophy-btn cd-trophy-rematch-btn" data-action="start-pod-rematch">🔄 Rematch with Same Pod</button>` : ''}
        </div>
    `;
}

function initLobby() {
    window.establishPresence();
    switchView('view-lobby');
    document.getElementById('displayRoomCode').innerText = currentRoom;

    document.getElementById('hostSettingsUI').style.display = 'block';
    applyLobbyHostUI();

    if (activeRoomListener) { activeRoomListener(); activeRoomListener = null; }

    let webhookPreloadedForRoom = null;

    activeRoomListener = onValue(ref(db, `rooms/${currentRoom}`), (snap) => {
        const data = snap.val();
        if (!data) return;

        const currentUid = auth.currentUser?.uid || null;
        const derivedHost = Boolean(currentUid && data.hostUid === currentUid);
        if (derivedHost !== isHost) {
            isHost = derivedHost;
            applyLobbyHostUI();
        }
        if (isHost && webhookPreloadedForRoom !== currentRoom) {
            webhookPreloadedForRoom = currentRoom;
            const webhookInput = document.getElementById('settingDiscordWebhook');
            if (webhookInput) {
                httpsCallable(functions, 'hostGetWebhook')({ roomId: currentRoom })
                    .then(res => {
                        if (res?.data?.url && !webhookInput.value.trim()) {
                            webhookInput.value = res.data.url;
                        }
                    })
                    .catch(() => {});
            }
        }

        if (data.settings && data.settings.status === 'rolling') {
            if (activeRoomListener) { activeRoomListener(); activeRoomListener = null; }
            initDashboard();
            return;
        }

        const lobbyContainer = document.querySelector('#view-lobby .lobby-container');
        renderRoomStepper(lobbyContainer, data);
        renderLobbyTrophyBanner(lobbyContainer, data);

        const players = data.players || {};
        const playersList = document.getElementById('lobbyPlayerList');
        playersList.innerHTML = '';
        
        const playerEntries = Object.entries(players);
        document.getElementById('playerCountDisplay').innerText = `Players Assembled (${playerEntries.length}/6):`;
        updateSettingsVisibility();

        playerEntries.forEach(([id, p]) => {
            const li = document.createElement('li');
            li.className = 'lobby-player-card';
            const isMe = id === currentPlayerId || (currentUid && p.uid === currentUid);
            const canKick = isHost && !isMe;
            const safePlayerName = escapeHtml(p.name);
            const safeAvatar = safeHttpUrl(p.avatar, '');
            const avatarImg = safeAvatar ? `<img src="${escapeHtml(safeAvatar)}" class="lobby-player-avatar">` : `<div class="lobby-player-avatar default-avatar">🧙</div>`;

            li.innerHTML = `
                <div class="lobby-player-info">
                    ${avatarImg}
                    <span class="lobby-player-name">${safePlayerName}</span>
                    ${p.isHost ? '<span class="host-tag">HOST</span>' : ''}
                    ${isMe ? '<span class="you-tag">(YOU)</span>' : ''}
                </div>
                ${canKick ? `<button type="button" class="kick-btn" data-id="${escapeHtml(id)}" title="Kick Player">✖</button>` : ''}
            `;

            if (canKick) {
                li.querySelector('.kick-btn').onclick = (e) => {
                    e.stopPropagation();
                    playSound('sfx-click');
                    showConfirm("Remove Challenger", `Are you sure you want to kick ${p.name} from the playgroup?`, async () => {
                        try {
                            const kickFn = httpsCallable(functions, 'hostKickPlayer');
                            await kickFn({ roomId: currentRoom, targetId: id });
                            showToast(`${p.name} was removed.`, false);
                        } catch (err) {
                            showToast("Failed to kick player: " + (err?.message || "Unknown error"), true);
                        }
                    });
                };
            }

            playersList.appendChild(li);
        });

        // Always fill open slots up to 6 so the 6-player horizontal carousel is visually obvious and interactive
        const maxSlots = 6;
        for (let i = playerEntries.length + 1; i <= maxSlots; i++) {
            const openLi = document.createElement('li');
            openLi.className = 'lobby-player-card lobby-slot-open';
            openLi.onclick = () => window.copyRoomCode();
            openLi.title = "Click to copy invite link";
            openLi.innerHTML = `
                <div class="lobby-player-info">
                    <div class="lobby-player-avatar open-avatar">➕</div>
                    <div class="open-slot-text">
                        <span class="lobby-player-name open-title">Slot ${i}</span>
                        <span class="open-subtitle">Waiting for player...</span>
                    </div>
                </div>
            `;
            playersList.appendChild(openLi);
        }

        if (data.settings) syncSettingsToUI(data.settings);
    });
}

window.scrollLobbyCarousel = (direction) => {
    const el = document.getElementById('lobbyPlayerList');
    if (el) {
        playSound('sfx-click');
        const scrollAmount = (el.clientWidth > 400 ? 240 : 190) * direction;
        el.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
};

window.scrollDashCarousel = (direction) => {
    const el = document.getElementById('dynamicDashboard');
    if (el) {
        playSound('sfx-click');
        const scrollAmount = 300 * direction;
        el.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
};

function setupLimitToggle(toggleId, inputIds) {
    const toggle = document.getElementById(toggleId);
    if (toggle) {
        const updateInputs = () => {
            inputIds.forEach(id => {
                const el = document.getElementById(id);
                if (el) {
                    el.disabled = !toggle.checked || !isHost;
                    el.style.opacity = toggle.checked ? '1' : '0.5';
                }
            });
        };
        toggle.addEventListener('change', updateInputs);
        updateInputs();
    }
}

setupLimitToggle('toggleCmdrBudget', ['settingBudget']);
setupLimitToggle('toggleDeckBudget', ['settingDeckBudget']);
setupLimitToggle('toggleRank', ['settingMin', 'settingMax']);

let autoSaveTimeout;
function autoSaveSettings() {
    if (!isHost || !currentRoom) return;
    updateSettingsVisibility();
    
    clearTimeout(autoSaveTimeout);
    autoSaveTimeout = setTimeout(async () => {
        const draftFormat = document.getElementById('settingDraftFormat')?.value || 'independent';
        const draftMode = document.getElementById('settingDraftMode')?.value || 'commander_draft';
        const isSetDraft = draftMode === 'set_draft';

        let draftSet = null;
        let draftSetName = null;

        if (isSetDraft) {
            const inputEl = document.getElementById('settingDraftSetInput');
            const resolved = resolveClientSet(inputEl ? inputEl.value : '');
            draftSet = resolved.code;
            draftSetName = resolved.name;
        }

        const limitCmdr = document.getElementById('toggleCmdrBudget') ? document.getElementById('toggleCmdrBudget').checked : true;
        const limitDeck = document.getElementById('toggleDeckBudget') ? document.getElementById('toggleDeckBudget').checked : true;
        const limitRank = document.getElementById('toggleRank') ? document.getElementById('toggleRank').checked : true;

        const bVal = document.getElementById('settingBudget')?.value;
        const b = !limitCmdr ? 0 : (bVal === '' || isNaN(parseFloat(bVal)) ? 10 : parseFloat(bVal));
        const c = document.getElementById('settingCurrency')?.value || 'eur';
        const dbVal = document.getElementById('settingDeckBudget')?.value;
        const dbudget = !limitDeck ? 0 : (dbVal === '' || isNaN(parseFloat(dbVal)) ? 50 : parseFloat(dbVal));
        const incCmdr = document.getElementById('settingIncludeCmdr')?.checked !== false;

        const minVal = document.getElementById('settingMin')?.value;
        const maxVal = document.getElementById('settingMax')?.value;
        const maxR = !limitRank ? 0 : (minVal === '' || isNaN(parseInt(minVal)) ? 1 : parseInt(minVal));
        const minR = !limitRank ? 0 : (maxVal === '' || isNaN(parseInt(maxVal)) ? 500 : parseInt(maxVal));
        const noPartner = document.getElementById('settingNoPartner')?.checked || false;
        const numOpts = Math.min(5, Math.max(1, parseInt(document.getElementById('settingNumOptions')?.value) || 3));
        const maxRr = Math.max(0, parseInt(document.getElementById('settingMaxRerolls')?.value) || 1);
        const selMode = document.getElementById('settingSelectionMode')?.value || 'both';
        const blind = document.getElementById('settingBlindDraft')?.checked || false;

        const maxBracket = parseInt(document.getElementById('settingMaxBracket')?.value) || 5;
        const snakePoolSize = Math.min(30, Math.max(2, parseInt(document.getElementById('settingSnakePoolSize')?.value) || 15));
        const customBannedCards = document.getElementById('settingCustomBannedCards')?.value?.trim() || '';
        const customAllowedCards = document.getElementById('settingCustomAllowedCards')?.value?.trim() || '';

        const updates = {
            draftMode: 'commander_draft',
            draftFormat: draftFormat,
            budget: b,
            currency: c,
            deckBudget: dbudget,
            includeCmdr: incCmdr,
            minRank: minR,
            maxRank: maxR,
            noPartner: noPartner,
            numOptions: numOpts,
            snakePoolSize: snakePoolSize,
            maxRerolls: maxRr,
            selectionMode: selMode,
            blindDraft: blind,
            maxBracket: maxBracket,
            customBannedCards: customBannedCards,
            customAllowedCards: customAllowedCards
        };

        await update(ref(db, `rooms/${currentRoom}/settings`), updates);
    }, 500);
}

document.querySelectorAll('#hostSettingsUI input, #hostSettingsUI select').forEach(el => {
    if (el.id === 'settingDiscordWebhook') return;
    el.addEventListener('change', autoSaveSettings);
    if (el.type === 'text' || el.type === 'number') {
        el.addEventListener('input', autoSaveSettings);
    }
});

document.getElementById('startDraftBtn').onclick = async () => {
    playSound('sfx-choose');
    const btn = document.getElementById('startDraftBtn');
    btn.disabled = true;
    btn.innerHTML = '<span class="mana-spinner"></span> Initializing...';

    const draftFormat = document.getElementById('settingDraftFormat')?.value || 'independent';
    const limitCmdr = document.getElementById('toggleCmdrBudget') ? document.getElementById('toggleCmdrBudget').checked : true;
    const limitDeck = document.getElementById('toggleDeckBudget') ? document.getElementById('toggleDeckBudget').checked : true;
    const limitRank = document.getElementById('toggleRank') ? document.getElementById('toggleRank').checked : true;

    const bVal = document.getElementById('settingBudget')?.value;
    const b = !limitCmdr ? 0 : (bVal === '' || isNaN(parseFloat(bVal)) ? 10 : parseFloat(bVal));
    const c = document.getElementById('settingCurrency')?.value || 'eur';
    const dbVal = document.getElementById('settingDeckBudget')?.value;
    const dbudget = !limitDeck ? 0 : (dbVal === '' || isNaN(parseFloat(dbVal)) ? 50 : parseFloat(dbVal));
    const incCmdr = document.getElementById('settingIncludeCmdr')?.checked !== false;

    const minVal = document.getElementById('settingMin')?.value;
    const maxVal = document.getElementById('settingMax')?.value;
    const maxR = !limitRank ? 0 : (minVal === '' || isNaN(parseInt(minVal)) ? 1 : parseInt(minVal));
    const minR = !limitRank ? 0 : (maxVal === '' || isNaN(parseInt(maxVal)) ? 500 : parseInt(maxVal));
    const noPartner = document.getElementById('settingNoPartner')?.checked || false; 
    const numOpts = Math.min(5, Math.max(1, parseInt(document.getElementById('settingNumOptions')?.value) || 3));
    const maxRr = Math.max(0, parseInt(document.getElementById('settingMaxRerolls')?.value) || 1);
    const selMode = document.getElementById('settingSelectionMode')?.value || 'both';
    const blind = document.getElementById('settingBlindDraft')?.checked || false;

    const maxBracket = parseInt(document.getElementById('settingMaxBracket')?.value) || 5;
    const snakePoolSize = Math.min(30, Math.max(2, parseInt(document.getElementById('settingSnakePoolSize')?.value) || 15));
    const webhookUrl = document.getElementById('settingDiscordWebhook') ? document.getElementById('settingDiscordWebhook').value.trim() : '';
    const customBannedCards = document.getElementById('settingCustomBannedCards')?.value?.trim() || '';
    const customAllowedCards = document.getElementById('settingCustomAllowedCards')?.value?.trim() || '';

    const settingsPayload = {
        draftMode: 'commander_draft',
        draftFormat: draftFormat,
        budget: b,
        currency: c,
        deckBudget: dbudget,
        includeCmdr: incCmdr,
        minRank: minR,
        maxRank: maxR,
        noPartner: noPartner,
        numOptions: numOpts,
        snakePoolSize: snakePoolSize,
        maxRerolls: maxRr,
        selectionMode: selMode,
        blindDraft: blind,
        maxBracket: maxBracket,
        customBannedCards: customBannedCards,
        customAllowedCards: customAllowedCards,
        status: 'rolling'
    };
    localStorage.setItem('hostDefaultSettings', JSON.stringify(settingsPayload));
    if (webhookUrl) {
        if (!/^https:\/\/discord\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(webhookUrl)) {
            showToast("Invalid Discord Webhook URL.", true);
            btn.disabled = false;
            btn.innerHTML = "Start Draft";
            return;
        }
        try {
            const setWebhookFn = httpsCallable(functions, 'hostSetWebhook');
            await setWebhookFn({ roomId: currentRoom, url: webhookUrl });
        } catch (whErr) {
            console.warn("Webhook save warning:", whErr);
        }
    } else if (document.getElementById('settingDiscordWebhook')) {
        try {
            const setWebhookFn = httpsCallable(functions, 'hostSetWebhook');
            await setWebhookFn({ roomId: currentRoom, url: null });
        } catch (_) {}
    }
    
    try {
        if (draftFormat !== 'independent') {
            const startDraftFn = httpsCallable(functions, 'hostStartInteractiveDraft');
            await startDraftFn({ roomId: currentRoom, settings: settingsPayload });
        } else {
            await update(ref(db, `rooms/${currentRoom}/settings`), settingsPayload);
        }
    } catch (e) {
        console.error("Draft Start Failed:", e);
        showToast("Failed to initialize draft: " + (e.message || e), true);
        btn.disabled = false;
        btn.innerHTML = "Start Draft";
        return;
    }
    
    btn.disabled = false;
    btn.innerHTML = "Start Draft";
};

// --- SCROLL INDICATOR LOGIC ---
function updateScrollIndicators(container, leftEl, rightEl) {
    if (!container || !leftEl || !rightEl) return;
    
    // If content fits (not scrollable), hide both
    if (container.scrollWidth <= container.clientWidth + 1) {
        leftEl.style.opacity = '0';
        rightEl.style.opacity = '0';
        return;
    }

    const tolerance = 5; // px buffer
    const showLeft = container.scrollLeft > tolerance;
    const showRight = container.scrollLeft < (container.scrollWidth - container.clientWidth - tolerance);
    
    leftEl.style.opacity = showLeft ? '0.7' : '0';
    rightEl.style.opacity = showRight ? '0.7' : '0';
}

function attachScrollListener(containerId, leftId, rightId) {
    const container = document.getElementById(containerId);
    const leftEl = document.getElementById(leftId);
    const rightEl = document.getElementById(rightId);
    if (container && leftEl && rightEl) {
        const handler = () => updateScrollIndicators(container, leftEl, rightEl);
        container.onscroll = handler; // Simple override is sufficient here
        
        // Use ResizeObserver to handle orientation changes/resizes
        if ('ResizeObserver' in window) {
            const ro = new ResizeObserver(handler);
            ro.observe(container);
        }

        setTimeout(handler, 100); // Initial check after layout
        setTimeout(handler, 500); // Secondary check for image loads
    }
}

function initDashboard() {
    window.establishPresence();
    switchView('view-dashboard');
    
    const dashRoomHeader = document.getElementById('dashRoomHeader');
    if (dashRoomHeader) {
        dashRoomHeader.innerHTML = `Playgroup: <span id="dashRoomCode" style="color:var(--arcane);">${escapeHtml(currentRoom)}</span>`;
        dashRoomHeader.title = "Click to copy invite link";
        dashRoomHeader.onclick = () => window.copyRoomCode();
        dashRoomHeader.style.cursor = 'pointer';
    } else {
        const dashCodeEl = document.getElementById('dashRoomCode');
        if (dashCodeEl) dashCodeEl.innerText = currentRoom;
    }

    const dashContainer = document.getElementById('dynamicDashboard');
    if (dashContainer) {
        delegateEvent(dashContainer, 'click', '[data-action]', (_event, target) => {
            const action = target.dataset.action;
            const pid = target.dataset.playerId;
            if (action === 'play-click') return playSound('sfx-click');
            if (action === 'ping-player' && pid) return window.pingPlayer(pid, target);
            if (action === 'open-player-view') return window.openPlayerView();
            if (action === 'refresh-my-price') return window.refreshMyDeckPrice();
            if (action === 'test-player-deck' && pid) return window.testPlayerDeckInPlaytester(pid);
            if (action === 'test-my-deck') return window.testMyDeckInPlaytester();
            if (action === 'lock-my-price') return window.lockMyDeckPrice();
            if (action === 'compare-my-deck') return window.compareMyDeckWithCollection();
            if (action === 'upgrade-my-deck') return window.upgradeMyDeckWithCollection();
            if (action === 'clear-player' && pid) return window.clearPlayer(pid);
            if (action === 'kick-player' && pid) return window.kickPlayer(pid);
        });
    }

    if(activeRoomListener) activeRoomListener();
    activeRoomListener = onValue(ref(db, `rooms/${currentRoom}`), (snap) => {
        const data = snap.val();
        
        if(!data || !data.players || !data.players[currentPlayerId]) {
            if(currentRoom) {
                onDisconnect(ref(db, `rooms/${currentRoom}/players/${currentPlayerId}/online`)).cancel().catch(() => {});
                clearSession(); currentRoom = null; isHost = false;
                switchView('view-landing'); showToast("You have been removed from the playgroup.", true);
                window.loadMyPlaygroups();
            }
            return;
        }

        const currentUid = auth.currentUser?.uid || null;
        isHost = Boolean(currentUid && data.hostUid === currentUid);

        if(data.settings.status === 'waiting' && document.getElementById('view-dashboard').classList.contains('active')) {
            initLobby(); return;
        }

        if (dashRoomHeader && data.settings.draftFormat !== 'independent') {
            const dashCodeEl = document.getElementById('dashRoomCode');
            if (dashCodeEl) dashCodeEl.innerHTML = `${escapeHtml(currentRoom)} <span style="font-size:1.2rem;" title="Lobby is locked during interactive drafts">🔒</span>`;
            dashRoomHeader.title = "Lobby locked during interactive draft";
            dashRoomHeader.onclick = () => showToast("Lobby locked. New players cannot join mid-draft.", true);
            dashRoomHeader.style.cursor = 'not-allowed';
        }

        const resetLobbyDropdownBtn = document.getElementById('resetLobbyDropdownBtn');
        if (resetLobbyDropdownBtn) resetLobbyDropdownBtn.style.display = isHost ? 'block' : 'none';

        const refreshAllDropdownBtn = document.getElementById('refreshAllDropdownBtn');
        if (refreshAllDropdownBtn) refreshAllDropdownBtn.style.display = isHost ? 'block' : 'none';

        const dropdown = document.getElementById('moreActionsDropdown');
        const existingBtn = document.getElementById('updateWebhookBtn');

        if (isHost && dropdown) {
            if (!existingBtn) {
                const webhookBtn = document.createElement('a');
                webhookBtn.href = '#';
                webhookBtn.id = 'updateWebhookBtn';
                webhookBtn.innerText = '⚙️ Update Webhook';
                webhookBtn.onclick = (e) => {
                    e.preventDefault();
                    dropdown.parentElement.classList.remove('show');
                    window.openWebhookModal();
                };
                dropdown.appendChild(webhookBtn);
            }
        } else if (existingBtn) { existingBtn.remove(); }

        const players = data.players || {};

        const dashHeaderCard = document.querySelector('#view-dashboard .dashboard-header-card');
        renderRoomStepper(dashHeaderCard, data);

        const cTime = getRoomCreationTime(data);
        const timeEl = document.getElementById('dashCreatedTime');
        if(timeEl) timeEl.innerText = cTime ? `Opened: ${new Date(cTime).toLocaleString()}` : "";

        // --- BATTLE INFO LOGIC ---
        const battleInfoEl = document.getElementById('battleInfoDisplay');
        const meetup = data.meetup;
        
        if (meetup) {
            const dateObj = new Date(meetup.date);
            const dateStr = dateObj.toLocaleDateString(undefined, {weekday:'long', month:'long', day:'numeric'});
            const timeStr = dateObj.toLocaleTimeString(undefined, {hour:'2-digit', minute:'2-digit'});

            const cantMakeIt = meetup.cantMakeIt || {};
            const isCantMakeIt = !!cantMakeIt[currentPlayerId];
            
            let cantMakeItHtml = '';
            const cantMakeItNames = Object.keys(cantMakeIt).filter(id => cantMakeIt[id]).map(id => players[id]?.name).filter(Boolean);
            if (cantMakeItNames.length > 0) {
                cantMakeItHtml = `<div style="margin-top: 10px; color: #ff9999; font-size: 0.9rem;"><strong>Can't make it:</strong> ${cantMakeItNames.map(sanitizeHTML).join(', ')}</div>`;
            }

            let hostControls = isHost ? `
                <div style="margin-top: 15px; display:flex; gap:10px; justify-content:center;">
                    <button id="declareWinnerBtn" class="select-btn" style="padding: 8px 15px; font-size: 0.9rem; flex:1;">🏆 Declare Winner</button>
                    <button id="cancelMeetupBtn" class="select-btn" style="padding: 8px 15px; font-size: 0.9rem; background-color: transparent; color: #ff4444; border: 1px solid #ff4444; flex:1;">Cancel Date</button>
                </div>
            ` : '';

            let calSyncHtml = `
                <div class="calendar-sync-row">
                    <a id="gcalSyncLink" href="${escapeHtml(safeHttpUrl(buildGoogleCalendarUrl(meetup, currentRoom), '#'))}" target="_blank" rel="noopener noreferrer" class="cal-sync-btn cal-google">📅 Google Calendar</a>
                    <button type="button" class="cal-sync-btn cal-ics" id="downloadIcsBtn">📥 Apple / Outlook (.ics)</button>
                </div>
            `;

            battleInfoEl.innerHTML = `
                <div class="battle-info">
                    <h3 style="color:var(--gold); font-family:Cinzel; margin:0 0 10px 0;">⚔️ BATTLE SCHEDULED ⚔️</h3>
                    <div style="font-size:1.1rem; color:white; margin-bottom:5px;"><strong>${escapeHtml(dateStr)} @ ${escapeHtml(timeStr)}</strong></div>
                    <div style="color:#ccc; margin-bottom:5px;">Format: <span style="color:var(--gold);">${escapeHtml(meetup.format)}</span></div>
                    <div style="color:#ccc;">Prize: <span style="color:#2ecc71;">${escapeHtml(meetup.prize)}</span></div>
                    ${calSyncHtml}
                    ${cantMakeItHtml}
                    <button id="toggleCantMakeItBtn" class="select-btn" style="margin-top: 15px; padding: 8px 15px; font-size: 0.9rem; background-color: ${isCantMakeIt ? '#444' : '#ff4444'}; border-color: ${isCantMakeIt ? '#666' : '#ff4444'};">
                        ${isCantMakeIt ? "I can make it now" : "I can no longer make it"}
                    </button>
                    ${hostControls}
                </div>
            `;
            document.getElementById('gcalSyncLink')?.addEventListener('click', () => playSound('sfx-click'));
            const icsBtn = document.getElementById('downloadIcsBtn');
            if (icsBtn) {
                icsBtn.onclick = () => {
                    playSound('sfx-click');
                    downloadIcsFile(meetup, currentRoom);
                    showToast("Downloaded .ics calendar invite!", false, 2500, true);
                };
            }
            document.getElementById('toggleCantMakeItBtn').onclick = async () => {
                playSound('sfx-click');
                await update(ref(db, `rooms/${currentRoom}/meetup/cantMakeIt`), { [currentPlayerId]: isCantMakeIt ? null : true });
            };
            if (isHost) {
                document.getElementById('declareWinnerBtn').onclick = () => window.openDeclareWinner();
                document.getElementById('cancelMeetupBtn').onclick = () => {
                    playSound('sfx-click');
                    showConfirm("Cancel Battle?", "Are you sure you want to cancel this scheduled battle and go back to finding a date?", async () => {
                        playSound('sfx-click');
                        await remove(ref(db, `rooms/${currentRoom}/meetup`));
                        showToast("Battle cancelled.");
                    });
                };
            }
        } else {
            battleInfoEl.innerHTML = '';
        }

        // Calculate if everyone is ready
        let allReady = false;
        let maxSalt = -1;
        let maxPrice = -1;
        const pValues = Object.values(players);
        if (pValues.length > 0) {
            const maxBudget = data.settings.deckBudget !== undefined ? parseFloat(data.settings.deckBudget) : 50;
            const maxBracket = data.settings.maxBracket !== undefined ? parseFloat(data.settings.maxBracket) : 0;
            allReady = pValues.every(p => {
                let checkPrice = p.lockedDeckPrice !== undefined ? p.lockedDeckPrice : (p.deckPrice || 0);
                let isUnderBudget = maxBudget === 0 || checkPrice <= maxBudget;
                let isUnderBracket = maxBracket === 0 || !p.deckBracket || p.deckBracket <= maxBracket;
                return p.deck && p.isLegal === true && isUnderBudget && isUnderBracket;
            });
            
            pValues.forEach(p => {
                if (p.deckSalt !== undefined && p.deckSalt !== null && !isNaN(p.deckSalt)) {
                    if (p.deckSalt > maxSalt) maxSalt = p.deckSalt;
                }
                if (p.deckPrice !== undefined && p.deckPrice !== null && !isNaN(p.deckPrice)) {
                    if (p.deckPrice > maxPrice) maxPrice = p.deckPrice;
                }
            });
        }

        window.latestRoomData = data;

        // Manage Host "Schedule" Button
        const actionsDiv = document.querySelector('.dashboard-action-ribbon') || document.querySelector('.dashboard-actions');
        let battleBtn = document.getElementById('scheduleBattleBtn');
        
        if (isHost && allReady && actionsDiv) {
            if (!battleBtn) {
                battleBtn = document.createElement('button');
                battleBtn.id = 'scheduleBattleBtn';
                battleBtn.className = 'action-chip';
                battleBtn.style.background = 'rgba(212, 168, 67, 0.16)';
                battleBtn.style.borderColor = 'var(--gold)';
                battleBtn.style.color = 'var(--gold)';
                battleBtn.innerHTML = meetup ? 'Update Battle' : '📅 Schedule Battle';
                battleBtn.onclick = () => window.openBattleSetup(meetup);
                actionsDiv.insertBefore(battleBtn, actionsDiv.firstChild); // Put it first
            } else {
                battleBtn.innerHTML = meetup ? 'Update Battle' : '📅 Schedule Battle';
            }
        } else if (battleBtn) {
            battleBtn.remove();
        }

        // Ensure main content areas are visible now that tabs are removed
        if (battleInfoEl) battleInfoEl.style.display = 'block';
        const dashEl = document.getElementById('dynamicDashboard');
        if (dashEl) dashEl.style.display = 'flex';
        // -------------------------

        const dash = document.getElementById('dynamicDashboard');
        let dashboardHtml = "";

        const isBlind = data.settings.blindDraft === true;
        const isRevealed = data.settings.revealed === true;
        const allLocked = isRevealed || (Object.values(players).length > 0 && Object.values(players).every(p => p.selected));
        const hasAnyBlindLock = Object.values(players).some(p => p.blindLocked || p.selected);

        let revealBtn = document.getElementById('revealBlindPicksBtn');
        if (isHost && isBlind && !allLocked && hasAnyBlindLock && actionsDiv) {
            if (!revealBtn) {
                revealBtn = document.createElement('button');
                revealBtn.id = 'revealBlindPicksBtn';
                revealBtn.className = 'action-chip';
                revealBtn.style.background = 'rgba(168, 85, 247, 0.2)';
                revealBtn.style.borderColor = '#a855f7';
                revealBtn.style.color = '#e9d5ff';
                revealBtn.textContent = '🎭 Reveal Blind Picks';
                revealBtn.onclick = async () => {
                    playSound('sfx-choose');
                    revealBtn.disabled = true;
                    try {
                        const revealFn = httpsCallable(functions, 'revealBlindPicks');
                        await revealFn({ roomId: currentRoom });
                        showToast("Blind Draft revealed!", false, 3000, true);
                    } catch (err) {
                        showToast("Failed to reveal blind picks: " + (err?.message || "Unknown error"), true);
                        revealBtn.disabled = false;
                    }
                };
                actionsDiv.insertBefore(revealBtn, actionsDiv.firstChild);
            }
        } else if (revealBtn) {
            revealBtn.remove();
        }
        const activeDraft = data.activeDraft;
        const history = data.history || {};
        const winCounts = {};
        Object.values(history).forEach(h => {
            if (h.winnerId) winCounts[h.winnerId] = (winCounts[h.winnerId] || 0) + 1;
        });

        const burnLogBtn = document.getElementById('burnLogBtn');
        if (burnLogBtn) {
            if (activeDraft && activeDraft.format === 'burn_draft' && activeDraft.burnLog) {
                burnLogBtn.style.display = 'inline-block';
            } else {
                burnLogBtn.style.display = 'none';
            }
        }

        // Smart Sort: Action Required First -> Host -> Alphabetical
        const getStatusWeight = (p) => {
            if (!p.selected) return 0; // Drafting / Waiting
            if (!p.deck) return 1; // Commander Chosen
            let maxBudget = data.settings.deckBudget !== undefined ? parseFloat(data.settings.deckBudget) : 50;
            let maxBracket = data.settings.maxBracket !== undefined ? parseFloat(data.settings.maxBracket) : 0;
            let checkPrice = p.lockedDeckPrice !== undefined ? p.lockedDeckPrice : (p.deckPrice || 0);
            let isUnderBudget = maxBudget === 0 || checkPrice <= maxBudget;
            let isUnderBracket = maxBracket === 0 || !p.deckBracket || p.deckBracket <= maxBracket;
            let isReady = p.isLegal === true && isUnderBudget && isUnderBracket;
            return isReady ? 3 : 2; // Ready (3) vs Deck Sealed (2)
        };

        const sortedIds = Object.keys(players).sort((a,b) => {
            const weightA = getStatusWeight(players[a]);
            const weightB = getStatusWeight(players[b]);
            if (weightA !== weightB) return weightA - weightB;
            if (players[a].isHost !== players[b].isHost) return players[a].isHost ? -1 : 1;
            return (players[a].name || "").localeCompare(players[b].name || "");
        });

        sortedIds.forEach(id => {
            const pData = players[id];
            const safeName = escapeHtml(pData.name);
            const safeSelected = pData.selected ? escapeHtml(pData.selected) : null;
            const hasPicked = Boolean(pData.selected || pData.blindLocked);
            
            let statusHtml = `<span class="status-badge status-waiting">Waiting...</span>`;
            if (pData.deck) {
                let maxBudget = data.settings.deckBudget !== undefined ? parseFloat(data.settings.deckBudget) : 50;
                let maxBracket = data.settings.maxBracket !== undefined ? parseFloat(data.settings.maxBracket) : 0;
                let isLegal = pData.isLegal === true;
                let checkPrice = pData.lockedDeckPrice !== undefined ? pData.lockedDeckPrice : (pData.deckPrice || 0);
                let isUnderBudget = maxBudget === 0 || checkPrice <= maxBudget;
                let isUnderBracket = maxBracket === 0 || !pData.deckBracket || pData.deckBracket <= maxBracket;

                if (isLegal && isUnderBudget && isUnderBracket) {
                    statusHtml = `<span class="status-badge status-sealed" style="background:var(--gold); color:black; border-color:white; box-shadow:0 0 10px var(--gold);">Ready for Battle!</span>`;
                } else if (!isUnderBracket && pData.deckBracket) {
                    statusHtml = `<span class="status-badge" style="background:rgba(255, 68, 68, 0.2); color:#ff6666; border:1px solid #ff4444;">Over Power Bracket (${Number(pData.deckBracket)} > ${maxBracket})</span>`;
                } else {
                    statusHtml = `<span class="status-badge status-sealed">Deck Sealed</span>`;
                }
            }
            else if (pData.selected) statusHtml = `<span class="status-badge status-chosen">Commander Chosen</span>`;
            else if (pData.blindLocked) statusHtml = `<span class="status-badge status-chosen">🔒 Blind Pick Locked</span>`;
            else if (activeDraft) statusHtml = `<span class="status-badge status-drafting">Drafting...</span>`;
            else if (pData.generated) statusHtml = `<span class="status-badge status-drafting">Drafting...</span>`;

            const safeAvatarUrl = safeHttpUrl(pData.avatar, '');
            let avatarImg = safeAvatarUrl ? `<img src="${escapeHtml(safeAvatarUrl)}" style="width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--gold); object-fit: cover;">` : '';
            let hostIcon = pData.isHost ? `<span title="Host" style="margin-left:6px; font-size:1.1rem;">👑</span>` : '';
            let trophies = winCounts[id] ? `<span title="${winCounts[id]} Wins" style="margin-left:4px; font-size:1rem;">${'🏆'.repeat(winCounts[id])}</span>` : '';
            let guestTag = pData.uid ? '' : `<span style="color:#888; font-size:0.75rem; font-family:'Segoe UI'; font-weight:normal; margin-left:6px;">(Guest)</span>`;
            
            let isSaltiest = pData.deckSalt !== undefined && pData.deckSalt !== null && !isNaN(pData.deckSalt) && pData.deckSalt === maxSalt && maxSalt > 0;
            let isMostExpensive = pData.deckPrice !== undefined && pData.deckPrice !== null && !isNaN(pData.deckPrice) && pData.deckPrice === maxPrice && maxPrice > 0;
            
            let highlightClass = '';
            if (isSaltiest && isMostExpensive) highlightClass = 'saltiest-and-expensive-deck';
            else if (isSaltiest) highlightClass = 'saltiest-deck';
            else if (isMostExpensive) highlightClass = 'most-expensive-deck';

            let presenceDot = `<span class="presence-dot ${pData.online ? 'presence-online' : 'presence-offline'}" title="${pData.online ? 'Online' : 'Offline'}"></span>`;
            let html = `<div class="card ${highlightClass}"><div style="display:flex; align-items:center; justify-content:center; gap:10px; margin-bottom:10px;">${avatarImg}<h3 style="margin:0; display:flex; align-items:center;">${presenceDot}${safeName}${hostIcon}${trophies}${guestTag}</h3></div>${statusHtml}`;

            // --- DRAFT TAB CONTENT ---
            let draftInfoHtml = `<div class="card-draft-info">`;

            if (id !== currentPlayerId) {
                let maxB = data.settings.deckBudget !== undefined ? parseFloat(data.settings.deckBudget) : 50;
                let cPrice = pData.lockedDeckPrice !== undefined ? pData.lockedDeckPrice : (pData.deckPrice || 0);
                let pReady = pData.deck && pData.isLegal === true && (maxB === 0 || cPrice <= maxB);
                
                if (!pReady) {
                    const today = new Date().toISOString().split('T')[0];
                    const hasBeenPingedToday = data.pings && data.pings[id] && data.pings[id][today];
                    
                    if (!hasBeenPingedToday) {
                        html += `<button type="button" class="auth-sm-btn ping-btn" style="position:absolute; top:12px; right:12px; color:var(--gold); border-color:var(--gold); padding: 2px 6px; font-size: 1rem; background: rgba(0,0,0,0.5); z-index:10;" data-action="ping-player" data-player-id="${escapeHtml(id)}" title="Ping to hurry up!">🔔</button>`;
                    }
                }
            }

            if (id === currentPlayerId && !hasPicked) {
                let btnText = "Begin Rolling";
                if (activeDraft) btnText = "Enter Draft";
                else if (pData.generated) btnText = "Resume Rolling";
                draftInfoHtml += `<br><button type="button" class="select-btn" style="margin-top: 10px; margin-bottom: 5px; width: 100%; font-size: 0.9rem;" data-action="open-player-view">${btnText}</button>`;
            }

            if (hasPicked) {
                const hideInfo = (isBlind && !allLocked && id !== currentPlayerId) || !safeSelected;

                if (hideInfo) {
                    draftInfoHtml += `<p style="margin: 15px 0 5px 0; font-family:'Cinzel'; color:#aaa;"><strong>${id === currentPlayerId ? '🔒 Locked (Blind Draft)' : '???'}</strong></p>`;
                    draftInfoHtml += `<div class="skeleton-wrapper"><img src="card_back.webp" class="commander-img" loading="lazy" style="filter: brightness(0.7);"></div>`;
                } else {
                    draftInfoHtml += `<p style="margin: 15px 0 5px 0; font-family:'Cinzel'; color:white;"><strong>${safeSelected}</strong></p>`;
                    if (pData.display_rank) draftInfoHtml += `<p style="margin: 0 0 10px 0; font-size: 0.9rem; color: #d4af37; font-weight:bold;">EDHREC Rank: #${Number(pData.display_rank)}</p>`;
                    
                    const edhrecSlug = String(pData.selected || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
                    const edhrecLink = safeHttpUrl(`https://edhrec.com/commanders/${edhrecSlug}`, 'https://edhrec.com');
                    const safeCmdrImg = safeHttpUrl(pData.image, 'card_back.webp', { allowRelative: true });
                    
                    draftInfoHtml += `<a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" data-action="play-click" title="View on EDHREC"><div class="skeleton-wrapper"><img src="${escapeHtml(safeCmdrImg)}" class="commander-img" loading="lazy"></div></a>`;
                }
            }
            draftInfoHtml += `</div>`;
            html += draftInfoHtml;

            // --- ARMORY TAB CONTENT ---
            let armoryInfoHtml = `<div class="card-armory-info">`;
            
            if (hasPicked && !pData.deck) {
                armoryInfoHtml += `<div style="background: rgba(0,0,0,0.5); border: 1px dashed #444; border-radius: 6px; padding: 15px; margin-top: 15px;">
                    <p style="margin: 0; font-size: 0.9rem; color: #aaa; text-align: center;">Brewing in progress...</p>
                </div>`;
            }

            if (pData.deck) {
                const hideInfo = isBlind && !allLocked && id !== currentPlayerId;
                
                if (pData.deckPrice !== undefined) {
                    let maxBudget = data.settings.deckBudget !== undefined ? parseFloat(data.settings.deckBudget) : 50;
                    let maxBracket = data.settings.maxBracket !== undefined ? parseFloat(data.settings.maxBracket) : 0;
                    let currSym = data.settings.currency === 'eur' ? '€' : '$';
                    let checkPrice = pData.lockedDeckPrice !== undefined ? pData.lockedDeckPrice : (pData.deckPrice || 0);
                    let isOver = maxBudget !== 0 && checkPrice > maxBudget;
                    let priceColor = isOver ? "#ff4444" : "#2ecc71";
                    let check = isOver ? "❌ Over Budget" : "✅ OK";

                    let cmdrLogic = data.settings.includeCmdr !== false ? "Includes Commander cost." : "Excludes Commander cost.";
                    let tooltipLogic = `Excludes Basic Lands and Side/Maybeboards. ${cmdrLogic}`;

                    let isSizeLegal = (pData.deckSize >= 98 && pData.deckSize <= 101) || (pData.isLegal && !pData.deckSize);
                    let isOverBracket = maxBracket > 0 && pData.deckBracket && pData.deckBracket > maxBracket;
                    let isDeckLegal = isSizeLegal && !isOverBracket;
                    let legalIcon = isDeckLegal ? "✅" : "⚠️";
                    let legalText = !isSizeLegal ? `Illegal (${pData.deckSize || '?'} Cards)` : (isOverBracket ? `Illegal (Bracket ${pData.deckBracket} > Max ${maxBracket})` : `Legal (100 Cards)`);
                    
                    let saltHtml = '';
                    if (pData.deckSalt !== undefined && pData.deckSalt !== null && !isNaN(pData.deckSalt)) {
                        if (isSaltiest) {
                            saltHtml = `<p style="margin: 5px 0 0 0; font-size: 0.9rem; color: #39ff14; font-weight:bold; text-shadow: 0 0 8px rgba(57,255,20,0.5);">☣️ Saltiest: ${Number(pData.deckSalt).toFixed(2)}</p>`;
                        } else {
                            saltHtml = `<p style="margin: 5px 0 0 0; font-size: 0.85rem; color: #ccc;">🧂 Salt Score: ${Number(pData.deckSalt).toFixed(2)}</p>`;
                        }
                    } else if (id === currentPlayerId) {
                        saltHtml = `<p style="margin: 5px 0 0 0; font-size: 0.85rem; color: #aaa;">🧂 Salt Score: <span style="cursor:pointer; color:#d4af37; text-decoration:underline;" data-action="refresh-my-price">Refresh to calculate</span></p>`;
                    } else {
                        saltHtml = `<p style="margin: 5px 0 0 0; font-size: 0.85rem; color: #aaa;">🧂 Salt Score: N/A (Needs refresh)</p>`;
                    }

                    if (pData.deckBracket !== undefined && pData.deckBracket !== null) {
                        const isOverB = maxBracket > 0 && pData.deckBracket > maxBracket;
                        const bracketColor = isOverB ? "#ff4444" : "var(--gold)";
                        saltHtml += `<p style="margin: 2px 0 0 0; font-size: 0.85rem; color: ${bracketColor}; font-weight: 600;">Power Bracket: ${Number(pData.deckBracket)} ${maxBracket > 0 ? `(Limit: ${maxBracket})` : ''}</p>`;
                        if (isOverB) {
                            saltHtml += `<p style="margin: 2px 0 0 0; font-size: 0.82rem; font-weight:bold; color: #ff6666;">❌ Over Power Bracket Limit</p>`;
                        }
                    }

                    let lockedHtml = '';
                    if (pData.lockedDeckPrice !== undefined) {
                        lockedHtml = `<p style="margin: 5px 0 0 0; font-size: 0.95rem; color: #d4af37; font-weight:bold;">🔒 Locked Price: ${currSym}${pData.lockedDeckPrice.toFixed(2)}</p>`;
                    }

                    armoryInfoHtml += `
                        <div style="background: #000; border: 1px solid #333; border-radius: 6px; padding: 10px; margin-top: 15px;">
                            <div style="margin: 0; font-size: 0.9rem; color: #aaa; display: flex; align-items: center; justify-content: center; gap: 5px;">
                                Deck Total
                                <div class="tooltip" style="width: 14px; height: 14px; font-size: 10px; line-height: 12px; cursor: help;">?
                                    <span class="tooltiptext">${tooltipLogic}</span>
                                </div>
                            </div>
                            <p style="margin: 5px 0 0 0; font-size: 1.1rem; color: ${(maxBudget !== 0 && pData.deckPrice > maxBudget) ? '#ff4444' : '#2ecc71'}; font-weight:bold;">${isMostExpensive ? '💎 Highest:' : 'Current:'} ${currSym}${pData.deckPrice.toFixed(2)}</p>
                            ${lockedHtml}
                            <p style="margin: 5px 0 0 0; font-size: 0.85rem; font-weight:bold; color: ${priceColor};">${check} ${maxBudget === 0 ? '(No Limit)' : `(Limit: ${currSym}${maxBudget})`}</p>
                            <p style="margin: 5px 0 0 0; font-size: 0.85rem; color: #ccc;">${legalIcon} ${legalText}</p>
                            ${saltHtml}
                        </div>
                    `;
                } else {
                    armoryInfoHtml += `<p style="margin: 15px 0 5px 0; font-size: 0.9rem; color: #aaa;">Deck Price: Calculating...</p>`;
                }

                if (hideInfo) {
                    armoryInfoHtml += `<p style="margin: 10px 0 0 0; font-size: 0.82rem; color: #888; font-style: italic;">🔒 Deck URL Hidden (Blind Draft)</p>`;
                } else {
                    const safeDeckHref = safeHttpUrl(pData.deck, '');
                    armoryInfoHtml += `<div style="display:flex; align-items:center; justify-content:center; gap:10px; margin-top:10px;">`;
                    if (safeDeckHref) {
                        armoryInfoHtml += `<a href="${escapeHtml(safeDeckHref)}" target="_blank" rel="noopener noreferrer" class="cd-card-deck-link" data-action="play-click">View Decklist ↗</a>`;
                    } else {
                        armoryInfoHtml += `<span style="font-size: 0.85rem; color:#888;">Invalid Deck URL</span>`;
                    }
                    armoryInfoHtml += `</div>`;
                }
            }
            
            if (id === currentPlayerId && hasPicked) {
                armoryInfoHtml += `<div class="cd-card-action-stack">`;
                armoryInfoHtml += `<button type="button" class="select-btn cd-card-primary-btn" data-action="open-player-view">${pData.deck ? 'Update Deck Link' : 'Submit Deck Link'}</button>`;
                if (pData.deck) {
                    armoryInfoHtml += `
                        <details class="cd-card-tools-drawer">
                            <summary class="cd-card-tools-summary">
                                <span>Deck Tools</span>
                                <span class="cd-drawer-chevron" aria-hidden="true">▾</span>
                            </summary>
                            <div class="cd-card-tools-grid">
                                <button type="button" class="secondary-btn cd-tool-mini-btn" data-action="refresh-my-price">🔄 Refresh Price</button>
                                <button type="button" class="secondary-btn cd-tool-mini-btn" data-action="lock-my-price">🔒 Lock Price</button>
                                <button type="button" class="secondary-btn cd-tool-mini-btn" data-action="compare-my-deck">📦 Compare Binder</button>
                                <button type="button" class="secondary-btn cd-tool-mini-btn" data-action="upgrade-my-deck">✨ AI Upgrades</button>
                            </div>
                        </details>
                    `;
                }
                armoryInfoHtml += `</div>`;
            }
            armoryInfoHtml += `</div>`;
            html += armoryInfoHtml;

            if (isHost) {
                html += `
                    <details class="cd-host-tools-drawer">
                        <summary class="cd-host-tools-summary">
                            <span>Host Controls</span>
                            <span class="cd-drawer-chevron" aria-hidden="true">▾</span>
                        </summary>
                        <div class="cd-host-tools-row">
                            <button type="button" class="host-action-btn clear" data-action="clear-player" data-player-id="${escapeHtml(id)}">Wipe Pick</button>
                            ${id !== currentPlayerId ? `<button type="button" class="host-action-btn kick" data-action="kick-player" data-player-id="${escapeHtml(id)}">Kick Player</button>` : ''}
                        </div>
                    </details>
                `;
            }

            html += `</div>`; dashboardHtml += html;
        });
        dash.innerHTML = dashboardHtml;
        dash.querySelectorAll('.skeleton-wrapper img').forEach((img) => {
            if (img.complete) img.parentElement?.classList.add('loaded');
            else img.addEventListener('load', () => img.parentElement?.classList.add('loaded'), { once: true });
        });
        attachScrollListener('dynamicDashboard', 'dash-scroll-left', 'dash-scroll-right');
    });
}

const bootInviteCode = extractInviteRoomCode();
if (bootInviteCode) {
    const codeInput = document.getElementById('roomCodeInput');
    if (codeInput) {
        codeInput.value = bootInviteCode;
    }
}

// Auto-redirect to cached lobby disabled: users stay on the 'What do you want to do' portal hub by default.

/**
 * Makes a horizontal element draggable for scrolling.
 * @param {HTMLElement} slider The element to make draggable.
 */
function makeDraggable(slider) {
    if (!slider) return;

    // Disable custom mouse drag on touch devices to prevent interference with native vertical scrolling
    if ('ontouchstart' in window || navigator.maxTouchPoints > 0) return;

    let isDown = false;
    let startX;
    let scrollLeft;
    let isDragging = false;

    slider.addEventListener('mousedown', (e) => {
        // Don't drag on interactive elements like buttons, links, etc.
        if (e.target.closest('button, a, input, select, .tooltip')) {
            return;
        }
        // Only allow dragging if the content is actually scrollable.
        if (slider.scrollWidth <= slider.clientWidth) {
            return;
        }
        isDown = true;
        slider.style.scrollSnapType = 'none'; // Disable snap to prevent fighting during drag
        startX = e.pageX - slider.offsetLeft;
        scrollLeft = slider.scrollLeft;
        isDragging = false;
    });

    slider.addEventListener('mousemove', (e) => {
        if (!isDown) return;

        // A small movement threshold to differentiate between a click and a drag.
        if (!isDragging && Math.abs(e.pageX - (startX + slider.offsetLeft)) > 5) {
            isDragging = true;
            slider.classList.add('active-drag');
        }

        if (isDragging) {
            e.preventDefault();
            const x = e.pageX - slider.offsetLeft;
            const walk = (x - startX) * 2; // Multiplier for faster scrolling
            slider.scrollLeft = scrollLeft - walk;
        }
    });

    const stopDragging = () => {
        isDown = false;
        slider.style.scrollSnapType = ''; // Restore snap
        slider.classList.remove('active-drag');
        setTimeout(() => { isDragging = false; }, 50); // Small delay to prevent subsequent click events
    };

    slider.addEventListener('mouseup', stopDragging);
    slider.addEventListener('mouseleave', stopDragging);

    // Prevent click events on children (like links) after a drag has occurred.
    slider.addEventListener('click', (e) => { if (isDragging) { e.preventDefault(); e.stopPropagation(); } }, true);
}

// Make the dashboard draggable
makeDraggable(document.getElementById('dynamicDashboard'));

const utils = { playSound, showToast, showConfirm, sanitizeHTML, switchView, getRoomCreationTime, clearSession, attachScrollListener, getArchives, getColorBadges };
const state = {
    get currentRoom() { return currentRoom; },
    set currentRoom(v) { currentRoom = v; },
    get currentPlayerId() { return currentPlayerId; },
    set currentPlayerId(v) { currentPlayerId = v; },
    get currentPlayerName() { return currentPlayerName; },
    set currentPlayerName(v) { currentPlayerName = v; },
    get currentPlayerAvatar() { return currentPlayerAvatar; },
    set currentPlayerAvatar(v) { currentPlayerAvatar = v; },
    get isHost() { return isHost; },
    set isHost(v) { isHost = v; },
    get activeRoomListener() { return activeRoomListener; },
    set activeRoomListener(v) { activeRoomListener = v; },
    get activePlayerListener() { return activePlayerListener; },
    set activePlayerListener(v) { activePlayerListener = v; },
    get activeUserProfileListener() { return activeUserProfileListener; },
    set activeUserProfileListener(v) { activeUserProfileListener = v; }
};

window.isExplicitSignOut = false;
initAdminModule(utils);
initHubModule(utils, state, { initDashboard, initLobby });
initCalendarModule(utils, state);
import('./deck-builder-view.js?v=12.18').then(module => module.initDeckBuilderModule(utils, state));
import('./command-center-extras.js?v=12.18').then(module => module.initCommandCenterExtras(utils, state));
initAuthModule(utils, state);
initProfileModule(utils, state);
initDeckActionsModule(utils, state);
initRoomActionsModule(utils, state);
initPlayerViewModule(utils, state);
initCardInspector();
initWarRoom(db, state, utils);

window.boosterUtils = utils;
initBoosterSimulatorModule(utils, state);
initBoosterDraftModule(utils, state);

// Resolve initial route from URL (hash, collection tab, draft, or simulator)
handleRouteFromUrl(false);

// Setup booster simulator interactive listeners
const boosterOpenBtn = document.getElementById('boosterOpenBtn');
if (boosterOpenBtn) {
    boosterOpenBtn.addEventListener('click', () => {
        crackBoosterProduct(utils);
    });
}

const boosterMarketSelect = document.getElementById('boosterMarketSelect');
if (boosterMarketSelect) {
    boosterMarketSelect.addEventListener('change', () => {
        updateMarketAndCostDisplay();
    });
}

const boosterSetInput = document.getElementById('boosterSetInput');
if (boosterSetInput) {
    boosterSetInput.addEventListener('change', () => updateMarketAndCostDisplay());
    boosterSetInput.addEventListener('input', () => updateMarketAndCostDisplay());
}

const modePack = document.getElementById('boosterModePack');
const modeBox = document.getElementById('boosterModeBox');
if (modePack && modeBox) {
    modePack.addEventListener('change', () => updateMarketAndCostDisplay());
    modeBox.addEventListener('change', () => updateMarketAndCostDisplay());
}

const editionPlay = document.getElementById('boosterEditionPlay');
const editionCollector = document.getElementById('boosterEditionCollector');
if (editionPlay && editionCollector) {
    editionPlay.addEventListener('change', () => updateMarketAndCostDisplay());
    editionCollector.addEventListener('change', () => updateMarketAndCostDisplay());
}

const boosterCostInput = document.getElementById('boosterCostInput');
if (boosterCostInput) {
    boosterCostInput.addEventListener('input', () => {
        if (window.onBoosterCostChange) window.onBoosterCostChange();
    });
}

// Quick set chips
document.querySelectorAll('.quick-set-chip').forEach(chip => {
    chip.addEventListener('click', () => {
        document.querySelectorAll('.quick-set-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        const setCode = chip.dataset.set;
        const setObj = (window.scryfallSets || []).find(s => s.code.toLowerCase() === setCode);
        if (boosterSetInput) {
            boosterSetInput.value = setObj ? `${setObj.name} (${setObj.code.toUpperCase()})` : setCode.toUpperCase();
        }
        updateMarketAndCostDisplay();
    });
});

// Sort buttons
document.querySelectorAll('.booster-sort-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        setSortMode(btn.dataset.sort);
    });
});

// Filter chips
document.querySelectorAll('.booster-filter-chip').forEach(chip => {
    chip.addEventListener('click', () => {
        setFilterMode(chip.dataset.filter);
    });
});

window.triggerWarRoomModal = async () => {
    playSound('sfx-click');
    if (!currentRoom) return;
    try {
        const snap = await get(ref(db, `rooms/${currentRoom}`));
        const roomData = snap.val();
        if (roomData) {
            openWarRoom(roomData, state, utils);
        } else {
            showToast("Could not load playgroup details.", true);
        }
    } catch(e) {
        showToast("Error opening War Room: " + e.message, true);
    }
};

window.testLobbyDiscordWebhook = async () => {
    playSound('sfx-click');
    const input = document.getElementById('settingDiscordWebhook');
    const url = input ? input.value.trim() : '';
    if (!url) return showToast("Please enter a Discord Webhook URL first.", true);
    
    showToast("Sending test Discord webhook notification...", false, 0);
    try {
        await testDiscordWebhook(url, currentRoom);
        showToast("✅ Discord test message sent successfully!", false, 3000, true);
    } catch (e) {
        showToast("❌ Discord test failed: " + e.message, true);
    }
};

// --- PWA SERVICE WORKER REGISTRATION ---
if ('serviceWorker' in navigator) {
    let swRefreshing = false;
    let hadPreviousController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadPreviousController) {
            hadPreviousController = true;
            return;
        }
        if (!swRefreshing) {
            swRefreshing = true;
            console.log('🔄 New service worker activated, reloading for latest updates...');
            window.location.reload();
        }
    });

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/service-worker.js')
            .then(registration => {
                registration.update();
                console.log('ServiceWorker registered & checked for update.');
            }, err => {
                console.log('ServiceWorker registration failed: ', err);
            });
    });
}

// --- PWA INSTALL LOGIC ---
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
    // Prevent the mini-infobar from appearing on mobile automatically
    e.preventDefault();
    // Stash the event so it can be triggered later.
    deferredPrompt = e;
    // Update UI to notify the user they can install the PWA
    const installBtn = document.getElementById('installPwaBtn');
    if (installBtn) installBtn.style.display = 'block';
});

const installBtn = document.getElementById('installPwaBtn');
if (installBtn) {
    installBtn.addEventListener('click', async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') {
                installBtn.style.display = 'none'; // Hide button once installed
            }
            deferredPrompt = null;
        }
    });
}

// Silently pre-fetch the heavy Archives JSON and preload a pool of images for smooth Quick Rolls
setTimeout(async () => { 
    try {
        const archives = await getArchives();
        if (archives && archives.length > 0) {
            window.preloadedRollCards = [];
            for (let i = 0; i < 25; i++) {
                const c = archives[Math.floor(Math.random() * archives.length)];
                const imgUrl = c.image_uris?.normal || (c.card_faces && c.card_faces[0].image_uris?.normal) || c.image1;
                if (imgUrl) {
                    const img = new Image();
                    img.src = imgUrl;
                    window.preloadedRollCards.push(c);
                }
            }
        }
    } catch(e) {}
}, 3000);