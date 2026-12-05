/* ====================================================================
   AVANGUARD PT v3.1 — ARCHIVIO CLIENTI (MASTER-DETAIL + CODICI ONE-TIME)
   ==================================================================== */

import { api } from './api.js';
import {
    adminState,
    adminHooks,
    escapeHtml,
    formatEur,
    formatDateIt,
    getInitials,
    openModal,
    closeModal,
    showToast,
    saveSwrCache,
} from './state.js';
import { exportPlanToPdf } from './plan-pdf.js';
import { hasPlanDraft } from './plan-editor.js';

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
        if (channel !== 'all') {
            if (!c.active_plan || c.active_plan.channel !== channel) return false;
        }
        if (unpaidOnly) {
            const hasUnpaid = (c.plans_history || []).some(
                (p) => p.channel !== 'studio' && !p.is_paid && Number(p.price || 0) > 0
            );
            if (!hasUnpaid) return false;
        }
        if (needle) {
            const hay = `${c.name} ${c.phone || ''} ${c.private_notes || ''} ${c.active_plan?.title || ''}`.toLowerCase();
            if (!hay.includes(needle)) return false;
        }
        return true;
    });
}

function renderClientDetail(client) {
    const panel = document.getElementById('archive-detail-panel');
    if (!panel) return;

    if (!client) {
        panel.innerHTML = '<div class="empty-state-box">Seleziona un cliente dall\'elenco per vedere schede attive, storico e codice sync.</div>';
        return;
    }

    const history = Array.isArray(client.plans_history) ? client.plans_history : [];
    const activePlans = history.filter(p => p.is_active);
    const inactivePlans = history.filter(p => !p.is_active);

    const lastSync = client.progress_summary?.last_sync_at
        ? new Date(client.progress_summary.last_sync_at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })
        : 'Mai sincronizzato';
    const curWeek = client.progress_summary?.current_week ?? 1;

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
            const daysArr = Array.isArray(plan.days_json) ? plan.days_json : [];
            const daysCount = daysArr.length;
            const exercisesCount = daysArr.reduce(
                (sum, d) => sum + (Array.isArray(d?.exercises) ? d.exercises.filter(ex => String(ex?.name || '').trim() !== '').length : 0),
                0
            );
            const isDraft = !plan.is_active && exercisesCount === 0;
            
            const statusBadge = plan.is_active
                ? '<span class="badge badge-paid">Attiva</span>'
                : (isDraft
                    ? '<span class="badge badge-privato">Bozza · Solo note</span>'
                    : '<span class="badge badge-studio">Disattivata</span>');
            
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

        return `
            <div class="plan-history-card ${plan.is_active ? 'is-active' : ''}">
                <div style="min-width:0;flex:1;">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <strong style="font-size:14px;">${escapeHtml(plan.title)}</strong>
                        ${statusBadge}
                        ${localDraftBadge}
                        ${priceHtml}
                    </div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">
                        ${daysCount} giorni · ${plan.total_weeks} sett. · Inizio ${formatDateIt(plan.start_date)} · Ricontatto ${formatDateIt(plan.recontact_date)}
                        ${planNotesHtml}
                    </div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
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

    panel.innerHTML = `
        <div class="client-detail-head">
            <div style="display:flex;align-items:center;gap:12px;">
                <span class="profile-avatar" style="width:44px;height:44px;font-size:15px;">${escapeHtml(getInitials(client.name))}</span>
                <div>
                    <h2 style="margin:0;font-size:18px;font-weight:800;">${escapeHtml(client.name)}</h2>
                    <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
                        ${client.phone ? escapeHtml(client.phone) : 'Nessun telefono'} · Settimana app: <strong>S${curWeek}</strong> · Sync: ${escapeHtml(lastSync)}
                    </div>
                </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${waLink}
                <button type="button" class="btn btn-ghost btn-sm" data-arch-edit-client="${escapeHtml(client.id)}">Modifica</button>
                <button type="button" class="btn btn-amber btn-sm" data-arch-new-plan="${escapeHtml(client.id)}">${hasNewPlanDraft ? '● Riprendi bozza' : '+ Nuova scheda'}</button>
            </div>
        </div>

        <div class="client-sync-strip">
            <div>
                <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-dim);">Codice Sync Client (cifrato HMAC)</div>
                <div class="mono" style="font-size:13.5px;font-weight:700;color:var(--amber);margin-top:2px;">${escapeHtml(client.client_code_hint || '••••')}</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-ghost btn-sm" data-arch-regen-code="${escapeHtml(client.id)}">Rigenera codice</button>
                <button type="button" class="btn btn-danger btn-sm" data-arch-del-client="${escapeHtml(client.id)}">Elimina cliente</button>
            </div>
        </div>

        ${client.private_notes ? `
            <div style="margin-bottom:16px;padding:11px 13px;border-radius:12px;background:rgba(9,11,16,0.45);border:1px solid var(--glass-border);">
                <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;color:var(--text-dim);margin-bottom:4px;">Note private PT</div>
                <div style="font-size:12.5px;color:var(--text-muted);white-space:pre-wrap;">${escapeHtml(client.private_notes)}</div>
            </div>
        ` : ''}

        <div style="margin-bottom:16px;">
            <div class="card-head" style="margin-bottom:8px;">
                <h3 class="card-title">Schede attive (${activePlans.length})</h3>
            </div>
            ${activePlans.length > 0
                ? activePlans.map(renderPlanRow).join('')
                : '<div class="empty-state-box">Nessuna scheda attiva per questo cliente. Clicca <strong>+ Nuova scheda</strong> per crearne una.</div>'}
        </div>

        <div>
            <div class="card-head" style="margin-bottom:8px;">
                <h3 class="card-title">Schede disattivate (${inactivePlans.length})</h3>
            </div>
            ${inactivePlans.length > 0
                ? inactivePlans.map(renderPlanRow).join('')
                : '<div style="font-size:12.5px;color:var(--text-dim);">Nessuna scheda disattivata manualmente.</div>'}
        </div>
    `;
}

export function renderArchiveView() {
    const listEl = document.getElementById('archive-clients-list');
    if (!listEl) return;

    if (adminState.loading.archive && adminState.clients.length === 0) {
        listEl.innerHTML = Array.from({ length: 6 }, (_, i) => `
            <div class="skel-row-card" aria-hidden="true">
                <span class="skel skel-circle" style="width:32px;height:32px;"></span>
                <div class="skel-row-body">
                    <span class="skel skel-line" style="width:${i % 2 === 0 ? 68 : 54}%;"></span>
                    <span class="skel skel-line-sm" style="width:46%;"></span>
                </div>
                <span class="skel skel-pill"></span>
            </div>
        `).join('');

        const panel = document.getElementById('archive-detail-panel');
        if (panel) {
            panel.innerHTML = `
                <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px;" aria-hidden="true">
                    <span class="skel skel-circle" style="width:44px;height:44px;"></span>
                    <div class="skel-row-body">
                        <span class="skel skel-line" style="width:38%;height:15px;"></span>
                        <span class="skel skel-line-sm" style="width:55%;"></span>
                    </div>
                </div>
                <span class="skel" style="height:56px;border-radius:12px;margin-bottom:16px;" aria-hidden="true"></span>
                <span class="skel" style="height:78px;border-radius:13px;margin-bottom:10px;" aria-hidden="true"></span>
                <span class="skel" style="height:78px;border-radius:13px;" aria-hidden="true"></span>
            `;
        }
        return;
    }

    const filtered = getFilteredClients();

    if (filtered.length === 0) {
        listEl.innerHTML = '<div class="empty-state-box">Nessun cliente trovato.</div>';
        renderClientDetail(null);
        return;
    }

    if (!adminState.selectedClientId || !filtered.some(c => c.id === adminState.selectedClientId)) {
        adminState.selectedClientId = filtered[0].id;
    }

    listEl.innerHTML = filtered.map((c) => {
        const isActive = c.id === adminState.selectedClientId;
        const ap = c.active_plan;
        const chBadge = ap
            ? `<span class="badge badge-${escapeHtml(ap.channel || 'privato')}">${escapeHtml(ap.channel || 'privato')}</span>`
            : '<span class="badge badge-studio">Senza scheda</span>';
        const unpaidDot = (c.plans_history || []).some(p => p.channel !== 'studio' && !p.is_paid && Number(p.price || 0) > 0)
            ? '<span class="badge badge-unpaid">€</span>'
            : '';

        return `
            <button type="button" class="archive-client-row ${isActive ? 'active' : ''}" data-select-client="${escapeHtml(c.id)}">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                    <span class="followup-avatar">${escapeHtml(getInitials(c.name))}</span>
                    <div style="min-width:0;">
                        <div style="font-size:13px;font-weight:700;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(c.name)}</div>
                        <div style="font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ap ? escapeHtml(ap.title) : 'Nessuna scheda attiva'}</div>
                    </div>
                </div>
                <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
                    ${unpaidDot}
                    ${chBadge}
                </div>
            </button>
        `;
    }).join('');

    const selected = filtered.find(c => c.id === adminState.selectedClientId) || filtered[0];
    renderClientDetail(selected);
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

    document.getElementById('archive-clients-list')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-select-client]');
        if (!btn) return;
        adminState.selectedClientId = btn.dataset.selectClient;
        renderArchiveView();
    });

    // Azioni pannello dettaglio cliente
    document.getElementById('archive-detail-panel')?.addEventListener('click', async (e) => {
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
                await Promise.all([refreshArchive(), adminHooks.refreshDashboard()]);
                showToast('Cliente eliminato.');
            } catch (err) {
                showToast(err.message || 'Errore eliminazione cliente.', 'err');
            } finally {
                delClientBtn.disabled = false;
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
            const plan = (client.plans_history || []).find(p => p.id === pdfBtn.dataset.archPdfPlan);
            if (plan) exportPlanToPdf(client.name, plan, adminState.trainer?.name || '');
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