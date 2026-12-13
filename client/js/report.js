/* ====================================================================
   AVANGUARD WORKOUT v3.1 — REPORT MARKDOWN & CALCOLATORE 1RM / WARMUP
   ==================================================================== */

import { UI_SVG } from './config.js';
import { appState, uiRuntime, hooks, getProgramWeekCount, getCurrentUser } from './state.js';
import {
    parseTargetBlocks,
    parseTargetAndRests,
    getRawTargetForWeek,
    getRestsForWeek,
    hasExerciseWeeklyProgression,
    summarizeWeeklyProgression,
    buildWeekWeightEntry,
    getExerciseReportData,
} from './parser.js';

export function renderReportView() {
    const currentUser = getCurrentUser();
    const selector = document.getElementById('export-day-selector');

    if (!currentUser || !currentUser.days || currentUser.days.length === 0) {
        if (selector) selector.innerHTML = '<option value="">— Nessun giorno —</option>';
        uiRuntime.currentExportText = '';
    } else if (selector) {
        const prevVal = selector.value;
        selector.innerHTML = '';

        const allOpt = document.createElement('option');
        allOpt.value = '__ALL__';
        allOpt.textContent = 'Tutta la scheda (tutti i giorni)';
        selector.appendChild(allOpt);

        currentUser.days.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d.id;
            opt.textContent = d.name;
            selector.appendChild(opt);
        });

        if (prevVal && Array.from(selector.options).some(o => o.value === prevVal)) {
            selector.value = prevVal;
        } else if (uiRuntime.activeDayId && currentUser.days.some(d => d.id === uiRuntime.activeDayId)) {
            selector.value = uiRuntime.activeDayId;
        } else {
            selector.value = '__ALL__';
        }

        generateReport();
    }

    populateCalcExerciseSelector();
    updateLoadCalculator();
}

export function generateReport() {
    const selected = document.getElementById('export-day-selector')?.value;
    const currentUser = getCurrentUser();
    if (!currentUser || !selected) return;

    const daysToExport = selected === '__ALL__'
        ? currentUser.days
        : currentUser.days.filter(d => d.id === selected);

    const activeWeekLabel = appState.week === 0 ? 'S0 (Prova)' : `S${appState.week}`;
    let md = `# Report Carichi — ${selected === '__ALL__' ? 'Scheda Completa' : daysToExport[0]?.name}\n`;
    md += `Profilo: ${currentUser.name} · Settimana corrente: ${activeWeekLabel}\n\n`;

    daysToExport.forEach(day => {
        if (daysToExport.length > 1) md += `## ${day.name}\n\n`;

        day.exercises.forEach(ex => {
            const rawTarget = getRawTargetForWeek(ex, appState.week);
            const parsed = parseTargetAndRests(rawTarget);
            const rests = getRestsForWeek(ex, appState.week);
            const restNote = rests.filter(Boolean).length ? ` | Rec: ${rests.filter(Boolean).join(' / ')}` : '';

            md += `### ${ex.name}\n`;
            if (hasExerciseWeeklyProgression(ex)) {
                const planStr = summarizeWeeklyProgression(ex).map(g => `${g.label}: ${g.text}`).join(' | ');
                md += `Target (${activeWeekLabel}): ${parsed.cleanTarget}${restNote}\n`;
                md += `Schema S1-S${getProgramWeekCount()}: ${planStr}\n`;
            } else {
                md += `Target: ${parsed.cleanTarget}${restNote}\n`;
            }

            const reportData = getExerciseReportData(currentUser.id, day.id, ex);
            if (reportData.week0 && reportData.week0.hasAny) {
                md += `Prova (S0): ${reportData.week0.text}kg\n`;
            }

            const weightsStr = reportData.weeks.map(item => {
                if (!item.hasAny) return `S${item.week}: -`;
                const details = (item.setBreakdown || []).filter(Boolean);
                const detailTag = details.length ? ` [${details.join(' + ')}]` : '';
                return `S${item.week}: ${item.text}kg${detailTag}`;
            });

            md += `Progressione: ${weightsStr.join(' -> ')}\n`;
            md += `Trend: ${reportData.trend.mdLabel}\n\n`;
        });
    });

    uiRuntime.currentExportText = md;
}

export function copyExport() {
    if (!uiRuntime.currentExportText) return;
    navigator.clipboard.writeText(uiRuntime.currentExportText).then(() => {
        const btn = document.getElementById('copy-export-btn');
        if (!btn) return;
        const original = btn.innerHTML;
        btn.innerHTML = `${UI_SVG.check} Copiato!`;
        hooks.showToast('Report copiato negli appunti!', 'ok');
        setTimeout(() => { btn.innerHTML = original; }, 1500);
    });
}

function formatCalcKg(val) {
    const rounded = Math.round(val * 4) / 4;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function getLatestExerciseWeightAndReps(userId, dayId, ex) {
    const maxW = getProgramWeekCount();
    const order = [appState.week];
    for (let w = maxW; w >= 0; w--) {
        if (w !== appState.week) order.push(w);
    }

    let foundWeight = null;
    let foundWeek = null;

    for (const w of order) {
        const entry = buildWeekWeightEntry(userId, dayId, ex, w);
        const firstNum = entry.nums.find(n => n !== null && n > 0);
        if (firstNum !== undefined) {
            foundWeight = firstNum;
            foundWeek = w;
            break;
        }
    }

    const refWeek = foundWeek !== null ? foundWeek : appState.week;
    const rawTarget = getRawTargetForWeek(ex, refWeek);
    const cleanTarget = parseTargetAndRests(rawTarget).cleanTarget;
    const firstBlock = parseTargetBlocks(cleanTarget)[0] || cleanTarget;
    const repMatch = firstBlock.match(/\d+\s*[x×]\s*(\d+)/i);
    const reps = repMatch ? parseInt(repMatch[1], 10) : 6;

    return {
        weight: foundWeight,
        reps: Number.isFinite(reps) && reps > 0 ? reps : 6,
        week: foundWeek,
        blockLabel: firstBlock,
    };
}

function populateCalcExerciseSelector() {
    const sel = document.getElementById('calc-ex-selector');
    if (!sel) return;

    const currentUser = getCurrentUser();
    const prevVal = sel.value;

    sel.innerHTML = '<option value="">Inserimento manuale</option>';
    if (!currentUser || !Array.isArray(currentUser.days) || currentUser.days.length === 0) {
        const hintEl = document.getElementById('calc-ex-hint');
        if (hintEl) hintEl.textContent = '';
        return;
    }

    let firstLoggedVal = '';
    currentUser.days.forEach(day => {
        if (!day.exercises || day.exercises.length === 0) return;
        const group = document.createElement('optgroup');
        group.label = day.name;

        day.exercises.forEach(ex => {
            const val = `${day.id}:::${ex.id}`;
            const latest = getLatestExerciseWeightAndReps(currentUser.id, day.id, ex);
            if (!firstLoggedVal && latest.weight !== null) firstLoggedVal = val;

            const opt = document.createElement('option');
            opt.value = val;
            opt.textContent = latest.weight !== null
                ? `${ex.name} (${formatCalcKg(latest.weight)} kg)`
                : ex.name;
            group.appendChild(opt);
        });

        sel.appendChild(group);
    });

    const hasPrev = prevVal && Array.from(sel.options).some(o => o.value === prevVal);
    if (hasPrev) {
        sel.value = prevVal;
    } else if (firstLoggedVal && !document.getElementById('calc-weight-input')?.value) {
        sel.value = firstLoggedVal;
        onCalcExerciseChange();
    }
}

export function onCalcExerciseChange() {
    const sel = document.getElementById('calc-ex-selector');
    const weightInput = document.getElementById('calc-weight-input');
    const repsInput = document.getElementById('calc-reps-input');
    const hintEl = document.getElementById('calc-ex-hint');
    if (!sel || !weightInput || !repsInput) return;

    const val = sel.value;
    if (!val) {
        if (hintEl) hintEl.textContent = 'Modalità manuale';
        updateLoadCalculator();
        return;
    }

    const [dayId, exId] = val.split(':::');
    const currentUser = getCurrentUser();
    const day = currentUser?.days.find(d => d.id === dayId);
    const ex = day?.exercises.find(e => e.id === exId);
    if (!ex) return;

    const latest = getLatestExerciseWeightAndReps(currentUser.id, day.id, ex);
    weightInput.value = latest.weight !== null ? String(latest.weight) : '';
    repsInput.value = String(latest.reps);

    if (hintEl) {
        hintEl.textContent = latest.week !== null
            ? `S${latest.week} · ${latest.blockLabel}`
            : `Target: ${latest.blockLabel}`;
    }

    updateLoadCalculator();
}

export function setCalcMode(mode) {
    uiRuntime.calcMode = mode === 'warmup' ? 'warmup' : '1rm';
    const isWarmup = uiRuntime.calcMode === 'warmup';

    const tab1rm = document.getElementById('calc-tab-1rm');
    const tabWarmup = document.getElementById('calc-tab-warmup');
    const repsWrap = document.getElementById('calc-reps-wrap');
    const inputsGrid = document.getElementById('calc-inputs-grid');
    const weightLabel = document.getElementById('calc-weight-label');

    if (tab1rm) {
        tab1rm.classList.toggle('active', !isWarmup);
        tab1rm.setAttribute('aria-selected', isWarmup ? 'false' : 'true');
    }
    if (tabWarmup) {
        tabWarmup.classList.toggle('active', isWarmup);
        tabWarmup.setAttribute('aria-selected', isWarmup ? 'true' : 'false');
    }
    if (repsWrap) repsWrap.classList.toggle('hidden', isWarmup);
    if (inputsGrid) {
        inputsGrid.classList.toggle('grid-cols-2', !isWarmup);
        inputsGrid.classList.toggle('grid-cols-1', isWarmup);
    }
    if (weightLabel) {
        weightLabel.textContent = isWarmup ? 'Carico allenante (kg)' : 'Carico usato (kg)';
    }

    updateLoadCalculator();
}

export function updateLoadCalculator() {
    const output = document.getElementById('calc-output');
    const weightRaw = document.getElementById('calc-weight-input')?.value;
    const repsRaw = document.getElementById('calc-reps-input')?.value;
    if (!output) return;

    const weight = parseFloat(String(weightRaw || '').replace(',', '.'));
    if (!Number.isFinite(weight) || weight <= 0) {
        output.innerHTML = `
            <div class="calc-empty">
                Seleziona un esercizio o inserisci un carico in kg per calcolare ${
                    uiRuntime.calcMode === '1rm' ? 'il massimale stimato.' : 'la scaletta progressiva consigliata.'
                }
            </div>
        `;
        return;
    }

    if (uiRuntime.calcMode === '1rm') {
        const reps = Math.max(1, Math.min(30, parseInt(repsRaw, 10) || 1));
        const est1RM = reps === 1 ? weight : weight * (1 + reps / 30);

        const rows = [
            { pct: 95, title: 'Forza massima',      reps: '2 rip' },
            { pct: 90, title: 'Forza sub-max',      reps: '3–4 rip' },
            { pct: 85, title: 'Forza / Ipertrofia', reps: '5–6 rip' },
            { pct: 80, title: 'Ipertrofia',         reps: '7–8 rip' },
            { pct: 75, title: 'Volume',             reps: '9–10 rip' },
            { pct: 70, title: 'Resistenza / Pump',  reps: '11–12 rip' },
        ];

        output.innerHTML = `
            <div class="calc-hero">
                <div>
                    <div class="calc-hero-label">Massimale Stimato (1RM)</div>
                    <div class="calc-hero-sub">Formula Epley · ${formatCalcKg(weight)} kg × ${reps} rip</div>
                </div>
                <div class="calc-hero-val tabular-nums">${formatCalcKg(est1RM)} <span>kg</span></div>
            </div>
            <div class="calc-list">
                ${rows.map((r, idx) => `
                    <div class="calc-row ${idx === 0 ? 'is-peak' : ''}">
                        <span class="calc-row-bar" style="width: ${r.pct}%;" aria-hidden="true"></span>
                        <div class="calc-row-inner">
                            <span class="calc-pct-pill tabular-nums">${r.pct}%</span>
                            <div class="calc-row-info">
                                <span class="calc-row-title">${r.title}</span>
                                <span class="calc-reps-badge tabular-nums">${r.reps}</span>
                            </div>
                            <span class="calc-row-kg tabular-nums">${formatCalcKg(est1RM * (r.pct / 100))} <small>kg</small></span>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    } else {
        const steps = [
            { pct: 50, title: 'Riscaldamento',        reps: '8 rip' },
            { pct: 60, title: 'Attivazione',          reps: '6 rip' },
            { pct: 70, title: 'Avvicinamento',        reps: '4–5 rip' },
            { pct: 80, title: 'Carico medio',         reps: '3 rip' },
            { pct: 85, title: 'Prep. carico',         reps: '2 rip' },
            { pct: 90, title: 'Ultimo avvicinamento', reps: '1–2 rip' },
        ];

        output.innerHTML = `
            <div class="calc-hero">
                <div>
                    <div class="calc-hero-label">Carico Allenante (100%)</div>
                    <div class="calc-hero-sub">Scaletta progressiva consigliata</div>
                </div>
                <div class="calc-hero-val tabular-nums">${formatCalcKg(weight)} <span>kg</span></div>
            </div>
            <div class="calc-list">
                ${steps.map((s, idx) => `
                    <div class="calc-row ${idx === steps.length - 1 ? 'is-peak' : ''}">
                        <span class="calc-row-bar" style="width: ${s.pct}%;" aria-hidden="true"></span>
                        <div class="calc-row-inner">
                            <span class="calc-pct-pill tabular-nums">${s.pct}%</span>
                            <div class="calc-row-info">
                                <span class="calc-row-title">${s.title}</span>
                                <span class="calc-reps-badge tabular-nums">${s.reps}</span>
                            </div>
                            <span class="calc-row-kg tabular-nums">${formatCalcKg(weight * (s.pct / 100))} <small>kg</small></span>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    }
}