// Part of RealityTracker Demo Analyser - Copyright (C) 2026 [KKCK] AlcatraZ.jpg
// Licensed under the GNU General Public License v3.0 (GPL-3.0), see LICENSE
// Developer Debug & Proving Ground Suite (Ctrl + Alt + D)
// - Lab 1: Continuous Mechanics Proving Ground (Real Binary .PRdemo Generator on test_airfield)
// - Lab 2: 3D Asset Museum (Vehicles, Aircraft, Deployables/Projectiles, Modular Soldiers & 361 Weapons on test_airfield)
// - Lab 3: 3D Structures Museum (Isolated Static Map Buildings, Fortifications, Props & Foliage on deagle5)

"use strict";

(function () {
    // =========================================================================
    // 1. Exact Protocol v3 Binary .PRdemo Encoder
    // =========================================================================
    class PRDemoBinaryWriter {
        constructor(initialCap = 2 * 1024 * 1024) {
            this.buf = new ArrayBuffer(initialCap);
            this.u8 = new Uint8Array(this.buf);
            this.dv = new DataView(this.buf);
            this.pos = 0;
        }

        _ensure(extra) {
            if (this.pos + extra <= this.buf.byteLength) return;
            let nextCap = this.buf.byteLength * 2;
            while (nextCap < this.pos + extra) nextCap *= 2;
            const nb = new ArrayBuffer(nextCap);
            new Uint8Array(nb).set(this.u8.subarray(0, this.pos));
            this.buf = nb;
            this.u8 = new Uint8Array(nb);
            this.dv = new DataView(nb);
        }

        beginMsg(msgType) {
            this._ensure(8);
            const lenOffset = this.pos;
            this.pos += 2; // Reserve uint16LE frame length
            this.u8[this.pos++] = msgType & 0xff;
            return lenOffset;
        }

        endMsg(lenOffset) {
            const msgLen = this.pos - (lenOffset + 2);
            this.dv.setUint16(lenOffset, msgLen, true);
        }

        u8v(v) { this._ensure(1); this.u8[this.pos++] = v & 0xff; }
        i8v(v) { this._ensure(1); this.dv.setInt8(this.pos++, Math.max(-128, Math.min(127, Math.round(v)))); }
        u16(v) { this._ensure(2); this.dv.setUint16(this.pos, v & 0xffff, true); this.pos += 2; }
        i16(v) {
            this._ensure(2);
            const c = Math.max(-32768, Math.min(32767, Math.round(v)));
            this.dv.setInt16(this.pos, c, true);
            this.pos += 2;
        }
        i32(v) { this._ensure(4); this.dv.setInt32(this.pos, v | 0, true); this.pos += 4; }
        f32(v) { this._ensure(4); this.dv.setFloat32(this.pos, v, true); this.pos += 4; }
        cstr(str) {
            const s = String(str || "");
            this._ensure(s.length + 1);
            for (let i = 0; i < s.length; i++) {
                this.u8[this.pos++] = s.charCodeAt(i) & 0x7f;
            }
            this.u8[this.pos++] = 0;
        }

        writeServerDetails(opts) {
            const o = this.beginMsg(0x00);
            this.i32(3); // Version 3
            this.f32(opts.timePerTick || 0.20);
            this.cstr(opts.ipPort || "127.0.0.1:16567");
            this.cstr(opts.serverName || "[PR 1.8.0.0] Debug Lab Proving Ground");
            this.i8v(opts.maxPlayers || 100);
            this.i16(opts.roundLength || 3600);
            this.i16(opts.briefingTime || 0);
            this.cstr(opts.mapName || "test_airfield");
            this.cstr(opts.gameMode || "gpm_cq");
            this.u8v(opts.layer || 64);
            this.cstr(opts.opfor || "ru");
            this.cstr(opts.blufor || "us");
            this.i32(opts.startTime || 1735689600);
            this.i16(opts.tickets1 != null ? opts.tickets1 : 800);
            this.i16(opts.tickets2 != null ? opts.tickets2 : 800);
            this.f32(opts.mapSize != null ? opts.mapSize : 4.0);
            this.endMsg(o);
        }

        writeDodEmpty() {
            const o = this.beginMsg(0x01);
            this.endMsg(o);
        }

        writeFlagList(flags) {
            const o = this.beginMsg(0x41);
            for (const f of flags) {
                this.u16(f.id);
                this.u8v(f.team);
                this.i16(f.x);
                this.i16(f.y);
                this.i16(f.z);
                this.u16(f.radius || 30);
            }
            this.endMsg(o);
        }

        writeFlagUpdate(id, team) {
            const o = this.beginMsg(0x40);
            this.u16(id);
            this.u8v(team);
            this.endMsg(o);
        }

        writePlayerAdd(players) {
            const o = this.beginMsg(0x11);
            for (const p of players) {
                this.u8v(p.id);
                this.cstr(p.name);
                this.cstr(p.hash || ("dbghash_" + String(p.id).padStart(4, "0") + "abcdef0123456789"));
                this.cstr(p.ip || "127.0.0.1");
            }
            this.endMsg(o);
        }

        writeSquadName(team, squad, name) {
            const o = this.beginMsg(0xA2);
            const ts = ((team === 2 ? 128 : 0) | (squad & 0x0f)) & 0xff;
            this.u8v(ts);
            this.cstr(name);
            this.endMsg(o);
        }

        writePlayerUpdates(updates) {
            if (!updates || updates.length === 0) return;
            const o = this.beginMsg(0x10);
            for (const u of updates) {
                let flags = 0;
                if (u.team !== undefined) flags |= 1;
                if (u.squad !== undefined) flags |= 2;
                if (u.vehicleid !== undefined) flags |= 4;
                if (u.health !== undefined) flags |= 8;
                if (u.score !== undefined) flags |= 16;
                if (u.scoreTW !== undefined) flags |= 32;
                if (u.kills !== undefined) flags |= 64;
                if (u.deaths !== undefined) flags |= 256;
                if (u.ping !== undefined) flags |= 512;
                if (u.isAlive !== undefined) flags |= 2048;
                if (u.x !== undefined) flags |= 8192;
                if (u.rotation !== undefined) flags |= 16384;
                if (u.kit !== undefined) flags |= 32768;

                this.u16(flags);
                this.u8v(u.id);
                if (flags & 1) this.i8v(u.team);
                if (flags & 2) {
                    const sq = ((u.isSL ? 128 : 0) + (u.squad & 0x7f)) & 0xff;
                    this.u8v(sq);
                }
                if (flags & 4) {
                    this.i16(u.vehicleid);
                    if (u.vehicleid >= 0) {
                        this.cstr(u.seatName || "");
                        this.i8v(u.slot != null ? u.slot : 0);
                    }
                }
                if (flags & 8) this.i8v(u.health);
                if (flags & 16) this.i16(u.score);
                if (flags & 32) this.i16(u.scoreTW);
                if (flags & 64) this.i16(u.kills);
                if (flags & 256) this.i16(u.deaths);
                if (flags & 512) this.i16(u.ping);
                if (flags & 2048) this.i8v(u.isAlive ? 1 : 0);
                if (flags & 8192) {
                    this.i16(u.x);
                    this.i16(u.y);
                    this.i16(u.z);
                }
                if (flags & 16384) this.i16(u.rotation);
                if (flags & 32768) this.cstr(u.kit);
            }
            this.endMsg(o);
        }

        writeVehicleAdd(id, name, maxHealth) {
            const o = this.beginMsg(0x21);
            this.i16(id);
            this.cstr(name);
            this.u16(maxHealth || 1000);
            this.endMsg(o);
        }

        writeVehicleUpdates(updates) {
            if (!updates || updates.length === 0) return;
            const o = this.beginMsg(0x20);
            for (const u of updates) {
                let flags = 0;
                if (u.team !== undefined) flags |= 0x01;
                if (u.x !== undefined) flags |= 0x02;
                if (u.rotation !== undefined) flags |= 0x04;
                if (u.health !== undefined) flags |= 0x08;
                this.u8v(flags);
                this.i16(u.id);
                if (flags & 0x01) this.i8v(u.team);
                if (flags & 0x02) {
                    this.i16(u.x);
                    this.i16(u.y);
                    this.i16(u.z);
                }
                if (flags & 0x04) this.i16(u.rotation);
                if (flags & 0x08) this.i16(u.health);
            }
            this.endMsg(o);
        }

        writeVehicleDestroyed(vehId, killerKnown = false, killerId = 0) {
            const o = this.beginMsg(0x22);
            this.i16(vehId);
            this.u8v(killerKnown ? 1 : 0);
            this.u8v(killerId || 0);
            this.endMsg(o);
        }

        writeFobAdd(id, team, x, y, z) {
            const o = this.beginMsg(0x30);
            this.i32(id);
            this.u8v(team);
            this.i16(x);
            this.i16(y);
            this.i16(z);
            this.endMsg(o);
        }

        writeFobRemove(id) {
            const o = this.beginMsg(0x31);
            this.i32(id);
            this.endMsg(o);
        }

        writeRallyAdd(team, squad, x, y, z) {
            const o = this.beginMsg(0x60);
            this.u8v(((team - 1) * 128 + squad) & 0xff);
            this.i16(x);
            this.i16(y);
            this.i16(z);
            this.endMsg(o);
        }

        writeRallyRemove(team, squad) {
            const o = this.beginMsg(0x61);
            this.u8v(((team - 1) * 128 + squad) & 0xff);
            this.endMsg(o);
        }

        writeCacheAdd(id, x, y, z) {
            const o = this.beginMsg(0x70);
            this.u8v(id);
            this.i16(x);
            this.i16(y);
            this.i16(z);
            this.endMsg(o);
        }

        writeCacheReveal(id) {
            const o = this.beginMsg(0x72);
            this.u8v(id);
            this.endMsg(o);
        }

        writeCacheRemove(id) {
            const o = this.beginMsg(0x71);
            this.u8v(id);
            this.endMsg(o);
        }

        writeSLOrder(team, squad, orderType, x, y, z) {
            const o = this.beginMsg(0xA3);
            this.u8v(((team - 1) * 128 + squad) & 0xff);
            this.i8v(orderType);
            this.i16(x);
            this.i16(y);
            this.i16(z);
            this.endMsg(o);
        }

        writeProjAdd(id, playerId, projType, templateName, yaw, x, y, z) {
            const o = this.beginMsg(0x91);
            this.u16(id);
            this.u8v(playerId);
            this.u8v(projType);
            this.cstr(templateName || "");
            this.i16(yaw);
            this.i16(x);
            this.i16(y);
            this.i16(z);
            this.endMsg(o);
        }

        writeProjUpdates(updates) {
            if (!updates || updates.length === 0) return;
            const o = this.beginMsg(0x90);
            for (const u of updates) {
                this.u16(u.id);
                this.i16(u.yaw);
                this.i16(u.x);
                this.i16(u.y);
                this.i16(u.z);
            }
            this.endMsg(o);
        }

        writeProjRemove(ids) {
            if (!ids || ids.length === 0) return;
            const o = this.beginMsg(0x92);
            const list = Array.isArray(ids) ? ids : [ids];
            for (const id of list) this.u16(id);
            this.endMsg(o);
        }

        writeKill(attackerId, victimId, weapon) {
            const o = this.beginMsg(0x50);
            this.u8v(attackerId);
            this.u8v(victimId);
            this.cstr(weapon || "ak74m");
            this.endMsg(o);
        }

        writeRevive(medicId, revivedId) {
            const o = this.beginMsg(0xA0);
            this.u8v(medicId);
            this.u8v(revivedId);
            this.endMsg(o);
        }

        writeChat(channel, playerId, text) {
            const o = this.beginMsg(0x51);
            this.u8v(channel);
            this.u8v(playerId);
            this.cstr(text);
            this.endMsg(o);
        }

        writeTick(step40ms = 5) {
            const o = this.beginMsg(0xF1);
            this.u8v(Math.max(1, Math.min(250, step40ms)));
            this.endMsg(o);
        }

        writeRoundEnd() {
            const o = this.beginMsg(0xF0);
            this.endMsg(o);
        }

        toArrayBuffer() {
            return this.buf.slice(0, this.pos);
        }
    }

    // =========================================================================
    // 2. Camera Presets & Station Definitions for Lab 1 (Mechanics Proving Ground)
    // =========================================================================
    const BASE_Y = 42; // Flat central apron elevation on test_airfield (~42.3m)
    const STANCES = ["stand", "crouch", "prone"];
    const STANCE_Y = { stand: BASE_Y + 1, crouch: BASE_Y + 1, prone: BASE_Y };

    const MECHANICS_STATIONS = [
        {
            id: "s1_heal",
            num: 1,
            title: "1. Medics & Bandaging (3 Stances)",
            desc: "3 Medic+Wounded pairs (stand/crouch/prone) raising/lowering HP + 3 soldiers self-bandaging.",
            worldX: -200, worldY: BASE_Y + 1.2, worldZ: 0,
            camPos: [-201, BASE_Y + 2.1, 5.8],
            lookAt: [-201, BASE_Y + 0.85, 0]
        },
        {
            id: "s2_revive",
            num: 2,
            title: "2. Revive / Epipen (3 Stances)",
            desc: "3 Medic+Downed pairs in continuous loop: death -> Epipen (4s) -> Revive in stand, crouch, and prone.",
            worldX: -145, worldY: BASE_Y + 1.1, worldZ: 0,
            camPos: [-145, BASE_Y + 2.0, 5.6],
            lookAt: [-145, BASE_Y + 0.75, 0]
        },
        {
            id: "s3_launchers",
            num: 3,
            title: "3. LAT / HAT / AA (3x3 Matrix)",
            desc: "9 shooters (LAT RPG-7, HAT SRAW/Eryx, and AA Igla) in all 3 stances firing in a loop with smoke and trails.",
            worldX: -90, worldY: BASE_Y + 1.3, worldZ: -6,
            camPos: [-84, BASE_Y + 2.8, 9.2],
            lookAt: [-90, BASE_Y + 0.95, -5]
        },
        {
            id: "s4_shovel",
            num: 4,
            title: "4. FOB, Shovel, Ammo & Grapple",
            desc: "Continuous FOB and Bunker construction/demolition with shovel in 3 stances + Ammokit + Grappling Hook.",
            worldX: -28, worldY: BASE_Y + 1.4, worldZ: 2,
            camPos: [-28, BASE_Y + 3.6, 13.5],
            lookAt: [-28, BASE_Y + 1.1, 2]
        },
        {
            id: "s5_ordnance",
            num: 5,
            title: "5. Grenades, Smoke, Mines & C4",
            desc: "Continuous throwing/planting of Frag, Smoke (3D screen), AT/AP Mines, Claymore, C4, and IED in all 3 stances.",
            worldX: 25, worldY: BASE_Y + 1.2, worldZ: 0,
            camPos: [25, BASE_Y + 3.0, 11.5],
            lookAt: [25, BASE_Y + 0.9, 0]
        },
        {
            id: "s6_sl_orders",
            num: 6,
            title: "6. Squad Lead, Orders & Caches",
            desc: "SL cycling all orders (Attack/Defend/Move/Build/Observe), Rally, Flag Capture, and Weapon Caches.",
            worldX: 75, worldY: BASE_Y + 1.5, worldZ: 8,
            camPos: [75, BASE_Y + 10.0, 22.0],
            lookAt: [75, BASE_Y + 1.0, 14]
        },
        {
            id: "s7_turrets",
            num: 7,
            title: "7. Rotating Turrets & Gunners",
            desc: "T-90, M1A2, BMP-3, LAV-25, Shilka, Humvee .50cal, UAZ MG, and TOW rotating 360 degrees and firing.",
            worldX: 140, worldY: BASE_Y + 2.2, worldZ: 0,
            camPos: [140, BASE_Y + 6.5, 24.0],
            lookAt: [140, BASE_Y + 1.8, 0]
        },
        {
            id: "s8_ground_phys",
            num: 8,
            title: "8. Suspension & Vehicle Crash",
            desc: "Truck vs Tank accelerating/cornering/braking + 2 Jeeps colliding head-on in a continuous loop.",
            worldX: 0, worldY: BASE_Y + 2.0, worldZ: -110,
            camPos: [0, BASE_Y + 14.0, 152.0],
            lookAt: [0, BASE_Y + 1.5, -110]
        },
        {
            id: "s9_helis",
            num: 9,
            title: "9. 4-Helicopter Flight Circuit",
            desc: "1) Hover + vertical climb, 2) Pure lateral strafe, 3) Sprint + J-hook flare brake, 4) Continuous banked orbit.",
            worldX: 0, worldY: 78, worldZ: 155,
            camPos: [0, 88, -82],
            lookAt: [0, 76, 155]
        },
        {
            id: "s10_jets_mortar",
            num: 10,
            title: "10. Fighter Jets & Mortars",
            desc: "A-10 level straight pass (roll 0), F-16 & MiG-29 in banked figure-8 circuit + ballistic Mortar battery.",
            worldX: 0, worldY: 205, worldZ: 0,
            camPos: [0, 225, 390],
            lookAt: [0, 195, 0]
        },
        {
            id: "s11_wrecks",
            num: 11,
            title: "11. Wrecks: 3 States, Drops & Progression",
            desc: "6 classes (Car, Truck, APC, Tank, Heli, Jet) in 3 wreck states, low/high drops, and full damage progression until despawn.",
            worldX: -250, worldY: BASE_Y + 3.0, worldZ: -200,
            camPos: [-250, BASE_Y + 26.0, 128.0],
            lookAt: [-250, BASE_Y + 3.0, -205]
        },
        {
            id: "s12_ragdolls",
            num: 12,
            title: "12. Infantry Ragdolls (4 Modes)",
            desc: "Soldiers dying with BF2 Verlet ragdoll (real skin, no kit): static shot, running in motion, radial grenade, and varied angles.",
            worldX: 222, worldY: BASE_Y + 1.2, worldZ: -175,
            camPos: [222, BASE_Y + 5.5, 193.0],
            lookAt: [222, BASE_Y + 0.9, -175]
        },
        {
            id: "s13_stances",
            num: 13,
            title: "13. Stance Transitions",
            desc: "Continuous cycles between Stand, Crouch, and Prone (full cycle, Stand-Prone, tactical Stand-Crouch peek, Crouch-Prone, and running dolphin-dive).",
            worldX: 282, worldY: BASE_Y + 1.2, worldZ: -175,
            camPos: [282, BASE_Y + 2.6, 184.5],
            lookAt: [282, BASE_Y + 0.9, -175]
        },
        {
            id: "s14_effects",
            num: 14,
            title: "14. PR Effects & Damage States",
            desc: "Vehicles: 1) Light white smoke, 2) Yellow sparks ONLY (no smoke), 3) Grey/black smoke + grey sparks, 4) Flames bleeding HP until explosion + Heli (<50% HP bleed-down + 3 explosions 10s apart) + White trails & explosions.",
            worldX: 0, worldY: BASE_Y + 2.2, worldZ: -222,
            camPos: [-2, BASE_Y + 14.5, 256.0],
            lookAt: [-2, BASE_Y + 2.2, -220]
        },
        {
            id: "s15_supply_fob_sec",
            num: 15,
            title: "15. Supplies, FOB Foundation & Secondaries",
            desc: "Logi dropping 2 large crates (FOB + TOW = 4u) + Heli air-dropping crate + FOB starting as foundation (<50%) and building (>=50%) + Crates persist until FOB destroyed + Pistol, Knife & Shotgun kills.",
            worldX: 158, worldY: BASE_Y + 2.2, worldZ: -220,
            camPos: [158, BASE_Y + 16.0, 260.0],
            lookAt: [158, BASE_Y + 2.0, -218]
        },
        {
            id: "s16_smooth_aim",
            num: 16,
            title: "16. Smooth Aiming (Static, Moving & Non-Kill)",
            desc: "Forward-facing soldiers and vehicles smoothly rotating and elevating (no snapping) toward off-crosshair targets (static & moving) and projectile directions (LAT/Tank) even without kills.",
            worldX: 280, worldY: BASE_Y + 2.0, worldZ: -220,
            camPos: [280, BASE_Y + 14.0, 258.0],
            lookAt: [280, BASE_Y + 2.0, -218]
        },
        {
            id: "s17_flares",
            num: 17,
            title: "17. Predictive Flares (Heli & Jet Dogfight)",
            desc: "Helicopter flying straight vs MANPADS (1st missile detonates on flare after 5-flare burst, 2nd hits due to late reaction) + 2-Jet dogfight (1st AIM-9 decoyed by flares, 2nd connects & shoots down).",
            worldX: 430, worldY: BASE_Y + 34.0, worldZ: -220,
            camPos: [430, BASE_Y + 42.0, 315.0],
            lookAt: [430, BASE_Y + 46.0, -245]
        }
    ];

    // =========================================================================
    // 3. Synthetic Continuous .PRdemo Generator (Lab 1)
    // =========================================================================
    function buildMechanicsProvingGroundDemo() {
        const w = new PRDemoBinaryWriter(3 * 1024 * 1024);
        const dt = 0.20; // 5 Hz (5 * 0.04s per tick) -> dense, smooth, parses 240s in <50ms
        const totalDuration = 240.0; // 4 full minutes + seamless auto-loop
        const totalTicks = Math.round(totalDuration / dt);
        const forcedStances = {};

        w.writeServerDetails({
            timePerTick: dt,
            serverName: "[PR 1.8.0.0] Debug Lab - Mechanics Proving Ground",
            mapName: "test_airfield",
            gameMode: "gpm_cq",
            layer: 64,
            opfor: "ru",
            blufor: "us",
            tickets1: 999,
            tickets2: 999,
            mapSize: 4.0
        });
        w.writeDodEmpty();
        w.writeFlagList([
            { id: 101, team: 2, x: 75, y: BASE_Y, z: 26, radius: 22 },
            { id: 102, team: 1, x: -200, y: BASE_Y, z: 45, radius: 20 }
        ]);

        // Allocate all test players
        const players = [];
        let nextPid = 0;
        const allocPlayer = (name, team, squad, kit, x, z, rot, stance, isSL = false) => {
            const id = nextPid++;
            if (stance) forcedStances[id] = stance;
            players.push({
                id, name, team, squad, kit,
                x, y: stance ? STANCE_Y[stance] : (BASE_Y + 1), z,
                rot: rot || 0, stance: stance || "stand", isSL: !!isSL
            });
            return players[players.length - 1];
        };

        // --- Station 1: Medics Healing + Self-Dressing (X = -200, Z = 0) ---
        const s1Pairs = STANCES.map((st, idx) => {
            const bx = -208 + idx * 5;
            const medic = allocPlayer(`S1_Medic_${st}`, 2, 2, "us_medic", bx - 1, 0, 90, st);
            const patient = allocPlayer(`S1_Patient_${st}`, 2, 2, "us_rifleman", bx + 1, 0, 270, st);
            return { st, idx, medic, patient };
        });
        const s1SelfDress = STANCES.map((st, idx) => {
            const bx = -190 + idx * 4;
            return allocPlayer(`S1_SelfDress_${st}`, 1, 2, "ru_rifleman", bx, 0, 180, st);
        });

        // --- Station 2: Continuous Kill -> Epipen -> Revive (X = -145, Z = 0) ---
        const s2Sniper = allocPlayer("S2_Executioner", 2, 9, "us_sniper", -145, 55, 180, "prone");
        const s2Pairs = STANCES.map((st, idx) => {
            const bx = -151 + idx * 6;
            const medic = allocPlayer(`S2_RevMedic_${st}`, 1, 3, "ru_medic", bx, -1, 0, st);
            const victim = allocPlayer(`S2_Victim_${st}`, 1, 3, "ru_rifleman", bx, 1, 180, "stand");
            return { st, idx, medic, victim };
        });

        // --- Station 3: 3x3 Matrix LAT / HAT / AA Launchers (X = -90, Z = 0..-14) ---
        const s3Configs = [
            { role: "LAT", kit: "ru_riflemanat", team: 1, projType: 32, tmpl: "rpg7_warhead_pg7vs", z: 0 },
            { role: "HAT", kit: "hamas_at",      team: 1, projType: 33, tmpl: "rpg29_pg29v",        z: -7 },
            { role: "AA",  kit: "ru_aa",         team: 1, projType: 35, tmpl: "igla_9k38",          z: -14 }
        ];
        const s3Shooters = [];
        for (let r = 0; r < s3Configs.length; r++) {
            const cfg = s3Configs[r];
            for (let c = 0; c < STANCES.length; c++) {
                const st = STANCES[c];
                const px = -96 + c * 6;
                const p = allocPlayer(`S3_${cfg.role}_${st}`, cfg.team, 4, cfg.kit, px, cfg.z, 0, st);
                s3Shooters.push({ p, cfg, st, offsetSec: r * 2.6 + c * 0.9 });
            }
        }

        // --- Station 4: FOB + Deployable Shovel + Combat Engineer Pouch + Medic (No Shovel) + Ammokit + Grappling Hook (X = -41..-11) ---
        const s4FobSL = allocPlayer("S4_FobSL", 2, 5, "us_officer", -40, 2, 0, "stand", true);
        const s4FobAllies = STANCES.map((st, idx) => allocPlayer(`S4_FobAlly_${st}`, 2, 5, "us_rifleman", -41 + idx * 3, 6, 180, st));
        const s4FobEnemies = [
            allocPlayer("S4_FobEnemy_stand", 1, 5, "ru_rifleman", -41, 28, 180, "stand"),
            allocPlayer("S4_FobEnemy_crouch", 1, 5, "ru_rifleman", -38, 28, 180, "crouch"),
            allocPlayer("S4_FobEnemy_Eng", 1, 5, "ru_engineer", -35, 28, 180, "stand")
        ];

        const s4DepAllies = [
            allocPlayer("S4_DepBuild_stand", 2, 5, "us_rifleman", -29, 1, 0, "stand"),
            allocPlayer("S4_DepBuild_crouch", 2, 5, "us_specialist", -26, 1, 0, "crouch"),
            allocPlayer("S4_DepBuild_prone", 2, 5, "us_ar", -23, 1, 0, "prone"),
            allocPlayer("S4_CombatEng_Pouch", 2, 5, "us_engineer", -22, 4, 270, "stand"),
            allocPlayer("S4_Medic_NoShovel", 2, 5, "us_medic", -30, 4, 90, "stand")
        ];
        const s4AmmoMen = STANCES.map((st, idx) => allocPlayer(`S4_Ammo_${st}`, 2, 5, "us_rifleman", -19 + idx * 3, -3, 180, st));
        const s4Breacher = allocPlayer("S4_Grapple", 2, 5, "us_specialist", -11, 2, 0, "stand");

        // --- Station 5: Grenades, Smoke, Mines, Claymore, C4 & IED (X = +25, Z = 0) ---
        const s5Items = [
            { label: "Frag",     kit: "us_rifleman",   team: 2, projType: 38, tmpl: "ushgr_m67",       fly: true },
            { label: "Smoke",    kit: "us_officer",    team: 2, projType: 39, tmpl: "ushgr_m83",       fly: true },
            { label: "ATMine",   kit: "ru_engineer",   team: 1, projType: 1,  tmpl: "at_mine",         fly: false },
            { label: "APMine",   kit: "us_engineer",   team: 2, projType: 2,  tmpl: "usmin_m2a3",      fly: false },
            { label: "Claymore", kit: "us_sniper",     team: 2, projType: 4,  tmpl: "usmin_claymore",  fly: false },
            { label: "C4",       kit: "us_engineer",   team: 2, projType: 5,  tmpl: "c4_explosives",   fly: false },
            { label: "IED",      kit: "hamas_engineer",team: 1, projType: 6,  tmpl: "insrg_mine_ied",  fly: false }
        ];
        const s5Actors = s5Items.map((cfg, idx) => {
            const st = STANCES[idx % 3];
            const px = 13 + idx * 4;
            const p = allocPlayer(`S5_${cfg.label}_${st}`, cfg.team, 6, cfg.kit, px, 0, 0, st);
            return { p, cfg, st, offsetSec: idx * 1.3 };
        });

        // --- Station 6: Squad Leader Giving Orders, Rally, Flag & Caches (X = +75) ---
        const s6SL = allocPlayer("S6_Alpha_SL", 2, 1, "us_officer", 75, 2, 0, "stand", true);
        const s6Member1 = allocPlayer("S6_Alpha_Medic", 2, 1, "us_medic", 72, 0, 0, "crouch");
        const s6Member2 = allocPlayer("S6_Alpha_MG", 2, 1, "us_mg", 78, 0, 0, "prone");

        // --- Vehicles Allocation ---
        let nextVid = 1;
        const vehicles = [];
        const allocVeh = (name, team, maxHp, x, y, z, rot) => {
            const id = nextVid++;
            const v = { id, name, team, maxHp, x, y, z, rot: rot || 0, hp: maxHp };
            vehicles.push(v);
            return v;
        };

        // Station 4 Deployables
        const vS4Bunker = allocVeh("deployable_bunker", 2, 1000, -26, BASE_Y, 4, 0);
        const vS4Grapple = allocVeh("grapplinghookropecontainer", 2, 100, -11, BASE_Y + 4, 4, 0);

        // Station 7: Rotating Turret Armor, Technicals & TOW (X = +112..+168, Z = 0)
        const s7Specs = [
            { vName: "ru_tnk_t90",       team: 1, drvSeat: "ru_tnk_t90",       gunSeat: "ru_tnk_t90_gunner",       fireType: 40, fireTmpl: "tnk_125mm_he", rateDeg: 32 },
            { vName: "us_tnk_m1a2",      team: 2, drvSeat: "us_tnk_m1a2",      gunSeat: "us_tnk_m1a2_gunner",      fireType: 40, fireTmpl: "tnk_120mm_m829", rateDeg: -28 },
            { vName: "ru_ifv_bmp3",      team: 1, drvSeat: "ru_ifv_bmp3",      gunSeat: "ru_ifv_bmp3_gunner",      fireType: 40, fireTmpl: "30mm_2a72_he", rateDeg: 40 },
            { vName: "us_apc_lav25",     team: 2, drvSeat: "us_apc_lav25",     gunSeat: "us_apc_lav25_gunner",     fireType: 40, fireTmpl: "25mm_m242_he", rateDeg: -36 },
            { vName: "mec_aav_shilka",   team: 1, drvSeat: "mec_aav_shilka",   gunSeat: "mec_aav_shilka_gunner",   fireType: 0,  fireTmpl: "",             rateDeg: 55 },
            { vName: "us_jep_hmmwv",     team: 2, drvSeat: "us_jep_hmmwv",     gunSeat: "us_jep_hmmwv_gunner",     fireType: 0,  fireTmpl: "",             rateDeg: 45 },
            { vName: "mec_jep_uaz_mg",   team: 1, drvSeat: "mec_jep_uaz_mg",   gunSeat: "mec_jep_uaz_mg_reargunner", fireType: 0, fireTmpl: "",            rateDeg: -45 },
            { vName: "ats_tow",          team: 2, drvSeat: null,               gunSeat: "ats_tow",                 fireType: 34, fireTmpl: "tow_missile",  rateDeg: 22 }
        ];
        const s7Units = s7Specs.map((sp, idx) => {
            const vx = 108 + idx * 10;
            const veh = allocVeh(sp.vName, sp.team, 1500, vx, BASE_Y, 0, 0);
            const kit = sp.team === 1 ? "ru_rifleman" : "us_rifleman";
            const driver = sp.drvSeat ? allocPlayer(`S7_Drv_${idx}`, sp.team, 7, kit, vx, 0, 0, null) : null;
            const gunner = allocPlayer(`S7_Gun_${idx}`, sp.team, 7, kit, vx, 0, 0, null);
            return { sp, idx, veh, driver, gunner };
        });

        // Station 8: Ground Physics (Accel/S-Turn/Brake + Head-On Collision Crash)
        const vS8Truck = allocVeh("cf_trk_logistics", 2, 1000, -90, BASE_Y, -90, 90);
        const pS8TruckDrv = allocPlayer("S8_TruckDrv", 2, 8, "us_rifleman", -90, -90, 90, null);
        const vS8Tank = allocVeh("idf_tnk_merkava", 2, 2000, -90, BASE_Y, -104, 90);
        const pS8TankDrv = allocPlayer("S8_TankDrv", 2, 8, "us_rifleman", -90, -104, 90, null);

        const vS8CrashA = allocVeh("us_jep_hmmwv", 2, 1000, -60, BASE_Y, -125, 90);
        const pS8CrashADrv = allocPlayer("S8_CrashBlue", 2, 8, "us_rifleman", -60, -125, 90, null);
        const vS8CrashB = allocVeh("mec_jep_uaz", 1, 1000, 60, BASE_Y, -125, 270);
        const pS8CrashBDrv = allocPlayer("S8_CrashRed", 1, 8, "ru_rifleman", 60, -125, 270, null);

        // Station 9: 4 Helicopters (Hover/Vertical, Pure Strafe, Sprint+J-Hook, Circular Orbit)
        const vHeliHover  = allocVeh("us_the_uh60",      2, 1200, -140, 72, 150, 180);
        const pHeliHover  = allocPlayer("S9_Heli_Hover",  2, 9, "us_pilot", -140, 150, 180, null);
        const vHeliStrafe = allocVeh("mec_ahe_mi24",     1, 1500, -45,  72, 150, 180);
        const pHeliStrafe = allocPlayer("S9_Heli_Strafe", 1, 9, "ru_pilot", -45,  150, 180, null);
        const vHeliJHook  = allocVeh("ru_ahe_mi8amtsh",  1, 1200,  55,  76, 110, 0);
        const pHeliJHook  = allocPlayer("S9_Heli_JHook",  1, 9, "ru_pilot",  55,  110, 0, null);
        const vHeliOrbit  = allocVeh("us_the_uh60_soar", 2, 1200, 165,  82, 165, 0);
        const pHeliOrbit  = allocPlayer("S9_Heli_Orbit",  2, 9, "us_pilot", 165,  165, 0, null);

        // Station 10: Jets (Level Cruise + Figure-8 Aerobatic Track) + Mortar Battery
        const vJetLevel = allocVeh("us_jet_a10a", 2, 1500, -750, 175, 40, 90);
        const pJetLevel = allocPlayer("S10_Jet_Level_A10", 2, 9, "us_pilot", -750, 40, 90, null);
        const vJetFig8A = allocVeh("us_jet_f16",  2, 1500, 0, 230, 0, 45);
        const pJetFig8A = allocPlayer("S10_Jet_Fig8_F16", 2, 9, "us_pilot", 0, 0, 45, null);
        const vJetFig8B = allocVeh("ru_jet_mig29", 1, 1500, 0, 250, 0, 225);
        const pJetFig8B = allocPlayer("S10_Jet_Fig8_MiG29", 1, 9, "ru_pilot", 0, 0, 225, null);

        const vMortar = allocVeh("deployable_mortar_m252", 2, 500, 195, BASE_Y, 0, 0);
        const pMortarGunner = allocPlayer("S10_MortarOperator", 2, 7, "us_rifleman", 195, -1, 0, "crouch");

        // --- Station 11: Vehicle Wrecks Lab Shooter (X = -250, Z = -155) ---
        const pS11Shooter = allocPlayer("S11_AT_Tester", 1, 4, "ru_hat", -250, -155, 180, "stand");

        // --- Station 12: Soldier Ragdolls (X = +198..+246, Z = -175) ---
        const pS12Shooter   = allocPlayer("S12_Rifleman",    1, 3, "ru_rifleman",  210, -162, 180, "stand");
        const pS12Grenadier = allocPlayer("S12_Grenadier",   1, 3, "ru_grenadier", 232, -162, 180, "stand");
        const s12StaticVictims = [
            allocPlayer("S12_Static_Front", 2, 2, "us_rifleman", 200, -175,   0, "stand"),
            allocPlayer("S12_Static_Side",  2, 2, "us_medic",    204, -175,  90, "stand"),
            allocPlayer("S12_Static_Back",  2, 2, "us_ar",       208, -175, 180, "stand")
        ];
        const s12MovingVictims = [
            allocPlayer("S12_Run_A", 2, 2, "us_rifleman", 215, -184, 0, "stand"),
            allocPlayer("S12_Run_B", 2, 2, "ru_rifleman", 220, -184, 0, "stand")
        ];
        const s12GrenVictims = [
            allocPlayer("S12_Gren_N", 2, 2, "us_rifleman", 232, -173, 180, "stand"),
            allocPlayer("S12_Gren_W", 2, 2, "us_medic",    229, -177,  60, "stand"),
            allocPlayer("S12_Gren_E", 2, 2, "ru_medic",    235, -177, 300, "stand")
        ];
        const s12MiscVictims = [
            allocPlayer("S12_Crouch_Shot", 2, 2, "us_marksman", 242, -175, 20, "crouch"),
            allocPlayer("S12_Stand_Diag",  2, 2, "ru_officer",  246, -175, 315, "stand")
        ];

        // --- Station 13: Posture Transitions (Stand <-> Crouch <-> Prone + Dolphin Dive) (X = +274..+290, Z = -175) ---
        const pS13FullCycle   = allocPlayer("S13_Cycle_All",     2, 2, "us_rifleman",   274, -175, 180, "stand");
        const pS13StandProne  = allocPlayer("S13_Stand_Prone",   1, 4, "ru_riflemanat", 278, -175, 180, "stand");
        const pS13StandCrouch = allocPlayer("S13_Stand_Crouch",  2, 6, "us_mg",         282, -175, 180, "stand");
        const pS13CrouchProne = allocPlayer("S13_Crouch_Prone",  2, 5, "us_specialist", 286, -175, 180, "crouch");
        const pS13DolphinDive = allocPlayer("S13_Dolphin_Dive",  1, 3, "ru_rifleman",   290, -168, 180, "stand");

        // --- Station 14: PR Effects & Live Vehicle + Helicopter Damage States (X = -52..+48, Z = -222) ---
        // Left Wing: 3 steady reference stages + 1 critical M1A2 bleeding HP to explosion + 1 progressive BMP-3 hit by RPGs
        const vS14Dmg70 = allocVeh("us_jep_hmmwv",     2, 1000, -52, BASE_Y, -222, 180);
        vS14Dmg70.hp = 600; // 60% HP -> Stage 1: Light white smoke ONLY
        const vS14Dmg50 = allocVeh("us_trk_logistics", 2, 1000, -42, BASE_Y, -222, 180);
        vS14Dmg50.hp = 360; // 36% HP -> Stage 2: YELLOW SPARKS ONLY (NO SMOKE!)
        const vS14Dmg25 = allocVeh("us_apc_stryker",   2, 1300, -32, BASE_Y, -222, 180);
        vS14Dmg25.hp = 235; // 18% HP -> Stage 3: GREY/BLACK SMOKE + GREY SPARKS
        const vS14Dmg10 = allocVeh("us_tnk_m1a2",      2, 1700, -21, BASE_Y, -222,   0);
        vS14Dmg10.hp = 150; //  9% HP -> Stage 4: On fire (also bleeds down in Station 14!)

        const pS14ProgShooter = allocPlayer("S14_Prog_AT",     2, 4, "us_riflemanat", -9, -236, 0, "crouch");
        const pS14AaShooter   = allocPlayer("S14_Heli_AA",     1, 4, "ru_aa",        -22, -236, 0, "stand");
        // Right Wing: Real weapons triggering Frag, RPG Backblast+White Trail+AT, 120mm Tank Cannon+HE, Huge 155mm, and Flares
        const pS14Grenadier   = allocPlayer("S14_Frag_Throw",  2, 6, "us_rifleman",    8, -236, 0, "stand");
        const pS14RpgGunner   = allocPlayer("S14_RPG_Blast",   1, 4, "ru_at",         20, -236, 0, "stand");
        const vS14TankShooter = allocVeh("us_tnk_m1a2",        2, 1700,               34, BASE_Y, -236, 0);
        const pS14TankDrv     = allocPlayer("S14_Tank_Drv",    2, 7, "us_rifleman",   34, -236, 0, null);
        const pS14TankGun     = allocPlayer("S14_Tank_Gun",    2, 7, "us_rifleman",   34, -236, 0, null);
        const pS14ArtySpotter = allocPlayer("S14_Arty_IED",    1, 6, "hamas_engineer",48, -236, 0, "crouch");
        const vS14HeliFlare   = allocVeh("us_the_uh60",        2, 1700,               28, BASE_Y + 22, -206, 90);
        vS14HeliFlare.hp = 1700; // Intact flare-dispensing helicopter
        const pS14HeliPilot   = allocPlayer("S14_Heli_Flares", 2, 9, "us_pilot",      28, -206, 90, null);

        // --- Station 15: Predicted Supply Crates, FOB Foundation (<50% -> >=50%) & Secondary Weapon Kills (X = +120..+196, Z = -222) ---
        // Wing A: Logi truck drops 2 large crates (4u) -> FOB (<50% foundation -> >=50% built) -> TOW (+2u) -> enemy dig-down & FOB destroy (crates vanish!)
        const vS15Logi        = allocVeh("us_trk_logistics",   2, 1000,               96, BASE_Y, -222, 90);
        const pS15LogiDrv     = allocPlayer("S15_Logi_Drv",    2, 8, "us_rifleman",   96, -222, 90, null);
        const pS15BuildA      = allocPlayer("S15_FobBuild_A",  2, 5, "us_rifleman",  133, -222, 90, "crouch");
        const pS15BuildB      = allocPlayer("S15_FobBuild_B",  2, 5, "us_rifleman",  136, -225,  0, "crouch");
        const pS15BuildC      = allocPlayer("S15_FobBuild_C",  2, 5, "us_rifleman",  139, -222, 270, "crouch");
        const pS15EnemyDigA   = allocPlayer("S15_EnemyDig_A",  1, 5, "ru_rifleman",  134, -238,  0, "stand");
        const pS15EnemyDigB   = allocPlayer("S15_EnemyDig_B",  1, 5, "ru_rifleman",  138, -238,  0, "stand");
        // Wing B: UH-60 air-drops a large supply crate onto a permanent FOB (crate stays visible!)
        const vS15HeliDrop    = allocVeh("us_the_uh60",        2, 1700,              162, BASE_Y + 34, -172, 180);
        const pS15HeliPilot   = allocPlayer("S15_Heli_Sup",    2, 9, "us_pilot",     162, -172, 180, null);
        const pS15HeliBuildA  = allocPlayer("S15_HeliFob_A",   2, 5, "us_rifleman",  159, -205, 90, "crouch");
        const pS15HeliBuildB  = allocPlayer("S15_HeliFob_B",   2, 5, "us_rifleman",  165, -205, 270, "crouch");
        // Wing C: Secondary Weapon Kill Prediction (Pistol, Knife, Shotgun)
        const pS15PistolAtk   = allocPlayer("S15_Kill_Pistol", 2, 6, "us_rifleman",  178, -226,  0, "stand");
        const pS15PistolVic   = allocPlayer("S15_Vic_Pistol",  1, 6, "ru_rifleman",  178, -218, 180, "stand");
        const pS15KnifeAtk    = allocPlayer("S15_Kill_Knife",  2, 6, "us_rifleman",  186, -224,  0, "stand");
        const pS15KnifeVic    = allocPlayer("S15_Vic_Knife",   1, 6, "ru_rifleman",  186, -222, 180, "stand");
        const pS15ShotgunAtk  = allocPlayer("S15_Kill_Shotgun",2, 6, "us_breacher",  194, -226,  0, "stand");
        const pS15ShotgunVic  = allocPlayer("S15_Vic_Shotgun", 1, 6, "ru_rifleman",  194, -218, 180, "stand");

        // --- Station 16: Smooth Aiming (Off-Crosshair Static, Moving Target, Tank & LAT Non-Kill Projectiles) (X = +244..+318, Z = -232..-204) ---
        // 1. Soldier facing North (0 deg) killing an off-crosshair static target (+38 deg right)
        const pS16StatAtk     = allocPlayer("S16_Rifle_Static",2, 6, "us_rifleman",  246, -232,   0, "stand");
        const pS16StatVic     = allocPlayer("S16_Tgt_Static",  1, 6, "ru_rifleman",  260, -214, 180, "stand");
        // 2. Soldier facing North (0 deg) tracking & killing a laterally sprinting moving target
        const pS16MovAtk      = allocPlayer("S16_Rifle_Moving",2, 6, "us_marksman",  268, -232,   0, "crouch");
        const pS16MovVic      = allocPlayer("S16_Tgt_Moving",  1, 6, "ru_rifleman",  256, -210,  90, "stand");
        // 3. M1A2 Tank facing North (0 deg): tracks moving enemy + fires elevated 120mm shell off-axis (NO KILL!)
        const vS16Tank        = allocVeh("us_tnk_m1a2",        2, 1700,              292, BASE_Y, -232, 0);
        const pS16TankDrv     = allocPlayer("S16_Tank_Drv",    2, 7, "us_rifleman",  292, -232,   0, null);
        const pS16TankGun     = allocPlayer("S16_Tank_Gun",    2, 7, "us_rifleman",  292, -232,   0, null);
        const pS16TankMovVic  = allocPlayer("S16_Tank_MovTgt", 1, 7, "ru_rifleman",  282, -206,  90, "stand");
        // 4. LAT Infantry facing North (0 deg) firing elevated off-axis rocket (+26 deg yaw, +18 deg pitch, NO KILL!)
        const pS16LatNoKill   = allocPlayer("S16_LAT_NoKill",  2, 4, "us_riflemanat",316, -232,   0, "stand");

        // --- Station 17: Predictive Countermeasure Flares (Heli vs MANPADS + 2-Jet Dogfight) (X = +330..+530, Z = -340..-185) ---
        const vS17Heli        = allocVeh("us_the_uh60",        2, 1200,              330, BASE_Y + 34, -235, 90);
        const pS17HeliPilot   = allocPlayer("S17_Heli_Pilot",  2, 9, "us_pilot",     330, -235,  90, null);
        const pS17Manpad      = allocPlayer("S17_MANPADS_AA",  1, 4, "ru_aa",        425, -185,   0, "stand");
        const vS17JetAtk      = allocVeh("us_jet_f16",         2, 1500,              310, BASE_Y + 74, -295, 90);
        const pS17JetAtkPilot = allocPlayer("S17_F16_Pilot",   2, 9, "us_pilot",     310, -295,  90, null);
        const vS17JetTgt      = allocVeh("ru_jet_mig29",       1, 1500,              385, BASE_Y + 74, -295, 90);
        const pS17JetTgtPilot = allocPlayer("S17_MiG29_Pilot", 1, 9, "ru_pilot",     385, -295,  90, null);

        // --- Emit Initial Setup Packets (Tick 0) ---
        w.writePlayerAdd(players);
        w.writeSquadName(2, 1, "ALPHA ORDERS");
        w.writeSquadName(2, 2, "MEDICS HEAL");
        w.writeSquadName(1, 3, "EPIPEN REVIVE");
        w.writeSquadName(1, 4, "LAT HAT AA");
        w.writeSquadName(2, 5, "FOB SHOVEL");
        w.writeSquadName(2, 6, "ORDNANCE LAB");
        w.writeSquadName(2, 7, "TURRET ARMOR");
        w.writeSquadName(2, 8, "GROUND PHYS");
        w.writeSquadName(2, 9, "AIR WING");

        for (const v of vehicles) {
            w.writeVehicleAdd(v.id, v.name, v.maxHp);
        }
        w.writeVehicleUpdates(vehicles.map(v => ({
            id: v.id, team: v.team, x: v.x, y: v.y, z: v.z, rotation: v.rot, health: v.hp
        })));

        // Seat vehicle crews
        const crewMap = new Map();
        for (const u of s7Units) {
            if (u.driver) crewMap.set(u.driver.id, { vid: u.veh.id, seat: u.sp.drvSeat, slot: 0 });
            crewMap.set(u.gunner.id, { vid: u.veh.id, seat: u.sp.gunSeat, slot: u.driver ? 1 : 0 });
        }
        crewMap.set(pS8TruckDrv.id,  { vid: vS8Truck.id,  seat: "cf_trk_logistics", slot: 0 });
        crewMap.set(pS8TankDrv.id,   { vid: vS8Tank.id,   seat: "idf_tnk_merkava",  slot: 0 });
        crewMap.set(pS8CrashADrv.id, { vid: vS8CrashA.id, seat: "us_jep_hmmwv",     slot: 0 });
        crewMap.set(pS8CrashBDrv.id, { vid: vS8CrashB.id, seat: "mec_jep_uaz",      slot: 0 });
        crewMap.set(pHeliHover.id,   { vid: vHeliHover.id,  seat: "us_the_uh60",      slot: 0 });
        crewMap.set(pHeliStrafe.id,  { vid: vHeliStrafe.id, seat: "mec_ahe_mi24",     slot: 0 });
        crewMap.set(pHeliJHook.id,   { vid: vHeliJHook.id,  seat: "ru_ahe_mi8amtsh",  slot: 0 });
        crewMap.set(pHeliOrbit.id,   { vid: vHeliOrbit.id,  seat: "us_the_uh60_soar", slot: 0 });
        crewMap.set(pJetLevel.id,    { vid: vJetLevel.id,   seat: "us_jet_a10a",      slot: 0 });
        crewMap.set(pJetFig8A.id,    { vid: vJetFig8A.id,   seat: "us_jet_f16",       slot: 0 });
        crewMap.set(pJetFig8B.id,    { vid: vJetFig8B.id,   seat: "ru_jet_mig29",     slot: 0 });
        crewMap.set(pS14TankDrv.id,  { vid: vS14TankShooter.id, seat: "us_tnk_m1a2",  slot: 0 });
        crewMap.set(pS14TankGun.id,  { vid: vS14TankShooter.id, seat: "us_tnk_m1a2_gunner", slot: 1 });
        crewMap.set(pS14HeliPilot.id,{ vid: vS14HeliFlare.id,   seat: "us_the_uh60",  slot: 0 });
        crewMap.set(pS15LogiDrv.id,  { vid: vS15Logi.id,        seat: "us_trk_logistics", slot: 0 });
        crewMap.set(pS15HeliPilot.id,{ vid: vS15HeliDrop.id,    seat: "us_the_uh60",  slot: 0 });
        crewMap.set(pS16TankDrv.id,  { vid: vS16Tank.id,        seat: "us_tnk_m1a2",  slot: 0 });
        crewMap.set(pS16TankGun.id,  { vid: vS16Tank.id,        seat: "us_tnk_m1a2_gunner", slot: 1 });
        crewMap.set(pS17HeliPilot.id,   { vid: vS17Heli.id,     seat: "us_the_uh60",  slot: 0 });
        crewMap.set(pS17JetAtkPilot.id, { vid: vS17JetAtk.id,   seat: "us_jet_f16",   slot: 0 });
        crewMap.set(pS17JetTgtPilot.id, { vid: vS17JetTgt.id,   seat: "ru_jet_mig29", slot: 0 });

        w.writePlayerUpdates(players.map(p => {
            const c = crewMap.get(p.id);
            return {
                id: p.id,
                team: p.team,
                squad: p.squad,
                isSL: p.isSL,
                vehicleid: c ? c.vid : -1,
                seatName: c ? c.seat : "",
                slot: c ? c.slot : 0,
                health: 100,
                score: 10,
                scoreTW: 5,
                kills: 0,
                deaths: 0,
                ping: 24,
                isAlive: true,
                x: p.x,
                y: p.y,
                z: p.z,
                rotation: p.rot,
                kit: p.kit
            };
        }));

        w.writeChat(0x30, 0, "[DEBUG LAB] Continuous Mechanics Proving Ground Active - All 17 stations looping.");
        w.writeTick(5);

        // --- Dynamic Simulation State ---
        let nextProjId = 1;
        let nextDynVehId = 200;
        const activeProjs = []; // { id, x0, y0, z0, vx, vy, vz, g, yaw, tSpawn, tEnd }
        const activeTempVehs = []; // { id, tRemove }
        let fobActiveId = null;
        let cacheActive = false;
        let flagOwner = 2;

        // Station 11 dynamic wreck test entities
        const s11Classes = [
            { tpl: "us_jep_hmmwv",     hp: 1100, x: -315 },
            { tpl: "us_trk_logistics", hp: 1000, x: -293 },
            { tpl: "us_apc_stryker",   hp: 1300, x: -271 },
            { tpl: "us_tnk_m1a2",      hp: 1700, x: -249 },
            { tpl: "us_the_uh60",      hp: 1700, x: -227 },
            { tpl: "us_jet_f16",       hp: 1800, x: -205 }
        ];
        const s11StateRowsZ = [-170, -192, -214]; // Row 0: Fresh wreck, Row 1: Burning wreck, Row 2: Secondary explosion
        const s11RowVehIds = [[], [], []];
        const s11AirDrops = [
            { tpl: "us_the_uh60", hp: 1700, x: -300, z: -245, agl: 12,  vx: 9,  vz: 0, id: -1 },
            { tpl: "us_the_uh60", hp: 1700, x: -272, z: -245, agl: 85,  vx: 14, vz: 0, id: -1 },
            { tpl: "us_jet_f16",  hp: 1800, x: -236, z: -245, agl: 10,  vx: 22, vz: 0, id: -1 },
            { tpl: "us_jet_f16",  hp: 1800, x: -208, z: -245, agl: 115, vx: 32, vz: 0, id: -1 }
        ];
        const s11ProgUnits = [
            { tpl: "us_tnk_m1a2",    hp: 1700, x: -176, z: -186, id: -1 },
            { tpl: "us_apc_stryker", hp: 1300, x: -176, z: -208, id: -1 }
        ];
        let s14ProgVehId = -1;
        let s14BleedHeliId = -1;
        let s15FobIdCounter = 5100;
        let s15ActiveFobId = null;
        let s15TowVehId = -1;
        let s15PermFobPlaced = false;

        const normDeg = (d) => (((Math.round(d) % 360) + 360) % 360);

        const spawnBallisticProj = (shooterId, projType, tmpl, x0, y0, z0, vx, vy, vz, grav, durSec, tNow) => {
            const id = (nextProjId++ % 60000) + 1;
            const yaw = normDeg(Math.atan2(vx, vz) * 180 / Math.PI);
            w.writeProjAdd(id, shooterId, projType, tmpl, yaw, x0, y0, z0);
            if (durSec <= dt * 1.1) {
                activeProjs.push({ id, staticOnly: true, x0, y0, z0, yaw, tSpawn: tNow, tEnd: tNow + Math.max(0.4, durSec) });
            } else {
                activeProjs.push({ id, staticOnly: false, x0, y0, z0, vx, vy, vz, g: grav, yaw, tSpawn: tNow, tEnd: tNow + durSec });
            }
        };

        // --- Main Tick Loop (1..totalTicks) ---
        for (let tk = 1; tk <= totalTicks; tk++) {
            const t = tk * dt;
            const pUpd = [];
            const vUpd = [];

            // -----------------------------------------------------------------
            // Station 1: Continuous Medic Heal + Lone Soldier Dressing (50-tick / 45-tick cycles)
            // -----------------------------------------------------------------
            for (const pair of s1Pairs) {
                const cycTk = (tk + pair.idx * 12) % 50;
                if (cycTk === 2) {
                    pUpd.push({ id: pair.patient.id, health: 30, x: pair.patient.x, y: pair.patient.y, z: pair.patient.z });
                    pUpd.push({ id: pair.medic.id, x: pair.medic.x, y: pair.medic.y, z: pair.medic.z });
                } else {
                    const stepTicks = [9, 15, 21, 27, 33, 39, 45];
                    const sIdx = stepTicks.indexOf(cycTk);
                    if (sIdx !== -1) {
                        pUpd.push({ id: pair.patient.id, health: Math.min(100, 40 + sIdx * 10) });
                    }
                }
            }
            for (let i = 0; i < s1SelfDress.length; i++) {
                const p = s1SelfDress[i];
                const cycTk = (tk + i * 15) % 45;
                if (cycTk === 3) {
                    pUpd.push({ id: p.id, health: 40, x: p.x, y: p.y, z: p.z });
                } else if (cycTk === 25) {
                    pUpd.push({ id: p.id, health: 72, x: p.x, y: p.y, z: p.z });
                } else if (cycTk === 38) {
                    pUpd.push({ id: p.id, health: 100 });
                }
            }

            // -----------------------------------------------------------------
            // Station 2: Continuous Kill -> Epipen (4s lead) -> Revive (55-tick / 11s cycle)
            // -----------------------------------------------------------------
            for (const pair of s2Pairs) {
                const cycTk = (tk + pair.idx * 16) % 55;
                if (cycTk === 5 && tk >= 5) {
                    w.writeKill(s2Sniper.id, pair.victim.id, "us_sniper_m24");
                    pUpd.push({ id: pair.victim.id, isAlive: false, health: 0 });
                } else if (cycTk === 31 && tk >= 25) {
                    w.writeRevive(pair.medic.id, pair.victim.id);
                    pUpd.push({ id: pair.victim.id, isAlive: true, health: 65, x: pair.victim.x, y: pair.victim.y, z: pair.victim.z });
                }
            }

            // -----------------------------------------------------------------
            // Station 3: 3x3 LAT / HAT / AA Simultaneous Volley Firing (50-tick / 10s cycle)
            // -----------------------------------------------------------------
            if (tk % 50 === 25) {
                for (const sh of s3Shooters) {
                    if (sh.cfg.role === "AA") {
                        spawnBallisticProj(sh.p.id, 35, sh.cfg.tmpl, sh.p.x, BASE_Y + 2, sh.p.z + 1, 4, 58, 72, -2.0, 2.8, t);
                    } else if (sh.cfg.role === "HAT") {
                        const pType = (sh.st === "crouch") ? 34 : 33;
                        spawnBallisticProj(sh.p.id, pType, sh.cfg.tmpl, sh.p.x, BASE_Y + 1, sh.p.z + 1, 0, 12, 85, -3.5, 2.4, t);
                    } else {
                        spawnBallisticProj(sh.p.id, 32, sh.cfg.tmpl, sh.p.x, BASE_Y + 1, sh.p.z + 1, 0, 14, 92, -6.5, 2.2, t);
                    }
                }
            }

            // -----------------------------------------------------------------
            // Station 4: FOB Shovel + Deployable Shovel + Ammo + Grapple
            // -----------------------------------------------------------------
            const fobTk = tk % 220;
            if (tk === 2 || fobTk === 3) {
                if (fobActiveId !== null) {
                    w.writeFobRemove(fobActiveId);
                    fobActiveId = null;
                }
                fobActiveId = 5000 + tk;
                // Move enemies away while allies dig FOB up
                for (const ep of s4FobEnemies) pUpd.push({ id: ep.id, x: ep.x, y: ep.y, z: 28 });
                for (const ap of s4FobAllies) pUpd.push({ id: ap.id, x: ap.x, y: ap.y, z: 6 });
                w.writeFobAdd(fobActiveId, 2, -38, BASE_Y, 5);
            } else if (fobTk === 120) {
                // Move allies back and move enemy engineers adjacent to FOB to shovel it down!
                for (const ap of s4FobAllies) pUpd.push({ id: ap.id, x: ap.x, y: ap.y, z: -18 });
                for (const ep of s4FobEnemies) pUpd.push({ id: ep.id, x: ep.x, y: ep.y, z: 6 });
            } else if (fobTk === 210 && fobActiveId !== null) {
                w.writeFobRemove(fobActiveId);
                fobActiveId = null;
            }
            // Keep stationary position history fresh every 1.6s so _predMovedDistance === 0
            if (tk % 8 === 0) {
                for (const ap of s4FobAllies) {
                    pUpd.push({ id: ap.id, x: ap.x, y: ap.y, z: (fobTk < 120 ? 6 : -18) });
                }
                for (const ep of s4FobEnemies) {
                    pUpd.push({ id: ep.id, x: ep.x, y: ep.y, z: (fobTk >= 120 && fobTk < 210 ? 6 : 28) });
                }
                for (const dp of s4DepAllies) {
                    pUpd.push({ id: dp.id, x: dp.x, y: dp.y, z: dp.z });
                }
            }

            // Deployable Bunker continuous shovel health steps every 1.4s
            if (tk % 7 === 0) {
                const wave = Math.sin(t * 0.55);
                vS4Bunker.hp = Math.round(600 + 350 * wave);
                vUpd.push({ id: vS4Bunker.id, health: vS4Bunker.hp });
            }

            // Ammokit drops every 9s (45 ticks) across the 3 stances
            for (let i = 0; i < s4AmmoMen.length; i++) {
                const am = s4AmmoMen[i];
                if ((tk + i * 15) % 45 === 20) {
                    const aid = nextDynVehId++;
                    w.writeVehicleAdd(aid, "ammo_drop", 100);
                    w.writeVehicleUpdates([{ id: aid, team: 2, x: am.x, y: BASE_Y, z: am.z - 1, rotation: 0, health: 100 }]);
                    activeTempVehs.push({ id: aid, tRemove: t + 4.5 });
                }
            }

            // Breacher grappling hook throw + rope climb/hang/rappel-down cycle (14s = 70 ticks)
            const grapTk = tk % 70;
            if (grapTk === 15) {
                const gid = nextDynVehId++;
                w.writeVehicleAdd(gid, "grapplinghookropecontainer", 100);
                w.writeVehicleUpdates([{ id: gid, team: 2, x: s4Breacher.x, y: BASE_Y, z: s4Breacher.z + 1, rotation: 0, health: 100 }]);
                activeTempVehs.push({ id: gid, tRemove: t + 3.0 });
            } else if (grapTk >= 22 && grapTk <= 58) {
                let climbFrac = 0;
                if (grapTk <= 38) {
                    climbFrac = (grapTk - 22) / 16.0; // Climb up rope (`rappel_up`)
                } else if (grapTk <= 43) {
                    climbFrac = 1.0; // Pause hanging on rope (`rappel_hang`)
                } else {
                    climbFrac = 1.0 - (grapTk - 43) / 15.0; // Rappel down rope (`rappel_down`)
                }
                const climbY = BASE_Y + Math.round(climbFrac * 7);
                vUpd.push({ id: vS4Grapple.id, x: -11, y: climbY, z: 4, rotation: 0 });
                pUpd.push({ id: s4Breacher.id, vehicleid: vS4Grapple.id, seatName: "grapplinghookropecontainer", slot: 0, x: -11, y: climbY, z: 4 });
            } else if (grapTk === 59) {
                pUpd.push({ id: s4Breacher.id, vehicleid: -1, x: s4Breacher.x, y: s4Breacher.y, z: s4Breacher.z });
            }

            // Cleanup expired temporary ammo_drop / grapple containers
            for (let k = activeTempVehs.length - 1; k >= 0; k--) {
                if (t >= activeTempVehs[k].tRemove) {
                    w.writeVehicleDestroyed(activeTempVehs[k].id, false, 0);
                    activeTempVehs.splice(k, 1);
                }
            }

            // -----------------------------------------------------------------
            // Station 5: Ordnance (Frag, Smoke, Mines, Claymore, C4, IED)
            // -----------------------------------------------------------------
            for (let i = 0; i < s5Actors.length; i++) {
                const act = s5Actors[i];
                if ((tk + i * 7) % 48 === 21 && tk >= 18) {
                    if (act.cfg.fly) {
                        spawnBallisticProj(act.p.id, act.cfg.projType, act.cfg.tmpl, act.p.x, BASE_Y + 1, act.p.z + 1, 0, 11, 18, -9.8, 2.2, t);
                    } else {
                        spawnBallisticProj(act.p.id, act.cfg.projType, act.cfg.tmpl, act.p.x, BASE_Y, act.p.z + 2, 0, 0, 0, 0, 4.0, t);
                    }
                }
            }

            // -----------------------------------------------------------------
            // Station 6: Squad Leader Cycling Orders, Rally, Flag & Caches
            // -----------------------------------------------------------------
            if (tk % 25 === 2) {
                const orderIdx = Math.floor(tk / 25) % 5;
                const orderTypes = [1, 2, 3, 4, 5];
                const ang = (orderIdx / 5) * Math.PI * 2;
                const ox = Math.round(75 + Math.cos(ang) * 24);
                const oz = Math.round(20 + Math.sin(ang) * 24);
                w.writeSLOrder(2, 1, orderTypes[orderIdx], ox, BASE_Y, oz);
            }
            if (tk % 75 === 5) {
                w.writeRallyRemove(2, 1);
                w.writeRallyAdd(2, 1, 70, BASE_Y, 6);
            }
            if (tk % 60 === 10) {
                flagOwner = (flagOwner === 2) ? 1 : 2;
                w.writeFlagUpdate(101, flagOwner);
            }
            const cacheCyc = tk % 80;
            if (cacheCyc === 4 && !cacheActive) {
                w.writeCacheAdd(1, 84, BASE_Y, 12);
                cacheActive = true;
            } else if (cacheCyc === 28 && cacheActive) {
                w.writeCacheReveal(1);
            } else if (cacheCyc === 64 && cacheActive) {
                w.writeCacheRemove(1);
                cacheActive = false;
            }

            // -----------------------------------------------------------------
            // Station 7: Rotating Turrets & Tank/IFV/TOW Firing
            // -----------------------------------------------------------------
            for (const u of s7Units) {
                const gunYaw = normDeg(t * u.sp.rateDeg + u.idx * 35);
                pUpd.push({ id: u.gunner.id, rotation: gunYaw });
                if (u.sp.fireType > 0) {
                    if ((tk + u.idx * 11) % 50 === 25) {
                        const rad = gunYaw * Math.PI / 180;
                        const spd = (u.sp.fireType === 34) ? 75 : 135;
                        const muzzleX = Math.round(u.veh.x + Math.sin(rad) * 4);
                        const muzzleZ = Math.round(u.veh.z + Math.cos(rad) * 4);
                        spawnBallisticProj(
                            u.gunner.id, u.sp.fireType, u.sp.fireTmpl,
                            muzzleX, BASE_Y + 2, muzzleZ,
                            Math.sin(rad) * spd, (u.sp.fireType === 34 ? 2 : 5), Math.cos(rad) * spd,
                            (u.sp.fireType === 34 ? 0 : -3.0), 2.2, t
                        );
                    }
                }
            }

            // -----------------------------------------------------------------
            // Station 8: Ground Vehicle Suspension (Accel/S-Turn/Brake) & Crash
            // -----------------------------------------------------------------
            // 8A: Truck & Tank shuttle with brisk acceleration, S-curve weave, and hard brake (20s cycle)
            const s8Phase = (t % 20.0) / 20.0; // 0..1
            let s8Progress, s8Dir;
            if (s8Phase < 0.45) {
                const u = s8Phase / 0.45;
                // Smooth ease-in-out with strong initial accel & strong end braking
                s8Progress = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
                s8Dir = 90;
            } else if (s8Phase < 0.50) {
                s8Progress = 1.0;
                s8Dir = 90;
            } else if (s8Phase < 0.95) {
                const u = (s8Phase - 0.50) / 0.45;
                s8Progress = 1.0 - (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
                s8Dir = 270;
            } else {
                s8Progress = 0.0;
                s8Dir = 270;
            }
            const s8X = -95 + s8Progress * 190;
            const s8Weave = Math.sin(s8Progress * Math.PI * 2) * 12;
            const s8Slope = Math.cos(s8Progress * Math.PI * 2) * (Math.PI * 2 * 12 / 190);
            const weaveYaw = normDeg(s8Dir - Math.atan(s8Slope) * 180 / Math.PI * (s8Dir === 90 ? 1 : -1));

            vUpd.push({ id: vS8Truck.id, x: s8X, y: BASE_Y, z: -86 + s8Weave, rotation: weaveYaw });
            pUpd.push({ id: pS8TruckDrv.id, x: s8X, y: BASE_Y + 1, z: -86 + s8Weave, rotation: weaveYaw });
            vUpd.push({ id: vS8Tank.id, x: s8X, y: BASE_Y, z: -104 + s8Weave, rotation: weaveYaw });
            pUpd.push({ id: pS8TankDrv.id, x: s8X, y: BASE_Y + 1, z: -104 + s8Weave, rotation: weaveYaw });

            // 8B: Two Jeeps accelerating head-on and slamming to a dead stop at X = +/-3 (12s cycle)
            const crashCyc = t % 12.0;
            let cDist;
            if (crashCyc < 4.0) {
                // Accelerate quadratically from 68m out right into impact at 3.5m!
                const u = crashCyc / 4.0;
                cDist = 68.0 - (68.0 - 3.5) * (u * u);
            } else if (crashCyc < 6.5) {
                // Dead-stop collision hold (sharp velocity discontinuity dv > 30 m/s!)
                cDist = 3.5;
            } else if (crashCyc < 10.5) {
                // Reverse back to start
                const u = (crashCyc - 6.5) / 4.0;
                cDist = 3.5 + (68.0 - 3.5) * (u * u * (3 - 2 * u));
            } else {
                cDist = 68.0;
            }
            vUpd.push({ id: vS8CrashA.id, x: -cDist, y: BASE_Y, z: -125, rotation: 90 });
            pUpd.push({ id: pS8CrashADrv.id, x: -cDist, y: BASE_Y + 1, z: -125, rotation: 90 });
            vUpd.push({ id: vS8CrashB.id, x: cDist, y: BASE_Y, z: -125, rotation: 270 });
            pUpd.push({ id: pS8CrashBDrv.id, x: cDist, y: BASE_Y + 1, z: -125, rotation: 270 });

            // -----------------------------------------------------------------
            // Station 9: 4 Helicopters Continuous Flight Patterns
            // -----------------------------------------------------------------
            // Heli 1: Pure hover + smooth vertical climb/descent
            const h1Y = 74 + Math.sin(t * 0.65) * 14;
            vUpd.push({ id: vHeliHover.id, x: -140, y: h1Y, z: 150, rotation: 180 });
            pUpd.push({ id: pHeliHover.id, x: -140, y: h1Y, z: 150, rotation: 180 });

            // Heli 2: Pure lateral strafe left <-> right while nose stays locked South (180 deg)
            const h2X = -45 + Math.sin(t * 0.75) * 38;
            vUpd.push({ id: vHeliStrafe.id, x: h2X, y: 74, z: 150, rotation: 180 });
            pUpd.push({ id: pHeliStrafe.id, x: h2X, y: 74, z: 150, rotation: 180 });

            // Heli 3: Fast forward sprint + J-hook braking flare (16s cycle)
            const jhPhase = (t % 16.0) / 16.0;
            let jhU, jhRot;
            if (jhPhase < 0.38) {
                const u = jhPhase / 0.38;
                jhU = u < 0.65 ? (u / 0.65) * 0.78 : 0.78 + 0.22 * (1 - Math.pow(1 - (u - 0.65) / 0.35, 3));
                jhRot = 0;
            } else if (jhPhase < 0.50) {
                jhU = 1.0;
                jhRot = Math.round(((jhPhase - 0.38) / 0.12) * 180);
            } else if (jhPhase < 0.88) {
                const u = (jhPhase - 0.50) / 0.38;
                const fwd = u < 0.65 ? (u / 0.65) * 0.78 : 0.78 + 0.22 * (1 - Math.pow(1 - (u - 0.65) / 0.35, 3));
                jhU = 1.0 - fwd;
                jhRot = 180;
            } else {
                jhU = 0.0;
                jhRot = Math.round(180 + ((jhPhase - 0.88) / 0.12) * 180) % 360;
            }
            const h3Z = 95 + jhU * 155;
            vUpd.push({ id: vHeliJHook.id, x: 55, y: 76, z: h3Z, rotation: jhRot });
            pUpd.push({ id: pHeliJHook.id, x: 55, y: 76, z: h3Z, rotation: jhRot });

            // Heli 4: Continuous coordinated circular bank orbit (R = 62m, omega = 0.52 rad/s -> ~32 m/s)
            const h4Ang = t * 0.52;
            const h4X = 165 + Math.cos(h4Ang) * 62;
            const h4Z = 165 + Math.sin(h4Ang) * 62;
            const h4Yaw = normDeg(Math.atan2(-Math.sin(h4Ang), Math.cos(h4Ang)) * 180 / Math.PI);
            vUpd.push({ id: vHeliOrbit.id, x: h4X, y: 82, z: h4Z, rotation: h4Yaw });
            pUpd.push({ id: pHeliOrbit.id, x: h4X, y: 82, z: h4Z, rotation: h4Yaw });

            // -----------------------------------------------------------------
            // Station 10: Jets (Straight Level Pass + Figure-8) + High-Arc Mortars
            // -----------------------------------------------------------------
            // Jet 1 (A-10): Straight rock-steady level pass at 140 m/s across [-840..+840] (24s cycle)
            const j1Cyc = t % 24.0;
            let j1X, j1Z, j1Yaw;
            if (j1Cyc < 12.0) {
                j1X = -840 + (j1Cyc / 12.0) * 1680;
                j1Z = 40;
                j1Yaw = 90;
            } else {
                // Note: > 450m jump cleanly splits pre-sim track into a new straight return pass!
                j1X = 840 - ((j1Cyc - 12.0) / 12.0) * 1680;
                j1Z = -40;
                j1Yaw = 270;
            }
            vUpd.push({ id: vJetLevel.id, x: j1X, y: 175, z: j1Z, rotation: j1Yaw });
            pUpd.push({ id: pJetLevel.id, x: j1X, y: 175, z: j1Z, rotation: j1Yaw });

            // Jet 2 (F-16) & Jet 3 (MiG-29): Continuous smooth Figure-8 with climbs & dives
            const evalJetFig8 = (phaseRad, baseAlt) => {
                const x = 620 * Math.sin(phaseRad);
                const z = 310 * Math.sin(2 * phaseRad);
                const y = baseAlt + 48 * Math.cos(phaseRad);
                const vx = 620 * Math.cos(phaseRad);
                const vz = 620 * Math.cos(2 * phaseRad);
                const yaw = normDeg(Math.atan2(vx, vz) * 180 / Math.PI);
                return { x, y, z, yaw };
            };
            const f16 = evalJetFig8(t * 0.24, 235);
            vUpd.push({ id: vJetFig8A.id, x: f16.x, y: f16.y, z: f16.z, rotation: f16.yaw });
            pUpd.push({ id: pJetFig8A.id, x: f16.x, y: f16.y, z: f16.z, rotation: f16.yaw });

            const mig = evalJetFig8(t * 0.24 + Math.PI, 255);
            vUpd.push({ id: vJetFig8B.id, x: mig.x, y: mig.y, z: mig.z, rotation: mig.yaw });
            pUpd.push({ id: pJetFig8B.id, x: mig.x, y: mig.y, z: mig.z, rotation: mig.yaw });

            // Mortar Battery: Fires steep parabolic mortar shell every 6.0s (30 ticks)
            if (tk % 30 === 5) {
                // Parabolic arc: 5.0s flight, apex ~145m, lands 250m North
                spawnBallisticProj(pMortarGunner.id, 37, "mortar_shell_81mm", 195, BASE_Y + 2, 2, 0, 49.0, 50.0, -19.6, 5.0, t);
            }

            // -----------------------------------------------------------------
            // Station 11: Vehicle Wrecks (6 Classes x 3 States, Air Drops, Progressive Damage)
            // -----------------------------------------------------------------
            // A. 6 Vehicle Classes x 3 Wreck States (90-tick / 18s cycle)
            const s11Cyc = tk % 90;
            if (s11Cyc === 2) {
                // Spawn fresh intact vehicles across all 3 rows
                for (let r = 0; r < 3; r++) {
                    s11RowVehIds[r] = [];
                    for (let c = 0; c < s11Classes.length; c++) {
                        const cls = s11Classes[c];
                        const vid = nextDynVehId++;
                        w.writeVehicleAdd(vid, cls.tpl, cls.hp);
                        vUpd.push({ id: vid, team: 2, x: cls.x, y: BASE_Y, z: s11StateRowsZ[r], rotation: 0, health: cls.hp });
                        s11RowVehIds[r].push({ id: vid, x: cls.x, z: s11StateRowsZ[r] });
                    }
                }
            }
            if (s11Cyc === 4) {
                // Incoming HAT/LAT volley hits Row 0, 1, 2
                for (let r = 0; r < 3; r++) {
                    for (let c = 0; c < s11Classes.length; c++) {
                        const cls = s11Classes[c];
                        spawnBallisticProj(pS11Shooter.id, 4, "rpg7_heat", cls.x, BASE_Y + 2, s11StateRowsZ[r] + 18, 0, 0, -22.5, 0, 0.8, t);
                    }
                }
            }
            if (s11Cyc === 8) {
                // All 3 rows transition into geom2 wrecks
                for (let r = 0; r < 3; r++) {
                    for (const item of s11RowVehIds[r]) {
                        w.writeVehicleDestroyed(item.id, true, pS11Shooter.id);
                    }
                }
            }
            if (s11Cyc === 14) {
                // Row 1 (Burning Wreck state): follow-up RPG/AT hit drops wreckHP <= 45% -> intense flames!
                for (const item of s11RowVehIds[1]) {
                    spawnBallisticProj(pS11Shooter.id, 4, "rpg7_heat", item.x, BASE_Y + 1, item.z, 0, 0, 0, 0, 0.4, t);
                    spawnBallisticProj(pS11Shooter.id, 2, "m67_grenade", item.x + 1, BASE_Y + 1, item.z, 0, 0, 0, 0, 0.4, t);
                }
            }
            if (s11Cyc === 24) {
                // Row 2 (Secondary Explosion state): C4/HAT finishes wreckHP -> secondary explosion & disappears!
                for (const item of s11RowVehIds[2]) {
                    spawnBallisticProj(pS11Shooter.id, 3, "c4_explosive", item.x, BASE_Y + 1, item.z, 0, 0, 0, 0, 0.4, t);
                }
            }
            if (s11Cyc === 84) {
                // Clean up Row 0 & Row 1 wrecks before next cycle respawn
                for (let r = 0; r < 2; r++) {
                    for (const item of s11RowVehIds[r]) {
                        spawnBallisticProj(pS11Shooter.id, 3, "c4_explosive", item.x, BASE_Y + 1, item.z, 0, 0, 0, 0, 0.4, t);
                    }
                }
            }

            // B. Aircraft Crash Drops: Low vs High Altitude (70-tick / 14s cycle)
            const s11AirCyc = tk % 70;
            if (s11AirCyc === 2) {
                for (const ad of s11AirDrops) {
                    ad.id = nextDynVehId++;
                    w.writeVehicleAdd(ad.id, ad.tpl, ad.hp);
                    vUpd.push({ id: ad.id, team: 2, x: ad.x - ad.vx * 1.0, y: BASE_Y + ad.agl, z: ad.z, rotation: 90, health: ad.hp });
                }
            } else if (s11AirCyc > 2 && s11AirCyc < 7) {
                const fAge = (s11AirCyc - 2) * dt;
                for (const ad of s11AirDrops) {
                    if (ad.id >= 0) {
                        vUpd.push({ id: ad.id, x: ad.x - ad.vx * (1.0 - fAge), y: BASE_Y + ad.agl, z: ad.z, rotation: 90 });
                    }
                }
            } else if (s11AirCyc === 7) {
                // Shot down mid-air -> ballistic crash fall (low survives as wreck, high shatters on impact!)
                for (const ad of s11AirDrops) {
                    if (ad.id >= 0) {
                        w.writeVehicleDestroyed(ad.id, true, pS11Shooter.id);
                        ad.id = -1;
                    }
                }
            } else if (s11AirCyc === 64) {
                // Clear surviving low-alt crash wrecks before next loop
                for (const ad of s11AirDrops) {
                    spawnBallisticProj(pS11Shooter.id, 3, "c4_explosive", ad.x + 12, BASE_Y + 1, ad.z, 0, 0, 0, 0, 0.4, t);
                    spawnBallisticProj(pS11Shooter.id, 3, "c4_explosive", ad.x + 28, BASE_Y + 1, ad.z, 0, 0, 0, 0, 0.4, t);
                }
            }

            // C. Featured Live Progressive Damage Demo (90-tick / 18s cycle: Intact -> Wreck -> Burning -> Secondary Exp -> Gone)
            const s11ProgCyc = tk % 90;
            if (s11ProgCyc === 2) {
                for (const pu of s11ProgUnits) {
                    pu.id = nextDynVehId++;
                    w.writeVehicleAdd(pu.id, pu.tpl, pu.hp);
                    vUpd.push({ id: pu.id, team: 2, x: pu.x, y: BASE_Y, z: pu.z, rotation: 270, health: pu.hp });
                }
            } else if (s11ProgCyc === 8) {
                // Stage 1: HAT missile hits -> intact turns into smoking geom2 wreck (1200 HP)
                for (const pu of s11ProgUnits) {
                    spawnBallisticProj(pS11Shooter.id, 4, "tow_missile", pu.x - 16, BASE_Y + 2, pu.z, 26, 0, 0, 0, 0.6, t);
                }
            } else if (s11ProgCyc === 11) {
                for (const pu of s11ProgUnits) {
                    if (pu.id >= 0) {
                        w.writeVehicleDestroyed(pu.id, true, pS11Shooter.id);
                        pu.id = -1;
                    }
                }
            } else if (s11ProgCyc === 30) {
                // Stage 2 (t=+3.8s): RPG + grenade hits wreck -> drops below 50% wreckHP -> intense flames!
                for (const pu of s11ProgUnits) {
                    spawnBallisticProj(pS11Shooter.id, 4, "rpg7_heat", pu.x - 14, BASE_Y + 2, pu.z, 24, 0, 0, 0, 0.6, t);
                    spawnBallisticProj(pS11Shooter.id, 2, "m67_grenade", pu.x, BASE_Y + 1, pu.z, 0, 0, 0, 0, 0.6, t);
                }
            } else if (s11ProgCyc === 52) {
                // Stage 3 (t=+8.2s): C4 / 2nd HAT finishes wreck -> secondary explosion & vanishes!
                for (const pu of s11ProgUnits) {
                    spawnBallisticProj(pS11Shooter.id, 3, "c4_explosive", pu.x, BASE_Y + 1, pu.z, 0, 0, 0, 0, 0.4, t);
                }
            }

            // -----------------------------------------------------------------
            // Station 12: Soldier Ragdolls (35-tick / 7s loop: Static Shot, Moving Shot, Grenade, Misc)
            // -----------------------------------------------------------------
            const s12Cyc = tk % 35;
            if (s12Cyc === 1) {
                // Respawn all Station 12 soldiers alive at starting positions
                for (const v of s12StaticVictims) {
                    pUpd.push({ id: v.id, isAlive: true, health: 100, x: v.x, y: BASE_Y + 1, z: v.z, rotation: v.rot });
                }
                for (const v of s12MovingVictims) {
                    pUpd.push({ id: v.id, isAlive: true, health: 100, x: v.x, y: BASE_Y + 1, z: v.z, rotation: 0 });
                }
                for (const v of s12GrenVictims) {
                    pUpd.push({ id: v.id, isAlive: true, health: 100, x: v.x, y: BASE_Y + 1, z: v.z, rotation: v.rot });
                }
                for (const v of s12MiscVictims) {
                    pUpd.push({ id: v.id, isAlive: true, health: 100, x: v.x, y: v.y, z: v.z, rotation: v.rot });
                }
            } else if (s12Cyc > 1 && s12Cyc < 14) {
                // Moving victims sprint & jog North at authentic BF2 sprint/run speeds (6.2 m/s & 3.9 m/s)
                const moveAge = (s12Cyc - 1) * dt;
                for (let vi = 0; vi < s12MovingVictims.length; vi++) {
                    const v = s12MovingVictims[vi];
                    const spd = (vi === 0) ? 6.2 : 3.9;
                    pUpd.push({ id: v.id, x: v.x, y: BASE_Y + 1, z: Math.round(v.z + moveAge * spd), rotation: 0 });
                }
                if (s12Cyc === 9) {
                    // Toss frag grenade toward the center of the 3 grenade victims (232, -175)
                    spawnBallisticProj(pS12Grenadier.id, 2, "m67_grenade", 232, BASE_Y + 2, -163, 0, 4.0, -12.0, -9.8, 1.0, t);
                }
            } else if (s12Cyc === 14) {
                // Simultaneous BF2 Verlet ragdoll deaths (from stand, sprint, run, crouch, and grenade blast)!
                for (const v of s12StaticVictims) {
                    w.writeKill(pS12Shooter.id, v.id, "ru_rif_ak74m");
                    pUpd.push({ id: v.id, isAlive: false, health: 0 });
                }
                for (const v of s12MovingVictims) {
                    w.writeKill(pS12Shooter.id, v.id, "ru_rif_ak74m");
                    pUpd.push({ id: v.id, isAlive: false, health: 0 });
                }
                for (const v of s12GrenVictims) {
                    w.writeKill(pS12Grenadier.id, v.id, "m67_grenade");
                    pUpd.push({ id: v.id, isAlive: false, health: 0 });
                }
                for (const v of s12MiscVictims) {
                    w.writeKill(pS12Shooter.id, v.id, "ru_rif_ak74m");
                    pUpd.push({ id: v.id, isAlive: false, health: 0 });
                }
            }

            // -----------------------------------------------------------------
            // Station 13: Dolphin-Dive Runner Track (40-tick / 8.0s cycle)
            // -----------------------------------------------------------------
            const s13DivePhase = t % 8.0;
            let diveZ = -168;
            let diveRot = 180;
            let diveY = BASE_Y + 1;
            if (s13DivePhase < 2.2) {
                // Sprint South (-Z) at 5.0 m/s in stand
                diveZ = -168 - (s13DivePhase * 5.0);
                diveRot = 180;
            } else if (s13DivePhase < 4.4) {
                // Dolphin-dive into prone & crawl forward slowly
                diveZ = -179 - ((s13DivePhase - 2.2) * 0.9);
                diveRot = 180;
                diveY = BASE_Y;
            } else if (s13DivePhase < 6.0) {
                // Rise to crouch and hold/reposition
                diveZ = -181 + ((s13DivePhase - 4.4) * 1.5);
                diveRot = 0;
            } else {
                // Stand up and run North back to start (-168)
                diveZ = -178.6 + ((s13DivePhase - 6.0) / 2.0) * 10.6;
                diveRot = 0;
            }
            pUpd.push({ id: pS13DolphinDive.id, x: pS13DolphinDive.x, y: diveY, z: Math.round(diveZ), rotation: diveRot });

            // -----------------------------------------------------------------
            // Station 14: PR Visual Effects & Live Vehicle + Helicopter Damage
            // -----------------------------------------------------------------
            // A. Live Progressive BMP-3 (120-tick / 24s cycle):
            //    100% -> 60% (white smoke) -> 36% (YELLOW SPARKS ONLY, NO SMOKE) ->
            //    18% (GREY/BLACK SMOKE + GREY SPARKS) -> 10% (FLAMES + slow bleed-down to self-explosion!)
            const s14DmgCyc = tk % 120;
            if (s14DmgCyc === 2) {
                s14ProgVehId = nextDynVehId++;
                w.writeVehicleAdd(s14ProgVehId, "ru_ifv_bmp3", 1500);
                vUpd.push({ id: s14ProgVehId, team: 1, x: -9, y: BASE_Y, z: -222, rotation: 180, health: 1500 });
            } else if (s14DmgCyc === 12 || s14DmgCyc === 28 || s14DmgCyc === 44 || s14DmgCyc === 60) {
                spawnBallisticProj(pS14ProgShooter.id, 32, "uslat_m136", -9, BASE_Y + 1, -235, 0, 1.0, 21.5, 0, 0.6, t);
            } else if (s14DmgCyc === 15 && s14ProgVehId >= 0) {
                vUpd.push({ id: s14ProgVehId, health: 900 }); // 60% -> Light white smoke
            } else if (s14DmgCyc === 31 && s14ProgVehId >= 0) {
                vUpd.push({ id: s14ProgVehId, health: 540 }); // 36% -> Yellow sparks ONLY (no smoke!)
            } else if (s14DmgCyc === 47 && s14ProgVehId >= 0) {
                vUpd.push({ id: s14ProgVehId, health: 270 }); // 18% -> Grey/black smoke + grey sparks
            } else if (s14DmgCyc === 63 && s14ProgVehId >= 0) {
                vUpd.push({ id: s14ProgVehId, health: 150 }); // 10% -> Enters flames & starts slow HP bleed-down!
            } else if (s14DmgCyc > 63 && s14DmgCyc < 98 && s14ProgVehId >= 0 && (s14DmgCyc % 4 === 0)) {
                // Slow critical bleed-down (no more hits needed: 150 -> 15 HP over 7s -> explodes on its own!)
                const bleedFrac = 1.0 - (s14DmgCyc - 63) / 35.0;
                vUpd.push({ id: s14ProgVehId, health: Math.max(10, Math.round(150 * bleedFrac)) });
            } else if (s14DmgCyc === 98 && s14ProgVehId >= 0) {
                w.writeVehicleDestroyed(s14ProgVehId, true, pS14ProgShooter.id);
                s14ProgVehId = -1;
            } else if (s14DmgCyc === 114) {
                spawnBallisticProj(pS14ProgShooter.id, 5, "c4_explosives", -9, BASE_Y + 1, -222, 0, 0, 0, 0, 0.4, t);
            }

            // B. Dedicated Helicopter <50% HP Slow Bleed-Down Showcase (200-tick / 40s cycle!):
            //    AA missile hits UH-60 -> drops below 50% HP (820/1700) -> slowly loses HP for 33s:
            //      - 48%..37%: Light white smoke
            //      - 37%..24%: Darker smoke
            //      - 24%..12%: White + Yellow/Red smoke
            //      - 12%.. 0%: Fire + Red smoke + 3 Explosions 10s apart (-20s at tk 76, -10s at tk 126, Death at tk 176!)
            const s14HeliCyc = tk % 200;
            const bHeliX = -26 + Math.sin(t * 0.30) * 14;
            const bHeliY = BASE_Y + 18;
            const bHeliZ = -205;
            if (s14HeliCyc === 2) {
                s14BleedHeliId = nextDynVehId++;
                w.writeVehicleAdd(s14BleedHeliId, "us_the_uh60", 1700);
                vUpd.push({ id: s14BleedHeliId, team: 2, x: bHeliX, y: bHeliY, z: bHeliZ, rotation: 180, health: 1700 });
            } else if (s14HeliCyc > 2 && s14HeliCyc < 176 && s14BleedHeliId >= 0) {
                if (s14HeliCyc === 8) {
                    // Ru AA gunner fires Igla missile up at UH-60 -> brings it under 50% HP!
                    spawnBallisticProj(pS14AaShooter.id, 35, "igla_9k38", -22, BASE_Y + 2, -235, (bHeliX + 22) / 0.8, 20.0, 37.5, 0, 0.8, t);
                }
                let hCur = 1700;
                if (s14HeliCyc >= 12) {
                    // Continuous slow bleed-down across all 4 PR Helicopter stages:
                    //   tk 12..32  (4.2s): 48% -> 38% HP (Stage 1: light white smoke)
                    //   tk 33..53  (4.2s): 36% -> 25% HP (Stage 2: darker smoke)
                    //   tk 54..75  (4.4s): 23% -> 13% HP (Stage 3: white + yellow/red smoke)
                    //   tk 76..175 (20.0s): 12% ->  1% HP (Stage 4: fire + red smoke + 3 explosions 10s apart: tk=76, tk=126, tk=176=Death!)
                    let hpRatioSim;
                    if (s14HeliCyc < 33) {
                        hpRatioSim = 0.48 - ((s14HeliCyc - 12) / 21.0) * 0.10;
                    } else if (s14HeliCyc < 54) {
                        hpRatioSim = 0.36 - ((s14HeliCyc - 33) / 21.0) * 0.11;
                    } else if (s14HeliCyc < 76) {
                        hpRatioSim = 0.23 - ((s14HeliCyc - 54) / 22.0) * 0.10;
                    } else {
                        hpRatioSim = 0.118 * (1.0 - (s14HeliCyc - 76) / 100.0);
                    }
                    hCur = Math.max(15, Math.round(1700 * hpRatioSim));
                }
                vUpd.push({ id: s14BleedHeliId, x: bHeliX, y: bHeliY, z: bHeliZ, rotation: 180, health: hCur });
            } else if (s14HeliCyc === 176 && s14BleedHeliId >= 0) {
                // 3rd explosion (10s after 2nd, 20s after 1st) -> Helicopter dies & falls as ballistic wreck!
                w.writeVehicleDestroyed(s14BleedHeliId, true, pS14AaShooter.id);
                s14BleedHeliId = -1;
            } else if (s14HeliCyc === 195) {
                spawnBallisticProj(pS14ProgShooter.id, 5, "c4_explosives", -26, BASE_Y + 1, bHeliZ, 0, 0, 0, 0, 0.4, t);
            }

            // C. Staggered Real Weapon Triggers for All 4 Explosion Tiers + Smooth White Rocket Trail + Backblast (40-tick / 8.0s cycle)
            const s14FxCyc = tk % 40;
            if (s14FxCyc === 6 && tk >= 16) {
                spawnBallisticProj(pS14Grenadier.id, 38, "ushgr_m67", 8, BASE_Y + 1, -235, 0, 8.8, 8.3, -9.8, 1.8, t);
            } else if (s14FxCyc === 14 && tk >= 16) {
                spawnBallisticProj(pS14RpgGunner.id, 32, "rpg7_heat", 20, BASE_Y + 1, -235, 0, 1.5, 35.0, -3.5, 0.6, t);
            } else if (s14FxCyc === 22 && tk >= 16) {
                pUpd.push({ id: pS14TankGun.id, rotation: 0 });
                spawnBallisticProj(pS14TankGun.id, 40, "tnk_120mm_he", 34, BASE_Y + 2, -232, 0, 2.0, 65.0, -3.0, 0.4, t);
            } else if (s14FxCyc === 30 && tk >= 16) {
                spawnBallisticProj(pS14ArtySpotter.id, 37, "155mm_artillery_shell", 48, BASE_Y + 38, -212, 0, -60.0, 0.5, -9.8, 0.6, t);
            }

            // D. Intact Right-Side UH-60 Dispensing Countermeasure Decoy Flares
            const s14HeliX = 28 + Math.sin(t * 0.42) * 16;
            const s14HeliYaw = (Math.cos(t * 0.42) >= 0) ? 90 : 270;
            vUpd.push({ id: vS14HeliFlare.id, x: s14HeliX, y: BASE_Y + 22, z: -206, rotation: s14HeliYaw });
            pUpd.push({ id: pS14HeliPilot.id, x: s14HeliX, y: BASE_Y + 22, z: -206, rotation: s14HeliYaw });
            if (tk % 16 === 4) {
                spawnBallisticProj(pS14HeliPilot.id, 41, "air_flare_decoy", s14HeliX, BASE_Y + 21, -205, -3.5, 2.5,  11.0, -7.5, 2.2, t);
                spawnBallisticProj(pS14HeliPilot.id, 41, "air_flare_decoy", s14HeliX, BASE_Y + 21, -207, -3.5, 2.5, -11.0, -7.5, 2.2, t);
            }

            // -----------------------------------------------------------------
            // Station 15: Supply Crate Deduction, FOB <50% Foundation & Secondary Weapon Kills
            // -----------------------------------------------------------------
            // Wing A (160-tick / 32s loop): Logi drives in -> stops -> drops 2 large crates -> FOB foundation (<50%)
            // -> 3 US builders shovel past 50% (transforms to full FOB) -> TOW spawns (+2u = 4u total)
            // -> Enemies dig FOB back below 50% (foundation) & destroy it (crates vanish!)
            const s15Cyc = tk % 160;
            let logiX = 96, logiRot = 90;
            if (s15Cyc < 14) {
                logiX = 96 + (s15Cyc / 14.0) * 32; // Drive to X=128
                logiRot = 90;
            } else if (s15Cyc < 28) {
                logiX = 128; // Stopped next to FOB site -> drops 2 large crates (4 units)!
                logiRot = 90;
            } else if (s15Cyc < 44) {
                logiX = 128 - ((s15Cyc - 28) / 16.0) * 32; // Return to base X=96 to reload
                logiRot = 270;
            }
            vUpd.push({ id: vS15Logi.id, x: Math.round(logiX), y: BASE_Y, z: -222, rotation: logiRot });
            pUpd.push({ id: pS15LogiDrv.id, x: Math.round(logiX), y: BASE_Y, z: -222, rotation: logiRot });

            if (s15Cyc === 24) {
                s15ActiveFobId = s15FobIdCounter++;
                w.writeFobAdd(s15ActiveFobId, 2, 136, BASE_Y, -222);
            }
            if (s15Cyc === 66) {
                s15TowVehId = nextDynVehId++;
                w.writeVehicleAdd(s15TowVehId, "deployable_tow", 500);
                vUpd.push({ id: s15TowVehId, team: 2, x: 145, y: BASE_Y, z: -222, rotation: 0, health: 500 });
            }
            // Move builders away during enemy dig-down (tk 104..150), bring enemies in
            if (s15Cyc === 104) {
                pUpd.push({ id: pS15BuildA.id, x: 120, y: BASE_Y + 1, z: -234, rotation: 0 });
                pUpd.push({ id: pS15BuildB.id, x: 123, y: BASE_Y + 1, z: -234, rotation: 0 });
                pUpd.push({ id: pS15BuildC.id, x: 126, y: BASE_Y + 1, z: -234, rotation: 0 });
                pUpd.push({ id: pS15EnemyDigA.id, x: 134, y: BASE_Y + 1, z: -222, rotation: 90 });
                pUpd.push({ id: pS15EnemyDigB.id, x: 138, y: BASE_Y + 1, z: -222, rotation: 270 });
            } else if (s15Cyc === 148) {
                if (s15ActiveFobId != null) {
                    w.writeFobRemove(s15ActiveFobId);
                    s15ActiveFobId = null;
                }
                if (s15TowVehId >= 0) {
                    w.writeVehicleDestroyed(s15TowVehId, false, 0);
                    s15TowVehId = -1;
                }
            } else if (s15Cyc === 156) {
                pUpd.push({ id: pS15BuildA.id, x: 133, y: BASE_Y + 1, z: -222, rotation: 90 });
                pUpd.push({ id: pS15BuildB.id, x: 136, y: BASE_Y + 1, z: -225, rotation: 0 });
                pUpd.push({ id: pS15BuildC.id, x: 139, y: BASE_Y + 1, z: -222, rotation: 270 });
                pUpd.push({ id: pS15EnemyDigA.id, x: 134, y: BASE_Y + 1, z: -238, rotation: 0 });
                pUpd.push({ id: pS15EnemyDigB.id, x: 138, y: BASE_Y + 1, z: -238, rotation: 0 });
            }

            // Wing B: Permanent Heli Air-Drop Supply Crate + Permanent FOB (stays alive -> crate persists!)
            let h15Z = -172, h15Y = BASE_Y + 34, h15Yaw = 180;
            if (tk < 18) {
                const u = tk / 18.0;
                h15Z = -172 - u * 33; // Fly South to Z=-205
                h15Y = BASE_Y + 34 - u * 23; // Descend to AGL 11m
                h15Yaw = 180;
            } else if (tk < 30) {
                h15Z = -205;
                h15Y = BASE_Y + 11; // Hover low -> drops air crate with gravity + dust!
                h15Yaw = 180;
            } else if (tk < 50) {
                const u = (tk - 30) / 20.0;
                h15Z = -205 + u * 33;
                h15Y = BASE_Y + 11 + u * 23;
                h15Yaw = 0;
            } else {
                h15Z = -172;
                h15Y = BASE_Y + 34;
                h15Yaw = 0;
            }
            vUpd.push({ id: vS15HeliDrop.id, x: 162, y: Math.round(h15Y), z: Math.round(h15Z), rotation: h15Yaw });
            pUpd.push({ id: pS15HeliPilot.id, x: 162, y: Math.round(h15Y), z: Math.round(h15Z), rotation: h15Yaw });
            if (tk === 32 && !s15PermFobPlaced) {
                s15PermFobPlaced = true;
                w.writeFobAdd(5050, 2, 162, BASE_Y, -205);
            }

            // Wing C (40-tick / 8.0s loop): Secondary Weapon Kills (Pistol, Knife, Breacher Shotgun)
            const s15SecCyc = tk % 40;
            if (s15SecCyc === 2) {
                pUpd.push({ id: pS15PistolVic.id,  isAlive: true, health: 100, x: 178, y: BASE_Y + 1, z: -218, rotation: 180 });
                pUpd.push({ id: pS15KnifeVic.id,   isAlive: true, health: 100, x: 186, y: BASE_Y + 1, z: -222, rotation: 180 });
                pUpd.push({ id: pS15ShotgunVic.id, isAlive: true, health: 100, x: 194, y: BASE_Y + 1, z: -218, rotation: 180 });
            } else if (s15SecCyc === 20 && tk >= 16) {
                w.writeKill(pS15PistolAtk.id,  pS15PistolVic.id,  "uspis_92fs");
                pUpd.push({ id: pS15PistolVic.id, isAlive: false, health: 0 });
                w.writeKill(pS15KnifeAtk.id,   pS15KnifeVic.id,   "kni_kabar");
                pUpd.push({ id: pS15KnifeVic.id, isAlive: false, health: 0 });
                w.writeKill(pS15ShotgunAtk.id, pS15ShotgunVic.id, "ussht_remington870");
                pUpd.push({ id: pS15ShotgunVic.id, isAlive: false, health: 0 });
            }

            // -----------------------------------------------------------------
            // Station 16: Smooth Deliberate Aiming + Multi-Shot HP-Drop Prediction & Non-Kill Projectiles
            // -----------------------------------------------------------------
            const s16Cyc = tk % 65; // 13.0s deliberate PR pacing cycle
            if (s16Cyc === 2) {
                // Respawn targets (shooters stay facing straight North = 0 deg!)
                pUpd.push({ id: pS16StatVic.id,    isAlive: true, health: 100, x: 260, y: BASE_Y + 1, z: -214, rotation: 180 });
                pUpd.push({ id: pS16MovVic.id,     isAlive: true, health: 100, x: 256, y: BASE_Y + 1, z: -210, rotation: 90 });
                pUpd.push({ id: pS16TankMovVic.id, isAlive: true, health: 100, x: 280, y: BASE_Y + 1, z: -204, rotation: 90 });
            } else if (s16Cyc > 2 && s16Cyc < 36) {
                const mAge = (s16Cyc - 2) * dt;
                // Moving targets sprint laterally East (+X) across shooter's front
                pUpd.push({ id: pS16MovVic.id, x: Math.round(256 + mAge * 4.4), y: BASE_Y + 1, z: -210, rotation: 90 });
                pUpd.push({ id: pS16TankMovVic.id, x: Math.round(280 + mAge * 4.2), y: BASE_Y + 1, z: -204, rotation: 90 });
            }
            // Multi-shot stepped HP drops BEFORE the kill (infantry takes 3 shots: 100->66->32->0, tank coax takes 2 hits: 100->50->0!)
            if (s16Cyc === 20 && tk >= 16) {
                pUpd.push({ id: pS16StatVic.id, health: 66 });
            } else if (s16Cyc === 24 && tk >= 16) {
                pUpd.push({ id: pS16StatVic.id, health: 32 });
                pUpd.push({ id: pS16MovVic.id,  health: 64 });
            } else if (s16Cyc === 28 && tk >= 16) {
                // 1. Static off-crosshair kill (+38 deg right) after 3 deliberate shots!
                w.writeKill(pS16StatAtk.id, pS16StatVic.id, "usrif_m16a4");
                pUpd.push({ id: pS16StatVic.id, isAlive: false, health: 0 });
                pUpd.push({ id: pS16MovVic.id, health: 30 });
                pUpd.push({ id: pS16TankMovVic.id, health: 50 });
            } else if (s16Cyc === 34 && tk >= 16) {
                // 2. Moving target kill after 3 tracked shots!
                w.writeKill(pS16MovAtk.id, pS16MovVic.id, "usrif_m16a4");
                pUpd.push({ id: pS16MovVic.id, isAlive: false, health: 0 });
                // 3a. Tank tracks moving target & kills it after 2 hits!
                w.writeKill(pS16TankGun.id, pS16TankMovVic.id, "us_tnk_m1a2_coax");
                pUpd.push({ id: pS16TankMovVic.id, isAlive: false, health: 0 });
            }
            if (s16Cyc === 54 && tk >= 16) {
                // 3b. Tank fires elevated off-axis 120mm HE shell (+28 deg right, +16 deg up, NO KILL!)
                spawnBallisticProj(pS16TankGun.id, 40, "tnk_120mm_he", 293, BASE_Y + 2, -229, 26.0, 16.5, 49.0, -4.0, 1.4, t);
                // 4. LAT infantry fires elevated off-axis rocket (+26 deg right, +18 deg up, NO KILL!)
                spawnBallisticProj(pS16LatNoKill.id, 32, "uslat_m136", 316, BASE_Y + 1, -231, 16.5, 12.2, 34.0, -3.5, 1.2, t);
            }

            // -----------------------------------------------------------------
            // Station 17: Predictive Countermeasure Flares (80-tick / 16.0s cycle)
            //   1. Heli flying straight line vs MANPADS: 1st Igla explodes on flare, 2nd hits (late flares!)
            //   2. 2-Jet Dogfight (F-16 vs MiG-29): 1st AIM-9 misses/decoys on flares, 2nd connects!
            // -----------------------------------------------------------------
            const s17Cyc = tk % 80;
            const s17T = s17Cyc * dt;
            // 1. Helicopter straight-line flight East (X = 330 -> 522, Y = BASE_Y + 34, Z = -235)
            const hX = Math.round(330 + s17T * 13.5);
            const hY = BASE_Y + 34;
            const hZ = -235;
            if (s17Cyc === 1) {
                vUpd.push({ id: vS17Heli.id, x: hX, y: hY, z: hZ, rotation: 90, health: 1200 });
            } else if (s17Cyc < 56) {
                vUpd.push({ id: vS17Heli.id, x: hX, y: hY, z: hZ, rotation: 90 });
            } else if (s17Cyc === 56) {
                vUpd.push({ id: vS17Heli.id, x: hX, y: hY, z: hZ, rotation: 90, health: 0 });
                if (tk >= 20) w.writeVehicleDestroyed(vS17Heli.id, true, pS17Manpad.id);
            }
            if (s17Cyc === 10 && tk >= 10) {
                // 1st MANPADS Igla: aimed toward heli's flight path ~2.0s later (detonates on flare #3, 0 dmg!)
                const tgtX = 330 + (s17T + 2.0) * 13.5 - 6;
                const tgtY = hY - 5;
                const tgtZ = hZ + 3;
                const durM = 2.0;
                spawnBallisticProj(
                    pS17Manpad.id, 35, "ruaa_igla",
                    425, BASE_Y + 2, -185,
                    (tgtX - 425) / durM, (tgtY - (BASE_Y + 2)) / durM, (tgtZ - (-185)) / durM,
                    0.0, durM, t
                );
            } else if (s17Cyc === 47 && tk >= 20) {
                // 2nd MANPADS Igla: aimed directly into heli at s17Cyc === 56 (1.8s flight -> late flares -> HIT!)
                const durM = 1.8;
                const tgtX = 330 + (s17T + durM) * 13.5;
                spawnBallisticProj(
                    pS17Manpad.id, 35, "ruaa_igla",
                    425, BASE_Y + 2, -185,
                    (tgtX - 425) / durM, (hY - (BASE_Y + 2)) / durM, (hZ - (-185)) / durM,
                    0.0, durM, t
                );
            }

            // 2. 2-Jet Dogfight (F-16 chasing MiG-29 in sweeping oval overhead at Y = BASE_Y + 74)
            const dfPos = (ang) => ({
                x: Math.round(430 + 185 * Math.cos(ang)),
                y: Math.round(BASE_Y + 74 + 14 * Math.sin(ang * 2.0)),
                z: Math.round(-295 + 80 * Math.sin(ang)),
                rot: Math.round(((Math.atan2(-185 * Math.sin(ang), 80 * Math.cos(ang)) * 180 / Math.PI) % 360 + 360) % 360)
            });
            const angTgt = (s17T / 16.0) * Math.PI * 2.0 - Math.PI * 0.75;
            const angAtk = angTgt - 0.36;
            const jAtk = dfPos(angAtk);
            const jTgt = dfPos(angTgt);
            vUpd.push({ id: vS17JetAtk.id, x: jAtk.x, y: jAtk.y, z: jAtk.z, rotation: jAtk.rot });
            if (s17Cyc === 1) {
                vUpd.push({ id: vS17JetTgt.id, x: jTgt.x, y: jTgt.y, z: jTgt.z, rotation: jTgt.rot, health: 1500 });
            } else if (s17Cyc < 60) {
                vUpd.push({ id: vS17JetTgt.id, x: jTgt.x, y: jTgt.y, z: jTgt.z, rotation: jTgt.rot });
            } else if (s17Cyc === 60) {
                vUpd.push({ id: vS17JetTgt.id, x: jTgt.x, y: jTgt.y, z: jTgt.z, rotation: jTgt.rot, health: 0 });
                if (tk >= 20) w.writeVehicleDestroyed(vS17JetTgt.id, true, pS17JetAtkPilot.id);
            }
            if (s17Cyc === 14 && tk >= 14) {
                // 1st AIM-9 Sidewinder: veers/misses behind MiG-29 (0 dmg -> MiG-29 pops 5 flares in time!)
                const durM = 1.6;
                const futTgt = dfPos(((s17T + durM) / 16.0) * Math.PI * 2.0 - Math.PI * 0.75 - 0.10);
                spawnBallisticProj(
                    pS17JetAtkPilot.id, 35, "usair_aim9",
                    jAtk.x, jAtk.y - 1, jAtk.z,
                    (futTgt.x - jAtk.x) / durM, (futTgt.y - 6 - jAtk.y) / durM, (futTgt.z - jAtk.z) / durM,
                    0.0, durM, t
                );
            } else if (s17Cyc === 52 && tk >= 20) {
                // 2nd AIM-9 Sidewinder: connects directly on MiG-29 at s17Cyc === 60 (1.6s flight -> late flares -> KILL!)
                const durM = 1.6;
                const futTgt = dfPos(((s17T + durM) / 16.0) * Math.PI * 2.0 - Math.PI * 0.75);
                spawnBallisticProj(
                    pS17JetAtkPilot.id, 35, "usair_aim9",
                    jAtk.x, jAtk.y - 1, jAtk.z,
                    (futTgt.x - jAtk.x) / durM, (futTgt.y - jAtk.y) / durM, (futTgt.z - jAtk.z) / durM,
                    0.0, durM, t
                );
            }

            // -----------------------------------------------------------------
            // Advance & Remove Active Projectiles
            // -----------------------------------------------------------------
            const projUpds = [];
            const projRems = [];
            for (let i = activeProjs.length - 1; i >= 0; i--) {
                const pr = activeProjs[i];
                if (t >= pr.tEnd) {
                    projRems.push(pr.id);
                    activeProjs.splice(i, 1);
                    continue;
                }
                if (!pr.staticOnly) {
                    const age = t - pr.tSpawn;
                    const px = pr.x0 + pr.vx * age;
                    const py = Math.max(BASE_Y, pr.y0 + pr.vy * age + 0.5 * pr.g * age * age);
                    const pz = pr.z0 + pr.vz * age;
                    projUpds.push({ id: pr.id, yaw: pr.yaw, x: px, y: py, z: pz });
                }
            }
            if (projUpds.length > 0) w.writeProjUpdates(projUpds);
            if (projRems.length > 0) w.writeProjRemove(projRems);

            if (vUpd.length > 0) w.writeVehicleUpdates(vUpd);
            if (pUpd.length > 0) w.writePlayerUpdates(pUpd);

            w.writeTick(5);
        }

        w.writeRoundEnd();
        const dynamicStanceUpdater = (curTimeSec) => {
            if (!window._debugForcedStances) return;
            const tNow = Math.max(0, Number(curTimeSec) || 0);
            // 1. Full cycle: stand -> crouch -> prone -> crouch (1.8s each = 7.2s cycle)
            const fullSeq = ["stand", "crouch", "prone", "crouch"];
            window._debugForcedStances[pS13FullCycle.id] = fullSeq[Math.floor((tNow / 1.8) % 4)];
            // 2. Direct stand <-> prone (2.4s each = 4.8s cycle)
            window._debugForcedStances[pS13StandProne.id] = (Math.floor((tNow / 2.4) % 2) === 0) ? "stand" : "prone";
            // 3. Tactical peek stand <-> crouch (1.5s each = 3.0s cycle)
            window._debugForcedStances[pS13StandCrouch.id] = (Math.floor((tNow / 1.5) % 2) === 0) ? "stand" : "crouch";
            // 4. Low profile crouch <-> prone (1.9s each = 3.8s cycle)
            window._debugForcedStances[pS13CrouchProne.id] = (Math.floor((tNow / 1.9) % 2) === 0) ? "crouch" : "prone";
            // 5. Running dolphin-dive: sprint (stand) -> dive & crawl (prone) -> rise (crouch) -> stand
            const dp = tNow % 8.0;
            window._debugForcedStances[pS13DolphinDive.id] =
                (dp < 2.2) ? "stand" :
                (dp < 4.4) ? "prone" :
                (dp < 6.0) ? "crouch" : "stand";
        };
        return {
            buffer: w.toArrayBuffer(),
            forcedStances,
            dynamicStanceUpdater,
            loopStartTick: Math.round(6.0 / dt) // Loop seamlessly back to t = 6.0s
        };
    }

    // Minimal empty 2-tick .PRdemo header for Lab 2 (Asset Museum) & Lab 3 (Structures Museum)
    function buildEmptyMuseumDemo(mapName, mapSizeKm, serverTitle) {
        const w = new PRDemoBinaryWriter(4096);
        w.writeServerDetails({
            timePerTick: 0.20,
            serverName: serverTitle || `[PR 1.8.0.0] Debug Museum (${mapName})`,
            mapName: mapName,
            gameMode: "gpm_cq",
            layer: 64,
            opfor: "ru",
            blufor: "us",
            tickets1: 500,
            tickets2: 500,
            mapSize: mapSizeKm
        });
        w.writeDodEmpty();
        w.writeTick(5);
        w.writeTick(5);
        w.writeRoundEnd();
        return w.toArrayBuffer();
    }

    // =========================================================================
    // 4. Lab 2 (Asset Museum on test_airfield) & Lab 3 (Structures Museum on deagle5)
    // =========================================================================
    const ASSET_WINGS = [
        { id: "ground",      label: "Wing 1: Ground / Naval" },
        { id: "air",         label: "Wing 2: Aircraft" },
        { id: "deployables", label: "Wing 3: Deployables / Projs" },
        { id: "soldiers",    label: "Wing 4: Soldiers & Stances" },
        { id: "weapons",     label: "Wing 5: Armory (361 Weapons)" },
        { id: "all",         label: "All Wings" }
    ];

    const STRUCT_CATS = [
        { id: "0",   label: "Buildings (970)" },
        { id: "1",   label: "Walls / Fences (618)" },
        { id: "2",   label: "Industrial / Props (1795)" },
        { id: "3",   label: "Trees / Vegetation (346)" },
        { id: "all", label: "All Categories" }
    ];

    const museumState = {
        items: [],          // Laid-out items for Lab 2
        wingCenters: {},    // wingId -> { x, y, z, camPos, lookAt }
        activeWing: "ground",
        searchQuery: "",
        texFilter: "all", // "all" | "missing" | "textured"
        weaponHoldMode: false, // false = floating weapon pedestals, true = held by soldier
        weaponHoldPose: "stand",
        built: false,
        auditStatus: ""
    };

    const structMuseumState = {
        catFilter: "0",
        mapFilter: "",      // "" = all maps, or specific mapKey (enables 100% textured instancing!)
        searchQuery: "",
        page: 0,
        pageSize: 96,
        totalFiltered: 0,
        currentItems: [],   // Active page items laid out at Y=85m
        meshDbCache: {},    // mapKey -> parsed <map>_mesh3d.json
        loadingPage: false
    };

    function buildAssetMuseumCatalog() {
        if (museumState.built) return;
        const catDb = window.DEBUG_CATALOG_DB || { models: [] };
        const sdb = (typeof SOLDIER_LOADOUT_DB !== "undefined" && SOLDIER_LOADOUT_DB) ? SOLDIER_LOADOUT_DB : null;
        const items = [];
        const SKY_Y = 96.0;

        // Helper to lay out a list of items into neat floating rows in a dedicated sector
        const layoutGridSector = (wingId, baseOriginX, baseOriginZ, rawList, colsCount, minPadX, minPadZ) => {
            let col = 0;
            let curX = baseOriginX;
            let curZ = baseOriginZ;
            let rowMaxDepth = 0;
            let rowWidthMax = 0;

            for (let i = 0; i < rawList.length; i++) {
                const it = rawList[i];
                const spanX = Math.max(minPadX, (it.w || 3.0) + 4.0);
                const spanZ = Math.max(minPadZ, (it.l || 3.0) + 5.0);
                if (col > 0 && col >= colsCount) {
                    col = 0;
                    curX = baseOriginX;
                    curZ -= (rowMaxDepth + 6.0);
                    rowMaxDepth = 0;
                }
                it.wing = wingId;
                it.x = curX + spanX * 0.5;
                it.y = SKY_Y;
                it.z = curZ;
                curX += spanX;
                if (curX - baseOriginX > rowWidthMax) rowWidthMax = curX - baseOriginX;
                if (spanZ > rowMaxDepth) rowMaxDepth = spanZ;
                col++;
                items.push(it);
            }

            const centerX = baseOriginX + rowWidthMax * 0.35;
            museumState.wingCenters[wingId] = {
                x: centerX,
                y: SKY_Y,
                z: baseOriginZ,
                camPos: [baseOriginX + 18, SKY_Y + 11, -(baseOriginZ + 22)],
                lookAt: [baseOriginX + 24, SKY_Y + 1.5, baseOriginZ - 12]
            };
        };

        // 1. Wing 1 (Ground/Naval Vehicles), Wing 2 (Aircraft), Wing 3 (Deployables/FOBs/Projs)
        // Separate giant naval vessels & oversized static hulls (>= 24m) into an isolated distant zone so they never cover normal vehicles!
        const groundList = [];
        const giantList = [];
        const airList = [];
        const depList = [];
        for (const m of catDb.models) {
            const [key, cat, w, h, l, isMulti, hasTex] = m;
            const rec = { kind: "entity_mesh", key, label: key.replace(/^vehicle_/, ""), w, h, l, isMulti: !!isMulti, hasTex: !!hasTex };
            if (cat === 1) {
                airList.push(rec);
            } else if (cat === 2) {
                depList.push(rec);
            } else if (Math.max(w, l) >= 24.0 || key.includes("cargoship") || key.includes("carrier") || key.includes("_ship_")) {
                giantList.push(rec);
            } else {
                groundList.push(rec);
            }
        }

        layoutGridSector("ground", -520, 0, groundList, 18, 9.0, 12.0);
        if (giantList.length > 0) {
            const savedCenter = museumState.wingCenters["ground"];
            layoutGridSector("ground", -1350, -450, giantList, 3, 95.0, 95.0);
            museumState.wingCenters["ground"] = savedCenter;
        }
        layoutGridSector("air", 120, 0, airList, 10, 22.0, 24.0);
        layoutGridSector("deployables", -520, 260, depList, 16, 6.5, 8.0);

        // 2. Wing 4: Modular Soldiers (8x4 Grip/Pose Reference Matrix + All 209 Faction Bodies)
        const soldierList = [];
        if (sdb) {
            const gripRepWeapon = {
                rifle: "usrif_m4",
                lmg: "uslmg_m249saw",
                pistol: "uspis_92fs",
                launcher: "rulat_rpg7_pg7vs",
                grenade: "ushgr_m67",
                shovel: "klappspaten_ww2us",
                item_hold: "medikit",
                bino: "binocular"
            };
            const grips = Object.keys(sdb.weaponMats || {});
            const poses = ["stand", "crouch", "prone", "sit"];
            for (const g of grips) {
                for (const pose of poses) {
                    const wGeom = (gripRepWeapon[g] && sdb.weapons && sdb.weapons[gripRepWeapon[g]]) ? gripRepWeapon[g] : null;
                    soldierList.push({
                        kind: "modular_pose_ref",
                        key: `pose_${g}_${pose}`,
                        label: `${g} [${pose}]`,
                        bodyName: "pr_us_soldier2",
                        kitPair: "us_kits:1",
                        grip: g,
                        pose: pose,
                        weapGeom: wGeom,
                        w: 1.8, h: 1.9, l: 2.0
                    });
                }
            }

            // Map each faction + soldier slot (1..7) to its authentic PR kit role, defaulting to rifleman:
            // 1: Squad Leader, 2: Grenadier, 3: Rifleman, 4: Automatic Rifleman, 5: Breacher, 6: Medic/Corpsman, 7: Anti-Tank
            const slotRoles = {
                "1": ["officer", "sl"],
                "2": ["assault", "grenadier"],
                "3": ["rifleman"],
                "4": ["support", "ar", "mg"],
                "5": ["specialist", "breacher", "engineer"],
                "6": ["medic", "corpsman"],
                "7": ["riflemanat", "at", "hat"]
            };
            const findFactionKit = (fac, roleCandidates) => {
                if (!sdb.kitMap) return null;
                const keys = Object.keys(sdb.kitMap);
                const pickByRole = (role) => {
                    const exact = `${fac}_${role}`;
                    if (sdb.kitMap[exact] && sdb.kitMap[exact][0]) return sdb.kitMap[exact];
                    const alt = `${fac}_${role}_alt`;
                    if (sdb.kitMap[alt] && sdb.kitMap[alt][0]) return sdb.kitMap[alt];
                    const pref = `${fac}_${role}`;
                    for (let i = 0; i < keys.length; i++) {
                        const k = keys[i];
                        if ((k === pref || k.startsWith(pref + "_")) && sdb.kitMap[k] && sdb.kitMap[k][0]) {
                            return sdb.kitMap[k];
                        }
                    }
                    return null;
                };
                for (let r = 0; r < roleCandidates.length; r++) {
                    const hit = pickByRole(roleCandidates[r]);
                    if (hit) return hit;
                }
                const rif = pickByRole("rifleman");
                if (rif) return rif;
                for (let i = 0; i < keys.length; i++) {
                    if (keys[i].startsWith(fac + "_") && sdb.kitMap[keys[i]] && sdb.kitMap[keys[i]][0]) {
                        return sdb.kitMap[keys[i]];
                    }
                }
                return null;
            };
            const toKitRec = (kArr) => kArr
                ? { kitPair: kArr[0], weap: kArr[1], grip: (sdb.grips && sdb.grips[kArr[2]]) || "rifle" }
                : { kitPair: null, weap: "usrif_m4", grip: "rifle" };

            for (const bName of Object.keys(sdb.bodies || {}).sort()) {
                const m = /^pr_([a-z0-9]+)_soldier(\d*)/i.exec(bName);
                const fac = m ? m[1] : "us";
                const slotNum = (m && m[2]) ? m[2] : "3";
                const roles = slotRoles[slotNum] || ["rifleman"];
                const kArr = findFactionKit(fac, roles) || findFactionKit("us", roles);
                const fk = toKitRec(kArr);
                soldierList.push({
                    kind: "modular_pose_ref",
                    key: bName,
                    label: bName.replace(/^pr_/, ""),
                    bodyName: bName,
                    kitPair: fk.kitPair,
                    grip: fk.grip || "rifle",
                    pose: "stand",
                    weapGeom: fk.weap,
                    w: 1.8, h: 1.9, l: 2.0
                });
            }
        }
        layoutGridSector("soldiers", 120, 260, soldierList, 16, 3.2, 4.0);

        // 3. Wing 5: Complete 361 Weapons Armory (w_*)
        const weaponList = [];
        if (sdb && sdb.weapons) {
            for (const wName of Object.keys(sdb.weapons).sort()) {
                const wl = wName.toLowerCase();
                let bestGrip = "rifle";
                if (wl.includes("pis_") || wl.includes("pistol")) bestGrip = "pistol";
                else if (wl.includes("lmg_") || wl.includes("saw") || wl.includes("pkm") || wl.includes("mg")) bestGrip = "lmg";
                else if (wl.includes("lat_") || wl.includes("hat_") || wl.includes("rpg") || wl.includes("sraw") || wl.includes("aa_") || wl.includes("igla") || wl.includes("stinger")) bestGrip = "launcher";
                else if (wl.includes("hgr_") || wl.includes("grenade") || wl.includes("m67") || wl.includes("m83")) bestGrip = "grenade";
                else if (wl.includes("spaten") || wl.includes("shovel") || wl.includes("entrench")) bestGrip = "shovel";
                else if (wl.includes("medikit") || wl.includes("epipen") || wl.includes("mine") || wl.includes("c4") || wl.includes("ied") || wl.includes("ammokit") || wl.includes("claymore")) bestGrip = "item_hold";
                weaponList.push({
                    kind: "modular_weapon",
                    key: `w_${wName}`,
                    weapGeom: wName,
                    grip: bestGrip,
                    label: wName,
                    w: 1.6, h: 1.2, l: 1.8
                });
            }
        }
        layoutGridSector("weapons", -160, 260, weaponList, 20, 2.8, 3.4);

        museumState.wingCenters["all"] = museumState.wingCenters["ground"];
        museumState.items = items;
        museumState.built = true;
    }

    // =========================================================================
    // 5. Camera Aiming & Teleportation Utility
    // =========================================================================
    function aim3DCameraAt(camX, camY, camZ_webgl, lookWorldX, lookWorldY, lookWorldZ) {
        if (typeof setViewportMode === "function" && typeof VIEWPORT_3D_FREE !== "undefined") {
            if (typeof viewportMode === "undefined" || viewportMode !== VIEWPORT_3D_FREE) {
                setViewportMode(VIEWPORT_3D_FREE, false);
            }
        }
        if (typeof options_FirstPersonView !== "undefined" && options_FirstPersonView && typeof toggleFirstPersonView === "function") {
            toggleFirstPersonView(false);
        }
        if (typeof options_CameraTracking !== "undefined" && options_CameraTracking && typeof changeSetting === "function") {
            changeSetting("options_CameraTracking", false);
        }
        if (typeof renderer3d === "undefined" || !renderer3d) return;

        renderer3d.isTopDown = false;
        renderer3d.cameraPos[0] = camX;
        renderer3d.cameraPos[1] = camY;
        renderer3d.cameraPos[2] = camZ_webgl;

        // Convert lookAt game coordinate (X, Y, Z) -> WebGL coordinate (X, Y, -Z)
        const tx = lookWorldX - camX;
        const ty = lookWorldY - camY;
        const tz = (-lookWorldZ) - camZ_webgl;
        const len = Math.hypot(tx, ty, tz) || 1.0;
        const ux = tx / len, uy = ty / len, uz = tz / len;

        // Solve exact renderer3d.cameraYaw & cameraPitch to maximize dot(getCameraForward, u)
        let bestDot = -2.0, bestYaw = 0, bestPitch = 0;
        for (let yaw = 0; yaw < 360; yaw += 6) {
            for (let pitch = -65; pitch <= 45; pitch += 6) {
                renderer3d.cameraYaw = yaw;
                renderer3d.cameraPitch = pitch;
                const f = renderer3d.getCameraForward(renderer3d.getCameraQuat());
                const dot = f[0] * ux + f[1] * uy + f[2] * uz;
                if (dot > bestDot) { bestDot = dot; bestYaw = yaw; bestPitch = pitch; }
            }
        }
        for (let yaw = bestYaw - 6; yaw <= bestYaw + 6; yaw += 0.5) {
            for (let pitch = bestPitch - 6; pitch <= bestPitch + 6; pitch += 0.5) {
                renderer3d.cameraYaw = yaw;
                renderer3d.cameraPitch = pitch;
                const f = renderer3d.getCameraForward(renderer3d.getCameraQuat());
                const dot = f[0] * ux + f[1] * uy + f[2] * uz;
                if (dot > bestDot) { bestDot = dot; bestYaw = yaw; bestPitch = pitch; }
            }
        }
        renderer3d.cameraYaw = (bestYaw + 360) % 360;
        renderer3d.cameraPitch = Math.max(-85, Math.min(85, bestPitch));

        // Also center 2D map on same target
        if (typeof setCanvasCenterWithZoom === "function") {
            try { setCanvasCenterWithZoom(lookWorldX, lookWorldZ, 3.5); } catch (e) {}
        }
        if (typeof requestUpdate === "function") requestUpdate();
    }

    function teleportToMuseumItem(item) {
        if (!item) return;
        const span = Math.max(2.2, Math.max(item.w || 2, item.h || 2, item.l || 2));
        const dist = Math.max(2.6, span * 1.35);
        const targetY = item.y + Math.min(8.0, Math.max(0.85, (item.h || 1.8) * 0.45));
        const camX = item.x + dist * 0.55;
        const camY = targetY + Math.max(0.55, span * 0.28);
        const camWebglZ = (-item.z) + dist * 0.85;
        aim3DCameraAt(camX, camY, camWebglZ, item.x, targetY, item.z);
    }

    // =========================================================================
    // 6. Lab 3: Isolated Static Structures Museum Builder (deagle5, Y = 85m)
    // =========================================================================
    async function rebuildStructuresMuseumPage(teleportCam = false) {
        const st = window.debugLabState;
        if (!st || st.mode !== "structures") return;
        if (st.loadingStructPage) {
            st._pendingStructRebuild = true;
            st._pendingStructTeleport = st._pendingStructTeleport || teleportCam;
            return;
        }
        const catDb = window.DEBUG_CATALOG_DB;
        if (!catDb || !catDb.statics) return;

        const q = (structMuseumState.searchQuery || "").trim().toLowerCase();
        const catF = structMuseumState.catFilter;
        const mapF = structMuseumState.mapFilter;

        let filtered = [];
        for (let i = 0; i < catDb.statics.length; i++) {
            const s = catDb.statics[i]; // [tpl, mapIdx, scat, w, h, l, minY, hasTex]
            const mapName = catDb.staticMaps[s[1]] || "";
            if (catF !== "all" && String(s[2]) !== catF) continue;
            if (mapF && mapName !== mapF) continue;
            if (q && !s[0].toLowerCase().includes(q) && !mapName.toLowerCase().includes(q)) continue;
            filtered.push({
                tpl: s[0],
                mapKey: mapName,
                scat: s[2],
                w: s[3],
                h: s[4],
                l: s[5],
                minY: s[6],
                hasTex: !!s[7]
            });
        }

        // When browsing "Todos los Mapas", interleave round-robin across maps so page 1 shows
        // diverse structures from all 85 maps instead of only Adak (alphabetically first)!
        if (!mapF && filtered.length > 1) {
            const byMap = new Map();
            for (let i = 0; i < filtered.length; i++) {
                const it = filtered[i];
                let arr = byMap.get(it.mapKey);
                if (!arr) { arr = []; byMap.set(it.mapKey, arr); }
                arr.push(it);
            }
            const buckets = Array.from(byMap.values());
            const interleaved = [];
            let idx = 0;
            let added = true;
            while (added) {
                added = false;
                for (let b = 0; b < buckets.length; b++) {
                    if (idx < buckets[b].length) {
                        interleaved.push(buckets[b][idx]);
                        added = true;
                    }
                }
                idx++;
            }
            filtered = interleaved;
        }

        structMuseumState.totalFiltered = filtered.length;
        const maxPage = Math.max(0, Math.ceil(filtered.length / structMuseumState.pageSize) - 1);
        if (structMuseumState.page > maxPage) structMuseumState.page = maxPage;
        if (structMuseumState.page < 0) structMuseumState.page = 0;

        const start = structMuseumState.page * structMuseumState.pageSize;
        const slice = filtered.slice(start, start + structMuseumState.pageSize);

        st.loadingStructPage = true;
        updateDebugPanelStatus();

        // Fetch required <mapKey>_mesh3d.json files (cached)
        const neededMaps = [...new Set(slice.map(x => x.mapKey))];
        await Promise.all(neededMaps.map(async (mk) => {
            if (structMuseumState.meshDbCache[mk]) return;
            try {
                const res = await fetch(`MapsStaticobjects/${mk}/${mk}_mesh3d.json?v=2.6_vstart_fix`);
                if (res.ok) {
                    structMuseumState.meshDbCache[mk] = await res.json();
                } else {
                    structMuseumState.meshDbCache[mk] = {};
                }
            } catch (e) {
                structMuseumState.meshDbCache[mk] = {};
            }
        }));

        // Lay out structures floating at SKY_Y = 85m above deagle5
        const SKY_Y = 85.0;
        const cols = 8;
        let col = 0;
        let curX = -180;
        let curZ = 140;
        let rowMaxDepth = 0;
        const obbs = [];
        const laidOut = [];
        const mergedMeshDb = {};

        for (let i = 0; i < slice.length; i++) {
            const it = slice[i];
            const mdb = structMuseumState.meshDbCache[it.mapKey] || {};
            const mesh3d = mdb[it.tpl] || null;
            if (mesh3d) mergedMeshDb[it.tpl] = mesh3d;

            const spanX = Math.min(68, Math.max(8.0, it.w + 7.0));
            const spanZ = Math.min(68, Math.max(10.0, it.l + 9.0));
            if (col > 0 && col >= cols) {
                col = 0;
                curX = -180;
                curZ -= (rowMaxDepth + 10.0);
                rowMaxDepth = 0;
            }
            const x = curX + spanX * 0.5;
            const z = curZ;
            const baseY = SKY_Y - (it.minY < 0 ? it.minY : 0);

            curX += spanX;
            if (spanZ > rowMaxDepth) rowMaxDepth = spanZ;
            col++;

            const itemObj = {
                kind: "static_struct",
                key: it.tpl,
                label: `${it.tpl} (${it.mapKey})`,
                mapKey: it.mapKey,
                x, y: SKY_Y, z,
                w: it.w, h: it.h, l: it.l
            };
            laidOut.push(itemObj);

            obbs.push({
                name: it.tpl,
                template: it.tpl,
                x: x,
                y: baseY,
                z: z,
                yaw: 0,
                pitch: 0,
                roll: 0,
                scaleX: 1.0,
                scaleZ: 1.0,
                width: it.w,
                length: it.l,
                height: it.h,
                realWidth: it.w,
                realLength: it.l,
                minY: SKY_Y,
                maxY: SKY_Y + it.h,
                bounds3d: mesh3d ? mesh3d.b : [-it.w * 0.5, 0, -it.l * 0.5, it.w * 0.5, it.h, it.l * 0.5],
                mesh3d: mesh3d,
                isCustom: false,
                hidden: false,
                ignoreLOS: false
            });
        }

        structMuseumState.currentItems = laidOut;

        if (typeof buildingHeightmap !== "undefined" && buildingHeightmap) {
            // If filtering by a single map, set _mapKey to that map so Building3dRenderer streams 100% real textures!
            const activeMapForTex = (mapF && neededMaps.length === 1) ? mapF : (neededMaps.length === 1 ? neededMaps[0] : "museum_mixed");
            buildingHeightmap._mapKey = activeMapForTex;
            buildingHeightmap.mesh3dDb = mergedMeshDb;
            buildingHeightmap.obbs = obbs;
            buildingHeightmap.initialized = true;

            if (typeof building3dRenderer !== "undefined" && building3dRenderer) {
                building3dRenderer.currentMap = null; // Force clean buffer rebuild
                if (building3dRenderer.initialized) {
                    building3dRenderer.rebuildBuffers();
                    if (activeMapForTex !== "museum_mixed" && (options_StructureTextures || options_TreeTextures || options_BushTextures)) {
                        building3dRenderer._ensureStructureTexturesLoaded(activeMapForTex);
                    }
                }
            }
        }

        st.loadingStructPage = false;
        if (st._pendingStructRebuild) {
            const doTp = !!st._pendingStructTeleport;
            st._pendingStructRebuild = false;
            st._pendingStructTeleport = false;
            rebuildStructuresMuseumPage(doTp);
            return;
        }
        renderDebugItemResults();
        updateDebugPanelStatus();

        if (teleportCam) {
            if (laidOut.length > 0) {
                teleportToMuseumItem(laidOut[0]);
            } else {
                aim3DCameraAt(-160, 105, -175, -120, 88, 110);
            }
        } else if (typeof requestUpdate === "function") {
            requestUpdate();
        }
    }

    // =========================================================================
    // 7. 3D Rendering & 3D HUD Hooks (Called by entities3d.js & hud3d.js)
    // =========================================================================
    function getFilteredAssetMuseumItems() {
        buildAssetMuseumCatalog();
        const wing = museumState.activeWing;
        const q = (museumState.searchQuery || "").trim().toLowerCase();
        const tf = museumState.texFilter || "all";
        const out = [];
        for (let i = 0; i < museumState.items.length; i++) {
            const it = museumState.items[i];
            if (wing !== "all" && it.wing !== wing) continue;
            if (tf === "missing" && (it.kind !== "entity_mesh" || it.hasTex)) continue;
            if (tf === "textured" && it.kind === "entity_mesh" && !it.hasTex) continue;
            if (q && !it.key.toLowerCase().includes(q) && !it.label.toLowerCase().includes(q)) continue;
            out.push(it);
        }
        return out;
    }

    function getAuditReport(wingId) {
        buildAssetMuseumCatalog();
        const wing = wingId || museumState.activeWing || "all";
        const items = museumState.items.filter(it => it.kind === "entity_mesh" && (wing === "all" || it.wing === wing));
        const missingTex = [];
        const tallOrOversized = [];
        const tinyOrEmpty = [];
        for (const it of items) {
            if (!it.hasTex && !it.key.startsWith("proj_")) missingTex.push(it.key);
            if (it.h > 6.5 && it.wing === "deployables") tallOrOversized.push({ key: it.key, size: `${it.w}x${it.h}x${it.l}` });
            if (it.w < 0.05 && it.h < 0.05 && it.l < 0.05) tinyOrEmpty.push(it.key);
        }
        return {
            wing,
            total: items.length,
            withTex: items.filter(it => it.hasTex).length,
            missingTexCount: missingTex.length,
            missingTex,
            tallOrOversized,
            tinyOrEmpty
        };
    }

    function draw3DEntities(entRenderer, viewMatrix, projectionMatrix) {
        const st = window.debugLabState;
        if (!st || !st.active || st.mode !== "museum") return;

        buildAssetMuseumCatalog();
        const cam = (typeof renderer3d !== "undefined" && renderer3d) ? renderer3d.cameraPos : [0, 100, 0];
        const camGameX = cam[0];
        const camGameY = cam[1];
        const camGameZ = -cam[2];

        const wing = museumState.activeWing;
        const q = (museumState.searchQuery || "").trim().toLowerCase();
        const streamRadiusSq = 260 * 260; // Stream GPU assets within 260m of camera so 913+361 models never choke HTTP!
        const renderRadiusSq = 520 * 520;
        const sdb = (typeof SOLDIER_LOADOUT_DB !== "undefined") ? SOLDIER_LOADOUT_DB : null;
        const wantTex = (typeof options_FactionTextures !== "undefined") ? !!options_FactionTextures : true;

        for (let i = 0; i < museumState.items.length; i++) {
            const it = museumState.items[i];
            if (wing !== "all" && it.wing !== wing) continue;
            if (q && !it.key.toLowerCase().includes(q) && !it.label.toLowerCase().includes(q)) continue;

            const dx = it.x - camGameX;
            const dy = it.y - camGameY;
            const dz = it.z - camGameZ;
            const dSq = dx * dx + dy * dy + dz * dz;
            if (dSq > renderRadiusSq) continue;
            const allowStream = (dSq <= streamRadiusSq);

            if (it.kind === "entity_mesh") {
                const gpuMesh = entRenderer.gpuMeshCache[it.key];
                if (!gpuMesh) {
                    if (allowStream && entRenderer.pendingFetches.size < 8) {
                        entRenderer.fetchModelAsync(it.key);
                    }
                    continue;
                }
                if (gpuMesh.isNullMesh) continue;
                const lift = (typeof gpuMesh.groundOffset === "number") ? gpuMesh.groundOffset : 0.0;
                const mMat = mat4.create();
                mat4.translate(mMat, mMat, [it.x, it.y + lift, -it.z]);
                entRenderer.renderSingleMesh(gpuMesh, mMat, viewMatrix, projectionMatrix, entRenderer.colorTeam2, false, 0.0, true, false, false);
            } else if (it.kind === "modular_pose_ref" && sdb) {
                const bodyEntry = sdb.bodies && sdb.bodies[it.bodyName];
                if (!bodyEntry) continue;
                const bodyKey = `b_${bodyEntry.g}`;
                const bodyMesh = entRenderer.modularMeshCache[bodyKey];
                if (!bodyMesh) {
                    if (allowStream) entRenderer.fetchModularMeshAsync(bodyKey, false);
                    continue;
                }
                const animator = window.soldierAnimator;
                if (!animator || !animator.ready) {
                    if (animator) animator.ensureLoaded();
                    continue;
                }
                const poseRes = animator.evaluateStaticPose(it.grip, it.pose, renderer3d.gl);
                if (!poseRes) continue;
                const mMat = mat4.create();
                mat4.translate(mMat, mMat, [it.x, it.y, -it.z]);

                const bTex = wantTex ? entRenderer._getOrLoadModularTex(bodyEntry.t, bodyEntry.w || 0) : null;
                entRenderer.renderSkinnedMesh(bodyMesh, poseRes.slot, mMat, viewMatrix, projectionMatrix, entRenderer.colorTeam2, false, true, false, false, bTex);

                if (it.kitPair && sdb.kits && sdb.kits[it.kitPair]) {
                    const ke = sdb.kits[it.kitPair];
                    const kitKey = `k_${ke.g}`;
                    const kitMesh = entRenderer.modularMeshCache[kitKey];
                    if (kitMesh) {
                        const kTex = wantTex ? entRenderer._getOrLoadModularTex(ke.t, ke.w || 0) : null;
                        entRenderer.renderSkinnedMesh(kitMesh, poseRes.slot, mMat, viewMatrix, projectionMatrix, entRenderer.colorTeam2, false, true, false, false, kTex);
                    } else if (allowStream) {
                        entRenderer.fetchModularMeshAsync(kitKey, false);
                    }
                }

                if (it.weapGeom && sdb.weapons && sdb.weapons[it.weapGeom] && poseRes.weaponMat) {
                    const we = sdb.weapons[it.weapGeom];
                    const wKey = `w_${it.weapGeom}`;
                    const wMesh = entRenderer.modularMeshCache[wKey];
                    if (wMesh) {
                        const wMat = mat4.create();
                        mat4.multiply(wMat, mMat, poseRes.weaponMat);
                        const wTex = wantTex ? entRenderer._getOrLoadModularTex(we.t, we.w || 0) : null;
                        entRenderer.renderSingleMesh(wMesh, wMat, viewMatrix, projectionMatrix, entRenderer.colorTeam2, false, 0.0, true, false, false, wTex);
                    } else if (allowStream) {
                        entRenderer.fetchModularMeshAsync(wKey, false);
                    }
                }
            } else if (it.kind === "modular_weapon" && sdb && sdb.weapons && sdb.weapons[it.weapGeom]) {
                const we = sdb.weapons[it.weapGeom];
                const wKey = `w_${it.weapGeom}`;
                const wMesh = entRenderer.modularMeshCache[wKey];
                if (!wMesh) {
                    if (allowStream) entRenderer.fetchModularMeshAsync(wKey, false);
                    continue;
                }
                if (museumState.weaponHoldMode) {
                    const pose = museumState.weaponHoldPose || "stand";
                    const bodyEntry = sdb.bodies["pr_us_soldier2"];
                    const grip = (sdb.weaponMats[it.grip] && sdb.weaponMats[it.grip][pose]) ? it.grip : "rifle";
                    const bKey = `b_${bodyEntry.g}`;
                    const bMesh = entRenderer.modularMeshCache[bKey];
                    const animator = window.soldierAnimator;
                    const poseRes = (animator && animator.ready) ? animator.evaluateStaticPose(grip, pose, renderer3d.gl) : null;
                    const mMat = mat4.create();
                    mat4.translate(mMat, mMat, [it.x, it.y, -it.z]);
                    if (bMesh && poseRes) {
                        const bTex = wantTex ? entRenderer._getOrLoadModularTex(bodyEntry.t, bodyEntry.w || 0) : null;
                        entRenderer.renderSkinnedMesh(bMesh, poseRes.slot, mMat, viewMatrix, projectionMatrix, entRenderer.colorTeam2, false, true, false, false, bTex);
                        if (poseRes.weaponMat) {
                            const wMat = mat4.create();
                            mat4.multiply(wMat, mMat, poseRes.weaponMat);
                            const wTex = wantTex ? entRenderer._getOrLoadModularTex(we.t, we.w || 0) : null;
                            entRenderer.renderSingleMesh(wMesh, wMat, viewMatrix, projectionMatrix, entRenderer.colorTeam2, false, 0.0, true, false, false, wTex);
                        }
                    } else if (allowStream && !bMesh) {
                        entRenderer.fetchModularMeshAsync(bKey, false);
                    }
                } else {
                    const mMat = mat4.create();
                    mat4.translate(mMat, mMat, [it.x, it.y + 1.25, -it.z]);
                    mat4.scale(mMat, mMat, [1.8, 1.8, 1.8]);
                    const wTex = wantTex ? entRenderer._getOrLoadModularTex(we.t, we.w || 0) : null;
                    entRenderer.renderSingleMesh(wMesh, mMat, viewMatrix, projectionMatrix, entRenderer.colorTeam2, false, 0.0, true, false, false, wTex);
                }
            }
        }
    }

    function draw3DHud(hudInstance, ctx) {
        const st = window.debugLabState;
        if (!st || !st.active || !ctx || !hudInstance) return;

        ctx.save();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        if (st.mode === "mechanics") {
            if (st.showStationLabels === false) {
                ctx.restore();
                return;
            }
            // Draw clean floating station banners above all Mechanics Proving Ground stations
            ctx.font = "bold 11px monospace";
            for (const s of MECHANICS_STATIONS) {
                const proj = hudInstance.worldToScreen(s.worldX, s.worldY + 5.2, s.worldZ);
                if (!proj || proj.dist > 340) continue;
                const text = `[STATION ${s.num}] ${s.title.substring(s.title.indexOf(" ") + 1)}`;
                const tw = Math.ceil(ctx.measureText(text).width) + 14;
                const bx = Math.round(proj.x - tw * 0.5);
                const by = Math.round(proj.y - 10);
                ctx.fillStyle = "rgba(14, 24, 24, 0.86)";
                ctx.fillRect(bx, by, tw, 20);
                ctx.strokeStyle = "rgba(97, 175, 239, 0.78)";
                ctx.lineWidth = 1;
                ctx.strokeRect(bx + 0.5, by + 0.5, tw - 1, 19);
                ctx.fillStyle = "#e6f4f1";
                ctx.fillText(text, Math.round(proj.x), by + 10.5);
            }
        } else if (st.mode === "museum" || st.mode === "structures") {
            const list = (st.mode === "museum") ? getFilteredAssetMuseumItems() : structMuseumState.currentItems;
            const maxLabelDist = (st.mode === "structures") ? 140 : 62;
            ctx.font = "bold 10px monospace";
            let drawn = 0;
            for (let i = 0; i < list.length; i++) {
                const it = list[i];
                const labelY = it.y + Math.min(18.0, (it.h || 2.0) + 1.1);
                const proj = hudInstance.worldToScreen(it.x, labelY, it.z);
                if (!proj || proj.dist > maxLabelDist) continue;
                const text = it.label;
                const tw = Math.ceil(ctx.measureText(text).width) + 10;
                const bx = Math.round(proj.x - tw * 0.5);
                const by = Math.round(proj.y - 8);
                ctx.fillStyle = "rgba(12, 18, 20, 0.82)";
                ctx.fillRect(bx, by, tw, 16);
                ctx.strokeStyle = "rgba(130, 170, 168, 0.55)";
                ctx.strokeRect(bx + 0.5, by + 0.5, tw - 1, 15);
                ctx.fillStyle = "#dceceb";
                ctx.fillText(text, Math.round(proj.x), by + 8.5);
                drawn++;
                if (drawn > 85) break;
            }
        }
        ctx.restore();
    }

    // =========================================================================
    // 8. Mode Launchers & Export
    // =========================================================================
    window.debugLabState = {
        active: false,
        mode: null, // "mechanics" | "museum" | "structures"
        autoLoop: true,
        showStationLabels: true,
        loopStartTick: 30,
        panelVisible: false,
        loadingStructPage: false
    };

    function clearDebugEnvironment() {
        window._debugHideMapStatics = false;
        window._debugForcedStances = null;
        window._debugUpdateDynamicStances = null;
        window.debugLabState.active = false;
        window.debugLabState.mode = null;
        const reopenBtn = document.getElementById("debugLabReopenBtn");
        if (reopenBtn) reopenBtn.style.display = "none";
    }

    function launchMechanicsLab(initialStationNum = 1) {
        ensureDebugPanel();
        window.debugLabState.panelVisible = true;
        document.getElementById("debugLabPanel").style.display = "flex";
        const rb1 = document.getElementById("debugLabReopenBtn");
        if (rb1) rb1.style.display = "none";

        const built = buildMechanicsProvingGroundDemo();
        window._lastMechanicsDemoBuffer = built.buffer;
        window._debugHideMapStatics = true;
        window._debugForcedStances = built.forcedStances;
        window._debugUpdateDynamicStances = built.dynamicStanceUpdater || null;
        window.debugLabState.active = true;
        window.debugLabState.mode = "mechanics";
        window.debugLabState.autoLoop = true;
        window.debugLabState.loopStartTick = built.loopStartTick;

        window._onDebugDemoLoaded = () => {
            if (typeof changeSetting === "function") {
                changeSetting("options_FactionTextures", true);
                changeSetting("options_PredictiveEquipment", true);
                changeSetting("options_Interpolation", true);
            }
            if (typeof setViewportMode === "function" && typeof VIEWPORT_3D_FREE !== "undefined") {
                setViewportMode(VIEWPORT_3D_FREE, false);
            }
            goTo(built.loopStartTick);
            if (typeof Start === "function") Start();
            jumpToMechanicsStation(initialStationNum || 1);
            renderDebugPanelBody();
        };

        if (typeof window.loadDemoFromArrayBuffer === "function") {
            window.loadDemoFromArrayBuffer(built.buffer, "debug_mechanics_proving_ground.PRdemo");
        }
    }

    function launchAssetMuseumLab(initialWing = "ground") {
        ensureDebugPanel();
        window.debugLabState.panelVisible = true;
        document.getElementById("debugLabPanel").style.display = "flex";
        const rb2 = document.getElementById("debugLabReopenBtn");
        if (rb2) rb2.style.display = "none";

        buildAssetMuseumCatalog();
        museumState.activeWing = initialWing || "ground";
        const buf = buildEmptyMuseumDemo("test_airfield", 4.0, "[PR 1.8.0.0] Debug Lab - 3D Asset Museum");

        window._debugHideMapStatics = true;
        window._debugForcedStances = null;
        window.debugLabState.active = true;
        window.debugLabState.mode = "museum";
        window.debugLabState.autoLoop = false;

        window._onDebugDemoLoaded = () => {
            if (typeof Stop === "function") Stop();
            if (typeof changeSetting === "function") {
                changeSetting("options_FactionTextures", true);
                changeSetting("options_3dFog", false);
            }
            if (typeof setViewportMode === "function" && typeof VIEWPORT_3D_FREE !== "undefined") {
                setViewportMode(VIEWPORT_3D_FREE, false);
            }
            selectAssetMuseumWing(museumState.activeWing, true);
            renderDebugPanelBody();
        };

        if (typeof window.loadDemoFromArrayBuffer === "function") {
            window.loadDemoFromArrayBuffer(buf, "debug_asset_museum.PRdemo");
        }
    }

    function launchStructuresMuseumLab(initialCat = "0", initialMap = "beirut") {
        ensureDebugPanel();
        window.debugLabState.panelVisible = true;
        document.getElementById("debugLabPanel").style.display = "flex";
        const rb3 = document.getElementById("debugLabReopenBtn");
        if (rb3) rb3.style.display = "none";

        structMuseumState.catFilter = initialCat || "0";
        structMuseumState.mapFilter = (initialMap !== undefined) ? initialMap : "beirut";
        structMuseumState.page = 0;

        const buf = buildEmptyMuseumDemo("deagle5", 0.5, "[PR 1.8.0.0] Debug Lab - 3D Structures Museum");

        window._debugHideMapStatics = true;
        window._debugForcedStances = null;
        window.debugLabState.active = true;
        window.debugLabState.mode = "structures";
        window.debugLabState.autoLoop = false;

        window._onDebugDemoLoaded = () => {
            if (typeof Stop === "function") Stop();
            if (typeof changeSetting === "function") {
                changeSetting("options_StructureColors", true);
                changeSetting("options_StructureTextures", true);
                changeSetting("options_TreeTextures", true);
                changeSetting("options_BushTextures", true);
                changeSetting("options_3dFog", false);
            }
            if (typeof setViewportMode === "function" && typeof VIEWPORT_3D_FREE !== "undefined") {
                setViewportMode(VIEWPORT_3D_FREE, false);
            }
            renderDebugPanelBody();
            rebuildStructuresMuseumPage(true);
        };

        if (typeof window.loadDemoFromArrayBuffer === "function") {
            window.loadDemoFromArrayBuffer(buf, "debug_structures_museum.PRdemo");
        }
    }

    function downloadMechanicsDemoFile() {
        const buf = window._lastMechanicsDemoBuffer || buildMechanicsProvingGroundDemo().buffer;
        const blob = new Blob([buf], { type: "application/octet-stream" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "debug_mechanics_proving_ground.PRdemo";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    function jumpToMechanicsStation(stationNum) {
        const s = MECHANICS_STATIONS.find(x => x.num === Number(stationNum)) || MECHANICS_STATIONS[0];
        if (!s) return;
        aim3DCameraAt(s.camPos[0], s.camPos[1], s.camPos[2], s.lookAt[0], s.lookAt[1], s.lookAt[2]);
        const descEl = document.getElementById("dbgStationDesc");
        if (descEl) descEl.textContent = s.desc;
    }

    function selectAssetMuseumWing(wingId, moveCamera = true) {
        buildAssetMuseumCatalog();
        museumState.activeWing = wingId;
        const sel = document.getElementById("dbgWingSelect");
        if (sel && sel.value !== wingId) sel.value = wingId;
        const holdRow = document.getElementById("dbgWeapHoldRow");
        if (holdRow) holdRow.style.display = (wingId === "weapons") ? "flex" : "none";
        const c = museumState.wingCenters[wingId] || museumState.wingCenters["ground"];
        if (moveCamera && c) {
            aim3DCameraAt(c.camPos[0], c.camPos[1], c.camPos[2], c.lookAt[0], c.lookAt[1], c.lookAt[2]);
        }
        renderDebugItemResults();
        updateDebugPanelStatus();
        if (typeof requestUpdate === "function") requestUpdate();
    }

    async function auditCurrentWingMeshes() {
        if (typeof entities3dRenderer === "undefined" || !entities3dRenderer) return;
        const list = getFilteredAssetMuseumItems();
        museumState.auditStatus = `Auditing ${list.length} items...`;
        updateDebugPanelStatus();

        let ok = 0, failed = 0;
        const failedNames = [];
        const batchSize = 12;
        for (let i = 0; i < list.length; i += batchSize) {
            const batch = list.slice(i, i + batchSize);
            await Promise.all(batch.map(async (it) => {
                if (it.kind === "entity_mesh") {
                    await entities3dRenderer.fetchModelAsync(it.key);
                    if (entities3dRenderer.failedModels.has(it.key)) { failed++; failedNames.push(it.key); }
                    else ok++;
                } else if (it.kind === "modular_weapon") {
                    const url = `models_3d/modular/${it.key}.bin`;
                    try {
                        const r = await fetch(url);
                        if (r.ok) ok++; else { failed++; failedNames.push(it.key); }
                    } catch { failed++; failedNames.push(it.key); }
                } else if (it.kind === "modular_pose_ref") {
                    const b = SOLDIER_LOADOUT_DB.bodies[it.bodyName];
                    const bKey = `b_${b.g}`;
                    try {
                        const r = await fetch(`models_3d/modular/${bKey}.bin`);
                        if (r.ok) ok++; else { failed++; failedNames.push(bKey); }
                    } catch { failed++; failedNames.push(bKey); }
                }
            }));
            museumState.auditStatus = `Auditing ${Math.min(list.length, i + batchSize)}/${list.length} (OK: ${ok}, Failed: ${failed})`;
            updateDebugPanelStatus();
        }
        museumState.auditStatus = `Audit complete: ${ok} OK, ${failed} failed` + (failedNames.length ? ` [${failedNames.slice(0, 5).join(", ")}]` : "");
        updateDebugPanelStatus();
    }

    // =========================================================================
    // 9. Floating Developer Debug Panel UI (Ctrl + Alt + D)
    // =========================================================================
    function ensureDebugPanel() {
        let el = document.getElementById("debugLabPanel");
        if (el) return el;

        el = document.createElement("div");
        el.id = "debugLabPanel";
        el.style.display = "none";
        el.innerHTML = `
            <div class="dbglab-header">
                <span class="dbglab-title">DEBUG LAB [Ctrl+Alt+D]</span>
                <div style="display:flex;gap:4px;align-items:center;">
                    <button type="button" class="dbglab-close" id="dbgBtnExit" title="Exit Debug Lab and return to demo selection" style="width:auto;padding:0 6px;font-size:10px;">Exit</button>
                    <button type="button" class="dbglab-close" id="dbgBtnClose" title="Hide panel (Ctrl+Alt+D)">X</button>
                </div>
            </div>
            <div class="dbglab-modes">
                <button type="button" id="dbgModeMechanics" class="dbglab-mode-btn">Lab 1: Mechanics</button>
                <button type="button" id="dbgModeMuseum" class="dbglab-mode-btn">Lab 2: Asset Museum</button>
                <button type="button" id="dbgModeStructs" class="dbglab-mode-btn">Lab 3: Structures</button>
            </div>
            <div id="dbgLabBody" class="dbglab-body"></div>
            <div id="dbgLabStatus" class="dbglab-status">Select a test environment above.</div>
        `;
        document.body.appendChild(el);

        // Only block camera shortcuts while typing inside a text input/textarea; buttons/selects let WASD work!
        el.addEventListener("keydown", (ev) => {
            if (ev.ctrlKey && ev.altKey && (ev.key === "d" || ev.key === "D" || ev.code === "KeyD")) return;
            const tag = ev.target && ev.target.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA") {
                const tp = (ev.target.type || "").toLowerCase();
                if (tp !== "checkbox" && tp !== "button") {
                    ev.stopPropagation();
                }
            }
        });

        // Release focus after clicking any button or changing any select/checkbox so WASD never gets trapped
        el.addEventListener("click", (ev) => {
            const t = ev.target;
            if (t && (t.tagName === "BUTTON" || (t.tagName === "INPUT" && t.type === "checkbox"))) {
                t.blur();
            }
        });
        el.addEventListener("change", (ev) => {
            if (ev.target && (ev.target.tagName === "SELECT" || (ev.target.tagName === "INPUT" && ev.target.type === "checkbox"))) {
                ev.target.blur();
            }
        });

        // Small floating reopen button when Debug Lab is active and panel is closed
        let reopenBtn = document.getElementById("debugLabReopenBtn");
        if (!reopenBtn) {
            reopenBtn = document.createElement("button");
            reopenBtn.id = "debugLabReopenBtn";
            reopenBtn.type = "button";
            reopenBtn.textContent = "DEBUG LAB";
            reopenBtn.title = "Open Debug Lab panel (Ctrl+Alt+D)";
            reopenBtn.style.display = "none";
            reopenBtn.onclick = () => { reopenBtn.blur(); toggleDebugPanel(true); };
            document.body.appendChild(reopenBtn);
        }

        document.getElementById("dbgBtnClose").onclick = () => toggleDebugPanel(false);
        document.getElementById("dbgBtnExit").onclick = () => {
            clearDebugEnvironment();
            toggleDebugPanel(false);
            if (typeof Stop === "function") Stop();
            const sel = document.getElementById("DemoSelectionInterface");
            if (sel) sel.style.display = "block";
        };
        document.getElementById("dbgModeMechanics").onclick = () => launchMechanicsLab(1);
        document.getElementById("dbgModeMuseum").onclick = () => launchAssetMuseumLab("ground");
        document.getElementById("dbgModeStructs").onclick = () => launchStructuresMuseumLab("0", "beirut");

        renderDebugPanelBody();
        return el;
    }

    function updateDebugPanelStatus() {
        const statusEl = document.getElementById("dbgLabStatus");
        if (!statusEl) return;
        const st = window.debugLabState;
        if (!st.active) {
            statusEl.textContent = "Ready. Labs 1 & 2 use test_airfield; Lab 3 uses isolated deagle5.";
            return;
        }
        if (st.mode === "mechanics") {
            const tlCount = window.PlayerActionTimeline ? Object.values(window.PlayerActionTimeline).reduce((a, b) => a + b.length, 0) : 0;
            const vTracks = window.VehicleMotionTracks ? Object.keys(window.VehicleMotionTracks).length : 0;
            statusEl.textContent = `test_airfield | Auto-loop: ${st.autoLoop ? "ON" : "OFF"} | Predictive Segs: ${tlCount} | Veh Tracks: ${vTracks}`;
        } else if (st.mode === "museum") {
            const vis = getFilteredAssetMuseumItems().length;
            statusEl.textContent = museumState.auditStatus || `test_airfield (Y=96m, 0 structures) | Showing ${vis} of ${museumState.items.length} assets`;
        } else if (st.mode === "structures") {
            if (st.loadingStructPage) {
                statusEl.textContent = "Loading map static meshes...";
            } else {
                const pages = Math.max(1, Math.ceil(structMuseumState.totalFiltered / structMuseumState.pageSize));
                statusEl.textContent = `deagle5 (Y=85m, structures only) | Page ${structMuseumState.page + 1}/${pages} (${structMuseumState.totalFiltered} templates)`;
            }
        }
    }

    function renderDebugItemResults() {
        const listEl = document.getElementById("dbgItemList");
        if (!listEl) return;
        const st = window.debugLabState;
        const items = (st.mode === "museum") ? getFilteredAssetMuseumItems() : structMuseumState.currentItems;
        const slice = items.slice(0, 120);
        listEl.innerHTML = "";
        for (const it of slice) {
            const row = document.createElement("button");
            row.type = "button";
            row.className = "dbglab-item-row";
            row.textContent = it.label;
            row.onclick = () => teleportToMuseumItem(it);
            listEl.appendChild(row);
        }
    }

    function renderDebugPanelBody() {
        const body = document.getElementById("dbgLabBody");
        if (!body) return;
        const st = window.debugLabState;

        document.getElementById("dbgModeMechanics").classList.toggle("active", st.mode === "mechanics");
        document.getElementById("dbgModeMuseum").classList.toggle("active", st.mode === "museum");
        document.getElementById("dbgModeStructs").classList.toggle("active", st.mode === "structures");

        if (!st.active) {
            body.innerHTML = `
                <div class="dbglab-help">
                    <b>Lab 1 (Mechanics):</b> Generates a real binary .PRdemo in continuous loop on <code>test_airfield</code> with 17 open-air stations.<br><br>
                    <b>Lab 2 (Asset Museum):</b> All vehicles, aircraft, deployables, soldiers/stances, and 361 weapons displayed on <code>test_airfield</code>.<br><br>
                    <b>Lab 3 (Structures Museum):</b> All 3,729 static structures and trees isolated on <code>deagle5</code>.
                </div>
            `;
            updateDebugPanelStatus();
            return;
        }

        if (st.mode === "mechanics") {
            body.innerHTML = `
                <div class="dbglab-section-label">Teleport to Stations (test_airfield):</div>
                <div class="dbglab-station-grid" id="dbgStationGrid"></div>
                <div id="dbgStationDesc" class="dbglab-desc">${MECHANICS_STATIONS[0].desc}</div>
                <div class="dbglab-row">
                    <label class="dbglab-chk"><input type="checkbox" id="dbgChkLoop" ${st.autoLoop ? "checked" : ""}> Automatic infinite loop</label>
                    <button type="button" class="dbglab-action-btn" id="dbgBtnToggleStationLabels">${st.showStationLabels !== false ? "Hide Station Labels" : "Show Station Labels"}</button>
                    <button type="button" class="dbglab-action-btn" id="dbgBtnDownloadDemo">Save .PRdemo</button>
                </div>
            `;
            const grid = document.getElementById("dbgStationGrid");
            for (const s of MECHANICS_STATIONS) {
                const b = document.createElement("button");
                b.type = "button";
                b.className = "dbglab-stn-btn";
                b.textContent = s.title;
                b.onclick = () => jumpToMechanicsStation(s.num);
                grid.appendChild(b);
            }
            document.getElementById("dbgChkLoop").onchange = (ev) => {
                st.autoLoop = !!ev.target.checked;
                updateDebugPanelStatus();
            };
            document.getElementById("dbgBtnToggleStationLabels").onclick = (ev) => {
                st.showStationLabels = (st.showStationLabels === false);
                ev.currentTarget.textContent = st.showStationLabels ? "Hide Station Labels" : "Show Station Labels";
                if (typeof requestUpdate === "function") requestUpdate();
            };
            document.getElementById("dbgBtnDownloadDemo").onclick = downloadMechanicsDemoFile;
        } else if (st.mode === "museum") {
            body.innerHTML = `
                <div class="dbglab-row">
                    <select id="dbgWingSelect" class="dbglab-select"></select>
                    <select id="dbgTexFilterSelect" class="dbglab-select" style="max-width:115px" title="Filter by texture status">
                        <option value="all">Texture: All</option>
                        <option value="missing">Untextured</option>
                        <option value="textured">Textured</option>
                    </select>
                    <button type="button" class="dbglab-action-btn" id="dbgBtnAudit">Audit Wing</button>
                </div>
                <div class="dbglab-row" id="dbgWeapHoldRow" style="display:${museumState.activeWing === "weapons" ? "flex" : "none"}">
                    <label class="dbglab-chk"><input type="checkbox" id="dbgChkWeapHold" ${museumState.weaponHoldMode ? "checked" : ""}> Held by soldier</label>
                    <select id="dbgWeapPoseSelect" class="dbglab-select" style="max-width:95px">
                        <option value="stand">stand</option>
                        <option value="crouch">crouch</option>
                        <option value="prone">prone</option>
                        <option value="sit">sit</option>
                    </select>
                </div>
                <input type="text" id="dbgSearchInput" class="dbglab-input" placeholder="Search model (e.g. t90, merkava, rpg7, epipen)..." value="${museumState.searchQuery}">
                <div id="dbgItemList" class="dbglab-item-list"></div>
            `;
            const sel = document.getElementById("dbgWingSelect");
            for (const w of ASSET_WINGS) {
                const opt = document.createElement("option");
                opt.value = w.id;
                opt.textContent = w.label;
                if (w.id === museumState.activeWing) opt.selected = true;
                sel.appendChild(opt);
            }
            sel.onchange = (ev) => {
                museumState.auditStatus = "";
                selectAssetMuseumWing(ev.target.value, true);
                renderDebugPanelBody();
            };
            const tfSel = document.getElementById("dbgTexFilterSelect");
            if (tfSel) {
                tfSel.value = museumState.texFilter || "all";
                tfSel.onchange = (ev) => {
                    museumState.texFilter = ev.target.value;
                    renderDebugItemResults();
                    updateDebugPanelStatus();
                    if (typeof requestUpdate === "function") requestUpdate();
                };
            }
            document.getElementById("dbgBtnAudit").onclick = auditCurrentWingMeshes;
            const poseSel = document.getElementById("dbgWeapPoseSelect");
            if (poseSel) {
                poseSel.value = museumState.weaponHoldPose;
                poseSel.onchange = (ev) => { museumState.weaponHoldPose = ev.target.value; if (typeof requestUpdate === "function") requestUpdate(); };
            }
            const holdChk = document.getElementById("dbgChkWeapHold");
            if (holdChk) {
                holdChk.onchange = (ev) => { museumState.weaponHoldMode = !!ev.target.checked; if (typeof requestUpdate === "function") requestUpdate(); };
            }
            const inp = document.getElementById("dbgSearchInput");
            inp.oninput = (ev) => {
                museumState.searchQuery = ev.target.value;
                renderDebugItemResults();
                updateDebugPanelStatus();
                if (typeof requestUpdate === "function") requestUpdate();
            };
            inp.onkeydown = (ev) => {
                if (ev.key === "Enter") {
                    const res = getFilteredAssetMuseumItems();
                    if (res.length > 0) teleportToMuseumItem(res[0]);
                    inp.blur();
                }
            };
            renderDebugItemResults();
        } else if (st.mode === "structures") {
            const catDb = window.DEBUG_CATALOG_DB || { staticMaps: [] };
            body.innerHTML = `
                <div class="dbglab-row">
                    <select id="dbgStructCatSelect" class="dbglab-select"></select>
                    <select id="dbgStructMapSelect" class="dbglab-select"></select>
                </div>
                <div class="dbglab-row">
                    <button type="button" class="dbglab-action-btn" id="dbgStructPrev">&lt; Prev Page</button>
                    <button type="button" class="dbglab-action-btn" id="dbgStructNext">Next Page &gt;</button>
                </div>
                <input type="text" id="dbgStructSearch" class="dbglab-input" placeholder="Search structure (e.g. hangar, mosque, hesco, bridge)..." value="${structMuseumState.searchQuery}">
                <div id="dbgItemList" class="dbglab-item-list"></div>
            `;
            const cSel = document.getElementById("dbgStructCatSelect");
            for (const c of STRUCT_CATS) {
                const opt = document.createElement("option");
                opt.value = c.id;
                opt.textContent = c.label;
                if (c.id === structMuseumState.catFilter) opt.selected = true;
                cSel.appendChild(opt);
            }
            const mSel = document.getElementById("dbgStructMapSelect");
            const allOpt = document.createElement("option");
            allOpt.value = "";
            allOpt.textContent = "All Maps (86)";
            mSel.appendChild(allOpt);
            for (const mName of catDb.staticMaps) {
                const opt = document.createElement("option");
                opt.value = mName;
                opt.textContent = mName;
                if (mName === structMuseumState.mapFilter) opt.selected = true;
                mSel.appendChild(opt);
            }
            cSel.onchange = (ev) => { structMuseumState.catFilter = ev.target.value; structMuseumState.page = 0; rebuildStructuresMuseumPage(true); };
            mSel.onchange = (ev) => { structMuseumState.mapFilter = ev.target.value; structMuseumState.page = 0; rebuildStructuresMuseumPage(true); };
            document.getElementById("dbgStructPrev").onclick = () => { if (structMuseumState.page > 0) { structMuseumState.page--; rebuildStructuresMuseumPage(true); } };
            document.getElementById("dbgStructNext").onclick = () => { structMuseumState.page++; rebuildStructuresMuseumPage(true); };

            const sInp = document.getElementById("dbgStructSearch");
            sInp.oninput = (ev) => {
                structMuseumState.searchQuery = ev.target.value;
                structMuseumState.page = 0;
                rebuildStructuresMuseumPage(false);
            };
            sInp.onkeydown = (ev) => {
                if (ev.key === "Enter" && structMuseumState.currentItems.length > 0) {
                    teleportToMuseumItem(structMuseumState.currentItems[0]);
                    sInp.blur();
                }
            };
            renderDebugItemResults();
        }
        updateDebugPanelStatus();
    }

    function toggleDebugPanel(forceState) {
        const el = ensureDebugPanel();
        const next = (forceState !== undefined) ? !!forceState : (el.style.display === "none");
        window.debugLabState.panelVisible = next;
        el.style.display = next ? "flex" : "none";
        const reopenBtn = document.getElementById("debugLabReopenBtn");
        if (reopenBtn) {
            reopenBtn.style.display = (!next && window.debugLabState.active) ? "block" : "none";
        }
        if (next) renderDebugPanelBody();
        return next;
    }

    // Global Ctrl + Alt + D listener (works on landing page AND inside any loaded demo!)
    window.addEventListener("keydown", (ev) => {
        if (ev.ctrlKey && ev.altKey && (ev.key === "d" || ev.key === "D" || ev.code === "KeyD")) {
            ev.preventDefault();
            ev.stopPropagation();
            toggleDebugPanel();
        }
    }, true);

    // Optional URL parameter auto-launch (`?debuglab=1` / `?debuglab=museum` / `?debuglab=structures`)
    // Normal users see ZERO Debug Lab UI unless they press Ctrl+Alt+D or pass `?debuglab=...`
    try {
        const qp = new URLSearchParams(window.location.search || "").get("debuglab");
        if (qp) {
            window.addEventListener("load", () => {
                setTimeout(() => {
                    const v = qp.toLowerCase();
                    if (v === "museum" || v === "2") launchAssetMuseumLab("ground");
                    else if (v === "structures" || v === "3") launchStructuresMuseumLab("0", "beirut");
                    else launchMechanicsLab(1);
                }, 250);
            });
        }
    } catch (_) {}

    window.DebugLab = {
        togglePanel: toggleDebugPanel,
        launchMechanics: launchMechanicsLab,
        launchAssetMuseum: launchAssetMuseumLab,
        launchStructuresMuseum: launchStructuresMuseumLab,
        jumpToStation: jumpToMechanicsStation,
        selectWing: selectAssetMuseumWing,
        teleportToItem: teleportToMuseumItem,
        auditWing: auditCurrentWingMeshes,
        getAuditReport,
        clearEnvironment: clearDebugEnvironment,
        draw3DEntities,
        draw3DHud,
        STATIONS: MECHANICS_STATIONS,
        museumState,
        structMuseumState
    };
})();
