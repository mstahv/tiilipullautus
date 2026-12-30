// 3D: the section in the settings panel and the additions to the style (terrain, hillshade, buildings).
// When it is off (the default), nothing is added to the style and the terrain code (terrain.js) is not loaded.
// The state is only in the fragment of the address: &3d=default, or what differs, e.g. &3d=exaggeration:3,shade:60,far:1
import { translate } from "./i18n.js";

const DEFAULTS = { exaggeration: 1.5, terrain: "contours", shade: 35, buildings: 1.5, far: 0 };
// smallest, largest, step
const LIMITS = { exaggeration: [1, 8, 0.5], shade: [0, 100, 5], buildings: [0, 5, 0.5] };
// the contours start at this zoom; farther away 3D only with the choice far (Mapterhorn)
const NEAR = 13;
const PITCH = 55;
const MAPTERHORN = { tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"], maxzoom: 15,
  attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>' };

// Heights of buildings (m). MML only knows whether there are 1-2 floors or more: the estimate is from the low end, so that
// the more exact height of OSM (h: height or building:levels) at the same place usually shows above it.
const codes = (...k) => ["in", ["get", "kohdeluokka"], ["literal", k]];
const MML_HEIGHT = ["case", codes(42270), 15, codes(42261, 42260), 3, ["==", ["get", "kerrosluku"], 2], 10, codes(42241, 42221), 6, 4.5];
const OSM_HEIGHT = ["coalesce", ["get", "h"], ["get", "est"], 4.5];

// Layers of the style: the hillshade goes below the layer shade, extruded buildings below the first one matching buildings;
// mml, osm: the flat building layers.
const LAYERS = { shade: "kp-intermediate", mml: "building", osm: "osm-building",
  buildings: (l) => l.type === "symbol" && l["source-layer"] === "nimisto" };

const parts = () => location.hash.slice(1).split("&").filter(Boolean);

/** State from the fragment: { on, exaggeration, terrain, shade, buildings, far }; invalid values as defaults. */
function readState() {
  const part = parts().find((o) => o.startsWith("3d="));
  const state = { ...DEFAULTS, on: part !== undefined };
  for (const t of decodeURIComponent(part?.slice(3) ?? "").split(",")) {
    const [id, value] = t.split(":");
    if (id === "terrain" && ["contours", "mapterhorn"].includes(value)) state.terrain = value;
    if (id === "far" && ["0", "1"].includes(value)) state.far = +value;
    if (LIMITS[id] && value && Number.isFinite(+value)) state[id] = Math.min(LIMITS[id][1], Math.max(LIMITS[id][0], +value));
  }
  return state;
}

export class ThreeD {
  /** rebuild: builds the style of the map again (calls toStyle()). buildingSource: () => value of the setting buildings.
   *  maplibregl and archive (pmtiles.PMTiles): for the terrain made from contours. */
  constructor({ rebuild, buildingSource, maplibregl, archive }) {
    Object.assign(this, { rebuild, buildingSource, maplibregl, archive });
    this.state = readState();
  }

  get on() { return this.state.on; }
  get maxPitch() { return this.on ? 80 : 60; }
  /** Is the terrain in use at a zoom. */
  usesTerrain(zoom) { return this.on && (!!this.state.far || zoom >= NEAR); }

  /** Adds 3D to a style if it is on. */
  async toStyle(s, zoom) {
    if (!this.on) return s;
    const t = this.state;
    if (t.terrain === "contours" && !this.protocol) {
      const { contourTerrain } = await import("./terrain.js");
      this.maplibregl.addProtocol("contourterrain", contourTerrain(this.archive));
      this.protocol = true;
    }
    s.sources.terrain = { type: "raster-dem", tileSize: 512, encoding: "terrarium", ...(t.terrain === "mapterhorn" ? MAPTERHORN
      : t.far ? { ...MAPTERHORN, tiles: ["contourterrain://m/{z}/{x}/{y}"], maxzoom: 14 }
      : { tiles: ["contourterrain://{z}/{x}/{y}"], minzoom: 11, maxzoom: 14 }) };
    const terrain = this.usesTerrain(zoom);
    if (terrain) s.terrain = { source: "terrain", exaggeration: t.exaggeration };
    s.sky = { "sky-color": "#9cc9ec", "horizon-color": "#eef4f8", "fog-color": "#eef4f8", "fog-ground-blend": 0.7 };
    // hillshade above areas, below lines
    s.layers.splice(s.layers.findIndex((l) => l.id === LAYERS.shade), 0, { id: "shade", type: "hillshade", source: "terrain",
      layout: { visibility: t.shade && terrain ? "visible" : "none" },
      paint: { "hillshade-exaggeration": t.shade / 100, "hillshade-shadow-color": "#3a2c1c", "hillshade-highlight-color": "#ffffff" } });
    if (t.buildings) this.buildings(s.layers);
    return s;
  }

  /** Buildings by the setting buildings; on top of those of MML the ones of OSM whose height is known. */
  buildings(layers) {
    const { mml, osm, buildings } = LAYERS, sourceOf = (id) => layers.find((l) => l.id === id).source;
    const extrusion = (id, source, sourceLayer, height, filter) => ({ id, type: "fill-extrusion", source,
      "source-layer": sourceLayer, minzoom: 14, ...(filter && { filter }),
      paint: { "fill-extrusion-color": "#57534f", "fill-extrusion-height": ["*", height, this.state.buildings] } });
    const choice = this.buildingSource(), added = [];
    if (choice !== "osm") added.push(extrusion("buildings-mml", sourceOf(mml), "rakennus", MML_HEIGHT));
    added.push(extrusion("buildings-osm", sourceOf(osm), "building", OSM_HEIGHT, choice === "mml" ? ["has", "h"] : undefined));
    // on a slope the flat outline would show beside the building
    for (const l of layers) if (l.id === mml || l.id === osm) l.maxzoom = 14;
    const labels = layers.findIndex(buildings);
    layers.splice(labels < 0 ? layers.length : labels, 0, ...added);
  }

  /** After the map has been created. */
  attach(map) {
    this.map = map;
    let before = this.usesTerrain(map.getZoom());
    map.on("zoomend", () => {
      const now = this.usesTerrain(map.getZoom());
      if (now !== before) { before = now; this.update(); }
    });
    // a link pasted to the same tab
    addEventListener("hashchange", () => {
      const next = readState();
      if (Object.keys(next).every((k) => next[k] === this.state[k])) return;
      this.state = next;
      map.setMaxPitch(this.maxPitch);
      this.show();
      this.rebuild();
    });
  }

  /** Exaggeration and shade to a running map; while a style is loading, after it. */
  update() {
    const { map, state } = this;
    if (!this.on) return;
    try {
      const terrain = this.usesTerrain(map.getZoom());
      if (map.getTerrain()?.exaggeration !== (terrain ? state.exaggeration : undefined)) {
        map.setTerrain(terrain ? { source: "terrain", exaggeration: state.exaggeration } : null);
      }
      map.setPaintProperty("shade", "hillshade-exaggeration", state.shade / 100);
      map.setLayoutProperty("shade", "visibility", state.shade && terrain ? "visible" : "none");
    } catch { map.once("style.load", () => this.update()); }
  }

  /** A change by the user: state, address and map. */
  set(change, rebuild) {
    Object.assign(this.state, change);
    const t = this.state, changed = Object.keys(DEFAULTS).filter((k) => t[k] !== DEFAULTS[k]).map((k) => `${k}:${t[k]}`);
    history.replaceState(history.state, "", "#" + [...parts().filter((o) => !o.startsWith("3d=")),
      ...(t.on ? ["3d=" + (changed.join(",") || "default")] : [])].join("&"));
    this.show();
    if (rebuild) this.rebuild(); else this.update();
  }

  /** The section for the settings panel. */
  section() {
    const el = this.el = document.createElement("details");
    el.style.cssText = "margin-top:8px;border-top:1px solid #ddd;padding-top:6px";
    const slider = (id) => `<label style="display:block;margin-top:6px"><span data-t="3d.${id}"></span> <span data-value="${id}"></span>
      <input type="range" data-3d="${id}" min="${LIMITS[id][0]}" max="${LIMITS[id][1]}" step="${LIMITS[id][2]}" style="display:block;width:100%;margin:2px 0 0"></label>`;
    const checkbox = (id) => `<label style="display:flex;gap:6px;align-items:flex-start;margin-top:6px;cursor:pointer">
      <input type="checkbox" data-3d="${id}"><span data-t="3d.${id}"></span></label>`;
    el.innerHTML = `<summary style="cursor:pointer;font-weight:bold" data-t="3d.title"></summary>
      ${checkbox("on")}
      <fieldset style="border:0;margin:0;padding:0;min-width:0">
        ${slider("exaggeration")}${slider("shade")}${slider("buildings")}
        <label style="display:block;margin-top:6px"><span data-t="3d.terrain"></span>
          <select data-3d="terrain" style="display:block;width:100%;margin-top:2px;font:inherit">
            <option value="contours" data-t="3d.terrain.contours"></option><option value="mapterhorn">Mapterhorn</option></select></label>
        ${checkbox("far")}
        <small data-t="3d.help" style="display:block;color:#666;font-size:11.5px;line-height:1.3;margin-top:6px"></small>
      </fieldset>`;
    el.open = this.on;
    const listen = (id, event, f) => this.input(id).addEventListener(event, (e) => f(e.target));
    listen("on", "change", ({ checked }) => {
      this.set({ on: checked }, true);
      if (!checked || this.map.getPitch() < 20) this.map.easeTo({ pitch: checked ? PITCH : 0 });
      if (checked) this.map.setMaxPitch(this.maxPitch); else this.map.once("moveend", () => this.map.setMaxPitch(this.maxPitch));
    });
    for (const id of ["exaggeration", "shade"]) listen(id, "input", ({ value }) => this.set({ [id]: +value }));
    listen("buildings", "input", ({ value }) => this.showValue("buildings", +value));
    listen("buildings", "change", ({ value }) => this.set({ buildings: +value }, true));
    listen("terrain", "change", ({ value }) => this.set({ terrain: value }, true));
    listen("far", "change", ({ checked }) => this.set({ far: +checked }, true));
    this.show();
    translate(el);
    return el;
  }

  input(id) { return this.el.querySelector(`[data-3d="${id}"]`); }
  showValue(id, value) { this.el.querySelector(`[data-value="${id}"]`).textContent = id === "shade" ? `${value} %` : `× ${value}`; }

  /** Controls to match the state. */
  show() {
    if (!this.el) return;
    for (const id of Object.keys(LIMITS)) { this.input(id).value = this.state[id]; this.showValue(id, this.state[id]); }
    this.input("terrain").value = this.state.terrain;
    this.input("on").checked = this.on;
    this.input("far").checked = !!this.state.far;
    this.el.querySelector("fieldset").disabled = !this.on;
    this.el.querySelector("fieldset").style.opacity = this.on ? 1 : 0.5;
  }
}
