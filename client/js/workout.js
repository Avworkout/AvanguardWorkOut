/* ====================================================================
   AVANGUARD WORKOUT v3.1 — SCHEDA, TAB GIORNI, CARD, NOTE & MODALI CRUD
   ==================================================================== */

import {
    DEFAULT_PROGRAM_WEEKS,
    MAX_PROGRAM_WEEKS,
    WEIGHT_INPUT_DEBOUNCE_MS,
    UI_SVG,
    DAY_ICONS,
    detectDayIcon,
    getDayIconSvg,
    escapeHtml,
} from './config.js';

import {
    appState,
    uiRuntime,
    hooks,
    getProgramWeekCount,
    getCurrentUser,
    ensureCurrentUser,
    cleanupExerciseLogs,
    cleanupDayLogs,
    cleanupUserLogs,
} from './state.js';

import {
    parseTargetBlocks,
    getBlockSetCount,
    parseTargetAndRests,
    normalizeRestLabel,
    getRawTargetForWeek,
    getRestsForWeek,
    normalizeRestsForTarget,
    hasWeeklyVariation,
    applyProgressionAndRestsToExercise,
    parseExerciseLine,
    buildExerciseObjectFromParsed,
} from './parser.js';

import { saveData } from './sync.js';

const CLIENT_NOTES_TAB_ID = '__CLIENT_NOTES__';

const CLIENT_NOTE_CAT_META = {
    stretching: {
        label: 'Stretching',
        tone: 'is-stretching',
        svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2"/><path d="M5 12c3-2 11-2 14 0"/><path d="M12 7v6l-4 6"/><path d="M12 13l4 6"/></svg>`,
    },
    mobility: {
        label: 'Mobilità',
        tone: 'is-mobility',
        svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><polyline points="21 3 21 9 15 9"/></svg>`,
    },
    warmup: {
        label: 'Riscaldamento',
        tone: 'is-warmup',
        svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2c.6 3.2-1.8 5.2-1.8 7.5 0 1.4 1.1 2.5 2.5 2.5 1.7 0 2.8-1.5 2.8-3.3 0-.8-.2-1.6-.6-2.3 2.5 1.6 4.1 4.4 4.1 7.4A7 7 0 0 1 5 13.8C5 9.2 8.2 5.3 12 2z"/></svg>`,
    },
    approach: {
        label: 'Avvicinamento',
        tone: 'is-approach',
        svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`,
    },
    info: {
        label: 'Indicazioni',
        tone: 'is-info',
        svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    },
    custom: {
        label: 'Nota Coach',
        tone: 'is-custom',
        svg: UI_SVG.note,
    },
};

function getValidClientNotes(user) {
    const raw = Array.isArray(user?.clientNotes) ? user.clientNotes : [];
    return raw.filter(n => n && (String(n.title || '').trim() !== '' || String(n.content || '').trim() !== ''));
}

function formatClientNoteBodyHtml(rawContent) {
    const text = String(rawContent || '').trim();
    if (!text) return '';

    const lines = text.split(/\r?\n/);
    const chunks = [];
    let bulletBuffer = [];

    const flushBullets = () => {
        if (bulletBuffer.length === 0) return;
        chunks.push(`<ul class="client-note-bullets">${bulletBuffer.join('')}</ul>`);
        bulletBuffer = [];
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            flushBullets();
            continue;
        }
        const bulletMatch = line.match(/^[-•*]\s+(.+)$/);
        if (bulletMatch) {
            bulletBuffer.push(`<li><span class="client-note-bullet-dot" aria-hidden="true"></span><span>${escapeHtml(bulletMatch[1])}</span></li>`);
            continue;
        }
        const numMatch = line.match(/^(\d+)[.)]\s+(.+)$/);
        if (numMatch) {
            bulletBuffer.push(`<li class="is-numbered"><span class="client-note-num tabular-nums">${escapeHtml(numMatch[1])}</span><span>${escapeHtml(numMatch[2])}</span></li>`);
            continue;
        }
        flushBullets();
        chunks.push(`<p class="client-note-paragraph">${escapeHtml(line)}</p>`);
    }
    flushBullets();

    return chunks.join('');
}

function renderClientNotesView(currentUser, clientNotes) {
    const firstDay = currentUser?.days?.[0] || null;

    const cardsHtml = clientNotes.map((note) => {
        const meta = CLIENT_NOTE_CAT_META[note.category] || CLIENT_NOTE_CAT_META.info;
        const title = String(note.title || '').trim() || meta.label;
        const bodyHtml = formatClientNoteBodyHtml(note.content);

        return `
            <article class="client-note-card ${meta.tone}">
                <div class="client-note-card-head">
                    <span class="client-note-cat-icon" aria-hidden="true">${meta.svg}</span>
                    <div class="min-w-0 flex-1">
                        <span class="client-note-cat-kicker">${escapeHtml(meta.label)}</span>
                        <h3 class="client-note-card-title">${escapeHtml(title)}</h3>
                    </div>
                </div>
                ${bodyHtml ? `<div class="client-note-card-body">${bodyHtml}</div>` : ''}
            </article>
        `;
    }).join('');

    const startWorkoutCta = firstDay
        ? `
            <button type="button"
                data-action="select-day"
                data-day-id="${escapeHtml(firstDay.id)}"
                class="btn btn-primary w-full mt-2">
                <span>Inizia da ${escapeHtml(firstDay.name)}</span>
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
            </button>
        `
        : '';

    return `
        <div class="day-hero client-notes-hero">
            <div class="flex items-center gap-3 min-w-0">
                <div class="day-hero-icon client-notes-hero-icon">${UI_SVG.note}</div>
                <div class="min-w-0">
                    <h2 class="text-base sm:text-lg font-black tracking-tight truncate">Note &amp; Indicazioni</h2>
                    <div class="text-xs font-semibold text-muted mt-0.5">
                        ${clientNotes.length} ${clientNotes.length === 1 ? 'sezione' : 'sezioni'} · Preparazione e consigli del Coach
                    </div>
                </div>
            </div>
        </div>

        <div class="client-notes-stack">${cardsHtml}</div>
        ${startWorkoutCta}
    `;
}

let _justCompletedLogKey = null;
let _justCompletedClearTimer = null;
let _justLitBlockKey = null;
let _justLitBlockClearTimer = null;

let tempTargetDayId = null;
let tempEditDayId = null;
let tempEditExId = null;
let tempDislikeTarget = null;
let tempEditScope = 'only';
const _modalProgDraft = { single: null, edit: null };
let tempSelectedNewDayIcon = 'dumbbell';
let tempSelectedEditDayIcon = 'dumbbell';

let _weightInputDebounceTimer = null;
let _hasPendingWeightInput = false;
let _noteInputDebounceTimer = null;
let _hasPendingNoteInput = false;

let _setWeightInputDebounceTimer = null;
let _hasPendingSetWeightInput = false;

export function flushPendingWorkoutInputs() {
    let flushed = false;
    if (_weightInputDebounceTimer) {
        clearTimeout(_weightInputDebounceTimer);
        _weightInputDebounceTimer = null;
        _hasPendingWeightInput = false;
        flushed = true;
    }
    if (_setWeightInputDebounceTimer) {
        clearTimeout(_setWeightInputDebounceTimer);
        _setWeightInputDebounceTimer = null;
        _hasPendingSetWeightInput = false;
        flushed = true;
    }
    if (_noteInputDebounceTimer) {
        clearTimeout(_noteInputDebounceTimer);
        _noteInputDebounceTimer = null;
        _hasPendingNoteInput = false;
        flushed = true;
    }
    return flushed;
}

// ============================================================
//  DURATA CICLO (6-9 SETTIMANE)
// ============================================================
export function renderProgramWeeksSetting() {
    const count = getProgramWeekCount();
    const countEl = document.getElementById('program-weeks-count');
    const addBtn = document.getElementById('add-program-week-btn');
    const removeBtn = document.getElementById('remove-program-week-btn');
    const noteEl = document.getElementById('program-weeks-note');

    if (countEl) countEl.textContent = `${count} / ${MAX_PROGRAM_WEEKS}`;
    if (addBtn) {
        const atLimit = count >= MAX_PROGRAM_WEEKS;
        addBtn.disabled = atLimit;
        addBtn.textContent = atLimit ? 'Massimo raggiunto' : 'Aggiungi 1 settimana';
        addBtn.setAttribute('aria-label', atLimit ? 'Hai già raggiunto 9 settimane' : `Estendi il ciclo a ${count + 1} settimane`);
    }
    if (removeBtn) {
        const atMinimum = count <= DEFAULT_PROGRAM_WEEKS;
        removeBtn.disabled = atMinimum;
        removeBtn.textContent = atMinimum ? 'Minimo raggiunto' : 'Rimuovi 1 settimana';
        removeBtn.setAttribute('aria-label', atMinimum ? 'Il ciclo non può scendere sotto 6 settimane' : `Riduci il ciclo a ${count - 1} settimane`);
    }
    if (noteEl) {
        const limitMessage = count >= MAX_PROGRAM_WEEKS
            ? ' Hai raggiunto il limite massimo di 9 settimane.'
            : ` Il ciclo attuale è di ${count} settimane.`;
        noteEl.textContent = `Le settimane aggiunte riprendono inizialmente target e recuperi dell’ultima settimana; puoi personalizzarli nella progressione dell’esercizio.${limitMessage} Riducendo il ciclo, le settimane oltre il limite vengono solo nascoste: progressioni, carichi e pesi restano salvati e ricompaiono se estendi di nuovo il ciclo.`;
    }

    const rangeLabel = `S1–S${count}`;
    ['single-prog-title', 'edit-prog-title'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = `Progressione per settimana (${rangeLabel})`;
    });
    const allLabel = document.getElementById('edit-scope-all-label');
    if (allLabel) allLabel.textContent = `Tutte (${rangeLabel})`;
    const editHelp = document.getElementById('edit-prog-help');
    if (editHelp) editHelp.textContent = `Modifica ogni settimana singolarmente (target e recuperi per blocco). Con questa sezione aperta vengono salvati direttamente i valori ${rangeLabel} qui sotto.`;
    const week0FromLabel = document.getElementById('edit-scope-from-label');
    if (week0FromLabel && appState.week === 0) week0FromLabel.textContent = `S0 + ${rangeLabel}`;
    const weightTrendLabel = document.getElementById('weight-trend-week-count');
    if (weightTrendLabel) weightTrendLabel.textContent = String(count);
}

export function addProgramWeek() {
    const current = getProgramWeekCount();
    if (current >= MAX_PROGRAM_WEEKS) return;
    appState.totalWeeks = current + 1;
    const curUser = getCurrentUser();
    if (curUser) curUser.totalWeeks = appState.totalWeeks;
    saveData();
    hooks.renderApp();
}

export function removeProgramWeek() {
    const current = getProgramWeekCount();
    if (current <= DEFAULT_PROGRAM_WEEKS) return;
    const nextCount = current - 1;
    appState.totalWeeks = nextCount;
    const curUser = getCurrentUser();
    if (curUser) curUser.totalWeeks = nextCount;
    if (appState.week > nextCount) appState.week = nextCount;
    saveData();
    hooks.renderApp();
}

// ============================================================
//  RENDER VISTA WORKOUT & CARD ESERCIZIO
// ============================================================
function renderCoachAttribution() {
    const el = document.getElementById('coach-attribution');
    if (!el) return;

    const coachName = typeof appState.coachName === 'string' ? appState.coachName.trim() : '';
    if (!coachName) {
        el.classList.add('hidden');
        el.innerHTML = '';
        return;
    }

    el.innerHTML = `
        <span class="coach-attribution-pill">
            <span class="coach-attribution-dot" aria-hidden="true"></span>
            <span class="coach-attribution-text">
                Allenato da <strong class="coach-attribution-name">${escapeHtml(coachName)}</strong>
            </span>
        </span>
    `;
    el.classList.remove('hidden');
}

export function renderWorkoutView(currentUser) {
    const strip = document.getElementById('day-tabs-strip');
    const container = document.getElementById('active-day-container');

    const planStrip = document.getElementById('plan-tabs-strip');
    if (planStrip) {
        if (appState.users.length > 1) {
            planStrip.classList.remove('hidden');
            planStrip.innerHTML = appState.users.map(u => {
                const isActive = u.id === appState.currentUserId;
                const isTerminated = /\(terminata\)\s*$/i.test(String(u.name || ''));
                return `
                    <button type="button"
                        data-action="switch-plan"
                        data-user-id="${escapeHtml(u.id)}"
                        class="plan-switch-pill ${isActive ? 'active' : ''} ${isTerminated ? 'is-terminated' : ''}">
                        <span class="plan-switch-dot" aria-hidden="true"></span>
                        <span>${escapeHtml(u.name)}</span>
                    </button>
                `;
            }).join('');
        } else {
            planStrip.classList.add('hidden');
            planStrip.innerHTML = '';
        }
    }

    renderCoachAttribution();

    if (!strip || !container) return;

    const clientNotes = getValidClientNotes(currentUser);
    const hasClientNotes = clientNotes.length > 0;
    const hasDays = !!(currentUser && Array.isArray(currentUser.days) && currentUser.days.length > 0);

    if (!currentUser || (!hasDays && !hasClientNotes)) {
        strip.innerHTML = '';
        container.innerHTML = renderEmptyState();
        return;
    }

    // Apertura di default SEMPRE su Giorno 1 (mai direttamente su Note)
    let isViewingNotes = hasClientNotes && uiRuntime.activeDayId === CLIENT_NOTES_TAB_ID;
    if (!hasDays && hasClientNotes) {
        uiRuntime.activeDayId = CLIENT_NOTES_TAB_ID;
        isViewingNotes = true;
    } else if (!isViewingNotes && (!uiRuntime.activeDayId || !currentUser.days.some(d => d.id === uiRuntime.activeDayId))) {
        const firstOpen = currentUser.days.find(d => d.isOpen);
        uiRuntime.activeDayId = firstOpen ? firstOpen.id : currentUser.days[0].id;
    }

    const notesPillHtml = hasClientNotes
        ? `
            <button type="button"
                data-action="select-day"
                data-day-id="${CLIENT_NOTES_TAB_ID}"
                class="day-tab-pill is-notes-tab ${isViewingNotes ? 'active' : ''}">
                ${UI_SVG.noteSm}
                <span>Note</span>
            </button>
        `
        : '';

    const dayPillsHtml = (currentUser.days || []).map(day => {
        const isActive = !isViewingNotes && day.id === uiRuntime.activeDayId;
        const total = day.exercises.length;
        let done = 0;
        for (let i = 0; i < total; i++) {
            const lk = `w${appState.week}_${currentUser.id}_${day.id}_${day.exercises[i].id}`;
            if (appState.logs[lk]?.done) done++;
        }
        const isDayDone = total > 0 && done === total;
        const doneDotHtml = (isDayDone && !isActive)
            ? '<span class="day-done-dot" aria-hidden="true"></span>'
            : '';
        return `
            <button type="button" data-action="select-day" data-day-id="${escapeHtml(day.id)}" class="day-tab-pill ${isActive ? 'active' : ''}">
                ${getDayIconSvg(day)}
                <span>${escapeHtml(day.name)}</span>
                ${doneDotHtml}
            </button>
        `;
    }).join('');

    strip.innerHTML = notesPillHtml + dayPillsHtml;

    if (isViewingNotes) {
        container.innerHTML = renderClientNotesView(currentUser, clientNotes);
        return;
    }

    const day = currentUser.days.find(d => d.id === uiRuntime.activeDayId);
    const totalEx = day.exercises.length;
    let doneEx = 0;
    day.exercises.forEach(ex => {
        const lk = `w${appState.week}_${currentUser.id}_${day.id}_${ex.id}`;
        if (appState.logs[lk]?.done) doneEx++;
    });
    const pct = totalEx > 0 ? Math.round((doneEx / totalEx) * 100) : 0;

    let carriedAny = false;
    let cardsHtml = '';

    if (totalEx === 0) {
        cardsHtml = `
            <div class="panel-card p-8 text-center mb-3">
                <p class="text-sm font-bold text-app mb-1">Giorno ancora vuoto</p>
                <p class="text-xs text-muted">Nessun esercizio presente in questo giorno.</p>
            </div>
        `;
    } else {
        day.exercises.forEach(ex => {
            const res = renderExerciseCard(currentUser, day, ex);
            if (res.carriedNow) carriedAny = true;
            cardsHtml += res.html;
        });
    }

    const week0BannerHtml = appState.week === 0
        ? `<div class="week0-banner" role="note">
               <span class="week0-banner-icon">${UI_SVG.compass}</span>
               <p class="week0-banner-text">
                   <strong>Settimana 0 (Prova)</strong> — Oggi vai leggero, concentra la tecnica e cerca di capire i carichi giusti.
               </p>
           </div>`
        : '';

    container.innerHTML = `
        ${week0BannerHtml}

        <div class="day-hero">
            <div class="flex items-center justify-between gap-3">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="day-hero-icon">${getDayIconSvg(day)}</div>
                    <div class="min-w-0">
                        <h2 class="text-base sm:text-lg font-black tracking-tight truncate">${escapeHtml(day.name)}</h2>
                        <div class="text-xs font-semibold text-muted tabular-nums mt-0.5">
                            ${doneEx} di ${totalEx} completati · ${pct}%
                        </div>
                    </div>
                </div>
                <button type="button" data-action="open-edit-day" data-day-id="${escapeHtml(day.id)}" class="icon-btn" title="Modifica giorno e icona">
                    ${UI_SVG.edit}
                </button>
            </div>
            <div class="progress-track">
                <div class="progress-fill" style="width: ${pct}%;"></div>
            </div>
        </div>

        <div>${cardsHtml}</div>
    `;

    if (carriedAny) saveData();
}

export function selectDay(dayId) {
    uiRuntime.activeDayId = dayId;
    hooks.closeAllPopovers();
    renderWorkoutView(getCurrentUser());
}

function getNormalizedBlocksDone(log, blockCount) {
    const count = Math.max(1, Number(blockCount) || 1);
    if (log && log.done) return Array(count).fill(true);
    if (log && Array.isArray(log.blocksDone)) {
        return Array.from({ length: count }, (_, i) => !!log.blocksDone[i]);
    }
    return Array(count).fill(false);
}

function parseWeightNum(v) {
    const s = String(v ?? '').trim().replace(',', '.');
    if (!s) return null;
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
}

function areWeightsEqual(a, b) {
    const sa = String(a ?? '').trim();
    const sb = String(b ?? '').trim();
    if (sa === '' && sb === '') return true;
    const na = parseWeightNum(sa);
    const nb = parseWeightNum(sb);
    if (na !== null && nb !== null) return Math.abs(na - nb) < 1e-6;
    return sa === sb;
}

function getBlockSetWeights(log, blockIndex, setCount, parentVal) {
    const fallback = String(parentVal ?? '');
    const stored = log?.setWeights?.[String(blockIndex)];
    if (!Array.isArray(stored) || stored.length === 0) {
        return Array(setCount).fill(fallback);
    }
    return Array.from({ length: setCount }, (_, sIdx) => {
        const v = stored[sIdx];
        return (v !== undefined && v !== null) ? String(v) : fallback;
    });
}

function hasCustomBlockSetWeights(log, blockIndex, setCount, parentVal) {
    if (setCount < 2) return false;
    const stored = log?.setWeights?.[String(blockIndex)];
    if (!Array.isArray(stored) || stored.length === 0) return false;
    const vals = getBlockSetWeights(log, blockIndex, setCount, parentVal);
    return vals.some(v => !areWeightsEqual(v, parentVal));
}

function formatSetDeltaBadge(setVal, parentVal) {
    if (areWeightsEqual(setVal, parentVal)) return '';
    const sn = parseWeightNum(setVal);
    const pn = parseWeightNum(parentVal);
    if (sn === null) return 'vuota';
    if (pn === null) return `${sn} kg`;
    const diff = Number((sn - pn).toFixed(2));
    if (diff === 0) return '';
    return `${diff > 0 ? '+' : ''}${diff} kg`;
}

function renderExerciseCard(currentUser, day, ex) {
    const logKey = `w${appState.week}_${currentUser.id}_${day.id}_${ex.id}`;
    const log = appState.logs[logKey] || { done: false, weights: [], up: false };
    if (log.weight && (!log.weights || log.weights.length === 0)) log.weights = [log.weight];
    const weightsArray = log.weights || [];

    const rawTarget = getRawTargetForWeek(ex, appState.week);
    const parsedTarget = parseTargetAndRests(rawTarget);
    const blocks = parseTargetBlocks(parsedTarget.cleanTarget);
    const restsArray = getRestsForWeek(ex, appState.week);

    let upBadgeHtml = '';
    let prevNoteHtml = '';
    if (appState.week >= 1) {
        const prevWeek = appState.week - 1;
        const prevLog = appState.logs[`w${prevWeek}_${currentUser.id}_${day.id}_${ex.id}`];
        if (prevLog && prevLog.up) {
            upBadgeHtml = `<div class="up-badge">${UI_SVG.flame} Aumenta il carico</div>`;
        }
        const prevNoteText = typeof prevLog?.note === 'string' ? prevLog.note.trim() : '';
        if (prevNoteText) {
            const prevLabel = prevWeek === 0 ? 'Nota da S0:' : `Nota da S${prevWeek}:`;
            prevNoteHtml = `
                <div class="prev-note-chip">
                    <span class="prev-note-icon" aria-hidden="true">${UI_SVG.noteSm}</span>
                    <div class="prev-note-body">
                        <span class="prev-note-label">${prevLabel}</span>
                        <span class="prev-note-text">"${escapeHtml(prevNoteText)}"</span>
                    </div>
                </div>
            `;
        }
    }

    let carriedNow = false;
    let prevWeights = null;
    let prevSetWeightsMap = null;
    if (appState.week >= 1) {
        const prevWeek = appState.week - 1;
        const prevLog = appState.logs[`w${prevWeek}_${currentUser.id}_${day.id}_${ex.id}`];
        const prevRawTarget = getRawTargetForWeek(ex, prevWeek);
        const prevBlocks = parseTargetBlocks(parseTargetAndRests(prevRawTarget).cleanTarget);

        let pArr = prevLog ? (Array.isArray(prevLog.weights) ? prevLog.weights : []) : [];
        if (prevLog && prevLog.weight && pArr.length === 0) pArr = [prevLog.weight];
        pArr = pArr.slice(0, Math.max(1, prevBlocks.length));
        if (pArr.some(v => v !== '' && v !== undefined && v !== null)) {
            prevWeights = pArr;
        }
        if (prevLog?.setWeights && typeof prevLog.setWeights === 'object') {
            prevSetWeightsMap = prevLog.setWeights;
        }
    }

    const activeSlice = weightsArray.slice(0, blocks.length);
    const isCurrentEmpty = !activeSlice.some(v => v !== '' && v !== undefined && v !== null);
    let finalLog = log;
    if (isCurrentEmpty && prevWeights && !appState.carried[logKey]) {
        const carriedWeights = Array.from({ length: blocks.length }, (_, idx) => {
            const pv = prevWeights[idx];
            return (pv !== '' && pv !== undefined && pv !== null) ? String(pv) : '';
        });
        if (carriedWeights.some(v => v !== '')) {
            const carriedSetWeights = {};
            if (prevSetWeightsMap) {
                blocks.forEach((blk, idx) => {
                    const setCount = getBlockSetCount(blk);
                    const prevArr = prevSetWeightsMap[String(idx)];
                    if (setCount < 2 || !Array.isArray(prevArr) || prevArr.length === 0) return;
                    const parentVal = carriedWeights[idx] ?? '';
                    const mapped = Array.from({ length: setCount }, (__, sIdx) => {
                        const v = prevArr[sIdx];
                        return (v !== undefined && v !== null) ? String(v) : parentVal;
                    });
                    if (mapped.some(v => !areWeightsEqual(v, parentVal))) {
                        carriedSetWeights[String(idx)] = mapped;
                    }
                });
            }

            appState.logs[logKey] = {
                ...(appState.logs[logKey] || {}),
                weights: carriedWeights,
                ...(Object.keys(carriedSetWeights).length > 0 ? { setWeights: carriedSetWeights } : {}),
                done: false,
                up: false,
                carried: true,
            };
            appState.carried[logKey] = true;
            finalLog = appState.logs[logKey];
            carriedNow = true;
        }
    }

    return {
        carriedNow,
        html: renderExerciseCardInternal(day.id, ex, logKey, finalLog, blocks, restsArray, upBadgeHtml, prevNoteHtml, !!finalLog.carried),
    };
}

function renderExerciseCardInternal(dayId, ex, logKey, log, blocks, restsArray, upBadgeHtml, prevNoteHtml, isCarried) {
    const weightsArray = log.weights || [];
    const blocksDone = getNormalizedBlocksDone(log, blocks.length);

    const blocksHtml = blocks.map((block, i) => {
        const val = weightsArray[i] ?? '';
        const isBlockDone = !!blocksDone[i];
        const blockLitKey = `${logKey}:${i}`;
        const isJustLit = isBlockDone && _justLitBlockKey === blockLitKey;
        const setCount = getBlockSetCount(block);
        const canExpandSets = setCount >= 2;
        const hasCustomSets = canExpandSets && hasCustomBlockSetWeights(log, i, setCount, val);
        const isSetsOpen = canExpandSets && uiRuntime.openSetKeys.has(blockLitKey);

        const restVal = (restsArray && restsArray[i]) ? restsArray[i] : '';
        const restPillHtml = restVal
            ? `<button type="button"
                   data-action="start-rest"
                   data-ex-name="${escapeHtml(ex.name)}"
                   data-block-label="${escapeHtml(block)}"
                   data-rest-str="${escapeHtml(restVal)}"
                   class="rest-pill"
                   title="Avvia recupero ${escapeHtml(restVal)}">
                   ${UI_SVG.clock} <span>${escapeHtml(restVal)}</span>
               </button>`
            : '';

        const expandBtnHtml = canExpandSets
            ? `<button type="button"
                   data-action="toggle-block-sets"
                   data-log-key="${escapeHtml(logKey)}"
                   data-block-index="${i}"
                   data-set-count="${setCount}"
                   data-sets-toggle-for="${escapeHtml(blockLitKey)}"
                   class="block-sets-toggle ${isSetsOpen ? 'is-open' : ''} ${hasCustomSets ? 'has-custom-sets' : ''}"
                   aria-expanded="${isSetsOpen ? 'true' : 'false'}"
                   title="${hasCustomSets ? 'Carichi personalizzati per serie' : `Espandi le ${setCount} serie`}">
                   ${UI_SVG.chevronDown}
               </button>`
            : '';

        let setsDrawerHtml = '';
        if (canExpandSets) {
            const setVals = getBlockSetWeights(log, i, setCount, val);
            const setRowsHtml = setVals.map((sVal, sIdx) => {
                const isMod = !areWeightsEqual(sVal, val);
                const deltaTxt = formatSetDeltaBadge(sVal, val);
                return `
                    <div class="block-set-row ${isMod ? 'is-modified' : ''}"
                        data-set-row-for="${escapeHtml(blockLitKey)}"
                        data-set-index="${sIdx}">
                        <div class="flex items-center gap-2 min-w-0 flex-1">
                            <span class="block-set-num tabular-nums">${sIdx + 1}</span>
                            <span class="block-set-label">Serie ${sIdx + 1}</span>
                            <span class="block-set-delta tabular-nums ${deltaTxt ? '' : 'hidden'}"
                                data-set-delta-for="${escapeHtml(blockLitKey)}:${sIdx}">${escapeHtml(deltaTxt)}</span>
                        </div>
                        <div class="weight-pill is-sub ${isMod ? 'is-sub-modified' : ''}">
                            <input type="number" step="0.25" inputmode="decimal"
                                placeholder="—" value="${escapeHtml(sVal)}"
                                data-set-weight-input="1"
                                data-log-key="${escapeHtml(logKey)}"
                                data-block-index="${i}"
                                data-block-key="${escapeHtml(blockLitKey)}"
                                data-set-index="${sIdx}"
                                data-set-count="${setCount}">
                            <span class="unit">kg</span>
                        </div>
                    </div>
                `;
            }).join('');

            setsDrawerHtml = `
                <div class="block-sets-drawer ${isSetsOpen ? 'open' : ''}" data-sets-drawer-for="${escapeHtml(blockLitKey)}">
                    <div class="block-sets-drawer-inner">
                        <div class="block-sets-panel ${hasCustomSets ? 'has-custom-sets' : ''}" data-sets-panel-for="${escapeHtml(blockLitKey)}">
                            <div class="block-sets-head">
                                <span class="block-sets-title">Carichi per singola serie</span>
                                <button type="button"
                                    data-action="reset-block-sets"
                                    data-log-key="${escapeHtml(logKey)}"
                                    data-block-index="${i}"
                                    data-set-count="${setCount}"
                                    data-sets-reset-for="${escapeHtml(blockLitKey)}"
                                    class="block-sets-reset ${hasCustomSets ? '' : 'hidden'}">
                                    Uniforma
                                </button>
                            </div>
                            <div class="block-sets-rows">${setRowsHtml}</div>
                        </div>
                    </div>
                </div>
            `;
        }

        return `
            <div class="ex-block-wrap">
                <div class="ex-block-item ${isBlockDone ? 'is-block-done' : ''} ${isJustLit ? 'just-lit' : ''}"
                    data-action="toggle-block"
                    data-log-key="${escapeHtml(logKey)}"
                    data-block-index="${i}"
                    data-block-count="${blocks.length}"
                    data-block-row-key="${escapeHtml(blockLitKey)}">
                    <span class="block-shine-layer" aria-hidden="true"></span>
                    <div class="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                        <span class="block-status-dot" aria-hidden="true">${UI_SVG.check}</span>
                        <span class="text-xs font-extrabold brand-text uppercase tracking-wide tabular-nums">${escapeHtml(block)}</span>
                        ${restPillHtml}
                    </div>
                    <div class="block-weight-controls">
                        <div class="weight-pill ${canExpandSets ? 'has-expand' : ''} ${hasCustomSets ? 'has-custom-sets' : ''}"
                            data-weight-pill-for="${escapeHtml(blockLitKey)}">
                            <input type="number" step="0.25" inputmode="decimal"
                                placeholder="—" value="${escapeHtml(val)}"
                                data-weight-input="1"
                                data-log-key="${escapeHtml(logKey)}"
                                data-block-index="${i}"
                                data-set-count="${setCount}">
                            <span class="unit">kg</span>
                        </div>
                        ${expandBtnHtml}
                    </div>
                </div>
                ${setsDrawerHtml}
            </div>
        `;
    }).join('');

    const feedbackKey = `${appState.currentUserId}_${dayId}_${ex.id}`;
    const hasDislike = !!(appState.dislikes && appState.dislikes[feedbackKey]?.reason);

    const carriedLabel = appState.week === 1 ? 'da S0' : `S${appState.week - 1}`;
    const carriedBadge = isCarried
        ? `<span class="carried-badge" data-carried-for="${escapeHtml(logKey)}">${UI_SVG.arrowUp} ${carriedLabel}</span>`
        : '';
    const coachNoteHtml = ex.coachNote
        ? `<p class="ex-coach-note">${escapeHtml(ex.coachNote)}</p>`
        : '';
    const isJustCompleted = !!(log.done && _justCompletedLogKey === logKey);

    const currentNote = typeof log.note === 'string' ? log.note : '';
    const hasNote = currentNote.trim().length > 0;
    const isNoteOpen = uiRuntime.openNoteKeys.has(logKey);
    const weekShort = appState.week === 0 ? 'S0' : `S${appState.week}`;
    const noteTitle = appState.week < getProgramWeekCount()
        ? `Nota ${weekShort} · promemoria in S${appState.week + 1}`
        : `Nota ${weekShort}`;

    return `
        <div class="ex-card ${log.done ? 'done' : ''} ${isJustCompleted ? 'just-completed' : ''}" data-ex-card-key="${escapeHtml(logKey)}">
            <span class="ex-shine-layer" aria-hidden="true"></span>
            ${upBadgeHtml}
            <div class="flex items-start gap-3">
                <label class="cursor-pointer mt-0.5 flex-shrink-0">
                    <input type="checkbox" class="sr-only" ${log.done ? 'checked' : ''}
                        data-action="toggle-done"
                        data-log-key="${escapeHtml(logKey)}"
                        data-block-count="${blocks.length}">
                    <span class="ex-check">${UI_SVG.check}</span>
                </label>
                <div class="flex-1 min-w-0">
                    <h3 class="font-bold text-app text-[14.5px] break-words leading-snug">
                        ${escapeHtml(ex.name)}${carriedBadge}
                    </h3>
                    ${coachNoteHtml}
                </div>
                <div class="flex items-center gap-0.5 flex-shrink-0">
                    <button type="button"
                        data-action="open-dislike"
                        data-day-id="${escapeHtml(dayId)}"
                        data-ex-id="${escapeHtml(ex.id)}"
                        class="mini-action-btn dislike-btn ${hasDislike ? 'has-dislike' : ''}"
                        title="${hasDislike ? 'Modifica segnalazione al Coach' : 'Questo esercizio non mi piace'}">
                        ${UI_SVG.sadFace}
                    </button>
                    <button type="button"
                        data-action="toggle-note"
                        data-log-key="${escapeHtml(logKey)}"
                        data-note-btn-for="${escapeHtml(logKey)}"
                        class="mini-action-btn note-btn ${hasNote ? 'has-note' : ''} ${isNoteOpen ? 'active' : ''}"
                        title="${hasNote ? `Modifica nota ${weekShort}` : `Aggiungi nota ${weekShort}`}"
                        aria-expanded="${isNoteOpen ? 'true' : 'false'}">
                        ${UI_SVG.note}
                    </button>
                    <button type="button" data-action="toggle-up" data-log-key="${escapeHtml(logKey)}" class="mini-action-btn ${log.up ? 'active' : ''}" title="Aumenta carico settimana prossima">
                        ${UI_SVG.trendUp}
                    </button>
                    
                </div>
            </div>

            ${prevNoteHtml}

            <div class="ex-note-drawer ${isNoteOpen ? 'open' : ''}" data-note-drawer-for="${escapeHtml(logKey)}">
                <div class="ex-note-drawer-inner">
                    <div class="ex-note-box">
                        <div class="ex-note-head">
                            <span class="ex-note-title">${noteTitle}</span>
                            <button type="button"
                                data-action="clear-note"
                                data-log-key="${escapeHtml(logKey)}"
                                data-note-clear-for="${escapeHtml(logKey)}"
                                class="ex-note-clear ${hasNote ? '' : 'hidden'}">
                                Cancella
                            </button>
                        </div>
                        <textarea rows="2" maxlength="280"
                            class="ex-note-input"
                            placeholder="Es. Fermo 2s al petto, chiuse bene..."
                            data-note-input="1"
                            data-log-key="${escapeHtml(logKey)}">${escapeHtml(currentNote)}</textarea>
                    </div>
                </div>
            </div>

            

            <div class="ex-blocks-list">${blocksHtml}</div>
        </div>
    `;
}

function renderEmptyState() {
    return `
        <div class="empty-hero mt-4">
            <div class="w-14 h-14 mx-auto rounded-2xl brand-soft-bg brand-text flex items-center justify-center mb-4">
                <svg class="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10v4"/><path d="M21 10v4"/><rect x="5" y="7" width="3" height="10" rx="1"/><rect x="16" y="7" width="3" height="10" rx="1"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
            </div>
            <h2 class="text-lg font-black mb-1">Nessuna scheda attiva</h2>
            <p class="text-muted mb-5 max-w-xs mx-auto text-xs leading-relaxed">Incolla tutta la tua scheda in una volta sola, crea il primo giorno oppure sincronizza dal cloud.</p>
            <div class="flex flex-col gap-2 max-w-xs mx-auto">
                <button type="button" data-action="open-import-plan" class="btn btn-primary">Incolla Scheda Intera</button>
                <button type="button" data-action="open-cloud-settings" class="btn btn-ghost">Connetti Cloud Sync</button>
            </div>
        </div>
    `;
}

// ============================================================
//  GIORNI & UTENTI (MODALI CRUD)
// ============================================================
function renderIconPickerGrid(containerId, selectedKey, actionName) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = Object.entries(DAY_ICONS).map(([key, item]) => `
        <button type="button" data-action="${escapeHtml(actionName)}" data-icon-key="${escapeHtml(key)}" class="icon-pick-btn ${key === selectedKey ? 'active' : ''}">
            ${item.svg}
            <span>${escapeHtml(item.label)}</span>
        </button>
    `).join('');
}

export function openAddDayModal() {
    const input = document.getElementById('new-day-name');
    if (input) input.value = '';
    tempSelectedNewDayIcon = 'dumbbell';
    renderIconPickerGrid('new-day-icon-grid', tempSelectedNewDayIcon, 'select-new-day-icon');
    hooks.openModal('add-day-modal');
}

export function selectNewDayIcon(key) {
    tempSelectedNewDayIcon = key;
    renderIconPickerGrid('new-day-icon-grid', tempSelectedNewDayIcon, 'select-new-day-icon');
}

export function autoSelectIconForNewDay(name) {
    const detected = detectDayIcon(name);
    if (detected !== tempSelectedNewDayIcon) {
        tempSelectedNewDayIcon = detected;
        renderIconPickerGrid('new-day-icon-grid', tempSelectedNewDayIcon, 'select-new-day-icon');
    }
}

export function openEditDayModal(dayId) {
    const currentUser = getCurrentUser();
    const day = currentUser?.days.find(d => d.id === dayId);
    if (!day) return;
    tempEditDayId = dayId;
    document.getElementById('edit-day-name').value = day.name;
    tempSelectedEditDayIcon = (day.icon && DAY_ICONS[day.icon]) ? day.icon : detectDayIcon(day.name);
    renderIconPickerGrid('edit-day-icon-grid', tempSelectedEditDayIcon, 'select-edit-day-icon');
    hooks.openModal('edit-day-modal');
}

export function selectEditDayIcon(key) {
    tempSelectedEditDayIcon = key;
    renderIconPickerGrid('edit-day-icon-grid', tempSelectedEditDayIcon, 'select-edit-day-icon');
}

export function saveEditDay() {
    const newName = document.getElementById('edit-day-name').value.trim();
    if (!newName) return;
    const currentUser = getCurrentUser();
    const day = currentUser?.days.find(d => d.id === tempEditDayId);
    if (!day) return;
    day.name = newName;
    day.icon = tempSelectedEditDayIcon;
    saveData();
    hooks.closeModal('edit-day-modal');
    hooks.renderApp();
}

export function deleteCurrentEditDay() {
    if (!tempEditDayId) return;
    if (!confirm('Eliminare questo giorno e tutti i suoi esercizi?')) return;
    const currentUser = getCurrentUser();
    if (!currentUser) return;
    const dayToDelete = currentUser.days.find(d => d.id === tempEditDayId);
    currentUser.days = currentUser.days.filter(d => d.id !== tempEditDayId);
    cleanupDayLogs(currentUser.id, tempEditDayId, dayToDelete);
    if (uiRuntime.activeDayId === tempEditDayId) uiRuntime.activeDayId = currentUser.days[0]?.id || null;
    saveData();
    hooks.closeModal('edit-day-modal');
    hooks.renderApp();
}

export function saveDay() {
    const name = document.getElementById('new-day-name').value.trim();
    if (!name) return;
    const currentUser = ensureCurrentUser();
    const newDayId = 'd_' + Date.now();
    currentUser.days.push({
        id: newDayId,
        name,
        icon: tempSelectedNewDayIcon,
        isOpen: true,
        exercises: [],
    });
    uiRuntime.activeDayId = newDayId;
    document.getElementById('new-day-name').value = '';
    saveData();
    hooks.closeModal('add-day-modal');
    hooks.switchTab('workout');
    hooks.renderApp();
}

export function switchUser(userId) {
    appState.currentUserId = userId;
    const nextUser = getCurrentUser();
    if (nextUser && Number.isInteger(Number(nextUser.totalWeeks))) {
        appState.totalWeeks = Math.max(DEFAULT_PROGRAM_WEEKS, Math.min(MAX_PROGRAM_WEEKS, Number(nextUser.totalWeeks)));
        if (appState.week > appState.totalWeeks) appState.week = appState.totalWeeks;
    }
    uiRuntime.activeDayId = null;
    saveData();
    hooks.renderApp();
}

export function saveUser() {
    const name = document.getElementById('new-user-name').value.trim();
    if (!name) return;
    const newId = 'u_' + Date.now();
    appState.users.push({ id: newId, name, days: [] });
    appState.currentUserId = newId;
    uiRuntime.activeDayId = null;
    document.getElementById('new-user-name').value = '';
    saveData();
    hooks.closeModal('add-user-modal');
    hooks.renderApp();
}

export function openEditUserModal() {
    const currentUser = getCurrentUser();
    if (!currentUser) return;
    document.getElementById('edit-user-name').value = currentUser.name;
    hooks.openModal('edit-user-modal');
}

export function updateUser() {
    const newName = document.getElementById('edit-user-name').value.trim();
    if (!newName) return;
    const currentUser = getCurrentUser();
    if (!currentUser) return;
    if (currentUser.isPtPlan) {
        alert('Il titolo delle schede assegnate dal Personal Trainer è gestito direttamente dal tuo PT.');
        hooks.closeModal('edit-user-modal');
        return;
    }
    currentUser.name = newName;
    saveData();
    hooks.closeModal('edit-user-modal');
    hooks.renderApp();
}

export function deleteUser() {
    const currentUser = getCurrentUser();
    if (currentUser?.isPtPlan) {
        alert('Questa scheda è gestita dal tuo Personal Trainer e può essere disattivata solo dal PT.');
        return;
    }
    if (appState.users.length <= 1) {
        alert("Non puoi eliminare l'unico profilo rimasto!");
        return;
    }
    if (!confirm('Vuoi eliminare questo profilo e tutti i suoi dati?')) return;
    const deletedUserId = appState.currentUserId;
    appState.users = appState.users.filter(u => u.id !== deletedUserId);
    cleanupUserLogs(deletedUserId);
    appState.currentUserId = appState.users[0].id;
    uiRuntime.activeDayId = null;
    saveData();
    hooks.closeModal('edit-user-modal');
    hooks.renderApp();
}

// ============================================================
//  ESERCIZI: ADD / BULK / EDIT / DELETE + ACCORDION PROGRESSIONI
// ============================================================
export function renderRestInputs(prefix, existingRests = null) {
    const targetInput = document.getElementById(`${prefix}-ex-target`);
    const container = document.getElementById(`${prefix}-ex-rests-container`);
    if (!targetInput || !container) return;

    const typedValues = Array.from(container.querySelectorAll('input[data-rest-idx]')).map(inp => inp.value);
    const parsed = parseTargetAndRests(targetInput.value.trim() || '3x10');
    const blocks = parseTargetBlocks(parsed.cleanTarget);

    let html = '<label class="micro-label">Recuperi per blocco (opzionale)</label><div class="space-y-2">';
    blocks.forEach((blk, idx) => {
        const val = existingRests !== null
            ? (existingRests[idx] || parsed.rests[idx] || '')
            : (parsed.rests[idx] || typedValues[idx] || '');
        html += `
            <div class="flex items-center gap-2">
                <span class="text-xs font-bold brand-text min-w-[78px] truncate">${escapeHtml(blk)}</span>
                <input type="text" data-rest-prefix="${escapeHtml(prefix)}" data-rest-idx="${idx}" value="${escapeHtml(val)}" class="field !py-2 !text-xs flex-1" placeholder="es. 3'  o  1'30&quot;  o  90s">
            </div>
        `;
    });
    html += '</div>';
    container.innerHTML = html;
}

function collectRestInputs(prefix) {
    const container = document.getElementById(`${prefix}-ex-rests-container`);
    if (!container) return [];
    const values = Array.from(container.querySelectorAll('input[data-rest-idx]')).map(inp => normalizeRestLabel(inp.value));
    return values.some(v => v !== '') ? values : [];
}

function updateProgBadge(prefix) {
    const draft = _modalProgDraft[prefix];
    const badge = document.getElementById(`${prefix}-prog-badge`);
    if (!draft || !badge) return;
    const isCustom = hasWeeklyVariation(draft.targets, draft.rests);
    badge.textContent = isCustom ? 'Personalizzata' : 'Uniforme';
    badge.classList.toggle('is-custom', isCustom);
}

function renderProgWeekRestsHtml(prefix, weekNum, targetStr, restsArr) {
    const parsed = parseTargetAndRests(targetStr || '3x10');
    const blocks = parseTargetBlocks(parsed.cleanTarget);
    const rests = Array.isArray(restsArr) ? restsArr : [];

    return blocks.map((blk, idx) => {
        const val = rests[idx] || parsed.rests[idx] || '';
        return `
            <label class="prog-rest-item">
                <span class="prog-rest-block">${escapeHtml(blk)}</span>
                <input type="text" class="prog-rest-input"
                    data-prog-prefix="${escapeHtml(prefix)}"
                    data-prog-week="${weekNum}"
                    data-prog-rest-idx="${idx}"
                    value="${escapeHtml(val)}"
                    placeholder="rec.">
            </label>
        `;
    }).join('');
}

function renderProgAccordionRows(prefix) {
    const draft = _modalProgDraft[prefix];
    const listEl = document.getElementById(`${prefix}-prog-weeks-list`);
    if (!draft || !listEl) return;

    let html = '';
    for (let w = 1; w <= draft.targets.length; w++) {
        const idx = w - 1;
        const targetVal = draft.targets[idx] || '3x10';
        const restsVal = draft.rests[idx] || [];
        const isCurrent = (prefix === 'edit' && appState.week === w);
        const fillBtn = w < draft.targets.length
            ? `<button type="button" data-action="prog-fill-forward" data-prog-prefix="${escapeHtml(prefix)}" data-prog-week="${w}" class="prog-fill-btn" title="Copia S${w} fino a S${draft.targets.length}">Da S${w} in poi</button>`
            : '';

        html += `
            <div class="prog-week-row ${isCurrent ? 'is-current' : ''}">
                <div class="prog-week-top">
                    <span class="prog-week-label">S${w}</span>
                    <input type="text"
                        class="field !py-1.5 !px-2.5 !text-xs flex-1"
                        data-prog-prefix="${escapeHtml(prefix)}"
                        data-prog-week="${w}"
                        data-prog-target="1"
                        value="${escapeHtml(targetVal)}"
                        placeholder="es. 4x6 o 2x4 + 2x6">
                    ${fillBtn}
                </div>
                <div class="prog-week-rests" data-prog-rests-wrap="${escapeHtml(prefix)}-${w}">
                    ${renderProgWeekRestsHtml(prefix, w, targetVal, restsVal)}
                </div>
            </div>
        `;
    }
    listEl.innerHTML = html;
    updateProgBadge(prefix);
}

function setProgAccordionOpen(prefix, isOpen) {
    const draft = _modalProgDraft[prefix];
    if (!draft) return;
    draft.open = isOpen;

    const toggle = document.getElementById(`${prefix}-prog-toggle`);
    const body = document.getElementById(`${prefix}-prog-body`);
    if (toggle) toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if (body) body.classList.toggle('hidden', !isOpen);

    if (isOpen) {
        if (!draft.touched) syncTopInputsToProgDraft(prefix);
        renderProgAccordionRows(prefix);
    }
}

export function toggleProgAccordion(prefix) {
    const draft = _modalProgDraft[prefix];
    if (!draft) return;
    setProgAccordionOpen(prefix, !draft.open);
}

export function syncTopInputsToProgDraft(prefix) {
    const draft = _modalProgDraft[prefix];
    if (!draft) return;
    const rawTarget = document.getElementById(`${prefix}-ex-target`)?.value.trim() || '3x10';
    const parsed = parseTargetAndRests(rawTarget);
    const manualRests = collectRestInputs(prefix);
    const finalRests = manualRests.length > 0 ? manualRests : parsed.rests;

    if (prefix === 'single') {
        if (!draft.touched) {
            draft.targets = Array(getProgramWeekCount()).fill(parsed.cleanTarget);
            draft.rests = Array.from({ length: getProgramWeekCount() }, () => [...finalRests]);
        }
    } else if (prefix === 'edit') {
        if (!draft.touched) {
            draft.targets = [...draft.baseTargets];
            draft.rests = draft.baseRests.map(r => [...r]);

            if (tempEditScope === 'all') {
                draft.targets = Array(draft.baseTargets.length).fill(parsed.cleanTarget);
                draft.rests = Array.from({ length: draft.baseTargets.length }, () => [...finalRests]);
            } else if (tempEditScope === 'from') {
                const startIdx = appState.week === 0 ? 0 : Math.max(0, appState.week - 1);
                for (let i = startIdx; i < draft.targets.length; i++) {
                    draft.targets[i] = parsed.cleanTarget;
                    draft.rests[i] = [...finalRests];
                }
            } else if (appState.week >= 1) {
                const idx = appState.week - 1;
                draft.targets[idx] = parsed.cleanTarget;
                draft.rests[idx] = [...finalRests];
            }
        } else if (appState.week >= 1) {
            const idx = appState.week - 1;
            draft.targets[idx] = parsed.cleanTarget;
            draft.rests[idx] = [...finalRests];
        }
    }

    if (draft.open) renderProgAccordionRows(prefix);
    else updateProgBadge(prefix);
}

export function handleExerciseTargetInput(prefix) {
    renderRestInputs(prefix);
    syncTopInputsToProgDraft(prefix);
}

export function setEditScope(scope) {
    tempEditScope = scope;
    document.querySelectorAll('#edit-ex-scope-group [data-edit-scope]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.editScope === scope);
    });
    const draft = _modalProgDraft.edit;
    if (draft) {
        draft.touched = false;
        syncTopInputsToProgDraft('edit');
    }
}

export function copyProgFromWeekForward(prefix, fromWeek) {
    const draft = _modalProgDraft[prefix];
    if (!draft || fromWeek < 1 || fromWeek > draft.targets.length) return;
    draft.touched = true;
    const srcIdx = fromWeek - 1;
    const parsed = parseTargetAndRests(draft.targets[srcIdx] || '3x10');
    const cleanT = parsed.cleanTarget;
    const srcRests = normalizeRestsForTarget(cleanT, draft.rests[srcIdx]);

    for (let i = srcIdx; i < draft.targets.length; i++) {
        draft.targets[i] = cleanT;
        draft.rests[i] = [...srcRests];
    }
    renderProgAccordionRows(prefix);

    if (prefix === 'edit' && appState.week >= fromWeek) {
        document.getElementById('edit-ex-target').value = cleanT;
        renderRestInputs('edit', srcRests);
    }
}

export function handleProgTargetRowInput(inputEl) {
    const prefix = inputEl.dataset.progPrefix;
    const w = parseInt(inputEl.dataset.progWeek, 10);
    const draft = _modalProgDraft[prefix];
    if (!draft || isNaN(w) || w < 1 || w > draft.targets.length) return;

    draft.touched = true;
    const parsed = parseTargetAndRests(inputEl.value.trim() || '3x10');
    const idx = w - 1;
    draft.targets[idx] = parsed.cleanTarget;

    const existing = draft.rests[idx] || [];
    const blockCount = Math.max(1, parseTargetBlocks(parsed.cleanTarget).length);
    const mergedRests = Array.from({ length: blockCount }, (_, b) =>
        normalizeRestLabel(parsed.rests[b] || existing[b] || '')
    );
    draft.rests[idx] = mergedRests.some(v => v !== '') ? mergedRests : [];

    const restsWrap = document.querySelector(`[data-prog-rests-wrap="${CSS.escape(prefix)}-${w}"]`);
    if (restsWrap) {
        restsWrap.innerHTML = renderProgWeekRestsHtml(prefix, w, draft.targets[idx], draft.rests[idx]);
    }

    if (prefix === 'edit' && appState.week === w) {
        document.getElementById('edit-ex-target').value = draft.targets[idx];
        renderRestInputs('edit', draft.rests[idx]);
    }
    updateProgBadge(prefix);
}

export function handleProgRestRowInput(inputEl) {
    const prefix = inputEl.dataset.progPrefix;
    const w = parseInt(inputEl.dataset.progWeek, 10);
    const restIdx = parseInt(inputEl.dataset.progRestIdx, 10);
    const draft = _modalProgDraft[prefix];
    if (!draft || isNaN(w) || isNaN(restIdx) || w < 1 || w > draft.targets.length) return;

    draft.touched = true;
    const idx = w - 1;
    if (!Array.isArray(draft.rests[idx])) draft.rests[idx] = [];
    draft.rests[idx][restIdx] = normalizeRestLabel(inputEl.value);

    if (prefix === 'edit' && appState.week === w) {
        const topRestInp = document.querySelector(`input[data-rest-prefix="edit"][data-rest-idx="${restIdx}"]`);
        if (topRestInp) topRestInp.value = inputEl.value;
    }
    updateProgBadge(prefix);
}

export function prepareSingleAdd(dayId) {
    tempTargetDayId = dayId;
    document.getElementById('single-ex-name').value = '';
    document.getElementById('single-ex-coach-note').value = '';
    document.getElementById('single-ex-target').value = '';

    _modalProgDraft.single = {
        open: false,
        touched: false,
        targets: Array(getProgramWeekCount()).fill('3x10'),
        rests: Array.from({ length: getProgramWeekCount() }, () => []),
    };

    renderRestInputs('single', []);
    setProgAccordionOpen('single', false);
    updateProgBadge('single');
    hooks.openModal('single-add-modal');
}

export function prepareBulkAdd(dayId) {
    tempTargetDayId = dayId;
    hooks.openModal('bulk-add-modal');
}

export function saveSingleExercise() {
    const name = document.getElementById('single-ex-name').value.trim();
    const coachNote = (document.getElementById('single-ex-coach-note')?.value || '').trim().slice(0, 320);
    const rawTarget = document.getElementById('single-ex-target').value.trim() || '3x10';
    if (!name) return;

    const currentUser = getCurrentUser();
    const day = currentUser?.days.find(d => d.id === tempTargetDayId);
    if (!day) return;

    const draft = _modalProgDraft.single;
    const newEx = { id: 'e_' + Date.now(), name, progression: [] };
    if (coachNote) newEx.coachNote = coachNote;

    if (draft && (draft.open || draft.touched)) {
        applyProgressionAndRestsToExercise(newEx, draft.targets, draft.rests);
    } else {
        const parsed = parseTargetAndRests(rawTarget);
        const manualRests = collectRestInputs('single');
        const finalRests = manualRests.length > 0 ? manualRests : parsed.rests;
        applyProgressionAndRestsToExercise(
            newEx,
            Array(getProgramWeekCount()).fill(parsed.cleanTarget),
            Array.from({ length: getProgramWeekCount() }, () => [...finalRests])
        );
    }

    day.exercises.push(newEx);
    saveData();
    hooks.closeModal('single-add-modal');
    hooks.renderApp();
}

export function saveBulkExercises() {
    const text = document.getElementById('bulk-text').value;
    const lines = text.split('\n').map(l => l.trim()).filter(l => l !== '');
    if (lines.length === 0) return;

    const currentUser = getCurrentUser();
    const day = currentUser?.days.find(d => d.id === tempTargetDayId);
    if (!day) return;
    const baseTs = Date.now();

    lines.forEach((line, index) => {
        const parsed = parseExerciseLine(line);
        day.exercises.push(buildExerciseObjectFromParsed(`e_bulk_${baseTs}_${index}`, parsed));
    });

    document.getElementById('bulk-text').value = '';
    saveData();
    hooks.closeModal('bulk-add-modal');
    hooks.renderApp();
}

export function deleteEx(dayId, exId) {
    if (!confirm('Togliere questo esercizio?')) return;
    const currentUser = getCurrentUser();
    const day = currentUser?.days.find(d => d.id === dayId);
    if (!day) return;
    day.exercises = day.exercises.filter(e => e.id !== exId);
    cleanupExerciseLogs(currentUser.id, dayId, exId);
    saveData();
    hooks.renderApp();
}

export function openEditEx(dayId, exId) {
    const currentUser = getCurrentUser();
    const day = currentUser?.days.find(d => d.id === dayId);
    const ex = day?.exercises.find(e => e.id === exId);
    if (!ex) return;

    tempEditDayId = dayId;
    tempEditExId = exId;
    tempEditScope = 'only';

    const rawTarget = getRawTargetForWeek(ex, appState.week);
    const parsed = parseTargetAndRests(rawTarget);
    const initialRests = getRestsForWeek(ex, appState.week);

    document.getElementById('edit-ex-name').value = ex.name;
    document.getElementById('edit-ex-coach-note').value = ex.coachNote || '';
    document.getElementById('edit-ex-target').value = parsed.cleanTarget;
    document.getElementById('edit-ex-week-label').textContent = appState.week === 0 ? '0 - Prova' : appState.week;

    document.getElementById('edit-scope-only-label').textContent = appState.week === 0 ? 'Solo S0' : `Solo S${appState.week}`;
    document.getElementById('edit-scope-from-label').textContent = appState.week === 0 ? `S0 + S1–S${getProgramWeekCount()}` : `Da S${appState.week} in poi`;
    document.querySelectorAll('#edit-ex-scope-group [data-edit-scope]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.editScope === 'only');
    });

    const baseTargets = [];
    const baseRests = [];
    for (let w = 1; w <= getProgramWeekCount(); w++) {
        baseTargets.push(parseTargetAndRests(getRawTargetForWeek(ex, w)).cleanTarget);
        baseRests.push(getRestsForWeek(ex, w));
    }

    _modalProgDraft.edit = {
        open: false,
        touched: false,
        baseTargets,
        baseRests,
        targets: [...baseTargets],
        rests: baseRests.map(r => [...r]),
    };

    renderRestInputs('edit', initialRests);
    setProgAccordionOpen('edit', false);
    updateProgBadge('edit');
    hooks.openModal('edit-ex-modal');
}

export function saveEditEx() {
    const newName = document.getElementById('edit-ex-name').value.trim();
    const rawTarget = document.getElementById('edit-ex-target').value.trim() || '3x10';
    if (!newName) return;

    const currentUser = getCurrentUser();
    const day = currentUser?.days.find(d => d.id === tempEditDayId);
    const ex = day?.exercises.find(e => e.id === tempEditExId);
    if (!ex) return;

    ex.name = newName;
    const coachNote = (document.getElementById('edit-ex-coach-note')?.value || '').trim().slice(0, 320);
    if (coachNote) ex.coachNote = coachNote;
    else delete ex.coachNote;

    const parsed = parseTargetAndRests(rawTarget);
    const manualRests = collectRestInputs('edit');
    const finalRests = manualRests.length > 0 ? manualRests : parsed.rests;
    const draft = _modalProgDraft.edit;

    if (draft && (draft.open || draft.touched)) {
        const opts = {};
        if (appState.week === 0) {
            opts.week0Target = parsed.cleanTarget;
            opts.week0Rests = finalRests;
        }
        applyProgressionAndRestsToExercise(ex, draft.targets, draft.rests, opts);
    } else {
        const weekCount = draft ? draft.baseTargets.length : getProgramWeekCount();
        const targets = draft ? [...draft.baseTargets] : Array(weekCount).fill(parsed.cleanTarget);
        const rests = draft ? draft.baseRests.map(r => [...r]) : Array.from({ length: weekCount }, () => []);
        const opts = {};

        if (tempEditScope === 'all') {
            for (let i = 0; i < weekCount; i++) {
                targets[i] = parsed.cleanTarget;
                rests[i] = [...finalRests];
            }
            opts.clearWeek0 = true;
        } else if (tempEditScope === 'from') {
            const startIdx = appState.week === 0 ? 0 : Math.max(0, appState.week - 1);
            for (let i = startIdx; i < weekCount; i++) {
                targets[i] = parsed.cleanTarget;
                rests[i] = [...finalRests];
            }
            if (appState.week === 0) opts.clearWeek0 = true;
        } else {
            if (appState.week === 0) {
                opts.week0Target = parsed.cleanTarget;
                opts.week0Rests = finalRests;
            } else {
                const idx = Math.max(0, appState.week - 1);
                targets[idx] = parsed.cleanTarget;
                rests[idx] = [...finalRests];
            }
        }

        applyProgressionAndRestsToExercise(ex, targets, rests, opts);
    }

    saveData();
    hooks.closeModal('edit-ex-modal');
    hooks.renderApp();
}

// ============================================================
//  LOGS, PER-BLOCK TOGGLE, PESI, NOTE & SETTIMANE
// ============================================================
export function toggleDone(logKey, isChecked, blockCount = 1) {
    if (!appState.logs[logKey]) appState.logs[logKey] = { weights: [] };
    const count = Math.max(1, Number(blockCount) || 1);

    appState.logs[logKey].done = !!isChecked;
    appState.logs[logKey].blocksDone = Array(count).fill(!!isChecked);
    _justLitBlockKey = null;

    if (isChecked) {
        _justCompletedLogKey = logKey;
        if (navigator.vibrate) navigator.vibrate(18);
    } else {
        _justCompletedLogKey = null;
    }

    saveData();
    hooks.renderApp();
    _justCompletedLogKey = null;

    if (isChecked) {
        if (_justCompletedClearTimer) clearTimeout(_justCompletedClearTimer);
        _justCompletedClearTimer = setTimeout(() => {
            const card = document.querySelector(`[data-ex-card-key="${CSS.escape(logKey)}"]`);
            if (card) card.classList.remove('just-completed');
            _justCompletedClearTimer = null;
        }, 900);
    }
}

export function toggleBlockDone(logKey, blockIndex, blockCount = 1) {
    if (!logKey) return;
    if (!appState.logs[logKey]) appState.logs[logKey] = { done: false, weights: [], up: false };

    const count = Math.max(1, Number(blockCount) || 1);
    const nextBlocks = getNormalizedBlocksDone(appState.logs[logKey], count);
    if (blockIndex < 0 || blockIndex >= count) return;

    nextBlocks[blockIndex] = !nextBlocks[blockIndex];
    const allDone = nextBlocks.every(Boolean);

    appState.logs[logKey].blocksDone = nextBlocks;
    appState.logs[logKey].done = allDone;

    const litKey = `${logKey}:${blockIndex}`;
    if (allDone) {
        _justCompletedLogKey = logKey;
        _justLitBlockKey = null;
        if (navigator.vibrate) navigator.vibrate(18);
    } else if (nextBlocks[blockIndex]) {
        _justCompletedLogKey = null;
        _justLitBlockKey = litKey;
        if (navigator.vibrate) navigator.vibrate(10);
    } else {
        _justCompletedLogKey = null;
        _justLitBlockKey = null;
    }

    saveData();
    hooks.renderApp();

    _justCompletedLogKey = null;
    _justLitBlockKey = null;

    if (allDone) {
        if (_justCompletedClearTimer) clearTimeout(_justCompletedClearTimer);
        _justCompletedClearTimer = setTimeout(() => {
            const card = document.querySelector(`[data-ex-card-key="${CSS.escape(logKey)}"]`);
            if (card) card.classList.remove('just-completed');
            _justCompletedClearTimer = null;
        }, 900);
    } else if (nextBlocks[blockIndex]) {
        if (_justLitBlockClearTimer) clearTimeout(_justLitBlockClearTimer);
        _justLitBlockClearTimer = setTimeout(() => {
            const row = document.querySelector(`[data-block-row-key="${CSS.escape(litKey)}"]`);
            if (row) row.classList.remove('just-lit');
            _justLitBlockClearTimer = null;
        }, 620);
    }
}

function refreshBlockSetsDom(logKey, blockIndex, setCount) {
    const blockKey = `${logKey}:${blockIndex}`;
    const esc = CSS.escape(blockKey);
    const log = appState.logs[logKey];
    const parentVal = log?.weights?.[blockIndex] ?? '';
    const hasCustom = hasCustomBlockSetWeights(log, blockIndex, setCount, parentVal);
    const setVals = getBlockSetWeights(log, blockIndex, setCount, parentVal);

    const parentPill = document.querySelector(`[data-weight-pill-for="${esc}"]`);
    if (parentPill) parentPill.classList.toggle('has-custom-sets', hasCustom);

    const toggleBtn = document.querySelector(`[data-sets-toggle-for="${esc}"]`);
    if (toggleBtn) {
        toggleBtn.classList.toggle('has-custom-sets', hasCustom);
        toggleBtn.title = hasCustom ? 'Carichi personalizzati per serie' : `Espandi le ${setCount} serie`;
    }

    const panel = document.querySelector(`[data-sets-panel-for="${esc}"]`);
    if (panel) panel.classList.toggle('has-custom-sets', hasCustom);

    const resetBtn = document.querySelector(`[data-sets-reset-for="${esc}"]`);
    if (resetBtn) resetBtn.classList.toggle('hidden', !hasCustom);

    for (let sIdx = 0; sIdx < setCount; sIdx++) {
        const sVal = setVals[sIdx] ?? '';
        const isMod = !areWeightsEqual(sVal, parentVal);
        const row = document.querySelector(`[data-set-row-for="${esc}"][data-set-index="${sIdx}"]`);
        if (row) {
            row.classList.toggle('is-modified', isMod);
            row.querySelector('.weight-pill')?.classList.toggle('is-sub-modified', isMod);
        }
        const deltaEl = document.querySelector(`[data-set-delta-for="${CSS.escape(`${blockKey}:${sIdx}`)}"]`);
        if (deltaEl) {
            const deltaTxt = formatSetDeltaBadge(sVal, parentVal);
            deltaEl.textContent = deltaTxt;
            deltaEl.classList.toggle('hidden', !deltaTxt);
        }
    }
}

function applyWeightValueInMemory(logKey, value, index, setCount = 1) {
    if (!appState.logs[logKey]) appState.logs[logKey] = { done: false, weights: [], up: false };
    if (!Array.isArray(appState.logs[logKey].weights)) appState.logs[logKey].weights = [];
    const prevVal = appState.logs[logKey].weights[index] ?? '';
    const nextVal = String(value ?? '');
    const changed = String(prevVal) !== nextVal;

    appState.logs[logKey].weights[index] = nextVal;
    if (appState.logs[logKey].carried && changed) {
        appState.logs[logKey].carried = false;
        const badge = document.querySelector(`[data-carried-for="${CSS.escape(logKey)}"]`);
        if (badge) badge.remove();
    }

    // Se l'utente modifica il carico padre, riallinea tutte le sub-serie a questo valore
    if (changed && setCount >= 2) {
        if (appState.logs[logKey].setWeights) {
            delete appState.logs[logKey].setWeights[String(index)];
            if (Object.keys(appState.logs[logKey].setWeights).length === 0) {
                delete appState.logs[logKey].setWeights;
            }
        }
        const blockKey = `${logKey}:${index}`;
        document.querySelectorAll(`input[data-set-weight-input="1"][data-block-key="${CSS.escape(blockKey)}"]`)
            .forEach(inp => { inp.value = nextVal; });
        refreshBlockSetsDom(logKey, index, setCount);
    }

    return changed;
}

export function handleWeightInputDebounced(inputEl) {
    const logKey = inputEl.dataset.logKey;
    const index = parseInt(inputEl.dataset.blockIndex, 10);
    const setCount = parseInt(inputEl.dataset.setCount, 10) || 1;
    if (!logKey || isNaN(index)) return;

    applyWeightValueInMemory(logKey, inputEl.value, index, setCount);
    _hasPendingWeightInput = true;

    if (_weightInputDebounceTimer) clearTimeout(_weightInputDebounceTimer);
    _weightInputDebounceTimer = setTimeout(() => {
        _weightInputDebounceTimer = null;
        _hasPendingWeightInput = false;
        saveData();
    }, WEIGHT_INPUT_DEBOUNCE_MS);
}

export function commitWeightInput(inputEl) {
    const logKey = inputEl.dataset.logKey;
    const index = parseInt(inputEl.dataset.blockIndex, 10);
    const setCount = parseInt(inputEl.dataset.setCount, 10) || 1;
    if (!logKey || isNaN(index)) return;

    const changed = applyWeightValueInMemory(logKey, inputEl.value, index, setCount);
    if (_weightInputDebounceTimer) {
        clearTimeout(_weightInputDebounceTimer);
        _weightInputDebounceTimer = null;
    }
    if (changed || _hasPendingWeightInput) {
        _hasPendingWeightInput = false;
        saveData();
    }
}

export function toggleBlockSets(logKey, blockIndex, setCount = 2) {
    if (!logKey || isNaN(blockIndex) || setCount < 2) return;
    const blockKey = `${logKey}:${blockIndex}`;
    const esc = CSS.escape(blockKey);
    const drawer = document.querySelector(`[data-sets-drawer-for="${esc}"]`);
    const btn = document.querySelector(`[data-sets-toggle-for="${esc}"]`);
    const willOpen = !uiRuntime.openSetKeys.has(blockKey);

    if (willOpen) uiRuntime.openSetKeys.add(blockKey);
    else uiRuntime.openSetKeys.delete(blockKey);

    if (drawer) drawer.classList.toggle('open', willOpen);
    if (btn) {
        btn.classList.toggle('is-open', willOpen);
        btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }
}

function applySetWeightValueInMemory(logKey, blockIndex, setIndex, setCount, rawValue) {
    if (!appState.logs[logKey]) appState.logs[logKey] = { done: false, weights: [], up: false };
    const log = appState.logs[logKey];
    if (!Array.isArray(log.weights)) log.weights = [];

    const nextVal = String(rawValue ?? '');
    let parentVal = log.weights[blockIndex] ?? '';

    const currentSets = getBlockSetWeights(log, blockIndex, setCount, parentVal);
    const prevVal = currentSets[setIndex] ?? '';
    const changed = String(prevVal) !== nextVal;

    currentSets[setIndex] = nextVal;

    // Se il carico padre era vuoto e viene inserito un carico nella prima serie compilata, imposta quello come padre (mai media)
    if (String(parentVal).trim() === '' && nextVal.trim() !== '') {
        parentVal = nextVal;
        log.weights[blockIndex] = parentVal;
        const parentInput = document.querySelector(
            `input[data-weight-input="1"][data-log-key="${CSS.escape(logKey)}"][data-block-index="${blockIndex}"]`
        );
        if (parentInput) parentInput.value = parentVal;
    }

    // Se tutte le serie hanno lo stesso identico carico non vuoto, riallinea il padre e toglie il glow
    const firstNonEmpty = currentSets[0];
    const allIdentical = firstNonEmpty.trim() !== '' && currentSets.every(v => areWeightsEqual(v, firstNonEmpty));

    if (allIdentical) {
        if (!areWeightsEqual(parentVal, firstNonEmpty)) {
            log.weights[blockIndex] = firstNonEmpty;
            const parentInput = document.querySelector(
                `input[data-weight-input="1"][data-log-key="${CSS.escape(logKey)}"][data-block-index="${blockIndex}"]`
            );
            if (parentInput) parentInput.value = firstNonEmpty;
        }
        if (log.setWeights) {
            delete log.setWeights[String(blockIndex)];
            if (Object.keys(log.setWeights).length === 0) delete log.setWeights;
        }
    } else if (currentSets.every(v => areWeightsEqual(v, parentVal))) {
        if (log.setWeights) {
            delete log.setWeights[String(blockIndex)];
            if (Object.keys(log.setWeights).length === 0) delete log.setWeights;
        }
    } else {
        if (!log.setWeights || typeof log.setWeights !== 'object') log.setWeights = {};
        log.setWeights[String(blockIndex)] = currentSets;
    }

    if (log.carried && changed) {
        log.carried = false;
        const badge = document.querySelector(`[data-carried-for="${CSS.escape(logKey)}"]`);
        if (badge) badge.remove();
    }

    refreshBlockSetsDom(logKey, blockIndex, setCount);
    return changed;
}

export function handleSetWeightInputDebounced(inputEl) {
    const logKey = inputEl.dataset.logKey;
    const blockIndex = parseInt(inputEl.dataset.blockIndex, 10);
    const setIndex = parseInt(inputEl.dataset.setIndex, 10);
    const setCount = parseInt(inputEl.dataset.setCount, 10) || 2;
    if (!logKey || isNaN(blockIndex) || isNaN(setIndex)) return;

    applySetWeightValueInMemory(logKey, blockIndex, setIndex, setCount, inputEl.value);
    _hasPendingSetWeightInput = true;

    if (_setWeightInputDebounceTimer) clearTimeout(_setWeightInputDebounceTimer);
    _setWeightInputDebounceTimer = setTimeout(() => {
        _setWeightInputDebounceTimer = null;
        _hasPendingSetWeightInput = false;
        saveData();
    }, WEIGHT_INPUT_DEBOUNCE_MS);
}

export function commitSetWeightInput(inputEl) {
    const logKey = inputEl.dataset.logKey;
    const blockIndex = parseInt(inputEl.dataset.blockIndex, 10);
    const setIndex = parseInt(inputEl.dataset.setIndex, 10);
    const setCount = parseInt(inputEl.dataset.setCount, 10) || 2;
    if (!logKey || isNaN(blockIndex) || isNaN(setIndex)) return;

    const changed = applySetWeightValueInMemory(logKey, blockIndex, setIndex, setCount, inputEl.value);
    if (_setWeightInputDebounceTimer) {
        clearTimeout(_setWeightInputDebounceTimer);
        _setWeightInputDebounceTimer = null;
    }
    if (changed || _hasPendingSetWeightInput) {
        _hasPendingSetWeightInput = false;
        saveData();
    }
}

export function resetBlockSetWeights(logKey, blockIndex, setCount = 2) {
    if (!logKey || isNaN(blockIndex)) return;
    if (_setWeightInputDebounceTimer) {
        clearTimeout(_setWeightInputDebounceTimer);
        _setWeightInputDebounceTimer = null;
    }
    _hasPendingSetWeightInput = false;

    const log = appState.logs[logKey];
    const parentVal = log?.weights?.[blockIndex] ?? '';
    if (log?.setWeights) {
        delete log.setWeights[String(blockIndex)];
        if (Object.keys(log.setWeights).length === 0) delete log.setWeights;
    }

    const blockKey = `${logKey}:${blockIndex}`;
    document.querySelectorAll(`input[data-set-weight-input="1"][data-block-key="${CSS.escape(blockKey)}"]`)
        .forEach(inp => { inp.value = parentVal; });

    refreshBlockSetsDom(logKey, blockIndex, setCount);
    saveData();
}

export function toggleExerciseNote(logKey) {
    if (!logKey) return;
    const esc = CSS.escape(logKey);
    const drawer = document.querySelector(`[data-note-drawer-for="${esc}"]`);
    const btn = document.querySelector(`[data-note-btn-for="${esc}"]`);
    const willOpen = !uiRuntime.openNoteKeys.has(logKey);

    if (willOpen) uiRuntime.openNoteKeys.add(logKey);
    else uiRuntime.openNoteKeys.delete(logKey);

    if (drawer) drawer.classList.toggle('open', willOpen);
    if (btn) {
        btn.classList.toggle('active', willOpen);
        btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }

    if (willOpen && drawer) {
        const ta = drawer.querySelector('textarea[data-note-input="1"]');
        if (ta) {
            setTimeout(() => {
                ta.focus();
                ta.setSelectionRange(ta.value.length, ta.value.length);
            }, 60);
        }
    }
}

function applyNoteValueInMemory(logKey, rawValue) {
    const nextRaw = String(rawValue ?? '').slice(0, 280);
    const trimmed = nextRaw.trim();
    const existingLog = appState.logs[logKey];
    const prevVal = typeof existingLog?.note === 'string' ? existingLog.note : '';

    if (trimmed === '') {
        if (existingLog && Object.prototype.hasOwnProperty.call(existingLog, 'note')) {
            delete existingLog.note;
        }
    } else {
        if (!appState.logs[logKey]) appState.logs[logKey] = { done: false, weights: [], up: false };
        appState.logs[logKey].note = nextRaw;
    }

    const esc = CSS.escape(logKey);
    const hasNote = trimmed.length > 0;
    const btn = document.querySelector(`[data-note-btn-for="${esc}"]`);
    if (btn) btn.classList.toggle('has-note', hasNote);
    const clearBtn = document.querySelector(`[data-note-clear-for="${esc}"]`);
    if (clearBtn) clearBtn.classList.toggle('hidden', !hasNote);

    return prevVal !== (trimmed === '' ? '' : nextRaw);
}

export function handleNoteInputDebounced(textareaEl) {
    const logKey = textareaEl.dataset.logKey;
    if (!logKey) return;

    applyNoteValueInMemory(logKey, textareaEl.value);
    _hasPendingNoteInput = true;

    if (_noteInputDebounceTimer) clearTimeout(_noteInputDebounceTimer);
    _noteInputDebounceTimer = setTimeout(() => {
        _noteInputDebounceTimer = null;
        _hasPendingNoteInput = false;
        saveData();
    }, WEIGHT_INPUT_DEBOUNCE_MS);
}

export function commitNoteInput(textareaEl) {
    const logKey = textareaEl.dataset.logKey;
    if (!logKey) return;

    const trimmed = String(textareaEl.value ?? '').trim().slice(0, 280);
    if (textareaEl.value !== trimmed) textareaEl.value = trimmed;

    const changed = applyNoteValueInMemory(logKey, trimmed);
    if (_noteInputDebounceTimer) {
        clearTimeout(_noteInputDebounceTimer);
        _noteInputDebounceTimer = null;
    }
    if (changed || _hasPendingNoteInput) {
        _hasPendingNoteInput = false;
        saveData();
    }
}

export function clearExerciseNote(logKey) {
    if (!logKey) return;
    if (_noteInputDebounceTimer) {
        clearTimeout(_noteInputDebounceTimer);
        _noteInputDebounceTimer = null;
    }
    _hasPendingNoteInput = false;

    const changed = applyNoteValueInMemory(logKey, '');
    const esc = CSS.escape(logKey);
    const drawer = document.querySelector(`[data-note-drawer-for="${esc}"]`);
    const ta = drawer?.querySelector('textarea[data-note-input="1"]');
    if (ta) ta.value = '';

    uiRuntime.openNoteKeys.delete(logKey);
    if (drawer) drawer.classList.remove('open');
    const btn = document.querySelector(`[data-note-btn-for="${esc}"]`);
    if (btn) {
        btn.classList.remove('active', 'has-note');
        btn.setAttribute('aria-expanded', 'false');
    }

    if (changed) saveData();
}

export function toggleUpFlag(logKey) {
    if (!appState.logs[logKey]) appState.logs[logKey] = { weights: [] };
    appState.logs[logKey].up = !appState.logs[logKey].up;
    saveData();
    hooks.renderApp();
}

export function changeWeek(delta) {
    const newWeek = appState.week + delta;
    if (newWeek >= 0 && newWeek <= getProgramWeekCount()) {
        uiRuntime.openNoteKeys.clear();
        uiRuntime.openSetKeys.clear();
        appState.week = newWeek;
        saveData();
        hooks.renderApp();
    }
}

export function jumpToWeek(weekNum) {
    if (weekNum >= 0 && weekNum <= getProgramWeekCount()) {
        uiRuntime.openNoteKeys.clear();
        uiRuntime.openSetKeys.clear();
        appState.week = weekNum;
        saveData();
        hooks.renderApp();
    }
}

// ============================================================
//  SEGNALAZIONE ESERCIZIO NON GRADITO (FACCINA TRISTE -> PT)
// ============================================================
export function openDislikeModal(dayId, exId) {
    const currentUser = getCurrentUser();
    const day = currentUser?.days.find(d => d.id === dayId);
    const ex = day?.exercises.find(e => e.id === exId);
    if (!currentUser || !day || !ex) return;

    const feedbackKey = `${currentUser.id}_${day.id}_${ex.id}`;
    const existing = appState.dislikes?.[feedbackKey] || null;

    tempDislikeTarget = {
        feedbackKey,
        planId: currentUser.id,
        dayId: day.id,
        dayName: day.name || '',
        exerciseId: ex.id,
        exerciseName: ex.name || 'Esercizio',
    };

    const nameEl = document.getElementById('dislike-ex-name');
    const reasonEl = document.getElementById('dislike-ex-reason');
    const removeBtn = document.getElementById('dislike-ex-remove-btn');

    if (nameEl) nameEl.textContent = ex.name;
    if (reasonEl) reasonEl.value = existing?.reason || '';
    if (removeBtn) removeBtn.classList.toggle('hidden', !existing);

    hooks.openModal('dislike-ex-modal');
    setTimeout(() => reasonEl?.focus(), 70);
}

export function saveDislikeFeedback() {
    if (!tempDislikeTarget) return;
    const reasonEl = document.getElementById('dislike-ex-reason');
    const reason = String(reasonEl?.value || '').trim().slice(0, 400);
    if (!reason) {
        alert('Scrivi brevemente perché questo esercizio non ti piace.');
        reasonEl?.focus();
        return;
    }

    if (!appState.dislikes || typeof appState.dislikes !== 'object') {
        appState.dislikes = {};
    }

    appState.dislikes[tempDislikeTarget.feedbackKey] = {
        planId: tempDislikeTarget.planId,
        dayId: tempDislikeTarget.dayId,
        dayName: tempDislikeTarget.dayName,
        exerciseId: tempDislikeTarget.exerciseId,
        exerciseName: tempDislikeTarget.exerciseName,
        reason,
        updatedAt: Date.now(),
    };

    saveData({ immediate: true });
    hooks.closeModal('dislike-ex-modal');
    tempDislikeTarget = null;
    hooks.renderApp();
}

export function removeDislikeFeedback() {
    if (!tempDislikeTarget) return;
    if (appState.dislikes) {
        delete appState.dislikes[tempDislikeTarget.feedbackKey];
    }
    saveData({ immediate: true });
    hooks.closeModal('dislike-ex-modal');
    tempDislikeTarget = null;
    hooks.renderApp();
}