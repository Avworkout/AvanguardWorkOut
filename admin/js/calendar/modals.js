/* ====================================================================
   AVANGUARD PT v3.2 — CALENDAR MODALS (ENTRY QUICK-EDIT, TEMPLATE, ROTATION)
   ==================================================================== */

import { adminState, escapeHtml, formatEur, openModal, closeModal, showToast } from '../state.js';
import {
    getEffectiveTimes,
    computeEntryStats,
    timeToMinutes,
    minutesToTime,
} from './utils.js';
import {
    getTemplateMap,
    getEntryById,
    optimisticCreateEntry,
    optimisticUpdateEntry,
    optimisticDeleteEntry,
    optimisticSaveTemplate,
    optimisticDeleteTemplate,
    applyRotationAndMerge,
} from './store.js';

function populateEntryModalSelects(selectedTplId = '', selectedClientId = '') {
    const tplSel = document.getElementById('entry-form-template');
    if (tplSel) {
        tplSel.innerHTML = adminState.calendar.templates.map(t => {
            const timeTxt = (t.start_time && t.end_time)
                ? ` (${t.start_time.slice(0, 5)}–${t.end_time.slice(0, 5)})`
                : ' (Tutto il giorno)';
            return `<option value="${escapeHtml(t.id)}" ${t.id === selectedTplId ? 'selected' : ''}>${escapeHtml(t.label)}${escapeHtml(timeTxt)}</option>`;
        }).join('');
    }

    const clientSel = document.getElementById('entry-form-client');
    if (clientSel) {
        const opts = [
            '<option value="">— Nessun cliente collegato —</option>',
            ...(adminState.clients || []).map(c =>
                `<option value="${escapeHtml(c.id)}" ${c.id === selectedClientId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
            ),
        ];
        clientSel.innerHTML = opts.join('');
    }
}

function updateEntryModalLiveStats() {
    const badge = document.getElementById('entry-form-stats-badge');
    if (!badge) return;

    const tplId = document.getElementById('entry-form-template')?.value || '';
    const tpl = getTemplateMap().get(tplId) || null;
    const isAllDay = document.getElementById('entry-form-allday')?.checked;
    const customStart = isAllDay ? null : (document.getElementById('entry-form-start')?.value || null);
    const customEnd = isAllDay ? null : (document.getElementById('entry-form-end')?.value || null);

    const stats = computeEntryStats({ custom_start: customStart, custom_end: customEnd }, isAllDay ? { ...tpl, start_time: null, end_time: null } : tpl);
    const color = tpl?.color || '#e2b83b';

    badge.innerHTML = `
        <span class="cal-entry-stat-dot" style="background:${escapeHtml(color)};"></span>
        <span>${isAllDay ? 'Tutto il giorno' : `${stats.hours} h nette`}</span>
        ${stats.estimated_pay > 0 ? `<span>· <strong>${formatEur(stats.estimated_pay)}</strong></span>` : ''}
    `;
}

function syncAllDayInputs(isAllDay) {
    const timesRow = document.getElementById('entry-form-times-row');
    const startInp = document.getElementById('entry-form-start');
    const endInp = document.getElementById('entry-form-end');
    timesRow?.classList.toggle('is-disabled', !!isAllDay);
    if (startInp) startInp.disabled = !!isAllDay;
    if (endInp) endInp.disabled = !!isAllDay;
    updateEntryModalLiveStats();
}

export function openEntryModal({ entryId = null, date = null, startTime = null, endTime = null, forceAllDay = false } = {}) {
    const cal = adminState.calendar;
    if (cal.templates.length === 0) {
        showToast('Crea prima almeno una tipologia di turno (es. Studio, PT, Riposo).');
        openTemplateModal(null);
        return;
    }

    const existing = entryId ? getEntryById(entryId) : null;
    const isEdit = !!existing;
    const tplMap = getTemplateMap();

    const defaultTpl = isEdit
        ? (tplMap.get(existing.template_id) || cal.templates[0])
        : (cal.templates.find(t => t.id === cal.brushTemplateId) || cal.templates[0]);

    populateEntryModalSelects(defaultTpl.id, isEdit ? (existing.client_id || '') : '');

    document.getElementById('shift-entry-modal-title').textContent = isEdit
        ? `Modifica turno · ${defaultTpl.label}`
        : 'Nuovo turno';
    document.getElementById('entry-form-id').value = isEdit ? existing.id : '';
    document.getElementById('entry-form-date').value = isEdit ? existing.shift_date : (date || cal.anchorDate);
    document.getElementById('entry-form-note').value = isEdit ? (existing.note || '') : '';
    document.getElementById('entry-form-delete-btn')?.classList.toggle('hidden', !isEdit);

    let effStart = startTime;
    let effEnd = endTime;
    let isAllDay = forceAllDay;

    if (isEdit) {
        const eff = getEffectiveTimes(existing, defaultTpl);
        effStart = eff.start;
        effEnd = eff.end;
        isAllDay = !effStart || !effEnd;
    } else if (!forceAllDay && !effStart) {
        if (defaultTpl.start_time && defaultTpl.end_time) {
            effStart = defaultTpl.start_time.slice(0, 5);
            effEnd = defaultTpl.end_time.slice(0, 5);
        } else {
            isAllDay = true;
        }
    } else if (!forceAllDay && effStart && !effEnd) {
        const sMin = timeToMinutes(effStart);
        let dur = 60;
        if (defaultTpl.start_time && defaultTpl.end_time) {
            const ts = timeToMinutes(defaultTpl.start_time);
            const te = timeToMinutes(defaultTpl.end_time);
            if (ts !== null && te !== null && te > ts) dur = te - ts;
        }
        effEnd = minutesToTime(Math.min(23 * 60 + 30, (sMin ?? 540) + dur));
    }

    const allDayChk = document.getElementById('entry-form-allday');
    if (allDayChk) allDayChk.checked = isAllDay;
    document.getElementById('entry-form-start').value = isAllDay ? '' : (effStart || '09:00');
    document.getElementById('entry-form-end').value = isAllDay ? '' : (effEnd || '10:00');

    syncAllDayInputs(isAllDay);
    openModal('shift-entry-modal');
}

export function openTemplateModal(existingTpl = null) {
    const isEdit = !!existingTpl;
    document.getElementById('shift-tpl-modal-title').textContent = isEdit
        ? `Modifica tipologia: ${existingTpl.label}`
        : 'Nuova tipologia turno';
    document.getElementById('tpl-form-id').value = isEdit ? existingTpl.id : '';
    document.getElementById('tpl-form-label').value = isEdit ? existingTpl.label : '';
    document.getElementById('tpl-form-color').value = isEdit ? existingTpl.color : '#e2b83b';
    document.getElementById('tpl-form-start').value = isEdit && existingTpl.start_time ? existingTpl.start_time.slice(0, 5) : '';
    document.getElementById('tpl-form-end').value = isEdit && existingTpl.end_time ? existingTpl.end_time.slice(0, 5) : '';
    document.getElementById('tpl-form-break').value = isEdit ? String(existingTpl.break_minutes || 0) : '0';
    document.getElementById('tpl-form-pay-type').value = isEdit ? (existingTpl.pay_type || 'none') : 'none';
    document.getElementById('tpl-form-pay-rate').value = isEdit ? String(existingTpl.pay_rate || 0) : '0';
    document.getElementById('tpl-form-delete-btn')?.classList.toggle('hidden', !isEdit);

    openModal('shift-template-modal');
}

export function openRotationModal() {
    const cal = adminState.calendar;
    if (cal.templates.length === 0) {
        showToast('Crea prima almeno una tipologia di turno.', 'err');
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

export function initCalendarModals(onChange) {
    // Cambio tipologia dentro modale turno -> aggiorna orari default se in creazione e aggiorna stima
    document.getElementById('entry-form-template')?.addEventListener('change', (e) => {
        const isEdit = !!document.getElementById('entry-form-id').value.trim();
        const tpl = getTemplateMap().get(e.target.value);
        if (!isEdit && tpl) {
            const allDayChk = document.getElementById('entry-form-allday');
            if (!tpl.start_time || !tpl.end_time) {
                if (allDayChk) allDayChk.checked = true;
                syncAllDayInputs(true);
            } else {
                const startInp = document.getElementById('entry-form-start');
                const endInp = document.getElementById('entry-form-end');
                if (allDayChk?.checked) {
                    allDayChk.checked = false;
                    syncAllDayInputs(false);
                    startInp.value = tpl.start_time.slice(0, 5);
                    endInp.value = tpl.end_time.slice(0, 5);
                } else if (startInp?.value) {
                    const sMin = timeToMinutes(startInp.value);
                    const ts = timeToMinutes(tpl.start_time);
                    const te = timeToMinutes(tpl.end_time);
                    if (sMin !== null && ts !== null && te !== null && te > ts) {
                        endInp.value = minutesToTime(Math.min(23 * 60 + 30, sMin + (te - ts)));
                    }
                }
            }
        }
        updateEntryModalLiveStats();
    });

    document.getElementById('entry-form-allday')?.addEventListener('change', (e) => {
        syncAllDayInputs(e.target.checked);
    });

    document.getElementById('entry-form-start')?.addEventListener('input', updateEntryModalLiveStats);
    document.getElementById('entry-form-end')?.addEventListener('input', updateEntryModalLiveStats);

    // Quick-edit della tipologia direttamente dalla modale turno
    document.getElementById('entry-form-edit-tpl-btn')?.addEventListener('click', () => {
        const tplId = document.getElementById('entry-form-template')?.value;
        const tpl = getTemplateMap().get(tplId);
        if (!tpl) return;
        closeModal('shift-entry-modal');
        openTemplateModal(tpl);
    });

    // Submit creazione / modifica singolo turno (Optimistic UI)
    document.getElementById('shift-entry-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('entry-form-id').value.trim();
        const template_id = document.getElementById('entry-form-template').value;
        const shift_date = document.getElementById('entry-form-date').value;
        const isAllDay = document.getElementById('entry-form-allday').checked;
        const rawStart = document.getElementById('entry-form-start').value || null;
        const rawEnd = document.getElementById('entry-form-end').value || null;
        const client_id = document.getElementById('entry-form-client').value || null;
        const note = document.getElementById('entry-form-note').value.trim();

        const tpl = getTemplateMap().get(template_id);
        let custom_start = isAllDay ? null : rawStart;
        let custom_end = isAllDay ? null : rawEnd;

        // Se coincidono esattamente con gli orari default del template, salva null per mantenerlo legato al template
        if (!isAllDay && tpl?.start_time && tpl?.end_time) {
            if (custom_start === tpl.start_time.slice(0, 5) && custom_end === tpl.end_time.slice(0, 5)) {
                custom_start = null;
                custom_end = null;
            }
        }

        closeModal('shift-entry-modal');

        try {
            if (id) {
                await optimisticUpdateEntry(id, {
                    template_id,
                    shift_date,
                    custom_start,
                    custom_end,
                    client_id,
                    note,
                }, onChange);
                showToast('Turno aggiornato.');
            } else {
                await optimisticCreateEntry({
                    template_id,
                    shift_date,
                    custom_start,
                    custom_end,
                    client_id,
                    note,
                }, onChange);
            }
        } catch (_) {}
    });

    // Elimina singolo turno in 1 click (Optimistic UI)
    document.getElementById('entry-form-delete-btn')?.addEventListener('click', async () => {
        const id = document.getElementById('entry-form-id').value.trim();
        if (!id) return;
        closeModal('shift-entry-modal');
        try {
            await optimisticDeleteEntry(id, onChange);
            showToast('Turno rimosso.');
        } catch (_) {}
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

        closeModal('shift-template-modal');
        try {
            await optimisticSaveTemplate(id || null, payload, onChange);
            showToast(id ? 'Tipologia aggiornata.' : 'Nuova tipologia creata.');
        } catch (_) {}
    });

    document.getElementById('tpl-form-delete-btn')?.addEventListener('click', async () => {
        const id = document.getElementById('tpl-form-id').value.trim();
        if (!id || !confirm('Eliminare questa tipologia e tutti i turni associati?')) return;
        closeModal('shift-template-modal');
        try {
            await optimisticDeleteTemplate(id, onChange);
            showToast('Tipologia eliminata.');
        } catch (_) {}
    });

    // Rotazioni multi-settimana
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
            const res = await applyRotationAndMerge({ start_date, weeks, pattern }, onChange);
            closeModal('shift-rotation-modal');
            showToast(`Inseriti ${res.inserted_count || 0} turni in rotazione.`);
        } catch (err) {
            showToast(err.message || 'Errore applicazione rotazione.', 'err');
        }
    });
}