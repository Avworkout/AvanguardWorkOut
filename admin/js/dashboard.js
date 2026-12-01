/* ====================================================================
   AVANGUARD PT v3.1 — DASHBOARD KPI, GRAFICI SVG, SCADENZE & SEARCH
   Ricerca globale istantanea in memoria (0 chiamate API per tasto)
   ==================================================================== */

import { api } from './api.js';
import {
    adminState,
    adminHooks,
    getAllExercises,
    MUSCLE_LABEL_MAP,
    escapeHtml,
    formatEur,
    formatDateIt,
    getInitials,
    showToast,
} from './state.js';
import { renderBodyMap } from './body-map.js';

function renderClientTypesDonut(breakdown) {
    const host = document.getElementById('chart-client-types');
    if (!host) return;

    const priv = Number(breakdown?.privato) || 0;
    const stud = Number(breakdown?.studio) || 0;
    const onl = Number(breakdown?.online) || 0;
    const totalPlans = priv + stud + onl;
    const totalCenter = Number(breakdown?.total_active) || totalPlans;

    const pPriv = totalPlans > 0 ? Math.round((priv / totalPlans) * 100) : 0;
    const pStud = totalPlans > 0 ? Math.round((stud / totalPlans) * 100) : 0;
    const pOnl = onl > 0 ? Math.max(0, 100 - pPriv - pStud) : 0;

    const r = 38;
    const c = 2 * Math.PI * r;
    const segs = [
        { label: 'Privato', count: priv, pct: pPriv, color: 'var(--amber)' },
        { label: 'Studio',  count: stud, pct: pStud, color: '#94a3b8' },
        { label: 'Online',  count: onl,  pct: pOnl,  color: '#60a5fa' },
    ];

    let offset = 0;
    const circlesSvg = totalPlans > 0
        ? segs.map(s => {
            const len = (s.count / totalPlans) * c;
            const dash = `${len.toFixed(2)} ${(c - len).toFixed(2)}`;
            const dashOffset = (-offset).toFixed(2);
            offset += len;
            return `<circle cx="52" cy="52" r="${r}" fill="none" stroke="${s.color}" stroke-width="11" stroke-dasharray="${dash}" stroke-dashoffset="${dashOffset}" stroke-linecap="butt" transform="rotate(-90 52 52)"/>`;
        }).join('')
        : `<circle cx="52" cy="52" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="11"/>`;

    host.innerHTML = `
        <div class="donut-svg-wrap">
            <svg viewBox="0 0 104 104" width="104" height="104">
                <circle cx="52" cy="52" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="11"/>
                ${circlesSvg}
                <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${isLast ? 'var(--amber)' : '#667085'}" font-size="10" font-weight="700" font-family="Inter, sans-serif">${escapeHtml(b.label)}</text>
            </svg>
        </div>
        <div class="donut-legend">
            ${segs.map(s => `
                <div class="legend-row">
                    <span class="legend-left">
                        <span class="legend-dot" style="background:${s.color};"></span>
                        <span>${s.label}</span>
                    </span>
                    <span class="legend-pct tabular-nums">${s.pct}%</span>
                </div>
            `).join('')}
        </div>
    `;
}

function renderMonthlyRevenueBars(buckets) {
    const host = document.getElementById('chart-monthly-revenue');
    if (!host) return;

    const list = Array.isArray(buckets) && buckets.length > 0 ? buckets : [];
    if (list.length === 0) {
        host.innerHTML = '<div class="empty-state-box w-full">Nessun incasso registrato negli ultimi 6 mesi.</div>';
        return;
    }

    const maxRev = Math.max(100, ...list.map(b => Number(b.revenue) || 0));
    const W = 340;
    const H = 122;
    const padX = 18;
    const topY = 18;
    const botY = 98;
    const usableH = botY - topY;
    const slotW = (W - padX * 2) / list.length;
    const barW = Math.min(26, slotW * 0.48);

    const barsSvg = list.map((b, idx) => {
        const val = Number(b.revenue) || 0;
        const barH = Math.max(4, (val / maxRev) * usableH);
        const cx = padX + slotW * idx + slotW / 2;
        const bx = cx - barW / 2;
        const by = botY - barH;
        const isLast = idx === list.length - 1;

        return `
            <g>
                <rect x="${bx.toFixed(1)}" y="${topY}" width="${barW.toFixed(1)}" height="${usableH}" rx="5" fill="rgba(255,255,255,0.045)"/>
                <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="5" fill="${isLast ? 'url(#barGradActive)' : 'url(#barGradSoft)'}">
                    <title>${escapeHtml(b.label)}: ${escapeHtml(formatEur(val))} (${b.plans || 0} schede)</title>
                </rect>
                ${val > 0 ? `<text x="${cx.toFixed(1)}" y="${(by - 5).toFixed(1)}" text-anchor="middle" fill="${isLast ? '#f3f5f8' : '#98a2b3'}" font-size="9" font-weight="700" font-family="Inter, sans-serif">${escapeHtml(formatEur(val))}</text>` : ''}
                <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${isLast ? '#e2b83b' : '#667085'}" font-size="10" font-weight="700" font-family="Inter, sans-serif">${escapeHtml(b.label)}</text>
            </g>
        `;
    }).join('');

    host.innerHTML = `
        <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
            <defs>
                <linearGradient id="barGradActive" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="var(--amber-strong, #f5d061)"/>
                    <stop offset="100%" stop-color="var(--amber-dark, #b88a22)"/>
                </linearGradient>
                <linearGradient id="barGradSoft" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="var(--amber, #e2b83b)" stop-opacity="0.72"/>
                    <stop offset="100%" stop-color="#94a3b8" stop-opacity="0.28"/>
                </linearGradient>
            </defs>
            ${barsSvg}
        </svg>
    `;
}

export function renderDashboardView() {
    const { kpis, client_breakdown, monthly_revenue_chart, follow_ups } = adminState.dashboard;

    document.getElementById('kpi-plans-month').textContent = String(kpis.plans_month || 0);
    document.getElementById('kpi-expiring-soon').textContent = String(kpis.expiring_soon || 0);
    document.getElementById('kpi-revenue-month').textContent = formatEur(kpis.revenue_month || 0);
    document.getElementById('kpi-unpaid-amount').textContent = formatEur(kpis.unpaid_amount || 0);

    const notifDot = document.getElementById('notif-badge');
    if (notifDot) notifDot.classList.toggle('hidden', !(kpis.expiring_soon > 0));

    // Banner urgenza compatto
    const urgentEl = document.getElementById('dash-urgent-banner');
    const firstUrgent = (follow_ups || []).find(f => f.is_expiring) || (follow_ups || [])[0] || null;
    if (urgentEl) {
        if (firstUrgent) {
            urgentEl.classList.remove('is-clear');
            urgentEl.dataset.clientId = firstUrgent.client_id;
            const reason = firstUrgent.is_overdue
                ? 'Scadenza oggi / scaduta'
                : (firstUrgent.is_expiring
                    ? `Scade il ${formatDateIt(firstUrgent.recontact_date)}`
                    : `Da saldare ${formatEur(firstUrgent.price)}`);
            urgentEl.innerHTML = `
                <span class="urgent-dot"></span>
                <span class="urgent-text">${escapeHtml(firstUrgent.client_name)} · ${escapeHtml(reason)}</span>
            `;
        } else {
            urgentEl.classList.add('is-clear');
            delete urgentEl.dataset.clientId;
            urgentEl.innerHTML = `
                <span class="urgent-dot"></span>
                <span class="urgent-text">Nessuna scadenza urgente nei prossimi 7 giorni</span>
            `;
        }
    }

    // Lista Da Ricontattare
    const countEl = document.getElementById('followups-count');
    if (countEl) countEl.textContent = String((follow_ups || []).length);

    const listEl = document.getElementById('dash-followups-list');
    if (listEl) {
        if (!follow_ups || follow_ups.length === 0) {
            listEl.innerHTML = '<div class="empty-state-box">Tutti i clienti sono aggiornati e saldati.</div>';
        } else {
            listEl.innerHTML = follow_ups.map(item => {
                const chClass = `badge-${item.channel || 'privato'}`;
                const paidBtn = item.channel !== 'studio'
                    ? `<button type="button" class="paid-toggle-btn ${item.is_paid ? 'is-paid' : ''}" data-quick-paid="${escapeHtml(item.plan_id)}" data-next-paid="${item.is_paid ? '0' : '1'}">${item.is_paid ? '✓ Saldata' : 'Segna saldata'}</button>`
                    : `<span class="badge badge-studio">Studio</span>`;

                return `
                    <div class="followup-item" data-open-client="${escapeHtml(item.client_id)}">
                        <span class="followup-avatar">${escapeHtml(getInitials(item.client_name))}</span>
                        <div class="followup-main">
                            <div class="followup-name">${escapeHtml(item.client_name)}</div>
                            <div class="followup-meta">
                                <span class="badge ${chClass}">${escapeHtml(item.channel)}</span>
                                <span>${item.is_expiring ? `Scad. ${formatDateIt(item.recontact_date)}` : formatEur(item.price)}</span>
                            </div>
                        </div>
                        ${paidBtn}
                    </div>
                `;
            }).join('');
        }
    }

    renderClientTypesDonut(client_breakdown);
    renderMonthlyRevenueBars(monthly_revenue_chart);
    renderBodyMap();
}

export async function refreshDashboard() {
    const data = await api.getDashboard();
    adminState.dashboard = {
        kpis: data.kpis || { plans_month: 0, expiring_soon: 0, revenue_month: 0, unpaid_amount: 0 },
        client_breakdown: data.client_breakdown || { total_active: 0, privato: 0, studio: 0, online: 0 },
        monthly_revenue_chart: data.monthly_revenue_chart || [],
        follow_ups: data.follow_ups || [],
    };
    if (adminState.activeView === 'dashboard') {
        renderDashboardView();
    }
}

function searchLocally(rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    const clients = [];
    const plans = [];
    const planExercises = [];

    for (const c of adminState.clients || []) {
        const hayClient = `${c.name || ''} ${c.phone || ''} ${c.private_notes || ''}`.toLowerCase();
        if (clients.length < 8 && hayClient.includes(q)) {
            clients.push({
                id: c.id,
                name: c.name,
                active_plan_title: c.active_plan?.title || null,
                channel: c.active_plan?.channel || null,
            });
        }

        for (const p of c.plans_history || []) {
            if (plans.length < 8) {
                const hayPlan = `${p.title || ''} ${c.name || ''}`.toLowerCase();
                if (hayPlan.includes(q)) {
                    plans.push({
                        id: p.id,
                        client_id: c.id,
                        client_name: c.name,
                        title: p.title,
                        is_active: !!p.is_active,
                        channel: p.channel || 'privato',
                    });
                }
            }

            if (planExercises.length < 10 && Array.isArray(p.days_json)) {
                for (const d of p.days_json) {
                    if (!Array.isArray(d?.exercises)) continue;
                    for (const ex of d.exercises) {
                        if (String(ex?.name || '').toLowerCase().includes(q)) {
                            planExercises.push({
                                client_id: c.id,
                                client_name: c.name,
                                day_name: d.name || '',
                                exercise_name: ex.name,
                            });
                            if (planExercises.length >= 10) break;
                        }
                    }
                    if (planExercises.length >= 10) break;
                }
            }
        }
    }

    const libraryExercises = getAllExercises()
        .filter((ex) => {
            const hay = `${ex.name || ''} ${ex.equipment || ''} ${MUSCLE_LABEL_MAP[ex.muscle_group] || ''}`.toLowerCase();
            return hay.includes(q);
        })
        .slice(0, 6);

    return { clients, plans, planExercises, libraryExercises };
}

function renderGlobalSearchDropdown(results) {
    const box = document.getElementById('global-search-results');
    if (!box) return;

    const clients = results?.clients || [];
    const plans = results?.plans || [];
    const planExercises = results?.planExercises || [];
    const libraryExercises = results?.libraryExercises || [];

    if (
        clients.length === 0 &&
        plans.length === 0 &&
        planExercises.length === 0 &&
        libraryExercises.length === 0
    ) {
        box.innerHTML = '<div class="search-group-title">Nessun risultato trovato</div>';
        box.classList.remove('hidden');
        return;
    }

    let html = '';
    if (clients.length > 0) {
        html += '<div class="search-group-title">Clienti</div>';
        html += clients.map(c => `
            <button type="button" class="search-row-btn" data-search-client="${escapeHtml(c.id)}">
                <span><strong>${escapeHtml(c.name)}</strong> ${c.active_plan_title ? `<small style="color:var(--text-muted)">· ${escapeHtml(c.active_plan_title)}</small>` : ''}</span>
                ${c.channel ? `<span class="badge badge-${escapeHtml(c.channel)}">${escapeHtml(c.channel)}</span>` : ''}
            </button>
        `).join('');
    }
    if (plans.length > 0) {
        html += '<div class="search-group-title">Schede</div>';
        html += plans.map(p => `
            <button type="button" class="search-row-btn" data-search-client="${escapeHtml(p.client_id)}">
                <span>${escapeHtml(p.title)} <small style="color:var(--text-muted)">(${escapeHtml(p.client_name)})</small></span>
                <span class="badge badge-${escapeHtml(p.channel)}">${p.is_active ? 'Attiva' : 'Archivio'}</span>
            </button>
        `).join('');
    }
    if (planExercises.length > 0) {
        html += '<div class="search-group-title">Esercizi nelle schede</div>';
        html += planExercises.map(e => `
            <button type="button" class="search-row-btn" data-search-client="${escapeHtml(e.client_id)}">
                <span>${escapeHtml(e.exercise_name)} <small style="color:var(--text-muted)">· ${escapeHtml(e.client_name)}</small></span>
                <span style="font-size:11px;color:var(--text-dim);">${escapeHtml(e.day_name)}</span>
            </button>
        `).join('');
    }
    if (libraryExercises.length > 0) {
        html += '<div class="search-group-title">Libreria esercizi</div>';
        html += libraryExercises.map(ex => `
            <button type="button" class="search-row-btn" data-search-lib-muscle="${escapeHtml(ex.muscle_group || 'all')}" data-search-lib-name="${escapeHtml(ex.name || '')}">
                <span>${escapeHtml(ex.name)}</span>
                <span class="badge badge-privato">${escapeHtml(MUSCLE_LABEL_MAP[ex.muscle_group] || ex.muscle_group)}</span>
            </button>
        `).join('');
    }

    box.innerHTML = html;
    box.classList.remove('hidden');
}

export function initDashboardEvents() {
    document.getElementById('dash-refresh-btn')?.addEventListener('click', async () => {
        try {
            await Promise.all([refreshDashboard(), adminHooks.refreshArchive()]);
            showToast('Dashboard aggiornata.');
        } catch (err) {
            showToast(err.message || 'Errore aggiornamento dashboard.', 'err');
        }
    });

    document.getElementById('dash-urgent-banner')?.addEventListener('click', (e) => {
        const cid = e.currentTarget.dataset.clientId;
        if (cid) {
            adminState.selectedClientId = cid;
            adminHooks.navigateTo('archive');
        }
    });

    document.getElementById('notif-btn')?.addEventListener('click', () => {
        adminHooks.navigateTo('dashboard');
        document.getElementById('dash-followups-list')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    // Click sulla lista Da Ricontattare (toggle rapido Saldata o apertura cliente)
    document.getElementById('dash-followups-list')?.addEventListener('click', async (e) => {
        const paidBtn = e.target.closest('[data-quick-paid]');
        if (paidBtn) {
            e.stopPropagation();
            const planId = paidBtn.dataset.quickPaid;
            const nextPaid = paidBtn.dataset.nextPaid === '1';
            paidBtn.disabled = true;
            try {
                await api.updatePlan({ id: planId, is_paid: nextPaid });
                await Promise.all([refreshDashboard(), adminHooks.refreshArchive()]);
                showToast(nextPaid ? 'Scheda segnata come saldata.' : 'Saldo riaperto.');
            } catch (err) {
                showToast(err.message || 'Errore aggiornamento saldo.', 'err');
            } finally {
                paidBtn.disabled = false;
            }
            return;
        }

        const row = e.target.closest('[data-open-client]');
        if (row) {
            adminState.selectedClientId = row.dataset.openClient;
            adminHooks.navigateTo('archive');
        }
    });

    // Ricerca globale istantanea in memoria
    const searchInput = document.getElementById('global-search-input');
    const searchBox = document.getElementById('global-search-results');

    const runSearch = () => {
        const q = searchInput?.value.trim() || '';
        if (q.length < 2) {
            searchBox?.classList.add('hidden');
            return;
        }
        renderGlobalSearchDropdown(searchLocally(q));
    };

    searchInput?.addEventListener('input', runSearch);
    searchInput?.addEventListener('focus', runSearch);
    searchInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            searchBox?.classList.add('hidden');
            searchInput.blur();
        }
    });

    searchBox?.addEventListener('click', (e) => {
        const clientBtn = e.target.closest('[data-search-client]');
        if (clientBtn) {
            adminState.selectedClientId = clientBtn.dataset.searchClient;
            searchBox.classList.add('hidden');
            if (searchInput) searchInput.value = '';
            adminHooks.navigateTo('archive');
            return;
        }

        const libBtn = e.target.closest('[data-search-lib-name]');
        if (libBtn) {
            adminState.exerciseFilters.muscle = libBtn.dataset.searchLibMuscle || 'all';
            adminState.exerciseFilters.search = libBtn.dataset.searchLibName || '';
            const exSearchInp = document.getElementById('ex-filter-search');
            if (exSearchInp) exSearchInp.value = adminState.exerciseFilters.search;
            searchBox.classList.add('hidden');
            if (searchInput) searchInput.value = '';
            adminHooks.navigateTo('exercises');
        }
    });

    document.addEventListener('click', (e) => {
        if (searchBox && !e.target.closest('.global-search-wrap')) {
            searchBox.classList.add('hidden');
        }
    });
}