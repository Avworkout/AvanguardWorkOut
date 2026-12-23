/* ====================================================================
   AVANGUARD PT v3.2 — ARCHIVIO CLIENTI (GRIGLIA CARD LED + FULL WORKSPACE)
   ==================================================================== */

import { api } from './api.js';
import {
    adminState,
    adminHooks,
    escapeHtml,
    formatEur,
    formatDateIt,
    getInitials,
    getLocalIsoDate,
    openModal,
    closeModal,
    showToast,
    saveSwrCache,
} from './state.js';
import { exportPlanToPdf } from './plan-pdf.js';
import { hasPlanDraft } from './plan-editor.js';

export const INACTIVE_DAYS_THRESHOLD = 14;
const EXPIRING_DAYS_THRESHOLD = 7;

function addDaysIsoUtc(isoDate, deltaDays) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
    return dt.toISOString().slice(0, 10);
}

function diffIsoDays(fromIso, toIso) {
    if (!fromIso || !toIso) return null;
    const [y1, m1, d1] = fromIso.slice(0, 10).split('-').map(Number);
    const [y2, m2, d2] = toIso.slice(0, 10).split('-').map(Number);
    const t1 = Date.UTC(y1, m1 - 1, d1);
    const t2 = Date.UTC(y2, m2 - 1, d2);
    if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
    return Math.round((t2 - t1) / 86400000);
}

function getPrimaryActivePlan(client) {
    const history = Array.isArray(client?.plans_history) ? client.plans_history : [];
    const nonTerminatedActive = history.find(
        p => p.is_active && !/\(terminata\)\s*$/i.test(String(p.title || ''))
    );
    if (nonTerminatedActive) return nonTerminatedActive;
    if (client?.active_plan && !/\(terminata\)\s*$/i.test(String(client.active_plan.title || ''))) {
        return client.active_plan;
    }
    return null;
}

function getPlanEndDateIso(plan) {
    if (!plan) return '';
    const weeks = Math.max(1, Math.min(12, Number(plan.total_weeks) || 6));
    const recStr = typeof plan.recontact_date === 'string' ? plan.recontact_date.slice(0, 10) : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(recStr)) {
        return addDaysIsoUtc(recStr, weeks <= 1 ? 2 : 7);
    }
    const startStr = typeof plan.start_date === 'string' ? plan.start_date.slice(0, 10) : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(startStr)) {
        return addDaysIsoUtc(startStr, weeks * 7);
    }
    return '';
}

function formatSyncShort(lastSyncMs, nowMs) {
    if (!lastSyncMs || lastSyncMs <= 0) return 'Mai sync';
    const days = Math.max(0, Math.floor((nowMs - lastSyncMs) / 86400000));
    if (days === 0) return 'Sync oggi';
    if (days === 1) return 'Sync ieri';
    return `Sync ${days}gg fa`;
}

/**
 * Calcola stato LED centralizzato con priorità 1 -> 2 -> 3 -> 4:
 * 1. Rosso:  scheda scaduta o nessuna scheda attiva
 * 2. Giallo: scheda attiva in scadenza entro 7 giorni
 * 3. Grigio: inattivo (>= INACTIVE_DAYS_THRESHOLD giorni o mai sincronizzato)
 * 4. Verde:  tutto ok
 */
export function getClientStatusLed(client, nowMs = Date.now()) {
    const todayIso = getLocalIsoDate(new Date(nowMs));
    const plan = getPrimaryActivePlan(client);
    const lastSyncMs = Number(client?.progress_summary?.last_sync_at) || 0;
    const neverSynced = lastSyncMs <= 0;
    const daysInactive = neverSynced ? null : Math.max(0, Math.floor((nowMs - lastSyncMs) / 86400000));
    const isInactive = neverSynced || daysInactive >= INACTIVE_DAYS_THRESHOLD;
    const syncShort = formatSyncShort(lastSyncMs, nowMs);
    const inactivityNote = neverSynced
        ? 'App mai sincronizzata'
        : `Ultimo sync ${daysInactive === 0 ? 'oggi' : `${daysInactive} gg fa`}`;

    if (!plan) {
        return {
            color: 'red',
            label: 'Nessuna scheda attiva',
            shortStatus: 'Senza scheda attiva',
            statusTone: 'is-urgent',
            syncShort,
            tooltip: `Nessuna scheda attiva · ${inactivityNote}`,
            plan: null,
            endDateIso: '',
            daysToEnd: null,
        };
    }

    const endDateIso = getPlanEndDateIso(plan);
    const daysToEnd = endDateIso ? diffIsoDays(todayIso, endDateIso) : null;

    // 1. ROSSO: scheda scaduta
    if (daysToEnd !== null && daysToEnd < 0) {
        const overdueDays = Math.abs(daysToEnd);
        return {
            color: 'red',
            label: 'Scheda scaduta',
            shortStatus: `Scaduta ${overdueDays}gg fa`,
            statusTone: 'is-urgent',
            syncShort,
            tooltip: `Scheda scaduta il ${formatDateIt(endDateIso)} (${overdueDays} gg fa) · ${inactivityNote}`,
            plan,
            endDateIso,
            daysToEnd,
        };
    }

    // 2. GIALLO: scade entro 7 giorni
    if (daysToEnd !== null && daysToEnd <= EXPIRING_DAYS_THRESHOLD) {
        const expText = daysToEnd === 0 ? 'Scade oggi' : (daysToEnd === 1 ? 'Scade domani' : `Scade tra ${daysToEnd}gg`);
        return {
            color: 'yellow',
            label: 'In scadenza',
            shortStatus: expText,
            statusTone: 'is-warn',
            syncShort,
            tooltip: `${expText} (${formatDateIt(endDateIso)}) · ${inactivityNote}`,
            plan,
            endDateIso,
            daysToEnd,
        };
    }

    // 3. GRIGIO: cliente inattivo (>= 14 gg o mai sincronizzato)
    if (isInactive) {
        return {
            color: 'gray',
            label: neverSynced ? 'Mai sincronizzato' : 'Inattivo',
            shortStatus: neverSynced ? 'Mai usato app' : `Fermo da ${daysInactive}gg`,
            statusTone: '',
            syncShort,
            tooltip: `${neverSynced ? 'Il cliente non ha mai sincronizzato l\'app' : `Nessun sync da ${daysInactive} giorni (soglia ${INACTIVE_DAYS_THRESHOLD}gg)`}${endDateIso ? ` · Fine scheda ${formatDateIt(endDateIso)}` : ''}`,
            plan,
            endDateIso,
            daysToEnd,
        };
    }

    // 4. VERDE: tutto ok
    return {
        color: 'green',
        label: 'Attivo',
        shortStatus: endDateIso ? `Fine ${formatDateIt(endDateIso)}` : 'Scheda attiva',
        statusTone: '',
        syncShort,
        tooltip: `Tutto ok · ${inactivityNote}${endDateIso ? ` · Fine scheda ${formatDateIt(endDateIso)}` : ''}`,
        plan,
        endDateIso,
        daysToEnd,
    };
}

export function showCodeRevealModal(plainCode) {
    if (!plainCode) return;
    const valEl = document.getElementById('code-reveal-value');
    if (valEl) valEl.textContent = plainCode;
    openModal('code-reveal-modal');
}

export function openClientModal(existingClient = null) {
    const isEdit = !!existingClient;
    const titleEl = document.getElementById('client-modal-title');
    const idInp = document.getElementById('client-form-id');
    const nameInp = document.getElementById('client-form-name');
    const phoneInp = document.getElementById('client-form-phone');
    const codeWrap = document.getElementById('client-form-code-wrap');
    const codeInp = document.getElementById('client-form-code');
    const notesInp = document.getElementById('client-form-notes');

    if (titleEl) titleEl.textContent = isEdit ? `Modifica ${existingClient.name}` : 'Crea nuovo utente';
    idInp.value = isEdit ? existingClient.id : '';
    nameInp.value = isEdit ? existingClient.name : '';
    phoneInp.value = isEdit ? (existingClient.phone || '') : '';
    codeInp.value = '';
    notesInp.value = isEdit ? (existingClient.private_notes || '') : '';
    codeWrap?.classList.toggle('hidden', isEdit);

    openModal('client-modal');
    setTimeout(() => nameInp.focus(), 60);
}

function getFilteredClients() {
    const { q, channel, unpaidOnly } = adminState.archiveFilters;
    const needle = q.trim().toLowerCase();

    return adminState.clients.filter((c) => {
        const primaryPlan = getPrimaryActivePlan(c) || c.active_plan;
        if (channel !== 'all') {
            if (!primaryPlan || primaryPlan.channel !== channel) return false;
        }
        if (unpaidOnly) {
            const hasUnpaid = (c.plans_history || []).some(
                (p) => p.channel !== 'studio' && !p.is_paid && Number(p.price || 0) > 0
            );
            if (!hasUnpaid) return false;
        }
        if (needle) {
            const hay = `${c.name} ${c.phone || ''} ${c.private_notes || ''} ${primaryPlan?.title || ''}`.toLowerCase();
            if (!hay.includes(needle)) return false;
        }
        return true;
    });
}

function renderClientDetail(client) {
    const panel = document.getElementById('archive-detail-panel');
    if (!panel) return;

    if (!client) {
        adminState.archiveViewMode = 'grid';
        renderArchiveView();
        return;
    }

    const status = getClientStatusLed(client);
    const history = Array.isArray(client.plans_history) ? client.plans_history : [];
    const activePlans = history.filter(p => p.is_active);
    const inactivePlans = history.filter(p => !p.is_active);

    const lastSync = client.progress_summary?.last_sync_at
        ? new Date(client.progress_summary.last_sync_at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })
        : 'Mai sincronizzato';
    const curWeek = client.progress_summary?.current_week ?? 1;
    const totalWeeks = status.plan?.total_weeks || client.active_plan?.total_weeks || 6;

    let waDigits = String(client.phone || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
    if (waDigits.length >= 9 && waDigits.length <= 10 && !waDigits.startsWith('39')) {
        waDigits = `39${waDigits}`;
    }
    const waLink = waDigits
        ? `<a href="https://wa.me/${encodeURIComponent(waDigits)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm">WhatsApp ↗</a>`
        : '';

    const renderPlanRow = (plan) => {
        const ch = plan.channel || 'privato';
        const priceHtml = ch === 'studio'
            ? '<span class="badge badge-studio">Studio</span>'
            : `<span class="badge badge-${escapeHtml(ch)}">${escapeHtml(ch)} · ${plan.price != null ? formatEur(plan.price) : '€0'}</span>`;
        const paidBtn = ch !== 'studio'
            ? `<button type="button" class="paid-toggle-btn ${plan.is_paid ? 'is-paid' : ''}" data-arch-paid="${escapeHtml(plan.id)}" data-next-paid="${plan.is_paid ? '0' : '1'}">${plan.is_paid ? '✓ Saldata' : 'Da saldare'}</button>`
            : '';
        const daysCount = plan.days_count || 0;
        const clientNotesCount = plan.client_notes_count || 0;
        const exercisesCount = plan.exercises_count || 0;
        const isDraft = !plan.is_active && exercisesCount === 0;

        const statusBadge = plan.is_active
            ? '<span class="badge badge-paid">Attiva</span>'
            : (isDraft
                ? '<span class="badge badge-privato">Bozza · Solo note</span>'
                : '<span class="badge badge-studio">Disattivata</span>');

        const notesCountBadge = clientNotesCount > 0
            ? `<span class="badge badge-online">Note (${clientNotesCount})</span>`
            : '';

        const localDraftBadge = hasPlanDraft(client.id, plan.id)
            ? '<span class="badge badge-online">● Bozza locale</span>'
            : '';

        const toggleActiveBtn = plan.is_active
            ? `<button type="button" class="btn btn-ghost btn-sm" data-arch-toggle-active="${escapeHtml(plan.id)}" data-next-active="0">Disattiva</button>`
            : (exercisesCount > 0
                ? `<button type="button" class="btn btn-ghost btn-sm" data-arch-toggle-active="${escapeHtml(plan.id)}" data-next-active="1">Riattiva</button>`
                : '');

        const planNotesHtml = plan.notes
            ? `<div class="plan-history-notes">📝 ${escapeHtml(plan.notes)}</div>`
            : '';

        const isTerminatedPlan = /\(terminata\)\s*$/i.test(String(plan.title || ''));
        const postponeBtns = (plan.is_active && !isTerminatedPlan)
            ? `
                <button type="button" class="postpone-btn" data-arch-postpone-plan="${escapeHtml(plan.id)}" data-postpone-days="7" title="Posticipa ricontatto di 1 settimana">+1 sett.</button>
                <button type="button" class="postpone-btn" data-arch-postpone-plan="${escapeHtml(plan.id)}" data-postpone-days="14" title="Posticipa ricontatto di 2 settimane">+2 sett.</button>
            `
            : '';

        return `
            <div class="plan-history-card ${plan.is_active ? 'is-active' : ''}">
                <div style="min-width:0;flex:1;">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <strong style="font-size:14px;">${escapeHtml(plan.title)}</strong>
                        ${statusBadge}
                        ${notesCountBadge}
                        ${localDraftBadge}
                        ${priceHtml}
                    </div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">
                        ${daysCount} giorni · ${plan.total_weeks} sett. · Inizio ${formatDateIt(plan.start_date)} · Ricontatto ${formatDateIt(plan.recontact_date)}
                        ${planNotesHtml}
                    </div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    ${postponeBtns}
                    ${paidBtn}
                    ${toggleActiveBtn}
                    <button type="button" class="btn btn-ghost btn-sm" data-arch-pdf-plan="${escapeHtml(plan.id)}">PDF</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-arch-edit-plan="${escapeHtml(plan.id)}">Modifica</button>
                    <button type="button" class="btn btn-danger btn-sm" data-arch-del-plan="${escapeHtml(plan.id)}">Elimina</button>
                </div>
            </div>
        `;
    };

    const hasNewPlanDraft = hasPlanDraft(client.id, null);

    const canRenew = history.length > 0;
    panel.innerHTML = `
        <div class="archive-detail-topbar">
            <button type="button" class="btn btn-ghost btn-sm" data-arch-back-grid="1">← Torna all'Archivio</button>
            <div class="archive-detail-status-pill" title="${escapeHtml(status.tooltip)}">
                <span class="status-led is-${escapeHtml(status.color)}"></span>
                <span>${escapeHtml(status.tooltip)}</span>
            </div>
        </div>

        <div class="glass-panel archive-detail-hero">
            <div class="archive-detail-identity">
                <div class="archive-detail-avatar-wrap" title="${escapeHtml(status.tooltip)}">
                    <span class="profile-avatar" style="width:52px;height:52px;font-size:17px;">${escapeHtml(getInitials(client.name))}</span>
                    <span class="archive-detail-avatar-led status-led is-${escapeHtml(status.color)}"></span>
                </div>
                <div style="min-width:0;">
                    <h1 style="margin:0;font-size:21px;font-weight:800;letter-spacing:-0.02em;">${escapeHtml(client.name)}</h1>
                    <div style="font-size:12.5px;color:var(--text-muted);margin-top:4px;display:flex;align-items:center;flex-wrap:wrap;gap:8px;">
                        <span>${client.phone ? escapeHtml(client.phone) : 'Nessun telefono'}</span>
                        <span>·</span>
                        <span>Settimana app: <strong style="color:var(--text);">S${curWeek}/S${totalWeeks}</strong></span>
                        <span>·</span>
                        <span>Sync: ${escapeHtml(lastSync)}</span>
                    </div>
                </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${waLink}
                <button type="button" class="btn btn-ghost btn-sm" data-arch-edit-client="${escapeHtml(client.id)}">Modifica</button>
                ${canRenew ? `<button type="button" class="btn btn-ghost btn-sm" data-arch-renew-plan="${escapeHtml(client.id)}" title="Crea una nuova scheda partendo dall'ultima">↻ Rinnova</button>` : ''}
                <button type="button" class="btn btn-amber btn-sm" data-arch-new-plan="${escapeHtml(client.id)}">${hasNewPlanDraft ? '● Riprendi bozza' : '+ Nuova scheda'}</button>
            </div>
        </div>

        <div class="archive-detail-info-grid">
            <div class="glass-panel archive-detail-box">
                <div>
                    <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-dim);">Codice Sync Client (cifrato HMAC)</div>
                    <div class="mono" style="font-size:15px;font-weight:800;color:var(--amber);margin-top:5px;">${escapeHtml(client.client_code_hint || '••••')}</div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-ghost btn-sm" data-arch-regen-code="${escapeHtml(client.id)}">Rigenera codice</button>
                    <button type="button" class="btn btn-danger btn-sm" data-arch-del-client="${escapeHtml(client.id)}">Elimina cliente</button>
                </div>
            </div>

            <div class="glass-panel archive-detail-box">
                <div>
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
                        <span style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-dim);">Note Private PT</span>
                        <button type="button" class="link-btn" data-arch-edit-client="${escapeHtml(client.id)}">Modifica</button>
                    </div>
                    ${client.private_notes
                        ? `<div style="font-size:12.5px;color:var(--text-muted);white-space:pre-wrap;line-height:1.5;">${escapeHtml(client.private_notes)}</div>`
                        : '<div style="font-size:12px;color:var(--text-dim);font-style:italic;">Nessuna nota privata inserita per questo cliente.</div>'}
                </div>
            </div>
        </div>

        <div class="glass-panel archive-plans-section">
            <div class="card-head" style="margin-bottom:10px;">
                <h2 class="card-title">Schede attive (${activePlans.length})</h2>
            </div>
            ${activePlans.length > 0
                ? activePlans.map(renderPlanRow).join('')
                : '<div class="empty-state-box">Nessuna scheda attiva per questo cliente. Clicca <strong>+ Nuova scheda</strong> per crearne una.</div>'}
        </div>

        <div class="glass-panel archive-plans-section">
            <div class="card-head" style="margin-bottom:10px;">
                <h2 class="card-title">Schede disattivate (${inactivePlans.length})</h2>
            </div>
            ${inactivePlans.length > 0
                ? inactivePlans.map(renderPlanRow).join('')
                : '<div style="font-size:12.5px;color:var(--text-dim);">Nessuna scheda disattivata manualmente.</div>'}
        </div>
    `;
}

export function renderArchiveView() {
    const gridView = document.getElementById('archive-grid-view');
    const detailView = document.getElementById('archive-detail-view');
    const gridEl = document.getElementById('archive-clients-grid');
    if (!gridView || !detailView || !gridEl) return;

    const showDetail = adminState.archiveViewMode === 'detail' && !!adminState.selectedClientId;
    const selectedClient = showDetail
        ? adminState.clients.find(c => c.id === adminState.selectedClientId) || null
        : null;

    if (showDetail && selectedClient) {
        gridView.classList.add('hidden');
        detailView.classList.remove('hidden');
        renderClientDetail(selectedClient);
        return;
    }

    if (!adminState.loading.archive) {
        adminState.archiveViewMode = 'grid';
    }
    detailView.classList.add('hidden');
    gridView.classList.remove('hidden');

    if (adminState.loading.archive && adminState.clients.length === 0) {
        gridEl.innerHTML = Array.from({ length: 8 }, () => `
            <div class="client-card" aria-hidden="true" style="cursor:default;">
                <span class="client-card-notch"><span class="skel skel-circle" style="width:11px;height:11px;"></span></span>
                <div class="client-card-top">
                    <span class="skel skel-line" style="width:72%;height:15px;"></span>
                </div>
                <span class="skel skel-line-sm" style="width:85%;"></span>
                <div class="client-card-meta">
                    <div class="client-card-stats-row">
                        <span class="skel skel-pill" style="width:46px;"></span>
                        <span class="skel skel-line-sm" style="width:44%;"></span>
                    </div>
                    <div class="client-card-badges">
                        <span class="skel skel-pill" style="width:58px;"></span>
                        <span class="skel skel-line-sm" style="width:30%;"></span>
                    </div>
                </div>
            </div>
        `).join('');
        return;
    }

    const filtered = getFilteredClients();

    if (filtered.length === 0) {
        gridEl.innerHTML = '<div class="empty-state-box" style="grid-column:1 / -1;">Nessun cliente trovato con i filtri attuali.</div>';
        return;
    }

    const nowMs = Date.now();

    gridEl.innerHTML = filtered.map((c) => {
        const status = getClientStatusLed(c, nowMs);
        const primaryPlan = status.plan;
        const curWeek = c.progress_summary?.current_week ?? 1;
        const totalWeeks = primaryPlan?.total_weeks || 6;
        const weekLabel = primaryPlan ? `S${curWeek}/S${totalWeeks}` : '—';

        const ch = primaryPlan?.channel || null;
        const chBadge = ch
            ? `<span class="badge badge-${escapeHtml(ch)}">${escapeHtml(ch)}</span>`
            : '<span class="badge badge-studio">Senza scheda</span>';

        const hasUnpaid = (c.plans_history || []).some(
            p => p.channel !== 'studio' && !p.is_paid && Number(p.price || 0) > 0
        );
        const unpaidBadge = hasUnpaid ? '<span class="badge badge-unpaid">Da saldare</span>' : '';

        return `
            <button type="button"
                    class="client-card"
                    data-open-client-card="${escapeHtml(c.id)}">
                <span class="client-card-notch"
                    data-tooltip="${escapeHtml(status.tooltip)}"
                    title="${escapeHtml(status.tooltip)}">
                    <span class="status-led is-${escapeHtml(status.color)}" aria-label="${escapeHtml(status.label)}"></span>
                </span>

                <div class="client-card-top">
                    <h3 class="client-card-name">${escapeHtml(c.name)}</h3>
                </div>

                <div class="client-card-plan ${primaryPlan ? '' : 'is-empty'}">
                    ${primaryPlan ? escapeHtml(primaryPlan.title) : 'Nessuna scheda attiva'}
                </div>

                <div class="client-card-meta">
                    <div class="client-card-stats-row">
                        <span class="client-card-week-pill tabular-nums">${escapeHtml(weekLabel)}</span>
                        <span class="client-card-status-txt ${escapeHtml(status.statusTone)}">${escapeHtml(status.shortStatus)}</span>
                    </div>
                    <div class="client-card-badges">
                        <div class="client-card-badges-left">
                            ${chBadge}
                            ${unpaidBadge}
                        </div>
                        <span class="client-card-sync-mini">${escapeHtml(status.syncShort)}</span>
                    </div>
                </div>
            </button>
        `;
    }).join('');
}

export async function refreshArchive() {
    try {
        const res = await api.getClients();
        adminState.clients = Array.isArray(res?.clients) ? res.clients : [];
        if (adminState.trainer?.id) {
            saveSwrCache(adminState.trainer.id, { clients: adminState.clients });
        }
    } finally {
        adminState.loading.archive = false;
        if (adminState.activeView === 'archive') {
            renderArchiveView();
        }
    }
}

export function initArchiveEvents() {
    document.getElementById('archive-new-client-btn')?.addEventListener('click', () => openClientModal(null));
    document.getElementById('dock-new-client-btn')?.addEventListener('click', () => openClientModal(null));

    document.getElementById('archive-search-input')?.addEventListener('input', (e) => {
        adminState.archiveFilters.q = e.target.value;
        renderArchiveView();
    });

    document.getElementById('archive-channel-pills')?.addEventListener('click', (e) => {
        const pill = e.target.closest('.filter-pill');
        if (!pill) return;

        if (pill.dataset.archUnpaid === '1') {
            adminState.archiveFilters.unpaidOnly = !adminState.archiveFilters.unpaidOnly;
            pill.classList.toggle('active', adminState.archiveFilters.unpaidOnly);
        } else if (pill.dataset.archChannel) {
            adminState.archiveFilters.channel = pill.dataset.archChannel;
            document.querySelectorAll('#archive-channel-pills [data-arch-channel]').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.archChannel === adminState.archiveFilters.channel);
            });
        }
        renderArchiveView();
    });

    // Click su card cliente -> apre dettaglio full-workspace
    document.getElementById('archive-clients-grid')?.addEventListener('click', (e) => {
        const card = e.target.closest('[data-open-client-card]');
        if (!card) return;
        adminState.selectedClientId = card.dataset.openClientCard;
        adminState.archiveViewMode = 'detail';
        renderArchiveView();
        window.scrollTo({ top: 0, behavior: 'instant' });
    });

    // Azioni schermata dettaglio cliente full-workspace
    document.getElementById('archive-detail-panel')?.addEventListener('click', async (e) => {
        if (e.target.closest('[data-arch-back-grid]')) {
            adminState.archiveViewMode = 'grid';
            renderArchiveView();
            window.scrollTo({ top: 0, behavior: 'instant' });
            return;
        }

        const client = adminState.clients.find(c => c.id === adminState.selectedClientId);
        if (!client) return;

        if (e.target.closest('[data-arch-edit-client]')) {
            openClientModal(client);
            return;
        }

        if (e.target.closest('[data-arch-new-plan]')) {
            adminHooks.openPlanEditorForClient(client, null);
            return;
        }

        if (e.target.closest('[data-arch-renew-plan]')) {
            const sourcePlan = getPrimaryActivePlan(client) || (client.plans_history || [])[0] || null;
            adminHooks.openPlanEditorForClient(client, sourcePlan, { isRenewal: true });
            return;
        }

        const regenBtn = e.target.closest('[data-arch-regen-code]');
        if (regenBtn) {
            if (!confirm(`Rigenerare il codice di sincronizzazione di ${client.name}? Il vecchio codice smetterà di funzionare.`)) return;
            regenBtn.disabled = true;
            try {
                const res = await api.updateClient({ id: client.id, regenerate_code: true });
                await refreshArchive();
                if (res.issued_client_code) showCodeRevealModal(res.issued_client_code);
                showToast('Nuovo codice generato.');
            } catch (err) {
                showToast(err.message || 'Errore rigenerazione codice.', 'err');
            } finally {
                regenBtn.disabled = false;
            }
            return;
        }

        const delClientBtn = e.target.closest('[data-arch-del-client]');
        if (delClientBtn) {
            if (!confirm(`Eliminare definitivamente ${client.name} e tutte le sue schede?`)) return;
            delClientBtn.disabled = true;
            try {
                await api.deleteClient(client.id);
                adminState.selectedClientId = null;
                adminState.archiveViewMode = 'grid';
                await Promise.all([refreshArchive(), adminHooks.refreshDashboard()]);
                showToast('Cliente eliminato.');
            } catch (err) {
                showToast(err.message || 'Errore eliminazione cliente.', 'err');
            } finally {
                delClientBtn.disabled = false;
            }
            return;
        }

        const postponeBtn = e.target.closest('[data-arch-postpone-plan]');
        if (postponeBtn) {
            const planId = postponeBtn.dataset.archPostponePlan;
            const deltaDays = Number(postponeBtn.dataset.postponeDays) || 7;
            const plan = (client.plans_history || []).find(p => p.id === planId);
            if (!plan) return;

            const todayIso = getLocalIsoDate();
            const curRec = typeof plan.recontact_date === 'string' ? plan.recontact_date.slice(0, 10) : '';
            const baseIso = (/^\d{4}-\d{2}-\d{2}$/.test(curRec) && curRec > todayIso) ? curRec : todayIso;
            const nextRecontact = addDaysIsoUtc(baseIso, deltaDays);

            postponeBtn.disabled = true;
            try {
                await api.updatePlan({ id: planId, recontact_date: nextRecontact });
                await Promise.all([refreshArchive(), adminHooks.refreshDashboard()]);
                showToast(`Scadenza posticipata al ${formatDateIt(nextRecontact)}.`);
            } catch (err) {
                showToast(err.message || 'Errore posticipo scadenza.', 'err');
            } finally {
                postponeBtn.disabled = false;
            }
            return;
        }

        const paidBtn = e.target.closest('[data-arch-paid]');
        if (paidBtn) {
            const planId = paidBtn.dataset.archPaid;
            const nextPaid = paidBtn.dataset.nextPaid === '1';
            paidBtn.disabled = true;
            try {
                await api.updatePlan({ id: planId, is_paid: nextPaid });
                await Promise.all([refreshArchive(), adminHooks.refreshDashboard()]);
                showToast(nextPaid ? 'Scheda segnata come saldata.' : 'Scheda riportata da saldare.');
            } catch (err) {
                showToast(err.message || 'Errore aggiornamento saldo.', 'err');
            } finally {
                paidBtn.disabled = false;
            }
            return;
        }

        const toggleActBtn = e.target.closest('[data-arch-toggle-active]');
        if (toggleActBtn) {
            const planId = toggleActBtn.dataset.archToggleActive;
            const nextActive = toggleActBtn.dataset.nextActive === '1';
            toggleActBtn.disabled = true;
            try {
                await api.updatePlan({ id: planId, is_active: nextActive });
                await Promise.all([refreshArchive(), adminHooks.refreshDashboard()]);
                showToast(nextActive ? 'Scheda riattivata.' : 'Scheda disattivata.');
            } catch (err) {
                showToast(err.message || 'Errore cambio stato scheda.', 'err');
            } finally {
                toggleActBtn.disabled = false;
            }
            return;
        }

        const pdfBtn = e.target.closest('[data-arch-pdf-plan]');
        if (pdfBtn) {
            pdfBtn.disabled = true;
            try {
                const res = await api.getPlans(client.id);
                const plan = (res?.plans || []).find(p => p.id === pdfBtn.dataset.archPdfPlan);
                if (!plan) throw new Error('Scheda non trovata: ricarica l\'archivio.');
                await exportPlanToPdf(client.name, plan, adminState.trainer?.name || '');
            } catch (err) {
                showToast(err.message || 'Errore esportazione PDF.', 'err');
            } finally {
                pdfBtn.disabled = false;
            }
            return;
        }

        const editPlanBtn = e.target.closest('[data-arch-edit-plan]');
        if (editPlanBtn) {
            const plan = (client.plans_history || []).find(p => p.id === editPlanBtn.dataset.archEditPlan);
            if (plan) adminHooks.openPlanEditorForClient(client, plan);
            return;
        }

        const delPlanBtn = e.target.closest('[data-arch-del-plan]');
        if (delPlanBtn) {
            const planId = delPlanBtn.dataset.archDelPlan;
            if (!confirm('Eliminare definitivamente questa scheda?')) return;
            delPlanBtn.disabled = true;
            try {
                await api.deletePlan(planId);
                await Promise.all([refreshArchive(), adminHooks.refreshDashboard()]);
                showToast('Scheda eliminata.');
            } catch (err) {
                showToast(err.message || 'Errore eliminazione scheda.', 'err');
            } finally {
                delPlanBtn.disabled = false;
            }
        }
    });

    // Submit form crea / modifica cliente
    document.getElementById('client-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('client-form-submit');
        const id = document.getElementById('client-form-id').value.trim();
        const name = document.getElementById('client-form-name').value.trim();
        const phone = document.getElementById('client-form-phone').value.trim();
        const client_code = document.getElementById('client-form-code').value.trim();
        const private_notes = document.getElementById('client-form-notes').value.trim();

        if (!name) return;

        if (btn) { btn.disabled = true; btn.textContent = 'Salvataggio...'; }
        try {
            if (id) {
                await api.updateClient({ id, name, phone, private_notes });
                closeModal('client-modal');
                await Promise.all([refreshArchive(), adminHooks.refreshDashboard()]);
                showToast('Cliente aggiornato.');
            } else {
                const res = await api.createClient({ name, phone, client_code, private_notes });
                closeModal('client-modal');
                adminState.selectedClientId = res.client?.id || null;
                adminState.archiveViewMode = res.client?.id ? 'detail' : 'grid';
                await Promise.all([refreshArchive(), adminHooks.refreshDashboard()]);
                if (res.issued_client_code) showCodeRevealModal(res.issued_client_code);
                showToast(`Cliente "${name}" creato.`);
            }
        } catch (err) {
            showToast(err.message || 'Errore salvataggio cliente.', 'err');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Salva utente'; }
        }
    });

    document.getElementById('code-reveal-copy-btn')?.addEventListener('click', () => {
        const val = document.getElementById('code-reveal-value')?.textContent || '';
        if (!val) return;
        navigator.clipboard?.writeText(val).then(() => {
            showToast('Codice copiato negli appunti.');
        }).catch(() => {
            showToast('Copia manualmente il codice evidenziato.', 'err');
        });
    });
}