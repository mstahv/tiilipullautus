// Settings of the site. Do not edit them here: put your own values in config.local.js (not in version control), e.g.
//
//   export default { mmlApiKey: "..." };                          // for your own use on this machine
//   export default { mmlProxy: "https://mml.example.org" };       // for a public site, see mml-proxy/README.md
//
// scripts/publish.sh writes a config.local.js of its own for the server.
const DEFAULTS = {
  mmlProxy: "",             // address of mml-proxy: the base map without an API key on the page
  mmlApiKey: "",            // API key of the National Land Survey, if there is no proxy. Anyone who can open the page sees it
  tiles: "tiles/",          // where pullautin.pmtiles and osm-*.pmtiles are, relative to the page or a full address
  center: [22.33, 60.27],   // first view without a position in the address
  zoom: 14,
  progressLink: false,      // link to progress.html on the map
};
const local = await import("./config.local.js").then((m) => m.default, () => ({}));
export const CONFIG = { ...DEFAULTS, ...local };

/** Address of a file of tiles. */
export const tilesUrl = (file) => new URL(file, new URL(CONFIG.tiles, location.href)).href;

/** The style of the background map of the National Land Survey (vector tiles). */
export async function baseStyle() {
  const { mmlProxy, mmlApiKey } = CONFIG;
  if (!mmlProxy && !mmlApiKey) {
    const text = "The base map needs an API key of the National Land Survey of Finland or a proxy: create viewer/config.local.js (see viewer/config.js).";
    document.body.insertAdjacentHTML("afterbegin", `<p style="font:16px system-ui,sans-serif;margin:2em;max-width:40em">${text}</p>`);
    throw new Error(text);
  }
  const url = (mmlProxy ? mmlProxy.replace(/\/$/, "") : "https://avoin-karttakuva.maanmittauslaitos.fi")
    + "/vectortiles/stylejson/v20/backgroundmap.json?TileMatrixSet=WGS84_Pseudo-Mercator"
    + (mmlProxy ? "" : `&api-key=${encodeURIComponent(mmlApiKey)}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`base map: HTTP ${r.status}`);
  return r.json();
}
