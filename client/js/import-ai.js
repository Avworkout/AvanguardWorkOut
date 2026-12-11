/* ====================================================================
   AVANGUARD WORKOUT v3.1 — IMPORT SCHEDA COMPLETA (TESTO + PDF/FOTO AI)
   ==================================================================== */

import {
    MAX_PDF_IMPORT_BYTES,
    MAX_AI_IMAGES,
    UI_SVG,
    DAY_ICONS,
    escapeHtml,
} from './config.js';

import { uiRuntime, hooks, ensureCurrentUser } from './state.js';

import {
    getRestsForWeek,
    formatTargetWithRests,
    summarizeWeeklyProgression,
    buildExerciseObjectFromParsed,
    parseFullWorkoutPlan,
} from './parser.js';

import { saveData } from './sync.js';

let _parsedImportDays = [];
let _importPlanTab = 'text';
let _aiSelectedFiles = [];
let _pdfParsedDays = [];
let _pdfParsedClientNotes = [];
let _pdfParsingInFlight = false;
let _pdfParseReqId = 0;
let _pdfDropzoneBound = false;

export function openImportPlanModal() {
    setupPdfDropzone();
    const ta = document.getElementById('import-plan-text');
    if (ta) ta.value = '';
    _parsedImportDays = [];
    resetPdfImportState();
    switchImportPlanTab('text');
    hooks.openModal('import-plan-modal');
}

export function closeImportPlanModal() {
    _pdfParseReqId += 1;
    _pdfParsingInFlight = false;
    setPdfLoadingUi(false);
    hooks.closeModal('import-plan-modal');
}

export function switchImportPlanTab(tab) {
    _importPlanTab = tab === 'pdf' ? 'pdf' : 'text';

    const btnText = document.getElementById('import-tab-btn-text');
    const btnPdf = document.getElementById('import-tab-btn-pdf');
    const panelText = document.getElementById('import-tab-text');
    const panelPdf = document.getElementById('import-tab-pdf');

    const isPdf = _importPlanTab === 'pdf';
    if (btnText) {
        btnText.classList.toggle('active', !isPdf);
        btnText.setAttribute('aria-selected', isPdf ? 'false' : 'true');
    }
    if (btnPdf) {
        btnPdf.classList.toggle('active', isPdf);
        btnPdf.setAttribute('aria-selected', isPdf ? 'true' : 'false');
    }
    if (panelText) panelText.classList.toggle('hidden', isPdf);
    if (panelPdf) panelPdf.classList.toggle('hidden', !isPdf);

    if (isPdf) {
        _parsedImportDays = _pdfParsedDays;
        renderImportPlanPreviewList(_parsedImportDays, 'pdf');
    } else {
        updateImportPlanPreview();
    }
}

export function resetPdfImportState() {
    _aiSelectedFiles = [];
    _pdfParsedDays = [];
    _pdfParsedClientNotes = [];
    _pdfParsingInFlight = false;
    if (_importPlanTab === 'pdf') _parsedImportDays = [];

    const pdfInput = document.getElementById('import-pdf-file');
    const photoInput = document.getElementById('import-photo-file');
    if (pdfInput) pdfInput.value = '';
    if (photoInput) photoInput.value = '';

    document.getElementById('pdf-dropzone')?.classList.remove('hidden');
    document.getElementById('pdf-dropzone-area')?.classList.remove('is-dragover');
    document.getElementById('pdf-selected-card')?.classList.add('hidden');

    const thumbs = document.getElementById('ai-thumbs-strip');
    if (thumbs) {
        thumbs.innerHTML = '';
        thumbs.classList.add('hidden');
    }
    setPdfLoadingUi(false);
    setPdfError('');
    setPdfSuccess('');
    if (_importPlanTab === 'pdf') {
        renderImportPlanPreviewList([], 'pdf');
    }
}

function setupPdfDropzone() {
    if (_pdfDropzoneBound) return;
    const dropzone = document.getElementById('pdf-dropzone-area');
    if (!dropzone) return;
    _pdfDropzoneBound = true;

    ['dragenter', 'dragover'].forEach(evName => {
        dropzone.addEventListener(evName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropzone.classList.add('is-dragover');
        });
    });

    ['dragleave', 'drop'].forEach(evName => {
        dropzone.addEventListener(evName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropzone.classList.remove('is-dragover');
        });
    });

    dropzone.addEventListener('drop', (e) => {
        const files = Array.from(e.dataTransfer?.files || []);
        if (files.length > 0) processSelectedAiFiles(files);
    });

    dropzone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            document.getElementById('import-photo-file')?.click();
        }
    });
}

function formatFileSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function setPdfError(message) {
    const box = document.getElementById('pdf-error-box');
    const txt = document.getElementById('pdf-error-text');
    if (!box || !txt) return;
    if (!message) {
        box.classList.add('hidden');
        txt.textContent = '';
    } else {
        txt.textContent = message;
        box.classList.remove('hidden');
    }
}

function setPdfSuccess(message) {
    const box = document.getElementById('pdf-success-box');
    const txt = document.getElementById('pdf-success-text');
    if (!box || !txt) return;
    if (!message) {
        box.classList.add('hidden');
        txt.textContent = '';
    } else {
        txt.textContent = message;
        box.classList.remove('hidden');
    }
}

function setPdfLoadingUi(isLoading) {
    const box = document.getElementById('pdf-loading-state');
    const analyzeBtn = document.getElementById('pdf-analyze-btn');
    const changeBtn = document.getElementById('pdf-change-btn');
    const importBtn = document.getElementById('import-plan-btn');

    if (box) box.classList.toggle('hidden', !isLoading);
    if (analyzeBtn) {
        analyzeBtn.disabled = isLoading;
        analyzeBtn.textContent = isLoading ? 'Analizzo...' : 'Analizza AI';
    }
    if (changeBtn) changeBtn.disabled = isLoading;
    if (importBtn && isLoading) importBtn.disabled = true;

    document.querySelectorAll('#ai-thumbs-strip button').forEach(btn => {
        btn.disabled = isLoading;
    });
}

export function handleAiFilesSelected(event, sourceMode = 'auto') {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;
    processSelectedAiFiles(files, sourceMode);
}

function isPdfFile(file) {
    return file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || ''));
}

function isImageFile(file) {
    return file && (
        (typeof file.type === 'string' && file.type.startsWith('image/')) ||
        /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(file.name || '')
    );
}

async function compressImageFile(file, maxDim = 1800, maxTargetBytes = 900 * 1024) {
    let source = null;
    let width = 0;
    let height = 0;
    let objectUrl = null;

    try {
        if (typeof createImageBitmap === 'function') {
            source = await createImageBitmap(file);
            width = source.width;
            height = source.height;
        } else {
            objectUrl = URL.createObjectURL(file);
            source = await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = () => reject(new Error("Impossibile decodificare l'immagine."));
                img.src = objectUrl;
            });
            width = source.naturalWidth || source.width;
            height = source.naturalHeight || source.height;
        }

        if (!width || !height) throw new Error('Immagine vuota o corrotta.');

        const scale = Math.min(1, maxDim / Math.max(width, height));
        const targetW = Math.max(1, Math.round(width * scale));
        const targetH = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas non disponibile sul dispositivo.');

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(source, 0, 0, targetW, targetH);

        let quality = 0.85;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        let base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
        let byteLength = Math.floor((base64.length * 3) / 4);

        while (byteLength > maxTargetBytes && quality > 0.55) {
            quality = Number((quality - 0.1).toFixed(2));
            dataUrl = canvas.toDataURL('image/jpeg', quality);
            base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
            byteLength = Math.floor((base64.length * 3) / 4);
        }

        const cleanName = (file.name || 'foto_scheda.jpg').replace(/\.[^.]+$/, '') + '.jpg';
        return {
            kind: 'image',
            name: cleanName,
            mimeType: 'image/jpeg',
            base64,
            byteLength,
            previewUrl: dataUrl,
        };
    } catch (_) {
        throw new Error(`Impossibile leggere "${file.name || 'la foto'}". Usa un'immagine JPG, PNG o WebP.`);
    } finally {
        if (source && typeof source.close === 'function') source.close();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
}

async function processSelectedAiFiles(files, sourceMode = 'auto') {
    setPdfError('');
    setPdfSuccess('');
    _pdfParsedDays = [];
    _pdfParsedClientNotes = [];
    if (_importPlanTab === 'pdf') _parsedImportDays = [];

    const pdfCandidate = files.find(isPdfFile);
    const imageCandidates = files.filter(isImageFile);

    if (sourceMode === 'pdf' || (pdfCandidate && imageCandidates.length === 0)) {
        const file = pdfCandidate || files[0];
        if (!isPdfFile(file)) {
            setPdfError('Seleziona un file in formato PDF (.pdf).');
            renderImportPlanPreviewList([], 'pdf');
            return;
        }
        if (file.size === 0) {
            setPdfError('Il file PDF selezionato è vuoto.');
            renderImportPlanPreviewList([], 'pdf');
            return;
        }
        if (file.size > MAX_PDF_IMPORT_BYTES) {
            setPdfError(`Il PDF pesa ${formatFileSize(file.size)} e supera il limite massimo di 3 MB. Prova a comprimerlo prima di caricarlo.`);
            renderImportPlanPreviewList([], 'pdf');
            return;
        }

        _aiSelectedFiles = [{
            kind: 'pdf',
            file,
            name: file.name || 'scheda.pdf',
            mimeType: 'application/pdf',
            byteLength: file.size,
        }];
        renderSelectedAiFiles();
        renderImportPlanPreviewList([], 'pdf');
        return;
    }

    if (imageCandidates.length === 0) {
        setPdfError('Formato non supportato. Seleziona un PDF oppure una o più foto (JPG, PNG, WebP).');
        renderImportPlanPreviewList([], 'pdf');
        return;
    }

    const existingImages = _aiSelectedFiles.every(f => f.kind === 'image') ? [..._aiSelectedFiles] : [];
    const availableSlots = MAX_AI_IMAGES - existingImages.length;
    if (availableSlots <= 0) {
        setPdfError(`Hai già raggiunto il massimo di ${MAX_AI_IMAGES} foto per analisi.`);
        return;
    }

    const toProcess = imageCandidates.slice(0, availableSlots);
    const ignoredCount = imageCandidates.length - toProcess.length;
    const projectedCount = existingImages.length + toProcess.length;
    const maxDim = projectedCount > 2 ? 1500 : 1800;
    const perPhotoBudget = Math.floor((MAX_PDF_IMPORT_BYTES * 0.9) / Math.max(1, projectedCount));

    try {
        const compressed = [];
        for (const imgFile of toProcess) {
            if (imgFile.size === 0) continue;
            compressed.push(await compressImageFile(imgFile, maxDim, perPhotoBudget));
        }

        if (compressed.length === 0) {
            setPdfError('Le immagini selezionate sembrano vuote.');
            return;
        }

        const nextList = [...existingImages, ...compressed];
        const totalBytes = nextList.reduce((acc, f) => acc + f.byteLength, 0);
        if (totalBytes > MAX_PDF_IMPORT_BYTES) {
            setPdfError(`Le foto superano i 3 MB totali (${formatFileSize(totalBytes)}). Rimuovi una foto o carica meno pagine alla volta.`);
            return;
        }

        _aiSelectedFiles = nextList;
        if (ignoredCount > 0) {
            setPdfError(`Sono state aggiunte solo le prime ${toProcess.length} foto (limite massimo: ${MAX_AI_IMAGES}).`);
        }
        renderSelectedAiFiles();
        renderImportPlanPreviewList([], 'pdf');
    } catch (err) {
        setPdfError(err?.message || 'Errore durante la preparazione della foto.');
    }
}

export function removeAiSelectedFile(index) {
    if (_pdfParsingInFlight) return;
    _aiSelectedFiles.splice(index, 1);
    _pdfParsedDays = [];
    _pdfParsedClientNotes = [];
    if (_importPlanTab === 'pdf') _parsedImportDays = [];
    setPdfError('');
    setPdfSuccess('');

    if (_aiSelectedFiles.length === 0) {
        resetPdfImportState();
    } else {
        renderSelectedAiFiles();
        renderImportPlanPreviewList([], 'pdf');
    }
}

function renderSelectedAiFiles() {
    const dropzone = document.getElementById('pdf-dropzone');
    const cardWrap = document.getElementById('pdf-selected-card');
    const badgeEl = document.getElementById('pdf-selected-badge');
    const nameEl = document.getElementById('pdf-selected-name');
    const sizeEl = document.getElementById('pdf-selected-size');
    const thumbsEl = document.getElementById('ai-thumbs-strip');

    if (_aiSelectedFiles.length === 0) {
        dropzone?.classList.remove('hidden');
        cardWrap?.classList.add('hidden');
        if (thumbsEl) thumbsEl.classList.add('hidden');
        return;
    }

    const totalBytes = _aiSelectedFiles.reduce((acc, f) => acc + (f.byteLength || 0), 0);
    const isPdf = _aiSelectedFiles[0].kind === 'pdf';

    if (badgeEl) badgeEl.textContent = isPdf ? 'PDF' : 'IMG';
    if (nameEl) {
        nameEl.textContent = isPdf
            ? _aiSelectedFiles[0].name
            : (_aiSelectedFiles.length === 1
                ? _aiSelectedFiles[0].name
                : `${_aiSelectedFiles.length} foto selezionate`);
    }
    if (sizeEl) {
        sizeEl.textContent = isPdf
            ? formatFileSize(totalBytes)
            : `${formatFileSize(totalBytes)} · ottimizzate`;
    }

    if (thumbsEl) {
        if (isPdf) {
            thumbsEl.innerHTML = '';
            thumbsEl.classList.add('hidden');
        } else {
            const thumbsHtml = _aiSelectedFiles.map((item, idx) => `
                <div class="ai-thumb-item">
                    <img src="${item.previewUrl}" alt="Foto ${idx + 1}">
                    <button type="button" data-action="remove-ai-file" data-file-index="${idx}" class="ai-thumb-remove" title="Rimuovi foto">×</button>
                </div>
            `).join('');

            const addMoreHtml = _aiSelectedFiles.length < MAX_AI_IMAGES
                ? `<button type="button" data-action="add-more-photos" class="ai-thumb-add" title="Aggiungi un'altra foto">
                       ${UI_SVG.plus}
                       <span>Foto</span>
                   </button>`
                : '';

            thumbsEl.innerHTML = thumbsHtml + addMoreHtml;
            thumbsEl.classList.remove('hidden');
        }
    }

    dropzone?.classList.add('hidden');
    cardWrap?.classList.remove('hidden');
}

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const res = String(reader.result || '');
            const commaIdx = res.indexOf(',');
            resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
        };
        reader.onerror = () => reject(new Error('Impossibile leggere il file dal dispositivo.'));
        reader.readAsDataURL(file);
    });
}

export async function analyzePdfWithAi() {
    if (_aiSelectedFiles.length === 0 || _pdfParsingInFlight) return;

    if (!navigator.onLine) {
        setPdfError('Sei offline. Serve una connessione internet per analizzare la scheda con Gemini AI.');
        return;
    }

    const reqId = ++_pdfParseReqId;
    _pdfParsingInFlight = true;
    _pdfParsedDays = [];
    _pdfParsedClientNotes = [];
    _parsedImportDays = [];
    setPdfError('');
    setPdfSuccess('');
    setPdfLoadingUi(true);
    renderImportPlanPreviewList([], 'pdf');

    try {
        const preparedFiles = [];
        for (const item of _aiSelectedFiles) {
            if (item.kind === 'pdf') {
                const base64 = await readFileAsBase64(item.file);
                preparedFiles.push({
                    base64,
                    mimeType: 'application/pdf',
                    fileName: item.name,
                });
            } else {
                preparedFiles.push({
                    base64: item.base64,
                    mimeType: item.mimeType || 'image/jpeg',
                    fileName: item.name,
                });
            }
        }

        if (reqId !== _pdfParseReqId) return;

        const res = await fetch('/api/parse-pdf', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                files: preparedFiles,
                fileName: preparedFiles[0]?.fileName || 'scheda',
            }),
        });

        if (reqId !== _pdfParseReqId) return;

        let data = null;
        try { data = await res.json(); } catch (_) { data = null; }

        if (!res.ok) {
            if (res.status === 413) {
                throw new Error('I file sono troppo pesanti per il server (max 3 MB totali).');
            }
            if (res.status === 504) {
                throw new Error("Tempo scaduto durante l'analisi AI. Prova con meno pagine o un file più leggero.");
            }
            throw new Error(data?.error || `Errore server AI (codice ${res.status}).`);
        }

        const days = Array.isArray(data?.days) ? data.days : [];
        const clientNotes = Array.isArray(data?.clientNotes) ? data.clientNotes : [];
        if (days.length === 0) {
            throw new Error('Nessun giorno o esercizio trovato in questo file.');
        }

        _pdfParsedDays = days;
        _pdfParsedClientNotes = clientNotes;
        const totalEx = days.reduce((acc, d) => acc + (d.exercises?.length || 0), 0);
        const notesPart = clientNotes.length > 0 ? ` e ${clientNotes.length} sezioni Note` : '';
        setPdfSuccess(`Estratti ${days.length} giorni, ${totalEx} esercizi${notesPart}. Controlla l'anteprima qui sotto e conferma l'importazione.`);

        if (_importPlanTab === 'pdf') {
            _parsedImportDays = _pdfParsedDays;
            renderImportPlanPreviewList(_parsedImportDays, 'pdf');
        }
    } catch (err) {
        if (reqId !== _pdfParseReqId) return;
        const msg = (err && err.message) ? err.message : "Errore imprevisto durante l'analisi AI.";
        setPdfError(msg);
        if (_importPlanTab === 'pdf') {
            renderImportPlanPreviewList([], 'pdf');
        }
    } finally {
        if (reqId === _pdfParseReqId) {
            _pdfParsingInFlight = false;
            setPdfLoadingUi(false);
            if (_importPlanTab === 'pdf') {
                renderImportPlanPreviewList(_parsedImportDays, 'pdf');
            }
        }
    }
}

function renderImportPlanPreviewList(days, mode = 'text') {
    const preview = document.getElementById('import-plan-preview');
    const btn = document.getElementById('import-plan-btn');
    if (!preview || !btn) return;

    if (!Array.isArray(days) || days.length === 0) {
        if (mode === 'pdf') {
            const placeholder = _pdfParsingInFlight
                ? 'Lettura della scheda con AI in corso...'
                : (_aiSelectedFiles.length > 0
                    ? 'Premi "Analizza AI" per estrarre la scheda in anteprima.'
                    : "Carica una foto, uno screenshot o un PDF sopra per vedere qui l'anteprima estratta dall'AI.");
            preview.innerHTML = `<p class="text-dim italic text-center py-4">${placeholder}</p>`;
        } else {
            const hasText = document.getElementById('import-plan-text')?.value.trim();
            preview.innerHTML = `<p class="text-dim italic text-center py-4">${hasText ? 'Nessun giorno riconosciuto.' : "Incolla la scheda sopra per vedere l'anteprima..."}</p>`;
        }
        btn.disabled = true;
        btn.textContent = 'Importa Scheda';
        return;
    }

    const totalEx = days.reduce((acc, d) => acc + (d.exercises?.length || 0), 0);
    const notesPreviewHtml = (mode === 'pdf' && _pdfParsedClientNotes.length > 0)
    ? `<div class="mb-3 pb-2.5 border-b border-app">
           <div class="flex items-center gap-2 font-extrabold text-app mb-1.5">
               <span class="brand-text">${UI_SVG.noteSm}</span>
               <span>Note scheda estratte</span>
               <span class="text-[10px] font-bold text-dim ml-auto">${_pdfParsedClientNotes.length} sez.</span>
           </div>
           <div class="space-y-1 pl-5">
               ${_pdfParsedClientNotes.map(n => `
                   <div class="text-[11px]">
                       <span class="font-bold text-app">${escapeHtml(n.title)}</span>
                       ${n.content ? `<div class="import-coach-note">${escapeHtml(n.content.slice(0, 140))}${n.content.length > 140 ? '…' : ''}</div>` : ''}
                   </div>
               `).join('')}
           </div>
       </div>`
    : '';

preview.innerHTML = notesPreviewHtml + days.map(d => `
        <div class="mb-3 last:mb-0 pb-2.5 last:pb-0 border-b last:border-b-0 border-app">
            <div class="flex items-center gap-2 font-extrabold text-app mb-1.5">
                <span class="brand-text">${DAY_ICONS[d.icon]?.svg || DAY_ICONS.dumbbell.svg}</span>
                <span>${escapeHtml(d.name)}</span>
                <span class="text-[10px] font-bold text-dim ml-auto">${d.exercises.length} es.</span>
            </div>
            <div class="space-y-1.5 pl-6">
                ${d.exercises.map(ex => {
                    const coachNotePreview = ex.coachNote
                        ? `<div class="import-coach-note">${escapeHtml(ex.coachNote)}</div>`
                        : '';
                    if (ex.hasWeeklyProg) {
                        const groups = summarizeWeeklyProgression(ex);
                        const w0Rests = getRestsForWeek(ex, 0);
                        const w0Pill = ex.week0Target
                            ? `<span class="import-prog-pill"><strong>S0</strong> ${escapeHtml(formatTargetWithRests(ex.week0Target, w0Rests))}</span>`
                            : '';
                        return `<div class="text-[11px]">
                            <div class="font-semibold text-app truncate">${escapeHtml(ex.name)}</div>
                            ${coachNotePreview}
                            <div class="import-prog-list">
                                ${w0Pill}
                                ${groups.map(g => `<span class="import-prog-pill"><strong>${escapeHtml(g.label)}</strong> ${escapeHtml(g.text)}</span>`).join('')}
                            </div>
                        </div>`;
                    }
                    const restsClean = Array.isArray(ex.rests) ? ex.rests.filter(Boolean) : [];
                    const restTag = restsClean.length ? ` <span class="text-dim">(${escapeHtml(restsClean.join(' / '))})</span>` : '';
                    return `<div class="text-[11px]">
                        <div class="flex justify-between gap-2">
                            <span class="text-muted truncate">${escapeHtml(ex.name)}</span>
                            <span class="font-bold brand-text flex-shrink-0">${escapeHtml(ex.target)}${restTag}</span>
                        </div>
                        ${coachNotePreview}
                    </div>`;
                }).join('')}
            </div>
        </div>
    `).join('');

    btn.disabled = _pdfParsingInFlight;
    btn.textContent = `Importa ${days.length} giorni (${totalEx} esercizi)`;
}

export function updateImportPlanPreview() {
    const text = document.getElementById('import-plan-text').value;
    if (!text.trim()) {
        _parsedImportDays = [];
        renderImportPlanPreviewList([], 'text');
        return;
    }

    _parsedImportDays = parseFullWorkoutPlan(text);
    renderImportPlanPreviewList(_parsedImportDays, 'text');
}

export function executeImportPlan() {
    if (_parsedImportDays.length === 0 || _pdfParsingInFlight) return;
    const currentUser = ensureCurrentUser();
    const baseTs = Date.now();
    let firstNewId = null;

    _parsedImportDays.forEach((d, dIdx) => {
        const dayId = `d_imp_${baseTs}_${dIdx}`;
        if (!firstNewId) firstNewId = dayId;
        currentUser.days.push({
            id: dayId,
            name: d.name,
            icon: d.icon,
            isOpen: dIdx === 0,
            exercises: d.exercises.map((ex, eIdx) =>
                buildExerciseObjectFromParsed(`e_imp_${baseTs}_${dIdx}_${eIdx}`, ex)
            ),
        });
    });

    if (_importPlanTab === 'pdf' && _pdfParsedClientNotes.length > 0) {
        const existingNotes = Array.isArray(currentUser.clientNotes) ? currentUser.clientNotes : [];
        currentUser.clientNotes = [
            ...existingNotes,
            ..._pdfParsedClientNotes.map((n, idx) => ({
                id: `cn_imp_${baseTs}_${idx}`,
                title: String(n.title || 'Indicazioni').trim().slice(0, 100),
                category: String(n.category || 'info'),
                content: String(n.content || '').trim().slice(0, 3000),
            })),
        ];
    }

    uiRuntime.activeDayId = firstNewId;
    saveData();
    closeImportPlanModal();
    hooks.switchTab('workout');
    hooks.renderApp();
}