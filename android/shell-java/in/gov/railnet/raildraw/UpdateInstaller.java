package in.gov.railnet.raildraw;

import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.webkit.WebView;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipFile;

class UpdateInstaller {
    private static final String FALLBACK_APK_URL =
        "https://github.com/codeYashh/RailDraw-Signalling/raw/main/RailDraw.apk";
    private static final AtomicBoolean IS_DOWNLOADING = new AtomicBoolean(false);

    static void dispatchProgress(
        MainActivity activity,
        WebView webView,
        int percent,
        String status,
        boolean done,
        boolean error,
        String stage
    ) {
        activity.runOnUiThread(new ProgressRunnable(webView, percent, status, done, error, stage));
    }

    static boolean startDownload(MainActivity activity, WebView webView, String apkUrl) {
        if (!IS_DOWNLOADING.compareAndSet(false, true)) {
            return false;
        }
        new Thread(new DownloadRunnable(activity, webView, apkUrl), "RailDraw-OTA-Downloader").start();
        return true;
    }

    static void installApk(MainActivity activity, WebView webView, File apkFile) {
        activity.runOnUiThread(new InstallRunnable(activity, webView, apkFile));
    }

    static boolean retryPendingInstall(MainActivity activity, WebView webView) {
        File pending = activity.getPendingInstallApk();
        if (pending != null && pending.exists()) {
            installApk(activity, webView, pending);
            return true;
        }
        File cached = new File(new File(activity.getCacheDir(), "updates"), "RailDraw-update.apk");
        if (cached.exists() && cached.length() >= 100 * 1024) {
            installApk(activity, webView, cached);
            return true;
        }
        return false;
    }

    static void openInstallPermissionSettings(MainActivity activity) {
        try {
            Intent permIntent = new Intent(
                "android.settings.MANAGE_UNKNOWN_APP_SOURCES",
                Uri.parse("package:" + activity.getPackageName())
            );
            permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(permIntent);
        } catch (Throwable ignored) {
        }
    }

    private static class ProgressRunnable implements Runnable {
        private final WebView webView;
        private final int percent;
        private final String status;
        private final boolean done;
        private final boolean error;
        private final String stage;

        ProgressRunnable(WebView webView, int percent, String status, boolean done, boolean error, String stage) {
            this.webView = webView;
            this.percent = percent;
            this.status = status;
            this.done = done;
            this.error = error;
            this.stage = stage;
        }

        private static String escapeJs(String s) {
            return (s == null ? "" : s)
                .replace("\\", "\\\\")
                .replace("'", "\\'")
                .replace("\n", " ")
                .replace("\r", " ");
        }

        @Override
        public void run() {
            if (webView == null) return;
            String js = "if(window.__onUpdateDownloadProgress){window.__onUpdateDownloadProgress("
                + percent + ",'" + escapeJs(status) + "'," + done + "," + error + ",'" + escapeJs(stage) + "');}";
            webView.evaluateJavascript(js, null);
        }
    }

    private static class InstallRunnable implements Runnable {
        private final MainActivity activity;
        private final WebView webView;
        private final File apkFile;

        InstallRunnable(MainActivity activity, WebView webView, File apkFile) {
            this.activity = activity;
            this.webView = webView;
            this.apkFile = apkFile;
        }

        @Override
        public void run() {
            if (apkFile == null || !apkFile.exists()) {
                dispatchProgress(activity, webView, 0, "Downloaded APK file is missing.", true, true, "error");
                return;
            }
            try {
                if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
                    activity.setPendingInstallApk(apkFile);
                    dispatchProgress(
                        activity,
                        webView,
                        100,
                        "Allow 'Install unknown apps' for RailDraw, then return to complete the update.",
                        false,
                        false,
                        "needs_permission"
                    );
                    openInstallPermissionSettings(activity);
                    return;
                }
                activity.setPendingInstallApk(apkFile);
                Uri contentUri = Uri.parse("content://com.raildraw.app.apkprovider/" + apkFile.getName());
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                installIntent.setClipData(ClipData.newRawUri("", contentUri));
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | 1);
                activity.startActivity(installIntent);
                dispatchProgress(
                    activity,
                    webView,
                    100,
                    "Update ready! Tap Install/Update on the Android prompt to finish.",
                    true,
                    false,
                    "installing"
                );
            } catch (Throwable t) {
                dispatchProgress(
                    activity,
                    webView,
                    0,
                    "Could not open Android installer: " + (t.getMessage() != null ? t.getMessage() : "Unknown error"),
                    true,
                    true,
                    "error"
                );
            }
        }
    }

    private static class DownloadRunnable implements Runnable {
        private final MainActivity activity;
        private final WebView webView;
        private final String apkUrl;

        DownloadRunnable(MainActivity activity, WebView webView, String apkUrl) {
            this.activity = activity;
            this.webView = webView;
            this.apkUrl = apkUrl;
        }

        private HttpURLConnection openWithRedirects(String initialUrl) throws Exception {
            String currentUrl = initialUrl.trim();
            int redirects = 0;
            while (redirects < 8) {
                if (!currentUrl.startsWith("https://")) {
                    throw new Exception("Only HTTPS update downloads are permitted");
                }
                URL url = new URL(currentUrl);
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setUseCaches(false);
                conn.setRequestProperty("Cache-Control", "no-cache, no-store");
                conn.setRequestProperty("User-Agent", "RailDraw-Android-OTA/1.8");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String next = conn.getHeaderField("Location");
                    conn.disconnect();
                    if (next == null || next.trim().isEmpty()) {
                        throw new Exception("Empty redirect location");
                    }
                    currentUrl = new URL(url, next.trim()).toString();
                    redirects++;
                    continue;
                }
                return conn;
            }
            throw new Exception("Too many redirects from update server");
        }

        private boolean verifyApkIntegrityAndSignature(File apkFile) {
            ZipFile zf = null;
            try {
                zf = new ZipFile(apkFile);
                if (zf.getEntry("AndroidManifest.xml") == null || zf.getEntry("classes.dex") == null) {
                    return false;
                }
            } catch (Throwable t) {
                return false;
            } finally {
                if (zf != null) { try { zf.close(); } catch (Throwable ignored) {} }
            }

            try {
                PackageManager pm = activity.getPackageManager();
                PackageInfo installed = pm.getPackageInfo(activity.getPackageName(), PackageManager.GET_SIGNATURES);
                PackageInfo archive = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), PackageManager.GET_SIGNATURES);
                if (archive != null && archive.packageName != null && !activity.getPackageName().equals(archive.packageName)) {
                    return false;
                }
                if (installed != null && installed.signatures != null && installed.signatures.length > 0
                    && archive != null && archive.signatures != null && archive.signatures.length > 0) {
                    MessageDigest md = MessageDigest.getInstance("SHA-256");
                    byte[] instDigest = md.digest(installed.signatures[0].toByteArray());
                    md.reset();
                    byte[] archDigest = md.digest(archive.signatures[0].toByteArray());
                    return Arrays.equals(instDigest, archDigest);
                }
            } catch (Throwable ignored) {
                // Fall back to Android PackageInstaller verification if signature query unavailable
            }
            return true;
        }

        @Override
        public void run() {
            HttpURLConnection conn = null;
            InputStream in = null;
            FileOutputStream out = null;
            try {
                dispatchProgress(activity, webView, 2, "Connecting securely to update server...", false, false, "downloading");
                conn = openWithRedirects(apkUrl);
                int code = conn.getResponseCode();
                if ((code == 404 || code == 410) && !FALLBACK_APK_URL.equalsIgnoreCase(apkUrl.trim())) {
                    conn.disconnect();
                    conn = openWithRedirects(FALLBACK_APK_URL);
                    code = conn.getResponseCode();
                }
                if (code < 200 || code >= 300) {
                    throw new Exception("Server returned HTTP " + code);
                }

                long totalBytes = conn.getContentLengthLong();
                File updatesDir = new File(activity.getCacheDir(), "updates");
                if (!updatesDir.exists()) updatesDir.mkdirs();
                File tmpFile = new File(updatesDir, "RailDraw-update.apk.part");
                File outFile = new File(updatesDir, "RailDraw-update.apk");
                if (tmpFile.exists()) tmpFile.delete();

                in = conn.getInputStream();
                out = new FileOutputStream(tmpFile);
                byte[] buf = new byte[16384];
                long downloaded = 0;
                int lastPercent = -1;
                long lastEmitMs = 0;
                int read;
                while ((read = in.read(buf)) != -1) {
                    out.write(buf, 0, read);
                    downloaded += read;
                    long now = System.currentTimeMillis();
                    int pct = totalBytes > 0
                        ? (int) Math.min(99L, (downloaded * 100L) / totalBytes)
                        : (int) Math.min(95L, 10L + (downloaded / (200L * 1024L)));
                    if (pct != lastPercent && (now - lastEmitMs >= 120 || pct >= 99)) {
                        lastPercent = pct;
                        lastEmitMs = now;
                        String mbDone = String.format(Locale.US, "%.2f", downloaded / (1024.0 * 1024.0));
                        String status = totalBytes > 0
                            ? "Downloading update... " + pct + "% (" + mbDone + " / " + String.format(Locale.US, "%.2f", totalBytes / (1024.0 * 1024.0)) + " MB)"
                            : "Downloading update... " + mbDone + " MB";
                        dispatchProgress(activity, webView, pct, status, false, false, "downloading");
                    }
                }
                out.flush();
                out.close();
                out = null;
                in.close();
                in = null;

                if (tmpFile.length() < 64 * 1024) {
                    tmpFile.delete();
                    throw new Exception("Downloaded file is too small to be a valid APK");
                }
                if (outFile.exists()) outFile.delete();
                if (!tmpFile.renameTo(outFile)) {
                    throw new Exception("Could not finalize update APK file");
                }

                dispatchProgress(activity, webView, 100, "Verifying package integrity & signature...", false, false, "verifying");
                if (!verifyApkIntegrityAndSignature(outFile)) {
                    outFile.delete();
                    throw new Exception("Update APK failed integrity or publisher signature check");
                }

                dispatchProgress(activity, webView, 100, "Verified! Opening Android installer...", false, false, "verifying");
                installApk(activity, webView, outFile);
            } catch (Throwable t) {
                dispatchProgress(
                    activity,
                    webView,
                    0,
                    "Update download failed: " + (t.getMessage() != null ? t.getMessage() : "Network error"),
                    true,
                    true,
                    "error"
                );
            } finally {
                IS_DOWNLOADING.set(false);
                if (out != null) { try { out.close(); } catch (Throwable ignored) {} }
                if (in != null) { try { in.close(); } catch (Throwable ignored) {} }
                if (conn != null) { try { conn.disconnect(); } catch (Throwable ignored) {} }
            }
        }
    }
}
