/* ====================================================================
   AVANGUARD PT v3.1 — STATO GLOBALE DASHBOARD, MUSCOLI & HELPER UI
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

const now = new Date();
const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

export const adminState = {
    trainer: null,
    activeView: 'dashboard', // 'dashboard' | 'exercises' | 'archive' | 'plan-editor' | 'calendar'

    // Dashboard data
    dashboard: {
        kpis: { plans_month: 0, expiring_soon: 0, revenue_month: 0, unpaid_amount: 0 },
        client_breakdown: { total_active: 0, privato: 0, studio: 0, online: 0 },
        monthly_revenue_chart: [],
        follow_ups: [],
    },

    // Body map state
    bodySide: 'upper', // 'upper' | 'front' | 'back'
    hoveredMuscle: null,
    selectedMuscle: 'chest',

    // Exercises catalog
    baseExercises: [],
    customExercises: [],
    exerciseFilters: {
        muscle: 'all',
        search: '',
        equipment: 'all',
        difficulty: 'all',
        source: 'all',
    },

    // Archive & Clients
    clients: [],
    selectedClientId: null,
    archiveFilters: {
        q: '',
        channel: 'all',
        unpaidOnly: false,
    },

    // Plan Editor draft
    editor: {
        mode: 'create', // 'create' | 'edit'
        planId: null,
        clientId: null,
        clientName: '',
        title: 'Scheda 1',
        total_weeks: 6,
        channel: 'privato',
        price: '',
        is_paid: false,
        start_date: new Date().toISOString().slice(0, 10),
        recontact_date: '',
        previewMode: 'app', // 'app' | 'pdf'
        activeDayIdx: 0,
        days: [],
    },

    // Calendar Supershift
    calendar: {
        month: defaultMonth,
        templates: [],
        entries: [],
        recontactMarkers: [],
        summary: { total_entries: 0, total_hours: 0, estimated_pay: 0, by_template: [] },
        brushTemplateId: null,
    },
};

// Registry di callback tra moduli (evita dipendenze circolari)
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