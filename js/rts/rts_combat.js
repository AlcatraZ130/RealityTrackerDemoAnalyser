/**
 * rts_combat.js — Tactical PR Combat, Directional Armor, Suppressing Fire, Medics, AT/AA & Visual FX
 * Part of the "AlcatraZ" PR RTS Easter Egg
 */
(function () {
    "use strict";

    class RTSCombatManager {
        constructor() {
            this.projectiles = []; // Visual & simulated rounds/missiles/ATGMs
            this.tracers = [];     // Glowing 3D tracer streaks rendered into lines3dRenderer
            this.explosions = [];  // Timed visual explosions / smoke plumes
            this._medicTimer = 0;
        }

        clear() {
            this.projectiles = [];
            this.tracers = [];
            this.explosions = [];
        }

        _groundY(x, z) {
            return (typeof heightmap !== "undefined" && heightmap && heightmap.initialized)
                ? heightmap.getHeightFromCoords(x, z)
                : 0;
        }

        hasLOS(x1, y1, z1, x2, y2, z2) {
            // 1. Sample terrain heightmap along ray
            const dist = Math.hypot(x2 - x1, z2 - z1);
            if (dist < 4.0) return true;
            if (typeof heightmap !== "undefined" && heightmap && heightmap.initialized) {
                const steps = Math.min(18, Math.max(4, Math.floor(dist / 28.0)));
                for (let s = 1; s < steps; s++) {
                    const t = s / steps;
                    const mx = x1 + (x2 - x1) * t;
                    const mz = z1 + (z2 - z1) * t;
                    const rayY = y1 + (y2 - y1) * t;
                    if (heightmap.getHeightFromCoords(mx, mz) > rayY + 0.5) {
                        return false;
                    }
                }
            }
            // 2. Check smoke screen blocking
            if (typeof ns_activeSmoke3D !== "undefined" && Array.isArray(ns_activeSmoke3D)) {
                for (let i = 0; i < ns_activeSmoke3D.length; i++) {
                    const sm = ns_activeSmoke3D[i];
                    if (!sm || !sm.pos) continue;
                    // Closest point on 2D segment
                    const dx = x2 - x1, dz = z2 - z1;
                    const l2 = dx * dx + dz * dz;
                    if (l2 < 1) continue;
                    const u = Math.max(0, Math.min(1, ((sm.pos[0] - x1) * dx + (sm.pos[2] - z1) * dz) / l2));
                    const cx = x1 + dx * u, cz = z1 + dz * u;
                    if (Math.hypot(cx - sm.pos[0], cz - sm.pos[2]) < (sm.radius || 9.0)) {
                        return false;
                    }
                }
            }
            // 3. Building occlusion check via fast buildingHeightmap raycast if available
            if (typeof buildingHeightmap !== "undefined" && buildingHeightmap && buildingHeightmap.initialized &&
                typeof buildingHeightmap.checkTerrainAndBuildingsLOS === "function" && dist < 500) {
                // Skip if either endpoint is physically inside a garrisoned building (shooting out through windows)
                return buildingHeightmap.checkTerrainAndBuildingsLOS(
                    { x: x1, y: y1 + 1.4, z: z1 },
                    { x: x2, y: y2 + 1.4, z: z2 }
                );
            }
            return true;
        }

        spawnSmokeScreen(x, y, z, yawDeg, isVehicle) {
            if (typeof window.smoke3dRenderer !== "undefined" && window.smoke3dRenderer &&
                typeof window.smoke3dRenderer.addDynamicSmoke === "function") {
                window.smoke3dRenderer.addDynamicSmoke(x, y, z, isVehicle ? 14.0 : 9.0, 22.0);
            }
            if (typeof window.ns_activeExplosions3D !== "undefined") {
                window.ns_activeExplosions3D.push({
                    x, y: y + 0.6, z,
                    startT: window.rtsState ? window.rtsState.simTimeSec : 0,
                    radius: isVehicle ? 12.0 : 7.0,
                    type: "smoke"
                });
            }
        }

        _spawnExplosion(x, y, z, radius, team) {
            if (typeof window.ns_activeExplosions3D !== "undefined") {
                window.ns_activeExplosions3D.push({
                    x, y, z,
                    startT: window.rtsState ? window.rtsState.simTimeSec : 0,
                    radius,
                    team
                });
            }
            this.explosions.push({ x, y, z, radius, age: 0, maxAge: 0.75 });
        }

        _spawnTracer(x1, y1, z1, x2, y2, z2, r, g, b, life = 0.22) {
            this.tracers.push({ x1, y1, z1, x2, y2, z2, r, g, b, age: 0, life });
        }

        _getDirectionalArmorMultiplier(attackerX, attackerZ, targetVeh) {
            if (!targetVeh || !targetVeh.vehObj) return 1.0;
            const vo = targetVeh.vehObj;
            const fwdRad = (vo.rotation || 0) * Math.PI / 180.0;
            const fwdX = Math.sin(fwdRad), fwdZ = Math.cos(fwdRad);
            const incX = attackerX - vo.X, incZ = attackerZ - vo.Z;
            const len = Math.hypot(incX, incZ) || 1.0;
            const dot = (fwdX * (incX / len)) + (fwdZ * (incZ / len)); // +1 = front hit, -1 = rear hit
            if (dot > 0.64) return 0.70;  // Strong Front Armor (~50 deg cone)
            if (dot > -0.50) return 1.55; // Vulnerable Side Armor
            return 2.65;                  // Critical Rear Engine Deck Armor!
        }

        _damageVehicle(vehRec, rawDmg, attackerX, attackerZ, attackerTeam) {
            if (!vehRec || vehRec.state !== "alive") return;
            const st = window.rtsState;
            const mult = this._getDirectionalArmorMultiplier(attackerX, attackerZ, vehRec);
            const dmg = rawDmg * mult;
            vehRec.hp -= dmg;
            if (vehRec.vehObj) vehRec.vehObj.health = Math.max(0, vehRec.hp);

            if (vehRec.hp <= 0) {
                vehRec.hp = 0;
                vehRec.state = "dead_waiting";
                vehRec.respawnTimer = (window.RTS_VEHICLE_STATS[vehRec.cat] || {}).respawnSec || 180;
                if (vehRec.vehObj) vehRec.vehObj.health = -1;

                // Disembark / kill embarked passengers
                for (const pid of vehRec.passengers) {
                    const ps = st.soldiers.find((x) => x.id === pid);
                    if (ps) {
                        ps.isAlive = false;
                        ps.state = "dead_waiting";
                        ps.respawnTimer = 14.0;
                        ps.embarkedVehicleId = -1;
                        if (ps.playerObj) { ps.playerObj.isAlive = false; ps.playerObj.vehicleid = -1; }
                        st.tickets[ps.team] = Math.max(0, st.tickets[ps.team] - 1);
                    }
                }
                vehRec.passengers = [];
                for (const cr of vehRec.crew) {
                    cr.isAlive = false;
                    if (cr.playerObj) cr.playerObj.isAlive = false;
                }

                const cost = (window.RTS_VEHICLE_STATS[vehRec.cat] || {}).ticketCost || 10;
                st.tickets[vehRec.team] = Math.max(0, st.tickets[vehRec.team] - cost);
                st.stats[vehRec.team].vehiclesLost++;
                if (attackerTeam) st.stats[attackerTeam].kills++;

                if (vehRec.vehObj) {
                    this._spawnExplosion(vehRec.vehObj.X, vehRec.vehObj.Y + 1.5, vehRec.vehObj.Z, 12.0, attackerTeam);
                }
            }
        }

        _damageSoldier(s, dmg, attackerTeam) {
            if (!s || !s.isAlive || s.state === "downed") return;
            const st = window.rtsState;
            const garrisonMult = s.garrisonedBuilding ? 0.45 : 1.0; // Cover inside enterable buildings!
            s.hp -= dmg * garrisonMult;
            s.suppression = Math.min(1.0, s.suppression + 0.32);
            if (s.playerObj) s.playerObj.health = Math.max(0, Math.round(s.hp));

            if (s.hp <= 0) {
                s.hp = 0;
                s.state = "downed"; // Incapacitated (Medics have 60s to revive before ticket loss!)
                s.bleedoutTimer = 60.0;
                s.suppression = 0;
                if (s.playerObj) {
                    s.playerObj.isAlive = false;
                    s.playerObj.health = 0;
                }
                if (attackerTeam) st.stats[attackerTeam].kills++;
            }
        }

        updateAll(dt) {
            const st = window.rtsState;
            if (!st) return;

            // 1. Age tracer beams
            for (let i = this.tracers.length - 1; i >= 0; i--) {
                const tr = this.tracers[i];
                tr.age += dt;
                if (tr.age >= tr.life) {
                    this.tracers.splice(i, 1);
                } else if (typeof lines3dRenderer !== "undefined" && lines3dRenderer && typeof lines3dRenderer.addLine === "function") {
                    const a = 1.0 - (tr.age / tr.life);
                    lines3dRenderer.addLine(tr.x1, tr.y1, -tr.z1, tr.x2, tr.y2, -tr.z2, tr.r, tr.g, tr.b, a);
                }
            }

            // 2. Age visual explosion shockwaves
            for (let i = this.explosions.length - 1; i >= 0; i--) {
                this.explosions[i].age += dt;
                if (this.explosions[i].age >= this.explosions[i].maxAge) this.explosions.splice(i, 1);
            }

            // 3. Automatic Medic Revive Dispatch & Epipen/Bandage execution
            this._medicTimer += dt;
            const doMedicScan = (this._medicTimer >= 0.4);
            if (doMedicScan) this._medicTimer = 0;

            // Build fast unit lookup map once per frame (O(1) instead of O(N) .find() per soldier)
            const unitById = new Map();
            for (let i = 0; i < st.units.length; i++) unitById.set(st.units[i].id, st.units[i]);

            for (let i = 0; i < st.soldiers.length; i++) {
                const s = st.soldiers[i];
                if (s.isVehicleCrewOnly || !s.isAlive || !s.playerObj || s.embarkedVehicleId >= 0) continue;

                // Automatic Medic Revive
                if (s.roleKey === "medic" && !s.garrisonedBuilding) {
                    if (s.medicRevivingId != null) {
                        const pat = st.soldiers.find((x) => x.id === s.medicRevivingId);
                        if (!pat || pat.state !== "downed" || !pat.playerObj) {
                            s.medicRevivingId = null;
                        } else if (Math.hypot(pat.playerObj.X - s.playerObj.X, pat.playerObj.Z - s.playerObj.Z) <= 2.4) {
                            s.actionType = "epipen";
                            s.actionUntil = st.simTimeSec + 1.8;
                            // Revive teammate! Saves 1 ticket + restores kit!
                            pat.state = "alive";
                            pat.isAlive = true;
                            pat.hp = 85;
                            pat.bleedoutTimer = 0;
                            if (pat.playerObj) {
                                pat.playerObj.isAlive = true;
                                pat.playerObj.health = 85;
                            }
                            st.stats[s.team].revives++;
                            s.medicRevivingId = null;
                        }
                    } else if (doMedicScan) {
                        let bestPat = null, bestD = 32.0;
                        for (const p2 of st.soldiers) {
                            if (p2.team === s.team && p2.state === "downed" && p2.playerObj && !p2.isVehicleCrewOnly) {
                                const d = Math.hypot(p2.playerObj.X - s.playerObj.X, p2.playerObj.Z - s.playerObj.Z);
                                if (d < bestD) { bestD = d; bestPat = p2; }
                            }
                        }
                        if (bestPat) s.medicRevivingId = bestPat.id;
                    }
                }

                // Infantry Combat Engagement (staggered LOS scan cooldown cuts 60Hz raycasts by ~94%)
                const sq = unitById.get(s.unitId);
                s.fireCooldown = Math.max(0, s.fireCooldown - dt);
                s._scanCd = Math.max(0, (s._scanCd || 0) - dt);
                if (!sq || sq.holdFire || s.ammo <= 0 || s.medicRevivingId != null) { s.engagingEnemy = false; continue; }
                if (sq.order && sq.order.type === "fast") { s.engagingEnemy = false; continue; }
                if (s.fireCooldown > 0 || s._scanCd > 0) continue;
                s.engagingEnemy = false;
                s._scanCd = 0.24 + (s.id % 7) * 0.025;

                const isHeavyAT = (s.roleKey === "hat" || s.roleKey === "lat");
                const isAA = (s.roleKey === "aa");
                const rangeM = (s.roleKey === "sniper" || s.roleKey === "marksman") ? 360
                    : (isAA ? 520 : (isHeavyAT ? 260 : (s.roleKey === "mg" || s.roleKey === "ar" ? 210 : 155)));
                const rangeSq = rangeM * rangeM;

                const px = s.playerObj.X, py = s.playerObj.Y, pz = s.playerObj.Z;

                // Prioritize enemy aircraft if AA, or enemy armor if HAT/LAT
                let targetType = null, targetRef = null, bestScore = Infinity;

                if (isAA || isHeavyAT) {
                    for (let vi = 0; vi < st.vehicles.length; vi++) {
                        const ev = st.vehicles[vi];
                        if (ev.team === s.team || ev.state !== "alive" || !ev.vehObj) continue;
                        const isAir = (ev.cat === "ahe" || ev.cat === "the" || ev.cat === "jet");
                        if (isAA && !isAir) continue;
                        if (isHeavyAT && isAir) continue;
                        const ddx = ev.vehObj.X - px, ddz = ev.vehObj.Z - pz;
                        const dSq = ddx * ddx + ddz * ddz;
                        if (dSq > rangeSq) continue;
                        const d = Math.sqrt(dSq);
                        if (d < bestScore && this.hasLOS(px, py, pz, ev.vehObj.X, ev.vehObj.Y + 1.5, ev.vehObj.Z)) {
                            bestScore = d;
                            targetType = "veh";
                            targetRef = ev;
                        }
                    }
                }

                if (!targetRef) {
                    for (let ei = 0; ei < st.soldiers.length; ei++) {
                        const es = st.soldiers[ei];
                        if (es.team === s.team || !es.isAlive || es.isVehicleCrewOnly || es.embarkedVehicleId >= 0 || !es.playerObj) continue;
                        const ddx = es.playerObj.X - px, ddz = es.playerObj.Z - pz;
                        const dSq = ddx * ddx + ddz * ddz;
                        if (dSq > rangeSq) continue;
                        const d = Math.sqrt(dSq);
                        if (d < bestScore && this.hasLOS(px, py, pz, es.playerObj.X, es.playerObj.Y, es.playerObj.Z)) {
                            bestScore = d;
                            targetType = "sol";
                            targetRef = es;
                        }
                    }
                }

                if (targetRef) {
                    s.engagingEnemy = true;
                    const tx = (targetType === "veh") ? targetRef.vehObj.X : targetRef.playerObj.X;
                    const ty = (targetType === "veh") ? targetRef.vehObj.Y + 1.2 : targetRef.playerObj.Y + 1.2;
                    const tz = (targetType === "veh") ? targetRef.vehObj.Z : targetRef.playerObj.Z;
                    const aimYaw = ((Math.atan2(tx - px, tz - pz) * 180 / Math.PI) % 360 + 360) % 360;
                    s.playerObj.rotation = aimYaw;

                    if (targetType === "veh" && (isHeavyAT || isAA)) {
                        s.ammo--;
                        s.fireCooldown = 4.2;
                        if (isAA && targetRef.flares > 0) {
                            // Aircraft fires countermeasure flares!
                            targetRef.flares--;
                            this._spawnTracer(px, py + 1.3, pz, tx + 14, ty + 10, tz + 14, 1.0, 0.75, 0.25, 0.55);
                            this._spawnExplosion(tx + 12, ty + 6, tz + 12, 3.0, targetRef.team);
                        } else {
                            const atDmg = (s.roleKey === "hat") ? 640 : (isAA ? 340 : 290);
                            this._spawnTracer(px, py + 1.3, pz, tx, ty, tz, 1.0, 0.55, 0.15, 0.45);
                            this._spawnExplosion(tx, ty, tz, 3.5, s.team);
                            this._damageVehicle(targetRef, atDmg, px, pz, s.team);
                        }
                    } else {
                        // Small arms burst
                        s.fireCooldown = (s.roleKey === "mg" || s.roleKey === "ar") ? 0.55 : (s.roleKey === "sniper" ? 1.8 : 0.85);
                        if (Math.random() < 0.25) s.ammo = Math.max(0, s.ammo - 1);
                        this._spawnTracer(px, py + 1.35, pz, tx, ty, tz, s.team === 2 ? 0.35 : 1.0, 0.85, s.team === 2 ? 1.0 : 0.25, 0.22);

                        const hitProb = Math.max(0.18, 0.72 - (bestScore / rangeM) * 0.45) * (1.0 - s.suppression * 0.45);
                        if (targetType === "sol") {
                            targetRef.suppression = Math.min(1.0, targetRef.suppression + 0.18);
                            if (Math.random() < hitProb) {
                                const baseDmg = (s.roleKey === "sniper" || s.roleKey === "marksman") ? 95 : (s.roleKey === "grenadier" ? 52 : 34);
                                this._damageSoldier(targetRef, baseDmg, s.team);
                            }
                        } else {
                            this._damageVehicle(targetRef, 12, px, pz, s.team);
                        }
                    }
                }
            }

            // 4. Vehicle Combat Engagement (Tanks, IFVs, Helis, Armed Jeeps, Jets!)
            for (let i = 0; i < st.vehicles.length; i++) {
                const v = st.vehicles[i];
                if (v.state !== "alive" || !v.vehObj) continue;
                const u = unitById.get(v.unitId);
                const stDef = window.RTS_VEHICLE_STATS[v.cat];
                if (!u || !stDef || stDef.dmg <= 0 || u.holdFire) { v.engagingEnemy = false; continue; }

                v.fireCooldown = Math.max(0, v.fireCooldown - dt);
                v._scanCd = Math.max(0, (v._scanCd || 0) - dt);
                if (v.ammo <= 0 || v.fireCooldown > 0 || v._scanCd > 0) continue;
                v.engagingEnemy = false;
                v._scanCd = 0.22 + (v.id % 5) * 0.03;

                const vx = v.vehObj.X, vy = v.vehObj.Y + 2.0, vz = v.vehObj.Z;
                let targetType = null, targetRef = null, bestDist = stDef.range;
                const rangeSq = stDef.range * stDef.range;
                const infRange = stDef.range * 0.85;
                const infRangeSq = infRange * infRange;

                // Prioritize armored targets for Tank / IFV / AHE / Jet
                const antiArmor = (v.cat === "tank" || v.cat === "ifv" || v.cat === "ahe" || v.cat === "jet");
                if (antiArmor) {
                    for (let vi = 0; vi < st.vehicles.length; vi++) {
                        const ev = st.vehicles[vi];
                        if (ev.team === v.team || ev.state !== "alive" || !ev.vehObj) continue;
                        const isAir = (ev.cat === "ahe" || ev.cat === "the" || ev.cat === "jet");
                        if (isAir && v.cat === "tank") continue; // Tanks focus ground armor first
                        const ddx = ev.vehObj.X - vx, ddz = ev.vehObj.Z - vz;
                        const dSq = ddx * ddx + ddz * ddz;
                        if (dSq > rangeSq) continue;
                        const d = Math.sqrt(dSq);
                        if (d <= bestDist && this.hasLOS(vx, vy, vz, ev.vehObj.X, ev.vehObj.Y + 1.5, ev.vehObj.Z)) {
                            bestDist = d;
                            targetType = "veh";
                            targetRef = ev;
                        }
                    }
                }

                // Fallback target enemy infantry clusters
                if (!targetRef && v.cat !== "jet") {
                    for (let ei = 0; ei < st.soldiers.length; ei++) {
                        const es = st.soldiers[ei];
                        if (es.team === v.team || !es.isAlive || es.isVehicleCrewOnly || es.embarkedVehicleId >= 0 || !es.playerObj) continue;
                        const ddx = es.playerObj.X - vx, ddz = es.playerObj.Z - vz;
                        const dSq = ddx * ddx + ddz * ddz;
                        if (dSq > infRangeSq) continue;
                        const d = Math.sqrt(dSq);
                        if (d < bestDist && this.hasLOS(vx, vy, vz, es.playerObj.X, es.playerObj.Y + 1.0, es.playerObj.Z)) {
                            bestDist = d;
                            targetType = "sol";
                            targetRef = es;
                        }
                    }
                }

                if (targetRef) {
                    v.engagingEnemy = true;
                    const tx = (targetType === "veh") ? targetRef.vehObj.X : targetRef.playerObj.X;
                    const ty = (targetType === "veh") ? targetRef.vehObj.Y + 1.2 : targetRef.playerObj.Y + 0.8;
                    const tz = (targetType === "veh") ? targetRef.vehObj.Z : targetRef.playerObj.Z;

                    v.turretYawDeg = ((Math.atan2(tx - vx, tz - vz) * 180 / Math.PI) % 360 + 360) % 360;
                    v.ammo = Math.max(0, v.ammo - 1);
                    v.fireCooldown = stDef.reload;

                    this._spawnTracer(vx, vy + 0.4, vz, tx, ty, tz, 1.0, 0.72, 0.20, 0.35);
                    if (v.cat === "tank" || v.cat === "jet" || (v.cat === "ahe" && targetType === "veh") || (v.cat === "ifv" && targetType === "veh")) {
                        this._spawnExplosion(tx, ty, tz, v.cat === "jet" ? 9.5 : 4.5, v.team);
                    }

                    if (targetType === "veh") {
                        this._damageVehicle(targetRef, stDef.dmg, vx, vz, v.team);
                    } else {
                        // Splash damage around impact for HE / autocannon / rockets
                        const splashR = (v.cat === "tank" || v.cat === "jet") ? 14.0 : (v.cat === "ifv" || v.cat === "ahe" ? 8.0 : 2.5);
                        const infDmg = (v.cat === "tank" || v.cat === "jet") ? 120 : (v.cat === "ifv" || v.cat === "ahe" ? 70 : 38);
                        for (const es of st.soldiers) {
                            if (es.team === v.team || !es.isAlive || !es.playerObj || es.embarkedVehicleId >= 0) continue;
                            if (Math.hypot(es.playerObj.X - tx, es.playerObj.Z - tz) <= splashR) {
                                this._damageSoldier(es, infDmg, v.team);
                            }
                        }
                    }
                }
            }
        }
    }

    if (typeof window !== "undefined") {
        window.rtsCombat = new RTSCombatManager();
    }
})();
