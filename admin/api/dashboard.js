/* ====================================================================
   AVANGUARD ADMIN v3.1 - DASHBOARD KPI, SCADENZE, INATTIVI & KANBAN
   ==================================================================== */

const crypto = require('crypto');

const {
    checkRateLimit,
    setSecurityHeaders,
    getSupabaseConfig,
    sbRequest,
    sbRequestAll,
    todayIsoDate,
    addDaysIso,
    parseJsonBody,
} = require('./_lib/db');

const { 
    authenticateTrainer,
    isValidUuid,

} = require('./_lib/crypto');

const INACTIVE_DAYS_THRESHOLD = 7;

function buildLastSixMonthsBuckets(refIsoDate) {
    const [yStr, mStr] = refIsoDate.split('-');
    let year = Number(yStr);
    let month = Number(mStr);
    const buckets = [];

    for (let i = 5; i >= 0; i--) {
        let m = month - i;
        let y = year;
        while (m <= 0) {
            m += 12;
            y -= 1;
        }
        const key = `${y}-${String(m).padStart(2, '0')}`;
        const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('it-IT', {
            month: 'short',
            timeZone: 'UTC',
        });
        buckets.push({
            key,
            label: label.replace('.', '').charAt(0).toUpperCase() + label.replace('.', '').slice(1),
            revenue: 0,
            plans: 0,
        });
    }
    return buckets;
}

async function fetchProgressForClients(cfg, clientIds) {
    if (!Array.isArray(clientIds) || clientIds.length === 0) return [];
    const chunks = [];
    for (let i = 0; i < clientIds.length; i += 80) {
        chunks.push(clientIds.slice(i, i + 80));
    }
    const results = await Promise.all(
        chunks.map(chunk =>
            sbRequest(
                cfg,
                `client_progress?client_id=in.(${chunk.join(',')})&select=client_id,current_week,updated_at`
            )
        )
    );
    const rows = [];
    for (const r of results) {
        if (r.ok && Array.isArray(r.data)) rows.push(...r.data);
    }
    return rows;
}

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    if (req.method !== 'GET' && req.method !== 'PATCH') {
        res.setHeader('Allow', 'GET, PATCH');
        return res.status(405).json({ error: 'Metodo non consentito.' });
    }

    const cfg = getSupabaseConfig();
    if (!cfg.ok) return res.status(500).json({ error: cfg.error });

    const rl = checkRateLimit(req, { scope: 'dashboard-get', maxReq: 90 });
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({ error: 'Troppe richieste. Riprova tra poco.' });
    }

    const trainer = await authenticateTrainer(req, res, cfg);
    if (!trainer) return;

    if (req.method === 'PATCH') {
        const body = parseJsonBody(req, res, 8 * 1024);
        if (!body) return;
        const id = typeof body.id === 'string' ? body.id.trim() : '';
        if (body.action !== 'resolve_feedback' || !isValidUuid(id)) {
            return res.status(400).json({ error: 'Richiesta non valida.' });
        }
        const tid = encodeURIComponent(trainer.id);
        const updRes = await sbRequest(
            cfg,
            `exercise_feedback?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}`,
            { method: 'PATCH', prefer: 'return=minimal', body: { is_resolved: true } }
        );
        if (!updRes.ok) return res.status(502).json({ error: 'Errore aggiornamento segnalazione.' });
        return res.status(200).json({ ok: true, resolved_id: id });
    }

    try {
        const tid = encodeURIComponent(trainer.id);
        const [clientsRes, plansRes, tasksRes, feedbackRes] = await Promise.all([
            sbRequestAll(cfg, `clients?trainer_id=eq.${tid}&select=id,name,phone,client_code_hint,private_notes,created_at,updated_at&order=name.asc,id.asc`),
            sbRequestAll(cfg, `workout_plans?trainer_id=eq.${tid}&select=id,client_id,title,total_weeks,is_active,channel,price,is_paid,start_date,recontact_date,created_at,updated_at&order=created_at.desc,id.asc`),
            sbRequestAll(cfg, `trainer_tasks?trainer_id=eq.${tid}&select=id,title,status,priority,sort_order,created_at,updated_at&order=sort_order.asc,created_at.desc,id.asc`),
            sbRequest(cfg, `exercise_feedback?trainer_id=eq.${tid}&is_resolved=eq.false&select=id,client_id,plan_id,day_id,exercise_id,exercise_name,day_name,reason,updated_at,created_at&order=updated_at.desc&limit=30`),
        ]);

        if (!clientsRes.ok || !plansRes.ok) {
            return res.status(502).json({ error: 'Errore caricamento dati dashboard.' });
        }

        const clients = Array.isArray(clientsRes.data) ? clientsRes.data : [];
        const plans = Array.isArray(plansRes.data) ? plansRes.data : [];
        const tasks = tasksRes.ok && Array.isArray(tasksRes.data) ? tasksRes.data : [];

        // Carica i progressi SOLO per i clienti di questo PT
        const progresses = await fetchProgressForClients(cfg, clients.map(c => c.id));

        const clientMap = new Map(clients.map(c => [c.id, c]));
        const progressMap = new Map(progresses.map(p => [p.client_id, p]));

        const today = todayIsoDate();
        const currentMonthPrefix = today.slice(0, 7);
        const alertHorizon = addDaysIso(today, 7);

        let plansMonth = 0;
        let revenueMonth = 0;
        let unpaidAmount = 0;
        let expiringSoon = 0;

        const channelCounts = { privato: 0, studio: 0, online: 0 };
        const monthBuckets = buildLastSixMonthsBuckets(today);
        const bucketMap = new Map(monthBuckets.map(b => [b.key, b]));

        const activePlanByClient = new Map();
        const expiringPlans = [];

        for (const plan of plans) {
            const client = clientMap.get(plan.client_id);
            if (!client) continue;

            if (plan.is_active && !activePlanByClient.has(plan.client_id)) {
                activePlanByClient.set(plan.client_id, plan);
                const ch = (plan.channel === 'studio' || plan.channel === 'online') ? plan.channel : 'privato';
                channelCounts[ch] += 1;
            }

            const startStr = typeof plan.start_date === 'string' ? plan.start_date.slice(0, 10) : '';
            const priceNum = (plan.channel !== 'studio' && plan.price !== null && plan.price !== undefined)
                ? Number(plan.price)
                : 0;
            const validPrice = Number.isFinite(priceNum) && priceNum > 0 ? priceNum : 0;

            if (startStr.startsWith(currentMonthPrefix)) {
                plansMonth += 1;
                if (plan.channel !== 'studio' && plan.is_paid) {
                    revenueMonth += validPrice;
                }
            }

            const monthKey = startStr.slice(0, 7);
            if (plan.channel !== 'studio' && plan.is_paid && bucketMap.has(monthKey)) {
                const b = bucketMap.get(monthKey);
                b.revenue = Number((b.revenue + validPrice).toFixed(2));
                b.plans += 1;
            }

            if (plan.channel !== 'studio' && !plan.is_paid && validPrice > 0) {
                unpaidAmount += validPrice;
            }

            const isTerminated = /\(terminata\)\s*$/i.test(String(plan.title || ''));
            const recontactStr = typeof plan.recontact_date === 'string' ? plan.recontact_date.slice(0, 10) : '';
            const isExpiring = plan.is_active && !isTerminated && recontactStr && recontactStr <= alertHorizon;
            const isOverdueRecontact = plan.is_active && !isTerminated && recontactStr && recontactStr <= today;

            if (isExpiring) {
                expiringSoon += 1;
            }

            const needsAction = isExpiring || (plan.channel !== 'studio' && !plan.is_paid && validPrice > 0);
            if (needsAction) {
                const prog = progressMap.get(plan.client_id) || null;
                expiringPlans.push({
                    plan_id: plan.id,
                    client_id: plan.client_id,
                    client_name: client.name,
                    client_phone: client.phone || '',
                    plan_title: plan.title,
                    channel: plan.channel,
                    price: plan.channel === 'studio' ? null : validPrice,
                    is_paid: !!plan.is_paid,
                    start_date: startStr,
                    recontact_date: recontactStr,
                    is_expiring: !!isExpiring,
                    is_overdue: !!isOverdueRecontact,
                    current_week: prog ? Number(prog.current_week) : 1,
                });
            }
        }

        expiringPlans.sort((a, b) => {
            if (a.is_expiring !== b.is_expiring) return a.is_expiring ? -1 : 1;
            if (a.is_paid !== b.is_paid) return a.is_paid ? 1 : -1;
            return String(a.recontact_date || '9999-99-99').localeCompare(String(b.recontact_date || '9999-99-99'));
        });

        // Clienti "Da Ricontattare": hanno una scheda attiva ma non sincronizzano l'app da >= 7 giorni (o mai)
        const nowMs = Date.now();
        const inactiveClients = [];
        for (const client of clients) {
            const activePlan = activePlanByClient.get(client.id);
            if (!activePlan) continue;

            const prog = progressMap.get(client.id) || null;
            const lastSyncMs = prog ? Number(prog.updated_at) || 0 : 0;
            const neverSynced = lastSyncMs <= 0;
            const daysInactive = neverSynced
                ? null
                : Math.floor((nowMs - lastSyncMs) / (1000 * 60 * 60 * 24));

            if (neverSynced || daysInactive >= INACTIVE_DAYS_THRESHOLD) {
                inactiveClients.push({
                    client_id: client.id,
                    client_name: client.name,
                    client_phone: client.phone || '',
                    channel: activePlan.channel || 'privato',
                    plan_title: activePlan.title || '',
                    current_week: prog ? Number(prog.current_week) || 1 : 1,
                    last_sync_at: lastSyncMs,
                    days_inactive: daysInactive,
                    never_synced: neverSynced,
                });
            }
        }

        inactiveClients.sort((a, b) => {
            if (a.never_synced !== b.never_synced) return a.never_synced ? 1 : -1;
            return (b.days_inactive || 0) - (a.days_inactive || 0);
        });

        const planTitleById = new Map(plans.map(p => [p.id, p.title]));
        const rawFeedbacks = feedbackRes.ok && Array.isArray(feedbackRes.data) ? feedbackRes.data : [];
        const exerciseFeedbacks = rawFeedbacks
            .map(fb => {
                const cl = clientMap.get(fb.client_id);
                if (!cl) return null;
                return {
                    id: fb.id,
                    client_id: fb.client_id,
                    client_name: cl.name,
                    client_phone: cl.phone || '',
                    plan_title: planTitleById.get(fb.plan_id) || '',
                    exercise_name: fb.exercise_name,
                    day_name: fb.day_name || '',
                    reason: fb.reason,
                    updated_at: Number(fb.updated_at) || 0,
                };
            })
            .filter(Boolean);

        const payload = {
            trainer: {
                id: trainer.id,
                name: trainer.name,
                dashboard_logo_url: trainer.dashboard_logo_url || null,
                pdf_logo_url: trainer.pdf_logo_url || null,
                },
            kpis: {
                plans_month: plansMonth,
                expiring_soon: expiringSoon,
                revenue_month: Number(revenueMonth.toFixed(2)),
                unpaid_amount: Number(unpaidAmount.toFixed(2)),
            },
            client_breakdown: {
                total_active: clients.length,
                privato: channelCounts.privato,
                studio: channelCounts.studio,
                online: channelCounts.online,
            },
            monthly_revenue_chart: monthBuckets,
            expiring_plans: expiringPlans.slice(0, 25),
            inactive_clients: inactiveClients.slice(0, 25),
            follow_ups: expiringPlans.slice(0, 25),
            tasks,
            exercise_feedbacks: exerciseFeedbacks,
        };

        const payloadJson = JSON.stringify(payload);
        const etag = `W/"${crypto.createHash('sha1').update(payloadJson).digest('base64url').slice(0, 22)}"`;
        res.setHeader('ETag', etag);

        const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
        if (ifNoneMatch && ifNoneMatch === etag) {
            return res.status(304).end();
        }

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).send(payloadJson);
    } catch (err) {
        console.error('Errore interno /api/dashboard:', err);
        return res.status(500).json({ error: 'Errore interno dashboard.' });
    }
};