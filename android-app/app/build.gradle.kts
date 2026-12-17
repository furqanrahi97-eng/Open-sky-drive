plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val versionJsonFile = rootProject.file("../version.json")
val versionJsonText = if (versionJsonFile.exists()) versionJsonFile.readText() else ""

fun extractJsonString(json: String, key: String, fallback: String): String {
    val m = Regex("\"$key\"\\s*:\\s*\"([^\"]*)\"").find(json)
    return m?.groupValues?.get(1)?.takeIf { it.isNotBlank() } ?: fallback
}

fun extractJsonInt(json: String, key: String, fallback: Int): Int {
    val m = Regex("\"$key\"\\s*:\\s*(\\d+)").find(json)
    return m?.groupValues?.get(1)?.toIntOrNull() ?: fallback
}

val resolvedVersionName = (project.findProperty("versionName") as String?)
    ?: extractJsonString(versionJsonText, "versionName", "1.0.0")
val resolvedVersionCode = (project.findProperty("versionCode") as String?)?.toIntOrNull()
    ?: extractJsonInt(versionJsonText, "versionCode", 1)
val resolvedGithubRepo = (project.findProperty("githubRepo") as String?)
    ?: System.getenv("FURQUAN_GITHUB_REPO")
    ?: extractJsonString(versionJsonText, "githubRepo", "furqanrahi97-eng/Open-sky-drive")

val keystorePath = System.getenv("FURQUAN_KEYSTORE_PATH") ?: ""
val keystorePassword = System.getenv("FURQUAN_KEYSTORE_PASSWORD") ?: ""
val keyAliasEnv = System.getenv("FURQUAN_KEY_ALIAS") ?: ""
val keyPasswordEnv = System.getenv("FURQUAN_KEY_PASSWORD") ?: ""
val hasReleaseSigning = keystorePath.isNotBlank() &&
    file(keystorePath).exists() &&
    keystorePassword.isNotBlank() &&
    keyAliasEnv.isNotBlank() &&
    keyPasswordEnv.isNotBlank()

android {
    namespace = "com.furquan.ai"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.furquan.ai"
        minSdk = 29
        targetSdk = 36
        versionCode = resolvedVersionCode
        versionName = resolvedVersionName

        buildConfigField("String", "GITHUB_REPO", "\"${resolvedGithubRepo.replace("\"", "")}\"")
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = keystorePassword
                keyAlias = keyAliasEnv
                keyPassword = keyPasswordEnv
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.11.00"))
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
