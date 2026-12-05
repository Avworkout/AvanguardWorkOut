/* ====================================================================
   AVANGUARD PT v3.1 — LIBRERIA ESERCIZI (BASE + CUSTOM PT ATTRIBUTION)
   ==================================================================== */

import { api } from './api.js';
import {
    adminState,
    adminHooks,
    MUSCLE_META,
    MUSCLE_LABEL_MAP,
    getAllExercises,
    getExerciseCountByMuscle,
    escapeHtml,
    openModal,
    closeModal,
    showToast,
} from './state.js';

let _baseLoaded = false;

export async function loadBaseExercises() {
    if (_baseLoaded && adminState.baseExercises.length > 0) return adminState.baseExercises;
    try {
        const res = await fetch('./data/exercises-base.json');
        if (res.ok) {
            const list = await res.json();
            if (Array.isArray(list)) {
                adminState.baseExercises = list;
                _baseLoaded = true;
            }
        }
    } catch (err) {
        console.error('Errore caricamento exercises-base.json:', err);
    }
    return adminState.baseExercises;
}

export async function loadCustomExercises() {
    try {
        const res = await api.getCustomExercises();
        adminState.customExercises = Array.isArray(res?.exercises) ? res.exercises : [];
    } catch (err) {
        console.error('Errore caricamento esercizi custom:', err);
    }
    return adminState.customExercises;
}

export async function loadAllExerciseData() {
    try {
        await Promise.all([loadBaseExercises(), loadCustomExercises()]);
    } finally {
        adminState.loading.exercises = false;
        if (adminState.activeView === 'exercises') {
            renderExercisesView();
        }
    }
}

function populateMuscleDropdowns() {
    const formMuscle = document.getElementById('ex-form-muscle');
    const secContainer = document.getElementById('ex-form-secondary-chips');

    if (formMuscle && formMuscle.options.length === 0) {
        formMuscle.innerHTML = MUSCLE_META
            .map(m => `<option value="${escapeHtml(m.slug)}">${escapeHtml(m.label)}</option>`)
            .join('');
    }

    if (secContainer && secContainer.childElementCount === 0) {
        secContainer.innerHTML = MUSCLE_META.map(m => `
            <label class="sec-muscle-chip">
                <input type="checkbox" name="secondary_muscles" value="${escapeHtml(m.slug)}">
                <span>${escapeHtml(m.label)}</span>
            </label>
        `).join('');
    }
}

export function renderExercisesView() {
    const {
        muscle = 'all',
        search = '',
        equipment = 'all',
        difficulty = 'all',
        source = 'all',
    } = adminState.exerciseFilters;

    const all = getAllExercises();
    const counts = getExerciseCountByMuscle();

    const titleEl = document.getElementById('exercises-page-title');
    const subEl = document.getElementById('exercises-page-sub');
    if (titleEl) {
        titleEl.textContent = muscle === 'all'
            ? 'Libreria Esercizi'
            : `Esercizi · ${MUSCLE_LABEL_MAP[muscle] || muscle}`;
    }

    // Pillole selettore muscolo
    const strip = document.getElementById('exercises-muscle-pills');
    if (strip) {
        const pillsHtml = [
            `<button type="button" class="muscle-filter-pill ${muscle === 'all' ? 'active' : ''}" data-ex-muscle="all">Tutti (${all.length})</button>`,
            ...MUSCLE_META.map(m => `
                <button type="button" class="muscle-filter-pill ${muscle === m.slug ? 'active' : ''}" data-ex-muscle="${escapeHtml(m.slug)}">
                    ${escapeHtml(m.label)} (${counts[m.slug] || 0})
                </button>
            `),
        ].join('');
        strip.innerHTML = pillsHtml;
    }

    const q = String(search || '').trim().toLowerCase();
    const filtered = all.filter((ex) => {
        if (muscle !== 'all' && ex.muscle_group !== muscle) return false;
        if (equipment !== 'all' && String(ex.equipment || '').toLowerCase() !== equipment.toLowerCase()) return false;
        if (difficulty !== 'all' && String(ex.difficulty || '').toLowerCase() !== difficulty.toLowerCase()) return false;
        if (source === 'custom' && ex.source !== 'custom') return false;
        if (source === 'mine' && !(ex.source === 'custom' && ex.is_owner)) return false;

        if (q) {
            const hay = `${ex.name} ${ex.equipment || ''} ${ex.description || ''} ${ex.cues || ''} ${ex.created_by_name || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    if (subEl) {
        subEl.textContent = `${filtered.length} esercizi trovati · Catalogo base + aggiunti dai PT`;
    }

    const grid = document.getElementById('exercises-grid');
    if (!grid) return;

    if (adminState.loading.exercises && all.length === 0) {
        grid.innerHTML = Array.from({ length: 6 }, () => `
            <article class="glass-panel skel-ex-card" aria-hidden="true">
                <div style="display:flex;justify-content:space-between;gap:10px;">
                    <span class="skel skel-line" style="width:66%;height:14px;"></span>
                    <span class="skel skel-pill"></span>
                </div>
                <div style="display:flex;gap:6px;">
                    <span class="skel skel-pill" style="width:70px;"></span>
                    <span class="skel skel-pill" style="width:62px;"></span>
                </div>
                <span class="skel skel-line-sm" style="width:94%;"></span>
                <span class="skel skel-line-sm" style="width:76%;"></span>
                <span class="skel" style="height:30px;width:110px;border-radius:9px;margin-top:auto;"></span>
            </article>
        `).join('');
        return;
    }

    if (filtered.length === 0) {
        grid.innerHTML = `
            <div class="empty-state-box" style="grid-column: 1 / -1;">
                Nessun esercizio trovato con questi filtri. Puoi crearne subito uno nuovo con <strong>+ Aggiungi esercizio</strong>.
            </div>
        `;
        return;
    }

    grid.innerHTML = filtered.map((ex) => {
        const isCustom = ex.source === 'custom';
        const muscleLbl = MUSCLE_LABEL_MAP[ex.muscle_group] || ex.muscle_group;
        const secList = Array.isArray(ex.secondary_muscles) ? ex.secondary_muscles : [];
        const secLabels = secList.map(s => MUSCLE_LABEL_MAP[s] || s).join(', ');

        const authorBadgeHtml = isCustom
            ? `<span class="ex-author-badge">★ ${escapeHtml(ex.added_by_label || `Aggiunto da ${ex.created_by_name || 'PT'}`)}</span>`
            : '';

        const safeVideoUrl = /^https?:\/\//i.test(String(ex.video_url || '').trim())
            ? String(ex.video_url).trim()
            : '';
        const videoLinkHtml = safeVideoUrl
            ? `<a href="${escapeHtml(safeVideoUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm">Video ↗</a>`
            : '';

        const ownerActionsHtml = (isCustom && ex.is_owner)
            ? `
                <button type="button" class="btn btn-ghost btn-sm" data-ex-edit="${escapeHtml(ex.id)}">Modifica</button>
                <button type="button" class="btn btn-danger btn-sm" data-ex-delete="${escapeHtml(ex.id)}">Elimina</button>
              `
            : '';

        const insertLabel = adminState.editor.clientId ? 'Inserisci in scheda' : 'Copia nome';

        return `
            <article class="glass-panel exercise-card ${isCustom ? 'is-custom' : ''}">
                <div class="exercise-card-top">
                    <h3 class="exercise-name">${escapeHtml(ex.name)}</h3>
                    <span class="badge badge-studio">${escapeHtml(ex.difficulty || 'intermedio')}</span>
                </div>

                <div class="exercise-badges">
                    <span class="badge badge-privato">${escapeHtml(muscleLbl)}</span>
                    ${ex.equipment ? `<span class="badge badge-online">${escapeHtml(ex.equipment)}</span>` : ''}
                    ${authorBadgeHtml}
                </div>

                ${secLabels ? `<div style="font-size:11px;color:var(--text-dim);">Secondari: ${escapeHtml(secLabels)}</div>` : ''}
                ${ex.description ? `<p class="exercise-desc">${escapeHtml(ex.description)}</p>` : ''}
                ${ex.cues ? `<div class="exercise-cues"><strong>Note tecniche:</strong> ${escapeHtml(ex.cues)}</div>` : ''}

                <div class="exercise-card-actions">
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-amber btn-sm" data-ex-use="${escapeHtml(ex.id)}">${insertLabel}</button>
                        ${videoLinkHtml}
                    </div>
                    <div style="display:flex;gap:6px;">
                        ${ownerActionsHtml}
                    </div>
                </div>
            </article>
        `;
    }).join('');
}

export function openExerciseModal(existingEx = null) {
    populateMuscleDropdowns();

    const isEdit = !!existingEx;
    const titleEl = document.getElementById('exercise-modal-title');
    const idInp = document.getElementById('ex-form-id');
    const nameInp = document.getElementById('ex-form-name');
    const muscleSel = document.getElementById('ex-form-muscle');
    const eqInp = document.getElementById('ex-form-equipment');
    const diffSel = document.getElementById('ex-form-difficulty');
    const descInp = document.getElementById('ex-form-description');
    const cuesInp = document.getElementById('ex-form-cues');
    const videoInp = document.getElementById('ex-form-video');
    const sharedChk = document.getElementById('ex-form-shared');
    const authorPrev = document.getElementById('ex-form-author-preview');

    if (titleEl) titleEl.textContent = isEdit ? 'Modifica esercizio personalizzato' : 'Aggiungi esercizio personalizzato';
    if (authorPrev) authorPrev.textContent = adminState.trainer?.name || 'te';

    idInp.value = isEdit ? existingEx.id : '';
    nameInp.value = isEdit ? existingEx.name : '';
    const defaultMuscle = isEdit
        ? existingEx.muscle_group
        : (adminState.exerciseFilters.muscle !== 'all' ? adminState.exerciseFilters.muscle : adminState.selectedMuscle || 'chest');
    muscleSel.value = defaultMuscle;
    eqInp.value = isEdit ? (existingEx.equipment || '') : '';
    diffSel.value = isEdit ? (existingEx.difficulty || 'intermedio') : 'intermedio';
    descInp.value = isEdit ? (existingEx.description || '') : '';
    cuesInp.value = isEdit ? (existingEx.cues || '') : '';
    videoInp.value = isEdit ? (existingEx.video_url || '') : '';
    sharedChk.checked = isEdit ? !!existingEx.is_shared : true;

    const secSet = new Set(isEdit && Array.isArray(existingEx.secondary_muscles) ? existingEx.secondary_muscles : []);
    document.querySelectorAll('#ex-form-secondary-chips input[type="checkbox"]').forEach((chk) => {
        chk.checked = secSet.has(chk.value);
    });

    openModal('exercise-modal');
    setTimeout(() => nameInp.focus(), 60);
}

export function initExercisesEvents() {
    populateMuscleDropdowns();

    document.getElementById('open-add-exercise-btn')?.addEventListener('click', () => {
        openExerciseModal(null);
    });

    document.getElementById('exercises-muscle-pills')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-ex-muscle]');
        if (!btn) return;
        adminState.exerciseFilters.muscle = btn.dataset.exMuscle;
        renderExercisesView();
    });

    document.getElementById('ex-filter-search')?.addEventListener('input', (e) => {
        adminState.exerciseFilters.search = e.target.value;
        renderExercisesView();
    });

    document.getElementById('ex-filter-equipment')?.addEventListener('change', (e) => {
        adminState.exerciseFilters.equipment = e.target.value;
        renderExercisesView();
    });

    document.getElementById('ex-filter-difficulty')?.addEventListener('change', (e) => {
        adminState.exerciseFilters.difficulty = e.target.value;
        renderExercisesView();
    });

    document.getElementById('ex-filter-source')?.addEventListener('change', (e) => {
        adminState.exerciseFilters.source = e.target.value;
        renderExercisesView();
    });

    // Azioni sulle card esercizio
    document.getElementById('exercises-grid')?.addEventListener('click', async (e) => {
        const editBtn = e.target.closest('[data-ex-edit]');
        if (editBtn) {
            const target = adminState.customExercises.find(x => x.id === editBtn.dataset.exEdit);
            if (target) openExerciseModal(target);
            return;
        }

        const delBtn = e.target.closest('[data-ex-delete]');
        if (delBtn) {
            const id = delBtn.dataset.exDelete;
            if (!confirm('Eliminare definitivamente questo esercizio personalizzato?')) return;
            try {
                await api.deleteCustomExercise(id);
                adminState.customExercises = adminState.customExercises.filter(x => x.id !== id);
                renderExercisesView();
                showToast('Esercizio eliminato.');
            } catch (err) {
                showToast(err.message || 'Impossibile eliminare esercizio.', 'err');
            }
            return;
        }

        const useBtn = e.target.closest('[data-ex-use]');
        if (useBtn) {
            const found = getAllExercises().find(x => x.id === useBtn.dataset.exUse);
            if (!found) return;
            if (adminState.editor.clientId) {
                adminHooks.insertExerciseIntoEditor(found);
                adminHooks.navigateTo('plan-editor');
                showToast(`"${found.name}" inserito nella scheda.`);
            } else {
                const copyStr = `${found.name} - 3x10${found.cues ? ` (${found.cues})` : ''}`;
                navigator.clipboard?.writeText(copyStr).catch(() => {});
                showToast(`Copiato: ${found.name}`);
            }
        }
    });

    // Submit form aggiunta / modifica esercizio custom
    document.getElementById('exercise-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitBtn = document.getElementById('ex-form-submit');
        const id = document.getElementById('ex-form-id').value.trim();
        const muscle_group = document.getElementById('ex-form-muscle').value;
        const secondary_muscles = Array.from(
            document.querySelectorAll('#ex-form-secondary-chips input[type="checkbox"]:checked')
        )
            .map(el => el.value)
            .filter(v => v !== muscle_group);

        const payload = {
            name: document.getElementById('ex-form-name').value.trim(),
            muscle_group,
            secondary_muscles,
            equipment: document.getElementById('ex-form-equipment').value.trim(),
            difficulty: document.getElementById('ex-form-difficulty').value,
            description: document.getElementById('ex-form-description').value.trim(),
            cues: document.getElementById('ex-form-cues').value.trim(),
            video_url: document.getElementById('ex-form-video').value.trim(),
            is_shared: document.getElementById('ex-form-shared').checked,
        };

        if (!payload.name) return;
        if (payload.video_url && !/^https?:\/\//i.test(payload.video_url)) {
            showToast('Il link video deve iniziare con https:// o http://', 'err');
            return;
        }

        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Salvataggio...'; }
        try {
            if (id) {
                const res = await api.updateCustomExercise({ id, ...payload });
                const idx = adminState.customExercises.findIndex(x => x.id === id);
                if (idx >= 0 && res.exercise) adminState.customExercises[idx] = res.exercise;
                showToast('Esercizio aggiornato.');
            } else {
                const res = await api.createCustomExercise(payload);
                if (res.exercise) adminState.customExercises.unshift(res.exercise);
                showToast(`Aggiunto da ${adminState.trainer?.name || 'PT'}!`);
            }
            closeModal('exercise-modal');
            renderExercisesView();
        } catch (err) {
            showToast(err.message || 'Errore salvataggio esercizio.', 'err');
        } finally {
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Salva esercizio'; }
        }
    });
}