// Part of RealityTracker Demo Analyser - Copyright (C) 2026 [KKCK] AlcatraZ.jpg
// Licensed under the GNU General Public License v3.0 (GPL-3.0), see LICENSE

"use strict";

// =============================================================================
// Project Reality 1.8 Unified 3D Visual Effects Engine (WebGL2)
// =============================================================================
// 1. Two-pass Sprite Array Renderer (`512x512x16` `TEXTURE_2D_ARRAY` with feathered
//    cell borders + shader radial edge mask -> ZERO square quad borders anywhere!).
// 2. Smooth Camera-Facing Volumetric Trail Ribbon Pass for LAT / HAT / AA / ATGM /
//    Rockets & Flares (dense crisp PR white behind the projectile, smooth fade at tail,
//    zero discrete square cards!).
// 3. Exact PR Live Vehicle & Helicopter Damage Stages + 3 Pre-Death Heli Explosions (10s apart).

var smoke3dRenderer;

const FX_LAYER_META = [
    { cols: 2, rows: 2, frames: 4  }, // 0  smoke_ground
    { cols: 8, rows: 8, frames: 64 }, // 1  dust_front
    { cols: 8, rows: 8, frames: 64 }, // 2  flames_hd
    { cols: 4, rows: 4, frames: 16 }, // 3  fireball
    { cols: 4, rows: 4, frames: 16 }, // 4  ground_exp
    { cols: 8, rows: 8, frames: 64 }, // 5  exp_cloud
    { cols: 8, rows: 8, frames: 64 }, // 6  big_artillery
    { cols: 6, rows: 6, frames: 36 }, // 7  arty_dirt
    { cols: 4, rows: 4, frames: 16 }, // 8  spark_blast
    { cols: 2, rows: 2, frames: 4  }, // 9  flick_spark (feathered round/streaked sparks)
    { cols: 4, rows: 4, frames: 8  }, // 10 debris_thin
    { cols: 4, rows: 4, frames: 16 }, // 11 smoke_trail
    { cols: 1, rows: 1, frames: 1  }, // 12 flare_star
    { cols: 4, rows: 4, frames: 16 }, // 13 tank_muzzle
    { cols: 4, rows: 4, frames: 16 }, // 14 weap_muzzle
    { cols: 1, rows: 1, frames: 1  }  // 15 shockwave (circular radial ring, 0 border alpha)
];

class Smoke3dRenderer extends Initializable {
    dataReady = true;
    initialized = false;

    program = null;
    vao = null;
    vbo = null;
    ibo = null;
    texArray = null;
    texReady = false;

    // Smooth camera-facing rocket/missile/flare trail ribbon pipeline
    trailProgram = null;
    trailVao = null;
    trailVbo = null;
    maxTrailVerts = 8192;
    // Per trail vertex: pos(3) + uvAge(3: side[-1..1], ageN[0..1], seed) + color(4) = 10 floats
    trailVertData = null;
    trailVertCount = 0;

    maxPuffs = 8192; // 8192 * 4 = 32768 verts (fits cleanly in Uint16 IBO!)
    // Per vertex: pos(3) + uvLayer(3) + localUv(2) + color(4) = 12 floats (48 bytes)
    vertData = null;
    alphaPuffs = [];
    addPuffs = [];
    vehParticles = [];
    _lastDemoSec = null;
    _terrainSampleCanvas = null;
    _terrainSampleData = null;
    _terrainSampleSrc = null;

    constructor() {
        super();
        this.dataReady = true;
        this.vertData = new Float32Array(this.maxPuffs * 4 * 12);
        this.trailVertData = new Float32Array(this.maxTrailVerts * 10);
    }

    getIsDataReady() {
        return true;
    }

    getDependencyList() {
        return [];
    }

    init() {
        if (this.initialized) return true;
        const gl = renderer3d ? renderer3d.gl : null;
        if (!gl) return false;

        const vsSource = `#version 300 es
            precision highp float;
            layout(location = 0) in vec3 aPos;
            layout(location = 1) in vec3 aUvLayer;
            layout(location = 2) in vec2 aLocalUv;
            layout(location = 3) in vec4 aColor;

            uniform mat4 uViewMatrix;
            uniform mat4 uProjectionMatrix;

            out vec3 vUvLayer;
            out vec2 vLocalUv;
            out vec4 vColor;
            out vec3 vWorldPos;

            void main(void) {
                vUvLayer = aUvLayer;
                vLocalUv = aLocalUv;
                vColor = aColor;
                vWorldPos = aPos;
                gl_Position = uProjectionMatrix * uViewMatrix * vec4(aPos, 1.0);
            }
        `;

        const fsSource = `#version 300 es
            precision highp float;
            precision highp sampler2DArray;

            in vec3 vUvLayer;
            in vec2 vLocalUv;
            in vec4 vColor;
            in vec3 vWorldPos;

            uniform sampler2DArray uTexArray;
            uniform sampler2D uSceneDepth;
            uniform int uHasSceneDepth;
            uniform vec2 uViewportSize;
            uniform vec3 uSunDir;
            uniform vec3 uFogColor;
            uniform int uUseFog;
            uniform vec3 uFogOrigin;
            uniform vec4 uFogRange;
            uniform float uFogAlphaFloor;
            uniform float u_camNear;
            uniform int uIsAdditive;

            out vec4 fragColor;

            float linearizeSceneDepth(float d) {
                float zNdc = d * 2.0 - 1.0;
                float zNear = max(0.01, u_camNear);
                return (2.0 * zNear * 20000.0) / (20000.0 + zNear - zNdc * (20000.0 - zNear));
            }

            void main(void) {
                // Hard mathematical guarantee: fade strictly to 0.0 before reaching ANY quad edge (r >= 0.96)!
                float rQuad = length(vLocalUv * 2.0 - 1.0);
                if (rQuad >= 0.98) discard;
                float edgeMask = 1.0 - smoothstep(0.64, 0.97, rQuad);

                float softFade = 1.0;
                if (uHasSceneDepth == 1) {
                    vec2 screenUv = gl_FragCoord.xy / max(vec2(1.0), uViewportSize);
                    float sceneD = texture(uSceneDepth, screenUv).r;
                    if (gl_FragCoord.z >= sceneD) discard;
                    float linScene = linearizeSceneDepth(sceneD);
                    float linFrag = linearizeSceneDepth(gl_FragCoord.z);
                    float softSpan = (uIsAdditive == 1) ? 0.32 : 0.58;
                    softFade = clamp((linScene - linFrag) / softSpan, 0.0, 1.0);
                    if (softFade <= 0.004) discard;
                }

                vec4 texel = texture(uTexArray, vUvLayer);
                float alpha = texel.a * vColor.a * softFade * edgeMask;
                if (alpha <= 0.006) discard;

                vec3 col;
                if (uIsAdditive == 1) {
                    col = texel.rgb * vColor.rgb;
                    if (uUseFog == 1) {
                        float d = length(vWorldPos - uFogOrigin);
                        vec2 fv = d * uFogRange.xy + uFogRange.zw;
                        float closeF = max(fv.y, uFogAlphaFloor);
                        float fx = max(fv.x, 0.0);
                        float fogVis = smoothstep(0.0, 1.0, closeF - fx * fx * fx);
                        if (fogVis <= 0.004) discard;
                        alpha *= fogVis;
                    }
                    fragColor = vec4(col, clamp(alpha, 0.0, 1.0));
                } else {
                    float sunY = clamp(uSunDir.y * 0.5 + 0.5, 0.30, 1.0);
                    float verticalShade = mix(0.84, 1.08, clamp(vLocalUv.y, 0.0, 1.0));
                    col = texel.rgb * vColor.rgb * verticalShade * mix(0.90, 1.05, sunY);

                    if (uUseFog == 1) {
                        float d = length(vWorldPos - uFogOrigin);
                        vec2 fv = d * uFogRange.xy + uFogRange.zw;
                        float closeF = max(fv.y, uFogAlphaFloor);
                        float fx = max(fv.x, 0.0);
                        float fogVis = smoothstep(0.0, 1.0, closeF - fx * fx * fx);
                        if (fogVis <= 0.004) discard;
                        col = mix(uFogColor, col, fogVis);
                        alpha *= smoothstep(0.0, 0.18, fogVis);
                    }
                    fragColor = vec4(col, clamp(alpha, 0.0, 0.98));
                }
            }
        `;

        const vs = renderer3d.loadShader(gl.VERTEX_SHADER, vsSource);
        const fs = renderer3d.loadShader(gl.FRAGMENT_SHADER, fsSource);
        if (!vs || !fs) return false;

        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            console.error("[Smoke3D] Program link failed:", gl.getProgramInfoLog(prog));
            return false;
        }
        this.program = prog;

        this.uViewMatrix = gl.getUniformLocation(prog, "uViewMatrix");
        this.uProjectionMatrix = gl.getUniformLocation(prog, "uProjectionMatrix");
        this.uTexArray = gl.getUniformLocation(prog, "uTexArray");
        this.uSceneDepth = gl.getUniformLocation(prog, "uSceneDepth");
        this.uHasSceneDepth = gl.getUniformLocation(prog, "uHasSceneDepth");
        this.uViewportSize = gl.getUniformLocation(prog, "uViewportSize");
        this.uSunDir = gl.getUniformLocation(prog, "uSunDir");
        this.uFogColor = gl.getUniformLocation(prog, "uFogColor");
        this.uUseFog = gl.getUniformLocation(prog, "uUseFog");
        this.uFogOrigin = gl.getUniformLocation(prog, "uFogOrigin");
        this.uFogRange = gl.getUniformLocation(prog, "uFogRange");
        this.uFogAlphaFloor = gl.getUniformLocation(prog, "uFogAlphaFloor");
        this.u_camNear = gl.getUniformLocation(prog, "u_camNear");
        this.uIsAdditive = gl.getUniformLocation(prog, "uIsAdditive");

        const indices = new Uint16Array(this.maxPuffs * 6);
        for (let i = 0; i < this.maxPuffs; i++) {
            const vi = i * 4;
            const ii = i * 6;
            indices[ii + 0] = vi + 0;
            indices[ii + 1] = vi + 1;
            indices[ii + 2] = vi + 2;
            indices[ii + 3] = vi + 0;
            indices[ii + 4] = vi + 2;
            indices[ii + 5] = vi + 3;
        }

        this.vao = gl.createVertexArray();
        gl.bindVertexArray(this.vao);

        this.vbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.vertData.byteLength, gl.DYNAMIC_DRAW);

        const stride = 12 * 4;
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 6 * 4);
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 8 * 4);

        this.ibo = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

        gl.bindVertexArray(null);

        this._initTrailRibbonProgram(gl);
        this._loadEffectsTextureArray(gl);
        this.initialized = true;
        return true;
    }

    _initTrailRibbonProgram(gl) {
        const tVs = `#version 300 es
            precision highp float;
            layout(location = 0) in vec3 aPos;
            layout(location = 1) in vec3 aSideAgeSeed; // x = side [-1..1], y = ageNorm [0..1], z = seed
            layout(location = 2) in vec4 aColor;

            uniform mat4 uViewMatrix;
            uniform mat4 uProjectionMatrix;

            out vec3 vSideAgeSeed;
            out vec4 vColor;
            out vec3 vWorldPos;

            void main(void) {
                vSideAgeSeed = aSideAgeSeed;
                vColor = aColor;
                vWorldPos = aPos;
                gl_Position = uProjectionMatrix * uViewMatrix * vec4(aPos, 1.0);
            }
        `;
        const tFs = `#version 300 es
            precision highp float;
            in vec3 vSideAgeSeed;
            in vec4 vColor;
            in vec3 vWorldPos;

            uniform sampler2D uSceneDepth;
            uniform int uHasSceneDepth;
            uniform vec2 uViewportSize;
            uniform float u_camNear;
            uniform vec3 uFogColor;
            uniform int uUseFog;
            uniform vec3 uFogOrigin;
            uniform vec4 uFogRange;
            uniform float uFogAlphaFloor;

            out vec4 fragColor;

            float linearizeSceneDepth(float d) {
                float zNdc = d * 2.0 - 1.0;
                float zNear = max(0.01, u_camNear);
                return (2.0 * zNear * 20000.0) / (20000.0 + zNear - zNdc * (20000.0 - zNear));
            }

            void main(void) {
                float side = vSideAgeSeed.x;
                float ageN = clamp(vSideAgeSeed.y, 0.0, 1.0);
                float seed = vSideAgeSeed.z;

                // Subtle organic turbulent edge wobble as exhaust expands downstream (zero squares!)
                float wave = sin(ageN * 38.0 + seed) * 0.08 + sin(ageN * 83.0 - seed * 1.7) * 0.05;
                float effSide = abs(side + wave * ageN);
                if (effSide >= 1.0) discard;

                // Smooth cylindrical smoke core: dense white center, zero hard border
                float radialProfile = pow(1.0 - effSide * effSide, 1.45);
                // Soft rounded nozzle start + dense body + smooth tail fade
                float headCap = smoothstep(0.0, 0.035, ageN);
                float tailFade = pow(1.0 - ageN, 1.55);

                float softFade = 1.0;
                if (uHasSceneDepth == 1) {
                    vec2 screenUv = gl_FragCoord.xy / max(vec2(1.0), uViewportSize);
                    float sceneD = texture(uSceneDepth, screenUv).r;
                    if (gl_FragCoord.z >= sceneD) discard;
                    float linScene = linearizeSceneDepth(sceneD);
                    float linFrag = linearizeSceneDepth(gl_FragCoord.z);
                    softFade = clamp((linScene - linFrag) / 0.40, 0.0, 1.0);
                    if (softFade <= 0.004) discard;
                }

                float alpha = vColor.a * radialProfile * headCap * tailFade * softFade;
                if (alpha <= 0.006) discard;

                // Slight core brightening near nozzle
                vec3 col = vColor.rgb * mix(1.04, 0.92, effSide * 0.6 + ageN * 0.4);
                if (uUseFog == 1) {
                    float d = length(vWorldPos - uFogOrigin);
                    vec2 fv = d * uFogRange.xy + uFogRange.zw;
                    float closeF = max(fv.y, uFogAlphaFloor);
                    float fx = max(fv.x, 0.0);
                    float fogVis = smoothstep(0.0, 1.0, closeF - fx * fx * fx);
                    if (fogVis <= 0.004) discard;
                    col = mix(uFogColor, col, fogVis);
                    alpha *= smoothstep(0.0, 0.18, fogVis);
                }

                fragColor = vec4(col, clamp(alpha, 0.0, 0.96));
            }
        `;
        const vs = renderer3d.loadShader(gl.VERTEX_SHADER, tVs);
        const fs = renderer3d.loadShader(gl.FRAGMENT_SHADER, tFs);
        if (!vs || !fs) return;
        const p = gl.createProgram();
        gl.attachShader(p, vs);
        gl.attachShader(p, fs);
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return;

        this.trailProgram = p;
        this.tuView = gl.getUniformLocation(p, "uViewMatrix");
        this.tuProj = gl.getUniformLocation(p, "uProjectionMatrix");
        this.tuSceneDepth = gl.getUniformLocation(p, "uSceneDepth");
        this.tuHasSceneDepth = gl.getUniformLocation(p, "uHasSceneDepth");
        this.tuViewportSize = gl.getUniformLocation(p, "uViewportSize");
        this.tuCamNear = gl.getUniformLocation(p, "u_camNear");
        this.tuFogColor = gl.getUniformLocation(p, "uFogColor");
        this.tuUseFog = gl.getUniformLocation(p, "uUseFog");
        this.tuFogOrigin = gl.getUniformLocation(p, "uFogOrigin");
        this.tuFogRange = gl.getUniformLocation(p, "uFogRange");
        this.tuFogAlphaFloor = gl.getUniformLocation(p, "uFogAlphaFloor");

        this.trailVao = gl.createVertexArray();
        gl.bindVertexArray(this.trailVao);
        this.trailVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.trailVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.trailVertData.byteLength, gl.DYNAMIC_DRAW);
        const tStride = 10 * 4;
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, tStride, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, tStride, 3 * 4);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 4, gl.FLOAT, false, tStride, 6 * 4);
        gl.bindVertexArray(null);
    }

    _loadEffectsTextureArray(gl) {
        const texArr = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, texArr);
        gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 16, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(16 * 4));
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        this.texArray = texArr;

        const sheetUrl = (typeof PR_EFFECTS_DB !== "undefined" && PR_EFFECTS_DB && PR_EFFECTS_DB.sheetUrl)
            ? `${PR_EFFECTS_DB.sheetUrl}?v=2.0_feathered`
            : "Textures/effects/pr_fx_sheets.webp?v=2.0_feathered";

        const img = new Image();
        img.onload = () => {
            if (!renderer3d || !renderer3d.gl) return;
            const g = renderer3d.gl;
            const tile = 512;
            const c = document.createElement("canvas");
            c.width = tile;
            c.height = tile;
            const ctx = c.getContext("2d", { willReadFrequently: true });

            g.bindTexture(g.TEXTURE_2D_ARRAY, texArr);
            g.texImage3D(g.TEXTURE_2D_ARRAY, 0, g.RGBA8, tile, tile, 16, 0, g.RGBA, g.UNSIGNED_BYTE, null);
            for (let lid = 0; lid < 16; lid++) {
                const gx = (lid % 4) * tile;
                const gy = Math.floor(lid / 4) * tile;
                ctx.clearRect(0, 0, tile, tile);
                ctx.drawImage(img, gx, gy, tile, tile, 0, 0, tile, tile);
                g.texSubImage3D(g.TEXTURE_2D_ARRAY, 0, 0, 0, lid, tile, tile, 1, g.RGBA, g.UNSIGNED_BYTE, c);
            }
            g.generateMipmap(g.TEXTURE_2D_ARRAY);
            g.texParameteri(g.TEXTURE_2D_ARRAY, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
            g.texParameteri(g.TEXTURE_2D_ARRAY, g.TEXTURE_MAG_FILTER, g.LINEAR);
            g.texParameteri(g.TEXTURE_2D_ARRAY, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
            g.texParameteri(g.TEXTURE_2D_ARRAY, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
            g.bindTexture(g.TEXTURE_2D_ARRAY, null);
            this.texReady = true;
            if (typeof requestUpdate === "function") requestUpdate();
        };
        img.onerror = () => {
            const fb = new Image();
            fb.onload = () => {
                if (!renderer3d || !renderer3d.gl) return;
                const g = renderer3d.gl;
                const c = document.createElement("canvas");
                c.width = 256; c.height = 256;
                const ctx = c.getContext("2d");
                ctx.drawImage(fb, 0, 0, 256, 256);
                g.bindTexture(g.TEXTURE_2D_ARRAY, texArr);
                g.texImage3D(g.TEXTURE_2D_ARRAY, 0, g.RGBA8, 256, 256, 16, 0, g.RGBA, g.UNSIGNED_BYTE, null);
                for (let lid = 0; lid < 16; lid++) {
                    g.texSubImage3D(g.TEXTURE_2D_ARRAY, 0, 0, 0, lid, 256, 256, 1, g.RGBA, g.UNSIGNED_BYTE, c);
                }
                g.generateMipmap(g.TEXTURE_2D_ARRAY);
                g.texParameteri(g.TEXTURE_2D_ARRAY, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
                g.texParameteri(g.TEXTURE_2D_ARRAY, g.TEXTURE_MAG_FILTER, g.LINEAR);
                g.bindTexture(g.TEXTURE_2D_ARRAY, null);
                this.texReady = true;
                if (typeof requestUpdate === "function") requestUpdate();
            };
            fb.src = "Textures/anim_smoke2ground2.webp";
        };
        img.src = sheetUrl;
    }

    _hash(seed) {
        const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
        return s - Math.floor(s);
    }

    _evalPrAlphaCurve(ageNorm) {
        if (ageNorm <= 0.0 || ageNorm >= 1.0) return 0.0;
        const fadeIn = Math.min(1.0, ageNorm / 0.14);
        const fadeOut = Math.pow(Math.max(0.0, 1.0 - Math.max(0.0, (ageNorm - 0.58) / 0.42)), 1.45);
        return fadeIn * fadeOut;
    }

    _pushAlpha(x, y, zGl, size, rot, layer, frame, r, g, b, a, mode = 0, axX = 0, axY = 1, axZ = 0, aspect = 1.0) {
        if (this.alphaPuffs.length + this.addPuffs.length >= this.maxPuffs) return;
        this.alphaPuffs.push({ x, y, z: zGl, size, rot, layer, frame, r, g, b, a, mode, axX, axY, axZ, aspect, distSq: 0 });
    }

    _pushAdd(x, y, zGl, size, rot, layer, frame, r, g, b, a, mode = 0, axX = 0, axY = 1, axZ = 0, aspect = 1.0) {
        if (this.alphaPuffs.length + this.addPuffs.length >= this.maxPuffs) return;
        this.addPuffs.push({ x, y, z: zGl, size, rot, layer, frame, r, g, b, a, mode, axX, axY, axZ, aspect, distSq: 0 });
    }

    _pushTrailQuad(x0, y0, z0Gl, side0X, side0Y, side0Z, age0, x1, y1, z1Gl, side1X, side1Y, side1Z, age1, seed, r, g, b, a) {
        if (this.trailVertCount + 6 > this.maxTrailVerts) return;
        const tv = this.trailVertData;
        let ptr = this.trailVertCount * 10;

        const writeV = (px, py, pz, sideVal, ageVal) => {
            tv[ptr++] = px; tv[ptr++] = py; tv[ptr++] = pz;
            tv[ptr++] = sideVal; tv[ptr++] = ageVal; tv[ptr++] = seed;
            tv[ptr++] = r; tv[ptr++] = g; tv[ptr++] = b; tv[ptr++] = a;
        };

        // Triangle 1: (0,-1), (0,+1), (1,+1)
        writeV(x0 - side0X, y0 - side0Y, z0Gl - side0Z, -1.0, age0);
        writeV(x0 + side0X, y0 + side0Y, z0Gl + side0Z,  1.0, age0);
        writeV(x1 + side1X, y1 + side1Y, z1Gl + side1Z,  1.0, age1);
        // Triangle 2: (0,-1), (1,+1), (1,-1)
        writeV(x0 - side0X, y0 - side0Y, z0Gl - side0Z, -1.0, age0);
        writeV(x1 + side1X, y1 + side1Y, z1Gl + side1Z,  1.0, age1);
        writeV(x1 - side1X, y1 - side1Y, z1Gl - side1Z, -1.0, age1);

        this.trailVertCount += 6;
    }

    _sampleTerrainSurface(worldX, worldZ, groundY) {
        if (typeof water3dRenderer !== "undefined" && water3dRenderer && water3dRenderer._hasActiveWater) {
            const sea = water3dRenderer._seaLevel || 0.0;
            if (groundY < sea + 0.18) {
                return { r: 0.90, g: 0.94, b: 0.98, density: 0.92, isWater: true, surfaceY: sea };
            }
        }
        const img = (typeof TerrainImage !== "undefined" && TerrainImage && TerrainImage.complete && TerrainImage.naturalWidth > 0)
            ? TerrainImage
            : ((typeof MapImage !== "undefined" && MapImage && MapImage.complete && MapImage.naturalWidth > 0) ? MapImage : null);
        if (img && this._terrainSampleSrc !== img) {
            try {
                const c = this._terrainSampleCanvas || document.createElement("canvas");
                c.width = 256;
                c.height = 256;
                const ctx = c.getContext("2d", { willReadFrequently: true });
                ctx.drawImage(img, 0, 0, 256, 256);
                this._terrainSampleData = ctx.getImageData(0, 0, 256, 256).data;
                this._terrainSampleCanvas = c;
                this._terrainSampleSrc = img;
            } catch (e) {
                this._terrainSampleData = null;
                this._terrainSampleSrc = img;
            }
        }
        if (this._terrainSampleData && typeof heightmap !== "undefined" && heightmap && heightmap.size > 0) {
            const half = heightmap.size * 0.5;
            const u = Math.max(0.0, Math.min(0.999, (worldX + half) / heightmap.size));
            const v = Math.max(0.0, Math.min(0.999, (half - worldZ) / heightmap.size));
            const px = (u * 255) | 0;
            const py = (v * 255) | 0;
            const idx = (py * 256 + px) * 4;
            const d = this._terrainSampleData;
            const tr = d[idx] / 255.0;
            const tg = d[idx + 1] / 255.0;
            const tb = d[idx + 2] / 255.0;
            const maxC = Math.max(tr, tg, tb);
            const minC = Math.min(tr, tg, tb);
            const sat = maxC - minC;
            const luma = tr * 0.299 + tg * 0.587 + tb * 0.114;

            if (luma > 0.72 && sat < 0.12) {
                return { r: 0.92, g: 0.94, b: 0.97, density: 0.88, isWater: false, surfaceY: groundY };
            }
            if (sat < 0.065 && luma < 0.56) {
                return { r: 0.66, g: 0.65, b: 0.63, density: 0.10, isWater: false, isConcrete: true, surfaceY: groundY };
            }
            if (tg > tr + 0.03 && tg > tb + 0.03) {
                return {
                    r: Math.min(0.82, tr * 0.52 + 0.44),
                    g: Math.min(0.72, tg * 0.44 + 0.36),
                    b: Math.min(0.56, tb * 0.38 + 0.24),
                    density: 0.92,
                    isWater: false,
                    isConcrete: false,
                    surfaceY: groundY
                };
            }
            return {
                r: Math.min(0.92, tr * 0.78 + 0.24),
                g: Math.min(0.84, tg * 0.75 + 0.21),
                b: Math.min(0.72, tb * 0.70 + 0.16),
                density: 1.0,
                isWater: false,
                isConcrete: false,
                surfaceY: groundY
            };
        }
        return { r: 0.78, g: 0.72, b: 0.62, density: 0.80, isWater: false, surfaceY: groundY };
    }

    _classifyGroundVehicleDust(v, mesh) {
        const n = ((v.name || v.templateName || "") + " " + (mesh && mesh.modelKey ? mesh.modelKey : "")).toLowerCase();
        if (/_shp_|boat|ship|rhib|pbr|lcm|lci|lsm|deployable|fob_|rallypoint|supply_crate|ammo_drop|fixed_|stationary|bipod|tripod|mortar|grapplinghook|parachute/.test(n)) {
            return null;
        }
        const w = (mesh && mesh.width > 0.5) ? mesh.width : 2.6;
        const len = (mesh && mesh.length > 0.5) ? mesh.length : 5.2;
        if (/_tnk_|_ifv_|tank|bmp|bradley|warrior|cv90|marder|shilka|tunguska|mtlb|m113|aavp|fv432|zbd|bmd|panther|tiger|sherman|t34|pz4|stug|churchill|cromwell/.test(n)) {
            return {
                maxSize: Math.min(Math.max(3.2, w * 1.12), 4.6),
                baseSize: Math.min(Math.max(1.35, w * 0.48), 2.1),
                ttlMin: 4.0, ttlMax: 5.8,
                emitRate: 22.0,
                alphaScale: 0.90,
                riseSpeed: 0.46,
                rearOffset: len * 0.40,
                trackSpreadZ: len * 0.24,
                trackHalfW: w * 0.40
            };
        }
        if (/_apc_|_trk_|truck|ural|kamaz|stryker|btr|lav|mrap|cougar|mastiff|brdm|fuchs|boxer|fennek|tpz|logi/.test(n)) {
            return {
                maxSize: Math.min(Math.max(2.3, w * 0.96), 3.3),
                baseSize: Math.min(Math.max(1.0, w * 0.40), 1.5),
                ttlMin: 2.5, ttlMax: 3.7,
                emitRate: 15.0,
                alphaScale: 0.80,
                riseSpeed: 0.36,
                rearOffset: len * 0.38,
                trackSpreadZ: len * 0.20,
                trackHalfW: w * 0.38
            };
        }
        return {
            maxSize: Math.min(Math.max(1.5, w * 0.82), 2.15),
            baseSize: Math.min(Math.max(1.0, w * 0.34), 1.05),
            ttlMin: 1.45, ttlMax: 2.25,
            emitRate: 11.0,
            alphaScale: 0.70,
            riseSpeed: 0.28,
            rearOffset: len * 0.36,
            trackSpreadZ: len * 0.16,
            trackHalfW: w * 0.36
        };
    }

    // =========================================================================
    // 1. Vehicle Dust Trails & Helicopter Rotor Downwash (+ Water Spray)
    // =========================================================================
    _updateAndEmitVehicleParticles(currentT) {
        if (typeof AllVehicles === "undefined" || !AllVehicles) return;

        let demoDt = 0.0;
        if (this._lastDemoSec == null || currentT < this._lastDemoSec - 0.5 || currentT - this._lastDemoSec > 3.0) {
            if (this._lastDemoSec != null && Math.abs(currentT - this._lastDemoSec) > 2.5) {
                this.vehParticles.length = 0;
            }
            demoDt = 0.0;
        } else {
            demoDt = Math.min(0.25, Math.max(0.0, currentT - this._lastDemoSec));
        }
        this._lastDemoSec = currentT;

        const parts = this.vehParticles;
        const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
        const entR = (typeof entities3dRenderer !== "undefined") ? entities3dRenderer : null;

        if (demoDt > 0.0) {
            for (const vId in AllVehicles) {
                const v = AllVehicles[vId];
                if (!v || v.isClimbingVehicle) continue;

                const vx = (v._smoothX != null && !isNaN(v._smoothX)) ? v._smoothX : ((typeof v.getX === "function") ? v.getX() : v.X);
                const vy = (v._smoothY != null && !isNaN(v._smoothY)) ? v._smoothY : ((typeof v.getY === "function") ? v.getY() : (v.Y || 0));
                const vz = (v._smoothZ != null && !isNaN(v._smoothZ)) ? v._smoothZ : ((typeof v.getZ === "function") ? v.getZ() : v.Z);
                if (vx == null || isNaN(vx) || vz == null || isNaN(vz)) continue;

                const meshKey = entR ? entR.getVehicleMeshKey(v) : null;
                const mesh = (entR && meshKey) ? entR.gpuMeshCache[meshKey] : null;
                const groundY = hasHm ? heightmap.getHeightFromCoords(vx, vz) : 0.0;
                const speed = (v._animSpeed != null && isFinite(v._animSpeed)) ? v._animSpeed : 0.0;
                const vNameLow = ((v.name || v.templateName || "") + " " + (meshKey || "")).toLowerCase();

                if (v.isFlyingVehicle) {
                    const isJet = vNameLow.includes("_jet_") || vNameLow.includes("_air_");
                    if (isJet) continue;
                    const surf = this._sampleTerrainSurface(vx, vz, groundY);
                    const agl = Math.max(0.0, vy - surf.surfaceY);
                    const hasCrew = !!(v.Passengers && (v.Passengers.size > 0 || v.Passengers.length > 0));
                    const rpm = (v._rotorRpm != null) ? v._rotorRpm : (agl > 0.5 || hasCrew ? 1.0 : 0.0);
                    if (agl < 28.0 && rpm > 0.25 && !surf.isConcrete && surf.density > 0.15) {
                        const altFactor = Math.pow(Math.max(0.0, Math.min(1.0, 1.0 - agl / 28.0)), 0.65);
                        const spdFactor = Math.max(0.28, Math.min(1.0, 1.0 - speed / 28.0));
                        const intensity = altFactor * spdFactor * rpm * surf.density;
                        const span = mesh ? Math.max(mesh.width || 11.0, mesh.length || 13.0) : 14.0;
                        const ringR = Math.max(5.5, Math.min(13.5, span * 0.56)) * (0.78 + 0.34 * (1.0 - altFactor));
                        const emitRate = (30.0 + 36.0 * intensity);
                        if (v._washEmitAcc == null) v._washEmitAcc = 2.0;
                        v._washEmitAcc += emitRate * demoDt;
                        while (v._washEmitAcc >= 1.0) {
                            v._washEmitAcc -= 1.0;
                            if (parts.length >= 2400) break;
                            const ang = Math.random() * Math.PI * 2.0;
                            const ca = Math.cos(ang), sa = Math.sin(ang);
                            const r0 = ringR * (0.38 + Math.random() * 0.30);
                            const outSpd = (5.2 + 6.4 * altFactor) * (0.82 + Math.random() * 0.36);
                            const pSize0 = Math.min(4.2, Math.max(1.8, span * 0.20));
                            const pSize1 = Math.min(8.2, pSize0 * (1.95 + 0.55 * altFactor));
                            parts.push({
                                x: vx + ca * r0,
                                y: surf.surfaceY + (surf.isWater ? 0.35 : 0.75) + Math.random() * 0.85,
                                z: vz + sa * r0,
                                vx: ca * outSpd,
                                vy: (surf.isWater ? 1.65 : 1.15) + Math.random() * 1.35 * altFactor,
                                vz: sa * outSpd,
                                drag: 1.35,
                                age: 0.0,
                                ttl: (surf.isWater ? 0.95 : 1.45) + Math.random() * 0.85,
                                s0: pSize0,
                                s1: pSize1,
                                r: surf.r, g: surf.g, b: surf.b,
                                aMax: Math.min(0.88, (surf.isWater ? 0.55 : 0.42) + 0.52 * intensity),
                                rot: Math.random() * Math.PI * 2.0,
                                rotSpd: (Math.random() - 0.5) * 1.4,
                                layer: 0,
                                frame: (Math.random() * 4) | 0
                            });
                        }
                    }
                } else {
                    if (speed < 2.0) continue;
                    const agl = Math.max(0.0, vy - groundY);
                    if (agl > 2.5) continue;
                    const cfg = this._classifyGroundVehicleDust(v, mesh);
                    if (!cfg) continue;
                    const surf = this._sampleTerrainSurface(vx, vz, groundY);
                    if (surf.density < 0.08) continue;

                    const spdNorm = Math.max(0.0, Math.min(1.0, (speed - 2.0) / 13.0));
                    const emitRate = cfg.emitRate * (0.45 + 0.55 * spdNorm);
                    if (v._dustEmitAcc == null) v._dustEmitAcc = 2.0;
                    v._dustEmitAcc += emitRate * demoDt;
                    const rotRad = ((v._smoothRot != null ? v._smoothRot : (v.rotation || 0)) * Math.PI) / 180.0;
                    const fwdX = Math.sin(rotRad), fwdZ = Math.cos(rotRad);
                    const rightX = fwdZ, rightZ = -fwdX;

                    while (v._dustEmitAcc >= 1.0) {
                        v._dustEmitAcc -= 1.0;
                        if (parts.length >= 2400) break;
                        const side = (Math.random() < 0.5) ? -1.0 : 1.0;
                        const lat = side * cfg.trackHalfW * (0.88 + Math.random() * 0.22);
                        const back = cfg.rearOffset + (Math.random() - 0.35) * (cfg.trackSpreadZ || 0.8);
                        const px = vx - fwdX * back + rightX * lat;
                        const pz = vz - fwdZ * back + rightZ * lat;
                        const ttl = cfg.ttlMin + Math.random() * (cfg.ttlMax - cfg.ttlMin);
                        const s0 = cfg.baseSize * (0.85 + Math.random() * 0.30);
                        const s1 = cfg.maxSize * (0.85 + 0.15 * spdNorm);
                        const riseSpd = (cfg.riseSpeed || 0.55) * (0.75 + Math.random() * 0.55);
                        parts.push({
                            x: px,
                            y: surf.surfaceY + s0 * 0.16,
                            z: pz,
                            vx: -fwdX * (0.8 + spdNorm * 1.6) + rightX * side * (0.35 + Math.random() * 0.50),
                            vy: riseSpd,
                            vz: -fwdZ * (0.8 + spdNorm * 1.6) + rightZ * side * (0.35 + Math.random() * 0.50),
                            drag: 1.15,
                            groundY: surf.surfaceY,
                            isGroundTrail: true,
                            age: 0.0,
                            ttl: ttl,
                            s0: s0,
                            s1: s1,
                            r: surf.r, g: surf.g, b: surf.b,
                            aMax: Math.min(0.92, cfg.alphaScale * (0.35 + 0.65 * spdNorm) * surf.density),
                            rot: Math.random() * Math.PI * 2.0,
                            rotSpd: (Math.random() - 0.5) * 0.8,
                            layer: 0,
                            frame: (Math.random() * 4) | 0
                        });
                    }
                }
            }

            for (let i = parts.length - 1; i >= 0; i--) {
                const pt = parts[i];
                pt.age += demoDt;
                if (pt.age >= pt.ttl) {
                    parts.splice(i, 1);
                    continue;
                }
                const damp = Math.exp(-pt.drag * demoDt);
                pt.vx *= damp;
                pt.vz *= damp;
                pt.vy *= Math.exp((pt.isGroundTrail ? -1.45 : -0.75) * demoDt);
                pt.x += pt.vx * demoDt;
                pt.y += pt.vy * demoDt;
                pt.z += pt.vz * demoDt;
                if (pt.isGroundTrail && pt.groundY != null) {
                    const curSize = pt.s0 + (pt.s1 - pt.s0) * Math.pow(pt.age / pt.ttl, 0.55);
                    const maxCenterY = pt.groundY + curSize * 0.42;
                    if (pt.y > maxCenterY) pt.y = maxCenterY;
                }
                pt.rot += pt.rotSpd * demoDt;
            }
        }

        for (const vId in AllVehicles) {
            const v = AllVehicles[vId];
            if (!v || !v.isFlyingVehicle || v.isJetVehicle || v.isClimbingVehicle) continue;
            const vx = (v._smoothX != null && !isNaN(v._smoothX)) ? v._smoothX : ((typeof v.getX === "function") ? v.getX() : v.X);
            const vy = (v._smoothY != null && !isNaN(v._smoothY)) ? v._smoothY : ((typeof v.getY === "function") ? v.getY() : (v.Y || 0));
            const vz = (v._smoothZ != null && !isNaN(v._smoothZ)) ? v._smoothZ : ((typeof v.getZ === "function") ? v.getZ() : v.Z);
            if (vx == null || isNaN(vx) || vz == null || isNaN(vz)) continue;
            const groundY = hasHm ? heightmap.getHeightFromCoords(vx, vz) : 0.0;
            const surf = this._sampleTerrainSurface(vx, vz, groundY);
            if (!surf.isWater) continue;
            const agl = Math.max(0.0, vy - surf.surfaceY);
            if (agl < 24.0) {
                const uRing = (currentT * 0.9 + (v.id % 7) * 0.31) % 1.0;
                const rSize = 8.0 + uRing * 16.0;
                const rAlpha = Math.sin(uRing * Math.PI) * Math.max(0.0, 1.0 - agl / 24.0) * 0.42;
                if (rAlpha > 0.015) {
                    this._pushAdd(vx, surf.surfaceY + 0.14, -vz, rSize, currentT * 0.3, 15, 0, 0.75, 0.88, 1.0, rAlpha, 2);
                }
            }
        }

        for (let i = 0; i < parts.length; i++) {
            const pt = parts[i];
            const ageN = pt.age / pt.ttl;
            const fadeIn = Math.min(1.0, ageN / 0.15);
            const fadeOut = Math.pow(Math.max(0.0, 1.0 - ageN), 1.35);
            const alpha = pt.aMax * fadeIn * fadeOut;
            if (alpha <= 0.015) continue;
            const size = pt.s0 + (pt.s1 - pt.s0) * Math.pow(ageN, 0.55);
            this._pushAlpha(pt.x, pt.y, -pt.z, size, pt.rot, pt.layer || 0, pt.frame, pt.r, pt.g, pt.b, alpha);
        }
    }

    // Helper: lookup next future destroyTime for a live helicopter (to trigger the 2 pre-death explosions at -20s & -10s!)
    _findNextHeliDestroyTime(vehId, currentT) {
        if (typeof VehicleWreckEvents === "undefined" || !VehicleWreckEvents || VehicleWreckEvents.length === 0) return null;
        for (let i = 0; i < VehicleWreckEvents.length; i++) {
            const ev = VehicleWreckEvents[i];
            if (ev.id === vehId && ev.destroyTime >= currentT && ev.destroyTime - currentT <= 25.0) {
                return ev.destroyTime;
            }
        }
        return null;
    }

    // =========================================================================
    // 2. Live Vehicle & Helicopter Damage States (Exact PR Gameplay Progression!)
    //
    //    A. Land / Sea Vehicles:
    //       - 48% < HP <= 72% (Medio danado): Light white smoke ONLY (no sparks).
    //       - 26% < HP <= 48% (Muy danado): YELLOW SPARKS ONLY (NO SMOKE!).
    //       - 11% < HP <= 26% (A punto de llamas): GREY/BLACK SMOKE + GREY SPARKS (no flames).
    //       -  0% < HP <= 11% (En llamas, pierde vida hasta explotar): Heavy black smoke + live fire + sparks.
    //
    //    B. Helicopters (< 50% HP begins slow bleed-down):
    //       - 37% < HP <= 50%: Light white smoke.
    //       - 24% < HP <= 37%: Darker grey/black smoke.
    //       - 12% < HP <= 24%: White smoke mixed with yellow & red hot puffs.
    //       -  0% < HP <= 12%: Live fire + red smoke + 3 explosions 10s apart (-20s, -10s, 0s=death!).
    // =========================================================================
    _emitLiveVehicleDamage(currentT) {
        if (typeof AllVehicles === "undefined" || !AllVehicles) return;
        const wdb = (typeof VEHICLE_WRECKS_DB !== "undefined" && VEHICLE_WRECKS_DB) ? VEHICLE_WRECKS_DB : null;
        const entR = (typeof entities3dRenderer !== "undefined") ? entities3dRenderer : null;

        for (const vId in AllVehicles) {
            const v = AllVehicles[vId];
            if (!v || v.isClimbingVehicle || v.isUAVVehicle || v.ns_isStationaryWeapon) continue;
            const maxHp = (v.maxHealth && v.maxHealth > 0) ? v.maxHealth : 0;
            if (maxHp <= 0 || v.health == null || v.health <= 0) continue;

            const vLow = String(v.name || "").toLowerCase();
            if (vLow.includes("deployable_") || vLow.includes("rallypoint") || vLow.includes("crate") || vLow.includes("ammo_") || vLow.includes("fob") || vLow.includes("bunker") || vLow.includes("mortar")) {
                continue;
            }

            const hpRatio = v.health / maxHp;
            const isJet = !!v.isJetVehicle;
            const isHeli = !!(v.isFlyingVehicle && !isJet);
            const startThresh = isJet ? 0.85 : (isHeli ? 0.50 : 0.72);
            if (hpRatio > startThresh) continue;

            let vx = (v._smoothX != null && !isNaN(v._smoothX)) ? v._smoothX : ((typeof v.getX === "function") ? v.getX() : v.X);
            let vy = (v._smoothY != null && !isNaN(v._smoothY)) ? v._smoothY : ((typeof v.getY === "function") ? v.getY() : (v.Y || 0));
            let vz = (v._smoothZ != null && !isNaN(v._smoothZ)) ? v._smoothZ : ((typeof v.getZ === "function") ? v.getZ() : v.Z);
            if (vx == null || isNaN(vx) || vz == null || isNaN(vz)) continue;

            let vehKey = vLow;
            if (entR && typeof entR.getVehicleMeshKey === "function") {
                const mk = entR.getVehicleMeshKey(v);
                if (mk && mk.startsWith("vehicle_")) vehKey = mk.slice(8).toLowerCase();
            }
            const spec = (wdb && (wdb[vehKey] || wdb[vLow])) || null;
            const dmgLocal = (spec && Array.isArray(spec.dmg)) ? spec.dmg : [0.0, 1.1, 0.0];

            let ex = vx, ey = vy + 1.1, ez = vz;
            if (v._poseCache && v._poseCache.modelMatrix) {
                const m = v._poseCache.modelMatrix;
                const lx = dmgLocal[0], ly = Math.max(0.35, dmgLocal[1]), lz = dmgLocal[2];
                ex = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
                ey = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
                ez = -(m[2] * lx + m[6] * ly + m[10] * lz + m[14]);
            } else {
                const rad = ((v._smoothRot != null ? v._smoothRot : (v.rotation || 0)) * Math.PI) / 180.0;
                const c = Math.cos(rad), s = Math.sin(rad);
                ex = vx + dmgLocal[0] * c + (-dmgLocal[2]) * s;
                ey = vy + Math.max(0.35, dmgLocal[1]);
                ez = vz - dmgLocal[0] * s + (-dmgLocal[2]) * c;
            }

            const seedBase = v.id * 13.73 + 5.1;
            const vvx = Number.isFinite(v._vx) ? v._vx : 0.0;
            const vvz = Number.isFinite(v._vz) ? v._vz : 0.0;

            // =================================================================
            // BRANCH 1: HELICOPTER (< 50% HP Bleed-Down + 3 Explosions 10s Apart)
            // =================================================================
            if (isHeli) {
                // Stage 1: 37%..50% -> Light white smoke
                // Stage 2: 24%..37% -> Darker grey/black smoke
                // Stage 3: 12%..24% -> White + Yellow/Red smoke
                // Stage 4:  0%..12% (or final 20s before death) -> Fire + Red smoke + 3 explosions (-20s, -10s, 0s=death)
                const tDestroy = this._findNextHeliDestroyTime(v.id, currentT);
                const inFinal20s = (tDestroy !== null && (tDestroy - currentT) <= 20.4);
                const hStage = (hpRatio <= 0.12 || inFinal20s) ? 4 : ((hpRatio > 0.37) ? 1 : ((hpRatio > 0.24) ? 2 : 3));
                const smkStep = (hStage >= 3) ? 0.15 : 0.24;
                const smkTtl = (hStage >= 3) ? 3.6 : 2.9;
                const kStart = Math.max(0, Math.floor((currentT - smkTtl - 0.4) / smkStep));
                const kEnd = Math.floor(currentT / smkStep);

                for (let k = kStart; k <= kEnd; k++) {
                    const age = currentT - k * smkStep;
                    const h1 = this._hash(seedBase + k * 7.13);
                    const h2 = this._hash(seedBase + k * 17.31);
                    const ttl = smkTtl * (0.82 + 0.36 * h1);
                    if (age < 0 || age >= ttl) continue;
                    const ageN = age / ttl;

                    const trailBack = Math.min(1.6, age * 0.35);
                    const ang = h2 * Math.PI * 2.0;
                    const spread = 0.20 + 1.55 * Math.pow(ageN, 0.80);
                    const px = ex - vvx * trailBack * 0.32 + Math.cos(ang) * spread + age * 0.35;
                    const pz = ez - vvz * trailBack * 0.32 + Math.sin(ang) * spread + age * 0.20;
                    const py = ey + 0.15 + age * 1.65;
                    const size = 0.95 + (hStage >= 3 ? 3.9 : 3.0) * Math.pow(ageN, 0.58);
                    const fadeIn = Math.min(1.0, ageN / 0.12);
                    const fadeOut = Math.pow(Math.max(0.0, 1.0 - ageN), 1.30);

                    let sr, sg, sb, sa;
                    if (hStage === 1) {
                        // 1) Light white smoke
                        const sh = 0.95 - 0.12 * ageN;
                        sr = sh; sg = sh; sb = Math.min(1.0, sh + 0.02);
                        sa = fadeIn * fadeOut * 0.50;
                    } else if (hStage === 2) {
                        // 2) Darker grey/charcoal smoke
                        const sh = 0.18 + 0.14 * ageN;
                        sr = sh; sg = sh * 0.98; sb = sh * 0.95;
                        sa = fadeIn * fadeOut * 0.78;
                    } else if (hStage === 3) {
                        // 3) White smoke mixed with yellow & red puffs!
                        const mode = k % 3;
                        if (mode === 0) {
                            sr = 0.94; sg = 0.93; sb = 0.90;
                        } else if (mode === 1) {
                            sr = 0.98; sg = 0.78 - 0.25 * ageN; sb = 0.18;
                        } else {
                            sr = 0.90; sg = 0.24 + 0.10 * ageN; sb = 0.14;
                        }
                        sa = fadeIn * fadeOut * 0.80;
                    } else {
                        // 4) Critical red smoke + dark soot right before exploding!
                        sr = 0.78 - 0.30 * ageN;
                        sg = 0.15 + 0.05 * ageN;
                        sb = 0.11;
                        sa = fadeIn * fadeOut * 0.86;
                    }

                    if (sa > 0.015) {
                        const f64 = Math.min(63, Math.floor(ageN * 58 + (k & 3)));
                        this._pushAlpha(px, py, -pz, size, h1 * 6.28 + age * 0.22, 1, f64, sr, sg, sb, sa);
                    }
                }

                // Stage 3 & 4: Turbine fire / hot glow (mild flashes in Stage 3, full flames in Stage 4)
                if (hStage >= 3) {
                    const fStep = (hStage === 4) ? 0.09 : 0.20;
                    const fTtl = (hStage === 4) ? 0.62 : 0.36;
                    const fStart = Math.max(0, Math.floor((currentT - fTtl - 0.1) / fStep));
                    const fEnd = Math.floor(currentT / fStep);
                    for (let k = fStart; k <= fEnd; k++) {
                        const age = currentT - k * fStep;
                        if (age < 0 || age >= fTtl) continue;
                        const ageN = age / fTtl;
                        const h1 = this._hash(seedBase + k * 23.3 + 509);
                        const ang = h1 * 6.28;
                        const px = ex + Math.cos(ang) * 0.25;
                        const pz = ez + Math.sin(ang) * 0.25;
                        const py = ey + 0.15 + age * 1.8;
                        const sz = (hStage === 4 ? 2.15 : 1.25) * (0.85 + 0.35 * Math.sin(ageN * Math.PI));
                        const al = Math.sin(ageN * Math.PI) * (hStage === 4 ? 0.92 : 0.65);
                        const f64 = Math.min(63, Math.floor(ageN * 48 + (k * 7) % 16));
                        this._pushAdd(px, py, -pz, sz, (h1 - 0.5) * 0.6, 2, f64, 1.75, 0.95 - 0.60 * ageN, 0.20 * (1.0 - ageN), al);
                    }
                }

                // 3 Pre-Death Explosions separated by 10s:
                //   - Explosion 1 at `tDestroy - 20.0s`
                //   - Explosion 2 at `tDestroy - 10.0s`
                //   - Explosion 3 at `tDestroy` (handled automatically when vehicle dies & turns to wreck!)
                if (tDestroy !== null) {
                    for (let eIdx = 0; eIdx < 2; eIdx++) {
                        const tBurst = tDestroy - (eIdx === 0 ? 20.0 : 10.0);
                        const eAge = currentT - tBurst;
                        if (eAge >= 0.0 && eAge < 2.2) {
                            this._emitSingleExplosion(ex, ey, ez, eAge, 2, seedBase + (eIdx + 1) * 91.3);
                        }
                    }
                }
                continue;
            }

            // =================================================================
            // BRANCH 2: JETS
            // =================================================================
            if (isJet) {
                const isFire = hpRatio <= 0.65;
                const jStep = isFire ? 0.14 : 0.22;
                const jTtl = 2.2;
                const kStart = Math.max(0, Math.floor((currentT - jTtl - 0.3) / jStep));
                const kEnd = Math.floor(currentT / jStep);
                for (let k = kStart; k <= kEnd; k++) {
                    const age = currentT - k * jStep;
                    const h1 = this._hash(seedBase + k * 9.7);
                    const ttl = jTtl * (0.85 + 0.30 * h1);
                    if (age < 0 || age >= ttl) continue;
                    const ageN = age / ttl;
                    const px = ex - vvx * Math.min(1.5, age * 0.30);
                    const pz = ez - vvz * Math.min(1.5, age * 0.30);
                    const py = ey + age * 0.65;
                    const sz = 0.9 + 3.2 * Math.pow(ageN, 0.55);
                    const al = Math.min(1.0, ageN / 0.10) * Math.pow(1.0 - ageN, 1.35) * (isFire ? 0.80 : 0.52);
                    const sh = isFire ? (0.16 + 0.12 * ageN) : (0.90 - 0.10 * ageN);
                    this._pushAlpha(px, py, -pz, sz, h1 * 6.28, 1, Math.min(63, Math.floor(ageN * 58)), sh, sh, sh, al);
                }
                if (isFire) {
                    this._pushAdd(ex, ey, -ez, 2.0, currentT * 4.0, 2, Math.floor(currentT * 36) & 63, 1.75, 0.95, 0.25, 0.90);
                }
                continue;
            }

            // =================================================================
            // BRANCH 3: LAND & SEA VEHICLES (4 Distinct PR Stages!)
            //   Stage 1 (48% < HP <= 72%): Light white smoke ONLY
            //   Stage 2 (26% < HP <= 48%): YELLOW SPARKS ONLY (ZERO SMOKE!)
            //   Stage 3 (11% < HP <= 26%): GREY/BLACK SMOKE + GREY SPARKS
            //   Stage 4 ( 0% < HP <= 11%): HEAVY BLACK SMOKE + FLAMES + SPARKS
            // =================================================================
            const lStage = (hpRatio > 0.48) ? 1 : ((hpRatio > 0.26) ? 2 : ((hpRatio > 0.11) ? 3 : 4));

            // ---- Smoke Plume (Stages 1, 3, and 4 ONLY — Stage 2 has ZERO smoke!) ----
            if (lStage !== 2) {
                const smkStep = (lStage === 4) ? 0.16 : ((lStage === 3) ? 0.22 : 0.32);
                const smkTtl = (lStage === 4) ? 3.8 : ((lStage === 3) ? 3.4 : 2.8);
                const kStart = Math.max(0, Math.floor((currentT - smkTtl - 0.5) / smkStep));
                const kEnd = Math.floor(currentT / smkStep);

                for (let k = kStart; k <= kEnd; k++) {
                    const age = currentT - k * smkStep;
                    const h1 = this._hash(seedBase + k * 7.13);
                    const h2 = this._hash(seedBase + k * 17.31);
                    const ttl = smkTtl * (0.82 + 0.36 * h1);
                    if (age < 0 || age >= ttl) continue;
                    const ageN = age / ttl;

                    const trailBack = Math.min(1.2, age * 0.30);
                    const driftAng = h2 * Math.PI * 2.0;
                    const spread = 0.14 + (lStage === 4 ? 1.50 : (lStage === 3 ? 1.15 : 0.85)) * Math.pow(ageN, 0.80);
                    const px = ex - vvx * trailBack * 0.28 + Math.cos(driftAng) * spread + age * 0.32;
                    const pz = ez - vvz * trailBack * 0.28 + Math.sin(driftAng) * spread + age * 0.18;
                    const riseRate = (lStage === 4) ? 2.15 : ((lStage === 3) ? 1.85 : 1.45);
                    const py = ey + 0.15 + age * riseRate;

                    const s0 = (lStage === 4) ? 1.05 : 0.78;
                    const s1 = (lStage === 4) ? 4.20 : ((lStage === 3) ? 3.45 : 2.55);
                    const size = s0 + (s1 - s0) * Math.pow(ageN, 0.58);
                    const fadeIn = Math.min(1.0, ageN / 0.12);
                    const fadeOut = Math.pow(Math.max(0.0, 1.0 - ageN), 1.30);

                    let sr, sg, sb, sa;
                    if (lStage === 1) {
                        // Stage 1: Light white smoke
                        const sh = 0.95 - 0.12 * ageN;
                        sr = sh; sg = sh; sb = Math.min(1.0, sh + 0.02);
                        sa = fadeIn * fadeOut * 0.46;
                    } else if (lStage === 3) {
                        // Stage 3: Grey-black smoke
                        const sh = 0.16 + 0.16 * ageN;
                        sr = sh; sg = sh * 0.98; sb = sh * 0.96;
                        sa = fadeIn * fadeOut * 0.78;
                    } else {
                        // Stage 4: Heavy black smoke
                        const sh = 0.07 + 0.09 * ageN;
                        sr = sh; sg = sh * 0.96; sb = sh * 0.93;
                        sa = fadeIn * fadeOut * 0.88;
                    }

                    if (sa > 0.015) {
                        const frame64 = Math.min(63, Math.floor(ageN * 60 + (k & 3)));
                        this._pushAlpha(px, py, -pz, size, h1 * 6.28 + age * 0.24, 1, frame64, sr, sg, sb, sa);
                    }
                }
            }

            // ---- Stage 2 (YELLOW SPARKS ONLY, NO SMOKE) & Stage 4 (Critical Fire Sparks) ----
            if (lStage === 2 || lStage === 4) {
                const spkStep = (lStage === 2) ? 0.042 : 0.048;
                const spkWindow = 1.05;
                const sStart = Math.max(0, Math.floor((currentT - spkWindow) / spkStep));
                const sEnd = Math.floor(currentT / spkStep);
                for (let k = sStart; k <= sEnd; k++) {
                    const burstGate = this._hash(seedBase + Math.floor(k / 6) * 31.7);
                    if (lStage === 2 && burstGate < 0.22) continue;

                    const age = currentT - k * spkStep;
                    const h1 = this._hash(seedBase + k * 13.1 + 19);
                    const h2 = this._hash(seedBase + k * 29.7 + 41);
                    const h3 = this._hash(seedBase + k * 43.3 + 73);
                    const ttl = 0.36 + 0.58 * h1;
                    if (age < 0 || age >= ttl) continue;
                    const ageN = age / ttl;

                    const ang = h2 * Math.PI * 2.0;
                    const spdH = 1.8 + 4.5 * h3;
                    const vy0 = 3.2 + 4.8 * h1;
                    const px = ex + Math.cos(ang) * spdH * age;
                    const pz = ez + Math.sin(ang) * spdH * age;
                    const py = ey + 0.14 + vy0 * age - 0.5 * 11.8 * age * age;
                    if (py < vy - 0.05) continue;

                    const spkAlpha = Math.pow(1.0 - ageN, 1.20) * 0.96;
                    const spkSize = (0.22 + 0.24 * h3) * (1.0 - 0.38 * ageN);
                    // Pure bright yellow sparks (`color 2.0, 1.75, 0.22`)
                    const r = 2.05 - 0.45 * ageN;
                    const g = (lStage === 2 ? 1.82 : 1.48) * (1.0 - 0.45 * ageN);
                    const b = 0.24 * (1.0 - ageN);
                    this._pushAdd(px, py, -pz, spkSize, ang + age * 6.0, 9, k & 3, r, g, b, spkAlpha);
                }
            }

            // ---- Stage 3: GREY SPARKS accompanying Grey/Black Smoke! ----
            if (lStage === 3) {
                const gStep = 0.052;
                const gWin = 1.25;
                const gStart = Math.max(0, Math.floor((currentT - gWin) / gStep));
                const gEnd = Math.floor(currentT / gStep);
                for (let k = gStart; k <= gEnd; k++) {
                    const age = currentT - k * gStep;
                    const h1 = this._hash(seedBase + k * 19.9 + 111);
                    const h2 = this._hash(seedBase + k * 37.1 + 223);
                    const h3 = this._hash(seedBase + k * 53.7 + 337);
                    const ttl = 0.48 + 0.68 * h1;
                    if (age < 0 || age >= ttl) continue;
                    const ageN = age / ttl;

                    const ang = h2 * Math.PI * 2.0;
                    const spdH = 1.6 + 4.2 * h3;
                    const vy0 = 3.4 + 4.8 * h1;
                    const px = ex + Math.cos(ang) * spdH * age;
                    const pz = ez + Math.sin(ang) * spdH * age;
                    const py = ey + 0.16 + vy0 * age - 0.5 * 10.8 * age * age;
                    if (py < vy) continue;

                    const gAlpha = Math.pow(1.0 - ageN, 1.15) * 0.94;
                    const gSize = 0.24 + 0.24 * h3;
                    const gShade = 0.52 - 0.24 * ageN; // Crisp visible ash/metallic grey sparks!
                    const useDebris = (k % 3 === 0);
                    this._pushAlpha(
                        px, py, -pz, gSize,
                        ang + age * 7.5,
                        useDebris ? 10 : 9,
                        useDebris ? (k & 7) : (k & 3),
                        gShade, gShade, gShade * 1.03, gAlpha
                    );
                }
            }

            // ---- Stage 4: Live Engine Flames (`<= 11%` HP, bleeding down to explosion!) ----
            if (lStage === 4) {
                const fStep = 0.10;
                const fTtl = 0.60;
                const fStart = Math.max(0, Math.floor((currentT - fTtl - 0.1) / fStep));
                const fEnd = Math.floor(currentT / fStep);
                for (let k = fStart; k <= fEnd; k++) {
                    const age = currentT - k * fStep;
                    if (age < 0 || age >= fTtl) continue;
                    const ageN = age / fTtl;
                    const h1 = this._hash(seedBase + k * 23.3 + 509);
                    const ang = h1 * 6.28;
                    const px = ex + Math.cos(ang) * 0.22;
                    const pz = ez + Math.sin(ang) * 0.22;
                    const py = ey + 0.18 + age * 1.95;
                    const size = 1.65 * (0.85 + 0.35 * Math.sin(ageN * Math.PI));
                    const alpha = Math.sin(ageN * Math.PI) * 0.90;
                    const frame64 = Math.min(63, Math.floor(ageN * 48 + (k * 7) % 16));
                    this._pushAdd(px, py, -pz, size, (h1 - 0.5) * 0.6, 2, frame64, 1.65, 0.98 - 0.56 * ageN, 0.24 * (1.0 - ageN), alpha);
                }
            }
        }
    }

    // =========================================================================
    // 3. Destroyed Vehicle Wrecks
    // =========================================================================
    _emitWreckFireAndSmoke(currentT) {
        if (typeof window.getActiveVehicleWrecks !== "function") return;
        const wrecks = window.getActiveVehicleWrecks(currentT, true);
        if (!wrecks || wrecks.length === 0) return;

        for (let i = 0; i < wrecks.length; i++) {
            const w = wrecks[i];
            const seedBase = (w.seed & 0xFFFF) * 0.0137 + w.id * 7.31;

            const rad = (w.rotDeg || 0) * Math.PI / 180.0;
            const c = Math.cos(rad), s = Math.sin(rad);
            const fp = w.firePos || [0, 0.9, 0];
            const fx = w.x + fp[0] * c + (-fp[2]) * s;
            const fy = w.y + Math.max(0.5, fp[1]);
            const fz = w.z - fp[0] * s + (-fp[2]) * c;

            if (w.elapsed >= 0.0 && w.elapsed < 3.2) {
                this._emitSingleExplosion(w.x, w.y, w.z, w.elapsed, 3, seedBase + 1.1);
            }

            if (w.destroyed && w.secExpElapsed >= 0.0 && w.secExpElapsed < 3.2) {
                this._emitSingleExplosion(w.x, w.y, w.z, w.secExpElapsed, 3, seedBase + 77.7);
                continue;
            }

            if (w.destroyed) continue;

            if (w.hasSmoke) {
                const smkStep = 0.42;
                const ttlBase = 7.8;
                const startK = Math.max(0, Math.floor((w.elapsed - ttlBase - 1.5) / smkStep));
                const endK = Math.floor(w.elapsed / smkStep);
                for (let k = startK; k <= endK; k++) {
                    const age = w.elapsed - k * smkStep;
                    const h1 = this._hash(seedBase + k * 5.3);
                    const ttl = ttlBase + h1 * 2.4;
                    if (age < 0 || age >= ttl) continue;
                    const ageN = age / ttl;
                    const driftAng = this._hash(seedBase + k * 11.7) * Math.PI * 2.0;
                    const spread = (0.30 + 2.5 * Math.pow(ageN, 0.85));
                    const px = fx + Math.cos(driftAng) * spread + age * 0.48;
                    const pz = fz + Math.sin(driftAng) * spread + age * 0.26;
                    const py = fy + 0.55 + age * 2.40;
                    const size = 1.8 + 5.6 * Math.pow(ageN, 0.62);
                    const fadeIn = Math.min(1.0, ageN / 0.12);
                    const fadeOut = Math.pow(Math.max(0.0, 1.0 - ageN), 1.35);
                    const alpha = fadeIn * fadeOut * (w.hpRatio <= 0.55 ? 0.84 : 0.68);
                    if (alpha > 0.018) {
                        const shade = 0.08 + 0.09 * ageN;
                        const frame64 = Math.min(63, Math.floor(ageN * 58 + (k & 3)));
                        this._pushAlpha(px, py, -pz, size, h1 * Math.PI * 2.0 + age * 0.18, 1, frame64, shade, shade * 0.96, shade * 0.92, alpha);
                    }
                }
            }

            if (w.hasFire && w.hpRatio <= 0.60) {
                const intense = (w.hpRatio <= 0.45);
                const fireStep = intense ? 0.10 : 0.16;
                const fTtl = intense ? 0.85 : 0.65;
                const startK = Math.max(0, Math.floor((w.elapsed - fTtl - 0.15) / fireStep));
                const endK = Math.floor(w.elapsed / fireStep);
                for (let k = startK; k <= endK; k++) {
                    const age = w.elapsed - k * fireStep;
                    if (age < 0 || age >= fTtl) continue;
                    const ageN = age / fTtl;
                    const h1 = this._hash(seedBase + k * 19.1);
                    const h2 = this._hash(seedBase + k * 23.7);
                    const ang = h1 * Math.PI * 2.0;
                    const radOff = 0.42 * h2;
                    const px = fx + Math.cos(ang) * radOff;
                    const pz = fz + Math.sin(ang) * radOff;
                    const py = fy + 0.30 + age * (intense ? 2.5 : 1.8);
                    const size = (intense ? 2.5 : 1.75) * (0.82 + 0.36 * Math.sin(ageN * Math.PI));
                    const alpha = Math.sin(ageN * Math.PI) * (intense ? 0.92 : 0.72);
                    if (alpha > 0.02) {
                        const frame64 = Math.min(63, Math.floor(ageN * 52 + (k * 5) % 12));
                        this._pushAdd(px, py, -pz, size, (h1 - 0.5) * 0.55, 2, frame64, 1.65, 1.02 - 0.58 * ageN, 0.28 * (1.0 - ageN), alpha);
                    }
                    if (intense && (k % 2 === 0)) {
                        const spx = fx + Math.cos(ang * 1.7) * (0.3 + age * 2.2);
                        const spz = fz + Math.sin(ang * 1.7) * (0.3 + age * 2.2);
                        const spy = fy + 0.5 + age * 4.6 - 2.5 * age * age;
                        this._pushAdd(spx, spy, -spz, 0.22, ang, 9, k & 3, 1.8, 1.1, 0.35, (1.0 - ageN) * 0.9);
                    }
                }
            }
        }
    }

    // =========================================================================
    // 4. Multi-Scale Authentic PR Explosions (Circular Shockwave, Zero Squares!)
    // =========================================================================
    _classifyExplosionTier(type, tpl) {
        if (tpl.includes("c4") || tpl.includes("ied") || tpl.includes("satchel") || tpl.includes("155mm") || tpl.includes("artillery") || tpl.includes("bomb") || tpl.includes("jdam") || tpl.includes("gbu") || tpl.includes("fab") || type === 5 || type === 6) {
            return 3;
        }
        if (type === 33 || type === 34 || type === 40 || tpl.includes("tnk") || tpl.includes("tank") || tpl.includes("120mm") || tpl.includes("125mm") || tpl.includes("105mm") || tpl.includes("tow") || tpl.includes("kornet") || tpl.includes("hat") || tpl.includes("rpg29") || tpl.includes("hellfire") || tpl.includes("maverick") || tpl.includes("mortar_120")) {
            return 2;
        }
        if (type === 32 || type === 35 || type === 37 || type === 1 || type === 3 || tpl.includes("rpg") || tpl.includes("lat") || tpl.includes("m72") || tpl.includes("at4") || tpl.includes("smaw") || tpl.includes("mortar") || tpl.includes("spg") || tpl.includes("s5") || tpl.includes("s8") || tpl.includes("hydra") || tpl.includes("at_mine")) {
            return 1;
        }
        return 0;
    }

    _emitSingleExplosion(x, y, z, elapsed, tier, seedBase) {
        const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
        const groundY = hasHm ? heightmap.getHeightFromCoords(x, z) : y;
        const surf = this._sampleTerrainSurface(x, z, groundY);
        const isAirburst = (y - surf.surfaceY) > 3.5;
        const baseY = isAirburst ? y : surf.surfaceY;

        const scale = (tier === 3) ? 1.85 : ((tier === 2) ? 1.32 : ((tier === 1) ? 0.96 : 0.60));

        // A. Blinding Core Flash (0..0.14s, Layer 12 `flare_star` Additive HDR)
        if (elapsed < 0.14) {
            const u = elapsed / 0.14;
            const flSize = (5.0 + u * 7.5) * scale;
            const flAlpha = (1.0 - u) * 0.96;
            this._pushAdd(x, baseY + 1.0 * scale, -z, flSize, seedBase, 12, 0, 2.1, 1.85, 1.30, flAlpha);
        }

        // B. Circular Radial Blast Shockwave Ring (Layer 15 procedural circular ring -> ZERO squares!)
        const swDur = 0.38 + 0.16 * tier;
        if (elapsed < swDur) {
            const u = elapsed / swDur;
            const swSize = (3.0 + 21.0 * Math.pow(u, 0.55)) * scale;
            const swAlpha = Math.pow(1.0 - u, 1.65) * (surf.isWater ? 0.68 : 0.45);
            if (swAlpha > 0.015) {
                if (isAirburst) {
                    this._pushAdd(x, baseY, -z, swSize, seedBase, 15, 0, 1.0, 0.92, 0.80, swAlpha, 0);
                } else {
                    this._pushAdd(x, baseY + 0.22, -z, swSize, seedBase, 15, 0, 1.05, 0.94, 0.82, swAlpha, 2);
                }
            }
        }

        // C. Rolling Incandescent Fireball (`ground_exp` Layer 4 + `fireball` Layer 3 Additive)
        const fbDur = (tier === 0) ? 0.34 : (0.62 + 0.22 * tier);
        if (elapsed < fbDur && !surf.isWater) {
            const u = elapsed / fbDur;
            const fbCount = (tier >= 2) ? 3 : ((tier === 1) ? 2 : 1);
            for (let k = 0; k < fbCount; k++) {
                const h1 = this._hash(seedBase + k * 13.7);
                const ang = h1 * Math.PI * 2.0;
                const offR = (k === 0 ? 0.0 : (0.9 + 1.4 * u) * scale);
                const px = x + Math.cos(ang) * offR;
                const pz = z + Math.sin(ang) * offR;
                const py = baseY + (0.9 + (k * 0.65) + u * 3.4) * scale;
                const sz = ((tier === 0 ? 3.2 : 4.8) + u * 6.2) * scale * (k === 0 ? 1.0 : 0.82);
                const alpha = Math.sin(Math.min(1.0, u * 1.05) * Math.PI) * (tier === 0 ? 0.78 : 0.95);
                const frame16 = Math.min(15, Math.floor(u * 15.9));
                const layer = (k === 0 && !isAirburst) ? 4 : 3;
                const r = 1.85 - 0.55 * u;
                const g = 1.35 * (1.0 - 0.55 * u);
                const b = 0.65 * Math.max(0.0, 1.0 - 1.35 * u);
                this._pushAdd(px, py, -pz, sz, (h1 - 0.5) * 0.7, layer, frame16, r, g, b, alpha);
            }
        }

        // D. Radial Spark Burst + Ballistic Sparks
        const spkBlastDur = 0.48 + 0.14 * tier;
        if (elapsed < spkBlastDur && !surf.isWater) {
            const u = elapsed / spkBlastDur;
            const f16 = Math.min(15, Math.floor(u * 15.9));
            const sbSize = (4.2 + u * 8.5) * scale;
            const sbAlpha = Math.pow(1.0 - u, 1.3) * 0.88;
            this._pushAdd(x, baseY + 1.2 * scale, -z, sbSize, seedBase * 0.7, 8, f16, 1.9, 1.45, 0.75, sbAlpha);
        }

        const nSparks = (tier === 3) ? 16 : ((tier === 2) ? 11 : ((tier === 1) ? 7 : 5));
        const maxSpkLife = 1.35 + 0.35 * tier;
        if (elapsed < maxSpkLife && !surf.isWater) {
            for (let k = 0; k < nSparks; k++) {
                const h1 = this._hash(seedBase + k * 17.3 + 7);
                const h2 = this._hash(seedBase + k * 31.1 + 19);
                const h3 = this._hash(seedBase + k * 47.9 + 37);
                const ttl = 0.55 + (maxSpkLife - 0.55) * h1;
                if (elapsed >= ttl) continue;
                const u = elapsed / ttl;
                const ang = h2 * Math.PI * 2.0;
                const elev = 0.35 + 0.95 * h3;
                const spd = (11.0 + 16.0 * h1) * scale;
                const vx = Math.cos(ang) * Math.cos(elev) * spd;
                const vz = Math.sin(ang) * Math.cos(elev) * spd;
                const vy = Math.sin(elev) * spd;
                const px = x + vx * elapsed;
                const pz = z + vz * elapsed;
                const py = baseY + 0.4 + vy * elapsed - 0.5 * 13.5 * elapsed * elapsed;
                if (py < baseY) continue;
                this._pushAdd(px, py, -pz, (0.24 + 0.22 * scale) * (1.0 - 0.4 * u), ang, 9, k & 3, 1.9, 1.4 * (1.0 - 0.5 * u), 0.35 * (1.0 - u), (1.0 - u) * 0.95);
            }
        }

        // E. Towering PR Dirt / Earth / Water Plume
        if (!isAirburst) {
            const plumeDur = (tier === 3) ? 5.8 : ((tier === 2) ? 4.4 : ((tier === 1) ? 3.4 : 2.4));
            if (elapsed < plumeDur) {
                const u = elapsed / plumeDur;
                const rise = Math.pow(Math.min(1.0, u / 0.28), 0.48) * (1.0 - 0.12 * Math.max(0.0, u - 0.28));
                const colH = ((tier === 3) ? 21.0 : ((tier === 2) ? 14.5 : ((tier === 1) ? 10.2 : 6.2))) * rise;
                const colW = colH * 0.56;
                const fade = (u < 0.10 ? u / 0.10 : 1.0) * Math.pow(Math.max(0.0, 1.0 - u), 1.25);

                if (surf.isWater) {
                    const f64 = Math.min(63, Math.floor(u * 63));
                    this._pushAlpha(x, baseY + colH * 0.46, -z, colH, 0.0, 6, f64, 0.94, 0.97, 1.0, fade * 0.92, 1, 0, 1, 0, 0.58);
                } else {
                    const f64 = Math.min(63, Math.floor(u * 63));
                    const f36 = Math.min(35, Math.floor(u * 35));
                    this._pushAlpha(x, baseY + colH * 0.46, -z, colH, 0.0, 6, f64, surf.r * 0.88, surf.g * 0.84, surf.b * 0.78, fade * 0.90, 1, 0, 1, 0, 0.62);
                    if (u < 0.72) {
                        const coreU = u / 0.72;
                        const coreFade = Math.sin(coreU * Math.PI) * 0.88;
                        this._pushAlpha(x, baseY + colH * 0.36, -z, colW * 1.25, 0.0, 7, f36, surf.r * 0.42, surf.g * 0.38, surf.b * 0.32, coreFade, 1, 0, 1, 0, 0.75);
                    }
                }
            }

            const nDeb = (tier === 3) ? 14 : ((tier === 2) ? 10 : 6);
            const debMax = 2.2 + 0.4 * tier;
            if (elapsed < debMax && !surf.isWater) {
                for (let k = 0; k < nDeb; k++) {
                    const h1 = this._hash(seedBase + k * 23.1 + 101);
                    const h2 = this._hash(seedBase + k * 41.7 + 211);
                    const ttl = 0.9 + (debMax - 0.9) * h1;
                    if (elapsed >= ttl) continue;
                    const u = elapsed / ttl;
                    const ang = h2 * Math.PI * 2.0;
                    const spdH = (3.5 + 8.5 * h1) * scale;
                    const vy0 = (7.5 + 9.5 * h2) * scale;
                    const px = x + Math.cos(ang) * spdH * elapsed;
                    const pz = z + Math.sin(ang) * spdH * elapsed;
                    const py = baseY + 0.3 + vy0 * elapsed - 0.5 * 12.5 * elapsed * elapsed;
                    if (py < baseY) continue;
                    this._pushAlpha(px, py, -pz, (0.35 + 0.32 * scale), h1 * 6.28 + elapsed * 7.0, 10, k & 7, 0.14, 0.12, 0.10, (1.0 - u) * 0.90);
                }
            }
        }

        // F. Lingering Rising Blast Smoke & Dust Cloud
        const smkMax = (tier === 3) ? 9.0 : ((tier === 2) ? 6.8 : ((tier === 1) ? 5.2 : 3.4));
        if (elapsed < smkMax && !surf.isWater) {
            const nPuffs = (tier >= 2) ? 5 : 3;
            for (let k = 0; k < nPuffs; k++) {
                const h1 = this._hash(seedBase + k * 59.3 + 401);
                const h2 = this._hash(seedBase + k * 71.9 + 503);
                const ttl = smkMax * (0.72 + 0.28 * h1);
                if (elapsed >= ttl) continue;
                const u = elapsed / ttl;
                const ang = (k / nPuffs) * Math.PI * 2.0 + h2;
                const radOff = (0.6 + 3.2 * Math.pow(u, 0.65)) * scale;
                const px = x + Math.cos(ang) * radOff + elapsed * 0.35;
                const pz = z + Math.sin(ang) * radOff + elapsed * 0.20;
                const py = baseY + (0.8 + k * 0.7 + elapsed * 1.35) * scale;
                const sz = (2.4 + 6.4 * Math.pow(u, 0.55)) * scale;
                const a = Math.min(1.0, u / 0.10) * Math.pow(1.0 - u, 1.4) * 0.68;
                if (a > 0.015) {
                    const sh = 0.24 + 0.28 * u;
                    const r = sh * 0.55 + surf.r * 0.45;
                    const g = sh * 0.55 + surf.g * 0.45;
                    const b = sh * 0.55 + surf.b * 0.45;
                    const f64 = Math.min(63, Math.floor(u * 60 + k));
                    this._pushAlpha(px, py, -pz, sz, h1 * 6.28 + elapsed * 0.2, 1, f64, r, g, b, a);
                }
            }
        }
    }

    _emitDemoExplosions(currentT) {
        if (typeof window.getDemoExplosionsInWindow !== "function") return;
        const list = window.getDemoExplosionsInWindow(currentT, 9.2);
        for (let i = 0; i < list.length; i++) {
            const ev = list[i];
            const elapsed = currentT - ev.t;
            if (elapsed < 0.0) continue;
            const tier = this._classifyExplosionTier(ev.type, ev.tpl);
            this._emitSingleExplosion(ev.x, ev.y, ev.z, elapsed, tier, (ev.seed & 0xFFFF) * 0.017 + i * 3.1);
        }
    }

    // =========================================================================
    // 5. Muzzle Flashes, Tank Ground Dust & Shoulder-Fired Backblast
    // =========================================================================
    _emitDemoLaunchesAndMuzzles(currentT) {
        const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);

        if (typeof window.getDemoLaunchesInWindow === "function") {
            const launches = window.getDemoLaunchesInWindow(currentT, 3.2);
            for (let i = 0; i < launches.length; i++) {
                const ev = launches[i];
                const elapsed = currentT - ev.t;
                if (elapsed < 0.0) continue;

                const rad = (ev.yaw || 0) * Math.PI / 180.0;
                const fwdX = Math.sin(rad), fwdZ = Math.cos(rad);
                const seed = (ev.seed & 0xFFFF) * 0.019 + 2.3;
                const tpl = ev.tpl;
                const isTankCannon = (ev.type === 40 && (tpl.includes("120mm") || tpl.includes("125mm") || tpl.includes("105mm") || tpl.includes("tnk") || tpl.includes("tank")));
                const isAutocannon = (ev.type === 40 && !isTankCannon);
                const isMortar = (ev.type === 37 || tpl.includes("mortar"));
                const isShoulderRocket = (ev.type >= 32 && ev.type <= 35 && ev.vehId < 0);

                const groundY = hasHm ? heightmap.getHeightFromCoords(ev.x, ev.z) : ev.y;
                const baseY = Math.max(ev.y, groundY + 0.85);

                const flashDur = isTankCannon ? 0.16 : 0.11;
                if (elapsed < flashDur) {
                    const u = elapsed / flashDur;
                    const f16 = Math.min(15, Math.floor(u * 15.9));
                    const fSize = isTankCannon ? (3.8 + u * 2.2) : (isMortar ? 2.2 : (isAutocannon ? 1.8 : 1.9));
                    const layer = (isTankCannon || isAutocannon) ? 13 : 14;
                    const fx = ev.x + fwdX * (isTankCannon ? 1.6 : 0.7);
                    const fz = ev.z + fwdZ * (isTankCannon ? 1.6 : 0.7);
                    this._pushAdd(fx, baseY, -fz, fSize, seed, layer, f16, 1.95, 1.45 - 0.45 * u, 0.65 * (1.0 - u), (1.0 - u) * 0.96);
                }

                const smkDur = isTankCannon ? 3.0 : (isShoulderRocket ? 2.6 : 1.6);
                if (elapsed < smkDur) {
                    const u = elapsed / smkDur;
                    const f64 = Math.min(63, Math.floor(u * 58));
                    const distF = (isTankCannon ? 3.5 : 1.8) * Math.pow(u, 0.45);
                    const sx = ev.x + fwdX * distF;
                    const sz = ev.z + fwdZ * distF;
                    const sy = baseY + elapsed * 0.65;
                    const sSize = (isTankCannon ? 2.2 : 1.1) + (isTankCannon ? 4.8 : 2.4) * Math.pow(u, 0.55);
                    const sAlpha = Math.min(1.0, u / 0.08) * Math.pow(1.0 - u, 1.4) * 0.62;
                    this._pushAlpha(sx, sy, -sz, sSize, seed + elapsed * 0.3, 1, f64, 0.90, 0.89, 0.87, sAlpha);

                    if (isShoulderRocket) {
                        for (let b = 0; b < 3; b++) {
                            const backDist = (1.2 + b * 1.35) + Math.pow(u, 0.38) * (3.2 + b * 1.4);
                            const bx = ev.x - fwdX * backDist;
                            const bz = ev.z - fwdZ * backDist;
                            const by = baseY - 0.15 + elapsed * (0.45 + b * 0.22);
                            const bSize = (1.1 + b * 0.45) + 2.8 * Math.pow(u, 0.52);
                            const bAlpha = Math.min(1.0, u / 0.06) * Math.pow(1.0 - u, 1.35) * 0.72;
                            this._pushAlpha(bx, by, -bz, bSize, seed - b * 1.7, 1, Math.min(63, f64 + b * 2), 0.93, 0.92, 0.90, bAlpha);
                        }
                        if (elapsed < 0.09) {
                            const bx0 = ev.x - fwdX * 1.1, bz0 = ev.z - fwdZ * 1.1;
                            this._pushAdd(bx0, baseY - 0.1, -bz0, 1.45, seed + 1.0, 14, 2, 1.8, 1.25, 0.55, (1.0 - elapsed / 0.09) * 0.88);
                        }
                    }

                    if (isTankCannon && (baseY - groundY) < 4.5) {
                        const surf = this._sampleTerrainSurface(ev.x, ev.z, groundY);
                        if (!surf.isConcrete && !surf.isWater) {
                            const dSize = 3.2 + 7.5 * Math.pow(u, 0.50);
                            const dAlpha = Math.sin(Math.min(1.0, u * 1.1) * Math.PI) * 0.65 * surf.density;
                            this._pushAlpha(ev.x + fwdX * 3.0, groundY + 0.9 + u * 1.2, -(ev.z + fwdZ * 3.0), dSize, seed * 1.3, 0, i & 3, surf.r, surf.g, surf.b, dAlpha);
                        }
                    }
                }
            }
        }

        if (typeof window.getDemoMuzzlesInWindow === "function") {
            const muzzles = window.getDemoMuzzlesInWindow(currentT, 0.12);
            for (let i = 0; i < muzzles.length; i++) {
                const mz = muzzles[i];
                const elapsed = currentT - mz.t;
                if (elapsed < 0.0 || elapsed >= 0.10) continue;
                const u = elapsed / 0.10;
                const rad = (mz.yaw || 0) * Math.PI / 180.0;
                const fwdX = Math.sin(rad), fwdZ = Math.cos(rad);
                const mx = mz.x + fwdX * 0.75;
                const mzPos = mz.z + fwdZ * 0.75;
                let my = mz.y;
                if (hasHm) my = Math.max(my, heightmap.getHeightFromCoords(mz.x, mz.z) + 1.15);
                const sz = (mz.vehId >= 0 ? 1.25 : 0.68) * (1.0 - 0.25 * u);
                const f16 = (mz.seed + Math.floor(u * 8)) & 15;
                this._pushAdd(mx, my, -mzPos, sz, (mz.seed & 255) * 0.024, 14, f16, 1.85, 1.38, 0.65, (1.0 - u) * 0.92);
            }
        }
    }

    // =========================================================================
    // 6. Smooth Camera-Facing Volumetric Rocket / ATGM / AA Trails & Aircraft Flares
    //    (Dense white at projectile head, smooth fade at tail, ZERO squares!)
    // =========================================================================
    _emitProjectileTrailsAndFlares(currentT, camPos) {
        if (typeof AllProj === "undefined" || !AllProj) return;
        const hasProjTrack = (typeof window.sampleProjTrack === "function");
        const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
        const cx = camPos[0], cy = camPos[1], cz = camPos[2]; // OpenGL coords (cz = -worldZ)

        for (const projId in AllProj) {
            const proj = AllProj[projId];
            if (!proj) continue;
            const type = Number(proj.type || 0);
            const tName = (proj.templateName || "").toLowerCase();

            const isFlare = tName.includes("flare") || tName.includes("decoy") || tName.includes("chaff") || tName.includes("illum");
            const isRocket = !isFlare && (
                (type >= 32 && type <= 35) ||
                tName.includes("rpg") || tName.includes("rocket") || tName.includes("missile") ||
                tName.includes("tow") || tName.includes("kornet") || tName.includes("milan") ||
                tName.includes("eryx") || tName.includes("sraw") || tName.includes("igla") ||
                tName.includes("stinger") || tName.includes("strela") || tName.includes("hellfire") ||
                tName.includes("maverick") || tName.includes("s5") || tName.includes("s8") || tName.includes("hydra")
            );
            if (!isFlare && !isRocket) continue;

            const ptNow = hasProjTrack ? window.sampleProjTrack(proj.id, currentT) : null;
            let px = ptNow ? ptNow.x : ((typeof proj.getX === "function") ? proj.getX() : proj.X);
            let py = ptNow ? ptNow.y : ((typeof proj.getY === "function") ? proj.getY() : (proj.Y || 0));
            let pz = ptNow ? ptNow.z : ((typeof proj.getZ === "function") ? proj.getZ() : proj.Z);
            if (px == null || isNaN(px) || pz == null || isNaN(pz)) continue;
            if (hasHm) py = Math.max(py, heightmap.getHeightFromCoords(px, pz) + 0.15);

            const seed = (Number(proj.id) || 1) * 19.37;
            const flicker = 0.88 + 0.16 * Math.sin(currentT * 48.0 + seed);

            // A. Circular Radial Nozzle / Flare Core Glow (`flare_star` Layer 12 + feathered `spark` Layer 9)
            if (isFlare) {
                this._pushAdd(px, py, -pz, 2.25 * flicker, currentT * 1.8 + seed, 12, 0, 2.1, 1.85, 1.35, 0.98);
                this._pushAdd(px, py, -pz, 0.90, -currentT * 2.4, 9, 0, 2.0, 1.5, 0.70, 0.92);
            } else {
                this._pushAdd(px, py, -pz, 1.10 * flicker, currentT * 3.1 + seed, 12, 0, 2.0, 1.40, 0.55, 0.95);
            }

            // B. Continuous Smooth Camera-Facing White Smoke Trail Ribbon (`_pushTrailQuad`)
            if (ptNow && ptNow.tStart != null) {
                const isHeavyMissile = (type === 33 || type === 34 || type === 35 || tName.includes("tow") || tName.includes("igla") || tName.includes("stinger"));
                const trailDur = isFlare ? 2.0 : (isHeavyMissile ? 1.65 : 1.30);
                const tEnd = Math.min(currentT, ptNow.tEnd != null ? ptNow.tEnd : currentT);
                const tBegin = Math.max(ptNow.tStart, tEnd - trailDur);
                const span = tEnd - tBegin;
                if (span > 0.012) {
                    const steps = 22;
                    const pts = [];
                    for (let s = 0; s <= steps; s++) {
                        // Sample newest (head, s=0) -> oldest (tail, s=steps)
                        const ts = tEnd - (s / steps) * span;
                        const sp = (s === 0) ? { x: px, y: py, z: pz } : window.sampleProjTrack(proj.id, ts);
                        if (!sp) continue;
                        const age = Math.max(0.0, (tEnd - ts) / trailDur);
                        let sy = sp.y + age * (isFlare ? 0.22 : 0.14);
                        if (hasHm) sy = Math.max(sy, heightmap.getHeightFromCoords(sp.x, sp.z) + 0.12);
                        pts.push({ x: sp.x, y: sy, zGl: -sp.z, age: age });
                    }
                    if (pts.length >= 2) {
                        const wHead = isFlare ? 0.22 : (isHeavyMissile ? 0.20 : 0.15);
                        const wTail = isFlare ? 1.15 : (isHeavyMissile ? 0.95 : 0.72);
                        const baseAlpha = isFlare ? 0.88 : 0.94; // Dense opaque PR white at the head, fading smoothly to 0 at tail!
                        let prevSideX = 0, prevSideY = 0, prevSideZ = 0, prevAge = 0;

                        for (let j = 0; j < pts.length; j++) {
                            const cur = pts[j];
                            const prv = pts[Math.max(0, j - 1)];
                            const nxt = pts[Math.min(pts.length - 1, j + 1)];
                            let tx = nxt.x - prv.x, ty = nxt.y - prv.y, tz = nxt.zGl - prv.zGl;
                            const tl = Math.hypot(tx, ty, tz) || 1.0;
                            tx /= tl; ty /= tl; tz /= tl;

                            const toCamX = cx - cur.x, toCamY = cy - cur.y, toCamZ = cz - cur.zGl;
                            let sx = ty * toCamZ - tz * toCamY;
                            let sy = tz * toCamX - tx * toCamZ;
                            let sz = tx * toCamY - ty * toCamX;
                            const sl = Math.hypot(sx, sy, sz) || 1.0;
                            const halfW = wHead + (wTail - wHead) * Math.pow(cur.age, 0.58);
                            sx = (sx / sl) * halfW;
                            sy = (sy / sl) * halfW;
                            sz = (sz / sl) * halfW;

                            if (j > 0) {
                                const p0 = pts[j - 1];
                                this._pushTrailQuad(
                                    p0.x, p0.y, p0.zGl, prevSideX, prevSideY, prevSideZ, prevAge,
                                    cur.x, cur.y, cur.zGl, sx, sy, sz, cur.age,
                                    seed * 0.13,
                                    0.97, 0.97, 0.98, baseAlpha
                                );
                            }
                            prevSideX = sx; prevSideY = sy; prevSideZ = sz; prevAge = cur.age;
                        }
                    }
                }
            }
        }
    }

    // =========================================================================
    // 6a. Predictive Countermeasure Flares (Helicopters & Jets vs AA Missiles)
    // =========================================================================
    _emitPredictedFlares(currentT, camPos) {
        const flares = window.PredictedFlares;
        if (!flares || flares.length === 0) return;
        const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
        const cx = camPos[0], cy = camPos[1], cz = camPos[2];
        const trailDur = 2.2;

        const evalFlarePos = (fl, dt) => {
            const df = (1.0 - Math.exp(-fl.drag * dt)) / fl.drag;
            const x = fl.x0 + fl.vx * df;
            const z = fl.z0 + fl.vz * df;
            let y = fl.y0 + fl.vy * df + 0.5 * fl.g * dt * dt;
            if (hasHm) y = Math.max(y, heightmap.getHeightFromCoords(x, z) + 0.25);
            return { x, y, z };
        };

        for (let i = 0; i < flares.length; i++) {
            const fl = flares[i];
            const age = currentT - fl.t0;
            if (age < 0.0) break; // Sorted by t0
            if (age > fl.dur + trailDur + 1.5) continue;

            // 1. Mid-air AA missile interception explosion directly on the decoy flare!
            if (fl.interceptedAt != null) {
                const expAge = currentT - fl.interceptedAt;
                if (expAge >= 0.0 && expAge <= 1.6) {
                    const hitP = evalFlarePos(fl, fl.dur);
                    const ex = hitP.x, ey = hitP.y, ezGl = -hitP.z;
                    if (expAge < 0.16) {
                        const f = 1.0 - expAge / 0.16;
                        this._pushAdd(ex, ey, ezGl, 6.5 * (0.6 + 0.8 * f), fl.seed, 12, 0, 2.4, 1.9, 1.1, 0.98 * f);
                    }
                    if (expAge < 0.75) {
                        const u = expAge / 0.75;
                        const fr = Math.min(15, Math.floor(u * 16));
                        this._pushAdd(ex, ey, ezGl, 3.2 + u * 5.2, fl.seed * 0.7, 3, fr, 2.1, 1.25, 0.45, (1.0 - u) * 0.92);
                        this._pushAdd(ex, ey, ezGl, 2.8 + u * 6.5, -fl.seed * 0.4, 8, fr, 2.2, 1.65, 0.75, (1.0 - u) * 0.85);
                    }
                    const su = expAge / 1.6;
                    const sFr = Math.min(63, Math.floor(su * 64));
                    this._pushAlpha(ex, ey + su * 1.4, ezGl, 2.6 + su * 6.8, fl.seed * 0.3, 6, sFr, 0.82, 0.82, 0.84, (1.0 - su) * 0.65);
                }
            }

            // 2. Active magnesium flare core glow (while burning)
            if (age <= fl.dur) {
                const pNow = evalFlarePos(fl, age);
                const fadeOut = (age > fl.dur - 0.5) ? Math.max(0.0, (fl.dur - age) / 0.5) : 1.0;
                const flicker = 0.85 + 0.22 * Math.sin(currentT * 54.0 + fl.seed);
                const coreSz = (fl.isJet ? 2.85 : 2.35) * flicker * (0.65 + 0.35 * fadeOut);
                this._pushAdd(pNow.x, pNow.y, -pNow.z, coreSz, currentT * 2.1 + fl.seed, 12, 0, 2.35, 1.95, 1.38, 0.98 * fadeOut);
                this._pushAdd(pNow.x, pNow.y, -pNow.z, coreSz * 0.45, -currentT * 3.0 + fl.seed, 9, 0, 2.1, 1.55, 0.75, 0.92 * fadeOut);
            }

            // 3. Dense smooth camera-facing white flare smoke trail ribbon (lingers after burnout!)
            const tHead = Math.min(currentT, fl.t0 + fl.dur);
            const tTail = Math.max(fl.t0, currentT - trailDur);
            const span = tHead - tTail;
            if (span > 0.015) {
                const steps = 18;
                const pts = [];
                for (let s = 0; s <= steps; s++) {
                    const ts = tHead - (s / steps) * span;
                    const sp = evalFlarePos(fl, ts - fl.t0);
                    const pAge = Math.max(0.0, Math.min(1.0, (currentT - ts) / trailDur));
                    pts.push({ x: sp.x, y: sp.y + pAge * 0.35, zGl: -sp.z, age: pAge });
                }
                if (pts.length >= 2) {
                    const wHead = fl.isJet ? 0.28 : 0.22;
                    const wTail = fl.isJet ? 1.45 : 1.15;
                    let prevSideX = 0, prevSideY = 0, prevSideZ = 0, prevAge = 0;
                    for (let j = 0; j < pts.length; j++) {
                        const cur = pts[j];
                        const prv = pts[Math.max(0, j - 1)];
                        const nxt = pts[Math.min(pts.length - 1, j + 1)];
                        let tx = nxt.x - prv.x, ty = nxt.y - prv.y, tz = nxt.zGl - prv.zGl;
                        const tl = Math.hypot(tx, ty, tz) || 1.0;
                        tx /= tl; ty /= tl; tz /= tl;

                        const toCamX = cx - cur.x, toCamY = cy - cur.y, toCamZ = cz - cur.zGl;
                        let sx = ty * toCamZ - tz * toCamY;
                        let sy = tz * toCamX - tx * toCamZ;
                        let sz = tx * toCamY - ty * toCamX;
                        const sl = Math.hypot(sx, sy, sz) || 1.0;
                        const halfW = wHead + (wTail - wHead) * Math.pow(cur.age, 0.58);
                        sx = (sx / sl) * halfW;
                        sy = (sy / sl) * halfW;
                        sz = (sz / sl) * halfW;

                        if (j > 0) {
                            const p0 = pts[j - 1];
                            this._pushTrailQuad(
                                p0.x, p0.y, p0.zGl, prevSideX, prevSideY, prevSideZ, prevAge,
                                cur.x, cur.y, cur.zGl, sx, sy, sz, cur.age,
                                fl.seed * 0.17,
                                0.98, 0.98, 0.99, 0.90
                            );
                        }
                        prevSideX = sx; prevSideY = sy; prevSideZ = sz; prevAge = cur.age;
                    }
                }
            }
        }
    }

    // =========================================================================
    // 6b. Air-Dropped Predicted Supply Crate Touchdown Dust Puff
    // =========================================================================
    _emitPredictedCrateDropDust(currentT) {
        if (typeof window.getActivePredictedCrates !== "function") return;
        const crates = window.getActivePredictedCrates(currentT);
        if (!crates || crates.length === 0) return;
        const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
        const hasBh = (typeof buildingHeightmap !== "undefined" && buildingHeightmap && buildingHeightmap.initialized && typeof buildingHeightmap.getSupportSurfaceY === "function");

        for (let i = 0; i < crates.length; i++) {
            const cr = crates[i];
            const terrainY = hasHm ? heightmap.getHeightFromCoords(cr.x, cr.z) : (cr.y || 0);
            const dropStartY = (cr.dropStartY != null) ? cr.dropStartY : (terrainY + 1.0);
            let groundY = hasBh ? buildingHeightmap.getSupportSurfaceY(cr.x, dropStartY, cr.z, terrainY) : terrainY;
            if (cr.fobY != null && cr.fobY > terrainY + 2.0 && groundY <= terrainY + 1.0) {
                groundY = cr.fobY;
            }
            const dropH = Math.max(0.0, dropStartY - groundY);
            if (dropH < 0.8) continue;
            const tImpact = cr.tDrop + Math.sqrt((2.0 * dropH) / 9.81);
            const age = currentT - tImpact;
            if (age < 0.0 || age > 1.8) continue;
            const ageN = age / 1.8;
            const surf = this._sampleTerrainSurface(cr.x, cr.z, groundY);
            const fade = Math.min(1.0, ageN / 0.12) * Math.pow(1.0 - ageN, 1.4);
            for (let k = 0; k < 6; k++) {
                const ang = (k / 6) * Math.PI * 2.0 + cr.id * 0.7;
                const rad = 0.6 + age * 2.4;
                const px = cr.x + Math.cos(ang) * rad;
                const pz = cr.z + Math.sin(ang) * rad;
                const py = groundY + 0.35 + age * 0.85;
                this._pushAlpha(px, py, -pz, 1.3 + ageN * 2.4, ang, 0, k & 3, surf.r, surf.g, surf.b, fade * 0.52);
            }
        }
    }

    // =========================================================================
    // 7. Continuous & Burst Smoke Screens
    // =========================================================================
    _emitSmokeScreens(currentT) {
        if (typeof ns_activeSmokeScreens3D === "undefined" || ns_activeSmokeScreens3D.length === 0) return;

        for (let i = ns_activeSmokeScreens3D.length - 1; i >= 0; i--) {
            const smk = ns_activeSmokeScreens3D[i];
            if (!smk) continue;

            if (smk.projId != null && typeof AllProj !== "undefined" && AllProj[smk.projId]) {
                const liveP = AllProj[smk.projId];
                const lx = (typeof liveP.getX === "function") ? liveP.getX() : liveP.X;
                const ly = (typeof liveP.getY === "function") ? liveP.getY() : liveP.Y;
                const lz = (typeof liveP.getZ === "function") ? liveP.getZ() : liveP.Z;
                if (lx != null && !isNaN(lx) && lz != null && !isNaN(lz)) {
                    smk.x = lx;
                    smk.z = lz;
                    if (typeof heightmap !== "undefined") {
                        smk.y = Math.max(ly || 0, heightmap.getHeightFromCoords(lx, lz) + 0.05);
                    } else if (ly != null && !isNaN(ly)) {
                        smk.y = ly;
                    }
                }
            }

            const elapsed = (smk.startTimeSeconds > 0)
                ? (currentT - smk.startTimeSeconds)
                : ((performance.now() - smk.spawnTime) / 1000.0);

            if (elapsed < 0 || elapsed >= smk.totalDuration) {
                if (elapsed >= smk.totalDuration) {
                    ns_activeSmokeScreens3D.splice(i, 1);
                }
                continue;
            }

            let anchorY = smk.y;
            if (typeof heightmap !== "undefined") {
                const groundY = heightmap.getHeightFromCoords(smk.x, smk.z);
                if (!isNaN(groundY) && (smk.y - groundY) < 7.0) {
                    anchorY = groundY;
                }
            }

            const baseCol = Array.isArray(smk.color) ? smk.color : [0.88, 0.85, 0.81];
            const isNeutral = (Math.abs(baseCol[0] - baseCol[1]) < 0.08 && Math.abs(baseCol[1] - baseCol[2]) < 0.08);
            const col1 = isNeutral ? [0.90, 0.88, 0.85] : baseCol;
            const col2 = isNeutral ? [0.77, 0.75, 0.71] : [baseCol[0] * 0.84, baseCol[1] * 0.84, baseCol[2] * 0.84];
            const seedBase = (smk.startTick || 1) * 1.37 + smk.x * 0.13 + smk.z * 0.19;

            if (smk.mode === "burning") {
                const emitDelay = smk.emitDelay || 2.0;
                const mainDelay = smk.mainDelay || 6.0;
                const burnEnd = smk.burnEnd || 60.0;
                const fadeDur = smk.fadeDuration || 18.0;
                const maxR = smk.maxRadius || 7.5;
                const maxH = (smk.maxHeight || 7.5) * 1.32;
                if (elapsed < emitDelay) continue;

                if (elapsed < burnEnd) {
                    this._pushAdd(smk.x, anchorY + 0.18, -smk.z, 0.30, currentT * 5.0, 9, Math.floor(currentT * 20) & 3, 1.8, 1.15, 0.45, 0.75);
                }

                const ignStep = 0.95;
                const ignMaxBirth = Math.min(elapsed, burnEnd);
                const ignStartIdx = Math.max(0, Math.floor((elapsed - 6.0 - emitDelay) / ignStep));
                const ignEndIdx = Math.floor((ignMaxBirth - emitDelay) / ignStep);
                for (let k = ignStartIdx; k <= ignEndIdx; k++) {
                    const birth = emitDelay + k * ignStep;
                    const age = elapsed - birth;
                    const ttl = 3.5 + this._hash(seedBase + k * 7.1) * 2.4;
                    if (age < 0 || age >= ttl) continue;
                    const ageN = age / ttl;
                    const ang = this._hash(seedBase + k * 13.3) * Math.PI * 2;
                    const drift = (0.3 + 1.5 * Math.pow(ageN, 0.7));
                    const px = smk.x + Math.cos(ang) * drift + age * 0.18;
                    const pz = smk.z + Math.sin(ang) * drift + age * 0.09;
                    const py = anchorY + 0.45 + age * 0.48;
                    const size = 2.0 + 3.2 * Math.pow(ageN, 0.62);
                    const alpha = this._evalPrAlphaCurve(ageN) * 0.78;
                    if (alpha > 0.02) {
                        const f64 = Math.min(63, Math.floor(ageN * 56 + (k & 7)));
                        this._pushAlpha(px, py, -pz, size, this._hash(seedBase + k * 3.7) * 6.28 + age * 0.08, 1, f64, col1[0], col1[1], col1[2], alpha);
                    }
                }

                if (elapsed >= mainDelay) {
                    const mainStep = 0.58;
                    const maxPuffTtl = fadeDur + 4.0;
                    const mMaxBirth = Math.min(elapsed, burnEnd);
                    const mStartIdx = Math.max(0, Math.floor((elapsed - maxPuffTtl - mainDelay) / mainStep));
                    const mEndIdx = Math.floor((mMaxBirth - mainDelay) / mainStep);
                    for (let k = mStartIdx; k <= mEndIdx; k++) {
                        const birth = mainDelay + k * mainStep;
                        const age = elapsed - birth;
                        const h1 = this._hash(seedBase + k * 19.7 + 101);
                        const h2 = this._hash(seedBase + k * 29.3 + 203);
                        const h3 = this._hash(seedBase + k * 41.1 + 307);
                        const ttl = (fadeDur * 0.68) + h1 * (fadeDur * 0.52);
                        if (age < 0 || age >= ttl) continue;
                        const ageN = age / ttl;
                        const ang = h2 * Math.PI * 2;
                        const spread = maxR * (0.16 + 0.84 * h3) * (1.0 - Math.exp(-age * 0.28));
                        const px = smk.x + Math.cos(ang) * spread + age * 0.16;
                        const pz = smk.z + Math.sin(ang) * spread + age * 0.08;
                        const py = anchorY + 0.45 + Math.min(maxH * 0.88, age * 0.34 + h1 * 2.4);
                        const size = (maxR * 0.56) + (maxR * 1.10) * (0.28 + 0.72 * Math.pow(ageN, 0.52));
                        const alpha = this._evalPrAlphaCurve(ageN) * 0.90;
                        if (alpha > 0.02) {
                            const r = col1[0] + (col2[0] - col1[0]) * ageN;
                            const g = col1[1] + (col2[1] - col1[1]) * ageN;
                            const b = col1[2] + (col2[2] - col1[2]) * ageN;
                            const use64 = (k % 3 === 0);
                            const layer = use64 ? 1 : 0;
                            const frame = use64 ? Math.min(63, Math.floor(ageN * 58 + (k & 3))) : (k & 3);
                            this._pushAlpha(px, py, -pz, size, h1 * 6.28 + (h2 > 0.5 ? 1 : -1) * age * 0.045, layer, frame, r, g, b, alpha);
                        }
                    }
                }
            } else {
                const burstTime = smk.burstTime || 1.8;
                const peakDur = smk.peakDuration || 40.0;
                const maxR = smk.maxRadius || 7.5;
                const maxH = (smk.maxHeight || 8.0) * 1.40;
                const numPuffs = (maxR >= 10.0) ? 54 : 42;

                let cloudAlpha = 0.0;
                let expandT = 1.0;
                let ageColorT = 0.0;
                if (elapsed < burstTime) {
                    const p = elapsed / Math.max(0.1, burstTime);
                    expandT = 0.24 + 0.76 * (1.0 - Math.pow(1.0 - p, 2.5));
                    cloudAlpha = 0.98 * p;
                    ageColorT = 0.0;
                } else if (elapsed <= peakDur) {
                    expandT = 1.0 + 0.10 * ((elapsed - burstTime) / Math.max(1.0, peakDur - burstTime));
                    cloudAlpha = 0.98;
                    ageColorT = 0.50 * ((elapsed - burstTime) / Math.max(1.0, peakDur - burstTime));
                } else {
                    const fadeP = (elapsed - peakDur) / Math.max(0.1, smk.totalDuration - peakDur);
                    expandT = 1.10 + fadeP * 0.28;
                    cloudAlpha = 0.98 * Math.pow(Math.max(0.0, 1.0 - fadeP), 1.35);
                    ageColorT = 0.50 + 0.50 * fadeP;
                }

                if (cloudAlpha <= 0.02) continue;

                for (let k = 0; k < numPuffs; k++) {
                    const h1 = this._hash(seedBase + k * 11.3);
                    const h2 = this._hash(seedBase + k * 23.7 + 17);
                    const h3 = this._hash(seedBase + k * 37.9 + 53);
                    const ang = (k / numPuffs) * Math.PI * 2 + (h1 - 0.5) * 0.42;
                    const tier = k / numPuffs;
                    let ring, baseElev, sizeScale, alphaScale;
                    if (tier < 0.38) {
                        ring = 0.14 + 0.76 * Math.sqrt(h2);
                        baseElev = 0.35 + (maxH * 0.24) * h3;
                        sizeScale = 0.92 + h1 * 0.52;
                        alphaScale = 0.92;
                    } else if (tier < 0.76) {
                        ring = 0.18 + 0.78 * Math.sqrt(h2);
                        baseElev = (maxH * 0.22) + (maxH * 0.42) * h3;
                        sizeScale = 0.96 + h1 * 0.58;
                        alphaScale = 0.88;
                    } else {
                        ring = 0.12 + 0.62 * Math.sqrt(h2);
                        baseElev = (maxH * 0.58) + (maxH * 0.36) * h3;
                        sizeScale = 0.88 + h1 * 0.56;
                        alphaScale = 0.76;
                    }

                    const radDist = maxR * 0.80 * ring * expandT;
                    const px = smk.x + Math.cos(ang) * radDist;
                    const pz = smk.z + Math.sin(ang) * radDist;
                    const rise = Math.min(maxH * 0.24, elapsed * 0.038 * (0.4 + h1));
                    const py = anchorY + baseElev * Math.min(1.0, expandT) + rise;
                    const size = (maxR * sizeScale) * (0.48 + 0.52 * expandT);
                    const puffAlpha = cloudAlpha * alphaScale * (0.82 + 0.18 * (1.0 - ring * 0.5));
                    if (puffAlpha > 0.02) {
                        const r = col1[0] + (col2[0] - col1[0]) * ageColorT;
                        const g = col1[1] + (col2[1] - col1[1]) * ageColorT;
                        const b = col1[2] + (col2[2] - col1[2]) * ageColorT;
                        this._pushAlpha(px, py, -pz, size, h2 * 6.28 + (h3 > 0.5 ? 1 : -1) * elapsed * 0.028, 0, k & 3, r, g, b, puffAlpha);
                    }
                }
            }
        }
    }

    _writePuffQuads(list, vd, basePtr, camPos, rX, rY, rZ, uX, uY, uZ) {
        let ptr = basePtr;
        const cx = camPos[0], cy = camPos[1], cz = camPos[2];

        for (let i = 0; i < list.length; i++) {
            const p = list[i];
            const hs = p.size * 0.5;
            let bxX, bxY, bxZ, byX, byY, byZ;

            if (p.mode === 2) {
                const ca = Math.cos(p.rot), sa = Math.sin(p.rot);
                bxX = ca * hs; bxY = 0.0; bxZ = -sa * hs;
                byX = sa * hs; byY = 0.0; byZ = ca * hs;
            } else if (p.mode === 1) {
                const ayX = p.axX, ayY = p.axY, ayZ = p.axZ;
                const toCamX = cx - p.x, toCamY = cy - p.y, toCamZ = cz - p.z;
                let sx = ayY * toCamZ - ayZ * toCamY;
                let sy = ayZ * toCamX - ayX * toCamZ;
                let sz = ayX * toCamY - ayY * toCamX;
                const sl = Math.hypot(sx, sy, sz) || 1.0;
                const hw = hs * (p.aspect || 0.65);
                bxX = (sx / sl) * hw; bxY = (sy / sl) * hw; bxZ = (sz / sl) * hw;
                byX = ayX * hs;       byY = ayY * hs;       byZ = ayZ * hs;
            } else {
                const ca = Math.cos(p.rot), sa = Math.sin(p.rot);
                bxX = (rX * ca - uX * sa) * hs;
                bxY = (rY * ca - uY * sa) * hs;
                bxZ = (rZ * ca - uZ * sa) * hs;
                byX = (rX * sa + uX * ca) * hs;
                byY = (rY * sa + uY * ca) * hs;
                byZ = (rZ * sa + uZ * ca) * hs;
            }

            const layer = p.layer | 0;
            const meta = FX_LAYER_META[layer] || FX_LAYER_META[0];
            const fIdx = ((p.frame | 0) % meta.frames + meta.frames) % meta.frames;
            const col = fIdx % meta.cols;
            const row = Math.floor(fIdx / meta.cols);
            const invC = 1.0 / meta.cols;
            const invR = 1.0 / meta.rows;
            const padU = invC * 0.020;
            const padV = invR * 0.020;
            const u0 = col * invC + padU, u1 = (col + 1) * invC - padU;
            const v0 = row * invR + padV, v1 = (row + 1) * invR - padV;

            vd[ptr++] = p.x - bxX - byX; vd[ptr++] = p.y - bxY - byY; vd[ptr++] = p.z - bxZ - byZ;
            vd[ptr++] = u0; vd[ptr++] = v1; vd[ptr++] = layer;
            vd[ptr++] = 0.0; vd[ptr++] = 0.0;
            vd[ptr++] = p.r; vd[ptr++] = p.g; vd[ptr++] = p.b; vd[ptr++] = p.a;

            vd[ptr++] = p.x + bxX - byX; vd[ptr++] = p.y + bxY - byY; vd[ptr++] = p.z + bxZ - byZ;
            vd[ptr++] = u1; vd[ptr++] = v1; vd[ptr++] = layer;
            vd[ptr++] = 1.0; vd[ptr++] = 0.0;
            vd[ptr++] = p.r; vd[ptr++] = p.g; vd[ptr++] = p.b; vd[ptr++] = p.a;

            vd[ptr++] = p.x + bxX + byX; vd[ptr++] = p.y + bxY + byY; vd[ptr++] = p.z + bxZ + byZ;
            vd[ptr++] = u1; vd[ptr++] = v0; vd[ptr++] = layer;
            vd[ptr++] = 1.0; vd[ptr++] = 1.0;
            vd[ptr++] = p.r; vd[ptr++] = p.g; vd[ptr++] = p.b; vd[ptr++] = p.a;

            vd[ptr++] = p.x - bxX + byX; vd[ptr++] = p.y - bxY + byY; vd[ptr++] = p.z - bxZ + byZ;
            vd[ptr++] = u0; vd[ptr++] = v0; vd[ptr++] = layer;
            vd[ptr++] = 0.0; vd[ptr++] = 1.0;
            vd[ptr++] = p.r; vd[ptr++] = p.g; vd[ptr++] = p.b; vd[ptr++] = p.a;
        }
        return ptr;
    }

    draw(useFogArg, fogCfgArg, fogOriginArg) {
        if (!this.initialized || !this.program || !this.texReady) return;
        if (typeof syncBurningSmokeScreensFromAllProj === "function") {
            syncBurningSmokeScreensFromAllProj();
        }

        const gl = renderer3d.gl;
        const viewMatrix = renderer3d.getCurrentViewMatrix();
        const projMatrix = renderer3d.getCurrentProjectionMatrix();
        const camPos = renderer3d.cameraPos;

        const currentT = (typeof entities3dRenderer !== "undefined" && entities3dRenderer && typeof entities3dRenderer._getContinuousPlaybackTimeSec === "function" && typeof Tick_Current !== "undefined" && Tick_Current > 0)
            ? entities3dRenderer._getContinuousPlaybackTimeSec()
            : ((typeof Tick_Current !== "undefined" && typeof tickToTime !== "undefined" && tickToTime[Tick_Current] != null)
                ? tickToTime[Tick_Current]
                : (performance.now() / 1000.0));

        this.alphaPuffs.length = 0;
        this.addPuffs.length = 0;
        this.trailVertCount = 0;

        this._updateAndEmitVehicleParticles(currentT);
        this._emitLiveVehicleDamage(currentT);
        this._emitWreckFireAndSmoke(currentT);
        this._emitDemoExplosions(currentT);
        this._emitDemoLaunchesAndMuzzles(currentT);
        this._emitProjectileTrailsAndFlares(currentT, camPos);
        this._emitPredictedFlares(currentT, camPos);
        this._emitPredictedCrateDropDust(currentT);
        this._emitSmokeScreens(currentT);

        const nAlpha = this.alphaPuffs.length;
        const nAdd = this.addPuffs.length;
        const nTrail = this.trailVertCount;
        if (nAlpha === 0 && nAdd === 0 && nTrail === 0) return;

        const fogCfg = fogCfgArg || ((typeof renderer3d.getMapFogConfig === "function") ? renderer3d.getMapFogConfig() : null);
        const fogCol = (fogCfg && Array.isArray(fogCfg.fogColor))
            ? fogCfg.fogColor
            : ((typeof skyboxRenderer !== "undefined" && skyboxRenderer && Array.isArray(skyboxRenderer.fogColor))
                ? skyboxRenderer.fogColor
                : [0.72, 0.74, 0.76]);
        const useFog = (useFogArg && fogCfg && fogCfg.fogRange) ? 1 : 0;
        const fo = fogOriginArg || camPos;
        const hasSceneDepth = (renderer3d && renderer3d.sceneDepthTex) ? 1 : 0;
        const camNear = (renderer3d && typeof renderer3d.getCamNear === "function") ? renderer3d.getCamNear() : 0.25;

        gl.enable(gl.BLEND);
        if (hasSceneDepth === 1) {
            gl.disable(gl.DEPTH_TEST);
        } else {
            gl.enable(gl.DEPTH_TEST);
            gl.depthFunc(gl.LEQUAL);
        }
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE);

        // Pass 0: Smooth Continuous Camera-Facing White Rocket / Missile / Flare Trail Ribbons (ZERO squares!)
        if (nTrail > 0 && this.trailProgram) {
            gl.useProgram(this.trailProgram);
            gl.uniformMatrix4fv(this.tuView, false, viewMatrix);
            gl.uniformMatrix4fv(this.tuProj, false, projMatrix);
            gl.uniform1i(this.tuHasSceneDepth, hasSceneDepth);
            gl.uniform2f(this.tuViewportSize, renderer3d.canvas.width, renderer3d.canvas.height);
            if (this.tuCamNear !== null) gl.uniform1f(this.tuCamNear, camNear);
            gl.uniform3f(this.tuFogColor, fogCol[0], fogCol[1], fogCol[2]);
            gl.uniform1i(this.tuUseFog, useFog);
            if (useFog === 1) {
                gl.uniform3f(this.tuFogOrigin, fo[0], fo[1], fo[2]);
                gl.uniform4fv(this.tuFogRange, fogCfg.fogRange);
                gl.uniform1f(this.tuFogAlphaFloor, fogCfg.fogAlphaFloor || 0.0);
            }
            if (hasSceneDepth === 1) {
                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, renderer3d.sceneDepthTex);
                gl.uniform1i(this.tuSceneDepth, 0);
            }
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            gl.bindVertexArray(this.trailVao);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.trailVbo);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.trailVertData.subarray(0, nTrail * 10));
            gl.drawArrays(gl.TRIANGLES, 0, nTrail);
        }

        if (nAlpha > 0 || nAdd > 0) {
            if (nAlpha > 1) {
                const cx = camPos[0], cy = camPos[1], cz = camPos[2];
                for (let i = 0; i < nAlpha; i++) {
                    const p = this.alphaPuffs[i];
                    const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
                    p.distSq = dx * dx + dy * dy + dz * dz;
                }
                this.alphaPuffs.sort((a, b) => b.distSq - a.distSq);
            }

            const rX = viewMatrix[0], rY = viewMatrix[4], rZ = viewMatrix[8];
            const uX = viewMatrix[1], uY = viewMatrix[5], uZ = viewMatrix[9];

            const vd = this.vertData;
            let ptr = 0;
            if (nAlpha > 0) {
                ptr = this._writePuffQuads(this.alphaPuffs, vd, ptr, camPos, rX, rY, rZ, uX, uY, uZ);
            }
            if (nAdd > 0) {
                ptr = this._writePuffQuads(this.addPuffs, vd, ptr, camPos, rX, rY, rZ, uX, uY, uZ);
            }

            gl.useProgram(this.program);
            gl.uniformMatrix4fv(this.uViewMatrix, false, viewMatrix);
            gl.uniformMatrix4fv(this.uProjectionMatrix, false, projMatrix);

            const sunDir = (typeof skyboxRenderer !== "undefined" && skyboxRenderer && Array.isArray(skyboxRenderer.sunDir))
                ? skyboxRenderer.sunDir
                : [0.55, 0.72, 0.42];
            gl.uniform3f(this.uSunDir, sunDir[0], sunDir[1], sunDir[2]);
            gl.uniform3f(this.uFogColor, fogCol[0], fogCol[1], fogCol[2]);
            gl.uniform1i(this.uUseFog, useFog);
            if (useFog === 1) {
                gl.uniform3f(this.uFogOrigin, fo[0], fo[1], fo[2]);
                gl.uniform4fv(this.uFogRange, fogCfg.fogRange);
                gl.uniform1f(this.uFogAlphaFloor, fogCfg.fogAlphaFloor || 0.0);
            }

            gl.uniform1i(this.uHasSceneDepth, hasSceneDepth);
            gl.uniform2f(this.uViewportSize, renderer3d.canvas.width, renderer3d.canvas.height);
            if (this.u_camNear !== null) gl.uniform1f(this.u_camNear, camNear);

            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texArray);
            gl.uniform1i(this.uTexArray, 0);

            if (hasSceneDepth === 1) {
                gl.activeTexture(gl.TEXTURE1);
                gl.bindTexture(gl.TEXTURE_2D, renderer3d.sceneDepthTex);
                gl.uniform1i(this.uSceneDepth, 1);
                gl.activeTexture(gl.TEXTURE0);
            }

            gl.bindVertexArray(this.vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, vd.subarray(0, ptr));

            // Pass 1: Sorted Alpha-Blended Volumetric Smoke, Soil Plumes & Grey Sparks
            if (nAlpha > 0) {
                gl.uniform1i(this.uIsAdditive, 0);
                gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
                gl.drawElements(gl.TRIANGLES, nAlpha * 6, gl.UNSIGNED_SHORT, 0);
            }

            // Pass 2: Order-Independent Additive Luminous Flames, Fireballs, Yellow Sparks, Muzzle Flashes & Shockwaves
            if (nAdd > 0) {
                gl.uniform1i(this.uIsAdditive, 1);
                gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
                gl.drawElements(gl.TRIANGLES, nAdd * 6, gl.UNSIGNED_SHORT, nAlpha * 6 * 2);
            }
        }

        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(true);
        gl.bindVertexArray(null);
    }
}

smoke3dRenderer = new Smoke3dRenderer();
