// Derived from RealityTracker (https://github.com/yossizap/realitytracker)
// Licensed under the GNU General Public License v3.0 (GPL-3.0)
// Modified by [KKCK] AlcatraZ.jpg, 2026 - see LICENSE for full terms

$(() => $("#selection").dialog(
{
	close: selection_DeselectCurrent,
	containment: "#mainContainer",
	autoOpen: false,
	width: "auto",
	minWidth: 260,
	maxWidth: 480,
	height: "auto",
	resizable: false,
	title: "Selection",
	position: { my: "left top+60", at: "left top+60" },
}))

$(() => {
	$("#selection")[0].onclick = () =>
	{
		selection_onClick()
	}
	$("#selection")[0].style.cursor = "pointer"
})


const SELECTED_NOTHING = -99999
// Currently selected player, to draw as white. takes priority over squad.
var SelectedPlayer = SELECTED_NOTHING
var SelectedVehicle = SELECTED_NOTHING
var SelectedFob = SELECTED_NOTHING
// Currently selected squad, to draw as green 
var SelectedSquadTeam = SELECTED_NOTHING
var SelectedSquadNumber = SELECTED_NOTHING

function selection_SelectFob(fobId) {
	if (fobId == SelectedFob) fobId = SELECTED_NOTHING;
	if (SelectedPlayer != SELECTED_NOTHING) selection_SelectPlayer(SELECTED_NOTHING);
	if (SelectedVehicle != SELECTED_NOTHING) selection_SelectVehicle(SELECTED_NOTHING);
	if (typeof buildingHeightmap !== "undefined") buildingHeightmap.setSelectedObb(null);
	SelectedFob = (fobId != SELECTED_NOTHING && typeof AllFobs !== "undefined" && fobId in AllFobs) ? fobId : SELECTED_NOTHING;
	selection_UpdateInformationBox();
	if (SelectedFob != SELECTED_NOTHING) {
		$("#selection").dialog("open");
	} else {
		$("#selection").dialog("close");
	}
	requestUpdate();
}

function selection_SelectObject(obj) {
	if (obj && obj._isHudAction) return;
	if (obj == null) {
		if (typeof buildingHeightmap !== "undefined") buildingHeightmap.setSelectedObb(null);
		SelectedFob = SELECTED_NOTHING;
		selection_SelectPlayer(SELECTED_NOTHING);
		selection_SelectVehicle(SELECTED_NOTHING);
	}
	else if (obj instanceof PlayerObject) {
		if (typeof buildingHeightmap !== "undefined") buildingHeightmap.setSelectedObb(null);
		SelectedFob = SELECTED_NOTHING;
		selection_SelectPlayer(obj.id);
	}
	else if (obj instanceof VehicleObject) {
		if (typeof buildingHeightmap !== "undefined") buildingHeightmap.setSelectedObb(null);
		SelectedFob = SELECTED_NOTHING;
		selection_SelectVehicle(obj.id);
	}
	else if (obj && obj.id != null && typeof AllFobs !== "undefined" && AllFobs[obj.id] === obj) {
		selection_SelectFob(obj.id);
	}
	else if (obj instanceof ProjObject && obj.player != null) {
		if (typeof buildingHeightmap !== "undefined") buildingHeightmap.setSelectedObb(null);
		SelectedFob = SELECTED_NOTHING;
		selection_SelectPlayer(obj.player.id, true);
	}
	else if (obj && obj._isBuildingObb) {
		SelectedFob = SELECTED_NOTHING;
		selection_SelectPlayer(SELECTED_NOTHING);
		selection_SelectVehicle(SELECTED_NOTHING);
		if (typeof buildingHeightmap !== "undefined") {
			buildingHeightmap.setSelectedObb(obj);
		}
		selection_UpdateInformationBox();
		$("#selection").dialog("open");
		requestUpdate();
	}
}

function selection_selectObjectSquad(object) {
	if (object && object._isHudAction) return;
	if (object != null)
	{
		if (object instanceof PlayerObject)
			selection_SelectPlayersSquad(object.id);
		else if (object instanceof ProjObject && object.player != null)
			selection_SelectPlayersSquad(object.player.id);
	}
	if (typeof buildingHeightmap !== "undefined") buildingHeightmap.setSelectedObb(null);
	selection_SelectPlayer(SELECTED_NOTHING);
}

function selection_SelectPlayer(i, allowHighlight)
{
	var selectingSamePlayer = (i == SelectedPlayer)
	// Undo previous selection 
	// a vehicle is currently selected. mark all players as deselected and deselect the vehicle
	if (SelectedVehicle != SELECTED_NOTHING)
	{
		playerRow_PlayerDeselectAll()
		if (SelectedVehicle in vehicleTables)
			vehicleTables[SelectedVehicle].classList.remove("vehicleTable-selected")
	}

	// A player was selected before 
	else if (SelectedPlayer != SELECTED_NOTHING)
		if (SelectedPlayer in playerRows)
			playerRows[SelectedPlayer].classList.remove("player-row-selected")

	SelectedVehicle = SELECTED_NOTHING
	SelectedPlayer = SELECTED_NOTHING

	// New selection 
	if (i != SELECTED_NOTHING && i in AllPlayers)
	{
		var p = AllPlayers[i]
		// newly selected player is in a vehicle 
		if (p.vehicleid >= 0 && !isVehicleContainer(p.vehicleid))
		{
			SelectedVehicle = p.vehicleid

			// select all players in that vehicle 
			for (var player in AllPlayers)
				selection_CheckIfPlayerInSelectedVehicle(player)

			// select vehicle on vehicle table
			if (SelectedVehicle in vehicleTables)
				vehicleTables[SelectedVehicle].classList.add("vehicleTable-selected")
		}
		
		//highlight player
		if (!selectingSamePlayer && allowHighlight && p.X && p.Z)
			highlight(p.X, p.Z)
		
		playerRows[i].classList.add("player-row-selected") //set row to selected
		SelectedPlayer = i

		$("#selection").dialog("open")
	}
	else
		$("#selection").dialog("close")

	selection_UpdateInformationBox()
	if (typeof analyserTimeline !== "undefined") analyserTimeline.draw();

	requestUpdate();
}


function selection_onClick()
{
	if (SelectedVehicle != SELECTED_NOTHING)
	{
		const veh = AllVehicles[SelectedVehicle]
		highlight(veh.X, veh.Z)
	}
	else if (SelectedPlayer != SELECTED_NOTHING)
	{
		const p = AllPlayers[SelectedPlayer]
		highlight(p.X, p.Z)
	}
}

// Select vehicle directly with outline and info box
function selection_SelectVehicle(i)
{
	if (i == SELECTED_NOTHING || !(i in AllVehicles)) {
		playerRow_PlayerDeselectAll();
		if (SelectedVehicle != SELECTED_NOTHING && (SelectedVehicle in vehicleTables)) {
			vehicleTables[SelectedVehicle].classList.remove("vehicleTable-selected");
		}
		SelectedVehicle = SELECTED_NOTHING;
		selection_UpdateInformationBox();
		if (typeof analyserTimeline !== "undefined") analyserTimeline.draw();
		if (SelectedPlayer == SELECTED_NOTHING && typeof options_FirstPersonView !== "undefined" && options_FirstPersonView && typeof toggleFirstPersonView === "function") {
			toggleFirstPersonView(false);
		}
		return;
	}

	if (SelectedPlayer != SELECTED_NOTHING) {
		selection_SelectPlayer(SELECTED_NOTHING);
	}

	playerRow_PlayerDeselectAll();
	SelectedVehicle = i;
	const v = AllVehicles[i];

	for (var player in AllPlayers) {
		selection_CheckIfPlayerInSelectedVehicle(player);
	}

	if (SelectedVehicle in vehicleTables) {
		vehicleTables[SelectedVehicle].classList.add("vehicleTable-selected");
	}

	selection_UpdateInformationBox();
	$("#selection").dialog("open");
	if (typeof analyserTimeline !== "undefined") analyserTimeline.draw();
	requestUpdate();
}


// Called on a every player that changed vehicle status to see if he's now in a selected vehicle
function selection_CheckIfPlayerInSelectedVehicle(i)
{
	const p = AllPlayers[i]

	if (p.vehicleid == SelectedVehicle)
		playerRows[i].classList.add("player-row-selected")
	else
		playerRows[i].classList.remove("player-row-selected")
}

function selection_SelectPlayersSquad(i)
{
	if (i != SELECTED_NOTHING && i in AllPlayers)
	{
		var p = AllPlayers[i]
		if (p.team != 0 && p.squad != 0)
			selection_SelectSquad(p.team, p.squad)
	}
}

function selection_SelectSquad(Team, Squad)
{
	// Deselect old squad
	if (SelectedSquadTeam != SELECTED_NOTHING)
	{
		var TableOld = $("#Squad" + SelectedSquadTeam + SelectedSquadNumber)[0]
		TableOld.classList.remove("scoreboard-squad-table-selected")
	}

	// Deselect current squad if selected again
	if (Team == SelectedSquadTeam && SelectedSquadNumber == Squad)
	{
		SelectedSquadTeam = SELECTED_NOTHING
		SelectedSquadNumber = SELECTED_NOTHING

	}
	// Select new squad
	else
	{
		const sqTable = $("#Squad" + Team + Squad)[0];
		if (sqTable) sqTable.classList.add("scoreboard-squad-table-selected")

		SelectedSquadTeam = Team
		SelectedSquadNumber = Squad
	}
	if (typeof analyserTimeline !== "undefined" && typeof analyserTimeline.draw === "function") {
		analyserTimeline.draw();
	}
	// Redraw map to color the squad
	requestUpdate();
}

function selection_DeselectCurrent()
{
	if (typeof buildingHeightmap !== "undefined") buildingHeightmap.setSelectedObb(null);
	selection_SelectPlayer(SELECTED_NOTHING);
	if (typeof options_FirstPersonView !== "undefined" && options_FirstPersonView && typeof toggleFirstPersonView === "function") {
		toggleFirstPersonView(false);
	}
}

function getSortedAliveVehiclePassengers(vehicleId)
{
	if (vehicleId == null || vehicleId == SELECTED_NOTHING || typeof AllVehicles === "undefined" || typeof AllPlayers === "undefined") {
		return [];
	}
	const v = AllVehicles[vehicleId];
	if (!v || !v.Passengers || typeof v.Passengers.forEach !== "function") {
		return [];
	}
	const crew = [];
	v.Passengers.forEach((pid) => {
		const cp = AllPlayers[pid];
		if (cp && !cp.isJoining && cp.isAlive) {
			crew.push(cp);
		}
	});
	crew.sort((a, b) => {
		const sa = (a.vehicleSlot != null) ? Number(a.vehicleSlot) : 99;
		const sb = (b.vehicleSlot != null) ? Number(b.vehicleSlot) : 99;
		if (sa !== sb) return sa - sb;
		return Number(a.id) - Number(b.id);
	});
	return crew;
}

function cycleSelectedVehiclePassenger(dir)
{
	let vehId = SELECTED_NOTHING;
	if (SelectedVehicle != SELECTED_NOTHING && typeof AllVehicles !== "undefined" && AllVehicles[SelectedVehicle]) {
		vehId = SelectedVehicle;
	} else if (SelectedPlayer != SELECTED_NOTHING && typeof AllPlayers !== "undefined" && AllPlayers[SelectedPlayer]) {
		const sp = AllPlayers[SelectedPlayer];
		if (sp.vehicleid != null && sp.vehicleid >= 0 && typeof AllVehicles !== "undefined" && AllVehicles[sp.vehicleid]) {
			vehId = sp.vehicleid;
		}
	}
	if (vehId == SELECTED_NOTHING) return false;

	const crew = getSortedAliveVehiclePassengers(vehId);
	if (crew.length === 0) return false;

	const step = (dir != null && dir < 0) ? -1 : 1;
	const curIdx = crew.findIndex((p) => p.id == SelectedPlayer);
	let nextIdx = 0;
	if (curIdx === -1) {
		nextIdx = (step < 0) ? (crew.length - 1) : 0;
	} else {
		nextIdx = ((curIdx + step) % crew.length + crew.length) % crew.length;
	}

	selection_SelectPlayer(crew[nextIdx].id, false);
	if (typeof renderer3d !== "undefined" && renderer3d && typeof options_FirstPersonView !== "undefined" && options_FirstPersonView) {
		renderer3d.fpvYawOffset = 0;
		renderer3d.fpvPitch = 0;
	}
	if (typeof requestUpdate === "function") requestUpdate();
	return true;
}

function copyPlayerHash(e, hashStr, btnEl)
{
	if (e) e.stopPropagation();
	if (!hashStr) return;

	if (navigator.clipboard && navigator.clipboard.writeText) {
		navigator.clipboard.writeText(hashStr).catch(() => {});
	} else {
		try {
			const ta = document.createElement("textarea");
			ta.value = hashStr;
			document.body.appendChild(ta);
			ta.select();
			document.execCommand("copy");
			document.body.removeChild(ta);
		} catch (err) {}
	}

	const target = e ? (e.currentTarget || e.target) : null;
	if (target && target.tagName !== "BUTTON") {
		const range = document.createRange();
		range.selectNodeContents(target);
		const sel = window.getSelection();
		sel.removeAllRanges();
		sel.addRange(range);
	}

	const feedbackBtn = btnEl || document.getElementById("playerSelectionCopyHashBtn");
	if (feedbackBtn) {
		const origText = feedbackBtn.dataset.origText || feedbackBtn.textContent;
		feedbackBtn.dataset.origText = origText;
		feedbackBtn.textContent = "Copied";
		feedbackBtn.style.borderColor = "#4e9a6a";
		feedbackBtn.style.color = "#b7e4c7";
		clearTimeout(feedbackBtn._copyTimer);
		feedbackBtn._copyTimer = setTimeout(() => {
			feedbackBtn.textContent = origText;
			feedbackBtn.style.borderColor = "";
			feedbackBtn.style.color = "";
		}, 1200);
	}
}

// Centralized function to obtain the player's external statistics URL.
// To enable direct player stats profiles (e.g. LATAMSQUAD), uncomment the block below:
function getPlayerStatsUrl(p)
{
	if (!p) return null;

	// LATAM SQUAD Stats (Direct Profile by Player CD-Key Hash)
	// if (p.hash) {
	// 	return `https://stats.latamsquad.org/pr/player?id=${encodeURIComponent(p.hash)}&s=1`;
	// }

	return null;
}

// Rewrites the information box
function selection_UpdateInformationBox()
{
	const div = $("#selection")[0]
	div.innerHTML = ""
	div.classList.remove("color_Team1")
	div.classList.remove("color_Team2")
	
	// Vehicle is selected
	if (SelectedVehicle != SELECTED_NOTHING)
	{
		const v = AllVehicles[SelectedVehicle];
		if (!v) return;

		if (typeof vehicleTable_Update === "function") {
			vehicleTable_Update(SelectedVehicle, true);
		}

		var node = vehicleTables[SelectedVehicle];
		if (node != null) {
			var clone = node.cloneNode(true);
			clone.className = "vehicleTable";
			clone.style.display = "";
			div.appendChild(clone);
		} else {
			div.innerHTML = "<b>" + escapeHtml(v.name) + "</b>";
			if (v.health > 0) div.innerHTML += "<br>Health: " + v.health;
		}

		const spdDiv = document.createElement("div");
		spdDiv.id = "selection_SpeedAcousticContainer";
		spdDiv.style.cssText = "margin-top: 4px;";
		div.appendChild(spdDiv);

		let safeHash = "";
		if (SelectedPlayer != SELECTED_NOTHING && typeof AllPlayers !== "undefined" && AllPlayers[SelectedPlayer]) {
			const sp = AllPlayers[SelectedPlayer];
			safeHash = sp.hash ? escapeHtml(sp.hash) : "";
			const hashRow = document.createElement("div");
			hashRow.style.cssText = "margin-top: 4px; font-size: 11px;";
			hashRow.innerHTML = safeHash
				? `Hash: <span id="playerSelectionHashVal" onclick="copyPlayerHash(event, '${safeHash}')" style="cursor: copy; user-select: all; font-family: monospace; font-size: 10.5px; color: #d8e6e4;" title="Click to copy hash">${safeHash}</span>`
				: `Hash: <span style="font-family: monospace; font-size: 10.5px; color: #8fa3a1;" title="This demo file does not include player hashes">N/A</span>`;
			div.appendChild(hashRow);
		}

		const vehActions = document.createElement("div");
		vehActions.style.cssText = "margin-top: 5px; display: flex; flex-wrap: wrap; gap: 4px;";
		const isFollowing = (typeof options_CameraTracking !== "undefined" && options_CameraTracking);
		const is1PV = (typeof options_FirstPersonView !== "undefined" && options_FirstPersonView);
		const copyHashBtnHtml = (SelectedPlayer != SELECTED_NOTHING && typeof AllPlayers !== "undefined" && AllPlayers[SelectedPlayer])
			? `<button type="button" id="playerSelectionCopyHashBtn" class="hud-mini-btn" ${safeHash ? `onclick="copyPlayerHash(event, '${safeHash}', this)" title="Copy player hash"` : `disabled style="padding: 2px 6px; font-size: 10px; opacity: 0.45; cursor: not-allowed;" title="No hash in this demo"`} ${safeHash ? `style="padding: 2px 6px; font-size: 10px;"` : ""}>Copy Hash</button>`
			: "";
		vehActions.innerHTML = `
			<button type="button" class="hud-mini-btn${isFollowing ? ' active' : ''}" onclick="event.stopPropagation(); if (typeof toggleCameraTracking === 'function') { toggleCameraTracking(); selection_UpdateInformationBox(); }" style="padding: 2px 6px; font-size: 10px; ${isFollowing ? 'background:#3a5250; color:#fff; border-color:#8fa3a1;' : ''}">${isFollowing ? 'Following [T]' : 'Follow [T]'}</button>
			<button type="button" class="hud-mini-btn${is1PV ? ' active' : ''}" onclick="event.stopPropagation(); if (typeof toggleFirstPersonView === 'function') { toggleFirstPersonView(); selection_UpdateInformationBox(); }" style="padding: 2px 6px; font-size: 10px; ${is1PV ? 'background:#3a5250; color:#fff; border-color:#8fa3a1;' : ''}" title="Toggle 3D First-Person View [F]">${is1PV ? '1PV Active [F]' : '1PV [F]'}</button>
			${copyHashBtnHtml}
		`;
		div.appendChild(vehActions);

		updateSelectionSpeedAcousticLabel();

		if (v.team == 1)
			div.classList.add("color_Team1");
		else	
			div.classList.add("color_Team2");
	}
	// Player is selected
	else if (SelectedPlayer != SELECTED_NOTHING)
	{
		var p = AllPlayers[SelectedPlayer]

		if (p.squad == 0)
		{
			if (p.isSquadLeader)
				div.innerHTML += "<b>Commander</b>"
			else
				div.innerHTML += "<b>Unassigned</b>"
		}
		else
		{
			const sqName = (typeof getSquadName === "function") ? getSquadName(p.team, p.squad) : "";
			const sqColor = (typeof getSquadColor === "function") ? getSquadColor(p.team, p.squad) : "";
			const sqDisplayName = sqName ? `${p.squad}. ${escapeHtml(sqName)}` : `Squad ${p.squad}`;
			const slText = p.isSquadLeader ? " (SL)" : "";
			if (sqColor) {
				div.innerHTML += `<span style="color: ${sqColor}; font-weight: bold;">${sqDisplayName}${slText}</span>`;
			} else {
				div.innerHTML += `<b>${sqDisplayName}${slText}</b>`;
			}
		} 

		const statsUrl = getPlayerStatsUrl(p);
		if (statsUrl) {
			div.innerHTML += `<br><a href="${statsUrl}" target="_blank" rel="noopener noreferrer" style="color: inherit; text-decoration: none; font-weight: bold;" title="Ver estadísticas del jugador" onclick="event.stopPropagation();">${escapeHtml(p.name)}</a>`;
		} else {
			div.innerHTML += "<br><b>" + escapeHtml(p.name) + "</b>";
		}
		if (p.ns_kitImage) {
			const imgNode = p.ns_kitImage.cloneNode(false);
			imgNode.width = 16; imgNode.height = 16;
			imgNode.style.verticalAlign = "text-bottom";
			imgNode.style.marginLeft = "3px";
			div.appendChild(imgNode);
		}
		if (p.kit) {
			const readableKit = (typeof kitNameToReadable === "function") ? kitNameToReadable(p.kit) : p.kit;
			if (readableKit) {
				div.innerHTML += ` <span style="font-size:11px; color:#cfd8d7;">(${escapeHtml(readableKit)})</span>`;
			}
		}
		if (p.vehicleid >= 0 && typeof AllVehicles !== "undefined" && AllVehicles[p.vehicleid]) {
			const veh = AllVehicles[p.vehicleid];
			let seatName = p.vehicleSeatName || "";
			if (veh && veh.name && seatName.startsWith(veh.name)) {
				seatName = seatName.substring(veh.name.length);
				if (seatName.startsWith("_")) seatName = seatName.substring(1);
			}
			if (seatName.length > 0) {
				seatName = seatName.charAt(0).toUpperCase() + seatName.substring(1);
			} else {
				seatName = p.vehicleSlot === 0 ? "Driver" : (p.vehicleSlot === 1 ? "Gunner" : "Passenger");
			}
			const vHud = (veh.name in vehicleData && vehicleData[veh.name].HudName) ? vehicleData[veh.name].HudName : veh.name;
			div.innerHTML += `<br><span style="font-size:11px; color:#d2dedc;">Vehicle: ${escapeHtml(vHud)} [${escapeHtml(seatName)}]</span>`;
		}

		const killsVal = p.kills != null ? p.kills : 0;
		const deathsVal = p.deaths != null ? p.deaths : 0;
		const scoreVal = p.score != null ? p.score : 0;
		const twVal = p. scoreTW != null ? p.scoreTW : null;
		div.innerHTML += `<br><span style="font-size:11px; color:#d2dedc;">K/D: <b>${killsVal}/${deathsVal}</b> | Score: <b>${scoreVal}</b>${twVal != null ? ` (TW: ${twVal})` : ""}</span>`;

		if (p.isAlive) {
			div.innerHTML += "<br>Height: " + Math.round(p.Y || 0) + "m";
			if (p.health > 0)
				div.innerHTML += " | Health: " + p.health;
		} else {
			div.innerHTML += `<br><span style="color:#ff8a80; font-weight:bold;">Status: Dead / Down</span>`;
		}
		const safeHash = p.hash ? escapeHtml(p.hash) : "";
		if (safeHash) {
			div.innerHTML += `<br><span style="font-size:11px;">Hash: <span id="playerSelectionHashVal" onclick="copyPlayerHash(event, '${safeHash}')" style="cursor: copy; user-select: all; font-family: monospace; font-size: 10.5px; color: #d8e6e4;" title="Click to copy hash">${safeHash}</span></span>`;
		} else {
			div.innerHTML += `<br><span style="font-size:11px;">Hash: <span style="font-family: monospace; font-size: 10.5px; color: #8fa3a1;" title="This demo file does not include player hashes">N/A</span></span>`;
		}

		const spdDiv = document.createElement("div");
		spdDiv.id = "selection_SpeedAcousticContainer";
		spdDiv.style.cssText = "margin-top: 2px;";
		div.appendChild(spdDiv);

		const actionsDiv = document.createElement("div");
		actionsDiv.style.cssText = "margin-top: 5px; display: flex; flex-wrap: wrap; gap: 4px;";
		const isFollowing = (typeof options_CameraTracking !== "undefined" && options_CameraTracking);
		const is1PV = (typeof options_FirstPersonView !== "undefined" && options_FirstPersonView);
		actionsDiv.innerHTML = `
			<button type="button" class="hud-mini-btn${isFollowing ? ' active' : ''}" onclick="event.stopPropagation(); if (typeof toggleCameraTracking === 'function') { toggleCameraTracking(); selection_UpdateInformationBox(); }" style="padding: 2px 6px; font-size: 10px; ${isFollowing ? 'background:#3a5250; color:#fff; border-color:#8fa3a1;' : ''}">${isFollowing ? 'Following [T]' : 'Follow [T]'}</button>
			<button type="button" class="hud-mini-btn${is1PV ? ' active' : ''}" onclick="event.stopPropagation(); if (typeof toggleFirstPersonView === 'function') { toggleFirstPersonView(); selection_UpdateInformationBox(); }" style="padding: 2px 6px; font-size: 10px; ${is1PV ? 'background:#3a5250; color:#fff; border-color:#8fa3a1;' : ''}" title="Toggle 3D First-Person View [F]">${is1PV ? '1PV Active [F]' : '1PV [F]'}</button>
			<button type="button" id="playerSelectionCopyHashBtn" class="hud-mini-btn" ${safeHash ? `onclick="copyPlayerHash(event, '${safeHash}', this)" style="padding: 2px 6px; font-size: 10px;" title="Copy player hash"` : `disabled style="padding: 2px 6px; font-size: 10px; opacity: 0.45; cursor: not-allowed;" title="No hash in this demo"`}>Copy Hash</button>
		`;
		div.appendChild(actionsDiv);

		updateSelectionSpeedAcousticLabel();

		if (p.team == 1)
			div.classList.add("color_Team1")
		else	
			div.classList.add("color_Team2")
	}
	// FOB / Hideout is selected
	else if (typeof SelectedFob !== "undefined" && SelectedFob != SELECTED_NOTHING && typeof AllFobs !== "undefined" && AllFobs[SelectedFob])
	{
		const fob = AllFobs[SelectedFob];
		const curT = (typeof CurrentTime !== "undefined" && typeof DemoStartTime !== "undefined")
			? Math.max(0.0, (CurrentTime - DemoStartTime) / 1000.0) : 0.0;
		const teamFac = (fob.team === 1)
			? (typeof OpForTeam !== "undefined" && OpForTeam ? OpForTeam.toUpperCase() : "OPFOR")
			: (typeof BluForTeam !== "undefined" && BluForTeam ? BluForTeam.toUpperCase() : "BLUFOR");
		// Count BOTH real supply crates in AllVehicles AND predicted supply crates within 50m of this FOB!
		let crateCount = 0;
		let crateUnits = 0;
		if (typeof AllVehicles !== "undefined") {
			for (const vid in AllVehicles) {
				const v = AllVehicles[vid];
				if (!v || !v.name) continue;
				const vn = v.name.toLowerCase();
				if (!vn.includes("supply_crate") && !vn.includes("supplycrate")) continue;
				const vx = (typeof v.getX === "function") ? v.getX() : v.X;
				const vz = (typeof v.getZ === "function") ? v.getZ() : v.Z;
				if (vx != null && vz != null && Math.hypot(vx - fob.X, vz - fob.Z) <= 50.0) {
					crateCount++;
					crateUnits += vn.includes("light_supply") ? 1 : 2;
				}
			}
		}
		if (typeof window.getActivePredictedCrates === "function") {
			const pCrates = window.getActivePredictedCrates(curT);
			for (let ci = 0; ci < pCrates.length; ci++) {
				const c = pCrates[ci];
				if (c.fobId === fob.id || Math.hypot(c.x - fob.X, c.z - fob.Z) <= 50.0) {
					crateCount++;
					crateUnits += (c.units || 2);
				}
			}
		}
		div.innerHTML = `
			<div style="font-size: 11px; line-height: 1.45; color: #fff; padding: 2px 0;">
				<div style="font-weight: bold; font-size: 12px; margin-bottom: 4px;">
					FOB / Firebase #${fob.id} (${escapeHtml(teamFac)})
				</div>
				<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; font-size: 10.5px; background: rgba(255,255,255,0.06); padding: 5px 6px; border-radius: 3px;">
					<div><b>Supplies:</b> ${crateCount} crate${crateCount === 1 ? "" : "s"} (${crateUnits}u)</div>
					<div><b>Pos Y:</b> ${(fob.Y || 0).toFixed(1)}</div>
					<div><b>Pos X:</b> ${(fob.X || 0).toFixed(1)}</div>
					<div><b>Pos Z:</b> ${(fob.Z || 0).toFixed(1)}</div>
				</div>
			</div>
		`;
		if (fob.team == 1) div.classList.add("color_Team1");
		else div.classList.add("color_Team2");
	}
	// Building Footprint is selected
	else if (typeof buildingHeightmap !== "undefined" && buildingHeightmap.selectedObb)
	{
		const b = buildingHeightmap.selectedObb;
		const typeStr = b.isVegetation ? "Vegetation Collision (Trunk)" : (b.isCustom ? "Custom Object" : (b.ignoreLOS ? "Non-LOS Barrier" : "PR Static Structure"));
		
		div.innerHTML = `
			<div style="font-size: 11px; line-height: 1.4; color: #fff; padding: 2px 0;">
				<div style="font-weight: bold; color: #fbbf24; font-size: 12px; margin-bottom: 3px; word-break: break-all;">
					${escapeHtml(b.name || 'Building')}
				</div>
				<div style="color: #94a3b8; font-size: 10px; margin-bottom: 5px;">
					Type: <span style="color: #38bdf8;">${typeStr}</span>
				</div>
				<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 2px 6px; font-size: 10.5px; background: rgba(255,255,255,0.06); padding: 5px 6px; border-radius: 3px;">
					<div><b>Width:</b> ${(b.width || 0).toFixed(1)}m</div>
					<div><b>Length:</b> ${(b.length || 0).toFixed(1)}m</div>
					<div><b>Height:</b> ${(b.height || 0).toFixed(1)}m</div>
					<div><b>Yaw/Rot:</b> ${(b.yaw || 0).toFixed(1)}°</div>
					<div><b>Pos X:</b> ${(b.x || 0).toFixed(1)}</div>
					<div><b>Pos Z:</b> ${(b.z || 0).toFixed(1)}</div>
					<div><b>Base Y:</b> ${(b.y || 0).toFixed(1)}</div>
					<div><b>Min Y:</b> ${(b.minY || 0).toFixed(1)}</div>
					<div><b>Max Y:</b> ${(b.maxY || 0).toFixed(1)}</div>
				</div>
			</div>
		`;
	}
}

function updateSelectionSpeedAcousticLabel() {
	const container = document.getElementById("selection_SpeedAcousticContainer");
	if (!container) return;

	if (typeof options_ShowSelectionSpeed === "undefined" || !options_ShowSelectionSpeed) {
		container.style.display = "none";
		return;
	}

	container.style.display = "block";

	if (typeof SelectedVehicle !== "undefined" && SelectedVehicle != SELECTED_NOTHING) {
		const veh = AllVehicles[SelectedVehicle];
		if (!veh || typeof getEntitySpeedKmh !== "function") return;
		const speedKmh = getEntitySpeedKmh(veh);
		let hasDriver = false;
		if (veh.Passengers && typeof veh.Passengers.forEach === "function") {
			veh.Passengers.forEach((pid) => {
				const passenger = AllPlayers[pid];
				if (passenger && (passenger.vehicleSlot === 0 || passenger.vehicleSlot == null || passenger.vehicleSlot === "0")) {
					hasDriver = true;
				}
			});
		}
		const prof = (typeof getVehicleAcousticProfile === "function")
			? getVehicleAcousticProfile(veh)
			: { hasEngine: true, moveRadius: 250, idleRadius: 60 };
		let acousticState = prof.hasEngine ? "Engine OFF" : "Stationary (No Engine)";
		if (hasDriver && prof.hasEngine) {
			let engineRadiusM = speedKmh >= 2.0 ? prof.moveRadius : prof.idleRadius;
			acousticState = speedKmh >= 2.0 ? `Driving (${engineRadiusM}m sound)` : `Engine Idle (${engineRadiusM}m sound)`;
		}
		container.innerHTML = `Speed: ${speedKmh.toFixed(1)} km/h<br>Acoustic: ${acousticState}`;
	} else if (typeof SelectedPlayer !== "undefined" && SelectedPlayer != SELECTED_NOTHING) {
		const p = AllPlayers[SelectedPlayer];
		if (!p || typeof getEntitySpeedKmh !== "function") return;
		const speedKmh = getEntitySpeedKmh(p);
		const st = (typeof getPlayerStance === "function") ? getPlayerStance(p, speedKmh) : { text: "Stationary (0m)" };
		container.innerHTML = `Speed: ${speedKmh.toFixed(1)} km/h<br>Acoustic: ${st.text}`;
	}
}

function kitNameToReadable(kitName) {
	if (!kitName || typeof kitName !== "string") return "";
	const raw = kitName.trim();
	if (!raw) return "";
	const parts = raw.split("_").filter(Boolean);
	if (parts.length === 0) return raw;

	const roleMap = {
		officer: "Officer",
		rifleman: "Rifleman",
		riflemanat: "Rifleman AT",
		riflemanap: "Rifleman AP",
		assault: "Assault",
		automaticrifleman: "Automatic Rifleman",
		ar: "Automatic Rifleman",
		support: "Support",
		mg: "Machine Gunner",
		medic: "Medic",
		engineer: "Combat Engineer",
		specialist: "Specialist",
		marksman: "Marksman",
		dmr: "Marksman",
		sniper: "Sniper",
		spotter: "Spotter",
		breacher: "Breacher",
		grenadier: "Grenadier",
		lat: "Light Anti-Tank",
		hat: "Heavy Anti-Tank",
		aa: "Anti-Air",
		crewman: "Crewman",
		pilot: "Pilot",
		commander: "Commander",
		sapper: "Sapper",
		civilian: "Civilian",
		collaborator: "Collaborator",
		insurgent: "Insurgent",
		cellleader: "Cell Leader",
		specops: "Spec Ops",
		scout: "Scout",
		rif: "Rifleman",
		smg: "SMG",
		shotgun: "Shotgun",
		pistol: "Pistol",
		grenade: "Grenadier",
		m79: "M79 Grenadier",
		claymore: "Claymore",
		knife: "Knife",
		scorpion: "Scorpion"
	};

	if (parts[0].toLowerCase() === "gungame" && parts.length >= 3) {
		const roleKey = parts[2].toLowerCase();
		const roleLabel = roleMap[roleKey] || (roleKey.charAt(0).toUpperCase() + roleKey.slice(1));
		return "Gungame " + roleLabel;
	}

	const faction = parts[0].toUpperCase();
	const roleKey = (parts[1] || "").toLowerCase();
	const roleLabel = roleMap[roleKey] || (roleKey ? (roleKey.charAt(0).toUpperCase() + roleKey.slice(1)) : "");
	return roleLabel ? (faction + " " + roleLabel) : faction;
}