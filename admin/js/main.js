/* ====================================================================
   AVANGUARD PT v3.1 — ENTRY POINT, ROUTER VISTE & BOOTSTRAP ADMIN
   ==================================================================== */

import { adminState, registerAdminHooks, closeModal, showToast } from './state.js';
import { initAuth, restoreTrainerSession } from './auth.js';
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
} from './plan-editor.js';
import {
    refreshCalendar,
    renderCalendarView,
    initCalendarEvents,
} from './calendar.js';

const VIEWS = ['dashboard', 'exercises', 'archive', 'plan-editor', 'calendar'];

export function navigateTo(viewName) {
    const target = VIEWS.includes(viewName) ? viewName : 'dashboard';
    adminState.activeView = target;

    VIEWS.forEach((v) => {
        document.getElementById(`view-${v}`)?.classList.toggle('hidden', v !== target);
    });

    // Evidenzia voce nel dock slim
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
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
}

function openExercisesForMuscle(muscleSlug) {
    adminState.exerciseFilters.muscle = muscleSlug || 'all';
    navigateTo('exercises');
}

async function bootstrapTrainerWorkspace() {
    try {
        await Promise.all([
            loadAllExerciseData(),
            refreshDashboard(),
            refreshArchive(),
            refreshCalendar(),
        ]);
        navigateTo('dashboard');
        renderBodyMap();
    } catch (err) {
        showToast(err.message || 'Errore caricamento dati iniziali.', 'err');
    }
}

function initGlobalNavigationAndModals() {
    // Click su link [data-nav] (topbar, dock, pulsante indietro)
    document.addEventListener('click', (e) => {
        const navBtn = e.target.closest('[data-nav]');
        if (navBtn) {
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

    // Tasto Escape chiude eventuali modali aperti
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => m.classList.add('hidden'));
    });
}

// Registra i callback condivisi tra moduli
registerAdminHooks({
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
});

document.addEventListener('DOMContentLoaded', async () => {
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