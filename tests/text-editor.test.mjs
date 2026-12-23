// Scheda -> testo -> scheda con il parser dell'editor: nomi e id devono sopravvivere,
// altrimenti i carichi dell'atleta restano scollegati.
import test from 'node:test';
import assert from 'node:assert/strict';

// L'editor è un modulo da browser: basta un DOM finto per poterlo importare
const stub = () => new Proxy(function () {}, {
    get: (_, key) => (key === Symbol.toPrimitive ? () => '' : stub()),
    apply: () => stub(),
});
globalThis.window = stub();
globalThis.document = stub();
globalThis.localStorage = stub();

const { serializeDaysToText, parseStructuredTextLocal } = await import('../admin/js/plan-editor.js');
const { carryOverIds } = await import('../admin/js/carry-over.js');

const ex = (id, name) => ({ id, name, target: '3x10', progression: ['3x10', '3x10'], rests: [] });
const day = (id, name, exercises) => ({ id, name, exercises });

function roundTrip(days) {
    const next = parseStructuredTextLocal(serializeDaysToText(days, 2), 2);
    carryOverIds(days, next);
    return next.map(d => [d.id, d.name, d.exercises.map(e => [e.id, e.name])]);
}

const expected = (days) => days.map(d => [d.id, d.name, d.exercises.map(e => [e.id, e.name])]);

test('il giro scheda-testo-scheda conserva giorni, esercizi e id', () => {
    const days = [day('d1', 'Giorno 1', [ex('e1', 'Panca piana')]), day('d2', 'Push', [ex('e2', 'Squat')])];
    assert.deepEqual(roundTrip(days), expected(days));
});

test('un giorno con un nome libero resta un giorno', () => {
    const days = [day('d1', 'Giorno 1', [ex('e1', 'Panca piana')]), day('d2', 'Petto e tricipiti', [ex('e2', 'Dips')])];
    assert.deepEqual(roundTrip(days), expected(days));
});

test('un esercizio con il trattino nel nome non viene troncato', () => {
    const days = [day('d1', 'Giorno 1', [ex('e1', 'Stacco - sumo')])];
    assert.deepEqual(roundTrip(days), expected(days));
});

test('cambiando nome e serie nel testo l\'id resta lo stesso', () => {
    const days = [day('d1', 'Giorno 1', [ex('e1', 'Panca piana')])];
    const edited = serializeDaysToText(days, 2).replace('Panca piana - 3x10', 'Panca inclinata - 3x12');

    const next = parseStructuredTextLocal(edited, 2);
    carryOverIds(days, next, { renames: true });

    assert.deepEqual(next[0].exercises.map(e => [e.id, e.name, e.target]), [['e1', 'Panca inclinata', '3x12']]);
});
