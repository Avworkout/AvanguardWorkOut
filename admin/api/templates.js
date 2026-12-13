/* ====================================================================
   AVANGUARD ADMIN v3.3 - PLAN TEMPLATES CRUD (SALVATI SU SUPABASE)
   ==================================================================== */

const {
    checkRateLimit,
    isPlainObject,
    setSecurityHeaders,
    getSupabaseConfig,
    sbRequest,
    parseJsonBody,
} = require('./_lib/db');

const { isValidUuid, authenticateTrainer } = require('./_lib/crypto');

const VALID_NOTE_CATEGORIES = new Set(['stretching', 'mobility', 'warmup', 'approach', 'info', 'custom']);

function sanitizeTotalWeeks(val, fallback = 6) {
    const n = Number(val);
    if (!Number.isInteger(n)) return fallback;
    return Math.max(1, Math.min(12, n));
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

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    const allowedMethods = ['GET', 'POST', 'PATCH', 'DELETE'];
    if (!allowedMethods.includes(req.method)) {
        res.setHeader('Allow', allowedMethods.join(', '));
        return res.status(405).json({ error: 'Metodo non consentito.' });
    }

    const cfg = getSupabaseConfig();
    if (!cfg.ok) return res.status(500).json({ error: cfg.error });

    const rl = checkRateLimit(req, { scope: 'templates-api', maxReq: 90 });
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
                `plan_templates?trainer_id=eq.${tid}&select=id,trainer_id,name,tag,total_weeks,days_json,client_notes,notes,created_at,updated_at&order=updated_at.desc`
            );
            if (!dbRes.ok) {
                return res.status(502).json({ error: 'Errore caricamento template.' });
            }
            return res.status(200).json({ templates: Array.isArray(dbRes.data) ? dbRes.data : [] });
        }

        if (req.method === 'POST') {
            const body = parseJsonBody(req, res, 512 * 1024);
            if (!body) return;

            const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
            if (!name) return res.status(400).json({ error: 'Inserisci un nome per il template.' });

            const tag = typeof body.tag === 'string' ? body.tag.trim().slice(0, 40) : '';
            const totalWeeks = sanitizeTotalWeeks(body.total_weeks, 6);
            const daysJson = sanitizeDaysJson(body.days_json);
            const clientNotes = sanitizeClientNotes(body.client_notes ?? body.clientNotes);
            const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 2000) : '';

            const insRes = await sbRequest(cfg, 'plan_templates', {
                method: 'POST',
                prefer: 'return=representation',
                body: {
                    trainer_id: trainer.id,
                    name,
                    tag,
                    total_weeks: totalWeeks,
                    days_json: daysJson,
                    client_notes: clientNotes,
                    notes,
                },
            });

            if (!insRes.ok || !Array.isArray(insRes.data) || !insRes.data[0]) {
                return res.status(502).json({ error: insRes.message || 'Errore salvataggio template.' });
            }
            return res.status(201).json({ ok: true, template: insRes.data[0] });
        }

        if (req.method === 'PATCH') {
            const body = parseJsonBody(req, res, 512 * 1024);
            if (!body) return;

            const id = typeof body.id === 'string' ? body.id.trim() : '';
            if (!isValidUuid(id)) return res.status(400).json({ error: 'ID template non valido.' });

            const patchPayload = { updated_at: new Date().toISOString() };
            if (typeof body.name === 'string') {
                const n = body.name.trim().slice(0, 120);
                if (!n) return res.status(400).json({ error: 'Il nome non può essere vuoto.' });
                patchPayload.name = n;
            }
            if (typeof body.tag === 'string') patchPayload.tag = body.tag.trim().slice(0, 40);
            if (body.total_weeks !== undefined) patchPayload.total_weeks = sanitizeTotalWeeks(body.total_weeks, 6);
            if (body.days_json !== undefined) patchPayload.days_json = sanitizeDaysJson(body.days_json);
            if (body.client_notes !== undefined || body.clientNotes !== undefined) {
                patchPayload.client_notes = sanitizeClientNotes(body.client_notes ?? body.clientNotes);
            }
            if (typeof body.notes === 'string') patchPayload.notes = body.notes.trim().slice(0, 2000);

            const updRes = await sbRequest(
                cfg,
                `plan_templates?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}`,
                { method: 'PATCH', prefer: 'return=representation', body: patchPayload }
            );
            if (!updRes.ok || !Array.isArray(updRes.data) || !updRes.data[0]) {
                return res.status(404).json({ error: 'Template non trovato.' });
            }
            return res.status(200).json({ ok: true, template: updRes.data[0] });
        }

        if (req.method === 'DELETE') {
            const targetId = typeof req.query?.id === 'string' ? req.query.id.trim() : '';
            if (!isValidUuid(targetId)) return res.status(400).json({ error: 'ID template non valido.' });

            const delRes = await sbRequest(
                cfg,
                `plan_templates?id=eq.${encodeURIComponent(targetId)}&trainer_id=eq.${tid}`,
                { method: 'DELETE', prefer: 'return=representation' }
            );
            if (!delRes.ok) return res.status(502).json({ error: 'Errore eliminazione template.' });
            return res.status(200).json({ ok: true, deleted_id: targetId });
        }
    } catch (err) {
        console.error('Errore interno /api/templates:', err);
        return res.status(500).json({ error: 'Errore interno gestione template.' });
    }
};