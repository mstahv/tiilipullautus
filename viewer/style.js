// Orienteering map style for all of Finland: contours, cliffs, knolls and vegetation made by Karttapullautin from laser
// scanning (pullautin.pmtiles, zooms 13-14, scripts/run-area.sh), and fields, waters, marshes, rock, buildings and names
// from the vector tiles of the National Land Survey of Finland (Maanmittauslaitos, MML below; layer names and
// kohdeluokka codes are those of its Topographic Database). Roads and paths from OpenStreetMap or, by a setting, from
// MML. Colours in the spirit of ISOM and MapAnt (www.mapant.fi).
//
// At zooms below 13 the contours come from the MML tiles.
import { baseStyle } from "./config.js";
const MML = "mml";
const KP = "pullautin";
// planetiler/OsmRoads.java, OsmBuildings.java, OsmAreas.java
const OSM_ROADS = "osm-roads";
const OSM_BUILDINGS = "osm-buildings";
const OSM_AREAS = "osm-areas";

// Printing colours of ISOM 2017 (IOF: Map specifications, printing and colour definitions, 2022): black 0/0/0/100,
// brown 0/56/100/18 (PMS 471), yellow 0/27/79/0, green 76/0/91/0, dark green 100/0/80/30, blue 100/0/0/0,
// purple 35/85/0/0. Tints are screen percentages. Conversions for the display (setting "colors"):
//  - print (default): through the FOGRA39 printing profile (coated offset paper, FOGRA39L_coated.icc) to sRGB with the
//    relative colorimetric intent (lcms), i.e. as the printed map looks; tints converted from CMYK in the same way
//  - screen: CMYK -> RGB directly, as OCAD and OpenOrienteering Mapper show them (bright cyan and neon green)
//  - mixed: blues from the printing profile, others directly
const cmyk = (c, m, y, k) => "#" + [c, m, y].map((v) => Math.round(255 * (1 - v / 100) * (1 - k / 100)).toString(16).padStart(2, "0")).join("");
const tint = (hex, percent) => "#" + [1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * percent / 100).toString(16).padStart(2, "0")).join("");
const DIRECT = {
  black: cmyk(0, 0, 0, 100), brown: cmyk(0, 56, 100, 18), yellow: cmyk(0, 27, 79, 0), green: cmyk(76, 0, 91, 0),
  darkGreen: cmyk(100, 0, 80, 30), blue: cmyk(100, 0, 0, 0), purple: cmyk(35, 85, 0, 0),
};
const shared = { forest: "#ffffff", black: "#000000",
  // built-up area (MML 40200): olive as in MapAnt (the out-of-bounds area of ISOM)
  yard: "#c4ae20" };
const PALETTES = {
  print: {
    ...shared,
    // yellow 100 / 75 / 50 %; green 30 / 60 / 100 % and dark green; blue 70 / 100 %; brown 100 / 50 %; black 20 %
    open: "#fdc34d", meadow: "#fed27e", semiOpen: "#ffe1ac",
    green1: "#d2e6ca", green2: "#9ecc92", green3: "#39ab4e",
    green4: "#007a52",
    water: "#21bcef", stream: "#00a1e4",
    brown: "#d1761b", roadFill: "#ebba86",
    purple: "#b24893", rock: "#dadada",
  },
  screen: {
    ...shared,
    open: DIRECT.yellow, meadow: tint(DIRECT.yellow, 75), semiOpen: tint(DIRECT.yellow, 50),
    green1: tint(DIRECT.green, 30), green2: tint(DIRECT.green, 60), green3: DIRECT.green, green4: DIRECT.darkGreen,
    water: tint(DIRECT.blue, 70), stream: DIRECT.blue,
    brown: DIRECT.brown, roadFill: tint(DIRECT.brown, 50),
    purple: DIRECT.purple, rock: "#cccccc",
  },
};
PALETTES.mixed = { ...PALETTES.screen, water: PALETTES.print.water, stream: PALETTES.print.stream };
// The palette in use (buildStyle changes it by the setting). Fields open (ISOM 401), open land of Karttapullautin semiOpen
// (403), vegetation green 30/60/100 % (406, 408, 410), lakes water (301, dominant 70 %, black shoreline), streams and
// marsh patterns stream (304, 305, 307-310), contours brown, wide roads roadFill.
export const COLORS = { ...PALETTES.print };
export function setPalette(name) { Object.assign(COLORS, PALETTES[name] ?? PALETTES.print); }

const DEPRESSION = ["in", ["get", "kind"], ["literal", ["depression", "depression_index", "small_depression", "depression_intermed", "slope", "slope_intermed"]]];
// layers of clear-cuts (area2) by age
const CLEARCUTS = Object.fromEntries(["recent", "old"].map((i) => [i, ["maasto_alue", "maankaytto"].map((sl) => `clearcuts-${i}-${sl}`)]));

/** User settings (settings.js shows them, texts in i18n.js): id, default, and one of
 *  layers: layers whose visibility the setting controls, and hides: layers visible only when it is off;
 *  paints: () => [[layer, property, value when on, value when off]]; rebuild: true, the style is built again.
 *  options: [[value, visible layers]] makes the setting a list, otherwise it is on or off. */
export const SETTINGS = [
  { id: "colors", default: "print", rebuild: true, options: [["print"], ["mixed"], ["screen"]] },
  { id: "osm-roads", default: true,
    layers: ["osm-faint", "osm-small-path", "osm-path", "osm-track", "osm-drive", "osm-road-casing", "osm-road-fill"],
    hides: ["path", "track", "drive", "road-casing", "road-fill"] },
  // either data set is better in places; both on top of each other complete one another
  { id: "buildings", default: "mml", options: [["mml", ["building"]], ["osm", ["osm-building"]], ["both", ["building", "osm-building"]]] },
  // MML: built-up area (missing from some residential areas), OSM: residential areas and yards
  { id: "yards", default: "both", options: [["both", ["built-up", "osm-yard"]], ["mml", ["built-up"]], ["osm", ["osm-yard"]], ["none", []]] },
  // Open forest land of MML (39110, in the tiles from zoom 14): the laser scanning may be older than the felling, but an
  // old clear-cut may have grown trees again. Most dates are 2025-03, when the data set was created, and do not tell the
  // age; later ones are recent.
  { id: "clearcuts", default: "recent", options: [["recent", CLEARCUTS.recent], ["all", [...CLEARCUTS.recent, ...CLEARCUTS.old]], ["none", []]] },
  { id: "osm-extras", default: false,
    layers: ["osm-grass", "osm-orchard", "osm-paved", "osm-paved-edge", "osm-hedge", "osm-fence", "osm-fence-marks"] },
  { id: "uncertain-pits", default: false, layers: ["kp-pit-uncertain"] },
  { id: "intermediate", default: false, layers: ["kp-intermediate"] },
  // smoothing.js: the lines of the tiles as Bezier curves, so the address of the source changes
  { id: "smooth", default: false, rebuild: true },
  { id: "rock", default: false, layers: ["rock-maasto_alue", "rock-maankaytto"] },
  // depressions stand out anyway (slope ticks on the downhill side), so purple is optional
  { id: "purple", default: false,
    paints: () => [
      ["kp-contour", "line-color", ["case", DEPRESSION, COLORS.purple, COLORS.brown], COLORS.brown],
      ["kp-intermediate", "line-color", ["case", DEPRESSION, COLORS.purple, COLORS.brown], COLORS.brown],
      ["kp-formline", "line-color", ["case", DEPRESSION, COLORS.purple, COLORS.brown], COLORS.brown],
      ["kp-pit", "icon-image", "pit-purple", "pit-brown"],
      ["kp-pit-uncertain", "icon-image", "pit-purple", "pit-brown"],
    ] },
];

/** Visibility of the layers a setting controls, with a value: [[layer, visible]]. */
function visibilities(a, value) {
  if (a.options) {
    const shown = a.options.find(([v]) => v === value)?.[1] ?? [];
    return [...new Set(a.options.flatMap(([, t]) => t ?? []))].map((t) => [t, shown.includes(t)]);
  }
  return [...(a.layers ?? []).map((t) => [t, value]), ...(a.hides ?? []).map((t) => [t, !value])];
}

const kl = (...codes) => ["in", ["get", "kohdeluokka"], ["literal", codes]];
const kind = (...k) => ["in", ["get", "kind"], ["literal", k]];
// line width w15 at zoom 15; grows a little slower than the map when zooming (factor 1.6 / zoom)
const width = (w15, z0 = 10) => ["interpolate", ["exponential", 1.6], ["zoom"],
  z0, ["*", w15, 1 / 1.6 ** (15 - z0)], 15, w15, 20, ["*", w15, 1.6 ** 5]];
// A line layer whose width depends on the feature: a layer of its own for each width, split: [[condition, width], ...] in
// drawing order. In a single layer (case/match in line-width) MapLibre computes the width at the zoom of the tile, not of
// the map, and lines would widen and narrow at tile edges when the map is tilted. Ids: id, id~1, ... (see baseId).
const byWidth = (l, split) => split.map(([condition, w], i) => ({ ...l, id: i ? `${l.id}~${i}` : l.id,
  filter: l.filter ? ["all", l.filter, condition] : condition, paint: { ...l.paint, "line-width": w } }));
const baseId = (id) => id.split("~")[0];
// Karttapullautin tiles from zoom 13
const PZ = 13;

const area = (id, sl, codes, paint, extra = {}) => ({
  id, type: "fill", source: MML, "source-layer": sl, filter: kl(...codes),
  paint: typeof paint === "string" ? { "fill-color": paint } : paint, ...extra,
});
// the same kohdeluokka may be in either layer (maasto_alue, maankaytto)
const area2 = (id, codes, paint, extra) => ["maasto_alue", "maankaytto"].map((sl) => area(`${id}-${sl}`, sl, codes, paint, extra));
const kp = (id, type, layer, extra) => ({ id: "kp-" + id, type, source: KP, "source-layer": layer, minzoom: PZ, ...extra });

const osmArea = (cls, paint, minzoom = 13) => ({
  id: "osm-" + cls, type: "fill", source: OSM_AREAS, "source-layer": "area", minzoom,
  filter: ["==", ["get", "class"], cls], paint,
});

/** Fences and walls from OSM: a line with slanting ticks (fence, ISOM 516) or dots (wall, 513). */
function osmFences() {
  const layer = (id, classes, rest) => ({ id: "osm-" + id, source: OSM_AREAS, "source-layer": "barrier", minzoom: 14,
    filter: ["in", ["get", "class"], ["literal", classes]], ...rest });
  return [
    layer("hedge", ["hedge"], { type: "line", paint: { "line-color": COLORS.green3, "line-width": width(2) } }),
    layer("fence", ["fence", "wall"], { type: "line", paint: { "line-color": COLORS.black, "line-width": width(1.1) } }),
    layer("fence-marks", ["fence", "wall"], { type: "symbol", minzoom: 15, layout: {
      "symbol-placement": "line", "symbol-spacing": 24, "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-image": ["match", ["get", "class"], "wall", "fence-dot", "fence-tick"],
      "icon-size": ["interpolate", ["exponential", 1.6], ["zoom"], 15, 0.5, 20, 4] } }),
  ];
}

/** Roads and paths from OSM with the same symbols as those of MML. OSM also has small and faint paths (ISOM 506 and 507:
 *  0.18 mm, the latter with dashes in pairs) by the visibility of the path. */
function osmRoads() {
  const layer = (id, classes, paint, extra = {}) => ({
    id: "osm-" + id, type: "line", source: OSM_ROADS, "source-layer": "road",
    filter: ["all", ["in", ["get", "class"], ["literal", classes]], ["!", ["has", "tunnel"]]],
    paint: { "line-color": COLORS.black, ...paint }, ...extra,
  });
  const ROADS = ["major", "secondary", "minor"], LARGE = ["in", ["get", "class"], ["literal", ["major", "secondary"]]];
  const round = { "line-cap": "round", "line-join": "round" };
  const road = { layout: { ...round, "line-sort-key": ["match", ["get", "class"], "major", 3, "secondary", 2, 1] } };
  return [
    layer("faint", ["faint"], { "line-width": width(1.5), "line-dasharray": [5.5, 1.9, 5.5, 6] }, { minzoom: 13 }),
    layer("small-path", ["small_path"], { "line-width": width(1.5), "line-dasharray": [5.5, 1.9] }, { minzoom: 13 }),
    layer("path", ["path"], { "line-width": width(2.0), "line-dasharray": [6, 1.7] }, { minzoom: 12 }),
    layer("track", ["track"], { "line-width": width(2.8), "line-dasharray": [7, 1.4] }, { minzoom: 11 }),
    layer("drive", ["drive"], { "line-width": width(2.8) }, { layout: round }),
    ...byWidth(layer("road-casing", ROADS, {}, road), [[["!", LARGE], width(6.6, 6)], [LARGE, width(9.4, 6)]]),
    ...byWidth(layer("road-fill", ROADS, { "line-color": COLORS.roadFill }, road), [[["!", LARGE], width(4.6, 6)], [LARGE, width(7, 6)]]),
  ];
}

function allLayers(names) {
  const RAILWAY = kl(14110, 14111, 14112, 14121, 14131, 14151, 14152);
  const IN_TUNNEL = ["<", ["coalesce", ["get", "tasosijainti"], 0], 0];
  // roads: 3 trunk and primary roads, 2 secondary roads and collector streets, 1 other roads and streets; large ones on top
  const ROADS = kl(12111, 12112, 12121, 12122, 12131, 12132);
  const ROAD_RANK = ["match", ["get", "kohdeluokka"], [12111, 12112], 3, [12121, 12122], 2, 1];
  const LARGE_ROAD = kl(12111, 12112, 12121, 12122);
  const INDEX = kind("index", "depression_index");
  const LARGE_STREAM = kl(36312, 36314);
  return [
    { id: "background", type: "background", paint: { "background-color": COLORS.forest } },

    // --- areas ---
    // clear-cuts at small zooms (closer up the vegetation of Karttapullautin), open fells
    ...area2("open-forest", [39110], "#fdecc9", { maxzoom: PZ }),
    ...area2("heath", [39120], COLORS.semiOpen),
    // rock (setting) below the vegetation, so that open land and thickets show on it; paler at small zooms, where the
    // generalised rock areas are large blotches
    ...area2("rock", [34100, 34700], { "fill-color": COLORS.rock,
      "fill-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 13, 0.85] }),
    // vegetation of Karttapullautin: open land and greens (level 1-7)
    kp("open", "fill", "vegetation", { filter: kind("open"), paint: { "fill-color": COLORS.semiOpen } }),
    kp("green", "fill", "vegetation", {
      filter: kind("green"),
      // the lighter levels (1-4) with the lightest green, the densest (5-) with the second: full greens were too heavy for
      // this classification
      paint: { "fill-color": ["step", ["get", "level"], COLORS.green1, 5, COLORS.green2] },
    }),
    // clear-cuts (setting) on top of the vegetation in the tint of its open land
    ...["recent", "old"].flatMap((age) => area2("clearcuts-" + age, [39110], COLORS.semiOpen, { minzoom: PZ,
      filter: ["all", kl(39110), [age === "recent" ? ">=" : "<", ["to-string", ["get", "alkupvm"]], "2025-04"]] })),
    // yards (built-up area) on top of the vegetation; towns paler at small zooms
    area("built-up", "maankaytto", [40200], { "fill-color": COLORS.yard,
      "fill-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.45, 13, 0.8, 14, 1] }),
    osmArea("yard", { "fill-color": COLORS.yard, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 13, 0.8, 14, 1] }, 10),
    osmArea("grass", { "fill-color": COLORS.open }),
    { ...osmArea("grass", { "fill-color": COLORS.open }), id: "osm-orchard", filter: ["==", ["get", "class"], "orchard"],
      paint: { "fill-pattern": "orchard" } },
    osmArea("paved", { "fill-color": COLORS.roadFill }),
    { ...osmArea("paved", {}), id: "osm-paved-edge", type: "line", paint: { "line-color": COLORS.black, "line-width": width(0.7) } },
    ...area2("field", [32611, 32612], COLORS.open),
    ...area2("meadow", [32800], COLORS.meadow),
    ...area2("park", [32900, 33100], COLORS.semiOpen),
    ...area2("sand", [34300], "#f4e09c"),
    ...area2("fill", [33000, 32500], "#e3dccb"),
    {
      id: "traffic-area", type: "fill", source: MML, "source-layer": "liikenne",
      filter: ["all", ["==", ["geometry-type"], "Polygon"], kl(32411, 32412, 32413, 32414, 32415, 32416, 32417, 32418, 32421, 32441, 32442)],
      paint: { "fill-color": ["match", ["get", "kohdeluokka"], 32421, "#e2dcd2", COLORS.semiOpen] },
    },
    // marshes with blue horizontal lines (ISOM 307 uncrossable, 308 marsh, 310 indistinct: staggered dashes); the patterns
    // are created on the page (addPatterns), larger at larger zooms
    ...area2("marsh-indistinct", [35300], { "fill-pattern": marshPattern("marsh-indistinct") }),
    ...area2("marsh", [35411, 35412], { "fill-pattern": marshPattern("marsh") }),
    ...area2("marsh-difficult", [35421, 35422], { "fill-pattern": marshPattern("marsh-difficult") }),
    { id: "water", type: "fill", source: MML, "source-layer": "vesisto_alue", paint: { "fill-color": COLORS.water } },
    { id: "shoreline", type: "line", source: MML, "source-layer": "vesisto_alue",
      paint: { "line-color": ["step", ["zoom"], COLORS.stream, 12, COLORS.black], "line-width": width(1.1, 8) } },

    // --- landforms ---
    // contours of MML at small zooms
    {
      id: "mml-contour", type: "line", source: MML, "source-layer": "korkeus", minzoom: 11, maxzoom: PZ,
      filter: ["==", ["get", "kohdeluokka"], 52100],
      paint: { "line-color": COLORS.brown, "line-opacity": 0.8, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.4, 13, 0.8] },
    },
    // Contours by ISOM 2017 (1 mm = 8 px at zoom 15): contour 0.14 mm, index contour 0.25 mm, form line 0.14 mm with dashes
    // of 2.0 mm and gaps of 0.25 mm. The full intermediate contours of Karttapullautin are drawn only by a setting; by
    // default the form lines show just the parts that are needed to describe the terrain.
    kp("intermediate", "line", "contour", {
      filter: kind("intermed", "depression_intermed", "slope_intermed"),
      paint: { "line-color": ["case", DEPRESSION, COLORS.purple, COLORS.brown], "line-width": width(1.1), "line-dasharray": [14, 1.8] },
    }),
    ...byWidth(kp("contour", "line", "contour", {
      filter: ["!", kind("intermed", "depression_intermed", "slope_intermed")],
      // round caps also because the seam of a closed contour would otherwise have a notch
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["case", DEPRESSION, COLORS.purple, COLORS.brown] },
    }), [
      [["!", INDEX], ["interpolate", ["exponential", 1.6], ["zoom"], 13, 0.5, 15, 1.1, 20, 11.6]],
      [INDEX, ["interpolate", ["exponential", 1.6], ["zoom"], 13, 0.9, 15, 2.0, 20, 21]],
    ]),
    kp("formline", "line", "formline", {
      layout: { "line-join": "round" },
      paint: { "line-color": COLORS.brown, "line-width": width(1.1), "line-dasharray": [14, 1.8] },
    }),
    kp("knoll", "circle", "knoll", {
      filter: kind("dotknoll", "uglydotknoll"),
      paint: { "circle-color": COLORS.brown, "circle-radius": ["interpolate", ["exponential", 1.6], ["zoom"], 13, 0.8, 15, 2, 20, 21] },
    }),
    // small depressions (ISOM 111): a brown half circle open to the north; the less certain ones of Karttapullautin (ugly)
    // separately, hidden by default (setting)
    ...[["pit", "udepression"], ["pit-uncertain", "uglyudepression"]].map(([id, k]) => kp(id, "symbol", "knoll", {
      filter: kind(k), minzoom: 14,
      layout: { "icon-image": "pit-brown", "icon-rotation-alignment": "map",
        "icon-size": ["interpolate", ["exponential", 1.6], ["zoom"], 14, 0.5, 15, 0.8, 20, 8.4],
        "icon-allow-overlap": true, "icon-ignore-placement": true },
    })),

    // --- streams, cliffs, boulders ---
    ...byWidth({ id: "stream", type: "line", source: MML, "source-layer": "vesisto_viiva", paint: { "line-color": COLORS.stream } }, [
      [["!", LARGE_STREAM], ["interpolate", ["exponential", 1.6], ["zoom"], 9, 0.5, 15, 1.2, 20, 12]],
      [LARGE_STREAM, ["interpolate", ["exponential", 1.6], ["zoom"], 9, 0.5, 15, 2.2, 20, 22]],
    ]),
    ...byWidth(kp("cliff", "line", "cliff", { layout: { "line-join": "round" }, paint: { "line-color": COLORS.black } }), [
      [["!", kind("cliff3", "cliff4")], width(1.9, 13)], [kind("cliff3"), width(2.6, 13)], [kind("cliff4"), width(3.6, 13)],
    ]),
    {
      id: "boulder", type: "circle", source: MML, "source-layer": "maasto_piste", minzoom: 14, filter: kl(34600, 34800),
      paint: { "circle-color": COLORS.black, "circle-radius": ["interpolate", ["exponential", 1.6], ["zoom"], 14, 1, 15, 1.6, 20, 17] },
    },

    // --- boundaries, roads, buildings ---
    {
      id: "field-edge", type: "line", source: MML, "source-layer": "maastoaluereuna", minzoom: 14,
      filter: ["all", ["==", ["get", "kohdeluokka"], 30211], ["in", ["get", "kartografinenluokka"], ["literal", [32611, 32612, 32800]]]],
      paint: { "line-color": COLORS.black, "line-width": width(0.6) },
    },
    { id: "power-line", type: "line", source: MML, "source-layer": "rakennelma", minzoom: 13, filter: kl(22311, 22312),
      paint: { "line-color": COLORS.black, "line-width": width(0.8) } },
    // Roads and paths by ISOM 2017 (mm on the map, here 1 mm = 8 px at zoom 15; MapLibre dashes are multiples of the width):
    //   drive (12141) and cycleway (12314): road, solid 0.35 mm
    //   track (12316): vehicle track, 0.35 mm, dashes 3.0 mm / gaps 0.25 mm
    //   path (12313): footpath, 0.25 mm, dashes 2.0 mm / gaps 0.25 mm
    // On a screen the 0.25 mm gaps would be 1-2 pixels, so they are a little longer. Larger roads as in MapAnt, orange with
    // black edges (ISOM: wide road).
    { id: "path", type: "line", source: MML, "source-layer": "liikenne", minzoom: 12, filter: kl(12313),
      paint: { "line-color": COLORS.black, "line-width": width(2.0), "line-dasharray": [6, 1.7] } },
    { id: "track", type: "line", source: MML, "source-layer": "liikenne", minzoom: 11, filter: kl(12316),
      paint: { "line-color": COLORS.black, "line-width": width(2.8), "line-dasharray": [7, 1.4] } },
    { id: "drive", type: "line", source: MML, "source-layer": "liikenne", filter: kl(12141, 12314),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": COLORS.black, "line-width": width(2.8) } },
    ...byWidth({
      id: "road-casing", type: "line", source: MML, "source-layer": "liikenne", filter: ROADS,
      layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ROAD_RANK }, paint: { "line-color": COLORS.black },
    }, [[["!", LARGE_ROAD], width(6.6, 6)], [LARGE_ROAD, width(9.4, 6)]]),
    ...byWidth({
      id: "road-fill", type: "line", source: MML, "source-layer": "liikenne", filter: ROADS,
      layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ROAD_RANK }, paint: { "line-color": COLORS.roadFill },
    }, [[["!", LARGE_ROAD], width(4.6, 6)], [LARGE_ROAD, width(7, 6)]]),
    ...osmFences(),
    ...osmRoads(),
    { id: "railway", type: "line", source: MML, "source-layer": "liikenne", filter: ["all", RAILWAY, ["!", IN_TUNNEL]],
      paint: { "line-color": COLORS.black, "line-width": width(2.2, 6) } },
    { id: "railway-dash", type: "line", source: MML, "source-layer": "liikenne", minzoom: 12,
      filter: ["all", RAILWAY, ["!", IN_TUNNEL]],
      paint: { "line-color": "#ffffff", "line-width": width(1.1, 6), "line-dasharray": [4, 4] } },
    { id: "pier", type: "line", source: MML, "source-layer": "rakennelma", minzoom: 13, filter: kl(45111, 45112),
      paint: { "line-color": COLORS.black, "line-width": width(1.2) } },
    { id: "building", type: "fill", source: MML, "source-layer": "rakennus", minzoom: 12, paint: { "fill-color": COLORS.black } },
    { id: "osm-building", type: "fill", source: OSM_BUILDINGS, "source-layer": "building", minzoom: 12, paint: { "fill-color": COLORS.black } },

    // --- names (as in the style of MML) ---
    ...names,
  ];
}

/** Builds the style. tilesUrl: pullautin.pmtiles, osmRoadsUrl, osmBuildingsUrl, osmAreasUrl: osm-*.pmtiles,
 *  settings: { id: value } (missing ones have their defaults, see SETTINGS). The map needs the protocols depression://
 *  (depressions.js) and smooth:// (smoothing.js: setting smooth). */
export async function buildStyle({ tilesUrl, osmRoadsUrl, osmBuildingsUrl, osmAreasUrl, settings = {} }) {
  setPalette(settings.colors);
  const mml = await baseStyle();
  const layers = allLayers(mml.layers.filter((l) => l["source-layer"] === "nimisto").map((l) => ({ ...l, source: MML })));
  for (const a of SETTINGS) {
    const value = settings[a.id] ?? a.default;
    const hidden = visibilities(a, value).filter(([, visible]) => !visible).map(([t]) => t);
    for (const l of layers) {
      if (hidden.includes(baseId(l.id))) l.layout = { ...l.layout, visibility: "none" };
      for (const [layer, property, on, off] of a.paints?.() ?? []) {
        if (baseId(l.id) !== layer) continue;
        const part = LAYOUT.has(property) ? "layout" : "paint";
        l[part] = { ...l[part], [property]: value ? on : off };
      }
    }
  }
  return {
    version: 8,
    name: "Orienteering map of Finland",
    glyphs: mml.glyphs,
    sources: {
      [MML]: { ...mml.sources.taustakartta, attribution: "Maanmittauslaitos (CC BY 4.0)" },
      [KP]: { type: "vector", url: (settings.smooth ? "smooth://" : "depression://") + tilesUrl,
        attribution: '<a href="https://github.com/karttapullautin/karttapullautin">Karttapullautin</a>, Maanmittauslaitos laser scanning (CC BY 4.0)' },
      // an attribution is shown only when layers of its source are visible
      [OSM_ROADS]: { type: "vector", url: "pmtiles://" + osmRoadsUrl,
        attribution: '<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap</a>' },
      [OSM_AREAS]: { type: "vector", url: "pmtiles://" + osmAreasUrl,
        attribution: '<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap</a>' },
      [OSM_BUILDINGS]: { type: "vector", url: "pmtiles://" + osmBuildingsUrl,
        attribution: '<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap</a>' },
    },
    layers,
  };
}

const LAYOUT = new Set(["icon-image", "visibility"]);

/** A changed setting to a running map. */
export function applySetting(map, id, value) {
  const a = SETTINGS.find((x) => x.id === id);
  const onMap = (layer) => map.getLayersOrder().filter((l) => baseId(l) === layer);
  for (const [t, visible] of a ? visibilities(a, value) : []) {
    for (const l of onMap(t)) map.setLayoutProperty(l, "visibility", visible ? "visible" : "none");
  }
  for (const [layer, property, on, off] of a?.paints?.() ?? []) {
    for (const l of onMap(layer)) {
      if (LAYOUT.has(property)) map.setLayoutProperty(l, property, value ? on : off);
      else map.setPaintProperty(l, property, value ? on : off);
    }
  }
}

function marshPattern(name) {
  return ["step", ["zoom"], `${name}-0`, 14.5, `${name}-1`, 15.5, `${name}-2`, 17, `${name}-3`];
}

/** Marsh patterns (blue horizontal lines): name -> [distance of the lines px, thickness px, dashed] at scale 1
 *  (zoom 14.5-15.5); ISOM: distance 0.75 mm, line 0.14 mm. The indistinct marsh has dashes of 12 px with gaps of 4 px,
 *  shifted by half a period on every other row. */
const MARSHES = { "marsh": [6, 1.5, false], "marsh-difficult": [4, 1.8, false], "marsh-indistinct": [6, 1.5, true] };
// zooms < 14.5 / 14.5-15.5 / 15.5-17 / >= 17
const MARSH_SCALES = [0.65, 1, 1.6, 2.6];
export function addPatterns(map) {
  const add = (id) => {
    const [name, i] = [id.replace(/-\d$/, ""), Number(id.slice(-1))];
    const s = MARSHES[name];
    if (!s || map.hasImage(id)) return;
    const k = MARSH_SCALES[i] * (globalThis.devicePixelRatio > 1 ? 2 : 1);
    const [gap, thickness, dashed] = s;
    const w = Math.round(16 * k), h = Math.round(gap * 2 * k), c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = COLORS.stream;
    const p = Math.max(1, Math.round(thickness * k));
    if (dashed) {
      g.fillRect(0, 0, Math.round(12 * k), p);
      g.fillRect(Math.round(8 * k), Math.round(h / 2), w - Math.round(8 * k), p);
      g.fillRect(0, Math.round(h / 2), Math.round(4 * k), p);
    } else {
      g.fillRect(0, 0, w, p);
      g.fillRect(0, Math.round(h / 2), w, p);
    }
    map.addImage(id, g.getImageData(0, 0, w, h), { pixelRatio: k / MARSH_SCALES[i] });
  };
  // small depression: a half circle on a 128 px canvas (pixelRatio 8 -> 16 px), sharp at large zooms too
  const pit = (id, color) => {
    if (map.hasImage(id)) return;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    g.strokeStyle = color; g.lineWidth = 16; g.lineCap = "butt";
    g.beginPath(); g.arc(64, 52, 38, 0, Math.PI); g.stroke();
    map.addImage(id, g.getImageData(0, 0, 128, 128), { pixelRatio: 8 });
  };
  const draw = (id, size, pixelRatio, f) => {
    if (map.hasImage(id)) return;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    g.strokeStyle = g.fillStyle = COLORS.black;
    f(g);
    map.addImage(id, g.getImageData(0, 0, size, size), { pixelRatio });
  };
  const all = () => {
    for (const n of Object.keys(MARSHES)) MARSH_SCALES.forEach((_, i) => add(`${n}-${i}`));
    pit("pit-brown", COLORS.brown);
    pit("pit-purple", COLORS.purple);
    draw("fence-tick", 64, 4, (g) => { g.lineWidth = 7; g.beginPath(); g.moveTo(32, 32); g.lineTo(46, 6); g.stroke(); });
    draw("fence-dot", 64, 4, (g) => { g.beginPath(); g.arc(32, 32, 13, 0, 2 * Math.PI); g.fill(); });
    // orchard (ISOM 413): green dots on yellow
    draw("orchard", 32, 4, (g) => {
      g.fillStyle = COLORS.open; g.fillRect(0, 0, 32, 32);
      g.fillStyle = COLORS.green3; g.beginPath(); g.arc(16, 16, 7, 0, 2 * Math.PI); g.fill();
    });
  };
  // images as soon as the style has loaded (before the first frame they are missing and MapLibre warns)
  map.on("style.load", all);
  map.on("styleimagemissing", (e) => (MARSHES[e.id.replace(/-\d$/, "")] ? add(e.id) : all()));
}
