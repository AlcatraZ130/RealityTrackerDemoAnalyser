// =============================================================================
// Project Reality 3P Skeletal Soldier Animator & BF2 13-Particle Verlet Ragdoll
// =============================================================================
// Drives all 80 bones of `3p_setup.ske` in real time from `soldiers_anim_3p.bin`:
//   1. Layered 8-way distance-locked locomotion + stance cross-fading + actions
//      (sprint, walk, run, strafe, crouch walk, prone crawl, swim, climb, parachute,
//       vehicle crew seats, predictive grenade throw / shovel dig / heal / epipen / revive).
//   2. Authentic BF2 13-Particle Verlet Ragdoll solver (`ragdollinit.con` +
//      `ragdollconstraints.inc`) seeded from the exact animated bone positions &
//      velocities at the instant of death, pre-solved & cached for deterministic
//      timeline scrubbing and 0.000 ms settled-corpse CPU cost.
//   3. Packs active soldiers' 80 WebGL bone matrices into a single `240 x 256`
//      `RGBA32F` GPU Bone Palette Texture (`1` `texSubImage2D` upload per frame).

(function () {
    "use strict";

    const MAX_SKINNED_SLOTS = 256; // Covers 100 live players + vehicle crews + corpses per frame
    const BONE_COUNT = 80;
    const TEXELS_PER_SOLDIER = BONE_COUNT * 3; // 240 RGBA32F texels per row
    const FLOATS_PER_ROW = TEXELS_PER_SOLDIER * 4; // 960 floats per soldier

    // Deterministic avalanche PRNG [0, 1)
    function hashFloat(seed, salt) {
        let h = ((seed | 0) ^ Math.imul((salt + 1) | 0, 0x9e3779b1)) >>> 0;
        h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
        h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296.0;
    }

    // Normalized quaternion NLERP with shortest-arc hemisphere check
    function quatNlerp(out, oOff, a, aOff, b, bOff, t) {
        const ax = a[aOff], ay = a[aOff + 1], az = a[aOff + 2], aw = a[aOff + 3];
        let bx = b[bOff], by = b[bOff + 1], bz = b[bOff + 2], bw = b[bOff + 3];
        if (ax * bx + ay * by + az * bz + aw * bw < 0.0) {
            bx = -bx; by = -by; bz = -bz; bw = -bw;
        }
        const it = 1.0 - t;
        let rx = ax * it + bx * t;
        let ry = ay * it + by * t;
        let rz = az * it + bz * t;
        let rw = aw * it + bw * t;
        const len = Math.hypot(rx, ry, rz, rw);
        if (len > 1e-8) {
            const inv = 1.0 / len;
            out[oOff] = rx * inv;
            out[oOff + 1] = ry * inv;
            out[oOff + 2] = rz * inv;
            out[oOff + 3] = rw * inv;
        } else {
            out[oOff] = 0; out[oOff + 1] = 0; out[oOff + 2] = 0; out[oOff + 3] = 1;
        }
    }

    // Write row-vector 4x4 matrix from quaternion + translation into flat Float32Array (stride 16)
    function writeQuatPosMat(mats, mOff, qx, qy, qz, qw, px, py, pz) {
        const xx = qx * qx, yy = qy * qy, zz = qz * qz;
        const xy = qx * qy, xz = qx * qz, yz = qy * qz;
        const wx = qw * qx, wy = qw * qy, wz = qw * qz;
        mats[mOff + 0]  = 1.0 - 2.0 * (yy + zz);
        mats[mOff + 1]  = 2.0 * (xy + wz);
        mats[mOff + 2]  = 2.0 * (xz - wy);
        mats[mOff + 3]  = 0.0;
        mats[mOff + 4]  = 2.0 * (xy - wz);
        mats[mOff + 5]  = 1.0 - 2.0 * (xx + zz);
        mats[mOff + 6]  = 2.0 * (yz + wx);
        mats[mOff + 7]  = 0.0;
        mats[mOff + 8]  = 2.0 * (xz + wy);
        mats[mOff + 9]  = 2.0 * (yz - wx);
        mats[mOff + 10] = 1.0 - 2.0 * (xx + yy);
        mats[mOff + 11] = 0.0;
        mats[mOff + 12] = px;
        mats[mOff + 13] = py;
        mats[mOff + 14] = pz;
        mats[mOff + 15] = 1.0;
    }

    // Row-vector 4x3 affine multiply: out[oOff] = A[aOff] * B[bOff]
    function mulMat4Affine(out, oOff, A, aOff, B, bOff) {
        const a00 = A[aOff],     a01 = A[aOff + 1], a02 = A[aOff + 2];
        const a10 = A[aOff + 4], a11 = A[aOff + 5], a12 = A[aOff + 6];
        const a20 = A[aOff + 8], a21 = A[aOff + 9], a22 = A[aOff + 10];
        const a30 = A[aOff + 12], a31 = A[aOff + 13], a32 = A[aOff + 14];

        const b00 = B[bOff],     b01 = B[bOff + 1], b02 = B[bOff + 2];
        const b10 = B[bOff + 4], b11 = B[bOff + 5], b12 = B[bOff + 6];
        const b20 = B[bOff + 8], b21 = B[bOff + 9], b22 = B[bOff + 10];
        const b30 = B[bOff + 12], b31 = B[bOff + 13], b32 = B[bOff + 14];

        out[oOff + 0]  = a00 * b00 + a01 * b10 + a02 * b20;
        out[oOff + 1]  = a00 * b01 + a01 * b11 + a02 * b21;
        out[oOff + 2]  = a00 * b02 + a01 * b12 + a02 * b22;
        out[oOff + 3]  = 0.0;

        out[oOff + 4]  = a10 * b00 + a11 * b10 + a12 * b20;
        out[oOff + 5]  = a10 * b01 + a11 * b11 + a12 * b21;
        out[oOff + 6]  = a10 * b02 + a11 * b12 + a12 * b22;
        out[oOff + 7]  = 0.0;

        out[oOff + 8]  = a20 * b00 + a21 * b10 + a22 * b20;
        out[oOff + 9]  = a20 * b01 + a21 * b11 + a22 * b21;
        out[oOff + 10] = a20 * b02 + a21 * b12 + a22 * b22;
        out[oOff + 11] = 0.0;

        out[oOff + 12] = a30 * b00 + a31 * b10 + a32 * b20 + b30;
        out[oOff + 13] = a30 * b01 + a31 * b11 + a32 * b21 + b31;
        out[oOff + 14] = a30 * b02 + a31 * b12 + a32 * b22 + b32;
        out[oOff + 15] = 1.0;
    }

    // Apply shortest-arc 3D rotation (from unit vector u0 to unit vector u1) to 3D vector v
    function rotateVecByShortestArc(vx, vy, vz, u0x, u0y, u0z, u1x, u1y, u1z, out, oOff) {
        const dot = u0x * u1x + u0y * u1y + u0z * u1z;
        if (dot > 0.99995) {
            out[oOff] = vx; out[oOff + 1] = vy; out[oOff + 2] = vz;
            return;
        }
        let qx, qy, qz, qw;
        if (dot < -0.99995) {
            // 180-deg flip around an orthogonal axis
            if (Math.abs(u0x) < 0.9) {
                qx = 0.0; qy = -u0z; qz = u0y;
            } else {
                qx = -u0z; qy = 0.0; qz = u0x;
            }
            const il = 1.0 / (Math.hypot(qx, qy, qz) || 1.0);
            qx *= il; qy *= il; qz *= il; qw = 0.0;
        } else {
            // Standard quaternion from unit vectors (q = [u0 x u1, 1 + dot]), row-vector convention
            qx = u0y * u1z - u0z * u1y;
            qy = u0z * u1x - u0x * u1z;
            qz = u0x * u1y - u0y * u1x;
            qw = 1.0 + dot;
            const il = 1.0 / Math.hypot(qx, qy, qz, qw);
            qx *= il; qy *= il; qz *= il; qw *= il;
        }
        // Rotate v by quaternion q: v' = v + 2 * q.xyz x (q.xyz x v + qw * v)
        const tx = 2.0 * (qy * vz - qz * vy);
        const ty = 2.0 * (qz * vx - qx * vz);
        const tz = 2.0 * (qx * vy - qy * vx);
        out[oOff]     = vx + qw * tx + (qy * tz - qz * ty);
        out[oOff + 1] = vy + qw * ty + (qz * tx - qx * tz);
        out[oOff + 2] = vz + qw * tz + (qx * ty - qy * tx);
    }

    class SoldierAnimator {
        constructor() {
            this.ready = false;
            this.loading = false;
            this.failed = false;

            this.numBones = BONE_COUNT;
            this.mesh1Bone = 64;
            this.groundY = { stand: 0.0041, crouch: -0.0062, prone: -0.0359, sit: 1.0 };

            this.boneNames = [];
            this.boneParents = new Int16Array(BONE_COUNT);
            this.restPos = new Float32Array(BONE_COUNT * 3);
            this.restRot = new Float32Array(BONE_COUNT * 4);
            this.restLocalMats = new Float32Array(BONE_COUNT * 16);
            this.weaponMeshBoneMask = new Uint8Array(BONE_COUNT);
            this.headBoneMask = new Uint8Array(BONE_COUNT);
            this.clips = {};
            this.ragdollSpec = null;

            // Scratch buffers for zero-allocation per-frame evaluation
            this._locPos = new Float32Array(BONE_COUNT * 3);
            this._locRot = new Float32Array(BONE_COUNT * 4);
            this._tmpPosA = new Float32Array(3);
            this._tmpPosB = new Float32Array(3);
            this._tmpRotA = new Float32Array(4);
            this._tmpRotB = new Float32Array(4);
            this._evalPosA = new Float32Array(3);
            this._evalPosB = new Float32Array(3);
            this._evalRotA = new Float32Array(4);
            this._evalRotB = new Float32Array(4);
            this._localMats = new Float32Array(BONE_COUNT * 16);
            this._worldMats = new Float32Array(BONE_COUNT * 16);
            this._ragInitWorld = new Float32Array(BONE_COUNT * 16);
            this._ragWorkWorld = new Float32Array(BONE_COUNT * 16);
            this._tmpVec3 = new Float32Array(3);

            // GPU Bone Palette Texture (`240 x 256` RGBA32F)
            this.boneTex = null;
            this.paletteData = new Float32Array(MAX_SKINNED_SLOTS * FLOATS_PER_ROW);
            this.activeSlotCount = 0;
            this._frameWeaponMat = new Float32Array(16);

            // Per-player persistent animation state
            this.playerStates = new Map();
        }

        ensureLoaded() {
            if (this.ready || this.loading || this.failed) return;
            this.loading = true;
            const url = (typeof SOLDIER_LOADOUT_DB !== "undefined" && SOLDIER_LOADOUT_DB && SOLDIER_LOADOUT_DB.animBank)
                ? `${SOLDIER_LOADOUT_DB.animBank}?v=2.3_ads_zoom`
                : "models_3d/modular/soldiers_anim_3p.bin?v=2.3_ads_zoom";

            fetch(url)
                .then((r) => {
                    if (!r.ok) throw new Error("HTTP " + r.status);
                    return r.arrayBuffer();
                })
                .then((buf) => {
                    this._parseAnimBank(buf);
                    this.loading = false;
                    if (typeof requestUpdate === "function") requestUpdate();
                })
                .catch((err) => {
                    console.error("[SoldierAnimator] Failed to load soldiers_anim_3p.bin:", err);
                    this.loading = false;
                    this.failed = true;
                });
        }

        _parseAnimBank(buf) {
            if (!buf || buf.byteLength < 20) throw new Error("Truncated RTAN buffer");
            const dv = new DataView(buf);
            const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
            if (magic !== "RTAN") throw new Error("Invalid RTAN magic: " + magic);

            const numBones = dv.getUint16(6, true);
            const metaLen = dv.getUint32(10, true);
            const metaText = new TextDecoder("utf-8").decode(new Uint8Array(buf, 16, metaLen));
            const meta = JSON.parse(metaText);
            const payloadBase = 16 + metaLen;

            this.numBones = numBones;
            this.mesh1Bone = (typeof meta.mesh1Bone === "number") ? meta.mesh1Bone : 64;
            if (meta.groundY) this.groundY = meta.groundY;
            this.ragdollSpec = meta.ragdoll || null;

            for (let i = 0; i < numBones; i++) {
                const b = meta.bones[i];
                this.boneNames[i] = b.n;
                this.boneParents[i] = b.p;
                this.restPos[i * 3]     = b.pos[0];
                this.restPos[i * 3 + 1] = b.pos[1];
                this.restPos[i * 3 + 2] = b.pos[2];
                this.restRot[i * 4]     = b.rot[0];
                this.restRot[i * 4 + 1] = b.rot[1];
                this.restRot[i * 4 + 2] = b.rot[2];
                this.restRot[i * 4 + 3] = b.rot[3];
                writeQuatPosMat(
                    this.restLocalMats, i * 16,
                    b.rot[0], b.rot[1], b.rot[2], b.rot[3],
                    b.pos[0], b.pos[1], b.pos[2]
                );
                if (b.n.startsWith("mesh")) {
                    const num = parseInt(b.n.slice(4), 10);
                    if (!isNaN(num) && num >= 1 && num <= 8) this.weaponMeshBoneMask[i] = 1;
                }
                const bnLow = b.n.toLowerCase();
                if (bnLow === "neck" || bnLow === "head" || bnLow.includes("chin") || bnLow.includes("eye") || bnLow.includes("brow") || bnLow.includes("jaw") || bnLow.includes("lip") || bnLow.includes("cheek")) {
                    this.headBoneMask[i] = 1;
                }
            }
            // Propagate headBoneMask to any descendant of neck/head (helmet, goggles, face attachments)
            for (let pass = 0; pass < 4; pass++) {
                for (let i = 0; i < numBones; i++) {
                    const par = this.boneParents[i];
                    if (par >= 0 && this.headBoneMask[par] === 1 && !this.weaponMeshBoneMask[i]) {
                        this.headBoneMask[i] = 1;
                    }
                }
            }

            // Unpack every clip into flat Float32Arrays for O(1) zero-overhead sampling
            const clipsMeta = meta.clips || {};
            const inv32767 = 1.0 / 32767.0;
            for (const key of Object.keys(clipsMeta)) {
                const cm = clipsMeta[key];
                const nFrames = cm.f | 0;
                const boneIds = cm.b;
                const nClipBones = boneIds.length;
                const posArr = new Float32Array(nClipBones * nFrames * 3);
                const rotArr = new Float32Array(nClipBones * nFrames * 4);
                const lookup = new Int8Array(BONE_COUNT);
                lookup.fill(-1);

                let bytePtr = payloadBase + (cm.o | 0);
                for (let bi = 0; bi < nClipBones; bi++) {
                    lookup[boneIds[bi]] = bi;
                    const baseP = bi * nFrames * 3;
                    const baseR = bi * nFrames * 4;
                    for (let fi = 0; fi < nFrames; fi++) {
                        posArr[baseP + fi * 3]     = dv.getFloat32(bytePtr, true);
                        posArr[baseP + fi * 3 + 1] = dv.getFloat32(bytePtr + 4, true);
                        posArr[baseP + fi * 3 + 2] = dv.getFloat32(bytePtr + 8, true);

                        let qx = dv.getInt16(bytePtr + 12, true) * inv32767;
                        let qy = dv.getInt16(bytePtr + 14, true) * inv32767;
                        let qz = dv.getInt16(bytePtr + 16, true) * inv32767;
                        let qw = dv.getInt16(bytePtr + 18, true) * inv32767;
                        const qn = Math.hypot(qx, qy, qz, qw);
                        if (qn > 1e-8) { qx /= qn; qy /= qn; qz /= qn; qw /= qn; }
                        else { qx = 0; qy = 0; qz = 0; qw = 1; }
                        rotArr[baseR + fi * 4]     = qx;
                        rotArr[baseR + fi * 4 + 1] = qy;
                        rotArr[baseR + fi * 4 + 2] = qz;
                        rotArr[baseR + fi * 4 + 3] = qw;
                        bytePtr += 20;
                    }
                }

                this.clips[key] = {
                    key,
                    frames: nFrames,
                    fps: cm.fps || 15,
                    loop: !!cm.l,
                    boneIds: new Uint8Array(boneIds),
                    lookup,
                    pos: posArr,
                    rot: rotArr
                };
            }

            this.ready = true;
        }

        beginFrame(gl) {
            this.ensureLoaded();
            this.activeSlotCount = 0;
            if (!gl) return;
            if (!this.boneTex) {
                this.boneTex = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D, this.boneTex);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                gl.texImage2D(
                    gl.TEXTURE_2D, 0, gl.RGBA32F,
                    TEXELS_PER_SOLDIER, MAX_SKINNED_SLOTS, 0,
                    gl.RGBA, gl.FLOAT, this.paletteData
                );
            }
        }

        uploadSlotRow(gl, slot) {
            if (!gl || !this.boneTex || slot < 0 || slot >= MAX_SKINNED_SLOTS) return;
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, this.boneTex);
            gl.texSubImage2D(
                gl.TEXTURE_2D, 0,
                0, slot, TEXELS_PER_SOLDIER, 1,
                gl.RGBA, gl.FLOAT, this.paletteData, slot * FLOATS_PER_ROW
            );
            gl.activeTexture(gl.TEXTURE0);
        }

        // Batch-upload rows [startSlot .. activeSlotCount) in ONE single texSubImage2D (eliminates per-soldier GPU pipeline stalls!)
        flushBoneTexture(gl, startSlot = 0) {
            if (!gl || !this.boneTex) return;
            const count = this.activeSlotCount - startSlot;
            if (count <= 0) return;
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, this.boneTex);
            gl.texSubImage2D(
                gl.TEXTURE_2D, 0,
                0, startSlot, TEXELS_PER_SOLDIER, count,
                gl.RGBA, gl.FLOAT, this.paletteData, startSlot * FLOATS_PER_ROW
            );
            gl.activeTexture(gl.TEXTURE0);
        }

        // Static reference pose slot for Lab 2 Museum (`stand`, `crouch`, `prone`, `sit`)
        evaluateStaticPose(gripName, poseName, gl = null) {
            if (!this.ready || this.activeSlotCount >= MAX_SKINNED_SLOTS) return null;
            const grip = this.clips[`up_${gripName}_stand`] ? gripName : "rifle";
            const lowMap = { stand: "stand", crouch: "crouchstill", prone: "pronestill", sit: "sit" };
            const upAct = (poseName === "sit" || poseName === "crouch") ? "crouch" : ((poseName === "prone") ? "prone" : "stand");
            const lowClip = this.clips[lowMap[poseName] || "stand"] || this.clips.stand;
            const upClip = this.clips[`up_${grip}_${upAct}`] || this.clips.up_rifle_stand;
            const gOff = (this.groundY[poseName] !== undefined) ? this.groundY[poseName] : this.groundY.stand;

            this._evaluateLayeredWorldBF2(lowClip, 0.0, null, 0, 0, upClip, 0.0, null, 0, 0, 0.0, this._worldMats);
            const slot = this.activeSlotCount++;
            this._packWorldBF2IntoSlot(this._worldMats, gOff, slot, this._frameWeaponMat);
            if (gl) this.uploadSlotRow(gl, slot);
            return { slot, weaponMat: new Float32Array(this._frameWeaponMat) };
        }

        uploadFramePalette(gl) {
            if (!gl || !this.boneTex || this.activeSlotCount <= 0) return;
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, this.boneTex);
            const subView = this.paletteData.subarray(0, this.activeSlotCount * FLOATS_PER_ROW);
            gl.texSubImage2D(
                gl.TEXTURE_2D, 0,
                0, 0, TEXELS_PER_SOLDIER, this.activeSlotCount,
                gl.RGBA, gl.FLOAT, subView
            );
            gl.activeTexture(gl.TEXTURE0);
        }

        // Sample bone `boneIdx` from `clip` at normalized cycle phase `u` in [0, 1)
        _sampleClipBone(clip, boneIdx, phase, outPos, outRot) {
            const locIdx = clip.lookup[boneIdx];
            if (locIdx < 0) return false;
            const nF = clip.frames;
            let fPos;
            let f0, f1, frac;
            if (nF <= 1) {
                f0 = 0; f1 = 0; frac = 0.0;
            } else if (clip.loop) {
                const u = phase - Math.floor(phase);
                fPos = u * nF;
                f0 = Math.floor(fPos) % nF;
                f1 = (f0 + 1) % nF;
                frac = fPos - Math.floor(fPos);
            } else {
                const u = Math.max(0.0, Math.min(1.0, phase));
                fPos = u * (nF - 1);
                f0 = Math.min(nF - 1, Math.floor(fPos));
                f1 = Math.min(nF - 1, f0 + 1);
                frac = fPos - f0;
            }

            const pBase = locIdx * nF * 3;
            const p0 = pBase + f0 * 3;
            const p1 = pBase + f1 * 3;
            const inv = 1.0 - frac;
            outPos[0] = clip.pos[p0] * inv + clip.pos[p1] * frac;
            outPos[1] = clip.pos[p0 + 1] * inv + clip.pos[p1 + 1] * frac;
            outPos[2] = clip.pos[p0 + 2] * inv + clip.pos[p1 + 2] * frac;

            const rBase = locIdx * nF * 4;
            quatNlerp(outRot, 0, clip.rot, rBase + f0 * 4, clip.rot, rBase + f1 * 4, frac);
            return true;
        }

        // Sample & optionally blend 2 clips on bone `boneIdx`
        _sampleBlendedClipBone(clipA, phaseA, clipB, phaseB, blendW, boneIdx, outPos, outRot) {
            if (!clipB || blendW <= 0.001) {
                return clipA ? this._sampleClipBone(clipA, boneIdx, phaseA, outPos, outRot) : false;
            }
            if (!clipA || blendW >= 0.999) {
                return this._sampleClipBone(clipB, boneIdx, phaseB, outPos, outRot);
            }
            const okA = this._sampleClipBone(clipA, boneIdx, phaseA, this._tmpPosA, this._tmpRotA);
            const okB = this._sampleClipBone(clipB, boneIdx, phaseB, this._tmpPosB, this._tmpRotB);
            if (okA && okB) {
                const ia = 1.0 - blendW;
                outPos[0] = this._tmpPosA[0] * ia + this._tmpPosB[0] * blendW;
                outPos[1] = this._tmpPosA[1] * ia + this._tmpPosB[1] * blendW;
                outPos[2] = this._tmpPosA[2] * ia + this._tmpPosB[2] * blendW;
                quatNlerp(outRot, 0, this._tmpRotA, 0, this._tmpRotB, 0, blendW);
                return true;
            }
            if (okA) {
                outPos[0] = this._tmpPosA[0]; outPos[1] = this._tmpPosA[1]; outPos[2] = this._tmpPosA[2];
                outRot[0] = this._tmpRotA[0]; outRot[1] = this._tmpRotA[1]; outRot[2] = this._tmpRotA[2]; outRot[3] = this._tmpRotA[3];
                return true;
            }
            if (okB) {
                outPos[0] = this._tmpPosB[0]; outPos[1] = this._tmpPosB[1]; outPos[2] = this._tmpPosB[2];
                outRot[0] = this._tmpRotB[0]; outRot[1] = this._tmpRotB[1]; outRot[2] = this._tmpRotB[2]; outRot[3] = this._tmpRotB[3];
                return true;
            }
            return false;
        }

        // Evaluate 80 BF2 world bone matrices from layered lower + upper clips (+ optional prone-heal hand sway, aim pitch & snapshot cross-fade)
        _evaluateLayeredWorldBF2(lowClipA, lowPhaseA, lowClipB, lowPhaseB, lowBlend, upClipA, upPhaseA, upClipB, upPhaseB, upBlend, yawTwistRad, outWorldMats, proneHealEnv = null, poseState = null, poseBlendW = 1.0, aimPitchRad = 0.0) {
            const pTmp = this._evalPosA;
            const rTmp = this._evalRotA;
            const pPrev = this._evalPosB;
            const rPrev = this._evalRotB;
            const doPoseBlend = !!(poseState && poseState.hasLastLocal && poseBlendW < 0.999);
            const savePose = !!poseState;
            const bfPos = doPoseBlend ? poseState.blendFromPos : null;
            const bfRot = doPoseBlend ? poseState.blendFromRot : null;
            const outLP = savePose ? poseState.lastLocalPos : null;
            const outLR = savePose ? poseState.lastLocalRot : null;

            for (let i = 0; i < this.numBones; i++) {
                let px = this.restPos[i * 3];
                let py = this.restPos[i * 3 + 1];
                let pz = this.restPos[i * 3 + 2];
                let qx = this.restRot[i * 4];
                let qy = this.restRot[i * 4 + 1];
                let qz = this.restRot[i * 4 + 2];
                let qw = this.restRot[i * 4 + 3];

                const isWeapBone = this.weaponMeshBoneMask[i] === 1;
                let appliedLow = false;
                if (!isWeapBone && (lowClipA || lowClipB)) {
                    if (this._sampleBlendedClipBone(lowClipA, lowPhaseA, lowClipB, lowPhaseB, lowBlend, i, pTmp, rTmp)) {
                        px = pTmp[0]; py = pTmp[1]; pz = pTmp[2];
                        qx = rTmp[0]; qy = rTmp[1]; qz = rTmp[2]; qw = rTmp[3];
                        appliedLow = true;
                    }
                }

                // Upper-body weapon/action clip overrides arms, weapon bones, and spine/head when not a full-body animation
                if (upClipA || upClipB) {
                    const allowUpperOverride = isWeapBone || !appliedLow || (i >= 11 && i <= 63);
                    if (allowUpperOverride && this._sampleBlendedClipBone(upClipA, upPhaseA, upClipB, upPhaseB, upBlend, i, pPrev, rPrev)) {
                        if (appliedLow && i >= 11 && i <= 13) {
                            px = px * 0.25 + pPrev[0] * 0.75;
                            py = py * 0.25 + pPrev[1] * 0.75;
                            pz = pz * 0.25 + pPrev[2] * 0.75;
                            rTmp[0] = qx; rTmp[1] = qy; rTmp[2] = qz; rTmp[3] = qw;
                            quatNlerp(rTmp, 0, rTmp, 0, rPrev, 0, 0.75);
                            qx = rTmp[0]; qy = rTmp[1]; qz = rTmp[2]; qw = rTmp[3];
                        } else {
                            px = pPrev[0]; py = pPrev[1]; pz = pPrev[2];
                            qx = rPrev[0]; qy = rPrev[1]; qz = rPrev[2]; qw = rPrev[3];
                        }
                    }
                }

                // Authentic PR Prone Medic Healing: extend arms forward with pouch in hand & sway side-to-side on ground
                if (proneHealEnv && proneHealEnv.reach > 0.001) {
                    const rch = proneHealEnv.reach;
                    const sw = proneHealEnv.sway;
                    let ax = 0.0, ay = 0.0;
                    if (i === 15 || i === 31) {
                        // Shoulders reach forward toward patient + side-to-side pouch motion
                        ax = -0.26 * rch;
                        ay = sw * 0.22 * rch;
                    } else if (i === 16 || i === 32) {
                        // Elbows extend forward
                        ax = 0.28 * rch;
                        ay = sw * 0.14 * rch;
                    }
                    if (Math.abs(ax) > 1e-4 || Math.abs(ay) > 1e-4) {
                        const hx = ax * 0.5, hy = ay * 0.5;
                        const sx = Math.sin(hx), cx = Math.cos(hx);
                        const sy = Math.sin(hy), cy = Math.cos(hy);
                        const dqx = sx * cy, dqy = cx * sy, dqz = -sx * sy, dqw = cx * cy;
                        const nqx = qx * dqw + qw * dqx + qy * dqz - qz * dqy;
                        const nqy = qy * dqw + qw * dqy + qz * dqx - qx * dqz;
                        const nqz = qz * dqw + qw * dqz + qx * dqy - qy * dqx;
                        const nqw = qw * dqw - qx * dqx - qy * dqy - qz * dqz;
                        qx = nqx; qy = nqy; qz = nqz; qw = nqw;
                    }
                }

                // Subtle head/torso yaw lead when turning rapidly (animationsystem3p aim twist)
                if (Math.abs(yawTwistRad) > 0.002 && (i === 12 || i === 46 || i === 47)) {
                    const share = (i === 12) ? 0.30 : 0.35;
                    const halfA = yawTwistRad * share * 0.5;
                    const sy = Math.sin(halfA), cy = Math.cos(halfA);
                    const nqx = qx * cy + qz * sy;
                    const nqy = qy * cy + qw * sy;
                    const nqz = qz * cy - qx * sy;
                    const nqw = qw * cy - qy * sy;
                    qx = nqx; qy = nqy; qz = nqz; qw = nqw;
                }

                // Smooth predictive upper-body aiming pitch (spine2=11, spine3=12, torso=13 — raises/lowers weapon 1:1 toward target!)
                if (Math.abs(aimPitchRad) > 0.002 && (i === 11 || i === 12 || i === 13)) {
                    const share = (i === 11) ? 0.34 : 0.33;
                    const halfP = (-aimPitchRad) * share * 0.5; // BF2 +Z forward: negative X-rot elevates toward +Y
                    const sx = Math.sin(halfP), cx = Math.cos(halfP);
                    const nqx = qx * cx + qw * sx;
                    const nqy = qy * cx + qz * sx;
                    const nqz = qz * cx - qy * sx;
                    const nqw = qw * cx - qx * sx;
                    qx = nqx; qy = nqy; qz = nqz; qw = nqw;
                }

                // Snapshot-based continuous cross-fade across ANY discrete clip/posture/action switch (zero pops!)
                if (doPoseBlend) {
                    const p3 = i * 3, r4 = i * 4;
                    const w = poseBlendW;
                    const iw = 1.0 - w;
                    px = bfPos[p3] * iw + px * w;
                    py = bfPos[p3 + 1] * iw + py * w;
                    pz = bfPos[p3 + 2] * iw + pz * w;

                    let ax = bfRot[r4], ay = bfRot[r4 + 1], az = bfRot[r4 + 2], aw = bfRot[r4 + 3];
                    let dot = ax * qx + ay * qy + az * qz + aw * qw;
                    let sgn = 1.0;
                    if (dot < 0.0) sgn = -1.0;
                    let rx = ax * iw + qx * sgn * w;
                    let ry = ay * iw + qy * sgn * w;
                    let rz = az * iw + qz * sgn * w;
                    let rw = aw * iw + qw * sgn * w;
                    const rn = Math.hypot(rx, ry, rz, rw);
                    if (rn > 1e-8) {
                        const inv = 1.0 / rn;
                        qx = rx * inv; qy = ry * inv; qz = rz * inv; qw = rw * inv;
                    }
                }

                if (savePose) {
                    const p3 = i * 3, r4 = i * 4;
                    outLP[p3] = px; outLP[p3 + 1] = py; outLP[p3 + 2] = pz;
                    outLR[r4] = qx; outLR[r4 + 1] = qy; outLR[r4 + 2] = qz; outLR[r4 + 3] = qw;
                }

                writeQuatPosMat(this._localMats, i * 16, qx, qy, qz, qw, px, py, pz);
                const parent = this.boneParents[i];
                if (parent >= 0) {
                    mulMat4Affine(outWorldMats, i * 16, this._localMats, i * 16, outWorldMats, parent * 16);
                } else {
                    outWorldMats.set(this._localMats.subarray(i * 16, i * 16 + 16), i * 16);
                }
            }
            if (savePose) {
                poseState.hasLastLocal = true;
            }
        }

        // Pack 80 BF2 world matrices into GPU bone palette slot `slotIdx` (and extract WebGL weapon mat4)
        _packWorldBF2IntoSlot(worldMats, groundYOffset, slotIdx, outWeapMat, hideHead = false) {
            const dstBase = slotIdx * FLOATS_PER_ROW;
            const pal = this.paletteData;
            for (let b = 0; b < BONE_COUNT; b++) {
                const mOff = b * 16;
                const tOff = dstBase + b * 12;
                const m30 = worldMats[mOff + 12], m31 = worldMats[mOff + 13], m32 = worldMats[mOff + 14];

                if (hideHead && this.headBoneMask[b] === 1) {
                    // Collapse ONLY head/neck/face/helmet bones to zero-scale in 1PV so body, arms & weapon stay 100% visible!
                    pal[tOff + 0] = 0.0; pal[tOff + 1] = 0.0; pal[tOff + 2]  = 0.0; pal[tOff + 3]  = m30;
                    pal[tOff + 4] = 0.0; pal[tOff + 5] = 0.0; pal[tOff + 6]  = 0.0; pal[tOff + 7]  = m31 - groundYOffset;
                    pal[tOff + 8] = 0.0; pal[tOff + 9] = 0.0; pal[tOff + 10] = 0.0; pal[tOff + 11] = -m32;
                    continue;
                }

                const m00 = worldMats[mOff + 0], m01 = worldMats[mOff + 1], m02 = worldMats[mOff + 2];
                const m10 = worldMats[mOff + 4], m11 = worldMats[mOff + 5], m12 = worldMats[mOff + 6];
                const m20 = worldMats[mOff + 8], m21 = worldMats[mOff + 9], m22 = worldMats[mOff + 10];

                // Row 0 of M_gl_col (x = dot(row0.xyz, q) + row0.w)
                pal[tOff + 0]  = m00;
                pal[tOff + 1]  = m10;
                pal[tOff + 2]  = -m20;
                pal[tOff + 3]  = m30;
                // Row 1 of M_gl_col (y = dot(row1.xyz, q) + row1.w)
                pal[tOff + 4]  = m01;
                pal[tOff + 5]  = m11;
                pal[tOff + 6]  = -m21;
                pal[tOff + 7]  = m31 - groundYOffset;
                // Row 2 of M_gl_col (z = dot(row2.xyz, q) + row2.w)
                pal[tOff + 8]  = -m02;
                pal[tOff + 9]  = -m12;
                pal[tOff + 10] = m22;
                pal[tOff + 11] = -m32;
            }

            if (outWeapMat) {
                const mOff = this.mesh1Bone * 16;
                const m00 = worldMats[mOff + 0], m01 = worldMats[mOff + 1], m02 = worldMats[mOff + 2];
                const m10 = worldMats[mOff + 4], m11 = worldMats[mOff + 5], m12 = worldMats[mOff + 6];
                const m20 = worldMats[mOff + 8], m21 = worldMats[mOff + 9], m22 = worldMats[mOff + 10];
                const m30 = worldMats[mOff + 12], m31 = worldMats[mOff + 13], m32 = worldMats[mOff + 14];

                outWeapMat[0]  = m00;  outWeapMat[1]  = m01;  outWeapMat[2]  = -m02; outWeapMat[3]  = 0.0;
                outWeapMat[4]  = m10;  outWeapMat[5]  = m11;  outWeapMat[6]  = -m12; outWeapMat[7]  = 0.0;
                outWeapMat[8]  = -m20; outWeapMat[9]  = -m21; outWeapMat[10] = m22;  outWeapMat[11] = 0.0;
                outWeapMat[12] = m30;  outWeapMat[13] = m31 - groundYOffset; outWeapMat[14] = -m32; outWeapMat[15] = 1.0;
            }
        }

        _getOrCreateState(playerId) {
            let st = this.playerStates.get(playerId);
            if (!st) {
                st = {
                    lastTime: null,
                    lastX: 0, lastY: 0, lastZ: 0, lastYaw: 0,
                    vx: 0, vy: 0, vz: 0, omegaYaw: 0,
                    stridePhase: (playerId * 0.37) % 1.0,
                    curLowKey: "stand",
                    prevLowKey: "stand",
                    lowSwitchTime: -10,
                    curUpKey: "up_rifle_stand",
                    prevUpKey: "up_rifle_stand",
                    upSwitchTime: -10,
                    lastStance: "stand",
                    stanceFrom: "stand",
                    stanceTo: "stand",
                    stanceTransStart: -10,
                    stanceTransDur: 0.0,
                    stanceWasRunning: false,
                    lastEquipSig: null,
                    equipSwitchTime: -10,
                    lastAlivePoseWorld: new Float32Array(BONE_COUNT * 16),
                    hasLastAlivePose: false,
                    lastLocalPos: new Float32Array(BONE_COUNT * 3),
                    lastLocalRot: new Float32Array(BONE_COUNT * 4),
                    blendFromPos: new Float32Array(BONE_COUNT * 3),
                    blendFromRot: new Float32Array(BONE_COUNT * 4),
                    hasLastLocal: false,
                    lastPoseSig: null,
                    poseBlendStart: -10,
                    poseBlendDur: 0.14,
                    lastGroundYOffset: this.groundY.stand,
                    cachedRow: new Float32Array(FLOATS_PER_ROW),
                    cachedWeapMat: new Float32Array(16),
                    cachedHeadLocal: [0, 1.5, 0],
                    hasCachedRow: false,
                    lastEvalTime: -100,
                    lastEvalStance: null,
                    lastEvalGrip: null
                };
                this.playerStates.set(playerId, st);
            }
            return st;
        }

        _resolveVehicleSeatClipKey(player, stance) {
            if (!player || player.vehicleid == null || player.vehicleid < 0) return null;
            const veh = (typeof AllVehicles !== "undefined") ? AllVehicles[player.vehicleid] : null;
            const vName = ((veh && veh.name) || "").toLowerCase();
            const seat = (player.vehicleSeatName || "").toLowerCase();

            if (vName.includes("parachute") || seat.includes("parachute")) return "veh_parachute";
            if (vName.includes("ladder") || vName.includes("grappling") || veh && veh.isClimbingVehicle) return null;
            if (vName.includes("mortar") || seat.includes("mortar")) return "veh_mortar_sit";
            if (vName.includes("50cal_tripod") || vName.includes("dshk") || vName.includes("nsv") || vName.includes("kord")) {
                return (stance === "sit") ? "veh_hmg_sit" : "veh_hmg_stand";
            }
            if (veh && (veh.isFlyingVehicle || veh.isJetVehicle)) {
                if (player.vehicleSlot === 0 || seat.includes("pilot") && !seat.includes("copilot")) return "veh_pilot";
                if (player.vehicleSlot === 1 || seat.includes("copilot")) return "veh_copilot";
            }
            if (player.vehicleSlot === 0 || seat === "driver" || seat.endsWith("_driver")) {
                return (stance === "sit") ? "veh_driver" : "veh_gunner_stand";
            }
            if (seat.includes("codriver")) return "veh_codriver";
            if (seat.includes("gunner") || seat.includes("turret") || seat.includes("cupola") || seat.includes("mount")) {
                return (stance === "sit") ? "veh_turret_sit" : "veh_turret_stand";
            }
            return (stance === "sit") ? "sit" : "stand";
        }

        // Allocate a GPU bone slot for a LIVE soldier and return `{ slot, weaponMat, headLocal }`
        evaluateLiveSoldier(player, stance, gripName, curTimeSec, posX, posY, posZ, floorY, rotDeg, gl = null, hideHead = false, camDist = 0.0) {
            if (!this.ready || this.activeSlotCount >= MAX_SKINNED_SLOTS) return null;
            const pid = Number(player.id) || 0;
            const st = this._getOrCreateState(pid);

            // Distance LOD animation throttling: full 60Hz <45m, 20Hz at 45-90m, 8Hz >90m (reuses cached 80-bone row!)
            const minInterval = (camDist > 90.0) ? 0.125 : ((camDist > 45.0) ? 0.05 : 0.0);
            if (!hideHead && minInterval > 0.0 && st.hasCachedRow &&
                st.lastEvalStance === stance && st.lastEvalGrip === gripName &&
                Math.abs(curTimeSec - st.lastEvalTime) < minInterval) {
                const slot = this.activeSlotCount++;
                this.paletteData.set(st.cachedRow, slot * FLOATS_PER_ROW);
                if (gl) this.uploadSlotRow(gl, slot);
                return {
                    slot,
                    weaponMat: st.cachedWeapMat,
                    headLocal: st.cachedHeadLocal
                };
            }

            // 1. Compute smoothed velocity & angular rate (handles scrubbing gracefully)
            if (st.lastTime === null || Math.abs(curTimeSec - st.lastTime) > 1.2) {
                st.vx = 0; st.vy = 0; st.vz = 0; st.omegaYaw = 0;
                st.lastX = posX; st.lastY = posY; st.lastZ = posZ; st.lastYaw = rotDeg;
                st.lastTime = curTimeSec;
                st.hasLastLocal = false;
                st.lastPoseSig = null;
                st.stanceTransDur = 0.0;
                st.lastStance = stance;
            } else {
                const dt = curTimeSec - st.lastTime;
                if (Math.abs(dt) >= 0.004) {
                    const rvx = (posX - st.lastX) / dt;
                    const rvy = (posY - st.lastY) / dt;
                    const rvz = (posZ - st.lastZ) / dt;
                    let dYaw = rotDeg - st.lastYaw;
                    while (dYaw > 180) dYaw -= 360;
                    while (dYaw < -180) dYaw += 360;
                    const rOmega = dYaw / dt;

                    const alpha = Math.min(1.0, Math.abs(dt) * 12.0);
                    if (Math.hypot(rvx, rvz) < 25.0) {
                        st.vx += (rvx - st.vx) * alpha;
                        st.vy += (rvy - st.vy) * alpha;
                        st.vz += (rvz - st.vz) * alpha;
                        st.omegaYaw += (rOmega - st.omegaYaw) * alpha;
                    } else {
                        st.vx = 0; st.vy = 0; st.vz = 0; st.omegaYaw = 0;
                    }
                    st.lastX = posX; st.lastY = posY; st.lastZ = posZ; st.lastYaw = rotDeg;
                    st.lastTime = curTimeSec;
                }
            }

            const grip = this.clips[`up_${gripName}_stand`] ? gripName : "rifle";
            const yawRad = rotDeg * Math.PI / 180.0;
            const fwdX = Math.sin(yawRad), fwdZ = Math.cos(yawRad);
            const rightX = Math.cos(yawRad), rightZ = -Math.sin(yawRad);
            const vFwd = st.vx * fwdX + st.vz * fwdZ;
            const vRight = st.vx * rightX + st.vz * rightZ;
            const hSpeed = Math.hypot(st.vx, st.vz);

            let lowClipA = null, lowClipB = null, lowPhaseA = 0, lowPhaseB = 0, lowBlend = 0.0;
            let upClipA = null, upClipB = null, upPhaseA = 0, upPhaseB = 0, upBlend = 0.0;
            let groundYOffset = this.groundY.stand;
            let proneHealEnv = null;

            const inVehicle = (player.vehicleid != null && player.vehicleid >= 0);
            const vehObj = inVehicle && (typeof AllVehicles !== "undefined") ? AllVehicles[player.vehicleid] : null;
            const vehNameLow = ((vehObj && vehObj.name) || "").toLowerCase();
            const isClimb = !!(vehObj && vehObj.isClimbingVehicle && !vehNameLow.includes("parachute"));
            const isRappel = !!(isClimb && (vehNameLow.includes("grappl") || vehNameLow.includes("rope") || vehNameLow.includes("rappel") || vehNameLow.includes("fastrope")));
            const isParachute = !!(vehObj && vehNameLow.includes("parachute"));

            // Track equipment / weapon switches to play authentic BF2 deploy transitions on ALL predictive items!
            const curWeapKey = (player.ns_modLayers && player.ns_modLayers.weapKey) ? player.ns_modLayers.weapKey : "";
            // Ignore empty-hand follow-through right after throwing a grenade/grapple so it doesn't trigger a deploy mid-swing!
            const isPostThrowEmpty = !curWeapKey && (grip === "grenade" || grip === "grapple");
            const equipSig = isPostThrowEmpty ? st.lastEquipSig : `${grip}|${curWeapKey}`;
            if (st.lastEquipSig === null) {
                st.lastEquipSig = equipSig;
            } else if (equipSig !== st.lastEquipSig) {
                st.lastEquipSig = equipSig;
                st.equipSwitchTime = curTimeSec;
            }

            // Check map water level for authentic BF2 swimming animations
            let inWater = false;
            if (!inVehicle && typeof PR_WATER_DATABASE !== "undefined" && window.CurrentMapName) {
                const wEntry = PR_WATER_DATABASE[window.CurrentMapName.toLowerCase()];
                const seaLvl = (wEntry && typeof wEntry.waterLevel === "number") ? wEntry.waterLevel : null;
                if (seaLvl !== null && seaLvl > -500 && floorY <= seaLvl - 0.95 && posY <= seaLvl + 0.45) {
                    inWater = true;
                }
            }

            // Check if just revived (PR rule: ALWAYS revives prone with final ~2cm settle of standToProne!)
            let reviveRec = null;
            if (!inVehicle && typeof PlayerDeathTimeline !== "undefined" && PlayerDeathTimeline[pid]) {
                const dList = PlayerDeathTimeline[pid];
                for (let k = dList.length - 1; k >= 0; k--) {
                    const rt = dList[k].reviveTimeSec;
                    if (rt < 1e8 && curTimeSec >= rt && curTimeSec - rt < 0.42) {
                        reviveRec = dList[k];
                        break;
                    }
                }
            }

            if (inVehicle && !isClimb && !isParachute) {
                const seatClipKey = this._resolveVehicleSeatClipKey(player, stance) || "sit";
                lowClipA = this.clips[seatClipKey] || this.clips.sit || this.clips.stand;
                lowPhaseA = (curTimeSec * 0.35 + pid * 0.17) % 1.0;
                upClipA = (seatClipKey === "sit") ? (this.clips[`up_${grip}_crouch`] || null) : null;
                groundYOffset = (stance === "sit") ? this.groundY.sit : this.groundY.stand;
            } else if (isParachute) {
                lowClipA = this.clips.veh_parachute || this.clips.skydive || this.clips.stand;
                lowPhaseA = (curTimeSec * 0.45) % 1.0;
                groundYOffset = this.groundY.stand;
            } else if (isRappel) {
                // Authentic PR Grappling Hook Rappel Rope Climb (`grapplehook_climb2` / `lower2` / `pause`)!
                if (Math.abs(st.vy) < 0.15) {
                    lowClipA = this.clips.rappel_hang || this.clips.rappel_up || this.clips.climbup;
                    lowPhaseA = (curTimeSec * 0.4) % 1.0;
                } else if (st.vy < 0.0) {
                    lowClipA = this.clips.rappel_down || this.clips.climbdown;
                    lowPhaseA = (((-posY * 0.55) % 1.0) + 1.0) % 1.0;
                } else {
                    lowClipA = this.clips.rappel_up || this.clips.climbup;
                    lowPhaseA = (((posY * 0.55) % 1.0) + 1.0) % 1.0;
                }
                groundYOffset = this.groundY.stand;
            } else if (isClimb) {
                lowClipA = (st.vy < -0.25) ? (this.clips.climbdown || this.clips.climbup) : (this.clips.climbup || this.clips.stand);
                lowPhaseA = (((posY * 0.75) % 1.0) + 1.0) % 1.0;
                groundYOffset = this.groundY.stand;
            } else if (inWater) {
                if (hSpeed < 0.55) {
                    lowClipA = this.clips.swimstill || this.clips.stand;
                    lowPhaseA = (curTimeSec * 0.55 + pid * 0.21) % 1.0;
                } else if (hSpeed > 3.2 && vFwd >= 0) {
                    lowClipA = this.clips.swimsprint || this.clips.swim;
                    lowPhaseA = st.stridePhase;
                } else if (vFwd < -0.35) {
                    lowClipA = this.clips.swimbackward || this.clips.swim;
                    lowPhaseA = st.stridePhase;
                } else {
                    lowClipA = this.clips.swim || this.clips.stand;
                    lowPhaseA = st.stridePhase;
                }
                st.stridePhase = (st.stridePhase + (hSpeed * 0.016)) % 1.0;
                groundYOffset = this.groundY.stand;
            } else if (reviveRec) {
                // Authentic PR Revive: always prone, plays the final ~2cm drop (u=0.80..1.00) of standToProne into pronestill!
                const revElapsed = curTimeSec - reviveRec.reviveTimeSec;
                const revFrac = Math.min(1.0, Math.max(0.0, revElapsed / 0.36));
                lowClipA = this.clips.standtoprone || this.clips.pronestill;
                lowPhaseA = 0.80 + 0.20 * revFrac;
                lowClipB = this.clips.pronestill;
                lowPhaseB = 0.0;
                lowBlend = revFrac * revFrac;
                upClipA = this.clips[`up_${grip}_prone`] || this.clips.up_rifle_prone;
                upPhaseA = 0.0;
                st.lastStance = "prone";
                st.lastGroundYOffset = this.groundY.prone;
                groundYOffset = this.groundY.prone;
            } else {
                // Detect any posture change among `stand`, `crouch`, `prone` and start dedicated transition!
                if (stance !== st.lastStance) {
                    st.stanceFrom = st.lastStance;
                    st.stanceTo = stance;
                    st.stanceTransStart = curTimeSec;
                    st.stanceWasRunning = (hSpeed > 1.8 && vFwd > 0.5);
                    if (st.stanceFrom === "stand" && stance === "prone") st.stanceTransDur = 0.52;
                    else if (st.stanceFrom === "crouch" && stance === "prone") st.stanceTransDur = 0.36;
                    else if (st.stanceFrom === "prone" && stance === "stand") st.stanceTransDur = 0.54;
                    else if (st.stanceFrom === "prone" && stance === "crouch") st.stanceTransDur = 0.38;
                    else st.stanceTransDur = 0.28; // stand <-> crouch
                    st.lastStance = stance;
                }

                // Advance distance-locked stride phase ONLY when demo time advances (completely frozen when paused!)
                const strideLen = (stance === "prone") ? 1.05 : ((stance === "crouch") ? 1.48 : (hSpeed >= 5.0 ? 2.60 : (hSpeed >= 2.2 ? 2.02 : 1.42)));
                const dtPhase = (st.lastStrideDemoSec != null)
                    ? Math.min(0.12, Math.max(0.0, curTimeSec - st.lastStrideDemoSec))
                    : 0.0;
                st.lastStrideDemoSec = curTimeSec;
                if (hSpeed > 0.18 && dtPhase > 1e-5) {
                    st.stridePhase = (st.stridePhase + (hSpeed * dtPhase / strideLen)) % 1.0;
                }

                const targetGY = (this.groundY[stance] !== undefined) ? this.groundY[stance] : this.groundY.stand;
                if (Math.abs(targetGY - st.lastGroundYOffset) > 0.35) {
                    st.lastGroundYOffset = targetGY;
                } else {
                    st.lastGroundYOffset += (targetGY - st.lastGroundYOffset) * 0.35;
                }
                groundYOffset = st.lastGroundYOffset;

                const airborne = (posY - floorY > 0.65) && Math.abs(st.vy) > 0.8;
                let primaryLowKey = "stand";
                let secondaryLowKey = null;
                let diagBlend = 0.0;
                const stanceUpToken = (stance === "crouch") ? "crouch" : ((stance === "prone") ? "prone" : "stand");
                let primaryUpKey = `up_${grip}_${stanceUpToken}`;

                // Check active 6-way posture transition (`stand<->crouch`, `stand<->prone`, `crouch<->prone`, dolphin dive)
                const transElapsed = curTimeSec - st.stanceTransStart;
                const inPostureTrans = (!airborne && st.stanceTransDur > 0.01 && transElapsed >= 0.0 && transElapsed < st.stanceTransDur);
                let handledByPostureTrans = false;

                if (inPostureTrans) {
                    const uT = Math.min(1.0, transElapsed / st.stanceTransDur);
                    const smoothU = uT * uT * (3.0 - 2.0 * uT);
                    const fSt = st.stanceFrom, tSt = st.stanceTo;
                    const targetLowKey = (tSt === "prone") ? "pronestill" : ((tSt === "crouch") ? "crouchstill" : "stand");
                    // Keep locomotion state synced to the target posture so finishing the transition NEVER pops back to the old posture!
                    st.curLowKey = targetLowKey;
                    st.prevLowKey = targetLowKey;
                    st.lowSwitchTime = -10;

                    if ((fSt === "stand" || fSt === "crouch") && tSt === "prone") {
                        // Stand->Prone (0.0->1.0) or Crouch->Prone (0.38->1.0) or Running Dolphin Dive!
                        lowClipA = this.clips.standtoprone || this.clips.pronestill;
                        lowPhaseA = (fSt === "crouch") ? (0.38 + 0.62 * smoothU) : smoothU;
                        if (uT > 0.80) {
                            const tailU = (uT - 0.80) / 0.20;
                            lowClipB = this.clips.pronestill;
                            lowPhaseB = 0.0;
                            lowBlend = tailU * tailU * (3.0 - 2.0 * tailU);
                        }
                        const upDiveKey = st.stanceWasRunning ? `up_${grip}_run_toprone` : `up_${grip}_toprone`;
                        if (this.clips[upDiveKey]) {
                            upClipA = this.clips[upDiveKey];
                            upPhaseA = lowPhaseA;
                            if (uT > 0.80) {
                                const tailU = (uT - 0.80) / 0.20;
                                upClipB = this.clips[`up_${grip}_prone`] || this.clips.up_rifle_prone;
                                upPhaseB = 0.0;
                                upBlend = tailU * tailU * (3.0 - 2.0 * tailU);
                            }
                        } else {
                            upClipA = this.clips[`up_${grip}_${fSt === "crouch" ? "crouch" : "stand"}`] || this.clips.up_rifle_stand;
                            upPhaseA = 0.0;
                            upClipB = this.clips[`up_${grip}_prone`] || this.clips.up_rifle_prone;
                            upPhaseB = 0.0;
                            upBlend = smoothU;
                        }
                        handledByPostureTrans = true;
                    } else if (fSt === "prone" && (tSt === "stand" || tSt === "crouch")) {
                        // Prone->Stand (1.0->0.0) or Prone->Crouch (1.0->0.42 smoothly blended into crouchstill)!
                        lowClipA = this.clips.standtoprone || this.clips.stand;
                        lowPhaseA = (tSt === "crouch") ? (1.0 - 0.58 * smoothU) : (1.0 - smoothU);
                        if (tSt === "crouch" && uT > 0.35) {
                            const cU = (uT - 0.35) / 0.65;
                            lowClipB = this.clips.crouchstill;
                            lowPhaseB = 0.0;
                            lowBlend = cU * cU * (3.0 - 2.0 * cU);
                        } else if (tSt === "stand" && uT > 0.80) {
                            const sU = (uT - 0.80) / 0.20;
                            lowClipB = this.clips.stand;
                            lowPhaseB = 0.0;
                            lowBlend = sU * sU * (3.0 - 2.0 * sU);
                        }
                        const upDiveKey = `up_${grip}_toprone`;
                        if (this.clips[upDiveKey] && tSt === "stand") {
                            upClipA = this.clips[upDiveKey];
                            upPhaseA = 1.0 - smoothU;
                            if (uT > 0.80) {
                                const sU = (uT - 0.80) / 0.20;
                                upClipB = this.clips[`up_${grip}_stand`] || this.clips.up_rifle_stand;
                                upPhaseB = 0.0;
                                upBlend = sU * sU * (3.0 - 2.0 * sU);
                            }
                        } else {
                            const fromUp = this.clips[`up_${grip}_prone`] || this.clips.up_rifle_prone;
                            const toUp = this.clips[primaryUpKey] || this.clips.up_rifle_stand;
                            upClipA = fromUp; upPhaseA = 0.0;
                            upClipB = toUp;   upPhaseB = 0.0;
                            upBlend = smoothU;
                        }
                        handledByPostureTrans = true;
                    } else if ((fSt === "stand" && tSt === "crouch") || (fSt === "crouch" && tSt === "stand")) {
                        // Stand <-> Crouch knee-bend transition!
                        lowClipA = (fSt === "stand") ? this.clips.stand : this.clips.crouchstill;
                        lowPhaseA = 0.0;
                        lowClipB = (tSt === "stand") ? this.clips.stand : this.clips.crouchstill;
                        lowPhaseB = 0.0;
                        lowBlend = smoothU;
                        upClipA = this.clips[`up_${grip}_${fSt === "crouch" ? "crouch" : "stand"}`] || this.clips.up_rifle_stand;
                        upPhaseA = 0.0;
                        upClipB = this.clips[primaryUpKey] || this.clips.up_rifle_stand;
                        upPhaseB = 0.0;
                        upBlend = smoothU;
                        handledByPostureTrans = true;
                    }
                }

                if (!handledByPostureTrans) {
                    if (airborne) {
                        primaryLowKey = (hSpeed > 1.8) ? "jump_run_loop" : "jump_still_loop";
                    } else if (stance === "prone") {
                        if (hSpeed < 0.20) {
                            primaryLowKey = "pronestill";
                        } else {
                            const af = Math.abs(vFwd), ar = Math.abs(vRight);
                            const fbKey = (vFwd >= 0) ? "proneforward" : "pronebackward";
                            const lrKey = (vRight >= 0) ? "pronestraferight" : "pronestrafeleft";
                            if (af >= ar) {
                                primaryLowKey = fbKey;
                                if (ar > 0.15) { secondaryLowKey = lrKey; diagBlend = ar / (af + ar); }
                            } else {
                                primaryLowKey = lrKey;
                                if (af > 0.15) { secondaryLowKey = fbKey; diagBlend = af / (af + ar); }
                            }
                            primaryUpKey = `up_${grip}_prone_fwd`;
                        }
                    } else if (stance === "crouch") {
                        if (hSpeed < 0.28) {
                            if (Math.abs(st.omegaYaw) > 65.0) {
                                primaryLowKey = (st.omegaYaw > 0) ? "crouchturnright" : "crouchturnleft";
                            } else {
                                primaryLowKey = "crouchstill";
                            }
                        } else {
                            const af = Math.abs(vFwd), ar = Math.abs(vRight);
                            const fbKey = (vFwd >= 0) ? "crouchforward" : "crouchbackward";
                            const lrKey = (vRight >= 0) ? "crouchstraferight" : "crouchstrafeleft";
                            if (af >= ar) {
                                primaryLowKey = fbKey;
                                if (ar > 0.2) { secondaryLowKey = lrKey; diagBlend = ar / (af + ar); }
                            } else {
                                primaryLowKey = lrKey;
                                if (af > 0.2) { secondaryLowKey = fbKey; diagBlend = af / (af + ar); }
                            }
                        }
                    } else {
                        if (hSpeed < 0.32) {
                            if (Math.abs(st.omegaYaw) > 70.0) {
                                primaryLowKey = (st.omegaYaw > 0) ? "standturnright" : "standturnleft";
                            } else {
                                primaryLowKey = "stand";
                            }
                        } else if (hSpeed >= 5.0 && vFwd > hSpeed * 0.55) {
                            primaryLowKey = "sprint";
                            primaryUpKey = `up_${grip}_sprint`;
                        } else {
                            const isRun = hSpeed >= 2.15;
                            const af = Math.abs(vFwd), ar = Math.abs(vRight);
                            const fbKey = isRun
                                ? ((vFwd >= 0) ? "runforward" : "runbackward")
                                : ((vFwd >= 0) ? "walkforward" : "walkbackward");
                            const lrKey = isRun
                                ? ((vRight >= 0) ? "straferight" : "strafeleft")
                                : ((vRight >= 0) ? "walkright" : "walkleft");
                            if (af >= ar) {
                                primaryLowKey = fbKey;
                                if (ar > 0.25) { secondaryLowKey = lrKey; diagBlend = ar / (af + ar); }
                            } else {
                                primaryLowKey = lrKey;
                                if (af > 0.25) { secondaryLowKey = fbKey; diagBlend = af / (af + ar); }
                            }
                            if (isRun) primaryUpKey = `up_${grip}_run`;
                        }
                    }

                    // Upper-body Predictive Equipment Actions, Deploy Transitions & Recoil!
                    let actionPhase = null;
                    let actionClipKey = null;
                    let actionBlend = 0.96;
                    const act = (typeof window.getPlayerActionAtTime === "function")
                        ? window.getPlayerActionAtTime(pid, curTimeSec)
                        : null;

                    const deployKey = `up_${grip}_deploy_${stanceUpToken}`;
                    const deployFallbackKey = `up_${grip}_deploy_stand`;
                    const depClip = this.clips[deployKey] || this.clips[deployFallbackKey] || null;
                    const depDur = depClip ? Math.min(0.75, Math.max(0.35, depClip.frames / 15.0)) : 0.60;
                    const sinceSwitch = curTimeSec - st.equipSwitchTime;

                    if (act) {
                        const actSuffix = (stance === "prone") ? "fire_prone" : "fire_stand";
                        const tEv = (act.ev != null) ? act.ev : (act.e - 0.60);
                        const tFromStart = Math.max(0.0, curTimeSec - act.s);

                        if (act.t === "frag" || act.t === "smoke" || act.t === "grapplinghook") {
                            // Throw wind-up starts 1.35s BEFORE release (`act.ev`), releases at mid-swing `u=0.62` AT `act.ev`,
                            // and finishes follow-through `0.62..1.00` over 0.65s AFTER `act.ev`!
                            const gFam = (act.t === "grapplinghook") ? "grapple" : "grenade";
                            const tThrowStart = tEv - 1.35;
                            const tThrowEnd = tEv + 0.65;
                            if (curTimeSec >= tThrowStart && curTimeSec <= tThrowEnd) {
                                actionClipKey = `up_${gFam}_${actSuffix}`;
                                if (curTimeSec <= tEv) {
                                    actionPhase = ((curTimeSec - tThrowStart) / 1.35) * 0.62;
                                } else {
                                    actionPhase = 0.62 + ((curTimeSec - tEv) / 0.65) * 0.38;
                                }
                                actionBlend = 1.0;
                            } else if (tFromStart < depDur && depClip) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                            }
                        } else if (act.t === "epipen") {
                            // 1) Pull out epipen (`deploy`), 2) Hold steady in hand, 3) Execute jab at REAL 1:1 speed (`1.40s`) right at `tEv`!
                            const jabRealDur = 1.40; // 21 frames @ 15 fps
                            const tJabStart = tEv - 1.00;
                            if (curTimeSec >= tJabStart && curTimeSec <= tJabStart + jabRealDur) {
                                actionClipKey = `up_epipen_${actSuffix}`;
                                actionPhase = Math.max(0.0, Math.min(1.0, (curTimeSec - tJabStart) / jabRealDur));
                                actionBlend = 1.0;
                            } else if (tFromStart < depDur && depClip) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                            }
                        } else if (act.t === "medikit") {
                            // 1) Deploy medic pouch (`0.65s`), 2) Extend arms forward with pouch (`0..0.30`),
                            // 3) Loop middle side-to-side (`0.30<->0.68`) until patient healed, 4) Retract (`0.68..1.00`)!
                            if (tFromStart < depDur && depClip && (act.e - curTimeSec) > 0.9) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                            } else if (stance === "prone") {
                                // Prone medic healing: stay prone holding pouch in hand, extend forward & sway side-to-side!
                                const tHeal = Math.max(0.0, tFromStart - depDur);
                                const tRem = Math.max(0.0, act.e - curTimeSec);
                                const reachIn = Math.min(1.0, tHeal / 0.55);
                                const reachOut = Math.min(1.0, tRem / 0.55);
                                proneHealEnv = {
                                    reach: reachIn * reachOut,
                                    sway: Math.sin(tHeal * 4.2)
                                };
                            } else {
                                actionClipKey = "up_item_hold_fire_stand";
                                const tHeal = Math.max(0.0, tFromStart - depDur);
                                const tRem = Math.max(0.0, act.e - curTimeSec);
                                if (tRem < 0.70) {
                                    actionPhase = 0.68 + (1.0 - tRem / 0.70) * 0.32;
                                } else if (tHeal < 0.80) {
                                    actionPhase = (tHeal / 0.80) * 0.30;
                                } else {
                                    const cyc = (tHeal - 0.80) * 1.25;
                                    const tri = 1.0 - Math.abs((cyc % 2.0) - 1.0);
                                    actionPhase = 0.30 + tri * 0.38;
                                }
                                actionBlend = 1.0;
                            }
                        } else if (act.t === "shovel") {
                            // Real PR custom shovel digging (`3p_klappspaten_standfiresingle` / `pronefiresingle`, 1.25s real speed!)
                            if (tFromStart < depDur && depClip) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                            } else {
                                actionClipKey = `up_shovel_${actSuffix}`;
                                actionPhase = ((tFromStart - depDur) / 1.25) % 1.0;
                                actionBlend = 1.0;
                            }
                        } else if (act.t === "wrench" || act.t === "ammokit") {
                            // Combat Engineer pouch/wrench & Ammokit: deploy pouch, then hold steady looking at target (NO shovel swing!)
                            if (tFromStart < depDur && depClip) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                            }
                        } else if (act.t === "dressing") {
                            if (tFromStart < depDur && depClip) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                            } else {
                                actionClipKey = `up_dressing_${actSuffix}`;
                                actionPhase = ((tFromStart - depDur) * 1.05) % 1.0;
                            }
                        } else if (act.t === "c4" || act.t === "ied" || act.t === "mine_at" || act.t === "mine_ap" || act.t === "claymore") {
                            const mFam = (act.t === "c4" || act.t === "ied") ? "c4" : "mine";
                            const tPlantStart = tEv - 0.75;
                            if (curTimeSec >= tPlantStart && curTimeSec <= tEv + 0.45) {
                                actionClipKey = `up_${mFam}_${actSuffix}`;
                                actionPhase = Math.max(0.0, Math.min(1.0, (curTimeSec - tPlantStart) / 1.20));
                            } else if (tFromStart < depDur && depClip) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                            }
                        } else if (act.t === "launcher") {
                            // LAT / HAT / AA: 1) Deploy launcher onto shoulder, 2) Hold ADS (`zoom`) aimed at target, 3) Fire from ADS (`zoom_fire`)!
                            if (tFromStart < depDur && depClip && curTimeSec < tEv - 0.25) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                                actionBlend = 1.0;
                            } else if (curTimeSec >= tEv && curTimeSec < tEv + 0.35) {
                                const zf = (stance === "prone") ? `up_${grip}_fire_prone` : (`up_${grip}_zoom_fire`);
                                actionClipKey = this.clips[zf] ? zf : `up_${grip}_${actSuffix}`;
                                actionPhase = (curTimeSec - tEv) / 0.35;
                                actionBlend = 1.0;
                            } else if (stance !== "prone" && this.clips[`up_${grip}_zoom`]) {
                                actionClipKey = `up_${grip}_zoom`;
                                actionPhase = 0.0;
                                actionBlend = 1.0;
                            }
                        } else if (act.t === "knife") {
                            // 1) Draw knife (`deploy`), 2) Hold ready, 3) Slash (`fire_stand`/`fire_prone`) right at `tEv`!
                            const tSlashStart = tEv - 0.28;
                            if (curTimeSec >= tSlashStart && curTimeSec <= tEv + 0.52) {
                                actionClipKey = `up_knife_${actSuffix}`;
                                actionPhase = Math.max(0.0, Math.min(1.0, (curTimeSec - tSlashStart) / 0.80));
                                actionBlend = 1.0;
                            } else if (tFromStart < depDur && depClip) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                                actionBlend = 1.0;
                            }
                        } else if (act.t === "pistol" || act.t === "shotgun") {
                            // 1) Draw secondary weapon (`deploy`), 2) Hold raised ADS (`zoom`) steady, 3) Fire from ADS (`zoom_fire`)!
                            if (tFromStart < depDur && depClip && curTimeSec < tEv - 0.15) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                                actionBlend = 1.0;
                            } else if (curTimeSec >= tEv - 0.05 && curTimeSec < tEv + 0.30) {
                                const zf = (stance === "prone") ? `up_${grip}_fire_prone` : (`up_${grip}_zoom_fire`);
                                actionClipKey = this.clips[zf] ? zf : `up_${grip}_${actSuffix}`;
                                actionPhase = Math.max(0.0, Math.min(1.0, (curTimeSec - (tEv - 0.05)) / 0.35));
                                actionBlend = 1.0;
                            } else if (stance !== "prone" && this.clips[`up_${grip}_zoom`]) {
                                actionClipKey = `up_${grip}_zoom`;
                                actionPhase = 0.0;
                                actionBlend = 1.0;
                            }
                        } else if (act.t === "binoculars") {
                            if (tFromStart < depDur && depClip) {
                                actionClipKey = depClip.key;
                                actionPhase = tFromStart / depDur;
                            } else {
                                actionClipKey = "up_bino_fire_stand";
                                actionPhase = 0.5;
                            }
                        }
                    } else if (sinceSwitch >= 0.0 && sinceSwitch < depDur && depClip) {
                        // Switching BACK to primary weapon after any predictive action finishes -> play primary weapon deploy!
                        actionClipKey = depClip.key;
                        actionPhase = sinceSwitch / depDur;
                    }

                    // Predictive ADS Aiming & Multi-Shot Firing (PR Rule: ALWAYS raise weapon at normal speed (~0.35s)
                    // into eye-level ADS at start, hold steadily raised across tracking & all shots, lower smoothly at end!)
                    const stanceEyeH = (stance === "prone") ? 0.35 : ((stance === "crouch") ? 1.00 : 1.38);
                    const predAim = (typeof window.getPlayerAimState === "function")
                        ? window.getPlayerAimState(pid, curTimeSec, posX, floorY + stanceEyeH, posZ)
                        : null;
                    const adsW = predAim ? ((predAim.adsWeight != null) ? predAim.adsWeight : predAim.weight) : 0.0;
                    if (!actionClipKey && predAim && (adsW > 0.02 || predAim.firePhase >= 0.0)) {
                        const zoomKey = `up_${grip}_zoom`;
                        const zoomFireKey = (stance === "prone") ? `up_${grip}_fire_prone` : `up_${grip}_zoom_fire`;
                        const fireFallback = (stance === "prone") ? `up_${grip}_fire_prone` : `up_${grip}_fire_stand`;
                        if (predAim.firePhase >= 0.0) {
                            const fKey = this.clips[zoomFireKey] ? zoomFireKey : fireFallback;
                            if (this.clips[fKey]) {
                                actionClipKey = fKey;
                                actionPhase = predAim.firePhase;
                                actionBlend = 1.0;
                            }
                        } else if (stance !== "prone" && this.clips[zoomKey]) {
                            actionClipKey = zoomKey;
                            actionPhase = 0.0;
                            actionBlend = Math.max(0.0, Math.min(1.0, adsW));
                        } else if (stance === "prone" && this.clips[`up_${grip}_fire_prone`]) {
                            actionClipKey = `up_${grip}_fire_prone`;
                            actionPhase = 0.0;
                            actionBlend = Math.max(0.0, Math.min(1.0, adsW));
                        }
                    }

                    // Live projectile/gunfire recoil kick (0.20s impulse)
                    if (!actionClipKey && player._lastFireTimeSec != null) {
                        const fireDt = curTimeSec - player._lastFireTimeSec;
                        if (fireDt >= 0.0 && fireDt < 0.20) {
                            const fSuf = (stance === "prone") ? "fire_prone" : "fire_stand";
                            const cand = `up_${grip}_${fSuf}`;
                            if (this.clips[cand]) {
                                actionClipKey = cand;
                                actionPhase = fireDt / 0.20;
                            }
                        }
                    }

                    // Smooth state cross-fade (0.16s) when primary locomotion clip switches
                    if (primaryLowKey !== st.curLowKey) {
                        st.prevLowKey = st.curLowKey;
                        st.curLowKey = primaryLowKey;
                        st.lowSwitchTime = curTimeSec;
                    }

                    const idlePhase = (curTimeSec * 0.45 + pid * 0.29) % 1.0;
                    const activeLowPhase = (hSpeed >= 0.20) ? st.stridePhase : idlePhase;

                    lowClipA = this.clips[primaryLowKey] || this.clips.stand;
                    lowPhaseA = activeLowPhase;

                    const fadeDt = curTimeSec - st.lowSwitchTime;
                    if (fadeDt >= 0.0 && fadeDt < 0.16 && st.prevLowKey !== st.curLowKey && this.clips[st.prevLowKey]) {
                        lowClipB = lowClipA;
                        lowPhaseB = lowPhaseA;
                        lowClipA = this.clips[st.prevLowKey];
                        lowPhaseA = st.stridePhase;
                        lowBlend = fadeDt / 0.16;
                    } else if (secondaryLowKey && this.clips[secondaryLowKey] && diagBlend > 0.02) {
                        lowClipB = this.clips[secondaryLowKey];
                        lowPhaseB = st.stridePhase;
                        lowBlend = diagBlend;
                    }

                    if (actionClipKey && this.clips[actionClipKey]) {
                        upClipA = this.clips[primaryUpKey] || this.clips[`up_${grip}_stand`];
                        upPhaseA = (hSpeed >= 0.30) ? st.stridePhase : idlePhase;
                        upClipB = this.clips[actionClipKey];
                        upPhaseB = actionPhase;
                        upBlend = actionBlend;
                    } else {
                        if (!this.clips[primaryUpKey]) primaryUpKey = `up_${grip}_stand`;
                        upClipA = this.clips[primaryUpKey] || this.clips.up_rifle_stand;
                        upPhaseA = (hSpeed >= 0.30) ? st.stridePhase : idlePhase;
                    }
                }
            }

            // Snapshot-based continuous cross-fade whenever discrete animation state changes (posture, locomotion, action, grip)
            const poseSig = `${lowClipA ? lowClipA.key : ""}|${upClipB ? upClipB.key : (upClipA ? upClipA.key : "")}|${grip}`;
            if (st.lastPoseSig === null) {
                st.lastPoseSig = poseSig;
            } else if (poseSig !== st.lastPoseSig) {
                if (st.hasLastLocal) {
                    st.blendFromPos.set(st.lastLocalPos);
                    st.blendFromRot.set(st.lastLocalRot);
                    st.poseBlendStart = curTimeSec;
                    st.poseBlendDur = 0.14;
                }
                st.lastPoseSig = poseSig;
            }
            let poseBlendW = 1.0;
            if (st.hasLastLocal && st.poseBlendDur > 0.001) {
                const pbDt = curTimeSec - st.poseBlendStart;
                if (pbDt >= 0.0 && pbDt < st.poseBlendDur) {
                    const u = pbDt / st.poseBlendDur;
                    poseBlendW = u * u * (3.0 - 2.0 * u);
                }
            }

            const yawTwistRad = Math.max(-0.24, Math.min(0.24, -st.omegaYaw * 0.0018));
            const stanceEyeH2 = (stance === "prone") ? 0.35 : ((stance === "crouch") ? 1.00 : 1.38);
            const curPredAim = (typeof window.getPlayerAimState === "function")
                ? window.getPlayerAimState(pid, curTimeSec, posX, floorY + stanceEyeH2, posZ)
                : null;
            let aimPitchRad = curPredAim
                ? Math.max(-0.55, Math.min(0.65, curPredAim.pitchRad + (curPredAim.recoilDeg || 0) * Math.PI / 180.0))
                : 0.0;
            // Crouch pelvis tilt compensation: PR's `up_<grip>_zoom` / `_zoom_fire` / `_fire_stand` clips are authored
            // for standing pelvis (-8.6 deg), whereas `crouchstill` tilts pelvis +11.7 deg (+17.7 deg net skyward pitch).
            // Subtract exact -0.40 rad (accounting for ~35 deg ADS torso yaw projection) * upBlend -> 0.0 deg dead-level!
            if (stance === "crouch" && upClipB && upBlend > 0.01) {
                const uk = upClipB.key || "";
                if (uk.endsWith("_zoom") || uk.endsWith("_zoom_fire") || uk.endsWith("_fire_stand")) {
                    aimPitchRad -= 0.40 * upBlend;
                }
            }
            this._evaluateLayeredWorldBF2(
                lowClipA, lowPhaseA, lowClipB, lowPhaseB, lowBlend,
                upClipA, upPhaseA, upClipB, upPhaseB, upBlend,
                yawTwistRad, this._worldMats, proneHealEnv, st, poseBlendW, aimPitchRad
            );

            // Cache live world pose so if this soldier dies on the next tick, Verlet ragdoll starts from exact pose!
            st.lastAlivePoseWorld.set(this._worldMats);
            st.hasLastAlivePose = true;

            const slot = this.activeSlotCount++;
            this._packWorldBF2IntoSlot(this._worldMats, groundYOffset, slot, this._frameWeaponMat, hideHead);
            if (gl) this.uploadSlotRow(gl, slot);
            // Live head bone (47) position in soldier-local WebGL space for authentic 1PV eye placement
            const hOff = 47 * 16;
            const headLocal = [
                this._worldMats[hOff + 12],
                this._worldMats[hOff + 13] - groundYOffset + 0.05,
                -this._worldMats[hOff + 14]
            ];
            if (!hideHead) {
                const rowOff = slot * FLOATS_PER_ROW;
                st.cachedRow.set(this.paletteData.subarray(rowOff, rowOff + FLOATS_PER_ROW));
                st.cachedWeapMat.set(this._frameWeaponMat);
                st.cachedHeadLocal = headLocal;
                st.hasCachedRow = true;
                st.lastEvalTime = curTimeSec;
                st.lastEvalStance = stance;
                st.lastEvalGrip = gripName;
                return {
                    slot,
                    weaponMat: st.cachedWeapMat,
                    headLocal
                };
            }
            st.cachedWeapMat.set(this._frameWeaponMat);
            return {
                slot,
                weaponMat: st.cachedWeapMat,
                headLocal
            };
        }

        // =====================================================================
        // Authentic BF2 13-Particle Verlet Ragdoll (`ragdollinit.con` + `ragdollconstraints.inc`)
        // =====================================================================
        _ensureRagdollTrajectorySolved(player, dState, posX, posY, posZ, floorY, rotDeg) {
            if (dState._ragSolved) return;
            dState._ragSolved = true;

            const pid = Number(player.id) || 0;
            const st = this._getOrCreateState(pid);
            const seed = (dState.seed >>> 0) || (((pid + 1) * 2654435761) >>> 0);

            // 1. Establish initial 80-bone BF2 world pose at the instant of death
            if (st.hasLastAlivePose && st.lastTime !== null && Math.abs(dState.deathTimeSec - st.lastTime) < 0.8) {
                this._ragInitWorld.set(st.lastAlivePoseWorld);
            } else {
                // Reconstruct authentic pose at death (e.g. running vs standing vs crouched with randomized stride phase!)
                const initPhase = hashFloat(seed, 20);
                const initSpd = Math.hypot(st.vx, st.vz);
                const lowKey = (initSpd > 4.2) ? "sprint" : ((initSpd > 1.5) ? "runforward" : "stand");
                this._evaluateLayeredWorldBF2(
                    this.clips[lowKey] || this.clips.stand, initPhase, null, 0, 0,
                    this.clips.up_unarmed_stand || this.clips.up_rifle_stand, initPhase, null, 0, 0,
                    0.0, this._ragInitWorld
                );
            }

            const initW = this._ragInitWorld;
            const groundOffset = this.groundY.stand; // -0.992
            const yawRad = -(rotDeg * Math.PI / 180.0);
            const cy = Math.cos(yawRad), sy = Math.sin(yawRad);

            // Transform a BF2 bone origin (bx, by, bz) into WebGL world space `(wx, wy, wz)` where wz_map = -wz_gl
            // In entities3d: worldPos_gl = [posX, floorY, -posZ] + R_y(yawRad) * [bx, by - groundOffset, -bz]
            const bf2BoneToWorld = (boneId, outArr, oIdx) => {
                const lx = initW[boneId * 16 + 12];
                const ly = initW[boneId * 16 + 13] - groundOffset;
                const lz = -initW[boneId * 16 + 14];
                // gl-matrix rotateY(yawRad): x' = lx * cy + lz * sy, z_gl' = -lx * sy + lz * cy -> mapZ = posZ - z_gl'
                const wx = posX + (lx * cy + lz * sy);
                const wy = floorY + ly;
                const zGl = -lx * sy + lz * cy;
                const mapZ = posZ - zGl;
                outArr[oIdx] = wx;
                outArr[oIdx + 1] = wy;
                outArr[oIdx + 2] = mapZ;
            };

            // 13 BF2 Ragdoll Particles from `ragdollinit.con`:
            // 0:1(LHip), 1:2(LKnee), 2:4(LFoot), 3:6(RHip), 4:7(RKnee), 5:9(RFoot),
            // 6:15(LSh), 7:16(LElb), 8:19(LWrist), 9:31(RSh), 10:32(RElb), 11:34(RWrist), 12:47(Head)
            const pBones = [1, 2, 4, 6, 7, 9, 15, 16, 19, 31, 32, 34, 47];
            const invMass = [
                1 / 8, 1 / 8, 1 / 8,
                1 / 8, 1 / 10, 1 / 10,
                1 / 10, 1 / 6, 1 / 6,
                1 / 14, 1 / 14, 1 / 14,
                1 / 4
            ];
            const radii = [
                0.11, 0.08, 0.07,
                0.11, 0.08, 0.07,
                0.11, 0.07, 0.06,
                0.11, 0.07, 0.06,
                0.12
            ];
            const N = 13;
            const boneToP = {};
            for (let k = 0; k < N; k++) boneToP[pBones[k]] = k;

            const cur = new Float32Array(N * 3);
            const prev = new Float32Array(N * 3);
            const initWorldPos = new Float32Array(N * 3);
            for (let k = 0; k < N; k++) {
                bf2BoneToWorld(pBones[k], cur, k * 3);
                initWorldPos.set(cur.subarray(k * 3, k * 3 + 3), k * 3);
            }

            // Build exact distance constraints from `ragdollconstraints.inc`
            const rawPairs = (this.ragdollSpec && this.ragdollSpec.distConstraints) ? this.ragdollSpec.distConstraints : [
                [1, 2], [47, 1], [47, 6], [6, 31], [7, 9], [6, 7], [2, 4],
                [32, 34], [31, 32], [16, 19], [15, 16], [1, 31], [6, 15],
                [1, 15], [15, 31], [47, 31], [47, 15], [6, 1]
            ];
            const distCons = [];
            for (let i = 0; i < rawPairs.length; i++) {
                const ia = boneToP[rawPairs[i][0]];
                const ib = boneToP[rawPairs[i][1]];
                if (ia === undefined || ib === undefined) continue;
                const dx = cur[ib * 3] - cur[ia * 3];
                const dy = cur[ib * 3 + 1] - cur[ia * 3 + 1];
                const dz = cur[ib * 3 + 2] - cur[ia * 3 + 2];
                const rest = Math.hypot(dx, dy, dz);
                if (rest > 1e-4) distCons.push({ a: ia, b: ib, rest });
            }

            // Limb extension & body self-collision clearances (prevents legs/arms contorting inside torso/pelvis!)
            const minSpanCons = [
                // Hip -> Foot >= 0.84 * full leg length (stays extended outward, never folds into a crumpled ball!)
                { a: 0, b: 2, minLen: Math.hypot(cur[6] - cur[0], cur[7] - cur[1], cur[8] - cur[2]) * 0.84 },
                { a: 3, b: 5, minLen: Math.hypot(cur[15] - cur[9], cur[16] - cur[10], cur[17] - cur[11]) * 0.84 },
                // Shoulder -> Wrist >= 0.78 * full arm length (arms extend naturally outward, never folded inside chest!)
                { a: 6, b: 8, minLen: Math.hypot(cur[24] - cur[18], cur[25] - cur[19], cur[26] - cur[20]) * 0.78 },
                { a: 9, b: 11, minLen: Math.hypot(cur[33] - cur[27], cur[34] - cur[28], cur[35] - cur[29]) * 0.78 },
                // Left/Right limb separation (no leg or arm tangling)
                { a: 1, b: 4, minLen: 0.26 }, // L-Knee <-> R-Knee
                { a: 2, b: 5, minLen: 0.34 }, // L-Foot <-> R-Foot
                { a: 7, b: 10, minLen: 0.44 }, // L-Elbow <-> R-Elbow
                { a: 8, b: 11, minLen: 0.56 }, // L-Wrist <-> R-Wrist
                // Self-collision against torso/pelvis/head (prevents folding in half or clipping limbs into body!)
                { a: 2, b: 6, minLen: 0.88 }, { a: 5, b: 9, minLen: 0.88 }, // Feet <-> Shoulders
                { a: 2, b: 12, minLen: 1.08 }, { a: 5, b: 12, minLen: 1.08 }, // Feet <-> Head
                { a: 1, b: 6, minLen: 0.56 }, { a: 4, b: 9, minLen: 0.56 }, // Knees <-> Shoulders
                { a: 1, b: 12, minLen: 0.76 }, { a: 4, b: 12, minLen: 0.76 }, // Knees <-> Head
                { a: 8, b: 0, minLen: 0.36 }, { a: 11, b: 3, minLen: 0.36 }, // Wrists <-> Hips
                { a: 8, b: 9, minLen: 0.52 }, { a: 11, b: 6, minLen: 0.52 }, // Wrists <-> Opposite Shoulders
                { a: 8, b: 12, minLen: 0.34 }, { a: 11, b: 12, minLen: 0.34 }, // Wrists <-> Head
                { a: 7, b: 9, minLen: 0.44 }, { a: 10, b: 6, minLen: 0.44 } // Elbows <-> Opposite Shoulders
            ];

            // Initial velocities: carry soldier inertia + classic BF2 upward micro-hop + hit/blast impulse + per-bone organic scatter
            const dt = 1.0 / 60.0;
            let baseVx = Math.max(-5.5, Math.min(5.5, st.vx * 0.72));
            let baseVy = Math.max(-3.0, Math.min(3.5, st.vy * 0.50));
            let baseVz = Math.max(-5.5, Math.min(5.5, st.vz * 0.72));

            // Check if killed by a nearby explosion (radial blast impulse, capped BF2-style so bodies don't fly into orbit)
            let blastDirX = 0, blastDirZ = 0, blastStrength = 0;
            if (typeof ExplosiveDetonations !== "undefined" && ExplosiveDetonations.length > 0) {
                for (let k = ExplosiveDetonations.length - 1; k >= 0; k--) {
                    const ex = ExplosiveDetonations[k];
                    if (Math.abs(ex.t - dState.deathTimeSec) <= 0.45) {
                        const dx = posX - ex.x;
                        const dz = posZ - ex.z;
                        const d = Math.hypot(dx, dz);
                        if (d < ex.radius * 1.25) {
                            const falloff = Math.max(0.25, 1.0 - d / (ex.radius * 1.25));
                            blastStrength = 2.2 + 2.0 * falloff;
                            if (d > 0.05) { blastDirX = dx / d; blastDirZ = dz / d; }
                            else {
                                const ra = hashFloat(seed, 1) * Math.PI * 2.0;
                                blastDirX = Math.cos(ra); blastDirZ = Math.sin(ra);
                            }
                            break;
                        }
                    }
                }
            }

            // Bullet / fall direction with rich randomized scatter so 100 identical kills fall uniquely
            let impAng = hashFloat(seed, 2) * Math.PI * 2.0;
            let impMag = 1.15 + 1.35 * hashFloat(seed, 3);
            if (blastStrength > 0.01) {
                impAng = Math.atan2(blastDirX, blastDirZ) + (hashFloat(seed, 4) - 0.5) * 0.55;
                impMag = blastStrength;
            } else if (dState.hasDir) {
                impAng = Math.atan2(dState.dirX, dState.dirZ) + (hashFloat(seed, 4) - 0.5) * 1.35;
            }
            const impX = Math.sin(impAng) * impMag;
            const impZ = Math.cos(impAng) * impMag;
            // Classic BF2 tiny upward death pop (1.1..2.2 m/s against g=-14 -> ~6..17cm subtle hop!)
            const hopVy = 1.15 + 1.05 * hashFloat(seed, 5) + (blastStrength > 0 ? 0.85 : 0.0);

            // Pick a randomized upper-body impact target + 4-limb outward spread bias (keeps full per-corpse randomness!)
            const hitGroup = Math.floor(hashFloat(seed, 6) * 5);
            const rYaw = (rotDeg || 0) * Math.PI / 180.0;
            const rRightX = Math.cos(rYaw), rRightZ = -Math.sin(rYaw);
            for (let k = 0; k < N; k++) {
                let mult = 0.65;
                if (hitGroup === 0 && (k === 6 || k === 9 || k === 12)) mult = 1.45; // Upper chest knockback
                else if (hitGroup === 1 && (k === 6 || k === 7 || k === 8)) mult = 1.85; // Left shoulder spin
                else if (hitGroup === 2 && (k === 9 || k === 10 || k === 11)) mult = 1.85; // Right shoulder spin
                else if (hitGroup === 3 && k === 12) mult = 1.75; // Headshot snap
                else if (hitGroup === 4 && (k === 0 || k === 3)) mult = 1.55; // Pelvis/leg sweep

                // Gentle 4-direction outward splay for limbs (left arm -right, right arm +right, legs slightly splayed)
                let splayX = 0.0, splayZ = 0.0;
                const splayRnd = 0.55 + 0.65 * hashFloat(seed, 50 + k);
                if (k === 7 || k === 8) { splayX = -rRightX * 0.85 * splayRnd; splayZ = -rRightZ * 0.85 * splayRnd; }
                else if (k === 10 || k === 11) { splayX = rRightX * 0.85 * splayRnd; splayZ = rRightZ * 0.85 * splayRnd; }
                else if (k === 1 || k === 2) { splayX = -rRightX * 0.45 * splayRnd; splayZ = -rRightZ * 0.45 * splayRnd; }
                else if (k === 4 || k === 5) { splayX = rRightX * 0.45 * splayRnd; splayZ = rRightZ * 0.45 * splayRnd; }

                const jx = (hashFloat(seed, 10 + k * 3) - 0.5) * 1.15;
                const jy = (hashFloat(seed, 11 + k * 3) - 0.5) * 0.55;
                const jz = (hashFloat(seed, 12 + k * 3) - 0.5) * 1.15;

                const vx = baseVx + impX * mult + splayX + jx;
                const vy = baseVy + hopVy * (k >= 6 ? 1.05 : 0.75) + jy;
                const vz = baseVz + impZ * mult + splayZ + jz;

                prev[k * 3]     = cur[k * 3]     - vx * dt;
                prev[k * 3 + 1] = cur[k * 3 + 1] - vy * dt;
                prev[k * 3 + 2] = cur[k * 3 + 2] - vz * dt;
            }

            // Ground height query helper (terrain + building roofs/floors)
            const hasHm = (typeof heightmap !== "undefined" && heightmap && heightmap.initialized);
            const hasSupport = (typeof buildingHeightmap !== "undefined" && buildingHeightmap && buildingHeightmap.loaded);
            const sampleFloor = (wx, wy, wz) => {
                const th = hasHm ? heightmap.getHeightFromCoords(wx, wz) : floorY;
                if (hasSupport) {
                    const sh = buildingHeightmap.getSupportSurfaceY(wx, wy + 0.35, wz, th);
                    return Math.max(th, sh);
                }
                return th;
            };

            // Pre-simulate 1.80s (108 steps @ 60 Hz, recording 23 snapshots every 4 steps = 0.066s)
            const TOTAL_STEPS = 108;
            const SNAP_STRIDE = 4;
            const NUM_SNAPS = Math.floor(TOTAL_STEPS / SNAP_STRIDE) + 1;
            const snaps = new Float32Array(NUM_SNAPS * N * 3);
            snaps.set(cur, 0);

            const gravity = (this.ragdollSpec && this.ragdollSpec.gravity) ? this.ragdollSpec.gravity : -14.0;
            const gStep = gravity * dt * dt;

            for (let step = 1; step <= TOTAL_STEPS; step++) {
                // Verlet integration
                for (let k = 0; k < N; k++) {
                    const idx = k * 3;
                    const cx = cur[idx], cyP = cur[idx + 1], cz = cur[idx + 2];
                    const vx = (cx - prev[idx]) * 0.988;
                    const vy = (cyP - prev[idx + 1]) * 0.988;
                    const vz = (cz - prev[idx + 2]) * 0.988;
                    prev[idx] = cx; prev[idx + 1] = cyP; prev[idx + 2] = cz;
                    cur[idx]     = cx + vx;
                    cur[idx + 1] = cyP + vy + gStep;
                    cur[idx + 2] = cz + vz;
                }

                // 6 PBD constraint relaxation iterations
                for (let it = 0; it < 6; it++) {
                    // Exact stick constraints
                    for (let c = 0; c < distCons.length; c++) {
                        const dc = distCons[c];
                        const ia = dc.a * 3, ib = dc.b * 3;
                        const dx = cur[ib] - cur[ia];
                        const dy = cur[ib + 1] - cur[ia + 1];
                        const dz = cur[ib + 2] - cur[ia + 2];
                        const d = Math.hypot(dx, dy, dz);
                        if (d < 1e-6) continue;
                        const wSum = invMass[dc.a] + invMass[dc.b];
                        const diff = (d - dc.rest) / (d * wSum);
                        const wa = invMass[dc.a] * diff;
                        const wb = invMass[dc.b] * diff;
                        cur[ia]     += dx * wa; cur[ia + 1] += dy * wa; cur[ia + 2] += dz * wa;
                        cur[ib]     -= dx * wb; cur[ib + 1] -= dy * wb; cur[ib + 2] -= dz * wb;
                    }

                    // Minimum extension / separation constraints (keeps body sprawled & extended, never crumpled)
                    for (let c = 0; c < minSpanCons.length; c++) {
                        const mc = minSpanCons[c];
                        const ia = mc.a * 3, ib = mc.b * 3;
                        const dx = cur[ib] - cur[ia];
                        const dy = cur[ib + 1] - cur[ia + 1];
                        const dz = cur[ib + 2] - cur[ia + 2];
                        const d = Math.hypot(dx, dy, dz);
                        if (d < mc.minLen && d > 1e-5) {
                            const wSum = invMass[mc.a] + invMass[mc.b];
                            const diff = (d - mc.minLen) / (d * wSum) * 0.65;
                            const wa = invMass[mc.a] * diff;
                            const wb = invMass[mc.b] * diff;
                            cur[ia]     += dx * wa; cur[ia + 1] += dy * wa; cur[ia + 2] += dz * wa;
                            cur[ib]     -= dx * wb; cur[ib + 1] -= dy * wb; cur[ib + 2] -= dz * wb;
                        }
                    }

                    // Anatomical knee hinge constraint: prevent reverse hyperextension relative to torso forward!
                    // Torso forward in world space: cross(side = RSh - LSh, up = midSh - midHip)
                    const upX = 0.5 * (cur[6 * 3] + cur[9 * 3] - cur[0] - cur[9]);
                    const upY = 0.5 * (cur[6 * 3 + 1] + cur[9 * 3 + 1] - cur[1] - cur[10]);
                    const upZ = 0.5 * (cur[6 * 3 + 2] + cur[9 * 3 + 2] - cur[2] - cur[11]);
                    const sdX = cur[9 * 3] - cur[6 * 3];
                    const sdY = cur[9 * 3 + 1] - cur[6 * 3 + 1];
                    const sdZ = cur[9 * 3 + 2] - cur[6 * 3 + 2];
                    // In world coords (X east, Y up, Z north), soldier facing +Z has RSh at +X, LSh at -X -> cross(up, side) = +Z forward!
                    let tfX = upY * sdZ - upZ * sdY;
                    let tfY = upZ * sdX - upX * sdZ;
                    let tfZ = upX * sdY - upY * sdX;
                    const tfL = Math.hypot(tfX, tfY, tfZ);
                    if (tfL > 1e-4) {
                        tfX /= tfL; tfY /= tfL; tfZ /= tfL;
                        // Knees (1=LKnee between 0,2; 4=RKnee between 3,5) must stay >= -0.02m on +torsoFwd side of mid(hip, foot)!
                        for (let leg = 0; leg < 2; leg++) {
                            const iHip = (leg === 0 ? 0 : 3) * 3;
                            const iKnee = (leg === 0 ? 1 : 4) * 3;
                            const iFoot = (leg === 0 ? 2 : 5) * 3;
                            const mx = 0.5 * (cur[iHip] + cur[iFoot]);
                            const my = 0.5 * (cur[iHip + 1] + cur[iFoot + 1]);
                            const mz = 0.5 * (cur[iHip + 2] + cur[iFoot + 2]);
                            const proj = (cur[iKnee] - mx) * tfX + (cur[iKnee + 1] - my) * tfY + (cur[iKnee + 2] - mz) * tfZ;
                            if (proj < 0.01) {
                                const push = (0.01 - proj) * 0.75;
                                cur[iKnee]     += tfX * push;
                                cur[iKnee + 1] += tfY * push;
                                cur[iKnee + 2] += tfZ * push;
                            }
                        }
                    }

                    // Terrain + Building Floor Collision & Ground Friction
                    for (let k = 0; k < N; k++) {
                        const idx = k * 3;
                        const minH = sampleFloor(cur[idx], cur[idx + 1], cur[idx + 2]) + radii[k];
                        if (cur[idx + 1] < minH) {
                            cur[idx + 1] = minH;
                            if (it === 5) {
                                // Apply BF2 ground contact friction (`0.72` per step -> natural short slide to rest!)
                                prev[idx]     = cur[idx]     - (cur[idx]     - prev[idx])     * 0.76;
                                prev[idx + 2] = cur[idx + 2] - (cur[idx + 2] - prev[idx + 2]) * 0.76;
                                if (prev[idx + 1] < minH) prev[idx + 1] = minH;
                            }
                        }
                    }
                }

                if (step % SNAP_STRIDE === 0) {
                    const sIdx = (step / SNAP_STRIDE) * N * 3;
                    snaps.set(cur, sIdx);
                }
            }

            dState._ragAnchorX = posX;
            dState._ragAnchorFloorY = floorY;
            dState._ragAnchorZ = posZ;
            dState._ragSnaps = snaps;
            dState._ragNumSnaps = NUM_SNAPS;
            dState._ragSnapDt = SNAP_STRIDE * dt;
            dState._ragTotalDur = TOTAL_STEPS * dt;
            dState._ragInitPoseBF2 = new Float32Array(initW);
            dState._ragSettledPalette = null;
        }

        // Reconstruct all 80 BF2 bone matrices from the 13 simulated particles (`ragDoll.toSkeleton` + `lockBone`)
        _reconstructRagdollSkeletonBF2(dState, worldParticles13, anchorX, anchorFloorY, anchorZ, outWorldBF2) {
            const initW = dState._ragInitPoseBF2;
            const groundOffset = this.groundY.stand;
            const pBones = [1, 2, 4, 6, 7, 9, 15, 16, 19, 31, 32, 34, 47];

            // Convert world particle `(wx, wy, mapZ)` into canonical identity-yaw BF2 space `(bx, by, bz)`:
            // Since deadMatrix is positioned at `[anchorX, anchorFloorY, -anchorZ]` with yaw = 0:
            //   wx = anchorX + bx  => bx = wx - anchorX
            //   wy = anchorFloorY + (by - groundOffset) => by = (wy - anchorFloorY) + groundOffset
            //   z_gl = -mapZ = -anchorZ + (-bz) => bz = mapZ - anchorZ
            const P = new Float32Array(13 * 3);
            for (let k = 0; k < 13; k++) {
                P[k * 3]     = worldParticles13[k * 3]     - anchorX;
                P[k * 3 + 1] = (worldParticles13[k * 3 + 1] - anchorFloorY) + groundOffset;
                P[k * 3 + 2] = worldParticles13[k * 3 + 2] - anchorZ;
            }

            // Initial particle positions in `initW` BF2 space
            const P0 = new Float32Array(13 * 3);
            for (let k = 0; k < 13; k++) {
                const b = pBones[k] * 16;
                P0[k * 3]     = initW[b + 12];
                P0[k * 3 + 1] = initW[b + 13];
                P0[k * 3 + 2] = initW[b + 14];
            }

            // Helper: compute orthonormal 3x3 basis [X, Y, Z] from midHip->midSh (up) and L->R (side)
            const buildTorsoBasis = (pts, out9) => {
                // 0:LHip, 3:RHip, 6:LSh, 9:RSh
                const mhx = 0.5 * (pts[0] + pts[9]), mhy = 0.5 * (pts[1] + pts[10]), mhz = 0.5 * (pts[2] + pts[11]);
                const msx = 0.5 * (pts[18] + pts[27]), msy = 0.5 * (pts[19] + pts[28]), msz = 0.5 * (pts[20] + pts[29]);
                let ux = msx - mhx, uy = msy - mhy, uz = msz - mhz;
                const ul = Math.hypot(ux, uy, uz) || 1.0;
                ux /= ul; uy /= ul; uz /= ul;

                let sx = (pts[27] - pts[18]) + (pts[9] - pts[0]);
                let sy = (pts[28] - pts[19]) + (pts[10] - pts[1]);
                let sz = (pts[29] - pts[20]) + (pts[11] - pts[2]);
                // Orthogonalize side against up
                const d = sx * ux + sy * uy + sz * uz;
                sx -= ux * d; sy -= uy * d; sz -= uz * d;
                const sl = Math.hypot(sx, sy, sz) || 1.0;
                sx /= sl; sy /= sl; sz /= sl;

                const fx = sy * uz - sz * uy;
                const fy = sz * ux - sx * uz;
                const fz = sx * uy - sy * ux;
                out9[0] = sx; out9[1] = sy; out9[2] = sz;
                out9[3] = ux; out9[4] = uy; out9[5] = uz;
                out9[6] = fx; out9[7] = fy; out9[8] = fz;
            };

            const B0 = new Float32Array(9);
            const B1 = new Float32Array(9);
            buildTorsoBasis(P0, B0);
            buildTorsoBasis(P, B1);

            // R_torso (row-vector 3x3: v1 = v0 * R_torso => R_torso = B0^T * B1)
            const RT = new Float32Array(9);
            for (let r = 0; r < 3; r++) {
                for (let c = 0; c < 3; c++) {
                    RT[r * 3 + c] = B0[0 * 3 + r] * B1[0 * 3 + c] + B0[1 * 3 + r] * B1[1 * 3 + c] + B0[2 * 3 + r] * B1[2 * 3 + c];
                }
            }

            const rotByRT = (vx, vy, vz, out3) => {
                out3[0] = vx * RT[0] + vy * RT[3] + vz * RT[6];
                out3[1] = vx * RT[1] + vy * RT[4] + vz * RT[7];
                out3[2] = vx * RT[2] + vy * RT[5] + vz * RT[8];
            };

            const mh0x = 0.5 * (P0[0] + P0[9]), mh0y = 0.5 * (P0[1] + P0[10]), mh0z = 0.5 * (P0[2] + P0[11]);
            const mh1x = 0.5 * (P[0] + P[9]),   mh1y = 0.5 * (P[1] + P[10]),   mh1z = 0.5 * (P[2] + P[11]);

            // Step A: Transform torso core bones (0=root, 11=spine2, 12=spine3, 13=torso, 14=L_collar, 30=R_collar) rigidly by R_torso around midHip
            const torsoCore = [0, 11, 12, 13, 14, 30];
            const vTmp = this._tmpVec3;
            for (let idx = 0; idx < torsoCore.length; idx++) {
                const bi = torsoCore[idx];
                const m = bi * 16;
                for (let row = 0; row < 3; row++) {
                    rotByRT(initW[m + row * 4], initW[m + row * 4 + 1], initW[m + row * 4 + 2], vTmp);
                    outWorldBF2[m + row * 4]     = vTmp[0];
                    outWorldBF2[m + row * 4 + 1] = vTmp[1];
                    outWorldBF2[m + row * 4 + 2] = vTmp[2];
                    outWorldBF2[m + row * 4 + 3] = 0.0;
                }
                rotByRT(initW[m + 12] - mh0x, initW[m + 13] - mh0y, initW[m + 14] - mh0z, vTmp);
                outWorldBF2[m + 12] = mh1x + vTmp[0];
                outWorldBF2[m + 13] = mh1y + vTmp[1];
                outWorldBF2[m + 14] = mh1z + vTmp[2];
                outWorldBF2[m + 15] = 1.0;
            }

            // Helper: align a chain of bones along simulated particle segment (pA -> pB) using R_torso as twist reference
            const alignLimbSegment = (boneList, pIdxA, pIdxB, anchorAtA) => {
                const a0x = P0[pIdxA * 3], a0y = P0[pIdxA * 3 + 1], a0z = P0[pIdxA * 3 + 2];
                const b0x = P0[pIdxB * 3], b0y = P0[pIdxB * 3 + 1], b0z = P0[pIdxB * 3 + 2];
                let d0x = b0x - a0x, d0y = b0y - a0y, d0z = b0z - a0z;
                const l0 = Math.hypot(d0x, d0y, d0z) || 1.0;
                d0x /= l0; d0y /= l0; d0z /= l0;

                // Carry initial segment direction by R_torso first so body roll/yaw carries twist cleanly
                const refDir = new Float32Array(3);
                rotByRT(d0x, d0y, d0z, refDir);

                const a1x = P[pIdxA * 3], a1y = P[pIdxA * 3 + 1], a1z = P[pIdxA * 3 + 2];
                const b1x = P[pIdxB * 3], b1y = P[pIdxB * 3 + 1], b1z = P[pIdxB * 3 + 2];
                let u1x = b1x - a1x, u1y = b1y - a1y, u1z = b1z - a1z;
                const l1 = Math.hypot(u1x, u1y, u1z) || 1.0;
                u1x /= l1; u1y /= l1; u1z /= l1;

                const rVec = new Float32Array(3);
                for (let k = 0; k < boneList.length; k++) {
                    const bi = boneList[k];
                    const m = bi * 16;
                    for (let row = 0; row < 3; row++) {
                        rotByRT(initW[m + row * 4], initW[m + row * 4 + 1], initW[m + row * 4 + 2], rVec);
                        rotateVecByShortestArc(rVec[0], rVec[1], rVec[2], refDir[0], refDir[1], refDir[2], u1x, u1y, u1z, vTmp, 0);
                        outWorldBF2[m + row * 4]     = vTmp[0];
                        outWorldBF2[m + row * 4 + 1] = vTmp[1];
                        outWorldBF2[m + row * 4 + 2] = vTmp[2];
                        outWorldBF2[m + row * 4 + 3] = 0.0;
                    }
                    if (k === 0 && anchorAtA) {
                        outWorldBF2[m + 12] = a1x;
                        outWorldBF2[m + 13] = a1y;
                        outWorldBF2[m + 14] = a1z;
                    } else {
                        rotByRT(initW[m + 12] - a0x, initW[m + 13] - a0y, initW[m + 14] - a0z, rVec);
                        rotateVecByShortestArc(rVec[0], rVec[1], rVec[2], refDir[0], refDir[1], refDir[2], u1x, u1y, u1z, vTmp, 0);
                        outWorldBF2[m + 12] = a1x + vTmp[0];
                        outWorldBF2[m + 13] = a1y + vTmp[1];
                        outWorldBF2[m + 14] = a1z + vTmp[2];
                    }
                    outWorldBF2[m + 15] = 1.0;
                }
            };

            // Step B: Align all 4 limbs + neck/head from the 13 BF2 Verlet particles!
            alignLimbSegment([1], 0, 1, true);          // Left thigh (1 -> 2)
            alignLimbSegment([2, 3], 1, 2, true);       // Left knee & shin (2 -> 4)
            alignLimbSegment([6], 3, 4, true);          // Right thigh (6 -> 7)
            alignLimbSegment([7, 8], 4, 5, true);       // Right knee & shin (7 -> 9)
            alignLimbSegment([15], 6, 7, true);         // Left upper arm (15 -> 16)
            alignLimbSegment([16, 17, 18], 7, 8, true); // Left forearm (16 -> 19)
            alignLimbSegment([31], 9, 10, true);        // Right upper arm (31 -> 32)
            alignLimbSegment([32, 33], 10, 11, true);   // Right forearm (32 -> 34)

            // Neck & Head: align from torso(13) -> Head particle (12: bone 47)
            {
                const t0x = initW[13 * 16 + 12], t0y = initW[13 * 16 + 13], t0z = initW[13 * 16 + 14];
                const h0x = P0[12 * 3], h0y = P0[12 * 3 + 1], h0z = P0[12 * 3 + 2];
                let d0x = h0x - t0x, d0y = h0y - t0y, d0z = h0z - t0z;
                const l0 = Math.hypot(d0x, d0y, d0z) || 1.0;
                d0x /= l0; d0y /= l0; d0z /= l0;
                const refDir = new Float32Array(3);
                rotByRT(d0x, d0y, d0z, refDir);

                const t1x = outWorldBF2[13 * 16 + 12], t1y = outWorldBF2[13 * 16 + 13], t1z = outWorldBF2[13 * 16 + 14];
                const h1x = P[12 * 3], h1y = P[12 * 3 + 1], h1z = P[12 * 3 + 2];
                let u1x = h1x - t1x, u1y = h1y - t1y, u1z = h1z - t1z;
                const l1 = Math.hypot(u1x, u1y, u1z) || 1.0;
                u1x /= l1; u1y /= l1; u1z /= l1;

                const rVec = new Float32Array(3);
                const headChain = [45, 46, 47];
                for (let k = 0; k < headChain.length; k++) {
                    const bi = headChain[k];
                    const m = bi * 16;
                    for (let row = 0; row < 3; row++) {
                        rotByRT(initW[m + row * 4], initW[m + row * 4 + 1], initW[m + row * 4 + 2], rVec);
                        rotateVecByShortestArc(rVec[0], rVec[1], rVec[2], refDir[0], refDir[1], refDir[2], u1x, u1y, u1z, vTmp, 0);
                        outWorldBF2[m + row * 4]     = vTmp[0];
                        outWorldBF2[m + row * 4 + 1] = vTmp[1];
                        outWorldBF2[m + row * 4 + 2] = vTmp[2];
                        outWorldBF2[m + row * 4 + 3] = 0.0;
                    }
                    if (bi === 47) {
                        outWorldBF2[m + 12] = h1x;
                        outWorldBF2[m + 13] = h1y;
                        outWorldBF2[m + 14] = h1z;
                    } else {
                        rotByRT(initW[m + 12] - t0x, initW[m + 13] - t0y, initW[m + 14] - t0z, rVec);
                        rotateVecByShortestArc(rVec[0], rVec[1], rVec[2], refDir[0], refDir[1], refDir[2], u1x, u1y, u1z, vTmp, 0);
                        outWorldBF2[m + 12] = t1x + vTmp[0];
                        outWorldBF2[m + 13] = t1y + vTmp[1];
                        outWorldBF2[m + 14] = t1z + vTmp[2];
                    }
                    outWorldBF2[m + 15] = 1.0;
                }
            }

            // Step C: `ragDoll.lockBone` — propagate exact child local transforms for hands/fingers, wrists, feet/toes, face/jaw, and mesh attachments
            const driven = new Uint8Array(BONE_COUNT);
            const drivenIds = [0, 1, 2, 3, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 30, 31, 32, 33, 45, 46, 47];
            for (let i = 0; i < drivenIds.length; i++) driven[drivenIds[i]] = 1;

            // Pin wrist roots (19, 34) and ankle roots (4, 9) at exact simulated particle positions while inheriting forearm/shin rotation!
            const copyRotAndPin = (bi, parentBi, pIdx) => {
                const m = bi * 16, pm = parentBi * 16;
                outWorldBF2.set(outWorldBF2.subarray(pm, pm + 12), m);
                outWorldBF2[m + 12] = P[pIdx * 3];
                outWorldBF2[m + 13] = P[pIdx * 3 + 1];
                outWorldBF2[m + 14] = P[pIdx * 3 + 2];
                outWorldBF2[m + 15] = 1.0;
                driven[bi] = 1;
            };
            copyRotAndPin(4, 3, 2);    // left_foot at P[2]
            copyRotAndPin(9, 8, 5);    // right_foot at P[5]
            copyRotAndPin(19, 18, 8);  // left_wrist1 at P[8]
            copyRotAndPin(34, 33, 11); // right_ullna at P[11]

            // All remaining leaf/finger/toe/face bones follow their parent via restLocalMats in topological order!
            for (let bi = 0; bi < BONE_COUNT; bi++) {
                if (driven[bi]) continue;
                const p = this.boneParents[bi];
                if (p >= 0) {
                    mulMat4Affine(outWorldBF2, bi * 16, this.restLocalMats, bi * 16, outWorldBF2, p * 16);
                } else {
                    outWorldBF2.set(this.restLocalMats.subarray(bi * 16, bi * 16 + 16), bi * 16);
                }
                driven[bi] = 1;
            }
        }

        // Evaluate a DEAD soldier's Verlet ragdoll at `curTimeSec`, returning `{ slot, anchorX, anchorFloorY, anchorZ }`
        evaluateDeadSoldierRagdoll(player, dState, curTimeSec, posX, posY, posZ, floorY, rotDeg, gl = null) {
            if (!this.ready || this.activeSlotCount >= MAX_SKINNED_SLOTS) return null;

            // Fallback synthetic death record if player joined already dead without a timeline record
            if (!dState) {
                if (!player._fallbackDeathRec) {
                    const pid = Number(player.id) || 0;
                    player._fallbackDeathRec = {
                        deathTimeSec: Math.max(0, curTimeSec - 5.0),
                        reviveTimeSec: 1e9,
                        hasDir: false, dirX: 0, dirZ: 0,
                        seed: (((pid + 1) * 73856093) ^ 0x5bd1e995) >>> 0
                    };
                }
                dState = player._fallbackDeathRec;
            }

            this._ensureRagdollTrajectorySolved(player, dState, posX, posY, posZ, floorY, rotDeg);

            const elapsed = Math.max(0.0, curTimeSec - dState.deathTimeSec);
            const slot = this.activeSlotCount++;

            // Fast path: once settled (`elapsed >= dState._ragTotalDur`), copy cached 960-float GPU row in 0.000 ms!
            if (elapsed >= dState._ragTotalDur && dState._ragSettledPalette) {
                this.paletteData.set(dState._ragSettledPalette, slot * FLOATS_PER_ROW);
                if (gl) this.uploadSlotRow(gl, slot);
                return {
                    slot,
                    anchorX: dState._ragAnchorX,
                    anchorFloorY: dState._ragAnchorFloorY,
                    anchorZ: dState._ragAnchorZ
                };
            }

            const snaps = dState._ragSnaps;
            const nSnaps = dState._ragNumSnaps;
            const fIdx = Math.min(nSnaps - 1, elapsed / dState._ragSnapDt);
            const s0 = Math.min(nSnaps - 1, Math.floor(fIdx));
            const s1 = Math.min(nSnaps - 1, s0 + 1);
            const frac = fIdx - s0;

            const interpP = new Float32Array(13 * 3);
            const b0 = s0 * 39, b1 = s1 * 39;
            const inv = 1.0 - frac;
            for (let k = 0; k < 39; k++) {
                interpP[k] = snaps[b0 + k] * inv + snaps[b1 + k] * frac;
            }

            this._reconstructRagdollSkeletonBF2(
                dState, interpP,
                dState._ragAnchorX, dState._ragAnchorFloorY, dState._ragAnchorZ,
                this._ragWorkWorld
            );
            this._packWorldBF2IntoSlot(this._ragWorkWorld, this.groundY.stand, slot, null);
            if (gl) this.uploadSlotRow(gl, slot);

            if (elapsed >= dState._ragTotalDur && !dState._ragSettledPalette) {
                dState._ragSettledPalette = new Float32Array(
                    this.paletteData.subarray(slot * FLOATS_PER_ROW, (slot + 1) * FLOATS_PER_ROW)
                );
            }

            return {
                slot,
                anchorX: dState._ragAnchorX,
                anchorFloorY: dState._ragAnchorFloorY,
                anchorZ: dState._ragAnchorZ
            };
        }
    }

    window.soldierAnimator = new SoldierAnimator();
})();
