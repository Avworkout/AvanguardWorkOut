/* ====================================================================
   AVANGUARD PT v3.2 — TIME GRID SCHEDULER & COMPACT MONTH VIEW
   Memoizzazione per colonna giorno, overlap layout & live time indicator
   ==================================================================== */

import { adminState, escapeHtml, getLocalIsoDate } from '../state.js';
import {
    GRID_START_MIN,
    GRID_END_MIN,
    HOUR_HEIGHT_PX,
    DEFAULT_SCROLL_HOUR,
    DAY_SHORT_IT,
    getVisibleDates,
    getWeekdayMon0,
    getEffectiveTimes,
    layoutOverlappingEvents,
    hexToRgba,
} from './utils.js';
import {
    getTemplateMap,
    getEntriesForDate,
    getRecontactsForDate,
} from './store.js';

let _renderedSkeletonKey = '';
let _hasInitialScrolled = false;
const _colSigCache = new Map();
const _allDaySigCache = new Map();
let _nowTimer = null;

function buildClientNameMap() {
    return new Map((adminState.clients || []).map(c => [c.id, c.name]));
}

function getUntimedEntries(dayEntries, tplMap) {
    return dayEntries.filter((e) => {
        const tpl = tplMap.get(e.template_id) || null;
        const { start, end } = getEffectiveTimes(e, tpl);
        return !start || !end;
    });
}

function computeDateSignature(iso, dayEntries, recontacts) {
    const cal = adminState.calendar;
    const brushKey = cal.brushTemplateId || '';
    const entSig = dayEntries.map(e => `${e.id}:${e.template_id}:${e.custom_start || ''}:${e.custom_end || ''}:${e.note || ''}:${e.client_id || ''}:${e._pending ? 1 : 0}`).join('|');
    const recSig = recontacts.length;
    return `${iso}#${brushKey}#${recSig}#${entSig}`;
}

function renderAllDayCellContent(iso, untimedEntries, recontacts, tplMap) {
    const pills = untimedEntries.map((e) => {
        const tpl = tplMap.get(e.template_id);
        const color = tpl?.color || '#64748b';
        const label = tpl?.label || 'Turno';
        return `
            <button type="button"
                    class="cal-allday-pill ${e._pending ? 'is-pending' : ''}"
                    style="--ev-color:${escapeHtml(color)};--ev-bg:${hexToRgba(color, 0.24)};"
                    data-cal-entry-id="${escapeHtml(e.id)}"
                    title="${escapeHtml(label)}${e.note ? ` · ${escapeHtml(e.note)}` : ''}">
                <span class="cal-allday-pill-dot" style="background:${escapeHtml(color)};"></span>
                <span class="cal-allday-pill-lbl">${escapeHtml(label)}</span>
            </button>
        `;
    }).join('');

    const recBadge = recontacts.length > 0
        ? `<span class="cal-rec-chip" title="Scadenze schede: ${escapeHtml(recontacts.map(r => r.title || 'Scheda').join(', '))}">● ${recontacts.length} scad.</span>`
        : '';

    return `${pills}${recBadge}`;
}

function renderTimeColumnEventsHtml(iso, dayEntries, tplMap, clientMap, isToday) {
    const cal = adminState.calendar;
    const layoutItems = layoutOverlappingEvents(dayEntries, tplMap);

    const workStartTop = Math.max(0, ((cal.workHoursStart - GRID_START_MIN) / 60) * HOUR_HEIGHT_PX);
    const workEndTop = Math.max(0, ((cal.workHoursEnd - GRID_START_MIN) / 60) * HOUR_HEIGHT_PX);
    const totalHeightPx = ((GRID_END_MIN - GRID_START_MIN) / 60) * HOUR_HEIGHT_PX;
    const afterWorkHeight = Math.max(0, totalHeightPx - workEndTop);

    const hatchingHtml = `
        ${workStartTop > 0 ? `<div class="cal-nonworking-band" style="top:0;height:${workStartTop}px;" aria-hidden="true"></div>` : ''}
        ${afterWorkHeight > 0 ? `<div class="cal-nonworking-band" style="top:${workEndTop}px;height:${afterWorkHeight}px;" aria-hidden="true"></div>` : ''}
    `;

    const blocksHtml = layoutItems.map((item) => {
        const e = item.entry;
        const color = item.tpl?.color || '#64748b';
        const label = item.tpl?.label || 'Turno';
        const clientName = e.client_id ? (clientMap.get(e.client_id) || '') : '';
        const isCompact = item.heightPx < 36;
        const subMeta = [clientName, e.note].filter(Boolean).join(' · ');

        return `
            <button type="button"
                    class="cal-shift-block ${isCompact ? 'is-compact' : ''} ${item.isOverlapping ? 'is-overlap' : ''} ${e._pending ? 'is-pending' : ''}"
                    style="top:${item.topPx}px;height:${item.heightPx}px;left:${item.leftPct}%;width:${item.widthPct}%;z-index:${item.zIndex};--ev-color:${escapeHtml(color)};--ev-bg:${hexToRgba(color, 0.22)};"
                    data-cal-entry-id="${escapeHtml(e.id)}"
                    title="${escapeHtml(label)} · ${item.startLabel}–${item.endLabel}${subMeta ? ` · ${escapeHtml(subMeta)}` : ''}">
                <span class="cal-shift-block-accent" style="background:${escapeHtml(color)};"></span>
                <span class="cal-shift-block-body">
                    <span class="cal-shift-block-head">
                        <span class="cal-shift-block-title">${escapeHtml(label)}</span>
                        <span class="cal-shift-block-time tabular-nums">${item.startLabel}–${item.endLabel}</span>
                    </span>
                    ${!isCompact && subMeta ? `<span class="cal-shift-block-sub">${escapeHtml(subMeta)}</span>` : ''}
                </span>
            </button>
        `;
    }).join('');

    const nowLineHtml = isToday
        ? '<div id="cal-now-indicator" class="cal-now-indicator hidden" aria-hidden="true"><span class="cal-now-dot"></span><span class="cal-now-line"></span></div>'
        : '';

    return `${hatchingHtml}${blocksHtml}${nowLineHtml}`;
}

export function updateNowIndicator() {
    const el = document.getElementById('cal-now-indicator');
    if (!el) return;
    const now = new Date();
    const curMin = now.getHours() * 60 + now.getMinutes();
    if (curMin < GRID_START_MIN || curMin > GRID_END_MIN) {
        el.classList.add('hidden');
        return;
    }
    const yPx = ((curMin - GRID_START_MIN) / 60) * HOUR_HEIGHT_PX;
    el.style.transform = `translate3d(0, ${yPx.toFixed(1)}px, 0)`;
    el.classList.remove('hidden');
}

export function startNowIndicatorTimer() {
    stopNowIndicatorTimer();
    updateNowIndicator();
    _nowTimer = setInterval(() => {
        if (!document.hidden && adminState.activeView === 'calendar') {
            updateNowIndicator();
        }
    }, 60000);
}

export function stopNowIndicatorTimer() {
    if (_nowTimer) {
        clearInterval(_nowTimer);
        _nowTimer = null;
    }
}

/* ---------- PATCH SELETTIVO SINGOLA COLONNA (EQUIVALENTE React.memo) ---------- */
export function patchDateColumns(datesToPatch) {
    const host = document.getElementById('cal-main-grid-host');
    if (!host) return;

    const cal = adminState.calendar;
    if (cal.viewMode === 'month') {
        renderMonthCompactView(host);
        return;
    }

    const tplMap = getTemplateMap();
    const clientMap = buildClientNameMap();
    const todayIso = getLocalIsoDate();

    for (const iso of datesToPatch) {
        const dayEntries = getEntriesForDate(iso);
        const recontacts = getRecontactsForDate(iso);
        const sig = computeDateSignature(iso, dayEntries, recontacts);

        const colEl = host.querySelector(`.cal-tg-col[data-tg-date="${iso}"]`);
        if (colEl && _colSigCache.get(iso) !== sig) {
            colEl.classList.toggle('is-brush-mode', !!cal.brushTemplateId);
            colEl.innerHTML = renderTimeColumnEventsHtml(iso, dayEntries, tplMap, clientMap, iso === todayIso);
            _colSigCache.set(iso, sig);
            if (iso === todayIso) updateNowIndicator();
        }

        const allDayEl = host.querySelector(`.cal-allday-cell[data-allday-date="${iso}"]`);
        if (allDayEl && _allDaySigCache.get(iso) !== sig) {
            const untimed = getUntimedEntries(dayEntries, tplMap);
            allDayEl.innerHTML = renderAllDayCellContent(iso, untimed, recontacts, tplMap);
            _allDaySigCache.set(iso, sig);
        }
    }
}

/* ---------- VISTA COMPATTA MESE ---------- */
function renderMonthCompactView(host) {
    const cal = adminState.calendar;
    const dates = getVisibleDates('month', cal.anchorDate);
    const tplMap = getTemplateMap();
    const todayIso = getLocalIsoDate();

    const rowsHtml = dates.map((iso) => {
        const inMonth = iso.startsWith(cal.month);
        const isToday = iso === todayIso;
        const dayNum = Number(iso.slice(8, 10));
        const dayEntries = getEntriesForDate(iso);
        const recontacts = getRecontactsForDate(iso);

        const visiblePills = dayEntries.slice(0, 4).map((e) => {
            const tpl = tplMap.get(e.template_id);
            const color = tpl?.color || '#64748b';
            const lbl = tpl?.label || 'Turno';
            const { start } = getEffectiveTimes(e, tpl);
            return `
                <button type="button"
                        class="cal-month-pill ${e._pending ? 'is-pending' : ''}"
                        style="--ev-color:${escapeHtml(color)};--ev-bg:${hexToRgba(color, 0.22)};"
                        data-cal-entry-id="${escapeHtml(e.id)}"
                        title="${escapeHtml(lbl)}${start ? ` (${start})` : ''}">
                    <span class="cal-month-pill-dot" style="background:${escapeHtml(color)};"></span>
                    <span class="cal-month-pill-txt">${start ? `<small>${start}</small> ` : ''}${escapeHtml(lbl)}</span>
                </button>
            `;
        }).join('');

        const extraCount = dayEntries.length > 4
            ? `<span class="cal-month-more">+${dayEntries.length - 4} altri</span>`
            : '';

        const recDot = recontacts.length > 0
            ? `<span class="cal-recontact-dot" title="Scadenza scheda: ${escapeHtml(recontacts.map(r => r.title || 'Scheda').join(', '))}"></span>`
            : '';

        return `
            <div class="cal-month-cell ${inMonth ? '' : 'is-outside'} ${isToday ? 'is-today' : ''} ${cal.brushTemplateId ? 'is-brush-mode' : ''}" data-month-date="${iso}">
                <div class="cal-month-cell-head">
                    <button type="button" class="cal-month-day-num" data-jump-day="${iso}" title="Apri giornata">${dayNum}</button>
                    ${recDot}
                </div>
                <div class="cal-month-pills">
                    ${visiblePills}
                    ${extraCount}
                </div>
            </div>
        `;
    }).join('');

    host.innerHTML = `
        <div class="cal-month-view">
            <div class="cal-month-weekdays">
                ${DAY_SHORT_IT.map(d => `<span>${d}</span>`).join('')}
            </div>
            <div class="cal-month-grid">
                ${rowsHtml}
            </div>
        </div>
    `;
}

/* ---------- RENDER PRINCIPALE TIME GRID ---------- */
export function renderMainGrid({ forceFull = false } = {}) {
    const host = document.getElementById('cal-main-grid-host');
    if (!host) return;

    const cal = adminState.calendar;

    if (cal.viewMode === 'month') {
        _renderedSkeletonKey = 'month';
        _colSigCache.clear();
        _allDaySigCache.clear();
        renderMonthCompactView(host);
        return;
    }

    const dates = getVisibleDates(cal.viewMode, cal.anchorDate);
    const todayIso = getLocalIsoDate();
    const skeletonKey = `${cal.viewMode}:${dates[0]}:${dates.length}:${todayIso}`;

    // Se lo scheletro della griglia è già montato per lo stesso periodo, esegui solo patch mirato delle colonne
    if (!forceFull && _renderedSkeletonKey === skeletonKey) {
        patchDateColumns(dates);
        return;
    }

    _renderedSkeletonKey = skeletonKey;
    _colSigCache.clear();
    _allDaySigCache.clear();

    const tplMap = getTemplateMap();
    const clientMap = buildClientNameMap();
    const colsCount = dates.length;
    const totalHours = (GRID_END_MIN - GRID_START_MIN) / 60;
    const totalHeightPx = totalHours * HOUR_HEIGHT_PX;

    const dayHeadersHtml = dates.map((iso) => {
        const wIdx = getWeekdayMon0(iso);
        const dayNum = iso.slice(8, 10);
        const isToday = iso === todayIso;
        const isSelected = iso === cal.anchorDate;

        return `
            <button type="button"
                    class="cal-tg-day-head ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}"
                    data-head-date="${iso}"
                    title="Seleziona ${iso}">
                <span class="cal-tg-dow">${DAY_SHORT_IT[wIdx]}</span>
                <span class="cal-tg-dom tabular-nums">${dayNum}</span>
            </button>
        `;
    }).join('');

    const allDayCellsHtml = dates.map((iso) => {
        const dayEntries = getEntriesForDate(iso);
        const recontacts = getRecontactsForDate(iso);
        const untimed = getUntimedEntries(dayEntries, tplMap);
        const sig = computeDateSignature(iso, dayEntries, recontacts);
        _allDaySigCache.set(iso, sig);

        return `
            <div class="cal-allday-cell ${iso === todayIso ? 'is-today' : ''} ${cal.brushTemplateId ? 'is-brush-mode' : ''}"
                 data-allday-date="${iso}"
                 title="Clicca per aggiungere un turno tutto il giorno / default">
                ${renderAllDayCellContent(iso, untimed, recontacts, tplMap)}
            </div>
        `;
    }).join('');

    const hourLabelsHtml = Array.from({ length: totalHours }, (_, i) => {
        const h = (GRID_START_MIN / 60) + i;
        return `<div class="cal-tg-hour-lbl tabular-nums" style="height:${HOUR_HEIGHT_PX}px;">${String(h).padStart(2, '0')}:00</div>`;
    }).join('');

    const columnsHtml = dates.map((iso) => {
        const isToday = iso === todayIso;
        const dayEntries = getEntriesForDate(iso);
        const recontacts = getRecontactsForDate(iso);
        const sig = computeDateSignature(iso, dayEntries, recontacts);
        _colSigCache.set(iso, sig);

        return `
            <div class="cal-tg-col ${isToday ? 'is-today' : ''} ${cal.brushTemplateId ? 'is-brush-mode' : ''}"
                 data-tg-date="${iso}"
                 style="height:${totalHeightPx}px;">
                ${renderTimeColumnEventsHtml(iso, dayEntries, tplMap, clientMap, isToday)}
            </div>
        `;
    }).join('');

    host.innerHTML = `
        <div class="cal-tg-shell" style="--tg-cols:${colsCount};--hour-h:${HOUR_HEIGHT_PX}px;">
            <div class="cal-tg-sticky-top">
                <div class="cal-tg-header-row">
                    <div class="cal-tg-gutter-head">GMT+1</div>
                    <div class="cal-tg-days-head-grid">${dayHeadersHtml}</div>
                </div>
                <div class="cal-tg-allday-row">
                    <div class="cal-tg-allday-lbl">Tutto il giorno</div>
                    <div class="cal-tg-allday-grid">${allDayCellsHtml}</div>
                </div>
            </div>
            <div class="cal-tg-scroll-body" id="cal-tg-scroll-body">
                <div class="cal-tg-canvas" style="height:${totalHeightPx}px;">
                    <div class="cal-tg-axis">${hourLabelsHtml}</div>
                    <div class="cal-tg-cols-grid">${columnsHtml}</div>
                </div>
            </div>
        </div>
    `;

    updateNowIndicator();

    // Auto-scroll iniziale alle 08:00 al primo caricamento
    if (!_hasInitialScrolled) {
        const scrollEl = document.getElementById('cal-tg-scroll-body');
        if (scrollEl) {
            scrollEl.scrollTop = Math.max(0, (DEFAULT_SCROLL_HOUR - GRID_START_MIN / 60) * HOUR_HEIGHT_PX - 12);
            _hasInitialScrolled = true;
        }
    }
}

export function invalidateTimeGridCache() {
    _renderedSkeletonKey = '';
    _colSigCache.clear();
    _allDaySigCache.clear();
}