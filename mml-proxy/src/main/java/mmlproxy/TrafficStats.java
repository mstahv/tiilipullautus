package mmlproxy;

import io.quarkus.logging.Log;
import io.quarkus.runtime.ShutdownEvent;
import io.quarkus.scheduler.Scheduled;
import jakarta.annotation.PostConstruct;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.LongAdder;
import java.util.stream.Collectors;

/**
 * Light traffic statistics: requests by origin (Origin or the origin of Referer).
 * Logs a summary of the last interval (2 min by default) and of all time if there was traffic
 * during the interval. The all-time numbers are saved to a file (without IP addresses), so they
 * survive restarts and new versions.
 */
@ApplicationScoped
public class TrafficStats {

    public enum Outcome { HIT, MISS, STALE, ERROR, DENIED }

    static final String NO_ORIGIN = "(no origin)";
    private static final int LOG_ROWS = 10;
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
            .withZone(ZoneId.systemDefault());

    static final class Counters {
        final LongAdder requests = new LongAdder();
        final LongAdder hits = new LongAdder();
        final LongAdder misses = new LongAdder();
        final LongAdder errors = new LongAdder();
        final LongAdder denied = new LongAdder();
        final LongAdder bytes = new LongAdder();
        /** Only for the interval, so that memory use stays bounded. */
        final Set<String> ips = ConcurrentHashMap.newKeySet();
    }

    @Inject
    ProxyConfig config;

    private volatile Map<String, Counters> interval = new ConcurrentHashMap<>();
    private final Map<String, Counters> total = new ConcurrentHashMap<>();
    private volatile Instant since = Instant.now();
    private Path file;

    @PostConstruct
    void init() {
        file = Path.of(config.statsFile()).toAbsolutePath();
        load();
    }

    public void record(String origin, String ip, Outcome outcome, long bytes) {
        String key = origin == null || origin.isBlank() ? NO_ORIGIN : origin;
        Counters i = interval.computeIfAbsent(key, k -> new Counters());
        add(i, outcome, bytes);
        if (ip != null) {
            i.ips.add(ip);
        }
        add(total.computeIfAbsent(key, k -> new Counters()), outcome, bytes);
    }

    private static void add(Counters c, Outcome outcome, long bytes) {
        c.requests.increment();
        c.bytes.add(bytes);
        switch (outcome) {
            case HIT, STALE -> c.hits.increment();
            case MISS -> c.misses.increment();
            case ERROR -> c.errors.increment();
            case DENIED -> c.denied.increment();
        }
    }

    @Scheduled(every = "${mml.stats-interval:2m}", delayed = "${mml.stats-interval:2m}")
    void logSummary() {
        Map<String, Counters> done = interval;
        interval = new ConcurrentHashMap<>();
        if (done.isEmpty()) {
            return;
        }
        long ips = done.values().stream().flatMap(c -> c.ips.stream()).distinct().count();
        String sb = "traffic, last %s: %s, %d IP addresses".formatted(config.statsInterval(), sums(done), ips)
                + rows(done, LOG_ROWS, true)
                + "\ntraffic, all time since %s: %s".formatted(DATE.format(since), sums(total))
                + rows(total, LOG_ROWS, false);
        Log.info(sb);
        save();
    }

    /**
     * All time, for the public status page. Origins are shortened (https://map.example.org -> m.e.o)
     * so that the page does not reveal the users; the log has them in full.
     */
    public String totals(int limit) {
        if (total.isEmpty()) {
            return "  (no traffic yet)";
        }
        Map<String, Counters> masked = new ConcurrentHashMap<>();
        total.forEach((origin, c) -> {
            Counters m = masked.computeIfAbsent(mask(origin), k -> new Counters());
            m.requests.add(c.requests.sum());
            m.hits.add(c.hits.sum());
            m.misses.add(c.misses.sum());
            m.errors.add(c.errors.sum());
            m.denied.add(c.denied.sum());
            m.bytes.add(c.bytes.sum());
        });
        return "  since %s: %s".formatted(DATE.format(since), sums(masked)) + rows(masked, limit, false);
    }

    /** "https://map.example.org:8443" -> "m.e.o": first letters of the parts of the host name, no scheme or port. */
    static String mask(String origin) {
        if (NO_ORIGIN.equals(origin)) {
            return origin;
        }
        String host = origin.replaceFirst("^[a-zA-Z][a-zA-Z0-9+.-]*://", "").replaceFirst("[:/].*$", "");
        if (host.isEmpty()) {
            return "?";
        }
        return java.util.Arrays.stream(host.split("\\."))
                .filter(p -> !p.isEmpty())
                .map(p -> p.substring(0, 1).toLowerCase())
                .collect(Collectors.joining("."));
    }

    void onShutdown(@Observes ShutdownEvent ev) {
        save();
    }

    private static String sums(Map<String, Counters> m) {
        long requests = m.values().stream().mapToLong(c -> c.requests.sum()).sum();
        long bytes = m.values().stream().mapToLong(c -> c.bytes.sum()).sum();
        return "%d requests, %s".formatted(requests, human(bytes));
    }

    private static String rows(Map<String, Counters> m, int limit, boolean withIps) {
        List<Map.Entry<String, Counters>> sorted = m.entrySet().stream()
                .sorted(Comparator.comparingLong((Map.Entry<String, Counters> e) -> e.getValue().requests.sum()).reversed())
                .toList();
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, Counters> e : sorted.subList(0, Math.min(limit, sorted.size()))) {
            Counters c = e.getValue();
            sb.append("\n  %-40s %8d requests %10s".formatted(e.getKey(), c.requests.sum(), human(c.bytes.sum())));
            if (withIps) {
                sb.append("  IP %4d".formatted(c.ips.size()));
            }
            sb.append("  hits %d, upstream %d, errors %d, denied %d".formatted(
                    c.hits.sum(), c.misses.sum(), c.errors.sum(), c.denied.sum()));
        }
        if (sorted.size() > limit) {
            sb.append("\n  ... and %d other origins".formatted(sorted.size() - limit));
        }
        return sb.toString();
    }

    /** File format: "# since <ISO time>", then on each line an origin and its numbers separated by tabs. */
    synchronized void save() {
        if (total.isEmpty()) {
            return;
        }
        List<String> lines = new ArrayList<>();
        lines.add("# since " + since);
        lines.add("# origin\trequests\thits\tmisses\terrors\tdenied\tbytes");
        total.forEach((origin, c) -> lines.add(String.join("\t", origin.replace('\t', ' '),
                Long.toString(c.requests.sum()), Long.toString(c.hits.sum()), Long.toString(c.misses.sum()),
                Long.toString(c.errors.sum()), Long.toString(c.denied.sum()), Long.toString(c.bytes.sum()))));
        try {
            Files.createDirectories(file.getParent());
            Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
            Files.write(tmp, lines, StandardCharsets.UTF_8);
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            Log.warnf("saving the traffic statistics failed: %s (%s)", file, e.toString());
        }
    }

    private void load() {
        if (!Files.exists(file)) {
            return;
        }
        try {
            for (String line : Files.readAllLines(file, StandardCharsets.UTF_8)) {
                if (line.startsWith("# since ")) {
                    since = Instant.parse(line.substring(8).trim());
                    continue;
                }
                if (line.startsWith("#") || line.isBlank()) {
                    continue;
                }
                String[] f = line.split("\t");
                if (f.length < 7) {
                    continue;
                }
                Counters c = total.computeIfAbsent(f[0], k -> new Counters());
                c.requests.add(Long.parseLong(f[1]));
                c.hits.add(Long.parseLong(f[2]));
                c.misses.add(Long.parseLong(f[3]));
                c.errors.add(Long.parseLong(f[4]));
                c.denied.add(Long.parseLong(f[5]));
                c.bytes.add(Long.parseLong(f[6]));
            }
            Log.infof("traffic statistics loaded: %s, %d origins, since %s", file, total.size(), DATE.format(since));
        } catch (IOException | RuntimeException e) {
            Log.warnf("cannot read the traffic statistics, starting from zero: %s (%s)", file, e.toString());
            total.clear();
            since = Instant.now();
        }
    }

    static String human(long bytes) {
        if (bytes < 1024) {
            return bytes + " B";
        }
        if (bytes < 1024 * 1024) {
            return "%.1f kB".formatted(bytes / 1024.0);
        }
        if (bytes < 1024L * 1024 * 1024) {
            return "%.1f MB".formatted(bytes / (1024.0 * 1024));
        }
        return "%.2f GB".formatted(bytes / (1024.0 * 1024 * 1024));
    }
}
