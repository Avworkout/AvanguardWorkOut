/* ====================================================================
   AVANGUARD WORKOUT v3.1 — SPLASH, SYMBIOTE NAV, TEMI, MODALI & EVENTS
   ==================================================================== */

import {
    CLOUD_ENABLED,
    NAV_TABS_ORDER,
    THEMES,
    BACKGROUNDS,
    getResolvedTheme,
    escapeHtml,
} from './config.js';

import {
    switchUser,
    openDislikeModal,
} from './workout.js';

import {
    appState,
    uiRuntime,
    getCurrentUser,
    getUserWeights,
    isLocalDirty,
} from './state.js';

import {
    saveData,
    connectWithCode,
    manualSyncNow,
    syncWithCloud,
    verifySessionAlive,
    updateCloudStatusUi,
    flushPendingCloudOnHide,
} from './sync.js';

import { startRestTimer, syncRestTimerFromClock } from './timer.js';

import {
    renderProgramWeeksSetting,
    addProgramWeek,
    removeProgramWeek,
    renderWorkoutView,
    selectDay,
    openAddDayModal,
    selectNewDayIcon,
    openEditDayModal,
    selectEditDayIcon,
    prepareSingleAdd,
    prepareBulkAdd,
    deleteEx,
    openEditEx,
    syncTopInputsToProgDraft,
    copyProgFromWeekForward,
    handleProgTargetRowInput,
    handleProgRestRowInput,
    toggleDone,
    toggleBlockDone,
    toggleBlockSets,
    handleWeightInputDebounced,
    commitWeightInput,
    handleSetWeightInputDebounced,
    commitSetWeightInput,
    resetBlockSetWeights,
    toggleExerciseNote,
    handleNoteInputDebounced,
    commitNoteInput,
    clearExerciseNote,
    toggleUpFlag,
    jumpToWeek,
    flushPendingWorkoutInputs,
} from './workout.js';

import { renderWeightView, renderWeightChart } from './weight.js';
import { renderReportView } from './report.js';
import { openImportPlanModal, removeAiSelectedFile } from './import-ai.js';

let _symbioteMorphTimer = null;
let _delegatedEventsBound = false;

export function showToast(message, type = 'ok', durationMs = 2800) {
    const host = document.getElementById('client-toast-container');
    if (!host || !message) return;
    const el = document.createElement('div');
    el.className = `client-toast ${type === 'err' ? 'is-err' : 'is-ok'}`;
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => {
        el.style.opacity = '0';
        el.style.transition = 'opacity 180ms ease';
        setTimeout(() => el.remove(), 200);
    }, durationMs);
}

export function showConfirm({ title = 'Conferma', message = '', confirmText = 'Conferma', danger = false } = {}) {
    return new Promise((resolve) => {
        const modal = document.getElementById('client-confirm-modal');
        const titleEl = document.getElementById('client-confirm-title');
        const msgEl = document.getElementById('client-confirm-msg');
        const okBtn = document.getElementById('client-confirm-ok');
        const cancelBtn = document.getElementById('client-confirm-cancel');
        if (!modal || !okBtn || !cancelBtn) {
            resolve(true);
            return;
        }

        if (titleEl) titleEl.textContent = title;
        if (msgEl) msgEl.textContent = message;
        okBtn.textContent = confirmText;
        okBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'} flex-1`;

        const cleanup = (val) => {
            okBtn.removeEventListener('click', onOk);
            cancelBtn.removeEventListener('click', onCancel);
            modal.removeEventListener('click', onBackdrop);
            closeModal('client-confirm-modal');
            resolve(val);
        };
        const onOk = () => cleanup(true);
        const onCancel = () => cleanup(false);
        const onBackdrop = (e) => {
            if (e.target === modal) cleanup(false);
        };

        okBtn.addEventListener('click', onOk);
        cancelBtn.addEventListener('click', onCancel);
        modal.addEventListener('click', onBackdrop);
        openModal('client-confirm-modal');
    });
}

export function updateAccessGate() {
    const hasKey = !!(appState.syncKey && appState.syncKey.trim());
    document.getElementById('client-access-gate')?.classList.toggle('hidden', hasKey);
    document.getElementById('app-header')?.classList.toggle('hidden', !hasKey);
    document.getElementById('app-main')?.classList.toggle('hidden', !hasKey);
    document.getElementById('app-bottom-nav')?.classList.toggle('hidden', !hasKey);
}

export function initPullToRefresh() {
    const indicator = document.getElementById('ptr-indicator');
    const labelEl = document.getElementById('ptr-label');
    if (!indicator) return;

    let startY = 0;
    let pulling = false;
    let ready = false;
    let refreshing = false;

    const reset = () => {
        pulling = false;
        ready = false;
        if (!refreshing) {
            indicator.classList.remove('is-visible');
            indicator.style.transform = '';
        }
    };

    document.addEventListener('touchstart', (e) => {
        if (refreshing || !appState.syncKey || uiRuntime.activeTab !== 'workout') return;
        if (window.scrollY > 2) return;
        if (document.querySelector('.modal-overlay:not(.hidden)')) return;
        if (e.target.closest('input, textarea, select, .day-tabs-strip, .plan-tabs-strip')) return;
        startY = e.touches[0].clientY;
        pulling = true;
        ready = false;
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
        if (!pulling || refreshing) return;
        const dy = e.touches[0].clientY - startY;
        if (dy <= 10 || window.scrollY > 2) {
            reset();
            return;
        }
        const pull = Math.min(dy * 0.45, 76);
        ready = pull >= 54;
        indicator.classList.add('is-visible');
        indicator.style.transform = `translate3d(-50%, ${Math.round(pull - 24)}px, 0) scale(1)`;
        if (labelEl) labelEl.textContent = ready ? 'Rilascia per aggiornare' : 'Trascina per aggiornare';
    }, { passive: true });

    document.addEventListener('touchend', async () => {
        if (!pulling) return;
        const shouldRefresh = ready && !refreshing;
        pulling = false;
        ready = false;

        if (!shouldRefresh) {
            reset();
            return;
        }

        refreshing = true;
        indicator.style.transform = '';
        indicator.classList.add('is-refreshing');
        if (labelEl) labelEl.textContent = 'Aggiornamento...';
        try {
            await manualSyncNow();
        } finally {
            setTimeout(() => {
                refreshing = false;
                indicator.classList.remove('is-refreshing', 'is-visible');
                if (labelEl) labelEl.textContent = 'Trascina per aggiornare';
            }, 350);
        }
    }, { passive: true });
}

export function initSplashScreen() {
    const splash = document.getElementById('avanguard-splash');
    if (!splash) return;

    let dismissed = false;
    const dismiss = () => {
        if (dismissed) return;
        dismissed = true;
        splash.classList.add('is-leaving');
        setTimeout(() => splash.remove(), 380);
    };

    splash.addEventListener('click', dismiss, { once: true });
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    setTimeout(dismiss, reducedMotion ? 600 : 1850);
}

export function renderApp() {
    updateAccessGate();
    renderProgramWeeksSetting();

    const weekDisplay = document.getElementById('week-display');
    if (weekDisplay) {
        weekDisplay.innerText = appState.week;
        weekDisplay.closest('.week-pill')?.classList.toggle('is-week0', appState.week === 0);
    }

    const userSelector = document.getElementById('user-selector');
    if (userSelector) {
        userSelector.innerHTML = '';
        if (appState.users.length === 0) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = '— Nessun profilo —';
            userSelector.appendChild(opt);
        } else {
            appState.users.forEach(user => {
                const opt = document.createElement('option');
                opt.value = user.id;
                opt.textContent = user.name;
                if (user.id === appState.currentUserId) opt.selected = true;
                userSelector.appendChild(opt);
            });
        }
    }

    const currentUser = getCurrentUser();
    const headerName = document.getElementById('header-user-name');
    if (headerName) headerName.textContent = currentUser ? currentUser.name : 'Tocca per configurare';

    const headerLogo = document.getElementById('header-brand-logo');
    if (headerLogo) {
        const customLogo = typeof appState.coachLogoUrl === 'string' ? appState.coachLogoUrl.trim() : '';
        const targetSrc = customLogo || 'assets/logo.png';
        if (headerLogo.dataset.currentSrc !== targetSrc) {
            headerLogo.dataset.currentSrc = targetSrc;
            headerLogo.onerror = () => {
                headerLogo.onerror = null;
                headerLogo.src = 'assets/logo.png';
                headerLogo.className = 'w-full h-full object-cover';
            };
            headerLogo.src = targetSrc;
        }
        headerLogo.className = customLogo
            ? 'w-full h-full object-contain p-1'
            : 'w-full h-full object-cover';
    }

    const curW = getUserWeights()['w' + appState.week];
    const navWeightLbl = document.getElementById('nav-weight-label');
    if (navWeightLbl) navWeightLbl.textContent = curW != null ? `${curW.toFixed(1)} kg` : 'Peso';

    renderWorkoutView(currentUser);

    if (uiRuntime.activeTab === 'weight') renderWeightView();
    if (uiRuntime.activeTab === 'report') renderReportView();
}

function updateSymbioteNav(tab, animate = true) {
    const navInner = document.getElementById('bottom-nav-inner');
    if (!navInner) return;

    const idx = NAV_TABS_ORDER.indexOf(tab);
    const safeIdx = idx >= 0 ? idx : 0;

    if (animate) {
        if (_symbioteMorphTimer) clearTimeout(_symbioteMorphTimer);
        navInner.classList.add('is-morphing');
        navInner.style.setProperty('--nav-idx', String(safeIdx));
        _symbioteMorphTimer = setTimeout(() => {
            navInner.classList.remove('is-morphing');
            _symbioteMorphTimer = null;
        }, 240);
    } else {
        navInner.classList.remove('is-morphing');
        navInner.style.setProperty('--nav-idx', String(safeIdx));
    }
}

export function switchTab(tab, scrollToId = null) {
    const prevTab = uiRuntime.activeTab;
    uiRuntime.activeTab = tab;
    closeAllPopovers();

    document.querySelectorAll('.app-view').forEach(sec => sec.classList.add('hidden'));
    const target = document.getElementById(`view-${tab}`);
    if (target) target.classList.remove('hidden');

    document.querySelectorAll('[data-nav-tab]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.navTab === tab);
    });

    updateSymbioteNav(tab, prevTab !== tab);

    if (tab === 'weight') {
        renderWeightView();
    } else if (tab === 'report') {
        renderReportView();
    }

    if (scrollToId) {
        setTimeout(() => {
            document.getElementById(scrollToId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 60);
    } else {
        window.scrollTo({ top: 0, behavior: 'instant' });
    }
}

export function renderThemeSwatches() {
    const grid = document.getElementById('theme-swatches-grid');
    if (!grid) return;
    grid.innerHTML = Object.entries(THEMES).map(([key, t]) => {
        const dotColor = t.dot || (t.adaptive ? 'linear-gradient(135deg, #f4f4f5 50%, #18181b 50%)' : t[500]);
        return `
            <button type="button" data-color-swatch="${escapeHtml(key)}" data-action="set-theme" data-theme-key="${escapeHtml(key)}" class="theme-card-btn">
                <span class="theme-dot" style="background: ${dotColor};"></span>
                <span>${escapeHtml(t.label)}</span>
            </button>
        `;
    }).join('');
}

export function applyTheme() {
    const t = getResolvedTheme(appState.theme, appState.mode);
    const root = document.documentElement;
    root.style.setProperty('--brand-400', t[400]);
    root.style.setProperty('--brand-500', t[500]);
    root.style.setProperty('--brand-600', t[600]);
    root.style.setProperty('--brand-700', t[700]);
    root.style.setProperty('--brand-rgb', t.rgb);
    root.style.setProperty('--brand-contrast', t.contrast || '#ffffff');
    root.style.setProperty('--brand-50',  `rgba(${t.rgb}, .09)`);
    root.style.setProperty('--brand-100', `rgba(${t.rgb}, .16)`);
    root.style.setProperty('--brand-200', `rgba(${t.rgb}, .30)`);

    document.querySelectorAll('[data-color-swatch]').forEach(el => {
        el.classList.toggle('active', el.dataset.colorSwatch === appState.theme);
    });
    if (uiRuntime.activeTab === 'weight') setTimeout(renderWeightChart, 20);
}

export function applyMode() {
    document.documentElement.setAttribute('data-theme', appState.mode || 'dark');
    document.querySelectorAll('[data-mode-btn]').forEach(el => {
        el.classList.toggle('active', el.dataset.modeBtn === appState.mode);
    });
}

export function applyBackground() {
    const raw = Number(appState.bgStyle);
    const bgId = (Number.isInteger(raw) && raw >= 1 && raw <= BACKGROUNDS.length) ? raw : 1;
    appState.bgStyle = bgId;

    document.documentElement.setAttribute('data-bg', String(bgId));

    const current = BACKGROUNDS.find(b => b.id === bgId) || BACKGROUNDS[0];
    const nameEl = document.getElementById('bg-selector-name');
    const subEl = document.getElementById('bg-selector-sub');
    const dotsEl = document.getElementById('bg-selector-dots');

    if (nameEl) nameEl.textContent = current.name;
    if (subEl) subEl.textContent = current.desc;
    if (dotsEl) {
        dotsEl.innerHTML = BACKGROUNDS.map(b =>
            `<span class="bg-dot ${b.id === bgId ? 'active' : ''}"></span>`
        ).join('');
    }
}

export function applyAppearance() {
    applyMode();
    applyTheme();
    applyBackground();
}

export function setTheme(colorKey) {
    appState.theme = colorKey;
    applyTheme();
    saveData();
}

export function setMode(mode) {
    appState.mode = mode;
    applyMode();
    applyTheme();
    saveData();
}

export function cycleBackground(delta) {
    const total = BACKGROUNDS.length;
    const current = Number.isInteger(appState.bgStyle) ? appState.bgStyle : 1;
    const next = ((current - 1 + delta + total) % total) + 1;
    appState.bgStyle = next;
    applyBackground();
    saveData();
}

export function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('hidden');
    el.classList.add('flex');
}

export function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('hidden');
    el.classList.remove('flex');
}

export function toggleExMenu(event, popId) {
    event.stopPropagation();
    const el = document.getElementById(popId);
    if (!el) return;
    const wasHidden = el.classList.contains('hidden');
    closeAllPopovers();
    if (wasHidden) {
        el.classList.remove('hidden');
        el.closest('.ex-card')?.classList.add('popover-open');
        uiRuntime.openPopoverId = popId;
    }
}

export function closeAllPopovers() {
    if (uiRuntime.openPopoverId) {
        const el = document.getElementById(uiRuntime.openPopoverId);
        el?.classList.add('hidden');
        el?.closest('.ex-card')?.classList.remove('popover-open');
        uiRuntime.openPopoverId = null;
    }
}

export function setupDelegatedEvents() {
    if (_delegatedEventsBound) return;
    _delegatedEventsBound = true;

    document.getElementById('access-gate-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const inp = document.getElementById('access-gate-input');
        const btn = document.getElementById('access-gate-submit');
        const errBox = document.getElementById('access-gate-error');
        if (errBox) { errBox.textContent = ''; errBox.classList.add('hidden'); }
        if (btn) { btn.disabled = true; btn.textContent = 'Verifica in corso...'; }
        try {
            const res = await connectWithCode(inp?.value || '');
            if (!res.ok && errBox) {
                errBox.textContent = res.error;
                errBox.classList.remove('hidden');
                inp?.focus();
            }
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Connetti scheda'; }
        }
    });

    document.addEventListener('click', (e) => {
        if (e.target.classList?.contains('modal-overlay')) {
            e.target.classList.add('hidden');
            e.target.classList.remove('flex');
            return;
        }

        const actionEl = e.target.closest('[data-action]');
        if (actionEl) {
            const action = actionEl.dataset.action;
            switch (action) {
                case 'select-day':
                    selectDay(actionEl.dataset.dayId);
                    return;

                case 'open-dislike':
                    openDislikeModal(actionEl.dataset.dayId, actionEl.dataset.exId);
                    return;
                case 'open-add-day':
                    openAddDayModal();
                    return;
                case 'open-edit-day':
                    openEditDayModal(actionEl.dataset.dayId);
                    return;
                case 'switch-plan':
                    if (actionEl.dataset.userId && actionEl.dataset.userId !== appState.currentUserId) {
                        switchUser(actionEl.dataset.userId);
                    }
                    return;

                case 'toggle-block-sets': {
                    const bIdx = parseInt(actionEl.dataset.blockIndex, 10);
                    const sCnt = parseInt(actionEl.dataset.setCount, 10) || 2;
                    if (!isNaN(bIdx)) toggleBlockSets(actionEl.dataset.logKey, bIdx, sCnt);
                    return;
                }
                case 'reset-block-sets': {
                    const bIdx = parseInt(actionEl.dataset.blockIndex, 10);
                    const sCnt = parseInt(actionEl.dataset.setCount, 10) || 2;
                    if (!isNaN(bIdx)) resetBlockSetWeights(actionEl.dataset.logKey, bIdx, sCnt);
                    return;
                }
                case 'prepare-single-add':
                    prepareSingleAdd(actionEl.dataset.dayId);
                    return;
                case 'prepare-bulk-add':
                    prepareBulkAdd(actionEl.dataset.dayId);
                    return;
                case 'start-rest':
                    startRestTimer(
                        actionEl.dataset.exName || 'Recupero',
                        actionEl.dataset.blockLabel || '',
                        actionEl.dataset.restStr || ''
                    );
                    return;
                case 'toggle-note':
                    toggleExerciseNote(actionEl.dataset.logKey);
                    return;
                case 'clear-note':
                    clearExerciseNote(actionEl.dataset.logKey);
                    return;
                case 'toggle-up':
                    toggleUpFlag(actionEl.dataset.logKey);
                    return;
                case 'toggle-ex-menu':
                    toggleExMenu(e, actionEl.dataset.popoverId);
                    return;
                case 'edit-ex':
                    closeAllPopovers();
                    openEditEx(actionEl.dataset.dayId, actionEl.dataset.exId);
                    return;
                case 'delete-ex':
                    closeAllPopovers();
                    deleteEx(actionEl.dataset.dayId, actionEl.dataset.exId);
                    return;
                case 'select-new-day-icon':
                    selectNewDayIcon(actionEl.dataset.iconKey);
                    return;
                case 'select-edit-day-icon':
                    selectEditDayIcon(actionEl.dataset.iconKey);
                    return;
                case 'set-theme':
                    setTheme(actionEl.dataset.themeKey);
                    return;
                case 'cycle-bg': {
                    const delta = parseInt(actionEl.dataset.delta, 10);
                    if (!isNaN(delta)) cycleBackground(delta);
                    return;
                }
                case 'add-program-week':
                    addProgramWeek();
                    return;
                case 'remove-program-week':
                    removeProgramWeek();
                    return;
                case 'jump-week': {
                    const w = parseInt(actionEl.dataset.week, 10);
                    if (!isNaN(w)) jumpToWeek(w);
                    return;
                }
                case 'open-import-plan':
                    openImportPlanModal();
                    return;
                case 'open-cloud-settings':
                    switchTab('settings', 'cloud-section');
                    return;
                case 'prog-fill-forward': {
                    const pw = parseInt(actionEl.dataset.progWeek, 10);
                    if (!isNaN(pw)) copyProgFromWeekForward(actionEl.dataset.progPrefix, pw);
                    return;
                }
                case 'remove-ai-file': {
                    const idx = parseInt(actionEl.dataset.fileIndex, 10);
                    if (!isNaN(idx)) removeAiSelectedFile(idx);
                    return;
                }
                case 'add-more-photos':
                    document.getElementById('import-photo-file')?.click();
                    return;
                case 'toggle-block': {
                    if (e.target.closest('.weight-pill, .rest-pill, input, button, a, label')) return;
                    const bIdx = parseInt(actionEl.dataset.blockIndex, 10);
                    const bCnt = parseInt(actionEl.dataset.blockCount, 10) || 1;
                    if (!isNaN(bIdx)) toggleBlockDone(actionEl.dataset.logKey, bIdx, bCnt);
                    return;
                }
                default:
                    break;
            }
        }

        if (uiRuntime.openPopoverId && !e.target.closest('.ex-popover')) {
            closeAllPopovers();
        }
    });

    document.addEventListener('input', (e) => {
        const target = e.target;
        if (!target || !target.matches) return;
        if (target.matches('input[data-weight-input="1"]')) {
            handleWeightInputDebounced(target);
        } else if (target.matches('input[data-set-weight-input="1"]')) {
            handleSetWeightInputDebounced(target);
        } else if (target.matches('textarea[data-note-input="1"]')) {
            handleNoteInputDebounced(target);
        } else if (target.matches('input[data-rest-prefix][data-rest-idx]')) {
            syncTopInputsToProgDraft(target.dataset.restPrefix);
        } else if (target.matches('input[data-prog-target="1"]')) {
            handleProgTargetRowInput(target);
        } else if (target.matches('input[data-prog-rest-idx]')) {
            handleProgRestRowInput(target);
        }
    });

    document.addEventListener('change', (e) => {
        const target = e.target;
        if (!target || !target.matches) return;
        if (target.matches('input[data-action="toggle-done"]')) {
            const bCnt = parseInt(target.dataset.blockCount, 10) || 1;
            toggleDone(target.dataset.logKey, target.checked, bCnt);
        } else if (target.matches('input[data-weight-input="1"]')) {
            commitWeightInput(target);
        } else if (target.matches('input[data-set-weight-input="1"]')) {
            commitSetWeightInput(target);
        } else if (target.matches('textarea[data-note-input="1"]')) {
            commitNoteInput(target);
        }
    });

    document.addEventListener('focusout', (e) => {
        const target = e.target;
        if (!target || !target.matches) return;
        if (target.matches('input[data-weight-input="1"]')) {
            commitWeightInput(target);
        } else if (target.matches('input[data-set-weight-input="1"]')) {
            commitSetWeightInput(target);
        } else if (target.matches('textarea[data-note-input="1"]')) {
            commitNoteInput(target);
        }
    });

    document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState === 'hidden') {
            if (flushPendingWorkoutInputs()) saveData();
            flushPendingCloudOnHide();
        } else if (document.visibilityState === 'visible') {
            syncRestTimerFromClock();
            if (CLOUD_ENABLED && appState.syncKey && navigator.onLine) {
                const isTyping = !!document.activeElement?.matches?.('input, textarea');
                if (!isLocalDirty() && !isTyping) {
                    const syncRes = await syncWithCloud();
                    if (syncRes.action === 'pulled') renderApp();
                } else {
                    verifySessionAlive({ force: true });
                }
            }
        }
    });

    window.addEventListener('focus', () => {
        syncRestTimerFromClock();
        if (CLOUD_ENABLED && appState.syncKey && navigator.onLine) {
            verifySessionAlive();
        }
    });

    window.addEventListener('online', async () => {
        if (CLOUD_ENABLED && appState.syncKey) {
            const syncRes = await syncWithCloud();
            if (syncRes.action === 'pulled') {
                renderApp();
            }
        }
    });

    window.addEventListener('offline', () => {
        if (CLOUD_ENABLED && appState.syncKey) {
            updateCloudStatusUi('offline');
        }
    });
}