/* ====================================================================
   AVANGUARD WORKOUT v3.3 - SECURE RELATIONAL SYNC API (OWNERSHIP SPLIT)
   PT = owner di workout_plans (read-only qui)
   Client = owner di client_progress & exercise_feedback
   ==================================================================== */

const crypto = require('crypto');

const RATE_MAX_REQ_PER_IP = 600;
const RATE_MAX_REQ_PER_KEY = 60;
// Sotto i 4,5 MB oltre i quali Vercel rifiuta la richiesta: lo storico dei carichi cresce sempre
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_BUCKETS = 3000;
const MAX_DISLIKE_CHANGES = 200;
// Motivo segnaposto di una segnalazione rimossa: la riga resta come traccia, così un
// dispositivo con un elenco vecchio non può ricrearla. Stesso valore in admin/api/plans.js.
const REMOVED_REASON = '__rimossa__';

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

function checkRateLimit(bucketKey, maxReq) {
    const now = Date.now();
    if (rateBuckets.size > RATE_MAX_BUCKETS) {
        for (const [k, entry] of rateBuckets) {
            if (now >= entry.resetAt) rateBuckets.delete(k);
        }
        if (rateBuckets.size > RATE_MAX_BUCKETS) rateBuckets.clear();
    }

    const entry = rateBuckets.get(bucketKey);
    if (!entry || now >= entry.resetAt) {
        rateBuckets.set(bucketKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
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

function clampInt(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

function hashSyncCode(rawCode, pepper) {
    const normalized = String(rawCode || '').trim();
    return crypto.createHmac('sha256', pepper).update(normalized).digest('hex');
}

function validateStateSchema(state) {
    if (!isPlainObject(state)) {
        return 'Oggetto state non valido';
    }
    if (state.dislikes !== undefined && !isPlainObject(state.dislikes)) {
        return 'Campo dislikes non valido';
    }
    if (state.dislikeChanges !== undefined) {
        if (!isPlainObject(state.dislikeChanges) || Object.keys(state.dislikeChanges).length > MAX_DISLIKE_CHANGES) {
            return 'Campo dislikeChanges non valido';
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
    if (state.progressUpdatedAt !== undefined && (typeof state.progressUpdatedAt !== 'number' || !Number.isFinite(state.progressUpdatedAt) || state.progressUpdatedAt < 0)) {
        return 'Campo progressUpdatedAt non valido';
    }
    if (state.week !== undefined && (typeof state.week !== 'number' || !Number.isFinite(state.week) || state.week < 0 || state.week > 12)) {
        return 'Campo week non valido';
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

function extractTrainerDisplayName(record) {
    if (!isPlainObject(record)) return '';
    const candidates = [
        record.display_name,
        record.full_name,
        record.coach_name,
        record.name,
        record.brand_name,
        record.studio_name,
    ];
    for (const val of candidates) {
        if (typeof val === 'string' && val.trim()) {
            return val.trim().slice(0, 80);
        }
    }
    return '';
}

async function resolveCoachInfo(supabaseUrl, serviceKey, headers, trainerId) {
    if (!trainerId) return { name: '', pdfLogoUrl: '' };

    const encodedId = encodeURIComponent(trainerId);
    for (const table of ['trainers', 'profiles']) {
        try {
            const res = await fetch(
                `${supabaseUrl}/rest/v1/${table}?id=eq.${encodedId}&select=*&limit=1`,
                { headers }
            );
            if (!res.ok) continue;
            const rows = await res.json().catch(() => []);
            const row = rows[0];
            if (!isPlainObject(row)) continue;

            const name = extractTrainerDisplayName(row);
            const pdfLogoUrl = typeof row.pdf_logo_url === 'string' ? row.pdf_logo_url.trim().slice(0, 500) : '';
            if (name || pdfLogoUrl) {
                return { name, pdfLogoUrl };
            }
        } catch (_) {}
    }

    try {
        const authRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodedId}`, {
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
            },
        });
        if (authRes.ok) {
            const userObj = await authRes.json().catch(() => null);
            const name = extractTrainerDisplayName(userObj?.user_metadata);
            if (name) return { name, pdfLogoUrl: '' };
        }
    } catch (_) {}

    return {
        name: (process.env.COACH_DEFAULT_NAME || '').trim().slice(0, 80),
        pdfLogoUrl: '',
    };
}

function remapLegacyLogsForPlans(sourceMap, legacyUserId, allPlans, fallbackPlanId) {
    const out = isPlainObject(sourceMap) ? { ...sourceMap } : {};
    if (!legacyUserId || !fallbackPlanId || allPlans.length === 0) return out;

    const dayToPlan = [];
    for (const p of allPlans) {
        if (!Array.isArray(p.days_json)) continue;
        for (const d of p.days_json) {
            if (d && typeof d.id === 'string' && d.id) {
                dayToPlan.push({ dayPrefix: `${d.id}_`, planId: p.id });
            }
        }
    }

    const legacyToken = `${legacyUserId}_`;
    for (const [k, val] of Object.entries(sourceMap || {})) {
        const m = k.match(/^(w\d+)_(.+)$/);
        if (!m) continue;
        const [, weekPrefix, rest] = m;
        if (!rest.startsWith(legacyToken)) continue;

        const afterUser = rest.slice(legacyToken.length);
        const matched = dayToPlan.find(item => afterUser.startsWith(item.dayPrefix));
        const targetPlanId = matched ? matched.planId : fallbackPlanId;
        const nextKey = `${weekPrefix}_${targetPlanId}_${afterUser}`;

        if (!Object.prototype.hasOwnProperty.call(out, nextKey)) {
            out[nextKey] = val;
        }
    }
    return out;
}

function buildClientStatePayload(client, allPlansRaw, progress, feedbackRows, coachInfo = {}) {
    const uiPrefs = isPlainObject(progress?.ui_prefs) ? progress.ui_prefs : {};
    const legacyPrimaryId = (typeof uiPrefs.primaryUserId === 'string' && uiPrefs.primaryUserId.trim())
        ? uiPrefs.primaryUserId.trim()
        : client.id;

    const allPlans = Array.isArray(allPlansRaw) ? allPlansRaw : [];
    const allPlanIds = new Set(allPlans.map(p => p.id));
    const activePlans = allPlans.filter(p => p.is_active);

    const ptPlanUsers = activePlans.map((plan, idx) => ({
        id: plan.id,
        name: (typeof plan.title === 'string' && plan.title.trim())
            ? plan.title.trim()
            : `Scheda ${activePlans.length - idx} - ${client.name || 'Atleta'}`,
        days: Array.isArray(plan.days_json) ? plan.days_json : [],
        clientNotes: Array.isArray(plan.client_notes) ? plan.client_notes : [],
        totalWeeks: clampInt(plan.total_weeks, 1, 12, 6),
        isPtPlan: true,
    }));

    const rawExtras = Array.isArray(progress?.extra_users_json) ? progress.extra_users_json : [];
    const extraUsers = rawExtras.filter(u =>
        isPlainObject(u) &&
        typeof u.id === 'string' &&
        !u.isPtPlan &&
        !u.isPlaceholder &&
        !allPlanIds.has(u.id)
    );

    let users;
    if (ptPlanUsers.length > 0 || extraUsers.length > 0) {
        users = [...ptPlanUsers, ...extraUsers];
    } else {
        users = [{
            id: legacyPrimaryId,
            name: client.name || 'Atleta',
            days: [],
            isPlaceholder: true,
        }];
    }

    const progressTs = Number(progress?.updated_at) || 0;
    let maxPlanTs = 0;
    for (const p of allPlans) {
        const uTs = p?.updated_at ? (Date.parse(p.updated_at) || 0) : 0;
        const cTs = p?.created_at ? (Date.parse(p.created_at) || 0) : 0;
        const ts = Math.max(uTs, cTs);
        if (ts > maxPlanTs) maxPlanTs = ts;
    }

    const newestPlan = activePlans[0] || null;
    const newestCreatedTs = newestPlan?.created_at ? (Date.parse(newestPlan.created_at) || 0) : 0;
    const storedCurrentUserId = typeof progress?.current_user_id === 'string' ? progress.current_user_id : null;

    let currentUserId;
    if (newestPlan && newestCreatedTs > progressTs) {
        currentUserId = newestPlan.id;
    } else if (storedCurrentUserId && users.some(u => u.id === storedCurrentUserId)) {
        currentUserId = storedCurrentUserId;
    } else {
        currentUserId = users[0]?.id || null;
    }

    const activeUserObj = users.find(u => u.id === currentUserId) || users[0] || null;
    const activeTotalWeeks = clampInt(activeUserObj?.totalWeeks ?? newestPlan?.total_weeks, 1, 12, 6);

    const oldestActivePlanId = activePlans.length > 0 ? activePlans[activePlans.length - 1].id : null;
    const shouldRemapLegacy = ptPlanUsers.length > 0 && legacyPrimaryId && !allPlanIds.has(legacyPrimaryId);

    const logs = shouldRemapLegacy
        ? remapLegacyLogsForPlans(progress?.logs, legacyPrimaryId, allPlans, oldestActivePlanId)
        : (isPlainObject(progress?.logs) ? progress.logs : {});

    const carried = shouldRemapLegacy
        ? remapLegacyLogsForPlans(progress?.carried, legacyPrimaryId, allPlans, oldestActivePlanId)
        : (isPlainObject(progress?.carried) ? progress.carried : {});

    const bodyWeight = isPlainObject(progress?.body_weight) ? { ...progress.body_weight } : {};
    const bodyWeightGoal = isPlainObject(progress?.body_weight_goal) ? { ...progress.body_weight_goal } : {};

    if (shouldRemapLegacy && oldestActivePlanId) {
        if (bodyWeight[legacyPrimaryId] && !bodyWeight[oldestActivePlanId]) {
            bodyWeight[oldestActivePlanId] = bodyWeight[legacyPrimaryId];
        }
        if (bodyWeightGoal[legacyPrimaryId] != null && bodyWeightGoal[oldestActivePlanId] == null) {
            bodyWeightGoal[oldestActivePlanId] = bodyWeightGoal[legacyPrimaryId];
        }
    }

    const dislikes = {};
    for (const row of Array.isArray(feedbackRows) ? feedbackRows : []) {
        if (!row || !row.feedback_key || !row.reason || row.reason === REMOVED_REASON) continue;
        dislikes[row.feedback_key] = {
            planId: row.plan_id || '',
            dayId: row.day_id || '',
            dayName: row.day_name || '',
            exerciseId: row.exercise_id || '',
            exerciseName: row.exercise_name || '',
            reason: row.reason,
            resolved: !!row.is_resolved,
            updatedAt: Number(row.updated_at) || 0,
        };
    }

    return {
        // Campi di proprietà del PT
        users,
        coachName: typeof coachInfo?.name === 'string' ? coachInfo.name.trim() : '',
        coachLogoUrl: typeof coachInfo?.pdfLogoUrl === 'string' ? coachInfo.pdfLogoUrl.trim() : '',
        plansUpdatedAt: maxPlanTs,

        // Campi di proprietà del Client
        currentUserId,
        week: clampInt(progress?.current_week, 0, activeTotalWeeks, 1),
        totalWeeks: activeTotalWeeks,
        logs,
        carried,
        bodyWeight,
        bodyWeightGoal,
        theme: typeof uiPrefs.theme === 'string' && uiPrefs.theme ? uiPrefs.theme : 'yellow',
        mode: uiPrefs.mode === 'light' ? 'light' : 'dark',
        bgStyle: clampInt(uiPrefs.bgStyle, 1, 18, 1),
        focusMode: !!uiPrefs.focusMode,
        dislikes,
        progressUpdatedAt: progressTs,
        updatedAt: progressTs,
    };
}

function buildFeedbackRow(client, key, item, ts) {
    const reason = typeof item.reason === 'string' ? item.reason.trim().slice(0, 400) : '';
    const exName = typeof item.exerciseName === 'string' ? item.exerciseName.trim().slice(0, 140) : '';
    if (!reason || reason === REMOVED_REASON || !exName) return null;

    return {
        client_id: client.id,
        trainer_id: client.trainer_id || null,
        feedback_key: key,
        plan_id: String(item.planId || '').slice(0, 80),
        day_id: String(item.dayId || '').slice(0, 80),
        exercise_id: String(item.exerciseId || '').slice(0, 80),
        exercise_name: exName,
        day_name: String(item.dayName || '').trim().slice(0, 100),
        reason,
        is_resolved: false,
        updated_at: ts,
    };
}

/**
 * Applica le azioni del cliente sulle segnalazioni. Non cancella mai per differenza.
 * - changes: azioni `upsert` / `remove` fatte su quel dispositivo (app aggiornate)
 * - legacyList: elenco completo inviato dalle app vecchie (solo aggiunte e modifiche)
 * Restituisce false se la lettura o una scrittura su DB fallisce.
 */
async function syncDislikes({ supabaseUrl, serviceKey, client, changes, legacyList }) {
    const isLegacy = !isPlainObject(changes);
    const source = isLegacy ? legacyList : changes;
    if (!isPlainObject(source)) return true;

    let entries = Object.entries(source).filter(([key, item]) => key && isPlainObject(item));
    if (isLegacy) entries = entries.slice(0, 100);
    if (entries.length === 0) return true;

    const cid = encodeURIComponent(client.id);
    const readRes = await fetch(
        `${supabaseUrl}/rest/v1/exercise_feedback?client_id=eq.${cid}&select=id,feedback_key,updated_at`,
        { headers: buildSupabaseHeaders(serviceKey) }
    );
    if (!readRes.ok) return false;
    const existing = await readRes.json();
    const existingByKey = new Map((Array.isArray(existing) ? existing : []).map(r => [r.feedback_key, r]));

    const rowsToUpsert = [];
    const removals = [];

    for (const [rawKey, item] of entries) {
        const key = String(rawKey).trim().slice(0, 180);
        const rawTs = Number(isLegacy ? item.updatedAt : item.at);
        if (!key || !Number.isFinite(rawTs) || rawTs <= 0) continue;
        const ts = Math.floor(rawTs);
        const prev = existingByKey.get(key);

        if (!isLegacy && item.action === 'remove') {
            // Vale solo se la riga non è stata modificata dopo la rimozione
            if (prev && (Number(prev.updated_at) || 0) <= ts) removals.push({ id: prev.id, ts });
            continue;
        }
        if (!isLegacy && item.action !== 'upsert') continue;
        if (prev && ts <= (Number(prev.updated_at) || 0)) continue;

        const row = buildFeedbackRow(client, key, item, ts);
        if (row) rowsToUpsert.push(row);
    }

    const ops = removals.map(({ id, ts }) => fetch(
        `${supabaseUrl}/rest/v1/exercise_feedback?id=eq.${encodeURIComponent(id)}&client_id=eq.${cid}&updated_at=lte.${ts}`,
        {
            method: 'PATCH',
            headers: buildSupabaseHeaders(serviceKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({ reason: REMOVED_REASON, is_resolved: true, updated_at: ts }),
        }
    ));
    if (rowsToUpsert.length > 0) {
        ops.push(fetch(
            `${supabaseUrl}/rest/v1/exercise_feedback?on_conflict=client_id,feedback_key`,
            {
                method: 'POST',
                headers: buildSupabaseHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
                body: JSON.stringify(rowsToUpsert),
            }
        ));
    }

    const results = await Promise.all(ops);
    return results.every(r => r.ok);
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
    const ipRl = checkRateLimit(`ip:${ip}`, RATE_MAX_REQ_PER_IP);
    if (!ipRl.allowed) {
        res.setHeader('Retry-After', String(ipRl.retryAfterSec));
        return res.status(429).json({ error: 'Troppe richieste dalla rete. Riprova tra poco.' });
    }

    const syncKey = String(req.headers['x-sync-key'] || '').trim();
    if (syncKey.length < 4 || syncKey.length > 128 || /[\x00-\x1f\x7f]/.test(syncKey)) {
        return res.status(400).json({ error: 'Chiave sync non valida' });
    }

    const codeHash = hashSyncCode(syncKey, CODE_HASH_PEPPER);
    const keyRl = checkRateLimit(`key:${codeHash}`, RATE_MAX_REQ_PER_KEY);
    if (!keyRl.allowed) {
        res.setHeader('Retry-After', String(keyRl.retryAfterSec));
        return res.status(429).json({ error: 'Troppe richieste. Riprova tra poco.' });
    }
    const headers = buildSupabaseHeaders(SERVICE_KEY);

    try {
        // ---------- GET: lettura schede PT + progressi atleta ----------
        if (req.method === 'GET') {
            const clientUrl = `${SUPABASE_URL}/rest/v1/clients?client_code_hash=eq.${encodeURIComponent(codeHash)}&select=id,name,trainer_id&limit=1`;
            const cRes = await fetch(clientUrl, { headers });
            if (!cRes.ok) return res.status(cRes.status).json({ error: 'Errore lettura profilo DB' });

            const clients = await cRes.json();
            const client = clients[0];
            if (!client || !client.trainer_id) {
                return res.status(401).json({
                    error: 'Codice non valido o revocato dal Personal Trainer.',
                    code: 'INVALID_CODE',
                });
            }

            const isCheckOnly = String(req.query?.check || '') === '1'
                || /[?&]check=1(?:&|$)/.test(String(req.url || ''));
            if (isCheckOnly) {
                return res.status(200).json({ ok: true });
            }

            const plansUrl = `${SUPABASE_URL}/rest/v1/workout_plans?client_id=eq.${encodeURIComponent(client.id)}&select=id,title,total_weeks,days_json,client_notes,is_active,created_at,updated_at&order=created_at.desc`;
            const progUrl = `${SUPABASE_URL}/rest/v1/client_progress?client_id=eq.${encodeURIComponent(client.id)}&select=current_user_id,extra_users_json,current_week,logs,carried,body_weight,body_weight_goal,ui_prefs,updated_at&limit=1`;
            const fbUrl = `${SUPABASE_URL}/rest/v1/exercise_feedback?client_id=eq.${encodeURIComponent(client.id)}&select=feedback_key,plan_id,day_id,exercise_id,exercise_name,day_name,reason,is_resolved,updated_at`;

            const [pRes, prRes, fbRes, coachInfo] = await Promise.all([
                fetch(plansUrl, { headers }),
                fetch(progUrl, { headers }),
                fetch(fbUrl, { headers }),
                resolveCoachInfo(SUPABASE_URL, SERVICE_KEY, headers, client.trainer_id),
            ]);

            if (!pRes.ok || !prRes.ok || !fbRes.ok) {
                return res.status(502).json({ error: 'Errore lettura dati scheda/progressi' });
            }

            const [plans, progresses] = await Promise.all([pRes.json(), prRes.json()]);
            const feedbacks = await fbRes.json();
            const state = buildClientStatePayload(client, plans, progresses[0] || null, feedbacks, coachInfo);
            return res.status(200).json({ state });
        }

        // ---------- POST: scrive SOLO client_progress & exercise_feedback (workout_plans READ-ONLY) ----------
        if (req.method === 'POST') {
            const contentLength = Number(req.headers['content-length']);
            if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
                return res.status(413).json({ error: 'Payload troppo grande (max 4 MB)' });
            }

            let body;
            let byteLength = 0;

            if (typeof req.body === 'string') {
                byteLength = Buffer.byteLength(req.body, 'utf8');
                if (byteLength > MAX_BODY_BYTES) {
                    return res.status(413).json({ error: 'Payload troppo grande (max 4 MB)' });
                }
                try { body = JSON.parse(req.body); } catch (_) {
                    return res.status(400).json({ error: 'JSON non valido' });
                }
            } else if (Buffer.isBuffer(req.body)) {
                byteLength = req.body.byteLength;
                if (byteLength > MAX_BODY_BYTES) {
                    return res.status(413).json({ error: 'Payload troppo grande (max 4 MB)' });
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
                    return res.status(413).json({ error: 'Payload troppo grande (max 4 MB)' });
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

            // 1. Verifica che il codice appartenga a un cliente attivo creato da un PT
            const lookupUrl = `${SUPABASE_URL}/rest/v1/clients?client_code_hash=eq.${encodeURIComponent(codeHash)}&select=id,name,trainer_id&limit=1`;
            const lookupRes = await fetch(lookupUrl, { headers });
            if (!lookupRes.ok) return res.status(lookupRes.status).json({ error: 'Errore ricerca profilo DB' });

            const existingRows = await lookupRes.json();
            const client = existingRows[0] || null;

            if (!client || !client.trainer_id) {
                return res.status(401).json({
                    error: 'Codice non valido o revocato dal Personal Trainer.',
                    code: 'INVALID_CODE',
                });
            }

            // 2. Upsert stato allenamento in public.client_progress (workout_plans non viene mai toccata)
            const currentUserId = (typeof state.currentUserId === 'string' && state.currentUserId.trim())
                ? state.currentUserId.trim().slice(0, 80)
                : client.id;

            const rawTs = state.progressUpdatedAt ?? state.updatedAt;
            const progressUpdatedAt = (typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs >= 0)
                ? Math.floor(rawTs)
                : Date.now();

            const progressUrl = `${SUPABASE_URL}/rest/v1/client_progress?on_conflict=client_id`;
            const progressSaveRes = await fetch(progressUrl, {
                method: 'POST',
                headers: buildSupabaseHeaders(SERVICE_KEY, {
                    Prefer: 'resolution=merge-duplicates,return=minimal',
                }),
                body: JSON.stringify({
                    client_id: client.id,
                    current_user_id: currentUserId,
                    current_week: clampInt(state.week, 0, 12, 1),
                    logs: isPlainObject(state.logs) ? state.logs : {},
                    carried: isPlainObject(state.carried) ? state.carried : {},
                    body_weight: isPlainObject(state.bodyWeight) ? state.bodyWeight : {},
                    body_weight_goal: isPlainObject(state.bodyWeightGoal) ? state.bodyWeightGoal : {},
                    ui_prefs: {
                        theme: typeof state.theme === 'string' && state.theme ? state.theme : 'yellow',
                        mode: state.mode === 'light' ? 'light' : 'dark',
                        bgStyle: clampInt(state.bgStyle, 1, 18, 1),
                        focusMode: !!state.focusMode,
                        primaryUserId: client.id,
                    },
                    updated_at: progressUpdatedAt,
                }),
            });

            if (!progressSaveRes.ok) {
                return res.status(502).json({ error: 'Errore salvataggio progressi sul DB' });
            }

            // 3. Sincronizza le segnalazioni "esercizio non gradito" (errori espliciti: il client riprova)
            let dislikesOk = false;
            try {
                dislikesOk = await syncDislikes({
                    supabaseUrl: SUPABASE_URL,
                    serviceKey: SERVICE_KEY,
                    client,
                    changes: state.dislikeChanges,
                    legacyList: state.dislikes,
                });
            } catch (fbErr) {
                console.error('Errore sync exercise_feedback:', fbErr);
            }
            if (!dislikesOk) {
                return res.status(502).json({ error: 'Errore salvataggio segnalazioni sul DB' });
            }

            return res.status(200).json({ ok: true });
        }
    } catch (err) {
        console.error('Errore interno /api/sync:', err);
        return res.status(500).json({ error: 'Errore interno sync' });
    }
};