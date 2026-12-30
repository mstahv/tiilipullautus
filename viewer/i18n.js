// Languages of the user interface. The language: fragment of the address (#...&lang=sv), the choice of the user
// (localStorage), the language of the browser, otherwise English.
// A text on the page: <span data-t="key">; translate() fills them in. To add a language, add it to LANGUAGES and TEXTS;
// missing texts are shown in English.
const STORAGE_KEY = "tiilipullautus-language";
export const LANGUAGES = [["en", "English"], ["fi", "Suomi"], ["sv", "Svenska"]];

const TEXTS = {
  en: {
    settings: "Settings",
    "title.map": "Orienteering map of Finland",
    "title.compare": "Karttapullautin and MapAnt side by side",
    "info.text": "automatic orienteering map from laser scanning. Contours and vegetation from zoom 13",
    "info.progress": "Progress",
    "info.compare": "Compare with MapAnt",
    "compare.left": "Karttapullautin + National Land Survey (vector)",
    "compare.own": "own page",
    "compare.right": "MapAnt (raster)",
    "map.zoomIn": "Zoom in",
    "map.zoomOut": "Zoom out",
    "map.north": "Drag to rotate map, click to reset north",
    "map.locate": "Find my location",
    "map.noLocation": "Location not available",
    "map.sources": "Show or hide sources",
    "3d.title": "3D",
    "3d.on": "Show in 3D",
    "3d.exaggeration": "Height differences",
    "3d.shade": "Hillshade",
    "3d.buildings": "Building height",
    "3d.terrain": "Terrain model",
    "3d.terrain.contours": "From Karttapullautin contours",
    "3d.far": "3D also when zoomed out (Mapterhorn)",
    "3d.help": "Tilt and rotate: right mouse button or two fingers. Some building heights are estimates.",
    "setting.colors": "Colours (ISOM)",
    "setting.colors.print": "Printed map shades",
    "setting.colors.mixed": "Screen colours, blues as in print",
    "setting.colors.screen": "Screen colours",
    "setting.osm-roads": "Roads and paths from OpenStreetMap (off: from the National Land Survey)",
    "setting.osm-roads.hint": "OpenStreetMap is often better in towns, the National Land Survey in the countryside.",
    "setting.buildings": "Buildings",
    "setting.buildings.mml": "National Land Survey",
    "setting.buildings.osm": "OpenStreetMap",
    "setting.buildings.both": "Both overlaid",
    "setting.yards": "Plots and yards (olive)",
    "setting.yards.both": "Both overlaid",
    "setting.yards.mml": "National Land Survey",
    "setting.yards.osm": "OpenStreetMap",
    "setting.yards.none": "Not shown",
    "setting.clearcuts": "Clear-cuts from the Topographic Database",
    "setting.clearcuts.recent": "Recent",
    "setting.clearcuts.all": "All",
    "setting.clearcuts.none": "Not shown",
    "setting.clearcuts.hint": "Recent: added to or changed on the map since April 2025. An older clear-cut may already be young forest.",
    "setting.osm-extras": "Paved areas, lawns, gardens and fences from OpenStreetMap (experimental)",
    "setting.uncertain-pits": "Uncertain small depressions (Karttapullautin's weaker detections)",
    "setting.intermediate": "Intermediate contours in full (otherwise only the useful parts, as form lines)",
    "setting.smooth": "Smoothed contours",
    "setting.rock": "Bare rock and stony ground from the Topographic Database",
    "setting.purple": "Depression contours and pits in purple (as in MapAnt)",
  },
  fi: {
    settings: "Asetukset",
    "title.map": "Suunnistuskartta koko Suomesta",
    "title.compare": "Karttapullautin ja MapAnt rinnakkain",
    "info.text": "automaattinen suunnistuskartta laserkeilauksesta. Käyrät ja kasvillisuus zoomista 13",
    "info.progress": "Edistyminen",
    "info.compare": "Vertaa MapAntiin",
    "compare.left": "Karttapullautin + Maanmittauslaitos (vektori)",
    "compare.own": "oma sivu",
    "compare.right": "MapAnt (rasteri)",
    "map.zoomIn": "Lähennä",
    "map.zoomOut": "Loitonna",
    "map.north": "Käännä kartta (vedä) tai palauta pohjoinen ylös (napsauta)",
    "map.locate": "Näytä sijaintini",
    "map.noLocation": "Sijainti ei ole saatavilla",
    "map.sources": "Näytä tai piilota lähteet",
    "3d.title": "3D",
    "3d.on": "Näytä 3D:nä",
    "3d.exaggeration": "Korkeuserot",
    "3d.shade": "Rinnevarjostus",
    "3d.buildings": "Rakennusten korkeus",
    "3d.terrain": "Maastomalli",
    "3d.terrain.contours": "Pullautuskäyristä",
    "3d.far": "3D myös kaukaa (Mapterhorn)",
    "3d.help": "Kallista ja kierrä: hiiren oikea nappi tai kaksi sormea. Osa rakennusten korkeuksista on arvioita.",
    "setting.colors": "Värit (ISOM)",
    "setting.colors.print": "Painetun kartan sävyt",
    "setting.colors.mixed": "Näyttövärit, siniset painosävyin",
    "setting.colors.screen": "Näyttövärit",
    "setting.osm-roads": "Tiet ja polut OpenStreetMapista (pois: Maanmittauslaitokselta)",
    "setting.osm-roads.hint": "OpenStreetMap on usein parempi kaupungeissa, Maanmittauslaitos maaseudulla.",
    "setting.buildings": "Rakennukset",
    "setting.buildings.mml": "Maanmittauslaitos",
    "setting.buildings.both": "Molemmat päällekkäin",
    "setting.yards": "Tontit ja pihat (oliivi)",
    "setting.yards.both": "Molemmat päällekkäin",
    "setting.yards.mml": "Maanmittauslaitos",
    "setting.yards.none": "Ei näytetä",
    "setting.clearcuts": "Hakkuuaukot maastotietokannasta",
    "setting.clearcuts.recent": "Tuoreet",
    "setting.clearcuts.all": "Kaikki",
    "setting.clearcuts.none": "Ei näytetä",
    "setting.clearcuts.hint": "Tuoreet: karttaan huhtikuusta 2025 alkaen merkityt tai muutetut. Vanhempi aukko voi olla jo taimikkoa.",
    "setting.osm-extras": "Päällystetyt alueet, nurmet, puutarhat ja aidat OpenStreetMapista (kokeilu)",
    "setting.uncertain-pits": "Epävarmat pienet painanteet (pullauttimen heikommat tunnistukset)",
    "setting.intermediate": "Apukäyrät kokonaan (oletuksena vain tarpeelliset osat muotoviivoina)",
    "setting.smooth": "Pyöristetyt korkeuskäyrät",
    "setting.rock": "Avokalliot ja kivikot maastotietokannasta",
    "setting.purple": "Painanteiden käyrät ja kuopat violetteina (kuten MapAntissa)",
  },
  sv: {
    settings: "Inställningar",
    "title.map": "Orienteringskarta över hela Finland",
    "title.compare": "Karttapullautin och MapAnt sida vid sida",
    "info.text": "automatisk orienteringskarta från laserskanning. Höjdkurvor och vegetation från zoom 13",
    "info.progress": "Framsteg",
    "info.compare": "Jämför med MapAnt",
    "compare.left": "Karttapullautin + Lantmäteriverket (vektor)",
    "compare.own": "egen sida",
    "compare.right": "MapAnt (raster)",
    "map.zoomIn": "Zooma in",
    "map.zoomOut": "Zooma ut",
    "map.north": "Dra för att rotera kartan, klicka för norr uppåt",
    "map.locate": "Visa min position",
    "map.noLocation": "Positionen är inte tillgänglig",
    "map.sources": "Visa eller dölj källor",
    "3d.title": "3D",
    "3d.on": "Visa i 3D",
    "3d.exaggeration": "Höjdskillnader",
    "3d.shade": "Terrängskuggning",
    "3d.buildings": "Byggnadernas höjd",
    "3d.terrain": "Terrängmodell",
    "3d.terrain.contours": "Från Karttapullautins höjdkurvor",
    "3d.far": "3D även på långt håll (Mapterhorn)",
    "3d.help": "Luta och rotera: höger musknapp eller två fingrar. En del av byggnadernas höjder är uppskattade.",
    "setting.colors": "Färger (ISOM)",
    "setting.colors.print": "Den tryckta kartans nyanser",
    "setting.colors.mixed": "Skärmfärger, blått som i tryck",
    "setting.colors.screen": "Skärmfärger",
    "setting.osm-roads": "Vägar och stigar från OpenStreetMap (av: från Lantmäteriverket)",
    "setting.osm-roads.hint": "OpenStreetMap är ofta bättre i städer, Lantmäteriverket på landsbygden.",
    "setting.buildings": "Byggnader",
    "setting.buildings.mml": "Lantmäteriverket",
    "setting.buildings.both": "Båda ovanpå varandra",
    "setting.yards": "Tomter och gårdar (olivgrönt)",
    "setting.yards.both": "Båda ovanpå varandra",
    "setting.yards.mml": "Lantmäteriverket",
    "setting.yards.none": "Visas inte",
    "setting.clearcuts": "Kalhyggen från terrängdatabasen",
    "setting.clearcuts.recent": "Nya",
    "setting.clearcuts.all": "Alla",
    "setting.clearcuts.none": "Visas inte",
    "setting.clearcuts.hint": "Nya: införda eller ändrade på kartan sedan april 2025. Ett äldre hygge kan redan vara plantskog.",
    "setting.osm-extras": "Belagda ytor, gräsmattor, trädgårdar och staket från OpenStreetMap (försök)",
    "setting.uncertain-pits": "Osäkra små sänkor (Karttapullautins svagare träffar)",
    "setting.intermediate": "Alla mellankurvor i sin helhet (annars bara de delar som behövs, som hjälpkurvor)",
    "setting.smooth": "Avrundade höjdkurvor",
    "setting.rock": "Berg i dagen och stenig mark från terrängdatabasen",
    "setting.purple": "Sänkornas kurvor och gropar i violett (som i MapAnt)",
  },
};
/** Settings that have a hint. */
export const HINTS = new Set(Object.keys(TEXTS.en).map((k) => k.match(/^setting\.(.+)\.hint$/)?.[1]).filter(Boolean));

const supported = (k) => (Object.hasOwn(TEXTS, k ?? "") ? k : undefined);
const fromFragment = () => supported(location.hash.match(/[#&]lang=(\w+)/)?.[1]);
function stored() { try { return supported(localStorage.getItem(STORAGE_KEY)); } catch { return undefined; } }
const fromBrowser = () => navigator.languages.map((k) => supported(k.slice(0, 2).toLowerCase())).find(Boolean);

let language = fromFragment() ?? stored() ?? fromBrowser() ?? "en";
export const currentLanguage = () => language;

/** A text in the current language. */
export const t = (key) => TEXTS[language][key] ?? TEXTS.en[key] ?? key;

// texts of MapLibre's own buttons: [key in the locale option, class of the button, key of the text]
const BUTTONS = [
  ["NavigationControl.ZoomIn", "maplibregl-ctrl-zoom-in", "map.zoomIn"],
  ["NavigationControl.ZoomOut", "maplibregl-ctrl-zoom-out", "map.zoomOut"],
  ["NavigationControl.ResetBearing", "maplibregl-ctrl-compass", "map.north"],
  ["GeolocateControl.FindMyLocation", "maplibregl-ctrl-geolocate:not(:disabled)", "map.locate"],
  ["GeolocateControl.LocationNotAvailable", "maplibregl-ctrl-geolocate:disabled", "map.noLocation"],
  ["AttributionControl.ToggleAttribution", "maplibregl-ctrl-attrib-button", "map.sources"],
];
/** new Map({ locale: mapLocale() }) */
export const mapLocale = () => Object.fromEntries(BUTTONS.map(([key, , text]) => [key, t(text)]));

function label(el, text) { el.title = text; el.setAttribute("aria-label", text); }

/** Translates the content of an element: data-t = text, data-t-title = tooltip. */
export function translate(root = document) {
  root.querySelectorAll("[data-t]").forEach((el) => (el.textContent = t(el.dataset.t)));
  root.querySelectorAll("[data-t-title]").forEach((el) => label(el, t(el.dataset.tTitle)));
}

function translatePage() {
  document.documentElement.lang = language;
  translate();
  for (const [, cls, text] of BUTTONS) document.querySelectorAll("." + cls).forEach((el) => label(el, t(text)));
  document.querySelectorAll("select[data-language]").forEach((el) => (el.value = language));
}

/** The choice of the user: remembered in the browser; lang= in the address is updated if it is there. */
export function changeLanguage(next) {
  language = supported(next) ?? language;
  try { localStorage.setItem(STORAGE_KEY, language); } catch { /* not stored */ }
  if (fromFragment()) history.replaceState(history.state, "", location.hash.replace(/([#&]lang=)\w+/, `$1${language}`));
  translatePage();
}

addEventListener("hashchange", () => {
  const next = fromFragment();
  if (next && next !== language) { language = next; translatePage(); }
});
translatePage();
