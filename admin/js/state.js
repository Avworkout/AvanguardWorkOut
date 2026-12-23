/* ====================================================================
    AVANGUARD PT v3.2 — STATO GLOBALE DASHBOARD, MUSCOLI & HELPER UI
   ==================================================================== */
export const MUSCLE_META = [
    { slug: 'chest',      label: 'Pettorali',   side: 'front' },
    { slug: 'shoulders',  label: 'Spalle',      side: 'both'  },
    { slug: 'biceps',     label: 'Bicipiti',    side: 'front' },
    { slug: 'forearms',   label: 'Avambracci',  side: 'both'  },
    { slug: 'abs',        label: 'Addome',      side: 'front' },
    { slug: 'quads',      label: 'Quadricipiti',side: 'front' },
    { slug: 'traps',      label: 'Trapezio',    side: 'back'  },
    { slug: 'back',       label: 'Dorsali',     side: 'back'  },
    { slug: 'triceps',    label: 'Tricipiti',   side: 'back'  },
    { slug: 'glutes',     label: 'Glutei',      side: 'back'  },
    { slug: 'hamstrings', label: 'Femorali',    side: 'back'  },
    { slug: 'calves',     label: 'Polpacci',    side: 'back'  },
];

export const MUSCLE_LABEL_MAP = Object.fromEntries(MUSCLE_META.map(m => [m.slug, m.label]));

export function getLocalIsoDate(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getCurrentMonthKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function createInitialState() {
    const todayIso = getLocalIsoDate();
    const curMonth = getCurrentMonthKey();


    return {
        templates: [],
        trainer: null,
        activeView: 'dashboard',
        loading: {
            dashboard: false,
            archive: false,
            exercises: false,
            calendar: false,
        },

        dashboard: {
            kpis: { plans_month: 0, expiring_soon: 0, revenue_month: 0, unpaid_amount: 0 },
            client_breakdown: { total_active: 0, privato: 0, studio: 0, online: 0 },
            monthly_revenue_chart: [],
            expiring_plans: [],
            inactive_clients: [],
            follow_ups: [],
            tasks: [],
            exercise_feedbacks: [],
        },

        bodySide: 'sfondo',
        hoveredMuscle: null,
        selectedMuscle: 'chest',

        baseExercises: [],
        customExercises: [],
        exerciseFilters: {
            muscle: 'all',
            search: '',
            equipment: 'all',
            difficulty: 'all',
            source: 'all',
        },

        clients: [],
        selectedClientId: null,
        archiveViewMode: 'grid', // 'grid' | 'detail'
        archiveFilters: {
            q: '',
            channel: 'all',
            unpaidOnly: false,
        },


        editor: {
            mode: 'create',
            planId: null,
            clientId: null,
            clientName: '',
            title: 'Scheda 1',
            notes: '',
            clientNotes: [],
            total_weeks: 6,
            channel: 'privato',
            price: '',
            is_paid: false,
            start_date: todayIso,
            recontact_date: '',
            previewMode: 'app',
            heatmapMuscle: null,
            clientPlans: [],
            prevPlanId: null,
            prevPlanWeek: 1,
            prevPlanDayIdx: 0,
            prevPlanTab: 'day', // 'day' | 'notes'
            feedbackPlanId: null, // scheda di riferimento delle segnalazioni
            feedbackPlanTitle: '',
            feedbacks: [],
            feedbackStatus: 'ok', // 'loading' | 'ok' | 'error'
            activeEditorTab: 'day', // 'notes' | 'day'
            activeDayIdx: 0,
            days: [],
            isDirty: false,
        },

        calendar: {
            month: curMonth,
            miniMonth: curMonth,
            anchorDate: todayIso,
            viewMode: (typeof window !== 'undefined' && window.innerWidth <= 780) ? 'day' : 'week',
            templates: [],
            entries: [],
            recontactMarkers: [],
            summary: { total_entries: 0, total_hours: 0, estimated_pay: 0, by_template: [] },
            brushTemplateId: null,
            brushUseSlotTime: true,
            hiddenTemplateIds: new Set(),
            sidebarTab: 'summary', // 'summary' | 'brush'
            workHoursStart: 8 * 60,  // 08:00
            workHoursEnd: 20 * 60,   // 20:00
        },
    };
}

export const adminState = createInitialState();

export function resetAdminState() {
    const keepBase = adminState.baseExercises;
    Object.assign(adminState, createInitialState());
    adminState.baseExercises = keepBase;
}

export const adminHooks = {
    navigateTo: () => {},
    refreshDashboard: async () => {},
    refreshArchive: async () => {},
    refreshExercises: async () => {},
    refreshCalendar: async () => {},
    openClientModal: () => {},
    openPlanEditorForClient: () => {},
    openExercisesForMuscle: () => {},
    insertExerciseIntoEditor: () => {},
    showCodeReveal: () => {},
    onUnauthorized: () => {},
    stopLiveSync: () => {},
};

export function registerAdminHooks(partial) {
    Object.assign(adminHooks, partial);
}

export function getAllExercises() {
    const base = adminState.baseExercises.map(ex => ({
        ...ex,
        source: 'base',
        created_by_name: null,
        added_by_label: '',
        is_owner: false,
    }));
    return [...adminState.customExercises, ...base];
}

export function getExerciseCountByMuscle() {
    const counts = Object.fromEntries(MUSCLE_META.map(m => [m.slug, 0]));
    for (const ex of getAllExercises()) {
        if (counts[ex.muscle_group] !== undefined) {
            counts[ex.muscle_group] += 1;
        }
    }
    return counts;
}

export function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[ch]));
}

export function formatEur(amount) {
    const n = Number(amount) || 0;
    return `€${n.toLocaleString('it-IT', {
        minimumFractionDigits: n % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
    })}`;
}

export function getInitials(name) {
    const parts = String(name || 'PT').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'PT';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatDateIt(isoDate) {
    if (!isoDate || typeof isoDate !== 'string') return '—';
    const [y, m, d] = isoDate.slice(0, 10).split('-');
    if (!y || !m || !d) return isoDate;
    return `${d}/${m}/${y}`;
}

export function openModal(id) {
    document.getElementById(id)?.classList.remove('hidden');
}

export function closeModal(id) {
    document.getElementById(id)?.classList.add('hidden');
}

export function showToast(message, type = 'ok') {
    const host = document.getElementById('toast-container');
    if (!host) return;
    const el = document.createElement('div');
    el.className = `toast ${type === 'err' ? 'is-err' : 'is-ok'}`;
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => {
        el.style.opacity = '0';
        el.style.transition = 'opacity 180ms ease';
        setTimeout(() => el.remove(), 200);
    }, 2800);
}

const SWR_CACHE_PREFIX = 'avanguard_pt_swr_v1_';
const SWR_MAX_AGE_MS = 30 * 60 * 1000;

export function saveSwrCache(trainerId, slice) {
    if (!trainerId) return;
    try {
        const key = `${SWR_CACHE_PREFIX}${trainerId}`;
        const prev = loadSwrCache(trainerId, { ignoreAge: true }) || {};
        sessionStorage.setItem(key, JSON.stringify({
            ...prev,
            ...slice,
            savedAt: Date.now(),
        }));
    } catch (_) {}
}

export function loadSwrCache(trainerId, { ignoreAge = false } = {}) {
    if (!trainerId) return null;
    try {
        const raw = sessionStorage.getItem(`${SWR_CACHE_PREFIX}${trainerId}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        if (!ignoreAge && (Date.now() - (Number(parsed.savedAt) || 0)) > SWR_MAX_AGE_MS) {
            return null;
        }
        return parsed;
    } catch (_) {
        return null;
    }
}

export function clearSwrCache(trainerId = null) {
    try {
        if (trainerId) {
            sessionStorage.removeItem(`${SWR_CACHE_PREFIX}${trainerId}`);
        } else {
            Object.keys(sessionStorage).forEach((k) => {
                if (k.startsWith(SWR_CACHE_PREFIX)) sessionStorage.removeItem(k);
            });
        }
    } catch (_) {}
}