/* ====================================================================
   AVANGUARD PT v3.1 — GENERATORE PDF PULITO (SCHEDE & CALENDARIO TURNI)
   ==================================================================== */

import { showToast } from './state.js';

function safeText(str) {
    return String(str ?? '')
        .replace(/[’‘]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/[–—]/g, '-')
        .replace(/•/g, '-')
        .replace(/×/g, 'x')
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

export function exportPlanToPdf(clientName, plan, trainerName = '') {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        showToast('Libreria PDF non disponibile. Verifica la connessione.', 'err');
        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 14;
    const contentW = pageW - margin * 2;
    const accent = [226, 184, 59];

    let y = 14;
    doc.setFillColor(18, 21, 29);
    doc.rect(0, 0, pageW, 28, 'F');
    doc.setFillColor(...accent);
    doc.rect(0, 28, pageW, 1.4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(255, 255, 255);
    doc.text('AVANGUARD PT', margin, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(200, 206, 218);
    const rightMeta = trainerName ? `Coach: ${safeText(trainerName)}` : new Date().toLocaleDateString('it-IT');
    doc.text(rightMeta, pageW - margin, y, { align: 'right' });

    y += 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...accent);
    doc.text(safeText(`${clientName || 'Atleta'} - ${plan.title || 'Scheda Allenamento'}`), margin, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(190, 196, 208);
    doc.text(`Ciclo: ${plan.total_weeks || 6} settimane`, pageW - margin, y, { align: 'right' });

    y = 38;

    const ensureSpace = (h) => {
        if (y + h > pageH - 16) {
            doc.addPage();
            y = 16;
        }
    };

    const days = Array.isArray(plan.days_json) ? plan.days_json : (Array.isArray(plan.days) ? plan.days : []);

    if (days.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(10);
        doc.setTextColor(110, 115, 128);
        doc.text('Nessun giorno inserito in questa scheda.', margin, y);
    }

    days.forEach((day) => {
        ensureSpace(22);

        doc.setFillColor(243, 245, 249);
        doc.setDrawColor(218, 224, 234);
        doc.roundedRect(margin, y, contentW, 8.5, 2, 2, 'FD');
        doc.setFillColor(...accent);
        doc.rect(margin, y, 2.2, 8.5, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(18, 21, 29);
        doc.text(safeText(day.name || 'Giorno'), margin + 5.5, y + 5.7);
        y += 11;

        // Intestazione tabella
        doc.setFillColor(24, 28, 38);
        doc.rect(margin, y, contentW, 6.8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(255, 255, 255);
        doc.text('ESERCIZIO', margin + 3, y + 4.6);
        doc.text('SERIE x RIP', margin + 94, y + 4.6);
        doc.text('RECUPERO', margin + 128, y + 4.6);
        doc.text('NOTE', margin + 152, y + 4.6);
        y += 6.8;

        const exercises = Array.isArray(day.exercises) ? day.exercises : [];
        exercises.forEach((ex, idx) => {
            const target = Array.isArray(ex.progression) && ex.progression[0]
                ? ex.progression[0]
                : (ex.target || '3x10');
            const restStr = Array.isArray(ex.rests) && ex.rests.filter(Boolean).length
                ? ex.rests.filter(Boolean).join(' / ')
                : '-';
            const note = ex.coachNote || '';

            const nameLines = doc.splitTextToSize(safeText(ex.name || '-'), 88);
            const targetLines = doc.splitTextToSize(safeText(target), 32);
            const restLines = doc.splitTextToSize(safeText(restStr), 22);
            const noteLines = note ? doc.splitTextToSize(safeText(note), 28) : ['-'];
            const maxLines = Math.max(nameLines.length, targetLines.length, restLines.length, noteLines.length, 1);
            const rowH = Math.max(7.5, maxLines * 4.2 + 3.2);

            ensureSpace(rowH + 3);

            doc.setFillColor(idx % 2 === 0 ? 255 : 249, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
            doc.setDrawColor(226, 231, 239);
            doc.setLineWidth(0.25);
            doc.rect(margin, y, contentW, rowH, 'FD');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.8);
            doc.setTextColor(20, 24, 33);
            doc.text(nameLines, margin + 3, y + 4.8);

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(160, 120, 16);
            doc.text(safeText(targetLines[0]), margin + 94, y + 4.8, { maxWidth: 32 });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.3);
            doc.setTextColor(80, 88, 102);
            doc.text(safeText(restLines[0]), margin + 128, y + 4.8, { maxWidth: 22 });

            doc.setFontSize(7.6);
            doc.text(noteLines, margin + 152, y + 4.6);

            y += rowH;
        });

        y += 6;
    });

    const pages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
        doc.setPage(p);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(135, 140, 152);
        doc.text('Avanguard PT - Scheda di Allenamento', margin, pageH - 7);
        doc.text(`Pagina ${p} di ${pages}`, pageW - margin, pageH - 7, { align: 'right' });
    }

    const slug = safeText(`${clientName}_${plan.title || 'Scheda'}`).replace(/[^a-zA-Z0-9]+/g, '_');
    doc.save(`AvanguardPT_${slug}.pdf`);
}

export function exportCalendarMonthPdf(monthLabel, trainerName, templates, entries, summary) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        showToast('Libreria PDF non disponibile. Verifica la connessione.', 'err');
        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const margin = 14;
    const contentW = pageW - margin * 2;

    doc.setFillColor(18, 21, 29);
    doc.rect(0, 0, pageW, 26, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(226, 184, 59);
    doc.text(`AVANGUARD PT - Turni ${safeText(monthLabel)}`, margin, 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(210, 215, 225);
    doc.text(`Personal Trainer: ${safeText(trainerName || 'Coach')}`, margin, 21);

    let y = 34;
    doc.setFillColor(244, 246, 250);
    doc.setDrawColor(220, 226, 235);
    doc.roundedRect(margin, y, contentW, 14, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(20, 24, 33);
    doc.text(
        `Turni totali: ${summary.total_entries || 0}    |    Ore lavorate: ${summary.total_hours || 0} h    |    Stima compensi: EUR ${Number(summary.estimated_pay || 0).toFixed(2)}`,
        margin + 5,
        y + 8.8
    );

    y += 22;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Riepilogo per tipologia', margin, y);
    y += 6;

    (summary.by_template || []).forEach((row) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(40, 45, 56);
        doc.text(
            `- ${safeText(row.label)}: ${row.count} turni | ${row.hours} h | EUR ${Number(row.estimated_pay || 0).toFixed(2)}`,
            margin + 2,
            y
        );
        y += 6;
    });

    y += 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(20, 24, 33);
    doc.text('Dettaglio giornate', margin, y);
    y += 6;

    const tplMap = new Map(templates.map(t => [t.id, t]));
    entries.forEach((entry) => {
        if (y > 276) {
            doc.addPage();
            y = 18;
        }
        const tpl = tplMap.get(entry.template_id);
        const start = (entry.custom_start || tpl?.start_time || '').slice(0, 5);
        const end = (entry.custom_end || tpl?.end_time || '').slice(0, 5);
        const timeRange = start && end ? `${start}-${end}` : 'Tutto il giorno';

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(45, 50, 62);
        doc.text(
            `${entry.shift_date}   |   ${safeText(tpl?.label || 'Turno')} (${timeRange})   |   ${entry.hours || 0}h   |   EUR ${Number(entry.estimated_pay || 0).toFixed(2)}`,
            margin,
            y
        );
        y += 5.5;
    });

    doc.save(`AvanguardPT_Turni_${safeText(monthLabel).replace(/\s+/g, '_')}.pdf`);
}