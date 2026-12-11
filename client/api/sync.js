/* ====================================================================
   AVANGUARD WORKOUT v3.1 - SECURE RELATIONAL SYNC API (MULTI-SCHEDA PT)
   Zero deps, HMAC-SHA256 hashing, isolamento dati segreti PT, 512 KB cap
   ==================================================================== */

const crypto = require('crypto');


const RATE_MAX_REQ_PER_IP = 600;
const RATE_MAX_REQ_PER_KEY = 60;
const MAX_BODY_BYTES = 512 * 1024; // 512 KB
const RATE_WINDOW_MS = 60 * 1000;  // 1 minuto
const RATE_MAX_REQ = 60;           // max 60 req/min per IP
const RATE_MAX_BUCKETS = 3000;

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

    if (state.dislikes !== undefined && !isPlainObject(state.dislikes)) {
        return 'Campo dislikes non valido';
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
        if (user.clientNotes !== undefined && !Array.isArray(user.clientNotes)) {
            return 'Campo clientNotes utente non valido';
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

    // Fallback: user_metadata di Supabase Auth (non espone mai l'email)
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

    // Ogni scheda attiva del PT diventa una voce selezionabile col suo titolo esatto
    const ptPlanUsers = activePlans.map((plan, idx) => ({
        id: plan.id,
        name: (typeof plan.title === 'string' && plan.title.trim())
            ? plan.title.trim()
            : `Scheda ${activePlans.length - idx} - ${client.name || 'Atleta'}`,
        days: Array.isArray(plan.days_json) ? plan.days_json : [],
        clientNotes: Array.isArray(plan.client_notes) ? plan.client_notes : [],
        totalWeeks: clampInt(plan.total_weeks, 6, 9, 6),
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
        const ts = p?.updated_at ? (Date.parse(p.updated_at) || 0) : 0;
        if (ts > maxPlanTs) maxPlanTs = ts;
    }
    const effectiveUpdatedAt = Math.max(progressTs, maxPlanTs);

    // Se il PT ha pubblicato una nuova scheda dopo l'ultimo salvataggio del client, selezionala in automatico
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
    const activeTotalWeeks = clampInt(activeUserObj?.totalWeeks ?? newestPlan?.total_weeks, 6, 9, 6);

    // Rimappa eventuali log/pesi salvati col vecchio formato (client.id) verso la scheda corrispondente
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
        if (!row || !row.feedback_key || !row.reason) continue;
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
        users,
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
        coachName: typeof coachInfo?.name === 'string' ? coachInfo.name.trim() : '',
        coachLogoUrl: typeof coachInfo?.pdfLogoUrl === 'string' ? coachInfo.pdfLogoUrl.trim() : '',
        updatedAt: effectiveUpdatedAt,
        dislikes,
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
        // ---------- GET: lettura di tutte le schede attive (ZERO campi segreti PT) ----------
        if (req.method === 'GET') {
            const clientUrl = `${SUPABASE_URL}/rest/v1/clients?client_code_hash=eq.${encodeURIComponent(codeHash)}&select=id,name,trainer_id&limit=1`;
            const cRes = await fetch(clientUrl, { headers });
            if (!cRes.ok) return res.status(cRes.status).json({ error: 'Errore lettura profilo DB' });

            const clients = await cRes.json();
            const client = clients[0];
            if (!client) {
                return res.status(200).json({ state: null });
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
            
            if (!pRes.ok || !prRes.ok) {
                return res.status(502).json({ error: 'Errore lettura dati scheda/progressi' });
            }
            
            const [plans, progresses] = await Promise.all([pRes.json(), prRes.json()]);
            const feedbacks = fbRes.ok ? await fbRes.json().catch(() => []) : [];
            const state = buildClientStatePayload(client, plans, progresses[0] || null, feedbacks, coachInfo);
            return res.status(200).json({ state });
        }   


        // ---------- POST: scrittura relazionale multi-scheda offline-safe ----------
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
            const primaryName = (typeof primaryUser?.name === 'string' && primaryUser.name.trim())
                ? primaryUser.name.trim().slice(0, 120)
                : 'Atleta';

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
            } else if (!client.trainer_id && primaryUser && !primaryUser.isPtPlan && primaryName && primaryName !== client.name) {
                // Aggiorna clients.name solo per profili autonomi (mai per clienti gestiti da un PT)
                const patchClientUrl = `${SUPABASE_URL}/rest/v1/clients?id=eq.${encodeURIComponent(client.id)}`;
                await fetch(patchClientUrl, {
                    method: 'PATCH',
                    headers: buildSupabaseHeaders(SERVICE_KEY, { Prefer: 'return=minimal' }),
                    body: JSON.stringify({ name: primaryName }),
                });
            }

            // 2. Legge tutte le schede del cliente in DB per aggiornare solo la scheda modificata
            const existingPlansUrl = `${SUPABASE_URL}/rest/v1/workout_plans?client_id=eq.${encodeURIComponent(client.id)}&select=id,is_active,total_weeks,days_json,client_notes`;
            const existingPlansRes = await fetch(existingPlansUrl, { headers });
            if (!existingPlansRes.ok) {
                return res.status(existingPlansRes.status).json({ error: 'Errore controllo schede' });
            }
            const existingPlans = await existingPlansRes.json();
            const dbPlanMap = new Map((Array.isArray(existingPlans) ? existingPlans : []).map(p => [p.id, p]));

            const extraUsers = state.users.filter(u =>
                isPlainObject(u) &&
                !u.isPtPlan &&
                !u.isPlaceholder &&
                !dbPlanMap.has(u.id)
            );

            let planSavePromise = Promise.resolve({ ok: true });

            if (dbPlanMap.size === 0 && primaryUser && !primaryUser.isPlaceholder && Array.isArray(primaryUser.days) && primaryUser.days.length > 0) {
                const totalWeeks = clampInt(primaryUser.totalWeeks ?? state.totalWeeks, 6, 9, 6);
                const insertPlanUrl = `${SUPABASE_URL}/rest/v1/workout_plans`;
                planSavePromise = fetch(insertPlanUrl, {
                    method: 'POST',
                    headers: buildSupabaseHeaders(SERVICE_KEY, { Prefer: 'return=minimal' }),
                    body: JSON.stringify({
                        client_id: client.id,
                        trainer_id: client.trainer_id || null,
                        title: `Scheda 1 - ${client.name || primaryName}`.slice(0, 120),
                        total_weeks: totalWeeks,
                        days_json: primaryUser.days,
                        client_notes: Array.isArray(primaryUser.clientNotes) ? primaryUser.clientNotes : [],
                        is_active: true,
                    }),
                });
            } else if (dbPlanMap.size > 0) {
                const selectedPlanUser = state.users.find(u => u.id === state.currentUserId && dbPlanMap.has(u.id));
                if (selectedPlanUser) {
                    const dbPlan = dbPlanMap.get(selectedPlanUser.id);
                    const nextDays = Array.isArray(selectedPlanUser.days) ? selectedPlanUser.days : [];
                    const nextWeeks = clampInt(selectedPlanUser.totalWeeks ?? state.totalWeeks, 6, 9, 6);
                    const daysChanged = JSON.stringify(nextDays) !== JSON.stringify(dbPlan.days_json || []);
                    const weeksChanged = nextWeeks !== clampInt(dbPlan.total_weeks, 6, 9, 6);

                    const patchBody = {};
                    if (daysChanged) patchBody.days_json = nextDays;
                    if (weeksChanged) patchBody.total_weeks = nextWeeks;

                    // Solo utenti autonomi (senza PT) possono aggiornare client_notes dal client
                    if (!client.trainer_id && Array.isArray(selectedPlanUser.clientNotes)) {
                        const notesChanged = JSON.stringify(selectedPlanUser.clientNotes) !== JSON.stringify(dbPlan.client_notes || []);
                        if (notesChanged) patchBody.client_notes = selectedPlanUser.clientNotes;
                    }

                    if (Object.keys(patchBody).length > 0) {
                        const patchPlanUrl = `${SUPABASE_URL}/rest/v1/workout_plans?id=eq.${encodeURIComponent(selectedPlanUser.id)}`;
                        planSavePromise = fetch(patchPlanUrl, {
                            method: 'PATCH',
                            headers: buildSupabaseHeaders(SERVICE_KEY, { Prefer: 'return=minimal' }),
                            body: JSON.stringify(patchBody),
                        });
                    }
                }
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
                        theme: typeof state.theme === 'string' && state.theme ? state.theme : 'yellow',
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

            // 4. Sincronizza eventuali segnalazioni "esercizio non gradito"
            if (isPlainObject(state.dislikes)) {
                try {
                    const exFbRes = await fetch(
                        `${SUPABASE_URL}/rest/v1/exercise_feedback?client_id=eq.${encodeURIComponent(client.id)}&select=id,feedback_key,reason,updated_at`,
                        { headers }
                    );
                    if (exFbRes.ok) {
                        const existingRows = await exFbRes.json().catch(() => []);
                        const existingByKey = new Map((Array.isArray(existingRows) ? existingRows : []).map(r => [r.feedback_key, r]));
                        const incomingEntries = Object.entries(state.dislikes).slice(0, 100);
                        const incomingKeys = new Set();
                        const rowsToUpsert = [];

                        for (const [fbKey, item] of incomingEntries) {
                            if (!fbKey || !isPlainObject(item)) continue;
                            const cleanKey = String(fbKey).trim().slice(0, 180);
                            const reason = typeof item.reason === 'string' ? item.reason.trim().slice(0, 400) : '';
                            const exName = typeof item.exerciseName === 'string' ? item.exerciseName.trim().slice(0, 140) : '';
                            if (!cleanKey || !reason || !exName) continue;

                            incomingKeys.add(cleanKey);
                            const prev = existingByKey.get(cleanKey);
                            const nextTs = Number.isFinite(Number(item.updatedAt)) ? Math.floor(Number(item.updatedAt)) : Date.now();
                            const changed = !prev || nextTs > (Number(prev.updated_at) || 0) || reason !== prev.reason;

                            if (changed) {
                                rowsToUpsert.push({
                                    client_id: client.id,
                                    trainer_id: client.trainer_id || null,
                                    feedback_key: cleanKey,
                                    plan_id: String(item.planId || '').slice(0, 80),
                                    day_id: String(item.dayId || '').slice(0, 80),
                                    exercise_id: String(item.exerciseId || '').slice(0, 80),
                                    exercise_name: exName,
                                    day_name: String(item.dayName || '').trim().slice(0, 100),
                                    reason,
                                    is_resolved: false,
                                    updated_at: nextTs,
                                });
                            }
                        }

                        const ops = [];
                        if (rowsToUpsert.length > 0) {
                            ops.push(fetch(
                                `${SUPABASE_URL}/rest/v1/exercise_feedback?on_conflict=client_id,feedback_key`,
                                {
                                    method: 'POST',
                                    headers: buildSupabaseHeaders(SERVICE_KEY, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
                                    body: JSON.stringify(rowsToUpsert),
                                }
                            ));
                        }

                        const idsToDelete = (Array.isArray(existingRows) ? existingRows : [])
                            .filter(r => !incomingKeys.has(r.feedback_key))
                            .map(r => r.id);
                        if (idsToDelete.length > 0) {
                            ops.push(fetch(
                                `${SUPABASE_URL}/rest/v1/exercise_feedback?id=in.(${idsToDelete.join(',')})&client_id=eq.${encodeURIComponent(client.id)}`,
                                { method: 'DELETE', headers: buildSupabaseHeaders(SERVICE_KEY, { Prefer: 'return=minimal' }) }
                            ));
                        }

                        if (ops.length > 0) await Promise.all(ops);
                    }
                } catch (fbErr) {
                    console.error('Errore sync exercise_feedback:', fbErr);
                }
            }

            return res.status(200).json({ ok: true });
        }
    } catch (err) {
        console.error('Errore interno /api/sync:', err);
        return res.status(500).json({ error: 'Errore interno sync' });
    }
};