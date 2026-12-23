// Gli id di giorni ed esercizi fanno parte delle chiavi dei carichi dell'atleta:
// ricreare una scheda (testo, PDF, AI) non deve cambiarli per ciò che esisteva già.
import test from 'node:test';
import assert from 'node:assert/strict';
import { carryOverIds } from '../admin/js/carry-over.js';

const ex = (id, name) => ({ id, name });
const day = (id, name, exercises) => ({ id, name, exercises });
const ids = (days) => days.map(d => [d.id, d.exercises.map(e => e.id)]);

test('giorni ed esercizi con lo stesso nome tengono il vecchio id', () => {
    const prev = [day('d1', 'Push', [ex('e1', 'Panca piana'), ex('e2', 'Croci')])];
    const next = [day('n1', 'push ', [ex('x1', 'croci'), ex('x2', 'Panca  Piana')])];

    carryOverIds(prev, next);

    assert.deepEqual(ids(next), [['d1', ['e2', 'e1']]]);
});

test('un esercizio nuovo tiene il suo id nuovo', () => {
    const prev = [day('d1', 'Push', [ex('e1', 'Panca piana')])];
    const next = [day('n1', 'Push', [ex('x1', 'Panca piana'), ex('x2', 'Dips')])];

    carryOverIds(prev, next);

    assert.deepEqual(ids(next), [['d1', ['e1', 'x2']]]);
});

test('un giorno rinominato tiene id e carichi per posizione', () => {
    const prev = [day('d1', 'Giorno 1', [ex('e1', 'Squat')])];
    const next = [day('n1', 'Gambe', [ex('x1', 'Squat')])];

    carryOverIds(prev, next);

    assert.deepEqual(ids(next), [['d1', ['e1']]]);
});

test('un giorno inserito in testa non ruba l\'id a un giorno esistente', () => {
    const prev = [day('d1', 'Push', [ex('e1', 'Panca piana')])];
    const next = [
        day('n1', 'Richiamo', [ex('x1', 'Plank')]),
        day('n2', 'Push', [ex('x2', 'Panca piana')]),
    ];

    carryOverIds(prev, next);

    assert.deepEqual(ids(next), [['n1', ['x1']], ['d1', ['e1']]]);
});

test('lo stesso esercizio ripetuto in un giorno non produce id doppi', () => {
    const prev = [day('d1', 'Push', [ex('e1', 'Panca piana')])];
    const next = [day('n1', 'Push', [ex('x1', 'Panca piana'), ex('x2', 'Panca piana')])];

    carryOverIds(prev, next);

    assert.deepEqual(ids(next), [['d1', ['e1', 'x2']]]);
});

test('senza una scheda precedente non cambia nulla', () => {
    const next = [day('n1', 'Push', [ex('x1', 'Panca piana')])];

    carryOverIds(undefined, next);

    assert.deepEqual(ids(next), [['n1', ['x1']]]);
});

test('nel testo un esercizio rinominato eredita l\'id di quello nella stessa posizione', () => {
    const prev = [day('d1', 'Push', [ex('e1', 'Panca piana'), ex('e2', 'Croci')])];
    const next = [day('n1', 'Push', [ex('x1', 'Panca inclinata'), ex('x2', 'Croci')])];

    carryOverIds(prev, next, { renames: true });

    assert.deepEqual(ids(next), [['d1', ['e1', 'e2']]]);
});

test('senza l\'opzione (PDF e foto) un nome diverso resta un esercizio nuovo', () => {
    const prev = [day('d1', 'Push', [ex('e1', 'Panca piana')])];
    const next = [day('n1', 'Push', [ex('x1', 'Dips')])];

    carryOverIds(prev, next);

    assert.deepEqual(ids(next), [['d1', ['x1']]]);
});

test('il nome vince sulla posizione: nessun id assegnato due volte', () => {
    const prev = [day('d1', 'Push', [ex('e1', 'Panca piana'), ex('e2', 'Croci')])];
    const next = [day('n1', 'Push', [ex('x1', 'Dips'), ex('x2', 'Panca piana')])];

    carryOverIds(prev, next, { renames: true });

    assert.deepEqual(ids(next), [['d1', ['x1', 'e1']]]);
});
