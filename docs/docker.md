# Docker

There are two images. **All-in-one** does everything on one computer, from the laser scanning to a map in the browser.
**Blocks only** makes tiles for another computer that puts the map together.

## All-in-one

```sh
export MML_API_KEY=YOUR-KEY
docker/all-in-one.sh --wgs84 22.68 60.38 22.76 60.44      # an area
docker/all-in-one.sh --all                                # all of Finland
docker/all-in-one.sh --serve                              # only the map of the earlier runs
```

The map is at <http://localhost:8090/> and the progress at <http://localhost:8090/progress.html>. In a long run the
finished blocks appear on the map every four hours. Ctrl-C is safe: the same command continues where it was, and only the
blocks in progress start over. When everything is ready, `docker/finished/map/` has the four PMTiles files for publishing.

`docker/all-in-one.sh --help` lists the options. By default the contours are cut away from lakes only with `--all`, since
that needs the Topographic Database (a download of 23 GB). `--clip` turns it on for an area too.

**Safety:** the container sees only `docker/finished/`, and the map is open only to the computer itself. The API key is
stored in the Docker volume with the working files. `docker volume rm pullautin-all` deletes them all.

### All of Finland on one computer

| | |
|---|---|
| Disk for Docker | 200 GB: the Topographic Database 76 GB, the downloads waiting for their turn, the results 11 GB |
| Memory for Docker | 20 GB for 10 threads. Fewer threads are used if there is less |
| Network | 2 TB of downloads: 15 hours at 300 Mbit/s, 45 hours at 100 Mbit/s |

On a MacBook Pro (M4 Pro, 10 threads) the first version of the pipeline took about 2.4 minutes per full block, which
makes 26–29 hours for the country. Half of that was the vectorisation, which uses only one core. It now runs in the
background (`--overlap`), so the estimate is about 15 hours of computing if the network keeps up. The whole run has not
been timed. In Docker Desktop, set the disk and the memory under Settings > Resources before starting, and keep the
computer plugged in; `caffeinate` keeps a Mac awake as long as the lid is open.

## Blocks only

The container downloads the laser scanning and makes the tiles of whole blocks. Clipping and merging are left to the
computer that has the rest.

```sh
docker/start.sh --wgs84 22.68 60.38 22.76 60.44      # an area
docker/start.sh --blocks 22_278 23_278 --jobs 10     # whole blocks, 10 threads
```

The finished blocks appear in `docker/finished/<block>.pmtiles`. Ctrl-C is safe; the next start continues with the
unfinished blocks. In Docker Desktop, allow about 2 GB of memory per thread plus the RAM disk (`SHM_SIZE`, 9 GB by
default), and enough disk for the volume `pullautin-data`.

To look at a single block without the rest of the pipeline, copy it to `out/pullautin.pmtiles`. Several blocks are
merged with JBang, which also runs on a Mac:

```sh
jbang planetiler/PullautinTiles.java --output=out/pullautin.pmtiles docker/finished/*.pmtiles
```

### Two computers, one run

A faster computer can take blocks from the end of the queue of `scripts/run-finland.sh`. The first one goes from south
to north, the second one from north to south.

1. On the first computer the run is going on and `update-progress.sh` is in crontab ([the pipeline](pipeline.md)). Its
   `out/progress/blocks.geojson` has to be readable by the second one, over HTTP: the published map or `caddy run` will do.
2. On the second computer, without an area, the container takes the blocks that are still queued:

   ```sh
   PROGRESS_URL=http://<first computer>:8090/tiles/progress/blocks.geojson docker/start.sh
   ```

3. In another terminal, send the blocks as they are completed:

   ```sh
   REMOTE=user@<first computer> REMOTE_DIR=/path/to/tiilipullautus docker/sync.sh
   ```

The first computer imports the blocks (`scripts/import-blocks.sh`), clips them in the background and skips them when their
turn comes. A block that both have made is not a problem: the first one keeps its own.

Blocks can also be brought in some other way, for example on a USB disk: put the files in
`<work directory>/import/` and run `scripts/update-progress.sh <work directory>`. Incomplete files are noticed and left
where they are.

Without Docker, a second Linux computer can do the same directly:

```sh
scripts/run-area.sh sheets.txt work/part --tiles-only --prefetch --from-north --copy-to finished/
```
