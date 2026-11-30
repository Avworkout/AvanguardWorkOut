/* ====================================================================
   AVANGUARD WORKOUT v3.1 - SECURE RELATIONAL SYNC API (Vercel Serverless)
   Zero deps, HMAC-SHA256 hashing, isolamento dati segreti PT, 512 KB cap
   ==================================================================== */

const crypto = require('crypto');

const MAX_BODY_BYTES = 512 * 1024; // 512 KB
const RATE_WINDOW_MS = 60 * 1000;  // 1 minuto
const RATE_MAX_REQ = 60;           // max 60 req/min per IP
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

function checkRateLimit(ip) {
    const now = Date.now();
    if (rateBuckets.size > RATE_MAX_BUCKETS) {
        for (const [k, entry] of rateBuckets) {
            if (now >= entry.resetAt) rateBuckets.delete(k);
        }
        if (rateBuckets.size > RATE_MAX_BUCKETS) rateBuckets.clear();
    }

    const entry = rateBuckets.get(ip);
    if (!entry || now >= entry.resetAt) {
        rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
        return { allowed: true, retryAfterSec: 0 };
    }

    entry.count += 1;
    if (entry.count > RATE_MAX_REQ) {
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

function clampInt(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

function hashSyncCode(rawCode, pepper) {
    const normalized = String(rawCode || '').trim();
    return crypto.createHmac('sha256', pepper).update(normalized).digest('hex');
}

function makeCodeHint(rawCode) {
    const s = String(rawCode || '').trim();
    if (s.length <= 4) return '••••';
    if (s.length <= 7) return `••••${s.slice(-2)}`;
    return `${s.slice(0, 3)}••••${s.slice(-3)}`;
}

function validateStateSchema(state) {
    if (!isPlainObject(state)) {
        return 'Oggetto state non valido';
    }
    if (!Array.isArray(state.users)) {
        return 'Schema state non valido: users deve essere un array';
    }
    if (state.users.length > 50) {
        return 'Troppi profili utente nello stato';
    }
    for (const user of state.users) {
        if (!isPlainObject(user) || typeof user.id !== 'string' || !user.id.trim()) {
            return 'Profilo utente non valido';
        }
        if (user.days !== undefined && !Array.isArray(user.days)) {
            return 'Campo days utente non valido';
        }
    }
    if (state.logs !== undefined && !isPlainObject(state.logs)) {
        return 'Campo logs non valido';
    }
    if (state.carried !== undefined && !isPlainObject(state.carried)) {
        return 'Campo carried non valido';
    }
    if (state.bodyWeight !== undefined && !isPlainObject(state.bodyWeight)) {
        return 'Campo bodyWeight non valido';
    }
    if (state.bodyWeightGoal !== undefined && !isPlainObject(state.bodyWeightGoal)) {
        return 'Campo bodyWeightGoal non valido';
    }
    if (state.updatedAt !== undefined && (typeof state.updatedAt !== 'number' || !Number.isFinite(state.updatedAt) || state.updatedAt < 0)) {
        return 'Campo updatedAt non valido';
    }
    if (state.week !== undefined && (typeof state.week !== 'number' || !Number.isFinite(state.week) || state.week < 0 || state.week > 12)) {
        return 'Campo week non valido';
    }
    if (state.totalWeeks !== undefined && (typeof state.totalWeeks !== 'number' || !Number.isInteger(state.totalWeeks) || state.totalWeeks < 6 || state.totalWeeks > 9)) {
        return 'Campo totalWeeks non valido';
    }
    return null;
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

function buildClientStatePayload(client, activePlan, progress) {
    const uiPrefs = isPlainObject(progress?.ui_prefs) ? progress.ui_prefs : {};
    const primaryUserId = (typeof uiPrefs.primaryUserId === 'string' && uiPrefs.primaryUserId.trim())
        ? uiPrefs.primaryUserId.trim()
        : client.id;

    const primaryDays = Array.isArray(activePlan?.days_json) ? activePlan.days_json : [];
    const primaryUser = {
        id: primaryUserId,
        name: client.name || 'Atleta',
        days: primaryDays,
    };

    const rawExtras = Array.isArray(progress?.extra_users_json) ? progress.extra_users_json : [];
    const extraUsers = rawExtras.filter(u => isPlainObject(u) && typeof u.id === 'string' && u.id !== primaryUserId);
    const users = [primaryUser, ...extraUsers];

    const storedCurrentUserId = typeof progress?.current_user_id === 'string' ? progress.current_user_id : null;
    const currentUserId = users.some(u => u.id === storedCurrentUserId) ? storedCurrentUserId : primaryUserId;

    const progressTs = Number(progress?.updated_at) || 0;
    const planTs = activePlan?.updated_at ? (Date.parse(activePlan.updated_at) || 0) : 0;
    const effectiveUpdatedAt = Math.max(progressTs, planTs);

    return {
        users,
        currentUserId,
        week: clampInt(progress?.current_week, 0, 12, 1),
        totalWeeks: clampInt(activePlan?.total_weeks, 6, 9, 6),
        logs: isPlainObject(progress?.logs) ? progress.logs : {},
        carried: isPlainObject(progress?.carried) ? progress.carried : {},
        bodyWeight: isPlainObject(progress?.body_weight) ? progress.body_weight : {},
        bodyWeightGoal: isPlainObject(progress?.body_weight_goal) ? progress.body_weight_goal : {},
        theme: typeof uiPrefs.theme === 'string' && uiPrefs.theme ? uiPrefs.theme : 'red',
        mode: uiPrefs.mode === 'light' ? 'light' : 'dark',
        bgStyle: clampInt(uiPrefs.bgStyle, 1, 18, 1),
        updatedAt: effectiveUpdatedAt,
    };
}

module.exports = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'GET' && req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Metodo non consentito' });
    }

    const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const CODE_HASH_PEPPER = (process.env.CODE_HASH_PEPPER || '').trim();

    if (!SUPABASE_URL || !SERVICE_KEY || !CODE_HASH_PEPPER) {
        return res.status(500).json({ error: 'Variabili Supabase o CODE_HASH_PEPPER mancanti su Vercel' });
    }

    const ip = getClientIp(req);
    const rl = checkRateLimit(ip);
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({ error: 'Troppe richieste. Riprova tra poco.' });
    }

    const syncKey = String(req.headers['x-sync-key'] || '').trim();
    if (syncKey.length < 4 || syncKey.length > 128 || /[\x00-\x1f\x7f]/.test(syncKey)) {
        return res.status(400).json({ error: 'Chiave sync non valida' });
    }

    const codeHash = hashSyncCode(syncKey, CODE_HASH_PEPPER);
    const headers = buildSupabaseHeaders(SERVICE_KEY);

    try {
        // ---------- GET: lettura isolata (ZERO campi segreti PT) ----------
        if (req.method === 'GET') {
            const clientUrl = `${SUPABASE_URL}/rest/v1/clients?client_code_hash=eq.${encodeURIComponent(codeHash)}&select=id,name&limit=1`;
            const cRes = await fetch(clientUrl, { headers });
            if (!cRes.ok) return res.status(cRes.status).json({ error: 'Errore lettura profilo DB' });

            const clients = await cRes.json();
            const client = clients[0];
            if (!client) {
                return res.status(200).json({ state: null });
            }

            const planUrl = `${SUPABASE_URL}/rest/v1/workout_plans?client_id=eq.${encodeURIComponent(client.id)}&is_active=eq.true&select=id,total_weeks,days_json,updated_at&limit=1`;
            const progUrl = `${SUPABASE_URL}/rest/v1/client_progress?client_id=eq.${encodeURIComponent(client.id)}&select=current_user_id,extra_users_json,current_week,logs,carried,body_weight,body_weight_goal,ui_prefs,updated_at&limit=1`;

            const [pRes, prRes] = await Promise.all([
                fetch(planUrl, { headers }),
                fetch(progUrl, { headers }),
            ]);

            if (!pRes.ok || !prRes.ok) {
                return res.status(502).json({ error: 'Errore lettura dati scheda/progressi' });
            }

            const [plans, progresses] = await Promise.all([pRes.json(), prRes.json()]);
            const state = buildClientStatePayload(client, plans[0] || null, progresses[0] || null);
            return res.status(200).json({ state });
        }

        // ---------- POST: scrittura relazionale offline-safe ----------
        if (req.method === 'POST') {
            const contentLength = Number(req.headers['content-length']);
            if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
                return res.status(413).json({ error: 'Payload troppo grande (max 512 KB)' });
            }

            let body;
            let byteLength = 0;

            if (typeof req.body === 'string') {
                byteLength = Buffer.byteLength(req.body, 'utf8');
                if (byteLength > MAX_BODY_BYTES) {
                    return res.status(413).json({ error: 'Payload troppo grande (max 512 KB)' });
                }
                try { body = JSON.parse(req.body); } catch (_) {
                    return res.status(400).json({ error: 'JSON non valido' });
                }
            } else if (Buffer.isBuffer(req.body)) {
                byteLength = req.body.byteLength;
                if (byteLength > MAX_BODY_BYTES) {
                    return res.status(413).json({ error: 'Payload troppo grande (max 512 KB)' });
                }
                try { body = JSON.parse(req.body.toString('utf8')); } catch (_) {
                    return res.status(400).json({ error: 'JSON non valido' });
                }
            } else if (isPlainObject(req.body)) {
                body = req.body;
                try { byteLength = Buffer.byteLength(JSON.stringify(body), 'utf8'); } catch (_) {
                    return res.status(400).json({ error: 'Payload non serializzabile' });
                }
                if (byteLength > MAX_BODY_BYTES) {
                    return res.status(413).json({ error: 'Payload troppo grande (max 512 KB)' });
                }
            } else {
                return res.status(400).json({ error: 'Payload state mancante' });
            }

            if (!isPlainObject(body) || !isPlainObject(body.state)) {
                return res.status(400).json({ error: 'Payload state mancante' });
            }

            const state = body.state;
            const schemaErr = validateStateSchema(state);
            if (schemaErr) {
                return res.status(400).json({ error: schemaErr });
            }

            const primaryUser = state.users[0] || null;
            const extraUsers = state.users.slice(1);
            const primaryName = (typeof primaryUser?.name === 'string' && primaryUser.name.trim())
                ? primaryUser.name.trim().slice(0, 120)
                : 'Atleta';
            const primaryDays = Array.isArray(primaryUser?.days) ? primaryUser.days : [];
            const totalWeeks = clampInt(state.totalWeeks, 6, 9, 6);

            // 1. Trova o crea il profilo in public.clients
            const lookupUrl = `${SUPABASE_URL}/rest/v1/clients?client_code_hash=eq.${encodeURIComponent(codeHash)}&select=id,name,trainer_id&limit=1`;
            const lookupRes = await fetch(lookupUrl, { headers });
            if (!lookupRes.ok) return res.status(lookupRes.status).json({ error: 'Errore ricerca profilo DB' });

            const existingRows = await lookupRes.json();
            let client = existingRows[0] || null;

            if (!client) {
                const createClientUrl = `${SUPABASE_URL}/rest/v1/clients`;
                const createRes = await fetch(createClientUrl, {
                    method: 'POST',
                    headers: buildSupabaseHeaders(SERVICE_KEY, { Prefer: 'return=representation' }),
                    body: JSON.stringify({
                        trainer_id: null,
                        client_code_hash: codeHash,
                        client_code_hint: makeCodeHint(syncKey),
                        name: primaryName,
                    }),
                });
                if (!createRes.ok) {
                    return res.status(createRes.status).json({ error: 'Errore creazione profilo DB' });
                }
                const created = await createRes.json();
                client = created[0];
            } else if (primaryUser && primaryName && primaryName !== client.name) {
                // Aggiorna solo il nome visibile (mai trainer_id, phone o private_notes)
                const patchClientUrl = `${SUPABASE_URL}/rest/v1/clients?id=eq.${encodeURIComponent(client.id)}`;
                await fetch(patchClientUrl, {
                    method: 'PATCH',
                    headers: buildSupabaseHeaders(SERVICE_KEY, { Prefer: 'return=minimal' }),
                    body: JSON.stringify({ name: primaryName }),
                });
            }

            // 2. Aggiorna o crea la scheda attiva (mai toccare channel, price, is_paid, recontact_date)
            const activePlanUrl = `${SUPABASE_URL}/rest/v1/workout_plans?client_id=eq.${encodeURIComponent(client.id)}&is_active=eq.true&select=id&limit=1`;
            const activePlanRes = await fetch(activePlanUrl, { headers });
            if (!activePlanRes.ok) {
                return res.status(activePlanRes.status).json({ error: 'Errore controllo scheda attiva' });
            }
            const activePlans = await activePlanRes.json();
            const activePlan = activePlans[0] || null;

            let planSavePromise;
            if (activePlan) {
                const patchPlanUrl = `${SUPABASE_URL}/rest/v1/workout_plans?id=eq.${encodeURIComponent(activePlan.id)}`;
                planSavePromise = fetch(patchPlanUrl, {
                    method: 'PATCH',
                    headers: buildSupabaseHeaders(SERVICE_KEY, { Prefer: 'return=minimal' }),
                    body: JSON.stringify({
                        days_json: primaryDays,
                        total_weeks: totalWeeks,
                    }),
                });
            } else {
                const insertPlanUrl = `${SUPABASE_URL}/rest/v1/workout_plans`;
                planSavePromise = fetch(insertPlanUrl, {
                    method: 'POST',
                    headers: buildSupabaseHeaders(SERVICE_KEY, { Prefer: 'return=minimal' }),
                    body: JSON.stringify({
                        client_id: client.id,
                        trainer_id: client.trainer_id || null,
                        title: 'Scheda 1',
                        total_weeks: totalWeeks,
                        days_json: primaryDays,
                        is_active: true,
                    }),
                });
            }

            // 3. Upsert stato allenamento in public.client_progress
            const primaryUserId = (typeof primaryUser?.id === 'string' && primaryUser.id.trim())
                ? primaryUser.id.trim()
                : client.id;
            const currentUserId = (typeof state.currentUserId === 'string' && state.currentUserId.trim())
                ? state.currentUserId.trim()
                : primaryUserId;

            const progressUrl = `${SUPABASE_URL}/rest/v1/client_progress?on_conflict=client_id`;
            const progressSavePromise = fetch(progressUrl, {
                method: 'POST',
                headers: buildSupabaseHeaders(SERVICE_KEY, {
                    Prefer: 'resolution=merge-duplicates,return=minimal',
                }),
                body: JSON.stringify({
                    client_id: client.id,
                    current_user_id: currentUserId,
                    extra_users_json: extraUsers,
                    current_week: clampInt(state.week, 0, 12, 1),
                    logs: isPlainObject(state.logs) ? state.logs : {},
                    carried: isPlainObject(state.carried) ? state.carried : {},
                    body_weight: isPlainObject(state.bodyWeight) ? state.bodyWeight : {},
                    body_weight_goal: isPlainObject(state.bodyWeightGoal) ? state.bodyWeightGoal : {},
                    ui_prefs: {
                        theme: typeof state.theme === 'string' && state.theme ? state.theme : 'red',
                        mode: state.mode === 'light' ? 'light' : 'dark',
                        bgStyle: clampInt(state.bgStyle, 1, 18, 1),
                        primaryUserId,
                    },
                    updated_at: (typeof state.updatedAt === 'number' && Number.isFinite(state.updatedAt) && state.updatedAt >= 0)
                        ? Math.floor(state.updatedAt)
                        : Date.now(),
                }),
            });

            const [planSaveRes, progressSaveRes] = await Promise.all([planSavePromise, progressSavePromise]);
            if (!planSaveRes.ok || !progressSaveRes.ok) {
                return res.status(502).json({ error: 'Errore salvataggio DB relazionale' });
            }

            return res.status(200).json({ ok: true });
        }
    } catch (err) {
        console.error('Errore interno /api/sync:', err);
        return res.status(500).json({ error: 'Errore interno sync' });
    }
};