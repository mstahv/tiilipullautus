# Ideas for improvement

## Less open land and fewer cliffs than in MapAnt

For example at `compare.html#map=16.4/60.41034/22.72603` (sheet L3342A3), MapAnt has many small patches of open land on
the hilltop and more cliffs. The style does not leave out anything; the difference comes from the processing. Possible
reasons:

1. **Different laser scanning.** The sheet has scans from 2011, 2017 and 2022 (summer), and the newest is used. MapAnt
   was made from the data of 2008–2016. In a summer scan the trees have leaves, and the forest has grown.
2. **Vectorisation drops small areas.** `pullauta vectortiles` takes the most common class of each 3 m cell, drops areas
   under 36 m² and smooths the edges. The raster of MapAnt shows single cells. The thresholds are in the code of
   Karttapullautin, not in its settings.
3. **Settings of Karttapullautin** (`yellowheight`, `yellowthreshold`, `cliff1`, `cliff2`, `cliffsteepfactor`, ...) may
   differ from those used for MapAnt.

An experiment: run the sheet with the scans of 2011 and 2022, and compare the rasters, vectors and cliffs with MapAnt.
Depending on the result, prefer spring scans in `build-index.py`, lower the thresholds or adjust the settings.
