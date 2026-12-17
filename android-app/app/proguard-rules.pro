# Keep FURQUAN AI application entrypoints & BuildConfig
-keep class com.furquan.ai.** { *; }

# Prevent R8 failures from optional JVM/Conscrypt/BouncyCastle refs in OkHttp3
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-dontwarn javax.annotation.**
