package in.gov.railnet.raildraw;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.SpeechRecognizer;
import android.webkit.WebView;
import java.util.ArrayList;

/**
 * Production-grade native Android continuous SpeechRecognizer controller.
 *
 * Uses android.speech.SpeechRecognizer directly on the main thread (never relies on
 * Android WebView's broken/missing webkitSpeechRecognition).
 *
 * Key guarantees:
 * - Runtime RECORD_AUDIO permission check + auto-start once granted.
 * - Generation counter so stale callbacks from destroyed recognizers are ignored.
 * - Fresh SpeechRecognizer instance on each restart with delay (avoids ERROR_RECOGNIZER_BUSY).
 * - Automatic offline fallback (EXTRA_PREFER_OFFLINE) when ERROR_NETWORK occurs.
 * - 60-second inactivity limit with 10-second live countdown warning.
 * - Clean fallback to ACTION_RECOGNIZE_SPEECH dialog if SpeechRecognizer service is unavailable.
 * - Consecutive fatal-error guard so it never loops endlessly.
 * - No anonymous inner classes (compatible with D8 --no-desugaring).
 */
class VoiceRecognizerManager {
    private static final long RESTART_DELAY_MS = 320L;
    private static final long BUSY_RETRY_DELAY_MS = 750L;
    private static final long INACTIVITY_LIMIT_MS = 60000L;
    private static final long INACTIVITY_WARNING_MS = 10000L;
    private static final int MAX_CONSECUTIVE_ERRORS = 4;

    private final MainActivity activity;
    private final Handler mainHandler;

    private SpeechRecognizer recognizer;
    private boolean shouldKeepListening = false;
    private boolean isPaused = false;
    private boolean preferOffline = false;
    private boolean triedOfflineThisSession = false;
    private boolean usingDialogFallback = false;
    private String currentLang = "en-IN";
    private int sessionGen = 0;
    private int consecutiveErrors = 0;
    private long lastActivityMs = 0L;
    private int lastCountdownSent = -1;

    private final Runnable restartRunnable;
    private final Runnable inactivityCheckRunnable;

    VoiceRecognizerManager(MainActivity activity) {
        this.activity = activity;
        this.mainHandler = new Handler(Looper.getMainLooper());
        this.restartRunnable = new RestartTask(this);
        this.inactivityCheckRunnable = new InactivityTask(this);
    }

    String getCurrentLang() {
        return currentLang;
    }

    boolean isAvailable() {
        try {
            if (SpeechRecognizer.isRecognitionAvailable(activity)) {
                return true;
            }
        } catch (Throwable ignored) {}
        return true; // Dialog fallback may still exist
    }

    void start(final String langTag) {
        mainHandler.post(new StartCommand(this, langTag));
    }

    void startAfterPermissionGranted(final String langTag) {
        mainHandler.post(new StartGrantedCommand(this, langTag));
    }

    void pause() {
        mainHandler.post(new ControlCommand(this, ControlCommand.CMD_PAUSE, null));
    }

    void stop() {
        mainHandler.post(new ControlCommand(this, ControlCommand.CMD_STOP, null));
    }

    void setLang(String langTag) {
        mainHandler.post(new ControlCommand(this, ControlCommand.CMD_LANG, langTag));
    }

    void onPermissionDenied(boolean permanentlyDenied) {
        shouldKeepListening = false;
        isPaused = false;
        cancelTimers();
        destroyRecognizerInternal();
        emitEvent("state", "error");
        if (permanentlyDenied) {
            emitEvent("perm_denied_forever", "Microphone permission is blocked. Tap Open Settings to enable Microphone for RailDraw.");
        } else {
            emitEvent("error", "Microphone permission denied. Allow microphone access when prompted to use voice input.");
        }
    }

    void onDialogResult(String text) {
        usingDialogFallback = false;
        if (text != null && !text.trim().isEmpty()) {
            emitEvent("final", text.trim());
        }
        emitEvent("state", "idle");
    }

    void onDialogCancelled() {
        usingDialogFallback = false;
        emitEvent("state", "idle");
    }

    void destroy() {
        shouldKeepListening = false;
        isPaused = false;
        sessionGen++;
        cancelTimers();
        destroyRecognizerInternal();
    }

    private void handleStart(String langTag, boolean skipPermissionRequest) {
        String normalized = (langTag != null && !langTag.trim().isEmpty()) ? langTag.trim() : currentLang;
        currentLang = normalized;

        if (!activity.hasMicPermission()) {
            if (!skipPermissionRequest) {
                activity.requestMicPermissionForVoice(currentLang);
            } else {
                onPermissionDenied(false);
            }
            return;
        }

        // Check if on-device RecognitionService is bound/available
        boolean serviceAvailable = false;
        try {
            serviceAvailable = SpeechRecognizer.isRecognitionAvailable(activity);
        } catch (Throwable ignored) {}

        if (!serviceAvailable) {
            launchDialogFallback(currentLang);
            return;
        }

        shouldKeepListening = true;
        isPaused = false;
        preferOffline = false;
        triedOfflineThisSession = false;
        consecutiveErrors = 0;
        lastActivityMs = System.currentTimeMillis();
        lastCountdownSent = -1;

        cancelTimers();
        scheduleInactivityTick();
        emitEvent("countdown", "");
        emitEvent("state", "listening");
        startFreshSession();
    }

    private void handlePause() {
        if (!shouldKeepListening && !usingDialogFallback) return;
        shouldKeepListening = false;
        isPaused = true;
        sessionGen++;
        cancelTimers();
        destroyRecognizerInternal();
        emitEvent("partial", "");
        emitEvent("countdown", "");
        emitEvent("state", "paused");
    }

    private void handleStop() {
        shouldKeepListening = false;
        isPaused = false;
        sessionGen++;
        cancelTimers();
        destroyRecognizerInternal();
        emitEvent("partial", "");
        emitEvent("countdown", "");
        emitEvent("state", "idle");
    }

    private void handleSetLang(String langTag) {
        if (langTag == null || langTag.trim().isEmpty()) return;
        currentLang = langTag.trim();
        if (shouldKeepListening) {
            sessionGen++;
            destroyRecognizerInternal();
            preferOffline = false;
            triedOfflineThisSession = false;
            consecutiveErrors = 0;
            mainHandler.removeCallbacks(restartRunnable);
            mainHandler.postDelayed(restartRunnable, RESTART_DELAY_MS);
        }
    }

    private void launchDialogFallback(String lang) {
        usingDialogFallback = true;
        try {
            Intent intent = new Intent("android.speech.action.RECOGNIZE_SPEECH");
            intent.putExtra("android.speech.extra.LANGUAGE_MODEL", "free_form");
            intent.putExtra("android.speech.extra.LANGUAGE", lang);
            intent.putExtra("android.speech.extra.LANGUAGE_PREFERENCE", lang);
            intent.putExtra("calling_package", activity.getPackageName());
            intent.putExtra("android.speech.extra.PARTIAL_RESULTS", true);
            intent.putExtra("android.speech.extra.PROMPT", "Listening... take your time");
            intent.putExtra("android.speech.extra.SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS", 10000L);
            intent.putExtra("android.speech.extra.SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS", 9000L);
            intent.putExtra("android.speech.extra.SPEECH_INPUT_MINIMUM_LENGTH_MILLIS", 8000L);
            activity.startActivityForResult(intent, MainActivity.REQ_VOICE_INPUT);
            emitEvent("state", "listening");
        } catch (Throwable t) {
            usingDialogFallback = false;
            emitEvent("state", "error");
            emitEvent("error", "No speech recognition service is installed on this phone. Install Google Speech Services or type manually.");
        }
    }

    private void startFreshSession() {
        if (!shouldKeepListening) return;
        if (!activity.hasMicPermission()) {
            handleStop();
            activity.requestMicPermissionForVoice(currentLang);
            return;
        }

        destroyRecognizerInternal();
        final int gen = ++sessionGen;

        try {
            SpeechRecognizer rec = SpeechRecognizer.createSpeechRecognizer(activity);
            if (rec == null) {
                launchDialogFallback(currentLang);
                return;
            }
            rec.setRecognitionListener(new SessionListener(this, gen));
            recognizer = rec;

            Intent intent = new Intent("android.speech.action.RECOGNIZE_SPEECH");
            intent.putExtra("android.speech.extra.LANGUAGE_MODEL", "free_form");
            intent.putExtra("android.speech.extra.LANGUAGE", currentLang);
            intent.putExtra("android.speech.extra.LANGUAGE_PREFERENCE", currentLang);
            intent.putExtra("calling_package", activity.getPackageName());
            intent.putExtra("android.speech.extra.PARTIAL_RESULTS", true);
            intent.putExtra("android.speech.extra.MAX_RESULTS", 3);
            if (preferOffline) {
                intent.putExtra("android.speech.extra.PREFER_OFFLINE", true);
            }
            intent.putExtra("android.speech.extra.SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS", 10000L);
            intent.putExtra("android.speech.extra.SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS", 9000L);
            intent.putExtra("android.speech.extra.SPEECH_INPUT_MINIMUM_LENGTH_MILLIS", 8000L);

            rec.startListening(intent);
        } catch (Throwable t) {
            destroyRecognizerInternal();
            if (!triedOfflineThisSession) {
                // Fall back to system speech dialog cleanly
                shouldKeepListening = false;
                cancelTimers();
                launchDialogFallback(currentLang);
            } else {
                shouldKeepListening = false;
                cancelTimers();
                emitEvent("state", "error");
                emitEvent("error", "Could not start microphone: " + (t.getMessage() != null ? t.getMessage() : "unknown error"));
            }
        }
    }

    private void destroyRecognizerInternal() {
        SpeechRecognizer old = recognizer;
        recognizer = null;
        if (old != null) {
            try { old.cancel(); } catch (Throwable ignored) {}
            try { old.destroy(); } catch (Throwable ignored) {}
        }
    }

    private void cancelTimers() {
        mainHandler.removeCallbacks(restartRunnable);
        mainHandler.removeCallbacks(inactivityCheckRunnable);
    }

    private void scheduleInactivityTick() {
        mainHandler.removeCallbacks(inactivityCheckRunnable);
        mainHandler.postDelayed(inactivityCheckRunnable, 1000L);
    }

    private void handleInactivityTick() {
        if (!shouldKeepListening) return;
        long elapsed = System.currentTimeMillis() - lastActivityMs;
        long remaining = INACTIVITY_LIMIT_MS - elapsed;
        if (remaining <= 0L) {
            handleStop();
            emitEvent("error", "Voice stopped after 60s of silence. Your text is saved — tap Voice to continue.");
            return;
        }
        if (remaining <= INACTIVITY_WARNING_MS) {
            int secs = (int) ((remaining + 999L) / 1000L);
            if (secs != lastCountdownSent) {
                lastCountdownSent = secs;
                emitEvent("countdown", String.valueOf(secs));
            }
        } else if (lastCountdownSent != -1) {
            lastCountdownSent = -1;
            emitEvent("countdown", "");
        }
        scheduleInactivityTick();
    }

    private void scheduleRestart(long delayMs) {
        if (!shouldKeepListening) return;
        mainHandler.removeCallbacks(restartRunnable);
        mainHandler.postDelayed(restartRunnable, delayMs);
    }

    private void handleSessionResults(int gen, Bundle results) {
        if (gen != sessionGen || !shouldKeepListening) return;
        consecutiveErrors = 0;
        lastActivityMs = System.currentTimeMillis();
        lastCountdownSent = -1;
        emitEvent("countdown", "");

        String best = extractBestText(results);
        emitEvent("partial", "");
        if (best != null && !best.isEmpty()) {
            emitEvent("final", best);
        }

        // Automatically continue listening for the next phrase after brief pause
        destroyRecognizerInternal();
        scheduleRestart(RESTART_DELAY_MS);
    }

    private void handleSessionPartial(int gen, Bundle partialResults) {
        if (gen != sessionGen || !shouldKeepListening) return;
        String text = extractBestText(partialResults);
        if (text != null && !text.isEmpty()) {
            lastActivityMs = System.currentTimeMillis();
            lastCountdownSent = -1;
            emitEvent("countdown", "");
            emitEvent("partial", text);
        }
    }

    private void handleSessionError(int gen, int error) {
        if (gen != sessionGen) return;
        if (!shouldKeepListening) return;

        // Clear any leftover partial display
        emitEvent("partial", "");
        destroyRecognizerInternal();

        // Recoverable silence / no-match: keep listening seamlessly!
        if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
            scheduleRestart(RESTART_DELAY_MS);
            return;
        }

        // Recognizer busy: wait slightly longer before retrying fresh
        if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) {
            consecutiveErrors++;
            if (consecutiveErrors <= MAX_CONSECUTIVE_ERRORS) {
                scheduleRestart(BUSY_RETRY_DELAY_MS);
                return;
            }
        }

        // Network errors: auto-retry once with EXTRA_PREFER_OFFLINE=true
        if (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) {
            if (!triedOfflineThisSession) {
                triedOfflineThisSession = true;
                preferOffline = true;
                scheduleRestart(RESTART_DELAY_MS);
                return;
            }
            shouldKeepListening = false;
            cancelTimers();
            emitEvent("state", "error");
            emitEvent("error", "No internet connection for voice input. Download offline English/Hindi speech pack in Google Settings, or type manually.");
            return;
        }

        // Permission error from service side
        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
            shouldKeepListening = false;
            cancelTimers();
            emitEvent("state", "error");
            emitEvent("perm_denied_forever", "Microphone permission is required. Tap Open Settings to enable Microphone access for RailDraw.");
            return;
        }

        // Audio hardware / busy (e.g. active phone call)
        if (error == SpeechRecognizer.ERROR_AUDIO) {
            shouldKeepListening = false;
            cancelTimers();
            emitEvent("state", "error");
            emitEvent("error", "Microphone is unavailable or busy (for example during a phone call). Close other mic apps and tap Voice again.");
            return;
        }

        // Transient client/server errors: bounded retries, then fallback error message
        consecutiveErrors++;
        if (consecutiveErrors <= 2 && (error == SpeechRecognizer.ERROR_SERVER || error == SpeechRecognizer.ERROR_CLIENT)) {
            scheduleRestart(BUSY_RETRY_DELAY_MS);
            return;
        }

        // Last-resort fallback to system speech dialog if direct binding failed completely
        shouldKeepListening = false;
        cancelTimers();
        if (error == SpeechRecognizer.ERROR_CLIENT && consecutiveErrors >= 3) {
            launchDialogFallback(currentLang);
            return;
        }
        emitEvent("state", "error");
        emitEvent("error", "Voice service interrupted (code " + error + "). Your text is saved — tap Voice to try again.");
    }

    private static String extractBestText(Bundle bundle) {
        if (bundle == null) return null;
        try {
            ArrayList<String> list = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (list != null && !list.isEmpty()) {
                String first = list.get(0);
                if (first != null) return first.trim();
            }
        } catch (Throwable ignored) {}
        return null;
    }

    private void emitEvent(String type, String payload) {
        WebView wv = activity.getWebViewInstance();
        if (wv == null) return;
        String t = escapeJs(type);
        String p = escapeJs(payload);
        try {
            wv.evaluateJavascript(
                "if(window.__onNativeVoiceEvent){window.__onNativeVoiceEvent('" + t + "','" + p + "');}",
                null
            );
        } catch (Throwable ignored) {}
    }

    private static String escapeJs(String s) {
        if (s == null) return "";
        return s
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\n", " ")
            .replace("\r", " ");
    }

    private static class StartCommand implements Runnable {
        private final VoiceRecognizerManager mgr;
        private final String lang;

        StartCommand(VoiceRecognizerManager mgr, String lang) {
            this.mgr = mgr;
            this.lang = lang;
        }

        @Override
        public void run() {
            mgr.handleStart(lang, false);
        }
    }

    private static class StartGrantedCommand implements Runnable {
        private final VoiceRecognizerManager mgr;
        private final String lang;

        StartGrantedCommand(VoiceRecognizerManager mgr, String lang) {
            this.mgr = mgr;
            this.lang = lang;
        }

        @Override
        public void run() {
            mgr.handleStart(lang, true);
        }
    }

    private static class ControlCommand implements Runnable {
        static final int CMD_PAUSE = 1;
        static final int CMD_STOP = 2;
        static final int CMD_LANG = 3;

        private final VoiceRecognizerManager mgr;
        private final int cmd;
        private final String arg;

        ControlCommand(VoiceRecognizerManager mgr, int cmd, String arg) {
            this.mgr = mgr;
            this.cmd = cmd;
            this.arg = arg;
        }

        @Override
        public void run() {
            if (cmd == CMD_PAUSE) {
                mgr.handlePause();
            } else if (cmd == CMD_STOP) {
                mgr.handleStop();
            } else if (cmd == CMD_LANG) {
                mgr.handleSetLang(arg);
            }
        }
    }

    private static class RestartTask implements Runnable {
        private final VoiceRecognizerManager mgr;

        RestartTask(VoiceRecognizerManager mgr) {
            this.mgr = mgr;
        }

        @Override
        public void run() {
            mgr.startFreshSession();
        }
    }

    private static class InactivityTask implements Runnable {
        private final VoiceRecognizerManager mgr;

        InactivityTask(VoiceRecognizerManager mgr) {
            this.mgr = mgr;
        }

        @Override
        public void run() {
            mgr.handleInactivityTick();
        }
    }

    private static class SessionListener implements RecognitionListener {
        private final VoiceRecognizerManager mgr;
        private final int gen;

        SessionListener(VoiceRecognizerManager mgr, int gen) {
            this.mgr = mgr;
            this.gen = gen;
        }

        @Override
        public void onReadyForSpeech(Bundle params) {}

        @Override
        public void onBeginningOfSpeech() {
            if (gen == mgr.sessionGen && mgr.shouldKeepListening) {
                mgr.lastActivityMs = System.currentTimeMillis();
            }
        }

        @Override
        public void onRmsChanged(float rmsdB) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {}

        @Override
        public void onError(int error) {
            mgr.handleSessionError(gen, error);
        }

        @Override
        public void onResults(Bundle results) {
            mgr.handleSessionResults(gen, results);
        }

        @Override
        public void onPartialResults(Bundle partialResults) {
            mgr.handleSessionPartial(gen, partialResults);
        }

        @Override
        public void onEvent(int eventType, Bundle params) {}
    }
}
