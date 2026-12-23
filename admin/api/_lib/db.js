/* ====================================================================
   AVANGUARD ADMIN v3.1 - SUPABASE REST HELPER, BODY PARSER & RATE LIMIT
   Zero dipendenze npm, Node 18+ native fetch
   ==================================================================== */

const DEFAULT_MAX_BODY_BYTES = 512 * 1024;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_BUCKETS = 2000;

const rateBuckets = new Map();

function getClientIp(req) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
        return xff.split(',')[0].trim();
    }
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
        return realIp.trim();
    }
    return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(req, { scope = 'default', maxReq = 90, windowMs = RATE_WINDOW_MS } = {}) {
    const now = Date.now();
    if (rateBuckets.size > RATE_MAX_BUCKETS) {
        for (const [k, entry] of rateBuckets) {
            if (now >= entry.resetAt) rateBuckets.delete(k);
        }
        if (rateBuckets.size > RATE_MAX_BUCKETS) rateBuckets.clear();
    }

    const bucketKey = `${scope}:${getClientIp(req)}`;
    const entry = rateBuckets.get(bucketKey);

    if (!entry || now >= entry.resetAt) {
        rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
        return { allowed: true, retryAfterSec: 0 };
    }

    entry.count += 1;
    if (entry.count > maxReq) {
        return {
            allowed: false,
            retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
        };
    }
    return { allowed: true, retryAfterSec: 0 };
}

function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function setSecurityHeaders(res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
}

function getSupabaseConfig() {
    const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const pepper = (process.env.CODE_HASH_PEPPER || '').trim();

    if (!url || !serviceKey || !pepper) {
        return {
            ok: false,
            error: 'Configurazione server incompleta (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CODE_HASH_PEPPER).',
        };
    }
    return { ok: true, url, serviceKey, pepper };
}

function buildSupabaseHeaders(serviceKey, extra = {}) {
    const headers = {
        apikey: serviceKey,
        'Content-Type': 'application/json',
        ...extra,
    };
    if (!serviceKey.startsWith('sb_secret_')) {
        headers.Authorization = `Bearer ${serviceKey}`;
    }
    return headers;
}

async function sbRequest(cfg, pathAndQuery, { method = 'GET', body = undefined, prefer = null } = {}) {
    const extra = {};
    if (prefer) extra.Prefer = prefer;

    const opts = {
        method,
        headers: buildSupabaseHeaders(cfg.serviceKey, extra),
    };
    if (body !== undefined) {
        opts.body = typeof body === 'string' ? body : JSON.stringify(body);
    }

    const resp = await fetch(`${cfg.url}/rest/v1/${pathAndQuery.replace(/^\/+/, '')}`, opts);
    const rawText = await resp.text().catch(() => '');

    let parsed = null;
    if (rawText) {
        try {
            parsed = JSON.parse(rawText);
        } catch (_) {
            parsed = null;
        }
    }

    if (!resp.ok) {
        return {
            ok: false,
            status: resp.status,
            data: parsed,
            message: (parsed && typeof parsed.message === 'string' && parsed.message)
                ? parsed.message
                : `Errore database (HTTP ${resp.status})`,
        };
    }

    return {
        ok: true,
        status: resp.status,
        data: parsed,
    };
}

/**
 * Legge tutte le righe a blocchi: il database ne restituisce un numero massimo per richiesta.
 * Si ferma solo su un blocco vuoto, così funziona qualunque sia quel limite.
 * La query deve avere un ordinamento stabile.
 */
async function sbRequestAll(cfg, pathAndQuery) {
    const rows = [];
    for (;;) {
        const res = await sbRequest(cfg, `${pathAndQuery}&limit=1000&offset=${rows.length}`);
        if (!res.ok) return res;
        if (!Array.isArray(res.data) || res.data.length === 0) return { ok: true, status: res.status, data: rows };
        rows.push(...res.data);
    }
}

function parseJsonBody(req, res, maxBytes = DEFAULT_MAX_BODY_BYTES) {
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        res.status(413).json({ error: `Payload troppo grande (max ${Math.round(maxBytes / 1024)} KB).` });
        return null;
    }

    if (typeof req.body === 'string') {
        if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
            res.status(413).json({ error: `Payload troppo grande (max ${Math.round(maxBytes / 1024)} KB).` });
            return null;
        }
        try {
            const obj = JSON.parse(req.body);
            if (!isPlainObject(obj)) {
                res.status(400).json({ error: 'Corpo JSON non valido.' });
                return null;
            }
            return obj;
        } catch (_) {
            res.status(400).json({ error: 'JSON malformato.' });
            return null;
        }
    }

    if (Buffer.isBuffer(req.body)) {
        if (req.body.byteLength > maxBytes) {
            res.status(413).json({ error: `Payload troppo grande (max ${Math.round(maxBytes / 1024)} KB).` });
            return null;
        }
        try {
            const obj = JSON.parse(req.body.toString('utf8'));
            if (!isPlainObject(obj)) {
                res.status(400).json({ error: 'Corpo JSON non valido.' });
                return null;
            }
            return obj;
        } catch (_) {
            res.status(400).json({ error: 'JSON malformato.' });
            return null;
        }
    }

    if (isPlainObject(req.body)) {
        try {
            const size = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
            if (size > maxBytes) {
                res.status(413).json({ error: `Payload troppo grande (max ${Math.round(maxBytes / 1024)} KB).` });
                return null;
            }
        } catch (_) {
            res.status(400).json({ error: 'Payload non serializzabile.' });
            return null;
        }
        return req.body;
    }

    res.status(400).json({ error: 'Payload JSON mancante.' });
    return null;
}

function isValidIsoDate(str) {
    if (typeof str !== 'string') return false;
    const m = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function addDaysIso(isoDate, deltaDays) {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
    return dt.toISOString().slice(0, 10);
}

function todayIsoDate() {
    return new Date().toISOString().slice(0, 10);
}

module.exports = {
    DEFAULT_MAX_BODY_BYTES,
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
};