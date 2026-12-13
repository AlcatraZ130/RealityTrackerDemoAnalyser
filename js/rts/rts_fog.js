/**
 * rts_fog.js — Transparent Fog of War (Black / White Toggleable) with Real Vision & LOS
 *
 * The entire map terrain & buildings remain visible, while unexplored/unseen areas
 * are veiled with a translucent dark or white fog tint. Enemy units outside allied
 * vision + LOS are hidden in 3D and HUD, leaving brief ghost markers at last known coords.
 */
(function () {
    "use strict";

    class RTSFogOfWar {
        constructor() {
            this.gridRes = 72;
            this.visGrid = new Float32Array(72 * 72); // 0 = fogged, 1 = clear LOS vision
            this.lastSeen = new Map(); // entity key -> { x, y, z, label, time, team }
            this._spottedSet = new Set();
            this._updateAccum = 0;
            this._glTex = null;
            this._glBytes = new Uint8Array(72 * 72);
            this._glDirty = true;
        }

        clear() {
            this.visGrid.fill(0);
            this._glDirty = true;
            this.lastSeen.clear();
            this._spottedSet.clear();
        }

        setColorMode(mode) {
            if (window.rtsState) {
                window.rtsState.fogColor = (mode === "white") ? "white" : "black";
            }
            if (window.rtsUI) window.rtsUI.refreshTopBar();
        }

        toggleColorMode() {
            if (!window.rtsState) return;
            this.setColorMode(window.rtsState.fogColor === "white" ? "black" : "white");
        }

        _worldToCell(wx, wz, halfMap) {
            const u = Math.max(0, Math.min(0.9999, (wx + halfMap) / (halfMap * 2)));
            const v = Math.max(0, Math.min(0.9999, (wz + halfMap) / (halfMap * 2)));
            return [Math.floor(u * this.gridRes), Math.floor(v * this.gridRes)];
        }

        update(dt) {
            const st = window.rtsState;
            if (!st || st.phase !== "playing") return;

            this._updateAccum += dt;
            if (this._updateAccum < 0.20) return; // Update Fog & Spotting smoothly at 5 Hz
            this._updateAccum = 0;

            const halfMap = Math.max(256, st.mapSizeMeters * 0.5);
            const cellSize = (halfMap * 2) / this.gridRes;
            const grid = this.visGrid;
            grid.fill(0);

            const pTeam = st.playerTeam;
            const observers = [];

            // Collect allied vision emitters (Main Base, FOBs, Squads, Vehicles, Helis, Jets)
            const pm = st.mains[pTeam];
            if (pm) observers.push({ x: pm.x, y: pm.y + 8, z: pm.z, r: 220 });

            for (const f of st.fobs) {
                if (f.team === pTeam && f.built) {
                    observers.push({ x: f.x, y: f.y + 5, z: f.z, r: 200 });
                }
            }
            for (const v of st.vehicles) {
                if (v.team !== pTeam || v.state !== "alive" || !v.vehObj) continue;
                const vr = (window.RTS_VEHICLE_STATS[v.cat] || {}).vision || 280;
                observers.push({ x: v.vehObj.X, y: v.vehObj.Y + 3.0, z: v.vehObj.Z, r: vr });
            }
            for (const s of st.soldiers) {
                if (s.team !== pTeam || !s.isAlive || s.isVehicleCrewOnly || s.embarkedVehicleId >= 0 || !s.playerObj) continue;
                let r = 210;
                if (s.roleKey === "sniper" || s.roleKey === "spotter" || s.roleKey === "marksman") r = 340;
                if (s.garrisonedBuilding) r += 95; // Elevated windows give stronger vision!
                observers.push({ x: s.playerObj.X, y: s.playerObj.Y + 1.8, z: s.playerObj.Z, r });
            }

            // Stamp radial visibility into grid (capped per observer)
            for (let oi = 0; oi < observers.length; oi++) {
                const ob = observers[oi];
                const cellR = Math.ceil(ob.r / cellSize);
                const [cx0, cz0] = this._worldToCell(ob.x, ob.z, halfMap);
                const rSq = ob.r * ob.r;
                const innerSq = (ob.r * 0.72) * (ob.r * 0.72);
                const xStart = Math.max(0, cx0 - cellR);
                const xEnd = Math.min(this.gridRes - 1, cx0 + cellR);
                const zStart = Math.max(0, cz0 - cellR);
                const zEnd = Math.min(this.gridRes - 1, cz0 + cellR);

                for (let gz = zStart; gz <= zEnd; gz++) {
                    const wz = -halfMap + (gz + 0.5) * cellSize;
                    for (let gx = xStart; gx <= xEnd; gx++) {
                        const wx = -halfMap + (gx + 0.5) * cellSize;
                        const d2 = (wx - ob.x) * (wx - ob.x) + (wz - ob.z) * (wz - ob.z);
                        if (d2 > rSq) continue;
                        const idx = gz * this.gridRes + gx;
                        const val = (d2 <= innerSq) ? 1.0 : Math.max(grid[idx], 1.0 - (d2 - innerSq) / Math.max(1, rSq - innerSq));
                        if (val > grid[idx]) grid[idx] = val;
                    }
                }
            }
            this._glDirty = true;

            // Evaluate exact LOS spotting against enemy units & FOBs
            const newSpotted = new Set();
            const isSeenByAlly = (ex, ey, ez, bonusRange = 0) => {
                for (let oi = 0; oi < observers.length; oi++) {
                    const ob = observers[oi];
                    const maxR = ob.r + bonusRange;
                    if (Math.hypot(ex - ob.x, ez - ob.z) <= maxR) {
                        if (!window.rtsCombat || window.rtsCombat.hasLOS(ob.x, ob.y, ob.z, ex, ey + 1.2, ez)) {
                            return true;
                        }
                    }
                }
                return false;
            };

            for (const s of st.soldiers) {
                if (s.team === pTeam) {
                    if (s.playerObj) newSpotted.add(`P_${s.id}`);
                    continue;
                }
                if (!s.playerObj || !s.isAlive || s.embarkedVehicleId >= 0) continue;
                if (isSeenByAlly(s.playerObj.X, s.playerObj.Y, s.playerObj.Z, 0)) {
                    newSpotted.add(`P_${s.id}`);
                    this.lastSeen.set(`P_${s.id}`, { x: s.playerObj.X, y: s.playerObj.Y, z: s.playerObj.Z, time: st.simTimeSec, kind: "inf" });
                }
            }

            for (const v of st.vehicles) {
                if (v.team === pTeam) {
                    newSpotted.add(`V_${v.id}`);
                    continue;
                }
                if (!v.vehObj || v.state !== "alive") continue;
                const bonus = v.vehObj.isFlyingVehicle ? 360 : 55;
                if (isSeenByAlly(v.vehObj.X, v.vehObj.Y + 1.5, v.vehObj.Z, bonus)) {
                    newSpotted.add(`V_${v.id}`);
                    this.lastSeen.set(`V_${v.id}`, { x: v.vehObj.X, y: v.vehObj.Y, z: v.vehObj.Z, time: st.simTimeSec, kind: "veh", label: v.tag });
                }
            }

            for (const f of st.fobs) {
                if (f.team === pTeam) {
                    newSpotted.add(`F_${f.id}`);
                    continue;
                }
                if (isSeenByAlly(f.x, f.y + 1.5, f.z, 0)) {
                    newSpotted.add(`F_${f.id}`);
                }
            }

            this._spottedSet = newSpotted;

            // Expire ghost markers after 8 seconds
            for (const [k, rec] of this.lastSeen.entries()) {
                if (st.simTimeSec - rec.time > 8.0 || newSpotted.has(k)) {
                    this.lastSeen.delete(k);
                }
            }
        }

        isEntityVisibleToPlayer(ent) {
            if (!window.RTS_ACTIVE || !window.rtsState || window.rtsState.phase !== "playing") return true;
            if (window.rtsDebug && window.rtsDebug.revealAll) return true;
            if (!ent) return false;
            const pTeam = window.rtsState.playerTeam;
            if (ent.team === pTeam) return true;

            if (typeof PlayerObject !== "undefined" && ent instanceof PlayerObject) {
                return this._spottedSet.has(`P_${ent.id}`);
            }
            if (typeof VehicleObject !== "undefined" && ent instanceof VehicleObject) {
                return this._spottedSet.has(`V_${ent.id}`);
            }
            if (typeof FoBObject !== "undefined" && ent instanceof FoBObject) {
                return this._spottedSet.has(`F_${ent.id}`);
            }
            return true;
        }

        /**
         * Uploads the 72x72 world-space visibility grid to a WebGL2 R8 texture (5 KB at 5 Hz)
         * so terrain, buildings, and trees paint Fog of War directly in 3D world space
         * (zero camera-rotation artifacts, zero 2D screen-space pop!).
         */
        getWorldFogBinding(gl) {
            const st = window.rtsState;
            if (!gl || !window.RTS_ACTIVE || !st || st.phase !== "playing" || (window.rtsDebug && window.rtsDebug.revealAll)) {
                return null;
            }
            if (!this._glTex) {
                this._glTex = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D, this._glTex);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                this._glDirty = true;
            }
            if (this._glDirty) {
                this._glDirty = false;
                const g = this.visGrid;
                const b = this._glBytes;
                for (let i = 0; i < b.length; i++) {
                    const v = g[i];
                    b[i] = v <= 0 ? 0 : (v >= 1 ? 255 : (v * 255) | 0);
                }
                gl.bindTexture(gl.TEXTURE_2D, this._glTex);
                gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.gridRes, this.gridRes, 0, gl.RED, gl.UNSIGNED_BYTE, b);
                gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            }
            return {
                tex: this._glTex,
                halfMap: Math.max(256, (st.mapSizeMeters || 2048) * 0.5),
                isWhite: (st.fogColor === "white") ? 1 : 0
            };
        }

        /**
         * Fog veil is now painted directly onto 3D terrain, buildings, and trees via WebGL!
         * Keep 2D HUD overlay ONLY for crisp '?' last-known enemy contact markers.
         */
        drawFogOverlay(ctx, w, h) {
            if (window.rtsDebug && window.rtsDebug.revealAll) return;
            const st = window.rtsState;
            if (!st || st.phase !== "playing" || typeof hud3d === "undefined" || !hud3d || typeof hud3d.worldToScreen !== "function") return;
            if (this.lastSeen.size === 0) return;

            const isWhite = (st.fogColor === "white");
            for (const rec of this.lastSeen.values()) {
                const sp = hud3d.worldToScreen(rec.x, rec.y + 1.5, rec.z);
                if (!sp) continue;
                ctx.save();
                ctx.strokeStyle = isWhite ? "rgba(180, 45, 45, 0.72)" : "rgba(255, 110, 90, 0.72)";
                ctx.fillStyle = isWhite ? "rgba(180, 45, 45, 0.85)" : "rgba(255, 150, 120, 0.85)";
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2);
                ctx.stroke();
                ctx.font = "bold 9px Arial, sans-serif";
                ctx.textAlign = "center";
                ctx.fillText("?", sp.x, sp.y + 3);
                ctx.restore();
            }
        }
    }

    if (typeof window !== "undefined") {
        window.rtsFog = new RTSFogOfWar();
    }
})();
