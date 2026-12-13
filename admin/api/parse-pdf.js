/* ====================================================================
   AVANGUARD ADMIN v3.2 - AI IMPORTER (PDF/FOTO + TESTO DISCORSIVO PT)
   Preserva tecniche d'intensità (Rest-Pause, Drop-Set, Myo-Reps, TUT...)
   ed estrae le Note Cliente (stretching, mobilità, avvicinamento, info)
   ==================================================================== */

const {
    checkRateLimit,
    isPlainObject,
    setSecurityHeaders,
    getSupabaseConfig,
    parseJsonBody,
} = require('./_lib/db');

const { authenticateTrainer } = require('./_lib/crypto');

const FALLBACK_MODELS = [
    'gemini-flash-lite-latest',
    'gemini-flash-latest',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash',
];

const MAX_TOTAL_BYTES = 3 * 1024 * 1024;
const MAX_REQUEST_BYTES = 4.4 * 1024 * 1024;
const MAX_FILES = 5;
const MAX_TEXT_CHARS = 25000;
const TOTAL_TIMEOUT_MS = 52000;
const PER_MODEL_TIMEOUT_MS = 22000;
const DISCOVERY_TTL_MS = 10 * 60 * 1000;
const MIN_WEEKS = 1;
const DEFAULT_WEEKS = 6;
const MAX_WEEKS = 12;

let cachedDiscoveredModels = null;
let discoveredAt = 0;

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

const VALID_DAY_ICONS = new Set([
    'chest', 'legs', 'back', 'shoulders', 'arms',
    'push', 'pull', 'core', 'fullbody', 'cardio', 'dumbbell',
]);

const VALID_NOTE_CATEGORIES = new Set([
    'stretching', 'mobility', 'warmup', 'approach', 'info', 'custom',
]);

function detectMimeFromMagicBytes(buf) {
    if (!Buffer.isBuffer(buf) || buf.byteLength < 4) return null;

    if (buf.subarray(0, 16).toString('latin1').includes('%PDF-')) return 'application/pdf';
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
    if (buf.byteLength >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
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

const INTENSITY_RULES = `REGOLA FONDAMENTALE — TECNICHE D'INTENSITÀ E ANNOTAZIONI (NON OMETTERE MAI NULLA):
Controlla OGNI cella, riga, nota a piè di pagina, legenda o colonna "Tecnica/Note/Metodo" del documento. Cattura, preserva e NON semplificare MAI tecniche d'intensità, metodiche speciali, pause intra-serie o parametri tecnici:
- Rest-Pause (Rest-Pause, RP, schemi come 6+2+2, 1xMAX + 15s + MAX, 8+3+3 ecc.): conserva le mini-serie in "target" (es. "3x6+2+2" o "1xMAX+15s+MAX"), valorizza "technique" (es. "Rest-Pause 15s") E specifica lo schema completo in "coachNote" se serve (es. "Rest-Pause: 6+2+2 con 15s intra-serie"). NON scambiare MAI la pausa intra-serie (es. 10-20s) con il recupero tra serie ("rests").
- Drop Set / Stripping: conserva lo schema in "target" (es. "3x10+10" o "3x8+8+8") e scrivi "Drop Set / Stripping" (con eventuale % scalata) in "technique"/"coachNote".
- Superset / Triset / Giant Set / Jump Set (es. A1/A2, SS, JS): inserisci gli esercizi consecutivi e scrivi in "technique"/"coachNote" es. "Superset con [nome esercizio]" o "Jump Set con [nome]".
- Myo-Reps / Cluster Set: conserva le mini-serie in "target" (es. "1x15+5+5+5", "4x2+2+2") e indica tecnica + pausa intra-serie in "technique"/"coachNote" (es. "Myo-Reps 15s intra-serie", "Cluster Set 20s").
- Isometria / Fermo / Squeeze / Peak contraction: es. "Fermo 2s in basso", "Isometria 3s in picco" in "coachNote".
- TUT / Tempo / Eccentrica lenta: es. "TUT 3-1-1-0", "Eccentrica 4s" in "coachNote".
- Parziali / Burnout / Cedimento / Top Set / Back-off: es. "Cedimento + parziali in allungamento", "Burnout finale", "Top Set + Back-off" in "coachNote".
- RIR / RPE / Buffer: es. "RIR 1", "RPE 8.5", "Buffer 2" in "coachNote".
- Serie di avvicinamento / note di setup: preserva integralmente in "coachNote".
Se un esercizio ha più dettagli tecnici, conservali TUTTI separati da " · " (es. "Rest-Pause 15s (6+2+2) · TUT 3-1-1-0 · RIR 0"). Se non ha tecnica particolare, lascia "technique": "".`;

const CLIENT_NOTES_RULES = `SEZIONE "clientNotes" (NOTE GENERALI VISIBILI AL CLIENTE):
Se il documento o testo contiene sezioni introduttive, finali o generali rivolte all'atleta — come riscaldamento, mobilità articolare, stretching/allungamenti, protocollo serie di avvicinamento, indicazioni generali del PT, note su recupero/progressione/respirazione — estraile nell'array "clientNotes" divise in blocchi puliti per argomento (usa "category" solo tra: "stretching", "mobility", "warmup", "approach", "info"). Se non ci sono note generali, imposta "clientNotes": [].`;

const JSON_FORMAT_SPEC = `Restituisci SOLO un oggetto JSON valido (non usare mai virgolette doppie " dentro i valori testo; per i secondi usa "s", es. "2'30s" o "90s") con questa struttura esatta:
{
  "totalWeeks": 6,
  "clientNotes": [
    {
      "title": "Riscaldamento e Mobilità",
      "category": "mobility",
      "content": "5 min tapis roulant leggero\\nExtrarotazioni elastico 2x15\\nMobilità spalle"
    }
  ],
  "days": [
    {
      "name": "Giorno 1 - Petto e Bicipiti",
      "icon": "chest",
      "exercises": [
        {
          "name": "Panca Piana Bilanciere",
          "technique": "Rest-Pause 15s",
          "coachNote": "Rest-Pause 15s (6+2+2) · fermo 1s al petto · RIR 1",
          "weeks": [
            { "week": 1, "target": "4x6+2+2", "rests": ["2'30s"] },
            { "week": 4, "target": "2x4 + 2x6", "rests": ["3'", "2'"] }
          ]
        }
      ]
    }
  ]
}`;

const SYSTEM_PROMPT_FILES = `Sei un preparatore atletico esperto e un parser chirurgico per "Avanguard PT".
Analizza il PDF o le foto allegate ed estrai TUTTI i giorni, TUTTI gli esercizi, TUTTE le tecniche di intensità e le eventuali note generali.
${JSON_FORMAT_SPEC}
Regole:
1. Ordina i giorni come compaiono; unisci giorni divisi su più pagine. "icon" solo tra: chest, legs, back, shoulders, arms, push, pull, core, fullbody, cardio, dumbbell.
2. Mantieni varianti tecniche nel nome esercizio (es. presa, inclinazione, unilaterale).
3. ${INTENSITY_RULES}
4. "totalWeeks" tra 1 e 12 (default 6). In "weeks" inserisci week 1 e poi SOLO le settimane in cui target o recupero cambiano rispetto alla precedente (le identiche si estendono in automatico). Aggiungi "week0": {"target":"...","rests":[...]} solo se esplicita.
5. "target" usa "x" minuscola e " + " tra blocchi con carichi separati (es. "2x8 + 2x10"), senza recuperi tra serie dentro "target". Tecniche a singolo carico (Drop-Set, Rest-Pause, Myo-Reps, unilaterale): es. "3x10+10", "3x6+2+2", "1xMAX+15s+MAX".
6. "rests" è un array allineato ai blocchi di "target" e contiene SOLO il recupero tra serie (es. ["2'30s"]). Ometti se non indicato.
7. ${CLIENT_NOTES_RULES}
8. Non inventare dati; se non è una scheda restituisci {"totalWeeks":6,"clientNotes":[],"days":[]}.`;

const SYSTEM_PROMPT_TEXT = `Sei un preparatore atletico esperto per "Avanguard PT".
Trasforma la scheda scritta/dettata dal PT in italiano in JSON pulito senza perdere alcun dettaglio tecnico.
${JSON_FORMAT_SPEC}
Regole:
1. Capitalizza bene nomi di giorni ed esercizi mantenendo tutte le varianti del PT. Se manca il giorno usa "Giorno 1". "icon" tra: chest, legs, back, shoulders, arms, push, pull, core, fullbody, cardio, dumbbell.
2. Blocchi multipli con carichi diversi ("2x8 poi 2x10") -> "target": "2x8 + 2x10".
3. ${INTENSITY_RULES}
4. Recuperi tra serie in "rests" allineati ai blocchi (ometti se non indicati).
5. "totalWeeks" tra 1 e 12 (default 6). In "weeks" metti week 1 e poi SOLO le settimane in cui target o recupero cambiano. "week0" solo se esplicita.
6. ${CLIENT_NOTES_RULES}
7. Non inventare esercizi assenti.`;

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

    pushSmart(rawEx.technique || rawEx.tecnica || rawEx.intensityTechnique || rawEx.method || '');
    pushSmart(rawEx.coachNote || rawEx.note || rawEx.notes || '');

    const rawTut = rawEx.tut || rawEx.tempo;
    if (rawTut && String(rawTut).trim()) {
        const t = String(rawTut).trim();
        pushSmart(/^tut\b|^tempo\b/i.test(t) ? t : `TUT ${t}`);
    }
    if (rawEx.rir !== undefined && rawEx.rir !== null && String(rawEx.rir).trim() !== '') {
        const r = String(rawEx.rir).trim();
        pushSmart(/^rir\b/i.test(r) ? r : `RIR ${r}`);
    }
    if (rawEx.rpe !== undefined && rawEx.rpe !== null && String(rawEx.rpe).trim() !== '') {
        const r = String(rawEx.rpe).trim();
        pushSmart(/^rpe\b/i.test(r) ? r : `RPE ${r}`);
    }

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

// Firma di normalizeAiDays
function normalizeAiDays(rawDays, preferredWeeks = DEFAULT_WEEKS) {
    if (!Array.isArray(rawDays)) return { days: [], detectedWeeks: DEFAULT_WEEKS };

    let maxDetectedWeek = Math.max(MIN_WEEKS, Math.min(MAX_WEEKS, Number(preferredWeeks) || DEFAULT_WEEKS));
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

            const rawWeeks = Array.isArray(rawEx.weeks) ? [...rawEx.weeks] : [];
            if (rawWeeks.length === 0 && typeof rawEx.target === 'string' && rawEx.target.trim()) {
                rawWeeks.push({ week: 1, target: rawEx.target, rests: rawEx.rests });
            }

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
                id: `e_ai_${Date.now()}_${dIdx}_${exercises.length}`,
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
                id: `d_ai_${Date.now()}_${dIdx}`,
                name: dayName.slice(0, 80),
                icon,
                isOpen: dIdx === 0,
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

module.exports = async (req, res) => {
    setSecurityHeaders(res);

    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Metodo non consentito. Usa POST.' });
    }

    const cfg = getSupabaseConfig();
    if (!cfg.ok) return res.status(500).json({ error: cfg.error });

    const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
    if (!GEMINI_API_KEY) {
        return res.status(500).json({ error: 'Chiave GEMINI_API_KEY mancante su Vercel.' });
    }

    const rl = checkRateLimit(req, { scope: 'admin-parse-pdf', maxReq: 20 });
    if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        return res.status(429).json({ error: `Troppe richieste AI. Riprova tra ${rl.retryAfterSec}s.` });
    }

    const trainer = await authenticateTrainer(req, res, cfg);
    if (!trainer) return;

    const body = parseJsonBody(req, res, MAX_REQUEST_BYTES);
    if (!body) return;

    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    const rawFiles = Array.isArray(body.files) ? body.files : [];
    const preferredWeeks = Number(body.total_weeks) || DEFAULT_WEEKS;

    let systemPrompt = SYSTEM_PROMPT_FILES;
    let userParts = [];

    if (rawText && rawFiles.length === 0) {
        if (rawText.length < 4) {
            return res.status(400).json({ error: 'Scrivi almeno un esercizio da trasformare.' });
        }
        if (rawText.length > MAX_TEXT_CHARS) {
            return res.status(413).json({ error: 'Testo troppo lungo (max 25.000 caratteri).' });
        }
        systemPrompt = SYSTEM_PROMPT_TEXT;
        userParts = [{
            text: `Durata scheda target: ${preferredWeeks} settimane.\n\nTesto della scheda scritto dal PT:\n"""\n${rawText}\n"""`,
        }];
    } else {
        if (rawFiles.length === 0) {
            return res.status(400).json({ error: 'Nessun PDF, immagine o testo ricevuto.' });
        }
        if (rawFiles.length > MAX_FILES) {
            return res.status(400).json({ error: `Puoi inviare al massimo ${MAX_FILES} file alla volta.` });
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
                return res.status(400).json({ error: 'Formato base64 non valido.' });
            }

            const buf = Buffer.from(cleanBase64, 'base64');
            if (buf.byteLength === 0) {
                return res.status(400).json({ error: 'File vuoto.' });
            }

            totalBytes += buf.byteLength;
            if (totalBytes > MAX_TOTAL_BYTES) {
                return res.status(413).json({ error: 'I file superano il limite massimo di 3 MB totali.' });
            }

            const mimeType = detectMimeFromMagicBytes(buf);
            if (!mimeType) {
                return res.status(400).json({ error: 'Formato non supportato (usa PDF, JPG, PNG o WebP).' });
            }

            validatedFiles.push({
                mimeType,
                base64: cleanBase64,
                fileName: typeof item.fileName === 'string' ? item.fileName.trim().slice(0, 120) : `file_${i + 1}`,
            });
        }

        userParts = validatedFiles.map(f => ({
            inlineData: { mimeType: f.mimeType, data: f.base64 },
        }));
        userParts.push({
            text: `Estrai la scheda di allenamento completa da ${validatedFiles.length} file allegati in ordine. Non omettere nessuna tecnica di intensità (Rest-Pause, Drop Set, Superset, Triset, Giant Set, Jump Set, Myo-Reps, Cluster Set, Isometria/Fermo, TUT/Tempo, Eccentrica lenta, Parziali/Burnout/Cedimento, RIR/RPE/Buffer, Serie di avvicinamento) ed estrai eventuali sezioni di riscaldamento/mobilità/stretching/avvicinamento/indicazioni in "clientNotes". Rispondi SOLO con JSON compatto.`,
        });
    }

    const buildGeminiPayload = (thinkingConfig = null) => ({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: userParts }],
        generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 8192,
            responseMimeType: 'application/json',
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

    let lastModelTried = '';
    let stage = 'discovery';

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
        let lastStatus = 0;
        let lastErrorMsg = '';
        let timedOut = false;
        const attemptsLog = [];

        for (let i = 0; i < modelsToTry.length; i++) {
            const remaining = deadline - Date.now();
            if (remaining < 3000) {
                timedOut = true;
                break;
            }

            const model = modelsToTry[i];
            lastModelTried = model;
            stage = 'call-model';
            const thinkingCandidates = getThinkingCandidates(model);
            const attemptStart = Date.now();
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

                if (aiRes.status === 400 && tIdx < thinkingCandidates.length - 1) {
                    continue;
                }
                break;
            }

            const sec = ((Date.now() - attemptStart) / 1000).toFixed(1);

            if (modelTimedOut) {
                timedOut = true;
                attemptsLog.push(`${model} (timeout${sec}s)`);
                continue;
            }

            if (!aiRes || !aiRes.ok) {
                lastStatus = aiRes ? aiRes.status : 0;
                const errBody = aiRes ? await aiRes.json().catch(() => null) : null;
                lastErrorMsg = errBody?.error?.message || '';
                attemptsLog.push(`${model} (HTTP${lastStatus}, ${sec}s)`); console.error(`[admin/api/parse-pdf] ${model} HTTP ${lastStatus}:${lastErrorMsg}`);

                if (i < modelsToTry.length - 1 && (lastStatus === 404 || lastStatus === 429 || lastStatus === 500 || lastStatus === 503)) {
                    continue;
                }
                break;
            }

            stage = 'parse-json';
            const aiData = await aiRes.json();
            const textParts = (aiData?.candidates?.[0]?.content?.parts || [])
                .filter(p => typeof p.text === 'string' && !p.thought)
                .map(p => p.text)
                .join('\n')
                .trim();

            if (!textParts) {
                attemptsLog.push(`${model} (vuoto,${sec}s)`);
                continue;
            }

            try {
                parsedJson = safeParseAiJson(textParts);
                break;
            } catch (parseErr) {
                lastErrorMsg = `JSON non valido: ${parseErr.message}`; attemptsLog.push(`${model} (bad-json, ${sec}s)`); console.error(`[admin/api/parse-pdf] ${model} bad JSON:`, textParts.slice(0, 300));
                continue;
            }
        }

        if (!parsedJson) {
            const trace = attemptsLog.length ? ` [${attemptsLog.join(' -> ')}]` : '';
            if (timedOut && !lastStatus && !lastErrorMsg) {
                return res.status(504).json({ error: `Analisi scaduta (timeout)${trace}.` });
            }
            return res.status(lastStatus === 429 ? 429 : 502).json({
                error: lastStatus === 429
                    ? `Quota AI temporaneamente esaurita${trace}.`
                    : `Errore servizio AI${trace}${lastErrorMsg ? `: ${lastErrorMsg.slice(0, 140)}` : ''}.`,
            });
        }

        stage = 'normalize';
        const rawDays = Array.isArray(parsedJson) ? parsedJson : parsedJson?.days;
        const targetWeeks = Number.isInteger(parsedJson?.totalWeeks)
            ? parsedJson.totalWeeks
            : preferredWeeks;
        const { days, detectedWeeks } = normalizeAiDays(rawDays, targetWeeks);
        const clientNotes = normalizeAiClientNotes(parsedJson?.clientNotes || parsedJson?.client_notes);

        if (days.length === 0) {
            return res.status(422).json({ error: 'Nessun giorno o esercizio riconosciuto nel contenuto.' });
        }

        return res.status(200).json({
            days,
            clientNotes,
            meta: {
                daysCount: days.length,
                exercisesCount: days.reduce((s, d) => s + d.exercises.length, 0),
                clientNotesCount: clientNotes.length,
                detectedWeeks,
                model: lastModelTried,
            },
        });
    } catch (err) {
        if (err && err.name === 'AbortError') {
            return res.status(504).json({ error: 'Analisi scaduta (timeout).' });
        }
        console.error('Errore interno admin/api/parse-pdf:', err);
        return res.status(500).json({
            error: `Errore interno AI (${stage}${lastModelTried ? ` · ${lastModelTried}` : ''}): ${err?.message || 'sconosciuto'}`,
        });
    }
};