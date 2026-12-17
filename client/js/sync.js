/* ====================================================================
   AVANGUARD WORKOUT v3.3 — CLOUD SYNC PER OWNERSHIP & REVOCA ISTANTANEA
   ==================================================================== */

import {
    CLOUD_ENABLED,
    STORAGE_KEY,
    CLOUD_DEBOUNCE_MS,
    UI_SVG,
} from './config.js';

import {
    appState,
    uiRuntime,
    hooks,
    replaceAppState,
    createBlankAppState,
    applyPtOwnedState,
    applyClientOwnedState,
    isLocalDirty,
    setLocalDirty,
    hasMeaningfulProgressData,
    persistLocalOnly,
    applyCloudDislikes,
    hasPendingDislikes,
} from './state.js';

const SESSION_CHECK_INTERVAL_MS = 30000;
const SESSION_CHECK_MIN_GAP_MS = 10000;

let _cloudDebounceTimer = null;
let _cloudSyncInFlight = false;
let _cloudSyncQueued = false;
let _sessionWatchTimer = null;
let _sessionCheckInFlight = false;
let _lastSessionCheckAt = 0;
let _isRevoking = false;

function buildClientPushPayload() {
    const ts = Number(appState.progressUpdatedAt || appState.updatedAt) || Date.now();
    return {
        state: {
            currentUserId: appState.currentUserId,
            week: appState.week,
            logs: appState.logs || {},
            carried: appState.carried || {},
            bodyWeight: appState.bodyWeight || {},
            bodyWeightGoal: appState.bodyWeightGoal || {},
            dislikeChanges: appState.pendingDislikes || {},
            theme: appState.theme || 'yellow',
            mode: appState.mode === 'light' ? 'light' : 'dark',
            bgStyle: appState.bgStyle || 1,
            focusMode: !!appState.focusMode,
            progressUpdatedAt: ts,
            updatedAt: ts,
        },
    };
}

/** Toglie dalla coda le azioni confermate dal server, salvo quelle cambiate nel frattempo. */
function clearSentDislikes(sent) {
    const pending = appState.pendingDislikes || {};
    let removed = false;
    for (const [key, change] of Object.entries(sent || {})) {
        if (pending[key]?.at === change.at) {
            delete pending[key];
            removed = true;
        }
    }
    if (removed) persistLocalOnly();
}

export function revokeLocalSession({ notify = true, message = '' } = {}) {
    if (_isRevoking) return;
    _isRevoking = true;

    try {
        if (_cloudDebounceTimer) {
            clearTimeout(_cloudDebounceTimer);
            _cloudDebounceTimer = null;
        }
        _cloudSyncQueued = false;
        hooks.flushPendingInputs?.();
        hooks.stopRestTimer?.(true);
        hooks.closeModal?.('dislike-ex-modal');

        uiRuntime.openNoteKeys.clear();
        uiRuntime.openSetKeys.clear();
        uiRuntime.focusExpandedKeys.clear();
        uiRuntime.activeDayId = null;

        replaceAppState(createBlankAppState({ keepAppearance: true }));
        try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
        setLocalDirty(false);

        const cloudInput = document.getElementById('cloud-sync-key');
        if (cloudInput) cloudInput.value = '';
        const gateInput = document.getElementById('access-gate-input');
        if (gateInput) gateInput.value = '';

        updateCloudStatusUi('ok');
        hooks.applyAppearance();
        hooks.renderApp();

        if (notify) {
            hooks.showToast(
                message || 'Codice non più valido o rigenerato dal Personal Trainer.',
                'err',
                4200
            );
        }
    } finally {
        _isRevoking = false;
    }
}

export function saveData({ immediate = false, touch = true } = {}) {
    if (touch) {
        const now = Date.now();
        appState.progressUpdatedAt = now;
        appState.updatedAt = now;
        setLocalDirty(true);
    }
    persistLocalOnly();

    if (!CLOUD_ENABLED || !appState.syncKey) {
        updateCloudStatusUi('ok');
        return Promise.resolve({ ok: true, localOnly: true });
    }

    if (!navigator.onLine) {
        updateCloudStatusUi('offline');
        return Promise.resolve({ ok: false, offline: true });
    }

    if (_cloudDebounceTimer) {
        clearTimeout(_cloudDebounceTimer);
        _cloudDebounceTimer = null;
    }

    if (immediate) {
        return flushCloudSync();
    }

    updateCloudStatusUi('pending');
    _cloudDebounceTimer = setTimeout(() => {
        _cloudDebounceTimer = null;
        flushCloudSync();
    }, CLOUD_DEBOUNCE_MS);

    return Promise.resolve({ ok: true, scheduled: true });
}

export function flushPendingCloudOnHide() {
    if (_cloudDebounceTimer && navigator.onLine && CLOUD_ENABLED && appState.syncKey) {
        clearTimeout(_cloudDebounceTimer);
        _cloudDebounceTimer = null;
        flushCloudSync({ keepalive: true });
    }
}

export async function flushCloudSync({ keepalive = false } = {}) {
    if (!CLOUD_ENABLED || !appState.syncKey) return { ok: true, skipped: true };
    if (!navigator.onLine) {
        updateCloudStatusUi('offline');
        return { ok: false, offline: true };
    }

    if (_cloudSyncInFlight) {
        _cloudSyncQueued = true;
        return { ok: true, queued: true };
    }

    _cloudSyncInFlight = true;
    let lastOk = true;
    let wasRevoked = false;

    try {
        do {
            _cloudSyncQueued = false;
            updateCloudStatusUi('syncing');

            const sentKey = appState.syncKey;
            const sentUpdatedAt = Number(appState.progressUpdatedAt || appState.updatedAt) || 0;
            const payloadStr = JSON.stringify(buildClientPushPayload());
            const sentDislikes = { ...(appState.pendingDislikes || {}) };
            const fetchOpts = {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-sync-key': sentKey,
                },
                body: payloadStr,
            };
            if (keepalive && payloadStr.length < 60000) {
                fetchOpts.keepalive = true;
            }

            const res = await fetch('/api/sync', fetchOpts);

            if (res.status === 401) {
                lastOk = false;
                wasRevoked = true;
                if (appState.syncKey === sentKey) {
                    revokeLocalSession({ notify: true });
                }
                break;
            }

            if (!res.ok) {
                console.error('Errore salvataggio cloud:', res.status, await res.text().catch(() => ''));
                lastOk = false;
                updateCloudStatusUi('error');
                break;
            }

            if (appState.syncKey === sentKey) clearSentDislikes(sentDislikes);

            const curTs = Number(appState.progressUpdatedAt || appState.updatedAt) || 0;
            if (curTs <= sentUpdatedAt && !_cloudSyncQueued) {
                setLocalDirty(false);
            }
        } while (_cloudSyncQueued && navigator.onLine);

        if (lastOk && !wasRevoked) {
            if (!navigator.onLine) updateCloudStatusUi('offline');
            else updateCloudStatusUi(isLocalDirty() ? 'pending' : 'ok');
        }
        return { ok: lastOk, revoked: wasRevoked };
    } catch (e) {
        console.error('Errore salvataggio cloud:', e);
        updateCloudStatusUi(navigator.onLine ? 'error' : 'offline');
        return { ok: false };
    } finally {
        _cloudSyncInFlight = false;
    }
}

export async function fetchCloudState(overrideKey = null) {
    const keyToUse = String(overrideKey !== null ? overrideKey : appState.syncKey || '').trim();
    if (!CLOUD_ENABLED || !keyToUse) return { ok: false, state: null };
    if (!navigator.onLine) {
        if (overrideKey === null) updateCloudStatusUi('offline');
        return { ok: false, offline: true, state: null };
    }
    if (overrideKey === null) updateCloudStatusUi('syncing');
    try {
        const res = await fetch('/api/sync', {
            method: 'GET',
            headers: { 'x-sync-key': keyToUse },
        });
        if (res.status === 401) {
            const errData = await res.json().catch(() => null);
            return {
                ok: false,
                invalidCode: true,
                error: errData?.error || 'Codice non valido.',
                state: null,
            };
        }
        if (!res.ok) {
            console.error('Errore scaricamento cloud:', res.status, await res.text().catch(() => ''));
            if (overrideKey === null) updateCloudStatusUi('error');
            return { ok: false, state: null };
        }
        const data = await res.json();
        return { ok: true, state: (data && data.state) ? data.state : null };
    } catch (e) {
        console.error('Errore scaricamento cloud:', e);
        if (overrideKey === null) updateCloudStatusUi(navigator.onLine ? 'error' : 'offline');
        return { ok: false, state: null };
    }
}

export async function syncWithCloud({ isManualConnect = false } = {}) {
    if (!CLOUD_ENABLED || !appState.syncKey) return { ok: false, action: 'none' };

    const activeSyncKey = appState.syncKey;
    const fetched = await fetchCloudState();

    if (fetched.invalidCode) {
        if (!isManualConnect && appState.syncKey === activeSyncKey) {
            revokeLocalSession({ notify: true });
        }
        return { ok: false, action: 'revoked', invalidCode: true };
    }

    if (!fetched.ok) return { ok: false, action: 'error' };

    const cloudState = fetched.state;
    if (!cloudState) {
        if (!isManualConnect && appState.syncKey === activeSyncKey) {
            revokeLocalSession({ notify: true });
        }
        return { ok: false, action: 'revoked', invalidCode: true };
    }

    // 1. PT = source of truth per workout_plans e branding (sempre scaricati)
    const ptMerge = applyPtOwnedState(cloudState);
    if (!appState.syncKey && activeSyncKey) appState.syncKey = activeSyncKey;

    // 2. Client = source of truth per logs, peso, dislikes, ui_prefs
    const dirty = isLocalDirty();
    const localProgressEmpty = !hasMeaningfulProgressData(appState);
    const localProgressTs = Number(appState.progressUpdatedAt || appState.updatedAt) || 0;
    const cloudProgressTs = Number(cloudState.progressUpdatedAt ?? cloudState.updatedAt) || 0;

    // Le segnalazioni non seguono il timestamp dei progressi: cloud + azioni in coda, in ogni caso
    const prevDislikes = JSON.stringify(appState.dislikes || {});
    applyCloudDislikes(cloudState);
    const dislikesChanged = prevDislikes !== JSON.stringify(appState.dislikes);

    if (dirty && localProgressTs > cloudProgressTs && !(isManualConnect && localProgressEmpty)) {
        persistLocalOnly();
        const pushRes = await flushCloudSync();
        if (pushRes.revoked) return { ok: false, action: 'revoked', invalidCode: true };
        return {
            ok: pushRes.ok,
            action: (ptMerge.changed || dislikesChanged) ? 'merged' : 'pushed',
            plansUpdated: ptMerge.changed,
        };
    }

    const progressChanged = cloudProgressTs > localProgressTs || localProgressEmpty || (!dirty && cloudProgressTs !== localProgressTs);
    if (progressChanged || !dirty) {
        applyClientOwnedState(cloudState, { preserveSelectedPlan: ptMerge.switchedToNewPlan });
        setLocalDirty(false);
    }

    persistLocalOnly();
    hooks.applyAppearance();
    updateCloudStatusUi('ok');

    // La coda va inviata anche quando vince lo stato del cloud
    if (hasPendingDislikes()) {
        const pushRes = await flushCloudSync();
        if (pushRes.revoked) return { ok: false, action: 'revoked', invalidCode: true };
        if (!pushRes.ok) return { ok: false, action: 'error' };
    }

    return {
        ok: true,
        action: (ptMerge.changed || progressChanged || dislikesChanged) ? 'pulled' : 'noop',
        plansUpdated: ptMerge.changed,
    };
}

export async function verifySessionAlive({ force = false } = {}) {
    if (!CLOUD_ENABLED || !appState.syncKey || !navigator.onLine) return { ok: true, skipped: true };
    if (_sessionCheckInFlight || _isRevoking) return { ok: true, skipped: true };
    if (!force && (Date.now() - _lastSessionCheckAt) < SESSION_CHECK_MIN_GAP_MS) {
        return { ok: true, skipped: true };
    }

    _sessionCheckInFlight = true;
    _lastSessionCheckAt = Date.now();
    const checkedKey = appState.syncKey;

    try {
        const res = await fetch('/api/sync?check=1', {
            method: 'GET',
            headers: { 'x-sync-key': checkedKey },
        });
        if (res.status === 401) {
            if (appState.syncKey === checkedKey) {
                revokeLocalSession({ notify: true });
            }
            return { ok: false, revoked: true };
        }
        return { ok: res.ok };
    } catch (_) {
        return { ok: false, offline: !navigator.onLine };
    } finally {
        _sessionCheckInFlight = false;
    }
}

export function startSessionWatch() {
    if (_sessionWatchTimer) clearInterval(_sessionWatchTimer);
    _sessionWatchTimer = setInterval(() => {
        if (!document.hidden && navigator.onLine && appState.syncKey) {
            verifySessionAlive();
        }
    }, SESSION_CHECK_INTERVAL_MS);
}

export async function connectWithCode(rawCode) {
    const key = String(rawCode || '').trim();
    if (key.length < 4) {
        return { ok: false, error: 'Inserisci un codice valido fornito dal tuo Personal Trainer.' };
    }
    if (!navigator.onLine) {
        return { ok: false, error: 'Sei offline. Serve connessione internet per verificare il codice.' };
    }

    updateCloudStatusUi('syncing');
    const fetched = await fetchCloudState(key);

    if (fetched.invalidCode || (fetched.ok && !fetched.state)) {
        updateCloudStatusUi('ok');
        return { ok: false, error: 'Codice non valido. Controlla il codice o richiedilo al tuo Personal Trainer.' };
    }

    if (!fetched.ok) {
        updateCloudStatusUi('error');
        return { ok: false, error: 'Impossibile verificare il codice ora. Riprova tra poco.' };
    }

    const isChangingAccount = appState.syncKey && appState.syncKey !== key;
    if (isChangingAccount) {
        hooks.stopRestTimer?.(true);
        uiRuntime.openNoteKeys.clear();
        uiRuntime.openSetKeys.clear();
        uiRuntime.focusExpandedKeys.clear();
        uiRuntime.activeDayId = null;
        replaceAppState(createBlankAppState({ keepAppearance: true }));
    }

    appState.syncKey = key;
    applyPtOwnedState(fetched.state);
    applyClientOwnedState(fetched.state, { preserveSelectedPlan: false });
    appState.syncKey = key;
    persistLocalOnly();
    setLocalDirty(false);

    const cloudInput = document.getElementById('cloud-sync-key');
    if (cloudInput) cloudInput.value = key;

    hooks.applyAppearance();
    updateCloudStatusUi('ok');
    hooks.renderApp();
    hooks.switchTab('workout');
    hooks.showToast('Scheda sincronizzata!', 'ok');
    return { ok: true };
}

export async function saveCloudKey() {
    const inputEl = document.getElementById('cloud-sync-key');
    const res = await connectWithCode(inputEl?.value || '');
    if (!res.ok) {
        if (inputEl) inputEl.value = appState.syncKey || '';
        hooks.showToast(res.error, 'err');
        inputEl?.focus();
    }
}

export async function manualSyncNow() {
    if (!appState.syncKey) {
        hooks.switchTab('settings', 'cloud-section');
        return { ok: false };
    }
    if (!navigator.onLine) {
        updateCloudStatusUi('offline');
        hooks.showToast('Sei offline: i dati restano salvati in locale.', 'err');
        return { ok: false, offline: true };
    }

    const btn = document.getElementById('header-sync-btn');
    btn?.classList.add('sync-pulse');
    try {
        if (hooks.flushPendingInputs?.()) {
            const now = Date.now();
            appState.progressUpdatedAt = now;
            appState.updatedAt = now;
            setLocalDirty(true);
            persistLocalOnly();
        }
        const res = await syncWithCloud();
        if (res.action === 'revoked') return res;
        if (!res.ok) {
            hooks.showToast('Errore sincronizzazione. Riprova tra poco.', 'err');
            return res;
        }
        if (res.action === 'merged') {
            hooks.renderApp();
            hooks.showToast('Scheda aggiornata e progressi salvati!', 'ok');
        } else if (res.action === 'pulled') {
            hooks.renderApp();
            hooks.showToast('Scheda aggiornata dal Coach!', 'ok');
        } else if (res.action === 'pushed') {
            hooks.showToast('Progressi salvati sul cloud!', 'ok');
        } else {
            hooks.showToast('Scheda già aggiornata.', 'ok');
        }
        return res;
    } finally {
        btn?.classList.remove('sync-pulse');
    }
}

export async function disconnectAccount() {
    const confirmed = await hooks.showConfirm({
        title: 'Disconnetti scheda',
        message: 'Vuoi uscire da questo codice? I tuoi progressi restano al sicuro sul cloud e potrai rientrare in qualsiasi momento.',
        confirmText: 'Disconnetti',
        danger: true,
    });
    if (!confirmed) return;

    if (hooks.flushPendingInputs?.()) {
        const now = Date.now();
        appState.progressUpdatedAt = now;
        appState.updatedAt = now;
        setLocalDirty(true);
        persistLocalOnly();
    }
    if (appState.syncKey && (isLocalDirty() || hasPendingDislikes()) && navigator.onLine) {
        await flushCloudSync();
    }
    revokeLocalSession({ notify: false });
    hooks.showToast('Disconnesso. Inserisci un nuovo codice PT.', 'ok');
}

export function updateCloudStatusUi(status = 'ok') {
    const dot = document.getElementById('cloud-status-dot');
    const icon = document.getElementById('cloud-icon');
    const badge = document.getElementById('cloud-status-badge');
    if (!dot || !icon) return;

    if (!CLOUD_ENABLED) {
        dot.className = 'absolute top-1.5 right-1.5 w-2 h-2 bg-neutral-500 rounded-full';
        icon.innerHTML = UI_SVG.cloudOff;
        icon.style.color = 'var(--text-dim)';
        if (badge) { badge.textContent = 'Solo locale'; badge.style.color = 'var(--text-dim)'; }
    } else if (!appState.syncKey) {
        dot.className = 'absolute top-1.5 right-1.5 w-2 h-2 bg-amber-400 rounded-full';
        icon.innerHTML = UI_SVG.cloud;
        icon.style.color = '#f59e0b';
        if (badge) { badge.textContent = 'Non connesso'; badge.style.color = '#f59e0b'; }
    } else if (status === 'offline') {
        dot.className = 'absolute top-1.5 right-1.5 w-2 h-2 bg-amber-400 rounded-full';
        icon.innerHTML = UI_SVG.cloudOff;
        icon.style.color = '#f59e0b';
        if (badge) {
            badge.textContent = isLocalDirty() ? 'Offline (da inviare)' : 'Offline';
            badge.style.color = '#f59e0b';
        }
    } else if (status === 'pending') {
        dot.className = 'absolute top-1.5 right-1.5 w-2 h-2 bg-blue-400 rounded-full sync-pulse';
        icon.innerHTML = UI_SVG.cloudUp;
        icon.style.color = '#60a5fa';
        if (badge) { badge.textContent = 'In coda...'; badge.style.color = '#60a5fa'; }
    } else if (status === 'syncing') {
        dot.className = 'absolute top-1.5 right-1.5 w-2 h-2 bg-blue-500 rounded-full sync-pulse';
        icon.innerHTML = UI_SVG.cloudUp;
        icon.style.color = '#60a5fa';
        if (badge) { badge.textContent = 'Sincronizzo...'; badge.style.color = '#60a5fa'; }
    } else if (status === 'error') {
        dot.className = 'absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full';
        icon.innerHTML = UI_SVG.cloudOff;
        icon.style.color = '#ef4444';
        if (badge) { badge.textContent = 'Errore sync'; badge.style.color = '#ef4444'; }
    } else {
        dot.className = 'absolute top-1.5 right-1.5 w-2 h-2 bg-emerald-500 rounded-full';
        icon.innerHTML = UI_SVG.cloud;
        icon.style.color = '#10b981';
        if (badge) { badge.textContent = 'Connesso'; badge.style.color = '#10b981'; }
    }
}