/* ====================================================================
   AVANGUARD PT v3.2 — SIDEBAR MINI-CALENDAR COMPONENT
   ==================================================================== */

import { adminState, escapeHtml, getLocalIsoDate } from '../state.js';
import {
    DAY_INITIAL_IT,
    formatMonthTitle,
    getMonthBounds,
    getMondayIso,
    addDaysIso,
    getVisibleDates,
} from './utils.js';
import { getEntriesForDate, getDataVersion } from './store.js';

let _lastMiniSig = '';

export function renderMiniCalendar() {
    const host = document.getElementById('cal-mini-calendar');
    if (!host) return;

    const cal = adminState.calendar;
    const todayIso = getLocalIsoDate();
    const visibleDates = getVisibleDates(cal.viewMode, cal.anchorDate);
    const sig = `${cal.miniMonth}|${cal.anchorDate}|${cal.viewMode}|${todayIso}|${getDataVersion()}|${cal.hiddenTemplateIds.size}`;
    if (sig === _lastMiniSig) return;
    _lastMiniSig = sig;

    const visibleSet = new Set(visibleDates);
    const bounds = getMonthBounds(cal.miniMonth);
    const startGridIso = getMondayIso(bounds.from);

    const cellsHtml = [];
    for (let i = 0; i < 42; i++) {
        const iso = addDaysIso(startGridIso, i);
        const dayNum = Number(iso.slice(8, 10));
        const inMonth = iso.startsWith(cal.miniMonth);
        const isToday = iso === todayIso;
        const isAnchor = iso === cal.anchorDate;
        const inRange = cal.viewMode !== 'month' && visibleSet.has(iso);
        const hasEntries = getEntriesForDate(iso).length > 0;

        const cls = [
            'cal-mini-day',
            inMonth ? '' : 'is-outside',
            inRange ? 'is-in-range' : '',
            isAnchor ? 'is-selected' : '',
            isToday ? 'is-today' : '',
            hasEntries ? 'has-events' : '',
        ].filter(Boolean).join(' ');

        cellsHtml.push(`
            <button type="button" class="${cls}" data-mini-date="${iso}" title="${iso}">
                <span>${dayNum}</span>
                ${hasEntries ? '<i class="cal-mini-dot" aria-hidden="true"></i>' : ''}
            </button>
        `);
    }

    host.innerHTML = `
        <div class="cal-mini-head">
            <span class="cal-mini-title">${escapeHtml(formatMonthTitle(cal.miniMonth))}</span>
            <div class="cal-mini-arrows">
                <button type="button" class="cal-mini-arrow-btn" data-mini-step="-1" title="Mese precedente" aria-label="Mese precedente">▲</button>
                <button type="button" class="cal-mini-arrow-btn" data-mini-step="1" title="Mese successivo" aria-label="Mese successivo">▼</button>
            </div>
        </div>
        <div class="cal-mini-weekdays">
            ${DAY_INITIAL_IT.map(l => `<span>${l}</span>`).join('')}
        </div>
        <div class="cal-mini-grid">
            ${cellsHtml.join('')}
        </div>
    `;
}

export function invalidateMiniCalendar() {
    _lastMiniSig = '';
}