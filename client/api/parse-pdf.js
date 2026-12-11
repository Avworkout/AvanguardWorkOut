/* ====================================================================
   AVANGUARD WORKOUT v3.2 - AI PDF & PHOTO WORKOUT IMPORTER (Client)
   Zero dipendenze npm, native Node fetch, tecniche d'intensità + clientNotes
   ==================================================================== */

const FALLBACK_MODELS = [
    'gemini-flash-lite-latest',
    'gemini-flash-latest',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash',
];

const MAX_TOTAL_BYTES = 3 * 1024 * 1024;
const MAX_REQUEST_BYTES = 4.4 * 1024 * 1024;
const MAX_FILES = 5;
const TOTAL_TIMEOUT_MS = 52000;
const PER_MODEL_TIMEOUT_MS = 22000;
const DISCOVERY_TTL_MS = 10 * 60 * 1000;
const MIN_WEEKS = 6;
const MAX_WEEKS = 9;

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQ = 12;
const RATE_MAX_BUCKETS = 1000;

const VALID_DAY_ICONS = new Set([
    'chest', 'legs', 'back', 'shoulders', 'arms',
    'push', 'pull', 'core', 'fullbody', 'cardio', 'dumbbell',
]);

const VALID_NOTE_CATEGORIES = new Set([
    'stretching', 'mobility', 'warmup', 'approach', 'info', 'custom',
]);

const rateBuckets = new Map();
let cachedDiscoveredModels = null;
let discoveredAt = 0;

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

function cleanModelId(raw) {
    return String(raw || '')
        .trim()
        .replace(/^["']|["']$/g, '')
        .replace(/^models\//i, '')
        .trim();
}

function scoreDiscoveredModel(id) {
    const lower = id.toLowerCase();
    const verMatch = lower.match(/^gemini-(\d+(?:\.\d+)?)/);
    const ver = verMatch ? parseFloat(verMatch[1]) : 1;
    let score = ver * 20;

    if (lower.includes('flash-lite')) score += 160;
    else if (lower.includes('flash')) score += 140;
    else if (lower.includes('pro')) score += 20;

    if (lower.includes('thinking')) score -= 90;
    if (lower.includes('preview')) score -= 12;
    if (lower.includes('exp')) score -= 40;
    if (lower.includes('latest')) score += 5;
    if (/-\d{2}-\d{4}$|-\d{3}$/.test(lower)) score -= 6;
    return score;
}

async function discoverAvailableModels(apiKey, timeoutMs = 5000) {
    if (cachedDiscoveredModels && (Date.now() - discoveredAt) < DISCOVERY_TTL_MS) {
        return cachedDiscoveredModels;
    }
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
            method: 'GET',
            headers: { 'x-goog-api-key': apiKey },
            signal: controller.signal,
        });
        if (!resp.ok) return [];
        const data = await resp.json();
        const list = Array.isArray(data?.models) ? data.models : [];

        const bannedRe = /(embedding|imagen|veo|tts|audio|live|native|robotics|computer-use|image|gemma|aqa|learnlm|deep-research|nano)/i;
        const candidates = list
            .filter(m =>
                typeof m?.name === 'string' &&
                Array.isArray(m.supportedGenerationMethods) &&
                m.supportedGenerationMethods.includes('generateContent')
            )
            .map(m => cleanModelId(m.name))
            .filter(id => /^gemini-/i.test(id) && !bannedRe.test(id))
            .sort((a, b) => scoreDiscoveredModel(b) - scoreDiscoveredModel(a));

        const unique = Array.from(new Set(candidates)).slice(0, 5);
        if (unique.length > 0) {
            cachedDiscoveredModels = unique;
            discoveredAt = Date.now();
        }
        return unique;
    } catch (_) {
        return [];
    } finally {
        clearTimeout(tid);
    }
}

function getThinkingCandidates(model) {
    if (/gemini-2\.5/i.test(model)) return [{ thinkingBudget: 0 }, null];
    return [{ thinkingLevel: 'minimal' }, { thinkingBudget: 0 }, null];
}

function detectMimeFromMagicBytes(buf) {
    if (!Buffer.isBuffer(buf) || buf.byteLength < 4) return null;

    if (buf.subarray(0, 16).toString('latin1').includes('%PDF-')) return 'application/pdf';
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
    if (
        buf.byteLength >= 8 &&
        buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47
    ) {
        return 'image/png';
    }
    if (
        buf.byteLength >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
        return 'image/webp';
    }
    return null;
}

function normalizeRestLabel(str) {
    return String(str || '')
        .trim()
        .replace(/[’‘]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/\s+/g, '');
}

function parseTargetBlocks(targetText) {
    if (!targetText) return ['3x10'];
    const rawParts = String(targetText).split('+').map(p => p.trim()).filter(Boolean);
    if (rawParts.length === 0) return [String(targetText)];

    const hasNxR = (s) => /\d\s*[x×]\s*(?:\d|max|amrap)/i.test(s);
    const blocks = [];
    let current = '';
    for (const part of rawParts) {
        if (current === '') {
            current = part;
        } else if (hasNxR(current) && hasNxR(part)) {
            blocks.push(current);
            current = part;
        } else {
            current = current + ' + ' + part;
        }
    }
    if (current !== '') blocks.push(current);
    return blocks.length > 0 ? blocks : [String(targetText)];
}

function isIntraSetPauseBlock(block) {
    return /\b(?:rp|rest[\s-]?pause|cluster|myo[\s-]?reps?)\b/i.test(block)
        || /\+\s*\d{1,2}\s*(?:s|sec|")\s*\+/i.test(block);
}

function parseTargetAndRests(rawTarget) {
    const rawBlocks = parseTargetBlocks(rawTarget || '3x10');
    const cleanBlocks = [];
    const rests = [];

    const parenRegex = /[\(\[]\s*(?:rec\.?\s*|recupero\s*|rest\s*|r\s*)?(\d+(?:[\.,]\d+)?\s*(?:'|’|m(?:in)?|s(?:ec)?|")(?:\s*\d+\s*(?:"|s(?:ec)?)?|\d{2})?|\d+:\d{2})\s*[\)\]]/i;
    const inlineRegex = /\b(?:rec\.?|recupero|rest)\s*:?\s*(\d+(?:[\.,]\d+)?\s*(?:'|’|m(?:in)?|s(?:ec)?|")(?:\s*\d+\s*(?:"|s(?:ec)?)?|\d{2})?|\d+:\d{2})/i;

    rawBlocks.forEach(block => {
        let b = block.trim();
        let rest = '';
        if (!isIntraSetPauseBlock(b)) {
            const mParen = b.match(parenRegex);
            if (mParen) {
                rest = normalizeRestLabel(mParen[1]);
                b = b.replace(mParen[0], '').trim();
            } else {
                const mInline = b.match(inlineRegex);
                if (mInline) {
                    rest = normalizeRestLabel(mInline[1]);
                    b = b.replace(mInline[0], '').trim();
                }
            }
        }
        cleanBlocks.push(b || block.trim());
        rests.push(rest);
    });

    return {
        cleanTarget: cleanBlocks.join(' + '),
        rests: rests.some(r => r !== '') ? rests : [],
    };
}

function normalizeRestsForTarget(targetStr, restsArr) {
    const parsed = parseTargetAndRests(targetStr || '3x10');
    const blockCount = Math.max(1, parseTargetBlocks(parsed.cleanTarget).length);
    const src = Array.isArray(restsArr) ? restsArr : [];
    const out = Array.from({ length: blockCount }, (_, i) =>
        normalizeRestLabel(src[i] || parsed.rests[i] || '')
    );
    return out.some(v => v !== '') ? out : [];
}

function detectDayIconFallback(name) {
    const s = String(name || '').toLowerCase();
    if (/petto|chest|panca/.test(s)) return 'chest';
    if (/gamb|leg|squat|glute|lower/.test(s)) return 'legs';
    if (/dors|schien|back|trazion/.test(s)) return 'back';
    if (/spall|deltoid|shoulder/.test(s)) return 'shoulders';
    if (/bracc|bicip|tricip|arm/.test(s)) return 'arms';
    if (/push|spint/.test(s)) return 'push';
    if (/pull|tirat/.test(s)) return 'pull';
    if (/addom|core|abs/.test(s)) return 'core';
    if (/cardio|corsa|hiit/.test(s)) return 'cardio';
    if (/full|total|upper/.test(s)) return 'fullbody';
    return 'dumbbell';
}

function detectNoteCategoryFallback(title, content) {
    const hay = `${title || ''} ${content || ''}`.toLowerCase();
    if (/stretch|allungament|defatic/.test(hay)) return 'stretching';
    if (/mobilit|articol|postur|decompression/.test(hay)) return 'mobility';
    if (/avvicinament|warm[\s-]?up\s+set|serie\s+di\s+avvic/.test(hay)) return 'approach';
    if (/riscaldament|attivazione|cardio\s+iniz/.test(hay)) return 'warmup';
    return 'info';
}

function hasWeeklyVariation(targets, rests) {
    if (!Array.isArray(targets) || targets.length < 2) return false;
    const baseT = String(targets[0] || '').trim();
    const baseR = JSON.stringify(rests?.[0] || []);
    for (let i = 1; i < targets.length; i++) {
        if (String(targets[i] || '').trim() !== baseT) return true;
        if (JSON.stringify(rests?.[i] || []) !== baseR) return true;
    }
    return false;
}

const SYSTEM_PROMPT = `Sei un preparatore atletico esperto e un parser chirurgico per l'app italiana "Avanguard Workout".
Analizza il documento PDF o le foto/screenshot della scheda di allenamento allegati ed estrai TUTTI i giorni, TUTTI gli esercizi, TUTTE le tecniche di intensità e le eventuali note generali rivolte all'atleta nel formato JSON richiesto.

REGOLE DI ESTRAZIONE:

1. GIORNI, ORDINE E ICONE:
- Identifica ogni seduta/giorno nell'ordine esatto del documento o delle immagini (es. "Giorno 1 - Petto e Bicipiti", "Seduta A", "Upper A", "Lower", "Push", "Lunedì", ecc.).
- Se un giorno continua su più pagine o tra una foto/screenshot e la successiva, UNISCI gli esercizi sotto lo stesso giorno senza duplicarlo.
- Se la scheda contiene una sola lista/tabella di esercizi senza intestazione del giorno, usa "Giorno 1".
- Ignora copertine, dati anagrafici, disclaimer legali, piani alimentari/macro, ed elementi estranei nelle foto/screenshot (barre di stato del telefono, orari, chat WhatsApp, sfondi).
- Scegli "icon" ESCLUSIVAMENTE tra:
  chest, legs, back, shoulders, arms, push, pull, core, fullbody, cardio, dumbbell.

2. NOMI ESERCIZI:
- Mantieni l'ordine esatto degli esercizi in ogni giorno.
- Rimuovi prefissi di numerazione superflui (es. "1.", "2)", "A1 -") ma CONSERVA tutte le varianti tecniche utili nel nome.

3. TECNICHE D'INTENSITÀ E ANNOTAZIONI (CRITICO — NON OMETTERE MAI NULLA):
Controlla ogni cella, colonna tecnica/metodo, legenda o nota a piè di pagina e preserva integralmente TUTTE le tecniche senza semplificarle:
- Rest-Pause (Rest-Pause, RP, schemi 6+2+2, 1xMAX + 15s + MAX, ecc.): mantieni mini-serie in "target" (es. "3x6+2+2" o "1xMAX+15s+MAX"), compila "technique" (es. "Rest-Pause 15s") e dettaglia in "coachNote" (es. "Rest-Pause: 6+2+2 con 15s intra-serie"). NON scambiare la pausa intra-serie per il recupero tra serie ("rests").
- Drop Set / Stripping: es. "3x10+10" in "target", "Drop Set / Stripping" (con eventuale % scalata) in "technique"/"coachNote".
- Superset / Triset / Giant Set / Jump Set (es. A1/A2, SS): inserisci gli esercizi consecutivi e scrivi in "technique"/"coachNote" es. "Superset con [nome altro esercizio]".
- Myo-Reps / Cluster Set: conserva mini-serie in "target" (es. "1x15+5+5+5", "4x2+2+2") e specifica tecnica + pausa intra-serie in "technique"/"coachNote".
- Isometria / Fermo / Squeeze: es. "Fermo 2s in basso", "Isometria 3s in picco" in "coachNote".
- TUT / Tempo / Eccentrica lenta: es. "TUT 3-1-1-0", "Eccentrica 4s" in "coachNote".
- Parziali / Burnout / Cedimento / Top Set / Back-off: preserva in "coachNote".
- RIR / RPE / Buffer: es. "RIR 1", "RPE 8.5", "Buffer 2" in "coachNote".
- Serie di avvicinamento / note di setup: preserva in "coachNote".
Unisci più annotazioni in "coachNote" con " · " (max 320 caratteri). Se assenti, lascia "".

4. PROGRESSIONI SETTIMANALI (S1–S9 e opzionale S0):
- Leggi eventuali tabelle/colonne per settimana (S1..S9, Sett 1..9, W1..W9).
- Se fino a 6 settimane (o nessuna variazione), restituisci 6 elementi in "weeks" (week: 1..6), propagando l'ultima settimana valida.
- Se 7, 8 o 9 settimane esplicite, restituisci tutte le settimane presenti fino a 9.
- Compila "week0" SOLO se compare esplicitamente una settimana 0 / Prova / Test / Intro; altrimenti week0: { "target": "", "rests": [] }.

5. FORMATO DI "target" E "rests":
- Usa sempre "x" minuscola (es. "4x6", "3x8-10", "3xMAX", "2x8 + 1xAMRAP").
- MULTI-BLOCCO con carichi separati: separa con " + " assicurandoti che OGNI blocco contenga "NxR" (es. "2x4 + 2x6").
- TECNICA A SINGOLO CARICO (unilaterale, Drop-Set, Rest-Pause, Myo-Reps): usa "3x10+10", "3x6+2+2", "1xMAX+15s+MAX".
- NON mettere MAI recuperi tra serie, RIR/RPE o testo descrittivo dentro "target".
- "rests" allineato 1-a-1 ai blocchi di "target", normalizzato per il timer ("2'30s", "2'", "90s", "60s").

6. NOTE GENERALI VISIBILI AL CLIENTE ("clientNotes"):
- Se il documento contiene sezioni introduttive/finali su riscaldamento, mobilità articolare, stretching/allungamenti, serie di avvicinamento o indicazioni generali del PT, estraile nell'array "clientNotes" divise per argomento con "category" tra: stretching, mobility, warmup, approach, info. Se assenti, restituisci "clientNotes": [].

7. FEDELTÀ ASSOLUTA:
- Non inventare mai dati assenti. Se non è una scheda riconoscibile, restituisci { "clientNotes": [], "days": [] }.`;

const RESPONSE_SCHEMA = {
    type: 'OBJECT',
    properties: {
        clientNotes: {
            type: 'ARRAY',
            items: {
                type: 'OBJECT',
                properties: {
                    title: { type: 'STRING' },
                    category: {
                        type: 'STRING',
                        enum: ['stretching', 'mobility', 'warmup', 'approach', 'info'],
                    },
                    content: { type: 'STRING' },
                },
                required: ['title', 'category', 'content'],
            },
        },
        days: {
            type: 'ARRAY',
            items: {
                type: 'OBJECT',
                properties: {
                    name: { type: 'STRING' },
                    icon: {
                        type: 'STRING',
                        enum: [
                            'chest', 'legs', 'back', 'shoulders', 'arms',
                            'push', 'pull', 'core', 'fullbody', 'cardio', 'dumbbell',
                        ],
                    },
                    exercises: {
                        type: 'ARRAY',
                        items: {
                            type: 'OBJECT',
                            properties: {
                                name: { type: 'STRING' },
                                technique: { type: 'STRING' },
                                coachNote: { type: 'STRING' },
                                week0: {
                                    type: 'OBJECT',
                                    properties: {
                                        target: { type: 'STRING' },
                                        rests: {
                                            type: 'ARRAY',
                                            items: { type: 'STRING' },
                                        },
                                    },
                                    required: ['target', 'rests'],
                                },
                                weeks: {
                                    type: 'ARRAY',
                                    items: {
                                        type: 'OBJECT',
                                        properties: {
                                            week: { type: 'INTEGER' },
                                            target: { type: 'STRING' },
                                            rests: {
                                                type: 'ARRAY',
                                                items: { type: 'STRING' },
                                            },
                                        },
                                        required: ['week', 'target', 'rests'],
                                    },
                                },
                            },
                            required: ['name', 'technique', 'coachNote', 'weeks'],
                        },
                    },
                },
                required: ['name', 'icon', 'exercises'],
            },
        },
    },
    required: ['clientNotes', 'days'],
};

function mergeCoachNoteWithTechnique(rawEx) {
    const parts = [];
    const pushSmart = (val) => {
        const s = String(val || '').trim();
        if (!s) return;
        const lower = s.toLowerCase();
        if (parts.some(p => p.toLowerCase().includes(lower))) return;
        const subIdx = parts.findIndex(p => lower.includes(p.toLowerCase()));
        if (subIdx !== -1) {
            parts[subIdx] = s;
        } else {
            parts.push(s);
        }
    };

    pushSmart(rawEx.technique || rawEx.tecnica || rawEx.intensityTechnique || '');
    pushSmart(rawEx.coachNote || rawEx.note || rawEx.notes || '');
    return parts.join(' · ').slice(0, 320);
}

function normalizeAiClientNotes(rawClientNotes) {
    if (!Array.isArray(rawClientNotes)) return [];
    const out = [];
    const now = Date.now();

    for (let i = 0; i < rawClientNotes.length && out.length < 25; i++) {
        const item = rawClientNotes[i];
        if (!isPlainObject(item)) continue;
        const title = String(item.title || '').trim().slice(0, 100);
        const content = String(item.content || '').trim().slice(0, 3000);
        if (!title && !content) continue;

        const rawCat = String(item.category || '').trim().toLowerCase();
        const category = VALID_NOTE_CATEGORIES.has(rawCat)
            ? rawCat
            : detectNoteCategoryFallback(title, content);

        out.push({
            id: `cn_ai_${now}_${out.length}`,
            title: title || 'Indicazioni generali',
            category,
            content,
        });
    }
    return out;
}

function normalizeAiDays(rawDays) {
    if (!Array.isArray(rawDays)) return { days: [], detectedWeeks: MIN_WEEKS };

    let maxDetectedWeek = MIN_WEEKS;
    for (const rawDay of rawDays) {
        if (!isPlainObject(rawDay) || !Array.isArray(rawDay.exercises)) continue;
        for (const rawEx of rawDay.exercises) {
            if (!isPlainObject(rawEx) || !Array.isArray(rawEx.weeks)) continue;
            rawEx.weeks.forEach((wkObj, idx) => {
                if (!isPlainObject(wkObj)) return;
                const wNum = Number.isInteger(wkObj.week) ? wkObj.week : (idx + 1);
                const rawTarget = String(wkObj.target || '').trim();
                if (rawTarget && wNum >= 1 && wNum <= MAX_WEEKS && wNum > maxDetectedWeek) {
                    maxDetectedWeek = wNum;
                }
            });
        }
    }

    const weekCount = Math.max(MIN_WEEKS, Math.min(MAX_WEEKS, maxDetectedWeek));
    const normalizedDays = [];

    for (let dIdx = 0; dIdx < rawDays.length; dIdx++) {
        const rawDay = rawDays[dIdx];
        if (!isPlainObject(rawDay)) continue;

        const dayName = String(rawDay.name || '').trim() || `Giorno ${dIdx + 1}`;
        const rawIcon = String(rawDay.icon || '').trim().toLowerCase();
        const icon = VALID_DAY_ICONS.has(rawIcon) ? rawIcon : detectDayIconFallback(dayName);

        const rawExercises = Array.isArray(rawDay.exercises) ? rawDay.exercises : [];
        const exercises = [];

        for (const rawEx of rawExercises) {
            if (!isPlainObject(rawEx)) continue;
            const exName = String(rawEx.name || '').trim();
            if (!exName) continue;

            const targets = Array(weekCount).fill(null);
            const restsPerWeek = Array(weekCount).fill(null);

            const rawWeeks = Array.isArray(rawEx.weeks) ? rawEx.weeks : [];
            rawWeeks.forEach((wkObj, idx) => {
                if (!isPlainObject(wkObj)) return;
                const wNum = Number.isInteger(wkObj.week) ? wkObj.week : (idx + 1);
                if (wNum < 1 || wNum > weekCount) return;

                const rawTarget = String(wkObj.target || '').trim();
                if (!rawTarget) return;

                const parsed = parseTargetAndRests(rawTarget);
                targets[wNum - 1] = parsed.cleanTarget;
                restsPerWeek[wNum - 1] = normalizeRestsForTarget(parsed.cleanTarget, wkObj.rests);
            });

            let week0Target = null;
            let week0Rests = null;
            if (isPlainObject(rawEx.week0)) {
                const w0Raw = String(rawEx.week0.target || '').trim();
                if (w0Raw) {
                    const parsed0 = parseTargetAndRests(w0Raw);
                    week0Target = parsed0.cleanTarget;
                    const r0 = normalizeRestsForTarget(parsed0.cleanTarget, rawEx.week0.rests);
                    if (r0.length > 0) week0Rests = r0;
                }
            }

            const firstDefinedIdx = targets.findIndex(t => t !== null);
            const fallbackTarget = firstDefinedIdx !== -1 ? targets[firstDefinedIdx] : (week0Target || '3x10');
            const fallbackRests = firstDefinedIdx !== -1 ? (restsPerWeek[firstDefinedIdx] || []) : (week0Rests || []);

            let lastTarget = fallbackTarget;
            let lastRests = [...fallbackRests];
            for (let i = 0; i < weekCount; i++) {
                if (targets[i] === null) {
                    targets[i] = lastTarget;
                    restsPerWeek[i] = [...lastRests];
                } else {
                    lastTarget = targets[i];
                    lastRests = [...(restsPerWeek[i] || [])];
                }
            }

            const firstRestSig = JSON.stringify(restsPerWeek[0]);
            const restsUniform = restsPerWeek.every(r => JSON.stringify(r) === firstRestSig) && !week0Rests;

            let rests = [];
            let restsByWeek = null;
            if (restsUniform) {
                rests = restsPerWeek[0];
            } else {
                const map = {};
                if (week0Rests && week0Rests.length > 0) map['0'] = week0Rests;
                for (let i = 0; i < weekCount; i++) {
                    if (restsPerWeek[i].length > 0) map[String(i + 1)] = restsPerWeek[i];
                }
                if (Object.keys(map).length > 0) restsByWeek = map;
            }

            const coachNote = mergeCoachNoteWithTechnique(rawEx);

            exercises.push({
                name: exName.slice(0, 120),
                target: targets[0],
                rests,
                progression: targets,
                restsByWeek,
                week0Target,
                hasWeeklyProg: hasWeeklyVariation(targets, restsPerWeek) || week0Target !== null,
                coachNote: coachNote || null,
            });
        }

        if (exercises.length > 0) {
            normalizedDays.push({
                name: dayName.slice(0, 80),
                icon,
                exercises,
            });
        }
    }

    return { days: normalizedDays, detectedWeeks: weekCount };
}

function safeParseAiJson(rawText) {
    const cleaned = String(rawText || '')
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
    try {
        return JSON.parse(cleaned);
    } catch (_) {
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start !== -1 && end > start) {
            return JSON.parse(cleaned.slice(start, end + 1));
        }
        throw new Error('JSON AI non valido.');
    }
}

async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Metodo non consentito. Usa POST.' });
    }

    const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
    if (!GEMINI_API_KEY) {
        return res.status(500).json({
            error: 'Chiave GEMINI_API_KEY mancante nelle variabili d\'ambiente di Vercel.',
        });
    }

    const ip = getClientIp(req);
    const rl = checkRateLimit(ip);
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({
            error: `Troppe richieste AI. Riprova tra ${rl.retryAfterSec} secondi.`,
        });
    }

    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
        return res.status(413).json({ error: 'File troppo grandi (limite massimo totale: 3 MB).' });
    }

    let body;
    if (typeof req.body === 'string') {
        if (Buffer.byteLength(req.body, 'utf8') > MAX_REQUEST_BYTES) {
            return res.status(413).json({ error: 'File troppo grandi (limite massimo totale: 3 MB).' });
        }
        try { body = JSON.parse(req.body); } catch (_) {
            return res.status(400).json({ error: 'Richiesta JSON non valida.' });
        }
    } else if (Buffer.isBuffer(req.body)) {
        if (req.body.byteLength > MAX_REQUEST_BYTES) {
            return res.status(413).json({ error: 'File troppo grandi (limite massimo totale: 3 MB).' });
        }
        try { body = JSON.parse(req.body.toString('utf8')); } catch (_) {
            return res.status(400).json({ error: 'Richiesta JSON non valida.' });
        }
    } else if (isPlainObject(req.body)) {
        body = req.body;
    } else {
        return res.status(400).json({ error: 'Payload mancante.' });
    }

    let rawFiles = [];
    if (Array.isArray(body.files) && body.files.length > 0) {
        rawFiles = body.files;
    } else if (typeof body.pdfBase64 === 'string' && body.pdfBase64.trim()) {
        rawFiles = [{
            base64: body.pdfBase64,
            fileName: typeof body.fileName === 'string' ? body.fileName : 'scheda.pdf',
        }];
    } else if (typeof body.fileBase64 === 'string' && body.fileBase64.trim()) {
        rawFiles = [{
            base64: body.fileBase64,
            fileName: typeof body.fileName === 'string' ? body.fileName : 'scheda',
        }];
    }

    if (rawFiles.length === 0) {
        return res.status(400).json({ error: 'Nessun PDF o immagine ricevuto.' });
    }
    if (rawFiles.length > MAX_FILES) {
        return res.status(400).json({ error: `Puoi inviare al massimo ${MAX_FILES} immagini alla volta.` });
    }

    const validatedFiles = [];
    let totalBytes = 0;

    for (let i = 0; i < rawFiles.length; i++) {
        const item = rawFiles[i];
        if (!isPlainObject(item) || typeof item.base64 !== 'string' || !item.base64.trim()) {
            return res.status(400).json({ error: 'Uno dei file caricati è vuoto o non valido.' });
        }

        const cleanBase64 = item.base64
            .trim()
            .replace(/^data:[a-z0-9.+/-]+;base64,/i, '')
            .replace(/\s+/g, '');

        if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
            return res.status(400).json({ error: 'Formato base64 del file non valido.' });
        }

        const buf = Buffer.from(cleanBase64, 'base64');
        if (buf.byteLength === 0) {
            return res.status(400).json({ error: 'Uno dei file caricati sembra vuoto.' });
        }

        totalBytes += buf.byteLength;
        if (totalBytes > MAX_TOTAL_BYTES) {
            return res.status(413).json({
                error: 'I file superano il limite massimo di 3 MB totali. Riduci il numero di foto o comprimi il PDF.',
            });
        }

        const detectedMime = detectMimeFromMagicBytes(buf);
        if (!detectedMime) {
            return res.status(400).json({
                error: 'Formato file non supportato. Carica un PDF o un\'immagine JPG, PNG o WebP.',
            });
        }

        const fileName = typeof item.fileName === 'string'
            ? item.fileName.trim().slice(0, 120)
            : (detectedMime === 'application/pdf' ? 'scheda.pdf' : `foto_${i + 1}.jpg`);

        validatedFiles.push({
            mimeType: detectedMime,
            base64: cleanBase64,
            fileName,
        });
    }

    const hasPdf = validatedFiles.some(f => f.mimeType === 'application/pdf');
    const sourcePrompt = hasPdf
        ? `Estrai la scheda di allenamento completa dal PDF "${validatedFiles[0].fileName}".`
        : (validatedFiles.length === 1
            ? `Estrai la scheda di allenamento completa dalla foto/screenshot "${validatedFiles[0].fileName}".`
            : `Estrai la scheda di allenamento completa dalle ${validatedFiles.length} foto/screenshot allegate in ordine di pagina.`);

    const userParts = validatedFiles.map(f => ({
        inlineData: { mimeType: f.mimeType, data: f.base64 },
    }));

    userParts.push({
        text: `${sourcePrompt} Non omettere nessuna tecnica di intensità (Rest-Pause, Drop Set, Superset, Myo-Reps, Cluster Set, Isometria/Fermo, TUT/Tempo, Eccentrica lenta, Parziali/Burnout/Cedimento, RIR/RPE/Buffer, Serie di avvicinamento) ed estrai eventuali sezioni di riscaldamento/mobilità/stretching/indicazioni in "clientNotes".`,
    });

    const buildGeminiPayload = (thinkingConfig = null) => ({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: userParts }],
        generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 8192,
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
            ...(thinkingConfig ? { thinkingConfig } : {}),
        },
    });

    const callGeminiModel = async (model, thinkingConfig, timeoutMs) => {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const url = 'https://generativelanguage.googleapis.com/v1beta/models/'
                + encodeURIComponent(model)
                + ':generateContent';
            return await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': GEMINI_API_KEY,
                },
                body: JSON.stringify(buildGeminiPayload(thinkingConfig)),
                signal: controller.signal,
            });
        } finally {
            clearTimeout(tid);
        }
    };

    try {
        const deadline = Date.now() + TOTAL_TIMEOUT_MS;
        const envModel = cleanModelId(process.env.GEMINI_MODEL);
        const discovered = await discoverAvailableModels(GEMINI_API_KEY, 5000);
        const modelsToTry = Array.from(new Set([
            envModel,
            ...discovered,
            ...FALLBACK_MODELS,
        ].filter(Boolean))).slice(0, 4);

        let parsedJson = null;
        let usedModel = '';
        let lastErrStatus = 0;
        let lastErrMsg = '';
        let timedOut = false;

        for (let i = 0; i < modelsToTry.length; i++) {
            const remaining = deadline - Date.now();
            if (remaining < 3000) {
                timedOut = true;
                break;
            }

            const model = modelsToTry[i];
            usedModel = model;
            const thinkingCandidates = getThinkingCandidates(model);
            let aiRes = null;
            let modelTimedOut = false;

            for (let tIdx = 0; tIdx < thinkingCandidates.length; tIdx++) {
                const rem = deadline - Date.now();
                const attemptMs = Math.min(PER_MODEL_TIMEOUT_MS, rem);
                if (attemptMs < 3000) {
                    modelTimedOut = true;
                    break;
                }
                try {
                    aiRes = await callGeminiModel(model, thinkingCandidates[tIdx], attemptMs);
                } catch (fetchErr) {
                    if (fetchErr && fetchErr.name === 'AbortError') {
                        modelTimedOut = true;
                        aiRes = null;
                        break;
                    }
                    throw fetchErr;
                }
                if (aiRes.status === 400 && tIdx < thinkingCandidates.length - 1) continue;
                break;
            }

            if (modelTimedOut) {
                timedOut = true;
                continue;
            }

            if (!aiRes || !aiRes.ok) {
                lastErrStatus = aiRes ? aiRes.status : 0;
                const errObj = aiRes ? await aiRes.json().catch(() => null) : null;
                lastErrMsg = errObj?.error?.message || '';
                console.error(`[client/api/parse-pdf] ${model} HTTP ${lastErrStatus}:`, lastErrMsg.slice(0, 300));
                if (
                    i < modelsToTry.length - 1 &&
                    (lastErrStatus === 404 || lastErrStatus === 429 || lastErrStatus === 500 || lastErrStatus === 503)
                ) {
                    continue;
                }
                break;
            }

            const aiData = await aiRes.json();
            const textParts = (aiData?.candidates?.[0]?.content?.parts || [])
                .filter(p => typeof p.text === 'string' && !p.thought)
                .map(p => p.text)
                .join('\n')
                .trim();

            if (!textParts) continue;

            try {
                parsedJson = safeParseAiJson(textParts);
                break;
            } catch (parseErr) {
                lastErrMsg = parseErr.message;
                console.error(`[client/api/parse-pdf] ${model} bad JSON:`, textParts.slice(0, 300));
                continue;
            }
        }

        if (!parsedJson) {
            if (timedOut && !lastErrStatus) {
                return res.status(504).json({
                    error: 'Analisi scaduta (timeout). Prova con un file più leggero o meno immagini.',
                });
            }
            if (lastErrStatus === 401 || lastErrStatus === 403) {
                return res.status(500).json({ error: 'Chiave GEMINI_API_KEY non valida o priva di permessi su Vercel.' });
            }
            if (lastErrStatus === 429) {
                return res.status(429).json({ error: 'Quota gratuita Gemini temporaneamente esaurita. Riprova tra un minuto.' });
            }
            return res.status(502).json({
                error: `Servizio AI temporaneamente non disponibile${lastErrMsg ? `: ${lastErrMsg.slice(0, 120)}` : '.'}`,
            });
        }

        const { days, detectedWeeks } = normalizeAiDays(parsedJson?.days);
        const clientNotes = normalizeAiClientNotes(parsedJson?.clientNotes || parsedJson?.client_notes);

        if (days.length === 0) {
            return res.status(422).json({
                error: 'Nessun giorno o esercizio di allenamento riconosciuto in questo file.',
            });
        }

        const totalExercises = days.reduce((acc, d) => acc + d.exercises.length, 0);
        return res.status(200).json({
            days,
            clientNotes,
            meta: {
                daysCount: days.length,
                exercisesCount: totalExercises,
                clientNotesCount: clientNotes.length,
                detectedWeeks,
                filesCount: validatedFiles.length,
                model: usedModel,
            },
        });
    } catch (err) {
        if (err && err.name === 'AbortError') {
            return res.status(504).json({
                error: 'Analisi scaduta (timeout). Prova con un file più leggero o meno immagini.',
            });
        }
        console.error('Errore interno client/api/parse-pdf:', err);
        const safeHint = String(err?.message || err?.name || 'errore sconosciuto')
            .replace(/AIza[0-9A-Za-z\-_]+/g, '[redacted]')
            .slice(0, 120);
        return res.status(500).json({
            error: `Errore interno durante l'analisi AI (${safeHint}).`,
        });
    }
}

module.exports = handler;
module.exports.config = {
    api: {
        bodyParser: {
            sizeLimit: '4.5mb',
        },
    },
};