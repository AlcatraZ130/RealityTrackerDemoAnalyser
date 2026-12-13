/**
 * rts_ai.js — Fair Enemy AI Commander (Opening Logistics, AAS Push, Garrisoning, Repair/Rearm & CAS)
 * Part of the "AlcatraZ" PR RTS Easter Egg
 */
(function () {
    "use strict";

    class RTSCommanderAI {
        constructor() {
            this._thinkAccum = 0;
            this._fobOrdered = false;
            this._repairOrdered = false;
            this._kitsChecked = false;
        }

        reset() {
            this._thinkAccum = 1.7;
            this._fobOrdered = false;
            this._repairOrdered = false;
            this._kitsChecked = false;
        }

        _groundY(x, z) {
            return (typeof heightmap !== "undefined" && heightmap && heightmap.initialized)
                ? heightmap.getHeightFromCoords(x, z)
                : 0;
        }

        update(dt) {
            const st = window.rtsState;
            if (!st || st.phase !== "playing" || !window.rtsUnits || !window.rtsLogistics) return;

            this._thinkAccum += dt;
            if (this._thinkAccum < 2.2) return;
            this._thinkAccum = 0;

            const aiTeam = st.aiTeam;
            const enemyTeam = st.playerTeam;
            const aiMain = st.mains[aiTeam];
            const aiUnits = st.units.filter((u) => u.team === aiTeam);

            // 1. Identify current active AAS contest flag
            let frontFlag = null;
            const sortedFlags = st.flags.slice().sort((a, b) => (aiTeam === 1 ? a.order - b.order : b.order - a.order));
            for (const f of sortedFlags) {
                if (f.team !== aiTeam) {
                    frontFlag = f;
                    break;
                }
            }
            if (!frontFlag && sortedFlags.length > 0) {
                frontFlag = sortedFlags[sortedFlags.length - 1];
            }

            // 2. Request Specialist Kits for squads while still near Main or Crate
            if (!this._kitsChecked && st.simTimeSec > 1.0) {
                this._kitsChecked = true;
                const infSquads = aiUnits.filter((u) => u.kind === "squad");
                const rolesToRequest = ["hat", "mg", "marksman", "engineer", "aa", "sniper"];
                let rIdx = 0;
                for (const sq of infSquads) {
                    const rifleman = sq.members.find((m) => m.isAlive && m.roleKey === "rifleman");
                    if (rifleman && rIdx < rolesToRequest.length) {
                        st.requestSoldierKit(rifleman.id, rolesToRequest[rIdx++]);
                    }
                }
            }

            // 3. Logistics AI: Send Logi 1 to build forward FOB behind active flag, Logi 2 to build Repair Station!
            const logis = aiUnits.filter((u) => u.kind === "vehicle" && u.veh && u.veh.cat === "logi" && u.veh.state === "alive");
            if (frontFlag && logis.length > 0) {
                const fobTargetX = aiMain.x * 0.40 + frontFlag.x * 0.60;
                const fobTargetZ = aiMain.z * 0.40 + frontFlag.z * 0.60;

                const l0 = logis[0];
                if (!this._fobOrdered && l0.veh.cratesCarried > 0 && st.fobs.filter((f) => f.team === aiTeam).length === 0) {
                    const dist = Math.hypot(l0.veh.vehObj.X - fobTargetX, l0.veh.vehObj.Z - fobTargetZ);
                    if (dist > 28) {
                        if (!l0.order) {
                            l0.order = { type: "fast", x: fobTargetX, y: this._groundY(fobTargetX, fobTargetZ), z: fobTargetZ };
                        }
                    } else {
                        // Drop 2 supply crates at FOB spot!
                        const vo = l0.veh.vehObj;
                        for (let k = 0; k < 2 && l0.veh.cratesCarried > 0; k++) {
                            l0.veh.cratesCarried--;
                            const cGy = this._groundY(vo.X + k * 3, vo.Z + 3);
                            st.crates.push({
                                id: st.nextId++, team: aiTeam,
                                x: vo.X + k * 3, y: cGy, z: vo.Z + 3,
                                dropStartY: Math.max(cGy + 1.2, (vo.Y || cGy) + 0.8),
                                yawDeg: vo.rotation || 0,
                                units: 2, tDrop: st.simTimeSec, dropTime: st.simTimeSec
                            });
                        }
                        this._fobOrdered = true;
                        l0.order = { type: "fast", x: aiMain.x, y: aiMain.y, z: aiMain.z }; // Return to Main
                    }
                }

                if (logis.length > 1) {
                    const l1 = logis[1];
                    if (!this._repairOrdered && l1.veh.cratesCarried > 0 && st.repairStations.filter((r) => r.team === aiTeam).length === 0) {
                        const repX = aiMain.x * 0.50 + frontFlag.x * 0.50;
                        const repZ = aiMain.z * 0.50 + frontFlag.z * 0.50;
                        const dist = Math.hypot(l1.veh.vehObj.X - repX, l1.veh.vehObj.Z - repZ);
                        if (dist > 28) {
                            if (!l1.order) l1.order = { type: "fast", x: repX, y: this._groundY(repX, repZ), z: repZ };
                        } else {
                            l1.veh.cratesCarried--;
                            st.repairStations.push({ id: st.nextId++, team: aiTeam, x: l1.veh.vehObj.X, y: l1.veh.vehObj.Y, z: l1.veh.vehObj.Z, radius: 26.0 });
                            this._repairOrdered = true;
                            l1.order = { type: "fast", x: aiMain.x, y: aiMain.y, z: aiMain.z };
                        }
                    }
                }
            }

            // 4. Infantry AI: Build FOB with nearest squad to AI crates, push active flag, and garrison enterable buildings nearby!
            const aiCrates = st.crates.filter((c) => c.team === aiTeam);
            const aiSquads = aiUnits.filter((u) => u.kind === "squad");

            for (let si = 0; si < aiSquads.length; si++) {
                const sq = aiSquads[si];
                const alive = sq.members.filter((m) => m.isAlive);
                if (alive.length === 0) continue;

                // Squad 1 constructs FOB if AI crate exists without nearby FOB
                if (si === 0 && aiCrates.length > 0 && st.fobs.filter((f) => f.team === aiTeam).length === 0) {
                    const c = aiCrates[0];
                    const d = Math.hypot(sq.x - c.x, sq.z - c.z);
                    if (d > 20) {
                        sq.order = { type: "attack_move", x: c.x, y: c.y, z: c.z };
                        continue;
                    } else if (alive.some((m) => m.roleKey === "officer" || m.roleKey === "engineer")) {
                        const fid = st.nextId++;
                        const fy = this._groundY(sq.x, sq.z);
                        st.fobs.push({ id: fid, team: aiTeam, x: sq.x, y: fy, z: sq.z, progress: 0.30, built: false, overrun: false, hp: 100 });
                        if (typeof FoBObject !== "undefined") new FoBObject(fid, aiTeam, sq.x, fy, sq.z);
                        continue;
                    }
                }

                // Otherwise push toward front AAS flag (+ optional garrisoning of enterable building near flag!)
                if (frontFlag && !sq.order && !sq.garrisonedBuildingId) {
                    const jitter = ((si % 3) - 1) * 18.0;
                    const tx = frontFlag.x + jitter;
                    const tz = frontFlag.z - jitter;
                    // Check if a validated enterable building exists near the objective
                    if (si % 2 === 1 && window.rtsBuildings && Math.hypot(sq.x - frontFlag.x, sq.z - frontFlag.z) < 65) {
                        const b = window.rtsBuildings.findEnterableNearPoint(frontFlag.x, frontFlag.z, 55.0);
                        if (b && b.garrisonTeam === 0) {
                            window.rtsUnits.issueGarrisonOrderToSelected(b, [sq]);
                            continue;
                        }
                    }
                    sq.order = { type: "attack_move", x: tx, y: frontFlag.y, z: tz };
                }
            }

            // 5. Armor & Combat Vehicles AI: Retreat to Main if out of ammo, Repair Station if <45% HP, else support AAS flag
            const combatVehs = aiUnits.filter((u) => u.kind === "vehicle" && u.veh && u.veh.state === "alive" && u.veh.cat !== "logi" && u.veh.cat !== "jet");
            for (let vi = 0; vi < combatVehs.length; vi++) {
                const vu = combatVehs[vi];
                const v = vu.veh;
                if (v.maxAmmo > 0 && v.ammo <= 1) {
                    // Must return to Main to rearm!
                    vu.order = { type: "reverse", x: aiMain.x, y: aiMain.y, z: aiMain.z };
                    continue;
                }
                if (v.hp < v.maxHp * 0.42) {
                    const rep = st.repairStations.find((r) => r.team === aiTeam);
                    const rx = rep ? rep.x : aiMain.x, rz = rep ? rep.z : aiMain.z;
                    vu.order = { type: "reverse", x: rx, y: this._groundY(rx, rz), z: rz };
                    continue;
                }
                if (frontFlag && !vu.order) {
                    const offset = (vi % 2 === 0 ? -1 : 1) * 32.0;
                    const tx = frontFlag.x + offset;
                    const tz = frontFlag.z + (aiTeam === 1 ? -28 : 28);
                    vu.order = { type: "attack_move", x: tx, y: this._groundY(tx, tz), z: tz };
                }
            }

            // 6. Jet CAS Strike AI: Strike spotted enemy armor or front flag when ready
            const jets = aiUnits.filter((u) => u.kind === "vehicle" && u.veh && u.veh.cat === "jet" && u.veh.state === "alive" && u.veh.rearmTimer <= 0 && !u.order);
            for (const ju of jets) {
                const targetVeh = st.vehicles.find((ev) => ev.team === enemyTeam && ev.state === "alive" && ev.vehObj);
                const tgt = targetVeh ? { x: targetVeh.vehObj.X, z: targetVeh.vehObj.Z } : (frontFlag ? { x: frontFlag.x, z: frontFlag.z } : null);
                if (tgt) {
                    window.rtsUnits._launchJetSortie(ju, tgt.x, tgt.z, { type: "cas_strike" });
                }
            }
        }
    }

    if (typeof window !== "undefined") {
        window.rtsAI = new RTSCommanderAI();
    }
})();
