/* ====================================================================
   AVANGUARD WORKOUT v3.3 — ENTRY POINT CLIENT (PT-ONLY PULITO)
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
    switchUser,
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
    setupDelegatedEvents,
    showToast,
    showConfirm,
    initPullToRefresh,
} from './ui.js';

registerHooks({
    renderApp,
    applyAppearance,
    switchTab,
    openModal,
    closeModal,
    stopRestTimer,
    flushPendingInputs: flushPendingWorkoutInputs,
    showToast,
    showConfirm,
});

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
    openModal,
    closeModal,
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
            if (syncRes.action === 'pulled' || syncRes.action === 'merged') {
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