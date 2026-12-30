#!/usr/bin/env python3
"""Index of the laser scanning sheets on the Kapsi mirror -> index/sheets.txt.gz

  scripts/build-index.py [--years 2023 2024] [--output index/sheets.txt.gz]

Walks the directory listings of https://kartat.kapsi.fi/files/laser/automaattinen/ (year/campaign/folder/) and keeps
the newest scan of every 3 x 3 km sheet. One line per sheet, sorted:

  sheet year folder bytes E N        e.g. L5114D2 2017 2017/20170001_MML_Kuorsalo/2/ 12345678 530000 6687000

E and N are the south-west corner in ETRS-TM35FIN (EPSG:3067). --years limits the walk (for testing).
A copy of the index is in the repository; run this to pick up newer scans.
"""
import argparse
import gzip
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE = "https://kartat.kapsi.fi/files/laser/automaattinen/"
FOLDER = re.compile(r'href="([^"./][^"]*/)"')
SHEET = re.compile(r'href="([A-Z0-9]+)\.laz">[^<]*</a>\s+\S+\s+\S+\s+(\d+)')


def corner(sheet):
    """South-west corner of a 3 x 3 km TM35 sheet, computed from its name (e.g. L5114D2)."""
    e = 500000 + (int(sheet[1]) - 5) * 192000
    n = 6570000 + "KLMNPQRSTUVWX".index(sheet[0]) * 96000
    w, h = 192000, 96000
    for c in sheet[2:5]:  # quarters: 1 south-west, 2 north-west, 3 south-east, 4 north-east
        w, h, q = w // 2, h // 2, int(c) - 1
        e, n = e + (q >> 1) * w, n + (q & 1) * h
    i, q = "ABCDEFGH".index(sheet[5]), int(sheet[6]) - 1  # 6 km squares, columns from the west; then quarters
    return e + (i >> 1) * 6000 + (q >> 1) * 3000, n + (i & 1) * 6000 + (q & 1) * 3000


def get(path):
    for attempt in range(5):
        try:
            with urllib.request.urlopen(BASE + path, timeout=60) as r:
                return r.read().decode("utf-8", "replace")
        except OSError as e:
            if attempt == 4:
                raise SystemExit(f"{BASE + path}: {e}")
            time.sleep(5 * (attempt + 1))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--years", nargs="+")
    p.add_argument("--output", default="index/sheets.txt.gz")
    a = p.parse_args()
    # the mirror is run by volunteers: only a few requests at a time
    with ThreadPoolExecutor(4) as pool:
        def subfolders(folders):
            return [f + s for f, page in zip(folders, pool.map(get, folders)) for s in FOLDER.findall(page)]

        years = [y for y in subfolders([""]) if y[:-1].isdigit() and (not a.years or y[:-1] in a.years)]
        campaigns = subfolders(years)
        folders = subfolders(campaigns)
        print(f"{len(years)} years, {len(campaigns)} campaigns, {len(folders)} folders", file=sys.stderr)
        newest = {}
        for folder, page in zip(folders, pool.map(get, folders)):
            for sheet, size in SHEET.findall(page):
                # the year begins the folder name; of two scans of the same year (where campaigns meet) the larger file,
                # since the other one may cover only a part of the sheet
                rank = folder[:4], int(size)
                if sheet not in newest or rank > newest[sheet][0]:
                    newest[sheet] = (rank, folder, size)
    with gzip.GzipFile(a.output, "wb", mtime=0) as f:
        for sheet, (_, folder, size) in sorted(newest.items()):
            f.write("{} {} {} {} {} {}\n".format(sheet, folder[:4], folder, size, *corner(sheet)).encode())
    print(f"{len(newest)} sheets, {sum(int(s) for *_, s in newest.values()) / 1e9:.0f} GB -> {a.output}", file=sys.stderr)


if __name__ == "__main__":
    main()
