/* ====================================================================
   AVANGUARD PT v3.1 — CARD EFFECTS ENGINE (Cursor Wave + Voxel Arc)
   Zero dipendenze, Canvas HiDPI, reattivo ai 6 temi colore, auto-pause
   ==================================================================== */

const _effectInstances = new Map();

function hexToRgb255(hex, fallback = [245, 208, 97]) {
    if (typeof hex !== 'string') return fallback;
    const clean = hex.trim().replace('#', '');
    if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(clean)) return fallback;
    const full = clean.length === 3
        ? clean.split('').map(c => c + c).join('')
        : clean;
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
}

export function unmountCardEffect(container) {
    if (!container) return;
    const inst = _effectInstances.get(container);
    if (!inst) return;
    inst.destroy();
    _effectInstances.delete(container);
}

export function syncCardEffectsTheme(color1, color2) {
    for (const inst of _effectInstances.values()) {
        inst.setColors(color1, color2);
    }
}

/* ====================================================================
   1) CURSOR WAVE — Griglia di forme che si increspa con il cursore
   ==================================================================== */
export function mountCursorWave(container, {
    color1 = '#f5d061',
    color2 = '#9a5812',
    interactive = true,
} = {}) {
    if (!container) return null;
    unmountCardEffect(container);

    const canvas = document.createElement('canvas');
    canvas.className = 'grain-mass-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.innerHTML = '';
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
        canvas.remove();
        return null;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    let curC1 = hexToRgb255(color1, [245, 208, 97]);
    let curC2 = hexToRgb255(color2, [154, 88, 18]);
    let tgtC1 = [...curC1];
    let tgtC2 = [...curC2];

    let cssW = 1;
    let cssH = 1;
    let dpr = 1;
    let rafId = null;
    let destroyed = false;
    const startTime = performance.now();

    let pointerX = -9999;
    let pointerY = -9999;
    let smoothX = -9999;
    let smoothY = -9999;
    let pointerActive = 0;
    let pointerTarget = 0;
    let lastEmitX = -9999;
    let lastEmitY = -9999;

    const ripples = [];
    const MAX_RIPPLES = 12;

    const pushRipple = (x, y, strength = 1.0) => {
        const nowSec = (performance.now() - startTime) / 1000;
        ripples.push({ x, y, birth: nowSec, strength });
        if (ripples.length > MAX_RIPPLES) ripples.shift();
    };

    const resize = () => {
        const rect = container.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        cssW = Math.max(1, rect.width);
        cssH = Math.max(1, rect.height);
        const pw = Math.max(1, Math.round(cssW * dpr));
        const ph = Math.max(1, Math.round(cssH * dpr));
        if (canvas.width !== pw || canvas.height !== ph) {
            canvas.width = pw;
            canvas.height = ph;
        }
    };

    const onPointerMove = (e) => {
        if (!interactive) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        pointerX = x;
        pointerY = y;
        if (smoothX < -5000) {
            smoothX = x;
            smoothY = y;
        }
        pointerTarget = 1;

        const dx = x - lastEmitX;
        const dy = y - lastEmitY;
        if (dx * dx + dy * dy >= 324) {
            lastEmitX = x;
            lastEmitY = y;
            pushRipple(x, y, 0.9);
        }
    };

    const onPointerDown = (e) => {
        if (!interactive) return;
        const rect = container.getBoundingClientRect();
        pushRipple(e.clientX - rect.left, e.clientY - rect.top, 1.35);
    };

    const onPointerLeave = () => {
        pointerTarget = 0;
    };

    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    ro?.observe(container);
    window.addEventListener('resize', resize, { passive: true });

    const listenTarget = container.parentElement || window;
    if (interactive) {
        listenTarget.addEventListener('pointermove', onPointerMove, { passive: true });
        listenTarget.addEventListener('pointerdown', onPointerDown, { passive: true });
        listenTarget.addEventListener('pointerleave', onPointerLeave, { passive: true });
    }

    resize();

    const drawFrame = (t) => {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        // Pulizia onde esaurite
        for (let i = ripples.length - 1; i >= 0; i--) {
            if (t - ripples[i].birth > 2.6) ripples.splice(i, 1);
        }

        const spacing = cssW < 520 ? 22 : 26;
        const cols = Math.ceil(cssW / spacing) + 1;
        const rows = Math.ceil(cssH / spacing) + 1;
        const offsetX = (cssW - (cols - 1) * spacing) * 0.5;
        const offsetY = (cssH - (rows - 1) * spacing) * 0.5;

        // Punto fantasma morbido che mantiene vivo lo sfondo anche senza cursore
        const autoX = cssW * (0.5 + 0.30 * Math.cos(t * 0.42));
        const autoY = cssH * (0.5 + 0.24 * Math.sin(t * 0.58));

        const baseSlate = [100, 116, 139];

        for (let r = 0; r < rows; r++) {
            const cy = offsetY + r * spacing;
            const ny = (cy / cssH) * 2 - 1;

            for (let c = 0; c < cols; c++) {
                const cx = offsetX + c * spacing;
                const nx = (cx / cssW) * 2 - 1;

                // Sfumatura delicata verso i bordi esterni
                const edgeDist = Math.hypot(nx * 0.92, ny * 0.92);
                const edgeFade = clamp(1.18 - edgeDist * 0.62, 0.14, 1);

                // Onda ambientale lenta
                const ambient = (Math.sin(c * 0.32 + r * 0.22 - t * 1.15) * 0.5 + 0.5) * 0.24;

                // Influenza morbida del cursore autonomo (quando utente non muove)
                const adx = cx - autoX;
                const ady = cy - autoY;
                const autoInfluence = Math.exp(-(adx * adx + ady * ady) / 26000) * (1 - pointerActive * 0.75) * 0.42;

                // Influenza diretta del cursore reale
                let cursorSwell = 0;
                let pushX = 0;
                let pushY = 0;
                if (pointerActive > 0.01) {
                    const dx = cx - smoothX;
                    const dy = cy - smoothY;
                    const d2 = dx * dx + dy * dy;
                    const gauss = Math.exp(-d2 / 14500) * pointerActive;
                    cursorSwell = gauss * 0.95;
                    const d = Math.sqrt(d2) || 1;
                    pushX += (dx / d) * gauss * 4.5;
                    pushY += (dy / d) * gauss * 4.5;
                }

                // Somma delle increspature radiali emesse dal cursore
                let rippleSum = 0;
                for (let i = 0; i < ripples.length; i++) {
                    const rp = ripples[i];
                    const age = t - rp.birth;
                    if (age < 0) continue;
                    const waveRadius = age * 230;
                    const dx = cx - rp.x;
                    const dy = cy - rp.y;
                    const dist = Math.hypot(dx, dy);
                    const delta = dist - waveRadius;
                    const band = Math.exp(-(delta * delta) / 2200);
                    if (band < 0.015) continue;

                    const decay = Math.exp(-age * 1.35) * rp.strength;
                    const crest = Math.cos(delta * 0.075) * band * decay;
                    rippleSum += crest;
                    if (dist > 1) {
                        pushX += (dx / dist) * crest * 4.2;
                        pushY += (dy / dist) * crest * 4.2;
                    }
                }

                const energy = clamp(ambient + autoInfluence + cursorSwell + Math.max(0, rippleSum) * 0.92, 0, 1.25);
                const size = lerp(3.4, spacing * 0.56, clamp(energy, 0, 1));
                const radius = lerp(size * 0.48, size * 0.24, clamp(energy, 0, 1));
                const angle = (rippleSum * 0.45 + cursorSwell * 0.35 + ambient * 0.25);

                // Colore dinamico: slate -> color2 -> color1
                const cMix = clamp(energy * 0.95, 0, 1);
                let rr, gg, bb;
                if (cMix < 0.45) {
                    const k = cMix / 0.45;
                    rr = Math.round(lerp(baseSlate[0], curC2[0], k));
                    gg = Math.round(lerp(baseSlate[1], curC2[1], k));
                    bb = Math.round(lerp(baseSlate[2], curC2[2], k));
                } else {
                    const k = (cMix - 0.45) / 0.55;
                    rr = Math.round(lerp(curC2[0], curC1[0], k));
                    gg = Math.round(lerp(curC2[1], curC1[1], k));
                    bb = Math.round(lerp(curC2[2], curC1[2], k));
                }

                const alpha = clamp((0.15 + energy * 0.62) * edgeFade, 0.04, 0.85);

                ctx.save();
                ctx.translate(cx + pushX, cy + pushY);
                if (Math.abs(angle) > 0.02) ctx.rotate(angle);

                drawRoundedRect(ctx, -size * 0.5, -size * 0.5, size, size, radius);
                ctx.fillStyle = `rgba(${rr},${gg},${bb},${alpha.toFixed(3)})`;
                ctx.fill();

                if (energy > 0.48) {
                    const strokeAlpha = clamp((energy - 0.48) * 0.72 * edgeFade, 0, 0.55);
                    ctx.strokeStyle = `rgba(255,255,255,${strokeAlpha.toFixed(3)})`;
                    ctx.lineWidth = 0.85;
                    ctx.stroke();
                }

                ctx.restore();
            }
        }
    };

    const tick = (now) => {
        if (destroyed) return;
        rafId = requestAnimationFrame(tick);

        if (document.hidden || container.offsetWidth === 0 || container.offsetHeight === 0) {
            return;
        }

        for (let i = 0; i < 3; i++) {
            curC1[i] += (tgtC1[i] - curC1[i]) * 0.08;
            curC2[i] += (tgtC2[i] - curC2[i]) * 0.08;
        }

        pointerActive += (pointerTarget - pointerActive) * 0.09;
        if (pointerTarget > 0.01) {
            smoothX += (pointerX - smoothX) * 0.22;
            smoothY += (pointerY - smoothY) * 0.22;
        }

        const elapsed = reducedMotion ? 1.5 : (now - startTime) / 1000;
        drawFrame(elapsed);

        if (reducedMotion) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    };

    rafId = requestAnimationFrame(tick);

    const controller = {
        setColors(nextHex1, nextHex2) {
            tgtC1 = hexToRgb255(nextHex1, tgtC1);
            tgtC2 = hexToRgb255(nextHex2, tgtC2);
            if (reducedMotion && !destroyed) {
                curC1 = [...tgtC1];
                curC2 = [...tgtC2];
                drawFrame(1.5);
            }
        },
        destroy() {
            destroyed = true;
            if (rafId) cancelAnimationFrame(rafId);
            ro?.disconnect();
            window.removeEventListener('resize', resize);
            if (interactive) {
                listenTarget.removeEventListener('pointermove', onPointerMove);
                listenTarget.removeEventListener('pointerdown', onPointerDown);
                listenTarget.removeEventListener('pointerleave', onPointerLeave);
            }
            canvas.remove();
        },
    };

    _effectInstances.set(container, controller);
    return controller;
}

/* ====================================================================
   2) VOXEL ARC — Orizzonte curvo di voxel quadrati come un mare calmo
   ==================================================================== */
export function mountVoxelArc(container, {
    color1 = '#f5d061',
    color2 = '#9a5812',
    interactive = true,
} = {}) {
    if (!container) return null;
    unmountCardEffect(container);

    const canvas = document.createElement('canvas');
    canvas.className = 'grain-mass-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.innerHTML = '';
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
        canvas.remove();
        return null;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    let curC1 = hexToRgb255(color1, [245, 208, 97]);
    let curC2 = hexToRgb255(color2, [154, 88, 18]);
    let tgtC1 = [...curC1];
    let tgtC2 = [...curC2];

    let cssW = 1;
    let cssH = 1;
    let dpr = 1;
    let rafId = null;
    let destroyed = false;
    const startTime = performance.now();

    let targetMx = 0;
    let targetMy = 0;
    let mx = 0;
    let my = 0;

    const resize = () => {
        const rect = container.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        cssW = Math.max(1, rect.width);
        cssH = Math.max(1, rect.height);
        const pw = Math.max(1, Math.round(cssW * dpr));
        const ph = Math.max(1, Math.round(cssH * dpr));
        if (canvas.width !== pw || canvas.height !== ph) {
            canvas.width = pw;
            canvas.height = ph;
        }
    };

    const onPointerMove = (e) => {
        if (!interactive) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        targetMx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        targetMy = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };

    const onPointerLeave = () => {
        targetMx = 0;
        targetMy = 0;
    };

    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    ro?.observe(container);
    window.addEventListener('resize', resize, { passive: true });

    const listenTarget = container.parentElement || window;
    if (interactive) {
        listenTarget.addEventListener('pointermove', onPointerMove, { passive: true });
        listenTarget.addEventListener('pointerleave', onPointerLeave, { passive: true });
    }

    resize();

    const drawFrame = (t) => {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const isCompact = cssW < 520;
        const cols = isCompact ? 22 : 34;
        const rows = isCompact ? 13 : 18;

        // Bagliore morbido all'orizzonte dietro l'arco di voxel
        const horizonY = cssH * (0.48 + my * 0.03);
        const glowGrad = ctx.createRadialGradient(
            cssW * (0.5 + mx * 0.04), horizonY, cssW * 0.04,
            cssW * 0.5, horizonY + cssH * 0.08, cssW * 0.62
        );
        glowGrad.addColorStop(0, `rgba(${Math.round(curC1[0])},${Math.round(curC1[1])},${Math.round(curC1[2])},0.16)`);
        glowGrad.addColorStop(0.45, `rgba(${Math.round(curC2[0])},${Math.round(curC2[1])},${Math.round(curC2[2])},0.07)`);
        glowGrad.addColorStop(1, 'rgba(6,8,13,0)');
        ctx.fillStyle = glowGrad;
        ctx.fillRect(0, 0, cssW, cssH);

        const fov = Math.min(cssW, cssH) * 1.15;
        const camY = 1.12 - my * 0.14;
        const spanX = 3.45;
        const zNear = 1.35;
        const zFar = 5.6;

        // Disegno back-to-front (dal largo verso il primo piano)
        for (let r = rows - 1; r >= 0; r--) {
            const nz = r / (rows - 1); // 0 = vicino, 1 = orizzonte lontano
            const z = lerp(zNear, zFar, Math.pow(nz, 1.12));
            const depthFade = Math.pow(1 - nz * 0.82, 1.25);

            for (let c = 0; c < cols; c++) {
                const nx = (c / (cols - 1)) * 2 - 1; // -1 .. +1
                const worldX = nx * spanX + mx * 0.24 * (1 - nz * 0.55);

                // Curvatura dell'orizzonte a calotta dolce
                const arcDrop = -(nx * nx) * (0.68 + nz * 0.26);

                // Moto ondoso calmo multi-ottava
                const w1 = Math.sin(nx * 4.4 + t * 0.85 + nz * 3.1) * 0.115;
                const w2 = Math.cos(nx * 2.5 - t * 0.58 - nz * 4.6) * 0.085;
                const w3 = Math.sin((nx * 1.8 - nz * 2.4) * 3.0 + t * 0.42) * 0.045;
                const waveH = w1 + w2 + w3;

                const worldY = arcDrop + waveH - 0.18;

                const scale = fov / z;
                const sx = cssW * 0.5 + worldX * scale;
                const sy = horizonY - (worldY - camY) * scale * 0.42 + (1 - nz) * cssH * 0.26;

                // Dimensione quadrata del voxel proporzionale alla prospettiva
                const voxelSize = clamp((spanX * 2 / cols) * scale * 0.64, 2.2, 22);
                const half = voxelSize * 0.5;

                // Scarta voxel fuori schermo
                if (sx + half < -10 || sx - half > cssW + 10 || sy + half < -10 || sy - half > cssH + 40) {
                    continue;
                }

                // Dissolvenza laterale elegante
                const sideFade = clamp(1.12 - Math.pow(Math.abs(nx), 2.4) * 0.92, 0.05, 1);

                // Normalizzazione cresta onda 0..1 per luce e colore
                const crest = clamp((waveH + 0.24) / 0.48, 0, 1);
                const rCol = Math.round(lerp(curC2[0] * 0.55 + 18, curC1[0], crest));
                const gCol = Math.round(lerp(curC2[1] * 0.55 + 22, curC1[1], crest));
                const bCol = Math.round(lerp(curC2[2] * 0.55 + 32, curC1[2], crest));

                const alpha = clamp((0.20 + crest * 0.62) * depthFade * sideFade, 0.03, 0.90);

                // Spessore inferiore scuro del voxel (effetto blocco 3D)
                const bodyDepth = Math.max(2, voxelSize * 0.44);
                ctx.fillStyle = `rgba(${Math.round(rCol * 0.36)},${Math.round(gCol * 0.36)},${Math.round(bCol * 0.42)},${(alpha * 0.85).toFixed(3)})`;
                ctx.fillRect(sx - half, sy - half + voxelSize * 0.55, voxelSize, bodyDepth);

                // Faccia quadrata superiore del voxel
                drawRoundedRect(ctx, sx - half, sy - half, voxelSize, voxelSize * 0.78, Math.min(2.6, voxelSize * 0.16));
                ctx.fillStyle = `rgba(${rCol},${gCol},${bCol},${alpha.toFixed(3)})`;
                ctx.fill();

                // Filo di luce sul bordo superiore delle creste
                if (crest > 0.45 && voxelSize > 4.2) {
                    const hiAlpha = clamp((crest - 0.45) * 0.75 * depthFade * sideFade, 0, 0.55);
                    ctx.strokeStyle = `rgba(255,255,255,${hiAlpha.toFixed(3)})`;
                    ctx.lineWidth = 0.75;
                    ctx.stroke();
                }
            }
        }
    };

    const tick = (now) => {
        if (destroyed) return;
        rafId = requestAnimationFrame(tick);

        if (document.hidden || container.offsetWidth === 0 || container.offsetHeight === 0) {
            return;
        }

        for (let i = 0; i < 3; i++) {
            curC1[i] += (tgtC1[i] - curC1[i]) * 0.08;
            curC2[i] += (tgtC2[i] - curC2[i]) * 0.08;
        }

        mx += (targetMx - mx) * 0.06;
        my += (targetMy - my) * 0.06;

        const elapsed = reducedMotion ? 1.8 : (now - startTime) / 1000;
        drawFrame(elapsed);

        if (reducedMotion) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    };

    rafId = requestAnimationFrame(tick);

    const controller = {
        setColors(nextHex1, nextHex2) {
            tgtC1 = hexToRgb255(nextHex1, tgtC1);
            tgtC2 = hexToRgb255(nextHex2, tgtC2);
            if (reducedMotion && !destroyed) {
                curC1 = [...tgtC1];
                curC2 = [...tgtC2];
                drawFrame(1.8);
            }
        },
        destroy() {
            destroyed = true;
            if (rafId) cancelAnimationFrame(rafId);
            ro?.disconnect();
            window.removeEventListener('resize', resize);
            if (interactive) {
                listenTarget.removeEventListener('pointermove', onPointerMove);
                listenTarget.removeEventListener('pointerleave', onPointerLeave);
            }
            canvas.remove();
        },
    };

    _effectInstances.set(container, controller);
    return controller;
}