/* ====================================================================
   AVANGUARD ADMIN v3.1 - DASHBOARD KPI, STATS, EXPIRING & SEARCH
   ==================================================================== */

const {
    checkRateLimit,
    setSecurityHeaders,
    getSupabaseConfig,
    sbRequest,
    todayIsoDate,
    addDaysIso,
} = require('./_lib/db');

const { authenticateTrainer } = require('./_lib/crypto');

function buildLastSixMonthsBuckets(refIsoDate) {
    const [yStr, mStr] = refIsoDate.split('-');
    let year = Number(yStr);
    let month = Number(mStr); // 1..12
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

function countExercisesInDays(daysJson) {
    if (!Array.isArray(daysJson)) return 0;
    return daysJson.reduce((sum, d) => sum + (Array.isArray(d?.exercises) ? d.exercises.length : 0), 0);
}

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).json({ error: 'Metodo non consentito. Usa GET.' });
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

    try {
        const tid = encodeURIComponent(trainer.id);
        const [clientsRes, plansRes, progressRes] = await Promise.all([
            sbRequest(cfg, `clients?trainer_id=eq.${tid}&select=id,name,phone,client_code_hint,private_notes,created_at,updated_at&order=name.asc`),
            sbRequest(cfg, `workout_plans?trainer_id=eq.${tid}&select=id,client_id,title,total_weeks,days_json,is_active,channel,price,is_paid,start_date,recontact_date,created_at,updated_at&order=created_at.desc`),
            sbRequest(cfg, `client_progress?select=client_id,current_week,updated_at`),
        ]);

        if (!clientsRes.ok || !plansRes.ok) {
            return res.status(502).json({ error: 'Errore caricamento dati dashboard.' });
        }

        const clients = Array.isArray(clientsRes.data) ? clientsRes.data : [];
        const plans = Array.isArray(plansRes.data) ? plansRes.data : [];
        const progresses = progressRes.ok && Array.isArray(progressRes.data) ? progressRes.data : [];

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
        const followUps = [];

        for (const plan of plans) {
            const client = clientMap.get(plan.client_id);
            if (!client) continue;

            // Conta nel grafico canali solo la scheda attiva più recente del cliente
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
            
            r <= today;

            if (isExpiring) {
                expiringSoon += 1;
            }

            const needsFollowUp = isExpiring || (plan.channel !== 'studio' && !plan.is_paid && validPrice > 0);
            if (needsFollowUp) {
                const prog = progressMap.get(plan.client_id) || null;
                followUps.push({
                    plan_id: plan.id,
                    client_id: plan.client_id,
                    client_name: client.name,
                    client_phone: client.phone || '',
                    client_code_hint: client.client_code_hint || '',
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

        followUps.sort((a, b) => {
            if (a.is_expiring !== b.is_expiring) return a.is_expiring ? -1 : 1;
            if (a.is_paid !== b.is_paid) return a.is_paid ? 1 : -1;
            return String(a.recontact_date || '9999-99-99').localeCompare(String(b.recontact_date || '9999-99-99'));
        });

        // Ricerca globale opzionale (?q=...)
        const qRaw = typeof req.query?.q === 'string' ? req.query.q.trim().toLowerCase() : '';
        let searchResults = null;

        if (qRaw) {
            const matchedClients = clients
                .filter(c =>
                    c.name.toLowerCase().includes(qRaw) ||
                    String(c.phone || '').toLowerCase().includes(qRaw) ||
                    String(c.private_notes || '').toLowerCase().includes(qRaw)
                )
                .slice(0, 12)
                .map(c => {
                    const ap = activePlanByClient.get(c.id) || null;
                    return {
                        id: c.id,
                        name: c.name,
                        phone: c.phone || '',
                        client_code_hint: c.client_code_hint || '',
                        active_plan_title: ap ? ap.title : null,
                        channel: ap ? ap.channel : null,
                        is_paid: ap ? !!ap.is_paid : true,
                    };
                });

            const matchedPlans = plans
                .filter(p => {
                    const cl = clientMap.get(p.client_id);
                    const clName = cl ? cl.name.toLowerCase() : '';
                    return p.title.toLowerCase().includes(qRaw) || clName.includes(qRaw);
                })
                .slice(0, 12)
                .map(p => ({
                    id: p.id,
                    client_id: p.client_id,
                    client_name: clientMap.get(p.client_id)?.name || 'Cliente',
                    title: p.title,
                    is_active: !!p.is_active,
                    channel: p.channel,
                    price: p.channel === 'studio' ? null : p.price,
                    is_paid: !!p.is_paid,
                    recontact_date: p.recontact_date,
                    exercises_count: countExercisesInDays(p.days_json),
                }));

            const matchedExercises = [];
            for (const p of plans) {
                if (!Array.isArray(p.days_json)) continue;
                const clName = clientMap.get(p.client_id)?.name || 'Cliente';
                for (const d of p.days_json) {
                    if (!Array.isArray(d?.exercises)) continue;
                    for (const ex of d.exercises) {
                        if (String(ex?.name || '').toLowerCase().includes(qRaw)) {
                            matchedExercises.push({
                                plan_id: p.id,
                                client_id: p.client_id,
                                client_name: clName,
                                day_name: d.name || '',
                                exercise_name: ex.name,
                            });
                            if (matchedExercises.length >= 15) break;
                        }
                    }
                    if (matchedExercises.length >= 15) break;
                }
                if (matchedExercises.length >= 15) break;
            }

            searchResults = {
                query: qRaw,
                clients: matchedClients,
                plans: matchedPlans,
                exercises: matchedExercises,
            };
        }

        return res.status(200).json({
            trainer: { id: trainer.id, name: trainer.name },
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
            follow_ups: followUps.slice(0, 20),
            search_results: searchResults,
        });
    } catch (err) {
        console.error('Errore interno /api/dashboard:', err);
        return res.status(500).json({ error: 'Errore interno dashboard.' });
    }
};