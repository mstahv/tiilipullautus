package mmlproxy;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PureLogicTest {

    static final String UP = "https://avoin-karttakuva.maanmittauslaitos.fi";
    static final String KEY = "11111111-2222-3333-4444-555555555555";

    @Test
    void rewritesUrlsAndRemovesKey() {
        Rewriter r = new Rewriter(UP, KEY);
        String style = """
                {"glyphs":"%s/vectortiles/glyphs/{fontstack}/{range}.pbf?api-key=%s",
                 "url":"%s/vectortiles/tilejson/x/tilejson.json?api-key=%s&TileMatrixSet=WGS84",
                 "tiles":["%s/a/{z}/{y}/{x}.pbf?foo=1&api-key=%s"],
                 "other":"%s/b?foo=1&api-key=%s&bar=2"}
                """.formatted(UP, KEY, UP, KEY, UP, KEY, UP, KEY);
        String cached = r.toCached(style);
        assertFalse(cached.contains(KEY));
        String client = Rewriter.toClient(cached, "https://mml.example.org/");
        assertTrue(client.contains("\"https://mml.example.org/vectortiles/glyphs/{fontstack}/{range}.pbf\""), client);
        assertTrue(client.contains("\"https://mml.example.org/vectortiles/tilejson/x/tilejson.json?TileMatrixSet=WGS84\""), client);
        assertTrue(client.contains("\"https://mml.example.org/a/{z}/{y}/{x}.pbf?foo=1\""), client);
        assertTrue(client.contains("\"https://mml.example.org/b?foo=1&bar=2\""), client);
        assertFalse(client.contains(UP));
    }

    @Test
    void refusesToCacheLeakedKey() {
        Rewriter r = new Rewriter(UP, KEY);
        assertThrows(IllegalStateException.class, () -> r.toCached("{\"k\":\"" + KEY + "\"}"));
    }

    @Test
    void openPolicyAllowsEverything() {
        AccessPolicy p = new AccessPolicy(List.of(), List.of(), false);
        assertFalse(p.isRestricted());
        assertEquals("*", p.check(null, null, "203.0.113.5"));
    }

    @Test
    void originAndRefererRestriction() {
        AccessPolicy p = new AccessPolicy(List.of("http://localhost:*", "https://map.example.org"), List.of(), false);
        assertEquals("http://localhost:8080", p.check("http://localhost:8080", null, "203.0.113.5"));
        assertEquals("https://map.example.org", p.check(null, "https://map.example.org/t/?x=1", "203.0.113.5"));
        assertNull(p.check("https://evil.example", null, "203.0.113.5"));
        assertNull(p.check("http://localhost.evil.example", null, "203.0.113.5"));
        assertNull(p.check("https://map.example.org.evil.example", null, null));
        assertNull(p.check(null, null, "203.0.113.5"), "denied by default without an origin");
        assertEquals("*", new AccessPolicy(List.of("https://a.example"), List.of(), true).check(null, null, null));
    }

    @Test
    void ipRestriction() {
        AccessPolicy p = new AccessPolicy(List.of(), List.of("192.0.2.0/24", "2001:db8::/32", "198.51.100.7"), false);
        assertEquals("*", p.check(null, null, "192.0.2.77"));
        assertEquals("*", p.check(null, null, "::ffff:192.0.2.1"));
        assertEquals("*", p.check(null, null, "2001:db8:1::5"));
        assertEquals("*", p.check(null, null, "198.51.100.7"));
        assertNull(p.check(null, null, "198.51.100.8"));
        assertNull(p.check(null, null, "192.0.3.1"));
        assertNull(p.check(null, null, "not-an-ip"));
    }

    @Test
    void queryNormalisation() {
        assertEquals("", MmlProxyResource.queryWithoutKey(null));
        assertEquals("", MmlProxyResource.queryWithoutKey("api-key=abc"));
        assertEquals("TileMatrixSet=WGS84&a=1", MmlProxyResource.queryWithoutKey("a=1&api-key=abc&TileMatrixSet=WGS84"));
    }

    @Test
    void originMasking() {
        assertEquals("m.e.o", TrafficStats.mask("https://map.example.org"));
        assertEquals("m.e.c", TrafficStats.mask("https://maps.example.com:8443"));
        assertEquals("l", TrafficStats.mask("http://localhost:5173"));
        assertEquals("1.0.0.1", TrafficStats.mask("http://127.0.0.1:8080"));
        assertEquals(TrafficStats.NO_ORIGIN, TrafficStats.mask(TrafficStats.NO_ORIGIN));
    }

    @Test
    void gzipRoundTrip() {
        byte[] data = "tile".repeat(1000).getBytes();
        byte[] gz = MmlProxyResource.gzip(data);
        assertTrue(gz.length < data.length);
        assertEquals(new String(data), new String(MmlProxyResource.gunzip(gz)));
    }
}
