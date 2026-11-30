/* ====================================================================
   AVANGUARD PT v3.1 — LOGIN PT, REGISTRAZIONE PROTETTA & SESSIONE
   ==================================================================== */

import {
    api,
    getStoredAdminCode,
    setStoredAdminCode,
    clearStoredAdminCode,
} from './api.js';

import { adminState, getInitials, showToast } from './state.js';

let _onAuthenticated = null;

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
}

export function showAdminShell(trainer) {
    adminState.trainer = trainer;
    updateTrainerHeader(trainer);
    document.getElementById('auth-screen')?.classList.add('hidden');
    document.getElementById('admin-shell')?.classList.remove('hidden');
}

export function logoutTrainer() {
    clearStoredAdminCode();
    adminState.trainer = null;
    adminState.clients = [];
    adminState.customExercises = [];
    const codeInp = document.getElementById('auth-admin-code');
    if (codeInp) codeInp.value = '';
    setAuthError('');
    showAuthScreen();
    showToast('Sessione PT terminata.');
}

function switchAuthTab(mode) {
    const isReg = mode === 'register';
    document.getElementById('auth-tab-login')?.classList.toggle('active', !isReg);
    document.getElementById('auth-tab-register')?.classList.toggle('active', isReg);
    document.getElementById('auth-login-form')?.classList.toggle('hidden', isReg);
    document.getElementById('auth-register-form')?.classList.toggle('hidden', !isReg);
    setAuthError('');
}

export function initAuth(onAuthenticated) {
    _onAuthenticated = onAuthenticated;

    document.getElementById('auth-tab-login')?.addEventListener('click', () => switchAuthTab('login'));
    document.getElementById('auth-tab-register')?.addEventListener('click', () => switchAuthTab('register'));
    document.getElementById('logout-btn')?.addEventListener('click', logoutTrainer);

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

    const regForm = document.getElementById('auth-register-form');
    regForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        setAuthError('');
        const name = document.getElementById('reg-pt-name')?.value.trim() || '';
        const admin_code = document.getElementById('reg-pt-code')?.value.trim() || '';
        const setup_secret = document.getElementById('reg-setup-secret')?.value.trim() || '';
        const btn = document.getElementById('auth-register-submit');

        if (!name || admin_code.length < 6) {
            setAuthError('Inserisci nome PT e codice segreto di almeno 6 caratteri.');
            return;
        }

        if (btn) { btn.disabled = true; btn.textContent = 'Creazione...'; }
        try {
            const res = await api.registerTrainer({ name, admin_code, setup_secret });
            setStoredAdminCode(admin_code);
            showAdminShell(res.trainer);
            showToast(`Account PT "${res.trainer.name}" creato.`);
            if (_onAuthenticated) await _onAuthenticated(res.trainer);
        } catch (err) {
            setAuthError(err.message || 'Impossibile creare l\'account PT.');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Crea Account PT'; }
        }
    });
}

export async function restoreTrainerSession() {
    const saved = getStoredAdminCode();
    if (!saved) {
        showAuthScreen();
        return false;
    }

    try {
        const res = await api.checkSession();
        if (res?.trainer) {
            showAdminShell(res.trainer);
            return true;
        }
    } catch (_) {
        clearStoredAdminCode();
    }
    showAuthScreen();
    return false;
}