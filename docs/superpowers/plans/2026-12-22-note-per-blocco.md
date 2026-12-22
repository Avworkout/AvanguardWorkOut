# Note per blocco: piano

**Spec:** `docs/superpowers/specs/2026-12-22-note-per-blocco-design.md`
**Vincoli:** vanilla JS, zero dipendenze, testi in italiano, niente modifiche al database, nessun commit senza richiesta.

## Interfacce (`admin/js/block-notes.js`, nuovo, senza import)

- `getBlockNotesForWeek(ex, week) -> string[]` (se `blockNotesByWeek` esiste, comanda lui)
- `buildBlockNotes(weeks, week0) -> { blockNotes, blockNotesByWeek }` (max 200 caratteri)
- `resizeBlockNotes(ex, oldLen, total)`
- `carryOverBlockNotes(prevDays, nextDays)` (modalità Testo: non perdere le note)
- `summarizeBlockNotes(ex, weekCols, getBlocks) -> string[]` (PDF)

`client/js/parser.js` replica `getBlockNotesForWeek`.

## Task

- [ ] 1. Test temporanei (fuori repo), poi `block-notes.js`.
- [ ] 2. PT: finestra dettaglio (campo nota per blocco, S0, settimane, "copia in avanti"), durata, testo, anteprime, PDF.
- [ ] 3. Atleta: nota sotto la riga del blocco.
- [ ] 4. `CACHE_NAME` in entrambi i `sw.js`, nuovo file in `CORE_ASSETS`.
- [ ] 5. Prova nel browser con API finta, screenshot nella radice del progetto.

## Casi da controllare

- Scheda vecchia senza note: identica a oggi.
- Blocco cancellato e riscritto mentre si digita: la nota non si perde.
- Nota solo in alcune settimane: le altre restano vuote.
- Meno o più settimane: note tagliate o estese.
- HTML nella nota: mostrato come testo.
