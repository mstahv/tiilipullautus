# The viewer

`viewer/` is static: HTML pages and JavaScript modules without a build step. MapLibre GL JS and PMTiles come from
unpkg.com.

| Page | |
|---|---|
| `index.html` | the map |
| `compare.html` | side by side with MapAnt |
| `progress.html` | progress of a run (`tiles/progress/`) |

## Configuration

`config.js` has the defaults. Your own values go to `config.local.js`, which is not in version control:

```js
export default {
  mmlApiKey: "...",                        // or mmlProxy: "https://mml.example.org"
  tiles: "tiles/",                         // pullautin.pmtiles, osm-roads.pmtiles, osm-buildings.pmtiles, osm-areas.pmtiles
  center: [22.33, 60.27], zoom: 14,        // first view
  progressLink: true,
};
```

`scripts/publish.sh` writes one of its own for the server from `config.env`, so a key never leaves your machine that way.
If the tiles are on another server, it has to allow cross-origin requests with the `Range` header.

## Links

The whole state of the map is in the fragment of the address, so a link shows everyone the same map:

```
#map=14.3/60.41/22.72/-20/60&settings=colors:mixed,rock,-osm-roads&lang=en&3d=exaggeration:2,shade:45
```

- `map=zoom/lat/lon[/bearing/pitch]`
- `settings=` what differs from the defaults (`id` on, `-id` off, `id:value`), or `default`
- `lang=en|fi|sv`; without it the language of the browser
- `3d=` 3D on, with what differs from its defaults, or `default`: `exaggeration:1–8`, `terrain:contours|mapterhorn`,
  `shade:0–100`, `buildings:0–5` (height factor), `far:0|1` (3D also when zoomed out)

| Setting | Values (default first) | |
|---|---|---|
| `colors` | `print`, `mixed`, `screen` | ISOM printing colours as they look on paper, or straight on the screen |
| `osm-roads` | on | roads and paths from OpenStreetMap; off: MML |
| `buildings` | `mml`, `osm`, `both` | |
| `yards` | `both`, `mml`, `osm`, `none` | |
| `clearcuts` | `recent`, `all`, `none` | clear-cuts of the Topographic Database |
| `osm-extras` | off | paved areas, lawns, gardens, fences |
| `uncertain-pits` | off | weaker detections of small depressions |
| `intermediate` | off | intermediate contours in full |
| `smooth` | off | contours as Bezier curves |
| `rock` | off | bare rock and stony ground |
| `purple` | off | depressions in purple |

## Code

| Module | |
|---|---|
| `style.js` | the MapLibre style: colours, layers, the list of settings, marsh patterns |
| `settings.js`, `i18n.js` | the settings panel and the fragment; texts and languages |
| `depressions.js` | protocol `depression://`: closes the contours cut at tile edges and adds slope ticks to depressions |
| `smoothing.js` | protocol `smooth://`: the same with smoothed contours; also the small MVT reader and writer |
| `three-d.js`, `terrain.js` | 3D; protocol `contourterrain://` computes a terrain model in the browser from the contours |

The style is built by a function, not read from a JSON file, since the settings change it. To use it on a page of your
own, copy the script of `index.html`: register the protocols, then `new Map({ style: await buildStyle({...}) })` and
`addPatterns(map)`.

A new setting needs an entry in `SETTINGS` (`style.js`) and its texts `setting.<id>` in `i18n.js`. A new language needs an
entry in `LANGUAGES` and `TEXTS`; missing texts are shown in English.

## Tiles

`pullautin.pmtiles`, zooms 13–14, layers from Karttapullautin itself:

| Layer | Attributes |
|---|---|
| `contour` | `kind`: `normal`, `index`, `intermed`, `depression`, `depression_index`, `depression_intermed`, `small_depression`, `slope` (tick on a depression) |
| `formline` | |
| `cliff` | `kind`: `cliff2`, `cliff3`, `cliff4` (steeper) |
| `knoll` | `kind`: `dotknoll`, `uglydotknoll`, `udepression`, `uglyudepression` |
| `vegetation` | `kind`: `open`, `green`; `level`: 1–7, denser |

From OpenStreetMap:

| Archive | Layer | Attributes |
|---|---|---|
| `osm-roads` | `road` | `class`: `major`, `secondary`, `minor`, `drive`, `track`, `path`, `small_path`, `faint`; `tunnel` |
| `osm-buildings` | `building` | `h` known height, `est` height estimated from the type (m) |
| `osm-areas` | `area` | `class`: `yard`, `paved`, `grass`, `orchard` |
| | `barrier` | `class`: `fence`, `wall`, `hedge` |
