// Derived from RealityTracker (https://github.com/yossizap/realitytracker)
// Licensed under the GNU General Public License v3.0 (GPL-3.0)
// Modified by [KKCK] AlcatraZ.jpg, 2026 - see LICENSE for full terms

"use strict;"
var playerRows = {}
var _scoreboardIsOpen = false;
var _scoreboardDirty = false;
var _scoreboardLastAllMs = 0;

$(() =>
{
	$("#scoreBoardContainer").dialog(
	{
		title: "ScoreBoard (Z)",
		containment: "#mainContainer",
		id: "scoreBoardDialog",
		resizable: "n, s",
		height: 500,
		width: 465,
		minHeight: 200,
		minWidth: 465,
		maxWidth: 465,
		autoOpen: false,
		open: function () {
			_scoreboardIsOpen = true;
			if (_scoreboardDirty) {
				_scoreboardDirty = false;
				playerRow_UpdateAll(true);
			}
		},
		close: function () {
			_scoreboardIsOpen = false;
		}
	})
})

// Creates a new row object and assigns event functions to it
function playerRow_Create(id)
{
	var row = document.createElement("TR")

	row.setAttribute("playerid", id);
	row.setAttribute("playername", AllPlayers[id].name);

	for (var i = 0; i < 4; i++)
		row.insertCell(i)

	row.cells[0].textContent = AllPlayers[id].name
	row.classList.add("player-row")
	row.onclick = function ()
	{
		// Deselect if clicking the already-selected player, or clicking a crew member when only the vehicle is selected.
		if (SelectedPlayer == id || (SelectedPlayer == SELECTED_NOTHING && SelectedVehicle != SELECTED_NOTHING && SelectedVehicle == AllPlayers[id].vehicleid))
			selection_SelectPlayer(SELECTED_NOTHING)
		else
			selection_SelectPlayer(id,true)
	}

	playerRows[id] = row
}

// Update the row with all new information (diffed to avoid redundant DOM & cloneNode churn)
function playerRow_Update(id, force)
{
	if (!force && !_scoreboardIsOpen) {
		_scoreboardDirty = true;
		return;
	}
	var p = AllPlayers[id]
	var row = playerRows[id]
	if (!p || !row) return;

	var alive = !!p.isAlive;
	if (row._lastAlive !== alive) {
		row._lastAlive = alive;
		if (alive) row.classList.remove("player-row-dead");
		else row.classList.add("player-row-dead");
	}

	var isSL = !!p.isSquadLeader;
	if (row._lastSL !== isSL) {
		row._lastSL = isSL;
		if (isSL) row.classList.add("player-row-squadlead");
		else row.classList.remove("player-row-squadlead");
	}

	if (row._lastName !== p.name) {
		row._lastName = p.name;
		row.cells[0].textContent = p.name;
	}
	if (p.hash && row._lastHash !== p.hash) {
		row._lastHash = p.hash;
		row.title = "Hash: " + p.hash;
	}

	var kdStr = p.kills + "/" + p.deaths;
	if (row._lastKD !== kdStr) {
		row._lastKD = kdStr;
		row.cells[1].textContent = kdStr;
	}

	var kitSrc = (p.kit != "" && p.ns_kitImage) ? (p.ns_kitImage.src || p.kit) : "";
	if (row._lastKitSrc !== kitSrc) {
		row._lastKitSrc = kitSrc;
		row.cells[2].textContent = "";
		if (kitSrc !== "" && p.ns_kitImage) {
			const imgNode = p.ns_kitImage.cloneNode(false);
			imgNode.width = 16; imgNode.height = 16;
			row.cells[2].appendChild(imgNode);
		}
	}

	var vobj = (p.vehicleid >= 0 && (p.vehicleid in AllVehicles)) ? AllVehicles[p.vehicleid] : null;
	var vehSrc = (vobj && vobj.ns_menuImage != null) ? (vobj.ns_menuImage.src || vobj.name) : "";
	if (row._lastVehSrc !== vehSrc) {
		row._lastVehSrc = vehSrc;
		row.cells[3].textContent = "";
		if (vehSrc !== "" && vobj && vobj.ns_menuImage) {
			const icon = vobj.ns_menuImage.cloneNode(false);
			icon.width = 16; icon.height = 16;
			row.cells[3].appendChild(icon);
		}
	}
}

// Deselect all players
function playerRow_PlayerDeselectAll()
{
	$(".player-row-selected").removeClass("player-row-selected")
}

function playerRow_UpdateAll(force)
{
	if (!force && !_scoreboardIsOpen) {
		_scoreboardDirty = true;
		return;
	}
	var now = performance.now();
	if (!force && now - _scoreboardLastAllMs < 200) {
		return;
	}
	_scoreboardLastAllMs = now;
	for (var i in AllPlayers)
		playerRow_Update(i, true)
}

function playerRow_Remove(id)
{
	delete playerRows[id]
	$(".player-row[playerid='" + id + "']").remove()
}


// Readds the player to the scoreboard list so he can be at the right spot after changing squad or team
function playerRow_ReAdd(i)
{
	$("#scoreBoard .player-row[playerid='" + i + "']").remove();

	var p = AllPlayers[i]
	if (p.team == 0)
		return

	var Table
	// figure out which table does the player belong to
	// is in squad
	if (p.squad != 0)
		Table = $("#Squad" + p.team + p.squad)[0]
	// isCommander 
	else if (p.isSquadLeader)
		Table = $("#Commander" + p.team)[0]
	// is unassigned 
	else
		Table = $("#Unassigned" + p.team)[0]

	// Append as first child if squad leader. 
	if (p.isSquadLeader)
		Table.insertBefore(playerRows[i], Table.firstChild)
	else
		Table.appendChild(playerRows[i])
}

// Clears the scoreboard and readds the rows
function playerRow_Write()
{
	for (var i in AllPlayers)
		playerRow_ReAdd(i)
}