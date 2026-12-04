/* ====================================================================
   AVANGUARD PT v3.2 — CALENDAR STORE (O(1) INDEX, RANGE CACHE & OPTIMISTIC UI)
   ==================================================================== */

import { api } from '../api.js';
import { adminState, showToast } from '../state.js';
import {
    getMonthKey,
    getMonthBounds,
    getVisibleDates,
    computeEntryStats,
    computeSummary,
} from './utils.js';

let _dataVersion = 0;
let _indexedVersion = -1;

const _loadedMonths = new Set();
const _inFlightMonths = new Map();

let _tplMap = new Map();
let _entriesById = new Map();
let _entriesByDate = new Map();
let _recontactsByDate = new Map();

function bumpVersion() {
    _dataVersion += 1;
}

function rebuildIndexesIfNeeded() {
    if (_indexedVersion === _dataVersion) return;

    const cal = adminState.calendar;
    _tplMap = new Map(cal.templates.map(t => [t.id, t]));
    _entriesById = new Map();
    _entriesByDate = new Map();
    _recontactsByDate = new Map();

    for (const e of cal.entries) {
        _entriesById.set(e.id, e);
        const k = String(e.shift_date || '').slice(0, 10);
        if (!k) continue;
        let list = _entriesByDate.get(k);
        if (!list) {
            list = [];
            _entriesByDate.set(k, list);
        }
        list.push(e);
    }

    for (const r of cal.recontactMarkers || []) {
        const k = String(r.recontact_date || '').slice(0, 10);
        if (!k) continue;
        let list = _recontactsByDate.get(k);
        if (!list) {
            list = [];
            _recontactsByDate.set(k, list);
        }
        list.push(r);
    }

    _indexedVersion = _dataVersion;
}

export function resetCalendarStoreCache() {
    _loadedMonths.clear();
    _inFlightMonths.clear();
    bumpVersion();
}

export function getDataVersion() {
    return _dataVersion;
}

export function getTemplateMap() {
    rebuildIndexesIfNeeded();
    return _tplMap;
}

export function getEntryById(id) {
    rebuildIndexesIfNeeded();
    return _entriesById.get(id) || null;
}

export function getEntriesForDate(isoDate, { respectFilters = true } = {}) {
    rebuildIndexesIfNeeded();
    const list = _entriesByDate.get(isoDate) || [];
    if (!respectFilters) return list;
    const hidden = adminState.calendar.hiddenTemplateIds;
    if (!hidden || hidden.size === 0) return list;
    return list.filter(e => !hidden.has(e.template_id));
}

export function getRecontactsForDate(isoDate) {
    rebuildIndexesIfNeeded();
    return _recontactsByDate.get(isoDate) || [];
}

export function getEntriesForMonth(ym) {
    const prefix = `${ym}-`;
    return adminState.calendar.entries.filter(e => String(e.shift_date || '').startsWith(prefix));
}

export function getMonthSummary(ym) {
    const monthEntries = getEntriesForMonth(ym);
    const summary = computeSummary(monthEntries, adminState.calendar.templates);
    adminState.calendar.summary = summary;
    return summary;
}

export function getTemplateCountsForDates(dates) {
    rebuildIndexesIfNeeded();
    const counts = new Map();
    for (const iso of dates) {
        const list = _entriesByDate.get(iso);
        if (!list) continue;
        for (const e of list) {
            counts.set(e.template_id, (counts.get(e.template_id) || 0) + 1);
        }
    }
    return counts;
}

function getRequiredMonthsForView() {
    const cal = adminState.calendar;
    const dates = getVisibleDates(cal.viewMode, cal.anchorDate);
    const months = new Set([cal.month, cal.miniMonth]);
    for (const d of dates) months.add(getMonthKey(d));
    return Array.from(months).filter(Boolean);
}

function mergeRangeData(from, to, data) {
    const cal = adminState.calendar;

    if (Array.isArray(data?.templates)) {
        cal.templates = data.templates;
    }

    // Sostituisce solo i record nel range [from, to], preservando gli altri mesi in cache
    const incomingEntries = Array.isArray(data?.entries) ? data.entries : [];
    const keptEntries = cal.entries.filter(e => {
        const d = String(e.shift_date || '').slice(0, 10);
        return d < from || d > to;
    });
    cal.entries = [...keptEntries, ...incomingEntries];

    const incomingRec = Array.isArray(data?.recontact_markers) ? data.recontact_markers : [];
    const keptRec = (cal.recontactMarkers || []).filter(r => {
        const d = String(r.recontact_date || '').slice(0, 10);
        return d < from || d > to;
    });
    cal.recontactMarkers = [...keptRec, ...incomingRec];

    bumpVersion();
    getMonthSummary(cal.month);
}

export async function ensureVisibleRangeLoaded({ force = false } = {}) {
    const months = getRequiredMonthsForView();
    const toFetch = force ? months : months.filter(m => !_loadedMonths.has(m));
    if (toFetch.length === 0) return false;

    toFetch.sort();
    const minBounds = getMonthBounds(toFetch[0]);
    const maxBounds = getMonthBounds(toFetch[toFetch.length - 1]);
    const rangeKey = `${minBounds.from}:${maxBounds.to}`;

    if (!force && _inFlightMonths.has(rangeKey)) {
        await _inFlightMonths.get(rangeKey);
        return true;
    }

    const promise = (async () => {
        const data = await api.getShifts({ from: minBounds.from, to: maxBounds.to });
        mergeRangeData(minBounds.from, maxBounds.to, data);
        for (const m of toFetch) _loadedMonths.add(m);
    })();

    _inFlightMonths.set(rangeKey, promise);
    try {
        await promise;
        return true;
    } finally {
        _inFlightMonths.delete(rangeKey);
    }
}

/* ---------- OPTIMISTIC UI ACTIONS ---------- */

export async function optimisticCreateEntry(payload, onLocalChange) {
    const cal = adminState.calendar;
    const tpl = getTemplateMap().get(payload.template_id) || null;
    const tempId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const draft = {
        id: tempId,
        trainer_id: adminState.trainer?.id || '',
        template_id: payload.template_id,
        shift_date: payload.shift_date,
        custom_start: payload.custom_start || null,
        custom_end: payload.custom_end || null,
        note: payload.note || '',
        client_id: payload.client_id || null,
        _pending: true,
    };
    const stats = computeEntryStats(draft, tpl);
    draft.hours = stats.hours;
    draft.estimated_pay = stats.estimated_pay;

    cal.entries.push(draft);
    bumpVersion();
    onLocalChange?.([payload.shift_date]);

    try {
        const res = await api.createShiftEntry(payload);
        const real = res?.entry;
        const idx = cal.entries.findIndex(e => e.id === tempId);
        if (idx >= 0 && real) {
            cal.entries[idx] = real;
        }
        bumpVersion();
        onLocalChange?.([payload.shift_date]);
        return real;
    } catch (err) {
        cal.entries = cal.entries.filter(e => e.id !== tempId);
        bumpVersion();
        onLocalChange?.([payload.shift_date]);
        showToast(err.message || 'Errore salvataggio turno.', 'err');
        throw err;
    }
}

export async function optimisticUpdateEntry(id, patch, onLocalChange) {
    const cal = adminState.calendar;
    const idx = cal.entries.findIndex(e => e.id === id);
    if (idx < 0) return null;

    const prev = { ...cal.entries[idx] };
    const next = { ...prev, ...patch, _pending: true };
    const tpl = getTemplateMap().get(next.template_id) || null;
    const stats = computeEntryStats(next, tpl);
    next.hours = stats.hours;
    next.estimated_pay = stats.estimated_pay;

    const touchedDates = prev.shift_date === next.shift_date
        ? [next.shift_date]
        : [prev.shift_date, next.shift_date];

    cal.entries[idx] = next;
    bumpVersion();
    onLocalChange?.(touchedDates);

    try {
        const res = await api.updateShiftEntry({ id, ...patch });
        const curIdx = cal.entries.findIndex(e => e.id === id);
        if (curIdx >= 0 && res?.entry) {
            cal.entries[curIdx] = res.entry;
        }
        bumpVersion();
        onLocalChange?.(touchedDates);
        return res?.entry || next;
    } catch (err) {
        const curIdx = cal.entries.findIndex(e => e.id === id);
        if (curIdx >= 0) cal.entries[curIdx] = prev;
        bumpVersion();
        onLocalChange?.(touchedDates);
        showToast(err.message || 'Errore aggiornamento turno.', 'err');
        throw err;
    }
}

export async function optimisticDeleteEntry(id, onLocalChange) {
    if (String(id).startsWith('tmp_')) return;
    const cal = adminState.calendar;
    const idx = cal.entries.findIndex(e => e.id === id);
    if (idx < 0) return;

    const removed = cal.entries[idx];
    cal.entries.splice(idx, 1);
    bumpVersion();
    onLocalChange?.([removed.shift_date]);

    try {
        await api.deleteShiftEntry(id);
    } catch (err) {
        cal.entries.splice(Math.min(idx, cal.entries.length), 0, removed);
        bumpVersion();
        onLocalChange?.([removed.shift_date]);
        showToast(err.message || 'Errore rimozione turno.', 'err');
        throw err;
    }
}

export async function optimisticSaveTemplate(id, payload, onLocalChange) {
    const cal = adminState.calendar;

    if (id) {
        const idx = cal.templates.findIndex(t => t.id === id);
        const prev = idx >= 0 ? { ...cal.templates[idx] } : null;
        if (idx >= 0) {
            cal.templates[idx] = { ...prev, ...payload };
            bumpVersion();
            onLocalChange?.(null);
        }
        try {
            const res = await api.updateShiftTemplate({ id, ...payload });
            if (idx >= 0 && res?.template) cal.templates[idx] = res.template;
            bumpVersion();
            onLocalChange?.(null);
            return res?.template;
        } catch (err) {
            if (idx >= 0 && prev) cal.templates[idx] = prev;
            bumpVersion();
            onLocalChange?.(null);
            showToast(err.message || 'Errore aggiornamento tipologia.', 'err');
            throw err;
        }
    }

    const res = await api.createShiftTemplate(payload);
    if (res?.template) {
        cal.templates.push(res.template);
        bumpVersion();
        onLocalChange?.(null);
    }
    return res?.template;
}

export async function optimisticDeleteTemplate(id, onLocalChange) {
    const cal = adminState.calendar;
    const prevTemplates = [...cal.templates];
    const prevEntries = [...cal.entries];

    cal.templates = cal.templates.filter(t => t.id !== id);
    cal.entries = cal.entries.filter(e => e.template_id !== id);
    cal.hiddenTemplateIds.delete(id);
    if (cal.brushTemplateId === id) cal.brushTemplateId = null;

    bumpVersion();
    onLocalChange?.(null);

    try {
        await api.deleteShiftTemplate(id);
    } catch (err) {
        cal.templates = prevTemplates;
        cal.entries = prevEntries;
        bumpVersion();
        onLocalChange?.(null);
        showToast(err.message || 'Errore eliminazione tipologia.', 'err');
        throw err;
    }
}

export async function applyRotationAndMerge(payload, onLocalChange) {
    const res = await api.rotateShifts(payload);
    if (Array.isArray(res?.entries) && res.entries.length > 0) {
        adminState.calendar.entries.push(...res.entries);
        bumpVersion();
        onLocalChange?.(null);
    }
    return res;
}