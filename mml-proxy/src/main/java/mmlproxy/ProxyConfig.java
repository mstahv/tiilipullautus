package mmlproxy;

import io.quarkus.runtime.configuration.MemorySize;
import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;

import java.time.Duration;
import java.util.List;
import java.util.Optional;

@ConfigMapping(prefix = "mml")
public interface ProxyConfig {

    /** API key of the National Land Survey (MML), added to every request sent to it. */
    String apiKey();

    String upstream();

    /** Beginnings of the paths that are proxied (e.g. vectortiles/). */
    List<String> allowedPaths();

    /** Public base address for rewriting; if empty, taken from the request. */
    Optional<String> publicUrl();

    Cache cache();

    @WithDefault("8")
    int upstreamConcurrency();

    /** Allowed origins (Origin or Referer); empty = all. */
    Optional<List<String>> allowedOrigins();

    /** IP addresses or CIDR networks that are always allowed. */
    Optional<List<String>> allowedIps();

    @WithDefault("false")
    boolean allowWithoutOrigin();

    /** How often a traffic summary is logged, e.g. 2m. */
    @WithDefault("2m")
    String statsInterval();

    /** File of the all-time traffic statistics (survives new versions). */
    String statsFile();

    interface Cache {
        String dir();

        MemorySize maxSize();

        Duration tileTtl();

        Duration metadataTtl();
    }
}
