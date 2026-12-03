/* ====================================================================
   AVANGUARD ADMIN v3.1 - PT KANBAN TASKS (TO DO / DONE SYNCED ON DB)
   ==================================================================== */

const {
    checkRateLimit,
    setSecurityHeaders,
    getSupabaseConfig,
    sbRequest,
    parseJsonBody,
} = require('./_lib/db');

const { isValidUuid, authenticateTrainer } = require('./_lib/crypto');

const VALID_STATUS = new Set(['todo', 'done']);
const VALID_PRIORITY = new Set(['normal', 'high']);

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    const allowedMethods = ['GET', 'POST', 'PATCH', 'DELETE'];
    if (!allowedMethods.includes(req.method)) {
        res.setHeader('Allow', allowedMethods.join(', '));
        return res.status(405).json({ error: 'Metodo non consentito.' });
    }

    const cfg = getSupabaseConfig();
    if (!cfg.ok) return res.status(500).json({ error: cfg.error });

    const rl = checkRateLimit(req, { scope: 'tasks-api', maxReq: 120 });
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({ error: 'Troppe richieste. Riprova tra poco.' });
    }

    const trainer = await authenticateTrainer(req, res, cfg);
    if (!trainer) return;

    const tid = encodeURIComponent(trainer.id);

    try {
        if (req.method === 'GET') {
            const dbRes = await sbRequest(
                cfg,
                `trainer_tasks?trainer_id=eq.${tid}&select=id,title,status,priority,sort_order,created_at,updated_at&order=sort_order.asc,created_at.desc`
            );
            if (!dbRes.ok) return res.status(502).json({ error: dbRes.message || 'Errore caricamento task.' });
            return res.status(200).json({ tasks: Array.isArray(dbRes.data) ? dbRes.data : [] });
        }

        if (req.method === 'POST') {
            const body = parseJsonBody(req, res, 16 * 1024);
            if (!body) return;

            const title = typeof body.title === 'string' ? body.title.trim().slice(0, 180) : '';
            if (!title) return res.status(400).json({ error: 'Inserisci il testo del task.' });

            const status = VALID_STATUS.has(body.status) ? body.status : 'todo';
            const priority = VALID_PRIORITY.has(body.priority) ? body.priority : 'normal';

            const insRes = await sbRequest(cfg, 'trainer_tasks', {
                method: 'POST',
                prefer: 'return=representation',
                body: {
                    trainer_id: trainer.id,
                    title,
                    status,
                    priority,
                    sort_order: 0,
                },
            });

            if (!insRes.ok || !Array.isArray(insRes.data) || !insRes.data[0]) {
                return res.status(502).json({ error: insRes.message || 'Errore creazione task.' });
            }
            return res.status(201).json({ ok: true, task: insRes.data[0] });
        }

        if (req.method === 'PATCH') {
            const body = parseJsonBody(req, res, 16 * 1024);
            if (!body) return;

            const id = typeof body.id === 'string' ? body.id.trim() : '';
            if (!isValidUuid(id)) return res.status(400).json({ error: 'ID task non valido.' });

            const patchPayload = { updated_at: new Date().toISOString() };
            if (typeof body.title === 'string') {
                const t = body.title.trim().slice(0, 180);
                if (!t) return res.status(400).json({ error: 'Il titolo del task non può essere vuoto.' });
                patchPayload.title = t;
            }
            if (body.status !== undefined) {
                if (!VALID_STATUS.has(body.status)) return res.status(400).json({ error: 'Stato task non valido.' });
                patchPayload.status = body.status;
            }
            if (body.priority !== undefined) {
                if (!VALID_PRIORITY.has(body.priority)) return res.status(400).json({ error: 'Priorità non valida.' });
                patchPayload.priority = body.priority;
            }

            const updRes = await sbRequest(
                cfg,
                `trainer_tasks?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}`,
                {
                    method: 'PATCH',
                    prefer: 'return=representation',
                    body: patchPayload,
                }
            );

            if (!updRes.ok) {
                return res.status(502).json({ error: updRes.message || 'Errore aggiornamento task.' });
            }
            if (!Array.isArray(updRes.data) || !updRes.data[0]) {
                return res.status(404).json({ error: 'Task non trovato.' });
            }
            return res.status(200).json({ ok: true, task: updRes.data[0] });
        }

        if (req.method === 'DELETE') {
            if (req.query?.clear_done === '1') {
                const clearRes = await sbRequest(
                    cfg,
                    `trainer_tasks?trainer_id=eq.${tid}&status=eq.done`,
                    { method: 'DELETE', prefer: 'return=minimal' }
                );
                if (!clearRes.ok) return res.status(502).json({ error: clearRes.message || 'Errore pulizia task completati.' });
                return res.status(200).json({ ok: true, cleared: true });
            }

            const targetId = typeof req.query?.id === 'string' ? req.query.id.trim() : '';
            if (!isValidUuid(targetId)) return res.status(400).json({ error: 'ID task non valido.' });

            const delRes = await sbRequest(
                cfg,
                `trainer_tasks?id=eq.${encodeURIComponent(targetId)}&trainer_id=eq.${tid}`,
                { method: 'DELETE', prefer: 'return=representation' }
            );
            if (!delRes.ok) return res.status(502).json({ error: delRes.message || 'Errore eliminazione task.' });
            return res.status(200).json({ ok: true, deleted_id: targetId });
        }
    } catch (err) {
        console.error('Errore interno /api/tasks:', err);
        return res.status(500).json({ error: 'Errore interno gestione task.' });
    }
};