/* ====================================================================
   AVANGUARD PT v3.1 — EXPORT PDF PRO (A4 LANDSCAPE · MATRICE S1-S9 + LOGO)
   Ogni settimana ha la sua colonna; le variazioni tra settimane risaltano
   ==================================================================== */

import { 
    adminState, 
    showToast 
} from './state.js';
import { summarizeBlockNotes } from './block-notes.js';
const _logoCache = new Map();
let _cachedLogoBadgePng = null;

function safeText(str) {
    return String(str ?? '')
        .replace(/[’‘]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/[–—]/g, '-')
        .replace(/×/g, 'x')
        .replace(/•/g, '-')
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function formatDateIt(isoDate) {
    if (!isoDate || typeof isoDate !== 'string') return '';
    const [y, m, d] = isoDate.slice(0, 10).split('-');
    if (!y || !m || !d) return isoDate;
    return `${d}/${m}/${y}`;
}

function parseTargetBlocks(targetText) {
    if (!targetText) return ['3x10'];
    const rawParts = String(targetText).split('+').map(p => p.trim()).filter(Boolean);
    if (rawParts.length === 0) return [String(targetText)];

    const hasNxR = (s) => /\d\s*[x×]\s*(?:\d|max|amrap)/i.test(s);
    const blocks = [];
    let current = '';
    for (const part of rawParts) {
        if (current === '') {
            current = part;
        } else if (hasNxR(current) && hasNxR(part)) {
            blocks.push(current);
            current = part;
        } else {
            current = `${current} + ${part}`;
        }
    }
    if (current !== '') blocks.push(current);
    return blocks.length > 0 ? blocks : [String(targetText)];
}

function getTargetForWeek(ex, w) {
    if (w === 0 && ex.week0Target) return String(ex.week0Target);
    const idx = Math.max(0, w - 1);
    if (Array.isArray(ex.progression) && ex.progression[idx]) return String(ex.progression[idx]);
    if (Array.isArray(ex.progression) && ex.progression[0]) return String(ex.progression[0]);
    return String(ex.target || '3x10');
}

function getRestsForWeek(ex, w) {
    const key = String(w);
    if (ex.restsByWeek && !Array.isArray(ex.restsByWeek) && Array.isArray(ex.restsByWeek[key])) {
        return ex.restsByWeek[key];
    }
    if (Array.isArray(ex.restsByWeek) && Array.isArray(ex.restsByWeek[Math.max(0, w - 1)])) {
        return ex.restsByWeek[Math.max(0, w - 1)];
    }
    if (Array.isArray(ex.rests)) return ex.rests;
    return [];
}

function formatWeekCellLines(ex, w) {
    const target = getTargetForWeek(ex, w);
    const blocks = parseTargetBlocks(target);
    const rests = getRestsForWeek(ex, w);

    const lines = [];
    blocks.forEach((blk, idx) => {
        const cleanBlk = safeText(blk);
        const r = safeText(rests[idx] || (blocks.length === 1 ? rests[0] : '') || '').trim();
        if (blocks.length === 1) {
            lines.push(cleanBlk);
            if (r) lines.push(`rec. ${r}`);
        } else {
            lines.push(r ? `${cleanBlk} (${r})` : cleanBlk);
        }
    });

    const sig = `${safeText(target)}|${rests.map(safeText).join('/')}`;
    return { lines, sig };
}

async function loadCustomLogoPng(url) {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);

    try {
        const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = objUrl;
        });

        const size = 220;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        const nw = img.naturalWidth || size;
        const nh = img.naturalHeight || size;
        const ratio = Math.min(size / nw, size / nh);
        const dw = nw * ratio;
        const dh = nh * ratio;

        ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
        return canvas.toDataURL('image/png');
    } finally {
        URL.revokeObjectURL(objUrl);
    }
}

async function loadLogoBadgeDataUrl(customPdfLogoUrl = null) {
    const cacheKey = customPdfLogoUrl || '__default__';
    if (_logoCache.has(cacheKey)) return _logoCache.get(cacheKey);

    // 1) Se il PT ha un logo PDF personalizzato, usalo a colori con trasparenza
    if (customPdfLogoUrl) {
        try {
            const customPng = await loadCustomLogoPng(customPdfLogoUrl);
            if (customPng) {
                _logoCache.set(cacheKey, customPng);
                return customPng;
            }
        } catch (err) {
            console.warn('Fallback logo default PDF:', err);
        }
    }

    // 2) Fallback: logo Avanguard dentro badge oro
    try {
        const res = await fetch('./assets/logo.svg');
        if (!res.ok) return null;
        const svgText = await res.text();
        const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);

        const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = url;
        });
        URL.revokeObjectURL(url);

        const size = 160;
        const tintCanvas = document.createElement('canvas');
        tintCanvas.width = size;
        tintCanvas.height = size;
        const tCtx = tintCanvas.getContext('2d');
        const pad = 28;
        const maxSide = size - pad * 2;
        const ratio = Math.min(maxSide / (img.naturalWidth || 100), maxSide / (img.naturalHeight || 100));
        const dw = (img.naturalWidth || 100) * ratio;
        const dh = (img.naturalHeight || 100) * ratio;
        tCtx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
        tCtx.globalCompositeOperation = 'source-in';
        tCtx.fillStyle = '#0f131c';
        tCtx.fillRect(0, 0, size, size);

        const badgeCanvas = document.createElement('canvas');
        badgeCanvas.width = size;
        badgeCanvas.height = size;
        const bCtx = badgeCanvas.getContext('2d');

        const grad = bCtx.createLinearGradient(0, 0, size, size);
        grad.addColorStop(0, '#f5d061');
        grad.addColorStop(0.55, '#e2b83b');
        grad.addColorStop(1, '#c89b22');

        const r = 30;
        bCtx.beginPath();
        bCtx.moveTo(r, 0);
        bCtx.lineTo(size - r, 0);
        bCtx.quadraticCurveTo(size, 0, size, r);
        bCtx.lineTo(size, size - r);
        bCtx.quadraticCurveTo(size, size, size - r, size);
        bCtx.lineTo(r, size);
        bCtx.quadraticCurveTo(0, size, 0, size - r);
        bCtx.lineTo(0, r);
        bCtx.quadraticCurveTo(0, 0, r, 0);
        bCtx.closePath();
        bCtx.fillStyle = grad;
        bCtx.fill();

        bCtx.drawImage(tintCanvas, 0, 0);
        const defaultPng = badgeCanvas.toDataURL('image/png');
        _logoCache.set(cacheKey, defaultPng);
        return defaultPng;
    } catch (_) {
        return null;
    }
}

export async function exportPlanToPdf(clientName, plan, coachName = '', pdfLogoUrl = null) {
    
    try {
        if (!window.jspdf || !window.jspdf.jsPDF) {
            showToast('Libreria PDF non disponibile. Verifica la connessione.', 'err');
            return;
        }

        const { jsPDF } = window.jspdf;
        // A4 ORIZZONTALE (297 x 210 mm) per matrice settimanale S1..S9 pulita e leggibile
        const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();
        const margin = 11;
        const contentW = pageW - margin * 2;

        const DARK = [15, 19, 28];
        const DARK_2 = [26, 32, 46];
        const GOLD = [226, 184, 59];
        const GOLD_SOFT = [254, 249, 231];
        const SLATE = [100, 116, 139];
        const INK = [18, 22, 32];
        const BORDER = [219, 226, 236];
        const ZEBRA = [248, 250, 252];

        const totalWeeks = Math.max(1, Math.min(12, Number(plan?.total_weeks) || 6));
        const days = Array.isArray(plan?.days_json) ? plan.days_json : [];
        const hasWeek0 = days.some(d => (d.exercises || []).some(ex => !!ex.week0Target));
        const weekCols = hasWeek0
            ? [0, ...Array.from({ length: totalWeeks }, (_, i) => i + 1)]
            : Array.from({ length: totalWeeks }, (_, i) => i + 1);

        const effectivePdfLogo = pdfLogoUrl || adminState.trainer?.pdf_logo_url || null;
        const logoPng = await loadLogoBadgeDataUrl(effectivePdfLogo);

        // Calcolo larghezze colonne
        const exColW = weekCols.length >= 11 ? 48 : (weekCols.length >= 8 ? 56 : 66);
        const weekColW = (contentW - exColW) / weekCols.length;
        const cellFontSize = weekCols.length >= 11 ? 6.4 : (weekCols.length >= 8 ? 7.2 : 8.2);8.2;

        // ---------- HEADER PRINCIPALE PAGINA 1 ----------
        doc.setFillColor(...DARK);
        doc.rect(0, 0, pageW, 29, 'F');
        doc.setFillColor(...GOLD);
        doc.rect(0, 29, pageW, 1.4, 'F');

        if (logoPng) {
            doc.addImage(logoPng, 'PNG', margin, 6.2, 16.5, 16.5);
        } else {
            doc.setFillColor(...GOLD);
            doc.roundedRect(margin, 6.2, 16.5, 16.5, 3, 3, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(12);
            doc.setTextColor(...DARK);
            doc.text('A', margin + 8.25, 17, { align: 'center' });
        }

        const titleX = margin + 21;
        const coachHeaderText = coachName
            ? `COACH: ${safeText(coachName).toUpperCase()}`
            : 'COACH: AVANGUARD PT';
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...GOLD);
        doc.text(coachHeaderText, titleX, 11.2);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(15.5);
        doc.setTextColor(255, 255, 255);
        doc.text(safeText(plan?.title || 'Scheda di allenamento'), titleX, 18.8, { maxWidth: 155 });

        const metaParts = [
            `Atleta: ${safeText(clientName || 'Cliente')}`,
            `Durata: ${totalWeeks} settimane`,
        ];
        if (plan?.start_date) metaParts.push(`Inizio: ${formatDateIt(plan.start_date)}`);
        //if (coachName) metaParts.push(`Coach: ${safeText(coachName)}`);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(186, 196, 212);
        doc.text(metaParts.join('   |   '), titleX, 24.8, { maxWidth: 190 });

        // Pillola legenda in alto a destra
        doc.setFillColor(34, 41, 58);
        doc.roundedRect(pageW - margin - 66, 9.5, 66, 10.5, 2.5, 2.5, 'F');
        doc.setFillColor(...GOLD);
        doc.roundedRect(pageW - margin - 62.5, 12.6, 3.8, 4.2, 0.8, 0.8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(240, 244, 248);
        doc.text('Celle oro = variazione settimana', pageW - margin - 56.5, 15.8);

        let y = 36;

        const drawTableHeader = (dayName, continued = false) => {
            // Intestazione Giorno
            doc.setFillColor(...DARK_2);
            doc.roundedRect(margin, y, contentW, 8.2, 2, 2, 'F');
            doc.setFillColor(...GOLD);
            doc.roundedRect(margin, y, 2.6, 8.2, 1, 1, 'F');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.setTextColor(255, 255, 255);
            const label = continued ? `${safeText(dayName)} (continua)` : safeText(dayName);
            doc.text(label, margin + 6, y + 5.6);

            y += 9.2;

            // Intestazione Colonne Matrice (ESERCIZIO | SETT 1 | SETT 2 ... )
            const thH = 6.8;
            doc.setFillColor(237, 241, 247);
            doc.setDrawColor(...BORDER);
            doc.setLineWidth(0.25);
            doc.rect(margin, y, contentW, thH, 'FD');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.6);
            doc.setTextColor(...DARK_2);
            doc.text('ESERCIZIO & NOTE TECNICHE', margin + 3, y + 4.5);

            weekCols.forEach((w, idx) => {
                const cx = margin + exColW + idx * weekColW;
                doc.line(cx, y, cx, y + thH);
                doc.text(w === 0 ? 'S0 PROVA' : `SETT ${w}`, cx + weekColW / 2, y + 4.5, { align: 'center' });
            });

            y += thH;
        };

        const addContinuationPage = (dayName) => {
            doc.addPage();
            doc.setFillColor(...DARK);
            doc.rect(0, 0, pageW, 11, 'F');
            doc.setFillColor(...GOLD);
            doc.rect(0, 11, pageW, 0.9, 'F');
            if (logoPng) {
                doc.addImage(logoPng, 'PNG', margin, 2, 7, 7);
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.2);
            doc.setTextColor(255, 255, 255);
            doc.text(`${safeText(clientName || 'Cliente')}  ·  ${safeText(plan?.title || 'Scheda')}`, margin + 10, 7);
            doc.setTextColor(...GOLD);
            doc.text(coachHeaderText, pageW - margin, 7, { align: 'right' });

            y = 16;
            if (dayName) drawTableHeader(dayName, true);
        };

        // ---------- NOTE & INDICAZIONI PER L'ATLETA (PRIMA DI GIORNO 1) ----------
        const rawClientNotes = Array.isArray(plan?.client_notes)
            ? plan.client_notes
            : (Array.isArray(plan?.clientNotes) ? plan.clientNotes : []);
        const validClientNotes = rawClientNotes.filter(
            n => n && (String(n.title || '').trim() || String(n.content || '').trim())
        );

        if (validClientNotes.length > 0) {
            if (y + 24 > pageH - 13) addContinuationPage(null);

            doc.setFillColor(...DARK_2);
            doc.roundedRect(margin, y, contentW, 8.2, 2, 2, 'F');
            doc.setFillColor(...GOLD);
            doc.roundedRect(margin, y, 2.6, 8.2, 1, 1, 'F');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.setTextColor(255, 255, 255);
            doc.text("NOTE & INDICAZIONI PER L'ATLETA", margin + 6, y + 5.6);
            y += 10;

            validClientNotes.forEach((note) => {
                const titleStr = safeText(note.title || 'Indicazioni');
                const bodyStr = safeText(note.content || '');

                doc.setFont('helvetica', 'normal');
                doc.setFontSize(8.2);
                const bodyLines = bodyStr ? doc.splitTextToSize(bodyStr, contentW - 10) : [];
                const boxH = Math.max(10, 7.5 + bodyLines.length * 3.8 + (bodyLines.length ? 2.5 : 0));

                if (y + boxH > pageH - 13) {
                    addContinuationPage(null);
                }

                doc.setFillColor(...ZEBRA);
                doc.setDrawColor(...BORDER);
                doc.setLineWidth(0.25);
                doc.roundedRect(margin, y, contentW, boxH, 2, 2, 'FD');

                doc.setFillColor(...GOLD);
                doc.rect(margin, y + 0.5, 1.8, boxH - 1, 'F');

                doc.setFont('helvetica', 'bold');
                doc.setFontSize(9);
                doc.setTextColor(...DARK);
                doc.text(titleStr, margin + 5, y + 5.2);

                if (bodyLines.length > 0) {
                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(8.2);
                    doc.setTextColor(...INK);
                    doc.text(bodyLines, margin + 5, y + 9.6);
                }

                y += boxH + 3.2;
            });

            y += 3;
        }

        // ---------- RENDER GIORNI & RIGHE MATRICE ----------
        days.forEach((day, dIdx) => {
            const exercises = Array.isArray(day.exercises) ? day.exercises : [];
            const dayName = day.name || `Giorno ${dIdx + 1}`;

            if (y + 26 > pageH - 13) {
                addContinuationPage(null);
            }

            drawTableHeader(dayName, false);

            if (exercises.length === 0) {
                doc.setFillColor(255, 255, 255);
                doc.setDrawColor(...BORDER);
                doc.rect(margin, y, contentW, 8, 'FD');
                doc.setFont('helvetica', 'italic');
                doc.setFontSize(8);
                doc.setTextColor(...SLATE);
                doc.text('Nessun esercizio inserito.', margin + 3, y + 5.2);
                y += 12;
                return;
            }

            exercises.forEach((ex, eIdx) => {
                // Prepara testo colonna Esercizio + nota tecnica
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(8.8);
                const nameLines = doc.splitTextToSize(safeText(ex.name || '-'), exColW - 5.5);

                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7.2);
                const noteText = ex.coachNote ? safeText(ex.coachNote) : '';
                const blockNoteTexts = summarizeBlockNotes(ex, weekCols, w => parseTargetBlocks(getTargetForWeek(ex, w)));
                const noteLines = [
                    ...(noteText ? doc.splitTextToSize(noteText, exColW - 5.5) : []),
                    ...blockNoteTexts.flatMap(line => doc.splitTextToSize(safeText(`- ${line}`), exColW - 5.5)),
                ];

                const leftContentH = nameLines.length * 3.9 + (noteLines.length ? noteLines.length * 3.2 + 1.2 : 0);

                // Prepara celle settimanali e rileva variazioni rispetto alla settimana precedente
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(cellFontSize);
                let prevSig = null;
                let maxWeekH = 0;

                const weekCells = weekCols.map((w, wIdx) => {
                    const { lines, sig } = formatWeekCellLines(ex, w);
                    const wrapped = [];
                    lines.forEach(l => {
                        const split = doc.splitTextToSize(l, weekColW - 3.6);
                        wrapped.push(...split);
                    });
                    const changed = wIdx > 0 && prevSig !== null && sig !== prevSig;
                    prevSig = sig;
                    const h = wrapped.length * 3.55;
                    if (h > maxWeekH) maxWeekH = h;
                    return { wrapped, changed };
                });

                const rowH = Math.max(9.5, Math.max(leftContentH, maxWeekH) + 4.4);

                if (y + rowH > pageH - 13) {
                    addContinuationPage(dayName);
                }

                // Sfondo base riga (alternanza zebra)
                doc.setFillColor(...(eIdx % 2 === 0 ? [255, 255, 255] : ZEBRA));
                doc.setDrawColor(...BORDER);
                doc.setLineWidth(0.22);
                doc.rect(margin, y, contentW, rowH, 'FD');

                // Colonna Esercizio
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(8.8);
                doc.setTextColor(...INK);
                doc.text(nameLines, margin + 2.8, y + 4.8);

                if (noteLines.length > 0) {
                    doc.setFont('helvetica', 'italic');
                    doc.setFontSize(7.2);
                    doc.setTextColor(...SLATE);
                    doc.text(noteLines, margin + 2.8, y + 4.8 + nameLines.length * 3.9 + 0.6);
                }

                // Celle settimanali S1..SN
                weekCells.forEach((cell, idx) => {
                    const cx = margin + exColW + idx * weekColW;

                    if (cell.changed) {
                        doc.setFillColor(...GOLD_SOFT);
                        doc.rect(cx + 0.15, y + 0.15, weekColW - 0.3, rowH - 0.3, 'F');
                        doc.setFillColor(...GOLD);
                        doc.rect(cx + 0.15, y + 0.15, 1.3, rowH - 0.3, 'F');
                    }

                    doc.setDrawColor(...BORDER);
                    doc.line(cx, y, cx, y + rowH);

                    doc.setFont('helvetica', cell.changed ? 'bold' : 'normal');
                    doc.setFontSize(cellFontSize);
                    doc.setTextColor(...(cell.changed ? DARK : INK));

                    let cy = y + 4.7;
                    cell.wrapped.forEach((line, lIdx) => {
                        const isRest = /^rec\./i.test(line);
                        if (isRest) {
                            doc.setFont('helvetica', 'normal');
                            doc.setFontSize(Math.max(6.4, cellFontSize - 0.9));
                            doc.setTextColor(...SLATE);
                        } else {
                            doc.setFont('helvetica', (cell.changed || lIdx === 0) ? 'bold' : 'normal');
                            doc.setFontSize(cellFontSize);
                            doc.setTextColor(...(cell.changed ? [146, 98, 12] : INK));
                        }
                        doc.text(line, cx + weekColW / 2, cy, { align: 'center' });
                        cy += 3.55;
                    });
                });

                y += rowH;
            });

            y += 6;
        });

        // ---------- FOOTER CON NUMERO PAGINA ----------
        const totalPages = doc.internal.getNumberOfPages();
        const todayStr = new Date().toLocaleDateString('it-IT');
        for (let p = 1; p <= totalPages; p++) {
            doc.setPage(p);
            doc.setDrawColor(...BORDER);
            doc.setLineWidth(0.25);
            doc.line(margin, pageH - 9.5, pageW - margin, pageH - 9.5);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(...SLATE);
            doc.text(`Avanguard PT  ·  Generato il ${todayStr}`, margin, pageH - 5.2);
            doc.text(`Pagina ${p} di ${totalPages}`, pageW - margin, pageH - 5.2, { align: 'right' });
        }

        const slug = safeText(`${clientName || 'Cliente'}_${plan?.title || 'Scheda'}`).replace(/[^a-zA-Z0-9]+/g, '_');
        doc.save(`Avanguard_${slug}.pdf`);
    } catch (err) {
        console.error('Errore generazione PDF:', err);
        showToast('Errore durante la creazione del PDF.', 'err');
    }
}

export function exportShiftsToPdf(trainerName, monthLabel, summary, entries, tplMap) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        showToast('Libreria PDF non disponibile. Verifica la connessione.', 'err');
        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const margin = 14;
    const contentW = pageW - margin * 2;

    doc.setFillColor(15, 19, 28);
    doc.rect(0, 0, pageW, 24, 'F');
    doc.setFillColor(226, 184, 59);
    doc.rect(0, 24, pageW, 1.4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text('AVANGUARD PT  ·  REPORT TURNI', margin, 11.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(200, 208, 222);
    doc.text(`${safeText(trainerName)}  |  Mese: ${safeText(monthLabel)}`, margin, 18.5);

    let y = 33;
    doc.setFillColor(246, 248, 251);
    doc.setDrawColor(220, 226, 236);
    doc.roundedRect(margin, y, contentW, 12, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(20, 24, 34);
    doc.text(
        `Turni: ${summary?.total_entries || 0}   |   Ore nette: ${summary?.total_hours || 0} h   |   Stima: EUR ${Number(summary?.estimated_pay || 0).toFixed(2)}`,
        margin + 4,
        y + 7.5
    );
    y += 18;

    for (const e of entries || []) {
        if (y > 276) { doc.addPage(); y = 16; }
        const tpl = tplMap.get(e.template_id);
        const start = (e.custom_start || tpl?.start_time || '').slice(0, 5);
        const end = (e.custom_end || tpl?.end_time || '').slice(0, 5);
        const timeStr = start && end ? `${start}-${end}` : '-';

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.8);
        doc.setTextColor(24, 28, 38);
        doc.text(safeText(formatDateIt(e.shift_date)), margin, y);
        doc.text(safeText(tpl?.label || 'Turno'), margin + 26, y);
        doc.setFont('helvetica', 'normal');
        doc.text(safeText(timeStr), margin + 74, y);
        doc.text(`${e.hours || 0} h`, margin + 104, y);
        doc.text(`EUR ${Number(e.estimated_pay || 0).toFixed(2)}`, margin + 124, y);
        if (e.note) {
            doc.setTextColor(100, 116, 139);
            doc.text(safeText(e.note).slice(0, 28), margin + 148, y);
        }
        y += 6.2;
    }

    doc.save(`Avanguard_Turni_${safeText(monthLabel).replace(/\s+/g, '_')}.pdf`);
}

export function exportCalendarMonthPdf(...args) {
    // Se chiamato con un singolo oggetto { trainerName, monthLabel, summary, entries, templates / tplMap }
    if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
        const opts = args[0];
        const tplMap = opts.tplMap instanceof Map
            ? opts.tplMap
            : new Map((Array.isArray(opts.templates) ? opts.templates : []).map(t => [t.id, t]));
        return exportShiftsToPdf(
            opts.trainerName || opts.trainer || 'Coach',
            opts.monthLabel || opts.month || '',
            opts.summary || {},
            Array.isArray(opts.entries) ? opts.entries : [],
            tplMap
        );
    }

    // Se chiamato con i 5 argomenti standard (trainerName, monthLabel, summary, entries, tplMap/templates)
    const [a, b, c, d, e] = args;
    if (e instanceof Map) {
        return exportShiftsToPdf(a, b, c, d, e);
    }
    if (Array.isArray(e)) {
        return exportShiftsToPdf(a, b, c, d, new Map(e.map(t => [t.id, t])));
    }

    // Fallback flessibile per qualsiasi altro ordine di parametri posizionali
    const arrs = args.filter(Array.isArray);
    const templates = arrs.find(arr => arr.some(x => x && 'label' in x && !('shift_date' in x))) || [];
    const entries = arrs.find(arr => arr.some(x => x && ('shift_date' in x || 'template_id' in x)))
        || arrs.find(arr => arr !== templates)
        || [];
    const tplMap = args.find(x => x instanceof Map) || new Map(templates.map(t => [t.id, t]));
    const summary = args.find(x => x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof Map)) || {};
    const strings = args.filter(x => typeof x === 'string');
    const monthLabel = strings.find(s => /\d{4}|\b(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)/i.test(s)) || strings[1] || strings[0] || '';
    const trainerName = strings.find(s => s !== monthLabel) || 'Coach';

    return exportShiftsToPdf(trainerName, monthLabel, summary, entries, tplMap);
}