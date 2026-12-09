import { db } from './firebase-setup.js?v=12.10';
import { ref, runTransaction, update, get } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-database.js";
import { escapeHtml, safeHttpUrl, delegateEvent } from './security-utils.js?v=12.10';

export function renderSnakeDraft(activeDraft, container, s, currentPlayerId, players, utils) {
    const turnIndex = activeDraft.turn || 0;
    const pickOrder = activeDraft.pickOrder || [];
    const isMyTurn = pickOrder[turnIndex] === currentPlayerId;
    const currentPickerName = players[pickOrder[turnIndex]]?.name || "Someone";

    const myDrafted = activeDraft.drafted && activeDraft.drafted[currentPlayerId] ? activeDraft.drafted[currentPlayerId] : [];
    let draftedHtml = '';
    if (myDrafted.length > 0) {
        draftedHtml = `
            <details style="margin: 0 auto 20px auto; background: #151515; padding: 10px 15px; border-radius: 8px; border: 1px solid #333; text-align: left; max-width: 600px;">
                <summary style="color:var(--gold); cursor:pointer; font-family:'Segoe UI'; outline:none; font-weight:bold;">Your Drafted Commanders (${myDrafted.length}/${Number(activeDraft.draftGoal) || 0})</summary>
                <div style="display:flex; gap:10px; overflow-x:auto; padding-top:15px; padding-bottom:5px;">
                    ${myDrafted.map(c => `
                        <div style="flex-shrink:0; text-align:center; width:90px;">
                            <img src="${escapeHtml(safeHttpUrl(c.image_uris?.normal || c.image1, ''))}" style="width:100%; border-radius:4px; border:1px solid #555;" title="${escapeHtml(c.name)}" alt="${escapeHtml(c.name)}">
                            <div style="font-size:0.7rem; color:#ccc; margin-top:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(c.name)}</div>
                        </div>
                    `).join('')}
                </div>
            </details>
        `;
    }
    
    // --- TRACKER HTML ---
    let trackerHtml = `<div style="display:flex; gap:10px; overflow-x:auto; padding:10px; margin-bottom:20px; background:rgba(0,0,0,0.4); border-radius:8px; border:1px solid rgba(212, 175, 55, 0.2); justify-content:flex-start; align-items:center;">`;
    const upcomingTurns = pickOrder.slice(turnIndex, turnIndex + 5);
    upcomingTurns.forEach((pid, idx) => {
        const p = players[pid];
        const rawAvatar = p?.avatar || '';
        const avatar = rawAvatar === 'icon.png' ? 'icon.png' : safeHttpUrl(rawAvatar, 'icon.png', { allowRelative: true });
        const isCurrent = idx === 0;
        trackerHtml += `
            <div style="display:flex; flex-direction:column; align-items:center; opacity:${isCurrent ? '1' : '0.5'}; transform:${isCurrent ? 'scale(1.05)' : 'scale(0.95)'}; transition:all 0.3s ease; min-width:60px;">
                <img src="${escapeHtml(avatar)}" style="width:40px; height:40px; border-radius:50%; border:2px solid ${isCurrent ? 'var(--gold)' : '#555'}; object-fit:cover; box-shadow:${isCurrent ? '0 0 10px var(--gold)' : 'none'};" alt="${escapeHtml(p?.name || 'Player')}">
                <span style="font-size:0.7rem; color:${isCurrent ? 'var(--gold)' : '#aaa'}; margin-top:4px; font-weight:${isCurrent ? 'bold' : 'normal'}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:60px;">${escapeHtml(p?.name || 'Player')}</span>
            </div>
        `;
        if (idx < upcomingTurns.length - 1) {
            trackerHtml += `<div style="color:#555; font-size:1.2rem;">➔</div>`;
        }
    });
    if (pickOrder.length - turnIndex > 5) {
        trackerHtml += `<div style="color:#777; font-size:0.8rem; margin-left:5px; white-space:nowrap;">+${pickOrder.length - turnIndex - 5} more</div>`;
    }
    trackerHtml += `</div>`;

    let html = `<div style="text-align:center; margin-bottom:20px; width: 100%;">
        <h2 style="color:var(--gold); font-family:Cinzel;">Face-Up Snake Draft</h2>
        <h3 style="color:${isMyTurn ? '#2ecc71' : '#aaa'}; margin-bottom:15px;">Round ${Math.floor(turnIndex / Math.max(1, (activeDraft.playerOrder || []).length)) + 1} - ${isMyTurn ? 'Your Turn to Pick!' : `Waiting on ${escapeHtml(currentPickerName)}...`}</h3>
        ${trackerHtml}
        ${draftedHtml}
    </div>`;

    html += `<div style="display:flex; flex-wrap:wrap; justify-content:center; gap:15px; width:100%;">`;
    (activeDraft.pool || []).forEach((card) => {
        const img = safeHttpUrl(card.image_uris?.normal || card.image1, '');
        const safeName = escapeHtml(card.name);
        const edhrecSlug = String(card.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const edhrecLink = safeHttpUrl(`https://edhrec.com/commanders/${encodeURIComponent(edhrecSlug)}`, '#');
        const safeRank = escapeHtml(card.display_rank || 'Unranked');
        html += `
            <div class="option-card revealed" style="width:220px; padding:15px; ${!isMyTurn ? 'opacity:0.6;' : ''}">
                <a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" title="View on EDHREC">
                    <img src="${escapeHtml(img)}" class="commander-img" style="margin-top:0;" loading="lazy" alt="${safeName}">
                </a>
                <p class="rank-tag" style="color:var(--gold); font-weight:bold; font-size: 0.95rem; margin: 10px 0 5px 0;">EDHREC Rank: #${safeRank}</p>
                ${isMyTurn ? `<button type="button" class="select-btn" style="width:100%; margin-top:5px; font-size:0.8rem;" data-draft-action="snake_pick" data-card-name="${safeName}">Draft ${safeName}</button>` : ''}
            </div>
        `;
    });
    html += `</div>`;
    container.innerHTML = html;

    delegateEvent(container, 'click', '[data-draft-action="snake_pick"]', (event, btn) => {
        if (typeof window.interactiveDraftAction === 'function') {
            window.interactiveDraftAction('snake_pick', btn.dataset.cardName, event);
        }
    });
}

export async function handleSnakePick(cardName, currentRoom, currentPlayerId, utils) {
    const draftRef = ref(db, `rooms/${currentRoom}/activeDraft`);
    await runTransaction(draftRef, (draft) => {
        if (!draft || !draft.pickOrder || draft.pickOrder[draft.turn] !== currentPlayerId) return draft;
        const cardIndex = (draft.pool || []).findIndex(c => c.name === cardName);
        if (cardIndex === -1) return draft;

        const draftedCard = draft.pool.splice(cardIndex, 1)[0];
        if (!draft.drafted) draft.drafted = {};
        if (!draft.drafted[currentPlayerId]) draft.drafted[currentPlayerId] = [];
        draft.drafted[currentPlayerId].push(draftedCard);
        draft.turn += 1;
        if (draft.turn >= draft.pickOrder.length) draft.isComplete = true;
        return draft;
    });

    const snap = await get(draftRef);
    if (snap.val()?.isComplete) {
        let updates = {};
        snap.val().playerOrder.forEach(pid => updates[`rooms/${currentRoom}/players/${pid}/generated`] = snap.val().drafted[pid]);
        updates[`rooms/${currentRoom}/activeDraft`] = null; // Clear the draft session
        await update(ref(db), updates);
    }
}