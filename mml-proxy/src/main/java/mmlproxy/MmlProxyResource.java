package mmlproxy;

import io.quarkus.logging.Log;
import io.smallrye.common.annotation.RunOnVirtualThread;
import io.vertx.core.http.HttpServerRequest;
import jakarta.annotation.PostConstruct;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.OPTIONS;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Collectors;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

@Path("/")
public class MmlProxyResource {

    private static final String ATTRIBUTION = "Maanmittauslaitos (CC BY 4.0)";

    @Inject
    ProxyConfig config;

    @Inject
    DiskCache cache;

    @Inject
    TrafficStats traffic;

    private AccessPolicy policy;
    private Rewriter rewriter;
    private Semaphore upstreamPermits;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();
    private final Map<String, CompletableFuture<Fetched>> inFlight = new ConcurrentHashMap<>();

    private final AtomicLong hits = new AtomicLong();
    private final AtomicLong misses = new AtomicLong();
    private final AtomicLong stale = new AtomicLong();
    private final AtomicLong denied = new AtomicLong();
    private final AtomicLong upstreamErrors = new AtomicLong();

    /** Response of MML: status and, if successful, the gzipped content in its cached form. */
    record Fetched(int status, byte[] gzipped) {
    }

    @PostConstruct
    void init() {
        policy = new AccessPolicy(config.allowedOrigins().orElse(List.of()),
                config.allowedIps().orElse(List.of()), config.allowWithoutOrigin());
        rewriter = new Rewriter(config.upstream(), config.apiKey());
        upstreamPermits = new Semaphore(config.upstreamConcurrency());
        if (config.apiKey().isBlank()) {
            Log.error("MML_API_KEY is missing: the proxy answers 503");
        }
    }

    /** Status and help page; also usable as a health check. */
    @GET
    @Produces("text/plain; charset=utf-8")
    public String index(@Context UriInfo uri) {
        String base = publicBase(uri);
        return """
                Caching proxy for the open vector tile service of the National Land Survey of Finland.
                Data: %s

                Style:    %s/vectortiles/stylejson/v20/backgroundmap.json?TileMatrixSet=WGS84_Pseudo-Mercator
                TileJSON: %s/vectortiles/tilejson/taustakartta/1.0.0/taustakartta/default/v20/WGS84_Pseudo-Mercator/tilejson.json

                Cache: %d entries, %d MB / %d MB
                Hits %d, fetched from upstream %d, stale %d, upstream errors %d, denied %d
                Access restricted: %s

                Traffic by origin, all time:
                %s
                """.formatted(ATTRIBUTION, base, base, cache.count(), cache.size() >> 20,
                config.cache().maxSize().asLongValue() >> 20, hits.get(), misses.get(), stale.get(),
                upstreamErrors.get(), denied.get(), policy.isRestricted() ? "yes" : "no",
                traffic.totals(20));
    }

    @OPTIONS
    @Path("{path: .+}")
    public Response preflight(@Context HttpHeaders headers, @Context HttpServerRequest request) {
        String allowOrigin = allowOrigin(headers, request);
        if (allowOrigin == null) {
            return Response.status(Response.Status.FORBIDDEN).build();
        }
        return cors(Response.noContent(), allowOrigin)
                .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
                .header("Access-Control-Allow-Headers", "*")
                .header("Access-Control-Max-Age", "86400")
                .build();
    }

    @GET
    @Path("{path: .+}")
    @RunOnVirtualThread
    public Response proxy(@Context UriInfo uri, @Context HttpHeaders headers, @Context HttpServerRequest request) {
        String origin = requestOrigin(headers);
        String ip = remoteIp(request);
        String allowOrigin = allowOrigin(headers, request);
        if (allowOrigin == null) {
            denied.incrementAndGet();
            traffic.record(origin, ip, TrafficStats.Outcome.DENIED, 0);
            return Response.status(Response.Status.FORBIDDEN).entity("Access denied\n").build();
        }
        if (config.apiKey().isBlank()) {
            return cors(Response.status(Response.Status.SERVICE_UNAVAILABLE), allowOrigin).build();
        }
        String rawPath = uri.getRequestUri().getRawPath().substring(1);
        String decoded = URLDecoder.decode(rawPath, StandardCharsets.UTF_8);
        if (decoded.contains("..") || config.allowedPaths().stream().noneMatch(rawPath::startsWith)) {
            return cors(Response.status(Response.Status.NOT_FOUND), allowOrigin).build();
        }
        String query = queryWithoutKey(uri.getRequestUri().getRawQuery());
        String key = rawPath + (query.isEmpty() ? "" : "?" + query);
        boolean text = isText(rawPath);
        Duration ttl = text ? config.cache().metadataTtl() : config.cache().tileTtl();

        DiskCache.Hit hit = cache.get(key);
        byte[] body;
        TrafficStats.Outcome outcome;
        if (hit != null && hit.isFresh(ttl)) {
            hits.incrementAndGet();
            body = hit.gzipped();
            outcome = TrafficStats.Outcome.HIT;
        } else {
            misses.incrementAndGet();
            Fetched f = fetchCoalesced(key, rawPath, query, text);
            if (f.gzipped() != null) {
                body = f.gzipped();
                outcome = TrafficStats.Outcome.MISS;
            } else if (hit != null) {
                // MML does not answer: serve the stale copy
                stale.incrementAndGet();
                body = hit.gzipped();
                outcome = TrafficStats.Outcome.STALE;
            } else {
                traffic.record(origin, ip, TrafficStats.Outcome.ERROR, 0);
                return cors(Response.status(f.status()), allowOrigin).build();
            }
        }
        traffic.record(origin, ip, outcome, body.length);

        Response.ResponseBuilder rb;
        if (text) {
            String client = Rewriter.toClient(new String(gunzip(body), StandardCharsets.UTF_8), publicBase(uri));
            rb = Response.ok(client, "application/json; charset=utf-8")
                    .header("Cache-Control", "public, max-age=3600");
        } else {
            boolean acceptsGzip = headers.getRequestHeaders().getOrDefault("Accept-Encoding", List.of()).stream()
                    .anyMatch(v -> v.toLowerCase().contains("gzip"));
            rb = acceptsGzip
                    ? Response.ok(body).header("Content-Encoding", "gzip")
                    : Response.ok(gunzip(body));
            rb.type(rawPath.endsWith(".pbf") ? "application/x-protobuf" : "application/octet-stream")
                    .header("Cache-Control", "public, max-age=86400");
        }
        return cors(rb, allowOrigin).header("Vary", "Accept-Encoding, Origin").build();
    }

    private Fetched fetchCoalesced(String key, String rawPath, String query, boolean text) {
        CompletableFuture<Fetched> mine = new CompletableFuture<>();
        CompletableFuture<Fetched> existing = inFlight.putIfAbsent(key, mine);
        if (existing != null) {
            return existing.join();
        }
        try {
            Fetched f = fetch(rawPath, query, text);
            if (f.gzipped() != null) {
                cache.put(key, f.gzipped());
            }
            mine.complete(f);
            return f;
        } catch (RuntimeException e) {
            mine.completeExceptionally(e);
            throw e;
        } finally {
            inFlight.remove(key, mine);
        }
    }

    private Fetched fetch(String rawPath, String query, boolean text) {
        String url = Rewriter.stripSlash(config.upstream()) + "/" + rawPath + "?"
                + (query.isEmpty() ? "" : query + "&") + "api-key=" + config.apiKey();
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(30))
                .header("User-Agent", "mml-proxy")
                .build();
        try {
            upstreamPermits.acquire();
            HttpResponse<byte[]> resp;
            try {
                resp = http.send(req, HttpResponse.BodyHandlers.ofByteArray());
            } finally {
                upstreamPermits.release();
            }
            if (resp.statusCode() != 200) {
                if (resp.statusCode() >= 500 || resp.statusCode() == 401 || resp.statusCode() == 403) {
                    upstreamErrors.incrementAndGet();
                    Log.warnf("MML answered %d: %s", resp.statusCode(), rawPath);
                }
                return new Fetched(resp.statusCode() == 404 ? 404 : 502, null);
            }
            byte[] body = resp.body();
            if (text) {
                body = rewriter.toCached(new String(body, StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8);
            }
            return new Fetched(200, gzip(body));
        } catch (IOException e) {
            upstreamErrors.incrementAndGet();
            Log.warnf("fetching from MML failed: %s (%s)", rawPath, e.toString());
            return new Fetched(502, null);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return new Fetched(503, null);
        }
    }

    private String allowOrigin(HttpHeaders headers, HttpServerRequest request) {
        return policy.check(headers.getHeaderString("Origin"), headers.getHeaderString("Referer"), remoteIp(request));
    }

    private static String remoteIp(HttpServerRequest request) {
        return request.remoteAddress() != null ? request.remoteAddress().hostAddress() : null;
    }

    /** Origin for the statistics: Origin, otherwise the origin of Referer. */
    private static String requestOrigin(HttpHeaders headers) {
        String origin = headers.getHeaderString("Origin");
        return origin != null && !origin.isBlank() && !"null".equals(origin)
                ? origin : AccessPolicy.originOf(headers.getHeaderString("Referer"));
    }

    private static Response.ResponseBuilder cors(Response.ResponseBuilder rb, String allowOrigin) {
        return rb.header("Access-Control-Allow-Origin", allowOrigin)
                .header("Access-Control-Expose-Headers", "Content-Length, Content-Encoding");
    }

    private String publicBase(UriInfo uri) {
        return config.publicUrl().map(Rewriter::stripSlash)
                .orElseGet(() -> Rewriter.stripSlash(uri.getBaseUri().toString()));
    }

    static boolean isText(String rawPath) {
        return rawPath.endsWith(".json");
    }

    /** Removes an api-key parameter given by the client and sorts the parameters for the cache key. */
    static String queryWithoutKey(String rawQuery) {
        if (rawQuery == null || rawQuery.isEmpty()) {
            return "";
        }
        return Arrays.stream(rawQuery.split("&"))
                .filter(p -> !p.isEmpty() && !p.startsWith("api-key=") && !p.equals("api-key"))
                .sorted()
                .collect(Collectors.joining("&"));
    }

    static byte[] gzip(byte[] data) {
        ByteArrayOutputStream bos = new ByteArrayOutputStream(data.length / 2 + 64);
        try (GZIPOutputStream gz = new GZIPOutputStream(bos)) {
            gz.write(data);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return bos.toByteArray();
    }

    static byte[] gunzip(byte[] data) {
        try (GZIPInputStream in = new GZIPInputStream(new ByteArrayInputStream(data))) {
            return in.readAllBytes();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
