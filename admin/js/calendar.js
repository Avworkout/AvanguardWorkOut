/* ====================================================================
   AVANGUARD PT v3.2 — SCHEDULER CALENDARIO ORCHESTRATOR
   ==================================================================== */

import { adminState, showToast, getLocalIsoDate } from './state.js';
import { exportCalendarMonthPdf } from './plan-pdf.js';
import {
    GRID_START_MIN,
    GRID_END_MIN,
    HOUR_HEIGHT_PX,
    getMonthKey,
    shiftMonthKey,
    formatMonthTitle,
    formatPeriodTitle,
    stepAnchorDate,
    timeToMinutes,
    minutesToTime,
} from './calendar/utils.js';
import {
    ensureVisibleRangeLoaded,
    getTemplateMap,
    getEntriesForMonth,
    getMonthSummary,
    optimisticCreateEntry,
    resetCalendarStoreCache,
} from './calendar/store.js';
import { renderMiniCalendar, invalidateMiniCalendar } from './calendar/mini-calendar.js';
import {
    renderCategoryFilters,
    renderSidebarOperations,
    invalidateSidebarCache,
} from './calendar/sidebar.js';
import {
    renderMainGrid,
    patchDateColumns,
    invalidateTimeGridCache,
    startNowIndicatorTimer,
} from './calendar/time-grid.js';
import {
    openEntryModal,
    openTemplateModal,
    openRotationModal,
    initCalendarModals,
} from './calendar/modals.js';

function renderHeaderBar() {
    const cal = adminState.calendar;
    const titleEl = document.getElementById('cal-period-title');
    if (titleEl) {
        titleEl.textContent = formatPeriodTitle(cal.viewMode, cal.anchorDate);
    }

    document.querySelectorAll('[data-cal-view]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.calView === cal.viewMode);
    });
}

/**
 * Aggiornamento mirato dopo mutazioni ottimistiche o filtri:
 * se `touchedDates` è un array di ISO date, aggiorna SOLO quelle colonne nel DOM.
 */
function handleLocalDataChange(touchedDates = null) {
    renderMiniCalendar();
    renderCategoryFilters();
    renderSidebarOperations();

    if (Array.isArray(touchedDates) && touchedDates.length > 0 && adminState.calendar.viewMode !== 'month') {
        patchDateColumns(touchedDates);
    } else {
        invalidateTimeGridCache();
        renderMainGrid({ forceFull: true });
    }
}

export function renderCalendarView() {
    renderHeaderBar();
    renderMiniCalendar();

    const isLoadingInitial = adminState.loading.calendar
        && adminState.calendar.templates.length === 0
        && adminState.calendar.entries.length === 0;

    if (isLoadingInitial) {
        const catHost = document.getElementById('cal-categories-list');
        if (catHost) {
            catHost.innerHTML = Array.from({ length: 3 }, () => `
                <div style="display:flex;align-items:center;gap:8px;padding:6px;" aria-hidden="true">
                    <span class="skel" style="width:16px;height:16px;border-radius:5px;flex-shrink:0;"></span>
                    <div class="skel-row-body">
                        <span class="skel skel-line" style="width:68%;"></span>
                        <span class="skel skel-line-sm" style="width:45%;"></span>
                    </div>
                </div>
            `).join('');
        }
        const opsHost = document.getElementById('cal-ops-body');
        if (opsHost) {
            opsHost.innerHTML = `
                <div class="cal-sum-kpis" aria-hidden="true">
                    <span class="skel" style="height:44px;border-radius:9px;"></span>
                    <span class="skel" style="height:44px;border-radius:9px;"></span>
                    <span class="skel" style="height:44px;border-radius:9px;"></span>
                </div>
                <span class="skel skel-line" style="width:100%;margin-top:8px;" aria-hidden="true"></span>
            `;
        }
    } else {
        renderCategoryFilters();
        renderSidebarOperations();
    }

    renderMainGrid();
    startNowIndicatorTimer();
}

export async function refreshCalendar({ force = false } = {}) {
    if (force) {
        resetCalendarStoreCache();
        invalidateMiniCalendar();
        invalidateSidebarCache();
        invalidateTimeGridCache();
    }
    try {
        await ensureVisibleRangeLoaded({ force });
    } finally {
        adminState.loading.calendar = false;
        invalidateSidebarCache();
        if (adminState.activeView === 'calendar') {
            renderCalendarView();
        }
    }
}

async function navigateCalendarTo(nextAnchorDate, { syncMini = true } = {}) {
    const cal = adminState.calendar;
    cal.anchorDate = nextAnchorDate;
    cal.month = getMonthKey(nextAnchorDate);
    if (syncMini) cal.miniMonth = cal.month;

    renderCalendarView();
    try {
        const fetched = await ensureVisibleRangeLoaded();
        if (fetched && adminState.activeView === 'calendar') {
            renderCalendarView();
        }
    } catch (err) {
        showToast(err.message || 'Errore caricamento turni.', 'err');
    }
}

function setMobileSidebarOpen(open) {
    const sidebar = document.getElementById('cal-sidebar');
    const backdrop = document.getElementById('cal-sidebar-backdrop');
    sidebar?.classList.toggle('is-open', !!open);
    backdrop?.classList.toggle('hidden', !open);
}

async function applyBrushToSlot(isoDate, snappedStartMin = null, forceDefaultTimes = false) {
    const cal = adminState.calendar;
    const tpl = getTemplateMap().get(cal.brushTemplateId);
    if (!tpl) return;

    let custom_start = null;
    let custom_end = null;

    if (!forceDefaultTimes && cal.brushUseSlotTime && snappedStartMin !== null && tpl.start_time && tpl.end_time) {
        const ts = timeToMinutes(tpl.start_time);
        const te = timeToMinutes(tpl.end_time);
        const dur = (ts !== null && te !== null && te > ts) ? (te - ts) : 60;
        const endMin = Math.min(23 * 60 + 30, snappedStartMin + dur);
        custom_start = minutesToTime(snappedStartMin);
        custom_end = minutesToTime(endMin);
    }

    try {
        await optimisticCreateEntry({
            template_id: tpl.id,
            shift_date: isoDate,
            custom_start,
            custom_end,
            note: '',
            client_id: null,
        }, handleLocalDataChange);
    } catch (_) {}
}

export function initCalendarEvents() {
    initCalendarModals(handleLocalDataChange);

    // Navigazione Top Header (< | Oggi | >)
    document.getElementById('cal-nav-prev')?.addEventListener('click', () => {
        const cal = adminState.calendar;
        navigateCalendarTo(stepAnchorDate(cal.viewMode, cal.anchorDate, -1));
    });

    document.getElementById('cal-nav-next')?.addEventListener('click', () => {
        const cal = adminState.calendar;
        navigateCalendarTo(stepAnchorDate(cal.viewMode, cal.anchorDate, 1));
    });

    document.getElementById('cal-nav-today')?.addEventListener('click', () => {
        navigateCalendarTo(getLocalIsoDate());
    });

    // Segmented control cambio vista (Giorno | Settimana | Feriali | Mese)
    document.getElementById('cal-view-switch')?.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-cal-view]');
        if (!btn) return;
        const nextView = btn.dataset.calView;
        if (adminState.calendar.viewMode === nextView) return;

        adminState.calendar.viewMode = nextView;
        invalidateMiniCalendar();
        invalidateSidebarCache();
        invalidateTimeGridCache();
        renderCalendarView();

        try {
            const fetched = await ensureVisibleRangeLoaded();
            if (fetched && adminState.activeView === 'calendar') {
                renderCalendarView();
            }
        } catch (err) {
            showToast(err.message || 'Errore caricamento vista.', 'err');
        }
    });

    // Azioni Header: Rotazioni, Esporta PDF, Mobile Sidebar Toggle
    document.getElementById('cal-rotation-btn')?.addEventListener('click', openRotationModal);

    document.getElementById('cal-export-pdf-btn')?.addEventListener('click', () => {
        const cal = adminState.calendar;
        const monthEntries = getEntriesForMonth(cal.month);
        const summary = getMonthSummary(cal.month);
        exportCalendarMonthPdf(
            formatMonthTitle(cal.month),
            adminState.trainer?.name || 'Coach',
            cal.templates,
            monthEntries,
            summary
        );
    });

    document.getElementById('cal-sidebar-toggle-btn')?.addEventListener('click', () => {
        const sidebar = document.getElementById('cal-sidebar');
        setMobileSidebarOpen(!sidebar?.classList.contains('is-open'));
    });

    document.getElementById('cal-sidebar-backdrop')?.addEventListener('click', () => {
        setMobileSidebarOpen(false);
    });

    // CTA Primario Sidebar: + Nuovo turno (precompilato sul giorno selezionato)
    document.getElementById('cal-new-entry-cta')?.addEventListener('click', () => {
        setMobileSidebarOpen(false);
        openEntryModal({ date: adminState.calendar.anchorDate });
    });

    // Crea nuova tipologia turno dalla sezione Categorie
    document.getElementById('cal-new-tpl-btn')?.addEventListener('click', () => {
        setMobileSidebarOpen(false);
        openTemplateModal(null);
    });

    // Mini-Calendario: cambio mese (▲/▼) o jump a una data
    document.getElementById('cal-mini-calendar')?.addEventListener('click', async (e) => {
        const arrowBtn = e.target.closest('[data-mini-step]');
        if (arrowBtn) {
            const delta = Number(arrowBtn.dataset.miniStep) || 0;
            adminState.calendar.miniMonth = shiftMonthKey(adminState.calendar.miniMonth, delta);
            renderMiniCalendar();
            try {
                const fetched = await ensureVisibleRangeLoaded();
                if (fetched) renderMiniCalendar();
            } catch (_) {}
            return;
        }

        const dayBtn = e.target.closest('[data-mini-date]');
        if (dayBtn) {
            setMobileSidebarOpen(false);
            await navigateCalendarTo(dayBtn.dataset.miniDate, { syncMini: true });
        }
    });

    // Filtri categorie (checkbox + edit tipologia)
    document.getElementById('cal-categories-list')?.addEventListener('change', (e) => {
        const chk = e.target.closest('[data-cal-toggle-cat]');
        if (!chk) return;
        const tplId = chk.dataset.calToggleCat;
        if (chk.checked) {
            adminState.calendar.hiddenTemplateIds.delete(tplId);
        } else {
            adminState.calendar.hiddenTemplateIds.add(tplId);
        }
        invalidateMiniCalendar();
        invalidateSidebarCache();
        renderMiniCalendar();
        renderCategoryFilters();
        invalidateTimeGridCache();
        renderMainGrid({ forceFull: true });
    });

    document.getElementById('cal-categories-list')?.addEventListener('click', (e) => {
        const editBtn = e.target.closest('[data-cal-edit-tpl]');
        if (!editBtn) return;
        e.preventDefault();
        e.stopPropagation();
        const tpl = getTemplateMap().get(editBtn.dataset.calEditTpl);
        if (tpl) openTemplateModal(tpl);
    });

    // Tab operativa Sidebar (Riepilogo mese | Pennello)
    document.getElementById('cal-ops-tabs')?.addEventListener('click', (e) => {
        const tabBtn = e.target.closest('[data-cal-ops-tab]');
        if (!tabBtn) return;
        adminState.calendar.sidebarTab = tabBtn.dataset.calOpsTab;
        renderSidebarOperations();
    });

    document.getElementById('cal-ops-body')?.addEventListener('click', (e) => {
        if (e.target.closest('[data-cal-clear-brush]')) {
            adminState.calendar.brushTemplateId = null;
            renderSidebarOperations();
            invalidateTimeGridCache();
            renderMainGrid({ forceFull: true });
            return;
        }

        const brushBtn = e.target.closest('[data-cal-brush]');
        if (brushBtn) {
            const id = brushBtn.dataset.calBrush;
            adminState.calendar.brushTemplateId = adminState.calendar.brushTemplateId === id ? null : id;
            renderSidebarOperations();
            invalidateTimeGridCache();
            renderMainGrid({ forceFull: true });
        }
    });

    document.getElementById('cal-ops-body')?.addEventListener('change', (e) => {
        if (e.target.id === 'cal-brush-slot-time') {
            adminState.calendar.brushUseSlotTime = e.target.checked;
        }
    });

    // Delegazione unica ad alte prestazioni sull'area griglia principale
    document.getElementById('cal-main-grid-host')?.addEventListener('click', async (e) => {
        // 1. Click su un blocco turno esistente (Time Grid, All-Day o Mese)
        const entryBtn = e.target.closest('[data-cal-entry-id]');
        if (entryBtn) {
            e.stopPropagation();
            const entryId = entryBtn.dataset.calEntryId;
            if (String(entryId).startsWith('tmp_')) return;
            openEntryModal({ entryId });
            return;
        }

        // 2. Click su intestazione colonna giorno -> seleziona data (o passa a vista Giorno se già selezionata)
        const headBtn = e.target.closest('[data-head-date]');
        if (headBtn) {
            const iso = headBtn.dataset.headDate;
            if (adminState.calendar.anchorDate === iso && adminState.calendar.viewMode !== 'day') {
                adminState.calendar.viewMode = 'day';
            }
            await navigateCalendarTo(iso);
            return;
        }

        // 3. Click su numero giorno in vista Mese -> salta a vista Giorno
        const jumpDayBtn = e.target.closest('[data-jump-day]');
        if (jumpDayBtn) {
            e.stopPropagation();
            adminState.calendar.viewMode = 'day';
            await navigateCalendarTo(jumpDayBtn.dataset.jumpDay);
            return;
        }

        // 4. Click su fascia "Tutto il giorno / Senza orario"
        const allDayCell = e.target.closest('[data-allday-date]');
        if (allDayCell) {
            const iso = allDayCell.dataset.alldayDate;
            if (adminState.calendar.brushTemplateId) {
                await applyBrushToSlot(iso, null, true);
            } else {
                openEntryModal({ date: iso, forceAllDay: true });
            }
            return;
        }

        // 5. Click su slot orario vuoto nella Time Grid
        const tgCol = e.target.closest('.cal-tg-col[data-tg-date]');
        if (tgCol) {
            const iso = tgCol.dataset.tgDate;
            const rect = tgCol.getBoundingClientRect();
            const offsetY = Math.max(0, e.clientY - rect.top);
            const rawMin = GRID_START_MIN + (offsetY / HOUR_HEIGHT_PX) * 60;
            const snappedMin = Math.max(
                GRID_START_MIN,
                Math.min(GRID_END_MIN - 30, Math.floor(rawMin / 30) * 30)
            );

            if (adminState.calendar.brushTemplateId) {
                await applyBrushToSlot(iso, snappedMin, false);
            } else {
                openEntryModal({
                    date: iso,
                    startTime: minutesToTime(snappedMin),
                });
            }
            return;
        }

        // 6. Click su cella giorno nella vista Mese compatta
        const monthCell = e.target.closest('.cal-month-cell[data-month-date]');
        if (monthCell) {
            const iso = monthCell.dataset.monthDate;
            if (adminState.calendar.brushTemplateId) {
                await applyBrushToSlot(iso, null, true);
            } else {
                openEntryModal({ date: iso });
            }
        }
    });
}