/**
 * rts_ui.js — "AlcatraZ" Keyboard Trigger, WARNO/Broken Arrow Bottom Unit Deck,
 * FOB/Main Spawn Panels, PR Kit Selector & Fog/Speed Controls (ZERO EMOJIS)
 */
(function () {
    "use strict";

    class RTSUIManager {
        constructor() {
            this._triggerBuf = "";
            this._triggerLastMs = 0;
            this._root = null;
            this._selectedSoldierId = null;
            this._deckCategory = "ALL";
            this._toastMsg = "";
            this._toastUntil = 0;
            this._uiTickAccum = 0;
            this._bindTrigger();
        }

        _bindTrigger() {
            if (typeof window === "undefined") return;
            // Salted dual-hash secret verification (zero plaintext passphrase in source)
            const _h1 = (s) => {
                let h = 2166136261 >>> 0;
                const x = "pr2026#k" + s;
                for (let i = 0; i < x.length; i++) {
                    h ^= x.charCodeAt(i);
                    h = Math.imul(h, 16777619) >>> 0;
                }
                return h;
            };
            const _h2 = (s) => {
                let h = 5381 >>> 0;
                const x = s + "#9x!rt";
                for (let i = 0; i < x.length; i++) {
                    h = (Math.imul(h, 33) ^ x.charCodeAt(i)) >>> 0;
                }
                return h;
            };
            const _FULL_H1 = 1472556575;
            const _FULL_H2 = 2640235922;
            const _PREFIX_H1 = new Set([2953936715, 1435184926, 337355742, 1401071556, 464382143, 1472556575]);
            const _isSecretMatch = (s) => (_h1(s) === _FULL_H1 && _h2(s) === _FULL_H2);

            const tryLaunchSecret = (fromDialogEl = null) => {
                this._triggerBuf = "";
                this._suppressHotkeys = false;
                const hasDemo = (typeof AllFlags !== "undefined" && Object.keys(AllFlags).length > 0) ||
                                (typeof Tick_Count !== "undefined" && Tick_Count > 0) ||
                                (typeof AllPlayers !== "undefined" && Object.keys(AllPlayers).length > 0);
                if (!hasDemo) {
                    if (window.rtsDebug && typeof window.rtsDebug.launch === "function") {
                        window.rtsDebug.launch();
                        return;
                    }
                    this.showToast("Load a PR demo first before launching RTS mode");
                    return;
                }
                if (fromDialogEl) {
                    fromDialogEl.value = "";
                    try { fromDialogEl.dispatchEvent(new Event("input", { bubbles: true })); } catch (_) {}
                    try { fromDialogEl.blur(); } catch (_) {}
                }
                if (!window.RTS_ACTIVE && window.rtsEngine) {
                    window.rtsEngine.openSetupModal();
                }
            };

            window.addEventListener("keydown", (ev) => {
                if (!ev || ev.ctrlKey || ev.altKey || ev.metaKey) return;
                const targetEl = ev.target;
                const tag = (targetEl && targetEl.tagName) ? targetEl.tagName.toUpperCase() : "";

                // Secret trigger inside event dialog search input + Enter
                if (tag === "INPUT" && targetEl.id && /FilterInput$/i.test(targetEl.id)) {
                    if (ev.key === "Enter" && _isSecretMatch(String(targetEl.value || "").trim().toLowerCase())) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        tryLaunchSecret(targetEl);
                    }
                    return;
                }

                if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (targetEl && targetEl.isContentEditable)) return;

                const k = (ev.key || "").toLowerCase();
                if (k.length !== 1 || k < "a" || k > "z") {
                    this._suppressHotkeys = false;
                    return;
                }

                const now = performance.now();
                if (now - this._triggerLastMs > 3000) this._triggerBuf = "";
                this._triggerLastMs = now;
                this._triggerBuf = (this._triggerBuf + k).slice(-8);

                // Suppress conflicting demo hotkeys while typing valid secret prefix (len >= 3)
                let matchedPrefix = false;
                for (let len = Math.min(8, this._triggerBuf.length); len >= 3; len--) {
                    if (_PREFIX_H1.has(_h1(this._triggerBuf.slice(-len)))) {
                        matchedPrefix = true;
                        break;
                    }
                }
                this._suppressHotkeys = matchedPrefix;

                if (_isSecretMatch(this._triggerBuf)) {
                    tryLaunchSecret(null);
                }
            }, true);
        }

        isSuppressingDemoHotkeys() {
            return !!(this._suppressHotkeys && (performance.now() - this._triggerLastMs <= 3000));
        }

        showToast(msg) {
            this._toastMsg = String(msg || "");
            this._toastUntil = performance.now() + 2600;
            const el = document.getElementById("rtsToastBanner");
            if (el) {
                el.textContent = this._toastMsg;
                el.style.display = "block";
            }
        }

        _injectStyles() {
            if (document.getElementById("rtsAlcatrazStyles")) return;
            const st = document.createElement("style");
            st.id = "rtsAlcatrazStyles";
            st.textContent = `
                #rtsUiRoot { position: fixed; inset: 0; z-index: 9000; pointer-events: none; font-family: 'Segoe UI', Arial, sans-serif; color: #e8eceb; user-select: none; }
                #rtsUiRoot * { box-sizing: border-box; }
                .rts-ptr { pointer-events: auto; }
                .rts-modal-bg { position: fixed; inset: 0; background: rgba(6, 10, 12, 0.78); display: flex; align-items: center; justify-content: center; pointer-events: auto; }
                .rts-modal-box { background: rgba(18, 26, 26, 0.97); border: 1px solid #3c5452; border-radius: 4px; width: 460px; max-width: 94vw; padding: 18px 20px; box-shadow: 0 12px 36px rgba(0,0,0,0.75); }
                .rts-title { font-size: 15px; font-weight: 700; letter-spacing: 0.6px; color: #f1f5f4; text-transform: uppercase; margin-bottom: 10px; border-bottom: 1px solid #2e403f; padding-bottom: 8px; }
                .rts-btn { background: #263837; color: #eef3f2; border: 1px solid #486360; border-radius: 3px; font-size: 11px; font-weight: 700; padding: 5px 10px; cursor: pointer; }
                .rts-btn:hover { background: #314947; border-color: #6b918d; }
                .rts-btn.active { background: #3b635e; border-color: #8cc4bd; color: #fff; }
                .rts-btn.danger { background: #5a2323; border-color: #9e4242; }
                .rts-btn.danger:hover { background: #752d2d; }
                .rts-btn.primary { background: #2b5d44; border-color: #54a87c; }
                .rts-btn.primary:hover { background: #357555; }
                .rts-btn:disabled { opacity: 0.40; cursor: not-allowed; }
                #rtsTopBar { position: fixed; top: 8px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; background: rgba(16, 24, 24, 0.92); border: 1px solid #384e4c; border-radius: 4px; padding: 6px 12px; pointer-events: auto; max-width: 98vw; flex-wrap: wrap; }
                .rts-ticket-box { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 800; padding: 2px 8px; border-radius: 3px; background: rgba(0,0,0,0.35); }
                .rts-flag-strip { display: flex; align-items: center; gap: 4px; }
                .rts-flag-pip { width: 16px; height: 16px; border-radius: 2px; border: 1px solid #222; font-size: 9px; font-weight: 800; display: flex; align-items: center; justify-content: center; color: #fff; }
                #rtsBottomDock { position: fixed; bottom: 0; left: 0; right: 0; background: rgba(14, 21, 21, 0.94); border-top: 1px solid #384e4c; padding: 6px 10px 8px 10px; pointer-events: auto; display: flex; flex-direction: column; gap: 6px; }
                #rtsDeckFilters { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
                #rtsDeckCards { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; min-height: 62px; }
                .rts-card { min-width: 122px; max-width: 138px; background: #1c2827; border: 1px solid #374b49; border-radius: 3px; padding: 5px 7px; cursor: pointer; display: flex; flex-direction: column; justify-content: space-between; gap: 3px; flex-shrink: 0; }
                .rts-card:hover { border-color: #6ea39d; background: #223130; }
                .rts-card.selected { border-color: #f0d058; background: #2a3a35; box-shadow: inset 0 0 0 1px rgba(240, 208, 88, 0.4); }
                .rts-card.dead { opacity: 0.55; border-color: #5a3434; }
                .rts-bar-bg { width: 100%; height: 4px; background: #111; border-radius: 1px; overflow: hidden; }
                .rts-bar-hp { height: 100%; background: #36cf4a; }
                .rts-bar-ammo { height: 100%; background: #d6a838; }
                #rtsSidePanel { position: fixed; right: 10px; top: 58px; width: 295px; max-height: calc(100vh - 190px); overflow-y: auto; background: rgba(16, 24, 24, 0.93); border: 1px solid #384e4c; border-radius: 4px; padding: 9px 10px; pointer-events: auto; display: none; flex-direction: column; gap: 8px; }
                #rtsContextSpawnPanel { position: fixed; left: 10px; top: 58px; width: 270px; max-height: calc(100vh - 190px); overflow-y: auto; background: rgba(16, 24, 24, 0.93); border: 1px solid #384e4c; border-radius: 4px; padding: 9px 10px; pointer-events: auto; display: none; flex-direction: column; gap: 6px; }
                #rtsToastBanner { position: fixed; top: 58px; left: 50%; transform: translateX(-50%); background: rgba(18, 28, 27, 0.95); border: 1px solid #6fa39c; color: #eef3f2; font-size: 11px; font-weight: 700; padding: 5px 12px; border-radius: 3px; display: none; pointer-events: none; }
                .rts-soldier-row { display: flex; align-items: center; justify-content: space-between; font-size: 11px; padding: 3px 5px; border-radius: 2px; background: rgba(0,0,0,0.28); cursor: pointer; border: 1px solid transparent; }
                .rts-soldier-row.active { border-color: #f0d058; background: rgba(240, 208, 88, 0.12); }
                .rts-kit-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
            `;
            document.head.appendChild(st);
        }

        ensureRoot() {
            this._injectStyles();
            if (!this._root) {
                this._root = document.createElement("div");
                this._root.id = "rtsUiRoot";
                document.body.appendChild(this._root);
            }
            return this._root;
        }

        showSetupModal(bluFac, opFac) {
            const root = this.ensureRoot();
            root.innerHTML = `
                <div class="rts-modal-bg">
                    <div class="rts-modal-box">
                        <div class="rts-title">ALCATRAZ COMMAND // PROJECT REALITY RTS</div>
                        <div style="font-size:12px; color:#b7c4c2; margin-bottom:12px;">
                            50 vs 50 Tactical Mode using the loaded demo map, AAS flags, and vehicles.<br>
                            Crew deduction: 2 players per Tank/IFV/Jet/Attack Heli, 1 per Transport/Logi/Jeep.
                        </div>
                        <div style="margin-bottom:10px; font-size:11px; font-weight:700; color:#8fb0ac;">SELECT YOUR FACTION:</div>
                        <div style="display:flex; gap:8px; margin-bottom:14px;">
                            <button id="rtsPickBlu" type="button" class="rts-btn active" style="flex:1; padding:10px; border-color:#3a7bff;">BLUFOR (${String(bluFac || "US").toUpperCase()})</button>
                            <button id="rtsPickOpf" type="button" class="rts-btn" style="flex:1; padding:10px; border-color:#ff453a;">OPFOR (${String(opFac || "RU").toUpperCase()})</button>
                        </div>
                        <div style="margin-bottom:14px; display:flex; align-items:center; justify-content:space-between; font-size:11px;">
                            <span style="font-weight:700; color:#8fb0ac;">TRANSPARENT FOG OF WAR:</span>
                            <div style="display:flex; gap:5px;">
                                <button id="rtsSetupFogBlack" type="button" class="rts-btn active">BLACK</button>
                                <button id="rtsSetupFogWhite" type="button" class="rts-btn">WHITE</button>
                            </div>
                        </div>
                        <div style="display:flex; justify-content:flex-end; gap:8px;">
                            <button id="rtsBtnCancelSetup" type="button" class="rts-btn danger">CANCEL</button>
                            <button id="rtsBtnStartGame" type="button" class="rts-btn primary" style="padding:7px 18px;">START RTS MATCH</button>
                        </div>
                    </div>
                </div>
            `;

            let chosenTeam = 2;
            let chosenFog = "black";
            const bBlu = document.getElementById("rtsPickBlu");
            const bOpf = document.getElementById("rtsPickOpf");
            const bFB = document.getElementById("rtsSetupFogBlack");
            const bFW = document.getElementById("rtsSetupFogWhite");

            bBlu.onclick = () => { chosenTeam = 2; bBlu.classList.add("active"); bOpf.classList.remove("active"); };
            bOpf.onclick = () => { chosenTeam = 1; bOpf.classList.add("active"); bBlu.classList.remove("active"); };
            bFB.onclick = () => { chosenFog = "black"; bFB.classList.add("active"); bFW.classList.remove("active"); };
            bFW.onclick = () => { chosenFog = "white"; bFW.classList.add("active"); bFB.classList.remove("active"); };
            document.getElementById("rtsBtnCancelSetup").onclick = () => { this.teardown(); };
            document.getElementById("rtsBtnStartGame").onclick = () => {
                if (window.rtsEngine) window.rtsEngine.startMatch(chosenTeam, chosenFog);
            };
        }

        mountHUD() {
            const root = this.ensureRoot();
            root.innerHTML = `
                <div id="rtsTopBar"></div>
                <div id="rtsToastBanner"></div>
                <div id="rtsContextSpawnPanel"></div>
                <div id="rtsSidePanel"></div>
                <div id="rtsBottomDock">
                    <div id="rtsDeckFilters"></div>
                    <div id="rtsDeckCards"></div>
                </div>
            `;
            this.refreshAll();
        }

        showVictoryModal() {
            const st = window.rtsState;
            if (!st) return;
            const won = (st.winnerTeam === st.playerTeam);
            const root = this.ensureRoot();
            const wrap = document.createElement("div");
            wrap.className = "rts-modal-bg";
            wrap.innerHTML = `
                <div class="rts-modal-box">
                    <div class="rts-title">${won ? "VICTORY" : "DEFEAT"} // ALCATRAZ RTS</div>
                    <div style="font-size:12px; margin-bottom:12px;">
                        BluFor Tickets: <b>${Math.round(st.tickets[2])}</b> | OpFor Tickets: <b>${Math.round(st.tickets[1])}</b><br>
                        BluFor Kills: ${st.stats[2].kills} | Revives: ${st.stats[2].revives} | FOBs: ${st.stats[2].fobsBuilt}<br>
                        OpFor Kills: ${st.stats[1].kills} | Revives: ${st.stats[1].revives} | FOBs: ${st.stats[1].fobsBuilt}
                    </div>
                    <div style="display:flex; justify-content:flex-end; gap:8px;">
                        <button id="rtsBtnVictoryExit" type="button" class="rts-btn primary">RETURN TO DEMO ANALYSER</button>
                    </div>
                </div>
            `;
            root.appendChild(wrap);
            document.getElementById("rtsBtnVictoryExit").onclick = () => {
                if (window.rtsEngine) window.rtsEngine.exitRTS();
            };
        }

        teardown() {
            if (this._root) {
                this._root.remove();
                this._root = null;
            }
        }

        tickUI(dt) {
            if (this._toastUntil > 0 && performance.now() > this._toastUntil) {
                this._toastUntil = 0;
                const el = document.getElementById("rtsToastBanner");
                if (el) el.style.display = "none";
            }
            this._uiTickAccum += dt;
            if (this._uiTickAccum >= 0.75) {
                this._uiTickAccum = 0;
                this.refreshTopBar();
                this.refreshBottomDeck();
                this.refreshContextPanels();
            }
        }

        refreshAll() {
            this._lastTopSig = "";
            this._lastDeckSig = "";
            this.refreshTopBar();
            this.refreshBottomDeck();
            this.refreshSidePanel();
            this.refreshContextPanels();
        }

        refreshTopBar() {
            const bar = document.getElementById("rtsTopBar");
            const st = window.rtsState;
            if (!bar || !st || st.phase !== "playing") return;

            const topSig = `${Math.ceil(st.tickets[2])}|${Math.ceil(st.tickets[1])}|${st.bleedRates[2]}|${st.bleedRates[1]}|${st.paused}|${st.simSpeed}|${st.autoSpawnMode}|${st.fogColor}|${st.flags.map((f) => f.team).join("")}`;
            if (topSig === this._lastTopSig) return;
            this._lastTopSig = topSig;

            const flagHtml = st.flags.map((f) => {
                const col = (f.team === 2) ? "#1b65ff" : (f.team === 1 ? "#e03124" : "#5e6867");
                return `<div class="rts-flag-pip" style="background:${col};" title="${f.name}">${f.order + 1}</div>`;
            }).join("");

            const bleed2 = st.bleedRates[2] > 0 ? `<span style="color:#ff6666; font-size:10px;">(-bleed)</span>` : "";
            const bleed1 = st.bleedRates[1] > 0 ? `<span style="color:#ff6666; font-size:10px;">(-bleed)</span>` : "";
            const bluName = (st.bluForFactionName || "BLUFOR").toUpperCase();
            const opfName = (st.opForFactionName || "OPFOR").toUpperCase();

            bar.innerHTML = `
                <div class="rts-ticket-box">
                    <span style="color:#5aa2ff;">${bluName}: ${Math.ceil(st.tickets[2])}</span>${bleed2}
                    <span style="color:#667;">|</span>
                    <span style="color:#ff6259;">${opfName}: ${Math.ceil(st.tickets[1])}</span>${bleed1}
                </div>
                <div class="rts-flag-strip">${flagHtml}</div>
                <div style="display:flex; gap:4px; align-items:center;">
                    <button id="rtsSpdPause" type="button" class="rts-btn ${st.paused ? "active" : ""}">PAUSE</button>
                    <button id="rtsSpd1" type="button" class="rts-btn ${(!st.paused && st.simSpeed === 1) ? "active" : ""}">1x</button>
                    <button id="rtsSpd2" type="button" class="rts-btn ${(!st.paused && st.simSpeed === 2) ? "active" : ""}">2x</button>
                    <button id="rtsSpd4" type="button" class="rts-btn ${(!st.paused && st.simSpeed === 4) ? "active" : ""}">4x</button>
                </div>
                <div style="display:flex; gap:4px; align-items:center; font-size:10px;">
                    <span style="color:#8fb0ac; font-weight:700;">SPAWN:</span>
                    <select id="rtsAutoSpawnSel" style="background:#1c2827; color:#eee; border:1px solid #486360; border-radius:2px; font-size:10px; padding:2px 4px;">
                        <option value="nearest_fob" ${st.autoSpawnMode === "nearest_fob" ? "selected" : ""}>Auto: Nearest FOB</option>
                        <option value="main" ${st.autoSpawnMode === "main" ? "selected" : ""}>Auto: Main Base</option>
                        <option value="manual" ${st.autoSpawnMode === "manual" ? "selected" : ""}>Manual</option>
                    </select>
                </div>
                <button id="rtsFogToggleBtn" type="button" class="rts-btn">FOG: ${st.fogColor.toUpperCase()}</button>
                <button id="rtsBtnExitGame" type="button" class="rts-btn danger">EXIT RTS</button>
            `;

            document.getElementById("rtsSpdPause").onclick = () => { st.paused = !st.paused; if (typeof isPlaying !== "undefined") isPlaying = !st.paused; this.refreshTopBar(); };
            document.getElementById("rtsSpd1").onclick = () => { st.paused = false; st.simSpeed = 1; if (typeof isPlaying !== "undefined") isPlaying = true; this.refreshTopBar(); };
            document.getElementById("rtsSpd2").onclick = () => { st.paused = false; st.simSpeed = 2; if (typeof isPlaying !== "undefined") isPlaying = true; this.refreshTopBar(); };
            document.getElementById("rtsSpd4").onclick = () => { st.paused = false; st.simSpeed = 4; if (typeof isPlaying !== "undefined") isPlaying = true; this.refreshTopBar(); };
            document.getElementById("rtsAutoSpawnSel").onchange = (ev) => { st.autoSpawnMode = ev.target.value; };
            document.getElementById("rtsFogToggleBtn").onclick = () => { if (window.rtsFog) window.rtsFog.toggleColorMode(); };
            document.getElementById("rtsBtnExitGame").onclick = () => { if (window.rtsEngine) window.rtsEngine.exitRTS(); };
        }

        refreshBottomDeck() {
            const filtersEl = document.getElementById("rtsDeckFilters");
            const cardsEl = document.getElementById("rtsDeckCards");
            const st = window.rtsState;
            if (!filtersEl || !cardsEl || !st || st.phase !== "playing") return;

            const cats = ["ALL", "INF", "LOGI", "TRANS", "ARMOR", "HELI", "AIR"];
            const camMode = (window.rtsCamera && window.rtsCamera.pendingOrderMode) ? ` | ARMED: ${window.rtsCamera.pendingOrderMode.toUpperCase()}` : "";

            filtersEl.innerHTML = `
                <div style="display:flex; gap:4px; align-items:center;">
                    ${cats.map((c) => `<button type="button" class="rts-btn rts-cat-btn ${this._deckCategory === c ? "active" : ""}" data-cat="${c}">${c}</button>`).join("")}
                </div>
                <div style="display:flex; gap:4px; align-items:center; font-size:10px; color:#9db3b0;">
                    <button id="rtsOrdAtk" type="button" class="rts-btn">ATK-MV [T]</button>
                    <button id="rtsOrdFast" type="button" class="rts-btn">FAST [F]</button>
                    <button id="rtsOrdRev" type="button" class="rts-btn">REV [R]</button>
                    <button id="rtsOrdHold" type="button" class="rts-btn">HOLD [H]</button>
                    <button id="rtsOrdSmk" type="button" class="rts-btn">SMOKE [G]</button>
                    <button id="rtsOrdDisembark" type="button" class="rts-btn">UNLOAD [U]</button>
                    <button id="rtsFocusMainBtn" type="button" class="rts-btn">MAIN</button>
                    <span>${camMode}</span>
                </div>
            `;

            filtersEl.querySelectorAll(".rts-cat-btn").forEach((b) => {
                b.onclick = () => { this._deckCategory = b.dataset.cat; this.refreshBottomDeck(); };
            });
            document.getElementById("rtsOrdAtk").onclick = () => window.rtsCamera && window.rtsCamera._setPendingOrderMode("attack_move");
            document.getElementById("rtsOrdFast").onclick = () => window.rtsCamera && window.rtsCamera._setPendingOrderMode("fast");
            document.getElementById("rtsOrdRev").onclick = () => window.rtsCamera && window.rtsCamera._setPendingOrderMode("reverse");
            document.getElementById("rtsOrdHold").onclick = () => window.rtsUnits && window.rtsUnits.toggleHoldFireSelected();
            document.getElementById("rtsOrdSmk").onclick = () => window.rtsUnits && window.rtsUnits.triggerSmokeSelected();
            document.getElementById("rtsOrdDisembark").onclick = () => window.rtsUnits && window.rtsUnits.disembarkSelected();
            document.getElementById("rtsFocusMainBtn").onclick = () => {
                const m = st.mains[st.playerTeam];
                if (m && window.rtsCamera) window.rtsCamera.focusOnWorld(m.x, m.z, 150);
            };

            const playerUnits = st.units.filter((u) => u.team === st.playerTeam && (this._deckCategory === "ALL" || u.tag === this._deckCategory));
            cardsEl.innerHTML = playerUnits.map((u) => {
                const sel = st.selectedUnitIds.has(u.id);
                let hpPct = 100, ammoPct = 100, subText = "", statusTxt = "IDLE", isDead = false;

                if (u.kind === "squad") {
                    const alive = u.members.filter((m) => m.isAlive).length;
                    const downed = u.members.filter((m) => m.state === "downed").length;
                    hpPct = (alive / Math.max(1, u.members.length)) * 100;
                    const totAmmo = u.members.reduce((a, m) => a + (m.ammo || 0), 0);
                    const totMax = Math.max(1, u.members.reduce((a, m) => a + (m.maxAmmo || 1), 0));
                    ammoPct = (totAmmo / totMax) * 100;
                    subText = `${alive}/${u.members.length}${downed > 0 ? ` (${downed} DWN)` : ""}`;
                    if (alive === 0 && downed === 0) { isDead = true; statusTxt = "WIPED"; }
                    else if (u.garrisonedBuildingId) statusTxt = "GARRISON";
                    else if (u.order) statusTxt = u.order.type.toUpperCase();
                } else if (u.veh) {
                    const v = u.veh;
                    hpPct = (v.hp / Math.max(1, v.maxHp)) * 100;
                    ammoPct = (v.maxAmmo > 0) ? ((v.ammo / v.maxAmmo) * 100) : 100;
                    subText = v.maxCrates > 0 ? `CRATES: ${v.cratesCarried}/${v.maxCrates}` : (v.capacity > 0 ? `PAX: ${v.passengers.length}/${v.capacity}` : `HP ${Math.round(v.hp)}`);
                    if (v.state === "dead_waiting") { isDead = true; statusTxt = `RESPAWN ${Math.ceil(v.respawnTimer)}s`; }
                    else if (v.state === "air_rtb") statusTxt = "RTB MAIN";
                    else if (v.rearmTimer > 0) statusTxt = `REARM ${Math.ceil(v.rearmTimer)}s`;
                    else if (u.order) statusTxt = u.order.type.toUpperCase();
                }

                return `
                    <div class="rts-card ${sel ? "selected" : ""} ${isDead ? "dead" : ""}" data-uid="${u.id}">
                        <div style="display:flex; justify-content:space-between; font-size:10px; font-weight:800;">
                            <span style="color:#8fc4bd;">[${u.tag}]</span>
                            <span style="color:#c8d4d2;">${statusTxt}</span>
                        </div>
                        <div style="font-size:11px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${u.name}</div>
                        <div style="font-size:10px; color:#aab8b6;">${subText}</div>
                        <div class="rts-bar-bg"><div class="rts-bar-hp" style="width:${Math.round(hpPct)}%;"></div></div>
                        <div class="rts-bar-bg"><div class="rts-bar-ammo" style="width:${Math.round(ammoPct)}%;"></div></div>
                    </div>
                `;
            }).join("");

            cardsEl.querySelectorAll(".rts-card").forEach((card) => {
                card.onclick = (ev) => {
                    const uid = card.dataset.uid;
                    st.selectedFobId = null;
                    if (ev.shiftKey) {
                        if (st.selectedUnitIds.has(uid)) st.selectedUnitIds.delete(uid);
                        else st.selectedUnitIds.add(uid);
                    } else {
                        st.selectedUnitIds = new Set([uid]);
                    }
                    const u = st.units.find((x) => x.id === uid);
                    if (u && ev.detail === 2 && window.rtsCamera) {
                        const tx = (u.kind === "vehicle" && u.veh.vehObj) ? u.veh.vehObj.X : u.x;
                        const tz = (u.kind === "vehicle" && u.veh.vehObj) ? u.veh.vehObj.Z : u.z;
                        window.rtsCamera.focusOnWorld(tx, tz);
                    }
                    this.refreshAll();
                };
            });
        }

        refreshSidePanel() {
            const panel = document.getElementById("rtsSidePanel");
            const st = window.rtsState;
            if (!panel || !st || st.phase !== "playing") return;

            const selUnits = window.rtsUnits ? window.rtsUnits.getSelectedUnits() : [];
            if (selUnits.length === 0) {
                panel.style.display = "none";
                return;
            }
            panel.style.display = "flex";
            const u = selUnits[0];

            if (u.kind === "squad") {
                if (!u.members.some((m) => m.id === this._selectedSoldierId)) {
                    this._selectedSoldierId = u.members[0] ? u.members[0].id : null;
                }
                const selSol = u.members.find((m) => m.id === this._selectedSoldierId) || u.members[0];
                const prox = selSol ? st.isSoldierNearResupplyForKit(selSol) : { canStandard: false, canSpecialist: false, reason: "Select a soldier" };

                const soldiersHtml = u.members.map((m) => {
                    const def = window.PR_KIT_DEFS[m.roleKey] || window.PR_KIT_DEFS.rifleman;
                    const stTxt = !m.isAlive ? (m.state === "downed" ? "DOWNED" : "DEAD") : (m.reinforcing ? "REINF" : `${Math.round(m.hp)}%`);
                    return `
                        <div class="rts-soldier-row ${m.id === this._selectedSoldierId ? "active" : ""}" data-sid="${m.id}">
                            <span>[${def.short}] ${def.label}</span>
                            <span style="color:${m.isAlive ? "#7ee88f" : "#ff6b6b"}; font-weight:700;">${stTxt}</span>
                        </div>
                    `;
                }).join("");

                const kitButtonsHtml = window.PR_KIT_ORDER.map((rk) => {
                    const def = window.PR_KIT_DEFS[rk];
                    const q = st.getKitQuotaInfo(u.team, u, rk);
                    const needSpec = (def.tier === "specialist");
                    const canHere = needSpec ? prox.canSpecialist : (prox.canStandard || prox.canSpecialist);
                    const disabled = (!q.allowed || !canHere);
                    const capStr = def.caps ? `(${q.teamUsed}/${q.teamCap})` : "";
                    const title = !q.allowed ? q.reason : (!canHere ? (prox.reason || "Move to Crate/APC/Main") : `Equip ${def.label}`);
                    return `<button type="button" class="rts-btn rts-kit-pick" data-role="${rk}" ${disabled ? "disabled" : ""} title="${title}" style="font-size:10px; padding:4px 5px; text-align:left;">${def.short} ${capStr}</button>`;
                }).join("");

                panel.innerHTML = `
                    <div class="rts-title" style="font-size:12px; margin-bottom:4px;">${u.name} (${u.members.filter((m) => m.isAlive).length}/${u.members.length})</div>
                    <div style="display:flex; gap:4px; flex-wrap:wrap;">
                        ${!u.subLabel ? `<button id="rtsBtnSplitSq" type="button" class="rts-btn">SPLIT SUB-SQUAD</button>` : `<button id="rtsBtnMergeSq" type="button" class="rts-btn">MERGE SQUAD</button>`}
                        <button id="rtsBtnPlantRally" type="button" class="rts-btn">RALLY [Y]</button>
                        <button id="rtsBtnBuildFob" type="button" class="rts-btn">BUILD FOB [B]</button>
                    </div>
                    <div style="font-size:10px; color:#8fb0ac; font-weight:700;">SOLDIERS (CLICK TO ASSIGN KIT):</div>
                    <div style="display:flex; flex-direction:column; gap:2px;">${soldiersHtml}</div>
                    <div style="font-size:10px; color:#8fb0ac; font-weight:700;">REQUEST KIT (${prox.canSpecialist ? prox.source : (prox.canStandard ? prox.source + " - STD ONLY" : "MOVE TO MAIN/CRATE/APC")}):</div>
                    <div class="rts-kit-grid">${kitButtonsHtml}</div>
                `;

                const spBtn = document.getElementById("rtsBtnSplitSq");
                if (spBtn) spBtn.onclick = () => window.rtsUnits && window.rtsUnits.splitSubSquad(u);
                const mgBtn = document.getElementById("rtsBtnMergeSq");
                if (mgBtn) mgBtn.onclick = () => window.rtsUnits && window.rtsUnits.mergeSubSquads(u);
                document.getElementById("rtsBtnPlantRally").onclick = () => window.rtsLogistics && window.rtsLogistics.plantRallyForSelected();
                document.getElementById("rtsBtnBuildFob").onclick = () => window.rtsLogistics && window.rtsLogistics.buildFobForSelected();

                panel.querySelectorAll(".rts-soldier-row").forEach((r) => {
                    r.onclick = () => { this._selectedSoldierId = Number(r.dataset.sid); this.refreshSidePanel(); };
                });
                panel.querySelectorAll(".rts-kit-pick").forEach((b) => {
                    b.onclick = () => {
                        const res = st.requestSoldierKit(this._selectedSoldierId, b.dataset.role);
                        this.showToast(res.msg);
                        this.refreshAll();
                    };
                });
            } else if (u.veh) {
                const v = u.veh;
                const isHeli = (v.cat === "ahe" || v.cat === "the");
                panel.innerHTML = `
                    <div class="rts-title" style="font-size:12px; margin-bottom:4px;">${u.name}</div>
                    <div style="font-size:11px; color:#c8d4d2;">
                        HP: <b>${Math.round(v.hp)}/${v.maxHp}</b> | Ammo: <b>${v.ammo}/${v.maxAmmo}</b><br>
                        ${v.capacity > 0 ? `Passengers: ${v.passengers.length}/${v.capacity}<br>` : ""}
                        ${v.maxCrates > 0 ? `Supply Crates: ${v.cratesCarried}/${v.maxCrates}<br>` : ""}
                        ${isHeli ? `Altitude Mode: <b>${v.altiMode.toUpperCase()}</b>` : ""}
                    </div>
                    <div style="display:flex; gap:5px; flex-wrap:wrap;">
                        ${v.maxCrates > 0 ? `<button id="rtsBtnDropCrate" type="button" class="rts-btn primary">DROP CRATE [X]</button>` : ""}
                        ${v.cat === "logi" ? `<button id="rtsBtnBuildRepair" type="button" class="rts-btn">REPAIR STATION [N]</button>` : ""}
                        ${v.capacity > 0 && v.passengers.length > 0 ? `<button id="rtsBtnUnload" type="button" class="rts-btn">DISEMBARK [U]</button>` : ""}
                        ${isHeli ? `<button id="rtsBtnHeliAlt" type="button" class="rts-btn">ALTITUDE [Z]</button>` : ""}
                    </div>
                `;
                const dc = document.getElementById("rtsBtnDropCrate");
                if (dc) dc.onclick = () => window.rtsLogistics && window.rtsLogistics.dropCrateForSelected();
                const br = document.getElementById("rtsBtnBuildRepair");
                if (br) br.onclick = () => window.rtsLogistics && window.rtsLogistics.buildRepairForSelected();
                const ul = document.getElementById("rtsBtnUnload");
                if (ul) ul.onclick = () => window.rtsUnits && window.rtsUnits.disembarkSelected();
                const ha = document.getElementById("rtsBtnHeliAlt");
                if (ha) ha.onclick = () => window.rtsUnits && window.rtsUnits.toggleHeliAltitudeSelected();
            }
        }

        refreshContextPanels() {
            const box = document.getElementById("rtsContextSpawnPanel");
            const st = window.rtsState;
            if (!box || !st || st.phase !== "playing") return;

            const selFob = st.selectedFobId ? st.fobs.find((f) => f.id === st.selectedFobId && f.team === st.playerTeam) : null;
            const showMain = st.viewingMain && !selFob;

            if (!selFob && !showMain) {
                box.style.display = "none";
                return;
            }
            box.style.display = "flex";

            const deadOrReady = st.soldiers.filter((s) => s.team === st.playerTeam && !s.isVehicleCrewOnly && (s.state === "dead_waiting" || s.state === "ready_to_spawn"));
            const spawnLoc = selFob
                ? { kind: "fob", obj: selFob, x: selFob.x, y: selFob.y, z: selFob.z }
                : { kind: "main", obj: st.mains[st.playerTeam], x: st.mains[st.playerTeam].x, y: st.mains[st.playerTeam].y, z: st.mains[st.playerTeam].z };

            const header = selFob
                ? `FOB SPAWN (${selFob.overrun ? "OVERRUN - BLOCKED" : (selFob.built ? "ACTIVE" : `BUILDING ${Math.round(selFob.progress * 100)}%`)})`
                : `MAIN BASE SPAWN & VEHICLE QUEUE`;

            const solListHtml = deadOrReady.length > 0
                ? deadOrReady.map((s) => {
                    const def = window.PR_KIT_DEFS[s.roleKey] || window.PR_KIT_DEFS.rifleman;
                    const ready = (s.state === "ready_to_spawn");
                    const canClick = ready && (!selFob || (selFob.built && !selFob.overrun));
                    return `
                        <div class="rts-soldier-row" style="justify-content:space-between;">
                            <span>SQ${s.squadNo} [${def.short}]</span>
                            ${canClick
                                ? `<button type="button" class="rts-btn primary rts-sp-sol" data-sid="${s.id}" style="padding:2px 6px; font-size:9px;">SPAWN</button>`
                                : `<span style="color:#c8a45c;">${Math.ceil(s.respawnTimer)}s</span>`
                            }
                        </div>
                    `;
                }).join("")
                : `<div style="font-size:10px; color:#8fa09e;">All 50 players deployed</div>`;

            const deadVehs = showMain ? st.vehicles.filter((v) => v.team === st.playerTeam && (v.state === "dead_waiting" || v.rearmTimer > 0)) : [];
            const vehQueueHtml = deadVehs.length > 0
                ? `<div style="font-size:10px; color:#8fb0ac; font-weight:700; margin-top:4px;">MAIN ASSET TIMERS:</div>` +
                  deadVehs.map((v) => `<div style="font-size:10px; color:#d4aa60;">${v.name}: ${v.state === "dead_waiting" ? Math.ceil(v.respawnTimer) + "s respawn" : Math.ceil(v.rearmTimer) + "s rearm"}</div>`).join("")
                : "";

            const readyCount = deadOrReady.filter((s) => s.state === "ready_to_spawn").length;
            const spawnAllDisabled = (readyCount === 0 || (selFob && (!selFob.built || selFob.overrun)));

            box.innerHTML = `
                <div class="rts-title" style="font-size:11px; margin-bottom:2px;">${header}</div>
                <button id="rtsBtnSpawnAllHere" type="button" class="rts-btn primary" ${spawnAllDisabled ? "disabled" : ""}>SPAWN ALL READY HERE (${readyCount})</button>
                <div style="font-size:10px; color:#8fb0ac; font-weight:700;">RESPAWN QUEUE (RUN TO SQUAD):</div>
                <div style="display:flex; flex-direction:column; gap:3px;">${solListHtml}</div>
                ${vehQueueHtml}
            `;

            const spAll = document.getElementById("rtsBtnSpawnAllHere");
            if (spAll) spAll.onclick = () => window.rtsLogistics && window.rtsLogistics.spawnAllReadyAt(st.playerTeam, spawnLoc);
            box.querySelectorAll(".rts-sp-sol").forEach((b) => {
                b.onclick = () => {
                    if (window.rtsLogistics) window.rtsLogistics.spawnSoldierAt(Number(b.dataset.sid), spawnLoc);
                    this.refreshAll();
                };
            });
        }
    }

    if (typeof window !== "undefined") {
        window.rtsUI = new RTSUIManager();
    }
})();
