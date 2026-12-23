// client/api/sync.js con Supabase finto: si controlla cosa legge, cosa scrive e cosa restituisce.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.SUPABASE_URL = 'http://db.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test';
process.env.CODE_HASH_PEPPER = 'pepper';

const handler = createRequire(import.meta.url)('../client/api/sync.js');

const CLIENT = { id: 'c1', name: 'Atleta', trainer_id: 't1' };

async function call(method, { state, db = {}, failWrite = '' } = {}) {
    const tables = { clients: [CLIENT], ...db };
    const writes = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts = {}) => {
        const table = new URL(url).pathname.split('/').pop();
        const verb = opts.method || 'GET';
        if (verb !== 'GET') {
            writes.push({ table, verb, url, body: opts.body ? JSON.parse(opts.body) : null });
            return { ok: table !== failWrite, status: 200, json: async () => [] };
        }
        return { ok: true, status: 200, json: async () => tables[table] || [] };
    };

    const res = {
        statusCode: 0,
        body: null,
        setHeader() {},
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };
    try {
        await handler({
            method,
            url: '/api/sync',
            headers: { 'x-sync-key': 'pt-abcd-efgh' },
            body: state ? { state } : undefined,
        }, res);
    } finally {
        globalThis.fetch = originalFetch;
    }
    return { res, writes };
}

const feedback = (over = {}) => ({
    id: 'f1', feedback_key: 'k1', exercise_name: 'Squat', reason: 'ginocchio', updated_at: 1000, ...over,
});
const feedbackWrites = (writes) => writes.filter(w => w.table === 'exercise_feedback');

test('un codice revocato riceve 401 e non scrive nulla', async () => {
    const { res, writes } = await call('POST', { state: { logs: {} }, db: { clients: [] } });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.code, 'INVALID_CODE');
    assert.equal(writes.length, 0);
});

test('il salvataggio dell\'atleta non tocca le schede del PT', async () => {
    const { res, writes } = await call('POST', {
        state: { users: [{ id: 'p1' }], logs: { w1_p1_d1_e1: '80' }, progressUpdatedAt: 5 },
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(writes.map(w => w.table), ['client_progress']);
    assert.deepEqual(writes[0].body.logs, { w1_p1_d1_e1: '80' });
    assert.equal(writes[0].body.updated_at, 5);
});

test('un\'app vecchia con l\'elenco vuoto non cancella segnalazioni', async () => {
    const { writes } = await call('POST', {
        state: { dislikes: {} },
        db: { exercise_feedback: [feedback()] },
    });
    assert.deepEqual(feedbackWrites(writes), []);
});

test('una rimozione più vecchia della modifica sul server viene ignorata', async () => {
    const { writes } = await call('POST', {
        state: { dislikeChanges: { k1: { action: 'remove', at: 500 } } },
        db: { exercise_feedback: [feedback()] },
    });
    assert.deepEqual(feedbackWrites(writes), []);
});

test('una rimozione recente marca la riga senza cancellarla', async () => {
    const { writes } = await call('POST', {
        state: { dislikeChanges: { k1: { action: 'remove', at: 2000 } } },
        db: { exercise_feedback: [feedback()] },
    });
    const [write] = feedbackWrites(writes);
    assert.equal(write.verb, 'PATCH');
    assert.equal(write.body.reason, '__rimossa__');
});

test('una modifica più vecchia non sovrascrive la segnalazione', async () => {
    const { writes } = await call('POST', {
        state: { dislikeChanges: { k1: { action: 'upsert', at: 500, reason: 'vecchio', exerciseName: 'Squat' } } },
        db: { exercise_feedback: [feedback()] },
    });
    assert.deepEqual(feedbackWrites(writes), []);
});

test('se la segnalazione non si salva l\'app riceve un errore e riprova', async () => {
    const { res } = await call('POST', {
        state: { dislikeChanges: { k1: { action: 'upsert', at: 2000, reason: 'spalla', exerciseName: 'Squat' } } },
        failWrite: 'exercise_feedback',
    });
    assert.equal(res.statusCode, 502);
});

test('le segnalazioni rimosse non tornano all\'atleta', async () => {
    const { res } = await call('GET', {
        db: { exercise_feedback: [feedback({ reason: '__rimossa__' }), feedback({ feedback_key: 'k2' })] },
    });
    assert.deepEqual(Object.keys(res.body.state.dislikes), ['k2']);
});

test('i carichi con il vecchio formato passano sulla scheda che contiene il giorno', async () => {
    const { res } = await call('GET', {
        db: {
            workout_plans: [{ id: 'p1', is_active: true, days_json: [{ id: 'd1', exercises: [] }] }],
            client_progress: [{ logs: { w1_c1_d1_e1: '80' } }],
        },
    });
    assert.equal(res.body.state.logs.w1_p1_d1_e1, '80');
});

const bigState = (kb) => ({ logs: { blocco: 'x'.repeat(kb * 1024) }, progressUpdatedAt: 5 });

test('uno storico oltre 512 KB si salva ancora', async () => {
    const { res } = await call('POST', { state: bigState(600) });
    assert.equal(res.statusCode, 200);
});

test('oltre 4 MB il salvataggio viene rifiutato prima di arrivare a Vercel', async () => {
    const { res, writes } = await call('POST', { state: bigState(4100) });
    assert.equal(res.statusCode, 413);
    assert.equal(writes.length, 0);
});
