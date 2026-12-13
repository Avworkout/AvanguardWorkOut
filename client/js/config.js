/* ====================================================================
   AVANGUARD WORKOUT v3.1 — CONFIGURAZIONE, TEMI, SFONDI, ICONE SVG
   ==================================================================== */

export const CLOUD_ENABLED = true;
export const STORAGE_KEY = 'gym_tracker_pro_v6';
export const DIRTY_KEY = 'avanguard_dirty';
export const CLOUD_DEBOUNCE_MS = 4000;
export const WEIGHT_INPUT_DEBOUNCE_MS = 500;


export const MIN_PROGRAM_WEEKS = 1;
export const DEFAULT_PROGRAM_WEEKS = 6;
export const MAX_PROGRAM_WEEKS = 12;

export const NAV_TABS_ORDER = ['workout', 'weight', 'report', 'settings'];




export const THEMES = {
    red:       { label: 'Crimson',     400: '#fb7185', 500: '#f43f5e', 600: '#e11d48', 700: '#be123c', rgb: '244, 63, 94',   contrast: '#ffffff' },
    ruby:      { label: 'Scarlet',     400: '#f87171', 500: '#dc2626', 600: '#b91c1c', 700: '#991b1b', rgb: '220, 38, 38',   contrast: '#ffffff' },
    orange:    { label: 'Volcanic',    400: '#fb923c', 500: '#f97316', 600: '#ea580c', 700: '#c2410c', rgb: '249, 115, 22',  contrast: '#ffffff' },
    copper:    { label: 'Copper',      400: '#e09866', 500: '#c6733b', 600: '#a85b28', 700: '#87451b', rgb: '198, 115, 59',  contrast: '#ffffff' },
    yellow:    { label: 'Solar Gold',  400: '#fbbf24', 500: '#f59e0b', 600: '#d97706', 700: '#b45309', rgb: '245, 158, 11',  contrast: '#111318' },
    lime:      { label: 'Volt',        400: '#a3e635', 500: '#84cc16', 600: '#65a30d', 700: '#4d7c0f', rgb: '132, 204, 22',  contrast: '#0b1604' },
    green:     { label: 'Emerald',     400: '#34d399', 500: '#10b981', 600: '#059669', 700: '#047857', rgb: '16, 185, 129',  contrast: '#06281e' },
    teal:      { label: 'Abyss',       400: '#2dd4bf', 500: '#14b8a6', 600: '#0d9488', 700: '#0f766e', rgb: '20, 184, 166',  contrast: '#042625' },
    cyan:      { label: 'Glacier',     400: '#22d3ee', 500: '#06b6d4', 600: '#0891b2', 700: '#0e7490', rgb: '6, 182, 212',   contrast: '#06242b' },
    blue:      { label: 'Cobalt',      400: '#60a5fa', 500: '#3b82f6', 600: '#2563eb', 700: '#1d4ed8', rgb: '59, 130, 246',  contrast: '#ffffff' },
    indigo:    { label: 'Midnight',    400: '#818cf8', 500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', rgb: '99, 102, 241',  contrast: '#ffffff' },
    purple:    { label: 'Ultraviolet', 400: '#c084fc', 500: '#a855f7', 600: '#9333ea', 700: '#7e22ce', rgb: '168, 85, 247',  contrast: '#ffffff' },
    pink:      { label: 'Plasma',      400: '#f472b6', 500: '#ec4899', 600: '#db2777', 700: '#be185d', rgb: '236, 72, 153',  contrast: '#ffffff' },
    zinc:      { label: 'Titanium',    adaptive: true },
    cyber:     { label: 'Cyber',       400: '#fde047', 500: '#facc15', 600: '#eab308', 700: '#ca8a04', rgb: '250, 204, 21',  contrast: '#111318' },
    champagne: { label: 'Champagne',   400: '#e6cfa8', 500: '#d4b483', 600: '#b8945e', 700: '#967442', rgb: '212, 180, 131', contrast: '#111318' },
    mint: {
        label: 'Hyper Mint',
        400: '#5eead4',
        500: '#00f5a0',
        600: '#00d98b',
        700: '#0d9488',
        rgb: '0, 245, 160',
        contrast: '#032016',
        dot: 'linear-gradient(135deg, #00f5a0 0%, #0d9488 100%)',
    },
    holo: {
        label: 'Holo Prism',
        400: '#38bdf8',
        500: '#a78bfa',
        600: '#8b5cf6',
        700: '#f43f5e',
        rgb: '167, 139, 250',
        contrast: '#0f0a1e',
        dot: 'linear-gradient(135deg, #38bdf8 0%, #a78bfa 50%, #f43f5e 100%)',
    },
};

export const BACKGROUNDS = [
    { id: 1,  name: 'Sfondo 1',  desc: 'Luci soffuse' },
    { id: 2,  name: 'Sfondo 2',  desc: 'Grigi & Nero' },
    { id: 3,  name: 'Sfondo 3',  desc: 'Fascio obliquo' },
    { id: 4,  name: 'Sfondo 4',  desc: 'Aurora mesh' },
    { id: 5,  name: 'Sfondo 5',  desc: 'Ossidiana grid' },
    { id: 6,  name: 'Sfondo 6',  desc: 'Carbonio / Kevlar' },
    { id: 7,  name: 'Sfondo 7',  desc: 'Radar concentrico' },
    { id: 8,  name: 'Sfondo 8',  desc: 'Topografia' },
    { id: 9,  name: 'Sfondo 9',  desc: 'Ghisa spazzolata' },
    { id: 10, name: 'Sfondo 10', desc: 'Onda sismica' },
    { id: 11, name: 'Sfondo 11', desc: 'AMOLED Pure Black' },
    { id: 12, name: 'Sfondo 12', desc: 'Strawhat' },
    { id: 13, name: 'Sfondo 13', desc: 'Astrolabio' },
    { id: 14, name: 'Sfondo 14', desc: 'Fiore della Vita' },
    { id: 15, name: 'Sfondo 15', desc: 'Mappa Stellare' },
    { id: 16, name: 'Sfondo 16', desc: 'Velo Astrale' },
    { id: 17, name: 'Sfondo 17', desc: 'Apple Silk' },
    { id: 18, name: 'Sfondo 18', desc: 'Eclissi di Sangue' },
];

export const UI_SVG = {
    check:   `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    trendUp: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`,
    dots:    `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>`,
    edit:    `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>`,
    trash:   `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
    plus:    `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    bolt:    `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
    flame:   `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c.6 3.2-1.8 5.2-1.8 7.5 0 1.4 1.1 2.5 2.5 2.5 1.7 0 2.8-1.5 2.8-3.3 0-.8-.2-1.6-.6-2.3 2.5 1.6 4.1 4.4 4.1 7.4A7 7 0 0 1 5 13.8C5 9.2 8.2 5.3 12 2z"/></svg>`,
    clock:   `<svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`,
    play:    `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
    pause:   `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
    arrowUp: `<svg class="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><polyline points="5 12 12 5 19 12"/></svg>`,
    cloud:   `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`,
    cloudUp: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M12 12v9"/><path d="m16 16-4-4-4 4"/></svg>`,
    cloudOff:`<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 2 20 20"/><path d="M5.78 5.78A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.31-.19"/><path d="M21.16 15.5A4.5 4.5 0 0 0 17.5 10h-1.79A7 7 0 0 0 9.4 5.14"/></svg>`,
    compass: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>`,
    note:    `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/><path d="M8 13h8"/><path d="M8 17h5"/></svg>`,
    noteSm:  `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/><path d="M8 13h8"/><path d="M8 17h5"/></svg>`,
    sadFace: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>`,
    chevronDown: `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,  
    focus:   `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/></svg>`,
};

export const DAY_ICONS = {
    chest:     { label: 'Petto',     svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8c0-2 2-3 4-3h8c2 0 4 1 4 3v3c0 3-2.5 5-5 5h-1.5a1.5 1.5 0 0 1-1.5-1.5V9"/><path d="M12 9v5.5A1.5 1.5 0 0 1 10.5 16H9c-2.5 0-5-2-5-5V8"/><path d="M7 19h10"/></svg>` },
    legs:      { label: 'Gambe',     svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12"/><path d="M8 4v6l-1.5 5.5L8 20h2.5l.5-5 1-5 1 5 .5 5H16l1.5-4.5L16 10V4"/></svg>` },
    back:      { label: 'Dorso',     svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4-2 4 2 4-2 4 2-2.5 8-3.5 6h-4l-3.5-6L4 6z"/><line x1="12" y1="6" x2="12" y2="20"/><path d="M8.5 10.5 12 12l3.5-1.5"/></svg>` },
    shoulders: { label: 'Spalle',    svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5.5" r="2.2"/><path d="M4 12a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2.5a2 2 0 0 1-2 2h-1V19H7v-2.5H6a2 2 0 0 1-2-2V12z"/><path d="M8 11v4"/><path d="M16 11v4"/></svg>` },
    arms:      { label: 'Braccia',   svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15c0-4 2-7 5-8l2 2-2 2.5c2-.5 4.5.5 5.5 2.5.8 1.6.2 4-2 4.8-2.2.8-6.5.5-8.5-1.3V15z"/><path d="M11 7l1.5-2.5 2.5 1"/></svg>` },
    push:      { label: 'Push',      svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="19" x2="20" y2="19"/><path d="M12 15V5"/><polyline points="7 10 12 5 17 10"/></svg>` },
    pull:      { label: 'Pull',      svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="5" x2="20" y2="5"/><path d="M12 9v10"/><polyline points="7 14 12 19 17 14"/></svg>` },
    core:      { label: 'Core',      svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="12" height="16" rx="4"/><line x1="12" y1="4" x2="12" y2="20"/><line x1="6" y1="9.5" x2="18" y2="9.5"/><line x1="6" y1="14.5" x2="18" y2="14.5"/></svg>` },
    fullbody:  { label: 'Full Body', svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.5" r="2"/><path d="M5 9l7 1.5L19 9"/><path d="M12 10.5V15"/><path d="M9 21l3-6 3 6"/></svg>` },
    cardio:    { label: 'Cardio',    svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>` },
    dumbbell:  { label: 'Generico',  svg: `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10v4"/><path d="M21 10v4"/><rect x="5" y="7" width="3" height="10" rx="1"/><rect x="16" y="7" width="3" height="10" rx="1"/><line x1="8" y1="12" x2="16" y2="12"/></svg>` },
};

export function detectDayIcon(name) {
    const s = String(name || '').toLowerCase();
    if (/petto|chest|panca/.test(s)) return 'chest';
    if (/gamb|leg|squat|glute|lower/.test(s)) return 'legs';
    if (/dors|schien|back|trazion/.test(s)) return 'back';
    if (/spall|deltoid|shoulder/.test(s)) return 'shoulders';
    if (/bracc|bicip|tricip|arm/.test(s)) return 'arms';
    if (/push|spint/.test(s)) return 'push';
    if (/pull|tirat/.test(s)) return 'pull';
    if (/addom|core|abs/.test(s)) return 'core';
    if (/cardio|corsa|hiit/.test(s)) return 'cardio';
    if (/full|total|upper/.test(s)) return 'fullbody';
    return 'dumbbell';
}

export function getDayIconSvg(day) {
    const key = (day && day.icon && DAY_ICONS[day.icon]) ? day.icon : detectDayIcon(day?.name);
    return DAY_ICONS[key].svg;
}

export function getResolvedTheme(themeKey, mode) {
    const t = THEMES[themeKey] || THEMES.yellow;
    if (t.adaptive) {
        return mode === 'light'
            ? { 400: '#3f3f46', 500: '#18181b', 600: '#09090b', 700: '#000000', rgb: '24, 24, 27', contrast: '#ffffff' }
            : { 400: '#e4e4e7', 500: '#f4f4f5', 600: '#d4d4d8', 700: '#a1a1aa', rgb: '244, 244, 245', contrast: '#09090b' };
    }
    return t;
}

export function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}