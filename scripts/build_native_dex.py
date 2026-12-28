import os
import shutil
import subprocess
import tempfile

STUBS = {
    "android/os/Parcelable.java": """
package android.os;
public interface Parcelable {}
""",
    "android/os/Bundle.java": """
package android.os;
import java.util.ArrayList;
public class Bundle {
    public ArrayList<String> getStringArrayList(String key) { return null; }
}
""",
    "android/os/Looper.java": """
package android.os;
public final class Looper {
    public static Looper getMainLooper() { return null; }
}
""",
    "android/os/Handler.java": """
package android.os;
public class Handler {
    public Handler(Looper looper) {}
    public final boolean post(Runnable r) { return false; }
    public final boolean postDelayed(Runnable r, long delayMillis) { return false; }
    public final void removeCallbacks(Runnable r) {}
}
""",
    "android/speech/RecognitionListener.java": """
package android.speech;
import android.os.Bundle;
public interface RecognitionListener {
    void onReadyForSpeech(Bundle params);
    void onBeginningOfSpeech();
    void onRmsChanged(float rmsdB);
    void onBufferReceived(byte[] buffer);
    void onEndOfSpeech();
    void onError(int error);
    void onResults(Bundle results);
    void onPartialResults(Bundle partialResults);
    void onEvent(int eventType, Bundle params);
}
""",
    "android/speech/SpeechRecognizer.java": """
package android.speech;
import android.content.Context;
import android.content.Intent;
public class SpeechRecognizer {
    public static final String RESULTS_RECOGNITION = "results_recognition";
    public static final int ERROR_NETWORK_TIMEOUT = 1;
    public static final int ERROR_NETWORK = 2;
    public static final int ERROR_AUDIO = 3;
    public static final int ERROR_SERVER = 4;
    public static final int ERROR_CLIENT = 5;
    public static final int ERROR_SPEECH_TIMEOUT = 6;
    public static final int ERROR_NO_MATCH = 7;
    public static final int ERROR_RECOGNIZER_BUSY = 8;
    public static final int ERROR_INSUFFICIENT_PERMISSIONS = 9;
    public static boolean isRecognitionAvailable(Context context) { return false; }
    public static SpeechRecognizer createSpeechRecognizer(Context context) { return null; }
    public void setRecognitionListener(RecognitionListener listener) {}
    public void startListening(Intent recognizerIntent) {}
    public void stopListening() {}
    public void cancel() {}
    public void destroy() {}
}
""",
    "android/webkit/PermissionRequest.java": """
package android.webkit;
import android.net.Uri;
public abstract class PermissionRequest {
    public static final String RESOURCE_AUDIO_CAPTURE = "android.webkit.resource.AUDIO_CAPTURE";
    public abstract Uri getOrigin();
    public abstract String[] getResources();
    public abstract void grant(String[] resources);
    public abstract void deny();
}
""",
    "android/os/Build.java": """
package android.os;
public class Build {
    public static class VERSION {
        public static final int SDK_INT;
        static { SDK_INT = 0; }
    }
}
""",
    "android/os/Environment.java": """
package android.os;
import java.io.File;
public class Environment {
    public static File getExternalStoragePublicDirectory(String type) { return null; }
}
""",
    "android/os/ParcelFileDescriptor.java": """
package android.os;
import java.io.File;
import java.io.FileNotFoundException;
public class ParcelFileDescriptor {
    public static final int MODE_READ_ONLY = 0x10000000;
    public static ParcelFileDescriptor open(File file, int mode) throws FileNotFoundException { return null; }
}
""",
    "android/net/Uri.java": """
package android.net;
import android.os.Parcelable;
import java.io.File;
public abstract class Uri implements Parcelable {
    public static Uri fromFile(File file) { return null; }
    public static Uri parse(String uriString) { return null; }
    public String getLastPathSegment() { return null; }
    public String getHost() { return null; }
    public String getPath() { return null; }
}
""",
    "android/database/Cursor.java": """
package android.database;
public interface Cursor {}
""",
    "android/database/MatrixCursor.java": """
package android.database;
public class MatrixCursor implements Cursor {
    public MatrixCursor(String[] columnNames) {}
    public void addRow(Object[] columnValues) {}
}
""",
    "android/content/pm/Signature.java": """
package android.content.pm;
public class Signature {
    public byte[] toByteArray() { return null; }
}
""",
    "android/content/pm/PackageInfo.java": """
package android.content.pm;
public class PackageInfo {
    public String packageName;
    public String versionName;
    public Signature[] signatures;
}
""",
    "android/content/pm/PackageManager.java": """
package android.content.pm;
public abstract class PackageManager {
    public static final int GET_SIGNATURES = 0x00000040;
    public static final int PERMISSION_GRANTED = 0;
    public static class NameNotFoundException extends Exception {}
    public boolean canRequestPackageInstalls() { return true; }
    public PackageInfo getPackageInfo(String packageName, int flags) throws NameNotFoundException { return null; }
    public PackageInfo getPackageArchiveInfo(String archiveFilePath, int flags) { return null; }
}
""",
    "android/content/res/AssetManager.java": """
package android.content.res;
import java.io.IOException;
import java.io.InputStream;
public final class AssetManager {
    public InputStream open(String fileName) throws IOException { return null; }
}
""",
    "android/content/Context.java": """
package android.content;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import java.io.File;
public class Context {
    public ContentResolver getContentResolver() { return null; }
    public SharedPreferences getSharedPreferences(String name, int mode) { return null; }
    public File getCacheDir() { return null; }
    public PackageManager getPackageManager() { return null; }
    public AssetManager getAssets() { return null; }
    public String getPackageName() { return null; }
    public int checkSelfPermission(String permission) { return 0; }
}
""",
    "android/content/ContentProvider.java": """
package android.content;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.FileNotFoundException;
public abstract class ContentProvider {
    public Context getContext() { return null; }
    public abstract boolean onCreate();
    public abstract Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder);
    public abstract String getType(Uri uri);
    public abstract Uri insert(Uri uri, ContentValues values);
    public abstract int delete(Uri uri, String selection, String[] selectionArgs);
    public abstract int update(Uri uri, ContentValues values, String selection, String[] selectionArgs);
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException { return null; }
}
""",
    "android/content/SharedPreferences.java": """
package android.content;
public interface SharedPreferences {
    public interface Editor {
        Editor putBoolean(String key, boolean value);
        Editor putString(String key, String value);
        Editor putLong(String key, long value);
        void apply();
        boolean commit();
    }
    Editor edit();
    boolean getBoolean(String key, boolean defValue);
}
""",
    "android/content/ContentValues.java": """
package android.content;
public final class ContentValues {
    public ContentValues() {}
    public void put(String key, String value) {}
    public void put(String key, Integer value) {}
}
""",
    "android/content/ContentResolver.java": """
package android.content;
import android.net.Uri;
import java.io.FileNotFoundException;
import java.io.OutputStream;
public abstract class ContentResolver {
    public final Uri insert(Uri url, ContentValues values) { return null; }
    public final OutputStream openOutputStream(Uri uri) throws FileNotFoundException { return null; }
    public final int update(Uri uri, ContentValues values, String where, String[] selectionArgs) { return 0; }
    public final int delete(Uri url, String where, String[] selectionArgs) { return 0; }
    public final java.io.InputStream openInputStream(Uri uri) throws FileNotFoundException { return null; }
    public final String getType(Uri uri) { return null; }
}
""",
    "android/content/ClipData.java": """
package android.content;
import android.net.Uri;
public class ClipData {
    public static ClipData newRawUri(CharSequence label, Uri uri) { return null; }
}
""",
    "android/content/Intent.java": """
package android.content;
import android.net.Uri;
import android.os.Parcelable;
import java.util.ArrayList;
public class Intent {
    public static final String ACTION_VIEW = "android.intent.action.VIEW";
    public static final String ACTION_SEND = "android.intent.action.SEND";
    public static final String ACTION_SEND_MULTIPLE = "android.intent.action.SEND_MULTIPLE";
    public static final String ACTION_GET_CONTENT = "android.intent.action.GET_CONTENT";
    public static final String CATEGORY_OPENABLE = "android.intent.category.OPENABLE";
    public static final String EXTRA_STREAM = "android.intent.extra.STREAM";
    public static final int FLAG_ACTIVITY_NEW_TASK = 0x10000000;
    public Intent(String action) {}
    public Intent(String action, Uri uri) {}
    public String getAction() { return null; }
    public String getType() { return null; }
    public Intent addCategory(String category) { return this; }
    public Intent setType(String type) { return this; }
    public Intent setDataAndType(Uri data, String type) { return this; }
    public Intent setData(Uri data) { return this; }
    public Uri getData() { return null; }
    public Intent putExtra(String name, String value) { return this; }
    public Intent putExtra(String name, int value) { return this; }
    public Intent putExtra(String name, long value) { return this; }
    public Intent putExtra(String name, boolean value) { return this; }
    public Intent putExtra(String name, Parcelable value) { return this; }
    public <T extends Parcelable> T getParcelableExtra(String name) { return null; }
    public <T> T getParcelableExtra(String name, Class<T> clazz) { return null; }
    public <T extends Parcelable> ArrayList<T> getParcelableArrayListExtra(String name) { return null; }
    public <T> ArrayList<T> getParcelableArrayListExtra(String name, Class<T> clazz) { return null; }
    public void setClipData(ClipData clip) {}
    public Intent addFlags(int flags) { return this; }
    public ArrayList<String> getStringArrayListExtra(String name) { return null; }
    public static Intent createChooser(Intent target, CharSequence title) { return null; }
}
""",
    "android/provider/MediaStore.java": """
package android.provider;
import android.net.Uri;
public final class MediaStore {
    public static final class Images {
        public static final class Media {
            public static final Uri EXTERNAL_CONTENT_URI;
            static { EXTERNAL_CONTENT_URI = null; }
        }
    }
    public static final class Downloads {
        public static final Uri EXTERNAL_CONTENT_URI;
        static { EXTERNAL_CONTENT_URI = null; }
    }
}
""",
    "android/media/MediaScannerConnection.java": """
package android.media;
import android.content.Context;
import android.net.Uri;
public class MediaScannerConnection {
    public interface OnScanCompletedListener {
        void onScanCompleted(String path, Uri uri);
    }
    public static void scanFile(Context context, String[] paths, String[] mimeTypes, OnScanCompletedListener callback) {}
}
""",
    "android/util/Base64.java": """
package android.util;
public class Base64 {
    public static final int DEFAULT = 0;
    public static final int NO_WRAP = 2;
    public static byte[] decode(String str, int flags) { return null; }
    public static String encodeToString(byte[] input, int flags) { return null; }
}
""",
    "android/graphics/Matrix.java": """
package android.graphics;
public class Matrix {
    public Matrix() {}
    public boolean postRotate(float degrees) { return true; }
}
""",
    "android/graphics/Bitmap.java": """
package android.graphics;
import java.io.OutputStream;
public final class Bitmap {
    public enum CompressFormat { JPEG, PNG, WEBP }
    public int getWidth() { return 0; }
    public int getHeight() { return 0; }
    public boolean compress(CompressFormat format, int quality, OutputStream stream) { return false; }
    public void recycle() {}
    public static Bitmap createBitmap(Bitmap source, int x, int y, int width, int height, Matrix m, boolean filter) { return null; }
}
""",
    "android/graphics/BitmapFactory.java": """
package android.graphics;
public class BitmapFactory {
    public static class Options {
        public boolean inJustDecodeBounds;
        public int inSampleSize;
        public int outWidth;
        public int outHeight;
        public String outMimeType;
        public Options() {}
    }
    public static Bitmap decodeFile(String pathName, Options opts) { return null; }
}
""",
    "android/media/ExifInterface.java": """
package android.media;
import java.io.IOException;
public class ExifInterface {
    public static final String TAG_ORIENTATION = "Orientation";
    public static final int ORIENTATION_NORMAL = 1;
    public static final int ORIENTATION_ROTATE_90 = 6;
    public static final int ORIENTATION_ROTATE_180 = 3;
    public static final int ORIENTATION_ROTATE_270 = 8;
    public ExifInterface(String filename) throws IOException {}
    public int getAttributeInt(String tag, int defaultValue) { return defaultValue; }
}
""",
    "android/view/View.java": """
package android.view;
import android.content.Context;
public class View {
    public View(Context context) {}
    public void setBackgroundColor(int color) {}
    public void setSystemUiVisibility(int visibility) {}
}
""",
    "android/view/Window.java": """
package android.view;
public abstract class Window {
    public abstract void setStatusBarColor(int color);
    public abstract void setNavigationBarColor(int color);
    public abstract View getDecorView();
}
""",
    "android/app/Activity.java": """
package android.app;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
public class Activity extends Context {
    public static final int RESULT_OK = -1;
    protected void onCreate(Bundle savedInstanceState) {}
    protected void onNewIntent(Intent intent) {}
    public void setIntent(Intent newIntent) {}
    public Intent getIntent() { return null; }
    protected void onPause() {}
    protected void onResume() {}
    public void setContentView(View view) {}
    public void finishAffinity() {}
    public void finish() {}
    public void onBackPressed() {}
    protected void onDestroy() {}
    public final void requestPermissions(String[] permissions, int requestCode) {}
    public boolean shouldShowRequestPermissionRationale(String permission) { return false; }
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {}
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {}
    public void startActivity(Intent intent) {}
    public void startActivityForResult(Intent intent, int requestCode) {}
    public final void runOnUiThread(Runnable action) {}
    public Window getWindow() { return null; }
}
""",
    "android/widget/Toast.java": """
package android.widget;
import android.content.Context;
public class Toast {
    public static final int LENGTH_SHORT = 0;
    public static final int LENGTH_LONG = 1;
    public static Toast makeText(Context context, CharSequence text, int duration) { return null; }
    public void show() {}
}
""",
    "android/webkit/ValueCallback.java": """
package android.webkit;
public interface ValueCallback<T> {
    void onReceiveValue(T value);
}
""",
    "android/webkit/JavascriptInterface.java": """
package android.webkit;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface JavascriptInterface {}
""",
    "android/webkit/WebSettings.java": """
package android.webkit;
public abstract class WebSettings {
    public abstract void setJavaScriptEnabled(boolean flag);
    public abstract void setDomStorageEnabled(boolean flag);
    public abstract void setDatabaseEnabled(boolean flag);
    public abstract void setAllowFileAccess(boolean allow);
    public abstract void setAllowContentAccess(boolean allow);
    public abstract void setAllowFileAccessFromFileURLs(boolean flag);
    public abstract void setAllowUniversalAccessFromFileURLs(boolean flag);
    public abstract void setMixedContentMode(int mode);
    public abstract void setMediaPlaybackRequiresUserGesture(boolean require);
}
""",
    "android/webkit/WebResourceRequest.java": """
package android.webkit;
import android.net.Uri;
public interface WebResourceRequest {
    Uri getUrl();
}
""",
    "android/webkit/WebResourceResponse.java": """
package android.webkit;
import java.io.InputStream;
public class WebResourceResponse {
    public WebResourceResponse(String mimeType, String encoding, InputStream data) {}
}
""",
    "android/webkit/DownloadListener.java": """
package android.webkit;
public interface DownloadListener {
    void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength);
}
""",
    "android/webkit/WebViewClient.java": """
package android.webkit;
public class WebViewClient {
    public WebViewClient() {}
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return null; }
    public boolean shouldOverrideUrlLoading(WebView view, String url) { return false; }
}
""",
    "android/webkit/WebChromeClient.java": """
package android.webkit;
import android.net.Uri;
public class WebChromeClient {
    public static abstract class FileChooserParams {}
    public WebChromeClient() {}
    public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) { return false; }
    public void onPermissionRequest(PermissionRequest request) {}
}
""",
    "android/webkit/WebView.java": """
package android.webkit;
import android.content.Context;
import android.view.View;
public class WebView extends View {
    public WebView(Context context) { super(context); }
    public WebSettings getSettings() { return null; }
    public void setWebViewClient(WebViewClient client) {}
    public void setWebChromeClient(WebChromeClient client) {}
    public void setDownloadListener(DownloadListener listener) {}
    public void addJavascriptInterface(Object object, String name) {}
    public void loadUrl(String url) {}
    public void evaluateJavascript(String script, ValueCallback<String> resultCallback) {}
    public boolean canGoBack() { return false; }
    public void goBack() {}
}
""",
}

def build_dex(output_dex_path: str):
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    src_root = os.path.join(root, "android", "shell-java")
    d8_jar = os.path.join(root, "tools", "android-14", "lib", "d8.jar")

    tmp = tempfile.mkdtemp(prefix="raildraw_dex_")
    try:
        stub_src_dir = os.path.join(tmp, "stub_src")
        stub_cls_dir = os.path.join(tmp, "stub_cls")
        app_cls_dir = os.path.join(tmp, "app_cls")
        dex_out_dir = os.path.join(tmp, "dex_out")
        os.makedirs(stub_cls_dir, exist_ok=True)
        os.makedirs(app_cls_dir, exist_ok=True)
        os.makedirs(dex_out_dir, exist_ok=True)

        # 1. Write & compile compile-time Android SDK stubs
        stub_files = []
        for rel, code in STUBS.items():
            fpath = os.path.join(stub_src_dir, rel)
            os.makedirs(os.path.dirname(fpath), exist_ok=True)
            with open(fpath, "w", encoding="utf-8") as f:
                f.write(code.strip() + "\n")
            stub_files.append(fpath)

        subprocess.run(
            ["javac", "--release", "8", "-d", stub_cls_dir] + stub_files,
            check=True,
        )

        # 2. Compile our actual Android shell Java sources
        # Note: ApkFileProvider & UpdateInstaller are intentionally excluded from classes.dex
        # for Google Play Protect hardening (no REQUEST_INSTALL_PACKAGES / self-install dropper code).
        app_java = [
            os.path.join(src_root, "in", "gov", "railnet", "raildraw", "VoiceRecognizerManager.java"),
            os.path.join(src_root, "in", "gov", "railnet", "raildraw", "UiAction.java"),
            os.path.join(src_root, "in", "gov", "railnet", "raildraw", "AppWebViewClient.java"),
            os.path.join(src_root, "in", "gov", "railnet", "raildraw", "ShareIntentHandler.java"),
            os.path.join(src_root, "in", "gov", "railnet", "raildraw", "MainActivity.java"),
            os.path.join(src_root, "in", "gov", "railnet", "raildraw", "RailDrawBridge.java"),
        ]
        subprocess.run(
            ["javac", "--release", "8", "-cp", stub_cls_dir, "-d", app_cls_dir] + app_java,
            check=True,
        )

        # Collect compiled app .class files (including inner Runnable classes)
        app_classes = []
        for r, _, files in os.walk(app_cls_dir):
            for fn in files:
                if fn.endswith(".class"):
                    app_classes.append(os.path.join(r, fn))
        assert app_classes, "No .class files compiled!"

        # 3. Run Android 14 D8 to produce classes.dex
        subprocess.run(
            [
                "java", "-cp", d8_jar, "com.android.tools.r8.D8",
                "--release",
                "--no-desugaring",
                "--min-api", "24",
                "--output", dex_out_dir,
            ] + app_classes,
            check=True,
        )

        built_dex = os.path.join(dex_out_dir, "classes.dex")
        os.makedirs(os.path.dirname(os.path.abspath(output_dex_path)), exist_ok=True)
        shutil.copy2(built_dex, output_dex_path)
        print(f"OK: Built clean native classes.dex ({os.path.getsize(output_dex_path):,} bytes) from {len(app_classes)} class files!")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    build_dex(os.path.join(root, "android", "shell-java", "classes.dex"))
