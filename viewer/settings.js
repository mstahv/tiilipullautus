// The settings panel of the orienteering map: a gear button that opens the list of settings (style.js: SETTINGS).
// The choices are in the fragment of the address (a link to share) and stored in the browser (localStorage).
import { SETTINGS, applySetting } from "./style.js";
import { HINTS, LANGUAGES, translate, currentLanguage, changeLanguage } from "./i18n.js";

const STORAGE_KEY = "tiilipullautus-settings";

/** Fragment of the address: #map=zoom/lat/lon&settings=colors:mixed,rock,-osm-roads
 *  map belongs to MapLibre (hash: MAP_HASH). settings lists those that differ from the default (on: id, off: -id,
 *  list: id:value) or is "default". It is always in the fragment, so a shared link shows everyone the same map; the
 *  settings stored in the browser are used only when it is missing. */
export const MAP_HASH = "map";
const parts = () => location.hash.slice(1).split("&").filter(Boolean);

function stored() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch { return {}; }
}

/** Settings of the fragment, or null if it has none. Unknown ones are skipped. */
function fromFragment() {
  const part = parts().find((o) => o.startsWith("settings="));
  if (part === undefined) return null;
  const a = {};
  for (const t of decodeURIComponent(part.slice("settings=".length)).split(",")) {
    const [id, value] = t.replace(/^-/, "").split(":");
    const m = SETTINGS.find((x) => x.id === id);
    if (!m) continue;
    if (!m.options) a[id] = !t.startsWith("-");
    else a[id] = t.startsWith("-") ? "none" : value;
  }
  return a;
}

/** All settings; missing and invalid values as defaults. */
const complete = (a) => Object.fromEntries(SETTINGS.map((x) => {
  const v = a[x.id];
  const valid = x.options ? x.options.some(([o]) => o === v) : typeof v === "boolean";
  return [x.id, valid ? v : x.default];
}));

function writeFragment(values) {
  const changed = SETTINGS.filter((a) => values[a.id] !== a.default)
    .map((a) => (a.options ? `${a.id}:${values[a.id]}` : (values[a.id] ? "" : "-") + a.id));
  const others = parts().filter((o) => !o.startsWith("settings="));
  history.replaceState(history.state, "", "#" + [...others, "settings=" + (changed.join(",") || "default")].join("&"));
}

let current = complete(fromFragment() ?? stored());
writeFragment(current);

/** The settings in effect { id: true/false or the value of a list }. */
export const readSettings = () => ({ ...current });

/** The optional hint of a setting in small print under its name. */
const hint = (a) => HINTS.has(a.id)
  ? `<small data-t="setting.${a.id}.hint" style="display:block;color:#666;font-size:11.5px;line-height:1.3"></small>` : "";

/** MapLibre control. rebuild: builds the style again (settings with rebuild: true, such as the palette).
 *  rebuildFor(id): other settings whose change needs a rebuild. section: an element for the end of the list. */
export class SettingsControl {
  constructor(map, { rebuild, rebuildFor, section } = {}) { Object.assign(this, { maps: [map], rebuild, rebuildFor, section }); }

  onAdd() {
    const values = readSettings();
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl maplibregl-ctrl-group settings";
    el.innerHTML = `<button type="button" data-t-title="settings" aria-expanded="false"
        style="font-size:17px;line-height:29px">⚙</button>
      <div class="settings-list" hidden style="padding:6px 10px 8px;font:13px/1.4 system-ui,sans-serif;max-width:260px;max-height:calc(100vh - 110px);overflow-y:auto">
        <b data-t="settings"></b>
        <label style="display:block;margin-top:6px">Language / Kieli / Språk
          <select data-language style="display:block;width:100%;margin-top:2px;font:inherit">${LANGUAGES.map(([k, name]) =>
            `<option value="${k}" lang="${k}" ${k === currentLanguage() ? "selected" : ""}>${name}</option>`).join("")}</select></label>
        ${SETTINGS.map((a) => a.options ? `<label style="display:block;margin-top:6px"><span data-t="setting.${a.id}"></span>
          <select data-id="${a.id}" style="display:block;width:100%;margin-top:2px;font:inherit">${a.options.map(([value]) =>
            `<option value="${value}" data-t="setting.${a.id}.${value}" ${(values[a.id] ?? a.default) === value ? "selected" : ""}></option>`).join("")}</select>${hint(a)}</label>`
          : `<label style="display:flex;gap:6px;align-items:flex-start;margin-top:6px;cursor:pointer">
          <input type="checkbox" data-id="${a.id}" ${(values[a.id] ?? a.default) ? "checked" : ""}><span><span data-t="setting.${a.id}"></span>${hint(a)}</span></label>`).join("")}
      </div>`;
    if (this.section) el.querySelector(".settings-list").append(this.section);
    translate(el);
    el.querySelector("[data-language]").addEventListener("change", (e) => changeLanguage(e.target.value));
    const button = el.querySelector("button"), list = el.querySelector(".settings-list");
    button.addEventListener("click", () => {
      list.hidden = !list.hidden;
      button.setAttribute("aria-expanded", String(!list.hidden));
    });
    el.querySelectorAll("[data-id]").forEach((input) => input.addEventListener("change", () => {
      const id = input.dataset.id, value = input.type === "checkbox" ? input.checked : input.value;
      // only the setting the user changed goes to the browser, not the others of an opened link
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored(), [id]: value }));
      this.apply({ ...current, [id]: value });
      writeFragment(current);
    }));
    // a link pasted to the same tab
    this.hashListener = () => {
      const next = fromFragment();
      if (next) this.apply(complete(next)); else writeFragment(current);
    };
    addEventListener("hashchange", this.hashListener);
    this.el = el;
    return el;
  }

  /** Takes settings into use on the map and in the panel. */
  apply(next) {
    const changed = SETTINGS.filter((a) => next[a.id] !== current[a.id]);
    current = next;
    for (const a of changed) {
      const input = this.el.querySelector(`[data-id="${a.id}"]`);
      if (a.options) input.value = next[a.id]; else input.checked = next[a.id];
    }
    if (changed.some((a) => a.rebuild || this.rebuildFor?.(a.id))) this.rebuild?.();
    else for (const a of changed) for (const m of this.maps) applySetting(m, a.id, next[a.id]);
  }

  onRemove() { removeEventListener("hashchange", this.hashListener); }
}
