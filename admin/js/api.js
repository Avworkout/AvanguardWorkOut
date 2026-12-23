/* ====================================================================
   AVANGUARD PT v3.2 — CLIENT FETCH API (/api/*) CON HEADER x-admin-code
   ==================================================================== */

import { adminHooks } from './state.js';

const SESSION_CODE_KEY = 'avanguard_pt_admin_code';

export function getStoredAdminCode() {
    try {
        return sessionStorage.getItem(SESSION_CODE_KEY) || '';
    } catch (_) {
        return '';
    }
}

export function setStoredAdminCode(code) {
    try {
        if (code) sessionStorage.setItem(SESSION_CODE_KEY, String(code).trim());
        else sessionStorage.removeItem(SESSION_CODE_KEY);
    } catch (_) {}
}

export function clearStoredAdminCode() {
    try {
        sessionStorage.removeItem(SESSION_CODE_KEY);
    } catch (_) {}
}

export async function apiRequest(path, {
    method = 'GET',
    body = undefined,
    adminCode = null,
    ifNoneMatch = '',
    withMeta = false,
} = {}) {
    const code = adminCode !== null ? adminCode : getStoredAdminCode();
    const headers = {};
    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }
    if (code) {
        headers['x-admin-code'] = code;
    }
    if (ifNoneMatch) {
        headers['If-None-Match'] = ifNoneMatch;
    }

    const opts = { method, headers };
    if (body !== undefined) {
        opts.body = typeof body === 'string' ? body : JSON.stringify(body);
    }

    const res = await fetch(path, opts);

    if (res.status === 304) {
        return {
            notModified: true,
            etag: res.headers.get('etag') || ifNoneMatch,
            data: null,
        };
    }

    let data = null;
    try {
        data = await res.json();
    } catch (_) {
        data = null;
    }

    if (res.status === 401 && !path.startsWith('/api/auth') && getStoredAdminCode()) {
        adminHooks.onUnauthorized();
    }

    if (!res.ok) {
        const err = new Error(data?.error || `Errore richiesta (${res.status})`);
        err.status = res.status;
        err.data = data;
        throw err;
    }

    if (withMeta) {
        return {
            notModified: false,
            etag: res.headers.get('etag') || '',
            data,
        };
    }

    return data;
}

export const api = {
    checkSession: () => apiRequest('/api/auth', { method: 'GET' }),
    login: (adminCode) => apiRequest('/api/auth', {
        method: 'POST',
        body: { action: 'login', admin_code: String(adminCode || '').trim() },
        adminCode: '',
    }),

    getTemplates: () => apiRequest('/api/templates'),
    createTemplate: (payload) => apiRequest('/api/templates', { method: 'POST', body: payload }),
    updateTemplate: (payload) => apiRequest('/api/templates', { method: 'PATCH', body: payload }),
    deleteTemplate: (id) => apiRequest(`/api/templates?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),

    getDashboard: (q = '') => {
        const qs = q ? `?q=${encodeURIComponent(q)}` : '';
        return apiRequest(`/api/dashboard${qs}`);
    },
    getDashboardChecked: (ifNoneMatch = '') => apiRequest('/api/dashboard', {
        ifNoneMatch,
        withMeta: true,
    }),
    resolveFeedback: (id) => apiRequest('/api/dashboard', {
        method: 'PATCH',
        body: { action: 'resolve_feedback', id },
    }),

    getClients: (params = {}) => {
        // light: elenco senza esercizi, le schede complete si scaricano quando servono
        const sp = new URLSearchParams({ light: '1' });
        if (params.channel && params.channel !== 'all') sp.set('channel', params.channel);
        if (params.payment) sp.set('payment', params.payment);
        if (params.q) sp.set('q', params.q);
        return apiRequest(`/api/clients?${sp.toString()}`);
    },
    createClient: (payload) => apiRequest('/api/clients', { method: 'POST', body: payload }),
    updateClient: (payload) => apiRequest('/api/clients', { method: 'PATCH', body: payload }),
    deleteClient: (id) => apiRequest(`/api/clients?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),

    getPlans: (clientId = '') => {
        const qs = clientId ? `?client_id=${encodeURIComponent(clientId)}` : '';
        return apiRequest(`/api/plans${qs}`);
    },
    getPlanFeedbacks: (planId) => apiRequest(`/api/plans?feedback_plan_id=${encodeURIComponent(planId)}`),
    createPlan: (payload) => apiRequest('/api/plans', { method: 'POST', body: payload }),
    updatePlan: (payload) => apiRequest('/api/plans', { method: 'PATCH', body: payload }),
    deletePlan: (id) => apiRequest(`/api/plans?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),

    // Shifts (Scheduler & Supershift)
    getShifts: (params) => {
        if (typeof params === 'string' && params) {
            return apiRequest(`/api/shifts?month=${encodeURIComponent(params)}`);
        }
        const sp = new URLSearchParams();
        if (params && typeof params === 'object') {
            if (params.from && params.to) {
                sp.set('from', params.from);
                sp.set('to', params.to);
            } else if (params.month) {
                sp.set('month', params.month);
            }
        }
        const qs = sp.toString() ? `?${sp.toString()}` : '';
        return apiRequest(`/api/shifts${qs}`);
    },
    createShiftTemplate: (payload) => apiRequest('/api/shifts', {
        method: 'POST',
        body: { entity: 'template', ...payload },
    }),
    updateShiftTemplate: (payload) => apiRequest('/api/shifts', {
        method: 'PATCH',
        body: { entity: 'template', ...payload },
    }),
    deleteShiftTemplate: (id) => apiRequest(`/api/shifts?entity=template&id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
    }),
    createShiftEntry: (payload) => apiRequest('/api/shifts', {
        method: 'POST',
        body: { entity: 'entry', ...payload },
    }),
    updateShiftEntry: (payload) => apiRequest('/api/shifts', {
        method: 'PATCH',
        body: { entity: 'entry', ...payload },
    }),
    rotateShifts: (payload) => apiRequest('/api/shifts', {
        method: 'POST',
        body: { entity: 'entry', action: 'rotate', ...payload },
    }),
    deleteShiftEntry: (id) => apiRequest(`/api/shifts?entity=entry&id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
    }),

    getCustomExercises: (muscle = '') => {
        const qs = muscle && muscle !== 'all' ? `?muscle=${encodeURIComponent(muscle)}` : '';
        return apiRequest(`/api/exercises${qs}`);
    },
    createCustomExercise: (payload) => apiRequest('/api/exercises', { method: 'POST', body: payload }),
    updateCustomExercise: (payload) => apiRequest('/api/exercises', { method: 'PATCH', body: payload }),
    deleteCustomExercise: (id) => apiRequest(`/api/exercises?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),

    getTasks: () => apiRequest('/api/tasks'),
    createTask: (payload) => apiRequest('/api/tasks', { method: 'POST', body: payload }),
    updateTask: (payload) => apiRequest('/api/tasks', { method: 'PATCH', body: payload }),
    deleteTask: (id) => apiRequest(`/api/tasks?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
    clearDoneTasks: () => apiRequest('/api/tasks?clear_done=1', { method: 'DELETE' }),

    parsePdfWithAi: (files) => apiRequest('/api/parse-pdf', { method: 'POST', body: { files } }),
    parseTextWithAi: (text, totalWeeks = 6) => apiRequest('/api/parse-pdf', {
        method: 'POST',
        body: { text, total_weeks: totalWeeks },
    }),
};