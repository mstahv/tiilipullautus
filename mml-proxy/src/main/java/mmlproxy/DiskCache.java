package mmlproxy;

import io.quarkus.logging.Log;
import io.quarkus.runtime.Startup;
import io.quarkus.scheduler.Scheduled;
import jakarta.annotation.PostConstruct;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Stream;

/**
 * Disk cache. Each entry is one gzipped file whose modification time is the time it was fetched.
 * The times of last use are kept in memory (at first the modification time), and when the size
 * exceeds the limit, the least recently used entries are deleted.
 */
@Startup
@ApplicationScoped
public class DiskCache {

    public record Hit(byte[] gzipped, Instant fetched) {
        boolean isFresh(Duration ttl) {
            return fetched.plus(ttl).isAfter(Instant.now());
        }
    }

    private record Meta(long size, long lastAccess) {
    }

    @Inject
    ProxyConfig config;

    private Path root;
    private final Map<String, Meta> index = new ConcurrentHashMap<>();
    private final AtomicLong totalSize = new AtomicLong();

    @PostConstruct
    void init() {
        root = Path.of(config.cache().dir()).toAbsolutePath();
        try {
            Files.createDirectories(root);
            try (Stream<Path> files = Files.walk(root)) {
                files.filter(p -> p.toString().endsWith(".gz")).forEach(p -> {
                    try {
                        BasicFileAttributes a = Files.readAttributes(p, BasicFileAttributes.class);
                        String hash = p.getFileName().toString().replace(".gz", "");
                        index.put(hash, new Meta(a.size(), a.lastModifiedTime().toMillis()));
                        totalSize.addAndGet(a.size());
                    } catch (IOException e) {
                        Log.warnf("cannot read cache file: %s", p);
                    }
                });
            }
            // unfinished writes of the previous run
            try (Stream<Path> files = Files.walk(root)) {
                files.filter(p -> p.toString().endsWith(".tmp")).forEach(p -> p.toFile().delete());
            }
        } catch (IOException e) {
            throw new UncheckedIOException("cannot use cache directory: " + root, e);
        }
        Log.infof("cache %s: %d entries, %d MB (limit %d MB)", root, index.size(),
                totalSize.get() >> 20, config.cache().maxSize().asLongValue() >> 20);
    }

    public Hit get(String key) {
        String hash = hash(key);
        Path p = path(hash);
        try {
            byte[] data = Files.readAllBytes(p);
            Instant fetched = Files.getLastModifiedTime(p).toInstant();
            index.computeIfPresent(hash, (h, m) -> new Meta(m.size(), System.currentTimeMillis()));
            return new Hit(data, fetched);
        } catch (NoSuchFileException e) {
            Meta removed = index.remove(hash);
            if (removed != null) {
                totalSize.addAndGet(-removed.size());
            }
            return null;
        } catch (IOException e) {
            Log.warnf(e, "reading the cache failed: %s", key);
            return null;
        }
    }

    public void put(String key, byte[] gzipped) {
        String hash = hash(key);
        Path p = path(hash);
        try {
            Files.createDirectories(p.getParent());
            Path tmp = Files.createTempFile(p.getParent(), hash, ".tmp");
            Files.write(tmp, gzipped);
            try {
                Files.move(tmp, p, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, p, StandardCopyOption.REPLACE_EXISTING);
            }
            Meta old = index.put(hash, new Meta(gzipped.length, System.currentTimeMillis()));
            totalSize.addAndGet(gzipped.length - (old != null ? old.size() : 0));
        } catch (IOException e) {
            Log.warnf(e, "writing to the cache failed: %s", key);
        }
    }

    /** Deletes the least recently used entries until the size is 90 % of the limit. */
    @Scheduled(every = "5m", delay = 1, delayUnit = java.util.concurrent.TimeUnit.MINUTES)
    void evict() {
        long max = config.cache().maxSize().asLongValue();
        if (totalSize.get() <= max) {
            return;
        }
        long target = max * 9 / 10;
        List<Map.Entry<String, Meta>> entries = new ArrayList<>(index.entrySet());
        entries.sort(Comparator.comparingLong(e -> e.getValue().lastAccess()));
        int removed = 0;
        for (Map.Entry<String, Meta> e : entries) {
            if (totalSize.get() <= target) {
                break;
            }
            try {
                Files.deleteIfExists(path(e.getKey()));
            } catch (IOException ex) {
                Log.warnf("cannot delete cache file: %s", e.getKey());
                continue;
            }
            if (index.remove(e.getKey(), e.getValue())) {
                totalSize.addAndGet(-e.getValue().size());
            }
            removed++;
        }
        Log.infof("deleted %d entries from the cache, size now %d MB", removed, totalSize.get() >> 20);
    }

    public long size() {
        return totalSize.get();
    }

    public int count() {
        return index.size();
    }

    private Path path(String hash) {
        return root.resolve(hash.substring(0, 2)).resolve(hash.substring(2, 4)).resolve(hash + ".gz");
    }

    static String hash(String key) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(key.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
