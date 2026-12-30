///usr/bin/env jbang "$0" "$@" ; exit $?
//JAVA 21+
//DEPS com.onthegomap.planetiler:planetiler-core:0.11.2
//JAVA_OPTIONS -Xmx5g

import com.onthegomap.planetiler.VectorTile;
import com.onthegomap.planetiler.archive.TileArchiveMetadata;
import com.onthegomap.planetiler.archive.TileCompression;
import com.onthegomap.planetiler.archive.TileFormat;
import com.onthegomap.planetiler.pmtiles.Pmtiles;
import com.onthegomap.planetiler.util.LayerAttrStats;
import com.onthegomap.planetiler.archive.TileEncodingResult;
import com.onthegomap.planetiler.geo.GeoUtils;
import com.onthegomap.planetiler.geo.TileCoord;
import com.onthegomap.planetiler.pmtiles.ReadablePmtiles;
import com.onthegomap.planetiler.pmtiles.WriteablePmtiles;
import com.onthegomap.planetiler.util.Gzip;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.CoordinateFilter;
import org.locationtech.jts.geom.Envelope;
import org.locationtech.jts.geom.Geometry;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.prep.PreparedGeometry;
import org.locationtech.jts.geom.prep.PreparedGeometryFactory;
import org.locationtech.jts.index.strtree.STRtree;
import org.locationtech.jts.io.WKTReader;
import org.locationtech.jts.operation.overlayng.OverlayNG;
import org.locationtech.jts.operation.overlayng.OverlayNGRobust;
import org.locationtech.jts.operation.union.UnaryUnionOp;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.OptionalLong;
import java.util.Set;

/**
 * Post-processing of the vector tiles of Karttapullautin (pullauta vectortiles -> map.pmtiles): merges the files made
 * block by block into one and clips the features with areas of the Topographic Database.
 *
 * <ul>
 * <li>{@code --water=water.csv} (sea, lakes, wide rivers): the ground surface interpolated from the laser points goes on
 *   over lakes and the sea, so Karttapullautin draws contours, form lines, cliffs, knolls and vegetation there. Lines
 *   and areas are clipped, points left out.</li>
 * <li>{@code --rock=rock.csv} (bare rock, stony ground): removes the yellow of open land where the grey of rock says the
 *   same.</li>
 * <li>Several inputs: features of the same tile are combined (a tile at the edge of a block is in both).</li>
 * </ul>
 * The areas are WKT in CSV in WGS84 coordinates; scripts/clip-block.sh makes them with ogr2ogr.
 * <pre>
 *   jbang PullautinTiles.java --output=../out/pullautin.pmtiles [--water=water.csv] [--rock=rock.csv] block1.pmtiles ...
 * </pre>
 */
public class PullautinTiles {
    static final Set<String> CLIPPED = Set.of("contour", "formline", "cliff", "knoll", "vegetation");
    static final GeometryFactory GF = new GeometryFactory();
    /** For the clipping areas: coordinates packed in a double array (16 bytes a point instead of objects). */
    static final GeometryFactory GF_PACKED = new GeometryFactory(
            org.locationtech.jts.geom.impl.PackedCoordinateSequenceFactory.DOUBLE_FACTORY);

    public static void main(String[] args) throws Exception {
        Path output = null;
        STRtree waterTree = null, rockTree = null;
        List<Path> inputs = new ArrayList<>();
        for (String a : args) {
            if (a.startsWith("--output=")) output = Path.of(a.substring(9));
            else if (a.startsWith("--water=")) waterTree = readAreas(Path.of(a.substring(8)));
            else if (a.startsWith("--rock=")) rockTree = readAreas(Path.of(a.substring(7)));
            else inputs.add(Path.of(a));
        }
        if (output == null || inputs.isEmpty()) {
            System.err.println("usage: PullautinTiles --output=result.pmtiles [--water=water.csv] [--rock=rock.csv] input.pmtiles...");
            System.exit(2);
        }
        System.out.printf("%d inputs, %d water areas, %d rock areas%n", inputs.size(),
                waterTree == null ? 0 : waterTree.size(), rockTree == null ? 0 : rockTree.size());

        // tiles of all inputs in the (Hilbert) order of PMTiles, which the writer expects
        List<ReadablePmtiles> readers = new ArrayList<>();
        var tiles = new java.util.TreeMap<Long, List<Integer>>();
        Envelope bounds = new Envelope();
        int minZ = 99, maxZ = 0;
        for (int i = 0; i < inputs.size(); i++) {
            var l = (ReadablePmtiles) ReadablePmtiles.newReadFromFile(inputs.get(i));
            readers.add(l);
            bounds.expandToInclude(l.getHeader().bounds());
            minZ = Math.min(minZ, l.getHeader().minZoom());
            maxZ = Math.max(maxZ, l.getHeader().maxZoom());
            try (var it = l.getAllTileCoords()) {
                final int index = i;
                while (it.hasNext()) tiles.computeIfAbsent(it.next().hilbertEncoded(), k -> new ArrayList<>()).add(index);
            }
        }
        var metadata = metadata(inputs.get(0), readers.get(0).getHeader(), bounds, minZ, maxZ);
        boolean gzip = metadata.tileCompression() == TileCompression.GZIP;

        Path temporary = output.resolveSibling(output.getFileName() + ".part");
        Files.deleteIfExists(temporary);
        long start = System.currentTimeMillis();
        int tileCount = 0, combined = 0, removed = 0, clipped = 0, total = 0, invalid = 0;
        long sizeBefore = 0, sizeAfter = 0;
        try (var writer = WriteablePmtiles.newWriteToFile(temporary)) {
            writer.initialize();
            try (var tw = writer.newTileWriter()) {
                for (var e : tiles.entrySet()) {
                    TileCoord tc = TileCoord.hilbertDecode(e.getKey());
                    List<VectorTile.Feature> features = new ArrayList<>();
                    byte[] only = null;
                    for (int i : e.getValue()) {
                        byte[] b = readers.get(i).getTile(tc.x(), tc.y(), tc.z());
                        if (b == null) continue;
                        sizeBefore += b.length;
                        only = b;
                        features.addAll(VectorTile.decode(gzip ? Gzip.gunzip(b) : b));
                    }
                    if (e.getValue().size() > 1) combined++;
                    Mask water = waterTree == null ? null : Mask.forTile(waterTree, tc);
                    Mask rock = rockTree == null ? null : Mask.forTile(rockTree, tc);
                    if (water == null && rock == null && e.getValue().size() == 1 && only != null) {
                        // nothing to change: the tile as it is
                        total += features.size();
                        sizeAfter += only.length;
                        tw.write(new TileEncodingResult(tc, only, OptionalLong.empty()));
                        tileCount++;
                        continue;
                    }
                    var result = new VectorTile();
                    var kept = new java.util.LinkedHashMap<String, List<VectorTile.Feature>>();
                    for (var f : features) {
                        total++;
                        var list = kept.computeIfAbsent(f.layer(), k -> new ArrayList<>());
                        boolean onWater = water != null && CLIPPED.contains(f.layer());
                        boolean onRock = rock != null && "vegetation".equals(f.layer())
                                && "open".equals(f.attrs().get("kind"));
                        if (!onWater && !onRock) {
                            list.add(f);
                            continue;
                        }
                        Geometry g, original;
                        try {
                            g = original = f.geometry().decode();
                            if (onWater) g = water.clip(g);
                            if (g != null && onRock) g = rock.clip(g);
                        } catch (Exception ex) {
                            // broken geometry (e.g. a hole without an outer ring): the feature as it was
                            invalid++;
                            list.add(f);
                            continue;
                        }
                        if (g == null) {
                            removed++;
                        } else if (g == original) {
                            list.add(f);
                        } else {
                            list.add(f.copyWithNewGeometry(g));
                            clipped++;
                        }
                    }
                    kept.forEach(result::addLayerFeatures);
                    if (result.isEmpty()) continue;
                    byte[] encoded = result.encode();
                    if (gzip) encoded = Gzip.gzip(encoded);
                    sizeAfter += encoded.length;
                    tw.write(new TileEncodingResult(tc, encoded, OptionalLong.empty()));
                    tileCount++;
                }
            }
            writer.finish(metadata);
        }
        for (var l : readers) l.close();
        Files.move(temporary, output, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        System.out.printf("%d tiles (%d combined), %d features: %d removed, %d clipped, %d invalid left as they were; "
                        + "%.1f -> %.1f MB (%.1f s) -> %s%n", tileCount, combined, total, removed, clipped, invalid,
                sizeBefore / 1e6, sizeAfter / 1e6, (System.currentTimeMillis() - start) / 1000.0, output);
    }

    /** Only the parts with the original dimension (the difference of areas may leave loose pieces of line). */
    static Geometry sameDimension(Geometry g, int dimension) {
        if (!(g instanceof org.locationtech.jts.geom.GeometryCollection) || g.getDimension() == dimension
                && g.getClass() != org.locationtech.jts.geom.GeometryCollection.class) return g;
        List<Geometry> parts = new ArrayList<>();
        for (int i = 0; i < g.getNumGeometries(); i++) {
            Geometry o = g.getGeometryN(i);
            if (o.getDimension() == dimension && !o.isEmpty()) parts.add(o);
        }
        return GF.buildGeometry(parts);
    }

    /**
     * Metadata from the JSON of Karttapullautin: the {@code metadata()} of Planetiler does not accept its bounds array,
     * so vector_layers is read here, and the bounds, centre and zooms are taken from the header.
     */
    static TileArchiveMetadata metadata(Path file, Pmtiles.Header h, Envelope bounds, int minZ, int maxZ)
            throws Exception {
        byte[] json;
        try (var ch = java.nio.channels.FileChannel.open(file)) {
            var buf = java.nio.ByteBuffer.allocate((int) h.jsonMetadataLength());
            ch.read(buf, h.jsonMetadataOffset());
            json = buf.array();
        }
        if (h.internalCompression() == Pmtiles.Compression.GZIP) json = Gzip.gunzip(json);
        var root = new com.fasterxml.jackson.databind.ObjectMapper().readTree(json);
        List<LayerAttrStats.VectorLayer> layers = new ArrayList<>();
        for (var layer : root.path("vector_layers")) {
            var fields = new java.util.LinkedHashMap<String, LayerAttrStats.FieldType>();
            layer.path("fields").properties().forEach(e -> fields.put(e.getKey(), switch (e.getValue().asText()) {
                case "Number" -> LayerAttrStats.FieldType.NUMBER;
                case "Boolean" -> LayerAttrStats.FieldType.BOOLEAN;
                default -> LayerAttrStats.FieldType.STRING;
            }));
            layers.add(new LayerAttrStats.VectorLayer(layer.path("id").asText(), fields, minZ, maxZ));
        }
        var centre = new Coordinate(bounds.centre().x, bounds.centre().y, maxZ);
        return new TileArchiveMetadata(root.path("name").asText("pullautin"), "Orienteering map features from laser scanning (Karttapullautin)",
                "Karttapullautin, National Land Survey of Finland (CC BY 4.0)", null, root.path("type").asText("overlay"),
                TileFormat.MVT, bounds, centre, minZ, maxZ,
                TileArchiveMetadata.TileArchiveMetadataJson.create(layers), java.util.Map.of(),
                h.tileCompression() == Pmtiles.Compression.GZIP ? TileCompression.GZIP : TileCompression.NONE);
    }

    /** Areas of a WKT CSV (WGS84) in world coordinates (0..1, Web Mercator) into a search tree. Read a line at a time,
     *  and large areas (the sea) are split into small pieces at once, to save memory and keep the clipping of a tile
     *  light. */
    static STRtree readAreas(Path csv) throws Exception {
        STRtree tree = new STRtree();
        WKTReader wkt = new WKTReader(GF_PACKED);
        int[] n = {0, 0};
        try (var r = Files.newBufferedReader(csv)) {
            for (String line; (line = r.readLine()) != null; ) {
                int i = line.indexOf('"'), j = line.lastIndexOf('"');
                if (i < 0 || j <= i) continue;
                Geometry g = wkt.read(line.substring(i + 1, j));
                transform(g, GeoUtils::getWorldX, GeoUtils::getWorldY);
                if (!g.isValid()) g = org.locationtech.jts.geom.util.GeometryFixer.fix(g);
                n[0]++;
                split(g, tree, n);
            }
        }
        tree.build();
        System.err.printf("%s: %d areas, %d pieces%n", csv.getFileName(), n[0], n[1]);
        return tree;
    }

    /** Coordinate transformation that works on packed sequences too (CoordinateFilter does not write to them). */
    static void transform(Geometry g, java.util.function.DoubleUnaryOperator fx, java.util.function.DoubleUnaryOperator fy) {
        g.apply(new org.locationtech.jts.geom.CoordinateSequenceFilter() {
            public void filter(org.locationtech.jts.geom.CoordinateSequence seq, int i) {
                seq.setOrdinate(i, 0, fx.applyAsDouble(seq.getX(i)));
                seq.setOrdinate(i, 1, fy.applyAsDouble(seq.getY(i)));
            }
            public boolean isDone() { return false; }
            public boolean isGeometryChanged() { return true; }
        });
    }

    static final int PIECE_POINTS = 2000;
    static final double PIECE_MIN = 1d / (1 << 14);

    /** Splits an area in four until the pieces have few points or are the size of a z14 tile. */
    static void split(Geometry g, STRtree tree, int[] n) {
        if (g.isEmpty() || g.getDimension() < 2) return;
        Envelope e = g.getEnvelopeInternal();
        if (g.getNumPoints() <= PIECE_POINTS || Math.max(e.getWidth(), e.getHeight()) <= PIECE_MIN) {
            tree.insert(e, g);
            n[1]++;
            return;
        }
        double mx = (e.getMinX() + e.getMaxX()) / 2, my = (e.getMinY() + e.getMaxY()) / 2;
        Envelope[] parts = {
                new Envelope(e.getMinX(), mx, e.getMinY(), my), new Envelope(mx, e.getMaxX(), e.getMinY(), my),
                new Envelope(e.getMinX(), mx, my, e.getMaxY()), new Envelope(mx, e.getMaxX(), my, e.getMaxY())};
        for (Envelope o : parts) {
            Geometry piece;
            try {
                piece = sameDimension(OverlayNGRobust.overlay(g, GF_PACKED.toGeometry(o), OverlayNG.INTERSECTION), 2);
            } catch (RuntimeException ex) {
                piece = sameDimension(OverlayNGRobust.overlay(
                        org.locationtech.jts.geom.util.GeometryFixer.fix(g), GF_PACKED.toGeometry(o), OverlayNG.INTERSECTION), 2);
            }
            split(piece, tree, n);
        }
    }

    /** The clipping area of one tile in pixel coordinates. */
    record Mask(Geometry area, PreparedGeometry prepared) {
        static Mask forTile(STRtree tree, TileCoord tc) {
            Geometry g = areasInTile(tree, tc);
            return g == null ? null : new Mask(g, PreparedGeometryFactory.prepare(g));
        }

        /** The feature without the area of the mask: the same object if they do not meet, null if nothing is left. */
        Geometry clip(Geometry g) {
            if (!g.isValid()) g = org.locationtech.jts.geom.util.GeometryFixer.fix(g);
            if (!prepared.intersects(g)) return g;
            if (g.getDimension() == 0 || prepared.containsProperly(g)) return null;
            Geometry difference = sameDimension(OverlayNGRobust.overlay(g, area, OverlayNG.DIFFERENCE), g.getDimension());
            if (difference.isEmpty() || (g.getDimension() == 2 ? difference.getArea() < 0.01 : difference.getLength() < 0.05)) return null;
            return difference;
        }
    }

    /** The areas in a tile (and its buffer) in the pixel coordinates of the tile (0..256), or null. */
    static Geometry areasInTile(STRtree waterTree, TileCoord tc) {
        double size = 1d / (1 << tc.z());
        double buffer = size * 0.25; // well over the buffer of the tile
        Envelope env = new Envelope(tc.x() * size - buffer, (tc.x() + 1) * size + buffer,
                tc.y() * size - buffer, (tc.y() + 1) * size + buffer);
        @SuppressWarnings("unchecked")
        List<Geometry> hits = waterTree.query(env);
        if (hits.isEmpty()) return null;
        Geometry box = GF.toGeometry(env);
        List<Geometry> parts = new ArrayList<>();
        for (Geometry g : hits) {
            Geometry clipped = OverlayNGRobust.overlay(g, box, OverlayNG.INTERSECTION);
            if (!clipped.isEmpty()) parts.add(clipped);
        }
        if (parts.isEmpty()) return null;
        Geometry water = UnaryUnionOp.union(parts).copy();
        double scale = 256d / size;
        transform(water, x -> (x - tc.x() * size) * scale, y -> (y - tc.y() * size) * scale);
        return water;
    }
}
