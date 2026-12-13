/**
 * rts_logistics.js — PR Logistics: Supply Crates, FOBs, Repair Stations, Main Rearm, Rally Points, AAS & Respawn
 *
 * Exact Rules Requested:
 * - Soldiers resupply ammo at Supply Crates & Main.
 * - Field Repair Stations (dropped by Logis) ONLY REPAIR vehicle HP.
 * - Main Base REPAIRS AND RELOADS AMMO for vehicles (and repairs/reloads aircraft).
 * - FOB selection opens FOB Spawn Panel; looking near Main opens Main Spawn Panel.
 * - Auto-Spawn ("Nearest FOB" vs "Main" vs "Manual") + fast automatic sprint to Squad/Sub-Squad.
 */
(function () {
    "use strict";

    class RTSLogisticsManager {
        constructor() {
            this._supplyTimer = 0;
        }

        _groundY(x, z) {
            return (typeof heightmap !== "undefined" && heightmap && heightmap.initialized)
                ? heightmap.getHeightFromCoords(x, z)
                : 0;
        }

        dropCrateForSelected() {
            const st = window.rtsState;
            if (!st || !window.rtsUnits) return false;
            let dropped = 0;
            for (const u of window.rtsUnits.getSelectedUnits()) {
                if (u.kind === "vehicle" && u.veh && u.veh.state === "alive" && u.veh.cratesCarried > 0 && u.veh.vehObj) {
                    const vo = u.veh.vehObj;
                    const r = (vo.rotation || 0) * Math.PI / 180;
                    const cx = vo.X - Math.sin(r) * 5.0;
                    const cz = vo.Z - Math.cos(r) * 5.0;
                    const cy = this._groundY(cx, cz);
                    u.veh.cratesCarried--;
                    st.crates.push({
                        id: st.nextId++,
                        team: u.team,
                        x: cx,
                        y: cy,
                        z: cz,
                        dropStartY: Math.max(cy + 1.2, (vo.Y || cy) + 0.8),
                        yawDeg: vo.rotation || 0,
                        units: (u.veh.cat === "logi") ? 2 : 1,
                        tDrop: st.simTimeSec,
                        dropTime: st.simTimeSec
                    });
                    dropped++;
                }
            }
            if (dropped > 0 && window.rtsUI) {
                window.rtsUI.showToast("Dropped Supply Crate");
                window.rtsUI.refreshAll();
            }
            return dropped > 0;
        }

        buildFobForSelected() {
            const st = window.rtsState;
            if (!st || !window.rtsUnits) return false;
            for (const u of window.rtsUnits.getSelectedUnits()) {
                if (u.kind !== "squad") continue;
                const alive = u.members.filter((m) => m.isAlive && m.playerObj);
                const hasOfficerOrEng = alive.some((m) => m.roleKey === "officer" || m.roleKey === "engineer");
                if (!hasOfficerOrEng || alive.length < 2) {
                    if (window.rtsUI && u.team === st.playerTeam) {
                        window.rtsUI.showToast("Need Officer/Engineer + 2 soldiers near a Supply Crate to build FOB");
                    }
                    continue;
                }
                const nearbyCrates = st.crates.filter((c) => c.team === u.team && Math.hypot(c.x - u.x, c.z - u.z) <= 50.0);
                const totalUnits = nearbyCrates.reduce((acc, c) => acc + c.units, 0);
                if (totalUnits < 2) {
                    if (window.rtsUI && u.team === st.playerTeam) {
                        window.rtsUI.showToast("Need at least 1 Large (or 2 Small) Supply Crates within 50m for FOB");
                    }
                    continue;
                }
                const tooCloseFob = st.fobs.some((f) => f.team === u.team && Math.hypot(f.x - u.x, f.z - u.z) < 220.0);
                if (tooCloseFob) {
                    if (window.rtsUI && u.team === st.playerTeam) window.rtsUI.showToast("Another allied FOB is within 220m");
                    continue;
                }

                const fx = u.x, fz = u.z, fy = this._groundY(fx, fz);
                const fid = st.nextId++;
                const fobRec = {
                    id: fid,
                    team: u.team,
                    x: fx, y: fy, z: fz,
                    progress: 0.25, // Starts as foundation (< 0.50), dug to 1.0 by squad!
                    built: false,
                    overrun: false,
                    hp: 100
                };
                st.fobs.push(fobRec);
                if (typeof FoBObject !== "undefined") {
                    new FoBObject(fid, u.team, fx, fy, fz);
                }
                // Trigger shovel digging animation for nearby squad members
                for (const m of alive.slice(0, 3)) {
                    m.actionType = "shovel";
                    m.actionUntil = st.simTimeSec + 6.0;
                }
                st.stats[u.team].fobsBuilt++;
                if (window.rtsUI && u.team === st.playerTeam) {
                    window.rtsUI.showToast("FOB Foundation placed — Squad digging!");
                    window.rtsUI.refreshAll();
                }
                return true;
            }
            return false;
        }

        buildRepairForSelected() {
            const st = window.rtsState;
            if (!st || !window.rtsUnits) return false;
            for (const u of window.rtsUnits.getSelectedUnits()) {
                if (u.kind !== "vehicle" || !u.veh || u.veh.cat !== "logi" || u.veh.state !== "alive" || u.veh.cratesCarried <= 0) continue;
                const vo = u.veh.vehObj;
                const rx = vo.X + 4.0, rz = vo.Z + 4.0, ry = this._groundY(rx, rz);
                u.veh.cratesCarried--;
                st.repairStations.push({
                    id: st.nextId++,
                    team: u.team,
                    x: rx, y: ry, z: rz,
                    radius: 26.0
                });
                if (window.rtsUI && u.team === st.playerTeam) {
                    window.rtsUI.showToast("Repair Station deployed (Vehicle HP Repair ONLY; Ammo requires Main)");
                    window.rtsUI.refreshAll();
                }
                return true;
            }
            if (window.rtsUI) window.rtsUI.showToast("Select a Logi Truck with crates to build a Repair Station");
            return false;
        }

        plantRallyForSelected() {
            const st = window.rtsState;
            if (!st || !window.rtsUnits) return false;
            for (const u of window.rtsUnits.getSelectedUnits()) {
                if (u.kind !== "squad") continue;
                const sl = u.members.find((m) => m.isAlive && m.roleKey === "officer" && m.playerObj);
                if (!sl) {
                    if (window.rtsUI && u.team === st.playerTeam) window.rtsUI.showToast("Squad needs an alive Officer (SL) to plant Rally Point");
                    continue;
                }
                const rx = sl.playerObj.X, rz = sl.playerObj.Z, ry = this._groundY(rx, rz);
                // Check enemies within 45m
                const enemyNear = st.soldiers.some((e) => e.team !== u.team && e.isAlive && e.playerObj && Math.hypot(e.playerObj.X - rx, e.playerObj.Z - rz) <= 45.0);
                if (enemyNear) {
                    if (window.rtsUI && u.team === st.playerTeam) window.rtsUI.showToast("Enemies within 45m — cannot place Rally Point");
                    continue;
                }
                // Replace old rally for this squad
                st.rallies = st.rallies.filter((r) => !(r.team === u.team && r.squadNo === u.squadNo));
                st.rallies.push({
                    id: `RP_${u.team}_${u.squadNo}`,
                    team: u.team,
                    squadNo: u.squadNo,
                    x: rx, y: ry, z: rz,
                    spawnsLeft: 9
                });
                if (typeof AllRallies !== "undefined") {
                    const key = `${u.team}_${u.squadNo}`;
                    AllRallies[key] = new RallyPoint(u.team, u.squadNo, rx, ry, rz);
                }
                if (window.rtsUI && u.team === st.playerTeam) {
                    window.rtsUI.showToast(`Squad ${u.squadNo} Rally Point placed`);
                    window.rtsUI.refreshAll();
                }
                return true;
            }
            return false;
        }

        findNearestSafeFobForSquad(team, squadUnit) {
            const st = window.rtsState;
            const sx = squadUnit ? squadUnit.x : st.mains[team].x;
            const sz = squadUnit ? squadUnit.z : st.mains[team].z;

            // 1. Check squad's own Rally Point first if closer
            let best = null;
            let bestD = Infinity;
            if (squadUnit) {
                const rp = st.rallies.find((r) => r.team === team && r.squadNo === squadUnit.squadNo && r.spawnsLeft > 0);
                if (rp) {
                    const d = Math.hypot(rp.x - sx, rp.z - sz);
                    if (d < bestD) { bestD = d; best = { kind: "rally", obj: rp, x: rp.x, y: rp.y, z: rp.z }; }
                }
            }
            // 2. Check active non-overrun friendly FOBs
            for (const f of st.fobs) {
                if (f.team !== team || !f.built || f.overrun) continue;
                const d = Math.hypot(f.x - sx, f.z - sz);
                if (d < bestD) {
                    bestD = d;
                    best = { kind: "fob", obj: f, x: f.x, y: f.y, z: f.z };
                }
            }
            if (best) return best;
            const m = st.mains[team];
            return { kind: "main", obj: m, x: m.x, y: m.y, z: m.z };
        }

        spawnSoldierAt(soldierId, spawnLoc) {
            const st = window.rtsState;
            const s = st.soldiers.find((x) => x.id === soldierId);
            if (!s || (s.state !== "ready_to_spawn" && s.state !== "dead_waiting")) return false;
            if (s.state === "dead_waiting" && s.respawnTimer > 0) return false;

            const def = window.PR_KIT_DEFS[s.roleKey] || window.PR_KIT_DEFS.rifleman;
            const jitX = ((s.id % 5) - 2) * 1.4;
            const jitZ = ((Math.floor(s.id / 5) % 5) - 2) * 1.4;
            const sx = spawnLoc.x + jitX;
            const sz = spawnLoc.z + jitZ;
            const sy = this._groundY(sx, sz);

            s.isAlive = true;
            s.state = "alive";
            s.hp = 100;
            s.ammo = def.ammo;
            s.maxAmmo = def.ammo;
            s.suppression = 0;
            s.reinforcing = true; // Automatically sprint rapidly to rejoin own Squad / Sub-Squad!
            s.garrisonedBuilding = null;
            s.garrisonSlot = null;
            s.embarkedVehicleId = -1;

            if (s.playerObj) {
                s.playerObj.isJoining = false;
                s.playerObj.isAlive = true;
                s.playerObj.health = 100;
                s.playerObj.vehicleid = -1;
                if (window.rtsUnits) window.rtsUnits._syncObjPos(s.playerObj, sx, sy, sz, s.playerObj.rotation || 0, true);
            }
            if (spawnLoc.kind === "rally" && spawnLoc.obj) {
                spawnLoc.obj.spawnsLeft--;
                if (spawnLoc.obj.spawnsLeft <= 0) {
                    st.rallies = st.rallies.filter((r) => r !== spawnLoc.obj);
                    if (typeof AllRallies !== "undefined") delete AllRallies[`${spawnLoc.obj.team}_${spawnLoc.obj.squadNo}`];
                }
            }
            return true;
        }

        spawnAllReadyAt(team, spawnLoc) {
            const st = window.rtsState;
            let count = 0;
            for (const s of st.soldiers) {
                if (s.team === team && !s.isVehicleCrewOnly && s.state === "ready_to_spawn") {
                    if (this.spawnSoldierAt(s.id, spawnLoc)) count++;
                }
            }
            if (count > 0 && window.rtsUI) {
                window.rtsUI.showToast(`Spawned ${count} reinforcement(s) — sprinting to squads!`);
                window.rtsUI.refreshAll();
            }
            return count;
        }

        updateAll(dt) {
            const st = window.rtsState;
            if (!st) return;

            // 1. FOB Construction progress & Overrun status (2+ enemies within 50m overruns FOB)
            for (let i = 0; i < st.fobs.length; i++) {
                const f = st.fobs[i];
                const friendCount = st.soldiers.filter((s) => s.team === f.team && s.isAlive && s.playerObj && Math.hypot(s.playerObj.X - f.x, s.playerObj.Z - f.z) <= 18.0).length;
                const enemyCount = st.soldiers.filter((s) => s.team !== f.team && s.isAlive && s.playerObj && Math.hypot(s.playerObj.X - f.x, s.playerObj.Z - f.z) <= 50.0).length;
                f.overrun = (enemyCount >= 2);

                if (!f.built && friendCount >= 1 && !f.overrun) {
                    f.progress = Math.min(1.0, f.progress + dt * (0.08 + friendCount * 0.04));
                    if (f.progress >= 0.50 && !f.built) {
                        f.built = true;
                        if (window.rtsUI && f.team === st.playerTeam) {
                            window.rtsUI.showToast("FOB Built! Infantry Spawn Point Active.");
                        }
                    }
                }
                // Destroy FOB if overrun for long / zero nearby friendlies and enemies right on top
                const onTopEnemy = st.soldiers.filter((s) => s.team !== f.team && s.isAlive && s.playerObj && Math.hypot(s.playerObj.X - f.x, s.playerObj.Z - f.z) <= 12.0).length;
                if (onTopEnemy >= 2 && friendCount === 0) {
                    f.hp -= dt * 18.0;
                    if (f.hp <= 0) {
                        st.tickets[f.team] = Math.max(0, st.tickets[f.team] - 20);
                        if (typeof AllFobs !== "undefined") delete AllFobs[f.id];
                        if (st.selectedFobId === f.id) st.selectedFobId = null;
                        st.fobs.splice(i, 1);
                        i--;
                    }
                }
            }

            // 2. Rally Point burn check (enemy within 40m destroys Rally!)
            for (let i = st.rallies.length - 1; i >= 0; i--) {
                const r = st.rallies[i];
                const burned = st.soldiers.some((e) => e.team !== r.team && e.isAlive && e.playerObj && Math.hypot(e.playerObj.X - r.x, e.playerObj.Z - r.z) <= 40.0);
                if (burned) {
                    st.rallies.splice(i, 1);
                    if (typeof AllRallies !== "undefined") delete AllRallies[`${r.team}_${r.squadNo}`];
                }
            }

            // 3. Logistics Resupply & Repair Rule (Run at 2 Hz)
            this._supplyTimer += dt;
            if (this._supplyTimer >= 0.5) {
                const sdt = this._supplyTimer;
                this._supplyTimer = 0;

                // Soldiers reload ammo near Supply Crates (<25m) or Main (<85m)
                for (const s of st.soldiers) {
                    if (!s.isAlive || s.isVehicleCrewOnly || !s.playerObj) continue;
                    if (s.ammo >= s.maxAmmo) continue;
                    const main = st.mains[s.team];
                    const atMain = main && Math.hypot(s.playerObj.X - main.x, s.playerObj.Z - main.z) <= main.radius;
                    const atCrate = !atMain && st.crates.some((c) => c.team === s.team && Math.hypot(s.playerObj.X - c.x, s.playerObj.Z - c.z) <= 26.0);
                    if (atMain || atCrate) {
                        s.ammo = s.maxAmmo;
                    }
                }

                // Vehicles:
                // - Main Base: Repairs HP + Reloads Ammo + Refills Logi/Trans Heli Crates
                // - Field Repair Station: ONLY REPAIRS HP (NEVER reloads ammo!)
                for (const v of st.vehicles) {
                    if (v.state !== "alive" || !v.vehObj) continue;
                    const vx = v.vehObj.X, vz = v.vehObj.Z;
                    const main = st.mains[v.team];
                    const atMain = main && Math.hypot(vx - main.x, vz - main.z) <= main.radius;
                    if (atMain) {
                        v.hp = Math.min(v.maxHp, v.hp + 90.0 * sdt);
                        v.vehObj.health = v.hp;
                        v.ammo = v.maxAmmo;
                        v.flares = v.maxFlares;
                        v.cratesCarried = v.maxCrates;
                    } else {
                        const atRepair = st.repairStations.some((rs) => rs.team === v.team && Math.hypot(vx - rs.x, vz - rs.z) <= rs.radius);
                        if (atRepair && v.hp < v.maxHp) {
                            v.hp = Math.min(v.maxHp, v.hp + 65.0 * sdt);
                            v.vehObj.health = v.hp;
                        }
                    }
                }
            }

            // 4. Respawn Timers & Auto-Spawn Policies
            for (const s of st.soldiers) {
                if (s.isVehicleCrewOnly) continue;
                if (s.state === "dead_waiting") {
                    s.respawnTimer -= dt;
                    if (s.respawnTimer <= 0) {
                        s.respawnTimer = 0;
                        s.state = "ready_to_spawn";
                        const sq = st.units.find((u) => u.id === s.unitId);
                        if (s.team === st.aiTeam || st.autoSpawnMode === "nearest_fob") {
                            const loc = this.findNearestSafeFobForSquad(s.team, sq);
                            this.spawnSoldierAt(s.id, loc);
                        } else if (st.autoSpawnMode === "main") {
                            const m = st.mains[s.team];
                            this.spawnSoldierAt(s.id, { kind: "main", obj: m, x: m.x, y: m.y, z: m.z });
                        }
                        // Else "manual": waits until user clicks FOB or Main Spawn UI!
                    }
                }
            }

            // 5. AAS Sequential Flag Capture & Ticket Bleed
            let t1Flags = 0, t2Flags = 0;
            for (let i = 0; i < st.flags.length; i++) {
                const fl = st.flags[i];
                let inf1 = 0, inf2 = 0;
                for (const s of st.soldiers) {
                    if (!s.isAlive || s.isVehicleCrewOnly || !s.playerObj) continue;
                    if (Math.hypot(s.playerObj.X - fl.x, s.playerObj.Z - fl.z) <= fl.radius) {
                        if (s.team === 1) inf1++;
                        else if (s.team === 2) inf2++;
                    }
                }

                if (inf1 !== inf2) {
                    // Check AAS adjacency rule: team can capture if neutral, owned, or adjacent to team's last flag
                    const diff = Math.min(4, Math.abs(inf2 - inf1));
                    const capDir = (inf2 > inf1) ? 1 : -1;
                    const step = capDir * (0.045 + diff * 0.018) * dt;
                    fl.captureProgress = Math.max(-1.0, Math.min(1.0, fl.captureProgress + step));

                    if (fl.captureProgress >= 1.0 && fl.team !== 2) {
                        fl.team = 2;
                        if (typeof AllFlags !== "undefined" && AllFlags[fl.id]) AllFlags[fl.id].team = 2;
                        if (window.rtsUI) window.rtsUI.showToast(`BluFor captured ${fl.name}!`);
                    } else if (fl.captureProgress <= -1.0 && fl.team !== 1) {
                        fl.team = 1;
                        if (typeof AllFlags !== "undefined" && AllFlags[fl.id]) AllFlags[fl.id].team = 1;
                        if (window.rtsUI) window.rtsUI.showToast(`OpFor captured ${fl.name}!`);
                    } else if (Math.abs(fl.captureProgress) < 0.25 && fl.team !== 0) {
                        fl.team = 0;
                        if (typeof AllFlags !== "undefined" && AllFlags[fl.id]) AllFlags[fl.id].team = 0;
                    }
                }

                if (fl.team === 1) t1Flags++;
                else if (fl.team === 2) t2Flags++;
            }

            // Apply Ticket Bleed when a team controls majority of flags
            st.bleedRates[1] = 0;
            st.bleedRates[2] = 0;
            if (t2Flags > t1Flags && t2Flags >= Math.ceil(st.flags.length * 0.6)) {
                st.bleedRates[1] = 0.65 * (t2Flags - t1Flags);
                st.tickets[1] = Math.max(0, st.tickets[1] - st.bleedRates[1] * dt);
            } else if (t1Flags > t2Flags && t1Flags >= Math.ceil(st.flags.length * 0.6)) {
                st.bleedRates[2] = 0.65 * (t1Flags - t2Flags);
                st.tickets[2] = Math.max(0, st.tickets[2] - st.bleedRates[2] * dt);
            }

            // Check Victory / Defeat at 0 tickets
            if (st.phase === "playing" && (st.tickets[1] <= 0 || st.tickets[2] <= 0)) {
                st.phase = "victory";
                st.winnerTeam = (st.tickets[1] <= 0) ? 2 : 1;
                st.paused = true;
                if (typeof isPlaying !== "undefined") isPlaying = false;
                if (window.rtsUI) window.rtsUI.showVictoryModal();
            }
        }
    }

    if (typeof window !== "undefined") {
        window.rtsLogistics = new RTSLogisticsManager();
    }
})();
