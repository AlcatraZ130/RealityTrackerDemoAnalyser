/**
 * rts_units.js — Squads, Sub-Squads, Movement, Embarkation, Garrisoning & WARNO Aviation
 * Part of the "AlcatraZ" PR RTS Easter Egg
 */
(function () {
    "use strict";

    class RTSUnitController {
        constructor() {
            this._histTimer = 0;
        }

        _groundY(x, z) {
            return (typeof heightmap !== "undefined" && heightmap && heightmap.initialized)
                ? heightmap.getHeightFromCoords(x, z)
                : 0;
        }

        _syncObjPos(obj, x, y, z, rotDeg, forceSnap = false) {
            if (!obj) return;
            if (forceSnap) {
                obj.ns_lastX = x;
                obj.ns_lastY = y;
                obj.ns_lastZ = z;
                obj.ns_lastRotation = rotDeg;
            } else {
                obj.ns_lastX = (obj.X != null && !isNaN(obj.X)) ? obj.X : x;
                obj.ns_lastY = (obj.Y != null && !isNaN(obj.Y)) ? obj.Y : y;
                obj.ns_lastZ = (obj.Z != null && !isNaN(obj.Z)) ? obj.Z : z;
                obj.ns_lastRotation = (obj.rotation != null && !isNaN(obj.rotation)) ? obj.rotation : rotDeg;
            }
            obj.X = x;
            obj.Y = y;
            obj.Z = z;
            obj.rotation = rotDeg;
        }

        getSelectedUnits() {
            const st = window.rtsState;
            if (!st) return [];
            const out = [];
            for (const uid of st.selectedUnitIds) {
                const u = st.units.find((x) => x.id === uid);
                if (u) out.push(u);
            }
            return out;
        }

        issueOrderToSelected(order, explicitUnits = null) {
            const units = explicitUnits || this.getSelectedUnits();
            if (!units || units.length === 0) return;

            // Spread multiple selected units slightly so squads don't stack on top of each other
            const n = units.length;
            const cols = Math.ceil(Math.sqrt(n));
            for (let i = 0; i < n; i++) {
                const u = units[i];
                const col = i % cols - (cols - 1) * 0.5;
                const row = Math.floor(i / cols) - (Math.ceil(n / cols) - 1) * 0.5;
                const spacing = (u.kind === "vehicle") ? 18.0 : 12.0;
                const tx = order.x + col * spacing;
                const tz = order.z + row * spacing;

                // Exit garrison if currently inside an enterable building
                if (u.kind === "squad" && u.garrisonedBuildingId) {
                    this.exitGarrison(u);
                }

                // Special WARNO / Broken Arrow Jet behavior: Launch Sortie -> Strike/CAP -> Auto-RTB!
                if (u.kind === "vehicle" && u.veh && u.veh.cat === "jet") {
                    this._launchJetSortie(u, tx, tz, order);
                    continue;
                }

                // Compute size-aware tactical or road-preferring A* pathfinding
                // Normal MOVE / ATTACK_MOVE goes direct/off-road through forests; FAST [F] or RTB to Main uses roads!
                let pathPts = null;
                const isAirVeh = (u.kind === "vehicle" && u.veh && (u.veh.cat === "ahe" || u.veh.cat === "the" || u.veh.cat === "jet"));
                if (!isAirVeh && window.rtsPathing && typeof window.rtsPathing.findPath === "function") {
                    const startX = (u.kind === "vehicle" && u.veh && u.veh.vehObj) ? u.veh.vehObj.X : u.x;
                    const startZ = (u.kind === "vehicle" && u.veh && u.veh.vehObj) ? u.veh.vehObj.Z : u.z;
                    let navMode = "infantry";
                    let vRad = 2.6;
                    if (u.kind === "vehicle") {
                        const myMain = window.rtsState && window.rtsState.mains ? window.rtsState.mains[u.team] : null;
                        const goingToMain = !!(myMain && Math.hypot(tx - myMain.x, tz - myMain.z) <= (myMain.radius + 90));
                        navMode = (order.type === "fast" || goingToMain) ? "vehicle_road" : "vehicle_tactical";
                        vRad = window.rtsPathing.getVehicleRadius(u.veh ? u.veh.cat : "jeep");
                    }
                    pathPts = window.rtsPathing.findPath(startX, startZ, tx, tz, navMode, vRad);
                }

                u.order = {
                    type: order.type || "move",
                    x: tx,
                    y: order.y || this._groundY(tx, tz),
                    z: tz,
                    path: pathPts,
                    pathIdx: 0,
                    targetUnitId: order.targetUnit ? order.targetUnit.id : null
                };
            }
            if (window.rtsUI) window.rtsUI.refreshBottomDeck();
        }

        issueGarrisonOrderToSelected(bldg, explicitUnits = null) {
            if (!bldg) return;
            const units = explicitUnits || this.getSelectedUnits();
            for (const u of units) {
                if (u.kind !== "squad") continue;
                if (u.garrisonedBuildingId && u.garrisonedBuildingId !== bldg.id) {
                    this.exitGarrison(u);
                }
                const door = (bldg.doors && bldg.doors.length > 0) ? bldg.doors[0] : { x: bldg.x, y: bldg.y, z: bldg.z };
                u.order = {
                    type: "garrison",
                    buildingId: bldg.id,
                    x: door.x,
                    y: door.y,
                    z: door.z
                };
            }
            if (window.rtsUI) {
                window.rtsUI.showToast(`Ordered infantry to garrison enterable building`);
                window.rtsUI.refreshBottomDeck();
            }
        }

        issueEmbarkOrderToSelected(vehRec, explicitUnits = null) {
            if (!vehRec || vehRec.state !== "alive" || vehRec.capacity <= 0) return;
            const units = explicitUnits || this.getSelectedUnits();
            for (const u of units) {
                if (u.kind !== "squad") continue;
                if (u.garrisonedBuildingId) this.exitGarrison(u);
                u.order = {
                    type: "embark",
                    vehicleId: vehRec.id,
                    x: vehRec.vehObj.X,
                    y: vehRec.vehObj.Y,
                    z: vehRec.vehObj.Z
                };
            }
            if (window.rtsUI) {
                window.rtsUI.showToast(`Embarking into ${vehRec.name}`);
                window.rtsUI.refreshBottomDeck();
            }
        }

        exitGarrison(squadUnit) {
            if (!squadUnit || !squadUnit.garrisonedBuildingId) return;
            const b = window.rtsBuildings ? window.rtsBuildings.getBuildingById(squadUnit.garrisonedBuildingId) : null;
            if (b) {
                const door = (b.doors && b.doors[0]) ? b.doors[0] : { x: b.x + b.radius + 1.5, y: b.y, z: b.z };
                for (let i = 0; i < squadUnit.members.length; i++) {
                    const s = squadUnit.members[i];
                    if (s.garrisonedBuilding === b.id) {
                        b.occupants = b.occupants.filter((id) => id !== s.id);
                        s.garrisonedBuilding = null;
                        s.garrisonSlot = null;
                        if (s.isAlive && s.playerObj) {
                            const ex = door.x + (i % 3 - 1) * 1.3;
                            const ez = door.z + (Math.floor(i / 3) - 1) * 1.3;
                            const ey = this._groundY(ex, ez);
                            this._syncObjPos(s.playerObj, ex, ey, ez, s.playerObj.rotation || 0, true);
                        }
                    }
                }
                if (b.occupants.length === 0) b.garrisonTeam = 0;
            }
            squadUnit.garrisonedBuildingId = null;
        }

        embarkSoldier(s, vehRec) {
            if (!s || !s.isAlive || !vehRec || vehRec.state !== "alive") return false;
            if (vehRec.passengers.length >= vehRec.capacity) return false;
            s.state = "in_vehicle";
            s.embarkedVehicleId = vehRec.id;
            s.reinforcing = false;
            vehRec.passengers.push(s.id);
            if (s.playerObj) {
                s.playerObj.vehicleid = vehRec.id;
                s.playerObj.vehicleSlot = 2 + vehRec.passengers.length;
                if (vehRec.vehObj && vehRec.vehObj.Passengers) vehRec.vehObj.Passengers.add(s.id);
            }
            return true;
        }

        disembarkAllFromVehicle(vehRec) {
            if (!vehRec || !vehRec.passengers || vehRec.passengers.length === 0) return 0;
            const st = window.rtsState;
            const vx = vehRec.vehObj ? vehRec.vehObj.X : 0;
            const vz = vehRec.vehObj ? vehRec.vehObj.Z : 0;
            const vRot = vehRec.vehObj ? (vehRec.vehObj.rotation || 0) : 0;
            const rad = vRot * Math.PI / 180;
            const backX = -Math.sin(rad), backZ = -Math.cos(rad);
            const rightX = Math.cos(rad), rightZ = -Math.sin(rad);

            let count = 0;
            const ids = vehRec.passengers.slice();
            for (let i = 0; i < ids.length; i++) {
                const s = st.soldiers.find((x) => x.id === ids[i]);
                if (!s) continue;
                s.embarkedVehicleId = -1;
                if (s.isAlive) s.state = "alive";
                const dx = vx + backX * (4.5 + Math.floor(i / 3) * 2.0) + rightX * ((i % 3 - 1) * 2.2);
                const dz = vz + backZ * (4.5 + Math.floor(i / 3) * 2.0) + rightZ * ((i % 3 - 1) * 2.2);
                const dy = this._groundY(dx, dz);
                if (s.playerObj) {
                    s.playerObj.vehicleid = -1;
                    s.playerObj.vehicleSlot = 0;
                    if (vehRec.vehObj && vehRec.vehObj.Passengers) vehRec.vehObj.Passengers.delete(s.id);
                    this._syncObjPos(s.playerObj, dx, dy, dz, vRot, true);
                }
                count++;
            }
            vehRec.passengers = [];
            return count;
        }

        disembarkSelected() {
            const st = window.rtsState;
            const units = this.getSelectedUnits();
            let did = 0;
            for (const u of units) {
                if (u.kind === "vehicle" && u.veh && u.veh.passengers.length > 0) {
                    did += this.disembarkAllFromVehicle(u.veh);
                } else if (u.kind === "squad") {
                    for (const m of u.members) {
                        if (m.embarkedVehicleId >= 0) {
                            const vRec = st.vehicles.find((v) => v.id === m.embarkedVehicleId);
                            if (vRec) did += this.disembarkAllFromVehicle(vRec);
                            break;
                        }
                    }
                    if (u.garrisonedBuildingId) {
                        this.exitGarrison(u);
                        did++;
                    }
                }
            }
            if (did > 0 && window.rtsUI) {
                window.rtsUI.showToast("Disembarked / exited cover");
                window.rtsUI.refreshAll();
            }
        }

        splitSubSquad(squadUnit) {
            const st = window.rtsState;
            if (!st || !squadUnit || squadUnit.kind !== "squad" || squadUnit.subLabel) return null;
            const active = squadUnit.members.filter((m) => m.state !== "dead_waiting");
            if (active.length < 2) return null;

            const splitAt = Math.ceil(squadUnit.members.length / 2);
            const groupA = squadUnit.members.slice(0, splitAt);
            const groupB = squadUnit.members.slice(splitAt);
            if (groupB.length === 0) return null;

            const newId = `${squadUnit.parentUnitId}_B`;
            squadUnit.members = groupA;
            squadUnit.subLabel = "A";
            squadUnit.name = `SQUAD ${squadUnit.squadNo}A`;

            for (const m of groupA) { m.subGroup = 0; m.unitId = squadUnit.id; }
            for (const m of groupB) { m.subGroup = 1; m.unitId = newId; }

            const ref = groupB.find((m) => m.isAlive && m.playerObj) || groupB[0];
            const subUnitB = {
                id: newId,
                parentUnitId: squadUnit.parentUnitId,
                subLabel: "B",
                squadNo: squadUnit.squadNo,
                totalParentMembers: squadUnit.totalParentMembers,
                kind: "squad",
                cat: "infantry",
                tag: "INF",
                team: squadUnit.team,
                name: `SQUAD ${squadUnit.squadNo}B`,
                members: groupB,
                x: ref.playerObj ? ref.playerObj.X : squadUnit.x + 5,
                y: ref.playerObj ? ref.playerObj.Y : squadUnit.y,
                z: ref.playerObj ? ref.playerObj.Z : squadUnit.z + 5,
                facingDeg: squadUnit.facingDeg,
                order: null,
                holdFire: squadUnit.holdFire,
                garrisonedBuildingId: null,
                speedMs: squadUnit.speedMs,
                roadSpeedMs: squadUnit.roadSpeedMs,
                visionRange: squadUnit.visionRange
            };
            const idx = st.units.indexOf(squadUnit);
            st.units.splice(idx + 1, 0, subUnitB);
            if (window.rtsUI) {
                window.rtsUI.showToast(`Split Squad ${squadUnit.squadNo} into ${squadUnit.squadNo}A & ${squadUnit.squadNo}B`);
                window.rtsUI.refreshAll();
            }
            return subUnitB;
        }

        mergeSubSquads(squadUnit) {
            const st = window.rtsState;
            if (!st || !squadUnit || squadUnit.kind !== "squad" || !squadUnit.subLabel) return false;
            const siblings = st.units.filter((u) => u.kind === "squad" && u.parentUnitId === squadUnit.parentUnitId);
            if (siblings.length < 2) return false;

            const primary = siblings.find((u) => u.id === squadUnit.parentUnitId) || siblings[0];
            const mergedMembers = [];
            for (const sib of siblings) {
                for (const m of sib.members) {
                    m.subGroup = 0;
                    m.unitId = primary.id;
                    mergedMembers.push(m);
                }
                if (sib !== primary) {
                    st.selectedUnitIds.delete(sib.id);
                    const si = st.units.indexOf(sib);
                    if (si >= 0) st.units.splice(si, 1);
                }
            }
            primary.members = mergedMembers;
            primary.subLabel = "";
            primary.name = `SQUAD ${primary.squadNo}`;
            st.selectedUnitIds.add(primary.id);
            if (window.rtsUI) {
                window.rtsUI.showToast(`Merged Squad ${primary.squadNo}`);
                window.rtsUI.refreshAll();
            }
            return true;
        }

        toggleHoldFireSelected() {
            const units = this.getSelectedUnits();
            if (!units.length) return;
            const next = !units[0].holdFire;
            for (const u of units) u.holdFire = next;
            if (window.rtsUI) {
                window.rtsUI.showToast(next ? "Hold Fire: ON" : "Hold Fire: OFF (Weapons Free)");
                window.rtsUI.refreshAll();
            }
        }

        triggerSmokeSelected() {
            const units = this.getSelectedUnits();
            let popped = 0;
            for (const u of units) {
                if (u.kind === "vehicle" && u.veh && u.veh.state === "alive" && u.veh.smokeCooldown <= 0) {
                    u.veh.smokeCooldown = 28.0;
                    const vObj = u.veh.vehObj;
                    if (window.rtsCombat) {
                        window.rtsCombat.spawnSmokeScreen(vObj.X, vObj.Y + 1.2, vObj.Z, vObj.rotation || 0, true);
                    }
                    popped++;
                } else if (u.kind === "squad") {
                    const thrower = u.members.find((m) => m.isAlive && m.smokeAmmo > 0 && m.playerObj);
                    if (thrower) {
                        thrower.smokeAmmo--;
                        if (window.rtsCombat) {
                            const r = (thrower.playerObj.rotation || 0) * Math.PI / 180;
                            window.rtsCombat.spawnSmokeScreen(
                                thrower.playerObj.X + Math.sin(r) * 10,
                                thrower.playerObj.Y + 0.5,
                                thrower.playerObj.Z + Math.cos(r) * 10,
                                thrower.playerObj.rotation || 0,
                                false
                            );
                        }
                        popped++;
                    }
                }
            }
            if (popped > 0 && window.rtsUI) window.rtsUI.showToast("Smoke countermeasures deployed");
        }

        toggleHeliAltitudeSelected() {
            let changed = 0;
            for (const u of this.getSelectedUnits()) {
                if (u.kind === "vehicle" && u.veh && (u.veh.cat === "ahe" || u.veh.cat === "the")) {
                    u.veh.altiMode = (u.veh.altiMode === "low") ? "high" : "low";
                    changed++;
                }
            }
            if (changed > 0 && window.rtsUI) {
                window.rtsUI.showToast("Toggled helicopter altitude (Low / High)");
                window.rtsUI.refreshAll();
            }
        }

        _launchJetSortie(u, tx, tz, order) {
            const v = u.veh;
            if (!v || v.state === "dead_waiting" || v.rearmTimer > 0) {
                if (window.rtsUI && u.team === window.rtsState.playerTeam) {
                    window.rtsUI.showToast(v && v.rearmTimer > 0 ? `Jet rearming (${Math.ceil(v.rearmTimer)}s)` : "Jet unavailable");
                }
                return;
            }
            if (v.ammo <= 0) {
                v.state = "air_rtb";
                if (window.rtsUI && u.team === window.rtsState.playerTeam) window.rtsUI.showToast("Jet out of ordnance — RTB to Main");
                return;
            }
            const main = window.rtsState.mains[u.team];
            const ang = Math.atan2(tx - v.vehObj.X, tz - v.vehObj.Z);
            // If currently parked at Main, climb swiftly onto strike vector
            v.state = "alive";
            u.order = {
                type: order.type || "cas_strike",
                x: tx,
                y: this._groundY(tx, tz) + 125.0,
                z: tz,
                targetUnitId: order.targetUnit ? order.targetUnit.id : null,
                strikeDone: false,
                entryYaw: ang,
                mainX: main.x,
                mainZ: main.z
            };
            if (window.rtsUI && u.team === window.rtsState.playerTeam) {
                window.rtsUI.showToast(`Jet sortie launched toward target zone`);
            }
        }

        updateAll(dt) {
            const st = window.rtsState;
            if (!st) return;

            this._histTimer += dt;
            const doRecordHist = (this._histTimer >= 0.16);
            if (doRecordHist) this._histTimer = 0;

            for (let i = 0; i < st.units.length; i++) {
                const u = st.units[i];
                if (u.kind === "squad") {
                    this._updateSquad(u, dt, doRecordHist);
                } else if (u.kind === "vehicle") {
                    this._updateVehicle(u, dt, doRecordHist);
                }
            }
        }

        _updateSquad(u, dt, doRecordHist) {
            const st = window.rtsState;
            // Compute centroid of non-reinforcing on-foot squad members (leader first!)
            const onFootMain = u.members.filter((m) => m.isAlive && !m.reinforcing && !m.garrisonedBuilding && m.embarkedVehicleId < 0 && m.playerObj);
            const leader = onFootMain.find((m) => m.roleKey === "officer") || onFootMain[0] || null;
            if (leader && leader.playerObj) {
                u.x = leader.playerObj.X;
                u.y = leader.playerObj.Y;
                u.z = leader.playerObj.Z;
            } else if (u.garrisonedBuildingId) {
                const gb = window.rtsBuildings ? window.rtsBuildings.getBuildingById(u.garrisonedBuildingId) : null;
                if (gb) { u.x = gb.x; u.y = gb.y; u.z = gb.z; }
            }

            // Track order arrival for main squad
            const ord = u.order;
            let anchorX = u.x, anchorZ = u.z;
            let moveSpeedBase = u.speedMs;

            if (ord) {
                if (ord.type === "embark") {
                    const tv = st.vehicles.find((v) => v.id === ord.vehicleId);
                    if (!tv || tv.state !== "alive" || !tv.vehObj) {
                        u.order = null;
                    } else {
                        ord.x = tv.vehObj.X;
                        ord.z = tv.vehObj.Z;
                        const dist = Math.hypot(ord.x - u.x, ord.z - u.z);
                        if (dist <= 11.0) {
                            let embarkedAny = false;
                            for (const m of u.members) {
                                if (m.isAlive && m.embarkedVehicleId < 0) {
                                    if (this.embarkSoldier(m, tv)) embarkedAny = true;
                                }
                            }
                            if (embarkedAny || u.members.some((m) => m.embarkedVehicleId === tv.id)) {
                                u.order = null;
                            }
                        }
                    }
                } else if (ord.type === "garrison") {
                    const bldg = window.rtsBuildings ? window.rtsBuildings.getBuildingById(ord.buildingId) : null;
                    if (!bldg) {
                        u.order = null;
                    } else if (Math.hypot(ord.x - u.x, ord.z - u.z) <= 5.5) {
                        // Enter validated 3D interior room/window slots!
                        u.garrisonedBuildingId = bldg.id;
                        bldg.garrisonTeam = u.team;
                        let slotIdx = 0;
                        for (const m of u.members) {
                            if (!m.isAlive || !m.playerObj || m.embarkedVehicleId >= 0) continue;
                            if (bldg.occupants.length < bldg.capacity) {
                                const slot = bldg.slots[slotIdx % bldg.slots.length];
                                slotIdx++;
                                m.garrisonedBuilding = bldg.id;
                                m.garrisonSlot = slot;
                                m.reinforcing = false;
                                if (!bldg.occupants.includes(m.id)) bldg.occupants.push(m.id);
                                this._syncObjPos(m.playerObj, slot.x, slot.y, slot.z, u.facingDeg, true);
                            }
                        }
                        u.x = bldg.x; u.y = bldg.y; u.z = bldg.z;
                        u.order = null;
                    }
                }
            }

            // Advance A* waypoint index for squad orders (tighter 3.2m radius so squads pass cleanly through 3m gates!)
            let activeGoalX = (ord && ord.x != null) ? ord.x : null;
            let activeGoalZ = (ord && ord.z != null) ? ord.z : null;
            let isFinalSquadWp = true;
            if (ord && Array.isArray(ord.path) && ord.path.length > 0) {
                if (ord.pathIdx == null) ord.pathIdx = 0;
                while (ord.pathIdx < ord.path.length - 1) {
                    const wp = ord.path[ord.pathIdx];
                    if (Math.hypot(wp.x - anchorX, wp.z - anchorZ) <= 3.2) ord.pathIdx++;
                    else break;
                }
                const curWp = ord.path[Math.min(ord.pathIdx, ord.path.length - 1)];
                if (curWp) {
                    activeGoalX = curWp.x;
                    activeGoalZ = curWp.z;
                    isFinalSquadWp = (ord.pathIdx >= ord.path.length - 1);
                }
            }

            if (ord && activeGoalX != null && activeGoalZ != null) {
                const dx = activeGoalX - anchorX;
                const dz = activeGoalZ - anchorZ;
                const dist = Math.hypot(dx, dz);
                const finalDist = Math.hypot(ord.x - anchorX, ord.z - anchorZ);
                if (dist > 1.8) {
                    u.facingDeg = ((Math.atan2(dx, dz) * 180 / Math.PI) % 360 + 360) % 360;
                }
                if (isFinalSquadWp && finalDist <= 3.2 && (ord.type === "move" || ord.type === "attack_move" || ord.type === "fast")) {
                    u.order = null;
                }
            }

            // Move every individual alive on-foot soldier (formation OR Medic revive OR REINFORCING fast sprint!)
            const radF = (u.facingDeg || 0) * Math.PI / 180;
            const fwdX = Math.sin(radF), fwdZ = Math.cos(radF);
            const rightX = Math.cos(radF), rightZ = -Math.sin(radF);

            for (let mi = 0; mi < u.members.length; mi++) {
                const s = u.members[mi];
                const po = s.playerObj;
                if (!po) continue;

                // Keep embarked soldiers synced invisibly to carrier vehicle
                if (s.embarkedVehicleId >= 0) {
                    const carrier = st.vehicles.find((v) => v.id === s.embarkedVehicleId);
                    if (carrier && carrier.vehObj) {
                        this._syncObjPos(po, carrier.vehObj.X, carrier.vehObj.Y, carrier.vehObj.Z, carrier.vehObj.rotation || 0, true);
                    }
                    continue;
                }

                // Decay suppression gently
                if (s.suppression > 0) s.suppression = Math.max(0, s.suppression - dt * 0.22);

                if (s.state === "downed") {
                    po.isAlive = false;
                    po.health = 0;
                    s.bleedoutTimer -= dt;
                    if (s.bleedoutTimer <= 0) {
                        // Permanent death -> lose ticket & specialist kit, queue respawn!
                        s.isAlive = false;
                        s.state = "dead_waiting";
                        s.respawnTimer = 14.0;
                        po.isJoining = true;
                        st.tickets[s.team] = Math.max(0, st.tickets[s.team] - 1);
                        st.stats[s.team].deaths++;
                        if (window.PR_KIT_DEFS[s.roleKey] && window.PR_KIT_DEFS[s.roleKey].tier === "specialist") {
                            const kRes = (typeof SOLDIER_LOADOUT_DB !== "undefined") ? null : null;
                            s.roleKey = "rifleman";
                            po.kit = `${st.getTeamFaction(s.team)}_rifleman`;
                        }
                    }
                    continue;
                }

                if (!s.isAlive) continue;

                // If garrisoned inside a building, stay anchored on interior room/window slot!
                if (s.garrisonedBuilding && s.garrisonSlot) {
                    const sl = s.garrisonSlot;
                    this._syncObjPos(po, sl.x, sl.y, sl.z, po.rotation || u.facingDeg, false);
                    continue;
                }

                // Determine per-soldier movement destination
                let destX = null, destZ = null, spd = moveSpeedBase;
                let autoSprint = false;

                if (s.medicRevivingId != null) {
                    const patient = st.soldiers.find((x) => x.id === s.medicRevivingId);
                    if (patient && patient.state === "downed" && patient.playerObj) {
                        destX = patient.playerObj.X;
                        destZ = patient.playerObj.Z;
                        spd = 6.2;
                        autoSprint = true;
                    } else {
                        s.medicRevivingId = null;
                    }
                } else if (s.reinforcing) {
                    // Spawned at Main / FOB / Rally -> sprint rapidly back to own Squad/Sub-Squad!
                    destX = u.x + rightX * s.formOffset.right - fwdX * s.formOffset.back;
                    destZ = u.z + rightZ * s.formOffset.right - fwdZ * s.formOffset.back;
                    spd = 6.8;
                    autoSprint = true;
                    if (Math.hypot(destX - po.X, destZ - po.Z) <= 10.0) {
                        s.reinforcing = false;
                        // If parent squad is garrisoned and room has space, automatically enter too!
                        if (u.garrisonedBuildingId && window.rtsBuildings) {
                            const gb = window.rtsBuildings.getBuildingById(u.garrisonedBuildingId);
                            if (gb && gb.occupants.length < gb.capacity) {
                                const slot = gb.slots[gb.occupants.length % gb.slots.length];
                                s.garrisonedBuilding = gb.id;
                                s.garrisonSlot = slot;
                                gb.occupants.push(s.id);
                                this._syncObjPos(po, slot.x, slot.y, slot.z, u.facingDeg, true);
                                continue;
                            }
                        }
                    }
                } else if (ord && activeGoalX != null) {
                    // Hold in place if attack_move currently shooting an in-range enemy
                    if (ord.type === "attack_move" && s.engagingEnemy) {
                        spd = 0;
                    } else {
                        // Through tight waypoints/gates, file cleanly toward waypoint center; fan out at final destination!
                        const spreadScale = isFinalSquadWp ? 1.0 : 0.22;
                        destX = activeGoalX + (rightX * s.formOffset.right - fwdX * s.formOffset.back) * spreadScale;
                        destZ = activeGoalZ + (rightZ * s.formOffset.right - fwdZ * s.formOffset.back) * spreadScale;
                        if (ord.type === "fast") { spd = u.roadSpeedMs; autoSprint = true; }
                    }
                }

                // Suppression slows movement & forces crouch/prone!
                if (s.suppression > 0.72) spd *= 0.42;
                else if (s.suppression > 0.35) spd *= 0.68;

                if (destX !== null && destZ !== null && spd > 0.1) {
                    const mdx = destX - po.X;
                    const mdz = destZ - po.Z;
                    const mdist = Math.hypot(mdx, mdz);
                    if (mdist > 0.45) {
                        const step = Math.min(mdist, spd * dt);
                        let nx = po.X + (mdx / mdist) * step;
                        let nz = po.Z + (mdz / mdist) * step;
                        const groundH = this._groundY(nx, nz);

                        // Throttled wall sliding against closed buildings (every 3rd frame per soldier to keep FPS high)
                        s._wallCheckTick = ((s._wallCheckTick || (s.id & 3)) + 1) & 3;
                        if (s._wallCheckTick === 0 && typeof buildingHeightmap !== "undefined" && buildingHeightmap.initialized && typeof buildingHeightmap.resolveSoldierWallCollision === "function") {
                            const wr = buildingHeightmap.resolveSoldierWallCollision(nx, groundH, nz, "stand", po.rotation || 0, 0.75);
                            nx = wr.x;
                            nz = wr.z;
                        }
                        const ny = this._groundY(nx, nz) + (s.suppression > 0.72 ? 0.15 : (s.suppression > 0.35 ? 0.50 : 0.85));
                        const yaw = ((Math.atan2(mdx, mdz) * 180 / Math.PI) % 360 + 360) % 360;
                        this._syncObjPos(po, nx, ny, nz, yaw, false);
                    }
                }

                if (doRecordHist && typeof po.recordPosHistory === "function") {
                    po.recordPosHistory();
                }
            }
        }

        _updateVehicle(u, dt, doRecordHist) {
            const st = window.rtsState;
            const v = u.veh;
            if (!v || !v.vehObj) return;
            const vo = v.vehObj;

            if (v.smokeCooldown > 0) v.smokeCooldown = Math.max(0, v.smokeCooldown - dt);
            if (v.rearmTimer > 0) v.rearmTimer = Math.max(0, v.rearmTimer - dt);

            if (v.state === "dead_waiting") {
                v.respawnTimer -= dt;
                if (v.respawnTimer <= 0) {
                    // Respawn vehicle cleanly at Main Base with full crew, HP & ammo!
                    const sp = v.spawnPos;
                    v.state = "alive";
                    v.hp = v.maxHp;
                    v.ammo = v.maxAmmo;
                    v.flares = v.maxFlares;
                    v.cratesCarried = v.maxCrates;
                    vo.health = v.maxHp;
                    this._syncObjPos(vo, sp.x, sp.y, sp.z, sp.rot, true);
                    for (const cr of v.crew) {
                        cr.isAlive = true;
                        cr.playerObj.isAlive = true;
                        cr.playerObj.health = 100;
                        this._syncObjPos(cr.playerObj, sp.x, sp.y, sp.z, sp.rot, true);
                    }
                }
                return;
            }

            // Sync crew positions to vehicle
            for (const cr of v.crew) {
                if (cr.playerObj) {
                    this._syncObjPos(cr.playerObj, vo.X, vo.Y, vo.Z, v.turretYawDeg, true);
                }
            }

            // WARNO Jet CAS / ASF Sortie + Auto-RTB Logic
            if (v.cat === "jet") {
                const main = st.mains[u.team];
                if (v.state === "air_rtb") {
                    const dx = main.x - vo.X, dz = main.z - vo.Z;
                    const dist = Math.hypot(dx, dz);
                    const altTarget = this._groundY(main.x, main.z) + Math.min(130, Math.max(6, dist * 0.28));
                    if (dist <= 22.0) {
                        v.state = "alive";
                        v.ammo = v.maxAmmo;
                        v.flares = v.maxFlares;
                        v.hp = v.maxHp;
                        vo.health = v.maxHp;
                        v.rearmTimer = 18.0; // 18s Main rearm turnaround
                        u.order = null;
                        this._syncObjPos(vo, v.spawnPos.x, v.spawnPos.y, v.spawnPos.z, v.spawnPos.rot, true);
                    } else {
                        const spd = u.speedMs;
                        const yaw = ((Math.atan2(dx, dz) * 180 / Math.PI) % 360 + 360) % 360;
                        const nx = vo.X + (dx / dist) * Math.min(dist, spd * dt);
                        const nz = vo.Z + (dz / dist) * Math.min(dist, spd * dt);
                        const ny = vo.Y + (altTarget - vo.Y) * Math.min(1.0, dt * 2.5);
                        this._syncObjPos(vo, nx, ny, nz, yaw, false);
                    }
                } else if (u.order && (u.order.type === "cas_strike" || u.order.type === "attack" || u.order.type === "move" || u.order.type === "attack_move")) {
                    const tx = u.order.x, tz = u.order.z;
                    const dx = tx - vo.X, dz = tz - vo.Z;
                    const dist = Math.hypot(dx, dz);
                    const spd = u.speedMs;
                    const cruiseAlt = this._groundY(vo.X, vo.Z) + 125.0;
                    const yaw = ((Math.atan2(dx, dz) * 180 / Math.PI) % 360 + 360) % 360;
                    const nx = vo.X + (dx / Math.max(0.1, dist)) * spd * dt;
                    const nz = vo.Z + (dz / Math.max(0.1, dist)) * spd * dt;
                    const ny = vo.Y + (cruiseAlt - vo.Y) * Math.min(1.0, dt * 3.0);
                    this._syncObjPos(vo, nx, ny, nz, yaw, false);

                    if (dist < 42.0 || v.ammo <= 0) {
                        // Execute bombing/strafing pass or return cleanly to Main!
                        v.state = "air_rtb";
                    }
                }
                if (doRecordHist && typeof vo.recordPosHistory === "function") vo.recordPosHistory();
                return;
            }

            // Helicopters (Direct WARNO RTS map control: hover, Low/High altitude) & Ground Vehicles
            const isHeli = (v.cat === "ahe" || v.cat === "the");
            const ord = u.order;
            let desiredAlt = isHeli ? (v.altiMode === "high" ? 82.0 : 20.0) : 0.0;
            if (isHeli && !ord) {
                const main = st.mains[u.team];
                if (main && Math.hypot(vo.X - main.x, vo.Z - main.z) < 40.0) {
                    desiredAlt = 0.0; // Park smoothly on helipad when idle at Main
                }
            }

            if (ord && ord.x != null && ord.z != null) {
                // Lazy-compute A* path if order came from AI without a precomputed path
                if (!isHeli && !ord.path && window.rtsPathing && typeof window.rtsPathing.findPath === "function") {
                    const myMain = st.mains ? st.mains[u.team] : null;
                    const goingToMain = !!(myMain && Math.hypot(ord.x - myMain.x, ord.z - myMain.z) <= (myMain.radius + 90));
                    const navMode = (ord.type === "fast" || goingToMain) ? "vehicle_road" : "vehicle_tactical";
                    ord.path = window.rtsPathing.findPath(vo.X, vo.Z, ord.x, ord.z, navMode);
                    ord.pathIdx = 0;
                }

                let wpX = ord.x, wpZ = ord.z;
                let isFinalWp = true;
                if (!isHeli && Array.isArray(ord.path) && ord.path.length > 0) {
                    if (ord.pathIdx == null) ord.pathIdx = 0;
                    while (ord.pathIdx < ord.path.length - 1) {
                        const wp = ord.path[ord.pathIdx];
                        if (Math.hypot(wp.x - vo.X, wp.z - vo.Z) <= 8.5) ord.pathIdx++;
                        else break;
                    }
                    const curWp = ord.path[Math.min(ord.pathIdx, ord.path.length - 1)];
                    if (curWp) {
                        wpX = curWp.x;
                        wpZ = curWp.z;
                        isFinalWp = (ord.pathIdx >= ord.path.length - 1);
                    }
                }

                const dx = wpX - vo.X;
                const dz = wpZ - vo.Z;
                const dist = Math.hypot(dx, dz);
                const stopRad = isFinalWp ? 4.0 : 2.0;
                if (dist > stopRad) {
                    const isRev = (ord.type === "reverse");
                    const isFast = (ord.type === "fast");
                    let spd = isFast ? u.roadSpeedMs : u.speedMs;
                    if (isRev) spd *= 0.58;
                    if (ord.type === "attack_move" && v.engagingEnemy) spd = 0;

                    if (spd > 0.1) {
                        const step = Math.min(dist, spd * dt);
                        let nx = vo.X + (dx / dist) * step;
                        let nz = vo.Z + (dz / dist) * step;
                        let steerDirX = dx / dist;
                        let steerDirZ = dz / dist;

                        // Size-aware forest tree trunk & building corner weaving for ground vehicles
                        if (!isHeli && window.rtsPathing && typeof window.rtsPathing.steerAndResolveVehicle === "function") {
                            const vRad = window.rtsPathing.getVehicleRadius(v.cat);
                            const steered = window.rtsPathing.steerAndResolveVehicle(vo.X, vo.Z, steerDirX, steerDirZ, step, vRad);
                            nx = steered.x;
                            nz = steered.z;
                            steerDirX = steered.dirX;
                            steerDirZ = steered.dirZ;
                        }

                        const moveAng = Math.atan2(steerDirX, steerDirZ);
                        const targetBodyYaw = isRev
                            ? (((moveAng * 180 / Math.PI) + 180) % 360 + 360) % 360
                            : (((moveAng * 180 / Math.PI) % 360) + 360) % 360;

                        const vxStep = (nx - vo.X) / Math.max(0.001, dt);
                        const vzStep = (nz - vo.Z) / Math.max(0.001, dt);
                        const targetY = this._groundY(nx, nz) + desiredAlt;
                        const ny = isHeli ? (vo.Y + (targetY - vo.Y) * Math.min(1.0, dt * 3.0)) : targetY;
                        const curYaw = vo.rotation || targetBodyYaw;
                        const yawDiff = ((targetBodyYaw - curYaw + 540) % 360) - 180;
                        const turnStep = yawDiff * Math.min(1.0, dt * 4.5);
                        const newYaw = ((curYaw + turnStep) % 360 + 360) % 360;
                        vo._rtsVelX = vxStep;
                        vo._rtsVelZ = vzStep;
                        vo._rtsTurnRate = turnStep / Math.max(0.001, dt * 60.0);
                        this._syncObjPos(vo, nx, ny, nz, newYaw, false);
                    } else {
                        vo._rtsVelX = 0; vo._rtsVelZ = 0; vo._rtsTurnRate = 0;
                    }
                } else {
                    vo._rtsVelX = 0; vo._rtsVelZ = 0; vo._rtsTurnRate = 0;
                    if (isFinalWp && (ord.type === "move" || ord.type === "attack_move" || ord.type === "fast" || ord.type === "reverse")) {
                        u.order = null;
                    }
                    if (isHeli) {
                        const targetY = this._groundY(vo.X, vo.Z) + desiredAlt;
                        const ny = vo.Y + (targetY - vo.Y) * Math.min(1.0, dt * 3.0);
                        this._syncObjPos(vo, vo.X, ny, vo.Z, vo.rotation || 0, false);
                    }
                }
            } else {
                vo._rtsVelX = 0; vo._rtsVelZ = 0; vo._rtsTurnRate = 0;
                if (isHeli) {
                    const targetY = this._groundY(vo.X, vo.Z) + desiredAlt;
                    const ny = vo.Y + (targetY - vo.Y) * Math.min(1.0, dt * 3.0);
                    this._syncObjPos(vo, vo.X, ny, vo.Z, vo.rotation || 0, false);
                }
            }

            if (doRecordHist && typeof vo.recordPosHistory === "function") {
                vo.recordPosHistory();
            }
        }
    }

    if (typeof window !== "undefined") {
        window.rtsUnits = new RTSUnitController();
    }
})();
