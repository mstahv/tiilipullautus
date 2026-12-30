#!/usr/bin/env python3
"""Per-sheet run directories for `pullauta vectortiles` from the results of the pullauta batch mode.

  crop-vegetation.py <saved> <runs> <sheet E N year>...

<saved>/<sheet>/ has the files run-area.sh saved from the batch: vegetation.png, vegetation.pgw and water.txt (from
temp_<sheet>_dir) and the cropped <layer>.dxf.bin (out/<sheet>_<layer>.dxf.bin).

In batch mode every sheet gets the points of its neighbours from a 127 m margin, so there are no edge errors at the
seams (broken contours, false cliffs). The batch crops the lines and points to the sheet itself (savetempfiles=1), but
temp_<sheet>_dir/vegetation.png has the size of the margin. It is cropped here to the grid of the sheet (its origin
aligned to the 3 m cells of water.txt), or the edge of a neighbour would cover the sheet's own vegetation in the mosaic
of vectortiles.
"""
import os
import shutil
import subprocess
import sys

saved, runs = sys.argv[1], sys.argv[2]
args = sys.argv[3:]
for i in range(0, len(args), 4):
    sheet, e, n, year = args[i], int(args[i + 1]), int(args[i + 2]), args[i + 3]
    src_dir = os.path.join(saved, sheet)
    if not os.path.exists(os.path.join(src_dir, "vegetation.png")):
        print(f"{sheet}: no result from the batch, skipped", file=sys.stderr)
        continue
    with open(os.path.join(src_dir, "vegetation.pgw")) as f:
        pgw = [float(x) for x in f.read().split()]
    x0, y0 = pgw[4], pgw[5]
    xo = int((e - x0) // 3 * 3)
    yo = int((y0 - (n + 3000)) // 3 * 3)
    w = int(e + 3000 - x0 - xo) + 1
    h = int(y0 - n - yo) + 1
    dest = os.path.join(runs, sheet, "temp")
    os.makedirs(dest, exist_ok=True)
    subprocess.run(["gdal_translate", "-q", "-of", "PNG", "-srcwin", str(xo), str(yo), str(w), str(h),
                    os.path.join(src_dir, "vegetation.png"), os.path.join(dest, "vegetation.png")], check=True)
    for extra in ("vegetation.png.aux.xml", "vegetation.wld"):
        p = os.path.join(dest, extra)
        if os.path.exists(p):
            os.remove(p)
    with open(os.path.join(dest, "vegetation.pgw"), "w") as f:
        f.write(f"1.0\r\n0.0\r\n0.0\r\n-1.0\r\n{x0 + xo}\r\n{y0 - yo}\r\n")
    dx, dy, cw, ch = xo // 3, yo // 3, (w + 2) // 3, (h + 2) // 3
    with open(os.path.join(src_dir, "water.txt")) as src, open(os.path.join(dest, "water.txt"), "w") as out:
        for line in src:
            p = line.split()
            if len(p) < 2:
                continue
            cx, cy = int(p[0]) - dx, int(p[1]) - dy
            if 0 <= cx < cw and 0 <= cy < ch:
                out.write(" ".join([str(cx), str(cy)] + p[2:]) + "\n")
    for name, source in (("out2", "contours"), ("formlines", "formlines"), ("c2g", "c2g"), ("c3g", "c3g"),
                         ("dotknolls", "dotknolls")):
        p = os.path.join(src_dir, f"{source}.dxf.bin")
        if os.path.exists(p):
            shutil.copyfile(p, os.path.join(dest, f"{name}.dxf.bin"))
    with open(os.path.join(runs, sheet, "scan_year.txt"), "w") as f:
        f.write(year + "\n")
