/* ====================================================================
   AVANGUARD PT v3.3 — MINI HEATMAP ANATOMICA VOLUME SETTIMANALE
   Calcola serie dirette (1x) + indirette (0.5x) per la settimana attiva
   ==================================================================== */

import { MUSCLE_META, MUSCLE_LABEL_MAP, escapeHtml } from './state.js';

const KEYWORD_RULES = [
    { re: /\b(panca|chest\s*press|pectoral|peck\s*deck|croci|fly|spinte.*(piana|inclinat|declinat|petto)|push[\s-]?up|piegamenti)\b/i, primary: 'chest', secondary: ['triceps', 'shoulders'] },
    { re: /\b(dip|parallele)\b/i, primary: 'chest', secondary: ['triceps', 'shoulders'] },
    { re: /\b(trazion|pull[\s-]?up|chin[\s-]?up|lat\s*machine|pulldown|pullover|remator|row|pulley|t[\s-]?bar)\b/i, primary: 'back', secondary: ['biceps', 'forearms'] },
    { re: /\b(military|lento\s*avanti|arnold|shoulder\s*press|alzate\s*(laterali|frontali|90)|lateral\s*raise|face\s*pull|rear\s*delt|reverse\s*peck|pike\s*push)\b/i, primary: 'shoulders', secondary: ['triceps', 'traps'] },
    { re: /\b(scrollat|shrug|tirate\s*al\s*mento|upright\s*row|y[\s-]?raise|rack\s*pull|farmer)\b/i, primary: 'traps', secondary: ['forearms', 'back'] },
    { re: /\b(hammer\s*curl|curl\s*invers|reverse\s*curl|wrist|avambracc|dead\s*hang|towel\s*hang|plate\s*pinch|pronazione)\b/i, primary: 'forearms', secondary: ['biceps'] },
    { re: /\b(curl|bicipit|preacher|scott|spider\s*curl|bayesian)\b/i, primary: 'biceps', secondary: ['forearms'] },
    { re: /\b(french\s*press|skull\s*crusher|pushdown|push\s*down|tricipit|katana|jm\s*press|diamond\s*push|estensioni\s*overhead)\b/i, primary: 'triceps', secondary: [] },
    { re: /\b(crunch|plank|leg\s*raise|knee\s*raise|ab\s*wheel|rollout|dead\s*bug|hollow|pallof|woodchop|russian\s*twist|suitcase|addom|core|obliqui)\b/i, primary: 'abs', secondary: [] },
    { re: /\b(squat|leg\s*press|leg\s*ext|affond|lunge|split\s*squat|sissy|quadricipit|hack|pendulum)\b/i, primary: 'quads', secondary: ['glutes'] },
    { re: /\b(stacco|rdl|sldl|deadlift|leg\s*curl|femorali|good\s*morning|hyperextension|nordic|ghr)\b/i, primary: 'hamstrings', secondary: ['glutes', 'back'] },
    { re: /\b(hip\s*thrust|glute|glutei|kas\s*glute|abductor|kickback|slanci|pull[\s-]?through|frog\s*pump|step[\s-]?up)\b/i, primary: 'glutes', secondary: ['hamstrings'] },
    { re: /\b(calf|polpacc|tibialis|soleo)\b/i, primary: 'calves', secondary: [] },
];

function normalizeName(str) {
    return String(str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function parseSetsCount(targetStr) {
    if (!targetStr) return 0;
    const parts = String(targetStr).split('+').map(p => p.trim()).filter(Boolean);
    let total = 0;
    for (const part of parts) {
        const m = part.match(/(?:^|\s)(\d+)\s*[x×]\s*(?:\d|max|amrap)/i);
        if (m) total += Math.min(20, parseInt(m[1], 10));
    }
    return total > 0 ? total : 1;
}

function getTargetForWeekLocal(ex, weekNum) {
    if (weekNum === 0 && ex.week0Target) return ex.week0Target;
    const idx = Math.max(0, (weekNum || 1) - 1);
    if (Array.isArray(ex.progression) && ex.progression[idx]) return ex.progression[idx];
    if (Array.isArray(ex.progression) && ex.progression[0]) return ex.progression[0];
    return ex.target || '3x10';
}

function resolveExerciseMuscles(exName, catalogIndex) {
    const norm = normalizeName(exName);
    if (!norm) return null;

    if (catalogIndex.exact.has(norm)) {
        return catalogIndex.exact.get(norm);
    }

    for (const entry of catalogIndex.list) {
        if (entry.norm.length >= 5 && (norm.includes(entry.norm) || entry.norm.includes(norm))) {
            return entry.muscles;
        }
    }

    for (const rule of KEYWORD_RULES) {
        if (rule.re.test(exName)) {
            return { primary: rule.primary, secondary: rule.secondary };
        }
    }

    return null;
}

function buildCatalogIndex(allExercises) {
    const exact = new Map();
    const list = [];
    for (const ex of allExercises || []) {
        const norm = normalizeName(ex.name);
        if (!norm || !ex.muscle_group) continue;
        const muscles = {
            primary: ex.muscle_group,
            secondary: Array.isArray(ex.secondary_muscles) ? ex.secondary_muscles : [],
        };
        if (!exact.has(norm)) {
            exact.set(norm, muscles);
            list.push({ norm, muscles });
        }
    }
    // Match più lunghi/specifici prima
    list.sort((a, b) => b.norm.length - a.norm.length);
    return { exact, list };
}

export function computePlanMuscleVolume(days, weekNum, allExercises) {
    const catalogIndex = buildCatalogIndex(allExercises);
    const stats = Object.fromEntries(
        MUSCLE_META.map(m => [m.slug, {
            slug: m.slug,
            label: m.label,
            direct: 0,
            indirect: 0,
            effective: 0,
            exercises: [],
        }])
    );

    const unmapped = [];

    for (const day of days || []) {
        for (const ex of day.exercises || []) {
            const name = String(ex?.name || '').trim();
            if (!name) continue;
            const sets = parseSetsCount(getTargetForWeekLocal(ex, weekNum));
            const match = resolveExerciseMuscles(name, catalogIndex);
            if (!match || !stats[match.primary]) {
                unmapped.push({ name, sets });
                continue;
            }

            const p = stats[match.primary];
            p.direct += sets;
            p.effective = Number((p.direct + p.indirect * 0.5).toFixed(1));
            p.exercises.push({ name, sets, role: 'primary' });

            for (const sec of match.secondary || []) {
                if (!stats[sec] || sec === match.primary) continue;
                const s = stats[sec];
                s.indirect += sets;
                s.effective = Number((s.direct + s.indirect * 0.5).toFixed(1));
                s.exercises.push({ name, sets, role: 'secondary' });
            }
        }
    }

    const sorted = Object.values(stats).sort((a, b) => (b.effective - a.effective) || (b.direct - a.direct));
    return { stats, sorted, unmapped };
}

function getHeatTier(effectiveSets) {
    if (effectiveSets <= 0) return 0;
    if (effectiveSets < 6) return 1;
    if (effectiveSets < 12) return 2;
    return 3;
}

function buildHeatmapDefs() {
    return `
    <svg width="0" height="0" style="position:absolute;pointer-events:none;" aria-hidden="true">
        <defs>
            <linearGradient id="hmSilGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#1f2533"/>
                <stop offset="100%" stop-color="#11151e"/>
            </linearGradient>
            <linearGradient id="hmTier0" x1="0" y1="0" x2="0.8" y2="1">
                <stop offset="0%" stop-color="#2c3345"/>
                <stop offset="100%" stop-color="#1e2431"/>
            </linearGradient>
            <linearGradient id="hmTier1" x1="0" y1="0" x2="0.7" y2="1">
                <stop offset="0%" stop-color="#facc15"/>
                <stop offset="100%" stop-color="#ca8a04"/>
            </linearGradient>
            <linearGradient id="hmTier2" x1="0" y1="0" x2="0.7" y2="1">
                <stop offset="0%" stop-color="#fb923c"/>
                <stop offset="100%" stop-color="#ea580c"/>
            </linearGradient>
            <linearGradient id="hmTier3" x1="0" y1="0" x2="0.6" y2="1">
                <stop offset="0%" stop-color="#ff5c6c"/>
                <stop offset="55%" stop-color="#e82b3e"/>
                <stop offset="100%" stop-color="#9f1239"/>
            </linearGradient>
        </defs>
    </svg>`;
}

function muscleAttr(slug, stats) {
    const info = stats[slug];
    const tier = getHeatTier(info?.effective || 0);
    const label = MUSCLE_LABEL_MAP[slug] || slug;
    const tip = `${label}: ${info?.effective || 0} serie eff. (${info?.direct || 0} dir, ${info?.indirect || 0} ind)`;
    return `data-hm-muscle="${slug}" class="hm-m hm-tier-${tier}" tabindex="0" role="button" aria-label="${escapeHtml(tip)}"`;
}

function buildMiniFrontSvg(stats) {
    return `
    <svg class="hm-svg" viewBox="0 0 260 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Heatmap anteriore">
        <g class="hm-silhouette">
            <path d="M130 18 C117 18 111 29 112 44 C113 58 121 69 130 70 C139 69 147 58 148 44 C149 29 143 18 130 18 Z"/>
            <path d="M119 66 L141 66 L144 92 L116 92 Z"/>
            <path d="M84 102 C98 92 162 92 176 102 L182 134 L168 186 L166 254 L175 288 L138 292 L130 282 L122 292 L85 288 L94 254 L92 186 L78 134 Z"/>
            <path d="M78 106 C64 114 58 134 59 156 L50 206 L34 268 L26 286 C25 294 31 301 37 298 L45 284 L48 270 L68 212 L80 158 Z"/>
            <path d="M182 106 C196 114 202 134 201 156 L210 206 L226 268 L234 286 C235 294 229 301 223 298 L215 284 L212 270 L192 212 L180 158 Z"/>
            <path d="M86 286 L124 290 L122 394 L117 416 L118 498 L120 518 C118 525 100 526 95 520 C91 515 95 505 97 498 L87 416 L88 394 Z"/>
            <path d="M174 286 L136 290 L138 394 L143 416 L142 498 L140 518 C142 525 160 526 165 520 C169 515 165 505 163 498 L173 416 L172 394 Z"/>
        </g>
        <g ${muscleAttr('traps', stats)}><path d="M118 82 Q103 91 84 99 L104 102 L120 93 Z"/><path d="M142 82 Q157 91 176 99 L156 102 L140 93 Z"/></g>
        <g ${muscleAttr('shoulders', stats)}><path d="M84 100 C66 105 57 121 58 144 C61 153 70 156 79 149 C84 134 86 116 88 103 Z"/><path d="M176 100 C194 105 203 121 202 144 C199 153 190 156 181 149 C176 134 174 116 172 103 Z"/></g>
        <g ${muscleAttr('chest', stats)}><path d="M128 105 L90 105 C83 120 82 140 89 153 C101 163 118 162 128 154 Z"/><path d="M132 105 L170 105 C177 120 178 140 171 153 C159 163 142 162 132 154 Z"/></g>
        <g ${muscleAttr('biceps', stats)}><path d="M78 152 C68 164 60 183 56 204 L70 207 C78 190 83 172 82 154 Z"/><path d="M182 152 C192 164 200 183 204 204 L190 207 C182 190 177 172 178 154 Z"/></g>
        <g ${muscleAttr('forearms', stats)}><path d="M54 209 C45 227 38 248 34 268 L46 270 C54 252 62 232 68 212 Z"/><path d="M206 209 C215 227 222 248 226 268 L214 270 C206 252 198 232 192 212 Z"/></g>
        <g ${muscleAttr('abs', stats)}>
            <path d="M111 163 L128 160 L128 182 L110 183 Z"/><path d="M149 163 L132 160 L132 182 L150 183 Z"/>
            <path d="M110 187 L128 186 L128 208 L111 208 Z"/><path d="M150 187 L132 186 L132 208 L149 208 Z"/>
            <path d="M112 212 L128 212 L128 233 L114 232 Z"/><path d="M148 212 L132 212 L132 233 L146 232 Z"/>
            <path d="M115 237 L128 237 L128 265 C120 262 116 252 115 237 Z"/><path d="M145 237 L132 237 L132 265 C140 262 144 252 145 237 Z"/>
            <path d="M92 162 L106 166 L108 242 L95 250 C91 224 90 190 92 162 Z"/><path d="M168 162 L154 166 L152 242 L165 250 C169 224 170 190 168 162 Z"/>
        </g>
        <g ${muscleAttr('quads', stats)}>
            <path d="M88 276 C79 314 81 356 89 390 L100 388 C98 352 98 312 101 280 Z"/>
            <path d="M104 282 C101 318 102 354 104 388 L113 386 C117 352 117 316 114 286 Z"/>
            <path d="M118 292 L125 296 C126 332 124 366 117 390 L114 386 C118 358 119 324 118 292 Z"/>
            <path d="M172 276 C181 314 179 356 171 390 L160 388 C162 352 162 312 159 280 Z"/>
            <path d="M156 282 C159 318 158 354 156 388 L147 386 C143 352 143 316 146 286 Z"/>
            <path d="M142 292 L135 296 C134 332 136 366 143 390 L146 386 C142 358 141 324 142 292 Z"/>
        </g>
        <g ${muscleAttr('calves', stats)}>
            <path d="M89 418 C82 442 84 468 94 494 L100 494 C97 468 97 442 98 418 Z"/>
            <path d="M115 420 C121 440 120 462 113 486 L109 486 C112 462 113 442 111 420 Z"/>
            <path d="M171 418 C178 442 176 468 166 494 L160 494 C163 468 163 442 162 418 Z"/>
            <path d="M145 420 C139 440 140 462 147 486 L151 486 C148 462 147 442 149 420 Z"/>
        </g>
    </svg>`;
}

function buildMiniBackSvg(stats) {
    return `
    <svg class="hm-svg" viewBox="0 0 260 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Heatmap posteriore">
        <g class="hm-silhouette">
            <path d="M130 18 C117 18 111 29 112 44 C113 58 120 68 130 68 C140 68 147 58 148 44 C149 29 143 18 130 18 Z"/>
            <path d="M119 64 L141 64 L145 92 L115 92 Z"/>
            <path d="M84 102 C98 92 162 92 176 102 L182 136 L168 192 L166 254 L175 294 L130 304 L85 294 L94 254 L92 192 L78 136 Z"/>
            <path d="M78 106 C64 114 58 134 59 156 L50 206 L34 268 L26 286 C25 294 31 301 37 298 L45 284 L48 270 L68 212 L80 158 Z"/>
            <path d="M182 106 C196 114 202 134 201 156 L210 206 L226 268 L234 286 C235 294 229 301 223 298 L215 284 L212 270 L192 212 L180 158 Z"/>
            <path d="M86 292 L124 298 L122 396 L117 416 L118 498 L120 518 C118 525 100 526 95 520 C91 515 95 505 97 498 L87 416 L88 396 Z"/>
            <path d="M174 292 L136 298 L138 396 L143 416 L142 498 L140 518 C142 525 160 526 165 520 C169 515 165 505 163 498 L173 416 L172 396 Z"/>
        </g>
        <g ${muscleAttr('traps', stats)}><path d="M128 76 L118 82 L86 101 L107 136 L128 184 Z"/><path d="M132 76 L142 82 L174 101 L153 136 L132 184 Z"/></g>
        <g ${muscleAttr('shoulders', stats)}><path d="M84 100 C66 106 57 122 58 144 C61 154 71 156 80 148 C85 133 87 116 88 103 Z"/><path d="M176 100 C194 106 203 122 202 144 C199 154 189 156 180 148 C175 133 173 116 172 103 Z"/></g>
        <g ${muscleAttr('back', stats)}><path d="M88 118 L106 140 L127 188 L127 244 L97 240 C86 202 82 158 88 118 Z"/><path d="M172 118 L154 140 L133 188 L133 244 L163 240 C174 202 178 158 172 118 Z"/></g>
        <g ${muscleAttr('triceps', stats)}><path d="M79 152 C68 164 60 183 56 204 L70 207 C78 190 84 172 83 154 Z"/><path d="M181 152 C192 164 200 183 204 204 L190 207 C182 190 176 172 177 154 Z"/></g>
        <g ${muscleAttr('forearms', stats)}><path d="M54 209 C45 227 38 248 34 268 L46 270 C54 252 62 232 68 212 Z"/><path d="M206 209 C215 227 222 248 226 268 L214 270 C206 252 198 232 192 212 Z"/></g>
        <g ${muscleAttr('glutes', stats)}><path d="M96 247 L128 250 L128 308 C108 313 91 304 86 286 C85 268 89 256 96 247 Z"/><path d="M164 247 L132 250 L132 308 C152 313 169 304 174 286 C175 268 171 256 164 247 Z"/></g>
        <g ${muscleAttr('hamstrings', stats)}>
            <path d="M88 310 C83 342 86 372 93 396 L104 396 C104 368 104 338 105 314 Z"/>
            <path d="M108 314 L124 313 C124 344 122 374 115 396 L107 396 C108 368 108 340 108 314 Z"/>
            <path d="M172 310 C177 342 174 372 167 396 L156 396 C156 368 156 338 155 314 Z"/>
            <path d="M152 314 L136 313 C136 344 138 374 145 396 L153 396 C152 368 152 340 152 314 Z"/>
        </g>
        <g ${muscleAttr('calves', stats)}>
            <path d="M90 416 C82 438 84 464 96 494 L103 494 L103 418 Z"/>
            <path d="M115 416 C122 438 120 464 110 494 L105 494 L105 418 Z"/>
            <path d="M170 416 C178 438 176 464 164 494 L157 494 L157 418 Z"/>
            <path d="M145 416 C138 438 140 464 150 494 L155 494 L155 418 Z"/>
        </g>
    </svg>`;
}

export function renderPlanMuscleHeatmap(host, { days, weekNum, totalWeeks, allExercises, activeMuscle = null }) {
    const { stats, sorted, unmapped } = computePlanMuscleVolume(days, weekNum, allExercises);
    const trained = sorted.filter(m => m.effective > 0);
    const maxEff = Math.max(12, ...trained.map(m => m.effective));
    const focusSlug = (activeMuscle && stats[activeMuscle]) ? activeMuscle : (trained[0]?.slug || null);
    const focusInfo = focusSlug ? stats[focusSlug] : null;

    const weekPillsHtml = Array.from({ length: totalWeeks }, (_, i) => {
        const w = i + 1;
        return `<button type="button" class="preview-week-pill ${weekNum === w ? 'active' : ''}" data-preview-week="${w}">S${w}</button>`;
    }).join('');

    const focusHtml = focusInfo && focusInfo.effective > 0
        ? `
            <div class="hm-focus-card" id="hm-focus-card">
                <div class="hm-focus-head">
                    <strong>${escapeHtml(focusInfo.label)}</strong>
                    <span class="hm-focus-sets tabular-nums">${focusInfo.effective} serie eff. <small>(${focusInfo.direct} dir · ${focusInfo.indirect} ind)</small></span>
                </div>
                <div class="hm-focus-exlist">
                    ${focusInfo.exercises.map(item => `
                        <span class="hm-ex-chip ${item.role === 'secondary' ? 'is-sec' : ''}">
                            ${escapeHtml(item.name)} <strong>${item.sets}s</strong>
                        </span>
                    `).join('')}
                </div>
            </div>
        `
        : `<div class="hm-focus-card is-empty" id="hm-focus-card">Aggiungi esercizi o clicca un muscolo per vedere il dettaglio delle serie.</div>`;

    const barsHtml = trained.length > 0
        ? trained.map(m => {
            const tier = getHeatTier(m.effective);
            const pct = Math.max(8, Math.round((m.effective / maxEff) * 100));
            return `
                <button type="button" class="hm-bar-row ${m.slug === focusSlug ? 'is-selected' : ''}" data-hm-pick="${m.slug}">
                    <span class="hm-bar-lbl">${escapeHtml(m.label)}</span>
                    <span class="hm-bar-track"><span class="hm-bar-fill hm-fill-t${tier}" style="width:${pct}%;"></span></span>
                    <span class="hm-bar-val tabular-nums">${m.effective}s</span>
                </button>
            `;
        }).join('')
        : '<div class="empty-state-box">Nessuna serie mappata in questa settimana.</div>';

    const unmappedHtml = unmapped.length > 0
        ? `<div class="hm-unmapped-note">Non riconosciuti automaticamente (${unmapped.length}): ${escapeHtml(unmapped.map(u => u.name).join(', '))}</div>`
        : '';

    host.innerHTML = `
        <div class="hm-shell">
            ${buildHeatmapDefs()}
            <div class="preview-weeks-strip">${weekPillsHtml}</div>

            <div class="hm-legend" aria-label="Legenda intensità serie settimanali">
                <span><i class="hm-swatch hm-fill-t0"></i>0</span>
                <span><i class="hm-swatch hm-fill-t1"></i>1–5s</span>
                <span><i class="hm-swatch hm-fill-t2"></i>6–11s</span>
                <span><i class="hm-swatch hm-fill-t3"></i>12+s</span>
            </div>

            <div class="hm-dual-grid">
                <div class="hm-fig">
                    ${buildMiniFrontSvg(stats)}
                    <span>Anteriore</span>
                </div>
                <div class="hm-fig">
                    ${buildMiniBackSvg(stats)}
                    <span>Posteriore</span>
                </div>
            </div>

            ${focusHtml}

            <div class="hm-bars-list">${barsHtml}</div>
            ${unmappedHtml}
        </div>
    `;

    // Evidenzia il muscolo attivo sugli SVG
    if (focusSlug) {
        host.querySelectorAll(`[data-hm-muscle="${focusSlug}"]`).forEach(el => el.classList.add('is-focused'));
    }
}