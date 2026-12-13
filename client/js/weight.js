/* ====================================================================
   AVANGUARD WORKOUT v3.1 — VISTA PESO CORPOREO & GRAFICO SVG OBIETTIVO
   ==================================================================== */

import {
    appState,
    hooks,
    getProgramWeekCount,
    ensureCurrentUser,
    getUserWeights,
    getUserWeightGoal,
    setUserWeight,
    setUserWeightGoal,
} from './state.js';

import { saveData } from './sync.js';

export function renderWeightView() {
    const weights = getUserWeights();
    const goal = getUserWeightGoal();
    const curW = weights['w' + appState.week];
    const totalWeeks = getProgramWeekCount();

    const lbl1 = document.getElementById('weight-week-label');
    const lbl2 = document.getElementById('weight-week-label-2');
    const wInp = document.getElementById('weight-input');
    const gInp = document.getElementById('weight-goal-input');

    if (lbl1) lbl1.textContent = appState.week === 0 ? '0 (Prova)' : String(appState.week);
    if (lbl2) lbl2.textContent = String(appState.week);
    if (wInp) wInp.value = curW != null ? curW : '';
    if (gInp) gInp.value = goal != null ? goal : '';

    let latest = curW;
    if (latest == null) {
        for (let w = totalWeeks; w >= 0; w--) {
            if (weights['w' + w] != null) {
                latest = weights['w' + w];
                break;
            }
        }
    }

    const kpiCur = document.getElementById('kpi-weight-current');
    const kpiGoal = document.getElementById('kpi-weight-goal');
    const deltaEl = document.getElementById('kpi-weight-delta');

    if (kpiCur) kpiCur.textContent = latest != null ? `${latest.toFixed(1)} kg` : '—';
    if (kpiGoal) kpiGoal.textContent = goal != null ? `${goal.toFixed(1)} kg` : '—';

    if (deltaEl) {
        if (goal != null && latest != null) {
            const diff = Number((goal - latest).toFixed(1));
            if (Math.abs(diff) < 0.05) {
                deltaEl.textContent = 'Target!';
                deltaEl.style.color = '#10b981';
            } else {
                deltaEl.textContent = `${diff > 0 ? '+' : ''}${diff.toFixed(1)} kg`;
                deltaEl.style.color = 'var(--text)';
            }
        } else {
            deltaEl.textContent = '—';
            deltaEl.style.color = 'var(--text-dim)';
        }
    }

    const grid = document.getElementById('weight-weeks-grid');
    if (grid) {
        grid.style.setProperty('--week-cols', String(Math.min(6, totalWeeks)));
        let gridHtml = '';

        const w0Val = weights['w0'];
        if (appState.week === 0 || w0Val != null) {
            gridHtml += `
                <button type="button" data-action="jump-week" data-week="0" class="weight-week-chip week0-chip col-span-3 sm:col-span-9 ${appState.week === 0 ? 'active' : ''}">
                    <span class="text-[10.5px] font-bold ${appState.week === 0 ? 'text-amber-500' : 'text-dim'}">SETT 0 · PROVA (RIFERIMENTO)</span>
                    <span class="text-sm font-extrabold tabular-nums ${w0Val != null ? 'text-app' : 'text-dim'}">${w0Val != null ? `${w0Val.toFixed(1)} kg` : '—'}</span>
                </button>
            `;
        }

        for (let w = 1; w <= totalWeeks; w++) {
            const v = weights['w' + w];
            gridHtml += `
                <button type="button" data-action="jump-week" data-week="${w}" class="weight-week-chip ${w === appState.week ? 'active' : ''}">
                    <span class="text-[10px] font-bold ${w === appState.week ? 'brand-text' : 'text-dim'}">SETT ${w}</span>
                    <span class="text-sm font-extrabold tabular-nums mt-0.5 ${v != null ? 'text-app' : 'text-dim'}">${v != null ? v.toFixed(1) : '—'}</span>
                </button>
            `;
        }
        grid.innerHTML = gridHtml;
    }

    setTimeout(renderWeightChart, 40);
}

export function saveWeightAndGoal() {
    if (!appState.currentUserId) {
        ensureCurrentUser();
    }
    const wVal = document.getElementById('weight-input').value.trim();
    const gVal = document.getElementById('weight-goal-input').value.trim();
    setUserWeight('w' + appState.week, wVal);
    setUserWeightGoal(gVal);
    saveData();
    hooks.renderApp();
}

function makeSvgStarPoints(cx, cy, outerR = 10, innerR = 4.4) {
    const pts = [];
    for (let k = 0; k < 10; k++) {
        const angle = -Math.PI / 2 + k * (Math.PI / 5);
        const r = k % 2 === 0 ? outerR : innerR;
        pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
    }
    return pts.join(' ');
}

export function renderWeightChart() {
    const wrap = document.getElementById('weight-chart-wrap');
    if (!wrap) return;

    const data = getUserWeights();
    const goal = getUserWeightGoal();

    const styles = getComputedStyle(document.documentElement);
    const brandColor = styles.getPropertyValue('--brand-500').trim() || '#f59e0b';
    const textDim = styles.getPropertyValue('--text-dim').trim() || '#6b7280';
    const textMain = styles.getPropertyValue('--text').trim() || '#fafafa';
    const surfaceColor = styles.getPropertyValue('--surface').trim() || '#121216';
    const gridColor = styles.getPropertyValue('--border').trim() || 'rgba(255,255,255,0.08)';

    const W = 420;
    const H = 220;
    const padL = 46;
    const padR = 24;
    const padB = 26;
    const plotW = W - padL - padR;

    const hasW0 = typeof data['w0'] === 'number' && !isNaN(data['w0']);
    const startW = hasW0 ? 0 : 1;
    const totalWeeks = getProgramWeekCount();
    const stepsCount = hasW0 ? totalWeeks : Math.max(1, totalWeeks - 1);

    const points = [];
    for (let w = startW; w <= totalWeeks; w++) {
        const v = data['w' + w];
        const idx = w - startW;
        const x = padL + 16 + (idx / stepsCount) * (plotW - 32);
        points.push({ w, x, val: (typeof v === 'number' && !isNaN(v)) ? v : null, isRef: w === 0 });
    }

    const recordedAll = points.filter(p => p.val !== null);
    const recordedMain = recordedAll.filter(p => !p.isRef);
    const refPoint = hasW0 ? points[0] : null;
    const validVals = recordedAll.map(p => p.val);

    if (validVals.length === 0) {
        const goalHtml = goal != null ? `
            <line x1="${padL}" y1="42" x2="${W - padR - 14}" y2="42" stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.9"/>
            <rect x="${padL + 4}" y="20" width="118" height="17" rx="5" fill="rgba(245,158,11,0.16)"/>
            <text x="${padL + 10}" y="31.5" fill="#f59e0b" font-size="10" font-weight="700" font-family="Inter, sans-serif">Obiettivo ${goal.toFixed(1)} kg</text>
            <polygon points="${makeSvgStarPoints(W - padR - 4, 42, 10, 4.4)}" fill="#f59e0b" stroke="#fef3c7" stroke-width="1.2" stroke-linejoin="round"/>
        ` : '';
        wrap.innerHTML = `
            <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto max-h-[245px] block select-none">
                ${goalHtml}
                <text x="${W / 2}" y="${H / 2 + 12}" text-anchor="middle" fill="${textDim}" font-size="12" font-weight="600" font-family="Inter, sans-serif">
                    Inserisci il peso per visualizzare l'andamento
                </text>
            </svg>
        `;
        return;
    }

    const dMin = Math.min(...validVals);
    const dMax = Math.max(...validVals);
    const dSpan = dMax - dMin;

    const farThreshold = Math.max(2.5, dSpan * 1.6);
    const isGoalFarAbove = goal != null && (goal - dMax) > farThreshold;
    const isGoalFarBelow = goal != null && (dMin - goal) > farThreshold;

    let topY;
    let botY;
    let yMin;
    let yMax;
    let goalY = null;
    let breakY = null;

    if (isGoalFarAbove) {
        goalY = 26;
        breakY = 48;
        topY = 66;
        botY = H - padB;
        const padVal = Math.max(0.4, dSpan * 0.45);
        yMin = dMin - padVal;
        yMax = dMax + padVal;
    } else if (isGoalFarBelow) {
        topY = 24;
        botY = 142;
        breakY = 158;
        goalY = 176;
        const padVal = Math.max(0.4, dSpan * 0.45);
        yMin = dMin - padVal;
        yMax = dMax + padVal;
    } else {
        topY = 28;
        botY = H - padB;
        const allVals = goal != null ? [...validVals, goal] : validVals;
        const aMin = Math.min(...allVals);
        const aMax = Math.max(...allVals);
        const padVal = Math.max(0.5, (aMax - aMin) * 0.28);
        yMin = aMin - padVal;
        yMax = aMax + padVal;
    }

    const valToY = (v) => topY + ((yMax - v) / (yMax - yMin)) * (botY - topY);
    if (goal != null && goalY === null) {
        goalY = valToY(goal);
    }

    const ticks = [yMin, (yMin + yMax) / 2, yMax];
    const gridSvg = ticks.map(tv => {
        const y = valToY(tv);
        return `
            <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${gridColor}" stroke-width="1"/>
            <text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="${textDim}" font-size="10" font-weight="600" font-family="Inter, sans-serif">${tv.toFixed(1)}</text>
        `;
    }).join('');

    const breakSvg = breakY != null ? `
        <line x1="${padL}" y1="${breakY}" x2="${W - padR}" y2="${breakY}" stroke="${gridColor}" stroke-width="1" stroke-dasharray="2 4"/>
        <text x="${padL - 10}" y="${breakY + 4}" text-anchor="end" fill="${textDim}" font-size="13" font-weight="700" font-family="Inter, sans-serif">≈</text>
    ` : '';

    let goalSvg = '';
    if (goal != null && goalY != null) {
        const starX = W - padR - 4;
        const labelText = `Obiettivo ${goal.toFixed(1)} kg`;
        const pillW = labelText.length * 6.1 + 14;
        const pillY = goalY - 21 < 2 ? goalY + 5 : goalY - 21;

        goalSvg = `
            <line x1="${padL}" y1="${goalY.toFixed(1)}" x2="${(starX - 13).toFixed(1)}" y2="${goalY.toFixed(1)}"
                  stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.9"/>
            <rect x="${padL + 4}" y="${pillY.toFixed(1)}" width="${pillW.toFixed(0)}" height="17" rx="5" fill="rgba(245, 158, 11, 0.16)"/>
            <text x="${padL + 11}" y="${(pillY + 11.5).toFixed(1)}" fill="#f59e0b" font-size="9.5" font-weight="800" font-family="Inter, sans-serif">${labelText}</text>
            <g filter="url(#starGlow)">
                <polygon points="${makeSvgStarPoints(starX, goalY, 10, 4.4)}" fill="#f59e0b" stroke="#fef3c7" stroke-width="1.2" stroke-linejoin="round"/>
            </g>
        `;
    }

    const mainCoords = recordedMain.map(p => ({ ...p, y: valToY(p.val) }));
    let lineSvg = '';
    if (mainCoords.length >= 2) {
        const linePath = mainCoords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
        const areaPath = `${linePath} L ${mainCoords[mainCoords.length - 1].x.toFixed(1)} ${botY.toFixed(1)} L ${mainCoords[0].x.toFixed(1)} ${botY.toFixed(1)} Z`;
        lineSvg = `
            <path d="${areaPath}" fill="url(#weightAreaGrad)"/>
            <path d="${linePath}" fill="none" stroke="${brandColor}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        `;
    }

    let refSvg = '';
    if (refPoint && refPoint.val !== null) {
        const ry = valToY(refPoint.val);
        const isActive = appState.week === 0;
        const refColor = isActive ? '#f59e0b' : textDim;
        const labelY = ry - 11 < topY - 4 ? ry + 18 : ry - 10;

        if (mainCoords.length > 0) {
            refSvg += `<line x1="${refPoint.x.toFixed(1)}" y1="${ry.toFixed(1)}" x2="${mainCoords[0].x.toFixed(1)}" y2="${mainCoords[0].y.toFixed(1)}" stroke="${textDim}" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.6"/>`;
        }
        refSvg += `
            <g style="cursor:pointer;" data-action="jump-week" data-week="0">
                ${isActive ? `<circle cx="${refPoint.x.toFixed(1)}" cy="${ry.toFixed(1)}" r="8.5" fill="#f59e0b" opacity="0.22"/>` : ''}
                <circle cx="${refPoint.x.toFixed(1)}" cy="${ry.toFixed(1)}" r="4" fill="${surfaceColor}" stroke="${refColor}" stroke-width="2"/>
                <text x="${refPoint.x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" fill="${refColor}" font-size="10" font-weight="700" font-family="Inter, sans-serif">${refPoint.val.toFixed(1)}</text>
            </g>
        `;
    }

    const dotsSvg = mainCoords.map(c => {
        const isActive = c.w === appState.week;
        const labelY = c.y - 11 < topY - 4 ? c.y + 18 : c.y - 10;
        return `
            <g style="cursor:pointer;" data-action="jump-week" data-week="${c.w}">
                ${isActive ? `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="9" fill="${brandColor}" opacity="0.22"/>` : ''}
                <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${isActive ? 5.2 : 4.2}" fill="${brandColor}" stroke="${surfaceColor}" stroke-width="2"/>
                <text x="${c.x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" fill="${isActive ? brandColor : textMain}" font-size="10.5" font-weight="800" font-family="Inter, sans-serif">${c.val.toFixed(1)}</text>
            </g>
        `;
    }).join('');

    const xLabelsSvg = points.map(p => {
        const isActive = p.w === appState.week;
        const fill = p.isRef
            ? (isActive ? '#f59e0b' : textDim)
            : (isActive ? brandColor : textDim);
        return `
            <text x="${p.x.toFixed(1)}" y="${H - 7}" text-anchor="middle" style="cursor:pointer;" data-action="jump-week" data-week="${p.w}"
                  fill="${fill}" font-size="${p.isRef ? '9.5' : '10.5'}" font-weight="${isActive ? '800' : '700'}" opacity="${p.isRef && !isActive ? '0.75' : '1'}" font-family="Inter, sans-serif">
                S${p.w}
            </text>
        `;
    }).join('');

    wrap.innerHTML = `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto max-h-[245px] block select-none" role="img" aria-label="Trend peso corporeo ${totalWeeks} settimane">
            <defs>
                <linearGradient id="weightAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="${brandColor}" stop-opacity="0.28"/>
                    <stop offset="100%" stop-color="${brandColor}" stop-opacity="0.01"/>
                </linearGradient>
                <filter id="starGlow" x="-40%" y="-40%" width="180%" height="180%">
                    <feDropShadow dx="0" dy="0" stdDeviation="2.5" flood-color="#f59e0b" flood-opacity="0.65"/>
                </filter>
            </defs>
            ${gridSvg}
            ${breakSvg}
            ${lineSvg}
            ${refSvg}
            ${goalSvg}
            ${dotsSvg}
            ${xLabelsSvg}
        </svg>
    `;
}