/* ====================================================================
   AVANGUARD WORKOUT v3.1 — PARSER BLOCCHI, RECUPERI, S0-S12 & REPORT
   ==================================================================== */

import { MIN_PROGRAM_WEEKS, detectDayIcon } from './config.js';
import { appState, getProgramWeekCount } from './state.js';

export function normalizeRestLabel(str) {
    return String(str || '').trim().replace(/’/g, "'").replace(/\s+/g, '');
}

export function parseTargetBlocks(targetText) {
    if (!targetText) return ['3x10'];
    const rawParts = String(targetText).split('+').map(p => p.trim()).filter(p => p !== '');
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

export function getBlockSetCount(blockStr) {
    const m = String(blockStr || '').trim().match(/(?:^|\s)(\d+)\s*[x×]\s*(?:\d|max|amrap)/i);
    if (!m) return 1;
    const n = parseInt(m[1], 10);
    if (!Number.isFinite(n) || n < 2) return 1;
    return Math.min(n, 15);
}

function isIntraSetPauseBlock(block) {
    return /\b(?:rp|rest[\s-]?pause|cluster|myo[\s-]?reps?)\b/i.test(block)
        || /\+\s*\d{1,2}\s*(?:s|sec|")\s*\+/i.test(block);
}

export function parseTargetAndRests(rawTarget) {
    const rawBlocks = parseTargetBlocks(rawTarget || '3x10');
    const cleanBlocks = [];
    const rests = [];

    const parenRegex = /[\(\[]\s*(?:rec\.?\s*|recupero\s*|rest\s*|r\s*)?(\d+(?:[\.,]\d+)?\s*(?:'|’|m(?:in)?|s(?:ec)?|")(?:\s*\d+\s*(?:"|s(?:ec)?)?|\d{2})?|\d+:\d{2})\s*[\)\]]/i;
    const inlineRegex = /\b(?:rec\.?|recupero|rest)\s*:?\s*(\d+(?:[\.,]\d+)?\s*(?:'|’|m(?:in)?|s(?:ec)?|")(?:\s*\d+\s*(?:"|s(?:ec)?)?|\d{2})?|\d+:\d{2})/i;

    rawBlocks.forEach(block => {
        let b = block.trim();
        let rest = '';
        if (!isIntraSetPauseBlock(b)) {
            const mParen = b.match(parenRegex);
            if (mParen) {
                rest = normalizeRestLabel(mParen[1]);
                b = b.replace(mParen[0], '').trim();
            } else {
                const mInline = b.match(inlineRegex);
                if (mInline) {
                    rest = normalizeRestLabel(mInline[1]);
                    b = b.replace(mInline[0], '').trim();
                }
            }
        }
        cleanBlocks.push(b || block.trim());
        rests.push(rest);
    });

    return {
        cleanTarget: cleanBlocks.join(' + '),
        rests: rests.some(r => r !== '') ? rests : [],
    };
}

export function parseRestToSeconds(restStr) {
    const s = String(restStr || '').trim().toLowerCase().replace(/’/g, "'").replace(',', '.');
    if (!s) return 0;
    const colon = s.match(/^(\d+)\s*:\s*(\d{1,2})$/);
    if (colon) return parseInt(colon[1], 10) * 60 + parseInt(colon[2], 10);
    const minSec = s.match(/^(\d+)\s*(?:'|m|min)\s*(\d{1,2})\s*(?:"|s|sec)?$/);
    if (minSec) return parseInt(minSec[1], 10) * 60 + parseInt(minSec[2], 10);
    const minOnly = s.match(/^(\d+(?:\.\d+)?)\s*(?:'|m|min)$/);
    if (minOnly) return Math.round(parseFloat(minOnly[1]) * 60);
    const secOnly = s.match(/^(\d+)\s*(?:"|s|sec)$/);
    if (secOnly) return parseInt(secOnly[1], 10);
    const num = parseFloat(s);
    if (!isNaN(num) && num > 0) return num <= 10 ? Math.round(num * 60) : Math.round(num);
    return 90;
}

export function getRawTargetForWeek(ex, weekNum) {
    if (!ex) return '3x10';
    if (weekNum === 0) {
        if (typeof ex.week0Target === 'string' && ex.week0Target.trim() !== '') {
            return ex.week0Target;
        }
        if (Array.isArray(ex.progression) && ex.progression.length > 0 && ex.progression[0]) {
            return ex.progression[0];
        }
        return '3x10';
    }
    if (!Array.isArray(ex.progression) || ex.progression.length === 0) return '3x10';
    const idx = Math.max(0, weekNum - 1);
    return ex.progression[idx] || ex.progression[ex.progression.length - 1] || '3x10';
}

/** Note del coach per singolo blocco; stessa regola di admin/js/block-notes.js. */
export function getBlockNotesForWeek(ex, weekNum) {
    if (ex?.blockNotesByWeek) return ex.blockNotesByWeek[String(weekNum)] || [];
    return ex?.blockNotes || [];
}

export function getRestsForWeek(ex, weekNum) {
    if (!ex) return [];
    const w = Number.isFinite(weekNum) ? weekNum : 1;
    const rawTarget = getRawTargetForWeek(ex, w);
    const parsed = parseTargetAndRests(rawTarget);
    const blockCount = Math.max(1, parseTargetBlocks(parsed.cleanTarget).length);

    let chosen = null;
    if (Array.isArray(ex.restsByWeek)) {
        const idx = w === 0 ? 0 : Math.min(w - 1, ex.restsByWeek.length - 1);
        if (idx >= 0 && Array.isArray(ex.restsByWeek[idx])) chosen = ex.restsByWeek[idx];
    } else if (ex.restsByWeek && typeof ex.restsByWeek === 'object') {
        const candidates = Object.keys(ex.restsByWeek)
            .map(key => Number(key))
            .filter(key => Number.isInteger(key) && key >= 1 && key <= w)
            .sort((a, b) => b - a);
        const selectedWeek = w === 0
            ? (Array.isArray(ex.restsByWeek['0']) ? 0 : (Array.isArray(ex.restsByWeek['1']) ? 1 : null))
            : candidates.find(key => Array.isArray(ex.restsByWeek[String(key)]));
        if (selectedWeek !== null && selectedWeek !== undefined && Array.isArray(ex.restsByWeek[String(selectedWeek)])) {
            chosen = ex.restsByWeek[String(selectedWeek)];
        }
    }

    if (chosen === null && Array.isArray(ex.rests) && ex.rests.length > 0) {
        chosen = ex.rests;
    }
    if (chosen === null) {
        chosen = parsed.rests;
    }

    return Array.isArray(chosen)
        ? chosen.slice(0, blockCount).map(r => normalizeRestLabel(r))
        : [];
}

export function normalizeRestsForTarget(targetStr, restsArr) {
    const parsed = parseTargetAndRests(targetStr || '3x10');
    const blockCount = Math.max(1, parseTargetBlocks(parsed.cleanTarget).length);
    const src = Array.isArray(restsArr) ? restsArr : [];
    const out = Array.from({ length: blockCount }, (_, i) =>
        normalizeRestLabel(src[i] || parsed.rests[i] || '')
    );
    return out.some(v => v !== '') ? out : [];
}

export function hasWeeklyVariation(targets, rests) {
    if (!Array.isArray(targets) || targets.length < 2) return false;
    const baseT = String(targets[0] || '').trim();
    const baseR = JSON.stringify(rests?.[0] || []);
    for (let i = 1; i < targets.length; i++) {
        if (String(targets[i] || '').trim() !== baseT) return true;
        if (JSON.stringify(rests?.[i] || []) !== baseR) return true;
    }
    return false;
}

export function hasExerciseWeeklyProgression(ex) {
    if (!ex) return false;
    const targets = [];
    const rests = [];
    for (let w = 1; w <= getProgramWeekCount(); w++) {
        targets.push(parseTargetAndRests(getRawTargetForWeek(ex, w)).cleanTarget);
        rests.push(getRestsForWeek(ex, w));
    }
    return hasWeeklyVariation(targets, rests);
}

export function formatTargetWithRests(cleanTarget, restsArr) {
    const blocks = parseTargetBlocks(cleanTarget || '3x10');
    const rests = Array.isArray(restsArr) ? restsArr : [];
    return blocks.map((blk, i) => rests[i] ? `${blk} (${rests[i]})` : blk).join(' + ');
}

export function summarizeWeeklyProgression(exOrParsed) {
    const entries = [];
    for (let w = 1; w <= getProgramWeekCount(); w++) {
        let cleanTarget;
        let rests;
        if (Array.isArray(exOrParsed.progression)) {
            const raw = exOrParsed.progression[w - 1] || exOrParsed.progression[0] || '3x10';
            cleanTarget = parseTargetAndRests(raw).cleanTarget;
            rests = getRestsForWeek(exOrParsed, w);
        } else {
            cleanTarget = exOrParsed.target || '3x10';
            rests = exOrParsed.rests || [];
        }
        const sig = formatTargetWithRests(cleanTarget, rests);
        const last = entries[entries.length - 1];
        if (last && last.sig === sig) {
            last.end = w;
        } else {
            entries.push({ start: w, end: w, sig });
        }
    }
    return entries.map(g => ({
        label: g.start === g.end ? `S${g.start}` : `S${g.start}-${g.end}`,
        text: g.sig,
    }));
}

export function applyProgressionAndRestsToExercise(ex, targets, rests, { week0Target = undefined, week0Rests = undefined, clearWeek0 = false } = {}) {
    const cleanTargets = [];
    const cleanRests = [];
    const weekCount = Math.max(MIN_PROGRAM_WEEKS, getProgramWeekCount(), Array.isArray(targets) ? targets.length : 0);

    for (let i = 0; i < weekCount; i++) {
        const fallbackTarget = cleanTargets[i - 1] || targets?.[0] || '3x10';
        const parsed = parseTargetAndRests(targets?.[i] || fallbackTarget);
        cleanTargets.push(parsed.cleanTarget);
        cleanRests.push(normalizeRestsForTarget(parsed.cleanTarget, rests?.[i] || rests?.[i - 1]));
    }

    ex.progression = cleanTargets;

    if (clearWeek0) {
        delete ex.week0Target;
    } else if (week0Target !== undefined) {
        const parsed0 = parseTargetAndRests(week0Target);
        ex.week0Target = parsed0.cleanTarget;
    }

    let finalW0Rests = null;
    if (!clearWeek0) {
        if (week0Rests !== undefined) {
            const t0 = ex.week0Target || cleanTargets[0];
            finalW0Rests = normalizeRestsForTarget(t0, week0Rests);
        } else if (ex.restsByWeek && !Array.isArray(ex.restsByWeek) && Array.isArray(ex.restsByWeek['0'])) {
            finalW0Rests = ex.restsByWeek['0'];
        }
    }

    const firstSig = JSON.stringify(cleanRests[0]);
    const restsUniform = cleanRests.every(r => JSON.stringify(r) === firstSig) && !finalW0Rests;

    if (restsUniform) {
        delete ex.restsByWeek;
        if (cleanRests[0].length > 0) ex.rests = cleanRests[0];
        else delete ex.rests;
    } else {
        delete ex.rests;
        const map = {};
        if (finalW0Rests && finalW0Rests.length > 0) map['0'] = finalW0Rests;
        for (let i = 0; i < weekCount; i++) {
            if (cleanRests[i].length > 0) map[String(i + 1)] = cleanRests[i];
        }
        if (Object.keys(map).length > 0) ex.restsByWeek = map;
        else delete ex.restsByWeek;
    }
}

export function parseWeeklyProgressionSpec(rawSpec) {
    const segments = String(rawSpec || '').split(/[|;]/).map(s => s.trim()).filter(Boolean);
    if (segments.length === 0) return null;

    const weekSegRegex = /^(?:sett\.?|settimana|s|w)\s*(\d{1,2})(?:\s*[-–—]\s*(?:s|w)?\s*(\d{1,2}))?\s*[:\-]\s*(.+)$/i;
    const matched = [];

    for (const seg of segments) {
        const m = seg.match(weekSegRegex);
        if (!m) return null;
        const start = parseInt(m[1], 10);
        const end = m[2] !== undefined ? parseInt(m[2], 10) : start;
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        if (lo < 0 || hi > getProgramWeekCount()) return null;
        const parsed = parseTargetAndRests(m[3].trim());
        matched.push({ lo, hi, target: parsed.cleanTarget, rests: parsed.rests });
    }

    if (matched.length === 0) return null;

    const weekCount = getProgramWeekCount();
    const targets = Array(weekCount).fill(null);
    const rests = Array(weekCount).fill(null);
    let week0Target = null;
    let week0Rests = null;

    matched.forEach(seg => {
        for (let w = seg.lo; w <= seg.hi; w++) {
            if (w === 0) {
                week0Target = seg.target;
                week0Rests = seg.rests;
            } else if (w >= 1 && w <= weekCount) {
                targets[w - 1] = seg.target;
                rests[w - 1] = [...seg.rests];
            }
        }
    });

    const firstDefinedIdx = targets.findIndex(t => t !== null);
    const fallbackTarget = firstDefinedIdx !== -1 ? targets[firstDefinedIdx] : (week0Target || '3x10');
    const fallbackRests = firstDefinedIdx !== -1 ? rests[firstDefinedIdx] : (week0Rests || []);

    let lastTarget = fallbackTarget;
    let lastRests = [...fallbackRests];
    for (let i = 0; i < weekCount; i++) {
        if (targets[i] === null) {
            targets[i] = lastTarget;
            rests[i] = [...lastRests];
        } else {
            lastTarget = targets[i];
            lastRests = [...rests[i]];
        }
    }

    const tempEx = {};
    applyProgressionAndRestsToExercise(tempEx, targets, rests, {
        week0Target: week0Target !== null ? week0Target : undefined,
        week0Rests: week0Rests !== null ? week0Rests : undefined,
    });

    return {
        target: targets[0],
        rests: tempEx.rests || [],
        progression: tempEx.progression,
        restsByWeek: tempEx.restsByWeek || null,
        week0Target: tempEx.week0Target || null,
        hasWeeklyProg: hasWeeklyVariation(targets, rests) || week0Target !== null,
    };
}

export function parseExerciseLine(line) {
    let cleaned = line.replace(/^[\-\*•\d\.\)\s]+(?=[A-Za-zÀ-ÿ])/, '').trim();
    if (!cleaned) cleaned = line.trim();

    const weekStartMatch = cleaned.match(/^(.*?)(?:\s*[-–—:|]\s*|\s+)((?:sett\.?|settimana|s|w)\s*\d{1,2}(?:\s*[-–—]\s*(?:s|w)?\s*\d{1,2})?\s*[:\-].+)$/i);
    if (weekStartMatch && weekStartMatch[1].trim()) {
        const weekly = parseWeeklyProgressionSpec(weekStartMatch[2].trim());
        if (weekly) {
            return {
                name: weekStartMatch[1].replace(/[-–—:|]+$/, '').trim(),
                ...weekly,
            };
        }
    }

    let name = cleaned;
    let rawTarget = '3x10';

    const sepMatch = cleaned.match(/^(.+?)\s*(?:[-–—:|])\s*(.+)$/);
    if (sepMatch && /\d\s*[x×]\s*\d/i.test(sepMatch[2])) {
        name = sepMatch[1].trim();
        rawTarget = sepMatch[2].trim();
    } else if (sepMatch && cleaned.includes('-')) {
        name = sepMatch[1].trim();
        rawTarget = sepMatch[2].trim() || '3x10';
    } else {
        const nxrIdx = cleaned.search(/\b\d+\s*[x×]\s*\d+/i);
        if (nxrIdx > 1) {
            name = cleaned.slice(0, nxrIdx).replace(/[-–—:|]+$/, '').trim();
            rawTarget = cleaned.slice(nxrIdx).trim();
        }
    }

    const parsed = parseTargetAndRests(rawTarget);
    return {
        name,
        target: parsed.cleanTarget,
        rests: parsed.rests,
        progression: Array(getProgramWeekCount()).fill(parsed.cleanTarget),
        restsByWeek: null,
        week0Target: null,
        hasWeeklyProg: false,
    };
}

export function buildExerciseObjectFromParsed(id, parsed) {
    const fallbackTarget = parsed.target || parsed.progression?.[0] || '3x10';
    const sourceProgression = Array.isArray(parsed.progression) && parsed.progression.length > 0
        ? parsed.progression
        : [fallbackTarget];
    const progression = Array.from({ length: getProgramWeekCount() }, (_, idx) =>
        sourceProgression[idx] || sourceProgression[idx - 1] || sourceProgression[sourceProgression.length - 1] || fallbackTarget
    );
    const ex = {
        id,
        name: parsed.name,
        progression,
    };
    if (parsed.week0Target) ex.week0Target = parsed.week0Target;
    if (parsed.restsByWeek && Object.keys(parsed.restsByWeek).length > 0) {
        ex.restsByWeek = parsed.restsByWeek;
    } else if (Array.isArray(parsed.rests) && parsed.rests.length > 0) {
        ex.rests = parsed.rests;
    }
    if (parsed.coachNote && String(parsed.coachNote).trim()) {
        ex.coachNote = String(parsed.coachNote).trim();
    }
    return ex;
}

export function parseFullWorkoutPlan(rawText) {
    const lines = rawText.split('\n').map(l => l.trim()).filter(l => l !== '' && !/^[-=_*]{3,}$/.test(l));
    const days = [];
    let currentDay = null;

    const isExplicitDayHeader = (line) => {
        if (/^#{1,4}\s+/.test(line)) return true;
        if (/^(giorno|day|scheda|allenamento|sessione|workout|split|luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica)\b/i.test(line)) return true;
        if (/^[A-Z]\s*[\)\:\-]\s+[A-Za-zÀ-ÿ]/.test(line) && !/\d\s*[x×]\s*\d/i.test(line)) return true;
        return false;
    };

    lines.forEach(line => {
        const hasNxR = /\d\s*[x×]\s*\d/i.test(line);
        if (isExplicitDayHeader(line) || (!hasNxR && !line.includes('-') && line.length <= 42 && (currentDay === null || currentDay.exercises.length > 0))) {
            const cleanTitle = line.replace(/^#{1,4}\s*/, '').replace(/^\*\*|\*\*$/g, '').replace(/:$/, '').trim();
            currentDay = { name: cleanTitle, icon: detectDayIcon(cleanTitle), exercises: [] };
            days.push(currentDay);
        } else {
            if (!currentDay) {
                currentDay = { name: 'Giorno 1', icon: 'dumbbell', exercises: [] };
                days.push(currentDay);
            }
            const parsedEx = parseExerciseLine(line);
            if (parsedEx.name) currentDay.exercises.push(parsedEx);
        }
    });

    return days.filter(d => d.exercises.length > 0 || days.length === 1);
}

export function buildWeekWeightEntry(userId, dayId, ex, w) {
    const rawTarget = getRawTargetForWeek(ex, w);
    const parsed = parseTargetAndRests(rawTarget);
    const blocks = parseTargetBlocks(parsed.cleanTarget);
    const blockCount = Math.max(1, blocks.length);

    const logKey = `w${w}_${userId}_${dayId}_${ex.id}`;
    const log = appState.logs[logKey];
    let rawWeights = log ? (Array.isArray(log.weights) ? log.weights : []) : [];
    if (log && log.weight && rawWeights.length === 0) rawWeights = [log.weight];

    const truncated = Array.from({ length: blockCount }, (_, idx) => {
        const v = rawWeights[idx];
        return (v !== '' && v !== undefined && v !== null) ? String(v).trim() : '';
    });

    const hasAny = truncated.some(v => v !== '');
    const nums = truncated.map(v => {
        if (v === '') return null;
        const n = parseFloat(v.replace(',', '.'));
        return Number.isFinite(n) ? n : null;
    });

    const setBreakdown = Array.from({ length: blockCount }, (_, idx) => {
        const setCount = getBlockSetCount(blocks[idx]);
        const rawSets = log?.setWeights?.[String(idx)];
        if (setCount < 2 || !Array.isArray(rawSets) || rawSets.length === 0) return null;
        const vals = Array.from({ length: setCount }, (__, sIdx) => {
            const v = rawSets[sIdx];
            return (v !== '' && v !== undefined && v !== null) ? String(v).trim() : (truncated[idx] || '-');
        });
        return vals.join('/');
    });

    const text = hasAny ? truncated.map(v => v !== '' ? v : '-').join(' + ') : '-';
    return { week: w, blockCount, values: truncated, nums, hasAny, text, setBreakdown };
}

export function getExerciseReportData(userId, dayId, ex) {
    const week0 = buildWeekWeightEntry(userId, dayId, ex, 0);
    const weeks = [];
    const loggedWeeks = [];

    for (let w = 1; w <= getProgramWeekCount(); w++) {
        const entry = buildWeekWeightEntry(userId, dayId, ex, w);
        weeks.push(entry);
        if (entry.nums.some(n => n !== null)) {
            loggedWeeks.push(entry);
        }
    }

    let trend = {
        status: 'none',
        pdfLabel: 'N/D',
        mdLabel: 'dati insufficienti',
    };

    if (loggedWeeks.length >= 2) {
        const firstEntry = loggedWeeks[0];
        const lastEntry = loggedWeeks[loggedWeeks.length - 1];
        const sameBlockCount = firstEntry.blockCount === lastEntry.blockCount;
        const compareCount = sameBlockCount ? lastEntry.blockCount : 1;

        const blockDeltas = [];
        for (let b = 0; b < compareCount; b++) {
            let firstNum = null;
            let lastNum = null;
            let validCount = 0;

            for (const lw of loggedWeeks) {
                if (b < lw.nums.length && lw.nums[b] !== null) {
                    if (firstNum === null) firstNum = lw.nums[b];
                    lastNum = lw.nums[b];
                    validCount++;
                }
            }

            if (validCount >= 2 && firstNum !== null && lastNum !== null) {
                blockDeltas.push(Number((lastNum - firstNum).toFixed(2)));
            } else {
                blockDeltas.push(null);
            }
        }

        const validDeltas = blockDeltas.filter(d => d !== null);
        if (validDeltas.length > 0) {
            const netDelta = Number(validDeltas.reduce((acc, d) => acc + d, 0).toFixed(2));
            const anyChange = validDeltas.some(d => d !== 0);

            if (!anyChange) {
                trend = { status: 'flat', pdfLabel: 'Stabile', mdLabel: 'stabile' };
            } else if (compareCount === 1) {
                const d = validDeltas[0];
                const signed = d > 0 ? `+${d}` : `${d}`;
                trend = {
                    status: d > 0 ? 'up' : 'down',
                    pdfLabel: `${signed} kg`,
                    mdLabel: `${signed}kg`,
                };
            } else {
                const formattedParts = blockDeltas.map(d => {
                    if (d === null) return '-';
                    if (d > 0) return `+${d}`;
                    return `${d}`;
                });
                const joined = formattedParts.join(' / ');
                const status = netDelta > 0 ? 'up' : (netDelta < 0 ? 'down' : 'flat');
                trend = {
                    status,
                    pdfLabel: `${joined} kg`,
                    mdLabel: `${joined} kg (per blocco)`,
                };
            }
        }
    }

    return { week0, weeks, trend };
}