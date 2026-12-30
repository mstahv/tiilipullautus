#!/usr/bin/env python3
"""Selects laser scanning sheets from index/sheets.txt.gz for scripts/run-area.sh (to standard output).

  scripts/select-sheets.py --wgs84 WEST SOUTH EAST NORTH     degrees, e.g. --wgs84 22.2 60.2 22.4 60.3
  scripts/select-sheets.py --tm35 WEST SOUTH EAST NORTH      metres, ETRS-TM35FIN (EPSG:3067)
  scripts/select-sheets.py --blocks 22_278 7_284             whole 24 km blocks
  scripts/select-sheets.py --all                             all of Finland

The number of sheets and the size of the download are printed to standard error.
"""
import argparse
import gzip
import os
import sys

p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
g = p.add_mutually_exclusive_group(required=True)
g.add_argument("--wgs84", nargs=4, type=float, metavar=("WEST", "SOUTH", "EAST", "NORTH"))
g.add_argument("--tm35", nargs=4, type=float, metavar=("WEST", "SOUTH", "EAST", "NORTH"))
g.add_argument("--blocks", nargs="+")
g.add_argument("--all", action="store_true")
p.add_argument("--block-km", type=int, default=int(os.environ.get("BLOCK_KM", 24)))
a = p.parse_args()

box = a.tm35
if a.wgs84:
    from osgeo import osr
    osr.UseExceptions()
    wgs, tm = osr.SpatialReference(), osr.SpatialReference()
    wgs.ImportFromEPSG(4326)
    tm.ImportFromEPSG(3067)
    for s in (wgs, tm):
        s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    t = osr.CoordinateTransformation(wgs, tm)
    w, s, e, n = a.wgs84
    corners = [t.TransformPoint(x, y) for x in (w, e) for y in (s, n)]
    box = [min(c[0] for c in corners), min(c[1] for c in corners), max(c[0] for c in corners), max(c[1] for c in corners)]

count = size = 0
L = a.block_km * 1000
with gzip.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../index/sheets.txt.gz"), "rt") as f:
    for line in f:
        _, _, _, b, e, n = line.split()
        e, n = int(e), int(n)
        if box and not (e < box[2] and e + 3000 > box[0] and n < box[3] and n + 3000 > box[1]):
            continue
        if a.blocks and f"{e // L}_{n // L}" not in a.blocks:
            continue
        sys.stdout.write(line)
        count += 1
        size += int(b)
print(f"{count} sheets, {size / 1e9:.1f} GB (and the neighbours of the blocks they are in)", file=sys.stderr)
sys.exit(0 if count else 1)
