/* ====================================================================
   AVANGUARD ADMIN v3.2 - WORKOUT PLANS CRUD, MULTI-ATTIVE, CLIENT NOTES & BILLING
   Formato "Scheda N - Nome", "(terminata)" auto senza disattivare
   ==================================================================== */

const {
    checkRateLimit,
    isPlainObject,
    setSecurityHeaders,
    getSupabaseConfig,
    sbRequest,
    sbRequestAll,
    parseJsonBody,
    isValidIsoDate,
    addDaysIso,
    todayIsoDate,
} = require('./_lib/db');

const { isValidUuid, authenticateTrainer } = require('./_lib/crypto');

// Motivo segnaposto delle segnalazioni rimosse dall'atleta. Stesso valore in client/api/sync.js.
const REMOVED_REASON = '__rimossa__';

const VALID_CHANNELS = new Set(['privato', 'studio', 'online']);
const VALID_NOTE_CATEGORIES = new Set(['stretching', 'mobility', 'warmup', 'approach', 'info', 'custom']);

function sanitizeTotalWeeks(val, fallback = 6) {
    const n = Number(val);
    if (!Number.isInteger(n)) return fallback;
    return Math.max(1, Math.min(12, n));
}

function computeDefaultRecontactDate(startDate, totalWeeks) {
    const offsetDays = totalWeeks <= 1 ? 5 : (totalWeeks * 7) - 7;
    return addDaysIso(startDate, offsetDays);
}

function sanitizeDaysJson(daysJson) {
    if (!Array.isArray(daysJson)) return [];
    return daysJson.slice(0, 21).filter(isPlainObject).map((d, idx) => ({
        id: (typeof d.id === 'string' && d.id.trim()) ? d.id.trim().slice(0, 64) : `d_${idx + 1}`,
        name: (typeof d.name === 'string' && d.name.trim()) ? d.name.trim().slice(0, 80) : `Giorno ${idx + 1}`,
        icon: (typeof d.icon === 'string' && d.icon.trim()) ? d.icon.trim().slice(0, 24) : 'dumbbell',
        isOpen: idx === 0 ? true : !!d.isOpen,
        exercises: Array.isArray(d.exercises) ? d.exercises.slice(0, 80).filter(isPlainObject) : [],
    }));
}

function sanitizeClientNotes(rawNotes) {
    if (!Array.isArray(rawNotes)) return [];
    return rawNotes
        .slice(0, 30)
        .filter(isPlainObject)
        .map((item, idx) => {
            const title = typeof item.title === 'string' ? item.title.trim().slice(0, 100) : '';
            const content = typeof item.content === 'string' ? item.content.trim().slice(0, 3000) : '';
            const rawCat = typeof item.category === 'string' ? item.category.trim().toLowerCase() : 'info';
            const category = VALID_NOTE_CATEGORIES.has(rawCat) ? rawCat : 'info';
            const id = (typeof item.id === 'string' && item.id.trim())
                ? item.id.trim().slice(0, 64)
                : `cn_${Date.now()}_${idx}`;
            return { id, title, category, content };
        })
        .filter(item => item.title !== '' || item.content !== '');
}

function countValidExercises(daysJson) {
    if (!Array.isArray(daysJson)) return 0;
    let count = 0;
    for (const day of daysJson) {
        if (!day || !Array.isArray(day.exercises)) continue;
        for (const ex of day.exercises) {
            if (ex && typeof ex.name === 'string' && ex.name.trim() !== '') {
                count += 1;
            }
        }
    }
    return count;
}

function normalizeChannelAndPrice(channelInput, priceInput, currentChannel = 'privato', currentPrice = null) {
    const rawCh = typeof channelInput === 'string' ? channelInput.trim().toLowerCase() : currentChannel;
    const channel = VALID_CHANNELS.has(rawCh) ? rawCh : 'privato';

    if (channel === 'studio') {
        return { error: null, channel: 'studio', price: null };
    }

    if (priceInput === undefined) {
        if (currentChannel === 'studio') {
            return { error: null, channel, price: null };
        }
        return { error: null, channel, price: currentPrice };
    }

    if (priceInput === null || priceInput === '') {
        return { error: null, channel, price: null };
    }

    const parsed = Number(String(priceInput).replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999999.99) {
        return { error: 'Importo scheda non valido (inserisci un numero positivo).' };
    }

    return {
        error: null,
        channel,
        price: Number(parsed.toFixed(2)),
    };
}

function ensureNumberedPlanTitle(rawTitle, indexOneBased, clientName) {
    const cleanClient = String(clientName || 'Cliente').trim();
    const raw = String(rawTitle || '').trim();

    const fullMatch = raw.match(/^scheda\s+(\d+)\s*[-–—]\s*(.+)$/i);
    if (fullMatch) {
        return `Scheda ${fullMatch[1]} - ${fullMatch[2].trim()}`.slice(0, 120);
    }

    const onlyNumMatch = raw.match(/^scheda\s+(\d+)$/i);
    if (onlyNumMatch) {
        return `Scheda ${onlyNumMatch[1]} - ${cleanClient}`.slice(0, 120);
    }

    const baseName = raw || cleanClient;
    return `Scheda ${indexOneBased} - ${baseName}`.slice(0, 120);
}

async function markPreviousActivePlansTerminated(cfg, clientId, trainerId, excludePlanId = null, clientName = '') {
    const cid = encodeURIComponent(clientId);
    const tid = encodeURIComponent(trainerId);

    const plansRes = await sbRequest(
        cfg,
        `workout_plans?client_id=eq.${cid}&trainer_id=eq.${tid}&select=id,title,is_active,created_at&order=created_at.asc`
    );
    if (!plansRes.ok) return false;

    const allPlans = Array.isArray(plansRes.data) ? plansRes.data : [];
    const activeToMark = allPlans
        .map((p, idx) => ({ plan: p, indexOneBased: idx + 1 }))
        .filter(({ plan }) => plan.is_active && (!excludePlanId || plan.id !== excludePlanId));

    for (const { plan, indexOneBased } of activeToMark) {
        const currentTitle = String(plan.title || '').trim();
        if (/\(terminata\)\s*$/i.test(currentTitle)) continue;

        const numbered = ensureNumberedPlanTitle(currentTitle, indexOneBased, clientName);
        const terminatedTitle = `${numbered} (terminata)`.slice(0, 120);

        const patchRes = await sbRequest(
            cfg,
            `workout_plans?id=eq.${encodeURIComponent(plan.id)}&trainer_id=eq.${tid}`,
            {
                method: 'PATCH',
                prefer: 'return=minimal',
                body: { title: terminatedTitle },
            }
        );
        if (!patchRes.ok) return false;
    }

    return true;
}

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    const allowedMethods = ['GET', 'POST', 'PATCH', 'DELETE'];
    if (!allowedMethods.includes(req.method)) {
        res.setHeader('Allow', allowedMethods.join(', '));
        return res.status(405).json({ error: 'Metodo non consentito.' });
    }

    const cfg = getSupabaseConfig();
    if (!cfg.ok) return res.status(500).json({ error: cfg.error });

    const rl = checkRateLimit(req, { scope: 'plans-api', maxReq: 90 });
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({ error: 'Troppe richieste. Riprova tra poco.' });
    }

    const trainer = await authenticateTrainer(req, res, cfg);
    if (!trainer) return;

    const tid = encodeURIComponent(trainer.id);

    try {
        // ---------- GET ----------
        if (req.method === 'GET') {
            // Segnalazioni di una scheda, anche quelle già viste
            const fbPlanId = typeof req.query?.feedback_plan_id === 'string' ? req.query.feedback_plan_id.trim() : '';
            if (fbPlanId) {
                if (!isValidUuid(fbPlanId)) return res.status(400).json({ error: 'feedback_plan_id non valido.' });
                const fbRes = await sbRequest(
                    cfg,
                    `exercise_feedback?trainer_id=eq.${tid}&plan_id=eq.${encodeURIComponent(fbPlanId)}&reason=neq.${REMOVED_REASON}&select=id,day_name,exercise_name,reason,updated_at&order=updated_at.desc`
                );
                if (!fbRes.ok) return res.status(502).json({ error: 'Errore lettura segnalazioni.' });
                return res.status(200).json({ feedbacks: Array.isArray(fbRes.data) ? fbRes.data : [] });
            }

            let q = `workout_plans?trainer_id=eq.${tid}&select=id,client_id,trainer_id,title,notes,client_notes,total_weeks,days_json,is_active,channel,price,is_paid,start_date,recontact_date,created_at,updated_at&order=created_at.desc,id.asc`;
            const clientIdParam = typeof req.query?.client_id === 'string' ? req.query.client_id.trim() : '';
            const planIdParam = typeof req.query?.id === 'string' ? req.query.id.trim() : '';

            if (clientIdParam) {
                if (!isValidUuid(clientIdParam)) return res.status(400).json({ error: 'client_id non valido.' });
                q += `&client_id=eq.${encodeURIComponent(clientIdParam)}`;
            }
            if (planIdParam) {
                if (!isValidUuid(planIdParam)) return res.status(400).json({ error: 'id scheda non valido.' });
                q += `&id=eq.${encodeURIComponent(planIdParam)}&limit=1`;
            }

            const dbRes = planIdParam ? await sbRequest(cfg, q) : await sbRequestAll(cfg, q);
            if (!dbRes.ok) {
                return res.status(502).json({ error: 'Errore caricamento schede.' });
            }

            const plans = Array.isArray(dbRes.data) ? dbRes.data : [];
            return res.status(200).json({ plans: planIdParam ? (plans[0] || null) : plans });
        }

        // ---------- POST ----------
        if (req.method === 'POST') {
            const body = parseJsonBody(req, res, 512 * 1024);
            if (!body) return;

            const clientId = typeof body.client_id === 'string' ? body.client_id.trim() : '';
            if (!isValidUuid(clientId)) {
                return res.status(400).json({ error: 'client_id obbligatorio e valido.' });
            }

            const [clientCheck, existingPlansRes] = await Promise.all([
                sbRequest(cfg, `clients?id=eq.${encodeURIComponent(clientId)}&trainer_id=eq.${tid}&select=id,name&limit=1`),
                sbRequest(cfg, `workout_plans?client_id=eq.${encodeURIComponent(clientId)}&trainer_id=eq.${tid}&select=id`),
            ]);

            if (!clientCheck.ok || !Array.isArray(clientCheck.data) || clientCheck.data.length === 0) {
                return res.status(404).json({ error: 'Cliente non trovato o non associato a questo PT.' });
            }

            const clientName = clientCheck.data[0].name || 'Cliente';
            const nextNum = (existingPlansRes.ok && Array.isArray(existingPlansRes.data) ? existingPlansRes.data.length : 0) + 1;
            const title = ensureNumberedPlanTitle(body.title, nextNum, clientName);

            const totalWeeks = sanitizeTotalWeeks(body.total_weeks, 6);
            const daysJson = sanitizeDaysJson(body.days_json);
            const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 4000) : '';
            const clientNotes = sanitizeClientNotes(body.client_notes ?? body.clientNotes);
            const hasExercises = countValidExercises(daysJson) > 0;

            const isActive = hasExercises
                ? (body.is_active === undefined ? true : !!body.is_active)
                : false;

            const cp = normalizeChannelAndPrice(body.channel, body.price, 'privato', null);
            if (cp.error) {
                return res.status(400).json({ error: cp.error });
            }

            const isPaid = cp.channel === 'studio' ? false : !!body.is_paid;
            const startDate = (typeof body.start_date === 'string' && isValidIsoDate(body.start_date.trim()))
                ? body.start_date.trim()
                : todayIsoDate();

            const defaultRecontact = computeDefaultRecontactDate(startDate, totalWeeks)
            const recontactDate = (typeof body.recontact_date === 'string' && isValidIsoDate(body.recontact_date.trim()))
                ? body.recontact_date.trim()
                : defaultRecontact;

            if (isActive) {
                const okMark = await markPreviousActivePlansTerminated(cfg, clientId, trainer.id, null, clientName);
                if (!okMark) {
                    return res.status(502).json({ error: 'Errore aggiornamento titolo schede precedenti.' });
                }
            }

            const insertRes = await sbRequest(cfg, 'workout_plans', {
                method: 'POST',
                prefer: 'return=representation',
                body: {
                    client_id: clientId,
                    trainer_id: trainer.id,
                    title,
                    notes,
                    client_notes: clientNotes,
                    total_weeks: totalWeeks,
                    days_json: daysJson,
                    is_active: isActive,
                    channel: cp.channel,
                    price: cp.price,
                    is_paid: isPaid,
                    start_date: startDate,
                    recontact_date: recontactDate,
                },
            });

            if (!insertRes.ok || !Array.isArray(insertRes.data) || !insertRes.data[0]) {
                return res.status(502).json({
                    error: insertRes.message || 'Errore salvataggio nuova scheda.',
                });
            }

            return res.status(201).json({ ok: true, plan: insertRes.data[0] });
        }

        // ---------- PATCH ----------
        if (req.method === 'PATCH') {
            const body = parseJsonBody(req, res, 512 * 1024);
            if (!body) return;

            const id = typeof body.id === 'string' ? body.id.trim() : '';
            if (!isValidUuid(id)) {
                return res.status(400).json({ error: 'ID scheda non valido.' });
            }

            const existingRes = await sbRequest(
                cfg,
                `workout_plans?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}&select=id,client_id,trainer_id,title,notes,client_notes,total_weeks,days_json,is_active,channel,price,is_paid,start_date,recontact_date&limit=1`
            );

            if (!existingRes.ok) {
                return res.status(502).json({ error: 'Errore verifica scheda.' });
            }
            const existing = Array.isArray(existingRes.data) ? existingRes.data[0] : null;
            if (!existing) {
                return res.status(404).json({ error: 'Scheda non trovata.' });
            }

            const patchPayload = {};

            if (typeof body.title === 'string') {
                const t = body.title.trim().slice(0, 120);
                if (!t) return res.status(400).json({ error: 'Il titolo scheda non può essere vuoto.' });
                patchPayload.title = t;
            }

            if (body.total_weeks !== undefined) {
                patchPayload.total_weeks = sanitizeTotalWeeks(body.total_weeks, existing.total_weeks);
            }

            if (body.days_json !== undefined) {
                patchPayload.days_json = sanitizeDaysJson(body.days_json);
            }

            if (body.client_notes !== undefined || body.clientNotes !== undefined) {
                patchPayload.client_notes = sanitizeClientNotes(body.client_notes ?? body.clientNotes);
            }

            if (body.start_date !== undefined) {
                if (!isValidIsoDate(String(body.start_date || '').trim())) {
                    return res.status(400).json({ error: 'Data inizio non valida (usa YYYY-MM-DD).' });
                }
                patchPayload.start_date = String(body.start_date).trim();
            }

            if (body.recontact_date !== undefined) {
                if (!isValidIsoDate(String(body.recontact_date || '').trim())) {
                    return res.status(400).json({ error: 'Data ricontatto non valida (usa YYYY-MM-DD).' });
                }
                patchPayload.recontact_date = String(body.recontact_date).trim();
            } else if (body.start_date !== undefined || body.total_weeks !== undefined) {
                const effStart = patchPayload.start_date || existing.start_date;
                const effWeeks = patchPayload.total_weeks || existing.total_weeks;
                patchPayload.recontact_date = computeDefaultRecontactDate(effStart, effWeeks);
            }

            if (body.channel !== undefined || body.price !== undefined) {
                const cp = normalizeChannelAndPrice(
                    body.channel,
                    body.price,
                    existing.channel,
                    existing.price
                );
                if (cp.error) {
                    return res.status(400).json({ error: cp.error });
                }
                patchPayload.channel = cp.channel;
                patchPayload.price = cp.price;
                if (cp.channel === 'studio') {
                    patchPayload.is_paid = false;
                }
            }

            if (body.is_paid !== undefined) {
                const effectiveChannel = patchPayload.channel || existing.channel;
                patchPayload.is_paid = effectiveChannel === 'studio' ? false : !!body.is_paid;
            }

            if (typeof body.notes === 'string') {
                patchPayload.notes = body.notes.trim().slice(0, 4000);
            }

            const prevExerciseCount = countValidExercises(existing.days_json);
            const effectiveDays = patchPayload.days_json !== undefined ? patchPayload.days_json : existing.days_json;
            const nextExerciseCount = countValidExercises(effectiveDays);

            let shouldMarkPreviousTerminated = false;

            if (nextExerciseCount === 0) {
                if (body.is_active === true && body.days_json === undefined) {
                    return res.status(400).json({
                        error: 'Aggiungi almeno un esercizio prima di attivare la scheda.',
                    });
                }
                patchPayload.is_active = false;
            } else if (prevExerciseCount === 0 && nextExerciseCount > 0) {
                patchPayload.is_active = true;
                shouldMarkPreviousTerminated = true;
            } else if (body.is_active !== undefined) {
                patchPayload.is_active = !!body.is_active;
            }

            if (Object.keys(patchPayload).length === 0) {
                return res.status(400).json({ error: 'Nessun campo da aggiornare.' });
            }

            if (shouldMarkPreviousTerminated) {
                const clRes = await sbRequest(
                    cfg,
                    `clients?id=eq.${encodeURIComponent(existing.client_id)}&trainer_id=eq.${tid}&select=name&limit=1`
                );
                const clientName = Array.isArray(clRes.data) && clRes.data[0]?.name ? clRes.data[0].name : 'Cliente';
                await markPreviousActivePlansTerminated(cfg, existing.client_id, trainer.id, existing.id, clientName);
            }

            const patchRes = await sbRequest(cfg, `workout_plans?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}`, {
                method: 'PATCH',
                prefer: 'return=representation',
                body: patchPayload,
            });

            if (!patchRes.ok || !Array.isArray(patchRes.data) || !patchRes.data[0]) {
                return res.status(502).json({
                    error: patchRes.message || 'Errore aggiornamento scheda.',
                });
            }

            return res.status(200).json({ ok: true, plan: patchRes.data[0] });
        }

        // ---------- DELETE ----------
        if (req.method === 'DELETE') {
            const queryId = typeof req.query?.id === 'string' ? req.query.id.trim() : '';
            let bodyId = '';
            if (!queryId) {
                const body = parseJsonBody(req, res, 8 * 1024);
                if (!body) return;
                bodyId = typeof body.id === 'string' ? body.id.trim() : '';
            }
            const targetId = queryId || bodyId;

            if (!isValidUuid(targetId)) {
                return res.status(400).json({ error: 'ID scheda non valido.' });
            }

            const delRes = await sbRequest(cfg, `workout_plans?id=eq.${encodeURIComponent(targetId)}&trainer_id=eq.${tid}`, {
                method: 'DELETE',
                prefer: 'return=representation',
            });

            if (!delRes.ok) {
                return res.status(502).json({ error: 'Errore eliminazione scheda.' });
            }
            if (!Array.isArray(delRes.data) || delRes.data.length === 0) {
                return res.status(404).json({ error: 'Scheda non trovata.' });
            }

            return res.status(200).json({ ok: true, deleted_id: targetId });
        }
    } catch (err) {
        console.error('Errore interno /api/plans:', err);
        return res.status(500).json({ error: 'Errore interno gestione schede.' });
    }
};