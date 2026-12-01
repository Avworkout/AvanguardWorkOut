/* ====================================================================
   AVANGUARD PT v3.1 — OMONE 3D FISSO A 3 VISTE (UPPER / FRONT / BACK)
   Three.js + GLTFLoader, zero OrbitControls, rendering on-demand
   ==================================================================== */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import {
    adminState,
    adminHooks,
    MUSCLE_LABEL_MAP,
    getExerciseCountByMuscle,
    escapeHtml,
} from './state.js';

const MODEL_URL = './assets/body-3d.glb';
const MODEL_Y_ROTATION = 0; // Se il modello parte di schiena cambia in Math.PI

// Preset inquadrature (regola camZ/camY/targetY se vuoi uno zoom più stretto o largo)
const VIEW_PRESETS = {
    upper: {
        camY: 0.44,
        camZ: 1.65,
        targetY: 0.42,
        rotY: MODEL_Y_ROTATION,
        defaultMuscle: 'chest',
    },
    front: {
        camY: 0.04,
        camZ: 3.70,
        targetY: 0.0,
        rotY: MODEL_Y_ROTATION,
        defaultMuscle: 'chest',
    },
    back: {
        camY: 0.04,
        camZ: 3.70,
        targetY: 0.0,
        rotY: MODEL_Y_ROTATION + Math.PI,
        defaultMuscle: 'back',
    },
};

const VALID_MUSCLES = new Set([
    'chest', 'back', 'shoulders', 'traps',
    'biceps', 'triceps', 'forearms', 'abs',
    'quads', 'hamstrings', 'glutes', 'calves',
]);

// Altezza (%) pillola flottante nelle viste intere (Front / Back)
const PILL_TOP_FULL = {
    traps: 16,
    shoulders: 21,
    chest: 24,
    back: 28,
    biceps: 31,
    triceps: 31,
    abs: 38,
    forearms: 42,
    glutes: 48,
    quads: 58,
    hamstrings: 59,
    calves: 76,
};

// Altezza (%) pillola flottante nella vista zoomata Upper
const PILL_TOP_UPPER = {
    traps: 24,
    shoulders: 36,
    chest: 46,
    biceps: 56,
    triceps: 56,
    abs: 74,
    forearms: 78,
};

// Palette materiale statua grafite + rosso cremisi attivo
const BASE_COLOR = new THREE.Color(0x474f5e);
const ACTIVE_COLOR = new THREE.Color(0xd92638);
const ACTIVE_EMISSIVE = new THREE.Color(0xff2a3e);
const ZERO_EMISSIVE = new THREE.Color(0x000000);

const ctx3d = {
    mounted: false,
    loading: false,
    host: null,
    viewport: null,
    scene: null,
    camera: null,
    renderer: null,
    modelPivot: null,
    resizeObserver: null,
    clickableMeshes: [],
    muscleMaterials: new Map(),
    raycaster: new THREE.Raycaster(),
    pointerNdc: new THREE.Vector2(),
    rafId: null,
    lastActiveSlug: null,

    // Stato corrente e target per animazione fluida tra Upper / Front / Back
    cur: { camY: 0.44, camZ: 1.65, targetY: 0.42, rotY: MODEL_Y_ROTATION },
    goal: { camY: 0.44, camZ: 1.65, targetY: 0.42, rotY: MODEL_Y_ROTATION },
};

function getSafeViewKey(raw) {
    return VIEW_PRESETS[raw] ? raw : 'upper';
}

function normalizeSlotName(rawName) {
    if (!rawName) return null;
    const clean = String(rawName).trim().toLowerCase().replace(/\.\d+$/, '');
    return VALID_MUSCLES.has(clean) ? clean : null;
}

function createStatueMaterial() {
    return new THREE.MeshStandardMaterial({
        color: BASE_COLOR.clone(),
        roughness: 0.60,
        metalness: 0.14,
        emissive: ZERO_EMISSIVE.clone(),
        emissiveIntensity: 0,
    });
}

function applyCameraAndPivot() {
    if (!ctx3d.camera) return;
    ctx3d.camera.position.set(0, ctx3d.cur.camY, ctx3d.cur.camZ);
    ctx3d.camera.lookAt(0, ctx3d.cur.targetY, 0);
    if (ctx3d.modelPivot) {
        ctx3d.modelPivot.rotation.y = ctx3d.cur.rotY;
    }
}

function syncSideButtons() {
    const side = getSafeViewKey(adminState.bodySide);
    document.querySelectorAll('[data-body-side]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.bodySide === side);
    });
}

function updatePillAndHighlight() {
    const activeSlug = adminState.hoveredMuscle || adminState.selectedMuscle;

    if (ctx3d.lastActiveSlug !== activeSlug) {
        ctx3d.lastActiveSlug = activeSlug;
        ctx3d.muscleMaterials.forEach((mat, slug) => {
            const isMatch = !!activeSlug && slug === activeSlug;
            if (isMatch) {
                mat.color.copy(ACTIVE_COLOR);
                mat.emissive.copy(ACTIVE_EMISSIVE);
                mat.emissiveIntensity = 0.68;
                mat.roughness = 0.46;
            } else {
                mat.color.copy(BASE_COLOR);
                mat.emissive.copy(ZERO_EMISSIVE);
                mat.emissiveIntensity = 0;
                mat.roughness = 0.60;
            }
        });
        scheduleRender();
    }

    const pill = ctx3d.host?.querySelector('#muscle-float-pill');
    if (!pill) return;

    if (!activeSlug) {
        pill.classList.add('hidden');
        return;
    }

    const counts = getExerciseCountByMuscle();
    const label = MUSCLE_LABEL_MAP[activeSlug] || activeSlug;
    const count = counts[activeSlug] ?? 0;
    const side = getSafeViewKey(adminState.bodySide);
    const pctTable = side === 'upper' ? PILL_TOP_UPPER : PILL_TOP_FULL;

    pill.dataset.muscleTarget = activeSlug;
    if (window.innerWidth > 780) {
        pill.style.top = `${pctTable[activeSlug] ?? 32}%`;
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

function scheduleRender() {
    if (ctx3d.rafId !== null) return;
    ctx3d.rafId = requestAnimationFrame(tick);
}

function tick() {
    ctx3d.rafId = null;

    if (!ctx3d.renderer || !ctx3d.scene || !ctx3d.camera) return;
    if (adminState.activeView !== 'dashboard') return;

    const ease = 0.14;
    let animating = false;

    const step = (key) => {
        const diff = ctx3d.goal[key] - ctx3d.cur[key];
        if (Math.abs(diff) > 0.002) {
            ctx3d.cur[key] += diff * ease;
            animating = true;
        } else {
            ctx3d.cur[key] = ctx3d.goal[key];
        }
    };

    step('camY');
    step('camZ');
    step('targetY');
    step('rotY');

    applyCameraAndPivot();
    ctx3d.renderer.render(ctx3d.scene, ctx3d.camera);

    if (animating) {
        ctx3d.rafId = requestAnimationFrame(tick);
    }
}

function resizeRenderer() {
    if (!ctx3d.viewport || !ctx3d.renderer || !ctx3d.camera) return;
    const w = ctx3d.viewport.clientWidth;
    const h = ctx3d.viewport.clientHeight;
    if (w < 10 || h < 10) return;

    ctx3d.camera.aspect = w / h;
    ctx3d.camera.updateProjectionMatrix();
    ctx3d.renderer.setSize(w, h, false);
    scheduleRender();
}

function pickMuscleAtEvent(event) {
    if (!ctx3d.viewport || !ctx3d.camera || ctx3d.clickableMeshes.length === 0) return null;
    const rect = ctx3d.viewport.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;

    ctx3d.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    ctx3d.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    ctx3d.raycaster.setFromCamera(ctx3d.pointerNdc, ctx3d.camera);
    const hits = ctx3d.raycaster.intersectObjects(ctx3d.clickableMeshes, false);
    if (hits.length === 0) return null;

    return hits[0].object.userData.muscleSlug || null;
}

function bindPointerInteractions() {
    const vp = ctx3d.viewport;
    if (!vp) return;

    vp.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        const slug = pickMuscleAtEvent(e);
        vp.classList.toggle('is-muscle-hover', !!slug);

        if (slug && adminState.hoveredMuscle !== slug) {
            adminState.hoveredMuscle = slug;
            adminState.selectedMuscle = slug;
            updatePillAndHighlight();
        } else if (!slug && adminState.hoveredMuscle !== null) {
            adminState.hoveredMuscle = null;
            updatePillAndHighlight();
        }
    });

    vp.addEventListener('pointerleave', () => {
        vp.classList.remove('is-muscle-hover');
        if (adminState.hoveredMuscle !== null) {
            adminState.hoveredMuscle = null;
            updatePillAndHighlight();
        }
    });

    vp.addEventListener('click', (e) => {
        const slug = pickMuscleAtEvent(e);
        if (!slug) return;
        adminState.selectedMuscle = slug;
        adminState.hoveredMuscle = slug;
        updatePillAndHighlight();
        adminHooks.openExercisesForMuscle(slug);
    });
}

function setupScene(viewportEl) {
    const scene = new THREE.Scene();

    const w = viewportEl.clientWidth || 340;
    const h = viewportEl.clientHeight || 440;
    const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 50);

    const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.domElement.style.position = 'relative';
    renderer.domElement.style.zIndex = '1';

    viewportEl.appendChild(renderer.domElement);

    // Luci da studio frontali + rim laterali (la statua gira sul posto, quindi illuminano bene anche Back)
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x0b0d12, 1.05);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.7);
    keyLight.position.set(2.2, 2.8, 3.6);
    scene.add(keyLight);

    const fillLeft = new THREE.DirectionalLight(0x93c5fd, 1.1);
    fillLeft.position.set(-2.8, 1.6, 2.2);
    scene.add(fillLeft);

    const rimBack = new THREE.DirectionalLight(0xe2b83b, 0.45);
    rimBack.position.set(2.6, 1.4, -2.6);
    scene.add(rimBack);

    const modelPivot = new THREE.Group();
    scene.add(modelPivot);

    ctx3d.scene = scene;
    ctx3d.camera = camera;
    ctx3d.renderer = renderer;
    ctx3d.modelPivot = modelPivot;

    const initPreset = VIEW_PRESETS[getSafeViewKey(adminState.bodySide)];
    ctx3d.cur = {
        camY: initPreset.camY,
        camZ: initPreset.camZ,
        targetY: initPreset.targetY,
        rotY: initPreset.rotY,
    };
    ctx3d.goal = { ...ctx3d.cur };
    applyCameraAndPivot();
}

function loadBodyGlb(loaderEl) {
    if (ctx3d.loading) return;
    ctx3d.loading = true;

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
        MODEL_URL,
        (gltf) => {
            ctx3d.loading = false;
            const model = gltf.scene;
            const baseMat = createStatueMaterial();
            const detectedSlots = new Set();

            model.traverse((child) => {
                if (!child.isMesh) return;

                const matName = Array.isArray(child.material)
                    ? child.material[0]?.name
                    : child.material?.name;
                const slug = normalizeSlotName(matName) || normalizeSlotName(child.name);

                if (slug) {
                    detectedSlots.add(slug);
                    if (!ctx3d.muscleMaterials.has(slug)) {
                        ctx3d.muscleMaterials.set(slug, createStatueMaterial());
                    }
                    child.material = ctx3d.muscleMaterials.get(slug);
                    child.userData.muscleSlug = slug;
                } else {
                    child.material = baseMat;
                    child.userData.muscleSlug = null;
                }

                ctx3d.clickableMeshes.push(child);
            });

            // Auto-scala (altezza 2.05) e auto-centratura sull'origine
            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());

            const targetHeight = 2.05;
            const scale = size.y > 0 ? targetHeight / size.y : 1;
            model.scale.setScalar(scale);

            model.position.set(
                -center.x * scale,
                -center.y * scale,
                -center.z * scale
            );

            ctx3d.modelPivot.add(model);
            if (loaderEl) loaderEl.remove();

            console.info(
                `[Avanguard 3D] Caricato ${MODEL_URL} — muscoli mappati (${detectedSlots.size}/12):`,
                Array.from(detectedSlots).sort().join(', ')
            );

            ctx3d.lastActiveSlug = null;
            applyCameraAndPivot();
            updatePillAndHighlight();
            resizeRenderer();
            scheduleRender();
        },
        undefined,
        (err) => {
            ctx3d.loading = false;
            console.error('[Avanguard 3D] Errore caricamento body-3d.glb:', err);
            if (loaderEl) {
                loaderEl.innerHTML = `
                    <span style="color:#fca5a5;">Impossibile caricare <code>assets/body-3d.glb</code></span>
                    <span style="font-size:11px;color:var(--text-dim);">Verifica che il file sia nella cartella admin/assets/</span>
                `;
            }
        }
    );
}

export function renderBodyMap() {
    const host = document.getElementById('body-map-host');
    if (!host) return;

    adminState.bodySide = getSafeViewKey(adminState.bodySide);
    syncSideButtons();

    if (ctx3d.mounted && ctx3d.host === host) {
        updatePillAndHighlight();
        resizeRenderer();
        scheduleRender();
        return;
    }

    ctx3d.host = host;
    ctx3d.mounted = true;

    host.innerHTML = `
        <button type="button" id="muscle-float-pill" class="muscle-float-pill hidden"></button>
        <div id="body-3d-viewport" class="body-3d-viewport">
            <div id="body-3d-loader" class="body-3d-loader">
                <span class="body-3d-spinner" aria-hidden="true"></span>
                <span>Caricamento modello 3D...</span>
            </div>
        </div>
        <span class="body-hint-caption">Passa o clicca su un muscolo per aprire i relativi esercizi</span>
    `;

    ctx3d.viewport = host.querySelector('#body-3d-viewport');
    const loaderEl = host.querySelector('#body-3d-loader');

    const pillBtn = host.querySelector('#muscle-float-pill');
    pillBtn?.addEventListener('click', () => {
        const slug = pillBtn.dataset.muscleTarget || adminState.selectedMuscle;
        if (slug) adminHooks.openExercisesForMuscle(slug);
    });

    setupScene(ctx3d.viewport);
    bindPointerInteractions();

    ctx3d.resizeObserver = new ResizeObserver(() => resizeRenderer());
    ctx3d.resizeObserver.observe(ctx3d.viewport);

    loadBodyGlb(loaderEl);
}

export function initBodyMapControls() {
    document.querySelectorAll('[data-body-side]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextSide = getSafeViewKey(btn.dataset.bodySide);
            adminState.bodySide = nextSide;
            syncSideButtons();

            const preset = VIEW_PRESETS[nextSide];
            ctx3d.goal = {
                camY: preset.camY,
                camZ: preset.camZ,
                targetY: preset.targetY,
                rotY: preset.rotY,
            };

            adminState.selectedMuscle = preset.defaultMuscle;
            adminState.hoveredMuscle = null;
            updatePillAndHighlight();
            scheduleRender();
        });
    });
}