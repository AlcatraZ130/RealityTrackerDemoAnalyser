/**
 * rts_bridge.js — Demo Analyser <-> AlcatraZ RTS Lifecycle, Snapshot/Restore & 3D Overlay Renderer
 */
(function () {
    "use strict";

    class RTSEngineBridge {
        constructor() {
            this._snapshot = null;
            this._origHooks = null;
            this._galleryCache = new Map();
            this._galleryPromise = null;
            this._hiddenDomIds = [
                "menuList", "topRightToolbar", "controlBarContainer", "floaters",
                "debugLabBtn", "debugLabPanel"
            ];
            this._prevIsPlaying = false;
            this._prevViewport = 0;
        }

        async fetchMapGalleryLayout(mapName, gameMode, layer) {
            const mk = String(mapName || "").toLowerCase().trim();
            const gm = String(gameMode || "gpm_cq").toLowerCase().trim();
            const ly = String(layer || "64").trim();
            if (!mk) return null;
            const cacheKey = `${mk}/${gm}_${ly}`;
            if (this._galleryCache.has(cacheKey)) return this._galleryCache.get(cacheKey);

            const tryFetch = async (url) => {
                const ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
                const tid = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;
                try {
                    const resp = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
                    if (!resp.ok) return null;
                    return await resp.json();
                } catch (_) {
                    return null;
                } finally {
                    if (tid) clearTimeout(tid);
                }
            };

            const data = await tryFetch(`https://mapgallery.realitymod.org/json/${encodeURIComponent(mk)}/${encodeURIComponent(gm)}_${encodeURIComponent(ly)}.json`);
            this._galleryCache.set(cacheKey, data || null);
            return data || null;
        }

        get simTimeSec() {
            return window.rtsState ? window.rtsState.simTimeSec : 0;
        }

        _captureSnapshot() {
            const snapPlayers = {};
            if (typeof AllPlayers !== "undefined") {
                for (const k in AllPlayers) snapPlayers[k] = AllPlayers[k];
            }
            const snapVehicles = {};
            if (typeof AllVehicles !== "undefined") {
                for (const k in AllVehicles) snapVehicles[k] = AllVehicles[k];
            }
            const snapFlags = {};
            if (typeof AllFlags !== "undefined") {
                for (const k in AllFlags) snapFlags[k] = AllFlags[k];
            }
            const snapFobs = {};
            if (typeof AllFobs !== "undefined") {
                for (const k in AllFobs) snapFobs[k] = AllFobs[k];
            }
            const snapRallies = {};
            if (typeof AllRallies !== "undefined") {
                for (const k in AllRallies) snapRallies[k] = AllRallies[k];
            }

            const domVis = {};
            for (const id of this._hiddenDomIds) {
                const el = document.getElementById(id);
                if (el) domVis[id] = el.style.display;
            }

            const dodCopy = (typeof currentDODList !== "undefined" && Array.isArray(currentDODList))
                ? currentDODList.map((ca) => ({
                    team: ca.team,
                    inverted: ca.inverted,
                    points: Array.isArray(ca.points) ? ca.points.map((pt) => [pt[0], pt[1]]) : []
                }))
                : [];

            const initVehSpawns = (typeof window !== "undefined" && window.DemoInitialVehicleSpawns)
                ? Object.values(window.DemoInitialVehicleSpawns)
                : [];

            this._snapshot = {
                players: snapPlayers,
                vehicles: snapVehicles,
                initialVehicleSpawns: initVehSpawns,
                flags: snapFlags,
                fobs: snapFobs,
                rallies: snapRallies,
                dodList: dodCopy,
                mapName: (typeof MapName !== "undefined") ? String(MapName || "") : "",
                gameMode: (typeof GameMode !== "undefined") ? String(GameMode || "gpm_cq") : "gpm_cq",
                layer: (typeof Layer !== "undefined") ? String(Layer || "64") : "64",
                bluForTeam: (typeof BluForTeam !== "undefined") ? BluForTeam : "us",
                opForTeam: (typeof OpForTeam !== "undefined") ? OpForTeam : "ru",
                galleryLayout: null,
                viewportMode: (typeof viewportMode !== "undefined") ? viewportMode : 0,
                isPlaying: (typeof isPlaying !== "undefined") ? isPlaying : false,
                options_FirstPersonView: (typeof options_FirstPersonView !== "undefined") ? options_FirstPersonView : false,
                options_CameraTracking: (typeof options_CameraTracking !== "undefined") ? options_CameraTracking : false,
                domVis,
                cameraPos: (typeof renderer3d !== "undefined" && renderer3d && renderer3d.cameraPos) ? [renderer3d.cameraPos[0], renderer3d.cameraPos[1], renderer3d.cameraPos[2]] : null,
                cameraYaw: (typeof renderer3d !== "undefined" && renderer3d) ? renderer3d.cameraYaw : 0,
                cameraPitch: (typeof renderer3d !== "undefined" && renderer3d) ? renderer3d.cameraPitch : 0,
                isTopDown: (typeof renderer3d !== "undefined" && renderer3d) ? renderer3d.isTopDown : false
            };

            if (!this._origHooks) {
                this._origHooks = {
                    getPlayerActionAtTime: window.getPlayerActionAtTime,
                    getPlayerAimState: window.getPlayerAimState,
                    getVehicleAimState: window.getVehicleAimState,
                    getFobBuildProgress: window.getFobBuildProgress,
                    getActivePredictedCrates: window.getActivePredictedCrates,
                    getActiveVehicleWrecks: window.getActiveVehicleWrecks
                };
            }
        }

        _installHooks() {
            window.getPlayerActionAtTime = (playerId, timeSec) => {
                if (!window.RTS_ACTIVE || !window.rtsState) {
                    return this._origHooks.getPlayerActionAtTime ? this._origHooks.getPlayerActionAtTime(playerId, timeSec) : null;
                }
                const s = window.rtsState.soldiers.find((x) => x.id === Number(playerId));
                if (s && s.actionType && timeSec <= s.actionUntil) {
                    return { type: s.actionType, s: timeSec - 0.5, e: s.actionUntil };
                }
                return null;
            };

            window.getPlayerAimState = () => (window.RTS_ACTIVE ? null : (this._origHooks.getPlayerAimState ? this._origHooks.getPlayerAimState(...arguments) : null));
            window.getVehicleAimState = () => (window.RTS_ACTIVE ? null : (this._origHooks.getVehicleAimState ? this._origHooks.getVehicleAimState(...arguments) : null));

            window.getFobBuildProgress = (fobId, timeSec) => {
                if (!window.RTS_ACTIVE || !window.rtsState) {
                    return this._origHooks.getFobBuildProgress ? this._origHooks.getFobBuildProgress(fobId, timeSec) : 1.0;
                }
                const f = window.rtsState.fobs.find((x) => x.id == fobId);
                return f ? f.progress : 1.0;
            };

            window.getActivePredictedCrates = (timeSec) => {
                if (!window.RTS_ACTIVE || !window.rtsState) {
                    return this._origHooks.getActivePredictedCrates ? this._origHooks.getActivePredictedCrates(timeSec) : [];
                }
                return window.rtsState.crates;
            };

            window.getActiveVehicleWrecks = () => {
                if (!window.RTS_ACTIVE || !window.rtsState) {
                    return this._origHooks.getActiveVehicleWrecks ? this._origHooks.getActiveVehicleWrecks(...arguments) : [];
                }
                const out = [];
                for (const v of window.rtsState.vehicles) {
                    if (v.state === "dead_waiting" && v.vehObj) {
                        out.push({
                            vehId: v.id,
                            vehKey: v.tpl,
                            hasBin: true,
                            x: v.vehObj.X,
                            y: v.vehObj.Y,
                            z: v.vehObj.Z,
                            rotDeg: v.vehObj.rotation || 0,
                            pitchRad: 0.08,
                            rollRad: 0.14,
                            inAir: false,
                            destroyed: false,
                            tex: "prwreck_1024x1024_w"
                        });
                    }
                }
                return out;
            };
        }

        openSetupModal() {
            if (typeof Stop === "function") Stop();
            this._captureSnapshot();
            window.RTS_ACTIVE = true;
            if (window.rtsState) window.rtsState.phase = "setup";

            for (const id of this._hiddenDomIds) {
                const el = document.getElementById(id);
                if (el) el.style.display = "none";
            }
            if (typeof $ !== "undefined") {
                $(".ui-dialog-content").each(function () {
                    try { if ($(this).dialog("isOpen")) $(this).dialog("close"); } catch (_) {}
                });
            }

            // Ensure 3D WebGL viewport is active immediately behind the setup modal
            if (typeof setViewportMode === "function" && typeof VIEWPORT_3D_FREE !== "undefined") {
                setViewportMode(VIEWPORT_3D_FREE, false);
            }
            // Pre-fetch exact PR Map Gallery JSON (exact vehicles, positions, rotations, teams & CPs) in background!
            this._galleryPromise = this.fetchMapGalleryLayout(
                this._snapshot.mapName, this._snapshot.gameMode, this._snapshot.layer
            ).then((data) => {
                if (this._snapshot && data) {
                    this._snapshot.galleryLayout = data;
                    // Update modal team buttons live if still on setup screen
                    if (window.rtsState && window.rtsState.phase === "setup" && Array.isArray(data.Team) && data.Team.length >= 2) {
                        const bOpf = document.getElementById("rtsPickOpf");
                        const bBlu = document.getElementById("rtsPickBlu");
                        if (bOpf && data.Team[0] && data.Team[0].Name) bOpf.textContent = `OPFOR (${String(data.Team[0].Name).toUpperCase()})`;
                        if (bBlu && data.Team[1] && data.Team[1].Name) bBlu.textContent = `BLUFOR (${String(data.Team[1].Name).toUpperCase()})`;
                    }
                }
                return data;
            });

            if (window.rtsUI) {
                let bluLabel = this._snapshot.bluForTeam;
                let opfLabel = this._snapshot.opForTeam;
                if (window.rtsState && typeof window.rtsState.resolveMapLayerMeta === "function") {
                    const meta = window.rtsState.resolveMapLayerMeta({
                        mapName: this._snapshot.mapName,
                        gameMode: this._snapshot.gameMode,
                        layer: this._snapshot.layer,
                        vehicles: Object.values(this._snapshot.vehicles)
                    });
                    if (meta && meta.team2 && meta.team2.faction_name) bluLabel = meta.team2.faction_name;
                    if (meta && meta.team1 && meta.team1.faction_name) opfLabel = meta.team1.faction_name;
                }
                window.rtsUI.showSetupModal(bluLabel, opfLabel);
            }
        }

        async startMatch(playerTeam, fogColor) {
            if (!this._snapshot) this._captureSnapshot();
            if (!this._snapshot.galleryLayout) {
                try {
                    const data = this._galleryPromise
                        ? await this._galleryPromise
                        : await this.fetchMapGalleryLayout(this._snapshot.mapName, this._snapshot.gameMode, this._snapshot.layer);
                    if (data) this._snapshot.galleryLayout = data;
                } catch (_) {}
            }
            window.RTS_ACTIVE = true;
            if (typeof options_FirstPersonView !== "undefined") options_FirstPersonView = false;
            if (typeof options_CameraTracking !== "undefined") options_CameraTracking = false;

            if (window.rtsBuildings) window.rtsBuildings.rebuildFromMap();
            if (window.rtsPathing) window.rtsPathing.rebuildFromMap();
            if (window.rtsCamera) window.rtsCamera.bindEvents();
            if (window.rtsCombat) window.rtsCombat.clear();
            if (window.rtsFog) window.rtsFog.clear();
            if (window.rtsAI) window.rtsAI.reset();

            this._installHooks();

            const snapList = {
                mapName: this._snapshot.mapName,
                gameMode: this._snapshot.gameMode,
                layer: this._snapshot.layer,
                dodList: this._snapshot.dodList || [],
                galleryLayout: this._snapshot.galleryLayout || null,
                initialVehicleSpawns: this._snapshot.initialVehicleSpawns || [],
                bluForTeam: this._snapshot.bluForTeam,
                opForTeam: this._snapshot.opForTeam,
                flags: Object.values(this._snapshot.flags),
                vehicles: Object.values(this._snapshot.vehicles),
                players: Object.values(this._snapshot.players)
            };

            window.rtsState.initializeMatchFromSnapshot(snapList, playerTeam, fogColor);
            if (typeof isPlaying !== "undefined") isPlaying = true;
            if (window.rtsUI) window.rtsUI.mountHUD();
            if (typeof requestUpdate === "function") requestUpdate();
        }

        step(frameTime) {
            const st = window.rtsState;
            if (!window.RTS_ACTIVE || !st || st.phase !== "playing") return;
            if (st.paused) return;

            const safeDt = Math.min(0.05, Math.max(0.001, frameTime || 0.016)) * st.simSpeed;
            st.simTimeSec += safeDt;

            if (window.rtsUnits) window.rtsUnits.updateAll(safeDt);
            if (window.rtsLogistics) window.rtsLogistics.updateAll(safeDt);
            if (window.rtsCombat) window.rtsCombat.updateAll(safeDt);
            if (window.rtsFog) window.rtsFog.update(safeDt);
            if (window.rtsAI && !(window.rtsDebug && window.rtsDebug.pauseAI)) window.rtsAI.update(safeDt);
            if (window.rtsUI) window.rtsUI.tickUI(frameTime);
        }

        /**
         * Emits all RTS tactical rings and movement paths directly into 3D world space
         * hugging the terrain via lines3dRenderer (never flat 2D screen-space circles/lines).
         */
        emit3DGroundVisuals(lr) {
            const st = window.rtsState;
            if (!window.RTS_ACTIVE || !st || st.phase !== "playing" || !lr) return;

            const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
            const groundY = (x, z) => (hasHm ? heightmap.getHeightFromCoords(x, z) : 0) + 0.55;

            const drawTerrainRibbonSeg = (x0, z0, x1, z1, halfW, r, g, b, a) => {
                const dx = x1 - x0, dz = z1 - z0;
                const segLen = Math.hypot(dx, dz);
                if (segLen < 0.4) return;
                const nx = -dz / segLen * halfW;
                const nz = dx / segLen * halfW;
                const steps = Math.max(1, Math.min(24, Math.ceil(segLen / 12.0)));
                let px = x0, pz = z0, py = groundY(x0, z0);
                for (let s = 1; s <= steps; s++) {
                    const t = s / steps;
                    const cx = x0 + dx * t;
                    const cz = z0 + dz * t;
                    const cy = groundY(cx, cz);
                    // Emit ground-hugging quad (2 triangles) in WebGL (X, Y, -Z) coords
                    if (typeof lr.addTri === "function") {
                        lr.addTri(
                            px - nx, py, -(pz - nz),
                            px + nx, py, -(pz + nz),
                            cx + nx, cy, -(cz + nz),
                            r, g, b, a
                        );
                        lr.addTri(
                            px - nx, py, -(pz - nz),
                            cx + nx, cy, -(cz + nz),
                            cx - nx, cy, -(cz - nz),
                            r, g, b, a
                        );
                    } else if (typeof lr.addLine === "function") {
                        lr.addLine(px, py, -pz, cx, cy, -cz, r, g, b, a);
                    }
                    px = cx; py = cy; pz = cz;
                }
            };

            // 1. Main Base Ground Perimeter Ring
            const myMain = st.mains[st.playerTeam];
            if (myMain && typeof lr.add3DSoftTerrainRing === "function") {
                lr.add3DSoftTerrainRing(myMain.x, myMain.z, myMain.radius, 2.2, 8.0, 0.38, 0.85, 0.54, 0.72, 56);
            }

            // 2. Repair Stations Ground Rings
            for (let i = 0; i < st.repairStations.length; i++) {
                const rs = st.repairStations[i];
                if (rs.team !== st.playerTeam) continue;
                lr.add3DSoftTerrainRing(rs.x, rs.z, rs.radius, 1.4, 4.0, 0.94, 0.71, 0.26, 0.75, 40);
            }

            // 3. Allied FOB Ground Perimeter Rings
            for (let i = 0; i < st.fobs.length; i++) {
                const f = st.fobs[i];
                if (f.team !== st.playerTeam) continue;
                if (typeof lr.add3DDashedTerrainRing === "function") {
                    lr.add3DDashedTerrainRing(f.x, f.z, 26.0, 1.0, 0.35, 0.82, 1.0, f.built ? 0.75 : 0.45, 16, 0);
                }
            }

            // 3b. Dropped Supply Crates Ground Rings (so crates are unmistakably visible on the map!)
            for (let i = 0; i < st.crates.length; i++) {
                const c = st.crates[i];
                if (c.team !== st.playerTeam) continue;
                lr.add3DSoftTerrainRing(c.x, c.z, 4.2, 0.7, 1.4, 0.96, 0.80, 0.28, 0.82, 24);
            }

            // 4. AAS Flag Capture Ground Rings
            for (let i = 0; i < st.flags.length; i++) {
                const f = st.flags[i];
                const r = (f.team === 2) ? 0.29 : (f.team === 1 ? 1.0 : 0.82);
                const g = (f.team === 2) ? 0.59 : (f.team === 1 ? 0.32 : 0.85);
                const b = (f.team === 2) ? 1.0 : (f.team === 1 ? 0.28 : 0.84);
                lr.add3DSoftTerrainRing(f.x, f.z, f.radius, 1.8, 6.0, r, g, b, 0.72, 48);
            }

            // 5. Hovered Certified Enterable Building Ground Ring
            const cam = window.rtsCamera;
            if (cam && cam.hoveredBuilding && cam._hasSelectedSquad()) {
                const b = cam.hoveredBuilding;
                lr.add3DSoftTerrainRing(b.x, b.z, Math.max(8, b.radius || 10), 1.2, 3.0, 0.48, 1.0, 0.62, 0.85, 36);
            }

            // 6. Selected Units: Ground Selection Rings + 3D Terrain-Draped Movement Paths
            for (const uid of st.selectedUnitIds) {
                const u = st.units.find((x) => x.id === uid);
                if (!u) continue;
                let ux = u.x, uz = u.z;
                let selRad = 7.5;
                if (u.kind === "vehicle" && u.veh && u.veh.vehObj) {
                    if (u.veh.state === "dead_waiting") continue;
                    const vo = u.veh.vehObj;
                    const pose = vo._poseCache;
                    ux = (pose && Number.isFinite(pose.posX)) ? pose.posX : vo.X;
                    uz = (pose && Number.isFinite(pose.posZ)) ? pose.posZ : vo.Z;
                    selRad = (u.veh.cat === "tank" || u.veh.cat === "ifv" || u.veh.cat === "ahe" || u.veh.cat === "the" || u.veh.cat === "jet") ? 8.5 : 6.5;
                }
                lr.add3DSoftTerrainRing(ux, uz, selRad, 1.1, 2.2, 0.96, 0.85, 0.33, 0.90, 32);

                if (u.order && u.order.x != null && u.order.z != null) {
                    const oType = u.order.type || "move";
                    let pr = 0.44, pg = 0.84, pb = 1.0;
                    if (oType === "attack" || oType === "attack_move" || oType === "cas_strike") { pr = 1.0; pg = 0.36; pb = 0.29; }
                    else if (oType === "garrison" || oType === "fast") { pr = 0.40; pg = 1.0; pb = 0.60; }
                    else if (oType === "reverse") { pr = 0.96; pg = 0.72; pb = 0.26; }

                    // Trace terrain-hugging ribbon through all remaining A* waypoints!
                    const path = u.order.path;
                    let curX = ux, curZ = uz;
                    if (Array.isArray(path) && path.length > 0) {
                        const startIdx = Math.max(0, Math.min(u.order.pathIdx || 0, path.length - 1));
                        for (let pi = startIdx; pi < path.length; pi++) {
                            const wp = path[pi];
                            drawTerrainRibbonSeg(curX, curZ, wp.x, wp.z, 0.65, pr, pg, pb, 0.82);
                            curX = wp.x; curZ = wp.z;
                        }
                    } else {
                        drawTerrainRibbonSeg(curX, curZ, u.order.x, u.order.z, 0.65, pr, pg, pb, 0.82);
                    }
                    // Ground destination target ring
                    lr.add3DSoftTerrainRing(u.order.x, u.order.z, 4.5, 0.9, 1.6, pr, pg, pb, 0.90, 24);
                }
            }

            // 6b. RTS Debug Sandbox 3D Wireframes (OBBs, Tree Trunks, Certified Enterable Houses)
            if (window.rtsDebug && window.rtsDebug.active && typeof window.rtsDebug.emitDebug3D === "function") {
                window.rtsDebug.emitDebug3D(lr);
            }
        }

        drawCanvasOverlays(ctx) {
            const st = window.rtsState;
            if (!window.RTS_ACTIVE || !st || st.phase !== "playing" || !ctx) return;
            if (typeof hud3d === "undefined" || !hud3d || typeof hud3d.worldToScreen !== "function") return;
            const w = hud3d.canvas.width, h = hud3d.canvas.height;

            // 1. Low-Res Transparent Black/White Fog of War Overlay
            if (window.rtsFog) window.rtsFog.drawFogOverlay(ctx, w, h);

            // 2. Crisp Floating World Labels ONLY (rings & movement paths are painted on the 3D terrain!)
            const drawGroundLabel = (wx, wy, wz, col, label) => {
                if (!label) return;
                const sp = hud3d.worldToScreen(wx, wy + 2.5, wz);
                if (!sp) return;
                ctx.save();
                ctx.font = "bold 10px Arial, sans-serif";
                ctx.textAlign = "center";
                ctx.fillStyle = col;
                ctx.strokeStyle = "rgba(0,0,0,0.85)";
                ctx.lineWidth = 2.5;
                ctx.strokeText(label, sp.x, sp.y - 6);
                ctx.fillText(label, sp.x, sp.y - 6);
                ctx.restore();
            };

            const myMain = st.mains[st.playerTeam];
            if (myMain) drawGroundLabel(myMain.x, myMain.y, myMain.z, "#62d989", "MAIN BASE (REPAIR + REARM)");

            for (const rs of st.repairStations) {
                if (rs.team !== st.playerTeam) continue;
                drawGroundLabel(rs.x, rs.y, rs.z, "#f0b443", "REPAIR STATION (HP ONLY)");
            }

            // 2b. Supply Crate Labels (1u / 2u)
            for (let i = 0; i < st.crates.length; i++) {
                const c = st.crates[i];
                if (c.team !== st.playerTeam) continue;
                drawGroundLabel(c.x, c.y, c.z, "#ffd866", c.units >= 2 ? "SUPPLY CRATE (LARGE 2u)" : "SUPPLY CRATE (SMALL 1u)");
            }

            // 2c. Transport / APC / Heli Passenger Indicators (PAX X/Y + seat pips!)
            for (let i = 0; i < st.vehicles.length; i++) {
                const v = st.vehicles[i];
                if (v.team !== st.playerTeam || v.state !== "alive" || !v.vehObj || !(v.capacity > 0)) continue;
                const vo = v.vehObj;
                const pose = vo._poseCache;
                const vx = (pose && Number.isFinite(pose.posX)) ? pose.posX : vo.X;
                const vy = (pose && Number.isFinite(pose.smoothY)) ? pose.smoothY : (vo.Y || 0);
                const vz = (pose && Number.isFinite(pose.posZ)) ? pose.posZ : vo.Z;
                const sp = hud3d.worldToScreen(vx, vy + 1.2, vz);
                if (!sp) continue;
                const pax = v.passengers ? v.passengers.length : 0;
                const cap = v.capacity;
                const hasPax = pax > 0;
                const txt = `PAX ${pax}/${cap}`;
                ctx.save();
                ctx.font = "bold 9px Arial, sans-serif";
                const tw = Math.max(44, ctx.measureText(txt).width + 10);
                const bx = Math.round(sp.x - tw * 0.5);
                const by = Math.round(sp.y + 14);
                ctx.fillStyle = hasPax ? "rgba(22, 68, 48, 0.88)" : "rgba(18, 26, 28, 0.72)";
                ctx.strokeStyle = hasPax ? "#62e69c" : "#6b8582";
                ctx.lineWidth = 1.1;
                ctx.fillRect(bx, by, tw, 13);
                ctx.strokeRect(bx, by, tw, 13);
                ctx.fillStyle = hasPax ? "#e6fff0" : "#b8cac7";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(txt, sp.x, by + 6.5);
                ctx.restore();
            }

            for (const f of st.flags) {
                const col = (f.team === 2) ? "#4a96ff" : (f.team === 1 ? "#ff5247" : "#cfd6d4");
                drawGroundLabel(f.x, f.y, f.z, col, `${f.name} [${Math.round(Math.abs(f.captureProgress) * 100)}%]`);
            }

            // 3. Highlight Hovered Certified Enterable Building Label
            const cam = window.rtsCamera;
            if (cam && cam.hoveredBuilding && cam._hasSelectedSquad()) {
                const b = cam.hoveredBuilding;
                const sp = hud3d.worldToScreen(b.x, b.y + 3.0, b.z);
                if (sp) {
                    ctx.save();
                    ctx.strokeStyle = "#7aff9c";
                    ctx.fillStyle = "rgba(30, 80, 45, 0.85)";
                    ctx.lineWidth = 1.5;
                    const txt = `GARRISON ENTERABLE (${b.occupants.length}/${b.capacity})`;
                    ctx.font = "bold 10px Arial, sans-serif";
                    const tw = ctx.measureText(txt).width + 14;
                    ctx.fillRect(sp.x - tw * 0.5, sp.y - 18, tw, 16);
                    ctx.strokeRect(sp.x - tw * 0.5, sp.y - 18, tw, 16);
                    ctx.fillStyle = "#e8ffed";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillText(txt, sp.x, sp.y - 10);
                    ctx.restore();
                }
            }

            // 4. Box-Select Marquee Rectangle
            if (cam && cam.dragMode === "box") {
                const dist = Math.hypot(cam.dragNow.x - cam.dragStart.x, cam.dragNow.y - cam.dragStart.y);
                if (dist > 10) {
                    const bx = Math.min(cam.dragStart.x, cam.dragNow.x);
                    const by = Math.min(cam.dragStart.y, cam.dragNow.y);
                    const bw = Math.abs(cam.dragNow.x - cam.dragStart.x);
                    const bh = Math.abs(cam.dragNow.y - cam.dragStart.y);
                    ctx.save();
                    ctx.fillStyle = "rgba(120, 220, 175, 0.14)";
                    ctx.strokeStyle = "#8ce8be";
                    ctx.lineWidth = 1.5;
                    ctx.fillRect(bx, by, bw, bh);
                    ctx.strokeRect(bx, by, bw, bh);
                    ctx.restore();
                }
            }
        }

        exitRTS() {
            window.RTS_ACTIVE = false;
            if (window.rtsDebug) window.rtsDebug.teardown();
            if (window.rtsUI) window.rtsUI.teardown();
            if (window.rtsState) window.rtsState.reset();
            if (window.rtsCombat) window.rtsCombat.clear();
            if (window.rtsFog) window.rtsFog.clear();

            if (this._origHooks) {
                window.getPlayerActionAtTime = this._origHooks.getPlayerActionAtTime;
                window.getPlayerAimState = this._origHooks.getPlayerAimState;
                window.getVehicleAimState = this._origHooks.getVehicleAimState;
                window.getFobBuildProgress = this._origHooks.getFobBuildProgress;
                window.getActivePredictedCrates = this._origHooks.getActivePredictedCrates;
                window.getActiveVehicleWrecks = this._origHooks.getActiveVehicleWrecks;
            }

            if (this._snapshot) {
                const s = this._snapshot;
                if (typeof AllPlayers !== "undefined") {
                    for (const k in AllPlayers) delete AllPlayers[k];
                    for (const k in s.players) AllPlayers[k] = s.players[k];
                }
                if (typeof AllVehicles !== "undefined") {
                    for (const k in AllVehicles) delete AllVehicles[k];
                    for (const k in s.vehicles) AllVehicles[k] = s.vehicles[k];
                }
                if (typeof AllFlags !== "undefined") {
                    for (const k in AllFlags) delete AllFlags[k];
                    for (const k in s.flags) AllFlags[k] = s.flags[k];
                }
                if (typeof AllFobs !== "undefined") {
                    for (const k in AllFobs) delete AllFobs[k];
                    for (const k in s.fobs) AllFobs[k] = s.fobs[k];
                }
                if (typeof AllRallies !== "undefined") {
                    for (const k in AllRallies) delete AllRallies[k];
                    for (const k in s.rallies) AllRallies[k] = s.rallies[k];
                }
                for (const id of this._hiddenDomIds) {
                    const el = document.getElementById(id);
                    if (el) el.style.display = s.domVis[id] !== undefined ? s.domVis[id] : "";
                }
                if (typeof setViewportMode === "function") {
                    setViewportMode(s.viewportMode, false);
                }
                if (typeof renderer3d !== "undefined" && renderer3d && s.cameraPos) {
                    renderer3d.isTopDown = s.isTopDown;
                    renderer3d.cameraPos[0] = s.cameraPos[0];
                    renderer3d.cameraPos[1] = s.cameraPos[1];
                    renderer3d.cameraPos[2] = s.cameraPos[2];
                    renderer3d.cameraYaw = s.cameraYaw;
                    renderer3d.cameraPitch = s.cameraPitch;
                }
                if (typeof isPlaying !== "undefined") isPlaying = false;
                if (typeof requestUpdate === "function") requestUpdate();
            }
            this._snapshot = null;
        }
    }

    if (typeof window !== "undefined") {
        window.RTS_ACTIVE = false;
        window.rtsEngine = new RTSEngineBridge();
    }
})();
