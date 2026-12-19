package app.ftl.claudelite;

import android.content.Context;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * The token counter library (gpt-tokenizer, o200k_base) used by the counter above the prompt box.
 * It is about 2 MB, so it is downloaded once, kept in app storage, and handed to the page only when the page asks.
 */
final class TokenizerLib {
    private static final String TAG = "TokenizerLib";
    private static final String FILE = "o200k_base-2.9.0.js";
    private static final String[] URLS = {
            "https://unpkg.com/gpt-tokenizer@2.9.0/dist/o200k_base.js",
            "https://cdn.jsdelivr.net/npm/gpt-tokenizer@2.9.0/dist/o200k_base.js"};
    private static final String MARK = "GPTTokenizer_o200k_base";  //the global the script defines
    private static final int MIN_BYTES = 400 * 1024;
    private static final int MAX_BYTES = 12 * 1024 * 1024;

    private TokenizerLib() {}

    /** Blocking. The script, from storage or the network, or null when neither works. */
    static String get(Context context) {
        File file = new File(context.getFilesDir(), FILE);
        String stored = read(file);
        if (stored != null) return stored;
        for (String url : URLS) {
            byte[] data = download(url);
            if (data == null) continue;
            String text = new String(data, StandardCharsets.UTF_8);
            if (!text.contains(MARK)) continue;
            write(file, data);
            return text;
        }
        return null;
    }

    private static String read(File file) {
        try {
            if (!file.isFile() || file.length() < MIN_BYTES) return null;
            try (InputStream in = new FileInputStream(file)) {
                String text = new String(readAll(in), StandardCharsets.UTF_8);
                return text.contains(MARK) ? text : null;
            }
        } catch (IOException e) {
            Log.w(TAG, "[read]", e);
            return null;
        }
    }

    private static void write(File file, byte[] data) {
        File tmp = new File(file.getParentFile(), FILE + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(data);
        } catch (IOException e) {
            Log.w(TAG, "[write]", e);
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            return;
        }
        //noinspection ResultOfMethodCallIgnored
        if (!tmp.renameTo(file)) tmp.delete();
    }

    private static byte[] download(String address) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(address).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            if (conn.getResponseCode() != 200) return null;
            try (InputStream in = conn.getInputStream()) {
                byte[] data = readAll(in);
                return data.length >= MIN_BYTES ? data : null;
            }
        } catch (IOException e) {
            Log.w(TAG, "[download] " + address, e);
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(1 << 20);
        byte[] buffer = new byte[16384];
        int read;
        while ((read = in.read(buffer)) > 0) {
            out.write(buffer, 0, read);
            if (out.size() > MAX_BYTES) throw new IOException("too large");
        }
        return out.toByteArray();
    }
}
