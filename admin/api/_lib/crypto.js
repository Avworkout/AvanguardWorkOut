/* ====================================================================
   AVANGUARD ADMIN v3.1 - HMAC-SHA256 HASHING & TRAINER AUTH GUARD
   ==================================================================== */

const crypto = require('crypto');
const { sbRequest } = require('./db');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuid(val) {
    return typeof val === 'string' && UUID_RE.test(val.trim());
}

function normalizeCode(rawCode) {
    return String(rawCode || '').trim();
}

function hashCode(rawCode, pepper) {
    const normalized = normalizeCode(rawCode);
    return crypto.createHmac('sha256', pepper).update(normalized).digest('hex');
}

function safeEqualHex(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    if (a.length !== b.length || a.length === 0) return false;
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function makeCodeHint(rawCode) {
    const s = normalizeCode(rawCode);
    if (s.length <= 4) return '••••';
    if (s.length <= 7) return `••••${s.slice(-2)}`;
    return `${s.slice(0, 3)}••••${s.slice(-3)}`;
}

function generateClientCode(prefix = 'pt') {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    const part = (len) => {
        const bytes = crypto.randomBytes(len);
        let out = '';
        for (let i = 0; i < len; i++) {
            out += alphabet[bytes[i] % alphabet.length];
        }
        return out;
    };
    const cleanPrefix = String(prefix || 'pt')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 5) || 'pt';
    return `${cleanPrefix}-${part(4)}-${part(4)}`;
}

function extractAdminCode(req) {
    const headerVal = req.headers['x-admin-code'];
    if (typeof headerVal === 'string' && headerVal.trim()) {
        return normalizeCode(headerVal);
    }
    const authHeader = req.headers['authorization'];
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
        return normalizeCode(authHeader.slice(7));
    }
    return '';
}

const AUTH_CACHE_TTL_MS = 3 * 60 * 1000;
const AUTH_CACHE_MAX = 200;
const trainerAuthCache = new Map();

async function authenticateTrainer(req, res, cfg) {
    const rawCode = extractAdminCode(req);
    if (!rawCode || rawCode.length < 4 || rawCode.length > 128 || /[\x00-\x1f\x7f]/.test(rawCode)) {
        res.status(401).json({ error: 'Codice amministratore PT mancante o non valido.' });
        return null;
    }

    const codeHash = hashCode(rawCode, cfg.pepper);
    const now = Date.now();
    const cached = trainerAuthCache.get(codeHash);
    if (cached && now < cached.expiresAt) {
        return { ...cached.trainer };
    }

    const query = `trainers?admin_code_hash=eq.${encodeURIComponent(codeHash)}&select=id,name,dashboard_logo_url,pdf_logo_url,created_at&limit=1`;
    const dbRes = await sbRequest(cfg, query);

    if (!dbRes.ok) {
        res.status(502).json({ error: 'Errore verifica credenziali PT sul database.' });
        return null;
    }

    const trainer = Array.isArray(dbRes.data) ? dbRes.data[0] : null;
    if (!trainer || !trainer.id) {
        trainerAuthCache.delete(codeHash);
        res.status(401).json({ error: 'Codice PT non riconosciuto.' });
        return null;
    }

    const safeTrainer = {
        id: trainer.id,
        name: trainer.name,
        dashboard_logo_url: trainer.dashboard_logo_url || null,
        pdf_logo_url: trainer.pdf_logo_url || null,
        created_at: trainer.created_at,
};

    if (trainerAuthCache.size >= AUTH_CACHE_MAX) {
        for (const [k, v] of trainerAuthCache) {
            if (now >= v.expiresAt) trainerAuthCache.delete(k);
        }
        if (trainerAuthCache.size >= AUTH_CACHE_MAX) trainerAuthCache.clear();
    }
    trainerAuthCache.set(codeHash, { trainer: safeTrainer, expiresAt: now + AUTH_CACHE_TTL_MS });

    return { ...safeTrainer };
}

module.exports = {
    isValidUuid,
    normalizeCode,
    hashCode,
    safeEqualHex,
    makeCodeHint,
    generateClientCode,
    extractAdminCode,
    authenticateTrainer,
};