// Booster Pack & Booster Box Simulator Module
// Real-time market pricing (TCGplayer USD, Cardmarket EUR, MTGO TIX)
// Realistic pack collation, foils, showcase variants, and profit/loss analytics

import { escapeHtml, safeHttpUrl, delegateEvent } from './security-utils.js?v=12.6';

let setCache = new Map(); // setCode -> { cards, rarities, info }
let currentSimulation = null;
let currentSortMode = 'price-desc'; // 'price-desc', 'price-asc', 'rarity', 'pack'
let currentFilter = 'all'; // 'all', 'hits', 'mythic', 'rare', 'foil'

export function initBoosterSimulatorModule(utils, state) {
    window.openBoosterSimulator = (defaultSet = 'dsk') => {
        if (utils.playSound) utils.playSound('sfx-click');
        utils.switchView('view-booster-simulator');
        setupSimulatorUI(defaultSet, utils);
    };

    // Global listener for hash-based navigation
    if (window.location.hash === '#view-booster-simulator' || window.location.hash === '#booster-simulator') {
        setTimeout(() => window.openBoosterSimulator(), 100);
    }
}

// Magic: The Gathering Booster Era Classifier:
// 1. 'draft_era': Sets released prior to Zendikar Rising (before 2020-09-25).
//    Only Draft Boosters existed (15 cards, 36 packs/box).
// 2. 'set_era': Sets from Zendikar Rising (2020-09-25) through The Lost Caverns of Ixalan (up to 2024-02-08).
//    Both Draft Boosters AND Set Boosters existed!
//    User preference: Use Draft Boosters for Draft, and Set Boosters for Booster Simulator.
// 3. 'play_era': Sets from Murders at Karlov Manor onwards (2024-02-09+).
//    Draft and Set boosters merged into Play Boosters (14 cards, 36 packs/box).

export const KNOWN_SET_BOOSTER_SETS = new Set([
    'znr', 'khm', 'stx', 'mh2', 'afr', 'mid', 'vow', 'neo', 'snc', 
    'clb', 'dmu', 'bro', 'one', 'mom', 'mat', 'ltr', 'cmm', 'woe', 'lci'
]);

export function getSetBoosterEra(setObjOrCode) {
    let code = '';
    let releasedAt = '';

    if (typeof setObjOrCode === 'string') {
        code = setObjOrCode.toLowerCase().trim();
        const sets = (typeof window !== 'undefined' && Array.isArray(window.scryfallSets)) ? window.scryfallSets : [];
        const found = sets.find(s => s.code.toLowerCase() === code);
        if (found) releasedAt = found.released_at || '';
    } else if (setObjOrCode && typeof setObjOrCode === 'object') {
        code = (setObjOrCode.code || '').toLowerCase().trim();
        releasedAt = setObjOrCode.released_at || '';
    }

    if (KNOWN_SET_BOOSTER_SETS.has(code)) {
        return 'set_era';
    }

    if (releasedAt) {
        if (releasedAt < '2020-09-25') return 'draft_era';
        if (releasedAt < '2024-02-09') return 'set_era';
        return 'play_era';
    }

    // Modern Play Booster sets default fallback
    const modernPlaySets = new Set(['mkm', 'otj', 'big', 'mh3', 'acr', 'blb', 'dsk', 'fdn', 'dft', 'tdm']);
    if (modernPlaySets.has(code)) return 'play_era';

    return 'draft_era';
}

// Curated pool of iconic cards from "The List" for Set Boosters
export const THE_LIST_CARDS = [
    { name: "Sensei's Divining Top", rarity: 'rare', mana_cost: '{1}', type_line: 'Artifact', prices: { usd: '28.50', eur: '24.00', tix: '2.50' }, image: 'https://cards.scryfall.io/normal/front/9/0/90113886-11da-4a9b-a551-70f872bdb870.jpg' },
    { name: "Vampiric Tutor", rarity: 'mythic', mana_cost: '{B}', type_line: 'Instant', prices: { usd: '42.00', eur: '36.50', tix: '4.80' }, image: 'https://cards.scryfall.io/normal/front/1/8/18bd5048-b3bb-47df-bc70-9bba302e6396.jpg' },
    { name: "Cavern of Souls", rarity: 'mythic', mana_cost: '', type_line: 'Land', prices: { usd: '38.00', eur: '32.00', tix: '3.20' }, image: 'https://cards.scryfall.io/normal/front/4/d/4da529f0-c8d8-4bdd-8707-499e282ecb02.jpg' },
    { name: "Kozilek, Butcher of Truth", rarity: 'mythic', mana_cost: '{10}', type_line: 'Legendary Creature — Eldrazi', prices: { usd: '55.00', eur: '48.00', tix: '6.00' }, image: 'https://cards.scryfall.io/normal/front/d/2/d27cf7b7-7982-46bd-a559-7789c0e74bae.jpg' },
    { name: "Dark Depths", rarity: 'mythic', mana_cost: '', type_line: 'Legendary Snow Land', prices: { usd: '12.50', eur: '10.50', tix: '1.20' }, image: 'https://cards.scryfall.io/normal/front/0/0/00cb170d-4522-4c86-879e-c881c6d3000a.jpg' },
    { name: "Snapcaster Mage", rarity: 'mythic', mana_cost: '{1}{U}', type_line: 'Creature — Human Wizard', prices: { usd: '18.00', eur: '15.00', tix: '1.80' }, image: 'https://cards.scryfall.io/normal/front/7/e/7e41765e-43fe-461d-baeb-ee30d13d2d93.jpg' },
    { name: "Craterhoof Behemoth", rarity: 'mythic', mana_cost: '{5}{G}{G}{G}', type_line: 'Creature — Beast', prices: { usd: '34.00', eur: '29.00', tix: '3.50' }, image: 'https://cards.scryfall.io/normal/front/4/4/44874ce8-a534-4722-a7c8-afbc03771283.jpg' },
    { name: "Smothering Tithe", rarity: 'rare', mana_cost: '{3}{W}', type_line: 'Enchantment', prices: { usd: '22.00', eur: '19.50', tix: '2.40' }, image: 'https://cards.scryfall.io/normal/front/f/2/f25a4bbe-2af0-4d4a-95d4-d52c5937743a.jpg' },
    { name: "Rhystic Study", rarity: 'rare', mana_cost: '{2}{U}', type_line: 'Enchantment', prices: { usd: '44.00', eur: '38.00', tix: '5.10' }, image: 'https://cards.scryfall.io/normal/front/d/6/d6914dba-0d27-4055-ac34-b3ebf5802221.jpg' },
    { name: "Phyrexian Altar", rarity: 'rare', mana_cost: '{3}', type_line: 'Artifact', prices: { usd: '26.00', eur: '22.00', tix: '2.80' }, image: 'https://cards.scryfall.io/normal/front/3/c/3c7680f8-e377-4822-96cb-32c632736292.jpg' },
    { name: "Dockside Extortionist", rarity: 'rare', mana_cost: '{1}{R}', type_line: 'Creature — Goblin Pirate', prices: { usd: '85.00', eur: '72.00', tix: '9.00' }, image: 'https://cards.scryfall.io/normal/front/5/7/571bc9eb-8d13-4008-86b5-2e348a326d58.jpg' },
    { name: "Doubling Season", rarity: 'mythic', mana_cost: '{4}{G}', type_line: 'Enchantment', prices: { usd: '46.00', eur: '39.00', tix: '4.50' }, image: 'https://cards.scryfall.io/normal/front/8/6/8676d164-c76e-402b-a649-6ded3f549b6e.jpg' },
    { name: "Anointed Procession", rarity: 'rare', mana_cost: '{3}{W}', type_line: 'Enchantment', prices: { usd: '52.00', eur: '44.00', tix: '5.20' }, image: 'https://cards.scryfall.io/normal/front/9/a/9a52c265-6920-4929-ba0a-70da08df01f1.jpg' },
    { name: "Bolas's Citadel", rarity: 'rare', mana_cost: '{3}{B}{B}{B}', type_line: 'Legendary Artifact', prices: { usd: '8.50', eur: '7.00', tix: '0.90' }, image: 'https://cards.scryfall.io/normal/front/d/2/d2124603-d20e-40eb-97f0-a66323397ac2.jpg' },
    { name: "Demonic Tutor", rarity: 'rare', mana_cost: '{1}{B}', type_line: 'Sorcery', prices: { usd: '40.00', eur: '35.00', tix: '4.00' }, image: 'https://cards.scryfall.io/normal/front/3/b/3bdbc231-5316-4abd-9d8d-d87cff2c9847.jpg' },
    { name: "Esper Sentinel", rarity: 'rare', mana_cost: '{W}', type_line: 'Artifact Creature — Human Soldier', prices: { usd: '36.00', eur: '30.00', tix: '3.60' }, image: 'https://cards.scryfall.io/normal/front/f/3/f3537373-de0b-42dd-beaf-5fb8c0d16567.jpg' },
    { name: "Ancient Tomb", rarity: 'rare', mana_cost: '', type_line: 'Land', prices: { usd: '78.00', eur: '65.00', tix: '8.00' }, image: 'https://cards.scryfall.io/normal/front/b/d/bd3d4b4b-cf31-4f89-8140-9650edb03c7b.jpg' },
    { name: "Cyclonic Rift", rarity: 'rare', mana_cost: '{1}{U}', type_line: 'Instant', prices: { usd: '35.00', eur: '31.00', tix: '3.80' }, image: 'https://cards.scryfall.io/normal/front/f/5/f58d7c49-04fa-4d1d-8c11-9a706ec28fb4.jpg' },
    { name: "Lightning Greaves", rarity: 'uncommon', mana_cost: '{2}', type_line: 'Artifact — Equipment', prices: { usd: '7.50', eur: '6.20', tix: '0.80' }, image: 'https://cards.scryfall.io/normal/front/8/d/8d43c228-5cf1-43ed-9459-994f71a4f07e.jpg' }
];

function pickListCard(setData) {
    if (THE_LIST_CARDS.length === 0) return null;
    const card = THE_LIST_CARDS[Math.floor(Math.random() * THE_LIST_CARDS.length)];
    return {
        id: `list_${card.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
        name: card.name,
        mana_cost: card.mana_cost,
        type_line: card.type_line,
        rarity: card.rarity,
        set: 'plist',
        image_uris: { normal: card.image, large: card.image },
        prices: card.prices,
        isListCard: true
    };
}

// Preset benchmark market prices for MTG sets
function getEstimatedMarketPrices(setObj, isBox, market = 'usd', packEdition = 'play') {
    const code = (setObj?.code || '').toLowerCase();
    const type = setObj?.set_type || 'expansion';
    const isCollector = packEdition === 'collector';
    const isSet = packEdition === 'set';
    const isDraft = packEdition === 'draft';
    
    // Check if modern horizons or masters
    const isHorizons = code.startsWith('mh') || code === 'ltr' || code === 'inr';
    const isMasters = type === 'masters' || code === '2x2' || code === '2xm' || code === 'cmm' || code === 'uma' || code === 'ema';
    
    let defaultPackUsd = 4.99;
    let defaultBoxUsd = 139.99;
    let packsPerBox = 36;

    if (isCollector) {
        packsPerBox = 12; // Collector boxes always contain 12 packs
        if (isHorizons || isMasters) {
            defaultPackUsd = 39.99;
            defaultBoxUsd = 399.99;
        } else {
            defaultPackUsd = 24.99;
            defaultBoxUsd = 269.99;
        }
    } else if (isSet) {
        // Set Booster Boxes historically contain 30 packs
        packsPerBox = 30;
        if (isMasters || isHorizons) {
            defaultPackUsd = 11.99;
            defaultBoxUsd = 269.99;
        } else {
            defaultPackUsd = 4.99;
            defaultBoxUsd = 129.99;
        }
    } else if (isDraft) {
        // Draft Booster Boxes contain 36 packs
        packsPerBox = 36;
        if (isMasters) {
            defaultPackUsd = 10.99;
            defaultBoxUsd = 249.99;
            packsPerBox = 24;
        } else if (isHorizons) {
            defaultPackUsd = 7.99;
            defaultBoxUsd = 239.99;
        } else {
            defaultPackUsd = 4.25;
            defaultBoxUsd = 124.99;
        }
    } else {
        // Play Boosters (36 packs)
        if (isMasters) {
            defaultPackUsd = 11.99;
            defaultBoxUsd = 279.99;
            packsPerBox = 24;
        } else if (isHorizons) {
            defaultPackUsd = 8.99;
            defaultBoxUsd = 249.99;
            packsPerBox = 36;
        } else if (type === 'commander' || code === 'cmr' || code === 'clb') {
            defaultPackUsd = 5.99;
            defaultBoxUsd = 149.99;
            packsPerBox = 24;
        }
    }

    // Convert to target currency
    let packPrice = defaultPackUsd;
    let boxPrice = defaultBoxUsd;

    if (market === 'eur') {
        packPrice = +(defaultPackUsd * 0.92).toFixed(2);
        boxPrice = +(defaultBoxUsd * 0.92).toFixed(2);
    } else if (market === 'tix') {
        packPrice = +(defaultPackUsd * 0.85).toFixed(2);
        boxPrice = +(defaultBoxUsd * 0.82).toFixed(2);
    }

    return {
        packCost: packPrice,
        boxCost: boxPrice,
        packsPerBox: packsPerBox,
        currentCost: isBox ? boxPrice : packPrice
    };
}

function getCurrencySymbol(market) {
    if (market === 'eur') return '€';
    if (market === 'tix') return 'TIX ';
    return '$';
}

export function formatCurrency(amount, market) {
    const symbol = getCurrencySymbol(market);
    return `${symbol}${Number(amount || 0).toFixed(2)}`;
}

// Known companion Commander sets associated with main booster releases
export const COMPANION_COMMANDER_SETS = {
    'hob': 'hoc',
    'ltr': 'ltc',
    'woe': 'woc',
    'otj': 'otc',
    'mkm': 'mkc',
    'lci': 'lcc',
    'blb': 'blc',
    'dsk': 'dsc',
    'fdn': 'fdc',
    'mh3': 'm3c',
    'one': 'onc',
    'bro': 'brc',
    'dmu': 'dmc',
    'mom': 'moc',
    'snc': 'ncc',
    'neo': 'nec',
    'vow': 'voc',
    'mid': 'mic',
    'afr': 'afc',
    'khm': 'khc',
    'znr': 'znc',
    'iko': 'c20',
    'stx': 'c21',
    'tdm': 'tdc',
    'dft': 'drc'
};

export function getCompanionCommanderSetCode(parentSetCode) {
    const code = (parentSetCode || '').toLowerCase().trim();
    if (!code) return null;
    if (COMPANION_COMMANDER_SETS[code]) return COMPANION_COMMANDER_SETS[code];

    if (typeof window !== 'undefined' && Array.isArray(window.scryfallSets)) {
        const found = window.scryfallSets.find(s => 
            s.parent_set_code === code && 
            (s.set_type === 'commander' || s.set_type === 'eternal' || s.code.endsWith('c')) &&
            !['token', 'memorabilia', 'minigame', 'alchemy'].includes(s.set_type)
        );
        if (found) return found.code.toLowerCase();
    }
    return null;
}

// Fetch all booster-eligible cards and variants from Scryfall
export async function fetchSetBoosterCards(setCode) {
    const code = setCode.toLowerCase();
    if (setCache.has(code)) {
        return setCache.get(code);
    }

    // First try: query is:booster with unique=prints for full variant coverage
    let cards = [];
    let queryUrl = `https://api.scryfall.com/cards/search?q=set%3A${code}+is%3Abooster&unique=prints`;

    // Concurrently fetch companion Commander set if one exists (e.g. HOB -> HOC, LTR -> LTC, BLB -> BLC)
    const companionCode = getCompanionCommanderSetCode(code);
    let companionFetchPromise = null;
    if (companionCode) {
        companionFetchPromise = fetch(`https://api.scryfall.com/cards/search?q=set%3A${companionCode}&unique=prints`, {
            headers: { 'Accept': 'application/json', 'User-Agent': 'CommanderChallenge/1.0' }
        }).then(r => r.ok ? r.json() : null).catch(() => null);
    }

    try {
        let res = await fetch(queryUrl, { headers: { 'Accept': 'application/json', 'User-Agent': 'CommanderChallenge/1.0' } });
        if (!res.ok) {
            // Fallback to all prints of set if is:booster isn't indexed
            queryUrl = `https://api.scryfall.com/cards/search?q=set%3A${code}&unique=prints`;
            res = await fetch(queryUrl, { headers: { 'Accept': 'application/json', 'User-Agent': 'CommanderChallenge/1.0' } });
        }

        if (res.ok) {
            let json = await res.json();
            cards.push(...(json.data || []));

            // Follow pagination if needed (usually 1-3 pages for a full set)
            let pagesFetched = 1;
            while (json.has_more && json.next_page && pagesFetched < 4) {
                const nextRes = await fetch(json.next_page, { headers: { 'Accept': 'application/json', 'User-Agent': 'CommanderChallenge/1.0' } });
                if (!nextRes.ok) break;
                json = await nextRes.json();
                cards.push(...(json.data || []));
                pagesFetched++;
            }
        }
    } catch (err) {
        console.error("Failed to fetch booster cards for", setCode, err);
    }

    if (cards.length === 0) {
        throw new Error(`Could not load cards for set "${setCode.toUpperCase()}". Check your internet connection or try another set.`);
    }

    // Resolve companion commander cards
    let companionCards = [];
    if (companionFetchPromise) {
        const cJson = await companionFetchPromise;
        if (cJson && Array.isArray(cJson.data)) {
            companionCards = cJson.data;
        }
    }

    // Identify ultra-chase cards (serialized, headliner, gleaming gold, neon ink, textured, confetti)
    // These have < 1% pull rates in real life and should not inflate standard rarity pools
    const isUltraChase = (c) => {
        const promo = c.promo_types || [];
        return promo.includes('headliner') || promo.includes('serialized') || promo.includes('gleaminggold') || 
               promo.includes('neonink') || promo.includes('textured') || promo.includes('confetti') || promo.includes('raisedfoil');
    };

    const uniqueCommons = new Map();
    const uniqueUncommons = new Map();
    const uniqueRares = new Map();
    const uniqueMythics = new Map();
    const basics = [];
    const showcases = [];
    const ultraChase = [];

    cards.forEach(card => {
        const typeLine = (card.type_line || '').toLowerCase();
        const isBasicLand = typeLine.includes('basic land');

        if (isBasicLand) {
            basics.push(card);
            return;
        }

        if (isUltraChase(card)) {
            ultraChase.push(card);
            return;
        }

        const isShowcase = (card.frame_effects && (card.frame_effects.includes('showcase') || card.frame_effects.includes('inverted'))) ||
                            (card.promo_types && card.promo_types.includes('boosterfun')) ||
                            (card.border_color === 'borderless');

        if (isShowcase) {
            showcases.push(card);
        }

        // Clean unique base print sheets (preferring standard non-showcase frame for base slots)
        if (card.rarity === 'mythic') {
            if (!uniqueMythics.has(card.name) || (!isShowcase && uniqueMythics.get(card.name).border_color === 'borderless')) {
                uniqueMythics.set(card.name, card);
            }
        } else if (card.rarity === 'rare') {
            if (!uniqueRares.has(card.name) || (!isShowcase && uniqueRares.get(card.name).border_color === 'borderless')) {
                uniqueRares.set(card.name, card);
            }
        } else if (card.rarity === 'uncommon') {
            if (!uniqueUncommons.has(card.name)) uniqueUncommons.set(card.name, card);
        } else {
            if (!uniqueCommons.has(card.name)) uniqueCommons.set(card.name, card);
        }
    });

    const commons = Array.from(uniqueCommons.values());
    const uncommons = Array.from(uniqueUncommons.values());
    const rares = Array.from(uniqueRares.values());
    const mythics = Array.from(uniqueMythics.values());
    const commanderRareMythics = companionCards.filter(c => c.rarity === 'rare' || c.rarity === 'mythic');

    const setPayload = {
        code,
        companionCode: companionCode || null,
        totalCards: cards.length,
        commons: commons.length > 0 ? commons : cards,
        uncommons: uncommons.length > 0 ? uncommons : cards,
        rares: rares.length > 0 ? rares : cards,
        mythics: mythics.length > 0 ? mythics : (rares.length > 0 ? rares : cards),
        basics: basics.length > 0 ? basics : commons,
        showcases: showcases,
        ultraChase: ultraChase,
        commanderCards: companionCards,
        commanderRareMythics: commanderRareMythics
    };

    setCache.set(code, setPayload);
    return setPayload;
}

// Retrieve basic land printings for a given set code (with Scryfall fallback)
export async function getSetBasicLands(setCode) {
    const code = (setCode || '').toLowerCase().trim();
    if (!code) return null;

    if (setCache.has(code)) {
        const payload = setCache.get(code);
        if (payload && payload.basics && payload.basics.length > 0) {
            const map = { Plains: [], Island: [], Swamp: [], Mountain: [], Forest: [] };
            payload.basics.forEach(card => {
                const name = card.name;
                if (map[name]) {
                    map[name].push({
                        set: (card.set || code).toUpperCase(),
                        collector_number: card.collector_number
                    });
                }
            });
            if (Object.values(map).some(arr => arr.length > 0)) {
                return map;
            }
        }
    }

    // Try fetching basics from Scryfall if not in cache
    try {
        const res = await fetch(`https://api.scryfall.com/cards/search?q=set%3A${encodeURIComponent(code)}+t%3Abasic&unique=prints`);
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.data) && data.data.length > 0) {
                const map = { Plains: [], Island: [], Swamp: [], Mountain: [], Forest: [] };
                data.data.forEach(card => {
                    const name = card.name;
                    if (map[name]) {
                        map[name].push({
                            set: (card.set || code).toUpperCase(),
                            collector_number: card.collector_number
                        });
                    }
                });
                return map;
            }
        }
    } catch (e) {
        console.warn(`Could not fetch basic lands for ${code}:`, e);
    }
    return null;
}

// Smart Collation Helper: strictly prevents duplicate card names in a single pack,
// and models authentic physical print-sheet collation across a booster box
function pickCollatedCard(pool, usedNamesInPack, boxHistory = null, allowBoxReroll = true) {
    if (!pool || pool.length === 0) return null;

    // Strict in-pack deduplication
    let candidates = pool.filter(c => !usedNamesInPack.has(c.name));
    if (candidates.length === 0) {
        // Fallback only if the entire pool is already used in this pack
        candidates = pool;
    }

    // Box-level print sheet collation:
    // Physical sheets distribute cards so duplicate mythics/rares across 12-36 packs are rare.
    // If a card was already pulled in earlier packs of this box, 85% chance to reroll to an unseen card.
    if (boxHistory && allowBoxReroll) {
        const unseenInBox = candidates.filter(c => (boxHistory.get(c.name) || 0) === 0);
        if (unseenInBox.length > 0 && Math.random() < 0.85) {
            candidates = unseenInBox;
        }
    }

    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    if (chosen) {
        usedNamesInPack.add(chosen.name);
        if (boxHistory) {
            boxHistory.set(chosen.name, (boxHistory.get(chosen.name) || 0) + 1);
        }
    }
    return chosen;
}

// Generate authentic Draft Booster pack (Classic 15 cards for limited drafting)
// 10 Commons, 3 Uncommons, 1 Rare/Mythic, 1 Basic Land, ~25% chance of foil replacing 1 common
export function generateDraftBoosterPack(setData, packNumber = 1, boxHistory = null) {
    const packCards = [];
    const usedNamesInPack = new Set();
    const hasDoubleRare = ['2x2', '2xm'].includes(setData.code);

    // 1. Rare / Mythic Rare Slot (approx 1 in 7.4 packs is Mythic: ~13.5%)
    const isMythic = Math.random() < 0.135;
    const rarePool = isMythic ? setData.mythics : setData.rares;
    let rareCard = pickCollatedCard(rarePool, usedNamesInPack, boxHistory, true);

    // Showcase/alternate frame upgrade chance
    if (Math.random() < 0.15 && setData.showcases?.length > 0 && rareCard) {
        const matchingShowcase = setData.showcases.find(s => s.name === rareCard.name);
        if (matchingShowcase) rareCard = matchingShowcase;
    }
    const rarePackCard = rareCard ? createPackCard(rareCard, false, packNumber, rareCard.rarity === 'mythic' ? 'Mythic Rare' : 'Rare') : null;

    // Double Masters has a 2nd guaranteed Rare/Mythic
    let rarePackCard2 = null;
    if (hasDoubleRare) {
        const isMythic2 = Math.random() < 0.135;
        const rareCard2 = pickCollatedCard(isMythic2 ? setData.mythics : setData.rares, usedNamesInPack, boxHistory, true);
        if (rareCard2) rarePackCard2 = createPackCard(rareCard2, false, packNumber, 'Bonus Rare');
    }

    // 2. 3 Uncommons (unique in pack)
    const uncommons = [];
    for (let i = 0; i < 3; i++) {
        const u = pickCollatedCard(setData.uncommons, usedNamesInPack, boxHistory, false);
        if (u) uncommons.push(createPackCard(u, false, packNumber, 'Uncommon'));
    }

    // 3. Foil replacement: in ~25% of authentic draft boosters, a foil card of any rarity replaces a common
    const hasFoil = Math.random() < 0.25;
    let foilCard = null;
    if (hasFoil) {
        const fRoll = Math.random();
        let foilPool = setData.commons;
        if (fRoll < 0.70) foilPool = setData.commons;
        else if (fRoll < 0.90) foilPool = setData.uncommons;
        else if (fRoll < 0.98) foilPool = setData.rares;
        else foilPool = setData.mythics;

        const f = pickCollatedCard(foilPool, usedNamesInPack, boxHistory, true);
        if (f) foilCard = createPackCard(f, true, packNumber, 'Traditional Foil');
    }

    // 4. Commons: 10 commons (or 9 if foil replaced one)
    const numCommons = foilCard ? 9 : 10;
    const commons = [];
    for (let i = 0; i < numCommons; i++) {
        const c = pickCollatedCard(setData.commons, usedNamesInPack, boxHistory, false);
        if (c) commons.push(createPackCard(c, false, packNumber, 'Common'));
    }

    // 5. Basic Land slot (15% foil chance)
    let landPackCard = null;
    if (setData.basics && setData.basics.length > 0) {
        const landCard = setData.basics[Math.floor(Math.random() * setData.basics.length)];
        const landFoil = Math.random() < 0.15;
        landPackCard = createPackCard(landCard, landFoil, packNumber, landFoil ? 'Foil Land' : 'Basic Land');
    }

    // Combine in authentic MTG physical collation order:
    packCards.push(...commons);
    packCards.push(...uncommons);
    if (rarePackCard) packCards.push(rarePackCard);
    if (rarePackCard2) packCards.push(rarePackCard2);
    if (foilCard) packCards.push(foilCard);
    if (landPackCard) packCards.push(landPackCard);

    return packCards;
}

// Generate authentic Set Booster pack (Designed for maximum opening excitement: 1-4 Rares/Mythics, Art Card & The List chance)
export function generateSetBoosterPack(setData, packNumber = 1, boxHistory = null) {
    const packCards = [];
    const usedNamesInPack = new Set();

    // 1. Art Card (Slot 1) - 5% chance of gold-stamped artist signature
    const artPool = (setData.rares?.length > 0) ? [...setData.mythics, ...setData.rares] : setData.commons;
    if (artPool.length > 0) {
        const artSource = artPool[Math.floor(Math.random() * artPool.length)];
        const isSignature = Math.random() < 0.05;
        const artCardObj = {
            id: `art_${artSource.id}`,
            name: `${artSource.name} (Art Card)`,
            rarity: 'special',
            type_line: 'Art Card',
            border_color: 'borderless',
            image_uris: artSource.image_uris || (artSource.card_faces ? artSource.card_faces[0].image_uris : null),
            prices: { usd: isSignature ? '5.00' : '1.50', eur: isSignature ? '4.50' : '1.20', tix: '0.01' },
            isArtCard: true,
            isSignatureArt: isSignature
        };
        packCards.push(createPackCard(artCardObj, isSignature, packNumber, isSignature ? 'Signature Gold Foil Art Card' : 'Art Card'));
    }

    // 2. Basic Land slot (Slot 2) - 20% foil chance, often full art
    if (setData.basics && setData.basics.length > 0) {
        const landCard = setData.basics[Math.floor(Math.random() * setData.basics.length)];
        const landFoil = Math.random() < 0.20;
        packCards.push(createPackCard(landCard, landFoil, packNumber, landFoil ? 'Foil Land' : 'Basic Land'));
    }

    // 3. Connected Commons & Uncommons (Slots 3-8: 6 cards total)
    for (let i = 0; i < 4; i++) {
        const c = pickCollatedCard(setData.commons, usedNamesInPack, boxHistory, false);
        if (c) packCards.push(createPackCard(c, false, packNumber, 'Common'));
    }
    for (let i = 0; i < 2; i++) {
        const u = pickCollatedCard(setData.uncommons, usedNamesInPack, boxHistory, false);
        if (u) packCards.push(createPackCard(u, false, packNumber, 'Uncommon'));
    }

    // 4. "Head-Turner" Showcase / Alt Frame Card (Slot 9)
    const showcaseCommonUnc = setData.showcases?.filter(c => c.rarity === 'common' || c.rarity === 'uncommon') || [];
    let headTurner = null;
    if (showcaseCommonUnc.length > 0 && Math.random() < 0.70) {
        headTurner = pickCollatedCard(showcaseCommonUnc, usedNamesInPack, boxHistory, false);
    }
    if (!headTurner) {
        headTurner = pickCollatedCard(setData.uncommons, usedNamesInPack, boxHistory, false);
    }
    if (headTurner) {
        packCards.push(createPackCard(headTurner, false, packNumber, 'Showcase Head-Turner'));
    }

    // 5. Wildcard Slots 1 & 2 (Slots 10 & 11) - 2 Wildcards of ANY rarity!
    for (let w = 1; w <= 2; w++) {
        const wRoll = Math.random();
        let wPool = setData.commons;
        let wTag = `Wildcard ${w}`;

        if (setData.commanderRareMythics?.length > 0 && wRoll < 0.10) {
            wPool = setData.commanderRareMythics;
            wTag = 'Commander Hit';
        } else if (wRoll < 0.48) {
            wPool = setData.commons;
            wTag = 'Wildcard Common';
        } else if (wRoll < 0.80) {
            wPool = setData.uncommons;
            wTag = 'Wildcard Uncommon';
        } else if (wRoll < 0.96) {
            wPool = setData.rares;
            wTag = 'Wildcard Rare Hit';
        } else {
            wPool = setData.mythics;
            wTag = 'Wildcard Mythic Hit';
        }

        const wCard = pickCollatedCard(wPool, usedNamesInPack, boxHistory, true);
        if (wCard) {
            const isWFoil = Math.random() < 0.25;
            packCards.push(createPackCard(wCard, isWFoil, packNumber, isWFoil ? `Foil ${wTag}` : wTag));
        }
    }

    // 6. Main Guaranteed Rare / Mythic Slot (Slot 12) - ~14.3% Mythic
    const isMythic = Math.random() < 0.143;
    const rarePool = isMythic ? setData.mythics : setData.rares;
    let mainRare = pickCollatedCard(rarePool, usedNamesInPack, boxHistory, true);
    if (Math.random() < 0.20 && setData.showcases?.length > 0 && mainRare) {
        const match = setData.showcases.find(s => s.name === mainRare.name);
        if (match) mainRare = match;
    }
    if (mainRare) {
        packCards.push(createPackCard(mainRare, false, packNumber, mainRare.rarity === 'mythic' ? 'Set Mythic Hit' : 'Set Rare Hit'));
    }

    // 7. Guaranteed Traditional Foil of Any Rarity (Slot 13)
    const foilRoll = Math.random();
    let foilPool = setData.commons;
    let foilTag = 'Traditional Foil Common';
    if (foilRoll < 0.60) {
        foilPool = setData.commons;
        foilTag = 'Traditional Foil Common';
    } else if (foilRoll < 0.85) {
        foilPool = setData.uncommons;
        foilTag = 'Traditional Foil Uncommon';
    } else if (foilRoll < 0.97) {
        foilPool = setData.rares;
        foilTag = 'Foil Rare Hit';
    } else {
        foilPool = setData.mythics;
        foilTag = 'Foil Mythic Hit';
    }
    const foilCard = pickCollatedCard(foilPool, usedNamesInPack, boxHistory, true);
    if (foilCard) {
        packCards.push(createPackCard(foilCard, true, packNumber, foilTag));
    }

    // 8. The List or Token Slot (Slot 14) - 25% chance of a card from "The List"!
    const isTheList = Math.random() < 0.25;
    if (isTheList) {
        const listCard = pickListCard(setData);
        if (listCard) {
            packCards.push(createPackCard(listCard, false, packNumber, 'The List (Planeswalker Stamp)'));
        }
    }

    return packCards;
}

// Generate authentic Play Booster pack (Modern unified formula MKM onwards: 14 cards)
export function generatePlayBoosterPack(setData, packNumber = 1, boxHistory = null) {
    const packCards = [];
    const usedNamesInPack = new Set();
    const isMasters = setData.code.startsWith('mh') || ['2x2', '2xm', 'cmm', 'uma', 'ema'].includes(setData.code);
    const hasDoubleRare = ['2x2', '2xm'].includes(setData.code);

    // 1. Commons (6 regular commons, unique in pack)
    for (let i = 0; i < 6; i++) {
        const c = pickCollatedCard(setData.commons, usedNamesInPack, boxHistory, false);
        if (c) packCards.push(createPackCard(c, false, packNumber));
    }

    // 2. Slot 7: 7th common or bonus sheet showcase
    const bonusRoll = Math.random();
    if (bonusRoll < 0.05 && setData.showcases.length > 0) {
        const showcaseCard = pickCollatedCard(setData.showcases, usedNamesInPack, boxHistory, false);
        if (showcaseCard) packCards.push(createPackCard(showcaseCard, false, packNumber, 'Showcase'));
    } else {
        const c = pickCollatedCard(setData.commons, usedNamesInPack, boxHistory, false);
        if (c) packCards.push(createPackCard(c, false, packNumber));
    }

    // 3. Uncommons (3 uncommons, unique in pack)
    for (let i = 0; i < 3; i++) {
        const u = pickCollatedCard(setData.uncommons, usedNamesInPack, boxHistory, false);
        if (u) packCards.push(createPackCard(u, false, packNumber));
    }

    // 4. Rare / Mythic Rare Slot (1 in 7 packs is Mythic: ~14.3%)
    const isMythic = Math.random() < 0.143;
    const rarePool = isMythic ? setData.mythics : setData.rares;
    let rareCard = pickCollatedCard(rarePool, usedNamesInPack, boxHistory, true);

    // Chance of showcase / borderless variant upgrade
    if (Math.random() < 0.18 && setData.showcases.length > 0 && rareCard) {
        const matchingShowcase = setData.showcases.find(s => s.name === rareCard.name);
        if (matchingShowcase) {
            rareCard = matchingShowcase;
        }
    }
    if (rareCard) {
        packCards.push(createPackCard(rareCard, false, packNumber, rareCard.rarity === 'mythic' ? 'Mythic Hit' : 'Rare Hit'));
    }

    // Double Masters has 2nd guaranteed Rare/Mythic
    if (hasDoubleRare) {
        const isMythic2 = Math.random() < 0.143;
        const rareCard2 = pickCollatedCard(isMythic2 ? setData.mythics : setData.rares, usedNamesInPack, boxHistory, true);
        if (rareCard2) {
            packCards.push(createPackCard(rareCard2, false, packNumber, 'Bonus Rare Hit'));
        }
    }

    // 5. Wildcard Slot (any rarity, realistic weighting)
    const wildcardRoll = Math.random();
    let wildcardPool = setData.commons;
    let wildcardTag = 'Wildcard';

    // In modern Play Boosters, ~8% chance for Wildcard slot to pull from adjacent Commander set (e.g. HOB pulls HOC)
    if (setData.commanderRareMythics?.length > 0 && wildcardRoll < 0.08) {
        wildcardPool = setData.commanderRareMythics;
        wildcardTag = 'Commander Hit';
    } else if (wildcardRoll < 0.40) {
        wildcardPool = setData.commons;
    } else if (wildcardRoll < 0.75) {
        wildcardPool = setData.uncommons;
    } else if (wildcardRoll < 0.95) {
        wildcardPool = setData.rares;
    } else {
        wildcardPool = setData.mythics;
    }

    const wildcardCard = pickCollatedCard(wildcardPool, usedNamesInPack, boxHistory, true);
    if (wildcardCard) {
        packCards.push(createPackCard(wildcardCard, Math.random() < 0.25, packNumber, wildcardTag));
    }

    // 6. Traditional Foil Slot (guaranteed 1 foil in Play Boosters / modern packs)
    const foilRoll = Math.random();
    let foilPool = setData.commons;
    if (foilRoll < 0.65) foilPool = setData.commons;
    else if (foilRoll < 0.90) foilPool = setData.uncommons;
    else if (foilRoll < 0.98) foilPool = setData.rares;
    else foilPool = setData.mythics;

    const foilCard = pickCollatedCard(foilPool, usedNamesInPack, boxHistory, true);
    if (foilCard) {
        packCards.push(createPackCard(foilCard, true, packNumber, 'Traditional Foil'));
    }

    // 7. Basic Land Slot (with 20% foil chance)
    if (setData.basics.length > 0) {
        const landCard = setData.basics[Math.floor(Math.random() * setData.basics.length)];
        const landFoil = Math.random() < 0.20;
        packCards.push(createPackCard(landCard, landFoil, packNumber, landFoil ? 'Foil Land' : 'Basic Land'));
    }

    return packCards;
}

// Context-aware Booster Pack Generator Router
// Automatically routes to Draft, Set, Play, or Collector boosters based on set era and context
export function generateBoosterPack(setData, packNumber = 1, boxHistory = null, context = 'simulator', forcedEdition = null) {
    if (forcedEdition === 'collector') {
        return generateCollectorBoosterPack(setData, packNumber, boxHistory);
    }
    if (forcedEdition === 'set') {
        return generateSetBoosterPack(setData, packNumber, boxHistory);
    }
    if (forcedEdition === 'draft') {
        return generateDraftBoosterPack(setData, packNumber, boxHistory);
    }
    if (forcedEdition === 'play') {
        return generatePlayBoosterPack(setData, packNumber, boxHistory);
    }

    const era = getSetBoosterEra(setData.code);
    if (context === 'draft') {
        // If Draft boosters existed (Draft era or Set era), strictly use Draft Boosters!
        return (era === 'play_era') 
            ? generatePlayBoosterPack(setData, packNumber, boxHistory)
            : generateDraftBoosterPack(setData, packNumber, boxHistory);
    }

    // Booster Simulator context: Use Set Boosters whenever they existed, Draft Boosters for pre-ZNR, Play Boosters for modern
    if (era === 'set_era') {
        return generateSetBoosterPack(setData, packNumber, boxHistory);
    } else if (era === 'draft_era') {
        return generateDraftBoosterPack(setData, packNumber, boxHistory);
    } else {
        return generatePlayBoosterPack(setData, packNumber, boxHistory);
    }
}

// Generate authentic Collector Booster pack (15 cards, high foil & showcase density)
export function generateCollectorBoosterPack(setData, packNumber = 1, boxHistory = null) {
    const packCards = [];
    const usedNamesInPack = new Set();

    // 1. 5 Traditional Foil Commons (unique in pack)
    for (let i = 0; i < 5; i++) {
        const c = pickCollatedCard(setData.commons, usedNamesInPack, boxHistory, false);
        if (c) packCards.push(createPackCard(c, true, packNumber, 'Foil Common'));
    }

    // 2. 2 Traditional Foil Uncommons (unique in pack)
    for (let i = 0; i < 2; i++) {
        const u = pickCollatedCard(setData.uncommons, usedNamesInPack, boxHistory, false);
        if (u) packCards.push(createPackCard(u, true, packNumber, 'Foil Uncommon'));
    }

    // 3. 1 Traditional Foil Showcase or Borderless Common/Uncommon
    const showcaseCommonUnc = setData.showcases.filter(c => c.rarity === 'common' || c.rarity === 'uncommon');
    const showcaseAlt = pickCollatedCard(showcaseCommonUnc.length > 0 ? showcaseCommonUnc : setData.uncommons, usedNamesInPack, boxHistory, false);
    if (showcaseAlt) {
        packCards.push(createPackCard(showcaseAlt, true, packNumber, 'Showcase Foil'));
    }

    // 4. 1 Rare or Mythic Rare with Alternate Art/Frame (Showcase/Borderless/Extended)
    const showcaseRareMythics = setData.showcases.filter(c => c.rarity === 'rare' || c.rarity === 'mythic');
    const isMythic1 = Math.random() < 0.16;
    let altPool = showcaseRareMythics.length > 0 
        ? showcaseRareMythics.filter(c => isMythic1 ? c.rarity === 'mythic' : c.rarity === 'rare')
        : (isMythic1 ? setData.mythics : setData.rares);
    if (altPool.length === 0) altPool = showcaseRareMythics.length > 0 ? showcaseRareMythics : (isMythic1 ? setData.mythics : setData.rares);
    const altRare = pickCollatedCard(altPool, usedNamesInPack, boxHistory, true);
    if (altRare) {
        packCards.push(createPackCard(altRare, false, packNumber, altRare.rarity === 'mythic' ? 'Mythic Alternate Frame' : 'Rare Alternate Frame'));
    }

    // 5. 1 Traditional Foil Rare or Mythic (regular or showcase frame)
    const isMythic2 = Math.random() < 0.18;
    const foilRarePool = isMythic2 ? setData.mythics : setData.rares;
    let foilRare = pickCollatedCard(foilRarePool, usedNamesInPack, boxHistory, true);
    if (foilRare && Math.random() < 0.35 && setData.showcases.length > 0) {
        const match = setData.showcases.find(s => s.name === foilRare.name);
        if (match) foilRare = match;
    }
    if (foilRare) {
        packCards.push(createPackCard(foilRare, true, packNumber, foilRare.rarity === 'mythic' ? 'Foil Mythic Hit' : 'Foil Rare Hit'));
    }

    // 6. 1 Extended Art / Commander / Special Rare or Mythic
    let specialRare = null;
    let specialTag = 'Extended Art / Special';

    if (setData.commanderRareMythics && setData.commanderRareMythics.length > 0 && Math.random() < 0.85) {
        // High fidelity: Collector boosters pull directly from adjacent Commander set (e.g. HOB pulls HOC)
        const isMythicCmdr = Math.random() < 0.20;
        const cmdrPool = isMythicCmdr 
            ? setData.commanderRareMythics.filter(c => c.rarity === 'mythic')
            : setData.commanderRareMythics.filter(c => c.rarity === 'rare');
        const activePool = (cmdrPool.length > 0) ? cmdrPool : setData.commanderRareMythics;
        specialRare = pickCollatedCard(activePool, usedNamesInPack, boxHistory, true);
        specialTag = 'Commander Exclusive';
    }

    if (!specialRare) {
        const isMythic3 = Math.random() < 0.15;
        const rarePool3 = isMythic3 ? setData.mythics : setData.rares;
        specialRare = pickCollatedCard(rarePool3, usedNamesInPack, boxHistory, true);
    }

    if (specialRare) {
        packCards.push(createPackCard(specialRare, Math.random() < 0.40, packNumber, specialTag));
    }

    // 7. 2 Additional Wildcard Rares / Mythics (Foil or Alternate Treatment)
    for (let w = 1; w <= 2; w++) {
        const isMythicW = Math.random() < 0.18;
        const wildcardRare = pickCollatedCard(isMythicW ? setData.mythics : setData.rares, usedNamesInPack, boxHistory, true);
        if (wildcardRare) {
            packCards.push(createPackCard(wildcardRare, true, packNumber, wildcardRare.rarity === 'mythic' ? 'Foil Mythic Wildcard' : 'Foil Rare Wildcard'));
        }
    }

    // 8. 1 Traditional Foil Basic Land (Full-Art or Showcase)
    if (setData.basics.length > 0) {
        const landCard = setData.basics[Math.floor(Math.random() * setData.basics.length)];
        packCards.push(createPackCard(landCard, true, packNumber, 'Foil Basic Land'));
    }

    // 9. 1 Foil Bonus Slot (15th card: high-variance hit or ultra-chase serialized/headliner)
    // Ultra-chase check: ~1.5% chance per collector pack for Headliner/Serialized/Gleaming card
    if (setData.ultraChase && setData.ultraChase.length > 0 && Math.random() < 0.015) {
        const chaseHit = pickCollatedCard(setData.ultraChase, usedNamesInPack, boxHistory, false);
        if (chaseHit) {
            packCards.push(createPackCard(chaseHit, true, packNumber, 'Ultra Rare Chase / Headliner'));
        }
    } else {
        const isRareBonus = Math.random() < 0.40;
        let bonusPool;
        let isCmdrBonus = false;

        if (isRareBonus) {
            if (setData.commanderRareMythics && setData.commanderRareMythics.length > 0 && Math.random() < 0.25) {
                bonusPool = setData.commanderRareMythics;
                isCmdrBonus = true;
            } else {
                bonusPool = Math.random() < 0.25 ? setData.mythics : setData.rares;
            }
        } else {
            bonusPool = setData.uncommons;
        }

        const bonusCard = pickCollatedCard(bonusPool, usedNamesInPack, boxHistory, true);
        if (bonusCard) {
            const tag = isCmdrBonus ? 'Foil Commander Hit' : (isRareBonus ? 'Collector Foil Hit' : 'Foil Bonus');
            packCards.push(createPackCard(bonusCard, true, packNumber, tag));
        }
    }

    return packCards;
}

export function createPackCard(card, isFoil = false, packNumber = 1, specialTag = null) {
    const finishes = Array.isArray(card.finishes) ? card.finishes : [];
    const promoTypes = Array.isArray(card.promo_types) ? card.promo_types : [];
    const frameEffects = Array.isArray(card.frame_effects) ? card.frame_effects : [];

    const isShowcase = (frameEffects.includes('showcase') || frameEffects.includes('inverted')) ||
                       promoTypes.includes('boosterfun') ||
                       (card.border_color === 'borderless');

    const isSurgeFoil = promoTypes.includes('surgefoil');
    const isSerialized = promoTypes.includes('serialized') || promoTypes.includes('doublerainbow');
    const isTextured = promoTypes.includes('textured');
    const isGalaxy = promoTypes.includes('galaxyfoil');
    const isHalo = promoTypes.includes('halofoil');
    const isConfetti = promoTypes.includes('confetti');
    const isNeonInk = promoTypes.includes('neonink');
    const isRaisedFoil = promoTypes.includes('raisedfoil');
    const isGleamingGold = promoTypes.includes('gleaminggold');
    const isHeadliner = promoTypes.includes('headliner');
    const isEtched = finishes.includes('etched') || promoTypes.includes('etched');

    // Does this printing physically only exist in foil / special foil treatment?
    const isFoilOnly = (finishes.length > 0 && !finishes.includes('nonfoil')) ||
                       isSurgeFoil || isSerialized || isTextured || isGalaxy || isHalo || isConfetti || isNeonInk || isRaisedFoil || isGleamingGold;

    // Does this printing physically only exist in non-foil?
    const isNonfoilOnly = finishes.length > 0 && !finishes.includes('foil') && !finishes.includes('etched') && !isFoilOnly;

    // Resolve actual physical finish
    let effectiveFoil = isFoil;
    if (isFoilOnly) {
        effectiveFoil = true;
    } else if (isNonfoilOnly) {
        effectiveFoil = false;
    }

    // Determine specific finish name
    let finishType = 'nonfoil';
    if (isSurgeFoil) finishType = 'surgefoil';
    else if (isSerialized) finishType = 'serialized';
    else if (isTextured) finishType = 'textured';
    else if (isGalaxy) finishType = 'galaxyfoil';
    else if (isHalo) finishType = 'halofoil';
    else if (isConfetti) finishType = 'confetti';
    else if (isNeonInk) finishType = 'neonink';
    else if (isRaisedFoil) finishType = 'raisedfoil';
    else if (isGleamingGold) finishType = 'gleaminggold';
    else if (isHeadliner) finishType = 'headliner';
    else if (isEtched) finishType = 'etched';
    else if (effectiveFoil) finishType = 'foil';

    // Determine descriptive tag
    let effectiveSpecialTag = specialTag;
    if (isSurgeFoil) {
        effectiveSpecialTag = 'Surge Foil';
    } else if (isSerialized) {
        effectiveSpecialTag = 'Serialized';
    } else if (isHeadliner) {
        effectiveSpecialTag = 'Headliner';
    } else if (isGleamingGold) {
        effectiveSpecialTag = 'Gleaming Gold';
    } else if (isRaisedFoil) {
        effectiveSpecialTag = 'Raised Foil';
    } else if (isTextured) {
        effectiveSpecialTag = 'Textured Foil';
    } else if (isConfetti) {
        effectiveSpecialTag = 'Confetti Foil';
    } else if (isGalaxy) {
        effectiveSpecialTag = 'Galaxy Foil';
    } else if (isHalo) {
        effectiveSpecialTag = 'Halo Foil';
    } else if (isNeonInk) {
        effectiveSpecialTag = 'Neon Ink';
    } else if (!effectiveSpecialTag && isShowcase) {
        effectiveSpecialTag = 'Showcase';
    }

    const frontFace = card.card_faces?.[0];
    const normalImg = card.image_uris?.normal || frontFace?.image_uris?.normal || (card.id ? `https://api.scryfall.com/cards/${card.id}?format=image&version=normal` : 'card_back.webp');
    const largeImg = card.image_uris?.large || frontFace?.image_uris?.large || (card.id ? `https://api.scryfall.com/cards/${card.id}?format=image&version=large` : normalImg);

    return {
        ...card, // Preserve complete Scryfall card metadata
        id: card.id,
        name: card.name,
        mana_cost: card.mana_cost || frontFace?.mana_cost || '',
        type_line: card.type_line || frontFace?.type_line || '',
        oracle_text: card.oracle_text || frontFace?.oracle_text || '',
        rarity: card.rarity || 'common',
        isFoil: effectiveFoil,
        finish: finishType,
        isSurgeFoil: isSurgeFoil,
        isSerialized: isSerialized,
        isEtched: isEtched,
        packNumber: packNumber,
        specialTag: effectiveSpecialTag,
        isShowcase: isShowcase,
        collector_number: card.collector_number,
        set: card.set,
        scryfall_uri: card.scryfall_uri,
        image_uris: card.image_uris || (frontFace?.image_uris ? { ...frontFace.image_uris } : { normal: normalImg, large: largeImg }),
        image: normalImg,
        image_large: largeImg,
        power: card.power ?? frontFace?.power,
        toughness: card.toughness ?? frontFace?.toughness,
        loyalty: card.loyalty ?? frontFace?.loyalty,
        prices: card.prices || {},
        card_faces: card.card_faces || null
    };
}

// Calculate card price according to current market and foil finish
export function getCardPrice(card, market = 'usd') {
    if (!card || !card.prices) return 0;
    let priceStr = null;

    if (market === 'eur') {
        if (card.isFoil) {
            priceStr = card.prices.eur_foil || card.prices.eur;
        } else {
            priceStr = card.prices.eur || card.prices.eur_foil;
        }
    } else if (market === 'tix') {
        priceStr = card.prices.tix;
    } else {
        // Default: USD
        if (card.isFoil) {
            priceStr = card.prices.usd_foil || card.prices.usd_etched || card.prices.usd;
        } else {
            priceStr = card.prices.usd || card.prices.usd_foil || card.prices.usd_etched;
        }
    }

    const val = parseFloat(priceStr);
    return isNaN(val) ? 0 : val;
}

// Calculate Dynamic Statistical Expected Value (EV)
export function calculateSetEV(setData, market = 'usd', packEdition = 'play', isBox = false, numPacks = 36) {
    if (!setData) return { packEV: 0, boxEV: 0, currentEV: 0, avgMythic: 0, avgRare: 0, topChases: [] };

    const getRawVal = (card, foil = false) => {
        if (!card || !card.prices) return 0;
        let str = null;
        if (market === 'eur') {
            str = foil ? (card.prices.eur_foil || card.prices.eur) : (card.prices.eur || card.prices.eur_foil);
        } else if (market === 'tix') {
            str = card.prices.tix;
        } else {
            str = foil ? (card.prices.usd_foil || card.prices.usd_etched || card.prices.usd) : (card.prices.usd || card.prices.usd_foil || card.prices.usd_etched);
        }
        const v = parseFloat(str);
        return isNaN(v) ? 0 : v;
    };

    // Realistic Realized EV: bulk cards under $0.75 / 0.65€ have negligible cash liquidity (~$0.02 bulk rate)
    const getRealizedVal = (card, foil = false) => {
        const v = getRawVal(card, foil);
        if (v <= 0) return 0;
        const bulkThreshold = market === 'tix' ? 0.05 : (market === 'eur' ? 0.65 : 0.75);
        if (v < bulkThreshold) return 0.02;
        if (v < (bulkThreshold * 2)) return v * 0.75; // slight discount for low-liquidity singles
        return v;
    };

    const avgPrice = (arr, foil = false) => {
        if (!arr || arr.length === 0) return 0;
        const total = arr.reduce((sum, c) => sum + getRealizedVal(c, foil), 0);
        return total / arr.length;
    };

    const avgMythic = avgPrice(setData.mythics, false);
    const avgMythicFoil = avgPrice(setData.mythics, true);
    const avgRare = avgPrice(setData.rares, false);
    const avgRareFoil = avgPrice(setData.rares, true);
    const avgUnc = avgPrice(setData.uncommons, false);
    const avgUncFoil = avgPrice(setData.uncommons, true);
    const avgCommon = avgPrice(setData.commons, false);
    const avgCommonFoil = avgPrice(setData.commons, true);

    // Showcases: separate regular showcases from ultra-chase outliers (> $40)
    const showcases = setData.showcases || [];
    const stdShowcases = showcases.filter(c => getRealizedVal(c, true) < 40);
    const chaseShowcases = showcases.filter(c => getRealizedVal(c, true) >= 40);

    const avgStdShowcaseFoil = stdShowcases.length > 0 ? avgPrice(stdShowcases, true) : (avgRareFoil || avgRare);
    const avgChaseShowcaseFoil = chaseShowcases.length > 0 ? avgPrice(chaseShowcases, true) : (avgMythicFoil || avgMythic);

    let packEV = 0;

    if (packEdition === 'collector') {
        // Collector Booster EV (15 cards: 5 foil commons, 2 foil uncommons, 1 foil basic land, 
        // 1 traditional foil rare/mythic, 1 showcase/borderless rare/mythic, 1 extended-art rare/mythic, 
        // 2 wildcard rare/mythics, 1 bonus sheet slot)
        const colFoilBulk = (5 * avgCommonFoil) + (2 * avgUncFoil);
        const colLand = 0.25;
        const colFoilRare = (0.83 * avgRareFoil) + (0.17 * avgMythicFoil);
        // Alternate frame slot: ~97% regular showcase/borderless, ~3% ultra-rare chase (Fracture/Raised/Japan)
        const colShowcase = (0.97 * avgStdShowcaseFoil) + (0.03 * avgChaseShowcaseFoil);
        const avgCmdr = (setData.commanderRareMythics && setData.commanderRareMythics.length > 0) ? avgPrice(setData.commanderRareMythics, false) : 0;
        const colExtRare = avgCmdr > 0 ? ((0.85 * avgCmdr) + (0.15 * avgRare)) : ((0.85 * avgRare) + (0.15 * avgMythic));
        const colWildcards = 2 * ((0.85 * avgRareFoil) + (0.15 * avgMythicFoil));
        const colBonus = (0.75 * avgUncFoil) + (0.25 * avgRareFoil);

        packEV = colFoilBulk + colLand + colFoilRare + colShowcase + colExtRare + colWildcards + colBonus;
    } else if (packEdition === 'set') {
        // Set Booster EV (1-4 Rares/Mythics, 2 wildcards, guaranteed foil, Art card, and The List chance)
        const rareSlotEV = (0.857 * avgRare) + (0.143 * avgMythic);
        // 2 Wildcards (approx 16% rare, 4% mythic, 32% unc, 48% common)
        const singleWildcardEV = (0.48 * avgCommon) + (0.32 * avgUnc) + (0.16 * avgRare) + (0.04 * avgMythic);
        const wildcardsEV = 2 * singleWildcardEV;
        // 1 Guaranteed Foil
        const foilSlotEV = (0.60 * avgCommonFoil) + (0.25 * avgUncFoil) + (0.12 * avgRareFoil) + (0.03 * avgMythicFoil);
        // Showcase Head-Turner
        const headTurnerEV = (0.60 * (avgStdShowcaseFoil > 0 ? avgStdShowcaseFoil * 0.5 : avgUnc)) + (0.40 * avgUnc);
        // 6 Connected Commons & Uncommons
        const bulkEV = (4 * avgCommon) + (2 * avgUnc);
        // Art card & land
        const artLandEV = 0.15;
        // 25% chance of The List card (~$2.20 avg)
        const listEV = 0.25 * 2.20;

        packEV = rareSlotEV + wildcardsEV + foilSlotEV + headTurnerEV + bulkEV + artLandEV + listEV;
    } else if (packEdition === 'draft') {
        // Draft Booster EV (15 cards: 1 rare/mythic, 3 uncommons, 10 commons or 9 commons + foil, 1 land)
        const rareSlotEV = (0.865 * avgRare) + (0.135 * avgMythic);
        const uncSlotEV = 3 * avgUnc;
        const commonSlotEV = 9.75 * avgCommon;
        // ~25% foil replacing common
        const foilSlotEV = 0.25 * ((0.70 * avgCommonFoil) + (0.20 * avgUncFoil) + (0.08 * avgRareFoil) + (0.02 * avgMythicFoil));
        const landEV = 0.03;

        packEV = rareSlotEV + uncSlotEV + commonSlotEV + foilSlotEV + landEV;
    } else {
        // Play Booster EV (14 cards)
        const rareSlotEV = (0.857 * avgRare) + (0.143 * avgMythic);
        const wildcardEV = (0.40 * avgCommon) + (0.35 * avgUnc) + (0.20 * avgRare) + (0.05 * avgMythic);
        const foilSlotEV = (0.65 * avgCommonFoil) + (0.25 * avgUncFoil) + (0.085 * avgRareFoil) + (0.015 * avgMythicFoil);
        const uncSlotEV = 3 * avgUnc;
        const commonSlotEV = 6.95 * avgCommon;
        const landEV = 0.05;

        packEV = rareSlotEV + wildcardEV + foilSlotEV + uncSlotEV + commonSlotEV + landEV;
    }

    const boxEV = packEV * numPacks;

    // Find top 3 chase cards in set (using raw prices for accurate display)
    const allSetCards = [...(setData.mythics || []), ...(setData.rares || []), ...(setData.showcases || []), ...(setData.ultraChase || []), ...(setData.commanderRareMythics || [])];
    const uniqueChases = [];
    const seenNames = new Set();
    allSetCards.sort((a, b) => getRawVal(b, true) - getRawVal(a, true)).forEach(c => {
        if (!seenNames.has(c.name) && uniqueChases.length < 3) {
            seenNames.add(c.name);
            const highestPrice = Math.max(getRawVal(c, false), getRawVal(c, true));
            uniqueChases.push({ name: c.name, price: highestPrice, rarity: c.rarity });
        }
    });

    return {
        packEV,
        boxEV,
        currentEV: isBox ? boxEV : packEV,
        avgMythic,
        avgRare,
        topChases: uniqueChases
    };
}

let latestEvFetchId = 0;
let cachedEvData = null;

export function updateCostComparisonLive(customCost = null, customMarket = null) {
    const costInput = document.getElementById('boosterCostInput');
    const evComparisonEl = document.getElementById('boosterEvComparison');
    const evBadgeEl = document.getElementById('boosterEvBadge');
    const marketSelect = document.getElementById('boosterMarketSelect');
    
    const market = customMarket || marketSelect?.value || 'usd';
    const userCost = customCost !== null ? customCost : (parseFloat(costInput?.value) || 0);

    if (!evComparisonEl || !cachedEvData) return;

    if (userCost > 0) {
        const evDiff = cachedEvData.currentEV - userCost;
        const evRatio = ((evDiff / userCost) * 100).toFixed(1);
        if (evDiff >= 0) {
            evComparisonEl.innerHTML = `<span class="ev-positive">+${formatCurrency(evDiff, market)} (+${evRatio}%) Favorable Odds 🚀</span>`;
            if (evBadgeEl) {
                evBadgeEl.textContent = 'Positive EV';
                evBadgeEl.className = 'ev-badge-chip ev-positive-badge';
            }
        } else {
            evComparisonEl.innerHTML = `<span class="ev-negative">${formatCurrency(evDiff, market)} (${evRatio}%) Under Cost</span>`;
            if (evBadgeEl) {
                evBadgeEl.textContent = 'Negative EV';
                evBadgeEl.className = 'ev-badge-chip ev-negative-badge';
            }
        }
    } else {
        evComparisonEl.textContent = 'Enter item purchase cost to compare ROI';
        if (evBadgeEl) {
            evBadgeEl.textContent = 'Live EV';
            evBadgeEl.className = 'ev-badge-chip';
        }
    }
}

export async function updateEvDisplay(setCode, market, packEdition, isBox, userCost, numPacks) {
    const fetchId = ++latestEvFetchId;
    const evValueEl = document.getElementById('boosterEvValue');
    const evCurrencyEl = document.getElementById('boosterEvCurrency');
    const evBadgeEl = document.getElementById('boosterEvBadge');
    const evComparisonEl = document.getElementById('boosterEvComparison');
    const avgMythicEl = document.getElementById('boosterAvgMythicText');
    const avgRareEl = document.getElementById('boosterAvgRareText');
    const chaseContainer = document.getElementById('boosterChaseCards');

    if (!evValueEl) return;

    if (evCurrencyEl) evCurrencyEl.textContent = getCurrencySymbol(market);
    evValueEl.textContent = 'Calculating...';
    if (evComparisonEl) evComparisonEl.textContent = 'Analyzing live set card values...';

    try {
        const setData = await fetchSetBoosterCards(setCode);
        if (fetchId !== latestEvFetchId) return; // Stale request check

        const evData = calculateSetEV(setData, market, packEdition, isBox, numPacks);
        cachedEvData = evData;
        evValueEl.textContent = evData.currentEV.toFixed(2);
        
        if (avgMythicEl) avgMythicEl.textContent = `Avg Mythic: ${formatCurrency(evData.avgMythic, market)}`;
        if (avgRareEl) avgRareEl.textContent = `Avg Rare: ${formatCurrency(evData.avgRare, market)}`;

        // Update EV vs Cost Comparison live
        updateCostComparisonLive(userCost, market);

        // Top Chase Chips
        if (chaseContainer) {
            if (evData.topChases.length === 0) {
                chaseContainer.innerHTML = '<span class="chase-loading">No chase cards identified</span>';
            } else {
                chaseContainer.innerHTML = evData.topChases.map(chase => `
                    <div class="chase-chip rarity-${escapeHtml(chase.rarity)}" data-inspect-chase="${escapeHtml(chase.name)}" title="Inspect ${escapeHtml(chase.name)}">
                        <span class="chase-name">${escapeHtml(chase.name)}</span>
                        <span class="chase-price">${escapeHtml(formatCurrency(chase.price, market))}</span>
                    </div>
                `).join('');
                delegateEvent(chaseContainer, 'click', '[data-inspect-chase]', (_, el) => {
                    window.inspectBoosterCard(el.dataset.inspectChase);
                });
            }
        }

        return evData;
    } catch (err) {
        console.warn("Could not calculate EV:", err);
        if (fetchId === latestEvFetchId) {
            if (evValueEl) evValueEl.textContent = '--';
            if (evComparisonEl) evComparisonEl.textContent = 'Could not load Scryfall prices';
        }
    }
}

// Build UI
function setupSimulatorUI(defaultSetCode, utils) {
    const container = document.getElementById('boosterSimRoot');
    if (!container) return;

    // Check Scryfall sets available
    const sets = window.scryfallSets || [];
    const currentCode = (defaultSetCode || 'dsk').toLowerCase();
    const setObj = sets.find(s => s.code.toLowerCase() === currentCode) || {
        code: currentCode,
        name: currentCode === 'dsk' ? 'Duskmourn: House of Horror' : currentCode.toUpperCase()
    };

    const market = document.getElementById('boosterMarketSelect')?.value || 'usd';
    const isBox = document.getElementById('boosterModeBox')?.checked ?? false;
    const benchmark = getEstimatedMarketPrices(setObj, isBox, market);

    // Populate set list datalist
    const datalist = document.getElementById('boosterSetDatalist');
    if (datalist && datalist.children.length === 0 && sets.length > 0) {
        let html = '';
        sets.filter(s => s.set_type !== 'commander').forEach(s => {
            html += `<option value="${escapeHtml(s.name)} (${escapeHtml(s.code.toUpperCase())})"></option>`;
        });
        datalist.innerHTML = html;
    }

    const setInput = document.getElementById('boosterSetInput');
    if (setInput && !setInput.value) {
        setInput.value = `${setObj.name} (${setObj.code.toUpperCase()})`;
    }

    // Update cost input & bind live typing listener
    const costInput = document.getElementById('boosterCostInput');
    if (costInput && !costInput.dataset.listenerBound) {
        costInput.dataset.listenerBound = 'true';
        costInput.addEventListener('input', () => updateCostComparisonLive());
    }

    updateMarketAndCostDisplay();
}

// Realistic physical foil pack tear sound generator using Web Audio API
export function playFoilTearSound() {
    try {
        if (typeof window === 'undefined') return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') ctx.resume();

        const duration = 0.52; // ~520ms rip
        const bufferSize = Math.floor(ctx.sampleRate * duration);
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);

        // Generate authentic physical foil packet tearing friction noise
        for (let i = 0; i < bufferSize; i++) {
            const t = i / bufferSize;
            // Base noise
            const noise = (Math.random() * 2 - 1);
            // Sharp initial rip bite, sustaining tear friction, fast release
            let env = Math.sin(t * Math.PI);
            if (t < 0.08) env = (t / 0.08);
            // Texture fluctuations: teeth tearing through metallic foil plastic
            const serration = (Math.sin(i * 0.15) * Math.sin(i * 0.45) > 0.4) ? 1.5 : 0.75;
            data[i] = noise * env * serration * 0.55;
        }

        const source = ctx.createBufferSource();
        source.buffer = buffer;

        // Bandpass sweeps down simulating the rip pitch drop
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(3600, ctx.currentTime);
        filter.frequency.exponentialRampToValueAtTime(1100, ctx.currentTime + duration);
        filter.Q.setValueAtTime(2.8, ctx.currentTime);

        // High shelf adds the crisp plastic tear snap
        const highShelf = ctx.createBiquadFilter();
        highShelf.type = 'highshelf';
        highShelf.frequency.setValueAtTime(4500, ctx.currentTime);
        highShelf.gain.setValueAtTime(6, ctx.currentTime);

        const gainNode = ctx.createGain();
        gainNode.gain.setValueAtTime(0.85, ctx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration);

        source.connect(filter);
        filter.connect(highShelf);
        highShelf.connect(gainNode);
        gainNode.connect(ctx.destination);

        source.start();
    } catch (e) {
        console.warn("Foil tear audio error:", e);
    }
}

function updateOpenButtonText(pricing = null, resolvedEdition = 'play') {
    const openBtn = document.getElementById('boosterOpenBtn');
    if (!openBtn) return;
    const isBox = document.getElementById('boosterModeBox')?.checked ?? false;
    const isCollector = document.getElementById('boosterEditionCollector')?.checked ?? false;
    
    if (isCollector) {
        openBtn.innerHTML = isBox ? '<span>⚡ CRACK COLLECTOR BOX (12) ⚡</span>' : '<span>⚡ OPEN COLLECTOR PACK ⚡</span>';
    } else if (resolvedEdition === 'set') {
        const count = pricing?.packsPerBox || 30;
        openBtn.innerHTML = isBox ? `<span>⚡ CRACK SET BOOSTER BOX (${count}) ⚡</span>` : '<span>⚡ OPEN SET BOOSTER ⚡</span>';
    } else if (resolvedEdition === 'draft') {
        const count = pricing?.packsPerBox || 36;
        openBtn.innerHTML = isBox ? `<span>⚡ CRACK DRAFT BOX (${count}) ⚡</span>` : '<span>⚡ OPEN DRAFT PACK ⚡</span>';
    } else {
        const count = pricing?.packsPerBox || 36;
        openBtn.innerHTML = isBox ? `<span>⚡ CRACK PLAY BOOSTER BOX (${count}) ⚡</span>` : '<span>⚡ OPEN PLAY BOOSTER ⚡</span>';
    }
}

export function updateMarketAndCostDisplay() {
    const setInput = document.getElementById('boosterSetInput');
    const marketSelect = document.getElementById('boosterMarketSelect');
    const isBox = document.getElementById('boosterModeBox')?.checked ?? false;
    const isCollector = document.getElementById('boosterEditionCollector')?.checked ?? false;
    const costInput = document.getElementById('boosterCostInput');
    const costCurrencyLabel = document.getElementById('boosterCostCurrency');

    if (!marketSelect || !costInput) return;

    const market = marketSelect.value;
    const setCode = resolveInputSetCode(setInput?.value || 'dsk');
    const sets = window.scryfallSets || [];
    const setObj = sets.find(s => s.code.toLowerCase() === setCode) || { code: setCode };
    
    // Resolve authentic booster edition for simulator:
    // If Set Boosters existed for this set, use Set Boosters!
    // If pre-ZNR, use Draft Boosters. If MKM+, use Play Boosters.
    const era = getSetBoosterEra(setObj);
    const resolvedEdition = isCollector 
        ? 'collector' 
        : (era === 'set_era' ? 'set' : (era === 'draft_era' ? 'draft' : 'play'));

    const pricing = getEstimatedMarketPrices(setObj, isBox, market, resolvedEdition);

    if (costCurrencyLabel) {
        costCurrencyLabel.textContent = getCurrencySymbol(market);
    }

    costInput.value = pricing.currentCost.toFixed(2);
    costInput.dataset.defaultCost = pricing.currentCost.toFixed(2);

    // Update standard edition pill text dynamically
    const standardPill = document.getElementById('boosterStandardPillLabel');
    if (standardPill) {
        if (era === 'set_era') {
            standardPill.textContent = '📦 Set Booster';
        } else if (era === 'draft_era') {
            standardPill.textContent = '⚔️ Draft Booster';
        } else {
            standardPill.textContent = '🎮 Play Booster';
        }
    }

    // Update box quantity pill label
    const boxPillLabel = document.getElementById('boosterBoxPillLabel');
    if (boxPillLabel) {
        boxPillLabel.textContent = `Booster Box (${pricing.packsPerBox})`;
    }

    // Update item type label
    const itemTypeLabel = document.getElementById('boosterItemLabel');
    if (itemTypeLabel) {
        if (isCollector) {
            itemTypeLabel.textContent = isBox 
                ? `Collector Booster Box (12 Packs, ~60 Rares/Foils)` 
                : 'Collector Booster (15 Cards, 4-6 Rares/Foils)';
        } else if (resolvedEdition === 'set') {
            itemTypeLabel.textContent = isBox 
                ? `Set Booster Box (${pricing.packsPerBox} Packs, 1-4 Rares/Pack)` 
                : 'Set Booster (12 Cards + Art & The List Chance)';
        } else if (resolvedEdition === 'draft') {
            itemTypeLabel.textContent = isBox 
                ? `Draft Booster Box (${pricing.packsPerBox} Packs)` 
                : 'Draft Booster (Classic 15 Cards)';
        } else {
            itemTypeLabel.textContent = isBox 
                ? `Play Booster Box (${pricing.packsPerBox} Packs)` 
                : 'Play Booster (14 Cards)';
        }
    }

    // Update live market search link
    const marketLinkEl = document.getElementById('boosterMarketLookupLink');
    const marketTextEl = document.getElementById('boosterMarketLookupText');
    if (marketLinkEl && marketTextEl) {
        const editionName = isCollector ? 'Collector ' : (resolvedEdition === 'set' ? 'Set ' : (resolvedEdition === 'draft' ? 'Draft ' : 'Play '));
        const productTerm = `${setObj.name || setCode.toUpperCase()} ${editionName}${isBox ? 'Booster Box' : 'Booster Pack'}`;
        if (market === 'usd') {
            marketLinkEl.href = `https://www.tcgplayer.com/search/magic/product?q=${encodeURIComponent(productTerm)}&view=grid`;
            marketTextEl.textContent = `Check TCGplayer Sealed Prices ↗`;
        } else if (market === 'eur') {
            marketLinkEl.href = `https://www.cardmarket.com/en/Magic/Products/Booster-Boxes?searchString=${encodeURIComponent(setObj.name || setCode.toUpperCase())}`;
            marketTextEl.textContent = `Check Cardmarket Sealed Prices ↗`;
        } else {
            marketLinkEl.href = `https://www.cardhoarder.com/cards?desc=${encodeURIComponent(setObj.name || setCode.toUpperCase())}`;
            marketTextEl.textContent = `Check MTGO Booster Prices ↗`;
        }
    }

    // Update open button
    updateOpenButtonText(pricing, resolvedEdition);

    // Update Set icon/badge if available
    const setBadge = document.getElementById('boosterSelectedSetBadge');
    if (setBadge) {
        setBadge.innerHTML = `
            <span class="set-icon-code">${setObj.code.toUpperCase()}</span>
            <span class="set-name-text">${setObj.name || setObj.code.toUpperCase()}</span>
        `;
    }

    // Trigger Dynamic Expected Value (EV) calculation
    updateEvDisplay(setCode, market, resolvedEdition, isBox, pricing.currentCost, pricing.packsPerBox);
}

function resolveInputSetCode(val) {
    if (!val) return 'dsk';
    const match = val.match(/\(([a-z0-9]{3,5})\)/i);
    if (match) return match[1].toLowerCase();
    
    // Check if code directly
    const trimmed = val.trim().toLowerCase();
    if (!trimmed) return 'dsk';
    const sets = window.boosterSets || window.scryfallSets || [];
    const found = sets.find(s => s.code.toLowerCase() === trimmed || s.name.toLowerCase() === trimmed);
    if (found) return found.code.toLowerCase();

    const partial = sets.find(s => s.name.toLowerCase().includes(trimmed));
    if (partial) return partial.code.toLowerCase();

    return trimmed.replace(/[^a-z0-9]/gi, '').substring(0, 5) || 'dsk';
}

// Trigger Opening
export async function crackBoosterProduct(utils) {
    const setInput = document.getElementById('boosterSetInput');
    const marketSelect = document.getElementById('boosterMarketSelect');
    const isBox = document.getElementById('boosterModeBox')?.checked ?? false;
    const isCollector = document.getElementById('boosterEditionCollector')?.checked ?? false;
    const costInput = document.getElementById('boosterCostInput');
    const openBtn = document.getElementById('boosterOpenBtn');

    if (!openBtn) return;
    const market = marketSelect?.value || 'usd';
    const setCode = resolveInputSetCode(setInput?.value || 'dsk');
    const userCost = parseFloat(costInput?.value) || 0;

    openBtn.disabled = true;
    openBtn.innerHTML = `<span>⏳ Preparing Packs...</span>`;

    try {
        const setData = await fetchSetBoosterCards(setCode);
        const sets = window.scryfallSets || [];
        const setObj = sets.find(s => s.code.toLowerCase() === setCode) || { code: setCode, name: setCode.toUpperCase() };

        const era = getSetBoosterEra(setObj);
        const resolvedEdition = isCollector 
            ? 'collector' 
            : (era === 'set_era' ? 'set' : (era === 'draft_era' ? 'draft' : 'play'));

        const pricing = getEstimatedMarketPrices(setObj, isBox, market, resolvedEdition);
        const numPacks = isBox ? pricing.packsPerBox : 1;

        // Perform smooth opening animation with accurate edition name
        await playBoosterOpenAnimation(setObj, isBox, numPacks, utils, resolvedEdition);

        // Generate packs using appropriate generator
        let allCards = [];
        const boxHistory = isBox ? new Map() : null;
        for (let i = 1; i <= numPacks; i++) {
            let packCards;
            if (isCollector) {
                packCards = generateCollectorBoosterPack(setData, i, boxHistory);
            } else if (resolvedEdition === 'set') {
                packCards = generateSetBoosterPack(setData, i, boxHistory);
            } else if (resolvedEdition === 'draft') {
                packCards = generateDraftBoosterPack(setData, i, boxHistory);
            } else {
                packCards = generatePlayBoosterPack(setData, i, boxHistory);
            }
            allCards.push(...packCards);
        }

        allCards.forEach((c, idx) => {
            c.simIndex = idx;
            c.uid = `sim_card_${idx}_${c.id}_${c.isFoil ? 'foil' : 'reg'}`;
        });

        const evData = calculateSetEV(setData, market, resolvedEdition, isBox, numPacks);

        currentSimulation = {
            setObj,
            setData,
            isBox,
            isCollector,
            packEdition: resolvedEdition,
            numPacks,
            market,
            cost: userCost > 0 ? userCost : pricing.currentCost,
            expectedEV: evData.currentEV,
            cards: allCards,
            timestamp: Date.now()
        };

        const stage = document.getElementById('boosterResultsStage');
        if (stage) {
            stage.style.display = 'block';
            renderSimulationResults(currentSimulation);
            stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }

    } catch (err) {
        console.error("Simulation error:", err);
        if (utils.showToast) utils.showToast(err.message || "Failed to open pack", true);
        alert(err.message || "Failed to open booster pack.");
    } finally {
        if (openBtn) {
            openBtn.disabled = false;
            updateMarketAndCostDisplay();
        }
    }
}

// 3D Pack Opening Animation (Smooth Pacing & Clean Sound Synchronization)
function playBoosterOpenAnimation(setObj, isBox, numPacks, utils, packEdition = 'play') {
    return new Promise((resolve) => {
        const overlay = document.getElementById('boosterAnimationOverlay');
        if (!overlay) {
            resolve();
            return;
        }

        const isCollector = packEdition === 'collector';
        const typeLabel = isCollector 
            ? (isBox ? `CRACKING ${numPacks} COLLECTOR PACKS` : 'CRACKING COLLECTOR BOOSTER')
            : (packEdition === 'set'
                ? (isBox ? `CRACKING ${numPacks} SET BOOSTER PACKS` : 'CRACKING SET BOOSTER')
                : (packEdition === 'draft'
                    ? (isBox ? `CRACKING ${numPacks} DRAFT BOOSTER PACKS` : 'CRACKING DRAFT BOOSTER')
                    : (isBox ? `CRACKING ${numPacks} PLAY BOOSTER PACKS` : 'CRACKING PLAY BOOSTER')));

        overlay.style.opacity = '0';
        overlay.style.display = 'flex';
        // Force reflow for smooth CSS fade-in
        overlay.offsetHeight;
        overlay.style.opacity = '1';

        overlay.innerHTML = `
            <div class="booster-sim-animation-card ${isBox ? 'box-opening-mode' : 'pack-opening-mode'} ${isCollector ? 'collector-opening-mode' : ''}">
                <div class="booster-sim-burst-glow"></div>
                <div class="booster-sim-foil-sheen"></div>
                <div class="booster-sim-pack-art">
                    <div class="booster-sim-icon-glow">${isCollector ? '✨' : '📦'}</div>
                    <div class="booster-sim-title">${escapeHtml(setObj.name || setObj.code.toUpperCase())}</div>
                    <div class="booster-sim-type-badge">${typeLabel}</div>
                    <div class="booster-sim-progress" id="boosterAnimProgress">Preparing ${isBox ? 'Booster Box' : 'Pack'}...</div>
                </div>
                <div class="booster-sim-tear-strip"></div>
            </div>
        `;

        const cardEl = overlay.querySelector('.booster-sim-animation-card');
        const progressEl = document.getElementById('boosterAnimProgress');

        // Stage 1: Present product (0 - 800ms)
        // Stage 2: Tearing the metallic foil wrapper (800ms - 2200ms)
        setTimeout(() => {
            if (cardEl) cardEl.classList.add('is-tearing');
            playFoilTearSound(); // Crisp realistic procedural foil rip!
            if (progressEl) progressEl.textContent = isBox ? `Cracking Box (${numPacks} Packs)...` : 'Tearing Metallic Wrapper...';
        }, 800);

        // Stage 3: Radiant burst & hits reveal (2200ms - 3000ms)
        setTimeout(() => {
            if (cardEl) cardEl.classList.add('is-bursting');
            if (progressEl) progressEl.textContent = '✨ Revealing Mythics & Foils!';
            if (utils.playSound) utils.playSound('sfx-reveal');
        }, 2200);

        // Stage 4: Smooth fade out to results (3000ms - 3500ms)
        setTimeout(() => {
            overlay.style.opacity = '0';
            setTimeout(() => {
                overlay.style.display = 'none';
                overlay.style.opacity = '1';
                resolve();
            }, 500);
        }, 3000);
    });
}

// Render Results Grid and Summary Sidebar
function renderSimulationResults(sim) {
    const cardsGrid = document.getElementById('boosterCardsGrid');
    const summaryContainer = document.getElementById('boosterSummarySidebar');
    if (!cardsGrid || !sim) return;

    // Filter & Sort cards
    let displayCards = [...sim.cards];

    if (currentFilter === 'hits') {
        displayCards = displayCards.filter(c => c.rarity === 'mythic' || c.rarity === 'rare' || getCardPrice(c, sim.market) >= 2 || c.isFoil);
    } else if (currentFilter === 'mythic') {
        displayCards = displayCards.filter(c => c.rarity === 'mythic');
    } else if (currentFilter === 'rare') {
        displayCards = displayCards.filter(c => c.rarity === 'rare');
    } else if (currentFilter === 'foil') {
        displayCards = displayCards.filter(c => c.isFoil);
    }

    if (currentSortMode === 'price-desc') {
        displayCards.sort((a, b) => getCardPrice(b, sim.market) - getCardPrice(a, sim.market));
    } else if (currentSortMode === 'price-asc') {
        displayCards.sort((a, b) => getCardPrice(a, sim.market) - getCardPrice(b, sim.market));
    } else if (currentSortMode === 'rarity') {
        const rarityWeights = { mythic: 4, rare: 3, uncommon: 2, common: 1 };
        displayCards.sort((a, b) => (rarityWeights[b.rarity] || 0) - (rarityWeights[a.rarity] || 0) || getCardPrice(b, sim.market) - getCardPrice(a, sim.market));
    }

    // Render Cards
    if (displayCards.length === 0) {
        cardsGrid.innerHTML = `<div class="booster-empty-filter">No cards match the selected filter. Try selecting "All Cards".</div>`;
    } else {
        cardsGrid.innerHTML = displayCards.map(card => {
            const price = getCardPrice(card, sim.market);
            const isValuable = price >= (sim.isBox ? 5 : 2);
            const imgSrc = card.image === 'card_back.webp' ? 'card_back.webp' : safeHttpUrl(card.image, 'card_back.webp', { allowRelative: true });
            const safeCardName = escapeHtml(card.name);
            return `
                <div class="booster-card-item ${card.isFoil ? 'is-foil-card' : ''} ${isValuable ? 'is-valuable-hit' : ''}" 
                     data-inspect-idx="${card.simIndex !== undefined ? card.simIndex : ''}"
                     data-inspect-id="${escapeHtml(card.id || '')}"
                     title="Click to inspect ${safeCardName} in 3D">
                    <div class="booster-card-img-wrapper">
                        <img src="${escapeHtml(imgSrc)}" alt="${safeCardName}" loading="lazy" class="booster-card-img">
                        ${card.isFoil ? '<div class="booster-foil-overlay"></div>' : ''}
                        ${card.isSurgeFoil ? '<span class="booster-foil-tag is-surge-foil">SURGE FOIL</span>' : (card.isSerialized ? '<span class="booster-foil-tag is-serialized">SERIALIZED</span>' : (card.isFoil ? '<span class="booster-foil-tag">FOIL</span>' : ''))}
                        ${card.specialTag ? `<span class="booster-version-tag">${escapeHtml(card.specialTag)}</span>` : ''}
                        <span class="booster-rarity-pill rarity-${escapeHtml(card.rarity)}">${escapeHtml(card.rarity.toUpperCase())}</span>
                    </div>
                    <div class="booster-card-footer">
                        <div class="booster-card-name" title="${safeCardName}">${safeCardName}</div>
                        <div class="booster-card-price ${price > 5 ? 'high-value' : ''}">
                            ${escapeHtml(formatCurrency(price, sim.market))}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
        delegateEvent(cardsGrid, 'click', '[data-inspect-idx]', (_, el) => {
            const rawIdx = el.dataset.inspectIdx;
            const idOrIdx = rawIdx !== '' ? parseInt(rawIdx, 10) : el.dataset.inspectId;
            window.inspectBoosterCardByIndex(idOrIdx);
        });
    }

    // Render Sidebar Analytics
    renderSidebarAnalytics(sim, summaryContainer);
}

function renderSidebarAnalytics(sim, container) {
    if (!container || !sim) return;

    let totalValue = 0;
    const rarityCounts = { mythic: 0, rare: 0, uncommon: 0, common: 0 };
    let foilCount = 0;

    sim.cards.forEach(card => {
        const price = getCardPrice(card, sim.market);
        totalValue += price;
        if (rarityCounts[card.rarity] !== undefined) {
            rarityCounts[card.rarity]++;
        }
        if (card.isFoil) foilCount++;
    });

    const cost = sim.cost || 0;
    const netProfit = totalValue - cost;
    const roi = cost > 0 ? ((netProfit / cost) * 100) : 0;
    const isProfit = netProfit >= 0;

    // Top 3 pulls
    const sortedByPrice = [...sim.cards].sort((a, b) => getCardPrice(b, sim.market) - getCardPrice(a, sim.market));
    const topHits = sortedByPrice.slice(0, 4);

    container.innerHTML = `
        <div class="booster-sidebar-box">
            <div class="sidebar-header">
                <div class="sidebar-title">📊 Pulls Analytics</div>
                <div class="sidebar-subtitle">${escapeHtml(sim.setObj.name || sim.setObj.code.toUpperCase())}</div>
                <div class="sidebar-product-tag">${sim.isCollector ? '✨ Collector ' : (sim.packEdition === 'set' ? '📦 Set ' : (sim.packEdition === 'draft' ? '⚔️ Draft ' : '🎮 Play '))}${sim.isBox ? `Box (${sim.numPacks} Packs)` : 'Pack'}</div>
            </div>

            <!-- Financial Profit / Loss Summary Card -->
            <div class="sidebar-financial-card ${isProfit ? 'profit-card' : 'loss-card'}">
                <div class="fin-row">
                    <span class="fin-label">Total Pulled Value:</span>
                    <span class="fin-value total-val">${formatCurrency(totalValue, sim.market)}</span>
                </div>
                ${sim.expectedEV ? `
                <div class="fin-row">
                    <span class="fin-label">Statistical Expected EV:</span>
                    <span class="fin-value ev-stat-val">${formatCurrency(sim.expectedEV, sim.market)}</span>
                </div>
                ` : ''}
                <div class="fin-row">
                    <span class="fin-label">Item Purchase Cost:</span>
                    <span class="fin-value cost-val">${formatCurrency(cost, sim.market)}</span>
                </div>
                <div class="fin-divider"></div>
                <div class="fin-result-row">
                    <div class="fin-result-label">Net ${isProfit ? 'Profit' : 'Loss'}:</div>
                    <div class="fin-result-value ${isProfit ? 'text-profit' : 'text-loss'}">
                        ${isProfit ? '+' : ''}${formatCurrency(netProfit, sim.market)}
                        <span class="roi-percentage">(${isProfit ? '+' : ''}${roi.toFixed(1)}%)</span>
                    </div>
                </div>
                ${sim.expectedEV ? `
                <div class="ev-performance-pill ${totalValue >= sim.expectedEV ? 'beat-ev' : 'miss-ev'}">
                    ${totalValue >= sim.expectedEV 
                        ? `🎉 Beat Expected EV by +${formatCurrency(totalValue - sim.expectedEV, sim.market)}` 
                        : `📉 Under Expected EV by -${formatCurrency(sim.expectedEV - totalValue, sim.market)}`}
                </div>
                ` : ''}
            </div>

            <!-- Rarity Breakdown Breakdown Table -->
            <div class="sidebar-section-title">Rarity Breakdown (${sim.cards.length} cards)</div>
            <div class="rarity-summary-grid">
                <div class="rarity-stat-pill rarity-mythic">
                    <span class="rarity-dot">🟠</span>
                    <span class="rarity-name">Mythics:</span>
                    <span class="rarity-count">${rarityCounts.mythic}</span>
                </div>
                <div class="rarity-stat-pill rarity-rare">
                    <span class="rarity-dot">🟡</span>
                    <span class="rarity-name">Rares:</span>
                    <span class="rarity-count">${rarityCounts.rare}</span>
                </div>
                <div class="rarity-stat-pill rarity-uncommon">
                    <span class="rarity-dot">⚪</span>
                    <span class="rarity-name">Uncommons:</span>
                    <span class="rarity-count">${rarityCounts.uncommon}</span>
                </div>
                <div class="rarity-stat-pill rarity-common">
                    <span class="rarity-dot">⚫</span>
                    <span class="rarity-name">Commons:</span>
                    <span class="rarity-count">${rarityCounts.common}</span>
                </div>
                <div class="rarity-stat-pill rarity-foil">
                    <span class="rarity-dot">✨</span>
                    <span class="rarity-name">Foils:</span>
                    <span class="rarity-count">${foilCount}</span>
                </div>
            </div>

            <!-- Top Hits List -->
            <div class="sidebar-section-title">⭐ Top Pulls</div>
            <div class="sidebar-top-hits-list">
                ${topHits.map((h, i) => `
                    <div class="top-hit-row" data-inspect-idx="${h.simIndex !== undefined ? h.simIndex : ''}" data-inspect-id="${escapeHtml(h.id || '')}" title="Inspect ${escapeHtml(h.name)}">
                        <span class="top-hit-rank">#${i + 1}</span>
                        <div class="top-hit-info">
                            <div class="top-hit-name">${escapeHtml(h.name)} ${h.isSurgeFoil ? '<span class="foil-badge-mini" title="Surge Foil">🌊</span>' : (h.isFoil ? '<span class="foil-badge-mini">✨</span>' : '')}</div>
                            <div class="top-hit-sub">${escapeHtml(h.rarity.toUpperCase())} ${h.specialTag ? `• ${escapeHtml(h.specialTag)}` : ''}</div>
                        </div>
                        <span class="top-hit-price">${escapeHtml(formatCurrency(getCardPrice(h, sim.market), sim.market))}</span>
                    </div>
                `).join('')}
            </div>

            <!-- Quick Action Buttons -->
            <div class="sidebar-action-btns">
                <button class="select-btn open-another-btn" onclick="window.crackBoosterProductAgain()">
                    🔄 Open Another ${sim.isCollector ? 'Collector ' : ''}${sim.isBox ? 'Box' : 'Pack'}
                </button>
                <button class="select-btn" style="background:linear-gradient(135deg,#ef4444,#b91c1c); border-color:#f87171; font-weight:800;" onclick="window.playBoosterPullsInArena()" title="Build an instant Sealed deck from these pulls and battle in Commander Arena">
                    ⚔️ Play Sealed in Arena
                </button>
                <button class="select-btn" style="background:linear-gradient(135deg,#f59e0b,#d97706); border-color:#fbbf24; color:#111; font-weight:800;" onclick="window.openBoosterPullsInBuilder()" title="Send all pulled cards into the Native Deck Builder">
                    🛠️ Brew in Deck Builder
                </button>
                <button class="secondary-btn" style="border-color:#10b981; color:#34d399;" onclick="window.saveBoosterPullsToCollection()" title="Add pulled cards to your Collection & Trade Binder">
                    📥 Save Pulls to Collection
                </button>
                <button class="secondary-btn" style="border-color:#a855f7; color:#e9d5ff;" onclick="window.printBoosterTopHits()" title="Print a 3x3 proxy sheet of your Rares, Mythics & Foils">
                    🖨️ Print Rare/Mythic Proxies
                </button>
                <button class="secondary-btn copy-summary-btn" onclick="window.copyBoosterSummary()">
                    📋 Copy Summary
                </button>
                <button class="secondary-btn copy-decklist-btn" onclick="window.copyBoosterDecklist()" title="Copy pulled cards formatted for Moxfield or Tabletop Simulator">
                    🃏 Copy Decklist
                </button>
            </div>
        </div>
    `;
    delegateEvent(container, 'click', '[data-inspect-idx]', (_, el) => {
        const rawIdx = el.dataset.inspectIdx;
        const idOrIdx = rawIdx !== '' ? parseInt(rawIdx, 10) : el.dataset.inspectId;
        window.inspectBoosterCardByIndex(idOrIdx);
    });
}

// Global action helpers
if (typeof window !== 'undefined') {
    window.onBoosterCostChange = updateCostComparisonLive;

    window.inspectBoosterCardByIndex = (simIndex) => {
        if (window.openCardInspector && currentSimulation?.cards) {
            const cardObj = typeof simIndex === 'number' ? currentSimulation.cards[simIndex] : null;
            if (cardObj) {
                window.openCardInspector(cardObj);
                return;
            }
        }
        if (window.inspectBoosterCard) {
            window.inspectBoosterCard(simIndex);
        }
    };

    window.inspectBoosterCard = (cardIdentifier) => {
        if (window.openCardInspector) {
            if (typeof cardIdentifier === 'number' || (typeof cardIdentifier === 'string' && /^\d+$/.test(cardIdentifier))) {
                const idx = parseInt(cardIdentifier, 10);
                if (currentSimulation?.cards?.[idx]) {
                    window.openCardInspector(currentSimulation.cards[idx]);
                    return;
                }
            }
            // If multiple copies of a card exist in the box, prioritize the foil copy
            const cardObj = currentSimulation?.cards.find(c => c.uid === cardIdentifier) ||
                            currentSimulation?.cards.find(c => c.id === cardIdentifier && c.isFoil) ||
                            currentSimulation?.cards.find(c => c.id === cardIdentifier || c.name === cardIdentifier);
            window.openCardInspector(cardObj || cardIdentifier);
        }
    };

    window.crackBoosterProductAgain = () => {
        crackBoosterProduct(window.boosterUtils || {});
    };

    window.copyBoosterSummary = () => {
        if (!currentSimulation) return;
        const sim = currentSimulation;
        let totalValue = 0;
        sim.cards.forEach(c => totalValue += getCardPrice(c, sim.market));
        const profit = totalValue - sim.cost;
        const top3 = [...sim.cards].sort((a, b) => getCardPrice(b, sim.market) - getCardPrice(a, sim.market)).slice(0, 3);

        const text = `📦 MTG Booster Simulator Results:
Set: ${sim.setObj.name} (${sim.setObj.code.toUpperCase()})
Item: ${sim.isCollector ? 'Collector ' : 'Play '}${sim.isBox ? `Booster Box (${sim.numPacks} Packs)` : 'Booster Pack'}
Cost: ${formatCurrency(sim.cost, sim.market)}
Expected EV: ${formatCurrency(sim.expectedEV || 0, sim.market)}
Value: ${formatCurrency(totalValue, sim.market)}
Result: ${profit >= 0 ? '+' : ''}${formatCurrency(profit, sim.market)} (${((profit / sim.cost) * 100).toFixed(1)}%)
Top Pulls:
${top3.map((c, i) => `${i+1}. ${c.name} (${c.rarity.toUpperCase()}${c.isFoil ? ' Foil' : ''}) - ${formatCurrency(getCardPrice(c, sim.market), sim.market)}`).join('\n')}
Simulated at: Commander Draft Challenge`;

        navigator.clipboard.writeText(text).then(() => {
            if (window.boosterUtils?.showToast) {
                window.boosterUtils.showToast("📋 Pulls summary copied to clipboard!", false, 3000, true);
            } else {
                alert("Pulls summary copied to clipboard!");
            }
        });
    };

    window.copyBoosterDecklist = () => {
        if (!currentSimulation || !currentSimulation.cards || currentSimulation.cards.length === 0) return;
        const sim = currentSimulation;
        const setCode = (sim.setObj?.code || '').toUpperCase();
        const counts = new Map();

        sim.cards.forEach(c => {
            const cardSet = (c.set || setCode || '').toUpperCase();
            const cardNum = c.collector_number != null ? String(c.collector_number) : '';
            const foilTag = c.isFoil ? ' *F*' : '';
            const key = `${c.name}|${cardSet}|${cardNum}|${foilTag}`;
            if (!counts.has(key)) {
                counts.set(key, { name: c.name, set: cardSet, num: cardNum, foil: c.isFoil, count: 0 });
            }
            counts.get(key).count++;
        });

        const lines = [`// MTG Booster Simulator - ${sim.setObj?.name || setCode} (${sim.cards.length} Cards)`];
        for (const item of counts.values()) {
            const setPart = item.set ? ` (${item.set})` : '';
            const numPart = item.num ? ` ${item.num}` : '';
            const foilPart = item.foil ? ' *F*' : '';
            lines.push(`${item.count} ${item.name}${setPart}${numPart}${foilPart}`);
        }

        const text = lines.join('\n');
        navigator.clipboard.writeText(text).then(() => {
            if (window.boosterUtils?.showToast) {
                window.boosterUtils.showToast(`📋 ${sim.cards.length} pulls copied with exact card art (Moxfield/TTS format)!`, false, 3000, true);
            } else {
                alert("Pulls decklist copied to clipboard!");
            }
        });
    };

    function buildBoosterPullsDeckText(includeAutoLands = false) {
        if (!currentSimulation || !currentSimulation.cards || currentSimulation.cards.length === 0) return { text: '', title: 'Booster Sealed' };
        const sim = currentSimulation;
        const playableCards = sim.cards.filter(c => !c.isArtCard);
        const legendaries = playableCards.filter(c => (c.type_line || '').includes('Legendary') && (c.type_line || '').includes('Creature'));
        const sortedHits = [...playableCards].sort((a, b) => getCardPrice(b, sim.market) - getCardPrice(a, sim.market));
        const commanderCard = legendaries[0] || sortedHits[0] || playableCards[0];

        const counts = new Map();
        let commanderAdded = false;
        const lines = [];

        playableCards.forEach(c => {
            if (!commanderAdded && commanderCard && c.name === commanderCard.name) {
                lines.push(`1 ${c.name} *CMDR*`);
                commanderAdded = true;
                return;
            }
            counts.set(c.name, (counts.get(c.name) || 0) + 1);
        });

        for (const [name, count] of counts.entries()) {
            lines.push(`${count} ${name}`);
        }

        if (includeAutoLands && playableCards.length < 40) {
            lines.push('4 Plains', '4 Island', '4 Swamp', '4 Mountain', '4 Forest');
        }

        return {
            text: lines.join('\n'),
            title: `${sim.setObj?.code?.toUpperCase() || 'MTG'} Sealed (${commanderCard ? commanderCard.name : 'Pool'})`
        };
    }

    window.playBoosterPullsInArena = () => {
        const { text, title } = buildBoosterPullsDeckText(true);
        if (!text) return;
        const modal = document.getElementById('boosterSimulatorModal');
        if (modal) {
            modal.classList.remove('show');
            modal.style.display = 'none';
        }
        if (window.openCommanderArena) {
            window.openCommanderArena(text, title);
        }
    };

    window.openBoosterPullsInBuilder = () => {
        const { text, title } = buildBoosterPullsDeckText(false);
        if (!text) return;
        const modal = document.getElementById('boosterSimulatorModal');
        if (modal) {
            modal.classList.remove('show');
            modal.style.display = 'none';
        }
        if (window.openDeckBuilderView) {
            window.openDeckBuilderView({ preloadDeckText: text, deckName: title });
        }
    };

    window.saveBoosterPullsToCollection = () => {
        if (!currentSimulation || !currentSimulation.cards || currentSimulation.cards.length === 0) return;
        const playable = currentSimulation.cards.filter(c => !c.isArtCard);
        if (window.addPullsToCollectionGlobal) {
            window.addPullsToCollectionGlobal(playable, `${currentSimulation.setObj?.name || 'Booster'} Pulls`);
        } else if (window.boosterUtils?.showToast) {
            window.boosterUtils.showToast(`✅ Saved ${playable.length} cards to Collection!`, false, 3000, true);
        }
    };

    window.printBoosterTopHits = () => {
        if (!currentSimulation || !currentSimulation.cards || currentSimulation.cards.length === 0) return;
        const hits = currentSimulation.cards
            .filter(c => !c.isArtCard && (c.rarity === 'mythic' || c.rarity === 'rare' || c.isFoil))
            .map(c => ({ name: c.name, quantity: 1, imageUrl: c.image, type_line: c.type_line || '' }));
        const pool = hits.length > 0 ? hits : currentSimulation.cards.slice(0, 9).map(c => ({ name: c.name, quantity: 1, imageUrl: c.image }));
        if (window.openProxyPrinterModal) {
            window.openProxyPrinterModal(pool, `${currentSimulation.setObj?.code?.toUpperCase() || 'Booster'} Hits Proxy Sheet`);
        }
    };
}

// Filtering & Sorting handlers
export function setSortMode(mode) {
    currentSortMode = mode;
    document.querySelectorAll('.booster-sort-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.sort === mode);
    });
    if (currentSimulation) renderSimulationResults(currentSimulation);
}

export function setFilterMode(filter) {
    currentFilter = filter;
    document.querySelectorAll('.booster-filter-chip').forEach(chip => {
        chip.classList.toggle('active', chip.dataset.filter === filter);
    });
    if (currentSimulation) renderSimulationResults(currentSimulation);
}
