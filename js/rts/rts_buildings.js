/**
 * rts_buildings.js — Strict 3D Enterable Building Validator
 *
 * Inspects real 3D collision meshes (`buildingHeightmap.obbs` + `obb.mesh3d`)
 * to certify whether a building actually has modeled interior rooms/floors/stairs
 * AND an open doorway. Solid/empty exterior boxes NEVER pass as enterable.
 */
(function () {
    "use strict";

    class RTSBuildingClassifier {
        constructor() {
            this.enterableBuildings = []; // Certified enterable building instances
            this._byId = new Map();
            this._templateCache = new Map(); // template name -> validation descriptor
            this._analyzedMapKey = "";
        }

        clear() {
            this.enterableBuildings = [];
            this._byId.clear();
            this._templateCache.clear();
            this._analyzedMapKey = "";
        }

        _isExcludedName(name) {
            const n = (name || "").toLowerCase();
            return /(tree|bush|shrub|hedge|grass|fern|plant|palm|pine|birch|oak|spruce|fence|wall|hesco|sandbag|wire|bridge|road|curb|sidewalk|rail|pole|lamp|sign|barrel|crate|pallet|wreck|vehicle|rock|boulder|cliff|rubble)/.test(n);
        }

        /**
         * Analyzes a building template's local 3D mesh once and extracts walkable
         * interior floor slots & doorway openings if truly enterable.
         */
        _analyzeTemplate(obb) {
            const name = (obb.name || "").toLowerCase();
            if (this._templateCache.has(name)) {
                return this._templateCache.get(name);
            }

            const reject = (reason) => {
                const res = { enterable: false, reason };
                this._templateCache.set(name, res);
                return res;
            };

            if (this._isExcludedName(name)) return reject("excluded_category");

            const m = obb.mesh3d;
            if (!m || !m.v || !m.i || m.i.length < 48 || !m.b || m.b.length < 6) {
                return reject("no_interior_mesh_complexity");
            }

            const b = m.b;
            const sizeX = Math.abs(b[3] - b[0]);
            const sizeY = Math.abs(b[4] - b[1]);
            const sizeZ = Math.abs(b[5] - b[2]);
            if (sizeX < 3.6 || sizeZ < 3.6 || sizeY < 2.6) {
                return reject("too_small");
            }

            const verts = m.v;
            const idx = m.i;
            const triCount = (idx.length / 3) | 0;

            // 1. Collect upward floor triangles, vertical interior wall triangles, and stair triangles
            const floorTris = [];
            const interiorVertsCountNeeded = Math.min(2, Math.floor(triCount * 0.05));
            let interiorPartitionTris = 0;

            const insetXMin = b[0] + Math.min(1.0, sizeX * 0.16);
            const insetXMax = b[3] - Math.min(1.0, sizeX * 0.16);
            const insetZMin = b[2] + Math.min(1.0, sizeZ * 0.16);
            const insetZMax = b[5] - Math.min(1.0, sizeZ * 0.16);
            const roofThresholdY = b[4] - 0.55;

            for (let t = 0; t < idx.length; t += 3) {
                const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
                const ax = verts[i0], ay = verts[i0 + 1], az = verts[i0 + 2];
                const bx = verts[i1], by = verts[i1 + 1], bz = verts[i1 + 2];
                const cx = verts[i2], cy = verts[i2 + 1], cz = verts[i2 + 2];

                const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
                const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
                const nx = e1y * e2z - e1z * e2y;
                const ny = e1z * e2x - e1x * e2z;
                const nz = e1x * e2y - e1y * e2x;
                const area2 = Math.hypot(nx, ny, nz);
                if (area2 < 1e-4) continue;
                const nny = ny / area2;

                const midX = (ax + bx + cx) / 3;
                const midY = (ay + by + cz) / 3;
                const midZ = (az + bz + cz) / 3;

                const insideXZ = (midX > insetXMin && midX < insetXMax && midZ > insetZMin && midZ < insetZMax);

                // Count interior walls/partitions/stairs strictly inside the outer shell
                if (insideXZ && midY > b[1] + 0.25 && midY < roofThresholdY) {
                    interiorPartitionTris++;
                }

                // Walkable upward-facing floor/stair surface well below the roof top cap
                if (nny > 0.68 && midY < roofThresholdY) {
                    const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx);
                    const minZ = Math.min(az, bz, cz), maxZ = Math.max(az, bz, cz);
                    floorTris.push({
                        i0, i1, i2,
                        minX, maxX, minZ, maxZ,
                        midX, midY, midZ,
                        isFloor: nny > 0.85
                    });
                }
            }

            if (floorTris.length === 0) {
                return reject("no_interior_floor_tris");
            }

            // Reject solid sealed hulls lacking any internal room/floor/stair triangles
            if (interiorPartitionTris < interiorVertsCountNeeded && triCount <= 60) {
                return reject("hollow_or_solid_box");
            }

            // Helper: local mesh ray intersection
            const raycastLocal = (ox, oy, oz, dx, dy, dz, minT, maxT) => {
                let bestT = Infinity;
                const EPS = 1e-6;
                for (let t = 0; t < idx.length; t += 3) {
                    const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
                    const v0x = verts[i0], v0y = verts[i0 + 1], v0z = verts[i0 + 2];
                    const e1x = verts[i1] - v0x, e1y = verts[i1 + 1] - v0y, e1z = verts[i1 + 2] - v0z;
                    const e2x = verts[i2] - v0x, e2y = verts[i2 + 1] - v0y, e2z = verts[i2 + 2] - v0z;

                    const px = dy * e2z - dz * e2y;
                    const py = dz * e2x - dx * e2z;
                    const pz = dx * e2y - dy * e2x;
                    const det = e1x * px + e1y * py + e1z * pz;
                    if (det > -EPS && det < EPS) continue;
                    const invDet = 1.0 / det;

                    const tx = ox - v0x, ty = oy - v0y, tz = oz - v0z;
                    const u = (tx * px + ty * py + tz * pz) * invDet;
                    if (u < 0.0 || u > 1.0) continue;

                    const qx = ty * e1z - tz * e1y;
                    const qy = tz * e1x - tx * e1z;
                    const qz = tx * e1y - ty * e1x;
                    const v = (dx * qx + dy * qy + dz * qz) * invDet;
                    if (v < 0.0 || u + v > 1.0) continue;

                    const hitT = (e2x * qx + e2y * qy + e2z * qz) * invDet;
                    if (hitT >= minT && hitT <= maxT && hitT < bestT) {
                        bestT = hitT;
                    }
                }
                return Number.isFinite(bestT) ? bestT : null;
            };

            // 2. Sample interior grid to find genuine covered interior floor positions
            //    Must have >= 1.95m clear headroom AND an overhead ceiling/roof above!
            const interiorSlots = [];
            const gridSteps = 5;
            const spanX = Math.max(0.5, insetXMax - insetXMin);
            const spanZ = Math.max(0.5, insetZMax - insetZMin);

            for (let gx = 0; gx < gridSteps; gx++) {
                const lx = insetXMin + (gx + 0.5) / gridSteps * spanX;
                for (let gz = 0; gz < gridSteps; gz++) {
                    const lz = insetZMin + (gz + 0.5) / gridSteps * spanZ;

                    // Find upward hits from below b[1] up to b[4]
                    const yHits = [];
                    for (let f = 0; f < floorTris.length; f++) {
                        const ft = floorTris[f];
                        if (lx < ft.minX - 0.05 || lx > ft.maxX + 0.05 || lz < ft.minZ - 0.05 || lz > ft.maxZ + 0.05) continue;
                        // Ray upward from b[1] - 1.0
                        const i0 = ft.i0, i1 = ft.i1, i2 = ft.i2;
                        const v0x = verts[i0], v0y = verts[i0 + 1], v0z = verts[i0 + 2];
                        const v1x = verts[i1], v1y = verts[i1 + 1], v1z = verts[i1 + 2];
                        const v2x = verts[i2], v2y = verts[i2 + 1], v2z = verts[i2 + 2];
                        // 2D barycentric in XZ
                        const denom = (v1z - v2z) * (v0x - v2x) + (v2x - v1x) * (v0z - v2z);
                        if (Math.abs(denom) < 1e-6) continue;
                        const w0 = ((v1z - v2z) * (lx - v2x) + (v2x - v1x) * (lz - v2z)) / denom;
                        const w1 = ((v2z - v0z) * (lx - v2x) + (v0x - v2x) * (lz - v2z)) / denom;
                        const w2 = 1.0 - w0 - w1;
                        if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) {
                            const hy = w0 * v0y + w1 * v1y + w2 * v2y;
                            if (hy < roofThresholdY) yHits.push(hy);
                        }
                    }

                    for (const fy of yHits) {
                        // Cast ray straight up from fy + 0.15m: must hit ceiling/upper floor >= 1.85m above
                        const upHit = raycastLocal(lx, fy + 0.15, lz, 0.0, 1.0, 0.0, 0.05, sizeY + 2.0);
                        if (upHit !== null && upHit >= 1.85) {
                            interiorSlots.push({ lx, ly: fy, lz, headroom: upHit });
                        }
                    }
                }
            }

            if (interiorSlots.length < 2) {
                return reject("no_covered_walkable_rooms");
            }

            // 3. Test 2 — Must have at least 1 real open doorway from outside to ground-floor interior!
            const groundFloorY = Math.min(...interiorSlots.map((s) => s.ly));
            const lowSlots = interiorSlots.filter((s) => Math.abs(s.ly - groundFloorY) <= 1.2);
            const testSlots = lowSlots.length > 0 ? lowSlots : interiorSlots;

            const outerR = Math.max(sizeX, sizeZ) * 0.72 + 1.5;
            const doorways = [];
            for (let a = 0; a < 12 && doorways.length < 3; a++) {
                const ang = (a / 12) * Math.PI * 2;
                const ox = (b[0] + b[3]) * 0.5 + Math.cos(ang) * outerR;
                const oz = (b[2] + b[5]) * 0.5 + Math.sin(ang) * outerR;
                const oy = groundFloorY + 1.05;

                for (let si = 0; si < Math.min(testSlots.length, 6); si++) {
                    const sl = testSlots[si];
                    const dx = sl.lx - ox, dy = (sl.ly + 1.05) - oy, dz = sl.lz - oz;
                    const dist = Math.hypot(dx, dy, dz);
                    if (dist < 0.5) continue;
                    const hitT = raycastLocal(ox, oy, oz, dx / dist, dy / dist, dz / dist, 0.05, dist - 0.15);
                    if (hitT === null) {
                        // Unobstructed path from outside into interior room! Compute doorway threshold point
                        const edgeFrac = Math.max(0.25, 1.0 - (outerR * 0.45) / dist);
                        doorways.push({
                            lx: ox + dx * edgeFrac,
                            ly: sl.ly,
                            lz: oz + dz * edgeFrac
                        });
                        break;
                    }
                }
            }

            if (doorways.length === 0) {
                return reject("sealed_no_doorways");
            }

            // Deduplicate up to 8 interior firing/cover positions spread across floors
            const selectedSlots = [];
            interiorSlots.sort((a, b2) => a.ly - b2.ly);
            for (const sl of interiorSlots) {
                if (selectedSlots.length >= 8) break;
                const tooClose = selectedSlots.some((ex) =>
                    Math.abs(ex.ly - sl.ly) < 1.5 && Math.hypot(ex.lx - sl.lx, ex.lz - sl.lz) < 1.8
                );
                if (!tooClose) selectedSlots.push(sl);
            }

            const res = {
                enterable: true,
                capacity: Math.max(4, Math.min(8, selectedSlots.length)),
                localSlots: selectedSlots,
                localDoorways: doorways,
                localBounds: b
            };
            this._templateCache.set(name, res);
            return res;
        }

        _localToWorld(obb, lx, ly, lz) {
            const rad = -(obb.yaw || 0) * Math.PI / 180;
            const cosR = Math.cos(rad), sinR = Math.sin(rad);
            const sx = obb.scaleX || 1.0;
            const sy = obb.scaleY || 1.0;
            const sz = obb.scaleZ || 1.0;
            const px = lx * sx;
            const pz = lz * sz;
            return {
                x: obb.x + (px * cosR - pz * sinR),
                y: (obb.y || 0) + ly * sy,
                z: obb.z + (px * sinR + pz * cosR)
            };
        }

        rebuildFromMap() {
            this.enterableBuildings = [];
            this._byId.clear();
            if (typeof buildingHeightmap === "undefined" || !buildingHeightmap || !buildingHeightmap.initialized || !buildingHeightmap.obbs) {
                return 0;
            }
            this._analyzedMapKey = buildingHeightmap._mapKey || "";
            const obbs = buildingHeightmap.obbs;
            let bid = 1;

            for (let i = 0; i < obbs.length; i++) {
                const obb = obbs[i];
                if (!obb || obb.hidden) continue;
                const info = this._analyzeTemplate(obb);
                if (!info || !info.enterable) continue;

                const slots = info.localSlots.map((sl) => this._localToWorld(obb, sl.lx, sl.ly, sl.lz));
                const doors = info.localDoorways.map((dl) => this._localToWorld(obb, dl.lx, dl.ly, dl.lz));
                const b = info.localBounds;
                const radius = Math.max(3.5, Math.hypot((b[3] - b[0]) * (obb.scaleX || 1), (b[5] - b[2]) * (obb.scaleZ || 1)) * 0.5);

                const rec = {
                    id: `BLDG_${bid++}`,
                    name: obb.name,
                    obb,
                    x: obb.x,
                    y: obb.y || 0,
                    z: obb.z,
                    radius,
                    topY: (obb.y || 0) + b[4] * (obb.scaleY || 1),
                    capacity: info.capacity,
                    slots,
                    doors,
                    occupants: [], // soldier ids
                    garrisonTeam: 0
                };
                this.enterableBuildings.push(rec);
                this._byId.set(rec.id, rec);
            }
            return this.enterableBuildings.length;
        }

        getBuildingById(id) {
            return this._byId.get(id) || null;
        }

        findEnterableNearPoint(wx, wz, maxRadius = 18.0) {
            let best = null;
            let bestD = Infinity;
            for (let i = 0; i < this.enterableBuildings.length; i++) {
                const b = this.enterableBuildings[i];
                const d = Math.hypot(wx - b.x, wz - b.z);
                if (d <= Math.max(b.radius * 0.85, maxRadius) && d < bestD) {
                    bestD = d;
                    best = b;
                }
            }
            return best;
        }
    }

    if (typeof window !== "undefined") {
        window.rtsBuildings = new RTSBuildingClassifier();
    }
})();
