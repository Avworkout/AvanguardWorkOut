/* ====================================================================
   AVANGUARD PT v3.1 — ENTRY POINT, ROUTER VISTE & BOOTSTRAP ADMIN
   ==================================================================== */

import { adminState, registerAdminHooks, closeModal, showToast,loadSwrCache } from './state.js';
import { initAuth, restoreTrainerSession, logoutTrainer } from './auth.js';
import { initBodyMapControls, renderBodyMap } from './body-map.js';
import {
    loadAllExerciseData,
    loadCustomExercises,
    renderExercisesView,
    initExercisesEvents,
} from './exercises.js';
import {
    refreshDashboard,
    renderDashboardView,
    initDashboardEvents,
    setNotificationsOverlayOpen,
    startLiveSync, 
    stopLiveSync
} from './dashboard.js';
import {
    refreshArchive,
    renderArchiveView,
    openClientModal,
    showCodeRevealModal,
    initArchiveEvents,
} from './archive.js';
import {
    openPlanEditorForClient,
    insertExerciseIntoEditor,
    initPlanEditorEvents,
    flushPlanDraftNow,
} from './plan-editor.js';
import {
    refreshCalendar,
    renderCalendarView,
    initCalendarEvents,
} from './calendar.js';
import { initSettings, renderSettingsView } from './settings.js';

const VIEWS = ['dashboard', 'exercises', 'archive', 'plan-editor', 'calendar', 'settings'];

export function navigateTo(viewName, { force = false } = {}) {
    const target = VIEWS.includes(viewName) ? viewName : 'dashboard';

    if (
        !force &&
        adminState.activeView === 'plan-editor' &&
        target !== 'plan-editor' &&
        adminState.editor.isDirty
    ) {
        if (!confirm('Hai modifiche non salvate nella scheda. Uscire comunque?')) {
            return;
        }
        flushPlanDraftNow();
        adminState.editor.isDirty = false;
    }

    adminState.activeView = target;

    if (target !== 'dashboard') {
        setNotificationsOverlayOpen(false);
    }

    VIEWS.forEach((v) => {
        document.getElementById(`view-${v}`)?.classList.toggle('hidden', v !== target);
    });

    const navMatch = target === 'plan-editor' ? 'archive' : target;
    document.querySelectorAll('.slim-dock [data-nav]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.nav === navMatch);
    });

    if (target === 'dashboard') {
        renderDashboardView();
    } else if (target === 'exercises') {
        renderExercisesView();
    } else if (target === 'archive') {
        renderArchiveView();
    } else if (target === 'calendar') {
        renderCalendarView();
    } else if (target === 'settings') {
        renderSettingsView();
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
}

function openExercisesForMuscle(muscleSlug) {
    adminState.exerciseFilters.muscle = muscleSlug || 'all';
    navigateTo('exercises');
}

async function bootstrapTrainerWorkspace() {
    const cached = loadSwrCache(adminState.trainer?.id);
    if (cached) {
        if (cached.dashboard) adminState.dashboard = { ...adminState.dashboard, ...cached.dashboard };
        if (Array.isArray(cached.clients)) adminState.clients = cached.clients;
    }

    // Attiva gli skeleton solo per le sezioni ancora vuote
    adminState.loading.dashboard = !cached?.dashboard;
    adminState.loading.archive = !Array.isArray(cached?.clients);
    adminState.loading.exercises = adminState.baseExercises.length === 0;
    adminState.loading.calendar = adminState.calendar.templates.length === 0 && adminState.calendar.entries.length === 0;

    // Apre subito la Dashboard (0ms: mostra cache o skeleton + card centrale live)
    navigateTo('dashboard', { force: true });

    const results = await Promise.allSettled([
        refreshDashboard({ silent: false, force: true }),
        refreshArchive(),
        loadAllExerciseData(),
        refreshCalendar({ force: true }),
    ]);

    const failed = results.filter(r => r.status === 'rejected');
    if (failed.length > 0 && !cached) {
        showToast('Alcuni dati non si sono caricati. Riprova tra poco.', 'err');
    }

    startLiveSync();
}

function initGlobalNavigationAndModals() {
    document.addEventListener('click', (e) => {
        const navBtn = e.target.closest('[data-nav]');
        if (navBtn) {
            if (navBtn.dataset.nav === 'archive') {
                adminState.selectedClientId = null;
                adminState.archiveViewMode = 'grid';
            }
            navigateTo(navBtn.dataset.nav);
            return;
        }

        const closeBtn = e.target.closest('[data-close-modal]');
        if (closeBtn) {
            closeModal(closeBtn.dataset.closeModal);
            return;
        }

        if (e.target.classList?.contains('modal-backdrop')) {
            e.target.classList.add('hidden');
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => m.classList.add('hidden'));
    });
}

registerAdminHooks({
    stopLiveSync,
    navigateTo,
    refreshDashboard,
    refreshArchive,
    refreshExercises: async () => {
        await loadCustomExercises();
        if (adminState.activeView === 'exercises') renderExercisesView();
        if (adminState.activeView === 'dashboard') renderBodyMap();
    },
    refreshCalendar,
    openClientModal,
    openPlanEditorForClient,
    openExercisesForMuscle,
    insertExerciseIntoEditor,
    showCodeReveal: showCodeRevealModal,
    onUnauthorized: () => {
        logoutTrainer(true);
        showToast('Sessione scaduta o codice revocato. Accedi di nuovo.', 'err');
    },
});

document.addEventListener('DOMContentLoaded', async () => {
    initSettings();
    initGlobalNavigationAndModals();
    initBodyMapControls();
    initDashboardEvents();
    initExercisesEvents();
    initArchiveEvents();
    initPlanEditorEvents();
    initCalendarEvents();

    initAuth(async () => {
        await bootstrapTrainerWorkspace();
    });

    const hasSession = await restoreTrainerSession();
    if (hasSession) {
        await bootstrapTrainerWorkspace();
    }
});