package mmlproxy;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Decides whether a request may use the proxy and which CORS origin the response gets.
 * Without restrictions everything is allowed and CORS is {@code *}.
 */
public final class AccessPolicy {

    private final List<Pattern> origins;
    private final List<Cidr> ips;
    private final boolean allowWithoutOrigin;

    public AccessPolicy(List<String> allowedOrigins, List<String> allowedIps, boolean allowWithoutOrigin) {
        this.origins = allowedOrigins.stream().map(String::trim).filter(s -> !s.isEmpty())
                .map(AccessPolicy::globToPattern).toList();
        this.ips = allowedIps.stream().map(String::trim).filter(s -> !s.isEmpty()).map(Cidr::parse).toList();
        this.allowWithoutOrigin = allowWithoutOrigin;
    }

    public boolean isRestricted() {
        return !origins.isEmpty() || !ips.isEmpty();
    }

    /** @return value of Access-Control-Allow-Origin, or null if the request is not allowed */
    public String check(String origin, String referer, String remoteIp) {
        if (!isRestricted()) {
            return "*";
        }
        String requestOrigin = origin != null && !origin.isBlank() ? origin : originOf(referer);
        if (requestOrigin != null && origins.stream().anyMatch(p -> p.matcher(requestOrigin).matches())) {
            return requestOrigin;
        }
        if (remoteIp != null && ips.stream().anyMatch(c -> c.contains(remoteIp))) {
            return requestOrigin != null ? requestOrigin : "*";
        }
        if (requestOrigin == null && allowWithoutOrigin) {
            return "*";
        }
        return null;
    }

    static String originOf(String referer) {
        if (referer == null || referer.isBlank()) {
            return null;
        }
        try {
            URI u = URI.create(referer);
            if (u.getScheme() == null || u.getHost() == null) {
                return null;
            }
            return u.getScheme() + "://" + u.getHost() + (u.getPort() >= 0 ? ":" + u.getPort() : "");
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    static Pattern globToPattern(String glob) {
        StringBuilder re = new StringBuilder();
        for (String part : glob.split("\\*", -1)) {
            if (!re.isEmpty()) {
                re.append("[^/]*");
            }
            re.append(Pattern.quote(part));
        }
        return Pattern.compile(re.toString(), Pattern.CASE_INSENSITIVE);
    }

    record Cidr(byte[] network, int prefix) {
        static Cidr parse(String s) {
            String[] parts = s.split("/", 2);
            byte[] addr = address(parts[0]);
            int prefix = parts.length > 1 ? Integer.parseInt(parts[1]) : addr.length * 8;
            return new Cidr(addr, prefix);
        }

        boolean contains(String ip) {
            byte[] a;
            try {
                a = address(ip);
            } catch (IllegalArgumentException e) {
                return false;
            }
            if (a.length != network.length) {
                return false;
            }
            int full = prefix / 8, rest = prefix % 8;
            for (int i = 0; i < full; i++) {
                if (a[i] != network[i]) {
                    return false;
                }
            }
            if (rest == 0) {
                return true;
            }
            int mask = 0xff << (8 - rest) & 0xff;
            return (a[full] & mask) == (network[full] & mask);
        }

        private static byte[] address(String literal) {
            String s = literal.trim();
            if (s.startsWith("[") && s.endsWith("]")) {
                s = s.substring(1, s.length() - 1);
            }
            // only IP literals, no name service lookups
            if (!s.matches("[0-9a-fA-F:.%]+")) {
                throw new IllegalArgumentException("not an IP address: " + literal);
            }
            try {
                byte[] b = InetAddress.getByName(s).getAddress();
                // IPv4-mapped IPv6 (::ffff:a.b.c.d) -> IPv4
                if (b.length == 16 && isV4Mapped(b)) {
                    return new byte[]{b[12], b[13], b[14], b[15]};
                }
                return b;
            } catch (UnknownHostException e) {
                throw new IllegalArgumentException("not an IP address: " + literal, e);
            }
        }

        private static boolean isV4Mapped(byte[] b) {
            for (int i = 0; i < 10; i++) {
                if (b[i] != 0) {
                    return false;
                }
            }
            return (b[10] & 0xff) == 0xff && (b[11] & 0xff) == 0xff;
        }
    }
}
