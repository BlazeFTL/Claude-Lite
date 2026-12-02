package app.ftl.claudelite;

import android.content.Context;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Keeps Claude's static files (scripts, styles, fonts, images on assets-proxy.anthropic.com) on disk, so they are
 * downloaded once instead of on every launch, and drops analytics requests.
 * Everything else, including the page itself and all API calls, is left to the WebView.
 */
final class AssetCache {
    private static final String TAG = "AssetCache";
    private static final long MAX_TOTAL = 256L * 1024 * 1024;
    private static final long MAX_ENTRY = 24L * 1024 * 1024;
    private static final long DEFAULT_TTL_MS = 30L * 24 * 3600 * 1000;  //assets-proxy file names carry a content hash, so a stored file never goes stale
    private static final long MAX_TTL_MS = 180L * 24 * 3600 * 1000;
    private static final long MIN_MAX_AGE_S = 3600;  //shorter lived files are not worth keeping

    private static final String[] CACHE_HOSTS = {"assets-proxy.anthropic.com", "assets.claude.ai"};
    private static final String[] BLOCK_HOSTS = {
            "segment.com", "segment.io", "datadoghq.com", "sentry.io",
            "googletagmanager.com", "google-analytics.com", "analytics.google.com",
            "doubleclick.net", "googleadservices.com", "googlesyndication.com",
            //Claude's own tracking script, and the ad pixels it fires
            "s-cdn.anthropic.com", "facebook.net", "bat.bing.com", "alb.reddit.com", "px.ads.linkedin.com",
            "snap.licdn.com", "analytics.tiktok.com", "static.ads-twitter.com"};
    //Telemetry that Claude sends to its own origin, so a host list cannot see it. Nothing in the app waits for an answer.
    private static final String[] BLOCK_PATHS_CLAUDE = {
            "/api/v2/rum", "/api/event_logging/", "/edge-api/page-timings", "/edge-api/browser-reports"};
    private static final String[] SKIP_REQUEST_HEADERS = {
            "accept-encoding", "cookie", "range", "if-none-match", "if-modified-since", "if-range",
            "cache-control", "pragma", "host", "connection", "content-length", "x-requested-with"};
    private static final String[] KEEP_RESPONSE_HEADERS = {
            "access-control-allow-origin", "access-control-expose-headers", "timing-allow-origin",
            "cross-origin-resource-policy", "x-content-type-options"};

    private final File dir;
    private final AtomicInteger stores = new AtomicInteger();
    private final AtomicBoolean trimming = new AtomicBoolean();

    AssetCache(Context context) {
        dir = new File(context.getCacheDir(), "asset-cache");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        trimAsync();
    }

    /** Returns a response to serve, or null to let the WebView load the request itself. */
    WebResourceResponse intercept(WebResourceRequest request) {
        try {
            return handle(request);
        } catch (Exception e) {
            Log.w(TAG, "[intercept] " + request.getUrl(), e);
            return null;
        }
    }

    private WebResourceResponse handle(WebResourceRequest request) throws Exception {
        String host = request.getUrl().getHost();
        if (host == null) return null;
        String path = request.getUrl().getPath();
        if (path == null) path = "";
        if (matches(host, BLOCK_HOSTS) || blockedPath(host, path)) return blocked(path);
        if (!"GET".equals(request.getMethod()) || !"https".equals(request.getUrl().getScheme())
                || !matches(host, CACHE_HOSTS)) {
            return null;
        }
        Map<String, String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        if (request.getRequestHeaders() != null) headers.putAll(request.getRequestHeaders());
        if (headers.containsKey("Range")) return null;

        String url = request.getUrl().toString();
        String key = hash(normalize(url));
        File body = new File(dir, key + ".body");
        File meta = new File(dir, key + ".meta");

        WebResourceResponse hit = read(body, meta);
        if (hit != null) return hit;
        return download(url, headers, body, meta);
    }

    private static boolean blockedPath(String host, String path) {
        if (host.equals("claude.ai")) {
            for (String p : BLOCK_PATHS_CLAUDE) if (path.startsWith(p)) return true;
            return false;
        }
        //The analytics frame Claude embeds, and the Facebook pixel beacon
        if (host.equals("a.claude.ai")) return path.equals("/isolated-segment.html");
        return (host.equals("facebook.com") || host.equals("www.facebook.com")) && path.startsWith("/tr");
    }

    private static WebResourceResponse blocked(String path) {
        Map<String, String> none = new HashMap<>();
        if (path.endsWith(".html")) {  //an empty page, so the frame ends quietly
            return new WebResourceResponse("text/html", "utf-8", 200, "OK", none,
                    new ByteArrayInputStream("<!doctype html><title></title>".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        }
        if (path.startsWith("/api/event_logging/")) {
            return new WebResourceResponse("application/json", "utf-8", 200, "OK", none,
                    new ByteArrayInputStream("{}".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        }
        if (path.startsWith("/api/v2/rum")) {
            return new WebResourceResponse("text/plain", "utf-8", 202, "Accepted", none, new ByteArrayInputStream(new byte[0]));
        }
        return new WebResourceResponse("text/plain", "utf-8", 204, "No Content", none, new ByteArrayInputStream(new byte[0]));
    }

    private WebResourceResponse read(File body, File meta) {
        try {
            if (!body.isFile() || !meta.isFile()) return null;
            Properties p = new Properties();
            try (InputStream in = new FileInputStream(meta)) {
                p.load(in);
            }
            if (System.currentTimeMillis() > Long.parseLong(p.getProperty("exp", "0"))) {
                //noinspection ResultOfMethodCallIgnored
                body.delete();
                //noinspection ResultOfMethodCallIgnored
                meta.delete();
                return null;
            }
            InputStream in = new FileInputStream(body);
            long now = System.currentTimeMillis();
            if (now - body.lastModified() > 6L * 3600 * 1000) {  //least recently used files are trimmed first, touching every hit only costs launch time
                //noinspection ResultOfMethodCallIgnored
                body.setLastModified(now);
                //noinspection ResultOfMethodCallIgnored
                meta.setLastModified(now);
            }
            Map<String, String> headers = new HashMap<>();
            for (String name : KEEP_RESPONSE_HEADERS) {
                String value = p.getProperty("h." + name);
                if (value != null) headers.put(name, value);
            }
            return response(p.getProperty("mime", "application/octet-stream"), p.getProperty("enc"), headers, in);
        } catch (Exception e) {
            Log.w(TAG, "[read] " + body.getName(), e);
            return null;
        }
    }

    private WebResourceResponse download(String url, Map<String, String> requestHeaders, File body, File meta)
            throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        for (Map.Entry<String, String> e : requestHeaders.entrySet()) {
            if (!contains(SKIP_REQUEST_HEADERS, e.getKey().toLowerCase(Locale.US))) {
                c.setRequestProperty(e.getKey(), e.getValue());
            }
        }
        boolean handedOver = false;
        try {
            if (c.getResponseCode() != 200) return null;  //let the WebView show its own error handling

            String contentType = c.getContentType();
            String mime = "application/octet-stream";
            String enc = null;
            if (contentType != null) {
                String[] parts = contentType.split(";");
                mime = parts[0].trim().toLowerCase(Locale.US);
                for (int i = 1; i < parts.length; i++) {
                    String part = parts[i].trim();
                    if (part.toLowerCase(Locale.US).startsWith("charset=")) enc = part.substring(8).replace("\"", "");
                }
            }
            if (enc == null && isText(mime)) enc = "utf-8";

            Map<String, String> headers = new HashMap<>();
            for (String name : KEEP_RESPONSE_HEADERS) {
                String value = c.getHeaderField(name);
                if (value != null) headers.put(name, value);
            }

            String cacheControl = c.getHeaderField("Cache-Control");
            long maxAge = maxAge(cacheControl);
            boolean storable = isStorable(mime)
                    && (cacheControl == null || !cacheControl.toLowerCase(Locale.US).matches(".*(no-store|no-cache).*"))
                    && (maxAge < 0 || maxAge >= MIN_MAX_AGE_S)
                    && c.getContentLength() <= MAX_ENTRY
                    && c.getHeaderField("Set-Cookie") == null;

            InputStream stream = c.getInputStream();
            handedOver = true;
            if (!storable) {
                //Not worth keeping, stream it straight through
                return response(mime, enc, headers, new Disconnecting(stream, c));
            }

            //The page gets the first bytes while the file is still arriving; the copy on disk is finished once the last byte has been read
            long ttl = maxAge < 0 ? DEFAULT_TTL_MS : Math.min(MAX_TTL_MS, maxAge * 1000);
            Properties p = new Properties();
            p.setProperty("mime", mime);
            if (enc != null) p.setProperty("enc", enc);
            for (Map.Entry<String, String> h : headers.entrySet()) p.setProperty("h." + h.getKey(), h.getValue());
            File tmp = new File(dir, body.getName() + "." + Long.toHexString(System.nanoTime()) + ".tmp");
            OutputStream out;
            try {
                out = new FileOutputStream(tmp);
            } catch (IOException e) {
                return response(mime, enc, headers, new Disconnecting(stream, c));
            }
            return response(mime, enc, headers, new Tee(stream, c, out, tmp, body, meta, p, ttl));
        } finally {
            if (!handedOver) c.disconnect();
        }
    }

    private static WebResourceResponse response(String mime, String enc, Map<String, String> headers, InputStream in) {
        Map<String, String> h = new HashMap<>(headers);
        //These are public static files; the page loads them as modules, fonts and images from another origin
        if (!containsKeyIgnoreCase(h, "access-control-allow-origin")) h.put("Access-Control-Allow-Origin", "*");
        if (!containsKeyIgnoreCase(h, "cross-origin-resource-policy")) h.put("Cross-Origin-Resource-Policy", "cross-origin");
        return new WebResourceResponse(mime, enc, 200, "OK", h, in);
    }

    private static boolean isStorable(String mime) {
        return mime.contains("javascript") || mime.contains("ecmascript") || mime.equals("text/css")
                || mime.contains("font") || mime.startsWith("image/") || mime.equals("application/wasm")
                || mime.equals("application/json");
    }

    private static boolean isText(String mime) {
        return mime.startsWith("text/") || mime.contains("javascript") || mime.contains("ecmascript")
                || mime.contains("json") || mime.contains("svg") || mime.contains("xml");
    }

    private static long maxAge(String cacheControl) {
        if (cacheControl == null) return -1;
        for (String part : cacheControl.split(",")) {
            part = part.trim().toLowerCase(Locale.US);
            if (part.startsWith("max-age=")) {
                try {
                    return Long.parseLong(part.substring(8).replace("\"", "").trim());
                } catch (NumberFormatException ignored) {
                    return -1;
                }
            }
        }
        return -1;
    }

    private static String normalize(String url) {
        return url;
    }

    private static String hash(String s) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-1").digest(s.getBytes("UTF-8"));
        StringBuilder sb = new StringBuilder();
        for (byte b : d) sb.append(String.format(Locale.US, "%02x", b));
        return sb.toString();
    }

    private static boolean matches(String host, String[] domains) {
        for (String domain : domains) {
            if (host.equals(domain) || host.endsWith("." + domain)) return true;
        }
        return false;
    }

    private static boolean contains(String[] list, String value) {
        return Arrays.asList(list).contains(value);
    }

    private static boolean containsKeyIgnoreCase(Map<String, String> map, String key) {
        for (String k : map.keySet()) if (k.equalsIgnoreCase(key)) return true;
        return false;
    }

    private void trimAsync() {
        if (!trimming.compareAndSet(false, true)) return;
        Thread t = new Thread(() -> {
            try {
                trim();
            } finally {
                trimming.set(false);
            }
        }, "asset-cache-trim");
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    private void trim() {
        File[] files = dir.listFiles();
        if (files == null) return;
        long total = 0;
        for (File f : files) total += f.length();
        if (total <= MAX_TOTAL) return;
        Arrays.sort(files, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (File f : files) {
            if (total <= MAX_TOTAL * 8 / 10) break;
            total -= f.length();
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    /** Passes the download on to the page and keeps a copy on disk. The copy only counts once every byte has been read. */
    private final class Tee extends FilterInputStream {
        private final HttpURLConnection connection;
        private final File tmp;
        private final File body;
        private final File meta;
        private final Properties props;
        private final long ttl;
        private OutputStream out;
        private long size;
        private boolean finished;

        Tee(InputStream in, HttpURLConnection connection, OutputStream out, File tmp, File body, File meta,
            Properties props, long ttl) {
            super(in);
            this.connection = connection;
            this.out = out;
            this.tmp = tmp;
            this.body = body;
            this.meta = meta;
            this.props = props;
            this.ttl = ttl;
        }

        @Override
        public int read() throws IOException {
            int b;
            try {
                b = super.read();
            } catch (IOException e) {
                abort();
                throw e;
            }
            if (b < 0) {
                commit();
            } else if (out != null) {
                try {
                    if (++size > MAX_ENTRY) abort();
                    else out.write(b);
                } catch (IOException e) {
                    abort();
                }
            }
            return b;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            int n;
            try {
                n = super.read(buffer, offset, length);
            } catch (IOException e) {
                abort();
                throw e;
            }
            if (n < 0) {
                commit();
            } else if (out != null && n > 0) {
                try {
                    size += n;
                    if (size > MAX_ENTRY) abort();
                    else out.write(buffer, offset, n);
                } catch (IOException e) {
                    abort();
                }
            }
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            abort();  //a skipped part would leave a hole in the copy
            return super.skip(n);
        }

        @Override
        public boolean markSupported() {
            return false;
        }

        @Override
        public void close() throws IOException {
            try {
                abort();  //closed before the end: the copy is incomplete
                super.close();
            } finally {
                connection.disconnect();
            }
        }

        private void abort() {
            if (finished) return;
            finished = true;
            closeOut();
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }

        private void closeOut() {
            if (out == null) return;
            try {
                out.close();
            } catch (IOException ignored) {
            }
            out = null;
        }

        private void commit() {
            if (finished) return;
            finished = true;
            if (out == null) {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
                return;
            }
            try {
                out.flush();
                closeOut();
                props.setProperty("exp", Long.toString(System.currentTimeMillis() + ttl));
                File metaTmp = new File(dir, meta.getName() + "." + Long.toHexString(System.nanoTime()) + ".tmp");
                try (OutputStream mo = new FileOutputStream(metaTmp)) {
                    props.store(mo, null);
                }
                //Body first: read() needs both files, so a half written entry is never served
                if (!tmp.renameTo(body) || !metaTmp.renameTo(meta)) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                    //noinspection ResultOfMethodCallIgnored
                    metaTmp.delete();
                    return;
                }
                if (stores.incrementAndGet() % 20 == 0) trimAsync();
            } catch (IOException e) {
                Log.w(TAG, "[commit] " + body.getName(), e);
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
        }
    }

    private static final class Disconnecting extends FilterInputStream {
        private final HttpURLConnection connection;

        Disconnecting(InputStream in, HttpURLConnection connection) {
            super(in);
            this.connection = connection;
        }

        @Override
        public void close() throws IOException {
            try {
                super.close();
            } finally {
                connection.disconnect();
            }
        }
    }
}
