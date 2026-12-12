/* ====================================================================
   AVANGUARD WORKOUT v3.1 — CLOUD SYNC OFFLINE-SAFE, BACKUP & APRI NUOVO
   ==================================================================== */

import {
    CLOUD_ENABLED,
    STORAGE_KEY,
    CLOUD_DEBOUNCE_MS,
    UI_SVG,
    escapeHtml,
} from './config.js';

import {
    appState,
    uiRuntime,
    hooks,
    replaceAppState,
    createBlankAppState,
    mergeStateSafely,
    isLocalDirty,
    setLocalDirty,
    hasMeaningfulLocalData,
    persistLocalOnly,
} from './state.js';

let _cloudDebounceTimer = null;
let _cloudSyncInFlight = false;
let _cloudSyncQueued = false;

export function saveData({ immediate = false, touch = true } = {}) {
    if (touch) {
        appState.updatedAt = Date.now();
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

    try {
        do {
            _cloudSyncQueued = false;
            updateCloudStatusUi('syncing');

            const sentUpdatedAt = Number(appState.updatedAt) || 0;
            const payloadStr = JSON.stringify({ state: appState });
            const fetchOpts = {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-sync-key': appState.syncKey,
                },
                body: payloadStr,
            };
            if (keepalive && payloadStr.length < 60000) {
                fetchOpts.keepalive = true;
            }

            const res = await fetch('/api/sync', fetchOpts);
            if (!res.ok) {
                console.error('Errore salvataggio cloud:', res.status, await res.text().catch(() => ''));
                lastOk = false;
                updateCloudStatusUi('error');
                break;
            }

            if ((Number(appState.updatedAt) || 0) <= sentUpdatedAt && !_cloudSyncQueued) {
                setLocalDirty(false);
            }
        } while (_cloudSyncQueued && navigator.onLine);

        if (lastOk) {
            if (!navigator.onLine) updateCloudStatusUi('offline');
            else updateCloudStatusUi(isLocalDirty() ? 'pending' : 'ok');
        }
        return { ok: lastOk };
    } catch (e) {
        console.error('Errore salvataggio cloud:', e);
        updateCloudStatusUi(navigator.onLine ? 'error' : 'offline');
        return { ok: false };
    } finally {
        _cloudSyncInFlight = false;
    }
}

export async function fetchCloudState() {
    if (!CLOUD_ENABLED || !appState.syncKey) return { ok: false, state: null };
    if (!navigator.onLine) {
        updateCloudStatusUi('offline');
        return { ok: false, offline: true, state: null };
    }
    updateCloudStatusUi('syncing');
    try {
        const res = await fetch('/api/sync', {
            method: 'GET',
            headers: { 'x-sync-key': appState.syncKey },
        });
        if (!res.ok) {
            console.error('Errore scaricamento cloud:', res.status, await res.text().catch(() => ''));
            updateCloudStatusUi('error');
            return { ok: false, state: null };
        }
        const data = await res.json();
        return { ok: true, state: (data && data.state) ? data.state : null };
    } catch (e) {
        console.error('Errore scaricamento cloud:', e);
        updateCloudStatusUi(navigator.onLine ? 'error' : 'offline');
        return { ok: false, state: null };
    }
}

export async function syncWithCloud({ isManualConnect = false } = {}) {
    if (!CLOUD_ENABLED || !appState.syncKey) return { ok: false, action: 'none' };

    const activeSyncKey = appState.syncKey;
    const fetched = await fetchCloudState();
    if (!fetched.ok) return { ok: false, action: 'error' };

    const cloudState = fetched.state;
    const dirty = isLocalDirty();
    const localEmpty = !hasMeaningfulLocalData(appState);
    const localTs = Number(appState.updatedAt) || 0;

    if (!cloudState) {
        if (!localEmpty || dirty) {
            if (!appState.updatedAt) appState.updatedAt = Date.now();
            setLocalDirty(true);
            persistLocalOnly();
            const pushRes = await flushCloudSync();
            return { ok: pushRes.ok, action: 'pushed' };
        }
        updateCloudStatusUi('ok');
        return { ok: true, action: 'noop' };
    }

    const cloudTs = Number(cloudState.updatedAt) || 0;

    if (dirty && localTs > cloudTs && !(isManualConnect && localEmpty)) {
        const pushRes = await flushCloudSync();
        return { ok: pushRes.ok, action: 'pushed' };
    }

    if (cloudTs > localTs || localEmpty || !dirty) {
        mergeStateSafely(cloudState);
        if (!appState.syncKey && activeSyncKey) appState.syncKey = activeSyncKey;
        persistLocalOnly();
        setLocalDirty(false);
        hooks.applyAppearance();
        updateCloudStatusUi('ok');
        return { ok: true, action: 'pulled' };
    }

    updateCloudStatusUi('ok');
    return { ok: true, action: 'noop' };
}

export async function saveCloudKey() {
    const key = document.getElementById('cloud-sync-key').value.trim();
    if (key.length < 4) {
        alert('Inserisci una chiave di almeno 4 caratteri!');
        return;
    }
    appState.syncKey = key;
    persistLocalOnly();

    if (CLOUD_ENABLED) {
        const res = await syncWithCloud({ isManualConnect: true });
        if (!res.ok) {
            alert('Connessione a /api/sync non riuscita. I dati locali restano al sicuro.');
        }
    } else {
        updateCloudStatusUi('ok');
    }
    hooks.renderApp();
}

export function openNewAccountModal() {
    const keyInput = document.getElementById('new-account-sync-key');
    const nameInput = document.getElementById('new-account-user-name');
    const banner = document.getElementById('new-account-status-banner');
    if (keyInput) keyInput.value = '';
    if (nameInput) nameInput.value = '';

    if (banner) {
        if (CLOUD_ENABLED && appState.syncKey) {
            banner.className = 'new-account-notice is-safe mb-3.5';
            banner.innerHTML = `L'account attuale (<code>${escapeHtml(appState.syncKey)}</code>) resta salvato sul cloud. Puoi tornarci in qualsiasi momento reinserendo la stessa chiave.`;
        } else if (hasMeaningfulLocalData(appState)) {
            banner.className = 'new-account-notice is-warn mb-3.5';
            banner.innerHTML = `<strong>Attenzione:</strong> non hai una chiave Cloud attiva. I dati presenti solo su questo dispositivo verranno azzerati (esporta prima un backup JSON se vuoi conservarli).`;
        } else {
            banner.className = 'new-account-notice mb-3.5';
            banner.textContent = 'Inserisci una nuova chiave per iniziare un account pulito sul cloud, oppure apri una pagina vuota in locale.';
        }
    }

    hooks.openModal('new-account-modal');
    setTimeout(() => keyInput?.focus(), 80);
}

export function generateRandomSyncKey() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const part = (len) => {
        const bytes = new Uint8Array(len);
        if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
        else for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
        return Array.from(bytes, b => chars[b % chars.length]).join('');
    };
    const input = document.getElementById('new-account-sync-key');
    if (input) {
        input.value = `avg-${part(4)}-${part(4)}`;
        input.focus();
        input.select();
    }
}

export async function confirmNewAccount({ blankLocal = false } = {}) {
    const keyInput = document.getElementById('new-account-sync-key');
    const nameInput = document.getElementById('new-account-user-name');
    const confirmBtn = document.getElementById('new-account-confirm-btn');
    const blankBtn = document.getElementById('new-account-blank-btn');

    const newKey = blankLocal ? '' : (keyInput?.value.trim() || '');
    const initialName = nameInput?.value.trim() || '';
    const prevSyncKey = appState.syncKey || '';

    if (!blankLocal) {
        if (newKey.length < 4) {
            alert('Inserisci una chiave di almeno 4 caratteri, oppure usa "Apri pagina vuota senza chiave".');
            keyInput?.focus();
            return;
        }
        if (newKey === prevSyncKey) {
            alert('Stai già usando questa chiave Cloud Sync. Inseriscine una diversa per aprire un nuovo utente.');
            keyInput?.focus();
            return;
        }
    }

    if (!prevSyncKey && hasMeaningfulLocalData(appState)) {
        const ok = confirm('I dati locali attuali non sono collegati a nessuna chiave cloud e verranno azzerati. Vuoi continuare?');
        if (!ok) return;
    }

    if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.textContent = 'Apertura in corso...'; }
    if (blankBtn) blankBtn.disabled = true;

    try {
        if (hooks.flushPendingInputs()) {
            appState.updatedAt = Date.now();
            setLocalDirty(true);
            persistLocalOnly();
        }
        if (_cloudDebounceTimer) {
            clearTimeout(_cloudDebounceTimer);
            _cloudDebounceTimer = null;
        }
        if (CLOUD_ENABLED && prevSyncKey && isLocalDirty() && navigator.onLine) {
            await flushCloudSync();
        }

        hooks.stopRestTimer(true);
        hooks.closeAllPopovers();
        uiRuntime.openNoteKeys.clear();
        uiRuntime.openSetKeys.clear();
        uiRuntime.activeDayId = null;

        replaceAppState(createBlankAppState({ keepAppearance: true }));
        try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
        setLocalDirty(false);

        const cloudInput = document.getElementById('cloud-sync-key');

        if (blankLocal) {
            if (initialName) {
                const uid = 'u_' + Date.now();
                appState.users.push({ id: uid, name: initialName, days: [] });
                appState.currentUserId = uid;
            }
            if (cloudInput) cloudInput.value = '';
            persistLocalOnly();
            updateCloudStatusUi('ok');
        } else {
            appState.syncKey = newKey;
            if (cloudInput) cloudInput.value = newKey;
            persistLocalOnly();

            if (CLOUD_ENABLED) {
                const res = await syncWithCloud({ isManualConnect: true });
                if (!res.ok) {
                    alert('Nuova sessione aperta in locale, ma la connessione a /api/sync non è riuscita.');
                } else if (res.action === 'noop' && initialName) {
                    const uid = 'u_' + Date.now();
                    appState.users.push({ id: uid, name: initialName, days: [] });
                    appState.currentUserId = uid;
                    await saveData({ immediate: true });
                }
            } else {
                if (initialName) {
                    const uid = 'u_' + Date.now();
                    appState.users.push({ id: uid, name: initialName, days: [] });
                    appState.currentUserId = uid;
                    persistLocalOnly();
                }
                updateCloudStatusUi('ok');
            }
        }

        hooks.closeModal('new-account-modal');
        hooks.applyAppearance();
        hooks.renderApp();
        hooks.switchTab('workout');
    } finally {
        if (confirmBtn) { confirmBtn.disabled = false; confirmBtn.textContent = 'Apri con questa chiave'; }
        if (blankBtn) blankBtn.disabled = false;
    }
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

export function downloadJsonBackup() {
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `avanguard_backup_${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

export function importJsonBackup(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const parsed = JSON.parse(e.target.result);
            if (!parsed || !Array.isArray(parsed.users)) {
                alert('File JSON non valido.');
                return;
            }
            if (!confirm('Ripristinare i dati da questo backup? I dati correnti verranno sostituiti.')) return;
            const currentKey = appState.syncKey;
            mergeStateSafely(parsed);
            if (!appState.syncKey && currentKey) appState.syncKey = currentKey;
            hooks.applyAppearance();
            await saveData({ immediate: true });
            hooks.renderApp();
            alert('Backup ripristinato correttamente!');
        } catch (_) {
            alert('Impossibile leggere il file JSON.');
        }
    };
    reader.readAsText(file);
    event.target.value = '';
}