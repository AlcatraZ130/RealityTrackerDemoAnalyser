/**
 * cow_mode.js — Secret `cowcowcow` 3D / Top-Down 3D Easter Egg
 *
 * Activates ONLY when in 3D Free or 3D Top-Down mode by typing "cowcowcow".
 * Lazy-loads all cow meshes, textures, and vehicle-type mechanical parts on first activation
 * (zero network/RAM/FPS cost during normal operation).
 */
(function () {
    "use strict";

    const COW_TEX_URLS = [
        "Textures/statics/bgf_cow1_c_db9454f0.webp",
        "Textures/statics/bgf_cow1b_c_8e2ec96b.webp"
    ];

    const COW_PART_NAMES = [
        "wheel",
        "tank_turret",
        "apc_turret",
        "logi_tarp",
        "trans_bed",
        "mg_turret",
        "heli_main_rotor",
        "heli_tail_rotor",
        "heli_rocket_pods",
        "jet_wings",
        "boat_hull",
        "aa_launcher"
    ];

    // Subtle coat tint variations (combined with the 2 real PR cow textures)
    const COW_TINTS = [
        [1.00, 1.00, 1.00], // Classic Holstein white/black or PR cow1
        [0.96, 0.88, 0.78], // Warm Jersey cream/brown
        [0.86, 0.76, 0.66], // Chocolate spotted
        [1.00, 0.96, 0.90]  // Bright dairy white
    ];

    const PART_COLORS = {
        wheel:            [0.14, 0.14, 0.15],
        tank_turret:      [0.34, 0.38, 0.28],
        apc_turret:       [0.36, 0.40, 0.30],
        logi_tarp:        [0.32, 0.38, 0.25],
        trans_bed:        [0.35, 0.36, 0.27],
        mg_turret:        [0.20, 0.22, 0.22],
        heli_main_rotor:  [0.18, 0.19, 0.20],
        heli_tail_rotor:  [0.20, 0.20, 0.22],
        heli_rocket_pods: [0.30, 0.33, 0.28],
        jet_wings:        [0.48, 0.52, 0.56],
        boat_hull:        [0.24, 0.28, 0.30],
        aa_launcher:      [0.35, 0.37, 0.26]
    };

    class CowModeManager {
        constructor() {
            this.active = false;
            this._keyBuf = "";
            this._lastKeyMs = 0;
            this.notifyText = "";
            this.notifyTime = 0;

            this._loadingStarted = false;
            this._cowBaseMesh = null;
            this._cowDeadMesh = null;
            this._partMeshes = {};
            this._glTextures = [null, null];
            this._glTexRequested = [false, false];

            this._bindKeyListener();
        }

        _isIn3DOrTopDown() {
            return !!(typeof is3DMode !== "undefined" && is3DMode && typeof renderer3d !== "undefined" && renderer3d && renderer3d.initialized);
        }

        _bindKeyListener() {
            if (typeof window === "undefined") return;
            const _h1 = (s) => {
                let h = 2166136261 >>> 0;
                const x = "cw26#m" + s;
                for (let i = 0; i < x.length; i++) {
                    h ^= x.charCodeAt(i);
                    h = Math.imul(h, 16777619) >>> 0;
                }
                return h;
            };
            const _h2 = (s) => {
                let h = 5381 >>> 0;
                const x = s + "#7z!cw";
                for (let i = 0; i < x.length; i++) {
                    h = (Math.imul(h, 33) ^ x.charCodeAt(i)) >>> 0;
                }
                return h;
            };
            const _isMatch = (s) => (_h1(s) === 3809166772 && _h2(s) === 2577411013);

            window.addEventListener("keydown", (ev) => {
                if (!ev || ev.ctrlKey || ev.altKey || ev.metaKey) return;
                const targetEl = ev.target;
                const tag = (targetEl && targetEl.tagName) ? targetEl.tagName.toUpperCase() : "";

                // Secret trigger inside Revives (R) / event dialog search input: type secret + Enter
                if (tag === "INPUT" && targetEl.id && /FilterInput$/i.test(targetEl.id)) {
                    if (ev.key === "Enter" && _isMatch(String(targetEl.value || "").trim().toLowerCase())) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        targetEl.value = "";
                        try { targetEl.dispatchEvent(new Event("input", { bubbles: true })); } catch (_) {}
                        try { targetEl.blur(); } catch (_) {}
                        this.toggle();
                    }
                    return;
                }
            }, true);
        }

        toggle(forceState) {
            if (!this._isIn3DOrTopDown() && forceState !== false) return false;
            this.active = (typeof forceState === "boolean") ? forceState : !this.active;
            window._cowMode = this.active;
            this.notifyText = this.active ? "COW MODE ACTIVATED" : "COW MODE DEACTIVATED";
            this.notifyTime = performance.now();
            if (this.active) {
                this.ensureAssetsLoaded();
            }
            if (typeof requestUpdate === "function") requestUpdate();
            return this.active;
        }

        getCowTexUrl(entityId) {
            const idx = Math.abs((Number(entityId) || 0)) % COW_TEX_URLS.length;
            return COW_TEX_URLS[idx];
        }

        getCowTint(entityId) {
            const idx = Math.abs((Number(entityId) || 0) * 7) % COW_TINTS.length;
            return COW_TINTS[idx];
        }

        getCowGlTexture(gl, entityId) {
            if (!gl) return null;
            const idx = Math.abs((Number(entityId) || 0)) % COW_TEX_URLS.length;
            if (this._glTextures[idx]) return this._glTextures[idx];
            if (!this._glTexRequested[idx]) {
                this._glTexRequested[idx] = true;
                const img = new Image();
                img.crossOrigin = "anonymous";
                img.onload = () => {
                    try {
                        const tex = gl.createTexture();
                        gl.bindTexture(gl.TEXTURE_2D, tex);
                        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
                        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
                        gl.generateMipmap(gl.TEXTURE_2D);
                        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
                        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
                        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
                        this._glTextures[idx] = tex;
                        if (typeof requestUpdate === "function") requestUpdate();
                    } catch (e) {
                        console.warn("[CowMode] Texture upload failed:", e);
                    }
                };
                img.src = COW_TEX_URLS[idx];
            }
            return null;
        }

        _buildGlMeshFromJson(gl, data) {
            if (!gl || !data || !data.v || !data.i) return null;
            const vArr = data.v;
            const nArr = data.n || null;
            const uvArr = data.uv || null;
            const iArr = data.i;
            const vCount = (vArr.length / 3) | 0;
            if (vCount <= 0 || iArr.length <= 0) return null;

            // Interleave [px,py,pz, nx,ny,nz] (6 floats = 24 bytes/vert) matching entities3d.renderSingleMesh!
            const interleaved = new Float32Array(vCount * 6);
            for (let k = 0; k < vCount; k++) {
                const o6 = k * 6;
                const o3 = k * 3;
                interleaved[o6]     = vArr[o3];
                interleaved[o6 + 1] = vArr[o3 + 1];
                interleaved[o6 + 2] = vArr[o3 + 2];
                interleaved[o6 + 3] = nArr ? nArr[o3]     : 0.0;
                interleaved[o6 + 4] = nArr ? nArr[o3 + 1] : 1.0;
                interleaved[o6 + 5] = nArr ? nArr[o3 + 2] : 0.0;
            }

            const vbo = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
            gl.bufferData(gl.ARRAY_BUFFER, interleaved, gl.STATIC_DRAW);

            let uvbo = null;
            if (uvArr && uvArr.length === vCount * 2) {
                uvbo = gl.createBuffer();
                gl.bindBuffer(gl.ARRAY_BUFFER, uvbo);
                gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvArr), gl.STATIC_DRAW);
            }

            const ibo = gl.createBuffer();
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(iArr), gl.STATIC_DRAW);

            return {
                vertexBuffer: vbo,
                uvBuffer: uvbo,
                indexBuffer: ibo,
                indexCount: iArr.length,
                indexType: gl.UNSIGNED_INT,
                isMultiPart: false
            };
        }

        ensureAssetsLoaded() {
            if (this._loadingStarted) return;
            this._loadingStarted = true;
            const gl = (typeof renderer3d !== "undefined" && renderer3d) ? renderer3d.gl : null;

            // Preload infantry cow binary via entities3dRenderer's own modular cache
            if (typeof entities3dRenderer !== "undefined" && entities3dRenderer && typeof entities3dRenderer.fetchModularMeshAsync === "function") {
                entities3dRenderer.fetchModularMeshAsync("cow_infantry", true);
            }

            const fetchJsonMesh = (url, onReady) => {
                fetch(url)
                    .then((r) => (r.ok ? r.json() : null))
                    .then((json) => {
                        const g = (typeof renderer3d !== "undefined" && renderer3d) ? renderer3d.gl : gl;
                        if (json && g) {
                            onReady(this._buildGlMeshFromJson(g, json));
                            if (typeof requestUpdate === "function") requestUpdate();
                        }
                    })
                    .catch(() => {});
            };

            fetchJsonMesh("models_3d/cow_vehicle_base.json", (m) => { this._cowBaseMesh = m; });
            fetchJsonMesh("models_3d/cow_dead.json", (m) => { this._cowDeadMesh = m; });

            for (const pName of COW_PART_NAMES) {
                fetchJsonMesh(`models_3d/cow_parts/${pName}.json`, (m) => {
                    this._partMeshes[pName] = m;
                });
            }
        }

        classifyVehicle(v, meshKey) {
            const raw = `${meshKey || ""} ${(v && v.name) || ""} ${(v && v.templateName) || ""}`.toLowerCase();

            // 1. Aircraft (Jets vs Attack Helis vs Transport Helis)
            if ((v && v.isFlyingVehicle) || /_(jet|ahe|the)_/.test(raw) || /(heli|chopper|jet|apache|chinook|blackhawk|uh60|uh1|mi8|mi24|mi28|ka52|f15|f16|f18|a10|su25|su27|mig|harrier|mirage|tornado|mv22)/.test(raw)) {
                if (/_jet_/.test(raw) || /(jet|f15|f16|f18|a10|a4|su22|su25|su27|su30|mig|harrier|mirage|tornado|j10|f4|p51|p47|bf109|spitfire|dagger|a1h)/.test(raw)) {
                    return "jet";
                }
                if (/_ahe_/.test(raw) || /(apache|ah1|ah6|cobra|mi24|mi28|ka52|z10|tiger|havoc|hind|kiowa|mangusta|rooivalk|oh6)/.test(raw)) {
                    return "ahe";
                }
                return "the";
            }

            // 2. Stationary / AA / Mortar
            if ((v && v.ns_isStationaryWeapon) || /_aav_/.test(raw) || /(shilka|tunguska|avenger|zsu|spaa|mortar|tow_tripod|kornet|zu23|bofors|flak|aa_)/.test(raw)) {
                return "aa";
            }

            // 3. Boats
            if (/_shp_/.test(raw) || /(boat|rib|rhib|lcvp|pbr|sampan|dinghy|zodiac|ship)/.test(raw)) {
                return "boat";
            }

            // 4. Tanks (MBT)
            if (/_tnk_/.test(raw) || /(m1a2|m1a1|t72|t90|t62|t55|t34|leo2|leopard|challenger|merkava|type98|type99|sherman|panzer|m48|m4a3|m10|tank)/.test(raw)) {
                return "tank";
            }

            // 5. APC / IFV
            if (/_(ifv|apc|atm)_/.test(raw) || /(bradley|m2a2|bmp|btr|stryker|lav25|aavp7|warrior|scimitar|marder|puma|cv90|wz551|wz550|bmd|m113|mtlb|spartan|fv432|coyote|boxer|vab|amx10|pizarro|bvp)/.test(raw)) {
                return "ifv";
            }

            // 6. Logistics Trucks
            if (/(logistics|logi|supply_truck)/.test(raw)) {
                return "logi";
            }

            // 7. Infantry Transport Trucks
            if (/_trk_/.test(raw) || /(truck|ural|kamaz|m35|mtvr|unimog|opel|man_|cargo)/.test(raw)) {
                return "trans_truck";
            }

            // 8. Jeeps / Technicals / Recon (armed vs unarmed)
            if (/(crows|mg|dshk|spg|tow|atgm|aa|gun|armored|brdm|fennek|humvee_m2)/.test(raw)) {
                return "jeep_armed";
            }
            return "jeep";
        }

        getVehicleRecipe(cat) {
            switch (cat) {
                case "tank":
                    return {
                        cowScale: [2.25, 2.05, 2.35],
                        cowLiftY: 0.24,
                        parts: [
                            // 6 tank road wheels (3 per side)
                            { part: "wheel", pos: [-1.10, 0.44, -1.35], scale: [1.1, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 1.10, 0.44, -1.35], scale: [1.1, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [-1.10, 0.44,  0.00], scale: [1.1, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 1.10, 0.44,  0.00], scale: [1.1, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [-1.10, 0.44,  1.35], scale: [1.1, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 1.10, 0.44,  1.35], scale: [1.1, 1.0, 1.0], spin: "wheel" },
                            // Big tank cannon mounted on cow's head/back!
                            { part: "tank_turret", pos: [0.0, 2.75, -0.45], scale: [1.15, 1.15, 1.15], turret: true }
                        ]
                    };
                case "ifv":
                    return {
                        cowScale: [1.95, 1.85, 2.15],
                        cowLiftY: 0.24,
                        parts: [
                            { part: "wheel", pos: [-0.95, 0.46, -1.25], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 0.95, 0.46, -1.25], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [-0.95, 0.46,  0.05], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 0.95, 0.46,  0.05], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [-0.95, 0.46,  1.25], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 0.95, 0.46,  1.25], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            // Bushmaster autocannon + dual ATGM launcher pod!
                            { part: "apc_turret", pos: [0.0, 2.45, -0.35], scale: [1.10, 1.10, 1.10], turret: true }
                        ]
                    };
                case "logi":
                    return {
                        cowScale: [1.85, 1.75, 2.25],
                        cowLiftY: 0.26,
                        parts: [
                            { part: "wheel", pos: [-0.92, 0.48, -1.20], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 0.92, 0.48, -1.20], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [-0.92, 0.48,  0.55], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 0.92, 0.48,  0.55], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [-0.92, 0.48,  1.65], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 0.92, 0.48,  1.65], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            // Logistics canvas tarp + strapped supply crates!
                            { part: "logi_tarp", pos: [0.0, 1.95, 0.35], scale: [1.05, 1.05, 1.10] }
                        ]
                    };
                case "trans_truck":
                    return {
                        cowScale: [1.85, 1.75, 2.25],
                        cowLiftY: 0.26,
                        parts: [
                            { part: "wheel", pos: [-0.92, 0.48, -1.20], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 0.92, 0.48, -1.20], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [-0.92, 0.48,  0.95], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "wheel", pos: [ 0.92, 0.48,  0.95], scale: [1.0, 1.0, 1.0], spin: "wheel" },
                            { part: "trans_bed", pos: [0.0, 1.90, 0.35], scale: [1.05, 1.00, 1.05] }
                        ]
                    };
                case "ahe":
                    return {
                        cowScale: [2.00, 1.85, 2.45],
                        cowLiftY: 0.0,
                        parts: [
                            { part: "heli_main_rotor",  pos: [0.0, 2.55, -0.10], scale: [1.15, 1.0, 1.15], spin: "rotorY" },
                            { part: "heli_tail_rotor",  pos: [0.35, 2.15, 2.60], scale: [1.0, 1.0, 1.0],   spin: "rotorX" },
                            { part: "heli_rocket_pods", pos: [0.0, 1.55, -0.25], scale: [1.10, 1.10, 1.10] }
                        ]
                    };
                case "the":
                    return {
                        cowScale: [2.15, 2.00, 2.65],
                        cowLiftY: 0.0,
                        parts: [
                            { part: "heli_main_rotor", pos: [0.0, 2.75, -0.10], scale: [1.30, 1.0, 1.30], spin: "rotorY" },
                            { part: "heli_tail_rotor", pos: [0.40, 2.25, 2.85], scale: [1.1, 1.1, 1.1],   spin: "rotorX" }
                        ]
                    };
                case "jet":
                    return {
                        cowScale: [2.05, 1.75, 2.75],
                        cowLiftY: 0.0,
                        parts: [
                            { part: "jet_wings", pos: [0.0, 1.65, 0.10], scale: [1.35, 1.25, 1.35] }
                        ]
                    };
                case "boat":
                    return {
                        cowScale: [1.65, 1.45, 1.85],
                        cowLiftY: 0.15,
                        parts: [
                            { part: "boat_hull", pos: [0.0, 0.15, 0.0], scale: [1.25, 1.20, 1.35] }
                        ]
                    };
                case "aa":
                    return {
                        cowScale: [1.55, 1.45, 1.65],
                        cowLiftY: 0.15,
                        parts: [
                            { part: "aa_launcher", pos: [0.0, 1.90, 0.0], scale: [1.05, 1.05, 1.05], turret: true }
                        ]
                    };
                case "jeep_armed":
                    return {
                        cowScale: [1.48, 1.38, 1.68],
                        cowLiftY: 0.22,
                        parts: [
                            { part: "wheel", pos: [-0.76, 0.42, -0.95], scale: [0.88, 0.88, 0.88], spin: "wheel" },
                            { part: "wheel", pos: [ 0.76, 0.42, -0.95], scale: [0.88, 0.88, 0.88], spin: "wheel" },
                            { part: "wheel", pos: [-0.76, 0.42,  0.90], scale: [0.88, 0.88, 0.88], spin: "wheel" },
                            { part: "wheel", pos: [ 0.76, 0.42,  0.90], scale: [0.88, 0.88, 0.88], spin: "wheel" },
                            { part: "mg_turret", pos: [0.0, 1.88, 0.05], scale: [1.05, 1.05, 1.05], turret: true }
                        ]
                    };
                case "jeep":
                default:
                    return {
                        cowScale: [1.45, 1.35, 1.65],
                        cowLiftY: 0.22,
                        parts: [
                            { part: "wheel", pos: [-0.74, 0.42, -0.95], scale: [0.88, 0.88, 0.88], spin: "wheel" },
                            { part: "wheel", pos: [ 0.74, 0.42, -0.95], scale: [0.88, 0.88, 0.88], spin: "wheel" },
                            { part: "wheel", pos: [-0.74, 0.42,  0.90], scale: [0.88, 0.88, 0.88], spin: "wheel" },
                            { part: "wheel", pos: [ 0.74, 0.42,  0.90], scale: [0.88, 0.88, 0.88], spin: "wheel" }
                        ]
                    };
            }
        }

        /**
         * Renders a vehicle as a scaled PR cow + its category mechanical attachments!
         */
        renderCowVehicle(ent3d, v, meshKey, modelMatrix, viewMatrix, projectionMatrix, teamCol, isSelected, turretRelYawRad, allowTex, allowXray, hideHull, animState, turretPitchRad) {
            this.ensureAssetsLoaded();
            const gl = (typeof renderer3d !== "undefined" && renderer3d) ? renderer3d.gl : null;
            if (!gl || !this._cowBaseMesh) return false;

            const cat = this.classifyVehicle(v, meshKey);
            const recipe = this.getVehicleRecipe(cat);
            const vId = Number((v && v.id != null) ? v.id : 0);

            // 1. Render main scaled Cow body (with real PR cow texture!)
            if (!hideHull) {
                const cowMat = mat4.clone(modelMatrix);
                if (recipe.cowLiftY) {
                    mat4.translate(cowMat, cowMat, [0, recipe.cowLiftY, 0]);
                }
                mat4.scale(cowMat, cowMat, recipe.cowScale);

                const cowTex = this.getCowGlTexture(gl, vId);
                const tint = cowTex ? this.getCowTint(vId) : teamCol;
                if (ent3d.uMaterialSpec !== null) gl.uniform1f(ent3d.uMaterialSpec, 0.08);
                ent3d.renderSingleMesh(this._cowBaseMesh, cowMat, viewMatrix, projectionMatrix, tint, isSelected, 0.0, true, allowXray, false, cowTex, null, 0.0);
            }

            // 2. Render category mechanical attachments (wheels, rotors, turrets, wings, tarp, etc.)
            const wheelPhase = (animState && animState.wheelPhase) ? animState.wheelPhase : 0.0;
            const rotorPhase = (animState && animState.rotorPhase) ? animState.rotorPhase : 0.0;
            if (ent3d.uMaterialSpec !== null) gl.uniform1f(ent3d.uMaterialSpec, 0.55);

            for (let i = 0; i < recipe.parts.length; i++) {
                const spec = recipe.parts[i];
                const pMesh = this._partMeshes[spec.part];
                if (!pMesh) continue;

                const pMat = mat4.clone(modelMatrix);
                mat4.translate(pMat, pMat, spec.pos);
                if (spec.turret) {
                    if (turretRelYawRad) mat4.rotateY(pMat, pMat, turretRelYawRad);
                    if (turretPitchRad)  mat4.rotateX(pMat, pMat, turretPitchRad);
                } else if (spec.spin === "wheel") {
                    mat4.rotateX(pMat, pMat, wheelPhase);
                } else if (spec.spin === "rotorY") {
                    mat4.rotateY(pMat, pMat, rotorPhase);
                } else if (spec.spin === "rotorX") {
                    mat4.rotateX(pMat, pMat, rotorPhase * 2.2);
                }
                if (spec.scale) {
                    mat4.scale(pMat, pMat, spec.scale);
                }

                const pCol = PART_COLORS[spec.part] || [0.30, 0.32, 0.28];
                ent3d.renderSingleMesh(pMesh, pMat, viewMatrix, projectionMatrix, pCol, isSelected, 0.0, false, allowXray, false, null, null, 0.0);
            }

            return true;
        }

        /**
         * Renders a destroyed vehicle wreck as a charred dead PR cow!
         */
        renderCowWreck(ent3d, w, modelMat, viewMatrix, projectionMatrix) {
            this.ensureAssetsLoaded();
            const gl = (typeof renderer3d !== "undefined" && renderer3d) ? renderer3d.gl : null;
            if (!gl || !this._cowDeadMesh) return false;

            const deadMat = mat4.clone(modelMat);
            mat4.scale(deadMat, deadMat, [1.85, 1.85, 1.85]);

            const cowTex = this.getCowGlTexture(gl, (w && w.id) || 0);
            const charredColor = [0.22, 0.20, 0.18];
            ent3d.renderSingleMesh(this._cowDeadMesh, deadMat, viewMatrix, projectionMatrix, charredColor, false, 0.0, true, false, false, cowTex, null, 0.0);
            return true;
        }
    }

    if (typeof window !== "undefined") {
        window._cowMode = false;
        window.cowMode = new CowModeManager();
    }
})();
