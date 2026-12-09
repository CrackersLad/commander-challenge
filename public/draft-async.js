import { db } from './firebase-setup.js?v=12.10';
import { ref, runTransaction, update, get } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-database.js";
import { escapeHtml, safeHttpUrl, delegateEvent } from './security-utils.js?v=12.10';

export function renderAsyncDraft(activeDraft, container, s, currentPlayerId, players, utils) {
    const myQueue = activeDraft.queues ? activeDraft.queues[currentPlayerId] : [];
    const myDrafted = activeDraft.drafted ? activeDraft.drafted[currentPlayerId] : [];

    if (!myQueue || myQueue.length === 0) {
        let html = `<div style="text-align:center; margin-bottom:20px; width: 100%;">
            <h2 style="color:var(--gold); font-family:Cinzel;">Asynchronous Booster Draft</h2>
            <p style="color:#ccc;">Drafted: ${myDrafted ? myDrafted.length : 0} / ${Number(activeDraft.draftGoal) || 0}</p>
        </div>`;
        html += `<div style="text-align:center; color:#aaa; margin-top:40px; width:100%;"><span class="mana-spinner"></span> Waiting for the next pack...</div>`;
        container.innerHTML = html;
        return;
    }

    const currentPack = myQueue[0];
    
    let passingToHtml = '';
    if (activeDraft.playerOrder && activeDraft.playerOrder.length > 1) {
        if (currentPack.cards.length > 1) {
            const order = activeDraft.playerOrder;
            const nextPlayerId = order[(order.indexOf(currentPlayerId) + 1) % order.length];
            const nextPlayerName = players && players[nextPlayerId] ? players[nextPlayerId].name : "Next Player";
            passingToHtml = `<p style="color:#aaa; font-size: 0.95rem; margin-top: 5px;">Passes next to: <strong style="color:var(--gold);">${escapeHtml(nextPlayerName)}</strong></p>`;
        } else {
            passingToHtml = `<p style="color:#2ecc71; font-size: 0.95rem; margin-top: 5px;"><strong>Final pick of this pack!</strong></p>`;
        }
    }

    let html = `<div style="text-align:center; margin-bottom:20px; width: 100%;">
        <h2 style="color:var(--gold); font-family:Cinzel;">Asynchronous Booster Draft</h2>
        <p style="color:#ccc; margin-bottom: 5px;">Drafted: ${myDrafted ? myDrafted.length : 0} / ${Number(activeDraft.draftGoal) || 0}</p>
        ${passingToHtml}
    </div>`;

    html += `<div style="display:flex; flex-wrap:wrap; justify-content:center; gap:20px; width:100%;">`;
    currentPack.cards.forEach((card) => {
        const img = safeHttpUrl(card.image_uris?.normal || card.image1, '');
        const safeName = escapeHtml(card.name);
        const edhrecSlug = String(card.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const edhrecLink = safeHttpUrl(`https://edhrec.com/commanders/${encodeURIComponent(edhrecSlug)}`, '#');
        const safeRank = escapeHtml(card.display_rank || 'Unranked');
        html += `
            <div class="option-card revealed" style="width:220px; padding:15px;">
                <a href="${escapeHtml(edhrecLink)}" target="_blank" rel="noopener noreferrer" title="View on EDHREC">
                    <img src="${escapeHtml(img)}" class="commander-img" style="margin-top:0;" loading="lazy" alt="${safeName}">
                </a>
                <p class="rank-tag" style="color:var(--gold); font-weight:bold; font-size: 0.95rem; margin: 10px 0 5px 0;">EDHREC Rank: #${safeRank}</p>
                <button type="button" class="select-btn" style="width:100%; margin-top:5px; font-size:0.8rem;" data-draft-action="async_pick" data-pack-id="${escapeHtml(currentPack.id)}" data-card-name="${safeName}">Draft ${safeName}</button>
            </div>
        `;
    });
    html += `</div>`;
    container.innerHTML = html;

    delegateEvent(container, 'click', '[data-draft-action="async_pick"]', (event, btn) => {
        if (typeof window.interactiveDraftAction === 'function') {
            window.interactiveDraftAction('async_pick', {
                packId: btn.dataset.packId,
                cardName: btn.dataset.cardName
            }, event);
        }
    });
}

export async function handleAsyncPick(payload, currentRoom, currentPlayerId, utils) {
    const draftRef = ref(db, `rooms/${currentRoom}/activeDraft`);

    await runTransaction(draftRef, (draft) => {
        if (!draft || !draft.queues || !draft.queues[currentPlayerId]) return draft;
        const myQueue = draft.queues[currentPlayerId];
        if (myQueue.length === 0 || myQueue[0].id !== payload.packId) return draft; // Sync check

        const pack = myQueue.shift(); 
        const cardIndex = pack.cards.findIndex(c => c.name === payload.cardName);
        if (cardIndex === -1) return draft;

        const draftedCard = pack.cards.splice(cardIndex, 1)[0];
        if (!draft.drafted) draft.drafted = {};
        if (!draft.drafted[currentPlayerId]) draft.drafted[currentPlayerId] = [];
        draft.drafted[currentPlayerId].push(draftedCard);

        if (pack.cards.length > 0) {
            const order = draft.playerOrder;
            const nextPlayerId = order[(order.indexOf(currentPlayerId) + 1) % order.length];
            if (!draft.queues[nextPlayerId]) draft.queues[nextPlayerId] = [];
            draft.queues[nextPlayerId].push(pack);
        }

        let allDone = true;
        for (let pid of draft.playerOrder) {
            if (!draft.drafted[pid] || draft.drafted[pid].length < draft.draftGoal) { allDone = false; break; }
        }
        if (allDone) draft.isComplete = true;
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