#!/usr/bin/env python3
"""Progress of a run (scripts/run-area.sh).

  progress.py <work directory> <output directory>

Writes:
  progress.txt      summary and estimated time of completion, for reading
  progress.json     the same numbers for viewer/progress.html
  blocks.geojson    the blocks in WGS84, state: done | clipping | running | failed | queued,
                    published=true if the block is in the published pullautin.pmtiles
"""
import json
import os
import re
import sys
import time

from osgeo import osr

osr.UseExceptions()


def main():
    work, out = sys.argv[1:3]
    L = int(os.environ.get("BLOCK_KM", 24)) * 1000
    os.makedirs(out, exist_ok=True)

    def path(*p):
        return os.path.join(work, *p)

    def mtime(*p):
        try:
            return os.stat(path(*p)).st_mtime
        except OSError:
            return None

    def lines(name):
        if not os.path.exists(path(name)):
            return []
        with open(path(name), errors="replace") as f:
            return f.read().splitlines()

    sheets = {}  # block -> number of its own sheets
    for line in lines("block-sheets.txt"):
        b = line.split()[0]
        sheets[b] = sheets.get(b, 0) + 1

    # blocks.tsv: block, own, ring, download s, bytes, batch s, batch kB, vectortiles s, vectortiles kB, tile bytes
    measured = {}
    for line in lines("blocks.tsv"):
        c = line.split("\t")
        if len(c) >= 10:
            measured[c[0]] = c

    failed, running = set(), None
    for line in lines("run.log"):
        if m := re.match(r"== block (\S+):", line):
            running = m.group(1)
        if m := re.match(r"BLOCK FAILED (\d+_\d+)", line):
            failed.add(m.group(1))
        if line.startswith("=== ended"):
            running = None

    state, tiled = {}, {}
    for b in sheets:
        done, tiles = mtime("blocks", b, ".done"), mtime("blocks", b, ".tiles")
        state[b] = ("done" if done else "clipping" if tiles else "running" if b == running
                    else "failed" if b in failed
                    # pullauta is ready and the tiles are being made in the background (run-area.sh --overlap)
                    else "clipping" if mtime("blocks", b, "measure-batch") else "queued")
        if tiles:
            tiled[b] = tiles

    published_at = mtime(".published")
    published = {b for b in sheets
                 if published_at and (mtime("blocks", b, ".done") or float("inf")) <= published_at + 1}

    now = time.time()
    total = sum(sheets.values())
    finished = sum(sheets[b] for b in tiled)
    # pace of the last 24 hours, or of the whole run if it is shorter
    times = sorted((t, sheets[b]) for b, t in tiled.items())
    pace = None
    if len(times) >= 2:
        window = [(t, n) for t, n in times if t >= max(times[0][0], now - 86400)]
        if len(window) >= 2 and window[-1][0] > window[0][0]:
            pace = (window[-1][0] - window[0][0]) / sum(n for _, n in window[1:])  # s / sheet
    estimate = now + (total - finished) * pace if pace and finished < total else None
    counts = {}
    for s in state.values():
        counts[s] = counts.get(s, 0) + 1
    size = sum(int(m[9]) for m in measured.values())

    def clock(t):
        return time.strftime("%Y-%m-%d %H:%M", time.localtime(t))

    summary = {
        "updated": clock(now),
        "sheets": total,
        "sheets_done": finished,
        "percent": round(100.0 * finished / total, 1) if total else 0,
        "blocks": len(sheets),
        "blocks_by_state": counts,
        "blocks_published": len(published),
        "published": clock(published_at) if published_at else None,
        "running": running if state.get(running) == "running" else None,
        "s_per_sheet": round(pace, 1) if pace else None,
        "estimate": clock(estimate) if estimate else None,
        "tiles_mb": round(size / 1e6),
        "failed": sorted(b for b in state if state[b] == "failed"),
    }
    with open(os.path.join(out, "progress.json"), "w") as f:
        json.dump(summary, f, indent=1)

    with open(os.path.join(out, "progress.txt"), "w") as f:
        f.write(f"Karttapullautin, {os.path.basename(os.path.abspath(work))} (updated {summary['updated']})\n\n")
        f.write(f"Sheets done {finished} / {total} ({summary['percent']} %)\n")
        f.write("Blocks: " + ", ".join(f"{k} {v}" for k, v in sorted(counts.items())) + f" (total {len(sheets)})\n")
        if summary["running"]:
            f.write(f"Running: block {running} ({sheets[running]} sheets)\n")
        if pace:
            f.write(f"Pace (last 24 h): {pace:.1f} s / sheet" + (f"; estimated to finish {clock(estimate)}" if estimate else "") + "\n")
        f.write(f"On the map: {len(published)} blocks" + (f" (merged {clock(published_at)})" if published_at else "") + "\n")
        f.write(f"Tiles made here {size / 1e6:.0f} MB\n")
        if summary["failed"]:
            f.write("Failed (will be tried again): " + " ".join(summary["failed"]) + "\n")
        f.write("\nLatest blocks:\nblock    finished          sheets  batch s  vt s\n")
        for t, b in sorted(((t, b) for b, t in tiled.items()), reverse=True)[:15]:
            m = measured.get(b)
            f.write(f"{b:8} {clock(t)}  {sheets[b]:6}  {m[5] if m else '':>7}  {m[7] if m else '':>4}\n")

    # outlines with extra points on the sides: the TM35FIN grid is slightly curved on the map
    tm, wgs = osr.SpatialReference(), osr.SpatialReference()
    tm.ImportFromEPSG(3067)
    wgs.ImportFromEPSG(4326)
    for s in (tm, wgs):
        s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    transform = osr.CoordinateTransformation(tm, wgs)
    features = []
    for b in sheets:
        x0, y0 = (int(v) * L for v in b.split("_"))
        q = [L * k / 4 for k in range(4)]
        ring = ([(x0 + d, y0) for d in q] + [(x0 + L, y0 + d) for d in q]
                + [(x0 + L - d, y0 + L) for d in q] + [(x0, y0 + L - d) for d in q])
        ring.append(ring[0])
        properties = {"block": b, "state": state[b], "sheets": sheets[b], "published": b in published}
        if b in tiled:
            properties["finished"] = clock(tiled[b])
        if b in measured:
            properties["batch_s"] = float(measured[b][5])
            properties["mb"] = round(int(measured[b][9]) / 1e6, 1)
        features.append({"type": "Feature", "properties": properties, "geometry": {"type": "Polygon", "coordinates": [
            [[round(c, 5) for c in transform.TransformPoint(x, y)[:2]] for x, y in ring]]}})
    with open(os.path.join(out, "blocks.geojson"), "w") as f:
        json.dump({"type": "FeatureCollection", "features": features}, f, separators=(",", ":"))


if __name__ == "__main__":
    main()
