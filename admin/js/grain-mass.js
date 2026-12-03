/* ====================================================================
   AVANGUARD PT v3.1 — GRAIN MASS ENGINE (WebGL1 Silk Particles + 2D Fallback)
   Zero dipendenze, due colori reattivi al tema, auto-pause su tab/nascosto
   ==================================================================== */

const _instances = new Map();

function hexToRgbNorm(hex, fallback = [0.95, 0.82, 0.38]) {
    if (typeof hex !== 'string') return fallback;
    const clean = hex.trim().replace('#', '');
    if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(clean)) return fallback;
    const full = clean.length === 3
        ? clean.split('').map(c => c + c).join('')
        : clean;
    const n = parseInt(full, 16);
    return [
        ((n >> 16) & 255) / 255,
        ((n >> 8) & 255) / 255,
        (n & 255) / 255,
    ];
}

const VERT_SRC = `
precision highp float;

attribute vec2 a_grid;
attribute vec3 a_rand;

uniform float u_time;
uniform float u_dpr;
uniform float u_intensity;
uniform vec2 u_mouse;
uniform vec2 u_aspect;

varying float v_colorMix;
varying float v_alpha;
varying float v_highlight;

void main() {
    float layer = a_rand.x;
    float r1 = a_rand.y;
    float r2 = a_rand.z;

    float t = u_time * 0.34;
    float u = a_grid.x;
    float v = a_grid.y;

    float phase = t + layer * 2.25;
    float swell1 = sin(u * 2.15 + phase + v * 0.95);
    float swell2 = cos(u * 1.40 - t * 0.74 + v * 2.15 + layer * 3.10);
    float ripple = sin((u * 3.55 - v * 2.45) + t * 0.58 + layer * 1.45) * 0.36;

    float fold = swell1 * 0.52 + swell2 * 0.34 + ripple * 0.24;

    float x = u
        + swell2 * 0.14
        + sin(v * 2.8 + t * 0.45 + layer * 1.8) * 0.06
        + (r1 - 0.5) * 0.055;

    float y = v * (0.44 + layer * 0.16)
        + fold * (0.31 + layer * 0.11)
        + (layer - 0.5) * 0.38
        + sin(u * 0.85 - t * 0.26) * 0.11
        + (r2 - 0.5) * 0.055;

    float angle = -0.19 + (layer - 0.5) * 0.09;
    float ca = cos(angle);
    float sa = sin(angle);
    vec2 pos = vec2(x * ca - y * sa, x * sa + y * ca);

    // Parallasse leggera col puntatore
    pos += u_mouse * (0.035 + layer * 0.055);
    pos.x *= u_aspect.x;
    pos.y *= u_aspect.y;

    gl_Position = vec4(pos, 0.0, 1.0);

    float crest = clamp(0.5 + fold * 0.68, 0.0, 1.0);
    float sizeBase = mix(1.15, 2.55, crest * (0.55 + 0.45 * r1));
    gl_PointSize = clamp(sizeBase * u_dpr, 1.0, 5.5);

    v_colorMix = clamp(mix(layer, crest, 0.62) + (r1 - 0.5) * 0.18, 0.0, 1.0);
    v_highlight = smoothstep(0.76, 1.0, crest) * (0.45 + 0.55 * r2);

    float edgeFade = smoothstep(1.36, 0.42, abs(u)) * smoothstep(1.05, 0.12, abs(v));
    float shimmer = 0.72 + 0.28 * sin(u_time * 1.65 + r1 * 28.0 + r2 * 21.0);
    v_alpha = edgeFade * (0.14 + 0.42 * crest) * shimmer * u_intensity;
}
`;

const FRAG_SRC = `
precision mediump float;

uniform vec3 u_color1;
uniform vec3 u_color2;

varying float v_colorMix;
varying float v_alpha;
varying float v_highlight;

void main() {
    vec2 d = gl_PointCoord - vec2(0.5);
    float dist = length(d);
    if (dist > 0.5) discard;

    float soft = smoothstep(0.5, 0.06, dist);
    vec3 col = mix(u_color2, u_color1, v_colorMix);
    col = mix(col, vec3(1.0), v_highlight * 0.26);

    gl_FragColor = vec4(col, soft * v_alpha);
}
`;

function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
    }
    return sh;
}

function createWebGlRenderer(canvas, particleCount) {
    const gl = canvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        powerPreference: 'low-power',
    });
    if (!gl) return null;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return null;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return null;
    }

    // Genera particelle distribuite su 6 veli di seta sovrapposti
    const layers = 6;
    const perLayer = Math.max(400, Math.floor(particleCount / layers));
    const total = perLayer * layers;
    const cols = Math.ceil(Math.sqrt(perLayer * 2.1));
    const rows = Math.ceil(perLayer / cols);

    const gridData = new Float32Array(total * 2);
    const randData = new Float32Array(total * 3);

    let idx = 0;
    for (let l = 0; l < layers; l++) {
        const layerNorm = layers > 1 ? l / (layers - 1) : 0.5;
        for (let i = 0; i < perLayer; i++) {
            const c = i % cols;
            const r = Math.floor(i / cols);
            const u = ((c + Math.random()) / cols) * 2.65 - 1.325;
            const rawV = ((r + Math.random()) / rows) * 2.0 - 1.0;
            // Concentra le particelle al centro del velo, sfumando ai bordi in pulviscolo
            const v = Math.sign(rawV) * Math.pow(Math.abs(rawV), 1.32);

            gridData[idx * 2] = u;
            gridData[idx * 2 + 1] = v;

            randData[idx * 3] = layerNorm;
            randData[idx * 3 + 1] = Math.random();
            randData[idx * 3 + 2] = Math.random();
            idx++;
        }
    }

    const gridBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
    gl.bufferData(gl.ARRAY_BUFFER, gridData, gl.STATIC_DRAW);

    const randBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, randBuf);
    gl.bufferData(gl.ARRAY_BUFFER, randData, gl.STATIC_DRAW);

    const locGrid = gl.getAttribLocation(prog, 'a_grid');
    const locRand = gl.getAttribLocation(prog, 'a_rand');

    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uDpr = gl.getUniformLocation(prog, 'u_dpr');
    const uIntensity = gl.getUniformLocation(prog, 'u_intensity');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');
    const uAspect = gl.getUniformLocation(prog, 'u_aspect');
    const uColor1 = gl.getUniformLocation(prog, 'u_color1');
    const uColor2 = gl.getUniformLocation(prog, 'u_color2');

    gl.useProgram(prog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.clearColor(0, 0, 0, 0);

    return {
        render(timeSec, dpr, w, h, mouseX, mouseY, c1, c2, intensity) {
            gl.viewport(0, 0, w, h);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.useProgram(prog);

            gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
            gl.enableVertexAttribArray(locGrid);
            gl.vertexAttribPointer(locGrid, 2, gl.FLOAT, false, 0, 0);

            gl.bindBuffer(gl.ARRAY_BUFFER, randBuf);
            gl.enableVertexAttribArray(locRand);
            gl.vertexAttribPointer(locRand, 3, gl.FLOAT, false, 0, 0);

            const ratio = w / Math.max(1, h);
            const ax = ratio < 1 ? 1.12 : 1.0;
            const ay = ratio < 1 ? 0.92 : 1.05;

            gl.uniform1f(uTime, timeSec);
            gl.uniform1f(uDpr, dpr);
            gl.uniform1f(uIntensity, intensity);
            gl.uniform2f(uMouse, mouseX, mouseY);
            gl.uniform2f(uAspect, ax, ay);
            gl.uniform3fv(uColor1, c1);
            gl.uniform3fv(uColor2, c2);

            gl.drawArrays(gl.POINTS, 0, total);
        },
        destroy() {
            gl.deleteBuffer(gridBuf);
            gl.deleteBuffer(randBuf);
            gl.deleteProgram(prog);
        },
    };
}

function createCanvas2dFallback(canvas, count) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const pts = Array.from({ length: Math.min(900, Math.floor(count / 12)) }, (_, i) => ({
        u: (Math.random() * 2.4) - 1.2,
        v: (Math.random() * 2.0) - 1.0,
        layer: (i % 5) / 4,
        r: Math.random(),
    }));

    return {
        render(timeSec, dpr, w, h, mouseX, mouseY, c1, c2, intensity) {
            ctx.clearRect(0, 0, w, h);
            ctx.globalCompositeOperation = 'lighter';
            const t = timeSec * 0.36;

            for (let i = 0; i < pts.length; i++) {
                const p = pts[i];
                const fold = Math.sin(p.u * 2.1 + t + p.layer * 2.2) * 0.5
                    + Math.cos(p.v * 2.0 - t * 0.7 + p.layer * 3.0) * 0.35;
                const nx = p.u + fold * 0.1 + mouseX * 0.04;
                const ny = p.v * 0.45 + fold * 0.28 + (p.layer - 0.5) * 0.32 + mouseY * 0.04;
                const px = (nx * 0.5 + 0.5) * w;
                const py = (ny * 0.5 + 0.5) * h;

                const mix = Math.max(0, Math.min(1, 0.5 + fold * 0.6));
                const r = Math.round((c2[0] + (c1[0] - c2[0]) * mix) * 255);
                const g = Math.round((c2[1] + (c1[1] - c2[1]) * mix) * 255);
                const b = Math.round((c2[2] + (c1[2] - c2[2]) * mix) * 255);
                const a = Math.min(0.65, (0.18 + 0.35 * mix) * intensity);

                ctx.fillStyle = `rgba(${r},${g},${b},${a.toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(px, py, (1.1 + mix * 1.1) * dpr, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalCompositeOperation = 'source-over';
        },
        destroy() {},
    };
}

export function unmountGrainMass(container) {
    if (!container) return;
    const inst = _instances.get(container);
    if (!inst) return;
    inst.destroy();
    _instances.delete(container);
}

export function mountGrainMass(container, {
    color1 = '#f5d061',
    color2 = '#9a5b13',
    density = 'normal',
    intensity = 0.95,
    interactive = true,
} = {}) {
    if (!container) return null;

    unmountGrainMass(container);

    const canvas = document.createElement('canvas');
    canvas.className = 'grain-mass-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.innerHTML = '';
    container.appendChild(canvas);

    const isMobile = window.innerWidth < 768;
    const particleCount = density === 'compact'
        ? (isMobile ? 6500 : 14000)
        : (isMobile ? 9500 : 22000);

    const renderer = createWebGlRenderer(canvas, particleCount)
        || createCanvas2dFallback(canvas, particleCount);

    if (!renderer) {
        canvas.remove();
        return null;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    let curC1 = hexToRgbNorm(color1);
    let curC2 = hexToRgbNorm(color2);
    let tgtC1 = [...curC1];
    let tgtC2 = [...curC2];

    let targetMx = 0;
    let targetMy = 0;
    let mx = 0;
    let my = 0;

    let width = 1;
    let height = 1;
    let dpr = 1;
    let rafId = null;
    let destroyed = false;
    let startTime = performance.now();

    const resize = () => {
        const rect = container.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = Math.max(1, Math.round(rect.width * dpr));
        height = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
    };

    const onPointerMove = (e) => {
        if (!interactive) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        targetMx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        targetMy = -((e.clientY - rect.top) / rect.height - 0.5) * 2;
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

    const tick = (now) => {
        if (destroyed) return;
        rafId = requestAnimationFrame(tick);

        if (document.hidden || container.offsetWidth === 0 || container.offsetHeight === 0) {
            return;
        }

        // Transizione fluida tra i colori del tema
        for (let i = 0; i < 3; i++) {
            curC1[i] += (tgtC1[i] - curC1[i]) * 0.08;
            curC2[i] += (tgtC2[i] - curC2[i]) * 0.08;
        }
        mx += (targetMx - mx) * 0.06;
        my += (targetMy - my) * 0.06;

        const elapsed = reducedMotion ? 1.8 : (now - startTime) / 1000;
        renderer.render(elapsed, dpr, width, height, mx, my, curC1, curC2, intensity);

        if (reducedMotion) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    };

    rafId = requestAnimationFrame(tick);

    const controller = {
        setColors(nextHex1, nextHex2) {
            tgtC1 = hexToRgbNorm(nextHex1, tgtC1);
            tgtC2 = hexToRgbNorm(nextHex2, tgtC2);
            if (reducedMotion && !destroyed) {
                curC1 = [...tgtC1];
                curC2 = [...tgtC2];
                renderer.render(1.8, dpr, width, height, 0, 0, curC1, curC2, intensity);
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
            renderer.destroy();
            canvas.remove();
        },
    };

    _instances.set(container, controller);
    return controller;
}

export function syncGrainMassTheme(color1, color2) {
    for (const inst of _instances.values()) {
        inst.setColors(color1, color2);
    }
}