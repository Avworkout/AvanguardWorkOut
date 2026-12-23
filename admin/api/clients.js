/* ====================================================================
   AVANGUARD ADMIN v3.1 - CLIENT CRUD & ONE-TIME CLIENT CODE ISSUER
   ==================================================================== */

const {
    checkRateLimit,
    setSecurityHeaders,
    getSupabaseConfig,
    sbRequest,
    sbRequestAll,
    parseJsonBody,
} = require('./_lib/db');

const {
    isValidUuid,
    normalizeCode,
    hashCode,
    makeCodeHint,
    generateClientCode,
    authenticateTrainer,
} = require('./_lib/crypto');

/** Scheda senza gli esercizi: all'elenco bastano i conteggi. */
function summarizePlan({ days_json, client_notes, ...plan }) {
    const days = Array.isArray(days_json) ? days_json : [];
    return {
        ...plan,
        days_count: days.length,
        exercises_count: days.reduce(
            (sum, d) => sum + (Array.isArray(d?.exercises) ? d.exercises.filter(ex => String(ex?.name || '').trim()).length : 0),
            0
        ),
        client_notes_count: (Array.isArray(client_notes) ? client_notes : [])
            .filter(n => n && (String(n.title || '').trim() || String(n.content || '').trim())).length,
    };
}

/** Coppie [giorno, esercizio] di tutte le schede, senza doppioni: serve alla ricerca globale. */
function buildExerciseIndex(plans) {
    const seen = new Map();
    for (const plan of plans) {
        for (const d of Array.isArray(plan.days_json) ? plan.days_json : []) {
            for (const ex of Array.isArray(d?.exercises) ? d.exercises : []) {
                const name = String(ex?.name || '').trim();
                if (!name) continue;
                const day = d.name || '';
                seen.set(JSON.stringify([day, name]), [day, name]);
            }
        }
    }
    return [...seen.values()];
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

    const rl = checkRateLimit(req, { scope: 'clients-api', maxReq: 80 });
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({ error: 'Troppe richieste. Riprova tra poco.' });
    }

    const trainer = await authenticateTrainer(req, res, cfg);
    if (!trainer) return;

    const tid = encodeURIComponent(trainer.id);

    try {
        // ---------- GET: lista clienti del PT + schede + riepilogo progressi ----------
        if (req.method === 'GET') {
            // In admin/api/clients.js — dentro if (req.method === 'GET')
            const [clientsRes, plansRes] = await Promise.all([
                sbRequestAll(cfg, `clients?trainer_id=eq.${tid}&select=id,trainer_id,client_code_hint,name,phone,private_notes,created_at,updated_at&order=name.asc,id.asc`),
                sbRequestAll(cfg, `workout_plans?trainer_id=eq.${tid}&select=id,client_id,title,notes,client_notes,total_weeks,days_json,is_active,channel,price,is_paid,start_date,recontact_date,created_at,updated_at&order=created_at.desc,id.asc`),
            ]);

            if (!clientsRes.ok || !plansRes.ok) {
                return res.status(502).json({ error: 'Errore lettura archivio clienti.' });
            }

            const clients = Array.isArray(clientsRes.data) ? clientsRes.data : [];
            const plans = Array.isArray(plansRes.data) ? plansRes.data : [];

            const plansByClient = new Map();
            for (const p of plans) {
                if (!plansByClient.has(p.client_id)) plansByClient.set(p.client_id, []);
                plansByClient.get(p.client_id).push(p);
            }

            const progresses = [];
            for (let i = 0; i < clients.length; i += 80) {
                const ids = clients.slice(i, i + 80).map(c => c.id).join(',');
                const prRes = await sbRequest(
                    cfg,
                    `client_progress?client_id=in.(${ids})&select=client_id,current_week,updated_at`
                );
                if (prRes.ok && Array.isArray(prRes.data)) progresses.push(...prRes.data);
            }

            const progByClient = new Map(progresses.map(pr => [pr.client_id, pr]));

            const channelFilter = typeof req.query?.channel === 'string' ? req.query.channel.trim().toLowerCase() : '';
            const paymentFilter = typeof req.query?.payment === 'string' ? req.query.payment.trim().toLowerCase() : '';
            const searchFilter = typeof req.query?.q === 'string' ? req.query.q.trim().toLowerCase() : '';

            // Solo se richiesto: un'app del PT non ancora aggiornata ha bisogno degli esercizi nell'elenco
            const light = String(req.query?.light || '') === '1';

            const enriched = clients
                .map(c => {
                    const clientPlans = plansByClient.get(c.id) || [];
                    const activePlan = clientPlans.find(pl => pl.is_active) || null;
                    const prog = progByClient.get(c.id) || null;

                    return {
                        id: c.id,
                        trainer_id: c.trainer_id,
                        client_code_hint: c.client_code_hint || '••••',
                        name: c.name,
                        phone: c.phone || '',
                        private_notes: c.private_notes || '',
                        created_at: c.created_at,
                        updated_at: c.updated_at,
                        active_plan: activePlan && light ? summarizePlan(activePlan) : activePlan,
                        plans_history: light ? clientPlans.map(summarizePlan) : clientPlans,
                        ...(light ? { exercise_index: buildExerciseIndex(clientPlans) } : {}),
                        progress_summary: prog ? {
                            current_week: Number(prog.current_week) || 1,
                            last_sync_at: Number(prog.updated_at) || 0,
                        } : null,
                    };
                })
                .filter(item => {
                    if (channelFilter && channelFilter !== 'all') {
                        if (!item.active_plan || item.active_plan.channel !== channelFilter) return false;
                    }
                    if (paymentFilter === 'unpaid') {
                        const hasUnpaid = item.plans_history.some(
                            pl => pl.channel !== 'studio' && !pl.is_paid && Number(pl.price || 0) > 0
                        );
                        if (!hasUnpaid) return false;
                    } else if (paymentFilter === 'paid') {
                        if (!item.active_plan || (item.active_plan.channel !== 'studio' && !item.active_plan.is_paid)) {
                            return false;
                        }
                    }
                    if (searchFilter) {
                        const hay = `${item.name} ${item.phone} ${item.private_notes} ${item.active_plan?.title || ''}`.toLowerCase();
                        if (!hay.includes(searchFilter)) return false;
                    }
                    return true;
                });

            return res.status(200).json({ clients: enriched });
        }

        // ---------- POST: crea nuovo cliente + restituisce client_code in chiaro UNA SOLA VOLTA ----------
        if (req.method === 'POST') {
            const body = parseJsonBody(req, res, 32 * 1024);
            if (!body) return;

            const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
            if (!name) {
                return res.status(400).json({ error: 'Il nome del cliente è obbligatorio.' });
            }

            const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : '';
            const privateNotes = typeof body.private_notes === 'string' ? body.private_notes.trim().slice(0, 2000) : '';

            let plainCode = normalizeCode(body.client_code);
            if (plainCode) {
                if (plainCode.length < 4 || plainCode.length > 128 || /[\x00-\x1f\x7f]/.test(plainCode)) {
                    return res.status(400).json({ error: 'Codice cliente non valido (4-128 caratteri).' });
                }
            } else {
                const nameSlug = name.split(/\s+/)[0] || 'pt';
                plainCode = generateClientCode(nameSlug);
            }

            const codeHash = hashCode(plainCode, cfg.pepper);

            // Verifica univocità hash
            const existsRes = await sbRequest(cfg, `clients?client_code_hash=eq.${encodeURIComponent(codeHash)}&select=id&limit=1`);
            if (!existsRes.ok) {
                return res.status(502).json({ error: 'Errore controllo univocità codice cliente.' });
            }
            if (Array.isArray(existsRes.data) && existsRes.data.length > 0) {
                return res.status(409).json({
                    error: 'Questo codice cliente è già in uso. Inseriscine uno diverso o lascialo generare automaticamente.',
                });
            }

            const hint = makeCodeHint(plainCode);
            const createRes = await sbRequest(cfg, 'clients', {
                method: 'POST',
                prefer: 'return=representation',
                body: {
                    trainer_id: trainer.id,
                    client_code_hash: codeHash,
                    client_code_hint: hint,
                    name,
                    phone,
                    private_notes: privateNotes,
                },
            });

            if (!createRes.ok || !Array.isArray(createRes.data) || !createRes.data[0]) {
                return res.status(502).json({ error: 'Impossibile creare il cliente sul database.' });
            }

            const created = createRes.data[0];

            // Prepara riga iniziale in client_progress
            await sbRequest(cfg, 'client_progress?on_conflict=client_id', {
                method: 'POST',
                prefer: 'resolution=ignore-duplicates,return=minimal',
                body: {
                    client_id: created.id,
                    current_user_id: created.id,
                    current_week: 1,
                    updated_at: Date.now(),
                },
            }).catch(() => {});

            return res.status(201).json({
                ok: true,
                client: {
                    id: created.id,
                    trainer_id: created.trainer_id,
                    client_code_hint: created.client_code_hint,
                    name: created.name,
                    phone: created.phone || '',
                    private_notes: created.private_notes || '',
                    created_at: created.created_at,
                },
                // Mostrato una sola volta all'atto della creazione
                issued_client_code: plainCode,
            });
        }

        // ---------- PATCH: aggiorna anagrafica/note oppure rigenera codice cliente ----------
        if (req.method === 'PATCH') {
            const body = parseJsonBody(req, res, 32 * 1024);
            if (!body) return;

            const id = typeof body.id === 'string' ? body.id.trim() : '';
            if (!isValidUuid(id)) {
                return res.status(400).json({ error: 'ID cliente non valido.' });
            }

            const checkRes = await sbRequest(cfg, `clients?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}&select=id,name,phone,private_notes,client_code_hint&limit=1`);
            if (!checkRes.ok) {
                return res.status(502).json({ error: 'Errore verifica cliente.' });
            }
            const existing = Array.isArray(checkRes.data) ? checkRes.data[0] : null;
            if (!existing) {
                return res.status(404).json({ error: 'Cliente non trovato o non appartenente a questo PT.' });
            }

            const patchPayload = {};
            if (typeof body.name === 'string') {
                const trimmedName = body.name.trim().slice(0, 120);
                if (!trimmedName) return res.status(400).json({ error: 'Il nome non può essere vuoto.' });
                patchPayload.name = trimmedName;
            }
            if (typeof body.phone === 'string') {
                patchPayload.phone = body.phone.trim().slice(0, 40);
            }
            if (typeof body.private_notes === 'string') {
                patchPayload.private_notes = body.private_notes.trim().slice(0, 2000);
            }

            let issuedClientCode = null;
            if (body.regenerate_code === true || typeof body.new_client_code === 'string') {
                const customCode = normalizeCode(body.new_client_code);
                let nextCode = customCode;
                if (nextCode) {
                    if (nextCode.length < 4 || nextCode.length > 128 || /[\x00-\x1f\x7f]/.test(nextCode)) {
                        return res.status(400).json({ error: 'Nuovo codice cliente non valido.' });
                    }
                } else {
                    const slug = (patchPayload.name || existing.name).split(/\s+/)[0] || 'pt';
                    nextCode = generateClientCode(slug);
                }

                const nextHash = hashCode(nextCode, cfg.pepper);
                const dupRes = await sbRequest(cfg, `clients?client_code_hash=eq.${encodeURIComponent(nextHash)}&id=neq.${encodeURIComponent(id)}&select=id&limit=1`);
                if (dupRes.ok && Array.isArray(dupRes.data) && dupRes.data.length > 0) {
                    return res.status(409).json({ error: 'Codice già in uso da un altro profilo.' });
                }

                patchPayload.client_code_hash = nextHash;
                patchPayload.client_code_hint = makeCodeHint(nextCode);
                issuedClientCode = nextCode;
            }

            if (Object.keys(patchPayload).length === 0) {
                return res.status(400).json({ error: 'Nessun campo da aggiornare.' });
            }

            const patchRes = await sbRequest(cfg, `clients?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}`, {
                method: 'PATCH',
                prefer: 'return=representation',
                body: patchPayload,
            });

            if (!patchRes.ok || !Array.isArray(patchRes.data) || !patchRes.data[0]) {
                return res.status(502).json({ error: 'Errore aggiornamento cliente.' });
            }

            const updated = patchRes.data[0];
            return res.status(200).json({
                ok: true,
                client: {
                    id: updated.id,
                    trainer_id: updated.trainer_id,
                    client_code_hint: updated.client_code_hint,
                    name: updated.name,
                    phone: updated.phone || '',
                    private_notes: updated.private_notes || '',
                    updated_at: updated.updated_at,
                },
                issued_client_code: issuedClientCode,
            });
        }

        // ---------- DELETE: elimina cliente del PT ----------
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
                return res.status(400).json({ error: 'ID cliente non valido.' });
            }

            const delRes = await sbRequest(cfg, `clients?id=eq.${encodeURIComponent(targetId)}&trainer_id=eq.${tid}`, {
                method: 'DELETE',
                prefer: 'return=representation',
            });

            if (!delRes.ok) {
                return res.status(502).json({ error: 'Errore eliminazione cliente.' });
            }
            if (!Array.isArray(delRes.data) || delRes.data.length === 0) {
                return res.status(404).json({ error: 'Cliente non trovato.' });
            }

            return res.status(200).json({ ok: true, deleted_id: targetId });
        }
    } catch (err) {
        console.error('Errore interno /api/clients:', err);
        return res.status(500).json({ error: 'Errore interno gestione clienti.' });
    }
};