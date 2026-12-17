/* ====================================================================
   AVANGUARD PT v3.1 — DASHBOARD KPI, KANBAN, SCADENZE, INATTIVI & NOTIFICHE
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
    getLocalIsoDate,
    saveSwrCache,
} from './state.js';
import { renderBodyMap } from './body-map.js';

let _draggedTaskId = null;
let _notifOpen = false;
let _notifFilter = 'all';

const LIVE_POLL_MS = 20000;
const LIVE_MIN_GAP_MS = 4000;
let _lastDashboardEtag = '';
let _livePollTimer = null;
let _liveSyncInFlight = false;
let _lastLiveCheckAt = 0;
let _liveListenersBound = false;

function addDaysIsoUtc(isoDate, deltaDays) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
    return dt.toISOString().slice(0, 10);
}

function buildWaHref(phone) {
    let digits = String(phone || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
    if (!digits) return '';
    if (digits.length >= 9 && digits.length <= 10 && !digits.startsWith('39')) {
        digits = `39${digits}`;
    }
    return `https://wa.me/${encodeURIComponent(digits)}`;
}

/* ---------- CENTRO NOTIFICHE MORPH (ROSSO / GIALLO / BLU) ---------- */
function buildUnifiedNotifications() {
    const expiring = Array.isArray(adminState.dashboard.expiring_plans)
        ? adminState.dashboard.expiring_plans
        : [];
    const inactive = Array.isArray(adminState.dashboard.inactive_clients)
        ? adminState.dashboard.inactive_clients
        : [];

    const items = [];

    // 1. Rosso leggero: Schede in scadenza / scadute
    for (const p of expiring) {
        if (!p.is_expiring) continue;
        items.push({
            kind: 'expiring',
            tag: p.is_overdue ? 'Scaduta' : 'In scadenza',
            client_id: p.client_id,
            client_name: p.client_name,
            client_phone: p.client_phone || '',
            recontact_date: p.recontact_date || '',
            subtitle: `${p.plan_title || 'Scheda'} · Scad. ${formatDateIt(p.recontact_date)}`,
            plan_id: p.plan_id,
            sortOrder: p.is_overdue ? 0 : 1,
        });
    }

    // 2. Giallo: Deve ancora pagare
    for (const p of expiring) {
        const unpaid = p.channel !== 'studio' && !p.is_paid && Number(p.price || 0) > 0;
        if (!unpaid) continue;
        items.push({
            kind: 'unpaid',
            tag: `Da pagare · ${formatEur(p.price)}`,
            client_id: p.client_id,
            client_name: p.client_name,
            client_phone: p.client_phone || '',
            subtitle: `${p.plan_title || 'Scheda'} · Canale ${p.channel || 'privato'}`,
            plan_id: p.plan_id,
            sortOrder: 2,
        });
    }

    // 3. Blu: Non usa l'app da un po'
    for (const c of inactive) {
        const msg = c.never_synced
            ? 'Non ha ancora sincronizzato l\'app'
            : `Non apre l'app da ${c.days_inactive} giorni`;
        items.push({
            kind: 'inactive',
            tag: c.never_synced ? 'Mai usata' : `Fermo ${c.days_inactive} gg`,
            client_id: c.client_id,
            client_name: c.client_name,
            client_phone: c.client_phone || '',
            subtitle: `${c.plan_title || 'Scheda attiva'} · ${msg}`,
            plan_id: null,
            sortOrder: 3,
        });
    }

    const feedbacks = Array.isArray(adminState.dashboard.exercise_feedbacks)
        ? adminState.dashboard.exercise_feedbacks
        : [];

    // 4. Viola: Segnalazione esercizio non gradito dall'atleta
    for (const fb of feedbacks) {
        const planPrefix = fb.plan_title ? `${fb.plan_title} · ` : '';
        const dayPrefix = fb.day_name ? `${fb.day_name} · ` : '';
        items.push({
            kind: 'dislike',
            tag: 'Non piace',
            feedback_id: fb.id,
            client_id: fb.client_id,
            client_name: fb.client_name,
            client_phone: fb.client_phone || '',
            subtitle: `${planPrefix}${dayPrefix}${fb.exercise_name}: "${fb.reason}"`,
            plan_id: null,
            sortOrder: 0.5,
        });
    }

    items.sort((a, b) => a.sortOrder - b.sortOrder);
    return items;
}

function renderNotificationsOverlay() {
    const all = buildUnifiedNotifications();
    const filtered = _notifFilter === 'all'
        ? all
        : all.filter(it => it.kind === _notifFilter);

    const totalPill = document.getElementById('notif-total-pill');
    if (totalPill) totalPill.textContent = String(all.length);

    const notifDot = document.getElementById('notif-badge');
    if (notifDot) notifDot.classList.toggle('hidden', all.length === 0);

    document.querySelectorAll('#notif-filter-pills [data-notif-filter]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.notifFilter === _notifFilter);
    });

    const listEl = document.getElementById('dash-notif-list');
    if (!listEl) return;

    if (filtered.length === 0) {
        listEl.innerHTML = '<div class="empty-state-box">Nessuna notifica in questa categoria. Tutto sotto controllo.</div>';
        return;
    }

    listEl.innerHTML = filtered.map((item) => {
        const waUrl = buildWaHref(item.client_phone);
        let actionHtml = '';
        if (item.kind === 'expiring') {
            actionHtml = `
                <button type="button" class="postpone-btn" data-notif-postpone="${escapeHtml(item.plan_id)}" data-recontact="${escapeHtml(item.recontact_date || '')}" data-postpone-days="7" title="Posticipa di 1 settimana">+1s</button>
                <button type="button" class="postpone-btn" data-notif-postpone="${escapeHtml(item.plan_id)}" data-recontact="${escapeHtml(item.recontact_date || '')}" data-postpone-days="14" title="Posticipa di 2 settimane">+2s</button>
                ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="wa-mini-btn" data-stop-open="1">WA ↗</a>` : ''}
            `;
        } else if (item.kind === 'unpaid') {
            actionHtml = `<button type="button" class="paid-toggle-btn" data-notif-paid="${escapeHtml(item.plan_id)}">Segna saldata</button>`;
        } else if (item.kind === 'dislike') {
            actionHtml = `
                ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="wa-mini-btn" data-stop-open="1">WA ↗</a>` : ''}
                <button type="button" class="paid-toggle-btn" data-notif-resolve="${escapeHtml(item.feedback_id)}">✓ Visto</button>
            `;
        } else if (waUrl) {
            actionHtml = `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="wa-mini-btn" data-stop-open="1">WA ↗</a>`;
        }

        return `
            <div class="notif-card is-${escapeHtml(item.kind)}" data-notif-open-client="${escapeHtml(item.client_id)}">
                <div class="notif-card-left">
                    <span class="followup-avatar">${escapeHtml(getInitials(item.client_name))}</span>
                    <div class="notif-card-body">
                        <div class="notif-card-head">
                            <span class="notif-card-name">${escapeHtml(item.client_name)}</span>
                            <span class="notif-kind-tag">${escapeHtml(item.tag)}</span>
                        </div>
                        <div class="notif-card-sub">${escapeHtml(item.subtitle)}</div>
                    </div>
                </div>
                <div class="notif-card-actions">${actionHtml}</div>
            </div>
        `;
    }).join('');
}
export function setNotificationsOverlayOpen(open) {
    _notifOpen = !!open;
    const overlay = document.getElementById('dash-notif-overlay');
    const bellBtn = document.getElementById('notif-btn');

    if (overlay) {
        overlay.classList.toggle('is-open', _notifOpen);
        overlay.setAttribute('aria-hidden', _notifOpen ? 'false' : 'true');
    }
    if (bellBtn) {
        bellBtn.classList.toggle('is-open', _notifOpen);
    }
    if (_notifOpen) {
        renderNotificationsOverlay();
    }
}

/* ---------- KANBAN 6 (TO DO / DONE) ---------- */
function renderKanbanBoard() {
    const tasks = Array.isArray(adminState.dashboard.tasks) ? adminState.dashboard.tasks : [];
    const todos = tasks.filter(t => t.status !== 'done');
    const dones = tasks.filter(t => t.status === 'done');

    const totalEl = document.getElementById('kanban-total-count');
    const todoCountEl = document.getElementById('kanban-todo-count');
    const doneCountEl = document.getElementById('kanban-done-count');
    const clearDoneBtn = document.getElementById('kanban-clear-done-btn');

    if (totalEl) totalEl.textContent = String(tasks.length);
    if (todoCountEl) todoCountEl.textContent = String(todos.length);
    if (doneCountEl) doneCountEl.textContent = String(dones.length);
    if (clearDoneBtn) clearDoneBtn.classList.toggle('hidden', dones.length === 0);

    const renderCard = (t) => {
        const isDone = t.status === 'done';
        const isHigh = t.priority === 'high';
        return `
            <div class="kanban-card ${isDone ? 'is-done' : ''} ${isHigh ? 'is-high' : ''}"
                 draggable="true"
                 data-task-id="${escapeHtml(t.id)}"
                 data-task-status="${isDone ? 'done' : 'todo'}">
                <button type="button"
                        class="kanban-check-btn"
                        data-task-toggle="${escapeHtml(t.id)}"
                        data-next-status="${isDone ? 'todo' : 'done'}"
                        title="${isDone ? 'Riporta in To Do' : 'Segna come fatto'}">✓</button>
                <span class="kanban-card-title">${escapeHtml(t.title)}</span>
                <button type="button"
                        class="kanban-del-btn"
                        data-task-del="${escapeHtml(t.id)}"
                        title="Elimina task">×</button>
            </div>
        `;
    };

    const todoHost = document.getElementById('kanban-todo-list');
    const doneHost = document.getElementById('kanban-done-list');

    if (todoHost) {
        todoHost.innerHTML = todos.length > 0
            ? todos.map(renderCard).join('')
            : '<div class="kanban-empty">Nessun task da fare</div>';
    }
    if (doneHost) {
        doneHost.innerHTML = dones.length > 0
            ? dones.map(renderCard).join('')
            : '<div class="kanban-empty">Trascina qui o spunta</div>';
    }
}

async function moveKanbanTask(taskId, nextStatus) {
    const tasks = adminState.dashboard.tasks || [];
    const target = tasks.find(t => t.id === taskId);
    if (!target || target.status === nextStatus) return;

    const prevStatus = target.status;
    target.status = nextStatus;
    renderKanbanBoard();

    try {
        await api.updateTask({ id: taskId, status: nextStatus });
    } catch (err) {
        target.status = prevStatus;
        renderKanbanBoard();
        showToast(err.message || 'Errore aggiornamento task.', 'err');
    }
}

/* ---------- GRAFICI SVG ---------- */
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
                <text x="52" y="56" text-anchor="middle" fill="#f3f5f8" font-size="20" font-weight="800" font-family="Inter, sans-serif">${totalCenter}</text>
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

    host.innerHTML = `
        <div class="rev-bars-grid">
            ${list.map((b, idx) => {
                const val = Number(b.revenue) || 0;
                const pct = val > 0 ? Math.max(8, Math.round((val / maxRev) * 100)) : 4;
                const isLast = idx === list.length - 1;
                return `
                    <div class="rev-bar-col ${isLast ? 'is-current' : ''}" title="${escapeHtml(b.label)}: ${escapeHtml(formatEur(val))} (${b.plans || 0} schede)">
                        <span class="rev-bar-val tabular-nums">${val > 0 ? escapeHtml(formatEur(val)) : ''}</span>
                        <div class="rev-bar-track">
                            <div class="rev-bar-fill" style="height:${pct}%;"></div>
                        </div>
                        <span class="rev-bar-lbl">${escapeHtml(b.label)}</span>
                    </div>
                `;
            }).join('')}
        </div>
    `;
}

function buildListSkeletonRows(count = 3) {
    return Array.from({ length: count }, (_, i) => `
        <div class="skel-row-card" aria-hidden="true">
            <span class="skel skel-circle" style="width:32px;height:32px;"></span>
            <div class="skel-row-body">
                <span class="skel skel-line" style="width:${i % 2 === 0 ? 64 : 52}%;"></span>
                <span class="skel skel-line-sm" style="width:${i % 2 === 0 ? 44 : 38}%;"></span>
            </div>
            <span class="skel skel-pill"></span>
        </div>
    `).join('');
}

function buildKanbanSkeletonCards(count = 3) {
    return Array.from({ length: count }, (_, i) => `
        <div class="skel-kanban-card" aria-hidden="true">
            <span class="skel skel-line" style="width:${i % 2 === 0 ? 85 : 68}%;"></span>
            <span class="skel skel-line-sm" style="width:${i % 2 === 0 ? 48 : 40}%;"></span>
        </div>
    `).join('');
}

function renderDashboardSkeleton(skipBodyMap = false) {
    ['kpi-plans-month', 'kpi-expiring-soon', 'kpi-revenue-month', 'kpi-unpaid-amount'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '<span class="skel skel-kpi" aria-hidden="true"></span>';
    });

    const urgentEl = document.getElementById('dash-urgent-banner');
    if (urgentEl) {
        urgentEl.classList.add('is-clear');
        delete urgentEl.dataset.clientId;
        urgentEl.innerHTML = '<span class="skel skel-line" style="width:72%;" aria-hidden="true"></span>';
    }

    const expListEl = document.getElementById('dash-expiring-list');
    if (expListEl) expListEl.innerHTML = buildListSkeletonRows(3);

    const inactListEl = document.getElementById('dash-inactive-list');
    if (inactListEl) inactListEl.innerHTML = buildListSkeletonRows(2);

    const todoHost = document.getElementById('kanban-todo-list');
    const doneHost = document.getElementById('kanban-done-list');
    if (todoHost) todoHost.innerHTML = buildKanbanSkeletonCards(3);
    if (doneHost) doneHost.innerHTML = buildKanbanSkeletonCards(2);

    const donutHost = document.getElementById('chart-client-types');
    if (donutHost) {
        donutHost.innerHTML = `
            <div class="skel skel-donut-ring" aria-hidden="true"></div>
            <div class="donut-legend" aria-hidden="true">
                <span class="skel skel-line" style="width:82%;"></span>
                <span class="skel skel-line" style="width:70%;"></span>
                <span class="skel skel-line" style="width:76%;"></span>
            </div>
        `;
    }

    const barsHost = document.getElementById('chart-monthly-revenue');
    if (barsHost) {
        const heights = [42, 64, 52, 78, 58, 86];
        barsHost.innerHTML = `
            <div class="skel-bars-grid" aria-hidden="true">
                ${heights.map(h => `
                    <div class="skel-bar-col">
                        <span class="skel skel-bar-fill" style="height:${h}%;"></span>
                        <span class="skel skel-line-sm" style="width:24px;"></span>
                    </div>
                `).join('')}
            </div>
        `;
    }

    if (!skipBodyMap) renderBodyMap();
}

/* ---------- RENDER DASHBOARD ---------- */
export function renderDashboardView({ skipBodyMap = false } = {}) {
    if (adminState.loading.dashboard) {
        renderDashboardSkeleton(skipBodyMap);
        return;
    }
    const {
        kpis,
        client_breakdown,
        monthly_revenue_chart,
        expiring_plans,
        inactive_clients,
    } = adminState.dashboard;

    const expiring = Array.isArray(expiring_plans) ? expiring_plans : [];
    const inactive = Array.isArray(inactive_clients) ? inactive_clients : [];

    document.getElementById('kpi-plans-month').textContent = String(kpis.plans_month || 0);
    document.getElementById('kpi-expiring-soon').textContent = String(kpis.expiring_soon || 0);
    document.getElementById('kpi-revenue-month').textContent = formatEur(kpis.revenue_month || 0);
    document.getElementById('kpi-unpaid-amount').textContent = formatEur(kpis.unpaid_amount || 0);

    // Banner urgenza compatto
    const urgentEl = document.getElementById('dash-urgent-banner');
    const firstUrgent = expiring.find(f => f.is_expiring) || expiring[0] || null;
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

    // Card 1 Destra (a filo card principale): In Scadenza & Da Saldare
    const expCountEl = document.getElementById('expiring-count');
    if (expCountEl) expCountEl.textContent = String(expiring.length);

    const expListEl = document.getElementById('dash-expiring-list');
    if (expListEl) {
        if (expiring.length === 0) {
            expListEl.innerHTML = '<div class="empty-state-box" style="padding:18px 12px;">Nessuna scheda in scadenza o da saldare.</div>';
        } else {
            expListEl.innerHTML = expiring.map(item => {
                const chClass = `badge-${item.channel || 'privato'}`;
                const paidBtn = item.channel !== 'studio'
                    ? `<button type="button" class="paid-toggle-btn ${item.is_paid ? 'is-paid' : ''}" data-quick-paid="${escapeHtml(item.plan_id)}" data-next-paid="${item.is_paid ? '0' : '1'}">${item.is_paid ? '✓ Saldata' : 'Salda'}</button>`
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

    // Card 2 Destra (a filo grafici): Da Ricontattare (non usano l'app da >= 7 gg)
    const inactCountEl = document.getElementById('inactive-count');
    if (inactCountEl) inactCountEl.textContent = String(inactive.length);

    const inactListEl = document.getElementById('dash-inactive-list');
    if (inactListEl) {
        if (inactive.length === 0) {
            inactListEl.innerHTML = '<div class="empty-state-box" style="padding:14px 10px;">Tutti gli atleti stanno usando l\'app regolarmente.</div>';
        } else {
            inactListEl.innerHTML = inactive.map(item => {
                const waUrl = buildWaHref(item.client_phone);
                const statusTxt = item.never_synced
                    ? 'Mai sincronizzato'
                    : `Fermo da ${item.days_inactive} gg`;
                const waBtn = waUrl
                    ? `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="wa-mini-btn" data-stop-open="1">WA ↗</a>`
                    : `<span class="badge badge-studio">S${item.current_week}</span>`;

                return `
                    <div class="followup-item" data-open-client="${escapeHtml(item.client_id)}">
                        <span class="followup-avatar">${escapeHtml(getInitials(item.client_name))}</span>
                        <div class="followup-main">
                            <div class="followup-name">${escapeHtml(item.client_name)}</div>
                            <div class="followup-meta">
                                <span class="badge badge-online">${escapeHtml(statusTxt)}</span>
                            </div>
                        </div>
                        ${waBtn}
                    </div>
                `;
            }).join('');
        }
    }

    renderNotificationsOverlay();
    renderKanbanBoard();
    renderClientTypesDonut(client_breakdown);
    renderMonthlyRevenueBars(monthly_revenue_chart);
    if (!skipBodyMap) renderBodyMap();
    
}

function updateLiveBadgeUi(mode = 'live') {
    const el = document.getElementById('dash-live-pill');
    if (!el) return;
    el.classList.toggle('is-offline', mode === 'offline');
    el.classList.toggle('is-syncing', mode === 'syncing');
    el.title = mode === 'offline'
        ? 'Offline — in attesa di connessione'
        : 'Aggiornamento automatico attivo (ogni 20s e al rientro sulla scheda)';
    const lbl = el.querySelector('.live-pill-text');
    if (lbl) lbl.textContent = mode === 'offline' ? 'Offline' : 'Live';
}

export async function refreshDashboard({ silent = false, force = !silent } = {}) {
    if (silent && _liveSyncInFlight) return { changed: false };
    _liveSyncInFlight = true;
    _lastLiveCheckAt = Date.now();
    if (!silent) updateLiveBadgeUi('syncing');

    try {
        const res = await api.getDashboardChecked(force ? '' : _lastDashboardEtag);

        if (res.notModified) {
            adminState.loading.dashboard = false;
            updateLiveBadgeUi('live');
            return { changed: false };
        }

        const data = res.data || {};
        if (res.etag) _lastDashboardEtag = res.etag;

        const prevFeedbackIds = new Set(
            (adminState.dashboard.exercise_feedbacks || []).map(f => f.id)
        );
        const nextFeedbacks = Array.isArray(data.exercise_feedbacks) ? data.exercise_feedbacks : [];

        adminState.dashboard = {
            kpis: data.kpis || { plans_month: 0, expiring_soon: 0, revenue_month: 0, unpaid_amount: 0 },
            client_breakdown: data.client_breakdown || { total_active: 0, privato: 0, studio: 0, online: 0 },
            monthly_revenue_chart: data.monthly_revenue_chart || [],
            expiring_plans: Array.isArray(data.expiring_plans) ? data.expiring_plans : (data.follow_ups || []),
            inactive_clients: Array.isArray(data.inactive_clients) ? data.inactive_clients : [],
            follow_ups: data.follow_ups || [],
            tasks: Array.isArray(data.tasks) ? data.tasks : [],
            exercise_feedbacks: nextFeedbacks,
        };

        if (adminState.trainer?.id) {
            saveSwrCache(adminState.trainer.id, { dashboard: adminState.dashboard });
        }


        adminState.loading.dashboard = false;
        if (adminState.activeView === 'dashboard') {
            renderDashboardView({ skipBodyMap: silent });
        } else {
            renderNotificationsOverlay();
        }

        // Notifica live istantanea se è arrivata una nuova segnalazione esercizio dall'atleta
        if (silent) {
            const newFeedbacks = nextFeedbacks.filter(fb => !prevFeedbackIds.has(fb.id));
            if (newFeedbacks.length > 0) {
                const bell = document.getElementById('notif-btn');
                if (bell) {
                    bell.classList.remove('has-live-ping');
                    void bell.offsetWidth;
                    bell.classList.add('has-live-ping');
                }
                if (newFeedbacks.length === 1) {
                    const fb = newFeedbacks[0];
                    showToast(`Nuova segnalazione da ${fb.client_name}: ${fb.exercise_name}`);
                } else {
                    showToast(`${newFeedbacks.length} nuove segnalazioni dagli atleti!`);
                }
            }

            // Se sei in Archivio e qualcosa in dashboard è cambiato, aggiorna silenziosamente anche l'archivio
            if (adminState.activeView === 'archive') {
                adminHooks.refreshArchive().catch(() => {});
            }
        }

        updateLiveBadgeUi('live');
        return { changed: true };
    } catch (err) {
        if (adminState.loading.dashboard) {
            adminState.loading.dashboard = false;
            if (adminState.activeView === 'dashboard') {
                renderDashboardView({ skipBodyMap: true });
            }
        }
        if (!navigator.onLine) updateLiveBadgeUi('offline');
        if (!silent) throw err;
        return { changed: false };
    } finally {
        _liveSyncInFlight = false;
    }
}

async function runSilentLiveTick() {
    if (!adminState.trainer || document.hidden || !navigator.onLine) return;
    if (Date.now() - _lastLiveCheckAt < LIVE_MIN_GAP_MS) return;
    await refreshDashboard({ silent: true, force: false });
}

export function startLiveSync() {
    stopLiveSync({ keepEtag: true });
    updateLiveBadgeUi(navigator.onLine ? 'live' : 'offline');

    _livePollTimer = setInterval(runSilentLiveTick, LIVE_POLL_MS);

    if (!_liveListenersBound) {
        _liveListenersBound = true;
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) runSilentLiveTick();
        });
        window.addEventListener('focus', () => {
            runSilentLiveTick();
        });
        window.addEventListener('online', () => {
            updateLiveBadgeUi('live');
            runSilentLiveTick();
        });
        window.addEventListener('offline', () => {
            updateLiveBadgeUi('offline');
        });
    }
}

export function stopLiveSync({ keepEtag = false } = {}) {
    if (_livePollTimer) {
        clearInterval(_livePollTimer);
        _livePollTimer = null;
    }
    if (!keepEtag) {
        _lastDashboardEtag = '';
    }
}

/* ---------- RICERCA GLOBALE IN MEMORIA ---------- */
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

/* ---------- EVENTI DASHBOARD, NOTIFICHE & KANBAN ---------- */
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
            adminState.archiveViewMode = 'detail';
            adminHooks.navigateTo('archive');
        }
    });

    // Campanella notifiche -> Morph overlay dentro la card principale
    document.getElementById('notif-btn')?.addEventListener('click', () => {
        if (adminState.activeView !== 'dashboard') {
            adminHooks.navigateTo('dashboard');
            requestAnimationFrame(() => setNotificationsOverlayOpen(true));
        } else {
            setNotificationsOverlayOpen(!_notifOpen);
        }
    });

    document.getElementById('notif-overlay-close')?.addEventListener('click', () => {
        setNotificationsOverlayOpen(false);
    });

    document.querySelectorAll('[data-body-side]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (_notifOpen) setNotificationsOverlayOpen(false);
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && _notifOpen) {
            setNotificationsOverlayOpen(false);
        }
    });

    document.getElementById('notif-filter-pills')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-notif-filter]');
        if (!btn) return;
        _notifFilter = btn.dataset.notifFilter || 'all';
        renderNotificationsOverlay();
    });

    document.getElementById('dash-notif-list')?.addEventListener('click', async (e) => {
        if (e.target.closest('[data-stop-open]')) return;

        const postponeBtn = e.target.closest('[data-notif-postpone]');
        if (postponeBtn) {
            e.stopPropagation();
            const planId = postponeBtn.dataset.notifPostpone;
            const curRec = postponeBtn.dataset.recontact || '';
            const deltaDays = Number(postponeBtn.dataset.postponeDays) || 7;
            const todayIso = getLocalIsoDate();
            const baseIso = (/^\d{4}-\d{2}-\d{2}$/.test(curRec) && curRec > todayIso) ? curRec : todayIso;
            const nextRecontact = addDaysIsoUtc(baseIso, deltaDays);

            postponeBtn.disabled = true;
            try {
                await api.updatePlan({ id: planId, recontact_date: nextRecontact });
                await Promise.all([refreshDashboard(), adminHooks.refreshArchive()]);
                showToast(`Scadenza posticipata al ${formatDateIt(nextRecontact)}.`);
            } catch (err) {
                showToast(err.message || 'Errore posticipo scadenza.', 'err');
            } finally {
                postponeBtn.disabled = false;
            }
            return;
        }

        const paidBtn = e.target.closest('[data-notif-paid]');
        const resolveBtn = e.target.closest('[data-notif-resolve]');
        if (resolveBtn) {
            e.stopPropagation();
            const fbId = resolveBtn.dataset.notifResolve;
            resolveBtn.disabled = true;
            try {
                await api.resolveFeedback(fbId);
                adminState.dashboard.exercise_feedbacks = (adminState.dashboard.exercise_feedbacks || []).filter(f => f.id !== fbId);
                renderNotificationsOverlay();
                showToast('Segnalazione archiviata.');
            } catch (err) {
                showToast(err.message || 'Errore archiviazione segnalazione.', 'err');
            } finally {
                resolveBtn.disabled = false;
            }
            return;
        }
        if (paidBtn) {
            e.stopPropagation();
            const planId = paidBtn.dataset.notifPaid;
            paidBtn.disabled = true;
            try {
                await api.updatePlan({ id: planId, is_paid: true });
                await Promise.all([refreshDashboard(), adminHooks.refreshArchive()]);
                showToast('Scheda segnata come saldata.');
            } catch (err) {
                showToast(err.message || 'Errore aggiornamento saldo.', 'err');
            } finally {
                paidBtn.disabled = false;
            }
            return;
        }

        const card = e.target.closest('[data-notif-open-client]');
        if (card) {
            setNotificationsOverlayOpen(false);
            adminState.selectedClientId = card.dataset.notifOpenClient;
            adminState.archiveViewMode = 'detail';
            adminHooks.navigateTo('archive');
        }
    });
    
    // Eventi lista In Scadenza
    document.getElementById('dash-expiring-list')?.addEventListener('click', async (e) => {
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
            adminState.archiveViewMode = 'detail';
            adminHooks.navigateTo('archive');
        }
    });

    // Eventi lista Da Ricontattare (inattivi 7+ gg)
    document.getElementById('dash-inactive-list')?.addEventListener('click', (e) => {
        if (e.target.closest('[data-stop-open]')) return;
        const row = e.target.closest('[data-open-client]');
        if (row) {
            adminState.selectedClientId = row.dataset.openClient;
            adminState.archiveViewMode = 'detail';
            adminHooks.navigateTo('archive');
        }
    });

    // Kanban: toggle priorità sul form
    const prioBtn = document.getElementById('kanban-priority-toggle');
    prioBtn?.addEventListener('click', () => {
        const next = prioBtn.dataset.priority === 'high' ? 'normal' : 'high';
        prioBtn.dataset.priority = next;
        prioBtn.classList.toggle('is-high', next === 'high');
    });

    // Kanban: aggiungi task
    document.getElementById('kanban-add-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const inp = document.getElementById('kanban-new-title');
        const title = inp?.value.trim() || '';
        if (!title) return;

        const priority = prioBtn?.dataset.priority === 'high' ? 'high' : 'normal';
        inp.disabled = true;
        try {
            const res = await api.createTask({ title, status: 'todo', priority });
            if (res?.task) {
                adminState.dashboard.tasks.unshift(res.task);
                renderKanbanBoard();
            }
            inp.value = '';
            if (prioBtn) {
                prioBtn.dataset.priority = 'normal';
                prioBtn.classList.remove('is-high');
            }
        } catch (err) {
            showToast(err.message || 'Errore creazione task.', 'err');
        } finally {
            inp.disabled = false;
            inp.focus();
        }
    });

    // Kanban: pulisci tutti i completati
    document.getElementById('kanban-clear-done-btn')?.addEventListener('click', async () => {
        const prev = [...(adminState.dashboard.tasks || [])];
        adminState.dashboard.tasks = prev.filter(t => t.status !== 'done');
        renderKanbanBoard();
        try {
            await api.clearDoneTasks();
            showToast('Task completati rimossi.');
        } catch (err) {
            adminState.dashboard.tasks = prev;
            renderKanbanBoard();
            showToast(err.message || 'Errore pulizia task.', 'err');
        }
    });

    // Kanban: click spunta / elimina + drag & drop tra To Do e Done
    const kanbanPanel = document.querySelector('.kanban-panel');
    kanbanPanel?.addEventListener('click', async (e) => {
        const toggleBtn = e.target.closest('[data-task-toggle]');
        if (toggleBtn) {
            await moveKanbanTask(toggleBtn.dataset.taskToggle, toggleBtn.dataset.nextStatus);
            return;
        }

        const delBtn = e.target.closest('[data-task-del]');
        if (delBtn) {
            const id = delBtn.dataset.taskDel;
            const prev = [...(adminState.dashboard.tasks || [])];
            adminState.dashboard.tasks = prev.filter(t => t.id !== id);
            renderKanbanBoard();
            try {
                await api.deleteTask(id);
            } catch (err) {
                adminState.dashboard.tasks = prev;
                renderKanbanBoard();
                showToast(err.message || 'Errore eliminazione task.', 'err');
            }
        }
    });

    kanbanPanel?.addEventListener('dragstart', (e) => {
        const card = e.target.closest('[data-task-id]');
        if (!card) return;
        _draggedTaskId = card.dataset.taskId;
        card.classList.add('is-dragging');
        e.dataTransfer?.setData('text/plain', _draggedTaskId);
    });

    kanbanPanel?.addEventListener('dragend', (e) => {
        e.target.closest('[data-task-id]')?.classList.remove('is-dragging');
        kanbanPanel.querySelectorAll('[data-kanban-drop]').forEach(c => c.classList.remove('is-drag-over'));
        _draggedTaskId = null;
    });

    kanbanPanel?.querySelectorAll('[data-kanban-drop]').forEach((col) => {
        col.addEventListener('dragover', (e) => {
            e.preventDefault();
            col.classList.add('is-drag-over');
        });
        col.addEventListener('dragleave', (e) => {
            if (!col.contains(e.relatedTarget)) col.classList.remove('is-drag-over');
        });
        col.addEventListener('drop', async (e) => {
            e.preventDefault();
            col.classList.remove('is-drag-over');
            const id = _draggedTaskId || e.dataTransfer?.getData('text/plain');
            if (id) await moveKanbanTask(id, col.dataset.kanbanDrop);
        });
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
            adminState.archiveViewMode = 'detail';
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