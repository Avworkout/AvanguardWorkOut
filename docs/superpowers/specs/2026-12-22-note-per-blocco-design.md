# Design: nota del coach per singola riga (blocco)

Approvato il 2026-12-22.

## Scopo

L'atleta deve capire a quale riga di serie si riferisce una nota (es. solo `3x10`, non `1x10`).

## Cosa si fa

- Ogni blocco del target (`3x10`, `1x10`, ...) ha una nota facoltativa, mostrata sotto la sua riga.
- La nota generale dell'esercizio (`coachNote`) resta com'è.
- Le note di blocco seguono i recuperi: uguali per tutte le settimane, oppure settimana per settimana (compresa S0).
- Il PT le scrive nella finestra di dettaglio esercizio, accanto al recupero.
- Si vedono in: app atleta, anteprima PT, PDF.

## Fuori scopo

Scelta della singola serie, modifiche al database, conversione delle note esistenti, import PDF con AI.

## Dati

Campi nuovi e facoltativi sull'esercizio dentro `days_json`, stessa forma dei recuperi:

- `blockNotes: string[]` (un elemento per blocco)
- `blockNotesByWeek: { "<settimana>": string[] } | null`

Assenti nelle schede esistenti, che restano identiche.

## Approcci considerati

1. **Una nota per blocco** (scelto): veloce da compilare, legata alla posizione del blocco.
2. Bottoni per scegliere le singole serie: più preciso, più clic. Scartato dal PT.
3. Testo dentro la nota generale: nessun codice, ma è il problema di oggi.

## Limite noto

La nota è legata alla posizione del blocco: inserendo un blocco davanti, le note vanno ricontrollate.
