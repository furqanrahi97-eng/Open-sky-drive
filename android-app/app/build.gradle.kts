import groovy.json.JsonSlurper

plugins {
    id("com.android.application") version "8.7.2"
    id("org.jetbrains.kotlin.android") version "2.0.21"
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21"
}

val versionMetaFile = rootProject.file("../version.json")
val versionMeta: Map<*, *> = if (versionMetaFile.exists()) {
    JsonSlurper().parse(versionMetaFile) as Map<*, *>
} else {
    mapOf("versionName" to "1.1.0", "versionCode" to 2, "githubRepo" to "")
}

val resolvedVersionName = (project.findProperty("versionName") as String?)
    ?: (versionMeta["versionName"] as String?) ?: "1.1.0"
val resolvedVersionCode = (project.findProperty("versionCode") as String?)?.toIntOrNull()
    ?: (versionMeta["versionCode"] as Number?)?.toInt() ?: 2
val resolvedGithubRepo = (project.findProperty("githubRepo") as String?)
    ?: System.getenv("FURQUAN_GITHUB_REPO")
    ?: (versionMeta["githubRepo"] as String?) ?: ""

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
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
