// L'elenco clienti non ha gli esercizi: l'editor deve scaricare la scheda completa prima di aprirsi,
// altrimenti mostrerebbe una scheda vuota e salvandola sovrascriverebbe quella vera.
import test from 'node:test';
import assert from 'node:assert/strict';

const stub = () => new Proxy(function () {}, {
    get: (_, key) => (key === Symbol.toPrimitive ? () => '' : stub()),
    apply: () => stub(),
});
const storage = { getItem: () => null, setItem() {}, removeItem() {}, length: 0, key: () => null };
globalThis.window = stub();
globalThis.document = stub();
globalThis.localStorage = storage;
globalThis.sessionStorage = storage;
globalThis.confirm = () => false;

const { openPlanEditorForClient } = await import('../admin/js/plan-editor.js');
const { adminState } = await import('../admin/js/state.js');

const days = [{ id: 'd1', name: 'Push', exercises: [{ id: 'e1', name: 'Panca piana', target: '3x10', progression: ['3x10'] }] }];
const summary = { id: 'p1', title: 'Scheda 1', total_weeks: 1, is_active: true, days_count: 1, exercises_count: 1 };
const full = { ...summary, days_json: days };
const client = { id: 'c1', name: 'Atleta', plans_history: [summary] };

function serve(plans, status = 200) {
    globalThis.fetch = async (url) => {
        assert.match(String(url), /\/api\/plans\?client_id=c1$|feedback_plan_id=/);
        return { ok: status === 200, status, headers: { get: () => '' }, json: async () => ({ plans, feedbacks: [] }) };
    };
}

function resetEditor() {
    adminState.editor.days = [];
    adminState.editor.planId = null;
    adminState.editor.clientId = null;
}

test('aprendo una scheda dall\'elenco arrivano gli esercizi veri', async () => {
    resetEditor();
    serve([full]);
    await openPlanEditorForClient(client, summary);
    assert.equal(adminState.editor.planId, 'p1');
    assert.deepEqual(adminState.editor.days[0].exercises.map(e => e.name), ['Panca piana']);
});

test('se il download fallisce l\'editor non si apre', async () => {
    resetEditor();
    serve([], 502);
    await openPlanEditorForClient(client, summary);
    assert.equal(adminState.editor.planId, null);
    assert.deepEqual(adminState.editor.days, []);
});

test('se la scheda non esiste più l\'editor non si apre', async () => {
    resetEditor();
    serve([]);
    await openPlanEditorForClient(client, summary);
    assert.equal(adminState.editor.clientId, null);
});

test('il rinnovo copia gli esercizi dalla scheda completa', async () => {
    resetEditor();
    serve([full]);
    await openPlanEditorForClient(client, summary, { isRenewal: true });
    assert.equal(adminState.editor.mode, 'create');
    assert.deepEqual(adminState.editor.days[0].exercises.map(e => e.name), ['Panca piana']);
});
