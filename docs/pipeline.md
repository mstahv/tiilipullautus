# The pipeline

```mermaid
flowchart TD
    laz[("Laser scanning<br>LAZ sheets, 3 x 3 km<br>(Kapsi mirror)")]
    mtk[("Topographic Database<br>(MML)")]
    osm[("OpenStreetMap<br>(Geofabrik)")]
    base[("Base map tiles<br>(MML service)")]

    subgraph block ["run-area.sh, one 24 x 24 km block at a time"]
        batch["pullauta<br>contours, cliffs, knolls, vegetation"]
        vt["pullauta vectortiles"]
        clip["clip-block.sh<br>cuts away water and bare rock"]
        batch --> vt -->|map.pmtiles| clip
    end
    merge["PullautinTiles.java<br>merges the blocks"]

    laz --> block
    clip -->|clipped.pmtiles| merge
    mtk --> clip
    osm --> build["build-osm.sh"]
    merge --> kp[/"pullautin.pmtiles"/]
    build --> osmtiles[/"osm-roads, osm-buildings,<br>osm-areas .pmtiles"/]
    kp --> viewer(["viewer/"])
    osmtiles --> viewer
    base --> viewer
```

## Choosing sheets

`index/sheets.txt.gz` lists the newest laser scanning of each of the 41,245 sheets:
`sheet year folder bytes E N` (south-west corner, ETRS-TM35FIN). `scripts/select-sheets.py` picks an area from it by
coordinates, by blocks or everything. `scripts/build-index.py` makes the index again when new scans have been published.

## run-area.sh

```sh
scripts/run-area.sh <sheets.txt> <work directory> [options]        # --help lists the options
```

One 24 x 24 km block at a time:

1. The sheets of the block and the ring of sheets around it are downloaded. The ring is needed because the edge of a
   sheet can only be interpolated correctly with the points of its neighbours. Without it every seam would show.
2. `pullauta` runs in batch mode, with a 127 m margin from the neighbours for each sheet. The sheets of the ring are not
   computed. Consequently a small area is relatively expensive: one sheet needs eight others.
3. The vegetation rasters are cropped to the sheet (`crop-vegetation.py`), and `pullauta vectortiles` makes the vector
   tiles of the block. It holds the vegetation of the block in memory, which is what limits the size of the block.
4. While the next block is running, `clip-block.sh` cuts away contours, cliffs and vegetation on water, where laser
   scanning has no ground, and open land on bare rock.
5. At the end the blocks are merged into `<work directory>/pullautin.pmtiles`.

Running the same command again continues: finished blocks are kept, the interrupted one starts over, failed ones are
tried again. A failed download is retried for an hour, after which the block is left for the next run.

### Disk and memory

- Each thread needs about 2 GB of memory and up to 1 GB of RAM disk. Three threads fit on an 8 GB Raspberry Pi 5. With
  the heaviest sheets the script lowers the number of threads by itself.
- `PULLAUTIN_TMP` (`config.env`) should be on a fast disk with some tens of GB free. **A subdirectory `pullautin-run`
  is created there and emptied for every block.**
- LAZ files are deleted as soon as no unfinished block needs them. The run waits while less than 15 GB is free.

### Settings of Karttapullautin

`bin/pullauta.ini` has the defaults of Karttapullautin. Edit it before a run; every run takes a copy of its own.

### Files of a run

| File | |
|---|---|
| `run.log` | log of `run-finland.sh` |
| `blocks/<block>/` | `map.pmtiles`, `clipped.pmtiles`, logs; `.tiles` and `.done` mark finished steps |
| `blocks.tsv`, `clip.tsv` | measurements of each block (columns in the header of `run-area.sh`) |
| `pullautin.pmtiles` | the result |

A block is named by its south-west corner in 24 km units: `22_278` begins at E 528000, N 6672000.

## All of Finland, and the progress

`scripts/run-finland.sh [work directory]` runs all sheets (or those in an existing `sheets.txt` of the work directory),
merges the finished blocks once a day and repeats failed blocks up to five rounds. With these lines in crontab it
survives a power cut and keeps the progress page up to date:

```
@reboot sleep 60; /path/to/tiilipullautus/scripts/run-finland.sh
*/30 * * * * /path/to/tiilipullautus/scripts/update-progress.sh work/finland
```

`scripts/update-progress.sh` writes `out/progress/`: `progress.txt` for reading, and the data of the page
`progress.html`, a map of blocks that are done, running, failed or queued. If `PUBLISH_TARGET` is set, they are also
sent to the server, as is the merged map once a day. Set `PROGRESS_LINK=true` to link the page from the published map.

To stop, end `run-finland.sh` and `run-area.sh` along with their child processes, for example with
`kill -- -<process group>`; `pullauta` would otherwise finish its block. Nothing is lost except the block in progress.

## OpenStreetMap

`scripts/build-osm.sh [--update] [roads] [buildings] [areas]` downloads the extract of Finland from Geofabrik and makes
three archives in `out/` with [Planetiler](https://github.com/onthegomap/planetiler). `--update` downloads the extract
again.

## Updating

- New roads and paths: `scripts/build-osm.sh --update`, `scripts/publish.sh`.
- New laser scanning: make the index again with `scripts/build-index.py` and `sheets.txt` of the work directory with
  `scripts/select-sheets.py`, delete `blocks/<block>/` of the blocks to redo and run the same command again. The other
  blocks have to be there (`clipped.pmtiles`), since the merged file is always made from all of them.
- The base map comes from the service of MML and is always up to date.
