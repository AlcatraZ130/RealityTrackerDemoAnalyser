/**
 * rts_pathing.js — Modern 2-Level Hybrid A* Pathfinding (Macro 256x256 + Micro 1.5m Urban/Door Grid)
 *
 * Uses REAL buildingHeightmap.obbs (rotated building/wall OBBs + tree trunks) and
 * buildingHeightmap.resolveSoldierWallCollision() so:
 * - Infantry navigates cleanly through gates, doorways, and around walls/fences (1.5m micro A*).
 * - Vehicles never cut through buildings/apartments, respect real vehicle size, weave between
 *   forest tree trunks, climb normal hills smoothly, and prefer roads on FAST [F] / RTB.
 */
(function () {
    "use strict";

    const BLOCKED = 255;

    const VEH_RADIUS_BY_CAT = {
        jeep: 1.9,
        jeep_armed: 2.0,
        logi: 2.5,
        trans_truck: 2.6,
        ifv: 2.8,
        tank: 3.3,
        boat: 2.8
    };

    class MinHeap {
        constructor() {
            this.nodes = [];
            this.fVals = [];
        }
        push(node, f) {
            const nodes = this.nodes, fVals = this.fVals;
            let i = nodes.length;
            nodes.push(node);
            fVals.push(f);
            while (i > 0) {
                const p = (i - 1) >> 1;
                if (fVals[p] <= f) break;
                nodes[i] = nodes[p];
                fVals[i] = fVals[p];
                i = p;
            }
            nodes[i] = node;
            fVals[i] = f;
        }
        pop() {
            const nodes = this.nodes, fVals = this.fVals;
            const n = nodes.length;
            if (n === 0) return -1;
            const top = nodes[0];
            const lastNode = nodes.pop();
            const lastF = fVals.pop();
            const len = n - 1;
            if (len > 0) {
                let i = 0;
                while (true) {
                    const l = (i << 1) + 1;
                    const r = l + 1;
                    let sm = i;
                    let smF = lastF;
                    if (l < len && fVals[l] < smF) { sm = l; smF = fVals[l]; }
                    if (r < len && fVals[r] < smF) { sm = r; smF = fVals[r]; }
                    if (sm === i) break;
                    nodes[i] = nodes[sm];
                    fVals[i] = fVals[sm];
                    i = sm;
                }
                nodes[i] = lastNode;
                fVals[i] = lastF;
            }
            return top;
        }
        get size() { return this.nodes.length; }
    }

    class RTSPathfinder {
        constructor() {
            this.res = 256;
            this.halfMap = 1024;
            this.cellSize = 8;
            const total = 256 * 256;
            this.vehTacCost = new Uint8Array(total);
            this.vehRoadCost = new Uint8Array(total);
            this.infCost = new Uint8Array(total);
            this.ready = false;

            // Spatial hash (32m buckets) for fast O(1) rotated OBB & tree trunk queries
            this._obsBucketSize = 32.0;
            this._treeBuckets = new Map();
            this._obbBuckets = new Map();
            this._allSolidObbs = [];

            // Reusable Macro A* scratch buffers
            this._gScore = new Float32Array(total);
            this._parent = new Int32Array(total);
            this._stamp = new Uint32Array(total);
            this._closed = new Uint32Array(total);
            this._curStamp = 1;

            // Reusable Micro A* scratch buffers (64x64 @ 1.5m = 96m x 96m urban/gate window)
            this._mRes = 64;
            this._mStep = 1.5;
            const mTotal = 64 * 64;
            this._mGrid = new Uint8Array(mTotal);
            this._mG = new Float32Array(mTotal);
            this._mParent = new Int32Array(mTotal);
            this._mSeen = new Uint32Array(mTotal);
            this._mClosed = new Uint32Array(mTotal);
            this._mStamp = 1;
        }

        getVehicleRadius(cat) {
            return VEH_RADIUS_BY_CAT[cat] || 2.6;
        }

        _worldToCell(wx, wz) {
            const u = (wx + this.halfMap) / (this.halfMap * 2);
            const v = (wz + this.halfMap) / (this.halfMap * 2);
            const gx = Math.max(0, Math.min(this.res - 1, Math.floor(u * this.res)));
            const gz = Math.max(0, Math.min(this.res - 1, Math.floor(v * this.res)));
            return [gx, gz];
        }

        _cellToWorld(gx, gz) {
            return {
                x: -this.halfMap + (gx + 0.5) * this.cellSize,
                z: -this.halfMap + (gz + 0.5) * this.cellSize
            };
        }

        _bucketKey(bx, bz) {
            return (bx + 512) * 1024 + (bz + 512);
        }

        _isPointInRotatedObb(wx, wz, o, pad) {
            const dx = wx - o.x;
            const dz = wz - o.z;
            const lx = dx * o.cos + dz * o.sin;
            const lz = -dx * o.sin + dz * o.cos;
            return (Math.abs(lx) <= (o.hw + pad) && Math.abs(lz) <= (o.hl + pad));
        }

        _isPointBlockedBySolidObb(wx, wz, pad) {
            const bSz = this._obsBucketSize;
            const bx0 = Math.floor((wx - pad - 2) / bSz);
            const bx1 = Math.floor((wx + pad + 2) / bSz);
            const bz0 = Math.floor((wz - pad - 2) / bSz);
            const bz1 = Math.floor((wz + pad + 2) / bSz);
            for (let bz = bz0; bz <= bz1; bz++) {
                for (let bx = bx0; bx <= bx1; bx++) {
                    const list = this._obbBuckets.get(this._bucketKey(bx, bz));
                    if (!list) continue;
                    for (let i = 0; i < list.length; i++) {
                        if (this._isPointInRotatedObb(wx, wz, list[i], pad)) return true;
                    }
                }
            }
            return false;
        }

        _hasNearbyObstacles(x0, z0, x1, z1, margin = 14) {
            const bSz = this._obsBucketSize;
            const minX = Math.min(x0, x1) - margin;
            const maxX = Math.max(x0, x1) + margin;
            const minZ = Math.min(z0, z1) - margin;
            const maxZ = Math.max(z0, z1) + margin;
            const bx0 = Math.floor(minX / bSz), bx1 = Math.floor(maxX / bSz);
            const bz0 = Math.floor(minZ / bSz), bz1 = Math.floor(maxZ / bSz);
            for (let bz = bz0; bz <= bz1; bz++) {
                for (let bx = bx0; bx <= bx1; bx++) {
                    const list = this._obbBuckets.get(this._bucketKey(bx, bz));
                    if (list && list.length > 0) return true;
                }
            }
            return false;
        }

        rebuildFromMap() {
            const worldSz = (typeof MapSize !== "undefined" && Number(MapSize) > 0)
                ? (Number(MapSize) * 1024)
                : ((typeof heightmap !== "undefined" && heightmap && heightmap.worldSize > 128)
                    ? heightmap.worldSize
                    : ((typeof WorldSize !== "undefined" && WorldSize > 128) ? WorldSize : 2048));
            this.halfMap = worldSz * 0.5;
            this.cellSize = worldSz / this.res;

            const res = this.res;
            const vehTac = this.vehTacCost;
            const vehRoad = this.vehRoadCost;
            const infCost = this.infCost;
            vehTac.fill(10);
            vehRoad.fill(10);
            infCost.fill(10);

            this._treeBuckets.clear();
            this._obbBuckets.clear();
            this._allSolidObbs = [];

            const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
            let waterY = -9999;
            if (typeof PR_WATER_DATABASE !== "undefined" && PR_WATER_DATABASE && typeof MapName !== "undefined" && MapName) {
                const wEntry = PR_WATER_DATABASE[String(MapName).toLowerCase()];
                if (wEntry && typeof wEntry.waterLevel === "number") waterY = wEntry.waterLevel;
            }

            // 1. Terrain slope & water (never block normal hills! Only sheer cliffs > 1.35 / deep water)
            if (hasHm) {
                const step = Math.max(4.0, this.cellSize * 0.5);
                for (let gz = 0; gz < res; gz++) {
                    const wz = -this.halfMap + (gz + 0.5) * this.cellSize;
                    const rowOff = gz * res;
                    for (let gx = 0; gx < res; gx++) {
                        const wx = -this.halfMap + (gx + 0.5) * this.cellSize;
                        const hC = heightmap.getHeightFromCoords(wx, wz);
                        const idx = rowOff + gx;

                        if (hC < waterY - 0.70) {
                            vehTac[idx] = BLOCKED;
                            vehRoad[idx] = BLOCKED;
                            infCost[idx] = BLOCKED;
                            continue;
                        } else if (hC < waterY - 0.15) {
                            vehTac[idx] = 22;
                            vehRoad[idx] = 22;
                            infCost[idx] = 16;
                            continue;
                        }

                        const hX = heightmap.getHeightFromCoords(wx + step, wz);
                        const hZ = heightmap.getHeightFromCoords(wx, wz + step);
                        const slope = Math.hypot(hX - hC, hZ - hC) / step;

                        if (slope > 1.35) {
                            vehTac[idx] = BLOCKED;
                            vehRoad[idx] = BLOCKED;
                            infCost[idx] = (slope > 1.85) ? BLOCKED : 36;
                        } else if (slope > 0.65) {
                            vehTac[idx] = 28;
                            vehRoad[idx] = 30;
                            infCost[idx] = 16;
                        } else if (slope > 0.35) {
                            vehTac[idx] = 16;
                            vehRoad[idx] = 18;
                            infCost[idx] = 12;
                        }
                    }
                }
            }

            // 2. Road network cost: strong preference in vehRoad (FAST / RTB), minimal in vehTac
            if (typeof ROADS_DB !== "undefined" && ROADS_DB && typeof MapName !== "undefined" && MapName) {
                const rEntry = ROADS_DB[String(MapName).toLowerCase()];
                const splines = rEntry && Array.isArray(rEntry.splines) ? rEntry.splines : (Array.isArray(rEntry) ? rEntry : null);
                if (splines) {
                    for (let si = 0; si < splines.length; si++) {
                        const sp = splines[si];
                        const pts = Array.isArray(sp) ? sp : (sp && Array.isArray(sp.pts) ? sp.pts : (sp && Array.isArray(sp.points) ? sp.points : null));
                        if (!pts || pts.length < 2) continue;
                        for (let pi = 0; pi < pts.length; pi++) {
                            const pt = pts[pi];
                            const rx = Array.isArray(pt) ? pt[0] : pt.x;
                            const rz = Array.isArray(pt) ? (pt.length >= 3 ? pt[2] : pt[1]) : pt.z;
                            if (!Number.isFinite(rx) || !Number.isFinite(rz)) continue;
                            const [gx, gz] = this._worldToCell(rx, rz);
                            const idx = gz * res + gx;
                            if (vehRoad[idx] < 60) vehRoad[idx] = 4;
                            if (vehTac[idx] < 60) vehTac[idx] = 9;
                            if (infCost[idx] < 60) infCost[idx] = 9;
                        }
                    }
                }
            }

            // 3. REAL structures, walls, fences & tree trunks from buildingHeightmap.obbs!
            if (typeof buildingHeightmap !== "undefined" && buildingHeightmap && buildingHeightmap.initialized && Array.isArray(buildingHeightmap.obbs)) {
                const obbs = buildingHeightmap.obbs;
                const bSz = this._obsBucketSize;
                for (let i = 0; i < obbs.length; i++) {
                    const ob = obbs[i];
                    if (!ob || ob.hidden || !Number.isFinite(ob.x) || !Number.isFinite(ob.z)) continue;
                    const nm = String(ob.name || "").toLowerCase();
                    if (nm.includes("bridge") || nm.includes("road") || nm.includes("runway") || nm.includes("helipad") || nm.includes("tarmac") || nm.includes("decal")) {
                        continue;
                    }

                    const hw = Math.max(0.25, ob.halfW || (ob.width ? ob.width * 0.5 : 1.0));
                    const hl = Math.max(0.25, ob.halfL || (ob.length ? ob.length * 0.5 : 1.0));

                    if (ob.isVegetation) {
                        // Skip low bushes/shrubs; index only real tree trunks for smooth forest weaving
                        if (nm.includes("bush") || nm.includes("shrub") || nm.includes("grass") || nm.includes("fern") || (ob.height && ob.height < 3.2)) {
                            continue;
                        }
                        const trunkR = Math.max(0.42, Math.min(0.95, Math.min(hw, hl) * 0.22));
                        const key = this._bucketKey(Math.floor(ob.x / bSz), Math.floor(ob.z / bSz));
                        let list = this._treeBuckets.get(key);
                        if (!list) { list = []; this._treeBuckets.set(key, list); }
                        list.push({ x: ob.x, z: ob.z, r: trunkR });
                        continue;
                    }

                    // Ignore tiny ground clutter (< 0.8m tall) or giant terrain shells (> 180m)
                    if ((ob.height != null && ob.height < 0.8) || hw > 90 || hl > 90) continue;

                    const radYaw = ((ob.yaw || 0) * Math.PI) / 180.0;
                    const cos = Math.cos(radYaw);
                    const sin = Math.sin(radYaw);
                    const extX = Math.abs(cos) * hw + Math.abs(sin) * hl;
                    const extZ = Math.abs(sin) * hw + Math.abs(cos) * hl;

                    const isThinWall = (Math.min(hw, hl) <= 1.25 && Math.max(hw, hl) >= 2.0) || nm.includes("wall") || nm.includes("fence") || nm.includes("gate") || nm.includes("hesco") || nm.includes("barrier");
                    const rec = {
                        x: ob.x, z: ob.z, hw, hl, cos, sin,
                        minX: ob.x - extX, maxX: ob.x + extX,
                        minZ: ob.z - extZ, maxZ: ob.z + extZ,
                        isThinWall,
                        hasMesh3d: !!ob.mesh3d
                    };
                    this._allSolidObbs.push(rec);

                    const bx0 = Math.floor((rec.minX - 2) / bSz), bx1 = Math.floor((rec.maxX + 2) / bSz);
                    const bz0 = Math.floor((rec.minZ - 2) / bSz), bz1 = Math.floor((rec.maxZ + 2) / bSz);
                    for (let bz = bz0; bz <= bz1; bz++) {
                        for (let bx = bx0; bx <= bx1; bx++) {
                            const key = this._bucketKey(bx, bz);
                            let list = this._obbBuckets.get(key);
                            if (!list) { list = []; this._obbBuckets.set(key, list); }
                            list.push(rec);
                        }
                    }

                    // Rasterize rotated OBB footprint into Macro 256x256 navgrid!
                    // For thick buildings (apartments, warehouses, hangars), block Macro cells cleanly.
                    // Thin walls/fences with gates are handled with 1.5m precision in Micro A* (so gates stay open!).
                    const padMacro = isThinWall ? 0.4 : 1.5;
                    const [gx0, gz0] = this._worldToCell(rec.minX - padMacro, rec.minZ - padMacro);
                    const [gx1, gz1] = this._worldToCell(rec.maxX + padMacro, rec.maxZ + padMacro);
                    for (let gz = gz0; gz <= gz1; gz++) {
                        const wz = -this.halfMap + (gz + 0.5) * this.cellSize;
                        const rowOff = gz * res;
                        for (let gx = gx0; gx <= gx1; gx++) {
                            const wx = -this.halfMap + (gx + 0.5) * this.cellSize;
                            if (this._isPointInRotatedObb(wx, wz, rec, padMacro)) {
                                const idx = rowOff + gx;
                                if (!isThinWall) {
                                    vehTac[idx] = BLOCKED;
                                    vehRoad[idx] = BLOCKED;
                                    infCost[idx] = BLOCKED;
                                } else {
                                    // Thin wall: high cost in macro so macro routes around long fences, micro A* finds gates!
                                    if (vehTac[idx] < 120) vehTac[idx] = 120;
                                    if (vehRoad[idx] < 120) vehRoad[idx] = 120;
                                    if (infCost[idx] < 90) infCost[idx] = 90;
                                }
                            }
                        }
                    }
                }
            }

            this.ready = true;
        }

        /**
         * Level 2 Micro A* (1.5m cells, 96m x 96m local window) using REAL 3D wall/gate collision!
         * Finds actual doorways/gates through fences and routes cleanly around buildings.
         */
        findMicroPath(sx, sz, tx, tz, isInfantry, vehRadius = 2.6) {
            const dist = Math.hypot(tx - sx, tz - sz);
            if (dist < 2.0 || dist > 135.0) return null;

            const mRes = this._mRes;
            const step = this._mStep;
            const halfSpan = (mRes * step) * 0.5;
            const cx = (sx + tx) * 0.5;
            const cz = (sz + tz) * 0.5;
            const originX = cx - halfSpan;
            const originZ = cz - halfSpan;

            const toM = (wx, wz) => [
                Math.max(0, Math.min(mRes - 1, Math.floor((wx - originX) / step))),
                Math.max(0, Math.min(mRes - 1, Math.floor((wz - originZ) / step)))
            ];
            const toW = (gx, gz) => ({
                x: originX + (gx + 0.5) * step,
                z: originZ + (gz + 0.5) * step
            });

            const [sx0, sz0] = toM(sx, sz);
            const [tx0, tz0] = toM(tx, tz);
            if (sx0 === tx0 && sz0 === tz0) return [{ x: tx, z: tz }];

            // Collect only the OBBs overlapping this 96m x 96m micro window
            const localObbs = [];
            const seenObb = new Set();
            const bSz = this._obsBucketSize;
            const bx0 = Math.floor((originX - 4) / bSz), bx1 = Math.floor((originX + mRes * step + 4) / bSz);
            const bz0 = Math.floor((originZ - 4) / bSz), bz1 = Math.floor((originZ + mRes * step + 4) / bSz);
            for (let bz = bz0; bz <= bz1; bz++) {
                for (let bx = bx0; bx <= bx1; bx++) {
                    const list = this._obbBuckets.get(this._bucketKey(bx, bz));
                    if (!list) continue;
                    for (let i = 0; i < list.length; i++) {
                        if (!seenObb.has(list[i])) {
                            seenObb.add(list[i]);
                            localObbs.push(list[i]);
                        }
                    }
                }
            }
            if (localObbs.length === 0) return null; // Open field, no micro-obstacles!

            const mGrid = this._mGrid;
            mGrid.fill(10);

            const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
            const hasWallCol = (isInfantry && typeof buildingHeightmap !== "undefined" && buildingHeightmap && buildingHeightmap.initialized && typeof buildingHeightmap.resolveSoldierWallCollision === "function");
            const pad = isInfantry ? 0.55 : Math.max(1.6, vehRadius * 0.88);

            // Rasterize micro obstacles ONLY in cells touching any local OBB AABB (super fast: ~0.4ms!)
            for (let oi = 0; oi < localObbs.length; oi++) {
                const o = localObbs[oi];
                const g0x = Math.max(0, Math.floor((o.minX - pad - originX) / step));
                const g1x = Math.min(mRes - 1, Math.ceil((o.maxX + pad - originX) / step));
                const g0z = Math.max(0, Math.floor((o.minZ - pad - originZ) / step));
                const g1z = Math.min(mRes - 1, Math.ceil((o.maxZ + pad - originZ) / step));
                for (let gz = g0z; gz <= g1z; gz++) {
                    const wz = originZ + (gz + 0.5) * step;
                    const rowOff = gz * mRes;
                    for (let gx = g0x; gx <= g1x; gx++) {
                        const idx = rowOff + gx;
                        if (mGrid[idx] === BLOCKED) continue;
                        const wx = originX + (gx + 0.5) * step;
                        if (!this._isPointInRotatedObb(wx, wz, o, pad)) continue;

                        if (hasWallCol && o.hasMesh3d) {
                            // Exact 3D mesh check for infantry: gates/doorways stay OPEN, solid walls BLOCKED!
                            const gy = hasHm ? heightmap.getHeightFromCoords(wx, wz) : 0;
                            const wr = buildingHeightmap.resolveSoldierWallCollision(wx, gy, wz, "stand", 0, 0.72);
                            if (Math.hypot(wr.x - wx, wr.z - wz) > 0.14) {
                                mGrid[idx] = BLOCKED;
                            }
                        } else {
                            mGrid[idx] = BLOCKED;
                        }
                    }
                }
            }

            // Ensure start/goal cells are open if unit is standing right beside a wall
            const openNear = (gx, gz) => {
                if (mGrid[gz * mRes + gx] < BLOCKED) return [gx, gz];
                for (let rad = 1; rad <= 4; rad++) {
                    for (let dz = -rad; dz <= rad; dz++) {
                        for (let dx = -rad; dx <= rad; dx++) {
                            if (Math.abs(dx) !== rad && Math.abs(dz) !== rad) continue;
                            const nx = gx + dx, nz = gz + dz;
                            if (nx >= 0 && nx < mRes && nz >= 0 && nz < mRes && mGrid[nz * mRes + nx] < BLOCKED) return [nx, nz];
                        }
                    }
                }
                return [gx, gz];
            };
            const [sMx, sMz] = openNear(sx0, sz0);
            const [tMx, tMz] = openNear(tx0, tz0);

            this._mStamp++;
            if (this._mStamp >= 0x7fffffff) {
                this._mSeen.fill(0);
                this._mClosed.fill(0);
                this._mStamp = 1;
            }
            const stamp = this._mStamp;
            const gScore = this._mG;
            const parent = this._mParent;
            const seen = this._mSeen;
            const closed = this._mClosed;

            const startIdx = sMz * mRes + sMx;
            const goalIdx = tMz * mRes + tMx;
            const heap = new MinHeap();
            seen[startIdx] = stamp;
            gScore[startIdx] = 0;
            parent[startIdx] = -1;
            heap.push(startIdx, Math.hypot(tMx - sMx, tMz - sMz) * 10.0);

            const dirs = [
                [1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0],
                [1, 1, 1.4142], [-1, 1, 1.4142], [1, -1, 1.4142], [-1, -1, 1.4142]
            ];

            let bestIdx = startIdx;
            let bestH = Math.hypot(tMx - sMx, tMz - sMz);
            let exp = 0;
            while (heap.size > 0 && exp < 2600) {
                const cur = heap.pop();
                if (closed[cur] === stamp) continue;
                closed[cur] = stamp;
                exp++;
                if (cur === goalIdx) { bestIdx = goalIdx; break; }

                const gx = cur % mRes;
                const gz = (cur / mRes) | 0;
                const hNow = Math.hypot(tMx - gx, tMz - gz);
                if (hNow < bestH) { bestH = hNow; bestIdx = cur; }

                const curG = gScore[cur];
                for (let di = 0; di < 8; di++) {
                    const nx = gx + dirs[di][0];
                    const nz = gz + dirs[di][1];
                    if (nx < 0 || nx >= mRes || nz < 0 || nz >= mRes) continue;
                    const nIdx = nz * mRes + nx;
                    if (closed[nIdx] === stamp || mGrid[nIdx] >= BLOCKED) continue;
                    if (di >= 4 && (mGrid[gz * mRes + nx] >= BLOCKED || mGrid[nz * mRes + gx] >= BLOCKED)) continue;

                    const tentG = curG + mGrid[nIdx] * dirs[di][2];
                    if (seen[nIdx] !== stamp || tentG < gScore[nIdx]) {
                        seen[nIdx] = stamp;
                        gScore[nIdx] = tentG;
                        parent[nIdx] = cur;
                        heap.push(nIdx, tentG + Math.hypot(tMx - nx, tMz - nz) * 10.0);
                    }
                }
            }

            const cells = [];
            let trace = bestIdx;
            while (trace !== -1 && trace !== startIdx) {
                cells.push([trace % mRes, (trace / mRes) | 0]);
                trace = parent[trace];
            }
            cells.reverse();
            if (cells.length === 0) return null;

            // String-pull smoothing on 1.5m micro grid (keeps crisp turns through gates & around corners!)
            const lineOk = (ax, az, bx, bz) => {
                const stp = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) * 2.0));
                for (let k = 1; k < stp; k++) {
                    const t = k / stp;
                    const gx = Math.floor(ax + (bx - ax) * t);
                    const gz = Math.floor(az + (bz - az) * t);
                    if (gx < 0 || gx >= mRes || gz < 0 || gz >= mRes || mGrid[gz * mRes + gx] >= BLOCKED) return false;
                }
                return true;
            };

            const out = [];
            let ax = sMx + 0.5, az = sMz + 0.5;
            let i = 0;
            while (i < cells.length) {
                let furthest = i;
                for (let j = Math.min(cells.length - 1, i + 16); j > i; j--) {
                    if (lineOk(ax, az, cells[j][0] + 0.5, cells[j][1] + 0.5)) {
                        furthest = j;
                        break;
                    }
                }
                out.push(toW(cells[furthest][0], cells[furthest][1]));
                ax = cells[furthest][0] + 0.5;
                az = cells[furthest][1] + 0.5;
                i = furthest + 1;
            }
            if (bestIdx === goalIdx && out.length > 0) {
                out[out.length - 1] = { x: tx, z: tz };
            }
            return out;
        }

        /**
         * Size-aware local steering & hard non-clipping collision for ground vehicles
         * against real tree trunks and rotated building OBBs.
         */
        steerAndResolveVehicle(x, z, desiredDx, desiredDz, stepDist, vehRadius) {
            if (!this.ready) return { x: x + desiredDx * stepDist, z: z + desiredDz * stepDist, dirX: desiredDx, dirZ: desiredDz };

            const bSz = this._obsBucketSize;
            const bx0 = Math.floor((x - vehRadius - 8) / bSz);
            const bx1 = Math.floor((x + vehRadius + 8) / bSz);
            const bz0 = Math.floor((z - vehRadius - 8) / bSz);
            const bz1 = Math.floor((z + vehRadius + 8) / bSz);

            let steerX = desiredDx;
            let steerZ = desiredDz;
            const lookAhead = vehRadius + 4.8;

            // 1. Soft steering around nearby tree trunks (smooth forest weaving!)
            for (let bz = bz0; bz <= bz1; bz++) {
                for (let bx = bx0; bx <= bx1; bx++) {
                    const trees = this._treeBuckets.get(this._bucketKey(bx, bz));
                    if (!trees) continue;
                    for (let i = 0; i < trees.length; i++) {
                        const t = trees[i];
                        const ox = x - t.x, oz = z - t.z;
                        const checkR = vehRadius + t.r + 4.2;
                        const dSq = ox * ox + oz * oz;
                        if (dSq >= checkR * checkR || dSq < 1e-4) continue;
                        const d = Math.sqrt(dSq);
                        const weight = Math.pow(1.0 - (d / checkR), 1.6) * 2.2;
                        steerX += (ox / d) * weight;
                        steerZ += (oz / d) * weight;
                    }
                }
            }

            // 2. Soft steering around rotated solid building OBBs
            for (let bz = bz0; bz <= bz1; bz++) {
                for (let bx = bx0; bx <= bx1; bx++) {
                    const obbs = this._obbBuckets.get(this._bucketKey(bx, bz));
                    if (!obbs) continue;
                    for (let i = 0; i < obbs.length; i++) {
                        const o = obbs[i];
                        const dx = x - o.x, dz = z - o.z;
                        const lx = dx * o.cos + dz * o.sin;
                        const lz = -dx * o.sin + dz * o.cos;
                        const clx = Math.max(-o.hw, Math.min(o.hw, lx));
                        const clz = Math.max(-o.hl, Math.min(o.hl, lz));
                        const dlx = lx - clx, dlz = lz - clz;
                        const dSq = dlx * dlx + dlz * dlz;
                        if (dSq >= lookAhead * lookAhead || dSq < 1e-4) continue;
                        const d = Math.sqrt(dSq);
                        const wxRep = (dlx * o.cos - dlz * o.sin) / d;
                        const wzRep = (dlx * o.sin + dlz * o.cos) / d;
                        const weight = Math.pow(1.0 - (d / lookAhead), 1.5) * 3.5;
                        steerX += wxRep * weight;
                        steerZ += wzRep * weight;
                    }
                }
            }

            const sLen = Math.hypot(steerX, steerZ);
            if (sLen > 1e-4) { steerX /= sLen; steerZ /= sLen; }
            else { steerX = desiredDx; steerZ = desiredDz; }

            let nx = x + steerX * stepDist;
            let nz = z + steerZ * stepDist;

            // 3. Hard non-clipping push-out against tree trunks & rotated building OBBs
            for (let bz = bz0; bz <= bz1; bz++) {
                for (let bx = bx0; bx <= bx1; bx++) {
                    const key = this._bucketKey(bx, bz);
                    const trees = this._treeBuckets.get(key);
                    if (trees) {
                        for (let i = 0; i < trees.length; i++) {
                            const t = trees[i];
                            const minR = vehRadius + t.r;
                            const ox = nx - t.x, oz = nz - t.z;
                            const dSq = ox * ox + oz * oz;
                            if (dSq < minR * minR && dSq > 1e-6) {
                                const d = Math.sqrt(dSq);
                                const push = minR - d;
                                nx += (ox / d) * push;
                                nz += (oz / d) * push;
                            }
                        }
                    }
                    const obbs = this._obbBuckets.get(key);
                    if (obbs) {
                        for (let i = 0; i < obbs.length; i++) {
                            const o = obbs[i];
                            const dx = nx - o.x, dz = nz - o.z;
                            const lx = dx * o.cos + dz * o.sin;
                            const lz = -dx * o.sin + dz * o.cos;
                            const clx = Math.max(-o.hw, Math.min(o.hw, lx));
                            const clz = Math.max(-o.hl, Math.min(o.hl, lz));
                            const dlx = lx - clx, dlz = lz - clz;
                            const dSq = dlx * dlx + dlz * dlz;
                            if (dSq < vehRadius * vehRadius) {
                                if (dSq > 1e-6) {
                                    const d = Math.sqrt(dSq);
                                    const push = vehRadius - d;
                                    nx += ((dlx * o.cos - dlz * o.sin) / d) * push;
                                    nz += ((dlx * o.sin + dlz * o.cos) / d) * push;
                                } else {
                                    const dX = o.hw - Math.abs(lx);
                                    const dZ = o.hl - Math.abs(lz);
                                    let plx = 0, plz = 0;
                                    if (dX < dZ) plx = (lx >= 0 ? 1 : -1) * (dX + vehRadius);
                                    else plz = (lz >= 0 ? 1 : -1) * (dZ + vehRadius);
                                    nx += (plx * o.cos - plz * o.sin);
                                    nz += (plx * o.sin + plz * o.cos);
                                }
                            }
                        }
                    }
                }
            }

            return { x: nx, z: nz, dirX: steerX, dirZ: steerZ };
        }

        _findNearestOpenCell(gx, gz, grid) {
            const res = this.res;
            if (grid[gz * res + gx] < BLOCKED) return [gx, gz];
            for (let rad = 1; rad <= 8; rad++) {
                for (let dz = -rad; dz <= rad; dz++) {
                    for (let dx = -rad; dx <= rad; dx++) {
                        if (Math.abs(dx) !== rad && Math.abs(dz) !== rad) continue;
                        const nx = gx + dx, nz = gz + dz;
                        if (nx >= 0 && nx < res && nz >= 0 && nz < res && grid[nz * res + nx] < BLOCKED) {
                            return [nx, nz];
                        }
                    }
                }
            }
            return [gx, gz];
        }

        _lineClear(x0, z0, x1, z1, grid) {
            const res = this.res;
            const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 1.5));
            for (let i = 1; i < steps; i++) {
                const t = i / steps;
                const gx = Math.floor(x0 + (x1 - x0) * t);
                const gz = Math.floor(z0 + (z1 - z0) * t);
                if (gx < 0 || gx >= res || gz < 0 || gz >= res) return false;
                if (grid[gz * res + gx] >= 65) return false;
            }
            return true;
        }

        /**
         * Hybrid 2-level pathfinder:
         * - Short/medium urban paths (< 130m near structures) use 1.5m Micro A* (sees gates/doors/walls!).
         * - Long paths use 256x256 Macro A* + optional Micro A* refinement around start/end structures.
         */
        findPath(sx, sz, tx, tz, mode = "vehicle_tactical", vehRadius = 2.6) {
            if (!this.ready) this.rebuildFromMap();
            const isInf = (mode === "infantry");
            const directDist = Math.hypot(tx - sx, tz - sz);

            // Level 2 Micro A* directly for short/medium urban moves near structures/walls/gates!
            if (directDist <= 128.0 && this._hasNearbyObstacles(sx, sz, tx, tz, 14)) {
                const micro = this.findMicroPath(sx, sz, tx, tz, isInf, vehRadius);
                if (micro && micro.length > 0) return micro;
            }

            if (directDist < this.cellSize * 1.3 && !this._hasNearbyObstacles(sx, sz, tx, tz, 6)) {
                return [{ x: tx, z: tz }];
            }

            const grid = isInf
                ? this.infCost
                : ((mode === "vehicle_road") ? this.vehRoadCost : this.vehTacCost);
            const heurWeight = (mode === "vehicle_road") ? 4.0 : 9.0;
            const res = this.res;
            let [sx0, sz0] = this._worldToCell(sx, sz);
            let [tx0, tz0] = this._worldToCell(tx, tz);
            [sx0, sz0] = this._findNearestOpenCell(sx0, sz0, grid);
            [tx0, tz0] = this._findNearestOpenCell(tx0, tz0, grid);

            if (mode !== "vehicle_road" && directDist < 420 && this._lineClear(sx0 + 0.5, sz0 + 0.5, tx0 + 0.5, tz0 + 0.5, grid)) {
                return [{ x: tx, z: tz }];
            }

            this._curStamp++;
            if (this._curStamp >= 0x7fffffff) {
                this._stamp.fill(0);
                this._closed.fill(0);
                this._curStamp = 1;
            }
            const stamp = this._curStamp;
            const gScore = this._gScore;
            const parent = this._parent;
            const seen = this._stamp;
            const closed = this._closed;

            const startIdx = sz0 * res + sx0;
            const goalIdx = tz0 * res + tx0;
            const heap = new MinHeap();
            seen[startIdx] = stamp;
            gScore[startIdx] = 0;
            parent[startIdx] = -1;
            heap.push(startIdx, Math.hypot(tx0 - sx0, tz0 - sz0) * heurWeight);

            const dirs = [
                [1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0],
                [1, 1, 1.4142], [-1, 1, 1.4142], [1, -1, 1.4142], [-1, -1, 1.4142]
            ];

            let bestIdx = startIdx;
            let bestH = Math.hypot(tx0 - sx0, tz0 - sz0);
            let expansions = 0;
            const maxExpansions = 4800;

            while (heap.size > 0 && expansions < maxExpansions) {
                const cur = heap.pop();
                if (closed[cur] === stamp) continue;
                closed[cur] = stamp;
                expansions++;

                if (cur === goalIdx) { bestIdx = goalIdx; break; }

                const cx = cur % res;
                const cz = (cur / res) | 0;
                const hNow = Math.hypot(tx0 - cx, tz0 - cz);
                if (hNow < bestH) { bestH = hNow; bestIdx = cur; }

                const curG = gScore[cur];
                for (let di = 0; di < 8; di++) {
                    const nx = cx + dirs[di][0];
                    const nz = cz + dirs[di][1];
                    if (nx < 0 || nx >= res || nz < 0 || nz >= res) continue;
                    const nIdx = nz * res + nx;
                    if (closed[nIdx] === stamp) continue;
                    const cellC = grid[nIdx];
                    if (cellC >= BLOCKED) continue;
                    if (di >= 4 && (grid[cz * res + nx] >= BLOCKED || grid[nz * res + cx] >= BLOCKED)) continue;

                    const tentG = curG + cellC * dirs[di][2];
                    if (seen[nIdx] !== stamp || tentG < gScore[nIdx]) {
                        seen[nIdx] = stamp;
                        gScore[nIdx] = tentG;
                        parent[nIdx] = cur;
                        heap.push(nIdx, tentG + Math.hypot(tx0 - nx, tz0 - nz) * heurWeight);
                    }
                }
            }

            const cells = [];
            let trace = bestIdx;
            while (trace !== -1 && trace !== startIdx) {
                cells.push([trace % res, (trace / res) | 0]);
                trace = parent[trace];
            }
            cells.reverse();

            if (cells.length === 0) return [{ x: tx, z: tz }];

            const smoothed = [];
            const maxPull = (mode === "vehicle_road") ? 5 : 14;
            let anchorX = sx0 + 0.5, anchorZ = sz0 + 0.5;
            let i = 0;
            while (i < cells.length) {
                let furthest = i;
                for (let j = Math.min(cells.length - 1, i + maxPull); j > i; j--) {
                    if (this._lineClear(anchorX, anchorZ, cells[j][0] + 0.5, cells[j][1] + 0.5, grid)) {
                        furthest = j;
                        break;
                    }
                }
                smoothed.push(this._cellToWorld(cells[furthest][0], cells[furthest][1]));
                anchorX = cells[furthest][0] + 0.5;
                anchorZ = cells[furthest][1] + 0.5;
                i = furthest + 1;
            }

            if (bestIdx === goalIdx && smoothed.length > 0) {
                smoothed[smoothed.length - 1] = { x: tx, z: tz };
            }

            // Refine first leg with 1.5m Micro A* if starting inside/beside a compound/building!
            if (smoothed.length > 0 && this._hasNearbyObstacles(sx, sz, smoothed[0].x, smoothed[0].z, 10)) {
                const firstDist = Math.hypot(smoothed[0].x - sx, smoothed[0].z - sz);
                if (firstDist > 3 && firstDist <= 120) {
                    const microStart = this.findMicroPath(sx, sz, smoothed[0].x, smoothed[0].z, isInf, vehRadius);
                    if (microStart && microStart.length > 0) {
                        return microStart.concat(smoothed.slice(1));
                    }
                }
            }
            return smoothed;
        }
    }

    if (typeof window !== "undefined") {
        window.rtsPathing = new RTSPathfinder();
    }
})();
