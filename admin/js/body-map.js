/* ====================================================================
   AVANGUARD PT v3.1 — MAPPA ANATOMICA INTERATTIVA (SINGOLO MUSCOLO ROSSO)
   Adapter vulovix/body-muscles + Fallback SVG Fronte/Retro offline-safe
   ==================================================================== */

import {
    adminState,
    adminHooks,
    MUSCLE_LABEL_MAP,
    getExerciseCountByMuscle,
    escapeHtml,
} from './state.js';

// Mappatura ID/classi di vulovix/body-muscles -> i nostri 12 gruppi canonici
const VULOVIX_TO_CANONICAL = {
    chest: 'chest',
    pectorals: 'chest',
    'upper-chest': 'chest',
    'lower-chest': 'chest',
    'middle-chest': 'chest',

    shoulders: 'shoulders',
    deltoids: 'shoulders',
    'front-deltoids': 'shoulders',
    'front-shoulders': 'shoulders',
    'side-deltoids': 'shoulders',
    'rear-deltoids': 'shoulders',
    'rear-shoulders': 'shoulders',

    traps: 'traps',
    trapezius: 'traps',
    'upper-traps': 'traps',
    'mid-traps': 'traps',
    'lower-traps': 'traps',
    neck: 'traps',

    back: 'back',
    lats: 'back',
    'upper-back': 'back',
    'lower-back': 'back',
    rhomboids: 'back',
    'erector-spinae': 'back',

    biceps: 'biceps',
    brachialis: 'biceps',

    triceps: 'triceps',

    forearms: 'forearms',
    'wrist-flexors': 'forearms',
    'wrist-extensors': 'forearms',
    brachioradialis: 'forearms',

    abs: 'abs',
    abdominals: 'abs',
    obliques: 'abs',
    core: 'abs',

    quads: 'quads',
    quadriceps: 'quads',
    adductors: 'quads',
    'hip-flexors': 'quads',

    hamstrings: 'hamstrings',

    glutes: 'glutes',
    gluteus: 'glutes',
    abductors: 'glutes',

    calves: 'calves',
    gastrocnemius: 'calves',
    soleus: 'calves',
    tibialis: 'calves',
};

let _vulovixLib = null;
let _vulovixTried = false;

function mapExternalMuscleId(rawId) {
    if (!rawId) return null;
    const clean = String(rawId)
        .toLowerCase()
        .replace(/^(left|right)[-_]/, '')
        .replace(/[-_](left|right|\d+)$/, '')
        .trim();

    if (VULOVIX_TO_CANONICAL[clean]) return VULOVIX_TO_CANONICAL[clean];
    for (const [key, canonical] of Object.entries(VULOVIX_TO_CANONICAL)) {
        if (clean.includes(key)) return canonical;
    }
    return null;
}

// Tenta di caricare vulovix/body-muscles (locale in /vendor oppure via esm.sh se online)
async function loadVulovixBodyMuscles() {
    if (_vulovixTried) return _vulovixLib;
    _vulovixTried = true;

    const candidates = [
        '../vendor/body-muscles.js',
        'https://esm.sh/body-muscles@latest',
    ];

    for (const url of candidates) {
        if (url.startsWith('https://') && !navigator.onLine) continue;
        try {
            const mod = await import(/* @vite-ignore */ url);
            if (mod && (mod.BodyMuscles || mod.default || typeof mod.renderBody === 'function')) {
                _vulovixLib = mod;
                return _vulovixLib;
            }
        } catch (_) {
            // Prosegue silenziosamente sul candidato successivo o sul fallback SVG integrato
        }
    }
    return null;
}

// Fallback SVG anatomico pulito Fronte / Retro (100% offline-safe)
function buildFallbackFrontSvg() {
    return `
    <svg class="body-svg-canvas" viewBox="0 0 320 500" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mappa muscolare anteriore">
        <!-- Silhouette neutra (testa, collo, mani, piedi, contorno) -->
        <g class="body-silhouette">
            <ellipse cx="160" cy="40" rx="20" ry="25"/>
            <path d="M148 62 L172 62 L176 80 L144 80 Z"/>
            <path d="M114 88 L206 88 L194 252 L126 252 Z"/>
            <path d="M98 110 L76 238 L88 242 L114 134 Z"/>
            <path d="M222 110 L244 238 L232 242 L206 134 Z"/>
            <ellipse cx="77" cy="256" rx="9" ry="15" transform="rotate(8 77 256)"/>
            <ellipse cx="243" cy="256" rx="9" ry="15" transform="rotate(-8 243 256)"/>
            <path d="M126 252 L156 252 L151 458 L131 458 Z"/>
            <path d="M164 252 L194 252 L189 458 L169 458 Z"/>
            <ellipse cx="137" cy="474" rx="13" ry="10"/>
            <ellipse cx="183" cy="474" rx="13" ry="10"/>
        </g>

        <!-- TRAPEZIO (parte alta anteriore) -->
        <g data-muscle="traps" tabindex="0" role="button" aria-label="Trapezio">
            <path d="M144 74 Q130 82 114 90 L132 94 L147 84 Z"/>
            <path d="M176 74 Q190 82 206 90 L188 94 L173 84 Z"/>
        </g>

        <!-- SPALLE (Deltoidi) -->
        <g data-muscle="shoulders" tabindex="0" role="button" aria-label="Spalle">
            <path d="M114 90 Q94 96 90 120 Q92 135 104 140 Q114 128 117 104 Z"/>
            <path d="M206 90 Q226 96 230 120 Q228 135 216 140 Q206 128 203 104 Z"/>
        </g>

        <!-- PETTORALI -->
        <g data-muscle="chest" tabindex="0" role="button" aria-label="Pettorali">
            <path d="M158 96 L120 96 Q114 114 118 138 Q134 150 158 144 Z"/>
            <path d="M162 96 L200 96 Q206 114 202 138 Q186 150 162 144 Z"/>
        </g>

        <!-- BICIPITI -->
        <g data-muscle="biceps" tabindex="0" role="button" aria-label="Bicipiti">
            <path d="M105 142 Q93 158 94 186 L108 188 Q114 166 113 144 Z"/>
            <path d="M215 142 Q227 158 226 186 L212 188 Q206 166 207 144 Z"/>
        </g>

        <!-- AVAMBRACCI -->
        <g data-muscle="forearms" tabindex="0" role="button" aria-label="Avambracci">
            <path d="M93 190 Q83 212 77 240 L89 242 Q98 218 106 192 Z"/>
            <path d="M227 190 Q237 212 243 240 L231 242 Q222 218 214 192 Z"/>
        </g>

        <!-- ADDOME & OBLIQUI -->
        <g data-muscle="abs" tabindex="0" role="button" aria-label="Addome">
            <rect x="139" y="150" width="19" height="19" rx="5"/>
            <rect x="162" y="150" width="19" height="19" rx="5"/>
            <rect x="140" y="173" width="18" height="19" rx="5"/>
            <rect x="162" y="173" width="18" height="19" rx="5"/>
            <rect x="141" y="196" width="17" height="19" rx="5"/>
            <rect x="162" y="196" width="17" height="19" rx="5"/>
            <path d="M142 219 L158 219 L158 242 Q147 238 142 219 Z"/>
            <path d="M178 219 L162 219 L162 242 Q173 238 178 219 Z"/>
            <!-- Obliqui -->
            <path d="M123 152 L135 154 L137 224 L126 218 Z"/>
            <path d="M197 152 L185 154 L183 224 L194 218 Z"/>
        </g>

        <!-- QUADRICIPITI -->
        <g data-muscle="quads" tabindex="0" role="button" aria-label="Quadricipiti">
            <path d="M124 254 Q112 302 122 356 L138 358 Q144 308 142 256 Z"/>
            <path d="M144 258 L156 266 Q155 316 146 356 L139 356 Z"/>
            <path d="M196 254 Q208 302 198 356 L182 358 Q176 308 178 256 Z"/>
            <path d="M176 258 L164 266 Q165 316 174 356 L181 356 Z"/>
        </g>

        <!-- POLPACCI (vista frontale tibiali/gastrocnemio) -->
        <g data-muscle="calves" tabindex="0" role="button" aria-label="Polpacci">
            <path d="M126 374 Q120 404 128 446 L140 446 Q146 410 144 374 Z"/>
            <path d="M194 374 Q200 404 192 446 L180 446 Q174 410 176 374 Z"/>
        </g>
    </svg>`;
}

function buildFallbackBackSvg() {
    return `
    <svg class="body-svg-canvas" viewBox="0 0 320 500" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mappa muscolare posteriore">
        <g class="body-silhouette">
            <ellipse cx="160" cy="40" rx="20" ry="25"/>
            <path d="M147 62 L173 62 L177 80 L143 80 Z"/>
            <path d="M114 88 L206 88 L194 252 L126 252 Z"/>
            <path d="M98 110 L76 238 L88 242 L114 134 Z"/>
            <path d="M222 110 L244 238 L232 242 L206 134 Z"/>
            <ellipse cx="77" cy="256" rx="9" ry="15" transform="rotate(8 77 256)"/>
            <ellipse cx="243" cy="256" rx="9" ry="15" transform="rotate(-8 243 256)"/>
            <path d="M126 252 L156 252 L151 458 L131 458 Z"/>
            <path d="M164 252 L194 252 L189 458 L169 458 Z"/>
            <ellipse cx="137" cy="474" rx="13" ry="10"/>
            <ellipse cx="183" cy="474" rx="13" ry="10"/>
        </g>

        <!-- TRAPEZIO -->
        <g data-muscle="traps" tabindex="0" role="button" aria-label="Trapezio">
            <path d="M160 72 L122 94 L142 138 L160 156 L178 138 L198 94 Z"/>
        </g>

        <!-- SPALLE POSTERIORI -->
        <g data-muscle="shoulders" tabindex="0" role="button" aria-label="Spalle">
            <path d="M114 90 Q94 98 90 124 Q94 138 106 140 Q116 126 118 104 Z"/>
            <path d="M206 90 Q226 98 230 124 Q226 138 214 140 Q204 126 202 104 Z"/>
        </g>

        <!-- DORSALI (Gran dorsale + schiena) -->
        <g data-muscle="back" tabindex="0" role="button" aria-label="Dorsali">
            <path d="M118 122 L140 142 L157 162 L157 224 L132 220 Q118 176 118 122 Z"/>
            <path d="M202 122 L180 142 L163 162 L163 224 L188 220 Q202 176 202 122 Z"/>
        </g>

        <!-- TRICIPITI -->
        <g data-muscle="triceps" tabindex="0" role="button" aria-label="Tricipiti">
            <path d="M105 142 Q92 160 94 188 L109 188 Q115 166 114 144 Z"/>
            <path d="M215 142 Q228 160 226 188 L211 188 Q205 166 206 144 Z"/>
        </g>

        <!-- AVAMBRACCI -->
        <g data-muscle="forearms" tabindex="0" role="button" aria-label="Avambracci">
            <path d="M93 190 Q83 212 77 240 L89 242 Q98 218 106 192 Z"/>
            <path d="M227 190 Q237 212 243 240 L231 242 Q222 218 214 192 Z"/>
        </g>

        <!-- GLUTEI -->
        <g data-muscle="glutes" tabindex="0" role="button" aria-label="Glutei">
            <path d="M126 226 L158 226 L158 278 Q134 282 122 262 Q120 242 126 226 Z"/>
            <path d="M194 226 L162 226 L162 278 Q186 282 198 262 Q200 242 194 226 Z"/>
        </g>

        <!-- FEMORALI -->
        <g data-muscle="hamstrings" tabindex="0" role="button" aria-label="Femorali">
            <path d="M124 278 Q120 320 128 362 L152 362 Q156 320 154 280 Z"/>
            <path d="M196 278 Q200 320 192 362 L168 362 Q164 320 166 280 Z"/>
        </g>

        <!-- POLPACCI -->
        <g data-muscle="calves" tabindex="0" role="button" aria-label="Polpacci">
            <path d="M128 372 Q119 400 129 448 L146 448 Q154 404 148 372 Z"/>
            <path d="M192 372 Q201 400 191 448 L174 448 Q166 404 172 372 Z"/>
        </g>
    </svg>`;
}

function normalizeExternalSvgNodes(svgEl) {
    svgEl.classList.add('body-svg-canvas');
    const nodes = svgEl.querySelectorAll('[id], [data-muscle], [data-part], path, g');
    nodes.forEach((node) => {
        const raw = node.getAttribute('data-muscle') || node.getAttribute('data-part') || node.id || '';
        const canonical = mapExternalMuscleId(raw);
        if (canonical) {
            node.setAttribute('data-muscle', canonical);
            node.classList.add('muscle-region');
        }
    });
}

function updateActiveMuscleHighlight(host) {
    const activeSlug = adminState.hoveredMuscle || adminState.selectedMuscle;
    const svg = host.querySelector('svg');
    if (svg) {
        svg.querySelectorAll('[data-muscle]').forEach((el) => {
            const isMatch = !!activeSlug && el.getAttribute('data-muscle') === activeSlug;
            el.classList.toggle('is-active-muscle', isMatch);
        });
    }

    const pill = host.querySelector('#muscle-float-pill');
    if (!pill) return;

    if (!activeSlug) {
        pill.classList.add('hidden');
        return;
    }

    const counts = getExerciseCountByMuscle();
    const label = MUSCLE_LABEL_MAP[activeSlug] || activeSlug;
    const count = counts[activeSlug] ?? 0;

    pill.dataset.muscleTarget = activeSlug;
    pill.innerHTML = `
        <span class="pill-dot" aria-hidden="true"></span>
        <span>${escapeHtml(label)}</span>
        <span class="pill-count">· ${count} esercizi →</span>
    `;
    pill.classList.remove('hidden');
}

function bindSvgInteractions(host) {
    const svg = host.querySelector('svg');
    if (!svg) return;

    svg.addEventListener('mouseover', (e) => {
        const target = e.target.closest('[data-muscle]');
        if (!target) return;
        const slug = target.getAttribute('data-muscle');
        if (slug && adminState.hoveredMuscle !== slug) {
            adminState.hoveredMuscle = slug;
            adminState.selectedMuscle = slug;
            updateActiveMuscleHighlight(host);
        }
    });

    svg.addEventListener('mouseleave', () => {
        adminState.hoveredMuscle = null;
        updateActiveMuscleHighlight(host);
    });

    svg.addEventListener('click', (e) => {
        const target = e.target.closest('[data-muscle]');
        if (!target) return;
        const slug = target.getAttribute('data-muscle');
        if (!slug) return;
        adminState.selectedMuscle = slug;
        updateActiveMuscleHighlight(host);
        adminHooks.openExercisesForMuscle(slug);
    });

    svg.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const target = e.target.closest('[data-muscle]');
        if (!target) return;
        e.preventDefault();
        const slug = target.getAttribute('data-muscle');
        if (slug) adminHooks.openExercisesForMuscle(slug);
    });
}

export async function renderBodyMap() {
    const host = document.getElementById('body-map-host');
    if (!host) return;

    const side = adminState.bodySide === 'back' ? 'back' : 'front';

    // Assicura che il muscolo selezionato esista sulla vista corrente
    const frontDefaults = new Set(['chest', 'shoulders', 'biceps', 'forearms', 'abs', 'quads', 'calves', 'traps']);
    const backDefaults = new Set(['traps', 'shoulders', 'back', 'triceps', 'forearms', 'glutes', 'hamstrings', 'calves']);
    const allowedSet = side === 'front' ? frontDefaults : backDefaults;
    if (!allowedSet.has(adminState.selectedMuscle)) {
        adminState.selectedMuscle = side === 'front' ? 'chest' : 'back';
    }

    host.innerHTML = `
        <button type="button" id="muscle-float-pill" class="muscle-float-pill hidden"></button>
        <div id="body-svg-mount" style="width:100%;display:flex;justify-content:center;"></div>
        <span class="body-hint-caption">Passa o clicca su un muscolo per aprire i relativi esercizi</span>
    `;

    const mount = host.querySelector('#body-svg-mount');
    let mountedExternal = false;

    const lib = await loadVulovixBodyMuscles();
    if (lib && mount) {
        try {
            const Ctor = lib.BodyMuscles || lib.default;
            if (typeof Ctor === 'function') {
                const instance = new Ctor(mount, {
                    view: side === 'back' ? 'posterior' : 'anterior',
                    side,
                    theme: 'dark',
                });
                if (instance && typeof instance.render === 'function') instance.render();
                const svgEl = mount.querySelector('svg');
                if (svgEl) {
                    normalizeExternalSvgNodes(svgEl);
                    mountedExternal = true;
                }
            }
        } catch (_) {
            mountedExternal = false;
        }
    }

    if (!mountedExternal && mount) {
        mount.innerHTML = side === 'back' ? buildFallbackBackSvg() : buildFallbackFrontSvg();
    }

    const pillBtn = host.querySelector('#muscle-float-pill');
    pillBtn?.addEventListener('click', () => {
        const slug = pillBtn.dataset.muscleTarget || adminState.selectedMuscle;
        if (slug) adminHooks.openExercisesForMuscle(slug);
    });

    bindSvgInteractions(host);
    updateActiveMuscleHighlight(host);

    // Sincronizza pulsanti Fronte / Retro
    document.querySelectorAll('[data-body-side]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.bodySide === side);
    });
}

export function initBodyMapControls() {
    document.querySelectorAll('[data-body-side]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextSide = btn.dataset.bodySide === 'back' ? 'back' : 'front';
            if (adminState.bodySide === nextSide) return;
            adminState.bodySide = nextSide;
            adminState.hoveredMuscle = null;
            renderBodyMap();
        });
    });
}