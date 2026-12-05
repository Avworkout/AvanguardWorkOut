/* ====================================================================
   AVANGUARD PT v3.1 — LOGIN PT & SESSIONE (solo accesso con codice)
   ==================================================================== */

import {
    api,
    getStoredAdminCode,
    setStoredAdminCode,
    clearStoredAdminCode,
} from './api.js';

import {
    adminState,
    resetAdminState,
    getInitials,
    showToast,
    adminHooks,
    clearSwrCache,
} from './state.js';
import { getActiveThemeGrainColors } from './settings.js';
import { mountGrainMass, unmountGrainMass } from './grain-mass.js';

let _onAuthenticated = null;

const TRAINER_CACHE_KEY = 'avanguard_pt_trainer_profile';

function getCachedTrainer() {
    try {
        const raw = sessionStorage.getItem(TRAINER_CACHE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch (_) {
        return null;
    }
}

function setCachedTrainer(trainer) {
    try {
        if (trainer) sessionStorage.setItem(TRAINER_CACHE_KEY, JSON.stringify(trainer));
        else sessionStorage.removeItem(TRAINER_CACHE_KEY);
    } catch (_) {}
}

function setAuthError(msg) {
    const box = document.getElementById('auth-error');
    if (!box) return;
    if (!msg) {
        box.textContent = '';
        box.classList.add('hidden');
    } else {
        box.textContent = msg;
        box.classList.remove('hidden');
    }
}

function updateTrainerHeader(trainer) {
    const nameEl = document.getElementById('trainer-name-label');
    const avatarEl = document.getElementById('trainer-avatar-initials');
    const authorPrev = document.getElementById('ex-form-author-preview');

    if (nameEl) nameEl.textContent = trainer?.name || 'Coach';
    if (avatarEl) avatarEl.textContent = getInitials(trainer?.name);
    if (authorPrev) authorPrev.textContent = trainer?.name || 'te';
}

export function showAuthScreen() {
    document.getElementById('auth-screen')?.classList.remove('hidden');
    document.getElementById('admin-shell')?.classList.add('hidden');

    const grainHost = document.getElementById('auth-grain-bg');
    if (grainHost) {
        const { color1, color2 } = getActiveThemeGrainColors();
        mountGrainMass(grainHost, {
            color1,
            color2,
            density: 'normal',
            intensity: 1.05,
            interactive: true,
        });
    }
}

export function showAdminShell(trainer) {
    adminState.trainer = trainer;
    setCachedTrainer(trainer);
    updateTrainerHeader(trainer);
    unmountGrainMass(document.getElementById('auth-grain-bg'));
    document.getElementById('auth-screen')?.classList.add('hidden');
    document.getElementById('admin-shell')?.classList.remove('hidden');
}

export function logoutTrainer(silent = false) {
    clearStoredAdminCode();
    setCachedTrainer(null);
    adminHooks.stopLiveSync();
    clearSwrCache(adminState.trainer?.id || null);
    resetAdminState();
    const codeInp = document.getElementById('auth-admin-code');
    if (codeInp) codeInp.value = '';
    setAuthError('');
    showAuthScreen();
    if (!silent) showToast('Sessione PT terminata.');
}

export function initAuth(onAuthenticated) {
    _onAuthenticated = onAuthenticated;

    document.getElementById('logout-btn')?.addEventListener('click', () => logoutTrainer(false));

    const loginForm = document.getElementById('auth-login-form');
    loginForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        setAuthError('');
        const code = document.getElementById('auth-admin-code')?.value.trim() || '';
        const btn = document.getElementById('auth-login-submit');
        if (code.length < 4) {
            setAuthError('Inserisci un codice PT di almeno 4 caratteri.');
            return;
        }

        if (btn) { btn.disabled = true; btn.textContent = 'Accesso...'; }
        try {
            const res = await api.login(code);
            setStoredAdminCode(code);
            showAdminShell(res.trainer);
            if (_onAuthenticated) await _onAuthenticated(res.trainer);
        } catch (err) {
            setAuthError(err.message || 'Codice PT non riconosciuto.');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Entra in Dashboard'; }
        }
    });
}

export async function restoreTrainerSession() {
    const saved = getStoredAdminCode();
    if (!saved) {
        showAuthScreen();
        return false;
    }

    const cachedTrainer = getCachedTrainer();
    if (cachedTrainer?.id) {
        showAdminShell(cachedTrainer);
        // Validazione in background senza bloccare il primo render
        api.checkSession()
            .then((res) => {
                if (res?.trainer) {
                    adminState.trainer = res.trainer;
                    setCachedTrainer(res.trainer);
                    updateTrainerHeader(res.trainer);
                }
            })
            .catch(() => {});
        return true;
    }

    try {
        const res = await api.checkSession();
        if (res?.trainer) {
            showAdminShell(res.trainer);
            return true;
        }
    } catch (_) {
        clearStoredAdminCode();
        setCachedTrainer(null);
    }
    showAuthScreen();
    return false;
}