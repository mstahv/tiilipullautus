# Other machines

## Docker

For a Mac or any computer with Docker. The container downloads the laser scanning and makes the tiles of whole blocks;
clipping and merging are done on Linux, where the Topographic Database is.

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

## Two computers, one run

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
