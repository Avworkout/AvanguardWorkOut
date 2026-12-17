/* ====================================================================
   AVANGUARD WORKOUT v3.3 — STATO APP, OWNERSHIP MERGE & RUNTIME HOOKS
   ==================================================================== */

import {
    STORAGE_KEY,
    DIRTY_KEY,
    MIN_PROGRAM_WEEKS,
    DEFAULT_PROGRAM_WEEKS,
    MAX_PROGRAM_WEEKS,
    BACKGROUNDS,
} from './config.js';

export let appState = {
    users: [],
    currentUserId: null,
    week: 1,
    totalWeeks: DEFAULT_PROGRAM_WEEKS,
    logs: {},
    dislikes: {},
    pendingDislikes: {},
    bodyWeight: {},
    bodyWeightGoal: {},
    theme: 'yellow',
    mode: 'dark',
    bgStyle: 1,
    focusMode: false,
    coachName: '',
    coachLogoUrl: '',
    syncKey: '',
    carried: {},
    plansUpdatedAt: 0,
    progressUpdatedAt: 0,
    updatedAt: 0,
};

export const uiRuntime = {
    activeTab: 'workout',
    activeDayId: null,
    openNoteKeys: new Set(),
    openSetKeys: new Set(),
    focusExpandedKeys: new Set(),
    currentExportText: '',
    calcMode: '1rm',
};

export const hooks = {
    renderApp: () => {},
    applyAppearance: () => {},
    switchTab: () => {},
    openModal: () => {},
    closeModal: () => {},
    stopRestTimer: () => {},
    flushPendingInputs: () => false,
    showToast: () => {},
    showConfirm: async () => true,
};

export function registerHooks(partial) {
    Object.assign(hooks, partial);
}

export function replaceAppState(nextState) {
    appState = nextState;
}

export function getProgramWeekCount() {
    const cur = getCurrentUser();
    const value = Number(cur?.totalWeeks ?? appState.totalWeeks);
    if (!Number.isInteger(value)) return DEFAULT_PROGRAM_WEEKS;
    return Math.max(MIN_PROGRAM_WEEKS, Math.min(MAX_PROGRAM_WEEKS, value));
}

export function createBlankAppState({ keepAppearance = true } = {}) {
    return {
        users: [],
        currentUserId: null,
        week: 1,
        totalWeeks: DEFAULT_PROGRAM_WEEKS,
        logs: {},
        dislikes: {},
        pendingDislikes: {},
        bodyWeight: {},
        bodyWeightGoal: {},
        theme: keepAppearance ? (appState.theme || 'yellow') : 'yellow',
        mode: keepAppearance ? (appState.mode || 'dark') : 'dark',
        bgStyle: keepAppearance ? (appState.bgStyle || 1) : 1,
        focusMode: keepAppearance ? !!appState.focusMode : false,
        coachName: '',
        coachLogoUrl: '',
        syncKey: '',
        carried: {},
        plansUpdatedAt: 0,
        progressUpdatedAt: 0,
        updatedAt: 0,
    };
}

/** Riapplica sopra un elenco di segnalazioni le azioni non ancora confermate dal server. */
export function applyPendingDislikes(dislikes, pending) {
    const out = { ...(dislikes || {}) };
    for (const [key, change] of Object.entries(pending || {})) {
        if (change.action === 'remove') {
            delete out[key];
        } else {
            const { action, at, ...item } = change;
            out[key] = { ...item, updatedAt: at };
        }
    }
    return out;
}

/** Mette in coda un'azione dell'atleta su una segnalazione (l'ultima per chiave sostituisce le precedenti). */
export function queueDislikeChange(key, action, item = {}) {
    // Sempre successiva alla versione vista dall'atleta, anche se l'orologio del dispositivo è indietro
    const prevTs = Number(appState.dislikes?.[key]?.updatedAt) || 0;
    const at = Math.max(Date.now(), prevTs + 1);
    appState.pendingDislikes = { ...(appState.pendingDislikes || {}), [key]: { ...item, action, at } };
    appState.dislikes = applyPendingDislikes(appState.dislikes, appState.pendingDislikes);
}

export function hasPendingDislikes() {
    return Object.keys(appState.pendingDislikes || {}).length > 0;
}

export function mergeStateSafely(incoming) {
    if (!incoming || typeof incoming !== 'object') return;

    // Stato salvato da una versione precedente, con modifiche offline: le segnalazioni vanno in coda
    let pendingDislikes = incoming.pendingDislikes;
    if (!pendingDislikes || typeof pendingDislikes !== 'object' || Array.isArray(pendingDislikes)) {
        pendingDislikes = {};
        if (isLocalDirty()) {
            for (const [key, item] of Object.entries(incoming.dislikes || {})) {
                if (item?.reason && item.updatedAt) {
                    pendingDislikes[key] = { ...item, action: 'upsert', at: item.updatedAt };
                }
            }
        }
    }
    const incomingProgressTs = (typeof incoming.progressUpdatedAt === 'number' && Number.isFinite(incoming.progressUpdatedAt) && incoming.progressUpdatedAt >= 0)
        ? incoming.progressUpdatedAt
        : ((typeof incoming.updatedAt === 'number' && Number.isFinite(incoming.updatedAt) && incoming.updatedAt >= 0)
            ? incoming.updatedAt
            : (typeof appState.progressUpdatedAt === 'number' ? appState.progressUpdatedAt : 0));

    const incomingPlansTs = (typeof incoming.plansUpdatedAt === 'number' && Number.isFinite(incoming.plansUpdatedAt) && incoming.plansUpdatedAt >= 0)
        ? incoming.plansUpdatedAt
        : (typeof appState.plansUpdatedAt === 'number' ? appState.plansUpdatedAt : 0);

    const rawWeeks = incoming.totalWeeks;
    const incomingTotalWeeks = (typeof rawWeeks === 'number' && Number.isInteger(rawWeeks) && rawWeeks >= MIN_PROGRAM_WEEKS && rawWeeks <= MAX_PROGRAM_WEEKS)
        ? rawWeeks
        : getProgramWeekCount();

    const currentWeek = (typeof incoming.week === 'number' && Number.isFinite(incoming.week) && incoming.week >= 0 && incoming.week <= incomingTotalWeeks)
        ? incoming.week
        : Math.min(appState.week, incomingTotalWeeks);

    const rawBg = Number(incoming.bgStyle);
    const incomingBgStyle = (Number.isInteger(rawBg) && rawBg >= 1 && rawBg <= BACKGROUNDS.length)
        ? rawBg
        : (Number.isInteger(appState.bgStyle) ? appState.bgStyle : 1);

    appState = {
        ...appState,
        ...incoming,
        week: currentWeek,
        totalWeeks: incomingTotalWeeks,
        users: Array.isArray(incoming.users) ? incoming.users : (appState.users || []),
        logs: (incoming.logs && typeof incoming.logs === 'object' && !Array.isArray(incoming.logs)) ? incoming.logs : (appState.logs || {}),
        dislikes: (incoming.dislikes && typeof incoming.dislikes === 'object' && !Array.isArray(incoming.dislikes)) ? incoming.dislikes : (appState.dislikes || {}),
        bodyWeight: (incoming.bodyWeight && typeof incoming.bodyWeight === 'object' && !Array.isArray(incoming.bodyWeight)) ? incoming.bodyWeight : (appState.bodyWeight || {}),
        bodyWeightGoal: (incoming.bodyWeightGoal && typeof incoming.bodyWeightGoal === 'object' && !Array.isArray(incoming.bodyWeightGoal)) ? incoming.bodyWeightGoal : (appState.bodyWeightGoal || {}),
        carried: (incoming.carried && typeof incoming.carried === 'object' && !Array.isArray(incoming.carried)) ? incoming.carried : (appState.carried || {}),
        theme: (typeof incoming.theme === 'string' && incoming.theme) ? incoming.theme : (appState.theme || 'yellow'),
        focusMode: incoming.focusMode !== undefined ? !!incoming.focusMode : !!appState.focusMode,
        coachName: typeof incoming.coachName === 'string' ? incoming.coachName.trim() : (appState.coachName || ''),
        coachLogoUrl: typeof incoming.coachLogoUrl === 'string' ? incoming.coachLogoUrl.trim() : (appState.coachLogoUrl || ''),
        plansUpdatedAt: incomingPlansTs,
        progressUpdatedAt: incomingProgressTs,
        updatedAt: incomingProgressTs,
        bgStyle: incomingBgStyle,
        pendingDislikes,
    };
}

/**
 * Applica SEMPRE i dati di proprietà del Personal Trainer (schede, branding)
 * senza mai sovrascrivere i progressi locali dell'atleta.
 * Restituisce { changed: boolean, switchedToNewPlan: boolean }.
 */
export function applyPtOwnedState(cloudState) {
    if (!cloudState || typeof cloudState !== 'object') {
        return { changed: false, switchedToNewPlan: false };
    }

    const prevSig = JSON.stringify({
        users: appState.users || [],
        coachName: appState.coachName || '',
        coachLogoUrl: appState.coachLogoUrl || '',
    });
    const prevPlanIds = new Set((appState.users || []).filter(u => u && u.isPtPlan).map(u => u.id));

    const nextUsers = Array.isArray(cloudState.users) ? cloudState.users : [];
    const nextCoachName = typeof cloudState.coachName === 'string' ? cloudState.coachName.trim() : '';
    const nextCoachLogo = typeof cloudState.coachLogoUrl === 'string' ? cloudState.coachLogoUrl.trim() : '';

    const nextSig = JSON.stringify({
        users: nextUsers,
        coachName: nextCoachName,
        coachLogoUrl: nextCoachLogo,
    });

    appState.users = nextUsers;
    appState.coachName = nextCoachName;
    appState.coachLogoUrl = nextCoachLogo;
    if (typeof cloudState.plansUpdatedAt === 'number' && Number.isFinite(cloudState.plansUpdatedAt)) {
        appState.plansUpdatedAt = cloudState.plansUpdatedAt;
    }

    // Se il PT ha pubblicato una nuova scheda attiva che prima non c'era, selezionala automaticamente
    const newestPtPlan = nextUsers.find(u => u && u.isPtPlan) || null;
    const isBrandNewPtPlan = !!(newestPtPlan && prevPlanIds.size > 0 && !prevPlanIds.has(newestPtPlan.id));
    let switchedToNewPlan = false;

    if (isBrandNewPtPlan) {
        appState.currentUserId = newestPtPlan.id;
        uiRuntime.activeDayId = null;
        switchedToNewPlan = true;
    } else if (!appState.currentUserId || !nextUsers.some(u => u.id === appState.currentUserId)) {
        appState.currentUserId = (cloudState.currentUserId && nextUsers.some(u => u.id === cloudState.currentUserId))
            ? cloudState.currentUserId
            : (nextUsers[0]?.id || null);
        uiRuntime.activeDayId = null;
    }

    const activeUser = getCurrentUser();
    const activeWeeks = Math.max(
        MIN_PROGRAM_WEEKS,
        Math.min(MAX_PROGRAM_WEEKS, Number(activeUser?.totalWeeks ?? cloudState.totalWeeks) || DEFAULT_PROGRAM_WEEKS)
    );
    appState.totalWeeks = activeWeeks;
    if (appState.week > activeWeeks) {
        appState.week = activeWeeks;
    }

    return {
        changed: prevSig !== nextSig,
        switchedToNewPlan,
    };
}

/** Segnalazioni: elenco del cloud più le azioni ancora in coda su questo dispositivo. */
export function applyCloudDislikes(cloudState) {
    const cloud = (cloudState?.dislikes && typeof cloudState.dislikes === 'object' && !Array.isArray(cloudState.dislikes)) ? cloudState.dislikes : {};
    appState.dislikes = applyPendingDislikes(cloud, appState.pendingDislikes);
}

/**
 * Applica i dati di proprietà del Client scaricati dal cloud
 * (usato solo quando il cloud è più recente o il client non ha modifiche offline).
 */
export function applyClientOwnedState(cloudState, { preserveSelectedPlan = false } = {}) {
    if (!cloudState || typeof cloudState !== 'object') return;

    const cloudProgressTs = Number(cloudState.progressUpdatedAt ?? cloudState.updatedAt) || 0;
    const rawBg = Number(cloudState.bgStyle);

    appState.logs = (cloudState.logs && typeof cloudState.logs === 'object' && !Array.isArray(cloudState.logs)) ? cloudState.logs : {};
    appState.carried = (cloudState.carried && typeof cloudState.carried === 'object' && !Array.isArray(cloudState.carried)) ? cloudState.carried : {};
    appState.bodyWeight = (cloudState.bodyWeight && typeof cloudState.bodyWeight === 'object' && !Array.isArray(cloudState.bodyWeight)) ? cloudState.bodyWeight : {};
    appState.bodyWeightGoal = (cloudState.bodyWeightGoal && typeof cloudState.bodyWeightGoal === 'object' && !Array.isArray(cloudState.bodyWeightGoal)) ? cloudState.bodyWeightGoal : {};
    applyCloudDislikes(cloudState);

    if (!preserveSelectedPlan && cloudState.currentUserId && appState.users.some(u => u.id === cloudState.currentUserId)) {
        appState.currentUserId = cloudState.currentUserId;
    }

    const activeWeeks = getProgramWeekCount();
    appState.totalWeeks = activeWeeks;
    const nextWeek = Number(cloudState.week);
    appState.week = (Number.isFinite(nextWeek) && nextWeek >= 0 && nextWeek <= activeWeeks)
        ? Math.round(nextWeek)
        : Math.min(appState.week, activeWeeks);

    appState.theme = (typeof cloudState.theme === 'string' && cloudState.theme) ? cloudState.theme : (appState.theme || 'yellow');
    appState.mode = cloudState.mode === 'light' ? 'light' : 'dark';
    appState.bgStyle = (Number.isInteger(rawBg) && rawBg >= 1 && rawBg <= BACKGROUNDS.length) ? rawBg : (appState.bgStyle || 1);
    appState.focusMode = !!cloudState.focusMode;
    appState.progressUpdatedAt = cloudProgressTs;
    appState.updatedAt = cloudProgressTs;
}

export function isLocalDirty() {
    try {
        return localStorage.getItem(DIRTY_KEY) === '1';
    } catch (_) {
        return false;
    }
}

export function setLocalDirty(dirty) {
    try {
        if (dirty) localStorage.setItem(DIRTY_KEY, '1');
        else localStorage.removeItem(DIRTY_KEY);
    } catch (_) {}
}

export function hasMeaningfulProgressData(state) {
    if (!state || typeof state !== 'object') return false;
    if (state.logs && Object.keys(state.logs).length > 0) return true;
    if (state.bodyWeight && Object.keys(state.bodyWeight).length > 0) return true;
    if (state.dislikes && Object.keys(state.dislikes).length > 0) return true;
    return false;
}

export function persistLocalOnly() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (e) {
        console.error('Errore salvataggio localStorage:', e);
    }
}

export function getCurrentUser() {
    return appState.users.find(u => u.id === appState.currentUserId) || null;
}

export function ensureCurrentUser() {
    let currentUser = getCurrentUser();
    if (!currentUser) {
        const newId = 'u_' + Date.now();
        currentUser = { id: newId, name: 'Io', days: [] };
        appState.users.push(currentUser);
        appState.currentUserId = newId;
    }
    return currentUser;
}

export function getUserWeights() {
    if (!appState.currentUserId) return {};
    return appState.bodyWeight[appState.currentUserId] || {};
}

export function getUserWeightGoal() {
    if (!appState.currentUserId || !appState.bodyWeightGoal) return null;
    const g = appState.bodyWeightGoal[appState.currentUserId];
    return (typeof g === 'number' && !isNaN(g)) ? g : null;
}

export function setUserWeight(weekKey, value) {
    if (!appState.currentUserId) return;
    if (!appState.bodyWeight[appState.currentUserId]) appState.bodyWeight[appState.currentUserId] = {};
    if (value === '' || value == null || isNaN(parseFloat(value))) {
        delete appState.bodyWeight[appState.currentUserId][weekKey];
    } else {
        appState.bodyWeight[appState.currentUserId][weekKey] = parseFloat(value);
    }
}

export function setUserWeightGoal(value) {
    if (!appState.currentUserId) return;
    if (!appState.bodyWeightGoal) appState.bodyWeightGoal = {};
    if (value === '' || value == null || isNaN(parseFloat(value))) {
        delete appState.bodyWeightGoal[appState.currentUserId];
    } else {
        appState.bodyWeightGoal[appState.currentUserId] = parseFloat(value);
    }
}