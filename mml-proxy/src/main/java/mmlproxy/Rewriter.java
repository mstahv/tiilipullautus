package mmlproxy;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Rewrites the addresses in the styles and TileJSONs of MML to point to the proxy and removes the
 * API key from them. The cached form has a placeholder as the base address, because the public
 * address may vary by request (localhost / production).
 */
public final class Rewriter {

    public static final String BASE_PLACEHOLDER = "{{MML_PROXY_BASE}}";

    private final String upstream;
    private final Pattern keyParam;
    private final String apiKey;

    public Rewriter(String upstream, String apiKey) {
        this.upstream = stripSlash(upstream);
        this.apiKey = apiKey;
        this.keyParam = Pattern.compile("([?&])api-key=" + Pattern.quote(apiKey) + "(&?)");
    }

    /** Response of MML -> the cached form (no key, a placeholder as the base address). */
    public String toCached(String upstreamBody) {
        String s = upstreamBody.replace(upstream, BASE_PLACEHOLDER);
        Matcher m = keyParam.matcher(s);
        StringBuilder out = new StringBuilder(s.length());
        while (m.find()) {
            // "?api-key=K&x" -> "?x", "?api-key=K" -> "", "&api-key=K&x" -> "&x", "&api-key=K" -> ""
            String replacement = m.group(2).isEmpty() ? "" : m.group(1);
            m.appendReplacement(out, Matcher.quoteReplacement(replacement));
        }
        m.appendTail(out);
        String result = out.toString();
        if (!apiKey.isEmpty() && result.contains(apiKey)) {
            throw new IllegalStateException("the API key was left in the response");
        }
        return result;
    }

    /** The cached form -> the response to the client. */
    public static String toClient(String cached, String publicBase) {
        return cached.replace(BASE_PLACEHOLDER, stripSlash(publicBase));
    }

    static String stripSlash(String s) {
        return s.endsWith("/") ? s.substring(0, s.length() - 1) : s;
    }
}
