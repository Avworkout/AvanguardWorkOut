/* ====================================================================
   AVANGUARD WORKOUT v3.1 — TIMER RECUPERO WALL-CLOCK ANTI-STANDBY
   ==================================================================== */

import { UI_SVG } from './config.js';
import { parseRestToSeconds } from './parser.js';

let _restTimerInterval = null;
let _restTimerTotalMs = 0;
let _restTimerRemainingMs = 0;
let _restTimerEndAt = null;
let _restTimerPaused = false;
let _restTimerActive = false;

export function startRestTimer(exName, blockLabel, restStr) {
    const seconds = parseRestToSeconds(restStr);
    if (!seconds) return;

    stopRestTimer(false);
    _restTimerTotalMs = seconds * 1000;
    _restTimerRemainingMs = _restTimerTotalMs;
    _restTimerEndAt = Date.now() + _restTimerRemainingMs;
    _restTimerPaused = false;
    _restTimerActive = true;

    const labelEl = document.getElementById('rest-timer-label');
    const barEl = document.getElementById('rest-timer-bar');
    if (labelEl) labelEl.textContent = `${exName} · ${blockLabel}`;
    if (barEl) barEl.classList.remove('hidden');
    updateRestTimerDisplay();

    _restTimerInterval = setInterval(syncRestTimerFromClock, 250);
}

export function syncRestTimerFromClock() {
    if (!_restTimerActive || _restTimerPaused || _restTimerEndAt === null) return;

    const remMs = _restTimerEndAt - Date.now();
    if (remMs <= 0) {
        _restTimerRemainingMs = 0;
        _restTimerEndAt = null;
        if (_restTimerInterval) {
            clearInterval(_restTimerInterval);
            _restTimerInterval = null;
        }
        updateRestTimerDisplay();
        playTimerDoneFeedback();
    } else {
        _restTimerRemainingMs = remMs;
        updateRestTimerDisplay();
    }
}

export function updateRestTimerDisplay() {
    const remainingSec = Math.ceil(_restTimerRemainingMs / 1000);
    const mins = Math.floor(remainingSec / 60);
    const secs = remainingSec % 60;

    const timeEl = document.getElementById('rest-timer-time');
    const progEl = document.getElementById('rest-timer-progress');
    const toggleEl = document.getElementById('rest-timer-toggle');

    if (timeEl) {
        timeEl.textContent = remainingSec <= 0
            ? 'PRONTO!'
            : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    const pct = _restTimerTotalMs > 0 ? (_restTimerRemainingMs / _restTimerTotalMs) * 100 : 0;
    if (progEl) progEl.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    if (toggleEl) {
        toggleEl.innerHTML = (_restTimerPaused || remainingSec <= 0) ? UI_SVG.play : UI_SVG.pause;
    }
}

export function toggleRestTimerPause() {
    if (!_restTimerActive) return;

    if (_restTimerRemainingMs <= 0) {
        _restTimerRemainingMs = _restTimerTotalMs;
        _restTimerEndAt = Date.now() + _restTimerRemainingMs;
        _restTimerPaused = false;
        if (!_restTimerInterval) _restTimerInterval = setInterval(syncRestTimerFromClock, 250);
    } else if (_restTimerPaused) {
        _restTimerPaused = false;
        _restTimerEndAt = Date.now() + _restTimerRemainingMs;
        if (!_restTimerInterval) _restTimerInterval = setInterval(syncRestTimerFromClock, 250);
    } else {
        if (_restTimerEndAt !== null) {
            _restTimerRemainingMs = Math.max(0, _restTimerEndAt - Date.now());
        }
        _restTimerEndAt = null;
        _restTimerPaused = true;
        if (_restTimerInterval) {
            clearInterval(_restTimerInterval);
            _restTimerInterval = null;
        }
    }
    updateRestTimerDisplay();
}

export function adjustRestTimer(deltaSec) {
    if (!_restTimerActive) return;

    const currentMs = (!_restTimerPaused && _restTimerEndAt !== null)
        ? Math.max(0, _restTimerEndAt - Date.now())
        : _restTimerRemainingMs;

    const nextMs = Math.max(5000, currentMs + deltaSec * 1000);
    _restTimerRemainingMs = nextMs;
    if (_restTimerRemainingMs > _restTimerTotalMs) {
        _restTimerTotalMs = _restTimerRemainingMs;
    }

    if (!_restTimerPaused) {
        _restTimerEndAt = Date.now() + _restTimerRemainingMs;
        if (!_restTimerInterval) {
            _restTimerInterval = setInterval(syncRestTimerFromClock, 250);
        }
    }
    updateRestTimerDisplay();
}

export function stopRestTimer(hideBar = true) {
    if (_restTimerInterval) {
        clearInterval(_restTimerInterval);
        _restTimerInterval = null;
    }
    _restTimerActive = false;
    _restTimerEndAt = null;
    _restTimerPaused = false;
    _restTimerRemainingMs = 0;
    if (hideBar) document.getElementById('rest-timer-bar')?.classList.add('hidden');
}

function playTimerDoneFeedback() {
    if (navigator.vibrate) navigator.vibrate([180, 90, 180]);
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        [880, 1174.66].forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.14, ctx.currentTime + idx * 0.16);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.16 + 0.25);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime + idx * 0.16);
            osc.stop(ctx.currentTime + idx * 0.16 + 0.26);
        });
    } catch (_) {}
}