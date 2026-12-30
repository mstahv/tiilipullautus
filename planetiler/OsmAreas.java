///usr/bin/env jbang "$0" "$@" ; exit $?
//JAVA 21+
//DEPS com.onthegomap.planetiler:planetiler-core:0.11.2
//JAVA_OPTIONS -Xmx1g -XX:MaxDirectMemorySize=2g

import com.onthegomap.planetiler.FeatureCollector;
import com.onthegomap.planetiler.FeatureMerge;
import com.onthegomap.planetiler.Planetiler;
import com.onthegomap.planetiler.Profile;
import com.onthegomap.planetiler.VectorTile;
import com.onthegomap.planetiler.config.Arguments;
import com.onthegomap.planetiler.reader.SourceFeature;

import java.nio.file.Path;
import java.util.List;
import java.util.Set;

/**
 * Yards and other areas for the orienteering map, and fences, from OpenStreetMap (Geofabrik: finland-latest.osm.pbf).
 *
 * <ul>
 * <li>layer {@code area} (z10-14, other than yard from z13), field {@code class} by the symbols of ISOM 2017:
 *   yard (out-of-bounds area, olive: residential, farmyard, allotment and industrial areas, cemeteries), paved
 *   (parking, squares, hard pitches), grass (open land: lawns, pitches, fairways), orchard (orchards, plant nurseries)
 * <li>layer {@code barrier} (z14), field {@code class}: fence, wall, hedge
 * </ul>
 *
 * <pre>
 * jbang OsmAreas.java [--osm=../data/osm/finland-latest.osm.pbf] [--output=../out/osm-areas.pmtiles]
 * </pre>
 */
public class OsmAreas implements Profile {

  static final Set<String> HARD = Set.of("paved", "asphalt", "concrete", "paving_stones", "sett", "tartan",
      "acrylic", "rubber");

  public static void main(String[] args) throws Exception {
    var a = Arguments.fromArgsOrConfigFile(args)
        .orElse(Arguments.of("minzoom", "10", "maxzoom", "14", "force", "true", "tmpdir", "data/tmp-osm-areas",
            "nodemap_type", "sparsearray", "nodemap_storage", "direct"));
    Planetiler.create(a)
        .setProfile(new OsmAreas())
        .addOsmSource("osm", Path.of(a.getString("osm", "OpenStreetMap extract", "../data/osm/finland-latest.osm.pbf")))
        .overwriteOutput(Path.of(a.getString("output", "output file", "../out/osm-areas.pmtiles")))
        .run();
  }

  static String areaClass(SourceFeature f) {
    boolean hard = HARD.contains(f.getString("surface", ""));
    if (f.hasTag("landuse", "residential", "farmyard", "industrial", "allotments", "cemetery", "garages")
        || f.hasTag("amenity", "grave_yard")) return "yard";
    if (f.hasTag("amenity", "parking") && !f.hasTag("parking", "underground", "multi-storey", "rooftop")
        || f.hasTag("place", "square") || f.hasTag("amenity", "marketplace")
        || f.hasTag("highway", "pedestrian", "footway", "service") && f.hasTag("area", "yes")
        || f.hasTag("leisure", "pitch") && hard) return "paved";
    if (f.hasTag("landuse", "orchard", "plant_nursery")) return "orchard";
    if (f.hasTag("landuse", "grass", "village_green") || f.hasTag("leisure", "pitch", "garden")
        || f.hasTag("golf", "fairway", "green", "tee")) return "grass";
    return null;
  }

  @Override
  public void processFeature(SourceFeature f, FeatureCollector fc) {
    if (f.canBePolygon()) {
      String areaClass = areaClass(f);
      if (areaClass != null) {
        fc.polygon("area").setMinZoom(areaClass.equals("yard") ? 10 : 13).setMinPixelSize(1).setBufferPixels(4)
            .setAttr("class", areaClass);
      }
    }
    if (f.canBeLine()) {
      String barrier = switch (f.getString("barrier", "")) {
        case "fence" -> "fence";
        case "wall", "retaining_wall", "city_wall" -> "wall";
        case "hedge" -> "hedge";
        default -> null;
      };
      if (barrier != null) fc.line("barrier").setMinZoom(14).setMinPixelSize(0).setBufferPixels(8).setAttr("class", barrier);
    }
  }

  @Override
  public List<VectorTile.Feature> postProcessLayerFeatures(String layer, int zoom, List<VectorTile.Feature> items) {
    return layer.equals("barrier") ? FeatureMerge.mergeLineStrings(items, 0, 0.06, 8) : FeatureMerge.mergeMultiPolygon(items);
  }

  @Override public String name() { return "OSM areas"; }
  @Override public String description() { return "Yards, paved areas, lawns and fences from OpenStreetMap"; }
  @Override public String attribution() {
    return "<a href=\"https://www.openstreetmap.org/copyright\">&copy; OpenStreetMap</a>";
  }
}
