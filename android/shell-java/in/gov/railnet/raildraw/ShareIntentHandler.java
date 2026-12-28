package in.gov.railnet.raildraw;

import android.content.ContentResolver;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Pure-framework Android share-target handler for ACTION_SEND, ACTION_SEND_MULTIPLE,
 * and ACTION_VIEW (image/*). Copies shared streams into private cache immediately on
 * a background thread, downsamples safely to prevent OOM, applies EXIF orientation,
 * and dispatches cleanly to the WebView.
 */
public class ShareIntentHandler {
    private static final int MAX_DIMENSION = 1280;
    private static final long MAX_RAW_BYTES = 30L * 1024L * 1024L; // 30 MB safety cap
    private static volatile String pendingPayloadJson = null;

    public static boolean isShareIntent(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        if (action == null) return false;
        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            String type = intent.getType();
            return type == null || type.startsWith("image/");
        }
        if (Intent.ACTION_VIEW.equals(action)) {
            String type = intent.getType();
            Uri data = intent.getData();
            return data != null && (type == null || type.startsWith("image/"));
        }
        return false;
    }

    public static void handleIntent(final MainActivity activity, final Intent intent) {
        if (!isShareIntent(intent)) return;

        final List<Uri> uris = extractUris(intent);
        if (uris.isEmpty()) {
            setPendingError(activity, "No shared image was found in this share request.");
            return;
        }

        // Notify UI immediately so a "Loading shared image..." state can appear
        dispatchJs(activity, "if(window.__onSharedImagesLoading){window.__onSharedImagesLoading(" + uris.size() + ");}");

        new Thread(new Runnable() {
            @Override
            public void run() {
                processSharedUris(activity, uris);
            }
        }, "RailDraw-Share-Loader").start();
    }

    private static List<Uri> extractUris(Intent intent) {
        List<Uri> out = new ArrayList<Uri>();
        String action = intent.getAction();

        if (Intent.ACTION_SEND.equals(action)) {
            Uri uri = getStreamUri(intent);
            if (uri != null) out.add(uri);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> list = getStreamUriList(intent);
            if (list != null) {
                for (int i = 0; i < list.size(); i++) {
                    Uri u = list.get(i);
                    if (u != null) out.add(u);
                }
            }
        } else if (Intent.ACTION_VIEW.equals(action)) {
            Uri data = intent.getData();
            if (data != null) out.add(data);
        }
        return out;
    }

    @SuppressWarnings("deprecation")
    private static Uri getStreamUri(Intent intent) {
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
            }
            return (Uri) intent.getParcelableExtra(Intent.EXTRA_STREAM);
        } catch (Throwable ignored) {
            return null;
        }
    }

    @SuppressWarnings("deprecation")
    private static ArrayList<Uri> getStreamUriList(Intent intent) {
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                return intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class);
            }
            return intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static void processSharedUris(MainActivity activity, List<Uri> uris) {
        File cacheDir = new File(activity.getCacheDir(), "shared_incoming");
        if (!cacheDir.exists()) {
            cacheDir.mkdirs();
        }
        // Clean older temp copies (best effort)
        File[] existing = cacheDir.listFiles();
        if (existing != null) {
            long cutoff = System.currentTimeMillis() - (2L * 60L * 60L * 1000L);
            for (int i = 0; i < existing.length; i++) {
                if (existing[i].lastModified() < cutoff) {
                    try { existing[i].delete(); } catch (Throwable ignored) {}
                }
            }
        }

        ContentResolver resolver = activity.getContentResolver();
        StringBuilder itemsJson = new StringBuilder();
        itemsJson.append("[");
        int okCount = 0;
        String lastError = null;

        int limit = Math.min(uris.size(), 10);
        for (int i = 0; i < limit; i++) {
            Uri uri = uris.get(i);
            File tempFile = null;
            try {
                // Verify MIME type when available
                String mime = null;
                try { mime = resolver.getType(uri); } catch (Throwable ignored) {}
                if (mime != null && !mime.isEmpty() && !mime.startsWith("image/")) {
                    lastError = "The shared file is not an image (" + mime + "). Please share a JPG or PNG photo of your sketch.";
                    continue;
                }

                // Copy stream immediately into private cache before temporary grant expires
                tempFile = new File(cacheDir, "shared_" + System.currentTimeMillis() + "_" + i + ".img");
                copyUriToFile(resolver, uri, tempFile);

                // Decode safely with downsampling + EXIF orientation
                String dataUrl = decodeFileToSafeJpegDataUrl(tempFile);
                if (dataUrl == null) {
                    lastError = "The shared file is corrupt or not a readable image.";
                    continue;
                }

                String name = uri.getLastPathSegment();
                if (name == null || name.trim().isEmpty()) {
                    name = "shared_sketch_" + (i + 1) + ".jpg";
                }
                if (name.length() > 64) {
                    name = name.substring(name.length() - 64);
                }

                if (okCount > 0) itemsJson.append(",");
                itemsJson.append("{\"name\":\"")
                    .append(escapeJson(name))
                    .append("\",\"dataUrl\":\"")
                    .append(escapeJson(dataUrl))
                    .append("\"}");
                okCount++;
            } catch (OutOfMemoryError oom) {
                lastError = "The shared photo is too large to load on this device.";
            } catch (Throwable t) {
                lastError = "Could not open the shared image: " + (t.getMessage() != null ? t.getMessage() : "unreadable file");
            } finally {
                if (tempFile != null && tempFile.exists()) {
                    try { tempFile.delete(); } catch (Throwable ignored) {}
                }
            }
        }
        itemsJson.append("]");

        if (okCount == 0) {
            setPendingError(activity, lastError != null ? lastError : "Could not read any valid image from the share request.");
            return;
        }

        String payload = "{\"ok\":true,\"images\":" + itemsJson.toString() + "}";
        pendingPayloadJson = payload;
        dispatchJs(activity, "if(window.__onSharedImagesReady){window.__onSharedImagesReady();}");
    }

    private static void copyUriToFile(ContentResolver resolver, Uri uri, File dest) throws Exception {
        InputStream in = null;
        FileOutputStream out = null;
        try {
            in = resolver.openInputStream(uri);
            if (in == null) {
                throw new Exception("Unable to open shared stream");
            }
            out = new FileOutputStream(dest);
            byte[] buf = new byte[16384];
            long total = 0;
            int read;
            while ((read = in.read(buf)) != -1) {
                total += read;
                if (total > MAX_RAW_BYTES) {
                    throw new Exception("Image file exceeds 30 MB limit");
                }
                out.write(buf, 0, read);
            }
            out.flush();
            if (total == 0) {
                throw new Exception("Shared file is empty");
            }
        } finally {
            if (in != null) try { in.close(); } catch (Throwable ignored) {}
            if (out != null) try { out.close(); } catch (Throwable ignored) {}
        }
    }

    private static String decodeFileToSafeJpegDataUrl(File file) {
        String path = file.getAbsolutePath();
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(path, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            return null;
        }

        // Power-of-two downsampling to keep peak memory low
        int sample = 1;
        int maxSide = Math.max(bounds.outWidth, bounds.outHeight);
        while (maxSide / sample > MAX_DIMENSION) {
            sample *= 2;
        }

        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = false;
        opts.inSampleSize = sample;
        Bitmap bmp = BitmapFactory.decodeFile(path, opts);
        if (bmp == null) return null;

        // Apply EXIF orientation if present
        int rotateDeg = 0;
        try {
            ExifInterface exif = new ExifInterface(path);
            int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            if (orientation == ExifInterface.ORIENTATION_ROTATE_90) rotateDeg = 90;
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) rotateDeg = 180;
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) rotateDeg = 270;
        } catch (Throwable ignored) {}

        Bitmap finalBmp = bmp;
        if (rotateDeg != 0) {
            try {
                Matrix m = new Matrix();
                m.postRotate((float) rotateDeg);
                Bitmap rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
                if (rotated != null && rotated != bmp) {
                    bmp.recycle();
                    finalBmp = rotated;
                }
            } catch (Throwable ignored) {}
        }

        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        boolean ok = finalBmp.compress(Bitmap.CompressFormat.JPEG, 88, baos);
        finalBmp.recycle();
        if (!ok) return null;

        String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        return "data:image/jpeg;base64," + b64;
    }

    private static void setPendingError(MainActivity activity, String message) {
        pendingPayloadJson = "{\"ok\":false,\"error\":\"" + escapeJson(message) + "\"}";
        dispatchJs(activity, "if(window.__onSharedImagesReady){window.__onSharedImagesReady();}");
    }

    public static String consumePendingPayload() {
        String p = pendingPayloadJson;
        pendingPayloadJson = null;
        return p == null ? "" : p;
    }

    public static void clearPendingPayload() {
        pendingPayloadJson = null;
    }

    private static String escapeJson(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\")
            .replace("\"", "\\\"")
            .replace("\n", "\\n")
            .replace("\r", "\\r");
    }

    private static void dispatchJs(final MainActivity activity, final String script) {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                WebView wv = activity.getWebViewInstance();
                if (wv != null) {
                    wv.evaluateJavascript(script, null);
                }
            }
        });
    }
}
