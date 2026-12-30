///usr/bin/env jbang "$0" "$@" ; exit $?
//JAVA 25+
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
import java.util.regex.Pattern;

/**
 * Buildings from OpenStreetMap (Geofabrik: finland-latest.osm.pbf) for the orienteering map. Layer {@code building},
 * zooms 12-14. At zoom 14 the height in metres for the 3D map: {@code h} from the tags height or building:levels,
 * otherwise {@code est} estimated from the type of the building. A file of its own, so that it is not loaded when the
 * buildings are shown from the tiles of the National Land Survey.
 *
 * <pre>
 * jbang OsmBuildings.java [--osm=../data/osm/finland-latest.osm.pbf] [--output=../out/osm-buildings.pmtiles]
 * </pre>
 */
public class OsmBuildings implements Profile {

  public static void main(String[] args) throws Exception {
    var a = Arguments.fromArgsOrConfigFile(args)
        .orElse(Arguments.of("minzoom", "12", "maxzoom", "14", "force", "true", "tmpdir", "data/tmp-osm-buildings",
            "nodemap_type", "sparsearray", "nodemap_storage", "direct"));
    Planetiler.create(a)
        .setProfile(new OsmBuildings())
        .addOsmSource("osm", Path.of(a.getString("osm", "OpenStreetMap extract", "../data/osm/finland-latest.osm.pbf")))
        .overwriteOutput(Path.of(a.getString("output", "output file", "../out/osm-buildings.pmtiles")))
        .run();
  }

  @Override
  public void processFeature(SourceFeature f, FeatureCollector fc) {
    if (!f.canBePolygon() || !f.hasTag("building") || f.hasTag("building", "no")
        || f.hasTag("location", "underground")) return;
    fc.polygon("building").setMinZoom(12).setMinPixelSize(1).setBufferPixels(4)
        .setAttrWithMinzoom("h", height(f), 14)
        .setAttrWithMinzoom("est", height(f) == null ? estimate(f.getString("building")) : null, 14);
  }

  private static final Pattern NUMBER = Pattern.compile("\\s*(\\d+(?:[.,]\\d+)?)\\s*(?:m|metriä)?\\s*");

  /** Height in metres or null: height, otherwise the number of floors (3.1 m each, and a roof). */
  static Integer height(SourceFeature f) {
    Double h = number(f.getString("height"));
    if (h == null) h = number(f.getString("building:height"));
    if (h == null) {
      Double levels = number(f.getString("building:levels"));
      if (levels == null || levels > 40) return null;
      Double attic = number(f.getString("roof:levels"));
      h = (levels + (attic == null ? 0 : Math.min(attic, 3))) * 3.1 + 1;
    }
    return h < 1 || h > 350 ? null : (int) Math.round(h);
  }

  private static Double number(String s) {
    var m = s == null ? null : NUMBER.matcher(s);
    return m == null || !m.matches() ? null : Double.valueOf(m.group(1).replace(',', '.'));
  }

  /** Typical height in metres; null = an ordinary house or unknown. */
  static Integer estimate(String type) {
    return switch (type) {
      case "garage", "garages", "shed", "carport", "hut", "cabin", "roof", "sauna", "greenhouse", "kiosk", "boathouse" -> 3;
      case "apartments", "office", "hotel", "hospital", "university", "dormitory" -> 11;
      case "industrial", "warehouse", "retail", "supermarket", "school", "commercial", "public", "civic", "sports_hall" -> 8;
      case "church", "cathedral" -> 15;
      default -> null;
    };
  }

  /** Buildings of the same height in a tile as one feature (a smaller file). */
  @Override
  public List<VectorTile.Feature> postProcessLayerFeatures(String layer, int zoom, List<VectorTile.Feature> items) {
    return FeatureMerge.mergeMultiPolygon(items);
  }

  @Override public String name() { return "OSM buildings"; }
  @Override public String description() { return "Buildings from OpenStreetMap for an orienteering map"; }
  @Override public String attribution() {
    return "<a href=\"https://www.openstreetmap.org/copyright\">&copy; OpenStreetMap</a>";
  }
}
