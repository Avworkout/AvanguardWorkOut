/* ====================================================================
   AVANGUARD PT v3.2 — CALENDAR SIDEBAR (FILTRI, RIEPILOGO & PENNELLO)
   ==================================================================== */

import { adminState, escapeHtml, formatEur } from '../state.js';
import { getVisibleDates, formatMonthTitle } from './utils.js';
import { getMonthSummary, getTemplateCountsForDates, getDataVersion } from './store.js';

let _lastCatSig = '';
let _lastOpsSig = '';

export function renderCategoryFilters() {
    const host = document.getElementById('cal-categories-list');
    if (!host) return;

    const cal = adminState.calendar;
    const visibleDates = getVisibleDates(cal.viewMode, cal.anchorDate);
    const hiddenKey = Array.from(cal.hiddenTemplateIds).sort().join(',');
    const sig = `${getDataVersion()}|${cal.viewMode}|${cal.anchorDate}|${hiddenKey}`;
    if (sig === _lastCatSig) return;
    _lastCatSig = sig;

    if (cal.templates.length === 0) {
        host.innerHTML = '<div class="cal-sidebar-empty">Nessuna tipologia creata. Aggiungi Studio, PT, Online o Riposo.</div>';
        return;
    }

    const counts = getTemplateCountsForDates(visibleDates);

    host.innerHTML = cal.templates.map((t) => {
        const isChecked = !cal.hiddenTemplateIds.has(t.id);
        const count = counts.get(t.id) || 0;
        const timeRange = (t.start_time && t.end_time)
            ? `${t.start_time.slice(0, 5)}–${t.end_time.slice(0, 5)}`
            : 'Tutto il giorno';

        return `
            <div class="cal-cat-row ${isChecked ? '' : 'is-muted'}">
                <label class="cal-cat-check-wrap" title="Mostra/nascondi ${escapeHtml(t.label)}">
                    <input type="checkbox" class="cal-cat-checkbox" data-cal-toggle-cat="${escapeHtml(t.id)}" ${isChecked ? 'checked' : ''} style="--cat-color:${escapeHtml(t.color)};">
                    <span class="cal-cat-box" style="--cat-color:${escapeHtml(t.color)};"></span>
                    <span class="cal-cat-info">
                        <span class="cal-cat-name-line">
                            <span class="cal-cat-dot" style="background:${escapeHtml(t.color)};"></span>
                            <span class="cal-cat-name">${escapeHtml(t.label)}</span>
                        </span>
                        <span class="cal-cat-time">${escapeHtml(timeRange)}</span>
                    </span>
                </label>
                <span class="cal-cat-count tabular-nums" title="Turni nel periodo visibile">${count}</span>
                <button type="button" class="cal-cat-edit-btn" data-cal-edit-tpl="${escapeHtml(t.id)}" title="Modifica tipologia">✎</button>
            </div>
        `;
    }).join('');
}

export function renderSidebarOperations() {
    const host = document.getElementById('cal-ops-body');
    if (!host) return;

    const cal = adminState.calendar;
    const sig = `${cal.sidebarTab}|${cal.month}|${cal.brushTemplateId || ''}|${cal.brushUseSlotTime}|${getDataVersion()}`;
    if (sig === _lastOpsSig) return;
    _lastOpsSig = sig;

    document.querySelectorAll('[data-cal-ops-tab]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.calOpsTab === cal.sidebarTab);
    });

    const brushIndicator = document.getElementById('cal-brush-active-dot');
    if (brushIndicator) {
        brushIndicator.classList.toggle('hidden', !cal.brushTemplateId);
    }

    if (cal.sidebarTab === 'brush') {
        if (cal.templates.length === 0) {
            host.innerHTML = '<div class="cal-sidebar-empty">Crea almeno una tipologia turno per usare il pennello rapido.</div>';
            return;
        }

        const activeTpl = cal.templates.find(t => t.id === cal.brushTemplateId) || null;

        host.innerHTML = `
            <div class="cal-brush-head-row">
                <span class="cal-brush-hint">
                    ${activeTpl
                        ? `Pennello attivo: <strong style="color:${escapeHtml(activeTpl.color)};">${escapeHtml(activeTpl.label)}</strong>`
                        : 'Scegli un template e clicca sulla griglia per applicarlo in 1 click.'}
                </span>
                ${activeTpl ? '<button type="button" class="link-btn" data-cal-clear-brush="1">Disattiva</button>' : ''}
            </div>
            <label class="cal-brush-toggle">
                <input type="checkbox" id="cal-brush-slot-time" ${cal.brushUseSlotTime ? 'checked' : ''}>
                <span>Usa l'orario dello slot cliccato</span>
            </label>
            <div class="cal-brush-chips">
                ${cal.templates.map((t) => {
                    const isBrush = cal.brushTemplateId === t.id;
                    const timeStr = (t.start_time && t.end_time)
                        ? `${t.start_time.slice(0, 5)}–${t.end_time.slice(0, 5)}`
                        : 'Tutto il giorno';
                    return `
                        <button type="button" class="cal-brush-chip ${isBrush ? 'is-active' : ''}" data-cal-brush="${escapeHtml(t.id)}" style="--cat-color:${escapeHtml(t.color)};">
                            <span class="cal-brush-swatch" style="background:${escapeHtml(t.color)};"></span>
                            <span class="cal-brush-chip-txt">
                                <strong>${escapeHtml(t.label)}</strong>
                                <small>${escapeHtml(timeStr)}</small>
                            </span>
                        </button>
                    `;
                }).join('')}
            </div>
        `;
        return;
    }

    // Tab: Riepilogo mese
    const s = getMonthSummary(cal.month);
    const maxCount = Math.max(1, ...(s.by_template || []).map(x => x.count || 0));

    host.innerHTML = `
        <div class="cal-sum-month-kicker">${escapeHtml(formatMonthTitle(cal.month))}</div>
        <div class="cal-sum-kpis">
            <div class="cal-sum-kpi">
                <span>Ore</span>
                <strong class="tabular-nums">${s.total_hours || 0} h</strong>
            </div>
            <div class="cal-sum-kpi">
                <span>Turni</span>
                <strong class="tabular-nums">${s.total_entries || 0}</strong>
            </div>
            <div class="cal-sum-kpi is-accent">
                <span>Stima</span>
                <strong class="tabular-nums">${formatEur(s.estimated_pay || 0)}</strong>
            </div>
        </div>
        <div class="cal-sum-bars">
            ${(s.by_template || []).map(row => `
                <div class="cal-sum-bar-item">
                    <div class="cal-sum-bar-top">
                        <span>${escapeHtml(row.label)}</span>
                        <span class="tabular-nums">${row.count}x · ${row.hours}h</span>
                    </div>
                    <div class="cal-sum-track">
                        <div class="cal-sum-fill" style="width:${Math.round((row.count / maxCount) * 100)}%;background:${escapeHtml(row.color)};"></div>
                    </div>
                </div>
            `).join('')}
        </div>
    `;
}

export function invalidateSidebarCache() {
    _lastCatSig = '';
    _lastOpsSig = '';
}