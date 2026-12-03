package in.gov.railnet.raildraw;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class RailDrawBridge {
    private final MainActivity activity;

    public RailDrawBridge(MainActivity activity) {
        this.activity = activity;
    }

    private byte[] decodeBase64Payload(String base64Input) {
        if (base64Input == null) return new byte[0];
        String clean = base64Input;
        int comma = clean.indexOf(',');
        if (comma >= 0) {
            clean = clean.substring(comma + 1);
        }
        return Base64.decode(clean, Base64.DEFAULT);
    }

    private String sanitizeFileName(String name, String defaultExt) {
        if (name == null || name.trim().isEmpty()) {
            return "RailDraw_" + System.currentTimeMillis() + defaultExt;
        }
        String safe = name.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!safe.toLowerCase().endsWith(defaultExt)) {
            safe = safe + defaultExt;
        }
        return safe;
    }

    private void showToast(String message) {
        activity.runOnUiThread(new UiAction(UiAction.MODE_TOAST, activity, null, false, message, null, null));
    }

    private Uri writePngToGallery(byte[] bytes, String fileName) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver resolver = activity.getContentResolver();
            ContentValues values = new ContentValues();
            values.put("_display_name", fileName);
            values.put("mime_type", "image/png");
            values.put("relative_path", "Pictures/RailDraw");
            values.put("is_pending", Integer.valueOf(1));

            Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                throw new Exception("MediaStore insert returned null");
            }
            OutputStream out = null;
            try {
                out = resolver.openOutputStream(uri);
                if (out == null) {
                    throw new Exception("Unable to open output stream");
                }
                out.write(bytes);
                out.flush();
            } catch (Exception e) {
                try { resolver.delete(uri, null, null); } catch (Throwable ignored) {}
                throw e;
            } finally {
                if (out != null) {
                    try { out.close(); } catch (Throwable ignored) {}
                }
            }

            ContentValues publish = new ContentValues();
            publish.put("is_pending", Integer.valueOf(0));
            resolver.update(uri, publish, null, null);
            return uri;
        } else {
            File picDir = Environment.getExternalStoragePublicDirectory("Pictures");
            File railDir = new File(picDir, "RailDraw");
            if (!railDir.exists()) railDir.mkdirs();
            File outFile = new File(railDir, fileName);
            FileOutputStream fos = new FileOutputStream(outFile);
            try {
                fos.write(bytes);
                fos.flush();
            } finally {
                fos.close();
            }
            MediaScannerConnection.scanFile(
                activity,
                new String[] { outFile.getAbsolutePath() },
                new String[] { "image/png" },
                null
            );
            return Uri.fromFile(outFile);
        }
    }

    private Uri writePdfToDownloads(byte[] bytes, String fileName) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver resolver = activity.getContentResolver();
            ContentValues values = new ContentValues();
            values.put("_display_name", fileName);
            values.put("mime_type", "application/pdf");
            values.put("relative_path", "Download/RailDraw");
            values.put("is_pending", Integer.valueOf(1));

            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                throw new Exception("MediaStore Downloads insert returned null");
            }
            OutputStream out = null;
            try {
                out = resolver.openOutputStream(uri);
                if (out == null) {
                    throw new Exception("Unable to open PDF output stream");
                }
                out.write(bytes);
                out.flush();
            } catch (Exception e) {
                try { resolver.delete(uri, null, null); } catch (Throwable ignored) {}
                throw e;
            } finally {
                if (out != null) {
                    try { out.close(); } catch (Throwable ignored) {}
                }
            }

            ContentValues publish = new ContentValues();
            publish.put("is_pending", Integer.valueOf(0));
            resolver.update(uri, publish, null, null);
            return uri;
        } else {
            File dlDir = Environment.getExternalStoragePublicDirectory("Download");
            File railDir = new File(dlDir, "RailDraw");
            if (!railDir.exists()) railDir.mkdirs();
            File outFile = new File(railDir, fileName);
            FileOutputStream fos = new FileOutputStream(outFile);
            try {
                fos.write(bytes);
                fos.flush();
            } finally {
                fos.close();
            }
            MediaScannerConnection.scanFile(
                activity,
                new String[] { outFile.getAbsolutePath() },
                new String[] { "application/pdf" },
                null
            );
            return Uri.fromFile(outFile);
        }
    }

    @JavascriptInterface
    public String saveImageToGallery(String base64Png, String fileName) {
        try {
            byte[] bytes = decodeBase64Payload(base64Png);
            if (bytes.length == 0) return "ERR:Empty image data";
            String safeName = sanitizeFileName(fileName, ".png");
            writePngToGallery(bytes, safeName);
            showToast("Saved Image to Pictures/RailDraw");
            return "OK:Pictures/RailDraw/" + safeName;
        } catch (Throwable t) {
            showToast("Save error: " + t.getMessage());
            return "ERR:" + t.getMessage();
        }
    }

    @JavascriptInterface
    public String savePdfToDownloads(String base64Pdf, String fileName) {
        try {
            byte[] bytes = decodeBase64Payload(base64Pdf);
            if (bytes.length == 0) return "ERR:Empty PDF data";
            String safeName = sanitizeFileName(fileName, ".pdf");
            writePdfToDownloads(bytes, safeName);
            showToast("Saved PDF to Download/RailDraw");
            return "OK:Download/RailDraw/" + safeName;
        } catch (Throwable t) {
            showToast("PDF save error: " + t.getMessage());
            return "ERR:" + t.getMessage();
        }
    }

    @JavascriptInterface
    public String shareImage(String base64Png, String fileName, String shareText) {
        try {
            byte[] bytes = decodeBase64Payload(base64Png);
            if (bytes.length == 0) return "ERR:Empty image data";
            String safeName = sanitizeFileName(fileName, ".png");
            Uri imageUri = writePngToGallery(bytes, safeName);
            String caption = shareText != null ? shareText : "RailDraw Signalling Drawing";
            activity.runOnUiThread(
                new UiAction(UiAction.MODE_SHARE, activity, null, false, caption, "image/png", imageUri)
            );
            return "OK:SharedImage";
        } catch (Throwable t) {
            showToast("Share image error: " + t.getMessage());
            return "ERR:" + t.getMessage();
        }
    }

    @JavascriptInterface
    public String sharePdf(String base64Pdf, String fileName, String shareText) {
        try {
            byte[] bytes = decodeBase64Payload(base64Pdf);
            if (bytes.length == 0) return "ERR:Empty PDF data";
            String safeName = sanitizeFileName(fileName, ".pdf");
            Uri pdfUri = writePdfToDownloads(bytes, safeName);
            String caption = shareText != null ? shareText : "RailDraw Signalling Drawing (A3 PDF)";
            activity.runOnUiThread(
                new UiAction(UiAction.MODE_SHARE, activity, null, false, caption, "application/pdf", pdfUri)
            );
            return "OK:SharedPdf";
        } catch (Throwable t) {
            showToast("Share PDF error: " + t.getMessage());
            return "ERR:" + t.getMessage();
        }
    }

    @JavascriptInterface
    public void startVoiceInput(String langTag) {
        activity.runOnUiThread(new UiAction(UiAction.MODE_START_VOICE, activity, null, false, langTag, null, null));
    }

    @JavascriptInterface
    public void setThemeMode(boolean isDark) {
        try {
            activity.getSharedPreferences("raildraw_prefs", 0)
                .edit()
                .putBoolean("is_dark", isDark)
                .apply();
        } catch (Throwable ignored) {}
        activity.applySystemBarTheme(isDark);
    }

    @JavascriptInterface
    public boolean isNativeAndroid() {
        return true;
    }

    @JavascriptInterface
    public void handleAppExit() {
        activity.runOnUiThread(new UiAction(UiAction.MODE_HANDLE_BACK, activity, null, false, null, null, null));
    }

    @JavascriptInterface
    public void openExternalUrl(String url) {
        activity.openUrl(url);
    }

    static String httpGetText(String urlStr) {
        HttpURLConnection conn = null;
        try {
            String currentUrl = urlStr;
            for (int redirects = 0; redirects < 5; redirects++) {
                if (currentUrl == null || !currentUrl.startsWith("https://")) {
                    return null;
                }
                conn = (HttpURLConnection) new URL(currentUrl).openConnection();
                conn.setRequestMethod("GET");
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(7000);
                conn.setReadTimeout(8000);
                conn.setUseCaches(false);
                conn.setRequestProperty("Cache-Control", "no-cache, no-store");
                conn.setRequestProperty("User-Agent", "RailDraw-Android-Updater");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String next = conn.getHeaderField("Location");
                    URL baseUrl = conn.getURL();
                    conn.disconnect();
                    conn = null;
                    if (next == null || next.trim().isEmpty()) return null;
                    currentUrl = new URL(baseUrl, next.trim()).toString();
                    continue;
                }
                if (code < 200 || code >= 300) {
                    return null;
                }
                BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line).append('\n');
                }
                reader.close();
                return sb.toString().trim();
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Throwable ignored) {}
            }
        }
        return null;
    }

    static String checkLatestTagRedirect() {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL("https://github.com/codeYashh/RailDraw-Signalling/releases/latest").openConnection();
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(7000);
            conn.setReadTimeout(8000);
            conn.setUseCaches(false);
            conn.setRequestProperty("User-Agent", "RailDraw-Android-Updater");
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                if (loc != null) {
                    int idx = loc.lastIndexOf("/tag/");
                    if (idx >= 0) {
                        String tag = loc.substring(idx + 5);
                        int q = tag.indexOf('?');
                        if (q >= 0) tag = tag.substring(0, q);
                        tag = tag.trim();
                        if (!tag.isEmpty()) {
                            return tag;
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Throwable ignored) {}
            }
        }
        return null;
    }

    private static class UpdateDispatchRunnable implements Runnable {
        private final MainActivity activity;
        private final String payloadJson;
        private final String latestTag;

        UpdateDispatchRunnable(MainActivity activity, String payloadJson, String latestTag) {
            this.activity = activity;
            this.payloadJson = payloadJson;
            this.latestTag = latestTag;
        }

        private static String escapeJsString(String s) {
            return (s == null ? "" : s)
                .replace("\\", "\\\\")
                .replace("'", "\\'")
                .replace("\n", "\\n")
                .replace("\r", "\\r");
        }

        @Override
        public void run() {
            WebView wv = activity.getWebViewInstance();
            if (wv == null) return;
            wv.evaluateJavascript(
                "if(window.__onNativeUpdateCheckResult){window.__onNativeUpdateCheckResult('"
                    + escapeJsString(payloadJson) + "','" + escapeJsString(latestTag) + "');}",
                null
            );
        }
    }

    private static class UpdateCheckRunnable implements Runnable {
        private final MainActivity activity;

        UpdateCheckRunnable(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public void run() {
            long ts = System.currentTimeMillis();
            String body = httpGetText("https://raw.githubusercontent.com/codeYashh/RailDraw-Signalling/main/version.json?_cb=" + ts);
            if (body == null || !body.startsWith("{")) {
                body = httpGetText("https://github.com/codeYashh/RailDraw-Signalling/raw/main/version.json?_cb=" + ts);
            }
            if (body == null || !body.startsWith("{")) {
                body = httpGetText("https://cdn.jsdelivr.net/gh/codeYashh/RailDraw-Signalling@main/version.json?_cb=" + ts);
            }
            if (body == null || !body.startsWith("{")) {
                body = "";
            }
            String tag = checkLatestTagRedirect();
            activity.runOnUiThread(new UpdateDispatchRunnable(activity, body, tag == null ? "" : tag));
        }
    }

    @JavascriptInterface
    public void checkUpdatesNatively() {
        new Thread(new UpdateCheckRunnable(activity), "RailDraw-Update-Check").start();
    }

    @JavascriptInterface
    public String downloadAndInstallApk(final String apkUrl) {
        if (apkUrl == null || apkUrl.trim().isEmpty()) {
            return "ERR:Missing APK URL";
        }
        if (!apkUrl.trim().startsWith("https://")) {
            return "ERR:Only HTTPS update downloads are permitted";
        }
        boolean started = activity.startInAppApkDownload(apkUrl.trim());
        return started ? "OK:STARTED" : "OK:ALREADY_RUNNING";
    }

    @JavascriptInterface
    public String retryPendingInstall() {
        boolean launched = UpdateInstaller.retryPendingInstall(activity, activity.getWebViewInstance());
        return launched ? "OK:LAUNCHED" : "ERR:No pending update APK found";
    }

    @JavascriptInterface
    public boolean canInstallPackages() {
        return Build.VERSION.SDK_INT < 26 || activity.getPackageManager().canRequestPackageInstalls();
    }

    @JavascriptInterface
    public void openInstallPermissionSettings() {
        UpdateInstaller.openInstallPermissionSettings(activity);
    }

    @JavascriptInterface
    public void exitApp() {
        activity.runOnUiThread(new UiAction(UiAction.MODE_EXIT, activity, null, false, null, null, null));
    }
}
