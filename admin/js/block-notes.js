/* =====================================================================
   NOTE DEL COACH PER SINGOLO BLOCCO (es. solo "3x10" e non "1x10")
   Stessa forma dei recuperi:
   - blockNotes: string[]                        uguali tutte le settimane
   - blockNotesByWeek: { "<settimana>": [] }     diverse per settimana (S0 = "0")
   La nota generale dell'esercizio (coachNote) resta separata.
   ===================================================================== */

export const BLOCK_NOTE_MAX = 200;

const cleanList = (list) => (Array.isArray(list) ? list : []).map(n => String(n || '').trim().slice(0, BLOCK_NOTE_MAX));
const hasText = (list) => list.some(Boolean);

export function getBlockNotesForWeek(ex, week) {
    if (ex?.blockNotesByWeek) return ex.blockNotesByWeek[String(week)] || [];
    return ex?.blockNotes || [];
}

/** weeks: note per blocco di S1..SN; week0: note di S0 oppure null se S0 non c'è. */
export function buildBlockNotes(weeks, week0) {
    const all = weeks.map(cleanList);
    const w0 = week0 ? cleanList(week0) : null;
    const everyList = w0 ? [w0, ...all] : all;

    if (!everyList.some(hasText)) return { blockNotes: null, blockNotesByWeek: null };

    const signature = (list) => JSON.stringify(hasText(list) ? list : []);
    const first = signature(all[0] || []);
    if (everyList.every(list => signature(list) === first)) {
        return { blockNotes: all[0], blockNotesByWeek: null };
    }

    const byWeek = {};
    if (w0 && hasText(w0)) byWeek['0'] = w0;
    all.forEach((list, i) => { if (hasText(list)) byWeek[String(i + 1)] = list; });
    return { blockNotes: null, blockNotesByWeek: byWeek };
}

/** Cambio durata scheda: le settimane nuove ereditano l'ultima, quelle in più si tolgono. */
export function resizeBlockNotes(ex, oldLen, total) {
    const byWeek = ex?.blockNotesByWeek;
    if (!byWeek) return;
    const last = byWeek[String(oldLen)];
    if (last) {
        for (let w = oldLen + 1; w <= total; w++) byWeek[String(w)] ||= [...last];
    }
    for (const key of Object.keys(byWeek)) {
        if (Number(key) > total) delete byWeek[key];
    }
    if (Object.keys(byWeek).length === 0) ex.blockNotesByWeek = null;
}

/** La modalità Testo ricrea gli esercizi: riporta le note su quelli con lo stesso nome. */
export function carryOverBlockNotes(prevDays, nextDays) {
    const key = (s) => String(s || '').trim().toLowerCase();

    (nextDays || []).forEach((day, dIdx) => {
        const prevDay = (prevDays || []).find(d => key(d.name) === key(day.name)) || prevDays?.[dIdx];
        const pool = [...(prevDay?.exercises || [])];

        for (const ex of day.exercises || []) {
            const at = pool.findIndex(p => key(p.name) === key(ex.name));
            if (at < 0) continue;
            const [prev] = pool.splice(at, 1);
            if (prev.blockNotes) ex.blockNotes = [...prev.blockNotes];
            if (prev.blockNotesByWeek) ex.blockNotesByWeek = JSON.parse(JSON.stringify(prev.blockNotesByWeek));
        }
    });
}

/** Note valide per tutte le settimane S1..SN, oppure null se cambiano da una settimana all'altra. */
export function getUniformBlockNotes(ex, totalWeeks) {
    const signature = (list) => JSON.stringify(list.some(Boolean) ? list : []);
    const first = getBlockNotesForWeek(ex, 1);
    for (let w = 2; w <= totalWeeks; w++) {
        if (signature(getBlockNotesForWeek(ex, w)) !== signature(first)) return null;
    }
    return first;
}

/** Modifica dalla tabella: stessa nota su tutte le settimane. Una S0 diversa resta com'è. */
export function setUniformBlockNote(ex, blockIdx, text, totalWeeks) {
    const current = getUniformBlockNotes(ex, totalWeeks) || [];
    const next = Array.from({ length: Math.max(current.length, blockIdx + 1) }, (_, i) => current[i] || '');
    next[blockIdx] = text;

    const ownWeek0 = ex.week0Target && ex.blockNotesByWeek ? getBlockNotesForWeek(ex, 0) : null;
    Object.assign(ex, buildBlockNotes(Array.from({ length: totalWeeks }, () => next), ownWeek0));
    if (!ex.blockNotes) delete ex.blockNotes;
    if (!ex.blockNotesByWeek) delete ex.blockNotesByWeek;
}

function formatWeeks(weeks) {
    const ranges = [];
    for (const w of weeks) {
        const last = ranges[ranges.length - 1];
        if (last && w === last[1] + 1) last[1] = w;
        else ranges.push([w, w]);
    }
    return ranges.map(([a, b]) => (a === b ? `S${a}` : `S${a}-${b}`)).join(', ');
}

/** Righe "3x10: nota" per PDF e stampa; la settimana compare solo se la nota non vale sempre. */
export function summarizeBlockNotes(ex, weekCols, getBlocks) {
    const found = new Map();
    for (const w of weekCols) {
        const notes = getBlockNotesForWeek(ex, w);
        getBlocks(w).forEach((block, i) => {
            if (!notes[i]) return;
            const line = `${block}: ${notes[i]}`;
            if (!found.has(line)) found.set(line, []);
            found.get(line).push(w);
        });
    }
    return [...found].map(([line, weeks]) =>
        weeks.length === weekCols.length ? line : `${formatWeeks(weeks)} · ${line}`);
}
