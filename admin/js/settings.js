/* ====================================================================
   AVANGUARD PT v3.1 — IMPOSTAZIONI (6 TEMI · 4 SFONDI SITO · 6 CARD)
   ==================================================================== */

import { escapeHtml, showToast } from './state.js';
import { syncGrainMassTheme } from './grain-mass.js';
import { syncCardEffectsTheme } from './card-effects.js';

const PREFS_KEY = 'avanguard_pt_appearance_v1';

export const ADMIN_THEMES = [
    { id: 'gold',     name: 'Oro Avanguard', primary: '#e2b83b', strong: '#f5d061', dark: '#b88a22', rgb: '226, 184, 59',  contrast: '#111318', logoFilter: 'brightness(0)',           grain1: '#f5d061', grain2: '#9a5812' },
    { id: 'crimson',  name: 'Cremisi',       primary: '#f43f5e', strong: '#fb7185', dark: '#be123c', rgb: '244, 63, 94',   contrast: '#ffffff', logoFilter: 'brightness(0) invert(1)', grain1: '#fb7185', grain2: '#9f1239' },
    { id: 'emerald',  name: 'Smeraldo',      primary: '#10b981', strong: '#34d399', dark: '#047857', rgb: '16, 185, 129',  contrast: '#042319', logoFilter: 'brightness(0)',           grain1: '#34d399', grain2: '#0f766e' },
    { id: 'cobalt',   name: 'Cobalto',       primary: '#3b82f6', strong: '#60a5fa', dark: '#1d4ed8', rgb: '59, 130, 246',  contrast: '#ffffff', logoFilter: 'brightness(0) invert(1)', grain1: '#60a5fa', grain2: '#3730a3' },
    { id: 'amethyst', name: 'Ametista',      primary: '#a855f7', strong: '#c084fc', dark: '#7e22ce', rgb: '168, 85, 247',  contrast: '#ffffff', logoFilter: 'brightness(0) invert(1)', grain1: '#c084fc', grain2: '#6b21a8' },
    { id: 'platinum', name: 'Platino',       primary: '#e4e4e7', strong: '#ffffff', dark: '#a1a1aa', rgb: '228, 228, 231', contrast: '#09090b', logoFilter: 'brightness(0)',           grain1: '#f4f4f5', grain2: '#52525b' },
];

export const SITE_BACKGROUNDS = [
    { id: '1', name: 'Ossidiana Glow',  desc: 'Luci ambientali del tema', preview: 'radial-gradient(circle at 20% 20%, rgba(var(--amber-rgb, 226,184,59), 0.45), transparent 60%), #080a0f' },
    { id: '2', name: 'Carbon Grid',     desc: 'Micro-griglia tecnica',    preview: 'linear-gradient(rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.12) 1px, transparent 1px), #07090d' },
    { id: '3', name: 'Aurora Notturna', desc: 'Sfumatura blu / viola',    preview: 'radial-gradient(circle at 18% 22%, rgba(99,102,241,0.55), transparent 55%), radial-gradient(circle at 82% 80%, rgba(14,165,233,0.45), transparent 55%), #070812' },
    { id: '4', name: 'AMOLED Nero',     desc: 'Nero puro assoluto',       preview: '#000000' },
];

export const CARD_BACKGROUNDS = [
    { id: '1', name: 'Vetro Ossidiana', desc: 'Glass scuro pulito',        preview: 'linear-gradient(155deg, rgba(255,255,255,0.12), rgba(14,17,25,0.92))' },
    { id: '2', name: 'Bagliore Tema',   desc: 'Aura viva del tema',        preview: 'radial-gradient(circle at 50% 20%, rgba(var(--amber-rgb, 226,184,59), 0.50), transparent 72%), #0d1018' },
    { id: '3', name: 'Griglia Studio',  desc: 'Pattern blueprint',         preview: 'linear-gradient(rgba(255,255,255,0.13) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.13) 1px, transparent 1px), #0f141e' },
    { id: '5', name: 'Grain Mass',      desc: 'Seta particellare live',    preview: 'radial-gradient(ellipse 90% 48% at 32% 62%, var(--grain-1, #f5d061) 0%, transparent 62%), radial-gradient(ellipse 85% 44% at 72% 38%, var(--grain-2, #9a5812) 0%, transparent 64%), #07090f' },
    { id: '6', name: 'Cursor Wave',     desc: 'Griglia interattiva onde',  preview: 'radial-gradient(circle at 58% 46%, rgba(var(--amber-rgb, 226,184,59), 0.55) 0%, transparent 48%), radial-gradient(rgba(255,255,255,0.28) 1.5px, transparent 1.5px), #070a11' },
    { id: '7', name: 'Voxel Arc',       desc: 'Orizzonte voxel ondulato',  preview: 'radial-gradient(ellipse 110% 55% at 50% 95%, var(--grain-1, #f5d061) 0%, var(--grain-2, #9a5812) 38%, transparent 70%), linear-gradient(180deg, #06080f 0%, #0b101b 100%)' },
];

const DEFAULT_PREFS = { theme: 'gold', siteBg: '1', cardBg: '5' };

let _prefs = { ...DEFAULT_PREFS };

export function getAdminAppearance() {
    return { ..._prefs };
}

export function getActiveThemeGrainColors() {
    const theme = ADMIN_THEMES.find(t => t.id === _prefs.theme) || ADMIN_THEMES[0];
    return { color1: theme.grain1, color2: theme.grain2 };
}

function loadPrefs() {
    try {
        const raw = localStorage.getItem(PREFS_KEY);
        if (!raw) return { ...DEFAULT_PREFS };
        const parsed = JSON.parse(raw);
        return {
            theme: ADMIN_THEMES.some(t => t.id === parsed.theme) ? parsed.theme : DEFAULT_PREFS.theme,
            siteBg: SITE_BACKGROUNDS.some(b => b.id === String(parsed.siteBg)) ? String(parsed.siteBg) : DEFAULT_PREFS.siteBg,
            cardBg: CARD_BACKGROUNDS.some(c => c.id === String(parsed.cardBg)) ? String(parsed.cardBg) : DEFAULT_PREFS.cardBg,
        };
    } catch (_) {
        return { ...DEFAULT_PREFS };
    }
}

function savePrefs() {
    try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(_prefs));
    } catch (_) {}
}

export function applyAdminAppearance() {
    const theme = ADMIN_THEMES.find(t => t.id === _prefs.theme) || ADMIN_THEMES[0];
    const root = document.documentElement;

    root.setAttribute('data-admin-theme', theme.id);
    root.setAttribute('data-site-bg', _prefs.siteBg);
    root.setAttribute('data-card-bg', _prefs.cardBg);

    root.style.setProperty('--amber', theme.primary);
    root.style.setProperty('--amber-strong', theme.strong);
    root.style.setProperty('--amber-hover', theme.strong);
    root.style.setProperty('--amber-dark', theme.dark);
    root.style.setProperty('--amber-rgb', theme.rgb);
    root.style.setProperty('--amber-soft', `rgba(${theme.rgb}, 0.15)`);
    root.style.setProperty('--amber-border', `rgba(${theme.rgb}, 0.42)`);
    root.style.setProperty('--amber-contrast', theme.contrast);
    root.style.setProperty('--logo-img-filter', theme.logoFilter);
    root.style.setProperty('--grain-1', theme.grain1);
    root.style.setProperty('--grain-2', theme.grain2);

    syncGrainMassTheme(theme.grain1, theme.grain2);
    syncCardEffectsTheme(theme.grain1, theme.grain2);
}

export function renderSettingsView() {
    const themeObj = ADMIN_THEMES.find(t => t.id === _prefs.theme) || ADMIN_THEMES[0];
    const siteObj = SITE_BACKGROUNDS.find(b => b.id === _prefs.siteBg) || SITE_BACKGROUNDS[0];
    const cardObj = CARD_BACKGROUNDS.find(c => c.id === _prefs.cardBg) || CARD_BACKGROUNDS[0];

    const tLbl = document.getElementById('settings-theme-label');
    const sLbl = document.getElementById('settings-site-bg-label');
    const cLbl = document.getElementById('settings-card-bg-label');
    if (tLbl) tLbl.textContent = themeObj.name;
    if (sLbl) sLbl.textContent = siteObj.name;
    if (cLbl) cLbl.textContent = cardObj.name;

    const themesEl = document.getElementById('settings-themes-grid');
    if (themesEl) {
        themesEl.innerHTML = ADMIN_THEMES.map(t => `
            <button type="button" class="settings-choice-card ${t.id === _prefs.theme ? 'active' : ''}" data-set-theme="${escapeHtml(t.id)}">
                <span class="settings-theme-swatch" style="background:linear-gradient(135deg, ${t.strong}, ${t.primary}, ${t.dark});"></span>
                <span class="settings-choice-name">${escapeHtml(t.name)}</span>
            </button>
        `).join('');
    }

    const siteEl = document.getElementById('settings-site-bg-grid');
    if (siteEl) {
        siteEl.innerHTML = SITE_BACKGROUNDS.map(bg => `
            <button type="button" class="settings-choice-card is-bg ${bg.id === _prefs.siteBg ? 'active' : ''}" data-set-site-bg="${escapeHtml(bg.id)}">
                <span class="settings-bg-thumb" style="background:${bg.preview};background-size:14px 14px;"></span>
                <span class="settings-choice-name">${escapeHtml(bg.name)}</span>
                <span class="settings-choice-desc">${escapeHtml(bg.desc)}</span>
            </button>
        `).join('');
    }

    const cardEl = document.getElementById('settings-card-bg-grid');
    if (cardEl) {
        cardEl.innerHTML = CARD_BACKGROUNDS.map(bg => {
            const bgSize = bg.id === '3'
                ? '14px 14px'
                : (bg.id === '6' ? '100% 100%, 10px 10px' : 'cover');
            return `
                <button type="button" class="settings-choice-card is-bg ${bg.id === _prefs.cardBg ? 'active' : ''}" data-set-card-bg="${escapeHtml(bg.id)}">
                    <span class="settings-bg-thumb" style="background:${bg.preview};background-size:${bgSize};"></span>
                    <span class="settings-choice-name">${escapeHtml(bg.name)}</span>
                    <span class="settings-choice-desc">${escapeHtml(bg.desc)}</span>
                </button>
            `;
        }).join('');
    }
}

export function initSettings() {
    _prefs = loadPrefs();
    applyAdminAppearance();

    document.getElementById('view-settings')?.addEventListener('click', (e) => {
        const themeBtn = e.target.closest('[data-set-theme]');
        if (themeBtn) {
            _prefs.theme = themeBtn.dataset.setTheme;
            savePrefs();
            applyAdminAppearance();
            renderSettingsView();
            return;
        }

        const siteBtn = e.target.closest('[data-set-site-bg]');
        if (siteBtn) {
            _prefs.siteBg = siteBtn.dataset.setSiteBg;
            savePrefs();
            applyAdminAppearance();
            renderSettingsView();
            return;
        }

        const cardBtn = e.target.closest('[data-set-card-bg]');
        if (cardBtn) {
            _prefs.cardBg = cardBtn.dataset.setCardBg;
            savePrefs();
            applyAdminAppearance();
            renderSettingsView();
        }
    });

    document.getElementById('settings-reset-btn')?.addEventListener('click', () => {
        _prefs = { ...DEFAULT_PREFS };
        savePrefs();
        applyAdminAppearance();
        renderSettingsView();
        showToast('Impostazioni grafiche ripristinate.');
    });
}