/* ====================================================================
   AVANGUARD PT v3.2 — PLAN EDITOR 65/35 (NOTE CLIENTE + EXCEL + TESTO AI)
   Tab Note prima di Giorno 1, griglia S1..SN a cascata, multi-blocco & AI
   ==================================================================== */

import { api } from './api.js';
import {
    adminState,
    adminHooks,
    MUSCLE_META,
    MUSCLE_LABEL_MAP,
    getAllExercises,
    getLocalIsoDate,
    escapeHtml,
    openModal,
    closeModal,
    showToast,
} from './state.js';
import { exportPlanToPdf } from './plan-pdf.js';
import {
    BLOCK_NOTE_MAX,
    getBlockNotesForWeek,
    buildBlockNotes,
    resizeBlockNotes,
    carryOverBlockNotes,
    summarizeBlockNotes,
    getUniformBlockNotes,
    setUniformBlockNote,
} from './block-notes.js';

import { renderPlanMuscleHeatmap } from './muscle-heatmap.js';
import { carryOverIds } from './carry-over.js';

let _detailDraft = null;
let _speechRec = null;
let _isListening = false;

const DRAFT_STORAGE_PREFIX = 'avanguard_pt_plan_draft_v1_';
const DRAFT_DEBOUNCE_MS = 600;
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 giorni
let _draftSaveTimer = null;

const CLIENT_NOTE_CATEGORIES = [
    { id: 'stretching', label: 'Stretching / Allungamenti' },
    { id: 'mobility',   label: 'Mobilità articolare' },
    { id: 'warmup',     label: 'Riscaldamento' },
    { id: 'approach',   label: 'Serie di avvicinamento' },
    { id: 'info',       label: 'Indicazioni generali' },
    { id: 'custom',     label: 'Sezione libera' },
];

const CLIENT_NOTE_CAT_LABEL = Object.fromEntries(CLIENT_NOTE_CATEGORIES.map(c => [c.id, c.label]));

const CLIENT_NOTE_PRESETS = {
    stretching: {
        title: 'Stretching & Allungamenti',
        category: 'stretching',
        placeholder: 'es. - Pectoral stretch al muro: 2x30s per lato\n- Allungamento femorali da seduto: 2x40s',
    },
    mobility: {
        title: 'Mobilità Articolare',
        category: 'mobility',
        placeholder: 'es. - Extrarotazioni con elastico: 2x15\n- Cat-Cow toracica: 2x10 lente',
    },
    warmup: {
        title: 'Riscaldamento Iniziale',
        category: 'warmup',
        placeholder: 'es. - 5 min camminata in salita o cyclette leggera\n- Attivazione core e scapole',
    },
    approach: {
        title: 'Serie di Avvicinamento',
        category: 'approach',
        placeholder: 'es. Sul primo fondamentale:\n- 50% del carico x 8 rip\n- 70% x 4 rip\n- 85% x 2 rip',
    },
    info: {
        title: 'Indicazioni Generali',
        category: 'info',
        placeholder: 'es. Mantieni sempre 1-2 rep di buffer nei multiarticolari e cura l\'eccentrica controllata.',
    },
    custom: {
        title: '',
        category: 'custom',
        placeholder: 'Scrivi qui le indicazioni visibili all\'atleta nell\'app...',
    },
};

function sanitizeClientNotesList(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter(item => item && typeof item === 'object')
        .map((item, idx) => ({
            id: (typeof item.id === 'string' && item.id.trim()) ? item.id.trim() : `cn_${Date.now()}_${idx}`,
            title: typeof item.title === 'string' ? item.title : '',
            category: CLIENT_NOTE_CAT_LABEL[item.category] ? item.category : 'info',
            content: typeof item.content === 'string' ? item.content : '',
        }));
}

function getNonEmptyClientNotes(notes) {
    return (Array.isArray(notes) ? notes : []).filter(
        n => n && (String(n.title || '').trim() !== '' || String(n.content || '').trim() !== '')
    );
}

function getDraftStorageKey(clientId, planId = null) {
    const trainerId = adminState.trainer?.id || 'anon';
    if (!clientId) return '';
    return `${DRAFT_STORAGE_PREFIX}${trainerId}_${clientId}_${planId || 'new'}`;
}

function loadPlanDraft(clientId, planId = null) {
    const key = getDraftStorageKey(clientId, planId);
    if (!key) return null;
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.days)) {
            localStorage.removeItem(key);
            return null;
        }
        if (Date.now() - (Number(parsed.savedAt) || 0) > DRAFT_TTL_MS) {
            localStorage.removeItem(key);
            return null;
        }
        return parsed;
    } catch (_) {
        return null;
    }
}

export function hasPlanDraft(clientId, planId = null) {
    return !!loadPlanDraft(clientId, planId);
}

function clearPlanDraft(clientId, planId = null) {
    if (_draftSaveTimer) {
        clearTimeout(_draftSaveTimer);
        _draftSaveTimer = null;
    }
    const key = getDraftStorageKey(clientId, planId);
    if (!key) return;
    try {
        localStorage.removeItem(key);
    } catch (_) {}
}

function updateDraftStatusHint(savedAt = null) {
    const subEl = document.getElementById('plan-editor-client-sub');
    if (!subEl) return;
    const base = `Cliente: ${adminState.editor.clientName || '—'}`;
    if (!savedAt) {
        subEl.textContent = base;
        return;
    }
    const timeStr = new Date(savedAt).toLocaleTimeString('it-IT', {
        hour: '2-digit',
        minute: '2-digit',
    });
    subEl.textContent = `${base} · Bozza locale salvata alle ${timeStr}`;
}

export function flushPlanDraftNow() {
    if (_draftSaveTimer) {
        clearTimeout(_draftSaveTimer);
        _draftSaveTimer = null;
    }
    const ed = adminState.editor;
    if (!ed.clientId || !ed.isDirty) return false;

    const key = getDraftStorageKey(ed.clientId, ed.planId || null);
    if (!key) return false;

    const savedAt = Date.now();
    const payload = {
        version: 2,
        savedAt,
        mode: ed.mode,
        planId: ed.planId || null,
        clientId: ed.clientId,
        clientName: ed.clientName || '',
        title: ed.title || '',
        notes: ed.notes || '',
        clientNotes: Array.isArray(ed.clientNotes) ? ed.clientNotes : [],
        total_weeks: ed.total_weeks || 6,
        channel: ed.channel || 'privato',
        price: ed.price ?? '',
        is_paid: !!ed.is_paid,
        start_date: ed.start_date || '',
        recontact_date: ed.recontact_date || '',
        activeEditorTab: ed.activeEditorTab || 'day',
        activeDayIdx: ed.activeDayIdx || 0,
        previewWeek: ed.previewWeek || 1,
        editorMode: ed.editorMode || 'visual',
        days: Array.isArray(ed.days) ? ed.days : [],
        rawText: document.getElementById('plan-text-editor')?.value || '',
    };

    try {
        localStorage.setItem(key, JSON.stringify(payload));
        updateDraftStatusHint(savedAt);
        return true;
    } catch (err) {
        console.warn('Impossibile salvare bozza locale:', err);
        return false;
    }
}

function schedulePlanDraftSave() {
    if (!adminState.editor.clientId || !adminState.editor.isDirty) return;
    if (_draftSaveTimer) clearTimeout(_draftSaveTimer);
    _draftSaveTimer = setTimeout(() => {
        _draftSaveTimer = null;
        flushPlanDraftNow();
    }, DRAFT_DEBOUNCE_MS);
}

/* ---------- HELPER DATE, BLOCCHI & PROGRESSIONE ---------- */
function addDaysIso(isoDate, deltaDays) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return dt.toISOString().slice(0, 10);
}

function computeDefaultRecontact(startDate, totalWeeks) {
    const offset = totalWeeks <= 1 ? 5 : (totalWeeks * 7) - 7;
    return addDaysIso(startDate, offset);
}

function cloneDaysWithFreshIds(days, prefix = 'ren') {
    const ts = Date.now();
    return (Array.isArray(days) ? days : []).map((d, dIdx) => ({
        ...JSON.parse(JSON.stringify(d)),
        id: `d_${prefix}_${ts}_${dIdx}`,
        isOpen: dIdx === 0,
        exercises: (Array.isArray(d.exercises) ? d.exercises : []).map((ex, eIdx) => ({
            ...JSON.parse(JSON.stringify(ex)),
            id: `e_${prefix}_${ts}_${dIdx}_${eIdx}`,
        })),
    }));
}

function normalizeRestLabel(str) {
    return String(str || '')
        .trim()
        .replace(/[’‘]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/\s+/g, '');
}

export function parseTargetBlocks(targetText) {
    if (!targetText) return ['3x10'];
    const rawParts = String(targetText).split('+').map(p => p.trim()).filter(Boolean);
    if (rawParts.length === 0) return [String(targetText)];

    const hasNxR = (s) => /\d\s*[x×]\s*(?:\d|max|amrap)/i.test(s);
    const blocks = [];
    let current = '';
    for (const part of rawParts) {
        if (current === '') {
            current = part;
        } else if (hasNxR(current) && hasNxR(part)) {
            blocks.push(current);
            current = part;
        } else {
            current = current + ' + ' + part;
        }
    }
    if (current !== '') blocks.push(current);
    return blocks.length > 0 ? blocks : [String(targetText)];
}

function estimateSetsFromTarget(targetStr) {
    const blocks = parseTargetBlocks(targetStr);
    let total = 0;
    for (const b of blocks) {
        const m = b.match(/(\d+)\s*[x×]/i);
        total += m ? Math.min(20, Number(m[1])) : 1;
    }
    return total;
}

function getExerciseTargetForWeek(ex, weekNum) {
    if (weekNum === 0 && ex.week0Target) return ex.week0Target;
    const idx = Math.max(0, (weekNum || 1) - 1);
    if (Array.isArray(ex.progression) && ex.progression[idx]) return ex.progression[idx];
    if (Array.isArray(ex.progression) && ex.progression[0]) return ex.progression[0];
    return ex.target || '3x10';
}

function getGridCellValue(ex, weekIdx) {
    if (Array.isArray(ex.progression) && typeof ex.progression[weekIdx] === 'string') {
        return ex.progression[weekIdx];
    }
    if (typeof ex.target === 'string') return ex.target;
    return '';
}

function getExerciseRestsForWeek(ex, weekNum) {
    const key = String(weekNum ?? 1);
    if (ex.restsByWeek && Array.isArray(ex.restsByWeek[key])) {
        return ex.restsByWeek[key];
    }
    if (Array.isArray(ex.rests)) return ex.rests;
    return [];
}

function computeHasWeeklyProg(ex, totalWeeks) {
    if (ex.week0Target) return true;
    const baseT = getExerciseTargetForWeek(ex, 1);
    const baseR = JSON.stringify(getExerciseRestsForWeek(ex, 1));
    for (let w = 2; w <= totalWeeks; w++) {
        if (getExerciseTargetForWeek(ex, w) !== baseT) return true;
        if (JSON.stringify(getExerciseRestsForWeek(ex, w)) !== baseR) return true;
    }
    return false;
}

function hasCustomRestsByWeek(ex, totalWeeks) {
    if (!ex.restsByWeek || typeof ex.restsByWeek !== 'object') return false;
    const baseR = JSON.stringify(getExerciseRestsForWeek(ex, 1));
    for (let w = 2; w <= totalWeeks; w++) {
        if (JSON.stringify(getExerciseRestsForWeek(ex, w)) !== baseR) return true;
    }
    return false;
}

function planHasWeek0(days) {
    return (days || []).some(d => (d.exercises || []).some(ex => !!ex.week0Target));
}

function countEditorExercises() {
    let count = 0;
    for (const d of adminState.editor.days || []) {
        for (const ex of d.exercises || []) {
            if (String(ex?.name || '').trim() !== '') count += 1;
        }
    }
    return count;
}

function updatePlanActivationBadge() {
    const badge = document.getElementById('plan-activation-badge');
    const saveBtn = document.getElementById('plan-save-btn');
    const exCount = countEditorExercises();

    if (badge) {
        if (exCount === 0) {
            badge.className = 'badge badge-studio';
            badge.textContent = 'Bozza disattivata · si attiva al 1° esercizio';
        } else {
            badge.className = 'badge badge-paid';
            badge.textContent = `Pronta · attiva al salvataggio (${exCount} es.)`;
        }
    }

    if (saveBtn && !saveBtn.disabled) {
        saveBtn.textContent = exCount === 0 ? 'Salva bozza' : 'Salva scheda';
    }
}

function ensureExerciseProgression(ex, totalWeeks) {
    const prev = Array.isArray(ex.progression) ? ex.progression : [];
    let lastNonEmpty = '';
    for (let i = prev.length - 1; i >= 0; i--) {
        if (typeof prev[i] === 'string' && prev[i].trim() !== '') {
            lastNonEmpty = prev[i];
            break;
        }
    }
    if (!lastNonEmpty && typeof ex.target === 'string' && ex.target.trim() !== '') {
        lastNonEmpty = ex.target;
    }

    const next = Array.from({ length: totalWeeks }, (_, i) => {
        if (i < prev.length && typeof prev[i] === 'string') return prev[i];
        return lastNonEmpty;
    });

    ex.progression = next;
    if (next[0] !== undefined) ex.target = next[0];
    return next;
}

function syncPlanDuration(days, newTotalWeeks) {
    const total = Math.max(1, Math.min(12, Number(newTotalWeeks) || 6));
    for (const d of days || []) {
        for (const ex of d.exercises || []) {
            const oldLen = Array.isArray(ex.progression) ? ex.progression.length : 0;
            ensureExerciseProgression(ex, total);
            resizeBlockNotes(ex, oldLen, total);

            if (ex.restsByWeek && typeof ex.restsByWeek === 'object' && !Array.isArray(ex.restsByWeek)) {
                const lastRestKey = oldLen > 0 ? String(oldLen) : '1';
                const lastRest = Array.isArray(ex.restsByWeek[lastRestKey])
                    ? [...ex.restsByWeek[lastRestKey]]
                    : (Array.isArray(ex.rests) ? [...ex.rests] : []);

                if (total > oldLen && lastRest.length > 0) {
                    for (let w = Math.max(1, oldLen + 1); w <= total; w++) {
                        if (!Array.isArray(ex.restsByWeek[String(w)])) {
                            ex.restsByWeek[String(w)] = [...lastRest];
                        }
                    }
                }

                for (const key of Object.keys(ex.restsByWeek)) {
                    const n = Number(key);
                    if (Number.isInteger(n) && n > total) {
                        delete ex.restsByWeek[key];
                    }
                }

                if (Object.keys(ex.restsByWeek).length === 0) {
                    ex.restsByWeek = null;
                }
            }

            ex.hasWeeklyProg = computeHasWeeklyProg(ex, total);
        }
    }
}

function makeDefaultDay(index) {
    return {
        id: `d_${Date.now()}_${index}`,
        name: `Giorno ${index + 1}`,
        icon: 'dumbbell',
        isOpen: index === 0,
        exercises: [],
    };
}

function makeExercisePayload(name, target = '3x10', rest = "2'", coachNote = '', totalWeeks = 6) {
    const cleanTarget = typeof target === 'string' ? target : '';
    const blocks = parseTargetBlocks(cleanTarget || '3x10');
    const restParts = rest
        ? String(rest).split(/[+/]/).map(normalizeRestLabel).filter(Boolean)
        : [];
    const alignedRests = restParts.length > 0
        ? blocks.map((_, i) => restParts[i] ?? restParts[restParts.length - 1] ?? '')
        : [];

    const obj = {
        id: `e_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        name: name || '',
        target: cleanTarget,
        progression: Array(totalWeeks).fill(cleanTarget),
        rests: alignedRests,
        restsByWeek: null,
        week0Target: null,
        hasWeeklyProg: false,
    };
    if (coachNote) obj.coachNote = coachNote;
    return obj;
}

function detectDayIcon(name) {
    const s = String(name || '').toLowerCase();
    if (/petto|chest|panca/.test(s)) return 'chest';
    if (/gamb|leg|squat|glute|lower/.test(s)) return 'legs';
    if (/dors|schien|back|trazion/.test(s)) return 'back';
    if (/spall|deltoid|shoulder/.test(s)) return 'shoulders';
    if (/bracc|bicip|tricip|arm/.test(s)) return 'arms';
    if (/push|spint/.test(s)) return 'push';
    if (/pull|tirat/.test(s)) return 'pull';
    if (/addom|core|abs/.test(s)) return 'core';
    if (/cardio|corsa|hiit/.test(s)) return 'cardio';
    if (/full|total|upper/.test(s)) return 'fullbody';
    return 'dumbbell';
}

/* ---------- SERIALIZZATORE VISUALE -> TESTO ---------- */
function formatBlocksWithRests(targetStr, restsArr) {
    const blocks = parseTargetBlocks(targetStr || '3x10');
    const rests = Array.isArray(restsArr) ? restsArr : [];
    return blocks.map((b, i) => {
        const r = normalizeRestLabel(rests[i] || '');
        return r ? `${b} (${r})` : b;
    }).join(' + ');
}

/** Riga che il parser locale riconosce come titolo di un giorno. */
function isDayHeaderLine(line) {
    if (/^(?:giorno|day|seduta|scheda|allenamento|workout|push|pull|legs|upper|lower|full\s*body)\b/i.test(line)) {
        return !/\d\s*[x×]\s*\d/i.test(line);
    }
    return line.endsWith(':') && !/\d\s*[x×]\s*\d/i.test(line);
}

export function serializeDaysToText(days, totalWeeks) {
    if (!Array.isArray(days) || days.length === 0) return '';
    return days.map((d, dIdx) => {
        // Un nome libero ("Petto e tricipiti") ha bisogno dei due punti per restare un titolo
        const title = d.name || `Giorno ${dIdx + 1}`;
        const lines = [isDayHeaderLine(title) ? title : `${title}:`];
        for (const ex of d.exercises || []) {
            if (!String(ex.name || '').trim()) continue;
            const isVar = computeHasWeeklyProg(ex, totalWeeks);
            let spec = '';
            if (!isVar) {
                spec = formatBlocksWithRests(
                    getExerciseTargetForWeek(ex, 1),
                    getExerciseRestsForWeek(ex, 1)
                );
            } else {
                const segs = [];
                if (ex.week0Target) {
                    segs.push(`S0: ${formatBlocksWithRests(ex.week0Target, getExerciseRestsForWeek(ex, 0))}`);
                }
                let startW = 1;
                while (startW <= totalWeeks) {
                    const sig = formatBlocksWithRests(
                        getExerciseTargetForWeek(ex, startW),
                        getExerciseRestsForWeek(ex, startW)
                    );
                    let endW = startW;
                    while (
                        endW + 1 <= totalWeeks &&
                        formatBlocksWithRests(
                            getExerciseTargetForWeek(ex, endW + 1),
                            getExerciseRestsForWeek(ex, endW + 1)
                        ) === sig
                    ) {
                        endW += 1;
                    }
                    const label = startW === endW ? `S${startW}` : `S${startW}-${endW}`;
                    segs.push(`${label}: ${sig}`);
                    startW = endW + 1;
                }
                spec = segs.join(' | ');
            }
            const noteStr = ex.coachNote ? ` [${ex.coachNote}]` : '';
            lines.push(`${ex.name} - ${spec}${noteStr}`);
        }
        return lines.join('\n');
    }).join('\n\n');
}

/* ---------- PARSER LOCALE ISTANTANEO PER SINTASSI STRUTTURATA ---------- */
function parseBlockSpecLocal(specStr) {
    const blocks = parseTargetBlocks(specStr);
    const cleanBlocks = [];
    const rests = [];
    const parenRe = /[\(\[]\s*(?:rec\.?\s*|recupero\s*|rest\s*)?(\d+(?:[\.,]\d+)?\s*(?:'|’|m(?:in)?|s(?:ec)?|")(?:\s*\d+\s*(?:"|s(?:ec)?)?|\d{2})?|\d+:\d{2})\s*[\)\]]/i;

    for (const raw of blocks) {
        let b = raw.trim();
        let r = '';
        const isIntraSet = /\b(?:rp|rest[\s-]?pause|cluster|myo[\s-]?reps?)\b/i.test(b)
            || /\+\s*\d{1,2}\s*(?:s|sec|")\s*\+/i.test(b);
        if (!isIntraSet) {
            const m = b.match(parenRe);
            if (m) {
                r = normalizeRestLabel(m[1]);
                b = b.replace(m[0], '').trim();
            }
        }
        cleanBlocks.push((b || raw.trim()).replace(/×/g, 'x'));
        rests.push(r);
    }
    return {
        target: cleanBlocks.join(' + '),
        rests: rests.some(Boolean) ? rests : [],
    };
}

export function parseStructuredTextLocal(rawText, totalWeeks) {
    const lines = String(rawText || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return [];

    const days = [];
    let currentDay = null;

    const ensureDay = (name) => {
        currentDay = {
            id: `d_txt_${Date.now()}_${days.length}`,
            name: name || `Giorno ${days.length + 1}`,
            icon: detectDayIcon(name),
            isOpen: days.length === 0,
            exercises: [],
        };
        days.push(currentDay);
    };

    for (const rawLine of lines) {
        if (isDayHeaderLine(rawLine)) {
            ensureDay(rawLine.replace(/:$/, '').trim());
            continue;
        }
        if (!currentDay) ensureDay('Giorno 1');

        let line = rawLine;
        let coachNote = '';
        const noteMatch = line.match(/\[([^\]]+)\]\s*$/);
        if (noteMatch) {
            coachNote = noteMatch[1].trim();
            line = line.replace(noteMatch[0], '').trim();
        }

        let name = line;
        let specPart = '';
        // Il separatore è quello prima delle serie: "Stacco - sumo - 3x10" tiene il nome intero
        const specDashIdx = line.search(/\s+[-–—:]\s+(?=S\d|\d+\s*[x×])/i);
        const dashIdx = specDashIdx > 0 ? specDashIdx : line.search(/\s+[-–—:]\s+/);
        if (dashIdx > 0) {
            name = line.slice(0, dashIdx).trim();
            specPart = line.slice(dashIdx).replace(/^\s*[-–—:]\s*/, '').trim();
        } else {
            const firstSetIdx = line.search(/\b(?:S\d|\d+\s*[x×]\s*(?:\d|max|amrap))/i);
            if (firstSetIdx > 0) {
                name = line.slice(0, firstSetIdx).replace(/[-–—:]\s*$/, '').trim();
                specPart = line.slice(firstSetIdx).trim();
            }
        }

        if (!name) continue;
        if (!specPart) specPart = '3x10';

        const targets = Array(totalWeeks).fill(null);
        const restsPerWeek = Array(totalWeeks).fill(null);
        let week0Target = null;
        let week0Rests = null;

        if (/S\d+/i.test(specPart)) {
            const chunks = specPart.split('|').map(s => s.trim()).filter(Boolean);
            for (const ch of chunks) {
                const wm = ch.match(/^S(\d+)(?:\s*[-–]\s*S?(\d+))?\s*:\s*(.+)$/i);
                if (!wm) continue;
                const wStart = Number(wm[1]);
                const wEnd = wm[2] ? Number(wm[2]) : wStart;
                const parsed = parseBlockSpecLocal(wm[3]);
                for (let w = wStart; w <= wEnd; w++) {
                    if (w === 0) {
                        week0Target = parsed.target;
                        if (parsed.rests.length) week0Rests = parsed.rests;
                    } else if (w >= 1 && w <= totalWeeks) {
                        targets[w - 1] = parsed.target;
                        restsPerWeek[w - 1] = parsed.rests;
                    }
                }
            }
        } else {
            const parsed = parseBlockSpecLocal(specPart);
            targets.fill(parsed.target);
            restsPerWeek.fill(parsed.rests);
        }

        const firstIdx = targets.findIndex(t => t !== null);
        let lastT = firstIdx >= 0 ? targets[firstIdx] : (week0Target || '3x10');
        let lastR = firstIdx >= 0 ? (restsPerWeek[firstIdx] || []) : (week0Rests || []);

        for (let i = 0; i < totalWeeks; i++) {
            if (targets[i] === null) {
                targets[i] = lastT;
                restsPerWeek[i] = [...lastR];
            } else {
                lastT = targets[i];
                lastR = [...(restsPerWeek[i] || [])];
            }
        }

        const firstRSig = JSON.stringify(restsPerWeek[0]);
        const uniformRests = restsPerWeek.every(r => JSON.stringify(r) === firstRSig) && !week0Rests;
        let rests = [];
        let restsByWeek = null;
        if (uniformRests) {
            rests = restsPerWeek[0];
        } else {
            restsByWeek = {};
            if (week0Rests?.length) restsByWeek['0'] = week0Rests;
            for (let i = 0; i < totalWeeks; i++) {
                if (restsPerWeek[i]?.length) restsByWeek[String(i + 1)] = restsPerWeek[i];
            }
            rests = restsPerWeek[0] || [];
        }

        const exObj = {
            id: `e_txt_${Date.now()}_${days.length}_${currentDay.exercises.length}`,
            name,
            target: targets[0],
            progression: targets,
            rests,
            restsByWeek,
            week0Target,
            hasWeeklyProg: false,
        };
        if (coachNote) exObj.coachNote = coachNote;
        exObj.hasWeeklyProg = computeHasWeeklyProg(exObj, totalWeeks);
        currentDay.exercises.push(exObj);
    }

    return days.filter(d => d.exercises.length > 0);
}

/* ---------- SWITCH MODALITÀ VISUALE / TESTO ---------- */
function setEditorMode(mode, { syncTextFromVisual = true } = {}) {
    const ed = adminState.editor;
    const nextMode = mode === 'text' ? 'text' : 'visual';
    ed.editorMode = nextMode;

    document.querySelectorAll('[data-editor-mode]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.editorMode === nextMode);
    });
    document.getElementById('editor-mode-visual')?.classList.toggle('hidden', nextMode !== 'visual');
    document.getElementById('editor-mode-text')?.classList.toggle('hidden', nextMode !== 'text');
    document.getElementById('visual-mode-actions')?.classList.toggle('hidden', nextMode !== 'visual');
    document.getElementById('text-mode-actions')?.classList.toggle('hidden', nextMode !== 'text');

    if (nextMode === 'text' && syncTextFromVisual) {
        const ta = document.getElementById('plan-text-editor');
        if (ta) {
            const hasRealExercises = (ed.days || []).some(d => (d.exercises || []).length > 0);
            if (hasRealExercises) {
                ta.value = serializeDaysToText(ed.days, ed.total_weeks);
            }
            setTimeout(() => ta.focus(), 40);
        }
    }
}

function setTextAiStatus(msg, isErr = false) {
    const el = document.getElementById('plan-text-ai-status');
    if (!el) return;
    if (!msg) {
        el.textContent = '';
        el.classList.add('hidden');
        el.classList.remove('is-err');
    } else {
        el.textContent = msg;
        el.classList.toggle('is-err', isErr);
        el.classList.remove('hidden');
    }
}

/* ---------- APERTURA EDITOR ---------- */
let _openingPlan = false;

/**
 * L'elenco clienti non contiene gli esercizi: si scaricano qui le schede complete.
 * Se non arrivano l'editor non si apre, per non salvare una scheda vuota sopra quella vera.
 */
export async function openPlanEditorForClient(client, existingPlan = null, options = {}) {
    if (_openingPlan) return;
    _openingPlan = true;
    try {
        const res = await api.getPlans(client.id);
        if (!Array.isArray(res?.plans)) throw new Error('Impossibile caricare le schede del cliente.');
        const fullPlan = existingPlan ? res.plans.find(p => p.id === existingPlan.id) : null;
        if (existingPlan && !fullPlan) throw new Error('Scheda non trovata: ricarica l\'archivio.');
        openEditorWithPlans({ ...client, plans_history: res.plans }, fullPlan, options);
    } catch (err) {
        showToast(err.message || 'Impossibile aprire la scheda.', 'err');
    } finally {
        _openingPlan = false;
    }
}

function openEditorWithPlans(client, existingPlan, { isRenewal = false } = {}) {
    if (_draftSaveTimer) {
        clearTimeout(_draftSaveTimer);
        _draftSaveTimer = null;
    }

    const ed = adminState.editor;
    const today = getLocalIsoDate();
    const draftPlanKey = (!isRenewal && existingPlan) ? existingPlan.id : null;

    const existingDraft = isRenewal ? null : loadPlanDraft(client.id, draftPlanKey);
    let restoredDraft = null;
    if (existingDraft) {
        const dt = new Date(existingDraft.savedAt);
        const isToday = dt.toDateString() === new Date().toDateString();
        const whenLabel = isToday
            ? `oggi alle ${dt.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`
            : `${dt.toLocaleDateString('it-IT')} alle ${dt.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
        if (confirm(`Trovata una bozza locale non salvata (${whenLabel}).\n\nVuoi ripristinarla?\n(Premi Annulla per eliminarla e aprire la scheda pulita)`)) {
            restoredDraft = existingDraft;
        } else {
            clearPlanDraft(client.id, draftPlanKey);
        }
    }

    ed.clientId = client.id;
    ed.clientName = client.name;
    ed.clientPlans = client.plans_history;
    ed.activeEditorTab = 'day';
    ed.activeDayIdx = 0;
    ed.previewWeek = 1;
    ed.heatmapMuscle = null;
    ed.prevPlanId = null;
    ed.prevPlanWeek = 1;
    ed.prevPlanDayIdx = 0;
    ed.prevPlanTab = 'day';
    ed.editorMode = 'visual';
    ed.isDirty = false;

    // Segnalazioni: scheda aperta o rinnovata, altrimenti l'ultima creata per il cliente
    const feedbackPlan = existingPlan || client.plans_history?.[0] || null;
    ed.feedbackPlanId = feedbackPlan?.id || null;
    ed.feedbackPlanTitle = feedbackPlan?.title || '';
    ed.feedbacks = [];
    ed.feedbackStatus = 'loading';

    if (isRenewal && existingPlan) {
        const nextNum = (client.plans_history?.length || 0) + 1;
        const weeks = Math.max(1, Math.min(12, Number(existingPlan.total_weeks) || 6));
        ed.mode = 'create';
        ed.planId = null;
        ed.title = `Scheda ${nextNum} - ${client.name}`;
        ed.notes = '';
        ed.clientNotes = sanitizeClientNotesList(existingPlan.client_notes ?? existingPlan.clientNotes)
            .map((n, i) => ({ ...n, id: `cn_ren_${Date.now()}_${i}` }));
        ed.total_weeks = weeks;
        ed.channel = existingPlan.channel || 'privato';
        ed.price = existingPlan.channel === 'studio' ? '' : (existingPlan.price != null ? String(existingPlan.price) : '');
        ed.is_paid = false;
        ed.start_date = today;
        ed.recontact_date = computeDefaultRecontact(today, weeks);
        ed.days = Array.isArray(existingPlan.days_json) && existingPlan.days_json.length > 0
            ? cloneDaysWithFreshIds(existingPlan.days_json, 'ren')
            : [makeDefaultDay(0)];
        syncPlanDuration(ed.days, ed.total_weeks);
        ed.isDirty = true;
    } else if (restoredDraft) {
        ed.mode = existingPlan ? 'edit' : 'create';
        ed.planId = existingPlan ? existingPlan.id : null;
        ed.title = restoredDraft.title || (existingPlan?.title || `Scheda ${(client.plans_history?.length || 0) + 1} - ${client.name}`);
        ed.notes = restoredDraft.notes || '';
        ed.clientNotes = sanitizeClientNotesList(restoredDraft.clientNotes);
        ed.total_weeks = Math.max(1, Math.min(12, Number(restoredDraft.total_weeks) || 6));
        ed.channel = restoredDraft.channel || 'privato';
        ed.price = restoredDraft.price != null ? String(restoredDraft.price) : '';
        ed.is_paid = !!restoredDraft.is_paid;
        ed.start_date = (restoredDraft.start_date || today).slice(0, 10);
        ed.recontact_date = (restoredDraft.recontact_date || computeDefaultRecontact(ed.start_date, ed.total_weeks)).slice(0, 10);
        ed.days = Array.isArray(restoredDraft.days) && restoredDraft.days.length > 0
            ? JSON.parse(JSON.stringify(restoredDraft.days))
            : [makeDefaultDay(0)];
        syncPlanDuration(ed.days, ed.total_weeks);
        ed.activeEditorTab = restoredDraft.activeEditorTab === 'notes' ? 'notes' : 'day';
        ed.activeDayIdx = Math.max(0, Math.min(ed.days.length - 1, Number(restoredDraft.activeDayIdx) || 0));
        ed.previewWeek = Math.max(1, Math.min(ed.total_weeks, Number(restoredDraft.previewWeek) || 1));
        ed.editorMode = restoredDraft.editorMode === 'text' ? 'text' : 'visual';
        ed.isDirty = true;
    } else if (existingPlan) {
        ed.mode = 'edit';
        ed.planId = existingPlan.id;
        ed.title = existingPlan.title || 'Scheda';
        ed.notes = existingPlan.notes || '';
        ed.clientNotes = sanitizeClientNotesList(existingPlan.client_notes ?? existingPlan.clientNotes);
        ed.total_weeks = Math.max(1, Math.min(12, Number(existingPlan.total_weeks) || 6));
        ed.channel = existingPlan.channel || 'privato';
        ed.price = existingPlan.price != null ? String(existingPlan.price) : '';
        ed.is_paid = !!existingPlan.is_paid;
        ed.start_date = (existingPlan.start_date || today).slice(0, 10);
        ed.recontact_date = (existingPlan.recontact_date || computeDefaultRecontact(ed.start_date, ed.total_weeks)).slice(0, 10);
        ed.days = Array.isArray(existingPlan.days_json) && existingPlan.days_json.length > 0
            ? JSON.parse(JSON.stringify(existingPlan.days_json))
            : [makeDefaultDay(0)];
        syncPlanDuration(ed.days, ed.total_weeks);
    } else {
        const nextNum = (client.plans_history?.length || 0) + 1;
        ed.mode = 'create';
        ed.planId = null;
        ed.title = `Scheda ${nextNum} - ${client.name}`;
        ed.notes = '';
        ed.clientNotes = [];
        ed.total_weeks = 6;
        ed.channel = 'privato';
        ed.price = '';
        ed.is_paid = false;
        ed.start_date = today;
        ed.recontact_date = computeDefaultRecontact(today, 6);
        ed.days = [makeDefaultDay(0)];
    }

    const ta = document.getElementById('plan-text-editor');
    if (ta) ta.value = restoredDraft ? (restoredDraft.rawText || '') : '';
    setTextAiStatus('');

    adminHooks.navigateTo('plan-editor', { force: true });
    document.querySelector('.plan-editor-grid-65')?.classList.remove('is-preview-full');
    document.querySelectorAll('[data-editor-pane]').forEach(b => {
        b.classList.toggle('active', b.dataset.editorPane === 'editor');
    });
    syncMetaInputsFromState();
    setEditorMode(ed.editorMode, { syncTextFromVisual: false });
    renderPlanEditorBody();
    renderPlanLivePreview();
    loadPlanFeedbacks();

    if (isRenewal) {
        showToast('Rinnovo pronto: modifica ciò che ti serve e salva!');
    } else if (restoredDraft) {
        updateDraftStatusHint(restoredDraft.savedAt);
        showToast('Bozza locale ripristinata.');
    }
}

function syncMetaInputsFromState() {
    const ed = adminState.editor;
    document.getElementById('plan-editor-heading').textContent = ed.mode === 'edit' ? `Modifica: ${ed.title}` : 'Nuova scheda';
    document.getElementById('plan-editor-client-sub').textContent = `Cliente: ${ed.clientName || '—'}`;
    document.getElementById('plan-title-input').value = ed.title;
    document.getElementById('plan-weeks-select').value = String(ed.total_weeks);
    document.getElementById('plan-price-input').value = ed.price;
    document.getElementById('plan-paid-checkbox').checked = !!ed.is_paid;
    document.getElementById('plan-start-date').value = ed.start_date;
    document.getElementById('plan-recontact-date').value = ed.recontact_date;

    document.querySelectorAll('#plan-channel-control [data-plan-channel]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.planChannel === ed.channel);
    });
    const notesEl = document.getElementById('plan-notes-input');
    if (notesEl) notesEl.value = ed.notes || '';
    updatePlanActivationBadge();

    const isStudio = ed.channel === 'studio';
    document.getElementById('plan-price-wrap')?.classList.toggle('hidden', isStudio);
    document.getElementById('plan-paid-wrap')?.classList.toggle('hidden', isStudio);
}

/* ---------- HELPER HIGHLIGHTS CELLA EXCEL ---------- */
/* Note per riga direttamente in tabella: "+ 3×10" apre il campo, senza passare dalla finestra */
function gridBlockNoteFieldHtml(exIdx, blockIdx, label, value) {
    return `
        <label class="grid-block-note">
            <span>${escapeHtml(label)}</span>
            <input type="text" maxlength="${BLOCK_NOTE_MAX}" data-ex-idx="${exIdx}" data-ed-block-note="${blockIdx}" value="${escapeHtml(value)}" placeholder="nota per ${escapeHtml(label)}" autocomplete="off">
        </label>
    `;
}

function gridBlockNotesHtml(ex, exIdx, totalWeeks) {
    if (!getGridCellValue(ex, 0).trim()) return '';

    const notes = getUniformBlockNotes(ex, totalWeeks);
    if (!notes) {
        return `<button type="button" tabindex="-1" class="grid-block-add" data-ed-detail-ex="${exIdx}">Note diverse per settimana ⚙</button>`;
    }

    const labels = [];
    for (let w = 1; w <= totalWeeks; w++) {
        parseTargetBlocks(getExerciseTargetForWeek(ex, w)).forEach((blk, i) => { labels[i] ||= blk.replace(/x(?=\s*\d)/gi, '×').replace(/x(?=\s*(?:max|amrap))/gi, '×'); });
    }

    return labels.map((label, i) => (notes[i]
        ? gridBlockNoteFieldHtml(exIdx, i, label, notes[i])
        : `<button type="button" tabindex="-1" class="grid-block-add" data-ex-idx="${exIdx}" data-ed-add-block-note="${i}" data-label="${escapeHtml(label)}" title="Aggiungi una nota solo alla riga ${escapeHtml(label)}">+ ${escapeHtml(label)}</button>`
    )).join('');
}

function syncRowStepHighlights(tr, progression) {
    if (!tr || !Array.isArray(progression)) return;
    tr.querySelectorAll('input[data-grid-week]').forEach((inp) => {
        const wIdx = Number(inp.dataset.gridWeek);
        const cur = String(progression[wIdx] || '').trim();
        const prev = wIdx > 0 ? String(progression[wIdx - 1] || '').trim() : cur;
        const isStep = wIdx > 0 && cur !== '' && prev !== '' && cur !== prev;
        inp.classList.toggle('is-step-change', isStep);
    });
}

function focusGridCell(rowIdx, colKey) {
    const dayHost = document.getElementById('plan-active-day-editor');
    if (!dayHost) return;
    const selector = `input[data-ex-idx="${rowIdx}"][data-grid-col="${colKey}"]`;
    const nextInp = dayHost.querySelector(selector);
    if (nextInp) {
        nextInp.focus();
        nextInp.select?.();
    }
}

function updateNotesTabCountBadge() {
    const notesBtn = document.querySelector('#plan-editor-days-tabs [data-ed-notes-tab]');
    if (!notesBtn) return;
    const count = getNonEmptyClientNotes(adminState.editor.clientNotes).length;
    let badge = notesBtn.querySelector('.notes-tab-count');
    if (count > 0) {
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'notes-tab-count tabular-nums';
            notesBtn.appendChild(badge);
        }
        badge.textContent = String(count);
    } else if (badge) {
        badge.remove();
    }
}

/* ---------- RENDER PANE "NOTE" VISIBILI AL CLIENTE ---------- */
function renderClientNotesEditorPane(editorHost) {
    const ed = adminState.editor;
    if (!Array.isArray(ed.clientNotes)) ed.clientNotes = [];
    const blocks = ed.clientNotes;

    const blocksHtml = blocks.length > 0
        ? blocks.map((note, idx) => {
            const preset = CLIENT_NOTE_PRESETS[note.category] || CLIENT_NOTE_PRESETS.custom;
            return `
                <div class="client-note-block-card" data-cn-idx="${idx}">
                    <div class="client-note-block-top">
                        <select class="input-field" data-cn-field="category" data-cn-idx="${idx}" aria-label="Categoria sezione">
                            ${CLIENT_NOTE_CATEGORIES.map(c => `
                                <option value="${escapeHtml(c.id)}" ${note.category === c.id ? 'selected' : ''}>${escapeHtml(c.label)}</option>
                            `).join('')}
                        </select>
                        <input
                            type="text"
                            class="input-field"
                            data-cn-field="title"
                            data-cn-idx="${idx}"
                            maxlength="100"
                            value="${escapeHtml(note.title || '')}"
                            placeholder="Titolo sezione (es. Stretching, Mobilità, Avvicinamento...)"
                        >
                        <div class="plan-grid-actions">
                            <button type="button" class="plan-grid-icon-btn" data-cn-move="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Sposta su">↑</button>
                            <button type="button" class="plan-grid-icon-btn" data-cn-move="${idx}" data-dir="1" ${idx === blocks.length - 1 ? 'disabled' : ''} title="Sposta giù">↓</button>
                            <button type="button" class="plan-grid-icon-btn is-danger" data-cn-del="${idx}" title="Rimuovi blocco">×</button>
                        </div>
                    </div>
                    <textarea
                        rows="4"
                        maxlength="3000"
                        class="input-field"
                        data-cn-field="content"
                        data-cn-idx="${idx}"
                        placeholder="${escapeHtml(preset.placeholder)}"
                    >${escapeHtml(note.content || '')}</textarea>
                </div>
            `;
        }).join('')
        : `<div class="empty-state-box">
               Nessuna nota visibile al cliente inserita.<br>
               Usa i pulsanti rapidi qui sopra per aggiungere <strong>Stretching</strong>, <strong>Mobilità</strong>, <strong>Riscaldamento</strong>, <strong>Serie di avvicinamento</strong> o <strong>Indicazioni</strong>.
           </div>`;

    editorHost.innerHTML = `
        <div class="client-notes-editor-head">
            <div>
                <div style="font-size:14px;font-weight:800;color:var(--text);">Note visibili al cliente</div>
                <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
                    Compaiono nell'app dell'atleta nella scheda <strong>Note</strong> (prima di Giorno 1). Usa una riga per punto elenco (es. <code>- ...</code>).
                </div>
            </div>
            <span class="badge badge-online">Visibile all'atleta</span>
        </div>

        <div class="client-notes-quickbar" role="group" aria-label="Aggiungi sezione nota rapida">
            <button type="button" class="client-note-quick-btn" data-cn-add-preset="stretching">+ Stretching</button>
            <button type="button" class="client-note-quick-btn" data-cn-add-preset="mobility">+ Mobilità</button>
            <button type="button" class="client-note-quick-btn" data-cn-add-preset="warmup">+ Riscaldamento</button>
            <button type="button" class="client-note-quick-btn" data-cn-add-preset="approach">+ Avvicinamento</button>
            <button type="button" class="client-note-quick-btn" data-cn-add-preset="info">+ Indicazioni</button>
            <button type="button" class="client-note-quick-btn" data-cn-add-preset="custom">+ Blocco libero</button>
        </div>

        <div class="client-notes-blocks-list">
            ${blocksHtml}
        </div>
    `;
}

/* ---------- RENDER MODALITÀ VISUALE (TAB NOTE + GRIGLIA EXCEL) ---------- */
export function renderPlanEditorBody() {
    const ed = adminState.editor;
    if (ed.days.length === 0) ed.days.push(makeDefaultDay(0));
    if (ed.activeDayIdx >= ed.days.length) ed.activeDayIdx = ed.days.length - 1;
    if (!Array.isArray(ed.clientNotes)) ed.clientNotes = [];

    const isNotesTab = ed.activeEditorTab === 'notes';
    const validNotesCount = getNonEmptyClientNotes(ed.clientNotes).length;

    // Nasconde "Duplica giorno" quando si è sul tab Note
    document.getElementById('plan-dup-day-btn')?.classList.toggle('hidden', isNotesTab);

    const tabsEl = document.getElementById('plan-editor-days-tabs');
    if (tabsEl) {
        const notesTabHtml = `
            <button type="button" class="day-tab-btn is-notes-tab ${isNotesTab ? 'active' : ''}" data-ed-notes-tab="1" title="Note visibili al cliente (stretching, mobilità, avvicinamento...)">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/>
                    <path d="M15 3v4a2 2 0 0 0 2 2h4"/>
                    <path d="M8 13h8"/><path d="M8 17h5"/>
                </svg>
                <span>Note</span>
                ${validNotesCount > 0 ? `<span class="notes-tab-count tabular-nums">${validNotesCount}</span>` : ''}
            </button>
        `;

        const dayTabsHtml = ed.days.map((d, idx) => `
            <button type="button" class="day-tab-btn ${!isNotesTab && idx === ed.activeDayIdx ? 'active' : ''}" data-ed-day-tab="${idx}">
                ${escapeHtml(d.name || `Giorno ${idx + 1}`)}
            </button>
        `).join('');

        tabsEl.innerHTML = notesTabHtml + dayTabsHtml;
    }

    const editorHost = document.getElementById('plan-active-day-editor');
    if (!editorHost) return;

    if (isNotesTab) {
        renderClientNotesEditorPane(editorHost);
        return;
    }

    const totalWeeks = Math.max(1, Math.min(12, Number(ed.total_weeks) || 6));
    const curWeek = ed.previewWeek || 1;
    const activeDay = ed.days[ed.activeDayIdx];
    if (!activeDay) return;

    const iconOpts = [
        ['dumbbell', 'Generico'], ['chest', 'Petto'], ['back', 'Dorso'], ['legs', 'Gambe'],
        ['shoulders', 'Spalle'], ['arms', 'Braccia'], ['push', 'Push'], ['pull', 'Pull'],
        ['core', 'Core'], ['fullbody', 'Full Body'], ['cardio', 'Cardio'],
    ];

    const dayExercises = activeDay.exercises || [];
    const weekHeadersHtml = Array.from({ length: totalWeeks }, (_, wIdx) => {
        const wNum = wIdx + 1;
        const isActiveWk = curWeek === wNum;
        return `
            <th class="col-week ${isActiveWk ? 'is-active-week' : ''}">
                <button type="button" class="plan-grid-week-th" data-grid-focus-week="${wNum}" title="Mostra S${wNum} nell'anteprima live">S${wNum}</button>
            </th>
        `;
    }).join('');

    const rowsHtml = dayExercises.map((ex, eIdx) => {
        ensureExerciseProgression(ex, totalWeeks);
        const restsArr = getExerciseRestsForWeek(ex, 1);
        const restVal = restsArr.filter(Boolean).join(' + ');
        const hasAdvanced = !!ex.week0Target || hasCustomRestsByWeek(ex, totalWeeks);

        const weekCellsHtml = Array.from({ length: totalWeeks }, (_, wIdx) => {
            const val = getGridCellValue(ex, wIdx);
            const prevVal = wIdx > 0 ? getGridCellValue(ex, wIdx - 1) : val;
            const isStep = wIdx > 0 && val.trim() !== '' && prevVal.trim() !== '' && val.trim() !== prevVal.trim();
            return `
                <td class="col-week">
                    <input
                        type="text"
                        class="plan-grid-input mono ${isStep ? 'is-step-change' : ''}"
                        data-ex-idx="${eIdx}"
                        data-grid-week="${wIdx}"
                        data-grid-col="w${wIdx}"
                        value="${escapeHtml(val)}"
                        placeholder="${wIdx === 0 ? '3x10' : '—'}"
                        autocomplete="off"
                    >
                </td>
            `;
        }).join('');

        return `
            <tr data-grid-row="${eIdx}">
                <td class="col-ex">
                    <div class="plan-grid-ex-cell">
                        <span class="plan-grid-row-num tabular-nums">${eIdx + 1}</span>
                        <input
                            type="text"
                            class="plan-grid-input plan-grid-name-input"
                            data-ex-idx="${eIdx}"
                            data-ed-ex-field="name"
                            data-grid-col="name"
                            value="${escapeHtml(ex.name || '')}"
                            placeholder="Nome esercizio"
                            autocomplete="off"
                        >
                    </div>
                </td>
                ${weekCellsHtml}
                <td class="col-rest">
                    <input
                        type="text"
                        class="plan-grid-input mono"
                        data-ex-idx="${eIdx}"
                        data-ed-ex-field="rest"
                        data-grid-col="rest"
                        value="${escapeHtml(restVal)}"
                        placeholder="2'"
                        autocomplete="off"
                    >
                </td>
                <td class="col-note">
                    <input
                        type="text"
                        class="plan-grid-input"
                        data-ex-idx="${eIdx}"
                        data-ed-ex-field="coachNote"
                        data-grid-col="note"
                        value="${escapeHtml(ex.coachNote || '')}"
                        placeholder="Rest-Pause, TUT, fermo, RIR..."
                        autocomplete="off"
                    >
                    <div class="grid-block-notes" data-ed-block-notes="${eIdx}">${gridBlockNotesHtml(ex, eIdx, totalWeeks)}</div>
                </td>
                <td class="col-actions">
                    <div class="plan-grid-actions">
                        <button type="button" tabindex="-1" class="plan-grid-icon-btn ${hasAdvanced ? 'has-adv' : ''}" data-ed-detail-ex="${eIdx}" title="Opzioni avanzate (S0, recuperi per settimana/blocco)">⚙</button>
                        <button type="button" tabindex="-1" class="plan-grid-icon-btn" data-ed-move-ex="${eIdx}" data-dir="-1" ${eIdx === 0 ? 'disabled' : ''} title="Sposta su">↑</button>
                        <button type="button" tabindex="-1" class="plan-grid-icon-btn" data-ed-move-ex="${eIdx}" data-dir="1" ${eIdx === dayExercises.length - 1 ? 'disabled' : ''} title="Sposta giù">↓</button>
                        <button type="button" tabindex="-1" class="plan-grid-icon-btn is-danger" data-ed-del-ex="${eIdx}" title="Rimuovi esercizio">×</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    const gridBlockHtml = dayExercises.length > 0
        ? `
            <div class="plan-grid-hint">
                <span>✦ <strong>Cascata automatica:</strong> modificando una settimana il valore si propaga fino a <strong>S${totalWeeks}</strong> lasciando intatte le precedenti. Usa <kbd>Tab</kbd> / <kbd>Invio</kbd> per muoverti.</span>
            </div>
            <div class="plan-grid-scroll">
                <table class="plan-excel-table" aria-label="Tabella esercizi e progressioni">
                    <thead>
                        <tr>
                            <th class="col-ex">Esercizio</th>
                            ${weekHeadersHtml}
                            <th class="col-rest">Rec.</th>
                            <th class="col-note">Note / Tecnica</th>
                            <th class="col-actions">Azioni</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>
            </div>
        `
        : '<div class="empty-state-box" style="margin-bottom:10px;">Nessun esercizio in questo giorno. Aggiungilo qui sotto oppure passa alla scheda <strong>Testo</strong> e usa ✦ Gemini.</div>';

    editorHost.innerHTML = `
        <div class="form-grid-2" style="margin-bottom:12px;">
            <div>
                <label class="field-label">Nome giorno</label>
                <input type="text" id="ed-day-name-input" class="input-field" value="${escapeHtml(activeDay.name || '')}">
            </div>
            <div>
                <label class="field-label">Icona muscolare</label>
                <div style="display:flex;gap:8px;">
                    <select id="ed-day-icon-select" class="input-field">
                        ${iconOpts.map(([val, lbl]) => `<option value="${val}" ${activeDay.icon === val ? 'selected' : ''}>${lbl}</option>`).join('')}
                    </select>
                    ${ed.days.length > 1 ? '<button type="button" id="ed-delete-day-btn" class="btn btn-danger btn-sm">Elimina</button>' : ''}
                </div>
            </div>
        </div>

        <div id="ed-exercises-list">
            ${gridBlockHtml}
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
            <button type="button" id="ed-add-ex-btn" class="btn btn-ghost btn-sm">+ Aggiungi esercizio</button>
            <button type="button" id="ed-pick-library-btn" class="btn btn-amber btn-sm">Scegli da libreria</button>
        </div>
    `;
}

function getPreviousPlansForEditorClient() {
    const ed = adminState.editor;
    if (!ed.clientId) return [];
    return (ed.clientPlans || []).filter(p => p && p.id !== ed.planId);
}

function summarizeExProgressionShort(ex, totalWeeks) {
    const segs = [];
    let start = 1;
    while (start <= totalWeeks) {
        const sig = getExerciseTargetForWeek(ex, start);
        let end = start;
        while (end + 1 <= totalWeeks && getExerciseTargetForWeek(ex, end + 1) === sig) {
            end += 1;
        }
        segs.push(`${start === end ? `S${start}` : `S${start}-${end}`}: ${sig}`);
        start = end + 1;
    }
    return segs.join(' · ');
}

function renderPreviousPlanPreview(host) {
    const ed = adminState.editor;
    const prevPlans = getPreviousPlansForEditorClient();

    if (prevPlans.length === 0) {
        host.innerHTML = `
            <div class="preview-app-shell">
                <div class="empty-state-box">
                    Nessuna scheda precedente in archivio per <strong>${escapeHtml(ed.clientName || 'questo cliente')}</strong>.
                </div>
            </div>
        `;
        return;
    }

    let selectedPlan = prevPlans.find(p => p.id === ed.prevPlanId) || prevPlans[0];
    ed.prevPlanId = selectedPlan.id;

    const totalWeeks = Math.max(1, Math.min(12, Number(selectedPlan.total_weeks) || 6));
    const days = Array.isArray(selectedPlan.days_json) ? selectedPlan.days_json : [];
    const prevNotes = getNonEmptyClientNotes(selectedPlan.client_notes ?? selectedPlan.clientNotes);
    const hasW0 = planHasWeek0(days);

    let curWeek = Number(ed.prevPlanWeek ?? 1);
    if (curWeek === 0 && !hasW0) curWeek = 1;
    if (curWeek > totalWeeks) curWeek = totalWeeks;
    ed.prevPlanWeek = curWeek;

    if (ed.prevPlanDayIdx >= days.length) ed.prevPlanDayIdx = Math.max(0, days.length - 1);
    const isNotesTab = ed.prevPlanTab === 'notes' && prevNotes.length > 0;
    if (!isNotesTab && ed.prevPlanTab === 'notes') ed.prevPlanTab = 'day';

    const selectorHtml = prevPlans.length > 1
        ? `
            <select class="input-field prev-plan-select" data-prev-plan-select="1" aria-label="Scegli scheda precedente">
                ${prevPlans.map(p => `
                    <option value="${escapeHtml(p.id)}" ${p.id === selectedPlan.id ? 'selected' : ''}>
                        ${escapeHtml(p.title || 'Scheda')} (${p.total_weeks || 6} sett.)
                    </option>
                `).join('')}
            </select>
        `
        : `<div style="font-size:13.5px;font-weight:800;color:#f8fafc;">${escapeHtml(selectedPlan.title || 'Scheda precedente')}</div>`;

    const weekNums = hasW0
        ? [0, ...Array.from({ length: totalWeeks }, (_, i) => i + 1)]
        : Array.from({ length: totalWeeks }, (_, i) => i + 1);

    const weekPillsHtml = weekNums.map(w => `
        <button type="button" class="preview-week-pill ${curWeek === w ? 'active' : ''}" data-prev-week="${w}">S${w}</button>
    `).join('');

    const notesPillHtml = prevNotes.length > 0
        ? `<button type="button" class="preview-day-pill is-notes-pill ${isNotesTab ? 'active' : ''}" data-prev-notes="1">Note (${prevNotes.length})</button>`
        : '';

    const dayPillsHtml = notesPillHtml + days.map((d, i) => `
        <button type="button" class="preview-day-pill ${!isNotesTab && i === ed.prevPlanDayIdx ? 'active' : ''}" data-prev-day="${i}">
            ${escapeHtml(d.name || `G${i + 1}`)}
        </button>
    `).join('');

    let bodyHtml = '';
    if (isNotesTab) {
        bodyHtml = prevNotes.map((n, nIdx) => `
            <div class="preview-note-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <div class="preview-note-cat">${escapeHtml(CLIENT_NOTE_CAT_LABEL[n.category] || 'Indicazioni')}</div>
                    <button type="button" class="prev-copy-btn" data-prev-copy-note="${nIdx}" title="Copia questa sezione nelle Note della nuova scheda">+ Copia</button>
                </div>
                <div class="preview-note-title">${escapeHtml(n.title || 'Nota')}</div>
                ${n.content ? `<div class="preview-note-body">${escapeHtml(n.content)}</div>` : ''}
            </div>
        `).join('');
    } else {
        const activeDay = days[ed.prevPlanDayIdx] || null;
        const exList = activeDay && Array.isArray(activeDay.exercises) ? activeDay.exercises : [];

        bodyHtml = exList.length === 0
            ? '<div class="empty-state-box">Nessun esercizio in questo giorno.</div>'
            : exList.map((ex, eIdx) => {
                const targetStr = getExerciseTargetForWeek(ex, curWeek);
                const blocks = parseTargetBlocks(targetStr);
                const restsArr = getExerciseRestsForWeek(ex, curWeek);
                const isVar = computeHasWeeklyProg(ex, totalWeeks);
                const progLine = isVar ? summarizeExProgressionShort(ex, totalWeeks) : '';

                const blocksHtml = blocks.map((blk, bIdx) => {
                    const rLabel = normalizeRestLabel(restsArr[bIdx] || (blocks.length === 1 ? restsArr[0] : '') || '');
                    return `
                        <div class="preview-block-row">
                            <div class="preview-block-left">
                                <span class="preview-block-target">${escapeHtml(blk.replace(/x/gi, '×'))}</span>
                                ${rLabel ? `<span class="preview-block-rest">⏱ ${escapeHtml(rLabel)}</span>` : ''}
                            </div>
                        </div>
                        ${previewBlockNoteHtml(ex, curWeek, bIdx)}
                    `;
                }).join('');

                return `
                    <div class="preview-ex-card is-readonly">
                        <div class="preview-ex-head">
                            <div class="preview-ex-name">${escapeHtml(ex.name || 'Senza nome')}</div>
                            <button type="button" class="prev-copy-btn" data-prev-copy-ex="${eIdx}" title="Copia esercizio nel giorno corrente dell'editor">+ Copia</button>
                        </div>
                        ${ex.coachNote ? `<div class="preview-ex-note">${escapeHtml(ex.coachNote)}</div>` : ''}
                        ${progLine ? `<div class="prev-ex-prog-line mono">${escapeHtml(progLine)}</div>` : ''}
                        <div class="preview-blocks-stack">${blocksHtml}</div>
                    </div>
                `;
            }).join('');
    }

    const ptNotesHtml = selectedPlan.notes
        ? `<div class="prev-plan-notes-box"><strong>Appunti PT vecchia scheda:</strong> ${escapeHtml(selectedPlan.notes)}</div>`
        : '';

    host.innerHTML = `
        <div class="preview-app-shell">
            <div class="prev-plan-bar">
                <div style="min-width:0;flex:1;">
                    <div style="font-size:10px;font-weight:800;letter-spacing:0.08em;color:var(--amber);margin-bottom:4px;">SCHEDA PRECEDENTE (SOLA LETTURA)</div>
                    ${selectorHtml}
                </div>
                <span class="badge badge-studio" style="flex-shrink:0;">${totalWeeks} sett.</span>
            </div>

            ${ptNotesHtml}

            <div class="preview-weeks-strip">${weekPillsHtml}</div>
            <div class="preview-days-strip">${dayPillsHtml}</div>

            <div style="display:flex;flex-direction:column;gap:8px;">
                ${bodyHtml}
            </div>
        </div>
    `;
}

/* ---------- SEGNALAZIONI ATLETA (SOLA LETTURA) ---------- */
let feedbackRequestSeq = 0;

function updateFeedbackBadge() {
    const badge = document.getElementById('preview-feedback-count');
    if (!badge) return;
    const count = adminState.editor.feedbacks.length;
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count === 0);
}

async function loadPlanFeedbacks() {
    const ed = adminState.editor;
    const planId = ed.feedbackPlanId;
    const seq = ++feedbackRequestSeq;
    updateFeedbackBadge();

    let feedbacks = [];
    let status = 'ok';
    if (planId) {
        try {
            const data = await api.getPlanFeedbacks(planId);
            feedbacks = Array.isArray(data?.feedbacks) ? data.feedbacks : [];
        } catch (err) {
            console.error('Errore lettura segnalazioni:', err);
            status = 'error';
        }
    }
    if (seq !== feedbackRequestSeq) return; // risposta superata da una richiesta più recente

    ed.feedbacks = feedbacks;
    ed.feedbackStatus = status;
    updateFeedbackBadge();
    if (ed.previewMode === 'feedback') renderPlanLivePreview();
}

function renderFeedbackPreview(host) {
    const ed = adminState.editor;

    let bodyHtml;
    if (ed.feedbackStatus === 'error') {
        bodyHtml = '<div class="empty-state-box">Impossibile caricare le segnalazioni. Riapri la sezione per riprovare.</div>';
    } else if (ed.feedbacks.length === 0) {
        bodyHtml = ed.feedbackStatus === 'loading'
            ? '<div class="empty-state-box">Caricamento…</div>'
            : '<div class="empty-state-box">Nessuna segnalazione per questa scheda.</div>';
    } else {
        bodyHtml = ed.feedbacks.map((fb) => {
            const ts = Number(fb.updated_at) || 0;
            const when = ts ? new Date(ts).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }) : '';
            const dayPrefix = fb.day_name ? `${fb.day_name} · ` : '';
            return `
                <div class="preview-ex-card is-readonly">
                    <div class="preview-ex-head">
                        <div class="preview-ex-name">${escapeHtml(dayPrefix + (fb.exercise_name || 'Esercizio'))}</div>
                        <span class="preview-volume-badge">${when}</span>
                    </div>
                    <div class="preview-ex-note">"${escapeHtml(fb.reason)}"</div>
                </div>
            `;
        }).join('');
    }

    const titleHtml = ed.feedbackPlanId
        ? escapeHtml(ed.feedbackPlanTitle || 'Scheda')
        : 'Nessuna scheda di riferimento';

    host.innerHTML = `
        <div class="preview-app-shell">
            <div class="prev-plan-bar">
                <div style="min-width:0;flex:1;">
                    <div style="font-size:10px;font-weight:800;letter-spacing:0.08em;color:var(--amber);margin-bottom:4px;">SEGNALAZIONI (SOLA LETTURA)</div>
                    <div style="font-size:13.5px;font-weight:800;color:#f8fafc;">${titleHtml}</div>
                </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
                ${bodyHtml}
            </div>
        </div>
    `;
}

/* ---------- RENDER ANTEPRIMA LIVE 35% (APP + PDF CON SEZIONE NOTE) ---------- */
export function renderPlanLivePreview() {
    updatePlanActivationBadge();
    const host = document.getElementById('plan-live-preview');
    if (!host) return;
    const ed = adminState.editor;
    const curWeek = ed.previewWeek ?? 1;
    const validClientNotes = getNonEmptyClientNotes(ed.clientNotes);
    const isViewingNotes = ed.activeEditorTab === 'notes';

    // Aggiorna contatore volume (giorni · esercizi · serie · note)
    const volBadge = document.getElementById('preview-volume-badge');
    if (volBadge) {
        let exCount = 0;
        let setsCount = 0;
        for (const d of ed.days || []) {
            for (const ex of d.exercises || []) {
                if (!String(ex.name || '').trim()) continue;
                exCount += 1;
                setsCount += estimateSetsFromTarget(getExerciseTargetForWeek(ex, curWeek));
            }
        }
        const notesSuffix = validClientNotes.length > 0 ? ` · ${validClientNotes.length} note` : '';
        volBadge.textContent = `${ed.days.length} giorn${ed.days.length === 1 ? 'o' : 'i'} · ${exCount} es. · ~${setsCount} serie${notesSuffix}`;
    }

    if (ed.previewMode === 'feedback') {
        renderFeedbackPreview(host);
        return;
    }

    if (ed.previewMode === 'previous') {
        renderPreviousPlanPreview(host);
        return;
    }

    if (ed.previewMode === 'muscles') {
        renderPlanMuscleHeatmap(host, {
            days: ed.days,
            weekNum: Math.max(1, curWeek),
            totalWeeks: ed.total_weeks,
            allExercises: getAllExercises(),
            activeMuscle: ed.heatmapMuscle,
        });
        return;
    }

    if (ed.previewMode === 'pdf') {
        const hasW0 = planHasWeek0(ed.days);
        const weekCols = hasW0
            ? [0, ...Array.from({ length: ed.total_weeks }, (_, i) => i + 1)]
            : Array.from({ length: ed.total_weeks }, (_, i) => i + 1);
        const customPdfLogo = adminState.trainer?.pdf_logo_url || '';
        const pdfPreviewLogoHtml = customPdfLogo
            ? `<img src="${escapeHtml(customPdfLogo)}" alt="Logo" class="preview-pdf-custom-logo">`
            : `<span class="brand-logo-box" style="width:32px;height:32px;padding:5px;border-radius:8px;">
            <img src="./assets/logo.svg" alt="Avanguard" class="brand-logo-img">
            </span>`;

        const pdfNotesHtml = validClientNotes.length > 0
            ? `
                <div class="preview-pdf-notes-wrap">
                    <div class="preview-pdf-notes-head">NOTE &amp; INDICAZIONI PER L'ATLETA</div>
                    <div class="preview-pdf-notes-grid">
                        ${validClientNotes.map(n => `
                            <div class="preview-pdf-note-item">
                                <div class="preview-pdf-note-title">${escapeHtml(n.title || CLIENT_NOTE_CAT_LABEL[n.category] || 'Nota')}</div>
                                ${n.content ? `<div class="preview-pdf-note-text">${escapeHtml(n.content)}</div>` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>
            `
            : '';

        host.innerHTML = `
            <div class="preview-pdf-matrix-wrap">
                <div class="preview-pdf-header">
                    <div style="display:flex;align-items:center;gap:10px;">
                        ${pdfPreviewLogoHtml}
                        <div>
                            <div style="font-size:9px;font-weight:800;letter-spacing:0.08em;color:#e2b83b;">COACH: ${escapeHtml((adminState.trainer?.name || 'PT').toUpperCase())}</div>
                            <div style="font-size:13px;font-weight:800;">${escapeHtml(ed.clientName)} — ${escapeHtml(ed.title)}</div>
                        </div>
                    </div>
                    <div style="font-size:10.5px;color:#cbd5e1;font-weight:700;text-align:right;">
                        ${ed.total_weeks} settimane<br>
                        <span style="font-size:9.5px;color:#e2b83b;">Celle oro = variazione</span>
                    </div>
                </div>

                <div style="padding:10px;">
                    ${pdfNotesHtml}
                    ${ed.days.map(d => `
                        <div style="margin-bottom:12px;">
                            <div style="font-size:11px;font-weight:800;background:#181e2c;color:#ffffff;padding:5px 8px;border-left:3px solid #e2b83b;border-radius:4px 4px 0 0;">
                                ${escapeHtml(d.name)}
                            </div>
                            <table class="preview-pdf-table">
                                <thead>
                                    <tr>
                                        <th style="min-width:130px;">Esercizio</th>
                                        ${weekCols.map(w => `<th>${w === 0 ? 'S0' : `S${w}`}</th>`).join('')}
                                    </tr>
                                </thead>
                                <tbody>
                                    ${(d.exercises || []).length === 0
                                        ? `<tr><td colspan="${weekCols.length + 1}" style="color:#94a3b8;font-style:italic;">Nessun esercizio</td></tr>`
                                        : d.exercises.map(ex => {
                                            let prevSig = null;
                                            const cellsHtml = weekCols.map((w, wIdx) => {
                                                const t = getExerciseTargetForWeek(ex, w);
                                                const rArr = getExerciseRestsForWeek(ex, w);
                                                const blocks = parseTargetBlocks(t);
                                                const sig = `${t}|${rArr.join('/')}`;
                                                const changed = wIdx > 0 && prevSig !== null && sig !== prevSig;
                                                prevSig = sig;
                                                const body = blocks.map((b, bi) => {
                                                    const r = rArr[bi] || (blocks.length === 1 ? rArr[0] : '') || '';
                                                    return `<div><strong>${escapeHtml(b)}</strong>${r ? ` <span style="color:#64748b;">(${escapeHtml(r)})</span>` : ''}</div>`;
                                                }).join('');
                                                return `<td class="${changed ? 'is-changed' : ''}" style="text-align:center;">${body}</td>`;
                                            }).join('');

                                            return `
                                                <tr>
                                                    <td>
                                                        <strong>${escapeHtml(ex.name)}</strong>
                                                        ${ex.coachNote ? `<div style="font-size:9.5px;color:#64748b;margin-top:2px;">${escapeHtml(ex.coachNote)}</div>` : ''}
                                                        ${summarizeBlockNotes(ex, weekCols, w => parseTargetBlocks(getExerciseTargetForWeek(ex, w)))
                                                            .map(line => `<div style="font-size:9.5px;color:#64748b;margin-top:2px;">↳ ${escapeHtml(line)}</div>`).join('')}
                                                    </td>
                                                    ${cellsHtml}
                                                </tr>
                                            `;
                                        }).join('')}
                                </tbody>
                            </table>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
        return;
    }

    // Anteprima App Client (con pill "Note" prima di Giorno 1)
    const activeDay = ed.days[ed.activeDayIdx] || ed.days[0];
    const hasW0 = planHasWeek0(ed.days);
    const weekNums = [];
    if (hasW0) weekNums.push(0);
    for (let w = 1; w <= ed.total_weeks; w++) weekNums.push(w);

    const weekPillsHtml = weekNums.map(w => `
        <button type="button" class="preview-week-pill ${curWeek === w ? 'active' : ''}" data-preview-week="${w}">S${w}</button>
    `).join('');

    const showNotesPill = validClientNotes.length > 0 || isViewingNotes;
    const notesPillHtml = showNotesPill
        ? `<button type="button" class="preview-day-pill is-notes-pill ${isViewingNotes ? 'active' : ''}" data-preview-notes="1">
               <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                   <path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/>
               </svg>
               <span>Note</span>
           </button>`
        : '';

    const dayPillsHtml = notesPillHtml + ed.days.map((d, i) => `
        <button type="button" class="preview-day-pill ${!isViewingNotes && i === ed.activeDayIdx ? 'active' : ''}" data-preview-day="${i}">${escapeHtml(d.name || `G${i + 1}`)}</button>
    `).join('');

    let bodyCardsHtml = '';
    if (isViewingNotes) {
        bodyCardsHtml = validClientNotes.length === 0
            ? '<div class="empty-state-box">Aggiungi almeno un blocco a sinistra: apparirà qui nella schermata Note dell\'app cliente.</div>'
            : validClientNotes.map(n => `
                <div class="preview-note-card">
                    <div class="preview-note-cat">${escapeHtml(CLIENT_NOTE_CAT_LABEL[n.category] || 'Indicazioni')}</div>
                    <div class="preview-note-title">${escapeHtml(n.title || 'Nota')}</div>
                    ${n.content ? `<div class="preview-note-body">${escapeHtml(n.content)}</div>` : ''}
                </div>
            `).join('');
    } else {
        bodyCardsHtml = (activeDay?.exercises || []).length === 0
            ? '<div class="empty-state-box">Aggiungi esercizi a sinistra o usa la scheda <strong>Testo + ✦ Gemini</strong>.</div>'
            : activeDay.exercises.map((ex, eIdx) => {
                const targetStr = getExerciseTargetForWeek(ex, curWeek);
                const blocks = parseTargetBlocks(targetStr);
                const restsArr = getExerciseRestsForWeek(ex, curWeek);
                const isVar = computeHasWeeklyProg(ex, ed.total_weeks);

                const blocksHtml = blocks.map((blk, bIdx) => {
                    const rLabel = normalizeRestLabel(restsArr[bIdx] || (blocks.length === 1 ? restsArr[0] : '') || '');
                    const blkTag = blk.replace(/x/gi, '×');
                    return `
                        <div class="preview-block-row">
                            <div class="preview-block-left">
                                <span class="preview-block-target">${escapeHtml(blkTag)}</span>
                                ${rLabel ? `<span class="preview-block-rest">⏱ ${escapeHtml(rLabel)}</span>` : ''}
                            </div>
                            <span class="preview-block-kg">${blocks.length > 1 ? `Carico ${bIdx + 1}` : '— kg'}</span>
                        </div>
                        ${previewBlockNoteHtml(ex, curWeek, bIdx)}
                    `;
                }).join('');

                return `
                    <div class="preview-ex-card" data-preview-open-detail="${eIdx}" title="Clicca per modificare target, recuperi e progressioni">
                        <div class="preview-ex-head">
                            <div class="preview-ex-name">${escapeHtml(ex.name || 'Senza nome')}</div>
                            ${isVar ? `<span class="ex-mini-tag is-prog" style="font-size:9.5px;">S${curWeek}</span>` : ''}
                        </div>
                        ${ex.coachNote ? `<div class="preview-ex-note">${escapeHtml(ex.coachNote)}</div>` : ''}
                        <div class="preview-blocks-stack">${blocksHtml}</div>
                    </div>
                `;
            }).join('');
    }

    host.innerHTML = `
        <div class="preview-app-shell">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <div>
                    <div style="font-size:10px;font-weight:800;letter-spacing:0.08em;color:var(--amber);">AVANGUARD WORKOUT</div>
                    <div style="font-size:13.5px;font-weight:800;">${escapeHtml(ed.clientName)} · ${escapeHtml(ed.title)}</div>
                </div>
                <span class="badge badge-studio">S${curWeek} / S${ed.total_weeks}</span>
            </div>

            <div class="preview-weeks-strip">${weekPillsHtml}</div>
            <div class="preview-days-strip">${dayPillsHtml}</div>

            <div style="display:flex;flex-direction:column;gap:8px;">
                ${bodyCardsHtml}
            </div>
        </div>
    `;
}

function previewBlockNoteHtml(ex, week, blockIdx) {
    const note = getBlockNotesForWeek(ex, week)[blockIdx];
    return note ? `<div class="preview-block-note">↳ ${escapeHtml(note)}</div>` : '';
}

/* ---------- MODALE DETTAGLIO & PROGRESSIONE ESERCIZIO (NATIVO PT) ---------- */
function buildBlockRestChipsHtml(blocks, rests, dataAttrName, rowKey) {
    return blocks.map((blk, bi) => `
        <label class="ex-pt-rest-chip">
            <span>${escapeHtml(blk.replace(/x/gi, '×'))}</span>
            <input type="text" class="mono" ${dataAttrName}="${rowKey !== null ? `${rowKey}:${bi}` : bi}" value="${escapeHtml(rests[bi] || '')}" placeholder="rec.">
        </label>
    `).join('');
}

function buildBlockNoteInputsHtml(blocks, notes, dataAttrName, rowKey) {
    return blocks.map((blk, bi) => `
        <label class="ex-pt-note-chip">
            <span>${escapeHtml(blk.replace(/x/gi, '×'))}</span>
            <input type="text" maxlength="${BLOCK_NOTE_MAX}" ${dataAttrName}="${rowKey !== null ? `${rowKey}:${bi}` : bi}" value="${escapeHtml(notes[bi] || '')}" placeholder="nota per questa riga (opzionale)">
        </label>
    `).join('');
}

function renderUniformRests() {
    if (!_detailDraft) return;
    const wrap = document.getElementById('ex-det-uniform-rests');
    if (!wrap) return;

    const blocks = parseTargetBlocks(_detailDraft.uniformTarget || '3x10');
    while (_detailDraft.uniformRests.length < blocks.length) _detailDraft.uniformRests.push('');
    _detailDraft.uniformRests = _detailDraft.uniformRests.slice(0, blocks.length);

    wrap.innerHTML = blocks.map((blk, i) => `
        <div class="ex-det-rest-row">
            <span class="ex-det-rest-tag">${escapeHtml(blk.replace(/x/gi, '×'))}</span>
            <input type="text" class="input-field mono" data-det-uniform-rest="${i}" value="${escapeHtml(_detailDraft.uniformRests[i] || '')}" placeholder="es. 2' oppure 90s">
            <input type="text" class="input-field ex-det-note-input" maxlength="${BLOCK_NOTE_MAX}" data-det-uniform-note="${i}" value="${escapeHtml(_detailDraft.uniformNotes[i] || '')}" placeholder="nota per questa riga (opzionale)">
        </div>
    `).join('');
}

function renderWeek0Box() {
    if (!_detailDraft) return;
    const w0Box = document.getElementById('ex-det-w0-box');
    const w0TargetInp = document.getElementById('ex-det-w0-target');
    const w0RestsEl = document.getElementById('ex-det-w0-rests');
    if (!w0Box) return;

    w0Box.classList.toggle('hidden', !_detailDraft.hasWeek0);
    if (!_detailDraft.hasWeek0) return;

    if (w0TargetInp && w0TargetInp.value !== _detailDraft.week0.target) {
        w0TargetInp.value = _detailDraft.week0.target;
    }
    if (w0RestsEl) {
        const blocks = parseTargetBlocks(_detailDraft.week0.target || '3x10');
        while (_detailDraft.week0.rests.length < blocks.length) _detailDraft.week0.rests.push('');
        _detailDraft.week0.rests = _detailDraft.week0.rests.slice(0, blocks.length);
        w0RestsEl.innerHTML = buildBlockRestChipsHtml(blocks, _detailDraft.week0.rests, 'data-det-w0-rest', null);
        document.getElementById('ex-det-w0-notes').innerHTML =
            buildBlockNoteInputsHtml(blocks, _detailDraft.week0.notes, 'data-det-w0-note', null);
    }
}

function renderWeeklyTableFull() {
    if (!_detailDraft) return;
    const listEl = document.getElementById('ex-det-weeks-list');
    if (!listEl) return;

    const totalWeeks = adminState.editor.total_weeks;
    listEl.innerHTML = _detailDraft.weeks.slice(0, totalWeeks).map((wk, wIdx) => {
        const wNum = wIdx + 1;
        const blocks = parseTargetBlocks(wk.target || '3x10');
        while (wk.rests.length < blocks.length) wk.rests.push('');
        wk.rests = wk.rests.slice(0, blocks.length);
        const isFocus = wNum === _detailDraft.focusWeek;
        const isLast = wNum === totalWeeks;

        return `
            <div class="ex-pt-week-row ${isFocus ? 'is-focus' : ''}" data-wk-row="${wIdx}">
                <span class="ex-pt-wk-tag">S${wNum}</span>
                <input type="text" class="input-field mono" data-det-wk-target="${wIdx}" value="${escapeHtml(wk.target)}" placeholder="es. 3x10">
                <div class="ex-pt-rests-inline" data-det-wk-rests="${wIdx}" data-blocks-sig="${escapeHtml(blocks.join('|'))}">
                    ${buildBlockRestChipsHtml(blocks, wk.rests, 'data-det-wk-rest', wIdx)}
                </div>
                ${isLast
                    ? '<span></span>'
                    : `<button type="button" class="btn btn-ghost btn-sm ex-pt-prop-btn" data-det-propagate="${wIdx}" title="Copia S${wNum} su S${wNum + 1}–S${totalWeeks}">↓</button>`}
                <div class="ex-pt-notes-stack" data-det-wk-notes="${wIdx}">
                    ${buildBlockNoteInputsHtml(blocks, wk.notes, 'data-det-wk-note', wIdx)}
                </div>
            </div>
        `;
    }).join('');
}

function setDetailModalMode(nextMode) {
    if (!_detailDraft) return;
    const mode = nextMode === 'weekly' ? 'weekly' : 'uniform';

    if (mode === 'weekly' && _detailDraft.mode === 'uniform') {
        const t = _detailDraft.uniformTarget.trim() || '3x10';
        const r = [..._detailDraft.uniformRests];
        const n = [..._detailDraft.uniformNotes];
        for (let i = 0; i < _detailDraft.weeks.length; i++) {
            _detailDraft.weeks[i] = { target: t, rests: [...r], notes: [...n] };
        }
        renderWeeklyTableFull();
    } else if (mode === 'uniform' && _detailDraft.mode === 'weekly') {
        const src = _detailDraft.weeks[_detailDraft.focusWeek - 1] || _detailDraft.weeks[0];
        if (src) {
            _detailDraft.uniformTarget = src.target;
            _detailDraft.uniformRests = [...src.rests];
            _detailDraft.uniformNotes = [...src.notes];
            const inp = document.getElementById('ex-det-uniform-target');
            if (inp) inp.value = src.target;
            renderUniformRests();
        }
    }

    _detailDraft.mode = mode;
    document.querySelectorAll('[data-ex-det-mode]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.exDetMode === mode);
    });
    document.getElementById('ex-det-pane-uniform')?.classList.toggle('hidden', mode !== 'uniform');
    document.getElementById('ex-det-pane-weekly')?.classList.toggle('hidden', mode !== 'weekly');
}

function openExerciseDetailModal(exIdx) {
    const ed = adminState.editor;
    const day = ed.days[ed.activeDayIdx];
    const ex = day?.exercises?.[exIdx];
    if (!ex) return;

    const totalWeeks = ed.total_weeks;
    const focusWeek = Math.max(1, Math.min(totalWeeks, ed.previewWeek || 1));

    const weeks = Array.from({ length: totalWeeks }, (_, i) => {
        const t = getExerciseTargetForWeek(ex, i + 1);
        const r = [...getExerciseRestsForWeek(ex, i + 1)];
        const bLen = parseTargetBlocks(t).length;
        while (r.length < bLen) r.push('');
        return { target: t, rests: r.slice(0, bLen), notes: [...getBlockNotesForWeek(ex, i + 1)] };
    });
    const notesSig = (list) => (list.some(Boolean) ? JSON.stringify(list) : '');

    const variesAcrossWeeks = weeks.some((wk, idx) =>
        idx > 0 && (wk.target !== weeks[0].target
            || JSON.stringify(wk.rests) !== JSON.stringify(weeks[0].rests)
            || notesSig(wk.notes) !== notesSig(weeks[0].notes))
    );

    const startMode = variesAcrossWeeks ? 'weekly' : 'uniform';
    const focusObj = weeks[focusWeek - 1] || weeks[0];

    _detailDraft = {
        exIdx,
        focusWeek,
        mode: startMode,
        uniformTarget: focusObj.target,
        uniformRests: [...focusObj.rests],
        uniformNotes: [...focusObj.notes],
        hasWeek0: !!ex.week0Target,
        week0: {
            target: ex.week0Target || weeks[0].target,
            rests: [...getExerciseRestsForWeek(ex, 0)],
            notes: [...getBlockNotesForWeek(ex, 0)],
        },
        weeks,
    };

    document.getElementById('ex-det-name').value = ex.name || '';
    document.getElementById('ex-det-note').value = ex.coachNote || '';
    document.getElementById('ex-det-tab-weekly').textContent = `Progressione S1–S${totalWeeks}`;
    document.getElementById('ex-det-uniform-target').value = _detailDraft.uniformTarget;
    document.getElementById('ex-det-w0-toggle').checked = _detailDraft.hasWeek0;

    renderUniformRests();
    renderWeeklyTableFull();
    renderWeek0Box();

    document.querySelectorAll('[data-ex-det-mode]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.exDetMode === startMode);
    });
    document.getElementById('ex-det-pane-uniform')?.classList.toggle('hidden', startMode !== 'uniform');
    document.getElementById('ex-det-pane-weekly')?.classList.toggle('hidden', startMode !== 'weekly');

    openModal('exercise-detail-modal');
}

function saveExerciseDetailModal() {
    if (!_detailDraft) return;
    const ed = adminState.editor;
    const day = ed.days[ed.activeDayIdx];
    const ex = day?.exercises?.[_detailDraft.exIdx];
    if (!ex) return;

    const totalWeeks = ed.total_weeks;
    const name = document.getElementById('ex-det-name').value.trim();
    const note = document.getElementById('ex-det-note').value.trim().slice(0, 320);

    if (!name) {
        showToast('Inserisci il nome dell\'esercizio.', 'err');
        return;
    }

    let finalWeeks;
    if (_detailDraft.mode === 'uniform') {
        const cleanT = (_detailDraft.uniformTarget || '3x10').trim().replace(/×/g, 'x');
        const cleanR = _detailDraft.uniformRests.map(normalizeRestLabel);
        finalWeeks = Array.from({ length: totalWeeks }, () => ({
            target: cleanT,
            rests: [...cleanR],
            notes: _detailDraft.uniformNotes,
        }));
    } else {
        finalWeeks = _detailDraft.weeks.slice(0, totalWeeks).map(w => ({
            target: (w.target || '3x10').trim().replace(/×/g, 'x'),
            rests: w.rests.map(normalizeRestLabel),
            notes: w.notes,
        }));
    }

    const progression = finalWeeks.map(w => w.target);
    const restsPerWeek = finalWeeks.map((w, i) => {
        const bCount = parseTargetBlocks(progression[i]).length;
        const arr = Array.from({ length: bCount }, (_, bi) => normalizeRestLabel(w.rests[bi] || ''));
        return arr.some(Boolean) ? arr : [];
    });

    const w0Target = _detailDraft.hasWeek0
        ? (_detailDraft.week0.target || progression[0]).trim().replace(/×/g, 'x')
        : null;
    const w0Rests = _detailDraft.hasWeek0
        ? Array.from({ length: parseTargetBlocks(w0Target).length }, (_, bi) => normalizeRestLabel(_detailDraft.week0.rests[bi] || ''))
        : [];
    const hasW0Rests = _detailDraft.hasWeek0 && w0Rests.some(Boolean);

    const firstSig = JSON.stringify(restsPerWeek[0]);
    const uniformRests = restsPerWeek.every(r => JSON.stringify(r) === firstSig) && !hasW0Rests;

    // Si tengono solo le note dei blocchi che esistono davvero nel target finale
    const notesFor = (target, notes) => parseTargetBlocks(target).map((_, bi) => notes[bi] || '');
    Object.assign(ex, buildBlockNotes(
        finalWeeks.map((w, i) => notesFor(progression[i], w.notes)),
        w0Target ? notesFor(w0Target, _detailDraft.week0.notes) : null,
    ));
    if (!ex.blockNotes) delete ex.blockNotes;
    if (!ex.blockNotesByWeek) delete ex.blockNotesByWeek;

    ex.name = name;
    if (note) ex.coachNote = note;
    else delete ex.coachNote;

    ex.target = progression[0];
    ex.progression = progression;
    ex.week0Target = w0Target;

    if (uniformRests) {
        ex.rests = restsPerWeek[0];
        ex.restsByWeek = null;
    } else {
        const map = {};
        if (hasW0Rests) map['0'] = w0Rests;
        for (let i = 0; i < totalWeeks; i++) {
            if (restsPerWeek[i].length > 0) map[String(i + 1)] = restsPerWeek[i];
        }
        ex.restsByWeek = Object.keys(map).length > 0 ? map : null;
        ex.rests = restsPerWeek[0];
    }

    ex.hasWeeklyProg = computeHasWeeklyProg(ex, totalWeeks);
    ed.isDirty = true;

    schedulePlanDraftSave();

    _detailDraft = null;
    closeModal('exercise-detail-modal');
    renderPlanEditorBody();
    renderPlanLivePreview();
    showToast('Esercizio aggiornato.');
}

/* ---------- INSERIMENTO DA LIBRERIA ---------- */
export function insertExerciseIntoEditor(exerciseObj) {
    const ed = adminState.editor;
    if (ed.days.length === 0) ed.days.push(makeDefaultDay(0));
    ed.activeEditorTab = 'day';
    const day = ed.days[ed.activeDayIdx] || ed.days[0];
    day.exercises.push(makeExercisePayload(
        exerciseObj.name,
        '3x10',
        "2'",
        exerciseObj.cues || '',
        ed.total_weeks
    ));
    ed.isDirty = true;
    schedulePlanDraftSave();
    renderPlanEditorBody();
    renderPlanLivePreview();
}

function renderLibraryPickerList() {
    const muscleSel = document.getElementById('picker-muscle-select');
    const searchInp = document.getElementById('picker-search-input');
    const listEl = document.getElementById('picker-exercises-list');
    if (!muscleSel || !listEl) return;

    const muscle = muscleSel.value || 'all';
    const q = (searchInp?.value || '').trim().toLowerCase();

    const filtered = getAllExercises().filter((ex) => {
        if (muscle !== 'all' && ex.muscle_group !== muscle) return false;
        if (q) {
            const hay = `${ex.name} ${ex.equipment || ''} ${ex.created_by_name || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        listEl.innerHTML = '<div class="empty-state-box">Nessun esercizio trovato.</div>';
        return;
    }

    listEl.innerHTML = filtered.slice(0, 80).map((ex) => `
        <div class="picker-ex-row">
            <div style="min-width:0;">
                <div style="font-size:13px;font-weight:700;">${escapeHtml(ex.name)}</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:3px;">
                    <span class="badge badge-studio">${escapeHtml(MUSCLE_LABEL_MAP[ex.muscle_group] || ex.muscle_group)}</span>
                    ${ex.equipment ? `<span class="badge badge-online">${escapeHtml(ex.equipment)}</span>` : ''}
                    ${ex.source === 'custom' ? `<span class="ex-author-badge">★ ${escapeHtml(ex.added_by_label || `Aggiunto da ${ex.created_by_name}`)}</span>` : ''}
                </div>
            </div>
            <button type="button" class="btn btn-amber btn-sm" data-picker-add="${escapeHtml(ex.id)}">+ Inserisci</button>
        </div>
    `).join('');
}

function openLibraryPickerModal() {
    const muscleSel = document.getElementById('picker-muscle-select');
    if (muscleSel && muscleSel.options.length === 0) {
        muscleSel.innerHTML = [
            '<option value="all">Tutti i muscoli</option>',
            ...MUSCLE_META.map(m => `<option value="${escapeHtml(m.slug)}">${escapeHtml(m.label)}</option>`),
        ].join('');
    }
    const searchInp = document.getElementById('picker-search-input');
    if (searchInp) searchInp.value = '';
    renderLibraryPickerList();
    openModal('library-picker-modal');
}

/* ---------- COMPRESSIONE IMMAGINI PER GEMINI PDF/FOTO ---------- */
function prepareFileForAi(file) {
    if (!file.type.startsWith('image/')) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const s = String(reader.result || '');
                const idx = s.indexOf(',');
                resolve({ base64: idx >= 0 ? s.slice(idx + 1) : s, fileName: file.name });
            };
            reader.onerror = () => reject(new Error('Impossibile leggere il file.'));
            reader.readAsDataURL(file);
        });
    }

    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(url);
            const maxDim = 1600;
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
                const ratio = Math.min(maxDim / width, maxDim / height);
                width = Math.round(width * ratio);
                height = Math.round(height * ratio);
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            canvas.getContext('2d').drawImage(img, 0, 0, width, height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            const idx = dataUrl.indexOf(',');
            const safeName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
            resolve({ base64: idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl, fileName: safeName });
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Impossibile elaborare l\'immagine.'));
        };
        img.src = url;
    });
}

/* ---------- DETTATURA VOCALE PER MODALITÀ TESTO ---------- */
function toggleVoiceDictation() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const micBtn = document.getElementById('plan-voice-btn');
    const ta = document.getElementById('plan-text-editor');

    if (!SpeechRecognition) {
        showToast('Dettatura vocale non supportata su questo browser.', 'err');
        return;
    }

    if (_isListening && _speechRec) {
        _speechRec.stop();
        return;
    }

    _speechRec = new SpeechRecognition();
    _speechRec.lang = 'it-IT';
    _speechRec.continuous = true;
    _speechRec.interimResults = false;

    _speechRec.onstart = () => {
        _isListening = true;
        micBtn?.classList.add('is-listening');
        setTextAiStatus('🎙 Ascolto attivo... detta i giorni e gli esercizi, poi clicca ✦ Trasforma.');
    };

    _speechRec.onresult = (event) => {
        if (!ta) return;
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
            if (event.results[i].isFinal) {
                transcript += event.results[i][0].transcript.trim() + '\n';
            }
        }
        if (transcript) {
            const sep = ta.value && !ta.value.endsWith('\n') ? '\n' : '';
            ta.value += sep + transcript;
            adminState.editor.isDirty = true;
            schedulePlanDraftSave();
        }
    };

    _speechRec.onerror = () => {
        _isListening = false;
        micBtn?.classList.remove('is-listening');
        setTextAiStatus('Microfono non disponibile o permesso negato.', true);
    };

    _speechRec.onend = () => {
        _isListening = false;
        micBtn?.classList.remove('is-listening');
    };

    _speechRec.start();
}

/* ---------- EVENTI GLOBALI PLAN EDITOR ---------- */
export function initPlanEditorEvents() {

    const editorPane = document.getElementById('editor-pane-editor');
    ['input', 'change', 'click'].forEach((evName) => {
        editorPane?.addEventListener(evName, () => {
            if (adminState.editor.isDirty) schedulePlanDraftSave();
        });
    });

    document.getElementById('plan-text-editor')?.addEventListener('input', () => {
        adminState.editor.isDirty = true;
        schedulePlanDraftSave();
    });

    document.addEventListener('visibilitychange', () => {
        if (document.hidden && adminState.activeView === 'plan-editor' && adminState.editor.isDirty) {
            flushPlanDraftNow();
        }
    });

    window.addEventListener('pagehide', () => {
        if (adminState.activeView === 'plan-editor' && adminState.editor.isDirty) {
            flushPlanDraftNow();
        }
    });

    window.addEventListener('beforeunload', (e) => {
        if (adminState.activeView === 'plan-editor' && adminState.editor.isDirty) {
            flushPlanDraftNow();
            e.preventDefault();
            e.returnValue = '';
        }
    });

    window.addEventListener('online', () => {
        if (adminState.activeView === 'plan-editor' && adminState.editor.isDirty) {
            showToast('Connessione ripristinata! Premi "Salva scheda" per salvare sul cloud.');
        }
    });

    document.getElementById('plan-editor-back-btn')?.addEventListener('click', () => {
        adminHooks.navigateTo('archive');
    });

    document.getElementById('plan-notes-input')?.addEventListener('input', (e) => {
        adminState.editor.notes = e.target.value;
        adminState.editor.isDirty = true;
    });

    // Switch Editor (65/35) / Anteprima a tutto schermo (Desktop + Mobile)
    document.querySelectorAll('[data-editor-pane]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const isFullPreview = btn.dataset.editorPane === 'preview';
            document.querySelectorAll('[data-editor-pane]').forEach(b => b.classList.toggle('active', b === btn));
            document.querySelector('.plan-editor-grid-65')?.classList.toggle('is-preview-full', isFullPreview);
            if (isFullPreview) renderPlanLivePreview();
        });
    });

    // Switch Visuale / Testo
    document.querySelectorAll('[data-editor-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            setEditorMode(btn.dataset.editorMode, { syncTextFromVisual: true });
        });
    });

    document.querySelectorAll('[data-preview-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const m = btn.dataset.previewMode;
            adminState.editor.previewMode = ['app', 'pdf', 'muscles', 'previous', 'feedback'].includes(m) ? m : 'app';
            document.querySelectorAll('[data-preview-mode]').forEach(b => b.classList.toggle('active', b === btn));
            renderPlanLivePreview();
            if (adminState.editor.previewMode === 'feedback') loadPlanFeedbacks();
        });
    });

    // Interazioni dentro l'Anteprima Live (Note, settimane, giorni, click esercizio -> modale, scheda precedente)
    document.getElementById('plan-live-preview')?.addEventListener('click', (e) => {
        const hmEl = e.target.closest('[data-hm-muscle], [data-hm-pick]');
        if (hmEl) {
            const slug = hmEl.dataset.hmMuscle || hmEl.dataset.hmPick;
            if (slug) {
                adminState.editor.heatmapMuscle = slug;
                renderPlanLivePreview();
            }
            return;
        }
        if (e.target.closest('[data-preview-notes]')) {
            adminState.editor.activeEditorTab = 'notes';
            renderPlanEditorBody();
            renderPlanLivePreview();
            return;
        }

        const wkBtn = e.target.closest('[data-preview-week]');
        if (wkBtn) {
            adminState.editor.previewWeek = Number(wkBtn.dataset.previewWeek);
            renderPlanEditorBody();
            renderPlanLivePreview();
            return;
        }

        const dayBtn = e.target.closest('[data-preview-day]');
        if (dayBtn) {
            adminState.editor.activeEditorTab = 'day';
            adminState.editor.activeDayIdx = Number(dayBtn.dataset.previewDay) || 0;
            renderPlanEditorBody();
            renderPlanLivePreview();
            return;
        }

        const exCard = e.target.closest('[data-preview-open-detail]');
        if (exCard) {
            openExerciseDetailModal(Number(exCard.dataset.previewOpenDetail));
            return;
        }

        // --- DA INCOLLARE QUI ---
        const prevWkBtn = e.target.closest('[data-prev-week]');
        if (prevWkBtn) {
            adminState.editor.prevPlanWeek = Number(prevWkBtn.dataset.prevWeek);
            renderPlanLivePreview();
            return;
        }
        if (e.target.closest('[data-prev-notes]')) {
            adminState.editor.prevPlanTab = 'notes';
            renderPlanLivePreview();
            return;
        }
        const prevDayBtn = e.target.closest('[data-prev-day]');
        if (prevDayBtn) {
            adminState.editor.prevPlanTab = 'day';
            adminState.editor.prevPlanDayIdx = Number(prevDayBtn.dataset.prevDay) || 0;
            renderPlanLivePreview();
            return;
        }
        const copyExBtn = e.target.closest('[data-prev-copy-ex]');
        if (copyExBtn) {
            const prevPlans = getPreviousPlansForEditorClient();
            const srcPlan = prevPlans.find(p => p.id === adminState.editor.prevPlanId) || prevPlans[0];
            const srcDay = srcPlan?.days_json?.[adminState.editor.prevPlanDayIdx];
            const srcEx = srcDay?.exercises?.[Number(copyExBtn.dataset.prevCopyEx)];
            if (srcEx) {
                const ed = adminState.editor;
                if (ed.days.length === 0) ed.days.push(makeDefaultDay(0));
                ed.activeEditorTab = 'day';
                const targetDay = ed.days[ed.activeDayIdx] || ed.days[0];
                const clone = JSON.parse(JSON.stringify(srcEx));
                clone.id = `e_cp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
                targetDay.exercises.push(clone);
                syncPlanDuration(ed.days, ed.total_weeks);
                ed.isDirty = true;
                schedulePlanDraftSave();
                renderPlanEditorBody();
                showToast(`"${clone.name}" copiato in ${targetDay.name}.`);
            }
            return;
        }
        const copyNoteBtn = e.target.closest('[data-prev-copy-note]');
        if (copyNoteBtn) {
            const prevPlans = getPreviousPlansForEditorClient();
            const srcPlan = prevPlans.find(p => p.id === adminState.editor.prevPlanId) || prevPlans[0];
            const srcNotes = getNonEmptyClientNotes(srcPlan?.client_notes ?? srcPlan?.clientNotes);
            const srcNote = srcNotes[Number(copyNoteBtn.dataset.prevCopyNote)];
            if (srcNote) {
                const ed = adminState.editor;
                if (!Array.isArray(ed.clientNotes)) ed.clientNotes = [];
                ed.clientNotes.push({
                    id: `cn_cp_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                    title: srcNote.title || '',
                    category: srcNote.category || 'info',
                    content: srcNote.content || '',
                });
                ed.isDirty = true;
                schedulePlanDraftSave();
                renderPlanEditorBody();
                showToast(`Nota "${srcNote.title || 'sezione'}" copiata.`);
            }
            return;
        }
    });

    document.getElementById('plan-live-preview')?.addEventListener('change', (e) => {
        if (e.target.dataset?.prevPlanSelect) {
            adminState.editor.prevPlanId = e.target.value;
            adminState.editor.prevPlanWeek = 1;
            adminState.editor.prevPlanDayIdx = 0;
            adminState.editor.prevPlanTab = 'day';
            renderPlanLivePreview();
        }
    });

    // Campi meta PT
    document.getElementById('plan-title-input')?.addEventListener('input', (e) => {
        adminState.editor.title = e.target.value;
        adminState.editor.isDirty = true;
        renderPlanLivePreview();
    });

    document.getElementById('plan-weeks-select')?.addEventListener('change', (e) => {
        const w = Math.max(1, Math.min(12, Number(e.target.value) || 6));
        adminState.editor.total_weeks = w;
        syncPlanDuration(adminState.editor.days, w);
        if ((adminState.editor.previewWeek || 1) > w) adminState.editor.previewWeek = w;
        adminState.editor.recontact_date = computeDefaultRecontact(adminState.editor.start_date, w);
        document.getElementById('plan-recontact-date').value = adminState.editor.recontact_date;
        adminState.editor.isDirty = true;
        renderPlanEditorBody();
        renderPlanLivePreview();
    });

    document.getElementById('plan-channel-control')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-plan-channel]');
        if (!btn) return;
        adminState.editor.channel = btn.dataset.planChannel;
        if (adminState.editor.channel === 'studio') {
            adminState.editor.price = '';
            adminState.editor.is_paid = false;
        }
        adminState.editor.isDirty = true;
        syncMetaInputsFromState();
    });

    document.getElementById('plan-price-input')?.addEventListener('input', (e) => {
        adminState.editor.price = e.target.value;
        adminState.editor.isDirty = true;
    });

    document.getElementById('plan-paid-checkbox')?.addEventListener('change', (e) => {
        adminState.editor.is_paid = e.target.checked;
        adminState.editor.isDirty = true;
    });

    document.getElementById('plan-start-date')?.addEventListener('change', (e) => {
        adminState.editor.start_date = e.target.value;
        adminState.editor.recontact_date = computeDefaultRecontact(e.target.value, adminState.editor.total_weeks);
        document.getElementById('plan-recontact-date').value = adminState.editor.recontact_date;
        adminState.editor.isDirty = true;
    });

    document.getElementById('plan-recontact-date')?.addEventListener('change', (e) => {
        adminState.editor.recontact_date = e.target.value;
        adminState.editor.isDirty = true;
    });

    // Tab Note / Tab giorni, Aggiungi giorno, Duplica giorno
    document.getElementById('plan-editor-days-tabs')?.addEventListener('click', (e) => {
        if (e.target.closest('[data-ed-notes-tab]')) {
            adminState.editor.activeEditorTab = 'notes';
            renderPlanEditorBody();
            renderPlanLivePreview();
            return;
        }
        const btn = e.target.closest('[data-ed-day-tab]');
        if (!btn) return;
        adminState.editor.activeEditorTab = 'day';
        adminState.editor.activeDayIdx = Number(btn.dataset.edDayTab) || 0;
        renderPlanEditorBody();
        renderPlanLivePreview();
    });

    document.getElementById('plan-add-day-btn')?.addEventListener('click', () => {
        adminState.editor.activeEditorTab = 'day';
        adminState.editor.days.push(makeDefaultDay(adminState.editor.days.length));
        adminState.editor.activeDayIdx = adminState.editor.days.length - 1;
        adminState.editor.isDirty = true;
        renderPlanEditorBody();
        renderPlanLivePreview();
    });

    document.getElementById('plan-dup-day-btn')?.addEventListener('click', () => {
        const ed = adminState.editor;
        if (ed.activeEditorTab === 'notes') return;
        const src = ed.days[ed.activeDayIdx];
        if (!src) return;
        const clone = JSON.parse(JSON.stringify(src));
        clone.id = `d_${Date.now()}_copy`;
        clone.name = `${src.name} (Copia)`;
        clone.exercises = (clone.exercises || []).map((ex, i) => ({
            ...ex,
            id: `e_${Date.now()}_c_${i}`,
        }));
        ed.days.splice(ed.activeDayIdx + 1, 0, clone);
        ed.activeDayIdx += 1;
        ed.isDirty = true;
        renderPlanEditorBody();
        renderPlanLivePreview();
        showToast('Giorno duplicato.');
    });

    // Azioni modalità TESTO (Snippet, Mic, Applica locale, Gemini AI)
    document.querySelectorAll('[data-text-snippet]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const ta = document.getElementById('plan-text-editor');
            if (!ta) return;
            const kind = btn.dataset.textSnippet;
            const map = {
                day: '\n\nGiorno ' + (adminState.editor.days.length + 1) + ' - ',
                multiblock: '2x8 + 2x10 (2\')',
                prog: "S1-2: 4x6 (2'30\") | S3-4: 2x4 (3') + 2x6 (2') | S5-6: 3x3 (3')",
            };
            const ins = map[kind] || '';
            const start = ta.selectionStart ?? ta.value.length;
            const end = ta.selectionEnd ?? ta.value.length;
            ta.value = ta.value.slice(0, start) + ins + ta.value.slice(end);
            adminState.editor.isDirty = true;
            ta.focus();
            ta.selectionStart = ta.selectionEnd = start + ins.length;
        });
    });

    document.getElementById('plan-voice-btn')?.addEventListener('click', toggleVoiceDictation);

    document.getElementById('plan-text-local-btn')?.addEventListener('click', () => {
        const ta = document.getElementById('plan-text-editor');
        const raw = ta?.value.trim() || '';
        if (!raw) {
            showToast('Scrivi o incolla prima la scheda nel box di testo.', 'err');
            return;
        }
        const parsedDays = parseStructuredTextLocal(raw, adminState.editor.total_weeks);
        if (parsedDays.length === 0) {
            setTextAiStatus('Formato non riconosciuto dal parser veloce. Clicca ✦ Trasforma per farlo interpretare da Gemini AI!', true);
            return;
        }
        carryOverBlockNotes(adminState.editor.days, parsedDays);
        carryOverIds(adminState.editor.days, parsedDays, { renames: true });
        adminState.editor.days = parsedDays;
        adminState.editor.activeEditorTab = 'day';
        adminState.editor.activeDayIdx = 0;
        adminState.editor.isDirty = true;
        setTextAiStatus(`Applicati ${parsedDays.length} giorni all'anteprima!`);
        renderPlanEditorBody();
        renderPlanLivePreview();
        showToast(`Scheda aggiornata (${parsedDays.length} giorni).`);
    });

    document.getElementById('plan-text-ai-btn')?.addEventListener('click', async () => {
        const ta = document.getElementById('plan-text-editor');
        const btn = document.getElementById('plan-text-ai-btn');
        const raw = ta?.value.trim() || '';

        if (raw.length < 4) {
            showToast('Scrivi prima almeno un esercizio nel campo Testo.', 'err');
            return;
        }

        if (_isListening && _speechRec) _speechRec.stop();

        btn.disabled = true;
        btn.classList.add('is-loading');
        setTextAiStatus('✦ Gemini AI sta strutturando giorni, tecniche di intensità, blocchi e note...');

        try {
            const res = await api.parseTextWithAi(raw, adminState.editor.total_weeks);
            if (!Array.isArray(res.days) || res.days.length === 0) {
                throw new Error('Nessun esercizio riconosciuto dal testo.');
            }
            carryOverBlockNotes(adminState.editor.days, res.days);
            carryOverIds(adminState.editor.days, res.days, { renames: true });
            adminState.editor.days = res.days;
            if (Array.isArray(res.clientNotes) && res.clientNotes.length > 0) {
                adminState.editor.clientNotes = sanitizeClientNotesList(res.clientNotes);
            }
            adminState.editor.activeEditorTab = 'day';
            adminState.editor.activeDayIdx = 0;
            adminState.editor.previewWeek = 1;
            if (res.meta?.detectedWeeks) {
                adminState.editor.total_weeks = Math.max(1, Math.min(12, res.meta.detectedWeeks));
            }
            syncPlanDuration(adminState.editor.days, adminState.editor.total_weeks);
            adminState.editor.isDirty = true;
            schedulePlanDraftSave();

            syncMetaInputsFromState();
            renderPlanEditorBody();
            renderPlanLivePreview();

            ta.value = serializeDaysToText(adminState.editor.days, adminState.editor.total_weeks);
            const notesMsg = (res.clientNotes?.length || 0) > 0 ? ` e ${res.clientNotes.length} sezioni Note` : '';
            setTextAiStatus(`✦ Trasformazione completata: ${res.meta?.daysCount || res.days.length} giorni, ${res.meta?.exercisesCount || 0} esercizi${notesMsg} pronti nell'anteprima.`);
            showToast('Scheda trasformata con Gemini AI!');
        } catch (err) {
            setTextAiStatus(err.message || 'Errore trasformazione AI.', true);
            showToast(err.message || 'Errore trasformazione AI.', 'err');
        } finally {
            btn.disabled = false;
            btn.classList.remove('is-loading');
        }
    });

    // Delegation editor attivo (Note Cliente + Griglia Excel-like con Forward-Fill)
    const dayHost = document.getElementById('plan-active-day-editor');
    dayHost?.addEventListener('input', (e) => {
        const ed = adminState.editor;

        // Campi Note visibili al cliente (senza re-render per mantenere il focus)
        const cnField = e.target.dataset?.cnField;
        if (cnField) {
            const idx = Number(e.target.dataset.cnIdx);
            const note = ed.clientNotes?.[idx];
            if (!note) return;
            note[cnField] = e.target.value;
            ed.isDirty = true;
            updateNotesTabCountBadge();
            renderPlanLivePreview();
            return;
        }

        const day = ed.days[ed.activeDayIdx];
        if (!day) return;

        if (e.target.id === 'ed-day-name-input') {
            day.name = e.target.value;
            ed.isDirty = true;
            const tabBtn = document.querySelector(`[data-ed-day-tab="${ed.activeDayIdx}"]`);
            if (tabBtn) tabBtn.textContent = day.name || `Giorno ${ed.activeDayIdx + 1}`;
            renderPlanLivePreview();
            return;
        }

        // Propagazione automatica a cascata (Forward-Fill) sulle celle S1..SN
        if (e.target.dataset?.gridWeek !== undefined) {
            const idx = Number(e.target.dataset.exIdx);
            const wIdx = Number(e.target.dataset.gridWeek);
            const ex = day.exercises[idx];
            if (!ex) return;

            const totalWeeks = ed.total_weeks;
            const val = e.target.value;
            const prog = ensureExerciseProgression(ex, totalWeeks);
            const tr = e.target.closest('tr');

            for (let w = wIdx; w < totalWeeks; w++) {
                prog[w] = val;
                if (w > wIdx && tr) {
                    const nextCell = tr.querySelector(`input[data-grid-week="${w}"]`);
                    if (nextCell && nextCell.value !== val) {
                        nextCell.value = val;
                    }
                }
            }

            ex.progression = prog;
            ex.target = prog[0] || '';
            ex.hasWeeklyProg = computeHasWeeklyProg(ex, totalWeeks);
            ed.isDirty = true;

            syncRowStepHighlights(tr, prog);
            const notesBox = tr?.querySelector('[data-ed-block-notes]');
            if (notesBox) notesBox.innerHTML = gridBlockNotesHtml(ex, idx, totalWeeks);
            renderPlanLivePreview();
            return;
        }

        if (e.target.dataset?.edBlockNote !== undefined) {
            const ex = day.exercises[Number(e.target.dataset.exIdx)];
            if (!ex) return;
            setUniformBlockNote(ex, Number(e.target.dataset.edBlockNote), e.target.value, ed.total_weeks);
            ed.isDirty = true;
            renderPlanLivePreview();
            return;
        }

        const field = e.target.dataset?.edExField;
        if (field) {
            const idx = Number(e.target.dataset.exIdx);
            const ex = day.exercises[idx];
            if (!ex) return;
            ed.isDirty = true;

            if (field === 'name') {
                ex.name = e.target.value;
            } else if (field === 'rest') {
                const parts = e.target.value.split(/[+/]/).map(normalizeRestLabel).filter(Boolean);
                ex.rests = parts;
                if (ex.restsByWeek && typeof ex.restsByWeek === 'object') {
                    if (ex.restsByWeek['0']) {
                        const keepW0 = ex.restsByWeek['0'];
                        ex.restsByWeek = { '0': keepW0 };
                        if (parts.length > 0) {
                            for (let w = 1; w <= ed.total_weeks; w++) {
                                ex.restsByWeek[String(w)] = [...parts];
                            }
                        }
                    } else {
                        ex.restsByWeek = null;
                    }
                }
                ex.hasWeeklyProg = computeHasWeeklyProg(ex, ed.total_weeks);
            } else if (field === 'coachNote') {
                const n = e.target.value.trim().slice(0, 320);
                if (n) ex.coachNote = n;
                else delete ex.coachNote;
            }
            renderPlanLivePreview();
        }
    });

    // Navigazione rapida da tastiera nella griglia Excel (Invio / Frecce su-giù)
    dayHost?.addEventListener('keydown', (e) => {
        const colKey = e.target.dataset?.gridCol;
        if (!colKey) return;

        const ed = adminState.editor;
        const day = ed.days[ed.activeDayIdx];
        if (!day) return;

        const rowIdx = Number(e.target.dataset.exIdx);

        if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) {
                if (rowIdx > 0) focusGridCell(rowIdx - 1, colKey);
                return;
            }
            if (rowIdx + 1 < day.exercises.length) {
                focusGridCell(rowIdx + 1, colKey);
            } else {
                const curEx = day.exercises[rowIdx];
                const hasContent = curEx && (
                    String(curEx.name || '').trim() !== '' ||
                    (Array.isArray(curEx.progression) && curEx.progression.some(v => String(v || '').trim() !== ''))
                );
                if (hasContent) {
                    day.exercises.push(makeExercisePayload('', '', '', '', ed.total_weeks));
                    ed.isDirty = true;
                    schedulePlanDraftSave();
                    renderPlanEditorBody();
                    renderPlanLivePreview();
                    focusGridCell(day.exercises.length - 1, 'name');
                }
            }
            return;
        }

        if (e.key === 'ArrowDown') {
            if (rowIdx + 1 < day.exercises.length) {
                e.preventDefault();
                focusGridCell(rowIdx + 1, colKey);
            }
            return;
        }

        if (e.key === 'ArrowUp') {
            if (rowIdx > 0) {
                e.preventDefault();
                focusGridCell(rowIdx - 1, colKey);
            }
        }
    });

    dayHost?.addEventListener('change', (e) => {
        if (e.target.dataset?.cnField === 'category') {
            const idx = Number(e.target.dataset.cnIdx);
            const note = adminState.editor.clientNotes?.[idx];
            if (note) {
                note.category = e.target.value;
                adminState.editor.isDirty = true;
                renderPlanLivePreview();
            }
            return;
        }

        if (e.target.id === 'ed-day-icon-select') {
            const day = adminState.editor.days[adminState.editor.activeDayIdx];
            if (day) {
                day.icon = e.target.value;
                adminState.editor.isDirty = true;
            }
        }
    });

    dayHost?.addEventListener('click', (e) => {
        const ed = adminState.editor;

        // Azioni blocchi Note Cliente
        const presetBtn = e.target.closest('[data-cn-add-preset]');
        if (presetBtn) {
            const preset = CLIENT_NOTE_PRESETS[presetBtn.dataset.cnAddPreset] || CLIENT_NOTE_PRESETS.custom;
            if (!Array.isArray(ed.clientNotes)) ed.clientNotes = [];
            ed.clientNotes.push({
                id: `cn_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                title: preset.title,
                category: preset.category,
                content: '',
            });
            ed.isDirty = true;
            renderPlanEditorBody();
            renderPlanLivePreview();
            const lastIdx = ed.clientNotes.length - 1;
            const focusTarget = preset.title
                ? dayHost.querySelector(`textarea[data-cn-idx="${lastIdx}"]`)
                : dayHost.querySelector(`input[data-cn-idx="${lastIdx}"]`);
            focusTarget?.focus();
            return;
        }

        const cnMoveBtn = e.target.closest('[data-cn-move]');
        if (cnMoveBtn) {
            const idx = Number(cnMoveBtn.dataset.cnMove);
            const dir = Number(cnMoveBtn.dataset.dir);
            const nextIdx = idx + dir;
            if (Array.isArray(ed.clientNotes) && nextIdx >= 0 && nextIdx < ed.clientNotes.length) {
                [ed.clientNotes[idx], ed.clientNotes[nextIdx]] = [ed.clientNotes[nextIdx], ed.clientNotes[idx]];
                ed.isDirty = true;
                renderPlanEditorBody();
                renderPlanLivePreview();
            }
            return;
        }

        const cnDelBtn = e.target.closest('[data-cn-del]');
        if (cnDelBtn) {
            const idx = Number(cnDelBtn.dataset.cnDel);
            if (Array.isArray(ed.clientNotes)) {
                ed.clientNotes.splice(idx, 1);
                ed.isDirty = true;
                renderPlanEditorBody();
                renderPlanLivePreview();
            }
            return;
        }

        const day = ed.days[ed.activeDayIdx];
        if (!day) return;

        const weekThBtn = e.target.closest('[data-grid-focus-week]');
        if (weekThBtn) {
            ed.previewWeek = Number(weekThBtn.dataset.gridFocusWeek) || 1;
            renderPlanEditorBody();
            renderPlanLivePreview();
            return;
        }

        if (e.target.id === 'ed-add-ex-btn') {
            day.exercises.push(makeExercisePayload('', '', '', '', ed.total_weeks));
            ed.isDirty = true;
            renderPlanEditorBody();
            renderPlanLivePreview();
            focusGridCell(day.exercises.length - 1, 'name');
            return;
        }

        if (e.target.id === 'ed-pick-library-btn') {
            openLibraryPickerModal();
            return;
        }

        if (e.target.id === 'ed-delete-day-btn') {
            if (ed.days.length <= 1) return;
            ed.days.splice(ed.activeDayIdx, 1);
            ed.activeDayIdx = Math.max(0, ed.activeDayIdx - 1);
            ed.isDirty = true;
            renderPlanEditorBody();
            renderPlanLivePreview();
            return;
        }

        const addNoteBtn = e.target.closest('[data-ed-add-block-note]');
        if (addNoteBtn) {
            const box = addNoteBtn.parentElement;
            const blockIdx = addNoteBtn.dataset.edAddBlockNote;
            addNoteBtn.outerHTML = gridBlockNoteFieldHtml(addNoteBtn.dataset.exIdx, blockIdx, addNoteBtn.dataset.label, '');
            box.querySelector(`[data-ed-block-note="${blockIdx}"]`).focus();
            return;
        }

        const detailBtn = e.target.closest('[data-ed-detail-ex]');
        if (detailBtn) {
            openExerciseDetailModal(Number(detailBtn.dataset.edDetailEx));
            return;
        }

        const moveBtn = e.target.closest('[data-ed-move-ex]');
        if (moveBtn) {
            const idx = Number(moveBtn.dataset.edMoveEx);
            const dir = Number(moveBtn.dataset.dir);
            const nextIdx = idx + dir;
            if (nextIdx >= 0 && nextIdx < day.exercises.length) {
                [day.exercises[idx], day.exercises[nextIdx]] = [day.exercises[nextIdx], day.exercises[idx]];
                ed.isDirty = true;
                renderPlanEditorBody();
                renderPlanLivePreview();
            }
            return;
        }

        const delExBtn = e.target.closest('[data-ed-del-ex]');
        if (delExBtn) {
            const idx = Number(delExBtn.dataset.edDelEx);
            day.exercises.splice(idx, 1);
            ed.isDirty = true;
            renderPlanEditorBody();
            renderPlanLivePreview();
        }
    });

    // Eventi Modale Modifica Esercizio (Nativo PT — zero perdita di focus)
    document.querySelectorAll('[data-ex-det-mode]').forEach((btn) => {
        btn.addEventListener('click', () => setDetailModalMode(btn.dataset.exDetMode));
    });

    document.getElementById('ex-det-uniform-target')?.addEventListener('input', (e) => {
        if (!_detailDraft) return;
        _detailDraft.uniformTarget = e.target.value;
        renderUniformRests();
    });

    document.getElementById('ex-det-uniform-rests')?.addEventListener('input', (e) => {
        if (!_detailDraft) return;
        const idx = e.target.dataset?.detUniformRest;
        if (idx !== undefined) _detailDraft.uniformRests[Number(idx)] = e.target.value;
        const noteIdx = e.target.dataset?.detUniformNote;
        if (noteIdx !== undefined) _detailDraft.uniformNotes[Number(noteIdx)] = e.target.value;
    });

    document.getElementById('ex-det-w0-toggle')?.addEventListener('change', (e) => {
        if (!_detailDraft) return;
        _detailDraft.hasWeek0 = e.target.checked;
        renderWeek0Box();
    });

    document.getElementById('ex-det-w0-target')?.addEventListener('input', (e) => {
        if (!_detailDraft) return;
        _detailDraft.week0.target = e.target.value;
        const w0RestsEl = document.getElementById('ex-det-w0-rests');
        if (w0RestsEl) {
            const blocks = parseTargetBlocks(e.target.value || '3x10');
            while (_detailDraft.week0.rests.length < blocks.length) _detailDraft.week0.rests.push('');
            _detailDraft.week0.rests = _detailDraft.week0.rests.slice(0, blocks.length);
            w0RestsEl.innerHTML = buildBlockRestChipsHtml(blocks, _detailDraft.week0.rests, 'data-det-w0-rest', null);
            document.getElementById('ex-det-w0-notes').innerHTML =
                buildBlockNoteInputsHtml(blocks, _detailDraft.week0.notes, 'data-det-w0-note', null);
        }
    });

    document.getElementById('ex-det-w0-notes')?.addEventListener('input', (e) => {
        if (!_detailDraft) return;
        const idx = e.target.dataset?.detW0Note;
        if (idx !== undefined) _detailDraft.week0.notes[Number(idx)] = e.target.value;
    });

    document.getElementById('ex-det-w0-rests')?.addEventListener('input', (e) => {
        if (!_detailDraft) return;
        const idx = e.target.dataset?.detW0Rest;
        if (idx !== undefined) _detailDraft.week0.rests[Number(idx)] = e.target.value;
    });

    const weeksListEl = document.getElementById('ex-det-weeks-list');
    weeksListEl?.addEventListener('input', (e) => {
        if (!_detailDraft) return;
        if (e.target.dataset?.detWkTarget !== undefined) {
            const wIdx = Number(e.target.dataset.detWkTarget);
            _detailDraft.weeks[wIdx].target = e.target.value;

            const restsBox = weeksListEl.querySelector(`[data-det-wk-rests="${wIdx}"]`);
            if (restsBox) {
                const blocks = parseTargetBlocks(e.target.value || '3x10');
                const nextSig = blocks.join('|');
                if (restsBox.dataset.blocksSig !== nextSig) {
                    restsBox.dataset.blocksSig = nextSig;
                    while (_detailDraft.weeks[wIdx].rests.length < blocks.length) _detailDraft.weeks[wIdx].rests.push('');
                    _detailDraft.weeks[wIdx].rests = _detailDraft.weeks[wIdx].rests.slice(0, blocks.length);
                    restsBox.innerHTML = buildBlockRestChipsHtml(blocks, _detailDraft.weeks[wIdx].rests, 'data-det-wk-rest', wIdx);
                    weeksListEl.querySelector(`[data-det-wk-notes="${wIdx}"]`).innerHTML =
                        buildBlockNoteInputsHtml(blocks, _detailDraft.weeks[wIdx].notes, 'data-det-wk-note', wIdx);
                }
            }
            return;
        }
        if (e.target.dataset?.detWkRest) {
            const [wIdx, bIdx] = e.target.dataset.detWkRest.split(':').map(Number);
            _detailDraft.weeks[wIdx].rests[bIdx] = e.target.value;
        }
        if (e.target.dataset?.detWkNote) {
            const [wIdx, bIdx] = e.target.dataset.detWkNote.split(':').map(Number);
            _detailDraft.weeks[wIdx].notes[bIdx] = e.target.value;
        }
    });

    weeksListEl?.addEventListener('click', (e) => {
        const propBtn = e.target.closest('[data-det-propagate]');
        if (!propBtn || !_detailDraft) return;
        const fromIdx = Number(propBtn.dataset.detPropagate);
        const src = _detailDraft.weeks[fromIdx];
        for (let i = fromIdx + 1; i < _detailDraft.weeks.length; i++) {
            _detailDraft.weeks[i] = {
                target: src.target,
                rests: [...src.rests],
                notes: [...src.notes],
            };
        }
        renderWeeklyTableFull();
        showToast(`Copiato da S${fromIdx + 1} fino a S${adminState.editor.total_weeks}.`);
    });

    document.getElementById('ex-detail-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        saveExerciseDetailModal();
    });

    // Picker libreria
    document.getElementById('picker-muscle-select')?.addEventListener('change', renderLibraryPickerList);
    document.getElementById('picker-search-input')?.addEventListener('input', renderLibraryPickerList);
    document.getElementById('picker-exercises-list')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-picker-add]');
        if (!btn) return;
        const found = getAllExercises().find(x => x.id === btn.dataset.pickerAdd);
        if (!found) return;
        insertExerciseIntoEditor(found);
        showToast(`"${found.name}" aggiunto.`);
    });

    // Scarica PDF (include anche client_notes)
    document.getElementById('plan-download-pdf-btn')?.addEventListener('click', () => {
        const ed = adminState.editor;
        exportPlanToPdf(ed.clientName, {
            title: ed.title,
            total_weeks: ed.total_weeks,
            start_date: ed.start_date,
            days_json: ed.days,
            client_notes: getNonEmptyClientNotes(ed.clientNotes),
        }, adminState.trainer?.name || '');
    });

    // Import AI PDF / Foto (popola giorni + eventuali clientNotes)
    document.getElementById('plan-ai-import-btn')?.addEventListener('click', () => {
        const inp = document.getElementById('admin-ai-file-input');
        const st = document.getElementById('admin-ai-status');
        if (inp) inp.value = '';
        if (st) { st.textContent = ''; st.classList.add('hidden'); }
        openModal('ai-import-modal');
    });

    document.getElementById('admin-ai-run-btn')?.addEventListener('click', async () => {
        const inp = document.getElementById('admin-ai-file-input');
        const st = document.getElementById('admin-ai-status');
        const runBtn = document.getElementById('admin-ai-run-btn');
        const files = Array.from(inp?.files || []);

        if (files.length === 0) {
            showToast('Seleziona almeno 1 PDF o immagine.', 'err');
            return;
        }

        if (runBtn) { runBtn.disabled = true; runBtn.textContent = 'Analisi AI...'; }
        if (st) { st.textContent = 'Lettura scheda con Gemini AI in corso...'; st.classList.remove('hidden'); }

        try {
            const payloadFiles = [];
            for (const f of files.slice(0, 5)) {
                payloadFiles.push(await prepareFileForAi(f));
            }
            const res = await api.parsePdfWithAi(payloadFiles);
            if (Array.isArray(res.days) && res.days.length > 0) {
                carryOverIds(adminState.editor.days, res.days);
                adminState.editor.days = res.days;
                if (Array.isArray(res.clientNotes) && res.clientNotes.length > 0) {
                    adminState.editor.clientNotes = sanitizeClientNotesList(res.clientNotes);
                }
                adminState.editor.activeEditorTab = 'day';
                adminState.editor.activeDayIdx = 0;
                adminState.editor.previewWeek = 1;
                if (res.meta?.detectedWeeks) {
                    adminState.editor.total_weeks = Math.max(1, Math.min(12, res.meta.detectedWeeks));
                }
                syncPlanDuration(adminState.editor.days, adminState.editor.total_weeks);
                adminState.editor.isDirty = true;
                schedulePlanDraftSave();
                syncMetaInputsFromState();
                renderPlanEditorBody();
                renderPlanLivePreview();
                closeModal('ai-import-modal');
                const notesInfo = (res.clientNotes?.length || 0) > 0 ? ` e ${res.clientNotes.length} sezioni Note` : '';
                showToast(`Estratti ${res.days.length} giorni${notesInfo} con AI.`);
            }
        } catch (err) {
            if (st) st.textContent = err.message || 'Errore analisi AI.';
            showToast(err.message || 'Errore analisi AI.', 'err');
        } finally {
            if (runBtn) { runBtn.disabled = false; runBtn.textContent = 'Analizza e Carica'; }
        }
    });

    // Salva scheda su Supabase via /api/plans
    document.getElementById('plan-save-btn')?.addEventListener('click', async () => {
        const ed = adminState.editor;
        const saveBtn = document.getElementById('plan-save-btn');
        if (!ed.clientId) {
            showToast('Nessun cliente selezionato.', 'err');
            return;
        }

        const totalWeeks = Math.max(1, Math.min(12, Number(ed.total_weeks) || 6));

        const cleanDays = ed.days.map((d, idx) => ({
            ...d,
            isOpen: idx === 0,
            exercises: (d.exercises || [])
                .filter(ex => String(ex.name || '').trim() !== '')
                .map(ex => {
                    const rawProg = Array.isArray(ex.progression) ? ex.progression : [];
                    const firstValid = rawProg.find(v => String(v || '').trim() !== '') || ex.target || '3x10';
                    let lastVal = String(firstValid).trim().replace(/×/g, 'x') || '3x10';

                    const prog = Array.from({ length: totalWeeks }, (_, i) => {
                        const cell = String(rawProg[i] || '').trim().replace(/×/g, 'x');
                        if (cell) {
                            lastVal = cell;
                            return cell;
                        }
                        return lastVal;
                    });

                    let restsByWeek = null;
                    if (ex.restsByWeek && typeof ex.restsByWeek === 'object' && !Array.isArray(ex.restsByWeek)) {
                        const cleaned = {};
                        for (const [k, v] of Object.entries(ex.restsByWeek)) {
                            const num = Number(k);
                            if (Array.isArray(v) && v.length > 0 && (k === '0' || (Number.isInteger(num) && num >= 1 && num <= totalWeeks))) {
                                cleaned[k] = v;
                            }
                        }
                        if (Object.keys(cleaned).length > 0) restsByWeek = cleaned;
                    }

                    const normalizedEx = {
                        ...ex,
                        name: String(ex.name || '').trim(),
                        target: prog[0],
                        progression: prog,
                        restsByWeek,
                    };
                    normalizedEx.hasWeeklyProg = computeHasWeeklyProg(normalizedEx, totalWeeks);
                    return normalizedEx;
                }),
        }));

        const cleanClientNotes = getNonEmptyClientNotes(ed.clientNotes).map((n, idx) => ({
            id: n.id || `cn_${Date.now()}_${idx}`,
            title: String(n.title || '').trim().slice(0, 100),
            category: CLIENT_NOTE_CAT_LABEL[n.category] ? n.category : 'info',
            content: String(n.content || '').trim().slice(0, 3000),
        }));

        const hasExercises = cleanDays.some(d => d.exercises.length > 0);

        const payload = {
            client_id: ed.clientId,
            title: ed.title.trim() || 'Scheda 1',
            notes: (ed.notes || '').trim(),
            client_notes: cleanClientNotes,
            total_weeks: totalWeeks,
            days_json: cleanDays,
            channel: ed.channel,
            price: ed.channel === 'studio' ? null : (ed.price !== '' ? Number(ed.price) : null),
            is_paid: ed.channel === 'studio' ? false : !!ed.is_paid,
            start_date: ed.start_date,
            recontact_date: ed.recontact_date || undefined,
            is_active: hasExercises,
        };

        if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Salvataggio...'; }
        try {
            if (ed.mode === 'edit' && ed.planId) {
                await api.updatePlan({ id: ed.planId, ...payload });
                showToast(hasExercises
                    ? 'Scheda salvata e attivata!'
                    : 'Bozza aggiornata (disattivata finché non aggiungi il 1° esercizio).');
            } else {
                await api.createPlan(payload);
                showToast(hasExercises
                    ? 'Nuova scheda salvata e attivata!'
                    : 'Bozza salvata con le note (disattivata fino al 1° esercizio).');
            }
            clearPlanDraft(ed.clientId, ed.planId || null);
            ed.isDirty = false;
            await Promise.all([adminHooks.refreshArchive(), adminHooks.refreshDashboard()]);
            adminHooks.navigateTo('archive', { force: true });
        } catch (err) {
            flushPlanDraftNow();
            showToast(
                navigator.onLine
                    ? (err.message || 'Errore salvataggio scheda. Bozza tenuta al sicuro in locale.')
                    : 'Sei offline: bozza salvata in locale. Ripremi "Salva scheda" quando torna la rete.',
                'err'
            );
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                updatePlanActivationBadge();
            }
        }
    });

    // ---------- TEMPLATE SCHEDE (DB) ----------
    async function renderTemplatesModalList() {
        const listEl = document.getElementById('plan-templates-list');
        const q = (document.getElementById('plan-tpl-search')?.value || '').trim().toLowerCase();
        if (!listEl) return;

        const filtered = (adminState.templates || []).filter(t => {
            if (!q) return true;
            return `${t.name} ${t.tag || ''}`.toLowerCase().includes(q);
        });

        if (filtered.length === 0) {
            listEl.innerHTML = '<div class="empty-state-box">Nessun template salvato. Salva la scheda attuale usando il box qui sopra.</div>';
            return;
        }

        listEl.innerHTML = filtered.map(tpl => {
            const daysArr = Array.isArray(tpl.days_json) ? tpl.days_json : [];
            const exCnt = daysArr.reduce((s, d) => s + (Array.isArray(d.exercises) ? d.exercises.length : 0), 0);
            const wkLbl = tpl.total_weeks === 1 ? '1 sett. (Scarico)' : `${tpl.total_weeks} sett.`;
            return `
                <div class="tpl-card">
                    <div class="tpl-card-main">
                        <div class="tpl-card-head">
                            <strong>${escapeHtml(tpl.name)}</strong>
                            ${tpl.tag ? `<span class="badge badge-privato">${escapeHtml(tpl.tag)}</span>` : ''}
                        </div>
                        <div class="tpl-card-meta">
                            ${daysArr.length} giorn${daysArr.length === 1 ? 'o' : 'i'} · ${exCnt} esercizi · ${wkLbl}
                        </div>
                    </div>
                    <div class="tpl-card-actions">
                        <button type="button" class="btn btn-amber btn-sm" data-tpl-apply="${escapeHtml(tpl.id)}">Applica</button>
                        <button type="button" class="btn btn-danger btn-sm" data-tpl-del="${escapeHtml(tpl.id)}" title="Elimina template">×</button>
                    </div>
                </div>
            `;
        }).join('');
    }

    document.getElementById('plan-templates-btn')?.addEventListener('click', async () => {
        const nameInp = document.getElementById('plan-tpl-save-name');
        const tagInp = document.getElementById('plan-tpl-save-tag');
        if (nameInp) nameInp.value = '';
        if (tagInp) tagInp.value = '';
        openModal('plan-templates-modal');

        const listEl = document.getElementById('plan-templates-list');
        if (listEl && adminState.templates.length === 0) {
            listEl.innerHTML = '<div class="empty-state-box">Caricamento template...</div>';
        }
        try {
            const res = await api.getTemplates();
            adminState.templates = Array.isArray(res?.templates) ? res.templates : [];
        } catch (err) {
            showToast(err.message || 'Errore caricamento template.', 'err');
        }
        renderTemplatesModalList();
    });

    document.getElementById('plan-tpl-search')?.addEventListener('input', renderTemplatesModalList);

    document.getElementById('plan-tpl-save-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nameInp = document.getElementById('plan-tpl-save-name');
        const tagInp = document.getElementById('plan-tpl-save-tag');
        const btn = document.getElementById('plan-tpl-save-btn');
        const name = (nameInp?.value || '').trim();
        const tag = (tagInp?.value || '').trim();
        if (!name) return;

        const ed = adminState.editor;
        if (countEditorExercises() === 0) {
            showToast('Aggiungi almeno un esercizio prima di salvare un template.', 'err');
            return;
        }

        if (btn) { btn.disabled = true; btn.textContent = 'Salvataggio...'; }
        try {
            const res = await api.createTemplate({
                name,
                tag,
                total_weeks: ed.total_weeks,
                days_json: ed.days,
                client_notes: getNonEmptyClientNotes(ed.clientNotes),
            });
            if (res?.template) {
                adminState.templates.unshift(res.template);
                if (nameInp) nameInp.value = '';
                if (tagInp) tagInp.value = '';
                renderTemplatesModalList();
                showToast(`Template "${name}" salvato!`);
            }
        } catch (err) {
            showToast(err.message || 'Errore salvataggio template.', 'err');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Salva template'; }
        }
    });

    document.getElementById('plan-templates-list')?.addEventListener('click', async (e) => {
        const applyBtn = e.target.closest('[data-tpl-apply]');
        if (applyBtn) {
            const tpl = (adminState.templates || []).find(t => t.id === applyBtn.dataset.tplApply);
            if (!tpl) return;
            if (countEditorExercises() > 0 && !confirm(`Applicare "${tpl.name}"? Sostituirà i giorni e gli esercizi attualmente nell'editor.`)) {
                return;
            }
            const ed = adminState.editor;
            const w = Math.max(1, Math.min(12, Number(tpl.total_weeks) || 6));
            ed.total_weeks = w;
            ed.days = Array.isArray(tpl.days_json) && tpl.days_json.length > 0
                ? cloneDaysWithFreshIds(tpl.days_json, 'tpl')
                : [makeDefaultDay(0)];
            if (Array.isArray(tpl.client_notes) && tpl.client_notes.length > 0) {
                ed.clientNotes = sanitizeClientNotesList(tpl.client_notes)
                    .map((n, i) => ({ ...n, id: `cn_tpl_${Date.now()}_${i}` }));
            }
            syncPlanDuration(ed.days, w);
            ed.activeEditorTab = 'day';
            ed.activeDayIdx = 0;
            ed.previewWeek = 1;
            ed.recontact_date = computeDefaultRecontact(ed.start_date, w);
            ed.isDirty = true;
            schedulePlanDraftSave();
            syncMetaInputsFromState();
            renderPlanEditorBody();
            renderPlanLivePreview();
            closeModal('plan-templates-modal');
            showToast(`Template "${tpl.name}" applicato!`);
            return;
        }

        const delBtn = e.target.closest('[data-tpl-del]');
        if (delBtn) {
            const id = delBtn.dataset.tplDel;
            if (!confirm('Eliminare definitivamente questo template?')) return;
            delBtn.disabled = true;
            try {
                await api.deleteTemplate(id);
                adminState.templates = (adminState.templates || []).filter(t => t.id !== id);
                renderTemplatesModalList();
                showToast('Template eliminato.');
            } catch (err) {
                showToast(err.message || 'Errore eliminazione template.', 'err');
            } finally {
                delBtn.disabled = false;
            }
        }
    });
}