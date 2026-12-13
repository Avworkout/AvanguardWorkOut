/* ====================================================================
   REPORT PDF VETTORIALE (jsPDF)
   Multi-pagina, S1-S9 configurabili + S0 opzionale + progressioni
   ==================================================================== */

import { getResolvedTheme } from './config.js';
import {
    appState,
    hooks,
    getProgramWeekCount,
    getCurrentUser,
    getUserWeights,
    getUserWeightGoal,
} from './state.js';
import {
    parseTargetAndRests,
    getRawTargetForWeek,
    getRestsForWeek,
    getExerciseReportData,
} from './parser.js';

function hexToRgb(hex) {
    const clean = String(hex || '#f59e0b').replace('#', '');
    const num = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function tintRgb(rgb, weight = 0.08) {
    return rgb.map(c => Math.round(255 - (255 - c) * weight));
}

function pdfSafeText(str) {
    return String(str ?? '')
        .replace(/[’‘]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/[–—]/g, '-')
        .replace(/•/g, '-')
        .replace(/×/g, 'x')
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function fitPdfLine(doc, text, maxW, baseSize, minSize = 5.4) {
    let str = pdfSafeText(text);
    let size = baseSize;
    doc.setFontSize(size);
    while (size > minSize && doc.getTextWidth(str) > maxW) {
        size = Number((size - 0.4).toFixed(1));
        doc.setFontSize(size);
    }
    if (doc.getTextWidth(str) > maxW) {
        while (str.length > 3 && doc.getTextWidth(str + '...') > maxW) {
            str = str.slice(0, -1);
        }
        str = str.trimEnd() + '...';
    }
    return { text: str, fontSize: size };
}

function inspectExerciseWeeklySpec(ex) {
    const targets = [];
    const rests = [];
    const weekCount = getProgramWeekCount();
    for (let w = 1; w <= weekCount; w++) {
        targets.push(parseTargetAndRests(getRawTargetForWeek(ex, w)).cleanTarget);
        rests.push(getRestsForWeek(ex, w).filter(Boolean));
    }
    const targetsVary = targets.some(t => t !== targets[0]);
    const baseRestSig = JSON.stringify(rests[0]);
    const restsVary = rests.some(r => JSON.stringify(r) !== baseRestSig);

    return {
        hasWeeklyProg: targetsVary || restsVary,
        targetsVary,
        restsVary,
        targets,
        rests,
    };
}

function buildCellSpecLabel(ex, weekNum, specInfo) {
    const cleanTarget = weekNum === 0
        ? parseTargetAndRests(getRawTargetForWeek(ex, 0)).cleanTarget
        : specInfo.targets[weekNum - 1];
    const wkRests = weekNum === 0
        ? getRestsForWeek(ex, 0).filter(Boolean)
        : specInfo.rests[weekNum - 1];

    if (!specInfo.targetsVary && specInfo.restsVary) {
        return wkRests.length ? `Rec ${wkRests.join('/')}` : '-';
    }
    if (specInfo.targetsVary && specInfo.restsVary && wkRests.length === 1 && cleanTarget.length <= 6) {
        return `${cleanTarget} (${wkRests[0]})`;
    }
    return cleanTarget;
}

export function downloadPDF() {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        hooks.showToast('Libreria PDF non caricata. Ricarica con connessione attiva.', 'err');
        return;
    }

    const selected = document.getElementById('export-day-selector')?.value;
    const currentUser = getCurrentUser();
    if (!currentUser || !selected) return;

    const daysToExport = selected === '__ALL__'
        ? currentUser.days
        : currentUser.days.filter(d => d.id === selected);

    if (!daysToExport.length) return;

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 14;
    const contentW = pageW - margin * 2;

    const resolvedTheme = getResolvedTheme(appState.theme, 'light');
    const accentRgb = hexToRgb(resolvedTheme[500]);
    const accentSoftBg = tintRgb(accentRgb, 0.08);
    const accentBorder = tintRgb(accentRgb, 0.45);
    const headerBandBg = tintRgb(accentRgb, 0.05);

    const todayStr = new Date().toLocaleDateString('it-IT');
    const titleLabel = selected === '__ALL__'
        ? 'Report Carichi - Scheda Completa'
        : `Report Carichi - ${pdfSafeText(daysToExport[0].name)}`;

    // ---------- HEADER PULITO E MODERNO ----------
    doc.setFillColor(...headerBandBg);
    doc.rect(0, 0, pageW, 38, 'F');

    doc.setFillColor(...accentRgb);
    doc.rect(0, 0, pageW, 3, 'F');

    doc.setDrawColor(232, 236, 243);
    doc.setLineWidth(0.3);
    doc.line(0, 38, pageW, 38);

    const dateText = `Generato il ${todayStr}`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const dateW = doc.getTextWidth(dateText);

    doc.setFont('helvetica', 'bold');
    const titleFit = fitPdfLine(doc, titleLabel, contentW - dateW - 8, 16.5, 10.5);
    doc.setFontSize(titleFit.fontSize);
    doc.setTextColor(...accentRgb);
    doc.text(titleFit.text, margin, 15.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(107, 114, 128);
    doc.text(dateText, pageW - margin, 15.2, { align: 'right' });

    // Barra riepilogo atleta
    const metaY = 21.5;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, metaY, contentW, 11, 2.5, 2.5, 'FD');

    const userWeights = getUserWeights();
    const curW = userWeights['w' + appState.week];
    const goalW = getUserWeightGoal();
    const activeWeekLabel = appState.week === 0 ? 'S0 (Prova)' : `S${appState.week}`;

    const metaParts = [
        `Atleta: ${pdfSafeText(currentUser.name)}`,
        `Settimana attiva: ${activeWeekLabel}`,
    ];
    if (curW != null) metaParts.push(`Peso S${appState.week}: ${curW.toFixed(1)} kg`);
    if (goalW != null) metaParts.push(`Obiettivo: ${goalW.toFixed(1)} kg`);

    doc.setFont('helvetica', 'bold');
    const metaFit = fitPdfLine(doc, metaParts.join('   |   '), contentW - 8, 8.8, 7);
    doc.setFontSize(metaFit.fontSize);
    doc.setTextColor(55, 65, 81);
    doc.text(metaFit.text, margin + 4, metaY + 6.9);

    let y = 44.5;

    function ensureSpace(neededHeight) {
        if (y + neededHeight > pageH - 16) {
            doc.addPage();
            doc.setFillColor(...accentRgb);
            doc.rect(0, 0, pageW, 2.5, 'F');
            y = 14;
        }
    }

    daysToExport.forEach((day, dIdx) => {
        if (daysToExport.length > 1) {
            ensureSpace(14);
            if (dIdx > 0) y += 3.5;

            doc.setFillColor(...accentRgb);
            doc.roundedRect(margin, y, 2.4, 7.2, 1.1, 1.1, 'F');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(11.5);
            doc.setTextColor(17, 24, 39);
            const dayTitle = pdfSafeText(day.name);
            doc.text(dayTitle, margin + 5.5, y + 5.3);

            const lineStart = Math.min(margin + 5.5 + doc.getTextWidth(dayTitle) + 4, pageW - margin - 10);
            if (lineStart < pageW - margin - 4) {
                doc.setDrawColor(229, 233, 240);
                doc.setLineWidth(0.3);
                doc.line(lineStart, y + 3.8, pageW - margin, y + 3.8);
            }

            y += 10.5;
        }

        if (!day.exercises || day.exercises.length === 0) {
            ensureSpace(10);
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(9.5);
            doc.setTextColor(130, 135, 145);
            doc.text('Nessun esercizio inserito in questo giorno.', margin, y + 4);
            y += 10;
            return;
        }

        day.exercises.forEach(ex => {
            const specInfo = inspectExerciseWeeklySpec(ex);
            const hasWeeklyProg = specInfo.hasWeeklyProg;
            const cardH = hasWeeklyProg ? 39 : 34.5;
            ensureSpace(cardH + 4.5);

            // Card pulita con leggero stacco grafico
            doc.setFillColor(255, 255, 255);
            doc.setDrawColor(226, 231, 239);
            doc.setLineWidth(0.35);
            doc.roundedRect(margin, y, contentW, cardH, 3.2, 3.2, 'FD');

            // Barra verticale sinistra col colore tema
            doc.setFillColor(...accentRgb);
            doc.roundedRect(margin, y, 2, cardH, 1.2, 1.2, 'F');

            const reportData = getExerciseReportData(currentUser.id, day.id, ex);
            const trendLabel = pdfSafeText(reportData.trend.pdfLabel);

            let badgeBg = [243, 244, 246];
            let badgeFg = [107, 114, 128];
            if (reportData.trend.status === 'up') {
                badgeBg = [220, 252, 231];
                badgeFg = [21, 128, 61];
            } else if (reportData.trend.status === 'down') {
                badgeBg = [254, 226, 226];
                badgeFg = [185, 28, 28];
            } else if (reportData.trend.status === 'flat') {
                badgeBg = [254, 243, 199];
                badgeFg = [161, 98, 7];
            }

            const trendFontSize = trendLabel.length > 14 ? 7.4 : 8.3;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(trendFontSize);
            const pillW = Math.max(22, Math.min(68, doc.getTextWidth(trendLabel) + 8));
            const pillX = margin + contentW - pillW - 4.5;
            doc.setFillColor(...badgeBg);
            doc.roundedRect(pillX, y + 3.8, pillW, 6.4, 3.2, 3.2, 'F');
            doc.setTextColor(...badgeFg);
            doc.text(trendLabel, pillX + pillW / 2, y + 8.1, { align: 'center', maxWidth: pillW - 3 });

            const titleMaxW = Math.max(85, contentW - pillW - 15);

            const rawTarget = getRawTargetForWeek(ex, appState.week);
            const parsed = parseTargetAndRests(rawTarget);
            const rests = getRestsForWeek(ex, appState.week).filter(Boolean);
            const restStr = rests.length ? `  |  Rec: ${rests.join(' / ')}` : '';
            const targetPrefix = hasWeeklyProg ? `Target (${activeWeekLabel})` : 'Target';

            doc.setFont('helvetica', 'bold');
            const exTitleFit = fitPdfLine(doc, ex.name, titleMaxW, 10.6, 8.5);
            doc.setFontSize(exTitleFit.fontSize);
            doc.setTextColor(17, 24, 39);
            doc.text(exTitleFit.text, margin + 6, y + 6.9);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(107, 114, 128);
            doc.text(pdfSafeText(`${targetPrefix}: ${parsed.cleanTarget}${restStr}`), margin + 6, y + 11.6, { maxWidth: titleMaxW });

            // Griglia settimane
            const gridX = margin + 5.5;
            const gridY = y + 15;
            const gap = 2;
            const boxH = hasWeeklyProg ? 20.5 : 16;
            const totalGridW = contentW - 10;
            const hasS0 = !!(reportData.week0 && reportData.week0.hasAny);

            let s1StartX = gridX;
            const weekCount = reportData.weeks.length;
            let colW = (totalGridW - gap * (weekCount - 1)) / weekCount;

            if (hasS0) {
                const s0W = 20;
                colW = (totalGridW - s0W - gap * weekCount) / weekCount;
                s1StartX = gridX + s0W + gap;

                doc.setFillColor(252, 249, 242);
                doc.setDrawColor(230, 220, 200);
                doc.setLineWidth(0.28);
                doc.roundedRect(gridX, gridY, s0W, boxH, 2.2, 2.2, 'FD');

                doc.setFont('helvetica', 'bold');
                doc.setFontSize(6.8);
                doc.setTextColor(161, 122, 58);
                doc.text('S0 PROVA', gridX + s0W / 2, gridY + (hasWeeklyProg ? 4.4 : 5), { align: 'center' });

                if (hasWeeklyProg) {
                    doc.setFont('helvetica', 'normal');
                    const s0Spec = fitPdfLine(doc, buildCellSpecLabel(ex, 0, specInfo), s0W - 2.2, 6.2, 5.2);
                    doc.setFontSize(s0Spec.fontSize);
                    doc.setTextColor(145, 132, 108);
                    doc.text(s0Spec.text, gridX + s0W / 2, gridY + 9.2, { align: 'center' });
                }

                doc.setFont('helvetica', 'bold');
                const s0Weight = fitPdfLine(doc, `${reportData.week0.text} kg`, s0W - 2.2, 8.5, 6.2);
                doc.setFontSize(s0Weight.fontSize);
                doc.setTextColor(107, 114, 128);
                doc.text(s0Weight.text, gridX + s0W / 2, gridY + (hasWeeklyProg ? 16.5 : 12), { align: 'center' });
            }

            for (let w = 1; w <= weekCount; w++) {
                const bx = s1StartX + (w - 1) * (colW + gap);
                const isCurrent = (w === appState.week);

                if (isCurrent) {
                    doc.setFillColor(...accentSoftBg);
                    doc.setDrawColor(...accentBorder);
                    doc.setLineWidth(0.45);
                } else {
                    doc.setFillColor(248, 250, 252);
                    doc.setDrawColor(232, 236, 243);
                    doc.setLineWidth(0.25);
                }
                doc.roundedRect(bx, gridY, colW, boxH, 2.2, 2.2, 'FD');

                doc.setFont('helvetica', 'bold');
                doc.setFontSize(hasWeeklyProg ? 7 : 7.4);
                doc.setTextColor(...(isCurrent ? accentRgb : [135, 142, 155]));
                doc.text(`SETT ${w}`, bx + colW / 2, gridY + (hasWeeklyProg ? 4.4 : 5), { align: 'center' });

                if (hasWeeklyProg) {
                    doc.setFont('helvetica', 'bold');
                    const wkSpec = fitPdfLine(doc, buildCellSpecLabel(ex, w, specInfo), colW - 2.2, 6.5, 5.2);
                    doc.setFontSize(wkSpec.fontSize);
                    doc.setTextColor(...(isCurrent ? accentRgb : [100, 108, 122]));
                    doc.text(wkSpec.text, bx + colW / 2, gridY + 9.2, { align: 'center' });
                }

                const rawVal = reportData.weeks[w - 1]?.text || '-';
                const displayVal = rawVal === '-' ? '-' : `${rawVal} kg`;
                doc.setFont('helvetica', 'bold');
                const weightFit = fitPdfLine(doc, displayVal, colW - 2.2, hasWeeklyProg ? 9.5 : 10, 6.4);
                doc.setFontSize(weightFit.fontSize);
                doc.setTextColor(...(rawVal === '-' ? [175, 180, 189] : [17, 24, 39]));
                doc.text(weightFit.text, bx + colW / 2, gridY + (hasWeeklyProg ? 16.5 : 12), { align: 'center' });
            }

            y += cardH + 4.5;
        });
    });

    const totalPages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(230, 234, 242);
        doc.setLineWidth(0.25);
        doc.line(margin, pageH - 11, pageW - margin, pageH - 11);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(140, 145, 156);
        doc.text(pdfSafeText(`${currentUser.name} - Report Progressioni`), margin, pageH - 6.5);
        doc.text(`Pagina ${p} di ${totalPages}`, pageW - margin, pageH - 6.5, { align: 'right' });
    }

    const fileSlug = selected === '__ALL__'
        ? 'Scheda_Completa'
        : pdfSafeText(daysToExport[0].name).replace(/[^a-zA-Z0-9]+/g, '_');
    doc.save(`Report_${fileSlug}.pdf`);
}