/* ====================================================================
   AVANGUARD WORKOUT v3.1 — ENTRY POINT CLIENT (ES MODULE)
   ==================================================================== */

import { CLOUD_ENABLED, STORAGE_KEY } from './config.js';
import { appState, registerHooks, mergeStateSafely } from './state.js';
import {
    syncWithCloud,
    startSessionWatch,
    saveCloudKey,
    manualSyncNow,
    disconnectAccount,
    updateCloudStatusUi,
} from './sync.js';
import {
    toggleRestTimerPause,
    adjustRestTimer,
    stopRestTimer,
} from './timer.js';
import {
    openAddDayModal,
    autoSelectIconForNewDay,
    saveDay,
    saveEditDay,
    deleteCurrentEditDay,
    switchUser,
    saveUser,
    openEditUserModal,
    updateUser,
    deleteUser,
    handleExerciseTargetInput,
    toggleProgAccordion,
    setEditScope,
    saveSingleExercise,
    saveBulkExercises,
    saveEditEx,
    changeWeek,
    flushPendingWorkoutInputs,
    saveDislikeFeedback,
    removeDislikeFeedback,
} from './workout.js';
import { saveWeightAndGoal } from './weight.js';
import {
    generateReport,
    copyExport,
    onCalcExerciseChange,
    setCalcMode,
    updateLoadCalculator,
} from './report.js';
import {
    openImportPlanModal,
    closeImportPlanModal,
    switchImportPlanTab,
    resetPdfImportState,
    handleAiFilesSelected,
    analyzePdfWithAi,
    updateImportPlanPreview,
    executeImportPlan,
} from './import-ai.js';
import { downloadPDF } from './pdfexp.js';
import {
    initSplashScreen,
    renderApp,
    switchTab,
    renderThemeSwatches,
    applyAppearance,
    setTheme,
    setMode,
    openModal,
    closeModal,
    closeAllPopovers,
    setupDelegatedEvents,
    showToast,
    showConfirm,
    initPullToRefresh,
} from './ui.js';

// Collega i callback condivisi tra i moduli (zero import circolari)
registerHooks({
    renderApp,
    applyAppearance,
    switchTab,
    openModal,
    closeModal,
    closeAllPopovers,
    stopRestTimer,
    flushPendingInputs: flushPendingWorkoutInputs,
    showToast,
    showConfirm,
});

// Espone gli handler richiamati dagli attributi inline di index.html
Object.assign(window, {
    switchTab,
    changeWeek,
    saveWeightAndGoal,
    generateReport,
    copyExport,
    downloadPDF,
    setCalcMode,
    onCalcExerciseChange,
    updateLoadCalculator,
    switchUser,
    openEditUserModal,
    openModal,
    closeModal,
    openImportPlanModal,
    closeImportPlanModal,
    switchImportPlanTab,
    updateImportPlanPreview,
    handleAiFilesSelected,
    resetPdfImportState,
    analyzePdfWithAi,
    executeImportPlan,
    openAddDayModal,
    autoSelectIconForNewDay,
    saveDay,
    saveEditDay,
    deleteCurrentEditDay,
    saveUser,
    updateUser,
    deleteUser,
    handleExerciseTargetInput,
    toggleProgAccordion,
    setEditScope,
    saveSingleExercise,
    saveBulkExercises,
    saveEditEx,
    setTheme,
    setMode,
    saveCloudKey,
    manualSyncNow,
    disconnectAccount,
    adjustRestTimer,
    toggleRestTimerPause,
    stopRestTimer,
    saveDislikeFeedback,
    removeDislikeFeedback,
});

async function init() {
    initSplashScreen();

    const warningEl = document.getElementById('cloud-warning');
    if (warningEl && CLOUD_ENABLED) warningEl.classList.add('hidden');

    const savedData = localStorage.getItem(STORAGE_KEY);
    if (savedData) {
        try {
            mergeStateSafely(JSON.parse(savedData));
        } catch (e) {
            console.error('Errore lettura localStorage:', e);
        }
    }

    const cloudInput = document.getElementById('cloud-sync-key');
    if (cloudInput) cloudInput.value = appState.syncKey || '';

    renderThemeSwatches();
    applyAppearance();
    setupDelegatedEvents();
    initPullToRefresh();
    startSessionWatch();
    renderApp();

    if (CLOUD_ENABLED && appState.syncKey) {
        if (navigator.onLine) {
            const syncRes = await syncWithCloud();
            if (syncRes.action === 'pulled') {
                renderApp();
            }
        } else {
            updateCloudStatusUi('offline');
        }
    } else {
        updateCloudStatusUi('ok');
    }
}

document.addEventListener('DOMContentLoaded', init);