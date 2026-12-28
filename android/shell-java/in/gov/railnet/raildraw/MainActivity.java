package in.gov.railnet.raildraw;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.DownloadListener;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import java.util.ArrayList;

public class MainActivity extends Activity implements DownloadListener {
    public static final int REQ_VOICE_INPUT = 4012;
    public static final int REQ_FILE_CHOOSER = 4013;
    public static final int REQ_RECORD_AUDIO = 4014;
    private static final String APP_ENTRY_URL = "https://appassets.androidplatform.net/assets/main.html";
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private VoiceRecognizerManager voiceManager;
    private String pendingVoiceLang = "en-IN";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Global uncaught exception handler: persist diagnostic note safely instead of losing work silently
        final Thread.UncaughtExceptionHandler defaultHandler = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new CrashLoggerHandler(this, defaultHandler));

        boolean isDark = false;
        try {
            isDark = getSharedPreferences("raildraw_prefs", 0).getBoolean("is_dark", false);
        } catch (Throwable ignored) {}

        applySystemBarTheme(isDark);

        webView = new WebView(this);
        webView.setBackgroundColor(isDark ? 0xFF07111F : 0xFFF8FAFC);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(1);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new AppWebViewClient(this));
        webView.setWebChromeClient(new AppWebChromeClient(this));
        webView.setDownloadListener(this);
        webView.addJavascriptInterface(new RailDrawBridge(this), "AndroidBridge");
        voiceManager = new VoiceRecognizerManager(this);

        webView.loadUrl(APP_ENTRY_URL);

        // Handle cold-start share intent (ACTION_SEND / ACTION_SEND_MULTIPLE / ACTION_VIEW)
        ShareIntentHandler.handleIntent(this, getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        ShareIntentHandler.handleIntent(this, intent);
    }

    public void openUrl(String url) {
        if (url == null) return;
        String trimmed = url.trim();
        if (!trimmed.startsWith("https://")) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(trimmed));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
        openUrl(url);
    }

    public boolean openUpdateInBrowser(String apkUrl) {
        openUrl(apkUrl);
        return true;
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (voiceManager != null) {
            voiceManager.pause();
        }
        if (webView != null) {
            try {
                webView.evaluateJavascript("if(window.__onAppPause){window.__onAppPause();}", null);
            } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.evaluateJavascript("if(window.__onAppResume){window.__onAppResume();}", null);
        }
    }

    public void applySystemBarTheme(boolean isDark) {
        runOnUiThread(new UiAction(UiAction.MODE_THEME, this, webView, isDark, null, null, null));
    }

    public void dispatchVoiceResult(String text) {
        runOnUiThread(new UiAction(UiAction.MODE_VOICE_RESULT, this, webView, false, text, null, null));
    }

    public WebView getWebViewInstance() {
        return this.webView;
    }

    public boolean hasMicPermission() {
        if (Build.VERSION.SDK_INT < 23) {
            return true;
        }
        try {
            return checkSelfPermission("android.permission.RECORD_AUDIO") == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public void requestMicPermissionForVoice(String langTag) {
        pendingVoiceLang = (langTag != null && !langTag.trim().isEmpty()) ? langTag.trim() : "en-IN";
        if (Build.VERSION.SDK_INT < 23) {
            if (voiceManager != null) voiceManager.startAfterPermissionGranted(pendingVoiceLang);
            return;
        }
        try {
            requestPermissions(new String[] { "android.permission.RECORD_AUDIO" }, REQ_RECORD_AUDIO);
        } catch (Throwable t) {
            if (voiceManager != null) voiceManager.onPermissionDenied(false);
        }
    }

    public void openAppSettings() {
        try {
            Intent intent = new Intent("android.settings.APPLICATION_DETAILS_SETTINGS");
            intent.setData(Uri.parse("package:" + getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Throwable ignored) {}
    }

    public VoiceRecognizerManager getVoiceManager() {
        return voiceManager;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_RECORD_AUDIO) {
            boolean granted = grantResults != null
                && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) {
                if (voiceManager != null) {
                    voiceManager.startAfterPermissionGranted(pendingVoiceLang);
                }
            } else {
                boolean canAskAgain = true;
                try {
                    if (Build.VERSION.SDK_INT >= 23) {
                        canAskAgain = shouldShowRequestPermissionRationale("android.permission.RECORD_AUDIO");
                    }
                } catch (Throwable ignored) {}
                if (voiceManager != null) {
                    voiceManager.onPermissionDenied(!canAskAgain);
                }
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback != null) {
                Uri[] results = null;
                if (resultCode == Activity.RESULT_OK && data != null) {
                    Uri dataUri = data.getData();
                    if (dataUri != null) {
                        results = new Uri[] { dataUri };
                    }
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }
        if (requestCode == REQ_VOICE_INPUT) {
            if (resultCode == Activity.RESULT_OK && data != null) {
                ArrayList<String> results = data.getStringArrayListExtra("android.speech.extra.RESULTS");
                if (results != null && !results.isEmpty() && results.get(0) != null) {
                    if (voiceManager != null) {
                        voiceManager.onDialogResult(results.get(0));
                    } else {
                        dispatchVoiceResult(results.get(0));
                    }
                    return;
                }
            }
            if (voiceManager != null) {
                voiceManager.onDialogCancelled();
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("if(window.__onHardwareBack){window.__onHardwareBack();}", null);
            return;
        }
        super.onBackPressed();
    }

    public boolean openSketchFileChooser(ValueCallback<Uri[]> callback) {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
        }
        filePathCallback = callback;
        try {
            Intent contentIntent = new Intent(Intent.ACTION_GET_CONTENT);
            contentIntent.addCategory(Intent.CATEGORY_OPENABLE);
            contentIntent.setType("image/*");
            Intent chooser = Intent.createChooser(contentIntent, "Select Hand Sketch Image");
            startActivityForResult(chooser, REQ_FILE_CHOOSER);
            return true;
        } catch (Throwable t) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(null);
                filePathCallback = null;
            }
            return false;
        }
    }

    private static class AppWebChromeClient extends WebChromeClient {
        private final MainActivity activity;

        AppWebChromeClient(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams fileChooserParams) {
            return activity.openSketchFileChooser(callback);
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (request == null) return;
            try {
                Uri origin = request.getOrigin();
                boolean trusted = origin != null && "appassets.androidplatform.net".equalsIgnoreCase(origin.getHost());
                if (trusted && activity.hasMicPermission()) {
                    String[] resources = request.getResources();
                    if (resources != null) {
                        for (int i = 0; i < resources.length; i++) {
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[i])) {
                                request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                                return;
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {}
            try { request.deny(); } catch (Throwable ignored) {}
        }
    }

    private static class CrashLoggerHandler implements Thread.UncaughtExceptionHandler {
        private final MainActivity activity;
        private final Thread.UncaughtExceptionHandler previous;

        CrashLoggerHandler(MainActivity activity, Thread.UncaughtExceptionHandler previous) {
            this.activity = activity;
            this.previous = previous;
        }

        @Override
        public void uncaughtException(Thread t, Throwable e) {
            try {
                String msg = (e != null && e.getMessage() != null) ? e.getMessage() : "Unexpected error";
                activity.getSharedPreferences("raildraw_prefs", 0)
                    .edit()
                    .putString("last_crash_msg", msg)
                    .putLong("last_crash_time", System.currentTimeMillis())
                    .commit();
            } catch (Throwable ignored) {}
            if (previous != null) {
                previous.uncaughtException(t, e);
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (voiceManager != null) {
            voiceManager.destroy();
        }
        super.onDestroy();
    }
}
