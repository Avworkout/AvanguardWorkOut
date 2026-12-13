/* ====================================================================
   AVANGUARD WORKOUT v3.1 — STATO APP, PERSISTENZA LOCALE & RUNTIME HOOKS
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
    bodyWeight: {},
    bodyWeightGoal: {},
    theme: 'yellow',
    mode: 'dark',
    bgStyle: 1,
    coachName: '',
    coachLogoUrl: '',
    syncKey: '',
    carried: {},
    updatedAt: 0,
};

// Stato UI solo in memoria condiviso fra moduli
export const uiRuntime = {
    activeTab: 'workout',
    activeDayId: null,
    openPopoverId: null,
    openNoteKeys: new Set(),
    openSetKeys: new Set(),
    currentExportText: '',
    calcMode: '1rm',
};

// Registry leggero di callback UI per evitare import circolari
export const hooks = {
    renderApp: () => {},
    applyAppearance: () => {},
    switchTab: () => {},
    openModal: () => {},
    closeModal: () => {},
    closeAllPopovers: () => {},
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
        bodyWeight: {},
        bodyWeightGoal: {},
        theme: keepAppearance ? (appState.theme || 'yellow') : 'yellow',
        mode: keepAppearance ? (appState.mode || 'dark') : 'dark',
        bgStyle: keepAppearance ? (appState.bgStyle || 1) : 1,
        coachName: '',
        coachLogoUrl: '',
        syncKey: '',
        carried: {},
        updatedAt: 0,
    };
}

export function mergeStateSafely(incoming) {
    if (!incoming || typeof incoming !== 'object') return;
    const incomingTs = (typeof incoming.updatedAt === 'number' && Number.isFinite(incoming.updatedAt) && incoming.updatedAt >= 0)
        ? incoming.updatedAt
        : (typeof appState.updatedAt === 'number' ? appState.updatedAt : 0);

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
        coachName: typeof incoming.coachName === 'string' ? incoming.coachName.trim() : (appState.coachName || ''),
        coachLogoUrl: typeof incoming.coachLogoUrl === 'string' ? incoming.coachLogoUrl.trim() : (appState.coachLogoUrl || ''),
        updatedAt: incomingTs,
        bgStyle: incomingBgStyle,
    };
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

export function hasMeaningfulLocalData(state) {
    if (!state || typeof state !== 'object') return false;
    if (Array.isArray(state.users) && state.users.length > 0) return true;
    if (state.logs && Object.keys(state.logs).length > 0) return true;
    if (state.bodyWeight && Object.keys(state.bodyWeight).length > 0) return true;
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

function deleteMatchingLogKeys(predicate) {
    if (appState.logs && typeof appState.logs === 'object') {
        Object.keys(appState.logs).forEach(k => {
            if (predicate(k)) delete appState.logs[k];
        });
    }
    if (appState.carried && typeof appState.carried === 'object') {
        Object.keys(appState.carried).forEach(k => {
            if (predicate(k)) delete appState.carried[k];
        });
    }
}

export function cleanupExerciseLogs(userId, dayId, exId) {
    const suffix = `${userId}_${dayId}_${exId}`;
    deleteMatchingLogKeys(k => /^w\d+_/.test(k) && k.replace(/^w\d+_/, '') === suffix);
    if (appState.dislikes && typeof appState.dislikes === 'object') {
        delete appState.dislikes[suffix];
    }
}

export function cleanupDayLogs(userId, dayId, dayObj = null) {
    const prefix = `${userId}_${dayId}_`;
    const exactSuffixes = new Set(
        (dayObj?.exercises || []).map(ex => `${userId}_${dayId}_${ex.id}`)
    );
    deleteMatchingLogKeys(k => {
        if (!/^w\d+_/.test(k)) return false;
        const rest = k.replace(/^w\d+_/, '');
        return exactSuffixes.has(rest) || rest.startsWith(prefix);
    });
    if (appState.dislikes && typeof appState.dislikes === 'object') {
        Object.keys(appState.dislikes).forEach(k => {
            if (exactSuffixes.has(k) || k.startsWith(prefix)) delete appState.dislikes[k];
        });
    }
}

export function cleanupUserLogs(userId) {
    const prefix = `${userId}_`;
    deleteMatchingLogKeys(k => /^w\d+_/.test(k) && k.replace(/^w\d+_/, '').startsWith(prefix));
    if (appState.dislikes && typeof appState.dislikes === 'object') {
        Object.keys(appState.dislikes).forEach(k => {
            if (k.startsWith(prefix)) delete appState.dislikes[k];
        });
    }
    if (appState.bodyWeight && typeof appState.bodyWeight === 'object') {
        delete appState.bodyWeight[userId];
    }
    if (appState.bodyWeightGoal && typeof appState.bodyWeightGoal === 'object') {
        delete appState.bodyWeightGoal[userId];
    }
}