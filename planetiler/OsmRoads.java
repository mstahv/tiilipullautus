///usr/bin/env jbang "$0" "$@" ; exit $?
//JAVA 21+
//DEPS com.onthegomap.planetiler:planetiler-core:0.11.2
//JAVA_OPTIONS -Xmx1500m

import com.onthegomap.planetiler.FeatureCollector;
import com.onthegomap.planetiler.FeatureMerge;
import com.onthegomap.planetiler.Planetiler;
import com.onthegomap.planetiler.Profile;
import com.onthegomap.planetiler.VectorTile;
import com.onthegomap.planetiler.config.Arguments;
import com.onthegomap.planetiler.reader.SourceFeature;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Roads and paths from OpenStreetMap (Geofabrik: finland-latest.osm.pbf) for the orienteering map. They are classified
 * by the symbols of ISOM 2017 here, which keeps the map style simple.
 *
 * <p>Layer {@code road}, field {@code class}:
 * <ul>
 * <li>major: motorways, trunk and primary roads; secondary: secondary roads; minor: tertiary roads and streets
 * <li>drive: driveways, forest roads and other small roads, paved or gravelled cycleways
 * <li>track: vehicle tracks (track with grade3-5 or no information on the surface)
 * <li>path; small_path (trail_visibility=intermediate); faint (bad, horrible, no)
 * </ul>
 * tunnel=1 for tunnels. Sidewalks, crossings, squares and winter roads are left out.
 *
 * <pre>
 * jbang OsmRoads.java [--osm=../data/osm/finland-latest.osm.pbf] [--output=../out/osm-roads.pmtiles]
 * </pre>
 */
public class OsmRoads implements Profile {

  static final Set<String> HARD = Set.of("paved", "asphalt", "concrete", "concrete:plates", "concrete:lanes",
      "paving_stones", "sett", "cobblestone", "compacted", "fine_gravel", "gravel", "chipseal", "metal");
  static final Set<String> FAINT = Set.of("bad", "horrible", "no");
  static final Map<String, Integer> ZOOM = Map.of("major", 5, "secondary", 8, "minor", 10, "drive", 12, "track", 12,
      "path", 12, "small_path", 13, "faint", 13);

  public static void main(String[] args) throws Exception {
    var a = Arguments.fromArgsOrConfigFile(args)
        .orElse(Arguments.of("maxzoom", "14", "force", "true", "tmpdir", "data/tmp-osm-roads",
            "nodemap_type", "sparsearray", "nodemap_storage", "mmap"));
    Planetiler.create(a)
        .setProfile(new OsmRoads())
        .addOsmSource("osm", Path.of(a.getString("osm", "OpenStreetMap extract", "../data/osm/finland-latest.osm.pbf")))
        .overwriteOutput(Path.of(a.getString("output", "output file", "../out/osm-roads.pmtiles")))
        .run();
  }

  /** ISOM class from the OSM tags, null = not on the map. */
  static String roadClass(SourceFeature f) {
    String h = f.getString("highway");
    if (h == null || f.hasTag("area", "yes") || f.hasTag("winter_road", "yes") || f.hasTag("ice_road", "yes")) return null;
    String surface = f.getString("surface", "");
    boolean hard = HARD.contains(surface);
    return switch (h) {
      case "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link" -> "major";
      case "secondary", "secondary_link" -> "secondary";
      case "tertiary", "tertiary_link", "unclassified", "residential", "living_street", "road", "busway" -> "minor";
      case "service", "pedestrian", "cycleway" -> "drive";
      case "track" -> switch (f.getString("tracktype", "")) {
        case "grade1", "grade2" -> "drive";
        case "grade3", "grade4", "grade5" -> "track";
        default -> hard ? "drive" : "track";
      };
      case "path", "footway", "bridleway", "steps" -> {
        if (f.hasTag("footway", "sidewalk", "crossing", "traffic_island")
            || f.hasTag("path", "sidewalk", "crossing")) yield null;
        String visibility = f.getString("trail_visibility", "");
        if (FAINT.contains(visibility)) yield "faint";
        if (visibility.equals("intermediate")) yield "small_path";
        boolean paved = hard || f.hasTag("bicycle", "designated") && f.hasTag("foot", "designated");
        yield paved && !h.equals("steps") ? "drive" : "path";
      }
      default -> null;
    };
  }

  @Override
  public void processFeature(SourceFeature f, FeatureCollector fc) {
    if (!f.canBeLine()) return;
    String roadClass = roadClass(f);
    if (roadClass == null) return;
    fc.line("road")
        .setMinZoom(ZOOM.get(roadClass))
        .setMinPixelSize(0)
        .setBufferPixels(8)
        .setAttr("class", roadClass)
        .setAttr("tunnel", f.hasTag("tunnel", "yes") ? 1 : null);
  }

  /** Joins similar pieces: a smaller file, and dashes continue across junctions. */
  @Override
  public List<VectorTile.Feature> postProcessLayerFeatures(String layer, int zoom, List<VectorTile.Feature> items) {
    return FeatureMerge.mergeLineStrings(items, zoom < 12 ? 1 : 0, zoom < 14 ? 0.25 : 0.06, 8);
  }

  @Override public String name() { return "OSM roads"; }
  @Override public String description() { return "Roads and paths from OpenStreetMap for an orienteering map"; }
  @Override public String attribution() {
    return "<a href=\"https://www.openstreetmap.org/copyright\">&copy; OpenStreetMap</a>";
  }
}
