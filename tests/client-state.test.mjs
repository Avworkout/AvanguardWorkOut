// Unione tra stato locale dell'atleta e stato scaricato dal cloud (client/js/state.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../client/js/state.js';

function reset(over = {}) {
    store.replaceAppState({ ...store.createBlankAppState({ keepAppearance: false }), ...over });
}

test('le schede del PT si aggiornano senza toccare i carichi dell\'atleta', () => {
    reset({ logs: { w1_p1_d1_e1: '80' } });

    store.applyPtOwnedState({ users: [{ id: 'p1', isPtPlan: true, days: [] }], logs: {} });

    assert.deepEqual(store.appState.logs, { w1_p1_d1_e1: '80' });
    assert.equal(store.appState.currentUserId, 'p1');
});

test('le azioni in coda restano sopra le segnalazioni del cloud', () => {
    reset({
        pendingDislikes: {
            nuova: { action: 'upsert', at: 10, reason: 'spalla' },
            tolta: { action: 'remove', at: 10 },
        },
    });

    store.applyCloudDislikes({ dislikes: { tolta: { reason: 'ginocchio' }, altra: { reason: 'schiena' } } });

    assert.deepEqual(store.appState.dislikes, {
        altra: { reason: 'schiena' },
        nuova: { reason: 'spalla', updatedAt: 10 },
    });
});

test('un\'azione supera la versione vista anche con l\'orologio indietro', () => {
    const future = Date.now() + 60_000;
    reset({ dislikes: { k1: { reason: 'ginocchio', updatedAt: future } } });

    store.queueDislikeChange('k1', 'remove');

    assert.equal(store.appState.pendingDislikes.k1.at, future + 1);
    assert.deepEqual(store.appState.dislikes, {});
});
