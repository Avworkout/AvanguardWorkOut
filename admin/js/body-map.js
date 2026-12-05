/* ====================================================================
    AVANGUARD PT v3.1 — STAGE CENTRALE: SFONDO MODERNO & DOPPIO SVG BODY
    Zero dipendenze esterne, Front + Back affiancati e interattivi
   ==================================================================== */

import { getAdminAppearance, getActiveThemeGrainColors } from './settings.js';
import { mountGrainMass, unmountGrainMass } from './grain-mass.js';
import { mountCursorWave, mountVoxelArc, unmountCardEffect } from './card-effects.js';

import {
    adminState,
    adminHooks,
    MUSCLE_LABEL_MAP,
    getExerciseCountByMuscle,
    escapeHtml,
} from './state.js';

function getSafeMode(raw) {
    return raw === 'body' ? 'body' : 'sfondo';
}

function syncModeButtons() {
    const mode = getSafeMode(adminState.bodySide);
    document.querySelectorAll('[data-body-side]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.bodySide === mode);
    });
}

function buildSharedSvgDefs() {
    return `
    <svg width="0" height="0" style="position:absolute;pointer-events:none;" aria-hidden="true">
        <defs>
            <linearGradient id="bodySilGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#222836"/>
                <stop offset="55%" stop-color="#171c26"/>
                <stop offset="100%" stop-color="#10141c"/>
            </linearGradient>
            <linearGradient id="muscleIdleGrad" x1="0" y1="0" x2="0.8" y2="1">
                <stop offset="0%" stop-color="#363f52"/>
                <stop offset="55%" stop-color="#282f3f"/>
                <stop offset="100%" stop-color="#1e2431"/>
            </linearGradient>
            <linearGradient id="muscleActiveGrad" x1="0" y1="0" x2="0.6" y2="1">
                <stop offset="0%" stop-color="#ff5c6c"/>
                <stop offset="52%" stop-color="#e82b3e"/>
                <stop offset="100%" stop-color="#a81828"/>
            </linearGradient>
        </defs>
    </svg>`;
}

/* ---------- VISTA 1: SFONDO ARCHITETTURALE PULITO (MINIMAL) ---------- */
function buildBackdropHtml() {
    const coachName = adminState.trainer?.name || 'Coach';
    const customDashLogo = adminState.trainer?.dashboard_logo_url || '';
    const todayFormatted = new Date().toLocaleDateString('it-IT', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
    });

    const logoHtml = customDashLogo
        ? `
            <div class="backdrop-logo-custom" aria-hidden="true">
                <img src="${escapeHtml(customDashLogo)}" alt="${escapeHtml(coachName)}" class="backdrop-logo-custom-img">
            </div>
        `
        : `
            <div class="brand-logo-box backdrop-logo-box" aria-hidden="true">
                <img src="./assets/logo.svg" alt="" class="brand-logo-img">
            </div>
        `;

    return `
        <div class="stage-backdrop-hero">
            <div id="dash-grain-bg" class="grain-mass-layer grain-mass-card-layer" aria-hidden="true"></div>
            <div class="backdrop-orb-amber" aria-hidden="true"></div>
            <div class="backdrop-orb-cool" aria-hidden="true"></div>

            <!-- Geometria architettonica ultra-pulita -->
            <svg class="stage-backdrop-svg" viewBox="0 0 800 460" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                <defs>
                    <pattern id="avGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(255,255,255,0.032)" stroke-width="1"/>
                    </pattern>
                    <radialGradient id="avFadeMask" cx="50%" cy="48%" r="54%">
                        <stop offset="0%" stop-color="white" stop-opacity="1"/>
                        <stop offset="68%" stop-color="white" stop-opacity="0.35"/>
                        <stop offset="100%" stop-color="white" stop-opacity="0"/>
                    </radialGradient>
                    <mask id="gridMask">
                        <rect width="800" height="460" fill="url(#avFadeMask)"/>
                    </mask>
                    <linearGradient id="ringStroke" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stop-color="var(--amber, #e2b83b)" stop-opacity="0.34"/>
                        <stop offset="50%" stop-color="#ffffff" stop-opacity="0.06"/>
                        <stop offset="100%" stop-color="#60a5fa" stop-opacity="0.22"/>
                    </linearGradient>
                </defs>

                <rect width="800" height="460" fill="url(#avGrid)" mask="url(#gridMask)"/>

                <!-- Cerchi orbitali minimal -->
                <circle cx="400" cy="222" r="118" fill="none" stroke="url(#ringStroke)" stroke-width="1"/>
                <circle cx="400" cy="222" r="176" fill="none" stroke="rgba(255,255,255,0.045)" stroke-width="1" stroke-dasharray="4 8"/>
                <circle cx="400" cy="222" r="246" fill="none" stroke="rgba(255,255,255,0.028)" stroke-width="1"/>

                <!-- Assi e micro-mirini -->
                <line x1="120" y1="222" x2="680" y2="222" stroke="rgba(255,255,255,0.035)" stroke-width="1"/>
                <line x1="400" y1="36" x2="400" y2="412" stroke="rgba(255,255,255,0.035)" stroke-width="1"/>
                <circle cx="282" cy="222" r="2.5" fill="var(--amber, #e2b83b)" fill-opacity="0.65"/>
                <circle cx="518" cy="222" r="2.5" fill="var(--amber, #e2b83b)" fill-opacity="0.65"/>
            </svg>

            <div class="stage-backdrop-content">
                <span class="backdrop-kicker">
                    <span class="backdrop-kicker-dot"></span>
                    <span>${escapeHtml(todayFormatted)}</span>
                </span>

                ${logoHtml}

                <h2 class="backdrop-title">
                    <span class="backdrop-greeting-line">Bentornato,</span>
                    <span class="backdrop-coach-name">${escapeHtml(coachName)}</span>
                </h2>
            </div>
        </div>
    `;
}

/* ---------- VISTA 2: SVG ANATOMICO ANTERIORE SCOLPITO (260x540) ---------- */
function buildSculptedFrontSvg() {
    return `
    <svg class="body-svg-canvas" viewBox="0 0 260 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Anatomia anteriore">
        <!-- Silhouette base -->
        <g class="body-silhouette">
            <!-- Testa e mandibola -->
            <path d="M130 18 C117 18 111 29 112 44 C113 58 121 69 130 70 C139 69 147 58 148 44 C149 29 143 18 130 18 Z"/>
            <!-- Collo -->
            <path d="M119 66 L141 66 L144 92 L116 92 Z"/>
            <!-- Busto e bacino -->
            <path d="M84 102 C98 92 162 92 176 102 L182 134 L168 186 L166 254 L175 288 L138 292 L130 282 L122 292 L85 288 L94 254 L92 186 L78 134 Z"/>
            <!-- Braccio sinistro + mano -->
            <path d="M78 106 C64 114 58 134 59 156 L50 206 L34 268 L26 286 C25 294 31 301 37 298 L45 284 L48 270 L68 212 L80 158 Z"/>
            <!-- Braccio destro + mano -->
            <path d="M182 106 C196 114 202 134 201 156 L210 206 L226 268 L234 286 C235 294 229 301 223 298 L215 284 L212 270 L192 212 L180 158 Z"/>
            <!-- Gamba sinistra + piede -->
            <path d="M86 286 L124 290 L122 394 L117 416 L118 498 L120 518 C118 525 100 526 95 520 C91 515 95 505 97 498 L87 416 L88 394 Z"/>
            <!-- Gamba destra + piede -->
            <path d="M174 286 L136 290 L138 394 L143 416 L142 498 L140 518 C142 525 160 526 165 520 C169 515 165 505 163 498 L173 416 L172 394 Z"/>
        </g>

        <!-- Dettagli sottili (clavicole + rotule) -->
        <path class="body-detail-line" d="M126 98 Q106 96 86 104 M134 98 Q154 96 174 104"/>
        <ellipse class="body-detail-line" cx="104" cy="404" rx="10" ry="8"/>
        <ellipse class="body-detail-line" cx="156" cy="404" rx="10" ry="8"/>

        <!-- TRAPEZIO (parte anteriore collo/spalle) -->
        <g data-muscle="traps" tabindex="0" role="button" aria-label="Trapezio">
            <path d="M118 82 Q103 91 84 99 L104 102 L120 93 Z"/>
            <path d="M142 82 Q157 91 176 99 L156 102 L140 93 Z"/>
        </g>

        <!-- SPALLE (Deltoidi) -->
        <g data-muscle="shoulders" tabindex="0" role="button" aria-label="Spalle">
            <path d="M84 100 C66 105 57 121 58 144 C61 153 70 156 79 149 C84 134 86 116 88 103 Z"/>
            <path d="M176 100 C194 105 203 121 202 144 C199 153 190 156 181 149 C176 134 174 116 172 103 Z"/>
        </g>

        <!-- PETTORALI -->
        <g data-muscle="chest" tabindex="0" role="button" aria-label="Pettorali">
            <path d="M128 105 L90 105 C83 120 82 140 89 153 C101 163 118 162 128 154 Z"/>
            <path d="M132 105 L170 105 C177 120 178 140 171 153 C159 163 142 162 132 154 Z"/>
        </g>

        <!-- BICIPITI -->
        <g data-muscle="biceps" tabindex="0" role="button" aria-label="Bicipiti">
            <path d="M78 152 C68 164 60 183 56 204 L70 207 C78 190 83 172 82 154 Z"/>
            <path d="M182 152 C192 164 200 183 204 204 L190 207 C182 190 177 172 178 154 Z"/>
        </g>

        <!-- AVAMBRACCI -->
        <g data-muscle="forearms" tabindex="0" role="button" aria-label="Avambracci">
            <path d="M54 209 C45 227 38 248 34 268 L46 270 C54 252 62 232 68 212 Z"/>
            <path d="M206 209 C215 227 222 248 226 268 L214 270 C206 252 198 232 192 212 Z"/>
        </g>

        <!-- ADDOME (Retto 6-pack + Obliqui) -->
        <g data-muscle="abs" tabindex="0" role="button" aria-label="Addome">
            <!-- 6-pack scolpito -->
            <path d="M111 163 L128 160 L128 182 L110 183 Z"/>
            <path d="M149 163 L132 160 L132 182 L150 183 Z"/>
            <path d="M110 187 L128 186 L128 208 L111 208 Z"/>
            <path d="M150 187 L132 186 L132 208 L149 208 Z"/>
            <path d="M112 212 L128 212 L128 233 L114 232 Z"/>
            <path d="M148 212 L132 212 L132 233 L146 232 Z"/>
            <path d="M115 237 L128 237 L128 265 C120 262 116 252 115 237 Z"/>
            <path d="M145 237 L132 237 L132 265 C140 262 144 252 145 237 Z"/>
            <!-- Obliqui laterali -->
            <path d="M92 162 L106 166 L108 242 L95 250 C91 224 90 190 92 162 Z"/>
            <path d="M168 162 L154 166 L152 242 L165 250 C169 224 170 190 168 162 Z"/>
        </g>

        <!-- QUADRICIPITI (Vasto laterale + Retto femorale + Vasto mediale) -->
        <g data-muscle="quads" tabindex="0" role="button" aria-label="Quadricipiti">
            <!-- Sinistro -->
            <path d="M88 276 C79 314 81 356 89 390 L100 388 C98 352 98 312 101 280 Z"/>
            <path d="M104 282 C101 318 102 354 104 388 L113 386 C117 352 117 316 114 286 Z"/>
            <path d="M118 292 L125 296 C126 332 124 366 117 390 L114 386 C118 358 119 324 118 292 Z"/>
            <!-- Destro -->
            <path d="M172 276 C181 314 179 356 171 390 L160 388 C162 352 162 312 159 280 Z"/>
            <path d="M156 282 C159 318 158 354 156 388 L147 386 C143 352 143 316 146 286 Z"/>
            <path d="M142 292 L135 296 C134 332 136 366 143 390 L146 386 C142 358 141 324 142 292 Z"/>
        </g>

        <!-- POLPACCI (profilo laterale/mediale anteriore) -->
        <g data-muscle="calves" tabindex="0" role="button" aria-label="Polpacci">
            <path d="M89 418 C82 442 84 468 94 494 L100 494 C97 468 97 442 98 418 Z"/>
            <path d="M115 420 C121 440 120 462 113 486 L109 486 C112 462 113 442 111 420 Z"/>
            <path d="M171 418 C178 442 176 468 166 494 L160 494 C163 468 163 442 162 418 Z"/>
            <path d="M145 420 C139 440 140 462 147 486 L151 486 C148 462 147 442 149 420 Z"/>
        </g>
    </svg>`;
}

/* ---------- VISTA 2: SVG ANATOMICO POSTERIORE SCOLPITO (260x540) ---------- */
function buildSculptedBackSvg() {
    return `
    <svg class="body-svg-canvas" viewBox="0 0 260 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Anatomia posteriore">
        <!-- Silhouette base -->
        <g class="body-silhouette">
            <!-- Nuca / testa -->
            <path d="M130 18 C117 18 111 29 112 44 C113 58 120 68 130 68 C140 68 147 58 148 44 C149 29 143 18 130 18 Z"/>
            <path d="M119 64 L141 64 L145 92 L115 92 Z"/>
            <!-- Schiena e bacino -->
            <path d="M84 102 C98 92 162 92 176 102 L182 136 L168 192 L166 254 L175 294 L130 304 L85 294 L94 254 L92 192 L78 136 Z"/>
            <!-- Braccia + mani -->
            <path d="M78 106 C64 114 58 134 59 156 L50 206 L34 268 L26 286 C25 294 31 301 37 298 L45 284 L48 270 L68 212 L80 158 Z"/>
            <path d="M182 106 C196 114 202 134 201 156 L210 206 L226 268 L234 286 C235 294 229 301 223 298 L215 284 L212 270 L192 212 L180 158 Z"/>
            <!-- Gambe + piedi -->
            <path d="M86 292 L124 298 L122 396 L117 416 L118 498 L120 518 C118 525 100 526 95 520 C91 515 95 505 97 498 L87 416 L88 396 Z"/>
            <path d="M174 292 L136 298 L138 396 L143 416 L142 498 L140 518 C142 525 160 526 165 520 C169 515 165 505 163 498 L173 416 L172 396 Z"/>
        </g>

        <!-- Linea colonna vertebrale -->
        <line class="body-detail-line" x1="130" y1="82" x2="130" y2="256"/>

        <!-- TRAPEZIO (Rombo superiore/medio/inferiore) -->
        <g data-muscle="traps" tabindex="0" role="button" aria-label="Trapezio">
            <path d="M128 76 L118 82 L86 101 L107 136 L128 184 Z"/>
            <path d="M132 76 L142 82 L174 101 L153 136 L132 184 Z"/>
        </g>

        <!-- SPALLE POSTERIORI -->
        <g data-muscle="shoulders" tabindex="0" role="button" aria-label="Spalle">
            <path d="M84 100 C66 106 57 122 58 144 C61 154 71 156 80 148 C85 133 87 116 88 103 Z"/>
            <path d="M176 100 C194 106 203 122 202 144 C199 154 189 156 180 148 C175 133 173 116 172 103 Z"/>
        </g>

        <!-- DORSALI (Gran dorsale a V + bassa schiena) -->
        <g data-muscle="back" tabindex="0" role="button" aria-label="Dorsali">
            <path d="M88 118 L106 140 L127 188 L127 244 L97 240 C86 202 82 158 88 118 Z"/>
            <path d="M172 118 L154 140 L133 188 L133 244 L163 240 C174 202 178 158 172 118 Z"/>
        </g>

        <!-- TRICIPITI -->
        <g data-muscle="triceps" tabindex="0" role="button" aria-label="Tricipiti">
            <path d="M79 152 C68 164 60 183 56 204 L70 207 C78 190 84 172 83 154 Z"/>
            <path d="M181 152 C192 164 200 183 204 204 L190 207 C182 190 176 172 177 154 Z"/>
        </g>

        <!-- AVAMBRACCI -->
        <g data-muscle="forearms" tabindex="0" role="button" aria-label="Avambracci">
            <path d="M54 209 C45 227 38 248 34 268 L46 270 C54 252 62 232 68 212 Z"/>
            <path d="M206 209 C215 227 222 248 226 268 L214 270 C206 252 198 232 192 212 Z"/>
        </g>

        <!-- GLUTEI -->
        <g data-muscle="glutes" tabindex="0" role="button" aria-label="Glutei">
            <path d="M96 247 L128 250 L128 308 C108 313 91 304 86 286 C85 268 89 256 96 247 Z"/>
            <path d="M164 247 L132 250 L132 308 C152 313 169 304 174 286 C175 268 171 256 164 247 Z"/>
        </g>

        <!-- FEMORALI (Bicipite femorale + Semitendinoso) -->
        <g data-muscle="hamstrings" tabindex="0" role="button" aria-label="Femorali">
            <!-- Sinistro -->
            <path d="M88 310 C83 342 86 372 93 396 L104 396 C104 368 104 338 105 314 Z"/>
            <path d="M108 314 L124 313 C124 344 122 374 115 396 L107 396 C108 368 108 340 108 314 Z"/>
            <!-- Destro -->
            <path d="M172 310 C177 342 174 372 167 396 L156 396 C156 368 156 338 155 314 Z"/>
            <path d="M152 314 L136 313 C136 344 138 374 145 396 L153 396 C152 368 152 340 152 314 Z"/>
        </g>

        <!-- POLPACCI (Gastrocnemio doppio capo + Soleo) -->
        <g data-muscle="calves" tabindex="0" role="button" aria-label="Polpacci">
            <!-- Sinistro -->
            <path d="M90 416 C82 438 84 464 96 494 L103 494 L103 418 Z"/>
            <path d="M115 416 C122 438 120 464 110 494 L105 494 L105 418 Z"/>
            <!-- Destro -->
            <path d="M170 416 C178 438 176 464 164 494 L157 494 L157 418 Z"/>
            <path d="M145 416 C138 438 140 464 150 494 L155 494 L155 418 Z"/>
        </g>
    </svg>`;
}

function updateDualMuscleHighlight(host) {
    const activeSlug = adminState.hoveredMuscle || adminState.selectedMuscle || 'chest';

    host.querySelectorAll('.body-svg-canvas [data-muscle]').forEach((el) => {
        const isMatch = el.getAttribute('data-muscle') === activeSlug;
        el.classList.toggle('is-active-muscle', isMatch);
    });

    const pill = host.querySelector('#muscle-float-pill');
    if (!pill) return;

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

function bindDualSvgInteractions(host) {
    const dualGrid = host.querySelector('.body-dual-grid');
    if (!dualGrid) return;

    dualGrid.addEventListener('mouseover', (e) => {
        const target = e.target.closest('[data-muscle]');
        if (!target) return;
        const slug = target.getAttribute('data-muscle');
        if (slug && adminState.hoveredMuscle !== slug) {
            adminState.hoveredMuscle = slug;
            adminState.selectedMuscle = slug;
            updateDualMuscleHighlight(host);
        }
    });

    dualGrid.addEventListener('mouseleave', () => {
        adminState.hoveredMuscle = null;
        updateDualMuscleHighlight(host);
    });

    dualGrid.addEventListener('click', (e) => {
        const target = e.target.closest('[data-muscle]');
        if (!target) return;
        const slug = target.getAttribute('data-muscle');
        if (!slug) return;
        adminState.selectedMuscle = slug;
        updateDualMuscleHighlight(host);
        adminHooks.openExercisesForMuscle(slug);
    });

    dualGrid.addEventListener('keydown', (e) => {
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

    // Smonta eventuale canvas WebGL/2D precedente prima di ridisegnare
    const prevLayer = host.querySelector('#dash-grain-bg');
    if (prevLayer) {
        unmountGrainMass(prevLayer);
        unmountCardEffect(prevLayer);
    }

    const mode = getSafeMode(adminState.bodySide);
    adminState.bodySide = mode;
    syncModeButtons();

    if (mode === 'sfondo') {
        host.innerHTML = buildBackdropHtml();

        const cardBg = getAdminAppearance().cardBg;
        const fxHost = host.querySelector('#dash-grain-bg');
        if (fxHost) {
            const { color1, color2 } = getActiveThemeGrainColors();
            if (cardBg === '5') {
                mountGrainMass(fxHost, {
                    color1,
                    color2,
                    density: 'compact',
                    intensity: 0.92,
                    interactive: true,
                });
            } else if (cardBg === '6') {
                mountCursorWave(fxHost, {
                    color1,
                    color2,
                    interactive: true,
                });
            } else if (cardBg === '7') {
                mountVoxelArc(fxHost, {
                    color1,
                    color2,
                    interactive: true,
                });
            }
        }
        return;
    }

    // Modalità BODY: Front + Back affiancati e sincronizzati
    if (!adminState.selectedMuscle) adminState.selectedMuscle = 'chest';

    host.innerHTML = `
        ${buildSharedSvgDefs()}
        <div class="body-dual-wrap">
            <button type="button" id="muscle-float-pill" class="muscle-float-pill"></button>
            <div class="body-dual-grid">
                <div class="body-figure-col">
                    ${buildSculptedFrontSvg()}
                    <span class="body-figure-label">Anteriore</span>
                </div>
                <div class="body-figure-col">
                    ${buildSculptedBackSvg()}
                    <span class="body-figure-label">Posteriore</span>
                </div>
            </div>
            <span class="body-hint-caption">Passa o clicca su un muscolo per aprire gli esercizi collegati</span>
        </div>
    `;

    const pillBtn = host.querySelector('#muscle-float-pill');
    pillBtn?.addEventListener('click', () => {
        const slug = pillBtn.dataset.muscleTarget || adminState.selectedMuscle;
        if (slug) adminHooks.openExercisesForMuscle(slug);
    });

    bindDualSvgInteractions(host);
    updateDualMuscleHighlight(host);
}

export function initBodyMapControls() {
    document.querySelectorAll('[data-body-side]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextMode = getSafeMode(btn.dataset.bodySide);
            if (adminState.bodySide === nextMode) return;
            adminState.bodySide = nextMode;
            adminState.hoveredMuscle = null;
            renderBodyMap();
        });
    });
}