"use strict;"

var _vehDialogOpen = false;
var _vehTablesDirty = new Set();

$(() => $("#vehiclesContainer").dialog(
{
	containment: "#mainContainer",
	height: 250,
	width: 630,
	minHeight: 200,
	minWidth: 320,
	maxWidth: 630,
	autoOpen: false,
	title: "Active Vehicles (C)",
	open: function () {
		_vehDialogOpen = true;
		if (_vehTablesDirty.size > 0) {
			const toFlush = Array.from(_vehTablesDirty);
			_vehTablesDirty.clear();
			for (let k = 0; k < toFlush.length; k++) {
				if (toFlush[k] in vehicleTables && toFlush[k] in AllVehicles) {
					vehicleTable_Update(toFlush[k], true);
				}
			}
		}
	},
	close: function () {
		_vehDialogOpen = false;
	}
}))

var vehicleTables = {}

// Create a new table for a vehicle
function vehicleTable_Create(id)
{
	var v = AllVehicles[id]
	if (isVehicleContainer(id))
		return

	var table = document.createElement('table');
	table.setAttribute("vehicleid", id)
	table.classList.add("vehicleTable")

	const closure = id
	table.onclick = () => selection_SelectVehicle(closure)

	// Top row: vehicle name and icon with colspan 2
	var row = table.insertRow(0)
	var cell = row.insertCell(0)
	cell.colSpan = 2
	cell.innerHTML = ""

	if (v.team != 0 && v.ns_mapImage != null)
	{
		const icon = v.ns_mapImage[v.team - 1].cloneNode(false);
		icon.width = 16; icon.height = 16;
		cell.appendChild(icon)
	}


	// Try to find vehicle name in dictionary
	if (v.name in vehicleData)
		cell.innerHTML += escapeHtml(vehicleData[v.name].HudName)
	else
		cell.innerHTML += escapeHtml(v.name)

	vehicleTables[id] = table
	vehicleTable_Update(id)
	vehicleTable_WriteOne(id)
}

// Update a single vehicle's table (refresh player list, deferred when dialog is closed)
function vehicleTable_Update(i, force)
{
	var t = vehicleTables[i]
	var v = AllVehicles[i]
	if (!t || !v || isVehicleContainer(i))
		return
	const isSelectedVeh = (typeof SelectedVehicle !== "undefined" && SelectedVehicle != SELECTED_NOTHING && i == SelectedVehicle);
	if (!force && !_vehDialogOpen && !isSelectedVeh) {
		_vehTablesDirty.add(i);
		return;
	}

	while (t.rows.length > 1) {
		t.deleteRow(t.rows.length - 1);
	}

	var healthcell = t.insertRow(1).insertCell(0);
	healthcell.innerHTML = v.health + "/" + v.maxHealth;
	healthcell.colSpan = 2

	var row = 2

	// Go over the list 3 times
	//Find driver, Find gunners first, then passnegers
	for (var j = 0; j <= 2; j++)
		v.Passengers.forEach((i) => 
		{
			const p = AllPlayers[i]
			if (p.vehicleSlot == j)
				vehicleTable_AddPlayer(t, v, p, row++)
		
		})

	// Hide if vehicle is empty
	if (v.Passengers.size == 0)
		t.style.display = "none"
	else
		t.style.display = ""

}

// Add a row for a player.
function vehicleTable_AddPlayer(table, vehicle, player, rownum)
{
	var row = table.insertRow(rownum);
	row.setAttribute("onclick", "event.stopPropagation(); selection_SelectPlayer(" + player.id + ", false);");
	row.style.cursor = "pointer";
	if (typeof SelectedPlayer !== "undefined" && SelectedPlayer == player.id) {
		row.classList.add("vehicleTable-active-crew");
	}

	var seatName = player.vehicleSeatName || "";
	// See if we can remove vehiclename from seat name
	if (seatName.startsWith(vehicle.name))
	{
		seatName = seatName.substring(vehicle.name.length);
		if (seatName.startsWith("_"))
			seatName = seatName.substring(1);
		else if (seatName.length == "")
			seatName = "Driver";
	}

	// Capitalize first letter because not all seatnames are starting with caps
	if (seatName.length > 0) {
		seatName = seatName.charAt(0).toUpperCase() + seatName.substring(1);
	} else {
		seatName = "Passenger";
	}
	
	row.insertCell(0).innerHTML = escapeHtml(seatName);
	const nameCell = row.insertCell(1);
	nameCell.innerHTML = escapeHtml(player.name);

	// Append player's Kit Image
	if (player.ns_kitImage) {
		const imgNode = player.ns_kitImage.cloneNode(false);
		imgNode.width = 15;
		imgNode.height = 15;
		imgNode.style.verticalAlign = "text-bottom";
		imgNode.style.marginLeft = "5px";
		nameCell.appendChild(imgNode);
	}
}

function vehicleTable_UpdateAll()
{
	for (var i in AllVehicles)
		vehicleTable_Update(i)
}

function vehicleTable_Write()
{
	for (var id in vehicleTables)
		vehicleTable_WriteOne(id)
}

function vehicleTable_WriteOne(id)
{
	var T = vehicleTables[id]
	var V = AllVehicles[id]

	if (V.team != 0)
		vehicleTable_AppendSorted(V.team, T)

}

// Makes sure the vehicle table list is always sorted by id when we insert so they dont jump around
// finds the first table that has id greater than current and uses insertBefore on it
function vehicleTable_AppendSorted(team, table)
{
	// Find the first element with higher vehicleID (numeric compare)
	var list = $("#Team" + team + "Vehicles .vehicleTable").filter((i, e) =>
	{
		return Number(e.getAttribute("vehicleid")) > Number(table.getAttribute("vehicleid"))
	})
	if (list.length != 0)
		$("#Team" + team + "Vehicles")[0].insertBefore(table, list[0]);
	else
		$("#Team" + team + "Vehicles")[0].appendChild(table);
}

function vehicleTable_Remove(id)
{
	$(".vehicleTable[vehicleid='" + id + "']").remove()
	delete vehicleTables[id]
}