/**
 * rts_debug.js — AlcatraZ RTS Debug Sandbox on test_airfield
 *
 * Launches a complete, symmetrical 50v50 US vs RU RTS testing ground on test_airfield
 * with zero .PRdemo file required:
 * - 5 AAS Capture Points (-450, -225, 0, +225, +450)
 * - Symmetrical combined-arms rosters (MBT, IFV, APC, 2x Logi, Trans, Jeep, Trans Heli, Attack Heli, Jet + 8-man PR squads)
 * - Real 3D Obstacles: Walled Compound with 4m Gate (CP2), Enterable Buildings + Solid Apartments (CP3),
 *   Dense 28-Tree Forest (CP4), and HESCO/Wall Cover
 * - Live Debug Toolbar: 3D Path/OBB/Tree Overlay, Reveal Fog, Pause AI, Quick Teleports,
 *   Drop Crate, Down Soldier (Medic Test), Tank vs Tank, Kill Selected (Respawn Test), Reset.
 */
(function () {
    "use strict";

    class RTSDebugSandbox {
        constructor() {
            this.active = false;
            this.revealAll = false;
            this.pauseAI = false;
            this.showDebug3D = true;
            this._toolbarEl = null;
        }

        /**
         * Injects a rich, deterministic set of PR obstacles, enterable buildings,
         * a gated compound, and a forest into buildingHeightmap + buildings3dRenderer + rtsBuildings + rtsPathing.
         */
        _injectSandboxObstacles() {
            if (typeof buildingHeightmap === "undefined" || !buildingHeightmap) return;

            const groundAt = (x, z) => (typeof heightmap !== "undefined" && heightmap && heightmap.initialized)
                ? heightmap.getHeightFromCoords(x, z)
                : 96;

            // Reset any prior custom sandbox objects cleanly
            buildingHeightmap.initialized = true;
            buildingHeightmap._mapKey = "test_airfield_rts_debug";
            buildingHeightmap.obbs = [];
            buildingHeightmap.spatialGrid = new Map();

            const addObb = (name, x, z, w, l, h, yaw = 0, isVeg = false, enterable = false) => {
                const gy = groundAt(x, z);
                const obb = {
                    id: buildingHeightmap.obbs.length,
                    name,
                    x, y: gy, z,
                    yaw,
                    width: w, length: l, height: h,
                    pitch: 0, roll: 0,
                    realWidth: w, realLength: l,
                    scaleX: 1, scaleZ: 1,
                    halfW: w * 0.5,
                    halfL: l * 0.5,
                    minY: gy,
                    maxY: gy + h,
                    hidden: false,
                    customPolygon: null,
                    ignoreLOS: false,
                    isVegetation: isVeg,
                    isCustom: true,
                    _rtsDebugEnterable: enterable,
                    mesh3d: null
                };
                buildingHeightmap.obbs.push(obb);
                if (typeof buildingHeightmap._rasterizeObb === "function") {
                    buildingHeightmap._rasterizeObb(obb);
                }
                return obb;
            };

            // 1. CP 2 (-225, 0): Walled Compound with 4m East & West Gates (tests 1.5m Micro A* through gates!)
            addObb("hesco_wall_north", -225, 24, 48, 2.2, 3.2, 0, false, false);
            addObb("hesco_wall_south", -225, -24, 48, 2.2, 3.2, 0, false, false);
            // West wall split with 4.5m gate gap at z = [-2.25 .. +2.25]
            addObb("fence_west_top", -249, 13.5, 1.6, 22, 3.2, 0, false, false);
            addObb("fence_west_bot", -249, -13.5, 1.6, 22, 3.2, 0, false, false);
            // East wall split with 4.5m gate gap at z = [-2.25 .. +2.25]
            addObb("fence_east_top", -201, 13.5, 1.6, 22, 3.2, 0, false, false);
            addObb("fence_east_bot", -201, -13.5, 1.6, 22, 3.2, 0, false, false);
            // Enterable guardhouse inside CP2 compound
            addObb("sandbox_house_cp2", -225, 10, 12, 10, 7.5, 0, false, true);

            // 2. CP 3 (0, 0): Central Town — Solid Apartment Blocks + Enterable Tactical Buildings!
            addObb("apartment_block_north", -24, 28, 26, 12, 16, 0, false, false);
            addObb("apartment_block_south", 24, -28, 26, 12, 16, 0, false, false);
            addObb("warehouse_west", -36, -16, 18, 12, 10, 15, false, false);
            addObb("warehouse_east", 36, 16, 18, 12, 10, -15, false, false);
            // Certified enterable 2-story houses around CP3 for garrison/exit testing
            addObb("sandbox_enterable_center_w", -14, -4, 13, 11, 8.5, 0, false, true);
            addObb("sandbox_enterable_center_e", 14, 6, 13, 11, 8.5, 90, false, true);
            addObb("sandbox_enterable_center_n", 4, 24, 12, 10, 7.5, 0, false, true);
            // Street cover HESCOs
            addObb("hesco_cover_1", 0, -12, 8, 2.0, 2.4, 0, false, false);
            addObb("hesco_cover_2", 0, 12, 8, 2.0, 2.4, 20, false, false);

            // 3. CP 4 (+225, 0): Dense 28-Tree Forest + Enterable Cabin (tests vehicle tree-weaving!)
            const treeOffsets = [
                [-34, -28], [-22, -32], [-10, -24], [6, -30], [20, -26], [34, -22],
                [-38, -10], [-24, -12], [-12, -8], [10, -14], [24, -10], [38, -8],
                [-32, 6], [-18, 8], [-6, 12], [8, 10], [22, 6], [36, 12],
                [-36, 24], [-22, 22], [-8, 28], [6, 24], [20, 28], [32, 22],
                [-16, -20], [16, -20], [-14, 18], [16, 18]
            ];
            for (let ti = 0; ti < treeOffsets.length; ti++) {
                addObb(`fir_tall_${ti}`, 225 + treeOffsets[ti][0], treeOffsets[ti][1], 5.5, 5.5, 16, (ti * 37) % 360, true, false);
            }
            addObb("sandbox_forest_cabin", 225, 0, 11, 9, 6.5, 0, false, true);

            // 4. CP 1 (-450, 0) & CP 5 (+450, 0): Symmetrical Hangars & Enterable Control Towers
            addObb("mi_hangar_west", -450, 26, 26, 18, 11, 0, false, false);
            addObb("sandbox_tower_west", -432, -16, 10, 10, 9.5, 0, false, true);
            addObb("mi_hangar_east", 450, -26, 26, 18, 11, 0, false, false);
            addObb("sandbox_tower_east", 432, 16, 10, 10, 9.5, 0, false, true);

            // Rebuild visual 3D boxes if buildings3dRenderer exists
            if (typeof buildings3dRenderer !== "undefined" && buildings3dRenderer && typeof buildings3dRenderer.rebuildBuffers === "function") {
                try { buildings3dRenderer.rebuildBuffers(); } catch (_) {}
            }

            // Register our certified enterable buildings into rtsBuildings!
            if (window.rtsBuildings) {
                window.rtsBuildings.enterableBuildings = [];
                window.rtsBuildings.byId = new Map();
                for (let i = 0; i < buildingHeightmap.obbs.length; i++) {
                    const ob = buildingHeightmap.obbs[i];
                    if (!ob._rtsDebugEnterable) continue;
                    const gy = groundAt(ob.x, ob.z);
                    const slots = [];
                    const hw = ob.halfW * 0.62, hl = ob.halfL * 0.62;
                    // Ground floor + 2nd floor window firing slots
                    const floors = [gy + 0.3, gy + 3.6];
                    for (const fy of floors) {
                        slots.push({ x: ob.x - hw, y: fy, z: ob.z - hl });
                        slots.push({ x: ob.x + hw, y: fy, z: ob.z - hl });
                        slots.push({ x: ob.x - hw, y: fy, z: ob.z + hl });
                        slots.push({ x: ob.x + hw, y: fy, z: ob.z + hl });
                    }
                    const rec = {
                        id: `DBG_B_${ob.id}`,
                        name: ob.name,
                        x: ob.x, y: gy, z: ob.z,
                        radius: Math.max(ob.halfW, ob.halfL) + 2.0,
                        capacity: 8,
                        occupants: [],
                        garrisonTeam: 0,
                        doors: [
                            { x: ob.x, y: gy, z: ob.z + ob.halfL + 1.8 },
                            { x: ob.x, y: gy, z: ob.z - ob.halfL - 1.8 }
                        ],
                        slots
                    };
                    window.rtsBuildings.enterableBuildings.push(rec);
                    window.rtsBuildings.byId.set(rec.id, rec);
                }
            }

            // Rebuild 2-level hybrid A* pathfinding navgrid & spatial buckets from our sandbox OBBs!
            if (window.rtsPathing) {
                window.rtsPathing.rebuildFromMap();
            }
        }

        /**
         * Builds the symmetrical 50v50 US vs RU snapshot for test_airfield (5 AAS flags + 2 Mains).
         */
        _buildSandboxSnapshot() {
            const groundAt = (x, z) => (typeof heightmap !== "undefined" && heightmap && heightmap.initialized)
                ? heightmap.getHeightFromCoords(x, z)
                : 96;
            const gy = groundAt(0, 0);

            const makeLineup = (fac, sideX, rotDeg, teamIdx) => {
                const isUs = (fac === "us");
                const list = isUs ? [
                    { k: "us_tnk_m1a2", dx: 22, dz: 14 },
                    { k: "us_ifv_m2a2", dx: 22, dz: -14 },
                    { k: "us_apc_lav25", dx: 22, dz: 0 },
                    { k: "us_trk_logistics", dx: 6, dz: 16 },
                    { k: "us_trk_logistics", dx: 6, dz: 4 },
                    { k: "us_trk_m35", dx: 6, dz: -10 },
                    { k: "us_jep_hmmwv_crows", dx: 6, dz: -22 },
                    { k: "us_the_uh60", dx: -24, dz: 18 },
                    { k: "us_ahe_ah64", dx: -24, dz: -18 },
                    { k: "us_jet_a10a", dx: -52, dz: 0 }
                ] : [
                    { k: "ru_tnk_t90a", dx: -22, dz: 14 },
                    { k: "ru_ifv_bmp3", dx: -22, dz: -14 },
                    { k: "ru_apc_btr80", dx: -22, dz: 0 },
                    { k: "ru_trk_logistics", dx: -6, dz: 16 },
                    { k: "ru_trk_logistics", dx: -6, dz: 4 },
                    { k: "ru_trk_ural4320", dx: -6, dz: -10 },
                    { k: "ru_jep_vodnik", dx: -6, dz: -22 },
                    { k: "ru_the_mi8", dx: 24, dz: 18 },
                    { k: "ru_ahe_mi28", dx: 24, dz: -18 },
                    { k: "ru_jet_su25", dx: 52, dz: 0 }
                ];
                return list.map((it) => ({
                    Key: it.k,
                    Team: teamIdx, // PR Map Gallery convention: 0 = Team 1 (OpFor), 1 = Team 2 (BluFor)
                    InitialDelay: 0,
                    RespawnDelay: 60,
                    Position: { X: sideX + it.dx, Y: gy, Z: it.dz },
                    Rotation: { X: rotDeg, Y: 0, Z: 0 }
                }));
            };

            const galleryLayout = {
                Mode: "gpm_cq",
                Size: 64,
                Team: [
                    { Code: "ru", Name: "Russian Forces (Debug)", Tickets: 600 },
                    { Code: "us", Name: "US Army (Debug)", Tickets: 600 }
                ],
                ControlPoints: [
                    { Name: "OpFor Main (East)", Team: 1, UnableToChangeTeam: true, Radius: 90, Position: { X: 740, Y: gy, Z: 0 } },
                    { Name: "BluFor Main (West)", Team: 2, UnableToChangeTeam: true, Radius: 90, Position: { X: -740, Y: gy, Z: 0 } }
                ],
                Assets: [
                    ...makeLineup("ru", 740, 270, 0),
                    ...makeLineup("us", -740, 90, 1)
                ]
            };

            const flags = [
                { id: 1, team: 2, X: -450, Y: gy, Z: 0, Radius: 42 },
                { id: 2, team: 0, X: -225, Y: gy, Z: 0, Radius: 42 },
                { id: 3, team: 0, X: 0, Y: gy, Z: 0, Radius: 46 },
                { id: 4, team: 0, X: 225, Y: gy, Z: 0, Radius: 42 },
                { id: 5, team: 1, X: 450, Y: gy, Z: 0, Radius: 42 }
            ];

            const dodList = [
                { team: 2, inverted: 0, points: [[640, -110], [860, -110], [860, 110], [640, 110]] },
                { team: 1, inverted: 0, points: [[-860, -110], [-640, -110], [-640, 110], [-860, 110]] }
            ];

            return {
                mapName: "test_airfield",
                gameMode: "gpm_cq",
                layer: "64",
                bluForTeam: "us",
                opForTeam: "ru",
                galleryLayout,
                flags,
                dodList,
                vehicles: [],
                players: [],
                initialVehicleSpawns: []
            };
        }

        _startSandboxNow() {
            this.active = true;
            this.revealAll = false;
            this.pauseAI = false;
            this.showDebug3D = true;

            if (typeof Stop === "function") Stop();
            if (typeof MapSize !== "undefined") MapSize = 2;
            if (typeof MapName !== "undefined") MapName = "test_airfield";
            if (typeof GameMode !== "undefined") GameMode = "gpm_cq";
            if (typeof Layer !== "undefined") Layer = 64;
            if (typeof BluForTeam !== "undefined") BluForTeam = "us";
            if (typeof OpForTeam !== "undefined") OpForTeam = "ru";

            if (typeof setViewportMode === "function" && typeof VIEWPORT_3D_FREE !== "undefined") {
                setViewportMode(VIEWPORT_3D_FREE, false);
            }

            const eng = window.rtsEngine;
            if (eng) {
                eng._captureSnapshot();
                window.RTS_ACTIVE = true;
                for (const id of eng._hiddenDomIds) {
                    const el = document.getElementById(id);
                    if (el) el.style.display = "none";
                }
                const dbgPanel = document.getElementById("debugLabPanel");
                if (dbgPanel) dbgPanel.style.display = "none";
                const dbgReopen = document.getElementById("debugLabReopenBtn");
                if (dbgReopen) dbgReopen.style.display = "none";
            }

            if (typeof options_FirstPersonView !== "undefined") options_FirstPersonView = false;
            if (typeof options_CameraTracking !== "undefined") options_CameraTracking = false;

            this._injectSandboxObstacles();
            if (window.rtsCamera) window.rtsCamera.bindEvents();
            if (window.rtsCombat) window.rtsCombat.clear();
            if (window.rtsFog) window.rtsFog.clear();
            if (window.rtsAI) window.rtsAI.reset();
            if (eng) eng._installHooks();

            const snap = this._buildSandboxSnapshot();
            window.rtsState.initializeMatchFromSnapshot(snap, 2, "black");

            // Name the 5 test AAS flags clearly
            const names = ["CP 1: West Hangar", "CP 2: Gate Compound", "CP 3: Central Town", "CP 4: Forest Ambush", "CP 5: East Hangar"];
            for (let i = 0; i < window.rtsState.flags.length && i < names.length; i++) {
                window.rtsState.flags[i].name = names[i];
            }

            if (typeof isPlaying !== "undefined") isPlaying = true;
            if (window.rtsUI) window.rtsUI.mountHUD();
            this.mountToolbar();

            // Focus camera on BluFor Main looking East toward the 5 CPs
            if (window.rtsCamera) {
                window.rtsCamera.focusOnWorld(-740, 0, 210, -90);
            }
            if (window.rtsUI) {
                window.rtsUI.showToast("RTS Debug Sandbox loaded on test_airfield (US vs RU, 5 CPs, Gates, Town & Forest)");
            }
            if (typeof requestUpdate === "function") requestUpdate();
        }

        launch() {
            // If test_airfield heightmap is already loaded, start immediately!
            const alreadyAirfield = (typeof MapName !== "undefined" && String(MapName).toLowerCase() === "test_airfield" &&
                typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
            if (alreadyAirfield) {
                this._startSandboxNow();
                return;
            }

            // Otherwise load test_airfield via DebugLab's binary empty demo loader!
            if (window.DebugLab && typeof window.DebugLab.launchAssetMuseum === "function") {
                const origHook = window._onDebugDemoLoaded;
                window.DebugLab.launchAssetMuseum("ground");
                window._onDebugDemoLoaded = () => {
                    window._onDebugDemoLoaded = origHook || null;
                    if (window.debugLabState) window.debugLabState.active = false;
                    setTimeout(() => this._startSandboxNow(), 80);
                };
            } else {
                this._startSandboxNow();
            }
        }

        teardown() {
            this.active = false;
            this.revealAll = false;
            this.pauseAI = false;
            if (this._toolbarEl) {
                this._toolbarEl.remove();
                this._toolbarEl = null;
            }
        }

        mountToolbar() {
            if (this._toolbarEl) this._toolbarEl.remove();
            const el = document.createElement("div");
            el.id = "rtsDebugToolbar";
            el.style.cssText = "position:fixed; left:10px; top:56px; z-index:9100; width:240px; background:rgba(14,22,22,0.94); border:1px solid #4c756f; border-radius:4px; padding:8px; color:#e6efed; font-family:'Segoe UI',Arial,sans-serif; font-size:11px; display:flex; flex-direction:column; gap:6px; pointer-events:auto;";
            document.body.appendChild(el);
            this._toolbarEl = el;
            this.refreshToolbar();
        }

        refreshToolbar() {
            const el = this._toolbarEl;
            if (!el) return;
            el.innerHTML = `
                <div style="font-weight:800; color:#8ef2c4; border-bottom:1px solid #2e4542; padding-bottom:4px; display:flex; justify-content:space-between;">
                    <span>RTS DEBUG // TEST AIRFIELD</span>
                </div>
                <div style="display:flex; gap:4px; flex-wrap:wrap;">
                    <button id="rtsDbgOverlay" type="button" class="rts-btn ${this.showDebug3D ? "active" : ""}">3D OBBs: ${this.showDebug3D ? "ON" : "OFF"}</button>
                    <button id="rtsDbgFog" type="button" class="rts-btn ${this.revealAll ? "active" : ""}">REVEAL ALL: ${this.revealAll ? "ON" : "OFF"}</button>
                    <button id="rtsDbgAI" type="button" class="rts-btn ${this.pauseAI ? "active" : ""}">AI: ${this.pauseAI ? "PAUSED" : "ON"}</button>
                </div>
                <div style="font-size:10px; color:#95b3ae; font-weight:700;">JUMP TO TEST ZONES:</div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px;">
                    <button id="rtsDbgGoBlu" type="button" class="rts-btn">BluFor Main</button>
                    <button id="rtsDbgGoOpf" type="button" class="rts-btn">OpFor Main</button>
                    <button id="rtsDbgGoCP2" type="button" class="rts-btn">CP2 Gate</button>
                    <button id="rtsDbgGoCP3" type="button" class="rts-btn">CP3 Town</button>
                    <button id="rtsDbgGoCP4" type="button" class="rts-btn">CP4 Forest</button>
                    <button id="rtsDbgReset" type="button" class="rts-btn danger">Reset Arena</button>
                </div>
                <div style="font-size:10px; color:#95b3ae; font-weight:700;">QUICK MECHANIC TESTS:</div>
                <div style="display:flex; flex-direction:column; gap:4px;">
                    <button id="rtsDbgCrate" type="button" class="rts-btn">Drop 3D Supply Crate Here</button>
                    <button id="rtsDbgDown" type="button" class="rts-btn">Down 1 Soldier (Test Medic)</button>
                    <button id="rtsDbgTankDuel" type="button" class="rts-btn">Stage Tank vs Tank at CP3</button>
                    <button id="rtsDbgKillSel" type="button" class="rts-btn">Kill Selected (Test Respawn)</button>
                </div>
            `;

            document.getElementById("rtsDbgOverlay").onclick = () => { this.showDebug3D = !this.showDebug3D; this.refreshToolbar(); };
            document.getElementById("rtsDbgFog").onclick = () => { this.revealAll = !this.revealAll; this.refreshToolbar(); };
            document.getElementById("rtsDbgAI").onclick = () => { this.pauseAI = !this.pauseAI; this.refreshToolbar(); };
            document.getElementById("rtsDbgGoBlu").onclick = () => window.rtsCamera && window.rtsCamera.focusOnWorld(-740, 0, 170, -90);
            document.getElementById("rtsDbgGoOpf").onclick = () => window.rtsCamera && window.rtsCamera.focusOnWorld(740, 0, 170, 90);
            document.getElementById("rtsDbgGoCP2").onclick = () => window.rtsCamera && window.rtsCamera.focusOnWorld(-225, 0, 115, 0);
            document.getElementById("rtsDbgGoCP3").onclick = () => window.rtsCamera && window.rtsCamera.focusOnWorld(0, 0, 130, 0);
            document.getElementById("rtsDbgGoCP4").onclick = () => window.rtsCamera && window.rtsCamera.focusOnWorld(225, 0, 130, 0);
            document.getElementById("rtsDbgReset").onclick = () => this._startSandboxNow();

            document.getElementById("rtsDbgCrate").onclick = () => {
                const st = window.rtsState;
                const cam = window.rtsCamera;
                if (!st || !cam) return;
                const cx = cam.focusX, cz = cam.focusZ;
                const cy = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized) ? heightmap.getHeightFromCoords(cx, cz) : 96;
                st.crates.push({
                    id: st.nextId++, team: st.playerTeam,
                    x: cx, y: cy, z: cz, dropStartY: cy + 12.0, yawDeg: 0,
                    units: 2, tDrop: st.simTimeSec, dropTime: st.simTimeSec
                });
                if (window.rtsUI) window.rtsUI.showToast("Dropped test 3D Supply Crate (2u)");
            };

            document.getElementById("rtsDbgDown").onclick = () => {
                const st = window.rtsState;
                if (!st) return;
                const sel = window.rtsUnits ? window.rtsUnits.getSelectedUnits() : [];
                const sq = sel.find((u) => u.kind === "squad") || st.units.find((u) => u.team === st.playerTeam && u.kind === "squad");
                const target = sq ? sq.members.find((m) => m.isAlive && m.roleKey !== "medic") : null;
                if (target) {
                    target.state = "downed";
                    target.hp = 0;
                    target.bleedoutTimer = 45.0;
                    if (target.playerObj) { target.playerObj.isAlive = false; target.playerObj.health = 0; }
                    if (window.rtsUI) window.rtsUI.showToast(`Downed ${target.roleKey.toUpperCase()} — Squad Medic will rush to revive`);
                }
            };

            document.getElementById("rtsDbgTankDuel").onclick = () => {
                const st = window.rtsState;
                if (!st || !window.rtsUnits) return;
                const bTank = st.units.find((u) => u.team === 2 && u.kind === "vehicle" && u.veh && u.veh.cat === "tank");
                const rTank = st.units.find((u) => u.team === 1 && u.kind === "vehicle" && u.veh && u.veh.cat === "tank");
                const gy = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized) ? heightmap.getHeightFromCoords(0, 0) : 96;
                if (bTank && bTank.veh && bTank.veh.vehObj) {
                    window.rtsUnits._syncObjPos(bTank.veh.vehObj, -95, gy, 0, 90, true);
                    bTank.order = { type: "attack_move", x: -20, y: gy, z: 0 };
                }
                if (rTank && rTank.veh && rTank.veh.vehObj) {
                    window.rtsUnits._syncObjPos(rTank.veh.vehObj, 95, gy, 0, 270, true);
                    rTank.order = { type: "attack_move", x: 20, y: gy, z: 0 };
                }
                this.revealAll = true;
                this.refreshToolbar();
                if (window.rtsCamera) window.rtsCamera.focusOnWorld(0, 0, 145, 0);
                if (window.rtsUI) window.rtsUI.showToast("Staged M1A2 vs T-90A duel at CP3 Central Town");
            };

            document.getElementById("rtsDbgKillSel").onclick = () => {
                const st = window.rtsState;
                if (!st || !window.rtsUnits) return;
                for (const u of window.rtsUnits.getSelectedUnits()) {
                    if (u.kind === "squad") {
                        const alive = u.members.find((m) => m.isAlive);
                        if (alive) {
                            alive.isAlive = false;
                            alive.state = "ready_to_spawn";
                            alive.respawnTimer = 0;
                            if (alive.playerObj) { alive.playerObj.isAlive = false; alive.playerObj.isJoining = true; }
                        }
                    } else if (u.kind === "vehicle" && u.veh) {
                        u.veh.hp = 0;
                        u.veh.state = "dead_waiting";
                        u.veh.respawnTimer = 10.0;
                        if (u.veh.vehObj) u.veh.vehObj.health = -1;
                    }
                }
                if (window.rtsUI) {
                    window.rtsUI.showToast("Killed selected unit for Respawn test");
                    window.rtsUI.refreshAll();
                }
            };
        }

        /**
         * Draws 3D debug wireframes for obstacle OBBs, tree trunks, and certified enterable buildings!
         */
        emitDebug3D(lr) {
            if (!this.active || !this.showDebug3D || !lr || typeof buildingHeightmap === "undefined" || !buildingHeightmap) return;
            const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
            const groundY = (x, z) => (hasHm ? heightmap.getHeightFromCoords(x, z) : 96) + 0.6;

            for (let i = 0; i < buildingHeightmap.obbs.length; i++) {
                const ob = buildingHeightmap.obbs[i];
                if (!ob || ob.hidden) continue;
                if (ob.isVegetation) {
                    if (typeof lr.add3DSoftTerrainRing === "function") {
                        lr.add3DSoftTerrainRing(ob.x, ob.z, 1.4, 0.35, 0.5, 0.25, 0.85, 0.35, 0.72, 14);
                    }
                    continue;
                }
                const rad = ((ob.yaw || 0) * Math.PI) / 180.0;
                const c = Math.cos(rad), s = Math.sin(rad);
                const hw = ob.halfW || 2, hl = ob.halfL || 2;
                const corners = [
                    [-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]
                ].map(([lx, lz]) => {
                    const wx = ob.x + lx * c - lz * s;
                    const wz = ob.z + lx * s + lz * c;
                    return [wx, groundY(wx, wz), -wz];
                });
                const isEnt = !!ob._rtsDebugEnterable;
                const r = isEnt ? 0.28 : 0.96;
                const g = isEnt ? 1.0 : 0.42;
                const b = isEnt ? 0.56 : 0.28;
                const topH = Math.max(2.0, ob.height || 6.0);
                for (let k = 0; k < 4; k++) {
                    const a = corners[k], bPt = corners[(k + 1) % 4];
                    lr.addLine(a[0], a[1], a[2], bPt[0], bPt[1], bPt[2], r, g, b, 0.90);
                    lr.addLine(a[0], a[1] + topH, a[2], bPt[0], bPt[1] + topH, bPt[2], r, g, b, 0.65);
                    lr.addLine(a[0], a[1], a[2], a[0], a[1] + topH, a[2], r, g, b, 0.65);
                }
            }
        }
    }

    if (typeof window !== "undefined") {
        window.rtsDebug = new RTSDebugSandbox();
    }
})();
