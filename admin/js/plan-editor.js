/* ====================================================================
   AVANGUARD PT v3.1 — EDITOR NUOVA SCHEDA 50/50 + ANTEPRIMA APP/PDF
   ==================================================================== */

import { api } from './api.js';
import {
    adminState,
    adminHooks,
    MUSCLE_META,
    MUSCLE_LABEL_MAP,
    getAllExercises,
    escapeHtml,
    openModal,
    closeModal,
    showToast,
} from './state.js';
import { exportPlanToPdf } from './plan-pdf.js';

import getLocalIsoDate from './state.js';


function addDaysIso(isoDate, deltaDays) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return dt.toISOString().slice(0, 10);
}

function makeDefaultDay(index) {
    return {
        id: `d_${Date.now()}_${index}`,
        name: `Giorno ${index + 1}`,
        icon: 'dumbbell',
        isOpen: index === 0,
        exercises: [],
    };
}

function makeExercisePayload(name, target = '3x10', rest = "2'", coachNote = '', totalWeeks = 6) {
    const restsArr = rest ? [rest] : [];
    const obj = {
        id: `e_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        name: name || 'Nuovo esercizio',
        progression: Array(totalWeeks).fill(target || '3x10'),
    };
    if (restsArr.length > 0) obj.rests = restsArr;
    if (coachNote) obj.coachNote = coachNote;
    return obj;
}

export function openPlanEditorForClient(client, existingPlan = null) {
    const ed = adminState.editor;
    const today = getLocalIsoDate();

    ed.isDirty = false;

    ed.clientId = client.id;
    ed.clientName = client.name;
    ed.activeDayIdx = 0;

    if (existingPlan) {
        ed.mode = 'edit';
        ed.planId = existingPlan.id;
        ed.title = existingPlan.title || 'Scheda';
        ed.total_weeks = Number(existingPlan.total_weeks) || 6;
        ed.channel = existingPlan.channel || 'privato';
        ed.price = existingPlan.price != null ? String(existingPlan.price) : '';
        ed.is_paid = !!existingPlan.is_paid;
        ed.start_date = (existingPlan.start_date || today).slice(0, 10);
        ed.recontact_date = (existingPlan.recontact_date || addDaysIso(ed.start_date, ed.total_weeks * 7 - 7)).slice(0, 10);
        ed.days = Array.isArray(existingPlan.days_json) && existingPlan.days_json.length > 0
            ? JSON.parse(JSON.stringify(existingPlan.days_json))
            : [makeDefaultDay(0)];
    } else {
        const nextNum = (client.plans_history?.length || 0) + 1;
        ed.mode = 'create';
        ed.planId = null;
        ed.title = `Scheda ${nextNum}`;
        ed.total_weeks = 6;
        ed.channel = 'privato';
        ed.price = '';
        ed.is_paid = false;
        ed.start_date = today;
        ed.recontact_date = addDaysIso(today, 6 * 7 - 7);
        ed.days = [makeDefaultDay(0)];
    }

    adminHooks.navigateTo('plan-editor');
    syncMetaInputsFromState();
    renderPlanEditorBody();
    renderPlanLivePreview();
}

function syncMetaInputsFromState() {
    const ed = adminState.editor;
    document.getElementById('plan-editor-heading').textContent = ed.mode === 'edit' ? `Modifica: ${ed.title}` : 'Nuova scheda';
    document.getElementById('plan-editor-client-sub').textContent = `Cliente: ${ed.clientName || '—'}`;
    document.getElementById('plan-title-input').value = ed.title;
    document.getElementById('plan-weeks-select').value = String(ed.total_weeks);
    document.getElementById('plan-price-input').value = ed.price;
    document.getElementById('plan-paid-checkbox').checked = !!ed.is_paid;
    document.getElementById('plan-start-date').value = ed.start_date;
    document.getElementById('plan-recontact-date').value = ed.recontact_date;

    document.querySelectorAll('#plan-channel-control [data-plan-channel]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.planChannel === ed.channel);
    });

    const isStudio = ed.channel === 'studio';
    document.getElementById('plan-price-wrap')?.classList.toggle('hidden', isStudio);
    document.getElementById('plan-paid-wrap')?.classList.toggle('hidden', isStudio);
}

export function renderPlanEditorBody() {
    const ed = adminState.editor;
    if (ed.days.length === 0) ed.days.push(makeDefaultDay(0));
    if (ed.activeDayIdx >= ed.days.length) ed.activeDayIdx = ed.days.length - 1;

    const tabsEl = document.getElementById('plan-editor-days-tabs');
    if (tabsEl) {
        tabsEl.innerHTML = ed.days.map((d, idx) => `
            <button type="button" class="day-tab-btn ${idx === ed.activeDayIdx ? 'active' : ''}" data-ed-day-tab="${idx}">
                ${escapeHtml(d.name || `Giorno ${idx + 1}`)}
            </button>
        `).join('');
    }

    const activeDay = ed.days[ed.activeDayIdx];
    const editorHost = document.getElementById('plan-active-day-editor');
    if (!editorHost || !activeDay) return;

    const iconOpts = [
        ['dumbbell', 'Generico'], ['chest', 'Petto'], ['back', 'Dorso'], ['legs', 'Gambe'],
        ['shoulders', 'Spalle'], ['arms', 'Braccia'], ['push', 'Push'], ['pull', 'Pull'],
        ['core', 'Core'], ['fullbody', 'Full Body'], ['cardio', 'Cardio'],
    ];

    const dayExercises = activeDay.exercises || [];
    const exercisesHtml = dayExercises.map((ex, eIdx) => {
        const targetVal = (Array.isArray(ex.progression) && ex.progression[0]) ? ex.progression[0] : (ex.target || '3x10');
        const restVal = Array.isArray(ex.rests) ? ex.rests.filter(Boolean).join(' + ') : '';
        return `
            <div class="ex-editor-row" data-ex-idx="${eIdx}">
                <div class="ex-editor-top">
                    <input type="text" class="input-field" data-ed-ex-field="name" data-ex-idx="${eIdx}" value="${escapeHtml(ex.name || '')}" placeholder="Nome esercizio">
                    <input type="text" class="input-field" data-ed-ex-field="target" data-ex-idx="${eIdx}" value="${escapeHtml(targetVal)}" placeholder="es. 3x8 o 2x4 + 2x6">
                    <input type="text" class="input-field" data-ed-ex-field="rest" data-ex-idx="${eIdx}" value="${escapeHtml(restVal)}" placeholder="Rec. es. 2'">
                    <div style="display:flex;gap:4px;">
                        <button type="button" class="btn btn-ghost btn-sm" data-ed-move-ex="${eIdx}" data-dir="-1" ${eIdx === 0 ? 'disabled' : ''} title="Sposta su">↑</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-ed-move-ex="${eIdx}" data-dir="1" ${eIdx === dayExercises.length - 1 ? 'disabled' : ''} title="Sposta giù">↓</button>
                        <button type="button" class="btn btn-danger btn-sm" data-ed-del-ex="${eIdx}" title="Rimuovi">×</button>
                    </div>
                </div>
                <input type="text" class="input-field" style="font-size:12px;" data-ed-ex-field="coachNote" data-ex-idx="${eIdx}" value="${escapeHtml(ex.coachNote || '')}" placeholder="Note tecniche / TUT / fermo (opzionale)">
            </div>
        `;
    }).join('');

    editorHost.innerHTML = `
        <div class="form-grid-2" style="margin-bottom:12px;">
            <div>
                <label class="field-label">Nome giorno</label>
                <input type="text" id="ed-day-name-input" class="input-field" value="${escapeHtml(activeDay.name || '')}">
            </div>
            <div>
                <label class="field-label">Icona muscolare</label>
                <div style="display:flex;gap:8px;">
                    <select id="ed-day-icon-select" class="input-field">
                        ${iconOpts.map(([val, lbl]) => `<option value="${val}" ${activeDay.icon === val ? 'selected' : ''}>${lbl}</option>`).join('')}
                    </select>
                    ${ed.days.length > 1 ? '<button type="button" id="ed-delete-day-btn" class="btn btn-danger btn-sm">Elimina</button>' : ''}
                </div>
            </div>
        </div>

        <div id="ed-exercises-list">
            ${exercisesHtml || '<div class="empty-state-box" style="margin-bottom:10px;">Nessun esercizio in questo giorno.</div>'}
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
            <button type="button" id="ed-add-ex-btn" class="btn btn-ghost btn-sm">+ Aggiungi esercizio</button>
            <button type="button" id="ed-pick-library-btn" class="btn btn-amber btn-sm">Scegli da libreria</button>
        </div>
    `;
}

export function renderPlanLivePreview() {
    const host = document.getElementById('plan-live-preview');
    if (!host) return;
    const ed = adminState.editor;

    if (ed.previewMode === 'pdf') {
        host.innerHTML = `
            <div class="preview-pdf-sheet">
                <div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #e2b83b;padding-bottom:6px;margin-bottom:10px;">
                    <div>
                        <div style="font-size:11px;font-weight:900;letter-spacing:0.06em;color:#12151d;">AVANGUARD PT</div>
                        <div style="font-size:15px;font-weight:800;">${escapeHtml(ed.clientName)} — ${escapeHtml(ed.title)}</div>
                    </div>
                    <div style="font-size:11px;color:#64748b;font-weight:700;">${ed.total_weeks} settimane</div>
                </div>
                ${ed.days.map(d => `
                    <div style="margin-bottom:12px;">
                        <div style="font-size:12px;font-weight:800;background:#f1f5f9;padding:4px 8px;border-left:3px solid #e2b83b;">${escapeHtml(d.name)}</div>
                        <table>
                            <thead>
                                <tr><th>Esercizio</th><th>Serie</th><th>Rec.</th><th>Note</th></tr>
                            </thead>
                            <tbody>
                                ${(d.exercises || []).length === 0
                                    ? '<tr><td colspan="4" style="color:#94a3b8;font-style:italic;">Nessun esercizio</td></tr>'
                                    : d.exercises.map(ex => {
                                        const t = Array.isArray(ex.progression) ? ex.progression[0] : (ex.target || '3x10');
                                        const r = Array.isArray(ex.rests) && ex.rests.length ? ex.rests.join(' / ') : '—';
                                        return `<tr><td><strong>${escapeHtml(ex.name)}</strong></td><td>${escapeHtml(t)}</td><td>${escapeHtml(r)}</td><td>${escapeHtml(ex.coachNote || '')}</td></tr>`;
                                    }).join('')}
                            </tbody>
                        </table>
                    </div>
                `).join('')}
            </div>
        `;
        return;
    }

    // Anteprima modalità App Client
    const activeDay = ed.days[ed.activeDayIdx] || ed.days[0];
    host.innerHTML = `
        <div class="preview-app-shell">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <div>
                    <div style="font-size:10px;font-weight:800;letter-spacing:0.08em;color:var(--amber);">AVANGUARD WORKOUT</div>
                    <div style="font-size:13.5px;font-weight:800;">${escapeHtml(ed.clientName)} · ${escapeHtml(ed.title)}</div>
                </div>
                <span class="badge badge-studio">S1 / S${ed.total_weeks}</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
                ${ed.days.map((d, i) => `
                    <span style="padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;${i === ed.activeDayIdx ? 'background:#e2b83b;color:#12141a;' : 'background:#181c26;color:#98a2b3;'}">${escapeHtml(d.name)}</span>
                `).join('')}
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
                ${(activeDay?.exercises || []).length === 0
                    ? '<div class="empty-state-box">Aggiungi esercizi a destra per vedere l\'anteprima app.</div>'
                    : activeDay.exercises.map(ex => {
                        const t = Array.isArray(ex.progression) ? ex.progression[0] : (ex.target || '3x10');
                        const r = Array.isArray(ex.rests) && ex.rests.length ? ex.rests.join(' / ') : '';
                        return `
                            <div style="padding:11px 12px;border-radius:13px;background:#141822;border:1px solid rgba(255,255,255,0.08);">
                                <div style="font-weight:700;font-size:13.5px;">${escapeHtml(ex.name)}</div>
                                ${ex.coachNote ? `<div style="font-size:11px;color:#98a2b3;margin-top:2px;">${escapeHtml(ex.coachNote)}</div>` : ''}
                                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.06);">
                                    <div style="display:flex;gap:6px;align-items:center;">
                                        <span style="font-size:11.5px;font-weight:800;color:#e2b83b;">${escapeHtml(t)}</span>
                                        ${r ? `<span style="font-size:10.5px;padding:2px 7px;border-radius:999px;background:#1f2431;color:#cbd5e1;">⏱ ${escapeHtml(r)}</span>` : ''}
                                    </div>
                                    <span style="padding:4px 12px;border-radius:9px;background:#0a0c11;border:1px solid rgba(255,255,255,0.1);font-size:12px;color:#667085;">— kg</span>
                                </div>
                            </div>
                        `;
                    }).join('')}
            </div>
        </div>
    `;
}

export function insertExerciseIntoEditor(exerciseObj) {
    const ed = adminState.editor;
    if (ed.days.length === 0) ed.days.push(makeDefaultDay(0));
    const day = ed.days[ed.activeDayIdx] || ed.days[0];
    day.exercises.push(makeExercisePayload(
        exerciseObj.name,
        '3x10',
        "2'",
        exerciseObj.cues || '',
        ed.total_weeks
    ));
    renderPlanEditorBody();
    renderPlanLivePreview();
}

function renderLibraryPickerList() {
    const muscleSel = document.getElementById('picker-muscle-select');
    const searchInp = document.getElementById('picker-search-input');
    const listEl = document.getElementById('picker-exercises-list');
    if (!muscleSel || !listEl) return;

    const muscle = muscleSel.value || 'all';
    const q = (searchInp?.value || '').trim().toLowerCase();

    const filtered = getAllExercises().filter((ex) => {
        if (muscle !== 'all' && ex.muscle_group !== muscle) return false;
        if (q) {
            const hay = `${ex.name} ${ex.equipment || ''} ${ex.created_by_name || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        listEl.innerHTML = '<div class="empty-state-box">Nessun esercizio trovato.</div>';
        return;
    }

    listEl.innerHTML = filtered.slice(0, 60).map((ex) => `
        <div class="picker-ex-row">
            <div style="min-width:0;">
                <div style="font-size:13px;font-weight:700;">${escapeHtml(ex.name)}</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:3px;">
                    <span class="badge badge-studio">${escapeHtml(MUSCLE_LABEL_MAP[ex.muscle_group] || ex.muscle_group)}</span>
                    ${ex.equipment ? `<span class="badge badge-online">${escapeHtml(ex.equipment)}</span>` : ''}
                    ${ex.source === 'custom' ? `<span class="ex-author-badge">★ ${escapeHtml(ex.added_by_label || `Aggiunto da ${ex.created_by_name}`)}</span>` : ''}
                </div>
            </div>
            <button type="button" class="btn btn-amber btn-sm" data-picker-add="${escapeHtml(ex.id)}">+ Inserisci</button>
        </div>
    `).join('');
}

function openLibraryPickerModal() {
    const muscleSel = document.getElementById('picker-muscle-select');
    if (muscleSel && muscleSel.options.length === 0) {
        muscleSel.innerHTML = [
            '<option value="all">Tutti i muscoli</option>',
            ...MUSCLE_META.map(m => `<option value="${escapeHtml(m.slug)}">${escapeHtml(m.label)}</option>`),
        ].join('');
    }
    const searchInp = document.getElementById('picker-search-input');
    if (searchInp) searchInp.value = '';
    renderLibraryPickerList();
    openModal('library-picker-modal');
}

function prepareFileForAi(file) {
    if (!file.type.startsWith('image/')) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const s = String(reader.result || '');
                const idx = s.indexOf(',');
                resolve({ base64: idx >= 0 ? s.slice(idx + 1) : s, fileName: file.name });
            };
            reader.onerror = () => reject(new Error('Impossibile leggere il file.'));
            reader.readAsDataURL(file);
        });
    }

    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(url);
            const maxDim = 1600;
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
                const ratio = Math.min(maxDim / width, maxDim / height);
                width = Math.round(width * ratio);
                height = Math.round(height * ratio);
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            canvas.getContext('2d').drawImage(img, 0, 0, width, height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            const idx = dataUrl.indexOf(',');
            const safeName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
            resolve({ base64: idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl, fileName: safeName });
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Impossibile elaborare l\'immagine.'));
        };
        img.src = url;
    });
}

export function initPlanEditorEvents() {
    document.getElementById('plan-editor-back-btn')?.addEventListener('click', () => {
        adminHooks.navigateTo('archive');
    });

    // Mobile switch Editor / Anteprima
    document.querySelectorAll('[data-editor-pane]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const pane = btn.dataset.editorPane;
            document.querySelectorAll('[data-editor-pane]').forEach(b => b.classList.toggle('active', b === btn));
            document.getElementById('editor-pane-editor')?.classList.toggle('is-mobile-hidden', pane !== 'editor');
            document.getElementById('editor-pane-preview')?.classList.toggle('is-mobile-hidden', pane !== 'preview');
        });
    });

    // Switch Anteprima App / PDF
    document.querySelectorAll('[data-preview-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            adminState.editor.previewMode = btn.dataset.previewMode === 'pdf' ? 'pdf' : 'app';
            document.querySelectorAll('[data-preview-mode]').forEach(b => b.classList.toggle('active', b === btn));
            renderPlanLivePreview();
        });
    });

    // Campi meta PT
    document.getElementById('plan-title-input')?.addEventListener('input', (e) => {
        adminState.editor.title = e.target.value;
        renderPlanLivePreview();
    });

    document.getElementById('plan-weeks-select')?.addEventListener('change', (e) => {
        const w = Number(e.target.value) || 6;
        adminState.editor.total_weeks = w;
        adminState.editor.recontact_date = addDaysIso(adminState.editor.start_date, w * 7 - 7);
        document.getElementById('plan-recontact-date').value = adminState.editor.recontact_date;
        renderPlanLivePreview();
    });

    document.getElementById('plan-channel-control')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-plan-channel]');
        if (!btn) return;
        adminState.editor.channel = btn.dataset.planChannel;
        if (adminState.editor.channel === 'studio') {
            adminState.editor.price = '';
            adminState.editor.is_paid = false;
        }
        syncMetaInputsFromState();
    });

    document.getElementById('plan-price-input')?.addEventListener('input', (e) => {
        adminState.editor.price = e.target.value;
    });

    document.getElementById('plan-paid-checkbox')?.addEventListener('change', (e) => {
        adminState.editor.is_paid = e.target.checked;
    });

    document.getElementById('plan-start-date')?.addEventListener('change', (e) => {
        adminState.editor.start_date = e.target.value;
        adminState.editor.recontact_date = addDaysIso(e.target.value, adminState.editor.total_weeks * 7 - 7);
        document.getElementById('plan-recontact-date').value = adminState.editor.recontact_date;
    });

    document.getElementById('plan-recontact-date')?.addEventListener('change', (e) => {
        adminState.editor.recontact_date = e.target.value;
    });

    // Tab giorni e aggiunta giorno
    document.getElementById('plan-editor-days-tabs')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-ed-day-tab]');
        if (!btn) return;
        adminState.editor.activeDayIdx = Number(btn.dataset.edDayTab) || 0;
        renderPlanEditorBody();
        renderPlanLivePreview();
    });

    document.getElementById('plan-add-day-btn')?.addEventListener('click', () => {
        adminState.editor.days.push(makeDefaultDay(adminState.editor.days.length));
        adminState.editor.activeDayIdx = adminState.editor.days.length - 1;
        renderPlanEditorBody();
        renderPlanLivePreview();
    });

    // Delegation editor giorno attivo
    const dayHost = document.getElementById('plan-active-day-editor');
    dayHost?.addEventListener('input', (e) => {
        const ed = adminState.editor;
        const day = ed.days[ed.activeDayIdx];
        if (!day) return;

        if (e.target.id === 'ed-day-name-input') {
            day.name = e.target.value;
            const tabBtn = document.querySelector(`[data-ed-day-tab="${ed.activeDayIdx}"]`);
            if (tabBtn) tabBtn.textContent = day.name || `Giorno ${ed.activeDayIdx + 1}`;
            renderPlanLivePreview();
            return;
        }

        const field = e.target.dataset?.edExField;
        if (field) {
            const idx = Number(e.target.dataset.exIdx);
            const ex = day.exercises[idx];
            if (!ex) return;
            if (field === 'name') {
                ex.name = e.target.value;
            } else if (field === 'target') {
                const val = e.target.value.trim() || '3x10';
                ex.progression = Array(ed.total_weeks).fill(val);
            } else if (field === 'rest') {
                const parts = e.target.value.split('+').map(s => s.trim()).filter(Boolean);
                if (parts.length > 0) ex.rests = parts;
                else delete ex.rests;
            } else if (field === 'coachNote') {
                const n = e.target.value.trim();
                if (n) ex.coachNote = n;
                else delete ex.coachNote;
            }
            renderPlanLivePreview();
        }

        ed.isDirty = true;
            if (field === 'name') {
                ex.name = e.target.value;
            } else if (field === 'target') {
                const val = e.target.value.trim() || '3x10';
                const prev = Array.isArray(ex.progression) ? ex.progression : [];
                const isUniform = prev.length === 0 || prev.every(v => v === prev[0]);
                if (isUniform) {
                    ex.progression = Array(ed.total_weeks).fill(val);
                } else {
                    ex.progression = [val, ...prev.slice(1)];
                }
            }
    });

    dayHost?.addEventListener('change', (e) => {
        if (e.target.id === 'ed-day-icon-select') {
            const day = adminState.editor.days[adminState.editor.activeDayIdx];
            if (day) day.icon = e.target.value;
        }
    });

    dayHost?.addEventListener('click', (e) => {
        const ed = adminState.editor;
        const day = ed.days[ed.activeDayIdx];
        if (!day) return;

        if (e.target.id === 'ed-add-ex-btn') {
            day.exercises.push(makeExercisePayload('', '3x10', "2'", '', ed.total_weeks));
            renderPlanEditorBody();
            renderPlanLivePreview();
            return;
        }

        if (e.target.id === 'ed-pick-library-btn') {
            openLibraryPickerModal();
            return;
        }

        if (e.target.id === 'ed-delete-day-btn') {
            if (ed.days.length <= 1) return;
            ed.days.splice(ed.activeDayIdx, 1);
            ed.activeDayIdx = Math.max(0, ed.activeDayIdx - 1);
            renderPlanEditorBody();
            renderPlanLivePreview();
            return;
        }

        const delExBtn = e.target.closest('[data-ed-del-ex]');
        if (delExBtn) {
            const idx = Number(delExBtn.dataset.edDelEx);
            day.exercises.splice(idx, 1);
            renderPlanEditorBody();
            renderPlanLivePreview();
        }

        const moveBtn = e.target.closest('[data-ed-move-ex]');
        if (moveBtn) {
            const idx = Number(moveBtn.dataset.edMoveEx);
            const dir = Number(moveBtn.dataset.dir);
            const nextIdx = idx + dir;
            if (nextIdx >= 0 && nextIdx < day.exercises.length) {
                [day.exercises[idx], day.exercises[nextIdx]] = [day.exercises[nextIdx], day.exercises[idx]];
                ed.isDirty = true;
                renderPlanEditorBody();
                renderPlanLivePreview();
            }
            return;
        }
    });

    // Picker libreria
    document.getElementById('picker-muscle-select')?.addEventListener('change', renderLibraryPickerList);
    document.getElementById('picker-search-input')?.addEventListener('input', renderLibraryPickerList);
    document.getElementById('picker-exercises-list')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-picker-add]');
        if (!btn) return;
        const found = getAllExercises().find(x => x.id === btn.dataset.pickerAdd);
        if (!found) return;
        insertExerciseIntoEditor(found);
        showToast(`"${found.name}" aggiunto.`);
    });

    // Scarica PDF
    document.getElementById('plan-download-pdf-btn')?.addEventListener('click', () => {
        const ed = adminState.editor;
        exportPlanToPdf(ed.clientName, {
            title: ed.title,
            total_weeks: ed.total_weeks,
            days_json: ed.days,
        }, adminState.trainer?.name || '');
    });

    // Import AI PDF / Foto
    document.getElementById('plan-ai-import-btn')?.addEventListener('click', () => {
        const inp = document.getElementById('admin-ai-file-input');
        const st = document.getElementById('admin-ai-status');
        if (inp) inp.value = '';
        if (st) { st.textContent = ''; st.classList.add('hidden'); }
        openModal('ai-import-modal');
    });

    document.getElementById('admin-ai-run-btn')?.addEventListener('click', async () => {
        const inp = document.getElementById('admin-ai-file-input');
        const st = document.getElementById('admin-ai-status');
        const runBtn = document.getElementById('admin-ai-run-btn');
        const files = Array.from(inp?.files || []);

        if (files.length === 0) {
            showToast('Seleziona almeno 1 PDF o immagine.', 'err');
            return;
        }

        if (runBtn) { runBtn.disabled = true; runBtn.textContent = 'Analisi AI...'; }
        if (st) { st.textContent = 'Lettura scheda con Gemini AI in corso...'; st.classList.remove('hidden'); }

        try {
            const payloadFiles = [];
            for (const f of files.slice(0, 5)) {
                const { base64, fileName } = await prepareFileForAi(f);
                payloadFiles.push({ base64, fileName });
            }
            const res = await api.parsePdfWithAi(payloadFiles);
            if (Array.isArray(res.days) && res.days.length > 0) {
                adminState.editor.days = res.days;
                adminState.editor.activeDayIdx = 0;
                if (res.meta?.detectedWeeks) {
                    adminState.editor.total_weeks = Math.max(6, Math.min(9, res.meta.detectedWeeks));
                }
                syncMetaInputsFromState();
                renderPlanEditorBody();
                renderPlanLivePreview();
                closeModal('ai-import-modal');
                showToast(`Estratti ${res.days.length} giorni con AI.`);
            }
        } catch (err) {
            if (st) st.textContent = err.message || 'Errore analisi AI.';
            showToast(err.message || 'Errore analisi AI.', 'err');
        } finally {
            if (runBtn) { runBtn.disabled = false; runBtn.textContent = 'Analizza e Carica'; }
        }
    });

    // Salva scheda su Supabase via /api/plans
    document.getElementById('plan-save-btn')?.addEventListener('click', async () => {
        const ed = adminState.editor;
        const saveBtn = document.getElementById('plan-save-btn');
        if (!ed.clientId) {
            showToast('Nessun cliente selezionato.', 'err');
            return;
        }

        const cleanDays = ed.days.map((d, idx) => ({
            ...d,
            isOpen: idx === 0,
            exercises: (d.exercises || [])
                .filter(ex => String(ex.name || '').trim() !== '')
                .map(ex => {
                    const target0 = Array.isArray(ex.progression) && ex.progression[0] ? ex.progression[0] : '3x10';
                    const prog = Array.from({ length: ed.total_weeks }, (_, i) => ex.progression?.[i] || target0);
                    return { ...ex, progression: prog };
                }),
        }));

        const payload = {
            client_id: ed.clientId,
            title: ed.title.trim() || 'Scheda 1',
            total_weeks: ed.total_weeks,
            days_json: cleanDays,
            channel: ed.channel,
            price: ed.channel === 'studio' ? null : (ed.price !== '' ? Number(ed.price) : null),
            is_paid: ed.channel === 'studio' ? false : !!ed.is_paid,
            start_date: ed.start_date,
            recontact_date: ed.recontact_date || undefined,
            is_active: true,
        };

        if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Salvataggio...'; }
        try {
            if (ed.mode === 'edit' && ed.planId) {
                await api.updatePlan({ id: ed.planId, ...payload });
                showToast('Scheda aggiornata e sincronizzata.');
            } else {
                await api.createPlan(payload);
                showToast('Nuova scheda salvata e attivata!');
            }
            await Promise.all([adminHooks.refreshArchive(), adminHooks.refreshDashboard()]);
            adminHooks.navigateTo('archive');
        } catch (err) {
            showToast(err.message || 'Errore salvataggio scheda.', 'err');
        } finally {
            if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Salva scheda'; }
        }
    });
}