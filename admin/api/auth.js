/* ====================================================================
   AVANGUARD ADMIN v3.1 - TRAINER LOGIN ONLY (PT creati manualmente su DB)
   ==================================================================== */

const {
    checkRateLimit,
    setSecurityHeaders,
    getSupabaseConfig,
    sbRequest,
    parseJsonBody,
} = require('./_lib/db');

const {
    normalizeCode,
    hashCode,
    authenticateTrainer,
} = require('./_lib/crypto');

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    if (req.method === 'GET') {
        const cfg = getSupabaseConfig();
        if (!cfg.ok) return res.status(500).json({ error: cfg.error });

        const rl = checkRateLimit(req, { scope: 'auth-get', maxReq: 30 });
        if (!rl.allowed) {
            res.setHeader('Retry-After', String(rl.retryAfterSec));
            return res.status(429).json({ error: 'Troppe richieste. Riprova tra poco.' });
        }

        const trainer = await authenticateTrainer(req, res, cfg);
        if (!trainer) return;
        return res.status(200).json({ ok: true, trainer });
    }

    if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Metodo non consentito. Usa POST.' });
    }

    const cfg = getSupabaseConfig();
    if (!cfg.ok) return res.status(500).json({ error: cfg.error });

    const rl = checkRateLimit(req, { scope: 'auth-post', maxReq: 20 });
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({ error: `Troppi tentativi. Riprova tra ${rl.retryAfterSec}s.` });
    }

    const body = parseJsonBody(req, res, 8 * 1024);
    if (!body) return;

    const rawCode = normalizeCode(body.admin_code);
    if (!rawCode || rawCode.length < 4 || rawCode.length > 128 || /[\x00-\x1f\x7f]/.test(rawCode)) {
        return res.status(401).json({ error: 'Inserisci un codice PT valido.' });
    }

    const codeHash = hashCode(rawCode, cfg.pepper);
    const q = `trainers?admin_code_hash=eq.${encodeURIComponent(codeHash)}&select=id,name,dashboard_logo_url,pdf_logo_url,created_at&limit=1`;
    const dbRes = await sbRequest(cfg, q);

    if (!dbRes.ok) {
        return res.status(502).json({ error: 'Errore durante il login sul database.' });
    }

    const trainer = Array.isArray(dbRes.data) ? dbRes.data[0] : null;
    if (!trainer) {
        return res.status(401).json({ error: 'Codice PT non valido.' });
    }

    return res.status(200).json({
        ok: true,
        trainer: {
            id: trainer.id,
            name: trainer.name,
            dashboard_logo_url: trainer.dashboard_logo_url || null,
            pdf_logo_url: trainer.pdf_logo_url || null,
            created_at: trainer.created_at,
        },
    });
};