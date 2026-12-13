// Derived from RealityTracker (https://github.com/yossizap/realitytracker)
// Licensed under the GNU General Public License v3.0 (GPL-3.0)
// Modified by [KKCK] AlcatraZ.jpg, 2026 - see LICENSE for full terms

"use strict";

//Loading order:
//
//0. Before everything:
//0.1 HideInterface() is called to hide all map related interface (playbar, map division, options, left bar)

//1. Icons, Map information JSON, Vehicle informaton JSON:
//1.1 loadIconsAndDictionaries() - Loads all icons and all json.
//1.2 When above done, stage1LoadingFininshed()
//1.2.1 Create a list of vehicle map icons that need to be colored.
//
//2. Demo load deciding phase:
//2.1 if we have a "demo" Query string, Skip to 3
//2.2 Show the demo loading interface and wait for input
//

//3. Demo loading:
//3.1 loadDemo(URL) or loadDemoFromFile() are called depending on input.
//3.1a connectToServer() //TODO
//3.2 When above is done, stage3LoadingFininshed()

//4. Parser goes through the demo and the browser downloads the map image async.
//4.1 when done, stage4LoadingFininshed


//5 Create a copy of the map image and draws the DOD on top 
//	so we have 2 versions one with DoDs and one without (so we dont have to draw the DoD polygons from scratch every draw call.)
//5.1 When above is done ShowInterface() is called and loading is done


// Initial Loading.
$(()=>
{
	hideInterface()
	setLoadingOverlayText("Preparing to load icons...")
	Canvas = $("#map")[0]
	Context = Canvas.getContext("2d")
	mapDiv = $("#mapDiv")[0]
	
	// add onclick listeners to squad tables
	for (var i=1;i<=2;i++)
		for (var j=1;j<=9;j++)
		{
			$("#Squad" + i + j)[0].rows[0].onclick = 
			((ClosureI,ClosureJ) =>
			{
				return (() => {selection_SelectSquad(ClosureI, ClosureJ)})
			})(i,j)
		}
			

	// draw canvas on resize 
	window.onresize = function() {requestUpdate()}
	
	$("#demoFileSelection")[0].addEventListener('change', loadDemoFromFile);
	
	$("#playBar")[0].addEventListener("mouseenter", showPlayBarBubble);
	$("#playBar")[0].addEventListener("mouseleave", hidePlayBarBubble);
	$("#playBar")[0].addEventListener('mousemove',  setPlayBarBubble)
	
	try {
		loadSettings();
	} catch (e) {}

	loadIconsAndDictionaries()
	
	//$(document).tooltip() TODO
});



var MapsURL = "Maps/" 
var TerrainMapsURL = "TerrainMaps/"
var TerrainDetailURL = "TerrainDetail/"
var HeightmapURL = "Heightmaps/"
var MapImage = null
var MapImageWithCombatArea = null
var TerrainImage = null
var TerrainImageFailed = false
var TerrainSplatImage = null
var TerrainSplatFailed = false
var TerrainDetailImages = {}
var TerrainDetailExpectedCount = 0


// Icons and data
var atlas = null
var atlasPNG = null
var atlasJSON_loaded = false
var atlasPNG_loaded = false

//var weaponsData

var vehicleData
var KitNameToImageDictionary
var heightmapData

var ThingsLoading = 1
function loadIconsAndDictionaries()
{
	ThingsLoading++
	
	$.getJSON("data.json", json => {
		//VEHICLES
		vehicleData = json.vehicles;
		// Keep empty MiniMapIcon intact so VehicleObject.initializeGraphics can derive from MenuIcon / ACV / deployable rules
		
		//ATLAS
		atlas = json.atlas;
		atlasJSON_loaded = true
		atlasLoaded()

		heightmapData = json.height;
		
		//KIT DICTIONARY
		KitNameToImageDictionary = json.kits
		objectLoaded();
		})
	
	ThingsLoading++
	atlasPNG = new Image()
	atlasPNG.onload = () =>
	{
		atlasPNG_loaded = true
		atlasLoaded()
		objectLoaded()
	}
	atlasPNG.src = "atlas.png"
	
	objectLoaded() //the entire function is considered "something" loading.
}


// Called when an icon has finished loading 
function objectLoaded()
{
	ThingsLoading--
	setLoadingOverlayText("Loading Icons... " + ThingsLoading + " Left")
	
	if (ThingsLoading == 0)
		stage1LoadingFininshed()
}


const ProjectileTypeShouldRotate = {
	0: false,	// PROJECTILE_TYPE_UNKNOWN = 0
	1: false,	// PROJECTILE_TYPE_MINE_VICTIM_AT = 1
	2: false,	// PROJECTILE_TYPE_MINE_VICTIM_AP = 2
	3: false,	// PROJECTILE_TYPE_MINE_REMOTE_AT = 3
	4: false,	// PROJECTILE_TYPE_MINE_REMOTE_AP = 4
	5: false,	// PROJECTILE_TYPE_C4_SMALL = 5
	6: false,	// PROJECTILE_TYPE_C4_LARGE = 6
	32: true,	// PROJECTILE_TYPE_AT_LIGHT = 32
	33: true,	// PROJECTILE_TYPE_AT_HEAVY = 33
	34: true,	// PROJECTILE_TYPE_AT_TOW = 34
	35: true,	// PROJECTILE_TYPE_AA_AA = 35
	36: true,	// PROJECTILE_TYPE_GRENADIER = 36
	37: true,	// PROJECTILE_TYPE_MORTAR = 37
	38: false,	//PROJECTILE_TYPE_GRENADEFRAG = 38
	39: false,	//PROJECTILE_TYPE_SMOKE = 39
	40: true,	//PROJECTILE_TYPE_TANKSHELL = 40
	41: false, // PROJECTILE_TYPE_SMOKE_IR = 41
}
const ProjectileTypeToImageName = {
	0: null,	// PROJECTILE_TYPE_UNKNOWN = 0
	1: "proj_mineat",	// PROJECTILE_TYPE_MINE_VICTIM_AT = 1
	2: "proj_mineap",	// PROJECTILE_TYPE_MINE_VICTIM_AP = 2
	3: "proj_mineatremote",	// PROJECTILE_TYPE_MINE_REMOTE_AT = 3
	4: "proj_mineapremote",	// PROJECTILE_TYPE_MINE_REMOTE_AP = 4
	5: "proj_c4",	// PROJECTILE_TYPE_C4_SMALL = 5
	6: "proj_c4satchel",	// PROJECTILE_TYPE_C4_LARGE = 6
	32: "proj_lat",	// PROJECTILE_TYPE_AT_LIGHT = 32
	33: "proj_hat",	// PROJECTILE_TYPE_AT_HEAVY = 33
	34: "proj_tow",	// PROJECTILE_TYPE_AT_TOW = 34
	35: "proj_aa",	// PROJECTILE_TYPE_AA_AA = 35
	36: "proj_grenadier",	// PROJECTILE_TYPE_GRENADIER = 36
	37: "proj_mortar",	// PROJECTILE_TYPE_MORTAR = 37
	38: "proj_frag",	//PROJECTILE_TYPE_GRENADEFRAG = 38
	39: "proj_smoke",	//PROJECTILE_TYPE_SMOKE = 39
	40: null,	//PROJECTILE_TYPE_TANKSHELL = 40
	41: "proj_smoke", // PROJECTILE_TYPE_SMOKE_IR = 41
}

var coloredIcons = {}
// TODO might be race condition here? probably done synchronized though because its not actual remote loading
function createColoredMapIcons()
{
	var imagesToColor = new Set()
	for (var vehicle in vehicleData) {
		const mmIcon = vehicleData[vehicle].MiniMapIcon;
		if (mmIcon && mmIcon !== "empty")
			imagesToColor.add(mmIcon);
	}
	
	for (var projectileType in ProjectileTypeToImageName)
		if (ProjectileTypeToImageName[projectileType] != null)
			imagesToColor.add(ProjectileTypeToImageName[projectileType]);

	// Ensure stationary weapon, ACV, AA and fallback minimap icons are always pre-colored
	const extraIcons = [
		"mini_stw_atgm", "mini_stw_aa_light", "mini_stw_aa_medium", "mini_stw_mortar", "mini_stw_mg",
		"mini_apc_light", "mini_tec_logi", "mini_trk_aa", "mini_aav_light", "mini_shp_light", "crosshair_uav"
	];
	extraIcons.forEach((k) => {
		imagesToColor.add(k);
	});
	
	imagesToColor.forEach((name) => {
		var tempImg = new Image()

		// This creates a proper closure. See http://javascriptissexy.com/understand-javascript-closures-with-ease/ Section 3.
		tempImg.onload =
			((closureName, closureImage) =>
			{
				return (() =>
				{
					coloredIcons[closureName] = colorImage(closureImage);
				})
			})(name, tempImg)

		const atlasDataUrl = loadImageFromAtlas(name)
		if (atlasDataUrl) {
			tempImg.onerror = onErrorLoading
			tempImg.src = atlasDataUrl
		}
	})

	// Crisp 32x32 PR-style tactical SVG icons for deployable fortifications/structures without atlas MiniMapIcon
	const customDeployableSvgs = {
		// Reinforced bunker / firebase / hideout / pillbox
		svg_dep_bunker: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="crispEdges">'
			+ '<polygon points="9,7 23,7 25,9 25,23 23,25 9,25 7,23 7,9" fill="#ffffff" stroke="#000000" stroke-width="2.4" paint-order="stroke"/>'
			+ '<rect x="12" y="12" width="8" height="8" fill="#000000"/>'
			+ '<rect x="14" y="14" width="4" height="4" fill="#ffffff"/>'
			+ '</svg>',
		// Command post / radio FOB
		svg_dep_commandpost: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="crispEdges">'
			+ '<rect x="8" y="10" width="16" height="14" fill="#ffffff" stroke="#000000" stroke-width="2.4" paint-order="stroke"/>'
			+ '<rect x="15" y="4" width="2" height="7" fill="#ffffff" stroke="#000000" stroke-width="2.0" paint-order="stroke"/>'
			+ '<rect x="11" y="14" width="10" height="2" fill="#000000"/>'
			+ '<rect x="11" y="18" width="10" height="2" fill="#000000"/>'
			+ '</svg>',
		// Sandbag wall / foxhole: curved "(" arc of rounded pill-shaped sandbags
		svg_dep_sandbags: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">'
			+ '<g fill="#ffffff" stroke="#000000" stroke-width="2.2" paint-order="stroke">'
			+ '<rect x="15" y="3" width="6.5" height="4.2" rx="2.1" transform="rotate(-38 18.2 5.1)"/>'
			+ '<rect x="11" y="7.5" width="6.5" height="4.2" rx="2.1" transform="rotate(-68 14.2 9.6)"/>'
			+ '<rect x="9.5" y="13.5" width="6.5" height="4.2" rx="2.1" transform="rotate(-90 12.7 15.6)"/>'
			+ '<rect x="11" y="19.8" width="6.5" height="4.2" rx="2.1" transform="rotate(68 14.2 21.9)"/>'
			+ '<rect x="15" y="24.5" width="6.5" height="4.2" rx="2.1" transform="rotate(38 18.2 26.6)"/>'
			+ '<rect x="15.5" y="13.5" width="5.5" height="4.0" rx="2.0" transform="rotate(-90 18.2 15.5)"/>'
			+ '</g>'
			+ '</svg>',
		// Razorwire barrier: overlapping coiled concertina loops with barbs
		svg_dep_razorwire: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">'
			+ '<g fill="none" stroke="#000000" stroke-width="4.2">'
			+ '<ellipse cx="7.5" cy="16" rx="4.2" ry="6.2"/>'
			+ '<ellipse cx="13.2" cy="16" rx="4.2" ry="6.2"/>'
			+ '<ellipse cx="18.8" cy="16" rx="4.2" ry="6.2"/>'
			+ '<ellipse cx="24.5" cy="16" rx="4.2" ry="6.2"/>'
			+ '<path d="M5,10 L7,8 M13,9 L15,8 M19,9 L21,8 M25,10 L27,8 M6,22 L8,24 M14,22 L16,24 M20,22 L22,24 M25,22 L27,24" stroke-width="3.0" stroke-linecap="round"/>'
			+ '</g>'
			+ '<g fill="none" stroke="#ffffff" stroke-width="1.8">'
			+ '<ellipse cx="7.5" cy="16" rx="4.2" ry="6.2"/>'
			+ '<ellipse cx="13.2" cy="16" rx="4.2" ry="6.2"/>'
			+ '<ellipse cx="18.8" cy="16" rx="4.2" ry="6.2"/>'
			+ '<ellipse cx="24.5" cy="16" rx="4.2" ry="6.2"/>'
			+ '<path d="M5,10 L7,8 M13,9 L15,8 M19,9 L21,8 M25,10 L27,8 M6,22 L8,24 M14,22 L16,24 M20,22 L22,24 M25,22 L27,24" stroke-width="1.2" stroke-linecap="round"/>'
			+ '</g>'
			+ '</svg>',
		// Concrete roadblock / barrier
		svg_dep_roadblock: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="crispEdges">'
			+ '<rect x="5" y="11" width="22" height="10" fill="#ffffff" stroke="#000000" stroke-width="2.4" paint-order="stroke"/>'
			+ '<rect x="9" y="14" width="4" height="4" fill="#000000"/>'
			+ '<rect x="19" y="14" width="4" height="4" fill="#000000"/>'
			+ '</svg>',
		// Combat support bridge (CSB): long dual-trackway bridge with central gap and flared )( approaches
		svg_dep_bridge: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">'
			+ '<g fill="#ffffff" stroke="#000000" stroke-width="2.4" stroke-linejoin="miter" paint-order="stroke">'
			+ '<polygon points="9,3 14,7 14,25 9,29 7,27 10,24 10,8 7,5"/>'
			+ '<polygon points="23,3 25,5 22,8 22,24 25,27 23,29 18,25 18,7"/>'
			+ '<rect x="13.5" y="10" width="5" height="2"/>'
			+ '<rect x="13.5" y="15" width="5" height="2"/>'
			+ '<rect x="13.5" y="20" width="5" height="2"/>'
			+ '</g>'
			+ '</svg>',
		// Supply / logistics pallet crate with cargo straps
		svg_dep_crate: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="crispEdges">'
			+ '<rect x="5" y="8" width="22" height="16" fill="#ffffff" stroke="#000000" stroke-width="2.4" paint-order="stroke"/>'
			+ '<rect x="10" y="9" width="2" height="14" fill="#000000"/>'
			+ '<rect x="20" y="9" width="2" height="14" fill="#000000"/>'
			+ '<rect x="6" y="13" width="20" height="1.8" fill="#000000"/>'
			+ '<rect x="6" y="17.5" width="20" height="1.8" fill="#000000"/>'
			+ '<rect x="14.5" y="10.5" width="3" height="2" fill="#000000"/>'
			+ '</svg>'
	};

	Object.keys(customDeployableSvgs).forEach((svgKey) => {
		const img = new Image();
		img.onload = () => {
			coloredIcons[svgKey] = colorImage(img);
			if (typeof requestUpdate === "function") requestUpdate();
		};
		img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(customDeployableSvgs[svgKey]);
	});
	
}

//Called when all icons are done loading. Now the demo needs to be selected or loaded.
function stage1LoadingFininshed() {
	createColoredMapIcons()

	if (typeof window.PrismLiveBridge !== "undefined" && window.PrismLiveBridge && window.PrismLiveBridge.enabled) {
		window.PrismLiveBridge.init();
		return;
	}

	const dbgParam = (getUrlParameter("debug") || "").toLowerCase();
	if (dbgParam && typeof window.DebugLab !== "undefined") {
		if (dbgParam === "mechanics" || dbgParam === "1") {
			const stn = parseInt(getUrlParameter("station") || "1", 10) || 1;
			window.DebugLab.launchMechanics(stn);
			return;
		} else if (dbgParam === "museum" || dbgParam === "assets" || dbgParam === "2") {
			const wing = getUrlParameter("wing") || "ground";
			window.DebugLab.launchAssetMuseum(wing);
			return;
		} else if (dbgParam === "structures" || dbgParam === "structs" || dbgParam === "3") {
			const cat = getUrlParameter("cat") || "0";
			const mp = getUrlParameter("map") !== null ? getUrlParameter("map") : "beirut";
			window.DebugLab.launchStructuresMuseum(cat, mp);
			return;
		}
	}

	if (getUrlParameter("demo")) { 
		setLoadingOverlayText("Preparing to load demo...")
		loadDemo(getUrlParameter("demo"), false)
	}
	else
	{
		showDemoSelectionInterface()
		setLoadingOverlayText("")
	}
}

//load live Demo from active server
function loadLiveDemo(IP,Port,Username,Password)
{
	if (!WebSocket)
	{
		console.log("Raw TCP sockets are not supported on this browser")
		return false
	}
	
	//network_connect(IP,Port,Username,Password,stage3LoadingFininshed, () => {}); //TODO some onerror callback
	//Wait for callback from onConnect and go to stage3 finished
}

var demoLink = null;
//LoadDemo from URL
function loadDemo(link, CredsNeeded)
{
	if (link == "")
		return false

	
	//Guarantee that link will use the same protocol as the window
	// (if it fails its probably a relative path)
	var originalProtocol = "https:"; 
	try {
		var url = new URL(link);
		originalProtocol = url.protocol;
		if (window.location.protocol != "file:")
			url.protocol = window.location.protocol;
		link = url.href;
	} catch (err) { }
	


	demoLink = link;
	//Manually set query string when loading from a URL
	if (history.pushState) 
	{
		var newurl = window.location.protocol + "//" + window.location.host + window.location.pathname; //get base URL
		newurl += '?demo=' + demoLink  //set demo link
		for (var arg of ["t", "cx", "cy", "czoom"])
			if (getUrlParameter(arg))
				newurl += '&' + arg + '=' + getUrlParameter(arg)  //set timestamp
		window.history.pushState({path:newurl},'',newurl);
	}
	
	
	var req = new XMLHttpRequest();
	req.open('GET', link);
	req.withCredentials = CredsNeeded
	req.responseType = "arraybuffer";


	req.onload = () =>
	{
	
		if (req.status == 401)
		{
			console.log("XMLHttpRequest returned 401, Trying again with 'withCredentials' flag set")
			return loadDemo(link, true)
		
		}
		
		if (req.status != 200 && req.status != 304)
		{
			setLoadingOverlayText("Error downloading demo file. Status code: "+req.status)
			return 
		}
		
		console.log("Request status: "+req.status)
		
		const buffer = req.response;
		
		//Set the global databuffer var (contains the file)
		window.DataBuffer = checkIfGZAndInflate(buffer);
		
		//Tell the message handler to cut the buffer into an array of dataviews of the buffer
		messageArrayObject.updateNewMessages()
		
		//All Messages parsed, call next stage
		stage3LoadingFininshed()
	}
	req.onprogress = e => 
	{
		const total = e.total ? Math.floor(e.total/1000) : "Unknown "
		setLoadingOverlayText("Loading Demo file... " + Math.floor(e.loaded / 1000) + "kb / " + total +"kb");
	}
	req.onerror= e => 
	{
			// Due to security reasons, its impossible to tell if network failure was due to CORS.
			console.log("Network error, retrying with cors proxy")
			setLoadingOverlayText("Error downloading demo file, retrying with CORS proxy...")
	}
	
	req.send();
	return true
}



function handleFileDrop(ev) {
	if (loadingComplete)
		return;

	ev.preventDefault();
	if (ev.dataTransfer.items) {
		if (ev.dataTransfer.items[0].kind === 'file') {
			const file = ev.dataTransfer.items[0].getAsFile();
			loadDemoFromFileObject(file);
		}
	
	}
	else {
		loadDemoFromFileObject(file);
	}
}
$(() => {
	document.addEventListener("drop", handleFileDrop);
	document.addEventListener("dragover", (ev) => ev.preventDefault());
});

//Load demo from selected file
function loadDemoFromFile()
{
	loadDemoFromFileObject($("#demoFileSelection")[0].files[0]);
}

function loadDemoFromFileObject(file) {
	if (!file) return;
	if (typeof window.DebugLab !== "undefined" && typeof window.DebugLab.clearEnvironment === "function") {
		window.DebugLab.clearEnvironment();
	}
	var reader = new FileReader()
	reader.onloadend = () => {
		window.loadDemoFromArrayBuffer(checkIfGZAndInflate(reader.result), file.name || "local.PRdemo");
	}
	reader.readAsArrayBuffer(file)

	$("#copyLink")[0].style["cursor"] = "not-allowed";
}

window.loadDemoFromArrayBuffer = function(buffer, label) {
	if (!buffer) return;
	loadingComplete = false;
	if (typeof Stop === "function") Stop();
	if (typeof playerRows !== "undefined") {
		for (var pid in playerRows) {
			try { playerRow_Remove(pid); } catch (e) {}
		}
	}
	if (typeof vehicleTables !== "undefined") {
		for (var vid in vehicleTables) {
			try { vehicleTable_Remove(vid); } catch (e) {}
		}
	}
	const srvTbl = document.getElementById("serverinfoTable");
	if (srvTbl) srvTbl.innerHTML = "";
	MapSize = 0;

	window.DataBuffer = buffer;
	if (typeof messageArrayObject !== "undefined" && messageArrayObject) {
		messageArrayObject.messages = [];
		messageArrayObject.pos = 0;
		messageArrayObject._lasttickIndex = 0;
		if (typeof messageArrayObject.updateNewMessages === "function") {
			messageArrayObject.updateNewMessages();
		}
	}
	stage3LoadingFininshed();
};


var isParsingDone = false

// Temp workaround until v4. I want to get rid of that mapdata.json completely for now.
const mapSizeDict = {
	"operation_falcon": 2,
	"tad_sae": 1,
	"operation_ghost_train": 1,
	"sahel": 2,
	"operation_marlin": 2,
	"burning_sands": 4,
	"pavlovsk_bay": 4,
	"xiangshan": 4,
	"karbala": 2,
	"goose_green": 2,
	"korengal": 1,
	"albasrah_2": 2,
	"operation_soul_rebel": 4,
	"shijiavalley": 4,
	"dragon_fly": 2,
	"gaza_2": 1,
	"hill_488": 1,
	"bijar_canyons": 4,
	"kokan_sp": 2,
	"khamisiyah": 4,
	"kokan": 2,
	"operation_archer": 2,
	"ramiel": 2,
	"qwai1": 2,
	"charlies_point": 2,
	"asad_khal": 1,
	"beirut": 2, 
	"jabal": 2,
	"lashkar_valley": 2,
	"wanda_shan": 4,
	"dovre_winter": 2,
	"yamalia": 4, 
	"dovre": 2,
	"hades_peak": 4,
	"kozelsk": 2,
	"the_falklands": 8,
	"fallujah_west": 1,
	"muttrah_city_2": 2,
	"kashan_desert": 4,
	"battle_of_ia_drang": 2,
	"iron_ridge": 2,
	"bamyan": 4,
	"saaremaa": 4,
	"assault_on_grozny": 2,
	"op_barracuda": 2,
	"fools_road": 2,
	"ulyanovsk": 2,
	"route": 2,
	"test_bootcamp": 1,
	"nuijamaa": 2,
	"sbeneh_outskirts": 2,
	"assault_on_mestia": 1,
	"black_gold": 4,
	"silent_eagle": 4,
	"test_airfield": 4,
	"vadso_city": 4,
	"iron_thunder": 4,
	"shahadah": 2,
	"outpost": 2,
}

//Called when demo buffer is acquired.
function stage3LoadingFininshed()
{
	hideDemoSelectionInterface()
	setLoadingOverlayText("Parsing demo")
	
	
	//Read up to server details message, update things like map name, layer, gamemode, team names.
	ReadServerDetails()
	
	if (MapSize == 0)
	{
		const mapKey = MapName ? MapName.toLowerCase() : "";
		if (typeof heightmapData !== "undefined" && MapName && heightmapData[MapName] && heightmapData[MapName].fullsize)
			MapSize = Number(heightmapData[MapName].fullsize) / 1024;
		else if (typeof PR_MAPS_DATABASE !== "undefined" && mapKey && PR_MAPS_DATABASE[mapKey] && PR_MAPS_DATABASE[mapKey].size_km)
			MapSize = PR_MAPS_DATABASE[mapKey].size_km;
		else if (MapName in mapSizeDict)
			MapSize = mapSizeDict[MapName];
		else
			MapSize = prompt("Map unknown, please enter map size (0.5,1,2,4,8)");
	}
	
	//Load this map's image (2D tactical map + legacy fallback) and clean 3D terrain texture
	const mapKeyLower = MapName ? MapName.toLowerCase() : "default";
	TerrainImage = null;
	TerrainImageFailed = false;
	downloadManager.download(MapsURL + mapKeyLower + ".png", "image", (img) => {
		MapImage = img;
		createMapImageWithCombatArea();
		if (typeof terrainRenderer !== "undefined" && terrainRenderer.initialized && (TerrainImageFailed || (typeof options_RealTerrain !== "undefined" && !options_RealTerrain))) {
			terrainRenderer.updateMapTexture();
		}
		requestUpdate();
	}, "Map image");
	downloadManager.download(TerrainMapsURL + mapKeyLower + ".webp?v=cal2", "image", (img) => {
		TerrainImage = img;
		TerrainImageFailed = false;
		if (typeof terrainRenderer !== "undefined" && terrainRenderer.initialized) {
			terrainRenderer.updateMapTexture();
		}
		requestUpdate();
	}, "3D Terrain texture", (d) => {
		TerrainImageFailed = true;
		downloadManager.cleanDownload(d);
		if (typeof terrainRenderer !== "undefined" && terrainRenderer.initialized && MapImage != null) {
			terrainRenderer.updateMapTexture();
		}
		requestUpdate();
	});

	// Phase 2 detail splatting assets (non-blocking: enhances close-up detail once downloaded)
	TerrainSplatImage = null;
	TerrainSplatFailed = false;
	TerrainDetailImages = {};
	TerrainDetailExpectedCount = 0;
	const detailMeta = (typeof TERRAIN_DETAIL_DB !== "undefined" && TERRAIN_DETAIL_DB) ? TERRAIN_DETAIL_DB[mapKeyLower] : null;
	if (detailMeta && Array.isArray(detailMeta.layers)) {
		downloadManager.download(TerrainMapsURL + mapKeyLower + "_splat.webp", "image", (img) => {
			TerrainSplatImage = img;
			if (typeof terrainRenderer !== "undefined" && terrainRenderer.initialized) {
				terrainRenderer.tryInitDetailResources();
			}
			requestUpdate();
		}, "3D Terrain splat", (d) => {
			TerrainSplatFailed = true;
			downloadManager.cleanDownload(d);
		});

		const uniqueStems = [];
		for (const lyr of detailMeta.layers) {
			if (lyr && lyr.tex && !uniqueStems.includes(lyr.tex)) {
				uniqueStems.push(lyr.tex);
			}
		}
		TerrainDetailExpectedCount = uniqueStems.length;
		for (const stem of uniqueStems) {
			downloadManager.download(TerrainDetailURL + stem + ".webp", "image", (img) => {
				TerrainDetailImages[stem] = img;
				if (typeof terrainRenderer !== "undefined" && terrainRenderer.initialized) {
					terrainRenderer.tryInitDetailResources();
				}
				requestUpdate();
			}, "Detail texture " + stem, (d) => {
				downloadManager.cleanDownload(d);
			});
		}
	}

	mapRenderer.init();

	// Load this map's heightmap raw and configuration
	heightmap.init(HeightmapURL + MapName + ".raw", heightmapData[MapName]); 
	
	// Load building heightmap if it exists for this map.
	// Falls back silently to terrain-only LOS when the file is absent.
	if (typeof buildingHeightmap !== 'undefined') {
		buildingHeightmap.load(MapName.toLowerCase(), heightmapData[MapName]);
	}

	// Apply default view distance for vision cone based on view_distances.txt
	if (typeof applyMapDefaultViewDistance === 'function') {
		applyMapDefaultViewDistance(MapName);
	}

	// TODO handle unknown flag names.
	bluforflag = icons[BluForTeam.toLowerCase() + "_cp"]
	opforflag = icons[OpForTeam.toLowerCase() + "_cp"]
	neutralflag = icons["neutral_cp"]
	
	// Parse the file and create checkpoints (while the map downloads!)
	ParseDemo_Start()

}

// Parse demo from start to end, count ticks and create checkpoints
// using hacks to make it assync because javascript is shit and there's no other way to force DOM update
function ParseDemo_Start()
{
	if (typeof analyserPreloader !== "undefined") analyserPreloader.resetResults()
	if (typeof resetPredictiveTimelineCollector === "function") resetPredictiveTimelineCollector()
	if (typeof resetJetFlightTracks === "function") resetJetFlightTracks()
	if (typeof markerDiagnostics !== "undefined") markerDiagnostics.length = 0
	if (typeof savedStates !== "undefined") savedStates = {}
	if (typeof LatestState !== "undefined") LatestState = -1
	if (typeof tickToTime !== "undefined") tickToTime = [0]
	if (typeof _timeCounter !== "undefined") _timeCounter = 0
	// Always reset InitialParse & entity tables so reloading/switching demos populates PlayerActionTimeline & MotionTracks!
	InitialParse = true
	isParsingDone = false
	isFastForwarding = true
	messagePos = 0
	Tick_Count = 0
	Tick_Current = 0
	if (typeof AllPlayers !== "undefined") AllPlayers = {}
	if (typeof AllVehicles !== "undefined") AllVehicles = {}
	if (typeof window !== "undefined") window.DemoInitialVehicleSpawns = {}
	if (typeof AllFobs !== "undefined") AllFobs = {}
	if (typeof AllRallies !== "undefined") AllRallies = {}
	if (typeof AllFlags !== "undefined") AllFlags = {}
	if (typeof AllCaches !== "undefined") AllCaches = {}
	if (typeof AllSLOrders !== "undefined") AllSLOrders = {}
	if (typeof AllProj !== "undefined") AllProj = {}

	ParseDemo_Part()
}
function ParseDemo_Part()
{
	const batchStart = performance.now();
	while (performance.now() - batchStart < 28)
	{
		for (var i = 0; i < 1000; i++)
		{
			if (!Update()) // if reached end of file, end
			{
				ParseDemo_End();
				return;
			}
		}
	}
	
	// Yield smoothly to let browser redraw progress UI
	updateLoadingStatus();
	setTimeout(ParseDemo_Part, 0);
}
function ParseDemo_End()
{
	isFastForwarding = false;
	isParsingDone = true
	InitialParse = false
	if (typeof finalizePredictiveTimeline === "function") finalizePredictiveTimeline()
	if (typeof finalizeJetFlightTracks === "function") finalizeJetFlightTracks()
	if (typeof markerDiagnosticsSummary === "function") markerDiagnosticsSummary()

	// Safe double-verification of demo tickrate (do NOT mutate TICKSPERSAVE after savedStates were built)
	if (typeof _timeCounter !== "undefined" && _timeCounter > 0 && typeof Tick_Count !== "undefined" && Tick_Count > 0) {
		const measuredHz = Tick_Count / _timeCounter;
		if (measuredHz > 0) {
			DetectedDemoHz = measuredHz;
		}
	} else if (typeof DemoTimePerTick !== "undefined" && DemoTimePerTick > 0) {
		DetectedDemoHz = 1.0 / DemoTimePerTick;
	}
	IsHighTickrateDemo = (DetectedDemoHz >= 10.0);

	const badgeElem = document.getElementById("lblDemoTickrateBadge");
	if (badgeElem) {
		badgeElem.textContent = `[${DetectedDemoHz.toFixed(1)} Hz ${IsHighTickrateDemo ? "High-Rate" : "Legacy"}]`;
		badgeElem.title = `Tasa de grabación detectada en el servidor: ${DetectedDemoHz.toFixed(2)} Hz`;
	}

	updateLoadingStatus()
	if (typeof analyserPreloader !== "undefined")
		analyserPreloader.run(stage4LoadingFininshed)
	else
		stage4LoadingFininshed();
}

var loadingComplete = false;
//called when demo parsing stage finishes
function stage4LoadingFininshed()
{
	writeServerInfoTable()
	//Remove status overlay
	setLoadingOverlayText("")
	
	//Remove demo selection interface
	hideDemoSelectionInterface() 
	
	//Register keyboard events once
	if (!window._keyListenersBound) {
		$(document).keydown(onKeyDown)
		$(document).keyup(onKeyUp)
		window._keyListenersBound = true
	}
	
	//Show the demo interface
	showInterface()
	
	try {
		Reset()
	} catch (e) {
		console.error("Error in Reset():", e);
	}
	
	//Load options from localStorage
	try {
		loadSettings()
	} catch (e) {
		console.error("Error in loadSettings():", e);
	}
	if (typeof terrainRenderer !== "undefined" && terrainRenderer.initialized) {
		terrainRenderer.updateDodOverlay();
	}

	// Auto-configure interpolation mode for high-rate vs legacy demo if user hasn't explicitly set an override in localStorage
	if (localStorage.getItem("options_Interpolation") === null) {
		options_Interpolation = !IsHighTickrateDemo; // High-rate defaults to raw server frames (false), legacy defaults to smooth (true)
		const interpCheckbox = document.getElementById("options_Interpolation");
		if (interpCheckbox) interpCheckbox.checked = options_Interpolation;
	}
	
	//Reset speed to 1
	setSpeed(1)
		
	try {
		onLoad()
	} catch (e) {
		console.error("Error in onLoad():", e);
	}

	if (typeof updateAnalyserSliderLabels === "function") {
		try { updateAnalyserSliderLabels(true); } catch (e) {}
	}
	
	if (getUrlParameter("t")) {
		const tick = getTickfromTimeString(getUrlParameter("t"))
		if (tick != -1)
			goTo(tick)
		else
			goTo(0)
	} else {
		goTo(0)
	}

	if (getUrlParameter("cx") && getUrlParameter("cy")) {
		const cx = parseFloat(getUrlParameter("cx"));
		const cy = parseFloat(getUrlParameter("cy"));
		const czoom = parseFloat(getUrlParameter("czoom"));
		if (!isNaN(cx) && !isNaN(cy))
			setCanvasCenterWithZoom(cx, cy, isNaN(czoom) ? 1 : czoom / options_canvasScale);
	} else {
		setCanvasCenterWithZoom(0, 0, 1);
	}

	const urlMode = getUrlParameter("mode");
	if (urlMode === "3dfree" || urlMode === "3dtop") {
		if (typeof toggle3dMode === "function") {
			toggle3dMode();
			if (urlMode === "3dtop" && viewportMode !== VIEWPORT_3D_TOPDOWN) {
				toggle3dMode();
			}
			if (typeof renderer3d !== "undefined" && renderer3d && renderer3d.initialized) {
				const x3 = parseFloat(getUrlParameter("x3"));
				const y3 = parseFloat(getUrlParameter("y3"));
				const z3 = parseFloat(getUrlParameter("z3"));
				const yaw3 = parseFloat(getUrlParameter("yaw"));
				const pitch3 = parseFloat(getUrlParameter("pitch"));
				if (!isNaN(x3) && !isNaN(y3) && !isNaN(z3)) {
					renderer3d.cameraPos[0] = x3;
					renderer3d.cameraPos[1] = y3;
					renderer3d.cameraPos[2] = z3;
				}
				if (!isNaN(yaw3)) renderer3d.cameraYaw = yaw3;
				if (!isNaN(pitch3)) renderer3d.cameraPitch = pitch3;
			}
		}
	}

	if (typeof analyserTimeline !== "undefined") {
		try { analyserTimeline.draw(); } catch (e) {}
	}

	//Draw the canvas for the first time
	requestUpdate();

	// Chrome hack: draw again a second later, its doing some async caching and images are not ready
	setTimeout(requestUpdate, 300);

	// Start non-blocking progressive background model streaming after 2D playback is established
	setTimeout(() => {
		if (typeof entities3dRenderer !== "undefined" && typeof entities3dRenderer.startProgressiveBackgroundPreload === "function") {
			entities3dRenderer.startProgressiveBackgroundPreload();
		}
	}, 1200);

	loadingComplete = true;
	if (typeof window._onDebugDemoLoaded === "function") {
		const cb = window._onDebugDemoLoaded;
		window._onDebugDemoLoaded = null;
		try { cb(); } catch (e) { console.error("DebugLab post-load error:", e); }
	}
}

function writeServerInfoTable()
{
	serverInfoTableAddLine("Server name", ServerName)
	serverInfoTableAddLine("Round start time", new Date(StartTime * 1000).toGMTString())
	serverInfoTableAddLine("Max Players", MaxPlayers)
	serverInfoTableAddLine("Map name", MapName)
	serverInfoTableAddLine("Map mode", GameMode)
	serverInfoTableAddLine("Map layer", Layer)
	serverInfoTableAddLine("Round length", roundLength)
	const hzText = (typeof DetectedDemoHz !== "undefined" && DetectedDemoHz > 0) ? `${DetectedDemoHz.toFixed(1)} Hz (${IsHighTickrateDemo ? "High-Rate Server" : "Legacy 3Hz"})` : "3.0 Hz (Legacy)";
	serverInfoTableAddLine("Demo Tickrate", hzText);
}

function showDemoSelectionInterface()
{
	$("#DemoSelectionInterface")[0].style.display = "block";
}
function hideDemoSelectionInterface()
{
	$("#DemoSelectionInterface")[0].style.display = "none";
}

function onErrorLoading()
{
	//Planned: deal with 404/503
	console.log("Error loading item")
}

function unload()
{
	//planned. 
}


//misc
function hideInterface()
{
	$.each($(".hideAtStart"), (i,e) => {e.style.display = "none"})
}

function showInterface()
{
	$.each($(".hideAtStart"), (i,e) => {e.style.display = ""})
}


function updateLoadingStatus()
{
	const T2 = isParsingDone ? "Done" : Tick_Count
	setLoadingOverlayText("Parsing demo<br>Ticks Parsed: "+T2)
}

function setLoadingOverlayText(Text)
{
	if (Text == "")
	{
		$("#loadingStatusOverlay")[0].style.display = "none"
	}
	else
	{
		$("#loadingStatusOverlay")[0].style.display = "block"
		$("#loadingStatusOverlay")[0].innerHTML = Text
	}
}


function checkIfGZAndInflate(demobuffer)
{
	var dataview = new Uint8Array(demobuffer)
	if(dataview[0] == 0x78 && //This is always true for GZ
	   dataview[1] == 0x9c)  //This marks the selected compression level. It will change if we change compression level. w/e good enough
	{
		console.log("Detected GZ, decompressing")
		return (new Zlib.Inflate(dataview)).decompress().buffer;
	}
	else
	{
		console.log("Not GZ")
		return demobuffer
	}
}


const fillstyle_neutral = "rgba(128, 128, 128, 0.4)";
const fillstyle_red = "rgba(255, 0, 0, 0.2)";
const fillstyle_blue = "rgba(0, 0, 255, 0.2)";
function createMapImageWithCombatArea()
{
	if (MapImageWithCombatArea)
		return
	
	//The scaling functions used here rely on CameraX/Y zeroed
	const CameraXTemp = CameraX
	const CameraYTemp = CameraY
	CameraX = 0
	CameraY = 0
	
	const c = document.createElement('canvas');
	const context = c.getContext("2d")
	c.width = MapImage.width
	c.height = MapImage.height
	context.drawImage(MapImage,0,0)
	
	currentDODList.forEach(function (CA)
	{
		if (CA.inverted == 1) //todo
			return
		
		if (CA.team == 0)
			context.fillStyle = fillstyle_neutral
		else if (CA.team == 2)
			context.fillStyle = fillstyle_red
		else
			context.fillStyle = fillstyle_blue
		
		context.beginPath()
		CA.points.forEach(function (Point)
		{
			const x = XtoCanvas(Point[0]) *2
			const y = YtoCanvas(Point[1]) *2
			context.lineTo(x,y)
		})
		context.closePath()
		
		context.fill()
	})
	
	MapImageWithCombatArea = c;
	if (typeof terrainRenderer !== "undefined" && terrainRenderer.initialized && !(typeof TerrainImage !== "undefined" && TerrainImage != null)) {
		terrainRenderer.updateMapTexture(MapImageWithCombatArea);
	}
	
	CameraX=CameraXTemp
	CameraY=CameraYTemp
}

// Gets an image and returns an array of 4 images where white is replaced by [blue,red,green,white] (No efficient way of real time coloring on canvas?)
function colorImage(white)
{
	var c = document.createElement('canvas');
	var context = c.getContext("2d")
	c.width = white.width
	c.height = white.height
	
	
	context.drawImage(white,0,0)
	var blue = context.getImageData(0, 0, c.width, c.height)
	var red = context.getImageData(0, 0, c.width, c.height)
	var green = context.getImageData(0, 0, c.width, c.height)

	
	for (var i=0;i<blue.data.length;i+=4)
	{
		  // is white enough pixel (Some PR icons are not full white for some reason)
		  if(blue.data[i]>220 &&
			 blue.data[i+1]>220 &&
			 blue.data[i+2]>220
		)
		{
			// change to some colors 
			blue.data[i]=0;
			blue.data[i+1]=64;
			blue.data[i+2]=255;
			
			red.data[i]=255;
			red.data[i+1]=0;
			red.data[i+2]=0;
			
			green.data[i]=0;
			green.data[i+1]=255;
			green.data[i+2]=0;
		}
	}
	
	context.putImageData(blue,0,0)
	blue = new Image()
	blue.src = c.toDataURL()
	
	context.putImageData(red,0,0)
	red = new Image()
	red.src = c.toDataURL()
	
	context.putImageData(green,0,0)
	green = new Image()
	green.src = c.toDataURL()
	
	return [red, blue, green, white];
}

// Load settings from local storage
function loadSettings()
{
	delete localStorage["options_DrawBuildingWireframes"];
	delete localStorage["options_CameraTracking"];

	$("input[id^='options_']").each(function() {
		const id = this.id;
		if (this.type === "checkbox") {
			window[id] = this.checked;
		} else if (this.type === "range") {
			window[id] = parseFloat(this.value);
		}
	});

	// Override with localStorage if previously saved by the user
	for (var Name in localStorage) 
		if (Name.startsWith("options_") && Name !== "options_DrawBuildingWireframes" && Name !== "options_CameraTracking" && Name !== "options_VisionConeRange")
		{
			try {
				const val = JSON.parse(localStorage[Name]);
				window[Name] = val;

				const elem = document.getElementById(Name);
				if (elem) {
					if (elem.type === "checkbox")
						elem.checked = !!val;
					else if (elem.type === "range" || elem.tagName === "SELECT")
						elem.value = String(val);
				}
			} catch (e) {}
		}

	if (localStorage.getItem("options_VisionConeQuality") !== null && typeof setVisionConeQuality === "function") {
		try {
			const q = JSON.parse(localStorage.getItem("options_VisionConeQuality"));
			if (q) setVisionConeQuality(q);
		} catch (e) {}
	}

	window.options_DrawBuildingWireframes = false;
	const wireframeElem = document.getElementById("options_DrawBuildingWireframes");
	if (wireframeElem) wireframeElem.checked = false;

	window.options_CameraTracking = false;
	const camTrackElem = document.getElementById("options_CameraTracking");
	if (camTrackElem) camTrackElem.checked = false;

	if (typeof updateHudDependencies === "function") {
		updateHudDependencies();
	} else {
		const detailElem = document.getElementById("options_TerrainDetail");
		if (detailElem && typeof window.options_RealTerrain !== "undefined") {
			detailElem.disabled = !window.options_RealTerrain;
		}
	}
}
