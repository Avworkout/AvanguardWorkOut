// API del PT con un PostgREST finto che, come Supabase, restituisce al massimo N righe per richiesta.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

process.env.SUPABASE_URL = 'http://db.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test';
process.env.CODE_HASH_PEPPER = 'pepper';

const require = createRequire(import.meta.url);
const clientsApi = require('../admin/api/clients.js');
const dashboardApi = require('../admin/api/dashboard.js');

let db = {};
let maxRows = 1000;

function select(url) {
    const u = new URL(url);
    let rows = db[u.pathname.split('/').pop()] || [];
    for (const [key, value] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset', 'or'].includes(key)) continue;
        if (value.startsWith('eq.')) rows = rows.filter(r => String(r[key]) === value.slice(3));
        if (value.startsWith('in.(')) {
            const wanted = new Set(value.slice(4, -1).split(','));
            rows = rows.filter(r => wanted.has(String(r[key])));
        }
    }
    const offset = Number(u.searchParams.get('offset') || 0);
    const limit = Math.min(maxRows, Number(u.searchParams.get('limit') || maxRows));
    return rows.slice(offset, offset + limit);
}

globalThis.fetch = async (url) => {
    const body = JSON.stringify(select(url));
    return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
};

let ip = 0;
async function get(handler, code, query = {}) {
    const res = {
        statusCode: 0, out: '',
        setHeader() {},
        status(c) { this.statusCode = c; return this; },
        json(b) { this.out = JSON.stringify(b); return this; },
        send(s) { this.out = String(s); return this; },
        end() { return this; },
    };
    await handler({
        method: 'GET', url: '/api/x', query,
        headers: { 'x-admin-code': code, 'x-forwarded-for': `10.0.${ip >> 8}.${ip++ & 255}` },
    }, res);
    return { status: res.statusCode, bytes: Buffer.byteLength(res.out), body: JSON.parse(res.out) };
}

const hash = (c) => crypto.createHmac('sha256', 'pepper').update(c).digest('hex');

const days = [0, 1, 2, 3].map(d => ({
    id: `d_${d}`, name: `Giorno ${d + 1}`,
    exercises: Array.from({ length: 7 }, (_, e) => ({
        id: `e_${d}_${e}`, name: `Esercizio numero ${e + 1}`, target: '4x8', progression: Array(8).fill('4x8'),
        rests: ["2'"], coachNote: 'Controlla la discesa, pausa di un secondo in basso.',
    })),
}));

/** PT con nClients atleti e nPlans schede ciascuno; solo l'ultima attiva, le altre da saldare. */
function seed(code, nClients, nPlans) {
    const clients = [], plans = [];
    for (let i = 0; i < nClients; i++) {
        clients.push({ id: `c${i}`, trainer_id: code, name: `Atleta ${i}`, phone: '333' });
        for (let p = 0; p < nPlans; p++) {
            const active = p === nPlans - 1;
            plans.push({
                id: `p${i}_${p}`, client_id: `c${i}`, trainer_id: code, title: `Scheda ${p + 1}`, notes: '',
                client_notes: [{ title: 'Riscaldamento', content: '10 minuti' }], total_weeks: 8, days_json: days,
                is_active: active, channel: 'online', price: 50, is_paid: active,
                start_date: '2026-10-01', recontact_date: '2027-03-01',
            });
        }
    }
    db = { trainers: [{ id: code, name: 'PT', admin_code_hash: hash(code) }], clients, workout_plans: plans };
}

test('la dashboard conta tutte le schede anche oltre le 1000 righe', async () => {
    maxRows = 1000;
    seed('pt-dash', 500, 3);
    const { status, body } = await get(dashboardApi, 'pt-dash');
    assert.equal(status, 200);
    assert.equal(body.kpis.unpaid_amount, 500 * 2 * 50);
});

test('i totali restano giusti anche se il database ne dà meno di 1000 per volta', async () => {
    maxRows = 100;
    seed('pt-cap', 150, 3);
    const { body } = await get(dashboardApi, 'pt-cap');
    assert.equal(body.kpis.unpaid_amount, 150 * 2 * 50);
});

test('l\'archivio restituisce tutti i clienti e tutte le schede oltre le 1000 righe', async () => {
    maxRows = 1000;
    seed('pt-arch', 1100, 2);
    const { body } = await get(clientsApi, 'pt-arch');
    assert.equal(body.clients.length, 1100);
    assert.equal(body.clients.reduce((n, c) => n + c.plans_history.length, 0), 2200);
});

test('l\'elenco non porta gli esercizi ma i conteggi', async () => {
    maxRows = 1000;
    seed('pt-light', 1, 2);
    const { body } = await get(clientsApi, 'pt-light', { light: '1' });
    const [client] = body.clients;
    for (const plan of [...client.plans_history, client.active_plan]) {
        assert.equal(plan.days_json, undefined);
        assert.equal(plan.days_count, 4);
        assert.equal(plan.exercises_count, 28);
        assert.equal(plan.client_notes_count, 1);
    }
});

test('l\'indice per la ricerca ha ogni coppia giorno-esercizio una volta sola', async () => {
    maxRows = 1000;
    seed('pt-index', 1, 3);
    const { body } = await get(clientsApi, 'pt-index', { light: '1' });
    const index = body.clients[0].exercise_index;
    assert.equal(index.length, 28);
    assert.deepEqual(index[0], ['Giorno 1', 'Esercizio numero 1']);
});

test('500 clienti con 3 schede stanno sotto i 4,5 MB di Vercel', async () => {
    maxRows = 1000;
    seed('pt-big', 500, 3);
    const { status, bytes } = await get(clientsApi, 'pt-big', { light: '1' });
    assert.equal(status, 200);
    assert.ok(bytes < 4.5 * 1024 * 1024, `risposta di ${(bytes / 1048576).toFixed(2)} MB`);
});

test('senza light=1 (app del PT non ancora aggiornata) gli esercizi arrivano ancora', async () => {
    maxRows = 1000;
    seed('pt-old', 1, 1);
    const { body } = await get(clientsApi, 'pt-old');
    assert.equal(body.clients[0].plans_history[0].days_json.length, 4);
});

test('l\'app del PT chiede l\'elenco leggero', async () => {
    const realFetch = globalThis.fetch;
    let asked = '';
    globalThis.fetch = async (url) => {
        asked = String(url);
        return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ clients: [] }) };
    };
    try {
        const { api } = await import('../admin/js/api.js');
        await api.getClients();
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.equal(asked, '/api/clients?light=1');
});

test('un PT non vede clienti né schede di un altro', async () => {
    maxRows = 1000;
    seed('pt-a', 2, 1);
    const a = db;
    seed('pt-b', 3, 1);
    db = {
        trainers: [...a.trainers, ...db.trainers],
        clients: [...a.clients, ...db.clients.map(c => ({ ...c, id: 'b-' + c.id }))],
        workout_plans: [...a.workout_plans, ...db.workout_plans.map(p => ({ ...p, id: 'b-' + p.id, client_id: 'b-' + p.client_id }))],
    };
    const list = await get(clientsApi, 'pt-a', { light: '1' });
    assert.deepEqual(list.body.clients.map(c => c.id), ['c0', 'c1']);
    const dash = await get(dashboardApi, 'pt-a');
    assert.equal(dash.body.client_breakdown.total_active, 2);
});
