# RailDraw ProGuard / R8 Keep Rules (Release Shrinking)
-dontwarn com.google.mlkit.**
-dontwarn org.opencv.**

# Keep JavascriptInterface bridge methods called by WebView
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep RailDraw shell entry points
-keep class in.gov.railnet.raildraw.MainActivity { *; }
-keep class in.gov.railnet.raildraw.RailDrawBridge { *; }
-keep class in.gov.railnet.raildraw.ShareIntentHandler { *; }

# Keep Jetpack Compose / Kotlin metadata safe
-keepclassmembers class kotlin.Metadata {
    public <methods>;
}

# Keep ML Kit unbundled Play Services classes if enabled
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.** { *; }

# Keep OpenCV JNI bindings if linked
-keep class org.opencv.** { *; }
-keepclasseswithmembernames class * {
    native <methods>;
}
