/**
 * rts_camera.js — WARNO / Broken Arrow Style 3D RTS Camera, Box Select & RMB Orders
 * Part of the "AlcatraZ" PR RTS Easter Egg
 */
(function () {
    "use strict";

    class RTSCameraController {
        constructor() {
            this.focusX = 0;     // Demo world X
            this.focusZ = 0;     // Demo world Z
            this.altitude = 180; // Height above focus ground (m): 25m (close street) .. 950m (Top-Down)
            this.yawDeg = 0;     // Camera yaw (deg)
            this.targetFocusX = 0;
            this.targetFocusZ = 0;
            this.targetAltitude = 180;
            this.targetYawDeg = 0;

            this.dragMode = null; // null | "box" | "pan" | "orbit"
            this.dragStart = { x: 0, y: 0 };
            this.dragNow = { x: 0, y: 0 };
            this.hoveredWorld = null;
            this.hoveredBuilding = null;
            this.hoveredEntity = null;
            this.controlGroups = {};
            this._keysDown = new Set();

            this._bound = false;
        }

        bindEvents() {
            if (this._bound || typeof window === "undefined") return;
            this._bound = true;

            const container = document.getElementById("renderers") || document.getElementById("map3d");
            if (!container) return;

            container.addEventListener("contextmenu", (ev) => {
                if (!window.RTS_ACTIVE) return;
                ev.preventDefault();
            });

            container.addEventListener("mousedown", (ev) => {
                if (!window.RTS_ACTIVE || !window.rtsState || window.rtsState.phase !== "playing") return;
                if (typeof renderer3d === "undefined" || !renderer3d) return;
                const pos = renderer3d.getMousePos(ev);
                this.dragStart = { x: pos.X, y: pos.Y };
                this.dragNow = { x: pos.X, y: pos.Y };

                if (ev.button === 0) {
                    this.dragMode = "box";
                } else if (ev.button === 1) {
                    ev.preventDefault();
                    this.dragMode = "orbit";
                } else if (ev.button === 2) {
                    ev.preventDefault();
                    this.dragMode = "rmb";
                }
            }, false);

            window.addEventListener("mousemove", (ev) => {
                if (!window.RTS_ACTIVE || typeof renderer3d === "undefined" || !renderer3d || !renderer3d.canvas) return;
                const pos = renderer3d.getMousePos(ev);

                if (this.dragMode === "orbit") {
                    const dx = pos.X - this.dragNow.x;
                    this.targetYawDeg = (this.targetYawDeg + dx * 0.35);
                }
                this.dragNow = { x: pos.X, y: pos.Y };
                this._updateHover(pos);
            }, false);

            window.addEventListener("mouseup", (ev) => {
                if (!window.RTS_ACTIVE || typeof renderer3d === "undefined" || !renderer3d) {
                    this.dragMode = null;
                    return;
                }
                const pos = renderer3d.getMousePos(ev);

                if (ev.button === 0 && this.dragMode === "box") {
                    const dist = Math.hypot(pos.X - this.dragStart.x, pos.Y - this.dragStart.y);
                    if (dist > 10) {
                        this._finishBoxSelect(this.dragStart.x, this.dragStart.y, pos.X, pos.Y, ev.shiftKey);
                    } else {
                        this._handleLeftClick(pos, ev.shiftKey);
                    }
                } else if (ev.button === 2 && this.dragMode === "rmb") {
                    // RMB is 100% exclusive to unit orders (WASD / Arrows move camera, MMB / Q / E orbit)
                    this._handleRightClick(pos, ev.shiftKey);
                }
                this.dragMode = null;
            }, false);

            container.addEventListener("wheel", (ev) => {
                if (!window.RTS_ACTIVE) return;
                ev.preventDefault();
                const factor = (ev.deltaY < 0) ? 0.84 : 1.19;
                this.targetAltitude = Math.max(24.0, Math.min(920.0, this.targetAltitude * factor));
                if (typeof requestUpdate === "function") requestUpdate();
            }, { passive: false });

            window.addEventListener("keydown", (ev) => {
                if (!window.RTS_ACTIVE || !window.rtsState || window.rtsState.phase !== "playing") return;
                const tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toUpperCase() : "";
                if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

                if (ev.code) this._keysDown.add(ev.code);
                const code = ev.which || ev.keyCode;
                const key = (ev.key || "").toLowerCase();

                // Control groups Ctrl+1..9 / 1..9
                if (code >= 49 && code <= 57) {
                    const num = code - 48;
                    if (ev.ctrlKey) {
                        ev.preventDefault();
                        this.controlGroups[num] = Array.from(window.rtsState.selectedUnitIds);
                        if (window.rtsUI) window.rtsUI.showToast(`Control Group ${num} assigned (${this.controlGroups[num].length})`);
                        return;
                    } else if (this.controlGroups[num] && this.controlGroups[num].length > 0) {
                        window.rtsState.selectedUnitIds = new Set(this.controlGroups[num]);
                        if (window.rtsUI) window.rtsUI.refreshBottomDeck();
                        return;
                    }
                }

                // Tactical pause
                if (key === " ") {
                    ev.preventDefault();
                    window.rtsState.paused = !window.rtsState.paused;
                    if (typeof isPlaying !== "undefined") isPlaying = !window.rtsState.paused;
                    if (window.rtsUI) window.rtsUI.refreshTopBar();
                    return;
                }

                // Tactical WARNO orders (WASD is reserved 100% for camera pan, Q/E for camera rotate!)
                if (key === "t") this._setPendingOrderMode("attack_move");
                else if (key === "f") this._setPendingOrderMode("fast");
                else if (key === "r") this._setPendingOrderMode("reverse");
                else if (key === "h") { if (window.rtsUnits) window.rtsUnits.toggleHoldFireSelected(); }
                else if (key === "g") { if (window.rtsUnits) window.rtsUnits.triggerSmokeSelected(); }
                else if (key === "u") { if (window.rtsUnits) window.rtsUnits.disembarkSelected(); }
                else if (key === "y") { if (window.rtsLogistics) window.rtsLogistics.plantRallyForSelected(); }
                else if (key === "x") { if (window.rtsLogistics) window.rtsLogistics.dropCrateForSelected(); }
                else if (key === "b") { if (window.rtsLogistics) window.rtsLogistics.buildFobForSelected(); }
                else if (key === "n") { if (window.rtsLogistics) window.rtsLogistics.buildRepairForSelected(); }
                else if (key === "z") { if (window.rtsUnits) window.rtsUnits.toggleHeliAltitudeSelected(); }
                else if (key === "escape") {
                    this.pendingOrderMode = null;
                    window.rtsState.selectedFobId = null;
                    if (window.rtsUI) window.rtsUI.refreshAll();
                }
            }, false);

            window.addEventListener("keyup", (ev) => {
                if (ev && ev.code) this._keysDown.delete(ev.code);
            }, false);

            window.addEventListener("blur", () => {
                this._keysDown.clear();
            }, false);
        }

        _setPendingOrderMode(mode) {
            this.pendingOrderMode = (this.pendingOrderMode === mode) ? null : mode;
            if (window.rtsUI) window.rtsUI.refreshTopBar();
        }

        focusOnWorld(demoX, demoZ, alt = null, yawDeg = null) {
            this.focusX = demoX;
            this.focusZ = demoZ;
            this.targetFocusX = demoX;
            this.targetFocusZ = demoZ;
            if (alt !== null) {
                this.altitude = alt;
                this.targetAltitude = alt;
            }
            if (yawDeg !== null) {
                this.yawDeg = yawDeg;
                this.targetYawDeg = yawDeg;
            }
            this._applyToRenderer3d();
        }

        _panByScreenDelta(dxPx, dyPx) {
            const scale = Math.max(0.15, this.altitude * 0.0022);
            const yRad = (this.yawDeg * Math.PI) / 180;
            const fwdX = -Math.sin(yRad);
            const fwdZ = Math.cos(yRad); // demo Z forward
            const rightX = Math.cos(yRad);
            const rightZ = Math.sin(yRad);
            this.targetFocusX += (rightX * dxPx - fwdX * dyPx) * scale;
            this.targetFocusZ += (rightZ * dxPx - fwdZ * dyPx) * scale;
        }

        _computeTiltPitch() {
            // Fluid WARNO / Broken Arrow pitch curve:
            // At 30m: tilted -32° (dramatic tactical street view)
            // At 180m: -50° (classic WARNO overview)
            // At 550m+: blends smoothly into -86° near-Top-Down!
            const t = Math.max(0.0, Math.min(1.0, (this.altitude - 30.0) / 620.0));
            const s = t * t * (3.0 - 2.0 * t);
            return -32.0 - s * 56.0;
        }

        _applyToRenderer3d() {
            if (typeof renderer3d === "undefined" || !renderer3d || !renderer3d.initialized) return;
            // Clamp ONLY the look-at focus point inside the real map bounds (including corner Mains);
            // the camera eye itself is free to orbit outside the map borders so corner Mains can be viewed from any angle!
            const realMapM = (typeof MapSize !== "undefined" && Number(MapSize) > 0)
                ? (Number(MapSize) * 1024)
                : (window.rtsState && window.rtsState.mapSizeMeters > 128 ? window.rtsState.mapSizeMeters : 2048);
            const mapHalf = realMapM * 0.50;
            this.focusX = Math.max(-mapHalf, Math.min(mapHalf, this.focusX));
            this.focusZ = Math.max(-mapHalf, Math.min(mapHalf, this.focusZ));
            this.targetFocusX = Math.max(-mapHalf, Math.min(mapHalf, this.targetFocusX));
            this.targetFocusZ = Math.max(-mapHalf, Math.min(mapHalf, this.targetFocusZ));

            const groundY = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized)
                ? heightmap.getHeightFromCoords(this.focusX, this.focusZ)
                : 0;

            const pitchDeg = this._computeTiltPitch();
            const pitchRad = (-pitchDeg) * Math.PI / 180.0;
            const yawRad = this.yawDeg * Math.PI / 180.0;

            // Place camera behind (focusX, groundY, -focusZ) along camera's backward direction (unclamped outside map!)
            const dist = this.altitude / Math.max(0.25, Math.sin(pitchRad));
            const horiz = dist * Math.cos(pitchRad);

            // WebGL camera forward at (pitch, yaw) points toward (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))
            const fwdGlX = -Math.sin(yawRad);
            const fwdGlZ = -Math.cos(yawRad);

            const camGlX = this.focusX - fwdGlX * horiz;
            const camGlZ = (-this.focusZ) - fwdGlZ * horiz;
            const clampedEyeX = Math.max(-mapHalf, Math.min(mapHalf, camGlX));
            const clampedEyeZ = Math.max(-mapHalf, Math.min(mapHalf, -camGlZ));
            const camGround = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized)
                ? heightmap.getHeightFromCoords(clampedEyeX, clampedEyeZ)
                : groundY;
            const camGlY = Math.max(camGround + 6.0, groundY + this.altitude);

            renderer3d.isTopDown = false;
            renderer3d.cameraYaw = this.yawDeg;
            renderer3d.cameraPitch = pitchDeg;
            renderer3d.fov = renderer3d.baseFov || 75.0;
            renderer3d.cameraPos[0] = camGlX;
            renderer3d.cameraPos[1] = camGlY;
            renderer3d.cameraPos[2] = camGlZ;
        }

        update(frameTime) {
            if (!window.RTS_ACTIVE || !window.rtsState || window.rtsState.phase !== "playing") return;
            const dt = Math.min(0.08, Math.max(0.001, frameTime || 0.016));

            // Own WASD / Arrow / QE camera controls (works even while main.js ignores keydown in RTS!)
            const kd = this._keysDown;
            let panX = 0, panY = 0;
            if (kd.has("KeyW") || kd.has("ArrowUp")) panY += 1;
            if (kd.has("KeyS") || kd.has("ArrowDown")) panY -= 1;
            if (kd.has("KeyD") || kd.has("ArrowRight")) panX += 1;
            if (kd.has("KeyA") || kd.has("ArrowLeft")) panX -= 1;

            if (panX !== 0 || panY !== 0) {
                const isFast = kd.has("ShiftLeft") || kd.has("ShiftRight");
                const panSpeed = Math.max(95.0, this.altitude * 1.55) * (isFast ? 2.2 : 1.0);
                const yRad = (this.yawDeg * Math.PI) / 180.0;
                const fwdDemoX = -Math.sin(yRad);
                const fwdDemoZ = Math.cos(yRad);
                const rightDemoX = Math.cos(yRad);
                const rightDemoZ = Math.sin(yRad);
                this.targetFocusX += (fwdDemoX * panY + rightDemoX * panX) * panSpeed * dt;
                this.targetFocusZ += (fwdDemoZ * panY + rightDemoZ * panX) * panSpeed * dt;
            }

            if (kd.has("KeyQ")) this.targetYawDeg -= 95.0 * dt; // Q rotate left
            if (kd.has("KeyE")) this.targetYawDeg += 95.0 * dt; // E rotate right

            const smooth = 1.0 - Math.exp(-14.0 * dt);
            this.focusX += (this.targetFocusX - this.focusX) * smooth;
            this.focusZ += (this.targetFocusZ - this.focusZ) * smooth;
            this.altitude += (this.targetAltitude - this.altitude) * smooth;
            this.yawDeg += (this.targetYawDeg - this.yawDeg) * smooth;

            this._applyToRenderer3d();

            // Detect if camera is currently looking near Allied Main Base for contextual Main Spawn panel
            const st = window.rtsState;
            const main = st.mains[st.playerTeam];
            const distToMain = main ? Math.hypot(this.focusX - main.x, this.focusZ - main.z) : 9999;
            const prevNearMain = st.viewingMain;
            st.viewingMain = (distToMain <= 190.0 && this.altitude <= 480.0);
            if (prevNearMain !== st.viewingMain && window.rtsUI) {
                window.rtsUI.refreshContextPanels();
            }
        }

        screenToWorldGround(screenX, screenY) {
            if (typeof renderer3d === "undefined" || !renderer3d || !renderer3d.canvas || renderer3d.canvas.width <= 1) return null;
            const nx = 2.0 * (screenX / (renderer3d.canvas.width - 1)) - 1.0;
            const ny = 2.0 * (screenY / (renderer3d.canvas.height - 1)) - 1.0;
            const tanHalf = Math.tan((renderer3d.fov * Math.PI) / 360.0);
            const rayDir = vec3.normalize(vec3.create(), vec3.set(vec3.create(), tanHalf * renderer3d.aspect * nx, tanHalf * -ny, -1.0));
            vec3.transformQuat(rayDir, rayDir, renderer3d.getCameraQuat());

            const camPos = renderer3d.cameraPos;
            const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);

            // Raymarch against real 3D heightmap terrain (accurate on hills, valleys & ridges!)
            if (rayDir[1] < -0.01) {
                let prevT = 0;
                const maxDist = Math.max(1200, this.altitude * 4.5);
                const step = Math.max(3.0, this.altitude * 0.035);
                for (let t = step; t <= maxDist; t += step) {
                    const glx = camPos[0] + rayDir[0] * t;
                    const gly = camPos[1] + rayDir[1] * t;
                    const glz = camPos[2] + rayDir[2] * t;
                    const demoZ = -glz;
                    const gh = hasHm ? heightmap.getHeightFromCoords(glx, demoZ) : 0;
                    if (gly <= gh) {
                        // Binary refine intersection [prevT, t]
                        let lo = prevT, hi = t;
                        for (let it = 0; it < 6; it++) {
                            const mid = (lo + hi) * 0.5;
                            const mx = camPos[0] + rayDir[0] * mid;
                            const my = camPos[1] + rayDir[1] * mid;
                            const mz = -(camPos[2] + rayDir[2] * mid);
                            const mgh = hasHm ? heightmap.getHeightFromCoords(mx, mz) : 0;
                            if (my <= mgh) hi = mid; else lo = mid;
                        }
                        const ft = (lo + hi) * 0.5;
                        const rx = camPos[0] + rayDir[0] * ft;
                        const rz = -(camPos[2] + rayDir[2] * ft);
                        const ry = hasHm ? heightmap.getHeightFromCoords(rx, rz) : 0;
                        return { x: rx, y: ry, z: rz };
                    }
                    prevT = t;
                }
            }
            // Flat Y=0 plane fallback
            if (Math.abs(rayDir[1]) > 0.005) {
                const t = -camPos[1] / rayDir[1];
                if (t > 0) {
                    const rx = camPos[0] + rayDir[0] * t;
                    const rz = -(camPos[2] + rayDir[2] * t);
                    return { x: rx, y: hasHm ? heightmap.getHeightFromCoords(rx, rz) : 0, z: rz };
                }
            }
            return null;
        }

        _updateHover(pos) {
            const worldPt = this.screenToWorldGround(pos.X, pos.Y);
            this.hoveredWorld = worldPt;
            this.hoveredBuilding = (worldPt && window.rtsBuildings)
                ? window.rtsBuildings.findEnterableNearPoint(worldPt.x, worldPt.z, 18.0)
                : null;
        }

        _pickUnitAtScreen(pos) {
            const st = window.rtsState;
            if (!st || typeof hud3d === "undefined" || !hud3d || typeof hud3d.worldToScreen !== "function") return null;

            // 1. Check FOBs first if clicking a friendly FOB
            for (let i = 0; i < st.fobs.length; i++) {
                const f = st.fobs[i];
                if (f.team !== st.playerTeam) continue;
                const sp = hud3d.worldToScreen(f.x, f.y + 2.5, f.z);
                if (sp && Math.hypot(sp.x - pos.X, sp.y - pos.Y) <= 22) {
                    return { type: "fob", fob: f };
                }
            }

            // 2. Check RTS player units (vehicles & squads) via screen-space proximity
            let bestUnit = null;
            let bestDist = 28;
            for (let i = 0; i < st.units.length; i++) {
                const u = st.units[i];
                let wx, wy, wz;
                if (u.kind === "vehicle" && u.veh && u.veh.state === "alive" && u.veh.vehObj) {
                    wx = u.veh.vehObj.X; wy = u.veh.vehObj.Y + 2.0; wz = u.veh.vehObj.Z;
                } else if (u.kind === "squad") {
                    const aliveMem = u.members.find((m) => m.isAlive && m.playerObj && m.embarkedVehicleId < 0);
                    if (!aliveMem) continue;
                    wx = aliveMem.playerObj.X; wy = aliveMem.playerObj.Y + 1.5; wz = aliveMem.playerObj.Z;
                } else continue;

                // If enemy, must be visible through Fog of War
                if (u.team !== st.playerTeam && window.rtsFog) {
                    const ent = (u.kind === "vehicle") ? u.veh.vehObj : (u.members.find((m) => m.isAlive)?.playerObj);
                    if (ent && !window.rtsFog.isEntityVisibleToPlayer(ent)) continue;
                }

                const sp = hud3d.worldToScreen(wx, wy, wz);
                if (!sp) continue;
                const d = Math.hypot(sp.x - pos.X, sp.y - pos.Y);
                if (d < bestDist) {
                    bestDist = d;
                    bestUnit = u;
                }
            }
            if (bestUnit) return { type: "unit", unit: bestUnit };

            // 3. Fallback world proximity pick
            const wPt = this.screenToWorldGround(pos.X, pos.Y);
            if (wPt) {
                let bestW = null, bestWD = 16.0;
                for (let i = 0; i < st.units.length; i++) {
                    const u = st.units[i];
                    if (u.team !== st.playerTeam) continue;
                    const ux = (u.kind === "vehicle" && u.veh && u.veh.vehObj) ? u.veh.vehObj.X : u.x;
                    const uz = (u.kind === "vehicle" && u.veh && u.veh.vehObj) ? u.veh.vehObj.Z : u.z;
                    const wd = Math.hypot(ux - wPt.x, uz - wPt.z);
                    if (wd < bestWD) {
                        bestWD = wd;
                        bestW = u;
                    }
                }
                if (bestW) return { type: "unit", unit: bestW };
            }
            return null;
        }

        _handleLeftClick(pos, shiftKey) {
            const st = window.rtsState;
            const hit = this._pickUnitAtScreen(pos);

            // If a tactical attack-move/fast/reverse click mode is armed, execute on LMB too!
            if (this.pendingOrderMode && st.selectedUnitIds.size > 0) {
                const wPt = this.screenToWorldGround(pos.X, pos.Y);
                if (wPt && window.rtsUnits) {
                    window.rtsUnits.issueOrderToSelected({
                        type: this.pendingOrderMode,
                        x: wPt.x, y: wPt.y, z: wPt.z,
                        targetUnit: (hit && hit.type === "unit" && hit.unit.team !== st.playerTeam) ? hit.unit : null
                    });
                }
                this.pendingOrderMode = null;
                if (window.rtsUI) window.rtsUI.refreshAll();
                return;
            }

            if (hit && hit.type === "fob") {
                st.selectedFobId = hit.fob.id;
                if (!shiftKey) st.selectedUnitIds.clear();
                if (window.rtsUI) window.rtsUI.refreshAll();
                return;
            }

            if (hit && hit.type === "unit" && hit.unit.team === st.playerTeam) {
                st.selectedFobId = null;
                if (shiftKey) {
                    if (st.selectedUnitIds.has(hit.unit.id)) st.selectedUnitIds.delete(hit.unit.id);
                    else st.selectedUnitIds.add(hit.unit.id);
                } else {
                    st.selectedUnitIds = new Set([hit.unit.id]);
                }
                if (window.rtsUI) window.rtsUI.refreshAll();
                return;
            }

            if (!shiftKey) {
                st.selectedUnitIds.clear();
                st.selectedFobId = null;
                if (window.rtsUI) window.rtsUI.refreshAll();
            }
        }

        _finishBoxSelect(x0, y0, x1, y1, shiftKey) {
            const st = window.rtsState;
            if (!st || typeof hud3d === "undefined" || !hud3d || typeof hud3d.worldToScreen !== "function") return;
            const minX = Math.min(x0, x1), maxX = Math.max(x0, x1);
            const minY = Math.min(y0, y1), maxY = Math.max(y0, y1);

            if (!shiftKey) st.selectedUnitIds.clear();
            st.selectedFobId = null;

            for (let i = 0; i < st.units.length; i++) {
                const u = st.units[i];
                if (u.team !== st.playerTeam) continue;
                let wx, wy, wz;
                if (u.kind === "vehicle" && u.veh && u.veh.state === "alive" && u.veh.vehObj) {
                    wx = u.veh.vehObj.X; wy = u.veh.vehObj.Y + 1.5; wz = u.veh.vehObj.Z;
                } else if (u.kind === "squad") {
                    const m = u.members.find((s) => s.isAlive && s.playerObj && s.embarkedVehicleId < 0);
                    if (!m) continue;
                    wx = m.playerObj.X; wy = m.playerObj.Y + 1.2; wz = m.playerObj.Z;
                } else continue;

                const sp = hud3d.worldToScreen(wx, wy, wz);
                if (sp && sp.x >= minX && sp.x <= maxX && sp.y >= minY && sp.y <= maxY) {
                    st.selectedUnitIds.add(u.id);
                }
            }
            if (window.rtsUI) window.rtsUI.refreshAll();
        }

        _handleRightClick(pos, shiftKey) {
            const st = window.rtsState;
            if (!st || st.selectedUnitIds.size === 0 || !window.rtsUnits) return;

            const wPt = this.screenToWorldGround(pos.X, pos.Y);
            const hit = this._pickUnitAtScreen(pos);
            const enterBldg = wPt && window.rtsBuildings
                ? window.rtsBuildings.findEnterableNearPoint(wPt.x, wPt.z, 15.0)
                : null;

            // Contextual priority:
            // 1. Enemy unit -> Attack target (or Jet CAS strike)
            if (hit && hit.type === "unit" && hit.unit.team !== st.playerTeam) {
                window.rtsUnits.issueOrderToSelected({
                    type: "attack",
                    targetUnit: hit.unit,
                    x: (hit.unit.kind === "vehicle" && hit.unit.veh.vehObj) ? hit.unit.veh.vehObj.X : hit.unit.x,
                    y: wPt ? wPt.y : 0,
                    z: (hit.unit.kind === "vehicle" && hit.unit.veh.vehObj) ? hit.unit.veh.vehObj.Z : hit.unit.z
                });
                this.pendingOrderMode = null;
                return;
            }

            // 2. Allied transport vehicle -> Embark squad (ONLY if at least one selected unit is infantry!)
            if (hit && hit.type === "unit" && hit.unit.team === st.playerTeam &&
                hit.unit.kind === "vehicle" && hit.unit.veh && hit.unit.veh.capacity > 0 &&
                this._hasSelectedSquad()) {
                window.rtsUnits.issueEmbarkOrderToSelected(hit.unit.veh);
                this.pendingOrderMode = null;
                return;
            }

            // 3. Validated 3D enterable building -> Garrison squad!
            if (enterBldg && this._hasSelectedSquad()) {
                window.rtsUnits.issueGarrisonOrderToSelected(enterBldg);
                this.pendingOrderMode = null;
                return;
            }

            // 4. Ground move / attack_move / fast / reverse
            if (wPt) {
                const orderType = this.pendingOrderMode || "move";
                window.rtsUnits.issueOrderToSelected({
                    type: orderType,
                    x: wPt.x,
                    y: wPt.y,
                    z: wPt.z
                });
                this.pendingOrderMode = null;
            }
        }

        _hasSelectedSquad() {
            const st = window.rtsState;
            for (const uid of st.selectedUnitIds) {
                const u = st.units.find((x) => x.id === uid);
                if (u && u.kind === "squad") return true;
            }
            return false;
        }
    }

    if (typeof window !== "undefined") {
        window.rtsCamera = new RTSCameraController();
    }
})();
