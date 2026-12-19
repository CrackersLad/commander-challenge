        // ==================== AI DECK OPTIMIZER LOGIC ====================

        let currentAiAnalysis = null;
        let aiAnalysisInterval = null;
        let activeAiDeckId = null;

        function toggleAiApiKeyDrawer() {
            const drawer = document.getElementById('aiApiKeyDrawer');
            if (!drawer) return;
            const isHidden = drawer.style.display === 'none';
            drawer.style.display = isHidden ? 'block' : 'none';
            if (isHidden) {
                const saved = getGeminiKeyLocal() || '';
                const input = document.getElementById('geminiApiKeyInput');
                if (input) input.value = saved;
                updateAiApiKeyStatus();
            }
        }

        function updateAiApiKeyStatus() {
            const status = document.getElementById('geminiApiKeyStatus');
            const saved = getGeminiKeyLocal();
            if (status) {
                if (saved) {
                    status.innerHTML = `<span style="color: #10b981; font-weight: 700;">✅ Custom API Key active (${escapeHtml(saved.substring(0, 6))}...${escapeHtml(saved.substring(saved.length - 4))}).</span>`;
                } else {
                    status.textContent = 'Optional. If left blank, the server-configured API key is used.';
                }
            }
        }

        function saveGeminiApiKey() {
            const input = document.getElementById('geminiApiKeyInput');
            const val = (input?.value || '').trim();
            setGeminiKeyLocal(val);
            if (val) {
                showToast("Gemini API key saved (session only)!");
            } else {
                showToast("Cleared custom API key.");
            }
            updateAiApiKeyStatus();
        }

        function openAiOptimizer(deckId) {
            const modal = document.getElementById('aiOptimizerModal');
            if (!modal) return;

            modal.style.display = 'flex';

            if (!currentDecksData || currentDecksData.length === 0) {
                renderAiNoDecksPrompt();
                return;
            }

            sanitizeDeckCommanders(currentDecksData);

            let targetId = deckId;
            if (!targetId || targetId === 'all') {
                if (activeDeckViewId && activeDeckViewId !== 'all') {
                    targetId = activeDeckViewId;
                } else {
                    const validDeck = currentDecksData.find(d => !d.error);
                    if (validDeck) targetId = validDeck.id;
                }
            }

            const targetDeck = currentDecksData.find(d => String(d.id) === String(targetId) && !d.error) || currentDecksData.find(d => !d.error);
            if (targetDeck) {
                activeAiDeckId = targetDeck.id;
            }

            renderAiSetupScreen();
        }

        function renderAiNoDecksPrompt() {
            const bodyEl = document.getElementById('aiModalBody');
            document.getElementById('aiModalDeckTitle').textContent = "Deck Improvement Assistant";
            document.getElementById('aiModalDeckSubtitle').textContent = "AI-powered collection upgrade recommendations";
            if (bodyEl) {
                bodyEl.innerHTML = `
                    <div style="padding: 3rem 1.5rem; text-align: center;">
                        <div style="font-size: 3.2rem; margin-bottom: 0.75rem;">🃏</div>
                        <h4 style="margin: 0 0 0.5rem 0; font-size: 1.25rem; font-weight: 800;">No Decks Scanned Yet</h4>
                        <p style="margin: 0 auto 1.5rem auto; max-width: 480px; font-size: 0.92rem; color: var(--text-muted); line-height: 1.55;">
                            Please scan your decks and collection on the main page first so Gemini AI can evaluate your cards.
                        </p>
                        <button type="button" class="main-btn" style="max-width: 260px; margin: 0 auto;" onclick="closeAiOptimizer(); runComparison();">
                            🚀 Scan & Compare Decks
                        </button>
                    </div>`;
            }
        }

        let activeAiDeckGoal = '';

        function populateAiDeckSelector() {
            // Helper function for deck selector updates
            if (document.getElementById('aiOptimizerModal')?.style.display === 'flex') {
                renderAiSetupScreen();
            }
        }

        function renderAiSetupScreen() {
            const bodyEl = document.getElementById('aiModalBody');
            if (!bodyEl) return;

            const targetDeck = currentDecksData.find(d => String(d.id) === String(activeAiDeckId)) || currentDecksData.find(d => !d.error);
            if (targetDeck) activeAiDeckId = targetDeck.id;

            document.getElementById('aiModalDeckTitle').textContent = "Deck Improvement Assistant";
            document.getElementById('aiModalDeckSubtitle').textContent = `Evaluating against ${currentCollectionData.length} collection cards`;

            const savedKey = getGeminiKeyLocal() || '';
            const savedGoal = (targetDeck ? localStorage.getItem('archidekt_ai_goal_' + targetDeck.id) : '') || '';

            let deckOptionsHtml = '';
            currentDecksData.forEach(d => {
                if (d.error) return;
                const isSelected = String(d.id) === String(activeAiDeckId) ? 'selected' : '';
                deckOptionsHtml += `<option value="${escapeHtml(d.id)}" ${isSelected}>${escapeHtml(d.name)} (${Number(d.ownedCards) || 0}/${Number(d.totalCards) || 0} cards - ${Number(d.percentComplete) || 0}%)</option>`;
            });

            bodyEl.innerHTML = `
                <div style="max-width: 600px; margin: 0 auto; display: flex; flex-direction: column; gap: 1.15rem; padding: 0.5rem 0;">
                    
                    <!-- 1. Deck Selector -->
                    <div style="background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.15rem;">
                        <label style="font-weight: 800; font-size: 0.95rem; margin-bottom: 0.5rem; display: flex; align-items: center; gap: 0.4rem;">
                            <span>🎯</span> 1. Select Deck to Optimize:
                        </label>
                        <select id="aiDeckPicker" style="width: 100%; font-size: 0.95rem; font-weight: 700; padding: 0.6rem 0.85rem; background-color: var(--card-bg); color: var(--text-color); border: 1px solid var(--border-color); border-radius: 8px; cursor: pointer;" onchange="onAiDeckPickerChange(this.value)">
                            ${deckOptionsHtml}
                        </select>
                        <div id="aiDeckPickerStats" style="margin-top: 0.65rem; font-size: 0.84rem; color: var(--text-muted); display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: center;">
                            ${targetDeck && targetDeck.commander ? `<span style="display: inline-flex; align-items: center; gap: 0.3rem; background: rgba(168, 85, 247, 0.15); border: 1px solid rgba(168, 85, 247, 0.35); padding: 0.15rem 0.55rem; border-radius: 6px; font-weight: 700; color: #c084fc;">👑 ${escapeHtml(targetDeck.commander)}</span> • ` : ''}
                            <span>✅ ${targetDeck ? Number(targetDeck.ownedCards) || 0 : 0} Owned</span> • 
                            <span>❌ ${targetDeck ? Number(targetDeck.missingCards) || 0 : 0} Missing</span> • 
                            <span>📦 ${currentCollectionData.length} Collection Cards Pool</span>
                        </div>
                    </div>

                    <!-- 2. Deck Aim & Custom Strategy Directive (Optional) -->
                    <div style="background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.15rem;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.4rem;">
                            <label style="font-weight: 800; font-size: 0.95rem; margin: 0; display: flex; align-items: center; gap: 0.4rem;">
                                <span>💡</span> 2. Deck Aim / Strategy Focus (Optional):
                            </label>
                            <span style="font-size: 0.76rem; color: #a855f7; font-weight: 700;">Custom AI Directive</span>
                        </div>
                        <input type="text" id="aiDeckGoalInput" value="${escapeHtml(savedGoal)}" placeholder="e.g. Keep budget casual, focus on sacrifice synergy, lower mana curve, power bracket 6-7..." style="width: 100%; font-size: 0.9rem; padding: 0.6rem 0.85rem; background: var(--card-bg); color: var(--text-color); border: 1px solid var(--border-color); border-radius: 8px;" oninput="onAiDeckGoalInput(this.value)">
                        
                        <!-- Quick Goal Presets -->
                        <div style="margin-top: 0.65rem; display: flex; flex-wrap: wrap; gap: 0.35rem; align-items: center;">
                            <span style="font-size: 0.76rem; color: var(--text-muted); font-weight: 700; margin-right: 0.2rem;">Quick Presets:</span>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('⚡ Lower mana curve & speed up tempo')">⚡ Lower Curve</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('🛡️ More instant-speed interaction & removal')">🛡️ Interaction</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('📜 Card draw engines & card advantage')">📜 Card Draw</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('💀 Aristocrats & sacrifice mechanics')">💀 Aristocrats</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('🎲 Casual / Mid-Power Bracket (Power Level 6-7)')">🎲 Casual (6-7)</button>
                            <button type="button" class="secondary-btn" style="font-size: 0.75rem; padding: 0.22rem 0.55rem; border-radius: 16px;" onclick="setAiGoalPreset('🏆 High power & competitive win conditions')">🏆 High Power</button>
                        </div>
                        <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 0.5rem; line-height: 1.4;">
                            Tell the AI if you want to aim for a specific budget, power level bracket, mechanic (e.g. tokens, counters, mill, recursion), or playstyle.
                        </div>
                    </div>

                    <!-- 3. Gemini API Key Configuration (Optional) -->
                    <div style="background: var(--bg-color); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.15rem;">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.5rem;">
                            <label style="font-weight: 800; font-size: 0.95rem; margin: 0; display: flex; align-items: center; gap: 0.4rem;">
                                <span>🔑</span> 3. Gemini API Key (Optional):
                            </label>
                            <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer" style="font-size: 0.82rem; color: #a855f7; text-decoration: none; font-weight: 700;">
                                Get Free Key ↗
                            </a>
                        </div>
                        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                            <input type="password" id="aiApiKeyField" value="${escapeHtml(savedKey)}" placeholder="Optional: Paste Gemini key for AI commentary..." style="flex: 1; min-width: 220px; font-size: 0.9rem; padding: 0.55rem 0.85rem;" oninput="onAiApiKeyInput(this.value)">
                            <button type="button" class="secondary-btn" onclick="toggleApiKeyVisibility()" style="padding: 0.55rem 0.85rem; font-size: 0.85rem;" id="btnToggleKeyVis">👁️ Show</button>
                        </div>
                        <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.55rem; line-height: 1.45;">
                            ⚡ <strong>100% Automatic:</strong> Works automatically using the built-in Magic strategy engine. Adding a free Gemini key is completely optional if you want personalized AI strategic commentary.
                        </div>
                    </div>

                    <!-- 4. Launch Analysis Button -->
                    <div>
                        <button type="button" class="main-btn" onclick="startAiAnalysis()" style="background: linear-gradient(135deg, #8b5cf6, #6366f1); color: white; box-shadow: 0 4px 16px rgba(139, 92, 246, 0.35); font-size: 1.05rem; padding: 0.9rem 1.5rem; border-radius: 10px;">
                            <span>✨</span> Find Improvements from Collection
                        </button>
                    </div>
                </div>`;
        }

        function onAiDeckPickerChange(deckId) {
            activeAiDeckId = deckId;
            const targetDeck = currentDecksData.find(d => String(d.id) === String(deckId));
            const statsEl = document.getElementById('aiDeckPickerStats');
            if (statsEl && targetDeck) {
                const cmdrBadge = targetDeck.commander
                    ? `<span style="display: inline-flex; align-items: center; gap: 0.3rem; background: rgba(168, 85, 247, 0.15); border: 1px solid rgba(168, 85, 247, 0.35); padding: 0.15rem 0.55rem; border-radius: 6px; font-weight: 700; color: #c084fc;">👑 ${escapeHtml(targetDeck.commander)}</span> • `
                    : '';
                statsEl.innerHTML = `
                    ${cmdrBadge}
                    <span>✅ ${targetDeck.ownedCards} Owned</span> • 
                    <span>❌ ${targetDeck.missingCards} Missing</span> • 
                    <span>📦 ${currentCollectionData.length} Collection Cards Pool</span>`;
            }
            const goalInput = document.getElementById('aiDeckGoalInput');
            if (goalInput && targetDeck) {
                goalInput.value = localStorage.getItem('archidekt_ai_goal_' + targetDeck.id) || '';
            }
        }

        function onAiDeckGoalInput(val) {
            activeAiDeckGoal = (val || '').trim();
            if (activeAiDeckId) {
                if (activeAiDeckGoal) {
                    localStorage.setItem('archidekt_ai_goal_' + activeAiDeckId, activeAiDeckGoal);
                } else {
                    localStorage.removeItem('archidekt_ai_goal_' + activeAiDeckId);
                }
            }
        }

        function setAiGoalPreset(val) {
            const input = document.getElementById('aiDeckGoalInput');
            if (input) {
                input.value = val;
                onAiDeckGoalInput(val);
            }
        }

        function onAiApiKeyInput(val) {
            setGeminiKeyLocal(val);
        }

        function toggleApiKeyVisibility() {
            const input = document.getElementById('aiApiKeyField');
            const btn = document.getElementById('btnToggleKeyVis');
            if (!input || !btn) return;
            if (input.type === 'password') {
                input.type = 'text';
                btn.textContent = '🔒 Hide';
            } else {
                input.type = 'password';
                btn.textContent = '👁️ Show';
            }
        }

        function startAiAnalysis() {
            try {
                const picker = document.getElementById('aiDeckPicker');
                if (picker && picker.value) {
                    activeAiDeckId = picker.value;
                }

                const goalInput = document.getElementById('aiDeckGoalInput');
                activeAiDeckGoal = (goalInput?.value || '').trim() || (activeAiDeckId ? localStorage.getItem('archidekt_ai_goal_' + activeAiDeckId) || '' : '');
                if (activeAiDeckId && activeAiDeckGoal) {
                    localStorage.setItem('archidekt_ai_goal_' + activeAiDeckId, activeAiDeckGoal);
                }

                const keyInput = document.getElementById('aiApiKeyField');
                const enteredKey = (keyInput?.value || '').trim() || getGeminiKeyLocal() || '';

                if (enteredKey) {
                    setGeminiKeyLocal(enteredKey);
                }

                const targetDeck = currentDecksData.find(d => String(d.id) === String(activeAiDeckId));
                if (!targetDeck || targetDeck.error) {
                    alert("Please select a valid deck first.");
                    return;
                }

                const bodyEl = document.getElementById('aiModalBody');
                const titleEl = document.getElementById('aiModalDeckTitle');
                if (titleEl) titleEl.textContent = targetDeck.name || "Deck Improvement Assistant";
                const subTitleEl = document.getElementById('aiModalDeckSubtitle');
                if (subTitleEl) subTitleEl.textContent = activeAiDeckGoal ? `Aim: "${activeAiDeckGoal}" • ${currentCollectionData.length} collection cards` : `Evaluating against ${currentCollectionData.length} collection cards`;

                if (bodyEl) {
                    bodyEl.innerHTML = `
                        <div class="collection-progress-card" style="margin: 0.5rem 0;">
                            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 1.25rem; flex-wrap: wrap; gap: 0.5rem;">
                                <div style="display: inline-flex; align-items: center; gap: 0.5rem; background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 999px; padding: 0.3rem 0.85rem; font-size: 0.78rem; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 0.05em;">
                                    <span class="pulse-dot" style="background: #c084fc;"></span> <span id="aiOptBadge">Analyzing Synergy</span>
                                </div>
                                <div id="aiOptEta" style="font-size: 0.85rem; font-weight: 600; color: var(--text-muted); font-family: monospace;">
                                    Elapsed: 0s
                                </div>
                            </div>

                            <h3 id="aiOptTitle" style="margin: 0 0 0.4rem 0; font-size: 1.35rem; font-weight: 800; color: var(--text-color); text-align: left;">
                                Optimizing "${escapeHtml(targetDeck.name)}"...
                            </h3>
                            <p id="aiOptStatus" style="margin: 0 0 1.25rem 0; font-size: 0.92rem; color: var(--text-muted); line-height: 1.4; text-align: left;">
                                ${targetDeck.commander ? `<span style="color: #c084fc; font-weight: 700;">👑 ${escapeHtml(targetDeck.commander)}</span> • ` : ''}${activeAiDeckGoal ? `Aim: "${escapeHtml(activeAiDeckGoal)}" • ` : ''}Scanning your collection for high-synergy upgrades...
                            </p>

                            <div class="collection-progress-wrap">
                                <div class="collection-progress-track">
                                    <div id="aiOptBarFill" class="collection-progress-fill" style="width: 15%; background: linear-gradient(90deg, #8b5cf6, #ec4899);">
                                        <div class="collection-progress-shimmer"></div>
                                    </div>
                                </div>
                                <div class="collection-progress-labels">
                                    <span id="aiOptDetail" style="font-weight: 700; color: #c084fc;">Scanning card synergies...</span>
                                    <span id="aiOptPct" style="font-weight: 800; font-size: 1.1rem; color: var(--text-color); font-family: monospace;">15%</span>
                                    <span id="aiOptPhase" style="color: var(--text-muted); font-family: monospace;">Phase 1 / 4</span>
                                </div>
                            </div>

                            <div class="collection-milestones">
                                <div class="milestone-step active" id="aiStepCurve">
                                    <span class="milestone-num">1</span>
                                    <span class="milestone-txt">Mana Curve</span>
                                </div>
                                <div class="milestone-step" id="aiStepPool">
                                    <span class="milestone-num">2</span>
                                    <span class="milestone-txt">EDHREC Meta</span>
                                </div>
                                <div class="milestone-step" id="aiStepSynergy">
                                    <span class="milestone-num">3</span>
                                    <span class="milestone-txt">Synergy Engine</span>
                                </div>
                                <div class="milestone-step" id="aiStepRecommend">
                                    <span class="milestone-num">4</span>
                                    <span class="milestone-txt">AI Swaps</span>
                                </div>
                            </div>
                        </div>`;
                }

                runAiDeckAnalysis();
            } catch (err) {
                console.error("startAiAnalysis failed:", err);
                renderAiError(err.message || "Failed to initialize AI optimizer.");
            }
        }

        function closeAiOptimizer() {
            const modal = document.getElementById('aiOptimizerModal');
            if (modal) modal.style.display = 'none';
            if (aiAnalysisInterval) {
                clearInterval(aiAnalysisInterval);
                aiAnalysisInterval = null;
            }
        }

        async function runAiDeckAnalysis() {
            const bodyEl = document.getElementById('aiModalBody');
            if (!bodyEl) return;

            const targetDeck = currentDecksData.find(d => String(d.id) === String(activeAiDeckId));
            if (!targetDeck || targetDeck.error) {
                bodyEl.innerHTML = `
                    <div style="padding: 2.5rem 1.5rem; text-align: center; color: var(--status-missing);">
                        <div style="font-size: 2rem; margin-bottom: 0.5rem;">⚠️</div>
                        <div style="font-weight: 700; font-size: 1.1rem;">Unable to analyze this deck.</div>
                        <div style="font-size: 0.88rem; color: var(--text-muted); margin-top: 0.25rem;">${targetDeck ? escapeHtml(targetDeck.error) : 'Deck data not found.'}</div>
                    </div>`;
                return;
            }

            if (!currentCollectionData || currentCollectionData.length === 0) {
                bodyEl.innerHTML = `
                    <div style="padding: 2.5rem 1.5rem; text-align: center; color: var(--text-muted);">
                        <div style="font-size: 2rem; margin-bottom: 0.5rem;">📦</div>
                        <div style="font-weight: 700; font-size: 1.1rem;">No collection data available.</div>
                        <div style="font-size: 0.88rem; color: var(--text-muted); margin-top: 0.25rem;">Please enter your Archidekt Collection ID and run a scan first.</div>
                    </div>`;
                return;
            }

            const startTime = Date.now();
            let aiPct = 15;
            let aiStep = 1;

            if (aiAnalysisInterval) clearInterval(aiAnalysisInterval);
            aiAnalysisInterval = setInterval(() => {
                const elapsed = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                const etaEl = document.getElementById('aiOptEta');
                if (etaEl) etaEl.textContent = `Elapsed: ${elapsed}s`;

                const fillEl = document.getElementById('aiOptBarFill');
                const pctEl = document.getElementById('aiOptPct');
                const detailEl = document.getElementById('aiOptDetail');
                const phaseEl = document.getElementById('aiOptPhase');
                const statusEl = document.getElementById('aiOptStatus');
                const badgeEl = document.getElementById('aiOptBadge');

                if (elapsed >= 1 && elapsed < 3) {
                    aiPct = Math.min(48, aiPct + 6);
                    aiStep = 2;
                    if (detailEl) detailEl.textContent = 'Querying commander staples from EDHREC...';
                    if (phaseEl) phaseEl.textContent = 'Phase 2 / 4';
                    if (statusEl) statusEl.textContent = 'Matching your unused collection against top EDHREC commander decklists...';
                    if (badgeEl) badgeEl.textContent = 'EDHREC Meta';
                } else if (elapsed >= 3 && elapsed < 6) {
                    aiPct = Math.min(78, aiPct + 4);
                    aiStep = 3;
                    if (detailEl) detailEl.textContent = 'Evaluating tribal & mechanical synergy...';
                    if (phaseEl) phaseEl.textContent = 'Phase 3 / 4';
                    if (statusEl) statusEl.textContent = activeAiDeckGoal ? `Tailoring recommendations to match your aim: "${activeAiDeckGoal}"...` : 'Evaluating card advantage, removal & win condition density...';
                    if (badgeEl) badgeEl.textContent = 'Synergy Analysis';
                } else if (elapsed >= 6) {
                    aiPct = Math.min(94, aiPct + 1.5);
                    aiStep = 4;
                    if (detailEl) detailEl.textContent = 'Synthesizing recommendations & cuts...';
                    if (phaseEl) phaseEl.textContent = 'Phase 4 / 4';
                    if (statusEl) statusEl.textContent = 'Drafting strategic rationale and high-impact swaps...';
                    if (badgeEl) badgeEl.textContent = 'AI Synthesis';
                }

                if (fillEl) fillEl.style.width = `${Math.min(100, Math.max(0, aiPct))}%`;
                if (pctEl) pctEl.textContent = `${Math.round(aiPct)}%`;

                const stepIds = ['aiStepCurve', 'aiStepPool', 'aiStepSynergy', 'aiStepRecommend'];
                stepIds.forEach((id, idx) => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    const num = idx + 1;
                    el.classList.remove('active', 'done');
                    if (num < aiStep) el.classList.add('done');
                    else if (num === aiStep) el.classList.add('active');
                });
            }, 300);

            const savedApiKey = getGeminiKeyLocal() || undefined;

            try {
                const authHeaders = await getProtectedAuthHeaders({ 'Content-Type': 'application/json' });
                let response = await fetch('/suggestImprovements', {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({
                        deck: targetDeck,
                        collection: currentCollectionData,
                        apiKey: savedApiKey,
                        deckGoal: activeAiDeckGoal || undefined
                    })
                });

                // Fallback to direct cloud function endpoint if hosting rewrite is pending
                if (response.status === 404 || response.status === 502 || response.status === 504) {
                    console.warn("Hosting rewrite unavailable, falling back to direct cloud function URL...");
                    response = await fetch(getFnUrlLocal('suggestImprovements', 'https://us-central1-commander-challenge.cloudfunctions.net/suggestImprovements'), {
                        method: 'POST',
                        headers: authHeaders,
                        body: JSON.stringify({
                            deck: targetDeck,
                            collection: currentCollectionData,
                            apiKey: savedApiKey,
                            deckGoal: activeAiDeckGoal || undefined
                        })
                    });
                }

                if (aiAnalysisInterval) {
                    clearInterval(aiAnalysisInterval);
                    aiAnalysisInterval = null;
                }

                if (!response.ok) {
                    const errData = await response.json().catch(() => ({}));
                    const errMsg = errData.error || `Server returned HTTP ${response.status}`;
                    renderAiError(errMsg);
                    return;
                }

                const data = await response.json();
                if (!data || !data.analysis) {
                    renderAiError("Received empty or invalid analysis from Gemini AI.");
                    return;
                }

                currentAiAnalysis = data.analysis;
                renderAiAnalysisResults(targetDeck, data.analysis);
            } catch (err) {
                if (aiAnalysisInterval) {
                    clearInterval(aiAnalysisInterval);
                    aiAnalysisInterval = null;
                }
                renderAiError(err.message || "Failed to communicate with AI optimization service.");
            }
        }

        function renderAiError(errMsg) {
            const bodyEl = document.getElementById('aiModalBody');
            if (!bodyEl) return;

            bodyEl.innerHTML = `
                <div style="padding: 2.5rem 1.5rem; text-align: center;">
                    <div style="font-size: 2.5rem; margin-bottom: 0.75rem;">⚠️</div>
                    <div style="font-weight: 800; font-size: 1.15rem; color: var(--status-missing); margin-bottom: 0.5rem;">AI Optimization Notice</div>
                    <div style="font-size: 0.9rem; color: var(--text-color); max-width: 500px; margin: 0 auto 1.5rem auto; line-height: 1.5;">
                        ${escapeHtml(errMsg)}
                    </div>
                    <div style="display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap;">
                        <button type="button" class="secondary-btn" onclick="renderAiSetupScreen()" style="font-weight: 700; padding: 0.5rem 1.2rem;">
                            ⚙️ Check Settings & Key
                        </button>
                        <button type="button" class="main-btn" onclick="startAiAnalysis()" style="font-weight: 700; padding: 0.5rem 1.2rem; width: auto;">
                            🔄 Try Again
                        </button>
                    </div>
                </div>`;
        }

        function renderAiAnalysisResults(deck, analysis) {
            const bodyEl = document.getElementById('aiModalBody');
            if (!bodyEl) return;

            const suggestions = analysis.suggestions || [];
            const hasUpgrades = analysis.hasImprovements && suggestions.length > 0;

            let html = '';

            // Overall Deck Assessment Box
            const engineBadge = analysis.engine === 'gemini' 
                ? `<span style="background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 20px; padding: 0.2rem 0.65rem; font-size: 0.76rem; color: #34d399; font-weight: 700;">✨ Gemini AI</span>`
                : `<span style="background: rgba(99, 102, 241, 0.15); border: 1px solid rgba(99, 102, 241, 0.3); border-radius: 20px; padding: 0.2rem 0.65rem; font-size: 0.76rem; color: #818cf8; font-weight: 700;">🧠 MTG Synergy Engine</span>`;

            html += `
                <div class="ai-overall-banner">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.6rem;">
                        <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                            <span style="font-weight: 800; font-size: 0.95rem; color: #c084fc; text-transform: uppercase; letter-spacing: 0.04em;">
                                🎯 Archetype: ${escapeHtml(analysis.deckArchetype || 'Custom Strategy')}
                            </span>
                            ${engineBadge}
                        </div>
                        <div style="display: flex; gap: 0.4rem; flex-wrap: wrap;">
                            <button type="button" class="secondary-btn" onclick="renderAiSetupScreen()" style="padding: 0.25rem 0.65rem; font-size: 0.8rem;" title="Select another deck or edit aim">🎯 Switch / Edit Aim</button>
                            <button type="button" class="secondary-btn" onclick="startAiAnalysis()" style="padding: 0.25rem 0.65rem; font-size: 0.8rem;" title="Re-evaluate deck with AI">🔄 Re-analyze</button>
                            ${hasUpgrades ? `<button type="button" class="secondary-btn" onclick="copyAllAiSwaps()" style="padding: 0.25rem 0.65rem; font-size: 0.8rem;" title="Copy all suggested adds & cuts">📋 Copy Swaps</button>` : ''}
                        </div>
                    </div>
                    ${activeAiDeckGoal ? `<div style="display: inline-flex; align-items: center; gap: 0.35rem; background: rgba(168, 85, 247, 0.15); border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 20px; padding: 0.2rem 0.65rem; font-size: 0.78rem; color: #c084fc; font-weight: 700; margin-bottom: 0.6rem;"><span>🎯 Stated Aim:</span> "${escapeHtml(activeAiDeckGoal)}"</div>` : ''}
                    <div style="font-size: 0.92rem; line-height: 1.55; color: var(--text-color);">
                        ${escapeHtml(analysis.overallAssessment || 'Deck analysis complete.')}
                    </div>
                </div>`;

            // If No Improvements Found
            if (!hasUpgrades) {
                html += `
                    <div style="padding: 2.5rem 1.5rem; text-align: center; background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: 14px;">
                        <div style="font-size: 3rem; margin-bottom: 0.75rem;">🎉</div>
                        <h4 style="margin: 0 0 0.5rem 0; font-size: 1.3rem; font-weight: 800; color: #34d399;">No Improvements Needed!</h4>
                        <p style="margin: 0 auto 1.5rem auto; max-width: 580px; font-size: 0.92rem; color: var(--text-color); line-height: 1.55;">
                            ${escapeHtml(analysis.noImprovementsReason || 'All available cards in your collection were evaluated, and your decklist is already running an optimal configuration with your current pool.')}
                        </p>
                        <button type="button" class="secondary-btn" onclick="renderAiSetupScreen()" style="padding: 0.5rem 1.25rem; font-weight: 700; margin: 0 auto;">
                            🎯 Choose Another Deck
                        </button>
                    </div>`;
                bodyEl.innerHTML = html;
                return;
            }

            // Suggestions Header
            html += `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; flex-wrap: wrap; gap: 0.5rem;">
                    <div style="font-weight: 800; font-size: 1.05rem;">
                        💡 Recommended Upgrades from Collection (${suggestions.length})
                    </div>
                    <span style="font-size: 0.8rem; color: var(--text-muted);">
                        Click cards to copy • Hover to preview artwork
                    </span>
                </div>`;

            // Suggestions List
            html += '<div style="display: flex; flex-direction: column; gap: 0.5rem;">';
            suggestions.forEach((sug, idx) => {
                const impactClass = sug.impactRating === 'High' ? 'ai-impact-high' : (sug.impactRating === 'Medium' ? 'ai-impact-medium' : 'ai-impact-synergy');
                const impactLabel = sug.impactRating === 'High' ? '🚀 High Impact' : (sug.impactRating === 'Medium' ? '⚡ Good Upgrade' : '✨ Synergy Tech');

                html += `
                    <div class="ai-suggestion-card" id="aiSuggestionCard_${idx}">
                        <!-- Top Header: Add Card Info & Badges -->
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 0.5rem;">
                            <div style="display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;">
                                <span style="background: rgba(16, 185, 129, 0.2); color: #34d399; font-weight: 800; font-size: 0.82rem; padding: 0.2rem 0.5rem; border-radius: 6px; border: 1px solid rgba(16, 185, 129, 0.4);">+ ADD</span>
                                <span class="card-name" style="font-size: 1.08rem; font-weight: 800;" data-scryfall-card="${escapeHtml(sug.addCardName)}" data-hover-card="${escapeHtml(sug.addCardName)}" title="Click to view on Scryfall • Hover to preview card">${escapeHtml(sug.addCardName)} <span style="font-size: 0.75rem; color: #a855f7; opacity: 0.85;">↗</span></span>
                            </div>
                            <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
                                ${sug.cmdrSynergyBadge ? `<span class="badge" style="background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.38); color: #fbbf24; font-weight: 700;">${escapeHtml(sug.cmdrSynergyBadge)}</span>` : ''}
                                ${sug.category ? `<span class="badge" style="background: var(--card-hover); color: var(--text-color);">${escapeHtml(sug.category)}</span>` : ''}
                                <span class="ai-impact-badge ${impactClass}">${impactLabel}</span>
                            </div>
                        </div>

                        <!-- Why Add Description -->
                        <div style="margin-top: 0.75rem; font-size: 0.9rem; line-height: 1.55; color: var(--text-color);">
                            <strong>Why it improves the deck:</strong> ${escapeHtml(sug.whyAdd)}
                        </div>

                        <!-- Swap Recommendation Toggle Button -->
                        <div style="margin-top: 0.85rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
                            <button type="button" class="secondary-btn" id="btnSwapToggle_${idx}" data-swap-toggle-idx="${idx}" style="font-weight: 700; font-size: 0.82rem; padding: 0.35rem 0.75rem; border-color: rgba(168, 85, 247, 0.4); color: #c084fc; background: rgba(168, 85, 247, 0.08);">
                                🔄 Recommended Swap: Cut "${escapeHtml(sug.recommendedCut || 'Card')}" ▾
                            </button>
                            <span style="font-size: 0.78rem; color: var(--text-muted);">${sug.available ? `${Number(sug.available)} unused copy available` : 'Unused in other decks'}</span>
                        </div>

                        <!-- Expandable Swap Block -->
                        <div class="ai-swap-container" id="aiSwapBox_${idx}" style="display: block;">
                            <div class="ai-swap-grid">
                                <!-- + ADD Card Box -->
                                <div class="ai-card-pill-add">
                                    <div style="font-size: 0.75rem; font-weight: 800; color: #34d399; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 0.25rem;">+ Add into Deck</div>
                                    <div class="card-name" style="font-weight: 700; font-size: 0.95rem;" data-scryfall-card="${escapeHtml(sug.addCardName)}" data-hover-card="${escapeHtml(sug.addCardName)}" title="Click to view on Scryfall • Hover to preview card">${escapeHtml(sug.addCardName)} ↗</div>
                                </div>

                                <!-- Swap Arrow -->
                                <div style="text-align: center; color: var(--text-muted); font-size: 1.25rem; font-weight: 800;">
                                    ↔
                                </div>

                                <!-- ↔ CUT Card Box -->
                                <div class="ai-card-pill-cut">
                                    <div style="font-size: 0.75rem; font-weight: 800; color: #f87171; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 0.25rem;">↔ Cut from Deck</div>
                                    <div class="card-name" style="font-weight: 700; font-size: 0.95rem; color: #fca5a5;" data-scryfall-card="${escapeHtml(sug.recommendedCut)}" data-hover-card="${escapeHtml(sug.recommendedCut)}" title="Click to view on Scryfall • Hover to preview card">${escapeHtml(sug.recommendedCut)} ↗</div>
                                </div>
                            </div>

                            <!-- Why This Swap Is Better -->
                            <div class="ai-rationale-box">
                                <strong>Why this swap is an upgrade:</strong> ${escapeHtml(sug.whySwap)}
                            </div>

                            <!-- Alternative Cuts -->
                            ${sug.alternativeCuts && sug.alternativeCuts.length > 0 ? `
                                <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.35rem; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                                    <span>Alternative cuts:</span>
                                    ${sug.alternativeCuts.map(alt => `<span class="badge" style="cursor: pointer;" data-scryfall-card="${escapeHtml(alt)}" data-hover-card="${escapeHtml(alt)}" title="Click to view on Scryfall • Hover to preview card">${escapeHtml(alt)} ↗</span>`).join('')}
                                </div>
                            ` : ''}
                        </div>
                    </div>`;
            });
            html += '</div>';

            bodyEl.innerHTML = html;
            delegateEventLocal(bodyEl, 'click', '[data-scryfall-card]', (e, el) => openInScryfall(el.dataset.scryfallCard, e));
            delegateEventLocal(bodyEl, 'mouseenter', '[data-hover-card]', (_, el) => bindHoverName(el, el.dataset.hoverCard));
            delegateEventLocal(bodyEl, 'click', '[data-swap-toggle-idx]', (_, el) => toggleAiSwapView(Number(el.dataset.swapToggleIdx)));
        }

        function toggleAiSwapView(idx) {
            const box = document.getElementById(`aiSwapBox_${idx}`);
            const btn = document.getElementById(`btnSwapToggle_${idx}`);
            if (!box || !btn) return;
            const isHidden = box.style.display === 'none';
            box.style.display = isHidden ? 'block' : 'none';
            btn.textContent = `🔄 Recommended Swap: Cut "${(currentAiAnalysis?.suggestions?.[idx]?.recommendedCut || 'Card')}" ${isHidden ? '▾' : '▸'}`;
        }

        function copyCardText(name, event) {
            if (event) event.stopPropagation();
            navigator.clipboard.writeText(name)
                .then(() => showToast(`Copied "${name}"!`))
                .catch(() => { });
        }

        function copyAllAiSwaps() {
            if (!currentAiAnalysis || !currentAiAnalysis.suggestions || currentAiAnalysis.suggestions.length === 0) {
                showToast("No suggestions to copy.");
                return;
            }

            const targetDeck = currentDecksData.find(d => String(d.id) === String(activeAiDeckId));
            const deckName = targetDeck ? targetDeck.name : 'Deck';

            let text = `=== Gemini AI Suggested Improvements for ${deckName} ===\n`;
            text += `Archetype: ${currentAiAnalysis.deckArchetype || 'Custom'}\n`;
            if (activeAiDeckGoal) {
                text += `Stated Aim: "${activeAiDeckGoal}"\n`;
            }
            text += `\n`;

            currentAiAnalysis.suggestions.forEach((sug, i) => {
                text += `${i + 1}. + ADD: ${sug.addCardName}\n`;
                text += `   ↔ CUT: ${sug.recommendedCut}\n`;
                text += `   Why Add: ${sug.whyAdd}\n`;
                text += `   Why Swap: ${sug.whySwap}\n\n`;
            });

            navigator.clipboard.writeText(text)
                .then(() => showToast(`Copied ${currentAiAnalysis.suggestions.length} swaps to clipboard!`))
                .catch(() => showToast("Failed to copy swaps."));
        }

