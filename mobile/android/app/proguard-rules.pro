# Flutter-specific keep rules are applied by the Flutter Gradle plugin.
# Keep Flutter embedding entry points.
-keep class io.flutter.app.** { *; }
-keep class io.flutter.plugin.** { *; }
-keep class io.flutter.embedding.** { *; }

# flutter_secure_storage uses platform channels via reflection-safe generated
# code; nothing extra to keep, but silence missing-class warnings from
# optional platform implementations.
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**

# The Flutter engine references Play Core deferred-component APIs that are
# only present when using Play Feature Delivery; safe to ignore for a
# standard APK build (official Flutter proguard guidance).
-dontwarn com.google.android.play.core.splitinstall.**
-dontwarn com.google.android.play.core.splitcompat.**
-dontwarn com.google.android.play.core.tasks.**
