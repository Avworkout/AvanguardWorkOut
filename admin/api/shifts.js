/* ====================================================================
   AVANGUARD ADMIN v3.2 - SUPERSHIFT TEMPLATES, ENTRIES, ROTATIONS & RANGE API
   ==================================================================== */

const {
    checkRateLimit,
    setSecurityHeaders,
    getSupabaseConfig,
    sbRequest,
    parseJsonBody,
    isValidIsoDate,
    addDaysIso,
} = require('./_lib/db');

const { isValidUuid, authenticateTrainer } = require('./_lib/crypto');

const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const VALID_PAY_TYPES = new Set(['hourly', 'fixed', 'none']);

function normalizeTime(val) {
    if (val === null || val === undefined || String(val).trim() === '') return null;
    const s = String(val).trim();
    const m = s.match(TIME_HHMM_RE);
    if (!m) return undefined;
    const sec = m[3] || '00';
    return `${m[1]}:${m[2]}:${sec}`;
}

function timeToMinutes(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return null;
    const m = timeStr.match(TIME_HHMM_RE);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
}

function computeEntryStats(entry, tpl) {
    const startStr = entry.custom_start || tpl?.start_time || null;
    const endStr = entry.custom_end || tpl?.end_time || null;
    const breakMins = Number(tpl?.break_minutes) || 0;

    const sMin = timeToMinutes(startStr);
    let eMin = timeToMinutes(endStr);

    let netMinutes = 0;
    if (sMin !== null && eMin !== null) {
        if (eMin <= sMin) eMin += 24 * 60;
        netMinutes = Math.max(0, (eMin - sMin) - breakMins);
    }

    const hours = Number((netMinutes / 60).toFixed(2));
    const payType = tpl?.pay_type || 'none';
    const payRate = Number(tpl?.pay_rate) || 0;

    let estimatedPay = 0;
    if (payType === 'hourly') {
        estimatedPay = Number((hours * payRate).toFixed(2));
    } else if (payType === 'fixed') {
        estimatedPay = Number(payRate.toFixed(2));
    }

    return {
        net_minutes: netMinutes,
        hours,
        estimated_pay: estimatedPay,
    };
}

function getMonthRange(monthStr) {
    const m = String(monthStr || '').match(/^(\d{4})-(0[1-9]|1[0-2])$/);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const from = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { from, to, year, month };
}

function resolveQueryRange(query) {
    const fromParam = typeof query?.from === 'string' ? query.from.trim() : '';
    const toParam = typeof query?.to === 'string' ? query.to.trim() : '';

    if (fromParam || toParam) {
        if (!isValidIsoDate(fromParam) || !isValidIsoDate(toParam) || fromParam > toParam) {
            return { error: 'Parametri from/to non validi (usa YYYY-MM-DD con from <= to).' };
        }
        return { range: { from: fromParam, to: toParam } };
    }

    const monthParam = typeof query?.month === 'string' ? query.month.trim() : '';
    if (monthParam) {
        const range = getMonthRange(monthParam);
        if (!range) return { error: 'Parametro month non valido (usa YYYY-MM).' };
        return { range };
    }

    return { range: null };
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

    const rl = checkRateLimit(req, { scope: 'shifts-api', maxReq: 150 });
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({ error: 'Troppe richieste. Riprova tra poco.' });
    }

    const trainer = await authenticateTrainer(req, res, cfg);
    if (!trainer) return;

    const tid = encodeURIComponent(trainer.id);

    try {
        // ---------- GET: templates + entries del range/mese + riepilogo ----------
        if (req.method === 'GET') {
            const { range, error: rangeErr } = resolveQueryRange(req.query);
            if (rangeErr) return res.status(400).json({ error: rangeErr });

            let entriesQuery = `shift_entries?trainer_id=eq.${tid}&select=id,trainer_id,template_id,shift_date,custom_start,custom_end,note,client_id,created_at&order=shift_date.asc,created_at.asc`;
            if (range) {
                entriesQuery += `&shift_date=gte.${range.from}&shift_date=lte.${range.to}`;
            }

            const [tplRes, entRes, plansRes] = await Promise.all([
                sbRequest(cfg, `shift_templates?trainer_id=eq.${tid}&select=id,trainer_id,label,color,start_time,end_time,break_minutes,pay_type,pay_rate,sort_order&order=sort_order.asc,label.asc`),
                sbRequest(cfg, entriesQuery),
                range
                    ? sbRequest(cfg, `workout_plans?trainer_id=eq.${tid}&is_active=eq.true&recontact_date=gte.${range.from}&recontact_date=lte.${range.to}&select=id,client_id,title,recontact_date`)
                    : Promise.resolve({ ok: true, data: [] }),
            ]);

            if (!tplRes.ok || !entRes.ok) {
                return res.status(502).json({ error: 'Errore caricamento calendario turni.' });
            }

            const templates = Array.isArray(tplRes.data) ? tplRes.data : [];
            const rawEntries = Array.isArray(entRes.data) ? entRes.data : [];
            const tplMap = new Map(templates.map(t => [t.id, t]));

            let totalMinutes = 0;
            let totalEstimatedPay = 0;
            const countsByTemplate = new Map(templates.map(t => [t.id, {
                template_id: t.id,
                label: t.label,
                color: t.color,
                count: 0,
                hours: 0,
                estimated_pay: 0,
            }]));

            const entries = rawEntries.map(e => {
                const tpl = tplMap.get(e.template_id) || null;
                const stats = computeEntryStats(e, tpl);
                totalMinutes += stats.net_minutes;
                totalEstimatedPay = Number((totalEstimatedPay + stats.estimated_pay).toFixed(2));

                if (countsByTemplate.has(e.template_id)) {
                    const bucket = countsByTemplate.get(e.template_id);
                    bucket.count += 1;
                    bucket.hours = Number((bucket.hours + stats.hours).toFixed(2));
                    bucket.estimated_pay = Number((bucket.estimated_pay + stats.estimated_pay).toFixed(2));
                }

                return {
                    ...e,
                    hours: stats.hours,
                    estimated_pay: stats.estimated_pay,
                };
            });

            return res.status(200).json({
                range: range ? { from: range.from, to: range.to } : null,
                templates,
                entries,
                recontact_markers: plansRes.ok && Array.isArray(plansRes.data) ? plansRes.data : [],
                summary: {
                    total_entries: entries.length,
                    total_minutes: totalMinutes,
                    total_hours: Number((totalMinutes / 60).toFixed(2)),
                    estimated_pay: totalEstimatedPay,
                    by_template: Array.from(countsByTemplate.values()),
                },
            });
        }

        // ---------- POST: crea template, piazza turno singolo oppure applica rotazione ----------
        if (req.method === 'POST') {
            const body = parseJsonBody(req, res, 64 * 1024);
            if (!body) return;

            const kind = (body.entity === 'template' || body.kind === 'template') ? 'template' : 'entry';

            if (kind === 'template') {
                const label = typeof body.label === 'string' ? body.label.trim().slice(0, 40) : '';
                if (!label) return res.status(400).json({ error: 'Nome turno obbligatorio.' });

                const color = (typeof body.color === 'string' && HEX_COLOR_RE.test(body.color.trim()))
                    ? body.color.trim()
                    : '#475569';

                const startTime = normalizeTime(body.start_time);
                const endTime = normalizeTime(body.end_time);
                if (startTime === undefined || endTime === undefined) {
                    return res.status(400).json({ error: 'Orario turno non valido (usa HH:MM).' });
                }

                const breakMins = Math.max(0, Math.min(480, parseInt(body.break_minutes, 10) || 0));
                const payType = VALID_PAY_TYPES.has(String(body.pay_type || '').toLowerCase())
                    ? String(body.pay_type).toLowerCase()
                    : 'none';
                const payRateRaw = Number(String(body.pay_rate ?? 0).replace(',', '.'));
                const payRate = (Number.isFinite(payRateRaw) && payRateRaw >= 0) ? Number(payRateRaw.toFixed(2)) : 0;
                const sortOrder = Math.max(0, Math.min(999, parseInt(body.sort_order, 10) || 0));

                const insRes = await sbRequest(cfg, 'shift_templates', {
                    method: 'POST',
                    prefer: 'return=representation',
                    body: {
                        trainer_id: trainer.id,
                        label,
                        color,
                        start_time: startTime,
                        end_time: endTime,
                        break_minutes: breakMins,
                        pay_type: payType,
                        pay_rate: payRate,
                        sort_order: sortOrder,
                    },
                });

                if (!insRes.ok || !Array.isArray(insRes.data) || !insRes.data[0]) {
                    return res.status(502).json({ error: 'Errore creazione template turno.' });
                }

                return res.status(201).json({ ok: true, template: insRes.data[0] });
            }

            if (body.action === 'rotate') {
                const startDate = typeof body.start_date === 'string' ? body.start_date.trim() : '';
                const weeksCount = Math.max(1, Math.min(12, parseInt(body.weeks, 10) || 1));
                const pattern = Array.isArray(body.pattern) ? body.pattern : [];

                if (!isValidIsoDate(startDate)) {
                    return res.status(400).json({ error: 'Data di inizio rotazione non valida.' });
                }
                if (pattern.length === 0 || pattern.length > 28) {
                    return res.status(400).json({ error: 'Pattern di rotazione non valido.' });
                }

                const tplRes = await sbRequest(cfg, `shift_templates?trainer_id=eq.${tid}&select=id,start_time,end_time,break_minutes,pay_type,pay_rate`);
                const tplList = Array.isArray(tplRes.data) ? tplRes.data : [];
                const tplMap = new Map(tplList.map(t => [t.id, t]));

                const rowsToInsert = [];
                const totalDays = weeksCount * 7;

                for (let offset = 0; offset < totalDays; offset++) {
                    const slot = pattern[offset % pattern.length];
                    if (!slot || !slot.template_id) continue;
                    const tplId = String(slot.template_id).trim();
                    if (!tplMap.has(tplId)) {
                        return res.status(400).json({ error: 'Uno dei template nella rotazione non è valido.' });
                    }
                    rowsToInsert.push({
                        trainer_id: trainer.id,
                        template_id: tplId,
                        shift_date: addDaysIso(startDate, offset),
                        note: typeof slot.note === 'string' ? slot.note.trim().slice(0, 240) : '',
                    });
                }

                if (rowsToInsert.length === 0) {
                    return res.status(400).json({ error: 'Nessun turno generato dalla rotazione.' });
                }

                const insRotRes = await sbRequest(cfg, 'shift_entries', {
                    method: 'POST',
                    prefer: 'return=representation',
                    body: rowsToInsert,
                });

                if (!insRotRes.ok) {
                    return res.status(502).json({ error: 'Errore inserimento rotazione turni.' });
                }

                const inserted = (Array.isArray(insRotRes.data) ? insRotRes.data : []).map(e => {
                    const stats = computeEntryStats(e, tplMap.get(e.template_id) || null);
                    return { ...e, hours: stats.hours, estimated_pay: stats.estimated_pay };
                });

                return res.status(201).json({
                    ok: true,
                    inserted_count: inserted.length || rowsToInsert.length,
                    entries: inserted,
                });
            }

            // Singolo turno su una data
            const templateId = typeof body.template_id === 'string' ? body.template_id.trim() : '';
            const shiftDate = typeof body.shift_date === 'string' ? body.shift_date.trim() : '';

            if (!isValidUuid(templateId)) {
                return res.status(400).json({ error: 'template_id obbligatorio e valido.' });
            }
            if (!isValidIsoDate(shiftDate)) {
                return res.status(400).json({ error: 'shift_date non valida (usa YYYY-MM-DD).' });
            }

            const tplCheck = await sbRequest(
                cfg,
                `shift_templates?id=eq.${encodeURIComponent(templateId)}&trainer_id=eq.${tid}&select=id,start_time,end_time,break_minutes,pay_type,pay_rate&limit=1`
            );
            if (!tplCheck.ok || !Array.isArray(tplCheck.data) || tplCheck.data.length === 0) {
                return res.status(404).json({ error: 'Template turno non trovato.' });
            }
            const tpl = tplCheck.data[0];

            const customStart = normalizeTime(body.custom_start);
            const customEnd = normalizeTime(body.custom_end);
            if (customStart === undefined || customEnd === undefined) {
                return res.status(400).json({ error: 'Orario personalizzato non valido.' });
            }

            const clientId = (typeof body.client_id === 'string' && isValidUuid(body.client_id.trim()))
                ? body.client_id.trim()
                : null;
            const note = typeof body.note === 'string' ? body.note.trim().slice(0, 240) : '';

            const insEntryRes = await sbRequest(cfg, 'shift_entries', {
                method: 'POST',
                prefer: 'return=representation',
                body: {
                    trainer_id: trainer.id,
                    template_id: templateId,
                    shift_date: shiftDate,
                    custom_start: customStart,
                    custom_end: customEnd,
                    note,
                    client_id: clientId,
                },
            });

            if (!insEntryRes.ok || !Array.isArray(insEntryRes.data) || !insEntryRes.data[0]) {
                return res.status(502).json({ error: 'Errore salvataggio turno.' });
            }

            const created = insEntryRes.data[0];
            const stats = computeEntryStats(created, tpl);
            return res.status(201).json({
                ok: true,
                entry: { ...created, hours: stats.hours, estimated_pay: stats.estimated_pay },
            });
        }

        // ---------- PATCH: aggiorna template o turno esistente ----------
        if (req.method === 'PATCH') {
            const body = parseJsonBody(req, res, 32 * 1024);
            if (!body) return;

            const id = typeof body.id === 'string' ? body.id.trim() : '';
            if (!isValidUuid(id)) {
                return res.status(400).json({ error: 'ID non valido.' });
            }

            const kind = (body.entity === 'template' || body.kind === 'template') ? 'template' : 'entry';

            if (kind === 'template') {
                const patchTpl = {};
                if (typeof body.label === 'string') {
                    const lbl = body.label.trim().slice(0, 40);
                    if (!lbl) return res.status(400).json({ error: 'Nome turno non valido.' });
                    patchTpl.label = lbl;
                }
                if (typeof body.color === 'string') {
                    if (!HEX_COLOR_RE.test(body.color.trim())) {
                        return res.status(400).json({ error: 'Colore HEX non valido.' });
                    }
                    patchTpl.color = body.color.trim();
                }
                if (body.start_time !== undefined) {
                    const st = normalizeTime(body.start_time);
                    if (st === undefined) return res.status(400).json({ error: 'Orario inizio non valido.' });
                    patchTpl.start_time = st;
                }
                if (body.end_time !== undefined) {
                    const et = normalizeTime(body.end_time);
                    if (et === undefined) return res.status(400).json({ error: 'Orario fine non valido.' });
                    patchTpl.end_time = et;
                }
                if (body.break_minutes !== undefined) {
                    patchTpl.break_minutes = Math.max(0, Math.min(480, parseInt(body.break_minutes, 10) || 0));
                }
                if (body.pay_type !== undefined) {
                    const pt = String(body.pay_type).toLowerCase();
                    if (!VALID_PAY_TYPES.has(pt)) return res.status(400).json({ error: 'Tipo compenso non valido.' });
                    patchTpl.pay_type = pt;
                }
                if (body.pay_rate !== undefined) {
                    const pr = Number(String(body.pay_rate).replace(',', '.'));
                    if (!Number.isFinite(pr) || pr < 0) return res.status(400).json({ error: 'Compenso non valido.' });
                    patchTpl.pay_rate = Number(pr.toFixed(2));
                }

                if (Object.keys(patchTpl).length === 0) {
                    return res.status(400).json({ error: 'Nessun campo da aggiornare.' });
                }

                const updTpl = await sbRequest(cfg, `shift_templates?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}`, {
                    method: 'PATCH',
                    prefer: 'return=representation',
                    body: patchTpl,
                });

                if (!updTpl.ok || !Array.isArray(updTpl.data) || !updTpl.data[0]) {
                    return res.status(404).json({ error: 'Template turno non trovato.' });
                }
                return res.status(200).json({ ok: true, template: updTpl.data[0] });
            }

            const patchEntry = {};
            let resolvedTpl = null;

            if (body.template_id !== undefined) {
                const nextTplId = typeof body.template_id === 'string' ? body.template_id.trim() : '';
                if (!isValidUuid(nextTplId)) {
                    return res.status(400).json({ error: 'template_id non valido.' });
                }
                const tplCheck = await sbRequest(
                    cfg,
                    `shift_templates?id=eq.${encodeURIComponent(nextTplId)}&trainer_id=eq.${tid}&select=id,start_time,end_time,break_minutes,pay_type,pay_rate&limit=1`
                );
                if (!tplCheck.ok || !Array.isArray(tplCheck.data) || !tplCheck.data[0]) {
                    return res.status(404).json({ error: 'Template turno non trovato.' });
                }
                resolvedTpl = tplCheck.data[0];
                patchEntry.template_id = nextTplId;
            }

            if (body.shift_date !== undefined) {
                if (!isValidIsoDate(String(body.shift_date).trim())) {
                    return res.status(400).json({ error: 'Data turno non valida.' });
                }
                patchEntry.shift_date = String(body.shift_date).trim();
            }
            if (body.custom_start !== undefined) {
                const cs = normalizeTime(body.custom_start);
                if (cs === undefined) return res.status(400).json({ error: 'Orario inizio non valido.' });
                patchEntry.custom_start = cs;
            }
            if (body.custom_end !== undefined) {
                const ce = normalizeTime(body.custom_end);
                if (ce === undefined) return res.status(400).json({ error: 'Orario fine non valido.' });
                patchEntry.custom_end = ce;
            }
            if (typeof body.note === 'string') {
                patchEntry.note = body.note.trim().slice(0, 240);
            }
            if (body.client_id !== undefined) {
                if (body.client_id === null || body.client_id === '') {
                    patchEntry.client_id = null;
                } else if (typeof body.client_id === 'string' && isValidUuid(body.client_id.trim())) {
                    patchEntry.client_id = body.client_id.trim();
                } else {
                    return res.status(400).json({ error: 'client_id non valido.' });
                }
            }

            if (Object.keys(patchEntry).length === 0) {
                return res.status(400).json({ error: 'Nessun campo da aggiornare.' });
            }

            const updEntry = await sbRequest(cfg, `shift_entries?id=eq.${encodeURIComponent(id)}&trainer_id=eq.${tid}`, {
                method: 'PATCH',
                prefer: 'return=representation',
                body: patchEntry,
            });

            if (!updEntry.ok || !Array.isArray(updEntry.data) || !updEntry.data[0]) {
                return res.status(404).json({ error: 'Turno non trovato.' });
            }

            const updated = updEntry.data[0];
            if (!resolvedTpl) {
                const tplLookup = await sbRequest(
                    cfg,
                    `shift_templates?id=eq.${encodeURIComponent(updated.template_id)}&trainer_id=eq.${tid}&select=id,start_time,end_time,break_minutes,pay_type,pay_rate&limit=1`
                );
                resolvedTpl = Array.isArray(tplLookup.data) ? tplLookup.data[0] : null;
            }
            const stats = computeEntryStats(updated, resolvedTpl);

            return res.status(200).json({
                ok: true,
                entry: { ...updated, hours: stats.hours, estimated_pay: stats.estimated_pay },
            });
        }

        // ---------- DELETE: rimuove turno o template ----------
        if (req.method === 'DELETE') {
            const queryId = typeof req.query?.id === 'string' ? req.query.id.trim() : '';
            const queryEntity = typeof req.query?.entity === 'string' ? req.query.entity.trim() : '';
            let body = null;

            if (!queryId) {
                body = parseJsonBody(req, res, 8 * 1024);
                if (!body) return;
            }

            const targetId = queryId || (typeof body?.id === 'string' ? body.id.trim() : '');
            const entity = (queryEntity || body?.entity || body?.kind) === 'template' ? 'template' : 'entry';

            if (!isValidUuid(targetId)) {
                return res.status(400).json({ error: 'ID non valido.' });
            }

            const table = entity === 'template' ? 'shift_templates' : 'shift_entries';
            const delRes = await sbRequest(cfg, `${table}?id=eq.${encodeURIComponent(targetId)}&trainer_id=eq.${tid}`, {
                method: 'DELETE',
                prefer: 'return=representation',
            });

            if (!delRes.ok) {
                return res.status(502).json({ error: 'Errore eliminazione.' });
            }
            if (!Array.isArray(delRes.data) || delRes.data.length === 0) {
                return res.status(404).json({ error: 'Elemento non trovato.' });
            }

            return res.status(200).json({ ok: true, deleted_id: targetId, entity });
        }
    } catch (err) {
        console.error('Errore interno /api/shifts:', err);
        return res.status(500).json({ error: 'Errore interno calendario turni.' });
    }
};