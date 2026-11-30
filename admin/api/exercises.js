/* ====================================================================
   AVANGUARD ADMIN v3.1 - CUSTOM EXERCISES API ("Aggiunto da [Nome PT]")
   Con JOIN sul nome del PT autore e controllo stretto di ownership
   ==================================================================== */

const {
    checkRateLimit,
    setSecurityHeaders,
    getSupabaseConfig,
    sbRequest,
    parseJsonBody,
} = require('./_lib/db');

const { isValidUuid, authenticateTrainer } = require('./_lib/crypto');

const MUSCLE_GROUPS = new Set([
    'chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms',
    'abs', 'quads', 'hamstrings', 'glutes', 'calves', 'traps',
]);

const DIFFICULTIES = new Set(['base', 'intermedio', 'avanzato']);

function sanitizeMuscle(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return MUSCLE_GROUPS.has(s) ? s : null;
}

function sanitizeSecondaryMuscles(rawList, primaryMuscle) {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set();
    for (const item of rawList) {
        const m = sanitizeMuscle(item);
        if (m && m !== primaryMuscle) seen.add(m);
        if (seen.size >= 6) break;
    }
    return Array.from(seen);
}

function sanitizeDifficulty(raw, fallback = 'intermedio') {
    const s = String(raw || '').trim().toLowerCase();
    return DIFFICULTIES.has(s) ? s : fallback;
}

function sanitizeVideoUrl(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim().slice(0, 300);
    if (!trimmed) return '';
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return parsed.toString();
        }
        return '';
    } catch (_) {
        return '';
    }
}

function extractTrainerName(row, fallbackTrainerName) {
    if (row.trainer_id === undefined) return fallbackTrainerName;
    const rel = row.trainers;
    if (Array.isArray(rel) && rel[0]?.name) return String(rel[0].name).trim();
    if (rel && typeof rel === 'object' && typeof rel.name === 'string' && rel.name.trim()) {
        return rel.name.trim();
    }
    return fallbackTrainerName;
}

function formatCustomExercise(row, currentTrainer) {
    const isOwner = row.trainer_id === currentTrainer.id;
    const authorName = isOwner
        ? currentTrainer.name
        : extractTrainerName(row, 'Personal Trainer');

    return {
        id: row.id,
        source: 'custom',
        trainer_id: row.trainer_id,
        created_by_name: authorName,
        added_by_label: `Aggiunto da ${authorName}`,
        is_owner: isOwner,
        muscle_group: row.muscle_group,
        secondary_muscles: Array.isArray(row.secondary_muscles) ? row.secondary_muscles : [],
        name: row.name,
        equipment: row.equipment || '',
        difficulty: row.difficulty || 'intermedio',
        description: row.description || '',
        cues: row.cues || '',
        video_url: row.video_url || '',
        is_shared: !!row.is_shared,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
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

    const rl = checkRateLimit(req, { scope: 'exercises-api', maxReq: 100 });
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({ error: 'Troppe richieste. Riprova tra poco.' });
    }

    const trainer = await authenticateTrainer(req, res, cfg);
    if (!trainer) return;

    const tid = encodeURIComponent(trainer.id);

    try {
        // ---------- GET: esercizi custom del PT + esercizi condivisi con JOIN nome PT ----------
        if (req.method === 'GET') {
            const muscleParam = typeof req.query?.muscle === 'string' ? req.query.muscle.trim().toLowerCase() : '';
            const qParam = typeof req.query?.q === 'string' ? req.query.q.trim().toLowerCase() : '';

            if (muscleParam && muscleParam !== 'all' && !MUSCLE_GROUPS.has(muscleParam)) {
                return res.status(400).json({ error: 'Gruppo muscolare non valido.' });
            }

            // Visibili al PT: propri (qualsiasi is_shared) oppure condivisi (is_shared=eq.true)
            let selectPath = `custom_exercises?or=(trainer_id.eq.${tid},is_shared.eq.true)&select=id,trainer_id,muscle_group,secondary_muscles,name,equipment,difficulty,description,cues,video_url,is_shared,created_at,updated_at,trainers!custom_exercises_trainer_id_fkey(name)&order=created_at.desc`;
            if (muscleParam && muscleParam !== 'all') {
                selectPath += `&muscle_group=eq.${encodeURIComponent(muscleParam)}`;
            }

            let dbRes = await sbRequest(cfg, selectPath);
            // Fallback se il nome del foreign key differisce
            if (!dbRes.ok) {
                let fallbackPath = `custom_exercises?or=(trainer_id.eq.${tid},is_shared.eq.true)&select=id,trainer_id,muscle_group,secondary_muscles,name,equipment,difficulty,description,cues,video_url,is_shared,created_at,updated_at,trainers(name)&order=created_at.desc`;
                if (muscleParam && muscleParam !== 'all') {
                    fallbackPath += `&muscle_group=eq.${encodeURIComponent(muscleParam)}`;
                }
                dbRes = await sbRequest(cfg, fallbackPath);
            }

            if (!dbRes.ok) {
                return res.status(502).json({ error: 'Errore caricamento esercizi personalizzati.' });
            }

            const rows = Array.isArray(dbRes.data) ? dbRes.data : [];
            const formatted = rows
                .map(r => formatCustomExercise(r, trainer))
                .filter(ex => {
                    if (!qParam) return true;
                    const hay = `${ex.name} ${ex.equipment} ${ex.description} ${ex.cues} ${ex.created_by_name}`.toLowerCase();
                    return hay.includes(qParam);
                });

            return res.status(200).json({ exercises: formatted });
        }

        // ---------- POST: crea nuovo esercizio custom per il PT autenticato ----------
        if (req.method === 'POST') {
            const body = parseJsonBody(req, res, 32 * 1024);
            if (!body) return;

            const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
            if (!name) {
                return res.status(400).json({ error: 'Il nome dell\'esercizio è obbligatorio.' });
            }

            const muscleGroup = sanitizeMuscle(body.muscle_group);
            if (!muscleGroup) {
                return res.status(400).json({ error: 'Seleziona un gruppo muscolare valido.' });
            }

            const secondaryMuscles = sanitizeSecondaryMuscles(body.secondary_muscles, muscleGroup);
            const equipment = typeof body.equipment === 'string' ? body.equipment.trim().slice(0, 80) : '';
            const difficulty = sanitizeDifficulty(body.difficulty, 'intermedio');
            const description = typeof body.description === 'string' ? body.description.trim().slice(0, 1500) : '';
            const cues = typeof body.cues === 'string' ? body.cues.trim().slice(0, 800) : '';
            const videoUrl = sanitizeVideoUrl(body.video_url);
            const isShared = body.is_shared === undefined ? true : !!body.is_shared;

            const insRes = await sbRequest(cfg, 'custom_exercises', {
                method: 'POST',
                prefer: 'return=representation',
                body: {
                    trainer_id: trainer.id,
                    muscle_group: muscleGroup,
                    secondary_muscles: secondaryMuscles,
                    name,
                    equipment,
                    difficulty,
                    description,
                    cues,
                    video_url: videoUrl,
                    is_shared: isShared,
                },
            });

            if (!insRes.ok || !Array.isArray(insRes.data) || !insRes.data[0]) {
                return res.status(502).json({ error: 'Errore salvataggio esercizio personalizzato.' });
            }

            const created = formatCustomExercise(insRes.data[0], trainer);
            return res.status(201).json({ ok: true, exercise: created });
        }

        // ---------- PATCH: modifica esercizio custom SOLO se trainer_id === trainer.id ----------
        if (req.method === 'PATCH') {
            const body = parseJsonBody(req, res, 32 * 1024);
            if (!body) return;

            const id = typeof body.id === 'string' ? body.id.trim() : '';
            if (!isValidUuid(id)) {
                return res.status(400).json({ error: 'ID esercizio non valido.' });
            }

            const ownerCheck = await sbRequest(
                cfg,
                `custom_exercises?id=eq.${encodeURIComponent(id)}&select=id,trainer_id,muscle_group&limit=1`
            );
            if (!ownerCheck.ok) {
                return res.status(502).json({ error: 'Errore verifica esercizio.' });
            }
            const existing = Array.isArray(ownerCheck.data) ? ownerCheck.data[0] : null;
            if (!existing) {
                return res.status(404).json({ error: 'Esercizio non trovato.' });
            }
            if (existing.trainer_id !== trainer.id) {
                return res.status(403).json({
                    error: 'Puoi modificare solo gli esercizi aggiunti dal tuo account PT.',
                });
            }

            const patchPayload = {};

            if (typeof body.name === 'string') {
                const n = body.name.trim().slice(0, 120);
                if (!n) return res.status(400).json({ error: 'Il nome esercizio non può essere vuoto.' });
                patchPayload.name = n;
            }

            let targetMuscle = existing.muscle_group;
            if (body.muscle_group !== undefined) {
                const m = sanitizeMuscle(body.muscle_group);
                if (!m) return res.status(400).json({ error: 'Gruppo muscolare non valido.' });
                patchPayload.muscle_group = m;
                targetMuscle = m;
            }

            if (body.secondary_muscles !== undefined) {
                patchPayload.secondary_muscles = sanitizeSecondaryMuscles(body.secondary_muscles, targetMuscle);
            }

            if (typeof body.equipment === 'string') {
                patchPayload.equipment = body.equipment.trim().slice(0, 80);
            }

            if (body.difficulty !== undefined) {
                patchPayload.difficulty = sanitizeDifficulty(body.difficulty);
            }

            if (typeof body.description === 'string') {
                patchPayload.description = body.description.trim().slice(0, 1500);
            }

            if (typeof body.cues === 'string') {
                patchPayload.cues = body.cues.trim().slice(0, 800);
            }

            if (body.video_url !== undefined) {
                patchPayload.video_url = sanitizeVideoUrl(body.video_url);
            }

            if (body.is_shared !== undefined) {
                patchPayload.is_shared = !!body.is_shared;
            }

            if (Object.keys(patchPayload).length === 0) {
                return res.status(400).json({ error: 'Nessun campo da aggiornare.' });
            }

            const updRes = await sbRequest(
                cfg,
                `custom_exercises?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}`,
                {
                    method: 'PATCH',
                    prefer: 'return=representation',
                    body: patchPayload,
                }
            );

            if (!updRes.ok || !Array.isArray(updRes.data) || !updRes.data[0]) {
                return res.status(502).json({ error: 'Errore aggiornamento esercizio.' });
            }

            return res.status(200).json({
                ok: true,
                exercise: formatCustomExercise(updRes.data[0], trainer),
            });
        }

        // ---------- DELETE: elimina esercizio custom SOLO se trainer_id === trainer.id ----------
        if (req.method === 'DELETE') {
            const queryId = typeof req.query?.id === 'string' ? req.query.id.trim() : '';
            let body = null;
            if (!queryId) {
                body = parseJsonBody(req, res, 8 * 1024);
                if (!body) return;
            }
            const targetId = queryId || (typeof body?.id === 'string' ? body.id.trim() : '');

            if (!isValidUuid(targetId)) {
                return res.status(400).json({ error: 'ID esercizio non valido.' });
            }

            const ownerCheck = await sbRequest(
                cfg,
                `custom_exercises?id=eq.${encodeURIComponent(targetId)}&select=id,trainer_id&limit=1`
            );
            if (!ownerCheck.ok) {
                return res.status(502).json({ error: 'Errore verifica esercizio.' });
            }
            const existing = Array.isArray(ownerCheck.data) ? ownerCheck.data[0] : null;
            if (!existing) {
                return res.status(404).json({ error: 'Esercizio non trovato.' });
            }
            if (existing.trainer_id !== trainer.id) {
                return res.status(403).json({
                    error: 'Puoi eliminare solo gli esercizi aggiunti dal tuo account PT.',
                });
            }

            const delRes = await sbRequest(
                cfg,
                `custom_exercises?id=eq.${encodeURIComponent(targetId)}&trainer_id=eq.${tid}`,
                {
                    method: 'DELETE',
                    prefer: 'return=representation',
                }
            );

            if (!delRes.ok) {
                return res.status(502).json({ error: 'Errore eliminazione esercizio.' });
            }

            return res.status(200).json({ ok: true, deleted_id: targetId });
        }
    } catch (err) {
        console.error('Errore interno /api/exercises:', err);
        return res.status(500).json({ error: 'Errore interno libreria esercizi.' });
    }
};