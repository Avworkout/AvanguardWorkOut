/* =====================================================================
   RIUSO DEGLI ID QUANDO LA SCHEDA VIENE RICREATA (Testo, PDF, AI)
   I carichi dell'atleta sono salvati per id di giorno ed esercizio:
   se gli id cambiano, lo storico resta scollegato.
   ===================================================================== */

const normalizeName = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Riporta gli id per nome. Con `renames` (modalità Testo) un esercizio dal nome nuovo
 * eredita anche l'id di quello rimasto libero nella stessa posizione dello stesso giorno.
 */
export function carryOverIds(prevDays, nextDays, { renames = false } = {}) {
    const free = new Set(prevDays || []);
    const matches = new Map();
    const take = (day, prev) => {
        if (!prev || !free.has(prev)) return;
        matches.set(day, prev);
        free.delete(prev);
    };

    // Prima per nome, poi per posizione (giorno rinominato)
    for (const day of nextDays || []) {
        take(day, [...free].find(p => normalizeName(p.name) === normalizeName(day.name)));
    }
    (nextDays || []).forEach((day, i) => {
        if (!matches.has(day)) take(day, prevDays?.[i]);
    });

    for (const [day, prevDay] of matches) {
        day.id = prevDay.id || day.id;
        const freeExercises = new Set(prevDay.exercises || []);
        const unmatched = [];
        const reuse = (ex, prev) => {
            ex.id = prev.id || ex.id;
            freeExercises.delete(prev);
        };

        (day.exercises || []).forEach((ex, i) => {
            const prev = [...freeExercises].find(p => normalizeName(p.name) === normalizeName(ex.name));
            if (prev) reuse(ex, prev);
            else unmatched.push([ex, i]);
        });

        // Solo dopo tutti i nomi, così la posizione non ruba l'id a un esercizio spostato
        if (!renames) continue;
        for (const [ex, i] of unmatched) {
            const prev = prevDay.exercises?.[i];
            if (prev && freeExercises.has(prev)) reuse(ex, prev);
        }
    }
}
