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
                    const res = await fetch('./commander-precons.json?v=12.18');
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
                    const popRes = await fetch('./archidekt-popular-decks.json?v=12.18');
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

        window.loadBuildDeckIntoComparator = typeof loadBuildDeckIntoComparator === 'function' ? loadBuildDeckIntoComparator : () => {};
        window.renderBuildSection = typeof renderBuildSection === 'function' ? renderBuildSection : () => {};
        window.switchBuildSubTab = typeof switchBuildSubTab === 'function' ? switchBuildSubTab : () => {};
        window.setBuildThreshold = typeof setBuildThreshold === 'function' ? setBuildThreshold : () => {};
        window.setBuildFilter = typeof setBuildFilter === 'function' ? setBuildFilter : () => {};
        window.toggleMissingDrawer = typeof toggleMissingDrawer === 'function' ? toggleMissingDrawer : () => {};
        window.startBuildingAroundCommander = typeof startBuildingAroundCommander === 'function' ? startBuildingAroundCommander : () => {};
        window.getOwnedCommandersList = typeof getOwnedCommandersList === 'function' ? getOwnedCommandersList : () => [];
        window.populateOwnedCommandersUI = typeof populateOwnedCommandersUI === 'function' ? populateOwnedCommandersUI : () => {};
        window.selectAndSearchCommander = typeof selectAndSearchCommander === 'function' ? selectAndSearchCommander : () => {};
        window.executeRealtimeCommanderSearch = typeof executeRealtimeCommanderSearch === 'function' ? executeRealtimeCommanderSearch : () => {};
        window.quickScanTopOwnedCommanders = typeof quickScanTopOwnedCommanders === 'function' ? quickScanTopOwnedCommanders : () => {};
        window.clearRealtimeSearchResults = typeof clearRealtimeSearchResults === 'function' ? clearRealtimeSearchResults : () => {};
