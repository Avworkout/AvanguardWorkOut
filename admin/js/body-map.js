/* ====================================================================
   AVANGUARD PT v3.1 — OMONE SEMI-REALISTICO + OVERLAY SVG SINGOLO ROSSO
   Zero dipendenze esterne, 100% offline-ready
   ==================================================================== */

import {
    adminState,
    adminHooks,
    MUSCLE_LABEL_MAP,
    getExerciseCountByMuscle,
    escapeHtml,
} from './state.js';

const BODY_ASSETS = {
    front: './assets/body-front.jpg',
    back: './assets/body-back.jpg',
};

// Posizione verticale (%) della pillola flottante accanto al muscolo attivo
const PILL_TOP_PCT = {
    traps: 16,
    shoulders: 21,
    chest: 24,
    back: 28,
    biceps: 30,
    triceps: 30,
    abs: 37,
    forearms: 41,
    glutes: 47,
    quads: 57,
    hamstrings: 59,
    calves: 77,
};

function buildGlowDefs() {
    return `
        <defs>
            <filter id="muscleRedGlow" x="-35%" y="-35%" width="170%" height="170%">
                <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="softGlow"/>
                <feMerge>
                    <feMergeNode in="softGlow"/>
                    <feMergeNode in="SourceGraphic"/>
                </feMerge>
            </filter>
        </defs>
    `;
}

// Coordinate calibrate sul rapporto 2:3 di body-front.png (viewBox 0 0 400 600)
function buildFrontOverlaySvg(isDebug) {
    return `
    <svg class="body-overlay-svg ${isDebug ? 'is-debug' : ''}" viewBox="0 0 400 600" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mappa muscolare anteriore">
        ${buildGlowDefs()}

        <!-- TRAPEZIO -->
        <g data-muscle="traps" tabindex="0" role="button" aria-label="Trapezio">
            <path d="M180 92 Q158 104 138 114 L162 118 L184 108 Z"/>
            <path d="M220 92 Q242 104 262 114 L238 118 L216 108 Z"/>
        </g>

        <!-- SPALLE (Deltoidi) -->
        <g data-muscle="shoulders" tabindex="0" role="button" aria-label="Spalle">
            <path d="M148 112 Q122 116 116 144 Q118 160 136 162 Q148 148 152 124 Z"/>
            <path d="M252 112 Q278 116 284 144 Q282 160 264 162 Q252 148 248 124 Z"/>
        </g>

        <!-- PETTORALI -->
        <g data-muscle="chest" tabindex="0" role="button" aria-label="Pettorali">
            <path d="M198 116 L150 118 Q142 142 148 168 Q170 180 198 172 Z"/>
            <path d="M202 116 L250 118 Q258 142 252 168 Q230 180 202 172 Z"/>
        </g>

        <!-- BICIPITI -->
        <g data-muscle="biceps" tabindex="0" role="button" aria-label="Bicipiti">
            <path d="M122 154 L142 164 L118 214 L96 204 Z"/>
            <path d="M278 154 L258 164 L282 214 L304 204 Z"/>
        </g>

        <!-- AVAMBRACCI -->
        <g data-muscle="forearms" tabindex="0" role="button" aria-label="Avambracci">
            <path d="M96 206 L116 216 L76 276 L58 266 Z"/>
            <path d="M304 206 L284 216 L324 276 L342 266 Z"/>
        </g>

        <!-- ADDOME & OBLIQUI -->
        <g data-muscle="abs" tabindex="0" role="button" aria-label="Addome">
            <path d="M156 174 L244 174 Q248 228 238 274 Q200 292 162 274 Q152 228 156 174 Z"/>
        </g>

        <!-- QUADRICIPITI -->
        <g data-muscle="quads" tabindex="0" role="button" aria-label="Quadricipiti">
            <path d="M154 278 Q138 338 150 408 L188 408 Q196 348 196 288 Z"/>
            <path d="M246 278 Q262 338 250 408 L212 408 Q204 348 204 288 Z"/>
        </g>

        <!-- POLPACCI (vista anteriore) -->
        <g data-muscle="calves" tabindex="0" role="button" aria-label="Polpacci">
            <path d="M152 426 Q140 472 152 536 L176 536 Q184 478 180 426 Z"/>
            <path d="M248 426 Q260 472 248 536 L224 536 Q216 478 220 426 Z"/>
        </g>
    </svg>`;
}

// Coordinate calibrate sul rapporto 2:3 di body-back.png (viewBox 0 0 400 600)
function buildBackOverlaySvg(isDebug) {
    return `
    <svg class="body-overlay-svg ${isDebug ? 'is-debug' : ''}" viewBox="0 0 400 600" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mappa muscolare posteriore">
        ${buildGlowDefs()}

        <!-- TRAPEZIO -->
        <g data-muscle="traps" tabindex="0" role="button" aria-label="Trapezio">
            <path d="M200 88 L148 116 L176 172 L200 194 L224 172 L252 116 Z"/>
        </g>

        <!-- SPALLE POSTERIORI -->
        <g data-muscle="shoulders" tabindex="0" role="button" aria-label="Spalle">
            <path d="M148 112 Q122 118 116 146 Q120 160 138 162 Q150 148 154 124 Z"/>
            <path d="M252 112 Q278 118 284 146 Q280 160 262 162 Q250 148 246 124 Z"/>
        </g>

        <!-- DORSALI -->
        <g data-muscle="back" tabindex="0" role="button" aria-label="Dorsali">
            <path d="M142 146 L174 174 L197 196 L197 248 L158 244 Q140 198 142 146 Z"/>
            <path d="M258 146 L226 174 L203 196 L203 248 L242 244 Q260 198 258 146 Z"/>
        </g>

        <!-- TRICIPITI -->
        <g data-muscle="triceps" tabindex="0" role="button" aria-label="Tricipiti">
            <path d="M120 152 L142 162 L116 212 L96 202 Z"/>
            <path d="M280 152 L258 162 L284 212 L304 202 Z"/>
        </g>

        <!-- AVAMBRACCI -->
        <g data-muscle="forearms" tabindex="0" role="button" aria-label="Avambracci">
            <path d="M96 204 L116 214 L72 272 L56 264 Z"/>
            <path d="M304 204 L284 214 L328 272 L344 264 Z"/>
        </g>

        <!-- GLUTEI -->
        <g data-muscle="glutes" tabindex="0" role="button" aria-label="Glutei">
            <path d="M154 250 L198 250 L198 318 Q166 324 148 298 Q144 274 154 250 Z"/>
            <path d="M246 250 L202 250 L202 318 Q234 324 252 298 Q256 274 246 250 Z"/>
        </g>

        <!-- FEMORALI -->
        <g data-muscle="hamstrings" tabindex="0" role="button" aria-label="Femorali">
            <path d="M148 322 Q142 368 154 416 L192 416 Q196 370 194 324 Z"/>
            <path d="M252 322 Q258 368 246 416 L208 416 Q204 370 206 324 Z"/>
        </g>

        <!-- POLPACCI -->
        <g data-muscle="calves" tabindex="0" role="button" aria-label="Polpacci">
            <path d="M152 426 Q140 472 152 536 L180 536 Q188 476 182 426 Z"/>
            <path d="M248 426 Q260 472 248 536 L220 536 Q212 476 218 426 Z"/>
        </g>
    </svg>`;
}

function updateActiveMuscleHighlight(host) {
    const activeSlug = adminState.hoveredMuscle || adminState.selectedMuscle;
    const svg = host.querySelector('.body-overlay-svg');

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
    if (window.innerWidth > 780) {
        pill.style.top = `${PILL_TOP_PCT[activeSlug] ?? 26}%`;
    } else {
        pill.style.top = '';
    }
    pill.innerHTML = `
        <span class="pill-dot" aria-hidden="true"></span>
        <span>${escapeHtml(label)}</span>
        <span class="pill-count">· ${count} esercizi →</span>
    `;
    pill.classList.remove('hidden');
}

function bindOverlayEvents(host) {
    const svg = host.querySelector('.body-overlay-svg');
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

export function renderBodyMap() {
    const host = document.getElementById('body-map-host');
    if (!host) return;

    const side = adminState.bodySide === 'back' ? 'back' : 'front';
    const isDebug = new URLSearchParams(window.location.search).get('debug-muscles') === '1';

    const frontAllowed = new Set(['chest', 'shoulders', 'biceps', 'forearms', 'abs', 'quads', 'calves', 'traps']);
    const backAllowed = new Set(['traps', 'shoulders', 'back', 'triceps', 'forearms', 'glutes', 'hamstrings', 'calves']);
    const allowedSet = side === 'front' ? frontAllowed : backAllowed;

    if (!allowedSet.has(adminState.selectedMuscle)) {
        adminState.selectedMuscle = side === 'front' ? 'chest' : 'back';
    }

    const imgSrc = side === 'back' ? BODY_ASSETS.back : BODY_ASSETS.front;
    const overlaySvg = side === 'back' ? buildBackOverlaySvg(isDebug) : buildFrontOverlaySvg(isDebug);

    host.innerHTML = `
        <button type="button" id="muscle-float-pill" class="muscle-float-pill hidden"></button>
        <div class="body-figure-frame">
            <img class="body-render-img" src="${imgSrc}" alt="${side === 'back' ? 'Corpo anatomico retro' : 'Corpo anatomico fronte'}" decoding="async">
            ${overlaySvg}
        </div>
        <span class="body-hint-caption">Passa o clicca su un muscolo per aprire i relativi esercizi</span>
    `;

    const pillBtn = host.querySelector('#muscle-float-pill');
    pillBtn?.addEventListener('click', () => {
        const slug = pillBtn.dataset.muscleTarget || adminState.selectedMuscle;
        if (slug) adminHooks.openExercisesForMuscle(slug);
    });

    bindOverlayEvents(host);
    updateActiveMuscleHighlight(host);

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