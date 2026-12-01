/* ====================================================================
   AVANGUARD PT v3.1 — CALENDARIO SUPERSHIFT (MULTI-TURNO & PENNELLO)
   ==================================================================== */

import { api } from './api.js';
import {
    adminState,
    escapeHtml,
    formatEur,
    openModal,
    closeModal,
    showToast,
} from './state.js';
import { exportCalendarMonthPdf } from './plan-pdf.js';

import getLocalIsoDate from './state.js'

function formatMonthTitle(ym) {
    const [y, m] = ym.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, 1));
    return dt.toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function shiftMonth(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m - 1) + delta, 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function renderCalendarView() {
    const cal = adminState.calendar;
    const labelEl = document.getElementById('cal-month-label');
    if (labelEl) labelEl.textContent = formatMonthTitle(cal.month);

    const clearBrushBtn = document.getElementById('cal-clear-brush-btn');
    if (clearBrushBtn) clearBrushBtn.classList.toggle('hidden', !cal.brushTemplateId);

    const tplMap = new Map(cal.templates.map(t => [t.id, t]));

    // 1. Pannello template turni (modalità pennello)
    const tplHost = document.getElementById('cal-templates-list');
    if (tplHost) {
        if (cal.templates.length === 0) {
            tplHost.innerHTML = '<div class="empty-state-box" style="grid-column:1/-1;">Crea il tuo primo turno con <strong>+ Nuovo turno</strong>.</div>';
        } else {
            tplHost.innerHTML = cal.templates.map((t) => {
                const isBrush = cal.brushTemplateId === t.id;
                const timeText = (t.start_time && t.end_time)
                    ? `${t.start_time.slice(0, 5)}–${t.end_time.slice(0, 5)}`
                    : 'Senza orario';
                const payText = t.pay_type === 'hourly'
                    ? ` · ${formatEur(t.pay_rate)}/h`
                    : (t.pay_type === 'fixed' ? ` · ${formatEur(t.pay_rate)}` : '');

                return `
                    <div class="cal-tpl-chip ${isBrush ? 'is-brush' : ''}" data-cal-brush="${escapeHtml(t.id)}">
                        <div class="cal-tpl-top">
                            <span class="cal-tpl-swatch" style="background:${escapeHtml(t.color)};">${escapeHtml(t.label)}</span>
                            <button type="button" class="cal-tpl-edit-btn" data-cal-edit-tpl="${escapeHtml(t.id)}" title="Modifica turno">✎</button>
                        </div>
                        <div class="cal-tpl-meta">${escapeHtml(timeText)}${escapeHtml(payText)}</div>
                    </div>
                `;
            }).join('');
        }
    }

    // 2. Griglia mensile Lun-Dom
    const gridEl = document.getElementById('cal-days-grid');
    if (gridEl) {
        const [year, month] = cal.month.split('-').map(Number);
        const firstDayUtc = new Date(Date.UTC(year, month - 1, 1));
        const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
        // Lunedì = 0 ... Domenica = 6
        const leadingBlanks = (firstDayUtc.getUTCDay() + 6) % 7;
        const todayIso = getLocalIsoDate().slice(0, 10);

        const entriesByDate = new Map();
        for (const e of cal.entries) {
            if (!entriesByDate.has(e.shift_date)) entriesByDate.set(e.shift_date, []);
            entriesByDate.get(e.shift_date).push(e);
        }

        const recontactDates = new Map();
        for (const r of cal.recontactMarkers || []) {
            const k = String(r.recontact_date || '').slice(0, 10);
            if (!recontactDates.has(k)) recontactDates.set(k, []);
            recontactDates.get(k).push(r.title || 'Scadenza scheda');
        }

        let html = '';
        for (let i = 0; i < leadingBlanks; i++) {
            html += '<div class="cal-day-cell is-empty"></div>';
        }

        for (let day = 1; day <= daysInMonth; day++) {
            const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const isToday = iso === todayIso;
            const dayEntries = entriesByDate.get(iso) || [];
            const recList = recontactDates.get(iso) || [];
            const recDot = recList.length > 0
                ? `<span class="cal-recontact-dot" title="Scadenza scheda: ${escapeHtml(recList.join(', '))}"></span>`
                : '';

            const pillsHtml = dayEntries.map((ent) => {
                const tpl = tplMap.get(ent.template_id);
                const bg = tpl?.color || '#475569';
                const lbl = tpl?.label || 'Turno';
                return `
                    <button type="button" class="cal-shift-pill" style="background:${escapeHtml(bg)};" data-cal-del-entry="${escapeHtml(ent.id)}" title="Clicca per rimuovere questo turno">
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(lbl)}</span>
                        <span style="opacity:0.75;font-size:10px;">×</span>
                    </button>
                `;
            }).join('');

            html += `
                <div class="cal-day-cell ${isToday ? 'is-today' : ''} ${cal.brushTemplateId ? 'brush-active' : ''}" data-cal-date="${iso}">
                    <div class="cal-day-top">
                        <span class="cal-day-num">${day}</span>
                        ${recDot}
                    </div>
                    ${pillsHtml}
                </div>
            `;
        }

        gridEl.innerHTML = html;
    }

    // 3. Riepilogo mese
    const sumEl = document.getElementById('cal-month-summary');
    if (sumEl) {
        const s = cal.summary || { total_entries: 0, total_hours: 0, estimated_pay: 0, by_template: [] };
        const maxCount = Math.max(1, ...(s.by_template || []).map(x => x.count || 0));

        sumEl.innerHTML = `
            <div class="cal-sum-row">
                <span style="color:var(--text-muted);">Ore lavorate</span>
                <strong class="tabular-nums">${s.total_hours || 0} h</strong>
            </div>
            <div class="cal-sum-row">
                <span style="color:var(--text-muted);">Turni totali</span>
                <strong class="tabular-nums">${s.total_entries || 0}</strong>
            </div>
            <div class="cal-sum-row">
                <span style="color:var(--text-muted);">Stima incasso turni</span>
                <strong class="tabular-nums" style="color:var(--amber);">${formatEur(s.estimated_pay || 0)}</strong>
            </div>
            <div style="border-top:1px solid var(--glass-border);padding-top:10px;display:flex;flex-direction:column;gap:8px;">
                ${(s.by_template || []).map(row => `
                    <div>
                        <div class="cal-sum-row" style="font-size:11.5px;">
                            <span>${escapeHtml(row.label)}</span>
                            <span class="tabular-nums" style="color:var(--text-muted);">${row.count}x · ${row.hours}h</span>
                        </div>
                        <div class="cal-sum-bar">
                            <div class="cal-sum-fill" style="width:${Math.round((row.count / maxCount) * 100)}%;background:${escapeHtml(row.color)};"></div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    }
}

export async function refreshCalendar() {
    const res = await api.getShifts(adminState.calendar.month);
    adminState.calendar.templates = Array.isArray(res?.templates) ? res.templates : [];
    adminState.calendar.entries = Array.isArray(res?.entries) ? res.entries : [];
    adminState.calendar.recontactMarkers = Array.isArray(res?.recontact_markers) ? res.recontact_markers : [];
    adminState.calendar.summary = res?.summary || { total_entries: 0, total_hours: 0, estimated_pay: 0, by_template: [] };

    if (adminState.activeView === 'calendar') {
        renderCalendarView();
    }
}

function openTemplateModal(existingTpl = null) {
    const isEdit = !!existingTpl;
    document.getElementById('shift-tpl-modal-title').textContent = isEdit ? `Modifica: ${existingTpl.label}` : 'Nuovo turno';
    document.getElementById('tpl-form-id').value = isEdit ? existingTpl.id : '';
    document.getElementById('tpl-form-label').value = isEdit ? existingTpl.label : '';
    document.getElementById('tpl-form-color').value = isEdit ? existingTpl.color : '#eab308';
    document.getElementById('tpl-form-start').value = isEdit && existingTpl.start_time ? existingTpl.start_time.slice(0, 5) : '';
    document.getElementById('tpl-form-end').value = isEdit && existingTpl.end_time ? existingTpl.end_time.slice(0, 5) : '';
    document.getElementById('tpl-form-break').value = isEdit ? String(existingTpl.break_minutes || 0) : '0';
    document.getElementById('tpl-form-pay-type').value = isEdit ? (existingTpl.pay_type || 'none') : 'none';
    document.getElementById('tpl-form-pay-rate').value = isEdit ? String(existingTpl.pay_rate || 0) : '0';
    document.getElementById('tpl-form-delete-btn')?.classList.toggle('hidden', !isEdit);

    openModal('shift-template-modal');
}

function openRotationModal() {
    const cal = adminState.calendar;
    if (cal.templates.length === 0) {
        showToast('Crea prima almeno un template turno.', 'err');
        return;
    }

    document.getElementById('rot-start-date').value = `${cal.month}-01`;
    document.getElementById('rot-weeks-count').value = '4';

    const dayNames = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
    const opts = [
        '<option value="">— Nessun turno —</option>',
        ...cal.templates.map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.label)}</option>`),
    ].join('');

    const host = document.getElementById('rot-days-selectors');
    if (host) {
        host.innerHTML = dayNames.map((dName, idx) => `
            <div class="rot-day-item">
                <label class="field-label" style="margin:0;">${dName}</label>
                <select class="input-field" data-rot-day="${idx}">${opts}</select>
            </div>
        `).join('');
    }
    openModal('shift-rotation-modal');
}

export function initCalendarEvents() {
    document.getElementById('cal-prev-month')?.addEventListener('click', async () => {
        adminState.calendar.month = shiftMonth(adminState.calendar.month, -1);
        try { await refreshCalendar(); } catch (err) { showToast(err.message || 'Errore caricamento mese.', 'err'); }
    });

    document.getElementById('cal-next-month')?.addEventListener('click', async () => {
        adminState.calendar.month = shiftMonth(adminState.calendar.month, 1);
        try { await refreshCalendar(); } catch (err) { showToast(err.message || 'Errore caricamento mese.', 'err'); }
    });

    document.getElementById('cal-new-tpl-btn')?.addEventListener('click', () => openTemplateModal(null));
    document.getElementById('cal-rotation-btn')?.addEventListener('click', openRotationModal);

    document.getElementById('cal-clear-brush-btn')?.addEventListener('click', () => {
        adminState.calendar.brushTemplateId = null;
        renderCalendarView();
    });

    document.getElementById('cal-export-pdf-btn')?.addEventListener('click', () => {
        const cal = adminState.calendar;
        exportCalendarMonthPdf(
            formatMonthTitle(cal.month),
            adminState.trainer?.name || 'Coach',
            cal.templates,
            cal.entries,
            cal.summary
        );
    });

    // Selezione pennello o modifica template
    document.getElementById('cal-templates-list')?.addEventListener('click', (e) => {
        const editBtn = e.target.closest('[data-cal-edit-tpl]');
        if (editBtn) {
            e.stopPropagation();
            const tpl = adminState.calendar.templates.find(t => t.id === editBtn.dataset.calEditTpl);
            if (tpl) openTemplateModal(tpl);
            return;
        }

        const chip = e.target.closest('[data-cal-brush]');
        if (chip) {
            const id = chip.dataset.calBrush;
            adminState.calendar.brushTemplateId = adminState.calendar.brushTemplateId === id ? null : id;
            renderCalendarView();
        }
    });

    // Click sui giorni (applica pennello) o su una pillola (rimuovi turno)
    document.getElementById('cal-days-grid')?.addEventListener('click', async (e) => {
        const delPill = e.target.closest('[data-cal-del-entry]');
        if (delPill) {
            e.stopPropagation();
            try {
                await api.deleteShiftEntry(delPill.dataset.calDelEntry);
                await refreshCalendar();
            } catch (err) {
                showToast(err.message || 'Errore rimozione turno.', 'err');
            }
            return;
        }

        const cell = e.target.closest('[data-cal-date]');
        if (!cell) return;
        const brushId = adminState.calendar.brushTemplateId;
        if (!brushId) {
            showToast('Seleziona prima un turno nel pannello "Turni" a destra.');
            return;
        }

        try {
            await api.createShiftEntry({
                template_id: brushId,
                shift_date: cell.dataset.calDate,
            });
            await refreshCalendar();
        } catch (err) {
            showToast(err.message || 'Errore aggiunta turno.', 'err');
        }
    });

    // Salva / elimina template turno
    document.getElementById('shift-template-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('tpl-form-id').value.trim();
        const payload = {
            label: document.getElementById('tpl-form-label').value.trim(),
            color: document.getElementById('tpl-form-color').value,
            start_time: document.getElementById('tpl-form-start').value || null,
            end_time: document.getElementById('tpl-form-end').value || null,
            break_minutes: parseInt(document.getElementById('tpl-form-break').value, 10) || 0,
            pay_type: document.getElementById('tpl-form-pay-type').value,
            pay_rate: Number(document.getElementById('tpl-form-pay-rate').value) || 0,
        };

        try {
            if (id) {
                await api.updateShiftTemplate({ id, ...payload });
                showToast('Turno aggiornato.');
            } else {
                await api.createShiftTemplate(payload);
                showToast('Nuovo turno creato.');
            }
            closeModal('shift-template-modal');
            await refreshCalendar();
        } catch (err) {
            showToast(err.message || 'Errore salvataggio turno.', 'err');
        }
    });

    document.getElementById('tpl-form-delete-btn')?.addEventListener('click', async () => {
        const id = document.getElementById('tpl-form-id').value.trim();
        if (!id || !confirm('Eliminare questo template e tutti i turni associati?')) return;
        try {
            await api.deleteShiftTemplate(id);
            if (adminState.calendar.brushTemplateId === id) adminState.calendar.brushTemplateId = null;
            closeModal('shift-template-modal');
            await refreshCalendar();
            showToast('Template eliminato.');
        } catch (err) {
            showToast(err.message || 'Errore eliminazione template.', 'err');
        }
    });

    // Applica rotazione multi-settimana
    document.getElementById('shift-rotation-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const start_date = document.getElementById('rot-start-date').value;
        const weeks = parseInt(document.getElementById('rot-weeks-count').value, 10) || 1;
        const pattern = Array.from(document.querySelectorAll('[data-rot-day]')).map((sel) => ({
            template_id: sel.value || null,
        }));

        if (!pattern.some(p => p.template_id)) {
            showToast('Seleziona almeno un giorno nello schema.', 'err');
            return;
        }

        try {
            const res = await api.rotateShifts({ start_date, weeks, pattern });
            closeModal('shift-rotation-modal');
            await refreshCalendar();
            showToast(`Inseriti ${res.inserted_count || 0} turni in rotazione.`);
        } catch (err) {
            showToast(err.message || 'Errore applicazione rotazione.', 'err');
        }
    });
}