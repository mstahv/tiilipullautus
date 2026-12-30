# tiilipullautus

An automatic orienteering map of all of Finland as vector tiles: [Karttapullautin](https://github.com/karttapullautin/karttapullautin)
turns the open laser scanning data of the National Land Survey of Finland (Maanmittauslaitos, MML) into contours,
cliffs, knolls and vegetation, [Planetiler](https://github.com/onthegomap/planetiler) merges them into one
[PMTiles](https://docs.protomaps.com/pmtiles/) file and makes tiles of OpenStreetMap roads and paths, and a
[MapLibre](https://maplibre.org) style combines all this with the base map of MML. Example: <https://md.paik.at/karttapullautin/>

![Orienteering map near Turku](docs/images/map.png)
![The same place in 3D](docs/images/3d.png)

<sub>Data in the pictures: Maanmittauslaitos (CC BY 4.0), © OpenStreetMap contributors, Karttapullautin.</sub>

This repository has everything between the source data and the published page:

- **`scripts/`** download the laser scanning, run Karttapullautin block by block on Linux (a Raspberry Pi 5 is enough
  for the whole country), clip the result with the Topographic Database, merge it into one PMTiles file, follow the
  progress and publish.
- **`docker/`** does the same in a container: everything on one computer, or a second computer that helps the first.
- **`planetiler/`** has the Java programs built on Planetiler: they merge and clip the tiles of Karttapullautin, and make
  tiles of OpenStreetMap roads, buildings and yards.
- **`viewer/`** is the map: plain HTML and JavaScript modules, no build step. Settings, 3D, three languages, and a
  comparison side by side with [MapAnt](https://www.mapant.fi).
- **`mml-proxy/`** is an optional caching proxy that keeps the API key of the base map off a public page.

## The easy way: everything in Docker

One command makes the tiles and opens the map, on a Mac or on Linux. The only requirements are Docker
and a free [API key](https://www.maanmittauslaitos.fi/en/rajapinnat/api-avaimen-ohje) of MML for the base map. The
container sees nothing of the computer except the directory of the results.

```sh
git clone https://github.com/mstahv/tiilipullautus.git
cd tiilipullautus
export MML_API_KEY=YOUR-KEY
docker/all-in-one.sh --wgs84 22.68 60.38 22.76 60.44     # west south east north; --all is all of Finland
```

Open <http://localhost:8090/>. More options: [Docker](docs/docker.md).

### Memory and disk

The container looks at the cores and the memory it has and picks the number of threads itself; the first lines of the
output show the choice and the free disk. On Linux it sees the whole computer. On a Mac it sees only what Docker Desktop
has been given, so check Settings > Resources before a long run. This shows the current cores and memory:

```sh
docker info --format '{{.NCPU}} cores, {{.MemTotal}} bytes of memory'
```

**Memory** sets the speed: about 1.8 GB per thread plus 1.5 GB, and never more threads than cores.

| Memory for Docker | Threads, if there are as many cores | Finishing blocks in the background |
|---|---|---|
| 8 GB | 3 | no |
| 16 GB | 8 | yes |
| 20 GB | 10 | yes |
| 32 GB | 16 | yes |

Finishing blocks in the background needs 16 GB. Beyond that, more than 1.8 GB × cores + 1.5 GB does not help. Leave at least 4 GB for the computer itself: on a Mac with 16 GB, give
Docker 12 GB (5 threads, nothing in the background). If you need the computer for other work at the same time, use fewer
threads with `--jobs`.

**Disk** sets what can be made:

| Free disk for Docker | Enough for |
|---|---|
| 20 GB | a small area; contours are left on lakes |
| 120 GB | a small area with `--clip`, which cuts the contours away from lakes (needs the Topographic Database) |
| 200 GB | all of Finland, `--all` |

If the internal disk is too small, Docker Desktop can keep its disk image on an external SSD (Settings > Resources >
Disk image location).

**Network** can be the limit with `--all`: the 2 TB of downloads take 15 hours at 300 Mbit/s and 45 hours at 100 Mbit/s,
however fast the computer is. Try a small area first: it shows that everything works before the long run.

The rest of this page is about running the scripts directly on Linux.

## Requirements

**Computer:** Linux, arm64 or x86_64, with 8 GB of memory. A small area needs 20 GB of free disk. Clipping with the
Topographic Database takes another 100 GB, and the whole country some tens of GB on top of that. On a Mac use
[Docker](docs/docker.md).

**Software:**

| | Used for |
|---|---|
| [JBang](https://www.jbang.dev) | runs the Planetiler programs: merging, clipping, OpenStreetMap. Downloads the libraries, and Java 25 too if it is missing |
| [GDAL](https://gdal.org) with its Python bindings, Python 3 | choosing sheets, cropping rasters, reading the Topographic Database |
| curl, gawk, rsync | downloads, scripts, publishing |
| [Caddy](https://caddyserver.com) | viewing the map locally; any web server that supports Range requests will do |
| [Karttapullautin](https://github.com/karttapullautin/karttapullautin) | downloaded by `scripts/setup.sh` |

```sh
sudo apt install gdal-bin python3-gdal curl gawk rsync caddy     # Debian, Raspberry Pi OS, Ubuntu
curl -Ls https://sh.jbang.dev | bash -s - app setup              # JBang; then open a new terminal
```

**API key:** the base map comes from the vector tile service of MML, which needs a free
[key](https://www.maanmittauslaitos.fi/en/rajapinnat/api-avaimen-ohje).

Only for a public map: a web server, and Java for [mml-proxy](mml-proxy/README.md).

## Quick start: your own neighbourhood

```sh
git clone https://github.com/mstahv/tiilipullautus.git
cd tiilipullautus
scripts/setup.sh                                                 # checks the tools, downloads Karttapullautin to bin/

mkdir -p work out
# choose an area (west south east north) and make its tiles; about a minute per 4 sheets of 3 x 3 km on a Pi 5
scripts/select-sheets.py --wgs84 22.68 60.38 22.76 60.44 > work/sheets.txt
scripts/run-area.sh work/sheets.txt work/first --no-clip
ln -s "$PWD/work/first/pullautin.pmtiles" out/

# roads, buildings and yards from OpenStreetMap (all of Finland, a few minutes and 0.8 GB of downloads)
scripts/build-osm.sh
```

Give the map your API key of MML and start the web server:

```sh
echo 'export default { mmlApiKey: "YOUR-KEY" };' > viewer/config.local.js
caddy run
```

Open `http://localhost:8090/#map=14/60.41/22.72`. The contours appear at zoom 13.

`--no-clip` leaves contours on lakes. To clip them away, download the Topographic Database first (23 GB zipped, 76 GB
unpacked) with `scripts/download-topographic-db.sh` and leave the option out.

## All of Finland

```sh
cp config.env.example config.env                                 # threads, directories, publishing
scripts/download-topographic-db.sh
setsid nohup scripts/run-finland.sh > /dev/null 2>&1 &           # log: work/finland/run.log
```

The country is 41,245 sheets in 729 blocks. The downloads add up to 2 TB (deleted along the way), the result is
11 GB. A Raspberry Pi 5 needs about 16 seconds per sheet, i.e. 8 days; a [faster or a second computer](docs/docker.md) shortens that. The run
continues after interruptions, and finished areas can be merged and published while the rest is still running.

## Publishing

Any web server that supports Range requests is enough. Set `PUBLISH_TARGET` and `MML_PROXY_URL` in `config.env` and run

```sh
scripts/publish.sh
```

The API key would be visible to everyone on a public page, so a published map uses [mml-proxy](mml-proxy/README.md).

## Documentation

- [The pipeline](docs/pipeline.md): what happens to a sheet, directories, measurements, failures, updating the data
- [Docker](docs/docker.md): everything on one computer, and sharing a run between two computers
- [The viewer](docs/viewer.md): configuration, links, settings, the style and the tile schema
- [Ideas for improvement](docs/improvement-ideas.md)

## Data and licences

The code of this repository is licensed under the [GNU General Public License v3.0](LICENSE). The data has licences of
its own.

Whoever publishes the map has to show the attributions; the viewer does so in its lower corner.

| Data | Source | Licence |
|---|---|---|
| Laser scanning 0.5 p/m², Topographic Database | MML, downloaded from the [Kapsi mirror](https://kartat.kapsi.fi/) | [CC BY 4.0](https://www.maanmittauslaitos.fi/en/opendata-licence-cc40) |
| Base map vector tiles | MML, used directly by the viewer | CC BY 4.0 |
| Roads, buildings, yards | OpenStreetMap contributors, extract by [Geofabrik](https://download.geofabrik.de/europe/finland.html) | [ODbL](https://www.openstreetmap.org/copyright) |
| Terrain when zoomed out in 3D (optional) | [Mapterhorn](https://mapterhorn.com/attribution) | see the link |
| Raster map in the comparison | [MapAnt](https://www.mapant.fi) | CC BY 4.0 |

Karttapullautin itself is a separate program by its own authors, also GPL-3.0; `scripts/setup.sh` downloads its release and
nothing of it is included here. Kapsi is run by volunteers: download with moderation (`--downloads`).

This is an automatic map. It is not made or checked by the National Land Survey, and not by a mapper either.
