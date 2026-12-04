/* ====================================================================
   AVANGUARD PT v3.2 — CALENDAR UTILS, STATS & OVERLAP COLLISION LAYOUT
   ==================================================================== */

export const GRID_START_MIN = 6 * 60;   // 06:00
export const GRID_END_MIN = 22 * 60;    // 22:00
export const GRID_TOTAL_MIN = GRID_END_MIN - GRID_START_MIN; // 960 min
export const HOUR_HEIGHT_PX = 56;       // 56px/ora -> 896px totali
export const DEFAULT_SCROLL_HOUR = 8;   // Auto-scroll iniziale alle 08:00
export const MIN_VISUAL_MIN = 26;       // Altezza minima leggibile del blocco

export const DAY_SHORT_IT = ['LUN', 'MAR', 'MER', 'GIO', 'VEN', 'SAB', 'DOM'];
export const DAY_INITIAL_IT = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];

export function parseIsoToUtc(iso) {
    const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

export function utcToIso(dt) {
    return dt.toISOString().slice(0, 10);
}

export function addDaysIso(iso, delta) {
    const dt = parseIsoToUtc(iso);
    dt.setUTCDate(dt.getUTCDate() + delta);
    return utcToIso(dt);
}

export function getWeekdayMon0(iso) {
    return (parseIsoToUtc(iso).getUTCDay() + 6) % 7; // 0=Lun .. 6=Dom
}

export function getMondayIso(iso) {
    return addDaysIso(iso, -getWeekdayMon0(iso));
}

export function getMonthKey(iso) {
    return String(iso || '').slice(0, 7);
}

export function shiftMonthKey(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m - 1) + delta, 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function getMonthBounds(ym) {
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
        year: y,
        month: m,
        daysInMonth: lastDay,
        from: `${y}-${String(m).padStart(2, '0')}-01`,
        to: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
}

export function formatMonthTitle(ym) {
    const [y, m] = ym.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, 1));
    const s = dt.toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return s.charAt(0).toUpperCase() + s.slice(1);
}

export function getVisibleDates(viewMode, anchorDate) {
    if (viewMode === 'day') {
        return [anchorDate];
    }
    if (viewMode === 'workweek') {
        const mon = getMondayIso(anchorDate);
        return Array.from({ length: 5 }, (_, i) => addDaysIso(mon, i));
    }
    if (viewMode === 'month') {
        const bounds = getMonthBounds(getMonthKey(anchorDate));
        const firstMon = getMondayIso(bounds.from);
        const lastWday = getWeekdayMon0(bounds.to);
        const totalCells = Math.round((parseIsoToUtc(bounds.to) - parseIsoToUtc(firstMon)) / 86400000) + 1 + (6 - lastWday);
        const cellCount = Math.max(35, totalCells);
        return Array.from({ length: cellCount }, (_, i) => addDaysIso(firstMon, i));
    }
    // Default: 'week' (Lun–Dom)
    const mon = getMondayIso(anchorDate);
    return Array.from({ length: 7 }, (_, i) => addDaysIso(mon, i));
}

export function formatPeriodTitle(viewMode, anchorDate) {
    if (viewMode === 'month') {
        return formatMonthTitle(getMonthKey(anchorDate));
    }
    if (viewMode === 'day') {
        const dt = parseIsoToUtc(anchorDate);
        const s = dt.toLocaleDateString('it-IT', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
        return s.charAt(0).toUpperCase() + s.slice(1);
    }
    const dates = getVisibleDates(viewMode, anchorDate);
    const first = parseIsoToUtc(dates[0]);
    const last = parseIsoToUtc(dates[dates.length - 1]);
    const sameMonth = first.getUTCMonth() === last.getUTCMonth() && first.getUTCFullYear() === last.getUTCFullYear();
    const sameYear = first.getUTCFullYear() === last.getUTCFullYear();

    const cap = (txt) => txt.replace('.', '').replace(/^\w/, c => c.toUpperCase());
    const d1 = first.getUTCDate();
    const d2 = last.getUTCDate();
    const m1 = cap(first.toLocaleDateString('it-IT', { month: 'short', timeZone: 'UTC' }));
    const m2 = cap(last.toLocaleDateString('it-IT', { month: 'short', timeZone: 'UTC' }));
    const y1 = first.getUTCFullYear();
    const y2 = last.getUTCFullYear();

    if (sameMonth) return `${d1} – ${d2} ${m2} ${y2}`;
    if (sameYear) return `${d1} ${m1} – ${d2} ${m2} ${y2}`;
    return `${d1} ${m1} ${y1} – ${d2} ${m2} ${y2}`;
}

export function stepAnchorDate(viewMode, anchorDate, dir) {
    if (viewMode === 'day') return addDaysIso(anchorDate, dir);
    if (viewMode === 'week' || viewMode === 'workweek') return addDaysIso(anchorDate, dir * 7);
    const nextYm = shiftMonthKey(getMonthKey(anchorDate), dir);
    return `${nextYm}-01`;
}

export function timeToMinutes(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return null;
    const m = timeStr.trim().match(/^([01]\d|2[0-3]):([0-5]\d)/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
}

export function minutesToTime(totalMin) {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getEffectiveTimes(entry, tpl) {
    const start = entry.custom_start || tpl?.start_time || null;
    const end = entry.custom_end || tpl?.end_time || null;
    return {
        start: start ? start.slice(0, 5) : null,
        end: end ? end.slice(0, 5) : null,
    };
}

export function computeEntryStats(entry, tpl) {
    const { start, end } = getEffectiveTimes(entry, tpl);
    const breakMins = Number(tpl?.break_minutes) || 0;
    const sMin = timeToMinutes(start);
    let eMin = timeToMinutes(end);

    let netMinutes = 0;
    if (sMin !== null && eMin !== null) {
        if (eMin <= sMin) eMin += 24 * 60;
        netMinutes = Math.max(0, (eMin - sMin) - breakMins);
    }

    const hours = Number((netMinutes / 60).toFixed(2));
    const payType = tpl?.pay_type || 'none';
    const payRate = Number(tpl?.pay_rate) || 0;

    let estimatedPay = 0;
    if (payType === 'hourly') {
        estimatedPay = Number((hours * payRate).toFixed(2));
    } else if (payType === 'fixed') {
        estimatedPay = Number(payRate.toFixed(2));
    }

    return { net_minutes: netMinutes, hours, estimated_pay: estimatedPay };
}

export function computeSummary(entries, templates) {
    const tplMap = new Map(templates.map(t => [t.id, t]));
    const buckets = new Map(templates.map(t => [t.id, {
        template_id: t.id,
        label: t.label,
        color: t.color,
        count: 0,
        hours: 0,
        estimated_pay: 0,
    }]));

    let totalMinutes = 0;
    let totalEstimatedPay = 0;

    for (const e of entries) {
        const tpl = tplMap.get(e.template_id) || null;
        const stats = computeEntryStats(e, tpl);
        totalMinutes += stats.net_minutes;
        totalEstimatedPay = Number((totalEstimatedPay + stats.estimated_pay).toFixed(2));

        const b = buckets.get(e.template_id);
        if (b) {
            b.count += 1;
            b.hours = Number((b.hours + stats.hours).toFixed(2));
            b.estimated_pay = Number((b.estimated_pay + stats.estimated_pay).toFixed(2));
        }
    }

    return {
        total_entries: entries.length,
        total_minutes: totalMinutes,
        total_hours: Number((totalMinutes / 60).toFixed(2)),
        estimated_pay: totalEstimatedPay,
        by_template: Array.from(buckets.values()),
    };
}

/**
 * Collision detection & layout per eventi sovrapposti nello stesso giorno.
 * Restituisce per ciascun evento: { entry, tpl, startLabel, endLabel, topPx, heightPx, leftPct, widthPct, zIndex }
 */
export function layoutOverlappingEvents(dayEntries, tplMap) {
    const timed = [];

    for (const entry of dayEntries) {
        const tpl = tplMap.get(entry.template_id) || null;
        const { start, end } = getEffectiveTimes(entry, tpl);
        const sMin = timeToMinutes(start);
        const eMinRaw = timeToMinutes(end);
        if (sMin === null || eMinRaw === null) continue;

        let eMin = eMinRaw <= sMin ? GRID_END_MIN : eMinRaw;
        const clampedStart = Math.max(GRID_START_MIN, Math.min(GRID_END_MIN - MIN_VISUAL_MIN, sMin));
        const clampedEnd = Math.max(clampedStart + MIN_VISUAL_MIN, Math.min(GRID_END_MIN, eMin));

        timed.push({
            entry,
            tpl,
            startLabel: start,
            endLabel: end,
            startMin: clampedStart,
            endMin: clampedEnd,
        });
    }

    if (timed.length === 0) return [];

    timed.sort((a, b) => (a.startMin - b.startMin) || ((b.endMin - b.startMin) - (a.endMin - a.startMin)));

    // Raggruppa in cluster di eventi connessi per sovrapposizione
    const clusters = [];
    let currentCluster = [timed[0]];
    let clusterMaxEnd = timed[0].endMin;

    for (let i = 1; i < timed.length; i++) {
        const ev = timed[i];
        if (ev.startMin < clusterMaxEnd) {
            currentCluster.push(ev);
            if (ev.endMin > clusterMaxEnd) clusterMaxEnd = ev.endMin;
        } else {
            clusters.push(currentCluster);
            currentCluster = [ev];
            clusterMaxEnd = ev.endMin;
        }
    }
    clusters.push(currentCluster);

    const positioned = [];

    for (const cluster of clusters) {
        const colEnds = [];
        const assigned = cluster.map((ev) => {
            let col = colEnds.findIndex(endMin => endMin <= ev.startMin);
            if (col === -1) {
                col = colEnds.length;
                colEnds.push(ev.endMin);
            } else {
                colEnds[col] = ev.endMin;
            }
            return { ...ev, col };
        });

        const totalCols = colEnds.length;

        for (const item of assigned) {
            const topPx = ((item.startMin - GRID_START_MIN) / 60) * HOUR_HEIGHT_PX;
            const heightPx = Math.max(22, ((item.endMin - item.startMin) / 60) * HOUR_HEIGHT_PX - 2);

            let leftPct = 0;
            let widthPct = 100;

            if (totalCols > 1) {
                const baseWidth = 100 / totalCols;
                leftPct = item.col * baseWidth;

                // Controlla se esiste un altro evento nello stesso cluster che inizia quasi insieme nella colonna adiacente
                const sameStartNextCol = assigned.some(
                    other => other.col === item.col + 1 && Math.abs(other.startMin - item.startMin) < 20
                );

                if (item.col === totalCols - 1) {
                    widthPct = 100 - leftPct;
                } else if (!sameStartNextCol && totalCols <= 3) {
                    // Leggero overlap elegante stile Google Calendar / Cron quando sfalsati nel tempo
                    widthPct = Math.min(100 - leftPct, baseWidth + 8);
                } else {
                    widthPct = baseWidth;
                }
            }

            positioned.push({
                entry: item.entry,
                tpl: item.tpl,
                startLabel: item.startLabel,
                endLabel: item.endLabel,
                topPx: Number(topPx.toFixed(1)),
                heightPx: Number(heightPx.toFixed(1)),
                leftPct: Number(leftPct.toFixed(2)),
                widthPct: Number(widthPct.toFixed(2)),
                zIndex: 2 + item.col,
                isOverlapping: totalCols > 1,
            });
        }
    }

    return positioned;
}

export function hexToRgba(hex, alpha = 0.2) {
    const clean = String(hex || '#475569').replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(clean)) return `rgba(71, 85, 105, ${alpha})`;
    const n = parseInt(clean, 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}