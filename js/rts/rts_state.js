/**
 * rts_state.js — Core State, 50v50 Roster, Official PR Kit Quotas & Main/AAS Analyzer
 * Part of the "AlcatraZ" PR RTS Easter Egg (WARNO / Broken Arrow Style)
 */
(function () {
    "use strict";

    // Official Project Reality Kit Rules (1-7, 8-15, 16-23, 24-31, 32-50+)
    const PR_KIT_DEFS = {
        officer:     { label: "Officer (SL)",    short: "SL",   tier: "standard",  caps: null,            minSquad: 2, maxPerSquad: 1, spawnAllowed: true,  ammo: 6, iconKey: "officer",     dbRole: "officer" },
        rifleman:    { label: "Rifleman",        short: "RIF",  tier: "standard",  caps: null,            minSquad: 1, maxPerSquad: 8, spawnAllowed: true,  ammo: 8, iconKey: "rifleman",    dbRole: "rifleman" },
        medic:       { label: "Medic",           short: "MED",  tier: "standard",  caps: null,            minSquad: 1, maxPerSquad: 2, spawnAllowed: true,  ammo: 6, iconKey: "medic",       dbRole: "medic" },
        ar:          { label: "Auto Rifleman",   short: "AR",   tier: "standard",  caps: null,            minSquad: 1, maxPerSquad: 2, spawnAllowed: true,  ammo: 6, iconKey: "ar",          dbRole: "ar" },
        breacher:    { label: "Breacher",        short: "BRC",  tier: "standard",  caps: null,            minSquad: 1, maxPerSquad: 1, spawnAllowed: true,  ammo: 6, iconKey: "breacher",    dbRole: "breacher" },
        lat:         { label: "Light Anti-Tank", short: "LAT",  tier: "limited",   caps: [1, 2, 4, 5, 8], minSquad: 1, maxPerSquad: 2, spawnAllowed: true,  ammo: 4, iconKey: "lat",         dbRole: "lat" },
        grenadier:   { label: "Grenadier",       short: "GRN",  tier: "limited",   caps: [1, 2, 4, 5, 8], minSquad: 1, maxPerSquad: 2, spawnAllowed: true,  ammo: 6, iconKey: "grenadier",   dbRole: "grenadier" },
        mg:          { label: "Machine Gunner",  short: "MG",   tier: "specialist",caps: [1, 2, 3, 3, 4], minSquad: 6, maxPerSquad: 2, spawnAllowed: false, ammo: 6, iconKey: "mg",          dbRole: "mg" },
        marksman:    { label: "Marksman",        short: "MRK",  tier: "specialist",caps: [1, 2, 3, 3, 4], minSquad: 6, maxPerSquad: 1, spawnAllowed: false, ammo: 6, iconKey: "marksman",    dbRole: "marksman" },
        ap_rifleman: { label: "AP Rifleman",     short: "AP",   tier: "specialist",caps: [1, 2, 3, 3, 4], minSquad: 4, maxPerSquad: 2, spawnAllowed: false, ammo: 8, iconKey: "specops",     dbRole: "ap_rifleman" },
        spotter:     { label: "Spotter",         short: "SPT",  tier: "specialist",caps: [0, 1, 1, 2, 2], minSquad: 2, maxPerSquad: 1, spawnAllowed: false, ammo: 6, iconKey: "spotter",     dbRole: "spotter" },
        engineer:    { label: "Combat Engineer", short: "ENG",  tier: "specialist",caps: [0, 1, 1, 2, 2], minSquad: 3, maxPerSquad: 1, spawnAllowed: false, ammo: 5, iconKey: "engineer",    dbRole: "engineer" },
        aa:          { label: "Anti-Air Rifle",  short: "AA",   tier: "specialist",caps: [0, 1, 1, 2, 2], minSquad: 3, maxPerSquad: 1, spawnAllowed: false, ammo: 3, iconKey: "aa",          dbRole: "aa" },
        sniper:      { label: "Sniper",          short: "SNP",  tier: "specialist",caps: [0, 1, 1, 2, 2], minSquad: 3, maxPerSquad: 1, spawnAllowed: false, ammo: 6, iconKey: "sniper",      dbRole: "sniper" },
        hat:         { label: "Heavy Anti-Tank", short: "HAT",  tier: "specialist",caps: [0, 1, 1, 1, 1], minSquad: 3, maxPerSquad: 1, spawnAllowed: false, ammo: 3, iconKey: "hat",         dbRole: "hat" }
    };

    const KIT_ORDER = [
        "officer", "rifleman", "medic", "breacher", "ar",
        "lat", "grenadier",
        "mg", "marksman", "ap_rifleman", "spotter", "engineer", "aa", "sniper", "hat"
    ];

    const VEHICLE_STATS = {
        tank:        { label: "MBT",          tag: "ARMOR", crew: 2, maxHp: 1200, ammo: 18, speedMs: 14.5, roadSpeedMs: 18.0, range: 480, dmg: 680, reload: 5.5, respawnSec: 360, ticketCost: 20, vision: 360 },
        ifv:         { label: "IFV / APC",    tag: "ARMOR", crew: 2, maxHp: 750,  ammo: 32, speedMs: 16.5, roadSpeedMs: 21.0, range: 400, dmg: 140, reload: 1.4, respawnSec: 240, ticketCost: 15, vision: 340, capacity: 8, isApc: true },
        logi:        { label: "Logi Truck",   tag: "LOGI",  crew: 1, maxHp: 350,  ammo: 0,  speedMs: 16.0, roadSpeedMs: 24.0, range: 0,   dmg: 0,   reload: 9.0, respawnSec: 120, ticketCost: 5,  vision: 240, capacity: 3, maxCrates: 2 },
        trans_truck: { label: "Trans Truck",  tag: "TRANS", crew: 1, maxHp: 350,  ammo: 0,  speedMs: 17.0, roadSpeedMs: 25.0, range: 0,   dmg: 0,   reload: 9.0, respawnSec: 90,  ticketCost: 4,  vision: 240, capacity: 12 },
        jeep_armed:  { label: "Armed Jeep",   tag: "TRANS", crew: 1, maxHp: 380,  ammo: 28, speedMs: 19.5, roadSpeedMs: 27.5, range: 280, dmg: 42,  reload: 0.45,respawnSec: 100, ticketCost: 5,  vision: 300, capacity: 4 },
        jeep:        { label: "Recon Jeep",   tag: "TRANS", crew: 1, maxHp: 300,  ammo: 0,  speedMs: 21.0, roadSpeedMs: 29.0, range: 0,   dmg: 0,   reload: 9.0, respawnSec: 75,  ticketCost: 3,  vision: 310, capacity: 4 },
        ahe:         { label: "Attack Heli",  tag: "HELI",  crew: 2, maxHp: 600,  ammo: 24, speedMs: 38.0, roadSpeedMs: 38.0, range: 620, dmg: 220, reload: 1.8, respawnSec: 360, ticketCost: 20, vision: 560, flares: 4 },
        the:         { label: "Trans Heli",   tag: "HELI",  crew: 1, maxHp: 520,  ammo: 16, speedMs: 34.0, roadSpeedMs: 34.0, range: 260, dmg: 25,  reload: 0.35,respawnSec: 210, ticketCost: 12, vision: 500, capacity: 8, maxCrates: 1, flares: 3 },
        jet:         { label: "Jet CAS/CAP",  tag: "AIR",   crew: 2, maxHp: 450,  ammo: 6,  speedMs: 135.0,roadSpeedMs: 135.0,range: 750, dmg: 750, reload: 0.8, respawnSec: 360, ticketCost: 20, vision: 720, flares: 6 },
        boat:        { label: "Patrol Boat",  tag: "TRANS", crew: 1, maxHp: 360,  ammo: 16, speedMs: 18.0, roadSpeedMs: 18.0, range: 220, dmg: 30,  reload: 0.4, respawnSec: 90,  ticketCost: 4,  vision: 260, capacity: 6 }
    };

    const FACTION_DEFAULT_LINEUPS = {
        us: [
            { tpl: "us_tnk_m1a2", cat: "tank" },
            { tpl: "us_ifv_m2a2", cat: "ifv" },
            { tpl: "us_apc_lav25", cat: "ifv" },
            { tpl: "us_trk_logistics", cat: "logi" },
            { tpl: "us_trk_logistics", cat: "logi" },
            { tpl: "us_trk_m35", cat: "trans_truck" },
            { tpl: "us_jep_hmmwv_crows", cat: "jeep_armed" },
            { tpl: "us_the_uh60", cat: "the" },
            { tpl: "us_ahe_ah64", cat: "ahe" },
            { tpl: "us_jet_a10a", cat: "jet" }
        ],
        ru: [
            { tpl: "ru_tnk_t90a", cat: "tank" },
            { tpl: "ru_ifv_bmp3", cat: "ifv" },
            { tpl: "ru_apc_btr80", cat: "ifv" },
            { tpl: "ru_trk_logistics", cat: "logi" },
            { tpl: "ru_trk_logistics", cat: "logi" },
            { tpl: "ru_trk_ural4320", cat: "trans_truck" },
            { tpl: "ru_jep_vodnik", cat: "jeep_armed" },
            { tpl: "ru_the_mi8", cat: "the" },
            { tpl: "ru_ahe_mi28", cat: "ahe" },
            { tpl: "ru_jet_su25", cat: "jet" }
        ],
        gb: [
            { tpl: "gb_tnk_challenger2", cat: "tank" },
            { tpl: "gb_ifv_warrior", cat: "ifv" },
            { tpl: "gb_apc_fv432", cat: "ifv" },
            { tpl: "gb_trk_logistics", cat: "logi" },
            { tpl: "gb_trk_logistics", cat: "logi" },
            { tpl: "gb_trk_man", cat: "trans_truck" },
            { tpl: "gb_jep_landrover", cat: "jeep_armed" },
            { tpl: "gb_the_merlin", cat: "the" },
            { tpl: "gb_ahe_apache", cat: "ahe" },
            { tpl: "gb_jet_harrier", cat: "jet" }
        ],
        mec: [
            { tpl: "mec_tnk_t72s", cat: "tank" },
            { tpl: "mec_ifv_bmp2", cat: "ifv" },
            { tpl: "mec_apc_brdm2", cat: "ifv" },
            { tpl: "mec_trk_logistics", cat: "logi" },
            { tpl: "mec_trk_logistics", cat: "logi" },
            { tpl: "mec_trk_ural4320", cat: "trans_truck" },
            { tpl: "mec_jep_brdm2", cat: "jeep_armed" },
            { tpl: "mec_the_mi17", cat: "the" },
            { tpl: "mec_ahe_mi24", cat: "ahe" },
            { tpl: "mec_jet_mig29", cat: "jet" }
        ],
        ins: [
            { tpl: "ins_tnk_t62", cat: "tank" },
            { tpl: "ins_ifv_bmp1", cat: "ifv" },
            { tpl: "ins_trk_logistics", cat: "logi" },
            { tpl: "ins_trk_logistics", cat: "logi" },
            { tpl: "ins_trk_civilian", cat: "trans_truck" },
            { tpl: "ins_jep_technical_dshk", cat: "jeep_armed" },
            { tpl: "ins_jep_technical_spg", cat: "jeep_armed" }
        ]
    };

    function getTeamSizeBracket(teamPlayerCount) {
        if (teamPlayerCount <= 7) return 0;
        if (teamPlayerCount <= 15) return 1;
        if (teamPlayerCount <= 23) return 2;
        if (teamPlayerCount <= 31) return 3;
        return 4;
    }

    function normalizeFacCode(raw) {
        const s = String(raw || "").toLowerCase().trim();
        if (!s) return "us";
        if (s.includes("usa") || s === "us" || s.includes("usmc") || s.includes("usarmy") || s.includes("united states")) return "us";
        if (s.includes("ru") || s.includes("russian")) return "ru";
        if (s.includes("gb") || s.includes("uk") || s.includes("brit")) return "gb";
        if (s.includes("cf") || s.includes("canad")) return "cf";
        if (s.includes("ger") || s.includes("bw") || s.includes("german")) return "ger";
        if (s.includes("fr") || s.includes("french")) return "fr";
        if (s.includes("ch") || s.includes("pla") || s.includes("chin")) return "ch";
        if (s.includes("mec") || s.includes("middle eastern")) return "mec";
        if (s.includes("mil") || s.includes("militia")) return "mil";
        if (s.includes("idf") || s.includes("israel")) return "idf";
        if (s.includes("nl") || s.includes("dutch")) return "nl";
        if (s.includes("pl") || s.includes("polish")) return "pl";
        if (s.includes("arf") || s.includes("ins") || s.includes("tal") || s.includes("hamas") || s.includes("fsa") || s.includes("syrian")) return "ins";
        return s.split("_")[0] || "us";
    }

    function isDrivableRtsVehicle(tplName) {
        const n = String(tplName || "").toLowerCase().trim();
        if (!n) return false;
        if (n.includes("depot") || n.includes("crate") || n.includes("rallypoint") || n.includes("artillery") ||
            n.includes("plane_sign") || n.includes("commandpost") || n.includes("ammo_drop") || n.includes("bipod") ||
            n.includes("stationary") || n.startsWith("fixed_") || n.startsWith("deployable_") || n.includes("mortar") ||
            n.includes("_ats_") || n.includes("_aas_") || n.startsWith("aa_") || n.startsWith("aaa_") ||
            n.startsWith("sam_") || n.includes("zpu4") || n.includes("zu23") || n.includes("flak") ||
            n.includes("pak36") || n.includes("pak40") || n.includes("zis3") || n.includes("djigit") ||
            n.includes("ushmg_") || n.includes("bunker") || n.includes("bridge") || n.includes("uav_")) {
            return false;
        }
        return true;
    }

    function pointInPoly2D(px, pz, pts) {
        if (!pts || pts.length < 3) return false;
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const xi = pts[i][0], zi = pts[i][1];
            const xj = pts[j][0], zj = pts[j][1];
            const intersect = ((zi > pz) !== (zj > pz)) && (px < (xj - xi) * (pz - zi) / ((zj - zi) || 1e-9) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }

    function computePolyCentroid2D(pts) {
        if (!pts || pts.length === 0) return { x: 0, z: 0, radius: 85 };
        let area = 0, cx = 0, cz = 0;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const x0 = pts[j][0], z0 = pts[j][1];
            const x1 = pts[i][0], z1 = pts[i][1];
            const f = x0 * z1 - x1 * z0;
            area += f;
            cx += (x0 + x1) * f;
            cz += (z0 + z1) * f;
            if (x1 < minX) minX = x1;
            if (x1 > maxX) maxX = x1;
            if (z1 < minZ) minZ = z1;
            if (z1 > maxZ) maxZ = z1;
        }
        let rx, rz;
        if (Math.abs(area) > 1e-3) {
            rx = cx / (3.0 * area);
            rz = cz / (3.0 * area);
        } else {
            rx = (minX + maxX) * 0.5;
            rz = (minZ + maxZ) * 0.5;
        }
        if (!pointInPoly2D(rx, rz, pts)) {
            let ax = 0, az = 0;
            for (let i = 0; i < pts.length; i++) { ax += pts[i][0]; az += pts[i][1]; }
            rx = ax / pts.length;
            rz = az / pts.length;
        }
        const span = Math.min(maxX - minX, maxZ - minZ);
        const rad = Math.max(55, Math.min(130, span * 0.35));
        return { x: rx, z: rz, radius: rad };
    }

    function formatVehicleNiceName(tplName, fallbackLabel) {
        const raw = String(tplName || "");
        if (!raw) return fallbackLabel || "Vehicle";
        const parts = raw.split("_");
        // Drop faction + type prefix (e.g. cf_tnk_leopard2a6 -> LEOPARD2A6, ch_ahe_z10 -> Z10)
        const cleanParts = parts.length >= 3 ? parts.slice(2) : parts;
        const short = cleanParts.join(" ").toUpperCase();
        return `${fallbackLabel} (${short})`;
    }

    function classifyTemplateCat(tplName, vehObj) {
        const n = String(tplName || (vehObj && vehObj.name) || "").toLowerCase();
        if ((vehObj && vehObj.isFlyingVehicle) || /_(jet|ahe|the)_/.test(n) || /(apache|mi24|mi28|mi8|uh60|chinook|blackhawk|a10|f15|f16|f18|su25|mig29|harrier)/.test(n)) {
            if (/_jet_/.test(n) || /(a10|f15|f16|f18|su25|su27|mig|harrier|mirage|tornado|j10|a4|p51|p47)/.test(n)) return "jet";
            if (/_ahe_/.test(n) || /(apache|ah1|ah6|mi24|mi28|ka52|z10|tiger|havoc|kiowa)/.test(n)) return "ahe";
            return "the";
        }
        if (/_shp_/.test(n) || /(boat|rib|pbr|lcvp|sampan)/.test(n)) return "boat";
        if (/_tnk_/.test(n) || /(m1a2|m1a1|t90|t72|t62|t55|leo2|challenger|merkava|type98|type99)/.test(n)) return "tank";
        if (/_(ifv|apc|atm)_/.test(n) || /(bradley|m2a2|bmp|btr|stryker|lav25|aavp7|warrior|marder|cv90|wz551|m113|coyote|boxer)/.test(n)) return "ifv";
        if (/(logistics|logi|supply_truck)/.test(n)) return "logi";
        if (/_trk_/.test(n) || /(truck|ural|kamaz|m35|mtvr|man_|cargo)/.test(n)) return "trans_truck";
        if (/(crows|dshk|spg|tow|atgm|armored|brdm|gun|mg)/.test(n)) return "jeep_armed";
        return "jeep";
    }

    function resolveKitNameAndIcon(facCode, roleKey) {
        const fac = normalizeFacCode(facCode);
        const def = PR_KIT_DEFS[roleKey] || PR_KIT_DEFS.rifleman;
        const kitDb = (typeof SOLDIER_LOADOUT_DB !== "undefined" && SOLDIER_LOADOUT_DB && SOLDIER_LOADOUT_DB.kitMap) ? SOLDIER_LOADOUT_DB.kitMap : {};

        const candidates = [
            `${fac}_${roleKey}`,
            `${fac}_${def.dbRole}`,
            (fac === "us" || fac === "gb" || fac === "cf" || fac === "ger" || fac === "fr") ? `us_${def.dbRole}` : `ru_${def.dbRole}`,
            `us_${def.dbRole}`,
            `${fac}_rifleman`,
            "us_rifleman"
        ];
        let chosenKit = candidates[candidates.length - 1];
        for (const c of candidates) {
            if (kitDb[c]) {
                chosenKit = c;
                break;
            }
        }
        const iconDict = (typeof KitNameToImageDictionary !== "undefined") ? KitNameToImageDictionary : {};
        const iconName = iconDict[def.iconKey] || iconDict[def.dbRole] || iconDict["rifleman"] || "kit_rifleman_outline";
        const iconImg = (typeof icons !== "undefined" && icons && icons[iconName]) ? icons[iconName] : null;
        return { kitString: chosenKit, iconImg };
    }

    class RTSState {
        constructor() {
            this.reset();
        }

        reset() {
            this.active = false;
            this.phase = "idle"; // idle | setup | playing | victory
            this.playerTeam = 2; // 2 = BluFor, 1 = OpFor
            this.aiTeam = 1;
            this.fogColor = "black"; // "black" | "white"
            this.autoSpawnMode = "nearest_fob"; // "nearest_fob" | "main" | "manual"
            this.simTimeSec = 0.0;
            this.simSpeed = 1.0;
            this.paused = false;

            this.bluForFaction = "us";
            this.opForFaction = "ru";
            this.bluForFactionName = "BLUFOR";
            this.opForFactionName = "OPFOR";
            this.mapSizeMeters = 2048;

            this.tickets = { 1: 350, 2: 350 };
            this.bleedRates = { 1: 0, 2: 0 };
            this.winnerTeam = 0;

            this.mains = {
                1: { x: -450, y: 0, z: -450, team: 1, radius: 75 },
                2: { x: 450, y: 0, z: 450, team: 2, radius: 75 }
            };

            this.flags = [];          // Ordered AAS flags between Team 1 & Team 2 Mains
            this.units = [];          // Squads & Vehicles (controllable RTS cards)
            this.soldiers = [];       // All 100 individual soldiers (combat + crew records)
            this.vehicles = [];       // All RTS vehicle entities
            this.fobs = [];           // Active FOBs
            this.repairStations = []; // Active Repair Stations
            this.crates = [];         // Active Supply Crates
            this.rallies = [];        // Active Squad Leader Rally Points
            this.selectedUnitIds = new Set();
            this.selectedFobId = null;
            this.viewingMain = false;
            this.controlGroups = {};  // "1".."9" -> array of unit ids
            this.nextId = 1000;
            this.stats = {
                1: { kills: 0, deaths: 0, vehiclesLost: 0, fobsBuilt: 0, revives: 0 },
                2: { kills: 0, deaths: 0, vehiclesLost: 0, fobsBuilt: 0, revives: 0 }
            };
        }

        getTeamFaction(team) {
            return (team === 1) ? this.opForFaction : this.bluForFaction;
        }

        getTeamPlayerCount(team) {
            // Total 50 players per side
            return 50;
        }

        getKitQuotaInfo(team, squad, roleKey) {
            const def = PR_KIT_DEFS[roleKey];
            if (!def) return { allowed: false, reason: "Unknown kit" };
            const teamCount = this.getTeamPlayerCount(team);
            const br = getTeamSizeBracket(teamCount);
            const teamCap = def.caps ? def.caps[br] : 99;

            // Count alive or active holders of this role across team & within parent squad
            let teamUsed = 0;
            let squadUsed = 0;
            const parentSquadNo = squad ? squad.squadNo : -1;
            const parentMembers = squad ? squad.totalParentMembers : 1;

            for (let i = 0; i < this.soldiers.length; i++) {
                const s = this.soldiers[i];
                if (s.team !== team || s.isVehicleCrewOnly) continue;
                if (s.roleKey === roleKey && s.state !== "dead_waiting") {
                    teamUsed++;
                    if (s.squadNo === parentSquadNo) squadUsed++;
                }
            }

            if (def.minSquad > parentMembers) {
                return { allowed: false, teamUsed, teamCap, squadUsed, reason: `Requires ${def.minSquad}+ squad members` };
            }
            if (teamUsed >= teamCap) {
                return { allowed: false, teamUsed, teamCap, squadUsed, reason: `Team limit reached (${teamUsed}/${teamCap})` };
            }
            if (squadUsed >= def.maxPerSquad) {
                return { allowed: false, teamUsed, teamCap, squadUsed, reason: `Squad limit (${squadUsed}/${def.maxPerSquad})` };
            }
            return { allowed: true, teamUsed, teamCap, squadUsed, reason: "Available" };
        }

        isSoldierNearResupplyForKit(s) {
            const p = s.playerObj;
            if (!p || !s.isAlive) return { canStandard: false, canSpecialist: false, reason: "Soldier unavailable" };
            const px = p.X, pz = p.Z;
            const main = this.mains[s.team];
            if (main && Math.hypot(px - main.x, pz - main.z) <= (main.radius + 15)) {
                return { canStandard: true, canSpecialist: true, source: "Main Base" };
            }
            for (let i = 0; i < this.crates.length; i++) {
                const c = this.crates[i];
                if (c.team === s.team && Math.hypot(px - c.x, pz - c.z) <= 28.0) {
                    return { canStandard: true, canSpecialist: true, source: "Supply Crate" };
                }
            }
            for (let i = 0; i < this.vehicles.length; i++) {
                const v = this.vehicles[i];
                if (v.team !== s.team || v.state !== "alive" || !v.vehObj) continue;
                if ((v.cat === "ifv" || v.cat === "logi") && Math.hypot(px - v.vehObj.X, pz - v.vehObj.Z) <= 22.0) {
                    return { canStandard: true, canSpecialist: true, source: v.name };
                }
            }
            for (let i = 0; i < this.fobs.length; i++) {
                const f = this.fobs[i];
                if (f.team === s.team && f.built && !f.overrun && Math.hypot(px - f.x, pz - f.z) <= 25.0) {
                    return { canStandard: true, canSpecialist: false, reason: "Need Crate/APC/Main for Specialist Kit" };
                }
            }
            return { canStandard: false, canSpecialist: false, reason: "Move to Main, Supply Crate, or APC" };
        }

        requestSoldierKit(soldierId, roleKey) {
            const s = this.soldiers.find((x) => x.id === soldierId);
            if (!s || !s.isAlive) return { ok: false, msg: "Soldier is dead" };
            const def = PR_KIT_DEFS[roleKey];
            if (!def) return { ok: false, msg: "Invalid kit" };

            const unit = this.units.find((u) => u.id === s.unitId);
            const quota = this.getKitQuotaInfo(s.team, unit, roleKey);
            if (!quota.allowed) return { ok: false, msg: quota.reason };

            const prox = this.isSoldierNearResupplyForKit(s);
            if (def.tier === "specialist" && !prox.canSpecialist) {
                return { ok: false, msg: prox.reason || "Specialist kits require Main, Supply Crate, or APC" };
            }
            if (def.tier !== "specialist" && !prox.canStandard && !prox.canSpecialist) {
                return { ok: false, msg: prox.reason || "Must be near Main, FOB, Crate, or APC" };
            }

            const fac = this.getTeamFaction(s.team);
            const resolved = resolveKitNameAndIcon(fac, roleKey);
            s.roleKey = roleKey;
            s.ammo = def.ammo;
            s.maxAmmo = def.ammo;
            if (s.playerObj) {
                s.playerObj.kit = resolved.kitString;
                s.playerObj.isSquadLeader = (roleKey === "officer");
                s.playerObj.spawnSoldierBody = (typeof resolveSpawnSoldierBody === "function")
                    ? resolveSpawnSoldierBody(s.team, resolved.kitString)
                    : s.playerObj.spawnSoldierBody;
                if (resolved.iconImg) s.playerObj.ns_kitImage = resolved.iconImg;
            }
            return { ok: true, msg: `${def.label} equipped (${prox.source || "Resupply"})` };
        }

        /**
         * Resolves exact PR_MAPS_DATABASE layer entry (factions, vehicles, spawners, respawn delays)
         * matching the loaded demo's MapName, GameMode, Layer, and observed demo vehicles.
         */
        resolveMapLayerMeta(snap) {
            if (typeof PR_MAPS_DATABASE === "undefined" || !PR_MAPS_DATABASE || !snap) return null;
            const rawMap = String(snap.mapName || (typeof MapName !== "undefined" ? MapName : "") || "").toLowerCase().trim();
            if (!rawMap) return null;

            let mapEntry = PR_MAPS_DATABASE[rawMap];
            if (!mapEntry) {
                const stripped = rawMap.replace(/[^a-z0-9]/g, "");
                for (const k in PR_MAPS_DATABASE) {
                    if (k.replace(/[^a-z0-9]/g, "") === stripped) { mapEntry = PR_MAPS_DATABASE[k]; break; }
                }
            }
            if (!mapEntry || !mapEntry.modes) return null;

            const rawMode = String(snap.gameMode || "gpm_cq").toLowerCase().trim();
            const modeEntry = mapEntry.modes[rawMode] || mapEntry.modes["gpm_cq"] || Object.values(mapEntry.modes)[0];
            if (!modeEntry || !modeEntry.layers) return null;

            const layerKey = String(snap.layer || "").trim();
            if (layerKey && modeEntry.layers[layerKey]) {
                return modeEntry.layers[layerKey];
            }

            // Smart match: pick the layer whose vehicle roster best overlaps observed demo vehicles
            const obsNames = new Set();
            for (const v of (snap.vehicles || [])) {
                if (v && v.name) obsNames.add(String(v.name).toLowerCase());
            }
            let bestLayer = null, bestScore = -1;
            const layerKeys = Object.keys(modeEntry.layers);
            for (const lk of layerKeys) {
                const lyr = modeEntry.layers[lk];
                let score = 0;
                const t1v = (lyr.team1 && lyr.team1.vehicles) ? lyr.team1.vehicles : {};
                const t2v = (lyr.team2 && lyr.team2.vehicles) ? lyr.team2.vehicles : {};
                for (const vn of obsNames) {
                    if (t1v[vn] || t2v[vn]) score += 3;
                }
                if (lk === "64") score += 0.5;
                if (lk === "128") score += 0.4;
                if (score > bestScore) { bestScore = score; bestLayer = lyr; }
            }
            return bestLayer || modeEntry.layers[layerKeys[0]] || null;
        }

        /**
         * Reads loaded demo snapshot (DOD polygons, PR_MAPS_DATABASE layer, mains, flags, demo vehicles/players)
         * and builds a fresh 50 vs 50 RTS battle starting inside each team's real Main Base DOD.
         */
        initializeMatchFromSnapshot(snap, playerTeam, fogColor) {
            this.reset();
            this.active = true;
            this.phase = "playing";
            this.playerTeam = (playerTeam === 1) ? 1 : 2;
            this.aiTeam = (this.playerTeam === 1) ? 2 : 1;
            this.fogColor = (fogColor === "white") ? "white" : "black";

            const gallery = (snap && snap.galleryLayout && Array.isArray(snap.galleryLayout.Assets)) ? snap.galleryLayout : null;
            const layerMeta = this.resolveMapLayerMeta(snap);
            const t1Meta = layerMeta && layerMeta.team1 ? layerMeta.team1 : null;
            const t2Meta = layerMeta && layerMeta.team2 ? layerMeta.team2 : null;

            const galT1 = (gallery && Array.isArray(gallery.Team) && gallery.Team[0]) ? gallery.Team[0] : null;
            const galT2 = (gallery && Array.isArray(gallery.Team) && gallery.Team[1]) ? gallery.Team[1] : null;

            this.opForFaction = normalizeFacCode((galT1 && galT1.Code) || (t1Meta && t1Meta.faction_id) || snap.opForTeam || "ru");
            this.bluForFaction = normalizeFacCode((galT2 && galT2.Code) || (t2Meta && t2Meta.faction_id) || snap.bluForTeam || "us");
            this.opForFactionName = (galT1 && galT1.Name) || (t1Meta && t1Meta.faction_name) || this.opForFaction.toUpperCase();
            this.bluForFactionName = (galT2 && galT2.Name) || (t2Meta && t2Meta.faction_name) || this.bluForFaction.toUpperCase();
            if (galT1 && galT1.Tickets > 0) this.tickets[1] = Number(galT1.Tickets);
            if (galT2 && galT2.Tickets > 0) this.tickets[2] = Number(galT2.Tickets);
            const detectedMapM = (typeof MapSize !== "undefined" && Number(MapSize) > 0)
                ? (Number(MapSize) * 1024)
                : ((typeof heightmap !== "undefined" && heightmap && heightmap.worldSize > 128)
                    ? heightmap.worldSize
                    : ((typeof WorldSize !== "undefined" && WorldSize > 128) ? WorldSize : 2048));
            this.mapSizeMeters = detectedMapM;

            const groundAt = (x, z) => (typeof heightmap !== "undefined" && heightmap && heightmap.initialized)
                ? heightmap.getHeightFromCoords(x, z)
                : 0;

            const rawFlags = (snap.flags || []).filter((f) => Number.isFinite(f.X) && Number.isFinite(f.Z));
            // Combine InitialParse historical non-jet vehicle spawns (full demo!) with current tick AllVehicles
            const initSpawns = (snap.initialVehicleSpawns || []).filter((v) => v && Number.isFinite(v.X) && Number.isFinite(v.Z));
            const tickVehs = (snap.vehicles || []).filter((v) => !v.isClimbingVehicle && Number.isFinite(v.X) && Number.isFinite(v.Z));
            const demoVehs = initSpawns.length > 0 ? initSpawns : tickVehs;
            const demoPlayers = (snap.players || []).filter((p) => Number.isFinite(p.X) && Number.isFinite(p.Z));
            const dodPolys = (snap.dodList || []).filter((ca) => ca && ca.inverted != 1 && Array.isArray(ca.points) && ca.points.length >= 3 && (ca.team == 1 || ca.team == 2));

            // 1. Predict Exact OpFor (1) and BluFor (2) Main Bases INSIDE their respective DOD polygons!
            const teamDodPoly = { 1: null, 2: null };
            const teamDodCentroid = { 1: null, 2: null };

            if (dodPolys.length > 0) {
                // Score each DOD polygon by how many team 1 vs team 2 demo players/vehicles/flags are inside or closest
                const polyCandidates = dodPolys.map((ca) => {
                    const c = computePolyCentroid2D(ca.points);
                    let score1 = 0, score2 = 0;
                    for (const v of demoVehs) {
                        if (pointInPoly2D(v.X, v.Z, ca.points)) {
                            if (v.team == 1) score1 += 4;
                            else if (v.team == 2) score2 += 4;
                        }
                    }
                    for (const p of demoPlayers) {
                        if (pointInPoly2D(p.X, p.Z, ca.points)) {
                            if (p.team == 1) score1 += 2;
                            else if (p.team == 2) score2 += 2;
                        }
                    }
                    for (const f of rawFlags) {
                        if (pointInPoly2D(f.X, f.Z, ca.points)) {
                            if (f.team == 1) score1 += 5;
                            else if (f.team == 2) score2 += 5;
                        }
                    }
                    // PR Combat Area convention fallback: ca.team==2 (red restricted for BluFor) -> Team 1 Main; ca.team==1 (blue restricted for OpFor) -> Team 2 Main
                    if (score1 === 0 && score2 === 0) {
                        if (ca.team == 2) score1 = 1;
                        else if (ca.team == 1) score2 = 1;
                    }
                    return { ca, c, score1, score2 };
                });

                // Pick highest-scoring polygon for Team 1 and Team 2 (preferring distinct polygons)
                let best1 = null, best1Val = -1;
                for (const pc of polyCandidates) {
                    const net1 = pc.score1 - pc.score2 * 0.5;
                    if (net1 > best1Val) { best1Val = net1; best1 = pc; }
                }
                let best2 = null, best2Val = -1;
                for (const pc of polyCandidates) {
                    if (pc === best1 && polyCandidates.length > 1) continue;
                    const net2 = pc.score2 - pc.score1 * 0.5;
                    if (net2 > best2Val) { best2Val = net2; best2 = pc; }
                }
                if (best1) { teamDodPoly[1] = best1.ca.points; teamDodCentroid[1] = best1.c; }
                if (best2) { teamDodPoly[2] = best2.ca.points; teamDodCentroid[2] = best2.c; }
            }

            const computeTeamMain = (team) => {
                const poly = teamDodPoly[team];
                const cent = teamDodCentroid[team];

                // Priority 0: Exact PR Map Gallery Main Base ControlPoint!
                if (gallery && Array.isArray(gallery.ControlPoints)) {
                    const mainCp = gallery.ControlPoints.find((cp) => cp && cp.Team === team && (cp.UnableToChangeTeam || /main|base|carrier|airfield/i.test(cp.Name || "")) && cp.Position && Number.isFinite(cp.Position.X));
                    if (mainCp) {
                        return {
                            x: mainCp.Position.X,
                            z: mainCp.Position.Z,
                            radius: (cent && cent.radius) ? cent.radius : 95,
                            dodPoly: poly || null
                        };
                    }
                }

                if (poly && cent) {
                    // Refine Main anchor using actual demo vehicles/players spawned INSIDE this DOD
                    const inDodPts = [];
                    for (const v of demoVehs) {
                        if (v.team == team && isDrivableRtsVehicle(v.name) && pointInPoly2D(v.X, v.Z, poly)) {
                            inDodPts.push({ x: v.X, z: v.Z });
                        }
                    }
                    for (const p of demoPlayers) {
                        if (p.team == team && pointInPoly2D(p.X, p.Z, poly)) {
                            inDodPts.push({ x: p.X, z: p.Z });
                        }
                    }
                    if (inDodPts.length > 0) {
                        let sx = 0, sz = 0;
                        for (const pt of inDodPts) { sx += pt.x; sz += pt.z; }
                        const ax = sx / inDodPts.length, az = sz / inDodPts.length;
                        if (pointInPoly2D(ax, az, poly)) {
                            return { x: ax, z: az, radius: cent.radius, dodPoly: poly };
                        }
                    }
                    return { x: cent.x, z: cent.z, radius: cent.radius, dodPoly: poly };
                }

                // Fallback if map has no DOD polygons: use team demo vehicles or team home flag
                const tv = demoVehs.filter((v) => v.team == team && isDrivableRtsVehicle(v.name));
                if (tv.length > 0) {
                    let sx = 0, sz = 0;
                    for (const v of tv) { sx += v.X; sz += v.Z; }
                    return { x: sx / tv.length, z: sz / tv.length, radius: 85, dodPoly: null };
                }
                const tf = rawFlags.filter((f) => f.team == team);
                if (tf.length > 0) {
                    return { x: tf[0].X, z: tf[0].Z, radius: 85, dodPoly: null };
                }
                return null;
            };

            let m1 = computeTeamMain(1);
            let m2 = computeTeamMain(2);
            const half = this.mapSizeMeters * 0.34;
            if (!m1 || !m2 || Math.hypot(m1.x - m2.x, m1.z - m2.z) < 180) {
                m1 = { x: -half * 0.72, z: -half * 0.72, radius: 85, dodPoly: null };
                m2 = { x: half * 0.72, z: half * 0.72, radius: 85, dodPoly: null };
            }
            m1.y = groundAt(m1.x, m1.z);
            m2.y = groundAt(m2.x, m2.z);
            m1.team = 1;
            m2.team = 2;
            this.mains = { 1: m1, 2: m2 };

            // 2. Build ordered AAS Flag chain between Main 1 and Main 2
            const dxM = m2.x - m1.x, dzM = m2.z - m1.z;
            const lenMSq = Math.max(1.0, dxM * dxM + dzM * dzM);
            const projProgress = (x, z) => ((x - m1.x) * dxM + (z - m1.z) * dzM) / lenMSq;

            // Keep neutral / middle flags as AAS objectives (exclude flags right inside main)
            const aasCandidates = rawFlags.filter((f) => {
                const d1 = Math.hypot(f.X - m1.x, f.Z - m1.z);
                const d2 = Math.hypot(f.X - m2.x, f.Z - m2.z);
                return d1 > 110 && d2 > 110;
            });

            aasCandidates.sort((a, b) => projProgress(a.X, a.Z) - projProgress(b.X, b.Z));

            // If a test map (like test_airfield) has fewer than 3 middle flags, generate clean 5-flag AAS lane
            const midFlags = [];
            if (aasCandidates.length >= 2) {
                for (let i = 0; i < Math.min(7, aasCandidates.length); i++) {
                    const cf = aasCandidates[i];
                    midFlags.push({
                        id: 500 + i,
                        order: i,
                        name: `CP ${i + 1}`,
                        x: cf.X,
                        y: groundAt(cf.X, cf.Z),
                        z: cf.Z,
                        radius: Math.max(28, Math.min(60, cf.Radius || 38)),
                        team: 0,
                        captureProgress: 0.0, // -1 (team1) .. 0 (neutral) .. +1 (team2)
                        capturingTeam: 0
                    });
                }
            } else {
                const count = 5;
                for (let i = 0; i < count; i++) {
                    const t = (i + 1) / (count + 1);
                    const fx = m1.x + dxM * t;
                    const fz = m1.z + dzM * t;
                    midFlags.push({
                        id: 500 + i,
                        order: i,
                        name: `Objective ${String.fromCharCode(65 + i)}`,
                        x: fx,
                        y: groundAt(fx, fz),
                        z: fz,
                        radius: 40,
                        team: 0,
                        captureProgress: 0.0,
                        capturingTeam: 0
                    });
                }
            }

            // Initialize starting AAS flag ownership cleanly (1 near OpFor, middle neutral, 1 near BluFor if >=4 flags)
            if (midFlags.length >= 4) {
                midFlags[0].team = 1; midFlags[0].captureProgress = -1.0;
                midFlags[midFlags.length - 1].team = 2; midFlags[midFlags.length - 1].captureProgress = 1.0;
            }
            this.flags = midFlags;

            // Populate global AllFlags so 2D/HUD minimap code matches
            if (typeof AllFlags !== "undefined") {
                for (const k in AllFlags) delete AllFlags[k];
                for (const f of this.flags) {
                    new FlagObject(f.id, f.team, f.x, f.y, f.z, f.radius);
                }
            }

            // 3. Extract team vehicle lineups from demo (capped to balanced 50-player budget)
            if (typeof AllPlayers !== "undefined") {
                for (const k in AllPlayers) delete AllPlayers[k];
            }
            if (typeof AllVehicles !== "undefined") {
                for (const k in AllVehicles) delete AllVehicles[k];
            }
            if (typeof AllFobs !== "undefined") {
                for (const k in AllFobs) delete AllFobs[k];
            }

            let playerIdCounter = 1;
            let vehIdCounter = 100;

            for (const team of [1, 2]) {
                const fac = this.getTeamFaction(team);
                const main = this.mains[team];
                const enemyMain = this.mains[team === 1 ? 2 : 1];
                const facingDeg = ((Math.atan2(enemyMain.x - main.x, enemyMain.z - main.z) * 180 / Math.PI) % 360 + 360) % 360;
                const fwdRad = facingDeg * Math.PI / 180;
                const fwdX = Math.sin(fwdRad), fwdZ = Math.cos(fwdRad);
                const rightX = Math.cos(fwdRad), rightZ = -Math.sin(fwdRad);

                // Build exact vehicle lineup from PR_MAPS_DATABASE layer + demo prediction!
                const teamMeta = (team === 1) ? t1Meta : t2Meta;
                const spawnerDelays = {};
                if (layerMeta && Array.isArray(layerMeta.spawners)) {
                    for (const sp of layerMeta.spawners) {
                        const vTpl = (team === 1) ? sp.vehicle_team1 : sp.vehicle_team2;
                        if (vTpl && sp.max_delay > 0) {
                            const k = String(vTpl).toLowerCase();
                            spawnerDelays[k] = Math.max(spawnerDelays[k] || 0, Number(sp.max_delay));
                        }
                    }
                }

                // Index observed demo vehicles inside/near this team's DOD so used vehicles spawn at their real spots
                const rawTeamVehs = demoVehs.filter((v) => v.team == team && isDrivableRtsVehicle(v.name));
                const observedSpawns = [];
                for (const rv of rawTeamVehs) {
                    const insideDod = main.dodPoly ? pointInPoly2D(rv.X, rv.Z, main.dodPoly) : (Math.hypot(rv.X - main.x, rv.Z - main.z) <= 220);
                    if (insideDod) {
                        observedSpawns.push({
                            tpl: String(rv.name).toLowerCase(),
                            cat: classifyTemplateCat(rv.name, rv),
                            x: rv.X, z: rv.Z, rot: Number.isFinite(rv.rotation) ? rv.rotation : facingDeg,
                            used: false
                        });
                    }
                }

                const lineup = [];
                const catCounts = { tank: 0, ifv: 0, logi: 0, trans_truck: 0, jeep_armed: 0, jeep: 0, ahe: 0, the: 0, jet: 0, boat: 0 };
                const catCaps = { tank: 2, ifv: 3, logi: 2, trans_truck: 2, jeep_armed: 2, jeep: 1, ahe: 2, the: 2, jet: 2, boat: 1 };

                // Priority 0: Exact PR Map Gallery Assets with EXACT parking slot (X, Z, Rotation) & RespawnDelay!
                const halfMapBound = this.mapSizeMeters * 0.50;
                if (gallery && Array.isArray(gallery.Assets)) {
                    const prioOrder = { logi: 0, tank: 1, ifv: 2, the: 3, ahe: 4, jet: 5, trans_truck: 6, jeep_armed: 7, jeep: 8, boat: 9 };
                    const galAssets = [];
                    for (const a of gallery.Assets) {
                        if (!a || !a.Key || !isDrivableRtsVehicle(a.Key)) continue;
                        // PR Map Gallery Assets use 0-indexed Team (0 = Team 1 OpFor, 1 = Team 2 BluFor)
                        const assetTeam = (a.Team === 0) ? 1 : ((a.Team === 1) ? 2 : 0);
                        if (assetTeam !== team) continue;
                        const cat = classifyTemplateCat(a.Key, null);
                        const px = (a.Position && Number.isFinite(a.Position.X)) ? a.Position.X : null;
                        const pz = (a.Position && Number.isFinite(a.Position.Z)) ? a.Position.Z : null;
                        const rot = (a.Rotation && Number.isFinite(a.Rotation.X)) ? ((a.Rotation.X % 360) + 360) % 360 : facingDeg;
                        const isOffmap = (px == null || pz == null || Math.abs(px) > halfMapBound || Math.abs(pz) > halfMapBound);
                        galAssets.push({
                            tpl: a.Key,
                            cat,
                            respawnSec: (a.RespawnDelay > 0 && a.RespawnDelay < 90000) ? Number(a.RespawnDelay) : null,
                            exactPos: (!isOffmap && cat !== "jet") ? { x: px, z: pz, rot } : null,
                            prio: prioOrder[cat] != null ? prioOrder[cat] : 10
                        });
                    }
                    galAssets.sort((a, b) => a.prio - b.prio);
                    for (const ga of galAssets) {
                        if ((catCounts[ga.cat] || 0) < (catCaps[ga.cat] || 1)) {
                            catCounts[ga.cat] = (catCounts[ga.cat] || 0) + 1;
                            lineup.push({ tpl: ga.tpl, cat: ga.cat, respawnSec: ga.respawnSec, exactPos: ga.exactPos });
                        }
                    }
                }

                // Priority 1: Exact vehicles from PR_MAPS_DATABASE for this map/mode/layer
                if (lineup.length === 0 && teamMeta && teamMeta.vehicles && typeof teamMeta.vehicles === "object") {
                    // Sort so priority assets (logi, tank, ifv, ahe, the, jet, trans, jeep) are selected cleanly within 50-player budget
                    const prioOrder = { logi: 0, tank: 1, ifv: 2, the: 3, ahe: 4, jet: 5, trans_truck: 6, jeep_armed: 7, jeep: 8, boat: 9 };
                    const dbEntries = [];
                    for (const [tplRaw, countRaw] of Object.entries(teamMeta.vehicles)) {
                        if (!isDrivableRtsVehicle(tplRaw)) continue;
                        const cat = classifyTemplateCat(tplRaw, null);
                        const cnt = Math.max(1, Math.min(4, Number(countRaw) || 1));
                        dbEntries.push({ tpl: tplRaw, cat, cnt, prio: prioOrder[cat] != null ? prioOrder[cat] : 10 });
                    }
                    dbEntries.sort((a, b) => a.prio - b.prio);
                    for (const e of dbEntries) {
                        for (let k = 0; k < e.cnt; k++) {
                            if ((catCounts[e.cat] || 0) < (catCaps[e.cat] || 1)) {
                                catCounts[e.cat] = (catCounts[e.cat] || 0) + 1;
                                const delaySec = spawnerDelays[e.tpl.toLowerCase()] || null;
                                lineup.push({ tpl: e.tpl, cat: e.cat, respawnSec: delaySec });
                            }
                        }
                    }
                }

                // Priority 2: Supplement with any real demo-observed vehicles if DB was missing or empty
                if (lineup.length === 0) {
                    for (const rv of rawTeamVehs) {
                        const cat = classifyTemplateCat(rv.name, rv);
                        if ((catCounts[cat] || 0) < (catCaps[cat] || 1)) {
                            catCounts[cat]++;
                            lineup.push({ tpl: rv.name, cat });
                        }
                    }
                }

                // Priority 3: Only fill from faction defaults if BOTH DB and demo had no vehicles at all
                if (lineup.length === 0) {
                    const defaults = FACTION_DEFAULT_LINEUPS[fac] || (team === 1 ? FACTION_DEFAULT_LINEUPS.ru : FACTION_DEFAULT_LINEUPS.us);
                    for (const dv of defaults) {
                        if (lineup.length >= 10) break;
                        if ((catCounts[dv.cat] || 0) < (catCaps[dv.cat] || 1)) {
                            catCounts[dv.cat] = (catCounts[dv.cat] || 0) + 1;
                            lineup.push({ tpl: dv.tpl, cat: dv.cat });
                        }
                    }
                }

                // Deduct crew (2 heavy / 1 light) keeping at least 28 infantry players out of 50!
                let crewBudget = 0;
                const finalLineup = [];
                for (const item of lineup) {
                    const st = VEHICLE_STATS[item.cat] || VEHICLE_STATS.jeep;
                    if (crewBudget + st.crew <= 22) {
                        crewBudget += st.crew;
                        finalLineup.push(item);
                    }
                }
                const infantryBudget = Math.max(16, 50 - crewBudget); // Exact 50-player total per team!

                // Spawn Vehicles: use predicted demo spawn spot inside DOD if matched, else clean motor pool near Main!
                let gCol = 0, aCol = 0;
                for (let vi = 0; vi < finalLineup.length; vi++) {
                    const spec = finalLineup[vi];
                    const st = VEHICLE_STATS[spec.cat] || VEHICLE_STATS.jeep;
                    const isAir = (spec.cat === "jet" || spec.cat === "ahe" || spec.cat === "the");

                    // Try matching an observed demo vehicle spawn inside this team's DOD
                    const tplLow = String(spec.tpl || "").toLowerCase();
                    let matchedObs = observedSpawns.find((o) => !o.used && o.tpl === tplLow);
                    if (!matchedObs) matchedObs = observedSpawns.find((o) => !o.used && o.cat === spec.cat);

                    let vx, vz, vRot;
                    if (spec.exactPos) {
                        // Exact PR Map Gallery parking slot coordinate & heading!
                        vx = spec.exactPos.x;
                        vz = spec.exactPos.z;
                        vRot = spec.exactPos.rot;
                    } else if (matchedObs) {
                        // Exact InitialParse demo vehicle spawn position (non-jets)!
                        matchedObs.used = true;
                        vx = matchedObs.x;
                        vz = matchedObs.z;
                        vRot = matchedObs.rot;
                    } else {
                        const rowOff = isAir ? -26.0 : (8.0 + Math.floor(gCol / 5) * 14.0);
                        const colIdx = isAir ? (aCol++) : ((gCol++) % 5);
                        const latOff = (colIdx - 2.0) * 14.0;
                        vx = main.x + fwdX * rowOff + rightX * latOff;
                        vz = main.z + fwdZ * rowOff + rightZ * latOff;
                        vRot = facingDeg;
                    }
                    const vy = groundAt(vx, vz);

                    const vehObj = new VehicleObject(vehIdCounter++);
                    vehObj.name = spec.tpl;
                    vehObj.team = team;
                    vehObj.isNew = false;
                    vehObj.X = vx; vehObj.Y = vy; vehObj.Z = vz;
                    vehObj.ns_lastX = vx; vehObj.ns_lastY = vy; vehObj.ns_lastZ = vz;
                    vehObj.rotation = vRot;
                    vehObj.ns_lastRotation = vRot;
                    vehObj.isFlyingVehicle = isAir;
                    vehObj.maxHealth = st.maxHp;
                    vehObj.health = st.maxHp;
                    if (typeof vehObj.initializeGraphics === "function") {
                        vehObj.initializeGraphics();
                    }

                    // Allocate crew players (part of the 50-player team roster)
                    const crewRecords = [];
                    for (let c = 0; c < st.crew; c++) {
                        const pid = playerIdCounter++;
                        const po = new PlayerObject(pid);
                        po.name = `${team === 1 ? "OPF" : "BLU"}_Crew_${pid}`;
                        po.isJoining = false;
                        po.isAlive = true;
                        po.team = team;
                        po.squad = 0;
                        po.vehicleid = vehObj.id;
                        po.vehicleSlot = c;
                        po.health = 100;
                        po.X = vx; po.Y = vy; po.Z = vz;
                        po.ns_lastX = vx; po.ns_lastY = vy; po.ns_lastZ = vz;
                        po.rotation = facingDeg;
                        po.ns_lastRotation = facingDeg;
                        const crewRes = resolveKitNameAndIcon(fac, "rifleman");
                        po.kit = crewRes.kitString;
                        po.spawnSoldierBody = (typeof resolveSpawnSoldierBody === "function") ? resolveSpawnSoldierBody(team, po.kit) : "";
                        po.ns_kitImage = crewRes.iconImg || po.ns_kitImage;
                        vehObj.Passengers.add(pid);
                        const cr = {
                            id: pid, team, isVehicleCrewOnly: true, vehicleUnitId: vehObj.id,
                            playerObj: po, roleKey: "crew", isAlive: true, state: "in_vehicle"
                        };
                        this.soldiers.push(cr);
                        crewRecords.push(cr);
                    }

                    const unitId = `V_${vehObj.id}`;
                    const vRec = {
                        id: vehObj.id,
                        unitId,
                        team,
                        cat: spec.cat,
                        tag: st.tag,
                        name: formatVehicleNiceName(spec.tpl, st.label),
                        tpl: spec.tpl,
                        vehObj,
                        crew: crewRecords,
                        crewCount: st.crew,
                        spawnPos: { x: vx, y: vy, z: vz, rot: vRot },
                        respawnSec: spec.respawnSec || st.respawnSec,
                        hp: st.maxHp,
                        maxHp: st.maxHp,
                        ammo: st.ammo,
                        maxAmmo: st.ammo,
                        flares: st.flares || 0,
                        maxFlares: st.flares || 0,
                        cratesCarried: st.maxCrates || 0,
                        maxCrates: st.maxCrates || 0,
                        capacity: st.capacity || 0,
                        passengers: [], // Disembarkable squad soldier ids
                        state: "alive", // "alive" | "dead_waiting" | "air_inbound" | "air_rtb" | "air_rearm"
                        respawnTimer: 0,
                        rearmTimer: 0,
                        altiMode: "low", // "low" | "high" for helis
                        turretYawDeg: facingDeg,
                        fireCooldown: 0,
                        smokeCooldown: 0
                    };
                    this.vehicles.push(vRec);

                    // Create corresponding RTS controllable Unit Card
                    this.units.push({
                        id: unitId,
                        kind: "vehicle",
                        cat: spec.cat,
                        tag: st.tag,
                        team,
                        name: vRec.name,
                        veh: vRec,
                        order: null, // { type: 'move'|'attack_move'|'fast'|'reverse'|'attack'|'cas_strike'|'cap_patrol'|'supply_run', ... }
                        holdFire: false,
                        stanceMode: "auto",
                        speedMs: st.speedMs,
                        roadSpeedMs: st.roadSpeedMs,
                        visionRange: st.vision,
                        aiRole: spec.cat
                    });
                }

                // Spawn Remaining Infantry (50 - crewBudget) grouped into 8-man PR Squads:
                // 1 SL, 2 Medics, 1 Breacher, 1 Grenadier, 1 Machine Gunner, 1 LAT, 1 Rifleman
                let infRemaining = infantryBudget;
                let squadNo = 1;
                const sqTemplates = ["officer", "medic", "medic", "breacher", "grenadier", "mg", "lat", "rifleman"];
                let latGiven = 0;

                while (infRemaining > 0) {
                    const sqSize = Math.min(8, infRemaining);
                    infRemaining -= sqSize;
                    const unitId = `S_${team}_${squadNo}`;

                    const sqCenterFwd = 26.0 + Math.floor((squadNo - 1) / 3) * 12.0;
                    const sqCenterLat = (((squadNo - 1) % 3) - 1.0) * 18.0;
                    const cx = main.x + fwdX * sqCenterFwd + rightX * sqCenterLat;
                    const cz = main.z + fwdZ * sqCenterFwd + rightZ * sqCenterLat;

                    const members = [];
                    for (let m = 0; m < sqSize; m++) {
                        let roleKey = sqTemplates[m] || "rifleman";
                        if (sqSize === 1 && m === 0) roleKey = "rifleman";
                        if (roleKey === "lat") {
                            if (latGiven >= 8) roleKey = "rifleman";
                            else latGiven++;
                        }
                        const col = m % 4;
                        const row = Math.floor(m / 4);
                        const sx = cx + rightX * ((col - 1.5) * 2.4) - fwdX * (row * 2.4);
                        const sz = cz + rightZ * ((col - 1.5) * 2.4) - fwdZ * (row * 2.4);
                        const sy = groundAt(sx, sz);

                        const pid = playerIdCounter++;
                        const po = new PlayerObject(pid);
                        po.name = `${team === 1 ? "OPF" : "BLU"}_S${squadNo}_${PR_KIT_DEFS[roleKey].short}`;
                        po.isJoining = false;
                        po.isAlive = true;
                        po.team = team;
                        po.squad = squadNo;
                        po.isSquadLeader = (roleKey === "officer");
                        po.vehicleid = -1;
                        po.health = 100;
                        po.X = sx; po.Y = sy; po.Z = sz;
                        po.ns_lastX = sx; po.ns_lastY = sy; po.ns_lastZ = sz;
                        po.rotation = facingDeg;
                        po.ns_lastRotation = facingDeg;

                        const kRes = resolveKitNameAndIcon(fac, roleKey);
                        po.kit = kRes.kitString;
                        po.spawnSoldierBody = (typeof resolveSpawnSoldierBody === "function") ? resolveSpawnSoldierBody(team, po.kit) : "";
                        if (kRes.iconImg) po.ns_kitImage = kRes.iconImg;

                        const def = PR_KIT_DEFS[roleKey];
                        const sRec = {
                            id: pid,
                            team,
                            squadNo,
                            subGroup: 0,
                            unitId,
                            parentUnitId: unitId,
                            totalParentMembers: sqSize,
                            isVehicleCrewOnly: false,
                            playerObj: po,
                            roleKey,
                            isAlive: true,
                            state: "alive", // "alive" | "downed" | "dead_waiting" | "ready_to_spawn" | "in_vehicle"
                            hp: 100,
                            maxHp: 100,
                            ammo: def.ammo,
                            maxAmmo: def.ammo,
                            smokeAmmo: (roleKey === "officer" || roleKey === "medic") ? 2 : 1,
                            suppression: 0.0,
                            bleedoutTimer: 0.0,
                            respawnTimer: 0.0,
                            reinforcing: false,
                            spawnX: sx, spawnY: sy, spawnZ: sz,
                            formOffset: { right: (col - 1.5) * 2.6, back: row * 2.6 },
                            targetPos: null,
                            garrisonedBuilding: null,
                            garrisonSlot: null,
                            embarkedVehicleId: -1,
                            fireCooldown: Math.random() * 0.4,
                            medicRevivingId: null,
                            actionUntil: 0,
                            actionType: null
                        };
                        this.soldiers.push(sRec);
                        members.push(sRec);
                    }

                    this.units.push({
                        id: unitId,
                        parentUnitId: unitId,
                        subLabel: "",
                        squadNo,
                        totalParentMembers: sqSize,
                        kind: "squad",
                        cat: "infantry",
                        tag: "INF",
                        team,
                        name: `SQUAD ${squadNo}`,
                        members,
                        x: cx,
                        y: groundAt(cx, cz),
                        z: cz,
                        facingDeg,
                        order: null,
                        holdFire: false,
                        garrisonedBuildingId: null,
                        speedMs: 5.8,
                        roadSpeedMs: 6.4,
                        visionRange: 230
                    });
                    squadNo++;
                }
            }

            // Initialize camera looking toward player's Main Base in WARNO tilted 3D view
            if (window.rtsCamera) {
                const pm = this.mains[this.playerTeam];
                const em = this.mains[this.aiTeam];
                const yaw = Math.atan2(em.x - pm.x, -(em.z - pm.z)) * 180 / Math.PI;
                window.rtsCamera.focusOnWorld(pm.x, pm.z, 190, yaw);
            }
        }
    }

    if (typeof window !== "undefined") {
        window.PR_KIT_DEFS = PR_KIT_DEFS;
        window.PR_KIT_ORDER = KIT_ORDER;
        window.RTS_VEHICLE_STATS = VEHICLE_STATS;
        window.rtsState = new RTSState();
    }
})();
